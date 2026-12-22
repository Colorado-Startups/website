// The live 3D layer of ColoradoMap: MapLibre GL JS 6 over OpenFreeMap Liberty/Dark,
// Mapterhorn 3D terrain, VersaTiles WebP satellite drape, atmospheric sky/fog,
// Day/Golden/Dusk sun lighting, glowing Colorado innovation corridors, 14er peaks,
// 3D buildings, and smooth Orbit rotation.
//
// - Loads only when a visitor presses "Explore the live map (3D)": zero up-front
//   MapLibre weight on the homepage or region pages (<= 75 KB gzip JS budget).
// - Strict 'self' CSP: same-origin module worker URL + CORS-open tile hosts.
// - cooperativeGestures: page scrolls smoothly past the map; pinch/ctrl zooms.
// - Preserves E2E contract: .is-live on load, data-map="idle" on idle, 7 HTML zone
//   labels on statewide maps and 0 on single-zone maps.
import type { RegionId } from "@cs/shared";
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
import type {
  ExpressionSpecification,
  GeoJSONSourceSpecification,
  IControl,
  Map as MlMap,
  RasterDEMSourceSpecification,
  SkySpecification,
} from "maplibre-gl";

import { COLORADO, COLORADO_BOUNDS, DIM, ZONES, zoneBounds, zoneLabelPoint } from "../../lib/regions/colorado-geo";
import { REGION_TOKENS } from "../../lib/regions/map";

