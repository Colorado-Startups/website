import test from "node:test";
import assert from "node:assert/strict";
import worker, { type Env } from "../worker/index.ts";

const FIXTURES: Record<string, unknown> = {
  "/data/companies.json": [
    { id: "bioapex", name: "BioApex", region: "neuron-basin" },
    { id: "peakcraft", name: "PeakCraft", region: "fluxon-ridge" },
  ],
  "/data/investors.json": [{ id: "frv", name: "Front Range Ventures", region: "neuron-basin" }],
  "/data/angel-investors.json": [{ id: "ang1", name: "Alice Angel", region: "neuron-basin" }],
  "/data/sponsor-leaderboard.json": [{ id: "bb", name: "Boulder Bank", region: "neuron-basin" }],
  "/data/mentor-leaderboard.json": [{ id: "ci", name: "Colorado Bio Institute", region: "neuron-basin" }],
  "/data/resources.json": [{ id: "lg", name: "Lab Grant", region: "neuron-basin" }],
  "/data/events.json": [{ id: "fd", name: "Founder Demo", region: "neuron-basin" }],
  "/data/anchors.json": {
    region: "neuron-basin",
    anchors: [{ id: "cu-anschutz", name: "CU Anschutz", city: "Aurora", url: "https://www.cuanschutz.edu/" }],
  },
  "/data/regions.json": [
    { id: "neuron-basin", name: "Neuron Basin", url: "/regions/neuron-basin/" },
    { id: "fluxon-ridge", name: "Fluxon Ridge", url: "/regions/fluxon-ridge/" },
  ],
};

