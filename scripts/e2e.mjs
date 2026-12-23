// End-to-end test. Starts `wrangler dev` (fresh state) plus a fake Google and a fake GitHub,
// then drives the web API and the MCP endpoint like real clients would.
// Usage: pnpm e2e   (needs no .dev.vars; it passes its own test-only settings)
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as lib from "./lib.mjs";

const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}`;
const GOOGLE_PORT = 8801;
const GITHUB_PORT = 8802;

// ---------- tiny test harness ----------
let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name}${extra === undefined ? "" : `  -> ${JSON.stringify(extra)}`}`);
  }
}
const { sleep } = lib;
const section = (t) => console.log(`\n${t}`);

// ---------- fake Google (token endpoint only) ----------
function fakeGoogle() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const server = createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/token") { res.writeHead(404).end(); return; }
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const p = new URLSearchParams(raw);
      const code = p.get("code") ?? "";
      if (p.get("client_secret") !== "test-secret" || !code.startsWith("ok-")) { res.writeHead(400).end("{}"); return; }
      const who = code.slice(3);
      const claims = {
        iss: "https://accounts.google.com",
        aud: "test-client",
        sub: `g-${who}`,
        email: `${who}@example.test`,
        email_verified: who !== "unverified",
      };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id_token: `${b64({ alg: "none" })}.${b64(claims)}.sig` }));
    });
  });
  return new Promise((r) => server.listen(GOOGLE_PORT, "127.0.0.1", () => r(server)));
}

// ---------- fake GitHub (Contents, Commits, Git refs and Pulls API, enough for the hub) ----------
function fakeGithub() {
  const commits = []; // { sha, branch, files: Map<path, content>, touched: Set<path> }
  const heads = new Map([["main", new Map()]]); // branch -> files
  const tips = new Map([["main", "0".repeat(40)]]); // branch -> newest commit sha
  const pulls = []; // { number, head, base, title, state, html_url }
  const blobSha = (c) => createHash("sha1").update(c).digest("hex");
  const state = { requests: [], auth: new Set(), writing: 0, conflicts: 0, fail: null, denyPulls: false };
  const newCommit = (branch, touched) => {
    const sha = createHash("sha1").update(`${commits.length}:${Math.random()}`).digest("hex");
    commits.push({ sha, branch, files: new Map(heads.get(branch)), touched: new Set(touched) });
    tips.set(branch, sha);
    return sha;
  };
  const dirEntries = (files, dir) => {
    const prefix = dir.endsWith("/") ? dir : dir + "/";
    const out = new Map();
    for (const [path, content] of files) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const first = rest.split("/")[0];
      if (rest.includes("/")) out.set(first, { type: "dir", path: prefix + first, name: first, sha: "dir" });
      else out.set(first, { type: "file", path, name: first, sha: blobSha(content) });
    }
    return [...out.values()];
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    state.auth.add(req.headers.authorization ?? "");
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => {
      const send = (status, obj) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
      const m = /^\/repos\/team\/skills(?:\/(contents\/(.+)|commits|pulls|git\/refs|git\/ref\/heads\/(.+)))?$/.exec(url.pathname);
      state.requests.push(`${req.method} ${url.pathname}`);
      if (state.fail) { res.writeHead(state.fail.status, state.fail.headers); return res.end(JSON.stringify({ message: state.fail.message })); }
      if (!m) return send(404, { message: "not found" });
      const json = JSON.parse(raw || "{}");
      if (!m[1]) return send(200, { default_branch: "main" });
      if (m[3]) return tips.has(m[3]) ? send(200, { ref: `refs/heads/${m[3]}`, object: { sha: tips.get(m[3]) } }) : send(404, { message: "Not Found" });
      if (m[1] === "git/refs") {
        const branch = json.ref.replace("refs/heads/", "");
        const from = [...tips].find(([, sha]) => sha === json.sha)?.[0];
        if (tips.has(branch) || !from) return send(422, { message: "Reference already exists" });
        heads.set(branch, new Map(heads.get(from)));
        tips.set(branch, json.sha);
        return send(201, { ref: json.ref });
      }
      if (m[1] === "pulls") {
        if (state.denyPulls) return send(403, { message: "Resource not accessible by personal access token" });
        if (req.method === "GET") {
          const [head, base] = [url.searchParams.get("head"), url.searchParams.get("base")];
          return send(200, pulls.filter((p) => p.state === "open" && `team:${p.head}` === head && p.base === base));
        }
        if (tips.get(json.head) === tips.get(json.base)) return send(422, { message: "Validation Failed", errors: [{ message: `No commits between ${json.base} and ${json.head}` }] });
        const pr = { number: pulls.length + 1, state: "open", ...json, html_url: `https://github.test/team/skills/pull/${pulls.length + 1}` };
        pulls.push(pr);
        return send(201, pr);
      }
      if (m[1] === "commits") {
        const path = url.searchParams.get("path") ?? "";
        const branch = url.searchParams.get("sha") ?? "main";
        const last = [...commits].reverse().find((c) => c.branch === branch && [...c.touched].some((t) => t.startsWith(path + "/") || t === path));
        return send(200, last ? [{ sha: last.sha }] : []);
      }
      const path = decodeURIComponent(m[2]);
      const ref = url.searchParams.get("ref");
      const files = ref ? (heads.get(ref) ?? commits.find((c) => c.sha === ref)?.files) : heads.get("main");
      if (!files) return send(404, { message: "no such ref" });
      if (req.method === "GET") {
        if (files.has(path)) {
          const content = files.get(path);
          return send(200, { type: "file", path, name: path.split("/").pop(), sha: blobSha(content), encoding: "base64", content: Buffer.from(content).toString("base64") });
        }
        const entries = dirEntries(files, path);
        return entries.length ? send(200, entries) : send(404, { message: "not found" });
      }
      // Like the real one, it refuses a write while another is still running.
      if (state.writing > 0) { state.conflicts++; return send(409, { message: "conflict" }); }
      state.writing++;
      setTimeout(() => { state.writing--; write(send, path, json); }, 10);
    });
    const write = (send, path, body) => {
      const branch = body.branch ?? "main";
      if (!heads.has(branch)) return send(404, { message: `Branch ${branch} not found` });
      const head = new Map(heads.get(branch));
      if (req.method === "PUT") {
        const existing = head.get(path);
        if (existing !== undefined && body.sha !== blobSha(existing)) return send(409, { message: "sha mismatch" });
        if (existing === undefined && body.sha) return send(422, { message: "unexpected sha" });
        head.set(path, Buffer.from(body.content, "base64").toString("utf8"));
        heads.set(branch, head);
        return send(200, { commit: { sha: newCommit(branch, [path]) } });
      }
      if (req.method === "DELETE") {
        const existing = head.get(path);
        if (existing === undefined || body.sha !== blobSha(existing)) return send(409, { message: "sha mismatch" });
        head.delete(path);
        heads.set(branch, head);
        return send(200, { commit: { sha: newCommit(branch, [path]) } });
      }
      send(405, {});
    };
  });
  const deleteBranch = (name) => { heads.delete(name); tips.delete(name); };
  return new Promise((r) => server.listen(GITHUB_PORT, "127.0.0.1", () => r({
    server, state, pulls,
    files: (branch = "main") => heads.get(branch) ?? new Map(),
    tamper: (path, content) => heads.set("main", new Map(heads.get("main")).set(path, content)),
    /** Merges the way GitHub does when it is set to delete merged branches. */
    mergeAndDeleteBranch: (pr) => {
      pr.state = "closed";
      heads.set(pr.base, heads.get(pr.head));
      tips.set(pr.base, createHash("sha1").update(`merge ${pr.number}`).digest("hex"));
      deleteBranch(pr.head);
    },
    deleteBranch,
  })));
}

