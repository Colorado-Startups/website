// Lazy 3D city tower map for /leaderboard/ (CityPanel.astro).
// Strictly zero mentions of investment or funding (Decision 17).
// Shows extruded hexagonal Colorado city towers over Mapterhorn 3D terrain,
// OpenFreeMap Liberty/Dark, VersaTiles satellite drape, and glowing sky/fog.
// Clicking any 3D city tower flies into it and selects its matching city chip.
import {
  BASEMAP_ORDER,
  BASEMAP_STYLES,
  buildBuildings3DLayerSpec,
  COLORADO_CORRIDORS,
  COLORADO_PEAKS,
  LIGHT_PRESET_ORDER,
  LIGHT_PRESETS,
  SATELLITE_ATTRIBUTION,
  TERRAIN_ATTRIBUTION,
  TERRAIN_TILES,
  VERSATILES_SATELLITE_TILES,
  type BasemapMode,
  type LightPresetId,
} from "@cs/webseidon/map";
import type { GeoJSONSourceSpecification, IControl, Map as MlMap, SkySpecification } from "maplibre-gl";

import { COLORADO_PLACES } from "../../lib/leaderboard/places";
import { COLORADO, COLORADO_BOUNDS } from "../../lib/regions/colorado-geo";

interface CityTowerEntry {
  city: string;
  count: number;
  lon: number;
  lat: number;
}

const TERRAIN = {
  type: "raster-dem" as const,
  tiles: [...TERRAIN_TILES],
  encoding: "terrarium" as const,
  tileSize: 512,
  maxzoom: 14,
  attribution: TERRAIN_ATTRIBUTION,
};

const SATELLITE = {
  type: "raster" as const,
  tiles: [...VERSATILES_SATELLITE_TILES],
  tileSize: 256,
  maxzoom: 19,
  attribution: SATELLITE_ATTRIBUTION,
};

function hexRing(lon: number, lat: number, radiusM: number): [number, number][] {
  const latD = radiusM / 111_320;
  const lonD = radiusM / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 + Math.PI / 6;
    ring.push([Number((lon + Math.cos(a) * lonD).toFixed(5)), Number((lat + Math.sin(a) * latD).toFixed(5))]);
  }
  ring.push(ring[0]!);
  return ring;
}

function towerColor(count: number, maxCount: number): string {
  const ratio = maxCount > 0 ? count / maxCount : 0;
  if (ratio >= 0.7) return "#D4AF37";
  if (ratio >= 0.35) return "#F59E0B";
  if (ratio >= 0.15) return "#38BDF8";
  return "#0EA5E9";
}

function buildTowerGeo(entries: readonly CityTowerEntry[]) {
  const maxCount = Math.max(1, ...entries.map((e) => e.count));
  return {
    type: "FeatureCollection" as const,
    features: entries.map((e) => ({
      type: "Feature" as const,
      properties: {
        city: e.city,
        count: e.count,
        height: 4500 + Math.round(Math.sqrt(e.count) * 9500),
        color: towerColor(e.count, maxCount),
      },
      geometry: {
        type: "Polygon" as const,
        coordinates: [hexRing(e.lon, e.lat, 5500)],
      },
    })),
  };
}

function buildLabelGeo(entries: readonly CityTowerEntry[]) {
  return {
    type: "FeatureCollection" as const,
    features: entries.map((e) => ({
      type: "Feature" as const,
      properties: { label: `${e.city} (${e.count})`, city: e.city, count: e.count },
      geometry: { type: "Point" as const, coordinates: [e.lon, e.lat] as [number, number] },
    })),
  };
}

function readCitiesFromDom(root: HTMLElement): CityTowerEntry[] {
  const out: CityTowerEntry[] = [];
  for (const btn of root.querySelectorAll<HTMLButtonElement>("[data-city-chips] button[data-city]")) {
    const city = btn.dataset.city ?? "";
    const place = COLORADO_PLACES[city];
    if (!place) continue;
    const match = btn.textContent?.match(/\((\d+)\)\s*$/);
    const count = match ? Number(match[1]) : 1;
    out.push({ city, count, lon: place.lon, lat: place.lat });
  }
  return out;
}

