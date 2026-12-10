#!/usr/bin/env node
// Submit the built sitemap URLs to IndexNow. Stdlib only.
// Usage: node scripts/seo/indexnow.mjs --dry-run [--sitemap site/dist/sitemap-0.xml] [--key KEY]
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HOST = "coloradostartups.org";
const ENDPOINT = "https://api.indexnow.org/indexnow";

export function urlsFromSitemap(xml) {
  return [...xml.matchAll(/<loc>(https:\/\/coloradostartups\.org\/[^<]*)<\/loc>/g)].map((match) => match[1].replaceAll("&amp;", "&"));
}

function parseArgs(argv) {
  const args = { dryRun: false, selfTest: false, sitemap: "site/dist/sitemap-0.xml", key: process.env.INDEXNOW_KEY ?? "" };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--dry-run") args.dryRun = true;
    else if (argv[i] === "--self-test") args.selfTest = true;
    else if (argv[i] === "--sitemap") args.sitemap = argv[++i];
    else if (argv[i] === "--key") args.key = argv[++i];
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  return args;
}

async function submit(urls, key, fetchImpl = fetch) {
  const body = JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList: urls });
  const response = await fetchImpl(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body });
  if (!response.ok) throw new Error(`IndexNow returned ${response.status}`);
  return response.status;
}

function selfTest() {
  const xml = `<?xml version="1.0"?><urlset><url><loc>https://coloradostartups.org/</loc></url><url><loc>https://coloradostartups.org/perks/</loc></url><url><loc>https://evil.example/</loc></url></urlset>`;
  const urls = urlsFromSitemap(xml);
  if (urls.length !== 2 || urls[1] !== "https://coloradostartups.org/perks/") throw new Error("sitemap parsing failed");
  const dir = mkdtempSync(path.join(tmpdir(), "indexnow-test-"));
  const file = path.join(dir, "sitemap.xml");
  writeFileSync(file, xml);
  if (urlsFromSitemap(readFileSync(file, "utf8")).length !== 2) throw new Error("file round trip failed");
  const spacedDir = path.join(dir, "Colorado Startups");
  mkdirSync(spacedDir);
  copyFileSync(fileURLToPath(import.meta.url), path.join(spacedDir, "indexnow.mjs"));
  const spaced = path.join(spacedDir, "indexnow.mjs");
  if (!isMainModule(spaced, pathToFileURL(spaced).href)) throw new Error("spaced-path main-module detection failed");
  console.log("indexnow self-test: PASS");
}

export function isMainModule(argvPath = process.argv[1], moduleUrl = import.meta.url) {
  return pathToFileURL(realpathSync(argvPath)).href === pathToFileURL(realpathSync(fileURLToPath(moduleUrl))).href;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) return selfTest();
  const urls = urlsFromSitemap(readFileSync(args.sitemap, "utf8"));
  if (urls.length === 0) throw new Error(`no coloradostartups.org URLs found in ${args.sitemap}`);
  if (args.dryRun) {
    console.log(`IndexNow dry run: ${urls.length} URLs for ${HOST}; no request sent.`);
    return;
  }
  if (!args.key) throw new Error("INDEXNOW_KEY or --key is required without --dry-run");
  const status = await submit(urls, args.key);
  console.log(`IndexNow submitted ${urls.length} URLs for ${HOST}: HTTP ${status}.`);
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  });
}
