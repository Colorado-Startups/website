import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { mainNav, type Surface } from "@cs/webseidon/nav";

import { loadSite } from "../src/site.ts";

const REGION_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(REGION_DIR, "..");

const EXPECTED_WORKERS: Record<string, { name: string; domain: string }> = {
  "neuron-basin": { name: "genome-basin-site", domain: "neuron-basin.coloradostartups.org" },
  "graviton-upland": { name: "aero-plateau-site", domain: "graviton-upland.coloradostartups.org" },
  "therma-mesa": { name: "therma-mesa-site", domain: "thermamesa.co" },
  "plasma-prairie": { name: "fusion-canyon-site", domain: "plasma-prairie.coloradostartups.org" },
  "fluxon-ridge": { name: "spacepeak", domain: "fluxon-ridge.coloradostartups.org" },
  "photon-mountain": { name: "photon-mountain-site", domain: "photonmountain.co" },
  "zeolite-plateau": { name: "helios-mesa-site", domain: "zeolite-plateau.coloradostartups.org" },
};

const REGION_IDS = Object.keys(EXPECTED_WORKERS);

test("all seven region site.json files wire extraLinks after the 11 contract surfaces", () => {
  const contract = JSON.parse(readFileSync(join(ROOT, "sites/contract.json"), "utf8")) as { surfaces: Surface[] };
  for (const id of REGION_IDS) {
    const site = loadSite(ROOT, id);
    assert.ok(site.extraLinks?.length, `${id} missing extraLinks`);
    const own = (site.extraLinks ?? []).map((e) => ({
      id: e.id ?? (e.href.replace(/^\/+|\/+$/g, "").replaceAll("/", "-") || "extra"),
      label: e.label,
      href: e.href,
    }));
    const nav = mainNav(contract.surfaces, own);
    assert.equal(nav.length, 12);
    assert.equal(nav.at(-1)?.label, "About");
    assert.equal(nav.at(-1)?.href, "/about/");
  }
});

