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


# ---- weapon declaration (asset.extras.weapons, contract section 5.3) ----------------------------------------------------
def _q_rotate(q, v):
    x, y, z, w = q
    ix, iy, iz, iw = w * v[0] + y * v[2] - z * v[1], w * v[1] + z * v[0] - x * v[2], w * v[2] + x * v[1] - y * v[0], -x * v[0] - y * v[1] - z * v[2]
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]


def find_weapons_json(src: Path) -> Path | None:
    """The forge writes `<animated stem>.weapons.json` next to the animated file (tools/forge_v4/weapon_proxies.py)."""
    cand = src.with_name(src.stem + ".weapons.json")
    return cand if cand.is_file() else None


def weapon_declaration(js, weapons_json: Path | None, spec_length: float | None, mesh: str = "item", disarm: str | None = None) -> dict:
    """Weapon segment(s) in the hand bone's local frame.

    From the forge's weapon capsules when present (the virtual weapon the clips were animated and clearance-checked with):
    per hand, base = start of the longest weapon capsule, tip = the endpoint of that hand's weapon capsules farthest from
    the base, ignoring the butt behind the grip. Without capsules: the socket's +Y from 4 cm up, `spec_length` long
    (the character spec's weapon length, else 1.0 m), the engine's legacy blade convention.
    """
    names = {n.get("name"): i for i, n in enumerate(js.get("nodes", []))}
    segs, source = [], None
    if weapons_json:
        caps = [c for c in json.loads(weapons_json.read_text()).get("capsules", []) if c.get("kind") == "weapon"]
        for side, slot in (("r", "weapon"), ("l", "offhand")):
            mine = [c for c in caps if c.get("bone") == f"hand_{side}" and "butt" not in c.get("name", "")]
            if not mine or f"hand_{side}" not in names:
                continue
            main = max(mine, key=lambda c: math.dist(c["p0"], c["p1"]))
            base = [round(float(x), 5) for x in main["p0"]]
            tip = max((pt for c in mine for pt in (c["p0"], c["p1"])), key=lambda pt: math.dist(pt, base))
            kind = re.sub(r"_(blade|shaft|handle|hook\d*)$", "", main.get("name", "")) or None
            segs.append({"slot": slot, "bone": f"hand_{side}", "base": base, "tip": [round(float(x), 5) for x in tip],
                         "radius": round(float(main.get("radius", 0.03)), 4), "kind": kind, "name": main.get("name")})
        source = weapons_json.name if segs else None
    if not segs and "WeaponMountR" in names and "hand_r" in names:
        nd = js["nodes"][names["WeaponMountR"]]
        t, r = nd.get("translation", [0, 0, 0]), nd.get("rotation", [0, 0, 0, 1])
        L = float(spec_length or 1.0)
        base = [t[i] + v for i, v in enumerate(_q_rotate(r, [0, 0.04, 0]))]
        tip = [t[i] + v for i, v in enumerate(_q_rotate(r, [0, 0.04 + L, 0]))]
        segs.append({"slot": "weapon", "bone": "hand_r", "base": [round(x, 5) for x in base], "tip": [round(x, 5) for x in tip],
                     "radius": 0.03, "kind": None, "name": "socket_default"})
        source = "WeaponMountR +Y" + (f", spec length {L} m" if spec_length else ", default 1.0 m")
    if not segs:
        return {}
    disarm = disarm or ("stagger" if mesh == "baked" else "drop")
    out = {"version": 1, "mesh": mesh, "disarm": disarm, "source": source, "segments": segs}
    shield = shield_declaration(weapons_json, names) if weapons_json else None
    if shield:
        out["shield"] = shield
    return out


