import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Built into apps/web/dist, which the Worker serves as static assets (apps/hub/wrangler.jsonc).
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, sourcemap: true },
});
