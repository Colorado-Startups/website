#!/usr/bin/env node
// Reproducible $0 Meshopt GLB compression pipeline for website-owned
// character and quest GLBs. Never touches SHA-256 locked brand crest GLBs
// under site/public/art/brand/3d/.
//
// Usage:
//   node scripts/art/compress-glb.mjs [--dry-run] [--level low|medium|high] [file...]
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const GLTF_TRANSFORM_VERSION = "4.5.1";

const REPO = path.resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
let dryRun = false;
let level = "medium";
const targets = [];

for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === "--dry-run") {
    dryRun = true;
  } else if (arg === "--level" && args[i + 1]) {
    level = args[++i];
  } else if (arg.startsWith("-")) {
    console.error(`Unknown option: ${arg}`);
    process.exit(2);
  } else {
    targets.push(path.resolve(arg));
  }
}

if (!["low", "medium", "high"].includes(level)) {
  console.error(`Invalid --level: ${level}`);
  process.exit(2);
}

function defaultTargets() {
  const dirs = [
    path.join(REPO, "site/public/art/quests"),
    path.join(REPO, "site/public/art/characters"),
  ];
  const out = [];
  for (const dir of dirs) {
    for (const entry of readdirSync(dir).sort()) {
      if (entry.endsWith(".glb")) out.push(path.join(dir, entry));
    }
  }
  return out;
}

function readGlbJson(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length < 20 || buf.toString("ascii", 0, 4) !== "glTF") {
    throw new Error(`${filePath}: not a GLB`);
  }
  const jsonLen = buf.readUInt32LE(12);
  const jsonType = buf.readUInt32LE(16);
  if (jsonType !== 0x4e4f534a) throw new Error(`${filePath}: missing JSON chunk`);
  return JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
}

function boneSet(doc) {
  const names = new Set();
  for (const node of doc.nodes ?? []) {
    if (typeof node.name === "string" && /mixamorig:?/i.test(node.name)) {
      names.add(node.name);
    }
  }
  return names;
}

const files = targets.length > 0 ? targets : defaultTargets();
for (const f of files) {
  const norm = f.replace(/\\/g, "/");
  if (norm.includes("/art/brand/3d/")) {
    console.error(`Refusing to modify brand.lock.json-locked crest GLB: ${f}`);
    process.exit(2);
  }
}

const scratch = mkdtempSync(path.join(tmpdir(), "cs-meshopt-"));
let totalBefore = 0;
let totalAfter = 0;

try {
  for (const file of files) {
    const rel = path.relative(REPO, file);
    const beforeBytes = statSync(file).size;
    totalBefore += beforeBytes;
    const beforeBones = boneSet(readGlbJson(file));
    const outPath = path.join(scratch, path.basename(file));

    const res = spawnSync(
      "npx",
      ["--yes", `@gltf-transform/cli@${GLTF_TRANSFORM_VERSION}`, "meshopt", file, outPath, "--level", level],
      { stdio: "inherit" },
    );
    if (res.status !== 0) {
      throw new Error(`gltf-transform meshopt failed for ${rel} (exit ${res.status})`);
    }

    const afterBones = boneSet(readGlbJson(outPath));
    for (const b of beforeBones) {
      if (!afterBones.has(b)) {
        throw new Error(`${rel}: bone ${b} missing after Meshopt compression`);
      }
    }

    const check = spawnSync("python3", [path.join(REPO, "04_tools/check_glb.py"), outPath], {
      encoding: "utf8",
    });
    if (check.status !== 0) {
      throw new Error(`${rel}: check_glb failed:\n${check.stdout}\n${check.stderr}`);
    }

    const afterBytes = statSync(outPath).size;
    const pct = (((afterBytes - beforeBytes) / beforeBytes) * 100).toFixed(1);
    if (afterBytes >= beforeBytes) {
      console.log(`${rel}: ${beforeBytes.toLocaleString()} -> ${afterBytes.toLocaleString()} B (${pct}%, keeping original)`);
      totalAfter += beforeBytes;
      continue;
    }

    totalAfter += afterBytes;
    console.log(`${rel}: ${beforeBytes.toLocaleString()} -> ${afterBytes.toLocaleString()} B (${pct}%)`);
    if (!dryRun) {
      copyFileSync(outPath, file);
    }
  }
  const totalPct = (((totalAfter - totalBefore) / totalBefore) * 100).toFixed(1);
  console.log(`TOTAL: ${totalBefore.toLocaleString()} -> ${totalAfter.toLocaleString()} B (${totalPct}%)${dryRun ? " [dry-run]" : ""}`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
