#!/usr/bin/env node
// The map's views: the statewide map, one zoomed map per region, and one
// 16:9 thumbnail per region. For each it builds:
//
//   data/geo/views.json                     the view's frame: its four edges, in degrees, and its size in px
//   data/geo/highways.geojson               the highways inside the frame, from US Census road lines
//   site/src/assets/maps/relief-<view>.jpg  the shaded relief that fills the frame, from USGS 3DEP
//
// Every view is Web Mercator, the projection the live map uses, so the relief
// image, the drawing and the live map line up.
//
//   node scripts/geo/views.mjs          fetch the highways and the relief, write all three
//   node scripts/geo/views.mjs --check  offline: fail if views.json no longer matches the zones
//
// Sources: US Census Bureau TIGERweb (roads) and the USGS 3D Elevation Program
// (relief). Both are public domain; data/geo/README.md credits them.
// Exit codes (04_tools/README.md): 0 clean, 1 drift, 2 usage error, 3 could not fetch or read.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { distKm, format, OUT, simplify, STITCH_KM, toKm } from "./build.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const ASSETS = join(ROOT, "site/src/assets/maps");
const TIGER_ROADS = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer";
const RELIEF = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage";
const AGENT = { "User-Agent": "coloradostartups.org geo build" };

/**
 * Frame sizes in px: the statewide and zoomed maps, and the 16:9 thumbnail. A
 * thumbnail draws about 373 px wide in a three-card row at 1280 px, so its
 * frame is a little under that: its 15 px names then draw at 15 px or more,
 * the rule e2e/l8.spec.ts checks.
 */
export const SIZE = { full: [640, 470], thumb: [368, 207] };
/** Air around what a view shows, as a share of the frame on each side. */
const PAD = { state: 0.03, zone: 0.16, thumb: 0.2 };

const round5 = (v) => Math.round(v * 1e5) / 1e5;
// Web Mercator's north-south axis, in the same degrees as longitude.
const mercY = (lat) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const mercLat = (y) => (360 / Math.PI) * Math.atan(Math.exp((y * Math.PI) / 180)) - 90;

/** The frame that holds [[west, south], [east, north]] with `pad` of air on every side, at the size's ratio. */
export function frame([[west, south], [east, north]], [width, height], pad) {
  const [y0, y1] = [mercY(south), mercY(north)];
  const w = Math.max(east - west, (y1 - y0) * (width / height)) / (1 - 2 * pad);
  const h = (w * height) / width;
  const [cx, cy] = [(west + east) / 2, (y0 + y1) / 2];
  return { west: round5(cx - w / 2), south: round5(mercLat(cy - h / 2)), east: round5(cx + w / 2), north: round5(mercLat(cy + h / 2)), width, height };
}

function bounds(points) {
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

/** views.json as an object: `state`, then `zone-<id>` and `thumb-<id>` for each region. */
export function buildViews(colorado, regions) {
  const views = { state: frame(bounds(colorado.features[0].geometry.coordinates[0]), SIZE.full, PAD.state) };
  for (const z of regions.features) {
    // A zone's view holds its loop and its cities: a corner city can sit just outside the line.
    const box = bounds([...z.geometry.coordinates[0], ...z.properties.cityPoints.map((c) => [c.lon, c.lat])]);
    views[`zone-${z.id}`] = frame(box, SIZE.full, PAD.zone);
    views[`thumb-${z.id}`] = frame(box, SIZE.thumb, PAD.thumb);
  }
  return views;
}

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (o) => `${JSON.stringify(o, null, 1)}\n`;

// ---- Fetch ----

const RETRYABLE_HTTP = new Set([429, 500, 502, 503, 504]);

/** A TIGERweb JSON response, with retries for the service's transient throttles and outages. */
async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: AGENT, signal: AbortSignal.timeout(30000) });
    } catch (err) {
      if (attempt === 5) throw err;
      await new Promise((done) => setTimeout(done, 2 ** (attempt - 1) * 2000));
      continue;
    }
    if (res.ok) {
      const data = await res.json();
      // ArcGIS reports a bad query as HTTP 200 with an error body.
      if (data?.error) throw new Error(`${url}: ${data.error.message ?? JSON.stringify(data.error)}`);
      return data;
    }
    if (attempt === 5 || !RETRYABLE_HTTP.has(res.status)) throw new Error(`${url}: HTTP ${res.status}`);
    await new Promise((done) => setTimeout(done, 2 ** (attempt - 1) * 2000));
  }
}

const KIND = { I: "interstate", U: "us", S: "state" };
/** "I- 25" to "I-25", "US Hwy 287" to "US-287", "State Hwy 14" to "CO-14". */
const roadLabel = (name) => name.replace(/^I- /, "I-").replace(/^US Hwy /, "US-").replace(/^State Hwy /, "CO-");

/**
 * Clips a polyline to [west, south, east, north] and records endpoint keys
 * created where the line crossed out of the box so frame-edge cuts are never bridged.
 */
