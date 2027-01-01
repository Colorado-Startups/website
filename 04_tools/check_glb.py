#!/usr/bin/env python3
"""check_glb.py: validate GLB integrity, embedded assets, rig bones, and size budgets.

Usage:
  python3 04_tools/check_glb.py [FILE...]     check given GLBs, or all site/public/art/**/*.glb
  python3 04_tools/check_glb.py --self-test   run synthetic GLB test cases

Exit codes:
  0 clean (or self-test pass)
  1 validation finding
  2 usage error
"""

import json
import math
import os
import re
import struct
import sys
import tempfile

sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ART_DIR = os.path.join(REPO, "site", "public", "art")

CHARACTER_MAX_BYTES = 1_572_864  # 1.5 MiB
CREST_MAX_BYTES = 4_718_592  # 4.5 MiB
DEFAULT_MAX_BYTES = 4_718_592
IMAGE_TYPES = ("image/png", "image/jpeg", "image/webp")

REQUIRED_BONES = (
    "Hips",
    "Spine2",
    "Head",
    "LeftArm",
    "LeftForeArm",
    "LeftHand",
    "RightArm",
    "RightForeArm",
    "RightHand",
)

REQUIRED_HERO_MOVEMENTS = ("Greeting", "Dance", "Battle")
_MOVEMENT_RE = re.compile(r"^(Greeting|Dance|Battle)_", re.I)


class BadGlb(Exception):
    pass


def split_glb(blob):
    if len(blob) < 20 or blob[:4] != b"glTF":
        raise BadGlb("not a glTF binary (missing glTF magic)")
    version, length = struct.unpack_from("<II", blob, 4)
    if version != 2:
        raise BadGlb(f"glTF version {version}, expected 2")
    if length != len(blob):
        raise BadGlb(f"header length {length} != file length {len(blob)}")
    offset, doc, binary = 12, None, b""
    while offset < length:
        if offset + 8 > length:
            raise BadGlb("chunk header runs past EOF")
        clen, ctype = struct.unpack_from("<II", blob, offset)
        if clen % 4:
            raise BadGlb(f"chunk length {clen} is not 4-byte aligned")
        body = blob[offset + 8: offset + 8 + clen]
        if len(body) != clen:
            raise BadGlb("chunk body runs past EOF")
        if ctype == 0x4E4F534A:
            try:
                doc = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, ValueError) as exc:
                raise BadGlb(f"invalid JSON chunk: {exc}")
        elif ctype == 0x004E4942:
            binary = body
        offset += 8 + clen
    if doc is None:
        raise BadGlb("missing JSON chunk")
    if str(doc.get("asset", {}).get("version")) != "2.0":
        raise BadGlb("asset.version is not 2.0")
    return doc, binary


def _is_int(value):
    return type(value) is int


