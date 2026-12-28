// Which region a city belongs to (decision 45). The one place that answers it:
// lib/regions/page.ts (the region pages' resource and honoree lists) and
// lib/guides/guides.ts (the city guides) call regionForCity(). Owner: L8. No
// Astro imports, so it unit-tests in plain Node (test/unit/l8/match.test.ts).
//
// The regions are read straight from data/regions/*.yaml at build time, the way
// lib/leaderboard/notes.ts reads its YAML, and validated with RegionSchema.
// City names follow the spelling in resource.city and company.hq_city.

import { REGION_IDS, RegionSchema, type Region, type RegionId } from "@cs/shared";
import {
  distanceToFeatureKm as webseidonDistanceToFeatureKm,
  haversineKm,
  pointInPolygonFeature,
  type PolygonFeature,
} from "@cs/webseidon/map";
import { parse } from "yaml";

export const ELSEWHERE = "elsewhere";
export const STATEWIDE = "statewide";
export type RegionOrElsewhere = RegionId | typeof ELSEWHERE;
export type AssignedRegion = RegionId | typeof STATEWIDE | typeof ELSEWHERE;
export type PlacementKind = "inside" | "surrounding" | "statewide" | "elsewhere";

export interface RegionPlacement {
  region: AssignedRegion;
  placement: PlacementKind;
  distanceKm?: number;
}

export interface GeoFeature {
  properties: { id: RegionId };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

export interface AssignRegionInput {
  id?: string;
  region?: string | null;
  city?: string | null;
  lat?: number | null;
  lon?: number | null;
  statewide?: boolean;
  online?: boolean;
}

export interface AssignRegionOptions {
  surroundingMaxKm?: number | Partial<Record<RegionId, number>>;
}

/**
 * Default surrounding-area radius (km) from each canonical region polygon
 * boundary based on townPoints extents in data/geo/regions.geojson:
 * front-range/metro loops 40 km, Fluxon Ridge 55 km (Pueblo 50.4 km),
 * Therma Mesa 95 km (Ridgway 93.9 km, Telluride 69.4 km).
 */
export const SURROUNDING_RADIUS_KM: Readonly<Record<RegionId, number>> = {
  "photon-mountain": 40,
  "neuron-basin": 40,
  "graviton-upland": 40,
  "plasma-prairie": 40,
  "fluxon-ridge": 55,
  "therma-mesa": 95,
  "zeolite-plateau": 95,
};

// resource.city also holds these two values. They are not places, so they never
// reach the fallback below: a statewide program belongs to no single region.
export const NOT_CITIES: ReadonlySet<string> = new Set(["statewide", "online"]);

/** The comparison key for a city: case, spacing and a trailing ", CO" ignored. */
export function cityKey(city: string): string {
  return city
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/,\s*(?:co|colorado)$/i, "")
    .toLowerCase();
}

/**
 * Validates region YAML documents and returns them in display order. Throws
 * when a region is missing or repeated, or when one city is listed by two
 * regions, so an ambiguous map fails the build instead of picking a winner.
 */
export function parseRegions(documents: readonly unknown[]): Region[] {
  const regions = documents.map((doc) => RegionSchema.parse(doc));
  const ids = regions.map((r) => r.id).sort();
  if (ids.join() !== [...REGION_IDS].sort().join()) {
    throw new Error(`data/regions/ needs exactly one file per region (${REGION_IDS.join(", ")}); found ${ids.join(", ")}`);
  }
  const owner = new Map<string, RegionId>();
  for (const r of regions) {
    for (const city of [...r.cities, ...r.nearby]) {
      const key = cityKey(city);
      const other = owner.get(key);
      if (other) throw new Error(`"${city}" is listed by both ${other} and ${r.id} in data/regions/`);
      owner.set(key, r.id);
    }
  }
  return regions.sort((a, b) => a.order - b.order);
}

