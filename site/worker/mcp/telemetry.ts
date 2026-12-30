// Probe-filtered, zero-PII PostHog usage telemetry for /mcp, /mcp/*, and /mcp/message:send.
// Reuses the same daily rotating anonId() hash, POSTHOG_CAPTURE_URL, and privacy guarantees
// as POST /api/e: no cookies, no IP or location stored or sent, $process_person_profile: false,
// $geoip_disable: true, strict allow-lists for every emitted identifier, no raw User-Agent,
// and zero free-text search queries or prompts.
import { INVESTOR_STAGES, REGION_IDS, RESOURCE_TYPES, STAGES } from "@cs/shared";

import { anonId } from "../lib/anon-id";
import { errText } from "../lib/errors";
import { readBodyCapped } from "../lib/forms";
import { POSTHOG_CAPTURE_URL } from "../routes/e";
import { CONTRIBUTION_AREAS, SEARCH_TYPES } from "./tools";
import { REGION_UI, THIS_WEEK_UI } from "./ui/index";

export const MAX_TELEMETRY_BODY_BYTES = 64 * 1024;
export const MAX_TELEMETRY_RESPONSE_BYTES = 256 * 1024;
export const MAX_TELEMETRY_BATCH = 20;
export const MCP_EVENT_NAME = "mcp_call";

const FORWARD_TIMEOUT_MS = 3000;
const PROTOCOL_VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_REGIONS = new Set<string>([...REGION_IDS, "elsewhere", "all"]);
const KEPT_METHODS = new Set<string>(["initialize", "tools/call", "resources/read", "prompts/get"]);

const ALLOWED_TARGET_TYPES = new Set<string>([
  ...SEARCH_TYPES,
  ...RESOURCE_TYPES,
  ...STAGES,
  ...INVESTOR_STAGES,
  ...CONTRIBUTION_AREAS,
  "all",
  "startups",
  "investors",
  "angel-investors",
  "sponsors",
  "mentors",
  "economic-development",
  "contributors",
  "firms",
  "angels",
]);

const ALLOWED_TOOLS = new Set<string>([
  // Umbrella /mcp tools
  "search",
  "events",
  "region",
  "path",
  "company",
  "guide",
  "this_week",
  "regions_ranking",
  "how_to_contribute",
  "hero_agents",
  "site_directory",
  // Authenticated member tools
  "my_quests",
  "my_account_summary",
  // Calendriel
  "search_events",
  "events_by_region",
  "calendar_subscribe_links",
  "event_details",
  // Knowstor
  "search_resources",
  "founder_path",
  "by_category",
  "by_region",
  "resource_details",
  // Perkules
  "match_perks",
  "search_perks",
  "compare_credits",
  "check_traps",
  "perk_details",
  // Leaderbeard
  "search_directory",
  "match_capital",
  "entity_profile",
  "proof_leaderboard_status",
  "karma_leaderboard",
  "contributor_leaderboard",
  "leaderboard_stats",
  // A2A
  "a2a_search",
]);

const ALLOWED_PROMPTS = new Set<string>([
  "plan_my_founder_week",
  "find_my_first_resources",
  "contribute_to_colorado_startups",
]);

const ALLOWED_RESOURCES = new Set<string>([
  "coloradostartups://overview",
  "coloradostartups://agents",
  "coloradostartups://regions",
  THIS_WEEK_UI,
  REGION_UI,
]);

