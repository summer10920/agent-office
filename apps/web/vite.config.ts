import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

// Built into dist/apps/web, which the Worker serves as static assets (apps/hub/wrangler.jsonc).
export default defineConfig({
  plugins: [react()],
  // libs/shared is a plain source folder (tsconfig paths), not an installed package.
  resolve: { alias: { "@agent-office/shared": fileURLToPath(new URL("../../libs/shared/src/index.ts", import.meta.url)) } },
  build: { outDir: "../../dist/apps/web", emptyOutDir: true, sourcemap: true },
});
