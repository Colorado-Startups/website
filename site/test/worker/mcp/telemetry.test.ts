import { createPairingCode, redeemPairingCode } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { env } from "cloudflare:workers";
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { anonId } from "../../../worker/lib/anon-id";
import { handleMcp } from "../../../worker/mcp";
import { handleA2aSendMessage } from "../../../worker/mcp/a2a";
import {
  classifyMcpClient,
  extractMcpTelemetryCalls,
  isKnownMcpProbe,
  MCP_EVENT_NAME,
  recordMcpTelemetryAsync,
} from "../../../worker/mcp/telemetry";
import { POSTHOG_CAPTURE_URL } from "../../../worker/routes/e";
import { server } from "../server";

const BASE = "https://coloradostartups.org";
const IP = "198.51.100.42";
const DAY = new Date("2026-12-30T15:00:00Z");

const configured = {
  ...env,
  POSTHOG_PROJECT_TOKEN: "phc_test_mcp_token",
  ANON_ID_SALT: "test-mcp-salt",
} as unknown as Env;

function fakeCtx(): { ctx: ExecutionContext; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => pending.push(p),
    passThroughOnException: () => {},
  };
  return { ctx: ctx as unknown as ExecutionContext, pending };
}

function capture(): Array<Record<string, unknown>> {
  const seen: Array<Record<string, unknown>> = [];
  server.use(
    http.post(POSTHOG_CAPTURE_URL, async ({ request }) => {
      seen.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ status: "Ok" });
    }),
  );
  return seen;
}

let sharedMemberId = "";
let sharedAuthHeader = "";

