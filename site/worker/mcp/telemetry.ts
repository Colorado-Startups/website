// Probe-filtered, zero-PII PostHog usage telemetry for /mcp, /mcp/*, and /mcp/message:send.
// Reuses the same daily rotating anonId() hash, POSTHOG_CAPTURE_URL, and privacy guarantees
// as POST /api/e: no cookies, no IP stored or sent, $process_person_profile: false,
// $geoip_disable: true, no raw User-Agent, and zero free-text search queries or prompts.
import { REGION_IDS } from "@cs/shared";

import { anonId } from "../lib/anon-id";
import { errText } from "../lib/errors";
import { readBodyCapped } from "../lib/forms";
import { POSTHOG_CAPTURE_URL } from "../routes/e";

export const MAX_TELEMETRY_BODY_BYTES = 64 * 1024;
export const MAX_TELEMETRY_RESPONSE_BYTES = 256 * 1024;
export const MAX_TELEMETRY_BATCH = 20;
export const MCP_EVENT_NAME = "mcp_call";

const FORWARD_TIMEOUT_MS = 3000;
const SLUG_TOKEN = /^[a-z0-9._-]{1,40}$/;
const ENUM_TOKEN = /^[a-z0-9_-]{1,32}$/;
const TOOL_TOKEN = /^[a-z0-9._-]{1,64}$/;
const URI_TOKEN = /^[a-z0-9:/._-]{1,64}$/;
const ALLOWED_REGIONS = new Set<string>([...REGION_IDS, "elsewhere", "all"]);
const KEPT_METHODS = new Set<string>(["initialize", "tools/call", "resources/read", "prompts/get"]);

const KNOWN_MCP_PROBES: readonly string[] = [
  "sentineloracle",
  "mcpbeat",
  "glama/",
  "contextdogbot",
  "alalanet-prober",
  "ainet-probe",
  "histor/",
  "sealkeeperbot",
  "hostedmcpbot",
  "agentvalcon",
  "protogrid-probe",
  "mcptry.com",
  "smartbench-liveness",
  "ranksharkbot",
  "reliability-bureau",
  "agent-evidence-scanner",
  "ryft-mcp-census",
  "agenttoolindex",
  "everymcp-probe",
  "mcpstationbot",
  "bursia-verificador",
  "burs-ia",
  "kitscout",
  "testedmcpbot",
  "alphaproxy-mcp-probe",
  "nestdaddy-mcp-directory",
  "proofbench",
  "connectorrank",
  "toolhandbot",
  "run.zero-mcp-directory",
  "cyberxyz-mcp-check",
  "agent-world-probe",
  "doesitmcp",
  "mcp-trust-radar",
  "aive-mcp-endpointprobe",
];

export interface McpRpcCallDescriptor {
  id: string | number | null;
  method: string;
  toolName?: string;
  clientInfoName?: string;
  protocolVersion?: string;
  regionFilter?: string;
  targetType?: string;
}

export interface McpCallOutcome {
  ok: boolean;
  errorType?: string;
}

export interface McpTelemetryParams {
  request: Request;
  env: Env;
  ctx?: ExecutionContext;
  server: string;
  calls: readonly McpRpcCallDescriptor[];
  response: Response;
  durationMs: number;
  authAiClientId?: string | null;
  authenticated?: boolean;
  legacyAlias?: boolean;
  now?: Date;
}

function sanitizeSlug(raw: unknown, pattern: RegExp = SLUG_TOKEN): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9:/._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return undefined;
  const maxLen = pattern === TOOL_TOKEN || pattern === URI_TOKEN ? 64 : pattern === ENUM_TOKEN ? 32 : 40;
  const sliced = cleaned.slice(0, maxLen);
  return pattern.test(sliced) ? sliced : undefined;
}

