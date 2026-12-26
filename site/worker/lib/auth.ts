// Shared authentication, session, CSRF, token, suppression, and quest helpers
// for the unified community member backend.
//
// Security notes:
//   - Cloudflare Workers workerd WebCrypto rejects PBKDF2 iterations > 100,000.
//     Passwords use exact 100,000 iterations PBKDF2-SHA256 over an HMAC-SHA256
//     pepper pre-hash, with a 16-byte random salt and constant-time comparison.
//   - Session tokens and auth tokens are stored only as SHA-256 hex digests.
//   - Email suppressions are append-only (INSERT OR IGNORE) keyed by SHA-256.
//   - Never log raw emails, passwords, tokens, cookies, or invite URLs.

import {
  issueVerifiedMemberAssertionV1Legacy,
  issueVerifiedMemberAssertionV2,
  toDualVerifyKeyring,
  VERIFIED_SESSION_HEADER,
  verifyVerifiedMemberAssertion,
  type VerifyAssertionResult,
} from "@colorado-startups/post-quantum-encrypted-logins/federation";

import { errText } from "./errors";
import { readBodyCapped } from "./forms";
import {
  loadHmacV1Keys,
  loadMlDsa65Keyring,
  VERIFIED_SESSION_HMAC_KID_V2,
  type PqDsaEnv,
} from "./pq-crypto";
import { isPlausibleEmail, singleLine } from "./validate";

export { VERIFIED_SESSION_HEADER };

export const VERIFIED_MEMBER_ISSUER = "https://coloradostartups.org";
export const VERIFIED_MEMBER_AUDIENCES = ["leaderbeard", "perkules", "guildalf"] as const;
export type VerifiedMemberAudience = (typeof VERIFIED_MEMBER_AUDIENCES)[number];
const VERIFIED_MEMBER_AUDIENCE_SET: ReadonlySet<string> = new Set(VERIFIED_MEMBER_AUDIENCES);

export const VERIFIED_MEMBER_SCOPES = [
  "openid",
  "profile",
  "email",
  "karma:write",
  "perks:claim",
  "guild:verify",
] as const;
export type VerifiedMemberScope = (typeof VERIFIED_MEMBER_SCOPES)[number];
const VERIFIED_MEMBER_SCOPE_SET: ReadonlySet<string> = new Set(VERIFIED_MEMBER_SCOPES);

export const VERIFIED_MEMBER_TOKEN_TTL_SECONDS = 300;

export const PBKDF2_ITERATIONS = 100_000;
const PBKDF2_SALT_BYTES = 16;
const PBKDF2_HASH_BITS = 256;
const PBKDF2_HASH_BYTES = PBKDF2_HASH_BITS / 8;
const PASSWORD_HASH_VERSION = "v1";
const PASSWORD_HASH_ALG = "pbkdf2-sha256";

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_AUTH_JSON_BYTES = 16 * 1024;

export const SESSION_COOKIE_NAME = "cs_session";
export const LOGGED_IN_COOKIE_NAME = "cs_logged_in";
export const SESSION_TTL_SECONDS = 2_592_000; // 30 days
export const SESSION_LAST_SEEN_TOUCH_MS = 10 * 60 * 1000; // 10 minutes
export const AUTH_TOKEN_TTL_SECONDS = 3_600; // 1 hour

export const COMMUNITY_CONSENT_VERSION = "2026-12-23";

export const VALID_QUEST_IDS = [
  "join_community",
  "explore_regions",
  "explore_map",
  "explore_leaderboards",
  "explore_resources",
  "explore_perks",
  "explore_credit_programs",
  "explore_events",
  "join_linkedin_group",
  "connect_mcp",
  "claim_certification",
  "claim_profile",
  "karma_startups",
  "karma_investors",
  "karma_angel_investors",
  "karma_sponsors",
  "karma_mentors",
  "karma_contributors",
  "karma_economic_development",
  "founders_guild_apply",
] as const;

export type QuestId = (typeof VALID_QUEST_IDS)[number];
const VALID_QUEST_SET: ReadonlySet<string> = new Set(VALID_QUEST_IDS);

export function isValidQuestId(value: string): value is QuestId {
  return VALID_QUEST_SET.has(value);
}

