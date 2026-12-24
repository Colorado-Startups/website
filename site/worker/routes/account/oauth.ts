// POST /api/account/oauth/unlink: disconnects a linked OAuth identity from the
// authenticated member's account, blocking removal if it would lock the member
// out (no password, no verified email magic-link fallback, and no other OAuth link).

import * as z from "zod";

import { checkSameOriginCsrf, readJsonCapped, readSessionMember } from "../../lib/auth";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";

const ROUTE_PATH = "/api/account/oauth/unlink";

const UnlinkSchema = z.object({
  identity_id: z.string().min(1).max(128),
});

export async function handleUnlink(request: Request, env: Env): Promise<Response> {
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
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = UnlinkSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const target = await env.DB.prepare(
    "SELECT id FROM member_oauth_identities WHERE id = ? AND member_id = ?",
  )
    .bind(parsed.data.identity_id, member.id)
    .first<{ id: string }>();
  if (!target) {
    return json({ error: "not_found" }, 404);
  }

  // Atomic lockout guard inside DELETE WHERE so concurrent unlink requests
  // cannot remove the last remaining sign-in method (TOCTOU safe).
  const del = await env.DB.prepare(
    `DELETE FROM member_oauth_identities
     WHERE id = ? AND member_id = ?
       AND (
         EXISTS (
           SELECT 1 FROM community_members
           WHERE id = ? AND (password_hash IS NOT NULL OR email_verified_at IS NOT NULL)
         )
         OR (
           SELECT COUNT(*) FROM member_oauth_identities
           WHERE member_id = ? AND id != ?
         ) > 0
       )`,
  )
    .bind(target.id, member.id, member.id, member.id, target.id)
    .run();

  if ((del.meta.changes ?? 0) === 0) {
    return json({ error: "last_login_method" }, 409);
  }

  return json({ ok: true, unlinked: target.id }, 200);
}
