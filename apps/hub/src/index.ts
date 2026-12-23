import { handleApi } from "./api";
import { handleAuth } from "./auth";
import { handleMcp } from "./mcp";
import type { Env } from "./types";

export { Office } from "./office";

const jsonResponse = (data: unknown, status: number) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function bearer(request: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  return m ? m[1]! : null;
}

/** Headers every Worker-made response gets (the static pages get theirs from apps/web/public/_headers). */
function hardened(res: Response): Response {
  if (res.webSocket) return res; // a 101 upgrade cannot be rebuilt
  const out = new Response(res.body, res);
  out.headers.set("x-content-type-options", "nosniff");
  out.headers.set("referrer-policy", "no-referrer");
  out.headers.set("x-frame-options", "DENY");
  return out;
}

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const office = env.OFFICE.get(env.OFFICE.idFromName("office"));

  if (path === "/health") return Response.json({ ok: true });

  if (path.startsWith("/auth/")) {
    return (await handleAuth(request, env, url)) ?? new Response("Not found", { status: 404 });
  }

  if (path === "/mcp") {
    const token = bearer(request);
    if (!token) return jsonResponse({ error: "unauthorized" }, 401);
    const auth = await office.authenticateToken(token);
    if (!auth.ok) {
      const error = auth.reason === "unknown" ? "unauthorized" : `token_${auth.reason}`;
      return jsonResponse({ error, message: "This token is not valid (destroyed, expired or never issued). Create a new one on the web page." }, 401);
    }
    return handleMcp(request, env, auth.agentId);
  }

  if (path.startsWith("/api/")) {
    let bearerAgent: string | null = null;
    const token = bearer(request);
    if (token) {
      const auth = await office.authenticateToken(token);
      if (auth.ok) bearerAgent = auth.agentId;
    }
    return handleApi(request, env, url, bearerAgent);
  }

  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return hardened(await route(request, env));
  },
} satisfies ExportedHandler<Env>;
