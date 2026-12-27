// Lazy-loaded 3D interactive MapLibre engine for @cs/webseidon/map.
// Synthesizes the best patterns from our 3D map research on a $0 open-source stack:
// - MapLibre sky/fog + Mapterhorn 1.6x 3D terrain + OpenFreeMap Liberty/Dark
// - VersaTiles WebP satellite drape beneath vector roads/labels
// - Make with MapLibre Globe + Day/Golden/Dusk sun lighting cycle
// - Mini Tokyo 3D glowing innovation corridors, vertical dock, and dark-glass cards
// - deck.gl-style extruded city pillars with glow rings and curved Ecosystem Flow arcs
// Stays 0 KB in the initial bundle until mounted, keeping strict 'self' CSP.
import type { GeoJSONSource, IControl, Map as MapLibreMap, Popup as MapLibrePopup, SkySpecification } from "maplibre-gl";

import {
  BASEMAP_ORDER,
  BASEMAP_STYLES,
  boundsFromCoords,
  buildAddressPins,
  buildBuildings3DLayerSpec,
  buildCityPillars,
  buildEcosystemArcs,
  buildOverviewPins,
  BUILDING_FOCUS_ZOOM,
  COLORADO_CORRIDORS,
  COLORADO_PEAKS,
  dedupePopupFeatures,
  firstSymbolLayerId,
  FLY_MS,
  GLOBE_ZOOM,
  LIGHT_PRESET_ORDER,
  LIGHT_PRESETS,
  PILLAR_MIN_ZOOM,
  pickPrimaryCityCenter,
  renderPopupStackHtml,
  SATELLITE_ATTRIBUTION,
  TERRAIN_ATTRIBUTION,
  TERRAIN_BEARING,
  TERRAIN_EXAGGERATION,
  TERRAIN_PITCH,
  TERRAIN_TILES,
  VERSATILES_SATELLITE_TILES,
  type BasemapMode,
  type LightPresetId,
  type Map3DPayload,
  type MapCategory,
  type PlacementFilter,
  type PopupProps,
} from "./geo.ts";
import { buildDistrictHudModel, CAMERA_PRESETS, type CameraPreset, type DistrictHudTarget } from "./hud.ts";

const WAIT_MS = 22_000;
const RELIEF_SOURCE = "ws-terrain-hillshade";
const RELIEF_3D_SOURCE = "ws-terrain-3d";
const SATELLITE_SOURCE = "ws-versatiles-satellite";

const TERRAIN_SPEC = {
  type: "raster-dem" as const,
  tiles: [...TERRAIN_TILES],
  encoding: "terrarium" as const,
  tileSize: 512,
  maxzoom: 14,
  attribution: TERRAIN_ATTRIBUTION,
};

const SATELLITE_SPEC = {
  type: "raster" as const,
  tiles: [...VERSATILES_SATELLITE_TILES],
  tileSize: 256,
  maxzoom: 19,
  attribution: SATELLITE_ATTRIBUTION,
};

interface MapRuntimeState {
  basemap: BasemapMode;
  light: LightPresetId;
  category: MapCategory;
  placement: PlacementFilter;
  showFlows: boolean;
  orbiting: boolean;
  terrainOn: boolean;
}

function ensureStylesheet(doc: Document, href: string): Promise<void> {
  const existing = doc.head.querySelector<HTMLLinkElement>(`link[rel="stylesheet"][href="${CSS.escape(href)}"]`);
  if (existing?.sheet) return Promise.resolve();
  existing?.remove();
  return new Promise((resolve, reject) => {
    const link = Object.assign(doc.createElement("link"), { rel: "stylesheet", href });
    link.addEventListener("load", () => resolve());
    link.addEventListener("error", () => {
      link.remove();
      reject(new Error(`Failed to load ${href}`));
    });
    doc.head.append(link);
  });
}

function firstRoadOrSymbolLayerId(layers: readonly { id: string; type: string }[] | undefined): string | undefined {
  return layers?.find(
    (l) =>
      l.type === "symbol" ||
      (l.type === "line" && /road|highway|transport|motorway|trunk|primary|rail/i.test(l.id)),
  )?.id;
}

function enableTerrain3D(map: MapLibreMap): void {
  if (!map.getSource(RELIEF_3D_SOURCE)) {
    map.addSource(RELIEF_3D_SOURCE, { ...TERRAIN_SPEC });
  }
  if (!map.getTerrain()) {
    map.setTerrain({ source: RELIEF_3D_SOURCE, exaggeration: TERRAIN_EXAGGERATION });
  }
}

