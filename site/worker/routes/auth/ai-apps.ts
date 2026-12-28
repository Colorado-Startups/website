// Opt-in MCP pairing-code & connected AI-apps Worker API (WEB-2A):
//   GET  /api/auth/ai-apps/catalog
//   GET  /api/auth/ai-apps/grants
//   POST /api/auth/ai-apps/pairing/create
//   POST /api/auth/ai-apps/pairing/redeem
//   POST /api/auth/ai-apps/token/refresh
//   POST /api/auth/ai-apps/grants/revoke
//   POST /api/auth/ai-apps/token/revoke
//
// Backed by @colorado-startups/post-quantum-encrypted-logins/ai-connectors
// and D1 migration 2200_member_ai_connections.sql.
//
// Security invariants:
//   - Browser-session mutations (/pairing/create, /grants/revoke) enforce
//     same-origin CSRF checks, per-IP and per-member AUTH_RATE_LIMIT, capped
//     body reads, and strict Zod validation.
//   - All 5 public read-only /mcp* endpoints stay completely open and keyless.
//   - Pairing codes and local access/refresh tokens are stored exclusively as
//     SHA-256 digests in D1. Raw third-party OAuth tokens and IPs are never stored.
//   - Responses containing codes or tokens set Cache-Control: no-store.

import {
  createPairingCode,
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_AI_CONNECTOR_SCOPES,
  DEFAULT_PAIRING_CODE_TTL_SECONDS,
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  listAiClients,
  listMemberAiGrants,
  MAX_PAIRING_CODE_TTL_SECONDS,
  MIN_PAIRING_CODE_TTL_SECONDS,
  redeemPairingCode,
  refreshAiClientGrant,
  revokeMemberAiGrant,
  revokeTokenByValue,
  type AiClientMeta,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import * as z from "zod";

import { isOAuthProviderId } from "../../../src/lib/auth/oauth-catalog";
import { MAX_AUTH_JSON_BYTES, readJsonCapped, readSessionMember } from "../../lib/auth";
import { errText } from "../../lib/errors";
import { json, readBodyCapped } from "../../lib/forms";
import { guardAuthMutation, guardMemberRateLimit } from "../../lib/mfa";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { recordConnectMcpQuest } from "../quests";

const ROUTE_PAIRING_CREATE = "/api/auth/ai-apps/pairing/create";
const ROUTE_PAIRING_REDEEM = "/api/auth/ai-apps/pairing/redeem";
const ROUTE_TOKEN_REFRESH = "/api/auth/ai-apps/token/refresh";
const ROUTE_GRANTS_REVOKE = "/api/auth/ai-apps/grants/revoke";
const ROUTE_TOKEN_REVOKE = "/api/auth/ai-apps/token/revoke";

export const AI_GRANT_RETENTION_DAYS = 30;
const DAY_MS = 86_400_000;

const NO_STORE_HEADERS: HeadersInit = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const PUBLIC_POST_CORS_HEADERS: HeadersInit = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

const textDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const CreatePairingSchema = z.object({
  ai_client_id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(80).optional(),
  scopes: z.array(z.string().trim().min(1).max(64)).min(1).max(8).optional(),
  ttl_seconds: z.number().int().min(MIN_PAIRING_CODE_TTL_SECONDS).max(MAX_PAIRING_CODE_TTL_SECONDS).optional(),
});

const RedeemPairingSchema = z.object({
  pairing_code: z.string().trim().min(8).max(40),
  ai_client_id: z.string().trim().min(1).max(64).optional(),
  label: z.string().trim().min(1).max(80).optional(),
});

const RefreshTokenSchema = z.object({
  refresh_token: z.string().trim().min(16).max(256),
  client_id: z.string().trim().min(1).max(512).optional(),
  scope: z.string().trim().min(1).max(256).optional(),
});

const RevokeGrantSchema = z.union([
  z.object({ revoke_all: z.literal(true) }),
  z.object({ grant_id: z.string().trim().min(1).max(128) }),
  z.object({ ai_client_id: z.string().trim().min(1).max(64) }),
]);

const RevokeTokenSchema = z.object({
  token: z.string().trim().min(1).max(256).optional(),
  client_id: z.string().trim().min(1).max(512).optional(),
});

function jsonNoStore(body: unknown, status: number, extra: HeadersInit = {}): Response {
  const res = json(body, status);
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) headers.set(k, v);
  for (const [k, v] of new Headers(extra).entries()) headers.set(k, v);
  return new Response(res.body, { status: res.status, headers });
}

