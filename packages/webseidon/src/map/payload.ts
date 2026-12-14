// Pure GeoJSON + dataset aggregation helpers shared by region/src/pages/map/index.astro
// and site/src/pages/map/index.astro.
import {
  boundsFromCoords,
  type CityCoord,
  type CityDatasetCounts,
  type Map3DPayload,
  type MapPinRecord,
  type RegionRing,
} from "./geo.ts";

export interface GeoZoneFeature {
  id: string;
  properties: {
    id: string;
    name: string;
    cityPoints?: { name: string; lon: number; lat: number }[];
    area_sq_mi?: number;
    roads?: string[];
  };
  geometry: {
    type: "Polygon";
    coordinates: [number, number][][];
  };
}

export interface RawDatasets {
  startups?: readonly { id: string; name: string; hq_city?: string; city?: string; region?: string; website?: string | null; lat?: number; lon?: number }[];
  investors?: readonly { id: string; name: string; hq_city?: string; city?: string; region?: string; website?: string | null; lat?: number; lon?: number }[];
  sponsors?: readonly { id: string; name: string; hq_city?: string; city?: string; region?: string; website?: string | null; lat?: number; lon?: number }[];
  resources?: readonly { id: string; name: string; city?: string; region?: string; url?: string | null; lat?: number; lon?: number }[];
  events?: readonly { id: string; title: string; location?: string | null; region?: string; url?: string | null; lat?: number; lon?: number }[];
}

export const REGION_ACCENT: Record<string, string> = {
  "photon-mountain": "#0568A4",
  "fusion-canyon": "#067272",
  "space-peak": "#384C8F",
  "genome-basin": "#9A4901",
  "aero-plateau": "#7A3B8E",
  "therma-mesa": "#B45309",
};

function normCity(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase().replace(/,\s*co$/i, "");
}

export function buildMapPayload(
  siteName: string,
  regionId: string | null,
  zones: readonly GeoZoneFeature[],
  datasets: RawDatasets,
): Map3DPayload {
  const selected = regionId ? zones.filter((z) => z.id === regionId) : [...zones];
  const regions: RegionRing[] = selected.map((z) => ({
    id: z.id,
    name: z.properties.name,
    color: REGION_ACCENT[z.id] ?? "#0568A4",
    coordinates: z.geometry.coordinates,
  }));

  const cityMap = new Map<string, CityCoord & CityDatasetCounts>();
  for (const z of selected) {
    const color = REGION_ACCENT[z.id] ?? "#0568A4";
    for (const c of z.properties.cityPoints ?? []) {
      const key = `${z.id}:${normCity(c.name)}`;
      cityMap.set(key, {
        name: c.name,
        lon: c.lon,
        lat: c.lat,
        regionId: z.id,
        regionName: z.properties.name,
        color,
        startups: 0,
        investors: 0,
        sponsors: 0,
        resources: 0,
        events: 0,
      });
    }
  }

  const byCityName = new Map<string, (CityCoord & CityDatasetCounts)[]>();
  for (const entry of cityMap.values()) {
    const k = normCity(entry.name);
    const list = byCityName.get(k) ?? [];
    list.push(entry);
    byCityName.set(k, list);
  }

  const matchCity = (raw: string | null | undefined, region?: string) => {
    const text = (raw ?? "").trim();
    if (!text) return undefined;
    // Try comma-separated segments from right to left so street addresses like "123 Pearl St, Boulder, CO 80302" resolve cleanly.
    const parts = text.split(",").map((p) => normCity(p.trimEnd().replace(/(?:^|\s)\d{5}(?:-\d{4})?$/, "")));
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]!;
      if (!part || part === "co" || part === "colorado" || part === "usa") continue;
      const exact = region ? cityMap.get(`${region}:${part}`) : undefined;
      if (exact) return exact;
      const fallback = byCityName.get(part)?.[0];
      if (fallback) return fallback;
    }
    return undefined;
  };

  const tally = (
    rows: readonly { hq_city?: string; city?: string; location?: string | null; region?: string }[] | undefined,
    field: keyof CityDatasetCounts,
  ) => {
    for (const r of rows ?? []) {
      if (regionId && r.region && r.region !== regionId) continue;
      const hit = matchCity(r.hq_city ?? r.city ?? r.location ?? "", r.region);
      if (hit) hit[field] += 1;
    }
  };

  tally(datasets.startups, "startups");
  tally(datasets.investors, "investors");
  tally(datasets.sponsors, "sponsors");
  tally(datasets.resources, "resources");
  tally(datasets.events, "events");

  // citySummaryPins carries clickable city markers today; pushGeoPins activates automatically for per-record lat/lon pins in Phase 4.
  const pins: MapPinRecord[] = [];
  const pushGeoPins = (
    rows: readonly { id: string; name?: string; title?: string; hq_city?: string; city?: string; region?: string; url?: string | null; website?: string | null; lat?: number; lon?: number }[] | undefined,
    category: MapPinRecord["category"],
  ) => {
    for (const r of rows ?? []) {
      if (typeof r.lat !== "number" || typeof r.lon !== "number") continue;
      if (regionId && r.region !== regionId) continue;
      pins.push({
        id: r.id,
        title: r.name ?? r.title ?? r.id,
        category,
        city: r.hq_city ?? r.city ?? "",
        regionId: r.region ?? "",
        lon: r.lon,
        lat: r.lat,
        href: r.website ?? r.url ?? null,
      });
    }
  };

  pushGeoPins(datasets.startups, "startups");
  pushGeoPins(datasets.investors, "investors");
  pushGeoPins(datasets.sponsors, "sponsors");
  pushGeoPins(datasets.resources, "resources");
  pushGeoPins(datasets.events, "events");

  return {
    siteName,
    regionId,
    regions,
    cities: [...cityMap.values()],
    pins,
  };
}

export function serializeMapPayload(payload: Map3DPayload): string {
  return JSON.stringify(payload).replaceAll("<", "\\u003c");
}

export function projectSvgPoster(regions: readonly RegionRing[], cities: readonly (CityCoord & CityDatasetCounts)[], width = 640, height = 340) {
  const allCoords = regions.flatMap((r) => r.coordinates[0] ?? []);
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

  return {
    width,
    height,
    rings: regions.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      points: (r.coordinates[0] ?? []).map(project).map(([x, y]) => `${x},${y}`).join(" "),
    })),
    cities: cities.map((c) => {
      const [cx, cy] = project([c.lon, c.lat]);
      const total = c.startups + c.investors + c.sponsors + c.resources + c.events;
      return {
        name: c.name,
        regionName: c.regionName ?? "",
        color: c.color ?? "#0568A4",
        cx,
        cy,
        r: Math.min(11, Math.max(4, Math.round(3 + Math.sqrt(total)))),
        total,
      };
    }),
  };
}
