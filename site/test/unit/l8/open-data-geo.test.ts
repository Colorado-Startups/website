import { describe, expect, it } from "vitest";

import { openCompanies, openEvents, openInvestors, openRegions, placementForRecord } from "../../../src/lib/data/open-data";
import { regionCounts, regionPlacementBreakdown } from "../../../src/lib/regions/activity";
import { REGIONS } from "../../../src/lib/regions/match";
import { inRegion } from "../../../src/lib/regions/page";

describe("coordinate-based region placement and breakdowns", () => {
  it("splits Denver coordinates into Photon Mountain vs Genome Basin and tracks surrounding distances", () => {
    const downtown = placementForRecord({ id: "dt", city: "Denver", lat: 39.7527, lon: -105.0002 }, REGIONS);
    expect(downtown.region).toBe("photon-mountain");
    expect(downtown.placement).toBe("inside");
    expect(downtown.distance_km).toBe(0);

    const eastDenver = placementForRecord({ id: "east", city: "Denver", lat: 39.7482, lon: -104.8397 }, REGIONS);
    expect(eastDenver.region).toBe("genome-basin");
    expect(eastDenver.placement).toBe("inside");

    const lakewood = placementForRecord({ id: "lkw", city: "Lakewood", lat: 39.7097, lon: -105.0814 }, REGIONS);
    expect(lakewood.region).toBe("genome-basin");
    expect(lakewood.placement).toBe("surrounding");
    expect((lakewood.distance_km ?? 0) > 0).toBe(true);
  });

  it("wires openCompanies, openInvestors, openEvents, and openRegions with inBoundary vs surrounding counts", () => {
    const companies = [
      {
        id: "dt-co",
        name: "Downtown Co",
        website: "https://example.com/dt",
        hq_city: "Denver",
        sector: "AI",
        description: "Test.",
        sources: ["https://example.com/dt"],
        address: "1701 Wewatta St, Denver, CO 80202",
        lat: 39.7527,
        lon: -105.0002,
      },
      {
        id: "east-co",
        name: "East Bio",
        website: "https://example.com/east",
        hq_city: "Denver",
        sector: "Biotech",
        description: "Test.",
        sources: ["https://example.com/east"],
        address: "12635 E Montview Blvd, Aurora, CO 80045",
        lat: 39.7482,
        lon: -104.8397,
      },
      {
        id: "near-co",
        name: "Near Corridor",
        website: "https://example.com/near",
        hq_city: "Lakewood",
        sector: "Logistics",
        description: "Test.",
        sources: ["https://example.com/near"],
        address: "464 S Teller St, Lakewood, CO 80226",
        lat: 39.7097,
        lon: -105.0814,
      },
    ];

    const shaped = openCompanies(companies.map((c) => ({ company: c, groups: ["Overall"] })), REGIONS);
    expect(shaped.find((c) => c.id === "east-co")?.region).toBe("genome-basin");
    expect(shaped.find((c) => c.id === "near-co")?.placement).toBe("surrounding");

    const genomeCompanies = inRegion("genome-basin", companies, (c) => c.hq_city, REGIONS);
    expect(genomeCompanies.map((c) => c.id)).toEqual(["east-co", "near-co"]);

    const genomeCounts = regionCounts("genome-basin", companies, [], [], [], REGIONS);
    expect(genomeCounts.startups).toBe(2);

    const breakdown = regionPlacementBreakdown("genome-basin", companies, [], [], [], REGIONS);
    expect(breakdown.inBoundary.startups).toBe(1);
    expect(breakdown.surrounding.startups).toBe(1);

    const invs = openInvestors(
      [
        {
          id: "inv-east",
          name: "East Fund",
          website: "https://example.com/fund",
          hq_city: "Denver",
          investor_type: "vc",
          stages: ["seed"],
          sectors: ["Biotech"],
          description: "Test.",
          sources: ["https://example.com/fund"],
          lat: 39.7482,
          lon: -104.8397,
        },
      ],
      [],
      REGIONS,
    );
    expect(invs[0]?.region).toBe("genome-basin");

    const evs = openEvents(
      [
        {
          id: "ev-east",
          title: "East Mixer",
          start: "2026-12-15T18:00:00-07:00",
          end: "2026-12-15T20:00:00-07:00",
          allDay: false,
          location: "12635 E Montview Blvd, Aurora, CO 80045",
          url: "https://example.com/ev",
          inPerson: true,
          lat: 39.7482,
          lon: -104.8397,
        },
      ],
      REGIONS,
    );
    expect(evs[0]?.region).toBe("genome-basin");
    expect(evs[0]?.placement).toBe("inside");

    const reg = openRegions(REGIONS, [], { board: companies, investors: [], events: [] }).find((r) => r.id === "genome-basin");
    expect(reg?.counts?.inBoundary?.startups).toBe(1);
    expect(reg?.counts?.surrounding?.startups).toBe(1);
  });
});
