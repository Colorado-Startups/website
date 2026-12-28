// Pulls the brand's released art into the site, pinned by brand.lock.json.
// Colorado-Startups/brand is the one home for the brand (brand decisions 6 and
// 10); the site never hand-copies an image. Each file is checked against the
// sha256 in the lock, which comes from the brand release's own table.
//
//   node scripts/brand/pull.mjs              download, verify, write originals and webp sizes
//   node scripts/brand/pull.mjs --check      offline: originals match the lock, every size exists
//   node scripts/brand/pull.mjs --self-test  known-bad and known-clean samples
//
// Writes site/public/art/brand/<name>.<ext> (the original), <name>-<w>.webp for
// each width widthsFor() gives, and sizes.json, which records each picture's
// size and widths for art-assets.ts brandArt(). The webp sizes keep the
// image's metadata (sharp keepMetadata): its AI-made label and photo credit
// live there (brand decision 46, Bria's terms), and Astro's image pipeline
// would strip them, so these files are served as-is.
// The brand guide's data (dist/brand.json) goes to data/brand/ instead: the
// build reads it, and the site never serves it. The guide is its public copy,
// and its style list quotes words the built lint refuses on a page ("the
// Silicon Valley of"), so a served copy would fail lint:built (step A6a).
// Exit codes (04_tools/README.md): 0 clean, 1 a mismatch or missing file,
// 2 usage error, 3 could not check.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const OUT = "site/public/art/brand";
export const DATA_OUT = "data/brand";
export const RIVE_OUT = "site/public/art/brand/rive";
export const RIVE_DATA_OUT = "data/brand/rive";
export const CLIPS_DATA_OUT = "data/brand/clips";
export const THREED_OUT = "site/public/art/brand/3d";
export const FAVICONS_OUT = "site/public/art/brand/favicons";
export const ASCENT_OUT = "site/public/art/brand/ascent";
export const WIDTHS = [720, 1440];
export const SIZES = "sizes.json";
// Locked files the build reads but the site never serves.
const DATA_ONLY = new Set(["dist/brand.json"]);
/** The folder a locked file is written to, keeping rive and clip basenames separate. */
export function outDir(path) {
  if (DATA_ONLY.has(path)) return DATA_OUT;
  if (path.startsWith("dist/rive/")) return path.endsWith(".json") ? RIVE_DATA_OUT : RIVE_OUT;
  if (path.startsWith("dist/clips/") && path.endsWith(".json")) return CLIPS_DATA_OUT;
  if (path.startsWith("dist/3d/")) return THREED_OUT;
  if (path.startsWith("dist/favicons/")) {
    const parts = path.slice("dist/favicons/".length).split("/");
    if (parts.length !== 2 || !/^[a-z0-9-]+$/.test(parts[0]) || !parts[1] || parts[1] === "." || parts[1] === "..") {
      throw new Error(`invalid favicon path: ${path}`);
    }
    return join(FAVICONS_OUT, parts[0]);
  }
  if (path.startsWith("dist/crests/ascent/")) return ASCENT_OUT;
  return OUT;
}

export const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
export const stem = (path) => basename(path).replace(/\.[a-z]+$/i, "");
export const sizeName = (path, w) => `${stem(path)}-${w}.webp`;
export const LOGO_WIDTHS = [48, 96, 144];
export const CREST_WIDTHS = [72, 144, 512];
export const SCENE_WIDTHS = [800, 1200];
export const KARMA_TIER_WIDTHS = [128, 256, 512];

// The webp widths a pulled file gets, or null to copy it as it is. Place and
// website pictures get widthsFor(); the header crest gets 1x to 3x of its 48 px
// slot; regional crests add 72w and 144w ahead of 512w so small slots skip 512w
// while keeping src pointing at -512.webp. Favicons, app icons, the large emblem
// and tokens.json keep their own format for the platforms and tools that read them.
export function sizesFor(path, width) {
  if (
    path.startsWith("dist/rive/") ||
    path.startsWith("dist/clips/") ||
    path.startsWith("dist/3d/") ||
    path.startsWith("dist/favicons/") ||
    path.startsWith("dist/crests/ascent/")
  ) {
    return null;
  }
  if (!/\.(png|jpe?g|webp)$/i.test(path)) return null;
  if (path.startsWith("dist/logo/")) return path.endsWith("/emblem-512.png") ? LOGO_WIDTHS : null;
  if (path.startsWith("dist/crests/")) return path.endsWith("-512.png") ? CREST_WIDTHS : null;
  if (path.startsWith("dist/scenes/")) return SCENE_WIDTHS;
  if (path.startsWith("dist/karma-tiers/")) return KARMA_TIER_WIDTHS;
  return widthsFor(width);
}
const asIs = (path) => sizesFor(path, Infinity) === null;

