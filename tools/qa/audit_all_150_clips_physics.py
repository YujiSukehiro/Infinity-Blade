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
    assert shared_rep["clipCount"] == 150, f"Expected 150 clips in forge_shared_clips.glb, found {shared_rep['clipCount']}"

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


if __name__ == "__main__":
    main()
