// Pure GeoJSON + dataset aggregation + address placement helpers for Webseidon websites.
import {
  boundsFromCoords,
  CATEGORY_ACCENT,
  type CityDatasetCounts,
  type CityEntry,
  type Map3DPayload,
  type MapPinRecord,
  type PlacementCounts,
  type RegionRing,
} from "./geo.ts";
import {
  classifyAddressPlacement,
  normalizePlaceKey,
  type ClassifyOptions,
  type PlacementKind,
  type PolygonFeature,
} from "./placement.ts";

export interface GeoZoneFeature {
  id: string;
  properties: {
    id: string;
    name: string;
    cityPoints?: { name: string; lon: number; lat: number }[];
    townPoints?: { name: string; lon: number; lat: number }[];
    cities?: string[];
    nearby?: string[];
    towns?: string[];
    area_sq_mi?: number;
    roads?: string[];
  };
  geometry: {
    type: "Polygon" | "MultiPolygon";
    coordinates: number[][][] | number[][][][];
  };
}

export interface RawMapRecord {
  id: string;
  name?: string;
  title?: string;
  hq_city?: string;
  city?: string;
  location?: string | null;
  address?: string | null;
  region?: string | null;
  website?: string | null;
  url?: string | null;
  lat?: number | null;
  lon?: number | null;
  statewide?: boolean;
  online?: boolean;
}

export interface RawDatasets {
  startups?: readonly RawMapRecord[];
  investors?: readonly RawMapRecord[];
  sponsors?: readonly RawMapRecord[];
  mentors?: readonly RawMapRecord[];
  resources?: readonly RawMapRecord[];
  events?: readonly RawMapRecord[];
}

export const REGION_ACCENT: Record<string, string> = {
  "photon-mountain": "#0568A4",
  "plasma-prairie": "#067272",
  "fluxon-ridge": "#384C8F",
  "neuron-basin": "#9A4901",
  "graviton-upland": "#7A3B8E",
  "therma-mesa": "#269836",
  "zeolite-plateau": "#0689D7",
};

function emptyCounts(): CityDatasetCounts {
  return { startups: 0, investors: 0, sponsors: 0, mentors: 0, resources: 0, events: 0 };
}

const SKIP_GEO_LABELS = new Set([
  "co",
  "colorado",
  "us",
  "usa",
  "u.s.",
  "u.s.a.",
  "united states",
  "united states of america",
]);

function stripZipCode(raw: string): string {
  return raw.trimEnd().replace(/(?:^|\s)\d{5}(?:-\d{4})?$/, "").trim();
}

function isSkippedGeoPart(part: string): boolean {
  const low = part.toLowerCase();
  return !low || SKIP_GEO_LABELS.has(low) || SKIP_GEO_LABELS.has(stripZipCode(low));
}

function extractCityText(raw: string | null | undefined): string {
  const text = (raw ?? "").trim();
  if (!text) return "";
  const parts = text.split(",").map((p) => stripZipCode(p));
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i] ?? "";
    if (isSkippedGeoPart(part)) continue;
    return part;
  }
  return text.includes(",") ? "" : text;
}

