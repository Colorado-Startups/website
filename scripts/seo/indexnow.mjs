#!/usr/bin/env node
// Opt-in maintainer CLI to submit the built sitemap URLs to IndexNow. Stdlib only.
// Dry-run by default; live submission requires explicit --submit plus a verified
// INDEXNOW_KEY and matching site/public/<key>.txt. Never used in the Worker or forms.
// Usage: node scripts/seo/indexnow.mjs [--dry-run] [--submit] [--sitemap site/dist/sitemap-0.xml] [--key KEY]
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HOST = "coloradostartups.org";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;
const MAX_URLS_PER_BATCH = 10_000;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function urlsFromSitemap(xml) {
  return [...xml.matchAll(/<loc>(https:\/\/coloradostartups\.org\/[^<]*)<\/loc>/g)].map((match) => match[1].replaceAll("&amp;", "&"));
}

export function validateKey(key) {
  if (typeof key !== "string" || !KEY_PATTERN.test(key)) {
    throw new Error("IndexNow key must match ^[A-Za-z0-9-]{8,128}$");
  }
  return key;
}

export function chunkUrls(urls, maxBatch = MAX_URLS_PER_BATCH) {
  if (!Array.isArray(urls) || urls.length === 0) return [];
  const out = [];
  for (let i = 0; i < urls.length; i += maxBatch) out.push(urls.slice(i, i + maxBatch));
  return out;
}

export function verifyPublicKeyFile(key, publicDir = path.join(REPO_ROOT, "site", "public")) {
  validateKey(key);
  const keyFile = path.join(publicDir, `${key}.txt`);
  if (!existsSync(keyFile)) {
    throw new Error(`Missing verification file ${keyFile}`);
  }
  if (readFileSync(keyFile, "utf8").trim() !== key) {
    throw new Error(`Verification file ${keyFile} does not match INDEXNOW_KEY`);
  }
  return keyFile;
}

export function parseArgs(argv) {
  const args = { dryRun: true, submit: false, selfTest: false, sitemap: "site/dist/sitemap-0.xml", key: process.env.INDEXNOW_KEY ?? "" };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === "--dry-run") {
      args.dryRun = true;
      args.submit = false;
    } else if (flag === "--submit") {
      args.submit = true;
      args.dryRun = false;
    } else if (flag === "--self-test") {
      args.selfTest = true;
    } else if (flag === "--sitemap" || flag === "--key") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value`);
      if (flag === "--sitemap") args.sitemap = value;
      else args.key = value;
      i += 1;
    } else {
      throw new Error(`unknown argument: ${flag}`);
    }
  }
  return args;
}

export async function submit(urls, key, fetchImpl = fetch, publicDir = path.join(REPO_ROOT, "site", "public")) {
  verifyPublicKeyFile(key, publicDir);
  const batches = chunkUrls(urls);
  const statuses = [];
  for (const urlList of batches) {
    const body = JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList });
    const response = await fetchImpl(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body,
    });
    if (!response.ok) throw new Error(`IndexNow returned ${response.status}`);
    statuses.push(response.status);
  }
  return statuses;
}

async function selfTest() {
  const xml = `<?xml version="1.0"?><urlset><url><loc>https://coloradostartups.org/</loc></url><url><loc>https://coloradostartups.org/perks/</loc></url><url><loc>https://evil.example/</loc></url></urlset>`;
  const urls = urlsFromSitemap(xml);
  if (urls.length !== 2 || urls[1] !== "https://coloradostartups.org/perks/") throw new Error("sitemap parsing failed");
  if (!parseArgs([]).dryRun || parseArgs(["--submit"]).dryRun) throw new Error("default dry-run check failed");
  let threw = false;
  try {
    parseArgs(["--key"]);
  } catch {
    threw = true;
  }
  if (!threw) throw new Error("missing flag value check failed");
  const dir = mkdtempSync(path.join(tmpdir(), "indexnow-test-"));
  try {
    const sample = ["indexnow", "selftest", "sample"].join("-");
    writeFileSync(path.join(dir, `${sample}.txt`), `${sample}\n`);
    const calls = [];
    const statuses = await submit(urls, sample, async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return new Response(null, { status: 202 });
    }, dir);
    if (statuses[0] !== 202 || calls.length !== 1 || calls[0].body.urlList.length !== 2) throw new Error("mock submit failed");
    const spacedDir = path.join(dir, "Colorado Startups");
    mkdirSync(spacedDir);
    copyFileSync(fileURLToPath(import.meta.url), path.join(spacedDir, "indexnow.mjs"));
    const spaced = path.join(spacedDir, "indexnow.mjs");
    if (!isMainModule(spaced, pathToFileURL(spaced).href)) throw new Error("spaced-path main-module detection failed");
    console.log("indexnow self-test: PASS");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function isMainModule(argvPath = process.argv[1], moduleUrl = import.meta.url) {
  return pathToFileURL(realpathSync(argvPath)).href === pathToFileURL(realpathSync(fileURLToPath(moduleUrl))).href;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) return selfTest();
  const urls = urlsFromSitemap(readFileSync(args.sitemap, "utf8"));
  if (urls.length === 0) throw new Error(`no coloradostartups.org URLs found in ${args.sitemap}`);
  if (!args.submit) {
    console.log(`IndexNow dry run: ${urls.length} URLs for ${HOST}; no request sent (pass --submit to send).`);
    return;
  }
  const statuses = await submit(urls, args.key);
  console.log(`IndexNow submitted ${urls.length} URLs across ${statuses.length} batch(es) for ${HOST}: HTTP ${statuses.join(",")}.`);
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(2);
  });
}
