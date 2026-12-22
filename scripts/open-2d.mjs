// Opens the local office in your browser, signed in as the dev admin (needs DEV_LOGIN=1 in apps/hub/.dev.vars).
import { execFile } from "node:child_process";

const base = process.env.BASE ?? "http://localhost:8787";
const email = process.env.EMAIL ?? "admin@example.test";
const url = `${base}/auth/dev?email=${encodeURIComponent(email)}`;
const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
execFile(opener, [url], (err) => {
  if (err) console.log(`Open this in your browser: ${url}`);
});
console.log(`Opening ${base} as ${email}`);