function jsonPublicNoStore(body: unknown, status: number, extra: HeadersInit = {}): Response {
  const headers = new Headers(PUBLIC_POST_CORS_HEADERS);
  for (const [k, v] of new Headers(extra).entries()) headers.set(k, v);
  return jsonNoStore(body, status, headers);
}

function preflightPublicPostResponse(): Response {
  const headers = new Headers(PUBLIC_POST_CORS_HEADERS);
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) headers.set(k, v);
  return new Response(null, { status: 204, headers });
}

async function readFormOrJson(request: Request): Promise<Record<string, unknown> | null> {
  const ct = request.headers.get("Content-Type")?.toLowerCase() ?? "";
  if (ct.includes("application/x-www-form-urlencoded")) {
    const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
    if (!bytes) return null;
    try {
      const params = new URLSearchParams(textDecoder.decode(bytes));
      const out: Record<string, unknown> = {};
      for (const [k, v] of params.entries()) out[k] = v;
      return out;
    } catch {
      return null;
    }
  }
  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok || !body.data || typeof body.data !== "object" || Array.isArray(body.data)) return null;
  return body.data as Record<string, unknown>;
}

/** Filters upstream OSS OAuth provider hints through the site's active $0 allowlist. */
export function listSiteAiClients(): AiClientMeta[] {
  return listAiClients().map((client) => ({
    ...client,
    recommendedOAuthProvider:
      client.recommendedOAuthProvider && isOAuthProviderId(client.recommendedOAuthProvider)
        ? client.recommendedOAuthProvider
        : null,
    fallbackOAuthProviders: client.fallbackOAuthProviders.filter((id) => isOAuthProviderId(id)),
  }));
}

/** GET /api/auth/ai-apps/catalog */
export async function handleCatalog(): Promise<Response> {
  return new Response(JSON.stringify({ apps: listSiteAiClients() }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

/** GET /api/auth/ai-apps/grants */
export async function handleListGrants(request: Request, env: Env): Promise<Response> {
  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);

  const grants = await listMemberAiGrants(env.DB, member.id);
  return jsonNoStore({ grants }, 200);
}

/** POST /api/auth/ai-apps/pairing/create */
export async function handleCreatePairing(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_PAIRING_CREATE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return jsonNoStore({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_PAIRING_CREATE);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok) return jsonNoStore({ error: "invalid_request" }, 400);
  const parsed = CreatePairingSchema.safeParse(body.data);
  if (!parsed.success) return jsonNoStore({ error: "invalid_request" }, 400);

  const resource = new URL("/mcp", request.url).toString();
  const created = await createPairingCode(env.DB, {
    memberId: member.id,
    aiClientId: parsed.data.ai_client_id,
    label: parsed.data.label,
    scopes: parsed.data.scopes,
    resource,
    ttlSeconds: parsed.data.ttl_seconds ?? DEFAULT_PAIRING_CODE_TTL_SECONDS,
    pepper: env.PASSWORD_PEPPER,
    allowedScopes: DEFAULT_AI_CONNECTOR_SCOPES,
  });
  if (!created.ok) return jsonNoStore({ error: created.code }, 400);

  return jsonNoStore(
    {
      ok: true,
      pairing_code: created.pairingCode,
      ai_client_id: created.aiClientId,
      scopes: created.scopes,
      expires_at: created.expiresAt,
    },
    201,
  );
}

/** POST, OPTIONS /api/auth/ai-apps/pairing/redeem (desktop/CLI client endpoint; no browser CSRF) */
export async function handleRedeemPairing(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_PAIRING_REDEEM))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const fields = await readFormOrJson(request);
  const parsed = RedeemPairingSchema.safeParse(fields);
  if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

  const redeemed = await redeemPairingCode(env.DB, {
    pairingCode: parsed.data.pairing_code,
    aiClientId: parsed.data.ai_client_id,
    label: parsed.data.label,
    pepper: env.PASSWORD_PEPPER,
    accessTokenTtlSeconds: DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  });
  if (!redeemed.ok) return jsonPublicNoStore({ error: redeemed.code }, 400);

  try {
    await recordConnectMcpQuest(env.DB, redeemed.memberId);
  } catch (err) {
    console.error("connect_mcp quest auto-complete failed:", errText(err));
  }

  return jsonPublicNoStore(
    {
      access_token: redeemed.accessToken,
      token_type: "Bearer",
      expires_in: redeemed.expiresIn,
      refresh_token: redeemed.refreshToken,
      scope: redeemed.scopes.join(" "),
      grant_id: redeemed.grantId,
      ai_client_id: redeemed.aiClientId,
    },
    200,
  );
}

