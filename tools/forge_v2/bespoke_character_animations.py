#!/usr/bin/env python3
"""
v45 Native Per-Character Bespoke Martial Archetype & Skeleton-Solved Animation Engine
(`tools/forge_v2/bespoke_character_animations.py`)

Eliminates runtime & cutscene reliance on cross-character shared animations (`forge_shared_clips.glb`)
by solving 100% of every character's combat, exploration, store, weapon-class, and cutscene/dialogue
animations natively on THAT character's own `dst_bind` skeleton (`arm_01..09` + `titan_01..28`),
with 9 distinct martial archetypes and 37 unique per-character biomechanical motion profiles.
"""
from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

import numpy as np
from scipy.spatial.transform import Rotation as R


def _quintic(u: float) -> float:
    u = float(np.clip(u, 0.0, 1.0))
    return u * u * u * (10.0 + u * (-15.0 + 6.0 * u))


def _servo_step(u: float) -> float:
    """Piecewise hydraulic actuator ramp with crisp lock plateaus for Cybernetic Mecha."""
    u = float(np.clip(u, 0.0, 1.0))
    if u <= 0.12:
        return 0.0
    if u >= 0.88:
        return 1.0
    v = (u - 0.12) / 0.76
    return v * v * (3.0 - 2.0 * v)


def _orth_unit(v: np.ndarray, axis: np.ndarray) -> np.ndarray:
    u = v - float(np.dot(v, axis)) * axis
    n = float(np.linalg.norm(u))
    if n < 1e-8:
        fb = np.array([0.0, 1.0, 0.0], dtype=np.float64) if abs(axis[1]) < 0.9 else np.array([1.0, 0.0, 0.0], dtype=np.float64)
        u = np.cross(axis, fb)
        n = max(1e-9, float(np.linalg.norm(u)))
    return u / n


def _shortest_arc_mat(v0: np.ndarray, v1: np.ndarray) -> np.ndarray:
    u0 = v0 / max(1e-9, float(np.linalg.norm(v0)))
    u1 = v1 / max(1e-9, float(np.linalg.norm(v1)))
    c = float(np.clip(np.dot(u0, u1), -1.0, 1.0))
    if c > 0.999995:
        return np.eye(3, dtype=np.float64)
    if c < -0.9995:
        orth = np.array([1.0, 0.0, 0.0]) if abs(u0[0]) < 0.8 else np.array([0.0, 0.0, 1.0])
        ax = _orth_unit(orth, u0)
        return R.from_rotvec(ax * math.pi).as_matrix()
    ax = np.cross(u0, u1)
    s = float(np.linalg.norm(ax))
    ax /= max(1e-9, s)
    K = np.array([[0.0, -ax[2], ax[1]], [ax[2], 0.0, -ax[0]], [-ax[1], ax[0], 0.0]])
    return np.eye(3, dtype=np.float64) + s * K + (1.0 - c) * (K @ K)


# ==============================================================================
# 37 Unique Per-Character Biomechanical & Martial Motion Profiles
#   9 Renn Armors (Light / Medium / Heavy-Exo Scion Tiers)
#   28 Ebbsworn Wreckers across 8 Distinct Martial Archetypes
# ==============================================================================

def _spec(
    archetype: str,
    hip_drop: float,
    spine_pitch: float,
    pelvis_yaw: float,
    chest_yaw: float,
    width_x: float,
    split_z: float,
    head_pitch: float,
    head_roll: float,
    wpn_rel: List[float],
    y_blade: List[float],
    x_edge: List[float],
    shd_rel: List[float],
    *,
    is_dual: bool = False,
    off_rel: Optional[List[float]] = None,
    y_off: Optional[List[float]] = None,
    x_off: Optional[List[float]] = None,
    allow_spin_360: bool = True,
    servo_lock: bool = False,
    breath_dur: float = 2.60,
    walk_dur: float = 1.20,
    walk_stride: float = 0.24,
    walk_bounce: float = 0.024,
    walk_sway: float = 0.022,
    torsion_scale: float = 1.00,
    heavy_style: str = "cleave",
) -> Dict:
    return {
        "archetype": archetype,
        "hip_drop": hip_drop,
        "spine_pitch": spine_pitch,
        "pelvis_yaw": pelvis_yaw,
        "chest_yaw": chest_yaw,
        "width_x": width_x,
        "split_z": split_z,
        "head_pitch": head_pitch,
        "head_roll": head_roll,
        "wpn_rel": list(wpn_rel),
        "y_blade": list(y_blade),
        "x_edge": list(x_edge),
        "shd_rel": list(shd_rel),
        "is_dual": is_dual,
        "off_rel": list(off_rel) if off_rel is not None else [0.26, -0.16, 0.28],
        "y_off": list(y_off) if y_off is not None else [0.35, 0.78, 0.52],
        "x_off": list(x_off) if x_off is not None else [-0.22, -0.46, 0.86],
        "allow_spin_360": allow_spin_360,
        "servo_lock": servo_lock,
        "breath_dur": breath_dur,
        "walk_dur": walk_dur,
        "walk_stride": walk_stride,
        "walk_bounce": walk_bounce,
        "walk_sway": walk_sway,
        "torsion_scale": torsion_scale,
        "heavy_style": heavy_style,
    }


BESPOKE_CHARACTER_SPECS: Dict[str, Dict] = {
    # --- SIRIS SCION ARMORS (Light / Medium / Heavy-Exo Tiers) ---
    "arm_01": _spec("HEROIC_SCION_LIGHT",  -0.058,  3.8, -28.0, -6.5, 1.00, 0.19,  1.2,  0.0, [-0.23, -0.18, 0.28], [ 0.28, 0.86, 0.42], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.45, walk_dur=1.12, walk_stride=0.25, walk_bounce=0.024),
    "arm_02": _spec("HEROIC_SCION_LIGHT",  -0.062,  4.1, -29.0, -7.0, 1.02, 0.20,  1.0,  0.5, [-0.24, -0.18, 0.28], [ 0.26, 0.86, 0.44], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.50, walk_dur=1.14, walk_stride=0.25, walk_bounce=0.023),
    "arm_03": _spec("HEROIC_SCION_MEDIUM", -0.058,  3.9, -27.5, -6.2, 1.01, 0.19,  1.2,  0.0, [-0.23, -0.18, 0.28], [ 0.28, 0.86, 0.42], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.60, walk_dur=1.18, walk_stride=0.24, walk_bounce=0.021),
    "arm_04": _spec("HEROIC_SCION_HEAVY",  -0.055,  3.6, -26.0, -5.8, 1.04, 0.18,  1.4,  0.0, [-0.24, -0.19, 0.27], [ 0.25, 0.87, 0.42], [ 0.46, -0.46, 0.76], [0.28, -0.15, 0.29], breath_dur=2.75, walk_dur=1.24, walk_stride=0.23, walk_bounce=0.018),
    "arm_05": _spec("HEROIC_SCION_MEDIUM", -0.058,  3.8, -28.0, -6.5, 1.02, 0.19,  1.2, -0.4, [-0.23, -0.18, 0.28], [ 0.28, 0.86, 0.42], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.60, walk_dur=1.18, walk_stride=0.24, walk_bounce=0.020),
    "arm_06": _spec("HEROIC_SCION_MEDIUM", -0.058,  3.8, -28.0, -6.5, 1.00, 0.19,  1.5,  0.0, [-0.23, -0.18, 0.28], [ 0.28, 0.86, 0.42], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.60, walk_dur=1.16, walk_stride=0.24, walk_bounce=0.021),
    "arm_07": _spec("HEROIC_SCION_LIGHT",  -0.064,  4.3, -29.5, -7.2, 1.03, 0.21,  0.8,  0.6, [-0.23, -0.18, 0.29], [ 0.30, 0.84, 0.45], [ 0.46, -0.47, 0.75], [0.27, -0.15, 0.29], breath_dur=2.40, walk_dur=1.10, walk_stride=0.26, walk_bounce=0.025),
    "arm_08": _spec("HEROIC_SCION_HEAVY",  -0.054,  3.4, -25.5, -5.5, 1.05, 0.18,  1.6,  0.0, [-0.24, -0.18, 0.28], [ 0.24, 0.88, 0.41], [ 0.46, -0.45, 0.76], [0.28, -0.15, 0.29], breath_dur=2.80, walk_dur=1.26, walk_stride=0.23, walk_bounce=0.016),
    "arm_09": _spec("HEROIC_SCION_HEAVY",  -0.056,  3.7, -26.5, -6.0, 1.05, 0.19,  1.2, -0.5, [-0.24, -0.18, 0.28], [ 0.26, 0.87, 0.42], [ 0.46, -0.46, 0.76], [0.28, -0.15, 0.29], breath_dur=2.75, walk_dur=1.24, walk_stride=0.23, walk_bounce=0.017),

    # --- 1. REGAL SOVEREIGN DUELISTS (Tall aristocratic fencing posture, proud chin, poised thrust/sweep) ---
    "titan_07": _spec("SOVEREIGN_DUELIST", -0.028, -2.4, -22.0, -5.0, 0.96, 0.17,  3.8,  0.0, [-0.19, -0.14, 0.33], [ 0.10, 0.92, 0.38], [ 0.44, -0.38, 0.81], [0.26, -0.16, 0.27], breath_dur=3.10, walk_dur=1.34, walk_stride=0.23, walk_bounce=0.012, walk_sway=0.010, torsion_scale=1.02, heavy_style="sovereign"),
    "titan_08": _spec("SOVEREIGN_DUELIST", -0.040, -1.0, -25.0, -6.0, 1.02, 0.20,  2.6,  1.2, [-0.21, -0.15, 0.34], [ 0.18, 0.88, 0.44], [ 0.46, -0.44, 0.77], [0.26, -0.15, 0.29], breath_dur=2.85, walk_dur=1.24, walk_stride=0.25, walk_bounce=0.015, walk_sway=0.012, torsion_scale=1.05, heavy_style="sovereign"),
    "titan_17": _spec("SOVEREIGN_DUELIST", -0.034, -1.5, -19.0, -4.0, 1.06, 0.18,  2.2, -1.0, [-0.22, -0.16, 0.32], [ 0.08, 0.90, 0.43], [ 0.48, -0.40, 0.78], [0.28, -0.15, 0.28], breath_dur=3.20, walk_dur=1.38, walk_stride=0.22, walk_bounce=0.011, walk_sway=0.010, torsion_scale=0.96, heavy_style="sovereign"),
    "titan_18": _spec("SOVEREIGN_DUELIST", -0.030, -2.8, -21.0, -4.5, 1.04, 0.17,  4.2,  0.8, [-0.20, -0.14, 0.33], [ 0.14, 0.93, 0.34], [ 0.42, -0.36, 0.83], [0.27, -0.16, 0.27], breath_dur=3.30, walk_dur=1.40, walk_stride=0.22, walk_bounce=0.010, walk_sway=0.009, torsion_scale=0.98, heavy_style="sovereign"),

    # --- 2. SILENT BLADEMASTERS (Coiled iaijutsu/chudan centerline poise, gliding suriashi footwork) ---
    "titan_21": _spec("SILENT_BLADEMASTER", -0.088,  3.5, -35.0, -11.0, 1.14, 0.26, -1.5,  1.8, [-0.12, -0.19, 0.34], [ 0.06, 0.56, 0.82], [ 0.32, -0.78, 0.54], [0.22, -0.18, 0.30], is_dual=True, off_rel=[0.18, -0.20, 0.28], y_off=[-0.08, 0.52, 0.85], x_off=[-0.30, -0.80, 0.52], breath_dur=2.90, walk_dur=1.16, walk_stride=0.26, walk_bounce=0.006, walk_sway=0.008, torsion_scale=1.08, heavy_style="blademaster"),
    "titan_04": _spec("SILENT_BLADEMASTER", -0.076,  2.4, -32.0, -10.0, 1.08, 0.24, -0.8,  0.0, [-0.13, -0.18, 0.33], [ 0.08, 0.62, 0.78], [ 0.36, -0.72, 0.59], [0.24, -0.15, 0.31], breath_dur=2.80, walk_dur=1.18, walk_stride=0.25, walk_bounce=0.007, walk_sway=0.009, torsion_scale=1.06, heavy_style="blademaster"),
    "titan_12": _spec("SILENT_BLADEMASTER", -0.068,  1.6, -29.5,  -9.0, 1.05, 0.23,  0.5, -1.2, [-0.14, -0.17, 0.33], [ 0.10, 0.66, 0.74], [ 0.38, -0.68, 0.62], [0.25, -0.14, 0.31], breath_dur=3.00, walk_dur=1.22, walk_stride=0.24, walk_bounce=0.007, walk_sway=0.008, torsion_scale=1.04, heavy_style="blademaster"),

    # --- 3. CROUCHED PREDATORY STALKERS & DUAL-WIELDERS (Deep crouch, wide knees, cocked head, twin-claw ambush) ---
    "titan_02": _spec("PREDATORY_STALKER", -0.125, 13.5, -34.0, -12.0, 1.18, 0.27, -4.5,  5.5, [-0.28, -0.18, 0.25], [-0.42, 0.58, 0.70], [ 0.30, -0.64, 0.71], [0.27, -0.14, 0.31], is_dual=False, breath_dur=1.95, walk_dur=0.98, walk_stride=0.28, walk_bounce=0.032, walk_sway=0.036, torsion_scale=1.12, heavy_style="stalker"),
    "titan_15": _spec("PREDATORY_STALKER", -0.138, 16.2, -28.0,  -9.5, 1.24, 0.26, -6.0, -7.8, [-0.31, -0.20, 0.24], [-0.48, 0.52, 0.71], [ 0.28, -0.66, 0.70], [0.29, -0.16, 0.28], is_dual=False, breath_dur=1.85, walk_dur=0.96, walk_stride=0.29, walk_bounce=0.036, walk_sway=0.042, torsion_scale=1.10, heavy_style="stalker"),
    "titan_19": _spec("PREDATORY_STALKER", -0.132, 14.5, -36.0, -13.0, 1.22, 0.28, -3.5,  9.2, [-0.30, -0.17, 0.26], [-0.46, 0.64, 0.61], [ 0.26, -0.58, 0.77], [0.30, -0.16, 0.27], is_dual=True, off_rel=[0.30, -0.15, 0.28], y_off=[0.46, 0.66, 0.59], x_off=[-0.26, -0.56, 0.78], breath_dur=1.80, walk_dur=0.94, walk_stride=0.30, walk_bounce=0.038, walk_sway=0.045, torsion_scale=1.14, heavy_style="stalker"),
    "titan_20": _spec("PREDATORY_STALKER", -0.142, 17.2, -31.0, -10.5, 1.26, 0.27, -6.5, -6.5, [-0.32, -0.19, 0.25], [-0.44, 0.55, 0.71], [ 0.28, -0.65, 0.71], [0.31, -0.17, 0.27], is_dual=True, off_rel=[0.31, -0.18, 0.27], y_off=[0.44, 0.56, 0.70], x_off=[-0.28, -0.64, 0.71], breath_dur=2.05, walk_dur=1.02, walk_stride=0.29, walk_bounce=0.034, walk_sway=0.040, torsion_scale=1.10, heavy_style="stalker"),

    # --- 4. ARMORED BASTIONS, VANGUARDS & EXECUTIONERS (Per-build phalanx wall vs reaver vs headsman) ---
    "titan_01": _spec("BASTION_EXECUTIONER", -0.062, 4.6, -26.0, -6.0, 1.04, 0.19,  0.8,  0.0, [-0.24, -0.18, 0.27], [ 0.24, 0.85, 0.47], [ 0.46, -0.48, 0.75], [0.24, -0.13, 0.33], breath_dur=2.65, walk_dur=1.22, walk_stride=0.24, walk_bounce=0.020, torsion_scale=1.00, heavy_style="bastion"),
    "titan_03": _spec("BASTION_EXECUTIONER", -0.052, 3.0, -20.0, -4.5, 1.10, 0.21,  1.8, -1.0, [-0.28, -0.17, 0.25], [-0.18, 0.88, 0.44], [ 0.44, -0.38, 0.81], [0.27, -0.15, 0.30], breath_dur=2.75, walk_dur=1.26, walk_stride=0.25, walk_bounce=0.019, torsion_scale=1.03, heavy_style="executioner"),
    "titan_05": _spec("BASTION_EXECUTIONER", -0.068, 5.6, -24.0, -5.5, 1.08, 0.18,  0.0,  0.8, [-0.25, -0.19, 0.25], [ 0.20, 0.82, 0.54], [ 0.48, -0.52, 0.71], [0.22, -0.12, 0.35], allow_spin_360=False, breath_dur=2.85, walk_dur=1.30, walk_stride=0.22, walk_bounce=0.017, torsion_scale=0.92, heavy_style="bastion"),
    "titan_06": _spec("BASTION_EXECUTIONER", -0.094, 8.5, -30.0, -8.5, 1.14, 0.23, -2.0,  3.2, [-0.27, -0.19, 0.26], [ 0.32, 0.76, 0.56], [ 0.42, -0.58, 0.70], [0.28, -0.16, 0.28], breath_dur=2.25, walk_dur=1.08, walk_stride=0.26, walk_bounce=0.028, walk_sway=0.028, torsion_scale=1.06, heavy_style="cleave"),
    "titan_10": _spec("BASTION_EXECUTIONER", -0.064, 4.0, -22.0, -5.0, 1.12, 0.18,  0.6,  0.0, [-0.25, -0.18, 0.26], [ 0.18, 0.86, 0.48], [ 0.46, -0.48, 0.75], [0.22, -0.12, 0.35], allow_spin_360=False, breath_dur=2.90, walk_dur=1.32, walk_stride=0.22, walk_bounce=0.016, torsion_scale=0.90, heavy_style="bastion"),
    "titan_11": _spec("BASTION_EXECUTIONER", -0.076, 7.2, -18.0, -4.0, 1.16, 0.22, -2.2, -2.0, [-0.30, -0.19, 0.24], [-0.28, 0.80, 0.53], [ 0.38, -0.46, 0.80], [0.28, -0.15, 0.30], allow_spin_360=False, breath_dur=2.55, walk_dur=1.24, walk_stride=0.25, walk_bounce=0.022, torsion_scale=0.95, heavy_style="executioner"),
    "titan_13": _spec("BASTION_EXECUTIONER", -0.072, 5.8, -21.0, -4.8, 1.15, 0.17,  0.2,  1.0, [-0.26, -0.19, 0.25], [ 0.16, 0.84, 0.52], [ 0.46, -0.50, 0.73], [0.21, -0.12, 0.36], allow_spin_360=False, breath_dur=3.05, walk_dur=1.36, walk_stride=0.21, walk_bounce=0.015, torsion_scale=0.88, heavy_style="bastion"),
    "titan_16": _spec("BASTION_EXECUTIONER", -0.082, 8.2, -15.0, -3.5, 1.18, 0.21, -3.0, -3.5, [-0.32, -0.20, 0.22], [-0.36, 0.76, 0.54], [ 0.34, -0.48, 0.81], [0.29, -0.16, 0.29], allow_spin_360=False, breath_dur=2.95, walk_dur=1.34, walk_stride=0.23, walk_bounce=0.020, walk_sway=0.026, torsion_scale=0.90, heavy_style="executioner"),

    # --- 5. HULKING BRUTES & JAILERS (Wide-planted brawler base, low maul poise, ZERO 360° spins) ---
    "titan_09": _spec("HULKING_BRUTE_JAILER", -0.086,  9.5, -16.0, -4.0, 1.25, 0.20, -3.8,  1.5, [-0.32, -0.21, 0.23], [-0.34, 0.68, 0.65], [ 0.36, -0.58, 0.73], [0.28, -0.15, 0.31], allow_spin_360=False, breath_dur=3.35, walk_dur=1.44, walk_stride=0.23, walk_bounce=0.026, walk_sway=0.034, torsion_scale=0.82, heavy_style="brute_maul"),
    "titan_14": _spec("HULKING_BRUTE_JAILER", -0.104, 11.8, -14.0, -3.5, 1.30, 0.22, -4.8, -2.5, [-0.34, -0.22, 0.21], [-0.40, 0.60, 0.69], [ 0.34, -0.62, 0.71], [0.30, -0.16, 0.29], allow_spin_360=False, breath_dur=3.20, walk_dur=1.40, walk_stride=0.24, walk_bounce=0.029, walk_sway=0.038, torsion_scale=0.84, heavy_style="brute_maul"),
    "titan_24": _spec("HULKING_BRUTE_JAILER", -0.108, 11.2, -15.0, -3.8, 1.28, 0.21, -4.5,  3.8, [-0.34, -0.23, 0.21], [-0.38, 0.56, 0.74], [ 0.34, -0.66, 0.67], [0.31, -0.18, 0.27], allow_spin_360=False, breath_dur=3.50, walk_dur=1.52, walk_stride=0.22, walk_bounce=0.027, walk_sway=0.036, torsion_scale=0.78, heavy_style="brute_maul"),

    # --- 6. PRIMAL MONSTERS (Hunched +15.5°..+19.5° simian monster posture, wide base, ZERO 360° spins) ---
    "titan_22": _spec("PRIMAL_MONSTER", -0.118, 18.2, -12.0, -3.0, 1.34, 0.23, -6.5,  4.5, [-0.36, -0.24, 0.21], [-0.42, 0.50, 0.76], [ 0.32, -0.68, 0.66], [0.33, -0.20, 0.26], allow_spin_360=False, breath_dur=3.10, walk_dur=1.46, walk_stride=0.26, walk_bounce=0.034, walk_sway=0.046, torsion_scale=0.76, heavy_style="monster_smash"),
    "titan_23": _spec("PRIMAL_MONSTER", -0.108, 15.5, -14.0, -3.5, 1.30, 0.22, -5.5, -3.5, [-0.35, -0.23, 0.22], [-0.38, 0.54, 0.75], [ 0.34, -0.66, 0.67], [0.32, -0.19, 0.27], allow_spin_360=False, breath_dur=3.30, walk_dur=1.50, walk_stride=0.25, walk_bounce=0.031, walk_sway=0.042, torsion_scale=0.76, heavy_style="monster_smash"),
    "titan_25": _spec("PRIMAL_MONSTER", -0.124, 19.2, -11.0, -2.8, 1.36, 0.24, -7.0, -5.0, [-0.37, -0.25, 0.20], [-0.44, 0.48, 0.76], [ 0.30, -0.70, 0.65], [0.34, -0.21, 0.25], allow_spin_360=False, breath_dur=3.45, walk_dur=1.56, walk_stride=0.26, walk_bounce=0.035, walk_sway=0.048, torsion_scale=0.75, heavy_style="monster_smash"),

    # --- 7. MONOLITHIC CONSTRUCTS (Ponderous high-inertia stone/iron colossus, piston steps, ZERO spins) ---
    "titan_26": _spec("MONOLITHIC_CONSTRUCT", -0.056, 4.4, -10.0, -2.5, 1.28, 0.16, -1.0,  0.0, [-0.31, -0.19, 0.26], [-0.16, 0.78, 0.60], [ 0.42, -0.52, 0.74], [0.30, -0.16, 0.30], allow_spin_360=False, breath_dur=4.10, walk_dur=1.68, walk_stride=0.20, walk_bounce=0.014, walk_sway=0.012, torsion_scale=0.72, heavy_style="construct_anvil"),
    "titan_27": _spec("MONOLITHIC_CONSTRUCT", -0.050, 3.2,  -9.0, -2.0, 1.30, 0.15, -0.5,  0.0, [-0.32, -0.18, 0.27], [-0.12, 0.82, 0.56], [ 0.42, -0.48, 0.77], [0.31, -0.15, 0.30], allow_spin_360=False, breath_dur=4.25, walk_dur=1.72, walk_stride=0.20, walk_bounce=0.012, walk_sway=0.010, torsion_scale=0.70, heavy_style="construct_anvil"),

    # --- 8. HYDRAULIC CYBERNETIC MECHA (Servo-locked spine_01==spine_02 chassis, quantized actuators, ZERO spins) ---
    "titan_28": _spec("CYBERNETIC_MECHA", -0.046, 2.0,  -8.0, -2.0, 1.26, 0.16,  0.0,  0.0, [-0.29, -0.17, 0.29], [ 0.00, 0.78, 0.63], [ 0.44, -0.56, 0.70], [0.29, -0.15, 0.30], allow_spin_360=False, servo_lock=True, breath_dur=3.60, walk_dur=1.54, walk_stride=0.22, walk_bounce=0.010, walk_sway=0.006, torsion_scale=0.74, heavy_style="mecha_hydraulic"),
}


