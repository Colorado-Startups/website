// WebAuthn Level 3 passkey routes:
//   POST  /api/auth/passkey/register/options
//   POST  /api/auth/passkey/register/verify
//   POST  /api/auth/passkey/authenticate/options
//   POST  /api/auth/passkey/authenticate/verify
//   GET   /api/auth/passkey/list
//   PATCH /api/auth/passkey/rename
//   POST  /api/auth/passkey/delete
//
// Security invariants:
//   - RP ID and expected origin come strictly from `new URL(request.url)`
//     against an explicit allowlist (blocks guild.coloradostartups.org and
//     untrusted hosts; never trusts spoofable Host / X-Forwarded-Host).
//   - All mutating endpoints enforce same-origin CSRF checks, AUTH_RATE_LIMIT,
//     capped JSON parsing, and strict Zod validation.
//   - Challenges are stored hashed in D1 and consumed atomically (single-use).
//   - Authentication options perform zero email lookups (no enumeration).
//   - Session cookies are host-only (no Domain= attribute).
//   - Passkey list/export omits public_key_cose and sign_count.

import {
  base64UrlToBytes,
  bytesToBase64Url,
  constantTimeEqual,
} from "@colorado-startups/post-quantum-encrypted-logins/core";
import {
  consumeWebAuthnChallenge,
  createAuthenticationOptions,
  createRegistrationOptions,
  createWebAuthnChallenge,
  getPasskeyById,
  isPostQuantumCoseAlg,
  listMemberPasskeys,
  savePasskey,
  updatePasskeySignCountAtomic,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJson,
  type PasskeyRow,
  type RegistrationResponseJson,
} from "@colorado-startups/post-quantum-encrypted-logins/webauthn";
import * as z from "zod";

import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  createMemberSession,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  readJsonCapped,
  readSessionMember,
  toSafeMember,
  type MemberRow,
} from "../../lib/auth";
import { SITE_NAME } from "../../lib/config";
import { json, readBodyCapped } from "../../lib/forms";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { singleLine } from "../../lib/validate";

const ROUTE_REGISTER_OPTIONS = "/api/auth/passkey/register/options";
const ROUTE_REGISTER_VERIFY = "/api/auth/passkey/register/verify";
const ROUTE_AUTHENTICATE_OPTIONS = "/api/auth/passkey/authenticate/options";
const ROUTE_AUTHENTICATE_VERIFY = "/api/auth/passkey/authenticate/verify";
const ROUTE_RENAME = "/api/auth/passkey/rename";
const ROUTE_DELETE = "/api/auth/passkey/delete";

const PRODUCTION_RP_ID = "coloradostartups.org";
const MAX_NICKNAME_LENGTH = 64;
const MAX_CREDENTIAL_ID_LENGTH = 512;

const OptionsRequestSchema = z.object({
  require_post_quantum: z.boolean().optional(),
});

const RegistrationResponseSchema = z.object({
  id: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH),
  rawId: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH).optional(),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().min(1).max(8192),
    attestationObject: z.string().min(1).max(16_384),
    transports: z.array(z.string().min(1).max(32)).max(8).optional(),
  }),
});

const RegisterVerifySchema = z.object({
  challenge: z.string().min(16).max(256),
  response: RegistrationResponseSchema,
  nickname: z.string().max(MAX_NICKNAME_LENGTH).optional(),
});

const AuthenticationResponseSchema = z.object({
  id: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH),
  rawId: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH).optional(),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().min(1).max(8192),
    authenticatorData: z.string().min(1).max(4096),
    signature: z.string().min(1).max(8192),
    userHandle: z.string().max(512).nullable().optional(),
  }),
});

const AuthenticateVerifySchema = z.object({
  challenge: z.string().min(16).max(256),
  response: AuthenticationResponseSchema,
});

const RenameSchema = z.object({
  credential_id: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH),
  nickname: z.string().max(MAX_NICKNAME_LENGTH),
});

const DeleteSchema = z.object({
  credential_id: z.string().min(1).max(MAX_CREDENTIAL_ID_LENGTH),
});

