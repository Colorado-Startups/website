#!/usr/bin/env node
// Pulls the main site's open data for a region build: six GETs, six files.
// A region site shows the same records as the main site, filtered, so it reads
// the main site's published files and keeps no copy in git.
//
//   node scripts/sources/pull.mjs [--out DIR]
//
// Exit 0 when all six files are written. Exit 1, with nothing written, when one
// cannot be read or is not a list. A failed build leaves the live site as it was.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SOURCE = "https://coloradostartups.org/data/";
export const FILES = ["companies", "investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events", "regions"];
const DEFAULT_OUT = join(dirname(fileURLToPath(import.meta.url)), "../../region/.data");
const AGENT = "region-build (+https://github.com/Colorado-Startups/website/tree/main/sites)";

function placeKey(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/** resources.json carries no region. regions.json lists each region's resource ids and nearby towns. */
export function tagResources(resources, regions) {
  const home = new Map(regions.flatMap((r) => (r.resources ?? []).map((id) => [id, r.id])));
  const byId = new Map(regions.map((r) => [r.id, r]));
  return resources.map((r) => {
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

const OPTIONAL_ON_404 = new Set(["mentor-leaderboard"]);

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

/** Reads all six files, then writes all six. Returns the number of records in each. */
export async function pull({ fetchImpl = fetch, source = SOURCE, out = DEFAULT_OUT } = {}) {
  const lists = await Promise.all(FILES.map((name) => one(name, source, fetchImpl)));
  const data = Object.fromEntries(FILES.map((name, i) => [name, lists[i]]));
  data.resources = tagResources(data.resources, data.regions);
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
