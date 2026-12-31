#!/usr/bin/env node
// Syncs canonical Colorado startup leaderboard data (companies, editions, and
// notes) from the public Colorado-Startups/startup-leaderboard GitHub Pages
// JSON feed into data/leaderboard/, after validating every record and running
// every rendered file through 04_tools/cs_site_lint.py.
//
//   node scripts/leaderboard/sync-startups.mjs              sync into data/leaderboard/
//   node scripts/leaderboard/sync-startups.mjs --prebuild   run only on Workers Builds
//                                                           (WORKERS_CI=1) or
//                                                           CS_LEADERBOARD_FETCH=1
//   node scripts/leaderboard/sync-startups.mjs --check      verify zero drift without writing
//
// Zero URL inputs from CLI/env: fetches only the fixed public Pages JSON URL.
//
// Exit codes follow the repo's checker contract:
//   0  synced cleanly, zero drift under --check, or skipped in --prebuild
//   1  drift detected under --check
//   2  usage error
//   3  could not check: fetch, parse, validation, or content gate failed;
//      existing files in data/leaderboard/ are left untouched.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CouldNotLint, lintStaged, termRuleIds } from "../canvas/lib/lint.mjs";
import { toYaml } from "../canvas/lib/yaml.mjs";

export const STARTUPS_FEED_URL =
  "https://colorado-startups.github.io/startup-leaderboard/startups.json";

export const EXIT = {
  OK: 0,
  DRIFT: 1,
  USAGE: 2,
  COULD_NOT_CHECK: 3,
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../..");
export const DATA_DIR = path.join(ROOT, "data/leaderboard");

export const MAX_FEED_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;
const USER_AGENT =
  "coloradostartups.org leaderboard sync (+https://coloradostartups.org/leaderboard/)";
const USAGE =
  "usage: node scripts/leaderboard/sync-startups.mjs [--prebuild] [--check]";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DASH_RE = /[\u2013\u2014]/;

const COMPANY_FIELD_ORDER = [
  "id",
  "name",
  "website",
  "hq_city",
  "founded_year",
  "sector",
  "stage",
  "funding_range",
  "description",
  "sources",
  "corridor",
  "address",
  "lat",
  "lon",
  "geo_source",
];

const EDITION_FIELD_ORDER = [
  "id",
  "title",
  "kind",
  "published",
  "summary",
  "method",
  "entries",
];

const HIGH_COMP_RANGES = new Set([
  "1-4",
  "5-14",
  "15-49",
  "50-149",
  "150-plus",
]);
const REVENUE_RANGES = new Set([
  "under-1m",
  "1m-5m",
  "5m-20m",
  "20m-100m",
  "over-100m",
]);
const EDITION_TIERS = new Set(["startup", "growth"]);
const EDITION_TRACKS = new Set(["cash-comp", "revenue", "funding", "fan-favorite"]);

const ALLOWED_CORRIDORS = new Set([
  "photon-mountain",
  "fluxon-ridge",
  "plasma-prairie",
  "neuron-basin",
  "graviton-upland",
  "therma-mesa",
  "zeolite-plateau",
  "elsewhere",
]);

const BANNED_SOURCE_HOSTS = [
  "crunchbase.com",
  "pitchbook.com",
  "cbinsights.com",
  "tracxn.com",
  "zoominfo.com",
  "owler.com",
  "apollo.io",
  "rocketreach.co",
  "linkedin.com",
  "wikipedia.org",
];

const NOTES_HEADER = [
  "Short public notes shown under a company on the board, keyed by company id.",
  "Facts only, each with its date. The data contract (site/test/unit/l2/data.test.ts)",
  "checks every key against data/leaderboard/companies/.",
];

class CouldNotSync extends Error {}

function isIsoDate(raw) {
  if (typeof raw !== "string" || !DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function parseHttpsHost(raw) {
  if (typeof raw !== "string") return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  return parsed.hostname.toLowerCase().replace(/\.+$/, "").replace(/^www\./, "");
}

function isBannedHost(host) {
  return BANNED_SOURCE_HOSTS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
}

function pickOrdered(obj, order) {
  const out = {};
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return out;
  for (const key of order) {
    const val = obj[key];
    if (val === undefined || val === null) continue;
    out[key] = val;
  }
  return out;
}

/** Fetches and validates the fixed public startups.json feed. */
export async function fetchStartupsFeed(
  url = STARTUPS_FEED_URL,
  fetchImpl = globalThis.fetch,
) {
  if (url !== STARTUPS_FEED_URL) {
    throw new CouldNotSync("refusing non-canonical feed URL");
  }
  let res;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        accept: "application/json",
        "user-agent": USER_AGENT,
      },
    });
  } catch (err) {
    throw new CouldNotSync(`feed fetch failed (${err.message})`);
  }
  if (!res.ok) {
    throw new CouldNotSync(`startups feed answered HTTP ${res.status}`);
  }
  const type = res.headers.get("content-type") ?? "";
  if (type && !/(application\/json|text\/plain)/i.test(type)) {
    throw new CouldNotSync(`startups feed answered ${type}, expected JSON`);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_FEED_BYTES) {
    throw new CouldNotSync(`startups feed is ${declared} bytes, over cap`);
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > MAX_FEED_BYTES) {
    throw new CouldNotSync("startups feed exceeded byte cap");
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CouldNotSync("startups feed is not valid JSON");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new CouldNotSync("startups feed must be a JSON object");
  }
  return data;
}