def _check_buffer_view(views, buffers, bin_len, idx, label, required_exts=None, for_image=False):
    if not _is_int(idx) or not 0 <= idx < len(views):
        raise BadGlb(f"{label}: bufferView {idx!r} out of range")
    v = views[idx]
    if not isinstance(v, dict):
        raise BadGlb(f"{label}: bufferView {idx} is not an object")
    meshopt = (v.get("extensions") or {}).get("EXT_meshopt_compression")
    if meshopt is not None:
        if for_image:
            raise BadGlb(f"{label}: image bufferView {idx} must not use EXT_meshopt_compression")
        if required_exts is not None and "EXT_meshopt_compression" not in required_exts:
            raise BadGlb(f"{label}: uses EXT_meshopt_compression without listing it in extensionsRequired")
        if not isinstance(meshopt, dict):
            raise BadGlb(f"{label}: invalid EXT_meshopt_compression object on view {idx}")
        fallback_idx = v.get("buffer", 0)
        if not _is_int(fallback_idx) or not 0 <= fallback_idx < len(buffers):
            raise BadGlb(f"{label}: bufferView {idx} references out-of-range buffer {fallback_idx!r}")
        if fallback_idx == 0:
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} must reference a fallback buffer, not buffer 0")
        fb_buf = buffers[fallback_idx]
        fb_ext = (fb_buf.get("extensions") or {}).get("EXT_meshopt_compression")
        if not (isinstance(fb_ext, dict) and fb_ext.get("fallback") is True):
            raise BadGlb(f"{label}: bufferView {idx} references non-zero buffer {fallback_idx} without meshopt fallback")
        fb_len = fb_buf.get("byteLength", 0)
        off = v.get("byteOffset", 0)
        blen = v.get("byteLength", 0)
        if not (_is_int(fb_len) and _is_int(off) and _is_int(blen)) or off < 0 or blen < 0 or off + blen > fb_len:
            raise BadGlb(f"{label}: bufferView {idx} lies outside fallback buffer {fallback_idx}")
        mbuf = meshopt.get("buffer", 0)
        if not _is_int(mbuf) or mbuf != 0:
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} references non-zero buffer {mbuf!r}")
        moff = meshopt.get("byteOffset", 0)
        mlen = meshopt.get("byteLength", 0)
        mstride = meshopt.get("byteStride")
        mcount = meshopt.get("count")
        mmode = meshopt.get("mode")
        if not (_is_int(moff) and _is_int(mlen)) or moff < 0 or mlen <= 0 or moff + mlen > bin_len:
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} has empty or out-of-bounds BIN range")
        if mmode not in ("ATTRIBUTES", "TRIANGLES", "INDICES"):
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} has invalid mode {mmode!r}")
        if not (_is_int(mstride) and mstride > 0 and _is_int(mcount) and mcount > 0):
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} has invalid byteStride/count")
        if mmode == "ATTRIBUTES" and mstride % 4 != 0:
            raise BadGlb(f"{label}: EXT_meshopt_compression ATTRIBUTES view {idx} byteStride {mstride} not multiple of 4")
        if mmode == "INDICES" and mstride not in (2, 4):
            raise BadGlb(f"{label}: EXT_meshopt_compression INDICES view {idx} byteStride {mstride} must be 2 or 4")
        if mmode == "TRIANGLES" and (mcount % 3 != 0 or mstride not in (2, 4)):
            raise BadGlb(f"{label}: EXT_meshopt_compression TRIANGLES view {idx} invalid count/stride")
        if mcount * mstride != blen:
            raise BadGlb(f"{label}: EXT_meshopt_compression view {idx} decoded size {mcount * mstride} does not match bufferView byteLength {blen}")
        return
    buf_idx = v.get("buffer", 0)
    if not _is_int(buf_idx) or buf_idx != 0:
        raise BadGlb(f"{label}: bufferView {idx} references non-zero buffer {buf_idx!r}")
    off = v.get("byteOffset", 0)
    blen = v.get("byteLength", 0)
    if not (_is_int(off) and _is_int(blen)) or off < 0 or blen < 0 or off + blen > bin_len:
        raise BadGlb(f"{label}: bufferView {idx} lies outside BIN chunk")


def _max_bytes_for(rel):
    norm = rel.replace("\\", "/")
    if "/art/quests/" in norm or "/art/characters/" in norm or norm.startswith("art/quests/") or norm.startswith("art/characters/"):
        return CHARACTER_MAX_BYTES
    if "/art/brand/3d/" in norm or norm.startswith("art/brand/3d/"):
        return CREST_MAX_BYTES
    return DEFAULT_MAX_BYTES


def _is_rigged_character(rel):
    norm = rel.replace("\\", "/")
    return "/art/quests/" in norm or "/art/characters/" in norm or norm.startswith("art/quests/") or norm.startswith("art/characters/")


def _is_hero_agent_glb(rel):
    norm = rel.replace("\\", "/")
    return (
        "/art/quests/" in norm
        or norm.startswith("art/quests/")
        or norm.endswith("/art/characters/linken-ocarina.glb")
        or norm == "art/characters/linken-ocarina.glb"
    )


def _is_finite_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _animation_has_positive_duration(anim, accessors):
    channels = anim.get("channels")
    samplers = anim.get("samplers")
    if not isinstance(channels, list) or not channels or not isinstance(samplers, list) or not samplers:
        return False
    for ch in channels:
        if not isinstance(ch, dict):
            continue
        si = ch.get("sampler")
        if not _is_int(si) or not 0 <= si < len(samplers):
            continue
        sampler = samplers[si]
        if not isinstance(sampler, dict):
            continue
        inp = sampler.get("input")
        if not _is_int(inp) or not 0 <= inp < len(accessors):
            continue
        acc = accessors[inp]
        if not isinstance(acc, dict):
            continue
        count = acc.get("count", 0)
        if not _is_int(count) or count < 2:
            continue
        amin = acc.get("min")
        amax = acc.get("max")
        if not (isinstance(amin, list) and isinstance(amax, list) and amin and amax):
            continue
        lo, hi = amin[0], amax[0]
        if not (_is_finite_number(lo) and _is_finite_number(hi) and hi > lo and math.isfinite(hi - lo)):
            continue
        return True
    return False


