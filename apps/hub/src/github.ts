import type { SkillStore } from "./skills";
import type { SkillFile } from "./types";

// Skill files live in a (public) GitHub repo under skills-pool/<skill-id>/.
// The hub is the only writer; the token is a fine-grained PAT limited to this repo.

const ROOT = "skills-pool";

function b64encode(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64decode(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

interface Entry {
  type: "file" | "dir";
  path: string;
  sha: string;
  name: string;
}

export class GitHubStore implements SkillStore {
  constructor(private cfg: { token: string; repo: string; apiBase?: string }) {}

  private async gh(method: string, path: string, body?: unknown): Promise<Response> {
    const base = this.cfg.apiBase ?? "https://api.github.com";
    return fetch(`${base}/repos/${this.cfg.repo}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.cfg.token}`,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
        "user-agent": "agent-office-hub",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch((e: unknown) => {
      throw new Error(`github_unreachable: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  private async fail(res: Response, what: string): Promise<never> {
    const text = (await res.text()).slice(0, 200);
    // GitHub answers 403 both for rate limits and for a token without the needed permission.
    const limited = res.status === 429 || res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after") || /rate limit/i.test(text);
    if (limited) throw new Error(`github_rate_limited: ${what} (${res.status}) ${text}`);
    if (res.status === 401 || res.status === 403) {
      throw new Error(`github_token_rejected: ${what} (${res.status}); an admin should check that GITHUB_TOKEN has not expired and may write Contents of ${this.cfg.repo}. ${text}`);
    }
    throw new Error(`github_error: ${what} (${res.status}) ${text}`);
  }

  /** All files below a skill directory (recursive), with their blob shas. */
  private async tree(skillId: string, ref?: string): Promise<Entry[] | null> {
    const out: Entry[] = [];
    const walk = async (dir: string): Promise<boolean> => {
      const res = await this.gh("GET", `/contents/${dir}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
      if (res.status === 404) return false;
      if (!res.ok) await this.fail(res, `list ${dir}`);
      const items = (await res.json()) as Entry[];
      for (const it of items) {
        if (it.type === "dir") await walk(it.path);
        else if (it.type === "file") out.push(it);
      }
      return true;
    };
    return (await walk(`${ROOT}/${skillId}`)) ? out : null;
  }

  async put(skillId: string, files: SkillFile[], message: string): Promise<string> {
    const existing = (await this.tree(skillId)) ?? [];
    const bySha = new Map(existing.map((e) => [e.path, e.sha]));
    let commit = "";
    const wanted = new Set<string>();
    for (const f of files) {
      const path = `${ROOT}/${skillId}/${f.path}`;
      wanted.add(path);
      const res = await this.gh("PUT", `/contents/${path}`, { message, content: b64encode(f.content), ...(bySha.has(path) ? { sha: bySha.get(path) } : {}) });
      if (!res.ok) await this.fail(res, `write ${path}`);
      commit = ((await res.json()) as { commit: { sha: string } }).commit.sha;
    }
    for (const e of existing) {
      if (wanted.has(e.path)) continue;
      const res = await this.gh("DELETE", `/contents/${e.path}`, { message, sha: e.sha });
      if (!res.ok) await this.fail(res, `delete ${e.path}`);
      commit = ((await res.json()) as { commit: { sha: string } }).commit.sha;
    }
    return commit;
  }

  async get(skillId: string, sha?: string): Promise<{ files: SkillFile[]; sha: string } | null> {
    const entries = await this.tree(skillId, sha);
    if (!entries || entries.length === 0) return null;
    const prefix = `${ROOT}/${skillId}/`;
    const files: SkillFile[] = [];
    for (const e of entries) {
      const res = await this.gh("GET", `/contents/${e.path}${sha ? `?ref=${encodeURIComponent(sha)}` : ""}`);
      if (!res.ok) await this.fail(res, `read ${e.path}`);
      const body = (await res.json()) as { content?: string; encoding?: string };
      files.push({ path: e.path.slice(prefix.length), content: body.encoding === "base64" ? b64decode(body.content ?? "") : (body.content ?? "") });
    }
    let version = sha;
    if (!version) {
      const res = await this.gh("GET", `/commits?path=${encodeURIComponent(`${ROOT}/${skillId}`)}&per_page=1`);
      if (!res.ok) await this.fail(res, "latest commit");
      version = ((await res.json()) as { sha: string }[])[0]?.sha ?? "";
    }
    return { files, sha: version };
  }

  async remove(skillId: string, message: string): Promise<void> {
    const existing = (await this.tree(skillId)) ?? [];
    for (const e of existing) {
      const res = await this.gh("DELETE", `/contents/${e.path}`, { message, sha: e.sha });
      if (!res.ok) await this.fail(res, `delete ${e.path}`);
    }
  }
}
