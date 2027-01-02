import {
  createPairingCode,
  redeemPairingCode,
} from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SERVER_CARD_MEDIA_TYPE, SERVER_CARD_SCHEMA } from "../../../worker/mcp/server-cards";

const BASE = "https://coloradostartups.org";
const RPC_HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
const INIT = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } };

async function rpcBody(res: Response): Promise<any> {
  const text = await res.text();
  if (res.headers.get("Content-Type")?.includes("text/event-stream")) {
    const data = text.split("\n").find((l) => l.startsWith("data: "));
    return JSON.parse(data!.slice(6));
  }
  return JSON.parse(text);
}

const EXPECTED = [
  { id: "coloradostartups", endpoint: "/mcp", cardPath: "/mcp/server-card", title: "Colorado Startups", version: "1.0.2" },
  { id: "leaderbeard", endpoint: "/mcp/leaderbeard", cardPath: "/mcp/leaderbeard/server-card", title: "Leaderbeard by Colorado Startups", version: "1.0.1" },
  { id: "knowstor", endpoint: "/mcp/knowstor", cardPath: "/mcp/knowstor/server-card", title: "Knowstor by Colorado Startups", version: "1.0.0" },
  { id: "perkules", endpoint: "/mcp/perkules", cardPath: "/mcp/perkules/server-card", title: "Perkules by Colorado Startups", version: "1.0.0" },
  { id: "calendriel", endpoint: "/mcp/calendriel", cardPath: "/mcp/calendriel/server-card", title: "Calendriel by Colorado Startups", version: "1.0.0" },
] as const;

