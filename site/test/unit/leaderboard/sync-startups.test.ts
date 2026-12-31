// Unit tests for scripts/leaderboard/sync-startups.mjs: verifies canonical
// feed projection, derived-field stripping, YAML 1.1 / Zod schema compatibility,
// orphan removal, --check mode, --prebuild env gating, cs_site_lint.py content
// gate rejection, fail-safe errors, and CLI execution with spaces in path.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { CompanySchema, EditionSchema } from "@cs/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

import { parseNotes } from "../../../src/lib/leaderboard/notes";
import {
  EXIT,
  main,
  STARTUPS_FEED_URL,
  syncStartups,
} from "../../../../scripts/leaderboard/sync-startups.mjs";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const made: string[] = [];
const tempDir = () => {
  const dir = mkdtempSync(path.join(tmpdir(), "cs-lb-sync-"));
  made.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const hasPython = spawnSync("python3", ["--version"]).status === 0;
const quiet = () => {};

function sampleFeed(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    dataset: "colorado-startup-leaderboard",
    publisher: "Colorado Startups",
    latest_edition: "2026-honorees",
    latest_edition_status: "unranked",
    april_verified_edition: "April 2027",
    companies: [
      {
        id: "acme-robotics",
        name: "Acme Robotics",
        website: "https://acmerobotics.example",
        hq_city: "Boulder",
        founded_year: 2021,
        sector: "Robotics",
        description: "Builds warehouse robots for regional manufacturers.",
        sources: ["https://acmerobotics.example/about"],
        corridor: "photon-mountain",
        address: "100 Pearl St, Boulder, Colorado 80302",
        lat: 40.0176,
        lon: -105.2797,
        geo_source: "https://acmerobotics.example/contact",
        // Derived feed fields that must be stripped.
        edition_groups: ["Overall"],
        website_host: "acmerobotics.example",
        note: "Derived note copy.",
      },
    ],
    editions: [
      {
        id: "2026-honorees",
        title: "2026 Honorees",
        kind: "honorees",
        published: "2026-10-18",
        summary: "Unranked A to Z honorees.",
        method: "Verified from first-party pages.",
        entries: [{ company: "acme-robotics", group: "Overall" }],
      },
    ],
    notes: {
      "acme-robotics": "Expanded Boulder facility on 2026-09-15.",
    },
    tracks: [],
    fan_favorites: { entries: [] },
    ...overrides,
  };
}

const jsonResponse = (body: unknown, init: ResponseInit = {}) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
        ...init,
      }),
  );

