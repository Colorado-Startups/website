/**
 * Stateless Streamable HTTP MCP endpoint for regional Colorado Startups sites.
 * Serves /mcp JSON-RPC 2.0 requests backed by static /data/*.json assets.
 */

import {
  extractRegionalTelemetryCalls,
  recordRegionalMcpTelemetry,
  type ExecutionContextLike,
} from "./telemetry.ts";

export interface Fetcher {
  fetch(input: Request | string): Promise<Response>;
}

export interface Env {
  ASSETS: Fetcher;
  AUTH?: Fetcher;
  CS_REGION?: string;
  CS_SITE_DOMAIN?: string;
  POSTHOG_PROJECT_TOKEN?: string;
  ANON_ID_SALT?: string;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
  };
}

const SUPPORTED_VERSIONS = new Set(["2025-03-26", "2025-06-18"]);
const MAX_BATCH_SIZE = 20;
const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
const SERVER_CARD_MEDIA_TYPE = "application/mcp-server-card+json; charset=utf-8";
const SERVER_CARD_CACHE_CONTROL = "public, max-age=3600";
const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const DATA_FILES: Record<string, string> = {
  list_startups: "/data/companies.json",
  list_investors: "/data/investors.json",
  list_angel_investors: "/data/angel-investors.json",
  list_sponsors: "/data/sponsor-leaderboard.json",
  list_mentors: "/data/mentor-leaderboard.json",
  list_resources: "/data/resources.json",
  list_events: "/data/events.json",
};

const TOOLS: ToolDef[] = [
  {
    name: "list_startups",
    description: "List startups in the region (defaults to the site's region, or 'all').",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_investors",
    description: "List investment firms active in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_angel_investors",
    description: "List publicly self-disclosed individual angel investors active in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_sponsors",
    description: "List community sponsors in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_mentors",
    description: "List community mentor programs in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_resources",
    description: "List ecosystem resources, grants, and programs in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "list_events",
    description: "List upcoming and recent startup events in the region.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug filter or 'all'." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
  {
    name: "get_region_summary",
    description: "Return region metadata and record counts across all seven datasets.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug or 'all' (defaults to site region)." },
      },
    },
  },
  {
    name: "list_anchors",
    description: "List verified regional ecosystem anchors (campuses, incubators, research institutes).",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug or 'all' (defaults to site region)." },
        city: { type: "string", description: "Optional city filter." },
        limit: { type: "number", description: "Max items to return (default 20, max 100)." },
      },
    },
  },
];

const MCP_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};

const MAIN_AUTH_ORIGIN = "https://coloradostartups.org";
const INTERNAL_VERIFY_URL = "https://internal.coloradostartups.service/api/_internal/verify-mcp-token";
const MCP_PREFLIGHT_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function appendVary(headers: Headers, token: string): void {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", token);
    return;
  }
  const parts = existing.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => p.toLowerCase() === token.toLowerCase())) return;
  parts.push(token);
  headers.set("Vary", parts.join(", "));
}

const MAX_BEARER_TOKEN_LENGTH = 2048;

function extractBearerToken(authHeader: string | null): { status: "missing" } | { status: "malformed" } | { status: "ok"; token: string } {
  if (authHeader === null) return { status: "missing" };
  const trimmed = authHeader.trim();
  if (!/^Bearer\s+/i.test(trimmed)) return { status: "malformed" };
  const token = trimmed.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length > MAX_BEARER_TOKEN_LENGTH || /\s/.test(token)) return { status: "malformed" };
  return { status: "ok", token };
}