const files = import.meta.glob<string>("../../../../data/regions/*.yaml", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The three regions from data/regions/, in `order`. */
export const REGIONS: readonly Region[] = parseRegions(Object.values(files).map((text) => parse(text)));

const indexes = new WeakMap<readonly Region[], Map<string, RegionId>>();
function indexOf(regions: readonly Region[]): Map<string, RegionId> {
  let index = indexes.get(regions);
  if (!index) {
    index = new Map();
    for (const r of regions) for (const city of [...r.cities, ...r.nearby]) index.set(cityKey(city), r.id);
    indexes.set(regions, index);
  }
  return index;
}

/**
 * The region a city belongs to, from each region's `cities` and `nearby`
 * lists, or "elsewhere". Unlisted cities go to fallbackRegion().
 */
export function regionForCity(city: string, regions: readonly Region[] = REGIONS): RegionOrElsewhere {
  const key = cityKey(city);
  if (key === "" || NOT_CITIES.has(key)) return ELSEWHERE;
  return indexOf(regions).get(key) ?? fallbackRegion(city, regions);
}

/**
 * Where a Colorado city that no region lists goes. Today that is every city
 * outside the three lists: Durango, Grand Junction, Pueblo, Frederick and so on.
 *
 * Input: the city as written in the data, and the regions. Output: a region id,
 * or "elsewhere" for "Elsewhere in Colorado".
 *
 * The choices this function makes:
 *   - Keep it literal. Only listed cities belong to a region, and adding a city
 *     to a YAML list is the way in (the default).
 *   - Nearest region. Look the city up in COLORADO_PLACES
 *     (lib/leaderboard/places.ts) and pick the region whose core city is
 *     closest, within a distance you choose. Frederick would join Photon
 *     Mountain; Durango would stay elsewhere.
 *   - Out of state. A city written with its state ("Seattle, WA") is not in
 *     Colorado at all; it should stay "elsewhere" under any rule.
 *
 * test/unit/l8/match.test.ts pins the default for unlisted cities. Update those
 * cases when you change the rule.
 */
function fallbackRegion(city: string, regions: readonly Region[]): RegionOrElsewhere {
  // Paul's rule, on the Project 2 card "fallbackRegion: Paul's rule for cities
  // no region lists": replace this default in 5 to 10 lines. The default sends
  // every unlisted city to "elsewhere".
  void city;
  void regions;
  return ELSEWHERE;
}

function pointInFeature(lon: number, lat: number, feature: GeoFeature): boolean {
  return pointInPolygonFeature(lon, lat, feature as unknown as PolygonFeature);
}

const geoFiles = import.meta.glob<string>("../../../../data/geo/regions.geojson", {
  query: "?raw",
  import: "default",
  eager: true,
});

const rawGeo = Object.values(geoFiles)[0];
if (!rawGeo) throw new Error("data/geo/regions.geojson is missing; run node scripts/geo/build.mjs");
/** Canonical region boundary polygons from data/geo/regions.geojson. */
export const REGION_GEO_FEATURES: readonly GeoFeature[] = (JSON.parse(rawGeo) as { features: GeoFeature[] }).features ?? [];

/** Great-circle distance in kilometers between two WGS84 points. */
export { haversineKm };

/** Minimum distance in kilometers from (lat, lon) to a polygon feature's boundary edges. */
export function distanceToFeatureKm(lat: number, lon: number, feature: GeoFeature): number {
  return webseidonDistanceToFeatureKm(lat, lon, feature as unknown as PolygonFeature);
}

const VALID_REGION_SET: ReadonlySet<string> = new Set([...REGION_IDS, STATEWIDE, ELSEWHERE]);

function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

function surroundingLimit(id: RegionId, options?: AssignRegionOptions): number {
  if (typeof options?.surroundingMaxKm === "number") return options.surroundingMaxKm;
  if (options?.surroundingMaxKm && typeof options.surroundingMaxKm[id] === "number") {
    return options.surroundingMaxKm[id]!;
  }
  return SURROUNDING_RADIUS_KM[id];
}

function explicitRegionFallback(
  regionId: RegionId,
  input: AssignRegionInput,
  regions: readonly Region[],
): RegionPlacement {
  if (input.city) {
    const key = cityKey(input.city);
    const reg = regions.find((r) => r.id === regionId);
    if (reg && reg.nearby.some((c) => cityKey(c) === key)) {
      return { region: regionId, placement: "surrounding" };
    }
  }
  return { region: regionId, placement: "inside" };
}

/**
 * Centralized single-home region + placement assignment:
 *   1. Explicit `region` written on the record (validated).
 *   2. Coordinates inside a canonical region polygon (throws if overlapping).
 *   3. Coordinates outside all polygons but within `surroundingMaxKm`: closest boundary (`surrounding`).
 *   4. City fallback (`cities` -> `inside`, `nearby` -> `surrounding`, `statewide`/`online` -> `statewide`).
 *   5. Explicit `statewide` / `online` boolean flags -> `statewide`.
 *   6. Fallback -> `elsewhere`.
 */
export function assignRegionPlacement(
  input: AssignRegionInput,
  regions: readonly Region[] = REGIONS,
  features: readonly GeoFeature[] = REGION_GEO_FEATURES,
  options?: AssignRegionOptions,
): RegionPlacement {
  const label = input.id ?? input.city ?? "record";
  const hasCoords =
    typeof input.lat === "number" &&
    Number.isFinite(input.lat) &&
    typeof input.lon === "number" &&
    Number.isFinite(input.lon);

  if (input.region !== undefined && input.region !== null && String(input.region).trim() !== "") {
    const explicit = String(input.region).trim().toLowerCase();
    if (!VALID_REGION_SET.has(explicit)) {
      throw new Error(`${label}: unknown region "${input.region}"`);
    }
    if (explicit === STATEWIDE) return { region: STATEWIDE, placement: STATEWIDE };
    if (explicit === ELSEWHERE) return { region: ELSEWHERE, placement: ELSEWHERE };
    const regionId = explicit as RegionId;
    if (hasCoords) {
      const feature = features.find((f) => f.properties.id === regionId);
      if (feature) {
        if (pointInFeature(input.lon!, input.lat!, feature)) {
          return { region: regionId, placement: "inside", distanceKm: 0 };
        }
        const km = distanceToFeatureKm(input.lat!, input.lon!, feature);
        if (Number.isFinite(km) && km <= surroundingLimit(regionId, options)) {
          return { region: regionId, placement: "surrounding", distanceKm: roundKm(km) };
        }
        // Outside tagged polygon beyond its cutoff: fall through to coordinate search across all regions.
      } else {
        return explicitRegionFallback(regionId, input, regions);
      }
    } else {
      return explicitRegionFallback(regionId, input, regions);
    }
  }

  if (hasCoords && features.length > 0) {
    const lat = input.lat!;
    const lon = input.lon!;
    const hits: RegionId[] = [];
    for (const f of features) {
      if (pointInFeature(lon, lat, f)) hits.push(f.properties.id);
    }
    if (hits.length > 1) {
      throw new Error(`${label}: coordinates (${lat}, ${lon}) match multiple regions: ${hits.join(", ")}`);
    }
    if (hits.length === 1) {
      return { region: hits[0]!, placement: "inside", distanceKm: 0 };
    }

    const orderOf = new Map(regions.map((r, idx) => [r.id, idx]));
    const distances = features
      .map((f) => ({ id: f.properties.id, km: distanceToFeatureKm(lat, lon, f) }))
      .filter((entry) => Number.isFinite(entry.km));

    if (distances.length > 0) {
      const eligible = distances.filter((entry) => entry.km <= surroundingLimit(entry.id, options));
      if (eligible.length > 0) {
        let minKm = Number.POSITIVE_INFINITY;
        for (const entry of eligible) {
          if (entry.km < minKm) minKm = entry.km;
        }
        const tied = eligible.filter((entry) => entry.km <= minKm + 0.001);
        tied.sort((a, b) => {
          const oa = orderOf.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const ob = orderOf.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return oa !== ob ? oa - ob : a.id.localeCompare(b.id);
        });
        const winner = tied[0]!;
        return { region: winner.id, placement: "surrounding", distanceKm: roundKm(winner.km) };
      }
      let minAll = Number.POSITIVE_INFINITY;
      for (const entry of distances) {
        if (entry.km < minAll) minAll = entry.km;
      }
      return { region: ELSEWHERE, placement: ELSEWHERE, distanceKm: roundKm(minAll) };
    }
  }

  if (input.city) {
    const key = cityKey(input.city);
    if (NOT_CITIES.has(key)) return { region: STATEWIDE, placement: STATEWIDE };
    for (const r of regions) {
      if (r.cities.some((c) => cityKey(c) === key)) {
        return { region: r.id, placement: "inside" };
      }
    }
    for (const r of regions) {
      if (r.nearby.some((c) => cityKey(c) === key)) {
        return { region: r.id, placement: "surrounding" };
      }
    }
  }

  if (input.statewide || input.online) return { region: STATEWIDE, placement: STATEWIDE };
  return { region: ELSEWHERE, placement: ELSEWHERE };
}

/** Convenience wrapper returning only the AssignedRegion id from assignRegionPlacement(). */
export function assignRegion(
  input: AssignRegionInput,
  regions: readonly Region[] = REGIONS,
  features: readonly GeoFeature[] = REGION_GEO_FEATURES,
  options?: AssignRegionOptions,
): AssignedRegion {
  return assignRegionPlacement(input, regions, features, options).region;
}
