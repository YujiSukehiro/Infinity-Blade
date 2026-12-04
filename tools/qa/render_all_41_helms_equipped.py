#!/usr/bin/env python3
"""
Cycle 19 Master `7 x 6` All-41-Helmets Equipped-on-Siris Bust/Shoulders Visual Contact Sheet
& Zero-Artifact / Zero-Neck-Gap / Zero-Pauldron-Clip Auditor (`tools/qa/render_all_41_helms_equipped.py`)

Mounts EVERY SINGLE ONE of all 41 helmets in *Ebbsworn* (`hlm_01..31` + `10` seasonal
`hlm_09_a..j` variants = `41 / 41` helmets) onto Siris's headless two-tone 3D armors
(`siris_arm_01..09.glb`, strictly read-only) in `7 cols x 6 rows = 42` high-detail `384 x 384`
(`2688 x 2304` @ `2x SSAA`) bust/gorget/pauldron close-up cells:
  - Cells 01..31: All 31 canonical base IB1 helmets (`hlm_01` *Watch Cap* .. `hlm_31` *Drowned Dome*)
  - Cells 32..41: All 10 seasonal Holiday variants (`hlm_09_a` *Frosted* .. `hlm_09_j` *Yule Lantern*)
  - Cell 42:      `2 x 2` 180-deg Rear Nape & Gorget Seal Verification Quad (`hlm_22`, `hlm_23`, `hlm_26`, `hlm_30`)

Quantitative Gates across all `41` helmets & all `9 x 41 = 369` armor x helmet pairings:
  1. `0` double-helmet / residual head vertices inside `siris_arm_01..09.glb` (`headZoneArmorVerts == 0`
     inside cranium cylinder `r_xz < 0.082m, y > HeadMount.y + 0.060m`).
  2. `0` floating neck gaps (`yMin_local in [-0.0120m, +0.0055m]` across all `41 / 41` helmets).
  3. `0` pauldron clipping (`minPauldronClearanceM >= 0.0040m` across all `369 / 369` pairings).

Outputs:
  - `build/previews/iter19_all_41helms_on_armors_sheet.png`
  - `build/audits/iter_19_all_41helms_on_armors_report.json`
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
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter19_all_41helms_on_armors_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_19_all_41helms_on_armors_report.json"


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
    return np.array([[c, 0.0, s, 0.0], [0.0, 1.0, 0.0, 0.0], [-s, 0.0, c, 0.0], [0.0, 0.0, 0.0, 1.0]], dtype=np.float32)


def select_lore_matched_armor(hid: str, idx: int) -> str:
    """Pairs each of the 41 helmets with a lore-matched two-tone Siris armor (`arm_01..09`)."""
    explicit = {
        "hlm_01": "arm_01", "hlm_02": "arm_02", "hlm_03": "arm_03", "hlm_04": "arm_03",
        "hlm_05": "arm_02", "hlm_06": "arm_05", "hlm_07": "arm_06", "hlm_08": "arm_03",
        "hlm_09": "arm_09", "hlm_10": "arm_06", "hlm_11": "arm_07", "hlm_12": "arm_02",
        "hlm_13": "arm_02", "hlm_14": "arm_07", "hlm_15": "arm_05", "hlm_16": "arm_04",
        "hlm_17": "arm_05", "hlm_18": "arm_05", "hlm_19": "arm_02", "hlm_20": "arm_08",
        "hlm_21": "arm_04", "hlm_22": "arm_05", "hlm_23": "arm_06", "hlm_24": "arm_07",
        "hlm_25": "arm_07", "hlm_26": "arm_04", "hlm_27": "arm_08", "hlm_28": "arm_03",
        "hlm_29": "arm_04", "hlm_30": "arm_08", "hlm_31": "arm_09",
        "hlm_09_a": "arm_08", "hlm_09_b": "arm_04", "hlm_09_c": "arm_05", "hlm_09_d": "arm_02",
        "hlm_09_e": "arm_01", "hlm_09_f": "arm_06", "hlm_09_g": "arm_03", "hlm_09_h": "arm_07",
        "hlm_09_i": "arm_04", "hlm_09_j": "arm_09",
    }
    return explicit.get(hid, f"arm_{(idx % 9) + 1:02d}")


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    base_helms = catalog["helmets"]
    holiday_helms = catalog["holidayHelmVariants"]
    assert len(base_helms) == 31 and len(holiday_helms) == 10

    all_helm_entries = [(h["id"], h["name"], False) for h in base_helms] + [
        (hv["id"], hv["name"], True) for hv in holiday_helms
    ]
    assert len(all_helm_entries) == 41

    # Load all 9 read-only Siris two-tone armors in `Idle_Store_Portrait`
    armor_cache: dict[str, tuple[rprev.LoadedGLBScene, np.ndarray, list[dict], np.ndarray]] = {}
    failures: list[str] = []
    cranium_residual_counts: dict[str, int] = {}
    upright_posture_by_armor: dict[str, dict] = {}
    max_kyphosis_bow_m = 0.0
    max_turtle_neck_z_m = -999.0

    for i in range(1, 10):
        aid = f"arm_{i:02d}"
        asc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"siris_{aid}.glb")
        wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        adcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        averts = np.vstack([dc["v_world"] for dc in adcs])
        m_head = wmats[find_node_index(asc, "HeadMount")]
        h_orig = m_head[:3, 3]

        # Upright Spine & Proud Cervical Posture Gate (`pelvis < spine_01 < spine_02 < spine_03 < neck_01 < head`, 0 hunchback / turtle-neck)
        p_pel = wmats[find_node_index(asc, "pelvis")][:3, 3]
        p_sp1 = wmats[find_node_index(asc, "spine_01")][:3, 3]
        p_sp2 = wmats[find_node_index(asc, "spine_02")][:3, 3]
        p_sp3 = wmats[find_node_index(asc, "spine_03")][:3, 3]
        p_nck = wmats[find_node_index(asc, "neck_01")][:3, 3]
        p_hd = wmats[find_node_index(asc, "head")][:3, 3]

        ys_chain = [float(p[1]) for p in (p_pel, p_sp1, p_sp2, p_sp3, p_nck, p_hd)]
        strict_y_mono = all(ys_chain[k] < ys_chain[k + 1] for k in range(len(ys_chain) - 1))
        neck_above_sp3 = float(p_nck[1] - p_sp3[1])
        head_above_neck = float(p_hd[1] - p_nck[1])

        # Sagittal kyphosis bow: maximum perpendicular distance of spine_01/02/03/neck_01 from pelvis->head chord in YZ plane
        chord_yz = np.array([float(p_hd[1] - p_pel[1]), float(p_hd[2] - p_pel[2])], dtype=np.float64)
        chord_len = float(np.linalg.norm(chord_yz)) + 1e-9
        kyph_bow = 0.0
        for p_mid in (p_sp1, p_sp2, p_sp3, p_nck):
            rel_yz = np.array([float(p_mid[1] - p_pel[1]), float(p_mid[2] - p_pel[2])], dtype=np.float64)
            perp = abs(rel_yz[0] * chord_yz[1] - rel_yz[1] * chord_yz[0]) / chord_len
            kyph_bow = max(kyph_bow, float(perp))
        turtle_z = float(p_hd[2] - p_sp3[2])

        max_kyphosis_bow_m = max(max_kyphosis_bow_m, kyph_bow)
        max_turtle_neck_z_m = max(max_turtle_neck_z_m, turtle_z)
        upright_posture_by_armor[aid] = {
            "strictVerticalMonotonic": strict_y_mono,
            "neckAboveSpine03Meters": round(neck_above_sp3, 4),
            "headAboveNeck01Meters": round(head_above_neck, 4),
            "sagittalKyphosisBowMeters": round(kyph_bow, 4),
            "headForwardOfSpine03ZMeters": round(turtle_z, 4),
        }
        if not strict_y_mono or neck_above_sp3 < 0.045 or head_above_neck < 0.055:
            failures.append(
                f"siris_{aid}.glb: sunken/inverted cervical column (mono={strict_y_mono}, neck-sp3={neck_above_sp3:.3f}m, hd-neck={head_above_neck:.3f}m)"
            )
        if kyph_bow > 0.038 or turtle_z > 0.050:
            failures.append(
                f"siris_{aid}.glb: hunchback/turtle-neck posture (kyphBow={kyph_bow:.4f}m, headForwardZ={turtle_z:.4f}m)"
            )

        # Gate 1: Verify Siris armor is 100% cleanly headless above gorget (`r_xz < 0.082m, y > HeadMount.y + 0.060m`)
        # so NO built-in inner head/helmet ever double-renders or pokes through open visors!
        r_xz = np.hypot(averts[:, 0] - h_orig[0], averts[:, 2] - h_orig[2])
        res_cnt = int(np.count_nonzero((r_xz < 0.082) & (averts[:, 1] > h_orig[1] + 0.060)))
        cranium_residual_counts[aid] = res_cnt
        if res_cnt > 0:
            failures.append(f"siris_{aid}.glb: {res_cnt} residual cranium vertices inside HeadMount volume")

        armor_cache[aid] = (asc, m_head, adcs, averts)

    # Load all 41 helmets & run exhaustive `9 x 41 = 369` neck-gap + pauldron-clearance audit
    helm_cache: dict[str, tuple[list[dict], np.ndarray, int, float]] = {}
    min_pauldron_clear_m = 999.0
    max_y_min_local = -999.0

    for hid, hname, _ in all_helm_entries:
        hsc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{hid}.glb")
        hdcs, _, _ = hsc.collect_posed_drawcalls(None, 0.0)
        hverts = np.vstack([dc["v_world"] for dc in hdcs])
        htris = int(sum(len(dc["faces"]) for dc in hdcs))
        y_min_loc = float(hverts[:, 1].min())
        max_y_min_local = max(max_y_min_local, y_min_loc)

        # Gate 2: Zero floating neck gap (`yMin_local in [-0.012m, +0.0055m]`)
        if y_min_loc > 0.0055 or y_min_loc < -0.0120:
            failures.append(f"{hid} ({hname}): neck gap yMin_local={y_min_loc:.4f}m outside [-0.0120, +0.0055]m")

        # Gate 3: Zero pauldron collision across ALL 9 Siris armors (`369` pairings)
        vh = np.concatenate([hverts, np.ones((len(hverts), 1), dtype=np.float32)], axis=-1)
        for aid, (_, m_head, _, siris_verts) in armor_cache.items():
            h_orig = m_head[:3, 3]
            pauldron_pts = siris_verts[
                (np.abs(siris_verts[:, 0] - h_orig[0]) > 0.145)
                & (siris_verts[:, 1] > h_orig[1] + 0.025)
                & (siris_verts[:, 1] < h_orig[1] + 0.220)
            ]
            hw = (vh @ m_head.T)[:, :3]
            low_lat = hw[(np.abs(hw[:, 0] - h_orig[0]) > 0.135) & (hw[:, 1] < h_orig[1] + 0.045)]
            if len(pauldron_pts) > 0 and len(low_lat) > 0:
                min_d = float(np.linalg.norm(low_lat[:, None, :] - pauldron_pts[None, :, :], axis=-1).min())
                min_pauldron_clear_m = min(min_pauldron_clear_m, min_d)
                if min_d < 0.0040:
                    failures.append(f"{aid}x{hid}: pauldron clip min_d={min_d:.4f}m < 0.0040m")

        helm_cache[hid] = (hdcs, hverts, htris, y_min_loc)

    # Render `7 cols x 6 rows = 42` Bust/Shoulders Close-Up Cells (`384 x 384` @ `2x SSAA` -> `2688 x 2304`)
    csz = 384
    cells: list[np.ndarray] = []
    cell_records: list[dict] = []

    for idx, (hid, hname, is_holiday) in enumerate(all_helm_entries):
        aid = select_lore_matched_armor(hid, idx)
        _, m_head, arm_dcs, arm_verts = armor_cache[aid]
        hdcs, _, htris, y_min_loc = helm_cache[hid]

        hlm_world_dcs = transform_dcs(hdcs, m_head)
        comb_dcs = arm_dcs + hlm_world_dcs

        h_orig = m_head[:3, 3]
        hlm_w_verts = np.vstack([dc["v_world"] for dc in hlm_world_dcs])
        y_lo = float(h_orig[1]) - 0.24  # Bust/chest/pauldrons/gorget up through crown spires!
        y_hi = max(float(hlm_w_verts[:, 1].max()) + 0.035, float(h_orig[1]) + 0.30)
        x_span = max(0.28, float(np.abs(hlm_w_verts[:, 0] - h_orig[0]).max()) + 0.06)
        cmin = np.array([float(h_orig[0]) - x_span, y_lo, float(h_orig[2]) - 0.24], dtype=np.float32)
        cmax = np.array([float(h_orig[0]) + x_span, y_hi, float(h_orig[2]) + 0.24], dtype=np.float32)

        rgba = rprev.render_single_view(comb_dcs, cmin, cmax, csz, csz, yaw_deg=-22.0, pitch_deg=8.0, zoom=1.22, ssaa=2)
        pil_c = Image.fromarray(rgba[..., :3])
        drw = ImageDraw.Draw(pil_c)
        accent = (244, 192, 132) if is_holiday else (242, 224, 168)
        drw.rectangle([0, 0, csz - 1, 34], fill=(12, 16, 25))
        drw.text((6, 4), f"{idx+1:02d}. {hid} | {hname[:18]}", fill=accent)
        drw.text((6, 19), f"on {aid} | yMin={y_min_loc*1000:+.1f}mm [{htris:,}t]", fill=(166, 206, 238))
        arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [62, 76, 98]
        cells.append(arr_c)

        cell_records.append({
            "cellIndex": idx + 1,
            "helmetId": hid,
            "name": hname,
            "armorId": aid,
            "isHolidayVariant": is_holiday,
            "triangles": htris,
            "yMinLocalMeters": round(y_min_loc, 5),
        })

    # Cell 42: `2 x 2` 180-deg Rear Nape & Gorget Seal Verification Quad (`hlm_22`, `hlm_23`, `hlm_26`, `hlm_30`)
    rot180 = make_y_rot_mat4(180.0)
    rear_quads: list[np.ndarray] = []
    qsz = csz // 2
    for rhid, raid in (("hlm_22", "arm_05"), ("hlm_23", "arm_06"), ("hlm_26", "arm_04"), ("hlm_30", "arm_08")):
        _, m_head, arm_dcs, _ = armor_cache[raid]
        hdcs, _, _, _ = helm_cache[rhid]
        comb_r = transform_dcs(arm_dcs + transform_dcs(hdcs, m_head), rot180)
        h_orig_r = (rot180 @ np.array([*m_head[:3, 3], 1.0], dtype=np.float32))[:3]
        cmin_r = np.array([float(h_orig_r[0]) - 0.26, float(h_orig_r[1]) - 0.22, float(h_orig_r[2]) - 0.24], dtype=np.float32)
        cmax_r = np.array([float(h_orig_r[0]) + 0.26, float(h_orig_r[1]) + 0.34, float(h_orig_r[2]) + 0.24], dtype=np.float32)
        q_rgba = rprev.render_single_view(comb_r, cmin_r, cmax_r, qsz, qsz, yaw_deg=14.0, pitch_deg=10.0, zoom=1.22, ssaa=2)
        pq = Image.fromarray(q_rgba[..., :3])
        ImageDraw.Draw(pq).text((4, qsz - 16), f"180 {rhid}/{raid}", fill=(242, 224, 168))
        rear_quads.append(np.asarray(pq, dtype=np.uint8))

    quad_full = np.concatenate([
        np.concatenate(rear_quads[:2], axis=1),
        np.concatenate(rear_quads[2:], axis=1),
    ], axis=0)
    pil_42 = Image.fromarray(quad_full)
    drw42 = ImageDraw.Draw(pil_42)
    drw42.rectangle([0, 0, csz - 1, 34], fill=(12, 16, 25))
    drw42.text((6, 4), "42. 180-deg Rear Nape Seal Quad", fill=(142, 228, 255))
    drw42.text((6, 19), "hlm_22 / 23 / 26 / 30 -> 0 Neck Gaps", fill=(182, 214, 240))
    arr_42 = np.asarray(pil_42, dtype=np.uint8).copy()
    arr_42[0:2, :] = arr_42[-2:, :] = arr_42[:, 0:2] = arr_42[:, -2:] = [82, 148, 188]
    cells.append(arr_42)

    rows = [np.concatenate(cells[r * 7:(r + 1) * 7], axis=1) for r in range(6)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "helmetsRendered": 41,
        "totalGridCells": 42,
        "pairingsAudited": 369,
        "craniumResidualVerticesByArmor": cranium_residual_counts,
        "maxHelmetYMinLocalMeters": round(max_y_min_local, 5),
        "minPauldronClearanceMeters": round(min_pauldron_clear_m, 4) if min_pauldron_clear_m < 900.0 else None,
        "maxSagittalKyphosisBowMeters": round(max_kyphosis_bow_m, 4),
        "maxHeadForwardOfSpine03ZMeters": round(max_turtle_neck_z_m, 4),
        "uprightPostureByArmor": upright_posture_by_armor,
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "cells": cell_records,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_all_41_helms_equipped] Rendered 41/41 helmets (42 cells) + audited 369 pairings in {report['elapsedSec']}s | "
        f"residualCraniumVerts={sum(cranium_residual_counts.values())} | maxYMin={max_y_min_local*1000:+.2f}mm | "
        f"minPauldronClr={report['minPauldronClearanceMeters']}m | Failures={len(failures)}"
    )
    print(f"[render_all_41_helms_equipped] 7x6 Contact Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures[:20]:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
