// Lazy-loaded 3D interactive MapLibre engine for @cs/webseidon/map.
// Stays 0 KB until the user clicks "Open 3D Interactive Map" and keeps strict 'self' CSP.
import type { GeoJSONSource, IControl, Map as MapLibreMap, SkySpecification } from "maplibre-gl";

import {
  BASE_STYLE,
  boundsFromCoords,
  buildAddressPins,
  buildBuildings3DLayerSpec,
  buildCityPillars,
  buildOverviewPins,
  BUILDING_FOCUS_ZOOM,
  dedupePopupFeatures,
  firstSymbolLayerId,
  FLY_MS,
  GLOBE_ZOOM,
  MAP_LIGHT_SPEC,
  MAP_SKY_SPEC,
  pickPrimaryCityCenter,
  PILLAR_MIN_ZOOM,
  renderPopupStackHtml,
  TERRAIN_ATTRIBUTION,
  TERRAIN_BEARING,
  TERRAIN_EXAGGERATION,
  TERRAIN_PITCH,
  TERRAIN_TILES,
  type Map3DPayload,
  type MapCategory,
  type PlacementFilter,
  type PopupProps,
} from "./geo.ts";

const WAIT_MS = 20_000;
const RELIEF_SOURCE = "ws-terrain-hillshade";
const RELIEF_3D_SOURCE = "ws-terrain-3d";

const TERRAIN_SPEC = {
  type: "raster-dem" as const,
  tiles: [...TERRAIN_TILES],
  encoding: "terrarium" as const,
  tileSize: 512,
  maxzoom: 14,
  attribution: TERRAIN_ATTRIBUTION,
};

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

