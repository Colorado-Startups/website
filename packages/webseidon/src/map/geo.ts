// Pure 3D map geometry, pillar extrusion, address pins, and popup rendering helpers.
// Zero DOM or MapLibre runtime imports so Node unit tests run fast and offline.
import type { PlacementKind } from "./placement.ts";

export const BASE_STYLE = "https://tiles.openfreemap.org/styles/positron";
export const TERRAIN_TILES = ["https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"] as const;
export const TERRAIN_ATTRIBUTION = '<a href="https://mapterhorn.com/attribution">Mapterhorn</a>';

export const FLY_MS = 1400;
export const GLOBE_ZOOM = 1.5;
export const TERRAIN_EXAGGERATION = 1.5;
export const TERRAIN_PITCH = 58;
export const TERRAIN_BEARING = -16;
export const PILLAR_MIN_ZOOM = 11;
export const PILLAR_MIN_HEIGHT_M = 350;
export const PILLAR_MAX_HEIGHT_M = 6000;
export const BUILDING_MIN_ZOOM = 12.5;
export const BUILDING_FOCUS_ZOOM = 13.2;
export const BUILDING_LAYER_ID = "ws-buildings-3d";

export const MAP_LIGHT_SPEC = {
  anchor: "viewport" as const,
  color: "#FFF6E5",
  intensity: 0.42,
  position: [1.3, 225, 36] as [number, number, number],
};

export const MAP_SKY_SPEC = {
  "sky-color": "#7BA8DA",
  "sky-horizon-blend": 0.45,
  "horizon-color": "#F7EFE2",
  "horizon-fog-blend": 0.5,
  "fog-color": "#EFF3F8",
  "fog-ground-blend": 0.45,
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 2, 0.9, 8, 0.55, 13, 0.25],
};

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
    return `<div style="font-size:11px;color:#067272;font-weight:600;margin-top:2px;">Core ${area} corridor</div>`;
  }
  if (placement === "surrounding") {
    const miles = typeof distanceKm === "number" && Number.isFinite(distanceKm) ? ` (${(distanceKm * 0.621371).toFixed(1)} mi from core loop)` : "";
    return `<div style="font-size:11px;color:#9A4901;font-weight:600;margin-top:2px;">Nearby ${area}${miles}</div>`;
  }
  return `<div style="font-size:11px;color:#384C8F;font-weight:600;margin-top:2px;">Elsewhere in Colorado</div>`;
}

export type PopupProps = Partial<Omit<PillarProperties, "kind"> & Omit<PinProperties, "kind">> & {
  kind?: PillarProperties["kind"] | PinProperties["kind"];
};

export function renderPopupHtml(props: PopupProps): string {
  const title = escapeHtml(String(props.title ?? props.city ?? "Colorado"));
  const sub = escapeHtml(String(props.regionName || props.city || "Colorado Startups"));
  const safeUrl = safeHref(props.href);
  const link = safeUrl
    ? `<div style="margin-top:6px;"><a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#0568A4;font-weight:600;">Visit listing</a></div>`
    : "";

  if (typeof props.total === "number") {
    const s = Number(props.startups ?? 0);
    const inv = Number(props.investors ?? 0);
    const sp = Number(props.sponsors ?? 0);
    const m = Number(props.mentors ?? 0);
    const res = Number(props.resources ?? 0);
    const ev = Number(props.events ?? 0);
    return `
      <div style="color:#001970;font-size:13px;max-width:260px;line-height:1.4;">
        <div style="font-size:11px;text-transform:uppercase;color:#384C8F;font-weight:700;">${sub}</div>
        <strong>${title}</strong>
        <div style="margin-top:4px;font-size:12px;">
          ${s} startups · ${inv} investors · ${sp} sponsors<br/>
          ${m > 0 ? `${m} mentors · ` : ""}${res} resources · ${ev} events
        </div>
        ${link}
      </div>
    `.trim();
  }

  const cat = escapeHtml(String(props.category ?? "record"));
  const addrLine = props.address
    ? `<div style="margin-top:3px;font-size:12px;color:#1E293B;">${escapeHtml(String(props.address))}</div>`
    : "";
  const badge = placementBadge(props.placement, props.distanceKm, props.regionName || props.regionId);
  return `
    <div style="color:#001970;font-size:13px;max-width:260px;line-height:1.4;">
      <div style="font-size:11px;text-transform:uppercase;color:#384C8F;font-weight:700;">${cat} · ${escapeHtml(String(props.city ?? ""))}</div>
      <strong>${title}</strong>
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

export function renderPopupStackHtml(items: readonly PopupProps[], activeIndex = 0): string {
  if (items.length === 0) return "";
  if (items.length === 1) return renderPopupHtml(items[0]!);
  const safeIdx = ((activeIndex % items.length) + items.length) % items.length;
  const body = renderPopupHtml(items[safeIdx]!);
  const btnStyle =
    "border:1px solid #C5D0E6;border-radius:4px;background:#FFFDF7;color:#001970;font-size:11px;font-weight:700;padding:2px 8px;cursor:pointer;";
  return `
    <div>
      ${body}
      <div style="margin-top:8px;padding-top:6px;border-top:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;gap:8px;color:#001970;font-size:11px;font-weight:600;">
        <button type="button" data-map3d-step="prev" aria-label="Previous overlapping item" style="${btnStyle}">Prev</button>
        <span>${safeIdx + 1} of ${items.length}</span>
        <button type="button" data-map3d-step="next" aria-label="Next overlapping item" style="${btnStyle}">Next</button>
      </div>
    </div>
  `.trim();
}
