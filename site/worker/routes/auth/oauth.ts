// OAuth 2.0 / OIDC route handlers:
//   GET  /api/auth/oauth/providers
//   GET  /api/auth/oauth/<provider>/start
//   GET  /api/auth/oauth/<provider>/callback
//   POST /api/auth/oauth/apple/callback (Apple form_post only)
//   POST /api/auth/oauth/complete
//
// Security invariants:
//   - Provider access/refresh tokens are never stored in D1 or logged.
//   - State cookies are HMAC-SHA256 signed, short-lived, HttpOnly, Secure, and
//     cleared on every callback response.
//   - Apple uses SameSite=None on cs_oauth_state for its cross-site form_post;
//     all other providers use SameSite=Lax.
//   - Existing unverified accounts with any credential or active session
//     (password, OAuth link, passkey, TOTP, or session) are never silently
//     auto-linked; credential-less imported/newsletter rows may be claimed and
//     verified by a verified-email OAuth provider.
//   - Missing or unverified provider emails route through /login/?mode=oauth-complete.

import * as z from "zod";

import {
  buildAccountUrl,
  sanitizeAccountDestination,
  type AccountTabId,
  type ClaimDirectoryId,
  type ClaimEntityKind,
} from "../../../src/components/account/account-tabs";
import { sanitizeReturnPath } from "../../../src/lib/auth/return-path";
import { recordVerifiedQuest } from "../quests";
import { resolveAiClientId, type OAuthProviderId } from "../../../src/lib/auth/oauth-catalog";
import {
  buildSessionCookieHeaders,
  checkSameOriginCsrf,
  COMMUNITY_CONSENT_VERSION,
  createAuthToken,
  createMemberSession,
  generateToken,
  isEmailSuppressed,
  isValidEmail,
  jsonWithCookies,
  MAX_AUTH_JSON_BYTES,
  normalizeEmail,
  readCookie,
  readJsonCapped,
  readSessionMember,
  toSafeMember,
  type MemberRow,
} from "../../lib/auth";
import { FIELD_LIMITS, SITE_ORIGIN } from "../../lib/config";
import { errText } from "../../lib/errors";
import { json, readBodyCapped } from "../../lib/forms";
import {
  BLUESKY_ISSUER,
  buildAuthorizeUrl,
  buildBlueskyClientMetadata,
  createPkce,
  exchangeAndFetchProfile,
  getOAuthSigningSecret,
  isProviderConfigured,
  listConfiguredProviders,
  signPayload,
  startBlueskyPar,
  timingSafeStringEqual,
  verifySignedPayload,
  type DpopPrivateJwk,
} from "../../lib/oauth";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { buildVerifyEmail, sendResendEmail } from "../../lib/resend";
import { singleLine } from "../../lib/validate";

async function recordLinkedInQuestSafe(db: D1Database, memberId: string, nowIso: string): Promise<void> {
  try {
    await recordVerifiedQuest(db, memberId, "join_linkedin_group", nowIso);
  } catch (err) {
    console.error("oauth linkedin quest backfill failed:", errText(err));
  }
}

export const OAUTH_STATE_COOKIE = "cs_oauth_state";
export const OAUTH_PENDING_COOKIE = "cs_oauth_pending";
const OAUTH_COOKIE_PATH = "/api/auth/oauth/";
const OAUTH_STATE_TTL_SECONDS = 600; // 10 minutes
const OAUTH_PENDING_TTL_SECONDS = 600; // 10 minutes
const APPLE_ORIGIN = "https://appleid.apple.com";

type OAuthIntent = "login" | "signup" | "link";

interface OAuthStatePayload {
  v: 1;
  provider: OAuthProviderId;
  state: string;
  codeVerifier: string;
  nonce: string;
  intent: OAuthIntent;
  aiClient: string | null;
  linkMemberId: string | null;
  tab?: AccountTabId | null;
  claim?: ClaimDirectoryId | null;
  target?: string | null;
  entity_kind?: ClaimEntityKind | null;
  next?: string | null;
  dpopKey?: DpopPrivateJwk | null;
  dpopNonce?: string | null;
  exp: number;
}