export function clipToBox(line, box, clipped = new Set()) {
  const runs = [];
  let run = [];
  let cutStart = false;
  for (let i = 0; i <= line.length; i++) {
    const pt = line[i];
    const inside = pt && pt[0] >= box[0] && pt[0] <= box[2] && pt[1] >= box[1] && pt[1] <= box[3];
    if (inside) {
      if (!run.length && i > 0) cutStart = true;
      run.push(pt);
    } else {
      if (run.length > 1) {
        if (cutStart) clipped.add(`${run[0][0]},${run[0][1]}`);
        if (pt) clipped.add(`${run.at(-1)[0]},${run.at(-1)[1]}`);
        runs.push(run);
      }
      run = [];
      cutStart = false;
    }
  }
  return runs;
}

/** Unit 2D vector from a to b in equirectangular km, or null if zero-length. */
function unitVec(a, b, lat0) {
  const [ax, ay] = toKm(a, lat0);
  const [bx, by] = toKm(b, lat0);
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  return len > 0 ? [dx / len, dy / len] : null;
}

/**
 * Connects disconnected interstate components whose interior dead-end endpoints
 * lie within STITCH_KM and continue in the same heading (dot > 0.5 at both ends),
 * ignoring endpoints created by clipping at the view frame edge and rejecting
 * cross-median or hairpin U-turns between opposing carriageways.
 */
export function bridgeDeadEnds(lines, clipped = new Set()) {
  const nodes = new Map();
  const node = (p) => {
    const key = `${p[0]},${p[1]}`;
    let n = nodes.get(key);
    if (!n) nodes.set(key, (n = { p, edges: new Set(), parent: null }));
    return n;
  };
  const find = (n) => (n.parent ? (n.parent = find(n.parent)) : n);
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = node(line[i]);
      const b = node(line[i + 1]);
      if (a === b) continue;
      a.edges.add(b);
      b.edges.add(a);
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) rb.parent = ra;
    }
  }
  const ends = [...nodes.values()].filter((n) => n.edges.size === 1 && !clipped.has(`${n.p[0]},${n.p[1]}`));
  const pairs = [];
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i];
      const b = ends[j];
      const km = distKm(a.p, b.p);
      if (km > STITCH_KM) continue;
      const lat0 = (a.p[1] + b.p[1]) / 2;
      const pPrev = [...a.edges][0].p;
      const pNext = [...b.edges][0].p;
      const uA = unitVec(pPrev, a.p, lat0);
      const uB = unitVec(b.p, pNext, lat0);
      const v = unitVec(a.p, b.p, lat0);
      if (!uA || !uB || !v) continue;
      if (uA[0] * v[0] + uA[1] * v[1] <= 0.5 || v[0] * uB[0] + v[1] * uB[1] <= 0.5) continue;
      pairs.push([km, a, b]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const bridges = [];
  for (const [, a, b] of pairs) {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) continue;
    rb.parent = ra;
    bridges.push([a.p, b.p]);
  }
  return bridges;
}

/**
 * The numbered highways inside a [west, south, east, north] box, one feature
 * a road: its lines cut to the box and every bend under tolKm dropped.
 */
async function fetchHighways(view, box, layers, types, tolKm) {
  const byName = new Map();
  for (const layer of layers) {
    const rttyp = `RTTYP IN (${types.map((t) => `'${t}'`).join(",")})`;
    const q = new URLSearchParams({
      // Central 70 in Denver carries RTTYP='M' with MTFCC='S1100' in Census TIGERweb.
      where: types.includes("I") ? `(${rttyp} OR (MTFCC = 'S1100' AND NAME LIKE 'I-%'))` : rttyp,
      geometry: box.join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "NAME,RTTYP",
      geometryPrecision: "5",
      f: "geojson",
    });
    const d = await getJson(`${TIGER_ROADS}/${layer}/query?${q}`);
    if (d.exceededTransferLimit || d.properties?.exceededTransferLimit) throw new Error(`road layer ${layer}: more lines than one page for ${view}`);
    if (!Array.isArray(d.features)) throw new Error(`road layer ${layer}: no feature list for ${view}`);
    for (const { properties: p, geometry: g } of d.features) {
      // A business route, a spur or an express lane is not the road itself.
      if (!g || !/^(I- ?|US Hwy |State Hwy )\d+$/.test(p.NAME ?? "")) continue;
      const key = p.NAME.replace(/^I-(\d+)$/, "I- $1");
      const kind = KIND[p.RTTYP] ?? (key.startsWith("I- ") ? "interstate" : undefined);
      if (!kind) continue;
      const road = byName.get(key) ?? { kind, lines: [], clipped: new Set() };
      byName.set(key, road);
      for (const line of g.type === "LineString" ? [g.coordinates] : g.coordinates) {
        road.lines.push(...clipToBox(line, box, road.clipped));
      }
    }
  }
  for (const road of byName.values()) {
    if (road.kind === "interstate" && road.lines.length > 1) road.lines.push(...bridgeDeadEnds(road.lines, road.clipped));
    road.lines = road.lines.map((line) => simplify(line, tolKm));
  }
  const roads = [...byName.entries()]
    .filter(([, road]) => road.lines.length)
    .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
    .map(([name, road]) => ({
      type: "Feature",
      properties: { view, name: roadLabel(name), kind: road.kind },
      geometry: { type: "MultiLineString", coordinates: road.lines },
    }));
  // Every view holds at least one numbered highway; none means a failed query.
  if (!roads.length) throw new Error(`no highways found for ${view} inside [${box}]`);
  return roads;
}