const TERRAIN: RasterDEMSourceSpecification = {
  type: "raster-dem",
  tiles: [...TERRAIN_TILES],
  encoding: "terrarium",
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

const TERRAIN_EXAGGERATION = 1.55;

export function initialFitBounds(zone: RegionId | undefined) {
  return zone ? zoneBounds(zone) : COLORADO_BOUNDS;
}

export function tiltedFitBoundsOptions(
  zone: RegionId | undefined,
  still: boolean,
  duration?: number,
): { padding: number; pitch: number; bearing: number; duration?: number } {
  return {
    padding: zone ? 32 : 20,
    pitch: zone ? 46 : 40,
    bearing: zone ? -14 : -10,
    ...(still ? { duration: 0 } : duration !== undefined ? { duration } : {}),
  };
}
const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The first symbol layer of the base style, so overlays draw below place names. */
function firstSymbolId(map: MlMap): string | undefined {
  return map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
}

function firstRoadOrSymbolId(map: MlMap): string | undefined {
  return map.getStyle().layers?.find(
    (l) =>
      l.type === "symbol" ||
      (l.type === "line" && /road|highway|transport|motorway|trunk|primary|rail/i.test(l.id)),
  )?.id;
}

/** A zone paint value: `on` for the focused zone, or every zone statewide; `off` for a dimmed one. */
function byFocus(zone: RegionId | undefined, on: number, off: number): number | ExpressionSpecification {
  return zone ? ["case", ["==", ["get", "id"], zone], on, off] : on;
}

const ZONE_DASHES: ReadonlyArray<{ id: RegionId; dash?: number[] }> = [
  { id: "photon-mountain" },
  { id: "fusion-canyon", dash: [8, 4] },
  { id: "space-peak", dash: [2, 3] },
  { id: "therma-caldera", dash: [12, 4] },
  { id: "helios-mesa", dash: [4, 4] },
  { id: "aero-plateau", dash: [8, 3, 2, 3] },
  { id: "genome-basin", dash: [8, 3, 2, 3, 2, 3] },
];

interface LiveState {
  basemap: BasemapMode;
  light: LightPresetId;
  terrainOn: boolean;
  orbiting: boolean;
  initialIdle: boolean;
}

function enableTerrain3D(map: MlMap): void {
  if (!map.getSource("cs-terrain-3d")) map.addSource("cs-terrain-3d", TERRAIN);
  if (!map.getTerrain()) map.setTerrain({ source: "cs-terrain-3d", exaggeration: TERRAIN_EXAGGERATION });
}

function applyLight(map: MlMap, lightId: LightPresetId): void {
  const preset = LIGHT_PRESETS[lightId];
  map.setLight(preset.light);
  if (typeof map.setSky === "function") {
    map.setSky(preset.sky as SkySpecification);
  }
}

function addOverlay(map: MlMap, zone: RegionId | undefined, state: LiveState) {
  if (map.getSource("cs-zones")) return;
  const below = firstSymbolId(map);
  const satBelow = firstRoadOrSymbolId(map) ?? below;
  const meta = BASEMAP_STYLES[state.basemap];

  if (state.initialIdle) {
    map.setProjection({ type: "globe" });
  }
  applyLight(map, state.light);

  if (meta.satellite) {
    map.addSource("cs-satellite", SATELLITE);
    map.addLayer(
      {
        id: "cs-satellite-layer",
        type: "raster",
        source: "cs-satellite",
        paint: { "raster-opacity": 0.94, "raster-contrast": 0.08, "raster-saturation": 0.08 },
      },
      satBelow,
    );
  }

  const zones = {
    type: "FeatureCollection" as const,
    features: ZONES.features.map((z) => ({ ...z, properties: { id: z.id, color: token(REGION_TOKENS[z.id]) } })),
  };
  const cities = {
    type: "FeatureCollection" as const,
    features: ZONES.features
      .filter((z) => !zone || z.id === zone)
      .flatMap((z) =>
        z.properties.cityPoints.map((c) => ({
          type: "Feature" as const,
          properties: { name: c.name },
          geometry: { type: "Point" as const, coordinates: [c.lon, c.lat] },
        })),
      ),
  };

  map.addSource("cs-terrain", TERRAIN);
  map.addSource("cs-state", { type: "geojson", data: COLORADO as unknown as GeoJSONSourceSpecification["data"] });
  map.addSource("cs-zones", { type: "geojson", data: zones as unknown as GeoJSONSourceSpecification["data"] });
  map.addSource("cs-cities", { type: "geojson", data: cities });
  map.addSource("cs-corridors", { type: "geojson", data: COLORADO_CORRIDORS });
  map.addSource("cs-peaks", { type: "geojson", data: COLORADO_PEAKS });

  map.addLayer(
    {
      id: "cs-relief",
      type: "hillshade",
      source: "cs-terrain",
      paint: {
        "hillshade-exaggeration": meta.dark ? 0.56 : 0.45,
        "hillshade-shadow-color": meta.dark ? "#050A1B" : token("--c-text-dim"),
        "hillshade-highlight-color": meta.dark ? "#93C5FD" : "#ffffff",
        "hillshade-accent-color": meta.dark ? "#1E3A8A" : token("--c-text-dim"),
      },
    },
    below,
  );

  if (state.terrainOn && state.initialIdle) {
    enableTerrain3D(map);
  }

  map.addLayer(
    { id: "cs-state-line", type: "line", source: "cs-state", paint: { "line-color": meta.dark ? "rgba(255,255,255,0.45)" : token("--c-border"), "line-width": 1.6 } },
    below,
  );

  // Innovation corridor ribbons (I-25, US-36, I-70).
  map.addLayer(
    {
      id: "cs-corridors-glow",
      type: "line",
      source: "cs-corridors",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 6, "line-opacity": meta.dark ? 0.34 : 0.2, "line-blur": 4 },
    },
    below,
  );
  map.addLayer(
    {
      id: "cs-corridors-line",
      type: "line",
      source: "cs-corridors",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": ["get", "color"], "line-width": 1.6, "line-opacity": meta.dark ? 0.85 : 0.7 },
    },
    below,
  );

  map.addLayer(
    { id: "cs-zones-fill", type: "fill", source: "cs-zones", paint: { "fill-color": ["get", "color"], "fill-opacity": byFocus(zone, meta.dark ? 0.22 : 0.18, DIM.fill) } },
    below,
  );
  const round = { "line-join": "round", "line-cap": "round" } as const;
  map.addLayer(
    {
      id: "cs-zones-glow",
      type: "line",
      source: "cs-zones",
      layout: round,
      paint: { "line-color": ["get", "color"], "line-width": zone ? 14 : 10, "line-blur": 6, "line-opacity": byFocus(zone, meta.dark ? 0.56 : 0.45, 0) },
    },
    below,
  );
  map.addLayer(
    {
      id: "cs-zones-casing",
      type: "line",
      source: "cs-zones",
      layout: round,
      paint: { "line-color": meta.dark ? "#0F172A" : token("--c-text"), "line-width": zone ? 5.5 : 4.5, "line-opacity": byFocus(zone, 0.7, 0) },
    },
    below,
  );
  for (const { id, dash } of ZONE_DASHES) {
    map.addLayer(
      {
        id: `cs-zones-line-${id}`,
        type: "line",
        source: "cs-zones",
        filter: ["==", ["get", "id"], id],
        layout: round,
        paint: {
          "line-color": ["get", "color"],
          "line-width": byFocus(zone, zone ? 3.2 : 2.6, 1.5),
          "line-opacity": byFocus(zone, 1, DIM.line),
          ...(dash ? { "line-dasharray": dash } : {}),
        },
      },
      below,
    );
  }

  if (map.getSource("openmaptiles")) {
    const bSpec = buildBuildings3DLayerSpec("openmaptiles");
    bSpec.id = "cs-buildings-3d";
    if (meta.dark) {
      bSpec.paint["fill-extrusion-color"] = [
        "interpolate",
        ["linear"],
        ["coalesce", ["get", "render_height"], 10],
        0,
        "#1E293B",
        18,
        "#2A3D66",
        45,
        "#3B5BA5",
        110,
        "#60A5FA",
      ] as typeof bSpec.paint["fill-extrusion-color"];
    }
    map.addLayer(bSpec as unknown as Parameters<MlMap["addLayer"]>[0], below);
  }

  map.addLayer({
    id: "cs-peaks-label",
    type: "symbol",
    source: "cs-peaks",
    maxzoom: 12,
    layout: { "text-font": ["Noto Sans Regular"], "text-field": ["get", "label"], "text-size": 11, "text-anchor": "center" },
    paint: {
      "text-color": meta.dark ? "#FDE68A" : "#0F172A",
      "text-halo-color": meta.dark ? "rgba(5,10,27,0.9)" : "rgba(255,255,255,0.9)",
      "text-halo-width": 1.6,
    },
  });

  map.addLayer({
    id: "cs-cities-halo",
    type: "circle",
    source: "cs-cities",
    paint: { "circle-radius": 8, "circle-color": meta.dark ? "#60A5FA" : token("--c-accent"), "circle-opacity": 0.25, "circle-blur": 0.6 },
  });
  map.addLayer({
    id: "cs-cities",
    type: "circle",
    source: "cs-cities",
    paint: {
      "circle-radius": 4.2,
      "circle-color": meta.dark ? "#FDE68A" : token("--c-text"),
      "circle-stroke-color": meta.dark ? "#0F172A" : token("--c-ground"),
      "circle-stroke-width": 1.6,
    },
  });
}

