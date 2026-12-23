// One command to watch a simulated team: builds the web app, starts a throwaway local hub (fresh state, presence
// times shrunk 10x), runs fake agents against it and opens the browser. Ctrl+C stops everything.
//   pnpm demo
//   PORT=8791 pnpm demo                                    # another port
//   BASE=http://127.0.0.1:8787 node scripts/demo.mjs       # only the agents, against a hub you already run (`pnpm dev`)
import { execFile, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Mcp, TEST_VARS, agentToken, hubReady, joinAdmin, joinMember, sleep, startHub, stopHub } from "./lib.mjs";

const PORT = process.env.PORT ?? "8787";
const BASE = process.env.BASE ?? `http://127.0.0.1:${PORT}`;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];

const TEAM = [
  { email: "loki@example.test", user: "loki", role: "前端", duty: "Angular 訂單頁", agents: [[1, "Angular 前端：訂單頁"], [2, "寫前端單元測試"]] },
  { email: "mei@example.test", user: "mei", role: "後端", duty: "Nest 訂單 API", agents: [[1, "Nest 後端：訂單 API"], [3, "資料庫 migration"]] },
  { email: "gina@example.test", user: "gina", role: "QA", duty: "訂單流程測試", agents: [[1, "寫 e2e 測試"]] },
  { email: "kai@example.test", user: "kai", role: "設計", duty: "元件庫", agents: [[1, "整理設計 tokens"], [4, "切版驗收"]] },
];

const SKILLS = [
  ["angular-api-client", "Angular 串 API 的範例與慣例", ["frontend"]],
  ["order-api-contract", "訂單 API 的請求與回應格式", ["backend", "frontend"]],
  ["e2e-test-checklist", "訂單流程 e2e 測試清單", ["qa"]],
  ["button-states", "按鈕各種狀態的設計規範", ["design", "frontend"]],
  ["db-migration", "資料庫 migration 的步驟與回復方式", ["data", "backend"]],
  ["release-steps", "上線前後要做的事", ["devops"]],
  ["user-story", "需求描述的寫法", ["product"]],
  ["commit-style", "提交訊息的慣例", ["general"]],
  ["meeting-notes", "會議紀錄範本"],
];

/** Lives until the hub goes away, for example because the web app was rebuilt; then connects again. */
async function live(agent, all) {
  for (;;) {
    await life(agent, all).catch(() => {});
    await sleep(3_000);
  }
}

async function life(agent, all) {
  const poll = async (args) => {
    const { data } = await agent.call("poll_inbox", args);
    if (!data) throw new Error("the session is gone");
    if (data.messages?.length) await agent.call("ack", { ids: data.messages.map((m) => m.id) });
  };
  await agent.init("demo");
  await agent.call("register_agent", { about: agent.about });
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
        const [id, summary, categories] = pick(SKILLS);
        await agent.call("publish_skill", { categories, skill_id: `${agent.id.split("#")[0]}-${id}`, files: [{ path: "SKILL.md", content: `---\nname: ${id}\ndescription: ${summary}\n---\n# ${id}\n\n${summary}\n` }] });
      } else {
        const { matches } = (await agent.call("search_and_fetch_skill", { query: "" })).data;
        if (matches?.length) await agent.call("search_and_fetch_skill", { skill_id: pick(matches).id });
      }
      await poll();
      await sleep(rand(1_200, 3_000));
    }
    // chilling: only polling
    const chillEnd = Date.now() + rand(12_000, 24_000);
    while (Date.now() < chillEnd) {
      await poll({ wait_seconds: 5 });
    }
    // napping: silence long enough to fall asleep (and maybe drop offline)
    await sleep(rand(22_000, 45_000));
  }
}

async function startOwnHub() {
  console.log("Building the web app...");
  if (spawnSync("pnpm", ["build"], { stdio: "inherit" }).status !== 0) process.exit(1);
  const state = mkdtempSync(join(tmpdir(), "ao-demo-"));
  const hub = startHub({ port: PORT, state, vars: { ...TEST_VARS, PRESENCE_SCALE: "0.1" } });
  const stop = (code) => {
    stopHub(hub);
    rmSync(state, { recursive: true, force: true });
    process.exit(code);
  };
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => stop(0));
  await hubReady(BASE, hub).catch((e) => { console.error(e.message); stop(1); });
}

function openBrowser(url) {
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  execFile(opener, [url], (err) => { if (err) console.log(`Open this in your browser: ${url}`); });
}

if (!process.env.BASE) await startOwnHub();
const admin = await joinAdmin(BASE);
const agents = [Object.assign(new Mcp(BASE, await agentToken(admin)), { id: "boss#1", about: "看整體進度" })];
for (const person of TEAM) {
  const web = await joinMember(admin, person);
  for (const [n, about] of person.agents) agents.push(Object.assign(new Mcp(BASE, await agentToken(web, n)), { id: `${person.user}#${n}`, about }));
}
if (!process.env.BASE && !process.env.NO_OPEN) openBrowser(`${BASE}/auth/dev?email=admin@example.test`);
console.log(`\n辦公室在 ${BASE}（站長 admin@example.test，開發登入）。`);
console.log(`${agents.length} 個示範 agent 已連上：${agents.map((a) => a.id).join(", ")}。Ctrl+C 結束。`);
await Promise.all(agents.map((a, i) => sleep(i * 1500).then(() => live(a, agents))));