function makeEnv(
  csRegion = "neuron-basin",
  authMode: "ok" | "invalid" | "forbidden" | "missing" | "down" = "ok",
): Env & { authCalls: number } {
  const state = { authCalls: 0 };
  const authBinding =
    authMode === "missing"
      ? undefined
      : {
          async fetch(input: Request | string): Promise<Response> {
            state.authCalls += 1;
            if (authMode === "down") return new Response("boom", { status: 500 });
            const req = typeof input === "string" ? new Request(input) : input;
            const body = (await req.json()) as { token?: string; expectedResource?: string };
            if (authMode === "forbidden") {
              return Response.json({ ok: false, code: "insufficient_scope" }, { status: 403 });
            }
            if (authMode === "invalid" || body.token !== "valid-test-token") {
              return Response.json({ ok: false, code: "invalid_token" }, { status: 401 });
            }
            return Response.json(
              {
                ok: true,
                memberId: "m1",
                grantId: "g1",
                clientId: "c1",
                aiClientId: "hermes",
                scopes: ["mcp:read"],
              },
              { status: 200 },
            );
          },
        };
  return {
    CS_REGION: csRegion,
    CS_SITE_DOMAIN: "neuron-basin.coloradostartups.org",
    ASSETS: {
      async fetch(input: Request | string): Promise<Response> {
        const url = typeof input === "string" ? new URL(input) : new URL(input.url);
        if (url.pathname in FIXTURES) {
          return new Response(JSON.stringify(FIXTURES[url.pathname]), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response("static-asset", { status: 200 });
      },
    },
    ...(authBinding ? { AUTH: authBinding } : {}),
    get authCalls() {
      return state.authCalls;
    },
  };
}

function mcpPost(
  body: unknown,
  origin = "https://neuron-basin.coloradostartups.org",
  url = "https://neuron-basin.coloradostartups.org/mcp",
  auth: string | null = "Bearer valid-test-token",
): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json", Origin: origin };
  if (auth !== null) headers.Authorization = auth;
  return new Request(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

test("region worker MCP handles initialize, tools/list, tools/call, and JSON-RPC batches", async () => {
  const env = makeEnv();

  const initRes = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    env,
  );
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(initRes.headers.get("Cache-Control"), "no-store");
  const initJson = (await initRes.json()) as { result: { protocolVersion: string; instructions: string; serverInfo: { name: string } } };
  assert.equal(initJson.result.protocolVersion, "2025-06-18");
  assert.equal(initJson.result.serverInfo.name, "colorado-startups-neuron-basin-mcp");
  assert.match(initJson.result.instructions, /coloradostartups\.org\/mcp/);

  const listRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 2, method: "tools/list" }), env);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as {
    result: {
      tools: Array<{
        name: string;
        annotations: {
          readOnlyHint: boolean;
          destructiveHint: boolean;
          idempotentHint: boolean;
          openWorldHint: boolean;
        };
      }>;
    };
  };
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    [
      "list_startups",
      "list_investors",
      "list_angel_investors",
      "list_sponsors",
      "list_mentors",
      "list_resources",
      "list_events",
      "get_region_summary",
      "list_anchors",
    ],
  );
  for (const tool of listJson.result.tools) {
    assert.deepEqual(
      tool.annotations,
      { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      tool.name,
    );
  }

  const anchorsCall = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "list_anchors", arguments: { city: "Aurora" } } }),
    env,
  );
  const anchorsBody = (await anchorsCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedAnchors = JSON.parse(anchorsBody.result.content[0]!.text) as { count: number; anchors: Array<{ id: string }> };
  assert.equal(parsedAnchors.count, 1);
  assert.equal(parsedAnchors.anchors[0]!.id, "cu-anschutz");

  const otherAnchorsCall = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "list_anchors", arguments: { region: "fluxon-ridge" } } }),
    env,
  );
  const otherAnchorsBody = (await otherAnchorsCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedOther = JSON.parse(otherAnchorsBody.result.content[0]!.text) as { region: string; count: number; anchors: unknown[] };
  assert.equal(parsedOther.region, "fluxon-ridge");
  assert.equal(parsedOther.count, 0);
  assert.equal(parsedOther.anchors.length, 0);

  const defaultCall = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_startups", arguments: {} } }),
    env,
  );
  const defaultBody = (await defaultCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedDefault = JSON.parse(defaultBody.result.content[0]!.text) as { region: string; count: number };
  assert.equal(parsedDefault.region, "neuron-basin");
  assert.equal(parsedDefault.count, 1);

  const overrideCall = await worker.fetch(
    mcpPost({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "list_startups", arguments: { region: "fluxon-ridge" } },
    }),
    env,
  );
  const overrideBody = (await overrideCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedOverride = JSON.parse(overrideBody.result.content[0]!.text) as {
    region: string;
    items: Array<{ name: string }>;
  };
  assert.equal(parsedOverride.region, "fluxon-ridge");
  assert.equal(parsedOverride.items[0]!.name, "PeakCraft");

  const allCall = await worker.fetch(
    mcpPost({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "list_startups", arguments: { region: "all" } },
    }),
    env,
  );
  const allBody = (await allCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedAll = JSON.parse(allBody.result.content[0]!.text) as { region: string; count: number };
  assert.equal(parsedAll.region, "all");
  assert.equal(parsedAll.count, 2);

  const summaryCall = await worker.fetch(
    mcpPost({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: { name: "get_region_summary", arguments: {} },
    }),
    env,
  );
  const summaryBody = (await summaryCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedSummary = JSON.parse(summaryBody.result.content[0]!.text) as {
    region: string;
    info: { name: string; url?: string } | null;
    counts: Record<string, number>;
  };
  assert.equal(parsedSummary.region, "neuron-basin");
  assert.equal(parsedSummary.info?.name, "Neuron Basin");
  assert.equal(parsedSummary.info?.url, "https://coloradostartups.org/regions/neuron-basin/");
  assert.deepEqual(parsedSummary.counts, { startups: 1, investors: 1, angelInvestors: 1, sponsors: 1, mentors: 1, resources: 1, events: 1 });

  const angelCall = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 23, method: "tools/call", params: { name: "list_angel_investors", arguments: {} } }),
    env,
  );
  const angelBody = (await angelCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedAngels = JSON.parse(angelBody.result.content[0]!.text) as { count: number; items: Array<{ id: string }> };
  assert.equal(parsedAngels.count, 1);
  assert.equal(parsedAngels.items[0]!.id, "ang1");

  const batchRes = await worker.fetch(
    mcpPost([
      { jsonrpc: "2.0", id: 10, method: "ping" },
      { jsonrpc: "2.0", id: 11, method: "tools/list" },
    ]),
    env,
  );
  assert.equal(batchRes.status, 200);
  const batchJson = (await batchRes.json()) as Array<{ id: number }>;
  assert.equal(batchJson.length, 2);
  assert.deepEqual(
    batchJson.map((r) => r.id),
    [10, 11],
  );

  const notifBatch = await worker.fetch(mcpPost([{ jsonrpc: "2.0", method: "notifications/initialized" }]), env);
  assert.equal(notifBatch.status, 202);

  const emptyBatch = await worker.fetch(mcpPost([]), env);
  assert.equal(emptyBatch.status, 400);
});