function applyLighting(map: MapLibreMap, lightId: LightPresetId): void {
  const preset = LIGHT_PRESETS[lightId];
  map.setLight(preset.light);
  if (typeof map.setSky === "function") {
    map.setSky(preset.sky as SkySpecification);
  }
}

function attachBest3DLayers(
  map: MapLibreMap,
  payload: Map3DPayload,
  state: MapRuntimeState,
  frame: HTMLElement,
): void {
  const layers = map.getStyle().layers;
  const below = firstSymbolLayerId(layers);
  const satBelow = firstRoadOrSymbolLayerId(layers) ?? below;
  const basemapMeta = BASEMAP_STYLES[state.basemap];

  map.setProjection({ type: "globe" });
  applyLighting(map, state.light);

  if (basemapMeta.satellite && !map.getSource(SATELLITE_SOURCE)) {
    map.addSource(SATELLITE_SOURCE, { ...SATELLITE_SPEC });
    map.addLayer(
      {
        id: "ws-satellite-layer",
        type: "raster",
        source: SATELLITE_SOURCE,
        paint: {
          "raster-opacity": 0.94,
          "raster-saturation": 0.08,
          "raster-contrast": 0.08,
        },
      },
      satBelow,
    );
  }

  if (!map.getSource(RELIEF_SOURCE)) {
    map.addSource(RELIEF_SOURCE, { ...TERRAIN_SPEC });
  }
  if (!map.getLayer("ws-hillshade")) {
    map.addLayer(
      {
        id: "ws-hillshade",
        type: "hillshade",
        source: RELIEF_SOURCE,
        paint: {
          "hillshade-exaggeration": basemapMeta.dark ? 0.58 : 0.46,
          "hillshade-highlight-color": basemapMeta.dark ? "#93C5FD" : "#FFF8E7",
          "hillshade-shadow-color": basemapMeta.dark ? "#050A1B" : "#223659",
          "hillshade-accent-color": basemapMeta.dark ? "#1E3A8A" : "#384C8F",
        },
      },
      below,
    );
  }

  if (state.terrainOn) {
    enableTerrain3D(map);
    frame.dataset.terrain = "on";
  } else {
    map.setTerrain(null);
    frame.dataset.terrain = "off";
  }
  frame.dataset.basemap = state.basemap;
  frame.dataset.light = state.light;

  const regionGeo = {
    type: "FeatureCollection" as const,
    features: payload.regions.map((r) =>
      r.polygons && r.polygons.length > 1
        ? {
            type: "Feature" as const,
            properties: { id: r.id, name: r.name, color: r.color },
            geometry: { type: "MultiPolygon" as const, coordinates: r.polygons },
          }
        : {
            type: "Feature" as const,
            properties: { id: r.id, name: r.name, color: r.color },
            geometry: { type: "Polygon" as const, coordinates: r.coordinates },
          },
    ),
  };

  map.addSource("ws-regions", { type: "geojson", data: regionGeo });
  map.addLayer(
    {
      id: "ws-regions-fill",
      type: "fill",
      source: "ws-regions",
      paint: { "fill-color": ["get", "color"], "fill-opacity": basemapMeta.dark ? 0.2 : 0.16 },
    },
    below,
  );
  map.addLayer(
    {
      id: "ws-regions-glow",
      type: "line",
      source: "ws-regions",
      paint: {
        "line-color": ["get", "color"],
        "line-width": 10,
        "line-opacity": basemapMeta.dark ? 0.34 : 0.22,
        "line-blur": 5,
      },
    },
    below,
  );
  map.addLayer(
    {
      id: "ws-regions-line",
      type: "line",
      source: "ws-regions",
      paint: { "line-color": ["get", "color"], "line-width": 2.6 },
    },
    below,
  );

  // Mini Tokyo 3D style glowing innovation corridors (I-25, US-36, I-70).
  map.addSource("ws-corridors", { type: "geojson", data: COLORADO_CORRIDORS });
  map.addLayer(
    {
      id: "ws-corridors-glow",
      type: "line",
      source: "ws-corridors",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 7,
        "line-opacity": basemapMeta.dark ? 0.32 : 0.2,
        "line-blur": 4,
      },
    },
    below,
  );
  map.addLayer(
    {
      id: "ws-corridors-line",
      type: "line",
      source: "ws-corridors",
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 1.8,
        "line-opacity": basemapMeta.dark ? 0.85 : 0.72,
      },
    },
    below,
  );

  // Curved ecosystem flow arcs connecting major Colorado hubs (ArcLayer aesthetic).
  map.addSource("ws-arcs", {
    type: "geojson",
    data: buildEcosystemArcs(payload.regions, payload.cities),
  });
  map.addLayer(
    {
      id: "ws-arcs-glow",
      type: "line",
      source: "ws-arcs",
      layout: { "line-cap": "round", visibility: state.showFlows ? "visible" : "none" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 6,
        "line-opacity": basemapMeta.dark ? 0.4 : 0.22,
        "line-blur": 4,
      },
    },
    below,
  );
  map.addLayer(
    {
      id: "ws-arcs-line",
      type: "line",
      source: "ws-arcs",
      layout: { "line-cap": "round", visibility: state.showFlows ? "visible" : "none" },
      paint: {
        "line-color": ["get", "color"],
        "line-width": 2,
        "line-opacity": basemapMeta.dark ? 0.92 : 0.78,
        "line-dasharray": [2.2, 1.4],
      },
    },
    below,
  );

  if (map.getSource("openmaptiles")) {
    const bSpec = buildBuildings3DLayerSpec("openmaptiles");
    if (basemapMeta.dark) {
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
    map.addLayer(bSpec as unknown as Parameters<MapLibreMap["addLayer"]>[0], below);
  }

  // Haloed Colorado 14er peak labels (Swisstopo 3D clarity).
  map.addSource("ws-peaks", { type: "geojson", data: COLORADO_PEAKS });
  map.addLayer({
    id: "ws-peaks-label",
    type: "symbol",
    source: "ws-peaks",
    maxzoom: 12.2,
    layout: {
      "text-font": ["Noto Sans Regular"],
      "text-field": ["get", "label"],
      "text-size": 11,
      "text-offset": [0, 0.2],
      "text-anchor": "center",
      "text-allow-overlap": false,
    },
    paint: {
      "text-color": basemapMeta.dark ? "#FDE68A" : "#0F172A",
      "text-halo-color": basemapMeta.dark ? "rgba(5,10,27,0.9)" : "rgba(255,255,255,0.9)",
      "text-halo-width": 1.6,
    },
  });

  // Glowing base rings beneath 3D city density towers.
  map.addSource("ws-pins", {
    type: "geojson",
    data: buildOverviewPins(payload.cities, [], state.category, "#D4AF37", state.placement),
  });
  map.addLayer({
    id: "ws-pins-halo",
    type: "circle",
    source: "ws-pins",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "total"], 1], 1, 10, 80, 22],
      "circle-color": ["get", "color"],
      "circle-opacity": basemapMeta.dark ? 0.34 : 0.22,
      "circle-blur": 0.7,
    },
  });

  // 3D extruded city pillars (lit vertical-gradient HexagonLayer-inspired towers).
  map.addSource("ws-pillars", {
    type: "geojson",
    data: buildCityPillars(payload.cities, state.category, "#D4AF37", state.placement),
  });
  map.addLayer(
    {
      id: "ws-pillars-3d",
      type: "fill-extrusion",
      source: "ws-pillars",
      minzoom: PILLAR_MIN_ZOOM,
      paint: {
        "fill-extrusion-color": ["get", "color"],
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.86,
        "fill-extrusion-vertical-gradient": true,
      },
    },
    below,
  );

  map.addLayer({
    id: "ws-pins-circle",
    type: "circle",
    source: "ws-pins",
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "total"], 1], 1, 5.5, 80, 9],
      "circle-color": ["get", "color"],
      "circle-stroke-width": 2,
      "circle-stroke-color": "#ffffff",
    },
  });

  map.addSource("ws-address-pins", {
    type: "geojson",
    data: buildAddressPins(payload.pins, state.category, state.placement),
  });
  map.addLayer({
    id: "ws-address-inside",
    type: "circle",
    source: "ws-address-pins",
    filter: ["==", ["get", "placement"], "inside"],
    paint: {
      "circle-radius": 4.8,
      "circle-color": ["get", "color"],
      "circle-stroke-width": 1.6,
      "circle-stroke-color": "#ffffff",
    },
  });
  map.addLayer({
    id: "ws-address-surrounding",
    type: "circle",
    source: "ws-address-pins",
    filter: ["==", ["get", "placement"], "surrounding"],
    paint: {
      "circle-radius": 5.2,
      "circle-color": "#ffffff",
      "circle-stroke-width": 2.2,
      "circle-stroke-color": ["get", "color"],
    },
  });
  map.addLayer({
    id: "ws-address-elsewhere",
    type: "circle",
    source: "ws-address-pins",
    filter: ["==", ["get", "placement"], "elsewhere"],
    paint: {
      "circle-radius": 4.4,
      "circle-color": "#384C8F",
      "circle-stroke-width": 1.5,
      "circle-stroke-color": "#ffffff",
    },
  });
}

