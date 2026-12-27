// Pure 3D map geometry, pillar extrusion, address pins, and popup rendering helpers.
// Zero DOM or MapLibre runtime imports so Node unit tests run fast and offline.
import type { PlacementKind } from "./placement.ts";

export const BASE_STYLE = "https://tiles.openfreemap.org/styles/liberty";
export const NIGHT_STYLE = "https://tiles.openfreemap.org/styles/dark";
export const VERSATILES_SATELLITE_TILES = [
  "https://tiles.versatiles.org/tiles/satellite-raster/{z}/{x}/{y}",
] as const;
export const SATELLITE_ATTRIBUTION = '<a href="https://versatiles.org/sources/">VersaTiles</a>';
export const TERRAIN_TILES = ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"] as const;
export const TERRAIN_ATTRIBUTION = '<a href="https://mapterhorn.com/attribution">Mapterhorn</a>';

export type BasemapMode = "alpine" | "satellite" | "night";
export const BASEMAP_ORDER: readonly BasemapMode[] = ["alpine", "satellite", "night"];

export const BASEMAP_STYLES: Readonly<
  Record<BasemapMode, { label: string; styleUrl: string; satellite: boolean; dark: boolean }>
> = {
  alpine: { label: "Alpine", styleUrl: BASE_STYLE, satellite: false, dark: false },
  satellite: { label: "Satellite", styleUrl: NIGHT_STYLE, satellite: true, dark: true },
  night: { label: "Night", styleUrl: NIGHT_STYLE, satellite: false, dark: true },
};

export const FLY_MS = 1400;
export const GLOBE_ZOOM = 1.5;
export const TERRAIN_EXAGGERATION = 1.6;
export const TERRAIN_PITCH = 52;
export const TERRAIN_BEARING = -16;
export const PILLAR_MIN_ZOOM = 8.5;
export const PILLAR_MIN_HEIGHT_M = 450;
export const PILLAR_MAX_HEIGHT_M = 9500;
export const BUILDING_MIN_ZOOM = 12.2;
export const BUILDING_FOCUS_ZOOM = 13.0;
export const BUILDING_LAYER_ID = "ws-buildings-3d";

export const MAP_LIGHT_SPEC = {
  anchor: "viewport" as const,
  color: "#FFF6E5",
  intensity: 0.48,
  position: [1.35, 220, 34] as [number, number, number],
};

export const MAP_SKY_SPEC = {
  "sky-color": "#4E89C8",
  "sky-horizon-blend": 0.48,
  "horizon-color": "#F9EEDB",
  "horizon-fog-blend": 0.52,
  "fog-color": "#E6EEF7",
  "fog-ground-blend": 0.36,
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 2, 0.92, 8, 0.58, 13, 0.25],
};

export type LightPresetId = "day" | "golden" | "dusk";
export const LIGHT_PRESET_ORDER: readonly LightPresetId[] = ["day", "golden", "dusk"];

export const LIGHT_PRESETS: Readonly<
  Record<
    LightPresetId,
    {
      label: string;
      light: { anchor: "viewport"; color: string; intensity: number; position: [number, number, number] };
      sky: Readonly<Record<string, unknown>>;
    }
  >
> = {
  day: {
    label: "Day",
    light: MAP_LIGHT_SPEC,
    sky: MAP_SKY_SPEC,
  },
  golden: {
    label: "Golden",
    light: { anchor: "viewport", color: "#FFD59A", intensity: 0.62, position: [1.65, 255, 22] },
    sky: {
      "sky-color": "#2E4F8F",
      "sky-horizon-blend": 0.55,
      "horizon-color": "#F7B267",
      "horizon-fog-blend": 0.58,
      "fog-color": "#F2C69E",
      "fog-ground-blend": 0.32,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 2, 0.95, 8, 0.62, 13, 0.28],
    },
  },
  dusk: {
    label: "Dusk",
    light: { anchor: "viewport", color: "#93C5FD", intensity: 0.36, position: [1.45, 285, 16] },
    sky: {
      "sky-color": "#060D26",
      "sky-horizon-blend": 0.45,
      "horizon-color": "#2D3A73",
      "horizon-fog-blend": 0.6,
      "fog-color": "#101B3B",
      "fog-ground-blend": 0.4,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 2, 0.98, 8, 0.7, 13, 0.32],
    },
  },
};

