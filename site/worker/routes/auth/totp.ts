// TOTP authenticator Worker routes (ML-KEM-768 envelope encrypted):
//   GET  /api/auth/totp/status
//   POST /api/auth/totp/enroll
//   POST /api/auth/totp/confirm
//   POST /api/auth/totp/verify
//   POST /api/auth/totp/disable
//
// Security invariants:
//   - All mutating endpoints enforce same-origin CSRF checks, per-IP and
//     per-member AUTH_RATE_LIMIT, capped body parsing, and strict Zod validation.
//   - Enrollment and confirmation require a verified email address.
//   - TOTP seeds are stored only inside ML-KEM-768 + AES-256-GCM envelopes
//     bound to member:<memberId>:totp_seed via AAD.
//   - Plaintext seeds and otpauth URIs are returned only on initial /enroll
//     (with Cache-Control: no-store) and are never logged or returned again.
//   - encrypted_secret and last_used_step are never exposed in API responses.

import {
  disableMemberTotp,
  enrollEncryptedTotp,
  verifyEncryptedTotp,
} from "@colorado-startups/post-quantum-encrypted-logins/totp";
import * as z from "zod";

import {
  buildSessionCookieHeaders,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  readJsonCapped,
  readSessionMember,
  toSafeMember,
} from "../../lib/auth";
import { SITE_NAME } from "../../lib/config";
import { json, readBodyCapped } from "../../lib/forms";
import {
  buildClearMfaPendingCookie,
  completeMfaLoginSession,
  getMemberTotpFactor,
  getRecoveryCodeCounts,
  guardAuthMutation,
  guardMemberRateLimit,
  hasConfirmedTotp,
  readOptionalEmptyObject,
  redeemRecoveryCodeConstantTime,
  resolveMfaVerifyActor,
  TOTP_WINDOW_SKEW,
  tryLoadTotpKeyring,
  verifyAndAdvanceTotpStep,
} from "../../lib/mfa";

const ROUTE_ENROLL = "/api/auth/totp/enroll";
const ROUTE_CONFIRM = "/api/auth/totp/confirm";
const ROUTE_VERIFY = "/api/auth/totp/verify";
const ROUTE_DISABLE = "/api/auth/totp/disable";

const TotpCodeSchema = z.object({
  code: z.string().trim().min(1).max(32),
});

const DisableSchema = z.object({
  code: z.string().trim().min(1).max(32).optional(),
  recovery_code: z.string().trim().min(1).max(64).optional(),
});

export async function handleStatus(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const [factor, recoveryCounts] = await Promise.all([
    env.DB.prepare(
      "SELECT algorithm, digits, period, verified_at, created_at, updated_at FROM member_totp_factors WHERE member_id = ?",
    )
      .bind(member.id)
      .first<{
        algorithm: string;
        digits: number;
        period: number;
        verified_at: string | null;
        created_at: string;
        updated_at: string;
      }>(),
    getRecoveryCodeCounts(env.DB, member.id),
  ]);

  const enabled = factor !== null && factor.verified_at !== null;
  const pending = factor !== null && factor.verified_at === null;
  const configured = Boolean(env.PQ_KEM_PRIVATE_SEED_V1 || env.PQ_KEM_PRIVATE_SEED_V2);
  return json(
    {
      configured,
      enabled,
      pending,
      verified_at: factor?.verified_at ?? null,
      algorithm: factor?.algorithm ?? null,
      digits: factor?.digits ?? null,
      period: factor?.period ?? null,
      recovery_codes_remaining: recoveryCounts.remaining,
    },
    200,
  );
}