test("region worker validates Host, Origin, Content-Type, GET Accept header, and notifications", async () => {
  const env = makeEnv();

  const badHost = await worker.fetch(
    new Request("https://evil.example/mcp", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }),
    env,
  );
  assert.equal(badHost.status, 403);

  const localOriginOnProd = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "http://localhost:4321"),
    env,
  );
  assert.equal(localOriginOnProd.status, 403);

  const badOrigin = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "https://evil.example"), env);
  assert.equal(badOrigin.status, 403);

  const badContentType = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp", {
      method: "POST",
      headers: { "Content-Type": "text/plain", Authorization: "Bearer valid-test-token" },
      body: "{}",
    }),
    env,
  );
  assert.equal(badContentType.status, 415);

  const browserGet = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp", { method: "GET", headers: { Accept: "text/html" } }),
    env,
  );
  assert.equal(browserGet.status, 303);
  assert.equal(browserGet.headers.get("Location"), "https://neuron-basin.coloradostartups.org/ai/");

  const clientGet = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp", { method: "GET", headers: { Accept: "application/json, text/event-stream" } }),
    env,
  );
  assert.equal(clientGet.status, 405);
  assert.equal(clientGet.headers.get("Allow"), "POST, OPTIONS");

  const badPreflight = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp", { method: "OPTIONS", headers: { Origin: "https://evil.example" } }),
    env,
  );
  assert.equal(badPreflight.status, 403);

  const okPreflight = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp", { method: "OPTIONS" }),
    env,
  );
  assert.equal(okPreflight.status, 204);
  assert.match(okPreflight.headers.get("Access-Control-Allow-Headers") ?? "", /Authorization/);
  assert.match(okPreflight.headers.get("Access-Control-Expose-Headers") ?? "", /WWW-Authenticate/);

  const malformed = await worker.fetch(mcpPost({ id: 1 }), env);
  assert.equal(malformed.status, 400);

  const notif = await worker.fetch(mcpPost({ jsonrpc: "2.0", method: "notifications/initialized" }), env);
  assert.equal(notif.status, 202);

  const assetFallback = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/map/"), env);
  assert.equal(await assetFallback.text(), "static-asset");
});

