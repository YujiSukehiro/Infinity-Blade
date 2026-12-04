#!/usr/bin/env python3
"""Install an animated character .glb into the game (docs/CHARACTER_PIPELINE_CONTRACT.md section 7).

    python3 tools/character_contract/install_character.py <animated.glb> [--target foe_NN|hero_arm_NN] [--role foe|hero]
                                                          [--dry-run] [--budget-mib 3.5] [--out-dir DIR]

Steps, stopping at the first failure:
  1. Re-encode every embedded PNG/JPEG image as WebP (the shipped convention: image/webp, texture.source). Identical
     images are stored once. Resolution is kept (a 2048 normal map stays 2048). Colour maps (base colour, emissive)
     are lossy with sharp YUV at the lowest quality whose luma PSNR stays >= 42 dB overall and >= 36 dB in the worst
     128 px tile; data maps (normal, metallic-roughness, occlusion) are lossless, because lossy WebP subsamples the
     channels that carry normal X/Y and roughness / metallic. If the file is still over the budget the tool reports
     it rather than lowering quality. Side-by-side crops (source | WebP, 2x, busiest tile of each image)
     are written to <out-dir>/<name>/ for a visual check, with report.json.
  2. Run tools/character_contract/check_character_glb.mjs on the converted file with the role.
  3. Only if it passes and --dry-run is not given: copy it to public/assets/models/characters/<foe_NN>.glb or
     public/assets/models/equipment/<hero_arm_NN>.glb, check that the enemies_db.js / items_db.js entry points at that
     path (a new fighter id needs a hand-written entry; the tool refuses rather than invent stats), and rebuild the
     asset manifest (tools/build_asset_manifest.py).

--target defaults to the fighter whose enemies_db.js name matches the file name (gaffman_v5_animated.glb -> "Gaffman"
-> foe_02). Hero bodies have no name to match: pass --target hero_arm_NN and --role hero.
Exit code: 0 installed (or dry-run passed), 1 failed the checker or the quality/budget limits, 2 usage error.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import re
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHECKER = ROOT / "tools" / "character_contract" / "check_character_glb.mjs"
ENEMIES_DB = ROOT / "public" / "js" / "data" / "enemies_db.js"
ITEMS_DB = ROOT / "public" / "js" / "data" / "items_db.js"
CHAR_DIR = ROOT / "public" / "assets" / "models" / "characters"
EQUIP_DIR = ROOT / "public" / "assets" / "models" / "equipment"

# Lossy WebP is 4:2:0: it halves the resolution of the colour-difference signal. That is invisible on a colour map
# but bends normals (mean 3 deg, p99 24 deg on the v5 cast at q100) and smears roughness / metallic packed in G / B.
# So: colour maps (baseColor, emissive) lossy with sharp YUV at the lowest quality whose luma stays within the limits;
# data maps (normal, metallicRoughness, occlusion) near-lossless WebP (cwebp -near_lossless 60: full chroma, each value
# moved by at most a couple of levels), checked per pixel, else lossless.
NEAR_LOSSLESS = 60
NORMAL_MAX_DEG = 2.0                # worst normal direction change allowed for a near-lossless normal map
DATA_MAX_ABS = 3                    # worst channel change (0..255) allowed for other data maps
LOSSY_ROLES = {"baseColor", "emissive"}
LUMA_LIMITS = (42.0, 36.0)          # whole-image and worst 128 px tile luma PSNR, dB
QUALITIES = (86, 90, 93, 95, 97)
TILE = 128


# ---- GLB I/O ------------------------------------------------------------------------------------------------------------
def read_glb(path: Path):
    raw = path.read_bytes()
    magic, ver, _ = struct.unpack_from("<III", raw, 0)
    if magic != 0x46546C67 or ver != 2:
        raise ValueError(f"{path}: not a glTF 2.0 binary")
    off, js, bin_ = 12, None, b""
    while off + 8 <= len(raw):
        n, t = struct.unpack_from("<II", raw, off)
        if t == 0x4E4F534A:
            js = json.loads(raw[off + 8: off + 8 + n])
        elif t == 0x004E4942:
            bin_ = raw[off + 8: off + 8 + n]
        off += 8 + n
    if js is None:
        raise ValueError(f"{path}: no JSON chunk")
    return js, bin_


def view_bytes(js, bin_, i):
    bv = js["bufferViews"][i]
    o = bv.get("byteOffset", 0)
    return bin_[o: o + bv["byteLength"]]


def write_glb(js, views: list[bytes], path: Path):
    """Rebuild buffer 0 from `views` (one bytes per bufferView, in order), 4-byte aligned."""
    out = bytearray()
    for i, b in enumerate(views):
        while len(out) % 4:
            out.append(0)
        js["bufferViews"][i]["byteOffset"] = len(out)
        js["bufferViews"][i]["byteLength"] = len(b)
        js["bufferViews"][i]["buffer"] = 0
        out += b
    while len(out) % 4:
        out.append(0)
    js["buffers"] = [{"byteLength": len(out)}]
    j = json.dumps(js, separators=(",", ":")).encode()
    j += b" " * ((4 - len(j) % 4) % 4)
    total = 12 + 8 + len(j) + 8 + len(out)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(j), 0x4E4F534A) + j
                     + struct.pack("<II", len(out), 0x004E4942) + bytes(out))
    return total


# ---- images --------------------------------------------------------------------------------------------------------------
def image_roles(js):
    """image index -> role, from the materials that use it (first role wins in a fixed priority)."""
    tex_src = [t.get("source") for t in js.get("textures", [])]
    roles = {}
    prio = ["normal", "baseColor", "metallicRoughness", "emissive", "other"]
    for m in js.get("materials", []):
        pbr = m.get("pbrMetallicRoughness", {})
        for role, ref in (("baseColor", pbr.get("baseColorTexture")), ("metallicRoughness", pbr.get("metallicRoughnessTexture")),
                          ("normal", m.get("normalTexture")), ("emissive", m.get("emissiveTexture")), ("other", m.get("occlusionTexture"))):
            if ref and ref.get("index") is not None and ref["index"] < len(tex_src):
                src = tex_src[ref["index"]]
                if src is not None and (src not in roles or prio.index(role) < prio.index(roles[src])):
                    roles[src] = role
    return roles


def psnr(a, b):
    import numpy as np  # noqa: PLC0415
    mse = float(np.mean((a.astype(np.float64) - b.astype(np.float64)) ** 2))
    return 99.0 if mse <= 1e-12 else 10 * math.log10(255.0 ** 2 / mse)


def tile_stats(a, b):
    """(worst tile PSNR, (y, x) of the busiest tile in the source)."""
    import numpy as np  # noqa: PLC0415
    h, w = a.shape[:2]
    worst, busiest, best_var = 99.0, (0, 0), -1.0
    for y in range(0, max(1, h - TILE + 1), TILE):
        for x in range(0, max(1, w - TILE + 1), TILE):
            ta, tb = a[y:y + TILE, x:x + TILE], b[y:y + TILE, x:x + TILE]
            worst = min(worst, psnr(ta, tb))
            v = float(np.var(ta))
            if v > best_var:
                best_var, busiest = v, (y, x)
    return worst, busiest


def _webp(src, lossless: bool, q: int, near: int | None = None) -> bytes | None:
    """cwebp when installed (sharp YUV for lossy, near-lossless), else Pillow (no near-lossless: returns None)."""
    if shutil.which("cwebp"):
        with tempfile.TemporaryDirectory() as td:
            i, o = Path(td) / "i.png", Path(td) / "o.webp"
            src.save(i, "PNG")
            if near is not None:
                opts = ["-lossless", "-near_lossless", str(near)]
            else:
                opts = ["-exact", "-lossless", "-z", "9"] if lossless else ["-exact", "-q", str(q), "-sharp_yuv"]
            subprocess.run(["cwebp", "-quiet", "-m", "6", *opts, str(i), "-o", str(o)], check=True)
            return o.read_bytes()
    if near is not None:
        return None
    buf = io.BytesIO()
    src.save(buf, "WEBP", lossless=lossless, quality=100 if lossless else q, method=6, exact=True)
    return buf.getvalue()


def _luma(x):
    return x[..., 0] * 0.2126 + x[..., 1] * 0.7152 + x[..., 2] * 0.0722


def encode_webp(img, role: str):
    """Returns (bytes, info). Data maps lossless; colour maps at the lowest quality meeting LUMA_LIMITS."""
    import numpy as np  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415
    mode = "RGBA" if img.mode in ("RGBA", "LA") or "transparency" in img.info else "RGB"
    src = img.convert(mode)
    a = np.asarray(src)
    tried = []
    if role in LOSSY_ROLES:
        for q in QUALITIES:
            data = _webp(src, False, q)
            b = np.asarray(Image.open(io.BytesIO(data)).convert(mode))
            p_y = psnr(_luma(a.astype(np.float64)), _luma(b.astype(np.float64)))
            p_tile, busy = tile_stats(_luma(a.astype(np.float64)), _luma(b.astype(np.float64)))
            tried.append({"quality": q, "bytes": len(data), "lumaPsnr": round(p_y, 2), "worstTileLumaPsnr": round(p_tile, 2), "rgbPsnr": round(psnr(a, b), 2)})
            if p_y >= LUMA_LIMITS[0] and p_tile >= LUMA_LIMITS[1]:
                return data, {"quality": q, "lossless": False, "lumaPsnr": round(p_y, 2), "worstTileLumaPsnr": round(p_tile, 2), "busiestTile": busy, "tried": tried, "decoded": b}
    if role not in LOSSY_ROLES:
        data = _webp(src, True, 100, near=NEAR_LOSSLESS)
        if data is not None:
            b = np.asarray(Image.open(io.BytesIO(data)).convert(mode))
            max_abs = int(np.abs(a.astype(np.int16) - b.astype(np.int16)).max())
            info = {"quality": 100, "lossless": False, "nearLossless": NEAR_LOSSLESS, "maxAbs": max_abs}
            ok = max_abs <= DATA_MAX_ABS
            if role == "normal":
                def unit(x):
                    v = x[..., :3].astype(np.float64) / 127.5 - 1.0
                    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
                ang = np.degrees(np.arccos(np.clip((unit(a) * unit(b)).sum(-1), -1.0, 1.0)))
                info.update(maxNormalDeg=round(float(ang.max()), 3), meanNormalDeg=round(float(ang.mean()), 3))
                ok = info["maxNormalDeg"] <= NORMAL_MAX_DEG
            tried.append(dict(info, bytes=len(data)))
            if ok:
                _, busy = tile_stats(a, b)
                return data, dict(info, busiestTile=busy, tried=tried, decoded=b)
    data = _webp(src, True, 100)
    b = np.asarray(Image.open(io.BytesIO(data)).convert(mode))
    _, busy = tile_stats(a, b)
    exact = bool(np.array_equal(a, b))
    return data, {"quality": 100, "lossless": True, "bitExact": exact, "busiestTile": busy, "tried": tried, "decoded": b}


def save_crop(src_arr, dec_arr, yx, path: Path):
    import numpy as np  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415
    y, x = yx
    s = min(256, src_arr.shape[0], src_arr.shape[1])
    y, x = min(y, src_arr.shape[0] - s), min(x, src_arr.shape[1] - s)
    pair = np.concatenate([src_arr[y:y + s, x:x + s, :3], np.full((s, 4, 3), 255, np.uint8), dec_arr[y:y + s, x:x + s, :3]], axis=1)
    Image.fromarray(pair).resize((pair.shape[1] * 2, s * 2), Image.NEAREST).save(path, "JPEG", quality=92)


def convert(src: Path, dst: Path, crops_dir: Path, reduce_anim: bool = True, quantize: bool = True) -> dict:
    import numpy as np  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415
    js, bin_ = read_glb(src)
    views = [view_bytes(js, bin_, i) for i in range(len(js.get("bufferViews", [])))]
    roles = image_roles(js)
    report = {"source": str(src), "sourceBytes": src.stat().st_size, "images": []}
    by_hash: dict[str, int] = {}
    remap = {}
    for i, im in enumerate(js.get("images", [])):
        if "bufferView" not in im:
            raise ValueError(f"image {i} is not embedded (uri={im.get('uri')!r}); the contract needs embedded images")
        data = views[im["bufferView"]]
        h = hashlib.sha256(data).hexdigest()
        if h in by_hash:
            remap[i] = by_hash[h]
            report["images"].append({"index": i, "dedupedInto": by_hash[h]})
            continue
        by_hash[h] = i
        role = roles.get(i, "other")
        img = Image.open(io.BytesIO(data))
        img.load()
        entry = {"index": i, "name": im.get("name"), "role": role, "size": list(img.size), "mime": im.get("mimeType"), "srcBytes": len(data)}
        if im.get("mimeType") == "image/webp":
            entry["kept"] = "already WebP"
        else:
            webp, info = encode_webp(img, role)
            src_arr = np.asarray(img.convert("RGBA" if info["decoded"].shape[-1] == 4 else "RGB"))
            crop = crops_dir / f"img{i}_{role}_q{info['quality']}.jpg"
            save_crop(src_arr, info.pop("decoded"), info.pop("busiestTile"), crop)
            views[im["bufferView"]] = webp
            im["mimeType"] = "image/webp"
            entry.update(info, webpBytes=len(webp), crop=str(crop))
        report["images"].append(entry)
    if remap:
        for t in js.get("textures", []):
            if t.get("source") in remap:
                t["source"] = remap[t["source"]]
        keep = [i for i in range(len(js["images"])) if i not in remap]
        new_index = {old: n for n, old in enumerate(keep)}
        for t in js.get("textures", []):
            t["source"] = new_index[t["source"]]
        dropped_views = {js["images"][i]["bufferView"] for i in remap} - {js["images"][i]["bufferView"] for i in keep}
        js["images"] = [js["images"][i] for i in keep]
        view_map, new_views = {}, []
        for vi, b in enumerate(views):
            if vi in dropped_views:
                continue
            view_map[vi] = len(new_views)
            new_views.append(b)
        js["bufferViews"] = [bv for vi, bv in enumerate(js["bufferViews"]) if vi not in dropped_views]
        views = new_views
        for coll in ("accessors", "images"):
            for o in js.get(coll, []):
                if "bufferView" in o:
                    o["bufferView"] = view_map[o["bufferView"]]
        for o in js.get("accessors", []):
            sp = o.get("sparse")
            if sp:
                sp["indices"]["bufferView"] = view_map[sp["indices"]["bufferView"]]
                sp["values"]["bufferView"] = view_map[sp["values"]["bufferView"]]
    if reduce_anim:
        views, report["animation"] = reduce_animations(js, views, quantize_rotations=quantize)
    js.setdefault("asset", {})["generator"] = (js["asset"].get("generator", "") + " + install_character.py webp"
                                               + (" + key reduction" if reduce_anim else "")).strip()
    report["bytes"] = write_glb(js, views, dst)
    return report


# ---- animation key reduction ---------------------------------------------------------------------------------------------
ROT_TOL_DEG = 0.48         # per dropped key, local to its bone; + normalized-SHORT quantisation stays <= 0.5 deg
POS_TOL_M = 0.001          # largest translation change a dropped key may cause (1 mm)
SCALE_TOL = 0.001          # largest scale change a dropped key may cause
_NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
_CT = {5126: ("<f4", 4), 5122: ("<i2", 2), 5120: ("i1", 1), 5123: ("<u2", 2), 5121: ("u1", 1), 5125: ("<u4", 4)}


def read_accessor(js, views, ai):
    import numpy as np  # noqa: PLC0415
    a = js["accessors"][ai]
    dt, size = _CT[a["componentType"]]
    n = _NCOMP[a["type"]]
    bv = js["bufferViews"][a["bufferView"]]
    raw = views[a["bufferView"]]
    stride = bv.get("byteStride") or size * n
    off = a.get("byteOffset", 0)
    if stride == size * n:
        arr = np.frombuffer(raw, dtype=dt, count=a["count"] * n, offset=off).reshape(a["count"], n)
    else:
        arr = np.stack([np.frombuffer(raw, dtype=dt, count=n, offset=off + i * stride) for i in range(a["count"])])
    arr = arr.astype(np.float64)
    if a.get("normalized") and a["componentType"] != 5126:
        arr = np.maximum(arr / {5120: 127, 5121: 255, 5122: 32767, 5123: 65535}[a["componentType"]], -1.0)
    return arr


def _slerp(q0, q1, t):
    import numpy as np  # noqa: PLC0415
    d = float(np.dot(q0, q1))
    if d < 0:
        q1, d = -q1, -d
    if d > 0.9995:
        r = q0 + t * (q1 - q0)
        return r / np.linalg.norm(r)
    th = math.acos(min(1.0, d))
    s0, s1 = math.sin((1 - t) * th), math.sin(t * th)
    return (s0 * q0 + s1 * q1) / math.sin(th)


def _qang_deg(a, b):
    import numpy as np  # noqa: PLC0415
    d = abs(float(np.dot(a, b)) / (np.linalg.norm(a) * np.linalg.norm(b)))
    return math.degrees(2 * math.acos(min(1.0, d)))


def reduce_keys(times, vals, path):
    """Greedy LINEAR key reduction: from each kept key, extend the segment while every skipped key is reproduced
    within tolerance by interpolating the segment's ends. Returns the kept indices (first and last always kept)."""
    n = len(times)
    if n <= 2:
        return list(range(n))
    tol = ROT_TOL_DEG if path == "rotation" else POS_TOL_M if path == "translation" else SCALE_TOL

    def err(i, j, k):
        t = (times[k] - times[i]) / max(1e-9, times[j] - times[i])
        if path == "rotation":
            return _qang_deg(_slerp(vals[i], vals[j], t), vals[k])
        return float(np.linalg.norm(vals[i] + t * (vals[j] - vals[i]) - vals[k]))

    import numpy as np  # noqa: PLC0415
    keep, i = [0], 0
    while i < n - 1:
        j = i + 1
        while j + 1 < n and all(err(i, j + 1, k) <= tol for k in range(i + 1, j + 1)):
            j += 1
        keep.append(j)
        i = j
    return keep