function buildOAuthAccountRedirect(
  statePayload: OAuthStatePayload,
  extra: Record<string, string | null | undefined> = {},
): string {
  const safeNext = sanitizeReturnPath(statePayload.next);
  if (safeNext) {
    if (extra.ai_client) {
      const parsed = new URL(safeNext, SITE_ORIGIN);
      if (parsed.pathname.startsWith("/account/")) {
        parsed.searchParams.set("ai_client", extra.ai_client);
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
    }
    return safeNext;
  }
  return buildAccountUrl(sanitizeAccountDestination(statePayload), extra);
}

interface OAuthPendingPayload {
  v: 1;
  provider: OAuthProviderId;
  subject: string;
  username: string | null;
  displayName: string | null;
  email: string | null;
  aiClient: string | null;
  tab?: AccountTabId | null;
  claim?: ClaimDirectoryId | null;
  target?: string | null;
  entity_kind?: ClaimEntityKind | null;
  next?: string | null;
  exp: number;
}

function buildOAuthCookie(name: string, value: string, maxAgeSeconds: number, sameSite: "Lax" | "None"): string {
  return `${name}=${value}; Path=${OAUTH_COOKIE_PATH}; HttpOnly; Secure; SameSite=${sameSite}; Max-Age=${maxAgeSeconds}`;
}

function clearStateCookie(provider: OAuthProviderId): string {
  return buildOAuthCookie(OAUTH_STATE_COOKIE, "", 0, provider === "apple" ? "None" : "Lax");
}

function clearPendingCookie(): string {
  return buildOAuthCookie(OAUTH_PENDING_COOKIE, "", 0, "Lax");
}

function redirectWithCookies(location: string, status: 302 | 303, cookies: readonly string[] = []): Response {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
  });
  for (const cookie of cookies) {
    headers.append("Set-Cookie", cookie);
  }
  return new Response(null, { status, headers });
}

function callbackUrlFor(request: Request, provider: OAuthProviderId): string {
  const origin = new URL(request.url).origin;
  return `${origin}/api/auth/oauth/${provider}/callback`;
}

function parseIntent(raw: string | null): OAuthIntent {
  if (raw === "signup" || raw === "link") return raw;
  return "login";
}