test("region worker serves SEP-2127 /mcp/server-card with CORS, ETag, 304, HEAD, and OPTIONS", async () => {
  const env = makeEnv();
  const badHostCard = await worker.fetch(new Request("https://evil.example/mcp/server-card"), env);
  assert.equal(badHostCard.status, 403);

  const cardRes = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/mcp/server-card"), env);
  assert.equal(cardRes.status, 200);
  assert.equal(cardRes.headers.get("Content-Type"), "application/mcp-server-card+json; charset=utf-8");
  assert.equal(cardRes.headers.get("Access-Control-Allow-Origin"), "*");
  const etag = cardRes.headers.get("ETag");
  assert.ok(etag);
  const card = (await cardRes.json()) as { name: string; title: string; remotes: Array<{ type: string; url: string }> };
  assert.equal(card.name, "io.github.Colorado-Startups/neuron-basin");
  assert.equal(card.title, "Neuron Basin by Colorado Startups");
  assert.deepEqual(card.remotes, [{ type: "streamable-http", url: "https://neuron-basin.coloradostartups.org/mcp" }]);

  const cond = await worker.fetch(
    new Request("https://neuron-basin.coloradostartups.org/mcp/server-card", { headers: { "If-None-Match": etag! } }),
    env,
  );
  assert.equal(cond.status, 304);

  const head = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/mcp/server-card", { method: "HEAD" }), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");

  const opt = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/mcp/server-card", { method: "OPTIONS" }), env);
  assert.equal(opt.status, 204);

  const wellKnownCard = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/.well-known/mcp/server-card.json"), env);
  assert.equal(wellKnownCard.status, 200);
  const wellKnownJson = (await wellKnownCard.json()) as { name: string; description: string };
  assert.equal(wellKnownJson.name, card.name);
  assert.ok(wellKnownJson.description.length <= 100);
});

test("region worker enforces OAuth 2.1 Bearer auth via AUTH Service Binding and serves RFC 9728 PRM", async () => {
  const env = makeEnv("neuron-basin", "ok");

  // RFC 9728 Protected Resource Metadata
  const prmRes = await worker.fetch(new Request("https://neuron-basin.coloradostartups.org/.well-known/oauth-protected-resource/mcp"), env);
  assert.equal(prmRes.status, 200);
  const prm = (await prmRes.json()) as { resource: string; authorization_servers: string[]; scopes_supported: string[] };
  assert.equal(prm.resource, "https://neuron-basin.coloradostartups.org/mcp");
  assert.deepEqual(prm.authorization_servers, ["https://coloradostartups.org"]);
  assert.deepEqual(prm.scopes_supported, ["mcp:read", "mcp:tools"]);

  // Missing Authorization -> 401, 0 AUTH calls, no error="invalid_token"
  const anon = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, undefined, undefined, null), env);
  assert.equal(anon.status, 401);
  assert.equal(env.authCalls, 0);
  assert.equal(anon.headers.get("Vary"), "Authorization");
  assert.equal(anon.headers.get("Access-Control-Allow-Origin"), "*");
  const wwwAnon = anon.headers.get("WWW-Authenticate") ?? "";
  assert.match(wwwAnon, /resource_metadata="https:\/\/neuron-basin\.coloradostartups\.org\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.match(wwwAnon, /scope="mcp:read"/);
  assert.doesNotMatch(wwwAnon, /error="invalid_token"/);

  // Malformed, whitespace, and oversized Bearer headers -> 401 invalid_token, 0 AUTH calls
  for (const badHeader of ["Basic abc", "Bearer tok en", `Bearer ${"a".repeat(2049)}`]) {
    const mal = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, undefined, undefined, badHeader), env);
    assert.equal(mal.status, 401, badHeader.slice(0, 32));
    assert.equal(env.authCalls, 0, badHeader.slice(0, 32));
    assert.match(mal.headers.get("WWW-Authenticate") ?? "", /error="invalid_token"/);
  }

  // Invalid token -> 401 invalid_token (1 AUTH call)
  const badTokenEnv = makeEnv("neuron-basin", "invalid");
  const badRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, undefined, undefined, "Bearer expired-token"), badTokenEnv);
  assert.equal(badRes.status, 401);
  assert.equal(badTokenEnv.authCalls, 1);

  // Insufficient scope -> 403 insufficient_scope
  const scopeEnv = makeEnv("neuron-basin", "forbidden");
  const scopeRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }), scopeEnv);
  assert.equal(scopeRes.status, 403);
  assert.match(scopeRes.headers.get("WWW-Authenticate") ?? "", /error="insufficient_scope"/);

  // Missing AUTH binding or upstream 500 -> fail-closed 503
  const missingEnv = makeEnv("neuron-basin", "missing");
  const missingRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }), missingEnv);
  assert.equal(missingRes.status, 503);

  const downEnv = makeEnv("neuron-basin", "down");
  const downRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }), downEnv);
  assert.equal(downRes.status, 503);
});

