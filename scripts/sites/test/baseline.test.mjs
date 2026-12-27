import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { gradeSite } from "../lib/grade.mjs";
import { ROOT, SITES_DIR, load, problems } from "../lib/load.mjs";

const { contract, sites } = load();

test("sites/ holds eleven surfaces, requiredNavLinks, dataFeeds, and eight sites, main first", () => {
  assert.equal(contract.surfaces.length, 11);
  assert.deepEqual(sites.map((s) => s.id), contract.sites);
  assert.equal(sites.length, 8);
  assert.equal(sites[0].id, "main");
  assert.deepEqual(
    contract.requiredNavLinks.map((l) => l.id),
    ["economic-development", "contributors", "leaderboards"],
  );
  assert.equal(contract.dataFeeds.length, 8);
});

test("problems() names a missing baseline grade, an unknown stand-in and a site with no folder", () => {
  const bad = structuredClone(sites[1]);
  delete bad.baseline.grades.map;
  bad.standIns = { ...(bad.standIns ?? {}), nonsense: "directory" };
  const badContract = structuredClone(contract);
  badContract.requiredNavLinks.push({ id: "economic-development", label: "", mainHref: "economic-development/", regionHref: "http://bad" });
  badContract.dataFeeds.push("BAD FEED");
  const found = problems(badContract, [bad], [bad.id]).join("\n");
  assert.match(found, /baseline has no grade for "map"/);
  assert.match(found, /unknown surface "nonsense"/);
  assert.match(found, /must start and end with \//);
  assert.match(found, /contract\.json lists sites/);
  assert.match(found, /repeats requiredNavLinks id "economic-development"/);
  assert.match(found, /needs a label/);
  assert.match(found, /mainHref must start with \//);
  assert.match(found, /regionHref must start with https:\/\/ or \//);
  assert.match(found, /dataFeeds entry "BAD FEED"/);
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

// The recording is the evidence for every baseline. A raised baseline comes with a new
// recording in the same pull request, so no total or date is fixed here.
test("the recorded observations grade to exactly the baselines in the site files", () => {
  const recorded = JSON.parse(readFileSync(join(SITES_DIR, "baseline/observations.json"), "utf8"));
  assert.match(recorded.recorded, /^\d{4}-\d{2}-\d{2}$/);
  for (const site of sites) {
    const obs = recorded.sites[site.id];
    assert.ok(obs, `no recorded observations for ${site.id}`);
    const grid = gradeSite(contract, site, obs);
    for (const [surface, grade] of Object.entries(site.baseline.grades)) {
      assert.equal(
        grid[surface].grade,
        grade,
        `${site.id} ${surface}: record again with --live --record sites/baseline/observations.json`,
      );
    }
  }
});
