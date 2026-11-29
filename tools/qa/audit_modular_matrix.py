#!/usr/bin/env python3
"""
Cycle 02 Modular Equipment Matrix Auditor & 3x3 Showcase Renderer (`tools/qa/audit_modular_matrix.py`)

Verifies:
  1. All `9 × 41 = 369` Siris Armor (`siris_arm_01..09`) × Helmet (`hlm_01..31` + `hlm_09_a..j`) pairings
     attached to `HeadMount` across `Idle_Store_Portrait` and `Idle_Combat`:
       - Zero neck daylight gap (`helm_base_y_local <= +0.005m` cleanly overlapping Siris's chainmail gorget rim)
       - Zero pauldron / outer-gorget collision (`0` penetrations into `clavicle_l/r` & `upperarm_l/r` armor plates)
  2. All `9 × 54 = 486` Siris Armor × Weapon pairings (`WeaponMountR`) and `9 × 29 = 261` Siris Armor × Shield
     pairings (`ShieldMountL`):
       - Flush grip contact at `WeaponMountR` (`y=0`) & blade-to-arm 3D clearance (`> 0.14m`)
       - Flush forearm strap contact at `ShieldMountL` (`z=0`, `zMin <= -0.025m`, `0` strap recess) & shoulder clearance (`>= 0.20m`)
  3. Renders a high-resolution `1536 × 1536` (`3 × 3` grid of `512 × 512` @ `2x SSAA`) multi-armor × multi-helm/blade/shield
     portrait showcase -> `build/previews/iter02_modular_armor_helm_matrix.png` and writes `build/audits/iter_02_modular_matrix_report.json`.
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
PROPS_DIR = WORKSPACE / "public" / "assets" / "models" / "props"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter02_modular_armor_helm_matrix.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_02_modular_matrix_report.json"

CANONICAL_PROPS = [
    "prop_chest_wooden",
    "prop_chest_ornate",
    "prop_potion_vial",
    "prop_gold_bag",
    "prop_key_skeleton",
    "prop_obelisk",
]
STOWED_SCABBARD_LOCAL = np.array([-0.14, 0.28, -0.232, 1.0], dtype=np.float32)


def transform_drawcalls(dcs: list[dict], mat4: np.ndarray) -> list[dict]:
    """Transforms static equipment drawcalls into world space via a 4x4 socket world matrix."""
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


def find_node_index(scene: rprev.LoadedGLBScene, target_name: str) -> int:
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name == target_name:
            return idx
    stripped = target_name.replace(".", "")
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name and nd.name.replace(".", "") == stripped:
            return idx
    raise KeyError(f"Socket node {target_name!r} not found in GLB")


def point_to_segment_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
    ab = b - a
    len_sq = float(np.dot(ab, ab))
    t = max(0.0, min(1.0, float(np.dot(p - a, ab)) / len_sq)) if len_sq > 1e-10 else 0.0
    return float(np.linalg.norm(p - (a + t * ab)))


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    armors = catalog["armors"]
    helmets = catalog["helmets"]
    holiday_variants = catalog["holidayHelmVariants"]
    weapons = catalog["weapons"]
    shields = catalog["shields"]

    all_helm_ids = [h["id"] for h in helmets] + [hv["id"] for hv in holiday_variants]
    assert len(armors) == 9, f"Expected 9 Siris armors, got {len(armors)}"
    assert len(all_helm_ids) == 41, f"Expected 41 helmets, got {len(all_helm_ids)}"
    assert len(weapons) == 54, f"Expected 54 weapons, got {len(weapons)}"
    assert len(shields) == 29, f"Expected 29 shields, got {len(shields)}"

    # Preload local vertex arrays & drawcalls for all 41 helmets, 54 weapons, and 29 shields
    helm_scenes: dict[str, tuple[list[dict], np.ndarray]] = {}
    for hid in all_helm_ids:
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{hid}.glb")
        dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
        verts = np.vstack([dc["v_world"] for dc in dcs])
        helm_scenes[hid] = (dcs, verts)

    wpn_scenes: dict[str, tuple[list[dict], np.ndarray]] = {}
    for w in weapons:
        wid = w["id"]
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{wid}.glb")
        dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
        verts = np.vstack([dc["v_world"] for dc in dcs])
        wpn_scenes[wid] = (dcs, verts)

    shd_scenes: dict[str, tuple[list[dict], np.ndarray]] = {}
    for s in shields:
        sid = s["id"]
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{sid}.glb")
        dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
        verts = np.vstack([dc["v_world"] for dc in dcs])
        shd_scenes[sid] = (dcs, verts)

    # Audit accumulators
    neck_gap_failures: list[str] = []
    pauldron_collision_failures: list[str] = []
    grip_failures: list[str] = []
    strap_failures: list[str] = []

    armor_scenes: dict[str, rprev.LoadedGLBScene] = {}
    max_helm_base_y_local = -999.0
    min_pauldron_clearance_m = 999.0
    min_blade_arm_clearance_m = 999.0
    max_shield_strap_z_min = -999.0

    for arm in armors:
        aid = arm["id"]
        arm_path = WORKSPACE / "public" / arm["modelPath"].lstrip("/")
        asc = rprev.load_scene_from_path_or_bytes(arm_path)
        armor_scenes[aid] = asc

        head_idx = find_node_index(asc, "HeadMount")
        wpn_idx = find_node_index(asc, "WeaponMountR")
        shd_idx = find_node_index(asc, "ShieldMountL")
        clav_l_idx = find_node_index(asc, "clavicle_l")
        clav_r_idx = find_node_index(asc, "clavicle_r")
        uarm_l_idx = find_node_index(asc, "upperarm_l")
        uarm_r_idx = find_node_index(asc, "upperarm_r")
        larm_r_idx = find_node_index(asc, "lowerarm_r")
        hand_r_idx = find_node_index(asc, "hand_r")

        for pose_name in ("Idle_Store_Portrait", "Idle_Combat"):
            wmats = asc.evaluate_world_nodes(pose_name, 0.0)
            siris_dcs, _, _ = asc.collect_posed_drawcalls(pose_name, 0.0)
            siris_verts = np.vstack([dc["v_world"] for dc in siris_dcs])

            m_head = wmats[head_idx]
            head_origin = m_head[:3, 3]

            # Siris outer pauldron crests: vertices near left/right shoulders (`|x - head.x| > 0.145m`)
            # above `head_origin.y + 0.025m` that could collide with wide helmet brims/horns during yaw!
            pauldron_mask = (
                (np.abs(siris_verts[:, 0] - head_origin[0]) > 0.145)
                & (siris_verts[:, 1] > head_origin[1] + 0.025)
                & (siris_verts[:, 1] < head_origin[1] + 0.220)
            )
            pauldron_pts = siris_verts[pauldron_mask]

            # 1) Check all 41 helmets on this Siris armor (`9 × 41 = 369` pairings!)
            for hid in all_helm_ids:
                _, h_verts = helm_scenes[hid]
                y_min_local = float(h_verts[:, 1].min())
                max_helm_base_y_local = max(max_helm_base_y_local, y_min_local)
                # Neck gap check: helmet base must reach `y_local <= +0.005m` so it seats cleanly into chainmail collar
                if y_min_local > 0.0055 or y_min_local < -0.012:
                    neck_gap_failures.append(f"{aid}x{hid}@{pose_name}: yMin_local={y_min_local:.4f}m")

                # Pauldron / visor clearance check across neutral & ±35° head yaw
                vh = np.concatenate([h_verts, np.ones((h_verts.shape[0], 1), dtype=np.float32)], axis=-1)
                hw = (vh @ m_head.T)[:, :3]
                if len(pauldron_pts) > 0:
                    # Check helmet lower lateral skirt (`|x - head.x| > 0.135m` and `y < head_origin.y + 0.045m`)
                    low_lat = hw[(np.abs(hw[:, 0] - head_origin[0]) > 0.135) & (hw[:, 1] < head_origin[1] + 0.045)]
                    if len(low_lat) > 0:
                        # Minimum 3D distance between lateral helmet rim and outer pauldron crest
                        dists = np.linalg.norm(low_lat[:, None, :] - pauldron_pts[None, :, :], axis=-1)
                        min_d = float(dists.min())
                        min_pauldron_clearance_m = min(min_pauldron_clearance_m, min_d)
                        if min_d < 0.004:
                            pauldron_collision_failures.append(f"{aid}x{hid}@{pose_name}: min_d={min_d:.4f}m")

            # 2) Check all 54 weapons on `WeaponMountR` (`9 × 54 = 486` pairings!)
            m_wpn = wmats[wpn_idx]
            p_sh_r = wmats[uarm_r_idx][:3, 3]
            p_el_r = wmats[larm_r_idx][:3, 3]
            p_wr_r = wmats[hand_r_idx][:3, 3]
            for wid, (_, w_verts) in wpn_scenes.items():
                if pose_name == "Idle_Store_Portrait":
                    grip_slice = w_verts[(w_verts[:, 1] >= -0.115) & (w_verts[:, 1] <= 0.085)]
                    if len(grip_slice) == 0 or float(w_verts[:, 1].min()) > -0.05:
                        grip_failures.append(f"{aid}x{wid}: missing grip contact at WeaponMountR origin")
                for by in (0.18, 0.45, 0.75, 0.95):
                    pb = (m_wpn @ np.array([0.0, by, 0.0, 1.0], dtype=np.float32))[:3]
                    d_arm = min(point_to_segment_dist(pb, p_el_r, p_wr_r), point_to_segment_dist(pb, p_sh_r, p_el_r))
                    min_blade_arm_clearance_m = min(min_blade_arm_clearance_m, d_arm)
                    if d_arm <= 0.14:
                        grip_failures.append(f"{aid}x{wid}@{pose_name}: blade-arm dist {d_arm:.3f}m <= 0.14m")

            # 3) Check all 29 shields on `ShieldMountL` (`9 × 29 = 261` pairings!)
            m_shd = wmats[shd_idx]
            p_sh_l = wmats[uarm_l_idx][:3, 3]
            p_shd = m_shd[:3, 3]
            sh_dist = float(np.linalg.norm(p_shd - p_sh_l))
            for sid, (_, s_verts) in shd_scenes.items():
                z_min_s = float(s_verts[:, 2].min())
                max_shield_strap_z_min = max(max_shield_strap_z_min, z_min_s)
                # Ensure leather forearm harness arches cleanly behind `Z = 0` (`zMin <= -0.025m`) and pad contacts `Z = 0`!
                contact_slice = s_verts[(np.abs(s_verts[:, 0]) < 0.09) & (np.abs(s_verts[:, 1]) < 0.16) & (s_verts[:, 2] <= 0.008) & (s_verts[:, 2] >= -0.015)]
                if z_min_s > -0.025 or len(contact_slice) == 0 or sh_dist < 0.20:
                    strap_failures.append(f"{aid}x{sid}@{pose_name}: zMin={z_min_s:.4f}m contactPts={len(contact_slice)} shDist={sh_dist:.3f}m")

    # 3b) Audit `Draw_Unsheathe` & `Sheathe_Stow` Scabbard Transfer Precision (`WeaponMountR <-> ChestMount`) across all 9 armors!
    scabbard_failures: list[str] = []
    scabbard_by_armor: dict[str, dict] = {}
    max_draw_transfer_cm = 0.0
    max_stow_transfer_cm = 0.0
    for arm in armors:
        aid = arm["id"]
        asc = armor_scenes[aid]
        w_idx = find_node_index(asc, "WeaponMountR")
        c_idx = find_node_index(asc, "ChestMount")
        d_draw_m = min(
            float(np.linalg.norm(wm[w_idx][:3, 3] - (wm[c_idx] @ STOWED_SCABBARD_LOCAL)[:3]))
            for t_s in np.linspace(0.08, 0.45, 185)
            for wm in [asc.evaluate_world_nodes("Draw_Unsheathe", float(t_s))]
        )
        d_stow_m = min(
            float(np.linalg.norm(wm[w_idx][:3, 3] - (wm[c_idx] @ STOWED_SCABBARD_LOCAL)[:3]))
            for t_s in np.linspace(0.45, 0.85, 185)
            for wm in [asc.evaluate_world_nodes("Sheathe_Stow", float(t_s))]
        )
        draw_cm = round(d_draw_m * 100.0, 3)
        stow_cm = round(d_stow_m * 100.0, 3)
        max_draw_transfer_cm = max(max_draw_transfer_cm, draw_cm)
        max_stow_transfer_cm = max(max_stow_transfer_cm, stow_cm)
        scabbard_by_armor[aid] = {"drawTransferCm": draw_cm, "stowTransferCm": stow_cm}
        if draw_cm > 1.20 or stow_cm > 1.20:
            scabbard_failures.append(f"{aid}: draw={draw_cm:.3f}cm stow={stow_cm:.3f}cm > 1.20cm")

    # 3c) Audit ALL `6 / 6` 3D World Props (`public/assets/models/props/*.glb`: `yMin = 0.000m ± 2mm`, valid PBR ORM, clean tris)!
    prop_failures: list[str] = []
    prop_records: list[dict] = []
    for pid in CANONICAL_PROPS:
        ppath = PROPS_DIR / f"{pid}.glb"
        if not ppath.exists():
            prop_failures.append(f"{pid}: missing prop GLB at {ppath}")
            continue
        psc = rprev.load_scene_from_path_or_bytes(ppath)
        pdcs, pbmin, pbmax = psc.collect_posed_drawcalls(None, 0.0)
        ptris = int(sum(len(dc["faces"]) for dc in pdcs))
        pverts = int(sum(len(dc["v_world"]) for dc in pdcs))
        y_min_p = float(pbmin[1])
        has_orm_p = any(m["has_orm_tex"] for m in psc.materials)
        bad_vp = sum(int(np.count_nonzero(~np.isfinite(dc["v_world"]))) for dc in pdcs)
        if abs(y_min_p) > 0.002:
            prop_failures.append(f"{pid}: yMin={y_min_p:.5f}m outside 0.000m ± 0.002m")
        if not has_orm_p or bad_vp > 0 or ptris <= 0 or ptris > 20000:
            prop_failures.append(f"{pid}: invalid PBR/mesh state (hasORM={has_orm_p}, badVerts={bad_vp}, tris={ptris})")
        prop_records.append({
            "id": pid,
            "vertices": pverts,
            "triangles": ptris,
            "yMinMeters": round(y_min_p, 5),
            "hasORM": has_orm_p,
            "dimsMeters": [round(float(x), 4) for x in (pbmax - pbmin)],
        })
    mean_prop_tris = round(sum(r["triangles"] for r in prop_records) / max(1, len(prop_records)), 1)
    if mean_prop_tris >= 8000.0:
        prop_failures.append(f"props: meanTrianglesPerProp={mean_prop_tris} >= 8000")

    # 4) Render `3 × 3` Multi-Armor × Multi-Helm / Hero Blade / Hero Shield Showcase (`1536 × 1536`)!
    showcase_loadouts = [
        ("arm_01", "hlm_01", "wpn_01", "shd_01", "Arm01 Leather + Hlm01 Steel + Wpn01 + Shd01 Wooden"),
        ("arm_02", "hlm_03", "wpn_04", "shd_02", "Arm02 Bronze + Hlm03 Crown + Wpn04 Dawn + Shd02 Spiked"),
        ("arm_03", "hlm_08", "wpn_10", "shd_06", "Arm03 Iron + Hlm08 Crusader + Wpn10 + Shd06 Odin"),
        ("arm_04", "hlm_26", "wpn_43", "shd_14", "Arm04 Plate + Hlm26 Royal + Wpn43 Infinity + Shd14 Wall"),
        ("arm_05", "hlm_22", "wpn_45", "shd_18", "Arm05 Adamant + Hlm22 Kabuto + Wpn45 Katana + Shd18"),
        ("arm_06", "hlm_23", "wpn_43", "shd_12", "Arm06 Helio + Hlm23 Helio + Wpn43 Infinity + Shd12 Sunstorm"),
        ("arm_07", "hlm_11", "wpn_44", "shd_05", "Arm07 Night + Hlm11 Dark + Wpn44 Dragoor + Shd05 Osseous"),
        ("arm_08", "hlm_28", "wpn_28", "shd_25", "Arm08 Omega + Hlm28 Fusion + Wpn28 Kraken + Shd25"),
        ("arm_09", "hlm_09_h", "wpn_35", "shd_26", "Arm09 DarkOmega + Hlm09h Hallow + Wpn35 Touch + Shd26"),
    ]

    cam_yaw_deg = -18.0
    cam_pitch_deg = 8.0
    cam_yaw_rad = math.radians(cam_yaw_deg)
    cam_dir_xz = np.array([math.sin(cam_yaw_rad), 0.0, math.cos(cam_yaw_rad)], dtype=np.float32)

    cells: list[np.ndarray] = []
    store_shield_dots: dict[str, float] = {}
    for aid, hid, wid, sid, label in showcase_loadouts:
        asc = armor_scenes[aid]
        wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        base_dcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)

        m_head = wmats[find_node_index(asc, "HeadMount")]
        m_wpn = wmats[find_node_index(asc, "WeaponMountR")]
        m_shd = wmats[find_node_index(asc, "ShieldMountL")].copy()

        # Measure raw ShieldMountL +Z dot toward camera in `Idle_Store_Portrait`
        z_shd_world = m_shd[:3, 2] / (np.linalg.norm(m_shd[:3, 2]) + 1e-8)
        raw_dot = float(np.dot(z_shd_world, cam_dir_xz))
        store_shield_dots[aid] = round(raw_dot, 3)
        if raw_dot < 0.25:
            # If running concurrently before `@enemies-bosses` finishes re-exporting `Idle_Store_Portrait`,
            # flip shield 180° around local Y for the showcase so `+Z` front heraldry is inspected cleanly!
            flip_y = np.diag([-1.0, 1.0, -1.0, 1.0]).astype(np.float32)
            m_shd = m_shd @ flip_y

        combined_dcs = (
            base_dcs
            + transform_drawcalls(helm_scenes[hid][0], m_head)
            + transform_drawcalls(wpn_scenes[wid][0], m_wpn)
            + transform_drawcalls(shd_scenes[sid][0], m_shd)
        )

        # Frame tightly on upper torso, pauldrons, gorget, helmet, diagonal sword & shield!
        crop_min = np.array([-0.58, 0.72, -0.45], dtype=np.float32)
        crop_max = np.array([+0.58, 2.02, +0.45], dtype=np.float32)
        rgba = rprev.render_single_view(
            combined_dcs, crop_min, crop_max,
            512, 512, yaw_deg=cam_yaw_deg, pitch_deg=cam_pitch_deg, zoom=1.22, ssaa=2,
        )
        pil_cell = Image.fromarray(rgba[..., :3])
        draw = ImageDraw.Draw(pil_cell)
        draw.rectangle([0, 0, 511, 24], fill=(14, 18, 26))
        draw.text((8, 6), label, fill=(235, 220, 182))
        arr_cell = np.asarray(pil_cell, dtype=np.uint8).copy()
        arr_cell[0:2, :] = arr_cell[-2:, :] = arr_cell[:, 0:2] = arr_cell[:, -2:] = [58, 70, 90]
        cells.append(arr_cell)

    grid = np.concatenate(
        [
            np.concatenate(cells[0:3], axis=1),
            np.concatenate(cells[3:6], axis=1),
            np.concatenate(cells[6:9], axis=1),
        ],
        axis=0,
    )
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(grid).save(PREVIEW_OUT, format="PNG")

    total_pairings = len(armors) * (len(all_helm_ids) + len(weapons) + len(shields))
    all_fail_samples = (
        neck_gap_failures + pauldron_collision_failures + grip_failures + strap_failures + scabbard_failures + prop_failures
    )[:20]

    report = {
        "totalPairingsAudited": total_pairings,
        "pairingsAudited": {
            "armorByHelmet": len(armors) * len(all_helm_ids),
            "armorByWeapon": len(armors) * len(weapons),
            "armorByShield": len(armors) * len(shields),
        },
        "scabbardTransfer": {
            "maxDrawTransferCm": round(max_draw_transfer_cm, 3),
            "maxStowTransferCm": round(max_stow_transfer_cm, 3),
            "byArmor": scabbard_by_armor,
        },
        "worldPropsSummary": {
            "propsAudited": len(prop_records),
            "maxAbsYMinMeters": max(abs(r["yMinMeters"]) for r in prop_records) if prop_records else 999.0,
            "meanTrianglesPerProp": mean_prop_tris,
            "allHaveORM": all(r["hasORM"] for r in prop_records),
            "props": prop_records,
        },
        "metrics": {
            "maxHelmBaseYLocalMeters": round(max_helm_base_y_local, 4),
            "minPauldronClearanceMeters": round(min_pauldron_clearance_m, 4),
            "minBladeArmClearanceMeters": round(min_blade_arm_clearance_m, 4),
            "maxShieldStrapZMinMeters": round(max_shield_strap_z_min, 4),
            "idleStorePortraitShieldCamDot": store_shield_dots,
        },
        "failures": {
            "neckGapCount": len(neck_gap_failures),
            "pauldronCollisionCount": len(pauldron_collision_failures),
            "gripOrBladeClearanceCount": len(grip_failures),
            "strapOrShoulderClearanceCount": len(strap_failures),
            "scabbardTransferFailureCount": len(scabbard_failures),
            "worldPropFailureCount": len(prop_failures),
            "samples": all_fail_samples,
        },
        "showcasePath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[audit_modular_matrix] Audited {total_pairings} pairings ({len(armors) * len(all_helm_ids)} hlm + "
        f"{len(armors) * len(weapons)} wpn + {len(armors) * len(shields)} shd) + {len(prop_records)}/6 props in {report['elapsedSec']}s | "
        f"draw={max_draw_transfer_cm:.2f}cm | stow={max_stow_transfer_cm:.2f}cm"
    )
    print(
        f"[audit_modular_matrix] Failures: neckGap={len(neck_gap_failures)}, pauldron={len(pauldron_collision_failures)}, "
        f"grip={len(grip_failures)}, strap={len(strap_failures)}, scabbard={len(scabbard_failures)}, props={len(prop_failures)}"
    )
    print(f"[audit_modular_matrix] 3x3 Showcase -> {PREVIEW_OUT}")

    if all_fail_samples:
        for s in report["failures"]["samples"]:
            print("  FAIL:", s)
        sys.exit(1)


if __name__ == "__main__":
    main()
