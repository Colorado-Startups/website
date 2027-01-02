import type { OpenCompany, OpenEvent } from "@cs/shared";
import { describe, expect, it } from "vitest";

import { COLYMPUS_LINUX_RELEASE } from "../../../src/lib/colympus/colympus";
import { placeRegion } from "../../../src/lib/data/open-data";
import type { OpenData } from "../../../worker/mcp/data";
import { events, heroAgents, howToContribute, MAX_RESULTS, region, regionsRanking, search, siteDirectory, thisWeek, words } from "../../../worker/mcp/tools";

const ORIGIN = "https://coloradostartups.org";

const company = (id: string, name: string, region: OpenCompany["region"]): OpenCompany => ({
  id,
  name,
  website: `https://${id}.example`,
  hq_city: "Boulder",
  sector: "Space",
  description: "Builds satellites.",
  sources: [`https://${id}.example`],
  groups: ["Overall"],
  region,
});

const event = (id: string, start: string, end: string, region: OpenEvent["region"]): OpenEvent => ({
  id,
  title: `Meetup ${id}`,
  start,
  end,
  allDay: false,
  location: null,
  url: null,
  inPerson: true,
  region,
});

const DATA: OpenData = {
  resources: [
    {
      id: "springs-space",
      name: "Springs Space",
      url: "https://springsspace.example",
      stage: "launch",
      substage: "develop",
      city: "Colorado Springs",
      type: "coworking",
      description: "Coworking for Fluxon Ridge founders.",
    },
    {
      id: "springs-ventures",
      name: "Springs Ventures",
      url: "https://springsventures.example",
      stage: "launch",
      substage: "investors",
      city: "Colorado Springs",
      type: "investor",
      description: "Seed capital in Colorado Springs.",
    },
  ],
  companies: Array.from({ length: 30 }, (_, i) => company(`co-${i}`, `Orbit ${i}`, i % 2 ? "fluxon-ridge" : "photon-mountain")),
  events: [
    event("a", "2026-11-10T18:00:00-07:00", "2026-11-10T20:00:00-07:00", "photon-mountain"),
    event("b", "2026-11-16T18:00:00-07:00", "2026-11-16T20:00:00-07:00", "fluxon-ridge"),
    event("c", "2026-11-20T18:00:00-07:00", "2026-11-20T20:00:00-07:00", "photon-mountain"),
  ],
  guides: [
    {
      id: "funding-programs",
      title: "Funding programs for Colorado startups",
      description: "Angel groups and investors.",
      url: "/guides/funding-programs/",
      answer: "Startup Resources lists angel groups.",
      region: "elsewhere",
    },
  ],
  investors: [],
  sponsors: [],
  perks: [],
  fanFavorites: [],
  regions: [
    {
      id: "fluxon-ridge",
      name: "Fluxon Ridge",
      summary: "Colorado Springs.",
      url: "/regions/fluxon-ridge/",
      cities: ["Colorado Springs"],
      nearby: [],
      resources: ["springs-space", "springs-ventures"],
      counts: { startups: 7, investors: 2, events: 5, resources: 36 },
      activity: { score: 50, rank: 2, totalRegions: 6, formula: "Score", asOf: "2026-12-09" },
      siteUrl: "https://fluxon-ridge.coloradostartups.org",
      mcpUrl: "https://fluxon-ridge.coloradostartups.org/mcp",
    } as never,
    {
      id: "photon-mountain",
      name: "Photon Mountain",
      summary: "Boulder and Denver.",
      url: "/regions/photon-mountain/",
      cities: ["Boulder"],
      nearby: [],
      resources: [],
      counts: { startups: 85, investors: 56, events: 13, resources: 249 },
      activity: { score: 403, rank: 1, totalRegions: 6, formula: "Score", asOf: "2026-12-09" },
    } as never,
  ],
};

describe("search", () => {
  it("caps results at 25", () => {
    expect(search(DATA, { words: "orbit" }, ORIGIN)).toHaveLength(MAX_RESULTS);
  });

  it("filters by type and region", () => {
    const hits = search(DATA, { words: "orbit", type: "company", region: "fluxon-ridge" }, ORIGIN);
    expect(hits.length).toBe(15);
    expect(hits.every((h) => h.region === "fluxon-ridge")).toBe(true);
    expect(search(DATA, { words: "orbit", type: "guide" }, ORIGIN)).toEqual([]);
  });

  it("finds a guide by a word in its answer, with an absolute link", () => {
    const [hit] = search(DATA, { words: "angel" }, ORIGIN);
    expect(hit).toMatchObject({ type: "guide", url: `${ORIGIN}/guides/funding-programs/` });
  });

  it("returns nothing for a query with no words", () => {
    expect(words("? !")).toEqual([]);
    expect(search(DATA, { words: "?" }, ORIGIN)).toEqual([]);
  });
});

