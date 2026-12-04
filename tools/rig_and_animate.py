#!/usr/bin/env python3
"""
24-Bone Skeletal Rig & V2 Biomechanical Motion-Matched Animation Library (`tools/rig_and_animate.py`)
Exclusive Owner: @enemies-bosses

V2 Overhaul — 1:1 Parity with 2010 iOS Unreal Engine 3 Gameplay Footage:
  - Canonical 24-bone hierarchy (`BONE_NAMES` 0..23 matching `docs/CONTRACTS.md` Sec 2:
    `5:Head`, `10:ShieldMount.L`, `15:WeaponMount.R`, Stab sockets `5,3,6,12,2,17`).
  - Motion-matched `Idle_Combat` (`step_177_shot_1_combat_378s.png`):
    Athletic lowered crouch (`dy = -0.11m`, knees `28°–32°`), three-quarter orthodox shield-lead
    stance (`Hips + Spine + Chest` coiled `-52°` so Left shield shoulder leads toward the Wrecker
    showing interior wood planks/straps to the over-the-shoulder camera while Right sword arm
    coils poised at right hip, and `Neck + Head` counter-turned `+50°` locking eyes on the foe).
  - 3rd-Person `Idle_Exploration` & 9-keyframe weighted `Walk_Exploration` (`step_356_shot_1/2`).
  - 6-keyframe kinetic-whip `Slash_*` & `Slash_Diag_*` (`Anticipation Coil -> 95° Full-Torso Whip
    & Lunge -> Hit-Stop Follow-Through -> Chamber Recovery` matching `step_361_shot_4_ib1_combo_4.png`).
  - Face-clutching `Dizzy_Stun_Open` (`step_234_shot_1_blue_stab_circle_1.png`), athletic lunge
    `Parry_Deflect` (`step_201_shot_4_troll_super_4_533s.png`), deep slip-weave `Dodge_Left/Right`,
    sliding `Block_Impact`, and 5-stage UE3 `Death_Collapse`.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, List, Tuple

import numpy as np
import pygltflib

# Exact 24-bone contract (`docs/CONTRACTS.md` Sec 2 & `public/js/engine/gltf_loader.js`)
BONE_NAMES: List[str] = [
    "Root",           # 0
    "Hips",           # 1
    "Spine",          # 2  (stomach Stab socket)
    "Chest",          # 3  (chest Stab socket)
    "Neck",           # 4
    "Head",           # 5  (Helmet mount & head Stab socket)
    "Clavicle.L",     # 6  (left_shoulder Stab socket)
    "UpperArm.L",     # 7
    "ForeArm.L",      # 8
    "Hand.L",         # 9
    "ShieldMount.L",  # 10 (Shield / Offhand blade mount)
    "Clavicle.R",     # 11
    "UpperArm.R",     # 12 (right_rib Stab socket)
    "ForeArm.R",      # 13
    "Hand.R",         # 14
    "WeaponMount.R",  # 15 (Primary Sword/Weapon mount, +Y along blade)
    "Thigh.L",        # 16
    "Shin.L",         # 17 (left_knee Stab socket)
    "Foot.L",         # 18
    "Toe.L",          # 19
    "Thigh.R",        # 20
    "Shin.R",         # 21
    "Foot.R",         # 22
    "Toe.R",          # 23
]

BONE_IDX: Dict[str, int] = {name: i for i, name in enumerate(BONE_NAMES)}

BONE_PARENTS: List[int] = [
    -1,  # 0 Root
    0,   # 1 Hips
    1,   # 2 Spine
    2,   # 3 Chest
    3,   # 4 Neck
    4,   # 5 Head
    3,   # 6 Clavicle.L
    6,   # 7 UpperArm.L
    7,   # 8 ForeArm.L
    8,   # 9 Hand.L
    8,   # 10 ShieldMount.L (mounted on outer/front left forearm!)
    3,   # 11 Clavicle.R
    11,  # 12 UpperArm.R
    12,  # 13 ForeArm.R
    13,  # 14 Hand.R
    14,  # 15 WeaponMount.R (mounted inside closed right fist!)
    1,   # 16 Thigh.L
    16,  # 17 Shin.L
    17,  # 18 Foot.L
    18,  # 19 Toe.L
    1,   # 20 Thigh.R
    20,  # 21 Shin.R
    21,  # 22 Foot.R
    22,  # 23 Toe.R
]


def quat_from_euler_xyz(rx_deg: float = 0.0, ry_deg: float = 0.0, rz_deg: float = 0.0) -> np.ndarray:
    """Intrinsic XYZ Euler angles (degrees) -> normalized quaternion [x, y, z, w]."""
    hx = math.radians(rx_deg) * 0.5
    hy = math.radians(ry_deg) * 0.5
    hz = math.radians(rz_deg) * 0.5
    cx, sx = math.cos(hx), math.sin(hx)
    cy, sy = math.cos(hy), math.sin(hy)
    cz, sz = math.cos(hz), math.sin(hz)
    w = cx * cy * cz - sx * sy * sz
    x = sx * cy * cz + cx * sy * sz
    y = cx * sy * cz - sx * cy * sz
    z = cx * cy * sz + sx * sy * cz
    q = np.array([x, y, z, w], dtype=np.float32)
    n = float(np.linalg.norm(q))
    return q / n if n > 1e-8 else np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32)


def quat_mul(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ax, ay, az, aw = float(a[0]), float(a[1]), float(a[2]), float(a[3])
    bx, by, bz, bw = float(b[0]), float(b[1]), float(b[2]), float(b[3])
    q = np.array([
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ], dtype=np.float32)
    n = float(np.linalg.norm(q))
    return q / n if n > 1e-8 else np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32)


def quat_to_mat4(q: np.ndarray) -> np.ndarray:
    x, y, z, w = float(q[0]), float(q[1]), float(q[2]), float(q[3])
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    m = np.eye(4, dtype=np.float32)
    m[0, 0] = 1.0 - 2.0 * (yy + zz)
    m[0, 1] = 2.0 * (xy - wz)
    m[0, 2] = 2.0 * (xz + wy)
    m[1, 0] = 2.0 * (xy + wz)
    m[1, 1] = 1.0 - 2.0 * (xx + zz)
    m[1, 2] = 2.0 * (yz - wx)
    m[2, 0] = 2.0 * (xz - wy)
    m[2, 1] = 2.0 * (yz + wx)
    m[2, 2] = 1.0 - 2.0 * (xx + yy)
    return m


def trs_to_mat4(t: np.ndarray, r: np.ndarray, s: np.ndarray | None = None) -> np.ndarray:
    m = quat_to_mat4(r)
    if s is not None:
        m[0, :3] *= float(s[0])
        m[1, :3] *= float(s[1])
        m[2, :3] *= float(s[2])
    m[0, 3], m[1, 3], m[2, 3] = float(t[0]), float(t[1]), float(t[2])
    return m


@dataclass
class RigSkeletonSpec:
    rig_id: str
    scale: float
    hips_y: float
    spine_dy: float
    chest_dy: float
    neck_dy: float
    head_dy: float
    clavicle_x: float
    clavicle_dy: float
    shoulder_x: float
    upper_arm_len: float
    fore_arm_len: float
    hip_x: float
    thigh_len: float
    shin_len: float
    foot_y: float
    toe_dz: float
    torso_width: float
    torso_depth: float
    limb_bulk: float
    head_scale: float
    local_translations: List[np.ndarray]
    local_rotations: List[np.ndarray]
    world_bind_positions: List[np.ndarray]
    world_bind_matrices: List[np.ndarray]
    inverse_bind_matrices_col: np.ndarray


def build_skeleton_spec(rig_id: str, total_scale: float = 1.0) -> RigSkeletonSpec:
    """
    Constructs heroic UE3 anatomical 24-bone world/local bind poses for a character facing +Z
    (-X = Character Right / Sword side; +X = Character Left / Shield side; +Y = Up).
    """
    presets = {
        "PLAYER_KNIGHT": dict(
            hips_y=0.95, spine_dy=0.17, chest_dy=0.18, neck_dy=0.25, head_dy=0.09,
            clav_x=0.088, clav_dy=0.21, shld_x=0.152, uarm=0.29, farm=0.26,
            hip_x=0.116, thigh=0.425, shin=0.425, foot_y=0.10, toe_dz=0.145,
            tw=0.215, td=0.142, bulk=1.04, hscale=1.00,
        ),
        "RIG_A_KNIGHT": dict(
            hips_y=0.95, spine_dy=0.17, chest_dy=0.18, neck_dy=0.25, head_dy=0.09,
            clav_x=0.092, clav_dy=0.21, shld_x=0.156, uarm=0.29, farm=0.26,
            hip_x=0.118, thigh=0.425, shin=0.425, foot_y=0.10, toe_dz=0.145,
            tw=0.220, td=0.146, bulk=1.06, hscale=1.00,
        ),
        "RIG_B_BRUTE": dict(
            hips_y=0.94, spine_dy=0.18, chest_dy=0.19, neck_dy=0.27, head_dy=0.09,
            clav_x=0.115, clav_dy=0.23, shld_x=0.186, uarm=0.30, farm=0.28,
            hip_x=0.138, thigh=0.42, shin=0.41, foot_y=0.11, toe_dz=0.16,
            tw=0.265, td=0.182, bulk=1.30, hscale=0.98,
        ),
        "RIG_C_DUAL": dict(
            hips_y=0.96, spine_dy=0.17, chest_dy=0.18, neck_dy=0.24, head_dy=0.09,
            clav_x=0.085, clav_dy=0.20, shld_x=0.140, uarm=0.29, farm=0.27,
            hip_x=0.112, thigh=0.435, shin=0.425, foot_y=0.10, toe_dz=0.14,
            tw=0.198, td=0.134, bulk=0.96, hscale=1.04,
        ),
        "RIG_D_GIANT": dict(
            hips_y=0.92, spine_dy=0.19, chest_dy=0.21, neck_dy=0.30, head_dy=0.10,
            clav_x=0.135, clav_dy=0.25, shld_x=0.218, uarm=0.33, farm=0.31,
            hip_x=0.158, thigh=0.41, shin=0.40, foot_y=0.11, toe_dz=0.18,
            tw=0.305, td=0.220, bulk=1.48, hscale=1.00,
        ),
        "RIG_E_MECH": dict(
            hips_y=0.94, spine_dy=0.18, chest_dy=0.20, neck_dy=0.29, head_dy=0.09,
            clav_x=0.128, clav_dy=0.24, shld_x=0.208, uarm=0.32, farm=0.30,
            hip_x=0.154, thigh=0.42, shin=0.41, foot_y=0.11, toe_dz=0.17,
            tw=0.285, td=0.204, bulk=1.42, hscale=1.02,
        ),
    }
    p = presets.get(rig_id, presets["RIG_A_KNIGHT"])
    s = float(total_scale)

    hips_y = p["hips_y"] * s
    spine_dy = p["spine_dy"] * s
    chest_dy = p["chest_dy"] * s
    neck_dy = p["neck_dy"] * s
    head_dy = p["head_dy"] * s
    clav_x = p["clav_x"] * s
    clav_dy = p["clav_dy"] * s
    shld_x = p["shld_x"] * s
    uarm = p["uarm"] * s
    farm = p["farm"] * s
    hip_x = p["hip_x"] * s
    thigh = p["thigh"] * s
    shin = p["shin"] * s
    foot_y = p["foot_y"] * s
    toe_dz = p["toe_dz"] * s

    local_t = [np.zeros(3, dtype=np.float32) for _ in range(24)]
    local_r = [np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32) for _ in range(24)]

    local_t[0] = np.array([0.0, 0.0, 0.0], dtype=np.float32)             # Root
    local_t[1] = np.array([0.0, hips_y, 0.0], dtype=np.float32)          # Hips
    local_t[2] = np.array([0.0, spine_dy, 0.0], dtype=np.float32)        # Spine
    local_t[3] = np.array([0.0, chest_dy, 0.0], dtype=np.float32)        # Chest
    local_t[4] = np.array([0.0, neck_dy, 0.0], dtype=np.float32)         # Neck
    local_t[5] = np.array([0.0, head_dy, 0.012 * s], dtype=np.float32)   # Head

    # Left Arm (+X side when character faces +Z)
    local_t[6] = np.array([clav_x, clav_dy, 0.0], dtype=np.float32)      # Clavicle.L
    local_t[7] = np.array([shld_x, 0.0, 0.0], dtype=np.float32)          # UpperArm.L
    local_t[8] = np.array([0.0, -uarm, 0.02 * s], dtype=np.float32)      # ForeArm.L
    local_t[9] = np.array([0.0, -farm, 0.02 * s], dtype=np.float32)      # Hand.L
    # ShieldMount.L (10): outer-front left forearm; +Z faces outward-forward for shd_XX.glb,
    # so the wooden/strapped back of shd_XX.glb (-Z) faces inward toward Renn & over-shoulder camera!
    if rig_id == "RIG_C_DUAL":
        local_t[10] = np.array([0.0, -farm, 0.03 * s], dtype=np.float32)
        local_r[10] = quat_from_euler_xyz(78.0, 0.0, 0.0)
    else:
        local_t[10] = np.array([0.068 * s * p["bulk"], -0.54 * farm, 0.048 * s], dtype=np.float32)
        local_r[10] = quat_from_euler_xyz(0.0, 56.0, 0.0)

    # Right Sword Arm (-X side when character faces +Z)
    local_t[11] = np.array([-clav_x, clav_dy, 0.0], dtype=np.float32)    # Clavicle.R
    local_t[12] = np.array([-shld_x, 0.0, 0.0], dtype=np.float32)        # UpperArm.R
    local_t[13] = np.array([0.0, -uarm, 0.02 * s], dtype=np.float32)     # ForeArm.R
    local_t[14] = np.array([0.0, -farm, 0.02 * s], dtype=np.float32)     # Hand.R
    # WeaponMount.R (15): inside right fist; +78° X rotation points blade (+Y) forward-up!
    local_t[15] = np.array([0.0, -0.025 * s, 0.032 * s], dtype=np.float32)
    local_r[15] = quat_from_euler_xyz(78.0, 0.0, 0.0)

    # Left Leg (+X) & Right Leg (-X)
    local_t[16] = np.array([hip_x, -0.03 * s, 0.0], dtype=np.float32)    # Thigh.L
    local_t[17] = np.array([0.0, -thigh, 0.0], dtype=np.float32)         # Shin.L
    local_t[18] = np.array([0.0, -shin, 0.0], dtype=np.float32)          # Foot.L
    local_t[19] = np.array([0.0, -foot_y * 0.45, toe_dz], dtype=np.float32)  # Toe.L

    local_t[20] = np.array([-hip_x, -0.03 * s, 0.0], dtype=np.float32)   # Thigh.R
    local_t[21] = np.array([0.0, -thigh, 0.0], dtype=np.float32)         # Shin.R
    local_t[22] = np.array([0.0, -shin, 0.0], dtype=np.float32)          # Foot.R
    local_t[23] = np.array([0.0, -foot_y * 0.45, toe_dz], dtype=np.float32)  # Toe.R

    world_mats: List[np.ndarray] = [np.eye(4, dtype=np.float32) for _ in range(24)]
    world_pos: List[np.ndarray] = [np.zeros(3, dtype=np.float32) for _ in range(24)]
    ibms_col = np.zeros((24, 16), dtype=np.float32)

    for j in range(24):
        lm = trs_to_mat4(local_t[j], local_r[j])
        parent = BONE_PARENTS[j]
        wm = lm if parent < 0 else (world_mats[parent] @ lm)
        world_mats[j] = wm
        world_pos[j] = wm[:3, 3].copy()
        ibm_row = np.linalg.inv(wm).astype(np.float32)
        ibms_col[j] = ibm_row.T.reshape(16)

    return RigSkeletonSpec(
        rig_id=rig_id,
        scale=s,
        hips_y=hips_y,
        spine_dy=spine_dy,
        chest_dy=chest_dy,
        neck_dy=neck_dy,
        head_dy=head_dy,
        clavicle_x=clav_x,
        clavicle_dy=clav_dy,
        shoulder_x=shld_x,
        upper_arm_len=uarm,
        fore_arm_len=farm,
        hip_x=hip_x,
        thigh_len=thigh,
        shin_len=shin,
        foot_y=foot_y,
        toe_dz=toe_dz,
        torso_width=p["tw"] * s,
        torso_depth=p["td"] * s,
        limb_bulk=p["bulk"],
        head_scale=p["hscale"] * s,
        local_translations=local_t,
        local_rotations=local_r,
        world_bind_positions=world_pos,
        world_bind_matrices=world_mats,
        inverse_bind_matrices_col=ibms_col,
    )


def _make_pose_helper(skel: RigSkeletonSpec):
    """Returns a clean builder for keyframe poses parameterized as delta Euler rotations & Hips offsets."""

    def rot(bone_name: str, rx: float = 0.0, ry: float = 0.0, rz: float = 0.0) -> Tuple[int, np.ndarray]:
        idx = BONE_IDX[bone_name]
        dq = quat_from_euler_xyz(rx, ry, rz)
        return idx, quat_mul(skel.local_rotations[idx], dq)

    def hips_t(dx: float = 0.0, dy: float = 0.0, dz: float = 0.0) -> np.ndarray:
        s = skel.scale
        base = skel.local_translations[1]
        return np.array([base[0] + dx * s, base[1] + dy * s, base[2] + dz * s], dtype=np.float32)

    return rot, hips_t


def _guard_pose(skel: RigSkeletonSpec, style: str = "sword_shield") -> Dict[str, Tuple]:
    """
    1:1 UE3 Motion-Matched Ebbsworn Combat Ready Stance (`step_177_shot_1_combat_378s.png`):
      - Player (`PLAYER_KNIGHT`) & Sword-Shield Knights coil into an athletic three-quarter
        shield-lead crouch (`hips dy = -0.115m`, knees bent `26°–32°`, cumulative torso yaw `-50°`
        so the Left shield shoulder leads forward toward `+Z` showing interior shield straps to
        the rear-right camera while the Right sword arm chambers low & coiled at the right hip,
        and `Neck + Head` counter-yaw `+48°` to lock eyes straight down `+Z`!).
    """
    if style == "dual":
        return {
            "hips_pos": (0.0, -0.11, 0.0),
            "Hips": (8.0, -24.0, -2.0),
            "Spine": (10.0, -8.0, -2.0),
            "Chest": (10.0, -10.0, -2.0),
            "Neck": (-6.0, 18.0, 1.0),
            "Head": (-8.0, 22.0, 2.0),
            "Clavicle.R": (4.0, -10.0, -4.0),
            "UpperArm.R": (-34.0, -22.0, -28.0),
            "ForeArm.R": (-58.0, 16.0, 14.0),
            "Hand.R": (-10.0, 0.0, -8.0),
            "Clavicle.L": (4.0, 10.0, 4.0),
            "UpperArm.L": (-46.0, 24.0, 26.0),
            "ForeArm.L": (-64.0, -18.0, -14.0),
            "Hand.L": (-8.0, 0.0, 8.0),
            "Thigh.L": (-28.0, 14.0, 6.0),
            "Shin.L": (34.0, 0.0, 0.0),
            "Foot.L": (-8.0, 10.0, 0.0),
            "Thigh.R": (16.0, -12.0, -7.0),
            "Shin.R": (26.0, 0.0, 0.0),
            "Foot.R": (-30.0, -14.0, 0.0),
        }
    if style == "giant":
        # Massive hunched predatory giant/mech stance (`step_201` & `step_246`)
        return {
            "hips_pos": (0.0, -0.09, 0.0),
            "Hips": (6.0, -18.0, -2.0),
            "Spine": (12.0, -6.0, 0.0),
            "Chest": (14.0, -8.0, 0.0),
            "Neck": (-8.0, 12.0, 0.0),
            "Head": (-12.0, 18.0, 2.0),
            "Clavicle.R": (4.0, -8.0, -6.0),
            "UpperArm.R": (-26.0, -14.0, -26.0),
            "ForeArm.R": (-46.0, 12.0, 8.0),
            "Clavicle.L": (4.0, 8.0, 6.0),
            "UpperArm.L": (-30.0, 18.0, 24.0),
            "ForeArm.L": (-44.0, -14.0, -8.0),
            "Thigh.L": (-24.0, 10.0, 8.0),
            "Shin.L": (30.0, 0.0, 0.0),
            "Foot.L": (-8.0, 8.0, 0.0),
            "Thigh.R": (12.0, -10.0, -8.0),
            "Shin.R": (22.0, 0.0, 0.0),
            "Foot.R": (-26.0, -12.0, 0.0),
        }
    # Player & Sword/Shield Knight (`step_177_shot_1_combat_378s.png`!)
    is_player = (skel.rig_id == "PLAYER_KNIGHT")
    hip_yaw = -28.0 if is_player else -22.0
    spn_yaw = -12.0 if is_player else -8.0
    chs_yaw = -12.0 if is_player else -8.0
    nck_yaw = 22.0 if is_player else 16.0
    hed_yaw = 26.0 if is_player else 20.0
    return {
        "hips_pos": (0.0, -0.115, 0.0),
        "Hips": (7.0, hip_yaw, -3.0),
        "Spine": (8.0, spn_yaw, -2.0),
        "Chest": (7.0, chs_yaw, -2.0),
        "Neck": (-5.0, nck_yaw, 1.5),
        "Head": (-6.0, hed_yaw, 2.5),
        "Clavicle.L": (2.0, 12.0, 4.0),
        "UpperArm.L": (-48.0, 22.0, 16.0),
        "ForeArm.L": (-58.0, -24.0, -10.0),
        "Hand.L": (-6.0, 8.0, 6.0),
        "Clavicle.R": (2.0, -10.0, -4.0),
        "UpperArm.R": (12.0, -16.0, -24.0),
        "ForeArm.R": (-54.0, 14.0, 16.0),
        "Hand.R": (-14.0, 0.0, -10.0),
        "Thigh.L": (-28.0, 18.0, 6.0),
        "Shin.L": (30.0, 0.0, 0.0),
        "Foot.L": (-4.0, 12.0, 0.0),
        "Thigh.R": (16.0, -14.0, -8.0),
        "Shin.R": (26.0, 0.0, 0.0),
        "Foot.R": (-32.0, -16.0, 0.0),
    }


def _merge_pose(base: Dict, overrides: Dict) -> Dict:
    out = dict(base)
    out.update(overrides)
    return out


def build_animation_specifications(skel: RigSkeletonSpec, titan_id: str | None = None) -> List[Dict]:
    """
    Generates the complete V2 motion-matched skeletal animation clip suite for `skel.rig_id`
    (plus boss-specific signature clips for the Keeper, Rigger, Giants & Bellman).
    """
    style = (
        "dual" if skel.rig_id == "RIG_C_DUAL"
        else "giant" if skel.rig_id in ("RIG_D_GIANT", "RIG_E_MECH")
        else "sword_shield"
    )
    g = _guard_pose(skel, style)
    clips: List[Dict] = []

    # 1. Idle_Combat (5-keyframe organic breathing, ribcage heave & subtle knee poise)
    g_shift = _merge_pose(g, {
        "hips_pos": (-0.012, -0.102, 0.012),
        "Spine": (6.5, g["Spine"][1] + 2.0, -1.5),
        "Chest": (5.0, g["Chest"][1] + 3.0, -1.0),
        "UpperArm.L": (g["UpperArm.L"][0] - 4.0, g["UpperArm.L"][1] + 2.0, g["UpperArm.L"][2] + 2.0),
        "UpperArm.R": (g["UpperArm.R"][0] - 3.0, g["UpperArm.R"][1] + 2.0, g["UpperArm.R"][2] - 2.0),
    })
    g_settle = _merge_pose(g, {
        "hips_pos": (0.010, -0.124, -0.008),
        "Spine": (9.0, g["Spine"][1] - 1.5, -2.5),
        "Chest": (8.5, g["Chest"][1] - 2.0, -2.5),
        "Shin.L": (g["Shin.L"][0] + 3.0, 0.0, 0.0),
        "Shin.R": (g["Shin.R"][0] + 2.5, 0.0, 0.0),
    })
    clips.append({
        "name": "Idle_Combat",
        "times": [0.0, 0.45, 0.90, 1.35, 1.80],
        "poses": [g, g_shift, g, g_settle, g],
    })

    # 2. Idle_Exploration (`step_356_shot_1/2` — 3rd-person standing vista poise with stowed gear on back)
    exp_idle0 = {
        "hips_pos": (0.0, -0.025, 0.0),
        "Hips": (2.0, -10.0, -1.5),
        "Spine": (3.0, -4.0, 0.0),
        "Chest": (3.0, -4.0, 0.0),
        "Neck": (-2.0, 8.0, 0.0),
        "Head": (-2.0, 10.0, 1.0),
        "Clavicle.L": (0.0, 4.0, 2.0),
        "UpperArm.L": (4.0, 8.0, 11.0),
        "ForeArm.L": (-22.0, -8.0, -4.0),
        "Hand.L": (-4.0, 0.0, 4.0),
        "Clavicle.R": (0.0, -4.0, -2.0),
        "UpperArm.R": (6.0, -8.0, -11.0),
        "ForeArm.R": (-24.0, 8.0, 4.0),
        "Hand.R": (-4.0, 0.0, -4.0),
        "Thigh.L": (-8.0, 6.0, 3.0),
        "Shin.L": (12.0, 0.0, 0.0),
        "Foot.L": (-4.0, 6.0, 0.0),
        "Thigh.R": (6.0, -6.0, -3.0),
        "Shin.R": (10.0, 0.0, 0.0),
        "Foot.R": (-14.0, -6.0, 0.0),
    }
    exp_idle1 = _merge_pose(exp_idle0, {
        "hips_pos": (0.0, -0.016, 0.005),
        "Chest": (1.5, -2.0, 0.0),
        "Head": (-3.5, 14.0, 1.5),
        "UpperArm.L": (2.0, 8.0, 12.5),
        "UpperArm.R": (4.0, -8.0, -12.5),
    })
    clips.append({
        "name": "Idle_Exploration",
        "times": [0.0, 1.1, 2.2],
        "poses": [exp_idle0, exp_idle1, exp_idle0],
    })

    # 3. Intro_Taunt (dramatic UE3 chest-open challenge roar & blade flourish)
    taunt_coil = _merge_pose(g, {
        "hips_pos": (0.0, -0.14, -0.03),
        "Spine": (14.0, -18.0, 0.0),
        "Chest": (16.0, -22.0, 0.0),
        "UpperArm.R": (18.0, -26.0, -30.0),
        "ForeArm.R": (-72.0, 18.0, 12.0),
    })
    taunt_open = _merge_pose(g, {
        "hips_pos": (0.0, -0.02, 0.04),
        "Hips": (-4.0, 0.0, 0.0),
        "Spine": (-10.0, 4.0, 0.0),
        "Chest": (-16.0, 8.0, 0.0),
        "Neck": (-8.0, -4.0, 0.0),
        "Head": (-14.0, -4.0, 0.0),
        "UpperArm.R": (-88.0, -38.0, -58.0),
        "ForeArm.R": (-18.0, 26.0, 0.0),
        "UpperArm.L": (-40.0, 48.0, 52.0),
        "ForeArm.L": (-24.0, 0.0, 0.0),
    })
    taunt_slam = _merge_pose(g, {
        "hips_pos": (0.0, -0.13, 0.06),
        "Spine": (14.0, 10.0, 0.0),
        "Chest": (18.0, 18.0, 0.0),
        "Head": (-8.0, -16.0, 0.0),
        "UpperArm.R": (-54.0, 24.0, -10.0),
        "ForeArm.R": (-68.0, 0.0, 22.0),
    })
    clips.append({
        "name": "Intro_Taunt",
        "times": [0.0, 0.28, 0.68, 1.15, 1.60],
        "poses": [g, taunt_coil, taunt_open, taunt_slam, g],
    })

    # 4. Walk_Exploration (9-keyframe weighted armored stride cycle)
    w_contact_l = _merge_pose(exp_idle0, {
        "hips_pos": (0.0, -0.028, 0.0),
        "Hips": (3.0, -8.0, 2.0), "Spine": (4.0, 4.0, -1.0), "Chest": (4.0, 8.0, -1.5), "Head": (-2.0, -4.0, 0.0),
        "UpperArm.L": (20.0, 6.0, 11.0), "ForeArm.L": (-24.0, 0.0, 0.0),
        "UpperArm.R": (-24.0, -6.0, -11.0), "ForeArm.R": (-34.0, 0.0, 0.0),
        "Thigh.L": (-28.0, 2.0, 1.0), "Shin.L": (10.0, 0.0, 0.0), "Foot.L": (12.0, 0.0, 0.0),
        "Thigh.R": (22.0, -2.0, -1.0), "Shin.R": (24.0, 0.0, 0.0), "Foot.R": (-26.0, 0.0, 0.0),
    })
    w_down_l = _merge_pose(w_contact_l, {
        "hips_pos": (-0.012, -0.052, 0.0),
        "Thigh.L": (-18.0, 2.0, 1.0), "Shin.L": (24.0, 0.0, 0.0), "Foot.L": (-4.0, 0.0, 0.0),
        "Thigh.R": (12.0, -2.0, -1.0), "Shin.R": (46.0, 0.0, 0.0), "Foot.R": (-28.0, 0.0, 0.0),
    })
    w_pass_l = _merge_pose(w_contact_l, {
        "hips_pos": (-0.015, -0.012, 0.0),
        "Hips": (2.0, 0.0, 3.0), "Chest": (3.0, 0.0, -2.0),
        "UpperArm.L": (0.0, 6.0, 11.0), "UpperArm.R": (0.0, -6.0, -11.0),
        "Thigh.L": (-4.0, 2.0, 1.0), "Shin.L": (8.0, 0.0, 0.0), "Foot.L": (-4.0, 0.0, 0.0),
        "Thigh.R": (-16.0, -2.0, -1.0), "Shin.R": (54.0, 0.0, 0.0), "Foot.R": (-14.0, 0.0, 0.0),
    })
    w_up_l = _merge_pose(w_pass_l, {
        "hips_pos": (-0.006, 0.014, 0.0),
        "Hips": (2.0, 5.0, 1.0), "Chest": (3.0, -5.0, -1.0),
        "UpperArm.L": (-14.0, 6.0, 11.0), "UpperArm.R": (12.0, -6.0, -11.0),
        "Thigh.L": (12.0, 2.0, 1.0), "Shin.L": (14.0, 0.0, 0.0), "Foot.L": (-18.0, 0.0, 0.0),
        "Thigh.R": (-28.0, -2.0, -1.0), "Shin.R": (28.0, 0.0, 0.0), "Foot.R": (4.0, 0.0, 0.0),
    })
    w_contact_r = _merge_pose(exp_idle0, {
        "hips_pos": (0.0, -0.028, 0.0),
        "Hips": (3.0, 8.0, -2.0), "Spine": (4.0, -4.0, 1.0), "Chest": (4.0, -8.0, 1.5), "Head": (-2.0, 4.0, 0.0),
        "UpperArm.L": (-24.0, 6.0, 11.0), "ForeArm.L": (-34.0, 0.0, 0.0),
        "UpperArm.R": (20.0, -6.0, -11.0), "ForeArm.R": (-24.0, 0.0, 0.0),
        "Thigh.R": (-28.0, -2.0, -1.0), "Shin.R": (10.0, 0.0, 0.0), "Foot.R": (12.0, 0.0, 0.0),
        "Thigh.L": (22.0, 2.0, 1.0), "Shin.L": (24.0, 0.0, 0.0), "Foot.L": (-26.0, 0.0, 0.0),
    })
    w_down_r = _merge_pose(w_contact_r, {
        "hips_pos": (0.012, -0.052, 0.0),
        "Thigh.R": (-18.0, -2.0, -1.0), "Shin.R": (24.0, 0.0, 0.0), "Foot.R": (-4.0, 0.0, 0.0),
        "Thigh.L": (12.0, 2.0, 1.0), "Shin.L": (46.0, 0.0, 0.0), "Foot.L": (-28.0, 0.0, 0.0),
    })
    w_pass_r = _merge_pose(w_contact_r, {
        "hips_pos": (0.015, -0.012, 0.0),
        "Hips": (2.0, 0.0, -3.0), "Chest": (3.0, 0.0, 2.0),
        "UpperArm.L": (0.0, 6.0, 11.0), "UpperArm.R": (0.0, -6.0, -11.0),
        "Thigh.R": (-4.0, -2.0, -1.0), "Shin.R": (8.0, 0.0, 0.0), "Foot.R": (-4.0, 0.0, 0.0),
        "Thigh.L": (-16.0, 2.0, 1.0), "Shin.L": (54.0, 0.0, 0.0), "Foot.L": (-14.0, 0.0, 0.0),
    })
    w_up_r = _merge_pose(w_pass_r, {
        "hips_pos": (0.006, 0.014, 0.0),
        "Hips": (2.0, -5.0, -1.0), "Chest": (3.0, 5.0, 1.0),
        "UpperArm.R": (-14.0, -6.0, -11.0), "UpperArm.L": (12.0, 6.0, 11.0),
        "Thigh.R": (12.0, -2.0, -1.0), "Shin.R": (14.0, 0.0, 0.0), "Foot.R": (-18.0, 0.0, 0.0),
        "Thigh.L": (-28.0, 2.0, 1.0), "Shin.L": (28.0, 0.0, 0.0), "Foot.L": (4.0, 0.0, 0.0),
    })
    clips.append({
        "name": "Walk_Exploration",
        "times": [0.00, 0.125, 0.25, 0.375, 0.50, 0.625, 0.75, 0.875, 1.00],
        "poses": [w_contact_l, w_down_l, w_pass_l, w_up_l, w_contact_r, w_down_r, w_pass_r, w_up_r, w_contact_l],
    })

    # Helper to construct 6-keyframe biomechanical kinetic-whip sword slashes (`step_361_shot_4`!)
    def add_slash(names: List[str], coil_over: Dict, whip_over: Dict, follow_over: Dict | None = None, dur: float = 0.48):
        p_coil = _merge_pose(g, coil_over)
        p_whip = _merge_pose(g, whip_over)
        p_follow = _merge_pose(p_whip, follow_over or {"hips_pos": (p_whip["hips_pos"][0], p_whip["hips_pos"][1] - 0.015, p_whip["hips_pos"][2] + 0.025)})
        p_recov = _merge_pose(g, {
            "hips_pos": (0.0, -0.125, 0.05),
            "Hips": (8.0, 0.5 * (g["Hips"][1] + p_whip["Hips"][1]), 0.0),
            "Chest": (9.0, 0.5 * (g["Chest"][1] + p_whip["Chest"][1]), 0.0),
        })
        for nm in names:
            clips.append({
                "name": nm,
                "times": [0.0, dur * 0.24, dur * 0.50, dur * 0.66, dur * 0.84, dur],
                "poses": [g, p_coil, p_whip, p_follow, p_recov, g],
            })

    # 5-16. All 8 Directional Slashes (+ `Slash_Diag_*` aliases matching `public/js/combat/gestures.js`!)
    # Notice how `Slash_L2R` / `Slash_UL2DR` whip torso from `-52°` all the way to `+48°` (`100°` full-body whip!)
    # while sweeping `UpperArm.L` shield back as counterbalance — matching `step_361_shot_4_ib1_combo_4.png`!
    add_slash(
        ["Slash_L2R"],
        coil_over={
            "hips_pos": (-0.03, -0.145, -0.05),
            "Hips": (8.0, -38.0, -4.0), "Spine": (6.0, -22.0, -3.0), "Chest": (-4.0, -28.0, -4.0),
            "Neck": (-4.0, 28.0, 0.0), "Head": (-6.0, 32.0, 0.0),
            "Clavicle.R": (0.0, -18.0, -6.0), "UpperArm.R": (-82.0, -54.0, -54.0), "ForeArm.R": (-38.0, 0.0, -24.0),
            "UpperArm.L": (-54.0, 34.0, 12.0), "ForeArm.L": (-68.0, -28.0, -12.0),
        },
        whip_over={
            "hips_pos": (0.04, -0.125, 0.18),
            "Hips": (10.0, 24.0, 4.0), "Spine": (12.0, 18.0, 3.0), "Chest": (14.0, 28.0, 5.0),
            "Neck": (-6.0, -22.0, -2.0), "Head": (-8.0, -26.0, -2.0),
            "Clavicle.R": (4.0, 18.0, 4.0), "UpperArm.R": (-72.0, 58.0, 20.0), "ForeArm.R": (-10.0, 34.0, 44.0), "Hand.R": (22.0, 0.0, 28.0),
            "UpperArm.L": (-28.0, -26.0, 38.0), "ForeArm.L": (-44.0, -12.0, 10.0),
            "Thigh.L": (-36.0, 10.0, 6.0), "Shin.L": (44.0, 0.0, 0.0),
            "Thigh.R": (22.0, -12.0, -8.0), "Shin.R": (18.0, 0.0, 0.0),
        },
        follow_over={
            "hips_pos": (0.05, -0.135, 0.21),
            "Chest": (16.0, 34.0, 6.0),
            "UpperArm.R": (-70.0, 64.0, 24.0), "ForeArm.R": (-8.0, 38.0, 48.0),
        },
    )

    add_slash(
        ["Slash_R2L"],
        coil_over={
            "hips_pos": (0.03, -0.135, 0.02),
            "Hips": (8.0, 18.0, 3.0), "Spine": (8.0, 16.0, 2.0), "Chest": (10.0, 26.0, 4.0),
            "Neck": (-4.0, -22.0, 0.0), "Head": (-6.0, -26.0, 0.0),
            "UpperArm.R": (-66.0, 56.0, 16.0), "ForeArm.R": (-76.0, 32.0, 36.0),
            "UpperArm.L": (-32.0, -18.0, 32.0),
        },
        whip_over={
            "hips_pos": (-0.04, -0.125, 0.16),
            "Hips": (8.0, -32.0, -4.0), "Spine": (8.0, -20.0, -3.0), "Chest": (10.0, -28.0, -5.0),
            "Neck": (-4.0, 26.0, 2.0), "Head": (-6.0, 30.0, 2.0),
            "Clavicle.R": (0.0, -18.0, -6.0), "UpperArm.R": (-76.0, -58.0, -48.0), "ForeArm.R": (-10.0, -26.0, -36.0), "Hand.R": (24.0, 0.0, -32.0),
            "UpperArm.L": (-56.0, 36.0, 18.0), "ForeArm.L": (-64.0, -26.0, -12.0),
            "Thigh.L": (-34.0, 16.0, 6.0), "Shin.L": (40.0, 0.0, 0.0),
        },
    )

    add_slash(
        ["Slash_U2D"],
        coil_over={
            "hips_pos": (0.0, -0.04, -0.06),
            "Hips": (-4.0, -22.0, 0.0), "Spine": (-14.0, -8.0, 0.0), "Chest": (-20.0, -12.0, 0.0),
            "Neck": (6.0, 16.0, 0.0), "Head": (8.0, 20.0, 0.0),
            "UpperArm.R": (-154.0, -12.0, -14.0), "ForeArm.R": (-42.0, 0.0, 0.0),
            "UpperArm.L": (-58.0, 28.0, 24.0),
        },
        whip_over={
            "hips_pos": (0.0, -0.16, 0.20),
            "Hips": (14.0, 16.0, 0.0), "Spine": (20.0, 10.0, 0.0), "Chest": (26.0, 18.0, 0.0),
            "Neck": (-12.0, -16.0, 0.0), "Head": (-16.0, -18.0, 0.0),
            "UpperArm.R": (-26.0, 16.0, -6.0), "ForeArm.R": (-8.0, 0.0, 0.0), "Hand.R": (38.0, 0.0, 0.0),
            "UpperArm.L": (-24.0, -22.0, 36.0),
            "Thigh.L": (-40.0, 12.0, 6.0), "Shin.L": (50.0, 0.0, 0.0),
        },
    )

    add_slash(
        ["Slash_D2U"],
        coil_over={
            "hips_pos": (0.0, -0.17, -0.04),
            "Hips": (14.0, -32.0, 0.0), "Spine": (20.0, -18.0, 0.0), "Chest": (24.0, -24.0, 0.0),
            "UpperArm.R": (16.0, -24.0, -22.0), "ForeArm.R": (-20.0, 0.0, 0.0),
        },
        whip_over={
            "hips_pos": (0.0, -0.02, 0.16),
            "Hips": (-4.0, 18.0, 0.0), "Spine": (-12.0, 16.0, 0.0), "Chest": (-18.0, 24.0, 0.0),
            "UpperArm.R": (-142.0, 24.0, 12.0), "ForeArm.R": (-12.0, 0.0, 0.0), "Hand.R": (-18.0, 0.0, 0.0),
            "UpperArm.L": (-32.0, -20.0, 34.0),
        },
    )

    add_slash(
        ["Slash_UL2DR", "Slash_Diag_UL2DR"],
        coil_over={
            "hips_pos": (-0.02, -0.09, -0.05),
            "Hips": (2.0, -34.0, -4.0), "Spine": (-10.0, -20.0, -4.0), "Chest": (-16.0, -28.0, -8.0),
            "UpperArm.R": (-134.0, -42.0, -38.0), "ForeArm.R": (-38.0, 0.0, -16.0),
        },
        whip_over={
            "hips_pos": (0.04, -0.15, 0.19),
            "Hips": (12.0, 22.0, 4.0), "Spine": (16.0, 18.0, 6.0), "Chest": (20.0, 30.0, 8.0),
            "Neck": (-8.0, -24.0, -4.0), "Head": (-10.0, -28.0, -4.0),
            "UpperArm.R": (-34.0, 52.0, 24.0), "ForeArm.R": (-10.0, 22.0, 32.0), "Hand.R": (30.0, 0.0, 22.0),
            "UpperArm.L": (-26.0, -24.0, 38.0),
            "Thigh.L": (-38.0, 10.0, 6.0), "Shin.L": (48.0, 0.0, 0.0),
        },
    )

    add_slash(
        ["Slash_UR2DL", "Slash_Diag_UR2DL"],
        coil_over={
            "hips_pos": (0.02, -0.09, 0.0),
            "Hips": (2.0, 16.0, 4.0), "Spine": (-8.0, 16.0, 4.0), "Chest": (-14.0, 26.0, 8.0),
            "UpperArm.R": (-128.0, 46.0, 20.0), "ForeArm.R": (-60.0, 22.0, 26.0),
        },
        whip_over={
            "hips_pos": (-0.04, -0.15, 0.17),
            "Hips": (12.0, -30.0, -4.0), "Spine": (14.0, -18.0, -6.0), "Chest": (18.0, -28.0, -8.0),
            "Neck": (-8.0, 26.0, 4.0), "Head": (-10.0, 30.0, 4.0),
            "UpperArm.R": (-32.0, -52.0, -40.0), "ForeArm.R": (-10.0, -20.0, -30.0), "Hand.R": (30.0, 0.0, -22.0),
            "UpperArm.L": (-54.0, 34.0, 18.0),
        },
    )

    add_slash(
        ["Slash_DL2UR", "Slash_Diag_DL2UR"],
        coil_over={
            "hips_pos": (-0.03, -0.16, -0.04),
            "Hips": (12.0, -36.0, -4.0), "Spine": (14.0, -20.0, -4.0), "Chest": (18.0, -28.0, -6.0),
            "UpperArm.R": (8.0, -42.0, -36.0), "ForeArm.R": (-26.0, 0.0, -20.0),
        },
        whip_over={
            "hips_pos": (0.04, -0.04, 0.16),
            "Hips": (0.0, 22.0, 4.0), "Spine": (-8.0, 18.0, 4.0), "Chest": (-14.0, 28.0, 6.0),
            "UpperArm.R": (-128.0, 48.0, 20.0), "ForeArm.R": (-12.0, 20.0, 24.0),
            "UpperArm.L": (-28.0, -24.0, 36.0),
        },
    )

    add_slash(
        ["Slash_DR2UL", "Slash_Diag_DR2UL"],
        coil_over={
            "hips_pos": (0.03, -0.16, 0.0),
            "Hips": (12.0, 16.0, 4.0), "Spine": (14.0, 16.0, 4.0), "Chest": (18.0, 24.0, 6.0),
            "UpperArm.R": (-6.0, 46.0, 20.0), "ForeArm.R": (-52.0, 20.0, 26.0),
        },
        whip_over={
            "hips_pos": (-0.04, -0.04, 0.16),
            "Hips": (0.0, -30.0, -4.0), "Spine": (-8.0, -18.0, -4.0), "Chest": (-14.0, -26.0, -6.0),
            "UpperArm.R": (-130.0, -46.0, -36.0), "ForeArm.R": (-12.0, -20.0, -24.0),
        },
    )

    # 17. Combo_Finish_Heavy (leaping overhead Ultra finisher)
    fin_coil = _merge_pose(g, {
        "hips_pos": (0.0, -0.18, -0.06),
        "Hips": (12.0, -34.0, 0.0), "Spine": (14.0, -16.0, 0.0), "Chest": (18.0, -24.0, 0.0),
        "UpperArm.R": (-36.0, -48.0, -42.0), "Thigh.L": (-40.0, 12.0, 6.0), "Shin.L": (58.0, 0.0, 0.0),
    })
    fin_air = _merge_pose(g, {
        "hips_pos": (0.0, 0.30, 0.10),
        "Hips": (-6.0, -8.0, 0.0), "Spine": (-16.0, 0.0, 0.0), "Chest": (-24.0, -8.0, 0.0),
        "UpperArm.R": (-162.0, -6.0, -8.0), "ForeArm.R": (-26.0, 0.0, 0.0),
        "UpperArm.L": (-48.0, 32.0, 38.0),
        "Thigh.L": (-42.0, 6.0, 4.0), "Shin.L": (52.0, 0.0, 0.0),
        "Thigh.R": (24.0, -6.0, -4.0), "Shin.R": (38.0, 0.0, 0.0),
    })
    fin_slam = _merge_pose(g, {
        "hips_pos": (0.0, -0.19, 0.28),
        "Hips": (16.0, 22.0, 0.0), "Spine": (24.0, 14.0, 0.0), "Chest": (32.0, 24.0, 0.0),
        "Neck": (-14.0, -20.0, 0.0), "Head": (-18.0, -24.0, 0.0),
        "UpperArm.R": (-20.0, 22.0, -4.0), "ForeArm.R": (-4.0, 0.0, 0.0), "Hand.R": (44.0, 0.0, 0.0),
        "UpperArm.L": (-22.0, -28.0, 42.0),
        "Thigh.L": (-46.0, 10.0, 6.0), "Shin.L": (60.0, 0.0, 0.0),
    })
    fin_hold = _merge_pose(fin_slam, {"hips_pos": (0.0, -0.20, 0.30)})
    clips.append({
        "name": "Combo_Finish_Heavy",
        "times": [0.0, 0.18, 0.42, 0.64, 0.78, 0.98],
        "poses": [g, fin_coil, fin_air, fin_slam, fin_hold, g],
    })

    # 18. Stab_Thrust (deep pinpoint vital-organ lunge)
    stab_coil = _merge_pose(g, {
        "hips_pos": (0.0, -0.14, -0.08),
        "Hips": (8.0, -36.0, 0.0), "Chest": (8.0, -28.0, 0.0),
        "UpperArm.R": (22.0, -20.0, -20.0), "ForeArm.R": (-88.0, 0.0, 0.0),
    })
    stab_hit = _merge_pose(g, {
        "hips_pos": (0.0, -0.16, 0.30),
        "Hips": (12.0, 24.0, 0.0), "Spine": (14.0, 16.0, 0.0), "Chest": (18.0, 28.0, 0.0),
        "Neck": (-10.0, -24.0, 0.0), "Head": (-12.0, -26.0, 0.0),
        "UpperArm.R": (-88.0, 18.0, 0.0), "ForeArm.R": (-4.0, 0.0, 0.0), "Hand.R": (16.0, 0.0, 0.0),
        "UpperArm.L": (-26.0, -24.0, 38.0),
        "Thigh.L": (-44.0, 8.0, 4.0), "Shin.L": (54.0, 0.0, 0.0),
    })
    clips.append({
        "name": "Stab_Thrust",
        "times": [0.0, 0.13, 0.28, 0.38, 0.56],
        "poses": [g, stab_coil, stab_hit, stab_hit, g],
    })

    # 19 & 20. Dodge_Left & Dodge_Right (deep athletic slip-weave crouch)
    dodge_l_dip = _merge_pose(g, {
        "hips_pos": (0.20, -0.20, -0.02),
        "Hips": (14.0, -14.0, -10.0), "Spine": (18.0, -6.0, -12.0), "Chest": (16.0, 0.0, -10.0),
    })
    dodge_l = _merge_pose(g, {
        "hips_pos": (0.42, -0.27, -0.05),
        "Hips": (14.0, -8.0, -18.0), "Spine": (18.0, 4.0, -20.0), "Chest": (18.0, 12.0, -16.0),
        "Neck": (-10.0, -8.0, 12.0), "Head": (-14.0, -10.0, 22.0),
        "UpperArm.L": (-62.0, 34.0, 12.0), "ForeArm.L": (-76.0, -32.0, -14.0),
        "UpperArm.R": (18.0, -20.0, -32.0), "ForeArm.R": (-64.0, 12.0, 12.0),
        "Thigh.L": (-54.0, 16.0, 20.0), "Shin.L": (78.0, 0.0, 0.0),
        "Thigh.R": (-18.0, -10.0, -26.0), "Shin.R": (30.0, 0.0, 0.0),
    })
    dodge_r_dip = _merge_pose(g, {
        "hips_pos": (-0.20, -0.20, -0.02),
        "Hips": (14.0, -32.0, 10.0), "Spine": (18.0, -14.0, 12.0), "Chest": (16.0, -16.0, 10.0),
    })
    dodge_r = _merge_pose(g, {
        "hips_pos": (-0.42, -0.27, -0.05),
        "Hips": (14.0, -36.0, 18.0), "Spine": (18.0, -14.0, 20.0), "Chest": (18.0, -18.0, 16.0),
        "Neck": (-10.0, 24.0, -12.0), "Head": (-14.0, 28.0, -22.0),
        "UpperArm.L": (-54.0, 28.0, 24.0), "ForeArm.L": (-72.0, -24.0, -10.0),
        "UpperArm.R": (-16.0, -26.0, -36.0), "ForeArm.R": (-68.0, 12.0, 14.0),
        "Thigh.R": (-54.0, -16.0, -20.0), "Shin.R": (78.0, 0.0, 0.0),
        "Thigh.L": (-18.0, 10.0, 26.0), "Shin.L": (30.0, 0.0, 0.0),
    })
    clips.append({"name": "Dodge_Left", "times": [0.0, 0.08, 0.18, 0.40, 0.56], "poses": [g, dodge_l_dip, dodge_l, dodge_l, g]})
    clips.append({"name": "Dodge_Right", "times": [0.0, 0.08, 0.18, 0.40, 0.56], "poses": [g, dodge_r_dip, dodge_r, dodge_r, g]})

    # 21, 22, 23. Block_Idle, Block_Impact, Shield_Break_Stagger
    blk = _merge_pose(g, {
        "hips_pos": (0.0, -0.145, -0.03),
        "Hips": (10.0, -32.0, -3.0), "Spine": (14.0, -6.0, -2.0), "Chest": (12.0, -4.0, -2.0),
        "Neck": (-8.0, 18.0, 0.0), "Head": (-10.0, 22.0, 0.0),
        "UpperArm.L": (-70.0, 44.0, 10.0), "ForeArm.L": (-84.0, -38.0, -18.0),
        "UpperArm.R": (8.0, -24.0, -28.0), "ForeArm.R": (-72.0, 10.0, 12.0),
        "Thigh.L": (-34.0, 16.0, 6.0), "Shin.L": (38.0, 0.0, 0.0),
    })
    blk_hit = _merge_pose(blk, {
        "hips_pos": (0.0, -0.185, -0.14),
        "Spine": (20.0, -12.0, -6.0), "Chest": (18.0, -10.0, -8.0),
        "UpperArm.L": (-60.0, 32.0, 18.0), "ForeArm.L": (-94.0, -28.0, -10.0),
        "Shin.L": (46.0, 0.0, 0.0), "Shin.R": (36.0, 0.0, 0.0),
    })
    shd_brk = _merge_pose(g, {
        "hips_pos": (0.0, -0.08, -0.22),
        "Hips": (-8.0, -12.0, 6.0), "Spine": (-18.0, -18.0, 8.0), "Chest": (-24.0, -28.0, 12.0),
        "Neck": (-8.0, 12.0, -6.0), "Head": (-18.0, 18.0, -10.0),
        "UpperArm.L": (-24.0, -38.0, 72.0), "ForeArm.L": (-16.0, 0.0, 22.0),
        "UpperArm.R": (-18.0, -32.0, -54.0), "ForeArm.R": (-20.0, 0.0, -16.0),
    })
    clips.append({"name": "Block_Idle", "times": [0.0, 0.6, 1.2], "poses": [blk, _merge_pose(blk, {"hips_pos": (0.0, -0.135, -0.03)}), blk]})
    clips.append({"name": "Block_Impact", "times": [0.0, 0.07, 0.16, 0.34], "poses": [blk, blk_hit, _merge_pose(blk_hit, {"hips_pos": (0.0, -0.165, -0.09)}), blk]})
    clips.append({"name": "Shield_Break_Stagger", "times": [0.0, 0.15, 0.46, 0.78], "poses": [blk, shd_brk, shd_brk, g]})

    # 24. Parry_Deflect (`step_201_shot_4_troll_super_4_533s.png` — athletic cross-body lunge & spark deflection!)
    parry_coil = _merge_pose(g, {
        "hips_pos": (0.0, -0.14, -0.02),
        "Hips": (8.0, -34.0, 0.0), "Chest": (6.0, -20.0, 0.0),
        "UpperArm.R": (-44.0, -28.0, -28.0), "ForeArm.R": (-68.0, 12.0, 12.0),
    })
    parry_p = _merge_pose(g, {
        "hips_pos": (0.03, -0.13, 0.12),
        "Hips": (10.0, 18.0, 4.0), "Spine": (10.0, 14.0, 2.0), "Chest": (10.0, 26.0, -6.0),
        "Neck": (-6.0, -20.0, 2.0), "Head": (-8.0, -24.0, 4.0),
        "UpperArm.R": (-92.0, 38.0, 16.0), "ForeArm.R": (-34.0, -28.0, 44.0), "Hand.R": (-18.0, 26.0, 20.0),
        "UpperArm.L": (-34.0, -20.0, 34.0),
        "Thigh.L": (-36.0, 12.0, 8.0), "Shin.L": (44.0, 0.0, 0.0),
    })
    clips.append({"name": "Parry_Deflect", "times": [0.0, 0.05, 0.13, 0.22, 0.36], "poses": [g, parry_coil, parry_p, parry_p, g]})

    # 25. Dizzy_Stun_Open (`step_234_shot_1_blue_stab_circle_1.png` — Face-clutching PARRY BREAK stagger exposing chest Stab ring!)
    dz1 = _merge_pose(g, {
        "hips_pos": (0.06, -0.14, -0.10),
        "Hips": (-4.0, -14.0, -6.0),
        "Spine": (14.0, -10.0, -8.0),
        "Chest": (16.0, -12.0, -10.0),
        "Neck": (14.0, 10.0, -8.0),
        "Head": (18.0, 14.0, -12.0),
        # Left arm clutches brow/face in dazed stagger (`step_234_shot_1`), keeping center chest open for blue Stab ring!
        "Clavicle.L": (8.0, 18.0, 8.0),
        "UpperArm.L": (-96.0, 28.0, 14.0),
        "ForeArm.L": (-108.0, -24.0, -18.0),
        "Hand.L": (-18.0, 0.0, 12.0),
        # Right weapon arm drops wide & heavy off-balance
        "Clavicle.R": (-4.0, -12.0, -8.0),
        "UpperArm.R": (-14.0, -18.0, -42.0),
        "ForeArm.R": (-24.0, 8.0, -10.0),
        "Thigh.L": (-32.0, 12.0, 12.0), "Shin.L": (42.0, 0.0, 0.0),
        "Thigh.R": (10.0, -12.0, -14.0), "Shin.R": (32.0, 0.0, 0.0),
    })
    dz2 = _merge_pose(dz1, {
        "hips_pos": (-0.06, -0.16, -0.08),
        "Hips": (-2.0, 8.0, 6.0),
        "Spine": (18.0, 8.0, 8.0),
        "Chest": (20.0, 10.0, 10.0),
        "Head": (22.0, -12.0, 12.0),
        "UpperArm.L": (-92.0, 22.0, 20.0),
        "ForeArm.L": (-102.0, -18.0, -14.0),
        "UpperArm.R": (-8.0, -24.0, -48.0),
    })
    clips.append({"name": "Dizzy_Stun_Open", "times": [0.0, 0.65, 1.30], "poses": [dz1, dz2, dz1]})

    # 26. Blade_Clash_Loop (`TAP!` high-tension sword lock)
    clash1 = _merge_pose(g, {
        "hips_pos": (0.0, -0.15, 0.16),
        "Hips": (10.0, 6.0, 0.0), "Spine": (16.0, 6.0, 0.0), "Chest": (22.0, 10.0, 0.0),
        "Neck": (-12.0, -8.0, 0.0), "Head": (-14.0, -8.0, 0.0),
        "UpperArm.R": (-88.0, 26.0, 8.0), "ForeArm.R": (-42.0, -18.0, 38.0),
        "UpperArm.L": (-82.0, -18.0, -8.0), "ForeArm.L": (-46.0, 18.0, -32.0),
        "Thigh.L": (-38.0, 10.0, 6.0), "Shin.L": (46.0, 0.0, 0.0),
    })
    clash2 = _merge_pose(clash1, {"hips_pos": (0.0, -0.17, 0.185), "Chest": (25.0, 13.0, 2.5)})
    clips.append({"name": "Blade_Clash_Loop", "times": [0.0, 0.20, 0.40], "poses": [clash1, clash2, clash1]})

    # 27 & 28. Super_Activation & Magic_Cast_Rune
    sup_roar = _merge_pose(g, {
        "hips_pos": (0.0, -0.15, -0.04),
        "Hips": (-4.0, 0.0, 0.0), "Spine": (-16.0, 0.0, 0.0), "Chest": (-26.0, 0.0, 0.0), "Head": (-24.0, 0.0, 0.0),
        "UpperArm.L": (-46.0, -32.0, 64.0), "ForeArm.L": (-36.0, 0.0, 0.0),
        "UpperArm.R": (-46.0, 32.0, -64.0), "ForeArm.R": (-36.0, 0.0, 0.0),
    })
    mag_cast = _merge_pose(g, {
        "hips_pos": (0.0, -0.09, 0.08),
        "Hips": (4.0, -24.0, 0.0), "Spine": (6.0, -10.0, 0.0), "Chest": (6.0, -18.0, 0.0),
        "Neck": (-4.0, 20.0, 0.0), "Head": (-4.0, 28.0, 0.0),
        "UpperArm.L": (-90.0, -8.0, 4.0), "ForeArm.L": (-8.0, 0.0, 0.0), "Hand.L": (-38.0, 0.0, 0.0),
    })
    clips.append({"name": "Super_Activation", "times": [0.0, 0.22, 0.56, 0.82], "poses": [g, sup_roar, sup_roar, g]})
    clips.append({"name": "Magic_Cast_Rune", "times": [0.0, 0.18, 0.56, 0.82], "poses": [g, mag_cast, mag_cast, g]})

    # 29 & 30. Hit_React & 5-Stage UE3 Death_Collapse
    hit_r = _merge_pose(g, {
        "hips_pos": (0.0, -0.10, -0.15),
        "Hips": (-6.0, -12.0, 4.0), "Spine": (-16.0, 18.0, 8.0), "Chest": (-20.0, 28.0, 12.0), "Head": (-26.0, -20.0, 14.0),
        "UpperArm.R": (-16.0, -22.0, -46.0), "UpperArm.L": (-24.0, 18.0, 44.0),
    })
    clips.append({"name": "Hit_React", "times": [0.0, 0.08, 0.20, 0.36], "poses": [g, hit_r, _merge_pose(hit_r, {"hips_pos": (0.0, -0.11, -0.09)}), g]})

    d_blow = _merge_pose(g, {
        "hips_pos": (0.0, -0.06, -0.16),
        "Hips": (-10.0, 8.0, 4.0), "Spine": (-18.0, 12.0, 6.0), "Chest": (-24.0, 18.0, 10.0), "Head": (-30.0, -14.0, 12.0),
        "UpperArm.L": (-20.0, -24.0, 56.0), "UpperArm.R": (-18.0, 20.0, -54.0),
    })
    d_knees = _merge_pose(dz1, {
        "hips_pos": (0.0, -0.46, -0.08),
        "Hips": (10.0, 0.0, 2.0), "Spine": (28.0, 0.0, 4.0), "Chest": (34.0, -6.0, 6.0), "Head": (36.0, 0.0, 8.0),
        "UpperArm.L": (-16.0, 8.0, 32.0), "ForeArm.L": (-24.0, 0.0, 0.0),
        "UpperArm.R": (-14.0, -8.0, -32.0), "ForeArm.R": (-22.0, 0.0, 0.0),
        "Thigh.L": (-28.0, 6.0, 6.0), "Shin.L": (110.0, 0.0, 0.0), "Foot.L": (36.0, 0.0, 0.0),
        "Thigh.R": (-24.0, -6.0, -6.0), "Shin.R": (114.0, 0.0, 0.0), "Foot.R": (36.0, 0.0, 0.0),
    })
    d_pitch = _merge_pose(d_knees, {
        "hips_pos": (0.0, -0.66, 0.08),
        "Hips": (52.0, -6.0, 4.0), "Spine": (20.0, 0.0, 2.0), "Chest": (18.0, 0.0, 2.0),
        "UpperArm.L": (-56.0, 12.0, 38.0), "UpperArm.R": (-52.0, -12.0, -38.0),
    })
    d_flat = _merge_pose(d_knees, {
        "hips_pos": (0.0, -0.80, 0.22),
        "Hips": (78.0, -8.0, 6.0), "Spine": (10.0, 0.0, 0.0), "Chest": (6.0, 0.0, 0.0), "Head": (-20.0, 28.0, 0.0),
        "UpperArm.L": (-22.0, 0.0, 62.0), "ForeArm.L": (-18.0, 0.0, 0.0),
        "UpperArm.R": (-26.0, 0.0, -58.0), "ForeArm.R": (-14.0, 0.0, 0.0),
        "Thigh.L": (-8.0, 4.0, 8.0), "Shin.L": (16.0, 0.0, 0.0),
        "Thigh.R": (-4.0, -4.0, -8.0), "Shin.R": (12.0, 0.0, 0.0),
    })
    clips.append({"name": "Death_Collapse", "times": [0.0, 0.22, 0.62, 0.98, 1.32], "poses": [dz1, d_blow, d_knees, d_pitch, d_flat]})

    # ==================== TITAN / BOSS COMBAT CLIPS ====================
    # 31. Stepback_Retreat
    sb = _merge_pose(g, {
        "hips_pos": (0.0, 0.06, -0.44),
        "Spine": (-8.0, 12.0, 0.0), "Chest": (-10.0, 16.0, 0.0),
        "UpperArm.R": (-68.0, -28.0, -38.0), "UpperArm.L": (-58.0, 28.0, 36.0),
        "Thigh.L": (-36.0, 8.0, 4.0), "Shin.L": (50.0, 0.0, 0.0),
    })
    clips.append({"name": "Stepback_Retreat", "times": [0.0, 0.18, 0.40], "poses": [g, sb, g]})

    # 32. Attack_Shield_Bash (`GUARD_CRUSH_UNBLOCKABLE`)
    bash_wind = _merge_pose(g, {"hips_pos": (0.0, -0.14, -0.10), "Hips": (8.0, -36.0, 0.0), "Chest": (8.0, -32.0, 0.0), "UpperArm.L": (-55.0, -18.0, 32.0), "ForeArm.L": (-78.0, 0.0, 0.0)})
    bash_hit = _merge_pose(g, {"hips_pos": (0.0, -0.14, 0.32), "Hips": (12.0, 24.0, 0.0), "Chest": (18.0, 38.0, 0.0), "UpperArm.L": (-78.0, 48.0, 6.0), "ForeArm.L": (-64.0, -35.0, -15.0), "Thigh.L": (-42.0, 8.0, 4.0), "Shin.L": (52.0, 0.0, 0.0)})
    clips.append({"name": "Attack_Shield_Bash", "times": [0.0, 0.24, 0.46, 0.56, 0.74], "poses": [g, bash_wind, bash_hit, bash_hit, g]})

    # 33. Attack_Kick_Roundhouse (`BODY_KICK_STOMP` — Unparryable)
    kick_chamber = _merge_pose(g, {"hips_pos": (0.0, -0.02, 0.02), "Hips": (-8.0, -34.0, 10.0), "Chest": (-10.0, -20.0, -8.0), "Thigh.R": (-80.0, -18.0, -24.0), "Shin.R": (90.0, 0.0, 0.0)})
    kick_snap = _merge_pose(g, {"hips_pos": (0.0, 0.02, 0.16), "Hips": (-16.0, 36.0, 18.0), "Chest": (-18.0, -28.0, -14.0), "Thigh.R": (-94.0, 28.0, -12.0), "Shin.R": (6.0, 0.0, 0.0), "Foot.R": (18.0, 0.0, 0.0)})
    clips.append({"name": "Attack_Kick_Roundhouse", "times": [0.0, 0.20, 0.38, 0.46, 0.66], "poses": [g, kick_chamber, kick_snap, kick_snap, g]})

    # 34. Attack_Punch_Backhand (`BODY_PUNCH_SWEEP` — Unparryable)
    punch_wind = _merge_pose(g, {"Chest": (6.0, 36.0, 0.0), "UpperArm.L": (-72.0, 48.0, 12.0), "ForeArm.L": (-65.0, 0.0, 0.0)})
    punch_hit = _merge_pose(g, {"hips_pos": (0.0, -0.10, 0.20), "Chest": (12.0, -44.0, 0.0), "UpperArm.L": (-84.0, -48.0, 28.0), "ForeArm.L": (-12.0, 0.0, 0.0)})
    clips.append({"name": "Attack_Punch_Backhand", "times": [0.0, 0.22, 0.42, 0.50, 0.68], "poses": [g, punch_wind, punch_hit, punch_hit, g]})

    # 35. Rig-Specific Special Animations
    if skel.rig_id == "RIG_C_DUAL":
        dc_wind = _merge_pose(g, {"Spine": (-12.0, 0.0, 0.0), "Chest": (-16.0, 0.0, 0.0), "UpperArm.R": (-142.0, 24.0, 12.0), "ForeArm.R": (-32.0, 0.0, 20.0), "UpperArm.L": (-142.0, -24.0, -12.0), "ForeArm.L": (-32.0, 0.0, -20.0)})
        dc_slam = _merge_pose(g, {"hips_pos": (0.0, -0.15, 0.22), "Spine": (20.0, 0.0, 0.0), "Chest": (26.0, 0.0, 0.0), "UpperArm.R": (-38.0, 34.0, 18.0), "ForeArm.R": (-10.0, 0.0, 0.0), "UpperArm.L": (-38.0, -34.0, -18.0), "ForeArm.L": (-10.0, 0.0, 0.0)})
        clips.append({"name": "Dual_Cross_Scissor", "times": [0.0, 0.22, 0.46, 0.72], "poses": [g, dc_wind, dc_slam, g]})

        # Jester_Owl_Spin_Flip: TRUE 360° Head Yaw (0° -> 120° -> 240° -> 359° so slerp rotates full circle!)
        ow0 = _merge_pose(g, {"Head": (-6.0, 0.0, 0.0)})
        ow1 = _merge_pose(g, {"hips_pos": (0.0, 0.14, -0.18), "Chest": (-12.0, -22.0, 0.0), "Head": (-4.0, 120.0, 0.0), "UpperArm.R": (-95.0, -30.0, -45.0), "UpperArm.L": (-95.0, 30.0, 45.0)})
        ow2 = _merge_pose(g, {"hips_pos": (0.0, 0.22, 0.04), "Chest": (14.0, 22.0, 0.0), "Head": (-4.0, 240.0, 0.0), "Thigh.R": (-88.0, 10.0, -10.0), "Shin.R": (12.0, 0.0, 0.0)})
        ow3 = _merge_pose(g, {"Head": (-6.0, 359.0, 0.0)})
        clips.append({"name": "Jester_Owl_Spin_Flip", "times": [0.0, 0.28, 0.56, 0.84], "poses": [ow0, ow1, ow2, ow3]})

    if skel.rig_id == "RIG_D_GIANT":
        st_lift = _merge_pose(g, {"hips_pos": (0.08, 0.04, -0.04), "Hips": (-8.0, -12.0, -12.0), "Chest": (-8.0, 10.0, 10.0), "Thigh.R": (-88.0, -8.0, -14.0), "Shin.R": (80.0, 0.0, 0.0), "UpperArm.R": (-75.0, -25.0, -45.0)})
        st_slam = _merge_pose(g, {"hips_pos": (-0.04, -0.16, 0.18), "Spine": (18.0, 8.0, 0.0), "Chest": (22.0, 12.0, 0.0), "Thigh.R": (-28.0, -6.0, -10.0), "Shin.R": (32.0, 0.0, 0.0), "Foot.R": (4.0, 0.0, 0.0)})
        clips.append({"name": "Giant_Foot_Stomp", "times": [0.0, 0.36, 0.64, 0.96], "poses": [g, st_lift, st_slam, g]})

        pl_wind = _merge_pose(g, {"Hips": (8.0, 32.0, 0.0), "Chest": (10.0, 44.0, 0.0), "UpperArm.R": (-68.0, 48.0, 18.0), "ForeArm.R": (-38.0, 20.0, 20.0), "UpperArm.L": (-72.0, 52.0, -12.0), "ForeArm.L": (-34.0, 0.0, 0.0)})
        pl_sweep = _merge_pose(g, {"hips_pos": (0.0, -0.14, 0.20), "Hips": (12.0, -34.0, 0.0), "Chest": (16.0, -48.0, 0.0), "UpperArm.R": (-72.0, -52.0, -38.0), "ForeArm.R": (-16.0, 0.0, 0.0), "UpperArm.L": (-68.0, -38.0, 18.0), "ForeArm.L": (-22.0, 0.0, 0.0)})
        clips.append({"name": "Giant_Pillar_Sweep", "times": [0.0, 0.38, 0.72, 1.08], "poses": [g, pl_wind, pl_sweep, g]})

        gb_wide = _merge_pose(g, {"Spine": (-12.0, 0.0, 0.0), "Chest": (-18.0, 0.0, 0.0), "UpperArm.L": (-78.0, -45.0, 62.0), "ForeArm.L": (-20.0, 0.0, 0.0), "UpperArm.R": (-78.0, 45.0, -62.0), "ForeArm.R": (-20.0, 0.0, 0.0)})
        gb_clap = _merge_pose(g, {"hips_pos": (0.0, -0.16, 0.26), "Spine": (22.0, 0.0, 0.0), "Chest": (28.0, 0.0, 0.0), "UpperArm.L": (-86.0, 42.0, -10.0), "ForeArm.L": (-32.0, -25.0, 0.0), "UpperArm.R": (-86.0, -42.0, 10.0), "ForeArm.R": (-32.0, 25.0, 0.0)})
        clips.append({"name": "Giant_Bear_Grab", "times": [0.0, 0.34, 0.62, 0.95], "poses": [g, gb_wide, gb_clap, g]})

    if skel.rig_id == "RIG_E_MECH":
        # Mech_Turret_Spin: TRUE 360° Waist-Turret Spin on Chest (`0° -> 120° -> 240° -> 359°`)
        mt0 = _merge_pose(g, {"Chest": (8.0, 0.0, 0.0)})
        mt1 = _merge_pose(g, {"Chest": (8.0, 120.0, 0.0), "UpperArm.R": (-82.0, 18.0, -24.0), "ForeArm.R": (-12.0, 0.0, 0.0)})
        mt2 = _merge_pose(g, {"Chest": (8.0, 240.0, 0.0), "UpperArm.R": (-82.0, 18.0, -24.0), "ForeArm.R": (-12.0, 0.0, 0.0)})
        mt3 = _merge_pose(g, {"Chest": (8.0, 359.0, 0.0)})
        clips.append({"name": "Mech_Turret_Spin", "times": [0.0, 0.26, 0.52, 0.78], "poses": [mt0, mt1, mt2, mt3]})

    if titan_id == "titan_07":
        gk1 = _merge_pose(g, {"hips_pos": (0.03, -0.13, 0.16), "Hips": (10.0, 22.0, 4.0), "Chest": (12.0, 36.0, 4.0), "UpperArm.R": (-72.0, 58.0, 18.0), "ForeArm.R": (-12.0, 32.0, 42.0)})
        gk2 = _merge_pose(g, {"hips_pos": (-0.03, -0.13, 0.16), "Hips": (10.0, -28.0, -4.0), "Chest": (10.0, -34.0, -4.0), "UpperArm.R": (-74.0, -58.0, -46.0), "ForeArm.R": (-12.0, -26.0, -36.0)})
        clips.append({
            "name": "GodKing_Infinity_Flurry",
            "times": [0.0, 0.22, 0.44, 0.68, 0.94, 1.22, 1.50],
            "poses": [sb, gk1, gk2, kick_snap, fin_air, fin_slam, g],
        })

    return clips


def append_animations_to_gltf(
    skel: RigSkeletonSpec,
    clips: List[Dict],
    push_acc_fn,
) -> List[pygltflib.Animation]:
    """Serializes all animation specifications into glTF 2.0 `Animation` objects."""
    rot_fn, hips_t_fn = _make_pose_helper(skel)
    gltf_anims: List[pygltflib.Animation] = []

    animated_bone_names = [
        "Hips", "Spine", "Chest", "Neck", "Head",
        "Clavicle.L", "UpperArm.L", "ForeArm.L", "Hand.L",
        "Clavicle.R", "UpperArm.R", "ForeArm.R", "Hand.R",
        "Thigh.L", "Shin.L", "Foot.L",
        "Thigh.R", "Shin.R", "Foot.R",
    ]

    for clip in clips:
        times_arr = np.array(clip["times"], dtype=np.float32)
        poses = clip["poses"]
        n_keys = len(times_arr)
        acc_time = push_acc_fn(times_arr, 5126, "SCALAR", target=None, with_minmax=True)

        samplers: List[pygltflib.AnimationSampler] = []
        channels: List[pygltflib.AnimationChannel] = []

        # Hips translation channel (node 1)
        hips_trans = np.zeros((n_keys, 3), dtype=np.float32)
        for k, pose in enumerate(poses):
            hp = pose.get("hips_pos", (0.0, 0.0, 0.0))
            hips_trans[k] = hips_t_fn(hp[0], hp[1], hp[2])

        acc_ht = push_acc_fn(hips_trans, 5126, "VEC3", target=None, with_minmax=False)
        s_idx = len(samplers)
        samplers.append(pygltflib.AnimationSampler(input=acc_time, output=acc_ht, interpolation="LINEAR"))
        channels.append(pygltflib.AnimationChannel(
            sampler=s_idx,
            target=pygltflib.AnimationChannelTarget(node=1, path="translation"),
        ))

        # Rotation channels for every active bone
        for bname in animated_bone_names:
            has_rot = any(bname in p for p in poses)
            if not has_rot:
                continue
            b_idx = BONE_IDX[bname]
            rot_keys = np.zeros((n_keys, 4), dtype=np.float32)
            for k, pose in enumerate(poses):
                eul = pose.get(bname, (0.0, 0.0, 0.0))
                _, q = rot_fn(bname, eul[0], eul[1], eul[2])
                if k > 0 and float(np.dot(rot_keys[k - 1], q)) < 0.0:
                    q = -q
                rot_keys[k] = q

            acc_rot = push_acc_fn(rot_keys, 5126, "VEC4", target=None, with_minmax=False)
            s_idx = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_time, output=acc_rot, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=s_idx,
                target=pygltflib.AnimationChannelTarget(node=b_idx, path="rotation"),
            ))

        gltf_anims.append(pygltflib.Animation(name=clip["name"], samplers=samplers, channels=channels))

    return gltf_anims
