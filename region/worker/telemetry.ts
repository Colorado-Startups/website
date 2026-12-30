/**
 * Self-contained, probe-filtered, zero-PII PostHog usage telemetry for regional .co MCP Workers.
 * Zero node:* imports. Mirrors site/worker/mcp/telemetry.ts privacy guarantees:
 * no cookies, no IP or location stored or sent, daily rotating anonId hash,
 * $process_person_profile: false, $geoip_disable: true, strict allow-lists,
 * no raw User-Agent, and no free-text arguments.
 */

export const POSTHOG_CAPTURE_URL = "https://us.i.posthog.com/i/v0/e/";
export const MCP_EVENT_NAME = "mcp_call";

const FORWARD_TIMEOUT_MS = 3000;
const PROTOCOL_VERSION_RE = /^\d{4}-\d{2}-\d{2}$/;
const ENUM_TOKEN = /^[a-z0-9_-]{1,32}$/;
const KEPT_METHODS = new Set<string>(["initialize", "tools/call", "resources/read", "prompts/get"]);
const ALLOWED_REGIONS = new Set<string>([
  "photon-mountain",
  "fluxon-ridge",
  "plasma-prairie",
  "neuron-basin",
  "graviton-upland",
  "therma-mesa",
  "zeolite-plateau",
  "elsewhere",
  "all",
]);

const ALLOWED_TOOLS = new Set<string>([
  "list_startups",
  "list_investors",
  "list_angel_investors",
  "list_sponsors",
  "list_mentors",
  "list_resources",
  "list_events",
  "get_region_summary",
  "list_anchors",
]);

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

export interface RegionalTelemetryEnv {
  CS_REGION?: string;
  POSTHOG_PROJECT_TOKEN?: string;
  ANON_ID_SALT?: string;
}