/** Projects canonical fields and validates companies, editions, and notes. */
export function normalizeAndValidateFeed(payload) {
  if (!Array.isArray(payload?.companies) || payload.companies.length === 0) {
    throw new CouldNotSync("startups feed contains zero companies");
  }
  if (!Array.isArray(payload?.editions) || payload.editions.length === 0) {
    throw new CouldNotSync("startups feed contains zero editions");
  }

  const errors = [];
  const companies = [];
  const companyIds = new Set();
  const seenWebsiteHosts = new Map();

  for (let i = 0; i < payload.companies.length; i += 1) {
    const c = pickOrdered(payload.companies[i], COMPANY_FIELD_ORDER);
    const label = typeof c.id === "string" && c.id ? c.id : `company[${i}]`;

    if (typeof c.id !== "string" || !SLUG_RE.test(c.id)) {
      errors.push(`${label}: invalid id ${JSON.stringify(c.id)}`);
      continue;
    }
    if (companyIds.has(c.id)) {
      errors.push(`${label}: duplicate company id`);
      continue;
    }
    companyIds.add(c.id);

    if (typeof c.name !== "string" || c.name.length < 1 || c.name.length > 120) {
      errors.push(`${label}: invalid name`);
    }
    const websiteHost = parseHttpsHost(c.website);
    if (!websiteHost) {
      errors.push(`${label}: website must be an https URL`);
    } else if (seenWebsiteHosts.has(websiteHost)) {
      errors.push(`${label}: duplicate website host ${websiteHost} (already used by ${seenWebsiteHosts.get(websiteHost)})`);
    } else {
      seenWebsiteHosts.set(websiteHost, c.id);
    }

    if (typeof c.hq_city !== "string" || c.hq_city.length < 1 || c.hq_city.length > 60) {
      errors.push(`${label}: invalid hq_city`);
    }
    if (typeof c.sector !== "string" || c.sector.length < 1 || c.sector.length > 60) {
      errors.push(`${label}: invalid sector`);
    }
    if (
      typeof c.description !== "string" ||
      c.description.length < 1 ||
      c.description.length > 220
    ) {
      errors.push(`${label}: invalid description length`);
    } else {
      if (!c.description.trim().endsWith(".")) {
        errors.push(`${label}: description must end with a period`);
      }
      if (/\d/.test(c.description)) {
        errors.push(`${label}: description must not contain figures`);
      }
      if (DASH_RE.test(c.description)) {
        errors.push(`${label}: description must not contain em or en dashes`);
      }
    }

    if (!Array.isArray(c.sources) || c.sources.length === 0) {
      errors.push(`${label}: sources must be a non-empty array`);
    } else {
      for (const src of c.sources) {
        const host = parseHttpsHost(src);
        if (!host) {
          errors.push(`${label}: source must be an https URL (${JSON.stringify(src)})`);
        } else if (isBannedHost(host)) {
          errors.push(`${label}: banned source host ${host}`);
        }
      }
    }

    if (c.founded_year !== undefined) {
      if (
        typeof c.founded_year !== "number" ||
        !Number.isInteger(c.founded_year) ||
        c.founded_year < 1950 ||
        c.founded_year > 2100
      ) {
        errors.push(`${label}: invalid founded_year ${JSON.stringify(c.founded_year)}`);
      }
    }
    if (c.corridor !== undefined && !ALLOWED_CORRIDORS.has(c.corridor)) {
      errors.push(`${label}: unknown corridor ${JSON.stringify(c.corridor)}`);
    }
    if (c.stage !== undefined && (typeof c.stage !== "string" || c.stage.length < 1 || c.stage.length > 60)) {
      errors.push(`${label}: invalid stage`);
    }
    if (
      c.funding_range !== undefined &&
      (typeof c.funding_range !== "string" || c.funding_range.length < 1 || c.funding_range.length > 60)
    ) {
      errors.push(`${label}: invalid funding_range`);
    }
    if (
      c.address !== undefined &&
      (typeof c.address !== "string" || c.address.length < 1 || c.address.length > 200)
    ) {
      errors.push(`${label}: invalid address`);
    }
    if (c.lat !== undefined || c.lon !== undefined) {
      if (
        typeof c.lat !== "number" ||
        !Number.isFinite(c.lat) ||
        c.lat < -90 ||
        c.lat > 90 ||
        typeof c.lon !== "number" ||
        !Number.isFinite(c.lon) ||
        c.lon < -180 ||
        c.lon > 180
      ) {
        errors.push(`${label}: invalid lat/lon pair`);
      }
    }
    if (c.geo_source !== undefined && !parseHttpsHost(c.geo_source)) {
      errors.push(`${label}: geo_source must be an https URL`);
    }

    companies.push(c);
  }

  companies.sort((a, b) => String(a.id).localeCompare(String(b.id), "en"));

  const editions = [];
  const editionIds = new Set();
  for (let i = 0; i < payload.editions.length; i += 1) {
    const e = pickOrdered(payload.editions[i], EDITION_FIELD_ORDER);
    const label = typeof e.id === "string" && e.id ? e.id : `edition[${i}]`;

    if (typeof e.id !== "string" || !SLUG_RE.test(e.id)) {
      errors.push(`${label}: invalid edition id`);
      continue;
    }
    if (editionIds.has(e.id)) {
      errors.push(`${label}: duplicate edition id`);
      continue;
    }
    editionIds.add(e.id);

    if (typeof e.title !== "string" || e.title.length < 1 || e.title.length > 120) {
      errors.push(`${label}: invalid edition title`);
    }
    // Upstream startup-leaderboard uses "ranked"; Website EditionSchema uses "verified".
    const wasUpstreamRanked = e.kind === "ranked";
    if (wasUpstreamRanked) e.kind = "verified";
    if (e.kind !== "honorees" && e.kind !== "verified") {
      errors.push(`${label}: invalid edition kind ${JSON.stringify(e.kind)}`);
    }
    if (!isIsoDate(e.published)) {
      errors.push(`${label}: invalid published date ${JSON.stringify(e.published)}`);
    }
    if (typeof e.summary !== "string" || e.summary.length > 400) {
      errors.push(`${label}: invalid edition summary`);
    }
    if (typeof e.method !== "string" || e.method.length > 1200) {
      errors.push(`${label}: invalid edition method`);
    }
    if (!Array.isArray(e.entries) || e.entries.length === 0) {
      errors.push(`${label}: edition entries must be non-empty`);
    } else {
      const seenPairs = new Set();
      const cleanedEntries = [];
      for (const rawEntry of e.entries) {
        if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
          errors.push(`${label}: invalid edition entry`);
          continue;
        }
        const entry = pickOrdered(rawEntry, [
          "company",
          "group",
          "rank",
          "tier",
          "high_comp_range",
          "growth_pct",
          "revenue_range",
          "funding_growth_pct",
          "funding_range",
          "track",
        ]);
        if (typeof entry.company !== "string" || !companyIds.has(entry.company)) {
          errors.push(`${label}: edition entry references unknown company ${JSON.stringify(entry.company)}`);
        }
        if (typeof entry.group !== "string" || entry.group.length < 1 || entry.group.length > 60) {
          errors.push(`${label}: edition entry invalid group`);
        }
        const pairKey = `${entry.group}/${entry.company}`;
        if (seenPairs.has(pairKey)) {
          errors.push(`${label}: duplicate edition entry ${pairKey}`);
        }
        seenPairs.add(pairKey);

        if (e.kind === "honorees") {
          if (
            entry.rank !== undefined ||
            entry.high_comp_range !== undefined ||
            entry.growth_pct !== undefined ||
            entry.revenue_range !== undefined
          ) {
            errors.push(`${label}: honorees entry ${pairKey} must not carry ranking fields`);
          }
        } else {
          if (wasUpstreamRanked && (typeof entry.rank !== "number" || !Number.isInteger(entry.rank) || entry.rank <= 0)) {
            errors.push(`${label}: ranked entry ${pairKey} requires a positive integer rank`);
          }
          if (entry.rank !== undefined && (typeof entry.rank !== "number" || !Number.isInteger(entry.rank) || entry.rank <= 0)) {
            errors.push(`${label}: verified entry ${pairKey} has invalid rank ${JSON.stringify(entry.rank)}`);
          }
          if (entry.tier !== undefined && !EDITION_TIERS.has(entry.tier)) {
            errors.push(`${label}: verified entry ${pairKey} has invalid tier ${JSON.stringify(entry.tier)}`);
          }
          if (entry.high_comp_range !== undefined && !HIGH_COMP_RANGES.has(entry.high_comp_range)) {
            errors.push(`${label}: verified entry ${pairKey} has invalid high_comp_range ${JSON.stringify(entry.high_comp_range)}`);
          }
          if (entry.growth_pct !== undefined && (typeof entry.growth_pct !== "number" || !Number.isFinite(entry.growth_pct))) {
            errors.push(`${label}: verified entry ${pairKey} has invalid growth_pct`);
          }
          if (entry.revenue_range !== undefined && !REVENUE_RANGES.has(entry.revenue_range)) {
            errors.push(`${label}: verified entry ${pairKey} has invalid revenue_range ${JSON.stringify(entry.revenue_range)}`);
          }
          if (
            entry.funding_growth_pct !== undefined &&
            (typeof entry.funding_growth_pct !== "number" || !Number.isFinite(entry.funding_growth_pct))
          ) {
            errors.push(`${label}: verified entry ${pairKey} has invalid funding_growth_pct`);
          }
          if (
            entry.funding_range !== undefined &&
            (typeof entry.funding_range !== "string" || entry.funding_range.length < 1 || entry.funding_range.length > 60)
          ) {
            errors.push(`${label}: verified entry ${pairKey} has invalid funding_range`);
          }
          if (entry.track !== undefined && !EDITION_TRACKS.has(entry.track)) {
            errors.push(`${label}: verified entry ${pairKey} has invalid track ${JSON.stringify(entry.track)}`);
          }
        }
        cleanedEntries.push(entry);
      }
      e.entries = cleanedEntries;
    }

    editions.push(e);
  }
  editions.sort((a, b) => String(a.id).localeCompare(String(b.id), "en"));

  const notes = {};
  const rawNotes = payload.notes ?? {};
  if (!rawNotes || typeof rawNotes !== "object" || Array.isArray(rawNotes)) {
    errors.push("notes: expected a flat object keyed by company id");
  } else {
    for (const id of Object.keys(rawNotes).sort((a, b) => a.localeCompare(b, "en"))) {
      const note = rawNotes[id];
      if (!companyIds.has(id)) {
        errors.push(`notes.${id}: unknown company id`);
        continue;
      }
      if (typeof note !== "string" || note.trim() === "" || note.trim().length > 120) {
        errors.push(`notes.${id}: note must be 1..120 chars`);
        continue;
      }
      const trimmed = note.trim();
      if (!/\d{4}-\d{2}-\d{2}/.test(trimmed)) {
        errors.push(`notes.${id}: note must include YYYY-MM-DD date`);
      }
      if (DASH_RE.test(trimmed)) {
        errors.push(`notes.${id}: note must not contain em or en dashes`);
      }
      notes[id] = trimmed;
    }
  }

  if (errors.length > 0) {
    throw new CouldNotSync(
      `validation failed (${errors.length} error(s)): ${errors.slice(0, 10).join("; ")}`,
    );
  }

  return { companies, editions, notes };
}

