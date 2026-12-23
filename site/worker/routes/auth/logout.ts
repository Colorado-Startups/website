// POST /api/auth/logout: revokes the current session in D1 and clears both
// cs_session and cs_logged_in cookies.

import {
  buildClearSessionCookieHeaders,
  checkSameOriginCsrf,
  jsonWithCookies,
  readCookie,
  revokeMemberSession,
  SESSION_COOKIE_NAME,
  sha256Hex,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/auth/logout";

export async function handle(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const rawToken = readCookie(request, SESSION_COOKIE_NAME);
  if (rawToken && rawToken.length >= 16 && rawToken.length <= 256) {
    const tokenHash = await sha256Hex(rawToken);
    await revokeMemberSession(env.DB, tokenHash);
  }

  return jsonWithCookies({ ok: true }, 200, buildClearSessionCookieHeaders());
}