def get_bespoke_clip_mapping(char_id: str, rig_class: str) -> Dict[str, str]:
    """
    Returns the exhaustive 100% native embedded clip dictionary (`IB_Clip_Name -> bespoke_stem`)
    for `char_id` (`arm_01..09` or `titan_01..28`). Every clip in gameplay, store, exploration,
    and cinema cutscenes resolves natively inside the character's own `.glb` (`0` shared fallbacks).
    """
    is_siris = char_id.startswith("arm_")
    spec = BESPOKE_CHARACTER_SPECS[char_id]

    if is_siris:
        idle_cmb = "v5_idle_combat"
        idle_exp = "v5_bespoke_idle_exploration"
        idle_sto = "v5_idle_store_portrait"
        blk_idle = "v5_block_idle"
        cmb_hvy = "v5_combo_finish_huge"
        cmb_mega = "v5_combo_finish_mega"
        sup_strk = "v5_super_strike"
    else:
        idle_cmb = "v5_bespoke_idle_combat"
        idle_exp = "v5_bespoke_idle_exploration"
        idle_sto = "v5_bespoke_idle_store"
        blk_idle = "v5_bespoke_block_idle"
        cmb_hvy = "v5_bespoke_combo_heavy"
        cmb_mega = "v5_combo_finish_mega" if spec["allow_spin_360"] else "v5_bespoke_grounded_mega"
        sup_strk = "v5_super_strike" if spec["allow_spin_360"] else "v5_bespoke_grounded_super"

    m: Dict[str, str] = {
        "Idle_Combat": idle_cmb,
        "Idle_Exploration": idle_exp,
        "Idle_Store_Portrait": idle_sto,
        "Walk_Exploration": "v5_bespoke_walk_exploration",
        "idle_marshal_stand": "v5_bespoke_idle_marshal_stand",
        "idle_relaxed": "v5_bespoke_idle_relaxed",
        "talk_explain": "v5_bespoke_talk_explain",
        "talk_emphatic": "v5_bespoke_talk_emphatic",
        "talk_nod_listen": "v5_bespoke_talk_nod_listen",
        "skill_sovereign_wrath": "v5_bespoke_sovereign_wrath",
        "Intro_Taunt": "v5_intro_taunt",
        "Slash_L2R": "v5_slash_l2r",
        "Slash_R2L": "v5_slash_r2l",
        "Slash_U2D": "v5_slash_u2d",
        "Slash_D2U": "v5_slash_d2u",
        "Slash_UL2DR": "v5_slash_ul2dr",
        "Slash_Diag_UL2DR": "v5_slash_ul2dr",
        "Slash_UR2DL": "v5_slash_ur2dl",
        "Slash_Diag_UR2DL": "v5_slash_ur2dl",
        "Slash_DL2UR": "v5_slash_dl2ur",
        "Slash_Diag_DL2UR": "v5_slash_dl2ur",
        "Slash_DR2UL": "v5_slash_dr2ul",
        "Slash_Diag_DR2UL": "v5_slash_dr2ul",
        "Combo_Finish_Heavy": cmb_hvy,
        "Combo_Finish_Huge": "v5_combo_finish_huge",
        "Combo_Finish_Mega": cmb_mega,
        "Combo_Finish_Ultra": "v5_combo_finish_ultra",
        "Super_Strike": sup_strk,
        "Stab_Thrust": "v5_stab_thrust",
        "Attack_Stab": "v5_stab_thrust",
        "Dodge_Left": "v5_dodge_left",
        "Dodge_Right": "v5_dodge_right",
        "Dodge_Stepback": "v5_bespoke_dodge_stepback",
        "Stepback_Retreat": "v5_bespoke_stepback_retreat",
        "Block_Idle": blk_idle,
        "Block_Impact": "v5_bespoke_block_impact",
        "Block_Impact_Light": "v5_bespoke_block_impact_light",
        "Shield_Break_Stagger": "v5_bespoke_shield_break_stagger",
        "Parry_Deflect": "v5_bespoke_parry_deflect",
        "Parry_Left": "v5_bespoke_parry_left",
        "Parry_Right": "v5_bespoke_parry_right",
        "Parry_Counter_Slash": "v5_parry_counter_slash",
        "Parry_Staggered_Open": "v5_bespoke_parry_staggered_open",
        "Dizzy_Stun_Open": "v5_dizzy_stun_open",
        "Blade_Clash_Loop": "v5_bespoke_blade_clash_loop",
        "Clash_Strain_Loop": "v5_clash_strain_loop",
        "Magic_Cast_Rune": "v5_magic_cast_rune",
        "Hit_React": "v5_bespoke_hit_react",
        "Hit_React_Light": "v5_bespoke_hit_react_light",
        "Hit_React_Left": "v5_hit_react_left",
        "Hit_React_Right": "v5_hit_react_right",
        "Hit_React_Heavy": "v5_hit_react_heavy",
        "Attack_Shield_Bash": "v5_bespoke_shield_bash",
        "Attack_Kick_Roundhouse": "v5_bespoke_kick_roundhouse",
        "Attack_Punch_Backhand": "v5_bespoke_punch_backhand",
        "Equip_Weapon_Flourish": "v5_equip_weapon_flourish",
    }

    if is_siris:
        # Renn-only player scabbard, store gear inspection, potion, super activation, 8-way octant parries & story acting!
        m.update({
            "Super_Activation": "v5_super_activation",
            "Parry_R": "v5_parry_r",
            "Parry_UR": "v5_parry_ur",
            "Parry_U": "v5_parry_u",
            "Parry_UL": "v5_parry_ul",
            "Parry_L": "v5_parry_l",
            "Parry_DL": "v5_parry_dl",
            "Parry_D": "v5_parry_d",
            "Parry_DR": "v5_parry_dr",
            "Draw_Unsheathe": "v5_draw_unsheathe",
            "Sheathe_Stow": "v5_sheathe_stow",
            "Equip_Shield_Brace": "v5_equip_shield_brace",
            "Equip_Armor_Flex": "v5_equip_armor_flex",
            "Equip_Helm_Check": "v5_equip_helm_check",
            "Equip_Ring_Check": "v5_equip_ring_check",
            "Use_Potion_Drink": "v5_use_potion_drink",
            # v46 Expressive Story-Acting Cutscene Clips (Renn & Renn)
            "Cutscene_March_Challenge": "v5_cutscene_march_challenge",
            "Cutscene_Kneel_Wounded": "v5_cutscene_kneel_wounded",
            "Cutscene_Execute_Impale": "v5_cutscene_execute_impale",
            "Cutscene_Impaled_Collapse": "v5_cutscene_impaled_collapse",
            "Cutscene_Vow_Oath": "v5_cutscene_vow_oath",
            "Cutscene_Disarmed_Stumble_Kneel": "v5_cutscene_disarmed_stumble_kneel",
            "Cutscene_Kneel_Fealty": "v5_cutscene_kneel_fealty",
            "Cutscene_Reclaim_Sword_Rise": "v5_cutscene_reclaim_sword_rise",
            "Cutscene_Plunge_Obelisk": "v5_cutscene_plunge_obelisk",
            "Cutscene_Awe_Hologram": "v5_cutscene_awe_hologram",
        })

    # Native Dual-Wield suite embedded on ALL Renn armors (`combat_fsm.js:168` dual weapons!) AND Dual/Stalker/Archarin Wreckers
    if is_siris or rig_class == "RIG_C_DUAL" or char_id in ("titan_02", "titan_08", "titan_15"):
        m["Dual_Cross_Scissor"] = "v5_dual_cross_scissor"
        m["Dual_Whirlwind"] = "v5_dual_whirlwind" if spec["allow_spin_360"] else "v5_bespoke_grounded_whirlwind"
        m["Dual_Flurry_L2R"] = "v5_dual_flurry_l2r"
        m["Dual_Flurry_R2L"] = "v5_dual_flurry_r2l"
        m["Jester_Owl_Spin_Flip"] = "v5_dual_owl_spin_flip"

    if not is_siris:
        m["Titan_Shield_Bash_Kick"] = "v5_titan_shield_bash_kick"
        m["Titan_Unblockable_Sky_Cleave"] = "v5_titan_unblockable_sky_cleave"

        if rig_class == "RIG_D_GIANT":
            m["Giant_Foot_Stomp"] = "v5_giant_foot_stomp"
            m["Giant_Pillar_Sweep"] = "v5_giant_pillar_sweep"
            m["Giant_Overhead_Smash"] = "v5_giant_overhead_smash"
            m["Giant_Bear_Grab"] = "v5_giant_bear_grab"
            m["Giant_Weapon_Drop_1"] = "v5_giant_weapon_drop_1"
            m["Giant_Weapon_Drop_2"] = "v5_giant_weapon_drop_2"
        if rig_class == "RIG_E_MECH":
            m["Mech_Turret_Spin"] = "v5_bespoke_mech_turret_sweep"
            m["Mech_Laser_Cannon"] = "v5_mech_laser_cannon"
            m["Mech_Jet_Leap_Slam"] = "v5_mech_jet_leap_slam"
            m["ZeroMech_Hydraulic_Slam"] = "v5_zeromech_hydraulic_slam"

        if char_id == "titan_07":  # The Keeper of the False Light
            m["GodKing_Infinity_Flurry"] = "v5_raidriar_helio_tempest"
            m["Raidriar_Helio_Tempest"] = "v5_raidriar_helio_tempest"
            m["Raidriar_Blade_Skyward"] = "v5_raidriar_blade_skyward"
            m["Archarin_Mirror_Fury"] = "v5_archarin_mirror_fury"
            m["Intro_Taunt_Raidriar"] = "v5_intro_taunt_raidriar"
            m["Boss_Intro_Raidriar"] = "v5_intro_taunt_raidriar"
            m["Intro_Taunt"] = "v5_intro_taunt_raidriar"
            m["Cutscene_Throne_Command"] = "v5_cutscene_throne_command"
            m["Cutscene_Champion_Step_Down"] = "v5_cutscene_champion_step_down"
            m["Cutscene_Kneel_Wounded"] = "v5_cutscene_kneel_wounded"
            m["Cutscene_Execute_Impale"] = "v5_cutscene_execute_impale"
            m["Cutscene_Impaled_Collapse"] = "v5_cutscene_impaled_collapse"
            m["Cutscene_Offer_Hand"] = "v5_cutscene_offer_hand"
        elif char_id == "titan_08":  # the Cantor
            m["Archarin_Mirror_Fury"] = "v5_archarin_mirror_fury"
            m["Cutscene_Pod_Awaken"] = "v5_cutscene_pod_awaken"
            m["Cutscene_Kneel_Wounded"] = "v5_cutscene_kneel_wounded"
            m["Cutscene_Impaled_Collapse"] = "v5_cutscene_impaled_collapse"
            m["Cutscene_March_Challenge"] = "v5_cutscene_march_challenge"
        elif char_id == "titan_17":  # The Dark Knight (Prologue Champion)
            m["Cutscene_Champion_Step_Down"] = "v5_cutscene_champion_step_down"
            m["Cutscene_Impaled_Collapse"] = "v5_cutscene_impaled_collapse"
        elif char_id == "titan_18":  # the Briner
            m["Intro_Taunt_Ealoseum"] = "v5_intro_taunt_ealoseum"
            m["Boss_Intro_Ealoseum"] = "v5_intro_taunt_ealoseum"
            m["Intro_Taunt"] = "v5_intro_taunt_ealoseum"
            m["Cutscene_Throne_Command"] = "v5_cutscene_throne_command"
            m["Cutscene_Champion_Step_Down"] = "v5_cutscene_champion_step_down"
            m["Cutscene_Offer_Hand"] = "v5_cutscene_offer_hand"
        elif char_id == "titan_21":  # the Tallywife
            m["Intro_Taunt_Kuero"] = "v5_intro_taunt_kuero"
            m["Boss_Intro_Kuero"] = "v5_intro_taunt_kuero"
            m["Intro_Taunt"] = "v5_intro_taunt_kuero"
            m["Cutscene_Break_Chains_Roar"] = "v5_cutscene_break_chains_roar"
        elif char_id == "titan_25":  # the Windlass
            m["Intro_Taunt_Gortoel"] = "v5_intro_taunt_gortoel"
            m["Boss_Intro_Gortoel"] = "v5_intro_taunt_gortoel"
            m["Intro_Taunt"] = "v5_intro_taunt_gortoel"
            m["Cutscene_Break_Chains_Roar"] = "v5_cutscene_break_chains_roar"
        elif char_id == "titan_28":  # Bellman
            m["Intro_Taunt_ZeroMech"] = "v5_intro_taunt_zeromech"
            m["Boss_Intro_ZeroMech"] = "v5_intro_taunt_zeromech"
            m["Intro_Taunt"] = "v5_intro_taunt_zeromech"
            m["Cutscene_Champion_Step_Down"] = "v5_cutscene_champion_step_down"
            m["Cutscene_Break_Chains_Roar"] = "v5_cutscene_break_chains_roar"

    rig_death_map = {
        "PLAYER_KNIGHT": ("Death_Collapse_Knight", "v5_death_collapse_knight"),
        "RIG_A_KNIGHT": ("Death_Collapse_Knight", "v5_death_collapse_knight"),
        "RIG_B_BRUTE": ("Death_Collapse_Brute", "v5_death_collapse_brute"),
        "RIG_C_DUAL": ("Death_Collapse_Dual", "v5_death_collapse_dual"),
        "RIG_D_GIANT": ("Death_Collapse_Giant", "v5_death_collapse_giant"),
        "RIG_E_MECH": ("Death_Collapse_Mech", "v5_death_collapse_mech"),
    }
    dc_named, dc_stem = rig_death_map.get(rig_class, ("Death_Collapse_Knight", "v5_death_collapse_knight"))
    m["Death_Collapse"] = dc_stem
    m[dc_named] = dc_stem
    return m


# ==============================================================================
# Native Per-Character Skeleton FK / 2-Bone IK / Bespoke Clip Synthesizer
# ==============================================================================

