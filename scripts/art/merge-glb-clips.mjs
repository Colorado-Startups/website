#!/usr/bin/env node
// Reproducible glTF 2.0 animation clip splicer for Hero Agent GLBs.
// Clones animation channels from donor GLBs onto a single base rigged GLB by
// matching Mixamo bone names, renames clips with deterministic movement
// prefixes (Greeting_, Dance_, Battle_), resizes textures to 1024x1024 WebP
// (q80) for an uncompressed CSP-safe desktop GLB, and optionally emits a
// Meshopt-compressed website GLB via scripts/art/compress-glb.mjs.
//
// Usage:
//   node scripts/art/merge-glb-clips.mjs \
//     --base <base.glb> \
//     --clip Greeting[:Label]=<greeting.glb> \
//     --clip Dance=<dance.glb> \
//     --clip Battle[:Label]=<battle.glb> \
//     --out-desktop <desktop.glb> \
//     [--out-web <web.glb>] [--quality 80] [--size 1024]
//   node scripts/art/merge-glb-clips.mjs --self-test
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const GLTF_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const GLTF_TRANSFORM_VERSION = "4.5.1";
const REPO = path.resolve(import.meta.dirname, "../..");

const COMP_COUNT = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function pad4(buf, byteVal = 0) {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, byteVal)]);
}

function splitGlb(blob, label = "GLB") {
  if (blob.length < 20 || blob.readUInt32LE(0) !== GLTF_MAGIC) {
    throw new Error(`${label}: not a glTF 2.0 binary`);
  }
  const version = blob.readUInt32LE(4);
  if (version !== 2) throw new Error(`${label}: unsupported glTF version ${version}`);
  const totalLen = blob.readUInt32LE(8);
  if (totalLen !== blob.length) {
    throw new Error(`${label}: header length ${totalLen} != file length ${blob.length}`);
  }
  let offset = 12;
  let doc = null;
  let bin = Buffer.alloc(0);
  while (offset < totalLen) {
    if (offset + 8 > totalLen) throw new Error(`${label}: truncated chunk header`);
    const clen = blob.readUInt32LE(offset);
    const ctype = blob.readUInt32LE(offset + 4);
    if (clen % 4 !== 0) throw new Error(`${label}: chunk length ${clen} is not 4-byte aligned`);
    const body = blob.subarray(offset + 8, offset + 8 + clen);
    if (body.length !== clen) throw new Error(`${label}: truncated chunk body`);
    if (ctype === JSON_CHUNK) {
      doc = JSON.parse(body.toString("utf8"));
    } else if (ctype === BIN_CHUNK) {
      bin = Buffer.from(body);
    }
    offset += 8 + clen;
  }
  if (!doc) throw new Error(`${label}: missing JSON chunk`);
  if (String(doc.asset?.version) !== "2.0") {
    throw new Error(`${label}: asset.version is not 2.0`);
  }
  return { doc, bin };
}

function buildGlb(doc, bin) {
  const jsonBuf = pad4(Buffer.from(JSON.stringify(doc), "utf8"), 0x20);
  const binBuf = pad4(bin, 0x00);
  const total = 12 + 8 + jsonBuf.length + (binBuf.length > 0 ? 8 + binBuf.length : 0);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLTF_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(total, 8);
  const jHead = Buffer.alloc(8);
  jHead.writeUInt32LE(jsonBuf.length, 0);
  jHead.writeUInt32LE(JSON_CHUNK, 4);
  if (binBuf.length === 0) {
    return Buffer.concat([header, jHead, jsonBuf]);
  }
  const bHead = Buffer.alloc(8);
  bHead.writeUInt32LE(binBuf.length, 0);
  bHead.writeUInt32LE(BIN_CHUNK, 4);
  return Buffer.concat([header, jHead, jsonBuf, bHead, binBuf]);
}

function normalizeBoneName(name) {
  if (typeof name !== "string") return "";
  return name.trim().toLowerCase().replace(/^mixamorig:?/, "");
}

function sanitizeClipSuffix(rawName, fallback) {
  const cleaned = String(rawName || "")
    .trim()
    .replace(/^(?:greeting|dance|battle)[_-]+/i, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || fallback).slice(0, 96);
}