function addControls(
  map: MapLibreMap,
  bounds: [[number, number], [number, number]],
  frame: HTMLElement,
  still: boolean,
  singleRegionFocus: [number, number] | null,
): IControl {
  const box = Object.assign(document.createElement("div"), { className: "maplibregl-ctrl ws-map3d-controls" });
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Map controls");

  const makeBtn = (label: string, text: string, onClick: () => unknown) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, title: label });
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => onClick());
    return b;
  };

  const step = () => Math.max(48, Math.round(Math.min(frame.clientWidth, frame.clientHeight) / 4));
  const terrainBtn = makeBtn("Toggle 3D terrain and buildings", "3D", () => {
    const on = !map.getTerrain();
    if (on && !map.getSource(RELIEF_3D_SOURCE)) {
      map.addSource(RELIEF_3D_SOURCE, { ...TERRAIN_SPEC });
    }
    map.setTerrain(on ? { source: RELIEF_3D_SOURCE, exaggeration: TERRAIN_EXAGGERATION } : null);
    if (on) {
      const focusNow = singleRegionFocus && map.getZoom() < BUILDING_FOCUS_ZOOM;
      map.easeTo({
        pitch: TERRAIN_PITCH,
        bearing: TERRAIN_BEARING,
        ...(focusNow ? { center: singleRegionFocus, zoom: BUILDING_FOCUS_ZOOM } : {}),
        ...(still ? { duration: 0 } : {}),
      });
    } else {
      map.easeTo({ pitch: 0, bearing: 0, ...(still ? { duration: 0 } : {}) });
    }
  });
  terrainBtn.setAttribute("aria-pressed", "false");

  map.on("terrain", () => {
    const on = Boolean(map.getTerrain());
    terrainBtn.setAttribute("aria-pressed", String(on));
    frame.dataset.terrain = on ? "on" : "off";
  });

  box.append(
    makeBtn("Move north", "↑", () => map.panBy([0, -step()], still ? { duration: 0 } : undefined)),
    makeBtn("Move west", "←", () => map.panBy([-step(), 0], still ? { duration: 0 } : undefined)),
    makeBtn("Move east", "→", () => map.panBy([step(), 0], still ? { duration: 0 } : undefined)),
    makeBtn("Move south", "↓", () => map.panBy([0, step()], still ? { duration: 0 } : undefined)),
    makeBtn("Zoom in", "+", () => map.zoomIn(still ? { duration: 0 } : undefined)),
    makeBtn("Zoom out", "−", () => map.zoomOut(still ? { duration: 0 } : undefined)),
    terrainBtn,
    makeBtn("Reset view", "Reset", () => map.fitBounds(bounds, { padding: 28, pitch: 0, bearing: 0, ...(still ? { duration: 0 } : {}) })),
  );

  return { onAdd: () => box, onRemove: () => box.remove() };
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
  say("Loading 3D map and terrain tiles...");

  let map: MapLibreMap | undefined;
  let loaded = false;

  const cleanupFail = (msg: string) => {
    const prev = map;
    map = undefined;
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
      style: BASE_STYLE,
      bounds,
      fitBoundsOptions: { padding: 28 },
      maxPitch: 75,
      cooperativeGestures: true,
      canvasContextAttributes: { antialias: true },
      attributionControl: { compact: true },
    });

    if (!still) {
      map.jumpTo({ center: [(w + e) / 2, (s + n) / 2], zoom: GLOBE_ZOOM });
    }

    const singleRegionFocus = payload.regions.length === 1 ? pickPrimaryCityCenter(payload.cities) : null;
    map.addControl(addControls(map, bounds, frame, still, singleRegionFocus), "top-right");

    let activeCategory: MapCategory = "all";
    let activePlacement: PlacementFilter = "all";

    map.once("style.load", () => {
      if (!map) return;
      map.setProjection({ type: "globe" });
      map.setLight(MAP_LIGHT_SPEC);
      if (typeof map.setSky === "function") {
        map.setSky(MAP_SKY_SPEC as SkySpecification);
      }
      const below = firstSymbolLayerId(map.getStyle().layers);

      map.addSource(RELIEF_SOURCE, { ...TERRAIN_SPEC });
      map.addLayer(
        {
          id: "ws-hillshade",
          type: "hillshade",
          source: RELIEF_SOURCE,
          paint: {
            "hillshade-exaggeration": 0.45,
            "hillshade-highlight-color": "#FFF9EB",
            "hillshade-shadow-color": "#263B5E",
            "hillshade-accent-color": "#384C8F",
          },
        },
        below,
      );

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
          paint: { "fill-color": ["get", "color"], "fill-opacity": 0.16 },
        },
        below,
      );
      map.addLayer(
        {
          id: "ws-regions-glow",
          type: "line",
          source: "ws-regions",
          paint: { "line-color": ["get", "color"], "line-width": 7, "line-opacity": 0.18, "line-blur": 4 },
        },
        below,
      );
      map.addLayer(
        {
          id: "ws-regions-line",
          type: "line",
          source: "ws-regions",
          paint: { "line-color": ["get", "color"], "line-width": 2.5 },
        },
        below,
      );

      if (map.getSource("openmaptiles")) {
        map.addLayer(buildBuildings3DLayerSpec("openmaptiles") as unknown as Parameters<MapLibreMap["addLayer"]>[0], below);
      }

      map.addSource("ws-pillars", {
        type: "geojson",
        data: buildCityPillars(payload.cities, activeCategory, "#D4AF37", activePlacement),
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
            "fill-extrusion-opacity": 0.72,
            "fill-extrusion-vertical-gradient": true,
          },
        },
        below,
      );

      map.addSource("ws-pins", {
        type: "geojson",
        data: buildOverviewPins(payload.cities, [], activeCategory, "#D4AF37", activePlacement),
      });
      map.addLayer({
        id: "ws-pins-circle",
        type: "circle",
        source: "ws-pins",
        paint: {
          "circle-radius": 6,
          "circle-color": ["get", "color"],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addSource("ws-address-pins", {
        type: "geojson",
        data: buildAddressPins(payload.pins, activeCategory, activePlacement),
      });
      map.addLayer({
        id: "ws-address-inside",
        type: "circle",
        source: "ws-address-pins",
        filter: ["==", ["get", "placement"], "inside"],
        paint: {
          "circle-radius": 4.5,
          "circle-color": ["get", "color"],
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#ffffff",
        },
      });
      map.addLayer({
        id: "ws-address-surrounding",
        type: "circle",
        source: "ws-address-pins",
        filter: ["==", ["get", "placement"], "surrounding"],
        paint: {
          "circle-radius": 5,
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
          "circle-radius": 4,
          "circle-color": "#384C8F",
          "circle-stroke-width": 1.5,
          "circle-stroke-color": "#ffffff",
        },
      });
    });

    map.on("error", (ev) => {
      const sourceId = (ev as { sourceId?: string }).sourceId;
      console.error(`webseidon map3d${sourceId ? ` (${sourceId})` : ""}:`, ev.error);
      if (!loaded && map && sourceId !== RELIEF_SOURCE) {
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
        map.fitBounds(bounds, { padding: 28, duration: FLY_MS });
      }
      say("3D map ready: toggle 3D for terrain and buildings, zoom into cities, or click any pin.");

      let activePopup: maplibre.Popup | null = null;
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
        const popup = new maplibre.Popup().setLngLat(coords).setHTML(renderPopupStackHtml(items, 0)).addTo(map);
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
            popup.setHTML(renderPopupStackHtml(items, idx));
          });
        }
      });

      for (const layerId of ["ws-pins-circle", "ws-address-inside", "ws-address-surrounding", "ws-address-elsewhere", "ws-pillars-3d"]) {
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
          buildCityPillars(payload.cities, activeCategory, "#D4AF37", activePlacement),
        );
        (map.getSource("ws-pins") as GeoJSONSource | undefined)?.setData(
          buildOverviewPins(payload.cities, [], activeCategory, "#D4AF37", activePlacement),
        );
        (map.getSource("ws-address-pins") as GeoJSONSource | undefined)?.setData(
          buildAddressPins(payload.pins, activeCategory, activePlacement),
        );
      };

      root.querySelectorAll<HTMLButtonElement>("[data-map3d-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeCategory = (btn.dataset.map3dFilter as MapCategory) || "all";
          root.querySelectorAll<HTMLButtonElement>("[data-map3d-filter]").forEach((b) => {
            b.setAttribute("aria-pressed", String(b === btn));
          });
          refreshLayers();
        });
      });

      root.querySelectorAll<HTMLButtonElement>("[data-map3d-placement]").forEach((btn) => {
        btn.addEventListener("click", () => {
          activePlacement = (btn.dataset.map3dPlacement as PlacementFilter) || "all";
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
    if (!openBtn || !doc.createElement("canvas").getContext("webgl2")) continue;
    openBtn.hidden = false;
    openBtn.addEventListener("click", () => void mountMap3D(root));
  }
}