function addDockControls(
  map: MapLibreMap,
  bounds: [[number, number], [number, number]],
  frame: HTMLElement,
  still: boolean,
  singleRegionFocus: [number, number] | null,
  state: MapRuntimeState,
  stopOrbit: () => void,
  startOrbit: () => void,
): IControl {
  const box = Object.assign(document.createElement("div"), { className: "maplibregl-ctrl ws-map3d-controls ws-map3d-dock" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "3D map controls");

  const makeBtn = (label: string, text: string, onClick: () => unknown) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, title: label });
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => onClick());
    return b;
  };

  const terrainBtn = makeBtn("Toggle 3D terrain and buildings", "3D", () => {
    stopOrbit();
    state.terrainOn = !state.terrainOn;
    if (state.terrainOn) {
      enableTerrain3D(map);
      const focusNow = singleRegionFocus && map.getZoom() < BUILDING_FOCUS_ZOOM;
      map.easeTo({
        pitch: TERRAIN_PITCH,
        bearing: TERRAIN_BEARING,
        ...(focusNow ? { center: singleRegionFocus, zoom: BUILDING_FOCUS_ZOOM } : {}),
        ...(still ? { duration: 0 } : {}),
      });
    } else {
      map.setTerrain(null);
      map.easeTo({ pitch: 0, bearing: 0, ...(still ? { duration: 0 } : {}) });
    }
    terrainBtn.setAttribute("aria-pressed", String(state.terrainOn));
    frame.dataset.terrain = state.terrainOn ? "on" : "off";
  });
  terrainBtn.setAttribute("aria-pressed", String(state.terrainOn));

  const basemapBtn = makeBtn(
    "Cycle basemap: Alpine, Satellite, Night",
    BASEMAP_STYLES[state.basemap].label,
    () => {
      const idx = BASEMAP_ORDER.indexOf(state.basemap);
      const next = BASEMAP_ORDER[(idx + 1) % BASEMAP_ORDER.length]!;
      state.basemap = next;
      basemapBtn.textContent = BASEMAP_STYLES[next].label;
      if (next === "night" && state.light === "day") {
        state.light = "dusk";
        lightBtn.textContent = LIGHT_PRESETS[state.light].label;
      } else if (next === "alpine" && state.light === "dusk") {
        state.light = "day";
        lightBtn.textContent = LIGHT_PRESETS[state.light].label;
      }
      map.setStyle(BASEMAP_STYLES[next].styleUrl);
    },
  );

  const lightBtn = makeBtn(
    "Cycle sun lighting: Day, Golden Hour, Dusk",
    LIGHT_PRESETS[state.light].label,
    () => {
      const idx = LIGHT_PRESET_ORDER.indexOf(state.light);
      const next = LIGHT_PRESET_ORDER[(idx + 1) % LIGHT_PRESET_ORDER.length]!;
      state.light = next;
      lightBtn.textContent = LIGHT_PRESETS[next].label;
      frame.dataset.light = next;
      applyLighting(map, next);
    },
  );

  const flowsBtn = makeBtn("Toggle ecosystem flow arcs", "Flows", () => {
    state.showFlows = !state.showFlows;
    flowsBtn.setAttribute("aria-pressed", String(state.showFlows));
    const vis = state.showFlows ? "visible" : "none";
    for (const id of ["ws-arcs-glow", "ws-arcs-line"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  });
  flowsBtn.setAttribute("aria-pressed", String(state.showFlows));

  const orbitBtn = makeBtn("Toggle smooth 3D camera orbit", "Orbit", () => {
    if (state.orbiting) {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
    } else {
      startOrbit();
      orbitBtn.setAttribute("aria-pressed", "true");
    }
  });
  orbitBtn.setAttribute("aria-pressed", "false");

  map.on("terrain", () => {
    const on = Boolean(map.getTerrain());
    terrainBtn.setAttribute("aria-pressed", String(on));
    frame.dataset.terrain = on ? "on" : "off";
  });

  map.on("dragstart", () => {
    if (state.orbiting) {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
    }
  });

  map.on("zoomstart", () => {
    if (state.orbiting) stopOrbit();
  });

  box.append(
    makeBtn("Zoom in", "+", () => {
      stopOrbit();
      map.zoomIn(still ? { duration: 0 } : undefined);
    }),
    makeBtn("Zoom out", "−", () => {
      stopOrbit();
      map.zoomOut(still ? { duration: 0 } : undefined);
    }),
    makeBtn("Reset compass north", "N↑", () => {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
      map.easeTo({ bearing: 0, ...(still ? { duration: 0 } : {}) });
    }),
    terrainBtn,
    basemapBtn,
    lightBtn,
    flowsBtn,
    orbitBtn,
    makeBtn("Reset 3D view", "Reset", () => {
      stopOrbit();
      orbitBtn.setAttribute("aria-pressed", "false");
      state.terrainOn = true;
      enableTerrain3D(map);
      map.fitBounds(bounds, { padding: 36, pitch: TERRAIN_PITCH - 4, bearing: TERRAIN_BEARING, ...(still ? { duration: 0 } : {}) });
    }),
  );

  return { onAdd: () => box, onRemove: () => box.remove() };
}

function mountDistrictHud(
  frame: HTMLElement,
  map: MapLibreMap,
  payload: Map3DPayload,
  bounds: [[number, number], [number, number]],
  still: boolean,
  singleRegionFocus: [number, number] | null,
  state: MapRuntimeState,
  stopOrbit: () => void,
): { update: (category: MapCategory, placement: PlacementFilter) => void; destroy: () => void } {
  const hud = document.createElement("aside");
  hud.className = "ws-hud";
  hud.setAttribute("data-map3d-hud", "");
  hud.setAttribute("aria-label", "Command HUD");
  hud.addEventListener("click", (ev) => ev.stopPropagation());

  const header = document.createElement("div");
  header.className = "ws-hud-head";

  const titleEl = document.createElement("strong");
  titleEl.className = "ws-hud-title";
  titleEl.textContent = "Command HUD";

  const extLink = document.createElement("a");
  extLink.className = "ws-hud-link";
  extLink.hidden = true;
  extLink.rel = "noopener";

  const collapseBtn = document.createElement("button");
  collapseBtn.type = "button";
  collapseBtn.className = "ws-hud-toggle";
  collapseBtn.setAttribute("aria-expanded", "true");
  collapseBtn.textContent = "Hide";

  header.append(titleEl, extLink, collapseBtn);

  const body = document.createElement("div");
  body.className = "ws-hud-body";

  collapseBtn.addEventListener("click", () => {
    const expanded = collapseBtn.getAttribute("aria-expanded") === "true";
    const next = !expanded;
    collapseBtn.setAttribute("aria-expanded", String(next));
    collapseBtn.textContent = next ? "Hide" : "Show";
    body.hidden = !next;
  });

  const telemetryRow = document.createElement("div");
  telemetryRow.className = "ws-hud-telemetry";

  const presetRow = document.createElement("div");
  presetRow.className = "ws-hud-presets";
  presetRow.setAttribute("role", "group");
  presetRow.setAttribute("aria-label", "Camera presets");

  const targetsRow = document.createElement("div");
  targetsRow.className = "ws-hud-targets";
  targetsRow.setAttribute("role", "group");
  targetsRow.setAttribute("aria-label", payload.regions.length > 1 ? "District jump" : "City hub jump");

  let activeTargetCenter: [number, number] =
    singleRegionFocus ?? [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2];
  let activeTargetId: string | null = null;
  let activePresetId: CameraPreset["id"] = "isometric";
  const animMs = still ? 0 : 850;

  const syncPresetButtons = () => {
    for (const btn of presetRow.querySelectorAll<HTMLButtonElement>("button")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.hudPreset === activePresetId));
    }
  };

  for (const preset of CAMERA_PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.hudPreset = preset.id;
    btn.textContent = preset.label;
    btn.setAttribute("aria-pressed", String(preset.id === activePresetId));
    btn.addEventListener("click", () => {
      stopOrbit();
      activePresetId = preset.id;
      syncPresetButtons();
      if (preset.zoom === null) {
        state.terrainOn = false;
        map.setTerrain(null);
        map.fitBounds(bounds, { padding: 28, pitch: preset.pitch, bearing: preset.bearing, duration: animMs });
        return;
      }
      state.terrainOn = true;
      enableTerrain3D(map);
      map.easeTo({
        center: activeTargetCenter,
        zoom: preset.zoom,
        pitch: preset.pitch,
        bearing: preset.bearing,
        duration: animMs,
      });
    });
    presetRow.append(btn);
  }

  const focusTarget = (target: DistrictHudTarget) => {
    stopOrbit();
    activeTargetId = target.id;
    activeTargetCenter = target.center;
    titleEl.textContent = target.label;
    if (target.siteUrl) {
      extLink.href = target.siteUrl;
      extLink.textContent = target.siteUrl.replace("https://", "");
      extLink.hidden = false;
    } else {
      extLink.hidden = true;
    }
    for (const chip of targetsRow.querySelectorAll<HTMLButtonElement>("button")) {
      chip.setAttribute("aria-pressed", String(chip.dataset.hudTarget === target.id));
    }
    state.terrainOn = true;
    enableTerrain3D(map);
    activePresetId = "isometric";
    syncPresetButtons();
    if (target.bounds) {
      map.fitBounds(target.bounds, { padding: 36, pitch: 52, bearing: -14, duration: animMs });
    } else {
      map.easeTo({ center: target.center, zoom: 12.6, pitch: 56, bearing: -16, duration: animMs });
    }
  };

  const update = (category: MapCategory, placement: PlacementFilter) => {
    const model = buildDistrictHudModel(payload, category, placement);
    const t = model.telemetry;
    const chips: [string, number][] = payload.startupOnly
      ? [
          ["Total", t.total],
          ["Startups", t.startups],
        ]
      : [
          ["Total", t.total],
          ["S", t.startups],
          ["I", t.investors],
          ["Sp", t.sponsors],
          ["M", t.mentors],
          ["R", t.resources],
          ["E", t.events],
        ];
    telemetryRow.replaceChildren(
      ...chips.map(([k, v]) => {
        const span = document.createElement("span");
        span.className = "ws-hud-stat";
        const b = document.createElement("strong");
        b.textContent = String(v);
        span.append(`${k} `, b);
        return span;
      }),
    );

    targetsRow.replaceChildren(
      ...model.targets.map((target) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ws-hud-chip";
        btn.dataset.hudTarget = target.id;
        btn.setAttribute("aria-pressed", String(target.id === activeTargetId));
        btn.style.setProperty("--hud-dot", target.color);
        const dot = document.createElement("span");
        dot.className = "ws-hud-dot";
        dot.setAttribute("aria-hidden", "true");
        const count = document.createElement("span");
        count.className = "ws-hud-count";
        count.textContent = String(target.total);
        btn.append(dot, `${target.label} `, count);
        btn.addEventListener("click", () => focusTarget(target));
        return btn;
      }),
    );
  };

  body.append(telemetryRow, presetRow, targetsRow);
  hud.append(header, body);
  frame.append(hud);

  return {
    update,
    destroy: () => hud.remove(),
  };
}