export type AuthTokenPurpose = "verify_email" | "magic_login" | "password_reset";

export interface MemberRow {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string | null;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  email_verified_at: string | null;
  consent_terms_at: string | null;
  consent_privacy_at: string | null;
  consent_version: string | null;
  resend_contact_id: string | null;
  resend_sync_status: string;
  resend_synced_at: string | null;
  resend_claim_token: string | null;
  resend_claim_expires_at: string | null;
  resend_slot_owner: string | null;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface SafeMember {
  id: string;
  email: string;
  display_name: string | null;
  company: string | null;
  role: string | null;
  region: string | null;
  bio: string | null;
  website_url: string | null;
  linkedin_url: string | null;
  email_verified: boolean;
  email_verified_at: string | null;
  has_password: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface SessionMember extends MemberRow {
  token_hash: string;
  session_expires_at: string;
  session_last_seen_at?: string;
}

export function toSafeMember(row: MemberRow): SafeMember {
  return {
    id: row.id,
    email: row.email,
    display_name: row.display_name,
    company: row.company,
    role: row.role,
    region: row.region,
    bio: row.bio,
    website_url: row.website_url,
    linkedin_url: row.linkedin_url,
    email_verified: row.email_verified_at !== null,
    email_verified_at: row.email_verified_at,
    has_password: row.password_hash !== null,
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

export function normalizeEmail(raw: string): string {
  return singleLine(raw).toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= 254 && isPlausibleEmail(email);
}

export function isValidPassword(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length >= MIN_PASSWORD_LENGTH && raw.length <= MAX_PASSWORD_LENGTH;
}

/** Validates an http/https URL string as text only. Never fetches it. */
export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || raw.length > 300 || /[\s\u0000-\u001f\u007f]/.test(raw)) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replaceAll("-", "+").replaceAll("_", "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + "=".repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function generateToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

async function hmacPepperPassword(password: string, pepper: string): Promise<Uint8Array<ArrayBuffer>> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(password));
  return new Uint8Array(sig);
}

async function derivePbkdf2(
  prehash: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const keyMaterial = await crypto.subtle.importKey("raw", prehash, { name: "PBKDF2" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    keyMaterial,
    PBKDF2_HASH_BITS,
  );
  return new Uint8Array(bits);
}

/**
 * Hashes a password using HMAC-SHA256 pepper pre-hash + PBKDF2-SHA256 at
 * exact 100,000 iterations (the workerd WebCrypto ceiling) + 16-byte salt.
 * Output format: v1$pbkdf2-sha256$100000$<b64url-salt>$<b64url-hash>
 */
export async function hashPassword(
  password: string,
  pepper: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<string> {
  if (!pepper) throw new Error("PASSWORD_PEPPER is required");
  if (iterations !== PBKDF2_ITERATIONS) {
    throw new Error(`PBKDF2 iterations must equal ${PBKDF2_ITERATIONS}`);
  }
  const salt = new Uint8Array(PBKDF2_SALT_BYTES);
  crypto.getRandomValues(salt);
  const prehash = await hmacPepperPassword(password, pepper);
  const derived = await derivePbkdf2(prehash, salt, iterations);
  return `${PASSWORD_HASH_VERSION}$${PASSWORD_HASH_ALG}$${iterations}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

/**
 * Verifies a password against a versioned hash. Rejects any hash whose
 * version, algorithm, iteration count (must be exact 100,000), salt length,
 * or digest length differs from the expected format. Uses timingSafeEqual.
 */
export async function verifyPassword(
  password: string,
  storedHash: string,
  pepper: string,
): Promise<boolean> {
  if (!pepper || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 5) return false;
  const [version, alg, iterStr, saltB64, hashB64] = parts as [string, string, string, string, string];
  if (version !== PASSWORD_HASH_VERSION || alg !== PASSWORD_HASH_ALG) return false;
  if (iterStr !== String(PBKDF2_ITERATIONS)) return false;
  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations !== PBKDF2_ITERATIONS) return false;

  const salt = base64UrlToBytes(saltB64);
  const expected = base64UrlToBytes(hashB64);
  if (!salt || !expected) return false;
  if (salt.byteLength !== PBKDF2_SALT_BYTES || expected.byteLength !== PBKDF2_HASH_BYTES) return false;

  const prehash = await hmacPepperPassword(password, pepper);
  const actual = await derivePbkdf2(prehash, salt, iterations);
  if (actual.byteLength !== expected.byteLength) return false;
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
  };
  return subtle.timingSafeEqual(actual, expected);
}

/**
 * Reads and parses a JSON request body through readBodyCapped. Returns null
 * when the body exceeds `max`, breaks off mid-read, or fails JSON parsing.
 */
export async function readJsonCapped(
  request: Request,
  max: number = MAX_AUTH_JSON_BYTES,
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  const bytes = await readBodyCapped(request, max);
  if (!bytes) return { ok: false };
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes));
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

/**
 * Checks Origin and Sec-Fetch-Site headers on mutating requests.
 * Rejects cross-site, same-site-other-origin, malformed Origin, or missing
 * both headers to prevent CSRF.
 */
export function checkSameOriginCsrf(request: Request): boolean {
  let reqOrigin: string;
  try {
    reqOrigin = new URL(request.url).origin;
  } catch {
    return false;
  }

  const secFetchSite = request.headers.get("Sec-Fetch-Site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin") {
    return false;
  }

  const origin = request.headers.get("Origin")?.trim();
  if (origin) {
    try {
      return new URL(origin).origin === reqOrigin;
    } catch {
      return false;
    }
  }

  return secFetchSite === "same-origin";
}

export function buildSessionCookieHeaders(
  token: string,
  maxAgeSeconds: number = SESSION_TTL_SECONDS,
): string[] {
  return [
    `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`,
    `${LOGGED_IN_COOKIE_NAME}=1; Path=/; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`,
  ];
}

export function buildClearSessionCookieHeaders(): string[] {
  return [
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
    `${LOGGED_IN_COOKIE_NAME}=; Path=/; Secure; SameSite=Lax; Max-Age=0`,
  ];
}

export function jsonWithCookies(
  body: unknown,
  status: number,
  cookies: readonly string[],
  extra?: HeadersInit,
): Response {
  const headers = new Headers(extra);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      const value = part.slice(eq + 1).trim();
      return value.length > 0 ? value : null;
    }
  }
  return null;
}

export async function createMemberSession(
  db: D1Database,
  memberId: string,
  now: Date = new Date(),
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<{ token: string; tokenHash: string; expiresAt: string }> {
  const token = generateToken(32);
  const tokenHash = await sha256Hex(token);
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  await db
    .prepare(
      "INSERT INTO member_sessions (token_hash, member_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(tokenHash, memberId, nowIso, expiresAt, nowIso)
    .run();
  return { token, tokenHash, expiresAt };
}

export async function readSessionMember(
  db: D1Database,
  request: Request,
  now: Date = new Date(),
): Promise<SessionMember | null> {
  const rawToken = readCookie(request, SESSION_COOKIE_NAME);
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = now.toISOString();
  try {
    const row = await db
      .prepare(
        `SELECT m.*, s.token_hash AS token_hash, s.expires_at AS session_expires_at, s.last_seen_at AS session_last_seen_at
         FROM member_sessions s
         INNER JOIN community_members m ON m.id = s.member_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
      )
      .bind(tokenHash, nowIso)
      .first<SessionMember>();
    if (!row) return null;

    const lastSeenMs = row.session_last_seen_at ? Date.parse(row.session_last_seen_at) : Number.NaN;
    if (Number.isNaN(lastSeenMs) || now.getTime() - lastSeenMs >= SESSION_LAST_SEEN_TOUCH_MS) {
      try {
        if (Number.isNaN(lastSeenMs)) {
          await db
            .prepare("UPDATE member_sessions SET last_seen_at = ? WHERE token_hash = ?")
            .bind(nowIso, tokenHash)
            .run();
        } else {
          const cutoffIso = new Date(now.getTime() - SESSION_LAST_SEEN_TOUCH_MS).toISOString();
          await db
            .prepare("UPDATE member_sessions SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at <= ?")
            .bind(nowIso, tokenHash, cutoffIso)
            .run();
        }
        row.session_last_seen_at = nowIso;
      } catch (touchErr) {
        console.error("member session last_seen_at update failed:", errText(touchErr));
      }
    }

    return row;
  } catch (err) {
    console.error("member session lookup failed:", errText(err));
    return null;
  }
}

export async function revokeMemberSession(db: D1Database, tokenHash: string): Promise<number> {
  const res = await db.prepare("DELETE FROM member_sessions WHERE token_hash = ?").bind(tokenHash).run();
  return res.meta.changes ?? 0;
}

export async function revokeAllMemberSessions(db: D1Database, memberId: string): Promise<number> {
  const res = await db.prepare("DELETE FROM member_sessions WHERE member_id = ?").bind(memberId).run();
  return res.meta.changes ?? 0;
}

export async function purgeExpiredMemberSessions(db: D1Database, now: Date = new Date()): Promise<number> {
  const res = await db
    .prepare("DELETE FROM member_sessions WHERE expires_at <= ?")
    .bind(now.toISOString())
    .run();
  return res.meta.changes ?? 0;
}

export async function createAuthToken(
  db: D1Database,
  memberId: string,
  purpose: AuthTokenPurpose,
  ttlSeconds: number = AUTH_TOKEN_TTL_SECONDS,
  now: Date = new Date(),
): Promise<{ token: string; expiresAt: string }> {
  const token = generateToken(32);
  const tokenHash = await sha256Hex(token);
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  await db
    .prepare(
      "INSERT INTO member_auth_tokens (token_hash, member_id, purpose, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(tokenHash, memberId, purpose, expiresAt, nowIso)
    .run();
  return { token, expiresAt };
}

/**
 * Atomically consumes an unexpired, unused token matching the given purpose.
 * Returns null if the token is missing, expired, wrong purpose, or already used.
 */
export async function consumeAuthToken(
  db: D1Database,
  rawToken: string,
  purpose: AuthTokenPurpose,
  now: Date = new Date(),
): Promise<{ memberId: string } | null> {
  if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
  const tokenHash = await sha256Hex(rawToken);
  const nowIso = now.toISOString();
  const row = await db
    .prepare(
      `UPDATE member_auth_tokens
       SET consumed_at = ?
       WHERE token_hash = ? AND purpose = ? AND consumed_at IS NULL AND expires_at > ?
       RETURNING member_id`,
    )
    .bind(nowIso, tokenHash, purpose, nowIso)
    .first<{ member_id: string }>();
  if (!row) return null;
  return { memberId: row.member_id };
}

export async function isEmailSuppressed(db: D1Database, email: string): Promise<boolean> {
  const hash = await sha256Hex(normalizeEmail(email));
  const row = await db
    .prepare("SELECT 1 AS hit FROM email_suppressions WHERE email_sha256 = ?")
    .bind(hash)
    .first<{ hit: number }>();
  return row !== null;
}

/** Appends a suppression hash to the append-only ledger (INSERT OR IGNORE). */
export async function recordEmailSuppression(
  db: D1Database,
  email: string,
  reason: string,
  now: Date = new Date(),
): Promise<boolean> {
  const hash = await sha256Hex(normalizeEmail(email));
  const safeReason = singleLine(reason).slice(0, 64) || "opt_out";
  const res = await db
    .prepare("INSERT OR IGNORE INTO email_suppressions (email_sha256, reason, created_at) VALUES (?, ?, ?)")
    .bind(hash, safeReason, now.toISOString())
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export const EMAIL_CHANGE_TOKEN_PREFIX = "email-change:";

/**
 * Computes an HMAC-SHA256 signature binding a deferred email change to the
 * member ID, target email, and single-use verification token hash.
 */
export async function signEmailChange(
  pepper: string,
  memberId: string,
  newEmail: string,
  tokenHash: string,
): Promise<string> {
  if (!pepper) throw new Error("PASSWORD_PEPPER is required");
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(pepper),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const message = `email-change-v1:${memberId}:${normalizeEmail(newEmail)}:${tokenHash}`;
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return bytesToBase64Url(new Uint8Array(sig));
}

/** Constant-time verification of a deferred email change HMAC signature. */
export async function verifyEmailChangeSignature(
  pepper: string,
  memberId: string,
  newEmail: string,
  tokenHash: string,
  providedSig: string,
): Promise<boolean> {
  if (!pepper || !providedSig) return false;
  const expectedB64 = await signEmailChange(pepper, memberId, newEmail, tokenHash);
  const expected = base64UrlToBytes(expectedB64);
  const actual = base64UrlToBytes(providedSig);
  if (!expected || !actual || expected.byteLength !== actual.byteLength) return false;
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual(a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView): boolean;
  };
  return subtle.timingSafeEqual(actual, expected);
}

export function isVerifiedMemberAudience(value: string): value is VerifiedMemberAudience {
  return VERIFIED_MEMBER_AUDIENCE_SET.has(value);
}

/**
 * Resolves the verified-member token issuer strictly from `request.url`.
 * Maps production hosts (`coloradostartups.org` / `www.coloradostartups.org`)
 * to the canonical issuer and explicitly excludes `guild.coloradostartups.org`.
 */
export function resolveVerifiedMemberIssuer(request: Request): string | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  const isHttps = url.protocol === "https:";
  const isHttp = url.protocol === "http:";

  if (isHttps && (host === "coloradostartups.org" || host === "www.coloradostartups.org")) {
    return VERIFIED_MEMBER_ISSUER;
  }
  if (
    isHttps &&
    host.startsWith("coloradostartups-site-staging.") &&
    host.endsWith(".workers.dev")
  ) {
    return url.origin;
  }
  if ((isHttp || isHttps) && (host === "localhost" || host === "127.0.0.1")) {
    return url.origin;
  }
  return null;
}

export type IssueVerifiedMemberTokensResult =
  | {
      ok: true;
      token: string;
      tokenV2: string | null;
      tokenV1: string | null;
      version: "v2" | "v1";
      algorithm: "ML-DSA-65" | "HMAC-SHA256";
      kid: string;
      header: typeof VERIFIED_SESSION_HEADER;
      iss: string;
      aud: VerifiedMemberAudience;
      sub: string;
      emailVerified: true;
      expiresIn: number;
    }
  | {
      ok: false;
      error: "audience_not_allowed" | "email_unverified" | "invalid_scope" | "unavailable";
    };

/**
 * Dual-issues an audience-scoped ML-DSA-65 (`v2`) verified-member assertion
 * alongside a legacy `v1` HMAC-SHA256 token (when a dedicated HMAC secret is
 * configured) for Leaderbeard, Perkules, and Guildalf transitions.
 */
export async function issueVerifiedMemberTokens(
  env: PqDsaEnv,
  member: Pick<MemberRow, "id" | "email" | "display_name" | "email_verified_at">,
  opts: {
    audience: string;
    issuer?: string;
    ttlSeconds?: number;
    nowSeconds?: number;
    includeEmail?: boolean;
    includeProfile?: boolean;
    scopes?: readonly string[];
  },
): Promise<IssueVerifiedMemberTokensResult> {
  if (!isVerifiedMemberAudience(opts.audience)) {
    return { ok: false, error: "audience_not_allowed" };
  }
  if (member.email_verified_at === null) {
    return { ok: false, error: "email_unverified" };
  }

  let validatedScopes: string[] | undefined;
  if (opts.scopes !== undefined) {
    if (opts.scopes.length === 0 || opts.scopes.length > VERIFIED_MEMBER_SCOPES.length) {
      return { ok: false, error: "invalid_scope" };
    }
    const seen = new Set<string>();
    validatedScopes = [];
    for (const rawScope of opts.scopes) {
      const scope = rawScope.trim();
      if (!VERIFIED_MEMBER_SCOPE_SET.has(scope)) {
        return { ok: false, error: "invalid_scope" };
      }
      if (!seen.has(scope)) {
        seen.add(scope);
        validatedScopes.push(scope);
      }
    }
  }

  let dsaKeyring: Awaited<ReturnType<typeof loadMlDsa65Keyring>> = null;
  try {
    dsaKeyring = await loadMlDsa65Keyring(env);
  } catch {
    console.error("dsa keyring unavailable");
    return { ok: false, error: "unavailable" };
  }

  const hmacKeys = loadHmacV1Keys(env);
  const activeHmacKey =
    hmacKeys.find((entry) => entry.kid === VERIFIED_SESSION_HMAC_KID_V2) ?? hmacKeys[0] ?? null;

  if (!dsaKeyring && !activeHmacKey) {
    return { ok: false, error: "unavailable" };
  }

  const iss = opts.issuer ?? VERIFIED_MEMBER_ISSUER;
  const ttlSeconds = opts.ttlSeconds ?? VERIFIED_MEMBER_TOKEN_TTL_SECONDS;
  const jti = generateToken(16);
  const safeDisplayName =
    opts.includeProfile && member.display_name
      ? member.display_name.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, 160).trim()
      : "";
  const claimsInput = {
    sub: member.id,
    iss,
    aud: opts.audience,
    emailVerified: true,
    jti,
    ...(opts.includeEmail ? { email: member.email } : {}),
    ...(safeDisplayName ? { displayName: safeDisplayName } : {}),
    ...(validatedScopes && validatedScopes.length > 0 ? { scopes: validatedScopes } : {}),
  };
  const issueOpts = {
    ttlSeconds,
    requireEmailVerified: true,
    ...(opts.nowSeconds !== undefined ? { nowSeconds: opts.nowSeconds } : {}),
  };

  const tokenV2 = dsaKeyring
    ? await issueVerifiedMemberAssertionV2(
        claimsInput,
        { kid: dsaKeyring.active.kid, privateKey: dsaKeyring.active.privateKey },
        issueOpts,
      )
    : null;
  const tokenV1 = activeHmacKey
    ? await issueVerifiedMemberAssertionV1Legacy(claimsInput, activeHmacKey, issueOpts)
    : null;

  const primaryToken = tokenV2 ?? tokenV1!;
  const version: "v2" | "v1" = tokenV2 ? "v2" : "v1";
  const algorithm: "ML-DSA-65" | "HMAC-SHA256" = tokenV2 ? "ML-DSA-65" : "HMAC-SHA256";
  const kid = tokenV2 ? dsaKeyring!.active.kid : activeHmacKey!.kid;

  return {
    ok: true,
    token: primaryToken,
    tokenV2,
    tokenV1,
    version,
    algorithm,
    kid,
    header: VERIFIED_SESSION_HEADER,
    iss,
    aud: opts.audience,
    sub: member.id,
    emailVerified: true,
    expiresIn: ttlSeconds,
  };
}

/**
 * Verifies a `v2` (`ML-DSA-65`) or legacy `v1` (`HMAC-SHA256`) verified-member
 * assertion using configured ML-DSA-65 and dedicated HMAC keyrings.
 */
export async function verifyVerifiedMemberToken(
  env: PqDsaEnv,
  token: string,
  opts: {
    expectedAud: VerifiedMemberAudience | readonly VerifiedMemberAudience[];
    expectedIss?: string;
    expectedSub?: string;
    expectedScopes?: readonly string[];
    allowV1?: boolean;
    nowSeconds?: number;
    clockSkewSeconds?: number;
    maxLifetimeSeconds?: number;
  },
): Promise<VerifyAssertionResult> {
  let dsaKeyring: Awaited<ReturnType<typeof loadMlDsa65Keyring>> = null;
  try {
    dsaKeyring = await loadMlDsa65Keyring(env);
  } catch {
    console.error("dsa keyring unavailable");
    return {
      ok: false,
      code: "UNKNOWN_KID",
      message: "ML-DSA-65 verification keyring is misconfigured",
    };
  }
  const hmacV1Keys = loadHmacV1Keys(env);
  const dualKeyring = dsaKeyring
    ? toDualVerifyKeyring(dsaKeyring)
    : { mlDsa65Keys: [], ...(hmacV1Keys.length > 0 ? { hmacV1Keys } : {}) };

  return await verifyVerifiedMemberAssertion(token, dualKeyring, {
    expectedIss: opts.expectedIss ?? VERIFIED_MEMBER_ISSUER,
    expectedAud: opts.expectedAud,
    expectedSub: opts.expectedSub,
    expectedScopes: opts.expectedScopes,
    requireEmailVerified: true,
    allowV1: opts.allowV1 ?? true,
    ...(opts.nowSeconds !== undefined ? { nowSeconds: opts.nowSeconds } : {}),
    ...(opts.clockSkewSeconds !== undefined ? { clockSkewSeconds: opts.clockSkewSeconds } : {}),
    ...(opts.maxLifetimeSeconds !== undefined
      ? { maxLifetimeSeconds: opts.maxLifetimeSeconds }
      : {}),
  });
}
