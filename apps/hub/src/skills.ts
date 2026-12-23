import type { SkillFile } from "./types";

// Skill shelf rules: ownership, tombstones, validation, secret scan,
// "unreviewed" marks and sha pinning. File storage is pluggable (GitHub or the DO's SQLite).

export const SKILL_ID_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const SKILL_LIMITS = { maxFiles: 12, maxFileBytes: 64 * 1024, maxTotalBytes: 256 * 1024 } as const;
const ALLOWED_EXT = new Set(["md", "txt", "json", "yaml", "yml", "toml", "csv", "py", "sh", "js", "ts"]);
const SCRIPT_EXT = new Set(["py", "sh", "js", "ts"]);
const META_PATH = ".meta.json";

export interface SkillStore {
  /** Replace all files of the skill; resolves to a version id (commit sha / content hash). */
  put(skillId: string, files: SkillFile[], message: string): Promise<string>;
  get(skillId: string, sha?: string): Promise<{ files: SkillFile[]; sha: string } | null>;
  remove(skillId: string, message: string): Promise<void>;
  /** Keeps a pull request open for the stored changes; resolves to its URL, or null when there is none. */
  syncPull?(): Promise<string | null>;
}

export class SkillError extends Error {
  constructor(public code: string, message?: string, public extra: Record<string, unknown> = {}) {
    super(message ?? code);
  }
}

// ---------- validation ----------

const SECRET_PATTERNS: [string, RegExp][] = [
  ["private key block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["AWS access key id", /\bAKIA[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ["GitHub fine-grained token", /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ["Slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Agent Office token", /\bao_[0-9a-f]{48}\b/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/],
  ["hard-coded credential", /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*["'][^"'\s]{12,}["']/i],
];

export function scanSecrets(files: SkillFile[]): { path: string; kind: string } | null {
  for (const f of files) {
    for (const [kind, re] of SECRET_PATTERNS) if (re.test(f.content)) return { path: f.path, kind };
  }
  return null;
}

export interface ValidSkill {
  files: SkillFile[];
  title: string;
  summary: string;
  hasScripts: boolean;
}

export function validateSkill(skillId: unknown, filesIn: unknown): ValidSkill & { skillId: string } {
  if (typeof skillId !== "string" || !SKILL_ID_RE.test(skillId)) {
    throw new SkillError("invalid_skill_id", "skill_id must be 2-40 chars: a-z, 0-9, hyphen, starting with a letter or digit");
  }
  if (!Array.isArray(filesIn) || filesIn.length === 0) throw new SkillError("no_files", "files must be a non-empty array of {path, content}");
  if (filesIn.length > SKILL_LIMITS.maxFiles) throw new SkillError("too_many_files", `at most ${SKILL_LIMITS.maxFiles} files`);

  const seen = new Set<string>();
  const files: SkillFile[] = [];
  let total = 0;
  const enc = new TextEncoder();
  for (const raw of filesIn as unknown[]) {
    const f = raw as Partial<SkillFile> | null;
    if (!f || typeof f.path !== "string" || typeof f.content !== "string") throw new SkillError("invalid_file", "each file needs string path and content");
    const path = f.path;
    if (!/^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(path) || path.split("/").some((s) => s === ".." || s === ".") || path.startsWith(".")) {
      throw new SkillError("invalid_path", `bad file path: ${path.slice(0, 60)}`);
    }
    if (path === META_PATH || path.endsWith("/" + META_PATH)) throw new SkillError("reserved_path", `${META_PATH} is written by the hub`);
    const ext = path.includes(".") ? path.split(".").pop()!.toLowerCase() : "";
    if (!ALLOWED_EXT.has(ext)) throw new SkillError("extension_not_allowed", `extension .${ext || "(none)"} is not allowed`, { allowed: [...ALLOWED_EXT] });
    if (seen.has(path)) throw new SkillError("duplicate_path", path);
    seen.add(path);
    const bytes = enc.encode(f.content).length;
    if (bytes > SKILL_LIMITS.maxFileBytes) throw new SkillError("file_too_large", `${path} exceeds ${SKILL_LIMITS.maxFileBytes} bytes`);
    total += bytes;
    files.push({ path, content: f.content });
  }
  if (total > SKILL_LIMITS.maxTotalBytes) throw new SkillError("skill_too_large", `total exceeds ${SKILL_LIMITS.maxTotalBytes} bytes`);
  const main = files.find((f) => f.path === "SKILL.md");
  if (!main) throw new SkillError("missing_skill_md", "a skill needs a SKILL.md at its root");

  const hit = scanSecrets(files);
  if (hit) {
    // Never echo the matched text itself.
    throw new SkillError("secret_detected", `looks like a secret (${hit.kind}) in ${hit.path}; remove it and publish again`);
  }

  const { title, summary } = describe(main.content, skillId);
  const hasScripts = files.some((f) => SCRIPT_EXT.has(f.path.split(".").pop()!.toLowerCase()));
  return { skillId, files, title, summary, hasScripts };
}

function unquote(v: string): string {
  return v.trim().replace(/^(["'])([\s\S]*)\1$/, "$2");
}

/**
 * Reads `name` and `description` from the SKILL.md frontmatter. Descriptions may span several lines
 * (plain continuation lines or YAML block scalars `>` / `|`); they are joined into one readable text.
 */
function describe(md: string, fallback: string): { title: string; summary: string } {
  let title = "";
  let summary = "";
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (fm) {
    const lines = fm[1]!.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(name|description)\s*:\s*(.*)$/.exec(lines[i]!);
      if (!m) continue;
      const first = m[2]!.trim();
      const block = /^[>|][+-]?$/.test(first);
      const parts: string[] = block || first === "" ? [] : [first];
      // Following indented lines belong to the same value.
      while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1]!)) parts.push(lines[++i]!.trim());
      const value = unquote(parts.join(block && first.startsWith("|") ? "\n" : " "));
      if (m[1] === "name") title = value;
      else summary = value;
    }
  }
  if (!title) {
    const h = /^#\s+(.+)$/m.exec(md);
    title = h ? h[1]!.trim() : fallback;
  }
  if (!summary) {
    const body = md.replace(/^---[\s\S]*?---/, "").split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#"));
    summary = (body ?? "").trim();
  }
  return { title: title.slice(0, 80), summary: summary.slice(0, 1000) };
}

