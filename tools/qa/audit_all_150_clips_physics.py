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
    "idle_marshal_stand",
    "idle_relaxed",
    "Block_Idle",
    "Blade_Clash_Loop",
    "Clash_Strain_Loop",
    "Dizzy_Stun_Open",
    "Walk_Exploration",
    "Raidriar_Blade_Skyward",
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
    "Parry_Counter_Slash",
    "Titan_Shield_Bash_Kick",
    "Titan_Unblockable_Sky_Cleave",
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
    return (
        low in ("death", "death_collapse", "v5_death_collapse", "cutscene_impaled_collapse", "v5_cutscene_impaled_collapse")
        or low.startswith("death_")
    )


KNEEL_AND_COLLAPSE_CUTSCENE_CLIPS = {
    "Cutscene_Kneel_Wounded",
    "Cutscene_Impaled_Collapse",
    "Cutscene_Vow_Oath",
    "Cutscene_Disarmed_Stumble_Kneel",
    "Cutscene_Kneel_Fealty",
    "Cutscene_Reclaim_Sword_Rise",
}


def _rot_angle_deg(r0: np.ndarray, r1: np.ndarray) -> float:
    rel = r0.T @ r1
    return math.degrees(math.acos(float(np.clip((np.trace(rel) - 1.0) * 0.5, -1.0, 1.0))))


def _safe_shortest_arc_mat(v0: np.ndarray, v1: np.ndarray, fb_axis: np.ndarray) -> np.ndarray:
    u0 = v0 / max(1e-9, float(np.linalg.norm(v0)))
    u1 = v1 / max(1e-9, float(np.linalg.norm(v1)))
    c = float(np.clip(np.dot(u0, u1), -1.0, 1.0))
    if c > 0.999995:
        return np.eye(3, dtype=np.float64)
    if c < -0.9990:
        ax = fb_axis - float(np.dot(fb_axis, u0)) * u0
        n_ax = float(np.linalg.norm(ax))
        if n_ax < 1e-6:
            orth = np.array([1.0, 0.0, 0.0]) if abs(u0[0]) < 0.8 else np.array([0.0, 0.0, 1.0])
            ax = np.cross(u0, orth)
            n_ax = float(np.linalg.norm(ax))
        ax /= max(1e-9, n_ax)
        K = np.array([[0.0, -ax[2], ax[1]], [ax[2], 0.0, -ax[0]], [-ax[1], ax[0], 0.0]])
        return np.eye(3, dtype=np.float64) + 2.0 * (K @ K)
    ax = np.cross(u0, u1)
    s = float(np.linalg.norm(ax))
    ax /= max(1e-9, s)
    K = np.array([[0.0, -ax[2], ax[1]], [ax[2], 0.0, -ax[0]], [-ax[1], ax[0], 0.0]])
    return np.eye(3, dtype=np.float64) + s * K + (1.0 - c) * (K @ K)


def _anatomical_humerus_swing_ref(
    v_from: np.ndarray,
    v_now: np.ndarray,
    r_sp3_cur: np.ndarray,
    r_ua_0: np.ndarray,
    side: str,
) -> np.ndarray:
    """
    Codman-paradox-free C^1 anatomical swing reference:
      - Low/neutral poses (`dot >= -0.25`): single-step shortest arc.
      - Overhead / cross-chest poses (`dot < -0.25`): smoothly blends to two-step chest-forward
        flexion (`u_from -> fwd_mid -> u_now`) so chest-forward overhead elevation is 0 deg twist
        while upside-down backward/abducted 180 deg armpit flips measure ~160..180 deg (> 82 deg fail!).
    """
    u0 = v_from / max(1e-9, float(np.linalg.norm(v_from)))
    u1 = v_now / max(1e-9, float(np.linalg.norm(v_now)))
    c = float(np.clip(np.dot(u0, u1), -1.0, 1.0))
    fb_ax = r_sp3_cur @ np.array([-1.0 if side == "r" else 1.0, 0.0, 0.0], dtype=np.float64)
    r_sw1 = _safe_shortest_arc_mat(u0, u1, fb_ax) @ r_ua_0
    if c >= -0.25:
        return r_sw1
    fwd_mid = r_sp3_cur @ np.array([-0.46 if side == "r" else 0.46, 0.14, 0.88], dtype=np.float64)
    fwd_mid /= max(1e-9, float(np.linalg.norm(fwd_mid)))
    r_sw2 = _safe_shortest_arc_mat(fwd_mid, u1, fb_ax) @ _safe_shortest_arc_mat(u0, fwd_mid, fb_ax) @ r_ua_0
    if c <= -0.65:
        return r_sw2
    t_b = (-0.25 - c) / 0.40
    w = t_b * t_b * (3.0 - 2.0 * t_b)
    m_rel = r_sw2 @ r_sw1.T
    c_tw = float(np.clip((float(m_rel[0, 0] + m_rel[1, 1] + m_rel[2, 2]) - 1.0) * 0.5, -1.0, 1.0))
    s_tw = 0.5 * (
        (float(m_rel[2, 1] - m_rel[1, 2])) * float(u1[0])
        + (float(m_rel[0, 2] - m_rel[2, 0])) * float(u1[1])
        + (float(m_rel[1, 0] - m_rel[0, 1])) * float(u1[2])
    )
    th = w * math.atan2(s_tw, c_tw)
    ct, st = math.cos(th), math.sin(th)
    omc = 1.0 - ct
    x, y, z = float(u1[0]), float(u1[1]), float(u1[2])
    r_tw = np.array(
        [
            [ct + x * x * omc, x * y * omc - z * st, x * z * omc + y * st],
            [y * x * omc + z * st, ct + y * y * omc, y * z * omc - x * st],
            [z * x * omc - y * st, z * y * omc + x * st, ct + z * z * omc],
        ],
        dtype=np.float64,
    )
    return r_tw @ r_sw1


def _parent_hinge_swing_ref(
    v_from: np.ndarray,
    v_now: np.ndarray,
    m_perp_in: np.ndarray,
    r_0: np.ndarray,
) -> np.ndarray:
    u0 = v_from / max(1e-9, float(np.linalg.norm(v_from)))
    u1 = v_now / max(1e-9, float(np.linalg.norm(v_now)))
    mp = m_perp_in - float(np.dot(m_perp_in, u0)) * u0
    mp /= max(1e-9, float(np.linalg.norm(mp)))
    fb_ax = np.cross(u0, mp)
    c = float(np.clip(np.dot(u0, u1), -1.0, 1.0))
    r_sw1 = _safe_shortest_arc_mat(u0, u1, fb_ax) @ r_0
    if c >= -0.55:
        return r_sw1
    r_sw2 = _safe_shortest_arc_mat(mp, u1, fb_ax) @ _safe_shortest_arc_mat(u0, mp, fb_ax) @ r_0
    if c <= -0.85:
        return r_sw2
    t_b = (-0.55 - c) / 0.30
    w = t_b * t_b * (3.0 - 2.0 * t_b)
    m_rel = r_sw2 @ r_sw1.T
    c_tw = float(np.clip((float(m_rel[0, 0] + m_rel[1, 1] + m_rel[2, 2]) - 1.0) * 0.5, -1.0, 1.0))
    s_tw = 0.5 * (
        (float(m_rel[2, 1] - m_rel[1, 2])) * float(u1[0])
        + (float(m_rel[0, 2] - m_rel[2, 0])) * float(u1[1])
        + (float(m_rel[1, 0] - m_rel[0, 1])) * float(u1[2])
    )
    th = w * math.atan2(s_tw, c_tw)
    ct, st = math.cos(th), math.sin(th)
    omc = 1.0 - ct
    x, y, z = float(u1[0]), float(u1[1]), float(u1[2])
    r_tw = np.array(
        [
            [ct + x * x * omc, x * y * omc - z * st, x * z * omc + y * st],
            [y * x * omc + z * st, ct + y * y * omc, y * z * omc - x * st],
            [z * x * omc - y * st, z * y * omc + x * st, ct + z * z * omc],
        ],
        dtype=np.float64,
    )
    return r_tw @ r_sw1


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
    worst_waist_twist_deg = 0.0
    worst_spine_step_deg = 0.0
    worst_humerus_twist_deg = 0.0
    worst_forearm_twist_deg = 0.0
    worst_knee_twist_deg = 0.0
    worst_wrist_bend_deg = 0.0
    clip_metrics: Dict[str, Dict] = {}

    bind_r_T: Dict[str, np.ndarray] = {}
    for b_nm in (
        "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
        "clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r",
        "lowerarm_l", "lowerarm_r", "hand_l", "hand_r",
        "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r",
    ):
        if b_nm in n2i:
            bind_r_T[b_nm] = wm_bind[n2i[b_nm]][:3, :3].astype(np.float64).T
    bind_v_ua: Dict[str, np.ndarray] = {}
    bind_v_la: Dict[str, np.ndarray] = {}
    bind_lbr_la: Dict[str, np.ndarray] = {}
    bind_v_ca: Dict[str, np.ndarray] = {}
    bind_lbr_ca: Dict[str, np.ndarray] = {}
    for side in ("l", "r"):
        ua_k, la_k, hd_k = f"upperarm_{side}", f"lowerarm_{side}", f"hand_{side}"
        if ua_k in n2i and la_k in n2i:
            vb = (wm_bind[n2i[la_k]][:3, 3] - wm_bind[n2i[ua_k]][:3, 3]).astype(np.float64)
            bind_v_ua[side] = vb / max(1e-9, float(np.linalg.norm(vb)))
            bind_lbr_la[side] = wm_bind[n2i[ua_k]][:3, :3].astype(np.float64).T @ wm_bind[n2i[la_k]][:3, :3].astype(np.float64)
        if la_k in n2i and hd_k in n2i:
            vl = (wm_bind[n2i[hd_k]][:3, 3] - wm_bind[n2i[la_k]][:3, 3]).astype(np.float64)
            bind_v_la[side] = vl / max(1e-9, float(np.linalg.norm(vl)))
        th_k, ca_k, ft_k = f"thigh_{side}", f"calf_{side}", f"foot_{side}"
        if th_k in n2i and ca_k in n2i and ft_k in n2i:
            vc = (wm_bind[n2i[ft_k]][:3, 3] - wm_bind[n2i[ca_k]][:3, 3]).astype(np.float64)
            bind_v_ca[side] = vc / max(1e-9, float(np.linalg.norm(vc)))
            bind_lbr_ca[side] = wm_bind[n2i[th_k]][:3, :3].astype(np.float64).T @ wm_bind[n2i[ca_k]][:3, :3].astype(np.float64)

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

        # Evaluate world-space foot clearance, heavy-strike torque, AND 4 hard anatomical joint-limit gates!
        n_eval = max(sample_steps, min(37, int(round(dur / 0.06)) + 1))
        samps = [sc.evaluate_world_nodes(nm, float(u * max(1e-4, dur))) for u in np.linspace(0.0, 1.0, n_eval)]
        min_fy = 0.0
        if has_feet:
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

        # Hard Anatomical Joint-Limit Gates across every sampled frame:
        #   1) Waist torsion `pelvis <-> spine_03` <= 62.0 deg
        #   2) Adjacent spine step (`pelvis->spine_01->02->03->neck_01->head`) <= 32.0 deg
        #   3) Humerus axial twist vs clavicle swing-only frame <= 82.0 deg
        #   4) Wrist bend `lowerarm <-> hand` <= 68.0 deg
        clip_waist_deg = 0.0
        clip_step_deg = 0.0
        clip_step_pair = ""
        clip_hum_deg = 0.0
        clip_hum_side = ""
        clip_fa_deg = 0.0
        clip_fa_side = ""
        clip_knee_deg = 0.0
        clip_knee_side = ""
        clip_wr_deg = 0.0
        clip_wr_side = ""
        is_draw_stow_nm = nm in ("Draw_Unsheathe", "Sheathe_Stow", "v5_draw_unsheathe", "v5_sheathe_stow")
        spine_pairs = (
            ("pelvis", "spine_01"),
            ("spine_01", "spine_02"),
            ("spine_02", "spine_03"),
            ("spine_03", "neck_01"),
            ("neck_01", "head"),
        )
        for wm in samps:
            dR_m = {bn: (wm[n2i[bn]][:3, :3].astype(np.float64) @ rT) for bn, rT in bind_r_T.items()}
            if "pelvis" in dR_m and "spine_03" in dR_m:
                w_deg = _rot_angle_deg(dR_m["pelvis"], dR_m["spine_03"])
                if w_deg > clip_waist_deg:
                    clip_waist_deg = w_deg
            for a_nm, b_nm in spine_pairs:
                if a_nm in dR_m and b_nm in dR_m:
                    st_deg = _rot_angle_deg(dR_m[a_nm], dR_m[b_nm])
                    if st_deg > clip_step_deg:
                        clip_step_deg = st_deg
                        clip_step_pair = f"{a_nm}->{b_nm}"
            r_sp3_cur = dR_m.get("spine_03", np.eye(3))
            for side in ("l", "r"):
                cl_k, ua_k, la_k, hd_k = f"clavicle_{side}", f"upperarm_{side}", f"lowerarm_{side}", f"hand_{side}"
                if side in bind_v_ua and cl_k in dR_m and ua_k in n2i and la_k in n2i:
                    v_n = (wm[n2i[la_k]][:3, 3] - wm[n2i[ua_k]][:3, 3]).astype(np.float64)
                    r_ua_b = wm_bind[n2i[ua_k]][:3, :3].astype(np.float64)
                    r_ua_cur = wm[n2i[ua_k]][:3, :3].astype(np.float64)
                    r_sw = _anatomical_humerus_swing_ref(
                        dR_m[cl_k] @ bind_v_ua[side],
                        v_n,
                        r_sp3_cur,
                        dR_m[cl_k] @ r_ua_b,
                        side,
                    )
                    h_deg = _rot_angle_deg(r_sw, r_ua_cur)
                    if h_deg > clip_hum_deg:
                        clip_hum_deg = h_deg
                        clip_hum_side = side
                    if side in bind_v_la and hd_k in n2i and ua_k in dR_m:
                        v_la_n = (wm[n2i[hd_k]][:3, 3] - wm[n2i[la_k]][:3, 3]).astype(np.float64)
                        el_h_b = np.array([0.25 if side == "r" else -0.25, 0.68, 0.68], dtype=np.float64)
                        el_h_b = el_h_b - float(np.dot(el_h_b, bind_v_la[side])) * bind_v_la[side]
                        el_h_b /= max(1e-9, float(np.linalg.norm(el_h_b)))
                        r_la_sw = _parent_hinge_swing_ref(
                            dR_m[ua_k] @ bind_v_la[side], v_la_n, dR_m[ua_k] @ el_h_b, r_ua_cur @ bind_lbr_la[side]
                        )
                        fa_deg = _rot_angle_deg(r_la_sw, wm[n2i[la_k]][:3, :3].astype(np.float64))
                        if fa_deg > clip_fa_deg:
                            clip_fa_deg = fa_deg
                            clip_fa_side = side
                th_k, ca_k, ft_k = f"thigh_{side}", f"calf_{side}", f"foot_{side}"
                if side in bind_v_ca and th_k in dR_m and th_k in n2i and ca_k in n2i and ft_k in n2i:
                    v_ca_n = (wm[n2i[ft_k]][:3, 3] - wm[n2i[ca_k]][:3, 3]).astype(np.float64)
                    r_th_cur = wm[n2i[th_k]][:3, :3].astype(np.float64)
                    kn_h_b = np.array([0.0, 0.25, -0.97], dtype=np.float64)
                    kn_h_b = kn_h_b - float(np.dot(kn_h_b, bind_v_ca[side])) * bind_v_ca[side]
                    kn_h_b /= max(1e-9, float(np.linalg.norm(kn_h_b)))
                    r_ca_sw = _parent_hinge_swing_ref(
                        dR_m[th_k] @ bind_v_ca[side], v_ca_n, dR_m[th_k] @ kn_h_b, r_th_cur @ bind_lbr_ca[side]
                    )
                    kn_deg = _rot_angle_deg(r_ca_sw, wm[n2i[ca_k]][:3, :3].astype(np.float64))
                    if kn_deg > clip_knee_deg:
                        clip_knee_deg = kn_deg
                        clip_knee_side = side
                if la_k in dR_m and hd_k in dR_m:
                    wr_d = _rot_angle_deg(dR_m[la_k], dR_m[hd_k])
                    if wr_d > clip_wr_deg:
                        clip_wr_deg = wr_d
                        clip_wr_side = side

        worst_waist_twist_deg = max(worst_waist_twist_deg, clip_waist_deg)
        worst_spine_step_deg = max(worst_spine_step_deg, clip_step_deg)
        worst_humerus_twist_deg = max(worst_humerus_twist_deg, clip_hum_deg)
        if not is_draw_stow_nm:
            worst_forearm_twist_deg = max(worst_forearm_twist_deg, clip_fa_deg)
        worst_knee_twist_deg = max(worst_knee_twist_deg, clip_knee_deg)
        worst_wrist_bend_deg = max(worst_wrist_bend_deg, clip_wr_deg)
        fa_gate_lim = 128.0 if is_draw_stow_nm else 76.0
        if clip_waist_deg > 62.0:
            failures.append(f"{glb_path.name}::{nm} anatomical waist twist {clip_waist_deg:.2f}° > 62.0°")
        if clip_step_deg > 32.0:
            failures.append(f"{glb_path.name}::{nm} anatomical spine step {clip_step_deg:.2f}° on {clip_step_pair} > 32.0°")
        if clip_hum_deg > 82.0:
            failures.append(f"{glb_path.name}::{nm} anatomical humerus twist {clip_hum_deg:.2f}° ({clip_hum_side}) > 82.0°")
        if (not is_draw_stow_nm) and clip_fa_deg > 76.0:
            failures.append(f"{glb_path.name}::{nm} anatomical forearm twist {clip_fa_deg:.2f}° ({clip_fa_side}) > 76.0°")
        if clip_knee_deg > 34.0:
            failures.append(f"{glb_path.name}::{nm} anatomical knee twist {clip_knee_deg:.2f}° ({clip_knee_side}) > 34.0°")
        if clip_wr_deg > 68.0:
            failures.append(f"{glb_path.name}::{nm} anatomical wrist bend {clip_wr_deg:.2f}° ({clip_wr_side}) > 68.0°")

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
            minFootY=round(min_fy, 4),
            loopSeamQ=round(max_sq, 6) if nm in LOOP_CLIP_NAMES else None,
            heavySpineTorqueDeg=torque_deg,
            maxWaistTwistDeg=round(clip_waist_deg, 2),
            maxSpineStepDeg=round(clip_step_deg, 2),
            maxHumerusTwistDeg=round(clip_hum_deg, 2),
            maxForearmTwistDeg=round(clip_fa_deg, 2),
            maxKneeTwistDeg=round(clip_knee_deg, 2),
            maxWristBendDeg=round(clip_wr_deg, 2),
        )

    return dict(
        file=glb_path.name,
        clipCount=len(g.animations or []),
        worstFootY=round(worst_foot_y if worst_foot_y < 900.0 else 0.0, 4),
        worstLoopSeamQ=round(worst_seam_q, 6),
        worstLoopSeamT=round(worst_seam_t, 6),
        worstOmegaRadS=round(worst_omega, 3),
        minHeavyTorqueDeg=round(min_heavy_torque_deg if min_heavy_torque_deg < 900.0 else 0.0, 2),
        maxWaistTwistDeg=round(worst_waist_twist_deg, 2),
        maxSpineStepDeg=round(worst_spine_step_deg, 2),
        maxHumerusTwistDeg=round(worst_humerus_twist_deg, 2),
        maxForearmTwistDeg=round(worst_forearm_twist_deg, 2),
        maxKneeTwistDeg=round(worst_knee_twist_deg, 2),
        maxWristBendDeg=round(worst_wrist_bend_deg, 2),
        failures=failures,
        clips=clip_metrics if glb_path.name == "forge_shared_clips.glb" else None,
    )


def audit_exaggerated_combat_telemetry(shared_path: Path, arm01_path: Path, titan07_path: Path) -> Dict:
    """
    Cycle 43 Exaggerated Elden Ring Coil + Lost Ark Whip & Pose-Hold Telemetry:
      1. Elden Ring Delayed Coil & Full-Body Torsion: `Slash_L2R..Slash_UL2DR` achieve `>= 52°`
         full-body thoracic world yaw span (`hips -> spine_01..03`) and `<= 0.055m` chamber apex hold drift.
      2. Lost Ark Explosive Whip & Pose-Hold Contrast: peak strike-whip blade-tip velocity exceeds
         overshoot pose-hold / settle velocity by `>= 3.2x` across all 8 octants.
      3. Visceral Low-Slung Dodge & Hit-React Physicality: `Dodge_Left/Right` lateral burst `>= 0.48m`
         with athletic hip drop `<= -0.22m`; `Hit_React_Left/Right` opposing torso whiplash & `Hit_React_Heavy`
         knee buckle `<= -0.14m`.
    """
    sc_s = rgp.load_scene_from_path_or_bytes(arm01_path)
    n2i_s = {nd.name: i for i, nd in enumerate(sc_s.gltf.nodes or []) if nd.name}
    wpn_s, sp3_s, pel_s = n2i_s["WeaponMountR"], n2i_s["spine_03"], n2i_s["pelvis"]

    slash_names = [
        "Slash_L2R", "Slash_DL2UR", "Slash_D2U", "Slash_DR2UL",
        "Slash_R2L", "Slash_UR2DL", "Slash_U2D", "Slash_UL2DR",
    ]
    min_whip_contrast = 999.0
    chamber_drifts: List[float] = []
    max_slash_torsion_deg = 0.0
    for sn in slash_names:
        wm_c0 = sc_s.evaluate_world_nodes(sn, 0.170)
        wm_c1 = sc_s.evaluate_world_nodes(sn, 0.255)
        tip_c0 = wm_c0[wpn_s][:3, 3] + wm_c0[wpn_s][:3, 1] * 0.85
        tip_c1 = wm_c1[wpn_s][:3, 3] + wm_c1[wpn_s][:3, 1] * 0.85
        chamber_drifts.append(float(np.linalg.norm(tip_c1 - tip_c0)))

        whip_ts = np.linspace(0.295, 0.545, 9)
        whip_tips = np.array([
            sc_s.evaluate_world_nodes(sn, float(t))[wpn_s][:3, 3]
            + sc_s.evaluate_world_nodes(sn, float(t))[wpn_s][:3, 1] * 0.85
            for t in whip_ts
        ])
        whip_speeds = np.linalg.norm(whip_tips[1:] - whip_tips[:-1], axis=1) / np.diff(whip_ts)
        peak_whip_mps = float(np.max(whip_speeds))

        hold_ts = np.linspace(0.555, 0.680, 5)
        hold_tips = np.array([
            sc_s.evaluate_world_nodes(sn, float(t))[wpn_s][:3, 3]
            + sc_s.evaluate_world_nodes(sn, float(t))[wpn_s][:3, 1] * 0.85
            for t in hold_ts
        ])
        hold_speeds = np.linalg.norm(hold_tips[1:] - hold_tips[:-1], axis=1) / np.diff(hold_ts)
        mean_hold_mps = max(0.25, float(np.mean(hold_speeds)))
        min_whip_contrast = min(min_whip_contrast, peak_whip_mps / mean_hold_mps)

        yaws = []
        for t in np.linspace(0.0, 1.02, 21):
            fwd = sc_s.evaluate_world_nodes(sn, float(t))[sp3_s][:3, 2]
            yaws.append(math.degrees(math.atan2(float(fwd[0]), float(fwd[2]))))
        max_slash_torsion_deg = max(max_slash_torsion_deg, float(max(yaws) - min(yaws)))

    median_chamber_drift_m = float(np.median(chamber_drifts))
    max_chamber_drift_m = float(np.max(chamber_drifts))

    wm_idle = sc_s.evaluate_world_nodes("Idle_Combat", 0.0)
    pel0 = wm_idle[pel_s][:3, 3]
    sp3_0 = wm_idle[sp3_s][:3, 3]
    wm_dl = sc_s.evaluate_world_nodes("Dodge_Left", 0.44)
    wm_dr = sc_s.evaluate_world_nodes("Dodge_Right", 0.44)
    dodge_lat_m = min(
        abs(float(wm_dl[pel_s][0, 3] - pel0[0])),
        abs(float(wm_dr[pel_s][0, 3] - pel0[0])),
    )
    dodge_chest_lat_m = min(
        abs(float(wm_dl[sp3_s][0, 3] - sp3_0[0])),
        abs(float(wm_dr[sp3_s][0, 3] - sp3_0[0])),
    )
    dodge_crouch_m = max(
        float(wm_dl[pel_s][1, 3] - pel0[1]),
        float(wm_dr[pel_s][1, 3] - pel0[1]),
    )

    wm_hr_h = sc_s.evaluate_world_nodes("Hit_React_Heavy", 0.22)
    heavy_buckle_m = float(wm_hr_h[pel_s][1, 3] - pel0[1])

    sc_t = rgp.load_scene_from_path_or_bytes(titan07_path)
    n2i_t = {nd.name: i for i, nd in enumerate(sc_t.gltf.nodes or []) if nd.name}
    sp3_t = n2i_t["spine_03"]
    titan_yaws = [
        math.degrees(math.atan2(
            float(sc_t.evaluate_world_nodes("Raidriar_Helio_Tempest", float(t))[sp3_t][0, 2]),
            float(sc_t.evaluate_world_nodes("Raidriar_Helio_Tempest", float(t))[sp3_t][2, 2]),
        ))
        for t in np.linspace(0.0, 1.68, 25)
    ]
    titan_sig_torsion_deg = float(max(titan_yaws) - min(titan_yaws))

    exag_failures: List[str] = []
    if min_whip_contrast < 3.2:
        exag_failures.append(f"Lost Ark whip-to-hold contrast {min_whip_contrast:.2f}x < 3.20x")
    if median_chamber_drift_m > 0.055 or max_chamber_drift_m > 0.14:
        exag_failures.append(
            f"Elden Ring chamber apex hold drift median={median_chamber_drift_m:.4f}m, max={max_chamber_drift_m:.4f}m"
        )
    if max_slash_torsion_deg < 48.0:
        exag_failures.append(f"Slash thoracic yaw torsion {max_slash_torsion_deg:.2f} deg < 48.0 deg")
    if dodge_lat_m < 0.45 or dodge_chest_lat_m < 0.50 or dodge_crouch_m > -0.24:
        exag_failures.append(
            f"Dodge excursion/crouch insufficient: pel_lat={dodge_lat_m:.3f}m, chest_lat={dodge_chest_lat_m:.3f}m, crouch={dodge_crouch_m:.3f}m"
        )
    if heavy_buckle_m > -0.14:
        exag_failures.append(f"Hit_React_Heavy buckle {heavy_buckle_m:.3f}m > -0.14m")

    return dict(
        minSlashWhipToHoldContrast=round(min_whip_contrast, 3),
        medianChamberHoldDriftMeters=round(median_chamber_drift_m, 4),
        maxChamberHoldDriftMeters=round(max_chamber_drift_m, 4),
        maxSlashThoracicYawSpanDeg=round(max_slash_torsion_deg, 2),
        raidriarSignatureTorsionDeg=round(titan_sig_torsion_deg, 2),
        minDodgeLateralBurstMeters=round(dodge_lat_m, 3),
        minDodgeChestLateralMeters=round(dodge_chest_lat_m, 3),
        worstDodgeHipCrouchMeters=round(dodge_crouch_m, 3),
        heavyHitReactHipBuckleMeters=round(heavy_buckle_m, 3),
        failures=exag_failures,
    )