/** A grey shaded relief that fills a frame exactly, as JPEG bytes, at twice the frame's px. */
async function fetchRelief(v) {
  const R = 20037508.342789244; // half the Web Mercator world, in metres
  const box = [v.west, mercY(v.south), v.east, mercY(v.north)].map((deg) => (deg * R) / 180);
  const q = new URLSearchParams({
    bbox: box.join(","),
    bboxSR: "3857",
    imageSR: "3857",
    size: `${v.width * 2},${v.height * 2}`,
    format: "jpg",
    compressionQuality: "82",
    // "Hillshade Gray": mid-grey flat ground with strong slopes, which a CSS overlay blend turns into light and shade.
    renderingRule: JSON.stringify({ rasterFunction: "Hillshade Gray" }),
    f: "image",
  });
  // The image service answers 502 after a few quick requests; five tries, longer apart each time.
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${RELIEF}?${q}`, { headers: AGENT });
    if (res.ok && (res.headers.get("content-type") ?? "").startsWith("image/")) return Buffer.from(await res.arrayBuffer());
    if (attempt === 5) throw new Error(`USGS relief: HTTP ${res.status} ${res.headers.get("content-type")}`);
    await new Promise((done) => setTimeout(done, attempt * 8000));
  }
}

// ---- CLI ----

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const arg = args.find((a) => a !== "--force");
  if ((arg && arg !== "--check") || (force && arg)) {
    console.error("usage: node scripts/geo/views.mjs [--check] [--force]");
    process.exit(2);
  }
  try {
    const regions = readJson(join(OUT, "regions.geojson"));
    const views = buildViews(readJson(join(OUT, "colorado.geojson")), regions);
    if (arg === "--check") {
      if (json(views) !== readFileSync(join(OUT, "views.json"), "utf8")) {
        console.error("geo: data/geo/views.json is stale; run node scripts/geo/views.mjs");
        process.exit(1);
      }
      console.log("geo: views.json matches the zones and the outline");
      process.exit(0);
    }
    mkdirSync(ASSETS, { recursive: true });
    const box = (v) => [v.west, v.south, v.east, v.north];
    // Statewide: the generalized interstates (layer 1 carries Central 70 RTTYP='M') and US highways. A px is about a km, so bends under 1.5 km go.
    const features = await fetchHighways("state", box(views.state), [1, 3], ["I", "U"], 1.5);
    for (const z of regions.features) {
      // One set of roads serves the zoomed map and the thumbnail: the box that holds both frames.
      const [a, b] = [views[`zone-${z.id}`], views[`thumb-${z.id}`]];
      const both = [Math.min(a.west, b.west), Math.min(a.south, b.south), Math.max(a.east, b.east), Math.max(a.north, b.north)];
      // A px is 100 to 150 m in these views.
      features.push(...(await fetchHighways(z.id, both, [2, 6], ["I", "U", "S"], 0.1)));
    }
    // Fetch every missing or moved relief before writing anything: a failed fetch then leaves the frames, roads and images that were there, still matching.
    let oldViews = {};
    try {
      oldViews = readJson(join(OUT, "views.json"));
    } catch {}
    const reliefs = [];
    for (const [id, v] of Object.entries(views)) {
      const file = join(ASSETS, `relief-${id}.jpg`);
      if (!force && existsSync(file) && JSON.stringify(oldViews[id] ?? null) === JSON.stringify(v)) reliefs.push([id, readFileSync(file)]);
      else reliefs.push([id, await fetchRelief(v)]);
    }
    writeFileSync(
      join(OUT, "highways.geojson"),
      format({
        type: "FeatureCollection",
        source:
          "US Census Bureau TIGERweb, Transportation layers 1 and 3 (statewide) and 2 and 6 (each region): the numbered highways inside each map view of data/geo/views.json, cut to the view by scripts/geo/views.mjs",
        license: "CC0-1.0 (Census data is not copyrighted)",
        features,
      }),
    );
    writeFileSync(join(OUT, "views.json"), json(views));
    for (const [id, image] of reliefs) writeFileSync(join(ASSETS, `relief-${id}.jpg`), image);
    console.log(`geo: ${Object.keys(views).length} views, ${features.length} highways and ${Object.keys(views).length} relief images written`);
  } catch (err) {
    console.error(`geo: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(3);
  }
}
