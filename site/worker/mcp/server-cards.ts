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

export type ServerCardTarget = "coloradostartups" | KeeperId | "calendriel" | "leaderbeard";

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
    version: "1.0.1",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp` }],
  },
  eventus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/eventus`,
    title: "Eventus by Colorado Startups",
    description: "Eventus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/eventus` }],
  },
  resourcus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/resourcus`,
    title: "Resourcus by Colorado Startups",
    description: "Resourcus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/resourcus` }],
  },
  perkus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/perkus`,
    title: "Perkus by Colorado Startups",
    description: "Perkus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/perkus` }],
  },
  ascendus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/ascendus`,
    title: "Ascendus by Colorado Startups",
    description: "Ascendus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/ascendus` }],
  },
  venturus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/venturus`,
    title: "Venturus by Colorado Startups",
    description: "Venturus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/venturus` }],
  },
  sponsorus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/sponsorus`,
    title: "Sponsorus by Colorado Startups",
    description: "Sponsorus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/sponsorus` }],
  },
  mentorus: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/mentorus`,
    title: "Mentorus by Colorado Startups",
    description: "Mentorus is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/mentorus` }],
  },
  calendriel: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/calendriel`,
    title: "Calendriel by Colorado Startups",
    description: "Calendriel is an open-source, AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.0",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/calendriel` }],
  },
  leaderbeard: {
    $schema: SERVER_CARD_SCHEMA,
    name: `${ORG_NAMESPACE}/leaderbeard`,
    title: "Leaderbeard by Colorado Startups",
    description: "Leaderbeard is an AI-powered Hero Agent run by Colorado Startups.",
    version: "1.0.1",
    remotes: [{ type: "streamable-http", url: `${CANONICAL_ORIGIN}/mcp/leaderbeard` }],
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
  eventus: (() => {
    const body = JSON.stringify(CARDS.eventus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/eventus/server-card" };
  })(),
  resourcus: (() => {
    const body = JSON.stringify(CARDS.resourcus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/resourcus/server-card" };
  })(),
  perkus: (() => {
    const body = JSON.stringify(CARDS.perkus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/perkus/server-card" };
  })(),
  ascendus: (() => {
    const body = JSON.stringify(CARDS.ascendus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/ascendus/server-card" };
  })(),
  venturus: (() => {
    const body = JSON.stringify(CARDS.venturus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/venturus/server-card" };
  })(),
  sponsorus: (() => {
    const body = JSON.stringify(CARDS.sponsorus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/sponsorus/server-card" };
  })(),
  mentorus: (() => {
    const body = JSON.stringify(CARDS.mentorus, null, 2) + "\n";
    return { body, etag: makeEtag(body), path: "/mcp/mentorus/server-card" };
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
  if (
    parts.length === 2 &&
    parts[1] === "server-card" &&
    (parts[0] === "calendriel" || parts[0] === "leaderbeard" || isKeeperId(parts[0]!))
  ) {
    return parts[0] as ServerCardTarget;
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
  if (await isRateLimited(env.MCP_RATE_LIMIT, webKey(request, entry.path))) {
    return new Response(JSON.stringify({ error: "Too many requests. Try again in a minute." }), {
      status: 429,
      headers: withCorsHeaders([
        ["Content-Type", "application/json; charset=utf-8"],
        ["Retry-After", "60"],
      ]),
    });
  }

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: withCorsHeaders([["Cache-Control", SERVER_CARD_CACHE_CONTROL]]),
    });
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, {
      status: 405,
      headers: withCorsHeaders([["Allow", "GET, HEAD, OPTIONS"]]),
    });
  }

  const sharedHeaders: ReadonlyArray<readonly [string, string]> = [
    ["Content-Type", SERVER_CARD_MEDIA_TYPE],
    ["Cache-Control", SERVER_CARD_CACHE_CONTROL],
    ["ETag", entry.etag],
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
