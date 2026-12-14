import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  assignRegion,
  assignRegionPlacement,
  ELSEWHERE,
  REGIONS,
  STATEWIDE,
  type GeoFeature,
} from "../../../src/lib/regions/match";

const GEO_PATH = fileURLToPath(new URL("../../../../data/geo/regions.geojson", import.meta.url));
const GEO = JSON.parse(readFileSync(path.resolve(GEO_PATH), "utf8")) as { features: GeoFeature[] };

describe("assignRegionPlacement", () => {
  it("1. honors explicit written region and computes inside vs surrounding when coords exist", () => {
    expect(assignRegion({ id: "x", region: "genome-basin", city: "Boulder" }, REGIONS, GEO.features)).toBe("genome-basin");
    expect(assignRegionPlacement({ id: "x", region: "statewide" }, REGIONS, GEO.features)).toEqual({
      region: STATEWIDE,
      placement: STATEWIDE,
    });
    expect(assignRegionPlacement({ id: "x", region: "photon-mountain", lat: 40.015, lon: -105.2705 }, REGIONS, GEO.features)).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });
    expect(() => assignRegion({ id: "bad-rec", region: "front-range" }, REGIONS, GEO.features)).toThrow(/bad-rec.*unknown region/);
  });

  it("2. splits Denver & Metro coordinates cleanly across Photon Mountain, Genome Basin, and Aero Plateau inside boundaries", () => {
    // West/Downtown Denver (Union Station) -> photon-mountain inside
    expect(assignRegionPlacement({ id: "union-station", lat: 39.7527, lon: -105.0002 }, REGIONS, GEO.features)).toEqual({
      region: "photon-mountain",
      placement: "inside",
      distanceKm: 0,
    });
    // RiNo & Cherry Creek & CU Anschutz -> genome-basin inside
    expect(assignRegionPlacement({ id: "rino", lat: 39.7704, lon: -104.9742 }, REGIONS, GEO.features)).toEqual({
      region: "genome-basin",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "cherry-creek", lat: 39.7183, lon: -104.9592 }, REGIONS, GEO.features)).toEqual({
      region: "genome-basin",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "anschutz", lat: 39.7482, lon: -104.8397 }, REGIONS, GEO.features)).toEqual({
      region: "genome-basin",
      placement: "inside",
      distanceKm: 0,
    });
    // Denver Tech Center & Centennial Airport -> aero-plateau inside
    expect(assignRegionPlacement({ id: "dtc", lat: 39.6194, lon: -104.892 }, REGIONS, GEO.features)).toEqual({
      region: "aero-plateau",
      placement: "inside",
      distanceKm: 0,
    });
    expect(assignRegionPlacement({ id: "apa", lat: 39.5701, lon: -104.8493 }, REGIONS, GEO.features)).toEqual({
      region: "aero-plateau",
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
    // Lakewood Belmar -> closest is genome-basin
    const lakewood = assignRegionPlacement({ id: "lakewood", lat: 39.7097, lon: -105.0814 }, REGIONS, GEO.features);
    expect(lakewood.region).toBe("genome-basin");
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

    // Parker, Castle Rock, DIA -> closest is aero-plateau
    const parker = assignRegionPlacement({ id: "parker", lat: 39.5186, lon: -104.7614 }, REGIONS, GEO.features);
    expect(parker.region).toBe("aero-plateau");
    expect(parker.placement).toBe("surrounding");

    const castleRock = assignRegionPlacement({ id: "castle-rock", lat: 39.3722, lon: -104.8561 }, REGIONS, GEO.features);
    expect(castleRock.region).toBe("aero-plateau");
    expect(castleRock.placement).toBe("surrounding");

    const dia = assignRegionPlacement({ id: "dia", lat: 39.8561, lon: -104.6737 }, REGIONS, GEO.features);
    expect(dia.region).toBe("aero-plateau");
    expect(dia.placement).toBe("surrounding");

    // Pueblo -> closest is space-peak; Telluride -> closest is therma-mesa
    const pueblo = assignRegionPlacement({ id: "pueblo", lat: 38.2544, lon: -104.6091 }, REGIONS, GEO.features);
    expect(pueblo.region).toBe("space-peak");
    expect(pueblo.placement).toBe("surrounding");

    const telluride = assignRegionPlacement({ id: "telluride", lat: 37.9375, lon: -107.8123 }, REGIONS, GEO.features);
    expect(telluride.region).toBe("therma-mesa");
    expect(telluride.placement).toBe("surrounding");
  });

  it("4. classifies out-of-radius Colorado places as elsewhere and throws on overlapping polygons", () => {
    const gj = assignRegionPlacement({ id: "grand-junction", lat: 39.0639, lon: -108.5506 }, REGIONS, GEO.features);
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
        properties: { id: "genome-basin" },
        geometry: {
          type: "Polygon",
          coordinates: [[[-106, 39], [-104, 39], [-104, 41], [-106, 41], [-106, 39]]],
        },
      },
    ];
    expect(() => assignRegion({ id: "overlap-rec", lat: 40, lon: -105 }, REGIONS, overlapping)).toThrow(
      /overlap-rec.*multiple regions.*photon-mountain.*genome-basin/,
    );
  });

  it("5. falls back to city lists (cities inside, nearby surrounding), statewide/online, or elsewhere", () => {
    expect(assignRegionPlacement({ city: "Ignacio, CO" }, REGIONS, GEO.features)).toEqual({
      region: "therma-mesa",
      placement: "inside",
    });
    expect(assignRegionPlacement({ city: "Greeley" }, REGIONS, GEO.features)).toEqual({
      region: "fusion-canyon",
      placement: "inside",
    });
    expect(assignRegionPlacement({ city: "Parker" }, REGIONS, GEO.features)).toEqual({
      region: "aero-plateau",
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
    expect(assignRegionPlacement({ city: "Grand Junction" }, REGIONS, GEO.features)).toEqual({
      region: ELSEWHERE,
      placement: ELSEWHERE,
    });
  });
});
