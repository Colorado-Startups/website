// Pure RTS/Civ District Command HUD model and camera presets for @cs/webseidon/map.
// Keeps zero DOM/MapLibre dependencies so Node unit tests run fast and offline.
import {
  boundsFromCoords,
  countForCategory,
  type CityDatasetCounts,
  type CityEntry,
  type Map3DPayload,
  type MapCategory,
  type MapPinRecord,
  type PlacementFilter,
  type RegionRing,
} from "./geo.ts";

export type CameraPresetId = "strategic" | "isometric" | "street";

export interface CameraPreset {
  id: CameraPresetId;
  label: string;
  pitch: number;
  bearing: number;
  zoom: number | null;
}

export const CAMERA_PRESETS: readonly CameraPreset[] = [
  { id: "strategic", label: "Strategic", pitch: 0, bearing: 0, zoom: null },
  { id: "isometric", label: "3D Iso", pitch: 58, bearing: -18, zoom: 11.5 },
  { id: "street", label: "Street", pitch: 66, bearing: 14, zoom: 14.5 },
];

export const REGION_SITE_URLS: Readonly<Record<string, string>> = {
  "photon-mountain": "https://photonmountain.co",
  "fusion-canyon": "https://fusioncanyon.co",
  "space-peak": "https://spacepeak.co",
  "genome-basin": "https://genomebasin.co",
  "aero-plateau": "https://aeroplateau.co",
  "therma-mesa": "https://thermamesa.co",
};

export interface DistrictHudTarget {
  kind: "region" | "city";
  id: string;
  label: string;
  color: string;
  total: number;
  center: [number, number];
  bounds?: [[number, number], [number, number]];
  siteUrl?: string;
}

export interface DistrictHudTelemetry extends CityDatasetCounts {
  mentors: number;
  total: number;
  inside: number;
  surrounding: number;
  elsewhere: number;
}

export interface DistrictHudModel {
  mode: "statewide" | "regional";
  activeLabel: string;
  telemetry: DistrictHudTelemetry;
  targets: DistrictHudTarget[];
}

export function computePolygonBounds(ring: RegionRing): [[number, number], [number, number]] {
  const pts = ring.polygons && ring.polygons.length > 0 ? ring.polygons.flat(2) : ring.coordinates.flat();
  return boundsFromCoords(pts);
}

export function boundsCenter(bounds: [[number, number], [number, number]]): [number, number] {
  return [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2];
}

function emptyTelemetry(): DistrictHudTelemetry {
  return {
    startups: 0,
    investors: 0,
    sponsors: 0,
    mentors: 0,
    resources: 0,
    events: 0,
    total: 0,
    inside: 0,
    surrounding: 0,
    elsewhere: 0,
  };
}

const ZERO_CITY_COUNTS: CityDatasetCounts = {
  startups: 0,
  investors: 0,
  sponsors: 0,
  mentors: 0,
  resources: 0,
  events: 0,
};

function countsForPlacement(city: CityEntry, placement: PlacementFilter): CityDatasetCounts {
  if (placement === "inside") return city.insideCounts ?? city;
  if (placement === "surrounding") return city.surroundingCounts ?? ZERO_CITY_COUNTS;
  return city;
}

function addCategoryCounts(target: DistrictHudTelemetry, src: CityDatasetCounts, category: MapCategory): void {
  const pick = (key: keyof CityDatasetCounts) => (category === "all" || category === key ? (src[key] ?? 0) : 0);
  target.startups += pick("startups");
  target.investors += pick("investors");
  target.sponsors += pick("sponsors");
  target.mentors += pick("mentors");
  target.resources += pick("resources");
  target.events += pick("events");
}

function filterMapPins(
  pins: readonly MapPinRecord[],
  category: MapCategory,
  placement: PlacementFilter,
): MapPinRecord[] {
  return pins.filter((p) => {
    if (category !== "all" && p.category !== category) return false;
    if (placement === "inside" && p.placement !== "inside") return false;
    if (placement === "surrounding" && p.placement !== "surrounding") return false;
    return true;
  });
}

export function buildDistrictHudModel(
  payload: Map3DPayload,
  category: MapCategory,
  placement: PlacementFilter,
): DistrictHudModel {
  const pins = filterMapPins(payload.pins, category, placement);
  const useCitySource = payload.cities.length > 0;
  const telemetry = emptyTelemetry();

  if (useCitySource) {
    for (const city of payload.cities) {
      const src = countsForPlacement(city, placement);
      addCategoryCounts(telemetry, src, category);
      if (placement !== "surrounding") {
        telemetry.inside += countForCategory(city.insideCounts ?? city, category);
      }
      if (placement !== "inside") {
        telemetry.surrounding += countForCategory(city.surroundingCounts ?? ZERO_CITY_COUNTS, category);
      }
    }
    for (const pin of pins) {
      if (pin.placement === "inside" || pin.placement === "surrounding") continue;
      telemetry[pin.category] += 1;
      telemetry.elsewhere += 1;
    }
    telemetry.total =
      telemetry.startups +
      telemetry.investors +
      telemetry.sponsors +
      telemetry.mentors +
      telemetry.resources +
      telemetry.events;
  } else {
    for (const pin of pins) {
      telemetry[pin.category] += 1;
      telemetry.total += 1;
      if (pin.placement === "inside") telemetry.inside += 1;
      else if (pin.placement === "surrounding") telemetry.surrounding += 1;
      else telemetry.elsewhere += 1;
    }
  }

  const isStatewide = payload.regions.length > 1;
  const targets: DistrictHudTarget[] = isStatewide
    ? payload.regions.map((region) => {
        const bounds = computePolygonBounds(region);
        const cityTotal = payload.cities
          .filter((c) => c.regionId === region.id)
          .reduce((sum, c) => sum + countForCategory(countsForPlacement(c, placement), category), 0);
        const pinTotal = pins.filter((p) => p.regionId === region.id).length;
        return {
          kind: "region",
          id: region.id,
          label: region.name,
          color: region.color,
          total: useCitySource ? cityTotal : pinTotal,
          bounds,
          center: boundsCenter(bounds),
          siteUrl: REGION_SITE_URLS[region.id],
        };
      })
    : [...payload.cities]
        .map((city) => {
          const cityTotal = countForCategory(countsForPlacement(city, placement), category);
          const pinTotal = pins.filter((p) => p.city.toLowerCase() === city.name.toLowerCase()).length;
          return {
            kind: "city" as const,
            id: city.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
            label: city.name,
            color: city.color || payload.regions[0]?.color || "#0568A4",
            total: useCitySource ? cityTotal : pinTotal,
            center: [city.lon, city.lat] as [number, number],
          };
        })
        .sort((a, b) => b.total - a.total || a.label.localeCompare(b.label))
        .slice(0, 8);

  return {
    mode: isStatewide ? "statewide" : "regional",
    activeLabel: payload.siteName,
    telemetry,
    targets,
  };
}