export function buildMapPayload(
  siteName: string,
  regionId: string | null,
  zones: readonly GeoZoneFeature[],
  datasets: RawDatasets,
  classifyOptions?: ClassifyOptions,
): Map3DPayload {
  const selected = regionId ? zones.filter((z) => (z.properties.id || z.id) === regionId) : [...zones];
  const regionNameById = new Map(zones.map((z) => [z.properties.id || z.id, z.properties.name]));

  const regions: RegionRing[] = selected.map((z) => {
    const id = z.properties.id || z.id;
    const polygons: [number, number][][][] =
      z.geometry.type === "Polygon"
        ? [z.geometry.coordinates as [number, number][][]]
        : (z.geometry.coordinates as [number, number][][][]);
    const coords = polygons.flat();
    return {
      id,
      name: z.properties.name,
      color: REGION_ACCENT[id] ?? "#0568A4",
      coordinates: coords,
      polygons,
    };
  });

  const cityMap = new Map<string, CityEntry>();
  const knownPlacePoints = new Map<string, { lon: number; lat: number }>();
  const cityLookup = new Map<string, { region: string; placement: "inside" | "surrounding" }>();
  const pendingCityCounts = new Map<
    string,
    { total: CityDatasetCounts; inside: CityDatasetCounts; surrounding: CityDatasetCounts; isCore: boolean }
  >();
  const synthesizedWithoutCoords = new Set<string>();
  const synthesizedNeedsInsideCoords = new Set<string>();

  for (const z of zones) {
    const zId = z.properties.id || z.id;
    for (const c of z.properties.cities ?? []) {
      cityLookup.set(normalizePlaceKey(c), { region: zId, placement: "inside" });
    }
    for (const c of z.properties.nearby ?? z.properties.towns ?? []) {
      const k = normalizePlaceKey(c);
      if (!cityLookup.has(k)) cityLookup.set(k, { region: zId, placement: "surrounding" });
    }
    for (const c of z.properties.cityPoints ?? []) {
      const k = normalizePlaceKey(c.name);
      if (!cityLookup.has(k)) cityLookup.set(k, { region: zId, placement: "inside" });
      if (!knownPlacePoints.has(k)) knownPlacePoints.set(k, { lon: c.lon, lat: c.lat });
    }
    for (const t of z.properties.townPoints ?? []) {
      const k = normalizePlaceKey(t.name);
      if (!knownPlacePoints.has(k)) knownPlacePoints.set(k, { lon: t.lon, lat: t.lat });
    }
  }

  for (const z of selected) {
    const zId = z.properties.id || z.id;
    const color = REGION_ACCENT[zId] ?? "#0568A4";
    const entries: Array<{ name: string; lon: number; lat: number; isCore: boolean }> = [
      ...(z.properties.cityPoints ?? []).map((c) => ({ ...c, isCore: true })),
      ...(z.properties.townPoints ?? []).map((t) => ({ ...t, isCore: false })),
    ];
    for (const c of entries) {
      const key = `${zId}:${normalizePlaceKey(c.name)}`;
      if (cityMap.has(key)) continue;
      cityMap.set(key, {
        name: c.name,
        lon: c.lon,
        lat: c.lat,
        regionId: zId,
        regionName: z.properties.name,
        color,
        isCore: c.isCore,
        ...emptyCounts(),
        insideCounts: emptyCounts(),
        surroundingCounts: emptyCounts(),
      });
    }
  }

  const byCityName = new Map<string, CityEntry[]>();
  for (const entry of cityMap.values()) {
    const k = normalizePlaceKey(entry.name);
    const list = byCityName.get(k) ?? [];
    list.push(entry);
    byCityName.set(k, list);
  }

  const matchCity = (raw: string | null | undefined, resolvedRegion?: string) => {
    const text = (raw ?? "").trim();
    if (!text) return undefined;
    const parts = text.split(",").map((p) => normalizePlaceKey(stripZipCode(p)));
    const hasScopedRegion = Boolean(resolvedRegion && resolvedRegion !== "elsewhere" && resolvedRegion !== "statewide");
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]!;
      if (isSkippedGeoPart(part)) continue;
      if (hasScopedRegion) {
        const exact = cityMap.get(`${resolvedRegion}:${part}`);
        if (exact) return exact;
        continue;
      }
      const fallback = byCityName.get(part)?.[0];
      if (fallback) return fallback;
    }
    return undefined;
  };

  const featuresForClassification: PolygonFeature[] = zones.map((z) => ({
    id: z.properties.id || z.id,
    properties: { id: z.properties.id || z.id, name: z.properties.name },
    geometry: z.geometry,
  }));

  const resolvedOpts: ClassifyOptions = {
    regionOrder: classifyOptions?.regionOrder ?? zones.map((z) => z.properties.id || z.id),
    surroundingMaxKm: classifyOptions?.surroundingMaxKm,
    cityLookup: classifyOptions?.cityLookup ?? cityLookup,
  };

  const byRegion: Record<string, { inside: CityDatasetCounts; surrounding: CityDatasetCounts }> = {};
  const counts: PlacementCounts = {
    inside: emptyCounts(),
    surrounding: emptyCounts(),
    totalPins: 0,
    insidePins: 0,
    surroundingPins: 0,
    byRegion,
  };
  const pins: MapPinRecord[] = [];

  const isValidCityLabel = (name: string) =>
    Boolean(name) &&
    name.length <= 40 &&
    !/\d|https?:|\/|@/i.test(name) &&
    !SKIP_GEO_LABELS.has(name.toLowerCase()) &&
    !/^(?:online|statewide|virtual|remote|tbd|tba|unknown|elsewhere)$/i.test(name);

  const upgradeSynthesizedCity = (
    entry: CityEntry,
    regionKey: string,
    placement: string,
    lon?: number | null,
    lat?: number | null,
  ) => {
    const key = `${regionKey}:${normalizePlaceKey(entry.name)}`;
    if (!synthesizedWithoutCoords.has(key) && !synthesizedNeedsInsideCoords.has(key)) return;
    if (placement === "inside") entry.isCore = true;
    const hasPoint = typeof lat === "number" && Number.isFinite(lat) && typeof lon === "number" && Number.isFinite(lon);
    if (hasPoint && (synthesizedWithoutCoords.has(key) || (placement === "inside" && synthesizedNeedsInsideCoords.has(key)))) {
      entry.lon = lon!;
      entry.lat = lat!;
      synthesizedWithoutCoords.delete(key);
      if (placement === "inside") synthesizedNeedsInsideCoords.delete(key);
    }
  };

  const ensureDynamicCity = (
    regionKey: string,
    cityLabel: string,
    placement: string,
    lon?: number | null,
    lat?: number | null,
  ): CityEntry | undefined => {
    if (!isValidCityLabel(cityLabel)) return undefined;
    if (!regionNameById.has(regionKey)) return undefined;
    const key = `${regionKey}:${normalizePlaceKey(cityLabel)}`;
    const existing = cityMap.get(key);
    const hasPoint = typeof lat === "number" && Number.isFinite(lat) && typeof lon === "number" && Number.isFinite(lon);
    if (existing) {
      upgradeSynthesizedCity(existing, regionKey, placement, lon, lat);
      return existing;
    }
    const refPoint = knownPlacePoints.get(normalizePlaceKey(cityLabel));
    if (!hasPoint && !refPoint) return undefined;
    const fallbackLon = refPoint ? refPoint.lon : 0;
    const fallbackLat = refPoint ? refPoint.lat : 0;
    const entry: CityEntry = {
      name: cityLabel,
      lon: hasPoint ? lon! : fallbackLon,
      lat: hasPoint ? lat! : fallbackLat,
      regionId: regionKey,
      regionName: regionNameById.get(regionKey) ?? regionKey,
      color: REGION_ACCENT[regionKey] ?? "#0568A4",
      isCore: placement === "inside",
      ...emptyCounts(),
      insideCounts: emptyCounts(),
      surroundingCounts: emptyCounts(),
    };
    const pending = pendingCityCounts.get(key);
    if (pending) {
      for (const cat of ["startups", "investors", "sponsors", "mentors", "events", "resources"] as const) {
        if (pending.total[cat]) entry[cat] += pending.total[cat];
        if (pending.inside[cat] && entry.insideCounts) {
          entry.insideCounts[cat] = (entry.insideCounts[cat] ?? 0) + pending.inside[cat];
        }
        if (pending.surrounding[cat] && entry.surroundingCounts) {
          entry.surroundingCounts[cat] = (entry.surroundingCounts[cat] ?? 0) + pending.surrounding[cat];
        }
      }
      if (pending.isCore) entry.isCore = true;
      pendingCityCounts.delete(key);
    }
    if (!hasPoint) {
      synthesizedWithoutCoords.add(key);
      synthesizedNeedsInsideCoords.add(key);
    } else if (placement !== "inside") {
      synthesizedNeedsInsideCoords.add(key);
    }
    cityMap.set(key, entry);
    const k = normalizePlaceKey(entry.name);
    byCityName.set(k, [...(byCityName.get(k) ?? []), entry]);
    return entry;
  };

  const processCategory = (
    rows: readonly RawMapRecord[] | undefined,
    category: keyof CityDatasetCounts,
  ) => {
    for (const r of rows ?? []) {
      const hasCoords =
        typeof r.lat === "number" &&
        Number.isFinite(r.lat) &&
        typeof r.lon === "number" &&
        Number.isFinite(r.lon);
      const explicitCity = extractCityText(r.city ?? "");
      const hasExplicitCity = isValidCityLabel(explicitCity);
      const addressCity = r.address && r.address.includes(",") ? extractCityText(r.address) : "";
      const hasVerifiedAddrCity = hasCoords && isValidCityLabel(addressCity);
      const citySource = hasExplicitCity
        ? (r.city ?? "")
        : hasVerifiedAddrCity
          ? addressCity
          : (r.location ?? r.hq_city ?? "");
      const cityText = extractCityText(citySource);
      const allowDynamicCity = !hasCoords || hasExplicitCity || hasVerifiedAddrCity || Boolean(r.location);
      const result = classifyAddressPlacement(
        {
          id: r.id,
          region: r.region,
          city: cityText,
          lat: r.lat,
          lon: r.lon,
          statewide: r.statewide,
          online: r.online,
        },
        featuresForClassification,
        resolvedOpts,
      );

      const belongsToSite = regionId ? result.region === regionId : result.region !== "elsewhere" && result.region !== "statewide";
      if (belongsToSite) {
        if (!byRegion[result.region]) {
          byRegion[result.region] = { inside: emptyCounts(), surrounding: emptyCounts() };
        }
        const regionBucket = byRegion[result.region]!;
        if (result.placement === "inside") {
          counts.inside[category] = (counts.inside[category] ?? 0) + 1;
          regionBucket.inside[category] = (regionBucket.inside[category] ?? 0) + 1;
        } else if (result.placement === "surrounding") {
          counts.surrounding[category] = (counts.surrounding[category] ?? 0) + 1;
          regionBucket.surrounding[category] = (regionBucket.surrounding[category] ?? 0) + 1;
        }

        let cityHit = matchCity(citySource, result.region);
        if (cityHit) {
          upgradeSynthesizedCity(cityHit, result.region, result.placement, r.lon, r.lat);
        } else if (allowDynamicCity && (hasCoords || knownPlacePoints.has(normalizePlaceKey(cityText)))) {
          cityHit = ensureDynamicCity(result.region, cityText, result.placement, r.lon, r.lat);
        }
        if (cityHit) {
          cityHit[category] = (cityHit[category] ?? 0) + 1;
          if (result.placement === "inside" && cityHit.insideCounts) {
            cityHit.insideCounts[category] = (cityHit.insideCounts[category] ?? 0) + 1;
          } else if (result.placement === "surrounding" && cityHit.surroundingCounts) {
            cityHit.surroundingCounts[category] = (cityHit.surroundingCounts[category] ?? 0) + 1;
          }
        } else if (allowDynamicCity && isValidCityLabel(cityText) && regionNameById.has(result.region)) {
          const pendingKey = `${result.region}:${normalizePlaceKey(cityText)}`;
          let pending = pendingCityCounts.get(pendingKey);
          if (!pending) {
            pending = {
              total: emptyCounts(),
              inside: emptyCounts(),
              surrounding: emptyCounts(),
              isCore: false,
            };
            pendingCityCounts.set(pendingKey, pending);
          }
          pending.total[category] += 1;
          if (result.placement === "inside") {
            pending.inside[category] += 1;
            pending.isCore = true;
          } else if (result.placement === "surrounding") {
            pending.surrounding[category] += 1;
          }
        }
      }

      if (hasCoords && (!regionId || result.region === regionId)) {
        pins.push({
          id: r.id,
          title: r.name ?? r.title ?? r.id,
          category,
          city: cityText,
          address: r.address ?? r.location ?? null,
          regionId: result.region,
          regionName: regionNameById.get(result.region) ?? result.region,
          placement: result.placement as PlacementKind,
          ...(typeof result.distanceKm === "number" ? { distanceKm: result.distanceKm } : {}),
          lon: r.lon!,
          lat: r.lat!,
          href: r.website ?? r.url ?? null,
        });
        counts.totalPins += 1;
        if (result.placement === "inside") counts.insidePins += 1;
        else if (result.placement === "surrounding") counts.surroundingPins += 1;
      }
    }
  };

  processCategory(datasets.startups, "startups");
  processCategory(datasets.investors, "investors");
  processCategory(datasets.sponsors, "sponsors");
  processCategory(datasets.mentors, "mentors");
  processCategory(datasets.resources, "resources");
  processCategory(datasets.events, "events");

  return {
    siteName,
    regionId,
    regions,
    cities: [...cityMap.values()],
    pins,
    counts,
  };
}

