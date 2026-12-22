import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { mainNav } from "@cs/webseidon/nav";

import { loadData, loadSite, tabGroups } from "../src/site.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const contract = JSON.parse((await import("node:fs")).readFileSync(join(root, "sites/contract.json"), "utf8"));

test("every region site in sites/ loads, and the main site is refused", () => {
  for (const id of contract.sites.filter((s: string) => s !== "main")) {
    const site = loadSite(root, id);
    assert.equal(site.region, id);
    assert.match(site.domain, /\.co$/);
  }
  assert.throws(() => loadSite(root, "main"), /no region/);
});

test("the layout's nav is the contract: ten labels at their first paths", () => {
  const nav = mainNav(contract.surfaces);
  assert.deepEqual(
    nav.map((l) => [l.label, l.href]),
    contract.surfaces.map((s: { label: string; paths: string[] }) => [s.label, s.paths[0]]),
  );
});

test("loadData maps the pulled files to the six tabs and names a missing file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "region-data-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of ["companies", "investors", "sponsor-leaderboard", "mentor-leaderboard", "resources", "events"]) {
    writeFileSync(join(dir, `${name}.json`), JSON.stringify([{ id: name }]));
  }
  const data = loadData(dir);
  assert.equal(data.startups[0].id, "companies");
  assert.equal(data.sponsors[0].id, "sponsor-leaderboard");
  assert.equal(data.mentors[0].id, "mentor-leaderboard");
  assert.throws(() => loadData(join(dir, "nowhere")), /pull\.mjs/);
});

test("tabGroups keeps every own row, caps statewide rows and counts the rest", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, title: "", href: null, facts: [], text: "", region: i < 2 ? "therma-caldera" : "photon-mountain" }));
  const g = tabGroups(rows, "therma-caldera", 10);
  assert.equal(g.own.length, 2);
  assert.equal(g.statewide.length, 10);
  assert.equal(g.more, 18);
  assert.deepEqual(tabGroups([], "therma-caldera"), { own: [], statewide: [], more: 0 });
});

test("regional /community/ page links to the Contributor Leaderboard and rating flow", () => {
  const communityAstro = readFileSync(join(root, "region/src/pages/community/index.astro"), "utf8");
  assert.match(communityAstro, /https:\/\/coloradostartups\.org\/contributors\//);
  assert.match(communityAstro, /https:\/\/coloradostartups\.org\/contributors\/rate\//);
  assert.match(communityAstro, /https:\/\/github\.com\/Colorado-Startups\/\$\{site\.id\}/);
});

test("every region site has a pinned ICO favicon and RegionLayout links /favicon.ico", async () => {
  const layout = readFileSync(join(root, "region/src/layouts/RegionLayout.astro"), "utf8");
  assert.match(layout, /<link rel="icon" href="\/favicon\.ico" sizes="48x48" \/>/);
  const endpoint = await import("../src/pages/favicon.ico.ts");
  for (const id of contract.sites.filter((s: string) => s !== "main")) {
    const ico = readFileSync(join(root, "site/public/art/brand/favicons", `${id}.ico`));
    assert.ok(ico.length > 0, `${id}.ico is non-empty`);
    assert.equal(ico[0], 0x00, `${id}.ico header byte 0`);
    assert.equal(ico[1], 0x00, `${id}.ico header byte 1`);
    assert.equal(ico[2], 0x01, `${id}.ico header byte 2`);
    assert.equal(ico[3], 0x00, `${id}.ico header byte 3`);
  }
  const origCwd = process.cwd();
  const origSite = process.env.CS_SITE_ID;
  try {
    process.chdir(join(root, "region"));
    process.env.CS_SITE_ID = "photon-mountain";
    const res = await endpoint.GET({} as never);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/x-icon");
    const body = Buffer.from(await res.arrayBuffer());
    assert.deepEqual(body, readFileSync(join(root, "site/public/art/brand/favicons/photon-mountain.ico")));
  } finally {
    process.chdir(origCwd);
    if (origSite === undefined) delete process.env.CS_SITE_ID;
    else process.env.CS_SITE_ID = origSite;
  }
});
