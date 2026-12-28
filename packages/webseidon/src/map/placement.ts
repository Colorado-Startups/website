// Pure GeoJSON boundary containment and closest-boundary surrounding-area classification.
// Zero external dependencies so static builds, Workers, and Node unit tests share identical logic.

export type PlacementKind = "inside" | "surrounding" | "statewide" | "elsewhere";

export interface PolygonFeature {
  id?: string;
  properties: { id: string; name?: string };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

export interface AddressPlacementInput {
  id?: string;
  region?: string | null;
  city?: string | null;
  lat?: number | null;
  lon?: number | null;
  statewide?: boolean;
  online?: boolean;
}

export interface AddressPlacementResult {
  region: string;
  placement: PlacementKind;
  distanceKm?: number;
}

export interface ClassifyOptions {
  surroundingMaxKm?: number | Readonly<Record<string, number>>;
  regionOrder?: readonly string[];
  cityLookup?: ReadonlyMap<string, { region: string; placement: "inside" | "surrounding" }>;
}

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;
const NOT_PLACES = new Set(["statewide", "online"]);

function roundKm(km: number): number {
  return Math.round(km * 10) / 10;
}

export function normalizePlaceKey(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/,\s*(?:co|colorado)$/i, "")
    .toLowerCase();
}

export function pointInRing(lon: number, lat: number, ring: readonly number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i]!;
    const [xj = 0, yj = 0] = ring[j]!;
    const intersects = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function pointInPolygonCoords(lon: number, lat: number, rings: readonly number[][][]): boolean {
  if (!rings.length || !pointInRing(lon, lat, rings[0]!)) return false;
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i]!)) return false;
  }
  return true;
}