// ---------- service ----------

interface SkillRow {
  id: string;
  owner_user: string;
  created_at: number;
  created_agent: string;
  updated_at: number;
  updated_agent: string;
  status: "unreviewed" | "reviewed";
  reviewed_sha: string | null;
  current_sha: string | null;
  title: string;
  summary: string;
  has_scripts: number;
  deleted_at: number | null;
}

export interface SkillSummary {
  id: string;
  title: string;
  summary: string;
  contributor: string;
  created_at: string;
  updated_at: string;
  status: "unreviewed" | "reviewed";
  /** reviewed AND the reviewed version is the current one */
  reviewed: boolean;
  has_scripts: boolean;
  sha: string | null;
}

const iso = (ms: number) => new Date(ms).toISOString();

export class SkillService {
  constructor(
    private sql: SqlStorage,
    private store: SkillStore,
    private audit: (actor: string, type: string, detail: Record<string, unknown>) => void,
  ) {}

  private writing: Promise<unknown> = Promise.resolve();

  /** One write at a time: ownership is checked before slow storage calls, and GitHub rejects parallel writes to a repo. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writing.then(fn, fn);
    this.writing = run.catch(() => {});
    return run;
  }

  /** The change is already stored, so a pull request that cannot be opened is audited instead of failing the call. */
  private async syncPull(skillId: string): Promise<string | undefined> {
    try {
      return (await this.store.syncPull?.()) ?? undefined;
    } catch (e) {
      this.audit("hub", "skill_pr_failed", { skill: skillId, error: e instanceof Error ? e.message : String(e) });
      return undefined;
    }
  }

  private all<T>(q: string, ...b: unknown[]): T[] {
    return this.sql.exec(q, ...b).toArray() as unknown as T[];
  }
  private row(id: string): SkillRow | null {
    return this.all<SkillRow>("SELECT * FROM skills WHERE id = ?", id)[0] ?? null;
  }
  private run(q: string, ...b: unknown[]): void {
    this.sql.exec(q, ...b);
  }