export async function handleEnroll(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_ENROLL);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_ENROLL);
  if (memberBlocked) return memberBlocked;

  if (!(await readOptionalEmptyObject(request))) {
    return json({ error: "invalid" }, 400);
  }

  if (await hasConfirmedTotp(env.DB, member.id)) {
    return json({ error: "already_enrolled" }, 409);
  }

  const keyring = await tryLoadTotpKeyring(env);
  if (!keyring) return json({ error: "unavailable" }, 503);

  const enrolled = await enrollEncryptedTotp({
    memberId: member.id,
    accountName: member.email,
    issuer: SITE_NAME,
    recipient: keyring.activeRecipient,
    algorithm: "SHA-1",
    digits: 6,
    period: 30,
  });

  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `INSERT INTO member_totp_factors
       (member_id, encrypted_secret, algorithm, digits, period, verified_at, last_used_step, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET
       encrypted_secret = excluded.encrypted_secret,
       algorithm = excluded.algorithm,
       digits = excluded.digits,
       period = excluded.period,
       verified_at = NULL,
       last_used_step = NULL,
       updated_at = excluded.updated_at
     WHERE member_totp_factors.verified_at IS NULL`,
  )
    .bind(
      member.id,
      enrolled.encryptedSecret,
      enrolled.algorithm,
      enrolled.digits,
      enrolled.period,
      nowIso,
      nowIso,
    )
    .run();

  if ((res.meta.changes ?? 0) === 0) {
    return json({ error: "already_enrolled" }, 409);
  }

  return json(
    {
      ok: true,
      secret: enrolled.secretBase32,
      otpauth_uri: enrolled.otpauthUri,
      algorithm: enrolled.algorithm,
      digits: enrolled.digits,
      period: enrolled.period,
    },
    200,
  );
}

export async function handleConfirm(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_CONFIRM);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_CONFIRM);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = TotpCodeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const row = await getMemberTotpFactor(env.DB, member.id);
  if (!row) return json({ error: "not_enrolled" }, 404);
  if (row.verified_at !== null) return json({ error: "already_confirmed" }, 409);

  const keyring = await tryLoadTotpKeyring(env);
  if (!keyring) return json({ error: "unavailable" }, 503);

  const now = new Date();
  const checked = await verifyEncryptedTotp({
    memberId: member.id,
    encryptedSecret: row.encrypted_secret,
    code: parsed.data.code,
    keyring: keyring.decryptionKeys,
    algorithm: row.algorithm,
    digits: row.digits,
    period: row.period,
    timestampSeconds: Math.floor(now.getTime() / 1000),
    window: TOTP_WINDOW_SKEW,
    lastUsedStep: row.last_used_step,
  });
  if (!checked.valid || checked.matchedStep === null) {
    return json({ error: "invalid_code" }, 401);
  }

  const nowIso = now.toISOString();
  // Guard UPDATE on encrypted_secret so a concurrent /enroll replacing the
  // pending factor cannot cause /confirm to activate an unverified secret.
  const res = await env.DB.prepare(
    `UPDATE member_totp_factors
     SET verified_at = ?, last_used_step = ?, updated_at = ?
     WHERE member_id = ? AND verified_at IS NULL AND encrypted_secret = ?
       AND (last_used_step IS NULL OR last_used_step < ?)`,
  )
    .bind(nowIso, checked.matchedStep, nowIso, member.id, row.encrypted_secret, checked.matchedStep)
    .run();

  if ((res.meta.changes ?? 0) === 0) {
    const latest = await getMemberTotpFactor(env.DB, member.id);
    if (!latest) return json({ error: "not_enrolled" }, 404);
    if (latest.verified_at !== null) return json({ error: "already_confirmed" }, 409);
    if (latest.encrypted_secret !== row.encrypted_secret) {
      return json({ error: "enrollment_changed" }, 409);
    }
    return json({ error: "invalid_code" }, 401);
  }

  const counts = await getRecoveryCodeCounts(env.DB, member.id);
  return json(
    {
      ok: true,
      enabled: true,
      verified_at: nowIso,
      recovery_codes_remaining: counts.remaining,
    },
    200,
  );
}

