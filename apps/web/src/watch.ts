import type { Snapshot } from "@agent-office/shared";
import { api } from "./api";

const POLL_MS = 2000;
/** The hub sends something at least every 10 s; silence for this long means the connection is dead. */
const SILENCE_MS = 25_000;
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 60_000;

/**
 * Delivers office snapshots until the returned function is called. Uses the WebSocket at /api/state/ws and
 * polls /api/state whenever it is not delivering, so a proxy that blocks WebSockets only costs freshness.
 * An expired login shows up as a 401 on the poll. Nothing runs while the tab is hidden,
 * unless `background` says so.
 */
export function watchState(onSnapshot: (s: Snapshot) => void, onError: (e: unknown) => void, background: () => boolean = () => false): () => void {
  let stopped = false;
  let inflight = false;
  let ws: WebSocket | null = null;
  let live = false;
  let openedAt = 0;
  let lastMessage = 0;
  let retryMs = RETRY_MIN_MS;
  let retryAt = 0;

  const disconnect = () => {
    const old = ws;
    ws = null;
    live = false;
    old?.close();
  };

  const connect = () => {
    const sock = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/state/ws`);
    ws = sock;
    openedAt = Date.now();
    sock.onmessage = (ev) => {
      if (ws !== sock) return;
      live = true;
      lastMessage = Date.now();
      retryMs = RETRY_MIN_MS;
      onSnapshot(JSON.parse(ev.data as string) as Snapshot);
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      live = false;
      retryAt = Date.now() + retryMs;
      retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
      void tick();
    };
  };

  const poll = async () => {
    if (inflight) return;
    inflight = true;
    try {
      const s = await api<Snapshot>("/api/state");
      if (!stopped && !live) onSnapshot(s);
    } catch (e) {
      if (!stopped) onError(e);
    } finally {
      inflight = false;
    }
  };

  const tick = async () => {
    if (stopped || (document.hidden && !background())) return;
    const now = Date.now();
    if (ws && now - Math.max(openedAt, lastMessage) > SILENCE_MS) {
      disconnect();
      retryAt = 0;
    }
    if (!ws && now >= retryAt) connect();
    if (!live) await poll();
  };

  const onVisibility = () => {
    if (document.hidden) {
      if (!background()) disconnect();
    } else {
      retryAt = 0;
      void tick();
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), POLL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    disconnect();
  };
}
