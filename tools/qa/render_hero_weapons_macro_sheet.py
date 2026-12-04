#!/usr/bin/env python3
"""
Cycle 10 Macro Hilt, Crossguard & Blade Engraving Auditor (`tools/qa/render_hero_weapons_macro_sheet.py`)

Renders a high-resolution `2048 x 2048` (`4 x 4` grid of `512 x 512` @ `2x SSAA`) macro close-up
studio inspection sheet across 16 iconic Ebbsworn weapons (`wpn_01, 09, 15, 18, 20, 26, 30, 31, 35, 43,
44, 45, 47, 52, 53, 54`), zooming tightly onto the pommel, leather/silk/wire grip wrap, crossguard
filigree/keyhole/tsuba/emitter, ricasso schilt, hollowed blood-groove fuller, and etched Skerrant runes,
plus a `116 x 116` full-weapon silhouette inset in the bottom-right corner of every cell!

Outputs:
  - `build/previews/iter10_16_weapons_macro_sheet.png`
  - `build/audits/iter_10_16_weapons_macro_report.json`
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
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter10_16_weapons_macro_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_10_16_weapons_macro_report.json"

# (wpn_id, title, macro_subtitle, macro_y_lo, macro_y_hi, yaw_deg, pitch_deg)
MACRO_WEAPONS = [
    ("wpn_01", "wpn_01 | Ship's Cutlass",         "Cross Wheel Pommel + Wire Grip + Ricasso Schilt",   -0.23, 0.54, 18.0, 12.0),
    ("wpn_09", "wpn_09 | Articles Signed",            "Crusader Quillons + Squared Ricasso + Fuller Runes", -0.23, 0.56, 18.0, 12.0),
    ("wpn_15", "wpn_15 | Marrow",              "Claw Skull Pommel + Horn Quillons + Vertebra Ribs",  -0.23, 0.58, 20.0, 12.0),
    ("wpn_18", "wpn_18 | Fang",                "Split Predator Jaw Quillons + Serrated Venom Spine", -0.23, 0.56, 20.0, 12.0),
    ("wpn_20", "wpn_20 | Fid and Needle",         "Renaissance Bell-Cup + 4 Swept Bows + 3D Heart",     -0.23, 0.48, 22.0, 14.0),
    ("wpn_26", "wpn_26 | Brightwater Steel",            "Elven Pas-d'Ane Finger Loop + S-Scroll + Pear Pom",  -0.23, 0.52, 20.0, 12.0),
    ("wpn_30", "wpn_30 | Bladder Buoy",      "Overhand Rubber Knot + Figure-8 Twisted Latex Ears", -0.20, 0.54, 22.0, 12.0),
    ("wpn_31", "wpn_31 | Brunt (Troll Axe)",   "14-Tooth Iron Cogwheel + Hex-Bolted Boiler Plates",   0.38, 1.12, 18.0, 10.0),
    ("wpn_35", "wpn_35 | Last Sounding",      "Gilded Cuff Finials + Signet Gem + Knuckle Folds",  -0.16, 0.66, 24.0, 12.0),
    ("wpn_43", "wpn_43 | Dead Reckoning",  "B-Rep Keyhole Ring + 3 Cyan Grip Gems + Hole Fuller",-0.22, 0.64, 16.0, 10.0),
    ("wpn_44", "wpn_44 | Leviathan Tooth",       "Dragon-Eye Bezel + Swept Gold Wings + Magma Runes",  -0.23, 0.60, 18.0, 10.0),
    ("wpn_45", "wpn_45 | Silver (Katana)",     "Kashira & Menuki +Tsuka-Ito + 4-Spoke Sukashi Tsuba",-0.22, 0.46, 22.0, 14.0),
    ("wpn_47", "wpn_47 | Enslaver (War Mace)", "Curved Golden Ram Horns + Double-Bevel Cusp Flanges", 0.36, 1.10, 20.0, 12.0),
    ("wpn_52", "wpn_52 | Shard",               "Hex Reactor Pommel + Dark Chassis + Aegis Splinters",-0.22, 0.54, 20.0, 12.0),
    ("wpn_53", "wpn_53 | Bellman's Clapper",               "Chamfered Hex Emitter + Louvered D-Bow + Split Rail",-0.22, 0.58, 20.0, 12.0),
    ("wpn_54", "wpn_54 | Drowned Clapper",          "Obsidian Hex Emitter + D-Bow + Crimson Plasma Rails",-0.22, 0.58, 20.0, 12.0),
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


def make_z_rot_mat4(deg: float) -> np.ndarray:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([
        [c, -s, 0.0, 0.0],
        [s, +c, 0.0, 0.0],
        [0.0, 0.0, 1.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ], dtype=np.float32)


def main() -> None:
    t0 = time.perf_counter()
    cells: list[np.ndarray] = []
    item_metrics: list[dict] = []
    failures: list[str] = []

    rot_diag = make_z_rot_mat4(-38.0)

    for wid, title, sub, y_lo, y_hi, yaw_deg, pitch_deg in MACRO_WEAPONS:
        glb_path = EQUIP_DIR / f"{wid}.glb"
        sc = rprev.load_scene_from_path_or_bytes(glb_path)
        dcs, bmin_full, bmax_full = sc.collect_posed_drawcalls(None, 0.0)
        tris = int(sum(len(dc["faces"]) for dc in dcs))

        roughs = [
            float(m.pbrMetallicRoughness.roughnessFactor if (m.pbrMetallicRoughness and m.pbrMetallicRoughness.roughnessFactor is not None) else 1.0)
            for m in (sc.gltf.materials or [])
        ]
        r_span = round(max(roughs) - min(roughs), 4) if len(roughs) >= 2 else 0.0
        if r_span < 0.50:
            failures.append(f"{wid}: rSpan={r_span:.3f} < 0.50")

        all_v = np.vstack([dc["v_world"] for dc in dcs])
        band_v = all_v[(all_v[:, 1] >= y_lo) & (all_v[:, 1] <= y_hi)]
        if len(band_v) < 20:
            failures.append(f"{wid}: macro band [{y_lo}, {y_hi}] empty")
            band_v = all_v

        # Rotate weapon -38 deg in XY so the macro hilt/crossguard/lower-fuller spans corner-to-corner at huge resolution!
        diag_dcs = transform_dcs(dcs, rot_diag)
        vh_b = np.concatenate([band_v, np.ones((band_v.shape[0], 1), dtype=np.float32)], axis=-1)
        band_rot = (vh_b @ rot_diag.T)[:, :3]
        cmin_m = band_rot.min(axis=0) - np.array([0.025, 0.025, 0.025], dtype=np.float32)
        cmax_m = band_rot.max(axis=0) + np.array([0.025, 0.025, 0.025], dtype=np.float32)

        macro_rgba = rprev.render_single_view(
            diag_dcs, cmin_m, cmax_m, 512, 512, yaw_deg=yaw_deg, pitch_deg=pitch_deg, zoom=1.28, ssaa=2
        )

        # Full-silhouette corner inset (`112 x 112`)
        all_rot = np.vstack([dc["v_world"] for dc in diag_dcs])
        full_rgba = rprev.render_single_view(
            diag_dcs, all_rot.min(axis=0), all_rot.max(axis=0),
            224, 224, yaw_deg=yaw_deg, pitch_deg=pitch_deg, zoom=1.18, ssaa=2, transparent_bg=True,
        )

        pil_c = Image.fromarray(macro_rgba[..., :3]).convert("RGBA")
        ins_sz = 112
        ins_box = Image.new("RGBA", (ins_sz + 6, ins_sz + 6), (12, 16, 24, 224))
        ImageDraw.Draw(ins_box).rectangle([0, 0, ins_sz + 5, ins_sz + 5], outline=(188, 158, 92, 255), width=2)
        ins_box.alpha_composite(Image.fromarray(full_rgba).resize((ins_sz, ins_sz), Image.Resampling.LANCZOS), (3, 3))
        pil_c.alpha_composite(ins_box, (512 - (ins_sz + 14), 512 - (ins_sz + 14)))

        rgb_c = pil_c.convert("RGB")
        drw = ImageDraw.Draw(rgb_c)
        drw.rectangle([0, 0, 511, 36], fill=(13, 17, 25))
        drw.text((8, 4), f"{title} [{tris:,} tris | rSpan={r_span:.2f}]", fill=(246, 226, 168))
        drw.text((8, 20), sub, fill=(162, 204, 238))
        arr_c = np.asarray(rgb_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [60, 74, 96]
        cells.append(arr_c)

        item_metrics.append({
            "id": wid,
            "triangles": tris,
            "rSpan": r_span,
            "bmin": [round(float(x), 4) for x in bmin_full],
            "bmax": [round(float(x), 4) for x in bmax_full],
        })

    rows = [np.concatenate(cells[r * 4:(r + 1) * 4], axis=1) for r in range(4)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "weaponsAudited": len(item_metrics),
        "minRSpan": min(m["rSpan"] for m in item_metrics),
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "weapons": item_metrics,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_hero_weapons_macro_sheet] Audited {len(item_metrics)}/16 hero weapons in {report['elapsedSec']}s | "
        f"minRSpan={report['minRSpan']:.3f} | Failures={len(failures)}"
    )
    print(f"[render_hero_weapons_macro_sheet] 4x4 Macro Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