function loadCssOnce(href: string): Promise<void> {
  if (document.querySelector(`link[data-maplibre-css][href="${CSS.escape(href)}"]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
    link.dataset.maplibreCss = "true";
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      reject(new Error(`Failed to load ${href}`));
    };
    document.head.appendChild(link);
  });
}

function firstSymbol(map: MlMap): string | undefined {
  return map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
}

function firstRoadOrSymbol(map: MlMap): string | undefined {
  return map.getStyle().layers?.find(
    (l) => l.type === "symbol" || (l.type === "line" && /road|highway|transport|motorway|trunk|primary/i.test(l.id)),
  )?.id;
}

async function mountLeaderboard3D(host: HTMLElement, root: HTMLElement, trigger: HTMLButtonElement): Promise<void> {
  const entries = readCitiesFromDom(root);
  if (entries.length === 0) return;

  trigger.disabled = true;
  trigger.textContent = "Loading 3D city map";
  host.hidden = false;

  const [maplibre, { default: workerUrl }, { default: cssUrl }] = await Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
    import("maplibre-gl/dist/maplibre-gl.css?url"),
  ]);
  await loadCssOnce(cssUrl);
  maplibre.setWorkerUrl(workerUrl);

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let basemap: BasemapMode = "night";
  let light: LightPresetId = "dusk";

  const map = new maplibre.Map({
    container: host,
    style: BASEMAP_STYLES[basemap].styleUrl,
    bounds: COLORADO_BOUNDS,
    fitBoundsOptions: { padding: 28, pitch: 52, bearing: -14 },
    maxPitch: 75,
    cooperativeGestures: true,
    canvasContextAttributes: { antialias: true },
    attributionControl: { compact: true },
  });

  const applyLight = () => {
    const preset = LIGHT_PRESETS[light];
    map.setLight(preset.light);
    if (typeof map.setSky === "function") map.setSky(preset.sky as SkySpecification);
  };

  const attachLayers = () => {
    const below = firstSymbol(map);
    const satBelow = firstRoadOrSymbol(map) ?? below;
    const meta = BASEMAP_STYLES[basemap];
    map.setProjection({ type: "globe" });
    applyLight();

    if (meta.satellite) {
      map.addSource("lb-sat", SATELLITE);
      map.addLayer({ id: "lb-sat-layer", type: "raster", source: "lb-sat", paint: { "raster-opacity": 0.92 } }, satBelow);
    }

    map.addSource("lb-terrain", TERRAIN);
    map.setTerrain({ source: "lb-terrain", exaggeration: 1.5 });
    map.addLayer(
      {
        id: "lb-hillshade",
        type: "hillshade",
        source: "lb-terrain",
        paint: {
          "hillshade-exaggeration": 0.55,
          "hillshade-highlight-color": meta.dark ? "#93C5FD" : "#FFF8E7",
          "hillshade-shadow-color": meta.dark ? "#050A1B" : "#1E293B",
        },
      },
      below,
    );

    map.addSource("lb-state", { type: "geojson", data: COLORADO as unknown as GeoJSONSourceSpecification["data"] });
    map.addLayer(
      { id: "lb-state-line", type: "line", source: "lb-state", paint: { "line-color": meta.dark ? "rgba(255,255,255,0.45)" : "#001970", "line-width": 1.6 } },
      below,
    );

    map.addSource("lb-corridors", { type: "geojson", data: COLORADO_CORRIDORS });
    map.addLayer(
      { id: "lb-corridors-glow", type: "line", source: "lb-corridors", paint: { "line-color": ["get", "color"], "line-width": 6, "line-opacity": 0.28, "line-blur": 4 } },
      below,
    );
    map.addLayer(
      { id: "lb-corridors-line", type: "line", source: "lb-corridors", paint: { "line-color": ["get", "color"], "line-width": 1.6, "line-opacity": 0.8 } },
      below,
    );

    if (map.getSource("openmaptiles")) {
      const bSpec = buildBuildings3DLayerSpec("openmaptiles");
      bSpec.id = "lb-buildings-3d";
      map.addLayer(bSpec as unknown as Parameters<MlMap["addLayer"]>[0], below);
    }

    map.addSource("lb-peaks", { type: "geojson", data: COLORADO_PEAKS });
    map.addLayer({
      id: "lb-peaks-label",
      type: "symbol",
      source: "lb-peaks",
      maxzoom: 11.5,
      layout: { "text-font": ["Noto Sans Regular"], "text-field": ["get", "label"], "text-size": 10.5 },
      paint: {
        "text-color": meta.dark ? "#FDE68A" : "#0F172A",
        "text-halo-color": meta.dark ? "rgba(5,10,27,0.9)" : "rgba(255,255,255,0.9)",
        "text-halo-width": 1.5,
      },
    });

    map.addSource("lb-towers", { type: "geojson", data: buildTowerGeo(entries) });
    map.addLayer(
      {
        id: "lb-towers-3d",
        type: "fill-extrusion",
        source: "lb-towers",
        paint: {
          "fill-extrusion-color": ["get", "color"],
          "fill-extrusion-height": ["get", "height"],
          "fill-extrusion-base": 0,
          "fill-extrusion-opacity": 0.9,
          "fill-extrusion-vertical-gradient": true,
        },
      },
      below,
    );

    map.addSource("lb-labels", { type: "geojson", data: buildLabelGeo(entries) });
    map.addLayer({
      id: "lb-labels-sym",
      type: "symbol",
      source: "lb-labels",
      layout: { "text-font": ["Noto Sans Regular"], "text-field": ["get", "label"], "text-size": 11, "text-offset": [0, -0.4], "text-allow-overlap": false },
      paint: {
        "text-color": meta.dark ? "#FFFFFF" : "#001970",
        "text-halo-color": meta.dark ? "rgba(5,10,27,0.92)" : "rgba(255,255,255,0.92)",
        "text-halo-width": 1.8,
      },
    });
  };

  map.on("style.load", attachLayers);

  const dock: IControl = {
    onAdd: () => {
      const box = document.createElement("div");
      box.className = "maplibregl-ctrl lb-map3d__dock";
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", "City map style controls");

      const mk = (label: string, text: string, fn: () => void) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = text;
        b.setAttribute("aria-label", label);
        b.addEventListener("click", fn);
        return b;
      };

      const baseBtn = mk("Cycle basemap: Night, Alpine, Satellite", BASEMAP_STYLES[basemap].label, () => {
        basemap = BASEMAP_ORDER[(BASEMAP_ORDER.indexOf(basemap) + 1) % BASEMAP_ORDER.length]!;
        baseBtn.textContent = BASEMAP_STYLES[basemap].label;
        if (basemap === "night") light = "dusk";
        else if (basemap === "alpine") light = "day";
        lightBtn.textContent = LIGHT_PRESETS[light].label;
        map.setStyle(BASEMAP_STYLES[basemap].styleUrl);
      });

      const lightBtn = mk("Cycle sun lighting", LIGHT_PRESETS[light].label, () => {
        light = LIGHT_PRESET_ORDER[(LIGHT_PRESET_ORDER.indexOf(light) + 1) % LIGHT_PRESET_ORDER.length]!;
        lightBtn.textContent = LIGHT_PRESETS[light].label;
        applyLight();
      });

      const resetBtn = mk("Reset 3D city view", "Reset", () => {
        map.fitBounds(COLORADO_BOUNDS, { padding: 28, pitch: 52, bearing: -14, duration: still ? 0 : 700 });
      });

      box.appendChild(baseBtn);
      box.appendChild(lightBtn);
      box.appendChild(resetBtn);
      return box;
    },
    onRemove: () => {},
  };

  map.addControl(new maplibre.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
  map.addControl(dock, "top-left");

  map.on("click", "lb-towers-3d", (e) => {
    const city = e.features?.[0]?.properties?.city as string | undefined;
    if (!city) return;
    const place = COLORADO_PLACES[city];
    if (place) {
      map.flyTo({ center: [place.lon, place.lat], zoom: 11.2, pitch: 58, bearing: -16, duration: still ? 0 : 850 });
    }
    const chip = root.querySelector<HTMLButtonElement>(`[data-city-chips] button[data-city="${CSS.escape(city)}"]`);
    chip?.click();
  });
  map.on("mouseenter", "lb-towers-3d", () => {
    map.getCanvas().style.cursor = "pointer";
  });
  map.on("mouseleave", "lb-towers-3d", () => {
    map.getCanvas().style.cursor = "";
  });

  let loaded = false;
  map.on("error", (ev) => {
    const sid = (ev as { sourceId?: string }).sourceId;
    if (sid === "lb-sat" || sid === "lb-terrain") return;
    console.error("leaderboard 3D map error:", ev.error);
    if (!loaded) {
      map.remove();
      host.hidden = true;
      trigger.disabled = false;
      trigger.textContent = "Try 3D city map again";
    }
  });

  map.once("load", () => {
    loaded = true;
    host.dataset.state = "open";
    trigger.hidden = true;
  });
}

export function initLeaderboardCityMap3D(): void {
  if (!document.createElement("canvas").getContext("webgl2")) return;
  for (const trigger of document.querySelectorAll<HTMLButtonElement>("[data-lb-map3d-open]")) {
    const wrap = trigger.closest<HTMLElement>("[data-lb-map3d-wrap]");
    const host = wrap?.querySelector<HTMLElement>("[data-lb-map3d-canvas]");
    const scope = trigger.closest("figure") ?? document.body;
    if (!host || trigger.dataset.bound === "true") continue;
    trigger.dataset.bound = "true";
    trigger.hidden = false;
    trigger.addEventListener("click", () => {
      void mountLeaderboard3D(host, scope, trigger).catch((err) => {
        console.error("Could not start leaderboard 3D city map:", err);
        trigger.disabled = false;
        trigger.textContent = "Try 3D city map again";
        host.hidden = true;
      });
    });
  }
}
