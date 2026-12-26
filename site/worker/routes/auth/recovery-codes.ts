// Single-use MFA recovery-code Worker routes:
//   GET  /api/auth/recovery-codes/status
//   POST /api/auth/recovery-codes/generate
//   POST /api/auth/recovery-codes/verify
//   POST /api/auth/recovery-codes/regenerate
//
// Security invariants:
//   - All mutating endpoints enforce same-origin CSRF checks, per-IP and
//     per-member AUTH_RATE_LIMIT, capped body parsing, and strict Zod validation.
//   - Generation and regeneration require a verified email and confirmed TOTP.
//   - Codes are stored solely as member-bound HMAC-SHA256 digests keyed by
//     PASSWORD_PEPPER, verified with constantTimeEqual across all unconsumed
//     rows, and consumed atomically (single-use).
//   - Plaintext recovery codes are returned only at generate/regenerate time
//     (Cache-Control: no-store) and are never logged or exported.

import {
  generateRecoveryCodes,
  hashRecoveryCode,
  replaceMemberRecoveryCodes,
} from "@colorado-startups/post-quantum-encrypted-logins/totp";
import * as z from "zod";

import {
  buildSessionCookieHeaders,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  readCookie,
  readJsonCapped,
  readSessionMember,
  toSafeMember,
} from "../../lib/auth";
import { json, readBodyCapped } from "../../lib/forms";
import {
  buildClearMfaPendingCookie,
  completeMfaLoginSession,
  DEFAULT_RECOVERY_CODE_COUNT,
  getRecoveryCodeCounts,
  guardAuthMutation,
  guardMemberRateLimit,
  hasConfirmedTotp,
  MFA_PENDING_COOKIE,
  readMfaPendingMember,
  redeemRecoveryCodeConstantTime,
  verifyAndAdvanceTotpStep,
} from "../../lib/mfa";

const ROUTE_GENERATE = "/api/auth/recovery-codes/generate";
const ROUTE_VERIFY = "/api/auth/recovery-codes/verify";
const ROUTE_REGENERATE = "/api/auth/recovery-codes/regenerate";

const VerifySchema = z.object({
  code: z.string().trim().min(1).max(64),
});

const RegenerateSchema = z.object({
  code: z.string().trim().min(1).max(32),
});

async function readOptionalEmptyObject(request: Request): Promise<boolean> {
  const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
  if (!bytes) return false;
  const text = new TextDecoder().decode(bytes).trim();
  if (!text) return true;
  try {
    const raw: unknown = JSON.parse(text);
    return typeof raw === "object" && raw !== null && !Array.isArray(raw);
  } catch {
    return false;
  }
}

export async function handleStatus(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const [enabled, counts] = await Promise.all([
    hasConfirmedTotp(env.DB, member.id),
    getRecoveryCodeCounts(env.DB, member.id),
  ]);
  return json(
    {
      enabled,
      remaining: counts.remaining,
      total: counts.total,
    },
    200,
  );
}