/** True when a User-Agent or initialize clientInfo.name matches a known MCP directory/liveness probe. */
export function isKnownMcpProbe(userAgent: string, clientName?: string | null): boolean {
  const ua = userAgent.toLowerCase();
  const cn = (clientName ?? "").toLowerCase();
  for (const probe of KNOWN_MCP_PROBES) {
    if (ua.includes(probe) || (cn && cn.includes(probe))) return true;
  }
  return false;
}

/** Coarse client bucket with precedence: OAuth ai_client_id -> initialize clientInfo.name -> UA bucket. */
export function classifyMcpClient(opts: {
  aiClientId?: string | null;
  clientInfoName?: string | null;
  userAgent?: string | null;
}): string {
  const oauthClient = sanitizeSlug(opts.aiClientId, SLUG_TOKEN);
  if (oauthClient) return oauthClient;

  const initName = sanitizeSlug(opts.clientInfoName, SLUG_TOKEN);
  if (initName) return initName;

  const ua = (opts.userAgent ?? "").toLowerCase();
  if (!ua) return "other";
  if (ua.includes("claude-user") || ua.includes("claude")) return "claude-user";
  if (ua.includes("chatgpt-user") || ua.includes("chatgpt") || ua.includes("openai")) return "chatgpt-user";
  if (ua.includes("perplexity-user") || ua.includes("perplexity")) return "perplexity-user";
  if (ua.includes("cursor")) return "cursor";
  if (ua.includes("antigravity")) return "antigravity";
  if (ua.includes("opencode")) return "opencode";
  if (ua.includes("goose")) return "goose";
  if (ua.includes("vscode") || ua.includes("vs code")) return "vscode";
  if (ua.includes("python-httpx") || ua.includes("httpx")) return "python-httpx";
  if (ua.includes("python-requests")) return "python-requests";
  if (ua.includes("go-http-client")) return "go-http";
  if (ua.includes("bun/")) return "bun";
  if (ua.includes("curl/")) return "curl";
  if (ua === "node" || ua.includes("node/") || ua.includes("undici")) return "node";
  if (ua.includes("mozilla/")) return "browser";
  return "other";
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function extractEnumFilters(
  toolName: string | undefined,
  args: unknown,
): { regionFilter?: string; targetType?: string } {
  if (!isPlainRecord(args)) return {};
  let regionFilter: string | undefined;
  const rawRegion = typeof args.region === "string" ? args.region.trim().toLowerCase() : undefined;
  if (rawRegion && ALLOWED_REGIONS.has(rawRegion)) {
    regionFilter = rawRegion;
  } else if (toolName === "region" && typeof args.id === "string") {
    const rawId = args.id.trim().toLowerCase();
    if (ALLOWED_REGIONS.has(rawId)) regionFilter = rawId;
  }

  let targetType: string | undefined;
  for (const key of ["type", "kind", "stage", "area"] as const) {
    const value = args[key];
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (ENUM_TOKEN.test(normalized)) {
        targetType = normalized;
        break;
      }
    }
  }
  return {
    ...(regionFilter ? { regionFilter } : {}),
    ...(targetType ? { targetType } : {}),
  };
}