function buildLinkRedirect(returnTo: string | null, provider: OAuthProviderId): string {
  const safeReturn = sanitizeReturnPath(returnTo);
  if (!safeReturn) {
    return `/account/?linked=${encodeURIComponent(provider)}`;
  }
  const parsed = new URL(safeReturn, "https://coloradostartups.org");
  parsed.searchParams.set("linked", provider);
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

function oauthErrorRedirect(
  provider: OAuthProviderId,
  errorCode: string,
  intent: OAuthIntent = "login",
  clearCookies: readonly string[] = [],
  next: string | null = null,
): Response {
  const base = intent === "link" ? "/account/" : "/login/";
  const params = new URLSearchParams({ oauth_error: errorCode, provider });
  if (intent !== "link" && next) params.set("next", next);
  return redirectWithCookies(`${base}?${params.toString()}`, 303, clearCookies);
}

/** GET /api/auth/oauth/providers */
export async function handleProviders(_request: Request, env: Env): Promise<Response> {
  return json({ providers: listConfiguredProviders(env) }, 200, {
    "Cache-Control": "public, max-age=60",
  });
}

/** GET /api/auth/oauth/bluesky/client-metadata.json */
export async function handleBlueskyClientMetadata(request: Request): Promise<Response> {
  const origin = new URL(request.url).origin;
  return new Response(JSON.stringify(buildBlueskyClientMetadata(origin)), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

/** GET /api/auth/oauth/<provider>/start */
export async function handleStart(provider: OAuthProviderId, request: Request, env: Env): Promise<Response> {
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, "/api/auth/oauth/start"))) {
    return oauthErrorRedirect(provider, "rate-limit");
  }

  const url = new URL(request.url);
  const intent = parseIntent(url.searchParams.get("intent"));
  const rawClient = url.searchParams.get("client")?.trim() ?? "";
  const aiClient = resolveAiClientId(rawClient);
  const dest = sanitizeAccountDestination({
    tab: url.searchParams.get("tab"),
    claim: url.searchParams.get("claim"),
    target: url.searchParams.get("target"),
    entity_kind: url.searchParams.get("entity_kind"),
  });
  const { tab, claim, target, entity_kind } = dest;
  const next = sanitizeReturnPath(url.searchParams.get("next"));

  let linkMemberId: string | null = null;
  if (intent === "link") {
    const member = await readSessionMember(env.DB, request);
    if (!member) {
      return oauthErrorRedirect(provider, "session_required", "login", [], next);
    }
    linkMemberId = member.id;
  }

  const signingSecret = getOAuthSigningSecret(env);
  if (!signingSecret || !isProviderConfigured(provider, env)) {
    return oauthErrorRedirect(provider, "provider_unavailable", intent, [], next);
  }

  const state = generateToken(24);
  const nonce = generateToken(24);
  const { codeVerifier, codeChallenge } = await createPkce();
  const nowSec = Math.floor(Date.now() / 1000);

  let authorizeUrl: string;
  let dpopKey: DpopPrivateJwk | null = null;
  let dpopNonce: string | null = null;
  const redirectUri = callbackUrlFor(request, provider);
  if (provider === "bluesky") {
    try {
      const par = await startBlueskyPar({
        origin: url.origin,
        redirectUri,
        state,
        codeChallenge,
      });
      authorizeUrl = par.authorizeUrl;
      dpopKey = par.dpopKey;
      dpopNonce = par.dpopNonce;
    } catch (err) {
      console.error("bluesky PAR start failed:", errText(err));
      return oauthErrorRedirect(provider, "exchange_failed", intent, [], next);
    }
  } else {
    authorizeUrl = buildAuthorizeUrl(provider, env, {
      redirectUri,
      state,
      codeChallenge,
      nonce,
    });
  }

  const statePayload: OAuthStatePayload = {
    v: 1,
    provider,
    state,
    codeVerifier,
    nonce,
    intent,
    aiClient,
    linkMemberId,
    tab,
    claim,
    target,
    entity_kind,
    next,
    ...(dpopKey ? { dpopKey, dpopNonce } : {}),
    exp: nowSec + OAUTH_STATE_TTL_SECONDS,
  };
  const signedState = await signPayload(signingSecret, statePayload);
  const sameSite = provider === "apple" ? "None" : "Lax";

  return redirectWithCookies(authorizeUrl, 302, [
    buildOAuthCookie(OAUTH_STATE_COOKIE, signedState, OAUTH_STATE_TTL_SECONDS, sameSite),
  ]);
}

interface CallbackParams {
  code: string | null;
  state: string | null;
  error: string | null;
  iss: string | null;
  appleUser: string | null;
}

async function readCallbackParams(provider: OAuthProviderId, request: Request): Promise<CallbackParams | null> {
  if (request.method === "POST") {
    if (provider !== "apple") return null;
    const origin = request.headers.get("Origin")?.trim();
    if (origin && origin !== APPLE_ORIGIN) {
      return null;
    }
    const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
    if (!bytes) return null;
    const params = new URLSearchParams(new TextDecoder().decode(bytes));
    return {
      code: params.get("code"),
      state: params.get("state"),
      error: params.get("error"),
      iss: null,
      appleUser: params.get("user"),
    };
  }

  const url = new URL(request.url);
  const issValues = url.searchParams.getAll("iss");
  return {
    code: url.searchParams.get("code"),
    state: url.searchParams.get("state"),
    error: url.searchParams.get("error"),
    iss: issValues.length === 1 ? issValues[0] ?? null : null,
    appleUser: null,
  };
}

