import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { parse } from "yaml";

import {
  assertAllowedFeedUrl,
  main,
  pickCanonicalFields,
  validateCanonicalRecords,
} from "../../../../scripts/canvas/sync-from-resources.mjs";
import { FIELD_ORDER, recordYaml } from "../../../../scripts/canvas/lib/yaml.mjs";

const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

function sampleRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "cmu-geo-exchange",
    name: "CMU Geo-Exchange",
    url: "https://www.coloradomesa.edu/sustainability/initiatives/geo-grid.html",
    stage: "support",
    substage: "organizations",
    city: "Grand Junction",
    type: "university",
    description: "Campus-scale geo-exchange loop serving Colorado Mesa University in Grand Junction.",
    tags: ["energy", "geothermal"],
    source: "cs",
    status: "active",
    last_checked: "2026-12-22",
    added: "2026-12-22",
    ...overrides,
  };
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    rmSync(tmpDirs.pop()!, { recursive: true, force: true });
  }
});

describe("sync-from-resources", () => {
  it("syncs from --from-dir (add, update, unchanged, orphan remove) and preserves .gitkeep", async () => {
    const srcRoot = makeTempDir("cs-res-src-");
    const targetDir = makeTempDir("cs-res-dst-");

    mkdirSync(path.join(srcRoot, "data/resources/support"), { recursive: true });
    mkdirSync(path.join(srcRoot, "data/resources/launch"), { recursive: true });
    mkdirSync(path.join(targetDir, "support"), { recursive: true });
    writeFileSync(path.join(targetDir, ".gitkeep"), "", "utf8");

    const unchangedRec = sampleRecord({ id: "same-one", url: "https://same.example/" });
    const updatedRec = sampleRecord({
      id: "updated-one",
      url: "https://updated.example/",
      last_checked: "2026-12-22",
    });
    const addedRec = sampleRecord({
      id: "added-one",
      stage: "launch",
      substage: "develop",
      url: "https://added.example/",
    });

    writeFileSync(path.join(targetDir, "support/same-one.yaml"), recordYaml(unchangedRec), "utf8");
    writeFileSync(
      path.join(targetDir, "support/updated-one.yaml"),
      recordYaml({ ...updatedRec, last_checked: "2026-10-01" }),
      "utf8",
    );
    writeFileSync(
      path.join(targetDir, "support/orphan-one.yaml"),
      recordYaml(sampleRecord({ id: "orphan-one", url: "https://orphan.example/" })),
      "utf8",
    );

    writeFileSync(path.join(srcRoot, "data/resources/support/same-one.yaml"), recordYaml(unchangedRec), "utf8");
    writeFileSync(path.join(srcRoot, "data/resources/support/updated-one.yaml"), recordYaml(updatedRec), "utf8");
    writeFileSync(path.join(srcRoot, "data/resources/launch/added-one.yaml"), recordYaml(addedRec), "utf8");

    const logs: string[] = [];
    const checkBefore = await main(["--from-dir", srcRoot, "--target", targetDir, "--check"], {
      log: (s) => logs.push(s),
      error: () => {},
    });
    expect(checkBefore).toBe(1);
    expect(existsSync(path.join(targetDir, "support/orphan-one.yaml"))).toBe(true);

    const dryCode = await main(["--from-dir", srcRoot, "--target", targetDir, "--dry-run"], {
      log: (s) => logs.push(s),
      error: () => {},
    });
    expect(dryCode).toBe(0);
    expect(existsSync(path.join(targetDir, "launch/added-one.yaml"))).toBe(false);

    const applyCode = await main(["--from-dir", srcRoot, "--target", targetDir], {
      log: (s) => logs.push(s),
      error: () => {},
    });
    expect(applyCode).toBe(0);
    expect(existsSync(path.join(targetDir, ".gitkeep"))).toBe(true);
    expect(existsSync(path.join(targetDir, "support/orphan-one.yaml"))).toBe(false);
    expect(existsSync(path.join(targetDir, "launch/added-one.yaml"))).toBe(true);
    expect(readFileSync(path.join(targetDir, "support/updated-one.yaml"), "utf8")).toBe(recordYaml(updatedRec));

    const checkAfter = await main(["--from-dir", srcRoot, "--target", targetDir, "--check"], {
      log: (s) => logs.push(s),
      error: () => {},
    });
    expect(checkAfter).toBe(0);
    expect(logs.at(-1)).toContain("0 added, 0 updated, 0 removed, 3 unchanged");
  });

  it("strips derived feed fields and writes canonical recordYaml from --from-feed", async () => {
    const targetDir = makeTempDir("cs-res-feed-");
    const rec = {
      ...sampleRecord(),
      category: "universities-and-research",
      region: "zeolite-plateau",
      corridors: ["zeolite-plateau"],
      corridor: "zeolite-plateau",
      canonical_domain: "coloradomesa.edu",
    };

    const stripped = pickCanonicalFields(rec);
    expect(Object.keys(stripped)).toEqual(FIELD_ORDER.filter((k) => k in stripped));
    expect("category" in stripped).toBe(false);
    expect("corridors" in stripped).toBe(false);

    const mockFetch = async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return new Response(JSON.stringify({ schema: "1.0", count: 1, resources: [rec] }), { status: 200 });
    };

    const logs: string[] = [];
    const code = await main(["--target", targetDir], {
      fetchImpl: mockFetch,
      log: (s) => logs.push(s),
      error: () => {},
    });
    expect(code).toBe(0);
    const written = readFileSync(path.join(targetDir, "support/cmu-geo-exchange.yaml"), "utf8");
    expect(written).toBe(recordYaml(stripped));
    expect(Object.keys(parse(written))).toEqual(FIELD_ORDER.filter((k) => k in stripped));
  });

  it("rejects invalid records, empty feeds, invalid dates, and disallowed feed URLs", async () => {
    expect(() => assertAllowedFeedUrl("http://colorado-startups.github.io/resources/resources.json")).toThrow(/https/);
    expect(() => assertAllowedFeedUrl("https://evil.example/resources.json")).toThrow(/not allowed/);
    expect(assertAllowedFeedUrl("https://colorado-startups.github.io/resources/resources.json")).toBe(
      "https://colorado-startups.github.io/resources/resources.json",
    );

    expect(validateCanonicalRecords([]).join("\n")).toMatch(/zero resource records/);
    expect(validateCanonicalRecords([sampleRecord({ last_checked: "2026-13-45" })]).join("\n")).toMatch(
      /invalid last_checked/,
    );
    expect(validateCanonicalRecords([sampleRecord({ added: "2026-02-30" })]).join("\n")).toMatch(
      /invalid added/,
    );
    expect(validateCanonicalRecords([sampleRecord({ id: "../escape" })]).join("\n")).toMatch(/invalid id/);
    expect(validateCanonicalRecords([sampleRecord({ stage: "idea", substage: "investors" })]).join("\n")).toMatch(
      /does not belong to stage/,
    );
    expect(
      validateCanonicalRecords([
        sampleRecord({ id: "dup-a", url: "https://example.org/a" }),
        sampleRecord({ id: "dup-b", url: "https://www.example.org/a/" }),
      ]).join("\n"),
    ).toMatch(/duplicate url key/);
    expect(
      validateCanonicalRecords([sampleRecord({ id: "dup-id", url: "https://one.example/" }), sampleRecord({ id: "dup-id", url: "https://two.example/" })]).join("\n"),
    ).toMatch(/duplicate id/);
    expect(validateCanonicalRecords([sampleRecord({ source: "oedit" })])).toEqual([]);
    expect(validateCanonicalRecords([sampleRecord({ source: "colorado-sbdc-network" })])).toEqual([]);
    expect(validateCanonicalRecords([sampleRecord({ source: "Bad Source" })]).join("\n")).toMatch(/invalid source/);
    expect(validateCanonicalRecords([sampleRecord({ source: "https://evil.example" })]).join("\n")).toMatch(
      /invalid source/,
    );
    expect(validateCanonicalRecords([sampleRecord({ source: "" })]).join("\n")).toMatch(/invalid source/);
    expect(validateCanonicalRecords([sampleRecord({ description: "See https://example.org for details." })]).join("\n")).toMatch(/contains URL/);
    expect(
      validateCanonicalRecords([sampleRecord({ description: "A test\u2014description." })]).join("\n"),
    ).toMatch(/em dash/);

    const targetDir = makeTempDir("cs-res-bad-");
    const sentinel = path.join(targetDir, "support/keep.yaml");
    mkdirSync(path.dirname(sentinel), { recursive: true });
    writeFileSync(sentinel, recordYaml(sampleRecord()), "utf8");

    const emptyFeedCode = await main(["--target", targetDir], {
      fetchImpl: async () => new Response(JSON.stringify({ resources: [] }), { status: 200 }),
      log: () => {},
      error: () => {},
    });
    expect(emptyFeedCode).toBe(3);
    expect(existsSync(sentinel)).toBe(true);

    const badHostCode = await main(["--from-feed", "https://evil.example/resources.json", "--target", targetDir], {
      log: () => {},
      error: () => {},
    });
    expect(badHostCode).toBe(2);
  });
});