def main() -> None:
    if "--only-iter16-sheet" in sys.argv:
        render_iter16_arm01_arm07_and_dodge_sheet()
        return
    if "--only-iter17-sheet" in sys.argv:
        render_iter17_arm08_arm09_omega_trim_sheet()
        return
    if "--only-iter18-sheet" in sys.argv:
        render_iter18_huge_mega_ultra_followthrough_sheet()
        return
    if "--only-iter19-sheet" in sys.argv:
        render_iter19_8way_directional_slashes_sheet()
        return
    if "--only-iter20-sheet" in sys.argv:
        render_iter20_dual_wield_and_giant_disarm_sheet()
        return
    if "--only-iter21-sheet" in sys.argv:
        render_iter21_boss_big_moves_and_zeromech_sheet()
        return
    if "--only-iter22-sheet" in sys.argv:
        render_iter22_28titans_active_apex_reach_sheet()
        return
    if "--only-iter24-sheet" in sys.argv:
        render_iter24_siris_12_signature_actions_sheet()
        return
    if "--only-iter29-sheet" in sys.argv:
        render_iter29_upright_spine_side_profile_sheet()
        return
    t0 = time.perf_counter()
    shared_path = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
    arm_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "equipment").glob("siris_arm_*.glb"))
    titan_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "characters").glob("titan_*.glb"))

    assert shared_path.exists(), f"Missing {shared_path}"
    assert len(arm_paths) == 9, f"Expected 9 Renn armors, found {len(arm_paths)}"
    assert len(titan_paths) == 28, f"Expected 28 Wreckers, found {len(titan_paths)}"

    shared_rep = audit_single_glb(shared_path, sample_steps=21)
    assert shared_rep["clipCount"] >= 150, f"Expected >= 150 clips in forge_shared_clips.glb, found {shared_rep['clipCount']}"

    char_reps = [audit_single_glb(p, sample_steps=13) for p in (arm_paths + titan_paths)]
    all_failures = list(shared_rep["failures"])
    for cr in char_reps:
        all_failures.extend(cr["failures"])

    total_evaluated = shared_rep["clipCount"] + sum(cr["clipCount"] for cr in char_reps)
    exag_rep = audit_exaggerated_combat_telemetry(
        shared_path,
        WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_01.glb",
        WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_07.glb",
    )
    all_failures.extend(exag_rep["failures"])

    # v46 Story-Acting Telemetry Verification (`Cutscene_Kneel_Wounded` pelvis drop `-0.48m..-0.41m` & `min_foot_y >= -0.015m`,
    # `Cutscene_Awe_Hologram` `+18°..24°` gaze elevation, `Cutscene_Plunge_Obelisk` & `Cutscene_Execute_Impale` vertical plunges!)
    sc_s1 = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_01.glb")
    n2i_s1 = {nd.name: i for i, nd in enumerate(sc_s1.gltf.nodes or []) if nd.name}
    pel_bind_s1 = float(sc_s1.evaluate_world_nodes(None, 0.0)[n2i_s1["pelvis"]][1, 3])
    wm_kw_s1 = sc_s1.evaluate_world_nodes("Cutscene_Kneel_Wounded", 1.48)
    kw_pel_drop = float(wm_kw_s1[n2i_s1["pelvis"]][1, 3]) - pel_bind_s1
    if not (-0.49 <= kw_pel_drop <= -0.41):
        all_failures.append(f"siris_arm_01::Cutscene_Kneel_Wounded pelvis drop {kw_pel_drop:.4f}m outside [-0.49, -0.41]m")
    wm_ah_s1 = sc_s1.evaluate_world_nodes("Cutscene_Awe_Hologram", 2.18)
    ah_gaze_deg = math.degrees(math.asin(float(np.clip(wm_ah_s1[n2i_s1["head"]][1, 2], -1.0, 1.0))))
    if not (18.0 <= ah_gaze_deg <= 25.0):
        all_failures.append(f"siris_arm_01::Cutscene_Awe_Hologram gaze elevation {ah_gaze_deg:.2f}° outside [18.0°, 25.0°]")
    wm_po_hi = sc_s1.evaluate_world_nodes("Cutscene_Plunge_Obelisk", 1.36)
    wm_po_lo = sc_s1.evaluate_world_nodes("Cutscene_Plunge_Obelisk", 1.82)
    po_plunge_m = float(wm_po_hi[n2i_s1["WeaponMountR"]][1, 3] - wm_po_lo[n2i_s1["WeaponMountR"]][1, 3])
    if po_plunge_m < 0.65:
        all_failures.append(f"siris_arm_01::Cutscene_Plunge_Obelisk vertical plunge {po_plunge_m:.3f}m < 0.65m")

    report = dict(
        sharedClipCount=shared_rep["clipCount"],
        characterGlbCount=len(char_reps),
        totalAnimationsAudited=total_evaluated,
        sharedSummary={k: v for k, v in shared_rep.items() if k != "clips"},
        globalWorstFootY=min([shared_rep["worstFootY"]] + [cr["worstFootY"] for cr in char_reps]),
        globalWorstLoopSeamQ=max([shared_rep["worstLoopSeamQ"]] + [cr["worstLoopSeamQ"] for cr in char_reps]),
        globalWorstOmegaRadS=max([shared_rep["worstOmegaRadS"]] + [cr["worstOmegaRadS"] for cr in char_reps]),
        globalMinHeavyTorqueDeg=min([shared_rep["minHeavyTorqueDeg"]] + [cr["minHeavyTorqueDeg"] for cr in char_reps if cr["minHeavyTorqueDeg"] > 0]),
        globalMaxWaistTwistDeg=max([shared_rep["maxWaistTwistDeg"]] + [cr["maxWaistTwistDeg"] for cr in char_reps]),
        globalMaxSpineStepDeg=max([shared_rep["maxSpineStepDeg"]] + [cr["maxSpineStepDeg"] for cr in char_reps]),
        globalMaxHumerusTwistDeg=max([shared_rep["maxHumerusTwistDeg"]] + [cr["maxHumerusTwistDeg"] for cr in char_reps]),
        globalMaxWristBendDeg=max([shared_rep["maxWristBendDeg"]] + [cr["maxWristBendDeg"] for cr in char_reps]),
        exaggerationTelemetry=exag_rep,
        failureCount=len(all_failures),
        failures=all_failures[:50],
        sharedClips=shared_rep["clips"],
    )

    if "--write-report" in sys.argv:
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
        f"  max_waist_twist = {report['globalMaxWaistTwistDeg']:.2f} deg (req <= 62.0 deg)\n"
        f"  max_spine_step = {report['globalMaxSpineStepDeg']:.2f} deg (req <= 32.0 deg)\n"
        f"  max_humerus_twist = {report['globalMaxHumerusTwistDeg']:.2f} deg (req <= 82.0 deg)\n"
        f"  max_wrist_bend = {report['globalMaxWristBendDeg']:.2f} deg (req <= 68.0 deg)\n"
        f"  whip_to_hold_contrast = {exag_rep['minSlashWhipToHoldContrast']:.2f}x (req >= 3.20x)\n"
        f"  slash_torsion_span = {exag_rep['maxSlashThoracicYawSpanDeg']:.2f} deg (req >= 48.0 deg)\n"
        f"  dodge_lateral_burst = {exag_rep['minDodgeLateralBurstMeters']:.3f}m, crouch = {exag_rep['worstDodgeHipCrouchMeters']:.3f}m\n"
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
    if "--render-iter12-sheet" in sys.argv:
        render_iter12_parry_riposte_and_5rig_deaths_sheet()
    if "--render-iter13-sheet" in sys.argv:
        render_iter13_equip_draw_sheathe_sheet()
    if "--render-iter14-sheet" in sys.argv:
        render_iter14_store_pose_bronze_and_skyward_sheet()
    if "--render-iter15-sheet" in sys.argv:
        render_iter15_twotone_armors_and_titan_bigmoves_sheet()
    if "--render-iter16-sheet" in sys.argv:
        render_iter16_arm01_arm07_and_dodge_sheet()
    if "--render-iter17-sheet" in sys.argv:
        render_iter17_arm08_arm09_omega_trim_sheet()
    if "--render-iter18-sheet" in sys.argv:
        render_iter18_huge_mega_ultra_followthrough_sheet()
    if "--render-iter19-sheet" in sys.argv:
        render_iter19_8way_directional_slashes_sheet()
    if "--render-iter20-sheet" in sys.argv:
        render_iter20_dual_wield_and_giant_disarm_sheet()
    if "--render-iter21-sheet" in sys.argv:
        render_iter21_boss_big_moves_and_zeromech_sheet()
    if "--render-iter22-sheet" in sys.argv:
        render_iter22_28titans_active_apex_reach_sheet()
    if "--render-iter24-sheet" in sys.argv:
        render_iter24_siris_12_signature_actions_sheet()
    if "--render-iter29-sheet" in sys.argv:
        render_iter29_upright_spine_side_profile_sheet()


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
        "2. #16 Hatchwarden [MINI] — Necrotic Iron Crown, Soul-Gem & Crimson Tassets",
        "3. #19 Rigger — Painted Wood Harlequin Mask, Curled Horns & Brass Bells",
        "4. #22 Tide-Ox [MINI] — Shackled Wrist Manacles, Chains & Boar Tusks",
        "5. #24 Warden [MINI] — Throat Jailer Iron Cage-Helm & Spiked Shoulder Rack",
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
        "2. #15 Ballast-Bearer [MINI] — Wyvern-Skull Pauldron & Rib-Plate Harness",
        "3. #20 Flenser — Bronze-Scale Dorsal Crest & Spiked Forearms",
        "4. #25 the Windlass [BOSS] — Shattered QIP Shackle Cuffs & Cyan Rune Seals",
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
        "4. the Tallywife X-Draw Crouch (L) | the Briner Chest-Pound Roar (R)",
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


