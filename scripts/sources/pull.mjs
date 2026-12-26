#!/usr/bin/env node
// Pulls the main site's open data for a region build: six GETs, six files.
// A region site shows the same records as the main site, filtered, so it reads
// the main site's published files and keeps no copy in git.
//
//   node scripts/sources/pull.mjs [--out DIR]
//
// Exit 0 when all six files are written. Exit 1, with nothing written, when one
// cannot be read or is not a list. A failed build leaves the live site as it was.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { classifyAddressPlacement, normalizePlaceKey } from "../../packages/webseidon/src/map/placement.ts";

export const SOURCE = "https://coloradostartups.org/data/";
export const FILES = ["companies", "investors", "angel-investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events", "regions"];
const DEFAULT_OUT = join(dirname(fileURLToPath(import.meta.url)), "../../region/.data");
const DEFAULT_GEO = join(dirname(fileURLToPath(import.meta.url)), "../../data/geo/regions.geojson");
const AGENT = "region-build (+https://github.com/Colorado-Startups/website/tree/main/sites)";

function placeKey(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** Loads canonical region boundary polygons from data/geo/regions.geojson. */
export function loadGeoFeatures(geoPath = DEFAULT_GEO) {
  const parsed = JSON.parse(readFileSync(geoPath, "utf8"));
  return Array.isArray(parsed?.features) ? parsed.features : [];
}

/** resources.json carries no region. Uses polygon placement when geoFeatures and lat/lon exist, else regions.json lists. */
export function tagResources(resources, regions, geoFeatures = []) {
  const home = new Map(regions.flatMap((r) => (r.resources ?? []).map((id) => [id, r.id])));
  const byId = new Map(regions.map((r) => [r.id, r]));
  const regionOrder = regions.map((r) => r.id);
  const cityLookup = new Map();
  for (const r of regions) {
    for (const c of r.cities ?? []) cityLookup.set(normalizePlaceKey(c), { region: r.id, placement: "inside" });
    for (const c of r.nearby ?? []) {
      const k = normalizePlaceKey(c);
      if (!cityLookup.has(k)) cityLookup.set(k, { region: r.id, placement: "surrounding" });
    }
  }
  return resources.map((r) => {
    const hasCoords = typeof r.lat === "number" && Number.isFinite(r.lat) && typeof r.lon === "number" && Number.isFinite(r.lon);
    if (geoFeatures.length > 0 && !r.placement && hasCoords) {
      const res = classifyAddressPlacement(
        {
          id: r.id,
          region: r.region && r.region !== "elsewhere" ? r.region : undefined,
          city: r.city,
          lat: r.lat,
          lon: r.lon,
        },
        geoFeatures,
        { cityLookup, regionOrder },
      );
      const region = res.region === "statewide" ? "elsewhere" : res.region;
      return {
        ...r,
        region,
        placement: res.placement,
        ...(res.placement === "surrounding" && typeof res.distanceKm === "number" ? { distance_km: res.distanceKm } : {}),
      };
    }
    const region = r.region && r.region !== "elsewhere" ? r.region : (home.get(r.id) ?? "elsewhere");
    const regObj = byId.get(region);
    let placement = r.placement;
    if (!placement && regObj && r.city) {
      const ck = placeKey(r.city);
      if ((regObj.nearby ?? []).some((c) => placeKey(c) === ck)) placement = "surrounding";
      else if ((regObj.cities ?? []).some((c) => placeKey(c) === ck)) placement = "inside";
    }
    return placement ? { ...r, region, placement } : { ...r, region };
  });
}

const OPTIONAL_ON_404 = new Set(["mentor-leaderboard", "angel-investors"]);

async function one(name, source, fetchImpl) {
  const url = new URL(`${name}.json`, source).href;
  let rows;
  try {
    const res = await fetchImpl(url, { method: "GET", headers: { "user-agent": AGENT, accept: "application/json" } });
    if (res.status === 404 && OPTIONAL_ON_404.has(name)) {
      console.warn(`pull: ${url} returned 404 (not deployed yet); using []`);
      return [];
    }
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    rows = JSON.parse(await res.text());
    if (!Array.isArray(rows)) throw new Error("it is not a list");
  } catch (err) {
    throw new Error(`could not pull ${url}: ${err?.message ?? err}`);
  }
  return rows;
}

/** Reads all seven files, then writes all seven. Returns the number of records in each. */
export async function pull({ fetchImpl = fetch, source = SOURCE, out = DEFAULT_OUT, geoFeatures = loadGeoFeatures() } = {}) {
  const lists = await Promise.all(FILES.map((name) => one(name, source, fetchImpl)));
  const data = Object.fromEntries(FILES.map((name, i) => [name, lists[i]]));
  data.resources = tagResources(data.resources, data.regions, geoFeatures);
  mkdirSync(out, { recursive: true });
  for (const name of FILES) writeFileSync(join(out, `${name}.json`), `${JSON.stringify(data[name])}\n`);
  return Object.fromEntries(FILES.map((name) => [name, data[name].length]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf("--out");
  try {
    const counts = await pull(at > 0 ? { out: process.argv[at + 1] } : {});
    console.log(`sources: ${FILES.map((name) => `${counts[name]} ${name}`).join(", ")}`);
  } catch (err) {
    console.error(`sources: ${err.message}`);
    process.exit(1);
  }
}