function mcpReq(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request(`${BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "CF-Connecting-IP": IP,
      "User-Agent": "Claude-User/1.0",
      ...(sharedAuthHeader ? { Authorization: sharedAuthHeader } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MCP PostHog telemetry helpers", () => {
  it("classifies known directory probes and coarse client buckets without raw UAs", () => {
    for (const ua of [
      "SentinelOracle/0.1 (+https://glimind.com/opt-out)",
      "mcpbeat/0.1 (+https://mcpbeat.com/bot/)",
      "Glama/1.0 (+https://glama.ai/bot)",
      "HostedMCPBot/1.0 (+https://hostedmcp.org/bot)",
      "Ryft-MCP-Census/1.0",
    ]) {
      expect(isKnownMcpProbe(ua), ua).toBe(true);
    }
    expect(isKnownMcpProbe("Mozilla/5.0 (compatible; Claude-User/1.0)")).toBe(false);
    expect(isKnownMcpProbe("python-httpx/0.28.1", "mcpbeat-checker")).toBe(true);

    expect(classifyMcpClient({ aiClientId: "cursor", clientInfoName: "claude", userAgent: "curl/8.7.1" })).toBe("cursor");
    expect(classifyMcpClient({ clientInfoName: "Claude Desktop", userAgent: "node" })).toBe("claude-desktop");
    expect(classifyMcpClient({ clientInfoName: "alice@example.com secret client", userAgent: "other" })).toBe("other");
    expect(classifyMcpClient({ userAgent: "Mozilla/5.0 (compatible; Claude-User/1.0)" })).toBe("claude-user");
    expect(classifyMcpClient({ userAgent: "python-httpx/0.28.1" })).toBe("python-httpx");
    expect(classifyMcpClient({ userAgent: "unknown-custom-agent/9.9 (secret@example.com)" })).toBe("other");
  });

  it("extracts only allow-listed methods, tools, URIs, and enum filters, and catches slash probes in clientInfo.name", async () => {
    const req = mcpReq("/mcp", [
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      { jsonrpc: "2.0", id: 2, method: "resources/list" },
      { jsonrpc: "2.0", id: 3, method: "prompts/list" },
      { jsonrpc: "2.0", id: 4, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "search",
          arguments: {
            words: "secret founder email alice@example.com",
            type: "resource",
            region: "photon-mountain",
          },
        },
      },
      {
        jsonrpc: "2.0",
        id: 6,
        method: "resources/read",
        params: { uri: "coloradostartups://overview" },
      },
      {
        jsonrpc: "2.0",
        id: 7,
        method: "prompts/get",
        params: { name: "plan_my_founder_week", arguments: { region: "fluxon-ridge" } },
      },
      {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "alice-secret-tool", arguments: { type: "303-555-0199" } },
      },
      {
        jsonrpc: "2.0",
        id: 9,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", clientInfo: { name: "Glama/1.0" } },
      },
      {
        jsonrpc: "2.0",
        id: 10,
        method: "resources/read",
        params: { uri: "coloradostartups://secret?token=abc" },
      },
    ]);

    const calls = await extractMcpTelemetryCalls(req);
    expect(calls).toHaveLength(6);
    expect(calls[0]).toEqual({
      id: 5,
      method: "tools/call",
      toolName: "search",
      regionFilter: "photon-mountain",
      targetType: "resource",
    });
    expect(calls[1]).toEqual({
      id: 6,
      method: "resources/read",
      toolName: "coloradostartups://overview",
    });
    expect(calls[2]).toEqual({
      id: 7,
      method: "prompts/get",
      toolName: "plan_my_founder_week",
    });
    expect(calls[3]).toEqual({
      id: 8,
      method: "tools/call",
      toolName: "other",
    });
    expect(calls[4]).toEqual({
      id: 9,
      method: "initialize",
      isProbe: true,
      protocolVersion: "2025-06-18",
    });
    expect(calls[5]).toEqual({
      id: 10,
      method: "resources/read",
      toolName: "other",
    });
    expect(JSON.stringify(calls)).not.toContain("alice@example.com");
    expect(JSON.stringify(calls)).not.toContain("303-555-0199");
    expect(JSON.stringify(calls)).not.toContain("secret founder");
    expect(JSON.stringify(calls)).not.toContain("token=abc");
  });
});

describe("MCP PostHog telemetry integration", () => {
  beforeAll(async () => {
    sharedMemberId = `mcp-telemetry-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, created_at, updated_at, email_verified_at)
       VALUES (?, ?, 'Telemetry Tester', ?, ?, ?)`,
    )
      .bind(sharedMemberId, `${sharedMemberId}@example.org`, nowIso, nowIso, nowIso)
      .run();
    const pair = await createPairingCode(env.DB, {
      memberId: sharedMemberId,
      aiClientId: "hermes",
      scopes: ["mcp:read", "mcp:tools"],
      resource: `${BASE}/mcp`,
    });
    if (!pair.ok) throw new Error(`pairing create failed: ${pair.code}`);
    const redeemed = await redeemPairingCode(env.DB, { pairingCode: pair.pairingCode });
    if (!redeemed.ok) throw new Error(`pairing redeem failed: ${redeemed.code}`);
    sharedAuthHeader = `Bearer ${redeemed.accessToken}`;
  });

  afterAll(async () => {
    sharedAuthHeader = "";
    if (sharedMemberId) {
      await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(sharedMemberId).run();
    }
  });

  it("does not emit tool telemetry on unauthenticated 401 requests", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();
    const anonReq = new Request(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "CF-Connecting-IP": IP,
        "User-Agent": "Claude-User/1.0",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "search", arguments: { words: "startup" } },
      }),
    });
    const res = await handleMcp(anonReq, configured, ctx);
    expect(res.status).toBe(401);
    await Promise.all(pending);
    expect(seen).toHaveLength(0);
  });

  it("forwards qualifying tools/call, initialize, resources/read, and prompts/get with zero PII", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();

    const searchRes = await handleMcp(
      mcpReq("/mcp", {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "search",
          arguments: { words: "private query text", type: "company", region: "photon-mountain" },
        },
      }),
      configured,
      ctx,
    );
    expect(searchRes.status).toBe(200);

    const initRes = await handleMcp(
      mcpReq("/mcp/leaderbeard", {
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Cursor", version: "1.0" } },
      }),
      configured,
      ctx,
    );
    expect(initRes.status).toBe(200);

    const readRes = await handleMcp(
      mcpReq("/mcp", {
        jsonrpc: "2.0",
        id: 3,
        method: "resources/read",
        params: { uri: "coloradostartups://regions" },
      }),
      configured,
      ctx,
    );
    expect(readRes.status).toBe(200);

    const promptRes = await handleMcp(
      mcpReq("/mcp", {
        jsonrpc: "2.0",
        id: 4,
        method: "prompts/get",
        params: { name: "plan_my_founder_week", arguments: { region: "photon-mountain", stage: "idea" } },
      }),
      configured,
      ctx,
    );
    expect(promptRes.status).toBe(200);

    await Promise.all(pending);
    expect(seen).toHaveLength(4);

    const searchEvent = seen.find((e) => (e.properties as Record<string, unknown>).mcp_method === "tools/call")!;
    expect(searchEvent.event).toBe(MCP_EVENT_NAME);
    const props = searchEvent.properties as Record<string, unknown>;
    expect(props.mcp_server).toBe("coloradostartups");
    expect(props.tool_name).toBe("search");
    expect(props.client_name).toBe("claude-user");
    expect(props.auth_mode).toBe("oauth21");
    expect(props.region_filter).toBe("photon-mountain");
    expect(props.target_type).toBe("company");
    expect(props.ok).toBe(true);
    expect(props.http_status).toBe(200);
    expect(props.$process_person_profile).toBe(false);
    expect(props.$geoip_disable).toBe(true);
    expect(props.country).toBeUndefined();
    expect(JSON.stringify(searchEvent)).not.toContain(IP);
    expect(JSON.stringify(searchEvent)).not.toContain("private query text");
    expect(JSON.stringify(searchEvent)).not.toContain("Claude-User/1.0");

    const initEvent = seen.find((e) => (e.properties as Record<string, unknown>).mcp_server === "leaderbeard")!;
    const initProps = initEvent.properties as Record<string, unknown>;
    expect(initProps.mcp_method).toBe("initialize");
    expect(initProps.client_name).toBe("cursor");
    expect(initProps.protocol_version).toBe("2025-06-18");
  });

  it("drops list calls, pings, notifications, and known directory probes", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();

    await handleMcp(mcpReq("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }), configured, ctx);
    await handleMcp(mcpReq("/mcp", { jsonrpc: "2.0", id: 2, method: "resources/list" }), configured, ctx);
    await handleMcp(mcpReq("/mcp", { jsonrpc: "2.0", id: 3, method: "prompts/list" }), configured, ctx);
    await handleMcp(mcpReq("/mcp", { jsonrpc: "2.0", id: 4, method: "ping" }), configured, ctx);
    await handleMcp(mcpReq("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }), configured, ctx);

    for (const probeUa of [
      "SentinelOracle/0.1 (+https://glimind.com/opt-out)",
      "mcpbeat/0.1 (+https://mcpbeat.com/bot/)",
      "Glama/1.0 (+https://glama.ai/bot)",
      "HostedMCPBot/1.0 (+https://hostedmcp.org/bot)",
    ]) {
      await handleMcp(
        mcpReq(
          "/mcp",
          {
            jsonrpc: "2.0",
            id: 9,
            method: "tools/call",
            params: { name: "regions_ranking", arguments: {} },
          },
          { "User-Agent": probeUa },
        ),
        configured,
        ctx,
      );
    }

    await Promise.all(pending);
    expect(seen).toHaveLength(0);

    // Glama/1.0 in clientInfo.name with generic UA is also blocked
    await handleMcp(
      mcpReq(
        "/mcp",
        {
          jsonrpc: "2.0",
          id: 10,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Glama/1.0", version: "1.0" } },
        },
        { "User-Agent": "python-httpx/0.28.1" },
      ),
      configured,
      ctx,
    );
    await Promise.all(pending);
    expect(seen).toHaveLength(0);
  });

  it("flags HTTP 200 JSON-RPC responses with result.isError: true as tool_error", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();

    const res = await handleMcp(
      mcpReq("/mcp", {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "company", arguments: { id: "does-not-exist-xyz" } },
      }),
      configured,
      ctx,
    );
    expect(res.status).toBe(200);
    await Promise.all(pending);

    expect(seen).toHaveLength(1);
    const props = seen[0]!.properties as Record<string, unknown>;
    expect(props.ok).toBe(false);
    expect(props.error_type).toBe("tool_error");
    expect(props.http_status).toBe(200);
  });

  it("records A2A POST /mcp/message:send without logging the query text", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();
    const req = mcpReq("/mcp/message:send", {
      message: {
        role: "ROLE_USER",
        parts: [{ text: "secret Boulder query" }],
      },
    });
    const res = await handleA2aSendMessage(req, configured, new URL(req.url), ctx);
    expect(res.status).toBe(200);
    await Promise.all(pending);

    expect(seen).toHaveLength(1);
    const props = seen[0]!.properties as Record<string, unknown>;
    expect(props.mcp_server).toBe("a2a");
    expect(props.mcp_method).toBe("a2a/message:send");
    expect(props.tool_name).toBe("a2a_search");
    expect(JSON.stringify(seen[0])).not.toContain("secret Boulder query");
  });

  it("emits oauth21 auth_mode and rotating anonId without leaking token or memberId", async () => {
    const seen = capture();
    const req = mcpReq(
      "/mcp",
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "my_quests" } },
      { Authorization: "Bearer super-secret-token-never-logged" },
    );
    const count = await recordMcpTelemetryAsync({
      request: req,
      env: configured,
      server: "coloradostartups",
      calls: [{ id: 1, method: "tools/call", toolName: "my_quests" }],
      response: Response.json({ jsonrpc: "2.0", id: 1, result: { content: [] } }),
      durationMs: 12,
      authAiClientId: "cursor",
      authenticated: true,
      now: DAY,
    });
    expect(count).toBe(1);
    expect(seen).toHaveLength(1);
    const event = seen[0]!;
    expect(event.distinct_id).toBe(await anonId("test-mcp-salt", IP, "Claude-User/1.0", DAY));
    const props = event.properties as Record<string, unknown>;
    expect(props.auth_mode).toBe("oauth21");
    expect(props.client_name).toBe("cursor");
    expect(props.duration_ms).toBe(12);
    expect(JSON.stringify(event)).not.toContain("super-secret-token-never-logged");
  });

  it("degrades silently when secrets are missing, CF-Connecting-IP is absent, or PostHog returns 500", async () => {
    const seen = capture();
    const { ctx, pending } = fakeCtx();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    // Missing secrets
    const noSecretRes = await handleMcp(
      mcpReq("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "regions_ranking", arguments: {} } }),
      { ...env, POSTHOG_PROJECT_TOKEN: undefined, ANON_ID_SALT: undefined } as unknown as Env,
      ctx,
    );
    expect(noSecretRes.status).toBe(200);

    // Missing CF-Connecting-IP
    const noIpReq = new Request(`${BASE}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: sharedAuthHeader,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "regions_ranking", arguments: {} } }),
    });
    expect((await handleMcp(noIpReq, configured, ctx)).status).toBe(200);
    await Promise.all(pending);
    expect(seen).toHaveLength(0);

    // PostHog 500 error still returns 200
    server.use(http.post(POSTHOG_CAPTURE_URL, () => HttpResponse.text("boom", { status: 500 })));
    const okRes = await handleMcp(
      mcpReq("/mcp", { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "regions_ranking", arguments: {} } }),
      configured,
      ctx,
    );
    expect(okRes.status).toBe(200);
    await Promise.all(pending);
    expect(errSpy.mock.calls.some((args) => args.join(" ").includes("PostHog answered 500"))).toBe(true);
  });
});