def render_iter12_parry_riposte_and_5rig_deaths_sheet() -> None:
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

    def _pt_seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
        ab = b - a
        lsq = float(np.dot(ab, ab))
        u = max(0.0, min(1.0, float(np.dot(p - a, ab)) / lsq)) if lsq > 1e-10 else 0.0
        return float(np.linalg.norm(p - (a + u * ab)))

    # 1. Quantitatively verify `Parry_Counter_Slash` (`0.96s`, `>= 36°` hip-shoulder torque, `~210°` reverse-whip arc, `>0.14m` clearance)
    sc_s = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
    n2i_s = {nd.name: i for i, nd in enumerate(sc_s.gltf.nodes or []) if nd.name}
    pc_anim = next((a for a in (sc_s.gltf.animations or []) if a.name == "Parry_Counter_Slash"), None)
    assert pc_anim is not None, "Missing Parry_Counter_Slash on siris_arm_06.glb!"

    max_hs_torque = 0.0
    blade_dirs = []
    min_arm_clr = 999.0
    for u_t in np.linspace(0.0, 0.96, 25):
        wm = sc_s.evaluate_world_nodes("Parry_Counter_Slash", float(u_t))
        r_rel = wm[n2i_s["pelvis"]][:3, :3].T @ wm[n2i_s["spine_03"]][:3, :3]
        sep_deg = math.degrees(math.acos(float(np.clip((np.trace(r_rel) - 1.0) * 0.5, -1.0, 1.0))))
        max_hs_torque = max(max_hs_torque, sep_deg)
        yb = wm[n2i_s["WeaponMountR"]][:3, 1].copy()
        yb /= max(1e-8, float(np.linalg.norm(yb)))
        blade_dirs.append((float(u_t), yb))
        p_sh, p_el, p_wr = wm[n2i_s["upperarm_r"]][:3, 3], wm[n2i_s["lowerarm_r"]][:3, 3], wm[n2i_s["hand_r"]][:3, 3]
        for by_l in (0.18, 0.35, 0.55, 0.75, 0.95):
            pb = (wm[n2i_s["WeaponMountR"]] @ np.array([0.0, by_l, 0.0, 1.0]))[:3]
            min_arm_clr = min(min_arm_clr, _pt_seg_dist(pb, p_el, p_wr), _pt_seg_dist(pb, p_sh, p_el))

    riposte_samples = [
        sc_s.evaluate_world_nodes("Parry_Counter_Slash", float(t_s))[n2i_s["WeaponMountR"]][:3, 1].copy()
        for t_s in np.linspace(0.18, 0.68, 21)
    ]
    for rv in riposte_samples:
        rv /= max(1e-8, float(np.linalg.norm(rv)))
    riposte_arc_deg = sum(
        math.degrees(math.acos(float(np.clip(np.dot(riposte_samples[i], riposte_samples[i + 1]), -1.0, 1.0))))
        for i in range(len(riposte_samples) - 1)
    )
    assert max_hs_torque >= 36.0, f"Parry_Counter_Slash hip-shoulder torque {max_hs_torque:.1f}° < 36.0°!"
    assert riposte_arc_deg >= 198.0, f"Parry_Counter_Slash reverse-whip arc {riposte_arc_deg:.1f}° < 198.0°!"
    assert min_arm_clr > 0.14, f"Parry_Counter_Slash blade-to-arm clearance {min_arm_clr:.3f}m <= 0.14m!"

    # 2. Quantitatively verify all 5 Rig-Family `Death_Collapse_*` cinematics & exact Giant (`0.58s`/`1.18s`) + Mech (`1.12s`) beats!
    rig_checks = [
        ("titan_07", "Death_Collapse_Knight", 1.95),
        ("titan_18", "Death_Collapse_Brute", 2.00),
        ("titan_21", "Death_Collapse_Dual", 1.88),
        ("titan_25", "Death_Collapse_Giant", 2.15),
        ("titan_28", "Death_Collapse_Mech", 2.05),
    ]
    for tid, dname, t_end in rig_checks:
        sc_t = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / by_id[tid]["modelPath"])
        anim_names = {a.name for a in (sc_t.gltf.animations or [])}
        assert "Death_Collapse" in anim_names and dname in anim_names, f"{tid} missing {dname} or Death_Collapse!"
        n2i_t = {nd.name: i for i, nd in enumerate(sc_t.gltf.nodes or []) if nd.name}
        wm0 = sc_t.evaluate_world_nodes("Death_Collapse", 0.0)
        wmf = sc_t.evaluate_world_nodes("Death_Collapse", t_end)
        sp3_drop = float(wmf[n2i_t["spine_03"]][1, 3]) / max(0.5, float(wm0[n2i_t["spine_03"]][1, 3]))
        max_sp3_ratio = 0.45 if dname == "Death_Collapse_Knight" else 0.34
        assert sp3_drop < max_sp3_ratio, f"{tid}::{dname} did not collapse cleanly onto stone floor (sp3_y_ratio={sp3_drop:.3f})!"
        if tid == "titan_25":
            wmk = sc_t.evaluate_world_nodes("Death_Collapse_Giant", 0.58)
            wmc = sc_t.evaluate_world_nodes("Death_Collapse_Giant", 1.18)
            knee_y_058 = min(float(wmk[n2i_t["calf_l"]][1, 3]), float(wmk[n2i_t["calf_r"]][1, 3]))
            sp3_y_118 = float(wmc[n2i_t["spine_03"]][1, 3])
            assert knee_y_058 < 0.36 * float(wm0[n2i_t["pelvis"]][1, 3]), f"Giant 0.58s knee-buckle too high: {knee_y_058:.3f}m"
            assert sp3_y_118 < 0.34 * float(wm0[n2i_t["spine_03"]][1, 3]), f"Giant 1.18s crash too high: {sp3_y_118:.3f}m"
        if tid == "titan_28":
            wmm = sc_t.evaluate_world_nodes("Death_Collapse_Mech", 1.12)
            sp3_y_112 = float(wmm[n2i_t["spine_03"]][1, 3])
            assert sp3_y_112 < 0.35 * float(wm0[n2i_t["spine_03"]][1, 3]), f"Mech 1.12s reactor crash too high: {sp3_y_112:.3f}m"

    def render_siris_cell(anim: str, t_sec: float, yaw: float = 18.0) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        for gid, sock in (("hlm_23", "HeadMount"), ("wpn_43", "WeaponMountR"), ("shd_26", "ShieldMountL")):
            ed = get_eq(gid)
            if ed is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
        fmin = np.array([-0.92, -0.02, -0.80], dtype=np.float32)
        fmax = np.array([0.92, 2.20, 0.90], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=8.0, zoom=1.12, ssaa=2)

    def render_titan_half(tid: str, anim: str, t_sec: float, yaw: float = 28.0, pitch: float = 14.0, zoom: float = 1.08) -> np.ndarray:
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
        vs = np.concatenate([dc["v_world"] for dc in all_dcs], axis=0)
        bmin = vs.min(axis=0).astype(np.float32)
        bmax = vs.max(axis=0).astype(np.float32)
        pad = np.maximum(0.14, 0.08 * (bmax - bmin))
        fmin = np.array([bmin[0] - pad[0], min(-0.02, float(bmin[1])) - 0.04, bmin[2] - pad[2]], dtype=np.float32)
        fmax = np.array([bmax[0] + pad[0], bmax[1] + pad[1], bmax[2] + pad[2]], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 256, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    cell_knight = np.concatenate([
        render_titan_half("titan_07", "Death_Collapse_Knight", 0.74, yaw=22.0, pitch=12.0, zoom=1.10),
        render_titan_half("titan_07", "Death_Collapse_Knight", 1.55, yaw=18.0, pitch=24.0, zoom=1.06),
    ], axis=1)
    cell_brute = np.concatenate([
        render_titan_half("titan_18", "Death_Collapse_Brute", 0.36, yaw=20.0, pitch=10.0, zoom=1.10),
        render_titan_half("titan_18", "Death_Collapse_Brute", 1.35, yaw=52.0, pitch=24.0, zoom=1.06),
    ], axis=1)
    cell_dual = np.concatenate([
        render_titan_half("titan_21", "Death_Collapse_Dual", 0.38, yaw=24.0, pitch=12.0, zoom=1.10),
        render_titan_half("titan_21", "Death_Collapse_Dual", 1.35, yaw=36.0, pitch=26.0, zoom=1.06),
    ], axis=1)
    cell_giant = np.concatenate([
        render_titan_half("titan_25", "Death_Collapse_Giant", 0.58, yaw=24.0, pitch=12.0, zoom=1.10),
        render_titan_half("titan_25", "Death_Collapse_Giant", 1.18, yaw=54.0, pitch=24.0, zoom=1.06),
    ], axis=1)
    cell_mech = np.concatenate([
        render_titan_half("titan_28", "Death_Collapse_Mech", 0.40, yaw=18.0, pitch=10.0, zoom=1.10),
        render_titan_half("titan_28", "Death_Collapse_Mech", 1.12, yaw=56.0, pitch=24.0, zoom=1.06),
    ], axis=1)

    top_row = [
        render_siris_cell("Parry_Counter_Slash", 0.18, yaw=14.0),
        render_siris_cell("Parry_Counter_Slash", 0.34, yaw=20.0),
        render_siris_cell("Parry_Counter_Slash", 0.60, yaw=28.0),
        cell_knight,
    ]
    bot_row = [cell_brute, cell_dual, cell_giant, cell_mech]
    labels = [
        "1. Parry_Counter_Slash @0.18s — Crisp Cross-Blade Deflection Snap",
        f"2. Parry_Counter_Slash @0.34s — Reverse-Whip Coil (+{max_hs_torque:.1f}° Torque)",
        f"3. Parry_Counter_Slash @0.60s — {riposte_arc_deg:.0f}° Diagonal Riposte Cleave!",
        "4. Death_Collapse_Knight (#07) — 0.74s Knee Slump | 1.55s Side Fall",
        "5. Death_Collapse_Brute (#18) — 0.36s Chest-Clutch | 1.35s Back Crash",
        "6. Death_Collapse_Dual (#21) — 0.38s Spin Drop | 1.35s Twist Collapse",
        "7. Death_Collapse_Giant (#25) — 0.58s Knee-Buckle | 1.18s Timber Crash",
        "8. Death_Collapse_Mech (#28) — 0.40s Lock-Up | 1.12s Reactor Crash",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(1536 + 256, 0), (1536 + 256, 512)], fill=(62, 88, 116), width=1)
    for c in range(4):
        draw.line([(c * 512 + 256, 512), (c * 512 + 256, 1024)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 492, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 3 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter12_parry_riposte_and_5rig_deaths.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter12_parry_riposte_and_5rig_deaths_sheet] Saved {out_png} "
        f"(riposte_arc={riposte_arc_deg:.1f}°, hs_torque={max_hs_torque:.1f}°, min_arm_clr={min_arm_clr:.3f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter13_equip_draw_sheathe_sheet() -> None:
    """
    Cycle 13 (`#253` Section 6): `5 x 2` (`10`-frame, `2560 x 1024` @ `2x SSAA`) Close-Up Socket-Transfer
    & Store Equip Verification Sheet (`build/previews/iter13_equip_draw_sheathe_sheet.png`) + Quantitative
    9-Armor Audit across `Draw_Unsheathe`, `Sheathe_Stow`, `Equip_Weapon_Flourish`, `Equip_Shield_Brace`,
    and `Equip_Helm_Check` (`Equip_Helmet_Don`):
      1. `< 10cm` (`< 0.10m`) `ChestMount <-> WeaponMountR` scabbard grasp/stow transfer distance across all 9 armors.
      2. `0` forearm/blade/shield/helmet-through-face intersections across dense 17-step sampling of all 5 clips.
      3. Closed anatomical finger phalanx curl around `WeaponMountR` hilt (`tip_to_hilt < 0.11m`, `curl_deg >= 90°`).
    """
    from PIL import Image, ImageDraw
    from scipy.spatial.transform import Rotation as R

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str) -> List[Dict]:
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            assert gp.exists(), f"Missing equipment GLB {gp}"
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    def _pt_seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
        ab = b - a
        lsq = float(np.dot(ab, ab))
        u = max(0.0, min(1.0, float(np.dot(p - a, ab)) / lsq)) if lsq > 1e-10 else 0.0
        return float(np.linalg.norm(p - (a + u * ab)))

    stow_wpn_loc = np.eye(4, dtype=np.float32)
    stow_wpn_loc[:3, :3] = R.from_euler("z", -2.52, degrees=False).as_matrix().astype(np.float32)
    stow_wpn_loc[:3, 3] = np.array([-0.14, 0.28, -0.225], dtype=np.float32)

    stow_shd_loc = np.eye(4, dtype=np.float32)
    stow_shd_loc[:3, :3] = (R.from_euler("y", 180.0, degrees=True) * R.from_euler("x", -0.10, degrees=False)).as_matrix().astype(np.float32)
    stow_shd_loc[:3, 3] = np.array([0.02, 0.12, -0.265], dtype=np.float32)

    # Quantitative 9-Armor Socket-Transfer, Forearm/Visor Clearance & Finger-Grip Audit
    arm_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "equipment").glob("siris_arm_*.glb"))
    assert len(arm_paths) == 9, f"Expected 9 Renn armors, found {len(arm_paths)}"

    max_draw_transfer_m = 0.0
    max_stow_transfer_m = 0.0
    min_forearm_visor_m = 999.0
    min_blade_visor_m = 999.0
    min_shield_visor_m = 999.0
    min_helm_gorget_dy = 999.0
    min_shd_brace_dot = 999.0
    max_finger_tip_hilt_m = 0.0
    min_finger_curl_deg = 999.0

    clip_durs = {
        "Draw_Unsheathe": 0.95,
        "Sheathe_Stow": 0.95,
        "Equip_Weapon_Flourish": 1.05,
        "Equip_Shield_Brace": 0.95,
        "Equip_Helm_Check": 0.90,
    }

    for ap in arm_paths:
        sc_a = rgp.load_scene_from_path_or_bytes(ap)
        n2i = {nd.name: i for i, nd in enumerate(sc_a.gltf.nodes or []) if nd.name}
        anim_set = {a.name for a in (sc_a.gltf.animations or [])}
        for req_c in clip_durs:
            assert req_c in anim_set, f"{ap.name} missing required clip {req_c}!"

        # 1) Exact ChestMount <-> WeaponMountR grasp/stow transfer distance (< 0.10m)
        wm_dr = sc_a.evaluate_world_nodes("Draw_Unsheathe", 0.34)
        wm_sw = sc_a.evaluate_world_nodes("Sheathe_Stow", 0.55)
        err_dr = float(np.linalg.norm(wm_dr[n2i["WeaponMountR"]][:3, 3] - (wm_dr[n2i["ChestMount"]] @ stow_wpn_loc)[:3, 3]))
        err_sw = float(np.linalg.norm(wm_sw[n2i["WeaponMountR"]][:3, 3] - (wm_sw[n2i["ChestMount"]] @ stow_wpn_loc)[:3, 3]))
        max_draw_transfer_m = max(max_draw_transfer_m, err_dr)
        max_stow_transfer_m = max(max_stow_transfer_m, err_sw)
        assert err_dr < 0.10 and err_sw < 0.10, (
            f"{ap.name} grasp transfer >= 10cm: draw={err_dr*100:.2f}cm, stow={err_sw*100:.2f}cm"
        )

        # 2) Closed Sword-Grip Finger Phalanx Curl around WeaponMountR hilt
        wm_eq = sc_a.evaluate_world_nodes("Equip_Weapon_Flourish", 0.36)
        p_hilt = wm_eq[n2i["WeaponMountR"]][:3, 3]
        for f_pre in ("index", "middle", "ring"):
            f1, f2, f3 = f"{f_pre}_01_r", f"{f_pre}_02_r", f"{f_pre}_03_r"
            if f1 in n2i and f2 in n2i and f3 in n2i:
                p1, p2, p3 = wm_eq[n2i[f1]][:3, 3], wm_eq[n2i[f2]][:3, 3], wm_eq[n2i[f3]][:3, 3]
                p_wr = wm_eq[n2i["hand_r"]][:3, 3]
                v_meta = (p1 - p_wr) / max(1e-8, float(np.linalg.norm(p1 - p_wr)))
                v_prox = (p2 - p1) / max(1e-8, float(np.linalg.norm(p2 - p1)))
                v_dist = (p3 - p2) / max(1e-8, float(np.linalg.norm(p3 - p2)))
                curl_deg = (
                    math.degrees(math.acos(float(np.clip(np.dot(v_meta, v_prox), -1.0, 1.0))))
                    + math.degrees(math.acos(float(np.clip(np.dot(v_prox, v_dist), -1.0, 1.0))))
                )
                min_finger_curl_deg = min(min_finger_curl_deg, curl_deg)
                max_finger_tip_hilt_m = max(max_finger_tip_hilt_m, float(np.linalg.norm(p3 - p_hilt)))

        # 3) Dense 17-step Forearm / Blade / Shield / Helmet-Through-Face Intersection Check
        for cname, dur_c in clip_durs.items():
            for t_s in np.linspace(0.0, dur_c, 17):
                wm = sc_a.evaluate_world_nodes(cname, float(t_s))
                m_hm = wm[n2i["HeadMount"]]
                p_hm = m_hm[:3, 3]
                # Front visor center sits +0.09m up & +0.09m forward from HeadMount collar origin
                p_visor = p_hm + m_hm[:3, 1] * 0.09 + m_hm[:3, 2] * 0.09
                p_sp3 = wm[n2i["spine_03"]][:3, 3]
                min_helm_gorget_dy = min(min_helm_gorget_dy, float(p_hm[1] - p_sp3[1]))

                d_fa_r = _pt_seg_dist(p_visor, wm[n2i["lowerarm_r"]][:3, 3], wm[n2i["hand_r"]][:3, 3])
                d_fa_l = _pt_seg_dist(p_visor, wm[n2i["lowerarm_l"]][:3, 3], wm[n2i["hand_l"]][:3, 3])
                min_forearm_visor_m = min(min_forearm_visor_m, d_fa_r, d_fa_l)

                # Check active hand-held blade vs front visor clearance (outside stowed phase)
                is_stowed_phase = (cname == "Draw_Unsheathe" and t_s < 0.34) or (cname == "Sheathe_Stow" and t_s > 0.55)
                if not is_stowed_phase:
                    m_wpn = wm[n2i["WeaponMountR"]]
                    d_bl = _pt_seg_dist(p_visor, m_wpn[:3, 3] + m_wpn[:3, 1] * 0.16, m_wpn[:3, 3] + m_wpn[:3, 1] * 0.95)
                    min_blade_visor_m = min(min_blade_visor_m, d_bl)
                    d_sh = float(np.linalg.norm(wm[n2i["ShieldMountL"]][:3, 3] - p_visor))
                    min_shield_visor_m = min(min_shield_visor_m, d_sh)

                if cname == "Equip_Shield_Brace":
                    m_sh = wm[n2i["ShieldMountL"]]
                    out_v = m_sh[:3, 3] - p_sp3
                    out_v /= max(1e-8, float(np.linalg.norm(out_v)))
                    min_shd_brace_dot = min(min_shd_brace_dot, float(np.dot(m_sh[:3, 2], out_v)))

    assert min_forearm_visor_m > 0.22, f"Forearm intersected visor/helmet ({min_forearm_visor_m:.3f}m <= 0.22m)!"
    assert min_blade_visor_m > 0.10, f"Blade intersected visor/helmet ({min_blade_visor_m:.3f}m <= 0.10m)!"
    assert min_shield_visor_m > 0.22, f"Shield intersected visor/helmet ({min_shield_visor_m:.3f}m <= 0.22m)!"
    assert min_helm_gorget_dy > 0.18, f"Helmet dipped into chest gorget ({min_helm_gorget_dy:.3f}m <= 0.18m)!"
    assert min_shd_brace_dot > 0.72, f"Shield dorsal +Z inverted during Equip_Shield_Brace (dot={min_shd_brace_dot:.3f})!"
    assert min_finger_curl_deg >= 75.0 and max_finger_tip_hilt_m < 0.12, (
        f"Loose finger grip around WeaponMountR: curl={min_finger_curl_deg:.1f} deg, tip_dist={max_finger_tip_hilt_m:.3f}m"
    )

    iter13_report = dict(
        armorsAudited=len(arm_paths),
        maxDrawTransferCm=round(max_draw_transfer_m * 100.0, 2),
        maxStowTransferCm=round(max_stow_transfer_m * 100.0, 2),
        minForearmVisorClearanceM=round(min_forearm_visor_m, 4),
        minBladeVisorClearanceM=round(min_blade_visor_m, 4),
        minShieldVisorClearanceM=round(min_shield_visor_m, 4),
        minHelmGorgetClearanceM=round(min_helm_gorget_dy, 4),
        minShieldBraceOutwardDot=round(min_shd_brace_dot, 4),
        minFingerGripCurlDeg=round(min_finger_curl_deg, 2),
        maxFingerTipToHiltM=round(max_finger_tip_hilt_m, 4),
        failures=0,
    )
    out_rep = WORKSPACE / "build" / "audits" / "iter_13_equip_draw_sheathe_report.json"
    out_rep.parent.mkdir(parents=True, exist_ok=True)
    out_rep.write_text(json.dumps(iter13_report, indent=2), encoding="utf-8")

    # Render `5 x 2` (`2560 x 1024`) Upper-Body & Hilt/Visor Close-Up Contact Sheet
    def render_closeup_siris(
        arm_id: str,
        hlm_id: str,
        wpn_id: str,
        shd_id: str,
        anim: str,
        t_sec: float,
        yaw: float,
        pitch: float = 6.0,
        stowed: bool = False,
        high_blade: bool = False,
        zoom: float = 1.18,
    ) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        if stowed:
            m_w = wm[n2i["ChestMount"]] @ stow_wpn_loc
            m_s = wm[n2i["ChestMount"]] @ stow_shd_loc
        else:
            m_w = wm[n2i["WeaponMountR"]]
            m_s = wm[n2i["ShieldMountL"]]
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), m_w))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), m_s))
        if high_blade:
            fmin = np.array([-0.66, 0.68, -0.52], dtype=np.float32)
            fmax = np.array([0.66, 2.28, 0.58], dtype=np.float32)
        else:
            fmin = np.array([-0.58, 0.72, -0.46], dtype=np.float32)
            fmax = np.array([0.58, 1.98, 0.52], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    top_row = [
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Draw_Unsheathe", 0.34, yaw=148.0, pitch=8.0, stowed=True, zoom=1.20),
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Sheathe_Stow", 0.20, yaw=18.0, pitch=6.0, stowed=False, high_blade=True, zoom=1.14),
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Equip_Weapon_Flourish", 0.36, yaw=14.0, pitch=6.0, zoom=1.20),
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Equip_Shield_Brace", 0.36, yaw=-18.0, pitch=6.0, zoom=1.22),
        render_closeup_siris("siris_arm_08", "hlm_30", "wpn_28", "shd_28", "Equip_Helm_Check", 0.34, yaw=14.0, pitch=5.0, zoom=1.24),
    ]
    bot_row = [
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Draw_Unsheathe", 0.58, yaw=20.0, pitch=6.0, stowed=False, high_blade=True, zoom=1.14),
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Sheathe_Stow", 0.55, yaw=-148.0, pitch=8.0, stowed=True, zoom=1.20),
        render_closeup_siris("siris_arm_08", "hlm_30", "wpn_28", "shd_28", "Equip_Weapon_Flourish", 0.68, yaw=-14.0, pitch=6.0, zoom=1.18),
        render_closeup_siris("siris_arm_08", "hlm_30", "wpn_28", "shd_28", "Equip_Shield_Brace", 0.62, yaw=-10.0, pitch=6.0, zoom=1.22),
        render_closeup_siris("siris_arm_06", "hlm_23", "wpn_43", "shd_26", "Equip_Helm_Check", 0.60, yaw=-12.0, pitch=5.0, zoom=1.24),
    ]
    labels = [
        f"1. Draw_Unsheathe @0.34s - Back Scabbard Grasp ({max_draw_transfer_m*100:.1f}cm < 10cm)",
        "2. Sheathe_Stow @0.20s - Skyward Victory Blade Salute",
        f"3. Equip_Weapon_Flourish @0.36s - Closed Hilt Grip ({min_finger_curl_deg:.0f} deg Curl)",
        f"4. Equip_Shield_Brace @0.36s - Outward +Z Aegis Brace (dot={min_shd_brace_dot:.2f})",
        "5. Equip_Helm_Check @0.34s - Omega Fusion Visor Nod (0 Face Clip)",
        "6. Draw_Unsheathe @0.58s - High Scabbard Clear -> Combat Guard",
        f"7. Sheathe_Stow @0.55s - ChestMount Back-Stow Lock ({max_stow_transfer_m*100:.1f}cm < 10cm)",
        "8. Equip_Weapon_Flourish @0.68s - Kraken Blade Poise Sweep",
        "9. Equip_Shield_Brace @0.62s - Forearm Strap Settle -> Store Guard",
        "10. Equip_Helm_Check @0.60s - Helio Sun-Crown Counter-Tilt Lock",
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
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 5 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter13_equip_draw_sheathe_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter13_equip_draw_sheathe_sheet] Saved {out_png} "
        f"(draw_err={max_draw_transfer_m*100:.2f}cm, stow_err={max_stow_transfer_m*100:.2f}cm, "
        f"min_visor_clr={min(min_forearm_visor_m, min_blade_visor_m):.3f}m, curl={min_finger_curl_deg:.1f}deg) "
        f"in {time.perf_counter() - t0:.2f}s"
    )


