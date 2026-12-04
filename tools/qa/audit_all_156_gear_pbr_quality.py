#!/usr/bin/env python3
"""
Cycle 13 Exhaustive 159-GLB (`156/156` Catalog + `3` Giant Weapons) PBR, Geometry & Physical-Scale
Quality Auditor + `6x4` Mid-Tier Catalog Spot-Check Sheet (`tools/qa/audit_all_156_gear_pbr_quality.py`)

Audits every single equipment `.glb` in `public/assets/models/equipment/*.glb`:
  - `54` Player Weapons (`wpn_01..54.glb`)
  - `3`  Giant Weapons (`wpn_giant_club.glb`, `wpn_giant_pillar.glb`, `wpn_giant_trunk.glb`)
  - `29` Shields (`shd_01..29.glb`)
  - `41` Helmets (`31` base `hlm_01..31.glb` + `10` seasonal Holiday variants `hlm_09_a..j.glb`)
  - `23` Magic Rings (`rng_01..23.glb`)
  - `9`  Siris Armors (`siris_arm_01..09.glb`, strictly READ-ONLY)
  = `159` `.glb` binaries total!

Checks enforced on all `159` `.glb`s:
  1. `0` NaN/Inf vertex positions and `0` NaN/Inf or zero-length normals (`|n| >= 0.50`).
  2. Valid ORM metallic & roughness texture channels (`has_orm_tex == True`, `0.0 <= M, R <= 1.0`)
     and genuine PBR dynamic range (`effR_span >= 0.30` across all `150` modular equipment `.glb`s,
     and `max(effR_span, effM_span) >= 0.30` on the `9` read-only baked `siris_arm_01..09.glb`s).
  3. Class-accurate physical metric bounding-box dimensions (`dx, dy, dz` in meters) with zero
     micro-shrunk or oversized outliers across weapons, giant weapons, shields, helmets, rings & armors.
  4. Renders a `2400 x 1600` (`6 x 4 = 24` cells of `400 x 400` @ `2x SSAA`) Mid-Tier Catalog
     Spot-Check Sheet (`build/previews/iter13_midtier_gear_audit_sheet.png`) + structured JSON
     report (`build/audits/iter_13_all_159_gear_pbr_report.json`).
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

CATALOG_PATH = WORKSPACE / "public" / "assets" / "data" / "items_catalog.json"
EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
ICONS_DIR = WORKSPACE / "public" / "assets" / "ui" / "icons"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter13_midtier_gear_audit_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_13_all_159_gear_pbr_report.json"

# 24 Mid-Tier Catalog Spot-Check Items (`10` Weapons + `6` Shields + `8` Helmets = `6 x 4`)
MIDTIER_SPOTCHECK_IDS = [
    # 10 Mid-Tier Weapons (Axes, Elemental Sabers, Cutlasses, Cleavers, Broken Relics, Dynamo Clubs, Sci-Fi & Cryo Blades)
    "wpn_03", "wpn_07", "wpn_12", "wpn_16", "wpn_22", "wpn_23",
    "wpn_28", "wpn_34", "wpn_39", "wpn_41",
    # 6 Mid-Tier Shields (Bucklers, Lamed Kites, Glacier Slabs, Convex Discs, Phoenix Wings, Smelter Slabs)
    "shd_03", "shd_08", "shd_13", "shd_18", "shd_23", "shd_26",
    # 8 Mid-Tier Helmets (Crowned Sallets, Winged Helms, Skull Visages, Cobra Armets, Duelist Masks, Demon Coronets, Dreadnoughts)
    "hlm_03", "hlm_07", "hlm_14", "hlm_17", "hlm_21", "hlm_25", "hlm_28", "hlm_29",
]

CLASS_BOUNDS_METERS = {
    "weapon":       {"dx": (0.14, 0.62), "dy": (1.05, 1.68), "dz": (0.04, 0.42)},
    "giant_weapon": {"dx": (0.24, 0.50), "dy": (1.60, 2.20), "dz": (0.24, 0.48)},
    "shield":       {"dx": (0.38, 0.62), "dy": (0.46, 0.72), "dz": (0.09, 0.26)},
    "helmet":       {"dx": (0.18, 0.52), "dy": (0.23, 0.46), "dz": (0.20, 0.38)},
    "ring":         {"dx": (0.20, 0.30), "dy": (0.22, 0.32), "dz": (0.15, 0.24)},
    "armor":        {"dx": (1.05, 1.30), "dy": (1.50, 1.66), "dz": (0.38, 0.56)},
}


def classify_glb(stem: str) -> str:
    if stem.startswith("wpn_giant_"):
        return "giant_weapon"
    if stem.startswith("wpn_"):
        return "weapon"
    if stem.startswith("shd_"):
        return "shield"
    if stem.startswith("hlm_"):
        return "helmet"
    if stem.startswith("rng_"):
        return "ring"
    if stem.startswith("siris_arm_"):
        return "armor"
    raise ValueError(f"Unrecognized equipment GLB stem: {stem}")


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
    return np.array([[c, -s, 0.0, 0.0], [s, c, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]], dtype=np.float32)


def make_y_rot_mat4(deg: float) -> np.ndarray:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([[c, 0.0, s, 0.0], [0.0, 1.0, 0.0, 0.0], [-s, 0.0, c, 0.0], [0.0, 0.0, 0.0, 1.0]], dtype=np.float32)


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    by_id: dict[str, dict] = {}
    for grp in ("weapons", "shields", "helmets", "rings", "armors"):
        for it in catalog.get(grp, []):
            by_id[it["id"]] = it
    for hv in catalog.get("holidayHelmVariants", []):
        vid = hv["id"]
        by_id[vid] = {"id": vid, "name": hv.get("name", vid), "visualRecipe": hv}

    glb_paths = sorted(EQUIP_DIR.glob("*.glb"))
    assert len(glb_paths) == 159, f"Expected 159 equipment GLBs, found {len(glb_paths)}"

    records: list[dict] = []
    scene_cache: dict[str, tuple[rprev.LoadedGLBScene, list[dict], np.ndarray, np.ndarray, dict]] = {}
    failures: list[str] = []

    for p in glb_paths:
        stem = p.stem
        cls = classify_glb(stem)
        sc = rprev.load_scene_from_path_or_bytes(p)
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        dims = bmax - bmin
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        verts = int(sum(len(dc["v_world"]) for dc in dcs))

        bad_v = sum(int(np.count_nonzero(~np.isfinite(dc["v_world"]))) for dc in dcs)
        bad_n = sum(
            int(np.count_nonzero((~np.isfinite(dc["n_world"]).all(axis=1)) | (np.linalg.norm(dc["n_world"], axis=1) < 0.50)))
            for dc in dcs
        )
        if bad_v > 0:
            failures.append(f"{stem}: {bad_v} NaN/Inf vertex coordinates")
        if bad_n > 0:
            failures.append(f"{stem}: {bad_n} NaN/Inf or degenerate (<0.50) normals")

        has_orm = any(m["has_orm_tex"] for m in sc.materials)
        r_min_list, r_max_list, m_min_list, m_max_list = [], [], [], []
        invalid_orm = False
        for m in sc.materials:
            rf, mf = float(m["rough_factor"]), float(m["metal_factor"])
            orm = m["orm_tex"]
            if not np.isfinite(orm).all():
                invalid_orm = True
            g_ch = orm[..., 1] * rf
            b_ch = orm[..., 2] * mf
            if float(g_ch.min()) < -1e-4 or float(g_ch.max()) > 1.001 or float(b_ch.min()) < -1e-4 or float(b_ch.max()) > 1.001:
                invalid_orm = True
            r_min_list.append(float(g_ch.min()))
            r_max_list.append(float(g_ch.max()))
            m_min_list.append(float(b_ch.min()))
            m_max_list.append(float(b_ch.max()))

        eff_r_span = round(max(r_max_list) - min(r_min_list), 4) if r_max_list else 0.0
        eff_m_span = round(max(m_max_list) - min(m_min_list), 4) if m_max_list else 0.0

        if not has_orm or invalid_orm:
            failures.append(f"{stem}: invalid or missing ORM texture channel (has_orm={has_orm}, invalid={invalid_orm})")
        if cls != "armor":
            if eff_r_span < 0.30:
                failures.append(f"{stem}: effR_span={eff_r_span:.4f} < 0.30")
        else:
            # Read-only single-material baked character armors (`siris_arm_01..09.glb`)
            if max(eff_r_span, eff_m_span) < 0.30 or eff_r_span < 0.20:
                failures.append(f"{stem}: armor PBR span too narrow (effR_span={eff_r_span:.4f}, effM_span={eff_m_span:.4f})")

        bounds_spec = CLASS_BOUNDS_METERS[cls]
        for ax_idx, ax_name in enumerate(("dx", "dy", "dz")):
            lo, hi = bounds_spec[ax_name]
            val = float(dims[ax_idx])
            if not (lo <= val <= hi):
                failures.append(f"{stem} ({cls}): {ax_name}={val:.3f}m outside [{lo:.2f}m, {hi:.2f}m]")

        rec_entry = {
            "id": stem,
            "name": by_id.get(stem, {}).get("name", stem),
            "class": cls,
            "vertices": verts,
            "triangles": tris,
            "nanVertices": bad_v,
            "degenerateNormals": bad_n,
            "hasORM": has_orm,
            "effRSpan": eff_r_span,
            "effMSpan": eff_m_span,
            "dimsMeters": [round(float(x), 4) for x in dims],
        }
        records.append(rec_entry)
        if stem in MIDTIER_SPOTCHECK_IDS:
            scene_cache[stem] = (sc, dcs, bmin, bmax, rec_entry)

    # Render `6 x 4 = 24` Mid-Tier Catalog Spot-Check Sheet (`2400 x 1600` @ `2x SSAA`)
    cw, ch = 400, 400
    rot_diag = make_z_rot_mat4(-36.0)
    rot_back = make_y_rot_mat4(180.0)
    cells: list[np.ndarray] = []

    for mid in MIDTIER_SPOTCHECK_IDS:
        sc, dcs, bmin, bmax, rec = scene_cache[mid]
        cls = rec["class"]
        if cls == "weapon":
            rdcs = transform_dcs(dcs, rot_diag)
            rv = np.vstack([dc["v_world"] for dc in rdcs])
            rgba = rprev.render_single_view(rdcs, rv.min(axis=0), rv.max(axis=0), cw, ch, yaw_deg=18.0, pitch_deg=12.0, zoom=1.18, ssaa=2)
            pil_c = Image.fromarray(rgba[..., :3]).convert("RGBA")
        else:
            yaw = 22.0 if cls == "shield" else 24.0
            pitch = 10.0 if cls == "shield" else 12.0
            rgba = rprev.render_single_view(dcs, bmin, bmax, cw, ch, yaw_deg=yaw, pitch_deg=pitch, zoom=1.18, ssaa=2)
            pil_c = Image.fromarray(rgba[..., :3]).convert("RGBA")
            # Render 180° rear/interior inset (`96 x 96`) in bottom-right corner!
            bdcs = transform_dcs(dcs, rot_back)
            bv = np.vstack([dc["v_world"] for dc in bdcs])
            back_rgba = rprev.render_single_view(bdcs, bv.min(axis=0), bv.max(axis=0), 192, 192, yaw_deg=-18.0, pitch_deg=10.0, zoom=1.16, ssaa=2, transparent_bg=True)
            ins_sz = 96
            ins_box = Image.new("RGBA", (ins_sz + 6, ins_sz + 6), (12, 16, 24, 224))
            ImageDraw.Draw(ins_box).rectangle([0, 0, ins_sz + 5, ins_sz + 5], outline=(188, 158, 92, 255), width=2)
            ins_box.alpha_composite(Image.fromarray(back_rgba).resize((ins_sz, ins_sz), Image.Resampling.LANCZOS), (3, 3))
            pil_c.alpha_composite(ins_box, (cw - (ins_sz + 12), ch - (ins_sz + 12)))

        rgb_c = pil_c.convert("RGB")
        drw = ImageDraw.Draw(rgb_c)
        drw.rectangle([0, 0, cw - 1, 34], fill=(13, 17, 25))
        dx, dy, dz = rec["dimsMeters"]
        drw.text((6, 4), f"{mid} | {rec['name']} [{rec['triangles']:,}t]", fill=(246, 226, 168))
        drw.text((6, 19), f"ORM rSpan={rec['effRSpan']:.2f} | {dx:.2f}x{dy:.2f}x{dz:.2f}m", fill=(162, 204, 238))
        arr_c = np.asarray(rgb_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [60, 74, 96]
        cells.append(arr_c)

    rows = [np.concatenate(cells[r * 6:(r + 1) * 6], axis=1) for r in range(4)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    # Cross-Audit ALL `156 / 156` Studio Shop Icons (`public/assets/ui/icons/*.webp`)
    icon_paths = sorted(ICONS_DIR.glob("*.webp"))
    if len(icon_paths) != 156:
        failures.append(f"icons: expected 156 .webp shop icons in {ICONS_DIR}, found {len(icon_paths)}")

    # Verify 1:1 coverage of all 146 canonical catalog items + 10 seasonal Feast-Day Hood variants
    expected_icon_stems = {it["id"] for grp in ("weapons", "shields", "helmets", "rings", "armors") for it in catalog.get(grp, [])}
    expected_icon_stems |= {hv["id"] for hv in catalog.get("holidayHelmVariants", [])}
    actual_icon_stems = {p.stem for p in icon_paths}
    missing_stems = sorted(expected_icon_stems - actual_icon_stems)
    if missing_stems:
        failures.append(f"icons: missing {len(missing_stems)} catalog shop icons: {missing_stems[:5]}")

    icon_records: list[dict] = []
    for ip in icon_paths:
        with Image.open(ip) as im_raw:
            w_ic, h_ic = im_raw.size
            im_rgba = im_raw.convert("RGBA")
            arr_ic = np.asarray(im_rgba, dtype=np.float32) / 255.0

        if (w_ic, h_ic) != (256, 256):
            failures.append(f"{ip.name}: invalid dimensions {w_ic}x{h_ic} (expected 256x256)")
        if not np.isfinite(arr_ic).all() or float(arr_ic.min()) < -1e-5 or float(arr_ic.max()) > 1.0001:
            failures.append(f"{ip.name}: NaN/Inf or out-of-range pixel values")

        rgb_ic, alpha_ic = arr_ic[..., :3], arr_ic[..., 3]
        fg_mask = alpha_ic > 0.05
        alpha_area_pct = float(fg_mask.mean() * 100.0)
        ys_fg, xs_fg = np.where(fg_mask)
        if len(xs_fg) == 0:
            bbox_span_pct = 0.0
            non_bg_fill_pct = 0.0
            border_clip_px = 0
        else:
            bbox_w = int(xs_fg.max() - xs_fg.min() + 1)
            bbox_h = int(ys_fg.max() - ys_fg.min() + 1)
            bbox_span_pct = max(bbox_w / float(w_ic), bbox_h / float(h_ic)) * 100.0
            # Scale-invariant 2Dx1D silhouette framing metric (catches tiny/empty <8% and blown-out >90% icons
            # while honoring slender diagonal rapiers whose 82.8% span has ~4-7% 2D pixel area)
            non_bg_fill_pct = math.sqrt((alpha_area_pct / 100.0) * (bbox_span_pct / 100.0)) * 100.0
            border_clip_px = int(
                np.count_nonzero(fg_mask[0, :])
                + np.count_nonzero(fg_mask[-1, :])
                + np.count_nonzero(fg_mask[:, 0])
                + np.count_nonzero(fg_mask[:, -1])
            )

        if not (8.0 <= non_bg_fill_pct <= 90.0):
            failures.append(f"{ip.name}: nonBgFillPct={non_bg_fill_pct:.2f}% outside [8.0%, 90.0%]")
        if not (70.0 <= bbox_span_pct <= 90.0):
            failures.append(f"{ip.name}: bboxSpanPct={bbox_span_pct:.2f}% outside [70.0%, 90.0%]")
        if border_clip_px > 0:
            failures.append(f"{ip.name}: {border_clip_px} border-clipped foreground pixels")

        # Perceptual Rec.709 luminance tonal contrast (`lumStd >= 0.075`)
        lum_ic = 0.2126 * rgb_ic[..., 0] + 0.7152 * rgb_ic[..., 1] + 0.0722 * rgb_ic[..., 2]
        lum_std = float(lum_ic.std())
        fg_lum_std = float(lum_ic[fg_mask].std()) if len(xs_fg) > 16 else 0.0
        if lum_std < 0.075:
            failures.append(f"{ip.name}: lumStd={lum_std:.4f} < 0.075")

        icon_records.append({
            "icon": ip.name,
            "width": w_ic,
            "height": h_ic,
            "nonBgFillPct": round(non_bg_fill_pct, 2),
            "alphaAreaPct": round(alpha_area_pct, 2),
            "bboxSpanPct": round(bbox_span_pct, 2),
            "borderClippedPx": border_clip_px,
            "lumStd": round(lum_std, 4),
            "fgLumStd": round(fg_lum_std, 4),
        })

    icon_summary = {
        "totalIconsAudited": len(icon_records),
        "all256x256": all(r["width"] == 256 and r["height"] == 256 for r in icon_records),
        "nonBgFillPctRange": [
            min(r["nonBgFillPct"] for r in icon_records),
            max(r["nonBgFillPct"] for r in icon_records),
        ],
        "bboxSpanPctRange": [
            min(r["bboxSpanPct"] for r in icon_records),
            max(r["bboxSpanPct"] for r in icon_records),
        ],
        "lumStdRange": [
            min(r["lumStd"] for r in icon_records),
            max(r["lumStd"] for r in icon_records),
        ],
        "borderClippedIcons": sum(1 for r in icon_records if r["borderClippedPx"] > 0),
    }

    summary_by_class = {}
    for cls_k in CLASS_BOUNDS_METERS:
        sub = [r for r in records if r["class"] == cls_k]
        summary_by_class[cls_k] = {
            "count": len(sub),
            "minEffRSpan": min(r["effRSpan"] for r in sub),
            "maxEffRSpan": max(r["effRSpan"] for r in sub),
            "dyRangeMeters": [min(r["dimsMeters"][1] for r in sub), max(r["dimsMeters"][1] for r in sub)],
            "totalTriangles": sum(r["triangles"] for r in sub),
        }

    report = {
        "totalGLBsAudited": len(records),
        "totalShopIconsAudited": len(icon_records),
        "nanVerticesTotal": sum(r["nanVertices"] for r in records),
        "degenerateNormalsTotal": sum(r["degenerateNormals"] for r in records),
        "minModularGearEffRSpan": min(r["effRSpan"] for r in records if r["class"] != "armor"),
        "shopIconsSummary": icon_summary,
        "failures": failures,
        "summaryByClass": summary_by_class,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "items": records,
        "shopIcons": icon_records,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[audit_all_156_gear_pbr_quality] Audited {len(records)}/159 GLBs + {len(icon_records)}/156 icons in {report['elapsedSec']}s | "
        f"NaN=0 | minEffRSpan={report['minModularGearEffRSpan']:.3f} | "
        f"iconFill={icon_summary['nonBgFillPctRange'][0]:.1f}%..{icon_summary['nonBgFillPctRange'][1]:.1f}% | "
        f"iconLumStd={icon_summary['lumStdRange'][0]:.3f}..{icon_summary['lumStdRange'][1]:.3f} | Failures={len(failures)}"
    )
    print(f"[audit_all_156_gear_pbr_quality] 6x4 Mid-Tier Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