export interface SafePasskey {
  credential_id: string;
  cose_alg: number;
  post_quantum: boolean;
  nickname: string | null;
  aaguid: string | null;
  transports: string[];
  backup_eligible: boolean;
  backup_state: boolean;
  created_at: string;
  updated_at: string;
  last_used_at: string | null;
}

function parseTransports(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t): t is string => typeof t === "string").slice(0, 8);
  } catch {
    return [];
  }
}

export function toSafePasskey(row: PasskeyRow): SafePasskey {
  return {
    credential_id: row.credential_id,
    cose_alg: row.cose_alg,
    post_quantum: isPostQuantumCoseAlg(row.cose_alg),
    nickname: row.nickname,
    aaguid: row.aaguid,
    transports: parseTransports(row.transports),
    backup_eligible: row.backup_eligible === 1,
    backup_state: row.backup_state === 1,
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_used_at: row.last_used_at,
  };
}

/**
 * Resolves WebAuthn RP ID and expected origin strictly from `request.url`.
 * Explicitly excludes `guild.coloradostartups.org` and all untrusted hosts.
 */
export function resolvePasskeyRp(request: Request): { rpId: string; expectedOrigin: string } | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  const isHttps = url.protocol === "https:";
  const isHttp = url.protocol === "http:";

  if (isHttps && (host === PRODUCTION_RP_ID || host === `www.${PRODUCTION_RP_ID}`)) {
    return { rpId: PRODUCTION_RP_ID, expectedOrigin: url.origin };
  }
  if (isHttps && host.endsWith(".workers.dev") && host.includes("coloradostartups-site-staging")) {
    return { rpId: host, expectedOrigin: url.origin };
  }
  if ((isHttp || isHttps) && (host === "localhost" || host === "127.0.0.1")) {
    return { rpId: host, expectedOrigin: url.origin };
  }
  return null;
}

async function guardMutation(
  request: Request,
  env: Env,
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

async function readOptionalOptionsBody(
  request: Request,
): Promise<{ ok: true; requirePostQuantum: boolean } | { ok: false }> {
  const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
  if (!bytes) return { ok: false };
  const text = new TextDecoder().decode(bytes).trim();
  if (!text) return { ok: true, requirePostQuantum: false };
  try {
    const raw: unknown = JSON.parse(text);
    const parsed = OptionsRequestSchema.safeParse(raw);
    if (!parsed.success) return { ok: false };
    return { ok: true, requirePostQuantum: parsed.data.require_post_quantum === true };
  } catch {
    return { ok: false };
  }
}

const textEncoder = new TextEncoder();

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("UNIQUE constraint failed") || msg.includes("PRIMARY KEY");
}

function matchesUserHandle(userHandleB64: string | null | undefined, memberId: string): boolean {
  if (!userHandleB64) return true;
  const decoded = base64UrlToBytes(userHandleB64);
  if (!decoded) return false;
  return constantTimeEqual(decoded, textEncoder.encode(memberId));
}

export async function handleRegisterOptions(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_REGISTER_OPTIONS);
  if (blocked) return blocked;

  const rp = resolvePasskeyRp(request);
  if (!rp) return json({ error: "forbidden" }, 403);

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const body = await readOptionalOptionsBody(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const existing = await listMemberPasskeys(env.DB, member.id);
  // residentKey "required" ensures enrolled passkeys work with discoverable
  // authentication (handleAuthenticateOptions sends no allowCredentials).
  // userVerification stays "preferred" pending WEB-1C UX confirmation.
  const options = createRegistrationOptions({
    rpId: rp.rpId,
    rpName: SITE_NAME,
    userId: member.id,
    userName: member.email,
    userDisplayName: member.display_name ?? member.email,
    requirePostQuantum: body.requirePostQuantum,
    residentKey: "required",
    userVerification: "preferred",
    excludeCredentialIds: existing.map((k) => k.credential_id),
  });

  await createWebAuthnChallenge(env.DB, {
    challenge: options.challenge,
    memberId: member.id,
    ceremony: "registration",
    rpId: rp.rpId,
    expectedOrigin: rp.expectedOrigin,
    requirePostQuantum: body.requirePostQuantum,
  });

  return json({ options }, 200);
}

