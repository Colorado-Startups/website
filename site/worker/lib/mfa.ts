// Shared MFA helpers for TOTP (ML-KEM-768 encrypted) and single-use recovery
// codes. Consolidates pending-login cookie signing, keyring loading, atomic
// TOTP step replay protection, constant-time recovery-code redemption, and
// per-IP/per-member rate-limit guards.
//
// Security invariants:
//   - Pending MFA cookies are host-only (no Domain=), HttpOnly, Secure,
//     SameSite=Lax, scoped to /api/auth/, and bound to a SHA-256 digest of the
//     member's password_hash so a password reset invalidates pending logins.
//   - Never log raw seeds, otpauth URIs, recovery codes, or signing secrets.
//   - All secret comparisons use constantTimeEqual (no short-circuiting).

import { constantTimeEqual } from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  generateRecoveryCodes,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyEncryptedTotp,
  type TotpFactorRow,
} from "@colorado-startups/post-quantum-encrypted-logins/totp";

import {
  checkSameOriginCsrf,
  generateToken,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  readCookie,
  readSessionMember,
  SESSION_TTL_SECONDS,
  sha256Hex,
  type MemberRow,
} from "./auth";
import { json, readBodyCapped } from "./forms";
import { getOAuthSigningSecret, signPayload, verifySignedPayload } from "./oauth";
import { loadMlKem768Keyring, type MlKem768Keyring, type PqKemEnv } from "./pq-crypto";
import { isRateLimited, webKey } from "./ratelimit";

export const MFA_PENDING_COOKIE = "cs_mfa_pending";
export const MFA_COOKIE_PATH = "/api/auth/";
export const MFA_PENDING_TTL_SECONDS = 300; // 5 minutes
export const TOTP_WINDOW_SKEW = 1; // +/- 1 30-second step tolerance
export const DEFAULT_RECOVERY_CODE_COUNT = 10;

const textEncoder = new TextEncoder();

export interface MfaPendingPayload {
  v: 1;
  purpose: "mfa_login_v1";
  memberId: string;
  passwordHashDigest: string;
  exp: number;
}

export function buildMfaPendingCookie(
  signedToken: string,
  maxAgeSeconds: number = MFA_PENDING_TTL_SECONDS,
): string {
  return `${MFA_PENDING_COOKIE}=${signedToken}; Path=${MFA_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function buildClearMfaPendingCookie(): string {
  return `${MFA_PENDING_COOKIE}=; Path=${MFA_COOKIE_PATH}; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function createMfaPendingCookie(
  env: Env,
  memberId: string,
  passwordHash: string,
  now: Date = new Date(),
): Promise<string | null> {
  const secret = getOAuthSigningSecret(env);
  if (!secret) return null;
  const payload: MfaPendingPayload = {
    v: 1,
    purpose: "mfa_login_v1",
    memberId,
    passwordHashDigest: await sha256Hex(passwordHash),
    exp: Math.floor(now.getTime() / 1000) + MFA_PENDING_TTL_SECONDS,
  };
  const signedToken = await signPayload(secret, payload);
  return buildMfaPendingCookie(signedToken, MFA_PENDING_TTL_SECONDS);
}

export async function readMfaPendingMember(
  env: Env,
  request: Request,
  now: Date = new Date(),
): Promise<{ member: MemberRow; passwordHash: string } | null> {
  const secret = getOAuthSigningSecret(env);
  if (!secret) return null;
  const raw = readCookie(request, MFA_PENDING_COOKIE);
  if (!raw) return null;

  const payload = await verifySignedPayload<MfaPendingPayload>(secret, raw);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (
    !payload ||
    payload.v !== 1 ||
    payload.purpose !== "mfa_login_v1" ||
    typeof payload.memberId !== "string" ||
    payload.memberId.length === 0 ||
    typeof payload.passwordHashDigest !== "string" ||
    payload.passwordHashDigest.length === 0 ||
    typeof payload.exp !== "number" ||
    payload.exp <= nowSec
  ) {
    return null;
  }

  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(payload.memberId)
    .first<MemberRow>();
  if (!member || !member.password_hash) return null;

  const currentDigest = await sha256Hex(member.password_hash);
  if (
    !constantTimeEqual(
      textEncoder.encode(currentDigest),
      textEncoder.encode(payload.passwordHashDigest),
    )
  ) {
    return null;
  }

  return { member, passwordHash: member.password_hash };
}

export async function completeMfaLoginSession(
  db: D1Database,
  member: MemberRow,
  passwordHash: string,
  now: Date = new Date(),
): Promise<{ token: string; nowIso: string } | null> {
  const nowIso = now.toISOString();
  const token = generateToken(32);
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000).toISOString();

  const sessionInsert = await db
    .prepare(
      `INSERT INTO member_sessions (token_hash, member_id, created_at, expires_at, last_seen_at)
       SELECT ?, id, ?, ?, ? FROM community_members WHERE id = ? AND password_hash = ?`,
    )
    .bind(tokenHash, nowIso, expiresAt, nowIso, member.id, passwordHash)
    .run();
  if ((sessionInsert.meta.changes ?? 0) === 0) {
    return null;
  }

  await db
    .prepare("UPDATE community_members SET last_login_at = ?, updated_at = ? WHERE id = ?")
    .bind(nowIso, nowIso, member.id)
    .run();

  return { token, nowIso };
}

