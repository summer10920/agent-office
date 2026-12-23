import type { Env } from "./types";

// Helpers shared by the Worker's route handlers.

/** The one Durable Object that holds the whole office. */
export const officeOf = (env: Env) => env.OFFICE.get(env.OFFICE.idFromName("office"));

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

/** Browsers cannot add a custom header cross-site without a CORS preflight, which we never grant. */
export function csrfOk(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  return request.headers.get("x-ao-csrf") === "1" && (!origin || origin === url.origin);
}