export async function handleRegisterVerify(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_REGISTER_VERIFY);
  if (blocked) return blocked;

  const rp = resolvePasskeyRp(request);
  if (!rp) return json({ error: "forbidden" }, 403);

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return json({ error: "email_unverified" }, 403);

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = RegisterVerifySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const now = new Date();
  const challengeRow = await consumeWebAuthnChallenge(
    env.DB,
    parsed.data.challenge,
    "registration",
    now,
    member.id,
  );
  if (
    !challengeRow ||
    challengeRow.rp_id !== rp.rpId ||
    challengeRow.expected_origin !== rp.expectedOrigin
  ) {
    return json({ error: "invalid_challenge" }, 400);
  }

  const verified = await verifyRegistrationResponse({
    response: parsed.data.response as RegistrationResponseJson,
    expectedChallenge: parsed.data.challenge,
    expectedOrigin: challengeRow.expected_origin,
    expectedRpId: challengeRow.rp_id,
    requirePostQuantum: challengeRow.require_post_quantum === 1,
  });
  if (!verified.ok) {
    return json({ error: verified.code }, 400);
  }

  const nickname =
    parsed.data.nickname !== undefined
      ? singleLine(parsed.data.nickname).slice(0, MAX_NICKNAME_LENGTH) || null
      : null;

  try {
    await savePasskey(env.DB, {
      credentialId: verified.credentialId,
      memberId: member.id,
      coseAlg: verified.coseAlg,
      publicKeyCose: verified.publicKeyCose,
      signCount: verified.signCount,
      aaguid: verified.aaguid,
      transports: verified.transports,
      backupEligible: verified.backupEligible,
      backupState: verified.backupState,
      nickname,
      now,
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      return json({ error: "conflict" }, 409);
    }
    throw err;
  }

  return json(
    {
      ok: true,
      credential_id: verified.credentialId,
      cose_alg: verified.coseAlg,
      post_quantum: verified.isPostQuantum,
      nickname,
      created_at: now.toISOString(),
    },
    201,
  );
}

export async function handleAuthenticateOptions(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_AUTHENTICATE_OPTIONS);
  if (blocked) return blocked;

  const rp = resolvePasskeyRp(request);
  if (!rp) return json({ error: "forbidden" }, 403);

  const body = await readOptionalOptionsBody(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const options = createAuthenticationOptions({
    rpId: rp.rpId,
    userVerification: "preferred",
  });

  await createWebAuthnChallenge(env.DB, {
    challenge: options.challenge,
    memberId: null,
    ceremony: "authentication",
    rpId: rp.rpId,
    expectedOrigin: rp.expectedOrigin,
    requirePostQuantum: body.requirePostQuantum,
  });

  return json({ options }, 200);
}

export async function handleAuthenticateVerify(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_AUTHENTICATE_VERIFY);
  if (blocked) return blocked;

  const rp = resolvePasskeyRp(request);
  if (!rp) return json({ error: "forbidden" }, 403);

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = AuthenticateVerifySchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const now = new Date();
  const challengeRow = await consumeWebAuthnChallenge(
    env.DB,
    parsed.data.challenge,
    "authentication",
    now,
  );
  if (
    !challengeRow ||
    challengeRow.rp_id !== rp.rpId ||
    challengeRow.expected_origin !== rp.expectedOrigin
  ) {
    return json({ error: "invalid_challenge" }, 400);
  }

  const passkey = await getPasskeyById(env.DB, parsed.data.response.id);
  if (!passkey) {
    return json({ error: "invalid_credentials" }, 401);
  }

  if (!matchesUserHandle(parsed.data.response.response.userHandle, passkey.member_id)) {
    return json({ error: "invalid_credentials" }, 401);
  }

  const verified = await verifyAuthenticationResponse({
    response: parsed.data.response as AuthenticationResponseJson,
    expectedChallenge: parsed.data.challenge,
    expectedOrigin: challengeRow.expected_origin,
    expectedRpId: challengeRow.rp_id,
    storedPublicKeyCose: passkey.public_key_cose,
    storedSignCount: passkey.sign_count,
  });
  if (!verified.ok) {
    return json({ error: verified.code }, 401);
  }

  if (challengeRow.require_post_quantum === 1 && !isPostQuantumCoseAlg(passkey.cose_alg)) {
    return json({ error: "POST_QUANTUM_REQUIRED" }, 401);
  }

  const updated = await updatePasskeySignCountAtomic(
    env.DB,
    passkey.credential_id,
    verified.signCount,
    verified.backupState,
    now,
  );
  if (!updated) {
    return json({ error: "SIGN_COUNT_REPLAY" }, 401);
  }

  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(passkey.member_id)
    .first<MemberRow>();
  if (!member) {
    return json({ error: "invalid_credentials" }, 401);
  }

  const nowIso = now.toISOString();
  const session = await createMemberSession(env.DB, member.id, now);
  await env.DB.prepare("UPDATE community_members SET last_login_at = ?, updated_at = ? WHERE id = ?")
    .bind(nowIso, nowIso, member.id)
    .run();

  return jsonWithCookies(
    {
      ok: true,
      mode: "passkey",
      member: toSafeMember({ ...member, last_login_at: nowIso }),
      cose_alg: passkey.cose_alg,
      post_quantum: isPostQuantumCoseAlg(passkey.cose_alg),
    },
    200,
    buildSessionCookieHeaders(session.token),
  );
}