/** GET /api/auth/oauth/<provider>/callback and POST /api/auth/oauth/apple/callback */
export async function handleCallback(
  provider: OAuthProviderId,
  request: Request,
  env: Env,
  _ctx: ExecutionContext,
): Promise<Response> {
  const clearState = clearStateCookie(provider);
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, "/api/auth/oauth/callback"))) {
    return oauthErrorRedirect(provider, "rate-limit", "login", [clearState]);
  }

  const signingSecret = getOAuthSigningSecret(env);
  if (!signingSecret || !isProviderConfigured(provider, env)) {
    return oauthErrorRedirect(provider, "provider_unavailable", "login", [clearState]);
  }

  const rawStateCookie = readCookie(request, OAUTH_STATE_COOKIE);
  const statePayload = await verifySignedPayload<OAuthStatePayload>(signingSecret, rawStateCookie);
  const now = new Date();
  const nowSec = Math.floor(now.getTime() / 1000);
  const nowIso = now.toISOString();

  const stateValid =
    statePayload !== null &&
    statePayload.v === 1 &&
    statePayload.provider === provider &&
    typeof statePayload.state === "string" &&
    typeof statePayload.codeVerifier === "string" &&
    typeof statePayload.nonce === "string" &&
    typeof statePayload.exp === "number" &&
    statePayload.exp > nowSec;

  const intent: OAuthIntent = stateValid ? statePayload.intent : "login";
  const safeNext = stateValid ? sanitizeReturnPath(statePayload.next) : null;

  const params = await readCallbackParams(provider, request);
  if (!params) {
    return oauthErrorRedirect(provider, "state_invalid", intent, [clearState], safeNext);
  }

  if (params.error) {
    return oauthErrorRedirect(provider, "access_denied", intent, [clearState], safeNext);
  }

  if (!stateValid || !params.state || !params.code || !timingSafeStringEqual(statePayload.state, params.state)) {
    return oauthErrorRedirect(provider, "state_invalid", intent, [clearState], safeNext);
  }

  if (provider === "bluesky" && params.iss !== BLUESKY_ISSUER) {
    return oauthErrorRedirect(provider, "state_invalid", intent, [clearState], safeNext);
  }

  let profile;
  try {
    profile = await exchangeAndFetchProfile(provider, env, {
      code: params.code,
      redirectUri: callbackUrlFor(request, provider),
      codeVerifier: statePayload.codeVerifier,
      nonce: statePayload.nonce,
      appleUserJson: params.appleUser,
      origin: new URL(request.url).origin,
      dpopKey: statePayload.dpopKey,
      dpopNonce: statePayload.dpopNonce,
      now,
    });
  } catch (err) {
    console.error(`oauth exchange failed (${provider}):`, errText(err));
    return oauthErrorRedirect(provider, "exchange_failed", intent, [clearState]);
  }

  const aiClient = resolveAiClientId(statePayload.aiClient);

  // 1. Existing identity link for this (provider, subject).
  const existingLink = await env.DB.prepare(
    "SELECT id, member_id FROM member_oauth_identities WHERE provider = ? AND provider_subject = ?",
  )
    .bind(provider, profile.subject)
    .first<{ id: string; member_id: string }>();

  if (existingLink) {
    if (intent === "link") {
      if (existingLink.member_id !== statePayload.linkMemberId) {
        return oauthErrorRedirect(provider, "already_linked", "link", [clearState]);
      }
      await env.DB.prepare(
        "UPDATE member_oauth_identities SET provider_username = COALESCE(?, provider_username), provider_email = COALESCE(?, provider_email), email_verified = ?, ai_client_id = COALESCE(?, ai_client_id), updated_at = ?, last_used_at = ? WHERE id = ?",
      )
        .bind(profile.username, profile.email, profile.emailVerified ? 1 : 0, aiClient, nowIso, nowIso, existingLink.id)
        .run();
      if (provider === "linkedin") {
        await recordLinkedInQuestSafe(env.DB, existingLink.member_id, nowIso);
      }
      return redirectWithCookies(buildLinkRedirect(statePayload.returnTo, provider), 303, [clearState]);
    }

    await env.DB.batch([
      env.DB.prepare(
        "UPDATE member_oauth_identities SET provider_username = COALESCE(?, provider_username), provider_email = COALESCE(?, provider_email), email_verified = ?, ai_client_id = COALESCE(?, ai_client_id), updated_at = ?, last_used_at = ? WHERE id = ?",
      ).bind(profile.username, profile.email, profile.emailVerified ? 1 : 0, aiClient, nowIso, nowIso, existingLink.id),
      env.DB.prepare("UPDATE community_members SET last_login_at = ?, updated_at = ? WHERE id = ?").bind(
        nowIso,
        nowIso,
        existingLink.member_id,
      ),
    ]);
    if (provider === "linkedin") {
      await recordLinkedInQuestSafe(env.DB, existingLink.member_id, nowIso);
    }
    const session = await createMemberSession(env.DB, existingLink.member_id, now);
    const dest = buildOAuthAccountRedirect(statePayload, { ai_client: aiClient });
    return redirectWithCookies(dest, 303, [clearState, ...buildSessionCookieHeaders(session.token)]);
  }

  // 2. Explicit account linking flow from /account/.
  if (intent === "link") {
    if (!statePayload.linkMemberId) {
      return oauthErrorRedirect(provider, "session_required", "login", [clearState]);
    }
    const targetMember = await env.DB.prepare("SELECT id FROM community_members WHERE id = ?")
      .bind(statePayload.linkMemberId)
      .first<{ id: string }>();
    if (!targetMember) {
      return oauthErrorRedirect(provider, "session_required", "login", [clearState]);
    }

    const identityId = crypto.randomUUID();
    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO member_oauth_identities
             (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, ai_client_id, created_at, updated_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          identityId,
          targetMember.id,
          provider,
          profile.subject,
          profile.username,
          profile.email,
          profile.emailVerified ? 1 : 0,
          aiClient,
          nowIso,
          nowIso,
          nowIso,
        ),
        env.DB.prepare(
          "INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at) VALUES (?, ?, ?, ?)",
        ).bind(targetMember.id, `oauth_${provider}`, aiClient, nowIso),
      ]);
    } catch (err) {
      const msg = errText(err);
      if (/UNIQUE constraint/i.test(msg)) {
        return oauthErrorRedirect(provider, "already_linked", "link", [clearState]);
      }
      console.error(`oauth link failed (${provider}):`, msg);
      return oauthErrorRedirect(provider, "exchange_failed", "link", [clearState]);
    }
    if (provider === "linkedin") {
      await recordLinkedInQuestSafe(env.DB, targetMember.id, nowIso);
    }
    return redirectWithCookies(buildLinkRedirect(statePayload.returnTo, provider), 303, [clearState]);
  }

  // 3. Verified email login / signup / safe auto-link.
  if (profile.email && profile.emailVerified) {
    const email = normalizeEmail(profile.email);
    const existingMember = await env.DB.prepare(
      "SELECT id, password_hash, email_verified_at FROM community_members WHERE email = ?",
    )
      .bind(email)
      .first<{ id: string; password_hash: string | null; email_verified_at: string | null }>();

    if (existingMember) {
      // Pre-hijacking defense: never auto-link an OAuth identity onto any
      // unverified existing account that already has a credential or session
      // (password, OAuth link, passkey, TOTP, or active session). Credential-less
      // imported/newsletter rows can be safely claimed and verified in one
      // atomic D1 batch transaction so any error or UNIQUE collision rolls back
      // cleanly with zero partial state.
      const identityId = crypto.randomUUID();
      if (existingMember.email_verified_at === null) {
        let results: D1Result[];
        try {
          results = await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO member_oauth_identities
                 (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, ai_client_id, created_at, updated_at, last_used_at)
               SELECT ?, id, ?, ?, ?, ?, 1, ?, ?, ?, ?
               FROM community_members
               WHERE id = ?
                 AND email_verified_at IS NULL
                 AND password_hash IS NULL
                 AND NOT EXISTS (SELECT 1 FROM member_oauth_identities WHERE member_id = ?)
                 AND NOT EXISTS (SELECT 1 FROM member_passkeys WHERE member_id = ?)
                 AND NOT EXISTS (SELECT 1 FROM member_totp_factors WHERE member_id = ?)
                 AND NOT EXISTS (SELECT 1 FROM member_sessions WHERE member_id = ?)`,
            ).bind(
              identityId,
              provider,
              profile.subject,
              profile.username,
              email,
              aiClient,
              nowIso,
              nowIso,
              nowIso,
              existingMember.id,
              existingMember.id,
              existingMember.id,
              existingMember.id,
              existingMember.id,
            ),
            env.DB.prepare(
              `DELETE FROM member_auth_tokens
               WHERE member_id = ?
                 AND EXISTS (SELECT 1 FROM member_oauth_identities WHERE id = ?)`,
            ).bind(existingMember.id, identityId),
            env.DB.prepare(
              `UPDATE community_members
               SET email_verified_at = ?,
                   display_name = COALESCE(display_name, ?),
                   consent_terms_at = COALESCE(consent_terms_at, ?),
                   consent_privacy_at = COALESCE(consent_privacy_at, ?),
                   consent_version = COALESCE(consent_version, ?),
                   last_login_at = ?,
                   updated_at = ?
               WHERE id = ?
                 AND email_verified_at IS NULL
                 AND EXISTS (SELECT 1 FROM member_oauth_identities WHERE id = ?)`,
            ).bind(
              nowIso,
              profile.displayName,
              nowIso,
              nowIso,
              COMMUNITY_CONSENT_VERSION,
              nowIso,
              nowIso,
              existingMember.id,
              identityId,
            ),
            env.DB.prepare(
              `INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at)
               SELECT ?, ?, ?, ?
               WHERE EXISTS (SELECT 1 FROM member_oauth_identities WHERE id = ?)`,
            ).bind(existingMember.id, `oauth_${provider}`, aiClient, nowIso, identityId),
            env.DB.prepare(
              `INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at)
               SELECT ?, 'join_community', ?
               WHERE EXISTS (SELECT 1 FROM member_oauth_identities WHERE id = ?)`,
            ).bind(existingMember.id, nowIso, identityId),
          ]);
        } catch (err) {
          console.error(`oauth claim failed (${provider}):`, errText(err));
          return oauthErrorRedirect(provider, "exchange_failed", "login", [clearState]);
        }
        if ((results[0]?.meta.changes ?? 0) === 0) {
          return oauthErrorRedirect(provider, "verify_existing_account", "login", [clearState]);
        }
      } else {
        try {
          await env.DB.batch([
            env.DB.prepare(
              `INSERT INTO member_oauth_identities
                 (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, ai_client_id, created_at, updated_at, last_used_at)
               VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
            ).bind(
              identityId,
              existingMember.id,
              provider,
              profile.subject,
              profile.username,
              email,
              aiClient,
              nowIso,
              nowIso,
              nowIso,
            ),
            env.DB.prepare(
              "UPDATE community_members SET last_login_at = ?, updated_at = ? WHERE id = ?",
            ).bind(nowIso, nowIso, existingMember.id),
            env.DB.prepare(
              "INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at) VALUES (?, ?, ?, ?)",
            ).bind(existingMember.id, `oauth_${provider}`, aiClient, nowIso),
            env.DB.prepare(
              "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'join_community', ?)",
            ).bind(existingMember.id, nowIso),
          ]);
        } catch (err) {
          console.error(`oauth auto-link failed (${provider}):`, errText(err));
          return oauthErrorRedirect(provider, "exchange_failed", "login", [clearState]);
        }
      }

      if (provider === "linkedin") {
        await recordLinkedInQuestSafe(env.DB, existingMember.id, nowIso);
      }
      const session = await createMemberSession(env.DB, existingMember.id, now);
      const dest = buildOAuthAccountRedirect(statePayload, { ai_client: aiClient });
      return redirectWithCookies(dest, 303, [clearState, ...buildSessionCookieHeaders(session.token)]);
    }

    const suppressed = await isEmailSuppressed(env.DB, email);
    const memberId = crypto.randomUUID();
    const identityId = crypto.randomUUID();
    const syncStatus = suppressed ? "suppressed" : "pending";

    try {
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO community_members
             (id, email, password_hash, display_name, email_verified_at, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at, last_login_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          memberId,
          email,
          profile.displayName,
          nowIso,
          nowIso,
          nowIso,
          COMMUNITY_CONSENT_VERSION,
          syncStatus,
          nowIso,
          nowIso,
          nowIso,
        ),
        env.DB.prepare(
          `INSERT INTO member_preferences
             (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
           VALUES (?, 0, 0, 0, 'private', ?)`,
        ).bind(memberId, nowIso),
        env.DB.prepare(
          "INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at) VALUES (?, ?, ?, ?)",
        ).bind(memberId, `oauth_${provider}`, aiClient, nowIso),
        env.DB.prepare(
          `INSERT INTO member_oauth_identities
             (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, ai_client_id, created_at, updated_at, last_used_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        ).bind(identityId, memberId, provider, profile.subject, profile.username, email, aiClient, nowIso, nowIso, nowIso),
        env.DB.prepare(
          "INSERT OR IGNORE INTO member_quests (member_id, quest_id, completed_at) VALUES (?, 'join_community', ?)",
        ).bind(memberId, nowIso),
      ]);
    } catch (err) {
      console.error(`oauth signup failed (${provider}):`, errText(err));
      return oauthErrorRedirect(provider, "exchange_failed", "login", [clearState]);
    }

    if (provider === "linkedin") {
      await recordLinkedInQuestSafe(env.DB, memberId, nowIso);
    }
    const session = await createMemberSession(env.DB, memberId, now);
    const dest = buildOAuthAccountRedirect(statePayload, {
      welcome: "oauth",
      provider,
      ai_client: aiClient,
    });
    return redirectWithCookies(dest, 303, [
      clearState,
      ...buildSessionCookieHeaders(session.token),
    ]);
  }

  // 4. Provider omitted email or returned an unverified email: require explicit
  // email + consent completion on /login/?mode=oauth-complete.
  const completeDest = sanitizeAccountDestination(statePayload);
  const pendingPayload: OAuthPendingPayload = {
    v: 1,
    provider,
    subject: profile.subject,
    username: profile.username,
    displayName: profile.displayName,
    email: profile.email,
    aiClient,
    tab: completeDest.tab,
    claim: completeDest.claim,
    target: completeDest.target,
    entity_kind: completeDest.entity_kind,
    next: safeNext,
    exp: nowSec + OAUTH_PENDING_TTL_SECONDS,
  };
  const signedPending = await signPayload(signingSecret, pendingPayload);
  const completeParams = new URLSearchParams({ mode: "oauth-complete", provider });
  if (completeDest.tab) completeParams.set("tab", completeDest.tab);
  if (completeDest.claim) {
    completeParams.set("claim", completeDest.claim);
    if (completeDest.target) completeParams.set("target", completeDest.target);
    if (completeDest.entity_kind) completeParams.set("entity_kind", completeDest.entity_kind);
  }
  if (safeNext) completeParams.set("next", safeNext);
  return redirectWithCookies(`/login/?${completeParams.toString()}`, 303, [
    clearState,
    buildOAuthCookie(OAUTH_PENDING_COOKIE, signedPending, OAUTH_PENDING_TTL_SECONDS, "Lax"),
  ]);
}

const CompleteSchema = z.object({
  email: z.string().min(1).max(FIELD_LIMITS.email),
  display_name: z.string().max(FIELD_LIMITS.name).optional(),
  newsletter_opt_in: z.boolean().optional(),
  consent_code_of_conduct: z.literal(true),
  consent_terms: z.literal(true),
  consent_privacy: z.literal(true),
});

/** POST /api/auth/oauth/complete */
export async function handleComplete(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!checkSameOriginCsrf(request)) {
    return json({ error: "forbidden" }, 403);
  }
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, "/api/auth/oauth/complete"))) {
    return json({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const signingSecret = getOAuthSigningSecret(env);
  if (!signingSecret) {
    return json({ error: "unavailable" }, 503);
  }

  const pending = await verifySignedPayload<OAuthPendingPayload>(
    signingSecret,
    readCookie(request, OAUTH_PENDING_COOKIE),
  );
  const now = new Date();
  const nowSec = Math.floor(now.getTime() / 1000);
  if (!pending || pending.v !== 1 || pending.exp <= nowSec) {
    return jsonWithCookies({ error: "invalid_token" }, 400, [clearPendingCookie()]);
  }

  const body = await readJsonCapped(request);
  if (!body.ok) return json({ error: "invalid" }, 400);

  const parsed = CompleteSchema.safeParse(body.data);
  if (!parsed.success) return json({ error: "invalid" }, 400);

  const email = normalizeEmail(parsed.data.email);
  if (!isValidEmail(email)) return json({ error: "invalid" }, 400);

  const existingEmail = await env.DB.prepare("SELECT id FROM community_members WHERE email = ?")
    .bind(email)
    .first<{ id: string }>();
  if (existingEmail) {
    return json({ error: "conflict" }, 409);
  }

  const existingLink = await env.DB.prepare(
    "SELECT id FROM member_oauth_identities WHERE provider = ? AND provider_subject = ?",
  )
    .bind(pending.provider, pending.subject)
    .first<{ id: string }>();
  if (existingLink) {
    return jsonWithCookies({ error: "conflict" }, 409, [clearPendingCookie()]);
  }

  const displayName =
    (parsed.data.display_name ? singleLine(parsed.data.display_name) : "") || pending.displayName || null;
  const suppressed = await isEmailSuppressed(env.DB, email);
  const marketingOptIn = parsed.data.newsletter_opt_in === true && !suppressed;
  const initialSyncStatus = suppressed ? "suppressed" : "pending";
  const nowIso = now.toISOString();
  const memberId = crypto.randomUUID();
  const identityId = crypto.randomUUID();
  const aiClient = resolveAiClientId(pending.aiClient);
  const safeNext = sanitizeReturnPath(pending.next);

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO community_members
           (id, email, password_hash, display_name, email_verified_at, consent_terms_at, consent_privacy_at, consent_version, resend_sync_status, created_at, updated_at, last_login_at)
         VALUES (?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        memberId,
        email,
        displayName,
        nowIso,
        nowIso,
        COMMUNITY_CONSENT_VERSION,
        initialSyncStatus,
        nowIso,
        nowIso,
        nowIso,
      ),
      env.DB.prepare(
        `INSERT INTO member_preferences
           (member_id, newsletter_opt_in, product_updates_opt_in, events_opt_in, profile_visibility, updated_at)
         VALUES (?, ?, 0, 0, 'private', ?)`,
      ).bind(memberId, marketingOptIn ? 1 : 0, nowIso),
      env.DB.prepare(
        "INSERT OR IGNORE INTO member_sources (member_id, source_channel, source_detail, recorded_at) VALUES (?, ?, ?, ?)",
      ).bind(memberId, `oauth_${pending.provider}`, aiClient, nowIso),
      env.DB.prepare(
        `INSERT INTO member_oauth_identities
           (id, member_id, provider, provider_subject, provider_username, provider_email, email_verified, ai_client_id, created_at, updated_at, last_used_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      ).bind(identityId, memberId, pending.provider, pending.subject, pending.username, email, aiClient, nowIso, nowIso, nowIso),
    ]);
  } catch (err) {
    const msg = errText(err);
    if (/UNIQUE constraint/i.test(msg)) {
      return json({ error: "conflict" }, 409);
    }
    console.error("oauth complete failed:", msg);
    return json({ error: "unavailable" }, 503);
  }

  if (env.RESEND_API_KEY) {
    try {
      const verify = await createAuthToken(env.DB, memberId, "verify_email", undefined, now);
      const verifyUrl = buildAccountUrl(
        sanitizeAccountDestination(pending),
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
      console.error("oauth complete verify email setup failed:", errText(err));
    }
  }

  const session = await createMemberSession(env.DB, memberId, now);
  const member = await env.DB.prepare("SELECT * FROM community_members WHERE id = ?")
    .bind(memberId)
    .first<MemberRow>();

  return jsonWithCookies(
    {
      ok: true,
      member: member ? toSafeMember(member) : { id: memberId, email, display_name: displayName, email_verified: false },
      ...(aiClient ? { ai_client: aiClient } : {}),
      ...(safeNext ? { next: safeNext } : {}),
    },
    201,
    [clearPendingCookie(), ...buildSessionCookieHeaders(session.token)],
  );
}