export async function mountMap3D(root: HTMLElement): Promise<void> {
  const frame = root.querySelector<HTMLElement>("[data-map3d-canvas]");
  const status = root.querySelector<HTMLElement>("[data-map3d-status]");
  const payloadEl = root.querySelector<HTMLScriptElement>("script[data-map3d-payload]");
  const openBtn = root.querySelector<HTMLButtonElement>("[data-map3d-open]");
  const filtersEl = root.querySelector<HTMLElement>("[data-map3d-filters]");
  if (!frame || !status || !payloadEl || frame.dataset.state) return;

  const say = (msg: string) => {
    status.textContent = msg;
  };

  if (!document.createElement("canvas").getContext("webgl2")) {
    say("WebGL2 is unavailable in this browser; the static region map and counts below carry the same data.");
    return;
  }

  let payload: Map3DPayload;
  try {
    payload = JSON.parse(payloadEl.textContent || "{}") as Map3DPayload;
  } catch {
    say("Map data could not be parsed.");
    return;
  }

  frame.dataset.state = "loading";
  if (openBtn) openBtn.disabled = true;
  say("Loading 3D map, terrain, and satellite layers...");

  let map: MapLibreMap | undefined;
  let hudHandle: { update: (category: MapCategory, placement: PlacementFilter) => void; destroy: () => void } | undefined;
  let loaded = false;
  let orbitRaf = 0;

  const state: MapRuntimeState = {
    basemap: "alpine",
    light: "day",
    category: "all",
    placement: "all",
    showFlows: true,
    orbiting: false,
    terrainOn: true,
  };

  const stopOrbit = () => {
    state.orbiting = false;
    if (orbitRaf) {
      cancelAnimationFrame(orbitRaf);
      orbitRaf = 0;
    }
    frame
      .querySelector<HTMLButtonElement>('.ws-map3d-dock button[aria-label="Toggle smooth 3D camera orbit"]')
      ?.setAttribute("aria-pressed", "false");
  };

  const startOrbit = () => {
    if (!map || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    stopOrbit();
    state.orbiting = true;
    const tick = () => {
      if (!state.orbiting || !map) return;
      map.rotateTo((map.getBearing() + 0.14) % 360, { duration: 0 });
      orbitRaf = requestAnimationFrame(tick);
    };
    orbitRaf = requestAnimationFrame(tick);
  };

  const cleanupFail = (msg: string) => {
    stopOrbit();
    const prev = map;
    map = undefined;
    hudHandle?.destroy();
    hudHandle = undefined;
    prev?.remove();
    frame.hidden = true;
    delete frame.dataset.state;
    if (openBtn) {
      openBtn.hidden = false;
      openBtn.disabled = false;
    }
    if (filtersEl) filtersEl.hidden = true;
    say(msg);
  };

  try {
    const [maplibre, { default: workerUrl }, { default: cssUrl }] = await Promise.all([
      import("maplibre-gl"),
      import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
      import("maplibre-gl/dist/maplibre-gl.css?url"),
    ]);
    await ensureStylesheet(document, cssUrl);
    maplibre.setWorkerUrl(workerUrl);

    const allPoints: [number, number][] = [
      ...payload.regions.flatMap((r) => (r.polygons ? r.polygons.flat(2) : r.coordinates.flat())),
      ...payload.cities.map((c) => [c.lon, c.lat] as [number, number]),
    ];
    const bounds = boundsFromCoords(allPoints);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const [[w, s], [e, n]] = bounds;

    frame.hidden = false;
    map = new maplibre.Map({
      container: frame,
      style: BASEMAP_STYLES[state.basemap].styleUrl,
      bounds,
      fitBoundsOptions: { padding: 34, pitch: TERRAIN_PITCH - 4, bearing: TERRAIN_BEARING },
      maxPitch: 75,
      cooperativeGestures: true,
      canvasContextAttributes: { antialias: true },
      attributionControl: { compact: true },
    });

    if (!still) {
      map.jumpTo({ center: [(w + e) / 2, (s + n) / 2], zoom: GLOBE_ZOOM, pitch: 20 });
    }

    const singleRegionFocus = payload.regions.length === 1 ? pickPrimaryCityCenter(payload.cities) : null;
    map.addControl(addDockControls(map, bounds, frame, still, singleRegionFocus, state, stopOrbit, startOrbit), "top-right");

    map.on("style.load", () => {
      if (!map) return;
      attachBest3DLayers(map, payload, state, frame);
      const tBtn = frame.querySelector<HTMLButtonElement>('.ws-map3d-dock button[aria-label="Toggle 3D terrain and buildings"]');
      tBtn?.setAttribute("aria-pressed", String(state.terrainOn));
    });

    map.on("error", (ev) => {
      const sourceId = (ev as { sourceId?: string }).sourceId;
      if (sourceId === SATELLITE_SOURCE || sourceId === RELIEF_SOURCE || sourceId === RELIEF_3D_SOURCE) {
        return;
      }
      console.error(`webseidon map3d${sourceId ? ` (${sourceId})` : ""}:`, ev.error);
      if (!loaded && map) {
        cleanupFail("Map tiles could not load; the static region map and counts below stay available.");
      }
    });

    map.once("load", () => {
      if (!map) return;
      loaded = true;
      frame.dataset.state = "open";
      frame.dataset.projection = String(map.getProjection()?.type ?? "globe");
      if (openBtn) openBtn.hidden = true;
      if (filtersEl) filtersEl.hidden = false;
      if (!still) {
        map.fitBounds(bounds, {
          padding: 34,
          pitch: TERRAIN_PITCH - 4,
          bearing: TERRAIN_BEARING,
          duration: FLY_MS,
        });
      }
      hudHandle = mountDistrictHud(frame, map, payload, bounds, still, singleRegionFocus, state, stopOrbit);
      hudHandle.update(state.category, state.placement);
      say("3D map ready: toggle Alpine/Satellite/Night, Day/Golden/Dusk, Flows, Orbit, or click any hub.");

      let activePopup: MapLibrePopup | null = null;
      const interactiveLayers = [
        "ws-address-inside",
        "ws-address-surrounding",
        "ws-address-elsewhere",
        "ws-pins-circle",
        "ws-pillars-3d",
      ];
      map.on("click", (e) => {
        if (!map) return;
        const presentLayers = interactiveLayers.filter((id) => Boolean(map?.getLayer(id)));
        if (presentLayers.length === 0) return;
        const raw = map.queryRenderedFeatures(e.point, { layers: presentLayers });
        const items = dedupePopupFeatures(raw.map((f) => (f.properties ?? {}) as PopupProps));
        if (items.length === 0) return;
        const coords: [number, number] =
          raw[0]?.geometry.type === "Point"
            ? (raw[0].geometry.coordinates as [number, number])
            : [e.lngLat.lng, e.lngLat.lat];
        activePopup?.remove();
        const popup = new maplibre.Popup({ className: "ws-glass-popup" })
          .setLngLat(coords)
          .setHTML(renderPopupStackHtml(items, 0, { startupOnly: payload.startupOnly }))
          .addTo(map);
        activePopup = popup;
        popup.on("close", () => {
          if (activePopup === popup) activePopup = null;
        });
        if (items.length > 1) {
          let idx = 0;
          popup.getElement().addEventListener("click", (ev) => {
            const btn = (ev.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-map3d-step]");
            if (!btn) return;
            ev.stopPropagation();
            const dir = btn.dataset.map3dStep === "prev" ? -1 : 1;
            idx = (idx + dir + items.length) % items.length;
            popup.setHTML(renderPopupStackHtml(items, idx, { startupOnly: payload.startupOnly }));
          });
        }
      });

      for (const layerId of interactiveLayers) {
        map.on("mouseenter", layerId, () => {
          if (map) map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          if (map) map.getCanvas().style.cursor = "";
        });
      }

      const refreshLayers = () => {
        if (!map) return;
        (map.getSource("ws-pillars") as GeoJSONSource | undefined)?.setData(
          buildCityPillars(payload.cities, state.category, "#D4AF37", state.placement),
        );
        (map.getSource("ws-pins") as GeoJSONSource | undefined)?.setData(
          buildOverviewPins(payload.cities, [], state.category, "#D4AF37", state.placement),
        );
        (map.getSource("ws-address-pins") as GeoJSONSource | undefined)?.setData(
          buildAddressPins(payload.pins, state.category, state.placement),
        );
        hudHandle?.update(state.category, state.placement);
      };

      root.querySelectorAll<HTMLButtonElement>("[data-map3d-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.category = (btn.dataset.map3dFilter as MapCategory) || "all";
          root.querySelectorAll<HTMLButtonElement>("[data-map3d-filter]").forEach((b) => {
            b.setAttribute("aria-pressed", String(b === btn));
          });
          refreshLayers();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-map3d-placement]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.placement = (btn.dataset.map3dPlacement as PlacementFilter) || "all";
          root.querySelectorAll<HTMLButtonElement>("[data-map3d-placement]").forEach((b) => {
            b.setAttribute("aria-pressed", String(b === btn));
          });
          refreshLayers();
        });
      });
    });

    setTimeout(() => {
      if (map && !loaded) {
        cleanupFail("Map tiles timed out; the static region map and counts below stay available.");
      }
    }, WAIT_MS);
  } catch (err) {
    console.error("webseidon map3d failed:", err);
    cleanupFail("3D map could not start; the static region map and counts below stay available.");
  }
}

export function bindMap3D(doc: Document = document): void {
  for (const root of doc.querySelectorAll<HTMLElement>("[data-map3d-root]")) {
    const openBtn = root.querySelector<HTMLButtonElement>("[data-map3d-open]");
    if (!doc.createElement("canvas").getContext("webgl2")) continue;
    if (openBtn) {
      openBtn.hidden = false;
      openBtn.addEventListener("click", () => void mountMap3D(root));
    }
    if (root.hasAttribute("data-map3d-auto")) {
      void mountMap3D(root);
    }
  }
}
