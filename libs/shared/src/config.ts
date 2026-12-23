// Constants shared by the Worker, the Office Durable Object and the web app.

import type { ColorName } from "./api-types";

export const COLORS = ["red", "orange", "yellow", "green", "blue", "indigo", "purple"] as const;
/** One color per agent, so this is also how many agents a user can have. */
export const MAX_AGENTS = COLORS.length;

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

/** Who a skill is for. The ids are stored and used by agents, the names are shown to people. */
export const SKILL_CATEGORIES = {
  frontend: "前端",
  backend: "後端",
  design: "設計",
  qa: "測試",
  devops: "維運",
  data: "資料",
  product: "產品",
  general: "通用",
} as const;
export type SkillCategory = keyof typeof SKILL_CATEGORIES;
export const MAX_SKILL_CATEGORIES = 3;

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

export function userOf(agentId: string): string {
  return agentId.split("#")[0]!;
}

/** The color of an agent id such as "loki#2"; the number picks it. */
export function colorOf(agentId: string): ColorName {
  return COLORS[Number(agentId.split("#")[1]) - 1] ?? "gray";
}

/** Display colors for the 7 agent numbers (used by the 2D view and the web app). */
export const COLOR_HEX: Record<ColorName, string> = {
  red: "#e5484d",
  orange: "#f08c3a",
  yellow: "#f2c230",
  green: "#3fb950",
  blue: "#3b82f6",
  indigo: "#6366f1",
  purple: "#a855f7",
  gray: "#8b949e",
};