/** Renders normalized feed data into a Map of relative paths (under data/leaderboard/) to YAML text. */
export function renderLeaderboardFiles({ companies, editions, notes }) {
  const files = new Map();
  for (const company of companies) {
    files.set(`companies/${company.id}.yaml`, toYaml(company));
  }
  for (const edition of editions) {
    files.set(`editions/${edition.id}.yaml`, toYaml(edition));
  }
  files.set("notes.yaml", toYaml(notes, NOTES_HEADER));
  return files;
}

/** Runs 04_tools/cs_site_lint.py on every staged leaderboard YAML file; throws CouldNotSync on any FAIL or term-rule hit. */
function gateRenderedFiles(files, { repoRoot, python }) {
  const staged = [...files.entries()].map(([rel, text]) => ({
    rel: path.posix.join("data/leaderboard", rel),
    text,
  }));
  const findings = lintStaged(staged, { repoRoot, python });
  const terms = termRuleIds(repoRoot);
  const blocked = [];
  for (const [id, list] of findings.entries()) {
    const hits = list.filter((f) => f.severity === "FAIL" || terms.has(f.check));
    if (hits.length > 0) {
      const checks = [...new Set(hits.map((f) => `${f.check} (${f.severity})`))].join(", ");
      blocked.push(`${id}: ${checks}`);
    }
  }
  if (blocked.length > 0) {
    throw new CouldNotSync(
      `content gate blocked ${blocked.length} file(s): ${blocked.slice(0, 10).join("; ")}`,
    );
  }
}