function readPackedAccessorBytes(doc, bin, accIdx, label) {
  const acc = doc.accessors?.[accIdx];
  if (!acc) throw new Error(`${label}: missing accessor ${accIdx}`);
  if (acc.sparse) throw new Error(`${label}: accessor ${accIdx} uses unsupported sparse storage`);
  if (acc.bufferView === undefined) throw new Error(`${label}: accessor ${accIdx} has no bufferView`);
  const bv = doc.bufferViews?.[acc.bufferView];
  if (!bv) throw new Error(`${label}: missing bufferView ${acc.bufferView}`);
  if ((bv.buffer ?? 0) !== 0) {
    throw new Error(`${label}: accessor ${accIdx} uses non-zero buffer ${bv.buffer} (decode Meshopt/external buffers first)`);
  }
  if (bv.extensions?.EXT_meshopt_compression) {
    throw new Error(`${label}: bufferView ${acc.bufferView} is Meshopt-compressed; use uncompressed donor GLB`);
  }
  const compCount = COMP_COUNT[acc.type];
  const compSize = COMP_BYTES[acc.componentType];
  if (!compCount || !compSize) {
    throw new Error(`${label}: unsupported accessor format ${acc.type}/${acc.componentType}`);
  }
  const elemSize = compCount * compSize;
  const bvOff = bv.byteOffset ?? 0;
  const accOff = acc.byteOffset ?? 0;
  if (!Number.isInteger(bvOff) || bvOff < 0) throw new Error(`${label}: invalid bufferView byteOffset ${bvOff}`);
  if (!Number.isInteger(accOff) || accOff < 0) throw new Error(`${label}: invalid accessor byteOffset ${accOff}`);
  if (!Number.isInteger(acc.count) || acc.count <= 0) throw new Error(`${label}: accessor ${accIdx} count must be a positive integer`);
  let stride = elemSize;
  if (bv.byteStride !== undefined) {
    if (!Number.isInteger(bv.byteStride) || bv.byteStride < elemSize) {
      throw new Error(`${label}: invalid bufferView byteStride ${bv.byteStride} for element size ${elemSize}`);
    }
    stride = bv.byteStride;
  }
  const span = (acc.count - 1) * stride + elemSize;
  if (bv.byteLength !== undefined) {
    if (!Number.isInteger(bv.byteLength) || bv.byteLength < 0 || accOff + span > bv.byteLength) {
      throw new Error(`${label}: accessor ${accIdx} exceeds bufferView byteLength`);
    }
  }
  const out = Buffer.alloc(acc.count * elemSize);
  if (stride === elemSize) {
    const start = bvOff + accOff;
    const end = start + out.length;
    if (end > bin.length) throw new Error(`${label}: accessor ${accIdx} out of BIN bounds`);
    bin.copy(out, 0, start, end);
  } else {
    for (let i = 0; i < acc.count; i += 1) {
      const srcStart = bvOff + accOff + i * stride;
      const srcEnd = srcStart + elemSize;
      if (srcEnd > bin.length) throw new Error(`${label}: strided accessor ${accIdx} out of BIN bounds`);
      bin.copy(out, i * elemSize, srcStart, srcEnd);
    }
  }
  return { acc, bytes: out };
}