export const COLORADO_PEAKS = {
  type: "FeatureCollection" as const,
  features: [
    {
      type: "Feature" as const,
      properties: { name: "Mount Elbert", elevation: "14,440 ft", label: "Mount Elbert ▲" },
      geometry: { type: "Point" as const, coordinates: [-106.4454, 39.1178] as [number, number] },
    },
    {
      type: "Feature" as const,
      properties: { name: "Blanca Peak", elevation: "14,345 ft", label: "Blanca Peak ▲" },
      geometry: { type: "Point" as const, coordinates: [-105.4856, 37.5775] as [number, number] },
    },
    {
      type: "Feature" as const,
      properties: { name: "Longs Peak", elevation: "14,259 ft", label: "Longs Peak ▲" },
      geometry: { type: "Point" as const, coordinates: [-105.6151, 40.255] as [number, number] },
    },
    {
      type: "Feature" as const,
      properties: { name: "Pikes Peak", elevation: "14,115 ft", label: "Pikes Peak ▲" },
      geometry: { type: "Point" as const, coordinates: [-105.0423, 38.8409] as [number, number] },
    },
    {
      type: "Feature" as const,
      properties: { name: "Grand Mesa", elevation: "10,839 ft", label: "Grand Mesa ▲" },
      geometry: { type: "Point" as const, coordinates: [-107.9498, 39.0358] as [number, number] },
    },
  ],
};

export const COLORADO_CORRIDORS = {
  type: "FeatureCollection" as const,
  features: [
    {
      type: "Feature" as const,
      properties: { id: "i25", name: "I-25 Front Range Corridor", color: "#38BDF8" },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [-105.002, 40.585],
          [-104.985, 40.4],
          [-104.985, 40.17],
          [-104.987, 39.74],
          [-104.88, 39.55],
          [-104.86, 39.37],
          [-104.82, 38.83],
          [-104.61, 38.25],
        ] as [number, number][],
      },
    },
    {
      type: "Feature" as const,
      properties: { id: "us36", name: "US-36 Boulder-Denver Corridor", color: "#FACC15" },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [-105.27, 40.015],
          [-105.13, 39.96],
          [-105.09, 39.92],
          [-105.04, 39.84],
          [-104.99, 39.74],
        ] as [number, number][],
      },
    },
    {
      type: "Feature" as const,
      properties: { id: "i70", name: "I-70 Mountain Tech Corridor", color: "#A78BFA" },
      geometry: {
        type: "LineString" as const,
        coordinates: [
          [-108.55, 39.06],
          [-107.32, 39.55],
          [-106.37, 39.64],
          [-106.07, 39.63],
          [-105.22, 39.74],
          [-104.99, 39.74],
          [-104.83, 39.74],
          [-104.67, 39.74],
        ] as [number, number][],
      },
    },
  ],
};

function curvedArc(from: [number, number], to: [number, number], segments = 20): [number, number][] {
  const mx = (from[0] + to[0]) / 2;
  const my = (from[1] + to[1]) / 2;
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dist = Math.hypot(dx, dy);
  if (dist < 0.01) return [from, to];
  const lift = Math.min(0.62, Math.max(0.14, dist * 0.24));
  // Always arch visually northward across Colorado latitude so links read cleanly in 3D pitch.
  const cx = mx - (dy / dist) * (lift * 0.22);
  const cy = my + lift;
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const inv = 1 - t;
    pts.push([
      Number((inv * inv * from[0] + 2 * inv * t * cx + t * t * to[0]).toFixed(5)),
      Number((inv * inv * from[1] + 2 * inv * t * cy + t * t * to[1]).toFixed(5)),
    ]);
  }
  return pts;
}

