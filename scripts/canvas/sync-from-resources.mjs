#!/usr/bin/env node
// Syncs canonical resource records from Colorado-Startups/resources into
// data/resources/, stripping derived feed fields and writing canonical YAML
// via scripts/canvas/lib/yaml.mjs (recordYaml).
//
//   node scripts/canvas/sync-from-resources.mjs [--from-feed URL | --from-dir DIR]
//                                               [--target DIR] [--check] [--dry-run]
//
// Defaults:
//   --from-feed  https://colorado-startups.github.io/resources/resources.json
//   --target     <repo>/data/resources
//
// Exit codes:
//   0  synced cleanly (or zero drift with --check, or planned with --dry-run)
//   1  drift detected under --check, or record validation failed
//   2  usage error or disallowed feed URL
//   3  could not read source directory, fetch feed, or write target

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { parse } from "yaml";

import { dedupeKey } from "./lib/url.mjs";
import { FIELD_ORDER, recordYaml } from "./lib/yaml.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");

export const DEFAULT_FEED_URL = "https://colorado-startups.github.io/resources/resources.json";
export const ALLOWED_FEED_HOSTS = new Set(["colorado-startups.github.io"]);
export const STAGES = ["idea", "launch", "growth", "support"];
export const SUBSTAGES = {
  idea: ["educate", "validate"],
  launch: ["develop", "investors", "service-providers"],
  growth: ["investors", "service-providers"],
  support: ["evangelists", "organizations"],
};
export const RESOURCE_TYPES = [
  "accelerator",
  "incubator",
  "coworking",
  "education",
  "event",
  "community",
  "investor",
  "service-provider",
  "government",
  "university",
  "nonprofit",
  "media",
  "tool",
  "other",
];
const STATUSES = new Set(["active", "review", "dead"]);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DISALLOWED_URL_RE = /crunchbase\.com|coloradostartups\.org/i;
const DESC_URL_RE = /https?:|www\./i;
const DESC_DASH_RE = /\u2014|\s\u2013\s/;
const AGENT = "cs-website-resources-sync (+https://github.com/Colorado-Startups/website)";

const STAGE_SET = new Set(STAGES);
const TYPE_SET = new Set(RESOURCE_TYPES);

