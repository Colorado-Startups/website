import { describe, expect, it } from "vitest";

import { ACTIVITY_FORMULA, countRegionInvestors, dedupeRegionInvestors, nameKey, normalizeUrl, rankRegions, regionCounts } from "../../../src/lib/regions/activity";
import { regionMarkdown, regionsMarkdown } from "../../../src/lib/regions/markdown";
import { REGIONS } from "../../../src/lib/regions/match";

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
    expect(counts).toEqual({ startups: 1, investors: 1, events: 1, resources: 1 });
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
        description: "Space Peak investor.",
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

    const spacePeak = dedupeRegionInvestors("space-peak", investors, cards, REGIONS);
    expect(spacePeak.firms.map((f) => f.id)).toEqual(["firstmile-ventures"]);
    expect(spacePeak.extraCards).toEqual([]);
    expect(spacePeak.total).toBe(1);

    const elsewhere = dedupeRegionInvestors("elsewhere", investors, cards, REGIONS);
    expect(elsewhere.firms.map((f) => f.id)).toEqual(["grotech-ventures"]);
    expect(elsewhere.extraCards.map((c) => c.id)).toEqual(["unique-statewide"]);
    expect(elsewhere.total).toBe(2);
  });

  it("ranks all seven regions deterministically by score and tiebreakers", () => {
    const ranked = rankRegions(REGIONS, (id) =>
      id === "space-peak"
        ? { startups: 5, investors: 2, events: 3, resources: 10 }
        : id === "photon-mountain"
          ? { startups: 10, investors: 5, events: 5, resources: 30 }
          : { startups: 0, investors: 0, events: 0, resources: 0 },
    );
    expect(ranked).toHaveLength(7);
    expect(ranked[0]!.id).toBe("photon-mountain");
    expect(ranked[0]!.rank).toBe(1);
    expect(ranked[0]!.score).toBe(50);
    expect(ranked[0]!.shareOfLeader).toBe(1);
    expect(ranked[1]!.id).toBe("space-peak");
    expect(ranked[1]!.rank).toBe(2);
    expect(ranked[1]!.score).toBe(20);
    expect(ranked[1]!.shareOfLeader).toBeCloseTo(0.4, 5);
  });

  it("renders /regions/index.md and /regions/<id>/index.md with formula and links", () => {
    const ranked = rankRegions(REGIONS, () => ({ startups: 1, investors: 0, events: 0, resources: 1 }));
    const link = (p: string) => `https://coloradostartups.org${p}`;
    const indexMd = regionsMarkdown(REGIONS, ranked, () => ({ area_sq_mi: 100, span_mi: 10, vs_silicon_valley: 0.5, roads: ["I-25"] }), link);
    expect(indexMd).toContain(ACTIVITY_FORMULA);
    expect(indexMd).toContain("Photon Mountain");
    expect(indexMd).toContain("Genome Basin");
    const singleMd = regionMarkdown(REGIONS[0]!, ranked[0]!, undefined, link);
    expect(singleMd).toContain(`# ${REGIONS[0]!.name}`);
    expect(singleMd).toContain("Activity rank: #1 of 7");
  });
});