test("region worker forwards filtered zero-PII PostHog mcp_call events only when secrets are set", async () => {
  const sent: Array<Record<string, unknown>> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body) sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return new Response(JSON.stringify({ status: "Ok" }), { status: 200 });
  }) as typeof fetch;

  try {
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };
    const reqHeaders = {
      "Content-Type": "application/json",
      Origin: "https://neuron-basin.coloradostartups.org",
      Authorization: "Bearer valid-test-token",
      "CF-Connecting-IP": "198.51.100.77",
      "User-Agent": "Mozilla/5.0 (compatible; Claude-User/1.0)",
    };

    // No secrets configured -> 0 calls
    const baseEnv = makeEnv();
    const resNoSecret = await worker.fetch(
      new Request("https://neuron-basin.coloradostartups.org/mcp", {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_startups", arguments: {} } }),
      }),
      baseEnv,
      ctx,
    );
    assert.equal(resNoSecret.status, 200);
    await Promise.all(pending);
    assert.equal(sent.length, 0);

    const telemetryEnv: Env = {
      ...baseEnv,
      POSTHOG_PROJECT_TOKEN: "phc_test_region",
      ANON_ID_SALT: "region-salt",
    };

    // tools/list and known probes are filtered out
    await worker.fetch(
      new Request("https://neuron-basin.coloradostartups.org/mcp", {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      }),
      telemetryEnv,
      ctx,
    );
    await worker.fetch(
      new Request("https://neuron-basin.coloradostartups.org/mcp", {
        method: "POST",
        headers: { ...reqHeaders, "User-Agent": "SentinelOracle/0.1 (+https://glimind.com/opt-out)" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_startups" } }),
      }),
      telemetryEnv,
      ctx,
    );
    await worker.fetch(
      new Request("https://neuron-basin.coloradostartups.org/mcp", {
        method: "POST",
        headers: { ...reqHeaders, "User-Agent": "python-httpx/0.28.1" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 30,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", clientInfo: { name: "Glama/1.0" } },
        }),
      }),
      telemetryEnv,
      ctx,
    );
    await Promise.all(pending);
    assert.equal(sent.length, 0);

    // Real tools/call forwards zero-PII event (no country)
    const okRes = await worker.fetch(
      new Request("https://neuron-basin.coloradostartups.org/mcp", {
        method: "POST",
        headers: reqHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 4,
          method: "tools/call",
          params: { name: "list_startups", arguments: { region: "neuron-basin" } },
        }),
      }),
      telemetryEnv,
      ctx,
    );
    assert.equal(okRes.status, 200);
    await Promise.all(pending);
    assert.equal(sent.length, 1);
    const props = sent[0]!.properties as Record<string, unknown>;
    assert.equal(sent[0]!.event, "mcp_call");
    assert.equal(props.mcp_server, "region:neuron-basin");
    assert.equal(props.mcp_method, "tools/call");
    assert.equal(props.tool_name, "list_startups");
    assert.equal(props.region_filter, "neuron-basin");
    assert.equal(props.client_name, "claude-user");
    assert.equal(props.ok, true);
    assert.equal(props.country, undefined);
    assert.equal(props.$process_person_profile, false);
    assert.equal(props.$geoip_disable, true);
    assert.ok(!JSON.stringify(sent[0]).includes("198.51.100.77"));
  } finally {
    globalThis.fetch = origFetch;
  }
});
