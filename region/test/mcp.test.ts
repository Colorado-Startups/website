import test from "node:test";
import assert from "node:assert/strict";
import worker, { type Env } from "../worker/index.ts";

const FIXTURES: Record<string, unknown> = {
  "/data/companies.json": [
    { id: "bioapex", name: "BioApex", region: "genome-basin" },
    { id: "peakcraft", name: "PeakCraft", region: "space-peak" },
  ],
  "/data/investors.json": [{ id: "frv", name: "Front Range Ventures", region: "genome-basin" }],
  "/data/sponsor-leaderboard.json": [{ id: "bb", name: "Boulder Bank", region: "genome-basin" }],
  "/data/resources.json": [{ id: "lg", name: "Lab Grant", region: "genome-basin" }],
  "/data/events.json": [{ id: "fd", name: "Founder Demo", region: "genome-basin" }],
  "/data/regions.json": [
    { id: "genome-basin", name: "Genome Basin", url: "/regions/genome-basin/" },
    { id: "space-peak", name: "Space Peak", url: "/regions/space-peak/" },
  ],
};

function makeEnv(csRegion = "genome-basin"): Env {
  return {
    CS_REGION: csRegion,
    CS_SITE_DOMAIN: "genomebasin.org",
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
  };
}

function mcpPost(body: unknown, origin = "https://genomebasin.org"): Request {
  return new Request("https://genomebasin.org/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body),
  });
}

test("region worker MCP handles initialize, tools/list, and tools/call with default, override, and all region", async () => {
  const env = makeEnv();

  const initRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "initialize" }), env);
  assert.equal(initRes.status, 200);
  assert.equal(initRes.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(initRes.headers.get("Cache-Control"), "no-store");
  const initJson = (await initRes.json()) as { result: { serverInfo: { name: string } } };
  assert.equal(initJson.result.serverInfo.name, "colorado-startups-genome-basin-mcp");

  const listRes = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 2, method: "tools/list" }), env);
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { result: { tools: Array<{ name: string }> } };
  assert.deepEqual(
    listJson.result.tools.map((t) => t.name),
    ["list_startups", "list_investors", "list_sponsors", "list_resources", "list_events", "get_region_summary"],
  );

  const defaultCall = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_startups", arguments: {} } }),
    env,
  );
  const defaultBody = (await defaultCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedDefault = JSON.parse(defaultBody.result.content[0]!.text) as { region: string; count: number };
  assert.equal(parsedDefault.region, "genome-basin");
  assert.equal(parsedDefault.count, 1);

  const overrideCall = await worker.fetch(
    mcpPost({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "list_startups", arguments: { region: "space-peak" } },
    }),
    env,
  );
  const overrideBody = (await overrideCall.json()) as { result: { content: Array<{ text: string }> } };
  const parsedOverride = JSON.parse(overrideBody.result.content[0]!.text) as {
    region: string;
    items: Array<{ name: string }>;
  };
  assert.equal(parsedOverride.region, "space-peak");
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
  assert.equal(parsedSummary.region, "genome-basin");
  assert.equal(parsedSummary.info?.name, "Genome Basin");
  assert.equal(parsedSummary.info?.url, "https://coloradostartups.org/regions/genome-basin/");
  assert.deepEqual(parsedSummary.counts, { startups: 1, investors: 1, sponsors: 1, resources: 1, events: 1 });
});

test("region worker validates Origin, GET Accept header, JSON-RPC shape, and notifications", async () => {
  const env = makeEnv();

  const badOrigin = await worker.fetch(mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "https://evil.example"), env);
  assert.equal(badOrigin.status, 403);

  const evilWorkersOrigin = await worker.fetch(
    mcpPost({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "https://evil.workers.dev"),
    env,
  );
  assert.equal(evilWorkersOrigin.status, 403);

  const browserGet = await worker.fetch(
    new Request("https://genomebasin.org/mcp", { method: "GET", headers: { Accept: "text/html" } }),
    env,
  );
  assert.equal(browserGet.status, 303);
  assert.equal(browserGet.headers.get("Location"), "https://genomebasin.org/ai/");

  const clientGet = await worker.fetch(
    new Request("https://genomebasin.org/mcp", { method: "GET", headers: { Accept: "application/json, text/event-stream" } }),
    env,
  );
  assert.equal(clientGet.status, 405);
  assert.equal(clientGet.headers.get("Allow"), "POST");

  const malformed = await worker.fetch(mcpPost({ id: 1 }), env);
  assert.equal(malformed.status, 400);

  const notif = await worker.fetch(mcpPost({ jsonrpc: "2.0", method: "notifications/initialized" }), env);
  assert.equal(notif.status, 202);

  const assetFallback = await worker.fetch(new Request("https://genomebasin.org/map/"), env);
  assert.equal(await assetFallback.text(), "static-asset");
});