def shield_declaration(weapons_json: Path, names: dict) -> dict | None:
    """The shield plane the clips were animated with, from the forge's `kind: "shield"` plate capsules (points on the
    shield face, rigid to one forearm bone): centre = mean of the plates, normal = the plates' least-spread axis turned
    away from the bone's axis (the face looks outward), up = the bone's +Y (toward the hand) projected onto the plane,
    width / height = the plates' spread across / along it. Null when the file has no shield plates."""
    import numpy as np  # noqa: PLC0415
    caps = [c for c in json.loads(weapons_json.read_text()).get("capsules", []) if c.get("kind") == "shield"]
    bones = {c.get("bone") for c in caps}
    if len(caps) < 3 or len(bones) != 1 or next(iter(bones)) not in names:
        return None
    pts = np.array([c["p0"] for c in caps] + [c["p1"] for c in caps], dtype=np.float64)
    ctr = pts.mean(axis=0)
    _, _, vt = np.linalg.svd(pts - ctr)
    n = vt[2] / np.linalg.norm(vt[2])
    off = ctr.copy()
    off[1] = 0.0  # the bone's axis is its +Y: the face looks away from it
    if float(n @ off) < 0:
        n = -n
    up = np.array([0.0, 1.0, 0.0]) - n * n[1]
    if np.linalg.norm(up) < 1e-3:
        return None
    up /= np.linalg.norm(up)
    across = np.cross(up, n)
    rad = max(float(c.get("radius", 0.02)) for c in caps)
    return {"bone": next(iter(bones)), "center": [round(float(x), 5) for x in ctr], "normal": [round(float(x), 5) for x in n],
            "up": [round(float(x), 5) for x in up],
            "width": round(float(np.ptp((pts - ctr) @ across)) + 2 * rad, 4), "height": round(float(np.ptp((pts - ctr) @ up)) + 2 * rad, 4)}


def inject_extras(glb: Path, extras: dict) -> None:
    """Merge keys into asset.extras (weapons, castBody) and rewrite the file."""
    js, bin_ = read_glb(glb)
    views = [view_bytes(js, bin_, i) for i in range(len(js.get("bufferViews", [])))]
    js.setdefault("asset", {}).setdefault("extras", {}).update(extras)
    write_glb(js, views, glb)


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


def downscale(img, role: str, max_px: int):
    """Halve until the longest side is <= max_px (Lanczos); normal maps are re-normalised after filtering."""
    import numpy as np  # noqa: PLC0415
    from PIL import Image  # noqa: PLC0415
    w, h = img.size
    if max(w, h) <= max_px:
        return img
    f = max_px / max(w, h)
    mode = "RGBA" if img.mode in ("RGBA", "LA") else "RGB"
    out = img.convert(mode).resize((max(1, round(w * f)), max(1, round(h * f))), Image.LANCZOS)
    if role == "normal":
        a = np.asarray(out).astype(np.float64)
        v = a[..., :3] / 127.5 - 1.0
        v /= np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-6)
        a[..., :3] = np.clip((v + 1.0) * 127.5, 0, 255)
        out = Image.fromarray(a.round().astype(np.uint8), mode)
    return out


def convert(src: Path, dst: Path, crops_dir: Path, reduce_anim: bool = True, quantize: bool = True, max_px: dict | None = None) -> dict:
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
        cap = (max_px or {}).get(role) or (max_px or {}).get("color" if role in LOSSY_ROLES else "data")
        if cap and max(img.size) > cap:
            img = downscale(img, role, cap)
            entry["downscaledTo"] = list(img.size)
        if im.get("mimeType") == "image/webp" and "downscaledTo" not in entry:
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
    if quantize:
        report["geometry"] = quantize_geometry(js, views)
    if reduce_anim:
        views, report["animation"] = reduce_animations(js, views, quantize_rotations=quantize)
    js.setdefault("asset", {})["generator"] = (js["asset"].get("generator", "") + " + install_character.py webp"
                                               + (" + key reduction" if reduce_anim else "")).strip()
    report["bytes"] = write_glb(js, views, dst)
    return report


