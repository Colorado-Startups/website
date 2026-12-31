// Unit tests for scripts/leaderboard/review-submissions.mjs and
// ops/runbooks/promote-submissions.md: range-only bucketing, zero-PII output,
// 90-day purge timing, real SQLite execution of every SQL builder, CLI safety
// guards, NOMINATION_SWEEP_SQL parity, and runbook hygiene checks.
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  EditionEntrySchema,
  HIGH_COMP_RANGES as SHARED_HIGH_COMP_RANGES,
  REVENUE_RANGES as SHARED_REVENUE_RANGES,
} from "@cs/shared";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  bucketHeadcountRange,
  bucketUsdRange,
  buildAssignEditionCountSql,
  buildAssignEditionSql,
  buildInspectContactSql,
  buildPurgeConfirmSql,
  buildPurgeEditionSql,
  buildSetStatusSql,
  buildSummarySql,
  buildUnclaimedSweepCountSql,
  buildUnclaimedSweepSql,
  buildWranglerArgs,
  buildWranglerEnv,
  computeActivityUsd,
  computePurgeAfterDate,
  DEFAULT_NOMINATIONS_CUTOFF,
  EXIT,
  formatRangeLabel,
  formatSummaryOutput,
  HIGH_COMP_RANGES,
  isPurgeDue,
  main,
  PURGE_AFTER_PUBLISH_DAYS,
  redactNominationRow,
  renderRangeExportYaml,
  REVENUE_RANGES,
  SENSITIVE_PAYLOAD_FIELDS,
} from "../../../../scripts/leaderboard/review-submissions.mjs";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
// Read NOMINATION_SWEEP_SQL from source text because worker/routes/nominate.ts
// imports cloudflare:email (unavailable in plain Node unit tests).
const NOMINATE_SRC = readFileSync(
  path.join(ROOT, "site/worker/routes/nominate.ts"),
  "utf8",
);
const NOMINATION_RETENTION_DAYS = Number(
  NOMINATE_SRC.match(/export const NOMINATION_RETENTION_DAYS = (\d+);/)?.[1],
);
const NOMINATION_SWEEP_SQL = (() => {
  const match = NOMINATE_SRC.match(
    /export const NOMINATION_SWEEP_SQL =\s*([\s\S]*?);/,
  );
  if (!match) throw new Error("Could not find NOMINATION_SWEEP_SQL in nominate.ts");
  return match[1]!
    .split("\n")
    .map((line) => line.trim())
    .map((line) => {
      const m = line.match(/^"(.*)"\s*\+?$/);
      if (m) return m[1]!;
      const t = line.match(/^`(.*)`\s*\+?$/);
      if (t) return t[1]!.replaceAll("${NOMINATION_RETENTION_DAYS}", String(NOMINATION_RETENTION_DAYS));
      return "";
    })
    .join("");
})();
const MIGRATION_0001 = readFileSync(
  path.join(ROOT, "site/migrations/0001_init.sql"),
  "utf8",
);
const MIGRATION_0100 = readFileSync(
  path.join(ROOT, "site/migrations/0100_nominations_edition.sql"),
  "utf8",
);
const RUNBOOK_PATH = path.join(ROOT, "ops/runbooks/promote-submissions.md");

function createTestDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(MIGRATION_0001);
  db.exec(MIGRATION_0100);
  return db;
}

function insertNomination(
  db: DatabaseSync,
  {
    createdAt,
    status = "new",
    editionId = null,
    financialsDeletedAt = null,
    payload,
  }: {
    createdAt: string;
    status?: string;
    editionId?: string | null;
    financialsDeletedAt?: string | null;
    payload: Record<string, unknown>;
  },
): number {
  const result = db
    .prepare(
      "INSERT INTO nominations (created_at, status, edition_id, payload, financials_deleted_at) VALUES (?, ?, ?, ?, ?)",
    )
    .run(createdAt, status, editionId, JSON.stringify(payload), financialsDeletedAt);
  return Number(result.lastInsertRowid);
}