describe("sync-startups", () => {
  it.skipIf(!hasPython)(
    "syncs valid feed, strips derived fields, removes orphans, preserves .gitkeep, and validates YAML 1.1 schemas",
    async () => {
      const outDir = tempDir();
      mkdirSync(path.join(outDir, "companies"), { recursive: true });
      mkdirSync(path.join(outDir, "editions"), { recursive: true });
      writeFileSync(path.join(outDir, "companies/.gitkeep"), "", "utf8");
      writeFileSync(
        path.join(outDir, "companies/old-company.yaml"),
        "id: old-company\n",
        "utf8",
      );

      const fetchImpl = jsonResponse(sampleFeed());
      const code = await syncStartups({
        fetchImpl,
        outDir,
        repoRoot: ROOT,
        log: quiet,
      });
      expect(code).toBe(EXIT.OK);
      expect(fetchImpl).toHaveBeenCalledWith(
        STARTUPS_FEED_URL,
        expect.objectContaining({ redirect: "error" }),
      );

      // Orphan removed, .gitkeep preserved.
      expect(existsSync(path.join(outDir, "companies/old-company.yaml"))).toBe(false);
      expect(existsSync(path.join(outDir, "companies/.gitkeep"))).toBe(true);

      // Company YAML parses under YAML 1.1 and matches CompanySchema with derived keys stripped.
      const companyRaw = readFileSync(
        path.join(outDir, "companies/acme-robotics.yaml"),
        "utf8",
      );
      expect(companyRaw).not.toContain("edition_groups");
      expect(companyRaw).not.toContain("website_host");
      expect(companyRaw).not.toContain("note:");
      const company = CompanySchema.parse(parse(companyRaw, { version: "1.1" }));
      expect(company.id).toBe("acme-robotics");
      expect(company.corridor).toBe("photon-mountain");

      // Edition YAML quotes published date so YAML 1.1 parses it as a string.
      const editionRaw = readFileSync(
        path.join(outDir, "editions/2026-honorees.yaml"),
        "utf8",
      );
      expect(editionRaw).toContain('published: "2026-10-18"');
      const edition = EditionSchema.parse(parse(editionRaw, { version: "1.1" }));
      expect(edition.entries).toHaveLength(1);

      // Notes YAML parses cleanly with header comment preserved.
      const notesRaw = readFileSync(path.join(outDir, "notes.yaml"), "utf8");
      expect(notesRaw).toContain("site/test/unit/l2/data.test.ts");
      const notes = parseNotes(notesRaw);
      expect(notes["acme-robotics"]).toBe("Expanded Boulder facility on 2026-09-15.");

      // --check returns 0 when in sync.
      const checkClean = await main(["--check"], {}, { fetchImpl, outDir, repoRoot: ROOT, log: quiet });
      expect(checkClean).toBe(EXIT.OK);

      // --check returns 1 on drift without modifying disk.
      writeFileSync(
        path.join(outDir, "companies/extra.yaml"),
        "id: extra\n",
        "utf8",
      );
      const checkDrift = await main(["--check"], {}, { fetchImpl, outDir, repoRoot: ROOT, log: quiet });
      expect(checkDrift).toBe(EXIT.DRIFT);
      expect(existsSync(path.join(outDir, "companies/extra.yaml"))).toBe(true);
    },
  );

  it.skipIf(!hasPython)(
    "skips in --prebuild unless WORKERS_CI=1 or CS_LEADERBOARD_FETCH=1",
    async () => {
      const outDir = tempDir();
      const fetchImpl = jsonResponse(sampleFeed());
      expect(await main(["--prebuild"], {}, { fetchImpl, outDir, repoRoot: ROOT, log: quiet })).toBe(
        EXIT.OK,
      );
      expect(fetchImpl).not.toHaveBeenCalled();

      expect(
        await main(["--prebuild"], { WORKERS_CI: "1" }, { fetchImpl, outDir, repoRoot: ROOT, log: quiet }),
      ).toBe(EXIT.OK);
      expect(fetchImpl).toHaveBeenCalledTimes(1);

      expect(
        await main(
          ["--prebuild"],
          { CS_LEADERBOARD_FETCH: "1" },
          { fetchImpl, outDir, repoRoot: ROOT, log: quiet },
        ),
      ).toBe(EXIT.OK);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    },
  );

  it("exits 3 and preserves existing files on HTTP error, bad JSON, empty feed, or banned source host", async () => {
    const outDir = tempDir();
    mkdirSync(path.join(outDir, "companies"), { recursive: true });
    const sentinel = path.join(outDir, "companies/keep-me.yaml");
    writeFileSync(sentinel, "id: keep-me\n", "utf8");

    const httpFail = vi.fn(async () => new Response("bad gateway", { status: 502 }));
    expect(await syncStartups({ fetchImpl: httpFail, outDir, repoRoot: ROOT, log: quiet })).toBe(
      EXIT.COULD_NOT_CHECK,
    );
    expect(readFileSync(sentinel, "utf8")).toBe("id: keep-me\n");

    const badJson = vi.fn(
      async () => new Response("{nope", { status: 200, headers: { "content-type": "application/json" } }),
    );
    expect(await syncStartups({ fetchImpl: badJson, outDir, repoRoot: ROOT, log: quiet })).toBe(
      EXIT.COULD_NOT_CHECK,
    );
    expect(readFileSync(sentinel, "utf8")).toBe("id: keep-me\n");

    const emptyFeed = jsonResponse(sampleFeed({ companies: [] }));
    expect(await syncStartups({ fetchImpl: emptyFeed, outDir, repoRoot: ROOT, log: quiet })).toBe(
      EXIT.COULD_NOT_CHECK,
    );
    expect(readFileSync(sentinel, "utf8")).toBe("id: keep-me\n");

    const bannedSource = jsonResponse(
      sampleFeed({
        companies: [
          {
            ...sampleFeed().companies[0],
            sources: ["https://www.crunchbase.com/organization/acme-robotics"],
          },
        ],
      }),
    );
    expect(await syncStartups({ fetchImpl: bannedSource, outDir, repoRoot: ROOT, log: quiet })).toBe(
      EXIT.COULD_NOT_CHECK,
    );
    expect(readFileSync(sentinel, "utf8")).toBe("id: keep-me\n");
  });

  it.skipIf(!hasPython)(
    "exits 3 and preserves existing files when cs_site_lint.py blocks a candidate",
    async () => {
      const outDir = tempDir();
      mkdirSync(path.join(outDir, "companies"), { recursive: true });
      const sentinel = path.join(outDir, "companies/keep-me.yaml");
      writeFileSync(sentinel, "id: keep-me\n", "utf8");

      const leaky = jsonResponse(
        sampleFeed({
          companies: [
            {
              ...sampleFeed().companies[0],
              description: "Built from notes saved in /Users/someone/notes for founders.",
            },
          ],
        }),
      );
      expect(await syncStartups({ fetchImpl: leaky, outDir, repoRoot: ROOT, log: quiet })).toBe(
        EXIT.COULD_NOT_CHECK,
      );
      expect(readFileSync(sentinel, "utf8")).toBe("id: keep-me\n");
    },
  );

  it.skipIf(!hasPython)(
    "translates upstream ranked editions to verified and validates entry fields",
    async () => {
      const outDir = tempDir();
      const rankedFeed = sampleFeed({
        editions: [
          ...sampleFeed().editions,
          {
            id: "2027-verified",
            title: "2027 Verified",
            kind: "ranked",
            published: "2027-04-10",
            summary: "Verified past-year $220K+ cash-comp headcount edition.",
            method: "Verified privately against records.",
            entries: [
              {
                company: "acme-robotics",
                group: "Overall",
                rank: 1,
                tier: "startup",
                high_comp_range: "1-4",
                revenue_range: "1m-5m",
                track: "cash-comp",
              },
            ],
          },
        ],
      });
      const fetchImpl = jsonResponse(rankedFeed);
      expect(await syncStartups({ fetchImpl, outDir, repoRoot: ROOT, log: quiet })).toBe(EXIT.OK);

      const editionRaw = readFileSync(
        path.join(outDir, "editions/2027-verified.yaml"),
        "utf8",
      );
      expect(editionRaw).toContain("kind: verified");
      expect(editionRaw).toContain("high_comp_range: 1-4");
      expect(editionRaw).toContain("track: cash-comp");
      const edition = EditionSchema.parse(parse(editionRaw, { version: "1.1" }));
      expect(edition.kind).toBe("verified");
      expect(edition.entries[0]?.rank).toBe(1);
      expect(edition.entries[0]?.high_comp_range).toBe("1-4");
      expect(edition.entries[0]?.track).toBe("cash-comp");

      // Invalid high_comp_range is rejected.
      const badRangeDir = tempDir();
      const badRangeFeed = jsonResponse(
        sampleFeed({
          editions: [
            {
              id: "2027-bad-range",
              title: "2027 Bad Range",
              kind: "ranked",
              published: "2027-04-10",
              summary: "Bad range edition.",
              method: "Test.",
              entries: [
                {
                  company: "acme-robotics",
                  group: "Overall",
                  rank: 1,
                  high_comp_range: "2-3",
                  track: "cash-comp",
                },
              ],
            },
          ],
        }),
      );
      expect(await syncStartups({ fetchImpl: badRangeFeed, outDir: badRangeDir, repoRoot: ROOT, log: quiet })).toBe(
        EXIT.COULD_NOT_CHECK,
      );
      expect(existsSync(path.join(badRangeDir, "editions/2027-bad-range.yaml"))).toBe(false);

      // Upstream ranked edition without positive integer rank is rejected.
      const badRankDir = tempDir();
      const badRankFeed = jsonResponse(
        sampleFeed({
          editions: [
            {
              id: "2027-bad",
              title: "2027 Bad",
              kind: "ranked",
              published: "2027-04-10",
              summary: "Bad ranked edition.",
              method: "Test.",
              entries: [{ company: "acme-robotics", group: "Overall" }],
            },
          ],
        }),
      );
      expect(await syncStartups({ fetchImpl: badRankFeed, outDir: badRankDir, repoRoot: ROOT, log: quiet })).toBe(
        EXIT.COULD_NOT_CHECK,
      );
      expect(existsSync(path.join(badRankDir, "editions/2027-bad.yaml"))).toBe(false);
    },
  );

  it("exits 2 on unknown options or combining --prebuild with --check", async () => {
    expect(
      await main(["--url", "https://evil.example/startups.json"], {}, { log: quiet }),
    ).toBe(EXIT.USAGE);
    expect(await main(["--prebuild", "--check"], {}, { log: quiet })).toBe(EXIT.USAGE);
  });

  it("runs CLI entry point when path contains spaces", () => {
    const dir = path.join(tempDir(), "Colorado Startups Space");
    const lbDir = path.join(dir, "scripts", "leaderboard");
    const canvasDir = path.join(dir, "scripts", "canvas", "lib");
    mkdirSync(lbDir, { recursive: true });
    mkdirSync(canvasDir, { recursive: true });
    cpSync(
      path.join(ROOT, "scripts/leaderboard/sync-startups.mjs"),
      path.join(lbDir, "sync-startups.mjs"),
    );
    cpSync(path.join(ROOT, "scripts/canvas/lib"), canvasDir, { recursive: true });
    symlinkSync(path.join(ROOT, "node_modules"), path.join(dir, "node_modules"), "dir");
    const run = spawnSync("node", [path.join(lbDir, "sync-startups.mjs"), "--help"], {
      encoding: "utf8",
    });
    expect(run.status).toBe(EXIT.OK);
    expect(run.stdout).toContain(
      "usage: node scripts/leaderboard/sync-startups.mjs [--prebuild] [--check]",
    );
  });
});
