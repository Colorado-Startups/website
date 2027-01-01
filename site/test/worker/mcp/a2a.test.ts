import { createPairingCode, redeemPairingCode } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import agentCard from "../../../public/.well-known/agent-card.json";

const BASE = "https://coloradostartups.org";

describe("A2A v1.0 /mcp/message:send", () => {
  let memberId = "";
  let authHeader = "";

  beforeAll(async () => {
    memberId = `a2a-test-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, created_at, updated_at, email_verified_at)
       VALUES (?, ?, 'A2A Tester', ?, ?, ?)`,
    )
      .bind(memberId, `${memberId}@example.org`, nowIso, nowIso, nowIso)
      .run();
    const pair = await createPairingCode(env.DB, {
      memberId,
      aiClientId: "hermes",
      scopes: ["mcp:read"],
      resource: `${BASE}/mcp`,
    });
    if (!pair.ok) throw new Error(`pairing create failed: ${pair.code}`);
    const redeemed = await redeemPairingCode(env.DB, { pairingCode: pair.pairingCode });
    if (!redeemed.ok) throw new Error(`pairing redeem failed: ${redeemed.code}`);
    authHeader = `Bearer ${redeemed.accessToken}`;
  });

  afterAll(async () => {
    if (memberId) {
      await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(memberId).run();
    }
  });

  it("rejects unauthenticated and invalid Bearer requests with RFC 9728 401", async () => {
    const anon = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: { "Content-Type": "application/a2a+json", Accept: "application/json" },
      body: JSON.stringify({ message: { role: "ROLE_USER", parts: [{ text: "Boulder" }] } }),
    });
    expect(anon.status).toBe(401);
    expect(anon.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(anon.headers.get("Access-Control-Expose-Headers")).toContain("WWW-Authenticate");
    expect(anon.headers.get("Vary")).toBe("Authorization");
    expect(anon.headers.get("WWW-Authenticate")).toContain(
      `resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp"`,
    );

    const ws = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/a2a+json",
        Accept: "application/json",
        Authorization: "Bearer tok en",
      },
      body: JSON.stringify({ message: { role: "ROLE_USER", parts: [{ text: "Boulder" }] } }),
    });
    expect(ws.status).toBe(401);
    expect(ws.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');

    const bad = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: {
        "Content-Type": "application/a2a+json",
        Accept: "application/json",
        Authorization: "Bearer pqat_invalid_token_1234567890",
      },
      body: JSON.stringify({ message: { role: "ROLE_USER", parts: [{ text: "Boulder" }] } }),
    });
    expect(bad.status).toBe(401);
    expect(bad.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');
  });

  it("routes authenticated requests from agent-card.json supportedInterfaces[0] to a valid ROLE_AGENT response", async () => {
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
        Authorization: authHeader,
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
    expect(res.headers.get("Vary")).toContain("Authorization");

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

    const badOpt = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "OPTIONS",
      headers: { Origin: "https://evil.example" },
    });
    expect(badOpt.status).toBe(403);
    expect(opt.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");

    const getRes = await SELF.fetch(`${BASE}/mcp/message:send`, { method: "GET" });
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("Allow")).toBe("POST, OPTIONS");

    const plainRes = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: authHeader },
      body: "Boulder",
    });
    expect(plainRes.status).toBe(415);

    const oversizedRes = await SELF.fetch(`${BASE}/mcp/message:send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: authHeader },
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
        headers: { "Content-Type": "application/json", Authorization: authHeader },
        body: badBody,
      });
      expect(bad.status, badBody).toBe(400);
    }
  });
});