def check_file(path, rel=None):
    rel = rel or os.path.relpath(path, REPO)
    with open(path, "rb") as f:
        blob = f.read()
    try:
        doc, binary = split_glb(blob)
    except (BadGlb, KeyError, TypeError, struct.error) as exc:
        return [f"{rel}: {exc}"]

    findings = []
    max_bytes = _max_bytes_for(rel)
    if len(blob) > max_bytes:
        findings.append(f"{rel}: {len(blob):,} bytes exceeds {max_bytes:,} byte budget")

    for i, buf in enumerate(doc.get("buffers", [])):
        if "uri" in buf:
            findings.append(f"{rel}: buffer {i} uses external URI {buf['uri']!r}")

    buffers = doc.get("buffers", [])
    views = doc.get("bufferViews", [])
    required_exts = set(doc.get("extensionsRequired", []))
    bin_len = len(binary)
    for i in range(len(views)):
        try:
            _check_buffer_view(views, buffers, bin_len, i, f"view[{i}]", required_exts=required_exts)
        except BadGlb as exc:
            findings.append(f"{rel}: {exc}")

    for i, img in enumerate(doc.get("images", [])):
        if "uri" in img:
            findings.append(f"{rel}: image {i} uses external URI {img['uri']!r}")
        if "bufferView" not in img:
            findings.append(f"{rel}: image {i} is not embedded (missing bufferView)")
        else:
            try:
                _check_buffer_view(views, buffers, bin_len, img["bufferView"], f"image[{i}]", required_exts=required_exts, for_image=True)
            except BadGlb as exc:
                findings.append(f"{rel}: {exc}")
        if img.get("mimeType") not in IMAGE_TYPES:
            findings.append(f"{rel}: image {i} has unsupported mimeType {img.get('mimeType')!r}")

    accessors = doc.get("accessors", [])
    for ai, acc in enumerate(accessors):
        if "bufferView" in acc:
            if not _is_int(acc["bufferView"]) or not 0 <= acc["bufferView"] < len(views):
                findings.append(f"{rel}: accessor[{ai}] bufferView {acc['bufferView']!r} out of range")
        sparse = acc.get("sparse")
        if isinstance(sparse, dict):
            for skey in ("indices", "values"):
                sub = sparse.get(skey)
                if isinstance(sub, dict) and "bufferView" in sub:
                    bv = sub["bufferView"]
                    if not _is_int(bv) or not 0 <= bv < len(views):
                        findings.append(f"{rel}: accessor[{ai}].sparse.{skey} bufferView {bv!r} out of range")

    prim_count = 0
    for mi, mesh in enumerate(doc.get("meshes", [])):
        for pi, prim in enumerate(mesh.get("primitives", [])):
            if prim.get("mode", 4) != 4:
                continue
            prim_count += 1
            attrs = prim.get("attributes", {})
            pos_idx = attrs.get("POSITION")
            if pos_idx is None:
                findings.append(f"{rel}: mesh {mi} primitive {pi} missing POSITION attribute")
                continue
            if not _is_int(pos_idx) or not 0 <= pos_idx < len(accessors):
                findings.append(f"{rel}: mesh {mi} primitive {pi} POSITION accessor {pos_idx} out of range")
                continue
            pos_acc = accessors[pos_idx]
            if "min" not in pos_acc or "max" not in pos_acc:
                findings.append(f"{rel}: mesh {mi} primitive {pi} POSITION accessor missing min/max")
    if prim_count == 0:
        findings.append(f"{rel}: no triangle mesh primitives")

    if _is_rigged_character(rel):
        skins = doc.get("skins", [])
        nodes = doc.get("nodes", [])
        # Walk default scene nodes to collect skins bound to rendered meshes.
        bound_skin_indices = set()
        scenes = doc.get("scenes", [])
        scene_idx = doc.get("scene", 0)
        roots = scenes[scene_idx].get("nodes", []) if isinstance(scenes, list) and _is_int(scene_idx) and 0 <= scene_idx < len(scenes) else []
        seen_nodes = set()
        stack = list(roots)
        while stack:
            ni = stack.pop()
            if not _is_int(ni) or ni in seen_nodes or not 0 <= ni < len(nodes):
                continue
            seen_nodes.add(ni)
            node = nodes[ni]
            if "mesh" in node and _is_int(node.get("skin")) and 0 <= node["skin"] < len(skins):
                bound_skin_indices.add(node["skin"])
            for child in node.get("children", []):
                stack.append(child)
        if not skins or not bound_skin_indices:
            findings.append(f"{rel}: rigged character GLB has no mesh bound to a skin in the default scene")
        else:
            joint_names = set()
            for si in bound_skin_indices:
                for ji in skins[si].get("joints", []):
                    if _is_int(ji) and ji in seen_nodes and 0 <= ji < len(nodes):
                        joint_names.add(str(nodes[ji].get("name", "")))
            missing = []
            for bone in REQUIRED_BONES:
                pat = re.compile(rf"(?:^|:|mixamorig:?){re.escape(bone)}$", re.I)
                if not any(pat.search(name) for name in joint_names):
                    missing.append(bone)
            if missing:
                findings.append(f"{rel}: bound skin missing required Mixamo bones: {', '.join(missing)}")

    if _is_hero_agent_glb(rel):
        valid_moves = set()
        animations = doc.get("animations", [])
        if not isinstance(animations, list):
            findings.append(f"{rel}: animations is not a list")
            animations = []
        for anim in animations:
            if not isinstance(anim, dict):
                continue
            name = str(anim.get("name", ""))
            m = _MOVEMENT_RE.match(name)
            if not m:
                continue
            if not _animation_has_positive_duration(anim, accessors):
                findings.append(f"{rel}: animation {name!r} has zero or invalid duration")
                continue
            valid_moves.add(m.group(1).lower())
        missing_moves = [move for move in REQUIRED_HERO_MOVEMENTS if move.lower() not in valid_moves]
        if missing_moves:
            findings.append(f"{rel}: Hero Agent GLB missing required movement clip(s): {', '.join(missing_moves)}")

    return findings


