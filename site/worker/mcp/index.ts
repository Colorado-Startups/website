// /mcp and /mcp/<keeper>: the site's OAuth 2.1-protected, read-only MCP
// servers (Streamable HTTP, stateless). worker/index.ts routes the paths here;
// wrangler.jsonc lists them in run_worker_first. Checks: CORS OPTIONS preflight,
// browser Origin must be this site's own host (the MCP spec's DNS-rebinding
// rule; AI clients often send no Origin), MCP_RATE_LIMIT per IP (fails open
// like every limiter here in lib/ratelimit.ts), and a valid Bearer token from
// a verified Colorado Startups account (0 D1 reads when Authorization is absent).
// No tool spends money: they read the /data/*.json files through ASSETS
// (data.ts), and event tools lazily merge live auto-published community events
// from D1 (live-events.ts).
import {
  buildWwwAuthenticateHeader,
  verifyAiConnectorAccessToken,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { originValidationResponse } from "@modelcontextprotocol/server";

import { readBodyCapped } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { A2A_SEND_MESSAGE_SUBPATH, handleA2aSendMessage } from "./a2a";
import { loadOpenData } from "./data";
import { isKeeperId, keeperMcpHandler, type KeeperId } from "./keepers";
import { WRITE_MCP_TOOLS, type McpAuthContext } from "./member-tools";
import { mcpHandler } from "./server";
import { handleServerCard, parseServerCardTarget, unknownServerCardResponse } from "./server-cards";
import { extractMcpTelemetryCalls, recordMcpTelemetry } from "./telemetry";

const MAX_RPC_BODY_BYTES = 64 * 1024;

const MCP_PREFLIGHT_HEADERS: HeadersInit = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

function bearerErrorResponse(
  status: 401 | 403,
  prmUrl: string,
  origin: string,
  error?: "invalid_token" | "insufficient_scope",
  opts: { errorDescription?: string; scope?: string } = {},
): Response {
  const loginUrl = `${origin}/login/?mode=signup&next=%2Fconnect%2F`;
  const connectUrl = `${origin}/connect/`;
  const errorDescription =
    opts.errorDescription ??
    "A free Colorado Startups account is required to connect an AI application. Sign in or create an account via OAuth 2.1.";
  return Response.json(
    {
      error: error ?? "unauthorized",
      error_description: errorDescription,
      login_url: loginUrl,
      connect_url: connectUrl,
    },
    {
      status,
      headers: {
        "WWW-Authenticate": buildWwwAuthenticateHeader({
          resourceMetadataUrl: prmUrl,
          ...(error ? { error } : {}),
          ...(error && opts.errorDescription ? { errorDescription: opts.errorDescription } : {}),
          ...(opts.scope ? { scope: opts.scope } : {}),
        }),
        "Access-Control-Expose-Headers": "WWW-Authenticate",
        "Cache-Control": "no-store",
        Vary: "Authorization",
      },
    },
  );
}

async function detectRequiredWriteScope(request: Request): Promise<string | null> {
  try {
    const bytes = await readBodyCapped(request.clone() as unknown as Parameters<typeof readBodyCapped>[0], MAX_RPC_BODY_BYTES);
    if (!bytes || bytes.byteLength === 0) return null;
    const raw = new TextDecoder().decode(bytes);
    const parsed: unknown = JSON.parse(raw);
    const messages = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of messages) {
      if (!msg || typeof msg !== "object" || Array.isArray(msg)) continue;
      const rpc = msg as { method?: unknown; params?: unknown };
      if (rpc.method !== "tools/call") continue;
      if (!rpc.params || typeof rpc.params !== "object" || Array.isArray(rpc.params)) continue;
      const name = (rpc.params as { name?: unknown }).name;
      if (typeof name === "string" && Object.hasOwn(WRITE_MCP_TOOLS, name)) {
        return WRITE_MCP_TOOLS[name]!;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export const MCP_PATH = "/mcp";
const LEGACY_KNOWSTOR_SLUG = "resourzeus";
const LEGACY_KNOWSTOR_SUCCESSOR = "https://coloradostartups.org/mcp/knowstor";

function withLegacyKnowstorDeprecation(res: Response, successorUrl = LEGACY_KNOWSTOR_SUCCESSOR): Response {
  const headers = new Headers(res.headers);
  headers.set("Deprecation", "true");
  headers.set("Link", `<${successorUrl}>; rel="successor-version"`);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/** Where a person who opens /mcp in a browser lands: the connect steps. */
const MCP_HUMAN_PAGE = "/connect/";

function unknownServer(): Response {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32601, message: "Unknown MCP server" } },
    { status: 404 },
  );
}

function allowedHosts(hostname: string): string[] {
  const lower = hostname.toLowerCase();
  if (
    lower === "coloradostartups.org" ||
    lower === "www.coloradostartups.org" ||
    lower === "localhost" ||
    lower === "127.0.0.1" ||
    lower.endsWith(".workers.dev")
  ) {
    return [lower];
  }
  return ["coloradostartups.org"];
}

export const OPEN_STATE_HEADER_NAME = "X-Open-State";
export const OPEN_STATE_HEADER_VALUE = "light-side";

function withOpenStateHeader(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set(OPEN_STATE_HEADER_NAME, OPEN_STATE_HEADER_VALUE);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function handleMcp(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  return withOpenStateHeader(await handleMcpInner(request, env, ctx));
}

async function handleMcpInner(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const subpath = url.pathname === MCP_PATH ? "" : url.pathname.slice(MCP_PATH.length + 1).replace(/\/+$/, "");
  const serverCardTarget = parseServerCardTarget(subpath);
  if (serverCardTarget === "invalid") return unknownServerCardResponse();
  if (serverCardTarget) return handleServerCard(request, serverCardTarget, env);

  if (subpath === A2A_SEND_MESSAGE_SUBPATH) {
    if (request.method !== "OPTIONS") {
      const rejected = originValidationResponse(request, allowedHosts(url.hostname));
      if (rejected) return rejected;
    }
    return handleA2aSendMessage(request, env, url, ctx);
  }

  const isRoot = subpath === "";
  const isLegacyKnowstor = subpath === LEGACY_KNOWSTOR_SLUG;
  let keeper: KeeperId | null = null;
  if (!isRoot && !subpath.includes("/")) {
    if (isKeeperId(subpath)) keeper = subpath;
    else if (isLegacyKnowstor) keeper = "knowstor";
  }
  if (!isRoot && !keeper) return unknownServer();

  if (request.method === "OPTIONS") {
    const preflight = new Response(null, { status: 204, headers: MCP_PREFLIGHT_HEADERS });
    return isLegacyKnowstor ? withLegacyKnowstorDeprecation(preflight) : preflight;
  }

  const accept = request.headers.get("Accept") ?? "";
  if (request.method === "GET" && accept.includes("text/html")) {
    if (keeper === "leaderbeard") {
      return new Response(null, { status: 303, headers: { Location: "/leaderbeard-app/" } });
    }
    if (isLegacyKnowstor) {
      return withLegacyKnowstorDeprecation(
        new Response(null, { status: 301, headers: { Location: `${MCP_HUMAN_PAGE}#knowstor` } }),
      );
    }
    return new Response(null, { status: 303, headers: { Location: keeper ? `${MCP_HUMAN_PAGE}#${keeper}` : MCP_HUMAN_PAGE } });
  }
  const rejected = originValidationResponse(request, allowedHosts(url.hostname));
  if (rejected) return isLegacyKnowstor ? withLegacyKnowstorDeprecation(rejected) : rejected;
  const canonicalPath = isRoot ? MCP_PATH : `${MCP_PATH}/${keeper}`;
  const oauthResourcePath = isLegacyKnowstor ? `${MCP_PATH}/${LEGACY_KNOWSTOR_SLUG}` : canonicalPath;
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, canonicalPath))) {
    const limited = Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "Retry-After": "60" } },
    );
    return isLegacyKnowstor ? withLegacyKnowstorDeprecation(limited) : limited;
  }

  // OAuth 2.1 + Bearer gate: every MCP protocol request requires a verified
  // Colorado Startups account token. Reject missing or malformed Authorization
  // headers immediately with 0 D1 reads and an RFC 9728 WWW-Authenticate
  // challenge so compliant AI apps launch login and consent automatically.
  const prmUrl = `${url.origin}/.well-known/oauth-protected-resource${oauthResourcePath}`;
  const authHeader = request.headers.get("Authorization");
  if (authHeader === null) {
    const err = bearerErrorResponse(401, prmUrl, url.origin, undefined, { scope: "mcp:read" });
    return isLegacyKnowstor ? withLegacyKnowstorDeprecation(err) : err;
  }
  const trimmed = authHeader.trim();
  const bearerToken = /^Bearer\s+/i.test(trimmed) ? trimmed.replace(/^Bearer\s+/i, "").trim() : "";
  if (!bearerToken) {
    const err = bearerErrorResponse(401, prmUrl, url.origin, "invalid_token", {
      errorDescription: "Malformed Authorization Bearer header",
    });
    return isLegacyKnowstor ? withLegacyKnowstorDeprecation(err) : err;
  }

  const verified = await verifyAiConnectorAccessToken(env.DB, bearerToken, {
    expectedResource: `${url.origin}${oauthResourcePath}`,
    requiredScopes: ["mcp:read"],
  });
  if (!verified.ok) {
    const err =
      verified.code === "insufficient_scope"
        ? bearerErrorResponse(403, prmUrl, url.origin, "insufficient_scope", { scope: "mcp:read" })
        : bearerErrorResponse(401, prmUrl, url.origin, "invalid_token", {
            errorDescription: "Access token is invalid, expired, or revoked",
          });
    return isLegacyKnowstor ? withLegacyKnowstorDeprecation(err) : err;
  }

  if (isRoot && request.method === "POST" && !verified.scopes.includes("mcp:write")) {
    const requiredWriteScope = await detectRequiredWriteScope(request);
    if (requiredWriteScope) {
      return bearerErrorResponse(403, prmUrl, url.origin, "insufficient_scope", {
        scope: requiredWriteScope === "mcp:read" ? "mcp:read" : `mcp:read ${requiredWriteScope}`,
      });
    }
  }

  const authContext: McpAuthContext = {
    memberId: verified.memberId,
    grantId: verified.grantId,
    clientId: verified.clientId,
    aiClientId: verified.aiClientId,
    scopes: verified.scopes,
    db: env.DB,
  };

  const startedAt = Date.now();
  const telemetryEnabled =
    request.method === "POST" && Boolean(env.POSTHOG_PROJECT_TOKEN && env.ANON_ID_SALT && request.headers.get("CF-Connecting-IP"));
  const telemetryCalls = telemetryEnabled ? await extractMcpTelemetryCalls(request) : [];

  const data = await loadOpenData(env.ASSETS);
  const handler = isRoot
    ? mcpHandler(data, url.origin, undefined, authContext, env.DB)
    : keeperMcpHandler(keeper!, data, url.origin, undefined, env.DB);
  const res = await handler.fetch(request);
  const finalRes = isLegacyKnowstor ? withLegacyKnowstorDeprecation(res) : res;
  if (telemetryCalls.length > 0) {
    recordMcpTelemetry({
      request,
      env,
      ctx,
      server: isRoot ? "coloradostartups" : keeper!,
      calls: telemetryCalls,
      response: finalRes,
      durationMs: Date.now() - startedAt,
      authAiClientId: authContext.aiClientId,
      authenticated: true,
      legacyAlias: isLegacyKnowstor,
    });
  }
  const headers = new Headers(finalRes.headers);
  headers.set("Cache-Control", "no-store");
  headers.append("Vary", "Authorization");
  return new Response(finalRes.body, { status: finalRes.status, statusText: finalRes.statusText, headers });
}