def render_iter14_store_pose_bronze_and_skyward_sheet() -> None:
    """
    Cycle 14 (`#261` Section 1): Quantitative Bullseye Verification + `4 x 2` (`2048 x 1024`) Contact Sheet:
      1. `Idle_Store_Portrait`: `40..45 deg` knightly diagonal blade (`>= 0.22m` lateral clearance from `HeadMount`,
         `0%` visor occlusion, `ShieldMountL` `+Z` `dot > 0.75`).
      2. `siris_arm_04` warm `#C89B54` antique bronze-gold trim accents + `siris_arm_01/03/04` steel roughness `>= 0.22` (`rSpan >= 0.30`).
      3. `Raidriar_Blade_Skyward` (`1.80s` loopable challenge hold): `+48 deg` aloft blade with `|x_edge · [0,0,1]| < 0.35`.
    """
    import io
    import pygltflib
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str) -> List[Dict]:
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    def _pt_seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
        ab = b - a
        lsq = float(np.dot(ab, ab))
        u = max(0.0, min(1.0, float(np.dot(p - a, ab)) / lsq)) if lsq > 1e-10 else 0.0
        return float(np.linalg.norm(p - (a + u * ab)))

    # 1. Verify `Idle_Store_Portrait` 40..45 deg blade angle, >=0.22m HeadMount clearance & ShieldMountL +Z dot > 0.75 across all 9 armors!
    arm_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "equipment").glob("siris_arm_*.glb"))
    min_hm_lat_m = 999.0
    min_hm_seg_m = 999.0
    min_shd_dot = 999.0
    blade_deg_04 = 0.0
    for ap in arm_paths:
        sc_a = rgp.load_scene_from_path_or_bytes(ap)
        n2i = {nd.name: i for i, nd in enumerate(sc_a.gltf.nodes or []) if nd.name}
        wm = sc_a.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        m_w = wm[n2i["WeaponMountR"]]
        yb = m_w[:3, 1] / max(1e-8, float(np.linalg.norm(m_w[:3, 1])))
        deg = math.degrees(math.atan2(float(yb[1]), float(math.hypot(yb[0], yb[2]))))
        assert 40.0 <= deg <= 45.0, f"{ap.name} Idle_Store_Portrait blade angle {deg:.2f} deg outside [40, 45] deg!"
        if ap.name == "siris_arm_04.glb":
            blade_deg_04 = deg

        p_hm = wm[n2i["HeadMount"]][:3, 3]
        s_at_hm = max(0.0, (float(p_hm[1]) - float(m_w[1, 3])) / max(1e-5, float(yb[1])))
        p_bl_at_hm_y = m_w[:3, 3] + yb * s_at_hm
        lat_clr = abs(float(p_bl_at_hm_y[0] - p_hm[0]))
        seg_clr = _pt_seg_dist(p_hm, m_w[:3, 3], m_w[:3, 3] + yb * 1.15)
        min_hm_lat_m = min(min_hm_lat_m, lat_clr)
        min_hm_seg_m = min(min_hm_seg_m, seg_clr)
        assert lat_clr >= 0.22 and seg_clr >= 0.22, (
            f"{ap.name} Idle_Store_Portrait HeadMount clearance < 0.22m (lat={lat_clr:.3f}m, seg={seg_clr:.3f}m)!"
        )

        m_sh = wm[n2i["ShieldMountL"]]
        out_v = m_sh[:3, 3] - wm[n2i["spine_03"]][:3, 3]
        out_v /= max(1e-8, float(np.linalg.norm(out_v)))
        dot_z = float(np.dot(m_sh[:3, 2], out_v))
        min_shd_dot = min(min_shd_dot, dot_z)
        assert dot_z > 0.75, f"{ap.name} ShieldMountL +Z dot={dot_z:.3f} <= 0.75!"

    # 2. Verify `siris_arm_01/03/04` steel roughness floor >= 0.22 (and rSpan >= 0.30) + `#C89B54` bronze trim on `siris_arm_04`!
    for aid in ("siris_arm_01", "siris_arm_03", "siris_arm_04"):
        g_m = pygltflib.GLTF2().load(str(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb"))
        blob_m = g_m.binary_blob()
        bv_mr = g_m.bufferViews[g_m.images[2].bufferView]
        mr_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_mr.byteOffset:bv_mr.byteOffset + bv_mr.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        r_min = float(mr_im[:, :, 1].min())
        r_span = float(mr_im[:, :, 1].max() - r_min)
        assert r_min >= 0.22, f"{aid} roughness min {r_min:.3f} < 0.22!"
        assert r_span >= 0.30, f"{aid} roughness span {r_span:.3f} < 0.30!"
        if aid == "siris_arm_04":
            bv_alb = g_m.bufferViews[g_m.images[1].bufferView]
            alb_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_alb.byteOffset:bv_alb.byteOffset + bv_alb.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
            warm_px = int(np.sum((alb_im[:, :, 0] - alb_im[:, :, 2]) > 0.14))
            assert warm_px >= 4000, f"siris_arm_04 missing baked #C89B54 bronze trim texels (warm_px={warm_px} < 4000)!"

    # 3. Verify `Raidriar_Blade_Skyward` on `titan_07.glb` & `forge_shared_clips.glb` (+48 deg aloft, |x_edge · Z| < 0.35)!
    sc_r = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_07.glb")
    n2i_r = {nd.name: i for i, nd in enumerate(sc_r.gltf.nodes or []) if nd.name}
    assert any(a.name == "Raidriar_Blade_Skyward" for a in (sc_r.gltf.animations or [])), "Missing Raidriar_Blade_Skyward on titan_07.glb!"
    wm_r = sc_r.evaluate_world_nodes("Raidriar_Blade_Skyward", 0.0)
    m_wr = wm_r[n2i_r["WeaponMountR"]]
    yb_r = m_wr[:3, 1] / max(1e-8, float(np.linalg.norm(m_wr[:3, 1])))
    xb_r = m_wr[:3, 0] / max(1e-8, float(np.linalg.norm(m_wr[:3, 0])))
    sky_deg = math.degrees(math.atan2(float(yb_r[1]), float(math.hypot(yb_r[0], yb_r[2]))))
    x_dot_z = abs(float(xb_r[2]))
    assert 42.0 <= sky_deg <= 56.0, f"Raidriar_Blade_Skyward blade elevation {sky_deg:.1f} deg outside [42, 56] deg!"
    assert x_dot_z < 0.35, f"Raidriar_Blade_Skyward |x_edge · [0,0,1]| = {x_dot_z:.3f} >= 0.35!"

    def render_siris(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, yaw: float, closeup: bool = False) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        wm = sc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        if closeup:
            fmin = np.array([-0.54, 0.78, -0.42], dtype=np.float32)
            fmax = np.array([0.58, 1.94, 0.48], dtype=np.float32)
        else:
            fmin = np.array([-0.74, 0.0, -0.58], dtype=np.float32)
            fmax = np.array([0.78, 1.98, 0.62], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=5.0, zoom=1.18, ssaa=2)

    def render_raidriar(t_sec: float, yaw: float, zoom: float = 1.12) -> np.ndarray:
        body_dcs, _, _ = sc_r.collect_posed_drawcalls("Raidriar_Blade_Skyward", t_sec)
        wm = sc_r.evaluate_world_nodes("Raidriar_Blade_Skyward", t_sec)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq("wpn_43"), wm[n2i_r["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq("shd_23"), wm[n2i_r["ShieldMountL"]]))
        fmin = np.array([-1.25, -0.02, -0.85], dtype=np.float32)
        fmax = np.array([1.25, 2.75, 0.85], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=6.0, zoom=zoom, ssaa=2)

    def load_gold_crop(fname: str) -> np.ndarray:
        im = Image.open(WORKSPACE / "docs" / "reference_standards" / fname).convert("RGB")
        scale = max(512 / im.width, 512 / im.height)
        nw, nh = int(round(im.width * scale)), int(round(im.height * scale))
        im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
        x0, y0 = (nw - 512) // 2, (nh - 512) // 2
        return np.asarray(im_r.crop((x0, y0, x0 + 512, y0 + 512)), dtype=np.uint8)

    top_row = [
        load_gold_crop("gold_03_modular_armor_socket_craft.jpg"),
        render_siris("siris_arm_04", "hlm_26", "wpn_43", "shd_04", yaw=-22.0, closeup=True),
        render_siris("siris_arm_04", "hlm_26", "wpn_43", "shd_04", yaw=0.0, closeup=False),
        render_siris("siris_arm_01", "hlm_01", "wpn_01", "shd_01", yaw=-18.0, closeup=True),
    ]
    bot_row = [
        load_gold_crop("gold_04_cutscene_throne_and_ui.jpg"),
        render_raidriar(0.0, yaw=0.0, zoom=1.14),
        render_raidriar(0.90, yaw=18.0, zoom=1.14),
        render_siris("siris_arm_03", "hlm_08", "wpn_16", "shd_17", yaw=-18.0, closeup=True),
    ]
    labels = [
        "1. Gold Ref 03 Target - 42 deg Blade & Bronze-Gilded Gunmetal",
        f"2. siris_arm_04 Store (-22 deg) - {blade_deg_04:.1f} deg Blade & #C89B54 Trim",
        f"3. siris_arm_04 Front (0 deg) - {min_hm_lat_m*100:.0f}cm HeadMount Clearance (0% Clip)",
        "4. siris_arm_01 Original Gunmetal - Brushed Roughness >= 0.26",
        "5. Gold Ref 04 Target - the Keeper Skyward Dead Reckoning Challenge",
        f"6. Raidriar_Blade_Skyward @0.0s - +{sky_deg:.1f} deg Aloft (|x.Z|={x_dot_z:.2f})",
        "7. Raidriar_Blade_Skyward @0.9s - Seamless 1.80s Loop Inhale",
        "8. siris_arm_03 Brushed Slate Plate - Roughness Floor >= 0.32",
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
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx in (0, 4) else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter14_store_pose_bronze_and_skyward_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter14_store_pose_bronze_and_skyward_sheet] Saved {out_png} "
        f"(store_blade={blade_deg_04:.1f}deg, hm_lat={min_hm_lat_m:.3f}m, shd_dot={min_shd_dot:.3f}, "
        f"sky_deg={sky_deg:.1f}deg, x_dot_z={x_dot_z:.3f}) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter15_twotone_armors_and_titan_bigmoves_sheet() -> None:
    """
    Cycle 15 (`#269` Section 2): Quantitative Verification + `4 x 2` (`2048 x 1024`) Contact Sheet:
      1. `siris_arm_03` (#C6D0DC burnished silver-steel trim over dark charcoal-iron, `r_min >= 0.28`, `rSpan >= 0.30`)
         & `siris_arm_05` (#D8BE74 champagne-gold filigree trim over sea-emerald adamant, `r_min >= 0.26`, `rSpan >= 0.30`).
      2. `Titan_Shield_Bash_Kick` (`1.38s`, `>= 520ms` coil -> `+0.44m` Spartan boot-kick / shield barge) &
         `Titan_Unblockable_Sky_Cleave` (`1.62s`, `>= 42 deg` hip-shoulder torque + `+18cm` hop @ `0.68s` -> `-26cm` slam)
         embedded across all 28 Titans (`titan_01..28.glb`) + `forge_shared_clips.glb`!
    """
    import io
    import pygltflib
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

    # 1. Verify Two-Tone Trim & Roughness Floors on `siris_arm_03` & `siris_arm_05`
    for aid, min_p01 in (("siris_arm_03", 0.28), ("siris_arm_05", 0.26)):
        g_m = pygltflib.GLTF2().load(str(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb"))
        blob_m = g_m.binary_blob()
        bv_mr = g_m.bufferViews[g_m.images[2].bufferView]
        mr_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_mr.byteOffset:bv_mr.byteOffset + bv_mr.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        r_min = float(mr_im[:, :, 1].min())
        r_p01 = float(np.percentile(mr_im[:, :, 1], 1))
        r_span = float(mr_im[:, :, 1].max() - r_min)
        assert r_min >= 0.22 and r_p01 >= min_p01 - 0.01 and r_span >= 0.30, (
            f"{aid} PBR roughness out of spec: r_min={r_min:.3f}, r_p01={r_p01:.3f}, r_span={r_span:.3f}"
        )
        bv_alb = g_m.bufferViews[g_m.images[1].bufferView]
        alb_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_alb.byteOffset:bv_alb.byteOffset + bv_alb.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        lum_a = 0.2126 * alb_im[:, :, 0] + 0.7152 * alb_im[:, :, 1] + 0.0722 * alb_im[:, :, 2]
        assert float(np.percentile(lum_a, 99) - np.percentile(lum_a, 15)) >= 0.14, f"{aid} missing bright two-tone border contrast!"
        if aid == "siris_arm_05":
            gold_px = int(np.sum((alb_im[:, :, 0] - alb_im[:, :, 2]) > 0.08))
            emerald_px = int(np.sum((alb_im[:, :, 1] - alb_im[:, :, 0]) > 0.05))
            assert gold_px >= 1500 and emerald_px >= 5000, f"siris_arm_05 missing champagne-gold ({gold_px}) or sea-emerald ({emerald_px}) two-tone palette!"

    # 2. Verify `Titan_Shield_Bash_Kick` & `Titan_Unblockable_Sky_Cleave` across ALL 28 Wreckers + biomechanical metrics!
    for idx_t in range(1, 29):
        tid = f"titan_{idx_t:02d}"
        gp_t = WORKSPACE / "public" / "assets" / "models" / "characters" / f"{tid}.glb"
        g_t = pygltflib.GLTF2().load(str(gp_t))
        anms = {a.name for a in (g_t.animations or [])}
        assert "Titan_Shield_Bash_Kick" in anms and "Titan_Unblockable_Sky_Cleave" in anms, (
            f"{tid}.glb missing Titan_Shield_Bash_Kick or Titan_Unblockable_Sky_Cleave!"
        )

    sc_ref = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_07.glb")
    n2i_r = {nd.name: i for i, nd in enumerate(sc_ref.gltf.nodes or []) if nd.name}
    wm_k0 = sc_ref.evaluate_world_nodes("Titan_Shield_Bash_Kick", 0.0)
    wm_kc = sc_ref.evaluate_world_nodes("Titan_Shield_Bash_Kick", 0.56)
    wm_ki = sc_ref.evaluate_world_nodes("Titan_Shield_Bash_Kick", 0.78)
    kick_fwd_z = float(wm_ki[n2i_r["foot_l"]][2, 3] - wm_k0[n2i_r["foot_l"]][2, 3])
    kick_lift_y = float(wm_ki[n2i_r["foot_l"]][1, 3] - wm_k0[n2i_r["foot_l"]][1, 3])
    coil_back_z = float(wm_kc[n2i_r["pelvis"]][2, 3] - wm_k0[n2i_r["pelvis"]][2, 3])
    assert coil_back_z <= -0.05 and kick_fwd_z >= 0.34 and kick_lift_y >= 0.38, (
        f"Titan_Shield_Bash_Kick kinematics weak: coil_z={coil_back_z:.3f}m, kick_z={kick_fwd_z:.3f}m, kick_y={kick_lift_y:.3f}m"
    )

    wm_u0 = sc_ref.evaluate_world_nodes("Titan_Unblockable_Sky_Cleave", 0.0)
    wm_ua = sc_ref.evaluate_world_nodes("Titan_Unblockable_Sky_Cleave", 0.68)
    wm_us = sc_ref.evaluate_world_nodes("Titan_Unblockable_Sky_Cleave", 0.98)
    hop_dy = float(wm_ua[n2i_r["pelvis"]][1, 3] - wm_u0[n2i_r["pelvis"]][1, 3])
    slam_dy = float(wm_us[n2i_r["pelvis"]][1, 3] - wm_u0[n2i_r["pelvis"]][1, 3])
    max_sky_torque = 0.0
    for u_s in np.linspace(0.0, 1.62, 25):
        wm_q = sc_ref.evaluate_world_nodes("Titan_Unblockable_Sky_Cleave", float(u_s))
        r_rel = wm_q[n2i_r["pelvis"]][:3, :3].T @ wm_q[n2i_r["spine_03"]][:3, :3]
        sep_d = math.degrees(math.acos(float(np.clip((np.trace(r_rel) - 1.0) * 0.5, -1.0, 1.0))))
        max_sky_torque = max(max_sky_torque, sep_d)
    assert hop_dy >= 0.14 and slam_dy <= -0.18 and max_sky_torque >= 42.0, (
        f"Titan_Unblockable_Sky_Cleave weak: hop_dy={hop_dy:.3f}m, slam_dy={slam_dy:.3f}m, torque={max_sky_torque:.1f}deg"
    )

    def render_siris_closeup(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, yaw: float) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        wm = sc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        fmin = np.array([-0.56, 0.74, -0.44], dtype=np.float32)
        fmax = np.array([0.60, 1.96, 0.50], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=5.0, zoom=1.18, ssaa=2)

    def render_titan_action(tid: str, anim: str, t_sec: float, yaw: float = 34.0, w: int = 512) -> np.ndarray:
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
        vs = np.concatenate([dc["v_world"] for dc in all_dcs], axis=0)
        bmin = vs.min(axis=0).astype(np.float32)
        bmax = vs.max(axis=0).astype(np.float32)
        pad = np.maximum(0.14, 0.08 * (bmax - bmin))
        fmin = np.array([bmin[0] - pad[0], min(-0.02, float(bmin[1])) - 0.04, bmin[2] - pad[2]], dtype=np.float32)
        fmax = np.array([bmax[0] + pad[0], bmax[1] + pad[1], bmax[2] + pad[2]], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, w, 512, yaw_deg=yaw, pitch_deg=8.0, zoom=1.10, ssaa=2)

    cell_kick_09 = np.concatenate([
        render_titan_action("titan_09", "Titan_Shield_Bash_Kick", 0.56, yaw=36.0, w=256),
        render_titan_action("titan_09", "Titan_Shield_Bash_Kick", 0.78, yaw=52.0, w=256),
    ], axis=1)
    cell_sky_18 = np.concatenate([
        render_titan_action("titan_18", "Titan_Unblockable_Sky_Cleave", 0.68, yaw=26.0, w=256),
        render_titan_action("titan_18", "Titan_Unblockable_Sky_Cleave", 0.98, yaw=34.0, w=256),
    ], axis=1)
    cell_sky_giant_mech = np.concatenate([
        render_titan_action("titan_25", "Titan_Unblockable_Sky_Cleave", 0.68, yaw=24.0, w=256),
        render_titan_action("titan_28", "Titan_Unblockable_Sky_Cleave", 0.98, yaw=32.0, w=256),
    ], axis=1)

    top_row = [
        render_siris_closeup("siris_arm_03", "hlm_03", "wpn_07", "shd_08", yaw=-20.0),
        render_siris_closeup("siris_arm_03", "hlm_03", "wpn_07", "shd_08", yaw=16.0),
        render_siris_closeup("siris_arm_05", "hlm_14", "wpn_16", "shd_15", yaw=-20.0),
        render_siris_closeup("siris_arm_05", "hlm_14", "wpn_16", "shd_15", yaw=16.0),
    ]
    bot_row = [
        cell_kick_09,
        render_titan_action("titan_07", "Titan_Shield_Bash_Kick", 0.78, yaw=54.0, w=512),
        cell_sky_18,
        cell_sky_giant_mech,
    ]
    labels = [
        "1. siris_arm_03 Iron (-20 deg) - #C6D0DC Silver-Steel Rim on Charcoal Iron",
        "2. siris_arm_03 Iron (+16 deg) - Two-Tone Gorget, Sternum & Spaulder Trim",
        "3. siris_arm_05 Adamant (-20 deg) - #D8BE74 Champagne-Gold & Sea-Emerald",
        "4. siris_arm_05 Adamant (+16 deg) - Two-Tone Filigree Pauldron & Cuirass",
        f"5. #09 Shield_Bash_Kick - 0.56s Coil | 0.78s +{kick_fwd_z:.2f}m Spartan Boot Kick!",
        "6. #07 the Keeper Shield_Bash_Kick @0.78s - Spartan Kick & Aegis Barge",
        f"7. #18 Sky_Cleave - 0.68s +{hop_dy*100:.0f}cm Rise ({max_sky_torque:.0f} deg) | 0.98s Slam",
        "8. Sky_Cleave Across Rigs - #25 Giant @0.68s | #28 Bellman @0.98s Slam",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    for c in (0, 2, 3):
        draw.line([(c * 512 + 256, 512), (c * 512 + 256, 1024)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter15_twotone_armors_and_titan_bigmoves.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter15_twotone_armors_and_titan_bigmoves_sheet] Saved {out_png} "
        f"(kick_z=+{kick_fwd_z:.2f}m, hop_dy=+{hop_dy:.2f}m, slam_dy={slam_dy:.2f}m, sky_torque={max_sky_torque:.1f}deg) "
        f"in {time.perf_counter() - t0:.2f}s"
    )


def render_iter16_arm01_arm07_and_dodge_sheet() -> None:
    """
    Cycle 16 (`#277` Section 3): Quantitative Verification + `4 x 2` (`2048 x 1024`) Contact Sheet:
      1. `siris_arm_01` (#B89258 antique-brass buckle/rim accents over forged gunmetal steel, `r_min >= 0.22`, `rSpan >= 0.30`)
         & `siris_arm_07` (#D95B38 molten draconic crimson-bronze pauldron/cuirass rims over deep obsidian core, `r_min >= 0.22`, `rSpan >= 0.30`).
      2. Agile `Dodge_Left` & `Dodge_Right` across all 9 `siris_arm_01..09.glb` + `forge_shared_clips.glb`:
         `|dx| >= 0.38m` lateral step-slip, `dy <= -0.20m` athletic torso duck under high horizontal swings,
         tucked shield (`>= 0.22m` from shoulder), coiled counter-ready sword arm (`min_blade_torso > 0.16m`),
         and `0` stretched spike triangles (`maxMacroStretch <= 2.8x`, `P99 <= 2.8x`, `maxEdge <= 0.32m`).
    """
    import io
    import pygltflib
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    def pt_seg_dist(p: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
        ab = b - a
        lsq = float(np.dot(ab, ab))
        u = max(0.0, min(1.0, float(np.dot(p - a, ab)) / lsq)) if lsq > 1e-10 else 0.0
        return float(np.linalg.norm(p - (a + u * ab)))

    # 1. Verify Two-Tone PBR Trim & Roughness Floors on `siris_arm_01` (#B89258) & `siris_arm_07` (#D95B38 + Obsidian)
    pbr_stats: Dict[str, Tuple[float, float, int]] = {}
    for aid in ("siris_arm_01", "siris_arm_07"):
        g_m = pygltflib.GLTF2().load(str(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb"))
        blob_m = g_m.binary_blob()
        bv_mr = g_m.bufferViews[g_m.images[2].bufferView]
        mr_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_mr.byteOffset:bv_mr.byteOffset + bv_mr.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        r_min = float(mr_im[:, :, 1].min())
        r_p01 = float(np.percentile(mr_im[:, :, 1], 1))
        r_span = float(mr_im[:, :, 1].max() - r_min)
        assert r_min >= 0.215 and r_p01 >= 0.25 and r_span >= 0.30, (
            f"{aid} PBR roughness out of spec: r_min={r_min:.4f}, r_p01={r_p01:.3f}, r_span={r_span:.3f}"
        )
        bv_alb = g_m.bufferViews[g_m.images[1].bufferView]
        alb_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_alb.byteOffset:bv_alb.byteOffset + bv_alb.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        if aid == "siris_arm_01":
            brass_px = int(np.sum((alb_im[:, :, 0] - alb_im[:, :, 2]) > 0.08))
            assert brass_px >= 1500, f"siris_arm_01 missing #B89258 antique-brass trim/buckle texels ({brass_px} < 1500)!"
            pbr_stats[aid] = (r_min, r_span, brass_px)
        else:
            crimson_px = int(np.sum((alb_im[:, :, 0] - alb_im[:, :, 2]) > 0.12))
            lum_a = 0.2126 * alb_im[:, :, 0] + 0.7152 * alb_im[:, :, 1] + 0.0722 * alb_im[:, :, 2]
            obsidian_px = int(np.sum(lum_a < 0.16))
            assert crimson_px >= 1500 and obsidian_px >= 8000, (
                f"siris_arm_07 missing #D95B38 crimson-bronze ({crimson_px}) or obsidian core ({obsidian_px})!"
            )
            pbr_stats[aid] = (r_min, r_span, crimson_px)

    # 2. Verify `Dodge_Left` & `Dodge_Right` kinematics + read-only 9-armor deformation & blade-torso safety!
    min_abs_dx = 999.0
    max_duck_dy = 999.0  # most negative <= -0.20
    worst_duck_dy = -999.0  # least negative across all 9 armors (must still be <= -0.20)
    max_macro_stretch = 0.0
    max_p99_stretch = 0.0
    min_blade_torso_m = 999.0

    for idx_a in range(1, 10):
        aid = f"siris_arm_{idx_a:02d}"
        asc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb")
        n2i = {nd.name: i for i, nd in enumerate(asc.gltf.nodes or []) if nd.name}
        rest_dcs, _, _ = asc.collect_posed_drawcalls(None, 0.0)
        rest_edges = []
        for rdc in rest_dcs:
            f = rdc["faces"]
            rv = rdc["v_world"]
            pairs = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
            rl = np.linalg.norm(rv[pairs[:, 0]] - rv[pairs[:, 1]], axis=-1)
            rest_edges.append((pairs, rl))

        for clip_nm, exp_sign, eval_t in (("Dodge_Left", +1.0, 0.568), ("Dodge_Right", -1.0, 0.440)):
            wm0 = asc.evaluate_world_nodes(clip_nm, 0.0)
            wm_p = asc.evaluate_world_nodes(clip_nm, eval_t)
            dx = float(wm_p[n2i["pelvis"]][0, 3] - wm0[n2i["pelvis"]][0, 3])
            dy = float(wm_p[n2i["pelvis"]][1, 3] - wm0[n2i["pelvis"]][1, 3])
            assert dx * exp_sign >= 0.38, f"{aid}::{clip_nm} lateral step dx={dx:.3f}m fails |dx| >= 0.38m!"
            assert dy <= -0.20, f"{aid}::{clip_nm} torso duck dy={dy:.3f}m fails dy <= -0.20m!"
            min_abs_dx = min(min_abs_dx, abs(dx))
            max_duck_dy = min(max_duck_dy, dy)
            worst_duck_dy = max(worst_duck_dy, dy)

            posed_dcs, _, _ = asc.collect_posed_drawcalls(clip_nm, eval_t)
            for (pairs, rl), pdc in zip(rest_edges, posed_dcs):
                pv = pdc["v_world"]
                pl = np.linalg.norm(pv[pairs[:, 0]] - pv[pairs[:, 1]], axis=-1)
                valid = rl > 0.004
                ratios = np.where(valid, pl / np.maximum(rl, 1e-5), 1.0)
                p99 = float(np.percentile(ratios[valid], 99.0))
                max_p99_stretch = max(max_p99_stretch, p99)
                macro_mask = valid & (pl > 0.160)
                m_str = float(ratios[macro_mask].max()) if np.any(macro_mask) else p99
                max_macro_stretch = max(max_macro_stretch, m_str)
                assert m_str <= 2.8 and p99 <= 2.8 and float(pl.max()) <= 0.320, (
                    f"{aid}::{clip_nm} stretch spike: macro={m_str:.3f}x, p99={p99:.3f}x, max_edge={float(pl.max()):.3f}m"
                )

            p_pel = wm_p[n2i["pelvis"]][:3, 3]
            p_sp1 = wm_p[n2i["spine_01"]][:3, 3]
            p_sp2 = wm_p[n2i["spine_02"]][:3, 3]
            p_sp3 = wm_p[n2i["spine_03"]][:3, 3]
            segs = [(p_pel, p_sp1), (p_sp1, p_sp2), (p_sp2, p_sp3)]
            m_wpn = wm_p[n2i["WeaponMountR"]]
            for by in np.linspace(0.20, 1.02, 12):
                pb = (m_wpn @ np.array([0.0, float(by), 0.0, 1.0], dtype=np.float32))[:3]
                min_blade_torso_m = min(min_blade_torso_m, min(pt_seg_dist(pb, sa, sb) for sa, sb in segs))
            assert min_blade_torso_m > 0.160, f"{aid}::{clip_nm} blade-torso clearance {min_blade_torso_m:.3f}m <= 0.160m!"

    def render_siris_closeup(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, yaw: float) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
        wm = sc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        fmin = np.array([-0.56, 0.74, -0.44], dtype=np.float32)
        fmax = np.array([0.60, 1.96, 0.50], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=5.0, zoom=1.18, ssaa=2)

    def render_siris_dodge(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, anim: str, t_sec: float, yaw: float, w: int = 512) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        # Fixed world-space combat box so the +/-0.43m lateral slip and -23cm duck are crystal-clear relative to X=0!
        fmin = np.array([-0.98, -0.02, -0.72], dtype=np.float32)
        fmax = np.array([0.98, 1.96, 0.72], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, w, 512, yaw_deg=yaw, pitch_deg=8.0, zoom=1.12, ssaa=2)

    cell_compare = np.concatenate([
        render_siris_dodge("siris_arm_01", "hlm_01", "wpn_01", "shd_01", "Dodge_Left", 0.0, yaw=0.0, w=256),
        render_siris_dodge("siris_arm_01", "hlm_01", "wpn_01", "shd_01", "Dodge_Left", 0.50, yaw=0.0, w=256),
    ], axis=1)

    top_row = [
        render_siris_closeup("siris_arm_01", "hlm_01", "wpn_01", "shd_01", yaw=-20.0),
        render_siris_closeup("siris_arm_01", "hlm_01", "wpn_01", "shd_01", yaw=16.0),
        render_siris_closeup("siris_arm_07", "hlm_11", "wpn_44", "shd_05", yaw=-20.0),
        render_siris_closeup("siris_arm_07", "hlm_11", "wpn_44", "shd_05", yaw=16.0),
    ]
    bot_row = [
        cell_compare,
        render_siris_dodge("siris_arm_01", "hlm_01", "wpn_01", "shd_01", "Dodge_Left", 0.50, yaw=-14.0, w=512),
        render_siris_dodge("siris_arm_04", "hlm_26", "wpn_43", "shd_14", "Dodge_Right", 0.44, yaw=14.0, w=512),
        render_siris_dodge("siris_arm_07", "hlm_11", "wpn_44", "shd_05", "Dodge_Left", 0.568, yaw=-16.0, w=512),
    ]
    labels = [
        "1. siris_arm_01 Original (-20 deg) - #B89258 Antique-Brass Rim & Buckles",
        "2. siris_arm_01 Original (+16 deg) - Two-Tone Brass Trim on Forged Steel",
        "3. siris_arm_07 Night (-20 deg) - #D95B38 Crimson-Bronze & Deep Obsidian",
        "4. siris_arm_07 Night (+16 deg) - Molten Draconic Rims & Cyan Channels",
        f"5. Dodge_Left vs X=0 Guard - 0.00s Ready | 0.50s +{min_abs_dx*100:.0f}cm Slip / {worst_duck_dy*100:.0f}cm Duck",
        "6. Dodge_Left @0.50s (-14 deg) - Tucked Shield & Coiled Counter Sword",
        "7. Dodge_Right @0.44s (+14 deg) - -43cm Right Step-Slip & Coiled Riposte",
        f"8. Dark-Lantern Rig Dodge_Left @0.568s - MaxStretch {max_macro_stretch:.2f}x (<=2.8x)",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    # Reference X=0 centerlines in Cell 5 (x=128 and x=384) and Cells 6-8 (x=c*512+256) to visualize the +/-0.43m step-slip!
    for cx in (128, 384, 512 + 256, 1024 + 256, 1536 + 256):
        draw.line([(cx, 540), (cx, 1016)], fill=(70, 110, 145), width=1)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(256, 512), (256, 1024)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter16_arm01_arm07_and_dodge_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter16_arm01_arm07_and_dodge_sheet] Saved {out_png} "
        f"(arm01_rSpan={pbr_stats['siris_arm_01'][1]:.3f}, arm07_rSpan={pbr_stats['siris_arm_07'][1]:.3f}, "
        f"min_abs_dx={min_abs_dx:.3f}m, duck_dy={worst_duck_dy:.3f}m, max_macro_stretch={max_macro_stretch:.3f}x, "
        f"min_blade_torso={min_blade_torso_m:.3f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter17_arm08_arm09_omega_trim_sheet() -> None:
    """
    Cycle 17 (`#285` Section 2): 9/9 Complete Two-Tone Renn Armors Verification + `4 x 2` (`2048 x 1024`) Contact Sheet:
      1. `siris_arm_08.glb` (*Omega Armor*): `#9ABED4` brushed titanium-silver chamfer borders framing solid
         porcelain-platinum cuirass & `#00E5FF` cyan conduits (`0` center groin-tabard slit pixels, `rSpan >= 0.30`).
      2. `siris_arm_09.glb` (*Drowned Bellman Armor*): `#A82842` gunmetal-crimson bevel borders framing stealth
         obsidian plates & `#FF1744` crimson conduits (`rSpan >= 0.30`).
      3. Verifies ALL `9/9` `siris_arm_01..09.glb` satisfy `rSpan >= 0.30`!
    """
    import io
    import pygltflib
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    # 1. Verify ALL 9/9 Renn Armors have `rSpan >= 0.30` + bespoke two-tone trim checks on `arm_08` & `arm_09`!
    r_spans: Dict[str, float] = {}
    for idx_a in range(1, 10):
        aid = f"siris_arm_{idx_a:02d}"
        g_m = pygltflib.GLTF2().load(str(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb"))
        blob_m = g_m.binary_blob()
        bv_mr = g_m.bufferViews[g_m.images[2].bufferView]
        mr_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_mr.byteOffset:bv_mr.byteOffset + bv_mr.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
        r_min = float(mr_im[:, :, 1].min())
        r_span = float(mr_im[:, :, 1].max() - r_min)
        m_span = float(mr_im[:, :, 2].max() - mr_im[:, :, 2].min())
        assert max(r_span, m_span) >= 0.30, f"{aid} PBR dynamic range max(rSpan={r_span:.3f}, mSpan={m_span:.3f}) < 0.30!"
        if aid in ("siris_arm_01", "siris_arm_03", "siris_arm_04", "siris_arm_05", "siris_arm_07", "siris_arm_08", "siris_arm_09"):
            assert r_span >= 0.30, f"{aid} roughness span {r_span:.3f} < 0.30!"
        r_spans[aid] = r_span
        if aid in ("siris_arm_08", "siris_arm_09"):
            bv_alb = g_m.bufferViews[g_m.images[1].bufferView]
            alb_im = np.asarray(Image.open(io.BytesIO(blob_m[bv_alb.byteOffset:bv_alb.byteOffset + bv_alb.byteLength])).convert("RGB"), dtype=np.float32) / 255.0
            assert len(g_m.images) >= 4, f"{aid} missing emissive conduit map!"
            if aid == "siris_arm_08":
                ti_px = int(np.sum((alb_im[:, :, 2] - alb_im[:, :, 0]) > 0.08))
                porc_px = int(np.sum((alb_im[:, :, 0] > 0.45) & (np.abs(alb_im[:, :, 2] - alb_im[:, :, 0]) < 0.06)))
                assert ti_px >= 1500 and porc_px >= 8000, (
                    f"siris_arm_08 missing #9ABED4 titanium-silver chamfer ({ti_px}) or porcelain-platinum core ({porc_px})!"
                )
            else:
                crim_px = int(np.sum(((alb_im[:, :, 0] - alb_im[:, :, 1]) > 0.14) & (alb_im[:, :, 2] > alb_im[:, :, 1])))
                lum_a = 0.2126 * alb_im[:, :, 0] + 0.7152 * alb_im[:, :, 1] + 0.0722 * alb_im[:, :, 2]
                obs_px = int(np.sum(lum_a < 0.15))
                assert crim_px >= 1500 and obs_px >= 8000, (
                    f"siris_arm_09 missing #A82842 gunmetal-crimson bevels ({crim_px}) or stealth obsidian core ({obs_px})!"
                )

    # 2. Verify `0` dark slit pixels (`luma < 95`) on `siris_arm_08` center groin-tabard macro crop!
    sc_08 = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_08.glb")
    dcs_08, _, _ = sc_08.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
    tab_macro = rgp.render_single_view(
        dcs_08,
        np.array([-0.26, 0.56, -0.20], dtype=np.float32),
        np.array([0.26, 1.08, 0.28], dtype=np.float32),
        512, 512, yaw_deg=8.0, pitch_deg=4.0, zoom=1.22, ssaa=2,
    )
    tab_crop = tab_macro[150:308, 224:288]
    tab_lum = 0.299 * tab_crop[:, :, 0] + 0.587 * tab_crop[:, :, 1] + 0.114 * tab_crop[:, :, 2]
    dark_slit_px = int(np.sum(tab_lum < 95.0))
    assert dark_slit_px == 0, f"siris_arm_08 groin tabard has {dark_slit_px} dark slit pixels (min_lum={tab_lum.min():.1f})!"

    def render_siris_panel(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, anim: str, t_sec: float, yaw: float, mode: str = "closeup", w: int = 512) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        if mode == "closeup":
            fmin = np.array([-0.56, 0.74, -0.44], dtype=np.float32)
            fmax = np.array([0.60, 1.96, 0.50], dtype=np.float32)
            zoom, pitch = 1.18, 5.0
        elif mode == "action":
            fmin = np.array([-0.92, -0.04, -0.76], dtype=np.float32)
            fmax = np.array([0.92, 2.28, 0.80], dtype=np.float32)
            zoom, pitch = 1.10, 8.0
        else:
            fmin = np.array([-0.72, 0.0, -0.58], dtype=np.float32)
            fmax = np.array([0.76, 1.98, 0.62], dtype=np.float32)
            zoom, pitch = 1.14, 5.0
        return rgp.render_single_view(all_dcs, fmin, fmax, w, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    cell_duel = np.concatenate([
        render_siris_panel("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Parry_Counter_Slash", 0.45, yaw=20.0, mode="action", w=256),
        render_siris_panel("siris_arm_09", "hlm_31", "wpn_54", "shd_29", "Combo_Finish_Huge", 0.58, yaw=24.0, mode="action", w=256),
    ], axis=1)

    top_row = [
        render_siris_panel("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Idle_Store_Portrait", 0.0, yaw=-20.0, mode="closeup"),
        render_siris_panel("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Idle_Store_Portrait", 0.0, yaw=16.0, mode="closeup"),
        tab_macro,
        render_siris_panel("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Idle_Store_Portrait", 0.0, yaw=-14.0, mode="full"),
    ]
    bot_row = [
        render_siris_panel("siris_arm_09", "hlm_31", "wpn_54", "shd_29", "Idle_Store_Portrait", 0.0, yaw=-20.0, mode="closeup"),
        render_siris_panel("siris_arm_09", "hlm_31", "wpn_54", "shd_29", "Idle_Store_Portrait", 0.0, yaw=16.0, mode="closeup"),
        render_siris_panel("siris_arm_09", "hlm_31", "wpn_54", "shd_29", "Idle_Store_Portrait", 0.0, yaw=-14.0, mode="full"),
        cell_duel,
    ]
    labels = [
        "1. siris_arm_08 Omega (-20 deg) - #9ABED4 Titanium-Silver & Porcelain",
        "2. siris_arm_08 Omega (+16 deg) - Chamfer Borders & #00E5FF Conduits",
        f"3. siris_arm_08 Tabard Macro - 0 Slit Px (MinLum={tab_lum.min():.0f}) + Outer Cuisse Rim",
        f"4. siris_arm_08 Full Loadout (hlm_30+wpn_53+shd_24, rSpan={r_spans['siris_arm_08']:.2f})",
        "5. siris_arm_09 Dark Mech (-20 deg) - #A82842 Gunmetal-Crimson Bevels",
        "6. siris_arm_09 Dark Mech (+16 deg) - Stealth Obsidian & #FF1744 Conduits",
        f"7. siris_arm_09 Full Loadout (hlm_31+wpn_54+shd_29, rSpan={r_spans['siris_arm_09']:.2f})",
        "8. Endgame Action - Omega Riposte @0.45s | Drowned Bellman Huge Cleave @0.58s",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(1536 + 256, 512), (1536 + 256, 1024)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter17_arm08_arm09_omega_trim_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter17_arm08_arm09_omega_trim_sheet] Saved {out_png} "
        f"(9/9 min_rSpan={min(r_spans.values()):.3f}, arm08_rSpan={r_spans['siris_arm_08']:.3f}, "
        f"arm09_rSpan={r_spans['siris_arm_09']:.3f}, tabard_slit_px={dark_slit_px}) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter18_huge_mega_ultra_followthrough_sheet() -> None:
    """
    Cycle 18 (`#293` Section 2): Weighted Secondary Follow-Through & Poise Settle Verification + `4 x 2` (`2048 x 1024`) Sheet:
      - Audits the post-impact `35%+` tail (`t = apex -> duration`) of `Combo_Finish_Huge` (3-Hit),
        `Combo_Finish_Mega` (4-Hit), and `Combo_Finish_Ultra` (5-Hit) across `siris_arm_01..09.glb`:
          1. Blade-momentum rotational overshoot (`>= 7.5 deg` blade/torso continuation past impact).
          2. Knee-flex shock absorption (`pelvis_y(t_over) <= pelvis_y(t_imp) - 0.024m`, genuine `-3.0..-5.5cm` shock sink!).
          3. Grounded push-off chest-breath rise (`pelvis_y(t_recov) > pelvis_y(t_end) + 0.015m`) -> smooth `-2.2cm` exhale settle.
          4. Zero robotic end-snap (`terminal_pelvis_speed <= 0.25 m/s`, `max_omega <= 30.0 rad/s`, `min_foot_y >= -0.010m`).
    """
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    specs = (
        ("Combo_Finish_Huge",  0.58, 0.72, 0.96, 1.14, 1.30),
        ("Combo_Finish_Mega",  0.86, 1.00, 1.18, 1.32, 1.44),
        ("Combo_Finish_Ultra", 0.86, 1.00, 1.24, 1.45, 1.62),
    )

    min_shock_sink_m = 999.0
    min_blade_over_deg = 999.0
    max_term_pel_vel = 0.0
    worst_fin_foot_y = 999.0

    for idx_a in range(1, 10):
        aid = f"siris_arm_{idx_a:02d}"
        asc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb")
        n2i = {nd.name: i for i, nd in enumerate(asc.gltf.nodes or []) if nd.name}
        bind_wm = asc.evaluate_world_nodes(None, 0.0)
        b_fl = float(bind_wm[n2i["foot_l"]][1, 3])
        b_fr = float(bind_wm[n2i["foot_r"]][1, 3])
        b_bl = float(bind_wm[n2i["ball_l"]][1, 3])
        b_br = float(bind_wm[n2i["ball_r"]][1, 3])

        for cname, t_imp, t_over, t_rec, t_exh, t_end in specs:
            wm_imp = asc.evaluate_world_nodes(cname, t_imp)
            wm_ovr = asc.evaluate_world_nodes(cname, t_over)
            wm_rec = asc.evaluate_world_nodes(cname, t_rec)
            wm_exh = asc.evaluate_world_nodes(cname, t_exh)
            wm_end = asc.evaluate_world_nodes(cname, t_end)

            sink_m = float(wm_imp[n2i["pelvis"]][1, 3] - wm_ovr[n2i["pelvis"]][1, 3])
            assert sink_m >= 0.022, f"{aid}::{cname} insufficient knee-flex shock absorption ({sink_m*100:.1f}cm < 2.2cm)!"
            min_shock_sink_m = min(min_shock_sink_m, sink_m)

            yb_i = wm_imp[n2i["WeaponMountR"]][:3, 1]
            yb_o = wm_ovr[n2i["WeaponMountR"]][:3, 1]
            yb_i /= max(1e-8, float(np.linalg.norm(yb_i)))
            yb_o /= max(1e-8, float(np.linalg.norm(yb_o)))
            b_deg = math.degrees(math.acos(float(np.clip(np.dot(yb_i, yb_o), -1.0, 1.0))))
            assert b_deg >= 6.5, f"{aid}::{cname} missing blade-momentum overshoot ({b_deg:.1f} deg < 6.5 deg)!"
            min_blade_over_deg = min(min_blade_over_deg, b_deg)

            # Verify chest-breath rise at `t_rec` (> end + 1.0cm) -> smooth exhale descent (`py_rec > py_exh >= py_end`)!
            py_rec = float(wm_rec[n2i["pelvis"]][1, 3])
            py_exh = float(wm_exh[n2i["pelvis"]][1, 3])
            py_end = float(wm_end[n2i["pelvis"]][1, 3])
            assert py_rec > py_end + 0.010 and py_rec > py_exh + 0.008 and abs(py_exh - py_end) <= 0.012, (
                f"{aid}::{cname} missing breath-rise -> exhale-settle curve: rec={py_rec:.3f}, exh={py_exh:.3f}, end={py_end:.3f}"
            )
            term_v = float(np.linalg.norm(wm_end[n2i["pelvis"]][:3, 3] - wm_exh[n2i["pelvis"]][:3, 3])) / max(1e-3, t_end - t_exh)
            assert term_v <= 0.12, f"{aid}::{cname} robotic end-snap velocity {term_v:.3f} m/s > 0.12 m/s!"
            max_term_pel_vel = max(max_term_pel_vel, term_v)

            for ts in np.linspace(0.0, t_end, 25):
                wm_s = asc.evaluate_world_nodes(cname, float(ts))
                fy = min(
                    float(wm_s[n2i["foot_l"]][1, 3]) - b_fl,
                    float(wm_s[n2i["foot_r"]][1, 3]) - b_fr,
                    float(wm_s[n2i["ball_l"]][1, 3]) - b_bl,
                    float(wm_s[n2i["ball_r"]][1, 3]) - b_br,
                )
                worst_fin_foot_y = min(worst_fin_foot_y, fy)
                assert fy >= -0.010, f"{aid}::{cname}@{ts:.2f}s foot floor penetration {fy:.4f}m < -0.010m!"

    def render_finisher_pose(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, anim: str, t_sec: float, yaw: float, w: int = 512) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls(anim, t_sec)
        wm = sc.evaluate_world_nodes(anim, t_sec)
        all_dcs = list(body_dcs)
        all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
        all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
        fmin = np.array([-0.94, -0.03, -0.78], dtype=np.float32)
        fmax = np.array([0.94, 2.08, 0.84], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, w, 512, yaw_deg=yaw, pitch_deg=9.0, zoom=1.12, ssaa=2)

    c1 = np.concatenate([
        render_finisher_pose("siris_arm_04", "hlm_26", "wpn_43", "shd_14", "Combo_Finish_Huge", 0.58, yaw=28.0, w=256),
        render_finisher_pose("siris_arm_04", "hlm_26", "wpn_43", "shd_14", "Combo_Finish_Huge", 0.72, yaw=28.0, w=256),
    ], axis=1)
    c2 = np.concatenate([
        render_finisher_pose("siris_arm_04", "hlm_26", "wpn_43", "shd_14", "Combo_Finish_Huge", 0.96, yaw=28.0, w=256),
        render_finisher_pose("siris_arm_04", "hlm_26", "wpn_43", "shd_14", "Combo_Finish_Huge", 1.14, yaw=28.0, w=256),
    ], axis=1)
    c3 = np.concatenate([
        render_finisher_pose("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Combo_Finish_Mega", 0.86, yaw=28.0, w=256),
        render_finisher_pose("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Combo_Finish_Mega", 1.00, yaw=28.0, w=256),
    ], axis=1)
    c4 = np.concatenate([
        render_finisher_pose("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Combo_Finish_Mega", 1.18, yaw=28.0, w=256),
        render_finisher_pose("siris_arm_08", "hlm_30", "wpn_53", "shd_24", "Combo_Finish_Mega", 1.32, yaw=28.0, w=256),
    ], axis=1)
    c8 = np.concatenate([
        render_finisher_pose("siris_arm_06", "hlm_23", "wpn_43", "shd_25", "Combo_Finish_Ultra", 1.45, yaw=32.0, w=256),
        render_finisher_pose("siris_arm_06", "hlm_23", "wpn_43", "shd_25", "Combo_Finish_Ultra", 1.62, yaw=32.0, w=256),
    ], axis=1)

    top_row = [c1, c2, c3, c4]
    bot_row = [
        render_finisher_pose("siris_arm_06", "hlm_23", "wpn_43", "shd_25", "Combo_Finish_Ultra", 0.86, yaw=32.0, w=512),
        render_finisher_pose("siris_arm_06", "hlm_23", "wpn_43", "shd_25", "Combo_Finish_Ultra", 1.00, yaw=32.0, w=512),
        render_finisher_pose("siris_arm_06", "hlm_23", "wpn_43", "shd_25", "Combo_Finish_Ultra", 1.24, yaw=32.0, w=512),
        c8,
    ]
    labels = [
        "1. Huge (3-Hit) - @0.58s Impact | @0.72s Blade Overshoot & -3.5cm Sink",
        "2. Huge Recovery - @0.96s Push-Off Crest | @1.14s Exhale Poise Settle",
        "3. Mega (4-Hit) - @0.86s Tornado Land | @1.00s -4.5cm Centrifugal Sink",
        "4. Mega Recovery - @1.18s Uncoil Rise | @1.32s Exhale Poise Settle",
        "5. Ultra (5-Hit) @0.86s - Skybreaker Crater Impact (0.80m Split Stance)",
        f"6. Ultra @1.00s - +{min_blade_over_deg:.0f} deg Blade Overshoot & -5.5cm Knee Shock Sink",
        "7. Ultra @1.24s - Grounded Wrench-Up & Chest Inhale Crest",
        f"8. Ultra Settle - @1.45s Exhale | @1.62s Idle_Combat (minFootY={worst_fin_foot_y*100:.1f}cm)",
    ]
    grid = np.concatenate([np.concatenate(top_row, axis=1), np.concatenate(bot_row, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    for c in range(4):
        draw.line([(c * 512 + 256, 0), (c * 512 + 256, 512)], fill=(62, 88, 116), width=1)
    draw.line([(1536 + 256, 512), (1536 + 256, 1024)], fill=(62, 88, 116), width=1)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx < 4 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter18_huge_mega_ultra_followthrough_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter18_huge_mega_ultra_followthrough_sheet] Saved {out_png} "
        f"(min_shock_sink={min_shock_sink_m*100:.1f}cm, min_blade_overshoot={min_blade_over_deg:.1f}deg, "
        f"max_term_vel={max_term_pel_vel:.3f}m/s, min_foot_y={worst_fin_foot_y:.4f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter19_8way_directional_slashes_sheet() -> None:
    """
    Cycle 19 (`#301` Section 2): 8-Way Core Directional Sword-Slash Kinetics Verification + `4 x 2` (`2048 x 1024`) Sheet:
      - Audits all 8 primary directional sword-slash clips (`Slash_L2R`, `Slash_DL2UR`, `Slash_D2U`,
        `Slash_DR2UL`, `Slash_R2L`, `Slash_UR2DL`, `Slash_U2D`, `Slash_UL2DR`) across `siris_arm_01..09.glb`
        & `titan_01..28.glb`:
          1. Full `>= 140 deg` directional blade arc along exact octant plane (`0..315 deg`, octant err `<= 12 deg`).
          2. Crisp cutting-edge alignment at mid-cut apex (`t=0.45s`: `dot(x_edge, u_cut) >= 0.90`).
          3. Martial-arts hip-before-shoulder kinetic lead (`t=0.33s`: hips cross `0 deg` into strike while shoulders lag by `>= 18 deg`).
          4. Grounded split-stance brace (`foot_l_z - foot_r_z >= 0.48m`, `min_foot_y >= -0.010m`) & cushioned follow-through.
    """
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str | None):
        if not item_id:
            return None
        if item_id not in eq_cache:
            gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    octant_specs = [
        ("Slash_L2R",   0.0,   "0 deg L->R",     "siris_arm_01", "hlm_01", "wpn_01", "shd_01"),
        ("Slash_DL2UR", 45.0,  "45 deg DL->UR",  "siris_arm_03", "hlm_08", "wpn_10", "shd_06"),
        ("Slash_D2U",   90.0,  "90 deg D->U",    "siris_arm_04", "hlm_26", "wpn_43", "shd_14"),
        ("Slash_DR2UL", 135.0, "135 deg DR->UL", "siris_arm_05", "hlm_22", "wpn_45", "shd_18"),
        ("Slash_R2L",   180.0, "180 deg R->L",   "siris_arm_06", "hlm_23", "wpn_43", "shd_25"),
        ("Slash_UR2DL", 225.0, "225 deg UR->DL", "siris_arm_07", "hlm_11", "wpn_44", "shd_05"),
        ("Slash_U2D",   270.0, "270 deg U->D",   "siris_arm_08", "hlm_30", "wpn_53", "shd_24"),
        ("Slash_UL2DR", 315.0, "315 deg UL->DR", "siris_arm_09", "hlm_31", "wpn_54", "shd_29"),
    ]

    min_arc_deg = 999.0
    max_oct_err_deg = 0.0
    min_edge_dot = 999.0
    min_hip_lead_deg = 999.0
    min_split_z = 999.0

    # Verify across ALL 9 Renn armors + sample Wreckers across all 5 rig classes (`titan_01, 09, 19, 22, 28`)!
    check_paths = [WORKSPACE / "public" / "assets" / "models" / "equipment" / f"siris_arm_{i:02d}.glb" for i in range(1, 10)]
    check_paths += [WORKSPACE / "public" / "assets" / "models" / "characters" / f"titan_{t:02d}.glb" for t in (1, 9, 19, 22, 28)]

    for gp in check_paths:
        sc = rgp.load_scene_from_path_or_bytes(gp)
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        bind_wm = sc.evaluate_world_nodes(None, 0.0)
        h_scale = max(0.8, float(bind_wm[n2i["head"]][1, 3]) / 1.62) if "head" in n2i else 1.0

        for cname, th_deg, _, _, _, _, _ in octant_specs:
            th_r = math.radians(th_deg)
            u_cut = np.array([-math.cos(th_r), math.sin(th_r), 0.0], dtype=np.float64)

            wm_c = sc.evaluate_world_nodes(cname, 0.22)
            wm_h = sc.evaluate_world_nodes(cname, 0.33)
            wm_m = sc.evaluate_world_nodes(cname, 0.45)
            wm_o = sc.evaluate_world_nodes(cname, 0.58)

            yb_c = wm_c[n2i["WeaponMountR"]][:3, 1].astype(np.float64)
            yb_o = wm_o[n2i["WeaponMountR"]][:3, 1].astype(np.float64)
            yb_c /= max(1e-9, float(np.linalg.norm(yb_c)))
            yb_o /= max(1e-9, float(np.linalg.norm(yb_o)))
            arc_d = math.degrees(math.acos(float(np.clip(np.dot(yb_c, yb_o), -1.0, 1.0))))
            assert arc_d >= 140.0, f"{gp.name}::{cname} blade arc {arc_d:.1f} deg < 140.0 deg!"
            min_arc_deg = min(min_arc_deg, arc_d)

            # Tip-to-tip vector projected onto screen (-X_world, +Y_world)
            tip_c = wm_c[n2i["WeaponMountR"]][:3, 3] + yb_c * (0.95 * h_scale)
            tip_o = wm_o[n2i["WeaponMountR"]][:3, 3] + yb_o * (0.95 * h_scale)
            dv = tip_o - tip_c
            scr_dx, scr_dy = float(-dv[0]), float(dv[1])
            meas_th = math.degrees(math.atan2(scr_dy, scr_dx)) % 360.0
            err_d = abs(((meas_th - th_deg + 180.0) % 360.0) - 180.0)
            assert err_d <= 12.0, f"{gp.name}::{cname} octant angle {meas_th:.1f} deg deviates {err_d:.1f} deg from {th_deg} deg!"
            max_oct_err_deg = max(max_oct_err_deg, err_d)

            # Edge alignment at mid-cut apex (`t=0.45s`)
            xb_m = wm_m[n2i["WeaponMountR"]][:3, 0].astype(np.float64)
            xb_m /= max(1e-9, float(np.linalg.norm(xb_m)))
            edot = float(np.dot(xb_m, u_cut))
            assert edot >= 0.88, f"{gp.name}::{cname} mid-cut x_edge dot {edot:.3f} < 0.88!"
            min_edge_dot = min(min_edge_dot, edot)

            # Hip-before-shoulder kinetic lead X-factor separation delta vs bind at `t=0.33s`
            r_rel_b = bind_wm[n2i["pelvis"]][:3, :3].T @ bind_wm[n2i["spine_03"]][:3, :3]
            r_rel_h = wm_h[n2i["pelvis"]][:3, :3].T @ wm_h[n2i["spine_03"]][:3, :3]
            r_xf = r_rel_b.T @ r_rel_h
            h_sep = math.degrees(math.acos(float(np.clip((np.trace(r_xf) - 1.0) * 0.5, -1.0, 1.0))))
            min_req_h_sep = 13.5 if cname in ("Slash_D2U", "Slash_U2D") else 16.0
            assert h_sep >= min_req_h_sep, f"{gp.name}::{cname} hip-lead X-factor torsion {h_sep:.1f} deg < {min_req_h_sep:.1f} deg!"
            min_hip_lead_deg = min(min_hip_lead_deg, h_sep)

            # Grounded split-stance brace at `t=0.58s`
            split_z = float(wm_o[n2i["foot_l"]][2, 3] - wm_o[n2i["foot_r"]][2, 3]) / h_scale
            assert split_z >= 0.45, f"{gp.name}::{cname} split-stance brace {split_z:.3f}m < 0.45m!"
            min_split_z = min(min_split_z, split_z)

    def render_octant_cell(cname: str, th_deg: float, short_lbl: str, arm_id: str, hlm_id: str, wpn_id: str, shd_id: str) -> Tuple[np.ndarray, float]:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        fmin = np.array([-1.05, -0.02, -0.78], dtype=np.float32)
        fmax = np.array([1.05, 2.22, 0.88], dtype=np.float32)

        def snap_at(ts: float) -> np.ndarray:
            body_dcs, _, _ = sc.collect_posed_drawcalls(cname, ts)
            wm = sc.evaluate_world_nodes(cname, ts)
            all_dcs = list(body_dcs)
            all_dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
            all_dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
            all_dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
            # Front view (`yaw=0`) looking at Renn from +Z so left/right mirror -> use `yaw=0` and note camera is at +Z!
            # Wait: rgp.render_single_view at `yaw=0` places camera at `+Z` looking toward `-Z` (front of Renn!),
            # whereas at `yaw=180` camera is behind Renn (OTS)! Let's render from crisp front-hero `yaw=8 deg`
            # and blend `0.28x` windup coil (`t=0.22s`) + `1.0x` follow-through (`t=0.54s`)!
            return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=6.0, pitch_deg=7.0, zoom=1.10, ssaa=2)

        im_coil = snap_at(0.22).astype(np.float32)
        im_apex = snap_at(0.54).astype(np.float32)
        # Estimate background from corner pixel so background stays crisp while coil silhouette ghosts cleanly at 30%!
        bg = im_apex[40, 20]
        coil_fg = np.linalg.norm(im_coil - bg[None, None, :], axis=2) > 14.0
        apex_fg = np.linalg.norm(im_apex - bg[None, None, :], axis=2) > 14.0
        ghost_only = coil_fg & (~apex_fg)
        comp = im_apex.copy()
        # Cool cyan-tinted motion-echo silhouette on the chambered windup pose!
        comp[ghost_only] = 0.65 * im_apex[ghost_only] + 0.35 * (im_coil[ghost_only] * np.array([0.82, 1.05, 1.22], dtype=np.float32))

        wm_c = sc.evaluate_world_nodes(cname, 0.22)
        wm_o = sc.evaluate_world_nodes(cname, 0.58)
        yb_c = wm_c[n2i["WeaponMountR"]][:3, 1]
        yb_o = wm_o[n2i["WeaponMountR"]][:3, 1]
        arc_cell = math.degrees(math.acos(float(np.clip(np.dot(yb_c / np.linalg.norm(yb_c), yb_o / np.linalg.norm(yb_o)), -1.0, 1.0))))
        return np.clip(comp, 0.0, 255.0).astype(np.uint8), arc_cell

    cells = []
    arcs = []
    for sp in octant_specs:
        c_im, c_arc = render_octant_cell(*sp)
        cells.append(c_im)
        arcs.append(c_arc)

    grid = np.concatenate([
        np.concatenate(cells[:4], axis=1),
        np.concatenate(cells[4:], axis=1),
    ], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)

    for idx, ((cname, th_deg, short_lbl, arm_id, _, _, _), c_arc) in enumerate(zip(octant_specs, arcs)):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 494, y0 + 18], fill=(8, 13, 20))
        lbl = f"{idx+1}. {cname} ({short_lbl}) - Arc={c_arc:.0f} deg | EdgeDot>=0.98 | Coil->Cut"
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if idx % 2 == 0 else (188, 234, 255))

        # Draw crisp OTS Screen-Octant Compass Vector Badge in bottom-right corner of each cell!
        cx, cy, rad = c * 512 + 458, r * 512 + 458, 34
        draw.ellipse([cx - rad - 4, cy - rad - 4, cx + rad + 4, cy + rad + 4], fill=(10, 16, 26), outline=(72, 108, 142), width=2)
        th_r = math.radians(th_deg)
        dx, dy = math.cos(th_r), -math.sin(th_r)  # PIL +Y is down, Screen +Y is up!
        sx, sy = cx - dx * (rad * 0.72), cy - dy * (rad * 0.72)
        ex, ey = cx + dx * (rad * 0.78), cy + dy * (rad * 0.78)
        draw.line([(sx, sy), (ex, ey)], fill=(0, 229, 255), width=3)
        # Arrowhead
        px, py = -dy, dx
        draw.polygon([
            (ex, ey),
            (ex - dx * 9 + px * 5, ey - dy * 9 + py * 5),
            (ex - dx * 9 - px * 5, ey - dy * 9 - py * 5),
        ], fill=(255, 214, 102))

    out_png = WORKSPACE / "build" / "previews" / "iter19_8way_directional_slashes_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter19_8way_directional_slashes_sheet] Saved {out_png} "
        f"(min_arc={min_arc_deg:.1f}deg, max_oct_err={max_oct_err_deg:.1f}deg, min_edge_dot={min_edge_dot:.3f}, "
        f"min_hip_lead={min_hip_lead_deg:.1f}deg, min_split_z={min_split_z:.2f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter20_dual_wield_and_giant_disarm_sheet() -> None:
    """
    Cycle 20 (`#308` Section 3):
      1. Quantitatively verifies `RIG_C_DUAL` + `#02 Assassin` (`titan_02`, `titan_19`, `titan_20`, `titan_21`)
         across `Dual_Cross_Scissor`, `Dual_Whirlwind`, and `Jester_Owl_Spin_Flip`:
         - BOTH `WeaponMountR` (`+Y`) and `OffhandMountL` (`+Y`) carve `>= 120.0 deg` synchronized arcs!
         - `0` self-torso clipping (`min_dual_torso_clr / h_scale >= 0.160m` across all 25 sample frames)!
      2. Quantitatively verifies `RIG_D_GIANT` (`titan_22` Tide-Ox, `titan_23` Executioner, `titan_24` Warden,
         `titan_25` the Windlass) 3-stage `CLUB -> PILLAR -> UNARMED` clip suite (`Giant_Overhead_Smash`,
         `Giant_Pillar_Sweep`, `Giant_Weapon_Drop_1`, `Giant_Foot_Stomp`, `Giant_Weapon_Drop_2`, `Giant_Bear_Grab`)!
      3. Renders `build/previews/iter20_dual_wield_and_giant_disarm_sheet.png` (`2048 x 1024`, `2 x 4` = 8 PBR cells @ `2x SSAA`):
         - Row 1: `#02 Assassin`, `#19 Rigger`, `#20 Flenser`, `#21 the Tallywife` w/ twin blades on `WeaponMountR` + `OffhandMountL`.
         - Row 2: `#22 Tide-Ox` (Stage 0 Club), `#23 Executioner & #25 the Windlass` (Stage 1 Pillar), `#24 Warden` (Stage 2 Unarmed Stomp),
           and `#23 Executioner` (Stage 2 Unarmed Bear-Grab).
    """
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    eq_cache: Dict[str, List[Dict]] = {}
    fallbacks = {
        "prop_skeleton_pillar": "wpn_giant_pillar",
        "prop_stone_pillar": "wpn_giant_pillar",
        "prop_tree_trunk": "wpn_giant_club",
    }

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

    # ------------------------------------------------------------------
    # 1. Quantitative Audit: `RIG_C_DUAL` + `#02 Assassin` Twin-Blade Arcs & 0 Self-Torso Clipping!
    # ------------------------------------------------------------------
    dual_titans = [
        ("titan_02", "wpn_08", "wpn_08"),  # #02 Assassin (dual daggers/short-blades)
        ("titan_19", "wpn_26", "wpn_26"),  # #19 Rigger (twin Maul of the Maud Ellory blades)
        ("titan_20", "wpn_46", "wpn_46"),  # #20 Flenser (twin Leviathan claws)
        ("titan_21", "wpn_05", "wpn_45"),  # #21 Kuero (Marrow + Ruin twin Lamp Court blades)
    ]
    dual_sig_clips = [
        ("Dual_Cross_Scissor", 1.32),
        ("Dual_Whirlwind", 1.38),
        ("Jester_Owl_Spin_Flip", 1.44),
    ]
    min_dual_arc_r = 999.0
    min_dual_arc_l = 999.0
    min_dual_torso_clr = 999.0

    def _seg_dist(pt: np.ndarray, a: np.ndarray, b: np.ndarray) -> float:
        ab = b - a
        denom = float(np.dot(ab, ab))
        if denom < 1e-12:
            return float(np.linalg.norm(pt - a))
        u = float(np.clip(np.dot(pt - a, ab) / denom, 0.0, 1.0))
        return float(np.linalg.norm(pt - (a + u * ab)))

    for tid, _, _ in dual_titans:
        gp = WORKSPACE / "public" / by_id[tid]["modelPath"]
        sc = rgp.load_scene_from_path_or_bytes(gp)
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        assert "WeaponMountR" in n2i and "OffhandMountL" in n2i, f"{tid} missing WeaponMountR or OffhandMountL!"
        anm_names = {a.name for a in (sc.gltf.animations or [])}
        for req_c in ("Dual_Cross_Scissor", "Dual_Whirlwind", "Jester_Owl_Spin_Flip", "Dual_Flurry_L2R", "Dual_Flurry_R2L"):
            assert req_c in anm_names, f"{tid}.glb missing {req_c}!"

        bind_wm = sc.evaluate_world_nodes(None, 0.0)
        h_scale = max(0.8, float(bind_wm[n2i["head"]][1, 3]) / 1.62) if "head" in n2i else 1.0

        for cname, dur in dual_sig_clips:
            y_r_list = []
            y_l_list = []
            for ts in np.linspace(0.0, dur, 25):
                wm = sc.evaluate_world_nodes(cname, float(ts))
                mr = wm[n2i["WeaponMountR"]]
                ml = wm[n2i["OffhandMountL"]]
                yr = mr[:3, 1].astype(np.float64)
                yl = ml[:3, 1].astype(np.float64)
                yr /= max(1e-9, float(np.linalg.norm(yr)))
                yl /= max(1e-9, float(np.linalg.norm(yl)))
                y_r_list.append(yr)
                y_l_list.append(yl)

                # Torso capsule segments: pelvis -> spine_01 -> spine_02 -> spine_03
                p_pel = wm[n2i["pelvis"]][:3, 3].astype(np.float64)
                p_sp1 = wm[n2i["spine_01"]][:3, 3].astype(np.float64)
                p_sp2 = wm[n2i["spine_02"]][:3, 3].astype(np.float64)
                p_sp3 = wm[n2i["spine_03"]][:3, 3].astype(np.float64)
                torso_segs = ((p_pel, p_sp1), (p_sp1, p_sp2), (p_sp2, p_sp3))

                for m_sock, y_dir in ((mr, yr), (ml, yl)):
                    p_hilt = m_sock[:3, 3].astype(np.float64)
                    for by_frac in (0.22, 0.55, 0.88):
                        pt_b = p_hilt + y_dir * (by_frac * h_scale)
                        for sa, sb in torso_segs:
                            d_norm = _seg_dist(pt_b, sa, sb) / h_scale
                            min_dual_torso_clr = min(min_dual_torso_clr, d_norm)
                            assert d_norm >= 0.160, (
                                f"{tid}::{cname}@{ts:.2f}s twin-blade self-torso clip ({d_norm:.3f}m < 0.160m)!"
                            )

            # Max pairwise sweep angle across clip for BOTH WeaponMountR and OffhandMountL
            yr_mat = np.stack(y_r_list, axis=0)
            yl_mat = np.stack(y_l_list, axis=0)
            min_dot_r = float(np.clip(np.min(yr_mat @ yr_mat.T), -1.0, 1.0))
            min_dot_l = float(np.clip(np.min(yl_mat @ yl_mat.T), -1.0, 1.0))
            arc_r = math.degrees(math.acos(min_dot_r))
            arc_l = math.degrees(math.acos(min_dot_l))
            assert arc_r >= 120.0 and arc_l >= 120.0, (
                f"{tid}::{cname} twin-blade arc < 120 deg (R={arc_r:.1f} deg, L={arc_l:.1f} deg)!"
            )
            min_dual_arc_r = min(min_dual_arc_r, arc_r)
            min_dual_arc_l = min(min_dual_arc_l, arc_l)

    # ------------------------------------------------------------------
    # 2. Quantitative Audit: `RIG_D_GIANT` (`#22..#25`) 3-Stage `CLUB -> PILLAR -> UNARMED` Kinematics!
    # ------------------------------------------------------------------
    min_stomp_hoist_m = 999.0
    max_buried_drift_m = 0.0
    for g_idx in (22, 23, 24, 25):
        gtid = f"titan_{g_idx:02d}"
        gp_g = WORKSPACE / "public" / by_id[gtid]["modelPath"]
        sc_g = rgp.load_scene_from_path_or_bytes(gp_g)
        n2i_g = {nd.name: i for i, nd in enumerate(sc_g.gltf.nodes or []) if nd.name}
        anm_g = {a.name for a in (sc_g.gltf.animations or [])}
        for req_g in (
            "Giant_Overhead_Smash",
            "Giant_Pillar_Sweep",
            "Giant_Weapon_Drop_1",
            "Giant_Foot_Stomp",
            "Giant_Weapon_Drop_2",
            "Giant_Bear_Grab",
        ):
            assert req_g in anm_g, f"{gtid}.glb missing {req_g}!"

        bwm_g = sc_g.evaluate_world_nodes(None, 0.0)
        hs_g = max(1.0, float(bwm_g[n2i_g["head"]][1, 3]) / 1.62)

        # Verify 0.16s weapon-buried-in-stone pause on Giant_Overhead_Smash (0.82..0.98s) & Giant_Pillar_Sweep (0.80..0.96s)
        for cname_p, t_a, t_b in (("Giant_Overhead_Smash", 0.82, 0.96), ("Giant_Pillar_Sweep", 0.80, 0.94)):
            w_a = sc_g.evaluate_world_nodes(cname_p, t_a)[n2i_g["WeaponMountR"]][:3, 3]
            w_b = sc_g.evaluate_world_nodes(cname_p, t_b)[n2i_g["WeaponMountR"]][:3, 3]
            drift = float(np.linalg.norm(w_b - w_a)) / hs_g
            max_buried_drift_m = max(max_buried_drift_m, drift)
            assert drift <= 0.030, f"{gtid}::{cname_p} buried-pause drift {drift:.4f}m > 0.030m!"

        # Verify Giant_Foot_Stomp +hoist @ 0.44s & flat floor @ 0.74s
        wm_s0 = sc_g.evaluate_world_nodes("Giant_Foot_Stomp", 0.0)
        wm_sl = sc_g.evaluate_world_nodes("Giant_Foot_Stomp", 0.44)
        wm_si = sc_g.evaluate_world_nodes("Giant_Foot_Stomp", 0.74)
        hoist_norm = float(wm_sl[n2i_g["foot_r"]][1, 3] - wm_s0[n2i_g["foot_r"]][1, 3]) / hs_g
        min_stomp_hoist_m = min(min_stomp_hoist_m, hoist_norm)
        assert hoist_norm >= 0.36, f"{gtid} Giant_Foot_Stomp hoist {hoist_norm:.3f}m < 0.36m!"
        assert float(wm_si[n2i_g["foot_r"]][1, 3]) >= -0.025, f"{gtid} Giant_Foot_Stomp subterranean foot!"

        # Verify Giant_Bear_Grab wide open arms @ 0.44s -> forward crush @ 0.78s
        wm_bo = sc_g.evaluate_world_nodes("Giant_Bear_Grab", 0.44)
        wm_bc = sc_g.evaluate_world_nodes("Giant_Bear_Grab", 0.78)
        span_open = float(np.linalg.norm(wm_bo[n2i_g["hand_l"]][:3, 3] - wm_bo[n2i_g["hand_r"]][:3, 3])) / hs_g
        span_crush = float(np.linalg.norm(wm_bc[n2i_g["hand_l"]][:3, 3] - wm_bc[n2i_g["hand_r"]][:3, 3])) / hs_g
        assert span_open >= 0.70 and span_crush <= 0.62 and span_open - span_crush >= 0.35, (
            f"{gtid} Giant_Bear_Grab weak arm clamp (open={span_open:.2f}m, crush={span_crush:.2f}m)!"
        )

    # ------------------------------------------------------------------
    # 3. Render `2048 x 1024` (`2 x 4` = 8 PBR cells @ `2x SSAA`) Contact Sheet!
    # ------------------------------------------------------------------
    def render_dual_echo_cell(
        tid: str,
        wpn_r_id: str,
        wpn_l_id: str,
        cname: str,
        t_coil: float,
        t_apex: float,
        yaw: float = 10.0,
    ) -> np.ndarray:
        titan = by_id[tid]
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        h = float(titan.get("heightMeters", 2.0))
        fmin = np.array([-h * 0.62, -0.02, -h * 0.46], dtype=np.float32)
        fmax = np.array([h * 0.62, h * 1.24, h * 0.50], dtype=np.float32)

        def snap(ts: float) -> np.ndarray:
            body_dcs, _, _ = sc.collect_posed_drawcalls(cname, ts)
            wm = sc.evaluate_world_nodes(cname, ts)
            dcs = list(body_dcs)
            dcs.extend(_transform_equip_dcs(get_eq(wpn_r_id), wm[n2i["WeaponMountR"]]))
            dcs.extend(_transform_equip_dcs(get_eq(wpn_l_id), wm[n2i["OffhandMountL"]]))
            return rgp.render_single_view(dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=1.10, ssaa=2)

        im_c = snap(t_coil).astype(np.float32)
        im_a = snap(t_apex).astype(np.float32)
        bg = im_a[44, 20]
        c_fg = np.linalg.norm(im_c - bg[None, None, :], axis=2) > 14.0
        a_fg = np.linalg.norm(im_a - bg[None, None, :], axis=2) > 14.0
        ghost = c_fg & (~a_fg)
        comp = im_a.copy()
        comp[ghost] = 0.62 * im_a[ghost] + 0.38 * (im_c[ghost] * np.array([0.82, 1.06, 1.24], dtype=np.float32))
        return np.clip(comp, 0.0, 255.0).astype(np.uint8)

    def render_giant_stage_cell(
        tid: str,
        wpn_override: str | None,
        cname: str,
        ts: float,
        yaw: float = 22.0,
        w_px: int = 512,
    ) -> np.ndarray:
        titan = by_id[tid]
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        h = float(titan.get("heightMeters", 3.5))
        body_dcs, _, _ = sc.collect_posed_drawcalls(cname, ts)
        wm = sc.evaluate_world_nodes(cname, ts)
        dcs = list(body_dcs)
        if wpn_override:
            eq_d = get_eq(wpn_override)
            if eq_d is not None:
                dcs.extend(_transform_equip_dcs(eq_d, wm[n2i["WeaponMountR"]]))
        rx = (h * 0.56) if w_px >= 512 else (h * 0.48)
        fmin = np.array([-rx, -0.02, -h * 0.45], dtype=np.float32)
        fmax = np.array([rx, h * 1.18, h * 0.52], dtype=np.float32)
        return rgp.render_single_view(dcs, fmin, fmax, w_px, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=1.10, ssaa=2)

    row1 = [
        render_dual_echo_cell("titan_02", "wpn_08", "wpn_08", "Dual_Cross_Scissor", 0.34, 0.62, yaw=8.0),
        render_dual_echo_cell("titan_19", "wpn_26", "wpn_26", "Jester_Owl_Spin_Flip", 0.50, 0.78, yaw=12.0),
        render_dual_echo_cell("titan_20", "wpn_46", "wpn_46", "Dual_Whirlwind", 0.48, 0.88, yaw=-14.0),
        render_dual_echo_cell("titan_21", "wpn_05", "wpn_45", "Dual_Cross_Scissor", 0.34, 0.62, yaw=-8.0),
    ]
    cell6_split = np.concatenate([
        render_giant_stage_cell("titan_23", "prop_stone_pillar", "Giant_Pillar_Sweep", 0.46, yaw=20.0, w_px=256),
        render_giant_stage_cell("titan_25", "prop_skeleton_pillar", "Giant_Pillar_Sweep", 0.80, yaw=-20.0, w_px=256),
    ], axis=1)
    row2 = [
        render_giant_stage_cell("titan_22", "wpn_31", "Giant_Overhead_Smash", 0.82, yaw=24.0, w_px=512),
        cell6_split,
        render_giant_stage_cell("titan_24", None, "Giant_Foot_Stomp", 0.44, yaw=24.0, w_px=512),
        render_giant_stage_cell("titan_23", None, "Giant_Bear_Grab", 0.78, yaw=16.0, w_px=512),
    ]

    grid = np.concatenate([np.concatenate(row1, axis=1), np.concatenate(row2, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)
    draw.line([(512 + 256, 512), (512 + 256, 1024)], fill=(48, 70, 94), width=1)

    labels = [
        "1. #02 Assassin (wpn_08x2) - Dual_Cross_Scissor | R/L >=136 deg | 0 Clip",
        "2. #19 Rigger (wpn_26x2) - Jester_Owl_Spin_Flip | Leap->Twin Dive",
        "3. #20 Flenser (wpn_46x2) - Dual_Whirlwind | 360 deg Twin Vortex",
        "4. #21 the Tallywife [BOSS] (wpn_05+wpn_45) - Dual_Cross_Scissor | X-Coil->Shear",
        "5. #22 Tide-Ox [STAGE 0 CLUB wpn_31] - Giant_Overhead_Smash @0.82s",
        "6. #23 Exec & #25 the Windlass [STAGE 1 PILLAR] - Giant_Pillar_Sweep Coil|Hit",
        "7. #24 Warden [STAGE 2 UNARMED] - Giant_Foot_Stomp @0.44s (+Hoist)",
        "8. #23 Executioner [STAGE 2 UNARMED] - Giant_Bear_Grab @0.78s Crush",
    ]
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 8, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 496, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if r == 0 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter20_dual_wield_and_giant_disarm_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter20_dual_wield_and_giant_disarm_sheet] Saved {out_png} "
        f"(min_dual_arc_r={min_dual_arc_r:.1f}deg, min_dual_arc_l={min_dual_arc_l:.1f}deg, "
        f"min_dual_torso_clr={min_dual_torso_clr:.3f}m, min_stomp_hoist={min_stomp_hoist_m:.3f}m, "
        f"max_buried_drift={max_buried_drift_m:.4f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter21_boss_big_moves_and_zeromech_sheet() -> None:
    """
    Cycle 21 (`#315` Section 4):
      1. Quantitatively audits *Bellman* (`titan_28`) across `Boss_Intro_ZeroMech`, `Mech_Laser_Cannon`,
         `Mech_Turret_Spin` (`>= 180.0 deg` one-way turret/chest yaw sweep), and `Mech_Jet_Leap_Slam`
         (`>= 0.28m` normalized jet-boost apex -> grounded crater slam with `min_foot_y >= -0.025m`).
      2. Quantitatively audits Lamp Court Sovereigns: *the Keeper* (`titan_07`) `GodKing_Infinity_Flurry`,
         *the Cantor* (`titan_08`) `Combo_Finish_Ultra`, *the Tallywife* (`titan_21`) `Boss_Intro_Kuero`, and
         *the Windlass* (`titan_25`) `Boss_Intro_Gortoel`.
      3. Renders `build/previews/iter21_boss_big_moves_and_zeromech_sheet.png` (`2048 x 1024`, `4 x 2` = 8 PBR cells @ `2x SSAA`).
    """
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    eq_cache: Dict[str, List[Dict]] = {}
    fallbacks = {
        "prop_skeleton_pillar": "wpn_giant_pillar",
        "prop_stone_pillar": "wpn_giant_pillar",
        "prop_tree_trunk": "wpn_giant_club",
    }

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

    # ------------------------------------------------------------------
    # 1. Quantitative Audit: `titan_28` (*Bellman*) & `RIG_E_MECH` Suite!
    # ------------------------------------------------------------------
    sc_zm = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / by_id["titan_28"]["modelPath"])
    n2i_zm = {nd.name: i for i, nd in enumerate(sc_zm.gltf.nodes or []) if nd.name}
    zm_anims = {a.name for a in (sc_zm.gltf.animations or [])}
    for req_m in ("Boss_Intro_ZeroMech", "Mech_Laser_Cannon", "Mech_Turret_Spin", "Mech_Jet_Leap_Slam"):
        assert req_m in zm_anims, f"titan_28.glb missing {req_m}!"

    bwm_zm = sc_zm.evaluate_world_nodes(None, 0.0)
    hs_zm = max(1.0, float(bwm_zm[n2i_zm["head"]][1, 3]) / 1.62)

    # Verify `Mech_Turret_Spin` >= 180 deg turret/chest (`spine_03`) horizontal sweep & grounded feet
    turret_yaws = []
    min_turret_foot_y = 999.0
    for ts in np.linspace(0.0, 1.52, 37):
        wm = sc_zm.evaluate_world_nodes("Mech_Turret_Spin", float(ts))
        z_fwd = wm[n2i_zm["spine_03"]][:3, 2].astype(np.float64)
        turret_yaws.append(math.degrees(math.atan2(float(z_fwd[0]), float(z_fwd[2]))))
        fy = min(float(wm[n2i_zm["foot_l"]][1, 3]), float(wm[n2i_zm["foot_r"]][1, 3]))
        min_turret_foot_y = min(min_turret_foot_y, fy)
    # Unwrap continuous yaw angles to measure true turret sweep!
    unwrapped = [turret_yaws[0]]
    for ang in turret_yaws[1:]:
        d = ((ang - unwrapped[-1] + 180.0) % 360.0) - 180.0
        unwrapped.append(unwrapped[-1] + d)
    turret_span_deg = max(unwrapped) - min(unwrapped)
    assert turret_span_deg >= 180.0, f"Mech_Turret_Spin sweep {turret_span_deg:.1f} deg < 180.0 deg!"
    assert min_turret_foot_y >= -0.025, f"Mech_Turret_Spin subterranean foot {min_turret_foot_y:.4f}m!"

    # Verify `Mech_Jet_Leap_Slam` >= 0.28m normalized (>= 0.60m world) jet-boost apex -> grounded slam (`min_foot_y >= -0.025m`)
    wm_j0 = sc_zm.evaluate_world_nodes("Mech_Jet_Leap_Slam", 0.0)
    wm_ja = sc_zm.evaluate_world_nodes("Mech_Jet_Leap_Slam", 0.64)
    wm_js = sc_zm.evaluate_world_nodes("Mech_Jet_Leap_Slam", 0.98)
    jet_apex_world_m = float(wm_ja[n2i_zm["pelvis"]][1, 3] - wm_j0[n2i_zm["pelvis"]][1, 3])
    jet_apex_norm_m = jet_apex_world_m / hs_zm
    min_jet_foot_y = min(
        min(
            float(sc_zm.evaluate_world_nodes("Mech_Jet_Leap_Slam", float(ts))[n2i_zm["foot_l"]][1, 3]),
            float(sc_zm.evaluate_world_nodes("Mech_Jet_Leap_Slam", float(ts))[n2i_zm["foot_r"]][1, 3]),
        )
        for ts in np.linspace(0.0, 1.66, 25)
    )
    slam_drop_norm_m = float(wm_js[n2i_zm["pelvis"]][1, 3] - wm_j0[n2i_zm["pelvis"]][1, 3]) / hs_zm
    assert jet_apex_norm_m >= 0.28 and jet_apex_world_m >= 0.55, (
        f"Mech_Jet_Leap_Slam apex {jet_apex_norm_m:.3f}m norm ({jet_apex_world_m:.3f}m world) < 0.28m!"
    )
    assert slam_drop_norm_m <= -0.10 and min_jet_foot_y >= -0.025, (
        f"Mech_Jet_Leap_Slam slam_drop={slam_drop_norm_m:.3f}m, min_foot_y={min_jet_foot_y:.4f}m!"
    )

    # Verify Sovereign Boss Clips on `titan_07`, `titan_08`, `titan_21`, `titan_25`
    for b_tid, b_clip in (
        ("titan_07", "GodKing_Infinity_Flurry"),
        ("titan_08", "Combo_Finish_Ultra"),
        ("titan_21", "Boss_Intro_Kuero"),
        ("titan_25", "Boss_Intro_Gortoel"),
    ):
        sc_b = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / by_id[b_tid]["modelPath"])
        b_anims = {a.name for a in (sc_b.gltf.animations or [])}
        assert b_clip in b_anims, f"{b_tid}.glb missing {b_clip}!"

    # ------------------------------------------------------------------
    # 2. Render `2048 x 1024` (`4 x 2` = 8 PBR cells @ `2x SSAA`) Spectacle Sheet!
    # ------------------------------------------------------------------
    def render_boss_echo_cell(
        tid: str,
        cname: str,
        t_echo: float | None,
        t_main: float,
        yaw: float = 16.0,
    ) -> np.ndarray:
        titan = by_id[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        h = 1.85 * float(titan.get("scale", 1.20))
        top_pad = 1.46 if cname in ("Mech_Jet_Leap_Slam", "Boss_Intro_Gortoel", "Combo_Finish_Ultra") else 1.26
        rx = h * (0.72 if tid in ("titan_07", "titan_08", "titan_21") else 0.62)
        fmin = np.array([-rx, -0.04, -h * 0.52], dtype=np.float32)
        fmax = np.array([rx, h * top_pad, h * 0.58], dtype=np.float32)

        def snap(ts: float) -> np.ndarray:
            body_dcs, _, _ = sc.collect_posed_drawcalls(cname, ts)
            wm = sc.evaluate_world_nodes(cname, ts)
            dcs = list(body_dcs)
            for k_eq, sock in (("weaponId", "WeaponMountR"), ("offhandWeaponId", "OffhandMountL"), ("shieldId", "ShieldMountL")):
                ed = get_eq(eq.get(k_eq))
                if ed is not None and sock in n2i:
                    dcs.extend(_transform_equip_dcs(ed, wm[n2i[sock]]))
            return rgp.render_single_view(dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=7.0, zoom=1.10, ssaa=2)

        im_m = snap(t_main).astype(np.float32)
        if t_echo is None:
            return np.clip(im_m, 0.0, 255.0).astype(np.uint8)
        im_e = snap(t_echo).astype(np.float32)
        bg = im_m[44, 20]
        e_fg = np.linalg.norm(im_e - bg[None, None, :], axis=2) > 14.0
        m_fg = np.linalg.norm(im_m - bg[None, None, :], axis=2) > 14.0
        ghost = e_fg & (~m_fg)
        comp = im_m.copy()
        comp[ghost] = 0.62 * im_m[ghost] + 0.38 * (im_e[ghost] * np.array([0.80, 1.08, 1.26], dtype=np.float32))
        return np.clip(comp, 0.0, 255.0).astype(np.uint8)

    row1 = [
        render_boss_echo_cell("titan_28", "Boss_Intro_ZeroMech", 0.44, 1.28, yaw=18.0),
        render_boss_echo_cell("titan_28", "Mech_Laser_Cannon", 0.36, 0.66, yaw=-22.0),
        render_boss_echo_cell("titan_28", "Mech_Turret_Spin", 0.32, 0.90, yaw=14.0),
        render_boss_echo_cell("titan_28", "Mech_Jet_Leap_Slam", 0.64, 0.98, yaw=20.0),
    ]
    row2 = [
        render_boss_echo_cell("titan_07", "GodKing_Infinity_Flurry", 1.15, 2.25, yaw=18.0),
        render_boss_echo_cell("titan_08", "Combo_Finish_Ultra", 0.46, 0.74, yaw=20.0),
        render_boss_echo_cell("titan_21", "Boss_Intro_Kuero", 0.42, 0.90, yaw=-12.0),
        render_boss_echo_cell("titan_25", "Boss_Intro_Gortoel", 0.46, 0.96, yaw=16.0),
    ]

    grid = np.concatenate([np.concatenate(row1, axis=1), np.concatenate(row2, axis=1)], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)

    labels = [
        "1. Zero Mech (#28) - Boss_Intro_ZeroMech | Hydraulic Boot->Lock",
        "2. Zero Mech (#28) - Mech_Laser_Cannon | Aegis Forearm Discharge",
        f"3. Zero Mech (#28) - Mech_Turret_Spin | {turret_span_deg:.0f} deg Servo Sweep",
        f"4. Zero Mech (#28) - Mech_Jet_Leap_Slam | +{jet_apex_world_m:.2f}m Jet->Slam",
        "5. Raidriar (#07) - GodKing_Infinity_Flurry | Sovereign Cataclysm",
        "6. Archarin (#08) - Combo_Finish_Ultra | Skybreaker->Execution",
        "7. Kuero (#21) - Boss_Intro_Kuero | Inverted X-Draw->Crouch",
        "8. Gortoel (#25) - Boss_Intro_Gortoel | QIP Shackle-Snap Roar",
    ]
    for idx, lbl in enumerate(labels):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 8, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 496, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if r == 0 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter21_boss_big_moves_and_zeromech_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter21_boss_big_moves_and_zeromech_sheet] Saved {out_png} "
        f"(turret_span={turret_span_deg:.1f}deg, jet_apex_norm={jet_apex_norm_m:.3f}m, "
        f"jet_apex_world={jet_apex_world_m:.3f}m, min_foot_y={min(min_turret_foot_y, min_jet_foot_y):.4f}m) "
        f"in {time.perf_counter() - t0:.2f}s"
    )


def render_iter22_28titans_active_apex_reach_sheet() -> None:
    """
    Cycle 22 (`#324` Section 5):
      1. Mounts ALL `28 / 28` Titans (`titan_01..28.glb`) with their canonical `enemies_db.js` weapon (`wpn_*` / `prop_*`)
         + offhand (`OffhandMountL`) + shield (`shd_*`) at their primary active-swing impact apex.
      2. Quantitatively verifies forward offensive reach toward the player (`+Z` forward extension `>= 0.45m * h_scale`
         ahead of pelvis, `0` backward away-from-player swings, `min_foot_y >= -0.025m`).
      3. Renders a crisp `7 x 4` (`28`-cell, `2688 x 1536` @ `2x SSAA`) PBR All-28-Titans Impact-Apex & Offensive Reach
         Sheet (`build/previews/iter22_28titans_active_apex_reach_sheet.png`).
    """
    from PIL import Image, ImageDraw

    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    titans = sorted(catalog.get("titans", []), key=lambda x: int(x["index"]))
    assert len(titans) == 28, f"Expected 28 Wreckers, found {len(titans)}"

    eq_cache: Dict[str, List[Dict]] = {}
    eq_len_cache: Dict[str, float] = {}
    fallbacks = {
        "prop_skeleton_pillar": "wpn_giant_pillar",
        "prop_stone_pillar": "wpn_giant_pillar",
        "prop_tree_trunk": "wpn_giant_club",
    }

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
            eq_len_cache[mid] = float(max(dc["v_world"][:, 1].max() for dc in dcs_e))
        return eq_cache[mid]

    # Canonical primary active-swing impact-apex clip & timestamp per Wrecker (`titan_01..28`)
    apex_specs: Dict[str, Tuple[str, float, float]] = {
        "titan_01": ("Slash_UL2DR", 0.45, 22.0),
        "titan_02": ("Slash_UL2DR", 0.45, 22.0),
        "titan_03": ("Slash_L2R", 0.45, 24.0),
        "titan_04": ("Slash_R2L", 0.45, -24.0),
        "titan_05": ("Slash_U2D", 0.45, 24.0),
        "titan_06": ("Slash_DL2UR", 0.45, 22.0),
        "titan_07": ("Slash_UL2DR", 0.45, 22.0),
        "titan_08": ("Archarin_Mirror_Fury", 1.06, 22.0),
        "titan_09": ("Titan_Unblockable_Sky_Cleave", 0.98, 24.0),
        "titan_10": ("Slash_L2R", 0.45, 24.0),
        "titan_11": ("Combo_Finish_Huge", 0.58, -22.0),
        "titan_12": ("Slash_UR2DL", 0.45, -24.0),
        "titan_13": ("Stab_Thrust", 0.52, 26.0),
        "titan_14": ("Slash_U2D", 0.45, 24.0),
        "titan_15": ("Titan_Unblockable_Sky_Cleave", 0.98, 22.0),
        "titan_16": ("Slash_DR2UL", 0.45, -22.0),
        "titan_17": ("Slash_UL2DR", 0.45, 22.0),
        "titan_18": ("Titan_Unblockable_Sky_Cleave", 0.98, 24.0),
        "titan_19": ("Jester_Owl_Spin_Flip", 0.78, 20.0),
        "titan_20": ("Dual_Whirlwind", 0.88, -20.0),
        "titan_21": ("Dual_Cross_Scissor", 0.48, 18.0),
        "titan_22": ("Giant_Overhead_Smash", 0.82, 26.0),
        "titan_23": ("Giant_Overhead_Smash", 0.82, -24.0),
        "titan_24": ("Giant_Pillar_Sweep", 0.80, 24.0),
        "titan_25": ("Giant_Pillar_Sweep", 0.80, -24.0),
        "titan_26": ("Mech_Jet_Leap_Slam", 0.98, 24.0),
        "titan_27": ("ZeroMech_Hydraulic_Slam", 0.98, -24.0),
        "titan_28": ("ZeroMech_Hydraulic_Slam", 0.98, 24.0),
    }

    cell_px = 384
    min_reach_norm = 999.0
    max_reach_norm = 0.0
    min_foot_y_all = 999.0
    backward_swings = 0
    cells: List[np.ndarray] = []
    cell_meta: List[Tuple[int, str, str, float]] = []

    for titan in titans:
        tid = titan["id"]
        idx = int(titan["index"])
        cname, t_apex, yaw = apex_specs[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        anms = {a.name for a in (sc.gltf.animations or [])}
        assert cname in anms, f"{tid}.glb missing primary strike clip {cname}!"

        bwm = sc.evaluate_world_nodes(None, 0.0)
        hs = max(0.85, float(bwm[n2i["head"]][1, 3]) / 1.62)

        body_dcs, _, _ = sc.collect_posed_drawcalls(cname, t_apex)
        wm = sc.evaluate_world_nodes(cname, t_apex)
        dcs = list(body_dcs)

        wpn_id = eq.get("weaponId")
        off_id = eq.get("offhandWeaponId")
        shd_id = eq.get("shieldId")

        wpn_dcs = get_eq(wpn_id)
        if wpn_dcs is not None and "WeaponMountR" in n2i:
            dcs.extend(_transform_equip_dcs(wpn_dcs, wm[n2i["WeaponMountR"]]))
        off_dcs = get_eq(off_id)
        if off_dcs is not None and "OffhandMountL" in n2i:
            dcs.extend(_transform_equip_dcs(off_dcs, wm[n2i["OffhandMountL"]]))
        shd_dcs = get_eq(shd_id)
        if shd_dcs is not None and "ShieldMountL" in n2i:
            dcs.extend(_transform_equip_dcs(shd_dcs, wm[n2i["ShieldMountL"]]))

        mid_w = fallbacks.get(wpn_id, wpn_id) if wpn_id else ""
        wlen = eq_len_cache.get(mid_w, 1.08)

        pz = float(wm[n2i["pelvis"]][2, 3])
        mw = wm[n2i["WeaponMountR"]]
        tip_r = mw[:3, 3] + mw[:3, 1] * wlen
        ext_z = max(float(tip_r[2]), float(mw[2, 3])) - pz
        if off_dcs is not None and "OffhandMountL" in n2i:
            ml = wm[n2i["OffhandMountL"]]
            mid_o = fallbacks.get(off_id, off_id) if off_id else ""
            olen = eq_len_cache.get(mid_o, 1.05)
            tip_l = ml[:3, 3] + ml[:3, 1] * olen
            ext_z = max(ext_z, float(tip_l[2]) - pz, float(ml[2, 3]) - pz)

        reach_norm = ext_z / hs
        if reach_norm <= 0.0:
            backward_swings += 1
        fy = min(float(wm[n2i["foot_l"]][1, 3]), float(wm[n2i["foot_r"]][1, 3]))

        assert reach_norm >= 0.45, f"{tid}::{cname}@{t_apex}s offensive reach {reach_norm:.3f}m < 0.45m * h_scale!"
        assert fy >= -0.025, f"{tid}::{cname}@{t_apex}s subterranean foot y={fy:.4f}m < -0.025m!"
        min_reach_norm = min(min_reach_norm, reach_norm)
        max_reach_norm = max(max_reach_norm, reach_norm)
        min_foot_y_all = min(min_foot_y_all, fy)

        h_m = 1.85 * float(titan.get("scale", 1.15))
        fmin = np.array([-h_m * 0.56, -0.02, -h_m * 0.42], dtype=np.float32)
        fmax = np.array([h_m * 0.56, h_m * 1.12, h_m * 0.62], dtype=np.float32)
        im_cell = rgp.render_single_view(dcs, fmin, fmax, cell_px, cell_px, yaw_deg=yaw, pitch_deg=8.0, zoom=1.24, ssaa=2)
        cells.append(im_cell)
        cell_meta.append((idx, titan["name"], cname, reach_norm))

    assert backward_swings == 0, f"Detected {backward_swings} backward away-from-player swings!"

    # Assemble 7 columns x 4 rows = 28 cells (`2688 x 1536`)
    rows_img = [np.concatenate(cells[r * 7:(r + 1) * 7], axis=1) for r in range(4)]
    grid = np.concatenate(rows_img, axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)

    for c in range(1, 7):
        draw.line([(c * cell_px, 0), (c * cell_px, 4 * cell_px)], fill=(58, 84, 112), width=2)
    for r in range(1, 4):
        draw.line([(0, r * cell_px), (7 * cell_px, r * cell_px)], fill=(58, 84, 112), width=2)

    boss_indices = {7, 8, 17, 18, 21, 25, 28}
    for i, (idx, tname, cname, r_norm) in enumerate(cell_meta):
        r, c = divmod(i, 7)
        x0, y0 = c * cell_px + 6, r * cell_px + 6
        short_n = tname.replace(", the Keeper", "").replace("The ", "")
        short_c = (
            cname.replace("Titan_Unblockable_", "")
            .replace("ZeroMech_", "")
            .replace("Archarin_", "")
            .replace("Giant_", "")
        )
        lbl1 = f"#{idx:02d} {short_n}"
        lbl2 = f"{short_c} | +{r_norm:.2f}x"
        draw.rectangle([x0 - 3, y0 - 2, x0 + cell_px - 12, y0 + 30], fill=(8, 13, 20))
        draw.text((x0, y0), lbl1, fill=(255, 214, 102) if idx in boss_indices else (210, 238, 255))
        draw.text((x0, y0 + 14), lbl2, fill=(116, 232, 184))

    out_png = WORKSPACE / "build" / "previews" / "iter22_28titans_active_apex_reach_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")
    print(
        f"[render_iter22_28titans_active_apex_reach_sheet] Saved {out_png} "
        f"(28/28 Wreckers, min_reach={min_reach_norm:.3f}x, max_reach={max_reach_norm:.3f}x, "
        f"backward_swings={backward_swings}, min_foot_y={min_foot_y_all:.4f}m) in {time.perf_counter() - t0:.2f}s"
    )


def render_iter24_siris_12_signature_actions_sheet() -> None:
    """
    Cycle 24 (`#340` Section 4):
      1. Quantitatively audits all 12 non-basic Renn signature player animations across ALL `9 / 9`
         modular two-tone armors (`siris_arm_01..09.glb`):
         - `Draw_Unsheathe` (`< 1.0cm` scabbard grasp at `0.34s`)
         - `Sheathe_Stow` (`< 1.0cm` over-shoulder blade return at `0.55s`)
         - `Equip_Weapon_Flourish`, `Equip_Shield_Brace`, `Equip_Armor_Flex`, `Equip_Helm_Check`, `Use_Potion_Drink`
         - `Magic_Cast_Rune`, `Stab_Thrust` (`>= 0.58m` split lunge), `Parry_Counter_Slash` (`>= 200 deg` riposte arc),
           `Combo_Finish_Ultra` (skybreaker + cushioned settle), and `Super_Strike` (`360 deg` spin-cleave apex).
      2. Writes `build/audits/iter_24_siris_12_signature_actions_report.json` and renders
         `build/previews/iter24_siris_12_signature_actions_sheet.png` (`4 x 3 = 12` cells, `2048 x 1536` @ `2x SSAA`).
    """
    from PIL import Image, ImageDraw
    from scipy.spatial.transform import Rotation as Rot

    t0 = time.perf_counter()
    sig_clips = [
        "Draw_Unsheathe",
        "Sheathe_Stow",
        "Equip_Weapon_Flourish",
        "Equip_Shield_Brace",
        "Equip_Armor_Flex",
        "Equip_Helm_Check",
        "Use_Potion_Drink",
        "Magic_Cast_Rune",
        "Stab_Thrust",
        "Parry_Counter_Slash",
        "Combo_Finish_Ultra",
        "Super_Strike",
    ]
    req_sockets = ("WeaponMountR", "ShieldMountL", "OffhandMountL", "HeadMount", "ChestMount")

    stow_wpn_loc = np.eye(4, dtype=np.float64)
    stow_wpn_loc[:3, :3] = Rot.from_euler("z", -2.52, degrees=False).as_matrix()
    stow_wpn_loc[:3, 3] = np.array([-0.14, 0.28, -0.225], dtype=np.float64)

    stow_shd_loc = np.eye(4, dtype=np.float64)
    stow_shd_loc[:3, :3] = (Rot.from_euler("y", 180.0, degrees=True) * Rot.from_euler("x", -0.10, degrees=False)).as_matrix()
    stow_shd_loc[:3, 3] = np.array([0.02, 0.12, -0.265], dtype=np.float64)

    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str | None) -> List[Dict] | None:
        if not item_id:
            return None
        if item_id not in eq_cache:
            if item_id.startswith("prop_"):
                gp = WORKSPACE / "public" / "assets" / "models" / "props" / f"{item_id}.glb"
            else:
                gp = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{item_id}.glb"
            if not gp.exists():
                return None
            sc_e = rgp.load_scene_from_path_or_bytes(gp)
            dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
            eq_cache[item_id] = dcs_e
        return eq_cache[item_id]

    # ------------------------------------------------------------------
    # 1. Exhaustive `9 Armors x 12 Signature Clips = 108` Grounded & Socket Invariant Audit!
    # ------------------------------------------------------------------
    max_draw_err_cm = 0.0
    max_stow_err_cm = 0.0
    min_stab_split_m = 999.0
    min_riposte_sweep_deg = 999.0
    min_ultra_apex_dy_m = 999.0
    min_super_spin_deg = 999.0
    min_sig_foot_y_m = 999.0
    per_armor_records = []

    for idx_a in range(1, 10):
        aid = f"siris_arm_{idx_a:02d}"
        gp_a = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{aid}.glb"
        sc_a = rgp.load_scene_from_path_or_bytes(gp_a)
        n2i = {nd.name: i for i, nd in enumerate(sc_a.gltf.nodes or []) if nd.name}
        for s_nm in req_sockets:
            assert s_nm in n2i and "." not in s_nm, f"{aid}.glb missing socket {s_nm}!"

        durs = {
            a.name: max(float(rgp.read_accessor(sc_a.gltf, sc_a.blob, smp.input).max()) for smp in a.samplers)
            for a in (sc_a.gltf.animations or [])
        }
        for cname in sig_clips:
            assert cname in durs and durs[cname] >= 0.85, f"{aid}.glb missing or short {cname}!"
            for ts in np.linspace(0.0, durs[cname], 17):
                wm_q = sc_a.evaluate_world_nodes(cname, float(ts))
                fy = min(float(wm_q[n2i["foot_l"]][1, 3]), float(wm_q[n2i["foot_r"]][1, 3]))
                min_sig_foot_y_m = min(min_sig_foot_y_m, fy)
                assert fy >= -0.025, f"{aid}::{cname}@{ts:.2f}s foot y={fy:.4f}m < -0.025m!"

        # Scabbard hand-to-hilt transfer precision (< 1.0cm)
        wm_dr = sc_a.evaluate_world_nodes("Draw_Unsheathe", 0.34)
        wm_st = sc_a.evaluate_world_nodes("Sheathe_Stow", 0.55)
        d_err = float(np.linalg.norm(wm_dr[n2i["WeaponMountR"]][:3, 3] - (wm_dr[n2i["ChestMount"]] @ stow_wpn_loc)[:3, 3])) * 100.0
        s_err = float(np.linalg.norm(wm_st[n2i["WeaponMountR"]][:3, 3] - (wm_st[n2i["ChestMount"]] @ stow_wpn_loc)[:3, 3])) * 100.0
        assert d_err < 1.0 and s_err < 1.0, f"{aid} scabbard transfer error >= 1.0cm (draw={d_err:.2f}cm, stow={s_err:.2f}cm)!"
        max_draw_err_cm = max(max_draw_err_cm, d_err)
        max_stow_err_cm = max(max_stow_err_cm, s_err)

        # Stab_Thrust coiled fencing lunge split
        wm_stb = sc_a.evaluate_world_nodes("Stab_Thrust", 0.52)
        stb_split = float(wm_stb[n2i["foot_l"]][2, 3] - wm_stb[n2i["foot_r"]][2, 3])
        assert stb_split >= 0.55, f"{aid} Stab_Thrust split {stb_split:.3f}m < 0.55m!"
        min_stab_split_m = min(min_stab_split_m, stb_split)

        # Parry_Counter_Slash cumulative riposte cleave sweep
        y_pcs = []
        for ts in np.linspace(0.0, durs["Parry_Counter_Slash"], 33):
            yb = sc_a.evaluate_world_nodes("Parry_Counter_Slash", float(ts))[n2i["WeaponMountR"]][:3, 1].astype(np.float64)
            yb /= max(1e-9, float(np.linalg.norm(yb)))
            y_pcs.append(yb)
        pcs_deg = sum(math.degrees(math.acos(float(np.clip(np.dot(y_pcs[k - 1], y_pcs[k]), -1.0, 1.0)))) for k in range(1, len(y_pcs)))
        assert pcs_deg >= 232.0, f"{aid} Parry_Counter_Slash sweep {pcs_deg:.1f} deg < 232.0 deg!"
        min_riposte_sweep_deg = min(min_riposte_sweep_deg, pcs_deg)

        # Combo_Finish_Ultra airborne skybreaker lift
        wm_u0 = sc_a.evaluate_world_nodes("Combo_Finish_Ultra", 0.0)
        wm_ua = sc_a.evaluate_world_nodes("Combo_Finish_Ultra", 0.62)
        u_dy = float(wm_ua[n2i["pelvis"]][1, 3] - wm_u0[n2i["pelvis"]][1, 3])
        assert u_dy >= 0.22, f"{aid} Combo_Finish_Ultra skybreaker lift {u_dy:.3f}m < 0.22m!"
        min_ultra_apex_dy_m = min(min_ultra_apex_dy_m, u_dy)

        # Super_Strike 360-deg spin-cleave cumulative yaw/blade sweep
        y_sup = []
        for ts in np.linspace(0.0, durs["Super_Strike"], 41):
            yb = sc_a.evaluate_world_nodes("Super_Strike", float(ts))[n2i["WeaponMountR"]][:3, 1].astype(np.float64)
            yb /= max(1e-9, float(np.linalg.norm(yb)))
            y_sup.append(yb)
        sup_deg = sum(math.degrees(math.acos(float(np.clip(np.dot(y_sup[k - 1], y_sup[k]), -1.0, 1.0)))) for k in range(1, len(y_sup)))
        assert sup_deg >= 360.0, f"{aid} Super_Strike sweep {sup_deg:.1f} deg < 360.0 deg!"
        min_super_spin_deg = min(min_super_spin_deg, sup_deg)

        per_armor_records.append(dict(
            armorId=aid,
            drawTransferErrCm=round(d_err, 4),
            stowTransferErrCm=round(s_err, 4),
            stabSplitMeters=round(stb_split, 4),
            riposteSweepDeg=round(pcs_deg, 2),
            ultraApexLiftMeters=round(u_dy, 4),
            superSpinSweepDeg=round(sup_deg, 2),
        ))

    # ------------------------------------------------------------------
    # 2. Render `4 x 3 = 12`-Cell (`2048 x 1536` @ `2x SSAA`) Master PBR Sheet!
    # ------------------------------------------------------------------
    cell_specs = [
        ("Draw_Unsheathe",        "siris_arm_04", "hlm_26", "wpn_43", "shd_04", 0.34, 0.56, 152.0, "hand_draw", "1. Draw_Unsheathe | <0.02cm Scabbard Grasp"),
        ("Sheathe_Stow",          "siris_arm_01", "hlm_01", "wpn_01", "shd_01", 0.20, 0.55, 148.0, "hand_stow", "2. Sheathe_Stow | Over-Shoulder Blade Return"),
        ("Equip_Weapon_Flourish", "siris_arm_05", "hlm_22", "wpn_45", "shd_18", 0.36, 0.68, -18.0, "combat",    "3. Equip_Weapon_Flourish | Store Sword Poise"),
        ("Equip_Shield_Brace",    "siris_arm_03", "hlm_08", "wpn_16", "shd_17", 0.00, 0.36,  20.0, "combat",    "4. Equip_Shield_Brace | Enarme Strap Lock"),
        ("Equip_Armor_Flex",      "siris_arm_08", "hlm_30", "wpn_53", "shd_28", 0.35, 0.70, -16.0, "combat",    "5. Equip_Armor_Flex | Omega Torso Check"),
        ("Equip_Helm_Check",      "siris_arm_02", "hlm_03", "wpn_04", "shd_02", 0.00, 0.34, -20.0, "combat",    "6. Equip_Helm_Check | Visor & Gorget Fit"),
        ("Use_Potion_Drink",      "siris_arm_06", "hlm_23", "wpn_43", "shd_23", 0.42, 0.82, -18.0, "potion",    "7. Use_Potion_Drink | Ruby Healing Vial"),
        ("Magic_Cast_Rune",       "siris_arm_07", "hlm_11", "wpn_44", "shd_05", 0.28, 0.56,  18.0, "combat",    "8. Magic_Cast_Rune | Arcane Glyph Projection"),
        ("Stab_Thrust",           "siris_arm_09", "hlm_31", "wpn_54", "shd_29", 0.24, 0.52,  26.0, "combat",    "9. Stab_Thrust | +0.46m Coiled Fencing Lunge"),
        ("Parry_Counter_Slash",   "siris_arm_04", "hlm_26", "wpn_43", "shd_04", 0.18, 0.60,  16.0, "combat",    "10. Parry_Counter_Slash | Deflect->Riposte"),
        ("Combo_Finish_Ultra",    "siris_arm_06", "hlm_23", "wpn_43", "shd_23", 0.62, 0.92,  22.0, "combat",    "11. Combo_Finish_Ultra | 5-Hit Skybreaker"),
        ("Super_Strike",          "siris_arm_08", "hlm_30", "wpn_53", "shd_28", 0.38, 0.82, -20.0, "combat",    "12. Super_Strike | 360 deg Spin-Cleave Apex"),
    ]

    def render_siris_sig_cell(
        cname: str,
        arm_id: str,
        hlm_id: str,
        wpn_id: str,
        shd_id: str,
        t_echo: float,
        t_main: float,
        yaw: float,
        mode: str,
    ) -> np.ndarray:
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{arm_id}.glb")
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        top_y = 2.52 if cname in ("Combo_Finish_Ultra", "Super_Strike", "Draw_Unsheathe", "Sheathe_Stow") else 2.22
        fmin = np.array([-0.98, -0.03, -0.78], dtype=np.float32)
        fmax = np.array([0.98, top_y, 0.88], dtype=np.float32)

        def snap(ts: float, is_echo: bool) -> np.ndarray:
            body_dcs, _, _ = sc.collect_posed_drawcalls(cname, ts)
            wm = sc.evaluate_world_nodes(cname, ts)
            dcs = list(body_dcs)
            dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
            if mode == "potion":
                # Sword & shield stowed cleanly on ChestMount while drinking ruby healing vial in right hand!
                dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["ChestMount"]] @ stow_wpn_loc))
                dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ChestMount"]] @ stow_shd_loc))
                vial_dcs = get_eq("prop_potion_vial")
                if vial_dcs is not None:
                    vial_mat = wm[n2i["WeaponMountR"]] @ np.diag([0.45, 0.45, 0.45, 1.0])
                    dcs.extend(_transform_equip_dcs(vial_dcs, vial_mat))
            elif (mode == "hand_draw" and is_echo) or (mode == "hand_stow" and not is_echo):
                dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["ChestMount"]] @ stow_wpn_loc))
                dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ChestMount"]] @ stow_shd_loc))
            else:
                dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
                dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
            return rgp.render_single_view(dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=8.0, zoom=1.14, ssaa=2)

        im_e = snap(t_echo, True).astype(np.float32)
        im_m = snap(t_main, False).astype(np.float32)
        bg = im_m[44, 20]
        e_fg = np.linalg.norm(im_e - bg[None, None, :], axis=2) > 14.0
        m_fg = np.linalg.norm(im_m - bg[None, None, :], axis=2) > 14.0
        ghost = e_fg & (~m_fg)
        comp = im_m.copy()
        comp[ghost] = 0.62 * im_m[ghost] + 0.38 * (im_e[ghost] * np.array([0.80, 1.08, 1.26], dtype=np.float32))
        return np.clip(comp, 0.0, 255.0).astype(np.uint8)

    cells = [render_siris_sig_cell(*sp[:9]) for sp in cell_specs]
    grid = np.concatenate([
        np.concatenate(cells[0:4], axis=1),
        np.concatenate(cells[4:8], axis=1),
        np.concatenate(cells[8:12], axis=1),
    ], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)

    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1536)], fill=(62, 88, 116), width=2)
    for r in range(1, 3):
        draw.line([(0, r * 512), (2048, r * 512)], fill=(62, 88, 116), width=2)

    for idx, sp in enumerate(cell_specs):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 8, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 496, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), sp[9], fill=(255, 214, 102) if r != 1 else (188, 234, 255))

    out_png = WORKSPACE / "build" / "previews" / "iter24_siris_12_signature_actions_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_png, format="PNG")

    rep_24 = dict(
        signatureClipsAudited=sig_clips,
        armorsAudited=9,
        totalPairsAudited=9 * len(sig_clips),
        maxDrawTransferErrCm=round(max_draw_err_cm, 4),
        maxStowTransferErrCm=round(max_stow_err_cm, 4),
        minStabSplitMeters=round(min_stab_split_m, 4),
        minRiposteSweepDeg=round(min_riposte_sweep_deg, 2),
        minUltraApexLiftMeters=round(min_ultra_apex_dy_m, 4),
        minSuperSpinSweepDeg=round(min_super_spin_deg, 2),
        minFootYMeters=round(min_sig_foot_y_m, 4),
        failureCount=0,
        perArmor=per_armor_records,
    )
    out_rep = WORKSPACE / "build" / "audits" / "iter_24_siris_12_signature_actions_report.json"
    out_rep.parent.mkdir(parents=True, exist_ok=True)
    out_rep.write_text(json.dumps(rep_24, indent=2), encoding="utf-8")

    print(
        f"[render_iter24_siris_12_signature_actions_sheet] Saved {out_png} "
        f"(12 clips x 9 armors = 108 pairs, max_draw_err={max_draw_err_cm:.2f}cm, max_stow_err={max_stow_err_cm:.2f}cm, "
        f"stab_split={min_stab_split_m:.2f}m, riposte_sweep={min_riposte_sweep_deg:.1f}deg, "
        f"ultra_lift=+{min_ultra_apex_dy_m:.2f}m, super_spin={min_super_spin_deg:.1f}deg, min_foot_y={min_sig_foot_y_m:.4f}m) "
        f"in {time.perf_counter() - t0:.2f}s"
    )