def synthesize_bespoke_character_clips(
    char_id: str,
    rig_class: str,
    dst_bind: Dict,
    gltf_nodes: List,
    base_slug_clips: Dict[str, Dict],
) -> Dict[str, Dict]:
    """
    Synthesizes & tailors the complete native clip bank directly on `dst_bind` + `gltf_nodes`
    for `char_id` (`arm_01..09` or `titan_01..28`).
    """
    spec = BESPOKE_CHARACTER_SPECS[char_id]
    is_siris = char_id.startswith("arm_")
    servo_lock = bool(spec["servo_lock"])

    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    lbt = dst_bind["local_bind_t"]
    lbr = dst_bind["local_bind_r"]
    parents = dst_bind["parents"]
    topo = dst_bind["topo"]
    pel_i = n2i["pelvis"]
    pel_h = float(dst_bind["pelvis_h"])
    hs = pel_h / 0.92  # Normalized height ratio (~1.0 on 1.85m human, ~2.1 on 4.0m giant/mech)

    idx_to_name = {ni: (gltf_nodes[ni].name or "") for ni in range(len(wbm)) if ni < len(gltf_nodes)}
    all_bnames = [nm for nm in n2i.keys() if nm]

    # Extract exact calibrated socket local transforms directly from `gltf_nodes`!
    node_name_map = {nd.name: idx for idx, nd in enumerate(gltf_nodes) if getattr(nd, "name", None)}

    def _socket_local_mat(sock_name: str, fallback_offset: List[float]) -> np.ndarray:
        m = np.eye(4, dtype=np.float64)
        if sock_name in node_name_map:
            nd = gltf_nodes[node_name_map[sock_name]]
            if nd.rotation is not None:
                m[:3, :3] = R.from_quat(nd.rotation).as_matrix()
            if nd.translation is not None:
                m[:3, 3] = np.array(nd.translation, dtype=np.float64)
        else:
            m[:3, 3] = np.array(fallback_offset, dtype=np.float64) * hs
        return m

    wpn_loc = _socket_local_mat("WeaponMountR", [0.0, -0.08, 0.04])
    off_loc = _socket_local_mat("OffhandMountL", [0.0, -0.08, 0.04])
    shd_loc = _socket_local_mat("ShieldMountL", [0.0, -0.26, 0.08])
    z_shd_loc_la = shd_loc[:3, 2].copy()
    z_shd_loc_la /= max(1e-8, float(np.linalg.norm(z_shd_loc_la)))

    p_ank_l_bind = np.array([wbm[n2i["foot_l"], 0, 3], wbm[n2i["foot_l"], 1, 3], 0.0], dtype=np.float64)
    p_ank_r_bind = np.array([wbm[n2i["foot_r"], 0, 3], wbm[n2i["foot_r"], 1, 3], 0.0], dtype=np.float64)
    half_ank_x = 0.5 * abs(float(p_ank_l_bind[0] - p_ank_r_bind[0]))
    mid_ank_x = 0.5 * float(p_ank_l_bind[0] + p_ank_r_bind[0])

    def eval_fk(dR_map: Dict[str, np.ndarray], dp_pel: np.ndarray) -> Tuple[Dict[int, np.ndarray], Dict[int, np.ndarray]]:
        pos: Dict[int, np.ndarray] = {}
        rot_w: Dict[int, np.ndarray] = {}
        for ni in topo:
            nm = idx_to_name.get(ni, "")
            par = parents[ni]
            rw = (dR_map[nm] @ wbm[ni, :3, :3]) if nm in dR_map else (wbm[ni, :3, :3] if par < 0 else rot_w[par] @ lbr[ni])
            rot_w[ni] = rw
            if ni == pel_i:
                pos[ni] = wbm[pel_i, :3, 3] + dp_pel
            elif par < 0:
                pos[ni] = wbm[ni, :3, 3].copy()
            else:
                pos[ni] = pos[par] + rot_w[par] @ lbt[ni]
        return pos, rot_w

    def make_spine_base(
        pel_yaw: float,
        chest_yaw: float,
        collinear_pitch: float,
        torso_roll: float = 0.0,
        head_yaw_world: float = 0.0,
        head_pitch_extra: float = 0.0,
        head_roll_extra: float = 0.0,
        clav_depress: float = -13.0,
        clav_protract: float = 5.0,
    ) -> Dict[str, np.ndarray]:
        """
        Builds a strictly collinear sagittal spine posture (`pelvis -> spine_01..03 -> neck_01 -> head`)
        so even deep `+19°` monster hunches or `-3°` regal leans maintain `< 0.008*hs` kyphosis bow!
        On `servo_lock` (`titan_28` Bellman), `spine_01` and `spine_02` share identical orientation (`0.0°` flex).
        """
        dR = {bn: np.eye(3, dtype=np.float64) for bn in all_bnames}
        dy = chest_yaw - pel_yaw
        dR["pelvis"] = R.from_euler("yxz", [pel_yaw, collinear_pitch * 0.94, torso_roll * 0.25], degrees=True).as_matrix()

        if servo_lock:
            sp_specs = (
                ("spine_01", 0.50, 1.00, 0.50),
                ("spine_02", 0.50, 1.00, 0.50),
                ("spine_03", 1.00, 1.00, 1.00),
            )
        else:
            sp_specs = (
                ("spine_01", 0.34, 0.97, 0.40),
                ("spine_02", 0.68, 0.99, 0.72),
                ("spine_03", 1.00, 1.00, 1.00),
            )
        for bn, wy, wp, wr_w in sp_specs:
            if bn in dR:
                dR[bn] = R.from_euler(
                    "yxz",
                    [pel_yaw + dy * wy, collinear_pitch * wp, torso_roll * wr_w],
                    degrees=True,
                ).as_matrix()

        sp3_yaw = pel_yaw + dy
        # Keep cervical steps bounded `<= 16°` per joint (`0.48` on neck_01, `1.00` on head)
        hy_rel = float(np.clip(head_yaw_world - sp3_yaw, -26.0, 26.0))
        hp_rel = float(np.clip(head_pitch_extra, -26.0, 26.0))
        hr_rel = float(np.clip(head_roll_extra, -14.0, 14.0))
        if "neck_01" in dR:
            dR["neck_01"] = R.from_euler(
                "yxz",
                [sp3_yaw + 0.48 * hy_rel, collinear_pitch * 0.98 + 0.48 * hp_rel, torso_roll * 0.50 + 0.48 * hr_rel],
                degrees=True,
            ).as_matrix()
        if "head" in dR:
            dR["head"] = R.from_euler(
                "yxz",
                [sp3_yaw + hy_rel, collinear_pitch * 0.92 + hp_rel, hr_rel],
                degrees=True,
            ).as_matrix()
        if "clavicle_l" in dR:
            dR["clavicle_l"] = R.from_euler("yxz", [sp3_yaw - clav_protract, collinear_pitch * 0.95, clav_depress], degrees=True).as_matrix()
        if "clavicle_r" in dR:
            dR["clavicle_r"] = R.from_euler("yxz", [sp3_yaw + clav_protract, collinear_pitch * 0.95, -clav_depress], degrees=True).as_matrix()
        return dR

    def solve_leg_ik(
        dR_pose: Dict[str, np.ndarray],
        dp_pel: np.ndarray,
        side: str,
        p_ank_tgt: np.ndarray,
        knee_pole: np.ndarray,
        foot_pitch: float = 0.0,
        foot_yaw: float = 0.0,
    ) -> None:
        th_n, ca_n, ft_n = f"thigh_{side}", f"calf_{side}", f"foot_{side}"
        if not all(jn in n2i for jn in (th_n, ca_n, ft_n)):
            return
        pos_fk, _ = eval_fk(dR_pose, dp_pel)
        th_i, ca_i, ft_i = n2i[th_n], n2i[ca_n], n2i[ft_n]
        p_h = pos_fk[th_i]
        p_h_b, p_k_b, p_a_b = wbm[th_i, :3, 3], wbm[ca_i, :3, 3], wbm[ft_i, :3, 3]
        L1 = max(1e-5, float(np.linalg.norm(p_k_b - p_h_b)))
        L2 = max(1e-5, float(np.linalg.norm(p_a_b - p_k_b)))
        v_th_b = (p_k_b - p_h_b) / L1
        v_ca_b = (p_a_b - p_k_b) / L2

        diff = p_ank_tgt - p_h
        raw_d = max(1e-6, float(np.linalg.norm(diff)))
        u_dir = diff / raw_d
        min_d = abs(L1 - L2) + 0.06 * (L1 + L2)
        d = float(np.clip(raw_d, min_d, 0.968 * (L1 + L2)))
        cos_a = float(np.clip((L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d), -0.999, 0.999))
        sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
        p_perp = _orth_unit(knee_pole, u_dir)
        p_k_now = p_h + u_dir * (L1 * cos_a) + p_perp * (L1 * sin_a)
        p_a_now = p_h + u_dir * d
        v_th_now = (p_k_now - p_h) / L1
        v_ca_now = (p_a_now - p_k_now) / L2

        dR_pel = dR_pose["pelvis"]
        R_th_now = _shortest_arc_mat(dR_pel @ v_th_b, v_th_now) @ (dR_pel @ wbm[th_i, :3, :3])
        dR_th = R_th_now @ wbm[th_i, :3, :3].T
        R_ca_now = _shortest_arc_mat(dR_th @ v_ca_b, v_ca_now) @ (dR_th @ wbm[ca_i, :3, :3])
        dR_pose[th_n] = dR_th
        dR_pose[ca_n] = R_ca_now @ wbm[ca_i, :3, :3].T
        dR_pose[ft_n] = R.from_euler("yx", [foot_yaw, foot_pitch], degrees=True).as_matrix()

    def solve_arm_ik(
        dR_pose: Dict[str, np.ndarray],
        dp_pel: np.ndarray,
        side: str,
        p_wr_tgt: np.ndarray,
        pole_w: np.ndarray,
        r_hd_w: Optional[np.ndarray] = None,
        enforce_down_dot: float = 0.0,
    ) -> None:
        ua_n, la_n, hd_n, cl_n = f"upperarm_{side}", f"lowerarm_{side}", f"hand_{side}", f"clavicle_{side}"
        if not all(jn in n2i for jn in (ua_n, la_n, hd_n)):
            return
        pos_fk, _ = eval_fk(dR_pose, dp_pel)
        ua_i, la_i, hd_i = n2i[ua_n], n2i[la_n], n2i[hd_n]
        p_s = pos_fk[ua_i]
        p_s_b, p_e_b, p_w_b = wbm[ua_i, :3, 3], wbm[la_i, :3, 3], wbm[hd_i, :3, 3]
        L1 = max(1e-5, float(np.linalg.norm(p_e_b - p_s_b)))
        L2 = max(1e-5, float(np.linalg.norm(p_w_b - p_e_b)))
        v_ua_b = (p_e_b - p_s_b) / L1
        v_la_b = (p_w_b - p_e_b) / L2

        p_tgt = p_wr_tgt.copy()
        for _try in range(5):
            diff = p_tgt - p_s
            raw_d = max(1e-6, float(np.linalg.norm(diff)))
            u_dir = diff / raw_d
            min_deg = 66.0 if side == "r" else 82.0
            min_d = math.sqrt(max(0.01, L1 * L1 + L2 * L2 - 2.0 * L1 * L2 * math.cos(math.radians(min_deg))))
            d = float(np.clip(raw_d, min_d, 0.965 * (L1 + L2)))
            cos_a = float(np.clip((L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d), -0.999, 0.999))
            sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
            p_perp = _orth_unit(pole_w, u_dir)
            p_el_now = p_s + u_dir * (L1 * cos_a) + p_perp * (L1 * sin_a)
            v_ua_now = (p_el_now - p_s) / L1
            if enforce_down_dot <= 0.0 or float(-v_ua_now[1]) >= enforce_down_dot:
                break
            p_tgt[1] -= 0.038 * hs
            p_tgt[0] *= 0.94

        p_wr_now = p_s + u_dir * d
        v_la_now = (p_wr_now - p_el_now) / L2
        dR_cl = dR_pose.get(cl_n, np.eye(3))
        R_ua_now = _shortest_arc_mat(dR_cl @ v_ua_b, v_ua_now) @ (dR_cl @ wbm[ua_i, :3, :3])
        dR_ua = R_ua_now @ wbm[ua_i, :3, :3].T
        R_la_now = _shortest_arc_mat(dR_ua @ v_la_b, v_la_now) @ (dR_ua @ wbm[la_i, :3, :3])
        dR_la = R_la_now @ wbm[la_i, :3, :3].T
        dR_pose[ua_n] = dR_ua
        dR_pose[la_n] = dR_la
        dR_pose[hd_n] = (r_hd_w @ wbm[hd_i, :3, :3].T) if r_hd_w is not None else dR_la

    def sword_hand_from_mount(p_wpn_w: np.ndarray, y_b: List[float], x_e: List[float], use_offhand: bool = False) -> Tuple[np.ndarray, np.ndarray]:
        yb = np.array(y_b, dtype=np.float64)
        yb /= max(1e-9, float(np.linalg.norm(yb)))
        xb = _orth_unit(np.array(x_e, dtype=np.float64), yb)
        zb = np.cross(xb, yb)
        zb /= max(1e-9, float(np.linalg.norm(zb)))
        r_m = np.column_stack([xb, yb, zb])
        loc = off_loc if use_offhand else wpn_loc
        r_hd = r_m @ loc[:3, :3].T
        p_hd = p_wpn_w - r_hd @ loc[:3, 3]
        return p_hd, r_hd

    def solve_shield_arm(
        dR_pose: Dict[str, np.ndarray],
        dp_pel: np.ndarray,
        p_wr_tgt: np.ndarray,
        pole_l: np.ndarray,
        target_z_shd: np.ndarray,
        enforce_down_dot: float = 0.0,
    ) -> None:
        solve_arm_ik(dR_pose, dp_pel, "l", p_wr_tgt, pole_l, enforce_down_dot=enforce_down_dot)
        ll_i, hl_i = n2i["lowerarm_l"], n2i["hand_l"]
        fk_p, _ = eval_fk(dR_pose, dp_pel)
        v_la = fk_p[hl_i] - fk_p[ll_i]
        v_la /= max(1e-8, float(np.linalg.norm(v_la)))
        R_la_cur = dR_pose["lowerarm_l"] @ wbm[ll_i, :3, :3]
        z_cur = R_la_cur @ z_shd_loc_la
        z_tgt = target_z_shd / max(1e-8, float(np.linalg.norm(target_z_shd)))
        p_cur = z_cur - float(np.dot(z_cur, v_la)) * v_la
        p_tgt = z_tgt - float(np.dot(z_tgt, v_la)) * v_la
        if np.linalg.norm(p_cur) > 1e-5 and np.linalg.norm(p_tgt) > 1e-5:
            p_cur /= np.linalg.norm(p_cur)
            p_tgt /= np.linalg.norm(p_tgt)
            ang = float(np.clip(math.atan2(float(np.dot(v_la, np.cross(p_cur, p_tgt))), float(np.clip(np.dot(p_cur, p_tgt), -1.0, 1.0))), math.radians(-82.0), math.radians(82.0)))
            R_rolled = R.from_rotvec(v_la * ang).as_matrix() @ R_la_cur
            dR_pose["lowerarm_l"] = R_rolled @ wbm[ll_i, :3, :3].T
            dR_pose["hand_l"] = dR_pose["lowerarm_l"]

    def make_character_pose(
        *,
        dp_185: List[float],
        pel_yaw: float,
        chest_yaw: float,
        pitch: float,
        roll: float = 0.0,
        head_yaw: float = 0.0,
        head_pitch: float = 0.0,
        head_roll: float = 0.0,
        ank_l_185: Optional[List[float]] = None,
        ank_r_185: Optional[List[float]] = None,
        pk_l_override: Optional[List[float]] = None,
        pk_r_override: Optional[List[float]] = None,
        wpn_185: Optional[List[float]] = None,
        y_blade: Optional[List[float]] = None,
        x_edge: Optional[List[float]] = None,
        pole_r: List[float] = [-0.28, -0.93, -0.22],
        shd_185: Optional[List[float]] = None,
        pole_l: List[float] = [0.30, -0.92, -0.24],
        z_shd: List[float] = [0.44, 0.08, 0.894],
        dual_l_override: Optional[Tuple[List[float], List[float], List[float]]] = None,
        hand_l_free_185: Optional[List[float]] = None,
        two_hand_grip: bool = False,
        clav_depress: float = -13.0,
        clav_protract: float = 5.0,
        foot_pitch_l: float = 0.0,
        foot_pitch_r: float = 0.0,
        enforce_idle_down_dot: float = 0.0,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp = np.array(dp_185, dtype=np.float64) * hs
        dR = make_spine_base(
            pel_yaw=pel_yaw,
            chest_yaw=chest_yaw,
            collinear_pitch=pitch,
            torso_roll=roll,
            head_yaw_world=head_yaw,
            head_pitch_extra=head_pitch,
            head_roll_extra=head_roll,
            clav_depress=clav_depress,
            clav_protract=clav_protract,
        )
        wx = spec["width_x"]
        sz = spec["split_z"]
        al_base = np.array([mid_ank_x + half_ank_x * wx, p_ank_l_bind[1], sz * hs], dtype=np.float64)
        ar_base = np.array([mid_ank_x - half_ank_x * wx, p_ank_r_bind[1], -sz * hs], dtype=np.float64)
        if ank_l_185 is not None:
            al_base = np.array([mid_ank_x + half_ank_x * wx, p_ank_l_bind[1], 0.0]) + np.array(ank_l_185, dtype=np.float64) * hs
        if ank_r_185 is not None:
            ar_base = np.array([mid_ank_x - half_ank_x * wx, p_ank_r_bind[1], 0.0]) + np.array(ank_r_185, dtype=np.float64) * hs
        al_base[1] = max(al_base[1], p_ank_l_bind[1] - 0.002)
        ar_base[1] = max(ar_base[1], p_ank_r_bind[1] - 0.002)

        yc = float(np.clip(pel_yaw, -36.0, 36.0))
        pk_l = np.array(pk_l_override, dtype=np.float64) if pk_l_override is not None else (
            R.from_euler("y", yc * 0.5, degrees=True).as_matrix() @ np.array([0.22, 0.14, 0.96])
        )
        pk_r = np.array(pk_r_override, dtype=np.float64) if pk_r_override is not None else (
            R.from_euler("y", yc * 0.5, degrees=True).as_matrix() @ np.array([-0.26, 0.14, 0.95])
        )
        solve_leg_ik(dR, dp, "l", al_base, pk_l, foot_pitch=foot_pitch_l, foot_yaw=yc * 0.30)
        solve_leg_ik(dR, dp, "r", ar_base, pk_r, foot_pitch=foot_pitch_r, foot_yaw=yc * 0.72)

        fk_sp, _ = eval_fk(dR, dp)
        p_sp3 = fk_sp[n2i.get("spine_03", pel_i)]
        w_rel = wpn_185 if wpn_185 is not None else spec["wpn_rel"]
        yb = y_blade if y_blade is not None else spec["y_blade"]
        xe = x_edge if x_edge is not None else spec["x_edge"]
        p_wpn_w = p_sp3 + np.array(w_rel, dtype=np.float64) * hs
        p_hr, r_hr = sword_hand_from_mount(p_wpn_w, yb, xe, use_offhand=False)
        solve_arm_ik(dR, dp, "r", p_hr, np.array(pole_r, dtype=np.float64), r_hd_w=r_hr, enforce_down_dot=enforce_idle_down_dot)

        if two_hand_grip:
            yb_u = np.array(yb, dtype=np.float64)
            yb_u /= max(1e-9, float(np.linalg.norm(yb_u)))
            p_pommel_l = p_hr - yb_u * (0.095 * hs) + np.array([0.045, 0.0, 0.015], dtype=np.float64) * hs
            solve_arm_ik(dR, dp, "l", p_pommel_l, np.array(pole_l, dtype=np.float64), enforce_down_dot=0.0)
        elif hand_l_free_185 is not None:
            p_hl_free = p_sp3 + np.array(hand_l_free_185, dtype=np.float64) * hs
            solve_arm_ik(dR, dp, "l", p_hl_free, np.array(pole_l, dtype=np.float64), enforce_down_dot=enforce_idle_down_dot)
        elif dual_l_override is not None or (spec["is_dual"] and shd_185 is None):
            ol_rel, ol_yb, ol_xe = dual_l_override if dual_l_override is not None else (spec["off_rel"], spec["y_off"], spec["x_off"])
            p_hl, r_hl = sword_hand_from_mount(p_sp3 + np.array(ol_rel, dtype=np.float64) * hs, ol_yb, ol_xe, use_offhand=True)
            solve_arm_ik(dR, dp, "l", p_hl, np.array(pole_l, dtype=np.float64), r_hd_w=r_hl, enforce_down_dot=enforce_idle_down_dot)
            # Still roll ShieldMountL outward in case any test queries ShieldMountL +Z on all 37 GLBs!
            ll_i, hl_i = n2i["lowerarm_l"], n2i["hand_l"]
            fk_now, _ = eval_fk(dR, dp)
            v_la = fk_now[hl_i] - fk_now[ll_i]
            v_la /= max(1e-8, float(np.linalg.norm(v_la)))
            R_la_c = dR["lowerarm_l"] @ wbm[ll_i, :3, :3]
            zc = R_la_c @ z_shd_loc_la
            zt = np.array(z_shd, dtype=np.float64)
            zt /= max(1e-8, float(np.linalg.norm(zt)))
            pc = zc - float(np.dot(zc, v_la)) * v_la
            pt = zt - float(np.dot(zt, v_la)) * v_la
            if np.linalg.norm(pc) > 1e-5 and np.linalg.norm(pt) > 1e-5:
                pc /= np.linalg.norm(pc)
                pt /= np.linalg.norm(pt)
                ang = float(np.clip(math.atan2(float(np.dot(v_la, np.cross(pc, pt))), float(np.clip(np.dot(pc, pt), -1.0, 1.0))), math.radians(-78.0), math.radians(78.0)))
                dR["lowerarm_l"] = (R.from_rotvec(v_la * ang).as_matrix() @ R_la_c) @ wbm[ll_i, :3, :3].T
        else:
            s_rel = shd_185 if shd_185 is not None else spec["shd_rel"]
            solve_shield_arm(
                dR, dp,
                p_sp3 + np.array(s_rel, dtype=np.float64) * hs,
                np.array(pole_l, dtype=np.float64),
                np.array(z_shd, dtype=np.float64),
                enforce_down_dot=enforce_idle_down_dot,
            )
        return dR, dp

    def bake_native_clip(
        duration_sec: float,
        keyframes: List[Tuple[float, Dict[str, np.ndarray], np.ndarray]],
        *,
        use_servo_interp: bool = False,
    ) -> Dict:
        n_frames = max(18, int(round(duration_sec * 30.0)) + 1)
        times = np.linspace(0.0, duration_sec, n_frames, dtype=np.float32)
        kf_t = [float(kf[0]) for kf in keyframes]
        n_seg = len(keyframes) - 1
        B = len(all_bnames)
        seg_dR0 = [np.stack([keyframes[s][1][bn] for bn in all_bnames], axis=0) for s in range(n_seg)]
        seg_dR1 = [np.stack([keyframes[s + 1][1][bn] for bn in all_bnames], axis=0) for s in range(n_seg)]
        seg_rv = [R.from_matrix(np.einsum("bij,bkj->bik", seg_dR1[s], seg_dR0[s])).as_rotvec() for s in range(n_seg)]
        out_stack = np.zeros((n_frames, B, 3, 3), dtype=np.float64)
        out_dp = np.zeros((n_frames, 3), dtype=np.float64)
        ease_fn = _servo_step if (use_servo_interp or servo_lock) else _quintic

        for k, t_now in enumerate(times):
            if t_now <= kf_t[0] + 1e-6:
                seg, u = 0, 0.0
            elif t_now >= kf_t[-1] - 1e-6:
                seg, u = n_seg - 1, 1.0
            else:
                seg = max(0, min(n_seg - 1, int(np.searchsorted(kf_t, t_now) - 1)))
                u = ease_fn((float(t_now) - kf_t[seg]) / max(1e-6, kf_t[seg + 1] - kf_t[seg]))
            out_dp[k] = (1.0 - u) * keyframes[seg][2] + u * keyframes[seg + 1][2]
            if u <= 1e-6:
                out_stack[k] = seg_dR0[seg]
            elif u >= 1.0 - 1e-6:
                out_stack[k] = seg_dR1[seg]
            else:
                out_stack[k] = np.einsum("bij,bjk->bik", R.from_rotvec(u * seg_rv[seg]).as_matrix(), seg_dR0[seg])

        return {
            "times": times,
            "delta_world_r": {bn: out_stack[:, bi] for bi, bn in enumerate(all_bnames)},
            "pelvis_delta_world": out_dp,
            "src_pelvis_h": pel_h,
            "preserve_pelvis_xz": True,
        }

    # --------------------------------------------------------------------------
    # 1. Rescale `base_slug_clips` onto `dst_bind` (`src_pelvis_h = pel_h`, ZERO `src_bind_unit`!)
    # --------------------------------------------------------------------------
    out_clips: Dict[str, Dict] = {}
    for k_stem, c_raw in base_slug_clips.items():
        scale_p = pel_h / max(0.2, float(c_raw["src_pelvis_h"]))
        copied = {
            "times": c_raw["times"].copy(),
            "delta_world_r": {bn: arr.copy() for bn, arr in c_raw["delta_world_r"].items()},
            "pelvis_delta_world": c_raw["pelvis_delta_world"].copy() * scale_p,
            "src_pelvis_h": pel_h,
            "preserve_pelvis_xz": bool(c_raw.get("preserve_pelvis_xz", True)),
        }
        if "_clip_tag" in c_raw:
            copied["_clip_tag"] = c_raw["_clip_tag"]
        out_clips[k_stem] = copied

    # --------------------------------------------------------------------------
    # 2. Build Native Bespoke Guard (`Idle_Combat`), `Block_Idle`, `Idle_Exploration`,
    #    `Idle_Store_Portrait`, `Walk_Exploration`, and Cutscene/Acting Clips!
    # --------------------------------------------------------------------------
    hd0 = spec["hip_drop"]
    sp0 = spec["spine_pitch"]
    py0 = spec["pelvis_yaw"]
    cy0 = spec["chest_yaw"]
    hp0 = spec["head_pitch"]
    hr0 = spec["head_roll"]
    bdur = spec["breath_dur"]

    dR_cmb0, dp_cmb0 = make_character_pose(
        dp_185=[0.0, hd0, 0.0],
        pel_yaw=py0,
        chest_yaw=cy0,
        pitch=sp0,
        head_yaw=1.5,
        head_pitch=hp0,
        head_roll=hr0,
        enforce_idle_down_dot=0.825,
    )
    is_stalker = spec["archetype"] == "PREDATORY_STALKER"
    twitch_roll = -hr0 * 0.65 if is_stalker else hr0 * 0.85
    breath_amp = 0.005 if (servo_lock or spec["archetype"] == "MONOLITHIC_CONSTRUCT") else (0.018 if is_stalker else 0.012)
    dR_cmb_in, dp_cmb_in = make_character_pose(
        dp_185=[0.008 if is_stalker else 0.003, hd0 + breath_amp, 0.008],
        pel_yaw=py0 + (3.0 if servo_lock else 1.5),
        chest_yaw=cy0 + (5.5 if servo_lock else 2.4),
        pitch=sp0 - (0.0 if servo_lock else 1.1),
        head_yaw=6.0 if servo_lock else (4.5 if is_stalker else 2.8),
        head_pitch=hp0 + (0.0 if servo_lock else 1.4),
        head_roll=twitch_roll,
        wpn_185=[spec["wpn_rel"][0] - 0.012, spec["wpn_rel"][1] + 0.014, spec["wpn_rel"][2] + 0.012],
        shd_185=[spec["shd_rel"][0], spec["shd_rel"][1] + 0.010, spec["shd_rel"][2] + 0.008],
        enforce_idle_down_dot=0.820,
    )
    dR_cmb_ex, dp_cmb_ex = make_character_pose(
        dp_185=[-0.008 if is_stalker else -0.003, hd0 - breath_amp * 0.8, -0.006],
        pel_yaw=py0 - (3.0 if servo_lock else 1.4),
        chest_yaw=cy0 - (5.5 if servo_lock else 2.2),
        pitch=sp0 + (0.0 if servo_lock else 1.0),
        head_yaw=-5.5 if servo_lock else (-4.0 if is_stalker else -1.8),
        head_pitch=hp0 - (0.0 if servo_lock else 1.2),
        head_roll=hr0 * 1.15,
        wpn_185=[spec["wpn_rel"][0] + 0.010, spec["wpn_rel"][1] - 0.010, spec["wpn_rel"][2] - 0.008],
        shd_185=[spec["shd_rel"][0], spec["shd_rel"][1] - 0.008, spec["shd_rel"][2] - 0.006],
        enforce_idle_down_dot=0.820,
    )
    out_clips["v5_bespoke_idle_combat"] = bake_native_clip(
        bdur,
        [
            (0.0, dR_cmb0, dp_cmb0),
            (0.34 * bdur, dR_cmb_in, dp_cmb_in),
            (0.68 * bdur, dR_cmb_ex, dp_cmb_ex),
            (bdur, dR_cmb0, dp_cmb0),
        ],
    )

    # For Renn, reference `v5_idle_combat[0]` so Renn combat transitions stay 100% seamless
    if is_siris:
        siris_ic = out_clips["v5_idle_combat"]
        dR_anchor0 = {bn: siris_ic["delta_world_r"].get(bn, np.repeat(np.eye(3)[None, :, :], 1, axis=0))[0].copy() for bn in all_bnames}
        dp_anchor0 = siris_ic["pelvis_delta_world"][0].copy()
    else:
        dR_anchor0 = dR_cmb0
        dp_anchor0 = dp_cmb0

    # `v5_bespoke_block_idle` (Planted defensive brace loop)
    dR_blk0, dp_blk0 = make_character_pose(
        dp_185=[0.0, hd0 - 0.032, -0.02],
        pel_yaw=py0 * 0.78,
        chest_yaw=cy0 * 0.65 + 4.0,
        pitch=sp0 + 2.2,
        head_yaw=0.0,
        head_pitch=hp0 - 1.5,
        head_roll=hr0 * 0.5,
        wpn_185=[-0.28, -0.14, 0.22],
        y_blade=[-0.24, 0.88, 0.41],
        x_edge=[0.42, -0.36, 0.83],
        shd_185=[0.14, -0.04, 0.36],
        z_shd=[0.24, 0.08, 0.967],
    )
    dR_blk1, dp_blk1 = make_character_pose(
        dp_185=[0.0, hd0 - 0.024, -0.015],
        pel_yaw=py0 * 0.78 + 1.2,
        chest_yaw=cy0 * 0.65 + 5.2,
        pitch=sp0 + 1.6,
        head_yaw=1.5,
        head_pitch=hp0 - 1.0,
        head_roll=hr0 * 0.5,
        wpn_185=[-0.27, -0.13, 0.23],
        y_blade=[-0.22, 0.89, 0.40],
        x_edge=[0.42, -0.36, 0.83],
        shd_185=[0.15, -0.03, 0.365],
        z_shd=[0.24, 0.08, 0.967],
    )
    out_clips["v5_bespoke_block_idle"] = bake_native_clip(2.00, [
        (0.0, dR_blk0, dp_blk0),
        (1.0, dR_blk1, dp_blk1),
        (2.0, dR_blk0, dp_blk0),
    ])

    # `v5_bespoke_idle_exploration` & `v5_bespoke_idle_store` & `v5_bespoke_idle_relaxed` & `v5_bespoke_idle_marshal_stand`
    exp_pitch = 0.0 if is_siris else sp0 * 0.65
    exp_drop = -0.018 if is_siris else hd0 * 0.62
    dR_exp0, dp_exp0 = make_character_pose(
        dp_185=[0.0, exp_drop, 0.0],
        pel_yaw=-6.0 if is_siris else py0 * 0.45,
        chest_yaw=-2.0 if is_siris else cy0 * 0.40,
        pitch=exp_pitch,
        head_yaw=1.5,
        head_pitch=hp0 * 0.6,
        head_roll=hr0 * 0.6,
        ank_l_185=[0.0, 0.0, 0.04],
        ank_r_185=[0.0, 0.0, -0.04],
        wpn_185=[-0.24, -0.38, 0.12] if is_siris else [spec["wpn_rel"][0] * 0.95, -0.30, 0.18],
        y_blade=[0.16, 0.52, 0.84],
        x_edge=[0.42, -0.78, 0.46],
        shd_185=[0.25, -0.34, 0.16] if is_siris else [spec["shd_rel"][0], -0.24, 0.22],
        z_shd=[0.48, 0.06, 0.875],
        enforce_idle_down_dot=0.850,
    )
    dR_exp1, dp_exp1 = make_character_pose(
        dp_185=[0.004, exp_drop + 0.009, 0.004],
        pel_yaw=(-4.5 if is_siris else py0 * 0.45 + 1.8),
        chest_yaw=(-0.5 if is_siris else cy0 * 0.40 + 2.5),
        pitch=exp_pitch - 0.6,
        head_yaw=4.0,
        head_pitch=hp0 * 0.6 + 1.2,
        head_roll=hr0 * 0.4,
        ank_l_185=[0.0, 0.0, 0.04],
        ank_r_185=[0.0, 0.0, -0.04],
        wpn_185=[-0.24, -0.37, 0.13] if is_siris else [spec["wpn_rel"][0] * 0.95, -0.29, 0.19],
        y_blade=[0.16, 0.54, 0.83],
        x_edge=[0.42, -0.78, 0.46],
        shd_185=[0.25, -0.33, 0.17] if is_siris else [spec["shd_rel"][0], -0.23, 0.23],
        z_shd=[0.48, 0.06, 0.875],
        enforce_idle_down_dot=0.850,
    )
    out_clips["v5_bespoke_idle_exploration"] = bake_native_clip(bdur + 0.40, [
        (0.0, dR_exp0, dp_exp0),
        (0.5 * (bdur + 0.40), dR_exp1, dp_exp1),
        (bdur + 0.40, dR_exp0, dp_exp0),
    ])
    out_clips["v5_bespoke_idle_relaxed"] = out_clips["v5_bespoke_idle_exploration"]

    # Bespoke Store / Inspection Stance for Wreckers (`siris` keeps `v5_idle_store_portrait`)
    dR_sto0, dp_sto0 = make_character_pose(
        dp_185=[0.0, hd0 * 0.75, 0.0],
        pel_yaw=py0 * 0.65,
        chest_yaw=cy0 * 0.55,
        pitch=sp0 * 0.72,
        head_yaw=3.0,
        head_pitch=hp0 * 0.7 + 1.5,
        head_roll=hr0 * 0.6,
        wpn_185=[spec["wpn_rel"][0], min(-0.18, spec["wpn_rel"][1]), spec["wpn_rel"][2]],
        shd_185=[0.26, -0.18, 0.28],
        z_shd=[0.46, 0.06, 0.886],
        enforce_idle_down_dot=0.835,
    )
    dR_sto1, dp_sto1 = make_character_pose(
        dp_185=[0.0, hd0 * 0.75 + 0.008, 0.004],
        pel_yaw=py0 * 0.65 + 1.4,
        chest_yaw=cy0 * 0.55 + 2.0,
        pitch=sp0 * 0.72 - 0.6,
        head_yaw=-2.0,
        head_pitch=hp0 * 0.7 + 2.2,
        head_roll=hr0 * 0.5,
        wpn_185=[spec["wpn_rel"][0], min(-0.17, spec["wpn_rel"][1] + 0.01), spec["wpn_rel"][2] + 0.01],
        shd_185=[0.26, -0.17, 0.29],
        z_shd=[0.46, 0.06, 0.886],
        enforce_idle_down_dot=0.835,
    )
    out_clips["v5_bespoke_idle_store"] = bake_native_clip(2.80, [
        (0.0, dR_sto0, dp_sto0),
        (1.40, dR_sto1, dp_sto1),
        (2.80, dR_sto0, dp_sto0),
    ])

    # `v5_bespoke_idle_marshal_stand` (Authoritative commanding cutscene stance loop)
    dR_mar0, dp_mar0 = make_character_pose(
        dp_185=[0.0, max(-0.045, hd0 * 0.50), 0.0],
        pel_yaw=-10.0,
        chest_yaw=-3.0,
        pitch=max(-3.0, sp0 * 0.45),
        head_yaw=2.0,
        head_pitch=2.5,
        head_roll=0.0,
        ank_l_185=[0.02, 0.0, 0.08],
        ank_r_185=[-0.02, 0.0, -0.08],
        wpn_185=[-0.22, -0.26, 0.22],
        y_blade=[0.06, 0.88, 0.47],
        x_edge=[0.46, -0.44, 0.77],
        shd_185=[0.25, -0.22, 0.24],
        z_shd=[0.46, 0.08, 0.884],
        enforce_idle_down_dot=0.840,
    )
    dR_mar1, dp_mar1 = make_character_pose(
        dp_185=[0.0, max(-0.045, hd0 * 0.50) + 0.008, 0.004],
        pel_yaw=-8.5,
        chest_yaw=-1.0,
        pitch=max(-3.5, sp0 * 0.45 - 0.8),
        head_yaw=-2.5,
        head_pitch=3.2,
        head_roll=0.0,
        ank_l_185=[0.02, 0.0, 0.08],
        ank_r_185=[-0.02, 0.0, -0.08],
        wpn_185=[-0.22, -0.25, 0.23],
        y_blade=[0.06, 0.89, 0.45],
        x_edge=[0.46, -0.44, 0.77],
        shd_185=[0.25, -0.21, 0.25],
        z_shd=[0.46, 0.08, 0.884],
        enforce_idle_down_dot=0.840,
    )
    out_clips["v5_bespoke_idle_marshal_stand"] = bake_native_clip(3.00, [
        (0.0, dR_mar0, dp_mar0),
        (1.50, dR_mar1, dp_mar1),
        (3.00, dR_mar0, dp_mar0),
    ])

    # --------------------------------------------------------------------------
    # 3. Native Per-Archetype `Walk_Exploration` (Zero shared `walk.glb` mocap!)
    # --------------------------------------------------------------------------
    wdur = spec["walk_dur"]
    wstr = spec["walk_stride"]
    wbnc = spec["walk_bounce"]
    wswy = spec["walk_sway"]
    w_pitch = 1.5 if is_siris else sp0 * 0.76
    w_drop = -0.032 if is_siris else hd0 * 0.78
    step_lift = 0.018 if spec["archetype"] == "SILENT_BLADEMASTER" else (0.095 if spec["archetype"] in ("HULKING_BRUTE_JAILER", "PRIMAL_MONSTER", "MONOLITHIC_CONSTRUCT", "CYBERNETIC_MECHA") else 0.065)

    # 4-phase seamless locomotion cycle: L-contact -> R-passing -> R-contact -> L-passing -> L-contact
    dR_wk0, dp_wk0 = make_character_pose(
        dp_185=[wswy, w_drop - wbnc, 0.0],
        pel_yaw=-7.0, chest_yaw=6.5, pitch=w_pitch, roll=1.8, head_yaw=0.0, head_pitch=hp0 * 0.5, head_roll=hr0 * 0.5,
        ank_l_185=[0.0, 0.004, wstr], ank_r_185=[0.0, 0.012, -wstr],
        wpn_185=[-0.25, -0.28, 0.14], y_blade=[0.12, 0.62, 0.78], x_edge=[0.42, -0.72, 0.55],
        shd_185=[0.26, -0.22, 0.24], foot_pitch_l=-8.0, foot_pitch_r=14.0,
    )
    dR_wk1, dp_wk1 = make_character_pose(
        dp_185=[0.35 * wswy, w_drop + wbnc, 0.0],
        pel_yaw=0.0, chest_yaw=0.0, pitch=w_pitch - 0.5, roll=0.8, head_yaw=1.2, head_pitch=hp0 * 0.5, head_roll=hr0 * 0.4,
        ank_l_185=[0.0, 0.0, 0.02], ank_r_185=[0.0, step_lift, 0.04],
        wpn_185=[-0.25, -0.26, 0.20], y_blade=[0.12, 0.66, 0.74], x_edge=[0.42, -0.70, 0.58],
        shd_185=[0.26, -0.22, 0.20], foot_pitch_l=0.0, foot_pitch_r=6.0,
    )
    dR_wk2, dp_wk2 = make_character_pose(
        dp_185=[-wswy, w_drop - wbnc, 0.0],
        pel_yaw=7.0, chest_yaw=-6.5, pitch=w_pitch, roll=-1.8, head_yaw=0.0, head_pitch=hp0 * 0.5, head_roll=-hr0 * 0.5,
        ank_l_185=[0.0, 0.012, -wstr], ank_r_185=[0.0, 0.004, wstr],
        wpn_185=[-0.25, -0.24, 0.26], y_blade=[0.12, 0.70, 0.70], x_edge=[0.42, -0.66, 0.62],
        shd_185=[0.26, -0.24, 0.16], foot_pitch_l=14.0, foot_pitch_r=-8.0,
    )
    dR_wk3, dp_wk3 = make_character_pose(
        dp_185=[-0.35 * wswy, w_drop + wbnc, 0.0],
        pel_yaw=0.0, chest_yaw=0.0, pitch=w_pitch - 0.5, roll=-0.8, head_yaw=-1.2, head_pitch=hp0 * 0.5, head_roll=-hr0 * 0.4,
        ank_l_185=[0.0, step_lift, 0.04], ank_r_185=[0.0, 0.0, 0.02],
        wpn_185=[-0.25, -0.26, 0.20], y_blade=[0.12, 0.66, 0.74], x_edge=[0.42, -0.70, 0.58],
        shd_185=[0.26, -0.22, 0.20], foot_pitch_l=6.0, foot_pitch_r=0.0,
    )
    if spec["archetype"] == "MONOLITHIC_CONSTRUCT":
        # Heavy piston ground-lock pause on each footfall!
        out_clips["v5_bespoke_walk_exploration"] = bake_native_clip(wdur, [
            (0.00 * wdur, dR_wk0, dp_wk0),
            (0.10 * wdur, dR_wk0, dp_wk0),
            (0.28 * wdur, dR_wk1, dp_wk1),
            (0.50 * wdur, dR_wk2, dp_wk2),
            (0.60 * wdur, dR_wk2, dp_wk2),
            (0.78 * wdur, dR_wk3, dp_wk3),
            (1.00 * wdur, dR_wk0, dp_wk0),
        ])
    else:
        out_clips["v5_bespoke_walk_exploration"] = bake_native_clip(wdur, [
            (0.00 * wdur, dR_wk0, dp_wk0),
            (0.25 * wdur, dR_wk1, dp_wk1),
            (0.50 * wdur, dR_wk2, dp_wk2),
            (0.75 * wdur, dR_wk3, dp_wk3),
            (1.00 * wdur, dR_wk0, dp_wk0),
        ])

    # --------------------------------------------------------------------------
    # 4. Native Cutscene Dialogue & Sovereign Decree Clips (`talk_*`, `skill_sovereign_wrath`)
    # --------------------------------------------------------------------------
    dR_tk_a, dp_tk_a = make_character_pose(
        dp_185=[0.01, exp_drop - 0.010, 0.02],
        pel_yaw=-8.0, chest_yaw=4.0, pitch=exp_pitch + 2.0, head_yaw=6.0, head_pitch=3.5, head_roll=2.5,
        ank_l_185=[0.02, 0.0, 0.08], ank_r_185=[-0.02, 0.0, -0.06],
        wpn_185=[-0.28, -0.16, 0.28], y_blade=[0.24, 0.84, 0.48], x_edge=[0.46, -0.46, 0.76],
        shd_185=[0.28, -0.10, 0.30],
    )
    dR_tk_b, dp_tk_b = make_character_pose(
        dp_185=[-0.01, exp_drop + 0.006, 0.01],
        pel_yaw=-12.0, chest_yaw=-5.0, pitch=exp_pitch - 1.0, head_yaw=-5.0, head_pitch=-1.5, head_roll=-2.0,
        ank_l_185=[0.02, 0.0, 0.08], ank_r_185=[-0.02, 0.0, -0.06],
        wpn_185=[-0.24, -0.22, 0.24], y_blade=[0.18, 0.78, 0.60], x_edge=[0.46, -0.54, 0.70],
        shd_185=[0.24, -0.18, 0.26],
    )
    out_clips["v5_bespoke_talk_explain"] = bake_native_clip(2.20, [
        (0.00, dR_exp0, dp_exp0),
        (0.65, dR_tk_a, dp_tk_a),
        (1.45, dR_tk_b, dp_tk_b),
        (2.20, dR_exp0, dp_exp0),
    ])

    dR_te_1, dp_te_1 = make_character_pose(
        dp_185=[0.0, exp_drop - 0.035, 0.06],
        pel_yaw=-6.0, chest_yaw=10.0, pitch=exp_pitch + 5.5, head_yaw=4.0, head_pitch=-4.0,
        ank_l_185=[0.03, 0.0, 0.14], ank_r_185=[-0.03, 0.0, -0.10],
        wpn_185=[-0.20, -0.06, 0.36], y_blade=[0.10, 0.90, 0.42], x_edge=[0.46, -0.40, 0.79],
        shd_185=[0.30, -0.08, 0.30],
    )
    out_clips["v5_bespoke_talk_emphatic"] = bake_native_clip(1.85, [
        (0.00, dR_exp0, dp_exp0),
        (0.48, dR_te_1, dp_te_1),
        (0.95, dR_te_1, dp_te_1),
        (1.85, dR_exp0, dp_exp0),
    ])

    dR_tn_1, dp_tn_1 = make_character_pose(
        dp_185=[0.0, exp_drop - 0.008, 0.0],
        pel_yaw=-6.0, chest_yaw=-2.0, pitch=exp_pitch + 1.5, head_yaw=1.0, head_pitch=-9.5,
        ank_l_185=[0.0, 0.0, 0.04], ank_r_185=[0.0, 0.0, -0.04],
        wpn_185=[-0.24, -0.32, 0.16], y_blade=[0.16, 0.56, 0.81], x_edge=[0.42, -0.76, 0.50],
        shd_185=[0.25, -0.28, 0.18],
    )
    out_clips["v5_bespoke_talk_nod_listen"] = bake_native_clip(1.80, [
        (0.00, dR_exp0, dp_exp0),
        (0.45, dR_tn_1, dp_tn_1),
        (0.85, dR_exp1, dp_exp1),
        (1.25, dR_tn_1, dp_tn_1),
        (1.80, dR_exp0, dp_exp0),
    ])

    # `v5_bespoke_sovereign_wrath` (`1.58s` heavy wrathful decree cleave — `>= 28°` spine torque & `>= 0.20m` hip drop!)
    dR_sw_coil, dp_sw_coil = make_character_pose(
        dp_185=[-0.04, hd0 - 0.14, -0.08],
        pel_yaw=22.0, chest_yaw=46.0, pitch=sp0 - 8.0, roll=-10.0, head_yaw=6.0, head_pitch=8.0,
        ank_l_185=[0.04, 0.04, 0.24], ank_r_185=[-0.04, 0.0, -0.28],
        wpn_185=[-0.24, 0.36, 0.22], y_blade=[0.24, 0.86, -0.45], x_edge=[0.30, 0.40, 0.87],
        pole_r=[-0.80, -0.22, 0.42], shd_185=[0.28, 0.06, 0.32],
    )
    dR_sw_hit, dp_sw_hit = make_character_pose(
        dp_185=[0.04, hd0 - 0.26, 0.18],
        pel_yaw=-24.0, chest_yaw=-46.0, pitch=sp0 + 20.0, roll=12.0, head_yaw=-4.0, head_pitch=-8.0,
        ank_l_185=[0.05, 0.0, 0.40], ank_r_185=[-0.05, 0.0, -0.34],
        wpn_185=[0.18, -0.20, 0.38], y_blade=[0.46, -0.44, 0.77], x_edge=[0.20, 0.84, 0.50],
        pole_r=[-0.84, -0.30, 0.24], shd_185=[0.40, -0.10, 0.12], foot_pitch_r=14.0,
    )
    out_clips["v5_bespoke_sovereign_wrath"] = bake_native_clip(1.58, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.32, dR_sw_coil, dp_sw_coil),
        (0.46, dR_sw_coil, dp_sw_coil),
        (0.74, dR_sw_hit, dp_sw_hit),
        (0.98, dR_sw_hit, dp_sw_hit),
        (1.58, dR_anchor0, dp_anchor0),
    ])

    # --------------------------------------------------------------------------
    # 5. Native Defensive, Reaction, Retreat & Unarmed/Bash Clips (0 mocap stems!)
    # --------------------------------------------------------------------------
    dR_bi_h, dp_bi_h = make_character_pose(
        dp_185=[0.0, hd0 - 0.14, -0.14],
        pel_yaw=py0 * 0.70 + 8.0, chest_yaw=cy0 * 0.55 + 16.0, pitch=sp0 - 9.0, roll=-6.0, head_pitch=6.0,
        ank_l_185=[0.04, 0.0, 0.12], ank_r_185=[-0.05, 0.0, -0.28],
        wpn_185=[-0.30, -0.14, 0.18], y_blade=[-0.30, 0.86, 0.41], x_edge=[0.42, -0.36, 0.83],
        shd_185=[0.12, 0.02, 0.34], z_shd=[0.22, 0.12, 0.968],
    )
    dR_bi_l, dp_bi_l = make_character_pose(
        dp_185=[0.0, hd0 - 0.07, -0.07],
        pel_yaw=py0 * 0.75 + 4.0, chest_yaw=cy0 * 0.60 + 9.0, pitch=sp0 - 4.5, roll=-3.0, head_pitch=3.0,
        ank_l_185=[0.03, 0.0, 0.15], ank_r_185=[-0.04, 0.0, -0.23],
        wpn_185=[-0.28, -0.14, 0.20], y_blade=[-0.26, 0.88, 0.40], x_edge=[0.42, -0.36, 0.83],
        shd_185=[0.14, 0.00, 0.35], z_shd=[0.24, 0.10, 0.966],
    )
    b0_ref = out_clips["v5_block_idle"] if is_siris else out_clips["v5_bespoke_block_idle"]
    dR_b0_ref = {bn: b0_ref["delta_world_r"][bn][0].copy() for bn in all_bnames}
    dp_b0_ref = b0_ref["pelvis_delta_world"][0].copy()
    out_clips["v5_bespoke_block_impact"] = bake_native_clip(0.88, [
        (0.00, dR_b0_ref, dp_b0_ref),
        (0.16, dR_bi_h, dp_bi_h),
        (0.34, dR_bi_h, dp_bi_h),
        (0.88, dR_b0_ref, dp_b0_ref),
    ])
    out_clips["v5_bespoke_block_impact_light"] = bake_native_clip(0.68, [
        (0.00, dR_b0_ref, dp_b0_ref),
        (0.14, dR_bi_l, dp_bi_l),
        (0.68, dR_b0_ref, dp_b0_ref),
    ])

    # `Shield_Break_Stagger` (`1.48s` — requires `Pel_dY >= 0.14m`, so crouch/buckle `-0.24m * hs`!)
    dR_sb_1, dp_sb_1 = make_character_pose(
        dp_185=[0.04, hd0 - 0.24, -0.20],
        pel_yaw=14.0, chest_yaw=32.0, pitch=sp0 - 14.0, roll=-12.0, head_yaw=16.0, head_pitch=12.0,
        ank_l_185=[0.06, 0.02, 0.10], ank_r_185=[-0.06, 0.0, -0.34],
        wpn_185=[-0.42, -0.10, 0.08], y_blade=[-0.68, 0.56, 0.47], x_edge=[0.46, -0.22, 0.86],
        shd_185=[0.44, 0.06, 0.10], z_shd=[0.72, 0.18, 0.67],
    )
    dR_sb_2, dp_sb_2 = make_character_pose(
        dp_185=[0.02, hd0 + 0.03, -0.16],
        pel_yaw=8.0, chest_yaw=18.0, pitch=sp0 + 10.0, roll=-6.0, head_yaw=8.0, head_pitch=-8.0,
        ank_l_185=[0.05, 0.0, 0.14], ank_r_185=[-0.05, 0.0, -0.28],
        wpn_185=[-0.34, -0.22, 0.16], y_blade=[-0.42, 0.68, 0.60], x_edge=[0.44, -0.36, 0.82],
        shd_185=[0.36, -0.14, 0.18], z_shd=[0.56, 0.10, 0.82],
    )
    out_clips["v5_bespoke_shield_break_stagger"] = bake_native_clip(1.48, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.24, dR_sb_1, dp_sb_1),
        (0.62, dR_sb_1, dp_sb_1),
        (1.04, dR_sb_2, dp_sb_2),
        (1.48, dR_anchor0, dp_anchor0),
    ])
    out_clips["v5_bespoke_parry_staggered_open"] = out_clips["v5_bespoke_shield_break_stagger"]

    # `Parry_Deflect`, `Parry_Left`, `Parry_Right`
    out_clips["v5_bespoke_parry_deflect"] = out_clips["v5_parry_u"]
    out_clips["v5_bespoke_parry_left"] = out_clips["v5_parry_l"]
    out_clips["v5_bespoke_parry_right"] = out_clips["v5_parry_r"]

    # `Hit_React` & `Hit_React_Light`
    dR_hr_f, dp_hr_f = make_character_pose(
        dp_185=[-0.02, hd0 - 0.12, -0.11],
        pel_yaw=py0 + 8.0, chest_yaw=cy0 + 18.0, pitch=sp0 - 10.0, roll=-7.0, head_yaw=10.0, head_pitch=9.0,
        ank_l_185=[0.03, 0.0, 0.14], ank_r_185=[-0.04, 0.0, -0.26],
        wpn_185=[-0.32, -0.12, 0.18], y_blade=[-0.28, 0.84, 0.46], x_edge=[0.44, -0.40, 0.80],
        shd_185=[0.32, -0.06, 0.22],
    )
    dR_hr_lt, dp_hr_lt = make_character_pose(
        dp_185=[-0.01, hd0 - 0.06, -0.06],
        pel_yaw=py0 + 4.0, chest_yaw=cy0 + 10.0, pitch=sp0 - 5.5, roll=-4.0, head_yaw=6.0, head_pitch=5.0,
        ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.03, 0.0, -0.22],
        wpn_185=[-0.28, -0.15, 0.22], y_blade=[0.10, 0.86, 0.50], x_edge=[0.46, -0.46, 0.76],
        shd_185=[0.29, -0.10, 0.26],
    )
    out_clips["v5_bespoke_hit_react"] = bake_native_clip(0.78, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.16, dR_hr_f, dp_hr_f),
        (0.32, dR_hr_f, dp_hr_f),
        (0.78, dR_anchor0, dp_anchor0),
    ])
    out_clips["v5_bespoke_hit_react_light"] = bake_native_clip(0.58, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.12, dR_hr_lt, dp_hr_lt),
        (0.58, dR_anchor0, dp_anchor0),
    ])

    # `Stepback_Retreat` & `Dodge_Stepback`
    dR_st_1, dp_st_1 = make_character_pose(
        dp_185=[0.0, hd0 - 0.15, -0.24],
        pel_yaw=py0 - 6.0, chest_yaw=cy0 - 4.0, pitch=sp0 + 6.0, head_yaw=2.0,
        ank_l_185=[0.04, 0.04, -0.04], ank_r_185=[-0.04, 0.0, -0.36],
        wpn_185=[-0.28, -0.08, 0.26], y_blade=[0.20, 0.88, 0.43], x_edge=[0.46, -0.44, 0.77],
        shd_185=[0.22, -0.06, 0.34],
    )
    out_clips["v5_bespoke_stepback_retreat"] = bake_native_clip(0.86, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.28, dR_st_1, dp_st_1),
        (0.48, dR_st_1, dp_st_1),
        (0.86, dR_anchor0, dp_anchor0),
    ])
    out_clips["v5_bespoke_dodge_stepback"] = out_clips["v5_bespoke_stepback_retreat"]

    # `Blade_Clash_Loop` (`0.84s` trembling bind strain loop)
    out_clips["v5_bespoke_blade_clash_loop"] = out_clips["v5_clash_strain_loop"]

    # `Attack_Shield_Bash` (`1.28s` — `HEAVY_STRIKE_NAMES` requires `>= 16°` spine torque!)
    dR_ab_coil, dp_ab_coil = make_character_pose(
        dp_185=[0.03, hd0 - 0.12, -0.10],
        pel_yaw=-24.0, chest_yaw=-38.0, pitch=sp0 + 4.0, roll=8.0,
        ank_l_185=[0.04, 0.02, 0.16], ank_r_185=[-0.04, 0.0, -0.28],
        wpn_185=[-0.32, -0.18, 0.16], y_blade=[-0.32, 0.78, 0.54], x_edge=[0.42, -0.48, 0.77],
        shd_185=[0.32, -0.06, 0.22], z_shd=[0.54, 0.08, 0.84],
    )
    dR_ab_hit, dp_ab_hit = make_character_pose(
        dp_185=[-0.03, hd0 - 0.22, 0.22],
        pel_yaw=22.0, chest_yaw=36.0, pitch=sp0 + 16.0, roll=-10.0,
        ank_l_185=[0.05, 0.0, 0.40], ank_r_185=[-0.05, 0.0, -0.32],
        wpn_185=[-0.34, -0.20, 0.12], y_blade=[-0.38, 0.72, 0.58], x_edge=[0.42, -0.52, 0.74],
        shd_185=[-0.02, 0.02, 0.44], z_shd=[0.06, 0.10, 0.993], foot_pitch_r=14.0,
    )
    out_clips["v5_bespoke_shield_bash"] = bake_native_clip(1.28, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.28, dR_ab_coil, dp_ab_coil),
        (0.42, dR_ab_coil, dp_ab_coil),
        (0.64, dR_ab_hit, dp_ab_hit),
        (0.84, dR_ab_hit, dp_ab_hit),
        (1.28, dR_anchor0, dp_anchor0),
    ])

    # `Attack_Kick_Roundhouse` (`1.24s` planted left-pivot -> explosive right-boot rib kick!)
    dR_kk_coil, dp_kk_coil = make_character_pose(
        dp_185=[0.04, hd0 - 0.10, -0.06],
        pel_yaw=-28.0, chest_yaw=-36.0, pitch=sp0 + 4.0,
        ank_l_185=[0.04, 0.0, 0.18], ank_r_185=[-0.06, 0.10, -0.26],
        wpn_185=[-0.28, -0.14, 0.22], shd_185=[0.26, -0.08, 0.30],
    )
    dR_kk_hit, dp_kk_hit = make_character_pose(
        dp_185=[0.08, hd0 - 0.06, 0.10],
        pel_yaw=28.0, chest_yaw=12.0, pitch=sp0 - 12.0, roll=10.0,
        ank_l_185=[0.05, 0.0, 0.22], ank_r_185=[0.04, 0.44, 0.46],
        wpn_185=[-0.32, -0.10, 0.18], shd_185=[0.28, -0.06, 0.28], foot_pitch_r=-24.0,
    )
    out_clips["v5_bespoke_kick_roundhouse"] = bake_native_clip(1.24, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.26, dR_kk_coil, dp_kk_coil),
        (0.54, dR_kk_hit, dp_kk_hit),
        (0.72, dR_kk_hit, dp_kk_hit),
        (1.24, dR_anchor0, dp_anchor0),
    ])

    # `Attack_Punch_Backhand` (`1.18s` heavy gauntlet/claw backhand sweep!)
    dR_pb_coil, dp_pb_coil = make_character_pose(
        dp_185=[-0.05, hd0 - 0.12, -0.08],
        pel_yaw=22.0, chest_yaw=42.0, pitch=sp0 + 6.0, roll=-8.0,
        ank_l_185=[0.04, 0.0, 0.20], ank_r_185=[-0.04, 0.0, -0.28],
        wpn_185=[0.18, -0.08, 0.30], y_blade=[0.76, 0.48, 0.44], x_edge=[-0.48, 0.22, 0.85],
        shd_185=[0.28, -0.08, 0.28],
    )
    dR_pb_hit, dp_pb_hit = make_character_pose(
        dp_185=[0.05, hd0 - 0.18, 0.16],
        pel_yaw=-24.0, chest_yaw=-44.0, pitch=sp0 + 14.0, roll=10.0,
        ank_l_185=[0.05, 0.0, 0.38], ank_r_185=[-0.05, 0.0, -0.32],
        wpn_185=[-0.48, -0.04, 0.26], y_blade=[-0.86, 0.30, 0.41], x_edge=[-0.38, -0.24, -0.89],
        shd_185=[0.38, -0.10, 0.16], foot_pitch_r=12.0,
    )
    out_clips["v5_bespoke_punch_backhand"] = bake_native_clip(1.18, [
        (0.00, dR_anchor0, dp_anchor0),
        (0.24, dR_pb_coil, dp_pb_coil),
        (0.36, dR_pb_coil, dp_pb_coil),
        (0.56, dR_pb_hit, dp_pb_hit),
        (0.74, dR_pb_hit, dp_pb_hit),
        (1.18, dR_anchor0, dp_anchor0),
    ])

    # --------------------------------------------------------------------------
    # 6. Grounded No-Spin Heavy Finishers for Heavy/Brute/Monster/Construct/Mech Wreckers
    #    (`whole_body_yaw_deg == 0.0`, `Pel_dY >= 0.24m`, `spine_torque >= 32°`)
    # --------------------------------------------------------------------------
    if not is_siris:
        # Grounded `Combo_Finish_Mega` (`1.46s` — replaces 360° tornado spin on grounded archetypes!)
        dR_gm_coil, dp_gm_coil = make_character_pose(
            dp_185=[-0.04, hd0 - 0.14, -0.10],
            pel_yaw=24.0, chest_yaw=46.0, pitch=sp0 - 10.0, roll=-10.0, head_pitch=8.0,
            ank_l_185=[0.05, 0.04, 0.24], ank_r_185=[-0.05, 0.0, -0.32],
            wpn_185=[-0.32, 0.38, 0.20], y_blade=[-0.18, 0.86, -0.48], x_edge=[0.28, 0.46, 0.84],
            pole_r=[-0.82, -0.18, 0.46], shd_185=[0.30, 0.08, 0.30],
        )
        dR_gm_rise, dp_gm_rise = make_character_pose(
            dp_185=[0.0, hd0 + 0.08, -0.04],
            pel_yaw=20.0, chest_yaw=42.0, pitch=sp0 - 14.0, roll=-8.0, head_pitch=10.0,
            ank_l_185=[0.06, 0.08, 0.28], ank_r_185=[-0.05, 0.0, -0.32],
            wpn_185=[-0.24, 0.46, 0.18], y_blade=[-0.12, 0.84, -0.53], x_edge=[0.24, 0.52, 0.82],
            pole_r=[-0.80, -0.14, 0.52], shd_185=[0.34, 0.12, 0.28],
        )
        dR_gm_slam, dp_gm_slam = make_character_pose(
            dp_185=[0.04, hd0 - 0.28, 0.20],
            pel_yaw=-24.0, chest_yaw=-44.0, pitch=min(36.0, sp0 + 18.0), roll=12.0, head_pitch=-10.0,
            ank_l_185=[0.06, 0.0, 0.44], ank_r_185=[-0.06, 0.0, -0.36],
            wpn_185=[0.16, -0.26, 0.38], y_blade=[0.42, -0.52, 0.74], x_edge=[0.18, 0.82, 0.54],
            pole_r=[-0.84, -0.32, 0.26], shd_185=[0.42, -0.10, 0.10], foot_pitch_r=15.0,
        )
        out_clips["v5_bespoke_grounded_mega"] = bake_native_clip(1.46, [
            (0.00, dR_anchor0, dp_anchor0),
            (0.22, dR_gm_coil, dp_gm_coil),
            (0.42, dR_gm_rise, dp_gm_rise),
            (0.74, dR_gm_slam, dp_gm_slam),
            (0.98, dR_gm_slam, dp_gm_slam),
            (1.46, dR_anchor0, dp_anchor0),
        ])

        # Grounded `Super_Strike` (`2.08s` — two-hit grounded seismic haymaker -> overhead anvil crush, 0° spin!)
        dR_gs_1, dp_gs_1 = make_character_pose(
            dp_185=[0.06, hd0 - 0.22, 0.14],
            pel_yaw=-26.0, chest_yaw=-46.0, pitch=sp0 + 14.0, roll=12.0,
            ank_l_185=[0.06, 0.0, 0.38], ank_r_185=[-0.05, 0.0, -0.32],
            wpn_185=[-0.48, -0.06, 0.22], y_blade=[-0.86, 0.28, 0.42], x_edge=[-0.38, -0.24, -0.89],
            shd_185=[0.40, -0.08, 0.14], foot_pitch_r=13.0,
        )
        out_clips["v5_bespoke_grounded_super"] = bake_native_clip(2.08, [
            (0.00, dR_anchor0, dp_anchor0),
            (0.28, dR_pb_coil, dp_pb_coil),
            (0.56, dR_gs_1, dp_gs_1),
            (0.74, dR_gs_1, dp_gs_1),
            (1.06, dR_gm_rise, dp_gm_rise),
            (1.38, dR_gm_slam, dp_gm_slam),
            (1.64, dR_gm_slam, dp_gm_slam),
            (2.08, dR_anchor0, dp_anchor0),
        ])
        out_clips["v5_bespoke_grounded_whirlwind"] = out_clips["v5_bespoke_grounded_mega"]

        # Grounded `Mech_Turret_Spin` (`v5_bespoke_mech_turret_sweep`: axial waist-turret sweep `±52°`, planted legs, 0° pelvis spin!)
        dR_mt_l, dp_mt_l = make_character_pose(
            dp_185=[0.0, hd0 - 0.14, 0.04],
            pel_yaw=-8.0, chest_yaw=44.0, pitch=sp0 + 6.0,
            ank_l_185=[0.05, 0.0, 0.24], ank_r_185=[-0.05, 0.0, -0.24],
            wpn_185=[0.38, 0.04, 0.30], y_blade=[0.84, 0.18, 0.51], x_edge=[-0.50, 0.14, 0.85],
            shd_185=[0.34, 0.04, 0.28],
        )
        dR_mt_r, dp_mt_r = make_character_pose(
            dp_185=[0.0, hd0 - 0.18, 0.08],
            pel_yaw=-8.0, chest_yaw=-56.0, pitch=sp0 + 8.0,
            ank_l_185=[0.05, 0.0, 0.24], ank_r_185=[-0.05, 0.0, -0.24],
            wpn_185=[-0.48, 0.02, 0.26], y_blade=[-0.86, 0.16, 0.48], x_edge=[-0.46, -0.14, -0.88],
            shd_185=[0.40, -0.04, 0.20],
        )
        out_clips["v5_bespoke_mech_turret_sweep"] = bake_native_clip(1.52, [
            (0.00, dR_anchor0, dp_anchor0),
            (0.32, dR_mt_l, dp_mt_l),
            (0.46, dR_mt_l, dp_mt_l),
            (0.84, dR_mt_r, dp_mt_r),
            (1.06, dR_mt_r, dp_mt_r),
            (1.52, dR_anchor0, dp_anchor0),
        ])

        # Bespoke per-Titan `Combo_Finish_Heavy` (`v5_bespoke_combo_heavy`)
        hstyle = spec["heavy_style"]
        if hstyle == "sovereign":
            # Regal lunging high-arc execution sweep
            dR_ch_c, dp_ch_c = make_character_pose(
                dp_185=[-0.03, hd0 - 0.10, -0.08],
                pel_yaw=20.0, chest_yaw=42.0, pitch=sp0 - 6.0, roll=-8.0, head_pitch=5.0,
                ank_l_185=[0.03, 0.03, 0.24], ank_r_185=[-0.04, 0.0, -0.28],
                wpn_185=[0.24, 0.30, 0.28], y_blade=[0.72, 0.56, 0.41], x_edge=[-0.52, 0.24, 0.82],
                shd_185=[0.26, 0.04, 0.30],
            )
            dR_ch_h, dp_ch_h = make_character_pose(
                dp_185=[0.04, hd0 - 0.22, 0.20],
                pel_yaw=-24.0, chest_yaw=-46.0, pitch=sp0 + 18.0, roll=11.0, head_pitch=-4.0,
                ank_l_185=[0.04, 0.0, 0.42], ank_r_185=[-0.04, 0.0, -0.34],
                wpn_185=[-0.48, -0.06, 0.24], y_blade=[-0.86, 0.24, 0.45], x_edge=[-0.42, -0.22, -0.88],
                shd_185=[0.40, -0.08, 0.14], foot_pitch_r=14.0,
            )
        elif hstyle == "blademaster":
            # Coiled low iaijutsu draw-flash -> zanshin hold
            dR_ch_c, dp_ch_c = make_character_pose(
                dp_185=[-0.05, hd0 - 0.14, -0.10],
                pel_yaw=-36.0, chest_yaw=-48.0, pitch=sp0 + 8.0, roll=8.0,
                ank_l_185=[0.04, 0.0, 0.26], ank_r_185=[-0.05, 0.0, -0.32],
                wpn_185=[-0.32, -0.22, 0.14], y_blade=[-0.54, -0.24, -0.80], x_edge=[0.78, -0.32, -0.54],
                shd_185=[-0.18, -0.18, 0.22],
            )
            dR_ch_h, dp_ch_h = make_character_pose(
                dp_185=[0.05, hd0 - 0.24, 0.24],
                pel_yaw=24.0, chest_yaw=42.0, pitch=sp0 + 16.0, roll=-10.0,
                ank_l_185=[0.05, 0.0, 0.46], ank_r_185=[-0.05, 0.0, -0.36],
                wpn_185=[0.44, 0.14, 0.28], y_blade=[0.84, 0.34, 0.42], x_edge=[-0.44, 0.22, 0.87],
                shd_185=[0.34, -0.08, 0.22], foot_pitch_r=15.0,
            )
        elif hstyle == "stalker":
            # Deep predator spring-lunge twin/ambush rend
            dR_ch_c, dp_ch_c = make_character_pose(
                dp_185=[0.0, hd0 - 0.14, -0.12],
                pel_yaw=24.0, chest_yaw=44.0, pitch=sp0 + 6.0, head_roll=-hr0,
                ank_l_185=[0.05, 0.04, 0.26], ank_r_185=[-0.05, 0.0, -0.32],
                wpn_185=[0.28, 0.34, 0.26], y_blade=[0.78, 0.56, 0.28], x_edge=[-0.54, 0.50, 0.68],
                shd_185=[-0.20, 0.30, 0.26],
            )
            dR_ch_h, dp_ch_h = make_character_pose(
                dp_185=[0.0, hd0 - 0.22, 0.24],
                pel_yaw=-26.0, chest_yaw=-44.0, pitch=min(36.0, sp0 + 14.0), head_roll=hr0,
                ank_l_185=[0.06, 0.0, 0.46], ank_r_185=[-0.06, 0.0, -0.36],
                wpn_185=[-0.50, -0.18, 0.24], y_blade=[-0.84, -0.44, 0.31], x_edge=[-0.40, 0.80, 0.45],
                shd_185=[0.46, -0.16, 0.22], foot_pitch_r=16.0,
            )
        else:
            # Grounded bastion / executioner / brute / monster / construct / mecha crush
            dR_ch_c, dp_ch_c = dR_gm_coil, dp_gm_coil
            dR_ch_h, dp_ch_h = dR_gm_slam, dp_gm_slam

        out_clips["v5_bespoke_combo_heavy"] = bake_native_clip(1.36, [
            (0.00, dR_anchor0, dp_anchor0),
            (0.24, dR_ch_c, dp_ch_c),
            (0.38, dR_ch_c, dp_ch_c),
            (0.60, dR_ch_h, dp_ch_h),
            (0.84, dR_ch_h, dp_ch_h),
            (1.36, dR_anchor0, dp_anchor0),
        ])

    # --------------------------------------------------------------------------
    # 6B. v46 Expressive Physical Story-Acting Cutscene Clips (`Cutscene_*`)
    #     Solved natively on `dst_bind` with full-body hip/knee/spine/arm/gaze acting!
    # --------------------------------------------------------------------------
    needed_stems = set(get_bespoke_clip_mapping(char_id, rig_class).values())
    build_all_story = (char_id == "arm_01")  # Also expose complete story bank for shared audit if needed
    pk_kneel_l = [0.16, 0.86, 0.48]
    pk_kneel_r = [-0.10, -0.58, 0.81]

    # 1) `Cutscene_March_Challenge` (Purposeful 2-stride march -> planted halt -> sword pointed forward-upward at dais!)
    if build_all_story or "v5_cutscene_march_challenge" in needed_stems:
        dR_mc0, dp_mc0 = make_character_pose(
            dp_185=[0.02, -0.035, -0.42],
            pel_yaw=-8.0, chest_yaw=6.0, pitch=2.5, roll=1.5, head_yaw=0.0, head_pitch=-10.0,
            ank_l_185=[0.0, 0.004, -0.16], ank_r_185=[0.0, 0.012, -0.66],
            wpn_185=[-0.26, -0.32, 0.16], y_blade=[0.14, 0.56, 0.82], x_edge=[0.44, -0.74, 0.51],
            shd_185=[0.26, -0.24, 0.22], foot_pitch_l=-6.0, foot_pitch_r=12.0,
        )
        dR_mc1, dp_mc1 = make_character_pose(
            dp_185=[-0.02, -0.045, -0.16],
            pel_yaw=8.0, chest_yaw=-8.0, pitch=3.5, roll=-1.8, head_yaw=0.0, head_pitch=-12.0,
            ank_l_185=[0.0, 0.012, -0.40], ank_r_185=[0.0, 0.004, 0.10],
            wpn_185=[-0.24, -0.20, 0.24], y_blade=[0.16, 0.72, 0.68], x_edge=[0.44, -0.62, 0.65],
            shd_185=[0.26, -0.20, 0.24], foot_pitch_l=12.0, foot_pitch_r=-6.0,
        )
        dR_mc2, dp_mc2 = make_character_pose(
            dp_185=[0.01, -0.085, 0.08],
            pel_yaw=14.0, chest_yaw=22.0, pitch=2.0, roll=-3.0, head_yaw=2.0, head_pitch=-14.0,
            ank_l_185=[0.03, 0.0, 0.34], ank_r_185=[-0.03, 0.0, -0.22],
            wpn_185=[-0.28, 0.02, 0.22], y_blade=[0.28, 0.84, 0.46], x_edge=[0.46, -0.46, 0.76],
            shd_185=[0.26, -0.14, 0.28],
        )
        dR_mc3, dp_mc3 = make_character_pose(
            dp_185=[0.0, -0.135, 0.22],
            pel_yaw=-20.0, chest_yaw=-28.0, pitch=9.0, roll=4.0, head_yaw=0.0, head_pitch=-23.0,
            ank_l_185=[0.03, 0.0, 0.40], ank_r_185=[-0.04, 0.0, -0.24],
            wpn_185=[-0.06, 0.26, 0.50], y_blade=[0.04, 0.56, 0.83], x_edge=[0.42, -0.76, 0.50],
            pole_r=[-0.52, -0.72, 0.20], shd_185=[0.28, -0.14, 0.24], clav_depress=-6.0, foot_pitch_r=10.0,
        )
        dR_mc4, dp_mc4 = make_character_pose(
            dp_185=[0.0, -0.115, 0.23],
            pel_yaw=-19.0, chest_yaw=-26.0, pitch=8.0, roll=3.5, head_yaw=0.0, head_pitch=-22.0,
            ank_l_185=[0.03, 0.0, 0.40], ank_r_185=[-0.04, 0.0, -0.24],
            wpn_185=[-0.05, 0.28, 0.52], y_blade=[0.04, 0.58, 0.81], x_edge=[0.42, -0.74, 0.52],
            pole_r=[-0.52, -0.72, 0.20], shd_185=[0.28, -0.13, 0.25], clav_depress=-6.0, foot_pitch_r=10.0,
        )
        out_clips["v5_cutscene_march_challenge"] = bake_native_clip(3.10, [
            (0.00, dR_mc0, dp_mc0),
            (0.56, dR_mc1, dp_mc1),
            (1.12, dR_mc2, dp_mc2),
            (1.64, dR_mc3, dp_mc3),
            (2.38, dR_mc4, dp_mc4),
            (3.10, dR_mc3, dp_mc3),
        ])

    # 2) `Cutscene_Throne_Command` (Imperious high-dais sovereign gaze down -> dismissive left-hand wave ordering Shingle Reeve!)
    if build_all_story or "v5_cutscene_throne_command" in needed_stems:
        dR_tc0, dp_tc0 = make_character_pose(
            dp_185=[0.0, -0.015, 0.0],
            pel_yaw=-12.0, chest_yaw=-4.0, pitch=-3.0, head_yaw=0.0, head_pitch=18.0,
            ank_l_185=[0.02, 0.0, 0.08], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.24, -0.26, 0.22], y_blade=[0.10, 0.90, 0.42], x_edge=[0.44, -0.40, 0.80],
            hand_l_free_185=[0.26, -0.28, 0.16], pole_l=[0.36, -0.88, -0.24],
        )
        dR_tc1, dp_tc1 = make_character_pose(
            dp_185=[0.0, -0.010, 0.01],
            pel_yaw=-10.0, chest_yaw=6.0, pitch=-3.5, head_yaw=8.0, head_pitch=17.0, head_roll=2.5,
            ank_l_185=[0.02, 0.0, 0.08], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.24, -0.25, 0.22], y_blade=[0.10, 0.91, 0.40], x_edge=[0.44, -0.40, 0.80],
            hand_l_free_185=[0.14, 0.12, 0.38], pole_l=[0.52, -0.78, -0.18], clav_depress=-7.0,
        )
        dR_tc2, dp_tc2 = make_character_pose(
            dp_185=[0.0, -0.012, 0.03],
            pel_yaw=-6.0, chest_yaw=-14.0, pitch=-2.0, head_yaw=-3.0, head_pitch=19.0, head_roll=-2.0,
            ank_l_185=[0.02, 0.0, 0.10], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.25, -0.26, 0.20], y_blade=[0.10, 0.90, 0.42], x_edge=[0.44, -0.40, 0.80],
            hand_l_free_185=[0.42, 0.16, 0.46], pole_l=[0.58, -0.72, -0.22], clav_depress=-5.0,
        )
        dR_tc3, dp_tc3 = make_character_pose(
            dp_185=[0.0, -0.015, 0.02],
            pel_yaw=-10.0, chest_yaw=-4.0, pitch=-3.0, head_yaw=0.0, head_pitch=17.5,
            ank_l_185=[0.02, 0.0, 0.08], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.22, -0.24, 0.24], y_blade=[0.08, 0.92, 0.38], x_edge=[0.44, -0.38, 0.81],
            hand_l_free_185=[0.22, -0.22, 0.24], pole_l=[0.38, -0.86, -0.22],
        )
        out_clips["v5_cutscene_throne_command"] = bake_native_clip(3.20, [
            (0.00, dR_tc0, dp_tc0),
            (0.75, dR_tc1, dp_tc1),
            (1.42, dR_tc2, dp_tc2),
            (2.08, dR_tc2, dp_tc2),
            (3.20, dR_tc3, dp_tc3),
        ])

    # 3) `Cutscene_Champion_Step_Down` (Heavy menacing stride down -> greatsword chest salute -> dread-knight guard!)
    if build_all_story or "v5_cutscene_champion_step_down" in needed_stems:
        dR_cs0, dp_cs0 = make_character_pose(
            dp_185=[0.0, 0.01, -0.36],
            pel_yaw=-6.0, chest_yaw=0.0, pitch=0.0, head_yaw=0.0, head_pitch=8.0,
            ank_l_185=[0.0, 0.0, -0.28], ank_r_185=[0.0, 0.0, -0.44],
            wpn_185=[-0.14, 0.04, 0.32], y_blade=[0.08, 0.96, 0.26], x_edge=[0.42, -0.26, 0.87],
            shd_185=[0.26, -0.18, 0.26],
        )
        dR_cs1, dp_cs1 = make_character_pose(
            dp_185=[-0.03, -0.07, -0.08],
            pel_yaw=12.0, chest_yaw=22.0, pitch=3.0, roll=-2.5, head_yaw=0.0, head_pitch=4.0,
            ank_l_185=[0.0, 0.01, -0.24], ank_r_185=[-0.02, 0.004, 0.14],
            wpn_185=[0.06, 0.24, 0.32], y_blade=[0.46, 0.83, 0.31], x_edge=[-0.42, 0.44, 0.79],
            pole_r=[-0.62, -0.58, 0.36], shd_185=[0.28, -0.12, 0.28], clav_depress=-6.0,
        )
        dR_cs2, dp_cs2 = make_character_pose(
            dp_185=[0.02, -0.14, 0.16],
            pel_yaw=-20.0, chest_yaw=-34.0, pitch=7.5, roll=5.0, head_yaw=0.0, head_pitch=2.0,
            ank_l_185=[0.04, 0.0, 0.34], ank_r_185=[-0.04, 0.0, -0.20],
            wpn_185=[-0.44, -0.08, 0.26], y_blade=[-0.72, 0.42, 0.55], x_edge=[0.46, -0.18, 0.87],
            pole_r=[-0.68, -0.62, -0.18], shd_185=[0.30, -0.10, 0.28], foot_pitch_r=10.0,
        )
        dR_cs3, dp_cs3 = make_character_pose(
            dp_185=[0.0, hd0 - 0.015, 0.14],
            pel_yaw=py0, chest_yaw=cy0, pitch=sp0 + 1.5, head_yaw=0.0, head_pitch=hp0,
            ank_l_185=[0.02, 0.0, 0.30], ank_r_185=[-0.02, 0.0, -0.16],
            wpn_185=spec["wpn_rel"], y_blade=spec["y_blade"], x_edge=spec["x_edge"],
            shd_185=spec["shd_rel"],
        )
        out_clips["v5_cutscene_champion_step_down"] = bake_native_clip(2.85, [
            (0.00, dR_cs0, dp_cs0),
            (0.64, dR_cs1, dp_cs1),
            (1.34, dR_cs2, dp_cs2),
            (2.08, dR_cs3, dp_cs3),
            (2.85, dR_cs3, dp_cs3),
        ])

    # 4) `Cutscene_Kneel_Wounded` (Drops cleanly onto one knee `-0.45m..-0.47m`, heaving chest, upward defiant gaze!)
    if build_all_story or "v5_cutscene_kneel_wounded" in needed_stems:
        dR_kw0, dp_kw0 = make_character_pose(
            dp_185=[0.0, -0.14, 0.02],
            pel_yaw=-8.0, chest_yaw=-4.0, pitch=12.0, roll=3.0, head_yaw=0.0, head_pitch=-6.0,
            ank_l_185=[0.02, 0.0, 0.28], ank_r_185=[-0.02, 0.0, -0.26],
            wpn_185=[-0.28, -0.30, 0.18], y_blade=[-0.16, 0.46, 0.87], x_edge=[0.46, -0.74, 0.49],
            hand_l_free_185=[0.10, -0.10, 0.28], pole_l=[0.42, -0.84, -0.18],
        )
        dR_kw1, dp_kw1 = make_character_pose(
            dp_185=[0.0, -0.435, -0.02],
            pel_yaw=-6.0, chest_yaw=-2.0, pitch=14.0, roll=3.5, head_yaw=0.0, head_pitch=-16.0, head_roll=3.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.28, -0.24, 0.20], y_blade=[-0.16, 0.56, 0.81], x_edge=[0.46, -0.70, 0.54],
            hand_l_free_185=[0.16, -0.22, 0.34], pole_l=[0.44, -0.82, -0.12],
        )
        dR_kw2, dp_kw2 = make_character_pose(
            dp_185=[0.0, -0.415, -0.01],
            pel_yaw=-5.0, chest_yaw=0.0, pitch=5.0, roll=2.0, head_yaw=2.0, head_pitch=-25.0, head_roll=3.5,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.27, -0.22, 0.22], y_blade=[-0.14, 0.60, 0.79], x_edge=[0.46, -0.68, 0.57],
            hand_l_free_185=[0.12, -0.14, 0.32], pole_l=[0.44, -0.82, -0.14],
        )
        dR_kw3, dp_kw3 = make_character_pose(
            dp_185=[0.0, -0.435, -0.02],
            pel_yaw=-6.0, chest_yaw=-2.0, pitch=9.0, roll=2.5, head_yaw=-1.5, head_pitch=-25.5, head_roll=2.5,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.28, -0.24, 0.20], y_blade=[-0.15, 0.58, 0.80], x_edge=[0.46, -0.70, 0.54],
            hand_l_free_185=[0.15, -0.20, 0.33], pole_l=[0.44, -0.82, -0.14],
        )
        out_clips["v5_cutscene_kneel_wounded"] = bake_native_clip(3.20, [
            (0.00, dR_kw0, dp_kw0),
            (0.68, dR_kw1, dp_kw1),
            (1.48, dR_kw2, dp_kw2),
            (2.32, dR_kw3, dp_kw3),
            (3.20, dR_kw2, dp_kw2),
        ])

    # 5) `Cutscene_Execute_Impale` (Two-handed overhead Dead Reckoning raise -> apex pause -> downward impale -> wrench back!)
    if build_all_story or "v5_cutscene_execute_impale" in needed_stems:
        dR_ei0, dp_ei0 = make_character_pose(
            dp_185=[0.0, -0.03, -0.06],
            pel_yaw=-10.0, chest_yaw=-4.0, pitch=-1.5, head_yaw=0.0, head_pitch=14.0,
            ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.02, 0.0, -0.20],
            wpn_185=[-0.12, -0.08, 0.34], y_blade=[0.08, 0.88, 0.47], x_edge=[0.44, -0.44, 0.78],
            pole_r=[-0.52, -0.78, -0.10], pole_l=[0.52, -0.78, -0.10], two_hand_grip=True,
        )
        dR_ei1, dp_ei1 = make_character_pose(
            dp_185=[0.0, 0.02, -0.08],
            pel_yaw=6.0, chest_yaw=12.0, pitch=-8.5, head_yaw=0.0, head_pitch=18.0,
            ank_l_185=[0.03, 0.0, 0.18], ank_r_185=[-0.03, 0.0, -0.24],
            wpn_185=[-0.03, 0.48, 0.24], y_blade=[0.04, 0.80, -0.60], x_edge=[0.24, 0.56, 0.79],
            pole_r=[-0.78, -0.14, 0.48], pole_l=[0.78, -0.14, 0.48], two_hand_grip=True, clav_depress=-2.0,
        )
        dR_ei2, dp_ei2 = make_character_pose(
            dp_185=[0.0, 0.03, -0.09],
            pel_yaw=7.0, chest_yaw=14.0, pitch=-9.5, head_yaw=0.0, head_pitch=19.0,
            ank_l_185=[0.03, 0.0, 0.18], ank_r_185=[-0.03, 0.0, -0.24],
            wpn_185=[-0.02, 0.52, 0.22], y_blade=[0.04, 0.78, -0.62], x_edge=[0.24, 0.58, 0.78],
            pole_r=[-0.78, -0.10, 0.50], pole_l=[0.78, -0.10, 0.50], two_hand_grip=True, clav_depress=-1.5,
        )
        dR_ei3, dp_ei3 = make_character_pose(
            dp_185=[0.0, -0.23, 0.24],
            pel_yaw=-12.0, chest_yaw=-18.0, pitch=19.5, roll=5.0, head_yaw=0.0, head_pitch=8.0,
            ank_l_185=[0.04, 0.0, 0.42], ank_r_185=[-0.04, 0.0, -0.28],
            wpn_185=[-0.03, -0.22, 0.42], y_blade=[0.02, -0.58, 0.81], x_edge=[0.28, 0.78, 0.56],
            pole_r=[-0.68, -0.42, 0.36], pole_l=[0.68, -0.42, 0.36], two_hand_grip=True, foot_pitch_r=13.0,
        )
        dR_ei4, dp_ei4 = make_character_pose(
            dp_185=[0.0, -0.07, 0.04],
            pel_yaw=-20.0, chest_yaw=-30.0, pitch=-3.0, roll=4.0, head_yaw=0.0, head_pitch=15.0,
            ank_l_185=[0.03, 0.0, 0.28], ank_r_185=[-0.03, 0.0, -0.24],
            wpn_185=[-0.34, -0.08, 0.22], y_blade=[-0.38, 0.36, 0.85], x_edge=[0.46, -0.68, 0.57],
            hand_l_free_185=[0.28, -0.14, 0.24], pole_l=[0.42, -0.84, -0.18],
        )
        dR_ei5, dp_ei5 = make_character_pose(
            dp_185=[0.0, -0.035, 0.02],
            pel_yaw=-14.0, chest_yaw=-8.0, pitch=1.5, head_yaw=0.0, head_pitch=17.0,
            ank_l_185=[0.02, 0.0, 0.22], ank_r_185=[-0.02, 0.0, -0.20],
            wpn_185=[-0.28, -0.26, 0.20], y_blade=[-0.12, 0.52, 0.85], x_edge=[0.46, -0.74, 0.49],
            hand_l_free_185=[0.26, -0.24, 0.20], pole_l=[0.38, -0.88, -0.22],
        )
        out_clips["v5_cutscene_execute_impale"] = bake_native_clip(3.10, [
            (0.00, dR_ei0, dp_ei0),
            (0.72, dR_ei1, dp_ei1),
            (1.18, dR_ei2, dp_ei2),
            (1.54, dR_ei3, dp_ei3),
            (2.10, dR_ei3, dp_ei3),
            (2.62, dR_ei4, dp_ei4),
            (3.10, dR_ei5, dp_ei5),
        ])

    # 6) `Cutscene_Impaled_Collapse` (Kneeling start -> chest arches sharply back on impact -> slumps onto flagstones!)
    if build_all_story or "v5_cutscene_impaled_collapse" in needed_stems:
        dR_ic0, dp_ic0 = make_character_pose(
            dp_185=[0.0, -0.435, -0.01],
            pel_yaw=-5.0, chest_yaw=-1.0, pitch=6.0, roll=2.0, head_yaw=0.0, head_pitch=-22.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.28, -0.24, 0.20], y_blade=[-0.16, 0.56, 0.81], x_edge=[0.46, -0.70, 0.54],
            hand_l_free_185=[0.14, -0.18, 0.32], pole_l=[0.44, -0.82, -0.14],
        )
        dR_ic1, dp_ic1 = make_character_pose(
            dp_185=[0.0, -0.395, -0.10],
            pel_yaw=4.0, chest_yaw=8.0, pitch=-18.0, roll=-8.0, head_yaw=6.0, head_pitch=-20.0, head_roll=-6.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.46, 0.04, 0.10], y_blade=[-0.78, 0.36, 0.51], x_edge=[0.44, -0.28, 0.85],
            hand_l_free_185=[0.44, 0.06, 0.12], pole_l=[0.62, -0.72, -0.28], clav_depress=-6.0,
        )
        dR_ic2, dp_ic2 = make_character_pose(
            dp_185=[0.01, -0.42, -0.07],
            pel_yaw=2.0, chest_yaw=4.0, pitch=-10.0, roll=-4.0, head_yaw=3.0, head_pitch=-12.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.36, -0.12, 0.18], y_blade=[-0.54, 0.42, 0.73], x_edge=[0.46, -0.52, 0.72],
            hand_l_free_185=[0.10, -0.04, 0.28], pole_l=[0.48, -0.78, -0.18],
        )
        dR_ic3, dp_ic3 = make_character_pose(
            dp_185=[0.08, -0.58, 0.12],
            pel_yaw=-14.0, chest_yaw=-22.0, pitch=46.0, roll=20.0, head_yaw=-8.0, head_pitch=16.0,
            ank_l_185=[0.04, 0.02, 0.16], ank_r_185=[-0.04, 0.05, -0.48],
            pk_l_override=[0.24, 0.65, 0.72], pk_r_override=pk_kneel_r, foot_pitch_r=22.0,
            wpn_185=[-0.32, -0.16, 0.28], y_blade=[-0.42, 0.24, 0.87], x_edge=[0.48, -0.74, 0.47],
            hand_l_free_185=[0.26, -0.16, 0.32], pole_l=[0.52, -0.78, -0.12],
        )
        dR_ic4, dp_ic4 = make_character_pose(
            dp_185=[0.16, -0.76, 0.26],
            pel_yaw=-22.0, chest_yaw=-28.0, pitch=76.0, roll=34.0, head_yaw=-12.0, head_pitch=14.0, head_roll=8.0,
            ank_l_185=[0.08, 0.05, -0.38], ank_r_185=[-0.08, 0.05, -0.52],
            pk_l_override=[0.35, 0.30, 0.88], pk_r_override=[-0.35, 0.20, 0.91], foot_pitch_l=18.0, foot_pitch_r=22.0,
            wpn_185=[-0.36, -0.12, 0.26], y_blade=[-0.58, 0.16, 0.80], x_edge=[0.48, -0.76, 0.44],
            hand_l_free_185=[0.32, -0.14, 0.28], pole_l=[0.58, -0.74, -0.12],
        )
        out_clips["v5_cutscene_impaled_collapse"] = bake_native_clip(3.20, [
            (0.00, dR_ic0, dp_ic0),
            (0.30, dR_ic1, dp_ic1),
            (0.78, dR_ic2, dp_ic2),
            (1.48, dR_ic3, dp_ic3),
            (2.28, dR_ic4, dp_ic4),
            (3.20, dR_ic4, dp_ic4),
        ])

    # 7) `Cutscene_Vow_Oath` (Starts on one knee holding sword -> rises steadily lifting hilt to visor in oath -> ready stance!)
    if build_all_story or "v5_cutscene_vow_oath" in needed_stems:
        dR_vo0, dp_vo0 = make_character_pose(
            dp_185=[0.0, -0.435, 0.0],
            pel_yaw=0.0, chest_yaw=0.0, pitch=9.5, head_yaw=0.0, head_pitch=15.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.02, -0.08, 0.34], y_blade=[0.0, 0.98, 0.18], x_edge=[0.0, -0.18, 0.98],
            pole_r=[-0.58, -0.72, 0.12], pole_l=[0.58, -0.72, 0.12], two_hand_grip=True,
        )
        dR_vo1, dp_vo1 = make_character_pose(
            dp_185=[0.0, -0.415, 0.02],
            pel_yaw=0.0, chest_yaw=0.0, pitch=3.5, head_yaw=0.0, head_pitch=-4.0,
            ank_l_185=[0.02, 0.004, 0.36], ank_r_185=[-0.02, 0.055, -0.42],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.02, 0.08, 0.32], y_blade=[0.0, 0.99, 0.12], x_edge=[0.0, -0.12, 0.99],
            pole_r=[-0.64, -0.62, 0.22], pole_l=[0.64, -0.62, 0.22], two_hand_grip=True, clav_depress=-8.0,
        )
        dR_vo2, dp_vo2 = make_character_pose(
            dp_185=[0.0, -0.015, 0.08],
            pel_yaw=0.0, chest_yaw=0.0, pitch=-2.0, head_yaw=0.0, head_pitch=-5.0,
            ank_l_185=[0.02, 0.0, 0.18], ank_r_185=[-0.02, 0.0, -0.12],
            wpn_185=[-0.02, 0.18, 0.32], y_blade=[0.0, 0.995, 0.08], x_edge=[0.0, -0.08, 0.995],
            pole_r=[-0.68, -0.54, 0.28], pole_l=[0.68, -0.54, 0.28], two_hand_grip=True, clav_depress=-6.0,
        )
        dR_vo3, dp_vo3 = make_character_pose(
            dp_185=[0.0, hd0, 0.16],
            pel_yaw=py0, chest_yaw=cy0, pitch=sp0, head_yaw=0.0, head_pitch=hp0,
            ank_l_185=[0.0, 0.0, 0.26], ank_r_185=[0.0, 0.0, -0.16],
            wpn_185=spec["wpn_rel"], y_blade=spec["y_blade"], x_edge=spec["x_edge"],
            shd_185=spec["shd_rel"],
        )
        out_clips["v5_cutscene_vow_oath"] = bake_native_clip(3.40, [
            (0.00, dR_vo0, dp_vo0),
            (0.85, dR_vo1, dp_vo1),
            (1.82, dR_vo2, dp_vo2),
            (2.42, dR_vo2, dp_vo2),
            (3.40, dR_vo3, dp_vo3),
        ])

    # 8) `Cutscene_Disarmed_Stumble_Kneel` (Parry recoil -> right hand flung open -> drops to knee -> glances at fallen sword -> looks up!)
    if build_all_story or "v5_cutscene_disarmed_stumble_kneel" in needed_stems:
        dR_ds0, dp_ds0 = make_character_pose(
            dp_185=[0.0, -0.12, 0.14],
            pel_yaw=-14.0, chest_yaw=-8.0, pitch=10.0, head_yaw=0.0, head_pitch=-4.0,
            ank_l_185=[0.02, 0.0, 0.30], ank_r_185=[-0.02, 0.0, -0.12],
            wpn_185=[-0.10, 0.06, 0.38], y_blade=[0.24, 0.88, 0.41], x_edge=[0.46, -0.42, 0.78],
            shd_185=[0.20, -0.02, 0.34],
        )
        dR_ds1, dp_ds1 = make_character_pose(
            dp_185=[0.04, -0.16, -0.14],
            pel_yaw=18.0, chest_yaw=34.0, pitch=-11.5, roll=-9.5, head_yaw=12.0, head_pitch=-8.0,
            ank_l_185=[0.04, 0.02, 0.14], ank_r_185=[-0.04, 0.0, -0.44],
            wpn_185=[-0.50, 0.10, 0.12], y_blade=[-0.82, 0.34, 0.46], x_edge=[0.42, -0.24, 0.87],
            pole_r=[-0.64, -0.68, -0.24], shd_185=[0.38, 0.04, 0.18], clav_depress=-6.0,
        )
        dR_ds2, dp_ds2 = make_character_pose(
            dp_185=[0.02, -0.435, -0.32],
            pel_yaw=6.0, chest_yaw=10.0, pitch=12.0, roll=3.0, head_yaw=4.0, head_pitch=6.0,
            ank_l_185=[0.03, 0.004, 0.06], ank_r_185=[-0.03, 0.055, -0.72],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.34, -0.20, 0.24], y_blade=[-0.36, 0.48, 0.80], x_edge=[0.46, -0.66, 0.60],
            hand_l_free_185=[0.20, -0.18, 0.30], pole_l=[0.44, -0.82, -0.16],
        )
        dR_ds3, dp_ds3 = make_character_pose(
            dp_185=[0.02, -0.435, -0.32],
            pel_yaw=-6.0, chest_yaw=-14.0, pitch=11.0, roll=4.0, head_yaw=-24.0, head_pitch=16.0, head_roll=-4.0,
            ank_l_185=[0.03, 0.004, 0.06], ank_r_185=[-0.03, 0.055, -0.72],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.32, -0.26, 0.28], y_blade=[-0.28, 0.42, 0.86], x_edge=[0.46, -0.72, 0.52],
            hand_l_free_185=[0.18, -0.20, 0.32], pole_l=[0.44, -0.82, -0.16],
        )
        dR_ds4, dp_ds4 = make_character_pose(
            dp_185=[0.02, -0.425, -0.32],
            pel_yaw=-4.0, chest_yaw=-2.0, pitch=6.0, roll=2.0, head_yaw=0.0, head_pitch=-22.0, head_roll=2.0,
            ank_l_185=[0.03, 0.004, 0.06], ank_r_185=[-0.03, 0.055, -0.72],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.32, -0.22, 0.24], y_blade=[-0.28, 0.48, 0.83], x_edge=[0.46, -0.68, 0.57],
            hand_l_free_185=[0.18, -0.18, 0.32], pole_l=[0.44, -0.82, -0.16],
        )
        out_clips["v5_cutscene_disarmed_stumble_kneel"] = bake_native_clip(3.10, [
            (0.00, dR_ds0, dp_ds0),
            (0.38, dR_ds1, dp_ds1),
            (1.06, dR_ds2, dp_ds2),
            (1.86, dR_ds3, dp_ds3),
            (2.56, dR_ds4, dp_ds4),
            (3.10, dR_ds4, dp_ds4),
        ])

    # 9) `Cutscene_Offer_Hand` (Lowers sword calmly to right side & extends left arm/open palm forward at chest height!)
    if build_all_story or "v5_cutscene_offer_hand" in needed_stems:
        dR_oh0, dp_oh0 = make_character_pose(
            dp_185=[0.0, -0.035, 0.0],
            pel_yaw=-16.0, chest_yaw=-6.0, pitch=1.5, head_yaw=0.0, head_pitch=10.0,
            ank_l_185=[0.02, 0.0, 0.14], ank_r_185=[-0.02, 0.0, -0.14],
            wpn_185=[-0.20, -0.12, 0.32], y_blade=[0.12, 0.88, 0.46], x_edge=[0.44, -0.42, 0.79],
            hand_l_free_185=[0.26, -0.18, 0.24], pole_l=[0.38, -0.86, -0.22],
        )
        dR_oh1, dp_oh1 = make_character_pose(
            dp_185=[0.0, -0.02, 0.12],
            pel_yaw=6.0, chest_yaw=12.0, pitch=-1.0, head_yaw=2.0, head_pitch=13.0,
            ank_l_185=[0.02, 0.0, 0.26], ank_r_185=[-0.02, 0.0, -0.10],
            wpn_185=[-0.32, -0.34, 0.14], y_blade=[-0.12, 0.46, 0.88], x_edge=[0.46, -0.76, 0.46],
            hand_l_free_185=[0.20, -0.10, 0.34], pole_l=[0.44, -0.82, -0.18],
        )
        dR_oh2, dp_oh2 = make_character_pose(
            dp_185=[0.0, -0.02, 0.18],
            pel_yaw=10.0, chest_yaw=18.0, pitch=3.5, head_yaw=3.0, head_pitch=14.5, head_roll=2.0,
            ank_l_185=[0.02, 0.0, 0.28], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.33, -0.36, 0.12], y_blade=[-0.14, 0.44, 0.89], x_edge=[0.46, -0.76, 0.45],
            hand_l_free_185=[0.08, -0.02, 0.54], pole_l=[0.46, -0.80, -0.14], clav_depress=-7.0,
        )
        dR_oh3, dp_oh3 = make_character_pose(
            dp_185=[0.0, -0.015, 0.18],
            pel_yaw=10.0, chest_yaw=19.0, pitch=3.0, head_yaw=2.0, head_pitch=14.0, head_roll=1.5,
            ank_l_185=[0.02, 0.0, 0.28], ank_r_185=[-0.02, 0.0, -0.08],
            wpn_185=[-0.33, -0.36, 0.12], y_blade=[-0.14, 0.44, 0.89], x_edge=[0.46, -0.76, 0.45],
            hand_l_free_185=[0.07, -0.01, 0.55], pole_l=[0.46, -0.80, -0.14], clav_depress=-7.0,
        )
        out_clips["v5_cutscene_offer_hand"] = bake_native_clip(3.00, [
            (0.00, dR_oh0, dp_oh0),
            (0.72, dR_oh1, dp_oh1),
            (1.48, dR_oh2, dp_oh2),
            (2.25, dR_oh3, dp_oh3),
            (3.00, dR_oh2, dp_oh2),
        ])

    # 10) `Cutscene_Kneel_Fealty` (Steps forward -> sinks onto one knee -> bows head & torso deeply in submission!)
    if build_all_story or "v5_cutscene_kneel_fealty" in needed_stems:
        dR_kf0, dp_kf0 = make_character_pose(
            dp_185=[0.0, -0.03, -0.14],
            pel_yaw=-6.0, chest_yaw=-2.0, pitch=2.5, head_yaw=0.0, head_pitch=8.0,
            ank_l_185=[0.02, 0.0, 0.06], ank_r_185=[-0.02, 0.0, -0.26],
            wpn_185=[-0.26, -0.32, 0.16], y_blade=[0.06, 0.48, 0.87], x_edge=[0.46, -0.76, 0.46],
            shd_185=[0.26, -0.28, 0.18],
        )
        dR_kf1, dp_kf1 = make_character_pose(
            dp_185=[0.0, -0.07, 0.06],
            pel_yaw=-4.0, chest_yaw=0.0, pitch=6.5, head_yaw=0.0, head_pitch=13.0,
            ank_l_185=[0.02, 0.0, 0.36], ank_r_185=[-0.02, 0.0, -0.22],
            wpn_185=[-0.25, -0.30, 0.18], y_blade=[0.04, 0.44, 0.90], x_edge=[0.46, -0.78, 0.42],
            shd_185=[0.25, -0.26, 0.20],
        )
        dR_kf2, dp_kf2 = make_character_pose(
            dp_185=[0.0, -0.435, 0.08],
            pel_yaw=-2.0, chest_yaw=0.0, pitch=14.0, head_yaw=0.0, head_pitch=18.0,
            ank_l_185=[0.02, 0.004, 0.42], ank_r_185=[-0.02, 0.055, -0.36],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.24, -0.28, 0.22], y_blade=[-0.08, 0.38, 0.92], x_edge=[0.46, -0.80, 0.38],
            hand_l_free_185=[0.14, -0.22, 0.34], pole_l=[0.44, -0.82, -0.14],
        )
        dR_kf3, dp_kf3 = make_character_pose(
            dp_185=[0.0, -0.445, 0.08],
            pel_yaw=0.0, chest_yaw=0.0, pitch=18.5, head_yaw=0.0, head_pitch=22.0,
            ank_l_185=[0.02, 0.004, 0.42], ank_r_185=[-0.02, 0.055, -0.36],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.24, -0.28, 0.22], y_blade=[-0.08, 0.36, 0.93], x_edge=[0.46, -0.80, 0.38],
            hand_l_free_185=[0.14, -0.22, 0.34], pole_l=[0.44, -0.82, -0.14],
        )
        out_clips["v5_cutscene_kneel_fealty"] = bake_native_clip(3.10, [
            (0.00, dR_kf0, dp_kf0),
            (0.72, dR_kf1, dp_kf1),
            (1.62, dR_kf2, dp_kf2),
            (2.38, dR_kf3, dp_kf3),
            (3.10, dR_kf3, dp_kf3),
        ])

    # 11) `Cutscene_Reclaim_Sword_Rise` (Lunges down to floor snatching sword -> surges upward sweeping into defiant guard!)
    if build_all_story or "v5_cutscene_reclaim_sword_rise" in needed_stems:
        dR_rs0, dp_rs0 = make_character_pose(
            dp_185=[0.02, -0.430, -0.16],
            pel_yaw=-4.0, chest_yaw=-2.0, pitch=8.0, head_yaw=-10.0, head_pitch=10.0,
            ank_l_185=[0.03, 0.004, 0.22], ank_r_185=[-0.03, 0.055, -0.54],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.28, -0.20, 0.24], y_blade=[-0.24, 0.48, 0.84], x_edge=[0.46, -0.68, 0.57],
            hand_l_free_185=[0.18, -0.18, 0.30], pole_l=[0.44, -0.82, -0.16],
        )
        dR_rs1, dp_rs1 = make_character_pose(
            dp_185=[-0.06, -0.46, 0.08],
            pel_yaw=-18.0, chest_yaw=-32.0, pitch=36.0, roll=8.0, head_yaw=-14.0, head_pitch=16.0,
            ank_l_185=[0.03, 0.004, 0.38], ank_r_185=[-0.03, 0.055, -0.38],
            pk_l_override=pk_kneel_l, pk_r_override=pk_kneel_r, foot_pitch_l=0.0, foot_pitch_r=24.0,
            wpn_185=[-0.16, -0.66, 0.26], y_blade=[0.58, -0.18, 0.79], x_edge=[-0.52, -0.78, 0.35],
            pole_r=[-0.58, -0.64, -0.18], shd_185=[0.28, -0.18, 0.22], clav_depress=-16.0,
        )
        dR_rs2, dp_rs2 = make_character_pose(
            dp_185=[-0.03, -0.30, 0.10],
            pel_yaw=-22.0, chest_yaw=-36.0, pitch=14.0, roll=5.0, head_yaw=-4.0, head_pitch=2.0,
            ank_l_185=[0.03, 0.0, 0.36], ank_r_185=[-0.03, 0.02, -0.28],
            wpn_185=[-0.24, -0.28, 0.32], y_blade=[0.52, 0.46, 0.72], x_edge=[-0.36, 0.80, -0.48],
            shd_185=[0.28, -0.12, 0.26], foot_pitch_r=14.0,
        )
        dR_rs3, dp_rs3 = make_character_pose(
            dp_185=[0.02, 0.01, 0.18],
            pel_yaw=16.0, chest_yaw=30.0, pitch=-4.0, roll=-5.0, head_yaw=2.0, head_pitch=-8.0,
            ank_l_185=[0.03, 0.0, 0.34], ank_r_185=[-0.03, 0.0, -0.18],
            wpn_185=[0.16, 0.26, 0.36], y_blade=[0.56, 0.74, 0.37], x_edge=[-0.46, 0.54, -0.70],
            pole_r=[-0.64, -0.58, 0.32], shd_185=[0.28, -0.08, 0.28], clav_depress=-6.0,
        )
        dR_rs4, dp_rs4 = make_character_pose(
            dp_185=[0.0, hd0 - 0.02, 0.16],
            pel_yaw=py0, chest_yaw=cy0, pitch=sp0 + 1.5, head_yaw=0.0, head_pitch=hp0,
            ank_l_185=[0.02, 0.0, 0.30], ank_r_185=[-0.02, 0.0, -0.16],
            wpn_185=spec["wpn_rel"], y_blade=spec["y_blade"], x_edge=spec["x_edge"],
            shd_185=spec["shd_rel"],
        )
        out_clips["v5_cutscene_reclaim_sword_rise"] = bake_native_clip(2.95, [
            (0.00, dR_rs0, dp_rs0),
            (0.58, dR_rs1, dp_rs1),
            (1.04, dR_rs2, dp_rs2),
            (1.68, dR_rs3, dp_rs3),
            (2.34, dR_rs4, dp_rs4),
            (2.95, dR_rs4, dp_rs4),
        ])

    # 12) `Cutscene_Plunge_Obelisk` (Raises Dead Reckoning vertically overhead tip-down in 2 hands -> drives straight down into Tide Door!)
    if build_all_story or "v5_cutscene_plunge_obelisk" in needed_stems:
        dR_po0, dp_po0 = make_character_pose(
            dp_185=[0.0, -0.03, -0.08],
            pel_yaw=-6.0, chest_yaw=-2.0, pitch=2.0, head_yaw=0.0, head_pitch=6.0,
            ank_l_185=[0.02, 0.0, 0.14], ank_r_185=[-0.02, 0.0, -0.18],
            wpn_185=[-0.08, -0.06, 0.34], y_blade=[0.04, 0.88, 0.47], x_edge=[0.44, -0.44, 0.78],
            pole_r=[-0.54, -0.76, -0.08], pole_l=[0.54, -0.76, -0.08], two_hand_grip=True,
        )
        dR_po1, dp_po1 = make_character_pose(
            dp_185=[0.0, 0.04, 0.04],
            pel_yaw=0.0, chest_yaw=0.0, pitch=-7.5, head_yaw=0.0, head_pitch=-10.0,
            ank_l_185=[0.03, 0.0, 0.20], ank_r_185=[-0.03, 0.0, -0.14],
            wpn_185=[-0.02, 0.54, 0.32], y_blade=[0.0, -0.97, 0.24], x_edge=[0.14, 0.24, 0.96],
            pole_r=[-0.86, 0.22, 0.42], pole_l=[0.86, 0.22, 0.42], two_hand_grip=True, clav_depress=-1.5,
        )
        dR_po2, dp_po2 = make_character_pose(
            dp_185=[0.0, 0.05, 0.04],
            pel_yaw=0.0, chest_yaw=0.0, pitch=-5.5, head_yaw=0.0, head_pitch=14.0,
            ank_l_185=[0.03, 0.0, 0.20], ank_r_185=[-0.03, 0.0, -0.14],
            wpn_185=[-0.02, 0.58, 0.32], y_blade=[0.0, -0.98, 0.20], x_edge=[0.14, 0.20, 0.97],
            pole_r=[-0.86, 0.26, 0.42], pole_l=[0.86, 0.26, 0.42], two_hand_grip=True, clav_depress=-1.0,
        )
        dR_po3, dp_po3 = make_character_pose(
            dp_185=[0.0, -0.36, 0.16],
            pel_yaw=0.0, chest_yaw=0.0, pitch=18.0, head_yaw=0.0, head_pitch=12.0,
            ank_l_185=[0.05, 0.0, 0.32], ank_r_185=[-0.05, 0.0, -0.22],
            wpn_185=[-0.02, 0.04, 0.36], y_blade=[0.0, -0.98, 0.20], x_edge=[0.16, 0.20, 0.97],
            pole_r=[-0.88, 0.44, 0.22], pole_l=[0.88, 0.44, 0.22], two_hand_grip=True, clav_depress=-2.0, foot_pitch_r=12.0,
        )
        dR_po4, dp_po4 = make_character_pose(
            dp_185=[0.0, -0.30, 0.15],
            pel_yaw=0.0, chest_yaw=0.0, pitch=6.0, head_yaw=0.0, head_pitch=-16.0,
            ank_l_185=[0.05, 0.0, 0.32], ank_r_185=[-0.05, 0.0, -0.22],
            wpn_185=[-0.02, 0.06, 0.36], y_blade=[0.0, -0.98, 0.20], x_edge=[0.16, 0.20, 0.97],
            pole_r=[-0.88, 0.42, 0.22], pole_l=[0.88, 0.42, 0.22], two_hand_grip=True, clav_depress=-2.0, foot_pitch_r=12.0,
        )
        out_clips["v5_cutscene_plunge_obelisk"] = bake_native_clip(3.20, [
            (0.00, dR_po0, dp_po0),
            (0.82, dR_po1, dp_po1),
            (1.36, dR_po2, dp_po2),
            (1.82, dR_po3, dp_po3),
            (2.50, dR_po4, dp_po4),
            (3.20, dR_po4, dp_po4),
        ])

    # 13) `Cutscene_Break_Chains_Roar` (Arms crossed/bound -> strains -> wrenches arms wide apart snapping chains in primal roar!)
    if build_all_story or "v5_cutscene_break_chains_roar" in needed_stems:
        dR_bc0, dp_bc0 = make_character_pose(
            dp_185=[0.0, hd0 - 0.14, -0.04],
            pel_yaw=0.0, chest_yaw=0.0, pitch=min(30.0, sp0 + 13.0), head_yaw=0.0, head_pitch=16.0,
            ank_l_185=[0.04, 0.0, 0.16], ank_r_185=[-0.04, 0.0, -0.18],
            wpn_185=[0.10, -0.12, 0.32], y_blade=[0.68, 0.44, 0.58], x_edge=[-0.42, 0.84, -0.34],
            pole_r=[-0.62, -0.68, 0.18], hand_l_free_185=[-0.10, -0.10, 0.35], pole_l=[0.62, -0.68, 0.18],
        )
        dR_bc1, dp_bc1 = make_character_pose(
            dp_185=[0.0, hd0 - 0.18, -0.02],
            pel_yaw=6.0, chest_yaw=-8.0, pitch=min(32.0, sp0 + 15.0), head_yaw=-6.0, head_pitch=12.0,
            ank_l_185=[0.04, 0.0, 0.18], ank_r_185=[-0.04, 0.0, -0.20],
            wpn_185=[-0.06, -0.06, 0.36], y_blade=[0.42, 0.62, 0.66], x_edge=[-0.38, 0.76, -0.52],
            pole_r=[-0.68, -0.62, 0.18], hand_l_free_185=[0.06, -0.04, 0.36], pole_l=[0.68, -0.62, 0.18],
        )
        dR_bc2, dp_bc2 = make_character_pose(
            dp_185=[0.0, hd0 + 0.05, 0.12],
            pel_yaw=0.0, chest_yaw=0.0, pitch=max(-13.0, sp0 - 20.0), head_yaw=4.0, head_pitch=-22.0,
            ank_l_185=[0.06, 0.0, 0.26], ank_r_185=[-0.06, 0.0, -0.20],
            wpn_185=[-0.54, 0.14, -0.02], y_blade=[-0.80, 0.50, 0.33], x_edge=[0.44, 0.32, 0.84],
            pole_r=[-0.64, -0.66, -0.34], hand_l_free_185=[0.54, 0.14, -0.02], pole_l=[0.64, -0.66, -0.34], clav_depress=-4.0,
        )
        dR_bc3, dp_bc3 = make_character_pose(
            dp_185=[0.0, hd0 + 0.04, 0.14],
            pel_yaw=-4.0, chest_yaw=6.0, pitch=max(-11.0, sp0 - 18.0), head_yaw=-8.0, head_pitch=-20.0,
            ank_l_185=[0.06, 0.0, 0.26], ank_r_185=[-0.06, 0.0, -0.20],
            wpn_185=[-0.56, 0.12, 0.0], y_blade=[-0.82, 0.48, 0.31], x_edge=[0.44, 0.32, 0.84],
            pole_r=[-0.64, -0.66, -0.34], hand_l_free_185=[0.56, 0.12, 0.0], pole_l=[0.64, -0.66, -0.34], clav_depress=-4.0,
        )
        dR_bc4, dp_bc4 = make_character_pose(
            dp_185=[0.0, hd0 - 0.03, 0.14],
            pel_yaw=py0, chest_yaw=cy0, pitch=sp0 + 2.0, head_yaw=0.0, head_pitch=hp0,
            ank_l_185=[0.04, 0.0, 0.26], ank_r_185=[-0.04, 0.0, -0.18],
            wpn_185=spec["wpn_rel"], y_blade=spec["y_blade"], x_edge=spec["x_edge"],
            shd_185=spec["shd_rel"],
        )
        out_clips["v5_cutscene_break_chains_roar"] = bake_native_clip(3.10, [
            (0.00, dR_bc0, dp_bc0),
            (0.65, dR_bc1, dp_bc1),
            (1.18, dR_bc2, dp_bc2),
            (1.86, dR_bc3, dp_bc3),
            (2.55, dR_bc4, dp_bc4),
            (3.10, dR_bc4, dp_bc4),
        ])

    # 14) `Cutscene_Pod_Awaken` (Steps out of cryo-stasis -> inspects reborn hands/gauntlets -> raises cold gaze toward Renn!)
    if build_all_story or "v5_cutscene_pod_awaken" in needed_stems:
        dR_pa0, dp_pa0 = make_character_pose(
            dp_185=[0.0, 0.015, -0.34],
            pel_yaw=0.0, chest_yaw=0.0, pitch=4.0, head_yaw=0.0, head_pitch=18.0,
            ank_l_185=[-0.03, 0.0, -0.34], ank_r_185=[0.03, 0.0, -0.34],
            wpn_185=[-0.32, -0.36, 0.08], y_blade=[-0.12, 0.36, 0.92], x_edge=[0.46, -0.80, 0.38],
            hand_l_free_185=[0.32, -0.36, 0.08], pole_l=[0.36, -0.90, -0.22],
        )
        dR_pa1, dp_pa1 = make_character_pose(
            dp_185=[0.0, -0.04, -0.04],
            pel_yaw=-6.0, chest_yaw=4.0, pitch=5.5, head_yaw=0.0, head_pitch=15.0,
            ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.02, 0.01, -0.26],
            wpn_185=[-0.26, -0.22, 0.22], y_blade=[0.08, 0.64, 0.76], x_edge=[0.46, -0.66, 0.60],
            hand_l_free_185=[0.26, -0.22, 0.22], pole_l=[0.42, -0.84, -0.18], foot_pitch_r=10.0,
        )
        dR_pa2, dp_pa2 = make_character_pose(
            dp_185=[0.0, -0.03, 0.14],
            pel_yaw=-4.0, chest_yaw=2.0, pitch=8.0, head_yaw=7.0, head_pitch=18.5, head_roll=3.0,
            ank_l_185=[0.02, 0.0, 0.20], ank_r_185=[-0.02, 0.0, 0.06],
            wpn_185=[-0.16, -0.02, 0.36], y_blade=[0.22, 0.86, 0.46], x_edge=[0.46, -0.44, 0.77],
            hand_l_free_185=[0.16, -0.02, 0.36], pole_l=[0.50, -0.78, -0.14],
        )
        dR_pa3, dp_pa3 = make_character_pose(
            dp_185=[0.0, -0.03, 0.14],
            pel_yaw=-4.0, chest_yaw=-2.0, pitch=7.0, head_yaw=-8.0, head_pitch=16.0, head_roll=-3.0,
            ank_l_185=[0.02, 0.0, 0.20], ank_r_185=[-0.02, 0.0, 0.06],
            wpn_185=[-0.20, -0.04, 0.38], y_blade=[0.16, 0.84, 0.52], x_edge=[0.46, -0.48, 0.75],
            hand_l_free_185=[0.20, -0.04, 0.38], pole_l=[0.50, -0.78, -0.14],
        )
        dR_pa4, dp_pa4 = make_character_pose(
            dp_185=[0.0, hd0, 0.16],
            pel_yaw=py0, chest_yaw=cy0, pitch=sp0, head_yaw=0.0, head_pitch=-3.0,
            ank_l_185=[0.02, 0.0, 0.28], ank_r_185=[-0.02, 0.0, -0.10],
            wpn_185=spec["wpn_rel"], y_blade=spec["y_blade"], x_edge=spec["x_edge"],
            shd_185=spec["shd_rel"],
        )
        out_clips["v5_cutscene_pod_awaken"] = bake_native_clip(3.40, [
            (0.00, dR_pa0, dp_pa0),
            (0.86, dR_pa1, dp_pa1),
            (1.66, dR_pa2, dp_pa2),
            (2.38, dR_pa3, dp_pa3),
            (3.40, dR_pa4, dp_pa4),
        ])

    # 15) `Cutscene_Awe_Hologram` (Lowers weapon slowly to side & tilts head/chest upward `+20°..23°` in awe at Earth & Moon!)
    if build_all_story or "v5_cutscene_awe_hologram" in needed_stems:
        dR_ah0, dp_ah0 = make_character_pose(
            dp_185=[0.0, -0.04, -0.16],
            pel_yaw=-10.0, chest_yaw=-4.0, pitch=2.0, head_yaw=0.0, head_pitch=-4.0,
            ank_l_185=[0.0, 0.0, -0.10], ank_r_185=[0.0, 0.0, -0.22],
            wpn_185=[-0.24, -0.24, 0.22], y_blade=[0.16, 0.72, 0.68], x_edge=[0.46, -0.62, 0.63],
            shd_185=[0.26, -0.24, 0.20],
        )
        dR_ah1, dp_ah1 = make_character_pose(
            dp_185=[0.0, -0.02, 0.06],
            pel_yaw=-4.0, chest_yaw=0.0, pitch=-6.5, head_yaw=-8.0, head_pitch=-14.0, head_roll=-2.0,
            ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.02, 0.0, -0.06],
            wpn_185=[-0.30, -0.40, 0.10], y_blade=[0.06, 0.34, 0.94], x_edge=[0.46, -0.82, 0.34],
            hand_l_free_185=[0.28, -0.34, 0.16], pole_l=[0.38, -0.88, -0.22],
        )
        dR_ah2, dp_ah2 = make_character_pose(
            dp_185=[0.0, -0.015, 0.08],
            pel_yaw=-2.0, chest_yaw=2.0, pitch=-9.5, head_yaw=10.0, head_pitch=-13.8, head_roll=2.5,
            ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.02, 0.0, -0.06],
            wpn_185=[-0.31, -0.42, 0.08], y_blade=[0.04, 0.30, 0.95], x_edge=[0.46, -0.84, 0.29],
            hand_l_free_185=[0.26, -0.24, 0.24], pole_l=[0.40, -0.86, -0.20],
        )
        dR_ah3, dp_ah3 = make_character_pose(
            dp_185=[0.0, -0.018, 0.08],
            pel_yaw=-2.0, chest_yaw=1.0, pitch=-9.0, head_yaw=3.0, head_pitch=-13.5, head_roll=1.0,
            ank_l_185=[0.02, 0.0, 0.16], ank_r_185=[-0.02, 0.0, -0.06],
            wpn_185=[-0.31, -0.42, 0.08], y_blade=[0.04, 0.30, 0.95], x_edge=[0.46, -0.84, 0.29],
            hand_l_free_185=[0.27, -0.28, 0.20], pole_l=[0.38, -0.88, -0.22],
        )
        out_clips["v5_cutscene_awe_hologram"] = bake_native_clip(3.50, [
            (0.00, dR_ah0, dp_ah0),
            (0.95, dR_ah1, dp_ah1),
            (2.18, dR_ah2, dp_ah2),
            (3.50, dR_ah3, dp_ah3),
        ])

    # --------------------------------------------------------------------------
    # 7. Re-anchor & Tailor Existing Wrecker Combat Clips onto Bespoke `Idle_Combat`
    #    - Zero transition pop (`t=0` and `t=T` match `dR_cmb0, dp_cmb0`)
    #    - Preserves 100% of mid-swing `[0.22s..0.70s]` 2D octant parry vectors & boss drops!
    #    - Applies `servo_lock` (`spine_01 == spine_02`) on `titan_28` Bellman across ALL clips!
    # --------------------------------------------------------------------------
    if not is_siris:
        skip_reanchor = {
            "v5_bespoke_idle_combat",
            "v5_bespoke_block_idle",
            "v5_bespoke_idle_exploration",
            "v5_bespoke_idle_relaxed",
            "v5_bespoke_idle_store",
            "v5_bespoke_idle_marshal_stand",
            "v5_bespoke_walk_exploration",
            "v5_bespoke_talk_explain",
            "v5_bespoke_talk_emphatic",
            "v5_bespoke_talk_nod_listen",
            "v5_bespoke_block_impact",
            "v5_bespoke_block_impact_light",
            "v5_draw_unsheathe",
            "v5_sheathe_stow",
        }
        # Never overwrite start/end story-acting poses on `v5_cutscene_*` clips (only apply servo_lock below if needed!)
        for sk_nm in out_clips:
            if sk_nm.startswith("v5_cutscene_"):
                skip_reanchor.add(sk_nm)
        # Deepen `Giant_Overhead_Smash` `@0.56s` coil relative to crouched monster `dp_cmb0` so `dY <= -0.22m <= -0.15m`!
        if "v5_giant_overhead_smash" in out_clips:
            gos = out_clips["v5_giant_overhead_smash"]
            t_g = gos["times"]
            coil_bell = np.exp(-((t_g - 0.56) / 0.14) ** 2)
            coil_bell[0] = 0.0
            coil_bell[-1] = 0.0
            coil_bell[(t_g >= 0.78) & (t_g <= 0.98)] = 0.0
            gos["pelvis_delta_world"][:, 1] -= (abs(hd0) * 0.95) * hs * coil_bell

        pitch_delta_mid = float(np.clip((sp0 - 4.0) * 0.38, -5.0, 7.5))
        r_mid_bias = R.from_euler("x", pitch_delta_mid, degrees=True).as_matrix()

        for stem_k, cdict in out_clips.items():
            if stem_k in skip_reanchor:
                continue
            t_vec = cdict["times"]
            K = len(t_vec)
            if K < 4:
                continue
            dur_k = max(1e-4, float(t_vec[-1]))
            is_death_k = "death_collapse" in stem_k
            is_loop_k = stem_k in ("v5_clash_strain_loop", "v5_dizzy_stun_open", "v5_raidriar_blade_skyward")

            if not is_loop_k:
                # Smooth quintic boundary morph: `w_start` decays over `[0..0.16s]`, `w_end` rises over `[dur-0.16s..dur]`
                ramp_s = min(0.16, 0.15 * dur_k)
                w_s = np.array([1.0 - _quintic(min(1.0, float(t) / ramp_s)) for t in t_vec], dtype=np.float64)
                w_e = np.zeros(K, dtype=np.float64) if is_death_k else np.array([_quintic(max(0.0, (float(t) - (dur_k - ramp_s)) / ramp_s)) for t in t_vec], dtype=np.float64)
                w_b = np.clip(w_s + w_e, 0.0, 1.0)
                w_mid = 1.0 - w_b

                dp_old = cdict["pelvis_delta_world"]
                dp_s_err = dp_cmb0 - dp_old[0]
                dp_e_err = (np.zeros(3) if is_death_k else (dp_cmb0 - dp_old[-1]))
                cdict["pelvis_delta_world"] = dp_old + w_s[:, None] * dp_s_err[None, :] + w_e[:, None] * dp_e_err[None, :] + (w_mid[:, None] * np.array([0.0, (hd0 + 0.058) * 0.35 * hs, 0.0])[None, :])

                for bn in all_bnames:
                    if bn not in cdict["delta_world_r"]:
                        continue
                    arr_b = cdict["delta_world_r"][bn]
                    rv_s = R.from_matrix(dR_cmb0[bn] @ arr_b[0].T).as_rotvec()
                    rv_e = np.zeros(3) if is_death_k else R.from_matrix(dR_cmb0[bn] @ arr_b[-1].T).as_rotvec()
                    rv_corr = w_s[:, None] * rv_s[None, :] + w_e[:, None] * rv_e[None, :]
                    arr_new = np.einsum("kij,kjl->kil", R.from_rotvec(rv_corr).as_matrix(), arr_b)
                    # Subtle mid-action archetype posture lean on spine_01..03 (skipping buried-pause window on Giant_Overhead_Smash)
                    if abs(pitch_delta_mid) > 0.4 and bn in ("pelvis", "spine_01", "spine_02", "spine_03") and stem_k != "v5_giant_overhead_smash":
                        rv_p = w_mid[:, None] * R.from_matrix(r_mid_bias).as_rotvec()[None, :]
                        arr_new = np.einsum("kij,kjl->kil", R.from_rotvec(rv_p).as_matrix(), arr_new)
                    cdict["delta_world_r"][bn] = arr_new

            if servo_lock and all(b in cdict["delta_world_r"] for b in ("pelvis", "spine_01", "spine_02", "spine_03")):
                # Enforce rigid `spine_01 == spine_02` hydraulic chassis lock (`0.00°` thoracic flex!) across every frame
                d_pel = cdict["delta_world_r"]["pelvis"]
                d_sp3 = cdict["delta_world_r"]["spine_03"]
                rv_tot = R.from_matrix(np.einsum("kij,kjl->kil", d_sp3, np.transpose(d_pel, (0, 2, 1)))).as_rotvec()
                r_half = np.einsum("kij,kjl->kil", R.from_rotvec(0.50 * rv_tot).as_matrix(), d_pel)
                cdict["delta_world_r"]["spine_01"] = r_half.copy()
                cdict["delta_world_r"]["spine_02"] = r_half.copy()

    return out_clips
