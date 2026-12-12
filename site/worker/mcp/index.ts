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
import { calendrielMcpHandler, isKeeperId, keeperMcpHandler, leaderbeardMcpHandler, type KeeperId } from "./keepers";
import { mcpHandler } from "./server";
import { handleServerCard, parseServerCardTarget, unknownServerCardResponse } from "./server-cards";

export const MCP_PATH = "/mcp";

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

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const subpath = url.pathname === MCP_PATH ? "" : url.pathname.slice(MCP_PATH.length + 1).replace(/\/+$/, "");
  const serverCardTarget = parseServerCardTarget(subpath);
  if (serverCardTarget === "invalid") return unknownServerCardResponse();
  if (serverCardTarget) return handleServerCard(request, serverCardTarget, env);

  const isRoot = subpath === "";
  const isCalendriel = subpath === "calendriel";
  const isLeaderbeard = subpath === "leaderbeard";
  let keeper: KeeperId | null = null;
  if (!isRoot && !isCalendriel && !isLeaderbeard && !subpath.includes("/") && isKeeperId(subpath)) keeper = subpath;
  if (!isRoot && !isCalendriel && !isLeaderbeard && !keeper) return unknownServer();

  const accept = request.headers.get("Accept") ?? "";
  if (request.method === "GET" && accept.includes("text/html")) {
    if (isLeaderbeard) {
      return new Response(null, { status: 303, headers: { Location: "/leaderbeard-app/" } });
    }
    const hashTarget = isCalendriel ? "calendriel" : keeper;
    return new Response(null, { status: 303, headers: { Location: hashTarget ? `${MCP_HUMAN_PAGE}#${hashTarget}` : MCP_HUMAN_PAGE } });
  }
  const rejected = originValidationResponse(request, allowedHosts(url.hostname));
  if (rejected) return rejected;
  const canonicalPath = isRoot
    ? MCP_PATH
    : isLeaderbeard
      ? `${MCP_PATH}/leaderbeard`
      : isCalendriel
        ? `${MCP_PATH}/calendriel`
        : `${MCP_PATH}/${keeper}`;
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, canonicalPath))) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }
  const data = await loadOpenData(env.ASSETS);
  const handler = isRoot
    ? mcpHandler(data, url.origin)
    : isLeaderbeard
      ? leaderbeardMcpHandler(data, url.origin, undefined, env.DB)
      : isCalendriel
        ? calendrielMcpHandler(data, url.origin)
        : keeperMcpHandler(keeper!, data, url.origin, undefined, env.DB);
  return handler.fetch(request);
}
