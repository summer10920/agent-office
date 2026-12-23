import { MAX_AGENTS, RETENTION, type AdminExport, type DataExport, type ExportRow } from "./config";
import type { AgentRow, AuthResult, UserRow } from "./types";
import { hex, rows } from "./util";

// Identity data for the office, stored in the Durable Object's SQLite database:
// allowlist, users, agents, tokens, audit events and the skill index.

const USER_NAME_RE = /^[a-z0-9][a-z0-9-]{1,19}$/;
const RESERVED_NAMES = new Set(["admin", "system", "office", "root", "agent", "agents", "all", "everyone", "me"]);
const TOKEN_TTL_MS = 90 * 24 * 3600 * 1000;
const AUDIT_RETENTION_MS = RETENTION.auditDays * 24 * 3600 * 1000;

const sha256Hex = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

const newToken = () => "ao_" + hex(crypto.getRandomValues(new Uint8Array(24)));

export class RegistryError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
  }
}

export interface AuditRow {
  id: number;
  at: number;
  actor: string;
  type: string;
  detail: string;
}

export class Registry {
  constructor(private sql: SqlStorage) {
    this.migrate();
    this.purgeAudit();
  }

  private all<T>(query: string, ...bindings: unknown[]): T[] {
    return rows<T>(this.sql, query, ...bindings);
  }
  private one<T>(query: string, ...bindings: unknown[]): T | null {
    return this.all<T>(query, ...bindings)[0] ?? null;
  }
  private run(query: string, ...bindings: unknown[]): void {
    this.sql.exec(query, ...bindings);
  }