function spliceClipsIntoBase(baseBlob, clipSpecs) {
  const { doc: baseDoc, bin: baseBin } = splitGlb(baseBlob, "base");
  const allBaseExts = [...(baseDoc.extensionsUsed ?? []), ...(baseDoc.extensionsRequired ?? [])];
  if ((baseDoc.buffers?.length ?? 0) > 1 || baseDoc.buffers?.[0]?.uri || allBaseExts.includes("EXT_meshopt_compression")) {
    throw new Error("base GLB must be uncompressed single-buffer glTF 2.0");
  }

  const exactNodeMap = new Map();
  const normNodeMap = new Map();
  for (let i = 0; i < (baseDoc.nodes?.length ?? 0); i += 1) {
    const name = baseDoc.nodes[i]?.name;
    if (!name) continue;
    if (!exactNodeMap.has(name)) exactNodeMap.set(name, i);
    const norm = normalizeBoneName(name);
    if (norm && !normNodeMap.has(norm)) normNodeMap.set(norm, i);
  }

  const binParts = [pad4(baseBin, 0x00)];
  let binOffset = binParts[0].length;
  baseDoc.bufferViews = Array.isArray(baseDoc.bufferViews) ? [...baseDoc.bufferViews] : [];
  baseDoc.accessors = Array.isArray(baseDoc.accessors) ? [...baseDoc.accessors] : [];
  baseDoc.animations = [];

  const appendAccessor = (donorDoc, donorBin, accIdx, label) => {
    const { acc, bytes } = readPackedAccessorBytes(donorDoc, donorBin, accIdx, label);
    const padded = pad4(bytes, 0x00);
    const bvIdx = baseDoc.bufferViews.length;
    baseDoc.bufferViews.push({
      buffer: 0,
      byteOffset: binOffset,
      byteLength: bytes.length,
    });
    binParts.push(padded);
    binOffset += padded.length;

    const newAcc = {
      bufferView: bvIdx,
      componentType: acc.componentType,
      count: acc.count,
      type: acc.type,
    };
    if (acc.normalized) newAcc.normalized = true;
    if (Array.isArray(acc.min)) newAcc.min = [...acc.min];
    if (Array.isArray(acc.max)) newAcc.max = [...acc.max];
    const newAccIdx = baseDoc.accessors.length;
    baseDoc.accessors.push(newAcc);
    return newAccIdx;
  };

  const usedNames = new Set();
  for (const spec of clipSpecs) {
    const { prefix, clipLabel, blob, label } = spec;
    const { doc: donorDoc, bin: donorBin } = splitGlb(blob, label);
    const donorAnims = donorDoc.animations ?? [];
    if (donorAnims.length === 0) {
      throw new Error(`${label}: donor GLB contains 0 animations`);
    }

    for (let ai = 0; ai < donorAnims.length; ai += 1) {
      const anim = donorAnims[ai];
      const remappedChannels = [];
      const samplerMap = new Map();
      const newSamplers = [];

      for (const ch of anim.channels ?? []) {
        const donorNodeIdx = ch.target?.node;
        const donorNodeName = donorDoc.nodes?.[donorNodeIdx]?.name;
        if (!donorNodeName) continue;
        const baseNodeIdx =
          exactNodeMap.get(donorNodeName) ??
          normNodeMap.get(normalizeBoneName(donorNodeName));
        if (baseNodeIdx === undefined) continue;

        const origSampler = anim.samplers?.[ch.sampler];
        if (!origSampler) continue;

        let newSamplerIdx = samplerMap.get(ch.sampler);
        if (newSamplerIdx === undefined) {
          const inputIdx = appendAccessor(donorDoc, donorBin, origSampler.input, `${label}.anim[${ai}].in`);
          const outputIdx = appendAccessor(donorDoc, donorBin, origSampler.output, `${label}.anim[${ai}].out`);
          newSamplerIdx = newSamplers.length;
          newSamplers.push({
            input: inputIdx,
            output: outputIdx,
            interpolation: origSampler.interpolation ?? "LINEAR",
          });
          samplerMap.set(ch.sampler, newSamplerIdx);
        }

        remappedChannels.push({
          sampler: newSamplerIdx,
          target: {
            node: baseNodeIdx,
            path: ch.target.path,
          },
        });
      }

      if (remappedChannels.length === 0) {
        throw new Error(`${label}.anim[${ai}]: matched 0 skeleton bone channels against base GLB`);
      }

      const rawSuffix = clipLabel && donorAnims.length === 1 ? clipLabel : anim.name;
      const suffix = sanitizeClipSuffix(rawSuffix, `Clip_${ai + 1}`);
      let clipName = `${prefix}_${suffix}`;
      let dup = 2;
      while (usedNames.has(clipName)) {
        clipName = `${prefix}_${suffix}_${dup++}`;
      }
      usedNames.add(clipName);

      baseDoc.animations.push({
        name: clipName,
        channels: remappedChannels,
        samplers: newSamplers,
      });
    }
  }

  const finalBin = Buffer.concat(binParts);
  baseDoc.buffers = [{ byteLength: finalBin.length }];
  return {
    glb: buildGlb(baseDoc, finalBin),
    clips: baseDoc.animations.map((a) => ({
      name: a.name,
      channels: a.channels.length,
      samplers: a.samplers.length,
    })),
  };
}

