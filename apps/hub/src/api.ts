import { readSessionUserId } from "./auth";
import { csrfOk, json, officeOf } from "./http";
import type { Res } from "./office";
import type { Env } from "./types";
import { text } from "./util";

// JSON API used by the web pages (session cookie). Mutations need the x-ao-csrf header.

const err = (status: number, error: string, message = error) => json({ error, message }, status);

function statusFor(error: string): number {
  if (error === "forbidden") return 403;
  if (error.startsWith("unknown") || error === "not_found") return 404;
  if (error === "rate_limited") return 429;
  if (error.startsWith("github_")) return 502;
  if (error === "not_owner") return 403;
  if (error === "user_name_taken" || error === "number_taken" || error === "skill_id_reserved") return 409;
  return 400;
}

function fromRes<T>(res: Res<T>, okStatus = 200): Response {
  return res.ok ? json(res.data, okStatus) : err(statusFor(res.error), res.error, res.message);
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const v = (await request.json()) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Handles /api/*. `bearerAgent` is set when the request carried a valid agent token. */
export async function handleApi(request: Request, env: Env, url: URL, bearerAgent: string | null): Promise<Response> {
  const office = officeOf(env);
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/config" && method === "GET") {
    return json({ dev_login: env.DEV_LOGIN === "1", google: !!env.GOOGLE_CLIENT_ID });
  }

  if (method !== "GET" && method !== "HEAD" && !csrfOk(request, url)) return err(403, "csrf", "missing or invalid CSRF header");

  const uid = await readSessionUserId(request, env);
  const user = uid ? await office.sessionUser(uid) : null;

  if (path === "/api/state" && method === "GET") {
    if (!user && !bearerAgent) return err(401, "unauthorized");
    return json(await office.snapshot());
  }

  if (path === "/api/inbox" && method === "GET" && bearerAgent) return json(await office.inboxStatus(bearerAgent));

  if (!user) return err(401, "unauthorized", "please sign in");

  if (path === "/api/state/ws" && method === "GET") {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") return err(426, "upgrade_required", "expected a WebSocket upgrade");
    // WebSockets are not covered by CORS, so another site could otherwise open one with the user's cookie.
    if (request.headers.get("origin") !== url.origin) return err(403, "forbidden", "cross-origin WebSocket");
    return office.fetch(`https://office/watch?user=${encodeURIComponent(user.id)}`, { headers: { upgrade: "websocket" } });
  }

  if (path === "/api/me" && method === "GET") {
    const me = await office.me(user.id);
    return me ? json({ ...me, needs_onboarding: !me.user.user_name }) : err(401, "unauthorized");
  }
  if (path === "/api/me/onboard" && method === "POST") {
    const b = await body(request);
    return fromRes(await office.onboard(user.id, text(b["user_name"]), text(b["role"]), text(b["duty"])));
  }
  if (path === "/api/me/profile" && method === "POST") {
    const b = await body(request);
    return fromRes(await office.updateProfile(user.id, text(b["role"]), text(b["duty"])));
  }

  // POST although it only reads: it is audited, and the CSRF check then covers it.
  if (path === "/api/export" && method === "POST") return fromRes(await office.exportData(user.id));

  if (path === "/api/agents" && method === "POST") {
    const b = await body(request);
    const n = typeof b["n"] === "number" ? (b["n"] as number) : undefined;
    return fromRes(await office.createAgent(user.id, n), 201);
  }
  const agentRoute = /^\/api\/agents\/([^/]+)(\/rotate)?$/.exec(path);
  if (agentRoute) {
    const id = decodeURIComponent(agentRoute[1]!);
    if (agentRoute[2] && method === "POST") return fromRes(await office.rotateAgent(user.id, id));
    if (!agentRoute[2] && method === "DELETE") return fromRes(await office.destroyAgent(user.id, id));
  }

  if (path === "/api/skills" && method === "GET") return json({ skills: await office.listSkills(user.id, url.searchParams.get("query") ?? "") });
  const skillRoute = /^\/api\/skills\/([^/]+)$/.exec(path);
  if (skillRoute) {
    const id = decodeURIComponent(skillRoute[1]!);
    if (method === "GET") return fromRes(await office.getSkill(id, url.searchParams.get("sha") ?? undefined));
    if (method === "DELETE") return fromRes(await office.deleteSkillWeb(user.id, id));
    if (method === "PATCH") return fromRes(await office.setSkillCategories(user.id, id, (await body(request))["categories"]));
  }

  if (path.startsWith("/api/admin/")) {
    if (!user.is_admin) return err(403, "forbidden", "admin only");
    if (path === "/api/admin/overview" && method === "GET") return fromRes(await office.adminOverview(user.id));
    // POST for the same reason as /api/export.
    if (path === "/api/admin/export" && method === "POST") return fromRes(await office.adminExport(user.id));
    if (path === "/api/admin/allowlist" && method === "POST") return fromRes(await office.adminAllowAdd(user.id, text((await body(request))["email"])), 201);
    if (path === "/api/admin/allowlist" && method === "DELETE") return fromRes(await office.adminAllowRemove(user.id, url.searchParams.get("email") ?? ""));
    const m = /^\/api\/admin\/(agents|users|skills)\/([^/]+)\/(revoke|disable|review|release)$/.exec(path);
    if (m && method === "POST") {
      const id = decodeURIComponent(m[2]!);
      if (m[1] === "agents" && m[3] === "revoke") return fromRes(await office.adminRevokeAgent(user.id, id));
      if (m[1] === "users" && m[3] === "disable") return fromRes(await office.adminDisableUser(user.id, id));
      if (m[1] === "skills" && m[3] === "review") return fromRes(await office.adminReviewSkill(user.id, id));
      if (m[1] === "skills" && m[3] === "release") return fromRes(await office.adminReleaseSkillId(user.id, id));
    }
  }

  return err(404, "not_found", "no such API route");
}