export async function tryLoadTotpKeyring(env: PqKemEnv): Promise<MlKem768Keyring | null> {
  try {
    return await loadMlKem768Keyring(env);
  } catch {
    console.error("totp keyring unavailable");
    return null;
  }
}

export async function getMemberTotpFactor(
  db: D1Database,
  memberId: string,
): Promise<TotpFactorRow | null> {
  return await db
    .prepare("SELECT * FROM member_totp_factors WHERE member_id = ?")
    .bind(memberId)
    .first<TotpFactorRow>();
}

export async function hasConfirmedTotp(db: D1Database, memberId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS hit FROM member_totp_factors WHERE member_id = ? AND verified_at IS NOT NULL")
    .bind(memberId)
    .first<{ hit: number }>();
  return row !== null;
}

export async function verifyAndAdvanceTotpStep(
  db: D1Database,
  env: PqKemEnv,
  input: {
    memberId: string;
    code: string;
    now?: Date;
    timestampSeconds?: number;
    window?: number;
  },
): Promise<{ status: "ok"; matchedStep: number } | { status: "unavailable" | "not_enrolled" | "invalid" }> {
  const keyring = await tryLoadTotpKeyring(env);
  if (!keyring) return { status: "unavailable" };

  const row = await db
    .prepare("SELECT * FROM member_totp_factors WHERE member_id = ? AND verified_at IS NOT NULL")
    .bind(input.memberId)
    .first<TotpFactorRow>();
  if (!row) return { status: "not_enrolled" };

  const now = input.now ?? new Date();
  const timestampSeconds = input.timestampSeconds ?? Math.floor(now.getTime() / 1000);
  const checked = await verifyEncryptedTotp({
    memberId: input.memberId,
    encryptedSecret: row.encrypted_secret,
    code: input.code,
    keyring: keyring.decryptionKeys,
    algorithm: row.algorithm,
    digits: row.digits,
    period: row.period,
    timestampSeconds,
    window: input.window ?? TOTP_WINDOW_SKEW,
    lastUsedStep: row.last_used_step,
  });
  if (!checked.valid || checked.matchedStep === null) {
    return { status: "invalid" };
  }

  const nowIso = now.toISOString();
  const res = await db
    .prepare(
      `UPDATE member_totp_factors
       SET last_used_step = ?, updated_at = ?
       WHERE member_id = ? AND verified_at IS NOT NULL AND (last_used_step IS NULL OR last_used_step < ?)`,
    )
    .bind(checked.matchedStep, nowIso, input.memberId, checked.matchedStep)
    .run();
  if ((res.meta.changes ?? 0) === 0) {
    return { status: "invalid" };
  }

  return { status: "ok", matchedStep: checked.matchedStep };
}