describe("events", () => {
  const now = new Date("2026-11-15T17:00:00Z");

  it("starts today in Denver by default", () => {
    expect(events(DATA, {}, now).map((e) => e.id)).toEqual(["b", "c"]);
  });

  it("keeps the days between from and to, in one region", () => {
    expect(events(DATA, { from: "2026-11-01", to: "2026-11-16" }, now).map((e) => e.id)).toEqual(["a", "b"]);
    expect(events(DATA, { from: "2026-11-01", region: "photon-mountain" }, now).map((e) => e.id)).toEqual(["a", "c"]);
  });
});

describe("region", () => {
  it("counts a region's companies and upcoming events and exposes activity counts separately", () => {
    const r = region(DATA, "fluxon-ridge", ORIGIN, new Date("2026-11-15T17:00:00Z"))!;
    expect(r.counts).toEqual({ resources: 2, companies: 15, upcomingEvents: 1 });
    expect(r.resources).toHaveLength(2);
    expect(r.counts.resources).toBe(r.resources.length);
    expect(r.activity?.counts).toEqual({ startups: 7, investors: 2, events: 5, resources: 36 });
    expect(r.companies).toHaveLength(10);
    expect(r.url).toBe(`${ORIGIN}/regions/fluxon-ridge/`);
  });

  it("answers null for a region with no data", () => {
    expect(region(DATA, "plasma-prairie", ORIGIN, new Date())).toBeNull();
  });
});

describe("regionsRanking", () => {
  it("ranks every region by the activity regions.json carries, with counts and links", () => {
    const out = regionsRanking(DATA, ORIGIN);
    expect(out.totalRegions).toBe(2);
    expect(out.regions.map((r) => r.id)).toEqual(["photon-mountain", "fluxon-ridge"]);
    const peak = out.regions.find((r) => r.id === "fluxon-ridge")!;
    expect(peak.rank).toBe(2);
    expect(peak.score).toBe(50);
    expect(peak.counts).toEqual({ startups: 7, investors: 2, events: 5, resources: 36 });
    expect(peak.siteUrl).toBe("https://fluxon-ridge.coloradostartups.org");
    expect(peak.mcpUrl).toBe("https://fluxon-ridge.coloradostartups.org/mcp");
    expect(peak.url).toBe(`${ORIGIN}/regions/fluxon-ridge/`);
    expect(out.formula).toBe("Score = Startups + Investors + Angels + Sponsors + Mentors + Contributors + Upcoming Events + Non-Investor Resources");
  });

  it("scores a region whose row predates the counts as 0 rather than failing", () => {
    const data: OpenData = {
      ...DATA,
      regions: [
        {
          id: "plasma-prairie",
          name: "Plasma Prairie",
          summary: "Fort Collins.",
          url: "/regions/plasma-prairie/",
          cities: ["Fort Collins"],
          nearby: [],
          resources: [],
        } as never,
      ],
    };
    const out = regionsRanking(data, ORIGIN);
    expect(out.regions[0]).toMatchObject({ id: "plasma-prairie", rank: null, score: 0, counts: null });
  });
});

describe("placeRegion", () => {
  it("reads the city out of a street address", () => {
    expect(placeRegion("Junkyard Social Club, 2525 Frontier Ave Suite A, Boulder, CO 80301, USA")).toBe("photon-mountain");
    expect(placeRegion("Exponential Impact, 2 N Cascade Ave, Colorado Springs, CO 80903")).toBe("fluxon-ridge");
  });

  it("leaves an online or missing location elsewhere", () => {
    expect(placeRegion("Virtual and in person (check registration)")).toBe("elsewhere");
    expect(placeRegion(null)).toBe("elsewhere");
  });
});

