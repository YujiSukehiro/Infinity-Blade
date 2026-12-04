#!/usr/bin/env python3
"""
Cycle 09 Canonical 9-Set Renn Full-Panoply 9x3 Studio Turntable Auditor
(`tools/qa/render_siris_9armors_turntable.py`)

Renders all 9 Renn Armors (`siris_arm_01..09.glb`, read-only), each equipped with its
canonical lore-matched Helmet (`HeadMount`), Sword (`WeaponMountR`), Shield (`ShieldMountL`),
and Magic Ring (`ring_01_r` finger attachment + high-res corner studio inset) across:
  - Col 1: `Front` (`0 deg` Turntable — Visor, Gorget, Breastplate, Sword Bevels & Runes)
  - Col 2: `3/4 Hero` (`-24 deg` Store Portrait — `gold_03` Benchmark Composition + Ring Inset)
  - Col 3: `Rear Backplate` (`180 deg` Physical Studio Turntable — Helmet Nape/Occipital Lames,
           Backplate Spine Articulation, and Concave `-Z` Shield Interior Straps & Battens)

Outputs:
  - `build/previews/iter09_hero_9armors_turntable.png` (`1536 x 4608`, 9 rows x 3 cols of `512 x 512` @ `2x SSAA`)
  - `build/audits/iter_09_siris_9armors_turntable_report.json`
"""
from __future__ import annotations

import io
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import pygltflib
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rprev

EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter09_hero_9armors_turntable.png"
PREVIEW_ITER15_OUT = WORKSPACE / "build" / "previews" / "iter15_hero_9armors_turntable.png"
PREVIEW_ITER17_OUT = WORKSPACE / "build" / "previews" / "iter17_hero_9armors_turntable.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_09_siris_9armors_turntable_report.json"

# Canonical 9-Panoply Ebbsworn Progression Sets (Armor, Set Title, Helm, Weapon, Shield, Ring)
CANONICAL_PANOPLIES = [
    ("arm_01", "Set 01: Original Gunmetal",   "hlm_01", "wpn_01", "shd_01", "rng_01"),
    ("arm_02", "Set 02: Classical Bronze",    "hlm_12", "wpn_04", "shd_21", "rng_02"),
    ("arm_03", "Set 03: Forged Iron",         "hlm_08", "wpn_10", "shd_02", "rng_06"),
    ("arm_04", "Set 04: Royal Crusader",      "hlm_26", "wpn_09", "shd_14", "rng_12"),
    ("arm_05", "Set 05: Adamantine Master",   "hlm_18", "wpn_45", "shd_10", "rng_14"),
    ("arm_06", "Set 06: Helio Keeper",      "hlm_23", "wpn_43", "shd_12", "rng_20"),
    ("arm_07", "Set 07: Night Leviathan",       "hlm_11", "wpn_44", "shd_25", "rng_17"),
    ("arm_08", "Set 08: Fathom Nine Dress",         "hlm_30", "wpn_53", "shd_28", "rng_21"),
    ("arm_09", "Set 09: Dark Omega (-BL 10)", "hlm_31", "wpn_54", "shd_29", "rng_23"),
]


def find_node_index(scene: rprev.LoadedGLBScene, target_name: str) -> int:
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name == target_name:
            return idx
    stripped = target_name.replace(".", "")
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name and nd.name.replace(".", "") == stripped:
            return idx
    raise KeyError(f"Socket/bone node {target_name!r} not found")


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


def label_and_Composite_cell(
    rgba_arr: np.ndarray,
    title: str,
    subtitle: str,
    ring_inset_rgba: np.ndarray | None = None,
    ring_label: str = "",
) -> np.ndarray:
    pil_c = Image.fromarray(rgba_arr[..., :3]).convert("RGBA")
    if ring_inset_rgba is not None:
        # Composite 108x108 gilded Magic Ring studio inset in bottom-right corner (`gold_03` craft callout)
        ins_sz = 108
        bg_box = Image.new("RGBA", (ins_sz + 8, ins_sz + 22), (14, 18, 28, 228))
        bdr = ImageDraw.Draw(bg_box)
        bdr.rectangle([0, 0, ins_sz + 7, ins_sz + 21], outline=(196, 164, 94, 255), width=2)
        bdr.text((6, ins_sz + 4), ring_label, fill=(242, 220, 164, 255))
        ring_pil = Image.fromarray(ring_inset_rgba).resize((ins_sz, ins_sz), Image.Resampling.LANCZOS)
        bg_box.alpha_composite(ring_pil, (4, 2))
        pil_c.alpha_composite(bg_box, (512 - (ins_sz + 16), 512 - (ins_sz + 30)))

    rgb_c = pil_c.convert("RGB")
    drw = ImageDraw.Draw(rgb_c)
    drw.rectangle([0, 0, 511, 36], fill=(13, 17, 25))
    drw.text((8, 4), title, fill=(246, 226, 168))
    drw.text((8, 20), subtitle, fill=(162, 202, 236))
    arr_c = np.asarray(rgb_c, dtype=np.uint8).copy()
    arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [60, 74, 96]
    return arr_c


