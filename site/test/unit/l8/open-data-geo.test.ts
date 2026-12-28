import { describe, expect, it } from "vitest";

import { openCompanies, openEconDev, openEvents, openInvestors, openRegions, placementForRecord } from "../../../src/lib/data/open-data";
import { buildMapPayload } from "@cs/webseidon/map";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { regionCounts, regionPlacementBreakdown } from "../../../src/lib/regions/activity";
import { assignRegionPlacement, REGIONS, SURROUNDING_RADIUS_KM, type GeoFeature } from "../../../src/lib/regions/match";
import { inRegion } from "../../../src/lib/regions/page";

describe("coordinate-based region placement and breakdowns", () => {
  it("splits Denver coordinates into Photon Mountain vs Neuron Basin and tracks surrounding distances", () => {
    const downtown = placementForRecord({ id: "dt", city: "Denver", lat: 39.7527, lon: -105.0002 }, REGIONS);
    expect(downtown.region).toBe("photon-mountain");
    expect(downtown.placement).toBe("inside");
    expect(downtown.distance_km).toBe(0);

    const eastDenver = placementForRecord({ id: "east", city: "Denver", lat: 39.7482, lon: -104.8397 }, REGIONS);
    expect(eastDenver.region).toBe("neuron-basin");
    expect(eastDenver.placement).toBe("inside");

    const lakewood = placementForRecord({ id: "lkw", city: "Lakewood", lat: 39.7097, lon: -105.0814 }, REGIONS);
    expect(lakewood.region).toBe("neuron-basin");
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
    expect(shaped.find((c) => c.id === "east-co")?.region).toBe("neuron-basin");
    expect(shaped.find((c) => c.id === "near-co")?.placement).toBe("surrounding");

    const genomeCompanies = inRegion("neuron-basin", companies, (c) => c.hq_city, REGIONS);
    expect(genomeCompanies.map((c) => c.id)).toEqual(["east-co", "near-co"]);

    const genomeCounts = regionCounts("neuron-basin", companies, [], [], [], REGIONS);
    expect(genomeCounts.startups).toBe(2);

    const breakdown = regionPlacementBreakdown("neuron-basin", companies, [], [], [], REGIONS);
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
    expect(invs[0]?.region).toBe("neuron-basin");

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
    expect(evs[0]?.region).toBe("neuron-basin");
    expect(evs[0]?.placement).toBe("inside");

    const reg = openRegions(REGIONS, [], { board: companies, investors: [], events: [] }).find((r) => r.id === "neuron-basin");
    expect(reg?.counts?.inBoundary?.startups).toBe(1);
    expect(reg?.counts?.surrounding?.startups).toBe(1);
  });

  it("assigns placement for coordinate-less cities/events, guards online events, and matches Pueblo radius", () => {
    const preTaggedNearby = placementForRecord({ id: "longmont-co", region: "photon-mountain", city: "Longmont" }, REGIONS);
    expect(preTaggedNearby.region).toBe("photon-mountain");
    expect(preTaggedNearby.placement).toBe("surrounding");

    const untaggedNearby = placementForRecord({ id: "parker-co", city: "Parker" }, REGIONS);
    expect(untaggedNearby.region).toBe("graviton-upland");
    expect(untaggedNearby.placement).toBe("surrounding");

    const boulderEvent = {
      id: "ev-boulder",
      title: "Boulder Meetup",
      start: "2026-12-16T18:00:00-07:00",
      end: "2026-12-16T20:00:00-07:00",
      allDay: false,
      location: "1515 Walnut St #200, Boulder, CO 80302, USA",
      url: "https://example.com/boulder-ev",
      inPerson: true,
    };
    const onlineZoom = {
      id: "ev-zoom",
      title: "Online Denver Call",
      start: "2026-12-16T12:00:00-07:00",
      end: "2026-12-16T13:00:00-07:00",
      allDay: false,
      location: "Zoom, Denver, CO",
      url: "https://example.com/zoom",
      inPerson: false,
    };
    const shapedEvents = openEvents([boulderEvent, onlineZoom], REGIONS);
    expect(shapedEvents[0]?.region).toBe("photon-mountain");
    expect(shapedEvents[0]?.placement).toBe("inside");
    expect(shapedEvents[1]?.region).toBe("elsewhere");
    expect(shapedEvents[1]?.placement).toBe("statewide");

    const breakdown = regionPlacementBreakdown("photon-mountain", [], [], [], [boulderEvent, onlineZoom], REGIONS);
    expect(breakdown.inBoundary.events).toBe(1);
    expect(breakdown.surrounding.events).toBe(0);
    expect(regionCounts("photon-mountain", [], [], [], [boulderEvent, onlineZoom], REGIONS).events).toBe(1);

    const geoPath = fileURLToPath(new URL("../../../../data/geo/regions.geojson", import.meta.url));
    const geo = JSON.parse(readFileSync(path.resolve(geoPath), "utf8")) as { features: GeoFeature[] };
    const puebloAssigned = assignRegionPlacement({ id: "pueblo", lat: 38.2544, lon: -104.6091 }, REGIONS, geo.features);
    expect(puebloAssigned.region).toBe("fluxon-ridge");
    expect(puebloAssigned.placement).toBe("surrounding");

    const mapPayload = buildMapPayload(
      "Colorado Startups",
      null,
      geo.features as never,
      { startups: [{ id: "pueblo", name: "Pueblo Co", hq_city: "Pueblo", lat: 38.2544, lon: -104.6091 }] },
      { surroundingMaxKm: SURROUNDING_RADIUS_KM },
    );
    expect(mapPayload.pins[0]?.regionId).toBe("fluxon-ridge");
    expect(mapPayload.pins[0]?.placement).toBe("surrounding");
  });

  it("preserves placement: statewide for Statewide economic development records in openEconDev", () => {
    const shaped = openEconDev(
      [
        {
          id: "state-program",
          name: "State Program",
          website: "https://example.org/state",
          hq_city: "Statewide",
          region: "elsewhere",
          org_type: "state-agency-program",
          focus_areas: ["statewide-programs"],
          description: "Statewide test org.",
          sources: ["https://example.org/state"],
        },
        {
          id: "rural-org",
          name: "Rural Org",
          website: "https://example.org/rural",
          hq_city: "Lamar",
          region: "elsewhere",
          org_type: "regional-edd",
          focus_areas: ["rural"],
          description: "Non-statewide elsewhere test org.",
          sources: ["https://example.org/rural"],
        },
      ],
      [],
      REGIONS,
    );
    expect(shaped.find((e) => e.id === "state-program")).toMatchObject({ region: "elsewhere", placement: "statewide" });
    expect(shaped.find((e) => e.id === "rural-org")).toMatchObject({ region: "elsewhere", placement: "elsewhere" });
  });
});
