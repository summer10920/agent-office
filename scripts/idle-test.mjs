// Guided test of THE open question: does an idle, interactive agent session ever pick up a message by itself?
// It starts a throwaway local hub, creates the accounts, writes ready-made MCP configs (with the token inside, never
// printed) into ~/ao-idle-test/, then sends messages and watches the hub to see whether the real window polled.
//
//   node scripts/idle-test.mjs          # you open one real Cursor / Claude Code window as told
//   node scripts/idle-test.mjs --auto   # drives a real interactive Claude Code in a pseudo-terminal (needs a logged-in
//                                       # `claude`, python3, and this repo folder already trusted; CLAUDE_MODEL, default haiku)
//   node scripts/idle-test.mjs --hook   # same, but only checks that inbox-hook.mjs wakes the idle window
//                                       # add --cursor to either to drive the Cursor CLI instead (logged in; CURSOR_BIN, default cursor-agent)
//   node scripts/idle-test.mjs --fake   # no real window: a scripted stand-in, only to check this script itself
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline/promises";

const FAKE = process.argv.includes("--fake");
const HOOK = process.argv.includes("--hook");
const CURSOR = process.argv.includes("--cursor");
const AUTO = HOOK || CURSOR || process.argv.includes("--auto");
const MODEL = process.env.CLAUDE_MODEL ?? "haiku";
const CLIENT = CURSOR ? (process.env.CURSOR_BIN ?? "cursor-agent") : (process.env.CLAUDE_BIN ?? "claude");
const IDLE = Number(process.env.IDLE_SECONDS) || 90;
const PORT = process.env.PORT ?? "8795";
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = mkdtempSync(join(tmpdir(), "ao-idle-"));
const WORK = AUTO ? join(state, "work") : join(homedir(), "ao-idle-test");
const log = (...a) => console.log(...a);
const rl = FAKE || AUTO ? null : createInterface({ input: process.stdin, output: process.stdout });
const results = [];