/** POST, OPTIONS /api/auth/ai-apps/token/refresh (desktop/CLI client endpoint; no browser CSRF) */
export async function handleRefreshToken(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_TOKEN_REFRESH))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const fields = await readFormOrJson(request);
  const parsed = RefreshTokenSchema.safeParse(fields);
  if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

  const scopes = parsed.data.scope ? parsed.data.scope.split(/\s+/).filter(Boolean) : undefined;
  const refreshed = await refreshAiClientGrant(env.DB, {
    refreshToken: parsed.data.refresh_token,
    clientId: parsed.data.client_id,
    scopes,
    accessTokenTtlSeconds: DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    refreshTokenTtlSeconds: DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  });
  if (!refreshed.ok) return jsonPublicNoStore({ error: refreshed.code }, 400);

  return jsonPublicNoStore(
    {
      access_token: refreshed.accessToken,
      token_type: "Bearer",
      expires_in: refreshed.expiresIn,
      refresh_token: refreshed.refreshToken,
      scope: refreshed.scopes.join(" "),
      grant_id: refreshed.grantId,
      ...(refreshed.aiClientId ? { ai_client_id: refreshed.aiClientId } : {}),
    },
    200,
  );
}

/** POST /api/auth/ai-apps/grants/revoke */
export async function handleRevokeGrant(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_GRANTS_REVOKE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_GRANTS_REVOKE);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok) return jsonNoStore({ error: "invalid_request" }, 400);
  const parsed = RevokeGrantSchema.safeParse(body.data);
  if (!parsed.success) return jsonNoStore({ error: "invalid_request" }, 400);

  const data = parsed.data;
  const selector =
    "revoke_all" in data
      ? ({ revokeAll: true } as const)
      : "grant_id" in data
        ? ({ grantId: data.grant_id } as const)
        : ({ aiClientId: data.ai_client_id } as const);
  const revoked = await revokeMemberAiGrant(env.DB, member.id, selector);
  return jsonNoStore({ ok: true, revoked }, 200);
}

/** POST, OPTIONS /api/auth/ai-apps/token/revoke (RFC 7009: always 200) */
export async function handleRevokeToken(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_TOKEN_REVOKE))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const fields = await readFormOrJson(request);
  const parsed = RevokeTokenSchema.safeParse(fields);
  if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

  if (parsed.data.token) {
    await revokeTokenByValue(env.DB, parsed.data.token, { clientId: parsed.data.client_id });
  }
  return jsonPublicNoStore({ ok: true }, 200);
}

/** Weekly retention sweep for expired pairing codes, OAuth auth codes, and stale revoked/expired grants. */
export async function purgeExpiredAiPairingData(
  db: D1Database,
  now: Date = new Date(),
): Promise<{ pairingCodes: number; authCodes: number; grants: number }> {
  const nowIso = now.toISOString();
  const grantCutoffIso = new Date(now.getTime() - AI_GRANT_RETENTION_DAYS * DAY_MS).toISOString();

  const [pairing, authCodes, grants] = await Promise.all([
    db.prepare("DELETE FROM ai_pairing_codes WHERE expires_at <= ?").bind(nowIso).run(),
    db.prepare("DELETE FROM ai_oauth_auth_codes WHERE expires_at <= ?").bind(nowIso).run(),
    db
      .prepare(
        `DELETE FROM ai_client_grants
         WHERE (revoked_at IS NOT NULL AND revoked_at <= ?)
            OR (refresh_expires_at IS NOT NULL AND refresh_expires_at <= ?)
            OR (refresh_expires_at IS NULL AND access_expires_at <= ?)`,
      )
      .bind(grantCutoffIso, grantCutoffIso, grantCutoffIso)
      .run(),
  ]);

  return {
    pairingCodes: pairing.meta.changes ?? 0,
    authCodes: authCodes.meta.changes ?? 0,
    grants: grants.meta.changes ?? 0,
  };
}