const SYNTHETIC_PAYLOAD = {
  legal_name: "Summit Robotics, Inc.",
  website: "https://summitrobotics.example",
  hq_city: "Boulder",
  hq_county: "Boulder",
  founded_year: 2021,
  private_independent_for_profit: true,
  reporting_year: 2026,
  high_comp_employees_over_220k: 19,
  past_year_revenue_usd: 4_812_345,
  past_year_funding_usd: 1_234_567,
  past_year_costs_usd: 987_654,
  funding_verification_url: "https://example.org/secret-doc",
  fte_headcount: 37,
  sector: "Hardware and robotics",
  contact_name: "Sam Founder",
  contact_email: "sam@example.org",
  consent_to_publish: true,
  attestation: true,
};

const FORBIDDEN_LEAKS = [
  "4812345",
  "4,812,345",
  "1234567",
  "1,234,567",
  "987654",
  "987,654",
  "7034566",
  "7,034,566",
  "secret-doc",
  "Sam Founder",
  "sam@example.org",
  "contact_name",
  "contact_email",
  "fte_headcount",
  "funding_verification_url",
  "high_comp_employees_over_220k",
  "past_year_revenue_usd",
  "past_year_funding_usd",
  "past_year_costs_usd",
];

describe("range bucketing and economic activity", () => {
  it("matches shared REVENUE_RANGES and HIGH_COMP_RANGES exactly", () => {
    expect(REVENUE_RANGES).toEqual([...SHARED_REVENUE_RANGES]);
    expect(HIGH_COMP_RANGES).toEqual([...SHARED_HIGH_COMP_RANGES]);
    expect(SENSITIVE_PAYLOAD_FIELDS).toContain("high_comp_employees_over_220k");
  });

  it.each([
    [0, null],
    [1, "1-4"],
    [4, "1-4"],
    [5, "5-14"],
    [14, "5-14"],
    [15, "15-49"],
    [49, "15-49"],
    [50, "50-149"],
    [149, "50-149"],
    [150, "150-plus"],
    [500, "150-plus"],
  ])("buckets headcount %s to %s", (count, expected) => {
    expect(bucketHeadcountRange(count)).toBe(expected);
  });

  it("rejects negative, fractional, and non-finite headcounts", () => {
    expect(() => bucketHeadcountRange(-1)).toThrow(RangeError);
    expect(() => bucketHeadcountRange(2.5)).toThrow(RangeError);
    expect(() => bucketHeadcountRange(Number.NaN)).toThrow(RangeError);
    expect(() => bucketHeadcountRange(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it.each([
    [0, "under-1m"],
    [999_999.99, "under-1m"],
    [1_000_000, "1m-5m"],
    [4_999_999.99, "1m-5m"],
    [5_000_000, "5m-20m"],
    [19_999_999.99, "5m-20m"],
    [20_000_000, "20m-100m"],
    [99_999_999.99, "20m-100m"],
    [100_000_000, "over-100m"],
    [500_000_000, "over-100m"],
  ])("buckets %s to %s", (amount, expected) => {
    expect(bucketUsdRange(amount)).toBe(expected);
  });

  it("rejects negative, NaN, and infinite amounts", () => {
    expect(() => bucketUsdRange(-1)).toThrow(RangeError);
    expect(() => bucketUsdRange(Number.NaN)).toThrow(RangeError);
    expect(() => bucketUsdRange(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("formats range labels and unreported fallback", () => {
    expect(formatRangeLabel("1-4")).toBe("1 to 4");
    expect(formatRangeLabel("150-plus")).toBe("150+");
    expect(formatRangeLabel("1m-5m")).toBe("$1M to $5M");
    expect(formatRangeLabel("over-100m")).toBe("Over $100M");
    expect(formatRangeLabel(null)).toBe("unreported");
  });

  it("computes past-year economic activity from revenue + funding + costs", () => {
    expect(computeActivityUsd(SYNTHETIC_PAYLOAD)).toBe(
      4_812_345 + 1_234_567 + 987_654,
    );
    expect(computeActivityUsd({ past_year_revenue_usd: 250_000 })).toBe(250_000);
    expect(computeActivityUsd({})).toBeNull();
  });
});

describe("zero-PII redaction and range-only output", () => {
  it("strips exact dollar amounts, headcount, verification URLs, and contact PII from redacted rows, summaries, and YAML exports", () => {
    const rawRow = {
      id: 1,
      created_at: "2027-03-10T12:00:00Z",
      status: "verified",
      edition_id: "2027-verified",
      financials_deleted_at: null,
      payload: JSON.stringify(SYNTHETIC_PAYLOAD),
    };

    const redacted = redactNominationRow(rawRow);
    expect(redacted.high_comp_range).toBe("15-49");
    expect(redacted.revenue_range).toBe("1m-5m");
    expect(redacted.activity_range).toBe("5m-20m");
    expect(redacted.funding_range).toBe("1m-5m");
    expect(redacted.has_sensitive_fields).toBe(true);

    const textSummary = formatSummaryOutput([rawRow], {
      json: false,
      database: "coloradostartups",
      remote: true,
    });
    const jsonSummary = formatSummaryOutput([rawRow], {
      json: true,
      database: "coloradostartups",
      remote: true,
    });
    const yamlExport = renderRangeExportYaml("2027-verified", [rawRow]);

    for (const output of [JSON.stringify(redacted), textSummary, jsonSummary, yamlExport]) {
      for (const secret of FORBIDDEN_LEAKS) {
        expect(output).not.toContain(secret);
      }
    }

    expect(textSummary).toContain("high_comp=15 to 49");
    const parsed = parse(yamlExport) as { entries: unknown[] };
    expect(parsed.entries).toHaveLength(1);
    const entry = EditionEntrySchema.parse(parsed.entries[0]);
    expect(entry).toMatchObject({
      company: "summit-robotics",
      group: "Overall",
      high_comp_range: "15-49",
      revenue_range: "1m-5m",
      funding_range: "1m-5m",
      track: "cash-comp",
    });

    const legacyYaml = renderRangeExportYaml("2027-verified", [
      {
        ...rawRow,
        payload: JSON.stringify({
          legal_name: "Legacy Co",
          past_year_revenue_usd: 2_000_000,
        }),
      },
    ]);
    const legacyEntry = EditionEntrySchema.parse((parse(legacyYaml) as { entries: unknown[] }).entries[0]);
    expect(legacyEntry).toMatchObject({
      company: "legacy",
      revenue_range: "1m-5m",
      track: "revenue",
    });

    const longYaml = renderRangeExportYaml("2027-verified", [
      {
        ...rawRow,
        payload: JSON.stringify({
          ...SYNTHETIC_PAYLOAD,
          legal_name: `Colorado ${"Autonomous ".repeat(12)}Systems, Inc.`,
        }),
      },
    ]);
    const longParsed = parse(longYaml) as { entries: Array<{ company: string }> };
    const longEntry = EditionEntrySchema.parse(longParsed.entries[0]);
    expect(longEntry.company.length).toBeLessThanOrEqual(80);
    expect(longEntry.company.endsWith("-")).toBe(false);

    const numericYaml = renderRangeExportYaml("2027-verified", [
      {
        ...rawRow,
        payload: JSON.stringify({
          ...SYNTHETIC_PAYLOAD,
          legal_name: "305 Inc.",
        }),
      },
    ]);
    const numericParsed = parse(numericYaml, { version: "1.1" }) as { entries: Array<{ company: unknown }> };
    expect(typeof numericParsed.entries[0]?.company).toBe("string");
    expect(EditionEntrySchema.parse(numericParsed.entries[0]).company).toBe("305");

    expect(() =>
      renderRangeExportYaml("2027-verified", [
        rawRow,
        {
          ...rawRow,
          id: 2,
          payload: JSON.stringify({ ...SYNTHETIC_PAYLOAD, legal_name: "Summit Robotics LLC" }),
        },
      ]),
    ).toThrow(/duplicate company slug.*summit-robotics.*rows 1, 2/);
  });
});

describe("90-day purge timing", () => {
  it("computes published + 90 days in UTC and enforces eligibility edge", () => {
    expect(PURGE_AFTER_PUBLISH_DAYS).toBe(90);
    expect(computePurgeAfterDate("2027-04-06")).toBe("2027-07-05");
    expect(isPurgeDue("2027-04-06", "2027-07-04T23:59:59Z")).toBe(false);
    expect(isPurgeDue("2027-04-06", "2027-07-05T00:00:00Z")).toBe(true);
  });
});

describe("SQL builders executed against real SQLite schema", () => {
  it("matches NOMINATION_SWEEP_SQL in site/worker/routes/nominate.ts character-for-character", () => {
    expect(buildUnclaimedSweepSql()).toBe(NOMINATION_SWEEP_SQL);
  });

  it("computes range buckets in SQLite without selecting raw payload or PII columns", () => {
    const db = createTestDb();
    const id = insertNomination(db, {
      createdAt: "2027-03-15T10:00:00Z",
      status: "verified",
      editionId: "2027-verified",
      payload: SYNTHETIC_PAYLOAD,
    });

    const sql = buildSummarySql({ editionId: "2027-verified", status: "verified" });
    const rows = db.prepare(sql).all() as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(Object.keys(row)).not.toContain("payload");
    expect(Object.keys(row)).not.toContain("contact_email");
    expect(Object.keys(row)).not.toContain("contact_name");
    expect(Object.keys(row)).not.toContain("fte_headcount");
    expect(Object.keys(row)).not.toContain("funding_verification_url");
    expect(Object.keys(row)).not.toContain("high_comp_employees_over_220k");
    expect(Object.keys(row)).not.toContain("past_year_revenue_usd");
    expect(row.high_comp_range).toBe("15-49");
    expect(row.revenue_range).toBe("1m-5m");
    expect(row.activity_range).toBe("5m-20m");
    expect(row.funding_range).toBe("1m-5m");
    expect(row.founded_year).toBe(2021);
    expect(row.has_sensitive_fields).toBe(1);

    db.exec(buildPurgeEditionSql("2027-verified"));
    const afterRows = db.prepare(sql).all() as Record<string, unknown>[];
    expect(afterRows[0]?.id).toBe(id);
    expect(afterRows[0]?.high_comp_range).toBeNull();
    expect(afterRows[0]?.revenue_range).toBeNull();
    expect(afterRows[0]?.activity_range).toBeNull();
    expect(afterRows[0]?.funding_range).toBeNull();
    expect(afterRows[0]?.has_sensitive_fields).toBe(0);
    db.close();
  });

  it("keeps nominations open through March 31, 2027 and excludes April 1+ millisecond timestamps from 2027-verified", () => {
    expect(DEFAULT_NOMINATIONS_CUTOFF).toBe("2027-04-01");
    const db = createTestDb();
    const marchId = insertNomination(db, {
      createdAt: "2027-03-31T23:59:59.999Z",
      payload: SYNTHETIC_PAYLOAD,
    });
    const aprilId = insertNomination(db, {
      createdAt: "2027-04-01T00:00:00.000Z",
      payload: { ...SYNTHETIC_PAYLOAD, legal_name: "Next Year Co" },
    });
    const aprilMsId = insertNomination(db, {
      createdAt: "2027-04-01T00:00:00.123Z",
      payload: { ...SYNTHETIC_PAYLOAD, legal_name: "Next Year Millisecond Co" },
    });

    const countBefore = db.prepare(buildAssignEditionCountSql()).get() as { count: number };
    expect(countBefore.count).toBe(1);

    db.exec(buildAssignEditionSql("2027-verified"));
    const rows = db
      .prepare("SELECT id, edition_id FROM nominations ORDER BY id")
      .all() as { id: number; edition_id: string | null }[];
    expect(rows).toEqual([
      { id: marchId, edition_id: "2027-verified" },
      { id: aprilId, edition_id: null },
      { id: aprilMsId, edition_id: null },
    ]);
    db.close();
  });

  it("declining removes all 12 sensitive fields immediately for that row only", () => {
    const db = createTestDb();
    const declinedId = insertNomination(db, {
      createdAt: "2027-03-10T00:00:00Z",
      payload: {
        ...SYNTHETIC_PAYLOAD,
        base_year_revenue_usd: 100,
        current_year_revenue_usd: 200,
        base_year_funding_usd: 300,
        current_3yr_funding_usd: 400,
      },
    });
    const otherId = insertNomination(db, {
      createdAt: "2027-03-11T00:00:00Z",
      payload: SYNTHETIC_PAYLOAD,
    });

    const updatedRows = db.prepare(buildSetStatusSql(declinedId, "declined")).all() as { id: number }[];
    expect(updatedRows).toEqual([{ id: declinedId }]);
    const missingRows = db.prepare(buildSetStatusSql(9999, "declined")).all() as { id: number }[];
    expect(missingRows).toEqual([]);
    const declined = db
      .prepare("SELECT status, payload, financials_deleted_at FROM nominations WHERE id = ?")
      .get(declinedId) as { status: string; payload: string; financials_deleted_at: string | null };
    const declinedPayload = JSON.parse(declined.payload) as Record<string, unknown>;
    expect(declined.status).toBe("declined");
    expect(declined.financials_deleted_at).not.toBeNull();
    for (const field of SENSITIVE_PAYLOAD_FIELDS) {
      expect(declinedPayload).not.toHaveProperty(field);
    }
    expect(declinedPayload.legal_name).toBe("Summit Robotics, Inc.");
    expect(declinedPayload.hq_city).toBe("Boulder");

    const other = db
      .prepare("SELECT status, payload, financials_deleted_at FROM nominations WHERE id = ?")
      .get(otherId) as { status: string; payload: string; financials_deleted_at: string | null };
    expect(other.status).toBe("new");
    expect(other.financials_deleted_at).toBeNull();
    expect(JSON.parse(other.payload)).toHaveProperty("contact_email", "sam@example.org");
    db.close();
  });

  it("purges only target edition rows and leaves other editions and unassigned rows untouched", () => {
    const db = createTestDb();
    const targetId = insertNomination(db, {
      createdAt: "2027-03-10T00:00:00Z",
      status: "verified",
      editionId: "2027-verified",
      payload: {
        ...SYNTHETIC_PAYLOAD,
        base_year_revenue_usd: 100,
        current_year_revenue_usd: 200,
        base_year_funding_usd: 300,
        current_3yr_funding_usd: 400,
      },
    });
    const otherEditionId = insertNomination(db, {
      createdAt: "2027-04-10T00:00:00Z",
      status: "verified",
      editionId: "2028-verified",
      payload: SYNTHETIC_PAYLOAD,
    });
    const unassignedId = insertNomination(db, {
      createdAt: "2027-04-15T00:00:00Z",
      status: "new",
      editionId: null,
      payload: SYNTHETIC_PAYLOAD,
    });

    const confirmSql = buildPurgeConfirmSql("2027-verified");
    expect((db.prepare(confirmSql).get() as { remaining: number }).remaining).toBe(1);

    db.exec(buildPurgeEditionSql("2027-verified"));
    expect((db.prepare(confirmSql).get() as { remaining: number }).remaining).toBe(0);

    const purged = db
      .prepare("SELECT payload, financials_deleted_at FROM nominations WHERE id = ?")
      .get(targetId) as { payload: string; financials_deleted_at: string | null };
    const purgedPayload = JSON.parse(purged.payload) as Record<string, unknown>;
    expect(purged.financials_deleted_at).not.toBeNull();
    for (const field of SENSITIVE_PAYLOAD_FIELDS) {
      expect(purgedPayload).not.toHaveProperty(field);
    }
    expect(purgedPayload.legal_name).toBe("Summit Robotics, Inc.");

    for (const untouchedId of [otherEditionId, unassignedId]) {
      const row = db
        .prepare("SELECT payload, financials_deleted_at FROM nominations WHERE id = ?")
        .get(untouchedId) as { payload: string; financials_deleted_at: string | null };
      expect(row.financials_deleted_at).toBeNull();
      expect(JSON.parse(row.payload)).toHaveProperty("past_year_revenue_usd", 4_812_345);
    }
    db.close();
  });

  it("sweeps only unclaimed rows older than 180 days", () => {
    const db = createTestDb();
    const oldUnclaimed = insertNomination(db, {
      createdAt: new Date(Date.now() - 185 * 86_400_000).toISOString(),
      payload: SYNTHETIC_PAYLOAD,
    });
    const recentUnclaimed = insertNomination(db, {
      createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      payload: SYNTHETIC_PAYLOAD,
    });
    const oldClaimed = insertNomination(db, {
      createdAt: new Date(Date.now() - 200 * 86_400_000).toISOString(),
      editionId: "2027-verified",
      payload: SYNTHETIC_PAYLOAD,
    });

    expect((db.prepare(buildUnclaimedSweepCountSql()).get() as { count: number }).count).toBe(1);
    db.exec(buildUnclaimedSweepSql());
    expect((db.prepare(buildUnclaimedSweepCountSql()).get() as { count: number }).count).toBe(0);

    const swept = db
      .prepare("SELECT payload, financials_deleted_at FROM nominations WHERE id = ?")
      .get(oldUnclaimed) as { payload: string; financials_deleted_at: string | null };
    expect(swept.financials_deleted_at).not.toBeNull();
    for (const field of SENSITIVE_PAYLOAD_FIELDS) {
      expect(JSON.parse(swept.payload)).not.toHaveProperty(field);
    }

    for (const keptId of [recentUnclaimed, oldClaimed]) {
      const kept = db
        .prepare("SELECT payload, financials_deleted_at FROM nominations WHERE id = ?")
        .get(keptId) as { payload: string; financials_deleted_at: string | null };
      expect(kept.financials_deleted_at).toBeNull();
      expect(JSON.parse(kept.payload)).toHaveProperty("contact_email", "sam@example.org");
    }
    db.close();
  });
});

describe("CLI safety guards", () => {
  it("runs summary --dry-run with read-only SELECT SQL only", async () => {
    const queries: string[] = [];
    const logs: string[] = [];
    const code = await main(["summary", "--dry-run"], {
      log: (msg: string) => logs.push(msg),
      queryD1: async (sql: string) => {
        queries.push(sql);
        return [];
      },
    });
    expect(code).toBe(EXIT.OK);
    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/^SELECT /);
    expect(logs.join("\n")).toContain("total=0");
  });

  it("refuses early purge-edition --execute before 90 days unless --force-early is passed", async () => {
    const queries: string[] = [];
    const logs: string[] = [];
    const code = await main(
      ["purge-edition", "--edition", "2027-verified", "--published", "2027-04-06", "--execute"],
      {
        now: () => "2027-06-01T00:00:00Z",
        log: (msg: string) => logs.push(msg),
        queryD1: async (sql: string) => {
          queries.push(sql);
          return [{ remaining: 2 }];
        },
      },
    );
    expect(code).toBe(EXIT.COULD_NOT_RUN);
    expect(queries.some((q) => q.startsWith("UPDATE "))).toBe(false);
    expect(logs.join("\n")).toContain("2027-07-05");
  });

  it("allows purge-edition --execute on or after 90 days and verifies remaining=0", async () => {
    const queries: string[] = [];
    const logs: string[] = [];
    let purged = false;
    const code = await main(
      ["purge-edition", "--edition", "2027-verified", "--published", "2027-04-06", "--execute"],
      {
        now: () => "2027-07-05T00:00:00Z",
        log: (msg: string) => logs.push(msg),
        queryD1: async (sql: string) => {
          queries.push(sql);
          if (sql.startsWith("UPDATE ")) {
            purged = true;
            return [];
          }
          return [{ remaining: purged ? 0 : 2 }];
        },
      },
    );
    expect(code).toBe(EXIT.OK);
    expect(queries.map((q) => q.split(" ")[0])).toEqual(["SELECT", "UPDATE", "SELECT"]);
    expect(logs.join("\n")).toContain("remaining_sensitive=0");
  });

  it("passes --env staging for staging queries (local and remote) and omits it for production", () => {
    expect(buildWranglerArgs("SELECT 1", { database: "coloradostartups", envName: "production", remote: true })).toEqual([
      "d1",
      "execute",
      "coloradostartups",
      "--remote",
      "--command",
      "SELECT 1",
      "--json",
    ]);
    expect(buildWranglerArgs("SELECT 1", { database: "coloradostartups-staging", envName: "staging", remote: false })).toEqual([
      "d1",
      "execute",
      "coloradostartups-staging",
      "--env",
      "staging",
      "--local",
      "--command",
      "SELECT 1",
      "--json",
    ]);
  });

  it("disables Wrangler disk logging and sanitizes logs in buildWranglerEnv", () => {
    expect(
      buildWranglerEnv({
        WRANGLER_WRITE_LOGS: "true",
        WRANGLER_LOG_SANITIZE: "false",
        PATH: "/usr/bin",
      }),
    ).toEqual({
      PATH: "/usr/bin",
      WRANGLER_HIDE_BANNER: "true",
      WRANGLER_WRITE_LOGS: "false",
      WRANGLER_LOG_SANITIZE: "true",
      npm_config_loglevel: "silent",
    });
  });

  it("inspect-contact defaults to dry run, prints single-row contact on --execute, and fails when missing", async () => {
    let called = false;
    const dryLogs: string[] = [];
    expect(
      await main(["inspect-contact", "--id", "42", "--dry-run"], {
        log: (msg: string) => dryLogs.push(msg),
        queryD1: async () => {
          called = true;
          return [];
        },
      }),
    ).toBe(EXIT.OK);
    expect(called).toBe(false);
    expect(dryLogs.join("\n")).toContain(buildInspectContactSql(42));

    const foundLogs: string[] = [];
    expect(
      await main(["inspect-contact", "--id", "42", "--execute"], {
        log: (msg: string) => foundLogs.push(msg),
        queryD1: async () => [
          {
            id: 42,
            status: "new",
            edition_id: null,
            legal_name: "Summit Robotics, Inc.",
            website: "https://summitrobotics.example",
            founded_year: 2021,
            contact_name: "Sam Founder",
            contact_email: "sam@example.org",
          },
        ],
      }),
    ).toBe(EXIT.OK);
    expect(foundLogs.join("\n")).toContain("sam@example.org");

    const missingLogs: string[] = [];
    expect(
      await main(["inspect-contact", "--id", "999", "--execute"], {
        log: (msg: string) => missingLogs.push(msg),
        queryD1: async () => [],
      }),
    ).toBe(EXIT.COULD_NOT_RUN);
    expect(missingLogs.join("\n")).toContain("not found");
  });

  it("set-status --execute returns non-zero when target nomination row does not exist", async () => {
    const logs: string[] = [];
    const code = await main(["set-status", "--id", "999", "--status", "declined", "--execute"], {
      log: (msg: string) => logs.push(msg),
      queryD1: async () => [],
    });
    expect(code).toBe(EXIT.COULD_NOT_RUN);
    expect(logs.join("\n")).toContain("zero rows updated");
  });

  it("export-ranges exits non-zero when duplicate slugs appear in verified rows", async () => {
    const logs: string[] = [];
    const code = await main(["export-ranges", "--edition", "2027-verified"], {
      log: (msg: string) => logs.push(msg),
      queryD1: async () => [
        { id: 1, legal_name: "Summit Robotics, Inc.", revenue_range: "1m-5m" },
        { id: 2, legal_name: "Summit Robotics LLC", revenue_range: "5m-20m" },
      ],
    });
    expect(code).toBe(EXIT.COULD_NOT_RUN);
    expect(logs.join("\n")).toContain("duplicate company slug");
  });

  it("rejects SQL injection, invalid ids, bad dates, and unknown options before touching D1", async () => {
    let called = false;
    const deps = {
      log: () => {},
      queryD1: async () => {
        called = true;
        return [];
      },
    };
    expect(await main(["assign-edition", "--edition", "2027'; DROP TABLE nominations;--"], deps)).toBe(EXIT.USAGE);
    expect(await main(["set-status", "--id", "abc", "--status", "verified"], deps)).toBe(EXIT.USAGE);
    expect(await main(["purge-edition", "--edition", "2027-verified", "--published", "2027-02-30"], deps)).toBe(EXIT.USAGE);
    expect(await main(["--bogus-flag"], deps)).toBe(EXIT.USAGE);
    expect(called).toBe(false);
  });
});

describe("ops/runbooks/promote-submissions.md contract", () => {
  it("exists, documents the exact purge/sweep SQL and cutoff, and stays clean", () => {
    expect(existsSync(RUNBOOK_PATH)).toBe(true);
    const text = readFileSync(RUNBOOK_PATH, "utf8");
    expect(text).toContain("March 31, 2027");
    expect(text).toContain("review-submissions.mjs");
    expect(text).toContain("inspect-contact");
    expect(text).toContain("kind: ranked");
    expect(text).toContain(buildSetStatusSql(42, "declined"));
    expect(text).toContain(buildPurgeEditionSql("2027-verified"));
    expect(text).toContain(buildPurgeConfirmSql("2027-verified"));
    expect(text).toContain(NOMINATION_SWEEP_SQL);
    expect(text).toContain("Ascendus is an AI agent run by Colorado Startups.");
    expect(text).not.toMatch(/[\u2014]|\s\u2013\s/);
    expect(text).not.toMatch(/\/Users\/|~\/Developer/);
    expect(text).not.toContain("website-private");
    expect(text).not.toContain("Colorado-Startups/coloradostartups-site");
  });
});