# ---- geometry: core-glTF compact accessor types (no extension needed) -------------------------------------------------------
def quantize_geometry(js, views):
    """Lossless / sub-texel storage the glTF 2.0 core spec allows without KHR_mesh_quantization, read by three's GLTFLoader
    and by gltf_loader.js (normalized attributes are decoded to floats at load):
      indices    UNSIGNED_INT -> UNSIGNED_SHORT when every index < 65536 (exact)
      WEIGHTS_0  FLOAT -> normalized UNSIGNED_SHORT, each vertex re-summed to exactly 65535 (error <= 1/65535)
      TEXCOORD_0 FLOAT -> normalized UNSIGNED_SHORT when every UV is inside [0, 1] (error <= 0.5/65535, 0.008 texel at 1K)
    Only accessors that own their buffer view (no interleaving, no sharing) are rewritten, in place."""
    import numpy as np  # noqa: PLC0415
    owners: dict[int, int] = {}
    for a in js.get("accessors", []):
        if "bufferView" in a:
            owners[a["bufferView"]] = owners.get(a["bufferView"], 0) + 1
    done = set()
    rep = {"indicesToU16": 0, "weightsToU16": 0, "uvToU16": 0, "bytesBefore": 0, "bytesAfter": 0, "maxWeightErr": 0.0, "maxUvErr": 0.0}

    def own(ai):
        a = js["accessors"][ai]
        bv = js["bufferViews"][a.get("bufferView", -1)] if "bufferView" in a else None
        return bv is not None and owners.get(a["bufferView"]) == 1 and not bv.get("byteStride") and not a.get("sparse") and ai not in done

    def put(ai, arr, comp, normalized):
        a = js["accessors"][ai]
        b = arr.tobytes()
        rep["bytesBefore"] += len(views[a["bufferView"]])
        rep["bytesAfter"] += len(b)
        views[a["bufferView"]] = b
        js["bufferViews"][a["bufferView"]]["byteLength"] = len(b)
        js["bufferViews"][a["bufferView"]].pop("byteStride", None)
        a["byteOffset"] = 0
        a["componentType"] = comp
        if normalized:
            a["normalized"] = True
        else:
            a.pop("normalized", None)
        if normalized:                      # float min/max no longer describe the stored integers; optional here
            a.pop("min", None)
            a.pop("max", None)
        done.add(ai)

    for m in js.get("meshes", []):
        for pr in m.get("primitives", []):
            ii = pr.get("indices")
            if ii is not None and own(ii) and js["accessors"][ii]["componentType"] == 5125:
                idx = read_accessor(js, views, ii)[:, 0]
                if idx.size and idx.max() < 65536:
                    put(ii, idx.astype("<u2"), 5123, False)
                    rep["indicesToU16"] += 1
            wi = pr.get("attributes", {}).get("WEIGHTS_0")
            if wi is not None and own(wi) and js["accessors"][wi]["componentType"] == 5126:
                w = np.clip(read_accessor(js, views, wi), 0.0, None)
                s = w.sum(axis=1, keepdims=True)
                w = np.where(s > 1e-9, w / np.maximum(s, 1e-9), w)
                q = np.floor(w * 65535 + 0.5).astype(np.int64)
                resid = 65535 - q.sum(axis=1)
                big = q.argmax(axis=1)
                q[np.arange(len(q)), big] += np.where(s[:, 0] > 1e-9, resid, 0)
                q = np.clip(q, 0, 65535)
                rep["maxWeightErr"] = max(rep["maxWeightErr"], float(np.abs(q / 65535 - w).max()))
                put(wi, q.astype("<u2"), 5123, True)
                rep["weightsToU16"] += 1
            ui = pr.get("attributes", {}).get("TEXCOORD_0")
            if ui is not None and own(ui) and js["accessors"][ui]["componentType"] == 5126:
                uv = read_accessor(js, views, ui)
                if uv.size and uv.min() >= 0.0 and uv.max() <= 1.0:
                    q = np.floor(uv * 65535 + 0.5)
                    rep["maxUvErr"] = max(rep["maxUvErr"], float(np.abs(q / 65535 - uv).max()))
                    put(ui, q.astype("<u2"), 5123, True)
                    rep["uvToU16"] += 1
    rep["maxWeightErr"] = round(rep["maxWeightErr"], 7)
    rep["maxUvErr"] = round(rep["maxUvErr"], 8)
    return rep


# ---- animation key reduction ---------------------------------------------------------------------------------------------
ROT_TOL_DEG = 0.25         # per dropped key, local to its bone; + normalized-SHORT quantisation stays <= 0.5 deg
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


JOINT_WORLD_BUDGET_M = 0.0006  # per joint: a dropped rotation key may move the farthest descendant joint at most this far


def _node_reach(js):
    """Per node: rest-pose distance (m, world units) to its farthest descendant, for lever-arm aware rotation tolerance."""
    import numpy as np  # noqa: PLC0415
    nodes = js.get("nodes", [])
    parent = [-1] * len(nodes)
    for i, nd in enumerate(nodes):
        for c in nd.get("children", []):
            parent[c] = i

    def local(nd):
        if "matrix" in nd:
            return np.array(nd["matrix"], dtype=np.float64).reshape(4, 4).T
        x, y, z, w = nd.get("rotation", [0, 0, 0, 1])
        r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        m = np.eye(4)
        m[:3, :3] = r * np.array(nd.get("scale", [1, 1, 1]))
        m[:3, 3] = nd.get("translation", [0, 0, 0])
        return m

    world = [None] * len(nodes)

    def w(i):
        if world[i] is None:
            world[i] = local(nodes[i]) if parent[i] < 0 else w(parent[i]) @ local(nodes[i])
        return world[i]

    pos = [w(i)[:3, 3] for i in range(len(nodes))]
    reach = [0.0] * len(nodes)
    for i in range(len(nodes)):
        p = parent[i]
        while p >= 0:
            reach[p] = max(reach[p], float(np.linalg.norm(pos[i] - pos[p])))
            p = parent[p]
    return reach