function isIsoDate(raw) {
  if (typeof raw !== "string" || !DATE_RE.test(raw)) return false;
  const [y, m, d] = raw.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function errText(err) {
  return err instanceof Error ? err.message : String(err);
}

function usage(msg) {
  if (msg) console.error(`usage error: ${msg}`);
  console.error(
    "usage: node scripts/canvas/sync-from-resources.mjs [--from-feed URL | --from-dir DIR] [--target DIR] [--check] [--dry-run]",
  );
  return 2;
}

function isHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** Validates that a feed URL uses HTTPS and targets an allowlisted host. */
export function assertAllowedFeedUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`invalid feed URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`feed URL must use https: ${rawUrl}`);
  }
  if (!ALLOWED_FEED_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`feed host not allowed: ${parsed.hostname}`);
  }
  return parsed.href;
}

/** Keeps only canonical ResourceSchema fields from FIELD_ORDER, dropping null/undefined and derived fields. */
export function pickCanonicalFields(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const key of FIELD_ORDER) {
    const val = raw[key];
    if (val === undefined || val === null) continue;
    out[key] = val;
  }
  return out;
}

/** Validates sanitized resource records against ResourceSchema and records.test.ts invariants. */
export function validateCanonicalRecords(records) {
  const errors = [];
  if (!Array.isArray(records) || records.length === 0) {
    return ["source contains zero resource records; refusing to wipe target"];
  }
  const seenIds = new Set();
  const seenUrls = new Set();

  for (let i = 0; i < records.length; i += 1) {
    const r = records[i];
    const label = typeof r?.id === "string" && r.id ? r.id : `record[${i}]`;

    if (typeof r?.id !== "string" || r.id.length === 0 || r.id.length > 80 || !SLUG_RE.test(r.id)) {
      errors.push(`${label}: invalid id ${JSON.stringify(r?.id)}`);
      continue;
    }
    if (seenIds.has(r.id)) errors.push(`${label}: duplicate id`);
    seenIds.add(r.id);

    if (typeof r.name !== "string" || r.name.length < 1 || r.name.length > 120) {
      errors.push(`${label}: invalid name`);
    }
    if (!isHttpUrl(r.url)) {
      errors.push(`${label}: invalid url ${JSON.stringify(r.url)}`);
    } else {
      if (DISALLOWED_URL_RE.test(r.url)) errors.push(`${label}: disallowed url host ${r.url}`);
      const dk = dedupeKey(r.url);
      if (seenUrls.has(dk)) errors.push(`${label}: duplicate url key ${dk}`);
      seenUrls.add(dk);
    }

    if (!STAGE_SET.has(r.stage)) {
      errors.push(`${label}: invalid stage ${JSON.stringify(r.stage)}`);
    } else if (!SUBSTAGES[r.stage].includes(r.substage)) {
      errors.push(`${label}: substage ${JSON.stringify(r.substage)} does not belong to stage ${r.stage}`);
    }

    if (typeof r.city !== "string" || r.city.length < 1 || r.city.length > 60) {
      errors.push(`${label}: invalid city`);
    }
    if (!TYPE_SET.has(r.type)) {
      errors.push(`${label}: invalid type ${JSON.stringify(r.type)}`);
    }
    if (typeof r.description !== "string" || r.description.length < 1 || r.description.length > 220) {
      errors.push(`${label}: invalid description length`);
    } else {
      if (DESC_URL_RE.test(r.description)) errors.push(`${label}: description contains URL`);
      if (DESC_DASH_RE.test(r.description)) errors.push(`${label}: description contains em dash or spaced en dash`);
    }

    if (r.tags !== undefined) {
      if (!Array.isArray(r.tags) || r.tags.length > 8 || r.tags.some((t) => typeof t !== "string" || t.length > 40)) {
        errors.push(`${label}: invalid tags`);
      }
    }
    if (typeof r.source !== "string" || r.source.length === 0 || r.source.length > 40 || !SLUG_RE.test(r.source)) {
      errors.push(`${label}: invalid source ${JSON.stringify(r.source)}`);
    }
    const status = r.status ?? "active";
    if (!STATUSES.has(status)) {
      errors.push(`${label}: invalid status ${JSON.stringify(r.status)}`);
    }
    if (r.last_checked !== undefined && !isIsoDate(r.last_checked)) {
      errors.push(`${label}: invalid last_checked ${JSON.stringify(r.last_checked)}`);
    }
    if (r.source === "canvas-2026" && !r.last_checked) {
      errors.push(`${label}: canvas-2026 record missing last_checked`);
    }
    if (r.added !== undefined && !isIsoDate(r.added)) {
      errors.push(`${label}: invalid added ${JSON.stringify(r.added)}`);
    }
    if (r.address !== undefined && (typeof r.address !== "string" || r.address.length < 1 || r.address.length > 200)) {
      errors.push(`${label}: invalid address`);
    }
    if (r.lat !== undefined && (typeof r.lat !== "number" || !Number.isFinite(r.lat) || r.lat < -90 || r.lat > 90)) {
      errors.push(`${label}: invalid lat`);
    }
    if (r.lon !== undefined && (typeof r.lon !== "number" || !Number.isFinite(r.lon) || r.lon < -180 || r.lon > 180)) {
      errors.push(`${label}: invalid lon`);
    }
    if (r.geo_source !== undefined && !isHttpUrl(r.geo_source)) {
      errors.push(`${label}: invalid geo_source`);
    }
  }

  return errors;
}

/** Reads resource YAML files from <dir>/data/resources or <dir>. */
export function readRecordsFromDir(inputDir) {
  const nested = path.join(inputDir, "data", "resources");
  const base = existsSync(nested) ? nested : inputDir;
  const records = [];
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const stageDir = path.join(base, entry.name);
    for (const file of readdirSync(stageDir).sort()) {
      if (!/\.ya?ml$/.test(file)) continue;
      const parsed = parse(readFileSync(path.join(stageDir, file), "utf8"));
      records.push(pickCanonicalFields(parsed));
    }
  }
  return records.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

/** Fetches and sanitizes resource records from the allowlisted GitHub Pages JSON feed. */
export async function readRecordsFromFeed(feedUrl = DEFAULT_FEED_URL, fetchImpl = fetch) {
  const safeUrl = assertAllowedFeedUrl(feedUrl);
  const res = await fetchImpl(safeUrl, {
    method: "GET",
    headers: { "user-agent": AGENT, accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status !== 200) throw new Error(`feed returned HTTP ${res.status} for ${safeUrl}`);
  const payload = await res.json();
  const list = Array.isArray(payload) ? payload : payload?.resources;
  if (!Array.isArray(list)) throw new Error(`feed payload missing resources array: ${safeUrl}`);
  if (list.length === 0) throw new Error(`feed returned zero resources: ${safeUrl}`);
  return list.map((item) => pickCanonicalFields(item)).sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

function readExistingYamlFiles(targetDir) {
  const existing = new Map();
  if (!existsSync(targetDir)) return existing;
  for (const entry of readdirSync(targetDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const stageDir = path.join(targetDir, entry.name);
    for (const file of readdirSync(stageDir)) {
      if (!file.endsWith(".yaml")) continue;
      const rel = `${entry.name}/${file}`;
      existing.set(rel, readFileSync(path.join(stageDir, file), "utf8"));
    }
  }
  return existing;
}

/** Computes add, update, remove, and unchanged operations for targetDir without mutating disk. */
export function planResourceSync(records, targetDir) {
  const desired = new Map();
  for (const r of records) {
    const rel = `${r.stage}/${r.id}.yaml`;
    desired.set(rel, recordYaml(r));
  }
  const existing = readExistingYamlFiles(targetDir);
  const add = [];
  const update = [];
  const remove = [];
  let unchanged = 0;

  for (const [rel, text] of [...desired.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (!existing.has(rel)) add.push({ rel, text });
    else if (existing.get(rel) !== text) update.push({ rel, text });
    else unchanged += 1;
  }
  for (const rel of [...existing.keys()].sort()) {
    if (!desired.has(rel)) remove.push(rel);
  }
  return { add, update, remove, unchanged, total: desired.size };
}

/** Applies a planned sync to targetDir, creating stage folders as needed and preserving non-.yaml files. */
export function syncResources(records, targetDir, { dryRun = false } = {}) {
  const plan = planResourceSync(records, targetDir);
  if (!dryRun) {
    for (const item of [...plan.add, ...plan.update]) {
      const dest = path.join(targetDir, item.rel);
      mkdirSync(path.dirname(dest), { recursive: true });
      writeFileSync(dest, item.text, "utf8");
    }
    for (const rel of plan.remove) {
      unlinkSync(path.join(targetDir, rel));
    }
  }
  return plan;
}

function summaryLine(mode, plan) {
  return (
    `resources-sync (${mode}): ${plan.total} total, ` +
    `${plan.add.length} added, ${plan.update.length} updated, ` +
    `${plan.remove.length} removed, ${plan.unchanged} unchanged`
  );
}

/**
 * CLI entrypoint.
 * @param {string[]} argv
 * @param {{ fetchImpl?: typeof fetch, targetDir?: string, log?: (s: string) => void, error?: (s: string) => void }} [deps]
 */
export async function main(argv, deps = {}) {
  const log = deps.log ?? ((s) => console.log(s));
  const error = deps.error ?? ((s) => console.error(s));

  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: false,
      strict: true,
      options: {
        "from-dir": { type: "string" },
        "from-feed": { type: "string" },
        target: { type: "string" },
        check: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
      },
    });
  } catch (err) {
    return usage(errText(err));
  }

  const args = parsed.values;
  if (args["from-dir"] && args["from-feed"]) {
    return usage("pass either --from-dir or --from-feed, not both");
  }

  const targetDir = args.target ?? deps.targetDir ?? path.join(ROOT, "data/resources");
  const checkOnly = Boolean(args.check);
  const dryRun = Boolean(args["dry-run"]) || checkOnly;

  let records;
  try {
    if (args["from-dir"]) {
      records = readRecordsFromDir(args["from-dir"]);
    } else {
      const feedUrl = args["from-feed"] ?? DEFAULT_FEED_URL;
      records = await readRecordsFromFeed(feedUrl, deps.fetchImpl ?? fetch);
    }
  } catch (err) {
    const msg = errText(err);
    if (/invalid feed URL|must use https|not allowed/.test(msg)) {
      error(`resources-sync: ${msg}`);
      return 2;
    }
    error(`resources-sync: failed to read source: ${msg}`);
    return 3;
  }

  const errors = validateCanonicalRecords(records);
  if (errors.length > 0) {
    error(`resources-sync: validation failed (${errors.length} errors):`);
    for (const e of errors.slice(0, 20)) error(`  - ${e}`);
    return 1;
  }

  let plan;
  try {
    plan = syncResources(records, targetDir, { dryRun });
  } catch (err) {
    error(`resources-sync: failed writing target: ${errText(err)}`);
    return 3;
  }

  const mode = checkOnly ? "check" : dryRun ? "dry-run" : "apply";
  log(summaryLine(mode, plan));
  const drifted = plan.add.length + plan.update.length + plan.remove.length > 0;
  if (checkOnly && drifted) return 1;
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err instanceof Error ? err.stack : err);
      process.exit(1);
    },
  );
}