export async function handleList(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const rp = resolvePasskeyRp(request);
  const rows = await listMemberPasskeys(env.DB, member.id);
  return json(
    {
      passkeys: rows.map(toSafePasskey),
      rp_id: rp?.rpId ?? null,
      user_id: bytesToBase64Url(textEncoder.encode(member.id)),
    },
    200,
  );
}

export async function handleRename(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_RENAME);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = RenameSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const nickname = singleLine(parsed.data.nickname).slice(0, MAX_NICKNAME_LENGTH) || null;
  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    "UPDATE member_passkeys SET nickname = ?, updated_at = ? WHERE member_id = ? AND credential_id = ?",
  )
    .bind(nickname, nowIso, member.id, parsed.data.credential_id)
    .run();

  if ((res.meta.changes ?? 0) === 0) {
    return json({ error: "not_found" }, 404);
  }
  return json({ ok: true, credential_id: parsed.data.credential_id, nickname }, 200);
}

export async function handleDelete(request: Request, env: Env): Promise<Response> {
  const blocked = await guardMutation(request, env, ROUTE_DELETE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return json({ error: "unauthorized" }, 401);

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = DeleteSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const target = await env.DB.prepare(
    "SELECT credential_id FROM member_passkeys WHERE credential_id = ? AND member_id = ?",
  )
    .bind(parsed.data.credential_id, member.id)
    .first<{ credential_id: string }>();
  if (!target) {
    return json({ error: "not_found" }, 404);
  }

  // Atomic lockout guard inside DELETE WHERE so concurrent delete requests
  // cannot remove the last remaining sign-in method (TOCTOU safe).
  const del = await env.DB.prepare(
    `DELETE FROM member_passkeys
     WHERE credential_id = ? AND member_id = ?
       AND (
         EXISTS (
           SELECT 1 FROM community_members
           WHERE id = ? AND (password_hash IS NOT NULL OR email_verified_at IS NOT NULL)
         )
         OR EXISTS (
           SELECT 1 FROM member_oauth_identities WHERE member_id = ?
         )
         OR (
           SELECT COUNT(*) FROM member_passkeys
           WHERE member_id = ? AND credential_id != ?
         ) > 0
       )`,
  )
    .bind(target.credential_id, member.id, member.id, member.id, member.id, target.credential_id)
    .run();

  if ((del.meta.changes ?? 0) === 0) {
    return json({ error: "last_login_method" }, 409);
  }
  return json({ ok: true, deleted: target.credential_id }, 200);
}

export async function purgeExpiredWebAuthnChallenges(
  db: D1Database,
  now: Date = new Date(),
): Promise<number> {
  const res = await db
    .prepare("DELETE FROM member_webauthn_challenges WHERE expires_at <= ?")
    .bind(now.toISOString())
    .run();
  return res.meta.changes ?? 0;
}
