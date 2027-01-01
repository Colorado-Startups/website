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
  const start = bvOff + accOff;
  if (start + span > bin.length) {
    throw new Error(`${label}: accessor ${accIdx} out of BIN bounds`);
  }
  const out = Buffer.alloc(acc.count * elemSize);
  if (stride === elemSize) {
    bin.copy(out, 0, start, start + out.length);
  } else {
    for (let i = 0; i < acc.count; i += 1) {
      const srcStart = start + i * stride;
      bin.copy(out, i * elemSize, srcStart, srcStart + elemSize);
    }
  }
  return { acc, bytes: out };
}

function qMul(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

function qNorm(q) {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function qInv(q) {
  const n = qNorm(q);
  return [-n[0], -n[1], -n[2], n[3]];
}

function qRot(q, v) {
  const r = qMul(qMul(q, [v[0], v[1], v[2], 0]), qInv(q));
  return [r[0], r[1], r[2]];
}

function mat4FromTrs(t, q, s) {
  const [x, y, z, w] = qNorm(q);
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z;
  const wx = w * x, wy = w * y, wz = w * z;
  const [sx, sy, sz] = s;
  return [
    (1 - 2 * (yy + zz)) * sx, (2 * (xy - wz)) * sy, (2 * (xz + wy)) * sz, t[0],
    (2 * (xy + wz)) * sx, (1 - 2 * (xx + zz)) * sy, (2 * (yz - wx)) * sz, t[1],
    (2 * (xz - wy)) * sx, (2 * (yz + wx)) * sy, (1 - 2 * (xx + yy)) * sz, t[2],
    0, 0, 0, 1,
  ];
}

function mat4Mul(a, b) {
  const out = new Array(16);
  for (let r = 0; r < 4; r += 1) {
    const ar = r * 4;
    for (let c = 0; c < 4; c += 1) {
      out[ar + c] =
        a[ar] * b[c] +
        a[ar + 1] * b[4 + c] +
        a[ar + 2] * b[8 + c] +
        a[ar + 3] * b[12 + c];
    }
  }
  return out;
}

function mat4InvAffine(m) {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];
  const c00 = a11 * a22 - a12 * a21;
  const c01 = a12 * a20 - a10 * a22;
  const c02 = a10 * a21 - a11 * a20;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (Math.abs(det) < 1e-12) {
    throw new Error("parent transform matrix is singular; cannot reorient animation");
  }
  const inv = 1 / det;
  const i00 = c00 * inv;
  const i01 = (a02 * a21 - a01 * a22) * inv;
  const i02 = (a01 * a12 - a02 * a11) * inv;
  const i10 = c01 * inv;
  const i11 = (a00 * a22 - a02 * a20) * inv;
  const i12 = (a02 * a10 - a00 * a12) * inv;
  const i20 = c02 * inv;
  const i21 = (a01 * a20 - a00 * a21) * inv;
  const i22 = (a00 * a11 - a01 * a10) * inv;
  const tx = m[3], ty = m[7], tz = m[11];
  return [
    i00, i01, i02, -(i00 * tx + i01 * ty + i02 * tz),
    i10, i11, i12, -(i10 * tx + i11 * ty + i12 * tz),
    i20, i21, i22, -(i20 * tx + i21 * ty + i22 * tz),
    0, 0, 0, 1,
  ];
}

function mat4TransformPoint(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2] + m[3],
    m[4] * v[0] + m[5] * v[1] + m[6] * v[2] + m[7],
    m[8] * v[0] + m[9] * v[1] + m[10] * v[2] + m[11],
  ];
}

function mat4TransformVec(m, v) {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[4] * v[0] + m[5] * v[1] + m[6] * v[2],
    m[8] * v[0] + m[9] * v[1] + m[10] * v[2],
  ];
}

function buildParentMap(doc) {
  const parent = new Map();
  for (let i = 0; i < (doc.nodes?.length ?? 0); i += 1) {
    for (const c of doc.nodes[i]?.children ?? []) {
      parent.set(c, i);
    }
  }
  return parent;
}

