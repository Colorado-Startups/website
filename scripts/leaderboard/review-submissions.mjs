#!/usr/bin/env node
// Private local D1 verification and 90-day purge CLI for Colorado Startups
// Leaderboard nominations. Authenticates via existing local Wrangler/Cloudflare
// OAuth login (zero new web admin login pages, zero PII written to disk or git).
//
// Usage:
//   node scripts/leaderboard/review-submissions.mjs summary [--edition <id>] [--status <status>] [--json] [--dry-run] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs inspect-contact --id <int> [--dry-run | --execute] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs export-ranges --edition <id> [--status verified] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs assign-edition --edition <id> [--before 2027-04-01] [--dry-run | --execute] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs set-status --id <int> --status <verifying|verified|declined> [--dry-run | --execute] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs purge-edition --edition <id> --published <YYYY-MM-DD> [--dry-run | --execute] [--force-early] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs sweep-unclaimed [--dry-run | --execute] [--env staging] [--local]
//   node scripts/leaderboard/review-submissions.mjs --help
//
// Exit codes:
//   0  success
//   2  usage error (invalid flag, slug, date, status, or row id)
//   3  could not run (Wrangler failure, early purge guard, or verification mismatch)

import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXIT = {
  OK: 0,
  USAGE: 2,
  COULD_NOT_RUN: 3,
};

export const HIGH_COMP_RANGES = [
  "1-4",
  "5-14",
  "15-49",
  "50-149",
  "150-plus",
];

export const HIGH_COMP_RANGE_LABELS = {
  "1-4": "1 to 4",
  "5-14": "5 to 14",
  "15-49": "15 to 49",
  "50-149": "50 to 149",
  "150-plus": "150+",
};

export const REVENUE_RANGES = [
  "under-1m",
  "1m-5m",
  "5m-20m",
  "20m-100m",
  "over-100m",
];

export const RANGE_LABELS = {
  "under-1m": "Under $1M",
  "1m-5m": "$1M to $5M",
  "5m-20m": "$5M to $20M",
  "20m-100m": "$20M to $100M",
  "over-100m": "Over $100M",
};

export const PURGE_AFTER_PUBLISH_DAYS = 90;
export const UNCLAIMED_SWEEP_DAYS = 180;
export const DEFAULT_NOMINATIONS_CUTOFF = "2027-04-01";

export const VALID_STATUSES = new Set([
  "new",
  "verifying",
  "verified",
  "declined",
]);
export const VALID_MUTABLE_STATUSES = new Set([
  "verifying",
  "verified",
  "declined",
]);

export const SENSITIVE_PAYLOAD_FIELDS = [
  "high_comp_employees_over_220k",
  "past_year_revenue_usd",
  "past_year_funding_usd",
  "past_year_costs_usd",
  "fte_headcount",
  "funding_verification_url",
  "base_year_revenue_usd",
  "current_year_revenue_usd",
  "base_year_funding_usd",
  "current_3yr_funding_usd",
  "contact_name",
  "contact_email",
];

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, "../..");

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const MS_PER_DAY = 86_400_000;

const USAGE = [
  "usage: node scripts/leaderboard/review-submissions.mjs <command> [options]",
  "",
  "commands:",
  "  summary [--edition <id>] [--status <status>] [--json] [--dry-run]",
  "  inspect-contact --id <int> [--dry-run | --execute]",
  "  export-ranges --edition <id> [--status verified]",
  "  assign-edition --edition <id> [--before 2027-04-01] [--dry-run | --execute]",
  "  set-status --id <int> --status <verifying|verified|declined> [--dry-run | --execute]",
  "  purge-edition --edition <id> --published <YYYY-MM-DD> [--dry-run | --execute] [--force-early]",
  "  sweep-unclaimed [--dry-run | --execute]",
  "",
  "common options:",
  "  --env <production|staging>  target D1 environment (default: production)",
  "  --local                     target local Wrangler D1 instead of --remote",
  "  --help                      show this help text",
].join("\n");

class UsageError extends Error {}
class CouldNotRun extends Error {}

export function isValidSlug(value) {
  return typeof value === "string" && value.length <= 64 && SLUG_RE.test(value);
}