export function serializeMapPayload(payload: Map3DPayload): string {
  return JSON.stringify(payload).replaceAll("<", "\\u003c");
}

export function projectSvgPoster(
  regions: readonly RegionRing[],
  cities: readonly CityEntry[],
  pins: readonly MapPinRecord[] = [],
  width = 640,
  height = 340,
) {
  const finitePins = pins.filter(
    (p) => typeof p.lon === "number" && Number.isFinite(p.lon) && typeof p.lat === "number" && Number.isFinite(p.lat),
  );
  const allCoords: [number, number][] = [
    ...regions.flatMap((r) => (r.polygons ? r.polygons.flat(2) : r.coordinates.flat())),
    ...cities.map((c) => [c.lon, c.lat] as [number, number]),
    ...finitePins.map((p) => [p.lon!, p.lat!] as [number, number]),
  ];
  const [[w, s], [e, n]] = boundsFromCoords(allCoords);
  const pad = 28;
  const spanLon = Math.max(0.01, e - w);
  const spanLat = Math.max(0.01, n - s);
  const scale = Math.min((width - pad * 2) / spanLon, (height - pad * 2) / spanLat);
  const ox = (width - spanLon * scale) / 2;
  const oy = (height - spanLat * scale) / 2;

  const project = ([lon, lat]: [number, number]): [number, number] => [
    Number((ox + (lon - w) * scale).toFixed(1)),
    Number((height - oy - (lat - s) * scale).toFixed(1)),
  ];

  const svgPathForRing = (ring: readonly [number, number][]) => {
    if (ring.length === 0) return "";
    return `${ring.map((pt, idx) => {
      const [x, y] = project(pt);
      return `${idx === 0 ? "M" : "L"}${x},${y}`;
    }).join(" ")} Z`;
  };

  return {
    width,
    height,
    rings: regions.map((r) => {
      const polygons = r.polygons ?? [r.coordinates];
      const d = polygons
        .flat()
        .map(svgPathForRing)
        .filter(Boolean)
        .join(" ");
      return {
        id: r.id,
        name: r.name,
        color: r.color,
        points: (r.coordinates[0] ?? []).map(project).map(([x, y]) => `${x},${y}`).join(" "),
        d,
      };
    }),
    cities: (() => {
      const projected = cities.map((c) => {
        const [cx, cy] = project([c.lon, c.lat]);
        const total = c.startups + c.investors + c.sponsors + (c.mentors ?? 0) + c.resources + c.events;
        const clampX = Math.max(16, Math.min(width - 16, cx));
        const clampY = Math.max(16, Math.min(height - 16, cy));
        return {
          name: c.name,
          regionName: c.regionName ?? "",
          color: c.color ?? "#0568A4",
          cx: clampX,
          cy: clampY,
          r: Math.min(11, Math.max(4, Math.round(3 + Math.sqrt(total)))),
          total,
          isCore: c.isCore !== false,
          showLabel: false,
        };
      });
      const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const order = projected
        .map((c, idx) => ({ c, idx }))
        .sort((a, b) => Number(b.c.isCore) - Number(a.c.isCore) || b.c.total - a.c.total || a.idx - b.idx);
      for (const { c } of order) {
        if (!c.isCore && c.total === 0) continue;
        const labelW = Math.max(48, `${c.name} (${c.total})`.length * 7.2);
        const anchorEnd = c.cx > width - 120;
        const x1 = (anchorEnd ? c.cx - c.r - 5 - labelW : c.cx + c.r + 5) - 3;
        const x2 = (anchorEnd ? c.cx - c.r - 5 : c.cx + c.r + 5 + labelW) + 3;
        const y1 = c.cy - 10;
        const y2 = c.cy + 6;
        const overlaps = placed.some((b) => !(x2 < b.x1 || x1 > b.x2 || y2 < b.y1 || y1 > b.y2));
        if (!overlaps) {
          c.showLabel = true;
          placed.push({ x1, y1, x2, y2 });
        }
      }
      return projected;
    })(),
    addressPins: finitePins.map((p) => {
      const [cx, cy] = project([p.lon!, p.lat!]);
      return {
        id: p.id,
        title: p.title,
        category: p.category,
        placement: p.placement ?? "inside",
        address: p.address ?? null,
        color: CATEGORY_ACCENT[p.category] ?? "#0568A4",
        cx: Math.max(8, Math.min(width - 8, cx)),
        cy: Math.max(8, Math.min(height - 8, cy)),
      };
    }),
  };
}