describe("thisWeek", () => {
  // One event a day at noon Denver time, plus one all-day event, around both
  // 2026 clock changes: spring forward on 2026-03-08, fall back on 2026-11-01.
  const day = (d: string, offset: string) => event(`d-${d}`, `${d}T12:00:00${offset}`, `${d}T13:00:00${offset}`, "photon-mountain");
  const WEEK: OpenData = {
    ...DATA,
    events: [
      day("2026-03-07", "-07:00"),
      day("2026-03-08", "-06:00"),
      day("2026-03-14", "-06:00"),
      day("2026-03-15", "-06:00"),
      day("2026-10-31", "-06:00"),
      day("2026-11-01", "-07:00"),
      day("2026-11-07", "-07:00"),
      { ...event("d-2026-11-08", "2026-11-08", "2026-11-08", "photon-mountain"), allDay: true },
    ],
  };
  const ids = (now: string) => thisWeek(WEEK, {}, ORIGIN, new Date(now)).events.map((e) => e.id);
  const window = (now: string) => {
    const w = thisWeek(WEEK, {}, ORIGIN, new Date(now));
    return [w.from, w.to];
  };

  it("starts on 2026-03-08 just before spring forward (01:59 MST)", () => {
    expect(window("2026-03-08T08:59:00Z")).toEqual(["2026-03-08", "2026-03-14"]);
    expect(ids("2026-03-08T08:59:00Z")).toEqual(["d-2026-03-08", "d-2026-03-14"]);
  });

  it("starts on 2026-03-08 just after spring forward (03:01 MDT)", () => {
    expect(window("2026-03-08T09:01:00Z")).toEqual(["2026-03-08", "2026-03-14"]);
    expect(ids("2026-03-08T09:01:00Z")).toEqual(["d-2026-03-08", "d-2026-03-14"]);
  });

  it("is still 2026-03-07 at 23:59 MST the night before", () => {
    expect(window("2026-03-08T06:59:00Z")).toEqual(["2026-03-07", "2026-03-13"]);
    expect(ids("2026-03-08T06:59:00Z")).toEqual(["d-2026-03-07", "d-2026-03-08"]);
  });

  it("starts on 2026-11-01 just before and just after fall back", () => {
    // 01:59 MDT, then 01:01 MST: the same Denver day either side.
    for (const now of ["2026-11-01T07:59:00Z", "2026-11-01T08:01:00Z"]) {
      expect(window(now)).toEqual(["2026-11-01", "2026-11-07"]);
      expect(ids(now)).toEqual(["d-2026-11-01", "d-2026-11-07"]);
    }
  });

  it("is still 2026-11-01 at 23:30 MST, after the hour fall back adds", () => {
    expect(window("2026-11-02T06:30:00Z")).toEqual(["2026-11-01", "2026-11-07"]);
  });

  it("leaves out an event on day 8", () => {
    expect(ids("2026-11-01T18:00:00Z")).not.toContain("d-2026-11-08");
    expect(ids("2026-03-08T18:00:00Z")).not.toContain("d-2026-03-15");
  });

  it("keeps at most 10 events, soonest first, and counts the rest", () => {
    const many: OpenData = {
      ...DATA,
      events: Array.from({ length: 12 }, (_, i) => event(`m${String(11 - i).padStart(2, "0")}`, `2026-11-1${i % 6}T0${i % 10}:00:00-07:00`, `2026-11-1${i % 6}T23:00:00-07:00`, "fluxon-ridge")),
    };
    const w = thisWeek(many, {}, ORIGIN, new Date("2026-11-10T15:00:00Z"));
    expect(w.events).toHaveLength(10);
    expect(w.moreEvents).toBe(2);
    const starts = w.events.map((e) => e.start);
    expect(starts).toEqual([...starts].sort());
  });
});