function authChallengeResponse(
  status: 401 | 403,
  prmUrl: string,
  error?: "invalid_token" | "insufficient_scope",
  errorDescription?: string,
  scope?: string,
): Response {
  const desc =
    errorDescription ??
    "A free Colorado Startups account is required to connect an AI application. Sign in or create an account via OAuth 2.1.";
  const params = [`resource_metadata="${prmUrl}"`];
  if (error) params.push(`error="${error}"`);
  if (error && errorDescription) params.push(`error_description="${errorDescription.replace(/"/g, "'")}"`);
  if (scope) params.push(`scope="${scope}"`);
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "WWW-Authenticate": `Bearer ${params.join(", ")}`,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Expose-Headers": "WWW-Authenticate",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  appendVary(headers, "Authorization");
  return new Response(
    JSON.stringify({
      error: error ?? "unauthorized",
      error_description: desc,
      login_url: `${MAIN_AUTH_ORIGIN}/login/?mode=signup&next=%2Fconnect%2F`,
      connect_url: `${MAIN_AUTH_ORIGIN}/connect/`,
    }),
    { status, headers },
  );
}

function withAuthVary(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-store");
  appendVary(headers, "Authorization");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...MCP_HEADERS,
      ...extraHeaders,
    },
  });
}

function isLocalHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]";
}

function isAllowedHost(host: string, env: Env): boolean {
  const h = host.toLowerCase();
  if (isLocalHost(h) || h.endsWith(".workers.dev")) return true;
  if (env.CS_SITE_DOMAIN && h === env.CS_SITE_DOMAIN.toLowerCase()) return true;
  return h === "coloradostartups.org" || h.endsWith(".coloradostartups.org");
}

function isAllowedOrigin(origin: string, url: URL, env: Env): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (isLocalHost(host)) {
    return isLocalHost(url.hostname) && (parsed.protocol === "http:" || parsed.protocol === "https:");
  }
  if (origin === url.origin && parsed.protocol === "https:") return true;
  if (parsed.protocol !== "https:") return false;
  return Boolean(env.CS_SITE_DOMAIN && host === env.CS_SITE_DOMAIN.toLowerCase());
}

async function loadJsonAsset(assets: Fetcher, origin: string, path: string): Promise<unknown> {
  const res = await assets.fetch(new URL(path, origin).toString());
  if (!res.ok) return [];
  return res.json();
}

function toRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    for (const key of ["items", "rows", "data", "records", "regions"]) {
      if (Array.isArray(obj[key])) return obj[key] as Record<string, unknown>[];
    }
  }
  return [];
}

function isAllRegions(region?: string): boolean {
  return !region || region.toLowerCase() === "all";
}

function matchesDatasetRegion(row: Record<string, unknown>, region?: string): boolean {
  if (isAllRegions(region)) return true;
  const target = region!.toLowerCase();
  const single = row.region ?? row.region_id;
  if (typeof single === "string" && single.toLowerCase() === target) return true;
  if (Array.isArray(row.regions)) {
    return row.regions.some((r) => String(r).toLowerCase() === target);
  }
  return false;
}

function matchesRegionMeta(row: Record<string, unknown>, region?: string): boolean {
  if (isAllRegions(region)) return false;
  const target = region!.toLowerCase();
  return typeof row.id === "string" && row.id.toLowerCase() === target;
}

function clampLimit(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 20;
  return Math.min(Math.floor(n), 100);
}