export async function handleVerify(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_VERIFY);
  if (blocked) return blocked;

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = TotpCodeSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const now = new Date();
  const actor = await resolveMfaVerifyActor(env, request, now);
  if (!actor.ok) return actor.response;
  const { memberId, pending } = actor;

  const memberBlocked = await guardMemberRateLimit(env, memberId, ROUTE_VERIFY);
  if (memberBlocked) return memberBlocked;

  const result = await verifyAndAdvanceTotpStep(env.DB, env, {
    memberId,
    code: parsed.data.code,
    now,
  });
  if (result.status === "unavailable") return json({ error: "unavailable" }, 503);
  if (result.status === "not_enrolled") return json({ error: "not_enrolled" }, 404);
  if (result.status === "invalid") return json({ error: "invalid_code" }, 401);

  if (pending) {
    const completed = await completeMfaLoginSession(
      env.DB,
      pending.member,
      pending.passwordHash,
      now,
    );
    if (!completed) {
      return jsonWithCookies({ error: "invalid_credentials" }, 401, [
        buildClearMfaPendingCookie(),
      ]);
    }
    return jsonWithCookies(
      {
        ok: true,
        verified: true,
        mode: "totp",
        member: toSafeMember({ ...pending.member, last_login_at: completed.nowIso }),
      },
      200,
      [...buildSessionCookieHeaders(completed.token), buildClearMfaPendingCookie()],
    );
  }

  return json({ ok: true, verified: true, mode: "totp" }, 200);
}

export async function handleDisable(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_DISABLE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_DISABLE);
  if (memberBlocked) return memberBlocked;

  const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
  if (!bytes) return json({ error: "invalid" }, 400);

  let code: string | undefined;
  let recoveryCode: string | undefined;
  const text = new TextDecoder().decode(bytes).trim();
  if (text.length > 0) {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return json({ error: "invalid" }, 400);
    }
    const parsed = DisableSchema.safeParse(raw);
    if (!parsed.success) return json({ error: "invalid" }, 400);
    code = parsed.data.code;
    recoveryCode = parsed.data.recovery_code;
  }

  const row = await getMemberTotpFactor(env.DB, member.id);
  if (!row) return json({ error: "not_enrolled" }, 404);

  if (row.verified_at === null) {
    // Guard DELETE with verified_at IS NULL so a concurrent /confirm cannot
    // be wiped without step-up verification (TOCTOU safe).
    const deleted = await env.DB.prepare(
      "DELETE FROM member_totp_factors WHERE member_id = ? AND verified_at IS NULL",
    )
      .bind(member.id)
      .run();
    if ((deleted.meta.changes ?? 0) === 0) {
      if (await hasConfirmedTotp(env.DB, member.id)) {
        return json({ error: "verification_required" }, 400);
      }
      return json({ error: "not_enrolled" }, 404);
    }
    return json({ ok: true, enabled: false }, 200);
  }

  if (!code && !recoveryCode) {
    return json({ error: "verification_required" }, 400);
  }

  const now = new Date();
  if (code) {
    const result = await verifyAndAdvanceTotpStep(env.DB, env, {
      memberId: member.id,
      code,
      now,
    });
    if (result.status === "unavailable") return json({ error: "unavailable" }, 503);
    if (result.status === "not_enrolled") return json({ error: "not_enrolled" }, 404);
    if (result.status === "invalid") return json({ error: "invalid_code" }, 401);
  } else if (recoveryCode) {
    if (!env.PASSWORD_PEPPER) return json({ error: "unavailable" }, 503);
    const redeemed = await redeemRecoveryCodeConstantTime(
      env.DB,
      member.id,
      recoveryCode,
      env.PASSWORD_PEPPER,
      now,
    );
    if (!redeemed) return json({ error: "invalid_code" }, 401);
  }

  await disableMemberTotp(env.DB, member.id);
  return json({ ok: true, enabled: false }, 200);
}