def reduce_keys(times, vals, path, tol=None):
    """Greedy LINEAR key reduction: from each kept key, extend the segment while every skipped key is reproduced
    within tolerance by interpolating the segment's ends. Returns the kept indices (first and last always kept)."""
    n = len(times)
    if n <= 2:
        return list(range(n))
    if tol is None:
        tol = ROT_TOL_DEG if path == "rotation" else POS_TOL_M if path == "translation" else SCALE_TOL

    def at(i, j, tk):
        t = (tk - times[i]) / max(1e-9, times[j] - times[i])
        return _slerp(vals[i], vals[j], t) if path == "rotation" else vals[i] + t * (vals[j] - vals[i])

    def diff(a, b):
        return _qang_deg(a, b) if path == "rotation" else float(np.linalg.norm(a - b))

    def seg_ok(i, j):
        # every skipped key, and the midpoint of every original segment (the source curve between its own keys)
        for k in range(i + 1, j + 1):
            if k < j and diff(at(i, j, times[k]), vals[k]) > tol:
                return False
            tm = 0.5 * (times[k - 1] + times[k])
            if diff(at(i, j, tm), at(k - 1, k, tm)) > tol:
                return False
        return True

    import numpy as np  # noqa: PLC0415
    keep, i = [0], 0
    while i < n - 1:
        j = i + 1
        while j + 1 < n and seg_ok(i, j + 1):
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
    # gltf_loader.js derives the arm twist bones from the upper-arm / forearm / hand keys at load (skinFixups rigs), so
    # thinning those keys bends the derived twist curve too: keep every key on the drivers and the twist bones themselves
    names = [nd.get("name", "") for nd in js.get("nodes", [])]
    keep_all_nodes = {i for i, nm in enumerate(names) if re.fullmatch(r"(upperarm|lowerarm|hand)(_twist_01)?_[lr]", nm or "")}
    reach = _node_reach(js)
    before = after = 0
    worst = {"rotation": 0.0, "translation": 0.0, "scale": 0.0}
    new_bytes = []          # (accessor dict, bytes)
    input_cache = {}        # bytes of a time array -> accessor index (identical key times shared)
    for an in anims:
        tgt_path = {ch["sampler"]: ch["target"].get("path") for ch in an["channels"]}
        tgt_node = {ch["sampler"]: ch["target"].get("node") for ch in an["channels"]}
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
            node = tgt_node.get(si)
            tol = None
            if path == "rotation" and node is not None and reach[node] > 1e-6:
                tol = min(ROT_TOL_DEG, math.degrees(JOINT_WORLD_BUDGET_M / reach[node]))
            keep = list(range(len(t))) if node in keep_all_nodes else reduce_keys(t, v, path, tol)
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


POSE_VERIFIER = Path(__file__).with_name("verify_pose_deviation.mjs")
CAST_DIR = ROOT / "public" / "assets" / "models" / "characters" / "cast"


def run_pose_verifier(src: Path, conv: Path) -> dict:
    """Sample every source clip at its keys and midpoints in both files with the game's loader and compare the joints."""
    res = subprocess.run(["node", str(POSE_VERIFIER), str(src), str(conv), "--json"], capture_output=True, text=True, cwd=ROOT)
    try:
        rep = json.loads(res.stdout)
        return {"ok": rep["ok"], "worst": rep["worst"], "tolerance": rep["tolerance"], "missingClips": rep["missingClips"],
                "clips": len(rep["clips"]), "samples": sum(c["samples"] for c in rep["clips"])}
    except (json.JSONDecodeError, KeyError):
        return {"ok": False, "error": f"pose verifier did not run: {res.stderr.strip()[-400:]}"}


