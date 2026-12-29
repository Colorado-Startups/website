import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { mainNav } from "@cs/webseidon/nav";

import { loadData, loadSite, REGION_FAVICON_STEM, regionFaviconPath, tabGroups } from "../src/site.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const contract = JSON.parse((await import("node:fs")).readFileSync(join(root, "sites/contract.json"), "utf8"));

test("every region site in sites/ loads, and the main site is refused", () => {
  for (const id of contract.sites.filter((s: string) => s !== "main")) {
    const site = loadSite(root, id);
    assert.equal(site.region, id);
    assert.match(site.domain, /^(?:[a-z]+\.co|[a-z]+(?:-[a-z]+)*\.coloradostartups\.org)$/);
  }
  assert.throws(() => loadSite(root, "main"), /no region/);
});

test("the layout's nav is the contract: eleven labels at their first paths", () => {
  const nav = mainNav(contract.surfaces);
  assert.deepEqual(
    nav.map((l) => [l.label, l.href]),
    contract.surfaces.map((s: { label: string; paths: string[] }) => [s.label, s.paths[0]]),
  );
});

test("loadData maps the pulled files to the seven tabs and names a missing file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "region-data-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["companies", "investors", "angel-investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events"]) {
    writeFileSync(join(dir, `${name}.json`), JSON.stringify([{ id: name }]));
  }
  const data = loadData(dir);
  assert.equal(data.startups[0].id, "companies");
  assert.equal(data["angel-investors"][0].id, "angel-investors");
  assert.equal(data.sponsors[0].id, "sponsor-leaderboard");
  assert.equal(data.mentors[0].id, "mentor-leaderboard");
  assert.throws(() => loadData(join(dir, "nowhere")), /pull\.mjs/);
});

test("tabGroups keeps every own row, caps statewide rows and counts the rest", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, title: "", href: null, facts: [], text: "", region: i < 2 ? "therma-mesa" : "photon-mountain" }));
  const g = tabGroups(rows, "therma-mesa", 10);
  assert.equal(g.own.length, 2);
  assert.equal(g.statewide.length, 10);
  assert.equal(g.more, 18);
  assert.deepEqual(tabGroups([], "therma-mesa"), { own: [], statewide: [], more: 0 });
});

test("regional /community/ page links to the Contributor Leaderboard and rating flow", () => {
  const communityAstro = readFileSync(join(root, "region/src/pages/community/index.astro"), "utf8");
  assert.match(communityAstro, /https:\/\/coloradostartups\.org\/contributors\//);
  assert.match(communityAstro, /https:\/\/coloradostartups\.org\/contributors\/rate\//);
  assert.match(communityAstro, /https:\/\/github\.com\/Colorado-Startups\/\$\{site\.id\}/);
  assert.match(communityAstro, /<p class="ai-note">Guildalf is a Hero Agent\.<\/p>/);
});

test("every regional site has a locked Brand favicon.ico served at /favicon.ico", () => {
  const lock = JSON.parse(readFileSync(join(root, "brand.lock.json"), "utf8")) as {
    files: Record<string, string>;
  };
  for (const id of contract.sites.filter((s: string) => s !== "main")) {
    const icoPath = regionFaviconPath(root, id);
    assert.equal(existsSync(icoPath), true, `missing favicon for ${id}: ${icoPath}`);
    const buf = readFileSync(icoPath);
    assert.deepEqual([...buf.subarray(0, 4)], [0, 0, 1, 0], `${id} favicon is not a valid ICO`);
    const digest = createHash("sha256").update(buf).digest("hex");
    const stem = REGION_FAVICON_STEM[id] ?? id;
    assert.equal(digest, lock.files[`dist/favicons/${stem}/favicon.ico`], `${id} favicon sha256 mismatch`);
  }
  assert.equal(existsSync(join(root, "region/src/pages/favicon.ico.ts")), true);
  const layout = readFileSync(join(root, "region/src/layouts/RegionLayout.astro"), "utf8");
  assert.match(layout, /<link rel="icon" href="\/favicon\.ico"/);
  assert.throws(() => regionFaviconPath(root, "main"), /no region/);
});