def _build_glb(doc, binary=b""):
    js = json.dumps(doc).encode("utf-8")
    js += b" " * (-len(js) % 4)
    padded_bin = binary + b"\0" * (-len(binary) % 4)
    total = 12 + 8 + len(js) + (8 + len(padded_bin) if padded_bin else 0)
    out = struct.pack("<III", 0x46546C67, 2, total)
    out += struct.pack("<II", len(js), 0x4E4F534A) + js
    if padded_bin:
        out += struct.pack("<II", len(padded_bin), 0x004E4942) + padded_bin
    return out


def _base_doc(meshopt=False, rigged=False, extra=None):
    pos = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 1, 0)
    bin_bytes = pos
    view = {"buffer": 0, "byteOffset": 0, "byteLength": len(pos)}
    if meshopt:
        view = {
            "buffer": 1,
            "byteOffset": 0,
            "byteLength": len(pos),
            "extensions": {
                "EXT_meshopt_compression": {
                    "buffer": 0,
                    "byteOffset": 0,
                    "byteLength": len(pos),
                    "byteStride": 12,
                    "count": 3,
                    "mode": "ATTRIBUTES",
                }
            },
        }
    nodes = [{"mesh": 0}]
    buffers = [{"byteLength": len(pos)}]
    if meshopt:
        buffers.append({"byteLength": len(pos), "extensions": {"EXT_meshopt_compression": {"fallback": True}}})
    doc = {
        "asset": {"version": "2.0"},
        **({"extensionsRequired": ["EXT_meshopt_compression"]} if meshopt else {}),
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": nodes,
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "bufferViews": [view],
        "buffers": buffers,
        "accessors": [{
            "bufferView": 0,
            "componentType": 5126,
            "count": 3,
            "type": "VEC3",
            "min": [0, 0, 0],
            "max": [1, 1, 0],
        }],
    }
    if rigged:
        nodes[0]["skin"] = 0
        joint_indices = []
        for i, b in enumerate(REQUIRED_BONES):
            joint_indices.append(len(nodes))
            nodes.append({"name": f"mixamorig:{b}"})
        doc["scenes"][0]["nodes"].extend(joint_indices)
        doc["skins"] = [{"joints": joint_indices}]

        t_bytes = struct.pack("<2f", 0.0, 1.0)
        v_bytes = struct.pack("<6f", 0.0, 0.0, 0.0, 0.0, 1.0, 0.0)
        t_off = len(bin_bytes)
        v_off = t_off + len(t_bytes)
        bin_bytes += t_bytes + v_bytes
        buffers[0]["byteLength"] = len(bin_bytes)
        t_bv = len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer": 0, "byteOffset": t_off, "byteLength": len(t_bytes)})
        v_bv = len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer": 0, "byteOffset": v_off, "byteLength": len(v_bytes)})
        t_acc = len(doc["accessors"])
        doc["accessors"].append({
            "bufferView": t_bv,
            "componentType": 5126,
            "count": 2,
            "type": "SCALAR",
            "min": [0.0],
            "max": [1.0],
        })
        v_acc = len(doc["accessors"])
        doc["accessors"].append({
            "bufferView": v_bv,
            "componentType": 5126,
            "count": 2,
            "type": "VEC3",
        })
        doc["animations"] = [
            {
                "name": f"{move}_Test",
                "channels": [{"sampler": 0, "target": {"node": joint_indices[0], "path": "translation"}}],
                "samplers": [{"input": t_acc, "output": v_acc, "interpolation": "LINEAR"}],
            }
            for move in REQUIRED_HERO_MOVEMENTS
        ]
    if extra:
        extra(doc)
    return _build_glb(doc, bin_bytes)


