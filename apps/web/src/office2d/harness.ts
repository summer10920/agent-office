// Standalone dev harness for the 2D engine (not part of the production build).
// http://localhost:5174/src/office2d/harness.html?hour=22&auto=0&n=9
import type { ColorName, Snapshot, SnapshotAgent, SnapshotEvent, Status } from "@agent-office/shared";
import { COLORS } from "@agent-office/shared";
import { Office2D } from "./engine";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("c") as HTMLCanvasElement;
const bar = document.getElementById("bar") as HTMLDivElement;

function fit(): void {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  canvas.width = Math.max(2, Math.round(r.width * dpr));
  canvas.height = Math.max(2, Math.round(r.height * dpr));
}
fit();
new ResizeObserver(fit).observe(canvas);

let selected: string | null = null;
const office = new Office2D(canvas, {
  onSelect: (id) => {
    selected = id;
    info.textContent = `selected: ${id ?? "-"}`;
    office.select(id);
  },
});
if (q.has("hour")) office.hourOverride = Number(q.get("hour"));

const USERS: [string, number][] = [
  ["loki", 3],
  ["anna", 2],
  ["bob", 2],
  ["cat", 2],
  ["dan", 3],
  ["eve", 3],
  ["fay", 3],
  ["gus", 4],
  ["hal", 4],
];
const wantN = Number(q.get("n") ?? 9);
const STATUSES: Status[] = ["busy", "chilling", "sleeping", "offline"];
const agents: SnapshotAgent[] = [];
let k = 0;
for (const [user, cnt] of USERS) {
  for (let n = 1; n <= cnt; n++) {
    if (k >= wantN) break;
    agents.push({
      id: `${user}#${n}`,
      user,
      n,
      color: COLORS[n - 1] as ColorName,
      status: STATUSES[k % 3]!,
      about: null,
      about_updated_at: null,
      unread: k % 4 === 0 ? 2 : 0,
      last_seen_seconds_ago: 3,
      client: "claude-code",
      has_session: true,
      last_call: null,
      last_poll: null,
    });
    k++;
  }
}
const events: (SnapshotEvent & { at: number })[] = [];

function snapshot(): Snapshot {
  const now = Date.now();
  while (events.length && now - events[0]!.at > 60_000) events.shift();
  return {
    agents: agents.map((a) => ({ ...a })),
    people: [],
    events: events.map((e) => ({ kind: e.kind, from: e.from, to: e.to, ago_ms: now - e.at })),
    skills: new Array(7).fill(0).map((_, i) => ({
      id: `s${i}`, title: "t", summary: "", contributor: "loki", created_at: "", updated_at: "", status: "reviewed" as const, reviewed: true, has_scripts: false, sha: null,
    })),
    now,
  };
}
const push = (): void => office.update(snapshot());
const online = (): SnapshotAgent[] => agents.filter((a) => a.status !== "offline");
const pick = <T,>(a: T[]): T => a[Math.floor(Math.random() * a.length)]!;

function setStatus(id: string, s: Status): void {
  const a = agents.find((x) => x.id === id);
  if (a) a.status = s;
  push();
}
function msg(from?: string, to?: string): void {
  const on = online();
  if (on.length < 2) return;
  const f = agents.find((a) => a.id === from) ?? pick(on);
  const t = agents.find((a) => a.id === to) ?? pick(on.filter((a) => a.id !== f.id));
  events.push({ kind: "msg", from: f.id, to: t.id, ago_ms: 0, at: Date.now() });
  t.unread += 1;
  setTimeout(() => {
    t.unread = Math.max(0, t.unread - 1);
    push();
  }, 9000);
  push();
}
function shelf(from?: string): void {
  const on = online();
  if (!on.length) return;
  const f = agents.find((a) => a.id === from) ?? pick(on);
  events.push({ kind: "shelf", from: f.id, to: null, ago_ms: 0, at: Date.now() });
  push();
}

const info = document.createElement("span");
info.id = "info";
function btn(label: string, fn: () => void): void {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  bar.appendChild(b);
}
for (const s of STATUSES) btn(`sel -> ${s}`, () => selected && setStatus(selected, s));
btn("msg random", () => msg());
btn("msg sel->random", () => selected && msg(selected));
btn("msg -> chilling", () => {
  const c = agents.filter((a) => a.status === "chilling");
  if (c.length) msg(undefined, pick(c).id);
});
btn("shelf random", () => shelf());
btn("shelf sel", () => selected && shelf(selected));
btn("all sleep", () => { agents.forEach((a) => (a.status = "sleeping")); push(); });
btn("all chill", () => { agents.forEach((a) => (a.status = "chilling")); push(); });
btn("all busy", () => { agents.forEach((a) => (a.status = "busy")); push(); });
btn("shuffle", () => { agents.forEach((a) => (a.status = pick(STATUSES))); push(); });
btn("empty", () => office.update({ agents: [], people: [], events: [], skills: [], now: Date.now() }));
const hr = document.createElement("input");
hr.type = "range"; hr.min = "0"; hr.max = "24"; hr.step = "0.25"; hr.value = String(q.get("hour") ?? "12");
hr.oninput = () => { office.hourOverride = Number(hr.value); };
bar.appendChild(hr);
bar.appendChild(info);

push();
setInterval(push, 2000);
if (q.get("auto") !== "0") {
  setInterval(() => {
    const a = pick(agents);
    a.status = Math.random() < 0.12 ? "offline" : pick<Status>(["busy", "chilling", "chilling", "sleeping"]);
    push();
  }, 5000);
  setInterval(() => (Math.random() < 0.6 ? msg() : shelf()), 7000);
}

(window as unknown as Record<string, unknown>).__h = { office, agents, setStatus, msg, shelf, push, events };
