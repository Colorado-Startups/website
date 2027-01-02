// OAuth 2.1 + CIMD MCP authorization plane (Board #13 Card PVTI_lADOE8y6T84BuKh2zhVh51E):
//   GET, HEAD /.well-known/oauth-protected-resource
//   GET, HEAD /.well-known/oauth-protected-resource/mcp
//   GET, HEAD /.well-known/oauth-protected-resource/mcp/<keeper>
//   GET, HEAD /.well-known/oauth-authorization-server
//   POST      /api/ai-oauth/register   (RFC 7591 DCR fallback, public PKCE clients)
//   GET, POST /api/ai-oauth/authorize  (session-gated consent preview & code issuance)
//   POST      /api/ai-oauth/token      (authorization_code + refresh_token rotation)
//   POST      /api/ai-oauth/revoke     (RFC 7009: always 200)
//
// Security invariants:
//   - All /mcp* endpoints require a verified Colorado Startups account token
//     (OAuth 2.1 Bearer or pairing-code token), returning 401 with RFC 9728
//     WWW-Authenticate and 0 D1 reads when Authorization is absent. Public
//     HTML pages, /data/*.json, /llms.txt, and /llms-full.txt stay open.
//   - CIMD fetches are strictly SSRF-hardened: HTTPS port 443 only, public
//     hostnames only, zero redirects followed, 16 KiB body cap, 5s timeout, and
//     exact client_id match.
//   - POST /api/ai-oauth/authorize enforces same-origin CSRF, verified email,
//     per-IP + per-member rate limits, PKCE S256, and registered redirect_uri.
//   - Sensitive responses set Cache-Control: no-store and Pragma: no-cache.

import {
  buildAuthorizationServerMetadata,
  buildProtectedResourceMetadata,
  createAuthorizationCode,
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_AI_CONNECTOR_SCOPES,
  DEFAULT_AUTH_CODE_TTL_SECONDS,
  DEFAULT_MAX_DCR_CLIENTS,
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  exchangeAuthorizationCode,
  matchesRegisteredRedirectUri,
  MAX_CIMD_URL_LENGTH,
  refreshAiClientGrant,
  registerDcrClient,
  resolveOAuthClient,
  revokeTokenByValue,
  validateRequestedScopes,
  verifyAiConnectorAccessToken,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { REGION_META } from "@cs/shared";
import * as z from "zod";

import { resolveAiClientId } from "../../../src/lib/auth/oauth-catalog";
import { MAX_AUTH_JSON_BYTES, readJsonCapped, readSessionMember } from "../../lib/auth";
import { errText } from "../../lib/errors";
import { json, readBodyCapped } from "../../lib/forms";
import { guardAuthMutation, guardMemberRateLimit } from "../../lib/mfa";
import { OAUTH_USER_AGENT } from "../../lib/oauth";
import { isRateLimited, webKey } from "../../lib/ratelimit";
import { isKeeperId } from "../../mcp/keepers";
import { recordConnectMcpQuest } from "../quests";
import { SITE_EXTENDED_CLIENT_IDS } from "./ai-apps";

// Reject site-extended/split IDs (e.g. codex, grok-chat) and retired IDs
// (e.g. boodlebox) before calling upstream v0.2.0 DCR/authorize so upstream
// aliases never silently collapse codex -> openai or grok-chat -> grok.
function isSupportedDcrAiClientId(raw: string | undefined): boolean {
  if (raw === undefined) return true;
  const canonical = resolveAiClientId(raw);
  return canonical !== null && !SITE_EXTENDED_CLIENT_IDS.has(canonical);
}

const ROUTE_REGISTER = "/api/ai-oauth/register";
const ROUTE_AUTHORIZE = "/api/ai-oauth/authorize";
const ROUTE_TOKEN = "/api/ai-oauth/token";
const ROUTE_REVOKE = "/api/ai-oauth/revoke";
const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43,128}$/;

const NO_STORE_HEADERS: HeadersInit = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const DISCOVERY_CORS_HEADERS: HeadersInit = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

const PUBLIC_POST_CORS_HEADERS: HeadersInit = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

const DISCOVERY_HEADERS: HeadersInit = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "public, max-age=300",
  ...DISCOVERY_CORS_HEADERS,
};

const textDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const RegisterSchema = z.object({
  client_name: z.string().trim().min(1).max(120).optional(),
  redirect_uris: z.array(z.string().trim().min(1).max(512)).min(1).max(10),
  ai_client_id: z.string().trim().min(1).max(64).optional(),
  scope: z.string().trim().max(256).optional(),
  scopes: z.array(z.string().trim().min(1).max(64)).max(8).optional(),
  token_endpoint_auth_method: z.string().trim().optional(),
});

const AuthorizePostSchema = z.object({
  response_type: z.literal("code").default("code"),
  client_id: z.string().trim().min(1).max(MAX_CIMD_URL_LENGTH),
  redirect_uri: z.string().trim().min(1).max(512),
  code_challenge: z.string().trim().regex(PKCE_CHALLENGE_RE),
  code_challenge_method: z.literal("S256"),
  scope: z.string().trim().max(256).optional(),
  scopes: z.array(z.string().trim().min(1).max(64)).max(8).optional(),
  state: z.string().max(512).optional(),
  resource: z.string().trim().max(512).optional(),
  ai_client_id: z.string().trim().min(1).max(64).optional(),
});

const TokenAuthCodeSchema = z.object({
  grant_type: z.literal("authorization_code"),
  code: z.string().trim().min(16).max(256),
  client_id: z.string().trim().min(1).max(MAX_CIMD_URL_LENGTH),
  redirect_uri: z.string().trim().min(1).max(512),
  code_verifier: z.string().trim().min(43).max(128),
  resource: z.string().trim().max(512).optional(),
});

const TokenRefreshSchema = z.object({
  grant_type: z.literal("refresh_token"),
  refresh_token: z.string().trim().min(16).max(256),
  client_id: z.string().trim().min(1).max(MAX_CIMD_URL_LENGTH).optional(),
  scope: z.string().trim().max(256).optional(),
});

const RevokeSchema = z.object({
  token: z.string().trim().min(1).max(256).optional(),
  client_id: z.string().trim().min(1).max(MAX_CIMD_URL_LENGTH).optional(),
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

function preflightDiscoveryResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...DISCOVERY_CORS_HEADERS,
      "Cache-Control": "public, max-age=300",
    },
  });
}

function discoveryResponse(request: Request, body: unknown): Response {
  return new Response(request.method === "HEAD" ? null : JSON.stringify(body), {
    status: 200,
    headers: DISCOVERY_HEADERS,
  });
}

function splitRawScope(raw: string): string[] {
  return raw.trim().split(/\s+/).filter(Boolean);
}