/** Clones and parses a JSON-RPC POST request to extract qualifying telemetry descriptors (drops list/ping/notifications). */
export async function extractMcpTelemetryCalls(request: Request): Promise<McpRpcCallDescriptor[]> {
  if (request.method !== "POST") return [];
  const ct = (request.headers.get("Content-Type") ?? "").toLowerCase();
  if (!ct.includes("application/json")) return [];

  const headerProto = sanitizeSlug(request.headers.get("MCP-Protocol-Version"), SLUG_TOKEN);

  let parsed: unknown;
  try {
    const bytes = await readBodyCapped(
      request.clone() as unknown as Parameters<typeof readBodyCapped>[0],
      MAX_TELEMETRY_BODY_BYTES,
    );
    if (!bytes || bytes.byteLength === 0) return [];
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return [];
  }

  const messages = Array.isArray(parsed) ? parsed.slice(0, MAX_TELEMETRY_BATCH) : [parsed];
  const calls: McpRpcCallDescriptor[] = [];

  for (const msg of messages) {
    if (!isPlainRecord(msg)) continue;
    const method = typeof msg.method === "string" ? msg.method : "";
    if (!KEPT_METHODS.has(method)) continue;

    const rawId = msg.id;
    const id: string | number | null =
      typeof rawId === "string" || (typeof rawId === "number" && Number.isFinite(rawId)) ? rawId : null;
    const params = isPlainRecord(msg.params) ? msg.params : {};

    if (method === "initialize") {
      const clientInfo = isPlainRecord(params.clientInfo) ? params.clientInfo : {};
      const clientInfoName = sanitizeSlug(clientInfo.name, SLUG_TOKEN);
      const protocolVersion = sanitizeSlug(params.protocolVersion, SLUG_TOKEN) ?? headerProto;
      calls.push({
        id,
        method,
        ...(clientInfoName ? { clientInfoName } : {}),
        ...(protocolVersion ? { protocolVersion } : {}),
      });
      continue;
    }

    if (method === "tools/call") {
      const toolName = sanitizeSlug(params.name, TOOL_TOKEN);
      const filters = extractEnumFilters(toolName, params.arguments);
      calls.push({
        id,
        method,
        ...(toolName ? { toolName } : {}),
        ...(headerProto ? { protocolVersion: headerProto } : {}),
        ...filters,
      });
      continue;
    }

    if (method === "prompts/get") {
      const toolName = sanitizeSlug(params.name, TOOL_TOKEN);
      calls.push({
        id,
        method,
        ...(toolName ? { toolName } : {}),
        ...(headerProto ? { protocolVersion: headerProto } : {}),
      });
      continue;
    }

    if (method === "resources/read") {
      const toolName = sanitizeSlug(params.uri, URI_TOKEN);
      calls.push({
        id,
        method,
        ...(toolName ? { toolName } : {}),
        ...(headerProto ? { protocolVersion: headerProto } : {}),
      });
    }
  }

  return calls;
}

function outcomeFromRpcItem(item: unknown): McpCallOutcome {
  if (!isPlainRecord(item)) return { ok: true };
  if (isPlainRecord(item.error)) {
    const code = item.error.code;
    return {
      ok: false,
      errorType: typeof code === "number" || typeof code === "string" ? String(code) : "rpc_error",
    };
  }
  if (isPlainRecord(item.result) && item.result.isError === true) {
    return { ok: false, errorType: "tool_error" };
  }
  return { ok: true };
}

/** Inspects a cloned JSON response per OpenTelemetry MCP conventions (isError: true -> tool_error). */
export async function inspectMcpResponse(
  response: Response,
  calls: readonly McpRpcCallDescriptor[],
): Promise<Map<string | number | null, McpCallOutcome>> {
  const outcomes = new Map<string | number | null, McpCallOutcome>();
  if (calls.length === 0) return outcomes;

  if (response.status >= 400) {
    const err = { ok: false, errorType: `http_${response.status}` };
    for (const call of calls) outcomes.set(call.id, err);
    return outcomes;
  }

  const ct = (response.headers.get("Content-Type") ?? "").toLowerCase();
  if (!ct.includes("application/json")) {
    for (const call of calls) outcomes.set(call.id, { ok: true });
    return outcomes;
  }

  try {
    const cloned = response.clone();
    const text = await readResponseTextCapped(cloned, MAX_TELEMETRY_RESPONSE_BYTES);
    if (text === null) {
      for (const call of calls) outcomes.set(call.id, { ok: true });
      return outcomes;
    }
    const parsed: unknown = JSON.parse(text);
    if (Array.isArray(parsed)) {
      const byId = new Map<string | number | null, McpCallOutcome>();
      for (const item of parsed) {
        if (!isPlainRecord(item)) continue;
        const itemId =
          typeof item.id === "string" || (typeof item.id === "number" && Number.isFinite(item.id)) ? item.id : null;
        byId.set(itemId, outcomeFromRpcItem(item));
      }
      for (const call of calls) {
        outcomes.set(call.id, byId.get(call.id) ?? { ok: true });
      }
      return outcomes;
    }
    const singleOutcome = outcomeFromRpcItem(parsed);
    for (const call of calls) outcomes.set(call.id, singleOutcome);
  } catch {
    for (const call of calls) outcomes.set(call.id, { ok: true });
  }
  return outcomes;
}

