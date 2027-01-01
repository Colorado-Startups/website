import { createPairingCode, redeemPairingCode } from "@colorado-startups/post-quantum-encrypted-logins/ai-connectors";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { keeperMcpHandler, leaderbeardMcpHandler } from "../../../worker/mcp/keepers";

const BASE = "https://coloradostartups.org";
const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
const INIT = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } };
let sharedMemberId = "";
let authHeaders: Record<string, string> = HEADERS;

async function rpcBody(res: Response): Promise<any> {
  const text = await res.text();
  if (res.headers.get("Content-Type")?.includes("text/event-stream")) {
    const data = text.split("\n").find((l) => l.startsWith("data: "));
    return JSON.parse(data!.slice(6));
  }
  return JSON.parse(text);
}

const rpc = (method: string, params: unknown = {}, id = 1) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
const post = (path: string, method: string, params: unknown = {}) =>
  SELF.fetch(`${BASE}${path}`, { method: "POST", headers: authHeaders, body: rpc(method, params) });
const callTool = (path: string, name: string, args: unknown) => post(path, "tools/call", { name, arguments: args });

const KEEPERS = {
  calendriel: {
    title: "Calendriel",
    tools: ["calendar_subscribe_links", "event_details", "events_by_region", "search_events", "this_week"],
    sample: ["event_details", { id: "ev-pitch" }],
    id: "ev-pitch",
  },
  knowstor: {
    title: "Knowstor",
    tools: ["by_category", "by_region", "founder_path", "resource_details", "search_resources"],
    sample: ["resource_details", { id: "fx-headframe-accelerator" }],
    id: "fx-headframe-accelerator",
  },
  perkules: {
    title: "Perkules",
    tools: ["check_traps", "compare_credits", "match_perks", "perk_details", "search_perks"],
    sample: ["perk_details", { id: "cloud-credits" }],
    id: "cloud-credits",
  },
} as const;

