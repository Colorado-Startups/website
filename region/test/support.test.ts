import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { mainNav, type Surface } from "@cs/webseidon/nav";

import { loadSite } from "../src/site.ts";

const REGION_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = resolve(REGION_DIR, "..");

test("genome-basin site.json wires extraLinks after the 9 contract surfaces", () => {
  const site = loadSite(ROOT, "genome-basin");
  assert.ok(site.extraLinks?.length);
  const contract = JSON.parse(readFileSync(join(ROOT, "sites/contract.json"), "utf8")) as { surfaces: Surface[] };
  const own = (site.extraLinks ?? []).map((e) => ({
    id: e.id ?? (e.href.replace(/^\/+|\/+$/g, "").replaceAll("/", "-") || "extra"),
    label: e.label,
    href: e.href,
  }));
  const nav = mainNav(contract.surfaces, own);
  assert.equal(nav.length, 10);
  assert.equal(nav.at(-1)?.label, "About");
  assert.equal(nav.at(-1)?.href, "/about/");
});

test("sites/genome-basin/pack/anchors.json has valid https URLs and zero em dashes", () => {
  const raw = readFileSync(join(ROOT, "sites/genome-basin/pack/anchors.json"), "utf8");
  assert.equal(raw.includes("\u2014"), false);
  const data = JSON.parse(raw) as {
    region: string;
    anchors: Array<{ id: string; name: string; url: string; fact?: { sourceUrl?: string } }>;
  };
  assert.equal(data.region, "genome-basin");
  assert.equal(data.anchors.length, 9);
  for (const a of data.anchors) {
    assert.match(a.url, /^https:\/\//);
    if (a.fact?.sourceUrl) assert.match(a.fact.sourceUrl, /^https:\/\//);
  }
});

test("sites/genome-basin/wrangler.jsonc resolves main, assets, and disables workers.dev", () => {
  const siteDir = join(ROOT, "sites/genome-basin");
  const cfg = JSON.parse(readFileSync(join(siteDir, "wrangler.jsonc"), "utf8")) as {
    name: string;
    main: string;
    workers_dev: boolean;
    vars: { CS_REGION: string; CS_SITE_DOMAIN: string };
    assets: { directory: string; binding: string };
  };
  assert.equal(cfg.name, "genome-basin-site");
  assert.equal(cfg.workers_dev, false);
  assert.equal(cfg.vars.CS_REGION, "genome-basin");
  assert.equal(cfg.vars.CS_SITE_DOMAIN, "genomebasin.co");
  assert.equal(cfg.assets.binding, "ASSETS");
  assert.equal(existsSync(resolve(siteDir, cfg.main)), true);
});

test("machine-readable routes (robots.txt, llms.txt, security.txt, anchors.json) produce valid outputs", async () => {
  const prevCwd = process.cwd();
  process.chdir(REGION_DIR);
  try {
    const robots = await import("../src/pages/robots.txt.ts");
    const llms = await import("../src/pages/llms.txt.ts");
    const security = await import("../src/pages/.well-known/security.txt.ts");
    const anchors = await import("../src/pages/data/anchors.json.ts");

    const robotsText = await (await robots.GET({} as never)).text();
    assert.match(robotsText, /Sitemap: https:\/\/genomebasin\.co\/sitemap-index\.xml/);

    const llmsText = await (await llms.GET({} as never)).text();
    assert.match(llmsText, /- \[Startups\]\(https:\/\/genomebasin\.co\/startups\/\):/);
    assert.match(llmsText, /- \[About\]\(https:\/\/genomebasin\.co\/about\/\):/);
    assert.match(llmsText, /- \[Anchors JSON\]\(https:\/\/genomebasin\.co\/data\/anchors\.json\):/);

    const secText = await (await security.GET({} as never)).text();
    assert.match(secText, /Canonical: https:\/\/genomebasin\.co\/\.well-known\/security\.txt/);

    const anchorsJson = JSON.parse(await (await anchors.GET({} as never)).text()) as { anchors: unknown[] };
    assert.equal(anchorsJson.anchors.length, 9);
  } finally {
    process.chdir(prevCwd);
  }
});