def reduce_animations(js, views, quantize_rotations=True):
    """Drop redundant animation keys (ROT_TOL_DEG / POS_TOL_M / SCALE_TOL per key) and store rotations as normalized
    SHORT (glTF 2.0 core; decoded by three's GLTFLoader and by gltf_loader.js readAnimationOutput). Rewrites the
    animation accessors into fresh buffer views; returns (views, report)."""
    import numpy as np  # noqa: PLC0415
    anims = js.get("animations", [])
    if not anims:
        return views, {"keysBefore": 0, "keysAfter": 0}
    used_elsewhere = set()
    for m in js.get("meshes", []):
        for pr in m.get("primitives", []):
            used_elsewhere.update(pr.get("attributes", {}).values())
            if pr.get("indices") is not None:
                used_elsewhere.add(pr["indices"])
            for tg in pr.get("targets", []):
                used_elsewhere.update(tg.values())
    for sk in js.get("skins", []):
        if sk.get("inverseBindMatrices") is not None:
            used_elsewhere.add(sk["inverseBindMatrices"])
    before = after = 0
    worst = {"rotation": 0.0, "translation": 0.0, "scale": 0.0}
    new_bytes = []          # (accessor dict, bytes)
    input_cache = {}        # bytes of a time array -> accessor index (identical key times shared)
    for an in anims:
        tgt_path = {ch["sampler"]: ch["target"].get("path") for ch in an["channels"]}
        for si, smp in enumerate(an["samplers"]):
            path = tgt_path.get(si)
            if smp.get("interpolation", "LINEAR") != "LINEAR" or path not in ("rotation", "translation", "scale"):
                continue
            if smp["input"] in used_elsewhere or smp["output"] in used_elsewhere:
                continue
            t = read_accessor(js, views, smp["input"])[:, 0]
            v = read_accessor(js, views, smp["output"])
            if path == "rotation":
                v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12)
                for k in range(1, len(v)):          # one hemisphere, so slerp between kept keys takes the same path
                    if np.dot(v[k], v[k - 1]) < 0:
                        v[k] = -v[k]
            keep = reduce_keys(t, v, path)
            before += len(t)
            after += len(keep)
            tk, vk = t[keep].astype("<f4"), v[keep]
            # measured error of the kept set against every original key (after quantisation)
            if path == "rotation" and quantize_rotations:
                qi = np.clip(np.round(vk * 32767), -32767, 32767).astype("<i2")
                vq = np.maximum(qi.astype(np.float64) / 32767, -1.0)
                out_bytes, comp, norm = qi.tobytes(), 5122, True
            else:
                vq = vk.astype("<f4").astype(np.float64)
                out_bytes, comp, norm = vk.astype("<f4").tobytes(), 5126, False
            for k in range(len(t)):
                j = int(np.searchsorted(tk, t[k], side="right"))
                lo, hi = max(0, j - 1), min(len(tk) - 1, j)
                a = 0.0 if hi == lo else (t[k] - tk[lo]) / max(1e-9, tk[hi] - tk[lo])
                if path == "rotation":
                    e = _qang_deg(_slerp(vq[lo], vq[hi], a), v[k])
                else:
                    e = float(np.linalg.norm(vq[lo] + a * (vq[hi] - vq[lo]) - v[k]))
                worst[path] = max(worst[path], e)
            tb = tk.tobytes()
            if tb in input_cache:
                smp["input"] = input_cache[tb]
            else:
                acc = {"componentType": 5126, "count": len(tk), "type": "SCALAR", "min": [float(tk[0])], "max": [float(tk[-1])]}
                new_bytes.append((acc, tb))
                smp["input"] = ("new", len(new_bytes) - 1)
                input_cache[tb] = smp["input"]
            acc = {"componentType": comp, "count": len(tk), "type": "VEC4" if path == "rotation" else "VEC3"}
            if norm:
                acc["normalized"] = True
            new_bytes.append((acc, out_bytes))
            smp["output"] = ("new", len(new_bytes) - 1)
    # append new accessors / views, then drop accessors and views nothing references any more
    base_acc = len(js["accessors"])
    for k, (acc, b) in enumerate(new_bytes):
        acc["bufferView"] = len(views)
        js["bufferViews"].append({"buffer": 0, "byteOffset": 0, "byteLength": len(b)})
        views.append(b)
        js["accessors"].append(acc)
    for an in anims:
        for smp in an["samplers"]:
            for key in ("input", "output"):
                if isinstance(smp[key], tuple):
                    smp[key] = base_acc + smp[key][1]
    used_acc = set(used_elsewhere)
    for an in anims:
        for smp in an["samplers"]:
            used_acc.update((smp["input"], smp["output"]))
    acc_map, new_accs = {}, []
    for i, a in enumerate(js["accessors"]):
        if i in used_acc:
            acc_map[i] = len(new_accs)
            new_accs.append(a)
    js["accessors"] = new_accs
    for m in js.get("meshes", []):
        for pr in m.get("primitives", []):
            pr["attributes"] = {k: acc_map[v] for k, v in pr["attributes"].items()}
            if pr.get("indices") is not None:
                pr["indices"] = acc_map[pr["indices"]]
            if pr.get("targets"):
                pr["targets"] = [{k: acc_map[v] for k, v in tg.items()} for tg in pr["targets"]]
    for sk in js.get("skins", []):
        if sk.get("inverseBindMatrices") is not None:
            sk["inverseBindMatrices"] = acc_map[sk["inverseBindMatrices"]]
    for an in anims:
        for smp in an["samplers"]:
            smp["input"], smp["output"] = acc_map[smp["input"]], acc_map[smp["output"]]
    used_views = {a["bufferView"] for a in js["accessors"] if "bufferView" in a} | {im["bufferView"] for im in js.get("images", []) if "bufferView" in im}
    view_map, nv, nbv = {}, [], []
    for i, b in enumerate(views):
        if i in used_views:
            view_map[i] = len(nv)
            nv.append(b)
            nbv.append(js["bufferViews"][i])
    js["bufferViews"] = nbv
    for coll in ("accessors", "images"):
        for o in js.get(coll, []):
            if "bufferView" in o:
                o["bufferView"] = view_map[o["bufferView"]]
    rep = {"keysBefore": before, "keysAfter": after, "rotTolDeg": ROT_TOL_DEG, "posTolM": POS_TOL_M, "scaleTol": SCALE_TOL,
           "rotationsQuantized": "normalized SHORT" if quantize_rotations else None,
           "worstKeyError": {"rotationDeg": round(worst["rotation"], 4), "translationM": round(worst["translation"], 6), "scale": round(worst["scale"], 6)}}
    return nv, rep


