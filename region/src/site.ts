// The region site a build serves, and the pulled data shaped for its tabs.
// Pure apart from the file reads, so region/test/site.test.ts runs it in Node.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { regionFirst } from "@cs/webseidon/records";

import type { Data, Row } from "./tabs.ts";

export interface ExtraLink {
  id?: string;
  label: string;
  href: string;
}

export interface SiteFile {
  id: string;
  name: string;
  domain: string;
  region: string;
  extraLinks?: ExtraLink[];
}

/** How many statewide rows a region tab shows before it links to the main site. */
export const STATEWIDE_SHOWN = 24;

const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** sites/<id>/site.json under `root` (the repo). Throws for a site with no region. */
export function loadSite(root: string, id: string): SiteFile {
  const site = read(join(root, "sites", id, "site.json")) as SiteFile;
  if (!site.region) throw new Error(`sites/${id}/site.json has no region`);
  return site;
}

/** Maps current region IDs to their Brand v5.12.0 favicon folder stem until Decision 150 releases. */
export const REGION_FAVICON_STEM: Readonly<Record<string, string>> = {
  "photon-mountain": "photon-mountain",
  "fluxon-ridge": "space-peak",
  "plasma-prairie": "fusion-canyon",
  "neuron-basin": "genome-basin",
  "graviton-upland": "aero-plateau",
  "therma-mesa": "therma-caldera",
  "zeolite-plateau": "helios-mesa",
};

/** Path to a region site's pinned Brand favicon.ico under `root`. */
export function regionFaviconPath(root: string, id: string): string {
  const site = loadSite(root, id);
  if (!/^[a-z0-9-]+$/.test(site.id)) throw new Error(`invalid site id for favicon: ${site.id}`);
  const stem = REGION_FAVICON_STEM[site.id] ?? site.id;
  return join(root, "site/public/art/brand/favicons", stem, "favicon.ico");
}

/** The files scripts/sources/pull.mjs wrote to `dir`, as the tabs read them. */
export function loadData(dir: string): Data {
  const file = (name: string) => {
    try {
      return read(join(dir, `${name}.json`)) as never;
    } catch (err) {
      throw new Error(`${join(dir, `${name}.json`)} is missing or not JSON; run node scripts/sources/pull.mjs (${(err as Error).message})`);
    }
  };
  const optionalFile = (name: string) => {
    const filePath = join(dir, `${name}.json`);
    if (!existsSync(filePath)) return [] as never;
    try {
      return read(filePath) as never;
    } catch (err) {
      throw new Error(`${filePath} is not JSON; run node scripts/sources/pull.mjs (${(err as Error).message})`);
    }
  };
  return {
    startups: file("companies"),
    investors: file("investors"),
    "angel-investors": optionalFile("angel-investors"),
    sponsors: file("sponsor-leaderboard"),
    mentors: file("mentor-leaderboard"),
    resources: file("resources"),
    events: file("events"),
  };
}

/** A tab's rows: the region's own, then up to `shown` statewide rows and how many more there are. */
export function tabGroups(rows: readonly Row[], region: string, shown = STATEWIDE_SHOWN) {
  const { own, statewide } = regionFirst(rows, region);
  return { own, statewide: statewide.slice(0, shown), more: Math.max(0, statewide.length - shown) };
}

/** Splits a region's own rows into in-boundary vs closest-boundary surrounding area. */
export function splitOwnByPlacement(own: readonly Row[]) {
  const inside = own.filter((r) => r.placement !== "surrounding");
  const surrounding = own.filter((r) => r.placement === "surrounding");
  return { inside, surrounding };
}
