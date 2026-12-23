// POST /api/account/delete: deletes the authenticated member's account.
// Records or preserves the SHA-256 hash in email_suppressions when opted out
// or requested, deletes the community_members row (cascading sessions, auth
// tokens, preferences, sources, and quests), and clears dual auth cookies.

import * as z from "zod";

import {
  buildClearSessionCookieHeaders,
  checkSameOriginCsrf,
  jsonWithCookies,
  readJsonCapped,
  readSessionMember,
  recordEmailSuppression,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/account/delete";

const DeleteSchema = z
  .object({
    suppress_email: z.boolean().optional(),
  })
  .optional();

export async function handle(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const body = await readJsonCapped(request);
  const parsed = body.ok ? DeleteSchema.safeParse(body.data) : null;
  const suppressRequested = parsed?.success === true && parsed.data?.suppress_email === true;

  const prefs = await env.DB.prepare(
    "SELECT newsletter_opt_in FROM member_preferences WHERE member_id = ?",
  )
    .bind(member.id)
    .first<{ newsletter_opt_in: number }>();
  const wasOptedOut = prefs !== null && prefs.newsletter_opt_in === 0;

  if (suppressRequested || wasOptedOut) {
    await recordEmailSuppression(env.DB, member.email, "account_deleted");
  }

  await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(member.id).run();

  return jsonWithCookies({ ok: true, deleted: true }, 200, buildClearSessionCookieHeaders());
}
