/**
 * Stateless Streamable HTTP MCP endpoint for regional Colorado Startups sites.
 * Serves /mcp JSON-RPC 2.0 requests backed by static /data/*.json assets.
 */

export interface Fetcher {
  fetch(input: Request | string): Promise<Response>;
}

export interface Env {
  ASSETS: Fetcher;
  CS_REGION?: string;
  CS_SITE_DOMAIN?: string;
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

const DATA_FILES: Record<string, string> = {
  list_startups: "/data/companies.json",
  list_investors: "/data/investors.json",
  list_sponsors: "/data/sponsor-leaderboard.json",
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
    description: "List investors active in the region.",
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
    description: "Return region metadata and record counts across all five datasets.",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Optional region slug or 'all' (defaults to site region)." },
      },
    },
  },
];

const MCP_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...MCP_HEADERS,
    },
  });
}

function isAllowedOrigin(origin: string, url: URL, env: Env): boolean {
  if (origin === url.origin) return true;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if ((parsed.protocol === "http:" || parsed.protocol === "https:") && (host === "localhost" || host === "127.0.0.1")) {
    return true;
  }
  if (parsed.protocol !== "https:") return false;
  if (env.CS_SITE_DOMAIN && host === env.CS_SITE_DOMAIN.toLowerCase()) {
    return true;
  }
  return host === "coloradostartups.org" || host.endsWith(".coloradostartups.org");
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
      rawInfo && typeof rawInfo.url === "string" && rawInfo.url.startsWith("/")
        ? { ...rawInfo, url: `https://coloradostartups.org${rawInfo.url}` }
        : rawInfo;
    const keys = ["startups", "investors", "sponsors", "resources", "events"];
    const counts = Object.fromEntries(
      keys.map((k, i) => [k, toRows(datasets[i]).filter((r) => matchesDatasetRegion(r, region)).length]),
    );
    return {
      content: [{ type: "text", text: JSON.stringify({ region: region ?? "all", info: regionInfo, counts }) }],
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

export async function handleMcpRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (origin && !isAllowedOrigin(origin, url, env)) {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Forbidden origin" } }, 403);
  }

  if (request.method === "GET") {
    const accept = request.headers.get("Accept") ?? "";
    if (accept.includes("text/html")) {
      return new Response(null, {
        status: 303,
        headers: { Location: new URL("/ai/", url).toString(), ...MCP_HEADERS },
      });
    }
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST", ...MCP_HEADERS },
    });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as JsonRpcRequest).method !== "string") {
    return jsonResponse({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }, 400);
  }

  const rpc = parsed as JsonRpcRequest;
  if (rpc.id === undefined && rpc.method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: MCP_HEADERS });
  }

  const id = rpc.id ?? null;
  if (rpc.method === "initialize") {
    return jsonResponse({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2025-03-26",
        capabilities: { tools: {} },
        serverInfo: {
          name: `colorado-startups-${env.CS_REGION ?? "region"}-mcp`,
          version: "1.0.0",
        },
      },
    });
  }

  if (rpc.method === "notifications/initialized" || rpc.method === "ping") {
    return jsonResponse({ jsonrpc: "2.0", id, result: {} });
  }

  if (rpc.method === "tools/list") {
    return jsonResponse({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  }

  if (rpc.method === "tools/call") {
    const params = rpc.params ?? {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object"
      ? params.arguments
      : {}) as Record<string, unknown>;
    const result = await runTool(name, args, env, url.origin);
    return jsonResponse({ jsonrpc: "2.0", id, result });
  }

  return jsonResponse({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${rpc.method}` } }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      return handleMcpRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
