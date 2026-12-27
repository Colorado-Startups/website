// The license on Startup Resources data (GO-LIVE C9; updated from decision 70's CC BY 4.0 to CC0 1.0).
// Pure, with no Astro imports: /data/ renders these facts, and
// test/unit/l34/license.test.ts checks them in plain Node.
//
// One source for the license words. The /data/ page, its Dataset JSON-LD and
// the optional attribution text people copy all read from here, so they cannot drift.
import {
  AGENTS_JSON_PATH,
  ANGEL_INVESTORS_JSON_PATH,
  COMPANIES_JSON_PATH,
  CONTRIBUTOR_LEADERBOARD_JSON_PATH,
  ECON_DEV_LEADERBOARD_JSON_PATH,
  EVENTS_JSON_PATH,
  FAN_FAVORITES_JSON_PATH,
  GUIDES_JSON_PATH,
  INVESTORS_JSON_PATH,
  MENTOR_LEADERBOARD_JSON_PATH,
  PERKS_JSON_PATH,
  REGIONS_JSON_PATH,
  RESOURCES_JSON_PATH,
  SPONSOR_LEADERBOARD_JSON_PATH,
} from "@cs/shared";

import { ORG_NAME, organizationRef } from "../../components/hall/org";

export const DATA_PAGE_PATH = "/data/";

export const DATASET_NAME = "Startup Resources";

const DATASET_DESCRIPTION =
  "Colorado programs, events, investors, service providers and support for founders, sorted by company stage.";

export const LICENSE = {
  name: "CC0 1.0",
  title: "CC0 1.0 Universal (Public Domain Dedication)",
  url: "https://creativecommons.org/publicdomain/zero/1.0/",
} as const;

/** Every file under /data/, resources.json first. The /mcp Worker reads them all. */
export const DATA_FILES = [
  { path: RESOURCES_JSON_PATH, what: "Startup Resources listings, the fields below" },
  { path: COMPANIES_JSON_PATH, what: "Leaderboard honorees, with sector, city and region" },
  { path: EVENTS_JSON_PATH, what: "upcoming calendar events, with time, place and region" },
  { path: GUIDES_JSON_PATH, what: "the guides for founders, each answer as plain text" },
  { path: REGIONS_JSON_PATH, what: "the seven regions, their cities and their listings" },
  { path: INVESTORS_JSON_PATH, what: "verified investment firms, with type, stage, city and region" },
  { path: ANGEL_INVESTORS_JSON_PATH, what: "publicly self-disclosed individual Colorado angel investors writing personal checks, with stages, sectors, city and region" },
  { path: SPONSOR_LEADERBOARD_JSON_PATH, what: "verified community sponsors, with support types, city, region and sources" },
  { path: MENTOR_LEADERBOARD_JSON_PATH, what: "verified mentor programs, with focus areas, city, region and methodology" },
  { path: ECON_DEV_LEADERBOARD_JSON_PATH, what: "Colorado SBDC centers and economic development organizations, with focus areas, city and region" },
  { path: CONTRIBUTOR_LEADERBOARD_JSON_PATH, what: "open-source contributors across public Colorado Startups repos, ranked by absolute lines changed" },
  { path: PERKS_JSON_PATH, what: "startup credit and perk programs, with requirements and traps" },
  { path: FAN_FAVORITES_JSON_PATH, what: "verified fan favorite aggregates, empty while ratings are collecting" },
  { path: AGENTS_JSON_PATH, what: "the 10 open-source Hero Agents, their roles, disclosures, app pages, repos and live MCP endpoints" },
] as const;

/** The fields every listing in /data/resources.json carries, in toGeoCard's order. */
export const CARD_FIELDS = [
  { key: "id", what: "a stable id, also the anchor r-<id> on Startup Resources" },
  { key: "name", what: "the organization or program name" },
  { key: "url", what: "its own website" },
  { key: "stage", what: "idea, launch, growth or support" },
  { key: "substage", what: "the group within that stage" },
  { key: "city", what: "the Colorado city, or statewide or online" },
  { key: "type", what: "the resource type, such as accelerator or investor" },
  { key: "description", what: "one sentence Colorado Startups wrote about it" },
  { key: "address", what: "optional verified Colorado street address for physical locations" },
  { key: "lat", what: "optional WGS84 latitude for verified physical locations" },
  { key: "lon", what: "optional WGS84 longitude for verified physical locations" },
  { key: "geo_source", what: "optional HTTPS source URL verifying the street address" },
] as const;

/** Title, author, source and license: optional credit text (CC0 does not require it). */
export function attributionText(site: URL): string {
  const page = new URL(DATA_PAGE_PATH, site).toString();
  return `${DATASET_NAME} by ${ORG_NAME} (${page}) is dedicated to the public domain under ${LICENSE.name} (${LICENSE.url}). Credit is welcome, not required.`;
}

/** The same optional credit as HTML, for a page footer or a dataset README. */
export function attributionHtml(site: URL): string {
  const page = new URL(DATA_PAGE_PATH, site).toString();
  const home = new URL("/", site).toString();
  return `<a href="${page}">${DATASET_NAME}</a> by <a href="${home}">${ORG_NAME}</a>, dedicated to the public domain under <a href="${LICENSE.url}">${LICENSE.name}</a>. Credit is welcome, not required.`;
}

/**
 * The schema.org Dataset for /data/. Colorado Startups appears only as
 * organizationRef, so the home page stays the one place its facts live (the
 * L15 entity-graph test). `dateModified` is the build day in Denver.
 */
export function datasetJsonLd(site: URL, opts: { dateModified: string }): Record<string, unknown> {
  const abs = (path: string) => new URL(path, site).toString();
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: DATASET_NAME,
    description: DATASET_DESCRIPTION,
    url: abs(DATA_PAGE_PATH),
    license: LICENSE.url,
    isAccessibleForFree: true,
    creator: organizationRef(site),
    publisher: organizationRef(site),
    spatialCoverage: { "@type": "Place", name: "Colorado" },
    dateModified: opts.dateModified,
    distribution: DATA_FILES.map((f) => ({
      "@type": "DataDownload",
      encodingFormat: "application/json",
      contentUrl: abs(f.path),
    })),
  };
}