async function runTool(
  name: string,
  args: Record<string, unknown>,
  env: Env,
  origin: string,
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const region = typeof args.region === "string" && args.region.trim()
    ? args.region.trim()
    : env.CS_REGION;

  if (name === "get_region_summary") {
    const [regionsRaw, ...datasets] = await Promise.all([
      loadJsonAsset(env.ASSETS, origin, "/data/regions.json"),
      ...Object.values(DATA_FILES).map((p) => loadJsonAsset(env.ASSETS, origin, p)),
    ]);
    const rawInfo = toRows(regionsRaw).find((r) => matchesRegionMeta(r, region)) ?? null;
    const regionInfo =
      rawInfo && typeof rawInfo.url === "string" && rawInfo.url.startsWith("/") && !rawInfo.url.startsWith("//")
        ? { ...rawInfo, url: new URL(rawInfo.url, "https://coloradostartups.org").href }
        : rawInfo;
    const keys = ["startups", "investors", "angelInvestors", "sponsors", "mentors", "resources", "events"];
    const counts = Object.fromEntries(
      keys.map((k, i) => [k, toRows(datasets[i]).filter((r) => matchesDatasetRegion(r, region)).length]),
    );
    return {
      content: [{ type: "text", text: JSON.stringify({ region: region ?? "all", info: regionInfo, counts }) }],
    };
  }

  if (name === "list_anchors") {
    const raw = await loadJsonAsset(env.ASSETS, origin, "/data/anchors.json");
    const obj = (raw && typeof raw === "object" ? raw : {}) as { region?: string; anchors?: Record<string, unknown>[] };
    const packRegion = typeof obj.region === "string" ? obj.region : env.CS_REGION ?? "";
    if (!isAllRegions(region) && packRegion && packRegion.toLowerCase() !== region!.toLowerCase()) {
      return {
        content: [{ type: "text", text: JSON.stringify({ region, count: 0, anchors: [] }) }],
      };
    }
    const cityFilter = typeof args.city === "string" && args.city.trim() ? args.city.trim().toLowerCase() : null;
    const anchors = (Array.isArray(obj.anchors) ? obj.anchors : [])
      .filter((a) => !cityFilter || String(a.city ?? "").toLowerCase() === cityFilter)
      .slice(0, clampLimit(args.limit));
    const outRegion = isAllRegions(region) ? (packRegion || "all") : region;
    return {
      content: [{ type: "text", text: JSON.stringify({ region: outRegion, count: anchors.length, anchors }) }],
    };
  }

  const assetPath = DATA_FILES[name];
  if (!assetPath) {
    return {
      isError: true,
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
    };
  }

  const raw = await loadJsonAsset(env.ASSETS, origin, assetPath);
  const rows = toRows(raw).filter((r) => matchesDatasetRegion(r, region)).slice(0, clampLimit(args.limit));
  return {
    content: [{ type: "text", text: JSON.stringify({ region: region ?? "all", count: rows.length, items: rows }) }],
  };
}