// The webp widths for an original `width` px wide: each of WIDTHS it can fill,
// plus its own width when it falls short of the widest, so a 960 px keeper gets
// 720 and 960 and a 320 px crop gets 320. Never an upscale.
export function widthsFor(width) {
  const fit = WIDTHS.filter((w) => w <= width);
  if (width < WIDTHS.at(-1) && !fit.includes(width)) fit.push(width);
  return fit;
}

export function readLock(root = ROOT) {
  const lock = JSON.parse(readFileSync(join(root, "brand.lock.json"), "utf8"));
  if (!/^[\w.-]+\/[\w.-]+$/.test(lock.repo ?? "") || !lock.tag || typeof lock.files !== "object") {
    throw new Error("brand.lock.json needs repo (owner/name), tag and files");
  }
  return lock;
}

// Problems with the files on disk, one line each; [] when clean.
export function checkFiles(lock, root = ROOT) {
  const problems = [];
  const sizesFile = join(root, OUT, SIZES);
  const sizes = existsSync(sizesFile) ? JSON.parse(readFileSync(sizesFile, "utf8")) : {};
  for (const [path, want] of Object.entries(lock.files)) {
    const file = join(root, outDir(path), basename(path));
    if (!existsSync(file)) { problems.push(`${basename(path)}: missing; run npm run brand:pull`); continue; }
    const got = sha256(readFileSync(file));
    if (got !== want) problems.push(`${basename(path)}: sha256 ${got.slice(0, 12)} is not the lock's ${want.slice(0, 12)}`);
    if (asIs(path)) continue;
    const entry = sizes[stem(path)];
    if (!entry || entry.file !== basename(path)) { problems.push(`${SIZES}: no entry for ${basename(path)}; run npm run brand:pull`); continue; }
    if (entry.v !== want.slice(0, 8)) { problems.push(`${SIZES}: ${basename(path)} hash ${entry.v ?? "missing"} is not ${want.slice(0, 8)}; run npm run brand:pull`); continue; }
    for (const w of entry.widths) {
      if (!existsSync(join(root, OUT, sizeName(path, w)))) problems.push(`${sizeName(path, w)}: missing; run npm run brand:pull`);
    }
  }
  return problems;
}

async function pull(lock) {
  const { default: sharp } = await import("sharp");
  mkdirSync(join(ROOT, OUT), { recursive: true });
  mkdirSync(join(ROOT, DATA_OUT), { recursive: true });
  const sizes = {};
  for (const [path, want] of Object.entries(lock.files)) {
    const url = `https://raw.githubusercontent.com/${lock.repo}/${lock.tag}/${path}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const got = sha256(buf);
    if (got !== want) {
      console.error(`brand: ${path}: sha256 ${got} is not the lock's ${want}`);
      process.exit(1);
    }
    const targetDir = join(ROOT, outDir(path));
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(join(targetDir, basename(path)), buf);
    if (asIs(path)) { console.log(`brand: ${basename(path)} ok (${lock.tag})`); continue; }
    const { width, height } = await sharp(buf).metadata();
    const widths = sizesFor(path, width);
    for (const w of widths) {
      await sharp(buf).resize({ width: w }).keepMetadata().webp({ quality: 80 }).toFile(join(ROOT, OUT, sizeName(path, w)));
    }
    sizes[stem(path)] = { file: basename(path), width, height, widths, v: got.slice(0, 8) };
    console.log(`brand: ${basename(path)} ok (${lock.tag})`);
  }
  writeFileSync(join(ROOT, OUT, SIZES), `${JSON.stringify(sizes, null, 2)}\n`);
}

