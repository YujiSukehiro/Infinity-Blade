#!/usr/bin/env python3
"""
Cycle 11 Macro Inspection Auditor for 8 Signature Shields & 8 Signature Helms
(`tools/qa/render_hero_shields_helms_macro_sheet.py`)

Renders a high-resolution `2048 x 2048` (`4 x 4` grid of `512 x 512` @ `2x SSAA`) macro close-up
studio inspection sheet:
  - Cells 1..8 (8 Signature Shields: `shd_01, 05, 12, 14, 21, 25, 28, 29`):
      Macro `+Z` front heraldry, rim rivets, umbo/wyvern/sunburst relief + `148 x 148` gilded corner
      inset of the `180 deg` `-Z` Rear Interior Rig (quilted leather arm-cushion, hollow brass enarme
      buckle & prong, and cord-wrapped steel grip bar)!
  - Cells 9..16 (8 Signature Helms: `hlm_01, 08, 09_c, 11, 23, 26, 30, 31`):
      Macro visor eye-slit bevels, cheek breath-vents, Gothic coronet / sun-spires / shamrock top-hat +
      `132 x 132` gilded corner inset of the `180 deg` Rear Nape / Occipital Guard!

Outputs:
  - `build/previews/iter11_16_shields_helms_macro_sheet.png`
  - `build/audits/iter_11_16_shields_helms_macro_report.json`
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rprev

EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter11_16_shields_helms_macro_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_11_16_shields_helms_macro_report.json"

SHIELD_SPECS = [
    ("shd_01", "shd_01 | Hatch Cover",   "6 Cambered Oak Planks + Iron Umbo + Quilted Enarmes"),
    ("shd_05", "shd_05 | Osseous",         "42-Deg Ivory Wyvern Skull + 10 Fangs + 3D Rib-Blades"),
    ("shd_12", "shd_12 | Sunstorm",        "8 Pierced Solar Sectors + Cyan Core + Gold Enarmes"),
    ("shd_14", "shd_14 | Bulkhead",        "Riveted Fortress Tower Plate + Riser Straps & Buckle"),
    ("shd_21", "shd_21 | Maximus",         "Imperial Winged Legion Scutum + Brass Buckle Rig"),
    ("shd_25", "shd_25 | Leviathan Scale",    "Horned Dragon Skull + Molten Slits + Bone Enarmes"),
    ("shd_28", "shd_28 | Tempest",         "Sci-Fi Aegis Hex-Projector + Carbon Forearm Rig"),
    ("shd_29", "shd_29 | Drowned Porthole",    "Negative-BL Crimson Hex-Shield + Obsidian Harness"),
]

HELM_SPECS = [
    ("hlm_01",   "hlm_01 | Watch Cap",      "Chamfered Eye-Slit Lips + Cheek Vents + Nape Lames"),
    ("hlm_08",   "hlm_08 | Bollard",     "Open-Slit Crusader Cross + 4-Fleur Gothic Coronet"),
    ("hlm_09_c", "hlm_09_c | Greenweed Holiday",  "Emerald Velvet Top-Hat + Hollow Gold Buckle + Clover"),
    ("hlm_11",   "hlm_11 | Tarred Cowl",       "Swept Obsidian Demon Horns + Violet Optic Slits"),
    ("hlm_23",   "hlm_23 | Lens Hood",      "5 Champagne-Gold Sun Spires + Gold Occipital Lames"),
    ("hlm_26",   "hlm_26 | Keeper's Circlet",      "6-Fleur Gothic Coronet + Ruby Cabochons + Gold Cross"),
    ("hlm_30",   "hlm_30 | Bellman's Dome",   "Zero-Mech Exo-Crest + Cyan HUD + Rear Neural Reactor"),
    ("hlm_31",   "hlm_31 | Drowned Dome",     "Dark-Mech Exo-Crest + Crimson HUD + Rear Reactor Ring"),
]


def transform_dcs(dcs: list[dict], mat4: np.ndarray) -> list[dict]:
    R = mat4[:3, :3].astype(np.float32)
    inv_RT = np.linalg.inv(R).T.astype(np.float32)
    out = []
    for dc in dcs:
        v = dc["v_world"]
        vh = np.concatenate([v, np.ones((v.shape[0], 1), dtype=np.float32)], axis=-1)
        vw = np.ascontiguousarray((vh @ mat4.T)[:, :3], dtype=np.float32)
        nw = dc["n_world"] @ inv_RT.T
        nw /= np.linalg.norm(nw, axis=-1, keepdims=True) + 1e-8
        tw_xyz = dc["t_world"][:, :3] @ R.T
        tw_xyz /= np.linalg.norm(tw_xyz, axis=-1, keepdims=True) + 1e-8
        tw = np.concatenate([tw_xyz, dc["t_world"][:, 3:4]], axis=-1).astype(np.float32)
        out.append({**dc, "v_world": vw, "n_world": np.ascontiguousarray(nw, dtype=np.float32), "t_world": tw})
    return out


def make_y_rot_mat4(deg: float) -> np.ndarray:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([
        [+c, 0.0, +s, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [-s, 0.0, +c, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ], dtype=np.float32)


def compose_macro_cell(
    main_rgba: np.ndarray,
    inset_rgba: np.ndarray,
    inset_size: int,
    inset_caption: str,
    title: str,
    subtitle: str,
) -> np.ndarray:
    pil_c = Image.fromarray(main_rgba[..., :3]).convert("RGBA")
    box_w, box_h = inset_size + 8, inset_size + 22
    ins_box = Image.new("RGBA", (box_w, box_h), (12, 16, 24, 234))
    bdr = ImageDraw.Draw(ins_box)
    bdr.rectangle([0, 0, box_w - 1, box_h - 1], outline=(198, 166, 94, 255), width=2)
    bdr.text((6, inset_size + 5), inset_caption, fill=(244, 222, 166, 255))
    ins_pil = Image.fromarray(inset_rgba).convert("RGBA").resize((inset_size, inset_size), Image.Resampling.LANCZOS)
    ins_box.alpha_composite(ins_pil, (4, 3))
    pil_c.alpha_composite(ins_box, (512 - box_w - 10, 512 - box_h - 10))

    rgb_c = pil_c.convert("RGB")
    drw = ImageDraw.Draw(rgb_c)
    drw.rectangle([0, 0, 511, 36], fill=(13, 17, 25))
    drw.text((8, 4), title, fill=(246, 226, 168))
    drw.text((8, 20), subtitle, fill=(162, 204, 238))
    arr_c = np.asarray(rgb_c, dtype=np.uint8).copy()
    arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [60, 74, 96]
    return arr_c


def main() -> None:
    t0 = time.perf_counter()
    cells: list[np.ndarray] = []
    item_reports: list[dict] = []
    failures: list[str] = []

    rot_180 = make_y_rot_mat4(180.0)

    # 1. Render 8 Signature Shields (`+Z` Macro Front + `180-deg` `-Z` Enarme Buckle/Cushion Inset!)
    for sid, title, sub in SHIELD_SPECS:
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{sid}.glb")
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        roughs = [
            float(m.pbrMetallicRoughness.roughnessFactor if (m.pbrMetallicRoughness and m.pbrMetallicRoughness.roughnessFactor is not None) else 1.0)
            for m in (sc.gltf.materials or [])
        ]
        r_span = round(max(roughs) - min(roughs), 4) if len(roughs) >= 2 else 0.0
        if r_span < 0.50:
            failures.append(f"{sid}: rSpan={r_span:.3f} < 0.50")
        if float(bmin[2]) > -0.025:
            failures.append(f"{sid}: zMin={bmin[2]:.4f}m > -0.025m (missing -Z strap arch)")

        # Macro close-up onto center boss, wyvern skull, or sunburst + rim rivets (`zoom = 1.44`)
        front_rgba = rprev.render_single_view(
            dcs, bmin, bmax, 512, 512, yaw_deg=18.0, pitch_deg=10.0, zoom=1.38, ssaa=2
        )
        # Rotate shield 180 deg around +Y so the `-Z` quilted cushion, hollow brass buckle & grip bar receive full key light!
        rear_dcs = transform_dcs(dcs, rot_180)
        rv_all = np.vstack([dc["v_world"] for dc in rear_dcs])
        # Crop tightly onto the central forearm enarme & buckle rig (`x ∈ [-0.22..0.22], y ∈ [-0.24..0.24]`)!
        rig_min = np.array([-0.21, -0.23, float(rv_all[:, 2].min())], dtype=np.float32)
        rig_max = np.array([+0.21, +0.23, float(rv_all[:, 2].max())], dtype=np.float32)
        rear_rgba = rprev.render_single_view(
            rear_dcs, rig_min, rig_max, 256, 256, yaw_deg=-22.0, pitch_deg=14.0, zoom=1.22, ssaa=2
        )

        cells.append(
            compose_macro_cell(
                front_rgba, rear_rgba, 144, "-Z Enarme & Buckle",
                f"{title} [{tris:,} tris | rSpan={r_span:.2f}]", sub,
            )
        )
        item_reports.append({"id": sid, "kind": "shield", "triangles": tris, "rSpan": r_span, "zMin": round(float(bmin[2]), 4)})

    # 2. Render 8 Signature Helms (Macro Visor Bevels & Crown + `180-deg` Rear Nape/Occipital Inset!)
    for hid, title, sub in HELM_SPECS:
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{hid}.glb")
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        roughs = [
            float(m.pbrMetallicRoughness.roughnessFactor if (m.pbrMetallicRoughness and m.pbrMetallicRoughness.roughnessFactor is not None) else 1.0)
            for m in (sc.gltf.materials or [])
        ]
        r_span = round(max(roughs) - min(roughs), 4) if len(roughs) >= 2 else 0.0
        if r_span < 0.50:
            failures.append(f"{hid}: rSpan={r_span:.3f} < 0.50")

        front_rgba = rprev.render_single_view(
            dcs, bmin, bmax, 512, 512, yaw_deg=20.0, pitch_deg=10.0, zoom=1.34, ssaa=2
        )
        rear_dcs = transform_dcs(dcs, rot_180)
        rv_all = np.vstack([dc["v_world"] for dc in rear_dcs])
        rear_rgba = rprev.render_single_view(
            rear_dcs, rv_all.min(axis=0), rv_all.max(axis=0),
            256, 256, yaw_deg=-18.0, pitch_deg=10.0, zoom=1.22, ssaa=2,
        )

        cells.append(
            compose_macro_cell(
                front_rgba, rear_rgba, 132, "180 Rear Nape/Crest",
                f"{title} [{tris:,} tris | rSpan={r_span:.2f}]", sub,
            )
        )
        item_reports.append({"id": hid, "kind": "helmet", "triangles": tris, "rSpan": r_span, "yMin": round(float(bmin[1]), 4)})

    rows = [np.concatenate(cells[r * 4:(r + 1) * 4], axis=1) for r in range(4)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "itemsAudited": len(item_reports),
        "minRSpan": min(m["rSpan"] for m in item_reports),
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "items": item_reports,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_hero_shields_helms_macro_sheet] Audited {len(item_reports)}/16 shields & helms in {report['elapsedSec']}s | "
        f"minRSpan={report['minRSpan']:.3f} | Failures={len(failures)}"
    )
    print(f"[render_hero_shields_helms_macro_sheet] 4x4 Macro Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