export function buildEcosystemArcs(
  regions: readonly RegionRing[],
  cities: readonly CityEntry[],
  maxHubs = 7,
) {
  const anchors: { id: string; center: [number, number]; color: string; weight: number }[] = [];
  const sortedCities = [...cities]
    .filter((c) => Number.isFinite(c.lon) && Number.isFinite(c.lat))
    .map((c) => ({ c, total: countForCategory(c, "all") }))
    .sort((a, b) => b.total - a.total);

  const seen = new Set<string>();
  for (const r of regions) {
    const topCity = sortedCities.find((x) => x.c.regionId === r.id);
    if (topCity) {
      const key = `${topCity.c.lon.toFixed(2)},${topCity.c.lat.toFixed(2)}`;
      if (!seen.has(key)) {
        seen.add(key);
        anchors.push({
          id: r.id,
          center: [topCity.c.lon, topCity.c.lat],
          color: r.color,
          weight: topCity.total,
        });
      }
      continue;
    }
    const pts = r.polygons && r.polygons.length > 0 ? r.polygons.flat(2) : r.coordinates.flat();
    if (pts.length === 0) continue;
    const [[w, s], [e, n]] = boundsFromCoords(pts);
    anchors.push({ id: r.id, center: [(w + e) / 2, (s + n) / 2], color: r.color, weight: 0 });
  }

  if (anchors.length < 2) {
    anchors.length = 0;
    seen.clear();
    for (const item of sortedCities.slice(0, maxHubs)) {
      const key = `${item.c.lon.toFixed(2)},${item.c.lat.toFixed(2)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      anchors.push({
        id: item.c.name,
        center: [item.c.lon, item.c.lat],
        color: item.c.color ?? "#38BDF8",
        weight: item.total,
      });
    }
  }

  if (anchors.length < 2) {
    return { type: "FeatureCollection" as const, features: [] };
  }

  const ordered = [...anchors].sort((a, b) => b.weight - a.weight).slice(0, maxHubs);
  const hub = ordered[0]!;
  const features = ordered.slice(1).map((target) => ({
    type: "Feature" as const,
    properties: {
      id: `${hub.id}->${target.id}`,
      from: hub.id,
      to: target.id,
      color: target.color,
      weight: target.weight,
    },
    geometry: {
      type: "LineString" as const,
      coordinates: curvedArc(hub.center, target.center),
    },
  }));

  return { type: "FeatureCollection" as const, features };
}

export type MapCategory = "all" | "startups" | "investors" | "sponsors" | "mentors" | "resources" | "events";
export type PlacementFilter = "all" | "inside" | "surrounding";

export const CATEGORY_ACCENT: Readonly<Record<Exclude<MapCategory, "all">, string>> = {
  startups: "#0568A4",
  investors: "#9A4901",
  sponsors: "#7A3B8E",
  mentors: "#0F766E",
  resources: "#067272",
  events: "#B45309",
};

export interface CityCoord {
  name: string;
  lon: number;
  lat: number;
  regionId?: string;
  regionName?: string;
  color?: string;
  isCore?: boolean;
}

export interface RegionRing {
  id: string;
  name: string;
  color: string;
  coordinates: [number, number][][];
  polygons?: [number, number][][][];
}

export interface CityDatasetCounts {
  startups: number;
  investors: number;
  sponsors: number;
  mentors?: number;
  resources: number;
  events: number;
}

export interface CityEntry extends CityCoord, CityDatasetCounts {
  insideCounts?: CityDatasetCounts;
  surroundingCounts?: CityDatasetCounts;
}

export interface PlacementCounts {
  inside: CityDatasetCounts;
  surrounding: CityDatasetCounts;
  totalPins: number;
  insidePins: number;
  surroundingPins: number;
  byRegion?: Readonly<Record<string, { inside: CityDatasetCounts; surrounding: CityDatasetCounts }>>;
}

export interface MapPinRecord {
  id: string;
  title: string;
  category: Exclude<MapCategory, "all">;
  city: string;
  address?: string | null;
  regionId: string;
  regionName?: string;
  placement?: PlacementKind;
  distanceKm?: number;
  lon?: number;
  lat?: number;
  href?: string | null;
}

export interface Map3DPayload {
  siteName: string;
  regionId: string | null;
  regions: RegionRing[];
  cities: CityEntry[];
  pins: MapPinRecord[];
  counts?: PlacementCounts;
  startupOnly?: boolean;
}

export interface PillarProperties extends CityDatasetCounts {
  kind: "pillar";
  city: string;
  regionId: string;
  regionName: string;
  color: string;
  total: number;
  height: number;
}

export interface PinProperties {
  kind: "pin" | "address";
  id: string;
  title: string;
  category: MapCategory;
  city: string;
  address?: string | null;
  regionId: string;
  regionName?: string;
  placement?: PlacementKind;
  distanceKm?: number;
  color: string;
  href: string | null;
  total?: number;
  startups?: number;
  investors?: number;
  sponsors?: number;
  mentors?: number;
  resources?: number;
  events?: number;
}

export function boundsFromCoords(points: readonly [number, number][]): [[number, number], [number, number]] {
  if (points.length === 0) {
    return [[-109.06, 36.99], [-102.04, 41.00]];
  }
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of points) {
    if (lon < west) west = lon;
    if (lon > east) east = lon;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }
  return [[west, south], [east, north]];
}

export function firstSymbolLayerId(layers: readonly { id: string; type: string }[] | undefined): string | undefined {
  return layers?.find((l) => l.type === "symbol")?.id;
}

export function safeHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function octagonRing(lon: number, lat: number, radiusMeters = 520): [number, number][] {
  const latDeg = radiusMeters / 111_320;
  const lonDeg = radiusMeters / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: [number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    ring.push([
      Number((lon + Math.cos(a) * lonDeg).toFixed(6)),
      Number((lat + Math.sin(a) * latDeg).toFixed(6)),
    ]);
  }
  ring.push(ring[0]!);
  return ring;
}

export function countForCategory(counts: CityDatasetCounts, category: MapCategory): number {
  if (category === "all") {
    return counts.startups + counts.investors + counts.sponsors + (counts.mentors ?? 0) + counts.resources + counts.events;
  }
  return counts[category] ?? 0;
}

export function clampPillarHeight(total: number): number {
  if (total <= 0) return PILLAR_MIN_HEIGHT_M;
  const scaled = PILLAR_MIN_HEIGHT_M + Math.round(Math.sqrt(total) * 420);
  return Math.min(PILLAR_MAX_HEIGHT_M, Math.max(PILLAR_MIN_HEIGHT_M, scaled));
}

export const ZERO_CITY_COUNTS: CityDatasetCounts = {
  startups: 0,
  investors: 0,
  sponsors: 0,
  mentors: 0,
  resources: 0,
  events: 0,
};

export function countsForPlacement(city: CityEntry, placementFilter: PlacementFilter): CityDatasetCounts {
  if (placementFilter === "inside") return city.insideCounts ?? city;
  if (placementFilter === "surrounding") return city.surroundingCounts ?? ZERO_CITY_COUNTS;
  return city;
}

export function buildCityPillars(
  cities: readonly CityEntry[],
  category: MapCategory = "all",
  defaultColor = "#D4AF37",
  placementFilter: PlacementFilter = "all",
) {
  const features = cities
    .map((c) => {
      const src = countsForPlacement(c, placementFilter);
      const total = countForCategory(src, category);
      if (total <= 0 && (category !== "all" || placementFilter !== "all")) return null;
      return {
        type: "Feature" as const,
        properties: {
          kind: "pillar" as const,
          city: c.name,
          regionId: c.regionId ?? "",
          regionName: c.regionName ?? "",
          color: c.color ?? defaultColor,
          startups: src.startups,
          investors: src.investors,
          sponsors: src.sponsors,
          ...(src.mentors ? { mentors: src.mentors } : {}),
          resources: src.resources,
          events: src.events,
          total,
          height: clampPillarHeight(total),
        } satisfies PillarProperties,
        geometry: {
          type: "Polygon" as const,
          coordinates: [octagonRing(c.lon, c.lat)],
        },
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);

  return { type: "FeatureCollection" as const, features };
}

export function buildAddressPins(
  pins: readonly MapPinRecord[],
  category: MapCategory = "all",
  placementFilter: PlacementFilter = "all",
  defaultColor = "#D4AF37",
) {
  const features = pins
    .filter((p) => {
      if (typeof p.lon !== "number" || !Number.isFinite(p.lon) || typeof p.lat !== "number" || !Number.isFinite(p.lat)) {
        return false;
      }
      if (category !== "all" && p.category !== category) return false;
      if (placementFilter === "inside" && p.placement !== "inside") return false;
      if (placementFilter === "surrounding" && p.placement !== "surrounding") return false;
      return true;
    })
    .map((p) => ({
      type: "Feature" as const,
      properties: {
        kind: "address" as const,
        id: p.id,
        title: p.title,
        category: p.category,
        city: p.city,
        address: p.address ?? null,
        regionId: p.regionId,
        regionName: p.regionName ?? "",
        placement: p.placement ?? "inside",
        ...(typeof p.distanceKm === "number" ? { distanceKm: p.distanceKm } : {}),
        color: CATEGORY_ACCENT[p.category] ?? defaultColor,
        href: safeHref(p.href),
      } satisfies PinProperties,
      geometry: {
        type: "Point" as const,
        coordinates: [p.lon!, p.lat!] as [number, number],
      },
    }));

  return { type: "FeatureCollection" as const, features };
}

export function buildOverviewPins(
  cities: readonly CityEntry[],
  pins: readonly MapPinRecord[],
  category: MapCategory = "all",
  defaultColor = "#D4AF37",
  placementFilter: PlacementFilter = "all",
) {
  const geoPins = buildAddressPins(pins, category, placementFilter, defaultColor).features;

  const citySummaryPins = cities
    .map((c) => {
      const src = countsForPlacement(c, placementFilter);
      const total = countForCategory(src, category);
      if (total <= 0 && (category !== "all" || placementFilter !== "all")) return null;
      return {
        type: "Feature" as const,
        properties: {
          kind: "pin" as const,
          id: `city-${c.regionId ?? "co"}-${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
          title: c.name,
          category,
          city: c.name,
          regionId: c.regionId ?? "",
          regionName: c.regionName ?? "",
          color: c.color ?? defaultColor,
          href: null,
          total,
          startups: src.startups,
          investors: src.investors,
          sponsors: src.sponsors,
          ...(src.mentors ? { mentors: src.mentors } : {}),
          resources: src.resources,
          events: src.events,
        } satisfies PinProperties,
        geometry: {
          type: "Point" as const,
          coordinates: [c.lon, c.lat] as [number, number],
        },
      };
    })
    .filter((f): f is NonNullable<typeof f> => f !== null);

  return {
    type: "FeatureCollection" as const,
    features: [...citySummaryPins, ...geoPins],
  };
}