// Coarse client categories matched against ai_client_id, initialize clientInfo.name, or User-Agent.
// Arbitrary caller strings always collapse to "other".
const KNOWN_CLIENT_BUCKETS: ReadonlyArray<readonly [needle: string, bucket: string]> = [
  ["claude-desktop", "claude-desktop"],
  ["claude desktop", "claude-desktop"],
  ["claude-code", "claude-code"],
  ["claude code", "claude-code"],
  ["claude-user", "claude-user"],
  ["claude-ai", "claude-user"],
  ["claude", "claude-user"],
  ["chatgpt-user", "chatgpt-user"],
  ["chatgpt", "chatgpt-user"],
  ["openai", "chatgpt-user"],
  ["perplexity-user", "perplexity-user"],
  ["perplexity", "perplexity-user"],
  ["gemini", "gemini"],
  ["antigravity", "antigravity"],
  ["opencode", "opencode"],
  ["cursor", "cursor"],
  ["goose", "goose"],
  ["vscode", "vscode"],
  ["vs code", "vscode"],
  ["windsurf", "windsurf"],
  ["cline", "cline"],
  ["roo-code", "roo"],
  ["codex", "codex"],
  ["zed", "zed"],
  ["devin", "devin"],
  ["copilot", "copilot"],
  ["grok", "grok"],
  ["mcp-inspector", "mcp-inspector"],
  ["python-httpx", "python-httpx"],
  ["httpx", "python-httpx"],
  ["python-requests", "python-requests"],
  ["go-http-client", "go-http"],
  ["bun/", "bun"],
  ["curl/", "curl"],
  ["node/", "node"],
  ["undici", "node"],
  ["mozilla/", "browser"],
];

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
  clientBucket?: string;
  isProbe?: boolean;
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
  precomputedOutcome?: McpCallOutcome;
  now?: Date;
}

function sanitizeProtocolVersion(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return PROTOCOL_VERSION_RE.test(trimmed) ? trimmed : undefined;
}

function bucketClientString(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const lower = raw.trim().toLowerCase();
  if (!lower) return undefined;
  if (lower === "node") return "node";
  if (lower === "bun") return "bun";
  if (lower === "curl") return "curl";
  for (const [needle, bucket] of KNOWN_CLIENT_BUCKETS) {
    if (lower.includes(needle)) return bucket;
  }
  return undefined;
}

/** True when a User-Agent or raw initialize clientInfo.name matches a known MCP directory/liveness probe. */
export function isKnownMcpProbe(userAgent: string, clientName?: string | null): boolean {
  const ua = (userAgent ?? "").toLowerCase();
  const cn = (clientName ?? "").toLowerCase();
  for (const probe of KNOWN_MCP_PROBES) {
    if (ua.includes(probe) || (cn && cn.includes(probe))) return true;
  }
  return false;
}