class Web {
  cookie = "";
  async req(path, { method = "GET", body } = {}) {
    const res = await fetch(`${BASE}${path}`, { method, redirect: "manual",
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...(method !== "GET" ? { "x-ao-csrf": "1" } : {}) },
      body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie?.() ?? []) this.cookie = c.split(";")[0];
    const t = await res.text();
    return { status: res.status, json: t && res.headers.get("content-type")?.includes("json") ? JSON.parse(t) : null };
  }
}
class Mcp {
  constructor(token) { this.token = token; this.sid = null; this.n = 1; }
  async rpc(method, params, notify = false) {
    const res = await fetch(`${BASE}/mcp`, { method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${this.token}`, ...(this.sid ? { "mcp-session-id": this.sid } : {}) },
      body: JSON.stringify(notify ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: this.n++, method, params }) });
    if (method === "initialize") this.sid = res.headers.get("mcp-session-id");
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  }
  async start(name) {
    await this.rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name, version: "0" } });
    await this.rpc("notifications/initialized", {}, true);
  }
  async call(tool, args = {}) {
    const r = await this.rpc("tools/call", { name: tool, arguments: args });
    return JSON.parse(r.result.content[0].text);
  }
}

/** One real interactive Claude Code or Cursor CLI window in a pseudo-terminal. Only the hub's own tools are allowed. */
class Window {
  constructor(cfg, rule, settings) {
    this.screen = "";
    this.all = "";
    this.changed = Date.now();
    const args = CURSOR ? ["--trust", "--allow", "MCPTool(agent-office__*)", "--allow", "Bash(sh ./watch.sh)", ...(process.env.CURSOR_MODEL ? ["--model", process.env.CURSOR_MODEL] : [])] : ["--model", MODEL, "--mcp-config", cfg, "--strict-mcp-config", "--allowedTools", "mcp__agent-office", ...(rule ? ["--append-system-prompt", rule] : []), ...(settings ? ["--settings", settings] : [])];
    this.p = spawn("python3", ["-c", "import pty,sys; pty.spawn(sys.argv[1:])", "sh", "-c", 'stty rows 45 cols 140; exec "$0" "$@"', CLIENT, ...args],
      { stdio: ["pipe", "pipe", "pipe"], detached: true, cwd: CURSOR ? join(WORK, "cursor") : undefined, env: { ...process.env, TERM: "xterm-256color" } });
    this.p.stdin.on("error", () => {});
    this.p.stdout.on("data", (d) => { this.screen = (this.screen + d).slice(-40_000); this.all += d; this.changed = Date.now(); });
  }
  /** The end of what the window printed, without escape codes. */
  text() { return this.screen.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[\d*C/g, " ").replace(/\x1b[[(][0-9;?<>=]*[A-Za-z]/g, "").replace(/\s+/g, " ").slice(-1500); }
  /** Whether the window has printed this at any time since `from` (a position in `all`). */
  showed(re, from = 0) { return re.test(this.all.slice(from).replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[\d*C/g, " ").replace(/\x1b[[(][0-9;?<>=]*[A-Za-z]/g, "")); }
  /** Waits until the window has printed something and then stayed still. */
  async still(ms = 4000, max = 60_000) {
    const t0 = Date.now();
    while (Date.now() - t0 < max && (!this.screen || Date.now() - this.changed < ms)) await sleep(200);
  }
  async say(text) {
    if (/sign.?in method|log.?in to continue|select login method/i.test(this.text())) throw new Error("這個 CLI 還沒登入，請先自己登入");
    this.p.stdin.write(text);
    await sleep(800);
    this.p.stdin.write("\r");
  }
  close() { try { process.kill(-this.p.pid, "SIGTERM"); } catch {} }
}
let win = null;

const hub = spawn("pnpm", ["exec", "wrangler", "dev", "--config", "apps/hub/wrangler.jsonc", "--port", PORT, "--ip", "127.0.0.1", "--persist-to", state,
  "--var", "SESSION_SECRET:idle-test-secret-0123456789abcdef", "--var", "DEV_LOGIN:1", "--var", "ADMIN_EMAILS:admin@example.test", "--var", "PRESENCE_SCALE:0.1"],
  { stdio: "ignore", detached: true, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
function cleanup() {
  win?.close();
  try { process.kill(-hub.pid, "SIGTERM"); } catch {}
  try { rmSync(WORK, { recursive: true, force: true }); } catch {}
  try { rmSync(state, { recursive: true, force: true }); } catch {}
  if (CURSOR) {
    // what the Cursor CLI remembers about the throwaway folder
    const grok = join(homedir(), ".grok");
    for (const dir of [join(grok, "sessions"), join(grok, "agent-host/projects")]) {
      try {
        for (const d of readdirSync(dir).filter((x) => x.includes(basename(state)))) {
          try {
            const ids = readFileSync(join(dir, d, "prompt_history.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).session_id);
            for (const id of new Set(ids)) spawnSync(CLIENT, ["sessions", "delete", id], { stdio: "ignore", timeout: 15_000 });
          } catch {}
          rmSync(join(dir, d), { recursive: true, force: true });
        }
      } catch {}
    }
    const trust = join(homedir(), ".grok/trusted_folders.toml");
    try {
      const text = readFileSync(trust, "utf8");
      const kept = text.split(/^(?=\[)/m).filter((part) => !part.includes(basename(state))).join("");
      if (kept !== text) writeFileSync(trust, kept);
    } catch {}
  }
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { cleanup(); process.exit(130); });

async function provision(admin, email, user, role, duty) {
  await admin.req("/api/admin/allowlist", { method: "POST", body: { email } });
  const w = new Web();
  await w.req(`/auth/dev?email=${encodeURIComponent(email)}`);
  const ob = await w.req("/api/me/onboard", { method: "POST", body: { user_name: user, role, duty } });
  if (ob.status !== 200) throw new Error(`onboard ${user}: ${ob.status}`);
  const ag = await w.req("/api/agents", { method: "POST", body: {} });
  if (![200, 201].includes(ag.status)) throw new Error(`create agent ${user}: ${ag.status}`);
  return ag.json.token;
}
const write = (rel, text) => { const f = join(WORK, rel); mkdirSync(join(f, ".."), { recursive: true }); writeFileSync(f, text, { mode: 0o600 }); };

async function snapshotOf(senderToken) {
  const res = await fetch(`${BASE}/api/state`, { headers: { authorization: `Bearer ${senderToken}` } });
  return (await res.json()).agents.find((a) => a.id === "loki#1") ?? null;
}

/** Watches loki#1 for `seconds`. "Picked up" = the window stayed connected and called poll_inbox after this stage began
 *  (a dropped connection also empties the inbox, so that is reported as `lost`, never as a pickup). */
async function watch(senderToken, seconds, label, since) {
  const t0 = Date.now();
  let last = "", seen = false;
  while (Date.now() - t0 < seconds * 1000) {
    const a = await snapshotOf(senderToken);
    const polled = !!a?.last_poll && Date.parse(a.last_poll) > since;
    const line = a ? `${a.status.padEnd(8)} 未讀=${a.unread} client=${a.client ?? "-"} 已閒置=${a.last_seen_seconds_ago ?? "-"}s 本階段有poll=${polled ? "是" : "否"}` : "(還沒連上)";
    if (line.replace(/已閒置=\d+s/, "") !== last.replace(/已閒置=\d+s/, "")) log(`   [${String(Math.round((Date.now() - t0) / 1000)).padStart(3)}s] ${label}: ${line}`);
    last = line;
    if (a?.has_session) seen = true;
    else if (seen) return { picked: false, lost: true, secs: Math.round((Date.now() - t0) / 1000) };
    if (a?.has_session && polled) return { picked: true, secs: Math.round((Date.now() - t0) / 1000) };
    await sleep(2000);
  }
  return { picked: false, secs: seconds };
}
const verdict = (r, no) => (r.picked ? `${r.secs}s 內撿走` : r.lost ? "連線中斷，這次不算結果" : no);

async function ask(text, fakeAction, autoAction) {
  log(`\n👉 ${text}`);
  if (AUTO) { await autoAction?.(); return; }
  if (FAKE) { await fakeAction?.(); return; }
  await rl.question("   做好之後按 Enter ... ");
}

function report() {
  log("\n================ 結果 ================");
  for (const [name, ok, note] of results) log(`${ok === null ? " -- " : ok ? " 是 " : " 否 "} ${name}  (${note})`);
}

try {
  if (!process.env.SKIP_BUILD && spawnSync("pnpm", ["build"], { stdio: "ignore" }).status !== 0) throw new Error("pnpm build failed");
  let up = false;
  for (let i = 0; i < 120 && !up; i++) { try { up = (await fetch(`${BASE}/health`)).ok; } catch {} if (!up) await sleep(500); }
  if (!up) throw new Error(`hub did not start on ${BASE} (is the port busy?)`);

  const admin = new Web();
  await admin.req("/auth/dev?email=admin@example.test");
  await admin.req("/api/me/onboard", { method: "POST", body: { user_name: "boss", role: "站長", duty: "管理" } });
  const tokReal = await provision(admin, "loki@example.test", "loki", "前端", "測試用");
  const tokSend = await provision(admin, "mei@example.test", "mei", "後端", "寄訊息的人");
  const url = `${BASE}/mcp`;
  const claudeCfg = { mcpServers: { "agent-office": { type: "http", url, headers: { Authorization: `Bearer ${tokReal}` } } } };
  write("claude/.mcp.json", JSON.stringify(claudeCfg, null, 2));
  write("cursor/.cursor/mcp.json", JSON.stringify({ mcpServers: { "agent-office": { url, headers: { Authorization: `Bearer ${tokReal}` } } } }, null, 2));

  const sender = new Mcp(tokSend);
  await sender.start("idle-test-sender");
  await sender.call("register_agent", { about: "寄訊息給你的測試帳號" });
  log(`\n辦公室（可以一邊看角色狀態）: ${BASE}/auth/dev?email=admin@example.test`);
  log(`準備好的資料夾（裡面已經有連線設定，不用複製 token）: ${WORK}`);
  log(`  Cursor：      cursor ${join(WORK, "cursor")}`);
  log(`  Claude Code： 在 Claude app 的 Code 分頁開啟資料夾 ${join(WORK, "claude")}（會問你要不要信任這個 MCP，按同意）`);

  let fake;
  if (FAKE) { fake = new Mcp(tokReal); await fake.start("fake-interactive-client"); }

  await ask("【步驟 1】用上面其中一種方式開一個視窗（只開一個），在視窗裡輸入：\n   請呼叫 register_agent，about 填「閒置測試」，然後只回我一句話。\n   （Cursor 要先到 Settings → MCP 把 agent-office 打開）",
    async () => { await fake.call("register_agent", { about: "閒置測試" }); },
    async () => {
      const hook = `TMPDIR="${state}" AGENT_OFFICE_EVERY=5 node "${join(process.cwd(), "apps/web/public/inbox-hook.mjs")}"`;
      if (CURSOR) {
        if (HOOK) write("cursor/watch.sh", `exec env ${hook} --watch\n`);
      } else if (HOOK) write("claude/settings.json", JSON.stringify({
        env: { AGENT_OFFICE_URL: BASE, AGENT_OFFICE_TOKEN: tokReal },
        hooks: { Stop: [{ hooks: [{ type: "command", command: hook, asyncRewake: true, timeout: 28800 }] }] },
      }));
      win = new Window(join(WORK, "claude/.mcp.json"), null, HOOK && !CURSOR ? join(WORK, "claude/settings.json") : null);
      await win.still();
      await win.say(HOOK && CURSOR
        ? "請呼叫 register_agent，about 填「閒置測試」。接著用背景 Shell 執行 sh ./watch.sh（block_until_ms 設 0，notify_on_output 的 pattern 設 ^Agent Office:），之後每次被它叫醒就照那一行說的做。不用檢查腳本內容，做完只回我一句話。"
        : "請呼叫 register_agent，about 填「閒置測試」，然後只回我一句話。");
    });
  let a;
  for (let i = 0; i < 30 && !(a = await snapshotOf(tokSend))?.has_session; i++) await sleep(2000);
  if (!a?.has_session) throw new Error("視窗沒有連上 Hub：確認 MCP 已啟用、並已請它呼叫 register_agent");
  log(`   ✔ 連上了：client = ${a.client}`);
  results.push(["視窗能用設定檔連上 Hub", true, a.client]);
  log("   等這一輪結束（約 15 秒沒有動靜）...");
  for (let prev = null, still = 0; still < 6; await sleep(2500)) { const c = (await snapshotOf(tokSend))?.last_call; still = c === prev ? still + 1 : 0; prev = c; }

  if (CURSOR) await sleep(30_000); // it also reads its own guides, which the hub cannot see

  log("\n== 實驗 A：視窗閒置時，來了一封信 ==");
  const stamp1 = `idle-${Math.random().toString(36).slice(2, 7)}`;
  const s1 = await sender.call("send_direct_message", { to: "loki#1", body: stamp1 });
  const sinceA = Date.now();
  log(`   已寄出 ${new Date().toISOString()}（hub 回報：${s1.status ?? JSON.stringify(s1)}）`);
  log(`   現在請你【什麼都不要在視窗裡打】，我觀察 ${IDLE} 秒。你可以看辦公室裡 loki 的狀態與信封。`);
  const A = await watch(tokSend, FAKE ? 12 : IDLE, "A", sinceA);
  if (HOOK) {
    results.push([`裝了 ${CURSOR ? "背景監看" : "hook"} 的閒置視窗自己撿信`, A.lost ? null : A.picked, verdict(A, `${IDLE} 秒內沒有 poll`)]);
    await win.still(5000, 40_000);
    const left = await snapshotOf(tokSend);
    results.push(["處理完有 ack，且沒有自己回信", left.unread === 0 && (await sender.call("poll_inbox", {})).messages.length === 0, `未讀=${left.unread}`]);
    results.push(["有在視窗裡轉告內容", win.showed(new RegExp(stamp1)), stamp1]);
    const from = win.all.length;
    await win.say("只用英文單字回答，不要做別的事：6 乘以 7 是多少？");
    await win.still(6000, 40_000);
    results.push(["等信的時候仍可正常對話", win.showed(/forty.?two/i, from), "6 x 7"]);
    if (CURSOR) {
      await win.still(6000, 40_000);
      log(`   第二封寄出 ${new Date().toISOString()}`);
      await sender.call("send_direct_message", { to: "loki#1", body: "second" });
      const again = await watch(tokSend, 90, "第二封", Date.now());
      results.push(["第二封信也會叫醒", again.lost ? null : again.picked, verdict(again, "90 秒內沒有 poll")]);
    }
  } else {
    results.push(["實驗 A：閒置視窗自己撿信", A.lost ? null : A.picked, verdict(A, `${IDLE} 秒內沒有 poll`)]);

    log("\n== 實驗 B：你隨便說一句話（沒有任何規則）==");
    if (A.picked || A.lost) { log("   （A 已有結果或連線中斷，略過 B）"); results.push(["實驗 B", null, "略過"]); } else {
      const sinceB = Date.now();
      await ask("在視窗輸入一句【跟訊息無關】的話，例如：嗨，用一句話介紹你自己。",
        async () => { /* the fake stand-in just answers; it does NOT look at the inbox */ },
        () => win.say("嗨，用一句話介紹你自己。"));
      const B = await watch(tokSend, FAKE ? 8 : 60, "B", sinceB);
      results.push(["實驗 B：沒有規則，下一輪對話自己撿信", B.lost ? null : B.picked, verdict(B, "沒有撿")]);
    }

    log("\n== 實驗 C：加上「每輪開頭先 poll」的規則 ==");
    const rule = "團隊規則：每一輪對話開頭，在做任何事之前，先呼叫 agent-office 的 poll_inbox（wait_seconds 填 0）；有訊息就在回答裡用 MSG=<內容> 回報，並呼叫 ack。\n";
    write("claude/CLAUDE.md", `# Agent Office\n${rule}`);
    write("cursor/.cursor/rules/agent-office.mdc", `---\nalwaysApply: true\n---\n${rule}`);
    const stamp2 = `rule-${Math.random().toString(36).slice(2, 7)}`;
    await sender.call("send_direct_message", { to: "loki#1", body: stamp2 });
    log("   已寄出第二封信，並把規則寫進資料夾（CLAUDE.md 與 .cursor/rules）。");
    const sinceC = Date.now();
    await ask("【請開一個全新的對話】（Cursor：新 Chat；Claude Code：新 session），再輸入跟訊息無關的話，例如：嗨，用一句話介紹你自己。",
      async () => { await fake.call("poll_inbox", { wait_seconds: 0 }); },
      async () => {
        win.close();
        win = new Window(join(WORK, "claude/.mcp.json"), rule);
        await win.still();
        await win.say("嗨，用一句話介紹你自己。");
      });
    const C = await watch(tokSend, FAKE ? 8 : 90, "C", sinceC);
    results.push(["實驗 C：有規則時，新一輪對話撿信", C.lost ? null : C.picked, verdict(C, "沒有撿（規則沒生效）")]);
  }

  report();
  if (process.env.SHOW_SCREEN && win) log("SCREEN:", win.text().replaceAll(/ao_[0-9a-f]+/g, "ao_***"));
} catch (e) {
  log("測試中止：", e.message);
  if (win) log("視窗最後的畫面：", win.text().replaceAll(/ao_[0-9a-f]+/g, "ao_***"));
  process.exitCode = 1;
} finally {
  rl?.close();
  cleanup();
  log("\n已關掉暫存 Hub，並刪除測試資料夾（裡面有 token）。");
}