function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), "brand-pull-"));
  try {
    mkdirSync(join(dir, OUT), { recursive: true });
    const clean = Buffer.from("clean");
    writeFileSync(join(dir, OUT, "a.jpg"), clean);
    for (const w of widthsFor(960)) writeFileSync(join(dir, OUT, sizeName("a.jpg", w)), "x");
    writeFileSync(join(dir, OUT, SIZES), JSON.stringify({ a: { file: "a.jpg", width: 960, height: 1200, widths: widthsFor(960), v: sha256(clean).slice(0, 8) } }));
    writeFileSync(join(dir, OUT, "t.json"), "{}");
    const lock = { repo: "o/r", tag: "t", files: { "dist/a.jpg": sha256(clean), "dist/t.json": sha256(Buffer.from("{}")) } };
    const ok = checkFiles(lock, dir).length === 0;
    const widthsOk =
      JSON.stringify([widthsFor(1440), widthsFor(960), widthsFor(320)]) === "[[720,1440],[720,960],[320]]" &&
      sizesFor("dist/logo/emblem-512.png", 512) === LOGO_WIDTHS &&
      sizesFor("dist/crests/photon-mountain-512.png", 512) === CREST_WIDTHS &&
      sizesFor("dist/scenes/scene-incubator-standup.jpg", 1200) === SCENE_WIDTHS &&
      sizesFor("dist/karma-tiers/karma-tier-titan.jpg", 512) === KARMA_TIER_WIDTHS &&
      sizesFor("dist/favicons/photon-mountain/favicon.ico", 48) === null &&
      sizesFor("dist/logo/favicon.ico", 48) === null &&
      sizesFor("dist/logo/icon-192.png", 192) === null;
    // Guide data is checked in data/brand/, never in the served folder.
    const guide = Buffer.from('{"characters":[]}');
    const guideLock = { ...lock, files: { ...lock.files, "dist/brand.json": sha256(guide) } };
    writeFileSync(join(dir, OUT, "brand.json"), guide);
    const servedOnly = checkFiles(guideLock, dir).some((p) => p.startsWith("brand.json: missing"));
    mkdirSync(join(dir, DATA_OUT), { recursive: true });
    writeFileSync(join(dir, DATA_OUT, "brand.json"), guide);
    const routed = outDir("dist/brand.json") === DATA_OUT && outDir("dist/tokens.json") === OUT && checkFiles(guideLock, dir).length === 0;
    // Rive scenes and clips share basenames (posters and sidecar JSON); verify separate routing and as-is handling.
    const riveBin = Buffer.from("riv");
    const rivePoster = Buffer.from("rive-poster");
    const riveJson = Buffer.from('{"scene":"crest-master"}');
    const clipWebm = Buffer.from("webm");
    const clipPoster = Buffer.from("clip-poster");
    const clipJson = Buffer.from('{"clip":"crest-master"}');
    const crestGlb = Buffer.from("glb");
    const crestPoster = Buffer.from("crest-poster");
    const photonFavicon = Buffer.from("ico-photon");
    const spaceFavicon = Buffer.from("ico-space");
    const ascentSvg = Buffer.from("<svg/>");
    const mediaLock = {
      ...guideLock,
      files: {
        ...guideLock.files,
        "dist/rive/crest-master.riv": sha256(riveBin),
        "dist/rive/crest-master-poster.jpg": sha256(rivePoster),
        "dist/rive/crest-master.json": sha256(riveJson),
        "dist/clips/crest-master.webm": sha256(clipWebm),
        "dist/clips/crest-master-poster.jpg": sha256(clipPoster),
        "dist/clips/crest-master.json": sha256(clipJson),
        "dist/3d/colorado-startups.glb": sha256(crestGlb),
        "dist/3d/colorado-startups-poster.jpg": sha256(crestPoster),
        "dist/favicons/photon-mountain/favicon.ico": sha256(photonFavicon),
        "dist/favicons/fluxon-ridge/favicon.ico": sha256(spaceFavicon),
        "dist/crests/ascent/l0-trailhead.svg": sha256(ascentSvg),
      },
    };
    const photonFavDir = join(FAVICONS_OUT, "photon-mountain");
    const spaceFavDir = join(FAVICONS_OUT, "fluxon-ridge");
    for (const d of [RIVE_OUT, RIVE_DATA_OUT, CLIPS_DATA_OUT, THREED_OUT, photonFavDir, spaceFavDir, ASCENT_OUT]) mkdirSync(join(dir, d), { recursive: true });
    writeFileSync(join(dir, RIVE_OUT, "crest-master.riv"), riveBin);
    writeFileSync(join(dir, RIVE_OUT, "crest-master-poster.jpg"), rivePoster);
    writeFileSync(join(dir, RIVE_DATA_OUT, "crest-master.json"), riveJson);
    writeFileSync(join(dir, OUT, "crest-master.webm"), clipWebm);
    writeFileSync(join(dir, OUT, "crest-master-poster.jpg"), clipPoster);
    writeFileSync(join(dir, CLIPS_DATA_OUT, "crest-master.json"), clipJson);
    writeFileSync(join(dir, THREED_OUT, "colorado-startups.glb"), crestGlb);
    writeFileSync(join(dir, THREED_OUT, "colorado-startups-poster.jpg"), crestPoster);
    writeFileSync(join(dir, photonFavDir, "favicon.ico"), photonFavicon);
    writeFileSync(join(dir, spaceFavDir, "favicon.ico"), spaceFavicon);
    writeFileSync(join(dir, ASCENT_OUT, "l0-trailhead.svg"), ascentSvg);
    const targets = Object.keys(mediaLock.files).map((p) => join(outDir(p), basename(p)));
    const badFaviconRejected = ["dist/favicons/../evil/favicon.ico", "dist/favicons/a/b/favicon.ico", "dist/favicons/favicon.ico"].every((badPath) => {
      try {
        outDir(badPath);
        return false;
      } catch {
        return true;
      }
    });
    const mediaRouted =
      outDir("dist/rive/crest-master.riv") === RIVE_OUT &&
      outDir("dist/rive/crest-master-poster.jpg") === RIVE_OUT &&
      outDir("dist/rive/crest-master.json") === RIVE_DATA_OUT &&
      outDir("dist/clips/crest-master.webm") === OUT &&
      outDir("dist/clips/crest-master-poster.jpg") === OUT &&
      outDir("dist/clips/crest-master.json") === CLIPS_DATA_OUT &&
      outDir("dist/3d/colorado-startups.glb") === THREED_OUT &&
      outDir("dist/3d/colorado-startups-poster.jpg") === THREED_OUT &&
      outDir("dist/favicons/photon-mountain/favicon.ico") === photonFavDir &&
      outDir("dist/favicons/fluxon-ridge/favicon.ico") === spaceFavDir &&
      outDir("dist/crests/ascent/l0-trailhead.svg") === ASCENT_OUT &&
      badFaviconRejected &&
      sizesFor("dist/rive/crest-master.riv", 600) === null &&
      sizesFor("dist/rive/crest-master-poster.jpg", 600) === null &&
      sizesFor("dist/rive/crest-master.json", 600) === null &&
      sizesFor("dist/clips/crest-master.webm", 600) === null &&
      sizesFor("dist/clips/crest-master-poster.jpg", 600) === null &&
      sizesFor("dist/clips/crest-master.json", 600) === null &&
      sizesFor("dist/3d/colorado-startups.glb", 600) === null &&
      sizesFor("dist/3d/colorado-startups-poster.jpg", 600) === null &&
      sizesFor("dist/favicons/photon-mountain/favicon.ico", 48) === null &&
      sizesFor("dist/favicons/fluxon-ridge/favicon.ico", 48) === null &&
      sizesFor("dist/crests/ascent/l0-trailhead.svg", 256) === null &&
      new Set(targets).size === targets.length &&
      checkFiles(mediaLock, dir).length === 0;
    rmSync(join(dir, OUT, sizeName("a.jpg", 960)));
    const missing = checkFiles(lock, dir).some((p) => p.includes("a-960.webp"));
    writeFileSync(join(dir, OUT, "a.jpg"), "tampered");
    const bad = checkFiles(lock, dir).some((p) => p.includes("sha256"));
    // Wrong or missing v in sizes.json must fail checkFiles().
    writeFileSync(join(dir, OUT, "a.jpg"), clean);
    writeFileSync(join(dir, OUT, sizeName("a.jpg", 960)), "x");
    writeFileSync(join(dir, OUT, SIZES), JSON.stringify({ a: { file: "a.jpg", width: 960, height: 1200, widths: widthsFor(960), v: "00000000" } }));
    const badV = checkFiles(lock, dir).some((p) => p.includes("hash 00000000"));
    writeFileSync(join(dir, OUT, SIZES), JSON.stringify({ a: { file: "a.jpg", width: 960, height: 1200, widths: widthsFor(960) } }));
    const missingV = checkFiles(lock, dir).some((p) => p.includes("hash missing"));
    if (!ok || !bad || !missing || !widthsOk || !servedOnly || !routed || !mediaRouted || !badV || !missingV) {
      console.error(
        `brand self-test: FAIL (clean ${ok}, bad caught ${bad}, missing size caught ${missing}, widths ${widthsOk}, ` +
          `served-only guide caught ${servedOnly}, guide routed to ${DATA_OUT} ${routed}, media routed ${mediaRouted}, ` +
          `bad v caught ${badV}, missing v caught ${missingV})`,
      );
      return 1;
    }
    console.log("brand self-test: PASS");
    return 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arg = process.argv[2];
  if (arg && !["--check", "--self-test"].includes(arg)) { console.error("usage: node scripts/brand/pull.mjs [--check | --self-test]"); process.exit(2); }
  if (arg === "--self-test") process.exit(selfTest());
  let lock;
  try { lock = readLock(); } catch (e) { console.error(`brand: ${e.message}`); process.exit(3); }
  if (arg === "--check") {
    const problems = checkFiles(lock);
    for (const p of problems) console.error(`brand: ${p}`);
    if (!problems.length) console.log(`brand: ${Object.keys(lock.files).length} files match ${lock.tag}`);
    process.exit(problems.length ? 1 : 0);
  }
  pull(lock).catch((e) => { console.error(`brand: ${e.message}`); process.exit(3); });
}