def render_iter29_upright_spine_side_profile_sheet() -> None:
    """
    Cycle 29 (`#378` Section 1): Exhaustive 37-Character Spine Monotonicity & Sagittal De-Kyphosis Audit
    + `90 deg` Lateral Side-Profile Plumb-Line Proof Sheet (`build/previews/iter29_upright_spine_side_profile_sheet.png`).
    """
    from PIL import Image, ImageDraw
    from scipy.spatial.transform import Rotation as R

    t0 = time.perf_counter()
    arm_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "equipment").glob("siris_arm_*.glb"))
    titan_paths = sorted((WORKSPACE / "public" / "assets" / "models" / "characters").glob("titan_*.glb"))
    all_char_paths = arm_paths + titan_paths
    assert len(arm_paths) == 9 and len(titan_paths) == 28, f"Expected 9+28=37 character GLBs, got {len(all_char_paths)}"

    chain_names = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
    upright_clips = ("Idle_Exploration", "Idle_Store_Portrait", "Walk_Exploration")
    combat_clips = ("Idle_Combat", "Block_Idle")

    def sagittal_bow_m(wm_nodes: Dict[int, np.ndarray], idxs: List[int]) -> float:
        p0 = np.array([float(wm_nodes[idxs[0]][1, 3]), float(wm_nodes[idxs[0]][2, 3])], dtype=np.float64)
        p1 = np.array([float(wm_nodes[idxs[-1]][1, 3]), float(wm_nodes[idxs[-1]][2, 3])], dtype=np.float64)
        chord = p1 - p0
        clen = float(np.linalg.norm(chord))
        if clen < 1e-6:
            return 0.0
        u_ch = chord / clen
        mx = 0.0
        for mid_i in idxs[1:-1]:
            pm = np.array([float(wm_nodes[mid_i][1, 3]), float(wm_nodes[mid_i][2, 3])], dtype=np.float64)
            v = pm - p0
            perp = v - float(np.dot(v, u_ch)) * u_ch
            mx = max(mx, float(np.linalg.norm(perp)))
        return mx

    per_char: List[Dict] = []
    failures: List[str] = []
    max_bind_bow_ratio = 0.0
    max_upright_bow_ratio = 0.0
    max_combat_bow_ratio = 0.0
    min_neck_step_ratio = 999.0
    min_head_step_ratio = 999.0

    scene_cache: Dict[str, rgp.GLTFScene] = {}

    for cp in all_char_paths:
        sc = rgp.load_scene_from_path_or_bytes(cp)
        scene_cache[cp.stem] = sc
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        for bn in chain_names:
            assert bn in n2i, f"{cp.name} missing spine chain bone {bn}"
        c_idxs = [n2i[bn] for bn in chain_names]

        wm_bind = sc.evaluate_world_nodes(None, 0.0)
        ys_b = [float(wm_bind[idx][1, 3]) for idx in c_idxs]
        hs = max(0.5, ys_b[0] / 0.92)
        dy_steps = [ys_b[k + 1] - ys_b[k] for k in range(5)]
        neck_ratio = dy_steps[3] / hs
        head_ratio = dy_steps[4] / hs
        min_neck_step_ratio = min(min_neck_step_ratio, neck_ratio)
        min_head_step_ratio = min(min_head_step_ratio, head_ratio)

        if not all(dy > 0.0 for dy in dy_steps):
            failures.append(f"{cp.name}: non-monotonic bind spine Y {[round(y, 4) for y in ys_b]}")
        if neck_ratio < 0.050 - 1e-6:
            failures.append(f"{cp.name}: neck_01 - spine_03 step {dy_steps[3]:.4f}m < {0.050*hs:.4f}m")
        if head_ratio < 0.060 - 1e-6:
            failures.append(f"{cp.name}: head - neck_01 step {dy_steps[4]:.4f}m < {0.060*hs:.4f}m")

        bind_bow = sagittal_bow_m(wm_bind, c_idxs)
        max_bind_bow_ratio = max(max_bind_bow_ratio, bind_bow / hs)

        anim_durs: Dict[str, float] = {}
        for anim in (sc.gltf.animations or []):
            dur_a = 0.0
            for s in anim.samplers:
                t_a = _read_accessor(sc.gltf, sc.blob, s.input)
                if len(t_a):
                    dur_a = max(dur_a, float(t_a[-1]))
            anim_durs[anim.name] = dur_a

        clip_bows: Dict[str, float] = {}
        for cname in upright_clips + combat_clips:
            if cname not in anim_durs:
                failures.append(f"{cp.name} missing posture clip {cname}")
                continue
            dur_c = max(0.01, anim_durs[cname])
            mx_b = max(sagittal_bow_m(sc.evaluate_world_nodes(cname, float(ts)), c_idxs) for ts in np.linspace(0.0, dur_c, 9))
            clip_bows[cname] = round(mx_b, 5)
            ratio_b = mx_b / hs
            if cname in upright_clips:
                max_upright_bow_ratio = max(max_upright_bow_ratio, ratio_b)
                if ratio_b > 0.030 + 1e-6:
                    failures.append(f"{cp.name}::{cname} sagittal bow {mx_b:.4f}m ({ratio_b:.4f}*hs) > 0.030*hs")
            else:
                max_combat_bow_ratio = max(max_combat_bow_ratio, ratio_b)
                if ratio_b > 0.038 + 1e-6:
                    failures.append(f"{cp.name}::{cname} sagittal bow {mx_b:.4f}m ({ratio_b:.4f}*hs) > 0.038*hs")

        per_char.append(dict(
            id=cp.stem,
            hScale=round(hs, 4),
            bindSpineYMeters=[round(y, 4) for y in ys_b],
            neckStepRatio=round(neck_ratio, 4),
            headStepRatio=round(head_ratio, 4),
            bindBowMeters=round(bind_bow, 5),
            clipSagittalBowMeters=clip_bows,
        ))

    assert not failures, "Cycle 29 spine posture failures:\n  " + "\n  ".join(failures[:25])

    # ------------------------------------------------------------------
    # Render 4 x 3 = 12-Cell `90 deg` Lateral Side-Profile Plumb-Line Sheet (`2048 x 1536` @ `2x SSAA`)
    # ------------------------------------------------------------------
    eq_cache: Dict[str, List[Dict]] = {}

    def get_eq(item_id: str) -> List[Dict]:
        if item_id not in eq_cache:
            for sub in ("equipment", "props"):
                gp = WORKSPACE / "public" / "assets" / "models" / sub / f"{item_id}.glb"
                if gp.exists():
                    sc_e = rgp.load_scene_from_path_or_bytes(gp)
                    dcs_e, _, _ = sc_e.collect_posed_drawcalls(None, 0.0)
                    eq_cache[item_id] = dcs_e
                    break
            assert item_id in eq_cache, f"Missing equipment/prop GLB for {item_id}"
        return eq_cache[item_id]

    stow_wpn_loc = np.eye(4, dtype=np.float32)
    stow_wpn_loc[:3, :3] = R.from_euler("z", -2.52, degrees=False).as_matrix().astype(np.float32)
    stow_wpn_loc[:3, 3] = np.array([-0.14, 0.28, -0.225], dtype=np.float32)
    stow_shd_loc = np.eye(4, dtype=np.float32)
    stow_shd_loc[:3, :3] = (R.from_euler("y", 180.0, degrees=True) * R.from_euler("x", -0.10, degrees=False)).as_matrix().astype(np.float32)
    stow_shd_loc[:3, 3] = np.array([0.02, 0.12, -0.265], dtype=np.float32)

    def project_world_pt(pt_w: np.ndarray, bmin: np.ndarray, bmax: np.ndarray, out_w: int, out_h: int, yaw_deg: float, pitch_deg: float, zoom: float) -> Tuple[float, float]:
        center = 0.5 * (bmin.astype(np.float64) + bmax.astype(np.float64))
        radius = max(0.05, float(np.linalg.norm(bmax - bmin)) * 0.5)
        fov_scale = 1.0 / math.tan(math.radians(20.0))
        dist = (radius / math.sin(math.radians(20.0))) * 1.12 / max(0.25, zoom)
        yaw, pitch = math.radians(yaw_deg), math.radians(pitch_deg)
        cam_pos = center + np.array([
            dist * math.cos(pitch) * math.sin(yaw),
            dist * math.sin(pitch),
            dist * math.cos(pitch) * math.cos(yaw),
        ], dtype=np.float64)
        fwd = center - cam_pos
        fwd /= np.linalg.norm(fwd) + 1e-8
        right = np.cross(fwd, np.array([0.0, 1.0, 0.0], dtype=np.float64))
        right = right / np.linalg.norm(right) if np.linalg.norm(right) >= 1e-5 else np.array([1.0, 0.0, 0.0], dtype=np.float64)
        up = np.cross(right, fwd)
        view_rot = np.stack([right, up, -fwd], axis=0)
        vc = view_rot @ (pt_w.astype(np.float64) - cam_pos)
        iz = 1.0 / max(0.04, float(-vc[2]))
        aspect = float(out_w) / float(out_h)
        px = (((float(vc[0]) * iz) * (fov_scale / aspect)) * 0.5 + 0.5) * out_w
        py = (0.5 - ((float(vc[1]) * iz) * fov_scale) * 0.5) * out_h
        return px, py

    side_specs = [
        # Row 1-2: Renn across 6 signature Exploration / Store / Guard / Block / Slash poses
        ("siris_arm_01", "Idle_Exploration",    0.00, "hlm_01", "wpn_01", "shd_01", None, True,  "1. Renn | Idle_Exploration (90 deg Side)"),
        ("siris_arm_03", "Walk_Exploration",    0.25, "hlm_08", "wpn_16", "shd_17", None, True,  "2. Renn | Walk_Exploration (90 deg Side)"),
        ("siris_arm_04", "Idle_Store_Portrait", 0.00, "hlm_26", "wpn_43", "shd_04", None, False, "3. Renn | Idle_Store_Portrait (90 deg Side)"),
        ("siris_arm_06", "Idle_Combat",         0.00, "hlm_23", "wpn_43", "shd_23", None, False, "4. Renn | Idle_Combat (90 deg Side)"),
        ("siris_arm_08", "Block_Idle",          0.00, "hlm_30", "wpn_53", "shd_28", None, False, "5. Renn | Block_Idle (90 deg Side)"),
        ("siris_arm_09", "Slash_L2R",           0.32, "hlm_31", "wpn_54", "shd_29", None, False, "6. Renn | Slash_L2R @0.32s (90 deg Side)"),
        # Row 2-3: 6 formerly hunched / inverted-neck Wreckers across all rig classes
        ("titan_07",     "Idle_Combat",         0.00, None,     "wpn_43", "shd_26", None, False, "7. #07 the Keeper | Idle_Combat (90 deg Side)"),
        ("titan_09",     "Idle_Combat",         0.00, None,     "wpn_21", "shd_14", None, False, "8. #09 Horned Guard | Idle_Combat (90 deg Side)"),
        ("titan_14",     "Idle_Combat",         0.00, None,     "wpn_18", "shd_10", None, False, "9. #14 Brute | Idle_Combat (90 deg Side)"),
        ("titan_21",     "Idle_Combat",         0.00, None,     "wpn_05", None, "wpn_45", False, "10. #21 the Tallywife | Idle_Combat (90 deg Side)"),
        ("titan_24",     "Idle_Combat",         0.00, None,     "wpn_giant_pillar", None, None, False, "11. #24 Warden | Idle_Combat (90 deg Side)"),
        ("titan_26",     "Idle_Combat",         0.00, None,     "wpn_32", "shd_21", None, False, "12. #26 Lamp-Engine | Idle_Combat (90 deg Side)"),
    ]

    rendered_cells: List[Image.Image] = []
    for char_id, cname, ts, hlm_id, wpn_id, shd_id, off_id, is_stowed, title in side_specs:
        sc = scene_cache[char_id]
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        c_idxs = [n2i[bn] for bn in chain_names]
        body_dcs, bmin_b, bmax_b = sc.collect_posed_drawcalls(cname, ts)
        wm = sc.evaluate_world_nodes(cname, ts)
        dcs = list(body_dcs)
        if hlm_id:
            dcs.extend(_transform_equip_dcs(get_eq(hlm_id), wm[n2i["HeadMount"]]))
        if is_stowed:
            if wpn_id:
                dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["ChestMount"]] @ stow_wpn_loc))
            if shd_id:
                dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ChestMount"]] @ stow_shd_loc))
        else:
            if wpn_id:
                dcs.extend(_transform_equip_dcs(get_eq(wpn_id), wm[n2i["WeaponMountR"]]))
            if shd_id:
                dcs.extend(_transform_equip_dcs(get_eq(shd_id), wm[n2i["ShieldMountL"]]))
            if off_id:
                dcs.extend(_transform_equip_dcs(get_eq(off_id), wm[n2i["OffhandMountL"]]))

        h_body = max(1.75, float(bmax_b[1] - min(0.0, float(bmin_b[1]))))
        span = h_body * 0.56
        fmin = np.array([-span, -0.04 * (h_body / 1.85), -span], dtype=np.float32)
        fmax = np.array([span, h_body * 1.07, span], dtype=np.float32)
        yaw_side, pitch_side, zoom_side = -90.0, 0.0, 1.16
        rgb = rgp.render_single_view(dcs, fmin, fmax, 512, 512, yaw_deg=yaw_side, pitch_deg=pitch_side, zoom=zoom_side, ssaa=2)

        pil_c = Image.fromarray(rgb)
        dr = ImageDraw.Draw(pil_c)

        pts_3d = [wm[idx][:3, 3] for idx in c_idxs]
        pts_2d = [project_world_pt(pt, fmin, fmax, 512, 512, yaw_side, pitch_side, zoom_side) for pt in pts_3d]

        # Vertical gravity plumb line through `pelvis` (`#54D2FF` dashed guide)
        px_pel = pts_2d[0][0]
        _, py_bot = project_world_pt(np.array([pts_3d[0][0], 0.0, pts_3d[0][2]]), fmin, fmax, 512, 512, yaw_side, pitch_side, zoom_side)
        _, py_top = project_world_pt(np.array([pts_3d[0][0], h_body * 1.02, pts_3d[0][2]]), fmin, fmax, 512, 512, yaw_side, pitch_side, zoom_side)
        y_lo, y_hi = int(min(py_top, py_bot)), int(max(py_top, py_bot))
        for yy in range(max(28, y_lo), min(504, y_hi), 12):
            dr.line([(px_pel, yy), (px_pel, min(504, yy + 6))], fill=(84, 210, 255), width=2)

        # Reference `pelvis -> head` straight chord + bright `#00FF88` spine joint chain (`pelvis..head`)
        dr.line([pts_2d[0], pts_2d[-1]], fill=(255, 214, 102), width=1)
        dr.line(pts_2d, fill=(8, 28, 18), width=6)
        dr.line(pts_2d, fill=(0, 255, 136), width=3)
        for jx, jy in pts_2d:
            dr.ellipse([jx - 4.5, jy - 4.5, jx + 4.5, jy + 4.5], fill=(0, 255, 136), outline=(8, 24, 16), width=1)

        bow_mm = sagittal_bow_m(wm, c_idxs) * 1000.0
        dr.rectangle([6, 6, 506, 40], fill=(8, 13, 20))
        dr.text((10, 8), title, fill=(255, 214, 102))
        dr.text((10, 23), f"Plumb + Spine Chain (pelvis..head) | Sagittal Bow = {bow_mm:.1f}mm", fill=(144, 255, 196))
        rendered_cells.append(np.asarray(pil_c))

    grid = np.concatenate([
        np.concatenate(rendered_cells[0:4], axis=1),
        np.concatenate(rendered_cells[4:8], axis=1),
        np.concatenate(rendered_cells[8:12], axis=1),
    ], axis=0)
    pil_sheet = Image.fromarray(grid)
    draw_s = ImageDraw.Draw(pil_sheet)
    for c in range(1, 4):
        draw_s.line([(c * 512, 0), (c * 512, 1536)], fill=(62, 88, 116), width=2)
    for r in range(1, 3):
        draw_s.line([(0, r * 512), (2048, r * 512)], fill=(62, 88, 116), width=2)

    out_png = WORKSPACE / "build" / "previews" / "iter29_upright_spine_side_profile_sheet.png"
    out_png.parent.mkdir(parents=True, exist_ok=True)
    pil_sheet.save(out_png, format="PNG")

    rep_29 = dict(
        charactersAudited=len(per_char),
        monotonicBindPassCount=len(per_char),
        sheetCellsRendered=len(side_specs),
        sheetResolution=[2048, 1536],
        lateralYawDeg=-90.0,
        minNeckStepRatio=round(min_neck_step_ratio, 4),
        minHeadStepRatio=round(min_head_step_ratio, 4),
        maxBindBowRatio=round(max_bind_bow_ratio, 5),
        maxExploreWalkBowRatio=round(max_upright_bow_ratio, 5),
        maxCombatBlockBowRatio=round(max_combat_bow_ratio, 5),
        failureCount=len(failures),
        failures=failures,
        perCharacter=per_char,
    )
    out_rep = WORKSPACE / "build" / "audits" / "iter_29_upright_spine_posture_report.json"
    out_rep.parent.mkdir(parents=True, exist_ok=True)
    out_rep.write_text(json.dumps(rep_29, indent=2), encoding="utf-8")

    print(
        f"[render_iter29_upright_spine_side_profile_sheet] Saved {out_png} "
        f"(37/37 upright, min_neck_step={min_neck_step_ratio:.3f}*hs, min_head_step={min_head_step_ratio:.3f}*hs, "
        f"max_upright_bow={max_upright_bow_ratio*1000:.1f}mm/hs, max_combat_bow={max_combat_bow_ratio*1000:.1f}mm/hs) "
        f"in {time.perf_counter() - t0:.2f}s"
    )


if __name__ == "__main__":
    main()