function makeSyntheticRigGlb(boneNames, animName) {
  const pos = Buffer.alloc(36);
  pos.writeFloatLE(0, 0);
  pos.writeFloatLE(1, 12);
  pos.writeFloatLE(1, 28);
  const tBuf = Buffer.alloc(8);
  tBuf.writeFloatLE(0, 0);
  tBuf.writeFloatLE(1, 4);
  const rBuf = Buffer.alloc(32);
  rBuf.writeFloatLE(1, 12);
  rBuf.writeFloatLE(1, 28);
  const bin = Buffer.concat([pos, tBuf, rBuf]);
  const nodes = [{ mesh: 0 }, ...boneNames.map((n) => ({ name: n }))];
  const doc = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.length },
      { buffer: 0, byteOffset: pos.length, byteLength: tBuf.length },
      { buffer: 0, byteOffset: pos.length + tBuf.length, byteLength: rBuf.length },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] },
      { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
      { bufferView: 2, componentType: 5126, count: 2, type: "VEC4" },
    ],
    animations: [
      {
        name: animName,
        channels: boneNames.map((_, idx) => ({
          sampler: 0,
          target: { node: idx + 1, path: "rotation" },
        })),
        samplers: [{ input: 1, output: 2, interpolation: "LINEAR" }],
      },
    ],
  };
  return buildGlb(doc, bin);
}

function assertSafeOutputPath(filePath, label) {
  const norm = path.resolve(filePath).replace(/\\/g, "/");
  if (norm.includes("/art/brand/3d/")) {
    throw new Error(`${label}: refusing to write SHA-256 locked brand crest GLB: ${filePath}`);
  }
}

function assertThrows(fn, label) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) throw new Error(`self-test expected error for: ${label}`);
}

function selfTest() {
  const base = makeSyntheticRigGlb(["mixamorig:Hips", "mixamorig:Spine2"], "RawBase");
  const greet = makeSyntheticRigGlb(["mixamorigHips", "mixamorigSpine2"], "Wave Hello");
  const dance = makeSyntheticRigGlb(["mixamorig:Hips", "mixamorig:Spine2"], "Hip_Hop_Dance");
  const battle = makeSyntheticRigGlb(["mixamorig:Hips", "mixamorig:Spine2"], "Sword_Judgment");

  const { glb, clips } = spliceClipsIntoBase(base, [
    { prefix: "Greeting", blob: greet, label: "greet" },
    { prefix: "Dance", blob: dance, label: "dance" },
    { prefix: "Battle", blob: battle, label: "battle" },
  ]);
  const { doc } = splitGlb(glb, "out");
  if (doc.buffers.length !== 1) throw new Error("expected 1 buffer");
  if (clips.length !== 3) throw new Error(`expected 3 clips, got ${clips.length}`);
  if (clips[0].name !== "Greeting_Wave_Hello") throw new Error(`unexpected clip[0]: ${clips[0].name}`);
  if (clips[1].name !== "Dance_Hip_Hop_Dance") throw new Error(`unexpected clip[1]: ${clips[1].name}`);
  if (clips[2].name !== "Battle_Sword_Judgment") throw new Error(`unexpected clip[2]: ${clips[2].name}`);
  if (doc.animations[0].channels.length !== 2) throw new Error("expected 2 remapped channels");

  // Guard checks
  assertThrows(() => assertSafeOutputPath("site/public/art/brand/3d/colorado-startups.glb", "out"), "locked crest guard");
  const badVer = splitGlb(base, "v");
  badVer.doc.asset.version = "1.0";
  assertThrows(() => splitGlb(buildGlb(badVer.doc, badVer.bin), "v"), "asset.version != 2.0");
  const sparseDoc = splitGlb(greet, "s");
  sparseDoc.doc.accessors[1].sparse = { count: 1 };
  assertThrows(() => spliceClipsIntoBase(base, [{ prefix: "Greeting", blob: buildGlb(sparseDoc.doc, sparseDoc.bin), label: "sparse" }]), "sparse accessor");
  const oobBv = splitGlb(greet, "o");
  oobBv.doc.bufferViews[1].byteLength = 4;
  assertThrows(() => spliceClipsIntoBase(base, [{ prefix: "Greeting", blob: buildGlb(oobBv.doc, oobBv.bin), label: "oob" }]), "bufferView overrun");
  const extUri = splitGlb(base, "e");
  extUri.doc.buffers[0].uri = "external.bin";
  assertThrows(() => spliceClipsIntoBase(buildGlb(extUri.doc, extUri.bin), [{ prefix: "Greeting", blob: greet, label: "g" }]), "external buffer uri");
  const reqMeshopt = splitGlb(base, "m");
  reqMeshopt.doc.extensionsRequired = ["EXT_meshopt_compression"];
  assertThrows(() => spliceClipsIntoBase(buildGlb(reqMeshopt.doc, reqMeshopt.bin), [{ prefix: "Greeting", blob: greet, label: "g" }]), "extensionsRequired meshopt");

  console.log("merge-glb-clips self-test: pass (3 clips, 1 buffer, cross-prefix bone match, 6 guard checks)");
}

