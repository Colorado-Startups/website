// Lazy interactive terrain map for volunteer seat pages (SeatBlock.astro).
// Preserves every seat page rule: zero digits in static markup, zero banned
// words, and zero investor references. Displays pitched Mapterhorn terrain,
// OpenFreeMap Liberty/Satellite drape, sky/fog, glowing zone outline, and peaks.
import type { RegionId } from "@cs/shared";
import {
  BASEMAP_ORDER,
  BASEMAP_STYLES,
  COLORADO_CORRIDORS,
  COLORADO_PEAKS,
  LIGHT_PRESETS,
  SATELLITE_ATTRIBUTION,
  TERRAIN_ATTRIBUTION,
  TERRAIN_TILES,
  VERSATILES_SATELLITE_TILES,
  type BasemapMode,
} from "@cs/webseidon/map";
import type { GeoJSONSourceSpecification, IControl, Map as MlMap, SkySpecification } from "maplibre-gl";

import { COLORADO_BOUNDS, ZONES, zoneBounds } from "../../lib/regions/colorado-geo";
import { REGION_COLORS } from "../../lib/regions/map";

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

async function mountSeatMap(figure: HTMLElement, trigger: HTMLButtonElement): Promise<void> {
  const host = figure.querySelector<HTMLElement>("[data-seat-map-canvas]");
  if (!host) return;
  const regionAttr = figure.dataset.map ?? "all";
  const focusZone = regionAttr === "all" ? undefined : (regionAttr as RegionId);

  trigger.disabled = true;
  trigger.textContent = "Loading terrain map";
  host.hidden = false;

  const [maplibre, { default: workerUrl }, { default: cssUrl }] = await Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
    import("maplibre-gl/dist/maplibre-gl.css?url"),
  ]);
  await loadCssOnce(cssUrl);
  maplibre.setWorkerUrl(workerUrl);

  const bounds = focusZone ? zoneBounds(focusZone) : COLORADO_BOUNDS;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let basemap: BasemapMode = "alpine";

  const map = new maplibre.Map({
    container: host,
    style: BASEMAP_STYLES[basemap].styleUrl,
    bounds,
    fitBoundsOptions: { padding: 28, pitch: 52, bearing: -14 },
    maxPitch: 75,
    cooperativeGestures: true,
    canvasContextAttributes: { antialias: true },
    attributionControl: { compact: true },
  });

  const attach = () => {
    const below = firstSymbol(map);
    const satBelow = firstRoadOrSymbol(map) ?? below;
    const meta = BASEMAP_STYLES[basemap];
    map.setProjection({ type: "globe" });
    const lightPreset = meta.dark ? LIGHT_PRESETS.dusk : LIGHT_PRESETS.day;
    map.setLight(lightPreset.light);
    if (typeof map.setSky === "function") map.setSky(lightPreset.sky as SkySpecification);

    if (meta.satellite) {
      map.addSource("sm-sat", SATELLITE);
      map.addLayer({ id: "sm-sat-layer", type: "raster", source: "sm-sat", paint: { "raster-opacity": 0.94 } }, satBelow);
    }

    map.addSource("sm-terrain", TERRAIN);
    map.setTerrain({ source: "sm-terrain", exaggeration: 1.55 });
    map.addLayer(
      {
        id: "sm-hillshade",
        type: "hillshade",
        source: "sm-terrain",
        paint: {
          "hillshade-exaggeration": 0.5,
          "hillshade-highlight-color": meta.dark ? "#93C5FD" : "#FFF8E7",
          "hillshade-shadow-color": meta.dark ? "#050A1B" : "#1E293B",
        },
      },
      below,
    );

    const zonesGeo = {
      type: "FeatureCollection" as const,
      features: ZONES.features
        .filter((z) => !focusZone || z.id === focusZone)
        .map((z) => ({ ...z, properties: { id: z.id, color: REGION_COLORS[z.id] } })),
    };

    map.addSource("sm-zones", { type: "geojson", data: zonesGeo as unknown as GeoJSONSourceSpecification["data"] });
    map.addLayer(
      { id: "sm-zones-fill", type: "fill", source: "sm-zones", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.2 } },
      below,
    );
    map.addLayer(
      { id: "sm-zones-glow", type: "line", source: "sm-zones", paint: { "line-color": ["get", "color"], "line-width": 10, "line-opacity": 0.4, "line-blur": 5 } },
      below,
    );
    map.addLayer(
      { id: "sm-zones-line", type: "line", source: "sm-zones", paint: { "line-color": ["get", "color"], "line-width": 2.6 } },
      below,
    );

    map.addSource("sm-corridors", { type: "geojson", data: COLORADO_CORRIDORS });
    map.addLayer(
      { id: "sm-corridors-line", type: "line", source: "sm-corridors", paint: { "line-color": ["get", "color"], "line-width": 1.6, "line-opacity": 0.72 } },
      below,
    );

    // Peak names only (no elevation digits).
    const peakNames = {
      type: "FeatureCollection" as const,
      features: COLORADO_PEAKS.features.map((f) => ({
        ...f,
        properties: { name: f.properties.name },
      })),
    };
    map.addSource("sm-peaks", { type: "geojson", data: peakNames });
    map.addLayer({
      id: "sm-peaks-label",
      type: "symbol",
      source: "sm-peaks",
      layout: { "text-font": ["Noto Sans Regular"], "text-field": ["get", "name"], "text-size": 11 },
      paint: {
        "text-color": meta.dark ? "#FDE68A" : "#0F172A",
        "text-halo-color": meta.dark ? "rgba(5,10,27,0.9)" : "rgba(255,255,255,0.92)",
        "text-halo-width": 1.6,
      },
    });
  };

  map.on("style.load", attach);

  const dock: IControl = {
    onAdd: () => {
      const box = document.createElement("div");
      box.className = "maplibregl-ctrl seat-map3d__dock";
      const baseBtn = document.createElement("button");
      baseBtn.type = "button";
      baseBtn.textContent = BASEMAP_STYLES[basemap].label;
      baseBtn.setAttribute("aria-label", "Switch terrain style");
      baseBtn.addEventListener("click", () => {
        basemap = BASEMAP_ORDER[(BASEMAP_ORDER.indexOf(basemap) + 1) % BASEMAP_ORDER.length]!;
        baseBtn.textContent = BASEMAP_STYLES[basemap].label;
        map.setStyle(BASEMAP_STYLES[basemap].styleUrl);
      });
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.textContent = "Reset";
      resetBtn.setAttribute("aria-label", "Reset map view");
      resetBtn.addEventListener("click", () => {
        map.fitBounds(bounds, { padding: 28, pitch: 52, bearing: -14, duration: still ? 0 : 700 });
      });
      box.appendChild(baseBtn);
      box.appendChild(resetBtn);
      return box;
    },
    onRemove: () => {},
  };

  map.addControl(new maplibre.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
  map.addControl(dock, "top-left");

  let loaded = false;
  map.on("error", (ev) => {
    const sid = (ev as { sourceId?: string }).sourceId;
    if (sid === "sm-sat" || sid === "sm-terrain") return;
    console.error("seat terrain map error:", ev.error);
    if (!loaded) {
      map.remove();
      host.hidden = true;
      trigger.disabled = false;
      trigger.textContent = "Try terrain map again";
    }
  });

  map.once("load", () => {
    loaded = true;
    figure.classList.add("is-seat-live");
    trigger.hidden = true;
  });
}

export function initSeatMaps3D(): void {
  if (!document.createElement("canvas").getContext("webgl2")) return;
  for (const figure of document.querySelectorAll<HTMLElement>("figure[data-map]")) {
    const trigger = figure.querySelector<HTMLButtonElement>("[data-seat-map-open]");
    const host = figure.querySelector<HTMLElement>("[data-seat-map-canvas]");
    if (!trigger || !host || trigger.dataset.bound === "true") continue;
    trigger.dataset.bound = "true";
    trigger.hidden = false;
    trigger.addEventListener("click", () => {
      void mountSeatMap(figure, trigger).catch((err) => {
        console.error("Seat terrain map could not load:", err);
        host.hidden = true;
        trigger.disabled = false;
        trigger.textContent = "Try terrain map again";
      });
    });
  }
}