async function dispatchRpc(
  item: unknown,
  env: Env,
  origin: string,
): Promise<{ status: number; body: unknown } | null> {
  if (!item || typeof item !== "object" || Array.isArray(item) || typeof (item as JsonRpcRequest).method !== "string") {
    return { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } } };
  }

  const rpc = item as JsonRpcRequest;
  if (rpc.id === undefined && rpc.method.startsWith("notifications/")) {
    return null;
  }

  const id = rpc.id ?? null;
  if (rpc.method === "initialize") {
    const requested = typeof rpc.params?.protocolVersion === "string" ? rpc.params.protocolVersion : "";
    const protocolVersion = SUPPORTED_VERSIONS.has(requested) ? requested : "2025-03-26";
    const regionSlug = env.CS_REGION ?? "region";
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: {} },
          instructions: `Read-only, OAuth 2.1-protected MCP server for the ${regionSlug} region of Colorado Startups (free Colorado Startups account required). Public web pages and CC0 /data/*.json stay open without login. For statewide guides, perks, Hero Agents, Moonshots, and all 7 leaderboards, also query https://coloradostartups.org/mcp.`,
          serverInfo: {
            name: `colorado-startups-${regionSlug}-mcp`,
            version: "1.2.0",
          },
        },
      },
    };
  }

  if (rpc.method === "notifications/initialized" || rpc.method === "ping") {
    return { status: 200, body: { jsonrpc: "2.0", id, result: {} } };
  }

  if (rpc.method === "tools/list") {
    return {
      status: 200,
      body: {
        jsonrpc: "2.0",
        id,
        result: { tools: TOOLS.map((tool) => ({ ...tool, annotations: READ_ONLY_ANNOTATIONS })) },
      },
    };
  }

  if (rpc.method === "tools/call") {
    const params = rpc.params ?? {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object"
      ? params.arguments
      : {}) as Record<string, unknown>;
    const result = await runTool(name, args, env, origin);
    return { status: 200, body: { jsonrpc: "2.0", id, result } };
  }

  return {
    status: 404,
    body: { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${rpc.method}` } },
  };
}

export async function handleMcpRequest(
  request: Request,
  env: Env,
  ctx?: ExecutionContextLike,
): Promise<Response> {
  const startedAt = Date.now();
  const url = new URL(request.url);
  if (!isAllowedHost(url.hostname, env)) {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Forbidden host" } }, 403);
  }

  if (request.method === "GET") {
    const accept = request.headers.get("Accept") ?? "";
    if (accept.includes("text/html")) {
      return new Response(null, {
        status: 303,
        headers: { Location: new URL("/ai/", url).toString(), ...MCP_HEADERS },
      });
    }
  }

  const origin = request.headers.get("Origin");
  if (origin && !isAllowedOrigin(origin, url, env)) {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Forbidden origin" } }, 403);
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_PREFLIGHT_HEADERS });
  }

  if (request.method === "GET") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST, OPTIONS", ...MCP_HEADERS },
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
  }

  const domain = env.CS_SITE_DOMAIN ?? url.hostname;
  const canonicalResource = `https://${domain}/mcp`;
  const prmUrl = `https://${domain}/.well-known/oauth-protected-resource/mcp`;
  const parsedBearer = extractBearerToken(request.headers.get("Authorization"));
  if (parsedBearer.status === "missing") {
    return authChallengeResponse(401, prmUrl, undefined, undefined, "mcp:read");
  }
  if (parsedBearer.status === "malformed") {
    return authChallengeResponse(401, prmUrl, "invalid_token", "Malformed Authorization Bearer header");
  }
  if (!env.AUTH) {
    return jsonResponse({ error: "auth_unavailable" }, 503);
  }
  let verifyRes: Response;
  try {
    verifyRes = await env.AUTH.fetch(
      new Request(INTERNAL_VERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: parsedBearer.token,
          expectedResource: canonicalResource,
          requiredScopes: ["mcp:read"],
        }),
      }),
    );
  } catch {
    return jsonResponse({ error: "auth_unavailable" }, 503);
  }
  if (verifyRes.status === 403) {
    return authChallengeResponse(403, prmUrl, "insufficient_scope", "Insufficient scope", "mcp:read");
  }
  if (verifyRes.status === 401) {
    return authChallengeResponse(401, prmUrl, "invalid_token", "Access token is invalid, expired, or revoked");
  }
  if (!verifyRes.ok) {
    return jsonResponse({ error: "auth_unavailable" }, 503);
  }

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Unsupported Media Type" } }, 415);
  }

  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  const shouldTrack = Boolean(
    env.POSTHOG_PROJECT_TOKEN && env.ANON_ID_SALT && request.headers.get("CF-Connecting-IP"),
  );

  if (Array.isArray(parsed)) {
    if (parsed.length === 0 || parsed.length > MAX_BATCH_SIZE) {
      return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid batch" } }, 400);
    }
    const telemetryCalls = shouldTrack
      ? extractRegionalTelemetryCalls(
          parsed,
          request.headers.get("MCP-Protocol-Version"),
          request.headers.get("User-Agent") ?? "",
        )
      : [];
    const results = await Promise.all(parsed.map((item) => dispatchRpc(item, env, url.origin)));
    const bodies = results.filter((r): r is { status: number; body: unknown } => r !== null).map((r) => r.body);
    const status = bodies.length === 0 ? 202 : 200;
    if (telemetryCalls.length > 0) {
      recordRegionalMcpTelemetry({
        request,
        env,
        ctx,
        calls: telemetryCalls,
        responseBody: bodies,
        httpStatus: status,
        durationMs: Date.now() - startedAt,
      });
    }
    if (bodies.length === 0) {
      return withAuthVary(new Response(null, { status: 202, headers: MCP_HEADERS }));
    }
    return withAuthVary(jsonResponse(bodies, 200));
  }

  const telemetryCalls = shouldTrack
    ? extractRegionalTelemetryCalls(
        parsed,
        request.headers.get("MCP-Protocol-Version"),
        request.headers.get("User-Agent") ?? "",
      )
    : [];
  const res = await dispatchRpc(parsed, env, url.origin);
  if (res === null) {
    return withAuthVary(new Response(null, { status: 202, headers: MCP_HEADERS }));
  }
  if (telemetryCalls.length > 0) {
    recordRegionalMcpTelemetry({
      request,
      env,
      ctx,
      calls: telemetryCalls,
      responseBody: res.body,
      httpStatus: res.status,
      durationMs: Date.now() - startedAt,
    });
  }
  return withAuthVary(jsonResponse(res.body, res.status));
}

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function handleServerCard(request: Request, env: Env, url: URL): Response {
  if (!isAllowedHost(url.hostname, env)) {
    return jsonResponse({ error: "Forbidden host" }, 403);
  }
  const regionSlug = env.CS_REGION ?? "region";
  const regionTitle = regionSlug
    .split("-")
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(" ");
  const domain = env.CS_SITE_DOMAIN ?? url.hostname;
  const rawDescription = `OAuth 2.1 read-only MCP server for ${regionTitle} (Colorado Startups account required).`;
  const card = {
    $schema: SERVER_CARD_SCHEMA,
    name: `io.github.Colorado-Startups/${regionSlug}`,
    title: `${regionTitle} by Colorado Startups`,
    description: rawDescription.length <= 100 ? rawDescription : rawDescription.slice(0, 100),
    version: "1.2.0",
    remotes: [{ type: "streamable-http", url: `https://${domain}/mcp` }],
  };
  const body = JSON.stringify(card, null, 2) + "\n";
  const etag = `"sc-${fnv1aHex(body, 0x811c9dc5)}${fnv1aHex(body, 0x9e3779b1)}"`;
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Content-Type, If-None-Match",
    "Access-Control-Expose-Headers": "ETag",
    "Cache-Control": SERVER_CARD_CACHE_CONTROL,
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...corsHeaders, Allow: "GET, HEAD, OPTIONS" } });
  }
  const headers = { ...corsHeaders, "Content-Type": SERVER_CARD_MEDIA_TYPE, ETag: etag };
  const inm = request.headers.get("If-None-Match");
  if (inm && inm.split(",").some((p) => p.trim() === "*" || p.trim().replace(/^W\//i, "") === etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === "HEAD" ? null : body, { status: 200, headers });
}

function handleProtectedResourceMetadata(request: Request, env: Env, url: URL): Response {
  if (!isAllowedHost(url.hostname, env)) {
    return jsonResponse({ error: "Forbidden host" }, 403);
  }
  const corsHeaders: Record<string, string> = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Accept, Authorization, Content-Type, MCP-Protocol-Version",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "public, max-age=300",
  };
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...corsHeaders, Allow: "GET, HEAD, OPTIONS" } });
  }
  const regionSlug = env.CS_REGION ?? "region";
  const regionTitle = regionSlug
    .split("-")
    .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(" ");
  const domain = env.CS_SITE_DOMAIN ?? url.hostname;
  const doc = {
    resource: `https://${domain}/mcp`,
    authorization_servers: [MAIN_AUTH_ORIGIN],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp:read", "mcp:tools"],
    resource_name: `${regionTitle} MCP`,
    resource_documentation: `https://${domain}/connect/`,
  };
  return new Response(request.method === "HEAD" ? null : JSON.stringify(doc, null, 2) + "\n", {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContextLike): Promise<Response> {
    const url = new URL(request.url);
    if (
      url.pathname === "/.well-known/oauth-protected-resource" ||
      url.pathname === "/.well-known/oauth-protected-resource/" ||
      url.pathname === "/.well-known/oauth-protected-resource/mcp" ||
      url.pathname === "/.well-known/oauth-protected-resource/mcp/"
    ) {
      return handleProtectedResourceMetadata(request, env, url);
    }
    if (url.pathname.startsWith("/.well-known/oauth-protected-resource/")) {
      return jsonResponse({ error: "not_found" }, 404, { "Access-Control-Allow-Origin": "*" });
    }
    if (
      url.pathname === "/mcp/server-card" ||
      url.pathname === "/mcp/server-card/" ||
      url.pathname === "/.well-known/mcp/server-card.json"
    ) {
      return handleServerCard(request, env, url);
    }
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      return handleMcpRequest(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