function makeDockControl(
  map: MlMap,
  zone: RegionId | undefined,
  state: LiveState,
  still: boolean,
  startOrbit: () => void,
  stopOrbit: () => void,
): IControl {
  const dock = document.createElement("div");
  dock.className = "maplibregl-ctrl colorado-map__dock";
  dock.setAttribute("role", "group");
  dock.setAttribute("aria-label", "3D map style and camera controls");

  const mk = (label: string, text: string, onClick: () => void) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.title = label;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      onClick();
    });
    return b;
  };

  const baseBtn = mk("Cycle basemap: Alpine, Satellite, Night", BASEMAP_STYLES[state.basemap].label, () => {
    const next = BASEMAP_ORDER[(BASEMAP_ORDER.indexOf(state.basemap) + 1) % BASEMAP_ORDER.length]!;
    state.basemap = next;
    baseBtn.textContent = BASEMAP_STYLES[next].label;
    if (next === "night" && state.light === "day") {
      state.light = "dusk";
      lightBtn.textContent = LIGHT_PRESETS[state.light].label;
    } else if (next === "alpine" && state.light === "dusk") {
      state.light = "day";
      lightBtn.textContent = LIGHT_PRESETS[state.light].label;
    }
    map.setStyle(BASEMAP_STYLES[next].styleUrl);
  });

  const lightBtn = mk("Cycle sun lighting: Day, Golden Hour, Dusk", LIGHT_PRESETS[state.light].label, () => {
    const next = LIGHT_PRESET_ORDER[(LIGHT_PRESET_ORDER.indexOf(state.light) + 1) % LIGHT_PRESET_ORDER.length]!;
    state.light = next;
    lightBtn.textContent = LIGHT_PRESETS[next].label;
    applyLight(map, next);
  });

  const t3dBtn = mk("Toggle 3D terrain relief", "3D", () => {
    stopOrbit();
    state.terrainOn = !state.terrainOn;
    t3dBtn.setAttribute("aria-pressed", String(state.terrainOn));
    if (state.terrainOn) {
      map.setProjection({ type: "globe" });
      enableTerrain3D(map);
      map.easeTo({ pitch: zone ? 46 : 40, bearing: zone ? -14 : -10, ...(still ? { duration: 0 } : {}) });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, ...(still ? { duration: 0 } : {}) });
    }
  });
  t3dBtn.setAttribute("aria-pressed", String(state.terrainOn));

  const orbitBtn = mk("Toggle smooth camera orbit", "Orbit", () => {
    if (state.orbiting) {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
    } else {
      startOrbit();
      orbitBtn.setAttribute("aria-pressed", "true");
    }
  });
  orbitBtn.setAttribute("aria-pressed", "false");

  const resetBtn = mk("Reset 3D camera", "Reset", () => {
    stopOrbit();
    orbitBtn.setAttribute("aria-pressed", "false");
    state.terrainOn = true;
    t3dBtn.setAttribute("aria-pressed", "true");
    map.setProjection({ type: "globe" });
    enableTerrain3D(map);
    map.fitBounds(initialFitBounds(zone), tiltedFitBoundsOptions(zone, still));
  });

  map.on("dragstart", () => {
    if (state.orbiting) {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
    }
  });

  dock.appendChild(baseBtn);
  dock.appendChild(lightBtn);
  dock.appendChild(t3dBtn);
  dock.appendChild(orbitBtn);
  dock.appendChild(resetBtn);
  return { onAdd: () => dock, onRemove: () => dock.remove() };
}

