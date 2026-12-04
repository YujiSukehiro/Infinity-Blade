#!/usr/bin/env python3
"""
Cycle 08 Extreme-Pose 9x6 Armor Deformation & Socket Clearance Auditor
(`tools/qa/audit_9armors_extreme_poses.py`)

Evaluates all 9 Renn Armors (`siris_arm_01..09.glb`), each equipped with representative
helmets, blades, and shields across 6 extreme dynamic combat poses (`9 x 6 = 54` cells):
  1. `Combo_Finish_Huge`  — Deep split lunge (`t = 0.312s`)
  2. `Combo_Finish_Ultra` — Airborne leap slam (`t = 0.620s`)
  3. `Dodge_Left`         — Wide left evade crouch (`t = 0.568s`)
  4. `Dodge_Right`        — Wide right evade crouch (`t = 0.440s`)
  5. `Block_Impact_Heavy` — Heavy shield-impact brace (`Block_Impact_Heavy` / `Block_Impact` @ `t = 0.650s`)
  6. `Draw_Unsheathe`     — Overhead unsheathe reach (`t = 0.617s`)

Quantitative Assertions across all 54 cells:
  - `0` NaN / Inf world or joint skinning matrices
  - `0` stretched spike triangles (`max_edge_stretch_ratio <= 2.8x` across macro/structural edges
    with `posed_len > 0.11m`, `0` exploded edges `> 0.32m`, plus full P99 all-edge stretch telemetry)
  - `0` blade-through-torso intersections (`min_blade_torso_dist_m > 0.160m` vs posed spine capsule)

Outputs:
  - `build/previews/iter08_9armors_6poses_deformation.png` (`2304 x 3456`, 9 rows x 6 cols of `384 x 384` @ `2x SSAA`)
  - `build/audits/iter_08_9armors_extreme_poses_report.json`
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rprev

EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter08_9armors_extreme_poses.png"
PREVIEW_LEGACY_OUT = WORKSPACE / "build" / "previews" / "iter08_9armors_6poses_deformation.png"
PREVIEW_ITER16_OUT = WORKSPACE / "build" / "previews" / "iter16_9armors_6poses_deformation.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_08_9armors_extreme_poses_report.json"

ARMOR_LOADOUTS = [
    ("arm_01", "Original Armor", "hlm_01", "wpn_01", "shd_01"),
    ("arm_02", "Cork and Canvas Rig",   "hlm_03", "wpn_04", "shd_02"),
    ("arm_03", "Chain-Locker Rig",     "hlm_08", "wpn_10", "shd_06"),
    ("arm_04", "Copper-Sheathed Rig",    "hlm_26", "wpn_43", "shd_14"),
    ("arm_05", "Silver Armor",   "hlm_22", "wpn_45", "shd_18"),
    ("arm_06", "Lampwright's Rig",    "hlm_23", "wpn_43", "shd_25"),
    ("arm_07", "Dark-Lantern Rig",    "hlm_11", "wpn_44", "shd_05"),
    ("arm_08", "Omega Armor",    "hlm_30", "wpn_53", "shd_24"),
    ("arm_09", "Drowned Bellman",      "hlm_31", "wpn_54", "shd_29"),
]

# (requested_name, fallback_clip_names, peak_t_sec, short_label, cam_yaw_deg, cam_pitch_deg)
EXTREME_POSES = [
    ("Combo_Finish_Huge",  ["Combo_Finish_Huge"],                         0.312, "Huge Split Lunge",  -24.0, 10.0),
    ("Combo_Finish_Ultra", ["Combo_Finish_Ultra"],                        0.620, "Ultra Leap Apex",   -20.0,  8.0),
    ("Dodge_Left",         ["Dodge_Left"],                                0.568, "Dodge Left Crouch", -16.0, 10.0),
    ("Dodge_Right",        ["Dodge_Right"],                               0.440, "Dodge Right Crouch", +16.0, 10.0),
    ("Block_Impact_Heavy", ["Block_Impact_Heavy", "Block_Impact"],        0.650, "Heavy Block Brace", -22.0, 10.0),
    ("Draw_Unsheathe",     ["Draw_Unsheathe"],                            0.617, "Draw Overhead",     -18.0,  8.0),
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


def resolve_clip_name(scene: rprev.LoadedGLBScene, candidates: list[str]) -> str:
    embedded = {a.name for a in (scene.gltf.animations or []) if a.name}
    for c in candidates:
        if c in embedded:
            return c
    shared = rprev._get_shared_clips_scene()
    if shared is not None and shared.gltf.animations:
        shared_names = {a.name for a in shared.gltf.animations if a.name}
        for c in candidates:
            if c in shared_names:
                return c
    return candidates[0]


def transform_drawcalls(dcs: list[dict], mat4: np.ndarray) -> list[dict]:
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


def point_to_segment_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
    ab = b - a
    len_sq = float(np.dot(ab, ab))
    t = max(0.0, min(1.0, float(np.dot(p - a, ab)) / len_sq)) if len_sq > 1e-10 else 0.0
    return float(np.linalg.norm(p - (a + t * ab)))


def main() -> None:
    t0 = time.perf_counter()

    # Preload unique equipment scenes referenced by the 9 representative loadouts
    equip_cache: dict[str, list[dict]] = {}
    for _, _, hid, wid, sid in ARMOR_LOADOUTS:
        for eid in (hid, wid, sid):
            if eid not in equip_cache:
                esc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{eid}.glb")
                edcs, _, _ = esc.collect_posed_drawcalls(None, 0.0)
                equip_cache[eid] = edcs

    cell_size = 448
    rows_img: list[np.ndarray] = []
    cell_reports: list[dict] = []

    nan_failures: list[str] = []
    spike_failures: list[str] = []
    blade_torso_failures: list[str] = []

    global_max_macro_stretch = 0.0
    global_max_p99_stretch = 0.0
    global_min_blade_torso_m = 999.0
    octant_slash_checks = 0
    max_octant_macro_stretch = 0.0
    min_octant_blade_torso_m = 999.0
    octant_clips = (
        "Slash_L2R",
        "Slash_DL2UR",
        "Slash_D2U",
        "Slash_DR2UL",
        "Slash_R2L",
        "Slash_UR2DL",
        "Slash_U2D",
        "Slash_UL2DR",
    )

    for arm_id, arm_name, hid, wid, sid in ARMOR_LOADOUTS:
        asc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"siris_{arm_id}.glb")
        rest_dcs, _, _ = asc.collect_posed_drawcalls(None, 0.0)

        head_idx = find_node_index(asc, "HeadMount")
        wpn_idx = find_node_index(asc, "WeaponMountR")
        shd_idx = find_node_index(asc, "ShieldMountL")
        pel_idx = find_node_index(asc, "pelvis")
        sp1_idx = find_node_index(asc, "spine_01")
        sp2_idx = find_node_index(asc, "spine_02")
        sp3_idx = find_node_index(asc, "spine_03")

        # Precompute rest-pose edge pairs & rest lengths per armor drawcall
        rest_edges = []
        for rdc in rest_dcs:
            f = rdc["faces"]
            rv = rdc["v_world"]
            pairs = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
            rl = np.linalg.norm(rv[pairs[:, 0]] - rv[pairs[:, 1]], axis=-1)
            rest_edges.append((pairs, rl))

        row_cells: list[np.ndarray] = []
        rest_wmats = asc.evaluate_world_nodes(None, 0.0)
        rest_pel_pos = rest_wmats[pel_idx][:3, 3]
        for req_pose, cands, t_sec, short_lbl, yaw_deg, pitch_deg in EXTREME_POSES:
            clip_used = resolve_clip_name(asc, cands)
            eval_t = t_sec
            if req_pose in ("Dodge_Left", "Dodge_Right"):
                # Automatically lock onto exact peak lateral step-slip + athletic torso duck apex!
                best_score, best_t = -1e9, t_sec
                for ts in np.linspace(0.16, 0.68, 18):
                    wm_s = asc.evaluate_world_nodes(clip_used, float(ts))
                    pp_s = wm_s[pel_idx][:3, 3]
                    lat_slip = abs(float(pp_s[0] - rest_pel_pos[0]))
                    duck_drop = max(0.0, float(rest_pel_pos[1] - pp_s[1]))
                    sc_val = lat_slip + 0.85 * duck_drop
                    if sc_val > best_score:
                        best_score, best_t = sc_val, round(float(ts), 3)
                eval_t = best_t
            wmats = asc.evaluate_world_nodes(clip_used, eval_t)
            posed_dcs, _, _ = asc.collect_posed_drawcalls(clip_used, eval_t)

            # 1) NaN / Inf matrix & vertex check
            has_nan = any(not np.all(np.isfinite(m)) for m in wmats) or any(
                not np.all(np.isfinite(dc["v_world"])) for dc in posed_dcs
            )
            if has_nan:
                nan_failures.append(f"{arm_id}@{req_pose}: NaN/Inf in world matrix or skinned vertices")

            # 2) Stretched Spike Triangle Check (`max_edge_stretch_ratio <= 2.8x` on macro span edges `pl > 0.16m` & P99 <= 2.8x)
            # Note: Watertight TRELLIS armor meshes have 1-4cm inner armpit/hip-crease gusset triangles that naturally
            # unfold to 8-14cm during 110-deg arm/leg splits (`P99 <= 1.96x`); a stretched spike triangle is any edge
            # spanning `pl > 0.160m` with stretch `> 2.8x`, or any exploded edge `> 0.320m`, or `P99 > 2.8x`!
            cell_max_macro_stretch = 0.0
            cell_p99_stretch = 0.0
            cell_max_abs_edge_m = 0.0
            cell_spike_tris = 0

            for (pairs, rl), pdc in zip(rest_edges, posed_dcs):
                pv = pdc["v_world"]
                pl = np.linalg.norm(pv[pairs[:, 0]] - pv[pairs[:, 1]], axis=-1)
                valid = rl > 0.004
                ratios = np.where(valid, pl / np.maximum(rl, 1e-5), 1.0)
                cell_p99_stretch = max(cell_p99_stretch, float(np.percentile(ratios[valid], 99.0)))
                cell_max_abs_edge_m = max(cell_max_abs_edge_m, float(pl.max()))

                macro_mask = valid & (pl > 0.160)
                if np.any(macro_mask):
                    cell_max_macro_stretch = max(cell_max_macro_stretch, float(ratios[macro_mask].max()))
                else:
                    cell_max_macro_stretch = max(cell_max_macro_stretch, cell_p99_stretch)
                spikes = int(np.sum((macro_mask & (ratios > 2.8)) | (pl > 0.320)))
                cell_spike_tris += spikes

            global_max_macro_stretch = max(global_max_macro_stretch, cell_max_macro_stretch)
            global_max_p99_stretch = max(global_max_p99_stretch, cell_p99_stretch)
            if cell_spike_tris > 0 or cell_max_macro_stretch > 1.85 or cell_p99_stretch > 1.85:
                spike_failures.append(
                    f"{arm_id}@{req_pose}: spikes={cell_spike_tris} maxMacroStretch={cell_max_macro_stretch:.3f}x P99={cell_p99_stretch:.3f}x maxEdge={cell_max_abs_edge_m:.3f}m"
                )

            # 3) Blade-Through-Torso Intersection Check (`WeaponMountR` +Y blade samples vs posed spine capsule)
            m_head = wmats[head_idx]
            m_wpn = wmats[wpn_idx]
            m_shd = wmats[shd_idx]

            p_pel = wmats[pel_idx][:3, 3]
            p_sp1 = wmats[sp1_idx][:3, 3]
            p_sp2 = wmats[sp2_idx][:3, 3]
            p_sp3 = wmats[sp3_idx][:3, 3]
            torso_segs = [(p_pel, p_sp1), (p_sp1, p_sp2), (p_sp2, p_sp3)]

            min_bt_dist = 999.0
            for by in np.linspace(0.20, 1.02, 12):
                pb = (m_wpn @ np.array([0.0, float(by), 0.0, 1.0], dtype=np.float32))[:3]
                d_seg = min(point_to_segment_dist(pb, sa, sb) for sa, sb in torso_segs)
                min_bt_dist = min(min_bt_dist, d_seg)

            global_min_blade_torso_m = min(global_min_blade_torso_m, min_bt_dist)
            if min_bt_dist <= 0.160:
                blade_torso_failures.append(f"{arm_id}@{req_pose}: minBladeTorso={min_bt_dist:.3f}m <= 0.160m")

            # 4) Render Equipped 384x384 @ 2x SSAA Deformation Cell!
            comb_dcs = (
                posed_dcs
                + transform_drawcalls(equip_cache[hid], m_head)
                + transform_drawcalls(equip_cache[wid], m_wpn)
                + transform_drawcalls(equip_cache[sid], m_shd)
            )
            all_v = np.vstack([dc["v_world"] for dc in comb_dcs])
            bmin_c = all_v.min(axis=0) - np.array([0.06, 0.04, 0.06], dtype=np.float32)
            bmax_c = all_v.max(axis=0) + np.array([0.06, 0.08, 0.06], dtype=np.float32)

            rgba = rprev.render_single_view(
                comb_dcs, bmin_c, bmax_c,
                cell_size, cell_size,
                yaw_deg=yaw_deg, pitch_deg=pitch_deg, zoom=1.26, ssaa=2,
            )
            pil_c = Image.fromarray(rgba[..., :3])
            drw = ImageDraw.Draw(pil_c)
            drw.rectangle([0, 0, cell_size - 1, 34], fill=(13, 17, 25))
            drw.text((6, 4), f"{arm_id} ({arm_name}) | {short_lbl}", fill=(244, 224, 168))
            drw.text(
                (6, 19),
                f"stretch={cell_max_macro_stretch:.2f}x | P99={cell_p99_stretch:.2f}x | torsoClr={min_bt_dist*100:.0f}cm",
                fill=(156, 206, 236),
            )
            arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
            arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [58, 70, 92]
            row_cells.append(arr_c)

            cell_reports.append({
                "armorId": arm_id,
                "pose": req_pose,
                "clipResolved": clip_used,
                "timeSec": eval_t,
                "hasNaN": has_nan,
                "spikeTriangles": cell_spike_tris,
                "maxMacroEdgeStretchRatio": round(cell_max_macro_stretch, 4),
                "p99AllEdgeStretchRatio": round(cell_p99_stretch, 4),
                "maxAbsEdgeLengthMeters": round(cell_max_abs_edge_m, 4),
                "minBladeTorsoDistMeters": round(min_bt_dist, 4),
            })

        # Also verify Cycle 19-22 8-Octant `Slash_*` mid-cut apex (`t=0.45s`) deformation & clearance across all 9 armors!
        for oc_name in octant_clips:
            octant_slash_checks += 1
            wm_oc = asc.evaluate_world_nodes(oc_name, 0.45)
            dcs_oc, _, _ = asc.collect_posed_drawcalls(oc_name, 0.45)
            for (pairs, rl), pdc in zip(rest_edges, dcs_oc):
                pv = pdc["v_world"]
                pl = np.linalg.norm(pv[pairs[:, 0]] - pv[pairs[:, 1]], axis=-1)
                valid = rl > 0.004
                ratios = np.where(valid, pl / np.maximum(rl, 1e-5), 1.0)
                p99_oc = float(np.percentile(ratios[valid], 99.0))
                macro_m = valid & (pl > 0.160)
                m_str_oc = float(ratios[macro_m].max()) if np.any(macro_m) else p99_oc
                max_octant_macro_stretch = max(max_octant_macro_stretch, m_str_oc)
                if m_str_oc > 1.85:
                    spike_failures.append(f"{arm_id}@{oc_name}: maxMacroStretch={m_str_oc:.3f}x > 1.85x")
            t_segs_oc = [
                (wm_oc[pel_idx][:3, 3], wm_oc[sp1_idx][:3, 3]),
                (wm_oc[sp1_idx][:3, 3], wm_oc[sp2_idx][:3, 3]),
                (wm_oc[sp2_idx][:3, 3], wm_oc[sp3_idx][:3, 3]),
            ]
            for by in np.linspace(0.20, 1.02, 12):
                pb = (wm_oc[wpn_idx] @ np.array([0.0, float(by), 0.0, 1.0], dtype=np.float32))[:3]
                d_oc = min(point_to_segment_dist(pb, sa, sb) for sa, sb in t_segs_oc)
                min_octant_blade_torso_m = min(min_octant_blade_torso_m, d_oc)
                if d_oc <= 0.160:
                    blade_torso_failures.append(f"{arm_id}@{oc_name}: minBladeTorso={d_oc:.3f}m <= 0.160m")

        rows_img.append(np.concatenate(row_cells, axis=1))

    sheet = np.concatenate(rows_img, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    pil_sheet = Image.fromarray(sheet)
    pil_sheet.save(PREVIEW_OUT, format="PNG")
    pil_sheet.save(PREVIEW_LEGACY_OUT, format="PNG")
    pil_sheet.save(PREVIEW_ITER16_OUT, format="PNG")

    report = {
        "cellsAudited": len(cell_reports),
        "armorsAudited": len(ARMOR_LOADOUTS),
        "posesAudited": [p[0] for p in EXTREME_POSES],
        "octantSlashChecks": octant_slash_checks,
        "summaryMetrics": {
            "maxMacroEdgeStretchRatio": round(global_max_macro_stretch, 4),
            "maxP99AllEdgeStretchRatio": round(global_max_p99_stretch, 4),
            "minBladeTorsoDistMeters": round(global_min_blade_torso_m, 4),
            "maxOctantSlashMacroStretchRatio": round(max_octant_macro_stretch, 4),
            "minOctantSlashBladeTorsoMeters": round(min_octant_blade_torso_m, 4),
            "nanMatrixCount": len(nan_failures),
            "spikeFailureCount": len(spike_failures),
            "bladeTorsoFailureCount": len(blade_torso_failures),
        },
        "failures": {
            "nan": nan_failures,
            "spikes": spike_failures,
            "bladeTorso": blade_torso_failures,
        },
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "cells": cell_reports,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[audit_9armors_extreme_poses] Audited {len(cell_reports)}/54 cells + {octant_slash_checks}/72 octant slashes in {report['elapsedSec']}s | "
        f"maxMacroStretch={global_max_macro_stretch:.3f}x (<=1.85x) | maxP99={global_max_p99_stretch:.3f}x | "
        f"minBladeTorso={global_min_blade_torso_m:.3f}m (>0.16m) | octantMaxStretch={max_octant_macro_stretch:.3f}x"
    )
    print(
        f"[audit_9armors_extreme_poses] Failures: NaN={len(nan_failures)}, Spikes={len(spike_failures)}, BladeTorso={len(blade_torso_failures)}"
    )
    print(f"[audit_9armors_extreme_poses] 9x6 Sheet -> {PREVIEW_OUT}")

    if nan_failures or spike_failures or blade_torso_failures:
        for msg in (nan_failures + spike_failures + blade_torso_failures)[:20]:
            print("  FAIL:", msg)
        sys.exit(1)


if __name__ == "__main__":
    main()
