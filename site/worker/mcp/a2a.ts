// Read-only, OAuth 2.1-protected A2A v1.0 HTTP+JSON SendMessage handler at
// /mcp/message:send. Routes authenticated text queries to the existing
// open-data search() and siteDirectory() helpers with zero AI/Neuron spend
// and zero mutation.
import {
  buildWwwAuthenticateHeader,
  verifyAiConnectorAccessToken,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";

import { readBodyCapped } from "../lib/forms";
import { isRateLimited, webKey } from "../lib/ratelimit";
import { loadOpenData } from "./data";
import { recordMcpTelemetry } from "./telemetry";
import { search, siteDirectory } from "./tools";

export const A2A_SEND_MESSAGE_SUBPATH = "message:send";
export const A2A_SEND_MESSAGE_PATH = "/mcp/message:send";

const MAX_BODY_BYTES = 16_384;
const MAX_QUERY_CHARS = 500;
const MAX_CONTEXT_ID_CHARS = 128;
const MAX_A2A_HITS = 5;

const A2A_CORS_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Access-Control-Allow-Origin", "*"],
  ["Access-Control-Allow-Methods", "POST, OPTIONS"],
  ["Access-Control-Allow-Headers", "Content-Type, Accept, Authorization, A2A-Version"],
  ["Access-Control-Expose-Headers", "WWW-Authenticate"],
];

function a2aHeaders(extra?: ReadonlyArray<readonly [string, string]>): Headers {
  const headers = new Headers([
    ["Content-Type", "application/json; charset=utf-8"],
    ["Cache-Control", "no-store"],
  ]);
  for (const [name, value] of A2A_CORS_HEADERS) headers.set(name, value);
  if (extra) {
    for (const [name, value] of extra) headers.set(name, value);
  }
  return headers;
}

function errorResponse(status: number, message: string, extra?: ReadonlyArray<readonly [string, string]>): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: a2aHeaders(extra),
  });
}

function extractQueryText(payload: unknown): { query: string; contextId: string } | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const message = (payload as { message?: unknown }).message;
  if (!message || typeof message !== "object" || Array.isArray(message)) return null;
  const msg = message as { parts?: unknown; contextId?: unknown };
  if (!Array.isArray(msg.parts) || msg.parts.length === 0) return null;

  const chunks: string[] = [];
  for (const part of msg.parts) {
    if (part && typeof part === "object" && !Array.isArray(part)) {
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string" && text.trim()) {
        chunks.push(text.trim());
      }
    }
  }
  const query = chunks.join(" ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_CHARS);
  if (!query) return null;

  const rawContextId = typeof msg.contextId === "string" ? msg.contextId.trim() : "";
  const contextId =
    rawContextId && rawContextId.length <= MAX_CONTEXT_ID_CHARS ? rawContextId : crypto.randomUUID();
  return { query, contextId };
}

export async function handleA2aSendMessage(
  request: Request,
  env: Env,
  url: URL,
  ctx?: ExecutionContext,
): Promise<Response> {
  const startedAt = Date.now();
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: a2aHeaders() });
  }
  if (request.method !== "POST") {
    return errorResponse(405, "Method not allowed", [["Allow", "POST, OPTIONS"]]);
  }
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, A2A_SEND_MESSAGE_PATH))) {
    return errorResponse(429, "Too many requests. Try again in a minute.", [["Retry-After", "60"]]);
  }

  // Require OAuth 2.1 Bearer auth with 0 D1 reads when Authorization is absent.
  const prmUrl = `${url.origin}/.well-known/oauth-protected-resource/mcp`;
  const authHeader = request.headers.get("Authorization");
  const authChallenge = (
    status: 401 | 403,
    error?: "invalid_token" | "insufficient_scope",
    description?: string,
    scope?: string,
  ) =>
    new Response(
      JSON.stringify({
        error: error ?? "unauthorized",
        error_description:
          description ??
          "A free Colorado Startups account is required to connect an AI agent. Sign in or create an account via OAuth 2.1.",
        login_url: `${url.origin}/login/?mode=signup&next=%2Fconnect%2F`,
        connect_url: `${url.origin}/connect/`,
      }),
      {
        status,
        headers: a2aHeaders([
          [
            "WWW-Authenticate",
            buildWwwAuthenticateHeader({
              resourceMetadataUrl: prmUrl,
              ...(error ? { error } : {}),
              ...(error && description ? { errorDescription: description } : {}),
              ...(scope ? { scope } : {}),
            }),
          ],
          ["Vary", "Authorization"],
        ]),
      },
    );

  if (authHeader === null) {
    return authChallenge(401, undefined, undefined, "mcp:read");
  }
  const trimmed = authHeader.trim();
  const bearerToken = /^Bearer\s+/i.test(trimmed) ? trimmed.replace(/^Bearer\s+/i, "").trim() : "";
  if (!bearerToken) {
    return authChallenge(401, "invalid_token", "Malformed Authorization Bearer header");
  }

  const verified = await verifyAiConnectorAccessToken(env.DB, bearerToken, {
    expectedResource: `${url.origin}/mcp`,
    requiredScopes: ["mcp:read"],
  });
  if (!verified.ok) {
    return verified.code === "insufficient_scope"
      ? authChallenge(403, "insufficient_scope", "Insufficient scope", "mcp:read")
      : authChallenge(401, "invalid_token", "Access token is invalid, expired, or revoked");
  }

  const contentType = (request.headers.get("Content-Type") ?? "").toLowerCase();
  if (!contentType.includes("application/json") && !contentType.includes("application/a2a+json")) {
    return errorResponse(415, "Unsupported Media Type");
  }

  const bytes = await readBodyCapped(request, MAX_BODY_BYTES);
  if (!bytes) {
    return errorResponse(413, "Request body too large");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return errorResponse(400, "Invalid JSON");
  }

  const extracted = extractQueryText(payload);
  if (!extracted) {
    return errorResponse(400, "A2A message must include a non-empty text part");
  }

  const data = await loadOpenData(env.ASSETS);
  const hits = search(data, { words: extracted.query }, url.origin).slice(0, MAX_A2A_HITS);
  const directory = siteDirectory(data, url.origin);

  const summary =
    hits.length > 0
      ? [
          `Colorado Startups MCP is an AI-powered Hero Agent run by Colorado Startups. Found ${hits.length} open-data match(es) for "${extracted.query}":`,
          ...hits.map((h) => `- ${h.name} (${h.type}): ${h.url}`),
        ].join("\n")
      : `Colorado Startups MCP is an AI-powered Hero Agent run by Colorado Startups. No direct open-data matches found for "${extracted.query}". Explore ${directory.discovery.llms_txt} or query the 5 OAuth 2.1 MCP servers listed in parts[1].data.mcp_servers.`;

  const response = new Response(
    JSON.stringify({
      message: {
        messageId: crypto.randomUUID(),
        contextId: extracted.contextId,
        role: "ROLE_AGENT",
        parts: [
          { text: summary },
          {
            data: {
              query: extracted.query,
              hits,
              discovery: directory.discovery,
              mcp_servers: directory.mcp_servers,
            },
          },
        ],
      },
    }),
    { status: 200, headers: a2aHeaders([["Vary", "Authorization"]]) },
  );
  recordMcpTelemetry({
    request,
    env,
    ctx,
    server: "a2a",
    calls: [{ id: null, method: "a2a/message:send", toolName: "a2a_search" }],
    response,
    durationMs: Date.now() - startedAt,
    authAiClientId: verified.aiClientId,
    authenticated: true,
    precomputedOutcome: { ok: true },
  });
  return response;
}
