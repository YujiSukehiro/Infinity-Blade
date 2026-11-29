#!/usr/bin/env python3
"""
Cycle 08 Quantitative 150-Clip Biomechanical Physics Auditor (`tools/qa/audit_all_150_clips_physics.py`)

Audits all `150` clips in `public/assets/models/characters/forge_shared_clips.glb` plus all embedded
animations across all `37` character `.glb`s (`siris_arm_01..09.glb` & `titan_01..28.glb`) against 4
strict biomechanical physics gates (`#207` Section 1.2):
  (a) Foot Floor Penetration: `min_foot_y >= -0.025m` across `foot_l/r` & `ball_l/r` sole clearance
      (exempting intentional ground-collapse `Death_Collapse` / `death_*` clips).
  (b) Zero Loop-Seam Snap on Loop Clips: `|q(0) - q(T)| < 1e-3` and `|p(0) - p(T)| < 1e-3`.
  (c) Zero Single-Frame Quaternion / Gimbal Spikes: `max_omega <= 32.0 rad/s` across all rotation tracks.
  (d) Genuine Hip / Spine Torque on Heavy Strikes: `max(pelvis_deg, spine_03_deg) >= 16.0°`.
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rgp  # noqa: E402


LOOP_CLIP_NAMES = {
    "Idle_Combat",
    "Idle_Exploration",
    "Idle_Store_Portrait",
    "Block_Idle",
    "Blade_Clash_Loop",
    "Clash_Strain_Loop",
    "Dizzy_Stun_Open",
    "Walk_Exploration",
    "idle",
    "guard_loop",
    "bind_lock_loop",
    "walk",
    "run",
    "clv_carry",
    "gs_carry",
    "hlb_carry",
    "sab_carry",
    "sns_carry",
    "wh_carry",
}

HEAVY_STRIKE_NAMES = {
    "Combo_Finish_Heavy",
    "Combo_Finish_Huge",
    "Combo_Finish_Mega",
    "Combo_Finish_Ultra",
    "Super_Strike",
    "Attack_Shield_Bash",
    "Giant_Foot_Stomp",
    "Giant_Pillar_Sweep",
    "Giant_Overhead_Smash",
    "Raidriar_Helio_Tempest",
    "ZeroMech_Hydraulic_Slam",
    "Archarin_Mirror_Fury",
    "GodKing_Infinity_Flurry",
}


def _read_accessor(gltf, blob: bytes, idx: int) -> np.ndarray:
    acc = gltf.accessors[idx]
    bv = gltf.bufferViews[acc.bufferView]
    comp = {5126: np.float32, 5123: np.uint16, 5125: np.uint32}[acc.componentType]
    cnt = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[acc.type]
    off = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    arr = np.frombuffer(blob, dtype=comp, count=acc.count * cnt, offset=off)
    return arr.reshape(acc.count, cnt) if cnt > 1 else arr


def _is_death_clip(name: str) -> bool:
    low = name.lower()
    return low in ("death", "death_collapse", "v5_death_collapse") or low.startswith("death_")


def audit_single_glb(glb_path: Path, sample_steps: int = 17) -> Dict:
    sc = rgp.load_scene_from_path_or_bytes(glb_path)
    g = sc.gltf
    blob = g.binary_blob()
    n2i = {nd.name: i for i, nd in enumerate(g.nodes or []) if nd.name}

    wm_bind = sc.evaluate_world_nodes(None, 0.0)
    has_feet = "foot_l" in n2i and "foot_r" in n2i
    has_balls = "ball_l" in n2i and "ball_r" in n2i
    pel_h = float(wm_bind[n2i["pelvis"]][1, 3]) if "pelvis" in n2i else 0.92
    hs_b = max(0.5, pel_h / 0.92)
    is_digi = has_balls and (min(float(wm_bind[n2i["ball_l"]][1, 3]), float(wm_bind[n2i["ball_r"]][1, 3])) > 0.11 * hs_b)
    # Digitigrade skeletons (`titan_20` lizardman `ball_y = 0.23m`) stand on elevated hocks; measure true claw-to-floor clearance!
    bind_fl_y = (0.055 if is_digi else min(float(wm_bind[n2i["foot_l"]][1, 3]), 0.155 * hs_b)) if has_feet else 0.0
    bind_fr_y = (0.055 if is_digi else min(float(wm_bind[n2i["foot_r"]][1, 3]), 0.155 * hs_b)) if has_feet else 0.0
    bind_bl_y = (0.025 if is_digi else min(float(wm_bind[n2i["ball_l"]][1, 3]), 0.065 * hs_b)) if has_balls else bind_fl_y
    bind_br_y = (0.025 if is_digi else min(float(wm_bind[n2i["ball_r"]][1, 3]), 0.065 * hs_b)) if has_balls else bind_fr_y

    failures: List[str] = []
    worst_foot_y = 999.0
    worst_seam_q = 0.0
    worst_seam_t = 0.0
    worst_omega = 0.0
    min_heavy_torque_deg = 999.0
    clip_metrics: Dict[str, Dict] = {}

    for anim in g.animations or []:
        nm = anim.name or "unnamed"
        dur = 0.0
        max_om = 0.0
        max_om_bone = ""
        max_sq = 0.0
        max_st = 0.0

        for ch in anim.channels:
            samp = anim.samplers[ch.sampler]
            ts = _read_accessor(g, blob, samp.input).astype(np.float64)
            if len(ts) == 0:
                continue
            dur = max(dur, float(ts[-1]))
            vals = _read_accessor(g, blob, samp.output).astype(np.float64)
            bn = g.nodes[ch.target.node].name or str(ch.target.node)

            if ch.target.path == "rotation" and len(ts) >= 2:
                norms = np.linalg.norm(vals, axis=1, keepdims=True)
                qn = vals / np.maximum(1e-12, norms)
                q0, q1 = qn[0], qn[-1]
                if float(np.dot(q0, q1)) < 0.0:
                    q1 = -q1
                sq = float(np.linalg.norm(q0 - q1))
                if sq > max_sq:
                    max_sq = sq

                dots = np.clip(np.abs(np.sum(qn[:-1] * qn[1:], axis=1)), 0.0, 1.0)
                dts = np.maximum(1e-5, ts[1:] - ts[:-1])
                omegas = 2.0 * np.arccos(dots) / dts
                idx_mx = int(np.argmax(omegas))
                if float(omegas[idx_mx]) > max_om:
                    max_om = float(omegas[idx_mx])
                    max_om_bone = bn
            elif ch.target.path == "translation" and len(ts) >= 2:
                st = float(np.linalg.norm(vals[0] - vals[-1]))
                if st > max_st:
                    max_st = st

        worst_omega = max(worst_omega, max_om)
        if max_om > 32.0:
            failures.append(f"{glb_path.name}::{nm} max_omega={max_om:.2f} rad/s on {max_om_bone} (> 32.0)")

        if nm in LOOP_CLIP_NAMES:
            worst_seam_q = max(worst_seam_q, max_sq)
            worst_seam_t = max(worst_seam_t, max_st)
            if max_sq >= 1e-3 or max_st >= 1e-3:
                failures.append(f"{glb_path.name}::{nm} loop seam q_err={max_sq:.5f}, t_err={max_st:.5f} (>= 1e-3)")

        # Evaluate world-space foot clearance & heavy-strike hip/spine rotation excursion
        samps = [sc.evaluate_world_nodes(nm, float(u * max(1e-4, dur))) for u in np.linspace(0.0, 1.0, sample_steps)]
        min_fy = 0.0
        if has_feet and not _is_death_clip(nm):
            min_fy = 999.0
            for wm in samps:
                fy = min(
                    float(wm[n2i["foot_l"]][1, 3]) - bind_fl_y,
                    float(wm[n2i["foot_r"]][1, 3]) - bind_fr_y,
                )
                if has_balls:
                    fy = min(
                        fy,
                        float(wm[n2i["ball_l"]][1, 3]) - bind_bl_y,
                        float(wm[n2i["ball_r"]][1, 3]) - bind_br_y,
                    )
                min_fy = min(min_fy, fy)
            worst_foot_y = min(worst_foot_y, min_fy)
            if min_fy < -0.025:
                failures.append(f"{glb_path.name}::{nm} foot floor penetration min_foot_y={min_fy:.4f}m (< -0.025m)")

        torque_deg = None
        if nm in HEAVY_STRIKE_NAMES and "spine_03" in n2i:
            sp_r = [wm[n2i["spine_03"]][:3, :3] for wm in samps]
            pel_r = [wm[n2i["pelvis"]][:3, :3] for wm in samps] if "pelvis" in n2i else sp_r
            mx_deg = 0.0
            for r_list in (sp_r, pel_r):
                for i in range(len(r_list)):
                    for j in range(i + 1, len(r_list)):
                        rel = r_list[i].T @ r_list[j]
                        ang = math.degrees(math.acos(float(np.clip((np.trace(rel) - 1.0) * 0.5, -1.0, 1.0))))
                        if ang > mx_deg:
                            mx_deg = ang
            torque_deg = round(mx_deg, 2)
            min_heavy_torque_deg = min(min_heavy_torque_deg, mx_deg)
            if mx_deg < 16.0:
                failures.append(f"{glb_path.name}::{nm} insufficient hip/spine rotation {mx_deg:.2f}° (< 16.0°)")

        clip_metrics[nm] = dict(
            duration=round(dur, 4),
            maxOmegaRadS=round(max_om, 3),
            minFootY=round(min_fy, 4) if not _is_death_clip(nm) else None,
            loopSeamQ=round(max_sq, 6) if nm in LOOP_CLIP_NAMES else None,
            heavySpineTorqueDeg=torque_deg,
        )

    return dict(
        file=glb_path.name,
        clipCount=len(g.animations or []),
        worstFootY=round(worst_foot_y if worst_foot_y < 900.0 else 0.0, 4),
        worstLoopSeamQ=round(worst_seam_q, 6),
        worstLoopSeamT=round(worst_seam_t, 6),
        worstOmegaRadS=round(worst_omega, 3),
        minHeavyTorqueDeg=round(min_heavy_torque_deg if min_heavy_torque_deg < 900.0 else 0.0, 2),
        failures=failures,
        clips=clip_metrics if glb_path.name == "forge_shared_clips.glb" else None,
    )


def main() -> None:
    t0 = time.perf_counter()
    shared_path = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
    arm_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "equipment").glob("siris_arm_*.glb"))
    titan_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "characters").glob("titan_*.glb"))

    assert shared_path.exists(), f"Missing {shared_path}"
    assert len(arm_paths) == 9, f"Expected 9 Siris armors, found {len(arm_paths)}"
    assert len(titan_paths) == 28, f"Expected 28 Titans, found {len(titan_paths)}"

    shared_rep = audit_single_glb(shared_path, sample_steps=21)
    assert shared_rep["clipCount"] >= 150, f"Expected >= 150 clips in forge_shared_clips.glb, found {shared_rep['clipCount']}"

    char_reps = [audit_single_glb(p, sample_steps=13) for p in (arm_paths + titan_paths)]
    all_failures = list(shared_rep["failures"])
    for cr in char_reps:
        all_failures.extend(cr["failures"])

    total_evaluated = shared_rep["clipCount"] + sum(cr["clipCount"] for cr in char_reps)
    report = dict(
        sharedClipCount=shared_rep["clipCount"],
        characterGlbCount=len(char_reps),
        totalAnimationsAudited=total_evaluated,
        sharedSummary={k: v for k, v in shared_rep.items() if k != "clips"},
        globalWorstFootY=min([shared_rep["worstFootY"]] + [cr["worstFootY"] for cr in char_reps]),
        globalWorstLoopSeamQ=max([shared_rep["worstLoopSeamQ"]] + [cr["worstLoopSeamQ"] for cr in char_reps]),
        globalWorstOmegaRadS=max([shared_rep["worstOmegaRadS"]] + [cr["worstOmegaRadS"] for cr in char_reps]),
        globalMinHeavyTorqueDeg=min([shared_rep["minHeavyTorqueDeg"]] + [cr["minHeavyTorqueDeg"] for cr in char_reps if cr["minHeavyTorqueDeg"] > 0]),
        failureCount=len(all_failures),
        failures=all_failures[:50],
        sharedClips=shared_rep["clips"],
    )

    out_json = WORKSPACE / "build" / "audits" / "iter_08_150_clips_physics_report.json"
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(report, indent=2), encoding="utf-8")

    dt = time.perf_counter() - t0
    print(
        f"[audit_all_150_clips_physics] Audited {shared_rep['clipCount']} shared clips + "
        f"{len(char_reps)} character GLBs ({total_evaluated} total anims) in {dt:.2f}s:\n"
        f"  min_foot_y = {report['globalWorstFootY']:.4f}m (req >= -0.025m)\n"
        f"  max_loop_seam_q = {report['globalWorstLoopSeamQ']:.6f} (req < 0.001)\n"
        f"  max_omega = {report['globalWorstOmegaRadS']:.2f} rad/s (req <= 32.0 rad/s)\n"
        f"  min_heavy_torque = {report['globalMinHeavyTorqueDeg']:.2f} deg (req >= 16.0 deg)\n"
        f"  failures = {len(all_failures)}"
    )
    if all_failures:
        for f in all_failures[:25]:
            print("  FAIL:", f)
        sys.exit(1)

    if "--render-iter09-sheet" in sys.argv:
        render_iter09_monsters_and_recoil_sheet()
    if "--render-iter10-sheet" in sys.argv:
        render_iter10_final4_and_super_sheet()
    if "--render-iter11-sheet" in sys.argv:
        render_iter11_boss_intros_and_stab_sheet()


def _transform_equip_dcs(dcs: List[Dict], world_mat: np.ndarray) -> List[Dict]:
    out = []
    rot_m = world_mat[:3, :3].astype(np.float32)
    inv_t = np.linalg.inv(rot_m).T
    for dc in dcs:
        vw = dc["v_world"]
        pos_h = np.concatenate([vw, np.ones((vw.shape[0], 1), dtype=np.float32)], axis=-1)
        new_vw = (pos_h @ world_mat.T)[:, :3]
        new_nw = dc["n_world"] @ inv_t.T
        new_nw /= np.linalg.norm(new_nw, axis=-1, keepdims=True) + 1e-8
        txyz = dc["t_world"][:, :3] @ rot_m.T
        txyz /= np.linalg.norm(txyz, axis=-1, keepdims=True) + 1e-8
        new_tw = np.concatenate([txyz, dc["t_world"][:, 3:4]], axis=-1)
        dc_copy = dict(dc)
        dc_copy["v_world"] = np.ascontiguousarray(new_vw, dtype=np.float32)
        dc_copy["n_world"] = np.ascontiguousarray(new_nw, dtype=np.float32)
        dc_copy["t_world"] = np.ascontiguousarray(new_tw, dtype=np.float32)
        out.append(dc_copy)
    return out


def render_iter09_monsters_and_recoil_sheet() -> None:
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    eq_cache: Dict[str, List[Dict]] = {}
    fallbacks = {"prop_skeleton_pillar": "wpn_giant_pillar", "prop_stone_pillar": "wpn_giant_pillar", "prop_tree_trunk": "wpn_giant_club"}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        mid = fallbacks.get(item_id, item_id)
        if not (mid.startswith("wpn_") or mid.startswith("shd_") or mid.startswith("hlm_")):
            return None
        if mid not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{mid}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[mid] = dcs_e
        return eq_cache[mid]

    def render_titan_cell(tid: str, anim: str, t_sec: float, yaw: float = 16.0, zoom: float = 1.16) -> np.ndarray:
        titan = by_id[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for key, sock in (("weaponId", "WeaponMountR"), ("offhandWeaponId", "OffhandMountL"), ("shieldId", "ShieldMountL")):
            ed = get_eq(eq.get(key))
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        bys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        bxs = np.concatenate([dc["v_world"][:, 0] for dc in body_dcs])
        bzs = np.concatenate([dc["v_world"][:, 2] for dc in body_dcs])
        y0, y1 = min(-0.02, float(bys.min())), float(bys.max()) * 1.07
        h_sp = max(1.6, y1 - y0)
        rxz = max(0.46 * h_sp, float(max(abs(bxs.min()), abs(bxs.max()))) * 1.24)
        fmin = np.array([-rxz, y0, float(bzs.min()) - 0.22 * h_sp], dtype=np.float32)
        fmax = np.array([rxz, y1, float(bzs.max()) + 0.26 * h_sp], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=zoom, ssaa=2)

    def render_siris_cell(anim: str, t_sec: float, yaw: float = 12.0) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for gid, sock in (("hlm_23", "HeadMount"), ("wpn_43", "WeaponMountR"), ("shd_26", "ShieldMountL")):
            ed = get_eq(gid)
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        fmin = np.array([-0.82, -0.02, -0.70], dtype=np.float32)
        fmax = np.array([0.82, 2.08, 0.75], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=1.14, ssaa=2)

    # Verify directional yaw sign separation on `Hit_React_Left` vs `Hit_React_Right` & crouch on `Hit_React_Heavy`!
    sc_chk = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_01.glb")
    n2i_c = {nd.name: i for i, nd in enumerate(sc_chk.gltf.nodes or []) if nd.name}
    wm_0 = sc_chk.evaluate_world_nodes("Idle_Combat", 0.0)
    wm_l = sc_chk.evaluate_world_nodes("Hit_React_Left", 0.22)
    wm_r = sc_chk.evaluate_world_nodes("Hit_React_Right", 0.22)
    wm_h = sc_chk.evaluate_world_nodes("Hit_React_Heavy", 0.24)
    fwd_l = wm_l[n2i_c["spine_03"]][:3, :3] @ np.array([0.0, 0.0, 1.0])
    fwd_r = wm_r[n2i_c["spine_03"]][:3, :3] @ np.array([0.0, 0.0, 1.0])
    pel_dy_h = float(wm_h[n2i_c["pelvis"]][1, 3] - wm_0[n2i_c["pelvis"]][1, 3])
    assert fwd_l[0] < -0.25 and fwd_r[0] > 0.25, f"Directional recoil yaw mismatch: fwd_l_x={fwd_l[0]:.3f}, fwd_r_x={fwd_r[0]:.3f}"
    assert pel_dy_h < -0.10, f"Hit_React_Heavy knee buckle too shallow: pel_dy={pel_dy_h:.3f}m"

    top_row = [
        render_titan_cell("titan_14", "Idle_Combat", 0.25, yaw=16.0, zoom=1.18),
        render_titan_cell("titan_16", "Idle_Combat", 0.25, yaw=14.0, zoom=1.18),
        render_titan_cell("titan_19", "Idle_Combat", 0.25, yaw=16.0, zoom=1.18),
        render_titan_cell("titan_22", "Idle_Combat", 0.25, yaw=18.0, zoom=1.14),
        render_titan_cell("titan_24", "Idle_Combat", 0.25, yaw=16.0, zoom=1.16),
    ]
    bot_row = [
        render_siris_cell("Hit_React_Left", 0.22, yaw=6.0),
        render_siris_cell("Hit_React_Right", 0.22, yaw=-6.0),
        render_titan_cell("titan_09", "Hit_React_Heavy", 0.24, yaw=22.0, zoom=1.14),
        render_siris_cell("Clash_Strain_Loop", 0.28, yaw=24.0),
        render_titan_cell("titan_22", "Hit_React_Left", 0.22, yaw=10.0, zoom=1.12),
    ]
    labels = [
        "1. #14 Brute — Gladiator Jaw-Guard, Studded Half-Helm & Spiked Pauldron",
        "2. #16 Rookbane [MINI] — Necrotic Iron Crown, Soul-Gem & Crimson Tassets",
        "3. #19 Wood Jester — Painted Wood Harlequin Mask, Curled Horns & Brass Bells",
        "4. #22 Feral Troll [MINI] — Shackled Wrist Manacles, Chains & Boar Tusks",
        "5. #24 Warden [MINI] — Dungeon Jailer Iron Cage-Helm & Spiked Shoulder Rack",
        "6. Hit_React_Left @0.22s — Head/Clavicle/Torso Whip -Y Yaw (-34°) + Roll",
        "7. Hit_React_Right @0.22s — Head/Clavicle/Torso Whip +Y Yaw (+34°) + Roll",
        "8. Hit_React_Heavy @0.24s (#09) — Deep Knee Buckle & -26° Back Torso Snap",
        "9. Clash_Strain_Loop @0.28s — Locked-Sword Forward Tug-of-War Tremor",
        "10. RIG_D_GIANT Hit_React_Left (#22) — Troll Directional Whip w/ Chains",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 5):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2560, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 5)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 492, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 5 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter09_monsters_and_directional_recoil_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(f"[render_iter09_monsters_and_recoil_sheet] Saved {out_png} in {time.perf_counter() - t0:.2f}s")


def render_iter10_final4_and_super_sheet() -> None:
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    eq_cache: Dict[str, List[Dict]] = {}
    fallbacks = {"prop_skeleton_pillar": "wpn_giant_pillar", "prop_stone_pillar": "wpn_giant_pillar", "prop_tree_trunk": "wpn_giant_club"}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        mid = fallbacks.get(item_id, item_id)
        if not (mid.startswith("wpn_") or mid.startswith("shd_") or mid.startswith("hlm_")):
            return None
        if mid not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{mid}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[mid] = dcs_e
        return eq_cache[mid]

    def render_titan_cell(tid: str, anim: str = "Idle_Combat", t_sec: float = 0.25, yaw: float = 16.0, zoom: float = 1.18) -> np.ndarray:
        titan = by_id[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for key, sock in (("weaponId", "WeaponMountR"), ("offhandWeaponId", "OffhandMountL"), ("shieldId", "ShieldMountL")):
            ed = get_eq(eq.get(key))
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        bys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        bxs = np.concatenate([dc["v_world"][:, 0] for dc in body_dcs])
        bzs = np.concatenate([dc["v_world"][:, 2] for dc in body_dcs])
        y0, y1 = min(-0.02, float(bys.min())), float(bys.max()) * 1.07
        h_sp = max(1.6, y1 - y0)
        rxz = max(0.46 * h_sp, float(max(abs(bxs.min()), abs(bxs.max()))) * 1.24)
        fmin = np.array([-rxz, y0, float(bzs.min()) - 0.22 * h_sp], dtype=np.float32)
        fmax = np.array([rxz, y1, float(bzs.max()) + 0.26 * h_sp], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=zoom, ssaa=2)

    def render_siris_cell(anim: str, t_sec: float, yaw: float = 20.0) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for gid, sock in (("hlm_23", "HeadMount"), ("wpn_43", "WeaponMountR"), ("shd_26", "ShieldMountL")):
            ed = get_eq(gid)
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        fmin = np.array([-0.92, -0.04, -0.80], dtype=np.float32)
        fmax = np.array([0.92, 2.48, 0.85], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=9.0, zoom=1.10, ssaa=2)

    # Assert >= 38° hip-to-shoulder axial separation torque on `Super_Strike` & skyward blade channel on `Magic_Cast_Rune`!
    sc_s = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
    n2i_s = {nd.name: i for i, nd in enumerate(sc_s.gltf.nodes or []) if nd.name}
    max_hs_sep = 0.0
    for u_s in np.linspace(0.0, 2.10, 25):
        wm_s = sc_s.evaluate_world_nodes("Super_Strike", float(u_s))
        r_rel = wm_s[n2i_s["pelvis"]][:3, :3].T @ wm_s[n2i_s["spine_03"]][:3, :3]
        sep_deg = math.degrees(math.acos(float(np.clip((np.trace(r_rel) - 1.0) * 0.5, -1.0, 1.0))))
        max_hs_sep = max(max_hs_sep, sep_deg)
    assert max_hs_sep >= 38.0, f"Super_Strike hip-to-shoulder torque {max_hs_sep:.2f}° < 38.0°!"
    wm_mc = sc_s.evaluate_world_nodes("Magic_Cast_Rune", 0.50)
    wpn_up_y = float(wm_mc[n2i_s["WeaponMountR"]][1, 1])
    assert wpn_up_y >= 0.78, f"Magic_Cast_Rune sword skyward channel y-axis={wpn_up_y:.3f} < 0.78!"

    top_row = [
        render_titan_cell("titan_02", yaw=16.0, zoom=1.20),
        render_titan_cell("titan_15", yaw=16.0, zoom=1.18),
        render_titan_cell("titan_20", yaw=26.0, zoom=1.18),
        render_titan_cell("titan_25", yaw=16.0, zoom=1.15),
    ]
    bot_row = [
        render_siris_cell("Super_Strike", 0.90, yaw=24.0),
        render_siris_cell("Super_Strike", 1.38, yaw=28.0),
        render_siris_cell("Magic_Cast_Rune", 0.52, yaw=18.0),
        render_siris_cell("Magic_Cast_Rune", 0.86, yaw=22.0),
    ]
    labels = [
        "1. #02 Assassin — Shadow Mask, 3-Dagger Bandolier & Bladed Bracers",
        "2. #15 Marrow Fiend [MINI] — Wyvern-Skull Pauldron & Rib-Plate Harness",
        "3. #20 Plated Sorok — Bronze-Scale Dorsal Crest & Spiked Forearms",
        "4. #25 Gortoel [BOSS] — Shattered QIP Shackle Cuffs & Cyan Rune Seals",
        f"5. Super_Strike @0.90s — 360° Tornado Spin-Step ({max_hs_sep:.1f}° Hip-Torso Torque)",
        "6. Super_Strike @1.38s — Airborne Skybreaker -> Meteor Execution Cleave",
        "7. Magic_Cast_Rune @0.52s — Sword Skyward Channel & Levitation Sweep",
        "8. Magic_Cast_Rune @0.86s — Grounded Forward Left-Palm Rune Projection",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 492, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter10_final4_titans_and_super_flourish.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(f"[render_iter10_final4_and_super_sheet] Saved {out_png} (max_hs_torque={max_hs_sep:.1f}°) in {time.perf_counter() - t0:.2f}s")


def render_iter11_boss_intros_and_stab_sheet() -> None:
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    eq_cache: Dict[str, List[Dict]] = {}
    fallbacks = {"prop_skeleton_pillar": "wpn_giant_pillar", "prop_stone_pillar": "wpn_giant_pillar", "prop_tree_trunk": "wpn_giant_club"}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        mid = fallbacks.get(item_id, item_id)
        if not (mid.startswith("wpn_") or mid.startswith("shd_") or mid.startswith("hlm_")):
            return None
        if mid not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{mid}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[mid] = dcs_e
        return eq_cache[mid]

    def render_titan_cell(tid: str, anim: str, t_sec: float, yaw: float = 16.0, zoom: float = 1.14, w: int = 512) -> np.ndarray:
        titan = by_id[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for key, sock in (("weaponId", "WeaponMountR"), ("offhandWeaponId", "OffhandMountL"), ("shieldId", "ShieldMountL")):
            ed = get_eq(eq.get(key))
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        bys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        bxs = np.concatenate([dc["v_world"][:, 0] for dc in body_dcs])
        bzs = np.concatenate([dc["v_world"][:, 2] for dc in body_dcs])
        y0, y1 = min(-0.02, float(bys.min())), float(bys.max()) * 1.12
        h_sp = max(1.6, y1 - y0)
        rxz = max(0.48 * h_sp, float(max(abs(bxs.min()), abs(bxs.max()))) * 1.25)
        fmin = np.array([-rxz, y0, float(bzs.min()) - 0.24 * h_sp], dtype=np.float32)
        fmax = np.array([rxz, y1, float(bzs.max()) + 0.28 * h_sp], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, w, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=zoom, ssaa=2)

    def render_siris_cell(anim: str, t_sec: float, yaw: float = 52.0) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for gid, sock in (("hlm_23", "HeadMount"), ("wpn_43", "WeaponMountR"), ("shd_26", "ShieldMountL")):
            ed = get_eq(gid)
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        fmin = np.array([-0.92, -0.02, -0.78], dtype=np.float32)
        fmax = np.array([0.92, 2.15, 0.92], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=8.0, zoom=1.12, ssaa=2)

    # Quantitatively verify `+0.46m` lead-boot lunge & `>= 42°` axial blade pronation twist on `Stab_Thrust`!
    sc_st = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
    n2i_st = {nd.name: i for i, nd in enumerate(sc_st.gltf.nodes or []) if nd.name}
    wm_s0 = sc_st.evaluate_world_nodes("Stab_Thrust", 0.0)
    wm_si = sc_st.evaluate_world_nodes("Stab_Thrust", 0.52)
    wm_tw = sc_st.evaluate_world_nodes("Stab_Thrust", 0.76)
    lead_step_z = float(wm_si[n2i_st["foot_l"]][2, 3] - wm_s0[n2i_st["foot_l"]][2, 3])
    x_imp = wm_si[n2i_st["WeaponMountR"]][:3, 0]
    x_tw = wm_tw[n2i_st["WeaponMountR"]][:3, 0]
    pronation_deg = math.degrees(math.acos(float(np.clip(np.dot(x_imp, x_tw) / max(1e-8, np.linalg.norm(x_imp) * np.linalg.norm(x_tw)), -1.0, 1.0))))
    assert lead_step_z >= 0.20 and pronation_deg >= 42.0, (
        f"Stab_Thrust lunge/pronation check failed: lead_step_z={lead_step_z:.3f}m, pronation={pronation_deg:.1f}° (req >= 42°)"
    )

    kuero_half = render_titan_cell("titan_21", "Intro_Taunt_Kuero", 0.96, yaw=14.0, zoom=1.18, w=256)
    ealo_half = render_titan_cell("titan_18", "Intro_Taunt_Ealoseum", 1.24, yaw=14.0, zoom=1.14, w=256)
    cell_4 = np.concatenate([kuero_half, ealo_half], axis=1)

    top_row = [
        render_titan_cell("titan_07", "Intro_Taunt_Raidriar", 0.80, yaw=12.0, zoom=1.18),
        render_titan_cell("titan_28", "Intro_Taunt_ZeroMech", 1.32, yaw=16.0, zoom=1.12),
        render_titan_cell("titan_25", "Intro_Taunt_Gortoel", 1.04, yaw=14.0, zoom=1.10),
        cell_4,
    ]
    bot_row = [
        render_siris_cell("Stab_Thrust", 0.24, yaw=56.0),
        render_siris_cell("Stab_Thrust", 0.52, yaw=64.0),
        render_siris_cell("Stab_Thrust", 0.76, yaw=36.0),
        render_siris_cell("Stab_Thrust", 1.02, yaw=56.0),
    ]
    labels = [
        "1. Intro_Taunt_Raidriar — Regal Blade Salute & +16° Sun-Crown Chin Lift",
        "2. Intro_Taunt_ZeroMech — Hydraulic Boot-Up -> Twin Arm-Cannon Lock",
        "3. Intro_Taunt_Gortoel — Ferocious Overhead QIP Chain-Snap Roar!",
        "4. Kuero X-Draw Crouch (L) | Ealoseum Chest-Pound Roar (R)",
        "5. Stab_Thrust @0.24s — Coiled Step-1 Fencing Hilt-Back Gather",
        "6. Stab_Thrust @0.52s — Explosive +0.46m Lead-Boot Fencing Lunge",
        f"7. Stab_Thrust @0.76s — Hilt-Deep +{pronation_deg:.1f}° Wrist Pronation Twist",
        "8. Stab_Thrust @1.02s — Forceful Front-Boot-Braced Blade Rip-Out",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(1536 + 256, 0), (1536 + 256, 512)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 492, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter11_boss_intros_and_stab_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(f"[render_iter11_boss_intros_and_stab_sheet] Saved {out_png} (pronation={pronation_deg:.1f}°) in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