function placementBadge(placement?: PlacementKind, distanceKm?: number, regionName?: string): string {
  if (!placement || placement === "statewide") return "";
  const area = escapeHtml(regionName || "region");
  if (placement === "inside") {
    return `<div style="font-size:11px;color:#5EEAD4;font-weight:600;margin-top:2px;">Core ${area} corridor</div>`;
  }
  if (placement === "surrounding") {
    const miles = typeof distanceKm === "number" && Number.isFinite(distanceKm) ? ` (${(distanceKm * 0.621371).toFixed(1)} mi from core loop)` : "";
    return `<div style="font-size:11px;color:#FDBA74;font-weight:600;margin-top:2px;">Nearby ${area}${miles}</div>`;
  }
  return `<div style="font-size:11px;color:#93C5FD;font-weight:600;margin-top:2px;">Elsewhere in Colorado</div>`;
}

export type PopupProps = Partial<Omit<PillarProperties, "kind"> & Omit<PinProperties, "kind">> & {
  kind?: PillarProperties["kind"] | PinProperties["kind"];
};

export function renderPopupHtml(props: PopupProps, options?: { startupOnly?: boolean }): string {
  const title = escapeHtml(String(props.title ?? props.city ?? "Colorado"));
  const sub = escapeHtml(String(props.regionName || props.city || "Colorado Startups"));
  const safeUrl = safeHref(props.href);
  const link = safeUrl
    ? `<div style="margin-top:8px;"><a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:4px;color:#FDE68A;font-weight:700;text-decoration:underline;">Visit listing ↗</a></div>`
    : "";

  if (typeof props.total === "number") {
    const s = Number(props.startups ?? 0);
    if (options?.startupOnly) {
      return `
        <div style="color:#F8FAFC;font-size:13px;max-width:270px;line-height:1.45;">
          <div style="font-size:11px;letter-spacing:0.04em;text-transform:uppercase;color:#93C5FD;font-weight:700;">${sub}</div>
          <strong style="font-size:15px;color:#FFFFFF;">${title}</strong>
          <div style="margin-top:6px;font-size:12px;color:#CBD5E1;display:flex;flex-wrap:wrap;gap:4px 8px;">
            <span><strong style="color:#FFFFFF;">${s}</strong> ${s === 1 ? "startup" : "startups"}</span>
          </div>
          ${link}
        </div>
      `.trim();
    }
    const inv = Number(props.investors ?? 0);
    const sp = Number(props.sponsors ?? 0);
    const m = Number(props.mentors ?? 0);
    const res = Number(props.resources ?? 0);
    const ev = Number(props.events ?? 0);
    return `
      <div style="color:#F8FAFC;font-size:13px;max-width:270px;line-height:1.45;">
        <div style="font-size:11px;letter-spacing:0.04em;text-transform:uppercase;color:#93C5FD;font-weight:700;">${sub}</div>
        <strong style="font-size:15px;color:#FFFFFF;">${title}</strong>
        <div style="margin-top:6px;font-size:12px;color:#CBD5E1;display:flex;flex-wrap:wrap;gap:4px 8px;">
          <span><strong style="color:#FFFFFF;">${s}</strong> startups</span>
          <span><strong style="color:#FFFFFF;">${inv}</strong> investors</span>
          <span><strong style="color:#FFFFFF;">${sp}</strong> sponsors</span>
          ${m > 0 ? `<span><strong style="color:#FFFFFF;">${m}</strong> mentors</span>` : ""}
          <span><strong style="color:#FFFFFF;">${res}</strong> resources</span>
          <span><strong style="color:#FFFFFF;">${ev}</strong> events</span>
        </div>
        ${link}
      </div>
    `.trim();
  }

  const cat = escapeHtml(String(props.category ?? "record"));
  const addrLine = props.address
    ? `<div style="margin-top:4px;font-size:12px;color:#CBD5E1;">${escapeHtml(String(props.address))}</div>`
    : "";
  const badge = placementBadge(props.placement, props.distanceKm, props.regionName || props.regionId);
  return `
    <div style="color:#F8FAFC;font-size:13px;max-width:270px;line-height:1.45;">
      <div style="font-size:11px;letter-spacing:0.04em;text-transform:uppercase;color:#93C5FD;font-weight:700;">${cat} · ${escapeHtml(String(props.city ?? ""))}</div>
      <strong style="font-size:15px;color:#FFFFFF;">${title}</strong>
      ${addrLine}
      ${badge}
      ${link}
    </div>
  `.trim();
}

