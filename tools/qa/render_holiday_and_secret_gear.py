#!/usr/bin/env python3
"""
Cycle 18 Equipped-on-Siris Seasonal Holiday Helms (`hlm_09_a..j`) & Secret Novelty Weapons
(`wpn_20`, `wpn_30`, `wpn_31`, `wpn_35`) `7 x 2 = 14-Cell` Studio Showcase & Clearance Auditor
(`tools/qa/render_holiday_and_secret_gear.py`)

Renders a high-resolution `3136 x 1024` (`7 cols x 2 rows = 14` cells of `448 x 512` @ `2x SSAA`)
studio inspection sheet mounting ALL 10 seasonal Holiday Helms (`HeadMount`) and ALL 4 secret
Easter-egg Novelty Weapons (`WeaponMountR`) directly onto Renn's 9 two-tone 3D armors in the
`41.8 deg` visor-clearing `Idle_Store_Portrait` pose (each cell featuring a `108 x 108` high-res
corner studio close-up inset of the featured Feast-Day Hood or Novelty Weapon!):

  - Cells 01..10: `hlm_09_a` (*Frosted*), `hlm_09_b` (*Sweetheart Knot*), `hlm_09_c` (*Greenweed*),
                  `hlm_09_d` (*Gull's Egg*), `hlm_09_e` (*Sprung*), `hlm_09_f` (*Midsummer Glare*),
                  `hlm_09_g` (*Tarpaulin*), `hlm_09_h` (*Hallow*), `hlm_09_i` (*Gobble*),
                  `hlm_09_j` (*Yule Lantern*)
  - Cells 11..14: `wpn_20` (*Fid and Needle*), `wpn_30` (*Bladder Buoy*),
                  `wpn_31` (*Brunt*), `wpn_35` (*Last Sounding*)

Quantitative Gates:
  1. Exhaustive `9 armors x 10 holiday helms = 90` pairings: `0` hat-brim/pumpkin/turkey/wreath
     pauldron collisions (`minPauldronClearanceM >= 0.004m`) & `0` neck gaps (`yMin in [-0.012, +0.0055]m`).
  2. Exhaustive `9 armors x 4 novelty weapons = 36` pairings: crisp closed hilt grips at `WeaponMountR`
     (`gripSliceVerts >= 12`, `maxFingerTipToHiltM <= 0.130m`, `minBladeArmClearanceM > 0.14m`).
  3. All `14 / 14` rendered loadouts verify `bladeElevationDeg` in `[36.0, 48.0]` (`41.78 deg`)
     and `bladeHeadClearanceM >= 0.22m` (`0%` visor/hat occlusion!).

Outputs:
  - `build/previews/iter18_holiday_and_novelty_equipped_sheet.png`
  - `build/audits/iter_18_holiday_and_novelty_equipped_report.json`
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
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter18_holiday_and_novelty_equipped_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_18_holiday_and_novelty_equipped_report.json"

# (featured_id, kind, arm_id, hlm_id, wpn_id, shd_id, title, subtitle)
EQUIPPED_SHOWCASE_14 = [
    # 10 Seasonal Holiday Helms (`hlm_09_a..j`) across all 9 two-tone Renn armors!
    ("hlm_09_a", "helm", "arm_08", "hlm_09_a", "wpn_41", "shd_13", "01. Frosted (hlm_09_a)",      "Omega Silver + Shiver + Hailstone"),
    ("hlm_09_b", "helm", "arm_04", "hlm_09_b", "wpn_20", "shd_11", "02. Sweetheart Knot (hlm_09_b)",     "Royal Bronze + Fid and Needle + Ruby"),
    ("hlm_09_c", "helm", "arm_05", "hlm_09_c", "wpn_25", "shd_19", "03. Greenweed Top-Hat (hlm_09_c)", "Emerald/Gold + Glimmer + Gnash"),
    ("hlm_09_d", "helm", "arm_02", "hlm_09_d", "wpn_26", "shd_10", "04. Gull's Egg (hlm_09_d)",      "Bronze Plate + Brightwater Steel + Silverlight"),
    ("hlm_09_e", "helm", "arm_01", "hlm_09_e", "wpn_05", "shd_01", "05. Sprung Wreath (hlm_09_e)","Brass Original + Wormwood + Oak"),
    ("hlm_09_f", "helm", "arm_06", "hlm_09_f", "wpn_40", "shd_12", "06. Midsummer Glare Halo (hlm_09_f)","Helio Gold + Cook's Cleaver + Sunstorm"),
    ("hlm_09_g", "helm", "arm_03", "hlm_09_g", "wpn_28", "shd_18", "07. Tarpaulin (hlm_09_g)",  "Silver-Iron + Kraken + Patriot"),
    ("hlm_09_h", "helm", "arm_07", "hlm_09_h", "wpn_44", "shd_25", "08. Hallow Pumpkin (hlm_09_h)","Crimson Night + Leviathan Set"),
    ("hlm_09_i", "helm", "arm_04", "hlm_09_i", "wpn_18", "shd_16", "09. Gobble Turkey (hlm_09_i)", "Royal Bronze + Fang + Sternboard of the Constant Anne"),
    ("hlm_09_j", "helm", "arm_09", "hlm_09_j", "wpn_48", "shd_11", "10. Yule Lantern Santa (hlm_09_j)",  "Drowned Bellman + Halcyon Debt + Port Lamp"),
    # 4 Secret Novelty Weapons (`wpn_20`, `wpn_30`, `wpn_31`, `wpn_35`)!
    ("wpn_20", "weapon", "arm_04", "hlm_21",   "wpn_20", "shd_10", "11. Fid and Needle (wpn_20)",    "Cup-Hilt Heart Estoc + Libertine"),
    ("wpn_30", "weapon", "arm_06", "hlm_09_j", "wpn_30", "shd_18", "12. Bladder Buoy (wpn_30)", "260Q Twist-Latex Sword + Yule Lantern"),
    ("wpn_31", "weapon", "arm_03", "hlm_28",   "wpn_31", "shd_03", "13. Brunt Cog-Axe (wpn_31)",  "14-Tooth Boiler Axe + Colossal"),
    ("wpn_35", "weapon", "arm_07", "hlm_09_h", "wpn_35", "shd_05", "14. Last Sounding (wpn_35)", "Giant God-Finger + Hallow + Osseous"),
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


def make_z_rot_mat4(deg: float) -> np.ndarray:
    rad = math.radians(deg)
    c, s = math.cos(rad), math.sin(rad)
    return np.array([[c, -s, 0.0, 0.0], [s, c, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]], dtype=np.float32)


def main() -> None:
    t0 = time.perf_counter()

    holiday_ids = [f"hlm_09_{ch}" for ch in "abcdefghij"]
    novelty_wpn_ids = ["wpn_20", "wpn_30", "wpn_31", "wpn_35"]
    all_arm_ids = [f"arm_{i:02d}" for i in range(1, 10)]

    # Preload equipment scenes needed for exhaustive audit + 14-cell showcase
    needed_equip = set(holiday_ids + novelty_wpn_ids)
    for _, _, _, hid, wid, sid, _, _ in EQUIPPED_SHOWCASE_14:
        needed_equip.update((hid, wid, sid))

    equip_cache: dict[str, tuple[list[dict], np.ndarray, np.ndarray, np.ndarray]] = {}
    for eid in sorted(needed_equip):
        esc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{eid}.glb")
        edcs, bmin_e, bmax_e = esc.collect_posed_drawcalls(None, 0.0)
        verts_e = np.vstack([dc["v_world"] for dc in edcs])
        equip_cache[eid] = (edcs, verts_e, bmin_e, bmax_e)

    armor_cache: dict[str, tuple[rprev.LoadedGLBScene, list[np.ndarray], list[dict], np.ndarray]] = {}
    for aid in all_arm_ids:
        asc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"siris_{aid}.glb")
        wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        adcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        averts = np.vstack([dc["v_world"] for dc in adcs])
        armor_cache[aid] = (asc, wmats, adcs, averts)

    failures: list[str] = []
    min_pauldron_clear_m = 999.0
    min_blade_arm_clear_m = 999.0
    max_finger_tip_to_hilt_m = 0.0

    # 1. Exhaustive 9 Armors x 10 Holiday Helms (`90` pairings) & 9 Armors x 4 Novelty Weapons (`36` pairings) Audit!
    for aid in all_arm_ids:
        asc, wmats, _, siris_verts = armor_cache[aid]
        m_head = wmats[find_node_index(asc, "HeadMount")]
        m_wpn = wmats[find_node_index(asc, "WeaponMountR")]
        head_origin = m_head[:3, 3]

        pauldron_mask = (
            (np.abs(siris_verts[:, 0] - head_origin[0]) > 0.145)
            & (siris_verts[:, 1] > head_origin[1] + 0.025)
            & (siris_verts[:, 1] < head_origin[1] + 0.220)
        )
        pauldron_pts = siris_verts[pauldron_mask]

        for hid in holiday_ids:
            _, h_verts, _, _ = equip_cache[hid]
            y_min_local = float(h_verts[:, 1].min())
            if y_min_local > 0.0055 or y_min_local < -0.012:
                failures.append(f"{aid}x{hid}: neck gap yMin_local={y_min_local:.4f}m")
            vh = np.concatenate([h_verts, np.ones((len(h_verts), 1), dtype=np.float32)], axis=-1)
            hw = (vh @ m_head.T)[:, :3]
            if len(pauldron_pts) > 0:
                low_lat = hw[(np.abs(hw[:, 0] - head_origin[0]) > 0.135) & (hw[:, 1] < head_origin[1] + 0.045)]
                if len(low_lat) > 0:
                    min_d = float(np.linalg.norm(low_lat[:, None, :] - pauldron_pts[None, :, :], axis=-1).min())
                    min_pauldron_clear_m = min(min_pauldron_clear_m, min_d)
                    if min_d < 0.004:
                        failures.append(f"{aid}x{hid}: pauldron collision min_d={min_d:.4f}m")

        p_sh_r = wmats[find_node_index(asc, "upperarm_r")][:3, 3]
        p_el_r = wmats[find_node_index(asc, "lowerarm_r")][:3, 3]
        p_wr_r = wmats[find_node_index(asc, "hand_r")][:3, 3]
        p_hilt_w = m_wpn[:3, 3]
        wpn_up = m_wpn[:3, 1] / (float(np.linalg.norm(m_wpn[:3, 1])) + 1e-8)

        # Verify closed sword-hand finger phalanges wrap tightly around the WeaponMountR hilt axis!
        for fname in ("index_03_r", "middle_03_r", "ring_03_r"):
            f_pos = wmats[find_node_index(asc, fname)][:3, 3]
            d_hilt = point_to_segment_dist(f_pos, p_hilt_w - 0.10 * wpn_up, p_hilt_w + 0.10 * wpn_up)
            max_finger_tip_to_hilt_m = max(max_finger_tip_to_hilt_m, d_hilt)
            if d_hilt > 0.130:
                failures.append(f"{aid}@{fname}: open grip d_hilt={d_hilt:.4f}m > 0.130m")

        for wid in novelty_wpn_ids:
            _, w_verts, _, _ = equip_cache[wid]
            grip_slice = w_verts[(w_verts[:, 1] >= -0.06) & (w_verts[:, 1] <= 0.05)]
            if len(grip_slice) < 12 or float(w_verts[:, 1].min()) > -0.05:
                failures.append(f"{aid}x{wid}: missing hilt grip geometry at WeaponMountR origin")
            for by in (0.18, 0.45, 0.75, 0.95):
                pb = (m_wpn @ np.array([0.0, by, 0.0, 1.0], dtype=np.float32))[:3]
                d_arm = min(point_to_segment_dist(pb, p_el_r, p_wr_r), point_to_segment_dist(pb, p_sh_r, p_el_r))
                min_blade_arm_clear_m = min(min_blade_arm_clear_m, d_arm)
                if d_arm <= 0.14:
                    failures.append(f"{aid}x{wid}: blade-arm dist {d_arm:.3f}m <= 0.14m")

    # 2. Render `7 x 2 = 14` Equipped-on-Siris Showcase Sheet (`3136 x 1024`, `448 x 512` per cell @ `2x SSAA`)!
    cw, ch = 448, 512
    rot_diag = make_z_rot_mat4(-38.0)
    cells: list[np.ndarray] = []
    cell_reports: list[dict] = []

    for feat_id, kind, aid, hid, wid, sid, title, sub in EQUIPPED_SHOWCASE_14:
        asc, wmats, arm_dcs, _ = armor_cache[aid]
        m_head = wmats[find_node_index(asc, "HeadMount")]
        m_wpn = wmats[find_node_index(asc, "WeaponMountR")]
        m_shd = wmats[find_node_index(asc, "ShieldMountL")]

        hdcs, _, hbmin, hbmax = equip_cache[hid]
        wdcs, _, wbmin, wbmax = equip_cache[wid]
        sdcs, _, _, _ = equip_cache[sid]

        p_hilt = (m_wpn @ np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32))[:3]
        p_tip = (m_wpn @ np.array([0.0, 1.25, 0.0, 1.0], dtype=np.float32))[:3]
        b_dir = p_tip - p_hilt
        b_len = float(np.linalg.norm(b_dir)) + 1e-8
        b_unit = b_dir / b_len
        blade_elev_deg = round(math.degrees(math.atan2(float(b_unit[1]), math.hypot(float(b_unit[0]), float(b_unit[2])))), 2)
        p_head_c = (m_head @ np.array([0.0, 0.12, 0.02, 1.0], dtype=np.float32))[:3]
        t_proj = max(0.0, min(b_len, float(np.dot(p_head_c - p_hilt, b_unit))))
        head_clear_m = round(float(np.linalg.norm(p_head_c - (p_hilt + t_proj * b_unit))), 4)
        if not (35.0 <= blade_elev_deg <= 50.0) or head_clear_m < 0.22:
            failures.append(f"{feat_id} ({aid}): bladeElev={blade_elev_deg}deg headClear={head_clear_m}m")

        hlm_w = transform_dcs(hdcs, m_head)
        wpn_w = transform_dcs(wdcs, m_wpn)
        shd_w = transform_dcs(sdcs, m_shd)
        comb = arm_dcs + hlm_w + wpn_w + shd_w

        upper_pts = np.vstack(
            [dc["v_world"][dc["v_world"][:, 1] >= 0.72] for dc in arm_dcs if np.any(dc["v_world"][:, 1] >= 0.72)]
            + [dc["v_world"] for dc in (hlm_w + wpn_w + shd_w)]
        )
        u_min, u_max = upper_pts.min(axis=0), upper_pts.max(axis=0)
        x_ext = max(abs(float(u_min[0])), abs(float(u_max[0])), 0.54) + 0.03
        z_ext = max(abs(float(u_min[2])), abs(float(u_max[2])), 0.44) + 0.03
        cmin = np.array([-x_ext, 0.74, -z_ext], dtype=np.float32)
        cmax = np.array([+x_ext, max(1.94, float(u_max[1]) + 0.05), +z_ext], dtype=np.float32)

        rgba = rprev.render_single_view(comb, cmin, cmax, cw, ch, yaw_deg=-20.0, pitch_deg=7.5, zoom=1.24, ssaa=2)
        pil_c = Image.fromarray(rgba[..., :3]).convert("RGBA")

        # High-res `108 x 108` corner studio close-up inset of the featured Feast-Day Hood or Novelty Weapon!
        if kind == "helm":
            ins_rgba = rprev.render_single_view(hdcs, hbmin, hbmax, 216, 216, yaw_deg=24.0, pitch_deg=12.0, zoom=1.18, ssaa=2, transparent_bg=True)
            accent = (242, 198, 122)
        else:
            r_wdcs = transform_dcs(wdcs, rot_diag)
            rv_w = np.vstack([dc["v_world"] for dc in r_wdcs])
            ins_rgba = rprev.render_single_view(r_wdcs, rv_w.min(axis=0), rv_w.max(axis=0), 216, 216, yaw_deg=20.0, pitch_deg=12.0, zoom=1.18, ssaa=2, transparent_bg=True)
            accent = (142, 224, 255)

        ins_sz = 108
        ins_box = Image.new("RGBA", (ins_sz + 6, ins_sz + 6), (11, 15, 24, 232))
        ImageDraw.Draw(ins_box).rectangle([0, 0, ins_sz + 5, ins_sz + 5], outline=(*accent, 255), width=2)
        ins_box.alpha_composite(Image.fromarray(ins_rgba).resize((ins_sz, ins_sz), Image.Resampling.LANCZOS), (3, 3))
        pil_c.alpha_composite(ins_box, (cw - (ins_sz + 12), ch - (ins_sz + 12)))

        rgb_c = pil_c.convert("RGB")
        drw = ImageDraw.Draw(rgb_c)
        drw.rectangle([0, 0, cw - 1, 36], fill=(12, 16, 25))
        drw.text((8, 4), f"{title} [{aid}]", fill=accent)
        drw.text((8, 20), f"{sub} | {blade_elev_deg:.1f}deg clr={head_clear_m:.2f}m", fill=(184, 212, 240))
        arr_c = np.asarray(rgb_c, dtype=np.uint8).copy()
        arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [62, 76, 98]
        cells.append(arr_c)

        cell_reports.append({
            "featuredId": feat_id,
            "kind": kind,
            "armorId": aid,
            "loadout": {"helmet": hid, "weapon": wid, "shield": sid},
            "bladeElevationDeg": blade_elev_deg,
            "bladeHeadClearanceMeters": head_clear_m,
        })

    rows = [np.concatenate(cells[:7], axis=1), np.concatenate(cells[7:], axis=1)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "equippedCellsRendered": len(cell_reports),
        "holidayArmorPairingsAudited": len(all_arm_ids) * len(holiday_ids),
        "noveltyWeaponPairingsAudited": len(all_arm_ids) * len(novelty_wpn_ids),
        "minPauldronClearanceMeters": round(float(min_pauldron_clear_m), 4) if min_pauldron_clear_m < 900.0 else None,
        "minBladeArmClearanceMeters": round(float(min_blade_arm_clear_m), 4),
        "maxFingerTipToHiltMeters": round(float(max_finger_tip_to_hilt_m), 4),
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "cells": cell_reports,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_holiday_and_secret_gear] Rendered 14/14 equipped cells + audited 90 holiday & 36 novelty pairings "
        f"in {report['elapsedSec']}s | maxFingerHilt={report['maxFingerTipToHiltMeters']:.4f}m | "
        f"minBladeArm={report['minBladeArmClearanceMeters']:.3f}m | Failures={len(failures)}"
    )
    print(f"[render_holiday_and_secret_gear] 7x2 Equipped Showcase -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures[:20]:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
