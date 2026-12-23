import type { Snapshot } from "@agent-office/shared";

// Desktop notifications for messages that nobody is picking up: an idle Cursor / Claude Code window only looks at its
// inbox when its user says something, so the user has to be told. Message contents never leave the hub this way.

const KEY = "ao-notify";
/** How long a message may wait before it counts as "not being picked up". */
const GRACE_MS = 3000;

export type NotifyState = "unsupported" | "blocked" | "off" | "on";

export function notifyState(): NotifyState {
  if (!("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && localStorage.getItem(KEY) === "1" ? "on" : "off";
}

/** Switches notifications on or off; the browser may ask the user for permission. */
export async function setNotify(on: boolean): Promise<NotifyState> {
  if (!on) localStorage.removeItem(KEY);
  else if ("Notification" in window && (await Notification.requestPermission()) === "granted") localStorage.setItem(KEY, "1");
  return notifyState();
}

export interface Waiting {
  id: string;
  unread: number;
  /** sender of the newest message, when known */
  from: string | null;
}

interface Track {
  /** unread messages that need no further notification */
  known: number;
  /** when unread went above `known` (server time) */
  since: number;
  from: string | null;
}

/**
 * Decides from successive snapshots which of `user`'s agents have new messages that they are not picking up themselves.
 * Messages that were already there in the first snapshot are not reported.
 */
export function unreadTracker(user: string): (s: Snapshot) => { waiting: Waiting[]; cleared: string[] } {
  const tracks = new Map<string, Track>();
  let first = true;
  return (s) => {
    const waiting: Waiting[] = [];
    const cleared: string[] = [];
    for (const a of s.agents) {
      if (a.user !== user) continue;
      let t = tracks.get(a.id);
      if (!t) tracks.set(a.id, (t = { known: first ? a.unread : 0, since: 0, from: null }));
      if (a.unread === 0 && (t.known > 0 || t.since > 0)) cleared.push(a.id);
      if (a.unread <= t.known) {
        t.known = a.unread;
        t.since = 0;
        continue;
      }
      if (!t.since) {
        t.since = s.now;
        t.from = s.events.filter((e) => e.kind === "msg" && e.to === a.id).sort((p, q) => p.ago_ms - q.ago_ms)[0]?.from ?? null;
      }
      if (a.last_poll && Date.parse(a.last_poll) >= t.since - 1000) {
        t.known = a.unread; // the agent fetched it by itself
        t.since = 0;
      } else if (a.status !== "busy" && s.now - t.since >= GRACE_MS) {
        waiting.push({ id: a.id, unread: a.unread, from: t.from });
        t.known = a.unread;
        t.since = 0;
      }
    }
    first = false;
    return { waiting, cleared };
  };
}

/** Shows a notification for every agent of `user` that leaves new messages waiting. Feed it each snapshot. */
export function notifier(user: string): (s: Snapshot) => void {
  const track = unreadTracker(user);
  const shown = new Map<string, Notification>();
  return (s) => {
    const { waiting, cleared } = track(s);
    for (const id of cleared) {
      shown.get(id)?.close();
      shown.delete(id);
    }
    if (notifyState() !== "on") return;
    for (const w of waiting) {
      try {
        const n = new Notification(`${w.id} 有 ${w.unread} 則未讀訊息`, {
          body: `${w.from ? `${w.from} 傳來新訊息。` : ""}到該視窗說句話（例如「看一下信箱」），agent 就會收信。`,
          tag: `ao-${w.id}-${w.unread}`, // several open tabs show it only once
        });
        n.onclick = () => window.focus();
        shown.get(w.id)?.close();
        shown.set(w.id, n);
      } catch {
        return; // e.g. Android only allows notifications from a service worker
      }
    }
  };
}