function readExistingLeaderboardFiles(outDir) {
  const existing = new Map();
  for (const sub of ["companies", "editions"]) {
    const dir = path.join(outDir, sub);
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir)) {
      if (!file.endsWith(".yaml")) continue;
      const rel = `${sub}/${file}`;
      existing.set(rel, readFileSync(path.join(dir, file), "utf8"));
    }
  }
  const notesPath = path.join(outDir, "notes.yaml");
  if (existsSync(notesPath)) {
    existing.set("notes.yaml", readFileSync(notesPath, "utf8"));
  }
  return existing;
}

/** Plans and optionally writes leaderboard YAML files, returning counts. */
export function applyLeaderboardSync(files, outDir, { dryRun = false } = {}) {
  const existing = readExistingLeaderboardFiles(outDir);
  const added = [];
  const updated = [];
  const removed = [];
  let unchanged = 0;

  for (const [rel, text] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0], "en"))) {
    if (!existing.has(rel)) added.push({ rel, text });
    else if (existing.get(rel) !== text) updated.push({ rel, text });
    else unchanged += 1;
  }
  for (const rel of [...existing.keys()].sort((a, b) => a.localeCompare(b, "en"))) {
    if (!files.has(rel)) removed.push(rel);
  }

  if (!dryRun) {
    for (const item of [...added, ...updated]) {
      const dest = path.join(outDir, item.rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, item.text, "utf8");
    }
    for (const rel of removed) {
      unlinkSync(path.join(outDir, rel));
    }
  }

  return {
    added,
    updated,
    removed,
    unchanged,
    totalFiles: files.size,
  };
}