def set_cast_model_path(target: str, rel: str) -> bool:
    """Point enemies_db.js entry `target` at its cast body (castModelPath) and keep modelPath as the default (cast bodies are opt-in: ?cast=1) and fallback."""
    txt = ENEMIES_DB.read_text(encoding="utf-8")
    m = re.search(r"id:\s*'" + re.escape(target) + r"',\s*\n", txt)
    if not m:
        return False
    mp = re.compile(r"(\n(\s*)modelPath:\s*'[^']*',)(\n\s*castModelPath:\s*'[^']*',)?")
    mm = mp.search(txt, m.end(), m.end() + 1500)
    if not mm:
        return False
    new = f"{mm.group(1)}\n{mm.group(2)}castModelPath: '{rel}',"
    if mm.group(0) == new:
        return True
    ENEMIES_DB.write_text(txt[: mm.start()] + new + txt[mm.end():], encoding="utf-8")
    return True


HERO_BODY = ROOT / "public" / "js" / "data" / "hero_body.js"


def write_hero_body(rel: str, cast: str, source: str) -> None:
    """public/js/data/hero_body.js: the player character's body (default on; ?hero=0 keeps the per-armour knight bodies)."""
    HERO_BODY.write_text(
        "// Written by tools/character_contract/install_character.py --role hero --target hero (via install_cast.py).\n"
        "// The player character's own body. The game wears it whatever armour is equipped (armour keeps its stats);\n"
        "// ?hero=0 falls back to the per-armour hero_arm_NN bodies, and so does a failed load.\n"
        "export const HERO_CAST_BODY = Object.freeze({\n"
        f"  id: '{cast}',\n  name: '{cast.replace('_', ' ').title()}',\n  modelPath: '{rel}',\n  source: '{source}',\n"
        "  // the body wears its own head and hair: no helmet item is attached; the shield and weapon items still are\n"
        "  wearsHelmet: false,\n});\n", encoding="utf-8")