def main() -> None:
    t0 = time.perf_counter()

    equip_cache: dict[str, tuple[list[dict], np.ndarray, np.ndarray, int]] = {}
    for _, _, hid, wid, sid, rid in CANONICAL_PANOPLIES:
        for eid in (hid, wid, sid, rid):
            if eid not in equip_cache:
                esc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{eid}.glb")
                edcs, bmin_e, bmax_e = esc.collect_posed_drawcalls(None, 0.0)
                tris_e = int(sum(len(dc["faces"]) for dc in edcs))
                equip_cache[eid] = (edcs, bmin_e, bmax_e, tris_e)

    rows_img: list[np.ndarray] = []
    panoply_reports: list[dict] = []
    failures: list[str] = []

    # Physical turntable rotations so ALL 3 views (`Front 0`, `3/4 Hero 35`, `Rear 180`) receive crisp studio key lighting!
    turntable_views = [
        (0.0,   7.0, 1.24, "Front (0 deg)",         "Visor, Gorget, Breastplate & Two-Tone Trim"),
        (-35.0, 7.0, 1.25, "3/4 Hero (35 deg)",     "gold_03 Panoply + Finger & Inset Magic Ring"),
        (180.0, 8.0, 1.25, "Rear Backplate (180)",  "Helm Nape Guard, Backplate & -Z Shield Straps"),
    ]

    omega_tabard_dark_slit_px = 0
    min_omega_tabard_center_lum = 255.0
    neck_occipital_gap_count = 0

    for arm_id, set_title, hid, wid, sid, rid in CANONICAL_PANOPLIES:
        arm_glb_path = EQUIP_DIR / f"siris_{arm_id}.glb"
        asc = rprev.load_scene_from_path_or_bytes(arm_glb_path)
        wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        arm_dcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        arm_tris = int(sum(len(dc["faces"]) for dc in arm_dcs))

        # Audit two-tone albedo contrast & PBR roughness/metallic dynamic range directly on embedded WebP maps!
        g_m = pygltflib.GLTF2().load(str(arm_glb_path))
        blob_m = g_m.binary_blob()
        bv_alb = g_m.bufferViews[g_m.images[1].bufferView]
        bv_mr = g_m.bufferViews[g_m.images[2].bufferView]
        alb_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_alb.byteOffset:bv_alb.byteOffset + bv_alb.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        mr_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_mr.byteOffset:bv_mr.byteOffset + bv_mr.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        lum_a = 0.2126 * alb_im[:, :, 0] + 0.7152 * alb_im[:, :, 1] + 0.0722 * alb_im[:, :, 2]
        two_tone_lum_contrast = round(float(np.percentile(lum_a, 99.0) - np.percentile(lum_a, 15.0)), 4)
        r_span = float(mr_im[:, :, 1].max() - mr_im[:, :, 1].min())
        m_span = float(mr_im[:, :, 2].max() - mr_im[:, :, 2].min())
        eff_pbr_span = round(max(r_span, m_span), 4)
        if two_tone_lum_contrast < 0.14:
            failures.append(f"siris_{arm_id}: twoToneLumContrast={two_tone_lum_contrast:.4f} < 0.14")
        if eff_pbr_span < 0.30:
            failures.append(f"siris_{arm_id}: effPbrSpan={eff_pbr_span:.4f} < 0.30")

        m_head = wmats[find_node_index(asc, "HeadMount")]
        m_wpn = wmats[find_node_index(asc, "WeaponMountR")]
        m_shd = wmats[find_node_index(asc, "ShieldMountL")]
        m_ring_finger = wmats[find_node_index(asc, "ring_01_r")]

        hdcs, hbmin, hbmax, htris = equip_cache[hid]
        wdcs, _, _, wtris = equip_cache[wid]
        sdcs, sbmin, _, stris = equip_cache[sid]
        rdcs, rbmin, rbmax, rtris = equip_cache[rid]

        # Quantitative Rear/Nape & Interior Rig Sanity Checks:
        # 1) Helmet base seating (`yMin <= +0.0055m`) & rear nape coverage (`z < -0.055, y < 0.055`) -> 0 neck/occipital gaps!
        h_verts = np.vstack([dc["v_world"] for dc in hdcs])
        helm_base_y = round(float(hbmin[1]), 4)
        rear_nape_pts = h_verts[(h_verts[:, 2] < -0.055) & (h_verts[:, 1] < 0.055)]
        if len(rear_nape_pts) == 0 or helm_base_y > 0.0055:
            neck_occipital_gap_count += 1
            failures.append(f"{hid}: neck/occipital gap risk (rear_nape={len(rear_nape_pts)}, helmBaseY={helm_base_y:.4f}m)")

        # 2) Shield `-Z` interior straps must protrude behind `z = -0.025m` so 180-deg Rear view shows physical leather straps!
        if float(sbmin[2]) > -0.025:
            failures.append(f"{sid}: missing -Z interior forearm straps (`zMin={sbmin[2]:.4f}m`)")

        # 3) Cycle 15 `41.8°` Visor-Clearing Diagonal Blade Angle & `HeadMount` Clearance Gate (`>= 0.22m`):
        p_hilt = (m_wpn @ np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32))[:3]
        p_tip = (m_wpn @ np.array([0.0, 1.35, 0.0, 1.0], dtype=np.float32))[:3]
        b_dir = p_tip - p_hilt
        b_len = float(np.linalg.norm(b_dir)) + 1e-8
        b_unit = b_dir / b_len
        blade_elev_deg = round(math.degrees(math.atan2(float(b_unit[1]), math.hypot(float(b_unit[0]), float(b_unit[2])))), 2)
        p_head_center = (m_head @ np.array([0.0, 0.11, 0.02, 1.0], dtype=np.float32))[:3]
        t_proj = max(0.0, min(b_len, float(np.dot(p_head_center - p_hilt, b_unit))))
        closest_blade_pt = p_hilt + t_proj * b_unit
        blade_head_clear_m = round(float(np.linalg.norm(p_head_center - closest_blade_pt)), 4)
        if not (35.0 <= blade_elev_deg <= 50.0):
            failures.append(f"{arm_id}: bladeElevationDeg={blade_elev_deg:.2f} outside [35.0, 50.0]")
        if blade_head_clear_m < 0.22:
            failures.append(f"{arm_id}: bladeHeadClearanceM={blade_head_clear_m:.4f}m < 0.22m")

        # Scale studio ring (`~8cm` diameter) by `0.24x` (`~19mm` true finger scale) onto Renn's right ring finger!
        ring_scale_mat = np.diag([0.24, 0.24, 0.24, 1.0]).astype(np.float32)
        m_ring_world = m_ring_finger @ ring_scale_mat

        wpn_world_dcs = transform_dcs(wdcs, m_wpn)
        shd_world_dcs = transform_dcs(sdcs, m_shd)
        hlm_world_dcs = transform_dcs(hdcs, m_head)
        panoply_dcs = (
            arm_dcs
            + hlm_world_dcs
            + wpn_world_dcs
            + shd_world_dcs
            + transform_dcs(rdcs, m_ring_world)
        )

        # Render transparent studio close-up of the canonical Magic Ring (`rng_*`) for the 3/4 Hero inset
        ring_inset = rprev.render_single_view(
            rdcs, rbmin, rbmax, 216, 216, yaw_deg=28.0, pitch_deg=24.0, zoom=1.18, ssaa=2, transparent_bg=True
        )

        # Frame waist-to-crown & full 41.8° diagonal blade span so sword tip, visor, pauldrons & shield never clip!
        upper_pts = np.vstack(
            [dc["v_world"][dc["v_world"][:, 1] >= 0.68] for dc in arm_dcs if np.any(dc["v_world"][:, 1] >= 0.68)]
            + [dc["v_world"] for dc in (hlm_world_dcs + wpn_world_dcs + shd_world_dcs)]
        )
        u_min, u_max = upper_pts.min(axis=0), upper_pts.max(axis=0)
        x_ext = max(abs(float(u_min[0])), abs(float(u_max[0])), 0.58) + 0.04
        z_ext = max(abs(float(u_min[2])), abs(float(u_max[2])), 0.46) + 0.04
        crop_min = np.array([-x_ext, 0.68, -z_ext], dtype=np.float32)
        crop_max = np.array([+x_ext, max(1.94, float(u_max[1]) + 0.05), +z_ext], dtype=np.float32)

        # On `arm_08` (*Omega Armor*), also render a close-up Front tabard/groin check (`y=0.62..1.02m`) to prove 0 dark slit pixels!
        if arm_id == "arm_08":
            tab_rgba = rprev.render_single_view(
                arm_dcs,
                np.array([-0.22, 0.65, -0.22], dtype=np.float32),
                np.array([+0.22, 0.98, +0.24], dtype=np.float32),
                256, 256, yaw_deg=0.0, pitch_deg=4.0, zoom=1.20, ssaa=2,
            )
            tab_lum = (
                0.2126 * tab_rgba[96:176, 118:138, 0].astype(np.float32)
                + 0.7152 * tab_rgba[96:176, 118:138, 1].astype(np.float32)
                + 0.0722 * tab_rgba[96:176, 118:138, 2].astype(np.float32)
            )
            min_omega_tabard_center_lum = round(float(tab_lum.min()), 2)
            omega_tabard_dark_slit_px = int(np.sum(tab_lum < 65.0))
            if omega_tabard_dark_slit_px > 0:
                failures.append(f"siris_arm_08: {omega_tabard_dark_slit_px} dark groin-tabard slit pixels (min_lum={min_omega_tabard_center_lum})")

        row_cells: list[np.ndarray] = []
        for col_idx, (tt_deg, pitch_deg, zm, view_tag, view_desc) in enumerate(turntable_views):
            rot_dcs = transform_dcs(panoply_dcs, make_y_rot_mat4(tt_deg))
            rgba = rprev.render_single_view(
                rot_dcs, crop_min, crop_max,
                512, 512, yaw_deg=0.0, pitch_deg=pitch_deg, zoom=zm, ssaa=2,
            )
            cell = label_and_Composite_cell(
                rgba,
                f"{set_title} | {view_tag}",
                f"{arm_id}+{hid}+{wid}+{sid} | {blade_elev_deg:.1f}deg clear={blade_head_clear_m:.2f}m",
                ring_inset_rgba=ring_inset if col_idx == 1 else None,
                ring_label=f"Ring: {rid}",
            )
            row_cells.append(cell)

        rows_img.append(np.concatenate(row_cells, axis=1))
        panoply_reports.append({
            "armorId": arm_id,
            "setTitle": set_title,
            "loadout": {"helmet": hid, "weapon": wid, "shield": sid, "ring": rid},
            "bladeElevationDeg": blade_elev_deg,
            "bladeHeadClearanceMeters": blade_head_clear_m,
            "triangles": {
                "armor": arm_tris,
                "helmet": htris,
                "weapon": wtris,
                "shield": stris,
                "ring": rtris,
                "totalEquipped": arm_tris + htris + wtris + stris + rtris,
            },
            "rearNapeVertexCount": int(len(rear_nape_pts)),
            "helmBaseYLocalMeters": helm_base_y,
            "shieldStrapZMinMeters": round(float(sbmin[2]), 4),
            "twoToneLumContrast": two_tone_lum_contrast,
            "effPbrSpan": eff_pbr_span,
        })

    sheet = np.concatenate(rows_img, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    pil_sheet = Image.fromarray(sheet)
    pil_sheet.save(PREVIEW_OUT, format="PNG")
    pil_sheet.save(PREVIEW_ITER15_OUT, format="PNG")
    pil_sheet.save(PREVIEW_ITER17_OUT, format="PNG")

    report = {
        "setsAudited": len(panoply_reports),
        "cellsRendered": len(panoply_reports) * 3,
        "turntableAnglesDeg": [0.0, 35.0, 180.0],
        "neckOccipitalGapCount": neck_occipital_gap_count,
        "omegaTabardDarkSlitPixels": omega_tabard_dark_slit_px,
        "minOmegaTabardCenterLum": min_omega_tabard_center_lum,
        "minTwoToneLumContrast": round(min(p["twoToneLumContrast"] for p in panoply_reports), 4),
        "minEffPbrSpan": round(min(p["effPbrSpan"] for p in panoply_reports), 4),
        "failures": failures,
        "previewPath": str(PREVIEW_ITER17_OUT.relative_to(WORKSPACE)),
        "legacyPreviewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "panoplies": panoply_reports,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_hero_9armors_turntable] Rendered {len(panoply_reports) * 3}/27 cells (9 canonical sets x Front/Hero/Rear) "
        f"in {report['elapsedSec']}s | Failures={len(failures)}"
    )
    print(f"[render_hero_9armors_turntable] 9x3 Turntable Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