describe("SEP-2127 Worker Server Cards", () => {
  let sharedMemberId = "";
  let authHeaders: Record<string, string> = RPC_HEADERS;

  beforeAll(async () => {
    sharedMemberId = `sc-test-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, created_at, updated_at, email_verified_at)
       VALUES (?, ?, 'Server Card Tester', ?, ?, ?)`,
    )
      .bind(sharedMemberId, `${sharedMemberId}@example.org`, nowIso, nowIso, nowIso)
      .run();
    const pair = await createPairingCode(env.DB, {
      memberId: sharedMemberId,
      aiClientId: "hermes",
      scopes: ["mcp:read"],
      resource: `${BASE}/mcp`,
    });
    if (!pair.ok) throw new Error(`pairing create failed: ${pair.code}`);
    const redeemed = await redeemPairingCode(env.DB, { pairingCode: pair.pairingCode });
    if (!redeemed.ok) throw new Error(`pairing redeem failed: ${redeemed.code}`);
    authHeaders = { ...RPC_HEADERS, Authorization: `Bearer ${redeemed.accessToken}` };
  });

  afterAll(async () => {
    if (sharedMemberId) {
      await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(sharedMemberId).run();
    }
  });

  for (const spec of EXPECTED) {
    it(`${spec.cardPath} serves a conforming SEP-2127 card matching runtime serverInfo`, async () => {
      const res = await SELF.fetch(`${BASE}${spec.cardPath}`, {
        headers: { Origin: "https://evil.example", Accept: "text/html, application/mcp-server-card+json" },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe(SERVER_CARD_MEDIA_TYPE);
      expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD, OPTIONS");
      expect(res.headers.get("Access-Control-Allow-Headers")).toContain("If-None-Match");
      expect(res.headers.get("Access-Control-Expose-Headers")).toBe("ETag");
      const etag = res.headers.get("ETag");
      expect(etag).toMatch(/^"sc-[0-9a-f]{16}"$/);

      const card = (await res.json()) as Record<string, any>;
      expect(card.$schema).toBe(SERVER_CARD_SCHEMA);
      expect(card.name).toBe(`io.github.Colorado-Startups/${spec.id}`);
      expect(card.title).toBe(spec.title);
      expect(card.title.length).toBeLessThanOrEqual(100);
      expect(card.description.length).toBeLessThanOrEqual(100);
      expect(card.description).toContain("AI-powered Hero Agent run by Colorado Startups");
      expect(card.version).toBe(spec.version);
      expect(card.remotes).toEqual([{ type: "streamable-http", url: `${BASE}${spec.endpoint}` }]);

      const initRes = await SELF.fetch(`${BASE}${spec.endpoint}`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: INIT }),
      });
      const initBody = await rpcBody(initRes);
      expect(initBody.result.serverInfo.title).toBe(card.title);
      expect(initBody.result.serverInfo.version).toBe(card.version);
    });

    it(`${spec.cardPath} handles OPTIONS preflight, conditional If-None-Match (304), HEAD, and 405`, async () => {
      const opt = await SELF.fetch(`${BASE}${spec.cardPath}`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://external.example",
          "Access-Control-Request-Method": "GET",
          "Access-Control-Request-Headers": "If-None-Match",
        },
      });
      expect(opt.status).toBe(204);
      expect(await opt.text()).toBe("");
      expect(opt.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(opt.headers.get("Access-Control-Allow-Headers")).toContain("If-None-Match");
      expect(opt.headers.get("Access-Control-Expose-Headers")).toBe("ETag");

      const first = await SELF.fetch(`${BASE}${spec.cardPath}`);
      const etag = first.headers.get("ETag")!;

      for (const headerValue of [etag, `W/${etag}`, `"other", W/${etag}`, "*"]) {
        const cond = await SELF.fetch(`${BASE}${spec.cardPath}`, { headers: { "If-None-Match": headerValue } });
        expect(cond.status, headerValue).toBe(304);
        expect(await cond.text()).toBe("");
        expect(cond.headers.get("ETag")).toBe(etag);
        expect(cond.headers.get("Access-Control-Allow-Origin")).toBe("*");
      }

      const head = await SELF.fetch(`${BASE}${spec.cardPath}`, { method: "HEAD" });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe("");
      expect(head.headers.get("ETag")).toBe(etag);

      const post = await SELF.fetch(`${BASE}${spec.cardPath}`, { method: "POST", body: "{}" });
      expect(post.status).toBe(405);
      expect(post.headers.get("Allow")).toBe("GET, HEAD, OPTIONS");
      expect(post.headers.get("Access-Control-Allow-Origin")).toBe("*");
    });
  }

  it("serves legacy /mcp/resourzeus/server-card with Deprecation and Link successor headers", async () => {
    const res = await SELF.fetch(`${BASE}/mcp/resourzeus/server-card`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Deprecation")).toBe("true");
    expect(res.headers.get("Link")).toBe(`<${BASE}/mcp/knowstor/server-card>; rel="successor-version"`);
    const card = (await res.json()) as Record<string, any>;
    expect(card.name).toBe("io.github.Colorado-Startups/knowstor");
  });

  it("serves root SEP-2127 alias /.well-known/mcp/server-card.json matching /mcp/server-card", async () => {
    const [canonical, alias] = await Promise.all([
      SELF.fetch(`${BASE}/mcp/server-card`),
      SELF.fetch(`${BASE}/.well-known/mcp/server-card.json`),
    ]);
    expect(alias.status).toBe(200);
    expect(alias.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(alias.headers.get("ETag")).toBe(canonical.headers.get("ETag"));
    expect(await alias.json()).toEqual(await canonical.json());
  });

  it("returns 404 with CORS headers for unknown, retired, or malformed server-card routes", async () => {
    for (const badPath of [
      "/mcp/not-a-keeper/server-card",
      "/mcp/eventus/server-card",
      "/mcp/resourcus/server-card",
      "/mcp/perkus/server-card",
      "/mcp/ascendus/server-card",
      "/mcp/venturus/server-card",
      "/mcp/sponsorus/server-card",
      "/mcp/mentorus/server-card",
      "/mcp/calendriel/server-card/extra",
    ]) {
      const res = await SELF.fetch(`${BASE}${badPath}`);
      expect(res.status, badPath).toBe(404);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await res.json()).toEqual({ error: "Unknown MCP server card" });
    }
  });
});
