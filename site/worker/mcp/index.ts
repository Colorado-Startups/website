// /mcp and /mcp/<keeper>: the site's keyless, read-only MCP servers
// (Streamable HTTP, stateless). worker/index.ts routes the paths here;
// wrangler.jsonc lists them in run_worker_first. Two checks: a browser Origin
// must be this site's own host (the MCP spec's DNS-rebinding rule; AI clients
// often send no Origin), then MCP_RATE_LIMIT per IP, which fails open like
// every limiter here (lib/ratelimit.ts). No tool spends money: they read the
// /data/*.json files through ASSETS (data.ts).
import {
  buildWwwAuthenticateHeader,
  verifyAiConnectorAccessToken,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { originValidationResponse } from "@modelcontextprotocol/server";

import { isRateLimited, webKey } from "../lib/ratelimit";
import { withLiveEvents } from "../lib/live-events";
import { A2A_SEND_MESSAGE_SUBPATH, handleA2aSendMessage } from "./a2a";
import { loadOpenData } from "./data";
import { isKeeperId, keeperMcpHandler, type KeeperId } from "./keepers";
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

  if (subpath === A2A_SEND_MESSAGE_SUBPATH) {
    if (request.method !== "OPTIONS") {
      const rejected = originValidationResponse(request, allowedHosts(url.hostname));
      if (rejected) return rejected;
    }
    return handleA2aSendMessage(request, env, url);
  }

  const isRoot = subpath === "";
  let keeper: KeeperId | null = null;
  if (!isRoot && !subpath.includes("/") && isKeeperId(subpath)) keeper = subpath;
  if (!isRoot && !keeper) return unknownServer();

  const accept = request.headers.get("Accept") ?? "";
  if (request.method === "GET" && accept.includes("text/html")) {
    if (keeper === "leaderbeard") {
      return new Response(null, { status: 303, headers: { Location: "/leaderbeard-app/" } });
    }
    return new Response(null, { status: 303, headers: { Location: keeper ? `${MCP_HUMAN_PAGE}#${keeper}` : MCP_HUMAN_PAGE } });
  }
  const rejected = originValidationResponse(request, allowedHosts(url.hostname));
  if (rejected) return rejected;
  const canonicalPath = isRoot ? MCP_PATH : `${MCP_PATH}/${keeper}`;
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, canonicalPath))) {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  // Split-auth: keep anonymous read-only /mcp* 100% keyless (0 D1 reads when no
  // Authorization header is sent). When an Authorization header IS sent, validate
  // it strictly and never downgrade an invalid/expired/revoked token to anonymous.
  const authHeader = request.headers.get("Authorization");
  const hasAuthHeader = authHeader !== null;
  if (hasAuthHeader) {
    const prmUrl = `${url.origin}/.well-known/oauth-protected-resource${canonicalPath}`;
    const trimmed = authHeader.trim();
    const bearerToken = /^Bearer\s+/i.test(trimmed) ? trimmed.replace(/^Bearer\s+/i, "").trim() : "";
    if (!bearerToken) {
      return Response.json(
        { error: "invalid_token" },
        {
          status: 401,
          headers: {
            "WWW-Authenticate": buildWwwAuthenticateHeader({
              resourceMetadataUrl: prmUrl,
              error: "invalid_token",
              errorDescription: "Malformed Authorization Bearer header",
            }),
            "Cache-Control": "no-store",
            Vary: "Authorization",
          },
        },
      );
    }

    const verified = await verifyAiConnectorAccessToken(env.DB, bearerToken, {
      expectedResource: `${url.origin}${canonicalPath}`,
      requiredScopes: ["mcp:read"],
    });
    if (!verified.ok) {
      if (verified.code === "insufficient_scope") {
        return Response.json(
          { error: "insufficient_scope" },
          {
            status: 403,
            headers: {
              "WWW-Authenticate": buildWwwAuthenticateHeader({
                resourceMetadataUrl: prmUrl,
                error: "insufficient_scope",
                scope: "mcp:read",
              }),
              "Cache-Control": "no-store",
              Vary: "Authorization",
            },
          },
        );
      }
      return Response.json(
        { error: "invalid_token" },
        {
          status: 401,
          headers: {
            "WWW-Authenticate": buildWwwAuthenticateHeader({
              resourceMetadataUrl: prmUrl,
              error: "invalid_token",
              errorDescription: "Access token is invalid, expired, or revoked",
            }),
            "Cache-Control": "no-store",
            Vary: "Authorization",
          },
        },
      );
    }
  }

  const baseData = await loadOpenData(env.ASSETS);
  const data = isRoot || keeper === "calendriel" ? await withLiveEvents(baseData, env.DB) : baseData;
  const handler = isRoot
    ? mcpHandler(data, url.origin)
    : keeperMcpHandler(keeper!, data, url.origin, undefined, env.DB);
  const res = await handler.fetch(request);
  if (!hasAuthHeader) return res;
  const headers = new Headers(res.headers);
  headers.append("Vary", "Authorization");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
