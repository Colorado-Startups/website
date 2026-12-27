// POST /api/auth/reset:
//   - Request mode (email only): issues a single-use password_reset token if
//     the account exists and sends it via Resend. Always responds 202.
//   - Confirm mode (token + password): validates the token atomically, hashes
//     the new password with PBKDF2-SHA256 (100k) + PASSWORD_PEPPER, revokes
//     every existing session for that member, and clears cookies.

import * as z from "zod";

import {
  buildClearSessionCookieHeaders,
  checkSameOriginCsrf,
  consumeAuthToken,
  createAuthToken,
  hashPassword,
  isValidEmail,
  jsonWithCookies,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  readJsonCapped,
  revokeAllMemberSessions,
} from "../../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import {
  buildPasswordResetEmail,
  sendResendEmail,
  syncVerifiedNewsletterIfPending,
} from "../../lib/resend";

const ROUTE_PATH = "/api/auth/reset";

const RequestResetSchema = z.object({
  email: z.string().min(1).max(FIELD_LIMITS.email),
  token: z.undefined().optional(),
  password: z.undefined().optional(),
});

const ConfirmResetSchema = z.object({
  token: z.string().min(16).max(256),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
});

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const raw = body.data;
  const isConfirm =
    typeof raw === "object" &&
    raw !== null &&
    ("token" in raw || "password" in raw) &&
    (raw as Record<string, unknown>).token !== undefined;

  if (isConfirm) {
    if (!env.PASSWORD_PEPPER) {
      return json({ error: "unavailable" }, 503);
    }
    const parsed = ConfirmResetSchema.safeParse(raw);
    if (!parsed.success) return json({ error: "invalid" }, 400);

    const now = new Date();
    const nowIso = now.toISOString();
    const consumed = await consumeAuthToken(env.DB, parsed.data.token, "password_reset", now);
    if (!consumed) {
      return json({ error: "invalid_token" }, 400);
    }

    const passwordHash = await hashPassword(parsed.data.password, env.PASSWORD_PEPPER);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE community_members
         SET password_hash = ?,
             email_verified_at = COALESCE(email_verified_at, ?),
             updated_at = ?
         WHERE id = ?`,
      ).bind(passwordHash, nowIso, nowIso, consumed.memberId),
      env.DB.prepare("DELETE FROM member_auth_tokens WHERE member_id = ? AND consumed_at IS NULL").bind(
        consumed.memberId,
      ),
    ]);

    try {
      await syncVerifiedNewsletterIfPending(env.DB, env, consumed.memberId, now);
    } catch (err) {
      console.error("auth reset resend sync failed:", errText(err));
    }

    const revoked = await revokeAllMemberSessions(env.DB, consumed.memberId);
    return jsonWithCookies(
      { ok: true, reset: true, sessions_revoked: revoked },
      200,
      buildClearSessionCookieHeaders(),
    );
  }

  const parsed = RequestResetSchema.safeParse(raw);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const email = normalizeEmail(parsed.data.email);
  if (!isValidEmail(email)) return json({ error: "invalid" }, 400);

  const member = await env.DB.prepare(
    "SELECT id, display_name FROM community_members WHERE email = ?",
  )
    .bind(email)
    .first<{ id: string; display_name: string | null }>();

  if (member && env.RESEND_API_KEY) {
    try {
      const token = await createAuthToken(env.DB, member.id, "password_reset");
      const resetUrl = `${SITE_ORIGIN}/account/?reset=${encodeURIComponent(token.token)}`;
      const msg = buildPasswordResetEmail(resetUrl, member.display_name ?? undefined);
      ctx.waitUntil(
        sendResendEmail(env.RESEND_API_KEY, {
          from: env.RESEND_FROM,
          to: email,
          ...msg,
        }),
      );
    } catch (err) {
      console.error("auth password reset setup failed:", errText(err));
    }
  }

  return json(
    { ok: true, message: "If an account exists, a password reset link has been sent." },
    202,
  );
}
