/**
 * Self-contained, probe-filtered, zero-PII PostHog usage telemetry for regional .co MCP Workers.
 * Zero node:* imports. Mirrors site/worker/mcp/telemetry.ts privacy guarantees:
 * no cookies, no IP stored or sent, daily rotating anonId hash, $process_person_profile: false,
 * $geoip_disable: true, no raw User-Agent, and no free-text arguments.
 */

export const POSTHOG_CAPTURE_URL = "https://us.i.posthog.com/i/v0/e/";
export const MCP_EVENT_NAME = "mcp_call";

const FORWARD_TIMEOUT_MS = 3000;
const SLUG_TOKEN = /^[a-z0-9._-]{1,40}$/;
const ENUM_TOKEN = /^[a-z0-9_-]{1,32}$/;
const TOOL_TOKEN = /^[a-z0-9._-]{1,64}$/;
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
  clientInfoName?: string;
  protocolVersion?: string;
  regionFilter?: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeSlug(raw: unknown, pattern: RegExp = SLUG_TOKEN, maxLen = 40): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen);
  return cleaned && pattern.test(cleaned) ? cleaned : undefined;
}

export function isKnownMcpProbe(userAgent: string, clientName?: string | null): boolean {
  const ua = userAgent.toLowerCase();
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
  const initName = sanitizeSlug(opts.clientInfoName, SLUG_TOKEN, 40);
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

async function anonId(salt: string, ip: string, userAgent: string, now: Date): Promise<string> {
  const utcDay = now.toISOString().slice(0, 10);
  const input = new TextEncoder().encode(`${salt}\n${utcDay}\n${ip}\n${userAgent}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
  return Array.from(digest.subarray(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function extractRegionalTelemetryCalls(parsed: unknown, headerProto?: string | null): RegionalRpcDescriptor[] {
  const messages = Array.isArray(parsed) ? parsed.slice(0, 20) : [parsed];
  const proto = sanitizeSlug(headerProto, SLUG_TOKEN, 40);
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
      const clientInfoName = sanitizeSlug(clientInfo.name, SLUG_TOKEN, 40);
      const protocolVersion = sanitizeSlug(params.protocolVersion, SLUG_TOKEN, 40) ?? proto;
      calls.push({
        id,
        method,
        ...(clientInfoName ? { clientInfoName } : {}),
        ...(protocolVersion ? { protocolVersion } : {}),
      });
    } else if (method === "tools/call") {
      const toolName = sanitizeSlug(params.name, TOOL_TOKEN, 64);
      const args = isPlainRecord(params.arguments) ? params.arguments : {};
      const rawRegion = typeof args.region === "string" ? args.region.trim().toLowerCase() : undefined;
      const regionFilter = rawRegion && ALLOWED_REGIONS.has(rawRegion) && ENUM_TOKEN.test(rawRegion)
        ? rawRegion
        : undefined;
      calls.push({
        id,
        method,
        ...(toolName ? { toolName } : {}),
        ...(proto ? { protocolVersion: proto } : {}),
        ...(regionFilter ? { regionFilter } : {}),
      });
    } else if (method === "prompts/get") {
      const toolName = sanitizeSlug(params.name, TOOL_TOKEN, 64);
      calls.push({ id, method, ...(toolName ? { toolName } : {}), ...(proto ? { protocolVersion: proto } : {}) });
    } else if (method === "resources/read") {
      calls.push({ id, method, ...(proto ? { protocolVersion: proto } : {}) });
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
  const eligible = calls.filter((c) => !isKnownMcpProbe(ua, c.clientInfoName));
  if (eligible.length === 0) return 0;

  const now = params.now ?? new Date();
  const distinctId = await anonId(env.ANON_ID_SALT, ip, ua, now);
  const server = `region:${sanitizeSlug(env.CS_REGION, ENUM_TOKEN, 32) ?? "unknown"}`;
  const cfCountryRaw = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  const country = typeof cfCountryRaw === "string" && /^[A-Z]{2}$/.test(cfCountryRaw) ? cfCountryRaw : undefined;
  const safeDuration = Number.isFinite(durationMs) && durationMs >= 0 ? Math.round(durationMs) : 0;

  const byId = new Map<string | number | null, { ok: boolean; errorType?: string }>();
  if (Array.isArray(responseBody)) {
    for (const item of responseBody) {
      if (!isPlainRecord(item)) continue;
      const itemId =
        typeof item.id === "string" || (typeof item.id === "number" && Number.isFinite(item.id)) ? item.id : null;
      byId.set(itemId, outcomeFromRpcBody(item));
    }
  } else {
    const single = outcomeFromRpcBody(responseBody);
    for (const call of eligible) byId.set(call.id, single);
  }

  const sends: Promise<void>[] = [];
  for (const call of eligible) {
    const outcome = httpStatus >= 400
      ? { ok: false, errorType: `http_${httpStatus}` }
      : (byId.get(call.id) ?? { ok: true });
    const properties: Record<string, string | number | boolean> = {
      mcp_server: server,
      mcp_method: call.method,
      client_name: classifyMcpClient({ clientInfoName: call.clientInfoName, userAgent: ua }),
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
    if (country) properties.country = country;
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