function parentWorldTrs(doc, parentMap, nodeIdx) {
  const chain = [];
  const visited = new Set([nodeIdx]);
  let cur = parentMap.get(nodeIdx);
  while (cur !== undefined) {
    if (visited.has(cur)) {
      throw new Error(`cycle detected in glTF node hierarchy at node index ${cur}`);
    }
    visited.add(cur);
    chain.push(doc.nodes[cur]);
    cur = parentMap.get(cur);
  }
  chain.reverse();
  let mat = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ];
  let q = [0, 0, 0, 1];
  let s = [1, 1, 1];
  for (const node of chain) {
    if (node.matrix) {
      throw new Error(`node "${node.name ?? "?"}" uses matrix transform; TRS required for animation retargeting`);
    }
    const nt = node.translation ?? [0, 0, 0];
    const nq = node.rotation ? qNorm(node.rotation) : [0, 0, 0, 1];
    const ns = node.scale ?? [1, 1, 1];
    mat = mat4Mul(mat, mat4FromTrs(nt, nq, ns));
    q = qNorm(qMul(q, nq));
    s = [s[0] * ns[0], s[1] * ns[1], s[2] * ns[2]];
  }
  return { mat, q, s };
}

function computeParentDelta(baseTrs, donorTrs) {
  const posMat = mat4Mul(mat4InvAffine(baseTrs.mat), donorTrs.mat);
  const dq = qNorm(qMul(qInv(baseTrs.q), donorTrs.q));
  const ds = [
    donorTrs.s[0] / (baseTrs.s[0] || 1),
    donorTrs.s[1] / (baseTrs.s[1] || 1),
    donorTrs.s[2] / (baseTrs.s[2] || 1),
  ];
  const isUniformScale =
    Math.abs(ds[0] - ds[1]) <= 1e-4 && Math.abs(ds[0] - ds[2]) <= 1e-4;
  const uniformScale = isUniformScale ? ds[0] : null;
  const ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  let matDiff = 0;
  for (let i = 0; i < 16; i += 1) {
    const d = Math.abs(posMat[i] - ident[i]);
    if (d > matDiff) matDiff = d;
  }
  const rotAngle = 2 * Math.acos(Math.min(1, Math.abs(dq[3])));
  const hasDelta =
    matDiff > 1e-4 ||
    rotAngle > 1e-4 ||
    Math.hypot(ds[0] - 1, ds[1] - 1, ds[2] - 1) > 1e-4;
  return { posMat, dq, ds, uniformScale, hasDelta };
}

