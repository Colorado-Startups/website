// GET/PATCH /api/account/settings: reads or updates account login name,
// visibility, deferred email change (verified via signed single-use link
// before updating community_members.email), password (requiring
// current_password when already set, revoking other sessions and pending
// auth tokens), and verification email resend for the authenticated member.

import * as z from "zod";

import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";
import {
  AUTH_TOKEN_TTL_SECONDS,
  checkSameOriginCsrf,
  EMAIL_CHANGE_TOKEN_PREFIX,
  generateToken,
  hashPassword,
  isValidEmail,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  normalizeEmail,
  readJsonCapped,
  readSessionMember,
  sha256Hex,
  signEmailChange,
  verifyPassword,
} from "../../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { buildVerifyEmail, sendResendEmail } from "../../lib/resend";
import { singleLine } from "../../lib/validate";

const ROUTE_PATH = "/api/account/settings";

const SettingsPatchSchema = z
  .object({
    profile_visibility: z.enum(["private", "community"]).optional(),
    display_name: z.string().max(FIELD_LIMITS.name).optional(),
    new_email: z.string().min(1).max(FIELD_LIMITS.email).optional(),
    new_password: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH).optional(),
    current_password: z.string().max(MAX_PASSWORD_LENGTH).optional(),
    resend_verification: z.boolean().optional(),
    next: z.string().max(512).optional(),
  })
  .refine(
    (data) =>
      data.profile_visibility !== undefined ||
      data.display_name !== undefined ||
      data.new_email !== undefined ||
      data.new_password !== undefined ||
      data.resend_verification === true,
    { message: "At least one setting update is required." },
  );

function formatSettings(opts: {
  email: string;
  display_name: string | null;
  profile_visibility: string;
  has_password: boolean;
  email_verified_at: string | null;
  resend_sync_status: string;
  created_at: string;
  last_login_at: string | null;
}) {
  return {
    email: opts.email,
    display_name: opts.display_name,
    profile_visibility: opts.profile_visibility,
    has_password: opts.has_password,
    email_verified: opts.email_verified_at !== null,
    email_verified_at: opts.email_verified_at,
    resend_sync_status: opts.resend_sync_status,
    created_at: opts.created_at,
    last_login_at: opts.last_login_at,
  };
}