export async function handleGenerate(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_GENERATE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_GENERATE);
  if (memberBlocked) return memberBlocked;

  if (!(await readOptionalEmptyObject(request))) {
    return json({ error: "invalid" }, 400);
  }

  if (!env.PASSWORD_PEPPER) return json({ error: "unavailable" }, 503);

  if (!(await hasConfirmedTotp(env.DB, member.id))) {
    return json({ error: "totp_required" }, 409);
  }

  const existing = await getRecoveryCodeCounts(env.DB, member.id);
  if (existing.total > 0) {
    return json({ error: "already_generated" }, 409);
  }

  const codes = generateRecoveryCodes(DEFAULT_RECOVERY_CODE_COUNT);
  const hashes = await Promise.all(
    codes.map((code) => hashRecoveryCode(member.id, code, env.PASSWORD_PEPPER!)),
  );
  const nowIso = new Date().toISOString();

  const valuePlaceholders = hashes.map(() => "(?, ?)").join(", ");
  const bindings: unknown[] = [member.id, nowIso];
  for (const hash of hashes) {
    bindings.push(crypto.randomUUID(), hash);
  }
  bindings.push(member.id, member.id);

  // Atomic multi-row insert guarded against concurrent /generate calls and
  // concurrent TOTP disablement (TOCTOU safe without schema changes).
  const insertRes = await env.DB.prepare(
    `INSERT INTO member_recovery_codes (id, member_id, code_hash, created_at)
     SELECT v.column1, ?, v.column2, ?
     FROM (VALUES ${valuePlaceholders}) AS v
     WHERE NOT EXISTS (SELECT 1 FROM member_recovery_codes WHERE member_id = ?)
       AND EXISTS (SELECT 1 FROM member_totp_factors WHERE member_id = ? AND verified_at IS NOT NULL)`,
  )
    .bind(...bindings)
    .run();

  if ((insertRes.meta.changes ?? 0) !== DEFAULT_RECOVERY_CODE_COUNT) {
    if (!(await hasConfirmedTotp(env.DB, member.id))) {
      return json({ error: "totp_required" }, 409);
    }
    return json({ error: "already_generated" }, 409);
  }

  return json(
    {
      ok: true,
      codes,
      remaining: codes.length,
    },
    201,
  );
}

export async function handleVerify(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_VERIFY);
  if (blocked) return blocked;

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = VerifySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const now = new Date();
  const rawPending = readCookie(request, MFA_PENDING_COOKIE);
  let pending: Awaited<ReturnType<typeof readMfaPendingMember>> = null;
  let memberId: string;

  if (rawPending !== null) {
    pending = await readMfaPendingMember(env, request, now);
    if (!pending) return json({ error: "unauthorized" }, 401);
    memberId = pending.member.id;
  } else {
    const sessionMember = await readSessionMember(env.DB, request, now);
    if (!sessionMember) return json({ error: "unauthorized" }, 401);
    memberId = sessionMember.id;
  }

  const memberBlocked = await guardMemberRateLimit(env, memberId, ROUTE_VERIFY);
  if (memberBlocked) return memberBlocked;

  if (!env.PASSWORD_PEPPER) return json({ error: "unavailable" }, 503);

  const redeemed = await redeemRecoveryCodeConstantTime(
    env.DB,
    memberId,
    parsed.data.code,
    env.PASSWORD_PEPPER,
    now,
  );
  if (!redeemed) return json({ error: "invalid_code" }, 401);

  const counts = await getRecoveryCodeCounts(env.DB, memberId);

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
        mode: "recovery_code",
        remaining: counts.remaining,
        member: toSafeMember({ ...pending.member, last_login_at: completed.nowIso }),
      },
      200,
      [...buildSessionCookieHeaders(completed.token), buildClearMfaPendingCookie()],
    );
  }

  return json(
    {
      ok: true,
      verified: true,
      mode: "recovery_code",
      remaining: counts.remaining,
    },
    200,
  );
}

export async function handleRegenerate(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_REGENERATE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_REGENERATE);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = RegenerateSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  if (!env.PASSWORD_PEPPER) return json({ error: "unavailable" }, 503);

  const now = new Date();
  const result = await verifyAndAdvanceTotpStep(env.DB, env, {
    memberId: member.id,
    code: parsed.data.code,
    now,
  });
  if (result.status === "unavailable") return json({ error: "unavailable" }, 503);
  if (result.status === "not_enrolled") return json({ error: "totp_required" }, 409);
  if (result.status === "invalid") return json({ error: "invalid_code" }, 401);

  const codes = await replaceMemberRecoveryCodes(env.DB, member.id, env.PASSWORD_PEPPER, {
    count: DEFAULT_RECOVERY_CODE_COUNT,
    now,
  });

  return json(
    {
      ok: true,
      codes,
      remaining: codes.length,
    },
    200,
  );
}