export interface RegionalRpcDescriptor {
  id: string | number | null;
  method: string;
  toolName?: string;
  clientBucket?: string;
  isProbe?: boolean;
  protocolVersion?: string;
  regionFilter?: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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

export function isKnownMcpProbe(userAgent: string, clientName?: string | null): boolean {
  const ua = (userAgent ?? "").toLowerCase();
  const cn = (clientName ?? "").toLowerCase();
  for (const probe of KNOWN_MCP_PROBES) {
    if (ua.includes(probe) || (cn && cn.includes(probe))) return true;
  }
  return false;
}

export function classifyMcpClient(opts: {
  clientInfoName?: string | null;
  userAgent?: string | null;
}): string {
  return bucketClientString(opts.clientInfoName) ?? bucketClientString(opts.userAgent) ?? "other";
}

async function anonId(salt: string, ip: string, userAgent: string, now: Date): Promise<string> {
  const utcDay = now.toISOString().slice(0, 10);
  const input = new TextEncoder().encode(`${salt}\n${utcDay}\n${ip}\n${userAgent}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function extractRegionalTelemetryCalls(
  parsed: unknown,
  headerProto?: string | null,
  userAgent = "",
): RegionalRpcDescriptor[] {
  const messages = Array.isArray(parsed) ? parsed.slice(0, 20) : [parsed];
  const proto = sanitizeProtocolVersion(headerProto);
  const calls: RegionalRpcDescriptor[] = [];

  for (const msg of messages) {
    if (!isPlainRecord(msg)) continue;
    const method = typeof msg.method === "string" ? msg.method : "";
    if (!KEPT_METHODS.has(method)) continue;

    const id =
      typeof msg.id === "string" || (typeof msg.id === "number" && Number.isFinite(msg.id)) ? msg.id : null;
    const params = isPlainRecord(msg.params) ? msg.params : {};

    if (method === "initialize") {
      const clientInfo = isPlainRecord(params.clientInfo) ? params.clientInfo : {};
      const rawClientName = typeof clientInfo.name === "string" ? clientInfo.name : null;
      const isProbe = isKnownMcpProbe(userAgent, rawClientName);
      const clientBucket = bucketClientString(rawClientName);
      const protocolVersion = sanitizeProtocolVersion(params.protocolVersion) ?? proto;
      calls.push({
        id,
        method,
        ...(isProbe ? { isProbe: true } : {}),
        ...(clientBucket ? { clientBucket } : {}),
        ...(protocolVersion ? { protocolVersion } : {}),
      });
    } else if (method === "tools/call") {
      const rawTool = typeof params.name === "string" ? params.name.trim() : "";
      const toolName = ALLOWED_TOOLS.has(rawTool) ? rawTool : "other";
      const args = isPlainRecord(params.arguments) ? params.arguments : {};
      const rawRegion = typeof args.region === "string" ? args.region.trim().toLowerCase() : undefined;
      const regionFilter = rawRegion && ALLOWED_REGIONS.has(rawRegion) && ENUM_TOKEN.test(rawRegion)
        ? rawRegion
        : undefined;
      calls.push({
        id,
        method,
        toolName,
        ...(proto ? { protocolVersion: proto } : {}),
        ...(regionFilter ? { regionFilter } : {}),
      });
    } else if (method === "prompts/get" || method === "resources/read") {
      calls.push({
        id,
        method,
        toolName: "other",
        ...(proto ? { protocolVersion: proto } : {}),
      });
    }
  }

  return calls;
}

function outcomeFromRpcBody(body: unknown): { ok: boolean; errorType?: string } {
  if (!isPlainRecord(body)) return { ok: true };
  if (isPlainRecord(body.error)) {
    const code = body.error.code;
    return {
      ok: false,
      errorType: typeof code === "number" || typeof code === "string" ? String(code) : "rpc_error",
    };
  }
  if (isPlainRecord(body.result) && body.result.isError === true) {
    return { ok: false, errorType: "tool_error" };
  }
  return { ok: true };
}

export async function recordRegionalMcpTelemetryAsync(params: {
  request: Request;
  env: RegionalTelemetryEnv;
  calls: readonly RegionalRpcDescriptor[];
  responseBody: unknown;
  httpStatus: number;
  durationMs: number;
  now?: Date;
}): Promise<number> {
  const { request, env, calls, responseBody, httpStatus, durationMs } = params;
  if (!env.POSTHOG_PROJECT_TOKEN || !env.ANON_ID_SALT || calls.length === 0) return 0;

  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return 0;

  const ua = request.headers.get("User-Agent") ?? "";
  const eligible = calls.filter((c) => !c.isProbe && !isKnownMcpProbe(ua));
  if (eligible.length === 0) return 0;

  const now = params.now ?? new Date();
  const distinctId = await anonId(env.ANON_ID_SALT, ip, ua, now);
  const rawRegion = (env.CS_REGION ?? "").trim().toLowerCase();
  const server = `region:${ALLOWED_REGIONS.has(rawRegion) ? rawRegion : "unknown"}`;
  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs) : 0;

  const queues = new Map<string | number | null, Array<{ ok: boolean; errorType?: string }>>();
  if (Array.isArray(responseBody)) {
    for (const item of responseBody) {
      if (!isPlainRecord(item)) continue;
      const itemId =
        typeof item.id === "string" || (typeof item.id === "number" && Number.isFinite(item.id)) ? item.id : null;
      const list = queues.get(itemId);
      const outcome = outcomeFromRpcBody(item);
      if (list) list.push(outcome);
      else queues.set(itemId, [outcome]);
    }
  }

  const singleOutcome = Array.isArray(responseBody) ? null : outcomeFromRpcBody(responseBody);

  const sends: Promise<void>[] = [];
  for (const call of eligible) {
    const queued = queues.get(call.id);
    const outcome = httpStatus >= 400
      ? { ok: false, errorType: `http_${httpStatus}` }
      : singleOutcome ?? (queued && queued.length > 0 ? queued.shift()! : { ok: true });
    const properties: Record<string, string | number | boolean> = {
      mcp_server: server,
      mcp_method: call.method,
      client_name: classifyMcpClient({ clientInfoName: call.clientBucket, userAgent: ua }),
      auth_mode: "anonymous",
      http_status: httpStatus,
      ok: outcome.ok,
      duration_ms: safeDuration,
      $process_person_profile: false,
      $geoip_disable: true,
    };
    if (call.toolName) properties.tool_name = call.toolName;
    if (call.protocolVersion) properties.protocol_version = call.protocolVersion;
    if (call.regionFilter) properties.region_filter = call.regionFilter;
    if (!outcome.ok && outcome.errorType) properties.error_type = outcome.errorType;

    sends.push(
      fetch(POSTHOG_CAPTURE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: env.POSTHOG_PROJECT_TOKEN,
          event: MCP_EVENT_NAME,
          distinct_id: distinctId,
          timestamp: now.toISOString(),
          properties,
        }),
        signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
      })
        .then(async (res) => {
          if (!res.ok) console.error(`regional mcp telemetry: PostHog answered ${res.status}`);
          await res.body?.cancel().catch(() => {});
        })
        .catch((err) => {
          console.error("regional mcp telemetry:", err instanceof Error ? err.message : String(err));
        }),
    );
  }

  await Promise.all(sends);
  return sends.length;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export function recordRegionalMcpTelemetry(params: {
  request: Request;
  env: RegionalTelemetryEnv;
  ctx?: ExecutionContextLike;
  calls: readonly RegionalRpcDescriptor[];
  responseBody: unknown;
  httpStatus: number;
  durationMs: number;
  now?: Date;
}): void {
  if (!params.env.POSTHOG_PROJECT_TOKEN || !params.env.ANON_ID_SALT || params.calls.length === 0) return;
  if (!params.request.headers.get("CF-Connecting-IP")) return;

  const task = recordRegionalMcpTelemetryAsync(params).catch((err) => {
    console.error("regional mcp telemetry:", err instanceof Error ? err.message : String(err));
  });
  if (params.ctx) {
    params.ctx.waitUntil(task);
  }
}
