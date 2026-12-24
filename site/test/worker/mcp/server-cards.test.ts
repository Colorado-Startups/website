import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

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
  { id: "coloradostartups", endpoint: "/mcp", cardPath: "/mcp/server-card", title: "Colorado Startups", version: "1.0.1" },
  { id: "eventus", endpoint: "/mcp/eventus", cardPath: "/mcp/eventus/server-card", title: "Eventus by Colorado Startups", version: "1.0.0" },
  { id: "resourcus", endpoint: "/mcp/resourcus", cardPath: "/mcp/resourcus/server-card", title: "Resourcus by Colorado Startups", version: "1.0.0" },
  { id: "perkus", endpoint: "/mcp/perkus", cardPath: "/mcp/perkus/server-card", title: "Perkus by Colorado Startups", version: "1.0.0" },
  { id: "ascendus", endpoint: "/mcp/ascendus", cardPath: "/mcp/ascendus/server-card", title: "Ascendus by Colorado Startups", version: "1.0.0" },
  { id: "venturus", endpoint: "/mcp/venturus", cardPath: "/mcp/venturus/server-card", title: "Venturus by Colorado Startups", version: "1.0.0" },
  { id: "sponsorus", endpoint: "/mcp/sponsorus", cardPath: "/mcp/sponsorus/server-card", title: "Sponsorus by Colorado Startups", version: "1.0.0" },
  { id: "mentorus", endpoint: "/mcp/mentorus", cardPath: "/mcp/mentorus/server-card", title: "Mentorus by Colorado Startups", version: "1.0.0" },
  { id: "calendriel", endpoint: "/mcp/calendriel", cardPath: "/mcp/calendriel/server-card", title: "Calendriel by Colorado Startups", version: "1.0.0" },
  { id: "leaderbeard", endpoint: "/mcp/leaderbeard", cardPath: "/mcp/leaderbeard/server-card", title: "Leaderbeard by Colorado Startups", version: "1.0.1" },
] as const;

describe("SEP-2127 Worker Server Cards", () => {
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
        headers: RPC_HEADERS,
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

  it("returns 404 with CORS headers for unknown or malformed server-card routes", async () => {
    for (const badPath of ["/mcp/not-a-keeper/server-card", "/mcp/eventus/server-card/extra"]) {
      const res = await SELF.fetch(`${BASE}${badPath}`);
      expect(res.status, badPath).toBe(404);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await res.json()).toEqual({ error: "Unknown MCP server card" });
    }
  });
});