export function buildBuildings3DLayerSpec(source = "openmaptiles") {
  return {
    id: BUILDING_LAYER_ID,
    type: "fill-extrusion" as const,
    source,
    "source-layer": "building",
    minzoom: BUILDING_MIN_ZOOM,
    filter: ["!", ["has", "hide_3d"]],
    paint: {
      "fill-extrusion-color": [
        "interpolate",
        ["linear"],
        ["coalesce", ["get", "render_height"], 10],
        0,
        "#E6E2D8",
        18,
        "#D2D8E4",
        45,
        "#9CB0CC",
        110,
        "#6E87AD",
      ],
      "fill-extrusion-height": [
        "interpolate",
        ["linear"],
        ["zoom"],
        BUILDING_MIN_ZOOM,
        0,
        BUILDING_FOCUS_ZOOM,
        ["coalesce", ["get", "render_height"], 10],
      ],
      "fill-extrusion-base": [
        "interpolate",
        ["linear"],
        ["zoom"],
        BUILDING_MIN_ZOOM,
        0,
        BUILDING_FOCUS_ZOOM,
        ["coalesce", ["get", "render_min_height"], 0],
      ],
      "fill-extrusion-opacity": ["interpolate", ["linear"], ["zoom"], BUILDING_MIN_ZOOM, 0, BUILDING_FOCUS_ZOOM, 0.88],
      "fill-extrusion-vertical-gradient": true,
    },
  };
}