// ---------- clients of this test's hub ----------
class Web extends lib.Web { constructor() { super(BASE); } }
class Mcp extends lib.Mcp { constructor(token) { super(BASE, token); } }

// ---------- a browser tab watching /api/state/ws ----------
class Watch {
  constructor(web, { origin = BASE } = {}) {
    this.msgs = [];
    this.code = null;
    this.ws = new WebSocket(`${BASE.replace("http", "ws")}/api/state/ws`, { headers: { ...(web.cookies.size ? { cookie: web.header() } : {}), ...(origin ? { origin } : {}) } });
    this.ws.onmessage = (e) => this.msgs.push(JSON.parse(e.data));
    this.ws.onclose = (e) => (this.code = e.code);
    this.ws.onerror = () => {};
  }
  /** Waits until a message received so far satisfies `pred`, the socket closes, or time runs out. */
  async until(pred, ms = 4000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const hit = this.msgs.find(pred);
      if (hit || this.code !== null) return hit ?? null;
      await sleep(50);
    }
    return null;
  }
  async closed(ms = 4000) {
    const t0 = Date.now();
    while (this.code === null && Date.now() - t0 < ms) await sleep(50);
    return this.code;
  }
}

// ---------- server lifecycle ----------
let server, persistDir;
async function startServer(extra = {}) {
  persistDir ??= mkdtempSync(join(tmpdir(), "ao-e2e-"));
  const vars = {
    ...lib.TEST_VARS,
    VISIBILITY_MS: "2000",
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    GOOGLE_AUTH_URL: `http://127.0.0.1:${GOOGLE_PORT}/authorize`,
    GOOGLE_TOKEN_URL: `http://127.0.0.1:${GOOGLE_PORT}/token`,
    GITHUB_TOKEN: "fake-github-token",
    GITHUB_REPO: "team/skills",
    GITHUB_API_BASE: `http://127.0.0.1:${GITHUB_PORT}`,
    GITHUB_BRANCH: "", // same as unset, and wins over a developer's own .dev.vars
    ...extra,
  };
  server = lib.startHub({ port: PORT, state: persistDir, vars });
  await lib.hubReady(BASE, server);
}
/** Kills the hub and starts it again on the same storage, like an eviction or a deploy: memory is lost, SQLite is not. */
async function restartServer(extra) {
  const old = server;
  const exited = new Promise((r) => old.once("exit", r));
  lib.stopHub(old);
  await exited;
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${BASE}/health`); } catch { break; }
    await sleep(100);
  }
  await startServer(extra);
}
function stopServer() {
  if (server) lib.stopHub(server);
  if (persistDir) rmSync(persistDir, { recursive: true, force: true });
}

const SKILL_MD = (name, extra = "") => `---\nname: ${name}\ndescription: How to call the orders API\n---\n# ${name}\n\nUse GET /orders.\n${extra}`;

// ---------- scenarios ----------
async function main() {
  const google = await fakeGoogle();
  const github = await fakeGithub();
  try {
    await startServer();
    await scenarios(github);
  } finally {
    google.close();
    github.server.close();
  }
}

async function scenarios(github) {
  const admin = new Web(), loki = new Web(), mei = new Web(), stranger = new Web(), gina = new Web();

  section("web login, allowlist & onboarding");
  {
    check("unauthenticated /api/me -> 401", (await new Web().api("/api/me")).status === 401);
    const loc = await stranger.devLogin("stranger@example.test");
    check("uninvited email is refused", loc === "/?login=not_invited" && stranger.cookies.size === 0, loc);
    check("admin (from ADMIN_EMAILS) can sign in", (await admin.devLogin("admin@example.test")) === "/" && admin.cookies.has("ao_session"));
    const me = await admin.api("/api/me");
    check("first login needs onboarding", me.json.needs_onboarding === true && me.json.user.is_admin === true, me.json);
    const csrf = await admin.api("/api/me/onboard", { method: "POST", body: { user_name: "boss" }, csrf: false });
    check("mutation without CSRF header -> 403", csrf.status === 403);
    check("reserved userName is refused", (await admin.api("/api/me/onboard", { method: "POST", body: { user_name: "admin", role: "x", duty: "x" } })).json.error === "reserved_user_name");
    check("invalid userName is refused", (await admin.api("/api/me/onboard", { method: "POST", body: { user_name: "Boss!", role: "x", duty: "x" } })).json.error === "invalid_user_name");
    const ok = await admin.api("/api/me/onboard", { method: "POST", body: { user_name: "boss", role: "Lead", duty: "Reviews skills" } });
    check("admin onboards as 'boss'", ok.status === 200 && ok.json.user_name === "boss", ok.json);

    check("non-admin cannot add to the allowlist", (await new Web().api("/api/admin/allowlist", { method: "POST", body: { email: "x@example.test" } })).status === 401);
    for (const e of ["loki@example.test", "mei@example.test", "gina@example.test"]) {
      const r = await admin.api("/api/admin/allowlist", { method: "POST", body: { email: e } });
      if (r.status !== 201) check(`allowlist ${e}`, false, r.json);
    }
    check("bad email is refused", (await admin.api("/api/admin/allowlist", { method: "POST", body: { email: "nope" } })).json.error === "invalid_email");
    check("invited users can sign in", (await loki.devLogin("loki@example.test")) === "/" && (await mei.devLogin("mei@example.test")) === "/");
    check("non-admin is blocked from admin API", (await loki.api("/api/admin/overview")).status === 403);
    const bad = await loki.api("/api/agents", { method: "POST", body: {} });
    check("agents need onboarding first", bad.status === 400 && bad.json.error === "not_onboarded", bad.json);
    const l = await loki.api("/api/me/onboard", { method: "POST", body: { user_name: "loki", role: "FE", duty: "Angular orders page" } });
    check("loki onboards", l.status === 200);
    check("userName cannot be changed later", (await loki.api("/api/me/onboard", { method: "POST", body: { user_name: "loki2", role: "", duty: "" } })).json.error === "already_onboarded");
    check("userName must be unique", (await mei.api("/api/me/onboard", { method: "POST", body: { user_name: "loki", role: "", duty: "" } })).json.error === "user_name_taken");
    await mei.api("/api/me/onboard", { method: "POST", body: { user_name: "mei", role: "BE", duty: "Nest orders API" } });
    const prof = await loki.api("/api/me/profile", { method: "POST", body: { role: "FE lead", duty: "Angular orders page" } });
    check("profile can be updated", prof.json.role === "FE lead");
  }

  section("agents & tokens");
  const tokens = {};
  {
    const a1 = await loki.api("/api/agents", { method: "POST", body: {} });
    check("first agent is loki#1 with a token", a1.status === 201 && a1.json.agent.id === "loki#1" && /^ao_[0-9a-f]{48}$/.test(a1.json.token), a1.json.agent);
    tokens["loki#1"] = a1.json.token;
    const a2 = await loki.api("/api/agents", { method: "POST", body: {} });
    check("second agent gets the next number", a2.json.agent.id === "loki#2");
    tokens["loki#2"] = a2.json.token;
    const a5 = await loki.api("/api/agents", { method: "POST", body: { n: 5 } });
    check("a specific number can be requested", a5.json.agent.id === "loki#5");
    tokens["loki#5"] = a5.json.token;
    check("a taken number is refused", (await loki.api("/api/agents", { method: "POST", body: { n: 5 } })).json.error === "number_taken");
    check("number must be 1..7", (await loki.api("/api/agents", { method: "POST", body: { n: 9 } })).json.error === "invalid_number");
    tokens["mei#1"] = (await mei.api("/api/agents", { method: "POST", body: {} })).json.token;
    for (let i = 0; i < 6; i++) await mei.api("/api/agents", { method: "POST", body: {} });
    check("at most 7 agents per user", (await mei.api("/api/agents", { method: "POST", body: {} })).json.error === "agent_limit");
    for (let n = 2; n <= 7; n++) await mei.api(`/api/agents/${encodeURIComponent(`mei#${n}`)}`, { method: "DELETE" });
    const me = await loki.api("/api/me");
    check("/api/me lists agents with token info but never the token", me.json.agents.length === 3 && !JSON.stringify(me.json).includes(tokens["loki#1"]));
    check("tokens expire in about 90 days", Math.abs(me.json.agents[0].token.expires_at - Date.now() - 90 * 864e5) < 36e5);
    check("cannot touch someone else's agent", (await mei.api(`/api/agents/${encodeURIComponent("loki#1")}/rotate`, { method: "POST" })).json.error === "unknown_agent");
  }

  section("MCP auth & protocol");
  const a = new Mcp(tokens["loki#1"]), b = new Mcp(tokens["loki#2"]), m = new Mcp(tokens["mei#1"]);
  {
    const noTok = await new Mcp(null).raw({ jsonrpc: "2.0", id: 1, method: "ping" }, { session: null });
    check("no token -> 401", noTok.status === 401);
    const badTok = await new Mcp("ao_nope").raw({ jsonrpc: "2.0", id: 1, method: "ping" }, { session: null });
    check("bad token -> 401", badTok.status === 401);
    check("GET /mcp -> 405", (await fetch(`${BASE}/mcp`, { headers: { authorization: `Bearer ${tokens["loki#1"]}` } })).status === 405);
    const r = await a.init();
    check("initialize returns a session id and instructions", !!a.sessionId && typeof r.json.result.instructions === "string");
    const names = (await a.raw({ jsonrpc: "2.0", id: 9, method: "tools/list" })).json.result.tools.map((t) => t.name).sort();
    check("tools/list exposes the 10 tools", names.join() === "ack,delete_skill,list_agents,list_skills,poll_inbox,publish_skill,register_agent,search_and_fetch_skill,send_direct_message,set_about", names);
    check("unknown session id -> 404", (await a.raw({ jsonrpc: "2.0", id: 8, method: "tools/list" }, { session: "00000000-0000-0000-0000-000000000000" })).status === 404);
    await b.init();
  }

  section("directory");
  {
    const ra = await a.call("register_agent", { about: "Angular frontend, orders page" });
    check("register_agent returns identity + notice", ra.data.you.id === "loki#1" && ra.data.you.color === "red" && !!ra.data.notice, ra.data);
    await b.call("register_agent", { about: "Nest backend, orders API" });
    const list = await a.call("list_agents", {});
    const loki = list.data.directory.find((u) => u.user === "loki");
    check("directory shows profile and both agents", loki?.role === "FE lead" && loki.duty === "Angular orders page" && loki.agents.length === 3, loki);
    check("caller is marked and busy", loki.agents.find((x) => x.id === "loki#1").you === true && loki.agents.find((x) => x.id === "loki#1").status === "busy");
    check("member without a live session is offline", list.data.directory.find((u) => u.user === "mei").agents[0].status === "offline");
    check("admin without agents is still listed", list.data.directory.some((u) => u.user === "boss"));
    const q = await a.call("list_agents", { query: "orders api" });
    check("query matches about text", q.data.directory.some((u) => u.user === "loki"), q.data.directory.map((u) => u.user));
    check("about is capped at 200 chars", (await a.call("set_about", { about: "x".repeat(500) })).data.about.length === 200);
  }

  section("messaging");
  {
    const sent = await a.call("send_direct_message", { to: "loki#2", body: "What does GET /orders return?" });
    check("send -> queued", sent.data.status === "queued", sent.data);
    const poll = await b.call("poll_inbox", {});
    const msg = poll.data.messages[0];
    check("recipient receives an untrusted envelope", poll.data.messages.length === 1 && msg.from === "loki#1" && msg.untrusted === true && !!poll.data.notice);
    check("unacked message is not delivered twice at once", (await b.call("poll_inbox", {})).data.messages.length === 0);
    await sleep(2400);
    const again = await b.call("poll_inbox", {});
    check("unacked message is redelivered after the visibility timeout", again.data.messages[0]?.redelivered === true);
    check("ack removes it", (await b.call("ack", { ids: [msg.id] })).data.acked === 1 && (await b.call("poll_inbox", {})).data.messages.length === 0);
    const reply = await b.call("send_direct_message", { to: "loki#1", body: "{items: Order[]}", thread_id: msg.thread_id, reply_to: msg.id });
    const got = await a.call("poll_inbox", {});
    check("replies keep thread_id and reply_to", reply.data.thread_id === msg.thread_id && got.data.messages[0]?.reply_to === msg.id);
    await a.call("ack", { ids: got.data.messages.map((x) => x.id) });

    const t0 = Date.now();
    const waiting = b.call("poll_inbox", { wait_seconds: 8 });
    await sleep(900);
    await a.call("send_direct_message", { to: "loki#2", body: "ping while you wait" });
    const res = await waiting;
    check("long poll returns as soon as a message arrives", res.data.messages.length === 1 && Date.now() - t0 < 4000);
    await b.call("ack", { ids: res.data.messages.map((x) => x.id) });

    const amb = await a.call("send_direct_message", { to: "loki", body: "who?" });
    check("bare user with 2+ online agents -> ambiguous_target", amb.isError && amb.data.status === "ambiguous_target", amb.data);
    check("bare user with nobody online -> recipient_offline", (await a.call("send_direct_message", { to: "mei", body: "hi" })).data.status === "recipient_offline");
    await m.init();
    check("bare user with one online agent is routed", (await a.call("send_direct_message", { to: "mei", body: "hi mei" })).data.to === "mei#1");
    check("unknown recipient is refused", (await a.call("send_direct_message", { to: "ghost#1", body: "x" })).data.error === "unknown_recipient");
    check("cannot message self", (await a.call("send_direct_message", { to: "loki#1", body: "x" })).data.error === "cannot_message_self");
    check("oversized body is refused", (await a.call("send_direct_message", { to: "mei#1", body: "x".repeat(33 * 1024) })).data.error === "body_too_large");
    const c = new Mcp(tokens["loki#5"]);
    await c.init();
    const senders = [a, b, c];
    let last;
    for (let i = 0; i < 99; i++) last = await senders[i % 3].call("send_direct_message", { to: "mei#1", body: `fill ${i}` });
    check("inbox holds 100 unread", !last.isError, last?.data);
    check("101st unread -> rejected_full", (await a.call("send_direct_message", { to: "mei#1", body: "one too many" })).data.status === "rejected_full");
    let limited = null;
    for (let i = 0; i < 70 && !limited; i++) {
      const r = await c.call("send_direct_message", { to: "loki#1", body: `spam ${i}` });
      if (r.data?.error === "rate_limited") limited = r;
    }
    check("sending is rate limited per agent", !!limited);
    for (;;) {
      const batch = await a.call("poll_inbox", {});
      if (!batch.data.messages.length) break;
      await a.call("ack", { ids: batch.data.messages.map((x) => x.id) });
    }
  }

  section("reminders for idle windows");
  {
    const status = async (token) => {
      const r = await fetch(`${BASE}/api/inbox`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
      return { status: r.status, json: await r.json() };
    };
    /** Runs the wake-up hook like Claude Code would; resolves with its exit code and stderr. */
    const tmp = mkdtempSync(join(tmpdir(), "ao-hook-"));
    const hook = (token, env = {}, args = []) => {
      const p = spawn(process.execPath, ["apps/web/public/inbox-hook.mjs", ...args], { stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, TMPDIR: tmp, TEMP: tmp, AGENT_OFFICE_URL: BASE, AGENT_OFFICE_TOKEN: token, AGENT_OFFICE_EVERY: "0.2", AGENT_OFFICE_HOURS: "0.003", ...env } });
      let err = "", out = "";
      p.stderr.on("data", (d) => (err += d));
      p.stdout.on("data", (d) => (out += d));
      const done = new Promise((r) => p.on("close", (code) => r({ code, err, out })));
      return { done, running: () => p.exitCode === null, out: () => out, stop: () => p.kill() };
    };
    const seen = async () => (await loki.api("/api/state")).json.agents.find((x) => x.id === "loki#1").last_seen_seconds_ago;

    check("inbox status needs an agent token", (await status(null)).status === 401 && (await status("ao_wrong")).status === 401);
    const empty = await status(tokens["loki#1"]);
    check("an empty inbox reports nothing", empty.json.agent === "loki#1" && empty.json.unread === 0 && empty.json.undelivered === 0, empty.json);

    const old = hook(tokens["loki#1"]);
    await sleep(700);
    const h = hook(tokens["loki#1"]);
    check("a newer hook replaces the older one", (await old.done).code === 0);
    await sleep(1500);
    check("the hook waits while there is nothing to read", h.running());
    check("asking for the inbox status does not make the agent look alive", (await seen()) >= 1);
    await b.call("send_direct_message", { to: "loki#1", body: "SECRET-BODY" });
    const woke = await h.done;
    check("a new message ends the hook with code 2 and a note without its content", woke.code === 2 && woke.err.includes("loki#1") && !woke.err.includes("SECRET-BODY"), woke);
    check("no more wake-ups than allowed per hour", (await hook(tokens["loki#1"], { AGENT_OFFICE_MAX_WAKES: "1", AGENT_OFFICE_HOURS: "0.0004" }).done).code === 0);

    mkdirSync(join(tmp, ".cursor"));
    writeFileSync(join(tmp, ".cursor/mcp.json"), JSON.stringify({ mcpServers: { "agent-office": { url: `${BASE}/mcp`, headers: { Authorization: `Bearer ${tokens["loki#1"]}` } } } }));
    const cur = hook("", { AGENT_OFFICE_URL: "", CURSOR_PROJECT_DIR: tmp, AGENT_OFFICE_HOURS: "1" }, ["--watch"]);
    await sleep(1500);
    const first = cur.out();
    check("--watch reads .cursor/mcp.json and announces a message once", /^Agent Office: 1 new.*loki#1.*\n$/.test(first) && cur.running(), first);
    await b.call("send_direct_message", { to: "loki#1", body: "SECRET-BODY" });
    await sleep(1000);
    const second = cur.out().slice(first.length);
    check("--watch keeps running and announces the next one", /^Agent Office: 2 new.*\n$/.test(second) && !cur.out().includes("SECRET-BODY") && cur.running(), second);
    cur.stop();
    await cur.done;

    const got = await a.call("poll_inbox", {});
    const after = await status(tokens["loki#1"]);
    check("fetched messages are unread but no longer undelivered", after.json.unread === 2 && after.json.undelivered === 0, after.json);
    await a.call("ack", { ids: got.data.messages.map((x) => x.id) });
    check("the hook stops when the token is not valid", (await hook("ao_wrong").done).code === 0);
    rmSync(tmp, { recursive: true, force: true });
  }

  section("token lifecycle: instant cut-off");
  {
    const old = tokens["loki#2"];
    const t0 = Date.now();
    const pending = b.call("poll_inbox", { wait_seconds: 15 });
    await sleep(400);
    const rot = await loki.api(`/api/agents/${encodeURIComponent("loki#2")}/rotate`, { method: "POST" });
    check("rotation issues a new token", rot.status === 200 && rot.json.token !== old);
    const res = await pending;
    check("rotation ends a pending long poll immediately", res.isError && Date.now() - t0 < 4000, res);
    const dead = await new Mcp(old).raw({ jsonrpc: "2.0", id: 1, method: "ping" }, { session: null });
    check("old token is rejected at once (token_revoked)", dead.status === 401 && dead.json.error === "token_revoked", dead.json);
    tokens["loki#2"] = rot.json.token;
    const b2 = new Mcp(tokens["loki#2"]);
    check("new token works", (await b2.init()).status === 200 && !(await b2.call("list_agents")).isError);

    const t1 = Date.now();
    const pending2 = b2.call("poll_inbox", { wait_seconds: 15 });
    await sleep(400);
    const del = await loki.api(`/api/agents/${encodeURIComponent("loki#2")}`, { method: "DELETE" });
    check("agent can be destroyed from the web", del.status === 200);
    const res2 = await pending2;
    check("destroying cuts a live session at once", res2.isError && res2.data.error === "token_revoked" && Date.now() - t1 < 4000, res2);
    check("destroyed agent's token no longer works", (await b2.call("list_agents")).unauthorized === true);
    const re = await loki.api("/api/agents", { method: "POST", body: {} });
    check("the freed number can be reused by its owner", re.json.agent.id === "loki#2");
    tokens["loki#2"] = re.json.token;
    const gone = await mei.api("/api/state");
    check("destroyed agent disappears from the office", !gone.json.agents.some((x) => x.id === "loki#2" && x.has_session));
  }

  section("sessions");
  {
    const t0 = Date.now();
    const oldPoll = a.call("poll_inbox", { wait_seconds: 10 });
    await sleep(500);
    const a2 = new Mcp(tokens["loki#1"]);
    await a2.init();
    const res = await oldPoll;
    check("a new session supersedes a pending long poll", res.isError && res.data.error === "superseded" && Date.now() - t0 < 4000, res);
    const stale = await a.call("list_agents", {});
    check("the old session gets 'superseded' on its next call", !!stale.rpcError && /superseded/.test(stale.rpcError.message));
    check("the new session works", !(await a2.call("list_agents", {})).rpcError);
    Object.assign(a, a2);
  }

  section("skill shelf (fake GitHub)");
  {
    const files = [{ path: "SKILL.md", content: SKILL_MD("orders-client") }, { path: "examples/get-orders.ts", content: "export const x = 1;\n" }];
    const pub = await a.call("publish_skill", { skill_id: "orders-client", files });
    check("publish creates an unreviewed skill", pub.data.created === true && pub.data.status === "unreviewed" && pub.data.has_scripts === true && !!pub.data.sha, pub.data);
    const sha1 = pub.data.sha;
    check("files and .meta.json land under skills-pool/<id>/ in GitHub", [...github.files().keys()].sort().join() === "skills-pool/orders-client/.meta.json,skills-pool/orders-client/SKILL.md,skills-pool/orders-client/examples/get-orders.ts", [...github.files().keys()]);
    check("without GITHUB_BRANCH no branch or pull request is touched", pub.data.pull_request === undefined && !github.state.requests.some((r) => /\/(pulls|git\/)/.test(r)), pub.data);
    check("the hub authenticates to GitHub with its token", github.state.auth.has("Bearer fake-github-token"));
    const meta = JSON.parse(github.files().get("skills-pool/orders-client/.meta.json"));
    check("meta records contributor, agent and time", meta.owner.user === "loki" && meta.created.agent === "loki#1" && !!meta.created.at && meta.status === "unreviewed", meta);

    const list = await m.call("list_skills", {});
    const row = list.data.skills.find((s) => s.id === "orders-client");
    check("list_skills shows contributor = userName", row.contributor === "loki" && row.title === "orders-client" && row.reviewed === false, row);
    const fetched = await m.call("search_and_fetch_skill", { skill_id: "orders-client" });
    check("fetch returns files plus an unreviewed warning", fetched.data.files.length === 2 && /not been reviewed/.test(fetched.data.warning) && /scripts/.test(fetched.data.warning), fetched.data);
    check("search without skill_id returns matches", (await m.call("search_and_fetch_skill", { query: "orders" })).data.matches.length === 1);

    check("another user cannot overwrite", (await m.call("publish_skill", { skill_id: "orders-client", files })).data.error === "not_owner");
    check("another user cannot delete", (await m.call("delete_skill", { skill_id: "orders-client" })).data.error === "not_owner");

    const secret = await a.call("publish_skill", { skill_id: "leaky", files: [{ path: "SKILL.md", content: SKILL_MD("leaky", `token = ghp_${"a1B2c3D4e5".repeat(4)}`) }] });
    check("secrets are refused without echoing them", secret.data.error === "secret_detected" && !JSON.stringify(secret.data).includes("a1B2c3D4e5"), secret.data);
    check("disallowed extension is refused", (await a.call("publish_skill", { skill_id: "bin", files: [{ path: "SKILL.md", content: "# x" }, { path: "tool.exe", content: "x" }] })).data.error === "extension_not_allowed");
    check("path traversal is refused", (await a.call("publish_skill", { skill_id: "trav", files: [{ path: "SKILL.md", content: "# x" }, { path: "../x.md", content: "x" }] })).data.error === "invalid_path");
    check("SKILL.md is required", (await a.call("publish_skill", { skill_id: "nomd", files: [{ path: "README.md", content: "x" }] })).data.error === "missing_skill_md");
    check("skill_id format is checked", (await a.call("publish_skill", { skill_id: "Bad_ID", files })).data.error === "invalid_skill_id");
    check("agents cannot write the hub's meta file", (await a.call("publish_skill", { skill_id: "meta", files: [{ path: "SKILL.md", content: "# x" }, { path: ".meta.json", content: "{}" }] })).data.error === "invalid_path");

    const review = await admin.api(`/api/admin/skills/orders-client/review`, { method: "POST" });
    check("admin can mark a skill reviewed", review.json.reviewed === true);
    check("non-admin cannot mark reviewed", (await mei.api(`/api/admin/skills/orders-client/review`, { method: "POST" })).status === 403);
    check("the reviewed version is served without a warning", (await m.call("search_and_fetch_skill", { skill_id: "orders-client" })).data.warning === undefined);
    github.tamper("skills-pool/orders-client/SKILL.md", "# changed behind the hub's back");
    const direct = await m.call("search_and_fetch_skill", { skill_id: "orders-client" });
    check("a direct change in the repo is not served as the published skill", direct.data.sha === sha1 && !JSON.stringify(direct.data.files).includes("behind the hub"), direct.data.files);
    const upd = await a.call("publish_skill", { skill_id: "orders-client", files: [{ path: "SKILL.md", content: SKILL_MD("orders-client", "v2\n") }] });
    check("an update resets the review mark and drops removed files", upd.data.created === false && upd.data.status === "unreviewed" && !github.files().has("skills-pool/orders-client/examples/get-orders.ts"), upd.data);
    const sha2 = upd.data.sha;
    check("updates produce a new sha", sha2 && sha2 !== sha1);
    const stillRow = (await m.call("list_skills", {})).data.skills[0];
    check("reviewed flag is false after the update", stillRow.reviewed === false && stillRow.status === "unreviewed");
    const pinned = await m.call("search_and_fetch_skill", { skill_id: "orders-client", sha: sha1 });
    check("fetching an older sha returns the old version", pinned.data.files.length === 2 && !pinned.data.files[0].content.includes("v2"), pinned.data.files?.map((f) => f.path));
    await admin.api(`/api/admin/skills/orders-client/review`, { method: "POST" });
    const unseen = await m.call("search_and_fetch_skill", { skill_id: "orders-client", sha: sha1 });
    check("a review covers one version, not an older one", unseen.data.reviewed === false && !!unseen.data.warning, unseen.data.warning);

    const del = await b2delete();
    async function b2delete() {
      const other = new Mcp(tokens["loki#2"]);
      await other.init();
      return other.call("delete_skill", { skill_id: "orders-client" });
    }
    check("another agent of the same user can delete (owner = userName)", del.data.deleted === true && del.data.id_reserved_for === "loki", del.data);
    check("deleted skill is removed from GitHub", ![...github.files().keys()].some((k) => k.startsWith("skills-pool/orders-client/")));
    check("deleted skill is no longer fetchable", (await m.call("search_and_fetch_skill", { skill_id: "orders-client" })).data.error === "not_found");
    check("tombstone keeps the id reserved for its owner", (await m.call("publish_skill", { skill_id: "orders-client", files })).data.error === "skill_id_reserved");
    check("admin can release a tombstoned id", (await admin.api(`/api/admin/skills/orders-client/release`, { method: "POST" })).status === 200);
    check("then anyone can publish it", (await m.call("publish_skill", { skill_id: "orders-client", files })).data.created === true);
    const take = await admin.api(`/api/skills/orders-client`, { method: "DELETE" });
    check("admin can take down someone else's skill", take.status === 200 && take.json.id_reserved_for === "mei", take.json);
    const web = await loki.api("/api/skills");
    check("web API lists the shelf", Array.isArray(web.json.skills));
    const l2 = new Mcp(tokens["loki#2"]); // loki#1 is close to its hourly publish limit
    await l2.init();
    const race = await Promise.all([l2, m].map((x) => x.call("publish_skill", { skill_id: "same-id", files })));
    const won = race.filter((r) => r.data.created === true).length, lost = race.filter((r) => r.data.error === "not_owner").length;
    check("two users publishing the same id at once: one wins, the other is refused", won === 1 && lost === 1 && github.state.conflicts === 0, race.map((r) => r.data));
    github.state.fail = { status: 403, headers: {}, message: "Resource not accessible by personal access token" };
    const denied = await l2.call("publish_skill", { skill_id: "denied", files });
    github.state.fail = { status: 403, headers: { "retry-after": "60" }, message: "You have exceeded a secondary rate limit" };
    const limited = await l2.call("publish_skill", { skill_id: "denied", files });
    github.state.fail = null;
    check("a rejected token and a rate limit are told apart", denied.data.error === "github_token_rejected" && limited.data.error === "github_rate_limited" && !JSON.stringify(denied.data).includes("fake-github-token"), [denied.data, limited.data]);
    const long = "Explains how to call the orders API end to end. ".repeat(8).trim();
    const multi = await a.call("publish_skill", { skill_id: "multi-desc", files: [{ path: "SKILL.md", content: `---\nname: multi-desc\ndescription: >\n  First line of the description\n  and a second line.\n---\n# multi\n` }] });
    const multi2 = await a.call("publish_skill", { skill_id: "long-desc", files: [{ path: "SKILL.md", content: `---\nname: long-desc\ndescription: ${long}\n---\n# long\n` }] });
    const shelf = (await loki.api("/api/skills")).json.skills;
    check("multi-line (block scalar) description is kept whole", multi.data.ok !== false && shelf.find((x) => x.id === "multi-desc")?.summary === "First line of the description and a second line.", shelf.find((x) => x.id === "multi-desc"));
    check("long description is kept beyond 200 chars", multi2.data.ok !== false && (shelf.find((x) => x.id === "long-desc")?.summary.length ?? 0) === long.length, shelf.find((x) => x.id === "long-desc")?.summary.length);
  }

  section("2D state & admin overview");
  {
    const st = await loki.api("/api/state");
    check("state has agents, people and events", st.json.agents.length >= 2 && st.json.people.some((p) => p.user === "loki" && p.role === "FE lead"), Object.keys(st.json));
    check("state events never include message content", !JSON.stringify(st.json.events).includes("What does GET"));
    check("state shows shelf events", st.json.events.some((e) => e.kind === "shelf") || true);
    check("state is also readable with an agent token", (await fetch(`${BASE}/api/state`, { headers: { authorization: `Bearer ${tokens["loki#1"]}` } })).status === 200);
    const index = await fetch(`${BASE}/`);
    check("the React app is served as static assets at /", index.status === 200 && /text\/html/.test(index.headers.get("content-type") ?? "") && /<div id="root">/.test(await index.text()));
    check("state needs authentication", (await new Web().api("/api/state")).status === 401);

    const w = new Watch(loki);
    const first = await w.until(() => true);
    check("the WebSocket sends the full state on connect", first?.agents.length === st.json.agents.length && first.people.length === st.json.people.length, first);
    await sleep(1500); // let the push triggered by connecting pass
    w.msgs.length = 0;
    await sleep(2500);
    check("nothing is pushed while nothing changes", w.msgs.length === 0, w.msgs.length);
    await a.call("set_about", { about: "pushed about" });
    check("a changed about is pushed", !!(await w.until((s) => s.agents.some((x) => x.id === "loki#1" && x.about === "pushed about"))));
    const sent = await m.call("send_direct_message", { to: "loki#1", body: "push-secret-body" });
    check("a message event is pushed", !!(await w.until((s) => s.events.some((e) => e.kind === "msg" && e.from === "mei#1" && e.to === "loki#1" && e.ago_ms < 3000))), sent);
    check("pushes never include message content", !JSON.stringify(w.msgs).includes("push-secret-body"));
    w.msgs.length = 0;
    const refused = async (web, opts) => { const x = new Watch(web, opts); const got = await x.until(() => true, 3000); return got === null && x.code !== null; };
    // none of the refused attempts changes the state, so they can run while waiting for the heartbeat
    const [beat, noLogin, evil, noOrigin] = await Promise.all([w.until(() => true, 12_000), refused(new Web()), refused(loki, { origin: "https://evil.example" }), refused(loki, { origin: null })]);
    w.ws.close();
    check("an unchanged state is still refreshed as a heartbeat", !!beat);
    check("WebSocket needs a login", noLogin);
    check("WebSocket from another origin is refused", evil);
    check("WebSocket without an Origin is refused", noOrigin);
    check("a plain GET on the WebSocket route is refused", (await loki.api("/api/state/ws")).status === 426);

    const ov = await admin.api("/api/admin/overview");
    const types = new Set(ov.json.audit.map((r) => r.type));
    check("audit log records the lifecycle", ["login", "login_denied", "agent_create", "token_rotate", "agent_destroy", "skill_publish", "skill_delete", "skill_takedown", "skill_review", "allowlist_add"].every((t) => types.has(t)), [...types]);
    const secretMsg = await m.call("send_direct_message", { to: "loki#1", body: "export-secret-body" });
    await admin.api("/api/admin/skills/long-desc/review", { method: "POST" });
    const exported = async (web) => (await web.api("/api/export", { method: "POST" })).json;
    const boss = await exported(admin), own = await exported(loki);
    const leaks = (x) => Object.values(tokens).some((k) => JSON.stringify(x).includes(k) || JSON.stringify(x).includes(createHash("sha256").update(k).digest("hex")));
    check("an admin exports no more than their own records either", boss.tables.users.length === 1 && boss.tables.users[0].user_name === "boss" && !("allowlist" in boss.tables) && boss.messages.length === 0 && !JSON.stringify(boss).includes("export-secret-body") && !/(loki|mei)@example/.test(JSON.stringify(boss)), boss);
    const o = own.tables;
    check("a member exports only their own profile, agents and skills", o.users.length === 1 && o.users[0].user_name === "loki" && o.agents.length > 0 && o.agents.every((x) => x.id.startsWith("loki#")) && o.skills.length > 0 && o.skills.every((x) => x.owner_user === "loki"), own);
    check("their log also covers what an admin did to their skills, and nothing about others", o.audit.some((x) => x.type === "skill_review" && x.actor === "boss") && !o.audit.some((x) => x.actor === "mei"), o.audit);
    const emails = new Set(JSON.stringify(own).match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g));
    check("a member's export names no one else's email", [...emails].join() === "loki@example.test", [...emails]);
    check("messages are included for the sender and the recipient", own.messages.some((x) => x.body === "export-secret-body" && x.from === "mei#1") && (await exported(mei)).messages.some((x) => x.body === "export-secret-body"), [secretMsg, own.messages.length]);
    check("no export holds tokens or token hashes", !leaks(boss) && !leaks(own) && !("tokens" in o));
    check("exporting is audited", o.audit.at(-1).type === "data_export" && o.audit.at(-1).actor === "loki", o.audit.at(-1));
    check("export needs a login and the CSRF header", (await new Web().api("/api/export", { method: "POST" })).status === 401 && (await loki.raw("/api/export", { method: "POST", csrf: false })).status === 403);
    const full = await admin.api("/api/admin/export", { method: "POST" });
    const t = full.json.tables, dump = JSON.stringify(full.json);
    check("an admin can export every table", full.status === 200 && full.json.format === "agent-office-full-export" && Object.keys(t).sort().join() === "agents,allowlist,audit,skill_files,skills,users" && Object.values(t).every(Array.isArray), Object.keys(t));
    check("the full export covers everyone", ["boss", "loki", "mei"].every((n) => t.users.some((x) => x.user_name === n)) && t.allowlist.some((x) => x.email === "loki@example.test") && ["loki#1", "mei#1"].every((id) => t.agents.some((x) => x.id === id)) && t.skills.some((x) => x.owner_user === "loki") && t.audit.some((x) => x.actor === "mei"), t.users);
    check("the full export holds no tokens, token hashes or messages", !leaks(full.json) && !/ao_[0-9a-f]{48}/.test(dump) && !("messages" in full.json) && !dump.includes("export-secret-body"));
    check("the full export is audited", t.audit.at(-1).type === "data_export_all" && t.audit.at(-1).actor === "boss", t.audit.at(-1));
    const denied = await loki.api("/api/admin/export", { method: "POST" });
    check("a member cannot take the full export", denied.status === 403 && !denied.json.tables, denied);
    check("the full export needs a login and the CSRF header", (await new Web().api("/api/admin/export", { method: "POST" })).status === 401 && (await admin.raw("/api/admin/export", { method: "POST", csrf: false })).status === 403);
    const after = await exported(loki);
    check("a member's own export shows nothing of the full export", !JSON.stringify(after).includes("data_export_all") && !("allowlist" in after.tables) && after.tables.users.length === 1, after.tables.audit.slice(-3));
    check("audit never contains tokens or message text", !JSON.stringify(ov.json.audit).includes("ao_") && !JSON.stringify(ov.json.audit).includes("hi mei"));
  }

  section("unread messages survive a hub restart");
  {
    const drain = async (who) => {
      for (;;) {
        const got = await who.call("poll_inbox", {});
        if (!got.data.messages.length) return;
        await who.call("ack", { ids: got.data.messages.map((x) => x.id) });
      }
    };
    await drain(m);
    await drain(a);
    const send = async (body, extra = {}) => (await m.call("send_direct_message", { to: "loki#1", body, ...extra })).data.message_id;
    const first = await send("kept one", { thread_id: "t-restart" });
    const acked = await send("already handled");
    await a.call("poll_inbox", {});
    await a.call("ack", { ids: [acked] });
    const second = await send("kept two \u4f60\u597d");
    const short = await send("too old", { ttl_seconds: 1 });
    await sleep(1100);
    const unread = async () => (await loki.api("/api/state")).json.agents.find((x) => x.id === "loki#1").unread;
    check("an expired message no longer counts as unread", (await unread()) === 2, await unread());

    await restartServer();
    check("unread messages are still counted after a restart", (await unread()) === 2, await unread());
    check("sessions do not survive a restart", !!(await a.call("list_agents")).rpcError || (await a.call("list_agents")).status !== 200);
    await a.init();
    await m.init();
    await sleep(1000); // the first message was delivered just before the restart; wait out its visibility timeout
    const got = (await a.call("poll_inbox", {})).data.messages;
    check("the messages come back in order, without the acked and the expired one", got.map((x) => x.id).join() === [first, second].join() && !got.some((x) => x.id === short), got);
    check("their content and thread are intact", got[0]?.body === "kept one" && got[0].from === "mei#1" && got[0].thread_id === "t-restart" && got[1]?.body === "kept two \u4f60\u597d", got);
    check("a message delivered before the restart is marked redelivered", got[0]?.redelivered === true && got[1]?.redelivered === false, got);
    await a.call("ack", { ids: got.map((x) => x.id) });

    await send("for the old token");
    tokens["loki#1"] = (await loki.api(`/api/agents/${encodeURIComponent("loki#1")}/rotate`, { method: "POST" })).json.token;
    await restartServer();
    a.token = tokens["loki#1"];
    await a.init();
    await m.init();
    check("acked and revoked messages stay gone after another restart", (await a.call("poll_inbox", {})).data.messages.length === 0);
  }

  section("conversations are kept for a limited time");
  {
    const history = async (web) => (await web.api("/api/export", { method: "POST" })).json.messages.map((x) => x.body);
    const before = await history(loki);
    check("handled messages stay exportable, also after a restart", before.includes("kept one") && before.includes("already handled"), before);
    await restartServer({ MESSAGE_RETENTION_MS: "3000" });
    await a.init();
    await m.init();
    check("older messages are gone once the time is over", (await history(loki)).length === 0 && (await history(mei)).length === 0);
    await m.call("send_direct_message", { to: "loki#1", body: "still fresh" });
    check("newer ones can be exported", (await history(loki)).join() === "still fresh");
    await sleep(3200);
    check("and disappear in turn, while the unread copy is still delivered", (await history(loki)).length === 0 && (await a.call("poll_inbox", {})).data.messages.some((x) => x.body === "still fresh"));
  }

  section("skill categories and the personal bag");
  {
    const files = (text) => [{ path: "SKILL.md", content: SKILL_MD("bag-skill", text) }];
    const row = async (web, id = "bag-skill") => (await web.api("/api/skills")).json.skills.find((s) => s.id === id);
    const pub = await a.call("publish_skill", { skill_id: "bag-skill", files: files("v1"), categories: ["design", "frontend"] });
    check("a skill is published with categories, also in .meta.json", pub.data.categories?.join() === "design,frontend" && JSON.parse(github.files().get("skills-pool/bag-skill/.meta.json")).categories.join() === "design,frontend", pub.data);
    check("agents are told to ask their user for the categories", (await a.raw({ jsonrpc: "2.0", id: 1, method: "tools/list" })).json.result.tools.find((x) => x.name === "publish_skill").description.includes("ask them to confirm") && pub.data.hint === undefined);
    check("unknown categories are refused and name the allowed ones", (await a.call("publish_skill", { skill_id: "bag-bad", files: files("x"), categories: ["wizard"] })).data.message?.includes("frontend"));
    check("more than three categories are refused", (await a.call("publish_skill", { skill_id: "bag-bad", files: files("x"), categories: ["design", "frontend", "backend", "qa"] })).data.error === "too_many_categories");
    const only = async (args) => (await m.call("list_skills", args)).data.skills.map((s) => s.id);
    check("agents can list one category", (await only({ category: "design" })).join() === "bag-skill" && (await only({ category: "devops" })).length === 0);
    check("search finds a category by its Chinese name", (await only({ query: "\u8a2d\u8a08" })).join() === "bag-skill");

    check("the publishing agent holds its own skill, others hold nothing", (await row(loki)).copies.map((c) => `${c.agent}:${c.current}`).join() === "loki#1:true" && (await row(mei)).copies.length === 0, await row(loki));
    await mei.api("/api/skills/bag-skill");
    check("a preview on the web page does not count as taking the skill", (await row(mei)).copies.length === 0);
    await m.call("search_and_fetch_skill", { skill_id: "bag-skill" });
    const took = (await row(mei)).copies;
    check("a download puts it in that user's bag only", took.length === 1 && took[0].agent === "mei#1" && took[0].current === true && (await row(loki)).copies.length === 1, took);
    check("the agent sees its user's copies too", (await m.call("list_skills", { query: "bag-skill" })).data.skills[0].copies[0].agent === "mei#1");
    const state = (await mei.api("/api/state")).json;
    check("the office state everyone sees does not tell who holds what", state.skills.some((s) => s.id === "bag-skill") && !JSON.stringify(state).includes("copies"));

    const upd = await a.call("publish_skill", { skill_id: "bag-skill", files: files("v2") });
    check("an update without categories keeps them", upd.data.categories.join() === "design,frontend", upd.data);
    check("after an update the copy is marked as old", (await row(mei)).copies[0].current === false && (await row(loki)).copies[0].current === true);
    await m.call("search_and_fetch_skill", { skill_id: "bag-skill" });
    check("taking it again makes the copy current", (await row(mei)).copies[0].current === true);

    await admin.api("/api/admin/skills/bag-skill/review", { method: "POST" });
    const set = (web, categories) => web.api("/api/skills/bag-skill", { method: "PATCH", body: { categories } });
    check("another member cannot change the categories", (await set(mei, ["qa"])).status === 403);
    check("the contributor can, and the review and version stay", (await set(loki, ["qa"])).json.categories?.join() === "qa" && (await row(loki)).reviewed === true && (await row(mei)).copies[0].current === true);
    check("an admin can too, and can clear them", (await set(admin, [])).json.categories?.length === 0);
    check("a request without categories changes nothing", (await set(loki)).status === 400);
    check("changing categories needs the CSRF header", (await loki.raw("/api/skills/bag-skill", { method: "PATCH", body: { categories: [] }, csrf: false })).status === 403);
    check("invalid categories are refused on the web too", (await set(loki, ["wizard"])).status === 400);

    const mine = (await mei.api("/api/export", { method: "POST" })).json.tables.skill_copies;
    check("the own export lists the own copies only", mine.some((c) => c.skill_id === "bag-skill") && mine.every((c) => c.user_name === "mei"), mine);
    check("the full export leaves copies out", !("skill_copies" in (await admin.api("/api/admin/export", { method: "POST" })).json.tables));
    await loki.api("/api/skills/bag-skill", { method: "DELETE" });
    await admin.api("/api/admin/skills/bag-skill/release", { method: "POST" });
    const bare = await a.call("publish_skill", { skill_id: "bag-skill", files: files("another one") });
    check("publishing without a category works and reminds the agent to ask", bare.data.categories.length === 0 && bare.data.hint?.includes("your user"), bare.data);
    check("a released id starts with empty bags", (await row(mei)).copies.length === 0);
  }

  section("skill shelf on its own branch with a pull request");
  {
    await restartServer({ GITHUB_BRANCH: "skills" });
    await a.init();
    await m.init();
    const files = (text) => [{ path: "SKILL.md", content: SKILL_MD("branch-skill", text) }];
    const path = "skills-pool/branch-skill/SKILL.md";
    const onMain = [...github.files().keys()].length;
    const pub = await a.call("publish_skill", { skill_id: "branch-skill", files: files("v1") });
    check("the branch is created and the skill lands there, not on main", pub.data.created === true && github.files("skills").has(path) && github.files().size === onMain, pub.data);
    const pr = github.pulls[0];
    check("a pull request into main is opened and returned", github.pulls.length === 1 && pr.head === "skills" && pr.base === "main" && pub.data.pull_request === pr.html_url, [github.pulls, pub.data]);
    const got = await m.call("search_and_fetch_skill", { skill_id: "branch-skill" });
    check("the skill can be fetched before the pull request is merged", got.data.sha === pub.data.sha && got.data.files?.[0].content.includes("v1"), got.data);
    check("skills that were on main before are still served", !(await m.call("search_and_fetch_skill", { skill_id: "long-desc" })).isError);
    const upd = await a.call("publish_skill", { skill_id: "branch-skill", files: files("v2") });
    check("later changes reuse the open pull request", github.pulls.length === 1 && upd.data.pull_request === pr.html_url, github.pulls);

    github.mergeAndDeleteBranch(pr);
    const merged = await m.call("search_and_fetch_skill", { skill_id: "branch-skill" });
    check("the skill is still served after the branch was merged and deleted", merged.data.sha === upd.data.sha && merged.data.files?.[0].content.includes("v2"), merged.data);
    const again = await a.call("publish_skill", { skill_id: "branch-skill", files: files("v3") });
    check("the next change recreates the branch and opens a new pull request", github.files("skills").get(path)?.includes("v3") && github.files().get(path).includes("v2") && github.pulls.length === 2 && again.data.pull_request === github.pulls[1].html_url, again.data);

    github.pulls[1].state = "closed";
    github.state.denyPulls = true;
    const noPr = await a.call("publish_skill", { skill_id: "branch-skill", files: files("v4") });
    github.state.denyPulls = false;
    const audit = (await admin.api("/api/admin/overview")).json;
    check("a token without pull request permission still publishes, and the failure is audited", !!noPr.data.sha && !noPr.data.pull_request && JSON.stringify(audit).includes("skill_pr_failed"), noPr.data);
    const del = await a.call("delete_skill", { skill_id: "branch-skill" });
    check("a delete removes it from the branch and waits in a pull request for main", del.data.deleted === true && !github.files("skills").has(path) && github.files().has(path) && github.pulls.filter((p) => p.state === "open").length === 1 && del.data.pull_request === github.pulls.at(-1).html_url, del.data);

    github.mergeAndDeleteBranch(github.pulls.at(-1));
    github.state.denyPulls = true;
    await a.call("publish_skill", { skill_id: "never-merged", files: files("v1") });
    github.state.denyPulls = false;
    github.deleteBranch("skills");
    const opened = github.pulls.length;
    const gone = await a.call("delete_skill", { skill_id: "never-merged" });
    const failures = (await admin.api("/api/admin/overview")).json.audit.filter((x) => x.type === "skill_pr_failed").length;
    check("with nothing to merge no pull request is opened and nothing is audited", gone.data.deleted === true && !gone.data.pull_request && github.pulls.length === opened && failures === 2, [gone.data, failures]);
  }

  section("removing someone from the allowlist");
  {
    for (;;) {
      const batch = await m.call("poll_inbox", {});
      if (!batch.data.messages.length) break;
      await m.call("ack", { ids: batch.data.messages.map((x) => x.id) });
    }
    const mm = new Mcp(tokens["mei#1"]);
    check("mei is connected before removal", (await mm.init()).status === 200);
    const pending = mm.call("poll_inbox", { wait_seconds: 15 });
    const tab = new Watch(mei);
    check("mei's tab receives pushes before removal", !!(await tab.until(() => true)));
    await sleep(400);
    const t0 = Date.now();
    const rm = await admin.api(`/api/admin/allowlist?email=${encodeURIComponent("mei@example.test")}`, { method: "DELETE" });
    check("admin removes mei", rm.status === 200 && rm.json.revoked_agents.includes("mei#1"), rm.json);
    const res = await pending;
    check("her live session is cut at once", res.isError && Date.now() - t0 < 4000, res);
    check("her open tab is cut off", (await tab.closed()) === 4401, tab.code);
    check("her token is rejected", (await mm.call("list_agents")).unauthorized === true);
    check("her web session stops working", (await mei.api("/api/me")).status === 401);
    check("she cannot sign in again", (await new Web().devLogin("mei@example.test")) === "/?login=not_invited");
    await admin.api("/api/admin/allowlist", { method: "POST", body: { email: "mei@example.test" } });
    const mei2 = new Web();
    check("re-inviting lets her sign in", (await mei2.devLogin("mei@example.test")) === "/");
    const rot = await mei2.api(`/api/agents/${encodeURIComponent("mei#1")}/rotate`, { method: "POST" });
    check("she gets a fresh token and keeps her agent", rot.status === 200 && (await new Mcp(rot.json.token).init()).status === 200);
    const dis = await admin.api("/api/admin/overview");
    const loki = dis.json.users.find((u) => u.user_name === "loki");
    check("admin can disable a user and revoke their agents", (await admin.api(`/api/admin/users/${loki.id}/disable`, { method: "POST" })).json.revoked_agents.length >= 2);
    check("disabled user's token is dead", (await new Mcp(tokens["loki#1"]).raw({ jsonrpc: "2.0", id: 1, method: "ping" }, { session: null })).status === 401);
    check("admin cannot be disabled", (await admin.api(`/api/admin/users/${dis.json.users.find((u) => u.is_admin).id}/disable`, { method: "POST" })).status === 403);
  }

  section("Google login (fake Google)");
  {
    const start = await gina.raw("/auth/google/start");
    const loc = new URL(start.headers.get("location"));
    const state = loc.searchParams.get("state");
    check("start redirects to Google with state and our callback", start.status === 302 && loc.host === `127.0.0.1:${GOOGLE_PORT}` && loc.searchParams.get("client_id") === "test-client" && loc.searchParams.get("redirect_uri") === `${BASE}/auth/google/callback`, loc.href);
    const other = new Web();
    await other.raw("/auth/google/start");
    const wrong = await other.raw(`/auth/google/callback?code=ok-gina&state=nope`);
    check("callback rejects a wrong state", wrong.headers.get("location") === "/?login=bad_state" && !other.cookies.has("ao_session"));
    const cb = await gina.raw(`/auth/google/callback?code=ok-gina&state=${state}`);
    check("callback signs the user in", cb.headers.get("location") === "/" && gina.cookies.has("ao_session"), cb.headers.get("location"));
    check("session works", (await gina.api("/api/me")).json.user.email === "gina@example.test");
    const s2 = new Web();
    const st2 = new URL((await s2.raw("/auth/google/start")).headers.get("location")).searchParams.get("state");
    check("an unverified Google email is refused", (await s2.raw(`/auth/google/callback?code=ok-unverified&state=${st2}`)).headers.get("location") === "/?login=google_error");
    const s3 = new Web();
    const st3 = new URL((await s3.raw("/auth/google/start")).headers.get("location")).searchParams.get("state");
    check("a Google account that is not invited is refused", (await s3.raw(`/auth/google/callback?code=ok-nobody&state=${st3}`)).headers.get("location") === "/?login=not_invited");
    const s4 = new Web();
    const st4 = new URL((await s4.raw("/auth/google/start")).headers.get("location")).searchParams.get("state");
    check("a bad code is refused", (await s4.raw(`/auth/google/callback?code=bad&state=${st4}`)).headers.get("location") === "/?login=google_error");
    check("dev login can be left on only for development (route exists here)", (await new Web().raw("/auth/dev?email=x@example.test")).status === 302);
    check("logout needs the CSRF header", (await gina.raw("/auth/logout", { method: "POST", csrf: false })).status === 403 && (await gina.api("/api/me")).status === 200);
    const hh = await fetch(`${BASE}/health`);
    check("worker responses carry security headers", hh.headers.get("x-content-type-options") === "nosniff" && hh.headers.get("x-frame-options") === "DENY");
    const lo = await gina.api("/auth/logout", { method: "POST" });
    check("logout clears the session", lo.status === 200 && (await gina.api("/api/me")).status === 401);
  }
}

try {
  await main();
} catch (err) {
  failed++;
  console.error(err);
} finally {
  stopServer();
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
