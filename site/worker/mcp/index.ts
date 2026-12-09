// /mcp and /mcp/<keeper>: the site's keyless, read-only MCP servers
// (Streamable HTTP, stateless). worker/index.ts routes the paths here;
// wrangler.jsonc lists them in run_worker_first. Two checks: a browser Origin
// must be this site's own host (the MCP spec's DNS-rebinding rule; AI clients
// often send no Origin), then MCP_RATE_LIMIT per IP, which fails open like
// every limiter here (lib/ratelimit.ts). No tool spends money: they read the
// /data/*.json files through ASSETS (data.ts).
import { originValidationResponse } from "@modelcontextprotocol/server";

import { isRateLimited, webKey } from "../lib/ratelimit";
import { loadOpenData } from "./data";
import { isKeeperId, keeperMcpHandler, type KeeperId } from "./keepers";
import { mcpHandler } from "./server";

export const MCP_PATH = "/mcp";

/** Where a person who opens /mcp in a browser lands: the connect steps. */
const MCP_HUMAN_PAGE = "/connect/";

function unknownServer(): Response {
  return Response.json(
    { jsonrpc: "2.0", id: null, error: { code: -32601, message: "Unknown MCP server" } },
    { status: 404 },
  );
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const subpath = url.pathname === MCP_PATH ? "" : url.pathname.slice(MCP_PATH.length + 1).replace(/\/$/, "");
  const isRoot = subpath === "";
  let keeper: KeeperId | null = null;
  if (!isRoot && !subpath.includes("/") && isKeeperId(subpath)) keeper = subpath;
  if (!isRoot && !keeper) return unknownServer();

  const accept = request.headers.get("Accept") ?? "";
  if (request.method === "GET" && accept.includes("text/html")) {
    const location = isRoot ? MCP_HUMAN_PAGE : `${MCP_HUMAN_PAGE}#${keeper}`;
    return new Response(null, { status: 303, headers: { Location: location } });
  }
  // The host that served this request: production or staging, whichever it is.
  const rejected = originValidationResponse(request, [url.hostname]);
  if (rejected) return rejected;
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, url.pathname))) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  const data = await loadOpenData(env.ASSETS);
  const handler = isRoot ? mcpHandler(data, url.origin) : keeperMcpHandler(keeper!, data, url.origin);
  return handler.fetch(request);
}