async function readFormOrJson(request: Request): Promise<Record<string, unknown> | null> {
  const ct = request.headers.get("Content-Type")?.toLowerCase() ?? "";
  if (ct.includes("application/x-www-form-urlencoded")) {
    const bytes = await readBodyCapped(request, MAX_AUTH_JSON_BYTES);
    if (!bytes) return null;
    try {
      const params = new URLSearchParams(textDecoder.decode(bytes));
      const out = Object.create(null) as Record<string, unknown>;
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

const REGIONAL_MCP_RESOURCES: ReadonlySet<string> = new Set(
  Object.values(REGION_META).map((meta) => `${meta.siteUrl}/mcp`),
);

const InternalVerifySchema = z.object({
  token: z.string().trim().min(1).max(2048).refine((v) => !/\s/.test(v), "whitespace_in_token"),
  expectedResource: z.string().trim().min(1).max(512),
  requiredScopes: z.array(z.string().trim().min(1).max(64)).max(8).optional(),
});

function isAcceptedKeeperOrLegacy(slug: string): boolean {
  return isKeeperId(slug) || slug === "resourzeus";
}

function parseCanonicalResource(raw: string | undefined, origin: string): string | null {
  if (!raw || raw.trim() === "") return `${origin}/mcp`;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return null;
  }
  if (parsed.search !== "" || parsed.hash !== "" || parsed.username !== "" || parsed.password !== "") return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  const canonical = `${parsed.origin}${path}`;
  if (REGIONAL_MCP_RESOURCES.has(canonical)) return canonical;
  if (parsed.origin !== origin) return null;
  if (path === "/mcp") return `${origin}/mcp`;
  if (path.startsWith("/mcp/")) {
    const keeper = path.slice("/mcp/".length);
    if (!keeper.includes("/") && isAcceptedKeeperOrLegacy(keeper)) return `${origin}/mcp/${keeper}`;
  }
  return null;
}

/**
 * Internal Service-Binding endpoint only (routed strictly when hostname is
 * internal.coloradostartups.service in site/worker/index.ts). Never exposed
 * on public hostnames. Allows the 7 regional Workers to verify Bearer tokens
 * without direct D1 bindings.
 */
export async function handleInternalVerifyMcpToken(request: Request, env: Env): Promise<Response> {
  const body = await readJsonCapped(request, 4096);
  if (!body.ok) return jsonNoStore({ ok: false, code: "invalid_request" }, 400);
  const parsed = InternalVerifySchema.safeParse(body.data);
  if (!parsed.success) return jsonNoStore({ ok: false, code: "invalid_request" }, 400);

  const canonicalResource = parseCanonicalResource(parsed.data.expectedResource, "https://coloradostartups.org");
  if (!canonicalResource) return jsonNoStore({ ok: false, code: "invalid_resource" }, 400);

  const verified = await verifyAiConnectorAccessToken(env.DB, parsed.data.token, {
    expectedResource: canonicalResource,
    requiredScopes:
      parsed.data.requiredScopes && parsed.data.requiredScopes.length > 0
        ? parsed.data.requiredScopes
        : ["mcp:read"],
  });
  if (!verified.ok) {
    const status = verified.code === "insufficient_scope" ? 403 : 401;
    return jsonNoStore({ ok: false, code: verified.code }, status);
  }
  return jsonNoStore(
    {
      ok: true,
      memberId: verified.memberId,
      grantId: verified.grantId,
      clientId: verified.clientId,
      aiClientId: verified.aiClientId,
      scopes: verified.scopes,
    },
    200,
  );
}

function resolveScopesForClient(
  rawScopes: readonly string[],
  clientAllowedScopes: readonly string[],
): { ok: true; scopes: string[] } | { ok: false } {
  if (rawScopes.length === 0) {
    const defaults = ["mcp:read", "mcp:tools"].filter((s) => clientAllowedScopes.includes(s));
    const fallback = defaults.length > 0 ? defaults : clientAllowedScopes;
    const check = validateRequestedScopes(fallback, clientAllowedScopes);
    return check.ok ? { ok: true, scopes: check.scopes } : { ok: false };
  }
  const check = validateRequestedScopes(rawScopes, clientAllowedScopes);
  return check.ok ? { ok: true, scopes: check.scopes } : { ok: false };
}

function mapClientResolveStatus(code: string): number {
  return code === "client_capacity_exceeded" ? 503 : code === "cimd_fetch_failed" ? 502 : 400;
}

/** GET, HEAD, OPTIONS /.well-known/oauth-protected-resource[/(mcp|mcp/<keeper>)] */
export async function handleProtectedResourceMetadata(
  request: Request,
  _env: Env,
  subpath = "",
): Promise<Response> {
  const origin = new URL(request.url).origin;
  const normalized = subpath.replace(/^\/+|\/+$/g, "");

  let resourcePath = "/mcp";
  let resourceName = "Colorado Startups MCP";

  if (normalized === "" || normalized === "mcp") {
    resourcePath = "/mcp";
  } else if (normalized.startsWith("mcp/")) {
    const keeper = normalized.slice("mcp/".length);
    if (keeper.includes("/") || !isAcceptedKeeperOrLegacy(keeper)) {
      return json({ error: "not_found" }, 404, { "Access-Control-Allow-Origin": "*" });
    }
    resourcePath = `/mcp/${keeper}`;
    resourceName = keeper === "resourzeus" ? "Colorado Startups knowstor MCP" : `Colorado Startups ${keeper} MCP`;
  } else {
    return json({ error: "not_found" }, 404, { "Access-Control-Allow-Origin": "*" });
  }

  if (request.method === "OPTIONS") return preflightDiscoveryResponse();

  const doc = buildProtectedResourceMetadata({
    resource: `${origin}${resourcePath}`,
    authorizationServers: [origin],
    scopesSupported: DEFAULT_AI_CONNECTOR_SCOPES,
    resourceName,
    resourceDocumentation: `${origin}/connect/`,
  });
  const res = discoveryResponse(request, doc);
  if (resourcePath !== "/mcp/resourzeus") return res;
  const headers = new Headers(res.headers);
  headers.set("Deprecation", "true");
  headers.set("Link", `<${origin}/mcp/knowstor>; rel="successor-version"`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** GET, HEAD, OPTIONS /.well-known/oauth-authorization-server */
export async function handleAuthorizationServerMetadata(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return preflightDiscoveryResponse();
  const origin = new URL(request.url).origin;
  const doc = buildAuthorizationServerMetadata({
    issuer: origin,
    authorizationEndpoint: `${origin}/oauth/authorize/`,
    tokenEndpoint: `${origin}${ROUTE_TOKEN}`,
    registrationEndpoint: `${origin}${ROUTE_REGISTER}`,
    revocationEndpoint: `${origin}${ROUTE_REVOKE}`,
    scopesSupported: DEFAULT_AI_CONNECTOR_SCOPES,
  });
  return discoveryResponse(request, doc);
}

/** POST, OPTIONS /api/ai-oauth/register (RFC 7591 public PKCE DCR fallback) */
export async function handleRegister(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_REGISTER))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok) return jsonPublicNoStore({ error: "invalid_client_metadata" }, 400);
  const parsed = RegisterSchema.safeParse(body.data);
  if (!parsed.success) return jsonPublicNoStore({ error: "invalid_client_metadata" }, 400);

  if (
    parsed.data.token_endpoint_auth_method !== undefined &&
    parsed.data.token_endpoint_auth_method !== "none"
  ) {
    return jsonPublicNoStore(
      {
        error: "invalid_client_metadata",
        error_description: "Only public PKCE clients (token_endpoint_auth_method=none) are supported",
      },
      400,
    );
  }

  const scopes =
    parsed.data.scopes && parsed.data.scopes.length > 0
      ? parsed.data.scopes
      : parsed.data.scope !== undefined && parsed.data.scope.trim() !== ""
        ? splitRawScope(parsed.data.scope)
        : undefined;

  if (!isSupportedDcrAiClientId(parsed.data.ai_client_id)) {
    return jsonPublicNoStore({ error: "invalid_ai_client" }, 400);
  }

  const result = await registerDcrClient(
    env.DB,
    {
      clientName: parsed.data.client_name,
      redirectUris: parsed.data.redirect_uris,
      aiClientId: parsed.data.ai_client_id,
      scopes,
    },
    {
      maxClients: DEFAULT_MAX_DCR_CLIENTS,
      allowedScopes: DEFAULT_AI_CONNECTOR_SCOPES,
    },
  );
  if (!result.ok) {
    const status = result.code === "client_capacity_exceeded" ? 503 : 400;
    return jsonPublicNoStore({ error: result.code }, status);
  }

  const c = result.client;
  return jsonPublicNoStore(
    {
      client_id: c.clientId,
      client_id_issued_at: Math.floor(Date.parse(c.createdAt) / 1000),
      client_name: c.clientName,
      ai_client_id: c.aiClientId,
      redirect_uris: c.redirectUris,
      scope: c.allowedScopes.join(" "),
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201,
  );
}

/** GET, POST /api/ai-oauth/authorize */
export async function handleAuthorize(request: Request, env: Env): Promise<Response> {
  if (request.method === "GET") return handleAuthorizePreview(request, env);
  return handleAuthorizeApprove(request, env);
}

async function handleAuthorizePreview(request: Request, env: Env): Promise<Response> {
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_AUTHORIZE))) {
    return jsonNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return jsonNoStore({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_AUTHORIZE);
  if (memberBlocked) return memberBlocked;

  const url = new URL(request.url);
  const responseType = url.searchParams.get("response_type") ?? "";
  const clientId = url.searchParams.get("client_id")?.trim() ?? "";
  const redirectUri = url.searchParams.get("redirect_uri")?.trim() ?? "";
  const codeChallenge = url.searchParams.get("code_challenge")?.trim() ?? "";
  const codeChallengeMethod = url.searchParams.get("code_challenge_method")?.trim() ?? "";
  const state = url.searchParams.get("state") ?? undefined;
  const rawScope = url.searchParams.get("scope");
  const rawResource = url.searchParams.get("resource") ?? undefined;

  if (responseType !== "code") {
    return jsonNoStore({ error: "unsupported_response_type" }, 400);
  }
  if (!clientId || clientId.length > MAX_CIMD_URL_LENGTH || !redirectUri) {
    return jsonNoStore({ error: "invalid_request" }, 400);
  }
  if (codeChallengeMethod !== "S256" || !PKCE_CHALLENGE_RE.test(codeChallenge)) {
    return jsonNoStore({ error: "invalid_pkce" }, 400);
  }
  if (state !== undefined && state.length > 512) {
    return jsonNoStore({ error: "invalid_request" }, 400);
  }

  const resource = parseCanonicalResource(rawResource, url.origin);
  if (!resource) {
    return jsonNoStore({ error: "invalid_resource" }, 400);
  }

  const resolved = await resolveOAuthClient(env.DB, clientId, {
    allowedScopes: DEFAULT_AI_CONNECTOR_SCOPES,
    maxClients: DEFAULT_MAX_DCR_CLIENTS,
    userAgent: OAUTH_USER_AGENT,
  });
  if (!resolved.ok) {
    return jsonNoStore({ error: resolved.code }, mapClientResolveStatus(resolved.code));
  }
  if (!matchesRegisteredRedirectUri(redirectUri, resolved.client.redirectUris)) {
    return jsonNoStore({ error: "invalid_redirect_uri" }, 400);
  }

  const requestedScopes = rawScope && rawScope.trim() !== "" ? splitRawScope(rawScope) : [];
  const scopeResult = resolveScopesForClient(requestedScopes, resolved.client.allowedScopes);
  if (!scopeResult.ok) {
    const errCallback = new URL(redirectUri);
    errCallback.searchParams.set("error", "invalid_scope");
    if (state !== undefined) errCallback.searchParams.set("state", state);
    return jsonNoStore(
      { error: "invalid_scope", error_redirect_url: errCallback.toString() },
      400,
    );
  }

  return jsonNoStore(
    {
      ok: true,
      client: {
        client_id: resolved.client.clientId,
        client_name: resolved.client.clientName,
        client_host: resolved.clientHost,
        client_uri: resolved.clientUri,
        is_cimd: resolved.isCimd,
        ai_client_id: resolved.client.aiClientId,
      },
      redirect_uri: redirectUri,
      scopes: scopeResult.scopes,
      resource,
      ...(state !== undefined ? { state } : {}),
      member: {
        email: member.email,
        display_name: member.display_name,
      },
    },
    200,
  );
}

async function handleAuthorizeApprove(request: Request, env: Env): Promise<Response> {
  const blocked = await guardAuthMutation(request, env, ROUTE_AUTHORIZE);
  if (blocked) return blocked;

  const member = await readSessionMember(env.DB, request);
  if (!member) return jsonNoStore({ error: "unauthorized" }, 401);
  if (!member.email_verified_at) return jsonNoStore({ error: "email_unverified" }, 403);

  const memberBlocked = await guardMemberRateLimit(env, member.id, ROUTE_AUTHORIZE);
  if (memberBlocked) return memberBlocked;

  const body = await readJsonCapped(request, MAX_AUTH_JSON_BYTES);
  if (!body.ok) return jsonNoStore({ error: "invalid_request" }, 400);
  const parsed = AuthorizePostSchema.safeParse(body.data);
  if (!parsed.success) return jsonNoStore({ error: "invalid_request" }, 400);

  const origin = new URL(request.url).origin;
  const resource = parseCanonicalResource(parsed.data.resource, origin);
  if (!resource) {
    return jsonNoStore({ error: "invalid_resource" }, 400);
  }

  const resolved = await resolveOAuthClient(env.DB, parsed.data.client_id, {
    allowedScopes: DEFAULT_AI_CONNECTOR_SCOPES,
    maxClients: DEFAULT_MAX_DCR_CLIENTS,
    userAgent: OAUTH_USER_AGENT,
  });
  if (!resolved.ok) {
    return jsonNoStore({ error: resolved.code }, mapClientResolveStatus(resolved.code));
  }
  if (!matchesRegisteredRedirectUri(parsed.data.redirect_uri, resolved.client.redirectUris)) {
    return jsonNoStore({ error: "invalid_redirect_uri" }, 400);
  }

  const rawScopes =
    parsed.data.scopes && parsed.data.scopes.length > 0
      ? parsed.data.scopes
      : parsed.data.scope !== undefined && parsed.data.scope.trim() !== ""
        ? splitRawScope(parsed.data.scope)
        : [];
  const scopeResult = resolveScopesForClient(rawScopes, resolved.client.allowedScopes);
  if (!scopeResult.ok) {
    return jsonNoStore({ error: "invalid_scope" }, 400);
  }

  if (!isSupportedDcrAiClientId(parsed.data.ai_client_id)) {
    return jsonNoStore({ error: "invalid_ai_client" }, 400);
  }

  const issued = await createAuthorizationCode(env.DB, {
    memberId: member.id,
    clientId: resolved.client.clientId,
    redirectUri: parsed.data.redirect_uri,
    codeChallenge: parsed.data.code_challenge,
    codeChallengeMethod: parsed.data.code_challenge_method,
    scopes: scopeResult.scopes,
    resource,
    aiClientId: parsed.data.ai_client_id,
    ttlSeconds: DEFAULT_AUTH_CODE_TTL_SECONDS,
  });
  if (!issued.ok) {
    return jsonNoStore({ error: issued.code }, 400);
  }

  const callback = new URL(parsed.data.redirect_uri);
  callback.searchParams.set("code", issued.code);
  if (parsed.data.state !== undefined) {
    callback.searchParams.set("state", parsed.data.state);
  }

  return jsonNoStore(
    {
      ok: true,
      code: issued.code,
      ...(parsed.data.state !== undefined ? { state: parsed.data.state } : {}),
      redirect_uri: parsed.data.redirect_uri,
      callback_url: callback.toString(),
      scope: issued.scopes.join(" "),
      expires_in: DEFAULT_AUTH_CODE_TTL_SECONDS,
    },
    200,
  );
}

/** POST, OPTIONS /api/ai-oauth/token (authorization_code + refresh_token) */
export async function handleToken(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_TOKEN))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const fields = await readFormOrJson(request);
  if (!fields) return jsonPublicNoStore({ error: "invalid_request" }, 400);

  const grantType = fields["grant_type"];
  if (grantType === "authorization_code") {
    const parsed = TokenAuthCodeSchema.safeParse(fields);
    if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

    let normalizedResource: string | undefined;
    if (parsed.data.resource !== undefined && parsed.data.resource.trim() !== "") {
      const origin = new URL(request.url).origin;
      const canonical = parseCanonicalResource(parsed.data.resource, origin);
      if (!canonical) return jsonPublicNoStore({ error: "invalid_resource" }, 400);
      normalizedResource = canonical;
    }

    const exchanged = await exchangeAuthorizationCode(env.DB, {
      code: parsed.data.code,
      clientId: parsed.data.client_id,
      redirectUri: parsed.data.redirect_uri,
      codeVerifier: parsed.data.code_verifier,
      resource: normalizedResource,
      accessTokenTtlSeconds: DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlSeconds: DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
    });
    if (!exchanged.ok) return jsonPublicNoStore({ error: exchanged.code }, 400);

    try {
      await recordConnectMcpQuest(env.DB, exchanged.memberId);
    } catch (err) {
      console.error("connect_mcp quest auto-complete failed:", errText(err));
    }

    return jsonPublicNoStore(
      {
        access_token: exchanged.accessToken,
        token_type: "Bearer",
        expires_in: exchanged.expiresIn,
        refresh_token: exchanged.refreshToken,
        scope: exchanged.scopes.join(" "),
        grant_id: exchanged.grantId,
        ...(exchanged.aiClientId ? { ai_client_id: exchanged.aiClientId } : {}),
      },
      200,
    );
  }

  if (grantType === "refresh_token") {
    const parsed = TokenRefreshSchema.safeParse(fields);
    if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

    const scopes =
      parsed.data.scope !== undefined && parsed.data.scope.trim() !== ""
        ? splitRawScope(parsed.data.scope)
        : undefined;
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

  return jsonPublicNoStore({ error: "unsupported_grant_type" }, 400);
}

/** POST, OPTIONS /api/ai-oauth/revoke (RFC 7009: always 200) */
export async function handleRevoke(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") return preflightPublicPostResponse();
  if (await isRateLimited(env.AUTH_RATE_LIMIT, webKey(request, ROUTE_REVOKE))) {
    return jsonPublicNoStore({ error: "rate-limit" }, 429, { "Retry-After": "60" });
  }

  const fields = await readFormOrJson(request);
  const parsed = RevokeSchema.safeParse(fields);
  if (!parsed.success) return jsonPublicNoStore({ error: "invalid_request" }, 400);

  if (parsed.data.token) {
    await revokeTokenByValue(env.DB, parsed.data.token, { clientId: parsed.data.client_id });
  }
  return jsonPublicNoStore({ ok: true }, 200);
}
