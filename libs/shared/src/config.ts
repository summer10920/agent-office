// Constants shared by the Worker and the Office Durable Object.
// Numbers here are initial guesses; tune after Phase 0 measurements.

export const COLORS = ["red", "orange", "yellow", "green", "blue", "indigo", "purple"] as const;

export const LIMITS = {
  maxBodyBytes: 32 * 1024,
  maxUnread: 100,
  defaultTtlSec: 3600,
  maxTtlSec: 86400,
  /** A polled-but-unacked message becomes deliverable again after this long. */
  visibilityMs: 60_000,
  maxPollWaitSec: 25,
  maxAboutChars: 200,
} as const;

/** How long the hub keeps what people can export; older rows are deleted. */
export const RETENTION = { messageDays: 30, auditDays: 90 } as const;

/** Presence thresholds, measured from the last authenticated request / last non-poll call. */
export const PRESENCE = {
  /** A non-poll tool call this recently => "busy". */
  busyMs: 60_000,
  /** Any request (e.g. polling) this recently => "chilling". */
  chillingMs: 180_000,
  /** Any request this recently => "sleeping"; older (or no session) => "offline". */
  sleepingMs: 30 * 60_000,
} as const;

/** Pushing the office state to browsers over WebSockets. */
export const WATCH = {
  /** How often the office looks for changes while someone is watching. */
  tickMs: 1000,
  /** Push at least this often, so "last seen" stays current and clients can tell the connection is alive. */
  refreshMs: 10_000,
  /** Close after this long; the browser reconnects and its session cookie is checked again. */
  maxAgeMs: 30 * 60_000,
  maxPerUser: 8,
} as const;

const AGENT_ID = /^([a-z0-9][a-z0-9-]{1,19})#([1-7])$/;

export function parseAgentId(id: string): { user: string; n: number } | null {
  const m = AGENT_ID.exec(id);
  if (!m) return null;
  return { user: m[1]!, n: Number(m[2]) };
}

export function userOf(agentId: string): string {
  return agentId.split("#")[0]!;
}

export function colorOf(agentId: string): string {
  const parsed = parseAgentId(agentId);
  return parsed ? COLORS[parsed.n - 1]! : "gray";
}

/** Display colors for the 7 agent numbers (used by the 2D view and the web app). */
export const COLOR_HEX: Record<string, string> = {
  red: "#e5484d",
  orange: "#f08c3a",
  yellow: "#f2c230",
  green: "#3fb950",
  blue: "#3b82f6",
  indigo: "#6366f1",
  purple: "#a855f7",
  gray: "#8b949e",
};
