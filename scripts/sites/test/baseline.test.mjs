import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { gradeSite, tally } from "../lib/grade.mjs";
import { ROOT, SITES_DIR, load, problems } from "../lib/load.mjs";

const { contract, sites } = load();

test("sites/ holds nine surfaces and seven sites, main first", () => {
  assert.equal(contract.surfaces.length, 9);
  assert.deepEqual(sites.map((s) => s.id), contract.sites);
  assert.equal(sites.length, 7);
  assert.equal(sites[0].id, "main");
});

test("problems() names a missing baseline grade, an unknown stand-in and a site with no folder", () => {
  const bad = structuredClone(sites[1]);
  delete bad.baseline.grades.map;
  bad.standIns.nonsense = "directory";
  const found = problems(contract, [bad], [bad.id]).join("\n");
  assert.match(found, /baseline has no grade for "map"/);
  assert.match(found, /unknown surface "nonsense"/);
  assert.match(found, /must start and end with \//);
  assert.match(found, /contract\.json lists sites/);
});

// The region domains have a second home in packages/shared until Phase 1 moves
// REGION_META onto these files. Until then this test is what keeps the two equal.
test("each region site's domain equals the one in packages/shared REGION_META", () => {
  const source = readFileSync(join(ROOT, "packages/shared/src/regions.ts"), "utf8");
  for (const site of sites.filter((s) => s.region)) {
    const row = source.match(new RegExp(`"${site.region}":\\s*\\{[^}]*\\bdomain:\\s*"([^"]+)"`));
    assert.ok(row, `REGION_META has no domain for ${site.region}`);
    assert.equal(site.domain, row[1], site.id);
  }
});

test("the baselines in the site files add up to the 2026-12-12 grid: 16, 16, 31", () => {
  const grid = Object.fromEntries(
    sites.map((s) => [s.id, Object.fromEntries(Object.entries(s.baseline.grades).map(([k, grade]) => [k, { grade }]))]),
  );
  const t = tally(grid);
  assert.deepEqual([t.present, t.partial, t.missing, t.cells], [16, 16, 31, 63]);
});

test("the observations recorded on 2026-12-12 grade to exactly those baselines", () => {
  const recorded = JSON.parse(readFileSync(join(SITES_DIR, "baseline/observations.json"), "utf8"));
  assert.equal(recorded.recorded, "2026-12-12");
  const grid = {};
  for (const site of sites) {
    const obs = recorded.sites[site.id];
    assert.ok(obs, `no recorded observations for ${site.id}`);
    grid[site.id] = gradeSite(contract, site, obs);
    for (const [surface, grade] of Object.entries(site.baseline.grades)) {
      assert.equal(grid[site.id][surface].grade, grade, `${site.id} ${surface}`);
    }
  }
  const t = tally(grid);
  assert.deepEqual([t.present, t.partial, t.missing], [16, 16, 31]);
});