/** Coarse client bucket with precedence: OAuth ai_client_id -> initialize clientInfo.name -> UA bucket -> "other". */
export function classifyMcpClient(opts: {
  aiClientId?: string | null;
  clientInfoName?: string | null;
  userAgent?: string | null;
}): string {
  return (
    bucketClientString(opts.aiClientId) ??
    bucketClientString(opts.clientInfoName) ??
    bucketClientString(opts.userAgent) ??
    "other"
  );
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
      if (ALLOWED_TARGET_TYPES.has(normalized)) {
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

/** Clones and parses a JSON-RPC POST request to extract allow-listed telemetry descriptors (drops list/ping/notifications). */
export async function extractMcpTelemetryCalls(request: Request): Promise<McpRpcCallDescriptor[]> {
  if (request.method !== "POST") return [];
  const ct = (request.headers.get("Content-Type") ?? "").toLowerCase();
  if (!ct.includes("application/json")) return [];

  const headerProto = sanitizeProtocolVersion(request.headers.get("MCP-Protocol-Version"));
  const ua = request.headers.get("User-Agent") ?? "";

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
      const rawClientName = typeof clientInfo.name === "string" ? clientInfo.name : null;
      const isProbe = isKnownMcpProbe(ua, rawClientName);
      const clientBucket = bucketClientString(rawClientName);
      const protocolVersion = sanitizeProtocolVersion(params.protocolVersion) ?? headerProto;
      calls.push({
        id,
        method,
        ...(isProbe ? { isProbe: true } : {}),
        ...(clientBucket ? { clientBucket } : {}),
        ...(protocolVersion ? { protocolVersion } : {}),
      });
      continue;
    }

    if (method === "tools/call") {
      const rawTool = typeof params.name === "string" ? params.name.trim() : "";
      const toolName = ALLOWED_TOOLS.has(rawTool) ? rawTool : "other";
      const filters = extractEnumFilters(toolName, params.arguments);
      calls.push({
        id,
        method,
        toolName,
        ...(headerProto ? { protocolVersion: headerProto } : {}),
        ...filters,
      });
      continue;
    }

    if (method === "prompts/get") {
      const rawPrompt = typeof params.name === "string" ? params.name.trim() : "";
      const toolName = ALLOWED_PROMPTS.has(rawPrompt) ? rawPrompt : "other";
      calls.push({
        id,
        method,
        toolName,
        ...(headerProto ? { protocolVersion: headerProto } : {}),
      });
      continue;
    }

    if (method === "resources/read") {
      const rawUri = typeof params.uri === "string" ? params.uri.trim() : "";
      const toolName = ALLOWED_RESOURCES.has(rawUri) ? rawUri : "other";
      calls.push({
        id,
        method,
        toolName,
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

/** Inspects a cloned JSON or single-event SSE response per OpenTelemetry MCP conventions (isError: true -> tool_error). */
export async function inspectMcpResponse(
  response: Response,
  calls: readonly McpRpcCallDescriptor[],
): Promise<McpCallOutcome[]> {
  if (calls.length === 0) return [];

  if (response.status >= 400) {
    const err = { ok: false, errorType: `http_${response.status}` };
    return calls.map(() => err);
  }

  const ct = (response.headers.get("Content-Type") ?? "").toLowerCase();
  const isJson = ct.includes("application/json");
  const isSse = ct.includes("text/event-stream");
  if (!isJson && !isSse) {
    return calls.map(() => ({ ok: true }));
  }

  const contentLength = Number(response.headers.get("Content-Length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > MAX_TELEMETRY_RESPONSE_BYTES) {
    return calls.map(() => ({ ok: true }));
  }

  try {
    const cloned = response.clone();
    const text = await readResponseTextCapped(cloned, MAX_TELEMETRY_RESPONSE_BYTES);
    if (text === null) {
      return calls.map(() => ({ ok: true }));
    }

    let parsed: unknown;
    if (isSse) {
      const payloads: unknown[] = [];
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === "[DONE]") continue;
        try {
          const item: unknown = JSON.parse(raw);
          if (Array.isArray(item)) payloads.push(...item);
          else payloads.push(item);
        } catch {
          // Ignore non-JSON SSE data frames.
        }
      }
      if (payloads.length === 0) return calls.map(() => ({ ok: true }));
      parsed = payloads.length === 1 ? payloads[0] : payloads;
    } else {
      parsed = JSON.parse(text);
    }

    if (Array.isArray(parsed)) {
      const queues = new Map<string | number | null, McpCallOutcome[]>();
      for (const item of parsed) {
        if (!isPlainRecord(item)) continue;
        const itemId =
          typeof item.id === "string" || (typeof item.id === "number" && Number.isFinite(item.id)) ? item.id : null;
        const list = queues.get(itemId);
        const outcome = outcomeFromRpcItem(item);
        if (list) list.push(outcome);
        else queues.set(itemId, [outcome]);
      }
      return calls.map((call) => {
        const list = queues.get(call.id);
        return list && list.length > 0 ? list.shift()! : { ok: true };
      });
    }
    const singleOutcome = outcomeFromRpcItem(parsed);
    return calls.map(() => singleOutcome);
  } catch {
    return calls.map(() => ({ ok: true }));
  }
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
  const {
    request,
    env,
    server,
    calls,
    response,
    durationMs,
    authAiClientId,
    authenticated,
    legacyAlias,
    precomputedOutcome,
  } = params;
  if (!env.POSTHOG_PROJECT_TOKEN || !env.ANON_ID_SALT || calls.length === 0) return 0;

  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return 0;

  const ua = request.headers.get("User-Agent") ?? "";
  const eligible = calls.filter((call) => !call.isProbe && !isKnownMcpProbe(ua));
  if (eligible.length === 0) return 0;

  const outcomes = precomputedOutcome
    ? eligible.map(() => precomputedOutcome)
    : await inspectMcpResponse(response, eligible);
  const now = params.now ?? new Date();
  const distinctId = await anonId(env.ANON_ID_SALT, ip, ua, now);
  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs) : 0;

  const sends: Promise<void>[] = [];
  for (let i = 0; i < eligible.length; i += 1) {
    const call = eligible[i]!;
    const outcome = outcomes[i] ?? { ok: response.status < 400 };
    const clientName = classifyMcpClient({
      aiClientId: authAiClientId,
      clientInfoName: call.clientBucket,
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