/** MapLibre needs WebGL2; without it the drawing stays, and nothing downloads. */
const hasWebGl2 = () => Boolean(document.createElement("canvas").getContext("webgl2"));

const mapStylesheetPromises = new Map<string, Promise<void>>();

function loadStylesheet(href: string): Promise<void> {
  const existing = mapStylesheetPromises.get(href);
  if (existing) return existing;
  if (document.querySelector(`link[data-maplibre-css][href="${CSS.escape(href)}"]`)) {
    return Promise.resolve();
  }
  const pending = new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.maplibreCss = "true";
    link.onload = () => resolve();
    link.onerror = () => {
      link.remove();
      mapStylesheetPromises.delete(href);
      reject(new Error(`Failed to load ${href}`));
    };
    document.head.appendChild(link);
  });
  mapStylesheetPromises.set(href, pending);
  return pending;
}

async function mount(figure: HTMLElement) {
  const host = figure.querySelector<HTMLElement>("[data-map-canvas]");
  if (!host || !hasWebGl2()) return;
  figure.dataset.map = "loading";
  const [maplibregl, { default: workerUrl }, { default: mapCssUrl }] = await Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
    import("maplibre-gl/dist/maplibre-gl.css?url"),
  ]);
  await loadStylesheet(mapCssUrl);
  maplibregl.setWorkerUrl(workerUrl);

  const zone = figure.dataset.zone as RegionId | undefined;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const state: LiveState = {
    basemap: "alpine",
    light: "day",
    terrainOn: true,
    orbiting: false,
    initialIdle: false,
  };

  const map = new maplibregl.Map({
    container: host,
    style: BASEMAP_STYLES[state.basemap].styleUrl,
    bounds: initialFitBounds(zone),
    fitBoundsOptions: {
      padding: zone ? 32 : 20,
      pitch: 0,
      bearing: 0,
    },
    maxPitch: 75,
    cooperativeGestures: true,
    attributionControl: { compact: true },
    dragRotate: true,
    pitchWithRotate: true,
    touchPitch: true,
    canvasContextAttributes: { antialias: true },
  });

  let orbitRaf = 0;
  let removed = false;
  const stopOrbit = () => {
    state.orbiting = false;
    if (orbitRaf) {
      cancelAnimationFrame(orbitRaf);
      orbitRaf = 0;
    }
    host
      .querySelector<HTMLButtonElement>('.colorado-map__dock button[aria-label="Toggle smooth camera orbit"]')
      ?.setAttribute("aria-pressed", "false");
  };
  const startOrbit = () => {
    if (still) return;
    stopOrbit();
    state.orbiting = true;
    const step = () => {
      if (!state.orbiting) return;
      map.rotateTo((map.getBearing() + 0.14) % 360, { duration: 0 });
      orbitRaf = requestAnimationFrame(step);
    };
    orbitRaf = requestAnimationFrame(step);
  };

  map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
  map.addControl(makeDockControl(map, zone, state, still, startOrbit, stopOrbit), "top-left");
  map.on("zoomstart", () => {
    if (state.orbiting) stopOrbit();
  });
  host.addEventListener("click", (ev) => {
    if (
      state.orbiting &&
      (ev.target as HTMLElement | null)?.closest(".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out, .maplibregl-ctrl-compass")
    ) {
      stopOrbit();
    }
  });
  map.getCanvas().setAttribute("aria-label", host.dataset.label ?? "Map of Colorado");
  map.on("style.load", () => addOverlay(map, zone, state));

  // Click any region polygon on the statewide 3D map to swoop smoothly into it.
  if (!zone) {
    map.on("click", "cs-zones-fill", (e) => {
      const id = e.features?.[0]?.properties?.id as RegionId | undefined;
      if (!id) return;
      stopOrbit();
      map.fitBounds(zoneBounds(id), { padding: 36, pitch: 54, bearing: -14, duration: still ? 0 : 850 });
    });
    map.on("mouseenter", "cs-zones-fill", () => {
      map.getCanvas().style.cursor = "pointer";
    });
    map.on("mouseleave", "cs-zones-fill", () => {
      map.getCanvas().style.cursor = "";
    });
  }

  // The zone names are HTML, in the site's own type, and survive a style swap.
  // Statewide maps carry 7 labels; single-zone maps carry 0 (basemap names towns).
  const west = host.clientWidth < 480;
  const wideLivePlacement: Partial<Record<RegionId, { side: "east" | "west"; anchor: "left" | "right"; offset: [number, number] }>> = {
    "photon-mountain": { side: "west", anchor: "right", offset: [-6, 0] },
    "genome-basin": { side: "east", anchor: "left", offset: [6, -16] },
    "aero-plateau": { side: "east", anchor: "left", offset: [6, 12] },
  };
  const phoneLivePlacement: Partial<Record<RegionId, { side: "east" | "west"; anchor: "left" | "right"; offset: [number, number] }>> = {
    "fusion-canyon": { side: "west", anchor: "right", offset: [-6, -2] },
    "photon-mountain": { side: "west", anchor: "right", offset: [-6, -10] },
    "genome-basin": { side: "west", anchor: "right", offset: [-12, 10] },
    "aero-plateau": { side: "west", anchor: "right", offset: [-18, 30] },
    "space-peak": { side: "west", anchor: "right", offset: [-6, 12] },
    "therma-caldera": { side: "east", anchor: "left", offset: [6, 0] },
    "helios-mesa": { side: "east", anchor: "left", offset: [6, 0] },
  };
  for (const z of zone ? [] : ZONES.features) {
    const el = document.createElement("span");
    el.className = "colorado-map__label";
    el.textContent = z.properties.name;
    const p = west
      ? (phoneLivePlacement[z.id] ?? { side: "west" as const, anchor: "right" as const, offset: [-4, 0] as [number, number] })
      : (wideLivePlacement[z.id] ?? { side: "east" as const, anchor: "left" as const, offset: [6, 0] as [number, number] });
    new maplibregl.Marker({ element: el, anchor: p.anchor, offset: p.offset }).setLngLat(zoneLabelPoint(z, p.side)).addTo(map);
  }

  map.once("idle", () => {
    figure.dataset.map = "idle";
    state.initialIdle = true;
    if (state.terrainOn && !removed) {
      requestAnimationFrame(() => {
        if (removed || !state.terrainOn) return;
        map.setProjection({ type: "globe" });
        enableTerrain3D(map);
        map.fitBounds(initialFitBounds(zone), tiltedFitBoundsOptions(zone, still, 750));
      });
    }
  });

  try {
    await new Promise<void>((resolve, reject) => {
      map.once("load", () => resolve());
      map.on("error", (e) => {
        const sid = (e as { sourceId?: string }).sourceId;
        if (sid === "cs-satellite" || sid === "cs-terrain" || sid === "cs-terrain-3d") return;
        reject(e.error ?? new Error("the live map did not load"));
      });
    });
  } catch (err) {
    removed = true;
    stopOrbit();
    map.remove();
    throw err;
  }
  figure.classList.add("is-live");
}