function transformOutputBytes(acc, bytes, pathKind, delta, interpolation, label) {
  if (!delta.hasDelta || pathKind === "weights") return { bytes, min: acc.min, max: acc.max };
  if (acc.componentType !== 5126) {
    throw new Error(`${label}: cannot reorient non-FLOAT32 ${pathKind} accessor (componentType ${acc.componentType})`);
  }
  const isCubic = interpolation === "CUBICSPLINE";
  if (isCubic && acc.count % 3 !== 0) {
    throw new Error(`${label}: CUBICSPLINE ${pathKind} accessor count (${acc.count}) is not a multiple of 3`);
  }
  const out = Buffer.from(bytes);
  if (pathKind === "translation" && acc.type === "VEC3") {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < acc.count; i += 1) {
      const o = i * 12;
      const v = [out.readFloatLE(o), out.readFloatLE(o + 4), out.readFloatLE(o + 8)];
      const isTangent = isCubic && i % 3 !== 1;
      const next = isTangent ? mat4TransformVec(delta.posMat, v) : mat4TransformPoint(delta.posMat, v);
      for (let k = 0; k < 3; k += 1) {
        out.writeFloatLE(next[k], o + k * 4);
        if (next[k] < min[k]) min[k] = next[k];
        if (next[k] > max[k]) max[k] = next[k];
      }
    }
    return { bytes: out, min, max };
  }
  if (pathKind === "rotation" && acc.type === "VEC4") {
    const min = [Infinity, Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < acc.count; i += 1) {
      const o = i * 16;
      const q = [out.readFloatLE(o), out.readFloatLE(o + 4), out.readFloatLE(o + 8), out.readFloatLE(o + 12)];
      const isTangent = isCubic && i % 3 !== 1;
      const mul = qMul(delta.dq, q);
      const next = isTangent ? mul : qNorm(mul);
      for (let k = 0; k < 4; k += 1) {
        out.writeFloatLE(next[k], o + k * 4);
        if (next[k] < min[k]) min[k] = next[k];
        if (next[k] > max[k]) max[k] = next[k];
      }
    }
    return { bytes: out, min, max };
  }
  if (pathKind === "scale" && acc.type === "VEC3") {
    if (Math.hypot(delta.ds[0] - 1, delta.ds[1] - 1, delta.ds[2] - 1) <= 1e-4) {
      return { bytes, min: acc.min, max: acc.max };
    }
    if (delta.uniformScale === null) {
      throw new Error(`${label}: cannot reorient root scale track with non-uniform parent scale ratio [${delta.ds.join(", ")}]`);
    }
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < acc.count; i += 1) {
      const o = i * 12;
      for (let k = 0; k < 3; k += 1) {
        const val = out.readFloatLE(o + k * 4) * delta.uniformScale;
        out.writeFloatLE(val, o + k * 4);
        if (val < min[k]) min[k] = val;
        if (val > max[k]) max[k] = val;
      }
    }
    return { bytes: out, min, max };
  }
  return { bytes, min: acc.min, max: acc.max };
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

  const baseParents = buildParentMap(baseDoc);
  const baseSkinJoints = new Set((baseDoc.skins ?? []).flatMap((s) => s.joints ?? []));
  const binParts = [pad4(baseBin, 0x00)];
  let binOffset = binParts[0].length;
  baseDoc.bufferViews = Array.isArray(baseDoc.bufferViews) ? [...baseDoc.bufferViews] : [];
  baseDoc.accessors = Array.isArray(baseDoc.accessors) ? [...baseDoc.accessors] : [];
  baseDoc.animations = [];

  const appendBytes = (acc, bytes, minOverride, maxOverride) => {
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
    const min = minOverride ?? acc.min;
    const max = maxOverride ?? acc.max;
    if (Array.isArray(min)) newAcc.min = [...min];
    if (Array.isArray(max)) newAcc.max = [...max];
    const newAccIdx = baseDoc.accessors.length;
    baseDoc.accessors.push(newAcc);
    return newAccIdx;
  };

  const usedNames = new Set();
  for (const spec of clipSpecs) {
    const { prefix, clipLabel, blob, label } = spec;
    const { doc: donorDoc, bin: donorBin } = splitGlb(blob, label);
    const donorParents = buildParentMap(donorDoc);
    const donorSkinJoints = new Set((donorDoc.skins ?? []).flatMap((s) => s.joints ?? []));
    const donorAnims = donorDoc.animations ?? [];
    if (donorAnims.length === 0) {
      throw new Error(`${label}: donor GLB contains 0 animations`);
    }

    for (let ai = 0; ai < donorAnims.length; ai += 1) {
      const anim = donorAnims[ai];
      const remappedChannels = [];
      const samplerMap = new Map();
      const inputAccCache = new Map();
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

        const baseNodeParent = baseParents.get(baseNodeIdx);
        const donorNodeParent = donorParents.get(donorNodeIdx);
        const baseParentIsBone = baseNodeParent !== undefined && baseSkinJoints.has(baseNodeParent);
        const donorParentIsBone = donorNodeParent !== undefined && donorSkinJoints.has(donorNodeParent);
        // Apply parent-chain transform delta at root joints whose parent is a non-bone node
        // (e.g., Hips under Armature where donor Armature carries a 90 deg X rotation).
        const isRootJoint = !baseParentIsBone && !donorParentIsBone;
        const delta = isRootJoint
          ? computeParentDelta(parentWorldTrs(baseDoc, baseParents, baseNodeIdx), parentWorldTrs(donorDoc, donorParents, donorNodeIdx))
          : { posMat: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], dq: [0, 0, 0, 1], ds: [1, 1, 1], uniformScale: 1, hasDelta: false };

        const cacheKey = `${ch.sampler}:${ch.target.path}:${delta.hasDelta ? baseNodeIdx : "id"}`;
        let newSamplerIdx = samplerMap.get(cacheKey);
        if (newSamplerIdx === undefined) {
          let inputIdx = inputAccCache.get(origSampler.input);
          if (inputIdx === undefined) {
            const inData = readPackedAccessorBytes(donorDoc, donorBin, origSampler.input, `${label}.anim[${ai}].in`);
            inputIdx = appendBytes(inData.acc, inData.bytes);
            inputAccCache.set(origSampler.input, inputIdx);
          }
          const outData = readPackedAccessorBytes(donorDoc, donorBin, origSampler.output, `${label}.anim[${ai}].out`);
          const interpolation = origSampler.interpolation ?? "LINEAR";
          const transformed = transformOutputBytes(outData.acc, outData.bytes, ch.target.path, delta, interpolation, `${label}.anim[${ai}].out`);
          const outputIdx = appendBytes(outData.acc, transformed.bytes, transformed.min, transformed.max);
          newSamplerIdx = newSamplers.length;
          newSamplers.push({
            input: inputIdx,
            output: outputIdx,
            interpolation,
          });
          samplerMap.set(cacheKey, newSamplerIdx);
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

  // Mismatched Armature 90-degree X rotation test: verify world-space Hips pose matches!
  const s2 = Math.SQRT1_2;
  const makeArmRig = (armRot, hipsT, hipsQ) => {
    const pos = Buffer.alloc(36);
    const tIn = Buffer.alloc(8); tIn.writeFloatLE(0, 0); tIn.writeFloatLE(1, 4);
    const tOut = Buffer.alloc(24);
    tOut.writeFloatLE(hipsT[0], 0); tOut.writeFloatLE(hipsT[1], 4); tOut.writeFloatLE(hipsT[2], 8);
    tOut.writeFloatLE(hipsT[0], 12); tOut.writeFloatLE(hipsT[1], 16); tOut.writeFloatLE(hipsT[2], 20);
    const rOut = Buffer.alloc(32);
    for (const off of [0, 16]) {
      rOut.writeFloatLE(hipsQ[0], off); rOut.writeFloatLE(hipsQ[1], off + 4);
      rOut.writeFloatLE(hipsQ[2], off + 8); rOut.writeFloatLE(hipsQ[3], off + 12);
    }
    const bin = Buffer.concat([pos, tIn, tOut, rOut]);
    const doc = {
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { mesh: 0 },
        { name: "Armature", ...(armRot ? { rotation: armRot } : {}), children: [2] },
        { name: "mixamorig:Hips" },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.length },
        { buffer: 0, byteOffset: pos.length, byteLength: tIn.length },
        { buffer: 0, byteOffset: pos.length + tIn.length, byteLength: tOut.length },
        { buffer: 0, byteOffset: pos.length + tIn.length + tOut.length, byteLength: rOut.length },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [0, 0, 0] },
        { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
        { bufferView: 2, componentType: 5126, count: 2, type: "VEC3" },
        { bufferView: 3, componentType: 5126, count: 2, type: "VEC4" },
      ],
      animations: [{
        name: "HipHop",
        channels: [
          { sampler: 0, target: { node: 2, path: "translation" } },
          { sampler: 1, target: { node: 2, path: "rotation" } },
        ],
        samplers: [
          { input: 1, output: 2, interpolation: "LINEAR" },
          { input: 1, output: 3, interpolation: "LINEAR" },
        ],
      }],
    };
    return buildGlb(doc, bin);
  };
  const armBase = makeArmRig(null, [0, 0.52, 0.01], [0, 0, 0, 1]);
  const armDonor = makeArmRig([s2, 0, 0, s2], [0, 0.01, -0.52], [-s2, 0, 0, s2]);
  const reoriented = spliceClipsIntoBase(armBase, [{ prefix: "Dance", blob: armDonor, label: "armDonor" }]);
  const rd = splitGlb(reoriented.glb, "reoriented");
  const rAnim = rd.doc.animations[0];
  const tCh = rAnim.channels.find((c) => c.target.path === "translation");
  const rCh = rAnim.channels.find((c) => c.target.path === "rotation");
  const tAcc = rd.doc.accessors[rAnim.samplers[tCh.sampler].output];
  const rAcc = rd.doc.accessors[rAnim.samplers[rCh.sampler].output];
  const tOff = rd.doc.bufferViews[tAcc.bufferView].byteOffset;
  const rOff = rd.doc.bufferViews[rAcc.bufferView].byteOffset;
  const gotT = [rd.bin.readFloatLE(tOff), rd.bin.readFloatLE(tOff + 4), rd.bin.readFloatLE(tOff + 8)];
  const gotR = [rd.bin.readFloatLE(rOff), rd.bin.readFloatLE(rOff + 4), rd.bin.readFloatLE(rOff + 8), rd.bin.readFloatLE(rOff + 12)];
  if (Math.hypot(gotT[0] - 0, gotT[1] - 0.52, gotT[2] - 0.01) > 1e-4) {
    throw new Error(`Armature reorient translation mismatch: ${gotT}`);
  }
  if (Math.abs(Math.abs(gotR[3]) - 1) > 1e-4) {
    throw new Error(`Armature reorient rotation mismatch: ${gotR}`);
  }

  // Regression: CUBICSPLINE tangents must not receive translation offset or quaternion normalization.
  {
    const pos = Buffer.alloc(36);
    const tIn = Buffer.alloc(8); tIn.writeFloatLE(0, 0); tIn.writeFloatLE(1, 4);
    const tOut = Buffer.alloc(72); // 2 keyframes * 3 (inTan, val, outTan) * 3 floats
    // Keyframe 0: in=[0,0,0], val=[0,0,0], out=[0,0,0]; Keyframe 1: same
    const rOut = Buffer.alloc(96); // 2 keyframes * 3 * 4 floats
    for (const kf of [0, 1]) {
      const base = kf * 48;
      // inTangent = [0, 0, 0, 0], val = [0, 0, 0, 1], outTangent = [0, 2, 0, 0]
      rOut.writeFloatLE(1, base + 16 + 12);
      rOut.writeFloatLE(2, base + 32 + 4);
    }
    const bin = Buffer.concat([pos, tIn, tOut, rOut]);
    const mkSpline = (armT, armQ) => buildGlb({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { mesh: 0 },
        { name: "Armature", translation: armT, rotation: armQ, children: [2] },
        { name: "mixamorig:Hips" },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.length },
        { buffer: 0, byteOffset: pos.length, byteLength: tIn.length },
        { buffer: 0, byteOffset: pos.length + tIn.length, byteLength: tOut.length },
        { buffer: 0, byteOffset: pos.length + tIn.length + tOut.length, byteLength: rOut.length },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [0, 0, 0] },
        { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
        { bufferView: 2, componentType: 5126, count: 6, type: "VEC3" },
        { bufferView: 3, componentType: 5126, count: 6, type: "VEC4" },
      ],
      animations: [{
        name: "Spline",
        channels: [
          { sampler: 0, target: { node: 2, path: "translation" } },
          { sampler: 1, target: { node: 2, path: "rotation" } },
        ],
        samplers: [
          { input: 1, output: 2, interpolation: "CUBICSPLINE" },
          { input: 1, output: 3, interpolation: "CUBICSPLINE" },
        ],
      }],
    }, bin);
    const merged = spliceClipsIntoBase(mkSpline([0, 0, 0], [0, 0, 0, 1]), [{ prefix: "Dance", blob: mkSpline([1, 0, 0], [s2, 0, 0, s2]), label: "spline" }]);
    const sd = splitGlb(merged.glb, "splineOut");
    const sa = sd.doc.animations[0];
    const stAcc = sd.doc.accessors[sa.samplers[sa.channels.find((c) => c.target.path === "translation").sampler].output];
    const srAcc = sd.doc.accessors[sa.samplers[sa.channels.find((c) => c.target.path === "rotation").sampler].output];
    const stOff = sd.doc.bufferViews[stAcc.bufferView].byteOffset;
    const srOff = sd.doc.bufferViews[srAcc.bufferView].byteOffset;
    const inTanX = sd.bin.readFloatLE(stOff);
    const valX = sd.bin.readFloatLE(stOff + 12);
    const outRotTanLen = Math.hypot(
      sd.bin.readFloatLE(srOff + 32), sd.bin.readFloatLE(srOff + 36),
      sd.bin.readFloatLE(srOff + 40), sd.bin.readFloatLE(srOff + 44),
    );
    if (Math.abs(inTanX) > 1e-4 || Math.abs(valX - 1) > 1e-4) {
      throw new Error(`CUBICSPLINE translation tangent corrupted: inTanX=${inTanX} valX=${valX}`);
    }
    if (Math.abs(outRotTanLen - 2) > 1e-4) {
      throw new Error(`CUBICSPLINE rotation tangent normalized: len=${outRotTanLen}`);
    }
  }

  // Regression: rotated donor + nonuniformly scaled base must compose via affine matrices.
  {
    const pos = Buffer.alloc(36);
    const tIn = Buffer.alloc(8); tIn.writeFloatLE(0, 0); tIn.writeFloatLE(1, 4);
    const tOut = Buffer.alloc(24);
    tOut.writeFloatLE(1, 0); tOut.writeFloatLE(1, 12);
    const bin = Buffer.concat([pos, tIn, tOut]);
    const mkScaled = (armQ, armS) => buildGlb({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { mesh: 0 },
        { name: "Armature", rotation: armQ, scale: armS, children: [2] },
        { name: "mixamorig:Hips" },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.length },
        { buffer: 0, byteOffset: pos.length, byteLength: tIn.length },
        { buffer: 0, byteOffset: pos.length + tIn.length, byteLength: tOut.length },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [0, 0, 0] },
        { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
        { bufferView: 2, componentType: 5126, count: 2, type: "VEC3" },
      ],
      animations: [{
        name: "Move",
        channels: [{ sampler: 0, target: { node: 2, path: "translation" } }],
        samplers: [{ input: 1, output: 2, interpolation: "LINEAR" }],
      }],
    }, bin);
    const merged = spliceClipsIntoBase(mkScaled([0, 0, 0, 1], [2, 1, 1]), [{ prefix: "Dance", blob: mkScaled([0, 0, s2, s2], [1, 1, 1]), label: "rotScaled" }]);
    const md = splitGlb(merged.glb, "rotScaledOut");
    const mAcc = md.doc.accessors[md.doc.animations[0].samplers[0].output];
    const mOff = md.doc.bufferViews[mAcc.bufferView].byteOffset;
    const got = [md.bin.readFloatLE(mOff), md.bin.readFloatLE(mOff + 4), md.bin.readFloatLE(mOff + 8)];
    if (Math.hypot(got[0] - 0, got[1] - 1, got[2] - 0) > 1e-4) {
      throw new Error(`Affine root displacement mismatch: got=${got}`);
    }
  }

  // Regression: uniform parent scale ratio applies to root scale track.
  {
    const pos = Buffer.alloc(36);
    const tIn = Buffer.alloc(8); tIn.writeFloatLE(0, 0); tIn.writeFloatLE(1, 4);
    const sOut = Buffer.alloc(24);
    sOut.writeFloatLE(1, 0); sOut.writeFloatLE(1, 4); sOut.writeFloatLE(1, 8);
    sOut.writeFloatLE(1, 12); sOut.writeFloatLE(1, 16); sOut.writeFloatLE(1, 20);
    const bin = Buffer.concat([pos, tIn, sOut]);
    const mkUni = (armS) => buildGlb({
      asset: { version: "2.0" },
      scene: 0,
      scenes: [{ nodes: [0, 1] }],
      nodes: [
        { mesh: 0 },
        { name: "Armature", scale: armS, children: [2] },
        { name: "mixamorig:Hips" },
      ],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: pos.length },
        { buffer: 0, byteOffset: pos.length, byteLength: tIn.length },
        { buffer: 0, byteOffset: pos.length + tIn.length, byteLength: sOut.length },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [0, 0, 0] },
        { bufferView: 1, componentType: 5126, count: 2, type: "SCALAR", min: [0], max: [1] },
        { bufferView: 2, componentType: 5126, count: 2, type: "VEC3" },
      ],
      animations: [{
        name: "Scale",
        channels: [{ sampler: 0, target: { node: 2, path: "scale" } }],
        samplers: [{ input: 1, output: 2, interpolation: "LINEAR" }],
      }],
    }, bin);
    const merged = spliceClipsIntoBase(mkUni([1, 1, 1]), [{ prefix: "Dance", blob: mkUni([2, 2, 2]), label: "uniScale" }]);
    const ud = splitGlb(merged.glb, "uniScaleOut");
    const uAcc = ud.doc.accessors[ud.doc.animations[0].samplers[0].output];
    const uOff = ud.doc.bufferViews[uAcc.bufferView].byteOffset;
    const got = [ud.bin.readFloatLE(uOff), ud.bin.readFloatLE(uOff + 4), ud.bin.readFloatLE(uOff + 8)];
    if (Math.hypot(got[0] - 2, got[1] - 2, got[2] - 2) > 1e-4) {
      throw new Error(`Uniform parent scale mismatch: got=${got}`);
    }
    // Non-uniform parent scale ratio on a root scale track must throw cleanly.
    assertThrows(() => spliceClipsIntoBase(mkUni([1, 1, 1]), [{ prefix: "Dance", blob: mkUni([2, 1, 1]), label: "nonUniScale" }]), "non-uniform root scale");
  }

  console.log("merge-glb-clips self-test: pass (3 clips, 1 buffer, cross-prefix bone match, 6 guard checks, Armature reorient, cubic/affine/scale)");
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
