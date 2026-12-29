import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { InvestorSchema } from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  ACTIVITY_FORMULA,
  countRegionInvestors,
  dedupeRegionInvestors,
  nameKey,
  normalizeUrl,
  rankRegions,
  regionContributorLines,
  regionCounts,
  regionPlacementBreakdown,
} from "../../../src/lib/regions/activity";
import { buildContributorRegionMap } from "../../../src/lib/leaderboard/contributors";
import { regionMarkdown, regionsMarkdown } from "../../../src/lib/regions/markdown";
import { assignRegionPlacement, REGIONS } from "../../../src/lib/regions/match";

describe("activity math", () => {
  it("deduplicates investor firms and investor-type resource cards by normalized name", () => {
    const counts = regionCounts(
      "photon-mountain",
      [{ id: "co-1", name: "Co 1", website: "https://co1.example", hq_city: "Boulder", sector: "AI", description: "x", sources: ["https://co1.example"] }],
      [
        {
          id: "inv-1",
          name: "Foundry Group",
          website: "https://foundry.example",
          investor_type: "vc",
          hq_city: "Boulder",
          stages: ["seed"],
          sectors: ["Software"],
          description: "x",
          sources: ["https://foundry.example"],
        },
      ],
      [
        {
          id: "foundry-group",
          name: "Foundry Group!",
          url: "https://foundry.example",
          stage: "launch",
          substage: "investors",
          city: "Boulder",
          type: "investor",
          description: "x",
          status: "active",
        },
        {
          id: "boulder-cowork",
          name: "Boulder Cowork",
          url: "https://cowork.example",
          stage: "launch",
          substage: "develop",
          city: "Boulder",
          type: "coworking",
          description: "x",
          status: "active",
        },
      ] as never,
      [
        {
          id: "ev-1",
          title: "Boulder Founders",
          start: "2026-12-10T10:00:00-07:00",
          end: "2026-12-10T11:00:00-07:00",
          allDay: false,
          location: "Boulder, CO",
          url: null,
          inPerson: true,
        },
      ],
      REGIONS,
    );
    expect(nameKey("Foundry Group!")).toBe("foundry group");
    expect(counts).toEqual({
      startups: 1,
      investors: 1,
      angelInvestors: 0,
      sponsors: 0,
      mentors: 0,
      contributors: 0,
      events: 1,
      resources: 1,
    });
  });

  it("deduplicates investor aliases sharing a normalized website URL and guards malformed URLs", () => {
    expect(normalizeUrl("https://www.bfgpartners.com/")).toBe("bfgpartners.com");
    expect(normalizeUrl("http://BFGPARTNERS.COM")).toBe("bfgpartners.com");
    expect(normalizeUrl("not-a-url")).toBeNull();
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();

    const investors = [
      {
        id: "bfg-partners",
        name: "BFG Partners",
        website: "https://bfgpartners.com/",
        investor_type: "vc",
        hq_city: "Boulder",
        stages: ["seed"],
        sectors: ["Consumer products"],
        description: "Boulder investment firm.",
        sources: ["https://bfgpartners.com/"],
      },
    ];
    const cards = [
      {
        id: "boulder-food-group-partners",
        name: "Boulder Food Group Partners",
        url: "https://www.bfgpartners.com",
        stage: "launch",
        substage: "investors",
        city: "Boulder",
        type: "investor",
        description: "Now BFG Partners.",
        status: "active",
      },
      {
        id: "broken-url-angel",
        name: "Front Range Angels",
        url: "not a valid url",
        stage: "launch",
        substage: "investors",
        city: "Boulder",
        type: "investor",
        description: "Malformed URL should not crash.",
        status: "active",
      },
    ] as never;

    const deduped = dedupeRegionInvestors("photon-mountain", investors, cards, REGIONS);
    expect(deduped.firms).toHaveLength(1);
    expect(deduped.extraCards.map((c) => c.id)).toEqual(["broken-url-angel"]);
    expect(deduped.total).toBe(2);
    expect(countRegionInvestors("photon-mountain", investors, cards, REGIONS)).toBe(2);
  });

  it("deduplicates statewide resource cards against verified firms in other buckets by name and by URL", () => {
    const investors = [
      {
        id: "firstmile-ventures",
        name: "FirstMile Ventures",
        website: "https://firstmilevc.example/",
        investor_type: "vc",
        hq_city: "Colorado Springs",
        stages: ["seed"],
        sectors: ["Software"],
        description: "Fluxon Ridge investor.",
        sources: ["https://firstmilevc.example/"],
      },
      {
        id: "grotech-ventures",
        name: "Grotech Ventures",
        website: "https://grotech.example/",
        investor_type: "vc",
        hq_city: "Reston",
        stages: ["seed"],
        sectors: ["Software"],
        description: "Out-of-state investor.",
        sources: ["https://grotech.example/"],
      },
    ];
    const cards = [
      {
        id: "firstmile-statewide",
        name: "FirstMile Ventures",
        url: "https://firstmilevc.example/",
        stage: "launch",
        substage: "investors",
        city: "statewide",
        type: "investor",
        description: "Exact name duplicate in statewide bucket.",
        status: "active",
      },
      {
        id: "grotech-statewide",
        name: "Grotech",
        url: "https://www.grotech.example",
        stage: "launch",
        substage: "investors",
        city: "statewide",
        type: "investor",
        description: "URL-only alias in statewide bucket.",
        status: "active",
      },
      {
        id: "unique-statewide",
        name: "Front Range Capital",
        url: "https://frontrangecap.example/",
        stage: "launch",
        substage: "investors",
        city: "statewide",
        type: "investor",
        description: "Legitimate statewide listing.",
        status: "active",
      },
    ] as never;

    const spacePeak = dedupeRegionInvestors("fluxon-ridge", investors, cards, REGIONS);
    expect(spacePeak.firms.map((f) => f.id)).toEqual(["firstmile-ventures"]);
    expect(spacePeak.extraCards).toEqual([]);
    expect(spacePeak.total).toBe(1);

    const elsewhere = dedupeRegionInvestors("elsewhere", investors, cards, REGIONS);
    expect(elsewhere.firms.map((f) => f.id)).toEqual(["grotech-ventures"]);
    expect(elsewhere.extraCards.map((c) => c.id)).toEqual(["unique-statewide"]);
    expect(elsewhere.total).toBe(2);
  });

  it("counts sponsors, mentors, and opt-in contributors scored by |additions| + |deletions|", () => {
    const contributorRegions = buildContributorRegionMap([
      { id: "delete-hero", login: "delete-hero", region: "fluxon-ridge" },
      { id: "add-builder", login: "add-builder", region: "photon-mountain" },
    ]);
    const contributors = [
      {
        id: "delete-hero",
        login: "delete-hero",
        avatar_url: "https://avatars.example/delete-hero",
        profile_url: "https://github.com/delete-hero",
        additions: 0,
        deletions: 42,
        lines_changed: 42,
        past_year_additions: 0,
        past_year_deletions: 42,
        past_year_lines_changed: 42,
        commits: 2,
        repos_count: 1,
        top_repos: [],
      },
      {
        id: "add-builder",
        login: "add-builder",
        avatar_url: "https://avatars.example/add-builder",
        profile_url: "https://github.com/add-builder",
        additions: 30,
        deletions: 12,
        lines_changed: 42,
        past_year_additions: 30,
        past_year_deletions: 12,
        past_year_lines_changed: 42,
        commits: 3,
        repos_count: 1,
        top_repos: [],
      },
      {
        id: "not-opted-in",
        login: "not-opted-in",
        avatar_url: "https://avatars.example/none",
        profile_url: "https://github.com/not-opted-in",
        additions: 999,
        deletions: 111,
        lines_changed: 1110,
        past_year_additions: 999,
        past_year_deletions: 111,
        past_year_lines_changed: 1110,
        commits: 5,
        repos_count: 1,
        top_repos: [],
      },
    ];
    const extra = {
      angelInvestors: [
        {
          id: "angel-1",
          name: "Peak Angel",
          website: "https://angel.example",
          hq_city: "Colorado Springs",
          region: "fluxon-ridge" as const,
          stages: ["pre-seed" as const],
          sectors: ["Software"],
          description: "Angel investor in Colorado Springs.",
          sources: ["https://angel.example"],
        },
      ],
      sponsors: [
        {
          id: "sp-1",
          name: "Peak Sponsor",
          website: "https://sponsor.example",
          hq_city: "Colorado Springs",
          region: "fluxon-ridge" as const,
          sponsor_type: "corporate-partner" as const,
          support_types: ["event-backing" as const],
          description: "x",
          sources: ["https://sponsor.example"],
        },
      ],
      mentors: [
        {
          id: "mn-1",
          name: "Peak Mentor",
          website: "https://mentor.example",
          hq_city: "Colorado Springs",
          region: "fluxon-ridge" as const,
          mentor_type: "mentor-network" as const,
          focus_areas: ["founder-coaching" as const],
          description: "x",
          sources: ["https://mentor.example"],
        },
      ],
      contributors,
      contributorRegions,
    };

    const peakCounts = regionCounts("fluxon-ridge", [], [], [], [], REGIONS, extra);
    expect(peakCounts).toEqual({
      startups: 0,
      investors: 0,
      angelInvestors: 1,
      sponsors: 1,
      mentors: 1,
      contributors: 1,
      events: 0,
      resources: 0,
    });
    expect(regionContributorLines("fluxon-ridge", extra)).toBe(42);
    expect(regionContributorLines("photon-mountain", extra)).toBe(42);
    expect(regionContributorLines("plasma-prairie", extra)).toBe(0);

    const breakdown = regionPlacementBreakdown("fluxon-ridge", [], [], [], [], REGIONS, extra);
    expect(breakdown.inBoundary.contributors).toBe(0);
    expect(breakdown.surrounding.contributors).toBe(0);
    expect(breakdown.inBoundary.angelInvestors).toBe(1);
    expect(breakdown.inBoundary.sponsors).toBe(1);
    expect(breakdown.inBoundary.mentors).toBe(1);
  });

  it("ranks all seven regions deterministically by score and tiebreakers including contributor lines", () => {
    const ranked = rankRegions(
      REGIONS,
      (id) =>
        id === "fluxon-ridge"
          ? { startups: 5, investors: 2, angelInvestors: 1, sponsors: 2, mentors: 1, contributors: 1, events: 3, resources: 6 }
          : id === "photon-mountain"
            ? { startups: 10, investors: 5, angelInvestors: 2, sponsors: 4, mentors: 3, contributors: 2, events: 5, resources: 21 }
            : { startups: 0, investors: 0, angelInvestors: 0, sponsors: 0, mentors: 0, contributors: 0, events: 0, resources: 0 },
      (id) => (id === "photon-mountain" ? 1000 : id === "fluxon-ridge" ? 250 : 0),
    );
    expect(ranked).toHaveLength(7);
    expect(ranked[0]!.id).toBe("photon-mountain");
    expect(ranked[0]!.rank).toBe(1);
    expect(ranked[0]!.score).toBe(52);
    expect(ranked[0]!.contributorLinesChanged).toBe(1000);
    expect(ranked[0]!.shareOfLeader).toBe(1);
    expect(ranked[1]!.id).toBe("fluxon-ridge");
    expect(ranked[1]!.rank).toBe(2);
    expect(ranked[1]!.score).toBe(21);
    expect(ranked[1]!.contributorLinesChanged).toBe(250);
    expect(ranked[1]!.shareOfLeader).toBeCloseTo(21 / 52, 5);

    const tieRanked = rankRegions(
      REGIONS,
      (id) =>
        id === "plasma-prairie" || id === "neuron-basin"
          ? { startups: 0, investors: 0, angelInvestors: 0, sponsors: 0, mentors: 0, contributors: 1, events: 0, resources: 0 }
          : { startups: 0, investors: 0, angelInvestors: 0, sponsors: 0, mentors: 0, contributors: 0, events: 0, resources: 0 },
      (id) => (id === "neuron-basin" ? 500 : id === "plasma-prairie" ? 100 : 0),
    );
    expect(tieRanked[0]!.id).toBe("neuron-basin");
    expect(tieRanked[1]!.id).toBe("plasma-prairie");
  });

  it("renders /regions/index.md and /regions/<id>/index.md with 8-metric formula and columns", () => {
    const ranked = rankRegions(REGIONS, () => ({
      startups: 1,
      investors: 0,
      angelInvestors: 2,
      sponsors: 1,
      mentors: 1,
      contributors: 0,
      events: 0,
      resources: 1,
    }));
    const link = (p: string) => `https://coloradostartups.org${p}`;
    const indexMd = regionsMarkdown(REGIONS, ranked, () => ({ area_sq_mi: 100, span_mi: 10, vs_silicon_valley: 0.5, roads: ["I-25"] }), link);
    expect(indexMd).toContain(ACTIVITY_FORMULA);
    expect(indexMd).toContain("| Rank | Region | Score | Startups | Investors | Angels | Sponsors | Mentors | Contributors | Events | Resources | vs Silicon Valley |");
    expect(indexMd).toContain("Photon Mountain");
    expect(indexMd).toContain("Neuron Basin");
    const singleMd = regionMarkdown(REGIONS[0]!, ranked[0]!, undefined, link);
    expect(singleMd).toContain(`# ${REGIONS[0]!.name}`);
    expect(singleMd).toContain("Activity rank: #1 of 7");
    expect(singleMd).toContain("investors 0, angels 2, sponsors 1, mentors 1, contributors 0");
    expect(singleMd).toContain(`- Open-source moonshot project (${REGIONS[0]!.project.name}): https://github.com/${REGIONS[0]!.project.repo}`);
    expect(singleMd).toContain(`- Moonshot project board: https://github.com/orgs/Colorado-Startups/projects/${REGIONS[0]!.project.board_number}`);
    expect(singleMd).toContain(`- Moonshot discussions: ${REGIONS[0]!.project.discussions_url}`);
    expect(singleMd).toContain(`- Moonshot live viewer: ${REGIONS[0]!.project.viewer_url}`);
  });

  it("places west-slope-angels in zeolite-plateau so Region Games credits Zeolite Plateau", () => {
    const firmsDir = path.resolve(import.meta.dirname, "../../../../data/investors/firms");
    const firms = readdirSync(firmsDir)
      .filter((f) => f.endsWith(".yaml"))
      .sort()
      .map((f) => InvestorSchema.parse(parse(readFileSync(path.join(firmsDir, f), "utf8"))));

    const wsa = firms.find((f) => f.id === "west-slope-angels");
    expect(wsa).toBeDefined();
    expect(
      assignRegionPlacement({ id: wsa!.id, region: wsa!.region, city: wsa!.hq_city, lat: wsa!.lat, lon: wsa!.lon }, REGIONS),
    ).toEqual({
      region: "zeolite-plateau",
      placement: "inside",
    });

    const helios = dedupeRegionInvestors("zeolite-plateau", firms, [], REGIONS);
    expect(helios.firms.map((f) => f.id)).toContain("west-slope-angels");
    expect(countRegionInvestors("zeolite-plateau", firms, [], REGIONS)).toBeGreaterThanOrEqual(1);
    const genome = dedupeRegionInvestors("neuron-basin", firms, [], REGIONS);
    expect(genome.firms.map((f) => f.id)).not.toContain("west-slope-angels");
  });

  it("counts every verified investor firm exactly once across all 7 regions plus elsewhere without duplicating resource cards", () => {
    const firmsDir = path.resolve(import.meta.dirname, "../../../../data/investors/firms");
    const firms = readdirSync(firmsDir)
      .filter((f) => f.endsWith(".yaml"))
      .sort()
      .map((f) => InvestorSchema.parse(parse(readFileSync(path.join(firmsDir, f), "utf8"))));

    const resBase = path.resolve(import.meta.dirname, "../../../../data/resources");
    const cards: Array<{
      id: string;
      name: string;
      url: string;
      stage: string;
      substage: string;
      city: string;
      type: string;
      description: string;
      status: string;
      lat?: number;
      lon?: number;
    }> = [];
    for (const stage of readdirSync(resBase)) {
      const stageDir = path.join(resBase, stage);
      if (!/^(idea|launch|growth|support)$/.test(stage)) continue;
      for (const f of readdirSync(stageDir).filter((x) => x.endsWith(".yaml")).sort()) {
        const parsed = parse(readFileSync(path.join(stageDir, f), "utf8")) as Record<string, unknown>;
        if (parsed.type === "investor" && (parsed.status ?? "active") === "active") {
          cards.push(parsed as never);
        }
      }
    }

    const buckets = [...REGIONS.map((r) => r.id), "elsewhere"] as const;
    const seenFirmIds = new Set<string>();
    const firmNames = new Set(firms.map((f) => nameKey(f.name)));
    const firmUrls = new Set(firms.map((f) => normalizeUrl(f.website)).filter((u): u is string => Boolean(u)));
    const extraCardIds = new Set<string>();
    const regionFirmCounts: Record<string, number> = {};

    for (const bucket of buckets) {
      const res = dedupeRegionInvestors(bucket, firms, cards as never, REGIONS);
      regionFirmCounts[bucket] = res.firms.length;
      for (const firm of res.firms) {
        expect(seenFirmIds.has(firm.id), `firm ${firm.id} counted more than once`).toBe(false);
        seenFirmIds.add(firm.id);
      }
      for (const card of res.extraCards) {
        expect(firmNames.has(nameKey(card.name)), `extra card ${card.id} duplicates firm name`).toBe(false);
        const cu = normalizeUrl(card.url);
        if (cu) {
          expect(firmUrls.has(cu), `extra card ${card.id} duplicates firm URL ${cu}`).toBe(false);
        }
        expect(extraCardIds.has(card.id), `extra card ${card.id} counted more than once`).toBe(false);
        extraCardIds.add(card.id);
      }
    }

    expect(seenFirmIds.size).toBe(firms.length);
    expect(regionFirmCounts["zeolite-plateau"]).toBeGreaterThanOrEqual(1);
    expect(regionFirmCounts["plasma-prairie"]).toBeGreaterThanOrEqual(1);
    expect(regionFirmCounts["fluxon-ridge"]).toBeGreaterThanOrEqual(2);
    expect(regionFirmCounts["graviton-upland"]).toBeGreaterThanOrEqual(2);
    expect(regionFirmCounts["neuron-basin"]).toBeGreaterThanOrEqual(10);
    expect(regionFirmCounts["photon-mountain"]).toBeGreaterThanOrEqual(45);
    expect(regionFirmCounts["therma-mesa"]).toBeGreaterThanOrEqual(2);
  });
});
