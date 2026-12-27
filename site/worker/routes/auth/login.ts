// POST /api/auth/login: supports password sign-in and passwordless magic-link
// sign-in/claim (when mode === "magic" or password is omitted). Magic-link
// requests always answer 202 with a generic message so emails are never
// enumerated. Never logs emails, passwords, tokens, or links.

import * as z from "zod";

import {
  buildAccountUrl,
  sanitizeAccountDestination,
} from "../../../src/components/account/account-tabs";
import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";
import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  createAuthToken,
  generateToken,
  isValidEmail,
  jsonWithCookies,
  MAX_PASSWORD_LENGTH,
  normalizeEmail,
  readJsonCapped,
  SESSION_TTL_SECONDS,
  sha256Hex,
  toSafeMember,
  verifyPassword,
  type MemberRow,
} from "../../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { createMfaPendingCookie, hasConfirmedTotp } from "../../lib/mfa";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { buildMagicLoginEmail, sendResendEmail } from "../../lib/resend";

const ROUTE_PATH = "/api/auth/login";
// Fixed valid-format 100k PBKDF2-SHA256 hash used solely to equalize timing
// when the account does not exist or has no password set.
const DUMMY_PASSWORD_HASH =
  "v1$pbkdf2-sha256$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

const LoginSchema = z.object({
  email: z.string().min(1).max(FIELD_LIMITS.email),
  password: z.string().max(MAX_PASSWORD_LENGTH).optional(),
  mode: z.enum(["password", "magic"]).optional(),
  tab: z.string().max(32).optional(),
  claim: z.string().max(40).optional(),
  target: z.string().max(80).optional(),
  entity_kind: z.string().max(24).optional(),
  next: z.string().max(2048).optional(),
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

  const parsed = LoginSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const email = normalizeEmail(parsed.data.email);
  if (!isValidEmail(email)) return json({ error: "invalid" }, 400);

  if (parsed.data.mode === "password" && !parsed.data.password) {
    return json({ error: "invalid" }, 400);
  }

  const useMagic = parsed.data.mode === "magic" || (parsed.data.mode === undefined && parsed.data.password === undefined);
  if (useMagic) {
    const member = await env.DB.prepare(
      "SELECT id, display_name FROM community_members WHERE email = ?",
    )
      .bind(email)
      .first<{ id: string; display_name: string | null }>();

    if (member && env.RESEND_API_KEY) {
      try {
        const token = await createAuthToken(env.DB, member.id, "magic_login");
        const safeNext = sanitizeReturnPath(parsed.data.next);
        const loginUrl = buildAccountUrl(
          sanitizeAccountDestination(parsed.data),
          { magic: token.token, ...(safeNext ? { next: safeNext } : {}) },
          SITE_ORIGIN,
        );
        const msg = buildMagicLoginEmail(loginUrl, member.display_name ?? undefined);
        ctx.waitUntil(
          sendResendEmail(env.RESEND_API_KEY, {
            from: env.RESEND_FROM,
            to: email,
            ...msg,
          }),
        );
      } catch (err) {
        console.error("auth magic login setup failed:", errText(err));
      }
    }

    return json(
      { ok: true, mode: "magic", message: "If an account exists, a sign-in link has been sent." },
      202,
    );
  }

  if (!env.PASSWORD_PEPPER) {
    return json({ error: "unavailable" }, 503);
  }

  const password = parsed.data.password;
  if (!password) return json({ error: "invalid" }, 400);

  const member = await env.DB.prepare("SELECT * FROM community_members WHERE email = ?")
    .bind(email)
    .first<MemberRow>();
  if (!member || !member.password_hash) {
    await verifyPassword(password, DUMMY_PASSWORD_HASH, env.PASSWORD_PEPPER);
    return json({ error: "invalid_credentials" }, 401);
  }

  const valid = await verifyPassword(password, member.password_hash, env.PASSWORD_PEPPER);
  if (!valid) {
    return json({ error: "invalid_credentials" }, 401);
  }

  const now = new Date();
  if (await hasConfirmedTotp(env.DB, member.id)) {
    const pendingCookie = await createMfaPendingCookie(env, member.id, member.password_hash, now);
    if (!pendingCookie) {
      return json({ error: "unavailable" }, 503);
    }
    return jsonWithCookies(
      { ok: true, mode: "mfa_required", mfa_required: true, methods: ["totp", "recovery_code"] },
      200,
      [pendingCookie],
    );
  }

  const nowIso = now.toISOString();
  const token = generateToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();

  // Guard session issuance on both the exact password_hash verified above and
  // the absence of a confirmed TOTP factor so a concurrent password reset or
  // TOTP confirmation cannot mint a session bypassing MFA (TOCTOU safe).
  const sessionInsert = await env.DB.prepare(
    `INSERT INTO member_sessions (token_hash, member_id, created_at, expires_at, last_seen_at)
     SELECT ?, id, ?, ?, ? FROM community_members
     WHERE id = ? AND password_hash = ?
       AND NOT EXISTS (
         SELECT 1 FROM member_totp_factors
         WHERE member_id = community_members.id AND verified_at IS NOT NULL
       )`,
  )
    .bind(tokenHash, nowIso, expiresAt, nowIso, member.id, member.password_hash)
    .run();
  if ((sessionInsert.meta.changes ?? 0) === 0) {
    const stillMatches = await env.DB.prepare(
      "SELECT 1 AS hit FROM community_members WHERE id = ? AND password_hash = ?",
    )
      .bind(member.id, member.password_hash)
      .first<{ hit: number }>();
    if (stillMatches && (await hasConfirmedTotp(env.DB, member.id))) {
      const pendingCookie = await createMfaPendingCookie(env, member.id, member.password_hash, now);
      if (!pendingCookie) {
        return json({ error: "unavailable" }, 503);
      }
      return jsonWithCookies(
        { ok: true, mode: "mfa_required", mfa_required: true, methods: ["totp", "recovery_code"] },
        200,
        [pendingCookie],
      );
    }
    return json({ error: "invalid_credentials" }, 401);
  }

  await env.DB.prepare("UPDATE community_members SET last_login_at = ?, updated_at = ? WHERE id = ?")
    .bind(nowIso, nowIso, member.id)
    .run();

  return jsonWithCookies(
    { ok: true, mode: "password", member: toSafeMember({ ...member, last_login_at: nowIso }) },
    200,
    buildSessionCookieHeaders(token),
  );
}
