// SEP-2127 MCP Server Cards served directly by the Worker under /mcp/*/server-card.
// Runs under wrangler.jsonc run_worker_first ("/mcp/*"), so OPTIONS preflight,
// ETag conditional GET (304), and CORS headers work identically across local
// workerd tests and Cloudflare production.
import { isRateLimited, webKey } from "../lib/ratelimit";
import { isKeeperId, type KeeperId } from "./keepers";

export const CANONICAL_ORIGIN = "https://coloradostartups.org";
export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";
export const SERVER_CARD_MEDIA_TYPE = "application/mcp-server-card+json; charset=utf-8";
export const SERVER_CARD_CACHE_CONTROL = "public, max-age=3600";

export const SERVER_CARD_CORS_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Access-Control-Allow-Origin", "*"],
  ["Access-Control-Allow-Methods", "GET, HEAD, OPTIONS"],
  ["Access-Control-Allow-Headers", "Accept, Content-Type, If-None-Match"],
  ["Access-Control-Expose-Headers", "ETag"],
];

export type ServerCardTarget = "coloradostartups" | KeeperId;

export interface ServerCardDocument {
  $schema: typeof SERVER_CARD_SCHEMA;
  name: string;
  title: string;
  description: string;
  version: string;
  remotes: Array<{ type: "streamable-http"; url: string }>;
}

const ORG_NAMESPACE = "io.github.Colorado-Startups";

const CARDS: Readonly<Record<ServerCardTarget, ServerCardDocument>> = {
  coloradostartups: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/coloradostartups`,
    title: "Colorado Startups",
    description: "Colorado Startups MCP is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.2",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp` }],
  },
  leaderbeard: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/leaderbeard`,
    title: "Leaderbeard by Colorado Startups",
    description: "Leaderbeard is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.1",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/leaderbeard` }],
  },
  knowstor: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/knowstor`,
    title: "Knowstor by Colorado Startups",
    description: "Knowstor is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/knowstor` }],
  },
  perkules: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/perkules`,
    title: "Perkules by Colorado Startups",
    description: "Perkules is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/perkules` }],
  },
  calendriel: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/calendriel`,
    title: "Calendriel by Colorado Startups",
    description: "Calendriel is an open-source, AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/calendriel` }],
  },
};

export const SERVER_CARD_TARGETS = Object.keys(CARDS) as readonly ServerCardTarget[];

function fnv1aHex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function makeEtag(body: string): string {
  return `"sc-${fnv1aHex(body, 0x811c9dc5)}${fnv1aHex(body, 0x9e3779b1)}"`;
}

const SERIALIZED: Readonly<Record<ServerCardTarget, { body: string; etag: string; path: string }>> = {
  coloradostartups: (() => {
    const body = JSON.stringify(CARDS.coloradostartups, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/server-card" };
  })(),
  knowstor: (() => {
    const body = JSON.stringify(CARDS.knowstor, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/knowstor/server-card" };
  })(),
  perkules: (() => {
    const body = JSON.stringify(CARDS.perkules, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/perkules/server-card" };
  })(),
  calendriel: (() => {
    const body = JSON.stringify(CARDS.calendriel, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/calendriel/server-card" };
  })(),
  leaderbeard: (() => {
    const body = JSON.stringify(CARDS.leaderbeard, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/leaderbeard/server-card" };
  })(),
};

function withCorsHeaders(extra?: ReadonlyArray<readonly [string, string]>): Headers {
  const headers = new Headers();
  for (const [name, value] of SERVER_CARD_CORS_HEADERS) headers.set(name, value);
  if (extra) {
    for (const [name, value] of extra) headers.set(name, value);
  }
  return headers;
}

export function etagMatches(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const normalizedTarget = etag.replace(/^W\//i, "");
  return ifNoneMatch
    .split(",")
    .map((part) => part.trim())
    .some((candidate) => candidate === "*" || candidate.replace(/^W\//i, "") === normalizedTarget);
}

export function parseServerCardTarget(subpath: string): ServerCardTarget | "invalid" | null {
  if (subpath === "server-card") return "coloradostartups";
  const parts = subpath.split("/");
  if (parts.length === 2 && parts[1] === "server-card") {
    if (isKeeperId(parts[0]!)) return parts[0] as ServerCardTarget;
    if (parts[0] === "resourzeus") return "knowstor";
  }
  if (parts.includes("server-card")) return "invalid";
  return null;
}

export function unknownServerCardResponse(): Response {
  return new Response(JSON.stringify({ error: "Unknown MCP server card" }), {
    status: 404,
    headers: withCorsHeaders([["Content-Type", "application/json; charset=utf-8"]]),
  });
}

export async function handleServerCard(request: Request, target: ServerCardTarget, env: Env): Promise<Response> {
  const entry = SERIALIZED[target];
  const isLegacyKnowstor = new URL(request.url).pathname.replace(/\/+$/, "") === "/mcp/resourzeus/server-card";
  const legacyHeaders: ReadonlyArray<readonly [string, string]> = isLegacyKnowstor
    ? [
        ["Deprecation", "true"],
        ["Link", `<${CANONICAL_ORIGIN}/mcp/knowstor/server-card>; rel="successor-version"`],
      ]
    : [];
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, entry.path))) {
    return new Response(JSON.stringify({ error: "Too many requests. Try again in a minute." }), {
      status: 429,
      headers: withCorsHeaders([
        ["Content-Type", "application/json; charset=utf-8"],
        ["Retry-After", "60"],
        ...legacyHeaders,
      ]),
    });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: withCorsHeaders([["Cache-Control", SERVER_CARD_CACHE_CONTROL], ...legacyHeaders]),
    });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, {
      status: 405,
      headers: withCorsHeaders([["Allow", "GET, HEAD, OPTIONS"], ...legacyHeaders]),
    });
  }

  const sharedHeaders: ReadonlyArray<readonly [string, string]> = [
    ["Content-Type", SERVER_CARD_MEDIA_TYPE],
    ["Cache-Control", SERVER_CARD_CACHE_CONTROL],
    ["ETag", entry.etag],
    ...legacyHeaders,
  ];

  if (etagMatches(request.headers.get("If-None-Match"), entry.etag)) {
    return new Response(null, {
      status: 304,
      headers: withCorsHeaders(sharedHeaders),
    });
  }

  return new Response(request.method === "HEAD" ? null : entry.body, {
    status: 200,
    headers: withCorsHeaders(sharedHeaders),
  });
}
