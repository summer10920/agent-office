// Real-client test: starts a throwaway local hub, creates two agents (alice#1, bob#1) and drives two
// REAL Claude Code sessions (headless `claude -p`) against it through MCP, with the tokens in an --mcp-config file.
// Usage:  CLAUDE_BIN=/path/to/claude node scripts/real-test.mjs        (model: CLAUDE_MODEL, default haiku)
// Tokens are written to a temp dir and never printed. Everything is deleted at the end.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_VARS, agentToken, hubReady, joinAdmin, joinMember, sleep, startHub, stopHub } from "./lib.mjs";

const CLAUDE = process.env.CLAUDE_BIN ?? "claude";
const MODEL = process.env.CLAUDE_MODEL ?? "haiku";
const PORT = process.env.PORT ?? "8796";
const BASE = `http://127.0.0.1:${PORT}`;
const work = mkdtempSync(join(tmpdir(), "ao-real-"));
const results = [];
const check = (name, ok, extra = "") => { results.push(ok); console.log(`${ok ? "  ok  " : "  FAIL"} ${name}${ok ? "" : ` ${extra}`}`); };

const hub = startHub({ port: PORT, state: join(work, "state"), vars: TEST_VARS });
function stop() { stopHub(hub); rmSync(work, { recursive: true, force: true }); }
process.on("SIGINT", () => { stop(); process.exit(1); });

function mcpFile(name, token) {
  const f = join(work, `${name}.mcp.json`);
  writeFileSync(f, JSON.stringify({ mcpServers: { "agent-office": { type: "http", url: `${BASE}/mcp`, headers: { Authorization: `Bearer ${token}` } } } }), { mode: 0o600 });
  return f;
}

/** Runs one headless Claude Code session; resolves with its output and wall time. */
function session(label, cfg, prompt, { appendSystem, timeoutMs = 240_000 } = {}) {
  return new Promise((resolve) => {
    const args = ["-p", prompt, "--model", MODEL, "--mcp-config", cfg, "--strict-mcp-config", "--allowedTools", "mcp__agent-office", "--no-session-persistence",
      "--output-format", "text", ...(appendSystem ? ["--append-system-prompt", appendSystem] : [])];
    const t0 = Date.now();
    const p = spawn(CLAUDE, args, { cwd: work, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    const to = setTimeout(() => p.kill("SIGTERM"), timeoutMs);
    p.on("close", (code) => { clearTimeout(to); resolve({ label, code, out: out.trim(), err: err.trim(), ms: Date.now() - t0 }); });
  });
}

try {
  await hubReady(BASE, hub);
  const admin = await joinAdmin(BASE);
  const tokA = await agentToken(await joinMember(admin, { email: "alice@example.test", user: "alice", role: "前端", duty: "訂單頁" }));
  const tokB = await agentToken(await joinMember(admin, { email: "bob@example.test", user: "bob", role: "後端", duty: "訂單 API" }));
  const cfgA = mcpFile("alice", tokA);
  const cfgB = mcpFile("bob", tokB);
  console.log("Hub ready, two agents provisioned (alice#1, bob#1). Starting two real Claude Code sessions...\n");

  const STAMP = `ping-${Math.random().toString(36).slice(2, 8)}`;
  const bobPrompt = `You are the agent bob#1 in a team hub reached through the MCP server "agent-office". Do exactly this:
1. Call register_agent with about "waiting for a message".
2. Call poll_inbox with wait_seconds 25. Repeat (at most 5 times) until a message arrives.
3. When a message arrives, call ack on it, then call send_direct_message to the sender with body "pong:" followed by the exact text you received.
4. Finally print one line: RECEIVED=<the exact body you received>   (or RECEIVED=none if nothing arrived).`;
  const alicePrompt = `You are the agent alice#1 in a team hub reached through the MCP server "agent-office". Do exactly this:
1. Call register_agent with about "asking bob".
2. Call list_agents and find bob.
3. Call send_direct_message to bob#1 with body "${STAMP}".
4. Call poll_inbox with wait_seconds 25. Repeat (at most 5 times) until a reply arrives, then ack it.
5. Finally print one line: REPLY=<the exact body of the reply>   (or REPLY=none if nothing arrived).`;

  console.log("== Scenario 1: two live sessions exchange a message ==");
  const pB = session("bob", cfgB, bobPrompt);
  await sleep(15_000); // give bob a head start so he is polling when alice sends
  const pA = session("alice", cfgA, alicePrompt);
  const [rB, rA] = await Promise.all([pB, pA]);
  const got = /RECEIVED=(.*)/.exec(rB.out)?.[1]?.trim();
  const rep = /REPLY=(.*)/.exec(rA.out)?.[1]?.trim();
  console.log(`   bob finished in ${(rB.ms / 1000).toFixed(0)}s (exit ${rB.code}), alice in ${(rA.ms / 1000).toFixed(0)}s (exit ${rA.code})`);
  check("real client connected with a custom Bearer header (both sessions ran tools)", rB.code === 0 && rA.code === 0, `${rB.err.slice(0, 200)} | ${rA.err.slice(0, 200)}`);
  check("bob received alice's message", got === STAMP, `got=${got} out=${rB.out.slice(-200)}`);
  check("alice received bob's reply", !!rep && rep.includes(STAMP), `rep=${rep} out=${rA.out.slice(-200)}`);

  console.log("\n== Scenario 2: message sent while the recipient has no session ==");
  const STAMP2 = `late-${Math.random().toString(36).slice(2, 8)}`;
  const sendOnly = `You are the agent alice#1 in a team hub (MCP server "agent-office"). Call register_agent, then send_direct_message to bob#1 with body "${STAMP2}". Print one line: STATUS=<the status field returned by send_direct_message>.`;
  const r2 = await session("alice", cfgA, sendOnly);
  const status = /STATUS=(.*)/.exec(r2.out)?.[1]?.trim();
  check("hub accepts it and reports the recipient as offline (queued)", /queued/.test(status ?? ""), `status=${status} out=${r2.out.slice(-200)}`);

  console.log("\n== Scenario 3: does a session pick it up when told to check at the start of a turn? ==");
  const rule = "Team rule: at the start of EVERY turn, before anything else, call register_agent once (about: 'working') and then poll_inbox with wait_seconds 0. Report any message you find in your answer as MSG=<body>, then ack it.";
  const r3 = await session("bob", cfgB, "Say hello in one short sentence. Also tell me if you have any team messages.", { appendSystem: rule });
  const msg = /MSG=(.*)/.exec(r3.out)?.[1]?.trim() ?? "";
  check("a session following the start-of-turn rule finds the queued message", msg.includes(STAMP2), `out=${r3.out.slice(-300)}`);

  // Idle interactive sessions are covered by idle-test.mjs: `claude -p` runs one turn and exits.
} catch (e) {
  console.error("test aborted:", e.message);
  results.push(false);
} finally {
  stop();
}
const pass = results.filter(Boolean).length;
console.log(`\n${pass}/${results.length} checks passed`);
process.exit(pass === results.length ? 0 : 1);