describe("howToContribute", () => {
  it("returns available information and all six contribution areas with absolute URLs", () => {
    const res = howToContribute(ORIGIN);
    expect(res.area).toBe("all");
    expect(res.disclosure).toContain("Hero Agents");
    expect(res.available_information.umbrella_mcp.tools).toContain("how_to_contribute");
    expect(res.available_information.regions).toHaveLength(7);

    const c = res.contributions as Record<string, any>;
    expect(Object.keys(c).sort()).toEqual(["colympus", "community", "events", "github", "leaderboards", "resources"]);

    // (A) Community
    expect(c.community.links.community_hub).toBe(`${ORIGIN}/community/`);
    expect(c.community.links.slack).toBe(`${ORIGIN}/join/slack/`);
    expect(c.community.links.github_sponsors).toBe("https://github.com/sponsors/Colorado-Startups");
    expect(c.community.links.community_guide).toBe(`${ORIGIN}/guides/how-to-get-involved/`);
    expect(c.community.links.leadership_playbook).toBe(`${ORIGIN}/guides/volunteer-leadership-playbook/`);
    expect(c.community.open_seats_summary).toContain("33 open unpaid volunteer seats");

    // (B) GitHub repos (website + all 7 regions + all 50 active public repos)
    expect(c.github.links.website_repo).toBe("https://github.com/Colorado-Startups/website");
    expect(c.github.links.build_guide).toBe(`${ORIGIN}/guides/how-to-help-build/`);
    expect(c.github.total_active_public_repos).toBe(50);
    expect(c.github.all_public_repos.flatMap((g: { repos: unknown[] }) => g.repos)).toHaveLength(50);
    expect(c.github.non_coder_and_ai_workflows.length).toBeGreaterThanOrEqual(3);
    expect(c.github.region_games_opt_in.file_url).toBe(
      "https://github.com/Colorado-Startups/website/blob/main/data/contributor-leaderboard/regions.yaml",
    );
    expect(c.github.region_games_opt_in.regions).toHaveLength(7);
    expect(c.github.region_repos).toHaveLength(7);
    expect(c.github.summary).toContain("Guildalf, a Hero Agent");
    expect(c.github.community_and_ecosystem_repos).toHaveLength(16);
    expect(c.github.community_and_ecosystem_repos.map((r: { name: string }) => r.name)).toContain("colympus");
    expect(res.available_information.guides).toHaveLength(3);

    // (C) Leaderboards: all 7 suggest + review paths
    expect(c.leaderboards.boards).toHaveLength(7);
    for (const board of c.leaderboards.boards) {
      expect(board.suggest_url).toMatch(/^https:\/\/coloradostartups\.org\//);
      expect(board.review_url).toMatch(/^https:\/\/coloradostartups\.org\//);
    }

    // (D) Resources: suggest addition + edit path
    expect(c.resources.links.suggest_addition).toBe(`${ORIGIN}/ecosystem-canvas/suggest/`);
    expect(c.resources.links.edit_or_update_repo).toBe("https://github.com/Colorado-Startups/resources");

    // (E) Events: add + Google, Apple, Outlook 365, Outlook.com, ICS
    expect(c.events.links.add_event).toBe(`${ORIGIN}/event-calendar/submit/`);
    expect(c.events.subscribe.google_calendar).toContain("calendar.google.com");
    expect(c.events.subscribe.apple_calendar).toBe("webcal://coloradostartups.org/calendar.ics");
    expect(c.events.subscribe.outlook_365).toContain("outlook.office.com");
    expect(c.events.subscribe.outlook_com).toContain("outlook.live.com");
    expect(c.events.subscribe.ics_download).toBe(`${ORIGIN}/calendar.ics`);

    // (F) Colympus, Hero Agents, Founders Guild
    expect(c.colympus.summary).toContain("$0");
    expect(c.colympus.summary).toContain("Hero Agents");
    expect(c.colympus.summary).toContain("Founders Guild");
    expect(c.colympus.disclosure).toContain("powered by AI");
    expect(c.colympus.links.colympus_download_guide).toBe(`${ORIGIN}/colympus/app/`);
    expect(c.colympus.links.founders_guild).toBe(`${ORIGIN}/founders/`);
    expect(c.colympus.links.linux_release).toBe(COLYMPUS_LINUX_RELEASE);
    expect(c.colympus.status).toContain("v1.3.0");
  });

  it("filters contributions to one requested area", () => {
    const res = howToContribute(ORIGIN, "events");
    expect(res.area).toBe("events");
    expect(Object.keys(res.contributions)).toEqual(["events"]);
  });
});

describe("expanded search, heroAgents, and siteDirectory", () => {
  const RICH: OpenData = {
    ...DATA,
    perks: [
      {
        id: "cloud-perk",
        program: "Cloud Startup Credits",
        provider: "CloudCo",
        category: "cloud-gpu",
        bucket: "incorporated",
        covers: ["cloud"],
        credit_first: 1000,
        credit_max: 5000,
        amount_note: "$5,000 in GPU credits.",
        requirements: ["Incorporated"],
        term: "1 year",
        traps: { card_required: false, expiry: "1 year", overage: "stops", trains_on_data: false },
        url: "https://example.org/perk",
        source: "https://example.org/perk",
        checked: "2026-12-01",
      } as never,
    ],
    agents: [
      {
        id: "perkules",
        name: "Perkules",
        title: "Lord of Perks",
        role: "Tracks startup credits",
        track: "growth",
        summary: "Tracks trap-checked cloud credits.",
        on_site_summary: "Tracks verified startup perks.",
        note: "Apache-2.0",
        disclosure: "Perkules is a Hero Agent powered by AI.",
        url: "/agents/#perkules",
        app_url: "/perkules-app/",
        repo_url: "https://github.com/Colorado-Startups/perkules",
        mcp_url: "/mcp/perkules",
        keywords: ["credits", "perks"],
      },
    ],
    angelInvestors: [
      {
        id: "jane-angel",
        name: "Jane Angel",
        website: "https://example.org/jane",
        hq_city: "Boulder",
        region: "photon-mountain",
        stages: ["pre-seed"],
        sectors: ["Climate"],
        description: "Personal checks in climate tech.",
        sources: ["https://example.org/jane"],
        groups: ["2026"],
      } as never,
    ],
  };

  it("finds perks, agents, and angel investors via unified search", () => {
    expect(search(RICH, { words: "credits", type: "perk" }, ORIGIN)[0]).toMatchObject({
      type: "perk",
      id: "cloud-perk",
      url: `${ORIGIN}/perks/cloud-perk/`,
      website: "/startup-credits/#p-cloud-perk",
    });
    expect(search(RICH, { words: "perkules", type: "agent" }, ORIGIN)[0]).toMatchObject({
      type: "agent",
      id: "perkules",
      url: `${ORIGIN}/perkules-app/`,
    });
    expect(search(RICH, { words: "climate", region: "photon-mountain" }, ORIGIN).map((h) => h.type)).toEqual(["angel-investor"]);
  });

  it("returns Hero Agents and full site directory with absolute URLs", () => {
    const ha = heroAgents(RICH, { track: "growth" }, ORIGIN)!;
    expect(ha.count).toBe(1);
    expect(ha.agents[0]?.mcp_url).toBe(`${ORIGIN}/mcp/perkules`);
    expect(heroAgents(RICH, { id: "missing" }, ORIGIN)).toBeNull();
    const withKnowstor = {
      ...RICH,
      agents: [
        ...RICH.agents,
        {
          id: "knowstor",
          name: "Knowstor",
          title: "Keeper of Guides & Resources",
          role: "Guides & Resources",
          track: "growth" as const,
          summary: "Guides and verified resource hubs.",
          on_site_summary: "Charts Colorado resources.",
          url: "/agents/#knowstor",
          mcp_url: "/mcp/knowstor",
          repo_url: "https://github.com/Colorado-Startups/knowstor",
          disclosure: "Knowstor is a Hero Agent.",
          keywords: ["knowstor", "resourzeus"],
        },
      ],
    };
    const legacyLookup = heroAgents(withKnowstor, { id: "resourzeus" }, ORIGIN);
    const canonicalLookup = heroAgents(withKnowstor, { id: "knowstor" }, ORIGIN);
    expect(legacyLookup?.agents[0]?.id).toBe("knowstor");
    expect(legacyLookup).toEqual(canonicalLookup);

    const dir = siteDirectory(RICH, ORIGIN);
    expect(dir.mcp_servers).toHaveLength(5);
    expect(dir.open_data.json_files).toHaveLength(14);
    expect(dir.discovery.llms_txt).toBe(`${ORIGIN}/llms.txt`);
    expect(dir.discovery.ard).toBe(`${ORIGIN}/.well-known/ard.json`);
    expect(dir.discovery.agent_card).toBe(`${ORIGIN}/.well-known/agent-card.json`);
    expect(dir.discovery.server_card_well_known).toBe(`${ORIGIN}/.well-known/mcp/server-card.json`);
    expect(dir.moonshot_projects).toHaveLength(7);
    expect(dir.moonshot_projects.find((m) => m.region_id === "photon-mountain")?.id).toBe("photonic-computer");
    const fluxonMoonshot = dir.moonshot_projects.find((m) => m.region_id === "fluxon-ridge");
    expect(fluxonMoonshot).toBeDefined();
    expect(region(RICH, "fluxon-ridge", ORIGIN, new Date("2026-11-01T18:00:00Z"))?.moonshot_project).toEqual(fluxonMoonshot);
    expect(dir.pages.directory).toBe(`${ORIGIN}/directory/`);
  });
});