describe("/mcp/<keeper>", () => {
  beforeAll(async () => {
    sharedMemberId = `mcp-keepers-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO community_members (id, email, display_name, created_at, updated_at, email_verified_at)
       VALUES (?, ?, 'Keepers Tester', ?, ?, ?)`,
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
    authHeaders = { ...HEADERS, Authorization: `Bearer ${redeemed.accessToken}` };
  });

  afterAll(async () => {
    if (sharedMemberId) {
      await env.DB.prepare("DELETE FROM community_members WHERE id = ?").bind(sharedMemberId).run();
    }
  });

  for (const [keeper, spec] of Object.entries(KEEPERS)) {
    it(`${keeper} initializes with its name, title and Hero Agent disclosure`, async () => {
      const res = await post(`/mcp/${keeper}`, "initialize", INIT);
      expect(res.status).toBe(200);
      const body = await rpcBody(res);
      expect(body.result.serverInfo.name).toBe(keeper);
      expect(body.result.serverInfo.title).toBe(`${spec.title} by Colorado Startups`);
      expect(body.result.instructions).toContain(`${spec.title} is an AI-powered Hero Agent run by Colorado Startups.`);
      expect(body.result.instructions).toContain("read-only");
      expect(body.result.instructions).toContain("Colorado Startups account");
    });

    it(`${keeper} requires OAuth 2.1 Bearer auth when Authorization header is missing`, async () => {
      const res = await SELF.fetch(`${BASE}/mcp/${keeper}`, {
        method: "POST",
        headers: HEADERS,
        body: rpc("initialize", INIT),
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("WWW-Authenticate")).toContain(
        `resource_metadata="${BASE}/.well-known/oauth-protected-resource/mcp/${keeper}"`,
      );
    });

    it(`${keeper} lists exactly its five read-only tools`, async () => {
      const res = await post(`/mcp/${keeper}`, "tools/list");
      expect(res.status).toBe(200);
      const { result } = await rpcBody(res);
      expect(result.tools.map((t: { name: string }) => t.name).sort()).toEqual([...spec.tools].sort());
      expect(result.tools).toHaveLength(5);
      for (const tool of result.tools) expect(tool.annotations.readOnlyHint).toBe(true);
      if (keeper === "knowstor") {
        for (const tool of result.tools) expect(tool.annotations.title?.length ?? 0).toBeGreaterThan(0);
      } else {
        for (const tool of result.tools) expect(tool.annotations.title).toBeUndefined();
      }
    });

    it(`${keeper} executes its sample detail tool cleanly`, async () => {
      const [name, args] = spec.sample;
      const res = await callTool(`/mcp/${keeper}`, name, args);
      expect(res.status).toBe(200);
      const { result } = await rpcBody(res);
      expect(result.isError).not.toBe(true);
      expect(result.content[0].text).toContain(spec.id);
    });

    it(`${keeper} sends a browser to the connect page`, async () => {
      const res = await SELF.fetch(`${BASE}/mcp/${keeper}`, { headers: { Accept: "text/html" }, redirect: "manual" });
      expect(res.status).toBe(303);
      expect(res.headers.get("Location")).toBe(`/connect/#${keeper}`);
    });

    it(`${keeper} rejects a spoofed host and matching origin`, async () => {
      const res = await SELF.fetch(`https://evil.example/mcp/${keeper}`, {
        method: "POST",
        headers: { ...HEADERS, Origin: "https://evil.example" },
        body: rpc("initialize", INIT),
      });
      expect(res.status).toBe(403);
    });

    it(`${keeper} rejects a cross-origin browser request`, async () => {
      const res = await SELF.fetch(`${BASE}/mcp/${keeper}`, {
        method: "POST",
        headers: { ...HEADERS, Origin: "https://evil.example" },
        body: rpc("initialize", INIT),
      });
      expect(res.status).toBe(403);
    });
  }

  it("serves legacy /mcp/resourzeus compat alias with Deprecation and Link successor headers", async () => {
    const res = await post("/mcp/resourzeus", "initialize", INIT);
    expect(res.status).toBe(200);
    expect(res.headers.get("Deprecation")).toBe("true");
    expect(res.headers.get("Link")).toBe(`<${BASE}/mcp/knowstor>; rel="successor-version"`);
    const body = await rpcBody(res);
    expect(body.result.serverInfo.name).toBe("knowstor");

    const htmlRes = await SELF.fetch(`${BASE}/mcp/resourzeus`, { headers: { Accept: "text/html" }, redirect: "manual" });
    expect(htmlRes.status).toBe(301);
    expect(htmlRes.headers.get("Location")).toBe("/connect/#knowstor");
    expect(htmlRes.headers.get("Deprecation")).toBe("true");
    expect(htmlRes.headers.get("Link")).toBe(`<${BASE}/mcp/knowstor>; rel="successor-version"`);
  });

  it("returns a JSON-RPC 404 for unknown and retired legacy keeper paths", async () => {
    for (const retired of ["not-a-keeper", "eventus", "resourcus", "perkus", "ascendus", "venturus", "sponsorus", "mentorus"]) {
      const res = await post(`/mcp/${retired}`, "initialize", INIT);
      expect(res.status, retired).toBe(404);
      const body = await rpcBody(res);
      expect(body.error.message, retired).toBe("Unknown MCP server");
    }
  });

  it("keeps Calendriel calendar links exact", async () => {
    const res = await callTool("/mcp/calendriel", "calendar_subscribe_links", {});
    const { result } = await rpcBody(res);
    const links = JSON.parse(result.content[0].text);
    expect(links.google).toBe("https://calendar.google.com/calendar/render?cid=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics");
    expect(links.apple).toBe("webcal://coloradostartups.org/calendar.ics");
    expect(links.outlook_365).toBe("https://outlook.office.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events");
    expect(links.outlook_com).toBe("https://outlook.live.com/calendar/0/addfromweb?url=webcal%3A%2F%2Fcoloradostartups.org%2Fcalendar.ics&name=Colorado%20Startups%20Events");
    expect(links.ics).toBe("https://coloradostartups.org/calendar.ics");
  });

  it("keeps Perkules compare limits and reports unknown trap ids", async () => {
    const compare = await rpcBody(await callTool("/mcp/perkules", "compare_credits", { ids: ["cloud-credits"], limit: 1 }));
    const compared = JSON.parse(compare.result.content[0].text);
    expect(compared).toHaveLength(1);
    expect(compared[0].requirements).toEqual(["Incorporated startup", "New customer"]);
    expect(compared[0].url).toBe("/startup-credits/#p-cloud-credits");
    const detail = await rpcBody(await callTool("/mcp/perkules", "perk_details", { id: "cloud-credits" }));
    expect(JSON.parse(detail.result.content[0].text).url).toBe("/startup-credits/#p-cloud-credits");
    const searched = await rpcBody(await callTool("/mcp/perkules", "search_perks", { words: "cloud" }));
    expect(JSON.parse(searched.result.content[0].text)[0].url).toBe("/startup-credits/#p-cloud-credits");
    const traps = await rpcBody(await callTool("/mcp/perkules", "check_traps", { ids: ["cloud-credits", "missing-perk"] }));
    const body = JSON.parse(traps.result.content[0].text);
    expect(body.traps.map((t: { id: string }) => t.id)).toEqual(["cloud-credits"]);
    expect(body.unknown_ids).toEqual(["missing-perk"]);
  });

  it("returns qualified startup, investor, and sponsor karma on Leaderbeard", async () => {
    for (const [kind, id, expectedLabel] of [
      ["startup", "peak-robotics", "Builder Dwarf"],
      ["investor", "example-vc", "Ally Dwarf"],
      ["sponsor", "example-sponsor", "Perks Dwarf"],
    ] as const) {
      const res = await callTool("/mcp/leaderbeard", "karma_leaderboard", { kind });
      const { result } = await rpcBody(res);
      const body = JSON.parse(result.content[0].text);
      expect(body.status).toBe("qualified");
      expect(body.criteria).toHaveLength(7);
      expect(body.entries[0].target_id).toBe(id);
      expect(body.minimum_public_ratings).toBe(5);
      expect(body.bayesian_m).toBe(10);
      if (kind === "startup" || kind === "investor") {
        expect(body.minimum_verified_ratings).toBe(5);
      } else {
        expect(body.minimum_verified_ratings).toBeUndefined();
      }
      expect(body.decay_half_life_months).toBe(24);
      expect(body.visibility_mode).toBe("full-public");
      expect(body.tiers).toHaveLength(5);
      expect(body.entries[0].tier).toEqual({ id: "basecamp-ally", label: expectedLabel });
    }
  });

  it("returns unified N>=5 collecting quorum for Leaderbeard karma_leaderboard when empty", async () => {
    const handler = keeperMcpHandler(
      "leaderbeard",
      {
        resources: [],
        companies: [],
        events: [],
        guides: [],
        regions: [],
        investors: [],
        sponsors: [],
        mentors: [],
        perks: [],
        fanFavorites: [],
      },
      BASE,
    );
    const res = await handler.fetch(
      new Request(`${BASE}/mcp/leaderbeard`, {
        method: "POST",
        headers: HEADERS,
        body: rpc("tools/call", { name: "karma_leaderboard", arguments: { kind: "startup" } }),
      }),
    );
    expect(res.status).toBe(200);
    const { result } = await rpcBody(res);
    const body = JSON.parse(result.content[0].text);
    expect(body.status).toBe("collecting");
    expect(body.entries).toEqual([]);
    expect(body.minimum_public_ratings).toBe(5);
    expect(body.minimum_verified_ratings).toBe(5);
    expect(body.bayesian_m).toBe(10);
    expect(body.decay_half_life_months).toBe(24);
    expect(body.visibility_mode).toBe("full-public");
    expect(body.tiers).toHaveLength(5);
  });

  it("supports region: elsewhere in Leaderbeard search_directory for statewide sponsors", async () => {
    const res = await callTool("/mcp/leaderbeard", "search_directory", { kind: "sponsors", region: "elsewhere" });
    expect(res.status).toBe(200);
    const { result } = await rpcBody(res);
    expect(result.isError).not.toBe(true);
    const hits = JSON.parse(result.content[0].text) as Array<{ id: string; region: string }>;
    expect(hits.map((h) => h.id)).toEqual(["statewide-sponsor"]);
    expect(hits[0]!.region).toBe("elsewhere");
  });

  it("keeps growth, capital, and sponsor dollar rankings honest future-tense notices on Leaderbeard", async () => {
    const proof = await rpcBody(await callTool("/mcp/leaderbeard", "proof_leaderboard_status", { kind: "all" }));
    const proofBody = JSON.parse(proof.result.content[0].text);
    const byKind = new Map(proofBody.leaderboards.map((b: { kind: string; keeper: string; notice: string; status: string }) => [b.kind, b]));
    expect((byKind.get("startups") as any).status).toBe("not_published");
    expect((byKind.get("startups") as any).notice).toContain("will rank companies by past-year verified employees paid over $220,000/yr in pre-tax cash");
    expect((byKind.get("investors") as any).status).toBe("not_published");
    expect((byKind.get("investors") as any).notice).toContain("will rank past-year verified Amount Invested ($)");
    expect((byKind.get("sponsors") as any).status).toBe("not_published");
    expect((byKind.get("sponsors") as any).notice).toContain("will rank past-year verified Amount Sponsored ($)");
    for (const board of proofBody.leaderboards as Array<{ keeper: string }>) {
      expect(board.keeper).toBe("Leaderbeard");
    }
  });

  it("requires incorporation for funded-or-partner perks on Perkules", async () => {
    const perksRes = await rpcBody(
      await callTool("/mcp/perkules", "match_perks", { incorporated: false, funded: true, has_partner: true }),
    );
    const perks = JSON.parse(perksRes.result.content[0].text);
    expect(perks.every((p: { status: string }) => p.status === "no")).toBe(true);
    expect(perks.find((p: { id: string }) => p.id === "cloud-credits")?.url).toBe("/startup-credits/#p-cloud-credits");
  });

  it("serves unified /mcp/leaderbeard across all 7 leaderboards including Angels", async () => {
    const init = await rpcBody(await post("/mcp/leaderbeard", "initialize", INIT));
    expect(init.result.serverInfo.name).toBe("leaderbeard");
    expect(init.result.serverInfo.title).toBe("Leaderbeard by Colorado Startups");
    expect(init.result.serverInfo.version).toBe("1.0.1");
    expect(init.result.instructions).toContain("Leaderbeard is an AI-powered Hero Agent run by Colorado Startups.");
    expect(init.result.instructions).toContain("Angels");
    expect(init.result.instructions).toContain("Investors");
    expect(init.result.instructions).toContain("Agencies");

    const listed = await rpcBody(await post("/mcp/leaderbeard", "tools/list"));
    expect(listed.result.tools.map((t: { name: string }) => t.name).sort()).toEqual([
      "contributor_leaderboard",
      "entity_profile",
      "karma_leaderboard",
      "leaderboard_stats",
      "match_capital",
      "proof_leaderboard_status",
      "search_directory",
    ]);
    for (const tool of listed.result.tools) expect(tool.annotations.readOnlyHint).toBe(true);

    const searchRes = await rpcBody(await callTool("/mcp/leaderbeard", "search_directory", { kind: "all", q: "example" }));
    expect(searchRes.result.isError).not.toBe(true);
    const hits = JSON.parse(searchRes.result.content[0].text) as Array<{ kind: string; id: string; link: string }>;
    expect(hits.map((h) => `${h.kind}:${h.id}`)).toEqual(
      expect.arrayContaining([
        "investor:example-vc",
        "angel-investor:example-angel",
        "sponsor:example-sponsor",
        "economic-development:example-sbdc",
        "contributor:example-contributor",
      ]),
    );
    expect(hits.find((h) => h.kind === "investor" && h.id === "example-vc")?.link).toBe(`${BASE}/investors/example-vc/`);
    expect(hits.find((h) => h.kind === "angel-investor" && h.id === "example-angel")?.link).toBe(
      `${BASE}/angel-investors/#angel-example-angel`,
    );
    expect(hits.find((h) => h.kind === "economic-development" && h.id === "example-sbdc")?.link).toBe(
      `${BASE}/economic-development/#org-example-sbdc`,
    );
    expect(hits.find((h) => h.kind === "contributor" && h.id === "example-contributor")?.link).toBe(
      `${BASE}/contributors/#contributor-example-contributor`,
    );

    const angelSearchRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "search_directory", { kind: "angel-investors", stage: "seed", check_size: "25k-50k" }),
    );
    expect(angelSearchRes.result.isError).not.toBe(true);
    const angelHits = JSON.parse(angelSearchRes.result.content[0].text) as Array<{ kind: string; id: string; link: string }>;
    expect(angelHits.map((h) => `${h.kind}:${h.id}`)).toEqual(["angel-investor:example-angel"]);

    const matchAllRes = await rpcBody(await callTool("/mcp/leaderbeard", "match_capital", { kind: "all", stage: "seed", sector: "software" }));
    expect(matchAllRes.result.isError).not.toBe(true);
    const matchAll = JSON.parse(matchAllRes.result.content[0].text) as Array<{ kind: string; id: string }>;
    expect(matchAll.map((m) => `${m.kind}:${m.id}`)).toEqual(
      expect.arrayContaining(["angel-investor:example-angel"]),
    );

    const matchAngelsRes = await rpcBody(await callTool("/mcp/leaderbeard", "match_capital", { kind: "angels", check_size: "25k-50k" }));
    const matchAngels = JSON.parse(matchAngelsRes.result.content[0].text) as Array<{ kind: string; id: string; link: string }>;
    expect(matchAngels.map((m) => `${m.kind}:${m.id}`)).toEqual(["angel-investor:example-angel"]);
    expect(matchAngels[0]!.link).toBe(`${BASE}/angel-investors/#angel-example-angel`);

    const matchFirmsRes = await rpcBody(await callTool("/mcp/leaderbeard", "match_capital", { kind: "firms" }));
    const matchFirms = JSON.parse(matchFirmsRes.result.content[0].text) as Array<{ kind: string; id: string }>;
    expect(matchFirms.map((m) => `${m.kind}:${m.id}`)).toEqual(["investor:example-vc"]);

    const econSearchRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "search_directory", { kind: "economic-development", category: "sbdc-office" }),
    );
    expect(econSearchRes.result.isError).not.toBe(true);
    const econHits = JSON.parse(econSearchRes.result.content[0].text) as Array<{ kind: string; id: string }>;
    expect(econHits.map((h) => `${h.kind}:${h.id}`)).toEqual(["economic-development:example-sbdc"]);

    const profileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "startup", id: "peak-robotics" }));
    expect(profileRes.result.isError).not.toBe(true);
    expect(profileRes.result.content[0].text).toContain("peak-robotics");

    const invProfileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "investor", id: "example-vc" }));
    expect(invProfileRes.result.isError).not.toBe(true);
    expect(invProfileRes.result.content[0].text).toContain("example-vc");
    expect(JSON.parse(invProfileRes.result.content[0].text).link).toBe(`${BASE}/investors/example-vc/`);

    const angelProfileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "angel-investor", id: "example-angel" }));
    expect(angelProfileRes.result.isError).not.toBe(true);
    expect(JSON.parse(angelProfileRes.result.content[0].text).link).toBe(`${BASE}/angel-investors/#angel-example-angel`);

    const missingAngelRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "angel-investor", id: "missing-angel" }));
    expect(missingAngelRes.result.isError).toBe(true);

    const spProfileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "sponsor", id: "example-sponsor" }));
    expect(spProfileRes.result.isError).not.toBe(true);
    expect(spProfileRes.result.content[0].text).toContain("example-sponsor");

    const econProfileRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "entity_profile", { kind: "economic-development", id: "example-sbdc" }),
    );
    expect(econProfileRes.result.isError).not.toBe(true);
    expect(JSON.parse(econProfileRes.result.content[0].text).link).toBe(`${BASE}/economic-development/#org-example-sbdc`);

    const missingEconRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "entity_profile", { kind: "economic-development", id: "missing-org" }),
    );
    expect(missingEconRes.result.isError).toBe(true);

    const contribProfileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "contributor", id: "example-contributor" }));
    expect(contribProfileRes.result.isError).not.toBe(true);
    const contribProfile = JSON.parse(contribProfileRes.result.content[0].text);
    expect(contribProfile.id).toBe("example-contributor");
    expect(contribProfile.link).toBe(`${BASE}/contributors/#contributor-example-contributor`);
    expect(contribProfile.rate_url).toBe(`${BASE}/contributors/rate/?target=example-contributor`);
    expect(contribProfile.karma).toBeNull();

    const missingProfileRes = await rpcBody(await callTool("/mcp/leaderbeard", "entity_profile", { kind: "startup", id: "missing-co" }));
    expect(missingProfileRes.result.isError).toBe(true);

    const proofRes = await rpcBody(await callTool("/mcp/leaderbeard", "proof_leaderboard_status", { kind: "all" }));
    const proofBody = JSON.parse(proofRes.result.content[0].text);
    expect(proofBody.status).toBe("not_published");
    expect(proofBody.leaderboards.map((b: { url: string }) => b.url)).toEqual([
      `${BASE}/leaderboard/`,
      `${BASE}/investors/`,
      `${BASE}/angel-investors/`,
      `${BASE}/sponsor-leaderboard/`,
      `${BASE}/mentors/`,
      `${BASE}/economic-development/`,
      `${BASE}/contributors/`,
    ]);

    const contribStatusRes = await rpcBody(await callTool("/mcp/leaderbeard", "proof_leaderboard_status", { kind: "contributors" }));
    const contribStatus = JSON.parse(contribStatusRes.result.content[0].text);
    expect(contribStatus.status).toBe("live");
    expect(contribStatus.leaderboards[0].contributors_count).toBe(1);

    for (const [kind, targetId] of [
      ["startup", "peak-robotics"],
      ["investor", "example-vc"],
      ["angel-investor", "example-angel"],
      ["sponsor", "example-sponsor"],
      ["economic-development", "example-sbdc"],
    ] as const) {
      const karmaRes = await rpcBody(await callTool("/mcp/leaderbeard", "karma_leaderboard", { kind }));
      const karmaBody = JSON.parse(karmaRes.result.content[0].text);
      expect(karmaBody.status).toBe("qualified");
      expect(karmaBody.entries[0].target_id).toBe(targetId);
      if (kind === "investor") expect(karmaBody.entries[0].link).toBe(`${BASE}/investors/example-vc/`);
      if (kind === "angel-investor") expect(karmaBody.entries[0].link).toBe(`${BASE}/angel-investors/#angel-example-angel`);
      if (kind === "economic-development") expect(karmaBody.entries[0].link).toBe(`${BASE}/economic-development/#org-example-sbdc`);
    }

    const contribListRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "contributor_leaderboard", { window: "past_year", repo: "website", limit: 5 }),
    );
    const contribList = JSON.parse(contribListRes.result.content[0].text);
    expect(contribList.formula).toBe("abs(additions) + abs(deletions)");
    expect(contribList.entries).toHaveLength(1);
    expect(contribList.entries[0].rank).toBe(1);
    expect(contribList.entries[0].lines_changed).toBe(2000);
    expect(contribList.entries[0].karma).toBeNull();

    const emptyRepoRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "contributor_leaderboard", { window: "all_time", repo: "nonexistent-repo" }),
    );
    expect(JSON.parse(emptyRepoRes.result.content[0].text).entries).toEqual([]);

    const statsRes = await rpcBody(await callTool("/mcp/leaderbeard", "leaderboard_stats", {}));
    const statsBody = JSON.parse(statsRes.result.content[0].text);
    expect(statsBody.totals).toEqual({
      startups: 2,
      investors: 1,
      angel_investors: 1,
      sponsors: 2,
      mentors: 0,
      economic_development: 1,
      contributors: 1,
    });
    expect(statsBody.by_region.find((r: { region: string }) => r.region === "photon-mountain")?.angel_investors).toBe(1);
    expect(statsBody.by_region.find((r: { region: string }) => r.region === "photon-mountain")?.economic_development).toBe(1);
    expect(statsBody.contributor_snapshot.url).toBe(`${BASE}/contributors/`);
    expect(statsBody.app_url).toBe("https://coloradostartups.org/leaderbeard-app/");

    const angelStatsRes = await rpcBody(
      await callTool("/mcp/leaderbeard", "leaderboard_stats", { kind: "angel-investors" }),
    );
    const angelStatsBody = JSON.parse(angelStatsRes.result.content[0].text);
    expect(angelStatsBody.kind).toBe("angel-investors");
    expect(angelStatsBody.breakdown.check_sizes).toEqual([{ name: "25k-50k", count: 1 }]);
    expect(angelStatsBody.breakdown.stages).toEqual([
      { name: "pre-seed", count: 1 },
      { name: "seed", count: 1 },
    ]);

    const browser = await SELF.fetch(`${BASE}/mcp/leaderbeard`, { headers: { Accept: "text/html" }, redirect: "manual" });
    expect(browser.status).toBe(303);
    expect(browser.headers.get("Location")).toBe("/leaderbeard-app/");

    const badOrigin = await SELF.fetch(`${BASE}/mcp/leaderbeard`, {
      method: "POST",
      headers: { ...HEADERS, Origin: "https://evil.example" },
      body: rpc("initialize", INIT),
    });
    expect(badOrigin.status).toBe(403);
    const spoofedHost = await SELF.fetch(`https://evil.example/mcp/leaderbeard`, {
      method: "POST",
      headers: { ...HEADERS, Origin: "https://evil.example" },
      body: rpc("initialize", INIT),
    });
    expect(spoofedHost.status).toBe(403);
  });

  it("supports category filtering and individual investor links without check_size on /mcp/leaderbeard", async () => {
    const handler = leaderbeardMcpHandler(
      {
        resources: [],
        companies: [],
        events: [],
        guides: [],
        regions: [],
        investors: [
          {
            id: "ridge-seed",
            name: "Ridge Seed Partners",
            website: "https://example.com",
            hq_city: "Boulder",
            region: "boulder",
            groups: [],
            investor_type: "vc",
            stages: ["pre-seed", "seed"],
            sectors: ["software"],
            description: "Boulder early stage investor.",
            sources: ["https://example.com"],
          },
          {
            id: "front-range-angels",
            name: "Front Range Angels",
            website: "https://example.com",
            hq_city: "Denver",
            region: "denver",
            groups: [],
            investor_type: "angel-group",
            stages: ["pre-seed", "series-a"],
            sectors: ["software"],
            description: "Denver angel syndicate.",
            sources: ["https://example.com"],
          },
        ],
        sponsors: [
          {
            id: "campus-venue",
            name: "Campus Venue",
            website: "https://example.com",
            hq_city: "Colorado Springs",
            region: "colorado-springs",
            groups: [],
            sponsor_type: "coworking-venue",
            support_types: ["venue-hosting"],
            description: "Community event space.",
            sources: ["https://example.com"],
          },
        ],
        mentors: [
          {
            id: "campus-mentor",
            name: "Campus Mentor",
            website: "https://example.com",
            hq_city: "Boulder",
            region: "photon-mountain",
            groups: [],
            mentor_type: "university-accelerator",
            focus_areas: ["founder-coaching"],
            description: "University mentor hub.",
            sources: ["https://example.com"],
          },
        ],
        perks: [],
        fanFavorites: [],
      },
      BASE,
    );
    const byCategory = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "investors", category: "vc" } }),
        }),
      ),
    );
    expect(byCategory.result.isError).not.toBe(true);
    const catItems = JSON.parse(byCategory.result.content[0].text) as Array<{ id: string; link: string; summary: string }>;
    expect(catItems).toHaveLength(1);
    expect(catItems[0]!.id).toBe("ridge-seed");
    expect(catItems[0]!.link).toBe(`${BASE}/investors/ridge-seed/`);
    expect(catItems[0]!.summary).toBe("vc (pre-seed, seed). Boulder early stage investor.");
    expect(catItems[0]!.summary).not.toContain("undefined");

    const seedOnly = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "investors", category: "seed" } }),
        }),
      ),
    );
    expect((JSON.parse(seedOnly.result.content[0].text) as Array<{ id: string }>).map((i) => i.id)).toEqual(["ridge-seed"]);

    const seriesSpace = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "investors", category: "series a" } }),
        }),
      ),
    );
    const seriesSlug = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "investors", category: "series-a" } }),
        }),
      ),
    );
    expect(JSON.parse(seriesSpace.result.content[0].text)).toEqual(JSON.parse(seriesSlug.result.content[0].text));
    expect((JSON.parse(seriesSpace.result.content[0].text) as Array<{ id: string }>).map((i) => i.id)).toEqual(["front-range-angels"]);

    const sponsorLabel = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "sponsors", category: "Venue Hosting" } }),
        }),
      ),
    );
    const sponsorSlug = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "sponsors", category: "venue-hosting" } }),
        }),
      ),
    );
    expect(JSON.parse(sponsorLabel.result.content[0].text)).toEqual(JSON.parse(sponsorSlug.result.content[0].text));
    expect((JSON.parse(sponsorLabel.result.content[0].text) as Array<{ id: string }>).map((i) => i.id)).toEqual(["campus-venue"]);

    const byFreeText = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "investors", q: "vc" } }),
        }),
      ),
    );
    expect((JSON.parse(byFreeText.result.content[0].text) as Array<{ id: string }>).map((i) => i.id)).toEqual(["ridge-seed"]);

    const mentorSearch = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "search_directory", arguments: { kind: "mentors", category: "founder-coaching" } }),
        }),
      ),
    );
    expect((JSON.parse(mentorSearch.result.content[0].text) as Array<{ id: string }>).map((m) => m.id)).toEqual(["campus-mentor"]);
  });

  it("attaches live qualified D1 contributor karma aggregates in karma_leaderboard and contributor_leaderboard", async () => {
    const nowIso = new Date().toISOString();
    try {
      for (let i = 0; i < 10; i += 1) {
        await env.DB.prepare(
          "INSERT INTO fan_ratings (created_at, updated_at, edition, target_type, target_id, rater_hash, scores_json, weighted_score, note) VALUES (?, ?, '2026', 'contributor', 'example-contributor', ?, '{}', 4.8, '')",
        )
          .bind(nowIso, nowIso, `contrib-rater-${i}`)
          .run();
      }
      const karmaRes = await rpcBody(await callTool("/mcp/leaderbeard", "karma_leaderboard", { kind: "contributor" }));
      const karmaBody = JSON.parse(karmaRes.result.content[0].text);
      expect(karmaBody.status).toBe("qualified");
      expect(karmaBody.visibility_mode).toBe("full-public");
      expect(karmaBody.entries).toHaveLength(1);
      expect(karmaBody.entries[0].target_id).toBe("example-contributor");
      expect(karmaBody.entries[0].ratings_count).toBe(10);
      expect(karmaBody.entries[0].link).toBe(`${BASE}/contributors/#contributor-example-contributor`);

      const listRes = await rpcBody(await callTool("/mcp/leaderbeard", "contributor_leaderboard", { window: "past_year" }));
      const listBody = JSON.parse(listRes.result.content[0].text);
      expect(listBody.entries[0].karma.ratings_count).toBe(10);

      const profileRes = await rpcBody(
        await callTool("/mcp/leaderbeard", "entity_profile", { kind: "contributor", id: "example-contributor" }),
      );
      expect(JSON.parse(profileRes.result.content[0].text).karma.ratings_count).toBe(10);
    } finally {
      await env.DB.prepare("DELETE FROM fan_ratings WHERE target_type = 'contributor'").run();
    }
  });

  it("ranks repo-filtered contributor_leaderboard queries by the selected repo's lines rather than org totals", async () => {
    const handler = leaderbeardMcpHandler(
      {
        resources: [],
        companies: [],
        events: [],
        guides: [],
        regions: [],
        investors: [],
        sponsors: [],
        perks: [],
        fanFavorites: [],
        contributors: {
          generated_at: "2026-12-14T00:00:00Z",
          org: "Colorado-Startups",
          repos_scanned: 2,
          window_weeks: 52,
          formula: "abs(additions) + abs(deletions)",
          contributors: [
            {
              id: "org-heavy",
              login: "org-heavy",
              avatar_url: "https://avatars.githubusercontent.com/u/1?v=4",
              profile_url: "https://github.com/org-heavy",
              additions: 8000,
              deletions: 2000,
              lines_changed: 10000,
              past_year_additions: 8000,
              past_year_deletions: 2000,
              past_year_lines_changed: 10000,
              commits: 50,
              repos_count: 2,
              repos: ["website", "photon-mountain"],
              top_repos: [
                {
                  repo: "website",
                  additions: 7980,
                  deletions: 2000,
                  lines_changed: 9980,
                  past_year_additions: 7980,
                  past_year_deletions: 2000,
                  past_year_lines_changed: 9980,
                  commits: 49,
                },
                {
                  repo: "photon-mountain",
                  additions: 20,
                  deletions: 0,
                  lines_changed: 20,
                  past_year_additions: 20,
                  past_year_deletions: 0,
                  past_year_lines_changed: 20,
                  commits: 1,
                },
              ],
            },
            {
              id: "repo-heavy",
              login: "repo-heavy",
              avatar_url: "https://avatars.githubusercontent.com/u/2?v=4",
              profile_url: "https://github.com/repo-heavy",
              additions: 40,
              deletions: 20,
              lines_changed: 60,
              past_year_additions: 40,
              past_year_deletions: 20,
              past_year_lines_changed: 60,
              commits: 3,
              repos_count: 1,
              repos: ["photon-mountain"],
              top_repos: [
                {
                  repo: "photon-mountain",
                  additions: 40,
                  deletions: 20,
                  lines_changed: 60,
                  past_year_additions: 40,
                  past_year_deletions: 20,
                  past_year_lines_changed: 60,
                  commits: 3,
                },
              ],
            },
          ],
        },
      },
      BASE,
    );

    const orgRes = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "contributor_leaderboard", arguments: { window: "past_year" } }),
        }),
      ),
    );
    const orgBody = JSON.parse(orgRes.result.content[0].text);
    expect(orgBody.ranking_scope).toBe("organization");
    expect(orgBody.repo_filter).toBeNull();
    expect(orgBody.entries.map((e: { id: string }) => e.id)).toEqual(["org-heavy", "repo-heavy"]);
    expect(orgBody.entries[0].organization_totals.past_year_lines_changed).toBe(10000);

    for (const window of ["past_year", "all_time"] as const) {
      const repoRes = await rpcBody(
        await handler.fetch(
          new Request(`${BASE}/mcp/leaderbeard`, {
            method: "POST",
            headers: HEADERS,
            body: rpc("tools/call", { name: "contributor_leaderboard", arguments: { window, repo: "photon-mountain" } }),
          }),
        ),
      );
      const repoBody = JSON.parse(repoRes.result.content[0].text);
      expect(repoBody.ranking_scope).toBe("repository");
      expect(repoBody.repo_filter).toBe("photon-mountain");
      expect(repoBody.entries.map((e: { id: string; rank: number }) => [e.id, e.rank])).toEqual([
        ["repo-heavy", 1],
        ["org-heavy", 2],
      ]);
      expect(repoBody.entries[0].repo_totals.past_year_lines_changed).toBe(60);
      expect(repoBody.entries[1].repo_totals.past_year_lines_changed).toBe(20);
      expect(repoBody.entries[1].organization_totals.past_year_lines_changed).toBe(10000);
    }

    const uniquePartialRes = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "contributor_leaderboard", arguments: { repo: "photon" } }),
        }),
      ),
    );
    const uniquePartial = JSON.parse(uniquePartialRes.result.content[0].text);
    expect(uniquePartial.repo_filter).toBe("photon-mountain");
    expect(uniquePartial.entries.map((e: { id: string }) => e.id)).toEqual(["repo-heavy", "org-heavy"]);

    const ambiguousRes = await rpcBody(
      await handler.fetch(
        new Request(`${BASE}/mcp/leaderbeard`, {
          method: "POST",
          headers: HEADERS,
          body: rpc("tools/call", { name: "contributor_leaderboard", arguments: { repo: "t" } }),
        }),
      ),
    );
    expect(ambiguousRes.result.isError).toBe(true);
    expect(JSON.parse(ambiguousRes.result.content[0].text).matching_repositories).toEqual(["photon-mountain", "website"]);
  });
});
