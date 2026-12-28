import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { checkConfigDrift, checkLiveDrift } from "../lib/drift.mjs";
import { ROOT, SITES_DIR, load } from "../lib/load.mjs";

const RECORDED = join(SITES_DIR, "baseline/observations.json");

function makeCleanObserved(contract, sites) {
  const observed = {};
  for (const site of sites) {
    observed[site.id] = {
      paths: Object.fromEntries(
        [
          ...contract.surfaces.flatMap((s) => s.paths),
          ...(site.region === null ? contract.requiredNavLinks.map((l) => l.mainHref) : []),
        ].map((p) => [p, { status: 200 }]),
      ),
      home: {
        nav: contract.requiredNavLinks.map((l) => ({
          label: l.label,
          href: site.region === null ? l.mainHref : l.regionHref,
        })),
      },
      feeds: Object.fromEntries(
        contract.dataFeeds.map((f) => [f, { status: 200, count: 12, idsHash: `hash-${f}` }]),
      ),
    };
  }
  return observed;
}

test("checkConfigDrift passes cleanly on the live repo", () => {
  const res = checkConfigDrift();
  assert.deepEqual(res.issues, []);
  assert.equal(res.ok, true);
});

test("checkConfigDrift catches drifted wrangler.jsonc and missing requiredNavLinks in region/src/nav.ts", (t) => {
  const tmpRoot = mkdtempSync(join(tmpdir(), "site-drift-cfg-"));
  t.after(() => rmSync(tmpRoot, { recursive: true, force: true }));

  cpSync(join(ROOT, "sites"), join(tmpRoot, "sites"), { recursive: true });
  cpSync(join(ROOT, "data/regions"), join(tmpRoot, "data/regions"), { recursive: true });
  cpSync(join(ROOT, "packages/shared/src/regions.ts"), join(tmpRoot, "packages/shared/src/regions.ts"));
  cpSync(join(ROOT, "scripts/sources/pull.mjs"), join(tmpRoot, "scripts/sources/pull.mjs"));
  cpSync(join(ROOT, "region/src/nav.ts"), join(tmpRoot, "region/src/nav.ts"));
  cpSync(join(ROOT, "site/src/components/ui/nav.ts"), join(tmpRoot, "site/src/components/ui/nav.ts"));

  const wranglerPath = join(tmpRoot, "sites/fluxon-ridge/wrangler.jsonc");
  const cfg = JSON.parse(readFileSync(wranglerPath, "utf8"));
  cfg.compatibility_date = "2025-01-01";
  cfg.vars.CS_SITE_DOMAIN = "wrong.co";
  cfg.workers_dev = true;
  writeFileSync(wranglerPath, JSON.stringify(cfg, null, 2));

  const regionNavPath = join(tmpRoot, "region/src/nav.ts");
  const regionNav = readFileSync(regionNavPath, "utf8").replace("Agencies", "Removed Link");
  writeFileSync(regionNavPath, regionNav);

  const res = checkConfigDrift({ root: tmpRoot, sitesDir: join(tmpRoot, "sites") });
  assert.equal(res.ok, false);
  const joined = res.issues.join("\n");
  assert.match(joined, /fluxon-ridge\/wrangler\.jsonc compatibility_date/);
  assert.match(joined, /fluxon-ridge\/wrangler\.jsonc vars\.CS_SITE_DOMAIN/);
  assert.match(joined, /fluxon-ridge\/wrangler\.jsonc workers_dev must be false/);
  assert.match(joined, /region\/src\/nav\.ts missing label "Agencies"/);
});

test("checkLiveDrift flags missing Agencies on all 7 regional sites and missing main feeds/paths", () => {
  const { contract, sites } = load();
  const recorded = JSON.parse(readFileSync(RECORDED, "utf8")).sites;
  for (const site of sites.filter((s) => s.region !== null)) {
    recorded[site.id].home.nav = recorded[site.id].home.nav.filter((n) => n.label !== "Agencies");
  }
  const res = checkLiveDrift(contract, sites, recorded);
  const econMissing = res.issues.filter(
    (i) => i.site !== "main" && i.kind === "nav" && i.id === "economic-development" && i.detail.includes("missing nav link"),
  );
  assert.equal(econMissing.length, 7);
  assert.deepEqual(
    econMissing.map((i) => i.site).sort(),
    sites.filter((s) => s.region !== null).map((s) => s.id).sort(),
  );
  assert.ok(
    res.issues.some((i) => i.site === "main" && i.kind === "nav" && i.id === "economic-development" && i.detail.includes("was not observed")),
  );
  assert.ok(
    res.issues.some((i) => i.site === "main" && i.kind === "feed" && i.id === "*"),
  );
});

test("checkLiveDrift detects wrong href, main 404, unobserved main path, stale feed count, missing/differing IDs hash, and 404 feed", () => {
  const { contract, sites } = load();
  const observed = makeCleanObserved(contract, sites);

  observed["photon-mountain"].home.nav = observed["photon-mountain"].home.nav.map((n) =>
    n.label === "Agencies" ? { ...n, href: "/wrong/" } : n,
  );
  observed.main.paths["/economic-development/"] = { status: 404 };
  delete observed.main.paths["/contributors/"];
  observed["fluxon-ridge"].feeds.companies = { status: 200, count: 11, idsHash: "hash-companies" };
  observed["plasma-prairie"].feeds.investors = { status: 200, count: 12, idsHash: "different-hash" };
  observed["graviton-upland"].feeds.resources = { status: 200, count: 12 };
  observed["neuron-basin"].feeds["mentor-leaderboard"] = { status: 404 };

  const res = checkLiveDrift(contract, sites, observed);
  const details = res.issues.map((i) => `${i.site}:${i.kind}:${i.id}:${i.detail}`).join("\n");
  assert.match(details, /photon-mountain:nav:economic-development:.*\/wrong\//);
  assert.match(details, /main:nav:economic-development:.*did not answer 2xx/);
  assert.match(details, /main:nav:contributors:.*was not observed/);
  assert.match(details, /fluxon-ridge:feed:companies:.*11 records, main has 12/);
  assert.match(details, /plasma-prairie:feed:investors:.*IDs differ from main/);
  assert.match(details, /graviton-upland:feed:resources:.*missing a valid record ID hash/);
  assert.match(details, /neuron-basin:feed:mentor-leaderboard:.*status 404/);

  const noMainFeeds = makeCleanObserved(contract, sites);
  delete noMainFeeds.main.feeds;
  const noFeedRes = checkLiveDrift(contract, sites, noMainFeeds);
  assert.equal(noFeedRes.checkedFeeds, 0);
  assert.match(
    noFeedRes.issues.map((i) => `${i.site}:${i.kind}:${i.id}:${i.detail}`).join("\n"),
    /main:feed:\*:missing main open-data feed observations/,
  );

  const mainNoHash = makeCleanObserved(contract, sites);
  delete mainNoHash.main.feeds.companies.idsHash;
  const mainHashRes = checkLiveDrift(contract, sites, mainNoHash);
  assert.match(
    mainHashRes.issues.map((i) => `${i.site}:${i.kind}:${i.id}:${i.detail}`).join("\n"),
    /main:feed:companies:.*missing a valid record ID hash/,
  );
});

test("checkLiveDrift passes with 0 issues when all 8 sites match nav links and 8 feeds", () => {
  const { contract, sites } = load();
  const observed = makeCleanObserved(contract, sites);
  const res = checkLiveDrift(contract, sites, observed);
  assert.deepEqual(res.issues, []);
  assert.equal(res.checkedSites, 8);
  assert.equal(res.checkedFeeds, 8);
});