/** Fetches, validates, content-gates, and syncs (or checks) data/leaderboard/. */
export async function syncStartups({
  fetchImpl = globalThis.fetch,
  outDir = DATA_DIR,
  python = "python3",
  repoRoot = ROOT,
  url = STARTUPS_FEED_URL,
  checkOnly = false,
  log = console.log,
} = {}) {
  const keepNote = `Kept ${path.relative(repoRoot, outDir) || outDir} as it was.`;
  try {
    const payload = await fetchStartupsFeed(url, fetchImpl);
    const normalized = normalizeAndValidateFeed(payload);
    const files = renderLeaderboardFiles(normalized);
    gateRenderedFiles(files, { repoRoot, python });
    const plan = applyLeaderboardSync(files, outDir, { dryRun: checkOnly });
    const drifted = plan.added.length + plan.updated.length + plan.removed.length;
    const mode = checkOnly ? "check" : "sync";
    log(
      `leaderboard: ${mode} ${normalized.companies.length} companies, ` +
        `${normalized.editions.length} edition(s), ${Object.keys(normalized.notes).length} note(s) ` +
        `(${plan.added.length} added, ${plan.updated.length} updated, ${plan.removed.length} removed, ${plan.unchanged} unchanged).`,
    );
    if (checkOnly && drifted > 0) return EXIT.DRIFT;
    return EXIT.OK;
  } catch (err) {
    if (err instanceof CouldNotSync || err instanceof CouldNotLint) {
      log(`leaderboard: sync skipped: ${err.message}. ${keepNote}`);
    } else {
      log(`leaderboard: sync skipped: ${err?.stack ?? err}. ${keepNote}`);
    }
    return EXIT.COULD_NOT_CHECK;
  }
}

export async function main(argv = process.argv.slice(2), env = process.env, deps = {}) {
  const log = deps.log ?? console.log;
  let prebuild = false;
  let checkOnly = false;
  for (const arg of argv) {
    if (arg === "--help") {
      log(USAGE);
      return EXIT.OK;
    }
    if (arg === "--prebuild") prebuild = true;
    else if (arg === "--check") checkOnly = true;
    else {
      log(`leaderboard: unknown option ${arg}. ${USAGE}`);
      return EXIT.USAGE;
    }
  }
  if (prebuild && checkOnly) {
    log(`leaderboard: --prebuild cannot be combined with --check. ${USAGE}`);
    return EXIT.USAGE;
  }
  if (prebuild && env.WORKERS_CI !== "1" && env.CS_LEADERBOARD_FETCH !== "1") {
    log(
      "leaderboard: not on Workers Builds, skipping feed sync. Set CS_LEADERBOARD_FETCH=1 to refresh it.",
    );
    return EXIT.OK;
  }
  return syncStartups({ ...deps, checkOnly, log });
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await main();
}