test("all pack/anchors.json files have valid https URLs and zero em dashes", () => {
  for (const id of REGION_IDS) {
    const raw = readFileSync(join(ROOT, `sites/${id}/pack/anchors.json`), "utf8");
    assert.equal(raw.includes("\u2014"), false, `${id} contains em dash`);
    const data = JSON.parse(raw) as {
      region: string;
      anchors: Array<{ id: string; name: string; url?: string; fact?: { sourceUrl?: string; sourceTitle?: string }; sources?: Array<{ url?: string }> }>;
    };
    assert.equal(data.region, id);
    assert.ok(data.anchors.length > 0);
    const seenIds = new Set<string>();
    for (const a of data.anchors) {
      assert.equal(seenIds.has(a.id), false, `${id} duplicate anchor id ${a.id}`);
      seenIds.add(a.id);
      const primary = a.url ?? a.sources?.[0]?.url;
      assert.ok(primary, `${id}/${a.id} missing url or sources[0].url`);
      assert.match(primary, /^https:\/\//);
      if (a.fact?.sourceUrl) assert.match(a.fact.sourceUrl, /^https:\/\//);
      if (a.fact?.sourceTitle) {
        assert.equal(/^(census_geocoder|eia)$/i.test(a.fact.sourceTitle), false, `${id}/${a.id} raw internal sourceTitle`);
      }
      const seenSourceUrls = new Set<string>();
      for (const s of a.sources ?? []) {
        if (s.url) {
          assert.match(s.url, /^https:\/\//);
          assert.equal(seenSourceUrls.has(s.url), false, `${id}/${a.id} duplicate source url ${s.url}`);
          seenSourceUrls.add(s.url);
        }
      }
    }
  }
  const aero = JSON.parse(readFileSync(join(ROOT, "sites/graviton-upland/pack/anchors.json"), "utf8")) as {
    anchors: Array<{ id: string; sources?: Array<{ title?: string; url?: string }> }>;
  };
  const buckley = aero.anchors.find((a) => a.id === "buckley-space-force-base");
  assert.ok(buckley && (buckley.sources?.length ?? 0) >= 2);
});

test("all seven region wrangler.jsonc configs resolve main, assets, and disable workers.dev", () => {
  for (const id of REGION_IDS) {
    const expected = EXPECTED_WORKERS[id]!;
    const siteDir = join(ROOT, "sites", id);
    const cfg = JSON.parse(readFileSync(join(siteDir, "wrangler.jsonc"), "utf8")) as {
      name: string;
      main: string;
      workers_dev: boolean;
      vars: { CS_REGION: string; CS_SITE_DOMAIN: string };
      services?: Array<{ binding: string; service: string }>;
      assets: { directory: string; binding: string; run_worker_first?: string[] };
    };
    assert.equal(cfg.name, expected.name);
    assert.equal(cfg.workers_dev, false);
    assert.equal(cfg.vars.CS_REGION, id);
    assert.equal(cfg.vars.CS_SITE_DOMAIN, expected.domain);
    assert.deepEqual(cfg.services, [{ binding: "AUTH", service: "coloradostartups-site" }]);
    assert.equal(cfg.assets.binding, "ASSETS");
    assert.deepEqual(cfg.assets.run_worker_first, [
      "/mcp",
      "/mcp/*",
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/*",
      "/.well-known/mcp/server-card.json",
    ]);
    assert.equal(existsSync(resolve(siteDir, cfg.main)), true);
  }
});

test("machine-readable routes (robots.txt, llms.txt, security.txt, anchors.json) produce valid outputs", async () => {
  const prevCwd = process.cwd();
  process.chdir(REGION_DIR);
  try {
    const robots = await import("../src/pages/robots.txt.ts");
    const llms = await import("../src/pages/llms.txt.ts");
    const security = await import("../src/pages/.well-known/security.txt.ts");
    const ard = await import("../src/pages/.well-known/ard.json.ts");
    const anchors = await import("../src/pages/data/anchors.json.ts");

    const robotsText = await (await robots.GET({} as never)).text();
    assert.match(robotsText, /Sitemap: https:\/\/neuron-basin\.coloradostartups\.org\/sitemap-index\.xml/);

    const llmsText = await (await llms.GET({} as never)).text();
    assert.match(llmsText, /- \[Startups\]\(https:\/\/neuron-basin\.coloradostartups\.org\/startups\/\):/);
    assert.match(llmsText, /- \[Agencies\]\(https:\/\/coloradostartups\.org\/economic-development\/\):/);
    assert.match(llmsText, /- \[About\]\(https:\/\/neuron-basin\.coloradostartups\.org\/about\/\):/);
    assert.match(llmsText, /- \[Anchors JSON\]\(https:\/\/neuron-basin\.coloradostartups\.org\/data\/anchors\.json\):/);
    assert.match(llmsText, /- \[Agentic Resource Discovery\]\(https:\/\/neuron-basin\.coloradostartups\.org\/\.well-known\/ard\.json\):/);

    const secText = await (await security.GET({} as never)).text();
    assert.match(secText, /Canonical: https:\/\/neuron-basin\.coloradostartups\.org\/\.well-known\/security\.txt/);

    const ardJson = JSON.parse(await (await ard.GET({} as never)).text()) as {
      specVersion: string;
      entries: Array<{ identifier: string; displayName: string; type: string; url: string; representativeQueries: string[] }>;
    };
    assert.equal(ardJson.specVersion, "0.91");
    assert.equal(ardJson.entries.length, 2);
    for (const entry of ardJson.entries) {
      assert.match(entry.identifier, /^urn:air:/);
      assert.ok(entry.displayName.length > 0);
      assert.equal(entry.type, "application/mcp-server-card+json");
      assert.match(entry.url, /^https:\/\//);
      assert.ok(entry.representativeQueries.length >= 2 && entry.representativeQueries.length <= 5);
    }

    const anchorsJson = JSON.parse(await (await anchors.GET({} as never)).text()) as { anchors: unknown[] };
    assert.equal(anchorsJson.anchors.length, 9);
  } finally {
    process.chdir(prevCwd);
  }
});
