import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  assignRegion,
  assignRegionPlacement,
  distanceToFeatureKm,
  ELSEWHERE,
  haversineKm,
  REGION_GEO_FEATURES,
  REGIONS,
  STATEWIDE,
  SURROUNDING_RADIUS_KM,
  type GeoFeature,
} from "../../../src/lib/regions/match";

const GEO_PATH = fileURLToPath(new URL("../../../../data/geo/regions.geojson", import.meta.url));
const GEO = JSON.parse(readFileSync(path.resolve(GEO_PATH), "utf8")) as { features: GeoFeature[] };

describe("assignRegionPlacement", () => {
  it("1. honors explicit written region and computes inside vs surrounding when coords exist", () => {
    expect(assignRegion({ id: "x", region: "neuron-basin", city: "Boulder" }, REGIONS, GEO.features)).toBe("neuron-basin");
    expect(assignRegionPlacement({ id: "x", region: "statewide" }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ id: "x", region: "photon-mountain", lat: 40.015, lon: -105.2705 }, REGIONS, GEO.features)).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });
    const explicitOutside = assignRegionPlacement({ id: "x-out", region: "photon-mountain", lat: 40.1672, lon: -105.1019 }, REGIONS, GEO.features);
    expect(explicitOutside.region).toBe("photon-mountain");
    expect(explicitOutside.placement).toBe("surrounding");
    expect(explicitOutside.distanceKm).toBeGreaterThan(10);
    expect(() => assignRegion({ id: "bad-rec", region: "front-range" }, REGIONS, GEO.features)).toThrow(/bad-rec.*unknown region/);
  });

  it("2. splits Denver & Metro coordinates cleanly across Photon Mountain, Neuron Basin, and Graviton Upland inside boundaries", () => {
    // West/Downtown Denver (Union Station) -> photon-mountain inside
    expect(assignRegionPlacement({ id: "union-station", lat: 39.7527, lon: -105.0002 }, REGIONS, GEO.features)).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });
    // RiNo & Cherry Creek & CU Anschutz -> neuron-basin inside
    expect(assignRegionPlacement({ id: "rino", lat: 39.7704, lon: -104.9742 }, REGIONS, GEO.features)).toEqual({
      region: "neuron-basin",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "cherry-creek", lat: 39.7183, lon: -104.9592 }, REGIONS, GEO.features)).toEqual({
      region: "neuron-basin",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "anschutz", lat: 39.7482, lon: -104.8397 }, REGIONS, GEO.features)).toEqual({
      region: "neuron-basin",
      placement: "inside",
      distanceKm: 0,
    });
    // Denver Tech Center & Centennial Airport -> graviton-upland inside
    expect(assignRegionPlacement({ id: "dtc", lat: 39.6194, lon: -104.892 }, REGIONS, GEO.features)).toEqual({
      region: "graviton-upland",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "apa", lat: 39.5701, lon: -104.8493 }, REGIONS, GEO.features)).toEqual({
      region: "graviton-upland",
      placement: "inside",
      distanceKm: 0,
    });
    // Boulder & Durango
    expect(assignRegionPlacement({ id: "boulder", lat: 40.015, lon: -105.2705 }, REGIONS, GEO.features)).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "durango", lat: 37.2645, lon: -107.8741 }, REGIONS, GEO.features)).toEqual({
      region: "therma-mesa",
      placement: "inside",
      distanceKm: 0,
    });
  });

  it("3. assigns surrounding area points outside boundaries to the closest geography", () => {
    // Lakewood Belmar -> closest is neuron-basin
    const lakewood = assignRegionPlacement({ id: "lakewood", lat: 39.7097, lon: -105.0814 }, REGIONS, GEO.features);
    expect(lakewood.region).toBe("neuron-basin");
    expect(lakewood.placement).toBe("surrounding");
    expect(lakewood.distanceKm).toBeGreaterThan(0);

    // Thornton & Westminster & Longmont -> closest is photon-mountain
    const thornton = assignRegionPlacement({ id: "thornton", lat: 39.868, lon: -104.9719 }, REGIONS, GEO.features);
    expect(thornton.region).toBe("photon-mountain");
    expect(thornton.placement).toBe("surrounding");

    const westminster = assignRegionPlacement({ id: "westminster", lat: 39.8367, lon: -105.0372 }, REGIONS, GEO.features);
    expect(westminster.region).toBe("photon-mountain");
    expect(westminster.placement).toBe("surrounding");

    const longmont = assignRegionPlacement({ id: "longmont", lat: 40.1672, lon: -105.1019 }, REGIONS, GEO.features);
    expect(longmont.region).toBe("photon-mountain");
    expect(longmont.placement).toBe("surrounding");

    // Parker, Castle Rock, DIA -> closest is graviton-upland
    const parker = assignRegionPlacement({ id: "parker", lat: 39.5186, lon: -104.7614 }, REGIONS, GEO.features);
    expect(parker.region).toBe("graviton-upland");
    expect(parker.placement).toBe("surrounding");

    const castleRock = assignRegionPlacement({ id: "castle-rock", lat: 39.3722, lon: -104.8561 }, REGIONS, GEO.features);
    expect(castleRock.region).toBe("graviton-upland");
    expect(castleRock.placement).toBe("surrounding");

    const dia = assignRegionPlacement({ id: "dia", lat: 39.8561, lon: -104.6737 }, REGIONS, GEO.features);
    expect(dia.region).toBe("graviton-upland");
    expect(dia.placement).toBe("surrounding");

    // Pueblo -> closest is fluxon-ridge; Telluride -> closest is therma-mesa
    const pueblo = assignRegionPlacement({ id: "pueblo", lat: 38.2544, lon: -104.6091 }, REGIONS, GEO.features);
    expect(pueblo.region).toBe("fluxon-ridge");
    expect(pueblo.placement).toBe("surrounding");

    const telluride = assignRegionPlacement({ id: "telluride", lat: 37.9375, lon: -107.8123 }, REGIONS, GEO.features);
    expect(telluride.region).toBe("therma-mesa");
    expect(telluride.placement).toBe("surrounding");
  });

  it("4. classifies out-of-radius Colorado places as elsewhere and throws on overlapping polygons", () => {
    const gj = assignRegionPlacement({ id: "steamboat-springs", lat: 40.4850, lon: -106.8317 }, REGIONS, GEO.features);
    expect(gj.region).toBe(ELSEWHERE);
    expect(gj.placement).toBe(ELSEWHERE);

    const vail = assignRegionPlacement({ id: "vail", lat: 39.6403, lon: -106.3742 }, REGIONS, GEO.features);
    expect(vail.region).toBe(ELSEWHERE);
    expect(vail.placement).toBe(ELSEWHERE);

    const steamboat = assignRegionPlacement({ id: "steamboat", lat: 40.485, lon: -106.8317 }, REGIONS, GEO.features);
    expect(steamboat.region).toBe(ELSEWHERE);
    expect(steamboat.placement).toBe(ELSEWHERE);

    const overlapping: GeoFeature[] = [
      {
        properties: { id: "photon-mountain" },
        geometry: {
          type: "Polygon",
          coordinates: [[[-106, 39], [-104, 39], [-104, 41], [-106, 41], [-106, 39]]],
        },
      },
      {
        properties: { id: "neuron-basin" },
        geometry: {
          type: "Polygon",
          coordinates: [[[-106, 39], [-104, 39], [-104, 41], [-106, 41], [-106, 39]]],
        },
      },
    ];
    expect(() => assignRegion({ id: "overlap-rec", lat: 40, lon: -105 }, REGIONS, overlapping)).toThrow(
      /overlap-rec.*multiple regions.*photon-mountain.*neuron-basin/,
    );
  });

  it("5. falls back to city lists (cities inside, nearby surrounding), statewide/online, or elsewhere", () => {
    expect(assignRegionPlacement({ city: "Ignacio, CO" }, REGIONS, GEO.features)).toEqual({
      region: "therma-mesa",
      placement: "inside",
    });
    expect(assignRegionPlacement({ city: "Greeley" }, REGIONS, GEO.features)).toEqual({
      region: "plasma-prairie",
      placement: "inside",
    });
    expect(assignRegionPlacement({ city: "Parker" }, REGIONS, GEO.features)).toEqual({
      region: "graviton-upland",
      placement: "surrounding",
    });
    expect(assignRegionPlacement({ city: "statewide" }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ city: "online" }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ statewide: true }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ online: true }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ city: "Steamboat Springs" }, REGIONS, GEO.features)).toEqual({
      region: ELSEWHERE,
      placement: ELSEWHERE,
    });
  });

  it("6. breaks near-ties deterministically independent of feature order and honors surroundingMaxKm", () => {
    // Default REGION_GEO_FEATURES loads automatically when omitted.
    expect(REGION_GEO_FEATURES.length).toBe(7);
    expect(assignRegionPlacement({ id: "default-boulder", lat: 40.015, lon: -105.2705 })).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });

    // Scalar & per-region surroundingMaxKm overrides.
    expect(
      assignRegionPlacement({ id: "parker-strict", lat: 39.5186, lon: -104.7614 }, REGIONS, GEO.features, {
        surroundingMaxKm: 2,
      }).region,
    ).toBe(ELSEWHERE);
    expect(
      assignRegionPlacement({ id: "parker-region", lat: 39.5186, lon: -104.7614 }, REGIONS, GEO.features, {
        surroundingMaxKm: { "graviton-upland": 5 },
      }).region,
    ).toBe("graviton-upland");
    expect(SURROUNDING_RADIUS_KM["therma-mesa"]).toBe(95);

    // Order-independent tie-break within 1m tolerance picks canonical REGIONS order.
    const polyA: GeoFeature = {
      properties: { id: "neuron-basin" },
      geometry: { type: "Polygon", coordinates: [[[-104.9, 39.0], [-104.8, 39.0], [-104.8, 39.1], [-104.9, 39.1], [-104.9, 39.0]]] },
    };
    const polyB: GeoFeature = {
      properties: { id: "plasma-prairie" },
      geometry: { type: "Polygon", coordinates: [[[-105.1, 39.0], [-105.0, 39.0], [-105.0, 39.1], [-105.1, 39.1], [-105.1, 39.0]]] },
    };
    const polyC: GeoFeature = {
      properties: { id: "graviton-upland" },
      geometry: { type: "Polygon", coordinates: [[[-104.96, 39.20001], [-104.94, 39.20001], [-104.94, 39.25], [-104.96, 39.25], [-104.96, 39.20001]]] },
    };
    const perms = [
      [polyA, polyB, polyC],
      [polyC, polyB, polyA],
      [polyB, polyC, polyA],
    ];
    for (const p of perms) {
      const hit = assignRegionPlacement({ id: "tie-mid", lat: 39.05, lon: -104.95 }, REGIONS, p);
      expect(hit.region).toBe("plasma-prairie");
      expect(hit.placement).toBe("surrounding");
    }

    // MultiPolygon, interior hole distance, and haversineKm antipodal safety.
    expect(haversineKm(0, 0, 0, 180)).toBeGreaterThan(20_000);
    const multi: GeoFeature = {
      properties: { id: "photon-mountain" },
      geometry: {
        type: "MultiPolygon",
        coordinates: [
          [
            [[-105.2, 40.0], [-105.0, 40.0], [-105.0, 40.2], [-105.2, 40.2]],
            [[-105.12, 40.08], [-105.08, 40.08], [-105.08, 40.12], [-105.12, 40.12]],
          ],
        ],
      },
    };
    expect(distanceToFeatureKm(40.1, -105.1, multi)).toBeLessThan(3);
  });
});