# ---- targets -------------------------------------------------------------------------------------------------------------
def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def fighter_entries():
    """[(id, name, modelPath)] from enemies_db.js (text scan; ids and names are plain string literals there)."""
    txt = ENEMIES_DB.read_text(encoding="utf-8")
    out = []
    for m in re.finditer(r"id:\s*'(foe_\d+)',\s*\n\s*index:\s*\d+,\s*\n\s*name:\s*'([^']+)'", txt):
        mp = re.search(r"modelPath:\s*'([^']+)'", txt[m.end(): m.end() + 1500])
        out.append((m.group(1), m.group(2), mp.group(1) if mp else None))
    return out


def guess_target(glb: Path):
    stem = re.sub(r"_on_.*$", "", glb.stem)               # <clip source>_on_<mesh>_rigged[_skinfix]_animated
    stem = re.sub(r"_v\d+_animated$|_animated$|_rigged$", "", stem)
    for fid, name, mp in fighter_entries():
        if slug(name.split(",")[0]) == stem:
            return fid, name, mp
    return None, None, None


def run_checker(path: Path, role: str) -> dict:
    res = subprocess.run(["node", str(CHECKER), str(path), "--role", role, "--json"], capture_output=True, text=True, cwd=ROOT)
    try:
        return json.loads(res.stdout)[str(path)]
    except (json.JSONDecodeError, KeyError):
        return {"ok": False, "errors": [f"checker did not run: {res.stderr.strip()[-400:]}"], "warnings": [], "info": {}}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("glb", type=Path)
    ap.add_argument("--target")
    ap.add_argument("--role", choices=("foe", "hero"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--budget-mib", type=float, default=3.5, help="target size; >10%% over blocks the install")
    ap.add_argument("--out-dir", type=Path, default=ROOT / "build" / "character_install")
    ap.add_argument("--no-key-reduction", action="store_true", help="keep every animation key (and float rotations)")
    ap.add_argument("--no-quantize", action="store_true", help="reduce keys but keep rotations as floats")
    a = ap.parse_args()
    if not a.glb.is_file():
        print(f"no such file: {a.glb}", file=sys.stderr)
        return 2
    target, tname, tpath = a.target, None, None
    if not target:
        target, tname, tpath = guess_target(a.glb)
    role = a.role or ("hero" if (target or "").startswith("hero_arm_") else "foe")
    name = re.sub(r"\.glb$", "", a.glb.name)
    work = a.out_dir / name
    work.mkdir(parents=True, exist_ok=True)
    for old in work.glob("img*.jpg"):
        old.unlink()
    summary = {"file": str(a.glb), "target": target, "targetName": tname, "role": role, "dryRun": a.dry_run}
    with tempfile.TemporaryDirectory() as td:
        conv = Path(td) / f"{target or name}.glb"
        try:
            rep = convert(a.glb, conv, work, reduce_anim=not a.no_key_reduction, quantize=not a.no_quantize)
        except Exception as exc:  # noqa: BLE001 - reported as a failure of this file
            summary.update(ok=False, stage="convert", errors=[str(exc)])
            (work / "report.json").write_text(json.dumps(summary, indent=1))
            print(f"FAIL  {a.glb.name}: cannot convert: {exc}")
            return 1
        summary["convert"] = rep
        chk = run_checker(conv, role)
        summary["checker"] = {"ok": chk.get("ok"), "errors": chk.get("errors", []), "warnings": chk.get("warnings", []),
                              "nativeClips": chk.get("info", {}).get("nativeClips")}
        errors = []
        budget = int(a.budget_mib * 1048576)
        warnings = []
        if rep["bytes"] > budget:
            img = sum(im.get("webpBytes", 0) for im in rep["images"])
            # the budget is a target (~3.5 MiB): up to 10% over is reported, more than that blocks the install
            (errors if rep["bytes"] > budget * 1.10 else warnings).append(f"{rep['bytes'] / 1048576:.2f} MiB after WebP is over the {a.budget_mib} MiB budget at the quality limits "
                          f"(images {img / 1048576:.2f} MiB, geometry + {len((summary.get('checker') or {}).get('nativeClips') or [])} clips "
                          f"{(rep['bytes'] - img) / 1048576:.2f} MiB)")
        errors += [f"checker: {e}" for e in chk.get("errors", [])]
        if not target:
            errors.append("no --target given and no enemies_db.js name matches the file name")
        dest = None
        if target:
            if role == "hero":
                if not re.fullmatch(r"hero_arm_\d\d", target):
                    errors.append(f"hero target must be hero_arm_NN, got {target}")
                dest = EQUIP_DIR / f"{target}.glb"
                rel = f"assets/models/equipment/{target}.glb"
                if rel not in ITEMS_DB.read_text(encoding="utf-8"):
                    errors.append(f"items_db.js has no armour with modelPath {rel}")
            else:
                ent = {fid: (nm, mp) for fid, nm, mp in fighter_entries()}
                if target not in ent:
                    errors.append(f"enemies_db.js has no entry {target}; add one by hand (rigClass, scale, equipment, combat) first")
                else:
                    tname, tpath = ent[target]
                    dest = ROOT / "public" / tpath
                    summary["targetName"] = tname
        summary["dest"] = str(dest) if dest else None
        summary["errors"] = errors
        summary["warnings"] = warnings
        summary["ok"] = not errors
        mib = rep["bytes"] / 1048576
        print(f"{'PASS' if not errors else 'FAIL'}  {a.glb.name} -> {target or '?'} ({summary.get('targetName') or '-'}, {role}): "
              f"{rep['sourceBytes'] / 1048576:.2f} MiB -> {mib:.2f} MiB")
        for im in rep["images"]:
            if "dedupedInto" in im:
                print(f"      image {im['index']}: identical to image {im['dedupedInto']}, stored once")
            elif "quality" in im:
                qual = (f"lossless{' (bit-exact)' if im.get('bitExact') else ''}" if im["lossless"]
                        else (f"near-lossless {im['nearLossless']}, max change {im['maxAbs']}/255"
                              + (f", normals max {im['maxNormalDeg']} deg (mean {im['meanNormalDeg']})" if "maxNormalDeg" in im else ""))
                        if im.get("nearLossless") else f"q{im['quality']}, luma PSNR {im['lumaPsnr']} dB, worst tile {im['worstTileLumaPsnr']} dB")
                print(f"      image {im['index']} {im['role']:<17} {im['size'][0]}x{im['size'][1]} {im['srcBytes'] // 1024} KiB -> "
                      f"{im['webpBytes'] // 1024} KiB  {qual}")
        for w in warnings:
            print(f"      warning: {w}")
        for e in errors:
            print(f"      error: {e}")
        if not errors and not a.dry_run:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(conv, dest)
            res = subprocess.run([sys.executable, str(ROOT / "tools" / "build_asset_manifest.py")], capture_output=True, text=True, cwd=ROOT)
            summary["manifest"] = (res.stdout or res.stderr).strip().splitlines()[-1:] if (res.stdout or res.stderr).strip() else []
            print(f"      installed {dest.relative_to(ROOT)}; asset manifest rebuilt (exit {res.returncode})")
            if res.returncode != 0:
                summary["ok"] = False
        elif not errors:
            print("      dry run: not installed")
    (work / "report.json").write_text(json.dumps(summary, indent=1, default=str))
    return 0 if summary["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
