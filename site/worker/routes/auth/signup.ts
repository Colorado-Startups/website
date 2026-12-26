// POST /api/auth/signup: creates a community member account with a peppered
// PBKDF2-SHA256 (100,000 iterations) password hash, stores source and initial
// preferences, optionally syncs newsletter opt-in via the guarded Resend
// 950-contact check, sends a verification email best-effort, and sets dual
// session cookies (cs_session HttpOnly + cs_logged_in hint).

import * as z from "zod";

import {
  buildAccountUrl,
  sanitizeAccountDestination,
} from "../../../src/components/account/account-tabs";
import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";
import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  COMMUNITY_CONSENT_VERSION,
  createAuthToken,
  createMemberSession,
  hashPassword,
  isEmailSuppressed,
  isValidEmail,
  jsonWithCookies,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  readJsonCapped,
  toSafeMember,
  type MemberRow,
} from "../../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { buildVerifyEmail, sendResendEmail, syncResendContactGuarded } from "../../lib/resend";
import { singleLine } from "../../lib/validate";

const ROUTE_PATH = "/api/auth/signup";

const SignupSchema = z.object({
  email: z.string().min(1).max(FIELD_LIMITS.email),
  password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  display_name: z.string().max(FIELD_LIMITS.name).optional(),
  newsletter_opt_in: z.boolean().optional(),
  consent_terms: z.boolean().optional(),
  consent_privacy: z.boolean().optional(),
  tab: z.string().max(32).optional(),
  claim: z.string().max(40).optional(),
  target: z.string().max(80).optional(),
  entity_kind: z.string().max(24).optional(),
  next: z.string().max(512).optional(),
});

export async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }
  if (!env.PASSWORD_PEPPER) {
    return json({ error: "unavailable" }, 503);
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = SignupSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const email = normalizeEmail(parsed.data.email);
  if (!isValidEmail(email)) return json({ error: "invalid" }, 400);

  const displayName = parsed.data.display_name ? singleLine(parsed.data.display_name) || null : null;

  // Never overwrite an existing account or claim a passwordless imported row
  // without proving email ownership via magic link.
  const existing = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (existing) {
    return json({ error: "conflict" }, 409);
  }

  const suppressed = await isEmailSuppressed(env.DB, email);
  const marketingOptIn = parsed.data.newsletter_opt_in === true && !suppressed;
  const initialSyncStatus = suppressed ? "suppressed" : "pending";

  const passwordHash = await hashPassword(parsed.data.password, env.PASSWORD_PEPPER);
  const id = crypto.randomUUID();
  const now = new Date();
  const nowIso = now.toISOString();
  const consentTermsAt = parsed.data.consent_terms === true ? nowIso : null;
  const consentPrivacyAt = parsed.data.consent_privacy === true ? nowIso : null;
  const consentVersion = consentTermsAt || consentPrivacyAt ? COMMUNITY_CONSENT_VERSION : null;

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_members
           (id, email, password_hash, display_name, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(id, email, passwordHash, displayName, consentTermsAt, consentPrivacyAt, consentVersion, initialSyncStatus, nowIso, nowIso, nowIso),
      env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
         VALUES (?, ?, 0, 0, 'private', ?)`,
      ).bind(id, marketingOptIn ? 1 : 0, nowIso),
      env.DB.prepare(
        `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
         VALUES (?, 'web_signup', NULL, ?)`,
      ).bind(id, nowIso),
    ]);
  } catch (err) {
    const msg = errText(err);
    if (/UNIQUE constraint/i.test(msg)) {
      return json({ error: "conflict" }, 409);
    }
    console.error("auth signup failed:", msg);
    return json({ error: "unavailable" }, 503);
  }

  if (env.RESEND_API_KEY) {
    try {
      const verify = await createAuthToken(env.DB, id, "verify_email", undefined, now);
      const safeNext = sanitizeReturnPath(parsed.data.next);
      const verifyUrl = buildAccountUrl(
        sanitizeAccountDestination(parsed.data),
        { verify: verify.token, ...(safeNext ? { next: safeNext } : {}) },
        SITE_ORIGIN,
      );
      const msg = buildVerifyEmail(verifyUrl, displayName ?? undefined);
      ctx.waitUntil(
        sendResendEmail(env.RESEND_API_KEY, {
          from: env.RESEND_FROM,
          to: email,
          ...msg,
        }),
      );
    } catch (err) {
      console.error("auth signup verify email setup failed:", errText(err));
    }
  }

  if (marketingOptIn) {
    ctx.waitUntil(
      syncResendContactGuarded(
        env.DB,
        env,
        {
          memberId: id,
          email,
          firstName: displayName ?? undefined,
          optedIn: true,
        },
        now,
      ),
    );
  }

  const session = await createMemberSession(env.DB, id, now);
  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(id)
    .first<MemberRow>();

  return jsonWithCookies(
    { ok: true, member: member ? toSafeMember(member) : { id, email, display_name: displayName, email_verified: false } },
    201,
    buildSessionCookieHeaders(session.token),
  );
}
