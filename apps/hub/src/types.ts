import type { Office } from "./office";

export interface Env {
  OFFICE: DurableObjectNamespace<Office>;

  /** HMAC key for the session cookie. Required. */
  SESSION_SECRET: string;
  /** Comma separated emails that are always allowed and become admins. */
  ADMIN_EMAILS?: string;
  /** "1" enables /auth/dev (local development only). */
  DEV_LOGIN?: string;

  /** Google OAuth client (Cloud Console). Optional while developing with DEV_LOGIN. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Overrides, used by tests to point at a fake Google. */
  GOOGLE_AUTH_URL?: string;
  GOOGLE_TOKEN_URL?: string;

  /** Skill shelf backend: GitHub when both are set, otherwise the Durable Object (dev). */
  GITHUB_TOKEN?: string;
  /** "owner/repo" */
  GITHUB_REPO?: string;
  /** Commit skills to this branch and keep a pull request into the default branch open. Unset or empty: write to the default branch. */
  GITHUB_BRANCH?: string;
  GITHUB_API_BASE?: string;

  /** Optional override of LIMITS.visibilityMs (used by the e2e test). */
  VISIBILITY_MS?: string;
  /** Optional override of RETENTION.messageDays, in milliseconds (used by the e2e test). */
  MESSAGE_RETENTION_MS?: string;
  /** Dev only: multiply presence thresholds (e.g. 0.1) to watch state changes quickly. */
  PRESENCE_SCALE?: string;
}

export type Status = "busy" | "chilling" | "sleeping" | "offline";

export interface ToolOutcome {
  /** JSON-serialisable payload returned to the model as text. */
  data: unknown;
  isError?: boolean;
}

export type TouchKind = "call" | "poll";

export type TouchResult =
  | { ok: true; sessionId: string }
  | { ok: false; reason: "superseded" | "unknown" };

export interface UserRow {
  id: string;
  google_sub: string;
  email: string;
  user_name: string | null;
  role: string;
  duty: string;
  is_admin: number;
  disabled: number;
  created_at: number;
}

export interface AgentRow {
  id: string;
  user_id: string;
  n: number;
  about: string;
  about_updated_at: number | null;
  created_at: number;
}

export type AuthResult =
  | { ok: true; agentId: string; userName: string; userId: string }
  | { ok: false; reason: "unknown" | "revoked" | "expired" | "disabled" };

export interface SessionUser {
  id: string;
  email: string;
  user_name: string | null;
  role: string;
  duty: string;
  is_admin: boolean;
}

export interface SkillFile {
  path: string;
  content: string;
}