def run_checker(path: Path, role: str) -> dict:
    res = subprocess.run(["node", str(CHECKER), str(path), "--role", role, "--json"], capture_output=True, text=True, cwd=ROOT)
    try:
        return json.loads(res.stdout)[str(path)]
    except (json.JSONDecodeError, KeyError):
        return {"ok": False, "errors": [f"checker did not run: {res.stderr.strip()[-400:]}"], "warnings": [], "info": {}}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("glb", type=Path)
    ap.add_argument("--target", help="enemies_db id (or comma list of ids sharing one cast body), or hero_arm_NN")
    ap.add_argument("--cast-name", help="file name of the cast body under assets/models/characters/cast/ (default: the first target)")
    ap.add_argument("--role", choices=("foe", "hero"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--budget-mib", type=float, default=3.5, help="target size; >10%% over blocks the install")
    ap.add_argument("--out-dir", type=Path, default=ROOT / "build" / "character_install")
    ap.add_argument("--no-key-reduction", action="store_true", help="keep every animation key (and float rotations)")
    ap.add_argument("--no-quantize", action="store_true", help="reduce keys but keep rotations as floats")
    ap.add_argument("--downscale-to-budget", action="store_true",
                    help="halve textures (data maps first) when over budget; off by default: the 2048 maps are the point of a real cast body")
    ap.add_argument("--weapons-json", type=Path, help="forge weapon capsules (default: <glb stem>.weapons.json next to the glb)")
    ap.add_argument("--weapon-length", type=float, help="weapon length (m) when there are no capsules (the character spec's)")
    ap.add_argument("--weapon-mesh", choices=("item", "baked"), default="item",
                    help="item: the body has no weapon geometry, the game lays the fighter's weapon item along the segment; "
                         "baked: the weapon is part of the body mesh (no item, a disarm staggers)")
    ap.add_argument("--body-kind", choices=("real", "standin"), help="recorded in asset.extras.castBody (install_cast.py sets it)")
    ap.add_argument("--disarm", choices=("drop", "stagger"), help="what a disarm does (default: drop for item, stagger for baked)")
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
            # over budget: halve the metallic-roughness / occlusion maps to 1024 (colour + normal stay 2048), then the normal
            # maps too, then the colour maps
            for step in ({"other": 1024, "metallicRoughness": 1024}, {"data": 1024}, {"data": 1024, "color": 1024}):
                if not a.downscale_to_budget or rep["bytes"] <= int(a.budget_mib * 1048576 * 1.10):
                    break
                rep = convert(a.glb, conv, work, reduce_anim=not a.no_key_reduction, quantize=not a.no_quantize, max_px=step)
                rep["downscaled"] = step
        except Exception as exc:  # noqa: BLE001 - reported as a failure of this file
            summary.update(ok=False, stage="convert", errors=[str(exc)])
            (work / "report.json").write_text(json.dumps(summary, indent=1))
            print(f"FAIL  {a.glb.name}: cannot convert: {exc}")
            return 1
        summary["convert"] = rep
        wj = a.weapons_json or find_weapons_json(a.glb)
        decl = weapon_declaration(read_glb(conv)[0], wj, a.weapon_length, a.weapon_mesh, a.disarm)
        if decl or a.body_kind:
            inject_extras(conv, {**({"weapons": decl} if decl else {}),
                                 **({"castBody": {"kind": a.body_kind, "source": a.glb.name}} if a.body_kind else {})})
            rep["bytes"] = conv.stat().st_size
        summary["weapons"] = decl or None
        shutil.copyfile(conv, work / "converted.glb")
        chk = run_checker(conv, role)
        pose = run_pose_verifier(a.glb, conv) if not a.no_key_reduction else {"ok": True, "skipped": "no key reduction"}
        summary["pose"] = pose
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
        if not pose.get("ok"):
            errors.append(f"pose deviation over tolerance after key reduction: {pose.get('worst') or pose.get('error')}")
        if not target:
            errors.append("no --target given and no enemies_db.js name matches the file name")
        dest = None
        if target:
            if role == "hero" and target == "hero":
                # the player character's own body (public/js/data/hero_body.js), worn whatever armour is equipped
                dest = CAST_DIR / f"{a.cast_name or 'hero'}.glb"
                summary["targetName"] = summary.get("targetName") or (a.cast_name or "hero")
            elif role == "hero":
                if not re.fullmatch(r"hero_arm_\d\d", target):
                    errors.append(f"hero target must be hero_arm_NN or hero, got {target}")
                dest = EQUIP_DIR / f"{target}.glb"
                rel = f"assets/models/equipment/{target}.glb"
                if rel not in ITEMS_DB.read_text(encoding="utf-8"):
                    errors.append(f"items_db.js has no armour with modelPath {rel}")
            else:
                ent = {fid: (nm, mp) for fid, nm, mp in fighter_entries()}
                targets = [t.strip() for t in target.split(",") if t.strip()]
                bad = [t for t in targets if t not in ent]
                if bad:
                    errors.append(f"enemies_db.js has no entry {', '.join(bad)}; add one by hand (rigClass, scale, equipment, combat) first")
                else:
                    # the cast body goes next to the old model, which stays the default (cast bodies load with ?cast=1) and the fallback on a failed load
                    dest = CAST_DIR / f"{a.cast_name or targets[0]}.glb"
                    summary["targets"] = targets
                    summary["targetName"] = " / ".join(ent[t][0] for t in targets)
                    summary["fallbackModelPath"] = {t: ent[t][1] for t in targets}
        summary["dest"] = str(dest) if dest else None
        summary["errors"] = errors
        summary["warnings"] = warnings
        summary["ok"] = not errors
        mib = rep["bytes"] / 1048576
        print(f"{'PASS' if not errors else 'FAIL'}  {a.glb.name} -> {target or '?'} ({summary.get('targetName') or '-'}, {role}): "
              f"{rep['sourceBytes'] / 1048576:.2f} MiB -> {mib:.2f} MiB")
        if rep.get("animation"):
            an = rep["animation"]
            print(f"      animation keys {an.get('keysBefore')} -> {an.get('keysAfter')}"
                  + (f"; loader pose check: worst {pose['worst']['rotDeg']} deg, joint world {pose['worst']['worldPosMm']} mm over {pose['samples']} samples"
                     if pose.get("worst") else ""))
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
            if role == "hero" and target == "hero":
                write_hero_body(dest.relative_to(ROOT / "public").as_posix(), a.cast_name or "hero", a.glb.name)
                print(f"      hero body: {HERO_BODY.relative_to(ROOT)} -> {dest.relative_to(ROOT / 'public').as_posix()}")
            if role == "foe":
                rel = dest.relative_to(ROOT / "public").as_posix()
                for t in summary.get("targets", [target]):
                    if not set_cast_model_path(t, rel):
                        summary["ok"] = False
                        print(f"      error: could not set castModelPath on {t} in enemies_db.js")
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
