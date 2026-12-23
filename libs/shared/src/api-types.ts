// Wire types of the JSON API (/api/*). The Worker produces them, the React app consumes them.
// Keep this file the single source of truth: change it first, then both sides.

import type { SkillCategory } from "./config";

export type Status = "busy" | "chilling" | "sleeping" | "offline";
export type ColorName = "red" | "orange" | "yellow" | "green" | "blue" | "indigo" | "purple" | "gray";

export interface ConfigResponse {
  dev_login: boolean;
  google: boolean;
}

export interface SessionUser {
  id: string;
  email: string;
  user_name: string | null;
  role: string;
  duty: string;
  is_admin: boolean;
}

export interface TokenInfo {
  created_at: number;
  expires_at: number;
  last_used_at: number | null;
}

export interface MeAgent {
  /** e.g. "loki#2" */
  id: string;
  n: number;
  color: ColorName;
  about: string;
  status: Status;
  token: TokenInfo | null;
  unread: number;
}

/** A version of a skill that one of the user's own agents downloaded or published last. */
export interface SkillCopy {
  agent: string;
  sha: string;
  at: string;
  /** still the version on the shelf */
  current: boolean;
}

export interface SkillSummary {
  id: string;
  title: string;
  summary: string;
  /** userName of the contributor */
  contributor: string;
  created_at: string;
  updated_at: string;
  status: "unreviewed" | "reviewed";
  /** reviewed AND the reviewed version is still the current one */
  reviewed: boolean;
  has_scripts: boolean;
  sha: string | null;
  categories: SkillCategory[];
  /** Copies held by the asking user's agents. Private: left out of the office state everyone sees. */
  copies?: SkillCopy[];
}

export interface SkillDetail extends SkillSummary {
  files: { path: string; content: string }[];
  meta: string | null;
  warning?: string;
}

export interface MeResponse {
  user: SessionUser;
  needs_onboarding: boolean;
  agents: MeAgent[];
  /** skills contributed by this user */
  skills: SkillSummary[];
}

export interface AgentRowDto {
  id: string;
  user_id: string;
  n: number;
  about: string;
  about_updated_at: number | null;
  created_at: number;
}

/** The token is only ever returned here and by rotate: show it once. */
export interface CreateAgentResponse {
  agent: AgentRowDto;
  token: string;
  expires_at: number;
}

export interface RotateAgentResponse {
  token: string;
  expires_at: number;
}

// ---------- 2D office snapshot (GET /api/state) ----------

export interface SnapshotAgent {
  id: string;
  user: string;
  n: number;
  color: ColorName;
  status: Status;
  about: string | null;
  about_updated_at: string | null;
  unread: number;
  last_seen_seconds_ago: number | null;
  /** MCP client name reported at initialize, e.g. "claude-code" */
  client: string | null;
  has_session: boolean;
  last_call: string | null;
  last_poll: string | null;
}

export interface SnapshotPerson {
  user: string;
  role: string;
  duty: string;
  /** number of skills this person contributed */
  skills: number;
}

/** Facts only; never message content. `ago_ms` is relative to the snapshot's `now`. */
export interface SnapshotEvent {
  kind: "msg" | "shelf";
  from: string;
  to: string | null;
  ago_ms: number;
}

export interface Snapshot {
  agents: SnapshotAgent[];
  people: SnapshotPerson[];
  events: SnapshotEvent[];
  skills: SkillSummary[];
  /** server time in ms */
  now: number;
}

/** GET /api/inbox with an agent token: for reminder hooks. Facts only, never message content. */
export interface InboxStatus {
  agent: string;
  unread: number;
  /** unread messages the agent has not fetched even once */
  undelivered: number;
}

// ---------- admin ----------

export interface AdminOverview {
  allowlist: { email: string; added_by: string; added_at: number }[];
  users: {
    id: string;
    email: string;
    user_name: string | null;
    role: string;
    is_admin: boolean;
    disabled: boolean;
    agents: { id: string; status: Status; token: TokenInfo | null }[];
  }[];
  tombstones: { id: string; owner: string; deleted_at: string }[];
  audit: { id: number; at: string; actor: string; type: string; detail: string }[];
}

export type ExportRow = Record<string, string | number | null>;

export interface ExportMessage {
  id: string;
  from: string;
  to: string;
  thread_id: string;
  reply_to: string | null;
  body: string;
  sent_at: number;
}

/**
 * The file behind the printer: what concerns the exporting user, for admins too. Tables hold raw rows.
 * Tokens are never included, not even hashed: owners rotate them instead.
 */
export interface DataExport {
  format: "agent-office-export";
  version: 1;
  exported_at: string;
  tables: Record<"users" | "agents" | "skills" | "skill_files" | "skill_copies" | "audit", ExportRow[]>;
  /** What the user's own agents sent or received within RETENTION.messageDays. */
  messages: ExportMessage[];
}

/** The full export behind the filing cabinet (admins only). Leaves out what admins may not read: tokens, messages and who holds which skill. */
export interface AdminExport {
  format: "agent-office-full-export";
  version: 1;
  exported_at: string;
  tables: Record<"allowlist" | "users" | "agents" | "skills" | "skill_files" | "audit", ExportRow[]>;
}
