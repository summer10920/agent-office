// One command to watch a simulated team: builds the web app, starts a throwaway local hub
// (fresh state, presence times shrunk 10x), runs fake agents against it and opens the browser.
// Usage: pnpm demo:all   (PORT=8791 pnpm demo:all to pick another port; Ctrl+C stops everything)
import { spawn, spawnSync, execFile } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PORT = process.env.PORT ?? "8787";
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!existsSync(new URL("../apps/hub/.dev.vars", import.meta.url))) spawnSync("node", ["scripts/gen-dev-vars.mjs"], { stdio: "inherit" });
console.log("Building the web app...");
if (spawnSync("pnpm", ["build"], { stdio: "inherit" }).status !== 0) process.exit(1);

const state = mkdtempSync(join(tmpdir(), "ao-demo-"));
const hub = spawn("pnpm", ["exec", "wrangler", "dev", "--config", "apps/hub/wrangler.jsonc", "--port", PORT, "--ip", "127.0.0.1", "--persist-to", state, "--var", "PRESENCE_SCALE:0.1"], { stdio: "ignore", detached: true, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
let demo;

function stop() {
  for (const p of [demo, hub]) if (p?.pid) { try { process.kill(p === hub ? -p.pid : p.pid, "SIGTERM"); } catch {} }
  try { rmSync(state, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

let up = false;
for (let i = 0; i < 120 && !up; i++) {
  try { up = (await fetch(`${BASE}/health`)).ok; } catch {}
  if (!up) await sleep(500);
}
if (!up) { console.error("The hub did not start in 60s."); stop(); }

demo = spawn("node", ["scripts/demo.mjs"], { stdio: "inherit", env: { ...process.env, BASE } });
await sleep(2500);
const url = `${BASE}/auth/dev?email=admin@example.test`;
const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
execFile(opener, [url], (err) => { if (err) console.log(`Open this in your browser: ${url}`); });
console.log(`\n辦公室已開在 ${BASE}（站長 admin@example.test，開發登入）。Ctrl+C 結束並清掉暫存資料。`);
await new Promise(() => {});
