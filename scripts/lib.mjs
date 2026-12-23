// Shared by the scripts in this folder: a throwaway local hub, a web client with a cookie jar and a minimal MCP client.
import { spawn } from "node:child_process";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Settings for a hub that does not depend on a developer's own .dev.vars. */
export const TEST_VARS = { SESSION_SECRET: "local-test-secret-0123456789abcdef", DEV_LOGIN: "1", ADMIN_EMAILS: "admin@example.test" };

/** Starts `wrangler dev` with its storage in `state`. Use `hubReady` to wait for it and `stopHub` to end it. */
export function startHub({ port, state, vars = {} }) {
  const args = ["exec", "wrangler", "dev", "--config", "apps/hub/wrangler.jsonc", "--port", String(port), "--ip", "127.0.0.1", "--persist-to", state,
    "--inspector-port", String(Number(port) + 1000)]; // hubs started at the same moment would otherwise pick the same one
  for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
  const hub = spawn("pnpm", args, { stdio: ["ignore", "pipe", "pipe"], detached: true, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
  hub.log = "";
  for (const out of [hub.stdout, hub.stderr]) out.on("data", (d) => (hub.log = (hub.log + d).slice(-20_000)));
  return hub;
}

export async function hubReady(base, hub) {
  for (let i = 0; i < 120 && hub.exitCode === null; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
    await sleep(500);
  }
  throw new Error(`the hub did not start on ${base} (is the port busy?)\n${hub.log}`);
}

/** wrangler runs workerd as a child, so the whole process group has to go. */
export function stopHub(hub) {
  try { process.kill(-hub.pid, "SIGTERM"); } catch {}
}

/** A browser: keeps cookies and sends the CSRF header. */
export class Web {
  constructor(base) { this.base = base; this.cookies = new Map(); }
  absorb(res) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i), value = pair.slice(i + 1);
      if (/Max-Age=0/i.test(c) || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "); }
  async raw(path, { method = "GET", body, csrf = true, headers = {} } = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      redirect: "manual",
      headers: { ...(this.cookies.size ? { cookie: this.header() } : {}), ...(body ? { "content-type": "application/json" } : {}), ...(csrf && method !== "GET" ? { "x-ao-csrf": "1" } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    this.absorb(res);
    return res;
  }
  async api(path, opts) {
    const res = await this.raw(path, opts);
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null, location: res.headers.get("location") };
  }
  /** Returns where the hub redirects to: "/" when signed in. */
  async devLogin(email) {
    return (await this.raw(`/auth/dev?email=${encodeURIComponent(email)}`)).headers.get("location");
  }
}

export class Mcp {
  constructor(base, token) { this.base = base; this.token = token; this.sessionId = null; this.nextId = 1; }
  async raw(body, { session = this.sessionId, token = this.token } = {}) {
    const res = await fetch(`${this.base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(session ? { "mcp-session-id": session } : {}) },
      body: JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  }
  async init(client = "test") {
    const r = await this.raw({ jsonrpc: "2.0", id: this.nextId++, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: client, version: "0" } } }, { session: null });
    this.sessionId = r.headers.get("mcp-session-id");
    await this.raw({ jsonrpc: "2.0", method: "notifications/initialized" });
    return r;
  }
  async call(name, args = {}) {
    const r = await this.raw({ jsonrpc: "2.0", id: this.nextId++, method: "tools/call", params: { name, arguments: args } });
    if (r.status === 401) return { unauthorized: true, status: 401, json: r.json };
    if (r.json?.error) return { rpcError: r.json.error, status: r.status };
    return { isError: r.json.result.isError, data: JSON.parse(r.json.result.content[0].text), status: r.status };
  }
}

/** Signs in and picks a userName, unless that was done before. */
async function join(web, { email, user, role, duty }) {
  const to = await web.devLogin(email);
  if (to !== "/") throw new Error(`sign in as ${email}: ${to}`);
  if ((await web.api("/api/me")).json.user.user_name) return web;
  const r = await web.api("/api/me/onboard", { method: "POST", body: { user_name: user, role, duty } });
  if (r.status !== 200) throw new Error(`onboard ${user}: ${r.status} ${r.json?.error}`);
  return web;
}

export const joinAdmin = (base) => join(new Web(base), { email: "admin@example.test", user: "boss", role: "站長", duty: "管理" });

/** Invites someone and signs them in. */
export async function joinMember(admin, person) {
  await admin.api("/api/admin/allowlist", { method: "POST", body: { email: person.email } });
  return join(new Web(admin.base), person);
}

/** Token of agent number `n`. Tokens are shown once, so an agent that already exists gets a new one. */
export async function agentToken(web, n = 1) {
  const have = (await web.api("/api/me")).json.agents.find((a) => a.n === n);
  const r = have
    ? await web.api(`/api/agents/${encodeURIComponent(have.id)}/rotate`, { method: "POST" })
    : await web.api("/api/agents", { method: "POST", body: { n } });
  if (r.status >= 300) throw new Error(`create agent ${n}: ${r.status} ${r.json?.error}`);
  return r.json.token;
}
