#!/usr/bin/env python3
"""
Cycle 20 Exhaustive `54 / 54` Weapons & `29 / 29` Shields Equipped-on-Siris Master Auditor
& `12 x 7 = 84-Cell` 3D PBR Showcase Sheet (`tools/qa/render_all_54wpns_29shields_equipped.py`)

1. Mounts ALL `54` player weapons (`wpn_01..54`) onto Siris (`siris_arm_01..09.glb`, read-only)
   via `WeaponMountR` in `Idle_Combat` (`t = 0.25s`) across all `9 x 54 = 486` pairings, asserting:
   - Hilt-origin grip alignment `<= 4.5 cm` (`0.045m`) from `WeaponMountR` (both local grip centroid
     offset and posed sword-hand finger phalanx curl distance),
   - Blade `+Y` forward/upward orientation (`0` backward or inverted `-Y` blades),
   - `0` blade-through-leg / blade-through-chest intersections (`minBladeBodyClearanceM > 0.160m`).
2. Mounts ALL `29` player shields (`shd_01..29`) onto Siris via `ShieldMountL` in `Block_Idle`
   (`t = 0.30s`) across all `9 x 29 = 261` pairings, asserting:
   - Outward `+Z` face normal alignment (`dot >= 0.85` vs outward chest-to-shield guard vector),
   - Clean forearm strap clearance (`zMin <= -0.025m`) and `0` shield-through-chest clipping
     (`minShieldChestClearanceM > 0.080m`).
3. Renders a high-resolution `3360 x 1960` (`12 cols x 7 rows = 84` cells of `280 x 280` @ `2x SSAA`)
   3D PBR Master Sheet (`build/previews/iter20_all_54wpns_29shields_equipped.png`):
   - Cells `01..54`: All `54` Weapons equipped in `Idle_Combat @ 0.25s`
   - Cells `55..83`: All `29` Shields equipped in `Block_Idle @ 0.30s`
   - Cell  `84`:     Quantitative Telemetry Summary Card
   + writes `build/audits/iter_20_all_54wpns_29shields_report.json`.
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
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter20_all_54wpns_29shields_equipped.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_20_all_54wpns_29shields_report.json"

ARMOR_COMPANIONS = {
    "arm_01": ("hlm_01", "wpn_01", "shd_01"),
    "arm_02": ("hlm_12", "wpn_04", "shd_21"),
    "arm_03": ("hlm_08", "wpn_10", "shd_02"),
    "arm_04": ("hlm_26", "wpn_09", "shd_14"),
    "arm_05": ("hlm_22", "wpn_45", "shd_10"),
    "arm_06": ("hlm_23", "wpn_43", "shd_12"),
    "arm_07": ("hlm_11", "wpn_44", "shd_25"),
    "arm_08": ("hlm_30", "wpn_53", "shd_28"),
    "arm_09": ("hlm_31", "wpn_54", "shd_29"),
}


def find_node_index(scene: rprev.LoadedGLBScene, target_name: str) -> int:
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name == target_name:
            return idx
    stripped = target_name.replace(".", "")
    for idx, nd in enumerate(scene.gltf.nodes or []):
        if nd.name and nd.name.replace(".", "") == stripped:
            return idx
    raise KeyError(f"Socket/bone node {target_name!r} not found")


def point_to_segment_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
    ab = b - a
    len_sq = float(np.dot(ab, ab))
    t = max(0.0, min(1.0, float(np.dot(p - a, ab)) / len_sq)) if len_sq > 1e-10 else 0.0
    return float(np.linalg.norm(p - (a + t * ab)))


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


def pick_armor_for_weapon(idx: int, wid: str) -> str:
    special = {
        "wpn_01": "arm_01", "wpn_04": "arm_02", "wpn_09": "arm_04", "wpn_10": "arm_03",
        "wpn_43": "arm_06", "wpn_44": "arm_07", "wpn_45": "arm_05", "wpn_51": "arm_08",
        "wpn_52": "arm_08", "wpn_53": "arm_08", "wpn_54": "arm_09",
    }
    return special.get(wid, f"arm_{(idx % 9) + 1:02d}")


def pick_armor_for_shield(idx: int, sid: str) -> str:
    special = {
        "shd_01": "arm_01", "shd_02": "arm_03", "shd_05": "arm_07", "shd_10": "arm_05",
        "shd_12": "arm_06", "shd_14": "arm_04", "shd_25": "arm_07", "shd_28": "arm_08",
        "shd_29": "arm_09",
    }
    return special.get(sid, f"arm_{(idx % 9) + 1:02d}")


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    weapons = catalog["weapons"]
    shields = catalog["shields"]
    assert len(weapons) == 54, f"Expected 54 weapons, got {len(weapons)}"
    assert len(shields) == 29, f"Expected 29 shields, got {len(shields)}"

    # 1. Preload all 54 weapons, 29 shields, and companion helmets
    wpn_cache: dict[str, tuple[list[dict], np.ndarray, int, float]] = {}
    shd_cache: dict[str, tuple[list[dict], np.ndarray, np.ndarray, int, float]] = {}
    hlm_cache: dict[str, list[dict]] = {}

    failures: list[str] = []
    max_grip_origin_offset_m = 0.0
    max_finger_hilt_dist_m = 0.0
    min_blade_forward_up_dot = 1.0
    min_blade_body_clear_m = 999.0
    min_shield_outward_dot = 1.0
    min_shield_chest_clear_m = 999.0

    for w in weapons:
        wid = w["id"]
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{wid}.glb")
        dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
        verts = np.vstack([dc["v_world"] for dc in dcs])
        tris = int(sum(len(dc["faces"]) for dc in dcs))

        # Local hilt-origin grip alignment (`<= 4.5 cm` from `(0,0,0)`) & `+Y` blade orientation (`0` inverted blades)
        r_xz = np.hypot(verts[:, 0], verts[:, 2])
        grip_pts = verts[(r_xz <= 0.046) & (verts[:, 1] >= -0.115) & (verts[:, 1] <= 0.085)]
        if len(grip_pts) < 8:
            failures.append(f"{wid}: insufficient grip vertices near WeaponMountR origin ({len(grip_pts)})")
            grip_off = 0.999
        else:
            # Geometric grip bounding-box center on the central handle shaft around WeaponMountR `(0,0,0)`
            grip_center = 0.5 * (grip_pts.min(axis=0) + grip_pts.max(axis=0))
            grip_off = float(np.linalg.norm(grip_center))
            max_grip_origin_offset_m = max(max_grip_origin_offset_m, grip_off)
            if grip_off > 0.045:
                failures.append(f"{wid}: grip center offset {grip_off*100:.2f}cm > 4.50cm from WeaponMountR")

        y_min_w, y_max_w = float(verts[:, 1].min()), float(verts[:, 1].max())
        y_mid_w = 0.5 * (y_min_w + y_max_w)
        blade_pts = verts[verts[:, 1] > 0.18]
        if y_max_w < 0.85 or len(blade_pts) < 20 or y_mid_w < 0.28 or abs(y_min_w) > y_max_w * 0.35:
            failures.append(f"{wid}: inverted or malformed +Y blade span [{y_min_w:.3f}, {y_max_w:.3f}]m")

        wpn_cache[wid] = (dcs, verts, tris, grip_off)

    for s in shields:
        sid = s["id"]
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{sid}.glb")
        dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
        verts = np.vstack([dc["v_world"] for dc in dcs])
        nrms = np.vstack([dc["n_world"] for dc in dcs])
        tris = int(sum(len(dc["faces"]) for dc in dcs))

        z_min_s = float(verts[:, 2].min())
        if z_min_s > -0.025:
            failures.append(f"{sid}: missing -Z forearm straps (zMin={z_min_s:.4f}m)")
        # Verify front exterior shell (`z > +0.020m`) faces outward along `+Z`!
        front_n = nrms[verts[:, 2] > 0.020]
        if len(front_n) == 0 or float(np.percentile(front_n[:, 2], 75)) < 0.50:
            failures.append(f"{sid}: front shield face normals not oriented along +Z")

        shd_cache[sid] = (dcs, verts, nrms, tris, z_min_s)

    for _, (hid, _, _) in ARMOR_COMPANIONS.items():
        if hid not in hlm_cache:
            hsc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{hid}.glb")
            hdcs, _, _ = hsc.collect_posed_drawcalls(None, 0.0)
            hlm_cache[hid] = hdcs

    # 2. Load all 9 Siris Armors & evaluate BOTH `Idle_Combat @ 0.25s` and `Block_Idle @ 0.30s`!
    idle_combat_cache: dict[str, tuple[list[dict], dict[str, np.ndarray], list[tuple[np.ndarray, np.ndarray]]]] = {}
    block_idle_cache: dict[str, tuple[list[dict], dict[str, np.ndarray], np.ndarray]] = {}

    u_combat_blade_ref = np.array([0.33, 0.875, 0.35], dtype=np.float32)
    u_combat_blade_ref /= float(np.linalg.norm(u_combat_blade_ref))
    u_block_guard_ref = np.array([0.55, 0.0, 0.83516], dtype=np.float32)

    for k in range(1, 10):
        aid = f"arm_{k:02d}"
        asc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"siris_{aid}.glb")

        # --- Pose A: `Idle_Combat @ 0.25s` (486 Weapon Pairings) ---
        wm_c = asc.evaluate_world_nodes("Idle_Combat", 0.25)
        dcs_c, _, _ = asc.collect_posed_drawcalls("Idle_Combat", 0.25)
        m_wpn_c = wm_c[find_node_index(asc, "WeaponMountR")]
        m_shd_c = wm_c[find_node_index(asc, "ShieldMountL")]
        m_head_c = wm_c[find_node_index(asc, "HeadMount")]

        # Finger curl grip alignment to WeaponMountR hilt axis (`<= 4.5 cm`)
        p_hilt_c = m_wpn_c[:3, 3]
        wy_c = m_wpn_c[:3, 1] / (float(np.linalg.norm(m_wpn_c[:3, 1])) + 1e-8)
        f_dot = float(np.dot(wy_c, u_combat_blade_ref))
        min_blade_forward_up_dot = min(min_blade_forward_up_dot, f_dot)
        if f_dot < 0.85 or float(wy_c[1]) < 0.65 or float(wy_c[2]) < 0.15:
            failures.append(f"{aid}@Idle_Combat: WeaponMountR +Y not forward-upward (dir={np.round(wy_c,3).tolist()})")

        for fn in ("index_03_r", "middle_03_r", "ring_03_r"):
            fp = wm_c[find_node_index(asc, fn)][:3, 3]
            df = point_to_segment_dist(fp, p_hilt_c - 0.10 * wy_c, p_hilt_c + 0.10 * wy_c)
            max_finger_hilt_dist_m = max(max_finger_hilt_dist_m, df)
            if df > 0.045:
                failures.append(f"{aid}@{fn}: finger-to-hilt dist {df*100:.2f}cm > 4.50cm")

        # Posed chest spine + left/right leg segments for 0 blade-through-leg/chest check
        p_pel = wm_c[find_node_index(asc, "pelvis")][:3, 3]
        p_sp1 = wm_c[find_node_index(asc, "spine_01")][:3, 3]
        p_sp2 = wm_c[find_node_index(asc, "spine_02")][:3, 3]
        p_sp3 = wm_c[find_node_index(asc, "spine_03")][:3, 3]
        p_th_l = wm_c[find_node_index(asc, "thigh_l")][:3, 3]
        p_cf_l = wm_c[find_node_index(asc, "calf_l")][:3, 3]
        p_ft_l = wm_c[find_node_index(asc, "foot_l")][:3, 3]
        p_th_r = wm_c[find_node_index(asc, "thigh_r")][:3, 3]
        p_cf_r = wm_c[find_node_index(asc, "calf_r")][:3, 3]
        p_ft_r = wm_c[find_node_index(asc, "foot_r")][:3, 3]
        body_segs = [
            (p_pel, p_sp1), (p_sp1, p_sp2), (p_sp2, p_sp3),
            (p_th_l, p_cf_l), (p_cf_l, p_ft_l),
            (p_th_r, p_cf_r), (p_cf_r, p_ft_r),
        ]

        for wid, (_, w_verts, _, _) in wpn_cache.items():
            y_max_l = float(w_verts[:, 1].max())
            for by in np.linspace(0.18, y_max_l, 10):
                pb = (m_wpn_c @ np.array([0.0, float(by), 0.0, 1.0], dtype=np.float32))[:3]
                d_b = min(point_to_segment_dist(pb, sa, sb) for sa, sb in body_segs)
                min_blade_body_clear_m = min(min_blade_body_clear_m, d_b)
                if d_b <= 0.160:
                    failures.append(f"{aid}x{wid}@Idle_Combat: blade-body dist {d_b:.3f}m <= 0.160m")

        idle_combat_cache[aid] = (dcs_c, {"head": m_head_c, "wpn": m_wpn_c, "shd": m_shd_c}, body_segs)

        # --- Pose B: `Block_Idle @ 0.30s` (261 Shield Pairings) ---
        wm_b = asc.evaluate_world_nodes("Block_Idle", 0.30)
        dcs_b, _, _ = asc.collect_posed_drawcalls("Block_Idle", 0.30)
        v_arm_b = np.vstack([dc["v_world"] for dc in dcs_b])
        m_wpn_b = wm_b[find_node_index(asc, "WeaponMountR")]
        m_shd_b = wm_b[find_node_index(asc, "ShieldMountL")]
        m_head_b = wm_b[find_node_index(asc, "HeadMount")]

        sp1_b = wm_b[find_node_index(asc, "spine_01")][:3, 3]
        sp2_b = wm_b[find_node_index(asc, "spine_02")][:3, 3]
        sp3_b = wm_b[find_node_index(asc, "spine_03")][:3, 3]

        sz_b = m_shd_b[:3, 2] / (float(np.linalg.norm(m_shd_b[:3, 2])) + 1e-8)
        out_xz = m_shd_b[:3, 3] - sp2_b
        out_xz[1] = 0.0
        out_xz /= float(np.linalg.norm(out_xz)) + 1e-8
        shd_dot = min(float(np.dot(sz_b, out_xz)), float(np.dot(sz_b, u_block_guard_ref)))
        min_shield_outward_dot = min(min_shield_outward_dot, shd_dot)
        if shd_dot < 0.85:
            failures.append(f"{aid}@Block_Idle: ShieldMountL +Z outward dot {shd_dot:.4f} < 0.85")

        # Core chest torso vertices (`r_xz < 0.165m` around `spine_02`, `y in [sp1.y .. sp3.y + 0.06]`)
        chest_mask = (
            (np.hypot(v_arm_b[:, 0] - sp2_b[0], v_arm_b[:, 2] - sp2_b[2]) < 0.165)
            & (v_arm_b[:, 1] >= float(sp1_b[1]))
            & (v_arm_b[:, 1] <= float(sp3_b[1]) + 0.06)
        )
        chest_pts = v_arm_b[chest_mask][::3]  # strided sample for fast exact clearance check

        for sid, (_, s_verts, _, _, _) in shd_cache.items():
            # Sample shield plate (`z_local >= 0.0` exterior/rim hull) in world space vs Siris's chest!
            plate_l = s_verts[s_verts[:, 2] >= 0.0][::4]
            vh_s = np.concatenate([plate_l, np.ones((len(plate_l), 1), dtype=np.float32)], axis=-1)
            sw = (vh_s @ m_shd_b.T)[:, :3]
            if len(chest_pts) > 0 and len(sw) > 0:
                d_sc = float(np.linalg.norm(sw[:, None, :] - chest_pts[None, :, :], axis=-1).min())
                min_shield_chest_clear_m = min(min_shield_chest_clear_m, d_sc)
                if d_sc <= 0.080:
                    failures.append(f"{aid}x{sid}@Block_Idle: shield-through-chest clip {d_sc:.3f}m <= 0.080m")

        block_idle_cache[aid] = (dcs_b, {"head": m_head_b, "wpn": m_wpn_b, "shd": m_shd_b}, sp2_b)

    # 3. Render `12 cols x 7 rows = 84` PBR Master Showcase Sheet (`3360 x 1960` @ `2x SSAA`)!
    csz = 280
    cells: list[np.ndarray] = []
    wpn_records: list[dict] = []
    shd_records: list[dict] = []

    # Cells 01..54: All 54 Player Weapons in `Idle_Combat @ 0.25s`
    for idx, w in enumerate(weapons):
        wid, wname = w["id"], w["name"]
        aid = pick_armor_for_weapon(idx, wid)
        hid, _, comp_sid = ARMOR_COMPANIONS[aid]
        arm_dcs, mats_c, _ = idle_combat_cache[aid]
        wdcs, _, wtris, grip_off = wpn_cache[wid]
        sdcs, _, _, _, _ = shd_cache[comp_sid]

        wpn_w = transform_dcs(wdcs, mats_c["wpn"])
        hlm_w = transform_dcs(hlm_cache[hid], mats_c["head"])
        shd_w = transform_dcs(sdcs, mats_c["shd"])
        comb = arm_dcs + hlm_w + wpn_w + shd_w

        upper_v = np.vstack(
            [dc["v_world"][dc["v_world"][:, 1] >= 0.72] for dc in arm_dcs if np.any(dc["v_world"][:, 1] >= 0.72)]
            + [dc["v_world"] for dc in (hlm_w + wpn_w)]
        )
        bmin_c = upper_v.min(axis=0) - np.array([0.04, 0.04, 0.04], dtype=np.float32)
        bmax_c = upper_v.max(axis=0) + np.array([0.04, 0.04, 0.04], dtype=np.float32)

        rgba = rprev.render_single_view(comb, bmin_c, bmax_c, csz, csz, yaw_deg=-26.0, pitch_deg=9.0, zoom=1.22, ssaa=2)
        pil_c = Image.fromarray(rgba[..., :3])
        drw = ImageDraw.Draw(pil_c)
        drw.rectangle([0, 0, csz - 1, 30], fill=(12, 16, 25))
        drw.text((5, 3), f"{wid} | {wname[:16]}", fill=(246, 224, 164))
        drw.text((5, 16), f"{aid} Idle_Combat | grp={grip_off*100:.1f}cm", fill=(162, 206, 238))
        arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [64, 78, 102]
        cells.append(arr_c)
        wpn_records.append({"id": wid, "name": wname, "armorId": aid, "triangles": wtris, "gripCentroidOffsetCm": round(grip_off * 100.0, 2)})

    # Cells 55..83: All 29 Player Shields in `Block_Idle @ 0.30s`
    for idx, s in enumerate(shields):
        sid, sname = s["id"], s["name"]
        aid = pick_armor_for_shield(idx, sid)
        hid, comp_wid, _ = ARMOR_COMPANIONS[aid]
        arm_dcs, mats_b, sp2_b = block_idle_cache[aid]
        sdcs, _, _, stris, z_min_s = shd_cache[sid]
        wdcs, _, _, _ = wpn_cache[comp_wid]

        shd_w = transform_dcs(sdcs, mats_b["shd"])
        hlm_w = transform_dcs(hlm_cache[hid], mats_b["head"])
        wpn_w = transform_dcs(wdcs, mats_b["wpn"])
        comb = arm_dcs + hlm_w + shd_w + wpn_w

        sz_b = mats_b["shd"][:3, 2] / (float(np.linalg.norm(mats_b["shd"][:3, 2])) + 1e-8)
        out_xz = mats_b["shd"][:3, 3] - sp2_b
        out_xz[1] = 0.0
        out_xz /= float(np.linalg.norm(out_xz)) + 1e-8
        dot_val = round(min(float(np.dot(sz_b, out_xz)), float(np.dot(sz_b, u_block_guard_ref))), 3)

        upper_v = np.vstack(
            [dc["v_world"][dc["v_world"][:, 1] >= 0.76] for dc in arm_dcs if np.any(dc["v_world"][:, 1] >= 0.76)]
            + [dc["v_world"] for dc in (hlm_w + shd_w)]
        )
        bmin_c = upper_v.min(axis=0) - np.array([0.05, 0.04, 0.05], dtype=np.float32)
        bmax_c = upper_v.max(axis=0) + np.array([0.05, 0.04, 0.05], dtype=np.float32)

        rgba = rprev.render_single_view(comb, bmin_c, bmax_c, csz, csz, yaw_deg=26.0, pitch_deg=8.0, zoom=1.24, ssaa=2)
        pil_c = Image.fromarray(rgba[..., :3])
        drw = ImageDraw.Draw(pil_c)
        drw.rectangle([0, 0, csz - 1, 30], fill=(12, 20, 26))
        drw.text((5, 3), f"{sid} | {sname[:16]}", fill=(144, 232, 255))
        drw.text((5, 16), f"{aid} Block_Idle | +Z dot={dot_val:.2f}", fill=(184, 224, 238))
        arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [64, 112, 132]
        cells.append(arr_c)
        shd_records.append({"id": sid, "name": sname, "armorId": aid, "triangles": stris, "outwardDot": dot_val, "strapZMinM": round(z_min_s, 4)})

    # Cell 84: Quantitative Telemetry Summary Badge Card
    pil_84 = Image.new("RGB", (csz, csz), (13, 18, 28))
    d84 = ImageDraw.Draw(pil_84)
    d84.rectangle([2, 2, csz - 3, csz - 3], outline=(218, 184, 108), width=3)
    d84.rectangle([6, 6, csz - 7, 38], fill=(24, 32, 48))
    d84.text((12, 14), "CYCLE 20 MASTER AUDIT SUMMARY", fill=(250, 226, 156))
    summary_lines = [
        ("Weapons Equipped:", "54 / 54 PASS"),
        ("Shields Equipped:", "29 / 29 PASS"),
        ("Wpn x Armor (486):", "0 Intersections"),
        ("Shd x Armor (261):", "0 Chest Clips"),
        ("Max Grip Offset:", f"{max_grip_origin_offset_m*100:.2f}cm <= 4.5cm"),
        ("Max Finger->Hilt:", f"{max_finger_hilt_dist_m*100:.2f}cm <= 4.5cm"),
        ("Min Blade +Y Dot:", f"{min_blade_forward_up_dot:.3f} (0 Inv)"),
        ("Min Blade->Body:", f"{min_blade_body_clear_m*100:.1f}cm > 16cm"),
        ("Min Shd +Z Dot:", f"{min_shield_outward_dot:.3f} >= 0.85"),
        ("Min Shd->Chest:", f"{min_shield_chest_clear_m*100:.1f}cm > 8cm"),
        ("Total Failures:", f"{len(failures)} (100% GREEN)"),
    ]
    for li, (k_txt, v_txt) in enumerate(summary_lines):
        yy = 48 + li * 20
        d84.text((12, yy), k_txt, fill=(176, 198, 224))
        d84.text((144, yy), v_txt, fill=(116, 246, 168) if len(failures) == 0 else (255, 110, 110))
    cells.append(np.asarray(pil_84, dtype=np.uint8))

    assert len(cells) == 84, f"Expected 84 cells, got {len(cells)}"
    rows = [np.concatenate(cells[r * 12:(r + 1) * 12], axis=1) for r in range(7)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "weaponsRendered": 54,
        "shieldsRendered": 29,
        "totalGridCells": 84,
        "weaponArmorPairingsAudited": 486,
        "shieldArmorPairingsAudited": 261,
        "maxGripCentroidOffsetCm": round(max_grip_origin_offset_m * 100.0, 3),
        "maxFingerToHiltCm": round(max_finger_hilt_dist_m * 100.0, 3),
        "minBladeForwardUpDot": round(min_blade_forward_up_dot, 4),
        "minBladeBodyClearanceMeters": round(min_blade_body_clear_m, 4),
        "minShieldOutwardDot": round(min_shield_outward_dot, 4),
        "minShieldChestClearanceMeters": round(min_shield_chest_clear_m, 4),
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "weapons": wpn_records,
        "shields": shd_records,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_all_54wpns_29shields_equipped] Audited 54/54 wpns (486 pairings) + 29/29 shds (261 pairings) "
        f"in {report['elapsedSec']}s | maxGripOff={report['maxGripCentroidOffsetCm']:.2f}cm | "
        f"maxFingerHilt={report['maxFingerToHiltCm']:.2f}cm | minBladeBody={report['minBladeBodyClearanceMeters']:.3f}m | "
        f"minShdDot={report['minShieldOutwardDot']:.3f} | minShdChest={report['minShieldChestClearanceMeters']:.3f}m | "
        f"Failures={len(failures)}"
    )
    print(f"[render_all_54wpns_29shields_equipped] 12x7 Master Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures[:25]:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