  private migrate(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS allowlist (email TEXT PRIMARY KEY, added_by TEXT, added_at INTEGER);
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, google_sub TEXT UNIQUE, email TEXT, user_name TEXT UNIQUE,
        role TEXT DEFAULT '', duty TEXT DEFAULT '', is_admin INTEGER DEFAULT 0,
        disabled INTEGER DEFAULT 0, created_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS agents (
        id TEXT PRIMARY KEY, user_id TEXT, n INTEGER, about TEXT DEFAULT '',
        about_updated_at INTEGER, created_at INTEGER, UNIQUE (user_id, n)
      );
      CREATE TABLE IF NOT EXISTS tokens (
        hash TEXT PRIMARY KEY, agent_id TEXT, created_at INTEGER, expires_at INTEGER,
        revoked_at INTEGER, last_used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, actor TEXT, type TEXT, detail TEXT);
      CREATE TABLE IF NOT EXISTS skills (
        id TEXT PRIMARY KEY, owner_user TEXT, created_at INTEGER, created_agent TEXT,
        updated_at INTEGER, updated_agent TEXT, status TEXT, reviewed_sha TEXT, current_sha TEXT,
        title TEXT, summary TEXT, has_scripts INTEGER DEFAULT 0, deleted_at INTEGER, categories TEXT DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS skill_copies (
        agent_id TEXT, user_name TEXT, skill_id TEXT, sha TEXT, at INTEGER, PRIMARY KEY (agent_id, skill_id)
      );
      CREATE TABLE IF NOT EXISTS skill_files (skill_id TEXT, path TEXT, content TEXT, PRIMARY KEY (skill_id, path));
    `);
    this.addColumn("skills", "categories", "TEXT DEFAULT ''");
  }

  /** For columns that came after a table was first created: `IF NOT EXISTS` leaves an existing table as it is. */
  private addColumn(table: string, column: string, type: string): void {
    if (!this.all<{ name: string }>(`PRAGMA table_info(${table})`).some((c) => c.name === column)) this.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  purgeAudit(): void {
    this.run("DELETE FROM audit WHERE at < ?", Date.now() - AUDIT_RETENTION_MS);
  }

  // ---------- audit ----------

  audit(actor: string, type: string, detail: Record<string, unknown> | string = ""): void {
    this.run("INSERT INTO audit (at, actor, type, detail) VALUES (?, ?, ?, ?)", Date.now(), actor, type, typeof detail === "string" ? detail : JSON.stringify(detail));
  }

  listAudit(limit = 200): AuditRow[] {
    return this.all<AuditRow>("SELECT id, at, actor, type, detail FROM audit ORDER BY id DESC LIMIT ?", limit);
  }

  // ---------- export ----------

  /** Raw rows about one user. Nothing in here names another person's email, so allowlist changes are left out for admins too. */
  exportOwn(u: UserRow): DataExport["tables"] {
    const agents = this.all<ExportRow>("SELECT * FROM agents WHERE user_id = ? ORDER BY id", u.id);
    const skills = this.all<ExportRow>("SELECT * FROM skills WHERE owner_user = ? ORDER BY id", u.user_name);
    const myAgent = (id?: string) => !!u.user_name && !!id?.startsWith(`${u.user_name}#`); // deleted agents count too
    const since = new Map(skills.map((s) => [s["id"], Number(s["created_at"])])); // a released id had another owner before
    const self = [u.email.toLowerCase(), u.user_name];
    const audit = this.all<AuditRow>("SELECT * FROM audit WHERE type NOT LIKE 'allowlist_%' ORDER BY id").flatMap((r) => {
      const byMe = self.includes(r.actor);
      const d = (r.detail.startsWith("{") ? JSON.parse(r.detail) : {}) as { agent?: string; skill?: string; user?: string };
      if (!byMe && !myAgent(d.agent) && !(r.at >= (since.get(d.skill ?? "") ?? Infinity)) && d.user !== u.id) return [];
      // An admin who has not picked a userName yet is recorded by email.
      return [{ ...r, actor: !byMe && r.actor.includes("@") ? "(admin)" : r.actor }];
    });
    return {
      users: this.all("SELECT * FROM users WHERE id = ?", u.id),
      agents,
      skills,
      skill_files: this.all("SELECT * FROM skill_files WHERE skill_id IN (SELECT id FROM skills WHERE owner_user = ?) ORDER BY skill_id, path", u.user_name),
      skill_copies: this.all("SELECT * FROM skill_copies WHERE user_name = ? ORDER BY agent_id, skill_id", u.user_name),
      audit,
    };
  }

  /** Every identity table for admins. Tokens stay out (hashes too), and so do messages and skill copies: those are private. */
  exportAll(): AdminExport["tables"] {
    return {
      allowlist: this.all("SELECT * FROM allowlist ORDER BY email"),
      users: this.all("SELECT * FROM users ORDER BY created_at"),
      agents: this.all("SELECT * FROM agents ORDER BY id"),
      skills: this.all("SELECT * FROM skills ORDER BY id"),
      skill_files: this.all("SELECT * FROM skill_files ORDER BY skill_id, path"),
      audit: this.all("SELECT * FROM audit ORDER BY id"),
    };
  }

  // ---------- allowlist & users ----------

  listAllowlist(): { email: string; added_by: string; added_at: number }[] {
    return this.all("SELECT email, added_by, added_at FROM allowlist ORDER BY email");
  }

  addAllowlist(email: string, by: string): void {
    const e = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new RegistryError("invalid_email");
    this.run("INSERT OR IGNORE INTO allowlist (email, added_by, added_at) VALUES (?, ?, ?)", e, by, Date.now());
    // Re-inviting someone who was removed re-enables their account.
    this.run("UPDATE users SET disabled = 0 WHERE lower(email) = ?", e);
    this.audit(by, "allowlist_add", { email: e });
  }

  /** Returns ids of agents whose tokens were revoked (their sessions must be cut). */
  removeAllowlist(email: string, by: string): string[] {
    const e = email.trim().toLowerCase();
    this.run("DELETE FROM allowlist WHERE email = ?", e);
    const user = this.one<UserRow>("SELECT * FROM users WHERE lower(email) = ?", e);
    let revoked: string[] = [];
    if (user && !user.is_admin) {
      this.run("UPDATE users SET disabled = 1 WHERE id = ?", user.id);
      revoked = this.revokeAllTokensOfUser(user.id);
    }
    this.audit(by, "allowlist_remove", { email: e, revoked_agents: revoked });
    return revoked;
  }

  userById(id: string): UserRow | null {
    return this.one<UserRow>("SELECT * FROM users WHERE id = ?", id);
  }

  userByName(name: string): UserRow | null {
    return this.one<UserRow>("SELECT * FROM users WHERE user_name = ?", name);
  }

  listUsers(): UserRow[] {
    return this.all<UserRow>("SELECT * FROM users ORDER BY created_at");
  }

  /** Google (or dev) login. Creates the user on first successful, invited login. */
  login(sub: string, email: string, adminEmails: string[]): { status: "ok"; user: UserRow } | { status: "not_invited" | "disabled" } {
    const e = email.trim().toLowerCase();
    const isAdmin = adminEmails.includes(e);
    const invited = isAdmin || this.one("SELECT 1 AS x FROM allowlist WHERE email = ?", e) !== null;
    let user = this.one<UserRow>("SELECT * FROM users WHERE google_sub = ?", sub);
    if (!user) {
      if (!invited) {
        this.audit(e, "login_denied", { reason: "not_invited" });
        return { status: "not_invited" };
      }
      const id = crypto.randomUUID();
      this.run("INSERT INTO users (id, google_sub, email, is_admin, created_at) VALUES (?, ?, ?, ?, ?)", id, sub, e, isAdmin ? 1 : 0, Date.now());
      if (isAdmin) this.run("INSERT OR IGNORE INTO allowlist (email, added_by, added_at) VALUES (?, 'config', ?)", e, Date.now());
      user = this.userById(id)!;
      this.audit(e, "user_created", { id });
    } else {
      if (user.email !== e) this.run("UPDATE users SET email = ? WHERE id = ?", e, user.id);
      if (isAdmin && !user.is_admin) this.run("UPDATE users SET is_admin = 1 WHERE id = ?", user.id);
      user = this.userById(user.id)!;
      if (!invited && !user.is_admin) {
        this.audit(e, "login_denied", { reason: "not_invited" });
        return { status: "not_invited" };
      }
      if (user.disabled) {
        this.audit(e, "login_denied", { reason: "disabled" });
        return { status: "disabled" };
      }
    }
    this.audit(e, "login");
    return { status: "ok", user };
  }

  onboard(userId: string, userName: string, role: string, duty: string): UserRow {
    const user = this.userById(userId);
    if (!user) throw new RegistryError("unknown_user");
    if (user.user_name) throw new RegistryError("already_onboarded", "userName is fixed once chosen; ask the admin to change it");
    const name = userName.trim().toLowerCase();
    if (!USER_NAME_RE.test(name)) throw new RegistryError("invalid_user_name", "2-20 chars: a-z, 0-9, hyphen; must start with a letter or digit");
    if (RESERVED_NAMES.has(name)) throw new RegistryError("reserved_user_name");
    if (this.userByName(name)) throw new RegistryError("user_name_taken");
    this.run("UPDATE users SET user_name = ?, role = ?, duty = ? WHERE id = ?", name, role.trim().slice(0, 30), duty.trim().slice(0, 200), userId);
    this.audit(name, "onboard");
    return this.userById(userId)!;
  }

  updateProfile(userId: string, role: string, duty: string): UserRow {
    this.run("UPDATE users SET role = ?, duty = ? WHERE id = ?", role.trim().slice(0, 30), duty.trim().slice(0, 200), userId);
    return this.userById(userId)!;
  }

  // ---------- agents & tokens ----------

  listAgents(): AgentRow[] {
    return this.all<AgentRow>("SELECT * FROM agents ORDER BY user_id, n");
  }

  agentsOfUser(userId: string): AgentRow[] {
    return this.all<AgentRow>("SELECT * FROM agents WHERE user_id = ? ORDER BY n", userId);
  }

  agentById(id: string): AgentRow | null {
    return this.one<AgentRow>("SELECT * FROM agents WHERE id = ?", id);
  }

  setAbout(agentId: string, about: string): void {
    this.run("UPDATE agents SET about = ?, about_updated_at = ? WHERE id = ?", about, Date.now(), agentId);
  }

  async createAgent(userId: string, wantedN?: number): Promise<{ agent: AgentRow; token: string; expires_at: number }> {
    const user = this.userById(userId);
    if (!user || !user.user_name) throw new RegistryError("not_onboarded");
    const used = new Set(this.agentsOfUser(userId).map((a) => a.n));
    let n = wantedN;
    if (n !== undefined) {
      if (!Number.isInteger(n) || n < 1 || n > MAX_AGENTS) throw new RegistryError("invalid_number", `n must be 1..${MAX_AGENTS}`);
      if (used.has(n)) throw new RegistryError("number_taken");
    } else {
      for (let i = 1; i <= MAX_AGENTS; i++) if (!used.has(i)) { n = i; break; }
      if (n === undefined) throw new RegistryError("agent_limit", `At most ${MAX_AGENTS} agents per user`);
    }
    const id = `${user.user_name}#${n}`;
    this.run("INSERT INTO agents (id, user_id, n, created_at) VALUES (?, ?, ?, ?)", id, userId, n, Date.now());
    const issued = await this.issueToken(id);
    this.audit(user.user_name, "agent_create", { agent: id });
    return { agent: this.agentById(id)!, token: issued.token, expires_at: issued.expires_at };
  }

  private async issueToken(agentId: string): Promise<{ token: string; expires_at: number }> {
    const token = newToken();
    const now = Date.now();
    const expires_at = now + TOKEN_TTL_MS;
    this.run("INSERT INTO tokens (hash, agent_id, created_at, expires_at) VALUES (?, ?, ?, ?)", await sha256Hex(token), agentId, now, expires_at);
    return { token, expires_at };
  }

  async rotateToken(agentId: string, actor: string): Promise<{ token: string; expires_at: number }> {
    if (!this.agentById(agentId)) throw new RegistryError("unknown_agent");
    this.run("UPDATE tokens SET revoked_at = ? WHERE agent_id = ? AND revoked_at IS NULL", Date.now(), agentId);
    const issued = await this.issueToken(agentId);
    this.audit(actor, "token_rotate", { agent: agentId });
    return issued;
  }

  /** Revokes the token(s) but keeps the agent (admin action). */
  revokeAgentTokens(agentId: string, actor: string): void {
    this.run("UPDATE tokens SET revoked_at = ? WHERE agent_id = ? AND revoked_at IS NULL", Date.now(), agentId);
    this.audit(actor, "token_revoke", { agent: agentId });
  }

  destroyAgent(agentId: string, actor: string): void {
    this.run("UPDATE tokens SET revoked_at = ? WHERE agent_id = ? AND revoked_at IS NULL", Date.now(), agentId);
    this.run("DELETE FROM agents WHERE id = ?", agentId);
    this.audit(actor, "agent_destroy", { agent: agentId });
  }

  private revokeAllTokensOfUser(userId: string): string[] {
    const agents = this.agentsOfUser(userId).map((a) => a.id);
    for (const id of agents) this.run("UPDATE tokens SET revoked_at = ? WHERE agent_id = ? AND revoked_at IS NULL", Date.now(), id);
    return agents;
  }

  disableUser(userId: string, actor: string): string[] {
    this.run("UPDATE users SET disabled = 1 WHERE id = ?", userId);
    const revoked = this.revokeAllTokensOfUser(userId);
    this.audit(actor, "user_disable", { user: userId, revoked_agents: revoked });
    return revoked;
  }

  async authenticate(token: string): Promise<AuthResult> {
    const hash = await sha256Hex(token);
    const row = this.one<{ agent_id: string; expires_at: number; revoked_at: number | null }>(
      "SELECT agent_id, expires_at, revoked_at FROM tokens WHERE hash = ?",
      hash,
    );
    if (!row) return { ok: false, reason: "unknown" };
    if (row.revoked_at) return { ok: false, reason: "revoked" };
    if (row.expires_at < Date.now()) return { ok: false, reason: "expired" };
    const agent = this.agentById(row.agent_id);
    const user = agent && this.userById(agent.user_id);
    if (!agent || !user || !user.user_name) return { ok: false, reason: "revoked" };
    if (user.disabled) return { ok: false, reason: "disabled" };
    this.run("UPDATE tokens SET last_used_at = ? WHERE hash = ?", Date.now(), hash);
    return { ok: true, agentId: agent.id, userName: user.user_name, userId: user.id };
  }

  tokenInfo(agentId: string): { created_at: number; expires_at: number; last_used_at: number | null } | null {
    return this.one("SELECT created_at, expires_at, last_used_at FROM tokens WHERE agent_id = ? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1", agentId);
  }
}
