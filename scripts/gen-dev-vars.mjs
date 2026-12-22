// Creates .dev.vars for local development (git-ignored). Never prints secrets.
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const target = new URL("../apps/hub/.dev.vars", import.meta.url);
if (existsSync(target)) {
  console.log(".dev.vars already exists, leaving it untouched.");
  process.exit(0);
}

const lines = [
  "# Local development only. See .dev.vars.example for every available setting.",
  `SESSION_SECRET=${randomBytes(32).toString("hex")}`,
  "DEV_LOGIN=1",
  "ADMIN_EMAILS=admin@example.test",
  "",
];
writeFileSync(target, lines.join("\n"), { mode: 0o600 });
console.log("Wrote .dev.vars (dev login enabled; admin = admin@example.test).");
