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
// and D1 migration 2200_member_ai_connections.sql, extended to all 37
// canonical Q4 2026 AI app families (21 Light Side + 16 Dark Side) defined in
// site/src/lib/auth/oauth-catalog.ts.
//
// Security invariants:
//   - Browser-session mutations (/pairing/create, /grants/revoke) enforce
//     same-origin CSRF checks, per-IP and per-member AUTH_RATE_LIMIT, capped
//     body reads, and strict Zod validation.
//   - All 5 /mcp* endpoints require a verified Colorado Startups account token
//     (OAuth 2.1 Bearer or pairing-code token). Public HTML, /data/*.json,
//     /llms.txt, and /llms-full.txt remain open for search and AI crawlers.
//   - Pairing codes and local access/refresh tokens are stored exclusively as
//     SHA-256 digests in D1. Raw third-party OAuth tokens and IPs are never stored.
//   - Responses containing codes or tokens set Cache-Control: no-store.

import {
  createPairingCode,
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_AI_CONNECTOR_SCOPES,
  DEFAULT_PAIRING_CODE_TTL_SECONDS,
  DEFAULT_REFRESH_TOKEN_TTL_SECONDS,
  generatePairingCode,
  hashPairingCode,
  listAiClients,
  listMemberAiGrants,
  MAX_PAIRING_CODE_TTL_SECONDS,
  MIN_PAIRING_CODE_TTL_SECONDS,
  redeemPairingCode,
  refreshAiClientGrant,
  revokeMemberAiGrant,
  revokeTokenByValue,
  validateRequestedScopes,
  type AiClientId,
  type AiClientMeta,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import * as z from "zod";

import {
  AI_DESKTOP_CLIENT_ALIASES,
  AI_DESKTOP_CLIENT_IDS,
  isOAuthProviderId,
  resolveAiClientId,
  type AiDesktopClientId,
} from "../../../src/lib/auth/oauth-catalog";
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
const DEFAULT_SITE_SCOPES: readonly string[] = ["mcp:read"];

export type SiteAiClientMeta = Omit<AiClientMeta, "id"> & { id: AiDesktopClientId };

function aliasesForClient(id: AiDesktopClientId): readonly string[] {
  return Object.entries(AI_DESKTOP_CLIENT_ALIASES)
    .filter(([, target]) => target === id)
    .map(([alias]) => alias);
}

// 15 site-extended IDs (new Q4 2026 apps + codex / grok-chat splits).
// Handled before delegating to upstream so codex and grok-chat never collide
// with upstream v0.2.0 aliases (codex -> openai, grok stays Grok Build).
const SITE_EXTENDED_META: Readonly<Record<string, SiteAiClientMeta>> = {
  "deepseek-harness": {
    id: "deepseek-harness",
    aliases: aliasesForClient("deepseek-harness"),
    name: "DeepSeek Harness",
    tier: "oss-local",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://deepseek-harness.github.io/deepseek-harness/",
  },
  "open-webui": {
    id: "open-webui",
    aliases: aliasesForClient("open-webui"),
    name: "Open WebUI",
    tier: "oss-team",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.openwebui.com/features/mcp/",
  },
  "qwen-code": {
    id: "qwen-code",
    aliases: aliasesForClient("qwen-code"),
    name: "Qwen Code",
    tier: "oss-local",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://qwenlm.github.io/qwen-code-docs/",
  },
  "kimi-code": {
    id: "kimi-code",
    aliases: aliasesForClient("kimi-code"),
    name: "Kimi Code",
    tier: "oss-local",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://moonshotai.github.io/kimi-cli/",
  },
  continue: {
    id: "continue",
    aliases: aliasesForClient("continue"),
    name: "Continue",
    tier: "oss-local",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.continue.dev/customize/deep-dives/mcp",
  },
  "cherry-studio": {
    id: "cherry-studio",
    aliases: aliasesForClient("cherry-studio"),
    name: "Cherry Studio",
    tier: "oss-local",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.cherry-ai.com/docs/en-us/advanced-basic/mcp",
  },
  paperclip: {
    id: "paperclip",
    aliases: aliasesForClient("paperclip"),
    name: "Paperclip",
    tier: "oss-team",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.paperclip.ing",
  },
  librechat: {
    id: "librechat",
    aliases: aliasesForClient("librechat"),
    name: "LibreChat",
    tier: "oss-team",
    oss: true,
    localOpenWeight: true,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["huggingface"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://www.librechat.ai/docs/configuration/librechat_yaml/object_structure/mcp_servers",
  },
  codex: {
    id: "codex",
    aliases: aliasesForClient("codex"),
    name: "Codex",
    tier: "ide",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "chatgpt",
    fallbackOAuthProviders: ["github"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://developers.openai.com/codex/mcp/",
  },
  "grok-chat": {
    id: "grok-chat",
    aliases: aliasesForClient("grok-chat"),
    name: "Grok",
    tier: "everyday",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: null,
    fallbackOAuthProviders: ["github"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://grok.com/connectors",
  },
  perplexity: {
    id: "perplexity",
    aliases: aliasesForClient("perplexity"),
    name: "Perplexity",
    tier: "everyday",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: null,
    fallbackOAuthProviders: ["google"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.perplexity.ai",
  },
  "jetbrains-ai": {
    id: "jetbrains-ai",
    aliases: aliasesForClient("jetbrains-ai"),
    name: "JetBrains AI",
    tier: "ide",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["google"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://www.jetbrains.com/help/ai-assistant/mcp.html",
  },
  trae: {
    id: "trae",
    aliases: aliasesForClient("trae"),
    name: "Trae",
    tier: "ide",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["google"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.trae.ai/ide/model-context-protocol",
  },
  raycast: {
    id: "raycast",
    aliases: aliasesForClient("raycast"),
    name: "Raycast",
    tier: "everyday",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["google"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://manual.raycast.com/model-context-protocol",
  },
  warp: {
    id: "warp",
    aliases: aliasesForClient("warp"),
    name: "Warp",
    tier: "ide",
    oss: false,
    localOpenWeight: false,
    authModes: ["pairing_code"],
    recommendedOAuthProvider: "github",
    fallbackOAuthProviders: ["google"],
    defaultScopes: DEFAULT_SITE_SCOPES,
    docUrl: "https://docs.warp.dev/features/mcp",
  },
};

export const SITE_EXTENDED_CLIENT_IDS = new Set<string>(Object.keys(SITE_EXTENDED_META));

// Split parents must also revoke strictly within their own site aliases so
// revoking "openai" never touches "codex" and revoking "grok" (Grok Build) never touches "grok-chat" (Grok).
const SPLIT_PARENT_CLIENT_IDS = new Set<string>(["openai", "grok"]);

const SITE_NAME_OVERRIDES: Readonly<Partial<Record<AiDesktopClientId, string>>> = {
  openai: "ChatGPT",
};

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

interface PairingCodeRow {
  code_hash: string;
  member_id: string;
  ai_client_id: string;
  label: string | null;
  scopes: string;
  resource: string | null;
  expires_at: string;
}

function generateOpaqueToken(byteCount = 32): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) hex += bytes[i]!.toString(16).padStart(2, "0");
  return hex;
}

function sanitizeLabel(value: string | undefined): string | null {
  if (!value) return null;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned || null;
}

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

/** Returns all 37 canonical AI apps in Q4 2026 usage order with unsupported OAuth providers filtered out. */
export function listSiteAiClients(): SiteAiClientMeta[] {
  const upstreamById = new Map<string, AiClientMeta>(listAiClients().map((client) => [client.id, client]));
  return AI_DESKTOP_CLIENT_IDS.map((id) => {
    const extended = SITE_EXTENDED_META[id];
    if (extended) return extended;
    const upstream = upstreamById.get(id)!;
    return {
      ...upstream,
      id,
      name: SITE_NAME_OVERRIDES[id] ?? upstream.name,
      aliases: aliasesForClient(id),
      recommendedOAuthProvider:
        upstream.recommendedOAuthProvider && isOAuthProviderId(upstream.recommendedOAuthProvider)
          ? upstream.recommendedOAuthProvider
          : null,
      fallbackOAuthProviders: upstream.fallbackOAuthProviders.filter(isOAuthProviderId),
    };
  });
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

  const canonicalId = resolveAiClientId(parsed.data.ai_client_id);
  if (!canonicalId) return jsonNoStore({ error: "invalid_ai_client" }, 400);

  const resource = new URL("/mcp", request.url).toString();
  const ttlSeconds = parsed.data.ttl_seconds ?? DEFAULT_PAIRING_CODE_TTL_SECONDS;

  if (SITE_EXTENDED_CLIENT_IDS.has(canonicalId)) {
    const requested =
      parsed.data.scopes && parsed.data.scopes.length > 0 ? parsed.data.scopes : [...DEFAULT_SITE_SCOPES];
    const scopeCheck = validateRequestedScopes(requested, DEFAULT_AI_CONNECTOR_SCOPES);
    if (!scopeCheck.ok) return jsonNoStore({ error: "invalid_scope" }, 400);

    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
    const pairingCode = generatePairingCode();
    const codeHash = await hashPairingCode(pairingCode, env.PASSWORD_PEPPER);

    await env.DB.prepare(
      `INSERT INTO ai_pairing_codes
         (code_hash, member_id, ai_client_id, label, scopes, resource, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        codeHash,
        member.id,
        canonicalId,
        sanitizeLabel(parsed.data.label),
        JSON.stringify(scopeCheck.scopes),
        resource,
        expiresAt,
        nowIso,
      )
      .run();

    return jsonNoStore(
      {
        ok: true,
        pairing_code: pairingCode,
        ai_client_id: canonicalId,
        scopes: scopeCheck.scopes,
        expires_at: expiresAt,
      },
      201,
    );
  }

  const created = await createPairingCode(env.DB, {
    memberId: member.id,
    aiClientId: canonicalId as AiClientId,
    label: parsed.data.label,
    scopes: parsed.data.scopes,
    resource,
    ttlSeconds,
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

  let canonicalId: AiDesktopClientId | undefined;
  if (parsed.data.ai_client_id !== undefined) {
    const resolved = resolveAiClientId(parsed.data.ai_client_id);
    if (!resolved) return jsonPublicNoStore({ error: "invalid_ai_client" }, 400);
    canonicalId = resolved;
  }

  if (canonicalId && SITE_EXTENDED_CLIENT_IDS.has(canonicalId)) {
    let codeHash: string;
    try {
      codeHash = await hashPairingCode(parsed.data.pairing_code, env.PASSWORD_PEPPER);
    } catch {
      return jsonPublicNoStore({ error: "invalid_pairing_code" }, 400);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const row = await env.DB.prepare(
      `UPDATE ai_pairing_codes
       SET consumed_at = ?
       WHERE code_hash = ?
         AND consumed_at IS NULL
         AND expires_at > ?
         AND ai_client_id = ?
       RETURNING *`,
    )
      .bind(nowIso, codeHash, nowIso, canonicalId)
      .first<PairingCodeRow>();
    if (!row) return jsonPublicNoStore({ error: "invalid_pairing_code" }, 400);

    const accessToken = `pqat_${generateOpaqueToken(32)}`;
    const refreshToken = `pqrt_${generateOpaqueToken(32)}`;
    const [accessHash, refreshHash] = await Promise.all([
      sha256Hex(accessToken),
      sha256Hex(refreshToken),
    ]);
    const accessExpiresAt = new Date(now.getTime() + DEFAULT_ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
    const refreshExpiresAt = new Date(now.getTime() + DEFAULT_REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();
    const grantId = crypto.randomUUID();
    const label = sanitizeLabel(parsed.data.label) ?? row.label;
    let scopes: string[] = [];
    try {
      const arr: unknown = JSON.parse(row.scopes);
      if (Array.isArray(arr)) scopes = arr.filter((s): s is string => typeof s === "string");
    } catch {
      scopes = [];
    }

    await env.DB.prepare(
      `INSERT INTO ai_client_grants
         (id, member_id, client_id, ai_client_id, label, link_method, scopes, refresh_scopes, resource,
          access_token_hash, refresh_token_hash, access_expires_at, refresh_expires_at,
          created_at, updated_at, last_used_at)
       VALUES (?, ?, NULL, ?, ?, 'pairing_code', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        grantId,
        row.member_id,
        row.ai_client_id,
        label,
        row.scopes,
        row.scopes,
        row.resource,
        accessHash,
        refreshHash,
        accessExpiresAt,
        refreshExpiresAt,
        nowIso,
        nowIso,
        nowIso,
      )
      .run();

    try {
      await recordConnectMcpQuest(env.DB, row.member_id);
    } catch (err) {
      console.error("connect_mcp quest auto-complete failed:", errText(err));
    }

    return jsonPublicNoStore(
      {
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshToken,
        scope: scopes.join(" "),
        grant_id: grantId,
        ai_client_id: row.ai_client_id,
      },
      200,
    );
  }

  const redeemed = await redeemPairingCode(env.DB, {
    pairingCode: parsed.data.pairing_code,
    aiClientId: canonicalId,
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
  if ("ai_client_id" in data) {
    const canonical = resolveAiClientId(data.ai_client_id);
    if (!canonical) return jsonNoStore({ ok: true, revoked: 0 }, 200);
    if (SITE_EXTENDED_CLIENT_IDS.has(canonical) || SPLIT_PARENT_CLIENT_IDS.has(canonical)) {
      const familyIds = [canonical, ...aliasesForClient(canonical)];
      const placeholders = familyIds.map(() => "?").join(", ");
      const nowIso = new Date().toISOString();
      const res = await env.DB.prepare(
        `UPDATE ai_client_grants
         SET revoked_at = ?, updated_at = ?
         WHERE member_id = ? AND ai_client_id IN (${placeholders}) AND revoked_at IS NULL`,
      )
        .bind(nowIso, nowIso, member.id, ...familyIds)
        .run();
      return jsonNoStore({ ok: true, revoked: res.meta.changes ?? 0 }, 200);
    }
    const revoked = await revokeMemberAiGrant(env.DB, member.id, { aiClientId: canonical });
    return jsonNoStore({ ok: true, revoked }, 200);
  }

  const selector =
    "revoke_all" in data
      ? ({ revokeAll: true } as const)
      : ({ grantId: data.grant_id } as const);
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