async function readResponseTextCapped(response: Response, maxBytes: number): Promise<string | null> {
  const body = response.body;
  if (!body) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

async function forwardOneEvent(payload: unknown): Promise<void> {
  try {
    const res = await fetch(POSTHOG_CAPTURE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
    if (!res.ok) console.error(`mcp telemetry: PostHog answered ${res.status}`);
    await res.body?.cancel().catch(() => {});
  } catch (err) {
    console.error("mcp telemetry:", errText(err));
  }
}

/** Builds and sends filtered, zero-PII PostHog `mcp_call` events. Returns count forwarded. */
export async function recordMcpTelemetryAsync(params: McpTelemetryParams): Promise<number> {
  const { request, env, server, calls, response, durationMs, authAiClientId, authenticated, legacyAlias } = params;
  if (!env.POSTHOG_PROJECT_TOKEN || !env.ANON_ID_SALT || calls.length === 0) return 0;

  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return 0;

  const ua = request.headers.get("User-Agent") ?? "";
  const eligible = calls.filter((call) => !isKnownMcpProbe(ua, call.clientInfoName));
  if (eligible.length === 0) return 0;

  const outcomes = await inspectMcpResponse(response, eligible);
  const now = params.now ?? new Date();
  const distinctId = await anonId(env.ANON_ID_SALT, ip, ua, now);
  const cfCountryRaw = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  const country = typeof cfCountryRaw === "string" && /^[A-Z]{2}$/.test(cfCountryRaw) ? cfCountryRaw : undefined;
  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs) : 0;

  const sends: Promise<void>[] = [];
  for (const call of eligible) {
    const outcome = outcomes.get(call.id) ?? { ok: response.status < 400 };
    const clientName = classifyMcpClient({
      aiClientId: authAiClientId,
      clientInfoName: call.clientInfoName,
      userAgent: ua,
    });
    const properties: Record<string, string | number | boolean> = {
      mcp_server: server,
      mcp_method: call.method,
      client_name: clientName,
      auth_mode: authenticated ? "oauth21" : "anonymous",
      http_status: response.status,
      ok: outcome.ok,
      duration_ms: safeDuration,
      $process_person_profile: false,
      $geoip_disable: true,
    };
    if (call.toolName) properties.tool_name = call.toolName;
    if (call.protocolVersion) properties.protocol_version = call.protocolVersion;
    if (call.regionFilter) properties.region_filter = call.regionFilter;
    if (call.targetType) properties.target_type = call.targetType;
    if (country) properties.country = country;
    if (!outcome.ok && outcome.errorType) properties.error_type = outcome.errorType;
    if (legacyAlias) properties.legacy_alias = true;

    sends.push(
      forwardOneEvent({
        api_key: env.POSTHOG_PROJECT_TOKEN,
        event: MCP_EVENT_NAME,
        distinct_id: distinctId,
        timestamp: now.toISOString(),
        properties,
      }),
    );
  }

  await Promise.all(sends);
  return sends.length;
}

/** Schedules non-blocking PostHog MCP telemetry via `ctx.waitUntil`. Never throws. */
export function recordMcpTelemetry(params: McpTelemetryParams): void {
  if (!params.env.POSTHOG_PROJECT_TOKEN || !params.env.ANON_ID_SALT || params.calls.length === 0) return;
  if (!params.request.headers.get("CF-Connecting-IP")) return;

  const task = recordMcpTelemetryAsync(params).catch((err) => {
    console.error("mcp telemetry:", errText(err));
  });
  if (params.ctx) {
    params.ctx.waitUntil(task);
  }
}
