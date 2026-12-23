import type { SkillStore } from "./skills";
import type { SkillFile } from "./types";

// Skill files live in a (public) GitHub repo under skills-pool/<skill-id>/.
// The hub is the only writer; the token is a fine-grained PAT limited to this repo.
// With `branch` set, skills are committed to that branch and one pull request into the default
// branch is kept open, so the repo's main branch can be protected and hold other code too.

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
  constructor(private cfg: { token: string; repo: string; branch?: string; apiBase?: string }) {}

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

  private async fail(res: Response, what: string, permission = "write Contents"): Promise<never> {
    const text = (await res.text()).slice(0, 200);
    // GitHub answers 403 both for rate limits and for a token without the needed permission.
    const limited = res.status === 429 || res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after") || /rate limit/i.test(text);
    if (limited) throw new Error(`github_rate_limited: ${what} (${res.status}) ${text}`);
    if (res.status === 401 || res.status === 403) {
      throw new Error(`github_token_rejected: ${what} (${res.status}); an admin should check that GITHUB_TOKEN has not expired and may ${permission} of ${this.cfg.repo}. ${text}`);
    }
    throw new Error(`github_error: ${what} (${res.status}) ${text}`);
  }

  /** All files below a skill directory (recursive), with their blob shas. */
  private async tree(skillId: string, ref = this.cfg.branch): Promise<Entry[] | null> {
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

  private async defaultBranch(): Promise<string> {
    const res = await this.gh("GET", "");
    if (!res.ok) await this.fail(res, "read repository");
    return ((await res.json()) as { default_branch: string }).default_branch;
  }

  /** Checked before every write: GitHub can be set to delete a branch when its pull request is merged. */
  private async ensureBranch(): Promise<void> {
    const { branch } = this.cfg;
    if (!branch) return;
    const res = await this.gh("GET", `/git/ref/heads/${branch}`);
    if (res.ok) return;
    if (res.status !== 404) await this.fail(res, `read branch ${branch}`);
    const base = await this.gh("GET", `/git/ref/heads/${await this.defaultBranch()}`);
    if (!base.ok) await this.fail(base, "read default branch");
    const { object } = (await base.json()) as { object: { sha: string } };
    const made = await this.gh("POST", "/git/refs", { ref: `refs/heads/${branch}`, sha: object.sha });
    if (!made.ok) await this.fail(made, `create branch ${branch}`);
  }

  /** Makes sure a pull request from the shelf branch is open; null when there is nothing to merge. */
  async syncPull(): Promise<string | null> {
    const { branch, repo } = this.cfg;
    if (!branch) return null;
    const base = await this.defaultBranch();
    if (base === branch) return null;
    const permission = "read and write Pull requests";
    const head = `${repo.split("/")[0]}:${branch}`;
    const open = await this.gh("GET", `/pulls?state=open&head=${encodeURIComponent(head)}&base=${encodeURIComponent(base)}`);
    if (!open.ok) await this.fail(open, "list pull requests", permission);
    const found = ((await open.json()) as { html_url: string }[])[0];
    if (found) return found.html_url;
    const res = await this.gh("POST", "/pulls", {
      title: "chore(skills): sync the skill shelf",
      head: branch,
      base,
      body:
        `Agent Office 書櫃的異動，由 Hub 自動建立；之後的上架、更新與刪除會繼續累積在這個 PR。\n\n` +
        `請用 **Create a merge commit** 合併，不要用 squash 或 rebase：Hub 以 commit sha 鎖定每個 skill 的版本，squash 之後分支還在的話，下一個 PR 也容易衝突。\n\n` +
        `這些 skill 上架後就能在書櫃使用；合併不等於「已審核」，審核請在管理頁進行。`,
    });
    if (res.ok) return ((await res.json()) as { html_url: string }).html_url;
    if (res.status === 422) {
      const text = await res.text();
      if (/no commits between/i.test(text)) return null; // e.g. deleting a skill whose files never reached the default branch
      throw new Error(`github_error: open pull request (422) ${text.slice(0, 200)}`);
    }
    return this.fail(res, "open pull request", permission);
  }

  async put(skillId: string, files: SkillFile[], message: string): Promise<string> {
    await this.ensureBranch();
    const { branch } = this.cfg;
    const existing = (await this.tree(skillId)) ?? [];
    const bySha = new Map(existing.map((e) => [e.path, e.sha]));
    let commit = "";
    const wanted = new Set<string>();
    for (const f of files) {
      const path = `${ROOT}/${skillId}/${f.path}`;
      wanted.add(path);
      const res = await this.gh("PUT", `/contents/${path}`, { message, branch, content: b64encode(f.content), ...(bySha.has(path) ? { sha: bySha.get(path) } : {}) });
      if (!res.ok) await this.fail(res, `write ${path}`);
      commit = ((await res.json()) as { commit: { sha: string } }).commit.sha;
    }
    for (const e of existing) {
      if (wanted.has(e.path)) continue;
      const res = await this.gh("DELETE", `/contents/${e.path}`, { message, branch, sha: e.sha });
      if (!res.ok) await this.fail(res, `delete ${e.path}`);
      commit = ((await res.json()) as { commit: { sha: string } }).commit.sha;
    }
    return commit;
  }

  async get(skillId: string, sha?: string): Promise<{ files: SkillFile[]; sha: string } | null> {
    const ref = sha ?? this.cfg.branch;
    const entries = await this.tree(skillId, ref);
    if (!entries || entries.length === 0) return null;
    const prefix = `${ROOT}/${skillId}/`;
    const files: SkillFile[] = [];
    for (const e of entries) {
      const res = await this.gh("GET", `/contents/${e.path}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`);
      if (!res.ok) await this.fail(res, `read ${e.path}`);
      const body = (await res.json()) as { content?: string; encoding?: string };
      files.push({ path: e.path.slice(prefix.length), content: body.encoding === "base64" ? b64decode(body.content ?? "") : (body.content ?? "") });
    }
    let version = sha;
    if (!version) {
      const res = await this.gh("GET", `/commits?path=${encodeURIComponent(`${ROOT}/${skillId}`)}&per_page=1${ref ? `&sha=${encodeURIComponent(ref)}` : ""}`);
      if (!res.ok) await this.fail(res, "latest commit");
      version = ((await res.json()) as { sha: string }[])[0]?.sha ?? "";
    }
    return { files, sha: version };
  }

  async remove(skillId: string, message: string): Promise<void> {
    await this.ensureBranch();
    const { branch } = this.cfg;
    const existing = (await this.tree(skillId)) ?? [];
    for (const e of existing) {
      const res = await this.gh("DELETE", `/contents/${e.path}`, { message, branch, sha: e.sha });
      if (!res.ok) await this.fail(res, `delete ${e.path}`);
    }
  }
}
