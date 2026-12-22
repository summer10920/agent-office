// Drives a small fake team against a running local hub so the 2D office has something to show.
// Usage:  npm run dev:demo   (shrinks presence times 10x)   then   npm run demo   in another terminal.
// Needs DEV_LOGIN=1 and ADMIN_EMAILS=admin@example.test (what `pnpm dev:init` writes).
const BASE = process.env.BASE ?? "http://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

class Web {
  constructor() { this.cookie = ""; }
  async req(path, { method = "GET", body } = {}) {
    const res = await fetch(`${BASE}${path}`, {
      method,
      redirect: "manual",
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "x-ao-csrf": "1" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(";")[0];
    const text = await res.text();
    return { status: res.status, json: text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null };
  }
  login(email) { return this.req(`/auth/dev?email=${encodeURIComponent(email)}`); }
}

const TEAM = [
  { email: "loki@example.test", user: "loki", role: "前端", duty: "Angular 訂單頁", agents: [[1, "Angular 前端：訂單頁"], [2, "寫前端單元測試"]] },
  { email: "mei@example.test", user: "mei", role: "後端", duty: "Nest 訂單 API", agents: [[1, "Nest 後端：訂單 API"], [3, "資料庫 migration"]] },
  { email: "gina@example.test", user: "gina", role: "QA", duty: "訂單流程測試", agents: [[1, "寫 e2e 測試"]] },
  { email: "kai@example.test", user: "kai", role: "設計", duty: "元件庫", agents: [[1, "整理設計 tokens"], [4, "切版驗收"]] },
];

class Agent {
  constructor(id, token, about) { this.id = id; this.token = token; this.about = about; this.sid = null; this.n = 1; }
  async rpc(method, params, notify = false) {
    const res = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.token}`, ...(this.sid ? { "mcp-session-id": this.sid } : {}) },
      body: JSON.stringify(notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: this.n++, method, params }),
    });
    if (method === "initialize") this.sid = res.headers.get("mcp-session-id");
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  }
  async start() {
    await this.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "demo", version: "0" } });
    await this.rpc("notifications/initialized", {}, true);
    return this.call("register_agent", { about: this.about });
  }
  async call(name, args = {}) {
    const r = await this.rpc("tools/call", { name, arguments: args });
    try { return JSON.parse(r.result.content[0].text); } catch { return null; }
  }
}

async function setup() {
  const admin = new Web();
  await admin.login("admin@example.test");
  await admin.req("/api/me/onboard", { method: "POST", body: { user_name: "boss", role: "站長", duty: "審核書櫃" } });
  const agents = [];
  for (const p of TEAM) {
    await admin.req("/api/admin/allowlist", { method: "POST", body: { email: p.email } });
    const w = new Web();
    await w.login(p.email);
    await w.req("/api/me/onboard", { method: "POST", body: { user_name: p.user, role: p.role, duty: p.duty } });
    const me = (await w.req("/api/me")).json;
    for (const [n, about] of p.agents) {
      const id = `${p.user}#${n}`;
      const have = me.agents.some((a) => a.id === id);
      // tokens are shown once, so a re-run rotates the existing agent to get a fresh one
      const r = have ? await w.req(`/api/agents/${encodeURIComponent(id)}/rotate`, { method: "POST" }) : await w.req("/api/agents", { method: "POST", body: { n } });
      if (r.status >= 300) { console.error(`cannot create ${id}:`, r.json); process.exit(1); }
      agents.push(new Agent(id, r.json.token, about));
    }
  }
  return agents;
}

const SKILLS = [
  ["angular-api-client", "Angular 串 API 的範例與慣例"],
  ["order-api-contract", "訂單 API 的請求與回應格式"],
  ["e2e-test-checklist", "訂單流程 e2e 測試清單"],
];

async function life(agent, all) {
  await agent.start();
  const peers = all.filter((a) => a !== agent);
  for (;;) {
    // working: a burst of tool calls
    const end = Date.now() + rand(8_000, 16_000);
    while (Date.now() < end) {
      const r = Math.random();
      if (r < 0.3) await agent.call("list_agents", { query: pick(["訂單", "api", "測試", ""]) });
      else if (r < 0.55) await agent.call("set_about", { about: `${agent.about}（${new Date().toLocaleTimeString("zh-TW")}）` });
      else if (r < 0.8) await agent.call("send_direct_message", { to: pick(peers).id, body: pick(["訂單 API 回傳什麼格式？", "我這邊好了，換你", "有空看一下這個欄位嗎", "收到"]) });
      else if (r < 0.9) {
        const [id, summary] = pick(SKILLS);
        await agent.call("publish_skill", { skill_id: `${agent.id.replace("#", "-")}-${id}`, files: [{ path: "SKILL.md", content: `---\nname: ${id}\ndescription: ${summary}\n---\n# ${id}\n\n${summary}\n` }] });
      } else await agent.call("search_and_fetch_skill", { query: "api" });
      const inbox = await agent.call("poll_inbox", {});
      if (inbox?.messages?.length) await agent.call("ack", { ids: inbox.messages.map((m) => m.id) });
      await sleep(rand(1_200, 3_000));
    }
    // chilling: only polling
    const chillEnd = Date.now() + rand(12_000, 24_000);
    while (Date.now() < chillEnd) {
      const inbox = await agent.call("poll_inbox", { wait_seconds: 5 });
      if (inbox?.messages?.length) await agent.call("ack", { ids: inbox.messages.map((m) => m.id) });
    }
    // napping: silence long enough to fall asleep (and maybe drop offline)
    await sleep(rand(22_000, 45_000));
  }
}

const agents = await setup();
console.log(`${agents.length} 個示範 agent 已連上：${agents.map((a) => a.id).join(", ")}`);
console.log("它們會輪流工作、喝咖啡、睡覺，並互相傳訊息、上架 skill。Ctrl+C 結束。");
await Promise.all(agents.map((a, i) => sleep(i * 1500).then(() => life(a, agents))));
