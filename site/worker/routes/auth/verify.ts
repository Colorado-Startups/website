// POST /api/auth/verify: redeems a single-use verify_email or magic_login
// token, marks email_verified_at, updates last_login_at, and issues dual
// session cookies (cs_session HttpOnly + cs_logged_in hint).

import * as z from "zod";

import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  consumeAuthToken,
  createMemberSession,
  jsonWithCookies,
  readJsonCapped,
  toSafeMember,
  type MemberRow,
} from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/auth/verify";

const VerifySchema = z.object({
  token: z.string().min(16).max(256),
  purpose: z.enum(["verify_email", "magic_login"]).optional(),
});

export async function handle(request: Request, env: Env): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = VerifySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const now = new Date();
  const nowIso = now.toISOString();
  const purposes = parsed.data.purpose
    ? [parsed.data.purpose]
    : (["verify_email", "magic_login"] as const);

  let consumed: { memberId: string } | null = null;
  let matchedPurpose: "verify_email" | "magic_login" | null = null;
  for (const purpose of purposes) {
    consumed = await consumeAuthToken(env.DB, parsed.data.token, purpose, now);
    if (consumed) {
      matchedPurpose = purpose;
      break;
    }
  }

  if (!consumed || !matchedPurpose) {
    return json({ error: "invalid_token" }, 400);
  }

  await env.DB.prepare(
    `UPDATE community_members
     SET email_verified_at = COALESCE(email_verified_at, ?),
         last_login_at = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(nowIso, nowIso, nowIso, consumed.memberId)
    .run();

  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(consumed.memberId)
    .first<MemberRow>();
  if (!member) {
    return json({ error: "invalid_token" }, 400);
  }

  const session = await createMemberSession(env.DB, member.id, now);
  return jsonWithCookies(
    { ok: true, purpose: matchedPurpose, member: toSafeMember(member) },
    200,
    buildSessionCookieHeaders(session.token),
  );
}