function runCmd(cmd, args, label) {
  const res = spawnSync(cmd, args, { stdio: "inherit" });
  if (res.status !== 0) {
    throw new Error(`${label} failed (exit ${res.status})`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === "--self-test") {
    selfTest();
    return;
  }

  let basePath = null;
  let outDesktop = null;
  let outWeb = null;
  let texSize = 1024;
  let webpQuality = 80;
  const clipArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--base" && argv[i + 1]) basePath = path.resolve(argv[++i]);
    else if (arg === "--clip" && argv[i + 1]) {
      const pair = argv[++i];
      const eq = pair.indexOf("=");
      if (eq <= 0 || eq === pair.length - 1) throw new Error(`Invalid --clip "${pair}", expected Prefix=path.glb`);
      const left = pair.slice(0, eq);
      const colon = left.indexOf(":");
      if (colon === 0) throw new Error(`Invalid --clip "${pair}", prefix before ":" is empty`);
      const prefix = colon > 0 ? left.slice(0, colon) : left;
      const clipLabel = colon > 0 ? left.slice(colon + 1) : null;
      if (!/^[A-Za-z0-9_-]+$/.test(prefix)) {
        throw new Error(`Invalid clip prefix "${prefix}", expected [A-Za-z0-9_-]+`);
      }
      if (clipLabel !== null && clipLabel.length === 0) {
        throw new Error(`Invalid --clip "${pair}", label after ":" is empty`);
      }
      clipArgs.push({ prefix, clipLabel, file: path.resolve(pair.slice(eq + 1)) });
    } else if (arg === "--out-desktop" && argv[i + 1]) outDesktop = path.resolve(argv[++i]);
    else if (arg === "--out-web" && argv[i + 1]) outWeb = path.resolve(argv[++i]);
    else if (arg === "--quality" && argv[i + 1]) webpQuality = Number(argv[++i]);
    else if (arg === "--size" && argv[i + 1]) texSize = Number(argv[++i]);
    else throw new Error(`Unknown option: ${arg}`);
  }

  if (!basePath || !outDesktop || clipArgs.length === 0) {
    throw new Error("Required: --base <file> --clip <Prefix=file> [...] --out-desktop <file>");
  }
  if (!Number.isInteger(texSize) || texSize <= 0) {
    throw new Error(`Invalid --size "${texSize}", expected a positive integer`);
  }
  if (!Number.isFinite(webpQuality) || webpQuality < 0 || webpQuality > 100) {
    throw new Error(`Invalid --quality "${webpQuality}", expected a number from 0 to 100`);
  }
  assertSafeOutputPath(outDesktop, "--out-desktop");
  if (outWeb) {
    assertSafeOutputPath(outWeb, "--out-web");
    if (path.resolve(outDesktop) === path.resolve(outWeb)) {
      throw new Error("--out-desktop and --out-web must be different paths");
    }
  }

  const baseBlob = readFileSync(basePath);
  const clipSpecs = clipArgs.map((c) => ({
    prefix: c.prefix,
    clipLabel: c.clipLabel,
    label: `${c.prefix}:${path.basename(c.file)}`,
    blob: readFileSync(c.file),
  }));

  const { glb, clips } = spliceClipsIntoBase(baseBlob, clipSpecs);
  const scratch = mkdtempSync(path.join(tmpdir(), "cs-merge-glb-"));
  try {
    const rawMerged = path.join(scratch, "merged.glb");
    const resized = path.join(scratch, "resized.glb");
    writeFileSync(rawMerged, glb);

    runCmd(
      "npx",
      ["--yes", `@gltf-transform/cli@${GLTF_TRANSFORM_VERSION}`, "resize", rawMerged, resized, "--width", String(texSize), "--height", String(texSize)],
      "gltf-transform resize",
    );
    runCmd(
      "npx",
      ["--yes", `@gltf-transform/cli@${GLTF_TRANSFORM_VERSION}`, "webp", resized, outDesktop, "--quality", String(webpQuality)],
      "gltf-transform webp",
    );

    if (outWeb) {
      copyFileSync(outDesktop, outWeb);
      runCmd("node", [path.join(REPO, "scripts/art/compress-glb.mjs"), "--level", "medium", outWeb], "compress-glb.mjs");
    }

    console.log(JSON.stringify({ desktop: outDesktop, web: outWeb, clips }, null, 2));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

main();
