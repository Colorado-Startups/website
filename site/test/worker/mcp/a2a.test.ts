import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

import agentCard from "../../../public/.well-known/agent-card.json";

const BASE = "https://coloradostartups.org";

describe("A2A v1.0 /mcp/message:send", () => {
  it("routes requests from agent-card.json supportedInterfaces[0] to a valid ROLE_AGENT response", async () => {
    const iface = agentCard.supportedInterfaces[0]!;
    expect(iface.protocolBinding).toBe("HTTP+JSON");
    expect(iface.protocolVersion).toBe("1.0");

    const sendUrl = `${iface.url}/message:send`;
    expect(sendUrl).toBe(`${BASE}/mcp/message:send`);

    const res = await SELF.fetch(sendUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/a2a+json",
        Accept: "application/json",
        "A2A-Version": "1.0",
      },
      body: JSON.stringify({
        message: {
          messageId: "550e8400-e29b-41d4-a716-446655440000",
          contextId: "ctx-a2a-test",
          role: "ROLE_USER",
          parts: [{ text: "Boulder" }],
        },
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");

    const body = (await res.json()) as {
      message: {
        messageId: string;
        contextId: string;
        role: string;
        parts: Array<{ text?: string; data?: { query: string; hits: unknown[]; discovery: Record<string, string>; mcp_servers: unknown[] } }>;
      };
    };
    expect(body.message.role).toBe("ROLE_AGENT");
    expect(body.message.contextId).toBe("ctx-a2a-test");
    expect(typeof body.message.messageId).toBe("string");
    expect(body.message.parts[0]?.text).toContain("Colorado Startups MCP is an AI-powered Hero Agent run by Colorado Startups.");
    expect(body.message.parts[0]?.text).not.toMatch(/—|\s–\s/);
    const dataPart = body.message.parts[1]?.data!;
    expect(dataPart.query).toBe("Boulder");
    expect(dataPart.discovery.ard).toBe(`${BASE}/.well-known/ard.json`);
    expect(dataPart.discovery.agent_card).toBe(`${BASE}/.well-known/agent-card.json`);
    expect(dataPart.mcp_servers).toHaveLength(5);
  });

  it("handles OPTIONS preflight, 405 GET, 415 Content-Type, and 400 invalid/empty payloads", async () => {
    const opt = await SELF.fetch(`${BASE}/mcp/message:send`, { method: "OPTIONS" });
    expect(opt.status).toBe(204);
    expect(opt.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");

    const getRes = await SELF.fetch(`${BASE}/mcp/message:send`, { method: "GET" });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST, OPTIONS");

    const plainRes = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "Boulder",
    });
    expect(plainRes.status).toBe(415);

    const oversizedRes = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: { role: "ROLE_USER", parts: [{ text: "x".repeat(17_000) }] },
      }),
    });
    expect(oversizedRes.status).toBe(413);

    for (const badBody of [
      "not-json",
      JSON.stringify({}),
      JSON.stringify({ message: { role: "ROLE_USER", parts: [] } }),
      JSON.stringify({ message: { role: "ROLE_USER", parts: [{ text: "   " }] } }),
    ]) {
      const bad = await SELF.fetch(`${BASE}/mcp/message:send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: badBody,
      });
      expect(bad.status, badBody).toBe(400);
    }
  });
});