export function isValidIsoDate(value) {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidRowId(value) {
  const s = String(value);
  return POSITIVE_INT_RE.test(s) && Number.isSafeInteger(Number(s));
}

export function isValidStatus(value) {
  return typeof value === "string" && VALID_STATUSES.has(value);
}

export function isValidEnv(value) {
  return value === "production" || value === "staging";
}

function assertSlug(value, label = "edition") {
  if (!isValidSlug(value)) {
    throw new UsageError(`invalid ${label} slug: expected lowercase hyphenated identifier`);
  }
}

function assertIsoDate(value, label = "date") {
  if (!isValidIsoDate(value)) {
    throw new UsageError(`invalid ${label}: expected YYYY-MM-DD calendar date`);
  }
}

function assertRowId(value) {
  if (!isValidRowId(value)) {
    throw new UsageError("invalid --id: expected a positive integer");
  }
  return Number(value);
}

function assertStatus(value, mutableOnly = false) {
  const set = mutableOnly ? VALID_MUTABLE_STATUSES : VALID_STATUSES;
  if (typeof value !== "string" || !set.has(value)) {
    throw new UsageError(
      `invalid --status: expected one of ${[...set].join(", ")}`,
    );
  }
}

function assertEnv(value) {
  if (!isValidEnv(value)) {
    throw new UsageError("invalid --env: expected production or staging");
  }
}

function databaseNameForEnv(envName) {
  assertEnv(envName);
  return envName === "staging" ? "coloradostartups-staging" : "coloradostartups";
}

function jsonRemoveList() {
  return SENSITIVE_PAYLOAD_FIELDS.map((field) => `'$.${field}'`).join(",");
}

function jsonExtractAnySensitiveClause() {
  return SENSITIVE_PAYLOAD_FIELDS.map(
    (field) => `json_extract(payload,'$.${field}') IS NOT NULL`,
  ).join(" OR ");
}

/** Maps a finite nonnegative qualifying headcount to HIGH_COMP_RANGES, or null for 0. */
export function bucketHeadcountRange(count) {
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
    throw new RangeError("count must be a nonnegative safe integer");
  }
  if (count === 0) return null;
  if (count <= 4) return "1-4";
  if (count <= 14) return "5-14";
  if (count <= 49) return "15-49";
  if (count <= 149) return "50-149";
  return "150-plus";
}

function sqlHeadcountRangeCase(expr) {
  return [
    "CASE",
    `WHEN typeof(${expr}) NOT IN ('integer') OR (${expr}) <= 0 THEN NULL`,
    `WHEN (${expr}) <= 4 THEN '1-4'`,
    `WHEN (${expr}) <= 14 THEN '5-14'`,
    `WHEN (${expr}) <= 49 THEN '15-49'`,
    `WHEN (${expr}) <= 149 THEN '50-149'`,
    "ELSE '150-plus'",
    "END",
  ].join(" ");
}

function parseHeadcountRangeField(value) {
  return typeof value === "string" && HIGH_COMP_RANGES.includes(value) ? value : null;
}

function sqlUsdRangeCase(expr) {
  return [
    "CASE",
    `WHEN typeof(${expr}) NOT IN ('integer','real') OR (${expr}) < 0 THEN NULL`,
    `WHEN (${expr}) < 1000000 THEN 'under-1m'`,
    `WHEN (${expr}) < 5000000 THEN '1m-5m'`,
    `WHEN (${expr}) < 20000000 THEN '5m-20m'`,
    `WHEN (${expr}) < 100000000 THEN '20m-100m'`,
    "ELSE 'over-100m'",
    "END",
  ].join(" ");
}

/** Maps a finite nonnegative USD amount to one of REVENUE_RANGES. */
export function bucketUsdRange(amountUsd) {
  if (typeof amountUsd !== "number" || !Number.isFinite(amountUsd) || amountUsd < 0) {
    throw new RangeError("amountUsd must be a finite nonnegative number");
  }
  if (amountUsd < 1_000_000) return "under-1m";
  if (amountUsd < 5_000_000) return "1m-5m";
  if (amountUsd < 20_000_000) return "5m-20m";
  if (amountUsd < 100_000_000) return "20m-100m";
  return "over-100m";
}

/** Returns a human-readable label for a range slug, or a status placeholder. */
export function formatRangeLabel(rangeSlug) {
  if (rangeSlug === null || rangeSlug === undefined || rangeSlug === "") {
    return "unreported";
  }
  return HIGH_COMP_RANGE_LABELS[rangeSlug] ?? RANGE_LABELS[rangeSlug] ?? "unreported";
}

/** Sums past-year revenue plus optional funding and operating costs. */
export function computeActivityUsd(payload) {
  if (!payload || typeof payload !== "object") return null;
  const rev = payload.past_year_revenue_usd;
  if (typeof rev !== "number" || !Number.isFinite(rev) || rev < 0) return null;
  const funding = payload.past_year_funding_usd ?? 0;
  const costs = payload.past_year_costs_usd ?? 0;
  if (
    typeof funding !== "number" ||
    !Number.isFinite(funding) ||
    funding < 0 ||
    typeof costs !== "number" ||
    !Number.isFinite(costs) ||
    costs < 0
  ) {
    return null;
  }
  return rev + funding + costs;
}