export async function getRecoveryCodeCounts(
  db: D1Database,
  memberId: string,
): Promise<{ remaining: number; total: number }> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN consumed_at IS NULL THEN 1 ELSE 0 END) AS remaining
       FROM member_recovery_codes
       WHERE member_id = ?`,
    )
    .bind(memberId)
    .first<{ total: number; remaining: number | null }>();
  return {
    total: row?.total ?? 0,
    remaining: row?.remaining ?? 0,
  };
}

export async function redeemRecoveryCodeConstantTime(
  db: D1Database,
  memberId: string,
  code: string,
  pepper: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!pepper || normalizeRecoveryCode(code).length < 8) {
    return false;
  }

  let candidateHash: string;
  try {
    candidateHash = await hashRecoveryCode(memberId, code, pepper);
  } catch {
    return false;
  }
  const candidateBytes = textEncoder.encode(candidateHash);

  const rows = await db
    .prepare("SELECT id, code_hash FROM member_recovery_codes WHERE member_id = ? AND consumed_at IS NULL")
    .bind(memberId)
    .all<{ id: string; code_hash: string }>();

  let matchedId: string | null = null;
  for (const row of rows.results ?? []) {
    if (constantTimeEqual(textEncoder.encode(row.code_hash), candidateBytes)) {
      matchedId = row.id;
    }
  }
  if (!matchedId) return false;

  const consumed = await db
    .prepare(
      `UPDATE member_recovery_codes
       SET consumed_at = ?
       WHERE id = ? AND member_id = ? AND consumed_at IS NULL
       RETURNING id`,
    )
    .bind(now.toISOString(), matchedId, memberId)
    .first<{ id: string }>();
  return consumed !== null;
}

export async function readOptionalEmptyObject(request: Request): Promise<boolean> {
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

export async function resolveMfaVerifyActor(
  env: Env,
  request: Request,
  now: Date = new Date(),
): Promise<
  | { ok: true; memberId: string; pending: { member: MemberRow; passwordHash: string } | null }
  | { ok: false; response: Response }
> {
  const rawPending = readCookie(request, MFA_PENDING_COOKIE);
  if (rawPending !== null) {
    if (!getOAuthSigningSecret(env)) {
      return { ok: false, response: json({ error: "unavailable" }, 503) };
    }
    const pending = await readMfaPendingMember(env, request, now);
    if (!pending) {
      return {
        ok: false,
        response: jsonWithCookies({ error: "unauthorized" }, 401, [
          buildClearMfaPendingCookie(),
        ]),
      };
    }
    return { ok: true, memberId: pending.member.id, pending };
  }
  const sessionMember = await readSessionMember(env.DB, request, now);
  if (!sessionMember) {
    return { ok: false, response: json({ error: "unauthorized" }, 401) };
  }
  return { ok: true, memberId: sessionMember.id, pending: null };
}

export async function prepareRecoveryCodeInsert(
  db: D1Database,
  memberId: string,
  pepper: string,
  count: number,
  nowIso: string,
  requireEmpty: boolean,
): Promise<{ codes: string[]; statement: D1PreparedStatement }> {
  const codes = generateRecoveryCodes(count);
  const hashes = await Promise.all(
    codes.map((code) => hashRecoveryCode(memberId, code, pepper)),
  );
  const valuePlaceholders = hashes.map(() => "(?, ?)").join(", ");
  const bindings: unknown[] = [memberId, nowIso];
  for (const hash of hashes) {
    bindings.push(crypto.randomUUID(), hash);
  }
  bindings.push(memberId);
  const emptyClause = requireEmpty
    ? "\n     AND NOT EXISTS (SELECT 1 FROM member_recovery_codes WHERE member_id = ?)"
    : "";
  if (requireEmpty) bindings.push(memberId);
  const statement = db
    .prepare(
      `INSERT INTO member_recovery_codes (id, member_id, code_hash, created_at)
       SELECT v.column1, ?, v.column2, ?
       FROM (VALUES ${valuePlaceholders}) AS v
       WHERE EXISTS (SELECT 1 FROM member_totp_factors WHERE member_id = ? AND verified_at IS NOT NULL)${emptyClause}`,
    )
    .bind(...bindings);
  return { codes, statement };
}

export async function guardAuthMutation(
  request: Request,
  env: Pick<Env, "AUTH_RATE_LIMIT">,
  routePath: string,
): Promise<Response | null> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, routePath))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }
  return null;
}

export async function guardMemberRateLimit(
  env: Pick<Env, "AUTH_RATE_LIMIT">,
  memberId: string,
  routePath: string,
): Promise<Response | null> {
  if (await isRateLimited(env.AUTH_RATE_LIMIT, `member:${memberId}:${routePath}`)) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }
  return null;
}