/**
 * Arms every ColoradoMap's "Explore the live map (3D)" button. The drawing is the
 * map until a visitor presses it; then MapLibre 3D loads and takes over. Hovering
 * the button warms up the connection to the tile hosts.
 */
export function mountColoradoMaps() {
  if (!hasWebGl2()) return;
  for (const figure of document.querySelectorAll<HTMLElement>("[data-colorado-map]")) {
    const open = figure.querySelector<HTMLButtonElement>("[data-map-open]");
    if (!open || open.dataset.bound === "true") continue;
    open.dataset.bound = "true";
    open.hidden = false;
    open.addEventListener(
      "pointerenter",
      () => {
        for (const href of ["https://tiles.openfreemap.org", "https://tiles.mapterhorn.com", "https://tiles.versatiles.org"]) {
          const link = document.createElement("link");
          link.rel = "preconnect";
          link.href = href;
          document.head.appendChild(link);
        }
      },
      { once: true },
    );
    open.addEventListener("click", () => {
      open.disabled = true;
      open.textContent = "Loading the 3D map";
      mount(figure)
        .then(() => (open.hidden = true))
        .catch((err: unknown) => {
          console.error("The live map did not load:", err);
          figure.dataset.map = "failed";
          open.disabled = false;
          open.textContent = "Try the live map again";
        });
    });
  }
}