function parseRangeField(value) {
  return typeof value === "string" && REVENUE_RANGES.includes(value) ? value : null;
}

function parsePayloadObject(rawPayload) {
  if (rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload)) {
    return rawPayload;
  }
  if (typeof rawPayload === "string") {
    try {
      const parsed = JSON.parse(rawPayload);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Redacts a nomination row (either a SQL range-projected row or a raw D1 row
 * containing `payload`) into safe review-only metadata with range buckets only.
 */
export function redactNominationRow(row) {
  const payload = parsePayloadObject(row?.payload);
  let highCompRange = parseHeadcountRangeField(row?.high_comp_range);
  let revenueRange = parseRangeField(row?.revenue_range);
  let activityRange = parseRangeField(row?.activity_range);
  let fundingRange = parseRangeField(row?.funding_range);
  let hasSensitiveFields =
    row?.has_sensitive_fields === 1 || row?.has_sensitive_fields === true;

  if (payload) {
    if (
      !highCompRange &&
      typeof payload.high_comp_employees_over_220k === "number" &&
      Number.isSafeInteger(payload.high_comp_employees_over_220k) &&
      payload.high_comp_employees_over_220k >= 0
    ) {
      highCompRange = bucketHeadcountRange(payload.high_comp_employees_over_220k);
    }
    if (!revenueRange && typeof payload.past_year_revenue_usd === "number" && Number.isFinite(payload.past_year_revenue_usd) && payload.past_year_revenue_usd >= 0) {
      revenueRange = bucketUsdRange(payload.past_year_revenue_usd);
    }
    if (!activityRange) {
      const activityUsd = computeActivityUsd(payload);
      if (activityUsd !== null) activityRange = bucketUsdRange(activityUsd);
    }
    if (!fundingRange && typeof payload.past_year_funding_usd === "number" && Number.isFinite(payload.past_year_funding_usd) && payload.past_year_funding_usd >= 0) {
      fundingRange = bucketUsdRange(payload.past_year_funding_usd);
    }
    hasSensitiveFields = SENSITIVE_PAYLOAD_FIELDS.some(
      (field) => payload[field] !== undefined && payload[field] !== null,
    );
  }

  return {
    id: row?.id ?? null,
    created_at: typeof row?.created_at === "string" ? row.created_at : null,
    status: typeof row?.status === "string" ? row.status : null,
    edition_id: typeof row?.edition_id === "string" ? row.edition_id : null,
    financials_deleted_at:
      typeof row?.financials_deleted_at === "string" ? row.financials_deleted_at : null,
    legal_name:
      typeof row?.legal_name === "string"
        ? row.legal_name
        : typeof payload?.legal_name === "string"
          ? payload.legal_name
          : null,
    website:
      typeof row?.website === "string"
        ? row.website
        : typeof payload?.website === "string"
          ? payload.website
          : null,
    hq_city:
      typeof row?.hq_city === "string"
        ? row.hq_city
        : typeof payload?.hq_city === "string"
          ? payload.hq_city
          : null,
    hq_county:
      typeof row?.hq_county === "string"
        ? row.hq_county
        : typeof payload?.hq_county === "string"
          ? payload.hq_county
          : null,
    sector:
      typeof row?.sector === "string"
        ? row.sector
        : typeof payload?.sector === "string"
          ? payload.sector
          : null,
    founded_year:
      typeof row?.founded_year === "number"
        ? row.founded_year
        : typeof payload?.founded_year === "number"
          ? payload.founded_year
          : null,
    reporting_year:
      typeof row?.reporting_year === "number"
        ? row.reporting_year
        : typeof payload?.reporting_year === "number"
          ? payload.reporting_year
          : null,
    high_comp_range: highCompRange,
    revenue_range: revenueRange,
    activity_range: activityRange,
    funding_range: fundingRange,
    has_sensitive_fields: hasSensitiveFields,
  };
}

function parseUtcDateStart(isoOrDate) {
  if (typeof isoOrDate !== "string") {
    throw new RangeError("expected ISO date string");
  }
  const datePart = isoOrDate.slice(0, 10);
  if (!isValidIsoDate(datePart)) {
    throw new RangeError(`invalid ISO date: ${isoOrDate}`);
  }
  const [y, m, d] = datePart.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Returns the UTC YYYY-MM-DD date on which raw financials become purge-eligible. */
export function computePurgeAfterDate(
  publishedIso,
  purgeDays = PURGE_AFTER_PUBLISH_DAYS,
) {
  if (!Number.isInteger(purgeDays) || purgeDays <= 0) {
    throw new RangeError("purgeDays must be a positive integer");
  }
  const startMs = parseUtcDateStart(publishedIso);
  return new Date(startMs + purgeDays * MS_PER_DAY).toISOString().slice(0, 10);
}

/** Returns true when the current UTC date is on or after publishedIso + purgeDays. */
export function isPurgeDue(
  publishedIso,
  nowIso = new Date().toISOString(),
  purgeDays = PURGE_AFTER_PUBLISH_DAYS,
) {
  const dueMs = parseUtcDateStart(computePurgeAfterDate(publishedIso, purgeDays));
  const nowMs = parseUtcDateStart(nowIso);
  return nowMs >= dueMs;
}

/**
 * Builds a PII-free SELECT statement that computes revenue, activity, and
 * funding range buckets directly inside SQLite/D1 without transmitting raw
 * payload JSON, exact USD amounts, headcount, verification URLs, or contacts.
 */
export function buildSummarySql({ status, editionId } = {}) {
  const clauses = [];
  if (status !== undefined) {
    assertStatus(status, false);
    clauses.push(`status = '${status}'`);
  }
  if (editionId !== undefined) {
    assertSlug(editionId, "edition");
    clauses.push(`edition_id = '${editionId}'`);
  }

  const highCompExpr = "json_extract(payload,'$.high_comp_employees_over_220k')";
  const revExpr = "json_extract(payload,'$.past_year_revenue_usd')";
  const fundingExpr = "json_extract(payload,'$.past_year_funding_usd')";
  const costsExpr = "json_extract(payload,'$.past_year_costs_usd')";
  const activityExpr = `CASE WHEN typeof(${revExpr}) IN ('integer','real') AND (${revExpr}) >= 0 THEN (${revExpr}) + COALESCE(CASE WHEN typeof(${fundingExpr}) IN ('integer','real') AND (${fundingExpr}) >= 0 THEN (${fundingExpr}) ELSE 0 END, 0) + COALESCE(CASE WHEN typeof(${costsExpr}) IN ('integer','real') AND (${costsExpr}) >= 0 THEN (${costsExpr}) ELSE 0 END, 0) ELSE NULL END`;

  const where = clauses.length > 0 ? ` WHERE ${clauses.join(" AND ")}` : "";
  return [
    "SELECT",
    "id, created_at, status, edition_id, financials_deleted_at,",
    "json_extract(payload,'$.legal_name') AS legal_name,",
    "json_extract(payload,'$.website') AS website,",
    "json_extract(payload,'$.hq_city') AS hq_city,",
    "json_extract(payload,'$.hq_county') AS hq_county,",
    "json_extract(payload,'$.sector') AS sector,",
    "json_extract(payload,'$.founded_year') AS founded_year,",
    "json_extract(payload,'$.reporting_year') AS reporting_year,",
    `${sqlHeadcountRangeCase(highCompExpr)} AS high_comp_range,`,
    `${sqlUsdRangeCase(revExpr)} AS revenue_range,`,
    `${sqlUsdRangeCase(activityExpr)} AS activity_range,`,
    `${sqlUsdRangeCase(fundingExpr)} AS funding_range,`,
    `CASE WHEN (${jsonExtractAnySensitiveClause()}) THEN 1 ELSE 0 END AS has_sensitive_fields`,
    `FROM nominations${where} ORDER BY id`,
  ].join(" ");
}

/** Assigns unclaimed rows created strictly before beforeDateIso UTC midnight to editionId. */
export function buildAssignEditionSql(
  editionId,
  beforeDateIso = DEFAULT_NOMINATIONS_CUTOFF,
) {
  assertSlug(editionId, "edition");
  assertIsoDate(beforeDateIso, "--before");
  return `UPDATE nominations SET edition_id = '${editionId}' WHERE edition_id IS NULL AND created_at < '${beforeDateIso}T00:00:00'`;
}

/** Counts unclaimed rows created strictly before beforeDateIso UTC midnight. */
export function buildAssignEditionCountSql(
  beforeDateIso = DEFAULT_NOMINATIONS_CUTOFF,
) {
  assertIsoDate(beforeDateIso, "--before");
  return `SELECT COUNT(*) AS count FROM nominations WHERE edition_id IS NULL AND created_at < '${beforeDateIso}T00:00:00'`;
}

/** Builds a single-row contact lookup SQL statement for Paul's private verification step only. */
export function buildInspectContactSql(id) {
  const rowId = assertRowId(id);
  return `SELECT id, status, edition_id, json_extract(payload,'$.legal_name') AS legal_name, json_extract(payload,'$.website') AS website, json_extract(payload,'$.founded_year') AS founded_year, json_extract(payload,'$.contact_name') AS contact_name, json_extract(payload,'$.contact_email') AS contact_email FROM nominations WHERE id = ${rowId}`;
}

/** Updates one row status; declining immediately clears all 12 sensitive fields. */
export function buildSetStatusSql(id, status) {
  const rowId = assertRowId(id);
  assertStatus(status, true);
  if (status === "declined") {
    return `UPDATE nominations SET status = 'declined', payload = json_remove(payload,${jsonRemoveList()}), financials_deleted_at = datetime('now') WHERE id = ${rowId} RETURNING id`;
  }
  return `UPDATE nominations SET status = '${status}' WHERE id = ${rowId} RETURNING id`;
}

/** Removes all 12 sensitive fields from every unpurged row assigned to editionId. */
export function buildPurgeEditionSql(editionId) {
  assertSlug(editionId, "edition");
  return `UPDATE nominations SET payload = json_remove(payload,${jsonRemoveList()}), financials_deleted_at = datetime('now') WHERE edition_id = '${editionId}' AND financials_deleted_at IS NULL`;
}

/** Counts rows in editionId that still carry any of the 12 sensitive payload fields. */
export function buildPurgeConfirmSql(editionId) {
  assertSlug(editionId, "edition");
  return `SELECT COUNT(*) AS remaining FROM nominations WHERE edition_id = '${editionId}' AND (${jsonExtractAnySensitiveClause()})`;
}

/** Matches NOMINATION_SWEEP_SQL in site/worker/routes/nominate.ts character-for-character for 180 days. */
export function buildUnclaimedSweepSql(days = UNCLAIMED_SWEEP_DAYS) {
  if (!Number.isInteger(days) || days <= 0) {
    throw new UsageError("invalid sweep days: expected a positive integer");
  }
  return `UPDATE nominations SET payload = json_remove(payload,${jsonRemoveList()}), financials_deleted_at = datetime('now') WHERE edition_id IS NULL AND financials_deleted_at IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${days} days')`;
}

/** Counts unclaimed rows currently eligible for the retention sweep. */
export function buildUnclaimedSweepCountSql(days = UNCLAIMED_SWEEP_DAYS) {
  if (!Number.isInteger(days) || days <= 0) {
    throw new UsageError("invalid sweep days: expected a positive integer");
  }
  return `SELECT COUNT(*) AS count FROM nominations WHERE edition_id IS NULL AND financials_deleted_at IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${days} days')`;
}

function slugifyCompanyName(name) {
  if (typeof name !== "string" || name.trim() === "") return "unknown-company";
  const slug = name
    .toLowerCase()
    .replace(/\b(inc|llc|ltd|corp|corporation|co|company)\b\.?/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || "unknown-company";
}

/** Renders range-only candidate YAML entries to stdout (never writes files or raw figures). */
export function renderRangeExportYaml(editionId, rows) {
  assertSlug(editionId, "edition");
  const redacted = rows.map(redactNominationRow);
  const seenSlugs = new Map();
  for (const row of redacted) {
    const slug = slugifyCompanyName(row.legal_name);
    const list = seenSlugs.get(slug) ?? [];
    list.push(row.id ?? "unknown");
    seenSlugs.set(slug, list);
  }
  const duplicates = [...seenSlugs.entries()].filter(([, ids]) => ids.length > 1);
  if (duplicates.length > 0) {
    const detail = duplicates
      .map(([slug, ids]) => `${slug} (rows ${ids.join(", ")})`)
      .join("; ");
    throw new CouldNotRun(
      `duplicate company slug(s) in export: ${detail}. Reconcile or decline duplicate rows before exporting.`,
    );
  }

  const lines = [
    `# Range-only candidate entries for edition: ${editionId}`,
    "# Generated locally via scripts/leaderboard/review-submissions.mjs.",
    "# Zero raw dollar amounts, headcounts, verification URLs, or contact details.",
    "entries:",
  ];
  if (redacted.length === 0) {
    lines.push("  []");
    return `${lines.join("\n")}\n`;
  }
  for (const row of redacted) {
    const slug = slugifyCompanyName(row.legal_name);
    lines.push(`  - company: ${JSON.stringify(slug)}`);
    lines.push("    group: Overall");
    if (row.high_comp_range) {
      lines.push(`    high_comp_range: ${row.high_comp_range}`);
    }
    if (row.revenue_range) {
      lines.push(`    revenue_range: ${row.revenue_range}`);
    }
    if (row.funding_range) {
      lines.push(`    funding_range: ${row.funding_range}`);
    }
    lines.push(`    track: ${row.high_comp_range ? "cash-comp" : "revenue"}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Formats redacted nomination rows as clean JSON or human-readable plain text. */
export function formatSummaryOutput(
  rows,
  { json = false, database = "coloradostartups", remote = true } = {},
) {
  const redacted = rows.map(redactNominationRow);
  const byStatus = {};
  let unpurgedSensitive = 0;
  for (const row of redacted) {
    const key = row.status ?? "unknown";
    byStatus[key] = (byStatus[key] ?? 0) + 1;
    if (row.has_sensitive_fields) unpurgedSensitive += 1;
  }

  if (json) {
    return JSON.stringify(
      {
        database,
        mode: remote ? "remote" : "local",
        total: redacted.length,
        unpurged_sensitive: unpurgedSensitive,
        by_status: byStatus,
        rows: redacted,
      },
      null,
      2,
    );
  }

  const lines = [
    `D1 summary: database=${database} mode=${remote ? "remote" : "local"} total=${redacted.length} unpurged_sensitive=${unpurgedSensitive}`,
  ];
  const statusEntries = Object.entries(byStatus).sort((a, b) => a[0].localeCompare(b[0], "en"));
  if (statusEntries.length > 0) {
    lines.push(
      `By status: ${statusEntries.map(([status, count]) => `${status}=${count}`).join(" ")}`,
    );
  }
  if (redacted.length === 0) {
    lines.push("No matching nominations found.");
    return lines.join("\n");
  }
  for (const row of redacted) {
    const hc = row.financials_deleted_at && !row.high_comp_range
      ? "purged"
      : formatRangeLabel(row.high_comp_range);
    const rev = row.financials_deleted_at && !row.revenue_range
      ? "purged"
      : formatRangeLabel(row.revenue_range);
    const act = row.financials_deleted_at && !row.activity_range
      ? "purged"
      : formatRangeLabel(row.activity_range);
    const edition = row.edition_id ?? "unassigned";
    const sensitive = row.has_sensitive_fields ? "sensitive=present" : "sensitive=none";
    lines.push(
      `#${row.id} status=${row.status} edition=${edition} company=${JSON.stringify(row.legal_name ?? "unknown")} high_comp=${hc} revenue=${rev} activity=${act} ${sensitive}`,
    );
  }
  return lines.join("\n");
}

function resolveWranglerBinary(repoRoot = ROOT) {
  const candidates = [
    path.join(repoRoot, "node_modules/.bin/wrangler"),
    path.join(repoRoot, "site/node_modules/.bin/wrangler"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return { cmd: candidate, prefixArgs: [] };
  }
  return { cmd: "npx", prefixArgs: ["--no-install", "wrangler"] };
}

function parseWranglerJson(rawStdout) {
  const text = String(rawStdout ?? "").trim();
  const start = text.indexOf("[");
  if (start < 0) {
    throw new CouldNotRun("wrangler returned unexpected non-JSON output");
  }
  let parsed;
  try {
    parsed = JSON.parse(text.slice(start));
  } catch {
    throw new CouldNotRun("could not parse wrangler JSON output");
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed[0]?.success !== true) {
    throw new CouldNotRun("wrangler D1 query reported failure");
  }
  return Array.isArray(parsed[0].results) ? parsed[0].results : [];
}

/** Builds argv for `wrangler d1 execute`, including `--env staging` when targeting staging. */
export function buildWranglerArgs(
  sql,
  { database = "coloradostartups", envName = "production", remote = true, prefixArgs = [] } = {},
) {
  assertEnv(envName);
  const args = [...prefixArgs, "d1", "execute", database];
  if (envName === "staging") {
    args.push("--env", "staging");
  }
  args.push(remote ? "--remote" : "--local", "--command", sql, "--json");
  return args;
}

/** Builds subprocess env for Wrangler with disk logging disabled so PII is never retained on disk. */
export function buildWranglerEnv(baseEnv = process.env) {
  return {
    ...baseEnv,
    WRANGLER_HIDE_BANNER: "true",
    WRANGLER_WRITE_LOGS: "false",
    WRANGLER_LOG_SANITIZE: "true",
    npm_config_loglevel: "silent",
  };
}

/** Executes a single SQL statement via local Wrangler D1 CLI (never via shell). */
export function runD1Query(
  sql,
  { database = "coloradostartups", envName = "production", remote = true, repoRoot = ROOT } = {},
) {
  const { cmd, prefixArgs } = resolveWranglerBinary(repoRoot);
  const args = buildWranglerArgs(sql, { database, envName, remote, prefixArgs });
  let stdout;
  try {
    stdout = execFileSync(cmd, args, {
      cwd: path.join(repoRoot, "site"),
      env: buildWranglerEnv(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 10 * 1024 * 1024,
    });
  } catch (err) {
    const stderr = String(err?.stderr ?? "").trim();
    const detail = stderr ? ` (${stderr.split("\n").slice(-1)[0]})` : "";
    throw new CouldNotRun(`wrangler d1 execute failed${detail}`);
  }
  return parseWranglerJson(stdout);
}

function parseCliArgs(argv) {
  if (argv.length === 0) return { command: "summary", flags: {} };
  if (argv.includes("--help") || argv.includes("-h")) {
    return { command: "help", flags: {} };
  }

  let startIndex = 0;
  let command = "summary";
  if (!argv[0].startsWith("-")) {
    command = argv[0];
    startIndex = 1;
  }

  const knownCommands = new Set([
    "summary",
    "inspect-contact",
    "export-ranges",
    "assign-edition",
    "set-status",
    "purge-edition",
    "sweep-unclaimed",
  ]);
  if (!knownCommands.has(command)) {
    throw new UsageError(`unknown command: ${command}`);
  }

  const valueFlags = new Set([
    "--edition",
    "--status",
    "--before",
    "--id",
    "--published",
    "--env",
  ]);
  const boolFlags = new Set([
    "--json",
    "--dry-run",
    "--execute",
    "--local",
    "--force-early",
  ]);

  const flags = {};
  for (let i = startIndex; i < argv.length; i += 1) {
    const arg = argv[i];
    if (boolFlags.has(arg)) {
      flags[arg.slice(2)] = true;
      continue;
    }
    if (valueFlags.has(arg)) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new UsageError(`missing value for ${arg}`);
      }
      flags[arg.slice(2)] = next;
      i += 1;
      continue;
    }
    throw new UsageError(`unknown option: ${arg}`);
  }

  if (flags["dry-run"] && flags.execute) {
    throw new UsageError("--dry-run cannot be combined with --execute");
  }

  return { command, flags };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const log = deps.log ?? console.log;
  const queryD1 = deps.queryD1 ?? runD1Query;
  const nowIso = deps.now ? deps.now() : new Date().toISOString();

  try {
    const { command, flags } = parseCliArgs(argv);
    if (command === "help") {
      log(USAGE);
      return EXIT.OK;
    }

    const envName = flags.env ?? "production";
    const database = databaseNameForEnv(envName);
    const remote = !flags.local;
    const execute = Boolean(flags.execute);
    const queryOpts = { database, envName, remote };

    if (command === "summary") {
      const sql = buildSummarySql({
        status: flags.status,
        editionId: flags.edition,
      });
      const rows = await queryD1(sql, queryOpts);
      log(formatSummaryOutput(rows, { json: Boolean(flags.json), database, remote }));
      return EXIT.OK;
    }

    if (command === "inspect-contact") {
      if (flags.id === undefined) throw new UsageError("inspect-contact requires --id <int>");
      const sql = buildInspectContactSql(flags.id);
      if (!execute) {
        log(`DRY RUN: would inspect single-row contact details for nomination #${Number(flags.id)} (stdout only, never write to disk or git).`);
        log(`SQL: ${sql}`);
        return EXIT.OK;
      }
      const rows = await queryD1(sql, queryOpts);
      if (!Array.isArray(rows) || rows.length === 0) {
        log(`ERROR: nomination row #${Number(flags.id)} not found.`);
        return EXIT.COULD_NOT_RUN;
      }
      const r = rows[0];
      log(
        JSON.stringify(
          {
            id: r.id ?? null,
            status: r.status ?? null,
            edition_id: r.edition_id ?? null,
            legal_name: r.legal_name ?? null,
            website: r.website ?? null,
            founded_year: r.founded_year ?? null,
            contact_name: r.contact_name ?? null,
            contact_email: r.contact_email ?? null,
          },
          null,
          2,
        ),
      );
      return EXIT.OK;
    }

    if (command === "export-ranges") {
      if (!flags.edition) throw new UsageError("export-ranges requires --edition <id>");
      const status = flags.status ?? "verified";
      const sql = buildSummarySql({ editionId: flags.edition, status });
      const rows = await queryD1(sql, queryOpts);
      log(renderRangeExportYaml(flags.edition, rows).trimEnd());
      return EXIT.OK;
    }

    if (command === "assign-edition") {
      if (!flags.edition) throw new UsageError("assign-edition requires --edition <id>");
      const before = flags.before ?? DEFAULT_NOMINATIONS_CUTOFF;
      const countSql = buildAssignEditionCountSql(before);
      const updateSql = buildAssignEditionSql(flags.edition, before);
      const countRows = await queryD1(countSql, queryOpts);
      const matching = Number(countRows[0]?.count ?? 0);
      if (!execute) {
        log(`DRY RUN: ${matching} unassigned row(s) created before ${before}T00:00:00 (UTC) would be assigned to ${flags.edition}.`);
        log(`SQL: ${updateSql}`);
        return EXIT.OK;
      }
      await queryD1(updateSql, queryOpts);
      log(`Assigned ${matching} row(s) created before ${before}T00:00:00 (UTC) to ${flags.edition}.`);
      return EXIT.OK;
    }

    if (command === "set-status") {
      if (flags.id === undefined) throw new UsageError("set-status requires --id <int>");
      if (!flags.status) throw new UsageError("set-status requires --status <verifying|verified|declined>");
      const sql = buildSetStatusSql(flags.id, flags.status);
      if (!execute) {
        log(`DRY RUN: would set row #${Number(flags.id)} status to ${flags.status}.`);
        log(`SQL: ${sql}`);
        return EXIT.OK;
      }
      const updated = await queryD1(sql, queryOpts);
      if (!Array.isArray(updated) || updated.length === 0) {
        log(`ERROR: nomination row #${Number(flags.id)} not found; zero rows updated.`);
        return EXIT.COULD_NOT_RUN;
      }
      log(`Updated row #${Number(flags.id)} status to ${flags.status}.`);
      return EXIT.OK;
    }

    if (command === "purge-edition") {
      if (!flags.edition) throw new UsageError("purge-edition requires --edition <id>");
      if (!flags.published) throw new UsageError("purge-edition requires --published <YYYY-MM-DD>");
      assertSlug(flags.edition, "edition");
      assertIsoDate(flags.published, "--published");
      const dueDate = computePurgeAfterDate(flags.published, PURGE_AFTER_PUBLISH_DAYS);
      const due = isPurgeDue(flags.published, nowIso, PURGE_AFTER_PUBLISH_DAYS);
      const confirmSql = buildPurgeConfirmSql(flags.edition);
      const purgeSql = buildPurgeEditionSql(flags.edition);
      const beforeRows = await queryD1(confirmSql, queryOpts);
      const beforeRemaining = Number(beforeRows[0]?.remaining ?? 0);

      if (!execute) {
        log(
          `DRY RUN: edition=${flags.edition} published=${flags.published} purge_after=${dueDate} due=${due} remaining_sensitive=${beforeRemaining}`,
        );
        log(`PURGE SQL: ${purgeSql}`);
        log(`CONFIRM SQL: ${confirmSql}`);
        return EXIT.OK;
      }

      if (!due && !flags["force-early"]) {
        log(
          `REFUSED: edition ${flags.edition} is not eligible for 90-day purge until ${dueDate} (pass --force-early to override).`,
        );
        return EXIT.COULD_NOT_RUN;
      }

      await queryD1(purgeSql, queryOpts);
      const afterRows = await queryD1(confirmSql, queryOpts);
      const afterRemaining = Number(afterRows[0]?.remaining ?? 0);
      if (afterRemaining !== 0) {
        log(
          `ERROR: purge verification failed for ${flags.edition}; remaining_sensitive=${afterRemaining}`,
        );
        return EXIT.COULD_NOT_RUN;
      }
      log(
        `Purged edition ${flags.edition}: cleared=${beforeRemaining} remaining_sensitive=0`,
      );
      return EXIT.OK;
    }

    if (command === "sweep-unclaimed") {
      const countSql = buildUnclaimedSweepCountSql(UNCLAIMED_SWEEP_DAYS);
      const sweepSql = buildUnclaimedSweepSql(UNCLAIMED_SWEEP_DAYS);
      const countRows = await queryD1(countSql, queryOpts);
      const eligible = Number(countRows[0]?.count ?? 0);
      if (!execute) {
        log(`DRY RUN: ${eligible} unclaimed row(s) older than ${UNCLAIMED_SWEEP_DAYS} days are eligible for sweep.`);
        log(`SQL: ${sweepSql}`);
        return EXIT.OK;
      }
      await queryD1(sweepSql, queryOpts);
      log(`Swept ${eligible} unclaimed row(s) older than ${UNCLAIMED_SWEEP_DAYS} days.`);
      return EXIT.OK;
    }

    throw new UsageError(`unhandled command: ${command}`);
  } catch (err) {
    if (err instanceof UsageError) {
      log(`review-submissions: ${err.message}\n\n${USAGE}`);
      return EXIT.USAGE;
    }
    if (err instanceof CouldNotRun) {
      log(`review-submissions: ${err.message}`);
      return EXIT.COULD_NOT_RUN;
    }
    log(`review-submissions: ${err?.message ?? String(err)}`);
    return EXIT.COULD_NOT_RUN;
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
) {
  process.exitCode = await main();
}