export function pickPrimaryCityCenter(cities: readonly CityEntry[]): [number, number] | null {
  let best: CityEntry | null = null;
  let bestScore = -1;
  for (const c of cities) {
    if (!Number.isFinite(c.lon) || !Number.isFinite(c.lat)) continue;
    const total = countForCategory(c, "all");
    const coreBonus = c.isCore !== false ? 0.5 : 0;
    const score = total + coreBonus;
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best ? [best.lon, best.lat] : null;
}

export function dedupePopupFeatures(features: readonly PopupProps[]): PopupProps[] {
  const seen = new Set<string>();
  const out: PopupProps[] = [];
  for (const f of features) {
    const key =
      typeof f.total === "number"
        ? `city:${f.regionId ?? ""}:${f.city ?? ""}`
        : `pin:${f.id ?? ""}:${f.category ?? ""}:${f.title ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
  }
  return out;
}

export function renderPopupStackHtml(
  items: readonly PopupProps[],
  activeIndex = 0,
  options?: { startupOnly?: boolean },
): string {
  if (items.length === 0) return "";
  if (items.length === 1) return renderPopupHtml(items[0]!, options);
  const safeIdx = ((activeIndex % items.length) + items.length) % items.length;
  const body = renderPopupHtml(items[safeIdx]!, options);
  const btnStyle =
    "border:1px solid rgba(255,255,255,0.28);border-radius:6px;background:rgba(255,255,255,0.12);color:#F8FAFC;font-size:11px;font-weight:700;padding:3px 9px;cursor:pointer;";
  return `
    <div>
      ${body}
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid rgba(255,255,255,0.16);display:flex;align-items:center;justify-content:space-between;gap:8px;color:#E2E8F0;font-size:11px;font-weight:600;">
        <button type="button" data-map3d-step="prev" aria-label="Previous overlapping item" style="${btnStyle}">Prev</button>
        <span>${safeIdx + 1} of ${items.length}</span>
        <button type="button" data-map3d-step="next" aria-label="Next overlapping item" style="${btnStyle}">Next</button>
      </div>
    </div>
  `.trim();
}