export async function handle(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) {
    return json({ error: "unauthorized" }, 401);
  }

  const readVisibility = async () => {
    const prefs = await env.DB.prepare(
      "SELECT profile_visibility FROM member_preferences WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{ profile_visibility: string }>();
    return prefs?.profile_visibility ?? "private";
  };

  if (request.method === "GET") {
    const [visibility, oauthRows] = await Promise.all([
      readVisibility(),
      env.DB.prepare(
        `SELECT id, provider, provider_username, provider_email, email_verified, ai_client_id, created_at, last_used_at
         FROM member_oauth_identities
         WHERE member_id = ?
         ORDER BY created_at ASC`,
      )
        .bind(member.id)
        .all<{
          id: string;
          provider: string;
          provider_username: string | null;
          provider_email: string | null;
          email_verified: number;
          ai_client_id: string | null;
          created_at: string;
          last_used_at: string | null;
        }>(),
    ]);
    return json(
      {
        settings: formatSettings({
          email: member.email,
          display_name: member.display_name,
          profile_visibility: visibility,
          has_password: member.password_hash !== null,
          email_verified_at: member.email_verified_at,
          resend_sync_status: member.resend_sync_status,
          created_at: member.created_at,
          last_login_at: member.last_login_at,
        }),
        linked_providers: (oauthRows.results ?? []).map((row) => ({
          id: row.id,
          provider: row.provider,
          username: row.provider_username,
          email: row.provider_email,
          email_verified: row.email_verified === 1,
          ai_client_id: row.ai_client_id,
          created_at: row.created_at,
          last_used_at: row.last_used_at,
        })),
      },
      200,
    );
  }

  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PATH))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = SettingsPatchSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const data = parsed.data;
  const safeNext = sanitizeReturnPath(data.next);
  const now = new Date();
  const nowIso = now.toISOString();

  let email = member.email;
  let emailVerifiedAt = member.email_verified_at;
  let resendSyncStatus = member.resend_sync_status;
  let displayName = member.display_name;
  let hasPassword = member.password_hash !== null;
  let visibility = await readVisibility();

  const normalizedNewEmail = data.new_email !== undefined ? normalizeEmail(data.new_email) : null;
  if (normalizedNewEmail !== null && !isValidEmail(normalizedNewEmail)) {
    return json({ error: "invalid" }, 400);
  }
  const emailChanging = normalizedNewEmail !== null && normalizedNewEmail !== member.email;
  const passwordChanging = data.new_password !== undefined;

  if ((emailChanging || passwordChanging) && member.password_hash !== null) {
    if (!env.PASSWORD_PEPPER) {
      return json({ error: "unavailable" }, 503);
    }
    if (!data.current_password) {
      return json({ error: "invalid_credentials" }, 401);
    }
    const valid = await verifyPassword(data.current_password, member.password_hash, env.PASSWORD_PEPPER);
    if (!valid) {
      return json({ error: "invalid_credentials" }, 401);
    }
  }

  if ((emailChanging || passwordChanging) && !env.PASSWORD_PEPPER) {
    return json({ error: "unavailable" }, 503);
  }

  if (emailChanging && normalizedNewEmail) {
    const conflict = await env.DB.prepare(
      "SELECT id FROM community_members WHERE email = ? AND id != ?",
    )
      .bind(normalizedNewEmail, member.id)
      .first<{ id: string }>();
    if (conflict) {
      return json({ error: "conflict" }, 409);
    }
  }

  if (data.display_name !== undefined) {
    displayName = singleLine(data.display_name) || null;
    await env.DB.prepare("UPDATE community_members SET display_name = ?, updated_at = ? WHERE id = ?")
      .bind(displayName, nowIso, member.id)
      .run();
  }

  if (data.profile_visibility !== undefined) {
    visibility = data.profile_visibility;
    await env.DB.prepare(
      `INSERT INTO member_preferences
         (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
       VALUES (?, 0, 0, 0, ?, ?)
       ON CONFLICT(member_id) DO UPDATE SET
         profile_visibility = excluded.profile_visibility,
         updated_at = excluded.updated_at`,
    )
      .bind(member.id, visibility, nowIso)
      .run();
  }

  let verificationSent = false;
  let pendingEmail: string | null = null;
  const sendVerify = async (targetEmail: string, targetName: string | null, bindNewEmail: boolean) => {
    if (!env.RESEND_API_KEY) return;
    if (bindNewEmail && !env.PASSWORD_PEPPER) return;
    try {
      const rawToken = generateToken(32);
      const expiresAt = new Date(now.getTime() + AUTH_TOKEN_TTL_SECONDS * 1000).toISOString();
      // Domain-separate email-change token hashes so stripping new_email/sig
      // can never redeem the token as a plain verify_email confirmation.
      const tokenHash = bindNewEmail
        ? await sha256Hex(`${EMAIL_CHANGE_TOKEN_PREFIX}${rawToken}`)
        : await sha256Hex(rawToken);

      // Atomically supersede any prior pending verification token for this member.
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM member_auth_tokens WHERE member_id = ? AND purpose = 'verify_email' AND consumed_at IS NULL",
        ).bind(member.id),
        env.DB.prepare(
          "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, 'verify_email', ?, ?)",
        ).bind(tokenHash, member.id, expiresAt, nowIso),
      ]);

      let verifyUrl: string;
      if (bindNewEmail && env.PASSWORD_PEPPER) {
        const sig = await signEmailChange(env.PASSWORD_PEPPER, member.id, targetEmail, tokenHash);
        verifyUrl = `${SITE_ORIGIN}/account/?verify=${encodeURIComponent(rawToken)}&new_email=${encodeURIComponent(targetEmail)}&sig=${encodeURIComponent(sig)}`;
      } else {
        verifyUrl = `${SITE_ORIGIN}/account/?verify=${encodeURIComponent(rawToken)}${safeNext ? `&next=${encodeURIComponent(safeNext)}` : ""}`;
      }
      const msg = buildVerifyEmail(verifyUrl, targetName ?? undefined);
      const outcome = await sendResendEmail(env.RESEND_API_KEY, {
        from: env.RESEND_FROM,
        to: targetEmail,
        ...msg,
      });
      verificationSent = outcome === "ok";
    } catch (err) {
      console.error("account settings verify email failed:", errText(err));
    }
  };

  // Defer email change until the member clicks the signed verification link in
  // the new inbox so unverified updates never overwrite or squat an email.
  if (emailChanging && normalizedNewEmail) {
    pendingEmail = normalizedNewEmail;
    await sendVerify(normalizedNewEmail, displayName, true);
  }

  if (passwordChanging && data.new_password && env.PASSWORD_PEPPER) {
    const nextHash = await hashPassword(data.new_password, env.PASSWORD_PEPPER);
    await env.DB.batch([
      env.DB.prepare("UPDATE community_members SET password_hash = ?, updated_at = ? WHERE id = ?").bind(
        nextHash,
        nowIso,
        member.id,
      ),
      env.DB.prepare("DELETE FROM member_sessions WHERE member_id = ? AND token_hash != ?").bind(
        member.id,
        member.token_hash,
      ),
      env.DB.prepare("DELETE FROM member_auth_tokens WHERE member_id = ? AND consumed_at IS NULL").bind(
        member.id,
      ),
    ]);
    hasPassword = true;
  }

  if (data.resend_verification === true && emailVerifiedAt === null && !verificationSent) {
    await sendVerify(email, displayName, false);
  }

  return json(
    {
      ok: true,
      settings: formatSettings({
        email,
        display_name: displayName,
        profile_visibility: visibility,
        has_password: hasPassword,
        email_verified_at: emailVerifiedAt,
        resend_sync_status: resendSyncStatus,
        created_at: member.created_at,
        last_login_at: member.last_login_at,
      }),
      verification_sent: verificationSent,
      ...(pendingEmail ? { pending_email: pendingEmail } : {}),
    },
    200,
  );
}