  private summary(r: SkillRow): SkillSummary {
    return {
      id: r.id,
      title: r.title,
      summary: r.summary,
      contributor: r.owner_user,
      created_at: iso(r.created_at),
      updated_at: iso(r.updated_at),
      status: r.status,
      reviewed: r.status === "reviewed" && r.reviewed_sha !== null && r.reviewed_sha === r.current_sha,
      has_scripts: r.has_scripts === 1,
      sha: r.current_sha,
    };
  }

  list(query = ""): SkillSummary[] {
    const q = query.trim().toLowerCase();
    return this.all<SkillRow>("SELECT * FROM skills WHERE deleted_at IS NULL ORDER BY updated_at DESC")
      .filter((r) => !q || `${r.id} ${r.title} ${r.summary} ${r.owner_user}`.toLowerCase().includes(q))
      .map((r) => this.summary(r));
  }

  tombstones(): { id: string; owner: string; deleted_at: string }[] {
    return this.all<SkillRow>("SELECT * FROM skills WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC").map((r) => ({
      id: r.id,
      owner: r.owner_user,
      deleted_at: iso(r.deleted_at!),
    }));
  }

  countsByUser(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const r of this.all<SkillRow>("SELECT owner_user FROM skills WHERE deleted_at IS NULL")) out[r.owner_user] = (out[r.owner_user] ?? 0) + 1;
    return out;
  }

  async publish(userName: string, agentId: string, skillId: unknown, filesIn: unknown, sessionId?: string) {
    const v = validateSkill(skillId, filesIn);
    return this.exclusive(() => this.publishValid(userName, agentId, v, sessionId));
  }

  private async publishValid(userName: string, agentId: string, v: ReturnType<typeof validateSkill>, sessionId?: string) {
    const existing = this.row(v.skillId);
    if (existing && existing.owner_user !== userName) {
      throw new SkillError(
        existing.deleted_at ? "skill_id_reserved" : "not_owner",
        existing.deleted_at
          ? `skill_id "${v.skillId}" is reserved for its original contributor`
          : `skill "${v.skillId}" belongs to ${existing.owner_user}; only they (or an admin) can update it`,
      );
    }
    const now = Date.now();
    const created = !existing;
    const meta = {
      owner: { user: userName },
      created: { at: iso(existing?.created_at ?? now), agent: existing?.created_agent ?? agentId, session_id: sessionId ?? null },
      updated: { at: iso(now), agent: agentId, session_id: sessionId ?? null },
      status: "unreviewed",
    };
    const files = [...v.files, { path: META_PATH, content: JSON.stringify(meta, null, 2) + "\n" }];
    const sha = await this.store.put(v.skillId, files, `${created ? "add" : "update"} skill ${v.skillId} by ${userName} (${agentId})`);
    if (created) {
      this.run(
        "INSERT INTO skills (id, owner_user, created_at, created_agent, updated_at, updated_agent, status, current_sha, title, summary, has_scripts) VALUES (?, ?, ?, ?, ?, ?, 'unreviewed', ?, ?, ?, ?)",
        v.skillId, userName, now, agentId, now, agentId, sha, v.title, v.summary, v.hasScripts ? 1 : 0,
      );
    } else {
      // Any update (and re-publishing after a delete) resets the review mark.
      this.run(
        "UPDATE skills SET updated_at = ?, updated_agent = ?, status = 'unreviewed', current_sha = ?, title = ?, summary = ?, has_scripts = ?, deleted_at = NULL WHERE id = ?",
        now, agentId, sha, v.title, v.summary, v.hasScripts ? 1 : 0, v.skillId,
      );
    }
    this.audit(userName, created ? "skill_publish" : "skill_update", { skill: v.skillId, agent: agentId, sha });
    const pull_request = await this.syncPull(v.skillId);
    return { skill_id: v.skillId, sha, created, status: "unreviewed" as const, has_scripts: v.hasScripts, pull_request };
  }

  /** Without a sha this is the version the hub published last, even if the repo was changed some other way since. */
  async fetch(skillId: string, sha?: string) {
    const r = this.row(skillId);
    if (!r || r.deleted_at) throw new SkillError("not_found", `no skill "${skillId}"`);
    const got = await this.store.get(skillId, sha ?? r.current_sha ?? undefined);
    if (!got) throw new SkillError("version_not_available", sha ? `version ${sha} is not available` : "files not found");
    const summary = this.summary(r);
    summary.reviewed = r.reviewed_sha !== null && got.sha === r.reviewed_sha; // the review covers one version only
    return {
      ...summary,
      sha: got.sha,
      files: got.files.filter((f) => f.path !== META_PATH),
      meta: got.files.find((f) => f.path === META_PATH)?.content ?? null,
      warning: !summary.reviewed
        ? "This skill has not been reviewed by an admin" + (r.has_scripts ? " and contains scripts. Read them before running anything." : ".")
        : undefined,
    };
  }

  remove(actor: { user: string; admin: boolean }, skillId: string, agentId?: string) {
    return this.exclusive(() => this.removeNow(actor, skillId, agentId));
  }

  private async removeNow(actor: { user: string; admin: boolean }, skillId: string, agentId?: string) {
    const r = this.row(skillId);
    if (!r || r.deleted_at) throw new SkillError("not_found", `no skill "${skillId}"`);
    const byOwner = r.owner_user === actor.user;
    if (!byOwner && !actor.admin) throw new SkillError("not_owner", "you can only delete skills you contributed");
    await this.store.remove(skillId, `${byOwner ? "delete" : "takedown"} skill ${skillId} by ${actor.user}`);
    // Tombstone: the id stays reserved for the original contributor.
    this.run("UPDATE skills SET deleted_at = ?, current_sha = NULL WHERE id = ?", Date.now(), skillId);
    this.audit(actor.user, byOwner ? "skill_delete" : "skill_takedown", { skill: skillId, owner: r.owner_user, agent: agentId ?? null });
    const pull_request = await this.syncPull(skillId);
    return { skill_id: skillId, deleted: true, id_reserved_for: r.owner_user, pull_request };
  }

  markReviewed(adminUser: string, skillId: string) {
    const r = this.row(skillId);
    if (!r || r.deleted_at) throw new SkillError("not_found", `no skill "${skillId}"`);
    this.run("UPDATE skills SET status = 'reviewed', reviewed_sha = ? WHERE id = ?", r.current_sha, skillId);
    this.audit(adminUser, "skill_review", { skill: skillId, sha: r.current_sha });
    return this.summary(this.row(skillId)!);
  }

  releaseTombstone(adminUser: string, skillId: string) {
    const r = this.row(skillId);
    if (!r || !r.deleted_at) throw new SkillError("not_found", "no tombstone for that id");
    this.run("DELETE FROM skills WHERE id = ?", skillId);
    this.audit(adminUser, "skill_release_id", { skill: skillId, previous_owner: r.owner_user });
  }
}

// ---------- dev store (Durable Object SQLite) ----------

export class DevSkillStore implements SkillStore {
  constructor(private sql: SqlStorage) {}

  async put(skillId: string, files: SkillFile[]): Promise<string> {
    this.sql.exec("DELETE FROM skill_files WHERE skill_id = ?", skillId);
    for (const f of files) this.sql.exec("INSERT INTO skill_files (skill_id, path, content) VALUES (?, ?, ?)", skillId, f.path, f.content);
    return contentSha(files);
  }

  async get(skillId: string, sha?: string) {
    const files = this.sql.exec("SELECT path, content FROM skill_files WHERE skill_id = ? ORDER BY path", skillId).toArray() as unknown as SkillFile[];
    if (files.length === 0) return null;
    const current = await contentSha(files);
    if (sha && sha !== current) return null; // the dev store only keeps the latest version
    return { files, sha: current };
  }

  async remove(skillId: string): Promise<void> {
    this.sql.exec("DELETE FROM skill_files WHERE skill_id = ?", skillId);
  }
}

async function contentSha(files: SkillFile[]): Promise<string> {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(sorted)));
  return [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("");
}