export function pointInPolygonFeature(lon: number, lat: number, feature: PolygonFeature): boolean {
  if (feature.geometry.type === "Polygon") {
    return pointInPolygonCoords(lon, lat, feature.geometry.coordinates as number[][][]);
  }
  return (feature.geometry.coordinates as number[][][][]).some((poly) => pointInPolygonCoords(lon, lat, poly));
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function distancePointToSegmentKm(
  lat: number,
  lon: number,
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const cosLat = Math.max(0.01, Math.cos(lat * DEG_TO_RAD));
  const px = lon * cosLat;
  const py = lat;
  const ax = lon1 * cosLat;
  const ay = lat1;
  const bx = lon2 * cosLat;
  const by = lat2;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return haversineKm(lat, lon, ay + t * dy, (ax + t * dx) / cosLat);
}

export function distanceToFeatureKm(lat: number, lon: number, feature: PolygonFeature): number {
  const polygons =
    feature.geometry.type === "Polygon"
      ? [feature.geometry.coordinates as number[][][]]
      : (feature.geometry.coordinates as number[][][][]);
  let best = Number.POSITIVE_INFINITY;
  for (const poly of polygons) {
    for (const ring of poly) {
      if (!ring || ring.length < 2) continue;
      const len = ring.length;
      for (let i = 0; i < len; i++) {
        const [lon1 = 0, lat1 = 0] = ring[i]!;
        const [lon2 = 0, lat2 = 0] = ring[(i + 1) % len]!;
        if (i === len - 1 && lon1 === lon2 && lat1 === lat2) continue;
        const d = distancePointToSegmentKm(lat, lon, lat1, lon1, lat2, lon2);
        if (d < best) best = d;
      }
    }
  }
  return best;
}

const DEFAULT_SURROUNDING_RADIUS_KM: Readonly<Record<string, number>> = {
  "photon-mountain": 40,
  "neuron-basin": 40,
  "graviton-upland": 40,
  "plasma-prairie": 40,
  "fluxon-ridge": 55,
  "therma-mesa": 95,
  "zeolite-plateau": 95,
};

function maxKmFor(regionId: string, options?: ClassifyOptions): number {
  if (typeof options?.surroundingMaxKm === "number") return options.surroundingMaxKm;
  if (options?.surroundingMaxKm && typeof options.surroundingMaxKm[regionId] === "number") {
    return options.surroundingMaxKm[regionId];
  }
  return DEFAULT_SURROUNDING_RADIUS_KM[regionId] ?? 50;
}

export function classifyAddressPlacement(
  input: AddressPlacementInput,
  features: readonly PolygonFeature[],
  options?: ClassifyOptions,
): AddressPlacementResult {
  const hasCoords =
    typeof input.lat === "number" &&
    Number.isFinite(input.lat) &&
    typeof input.lon === "number" &&
    Number.isFinite(input.lon);

  const explicitRaw = input.region !== undefined && input.region !== null ? String(input.region).trim().toLowerCase() : "";
  if (explicitRaw) {
    if (explicitRaw === "statewide") return { region: "statewide", placement: "statewide" };
    if (explicitRaw === "elsewhere") return { region: "elsewhere", placement: "elsewhere" };
    if (hasCoords) {
      const feature = features.find((f) => (f.properties.id || f.id) === explicitRaw);
      if (feature) {
        if (pointInPolygonFeature(input.lon!, input.lat!, feature)) {
          return { region: explicitRaw, placement: "inside", distanceKm: 0 };
        }
        const km = distanceToFeatureKm(input.lat!, input.lon!, feature);
        if (Number.isFinite(km) && km <= maxKmFor(explicitRaw, options)) {
          return { region: explicitRaw, placement: "surrounding", distanceKm: roundKm(km) };
        }
        // Outside tagged polygon beyond its cutoff: fall through to coordinate search across all regions.
      } else {
        const hit = input.city ? options?.cityLookup?.get(normalizePlaceKey(input.city)) : undefined;
        return { region: explicitRaw, placement: hit && hit.region === explicitRaw ? hit.placement : "inside" };
      }
    } else {
      const hit = input.city ? options?.cityLookup?.get(normalizePlaceKey(input.city)) : undefined;
      return { region: explicitRaw, placement: hit && hit.region === explicitRaw ? hit.placement : "inside" };
    }
  }

  if (hasCoords && features.length > 0) {
    const lat = input.lat!;
    const lon = input.lon!;
    const hits: string[] = [];
    for (const f of features) {
      const fid = f.properties.id || f.id || "";
      if (fid && pointInPolygonFeature(lon, lat, f)) {
        hits.push(fid);
      }
    }
    if (hits.length > 1) {
      const label = input.id ?? input.city ?? "record";
      throw new Error(`${label}: coordinates (${lat}, ${lon}) match multiple regions: ${hits.join(", ")}`);
    }
    if (hits.length === 1) {
      return { region: hits[0]!, placement: "inside", distanceKm: 0 };
    }

    const orderOf = new Map((options?.regionOrder ?? []).map((id, i) => [id, i]));
    const distances = features
      .map((f) => ({ id: f.properties.id || f.id || "", km: distanceToFeatureKm(lat, lon, f) }))
      .filter((entry) => entry.id && Number.isFinite(entry.km));

    if (distances.length > 0) {
      const eligible = distances.filter((d) => d.km <= maxKmFor(d.id, options));
      if (eligible.length > 0) {
        let minKm = Number.POSITIVE_INFINITY;
        for (const d of eligible) {
          if (d.km < minKm) minKm = d.km;
        }
        const tied = eligible.filter((d) => d.km <= minKm + 0.001);
        tied.sort((a, b) => {
          const oa = orderOf.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const ob = orderOf.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return oa !== ob ? oa - ob : a.id.localeCompare(b.id);
        });
        const winner = tied[0]!;
        return { region: winner.id, placement: "surrounding", distanceKm: roundKm(winner.km) };
      }
      let minAll = Number.POSITIVE_INFINITY;
      for (const d of distances) {
        if (d.km < minAll) minAll = d.km;
      }
      return { region: "elsewhere", placement: "elsewhere", distanceKm: roundKm(minAll) };
    }
  }

  if (input.city) {
    const key = normalizePlaceKey(input.city);
    if (NOT_PLACES.has(key)) return { region: "statewide", placement: "statewide" };
    const hit = options?.cityLookup?.get(key);
    if (hit) return { region: hit.region, placement: hit.placement };
  }

  if (input.statewide || input.online) return { region: "statewide", placement: "statewide" };
  return { region: "elsewhere", placement: "elsewhere" };
}
