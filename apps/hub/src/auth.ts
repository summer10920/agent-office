import type { Env } from "./types";

// Browser login: Google OIDC (or a dev-only shortcut) -> signed session cookie.
// MCP clients never use this; they use per-agent Bearer tokens.

const SESSION_COOKIE = "ao_session";
const STATE_COOKIE = "ao_oauth_state";
const SESSION_TTL_S = 7 * 24 * 3600;

const enc = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s: string): Uint8Array {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmacKey(secret: string, usage: ("sign" | "verify")[]): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);
}

export async function signSession(env: Env, uid: string): Promise<string> {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 16) throw new Error("SESSION_SECRET must be set (16+ chars)");
  const payload = b64url(enc.encode(JSON.stringify({ uid, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S })));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env.SESSION_SECRET, ["sign"]), enc.encode(payload));
  return `${payload}.${b64url(new Uint8Array(sig))}`;
}

export function getCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export async function readSessionUserId(request: Request, env: Env): Promise<string | null> {
  const raw = getCookie(request, SESSION_COOKIE);
  if (!raw || !env.SESSION_SECRET) return null;
  const [payload, sig] = raw.split(".");
  if (!payload || !sig) return null;
  const ok = await crypto.subtle.verify("HMAC", await hmacKey(env.SESSION_SECRET, ["verify"]), unb64url(sig), enc.encode(payload));
  if (!ok) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(unb64url(payload))) as { uid?: string; exp?: number };
    if (!data.uid || !data.exp || data.exp < Date.now() / 1000) return null;
    return data.uid;
  } catch {
    return null;
  }
}

function cookie(name: string, value: string, url: URL, maxAge: number): string {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function redirect(location: string, cookies: string[] = []): Response {
  const h = new Headers({ location });
  for (const c of cookies) h.append("set-cookie", c);
  return new Response(null, { status: 302, headers: h });
}

async function finishLogin(env: Env, url: URL, sub: string, email: string, extraCookies: string[] = []): Promise<Response> {
  const office = env.OFFICE.get(env.OFFICE.idFromName("office"));
  const r = await office.login(sub, email);
  if (r.status !== "ok") return redirect(`/?login=${r.status}`, extraCookies);
  const session = await signSession(env, r.userId);
  return redirect("/", [...extraCookies, cookie(SESSION_COOKIE, session, url, SESSION_TTL_S)]);
}

function decodeJwtPayload(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("malformed id_token");
  return JSON.parse(new TextDecoder().decode(unb64url(part))) as Record<string, unknown>;
}

/** Handles /auth/*. Returns null when the path is not an auth route. */
export async function handleAuth(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;

  if (path === "/auth/logout" && request.method === "POST") {
    const origin = request.headers.get("origin");
    if (request.headers.get("x-ao-csrf") !== "1" || (origin && origin !== url.origin)) return new Response("csrf", { status: 403 });
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json", "set-cookie": cookie(SESSION_COOKIE, "", url, 0) },
    });
  }

  if (path === "/auth/dev" && request.method === "GET") {
    // Dev login skips Google entirely, so it only ever works on a loopback host, even if DEV_LOGIN leaks into production.
    const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    if (env.DEV_LOGIN !== "1" || !loopback) return new Response("Not found", { status: 404 });
    const email = (url.searchParams.get("email") ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+$/.test(email)) return new Response("email required", { status: 400 });
    return finishLogin(env, url, `dev:${email}`, email);
  }

  if (path === "/auth/google/start" && request.method === "GET") {
    if (!env.GOOGLE_CLIENT_ID) return new Response("Google login is not configured", { status: 501 });
    const state = b64url(crypto.getRandomValues(new Uint8Array(18)));
    const authUrl = new URL(env.GOOGLE_AUTH_URL ?? "https://accounts.google.com/o/oauth2/v2/auth");
    authUrl.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: `${url.origin}/auth/google/callback`,
      response_type: "code",
      scope: "openid email",
      state,
      prompt: "select_account",
    }).toString();
    return redirect(authUrl.toString(), [cookie(STATE_COOKIE, state, url, 600)]);
  }

  if (path === "/auth/google/callback" && request.method === "GET") {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return new Response("Google login is not configured", { status: 501 });
    const clearState = cookie(STATE_COOKIE, "", url, 0);
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!state || !code || state !== getCookie(request, STATE_COOKIE)) return redirect("/?login=bad_state", [clearState]);

    const tokenRes = await fetch(env.GOOGLE_TOKEN_URL ?? "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${url.origin}/auth/google/callback`,
        grant_type: "authorization_code",
      }),
    });
    if (!tokenRes.ok) return redirect("/?login=google_error", [clearState]);
    // The id_token comes straight from Google's token endpoint over TLS, so it is not re-verified here.
    const idToken = ((await tokenRes.json()) as { id_token?: string }).id_token;
    if (!idToken) return redirect("/?login=google_error", [clearState]);
    const claims = decodeJwtPayload(idToken);
    const issOk = claims["iss"] === "https://accounts.google.com" || claims["iss"] === "accounts.google.com" || !!env.GOOGLE_TOKEN_URL;
    const verified = claims["email_verified"] === true || claims["email_verified"] === "true";
    if (!issOk || claims["aud"] !== env.GOOGLE_CLIENT_ID || !verified || typeof claims["email"] !== "string" || typeof claims["sub"] !== "string") {
      return redirect("/?login=google_error", [clearState]);
    }
    return finishLogin(env, url, `google:${claims["sub"]}`, claims["email"] as string, [clearState]);
  }

  return null;
}
