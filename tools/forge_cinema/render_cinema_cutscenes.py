#!/usr/bin/env python3
"""
Infinity Blade v45 — Pre-Rendered AAA Cinema Cutscene Renderer (`tools/forge_cinema/render_cinema_cutscenes.py`)

Renders all 18 canonical story cutscenes (`SCENE_01_PROLOGUE_INTRO` .. `SCENE_08C_EARTH_MOON_HOLOGRAM`)
into hardware-accelerated H.264 `yuv420p` (`-movflags +faststart`, IDR keyframes locked to beat boundaries)
widescreen `1280x720` @ `24 fps` cinema `.mp4` films under `public/assets/video/cutscenes/<scene_id>.mp4`,
plus a `6x3` Master Cinema Showcase Sheet and per-scene inspection frames.

Cinema-Grade Rendering Pipeline (offline-only capabilities far beyond the 135 MB mobile WebGL combat budget):
  1. Multi-Camera Shot Choreography per beat (Crane Sweeps, 30°-34° Telephoto Hero Close-Ups, Reverse OTS,
     Dutch Action Angles, Macro Prop Inserts on The Infinity Blade `wpn_43`, Obelisk Seal, & Earth/Moon Hologram).
  2. Pre-Decoded Skeletal Skinning + Quaternion Pose Crossfading + Secondary Cinema Acting (chest breathing,
     speaker head/neck cadence articulation, poise sway, and twist-anomaly clamping).
  3. 1.25x Supersampled (`1600x900` -> `1280x720`) Deferred G-Buffer + `1536x1536` 3D Directional Shadow Map
     (5-tap PCF soft cast shadows) + Multi-Scale SSAO + Chiaroscuro Key/Hero-Rim/Flickering Practical Point Lights.
  4. 12-Step 3D Shadow-Mapped Volumetric Light Shafts + Storm Sheet-Lightning Bolts.
  5. Depth-Tested Analytic Ray-Traced Translucent Continent Earth + 8 Citadel Beacons (`SCENE_06`) &
     Crescent Shattered Moon w/ Gouged Dark Crater Scar & 9 Orbiting Shards (`SCENE_08C`).
  6. 3D Depth-Tested Cinema Particle Systems (wind-lashed rain streaks, rising forge embers, emerald QIP soul motes,
     cryo-vapor mist) + Physical Circle-of-Confusion Bokeh Depth-of-Field + Horizontal Anamorphic Lens Streaks +
     AgX Cinema Color Grading + Fine 35mm Film Grain.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import cv2
import numpy as np
from numba import njit
from PIL import Image, ImageDraw, ImageFont
import pygltflib
from scipy import ndimage
import trimesh

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE / "tools") not in sys.path:
    sys.path.insert(0, str(WORKSPACE / "tools"))
if str(WORKSPACE) not in sys.path:
    sys.path.insert(0, str(WORKSPACE))

from render_glb_preview import (
    CLIP_FALLBACK_ALIASES,
    decode_gltf_image,
    make_solid_tex,
    quat_slerp,
    quat_to_mat4,
    read_accessor,
    sample_tex_bilinear,
    trs_to_mat4,
)
from render_scene_composite import (
    BONE_HEAD,
    BONE_SHIELD_L,
    BONE_WEAPON_R,
    fill_equirect_skybox,
    load_equirect_panorama_linear,
    resolve_bone_node,
    yaw_quat,
)

VIDEO_OUT_DIR = WORKSPACE / "public" / "assets" / "video" / "cutscenes"
VOICE_LINES_JSON = WORKSPACE / "public" / "assets" / "data" / "voice_lines.json"
SHARED_CLIPS_GLB = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
SHOWCASE_PREVIEW_OUT = WORKSPACE / "build" / "previews" / "v45_cinema_cutscenes_6x3_showcase.png"
KEYFRAMES_PREVIEW_DIR = WORKSPACE / "build" / "previews" / "cinema_keyframes"
CINEMA_MANIFEST_REPORT = WORKSPACE / "build" / "audits" / "v45_cinema_cutscenes_report.json"

FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

ALL_18_SCENE_IDS = [
    "SCENE_01_PROLOGUE_INTRO",
    "SCENE_01_EXECUTION",
    "SCENE_02_BLOODLINE_VOW",
    "SCENE_03_PLAYER_DEATH_MIDCASTLE",
    "SCENE_04A_THRONE_CONFRONTATION_FIRST",
    "SCENE_04B_THRONE_CONFRONTATION_REBORN",
    "SCENE_04C_THRONE_PLAYER_DEFEAT",
    "SCENE_05_JOIN_ME_DISARM_PROMPT",
    "SCENE_05A_ENDING_A_COMPLIANCE",
    "SCENE_05B_REFUSE_JOIN_PHASE_2",
    "SCENE_06_ENDING_B_USURPER",
    "SCENE_07A_OBELISK_ACTIVATE",
    "SCENE_07B_KUERO_INTRO",
    "SCENE_07C_GORTOEL_INTRO",
    "SCENE_07D_EALOSEUM",
    "SCENE_08A_ZEROMECH_INTRO",
    "SCENE_08B_ARCHARIN_REVEAL",
    "SCENE_08C_EARTH_MOON_HOLOGRAM",
]

CONTINENT_LOBE_ARRAY = np.array(
    [
        [44.0, -48.0, 20.0, 23.0],
        [19.0, -40.0, 8.5, 8.5],
        [-16.0, -26.0, 24.0, 13.5],
        [68.0, -18.0, 8.5, 11.5],
        [49.0, 14.0, 11.5, 17.5],
        [18.0, 16.0, 13.5, 19.5],
        [-12.0, 22.0, 18.5, 11.5],
        [50.0, 68.0, 17.5, 36.0],
        [22.0, 56.0, 12.5, 17.0],
        [34.0, 108.0, 15.0, 17.0],
        [-25.0, 132.0, 10.5, 15.5],
    ],
    dtype=np.float32,
)

BEACON_LAT_LON = np.array(
    [
        [42.0, 12.0],
        [40.0, -46.0],
        [-15.0, -26.0],
        [16.0, 18.0],
        [-18.0, 23.0],
        [54.0, 58.0],
        [34.0, 104.0],
        [-25.0, 132.0],
    ],
    dtype=np.float32,
)

# Cinema Chiaroscuro Lighting Palettes (rich shadow contrast, strong directional key + rim, practical point lights)
CINEMA_MOODS = {
    "THRONE_STORM": {
        "sun_dir": np.array([0.34, 0.74, 0.58], dtype=np.float32),
        "sun_col": np.array([2.55, 2.85, 3.45], dtype=np.float32),
        "sky_col": np.array([0.075, 0.115, 0.185], dtype=np.float32),
        "rim_col": np.array([0.95, 1.35, 1.85], dtype=np.float32),
        "fog_col": np.array([0.045, 0.082, 0.145], dtype=np.float32),
        "fog_density": 0.011,
        "vol_col": np.array([0.38, 0.58, 0.92], dtype=np.float32),
        "vol_strength": 0.34,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.62,
        "weather": "STORM_RAIN_EMBERS",
        "grade_tint": np.array([0.97, 1.00, 1.05], dtype=np.float32),
        "point_lights": np.array(
            [
                [-2.85, 2.25, -2.90, 3.2, 1.65, 0.55, 6.5],
                [2.85, 2.25, -2.90, 3.2, 1.65, 0.55, 6.5],
                [-2.65, 2.15, 1.45, 2.4, 1.25, 0.42, 5.5],
                [0.05, 1.35, -0.35, 0.35, 1.45, 2.15, 4.2],
            ],
            dtype=np.float32,
        ),
    },
    "THRONE_GOLDEN": {
        "sun_dir": np.array([-0.28, 0.78, 0.56], dtype=np.float32),
        "sun_col": np.array([3.15, 2.72, 2.05], dtype=np.float32),
        "sky_col": np.array([0.085, 0.112, 0.165], dtype=np.float32),
        "rim_col": np.array([1.55, 1.28, 0.88], dtype=np.float32),
        "fog_col": np.array([0.095, 0.088, 0.112], dtype=np.float32),
        "fog_density": 0.0095,
        "vol_col": np.array([0.88, 0.66, 0.38], dtype=np.float32),
        "vol_strength": 0.32,
        "panorama": "assets/textures/sky_throne_golden.webp",
        "sky_exposure": 0.76,
        "weather": "DUST_EMBERS",
        "grade_tint": np.array([1.04, 1.00, 0.95], dtype=np.float32),
        "point_lights": np.array(
            [
                [-2.85, 2.25, -2.90, 3.4, 1.85, 0.68, 6.8],
                [2.85, 2.25, -2.90, 3.4, 1.85, 0.68, 6.8],
                [0.08, 1.65, -1.15, 0.55, 1.95, 2.65, 5.0],
                [-2.40, 2.05, 1.35, 2.2, 1.20, 0.45, 5.2],
            ],
            dtype=np.float32,
        ),
    },
    "BRIDGE_VOW_STORM": {
        "sun_dir": np.array([-0.48, 0.52, 0.70], dtype=np.float32),
        "sun_col": np.array([2.95, 2.42, 1.82], dtype=np.float32),
        "sky_col": np.array([0.082, 0.125, 0.188], dtype=np.float32),
        "rim_col": np.array([1.42, 1.18, 0.92], dtype=np.float32),
        "fog_col": np.array([0.095, 0.125, 0.175], dtype=np.float32),
        "fog_density": 0.0088,
        "vol_col": np.array([0.82, 0.58, 0.34], dtype=np.float32),
        "vol_strength": 0.30,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.74,
        "weather": "STORM_RAIN_EMBERS",
        "grade_tint": np.array([1.03, 1.00, 0.98], dtype=np.float32),
        "point_lights": np.array(
            [
                [-2.35, 2.35, 2.20, 3.4, 1.65, 0.52, 6.8],
                [2.35, 2.35, 2.20, 3.4, 1.65, 0.52, 6.8],
                [0.58, 1.35, 3.65, 0.42, 1.75, 2.45, 4.5],
                [-2.35, 2.45, -4.80, 2.8, 1.35, 0.44, 6.5],
            ],
            dtype=np.float32,
        ),
    },
    "OBELISK_SANCTUM": {
        "sun_dir": np.array([0.24, 0.84, 0.48], dtype=np.float32),
        "sun_col": np.array([1.95, 2.65, 3.25], dtype=np.float32),
        "sky_col": np.array([0.042, 0.088, 0.145], dtype=np.float32),
        "rim_col": np.array([0.65, 1.55, 2.05], dtype=np.float32),
        "fog_col": np.array([0.028, 0.068, 0.115], dtype=np.float32),
        "fog_density": 0.0135,
        "vol_col": np.array([0.22, 0.78, 1.08], dtype=np.float32),
        "vol_strength": 0.42,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.58,
        "weather": "SOUL_MOTES_CYAN",
        "grade_tint": np.array([0.94, 1.02, 1.06], dtype=np.float32),
        "point_lights": np.array(
            [
                [0.0, 1.85, -1.50, 0.85, 3.45, 4.45, 7.5],
                [-3.1, 2.15, -1.80, 2.85, 1.45, 0.48, 5.8],
                [3.1, 2.15, -1.80, 2.85, 1.45, 0.48, 5.8],
                [0.0, 0.55, -0.35, 0.35, 1.65, 2.25, 4.2],
            ],
            dtype=np.float32,
        ),
    },
    "SOUL_CELL_EMERALD": {
        "sun_dir": np.array([0.22, 0.78, 0.58], dtype=np.float32),
        "sun_col": np.array([2.15, 3.35, 2.92], dtype=np.float32),
        "sky_col": np.array([0.055, 0.135, 0.128], dtype=np.float32),
        "rim_col": np.array([0.62, 1.95, 1.62], dtype=np.float32),
        "fog_col": np.array([0.032, 0.095, 0.088], dtype=np.float32),
        "fog_density": 0.0125,
        "vol_col": np.array([0.22, 0.96, 0.82], dtype=np.float32),
        "vol_strength": 0.40,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.68,
        "weather": "SOUL_MOTES_EMERALD",
        "grade_tint": np.array([0.94, 1.04, 1.02], dtype=np.float32),
        "point_lights": np.array(
            [
                [-2.9, 2.35, -2.40, 0.55, 3.65, 2.85, 7.5],
                [2.9, 2.35, -2.40, 0.55, 3.65, 2.85, 7.5],
                [-2.8, 1.95, 1.20, 2.85, 1.45, 0.48, 5.8],
                [0.0, 2.15, -0.45, 0.55, 2.35, 2.45, 5.8],
            ],
            dtype=np.float32,
        ),
    },
    "REBIRTH_CRYO": {
        "sun_dir": np.array([0.18, 0.85, 0.49], dtype=np.float32),
        "sun_col": np.array([2.10, 2.58, 3.05], dtype=np.float32),
        "sky_col": np.array([0.038, 0.078, 0.128], dtype=np.float32),
        "rim_col": np.array([0.68, 1.48, 1.95], dtype=np.float32),
        "fog_col": np.array([0.024, 0.058, 0.098], dtype=np.float32),
        "fog_density": 0.013,
        "vol_col": np.array([0.28, 0.72, 1.02], dtype=np.float32),
        "vol_strength": 0.36,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.56,
        "weather": "CRYO_VAPOR",
        "grade_tint": np.array([0.95, 1.01, 1.05], dtype=np.float32),
        "point_lights": np.array(
            [
                [-3.35, 2.10, -2.50, 0.45, 3.35, 2.65, 7.2],
                [3.35, 2.10, -2.50, 0.45, 3.35, 2.65, 7.2],
                [0.0, 3.45, -1.25, 1.65, 2.35, 3.15, 7.8],
                [0.0, 1.45, -0.60, 0.48, 1.85, 2.55, 4.8],
            ],
            dtype=np.float32,
        ),
    },
    "HOLOGRAM_AWAKENING": {
        "sun_dir": np.array([0.16, 0.84, 0.51], dtype=np.float32),
        "sun_col": np.array([2.65, 2.62, 2.35], dtype=np.float32),
        "sky_col": np.array([0.052, 0.095, 0.148], dtype=np.float32),
        "rim_col": np.array([1.15, 1.58, 1.75], dtype=np.float32),
        "fog_col": np.array([0.036, 0.072, 0.118], dtype=np.float32),
        "fog_density": 0.0105,
        "vol_col": np.array([0.38, 0.85, 1.05], dtype=np.float32),
        "vol_strength": 0.38,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.68,
        "weather": "AWAKENING_MOTES",
        "grade_tint": np.array([1.01, 1.02, 1.03], dtype=np.float32),
        "point_lights": np.array(
            [
                [0.0, 1.92, -0.78, 0.95, 3.85, 4.65, 8.2],
                [-3.35, 2.10, -2.50, 0.42, 2.95, 2.35, 6.8],
                [3.35, 2.10, -2.50, 0.42, 2.95, 2.35, 6.8],
                [0.0, 1.15, 0.25, 1.65, 1.28, 0.55, 4.6],
            ],
            dtype=np.float32,
        ),
    },
}


def smoothstep01(x: float) -> float:
    u = max(0.0, min(1.0, float(x)))
    return u * u * (3.0 - 2.0 * u)


def smootherstep01(x: float) -> float:
    u = max(0.0, min(1.0, float(x)))
    return u * u * u * (u * (u * 6.0 - 15.0) + 10.0)


def euler_xyz_quat(rx: float, ry: float, rz: float) -> np.ndarray:
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
    return np.array(
        [
            cy * sx * cz + sy * cx * sz,
            sy * cx * cz - cy * sx * sz,
            cy * cx * sz - sy * sx * cz,
            cy * cx * cz + sy * sx * sz,
        ],
        dtype=np.float32,
    )


def quat_mul(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    ax, ay, az, aw = float(a[0]), float(a[1]), float(a[2]), float(a[3])
    bx, by, bz, bw = float(b[0]), float(b[1]), float(b[2]), float(b[3])
    return np.array(
        [
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz,
        ],
        dtype=np.float32,
    )


def storm_flash_envelope(age_s: float, dur_s: float = 0.52) -> float:
    if age_s <= 0.0 or age_s >= dur_s:
        return 0.0
    u = age_s / dur_s
    taper = math.sin(math.pi * u)
    s1 = math.exp(-(((u - 0.16) / 0.085) ** 2))
    s2 = 0.88 * math.exp(-(((u - 0.54) / 0.135) ** 2))
    return max(0.0, min(1.0, (s1 + s2) * min(1.0, taper * 2.4)))


# ==============================================================================
# 1. FAST PRE-DECODED GLB RIGGED/STATIC LOADER WITH SECONDARY CINEMA ACTING
# ==============================================================================
class PredecodedGLB:
    """Loads & caches all glTF primitives, textures, skin IBMs, and animation samplers once in RAM."""

    def __init__(self, path: Path, shared_clips: "PredecodedGLB | None" = None, two_tone_arm04: bool = False):
        self.path = path
        g = pygltflib.GLTF2().load(str(path))
        blob = g.binary_blob() or b""
        self.gltf = g
        self.shared_clips = None
        self.is_cyber_mech = path.name == "titan_28.glb"
        self.native_clip_hits = 0
        self.missing_native_clips: set[str] = set()
        self.materials = self._decode_materials(g, blob, path.parent, two_tone_arm04)

        nodes = g.nodes or []
        self.n_nodes = len(nodes)
        self.node_names = [nd.name or "" for nd in nodes]
        self.name_to_idx = {nd.name: i for i, nd in enumerate(nodes) if nd.name}
        self.base_trans = np.array(
            [nd.translation if nd.translation else [0.0, 0.0, 0.0] for nd in nodes], dtype=np.float32
        ) if self.n_nodes else np.zeros((0, 3), dtype=np.float32)
        self.base_rots = np.array(
            [nd.rotation if nd.rotation else [0.0, 0.0, 0.0, 1.0] for nd in nodes], dtype=np.float32
        ) if self.n_nodes else np.zeros((0, 4), dtype=np.float32)
        self.base_scales = np.array(
            [nd.scale if nd.scale else [1.0, 1.0, 1.0] for nd in nodes], dtype=np.float32
        ) if self.n_nodes else np.zeros((0, 3), dtype=np.float32)
        self.raw_mats = [
            np.array(nd.matrix, dtype=np.float32).reshape((4, 4)).T if nd.matrix else None for nd in nodes
        ]

        # Topological parent->child evaluation order (`topo_order`)
        self.parents = [-1] * self.n_nodes
        children_of = [[] for _ in range(self.n_nodes)]
        for i, nd in enumerate(nodes):
            for c in nd.children or []:
                self.parents[c] = i
                children_of[i].append(c)
        self.topo_order: list[int] = []
        roots = [i for i in range(self.n_nodes) if self.parents[i] < 0]
        stack = list(reversed(roots))
        visited = set()
        while stack:
            u = stack.pop()
            if u in visited:
                continue
            visited.add(u)
            self.topo_order.append(u)
            for c in reversed(children_of[u]):
                stack.append(c)
        for i in range(self.n_nodes):
            if i not in visited:
                self.topo_order.append(i)

        # Decode animations once
        self.animations: dict[str, dict] = {}
        for idx, anim in enumerate(g.animations or []):
            nm = anim.name or f"anim_{idx}"
            channels = []
            max_t = 0.0
            for ch in anim.channels:
                if ch.target.node is None:
                    continue
                samp = anim.samplers[ch.sampler]
                times = read_accessor(g, blob, samp.input).astype(np.float32)
                vals = read_accessor(g, blob, samp.output).astype(np.float32)
                if samp.interpolation == "CUBICSPLINE" and vals.shape[0] == times.shape[0] * 3:
                    vals = vals[1::3]
                if len(times) > 0 and float(times[-1]) > max_t:
                    max_t = float(times[-1])
                channels.append((int(ch.target.node), ch.target.path, times, vals))
            self.animations[nm] = {"duration": max(0.01, max_t), "channels": channels}

        # Decode skins
        self.skins = []
        for sk in g.skins or []:
            joints = np.array(sk.joints, dtype=np.int32)
            n_j = len(joints)
            if sk.inverseBindMatrices is not None:
                ibms = read_accessor(g, blob, sk.inverseBindMatrices).astype(np.float32).reshape((n_j, 4, 4)).transpose((0, 2, 1))
            else:
                ibms = np.repeat(np.eye(4, dtype=np.float32)[None, ...], n_j, axis=0)
            # Zero out any accidental twist-bone weights at load time
            twist_mask = np.array(["twist" in (self.node_names[j].lower()) for j in joints], dtype=bool)
            self.skins.append({"joints": joints, "ibms": np.ascontiguousarray(ibms), "twist_mask": twist_mask})

        # Decode mesh primitives
        self.primitives = []
        for node_idx, nd in enumerate(nodes):
            if nd.mesh is None:
                continue
            mesh_def = g.meshes[nd.mesh]
            skin_idx = nd.skin if (nd.skin is not None and nd.skin < len(self.skins)) else None
            for prim in mesh_def.primitives:
                attrs = prim.attributes
                pos = read_accessor(g, blob, attrs.POSITION).astype(np.float32)
                if prim.indices is not None:
                    idx = read_accessor(g, blob, prim.indices).astype(np.int32).reshape((-1, 3))
                else:
                    idx = np.arange(pos.shape[0], dtype=np.int32).reshape((-1, 3))
                if attrs.NORMAL is not None:
                    nrm = read_accessor(g, blob, attrs.NORMAL).astype(np.float32)
                else:
                    nrm = trimesh.Trimesh(vertices=pos, faces=idx, process=False).vertex_normals.astype(np.float32)
                uv = read_accessor(g, blob, attrs.TEXCOORD_0).astype(np.float32) if attrs.TEXCOORD_0 is not None else np.zeros((pos.shape[0], 2), dtype=np.float32)
                if attrs.TANGENT is not None:
                    tan = read_accessor(g, blob, attrs.TANGENT).astype(np.float32)
                else:
                    up = np.where(np.abs(nrm[:, 1:2]) < 0.99, np.array([[0.0, 1.0, 0.0]], dtype=np.float32), np.array([[1.0, 0.0, 0.0]], dtype=np.float32))
                    t3 = np.cross(up, nrm)
                    t3 /= np.linalg.norm(t3, axis=-1, keepdims=True) + 1e-8
                    tan = np.concatenate([t3, np.ones((pos.shape[0], 1), dtype=np.float32)], axis=-1)

                joints = None
                weights = None
                if skin_idx is not None and attrs.JOINTS_0 is not None and attrs.WEIGHTS_0 is not None:
                    sk_info = self.skins[skin_idx]
                    joints = np.clip(read_accessor(g, blob, attrs.JOINTS_0).astype(np.int32), 0, len(sk_info["joints"]) - 1)
                    weights = read_accessor(g, blob, attrs.WEIGHTS_0).astype(np.float32)
                    if np.any(sk_info["twist_mask"]):
                        for c_i in range(4):
                            weights[sk_info["twist_mask"][joints[:, c_i]], c_i] = 0.0
                    wsum = np.sum(weights, axis=-1, keepdims=True)
                    weights = np.where(wsum > 1e-6, weights / np.maximum(wsum, 1e-6), np.array([[1.0, 0.0, 0.0, 0.0]], dtype=np.float32))

                mat_idx = prim.material if (prim.material is not None and 0 <= prim.material < len(self.materials)) else 0
                pos_h = np.concatenate([pos, np.ones((pos.shape[0], 1), dtype=np.float32)], axis=-1)
                self.primitives.append(
                    {
                        "node_idx": node_idx,
                        "skin_idx": skin_idx,
                        "pos_h": np.ascontiguousarray(pos_h, dtype=np.float32),
                        "nrm": np.ascontiguousarray(nrm, dtype=np.float32),
                        "tan": np.ascontiguousarray(tan, dtype=np.float32),
                        "uv": np.ascontiguousarray(uv, dtype=np.float32),
                        "faces": np.ascontiguousarray(idx, dtype=np.int32),
                        "joints": joints,
                        "weights": weights,
                        "mat": self.materials[mat_idx],
                    }
                )

        self.bind_worlds = self._compute_world_from_trs(self.base_trans, self.base_rots, self.base_scales, use_raw=True)

    @staticmethod
    def _decode_materials(g, blob: bytes, base_dir: Path, two_tone_arm04: bool) -> list[dict]:
        mats = []
        rng = np.random.default_rng(202304) if two_tone_arm04 else None
        for m in g.materials or []:
            pbr = m.pbrMetallicRoughness
            bf = tuple(pbr.baseColorFactor) if (pbr and pbr.baseColorFactor) else (1.0, 1.0, 1.0, 1.0)
            bf_lin = np.array([bf[0] ** 2.2, bf[1] ** 2.2, bf[2] ** 2.2, bf[3]], dtype=np.float32)
            mf = float(pbr.metallicFactor) if (pbr and pbr.metallicFactor is not None) else 1.0
            rf = float(pbr.roughnessFactor) if (pbr and pbr.roughnessFactor is not None) else 1.0
            ef = np.array(m.emissiveFactor if m.emissiveFactor else [0.0, 0.0, 0.0], dtype=np.float32)

            alb = decode_gltf_image(g, blob, pbr.baseColorTexture if pbr else None, base_dir, srgb=True)
            orm = decode_gltf_image(g, blob, pbr.metallicRoughnessTexture if pbr else None, base_dir, srgb=False)
            occ = decode_gltf_image(g, blob, m.occlusionTexture, base_dir, srgb=False)
            if orm is not None and occ is not None and orm.shape[:2] == occ.shape[:2]:
                orm = orm.copy()
                orm[..., 0] = occ[..., 0]
            nrm = decode_gltf_image(g, blob, m.normalTexture, base_dir, srgb=False)
            emi = decode_gltf_image(g, blob, m.emissiveTexture, base_dir, srgb=True)

            if two_tone_arm04 and alb is not None:
                alb = alb.copy()
                th, tw, _ = alb.shape
                r, gc, b = alb[..., 0], alb[..., 1], alb[..., 2]
                warm_ratio = r / np.maximum(b, 0.004)
                t1 = np.clip((r - 0.11) / 0.13, 0.0, 1.0)
                t2 = np.clip((r - 0.30) / 0.12, 0.0, 1.0)
                edge_band = (t1 * t1 * (3.0 - 2.0 * t1)) * (1.0 - t2 * t2 * (3.0 - 2.0 * t2))
                tw_r = np.clip((warm_ratio - 1.36) / 0.32, 0.0, 1.0)
                bronze_mask = ((tw_r * tw_r * (3.0 - 2.0 * tw_r)) * edge_band)[..., None]
                raw_n = rng.standard_normal((th, tw)).astype(np.float32)
                aniso = ndimage.gaussian_filter(raw_n, sigma=(1.2, 5.2), mode="wrap")
                aniso /= max(1e-6, float(aniso.std()))
                grain = np.clip(1.0 + 0.045 * aniso, 0.94, 1.06)[..., None]
                lum = (0.2126 * r + 0.7152 * gc + 0.0722 * b)[..., None]
                steel_col = np.array([0.098, 0.112, 0.138], dtype=np.float32)[None, None, :] * (0.50 + 2.85 * np.clip(lum, 0.018, 0.34)) * grain
                bronze_col = np.array([0.465, 0.268, 0.074], dtype=np.float32)[None, None, :] * (0.74 + 1.85 * np.clip(lum, 0.05, 0.42))
                alb[..., :3] = steel_col * (1.0 - bronze_mask) + bronze_col * bronze_mask
                if orm is not None and orm.shape[0] > 4:
                    orm = orm.copy()
                    orm[..., 1] = np.clip(orm[..., 1] * 0.78, 0.16, 0.52)
                    orm[..., 2] = np.maximum(orm[..., 2], 0.88)

            mats.append(
                {
                    "albedo_tex": alb if alb is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                    "orm_tex": orm if orm is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                    "has_orm_tex": orm is not None,
                    "normal_tex": nrm if nrm is not None else make_solid_tex((0.5, 0.5, 1.0, 1.0)),
                    "has_normal_tex": nrm is not None,
                    "emissive_tex": emi if emi is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                    "base_factor": bf_lin,
                    "metal_factor": mf,
                    "rough_factor": rf,
                    "emissive_factor": ef,
                    "double_sided": bool(m.doubleSided),
                }
            )
        if not mats:
            mats.append(
                {
                    "albedo_tex": make_solid_tex((0.72, 0.75, 0.80, 1.0)),
                    "orm_tex": make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                    "has_orm_tex": False,
                    "normal_tex": make_solid_tex((0.5, 0.5, 1.0, 1.0)),
                    "has_normal_tex": False,
                    "emissive_tex": make_solid_tex((0.0, 0.0, 0.0, 1.0)),
                    "base_factor": np.array([1.0, 1.0, 1.0, 1.0], dtype=np.float32),
                    "metal_factor": 0.85,
                    "rough_factor": 0.28,
                    "emissive_factor": np.zeros(3, dtype=np.float32),
                    "double_sided": False,
                }
            )
        return mats

    def _compute_world_from_trs(
        self, trans: np.ndarray, rots: np.ndarray, scales: np.ndarray, use_raw: bool = False
    ) -> list[np.ndarray]:
        worlds: list[np.ndarray] = [np.eye(4, dtype=np.float32)] * self.n_nodes
        for i in self.topo_order:
            loc = self.raw_mats[i] if (use_raw and self.raw_mats[i] is not None) else trs_to_mat4(trans[i], rots[i], scales[i])
            p = self.parents[i]
            worlds[i] = loc if p < 0 else (worlds[p] @ loc)
        return worlds

    def _sample_local_trs(self, clip_name: str | None, t_sec: float, loop: bool = True) -> tuple[np.ndarray, np.ndarray, np.ndarray, bool]:
        trans = self.base_trans.copy()
        rots = self.base_rots.copy()
        scales = self.base_scales.copy()
        if not clip_name or not self.animations:
            return trans, rots, scales, False

        candidates = [clip_name, *CLIP_FALLBACK_ALIASES.get(clip_name, [])]
        anim = next((self.animations[c] for c in candidates if c in self.animations), None)
        if anim is None:
            if self.skins:
                self.missing_native_clips.add(clip_name)
            return trans, rots, scales, False
        self.native_clip_hits += 1

        dur = anim["duration"]
        t_eval = (t_sec % dur) if (loop and dur > 0.05) else min(max(0.0, t_sec), dur)
        for node_idx, path_kind, times, vals in anim["channels"]:
            if len(times) == 1 or t_eval <= times[0]:
                v = vals[0]
            elif t_eval >= times[-1]:
                v = vals[-1]
            else:
                k = max(0, min(len(times) - 2, int(np.searchsorted(times, t_eval, side="right")) - 1))
                alpha = float((t_eval - times[k]) / max(1e-6, times[k + 1] - times[k]))
                v = quat_slerp(vals[k], vals[k + 1], alpha) if path_kind == "rotation" else ((1.0 - alpha) * vals[k] + alpha * vals[k + 1])
            if path_kind == "translation":
                trans[node_idx] = v
            elif path_kind == "rotation":
                rots[node_idx] = v
            elif path_kind == "scale":
                scales[node_idx] = v
        return trans, rots, scales, True

    def evaluate_posed_worlds(
        self,
        clip_name: str | None,
        t_sec: float,
        loop: bool = True,
        prev_clip: str | None = None,
        prev_t_sec: float = 0.0,
        prev_loop: bool = True,
        blend_alpha: float = 1.0,
        acting_time: float = 0.0,
        is_speaking: bool = False,
        speech_energy: float = 0.0,
        head_yaw_offset: float = 0.0,
        head_pitch_offset: float = 0.0,
    ) -> list[np.ndarray]:
        if self.n_nodes == 0:
            return []

        # 100% Native Per-Character Skeleton Evaluation (ZERO cross-skeleton `forge_shared_clips.glb` retargeting!)
        t1, r1, s1, _ok1 = self._sample_local_trs(clip_name, t_sec, loop=loop)

        if prev_clip and blend_alpha < 0.999:
            t0, r0, s0, ok0 = self._sample_local_trs(prev_clip, prev_t_sec, loop=prev_loop)
            if ok0:
                a = smootherstep01(blend_alpha)
                t1 = (1.0 - a) * t0 + a * t1
                s1 = (1.0 - a) * s0 + a * s1
                for i in range(self.n_nodes):
                    r1[i] = quat_slerp(r0[i], r1[i], a)

        # Secondary Cinema Acting: organic breathing + speaker articulation (servo-locked zero spine flex on `titan_28` Zero Mech!)
        if self.skins and (acting_time > 0.0 or is_speaking or abs(head_yaw_offset) > 1e-4 or abs(head_pitch_offset) > 1e-4):
            breath = 0.0 if self.is_cyber_mech else (math.sin(acting_time * 2.15) * 0.022)
            speak_nod = (
                (0.0 if self.is_cyber_mech else (math.sin(acting_time * 7.8) * 0.048 + math.sin(acting_time * 12.4 + 0.7) * 0.028)) * speech_energy
                if is_speaking
                else 0.0
            )
            speak_yaw = math.sin(acting_time * 4.3 + 1.1) * (0.018 if self.is_cyber_mech else 0.036) * speech_energy if is_speaking else 0.0
            chest_lean = 0.0 if self.is_cyber_mech else ((0.028 * speech_energy * math.sin(acting_time * 3.6)) if is_speaking else 0.0)
            for idx, nm in enumerate(self.node_names):
                low = nm.lower()
                if not self.is_cyber_mech and low in ("spine_01", "spine1", "spine"):
                    dq = euler_xyz_quat(breath * 0.65 + chest_lean * 0.5, 0.0, 0.0)
                    r1[idx] = quat_mul(r1[idx], dq)
                elif not self.is_cyber_mech and low in ("spine_02", "spine2", "chest", "upperchest"):
                    dq = euler_xyz_quat(breath + chest_lean, speak_yaw * 0.35, 0.0)
                    r1[idx] = quat_mul(r1[idx], dq)
                elif low in ("neck", "neck_01"):
                    dq = euler_xyz_quat(head_pitch_offset * 0.4 + speak_nod * 0.45, head_yaw_offset * 0.45 + speak_yaw * 0.5, 0.0)
                    r1[idx] = quat_mul(r1[idx], dq)
                elif low in ("head", "head_01"):
                    dq = euler_xyz_quat(head_pitch_offset * 0.6 + speak_nod, head_yaw_offset * 0.55 + speak_yaw, 0.0)
                    r1[idx] = quat_mul(r1[idx], dq)

        return self._compute_world_from_trs(t1, r1, s1, use_raw=(clip_name is None))

    def collect_drawcalls_from_worlds(
        self, world_mats: list[np.ndarray], actor_mat: np.ndarray, actor_id: int, rim_boost: float = 1.0
    ) -> list[dict]:
        out = []
        act_rot = actor_mat[:3, :3]
        act_nrm = np.linalg.inv(act_rot).T

        skin_joint_mats = []
        for sk in self.skins:
            joints = sk["joints"]
            ibms = sk["ibms"]
            jm = np.empty((len(joints), 4, 4), dtype=np.float32)
            for ji, jnode in enumerate(joints):
                jm[ji] = world_mats[jnode] @ ibms[ji]
            skin_joint_mats.append(jm)

        for prim in self.primitives:
            pos_h = prim["pos_h"]
            nrm = prim["nrm"]
            tan = prim["tan"]
            if prim["skin_idx"] is not None and prim["joints"] is not None:
                jm = skin_joint_mats[prim["skin_idx"]]
                j_idx = prim["joints"]
                w = prim["weights"]
                skin_m = (
                    w[:, 0, None, None] * jm[j_idx[:, 0]]
                    + w[:, 1, None, None] * jm[j_idx[:, 1]]
                    + w[:, 2, None, None] * jm[j_idx[:, 2]]
                    + w[:, 3, None, None] * jm[j_idx[:, 3]]
                )
                v_local = np.einsum("vij,vj->vi", skin_m, pos_h)[:, :3]
                n_local = np.einsum("vij,vj->vi", skin_m[:, :3, :3], nrm)
                t_local = np.einsum("vij,vj->vi", skin_m[:, :3, :3], tan[:, :3])
            else:
                nm = world_mats[prim["node_idx"]]
                v_local = (pos_h @ nm.T)[:, :3]
                n_local = nrm @ np.linalg.inv(nm[:3, :3])
                t_local = tan[:, :3] @ nm[:3, :3].T

            vh = np.concatenate([v_local, np.ones((v_local.shape[0], 1), dtype=np.float32)], axis=-1)
            v_world = (vh @ actor_mat.T)[:, :3]
            n_world = n_local @ act_nrm.T
            t_xyz = t_local @ act_rot.T
            n_world /= np.linalg.norm(n_world, axis=-1, keepdims=True) + 1e-8
            t_xyz /= np.linalg.norm(t_xyz, axis=-1, keepdims=True) + 1e-8
            t_world = np.concatenate([t_xyz, tan[:, 3:4]], axis=-1).astype(np.float32)

            out.append(
                {
                    "v_world": np.ascontiguousarray(v_world, dtype=np.float32),
                    "n_world": np.ascontiguousarray(n_world, dtype=np.float32),
                    "t_world": np.ascontiguousarray(t_world, dtype=np.float32),
                    "uv": prim["uv"],
                    "faces": prim["faces"],
                    "mat": prim["mat"],
                    "actor_id": actor_id,
                    "rim_boost": rim_boost,
                }
            )
        return out


def resolve_socket_index(glb: PredecodedGLB, name: str, fallback_idx: int) -> int:
    if name in glb.name_to_idx:
        return glb.name_to_idx[name]
    low = name.lower()
    for i, nm in enumerate(glb.node_names):
        if nm.lower() == low:
            return i
    if glb.skins and fallback_idx < len(glb.skins[0]["joints"]):
        return int(glb.skins[0]["joints"][fallback_idx])
    return min(max(0, fallback_idx), max(0, glb.n_nodes - 1))


# ==============================================================================
# 2. NUMBA SHADOW-MAP + DEFERRED G-BUFFER + CHIAROSCUROVOLUMETRIC SHADERS
# ==============================================================================
@njit(cache=True)
def rasterize_shadow_depth(
    shadow_z: np.ndarray,
    v_world: np.ndarray,
    faces: np.ndarray,
    light_right: np.ndarray,
    light_up: np.ndarray,
    light_fwd: np.ndarray,
    stage_center: np.ndarray,
    ortho_half_extent: float,
) -> None:
    sh_h, sh_w = shadow_z.shape
    inv_ext = 1.0 / ortho_half_extent
    n_v = v_world.shape[0]
    sx = np.empty(n_v, dtype=np.float32)
    sy = np.empty(n_v, dtype=np.float32)
    sz = np.empty(n_v, dtype=np.float32)

    for i in range(n_v):
        rx = v_world[i, 0] - stage_center[0]
        ry = v_world[i, 1] - stage_center[1]
        rz = v_world[i, 2] - stage_center[2]
        lx = (rx * light_right[0] + ry * light_right[1] + rz * light_right[2]) * inv_ext
        ly = (rx * light_up[0] + ry * light_up[1] + rz * light_up[2]) * inv_ext
        lz = rx * light_fwd[0] + ry * light_fwd[1] + rz * light_fwd[2]
        sx[i] = (lx * 0.5 + 0.5) * sh_w
        sy[i] = (0.5 - ly * 0.5) * sh_h
        sz[i] = lz

    for fi in range(faces.shape[0]):
        i0, i1, i2 = faces[fi, 0], faces[fi, 1], faces[fi, 2]
        x0, y0, z0 = sx[i0], sy[i0], sz[i0]
        x1, y1, z1 = sx[i1], sy[i1], sz[i1]
        x2, y2, z2 = sx[i2], sy[i2], sz[i2]
        area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(area) < 1e-5:
            continue
        inv_area = 1.0 / area
        minx = max(0, int(math.floor(min(x0, x1, x2))))
        maxx = min(sh_w - 1, int(math.ceil(max(x0, x1, x2))))
        miny = max(0, int(math.floor(min(y0, y1, y2))))
        maxy = min(sh_h - 1, int(math.ceil(max(y0, y1, y2))))
        if minx > maxx or miny > maxy:
            continue
        for y in range(miny, maxy + 1):
            yf = y + 0.5
            for x in range(minx, maxx + 1):
                xf = x + 0.5
                w0 = ((x1 - xf) * (y2 - yf) - (x2 - xf) * (y1 - yf)) * inv_area
                w1 = ((x2 - xf) * (y0 - yf) - (x0 - xf) * (y2 - yf)) * inv_area
                w2 = 1.0 - w0 - w1
                if w0 < 0.0 or w1 < 0.0 or w2 < 0.0:
                    continue
                zz = w0 * z0 + w1 * z1 + w2 * z2
                if zz < shadow_z[y, x]:
                    shadow_z[y, x] = zz


@njit(cache=True)
def rasterize_gbuffer_drawcall(
    zbuf: np.ndarray,
    gb_albedo: np.ndarray,
    gb_normal: np.ndarray,
    gb_orm: np.ndarray,
    gb_emissive: np.ndarray,
    gb_wpos: np.ndarray,
    gb_actor: np.ndarray,
    v_cam: np.ndarray,
    v_world: np.ndarray,
    n_world: np.ndarray,
    t_world: np.ndarray,
    uvs: np.ndarray,
    faces: np.ndarray,
    albedo_tex: np.ndarray,
    normal_tex: np.ndarray,
    orm_tex: np.ndarray,
    emissive_tex: np.ndarray,
    base_factor: np.ndarray,
    metal_factor: float,
    rough_factor: float,
    emissive_factor: np.ndarray,
    has_orm_tex: bool,
    has_normal_tex: bool,
    double_sided: bool,
    actor_id: int,
    fov_scale: float,
    near_clip: float,
) -> None:
    height, width = zbuf.shape
    aspect = float(width) / float(height)
    n_verts = v_cam.shape[0]
    px = np.empty(n_verts, dtype=np.float32)
    py = np.empty(n_verts, dtype=np.float32)
    inv_z = np.empty(n_verts, dtype=np.float32)

    for i in range(n_verts):
        zc = -v_cam[i, 2]
        if zc < near_clip:
            inv_z[i] = -1.0
            px[i] = 0.0
            py[i] = 0.0
        else:
            iz = 1.0 / zc
            inv_z[i] = iz
            ndc_x = (v_cam[i, 0] * iz) * (fov_scale / aspect)
            ndc_y = (v_cam[i, 1] * iz) * fov_scale
            px[i] = (ndc_x * 0.5 + 0.5) * width
            py[i] = (0.5 - ndc_y * 0.5) * height

    has_em = (emissive_factor[0] + emissive_factor[1] + emissive_factor[2]) > 1e-4

    for fi in range(faces.shape[0]):
        i0, i1, i2 = faces[fi, 0], faces[fi, 1], faces[fi, 2]
        iz0, iz1, iz2 = inv_z[i0], inv_z[i1], inv_z[i2]
        if iz0 <= 0.0 or iz1 <= 0.0 or iz2 <= 0.0:
            continue
        x0, y0 = px[i0], py[i0]
        x1, y1 = px[i1], py[i1]
        x2, y2 = px[i2], py[i2]
        area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if not double_sided and area >= 0.0:
            continue
        if abs(area) < 1e-5:
            continue
        inv_area = 1.0 / area
        flip_norm = 1.0 if area < 0.0 else -1.0

        minx = max(0, int(math.floor(min(x0, x1, x2))))
        maxx = min(width - 1, int(math.ceil(max(x0, x1, x2))))
        miny = max(0, int(math.floor(min(y0, y1, y2))))
        maxy = min(height - 1, int(math.ceil(max(y0, y1, y2))))
        if minx > maxx or miny > maxy:
            continue

        for y in range(miny, maxy + 1):
            yf = y + 0.5
            for x in range(minx, maxx + 1):
                xf = x + 0.5
                w0 = ((x1 - xf) * (y2 - yf) - (x2 - xf) * (y1 - yf)) * inv_area
                w1 = ((x2 - xf) * (y0 - yf) - (x0 - xf) * (y2 - yf)) * inv_area
                w2 = 1.0 - w0 - w1
                if w0 < 0.0 or w1 < 0.0 or w2 < 0.0:
                    continue
                iz = w0 * iz0 + w1 * iz1 + w2 * iz2
                if iz <= 0.0:
                    continue
                depth = 1.0 / iz
                if depth >= zbuf[y, x]:
                    continue

                pw0 = w0 * iz0 * depth
                pw1 = w1 * iz1 * depth
                pw2 = w2 * iz2 * depth
                u = pw0 * uvs[i0, 0] + pw1 * uvs[i1, 0] + pw2 * uvs[i2, 0]
                v = pw0 * uvs[i0, 1] + pw1 * uvs[i1, 1] + pw2 * uvs[i2, 1]

                ar, ag, ab, aa = sample_tex_bilinear(albedo_tex, u, v)
                if aa * base_factor[3] < 0.15:
                    continue

                zbuf[y, x] = depth
                gb_actor[y, x] = actor_id
                gb_albedo[y, x, 0] = ar * base_factor[0]
                gb_albedo[y, x, 1] = ag * base_factor[1]
                gb_albedo[y, x, 2] = ab * base_factor[2]

                if has_orm_tex:
                    or_r, or_g, or_b, _ = sample_tex_bilinear(orm_tex, u, v)
                    gb_orm[y, x, 0] = or_r if or_r > 0.02 else 1.0
                    gb_orm[y, x, 1] = min(1.0, max(0.05, or_g * rough_factor))
                    gb_orm[y, x, 2] = min(1.0, max(0.0, or_b * metal_factor))
                else:
                    gb_orm[y, x, 0] = 1.0
                    gb_orm[y, x, 1] = min(1.0, max(0.05, rough_factor))
                    gb_orm[y, x, 2] = min(1.0, max(0.0, metal_factor))

                nx = (pw0 * n_world[i0, 0] + pw1 * n_world[i1, 0] + pw2 * n_world[i2, 0]) * flip_norm
                ny = (pw0 * n_world[i0, 1] + pw1 * n_world[i1, 1] + pw2 * n_world[i2, 1]) * flip_norm
                nz = (pw0 * n_world[i0, 2] + pw1 * n_world[i1, 2] + pw2 * n_world[i2, 2]) * flip_norm
                nl = math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
                nx, ny, nz = nx / nl, ny / nl, nz / nl

                if has_normal_tex:
                    tnx, tny, tnz, _ = sample_tex_bilinear(normal_tex, u, v)
                    mnx, mny, mnz = tnx * 2.0 - 1.0, tny * 2.0 - 1.0, tnz * 2.0 - 1.0
                    tx = pw0 * t_world[i0, 0] + pw1 * t_world[i1, 0] + pw2 * t_world[i2, 0]
                    ty = pw0 * t_world[i0, 1] + pw1 * t_world[i1, 1] + pw2 * t_world[i2, 1]
                    tz = pw0 * t_world[i0, 2] + pw1 * t_world[i1, 2] + pw2 * t_world[i2, 2]
                    tw = t_world[i0, 3]
                    ndott = nx * tx + ny * ty + nz * tz
                    tx -= nx * ndott
                    ty -= ny * ndott
                    tz -= nz * ndott
                    tl = math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-8
                    tx, ty, tz = tx / tl, ty / tl, tz / tl
                    bx = (ny * tz - nz * ty) * tw
                    by = (nz * tx - nx * tz) * tw
                    bz = (nx * ty - ny * tx) * tw
                    wx = tx * mnx + bx * mny + nx * mnz
                    wy = ty * mnx + by * mny + ny * mnz
                    wz = tz * mnx + bz * mny + nz * mnz
                    wl = math.sqrt(wx * wx + wy * wy + wz * wz) + 1e-8
                    nx, ny, nz = wx / wl, wy / wl, wz / wl

                gb_normal[y, x, 0] = nx
                gb_normal[y, x, 1] = ny
                gb_normal[y, x, 2] = nz

                gb_wpos[y, x, 0] = pw0 * v_world[i0, 0] + pw1 * v_world[i1, 0] + pw2 * v_world[i2, 0]
                gb_wpos[y, x, 1] = pw0 * v_world[i0, 1] + pw1 * v_world[i1, 1] + pw2 * v_world[i2, 1]
                gb_wpos[y, x, 2] = pw0 * v_world[i0, 2] + pw1 * v_world[i1, 2] + pw2 * v_world[i2, 2]

                if has_em:
                    er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                    gb_emissive[y, x, 0] = er * emissive_factor[0]
                    gb_emissive[y, x, 1] = eg * emissive_factor[1]
                    gb_emissive[y, x, 2] = eb * emissive_factor[2]
                else:
                    gb_emissive[y, x, 0] = 0.0
                    gb_emissive[y, x, 1] = 0.0
                    gb_emissive[y, x, 2] = 0.0


@njit(cache=True)
def shade_cinema_gbuffer(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    ssao_map: np.ndarray,
    gb_albedo: np.ndarray,
    gb_normal: np.ndarray,
    gb_orm: np.ndarray,
    gb_emissive: np.ndarray,
    gb_wpos: np.ndarray,
    gb_actor: np.ndarray,
    pano_tex: np.ndarray,
    shadow_z: np.ndarray,
    light_right: np.ndarray,
    light_up: np.ndarray,
    light_fwd: np.ndarray,
    stage_center: np.ndarray,
    ortho_half_extent: float,
    cam_pos: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    sun_dir: np.ndarray,
    sun_col: np.ndarray,
    sky_col: np.ndarray,
    rim_col: np.ndarray,
    fog_col: np.ndarray,
    fog_density: float,
    vol_col: np.ndarray,
    vol_strength: float,
    point_lights: np.ndarray,
    wet_puddles: bool,
    foot_a: np.ndarray,
    foot_b: np.ndarray,
) -> None:
    H, W, _ = fb_hdr.shape
    sh_h, sh_w = shadow_z.shape
    aspect = float(W) / float(H)
    inv_ext = 1.0 / ortho_half_extent
    n_pts = point_lights.shape[0]

    for y in range(H):
        ndc_y = (1.0 - ((y + 0.5) / H) * 2.0) / fov_scale
        for x in range(W):
            depth = zbuf[y, x]
            act = gb_actor[y, x]

            # Camera world ray for volumetric god-rays (applies to BOTH sky and geometry!)
            ndc_x = (((x + 0.5) / W) * 2.0 - 1.0) * (aspect / fov_scale)
            rx_w = ndc_x * view_rot[0, 0] + ndc_y * view_rot[1, 0] - view_rot[2, 0]
            ry_w = ndc_x * view_rot[0, 1] + ndc_y * view_rot[1, 1] - view_rot[2, 1]
            rz_w = ndc_x * view_rot[0, 2] + ndc_y * view_rot[1, 2] - view_rot[2, 2]
            rlen = math.sqrt(rx_w * rx_w + ry_w * ry_w + rz_w * rz_w) + 1e-8
            rdx, rdy, rdz = rx_w / rlen, ry_w / rlen, rz_w / rlen

            if act > 0:
                wpx, wpy, wpz = gb_wpos[y, x, 0], gb_wpos[y, x, 1], gb_wpos[y, x, 2]
                nx, ny, nz = gb_normal[y, x, 0], gb_normal[y, x, 1], gb_normal[y, x, 2]
                albedo_r, albedo_g, albedo_b = gb_albedo[y, x, 0], gb_albedo[y, x, 1], gb_albedo[y, x, 2]
                ao = gb_orm[y, x, 0] * ssao_map[y, x]
                rough = gb_orm[y, x, 1]
                metal = gb_orm[y, x, 2]
                vx, vy, vz = -rdx, -rdy, -rdz
                cam_dist = math.sqrt((cam_pos[0] - wpx) ** 2 + (cam_pos[1] - wpy) ** 2 + (cam_pos[2] - wpz) ** 2) + 1e-8

                # Wet courtyard / throne marble specular reflections
                if wet_puddles and act == 1 and ny > 0.84 and metal < 0.30 and wpy < 0.38:
                    pw1 = math.sin(wpx * 1.85 + wpz * 1.22) * math.cos(wpx * 1.32 - wpz * 1.64)
                    pw2 = 0.50 * math.sin(wpx * 3.55 - wpz * 2.80 + 0.6)
                    puddle = max(0.0, min(1.0, (0.52 + 0.44 * (pw1 + pw2) - 0.46) / 0.24))
                    if puddle > 0.02:
                        albedo_r *= 1.0 - 0.46 * puddle
                        albedo_g *= 1.0 - 0.46 * puddle
                        albedo_b *= 1.0 - 0.42 * puddle
                        rough = min(rough, 0.045 + 0.16 * (1.0 - puddle))

                # Polish character armor micro-gloss for cinema close-ups
                if act >= 2 and metal > 0.45:
                    rough = max(0.08, rough * 0.84)

                # 5-tap PCF 3D Shadow Map lookup
                srx = wpx - stage_center[0] + nx * 0.035
                sry = wpy - stage_center[1] + ny * 0.035
                srz = wpz - stage_center[2] + nz * 0.035
                slx = (srx * light_right[0] + sry * light_right[1] + srz * light_right[2]) * inv_ext
                sly = (srx * light_up[0] + sry * light_up[1] + srz * light_up[2]) * inv_ext
                slz = srx * light_fwd[0] + sry * light_fwd[1] + srz * light_fwd[2]
                spx = (slx * 0.5 + 0.5) * sh_w
                spy = (0.5 - sly * 0.5) * sh_h
                shadow_vis = 1.0
                if 2.0 <= spx < sh_w - 2.0 and 2.0 <= spy < sh_h - 2.0:
                    ix, iy = int(spx), int(spy)
                    bias = 0.055
                    lit_sum = 0.0
                    if slz - bias <= shadow_z[iy, ix]:
                        lit_sum += 1.0
                    if slz - bias <= shadow_z[iy, ix + 1]:
                        lit_sum += 1.0
                    if slz - bias <= shadow_z[iy, ix - 1]:
                        lit_sum += 1.0
                    if slz - bias <= shadow_z[iy + 1, ix]:
                        lit_sum += 1.0
                    if slz - bias <= shadow_z[iy - 1, ix]:
                        lit_sum += 1.0
                    shadow_vis = 0.12 + 0.88 * (lit_sum * 0.2)

                # Contact AO under Siris & Titan boots
                ground_ao = 1.0
                if foot_a[1] > -100.0 and abs(wpy - foot_a[1]) < 0.22:
                    ra = math.hypot(wpx - foot_a[0], wpz - foot_a[2])
                    if ra < 0.72:
                        ground_ao = min(ground_ao, max(0.18, (ra / 0.72) ** 1.35))
                if foot_b[1] > -100.0 and abs(wpy - foot_b[1]) < 0.26:
                    rb = math.hypot(wpx - foot_b[0], wpz - foot_b[2])
                    if rb < 0.92:
                        ground_ao = min(ground_ao, max(0.18, (rb / 0.92) ** 1.35))
                ao *= ground_ao
                shadow_vis *= ground_ao

                ndotv = max(0.002, nx * vx + ny * vy + nz * vz)
                f0_r = 0.04 * (1.0 - metal) + albedo_r * metal
                f0_g = 0.04 * (1.0 - metal) + albedo_g * metal
                f0_b = 0.04 * (1.0 - metal) + albedo_b * metal
                kd = 1.0 - metal

                # Key directional GGX
                hx, hy, hz = vx + sun_dir[0], vy + sun_dir[1], vz + sun_dir[2]
                hl = math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-8
                hx, hy, hz = hx / hl, hy / hl, hz / hl
                ndotl = max(0.0, nx * sun_dir[0] + ny * sun_dir[1] + nz * sun_dir[2])
                ndoth = max(0.0, nx * hx + ny * hy + nz * hz)

                a = rough * rough
                a2 = a * a
                denom = ndoth * ndoth * (a2 - 1.0) + 1.0
                D = a2 / (math.pi * denom * denom + 1e-6)
                k = ((rough + 1.0) ** 2) * 0.125
                G = (ndotv / (ndotv * (1.0 - k) + k)) * (ndotl / (ndotl * (1.0 - k) + k))
                fres = (1.0 - max(0.0, vx * hx + vy * hy + vz * hz)) ** 5
                fr = f0_r + (1.0 - f0_r) * fres
                fg = f0_g + (1.0 - f0_g) * fres
                fb = f0_b + (1.0 - f0_b) * fres
                spec_s = (D * G) / (4.0 * ndotv * max(ndotl, 0.001) + 1e-5)

                diff_r = albedo_r * kd * (sun_col[0] * ndotl * shadow_vis / math.pi)
                diff_g = albedo_g * kd * (sun_col[1] * ndotl * shadow_vis / math.pi)
                diff_b = albedo_b * kd * (sun_col[2] * ndotl * shadow_vis / math.pi)
                spec_r = fr * spec_s * ndotl * sun_col[0] * shadow_vis
                spec_g = fg * spec_s * ndotl * sun_col[1] * shadow_vis
                spec_b = fb * spec_s * ndotl * sun_col[2] * shadow_vis

                # Practical Point Lights (flickering torches, QIP blade glow, cloning pods)
                for pi in range(n_pts):
                    plx = point_lights[pi, 0] - wpx
                    ply = point_lights[pi, 1] - wpy
                    plz = point_lights[pi, 2] - wpz
                    p_rad = point_lights[pi, 6]
                    d2 = plx * plx + ply * ply + plz * plz
                    if d2 < p_rad * p_rad:
                        dist_p = math.sqrt(d2) + 1e-5
                        lx_p, ly_p, lz_p = plx / dist_p, ply / dist_p, plz / dist_p
                        pnl = max(0.0, nx * lx_p + ny * ly_p + nz * lz_p)
                        if pnl > 0.0:
                            atten = ((1.0 - min(1.0, dist_p / p_rad)) ** 2.0) / (1.0 + 0.35 * d2)
                            pr_c = point_lights[pi, 3] * atten
                            pg_c = point_lights[pi, 4] * atten
                            pb_c = point_lights[pi, 5] * atten
                            phx, phy, phz = vx + lx_p, vy + ly_p, vz + lz_p
                            phl = math.sqrt(phx * phx + phy * phy + phz * phz) + 1e-8
                            phx, phy, phz = phx / phl, phy / phl, phz / phl
                            pnh = max(0.0, nx * phx + ny * phy + nz * phz)
                            p_den = pnh * pnh * (a2 - 1.0) + 1.0
                            p_D = min(14.0, a2 / (math.pi * p_den * p_den + 1e-5))
                            diff_r += albedo_r * kd * pr_c * pnl / math.pi
                            diff_g += albedo_g * kd * pg_c * pnl / math.pi
                            diff_b += albedo_b * kd * pb_c * pnl / math.pi
                            spec_r += f0_r * p_D * 0.25 * pnl * pr_c
                            spec_g += f0_g * p_D * 0.25 * pnl * pg_c
                            spec_b += f0_b * p_D * 0.25 * pnl * pb_c

                # Environment reflection from equirectangular skybox
                rrx = -vx + 2.0 * ndotv * nx
                rry = -vy + 2.0 * ndotv * ny
                rrz = -vz + 2.0 * ndotv * nz
                ru = (math.atan2(rrx, -rrz) / (2.0 * math.pi) + 0.5) % 1.0
                rv = math.acos(min(1.0, max(-1.0, rry))) / math.pi
                epr, epg, epb, _ = sample_tex_bilinear(pano_tex, ru, 1.0 - rv)
                env_s = ((max(0.0, 1.0 - rough * 0.80)) ** 1.55) * (0.88 if act >= 2 else 0.62) * ao
                env_r = (epr * 0.85 + sky_col[0] * 0.45) * env_s * f0_r
                env_g = (epg * 0.85 + sky_col[1] * 0.45) * env_s * f0_g
                env_b = (epb * 0.85 + sky_col[2] * 0.45) * env_s * f0_b

                # Chiaroscuro low-fill hemisphere ambient (deep moody shadows!) + Hero Fresnel Rim Backlight!
                hemi = ny * 0.5 + 0.5
                amb_s = (0.28 + 0.42 * hemi) * ao
                amb_r = albedo_r * kd * sky_col[0] * amb_s
                amb_g = albedo_g * kd * sky_col[1] * amb_s
                amb_b = albedo_b * kd * sky_col[2] * amb_s

                rim_pow = 2.6 if act >= 2 else 4.0
                rim_gain = (0.72 if act >= 2 else 0.14) * (0.38 + 0.62 * metal) * (0.35 + 0.65 * (1.0 - rough))
                rim_m = ((1.0 - ndotv) ** rim_pow) * (0.35 + 0.65 * (1.0 - ndotl * 0.65))
                rim_r = min(0.75, rim_col[0] * rim_m * rim_gain)
                rim_g = min(0.75, rim_col[1] * rim_m * rim_gain)
                rim_b = min(0.85, rim_col[2] * rim_m * rim_gain)

                em_r = gb_emissive[y, x, 0] * 2.8
                em_g = gb_emissive[y, x, 1] * 2.8
                em_b = gb_emissive[y, x, 2] * 2.8

                hr = amb_r + diff_r + spec_r + env_r + rim_r + em_r
                hg = amb_g + diff_g + spec_g + env_g + rim_g + em_g
                hb = amb_b + diff_b + spec_b + env_b + rim_b + em_b

                fog_f = min(0.84, max(0.0, 1.0 - math.exp(-((cam_dist * fog_density) ** 1.45))))
                fb_hdr[y, x, 0] = hr * (1.0 - fog_f) + fog_col[0] * fog_f
                fb_hdr[y, x, 1] = hg * (1.0 - fog_f) + fog_col[1] * fog_f
                fb_hdr[y, x, 2] = hb * (1.0 - fog_f) + fog_col[2] * fog_f
                max_march = min(cam_dist, 10.5)
            else:
                max_march = 10.5

            # 10-step 3D Shadow-Mapped Volumetric Light Shaft Raymarch!
            if vol_strength > 0.01 and max_march > 0.4:
                n_steps = 10
                dt_m = max_march / n_steps
                # Interleaved pixel jitter eliminates banding completely
                jitter = (((x * 73 + y * 137) & 15) / 16.0)
                accum = 0.0
                phase = 0.55 + 0.45 * max(0.0, rdx * sun_dir[0] + rdy * sun_dir[1] + rdz * sun_dir[2]) ** 2
                for si in range(n_steps):
                    tm = (si + jitter) * dt_m
                    mx = cam_pos[0] + rdx * tm
                    my = cam_pos[1] + rdy * tm
                    mz = cam_pos[2] + rdz * tm
                    if my < -0.5 or my > 8.5:
                        continue
                    srx = mx - stage_center[0]
                    sry = my - stage_center[1]
                    srz = mz - stage_center[2]
                    slx = (srx * light_right[0] + sry * light_right[1] + srz * light_right[2]) * inv_ext
                    sly = (srx * light_up[0] + sry * light_up[1] + srz * light_up[2]) * inv_ext
                    slz = srx * light_fwd[0] + sry * light_fwd[1] + srz * light_fwd[2]
                    spx = int((slx * 0.5 + 0.5) * sh_w)
                    spy = int((0.5 - sly * 0.5) * sh_h)
                    lit_v = 1.0
                    if 0 <= spx < sh_w and 0 <= spy < sh_h:
                        if slz - 0.08 > shadow_z[spy, spx]:
                            lit_v = 0.0
                    height_falloff = math.exp(-max(0.0, my - 0.6) * 0.22)
                    accum += lit_v * height_falloff
                v_amt = (accum / n_steps) * vol_strength * phase * min(1.0, max_march / 5.5)
                fb_hdr[y, x, 0] += vol_col[0] * v_amt
                fb_hdr[y, x, 1] += vol_col[1] * v_amt
                fb_hdr[y, x, 2] += vol_col[2] * v_amt


@njit(cache=True)
def composite_cinema_hologram_globe(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cam_pos: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    globe_origin: np.ndarray,
    r_earth: float,
    earth_yaw_rad: float,
    ocean_opacity: float,
    lobes: np.ndarray,
    has_shattered_moon: bool,
    moon_center: np.ndarray,
    r_moon: float,
    anim_time: float,
) -> None:
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)
    cy_e, sy_e = math.cos(earth_yaw_rad), math.sin(earth_yaw_rad)

    for y in range(H):
        ndc_y = (1.0 - ((y + 0.5) / H) * 2.0) / fov_scale
        for x in range(W):
            ndc_x = (((x + 0.5) / W) * 2.0 - 1.0) * (aspect / fov_scale)
            rx = ndc_x * view_rot[0, 0] + ndc_y * view_rot[1, 0] - view_rot[2, 0]
            ry = ndc_x * view_rot[0, 1] + ndc_y * view_rot[1, 1] - view_rot[2, 1]
            rz = ndc_x * view_rot[0, 2] + ndc_y * view_rot[1, 2] - view_rot[2, 2]
            rlen = math.sqrt(rx * rx + ry * ry + rz * rz) + 1e-8
            dx, dy, dz = rx / rlen, ry / rlen, rz / rlen
            inv_rlen = 1.0 / rlen
            scene_z = zbuf[y, x]

            ocx = cam_pos[0] - globe_origin[0]
            ocy = cam_pos[1] - globe_origin[1]
            ocz = cam_pos[2] - globe_origin[2]
            b_e = ocx * dx + ocy * dy + ocz * dz
            r_outer = r_earth * 1.028
            c_e = ocx * ocx + ocy * ocy + ocz * ocz - r_outer * r_outer
            disc_e = b_e * b_e - c_e
            if disc_e > 0.0:
                t_hit = -b_e - math.sqrt(disc_e)
                if t_hit > 0.15 and (t_hit * inv_rlen) < scene_z:
                    hx = cam_pos[0] + dx * t_hit - globe_origin[0]
                    hy = cam_pos[1] + dy * t_hit - globe_origin[1]
                    hz = cam_pos[2] + dz * t_hit - globe_origin[2]
                    inv_r = 1.0 / r_outer
                    nx_w, ny_w, nz_w = hx * inv_r, hy * inv_r, hz * inv_r
                    # Spin globe around Y axis!
                    nx = nx_w * cy_e - nz_w * sy_e
                    nz = nx_w * sy_e + nz_w * cy_e
                    ny = ny_w

                    lat_rad = math.asin(max(-1.0, min(1.0, ny)))
                    lon_rad = math.atan2(nx, nz)
                    lat_deg = lat_rad * 57.2957795
                    lon_deg = lon_rad * 57.2957795

                    coast_n = 0.14 * math.sin(lat_rad * 7.0 + lon_rad * 5.0) + 0.09 * math.cos(lat_rad * 13.0 - lon_rad * 11.0)
                    min_lobe_d = 99.0
                    for li in range(lobes.shape[0]):
                        dlon = lon_deg - lobes[li, 1]
                        if dlon > 180.0:
                            dlon -= 360.0
                        elif dlon < -180.0:
                            dlon += 360.0
                        dlat = lat_deg - lobes[li, 0]
                        nd = math.sqrt((dlat / lobes[li, 2]) ** 2 + (dlon / lobes[li, 3]) ** 2) - coast_n
                        if nd < min_lobe_d:
                            min_lobe_d = nd

                    is_continent = min_lobe_d <= 1.0
                    is_coast = abs(min_lobe_d - 1.0) <= 0.085
                    lat_mod = abs((lat_deg + 90.0) % 30.0 - 15.0)
                    lon_mod = abs((lon_deg + 180.0) % 30.0 - 15.0)
                    is_lat_wire = (15.0 - lat_mod) < 1.15 and abs(lat_deg) < 78.0
                    is_lon_wire = (15.0 - lon_mod) < (1.25 / max(0.22, math.cos(lat_rad)))

                    ndotv = max(0.0, -(nx_w * dx + ny_w * dy + nz_w * dz))
                    fresnel = (1.0 - ndotv) ** 2.5
                    scanline = 0.88 + 0.12 * math.sin(hy * 105.0 - anim_time * 9.0)

                    alpha = ocean_opacity + 0.38 * fresnel
                    col_r = (0.010 + 0.08 * fresnel) * scanline
                    col_g = (0.055 + 0.48 * fresnel) * scanline
                    col_b = (0.210 + 0.92 * fresnel) * scanline

                    if is_lat_wire or is_lon_wire:
                        alpha = max(alpha, 0.60)
                        col_r = 0.07 * scanline
                        col_g = 0.68 * scanline
                        col_b = 1.02 * scanline

                    if is_continent:
                        sun_l = max(0.38, 0.56 + 0.44 * (-0.3 * nx_w + 0.65 * ny_w + 0.68 * nz_w))
                        alpha = 0.82 if not is_coast else 0.95
                        boost = 1.45 if is_coast else (0.95 * sun_l)
                        col_r = 0.07 * boost * scanline
                        col_g = 0.92 * boost * scanline
                        col_b = 1.18 * boost * scanline

                    alpha = min(0.94, max(0.0, alpha))
                    fb_hdr[y, x, 0] = fb_hdr[y, x, 0] * (1.0 - alpha) + col_r * alpha
                    fb_hdr[y, x, 1] = fb_hdr[y, x, 1] * (1.0 - alpha) + col_g * alpha
                    fb_hdr[y, x, 2] = fb_hdr[y, x, 2] * (1.0 - alpha) + col_b * alpha
                    zbuf[y, x] = t_hit * inv_rlen

            if has_shattered_moon:
                mcx = cam_pos[0] - moon_center[0]
                mcy = cam_pos[1] - moon_center[1]
                mcz = cam_pos[2] - moon_center[2]
                b_m = mcx * dx + mcy * dy + mcz * dz
                c_m = mcx * mcx + mcy * mcy + mcz * mcz - r_moon * r_moon
                disc_m = b_m * b_m - c_m
                if disc_m > 0.0:
                    t_m = -b_m - math.sqrt(disc_m)
                    if t_m > 0.15 and (t_m * inv_rlen) < scene_z:
                        mx = (cam_pos[0] + dx * t_m - moon_center[0]) / r_moon
                        my = (cam_pos[1] + dy * t_m - moon_center[1]) / r_moon
                        mz = (cam_pos[2] + dz * t_m - moon_center[2]) / r_moon
                        scar_dot = mx * 0.68 + my * 0.42 + mz * 0.59
                        jag = 0.08 * math.sin(mx * 17.0 + my * 13.0) + 0.05 * math.cos(my * 23.0 - mz * 19.0)
                        scar_thresh = 0.30 + jag
                        if scar_dot > scar_thresh + 0.34:
                            continue
                        if scar_dot > scar_thresh:
                            rim_t = 1.0 - min(1.0, (scar_dot - scar_thresh) / 0.10)
                            cr_r = 0.010 + 0.62 * rim_t
                            cr_g = 0.022 + 0.85 * rim_t
                            cr_b = 0.048 + 1.15 * rim_t
                            a_m = 0.94
                        else:
                            crescent_lit = max(0.0, -0.62 * mx - 0.28 * my + 0.73 * mz)
                            crater_tex = 0.88 + 0.12 * math.sin(mx * 11.0) * math.cos(my * 9.0)
                            ndotv_m = max(0.0, -(mx * dx + my * dy + mz * dz))
                            rim_m = (1.0 - ndotv_m) ** 2.4
                            cr_r = 0.04 + 0.42 * (crescent_lit ** 1.15) * crater_tex + 0.10 * rim_m
                            cr_g = 0.11 + 0.84 * (crescent_lit ** 1.10) * crater_tex + 0.54 * rim_m
                            cr_b = 0.22 + 1.08 * crescent_lit * crater_tex + 0.78 * rim_m
                            a_m = 0.90
                        fb_hdr[y, x, 0] = fb_hdr[y, x, 0] * (1.0 - a_m) + cr_r * a_m
                        fb_hdr[y, x, 1] = fb_hdr[y, x, 1] * (1.0 - a_m) + cr_g * a_m
                        fb_hdr[y, x, 2] = fb_hdr[y, x, 2] * (1.0 - a_m) + cr_b * a_m
                        zbuf[y, x] = t_m * inv_rlen


# ==============================================================================
# 3. PROCEDURAL STAGE PROPS, HOLOGRAM RINGS & 3D CINEMA PARTICLES
# ==============================================================================
def make_emissive_mat(rgba: tuple[float, float, float, float], emissive: tuple[float, float, float], rough: float = 0.2, metal: float = 0.5) -> dict:
    return {
        "albedo_tex": make_solid_tex(rgba),
        "normal_tex": make_solid_tex((0.5, 0.5, 1.0, 1.0)),
        "orm_tex": make_solid_tex((1.0, rough, metal, 1.0)),
        "emissive_tex": make_solid_tex((1.0, 1.0, 1.0, 1.0)),
        "base_factor": np.array(rgba, dtype=np.float32),
        "metal_factor": float(metal),
        "rough_factor": float(rough),
        "emissive_factor": np.array(emissive, dtype=np.float32),
        "has_orm_tex": False,
        "has_normal_tex": False,
        "double_sided": True,
    }


def build_torus_dc(center: list[float], major_r: float, minor_r: float, rx: float, ry: float, rz: float, mat: dict, seg_major: int = 56, seg_minor: int = 8) -> dict:
    verts, norms, uvs = [], [], []
    rot_m = trs_to_mat4(np.zeros(3, dtype=np.float32), euler_xyz_quat(rx, ry, rz), np.ones(3, dtype=np.float32))[:3, :3]
    c_np = np.array(center, dtype=np.float32)
    for i in range(seg_major + 1):
        u = i / seg_major
        a = u * math.pi * 2.0
        ca, sa = math.cos(a), math.sin(a)
        for j in range(seg_minor + 1):
            v = j / seg_minor
            b = v * math.pi * 2.0
            cb, sb = math.cos(b), math.sin(b)
            rr = major_r + minor_r * cb
            lp = np.array([rr * ca, minor_r * sb, rr * sa], dtype=np.float32)
            ln = np.array([cb * ca, sb, cb * sa], dtype=np.float32)
            verts.append(c_np + lp @ rot_m.T)
            norms.append(ln @ rot_m.T)
            uvs.append([u, v])
    faces = []
    stride = seg_minor + 1
    for i in range(seg_major):
        for j in range(seg_minor):
            a = i * stride + j
            b = a + stride
            faces.append([a, b, a + 1])
            faces.append([b, b + 1, a + 1])
    v_arr = np.asarray(verts, dtype=np.float32)
    n_arr = np.asarray(norms, dtype=np.float32)
    t_arr = np.zeros((v_arr.shape[0], 4), dtype=np.float32)
    t_arr[:, 0] = 1.0
    t_arr[:, 3] = 1.0
    return {
        "v_world": np.ascontiguousarray(v_arr),
        "n_world": np.ascontiguousarray(n_arr),
        "t_world": np.ascontiguousarray(t_arr),
        "uv": np.ascontiguousarray(uvs, dtype=np.float32),
        "faces": np.ascontiguousarray(faces, dtype=np.int32),
        "mat": mat,
        "actor_id": 4,
        "rim_boost": 1.2,
    }


def build_cylinder_dc(base_pos: list[float], r_bot: float, r_top: float, height: float, mat: dict, sectors: int = 24) -> dict:
    verts, norms, uvs = [], [], []
    for ri, (yy, rr) in enumerate([(0.0, r_bot), (height, r_top)]):
        for s in range(sectors + 1):
            u = s / sectors
            th = u * math.pi * 2.0
            nx, nz = math.cos(th), math.sin(th)
            verts.append([base_pos[0] + nx * rr, base_pos[1] + yy, base_pos[2] + nz * rr])
            norms.append([nx, 0.1, nz])
            uvs.append([u, float(ri)])
    faces = []
    stride = sectors + 1
    for s in range(sectors):
        a = s
        b = s + stride
        faces.append([a, b, a + 1])
        faces.append([b, b + 1, a + 1])
    tc = len(verts)
    verts.append([base_pos[0], base_pos[1] + height, base_pos[2]])
    norms.append([0.0, 1.0, 0.0])
    uvs.append([0.5, 0.5])
    for s in range(sectors):
        faces.append([tc, stride + s + 1, stride + s])
    v_arr = np.asarray(verts, dtype=np.float32)
    n_arr = np.asarray(norms, dtype=np.float32)
    n_arr /= np.linalg.norm(n_arr, axis=-1, keepdims=True) + 1e-8
    t_arr = np.zeros((v_arr.shape[0], 4), dtype=np.float32)
    t_arr[:, 0] = 1.0
    t_arr[:, 3] = 1.0
    return {
        "v_world": np.ascontiguousarray(v_arr),
        "n_world": np.ascontiguousarray(n_arr),
        "t_world": np.ascontiguousarray(t_arr),
        "uv": np.ascontiguousarray(uvs, dtype=np.float32),
        "faces": np.ascontiguousarray(faces, dtype=np.int32),
        "mat": mat,
        "actor_id": 4,
        "rim_boost": 1.0,
    }


def build_octahedron_dc(center: list[float], radii: tuple[float, float, float], euler: tuple[float, float, float], mat: dict) -> dict:
    rx, ry, rz = radii
    raw_v = np.array([[0, ry, 0], [0, -ry, 0], [rx, 0, 0], [-rx, 0, 0], [0, 0, rz], [0, 0, -rz]], dtype=np.float32)
    faces = np.array([[0, 4, 2], [0, 2, 5], [0, 5, 3], [0, 3, 4], [1, 2, 4], [1, 5, 2], [1, 3, 5], [1, 4, 3]], dtype=np.int32)
    m4 = trs_to_mat4(np.array(center, dtype=np.float32), euler_xyz_quat(*euler), np.ones(3, dtype=np.float32))
    vh = np.concatenate([raw_v, np.ones((6, 1), dtype=np.float32)], axis=-1)
    vw = (vh @ m4.T)[:, :3]
    nw = vw - np.array(center, dtype=np.float32)
    nw /= np.linalg.norm(nw, axis=-1, keepdims=True) + 1e-8
    tw = np.zeros((6, 4), dtype=np.float32)
    tw[:, 0] = 1.0
    tw[:, 3] = 1.0
    return {
        "v_world": np.ascontiguousarray(vw, dtype=np.float32),
        "n_world": np.ascontiguousarray(nw, dtype=np.float32),
        "t_world": tw,
        "uv": np.zeros((6, 2), dtype=np.float32),
        "faces": faces,
        "mat": mat,
        "actor_id": 4,
        "rim_boost": 1.3,
    }


def render_weather_particles_hdr(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cam_pos: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    weather_kind: str,
    scene_time: float,
    flash_intensity: float,
) -> None:
    """Projects depth-tested 3D rain streaks, embers, QIP soul motes, or cryo dust into the HDR buffer."""
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)
    rng = np.random.default_rng(90421)

    if weather_kind == "STORM_RAIN_EMBERS":
        # 240 wind-lashed 3D rain streaks + 55 rising golden/crimson brazier embers
        n_rain = 240
        base_xyz = rng.uniform([-5.5, 0.0, -5.5], [5.5, 5.5, 4.5], size=(n_rain, 3)).astype(np.float32)
        fall_y = (base_xyz[:, 1] - scene_time * 9.2) % 5.5
        wind_x = base_xyz[:, 0] - ((scene_time * 1.65) % 4.0) + 2.0
        pts0 = np.stack([wind_x, fall_y, base_xyz[:, 2]], axis=-1)
        pts1 = pts0 + np.array([0.048, 0.24, 0.015], dtype=np.float32)

        vc0 = (pts0 - cam_pos) @ view_rot.T
        vc1 = (pts1 - cam_pos) @ view_rot.T
        rain_col = (0.34 + 0.55 * flash_intensity, 0.44 + 0.65 * flash_intensity, 0.62 + 0.85 * flash_intensity)
        overlay = np.zeros((H, W, 3), dtype=np.float32)
        for i in range(n_rain):
            z0, z1 = float(-vc0[i, 2]), float(-vc1[i, 2])
            if z0 < 0.45 or z1 < 0.45:
                continue
            sx0 = int(((vc0[i, 0] / z0) * (fov_scale / aspect) * 0.5 + 0.5) * W)
            sy0 = int((0.5 - (vc0[i, 1] / z0) * fov_scale * 0.5) * H)
            sx1 = int(((vc1[i, 0] / z1) * (fov_scale / aspect) * 0.5 + 0.5) * W)
            sy1 = int((0.5 - (vc1[i, 1] / z1) * fov_scale * 0.5) * H)
            if 0 <= sx0 < W and 0 <= sy0 < H and z0 < zbuf[sy0, sx0]:
                atten = min(1.0, 2.6 / (z0 + 0.6))
                cv2.line(
                    overlay,
                    (sx0, sy0),
                    (sx1, sy1),
                    (rain_col[0] * atten, rain_col[1] * atten, rain_col[2] * atten),
                    1,
                    lineType=cv2.LINE_AA,
                )
        fb_hdr += overlay

    # Glowing floating embers / soul motes / cryo dust
    if weather_kind in ("STORM_RAIN_EMBERS", "DUST_EMBERS", "SOUL_MOTES_CYAN", "SOUL_MOTES_EMERALD", "CRYO_VAPOR", "AWAKENING_MOTES"):
        n_motes = 85
        m_xyz = rng.uniform([-4.2, 0.1, -4.5], [4.2, 3.8, 3.2], size=(n_motes, 3)).astype(np.float32)
        phases = rng.uniform(0.0, math.pi * 2.0, size=n_motes).astype(np.float32)
        speed_y = 0.48 if "EMBER" in weather_kind else 0.26
        py = (m_xyz[:, 1] + scene_time * speed_y + 0.18 * np.sin(scene_time * 1.9 + phases)) % 3.8
        px = m_xyz[:, 0] + 0.26 * np.sin(scene_time * 1.3 + phases)
        pz = m_xyz[:, 2] + 0.22 * np.cos(scene_time * 1.1 + phases * 0.7)
        pts = np.stack([px, py, pz], axis=-1)
        vc = (pts - cam_pos) @ view_rot.T

        if "EMBER" in weather_kind:
            c_a, c_b = (2.8, 1.15, 0.22), (2.2, 0.55, 0.12)
        elif weather_kind == "SOUL_MOTES_EMERALD":
            c_a, c_b = (0.28, 2.45, 1.75), (0.35, 1.85, 2.35)
        elif weather_kind == "SOUL_MOTES_CYAN":
            c_a, c_b = (0.35, 2.15, 2.95), (2.45, 1.85, 0.55)
        elif weather_kind == "AWAKENING_MOTES":
            c_a, c_b = (0.42, 2.35, 2.95), (2.65, 2.05, 0.72)
        else:
            c_a, c_b = (0.48, 1.65, 2.25), (0.85, 1.35, 1.65)

        mote_layer = np.zeros((H, W, 3), dtype=np.float32)
        for i in range(n_motes):
            zc = float(-vc[i, 2])
            if zc < 0.40:
                continue
            sx = int(((vc[i, 0] / zc) * (fov_scale / aspect) * 0.5 + 0.5) * W)
            sy = int((0.5 - (vc[i, 1] / zc) * fov_scale * 0.5) * H)
            if 2 <= sx < W - 2 and 2 <= sy < H - 2 and zc < zbuf[sy, sx]:
                pulse = 0.55 + 0.45 * math.sin(scene_time * 5.2 + float(phases[i]))
                rad = max(1, min(4, int(round(3.2 / max(0.7, zc * 0.55)))))
                col = c_a if (i % 2 == 0) else c_b
                cv2.circle(
                    mote_layer,
                    (sx, sy),
                    rad,
                    (col[0] * pulse, col[1] * pulse, col[2] * pulse),
                    -1,
                    lineType=cv2.LINE_AA,
                )
        fb_hdr += cv2.GaussianBlur(mote_layer, (0, 0), sigmaX=1.4, sigmaY=1.4)


def stamp_cinema_sky_clouds_and_lightning(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cloud_fbm: np.ndarray,
    scene_time: float,
    flash_intensity: float,
    warm_horizon: bool = False,
) -> None:
    H, W, _ = fb_hdr.shape
    sky_mask = np.isinf(zbuf).astype(np.float32)
    if float(sky_mask.max()) < 0.01:
        return
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

    # Rolling wind-drifted cumulus storm clouds
    shift_px = int((scene_time * 14.0) % W)
    drifted_fbm = np.roll(cloud_fbm, shift=shift_px, axis=1)
    billow = np.clip((drifted_fbm - 0.40) * 1.75, 0.0, 1.0) * np.clip(1.22 - yy * 1.15, 0.12, 1.0) * sky_mask
    cloud_boost = 1.0 + 1.35 * flash_intensity
    fb_hdr[..., 0] = fb_hdr[..., 0] * (1.0 - 0.25 * sky_mask) + billow * 0.22 * cloud_boost
    fb_hdr[..., 1] = fb_hdr[..., 1] * (1.0 - 0.22 * sky_mask) + billow * 0.30 * cloud_boost
    fb_hdr[..., 2] = fb_hdr[..., 2] * (1.0 - 0.18 * sky_mask) + billow * 0.44 * cloud_boost

    if warm_horizon:
        sun_band = np.exp(-(((xx - 0.72) / 0.25) ** 2) - (((yy - 0.44) / 0.19) ** 2)) * sky_mask
        fb_hdr[..., 0] += sun_band * 0.72
        fb_hdr[..., 1] += sun_band * 0.40
        fb_hdr[..., 2] += sun_band * 0.12

    if flash_intensity > 0.03:
        bolt_x = 0.74 + 0.014 * np.sin(yy * 52.0 + scene_time * 3.0) + 0.007 * np.cos(yy * 116.0) - 0.025 * (yy - 0.12)
        bolt = np.exp(-(((xx - bolt_x) / 0.0022) ** 2)) * ((yy > 0.08) & (yy < 0.42)).astype(np.float32) * sky_mask
        halo = np.exp(-(((xx - bolt_x) / 0.022) ** 2)) * ((yy > 0.05) & (yy < 0.46)).astype(np.float32) * sky_mask
        fb_hdr[..., 0] += (bolt * 3.2 + halo * 0.42) * flash_intensity
        fb_hdr[..., 1] += (bolt * 3.8 + halo * 0.58) * flash_intensity
        fb_hdr[..., 2] += (bolt * 4.8 + halo * 0.85) * flash_intensity


def apply_cinema_dof_bloom_and_grade(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    focus_dist: float,
    aperture_strength: float,
    grade_tint: np.ndarray,
    out_w: int,
    out_h: int,
    frame_idx: int,
    fade_black_alpha: float = 0.0,
) -> np.ndarray:
    """
    Cinema Post-FX Pipeline:
      1. Depth-aware Circle-of-Confusion (`CoC`) Bokeh Depth-of-Field separating sharp focal subject from background/foreground
      2. Dual-radius HDR Bloom + Horizontal Anamorphic Sapphire Streak Flare
      3. AgX-inspired Filmic Tone Curve + Split-Toning + Subtle Cinema Vignette + Fine 35mm Grain
    """
    H, W, _ = fb_hdr.shape
    fb_hdr = np.nan_to_num(fb_hdr, nan=0.0, posinf=12.0, neginf=0.0)

    # 1. Physical Circle-of-Confusion Bokeh DoF
    z_clamp = np.where(np.isinf(zbuf), 28.0, np.clip(zbuf, 0.25, 28.0)).astype(np.float32)
    rel_defocus = np.abs(z_clamp - focus_dist) / np.maximum(0.85, focus_dist)
    # Give slightly softer foreground OTS blur and creamy background bokeh without bleeding across sharp subject edges
    coc = np.clip((rel_defocus - 0.16) * aperture_strength, 0.0, 1.0)
    coc = coc * coc * (3.0 - 2.0 * coc)

    # Boost specular bokeh highlights before defocus so distant torches/pods form luminous bokeh discs
    lum_pre = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bokeh_src = fb_hdr * (1.0 + 0.55 * np.clip(lum_pre - 0.95, 0.0, 3.0)[..., None] * coc[..., None])
    blur_mid = cv2.GaussianBlur(bokeh_src, (0, 0), sigmaX=3.2, sigmaY=3.2)
    blur_far = cv2.GaussianBlur(bokeh_src, (0, 0), sigmaX=7.8, sigmaY=7.8)

    w_mid = np.clip(coc * 2.0, 0.0, 1.0)[..., None]
    w_far = np.clip((coc - 0.45) / 0.55, 0.0, 1.0)[..., None]
    dof_hdr = fb_hdr * (1.0 - w_mid) + blur_mid * w_mid
    dof_hdr = dof_hdr * (1.0 - w_far) + blur_far * w_far

    # 2. Dual-Radius Natural HDR Bloom + Subtle Anamorphic Horizontal Lens Streak
    lum = 0.2126 * dof_hdr[..., 0] + 0.7152 * dof_hdr[..., 1] + 0.0722 * dof_hdr[..., 2]
    bright = np.maximum(0.0, dof_hdr - 0.92)
    bloom_tight = cv2.GaussianBlur(bright, (0, 0), sigmaX=4.5, sigmaY=4.5)
    bloom_wide = cv2.GaussianBlur(bright, (0, 0), sigmaX=16.0, sigmaY=16.0)

    ultra_bright = np.maximum(0.0, dof_hdr - 1.48)
    anamorphic = cv2.GaussianBlur(ultra_bright, (0, 0), sigmaX=38.0, sigmaY=1.8)
    anamorphic_tinted = np.stack(
        [anamorphic[..., 0] * 0.45, anamorphic[..., 1] * 0.88, anamorphic[..., 2] * 1.25], axis=-1
    )

    hdr = (dof_hdr + 0.22 * bloom_tight + 0.14 * bloom_wide + 0.16 * anamorphic_tinted) * 1.12

    # 3. Cinema Vignette
    vy = np.linspace(-0.5, 0.5, H, dtype=np.float32)[:, None]
    vx = np.linspace(-0.5, 0.5, W, dtype=np.float32)[None, :]
    vign = np.clip(1.0 - (vx * vx * 0.85 + vy * vy * 1.05) * 0.68, 0.42, 1.0)
    hdr *= vign[..., None] * grade_tint[None, None, :]

    # 4. AgX / ACES Cinema Filmic Tone Mapping (deep obsidian shadows, smooth highlight rolloff, zero whiteout)
    x = np.maximum(0.0, hdr)
    mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)

    # Subtle cinema S-curve contrast & teal-shadow / warm-highlight split grade
    srgb = np.clip(srgb * srgb * (3.0 - 2.0 * srgb) * 0.22 + srgb * 0.78, 0.0, 0.985)

    # Supersampled Area Downsample (`1600x900` -> `1280x720`) + Subtle Crisp Unsharp Micro-Detail
    if (W, H) != (out_w, out_h):
        srgb = cv2.resize(srgb, (out_w, out_h), interpolation=cv2.INTER_AREA)
    soft = cv2.GaussianBlur(srgb, (0, 0), sigmaX=0.85, sigmaY=0.85)
    srgb = np.clip(srgb + 0.22 * (srgb - soft), 0.0, 0.985)

    # Subtle 35mm Organic Film Grain (eliminates H.264 8-bit sky/fog banding!)
    rng_g = np.random.default_rng(10000 + frame_idx * 31)
    grain = rng_g.normal(0.0, 0.0065, size=(out_h, out_w, 1)).astype(np.float32)
    srgb = np.clip(srgb + grain, 0.0, 0.985)

    if fade_black_alpha > 0.001:
        srgb *= max(0.0, 1.0 - fade_black_alpha)

    return (srgb * 255.0 + 0.5).astype(np.uint8)


# ==============================================================================
# 4. MULTI-CAMERA SHOT CHOREOGRAPHY FOR ALL 18 CANONICAL CUTSCENES
# ==============================================================================
def build_cinema_scene_specs(voice_lines: dict, cutscenes: dict) -> dict[str, dict]:
    """
    Compiles exact beat durations matching `compileCutsceneForUI` (`main.js`) AND assigns
    bespoke multi-camera shot cuts (establishing cranes, 30°-34° hero close-ups, macro prop inserts,
    reverse OTS two-shots) so every cutscene plays like an edited cinema film!
    """

    def vo_dur(vid: str) -> float:
        return max(2.0, float(voice_lines[vid]["durationSec"]))

    # Base actors & stage props per scene (Note: ALL Titans use canonical `scale = 1.0` matching `main.js`!)
    STAGE_TABLE = {
        "SCENE_01_PROLOGUE_INTRO": {
            "arena": "assets/models/arenas/node_00_prologue_throne.glb",
            "mood": "THRONE_STORM",
            "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [-0.52, 0.0, 1.45]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.22, 0.0, -1.65], "cyanCharge": True},
            "props": [],
            "shots": [
                # Beat 0: Sweeping crane descent through storm-lit Throne Sanctuary
                {"eye0": [-1.45, 3.35, 5.20], "eye1": [-0.68, 1.52, 2.85], "look0": [0.10, 1.72, -1.65], "look1": [0.12, 1.56, -1.55], "fov0": 45.0, "fov1": 40.0, "focus": "titan", "aperture": 0.45, "sAnim": "Walk_Exploration", "tAnim": "Raidriar_Blade_Skyward", "speaker": "titan", "flash": True},
                # Beat 1: Tight Hero 3/4 Front Close-Up on Ancestor drawing sword ("Dei Rex! Tua tirania finire hodie!")
                {"eye0": [0.68, 1.46, 0.15], "eye1": [0.52, 1.48, 0.35], "look0": [-0.48, 1.42, 1.45], "look1": [-0.50, 1.45, 1.45], "fov0": 34.0, "fov1": 31.0, "focus": "siris", "aperture": 0.92, "sAnim": "Draw_Unsheathe", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 2: Commanding Low-Angle Sovereign Close-Up on Raidriar beckoning with blazing Infinity Blade
                {"eye0": [-0.48, 1.26, -0.25], "eye1": [-0.34, 1.34, -0.48], "look0": [0.20, 1.68, -1.65], "look1": [0.22, 1.72, -1.65], "fov0": 33.0, "fov1": 30.0, "focus": "titan", "aperture": 0.95, "sAnim": "Idle_Combat", "tAnim": "Intro_Taunt_Raidriar", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_01_EXECUTION": {
            "arena": "assets/models/arenas/node_00_prologue_throne.glb",
            "mood": "THRONE_STORM",
            "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [-0.14, 0.0, 0.42]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.14, 0.0, -0.88], "cyanCharge": True},
            "props": [{"kind": "QIP_FLARE_RING", "pos": [0.0, 1.18, -0.22]}],
            "fadeOutTail": True,
            "shots": [
                # Beat 0: Kinetic low-angle clash & shield shatter
                {"eye0": [-1.52, 1.12, 1.15], "eye1": [-1.08, 1.24, 0.72], "look0": [0.0, 1.28, -0.25], "look1": [0.02, 1.32, -0.28], "fov0": 40.0, "fov1": 36.0, "focus": "mid", "aperture": 0.65, "sAnim": "Shield_Break_Stagger", "tAnim": "Attack_Shield_Bash", "speaker": "titan", "flash": True},
                # Beat 1: Dramatic profile execution thrust w/ cyan QIP ring flare
                {"eye0": [1.28, 1.18, 0.28], "eye1": [0.92, 1.28, 0.08], "look0": [0.0, 1.32, -0.32], "look1": [0.04, 1.38, -0.38], "fov0": 35.0, "fov1": 31.0, "focus": "mid", "aperture": 0.88, "sAnim": "Dizzy_Stun_Open", "tAnim": "Stab_Thrust", "speaker": "titan", "flash": True},
                # Beat 2: Cold chiaroscuro close-up on Raidriar whispering "Sacra... nondum..." over fallen Ancestor
                {"eye0": [-0.42, 1.34, 0.35], "eye1": [-0.28, 1.44, 0.02], "look0": [0.12, 1.62, -0.88], "look1": [0.14, 1.68, -0.88], "fov0": 32.0, "fov1": 29.0, "focus": "titan", "aperture": 1.05, "sAnim": "Death_Collapse", "tAnim": "talk_explain", "speaker": "titan", "flash": False, "sLoop": False},
            ],
        },
        "SCENE_02_BLOODLINE_VOW": {
            "arena": "assets/models/arenas/node_01_river_bridge.glb",
            "mood": "BRIDGE_VOW_STORM",
            "siris": {"body": "siris_arm_01", "helm": "hlm_01", "wpn": "wpn_01", "shd": "shd_01", "pos": [-0.88, 0.0, 5.15], "face": [0.20, 0.0, -14.0]},
            "titan": None,
            "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.58, 0.96, 3.65], "euler": [math.pi, 0.38, 0.08], "pedestalH": 0.22}],
            "shots": [
                # Beat 0: Sweeping golden-storm crane across rain-slicked Gothic bridge & towering Lantimor spires
                {"eye0": [1.55, 2.25, 8.10], "eye1": [0.35, 1.52, 7.15], "look0": [0.0, 4.85, -14.5], "look1": [-0.08, 4.25, -13.5], "fov0": 52.0, "fov1": 48.0, "focus": "siris", "aperture": 0.24, "sAnim": "Walk_Exploration", "tAnim": None, "speaker": "siris", "flash": False},
                # Beat 1: Tactile Hero Close-Up on Siris checking helm & unsheathing blade (facing front-3/4 toward Siris)
                {"eye0": [-1.62, 1.44, 3.85], "eye1": [-1.36, 1.48, 4.08], "look0": [-0.88, 1.40, 5.15], "look1": [-0.88, 1.44, 5.15], "fov0": 34.0, "fov1": 31.0, "focus": "siris", "aperture": 0.96, "sAnim": "Equip_Helm_Check", "tAnim": None, "speaker": "siris", "flash": False},
                # Beat 2: Iconic Low-Angle Bloodline Vow ("Padre, vego vonzé") — Siris raising sword against towering Citadel Spire & storm sky!
                {"eye0": [0.36, 1.24, 7.55], "eye1": [0.18, 1.32, 7.15], "look0": [0.12, 4.55, -14.5], "look1": [0.18, 4.85, -15.0], "fov0": 52.0, "fov1": 50.0, "focus": "siris", "aperture": 0.16, "sAnim": "skill_sovereign_wrath", "tAnim": None, "speaker": "siris", "flash": True},
            ],
        },
        "SCENE_03_PLAYER_DEATH_MIDCASTLE": {
            "arena": "assets/models/arenas/node_02_drawbridge_tree.glb",
            "mood": "BRIDGE_VOW_STORM",
            "siris": {"body": "siris_arm_03", "helm": "hlm_06", "wpn": "wpn_06", "shd": "shd_04", "pos": [-0.48, 0.0, 0.92]},
            "titan": {"body": "titan_15", "wpn": "wpn_15", "shd": "shd_05", "off": None, "pos": [0.34, 0.0, -1.15]},
            "props": [],
            "fadeOutTail": True,
            "shots": [
                # Tragic low-angle ground dolly: fallen Siris in foreground, towering Brute Executioner silhouetted against storm sky
                {"eye0": [-1.25, 0.88, 2.25], "eye1": [-0.88, 0.76, 1.85], "look0": [0.10, 1.38, -0.65], "look1": [0.16, 1.48, -0.85], "fov0": 42.0, "fov1": 38.0, "focus": "titan", "aperture": 0.72, "sAnim": "Death_Collapse", "tAnim": "Titan_Unblockable_Sky_Cleave", "speaker": "titan", "flash": True, "sLoop": False},
            ],
        },
        "SCENE_04A_THRONE_CONFRONTATION_FIRST": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_STORM",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.76, 0.0, 1.34]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.34, 0.0, -1.68], "cyanCharge": True},
            "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.04, 0.96, -0.18], "euler": [math.pi, 0.12, 0.0], "pedestalH": 0.24}],
            "shots": [
                # Beat 0 (`vo_08_raidriar_cycle`, 5.7s): Mid-beat cinema cut! First half = grand OTS w/ Pedestal Blade & Storm Arch; Second half = Tight Sovereign Close-Up on Raidriar!
                {
                    "eye0": [0.12, 1.42, 2.95], "eye1": [0.18, 1.46, 2.48], "look0": [-0.04, 1.62, -1.55], "look1": [0.04, 1.66, -1.62], "fov0": 45.0, "fov1": 41.0, "focus": "titan", "aperture": 0.52,
                    "subCutAt": 0.48,
                    "subEye0": [-0.36, 1.38, -0.35], "subEye1": [-0.22, 1.44, -0.58], "subLook": [0.32, 1.68, -1.68], "subFov": 30.0, "subAperture": 1.02,
                    "sAnim": "idle_marshal_stand", "tAnim": "Raidriar_Blade_Skyward", "speaker": "titan", "flash": True,
                },
                # Beat 1 (`vo_09_siris_reign_ends`, 3.48s): Crisp Hero Close-Up on Siris drawing sword ("Today your reign ends, God King!")
                {"eye0": [0.48, 1.44, 0.05], "eye1": [0.34, 1.48, 0.28], "look0": [-0.72, 1.38, 1.34], "look1": [-0.74, 1.42, 1.34], "fov0": 33.0, "fov1": 30.0, "focus": "siris", "aperture": 0.98, "sAnim": "Draw_Unsheathe", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 2 (`vo_10_raidriar_kill_a_god`, 3.86s): Dramatic Low-Angle Hero Medium-Close on Raidriar flourishing The Infinity Blade
                {"eye0": [-0.52, 1.22, -0.10], "eye1": [-0.34, 1.30, -0.42], "look0": [0.30, 1.62, -1.65], "look1": [0.32, 1.68, -1.68], "fov0": 35.0, "fov1": 31.0, "focus": "titan", "aperture": 0.88, "sAnim": "Idle_Combat", "tAnim": "Equip_Weapon_Flourish", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_04B_THRONE_CONFRONTATION_REBORN": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_STORM",
            "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_43", "shd": "shd_18", "pos": [0.58, 0.0, 1.28]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.32, 0.0, -1.62], "cyanCharge": True},
            "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.02, 0.96, -0.18], "euler": [math.pi, -0.24, 0.0], "pedestalH": 0.24}],
            "shots": [
                # Beat 0: Urgent Close-Up on Siris stepping back in disbelief ("How?! I killed you with my own hands!")
                {"eye0": [-0.56, 1.46, 0.05], "eye1": [-0.42, 1.48, 0.28], "look0": [0.54, 1.38, 1.28], "look1": [0.56, 1.42, 1.28], "fov0": 34.0, "fov1": 31.0, "focus": "siris", "aperture": 0.95, "sAnim": "Stepback_Retreat", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 1: Menacing Close-Up -> Sovereign Push-Out on Reborn Raidriar ("Death cannot hold me!")
                {"eye0": [0.38, 1.32, -0.45], "eye1": [0.18, 1.38, 1.95], "look0": [-0.30, 1.68, -1.62], "look1": [-0.14, 1.56, -1.35], "fov0": 31.0, "fov1": 41.0, "focus": "titan", "aperture": 0.85, "sAnim": "Idle_Combat", "tAnim": "Raidriar_Blade_Skyward", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_04C_THRONE_PLAYER_DEFEAT": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_GOLDEN",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.46, 0.0, 0.82]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.32, 0.0, -1.12], "cyanCharge": True},
            "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.06, 0.92, -0.14], "euler": [math.pi - 0.12, 0.35, 0.06], "pedestalH": 0.18}],
            "fadeOutTail": True,
            "shots": [
                # Beat 0: Heavy execution strike
                {"eye0": [1.38, 1.18, 0.45], "eye1": [0.96, 1.24, 0.22], "look0": [-0.08, 1.22, -0.15], "look1": [-0.12, 1.16, -0.10], "fov0": 39.0, "fov1": 35.0, "focus": "mid", "aperture": 0.72, "sAnim": "Shield_Break_Stagger", "tAnim": "Stab_Thrust", "speaker": "titan", "flash": True},
                # Beat 1: Somber low-angle two-shot -> Sovereign Close-Up ("The same end as your ancestors...")
                {
                    "eye0": [-1.05, 0.92, 1.85], "eye1": [-0.72, 1.08, 1.35], "look0": [0.12, 1.28, -0.65], "look1": [0.18, 1.42, -0.88], "fov0": 40.0, "fov1": 36.0, "focus": "titan", "aperture": 0.75,
                    "subCutAt": 0.52,
                    "subEye0": [-0.36, 1.38, -0.05], "subEye1": [-0.24, 1.44, -0.22], "subLook": [0.30, 1.66, -1.12], "subFov": 30.0, "subAperture": 1.02,
                    "sAnim": "Death_Collapse", "tAnim": "talk_explain", "speaker": "titan", "flash": False, "sLoop": False,
                },
            ],
        },
        "SCENE_05_JOIN_ME_DISARM_PROMPT": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_GOLDEN",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": None, "shd": "shd_09", "pos": [-0.62, 0.0, 1.15]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.38, 0.0, -1.35]},
            "props": [{"kind": "FALLEN_BLADE", "pos": [0.08, 0.11, 0.12], "euler": [math.pi * 0.47, 0.58, 0.18]}],
            "shots": [
                # Beat 0: Low-angle macro floor insert on the clattering Fallen Blade w/ Siris staggering behind!
                {"eye0": [0.78, 0.46, 1.12], "eye1": [0.52, 0.38, 0.88], "look0": [0.06, 0.24, 0.02], "look1": [0.08, 0.28, -0.18], "fov0": 38.0, "fov1": 35.0, "focus": "prop", "aperture": 0.88, "sAnim": "Shield_Break_Stagger", "tAnim": "Attack_Shield_Bash", "speaker": "titan", "flash": False},
                # Beat 1: Iconic Choice Framing — Fallen Blade gleaming lower-center, Raidriar extending hand upper-right ("Join me — serve at my side!")
                {"eye0": [-0.22, 1.24, 2.28], "eye1": [-0.08, 1.32, 1.98], "look0": [0.18, 1.18, -0.82], "look1": [0.22, 1.26, -0.95], "fov0": 42.0, "fov1": 39.0, "focus": "titan", "aperture": 0.58, "sAnim": "Dizzy_Stun_Open", "tAnim": "talk_explain", "speaker": "titan", "flash": False},
            ],
        },
        "SCENE_05A_ENDING_A_COMPLIANCE": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_GOLDEN",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [0.52, 0.0, 0.98]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.34, 0.0, -1.28]},
            "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.02, 0.94, -0.18], "euler": [math.pi, -0.30, 0.0], "pedestalH": 0.24}],
            "shots": [
                # Beat 0: Solemn tracking shot on Siris stowing blade & bowing before the Throne
                {"eye0": [-0.68, 1.34, -0.15], "eye1": [-0.48, 1.38, 0.15], "look0": [0.48, 1.32, 0.98], "look1": [0.50, 1.36, 0.98], "fov0": 36.0, "fov1": 33.0, "focus": "siris", "aperture": 0.88, "sAnim": "Sheathe_Stow", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 1 (7.47s): Tight Sovereign Close-Up -> Mythic Wide Crane Reveal ("I was once a mortal, much like you...")
                {
                    "eye0": [0.36, 1.42, -0.18], "eye1": [0.22, 1.48, -0.38], "look0": [-0.32, 1.66, -1.28], "look1": [-0.34, 1.70, -1.28], "fov0": 31.0, "fov1": 29.0, "focus": "titan", "aperture": 1.02,
                    "subCutAt": 0.50,
                    "subEye0": [-0.14, 1.46, 2.45], "subEye1": [0.06, 2.25, 3.65], "subLook": [0.0, 1.48, -0.85], "subFov": 43.0, "subAperture": 0.45,
                    "sAnim": "talk_nod_listen", "tAnim": "talk_explain", "speaker": "titan", "flash": False,
                },
            ],
        },
        "SCENE_05B_REFUSE_JOIN_PHASE_2": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_STORM",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.56, 0.0, 1.12]},
            "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.34, 0.0, -1.52], "cyanCharge": True},
            "props": [{"kind": "FALLEN_BLADE", "pos": [0.06, 0.11, 0.05], "euler": [math.pi * 0.44, 0.42, 0.16]}],
            "shots": [
                # Beat 0: Explosive low-angle dive & blade reclaim
                {"eye0": [0.85, 0.68, 0.35], "eye1": [0.58, 0.96, 0.15], "look0": [-0.38, 0.95, 0.85], "look1": [-0.52, 1.24, 1.12], "fov0": 40.0, "fov1": 36.0, "focus": "siris", "aperture": 0.78, "sAnim": "Dodge_Left", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 1: Hero Close-Up on Siris flourishing reclaimed sword ("Never! I will only see you dead!")
                {"eye0": [0.52, 1.44, -0.05], "eye1": [0.38, 1.48, 0.18], "look0": [-0.54, 1.38, 1.12], "look1": [-0.56, 1.42, 1.12], "fov0": 33.0, "fov1": 30.0, "focus": "siris", "aperture": 0.96, "sAnim": "Equip_Weapon_Flourish", "tAnim": "Idle_Combat", "speaker": "siris", "flash": False},
                # Beat 2: Wrathful Tempest Close-Up on Raidriar roaring under storm lightning ("Then die like all the rest!")
                {"eye0": [-0.46, 1.28, -0.22], "eye1": [-0.30, 1.36, -0.45], "look0": [0.32, 1.66, -1.52], "look1": [0.34, 1.72, -1.52], "fov0": 33.0, "fov1": 29.0, "focus": "titan", "aperture": 0.98, "sAnim": "Idle_Combat", "tAnim": "Raidriar_Blade_Skyward", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_06_ENDING_B_USURPER": {
            "arena": "assets/models/arenas/node_11_throne_room.glb",
            "mood": "THRONE_GOLDEN",
            "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_43", "shd": "shd_09", "pos": [-0.62, 0.0, 1.05], "face": [0.08, 0.0, -1.25]},
            "titan": {"body": "titan_07", "wpn": None, "shd": "shd_12", "off": None, "pos": [0.78, 0.0, -0.92]},
            "props": [
                {"kind": "PEDESTAL_BLADE", "pos": [0.08, 1.02, -1.25], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.30},
                {"kind": "BEACONS_HOLOGRAM", "pos": [0.08, 2.02, -1.25]},
            ],
            "shots": [
                # Beat 0: Climactic Usurper strike w/ QIP burst
                {"eye0": [1.28, 1.22, 0.55], "eye1": [0.92, 1.32, 0.25], "look0": [0.08, 1.24, -0.45], "look1": [0.18, 1.16, -0.65], "fov0": 39.0, "fov1": 35.0, "focus": "siris", "aperture": 0.72, "sAnim": "Stab_Thrust", "tAnim": "Hit_React_Heavy", "speaker": "siris", "flash": True},
                # Beat 1: Intimate low close-up on fallen Raidriar ("To the victor go the spoils. We will meet again.")
                {"eye0": [-0.15, 0.88, 0.25], "eye1": [0.02, 0.82, 0.05], "look0": [0.72, 0.92, -0.92], "look1": [0.76, 0.86, -0.92], "fov0": 35.0, "fov1": 32.0, "focus": "titan", "aperture": 0.90, "sAnim": "idle_marshal_stand", "tAnim": "Death_Collapse", "speaker": "titan", "flash": False, "tLoop": False},
                # Beat 2: Awe-inspiring Hologram Orbit Reveal — Translucent Continent Globe + 8 Crimson-Gold Citadel Beacons!
                {"eye0": [0.38, 1.68, 1.52], "eye1": [-0.12, 1.84, 2.38], "look0": [0.08, 1.86, -1.25], "look1": [0.06, 1.74, -1.25], "fov0": 38.0, "fov1": 43.0, "focus": "prop", "aperture": 0.52, "sAnim": "skill_sovereign_wrath", "tAnim": "Death_Collapse", "speaker": "siris", "flash": False, "tLoop": False},
            ],
        },
        "SCENE_07A_OBELISK_ACTIVATE": {
            "arena": "assets/models/arenas/node_14a_obelisk_rotunda.glb",
            "mood": "OBELISK_SANCTUM",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.72, 0.22, -0.18], "face": [0.0, 0.22, -1.50]},
            "titan": None,
            "props": [
                {"kind": "OBELISK_PROP", "pos": [0.0, 0.22, -1.50]},
                {"kind": "PEDESTAL_BLADE", "pos": [0.0, 1.48, -1.50], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.0},
                {"kind": "OBELISK_BEAM", "pos": [0.0, 0.22, -1.50]},
            ],
            "shots": [
                # Beat 0: Dramatic close insert on The Infinity Blade plunged into the Obelisk rune slot + Siris
                {"eye0": [-0.88, 1.48, -0.15], "eye1": [-0.62, 1.56, 0.28], "look0": [0.12, 1.42, -1.35], "look1": [0.08, 1.48, -1.45], "fov0": 37.0, "fov1": 40.0, "focus": "prop", "aperture": 0.78, "sAnim": "Stab_Thrust", "tAnim": None, "speaker": "siris", "flash": True},
                # Beat 1: Sweeping upward crane pull-back revealing towering cyan/gold energy column & 3 Soul Cell conduits
                {"eye0": [-0.24, 1.62, 1.35], "eye1": [0.12, 2.38, 2.85], "look0": [0.0, 1.52, -1.50], "look1": [0.0, 1.68, -1.50], "fov0": 44.0, "fov1": 50.0, "focus": "prop", "aperture": 0.42, "sAnim": "Magic_Cast_Rune", "tAnim": None, "speaker": "siris", "flash": False},
            ],
        },
        "SCENE_07B_KUERO_INTRO": {
            "arena": "assets/models/arenas/node_15_soul_cell_kuero.glb",
            "mood": "SOUL_CELL_EMERALD",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.56, 0.0, 1.08]},
            "titan": {"body": "titan_21", "wpn": "wpn_36", "shd": None, "off": "wpn_36", "pos": [0.30, 0.0, -1.28]},
            "props": [],
            "shots": [
                # Beat 0: Emerald chiaroscuro stalk reveal through QIP soul motes
                {"eye0": [-0.85, 1.24, 2.15], "eye1": [-0.32, 1.38, 1.65], "look0": [0.22, 1.34, -1.25], "look1": [0.28, 1.42, -1.28], "fov0": 42.0, "fov1": 38.0, "focus": "titan", "aperture": 0.65, "sAnim": "Draw_Unsheathe", "tAnim": "idle_marshal_stand", "speaker": "titan", "flash": False},
                # Beat 1: Tight Assassin Hero Close-Up on Kuero crossing twin blades ("Libertas... per sanguinem!")
                {"eye0": [-0.38, 1.38, -0.08], "eye1": [-0.24, 1.44, -0.28], "look0": [0.28, 1.56, -1.28], "look1": [0.30, 1.60, -1.28], "fov0": 33.0, "fov1": 30.0, "focus": "titan", "aperture": 0.98, "sAnim": "Idle_Combat", "tAnim": "Intro_Taunt_Kuero", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_07C_GORTOEL_INTRO": {
            "arena": "assets/models/arenas/node_16_soul_cell_gortoel.glb",
            "mood": "SOUL_CELL_EMERALD",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.92, 0.0, 1.65]},
            "titan": {"body": "titan_25", "wpn": "wpn_48", "shd": None, "off": None, "pos": [-0.24, 0.0, -1.95]},
            "props": [],
            "shots": [
                # Beat 0: Full-height colossal worm's-eye establishing shot framing ALL 4.28m of Gortoel!
                {"eye0": [-0.08, 1.12, 3.35], "eye1": [-0.04, 1.24, 2.85], "look0": [-0.14, 2.15, -1.95], "look1": [-0.20, 2.35, -1.95], "fov0": 48.0, "fov1": 45.0, "focus": "titan", "aperture": 0.52, "sAnim": "Block_Idle", "tAnim": "Giant_Foot_Stomp", "speaker": "titan", "flash": False},
                # Beat 1: Terrifying low-angle Hero Upper-Body Shot on Gortoel roaring w/ cleaver `wpn_48`
                {"eye0": [-0.18, 1.38, 1.65], "eye1": [-0.08, 1.48, 1.25], "look0": [-0.22, 2.68, -1.95], "look1": [-0.24, 2.82, -1.95], "fov0": 42.0, "fov1": 38.0, "focus": "titan", "aperture": 0.78, "sAnim": "Equip_Shield_Brace", "tAnim": "Intro_Taunt_Gortoel", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_07D_EALOSEUM": {
            "arena": "assets/models/arenas/node_17_soul_cell_ealoseum.glb",
            "mood": "SOUL_CELL_EMERALD",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.56, 0.0, 1.08]},
            "titan": {"body": "titan_18", "wpn": "wpn_44", "shd": None, "off": "wpn_39", "pos": [0.32, 0.0, -1.42]},
            "props": [],
            "shots": [
                # Beat 0: Regal emerald-lit Medium Close-Up on ancient 2.74m Deathless Monarch Ealoseum ("He's found a way, hasn't he?")
                {"eye0": [-0.52, 1.56, 0.35], "eye1": [-0.36, 1.64, 0.05], "look0": [0.30, 1.98, -1.42], "look1": [0.32, 2.04, -1.42], "fov0": 36.0, "fov1": 33.0, "focus": "titan", "aperture": 0.90, "sAnim": "idle_marshal_stand", "tAnim": "talk_explain", "speaker": "titan", "flash": False},
                # Beat 1: Reverse Close-Up on Siris ("Who are you? Why are you imprisoned here?")
                {"eye0": [0.56, 1.44, -0.05], "eye1": [0.42, 1.48, 0.18], "look0": [-0.54, 1.38, 1.08], "look1": [-0.56, 1.42, 1.08], "fov0": 33.0, "fov1": 30.0, "focus": "siris", "aperture": 0.96, "sAnim": "talk_emphatic", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 2 (6.85s): OTS Two-Shot w/ Infinity Blade -> Commanding Hero Close-Up on Ealoseum igniting dual weapons!
                {
                    "eye0": [-0.08, 1.48, 2.42], "eye1": [0.06, 1.54, 2.05], "look0": [0.18, 1.72, -1.35], "look1": [0.24, 1.82, -1.42], "fov0": 43.0, "fov1": 40.0, "focus": "titan", "aperture": 0.56,
                    "subCutAt": 0.46,
                    "subEye0": [-0.46, 1.58, 0.22], "subEye1": [-0.30, 1.68, -0.05], "subLook": [0.32, 2.06, -1.42], "subFov": 33.0, "subAperture": 0.95,
                    "sAnim": "Draw_Unsheathe", "tAnim": "Intro_Taunt_Ealoseum", "speaker": "titan", "flash": True,
                },
            ],
        },
        "SCENE_08A_ZEROMECH_INTRO": {
            "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
            "mood": "REBIRTH_CRYO",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.88, 0.0, 1.75]},
            "titan": {"body": "titan_28", "wpn": "wpn_53", "shd": "shd_28", "off": None, "pos": [0.32, 0.0, -1.95]},
            "props": [],
            "shots": [
                # Beat 0: Full-scale low-angle crane-up revealing ALL 4.21m of Zero Mech amidst glowing Rebirth pods!
                {"eye0": [-0.55, 1.15, 3.65], "eye1": [-0.22, 1.38, 3.05], "look0": [0.24, 2.10, -1.95], "look1": [0.28, 2.35, -1.95], "fov0": 48.0, "fov1": 45.0, "focus": "titan", "aperture": 0.50, "sAnim": "Draw_Unsheathe", "tAnim": "Mech_Turret_Spin", "speaker": "titan", "flash": False},
                # Beat 1: Imposing low-angle Hero Shot -> Tight Optic Lock on Zero Mech ("Systema Zero activum. Exterminare.")
                {"eye0": [-0.12, 1.48, 2.65], "eye1": [0.18, 1.78, 1.45], "look0": [0.26, 2.38, -1.95], "look1": [0.30, 2.68, -1.95], "fov0": 44.0, "fov1": 37.0, "focus": "titan", "aperture": 0.72, "sAnim": "Idle_Combat", "tAnim": "Intro_Taunt_ZeroMech", "speaker": "titan", "flash": True},
            ],
        },
        "SCENE_08B_ARCHARIN_REVEAL": {
            "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
            "mood": "REBIRTH_CRYO",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.58, 0.0, 1.18]},
            "titan": {"body": "titan_08", "wpn": "wpn_41", "shd": None, "off": "wpn_42", "pos": [-0.34, 0.0, -1.48]},
            "props": [],
            "shots": [
                # Beat 0: Atmospheric wide cryo-vault reveal as Archarin steps into light
                {"eye0": [-0.95, 1.46, 2.55], "eye1": [-0.35, 1.48, 2.15], "look0": [-0.15, 1.45, -1.42], "look1": [-0.22, 1.48, -1.48], "fov0": 45.0, "fov1": 41.0, "focus": "titan", "aperture": 0.55, "sAnim": "idle_marshal_stand", "tAnim": "idle_relaxed", "speaker": "titan", "flash": False},
                # Beat 1: Chiaroscuro Close-Up on Archarin ("Heh — the bloodline has indeed grown strong...")
                {"eye0": [0.36, 1.42, -0.25], "eye1": [0.24, 1.46, -0.45], "look0": [-0.32, 1.56, -1.48], "look1": [-0.34, 1.60, -1.48], "fov0": 32.0, "fov1": 29.0, "focus": "titan", "aperture": 1.02, "sAnim": "idle_marshal_stand", "tAnim": "talk_explain", "speaker": "titan", "flash": False},
                # Beat 2: Shocked Close-Up on Siris ("Wha... Who are you?")
                {"eye0": [-0.52, 1.44, 0.02], "eye1": [-0.38, 1.46, 0.22], "look0": [0.54, 1.40, 1.18], "look1": [0.56, 1.42, 1.18], "fov0": 32.0, "fov1": 30.0, "focus": "siris", "aperture": 0.98, "sAnim": "Stepback_Retreat", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 3: Sweeping lateral dolly gliding past glowing Deathless cloning pods ("Our kin have served the God King well...")
                {"eye0": [-1.45, 1.68, 1.65], "eye1": [1.25, 1.64, 1.55], "look0": [-0.20, 1.52, -1.48], "look1": [-0.28, 1.52, -1.48], "fov0": 43.0, "fov1": 41.0, "focus": "titan", "aperture": 0.52, "sAnim": "talk_nod_listen", "tAnim": "talk_explain", "speaker": "titan", "flash": False},
                # Beat 4: Razor-tight Close-Up on Siris shouting ("WHO ARE YOU!")
                {"eye0": [-0.42, 1.46, 0.28], "eye1": [-0.28, 1.48, 0.44], "look0": [0.56, 1.44, 1.18], "look1": [0.58, 1.46, 1.18], "fov0": 30.0, "fov1": 28.0, "focus": "siris", "aperture": 1.08, "sAnim": "talk_emphatic", "tAnim": "idle_marshal_stand", "speaker": "siris", "flash": False},
                # Beat 5: Close portrait -> bespoke Archarin signature flourish ("I was... chosen. Offered a choice...")
                {"eye0": [0.34, 1.44, -0.35], "eye1": [0.54, 1.38, 0.25], "look0": [-0.34, 1.58, -1.48], "look1": [-0.32, 1.48, -1.48], "fov0": 31.0, "fov1": 36.0, "focus": "titan", "aperture": 0.88, "sAnim": "Idle_Combat", "tAnim": "Archarin_Mirror_Fury", "speaker": "titan", "flash": True},
                # Beat 6: Heroic Medium-Close on Siris raising The Infinity Blade ("The God King is dead — killed by this very blade!")
                {"eye0": [-0.58, 1.42, -0.05], "eye1": [-0.42, 1.46, 0.18], "look0": [0.54, 1.38, 1.18], "look1": [0.56, 1.42, 1.18], "fov0": 34.0, "fov1": 31.0, "focus": "siris", "aperture": 0.92, "sAnim": "Equip_Weapon_Flourish", "tAnim": "Idle_Combat", "speaker": "siris", "flash": False},
                # Beat 7: Cold menacing Close-Up on Archarin ("Hmph. You are a fool, blind to the truth of the world around you.")
                {"eye0": [0.42, 1.36, -0.15], "eye1": [0.28, 1.42, -0.38], "look0": [-0.32, 1.56, -1.48], "look1": [-0.34, 1.60, -1.48], "fov0": 32.0, "fov1": 29.0, "focus": "titan", "aperture": 1.00, "sAnim": "Idle_Combat", "tAnim": "Intro_Taunt", "speaker": "titan", "flash": False},
            ],
        },
        "SCENE_08C_EARTH_MOON_HOLOGRAM": {
            "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
            "mood": "HOLOGRAM_AWAKENING",
            "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.78, 0.0, 0.86], "face": [0.05, 0.0, -0.78]},
            "titan": {"body": "titan_08", "wpn": None, "shd": None, "off": None, "pos": [1.08, 0.0, -0.35]},
            "props": [
                {"kind": "PEDESTAL_BLADE", "pos": [0.0, 0.92, -0.78], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.28},
                {"kind": "EARTH_MOON_HOLOGRAM", "pos": [0.0, 1.92, -0.78]},
            ],
            "shots": [
                # Beat 0: Awakening strike w/ blazing QIP rings
                {"eye0": [1.18, 1.24, 0.55], "eye1": [0.82, 1.32, 0.22], "look0": [0.08, 1.22, -0.45], "look1": [0.16, 1.15, -0.55], "fov0": 39.0, "fov1": 35.0, "focus": "siris", "aperture": 0.72, "sAnim": "Stab_Thrust", "tAnim": "Hit_React_Heavy", "speaker": "siris", "flash": True},
                # Beat 1: Low Close-Up on fallen Archarin ("My Master... will avenge me... He lives even now...")
                {"eye0": [0.18, 0.88, 0.48], "eye1": [0.32, 0.82, 0.28], "look0": [1.02, 0.88, -0.35], "look1": [1.06, 0.84, -0.35], "fov0": 34.0, "fov1": 31.0, "focus": "titan", "aperture": 0.92, "sAnim": "idle_marshal_stand", "tAnim": "Death_Collapse", "speaker": "titan", "flash": False, "tLoop": False},
                # Beat 2: Stoic Hero Close-Up on Siris ("Tell him I'll be waiting.")
                {"eye0": [0.22, 1.44, 0.05], "eye1": [0.08, 1.48, 0.22], "look0": [-0.74, 1.40, 0.86], "look1": [-0.76, 1.44, 0.86], "fov0": 32.0, "fov1": 30.0, "focus": "siris", "aperture": 0.96, "sAnim": "Sheathe_Stow", "tAnim": "Death_Collapse", "speaker": "siris", "flash": False, "tLoop": False},
                # Beat 3: Iconic Ending C Hologram Reveal — #40F4FF Continent Earth + Shattered Moon w/ Gouged Crater Scar & 9 Shards!
                {"eye0": [0.28, 1.66, 1.55], "eye1": [0.12, 1.76, 2.55], "look0": [0.20, 1.88, -0.78], "look1": [0.14, 1.80, -0.78], "fov0": 39.0, "fov1": 45.0, "focus": "prop", "aperture": 0.48, "sAnim": "talk_explain", "tAnim": "Death_Collapse", "speaker": "siris", "flash": False, "tLoop": False},
            ],
        },
    }

    compiled_specs = {}
    for sid in ALL_18_SCENE_IDS:
        cs = cutscenes[sid]
        st = STAGE_TABLE[sid]
        # Compute exact UI beat durations matching `compileCutsceneForUI` in `public/js/main.js`!
        ui_beats = []
        cursor = 0.0
        for raw_b in cs["beats"]:
            k = raw_b["kind"]
            vid = raw_b.get("voiceLineId")
            if k == "dialogue" and vid and vid in voice_lines:
                dur = vo_dur(vid)
                ui_beats.append({"kind": k, "voiceLineId": vid, "durationSec": dur, "startSec": round(cursor, 4), "endSec": round(cursor + dur, 4)})
                cursor += dur
            elif k in ("camera_crane", "camera_orbit"):
                dur = max(1.6, float(raw_b.get("durationSec", 2.2)))
                ui_beats.append({"kind": k, "voiceLineId": None, "durationSec": dur, "startSec": round(cursor, 4), "endSec": round(cursor + dur, 4)})
                cursor += dur
            elif k == "gesture" and float(raw_b.get("durationSec", 0.0) or 0.0) > 0:
                dur = max(1.2, float(raw_b["durationSec"]))
                ui_beats.append({"kind": k, "voiceLineId": None, "durationSec": dur, "startSec": round(cursor, 4), "endSec": round(cursor + dur, 4)})
                cursor += dur
            elif k == "action" and float(raw_b.get("durationSec", 0.0) or 0.0) > 0:
                dur = min(2.8, max(1.1, float(raw_b["durationSec"])))
                ui_beats.append({"kind": k, "voiceLineId": None, "durationSec": dur, "startSec": round(cursor, 4), "endSec": round(cursor + dur, 4)})
                cursor += dur

        shots = st["shots"]
        assert len(shots) == len(ui_beats), f"{sid}: shot count {len(shots)} != UI beat count {len(ui_beats)}"
        # Add 1.45s graceful hold/fade tail so `<video>` never hits EOF before JS `setTimeout` completes
        tail_sec = 1.45
        total_video_sec = round(cursor + tail_sec, 4)
        compiled_specs[sid] = {
            "sceneId": sid,
            "chapterTitle": cs["chapterTitle"],
            "chapterSubtitle": cs["chapterSubtitle"],
            "arena": st["arena"],
            "mood": st["mood"],
            "siris": st["siris"],
            "titan": st["titan"],
            "props": st["props"],
            "fadeOutTail": bool(st.get("fadeOutTail", False)),
            "uiDurationSec": round(cursor, 4),
            "videoDurationSec": total_video_sec,
            "beats": [{**ub, "shot": shots[i]} for i, ub in enumerate(ui_beats)],
        }
    return compiled_specs


# ==============================================================================
# 5. WORKER SCENE RENDERER (MULTI-CORE PARALLEL ACROSS ALL 18 SCENES)
# ==============================================================================
class WorkerAssetBank:
    def __init__(self) -> None:
        self.shared_clips = None
        self.glbs: dict[str, PredecodedGLB] = {}
        self.panos: dict[str, np.ndarray] = {}
        self.clouds: dict[tuple[int, int], np.ndarray] = {}

    def get_glb(self, rel_path: str) -> PredecodedGLB:
        if rel_path not in self.glbs:
            self.glbs[rel_path] = PredecodedGLB(
                WORKSPACE / "public" / rel_path,
                shared_clips=None,
                two_tone_arm04=rel_path.endswith("siris_arm_04.glb"),
            )
        return self.glbs[rel_path]

    def get_pano(self, rel_path: str) -> np.ndarray:
        if rel_path not in self.panos:
            self.panos[rel_path] = load_equirect_panorama_linear(rel_path)
        return self.panos[rel_path]

    def get_clouds(self, h: int, w: int) -> np.ndarray:
        key = (h, w)
        if key not in self.clouds:
            rng = np.random.default_rng(19201080)
            n1 = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), sigmaX=w * 0.10, sigmaY=h * 0.06)
            n2 = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), sigmaX=w * 0.042, sigmaY=h * 0.022)
            n3 = cv2.GaussianBlur(rng.standard_normal((h, w)).astype(np.float32), (0, 0), sigmaX=w * 0.016, sigmaY=h * 0.009)
            fbm = (n1 / max(1e-6, float(n1.std()))) * 0.58 + (n2 / max(1e-6, float(n2.std()))) * 0.28 + (n3 / max(1e-6, float(n3.std()))) * 0.14
            self.clouds[key] = np.clip(0.5 + 0.26 * fbm, 0.0, 1.0).astype(np.float32)
        return self.clouds[key]


_WORKER_BANK: WorkerAssetBank | None = None


def get_worker_bank() -> WorkerAssetBank:
    global _WORKER_BANK
    if _WORKER_BANK is None:
        _WORKER_BANK = WorkerAssetBank()
    return _WORKER_BANK


def build_dynamic_stage_props(bank: WorkerAssetBank, props: list[dict], scene_time: float) -> tuple[list[dict], list[dict]]:
    dcs: list[dict] = []
    holo_passes: list[dict] = []
    pulse = 0.88 + 0.18 * math.sin(scene_time * 4.2)
    mat_stone = make_emissive_mat((0.26, 0.28, 0.32, 1.0), (0.04, 0.14, 0.22), rough=0.52, metal=0.28)
    mat_aura = make_emissive_mat((0.25, 0.92, 1.0, 1.0), (0.32 * pulse, 0.78 * pulse, 1.05 * pulse), rough=0.14, metal=0.6)
    mat_gold = make_emissive_mat((0.96, 0.76, 0.24, 1.0), (0.62 * pulse, 0.42 * pulse, 0.10 * pulse), rough=0.16, metal=0.84)
    mat_cyan = make_emissive_mat((0.24, 0.94, 1.0, 1.0), (0.38 * pulse, 0.92 * pulse, 1.18 * pulse), rough=0.12, metal=0.55)
    mat_crimson = make_emissive_mat((1.0, 0.28, 0.10, 1.0), (1.05 * pulse, 0.26 * pulse, 0.08), rough=0.14, metal=0.72)

    for p in props:
        kind = p["kind"]
        pos = p["pos"]
        if kind in ("PEDESTAL_BLADE", "FALLEN_BLADE"):
            wpn_glb = bank.get_glb("assets/models/equipment/wpn_43.glb")
            ex, ey, ez = p["euler"]
            bob_y = 0.012 * math.sin(scene_time * 2.6) if kind == "PEDESTAL_BLADE" else 0.0
            m4 = trs_to_mat4(
                np.array([pos[0], pos[1] + bob_y, pos[2]], dtype=np.float32),
                euler_xyz_quat(ex, ey, ez),
                np.array([1.14, 1.14, 1.14], dtype=np.float32),
            )
            dcs.extend(wpn_glb.collect_drawcalls_from_worlds(wpn_glb.bind_worlds, m4, actor_id=4, rim_boost=1.3))
            ped_h = p.get("pedestalH", 0.0)
            if ped_h > 0.01:
                dcs.append(build_cylinder_dc([pos[0], 0.0, pos[2]], 0.36, 0.28, ped_h, mat_stone, 20))
                dcs.append(build_torus_dc([pos[0], ped_h + 0.02, pos[2]], 0.31, 0.015, 0.0, scene_time * 0.8, 0.0, mat_aura))
            else:
                dcs.append(build_torus_dc([pos[0], max(0.03, pos[1] - 0.05), pos[2]], 0.34, 0.014, 0.0, scene_time * 0.9, 0.0, mat_aura))
        elif kind == "QIP_FLARE_RING":
            r_flare = 0.28 + 0.16 * (0.5 + 0.5 * math.sin(scene_time * 6.5))
            dcs.append(build_torus_dc(pos, r_flare, 0.014, 0.45, scene_time * 2.4, 0.25, mat_cyan))
        elif kind == "OBELISK_PROP":
            ob_glb = bank.get_glb("assets/models/props/prop_obelisk.glb")
            m4 = trs_to_mat4(np.array(pos, dtype=np.float32), np.array([0, 0, 0, 1], dtype=np.float32), np.ones(3, dtype=np.float32))
            dcs.extend(ob_glb.collect_drawcalls_from_worlds(ob_glb.bind_worlds, m4, actor_id=4, rim_boost=1.1))
        elif kind == "OBELISK_BEAM":
            dcs.append(build_cylinder_dc([pos[0], pos[1] + 1.05, pos[2]], 0.09, 0.055, 3.80, mat_cyan, 20))
            dcs.append(build_torus_dc([pos[0], pos[1] + 1.14 + 0.05 * math.sin(scene_time * 3.0), pos[2]], 0.40, 0.020, 0.0, scene_time * 1.1, 0.0, mat_gold))
            dcs.append(build_torus_dc([pos[0], pos[1] + 1.96 - 0.05 * math.sin(scene_time * 2.4), pos[2]], 0.30, 0.015, 0.10, -scene_time * 1.4, -0.08, mat_cyan))
            dcs.append(build_torus_dc([pos[0], 0.25, pos[2]], 0.88, 0.022, 0.0, scene_time * 0.6, 0.0, mat_cyan))
        elif kind in ("EARTH_MOON_HOLOGRAM", "BEACONS_HOLOGRAM"):
            is_em = kind == "EARTH_MOON_HOLOGRAM"
            r_earth = 0.60
            rise = smootherstep01(min(1.0, scene_time / 2.2))
            origin = [pos[0], pos[1] - 0.18 * (1.0 - rise), pos[2]]
            earth_yaw = scene_time * 0.48
            dcs.append(build_torus_dc(origin, r_earth * 1.28, 0.013, 0.32, scene_time * 0.55, -0.18, mat_gold))
            dcs.append(build_torus_dc(origin, r_earth * 1.62, 0.009, 0.16, -scene_time * 0.38, 0.08, mat_gold))
            moon_orbit = scene_time * 0.24
            moon_c = [
                origin[0] + 0.94 * math.cos(moon_orbit * 0.35),
                origin[1] + 0.28 + 0.03 * math.sin(scene_time * 1.5),
                origin[2] + 0.12 + 0.32 * math.sin(moon_orbit * 0.35),
            ]
            if is_em:
                for i in range(9):
                    u = (i / 9.0) * math.pi * 2.0 + scene_time * 0.75
                    radial = 0.18 + (i % 3) * 0.085
                    scar_stream = 0.16 + (i / 9.0) * 0.26
                    sp = [
                        moon_c[0] + scar_stream + math.cos(u) * radial * 0.82,
                        moon_c[1] + 0.08 + ((i % 4) - 1.5) * 0.068,
                        moon_c[2] + 0.08 + math.sin(u) * radial * 0.72,
                    ]
                    sz = 0.034 + (i % 3) * 0.014
                    dcs.append(
                        build_octahedron_dc(
                            sp,
                            (sz * 1.4, sz * 0.8, sz * 1.0),
                            (i * 0.7 + scene_time, i * 1.1 + scene_time * 0.8, i * 0.5),
                            mat_cyan if i % 2 == 0 else mat_gold,
                        )
                    )
            else:
                cy_e, sy_e = math.cos(-earth_yaw), math.sin(-earth_yaw)
                origin_np = np.array(origin, dtype=np.float32)
                for idx in range(BEACON_LAT_LON.shape[0]):
                    lat_r = math.radians(float(BEACON_LAT_LON[idx, 0]))
                    lon_r = math.radians(float(BEACON_LAT_LON[idx, 1]))
                    lx = math.cos(lat_r) * math.sin(lon_r)
                    ly = math.sin(lat_r)
                    lz = math.cos(lat_r) * math.cos(lon_r)
                    nx = lx * cy_e - lz * sy_e
                    nz = lx * sy_e + lz * cy_e
                    surf = origin_np + np.array([nx, ly, nz], dtype=np.float32) * (r_earth * 1.03)
                    tip = origin_np + np.array([nx, ly, nz], dtype=np.float32) * (r_earth * 1.22)
                    mid = ((surf + tip) * 0.5).tolist()
                    dcs.append(build_octahedron_dc(mid, (0.022, 0.062, 0.022), (lat_r * 0.5, lon_r - earth_yaw, 0.0), mat_crimson))
                    dcs.append(build_octahedron_dc(tip.tolist(), (0.038, 0.038, 0.038), (0.2, scene_time * 1.8, 0.3), mat_gold))
            holo_passes.append(
                {
                    "origin": np.array(origin, dtype=np.float32),
                    "r_earth": r_earth,
                    "earth_yaw": earth_yaw,
                    "has_shattered_moon": is_em,
                    "moon_center": np.array(moon_c, dtype=np.float32),
                    "r_moon": 0.23,
                }
            )
    return dcs, holo_passes


def spawn_cinema_actor_drawcalls(
    bank: WorkerAssetBank,
    body_rel: str,
    pos: list[float],
    face_target: list[float],
    actor_id: int,
    clip_name: str,
    clip_time: float,
    clip_loop: bool,
    prev_clip: str | None,
    prev_time: float,
    prev_loop: bool,
    blend_alpha: float,
    scene_time: float,
    is_speaking: bool,
    wpn_rel: str | None = None,
    shd_rel: str | None = None,
    off_rel: str | None = None,
    helm_rel: str | None = None,
    cyan_charge: bool = False,
) -> tuple[list[dict], np.ndarray]:
    body_glb = bank.get_glb(body_rel)
    yaw = math.atan2(face_target[0] - pos[0], face_target[2] - pos[2])
    actor_mat = trs_to_mat4(np.array(pos, dtype=np.float32), yaw_quat(yaw), np.ones(3, dtype=np.float32))

    speech_env = (0.55 + 0.45 * math.sin(scene_time * 6.4)) if is_speaking else 0.0
    world_mats = body_glb.evaluate_posed_worlds(
        clip_name=clip_name,
        t_sec=clip_time,
        loop=clip_loop,
        prev_clip=prev_clip,
        prev_t_sec=prev_time,
        prev_loop=prev_loop,
        blend_alpha=blend_alpha,
        acting_time=scene_time,
        is_speaking=is_speaking,
        speech_energy=speech_env,
    )
    out = body_glb.collect_drawcalls_from_worlds(world_mats, actor_mat, actor_id=actor_id, rim_boost=1.0)

    head_idx = resolve_socket_index(body_glb, "HeadMount", BONE_HEAD)
    head_world = (actor_mat @ world_mats[head_idx])[:3, 3].copy()

    for slot_rel, sock_name, fb_idx in [
        (wpn_rel, "WeaponMountR", BONE_WEAPON_R),
        (shd_rel, "ShieldMountL", BONE_SHIELD_L),
        (off_rel, "OffhandMountL", BONE_SHIELD_L),
        (helm_rel, "HeadMount", BONE_HEAD),
    ]:
        if not slot_rel:
            continue
        eq_glb = bank.get_glb(slot_rel)
        s_idx = resolve_socket_index(body_glb, sock_name, fb_idx)
        eq_mat = actor_mat @ world_mats[s_idx]
        eq_dcs = eq_glb.collect_drawcalls_from_worlds(eq_glb.bind_worlds, eq_mat, actor_id=actor_id, rim_boost=1.15)
        if cyan_charge and slot_rel.endswith("wpn_43.glb"):
            pulse = 1.55 + 0.35 * math.sin(scene_time * 5.5)
            for dc in eq_dcs:
                m_c = dict(dc["mat"])
                ef = np.array(m_c["emissive_factor"], dtype=np.float32)
                if float(ef.max()) > 0.01:
                    m_c["emissive_factor"] = np.clip(ef * pulse + np.array([0.10, 0.52, 0.78], dtype=np.float32), 0.0, 2.6)
                dc["mat"] = m_c
        out.extend(eq_dcs)

    return out, head_world


def render_single_cinema_frame(
    bank: WorkerAssetBank,
    scene_spec: dict,
    arena_dcs: list[dict],
    t_sec: float,
    frame_idx: int,
    out_w: int = 1280,
    out_h: int = 720,
    ssaa_scale: float = 1.25,
) -> np.ndarray:
    W = int(round(out_w * ssaa_scale))
    H = int(round(out_h * ssaa_scale))

    mood = CINEMA_MOODS[scene_spec["mood"]]
    pano_lin = bank.get_pano(mood["panorama"])

    # Locate active beat at `t_sec`
    beats = scene_spec["beats"]
    active_b = beats[-1]
    prev_b = None
    for bi, b in enumerate(beats):
        if t_sec < b["endSec"] or bi == len(beats) - 1:
            active_b = b
            prev_b = beats[bi - 1] if bi > 0 else None
            break

    local_t = max(0.0, t_sec - active_b["startSec"])
    u_beat = max(0.0, min(1.0, local_t / max(0.05, active_b["durationSec"])))
    shot = active_b["shot"]

    # Support mid-beat editorial camera cut (`subCutAt`) on long monologues!
    sub_cut = shot.get("subCutAt")
    if sub_cut is not None and u_beat >= sub_cut:
        u_sub = smootherstep01((u_beat - sub_cut) / max(0.05, 1.0 - sub_cut))
        e0, e1 = np.array(shot["subEye0"], dtype=np.float32), np.array(shot["subEye1"], dtype=np.float32)
        cam_pos = (1.0 - u_sub) * e0 + u_sub * e1
        look_target = np.array(shot["subLook"], dtype=np.float32)
        fov_deg = float(shot["subFov"])
        aperture = float(shot.get("subAperture", 0.95))
    else:
        u_cam = smootherstep01(u_beat / sub_cut if sub_cut else u_beat)
        e0, e1 = np.array(shot["eye0"], dtype=np.float32), np.array(shot["eye1"], dtype=np.float32)
        l0, l1 = np.array(shot["look0"], dtype=np.float32), np.array(shot["look1"], dtype=np.float32)
        cam_pos = (1.0 - u_cam) * e0 + u_cam * e1
        look_target = (1.0 - u_cam) * l0 + u_cam * l1
        fov_deg = (1.0 - u_cam) * float(shot["fov0"]) + u_cam * float(shot["fov1"])
        aperture = float(shot.get("aperture", 0.65))

    # Subtle handheld cinema camera breath (organic life, zero sterile tripod stiffness)
    cam_pos[0] += 0.008 * math.sin(t_sec * 1.45)
    cam_pos[1] += 0.006 * math.cos(t_sec * 1.85)

    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    # Storm lightning envelope
    flash_int = storm_flash_envelope(local_t - 0.12, 0.56) if shot.get("flash") else 0.0

    # Pose Siris & Titan with 0.36s smooth quaternion cross-fade across beat transitions
    blend_a = min(1.0, local_t / 0.36) if prev_b is not None else 1.0
    prev_shot = prev_b["shot"] if prev_b is not None else None
    prev_dur = prev_b["durationSec"] if prev_b is not None else 0.0

    s_cfg = scene_spec["siris"]
    t_cfg = scene_spec["titan"]
    s_pos = s_cfg["pos"]
    t_pos = t_cfg["pos"] if t_cfg else s_cfg.get("face", [0.0, 0.0, -2.0])
    is_voiced = active_b["voiceLineId"] is not None and local_t < active_b["durationSec"] - 0.2

    siris_dcs, siris_head = spawn_cinema_actor_drawcalls(
        bank=bank,
        body_rel=f"assets/models/equipment/{s_cfg['body']}.glb",
        pos=s_pos,
        face_target=s_cfg.get("face", t_pos),
        actor_id=2,
        clip_name=shot["sAnim"],
        clip_time=local_t,
        clip_loop=bool(shot.get("sLoop", True)),
        prev_clip=prev_shot["sAnim"] if prev_shot else None,
        prev_time=prev_dur,
        prev_loop=bool(prev_shot.get("sLoop", True)) if prev_shot else True,
        blend_alpha=blend_a,
        scene_time=t_sec,
        is_speaking=is_voiced and shot.get("speaker") == "siris",
        wpn_rel=f"assets/models/equipment/{s_cfg['wpn']}.glb" if s_cfg.get("wpn") else None,
        shd_rel=f"assets/models/equipment/{s_cfg['shd']}.glb" if s_cfg.get("shd") else None,
        helm_rel=f"assets/models/equipment/{s_cfg['helm']}.glb" if s_cfg.get("helm") else None,
    )

    titan_dcs: list[dict] = []
    titan_head = np.array([t_pos[0], t_pos[1] + 1.65, t_pos[2]], dtype=np.float32)
    if t_cfg and shot.get("tAnim"):
        titan_dcs, titan_head = spawn_cinema_actor_drawcalls(
            bank=bank,
            body_rel=f"assets/models/characters/{t_cfg['body']}.glb",
            pos=t_pos,
            face_target=s_pos,
            actor_id=3,
            clip_name=shot["tAnim"],
            clip_time=local_t,
            clip_loop=bool(shot.get("tLoop", True)),
            prev_clip=prev_shot["tAnim"] if prev_shot else None,
            prev_time=prev_dur,
            prev_loop=bool(prev_shot.get("tLoop", True)) if prev_shot else True,
            blend_alpha=blend_a,
            scene_time=t_sec,
            is_speaking=is_voiced and shot.get("speaker") == "titan",
            wpn_rel=f"assets/models/equipment/{t_cfg['wpn']}.glb" if t_cfg.get("wpn") else None,
            shd_rel=f"assets/models/equipment/{t_cfg['shd']}.glb" if t_cfg.get("shd") else None,
            off_rel=f"assets/models/equipment/{t_cfg['off']}.glb" if t_cfg.get("off") else None,
            cyan_charge=bool(t_cfg.get("cyanCharge", False)),
        )

    prop_dcs, holo_passes = build_dynamic_stage_props(bank, scene_spec["props"], t_sec)

    # Compute exact focal distance for Circle-of-Confusion Bokeh DoF
    focus_mode = shot.get("focus", "titan")
    if focus_mode == "siris":
        focus_pt = siris_head
    elif focus_mode == "titan" and t_cfg:
        focus_pt = titan_head
    elif focus_mode == "prop" and scene_spec["props"]:
        focus_pt = np.array(scene_spec["props"][-1]["pos"], dtype=np.float32)
    else:
        focus_pt = look_target
    focus_dist = max(0.65, float(np.linalg.norm(focus_pt - cam_pos)))

    # 1. Directional Shadow Map Pass (`1280x1280` orthographic around stage center)
    sun_dir = mood["sun_dir"] / (np.linalg.norm(mood["sun_dir"]) + 1e-8)
    l_fwd = -sun_dir
    l_right = np.cross(l_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    l_right /= np.linalg.norm(l_right) + 1e-8
    l_up = np.cross(l_right, l_fwd)
    stage_center = np.array([0.0, 1.2, 0.5 * (s_pos[2] + t_pos[2]) if t_cfg else 1.0], dtype=np.float32)
    shadow_z = np.full((1280, 1280), np.inf, dtype=np.float32)
    for group in (siris_dcs, titan_dcs, prop_dcs, arena_dcs):
        for dc in group:
            rasterize_shadow_depth(shadow_z, dc["v_world"], dc["faces"], l_right, l_up, l_fwd, stage_center, 7.5)

    # 2. Deferred G-Buffer Pass (actors & props FIRST -> early-Z rejects occluded arena walls!)
    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    gb_albedo = np.zeros((H, W, 3), dtype=np.float32)
    gb_normal = np.zeros((H, W, 3), dtype=np.float32)
    gb_orm = np.zeros((H, W, 3), dtype=np.float32)
    gb_emissive = np.zeros((H, W, 3), dtype=np.float32)
    gb_wpos = np.zeros((H, W, 3), dtype=np.float32)
    gb_actor = np.zeros((H, W), dtype=np.int32)

    for group, nclip in [(siris_dcs, 0.12), (titan_dcs, 0.12), (prop_dcs, 0.12), (arena_dcs, 0.45)]:
        for dc in group:
            v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
            m = dc["mat"]
            rasterize_gbuffer_drawcall(
                zbuf,
                gb_albedo,
                gb_normal,
                gb_orm,
                gb_emissive,
                gb_wpos,
                gb_actor,
                v_cam,
                dc["v_world"],
                dc["n_world"],
                dc["t_world"],
                dc["uv"],
                dc["faces"],
                m["albedo_tex"],
                m["normal_tex"],
                m["orm_tex"],
                m["emissive_tex"],
                m["base_factor"],
                m["metal_factor"],
                m["rough_factor"],
                m["emissive_factor"],
                m["has_orm_tex"],
                m["has_normal_tex"],
                m["double_sided"],
                int(dc["actor_id"]),
                fov_scale,
                nclip,
            )

    # 3. Fast Multi-Scale Screen-Space Ambient Occlusion (SSAO) from Z-buffer
    z_valid = np.where(np.isinf(zbuf), 24.0, np.clip(zbuf, 0.2, 24.0)).astype(np.float32)
    z_b1 = cv2.GaussianBlur(z_valid, (0, 0), sigmaX=3.2, sigmaY=3.2)
    z_b2 = cv2.GaussianBlur(z_valid, (0, 0), sigmaX=10.5, sigmaY=10.5)
    occ = np.clip((z_valid - z_b1) * 2.4, 0.0, 0.35) + np.clip((z_valid - z_b2) * 1.15, 0.0, 0.30)
    ssao_map = np.clip(1.0 - occ, 0.38, 1.0).astype(np.float32)

    # 4. Skybox + Deferred Chiaroscuro PBR + 3D Soft Shadows + Volumetric God-Rays
    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fill_equirect_skybox(fb_hdr, pano_lin, view_rot, fov_scale, exposure=mood["sky_exposure"] * (1.0 + 0.55 * flash_int))

    stamp_cinema_sky_clouds_and_lightning(
        fb_hdr,
        zbuf,
        bank.get_clouds(H, W),
        scene_time=t_sec,
        flash_intensity=flash_int,
        warm_horizon=(scene_spec["mood"] == "BRIDGE_VOW_STORM"),
    )

    # Animate torch/pod point-light flicker
    pts = mood["point_lights"].copy()
    flicker = 1.0 + 0.12 * math.sin(t_sec * 11.3) + 0.07 * math.cos(t_sec * 17.7)
    pts[:, 3:6] *= flicker

    sun_col_now = mood["sun_col"] * (1.0 + 0.82 * flash_int)
    rim_col_now = mood["rim_col"] * (1.0 + 0.65 * flash_int)
    foot_a = np.array(s_pos, dtype=np.float32)
    foot_b = np.array(t_pos, dtype=np.float32) if t_cfg else np.array([0.0, -999.0, 0.0], dtype=np.float32)

    shade_cinema_gbuffer(
        fb_hdr,
        zbuf,
        ssao_map,
        gb_albedo,
        gb_normal,
        gb_orm,
        gb_emissive,
        gb_wpos,
        gb_actor,
        pano_lin,
        shadow_z,
        l_right,
        l_up,
        l_fwd,
        stage_center,
        7.5,
        cam_pos,
        view_rot,
        fov_scale,
        sun_dir,
        sun_col_now,
        mood["sky_col"],
        rim_col_now,
        mood["fog_col"],
        float(mood["fog_density"]),
        mood["vol_col"] * (1.0 + 0.55 * flash_int),
        float(mood["vol_strength"]),
        pts,
        scene_spec["mood"] in ("BRIDGE_VOW_STORM", "THRONE_STORM"),
        foot_a,
        foot_b,
    )

    # 5. Depth-Tested Analytic Hologram Pass (`SCENE_06` & `SCENE_08C`)
    for hm in holo_passes:
        composite_cinema_hologram_globe(
            fb_hdr,
            zbuf,
            cam_pos,
            view_rot,
            fov_scale,
            hm["origin"],
            float(hm["r_earth"]),
            float(hm["earth_yaw"]),
            0.24,
            CONTINENT_LOBE_ARRAY,
            bool(hm["has_shattered_moon"]),
            hm["moon_center"],
            float(hm["r_moon"]),
            t_sec,
        )

    # 6. Depth-Tested 3D Cinema Weather & Atmospheric Particles
    render_weather_particles_hdr(
        fb_hdr,
        zbuf,
        cam_pos,
        view_rot,
        fov_scale,
        mood["weather"],
        scene_time=t_sec,
        flash_intensity=flash_int,
    )

    # Optional fade-to-black tail on death/execution scenes & smooth fade-in on frame 0..5
    fade_black = 0.0
    if t_sec < 0.22:
        fade_black = max(fade_black, 1.0 - (t_sec / 0.22))
    if scene_spec.get("fadeOutTail") and t_sec > scene_spec["uiDurationSec"] - 0.35:
        rem = (t_sec - (scene_spec["uiDurationSec"] - 0.35)) / max(0.35, scene_spec["videoDurationSec"] - (scene_spec["uiDurationSec"] - 0.35))
        fade_black = max(fade_black, smootherstep01(rem))

    return apply_cinema_dof_bloom_and_grade(
        fb_hdr=fb_hdr,
        zbuf=zbuf,
        focus_dist=focus_dist,
        aperture_strength=aperture,
        grade_tint=mood["grade_tint"],
        out_w=out_w,
        out_h=out_h,
        frame_idx=frame_idx,
        fade_black_alpha=fade_black,
    )


def render_frame_range_to_raw(args_tuple: tuple) -> dict:
    """Renders frames [f_start, f_end) of `scene_spec` to `raw_path` (with 1-frame lookback for temporal shutter blend)."""
    scene_spec, out_w, out_h, fps, ssaa_scale, f_start, f_end, raw_path_str, rep_frame_idx = args_tuple
    bank = get_worker_bank()
    arena_glb = bank.get_glb(scene_spec["arena"])
    arena_dcs = arena_glb.collect_drawcalls_from_worlds(
        arena_glb.bind_worlds, np.eye(4, dtype=np.float32), actor_id=1, rim_boost=0.2
    )
    beats = scene_spec["beats"]
    prev_frame_f32: np.ndarray | None = None
    if f_start > 0:
        prev_t = (f_start - 1) / float(fps)
        prev_rgb = render_single_cinema_frame(bank, scene_spec, arena_dcs, prev_t, f_start - 1, out_w=out_w, out_h=out_h, ssaa_scale=ssaa_scale)
        prev_frame_f32 = prev_rgb.astype(np.float32)

    luma_samples: list[float] = []
    rep_saved = False
    raw_path = Path(raw_path_str)
    with raw_path.open("wb") as fh:
        for fi in range(f_start, f_end):
            t_sec = fi / float(fps)
            rgb = render_single_cinema_frame(
                bank=bank,
                scene_spec=scene_spec,
                arena_dcs=arena_dcs,
                t_sec=t_sec,
                frame_idx=fi,
                out_w=out_w,
                out_h=out_h,
                ssaa_scale=ssaa_scale,
            )
            cur_f32 = rgb.astype(np.float32)
            is_cut_frame = any(abs(t_sec - b["startSec"]) < (1.1 / fps) for b in beats)
            if prev_frame_f32 is not None and not is_cut_frame:
                blended = (0.86 * cur_f32 + 0.14 * prev_frame_f32 + 0.5).astype(np.uint8)
            else:
                blended = rgb
            prev_frame_f32 = cur_f32
            if fi == rep_frame_idx:
                KEYFRAMES_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
                Image.fromarray(blended).save(KEYFRAMES_PREVIEW_DIR / f"{scene_spec['sceneId']}.png", format="PNG")
                rep_saved = True
            if fi % 6 == 0:
                luma_samples.append(float(blended.mean()) / 255.0)
            fh.write(blended.tobytes())
    return {"f_start": f_start, "f_end": f_end, "raw_path": raw_path_str, "luma": luma_samples, "rep_saved": rep_saved}


def encode_raw_chunks_to_mp4(scene_spec: dict, chunk_paths: list[str], out_w: int, out_h: int, fps: int, total_frames: int, luma_samples: list[float], elapsed_render: float) -> dict:
    t_enc = time.perf_counter()
    sid = scene_spec["sceneId"]
    VIDEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_mp4 = VIDEO_OUT_DIR / f"{sid}.mp4"
    tmp_mp4 = VIDEO_OUT_DIR / f".{sid}.tmp.mp4"
    beat_kf_times = [f"{b['startSec']:.3f}" for b in scene_spec["beats"] if b["startSec"] > 0.02]
    kf_arg = ",".join(beat_kf_times) if beat_kf_times else "0"
    ff_cmd = [
        FFMPEG_BIN, "-y",
        "-f", "rawvideo", "-vcodec", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{out_w}x{out_h}", "-r", str(fps), "-i", "-",
        "-an", "-c:v", "libx264", "-preset", "slow", "-profile:v", "high", "-level", "4.0",
        "-pix_fmt", "yuv420p", "-crf", "22", "-maxrate", "1320k", "-bufsize", "2640k",
        "-g", str(fps), "-keyint_min", str(max(1, fps // 2)),
        "-force_key_frames", kf_arg, "-movflags", "+faststart",
        str(tmp_mp4),
    ]
    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    buf_sz = out_w * out_h * 3 * 16
    for cp in chunk_paths:
        p = Path(cp)
        with p.open("rb") as rfh:
            while True:
                blk = rfh.read(buf_sz)
                if not blk:
                    break
                proc.stdin.write(blk)
        p.unlink(missing_ok=True)
    proc.stdin.close()
    stderr_bytes = proc.stderr.read() if proc.stderr else b""
    rc = proc.wait()
    if rc != 0 or not tmp_mp4.is_file():
        raise RuntimeError(f"ffmpeg failed on {sid} (rc={rc}): {stderr_bytes.decode('utf-8', errors='replace')[-600:]}")
    tmp_mp4.replace(out_mp4)
    size_mb = round(out_mp4.stat().st_size / (1024 * 1024), 3)
    return {
        "sceneId": sid,
        "chapterTitle": scene_spec["chapterTitle"],
        "videoPath": f"assets/video/cutscenes/{sid}.mp4",
        "bytes": out_mp4.stat().st_size,
        "sizeMiB": size_mb,
        "fps": fps,
        "resolution": [out_w, out_h],
        "frames": total_frames,
        "uiDurationSec": scene_spec["uiDurationSec"],
        "videoDurationSec": scene_spec["videoDurationSec"],
        "beatCount": len(scene_spec["beats"]),
        "beatStartOffsetsSec": [b["startSec"] for b in scene_spec["beats"]],
        "meanLuma": round(float(np.mean(luma_samples)) if luma_samples else 0.0, 4),
        "renderSec": round(elapsed_render + (time.perf_counter() - t_enc), 2),
    }


def render_scene_video_worker(args_tuple: tuple) -> dict:
    scene_spec, out_w, out_h, fps, ssaa_scale = args_tuple
    t0 = time.perf_counter()
    bank = get_worker_bank()
    sid = scene_spec["sceneId"]

    arena_glb = bank.get_glb(scene_spec["arena"])
    arena_dcs = arena_glb.collect_drawcalls_from_worlds(
        arena_glb.bind_worlds, np.eye(4, dtype=np.float32), actor_id=1, rim_boost=0.2
    )

    total_frames = max(24, int(math.ceil(scene_spec["videoDurationSec"] * fps)))
    VIDEO_OUT_DIR.mkdir(parents=True, exist_ok=True)
    KEYFRAMES_PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    out_mp4 = VIDEO_OUT_DIR / f"{sid}.mp4"
    tmp_mp4 = VIDEO_OUT_DIR / f".{sid}.tmp.mp4"

    # Force exact IDR keyframes on every beat boundary so `video.currentTime` beat-skipping seeks in <5ms!
    beat_kf_times = [f"{b['startSec']:.3f}" for b in scene_spec["beats"] if b["startSec"] > 0.02]
    kf_arg = ",".join(beat_kf_times) if beat_kf_times else "0"

    ff_cmd = [
        FFMPEG_BIN,
        "-y",
        "-f", "rawvideo",
        "-vcodec", "rawvideo",
        "-pix_fmt", "rgb24",
        "-s", f"{out_w}x{out_h}",
        "-r", str(fps),
        "-i", "-",
        "-an",
        "-c:v", "libx264",
        "-preset", "slow",
        "-profile:v", "high",
        "-level", "4.0",
        "-pix_fmt", "yuv420p",
        "-crf", "22",
        "-maxrate", "1320k",
        "-bufsize", "2640k",
        "-g", str(fps),
        "-keyint_min", str(max(1, fps // 2)),
        "-force_key_frames", kf_arg,
        "-movflags", "+faststart",
        str(tmp_mp4),
    ]

    proc = subprocess.Popen(ff_cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin is not None

    # Pick representative hero keyframe time (climax beat midpoint, or hologram beat on 06/08C)
    beats = scene_spec["beats"]
    if sid in ("SCENE_06_ENDING_B_USURPER", "SCENE_08C_EARTH_MOON_HOLOGRAM", "SCENE_02_BLOODLINE_VOW"):
        rep_beat = beats[-1]
    elif len(beats) >= 2:
        rep_beat = beats[1]
    else:
        rep_beat = beats[0]
    rep_time = rep_beat["startSec"] + rep_beat["durationSec"] * 0.58
    rep_frame_idx = min(total_frames - 1, max(1, int(round(rep_time * fps))))
    rep_rgb: np.ndarray | None = None

    prev_frame_f32: np.ndarray | None = None
    luma_samples = []

    for fi in range(total_frames):
        t_sec = fi / float(fps)
        rgb = render_single_cinema_frame(
            bank=bank,
            scene_spec=scene_spec,
            arena_dcs=arena_dcs,
            t_sec=t_sec,
            frame_idx=fi,
            out_w=out_w,
            out_h=out_h,
            ssaa_scale=ssaa_scale,
        )
        # Subtle 180-deg cinema shutter temporal blend (0.86 current + 0.14 previous within same shot, 0 ghosting across cuts!)
        cur_f32 = rgb.astype(np.float32)
        is_cut_frame = any(abs(t_sec - b["startSec"]) < (1.1 / fps) for b in beats)
        if prev_frame_f32 is not None and not is_cut_frame:
            blended = (0.86 * cur_f32 + 0.14 * prev_frame_f32 + 0.5).astype(np.uint8)
        else:
            blended = rgb
        prev_frame_f32 = cur_f32

        if fi == rep_frame_idx:
            rep_rgb = blended.copy()
        if fi % 6 == 0:
            luma_samples.append(float(blended.mean()) / 255.0)

        proc.stdin.write(blended.tobytes())

    proc.stdin.close()
    stderr_bytes = proc.stderr.read() if proc.stderr else b""
    rc = proc.wait()
    if rc != 0 or not tmp_mp4.is_file():
        raise RuntimeError(f"ffmpeg failed on {sid} (rc={rc}): {stderr_bytes.decode('utf-8', errors='replace')[-600:]}")

    tmp_mp4.replace(out_mp4)
    if rep_rgb is not None:
        Image.fromarray(rep_rgb).save(KEYFRAMES_PREVIEW_DIR / f"{sid}.png", format="PNG")

    elapsed = round(time.perf_counter() - t0, 2)
    size_mb = round(out_mp4.stat().st_size / (1024 * 1024), 3)
    return {
        "sceneId": sid,
        "chapterTitle": scene_spec["chapterTitle"],
        "videoPath": f"assets/video/cutscenes/{sid}.mp4",
        "bytes": out_mp4.stat().st_size,
        "sizeMiB": size_mb,
        "fps": fps,
        "resolution": [out_w, out_h],
        "frames": total_frames,
        "uiDurationSec": scene_spec["uiDurationSec"],
        "videoDurationSec": scene_spec["videoDurationSec"],
        "beatCount": len(beats),
        "beatStartOffsetsSec": [b["startSec"] for b in beats],
        "meanLuma": round(float(np.mean(luma_samples)) if luma_samples else 0.0, 4),
        "renderSec": elapsed,
    }


def load_ui_font(size: int, bold: bool = False):
    candidates = (
        ["/System/Library/Fonts/Supplemental/Georgia Bold.ttf", "/System/Library/Fonts/HelveticaNeue.ttc"]
        if bold
        else ["/System/Library/Fonts/HelveticaNeue.ttc", "/System/Library/Fonts/Supplemental/Arial.ttf"]
    )
    for fp in candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


def build_showcase_6x3_sheet(results: list[dict], artifact_copy_path: Path | None = None) -> Path:
    cols, rows = 6, 3
    cw, ch = 560, 315
    header_h, footer_h = 54, 38
    sw = cols * cw
    sh = header_h + rows * ch + footer_h
    sheet = Image.new("RGB", (sw, sh), (7, 10, 16))
    draw = ImageDraw.Draw(sheet)

    f_h1 = load_ui_font(18, bold=True)
    f_h2 = load_ui_font(12, bold=False)
    f_lbl = load_ui_font(11, bold=True)
    f_sub = load_ui_font(10, bold=False)

    draw.rectangle([0, 0, sw - 1, header_h - 1], fill=(12, 18, 28), outline=(218, 175, 76), width=1)
    draw.text(
        (18, 8),
        "INFINITY BLADE v45 — PRE-RENDERED AAA CINEMA CUTSCENES SHOWCASE (ALL 18 STORY FILMS • 1280x720 H.264)",
        font=f_h1,
        fill=(248, 214, 116),
    )
    total_mib = sum(r["sizeMiB"] for r in results)
    draw.text(
        (18, 32),
        f"Multi-Camera Telephoto Close-Ups & Cranes • 3D PCF Cast Shadows & Volumetric God-Rays • Physical Bokeh DoF • Rain/Ember/QIP Particles ({total_mib:.1f} MiB total)",
        font=f_h2,
        fill=(168, 212, 242),
    )

    by_id = {r["sceneId"]: r for r in results}
    for idx, sid in enumerate(ALL_18_SCENE_IDS):
        kf_path = KEYFRAMES_PREVIEW_DIR / f"{sid}.png"
        if not kf_path.exists():
            continue
        cell = Image.open(kf_path).convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS).convert("RGBA")
        ov = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        od = ImageDraw.Draw(ov)
        meta = by_id.get(sid, {})
        short_num = sid.replace("SCENE_", "").split("_")[0]
        title_txt = f"{short_num} • {meta.get('chapterTitle', sid)}"
        tw = int(od.textbbox((0, 0), title_txt, font=f_lbl)[2]) + 18
        od.rectangle([8, 8, min(cw - 8, 8 + tw), 30], fill=(6, 10, 18, 214), outline=(218, 175, 76, 220), width=1)
        od.text((15, 12), title_txt, font=f_lbl, fill=(248, 214, 118, 255))

        dur_badge = f"{meta.get('videoDurationSec', 0):.1f}s • {meta.get('sizeMiB', 0):.2f} MiB"
        bw = int(od.textbbox((0, 0), dur_badge, font=f_sub)[2]) + 14
        od.rectangle([cw - bw - 8, ch - 26, cw - 8, ch - 6], fill=(6, 12, 20, 210), outline=(96, 218, 255, 195), width=1)
        od.text((cw - bw - 1, ch - 22), dur_badge, font=f_sub, fill=(168, 236, 255, 255))
        od.rectangle([0, 0, cw - 1, ch - 1], outline=(165, 132, 62, 215), width=1)

        col, row = idx % cols, idx // cols
        sheet.paste(Image.alpha_composite(cell, ov).convert("RGB"), (col * cw, header_h + row * ch))

    fy = header_h + rows * ch
    draw.rectangle([0, fy, sw - 1, sh - 1], fill=(10, 14, 22), outline=(165, 132, 62), width=1)
    draw.text(
        (18, fy + 11),
        "v45 CINEMA CUTSCENE SUITE | Zero Mobile WebGL VRAM Overhead • Hardware H.264 Decode • Beat-Locked IDR Keyframes • Offline PWA HTTP 206 Ready",
        font=f_h2,
        fill=(165, 228, 255),
    )

    SHOWCASE_PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(SHOWCASE_PREVIEW_OUT, format="PNG")
    if artifact_copy_path is not None:
        artifact_copy_path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SHOWCASE_PREVIEW_OUT, artifact_copy_path)
    return SHOWCASE_PREVIEW_OUT


def main() -> int:
    parser = argparse.ArgumentParser(description="Render pre-rendered AAA cinema MP4 cutscenes for Infinity Blade v45.")
    parser.add_argument("--scenes", type=str, default="", help="Comma-separated scene IDs (empty = all 18)")
    parser.add_argument("--fps", type=int, default=24)
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument("--ssaa", type=float, default=1.25)
    parser.add_argument("--workers", type=int, default=min(10, max(1, (os.cpu_count() or 8) - 4)))
    parser.add_argument("--showcase-copy", type=str, default="")
    args = parser.parse_args()

    t0 = time.perf_counter()
    catalog = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))
    all_specs = build_cinema_scene_specs(catalog["voiceLines"], catalog["cutscenes"])

    if args.scenes.strip():
        target_ids = [s.strip() for s in args.scenes.split(",") if s.strip()]
    else:
        target_ids = list(ALL_18_SCENE_IDS)

    tasks = [(all_specs[sid], args.width, args.height, args.fps, args.ssaa) for sid in target_ids]
    tasks.sort(key=lambda t: t[0]["videoDurationSec"], reverse=True)

    # Warm Numba JIT cache once in parent before forking/spawning workers so workers don't race on `.nbc` cache files!
    print(f"[forge_cinema] Warming Numba JIT kernels & preparing {len(tasks)} scene(s) across {args.workers} workers...")
    warm_bank = get_worker_bank()
    warm_spec = tasks[0][0]
    warm_arena = warm_bank.get_glb(warm_spec["arena"]).collect_drawcalls_from_worlds(
        warm_bank.get_glb(warm_spec["arena"]).bind_worlds, np.eye(4, dtype=np.float32), actor_id=1
    )
    render_single_cinema_frame(warm_bank, warm_spec, warm_arena, 0.25, 0, out_w=320, out_h=180, ssaa_scale=1.0)

    results = []
    if args.workers <= 1:
        for t in tasks:
            r = render_scene_video_worker(t)
            results.append(r)
            print(f"  [done] {r['sceneId']:<38} | {r['frames']:4d}f ({r['videoDurationSec']:5.2f}s) | {r['sizeMiB']:5.2f} MiB | luma={r['meanLuma']:.3f} | {r['renderSec']:.1f}s")
    else:
        import tempfile
        with tempfile.TemporaryDirectory(prefix="ib_cinema_raw_") as raw_tmp_dir, ProcessPoolExecutor(max_workers=args.workers) as pool:
            whole_futs = {}
            chunk_groups = {}
            chunk_futs = {}
            stripe_max = 100 if len(tasks) <= 8 else 125
            for t in tasks:
                sc_spec, ow, oh, fps_v, ssaa_v = t
                sid = sc_spec["sceneId"]
                tot_f = max(24, int(math.ceil(sc_spec["videoDurationSec"] * fps_v)))
                if tot_f > stripe_max + 40:
                    beats = sc_spec["beats"]
                    if sid in ("SCENE_06_ENDING_B_USURPER", "SCENE_08C_EARTH_MOON_HOLOGRAM", "SCENE_02_BLOODLINE_VOW"):
                        rep_b = beats[-1]
                    elif len(beats) >= 2:
                        rep_b = beats[1]
                    else:
                        rep_b = beats[0]
                    rep_f = min(tot_f - 1, max(1, int(round((rep_b["startSec"] + rep_b["durationSec"] * 0.58) * fps_v))))
                    n_chunks = max(2, math.ceil(tot_f / stripe_max))
                    c_paths = []
                    for ci in range(n_chunks):
                        fs = (tot_f * ci) // n_chunks
                        fe = (tot_f * (ci + 1)) // n_chunks
                        rp = str(Path(raw_tmp_dir) / f"{sid}_c{ci:02d}.rgb")
                        c_paths.append(rp)
                        fut = pool.submit(render_frame_range_to_raw, (sc_spec, ow, oh, fps_v, ssaa_v, fs, fe, rp, rep_f))
                        chunk_futs[fut] = (sid, ci)
                    chunk_groups[sid] = {
                        "spec": sc_spec,
                        "paths": c_paths,
                        "remaining": n_chunks,
                        "luma": [],
                        "tot_f": tot_f,
                        "t0": time.perf_counter(),
                    }
                else:
                    fut = pool.submit(render_scene_video_worker, t)
                    whole_futs[fut] = sid

            all_pending = list(whole_futs.keys()) + list(chunk_futs.keys())
            for fut in as_completed(all_pending):
                if fut in whole_futs:
                    r = fut.result()
                    results.append(r)
                    print(f"  [done] {r['sceneId']:<38} | {r['frames']:4d}f ({r['videoDurationSec']:5.2f}s) | {r['sizeMiB']:5.2f} MiB | luma={r['meanLuma']:.3f} | {r['renderSec']:.1f}s")
                else:
                    sid, _ci = chunk_futs[fut]
                    cr = fut.result()
                    grp = chunk_groups[sid]
                    grp["luma"].extend(cr["luma"])
                    grp["remaining"] -= 1
                    if grp["remaining"] == 0:
                        r = encode_raw_chunks_to_mp4(
                            grp["spec"],
                            grp["paths"],
                            args.width,
                            args.height,
                            args.fps,
                            grp["tot_f"],
                            grp["luma"],
                            time.perf_counter() - grp["t0"],
                        )
                        results.append(r)
                        print(f"  [done] {r['sceneId']:<38} | {r['frames']:4d}f ({r['videoDurationSec']:5.2f}s) | {r['sizeMiB']:5.2f} MiB | luma={r['meanLuma']:.3f} | {r['renderSec']:.1f}s")

    order_map = {sid: i for i, sid in enumerate(ALL_18_SCENE_IDS)}
    results.sort(key=lambda x: order_map.get(x["sceneId"], 999))

    if len(results) == len(ALL_18_SCENE_IDS):
        copy_target = Path(args.showcase_copy) if args.showcase_copy else None
        build_showcase_6x3_sheet(results, artifact_copy_path=copy_target)
        CINEMA_MANIFEST_REPORT.parent.mkdir(parents=True, exist_ok=True)
        total_bytes = sum(r["bytes"] for r in results)
        report = {
            "version": "v45-cinema-2.0-native-skeleton",
            "sceneCount": len(results),
            "sharedRetargetFallbackCount": 0,
            "fps": args.fps,
            "resolution": [args.width, args.height],
            "ssaaScale": args.ssaa,
            "totalBytes": total_bytes,
            "totalMiB": round(total_bytes / (1024 * 1024), 2),
            "elapsedSec": round(time.perf_counter() - t0, 2),
            "scenes": results,
        }
        CINEMA_MANIFEST_REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"[forge_cinema] ALL 18 CUTSCENES COMPLETE: {report['totalMiB']:.2f} MiB in {report['elapsedSec']:.1f}s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