def self_test():
    def ext_image(d):
        d["images"] = [{"uri": "https://example.invalid/tex.png", "mimeType": "image/png"}]

    def drop_minmax(d):
        del d["accessors"][0]["min"]

    def missing_bone(d):
        d["nodes"] = [n for n in d["nodes"] if n.get("name") != "mixamorig:RightHand"]

    def bad_meshopt_offset(d):
        d["bufferViews"][0]["extensions"]["EXT_meshopt_compression"]["byteOffset"] = 9999

    def empty_meshopt(d):
        d["bufferViews"][0]["extensions"]["EXT_meshopt_compression"]["byteLength"] = 0

    def oob_accessor_view(d):
        d["accessors"][0]["bufferView"] = len(d["bufferViews"])

    def unbound_skin(d):
        del d["nodes"][0]["skin"]

    def undersized_meshopt(d):
        d["bufferViews"][0]["extensions"]["EXT_meshopt_compression"]["count"] = 2

    def off_scene_joints(d):
        d["scenes"][0]["nodes"] = [0]

    def drop_move(prefix):
        def _mut(d):
            d["animations"] = [a for a in d["animations"] if not a["name"].startswith(prefix)]
        return _mut

    def _clone_greet_input(d, **overrides):
        for a in d["animations"]:
            if a["name"].startswith("Greeting_"):
                orig = d["accessors"][a["samplers"][0]["input"]]
                cloned = dict(orig)
                cloned.update(overrides)
                new_idx = len(d["accessors"])
                d["accessors"].append(cloned)
                a["samplers"][0]["input"] = new_idx

    def zero_duration_greet(d):
        _clone_greet_input(d, count=1, min=[0.0], max=[0.0])

    def nan_duration_greet(d):
        _clone_greet_input(d, min=[0.0], max=[float("nan")])

    def inf_duration_greet(d):
        _clone_greet_input(d, min=[float("-inf")], max=[float("inf")])

    def string_duration_greet(d):
        _clone_greet_input(d, min=["0"], max=["1"])

    def non_list_anims(d):
        d["animations"] = {"bad": True}

    def drop_all_anims(d):
        d["animations"] = []

    cases = [
        ("clean uncompressed crest", "site/public/art/brand/3d/test.glb", _base_doc(), False),
        ("clean EXT_meshopt_compression character", "site/public/art/quests/test.glb", _base_doc(meshopt=True, rigged=True), False),
        ("bad magic", "site/public/art/quests/bad.glb", b"<html>not glb</html>", True),
        ("external image URI", "site/public/art/quests/ext.glb", _base_doc(rigged=True, extra=ext_image), True),
        ("missing POSITION min/max", "site/public/art/brand/3d/nomm.glb", _base_doc(extra=drop_minmax), True),
        ("missing Mixamo bone", "site/public/art/quests/nobone.glb", _base_doc(rigged=True, extra=missing_bone), True),
        ("meshopt bufferView outside BIN", "site/public/art/quests/oob.glb", _base_doc(meshopt=True, rigged=True, extra=bad_meshopt_offset), True),
        ("empty meshopt stream", "site/public/art/quests/empty.glb", _base_doc(meshopt=True, rigged=True, extra=empty_meshopt), True),
        ("undersized meshopt view", "site/public/art/quests/short.glb", _base_doc(meshopt=True, rigged=True, extra=undersized_meshopt), True),
        ("accessor bufferView out of range", "site/public/art/quests/badacc.glb", _base_doc(rigged=True, extra=oob_accessor_view), True),
        ("unbound character skin", "site/public/art/quests/unbound.glb", _base_doc(rigged=True, extra=unbound_skin), True),
        ("off-scene character joints", "site/public/art/quests/detached.glb", _base_doc(rigged=True, extra=off_scene_joints), True),
        ("oversized character GLB", "site/public/art/quests/big.glb", _base_doc(rigged=True, extra=lambda d: d.update({"pad": "x" * (CHARACTER_MAX_BYTES + 10)})), True),
        ("missing Greeting clip", "site/public/art/quests/nogreet.glb", _base_doc(rigged=True, extra=drop_move("Greeting_")), True),
        ("missing Dance clip", "site/public/art/quests/nodance.glb", _base_doc(rigged=True, extra=drop_move("Dance_")), True),
        ("missing Battle clip", "site/public/art/quests/nobattle.glb", _base_doc(rigged=True, extra=drop_move("Battle_")), True),
        ("zero-duration Greeting clip", "site/public/art/quests/zeroanim.glb", _base_doc(rigged=True, extra=zero_duration_greet), True),
        ("NaN duration Greeting clip", "site/public/art/quests/nananim.glb", _base_doc(rigged=True, extra=nan_duration_greet), True),
        ("Inf duration Greeting clip", "site/public/art/quests/infanim.glb", _base_doc(rigged=True, extra=inf_duration_greet), True),
        ("string min/max Greeting clip", "site/public/art/quests/stranim.glb", _base_doc(rigged=True, extra=string_duration_greet), True),
        ("non-list animations field", "site/public/art/quests/badanims.glb", _base_doc(rigged=True, extra=non_list_anims), True),
        ("non-Hero duel fighter exempt from movement gate", "site/public/art/characters/ray-sunwalker.glb", _base_doc(rigged=True, extra=drop_all_anims), False),
        ("linken-ocarina missing Battle clip", "site/public/art/characters/linken-ocarina.glb", _base_doc(rigged=True, extra=drop_move("Battle_")), True),
    ]
    errors = []
    with tempfile.TemporaryDirectory() as td:
        for name, rel, blob, want_fail in cases:
            p = os.path.join(td, os.path.basename(rel))
            with open(p, "wb") as f:
                f.write(blob)
            got_fail = bool(check_file(p, rel=rel))
            if got_fail != want_fail:
                errors.append(f"{name}: expected {'finding' if want_fail else 'clean'}, got {'finding' if got_fail else 'clean'}")
    for err in errors:
        print(f"check_glb self-test FAIL: {err}")
    if errors:
        return 1
    print(f"check_glb self-test: pass ({len(cases)} cases)")
    return 0


def discover_glbs():
    if not os.path.isdir(ART_DIR):
        return []
    found = []
    for root, _, files in os.walk(ART_DIR):
        for fn in sorted(files):
            if fn.endswith(".glb"):
                found.append(os.path.join(root, fn))
    return sorted(found)


def main(argv):
    if argv == ["--self-test"]:
        return self_test()
    if any(a.startswith("-") for a in argv):
        print(__doc__)
        return 2
    paths = argv or discover_glbs()
    missing = [p for p in paths if not os.path.isfile(p)]
    if missing:
        print(f"check_glb: missing file(s): {', '.join(missing)}", file=sys.stderr)
        return 2
    if not paths:
        print("check_glb: no GLB files found")
        return 0
    findings = []
    total_bytes = 0
    for p in paths:
        total_bytes += os.path.getsize(p)
        findings.extend(check_file(p))
    if findings:
        for f in findings:
            print(f)
        return 1
    print(f"check_glb: {len(paths)} GLB file(s) clean ({total_bytes:,} bytes total)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
