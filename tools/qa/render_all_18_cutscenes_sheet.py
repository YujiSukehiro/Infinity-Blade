#!/usr/bin/env python3
"""
Cycle 09 All-18-Cutscenes 3D Keyframe Storyboard & Stage-Prop Renderer
(`tools/qa/render_all_18_cutscenes_sheet.py`)

Renders a `6 x 3` (`18`-cell) high-definition widescreen 3D keyframe storyboard contact sheet
(`build/previews/iter09_all_18_cutscenes_sheet.png`) + JSON audit report
(`build/audits/iter_09_cutscenes_storyboard_report.json`) across ALL 18 canonical cutscenes
(`SCENE_01_PROLOGUE_INTRO` .. `SCENE_08C_EARTH_MOON_HOLOGRAM`):
  - Real 3D Citadel Arena `.glb` + Equirectangular Skybox Panorama (`ZONE_A` / `ZONE_B` / `ZONE_C` / `ZONE_D` / `ZONE_D_REBIRTH`)
  - Posed 3D Siris + Equipped Canonical Weapons/Shields/Helmets + Posed 3D Boss/Titan Actors
  - Authentic Cycle 09 3D Cutscene Stage Props:
      * `SCENE_02` / `SCENE_04*` / `SCENE_05*`: Fallen / Pedestal *Infinity Blade* (`wpn_43.glb`) gleaming in the stone floor
      * `SCENE_06`: Throne Console *Infinity Blade* + 3D Amber/Cyan Global Citadel Beacons Hologram
      * `SCENE_07A`: Ancient Obelisk (`prop_obelisk.glb`) + Plunged *Infinity Blade* (`wpn_43.glb`) + Cyan/Gold Activation Beam Column
      * `SCENE_08C`: Iconic 2010 IB1 **3D Rotating Cyan/Gold Holographic Planet Earth & Shattered Moon Projection**
        rising above `NODE_18` (`"Look at what he guards..."`)
  - Diegetic Gold-Filigree Chapter Title Plate & Pangean/English Subtitle Ribbon on every frame!
"""
from __future__ import annotations

import json
import math
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

from render_glb_preview import (
    LoadedGLBScene,
    load_scene_from_path_or_bytes,
    make_solid_tex,
    trs_to_mat4,
)
from render_scene_composite import (
    BONE_HEAD,
    BONE_SHIELD_L,
    BONE_WEAPON_R,
    ZONE_LIGHTING,
    fill_equirect_skybox,
    load_equirect_panorama_linear,
    rasterize_scene_drawcall,
    resolve_bone_node,
    transform_drawcalls,
    yaw_quat,
)

PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter09_all_18_cutscenes_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_09_cutscenes_storyboard_report.json"
ARTIFACT_COPY = Path(
    "/Users/connor/.gemini/antigravity/brain/21a39f40-62a7-40d6-9a23-8f32ea4b567a/iter09_all_18_cutscenes_sheet.png"
)

EXTENDED_ZONES = {
    **ZONE_LIGHTING,
    "ZONE_B": {
        "sun_dir": np.array([-0.32, 0.78, 0.54], dtype=np.float32),
        "sun_col": np.array([2.15, 2.18, 2.30], dtype=np.float32),
        "sky_col": np.array([0.13, 0.19, 0.27], dtype=np.float32),
        "rim_col": np.array([0.78, 0.92, 1.12], dtype=np.float32),
        "fog_col": np.array([0.14, 0.19, 0.26], dtype=np.float32),
        "fog_density": 0.0085,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.92,
    },
    "ZONE_D": {
        "sun_dir": np.array([0.22, 0.86, 0.46], dtype=np.float32),
        "sun_col": np.array([1.82, 2.05, 2.25], dtype=np.float32),
        "sky_col": np.array([0.07, 0.13, 0.20], dtype=np.float32),
        "rim_col": np.array([0.52, 0.94, 1.18], dtype=np.float32),
        "fog_col": np.array([0.05, 0.09, 0.14], dtype=np.float32),
        "fog_density": 0.0110,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.82,
    },
}


def euler_xyz_quat(rx: float, ry: float, rz: float) -> np.ndarray:
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
    # q = qy * qx * qz in [x, y, z, w]
    x = cy * sx * cz + sy * cx * sz
    y = sy * cx * cz - cy * sx * sz
    z = cy * cx * sz - sy * sx * cz
    w = cy * cx * cz + sy * sx * sz
    return np.array([x, y, z, w], dtype=np.float32)


def make_emissive_solid_material(
    albedo_rgba: tuple[float, float, float, float],
    emissive_rgb: tuple[float, float, float],
    roughness: float = 0.22,
    metallic: float = 0.15,
    double_sided: bool = True,
) -> dict:
    return {
        "albedo_tex": make_solid_tex(albedo_rgba),
        "normal_tex": make_solid_tex((0.5, 0.5, 1.0, 1.0)),
        "orm_tex": make_solid_tex((1.0, roughness, metallic, 1.0)),
        "emissive_tex": make_solid_tex((1.0, 1.0, 1.0, 1.0)),
        "base_factor": np.array(albedo_rgba, dtype=np.float32),
        "metal_factor": float(metallic),
        "rough_factor": float(roughness),
        "emissive_factor": np.array(emissive_rgb, dtype=np.float32),
        "has_orm_tex": False,
        "has_normal_tex": False,
        "double_sided": double_sided,
    }


def make_uv_sphere_drawcall(
    center: list[float],
    radius: float,
    rings: int,
    sectors: int,
    mat: dict,
    scale_xyz: tuple[float, float, float] = (1.0, 1.0, 1.0),
) -> dict:
    verts = []
    norms = []
    uvs = []
    for r in range(rings + 1):
        v = r / rings
        phi = v * math.pi
        sp, cp = math.sin(phi), math.cos(phi)
        for s in range(sectors + 1):
            u = s / sectors
            theta = u * math.pi * 2.0
            nx = sp * math.cos(theta)
            ny = cp
            nz = sp * math.sin(theta)
            verts.append([
                center[0] + nx * radius * scale_xyz[0],
                center[1] + ny * radius * scale_xyz[1],
                center[2] + nz * radius * scale_xyz[2],
            ])
            norms.append([nx, ny, nz])
            uvs.append([u, v])
    faces = []
    stride = sectors + 1
    for r in range(rings):
        for s in range(sectors):
            a = r * stride + s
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
        "rim_strength": 1.25,
    }


def make_torus_ring_drawcall(
    center: list[float],
    major_r: float,
    minor_r: float,
    tilt_x_rad: float,
    tilt_z_rad: float,
    mat: dict,
    seg_major: int = 44,
    seg_minor: int = 10,
) -> dict:
    verts = []
    norms = []
    uvs = []
    q = euler_xyz_quat(tilt_x_rad, 0.0, tilt_z_rad)
    rot_m = trs_to_mat4(np.zeros(3, dtype=np.float32), q, np.ones(3, dtype=np.float32))[:3, :3]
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
        "rim_strength": 1.15,
    }


def make_cylinder_drawcall(
    base_pos: list[float],
    radius_bottom: float,
    radius_top: float,
    height: float,
    mat: dict,
    sectors: int = 24,
) -> dict:
    verts = []
    norms = []
    uvs = []
    for ring_i, (yy, rr) in enumerate([(0.0, radius_bottom), (height, radius_top)]):
        for s in range(sectors + 1):
            u = s / sectors
            th = u * math.pi * 2.0
            nx, nz = math.cos(th), math.sin(th)
            verts.append([base_pos[0] + nx * rr, base_pos[1] + yy, base_pos[2] + nz * rr])
            norms.append([nx, 0.12, nz])
            uvs.append([u, float(ring_i)])
    faces = []
    stride = sectors + 1
    for s in range(sectors):
        a = s
        b = s + stride
        faces.append([a, b, a + 1])
        faces.append([b, b + 1, a + 1])
    # Top cap for stone pedestals
    top_center_idx = len(verts)
    verts.append([base_pos[0], base_pos[1] + height, base_pos[2]])
    norms.append([0.0, 1.0, 0.0])
    uvs.append([0.5, 0.5])
    for s in range(sectors):
        b0 = stride + s
        b1 = stride + s + 1
        faces.append([top_center_idx, b1, b0])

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
        "rim_strength": 0.9,
    }


def build_planetary_earth_moon_hologram_drawcalls(origin: list[float]) -> list[dict]:
    """Constructs 3D Cyan/Gold Holographic Planet Earth, Continental Lat/Lon Rings & Shattered Moon."""
    dcs = []
    # Tuned HDR emissive values (rasterizer scales emissive_factor by 2.5x before ACES!)
    mat_earth_core = make_emissive_solid_material(
        (0.05, 0.30, 0.56, 1.0), (0.04, 0.24, 0.44), roughness=0.28, metallic=0.20
    )
    mat_cyan_grid = make_emissive_solid_material(
        (0.18, 0.78, 0.96, 1.0), (0.14, 0.52, 0.72), roughness=0.18, metallic=0.45
    )
    mat_gold_ring = make_emissive_solid_material(
        (0.95, 0.72, 0.22, 1.0), (0.58, 0.38, 0.08), roughness=0.20, metallic=0.80
    )
    mat_moon = make_emissive_solid_material(
        (0.28, 0.68, 0.88, 1.0), (0.16, 0.42, 0.58), roughness=0.30, metallic=0.25
    )

    # 1) Holographic Planet Earth + Equatorial / Meridian Cyan & Gold Rings + Projector Stem
    dcs.append(make_uv_sphere_drawcall(origin, 0.56, 24, 34, mat_earth_core))
    dcs.append(make_torus_ring_drawcall(origin, 0.59, 0.015, 0.22, 0.10, mat_cyan_grid))
    dcs.append(make_torus_ring_drawcall(origin, 0.59, 0.014, math.pi * 0.5 + 0.18, 0.35, mat_cyan_grid))
    dcs.append(make_torus_ring_drawcall(origin, 0.59, 0.013, math.pi * 0.5 - 0.32, -0.42, mat_cyan_grid))
    dcs.append(make_torus_ring_drawcall(origin, 0.78, 0.018, 0.34, -0.18, mat_gold_ring))
    dcs.append(make_torus_ring_drawcall(origin, 1.12, 0.013, 0.18, 0.08, mat_gold_ring))
    dcs.append(make_cylinder_drawcall([origin[0], 0.92, origin[2]], 0.07, 0.26, max(0.25, origin[1] - 1.25), mat_cyan_grid, 18))

    # 2) Fractured Moon + 9 Shattered Lunar Debris Shards clearly separated to upper-right of Earth
    moon_c = [origin[0] + 0.96, origin[1] + 0.30, origin[2] + 0.12]
    dcs.append(make_uv_sphere_drawcall(moon_c, 0.21, 16, 22, mat_moon, scale_xyz=(0.90, 1.0, 0.85)))
    for i in range(9):
        ang = (i / 9.0) * math.pi * 2.0
        dist = 0.24 + (i % 3) * 0.085
        shard_pos = [
            moon_c[0] + 0.15 + math.cos(ang) * dist,
            moon_c[1] + ((i % 4) - 1.5) * 0.07,
            moon_c[2] + math.sin(ang) * dist * 0.75,
        ]
        r_sh = 0.040 + (i % 3) * 0.015
        dcs.append(make_uv_sphere_drawcall(shard_pos, r_sh, 6, 8, mat_cyan_grid if i % 2 == 0 else mat_gold_ring, scale_xyz=(1.35, 0.72, 0.88)))
    return dcs


def build_citadel_beacons_hologram_drawcalls(origin: list[float]) -> list[dict]:
    """Constructs Ending B's Global Deathless Citadel Beacons Hologram."""
    dcs = []
    mat_globe = make_emissive_solid_material(
        (0.06, 0.32, 0.58, 1.0), (0.05, 0.24, 0.44), roughness=0.26, metallic=0.25
    )
    mat_cyan_lat = make_emissive_solid_material(
        (0.20, 0.78, 0.96, 1.0), (0.14, 0.48, 0.68), roughness=0.18, metallic=0.45
    )
    mat_beacon = make_emissive_solid_material(
        (1.0, 0.50, 0.14, 1.0), (0.72, 0.28, 0.06), roughness=0.16, metallic=0.65
    )
    dcs.append(make_uv_sphere_drawcall(origin, 0.56, 22, 30, mat_globe))
    dcs.append(make_torus_ring_drawcall(origin, 0.59, 0.013, 0.20, 0.10, mat_cyan_lat))
    dcs.append(make_torus_ring_drawcall(origin, 0.74, 0.016, 0.28, -0.16, mat_beacon))
    for b in range(8):
        ang = b * (math.pi * 0.25) + 0.35
        lat = ((b % 3) - 1) * 0.46
        bx = origin[0] + math.cos(lat) * math.cos(ang) * 0.60
        by = origin[1] + math.sin(lat) * 0.60
        bz = origin[2] + math.cos(lat) * math.sin(ang) * 0.60
        dcs.append(make_uv_sphere_drawcall([bx, by, bz], 0.062, 8, 10, mat_beacon))
    return dcs


def build_obelisk_beam_drawcalls(base_pos: list[float]) -> list[dict]:
    """Constructs NODE_14A's Glowing Cyan/Gold Infinity Blade Obelisk Activation Beam & 3 Soul Cell Veins."""
    mat_core = make_emissive_solid_material(
        (0.22, 0.85, 1.0, 1.0), (0.20, 0.62, 0.82), roughness=0.14, metallic=0.35
    )
    mat_gold = make_emissive_solid_material(
        (0.96, 0.76, 0.26, 1.0), (0.58, 0.40, 0.10), roughness=0.18, metallic=0.80
    )
    dcs = [
        make_cylinder_drawcall([base_pos[0], base_pos[1] + 1.05, base_pos[2]], 0.085, 0.055, 3.60, mat_core, 20),
        make_torus_ring_drawcall([base_pos[0], base_pos[1] + 1.12, base_pos[2]], 0.38, 0.020, 0.0, 0.0, mat_gold),
        make_torus_ring_drawcall([base_pos[0], base_pos[1] + 1.92, base_pos[2]], 0.28, 0.015, 0.08, -0.08, mat_core),
        make_torus_ring_drawcall([base_pos[0], 0.25, base_pos[2]], 0.84, 0.022, 0.0, 0.0, mat_core),
    ]
    return dcs


SCENE_STORYBOARD_TABLE = [
    {
        "sceneId": "SCENE_01_PROLOGUE_INTRO",
        "shortCode": "01A • PROLOGUE",
        "chapterTitle": "PROLOGUE • THE SACRIFICE",
        "chapterSubtitle": "THE DARK CITADEL — 20 YEARS EARLIER",
        "subtitle": '"Dei Rex! Tua tirania finire hodie!" — Ancestor challenges Raidriar',
        "arena": "assets/models/arenas/node_00_prologue_throne.glb",
        "zone": "ZONE_C",
        "eye": [-1.25, 1.42, 3.35],
        "lookAt": [0.0, 1.42, -1.35],
        "fov": 44.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [-0.38, 0.0, 1.35], "anim": "Draw_Unsheathe", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.18, 0.0, -1.65], "scale": 1.08, "anim": "skill_sovereign_wrath", "t": 0.45},
        "props": [],
    },
    {
        "sceneId": "SCENE_01_EXECUTION",
        "shortCode": "01B • EXECUTION",
        "chapterTitle": "THE FALL OF AUSAR",
        "chapterSubtitle": "TEMPERING OF THE INFINITY BLADE",
        "subtitle": '"Sacra... nondum..." — Raidriar claims the Sacrifice',
        "arena": "assets/models/arenas/node_00_prologue_throne.glb",
        "zone": "ZONE_C",
        "eye": [1.45, 1.32, 1.15],
        "lookAt": [0.0, 1.18, -0.35],
        "fov": 40.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [0.0, 0.0, 0.42], "anim": "Death_Collapse", "t": 0.55},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.0, 0.0, -0.95], "scale": 1.08, "anim": "Stab_Thrust", "t": 0.42},
        "props": [],
    },
    {
        "sceneId": "SCENE_02_BLOODLINE_VOW",
        "shortCode": "02 • BLOODLINE VOW",
        "chapterTitle": "THE BLOODLINE AWAKENS",
        "chapterSubtitle": "OUTER APPROACH OF LANTIMOR",
        "subtitle": '"Padre, vego vonzé." — "Father, I will avenge you."',
        "arena": "assets/models/arenas/node_01_river_bridge.glb",
        "zone": "ZONE_A",
        "eye": [-1.05, 1.38, -0.85],
        "lookAt": [0.08, 1.25, 1.45],
        "fov": 43.0,
        "siris": {"body": "siris_arm_01", "helm": "hlm_01", "wpn": "wpn_01", "shd": "shd_01", "pos": [-0.12, 0.0, 1.75], "face": [0.15, 0.0, -1.5], "anim": "skill_sovereign_wrath", "t": 0.48},
        "titan": None,
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.36, 0.96, 0.68], "euler": [math.pi, 0.35, 0.06], "pedestalH": 0.22}],
    },
    {
        "sceneId": "SCENE_03_PLAYER_DEATH_MIDCASTLE",
        "shortCode": "03 • FALLEN SCION",
        "chapterTitle": "A BLOODLINE BROKEN",
        "chapterSubtitle": "THE DARK CITADEL CLAIMS ANOTHER",
        "subtitle": '"Your blood will stain these stones." — Generational Cycle Continues',
        "arena": "assets/models/arenas/node_02_drawbridge_tree.glb",
        "zone": "ZONE_A",
        "eye": [1.55, 1.24, 1.25],
        "lookAt": [0.0, 1.08, -0.15],
        "fov": 42.0,
        "siris": {"body": "siris_arm_02", "helm": "hlm_03", "wpn": "wpn_04", "shd": "shd_02", "pos": [0.0, 0.0, 0.55], "anim": "Death_Collapse", "t": 0.62},
        "titan": {"body": "titan_15", "wpn": "wpn_15", "shd": "shd_05", "off": None, "pos": [0.0, 0.0, -0.95], "scale": 1.26, "anim": "Combo_Finish_Heavy", "t": 0.45},
        "props": [],
    },
    {
        "sceneId": "SCENE_04A_THRONE_CONFRONTATION_FIRST",
        "shortCode": "04A • THRONE FIRST",
        "chapterTitle": "THE THRONE OF THE GOD KING",
        "chapterSubtitle": "HIGH SANCTUARY OF RAIDRIAR",
        "subtitle": '"So, the cycle continues... yet you remain mortal."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-1.22, 1.36, 2.85],
        "lookAt": [0.05, 1.28, -1.05],
        "fov": 44.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.42, 0.0, 1.25], "anim": "idle_marshal_stand", "t": 0.25},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.22, 0.0, -1.65], "scale": 1.08, "anim": "skill_sovereign_wrath", "t": 0.45},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.05, 0.96, -0.22], "euler": [math.pi, 0.12, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_04B_THRONE_CONFRONTATION_REBORN",
        "shortCode": "04B • RAIDRIAR REBORN",
        "chapterTitle": "THE DEATHLESS SOVEREIGN",
        "chapterSubtitle": "APEX SANCTUARY — RAIDRIAR REBORN",
        "subtitle": '"Foolish mortal. Death cannot hold me! Return what belongs to me!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [1.18, 1.38, 2.35],
        "lookAt": [-0.05, 1.32, -0.95],
        "fov": 42.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_43", "shd": "shd_18", "pos": [0.35, 0.0, 0.95], "anim": "Stepback_Retreat", "t": 0.35},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.15, 0.0, -1.35], "scale": 1.08, "anim": "Equip_Weapon_Flourish", "t": 0.45},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.02, 0.96, -0.18], "euler": [math.pi, -0.24, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_04C_THRONE_PLAYER_DEFEAT",
        "shortCode": "04C • THRONE DEFEAT",
        "chapterTitle": "THE CYCLE ENDURES",
        "chapterSubtitle": "JUDGMENT OF THE GOD KING",
        "subtitle": '"The same end as your ancestors. Perhaps the next generation..."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-1.25, 1.24, 1.65],
        "lookAt": [0.05, 1.18, -0.55],
        "fov": 41.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.15, 0.0, 0.45], "anim": "Death_Collapse", "t": 0.65},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.12, 0.0, -1.05], "scale": 1.08, "anim": "talk_explain", "t": 0.40},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.34, 0.92, -0.15], "euler": [math.pi - 0.12, 0.35, 0.06], "pedestalH": 0.18}],
    },
    {
        "sceneId": "SCENE_05_JOIN_ME_DISARM_PROMPT",
        "shortCode": "05 • JOIN ME CHOICE",
        "chapterTitle": "THE SOVEREIGN'S GAMBIT",
        "chapterSubtitle": "A CHOICE OF KNEELING OR VENGEANCE",
        "subtitle": '"Wait! You have proven your worth. Join me — serve at my side!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-1.15, 1.38, 2.25],
        "lookAt": [0.12, 1.12, -0.55],
        "fov": 43.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": None, "shd": "shd_09", "pos": [-0.28, 0.0, 0.95], "anim": "Dizzy_Stun_Open", "t": 0.35},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.05, 0.0, -1.25], "scale": 1.08, "anim": "talk_explain", "t": 0.35},
        "props": [{"kind": "FALLEN_BLADE", "pos": [0.38, 0.12, 0.18], "euler": [math.pi * 0.47, 0.58, 0.18]}],
    },
    {
        "sceneId": "SCENE_05A_ENDING_A_COMPLIANCE",
        "shortCode": "05A • ENDING A",
        "chapterTitle": "ENDING A • CHAMPION OF THE THRONE",
        "chapterSubtitle": "SERVANT OF THE DEATHLESS",
        "subtitle": '"There are things out there... worse than me. I need a strong champion."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [1.18, 1.36, 2.05],
        "lookAt": [0.0, 1.28, -0.75],
        "fov": 42.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [0.28, 0.0, 0.35], "anim": "talk_nod_listen", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.15, 0.0, -1.05], "scale": 1.08, "anim": "idle_marshal_stand", "t": 0.30},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.36, 0.96, -0.25], "euler": [math.pi, -0.30, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_05B_REFUSE_JOIN_PHASE_2",
        "shortCode": "05B • DEFIANCE",
        "chapterTitle": "DEFIANCE OF THE SACRIFICE",
        "chapterSubtitle": "WRATH OF THE GOD KING",
        "subtitle": '"Never! I will only see you dead!" — "Then die like all the rest!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-1.08, 1.26, 2.05],
        "lookAt": [0.05, 1.28, -0.65],
        "fov": 41.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.22, 0.0, 0.78], "anim": "Equip_Weapon_Flourish", "t": 0.40},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.12, 0.0, -1.15], "scale": 1.08, "anim": "GodKing_Infinity_Flurry", "t": 0.35},
        "props": [{"kind": "FALLEN_BLADE", "pos": [0.32, 0.12, 0.08], "euler": [math.pi * 0.44, 0.42, 0.16]}],
    },
    {
        "sceneId": "SCENE_06_ENDING_B_USURPER",
        "shortCode": "06 • ENDING B",
        "chapterTitle": "ENDING B • THE USURPER",
        "chapterSubtitle": "GLOBAL CITADEL BEACONS AWAKENED",
        "subtitle": '"To the victor go the spoils. We will meet again."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-1.15, 1.62, 2.85],
        "lookAt": [0.0, 1.68, -1.35],
        "fov": 46.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_43", "shd": "shd_09", "pos": [-0.38, 0.0, 0.65], "anim": "skill_sovereign_wrath", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": None, "shd": "shd_12", "off": None, "pos": [0.55, 0.0, -0.95], "scale": 1.08, "anim": "Death_Collapse", "t": 0.70},
        "props": [
            {"kind": "PEDESTAL_BLADE", "pos": [0.0, 1.02, -1.45], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.30},
            {"kind": "BEACONS_HOLOGRAM", "pos": [0.0, 2.08, -1.45]},
        ],
    },
    {
        "sceneId": "SCENE_07A_OBELISK_ACTIVATE",
        "shortCode": "07A • OBELISK SEAL",
        "chapterTitle": "THE SUBTERRANEAN SEAL",
        "chapterSubtitle": "DUNGEON OF LANTIMOR — THE DEATHLESS KINGS",
        "subtitle": "Siris plunges The Infinity Blade into the Obelisk — 3 Soul Cells Unsealed",
        "arena": "assets/models/arenas/node_14a_obelisk_rotunda.glb",
        "zone": "ZONE_D",
        "eye": [1.42, 1.56, 1.65],
        "lookAt": [0.0, 1.48, -1.45],
        "fov": 46.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.42, 0.22, -0.35], "face": [0.0, 0.22, -1.50], "anim": "Magic_Cast_Rune", "t": 0.42},
        "titan": None,
        "props": [
            {"kind": "OBELISK_PROP", "pos": [0.0, 0.22, -1.50]},
            {"kind": "PEDESTAL_BLADE", "pos": [0.0, 1.48, -1.50], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.0},
            {"kind": "OBELISK_BEAM", "pos": [0.0, 0.22, -1.50]},
        ],
    },
    {
        "sceneId": "SCENE_07B_KUERO_INTRO",
        "shortCode": "07B • SOUL CELL I",
        "chapterTitle": "SOUL CELL I • KUERO",
        "chapterSubtitle": "SILENT BLADE OF LANTIMOR",
        "subtitle": '"Libertas... per sanguinem!" — Kuero shatters his QIP seal',
        "arena": "assets/models/arenas/node_15_soul_cell_kuero.glb",
        "zone": "ZONE_D",
        "eye": [-1.12, 1.36, 2.05],
        "lookAt": [0.05, 1.38, -1.05],
        "fov": 42.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.32, 0.0, 0.85], "anim": "Draw_Unsheathe", "t": 0.45},
        "titan": {"body": "titan_21", "wpn": "wpn_36", "shd": None, "off": "wpn_36", "pos": [0.12, 0.0, -1.25], "scale": 1.06, "anim": "Intro_Taunt", "t": 0.38},
        "props": [],
    },
    {
        "sceneId": "SCENE_07C_GORTOEL_INTRO",
        "shortCode": "07C • SOUL CELL II",
        "chapterTitle": "SOUL CELL II • GORTOEL",
        "chapterSubtitle": "THE FERAL DEATHLESS COLOSSUS",
        "subtitle": '"Groaaargh mor-talis!" — Gortoel snaps his containment chains',
        "arena": "assets/models/arenas/node_16_soul_cell_gortoel.glb",
        "zone": "ZONE_D",
        "eye": [1.28, 1.08, 2.35],
        "lookAt": [-0.05, 1.85, -1.55],
        "fov": 47.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.35, 0.0, 0.95], "anim": "Equip_Shield_Brace", "t": 0.42},
        "titan": {"body": "titan_25", "wpn": "wpn_48", "shd": None, "off": None, "pos": [-0.10, 0.0, -1.65], "scale": 1.82, "anim": "Giant_Bear_Grab", "t": 0.42},
        "props": [],
    },
    {
        "sceneId": "SCENE_07D_EALOSEUM",
        "shortCode": "07D • SOUL CELL III",
        "chapterTitle": "SOUL CELL III • EALOSEUM",
        "chapterSubtitle": "ANCIENT MONARCH OF THE QIP PRISON",
        "subtitle": '"I see you are merely a puppet. Time for one of us to truly die."',
        "arena": "assets/models/arenas/node_17_soul_cell_ealoseum.glb",
        "zone": "ZONE_D",
        "eye": [-1.14, 1.34, 2.05],
        "lookAt": [0.06, 1.44, -1.15],
        "fov": 42.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.30, 0.0, 0.85], "anim": "talk_emphatic", "t": 0.40},
        "titan": {"body": "titan_18", "wpn": "wpn_44", "shd": None, "off": "wpn_39", "pos": [0.12, 0.0, -1.32], "scale": 1.12, "anim": "skill_sovereign_wrath", "t": 0.45},
        "props": [],
    },
    {
        "sceneId": "SCENE_08A_ZEROMECH_INTRO",
        "shortCode": "08A • ZERO MECH",
        "chapterTitle": "THE REBIRTH CHAMBER",
        "chapterSubtitle": "GUARDIAN CHASSIS — SYSTEMA ZERO",
        "subtitle": '"Systema Zero activum. Exterminare." — Guardian Chassis Online',
        "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
        "zone": "ZONE_D_REBIRTH",
        "eye": [-1.42, 1.14, 2.55],
        "lookAt": [0.05, 1.98, -1.55],
        "fov": 48.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.38, 0.0, 1.05], "anim": "Idle_Combat", "t": 0.25},
        "titan": {"body": "titan_28", "wpn": "wpn_53", "shd": "shd_28", "off": None, "pos": [0.12, 0.0, -1.65], "scale": 2.10, "anim": "Mech_Turret_Spin", "t": 0.35},
        "props": [],
    },
    {
        "sceneId": "SCENE_08B_ARCHARIN_REVEAL",
        "shortCode": "08B • ARCHARIN",
        "chapterTitle": "BLOOD OF THE ANCESTOR",
        "chapterSubtitle": "ARCHARIN — THE CHOSEN SACRIFICE",
        "subtitle": '"I chose to serve — to taste immortality and return the sword to our Master."',
        "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
        "zone": "ZONE_D_REBIRTH",
        "eye": [1.15, 1.38, 2.05],
        "lookAt": [-0.05, 1.42, -1.25],
        "fov": 42.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.32, 0.0, 0.85], "anim": "Equip_Weapon_Flourish", "t": 0.42},
        "titan": {"body": "titan_08", "wpn": "wpn_41", "shd": None, "off": "wpn_42", "pos": [-0.12, 0.0, -1.45], "scale": 1.06, "anim": "Dual_Cross_Scissor", "t": 0.38},
        "props": [],
    },
    {
        "sceneId": "SCENE_08C_EARTH_MOON_HOLOGRAM",
        "shortCode": "08C • TRUE AWAKENING",
        "chapterTitle": "ENDING C • AWAKENING",
        "chapterSubtitle": "PLANET EARTH & THE SHATTERED MOON",
        "subtitle": '"Look at what he guards..." — "Tell him I\'ll be waiting."',
        "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
        "zone": "ZONE_D_REBIRTH",
        "eye": [0.0, 1.54, 2.82],
        "lookAt": [0.22, 1.72, -0.65],
        "fov": 48.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.88, 0.0, 0.62], "face": [0.05, 0.0, -0.75], "anim": "idle_marshal_stand", "t": 0.30},
        "titan": {"body": "titan_08", "wpn": None, "shd": None, "off": None, "pos": [1.05, 0.0, -0.25], "scale": 1.05, "anim": "Death_Collapse", "t": 0.72},
        "props": [
            {"kind": "PEDESTAL_BLADE", "pos": [0.0, 0.92, -0.75], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.28},
            {"kind": "EARTH_MOON_HOLOGRAM", "pos": [0.0, 1.88, -0.75]},
        ],
    },
]


def load_ui_font(size: int, bold: bool = False):
    candidates = (
        [
            "/System/Library/Fonts/Supplemental/Georgia Bold.ttf",
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
        ]
        if bold
        else [
            "/System/Library/Fonts/HelveticaNeue.ttc",
            "/System/Library/Fonts/Helvetica.ttc",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
        ]
    )
    for fp in candidates:
        if Path(fp).exists():
            try:
                return ImageFont.truetype(fp, size)
            except Exception:
                pass
    return ImageFont.load_default()


FONT_TITLE = load_ui_font(12, bold=True)
FONT_SUB = load_ui_font(10, bold=False)
FONT_RIBBON = load_ui_font(11, bold=False)
FONT_HEADER_MAIN = load_ui_font(16, bold=True)
FONT_HEADER_SUB = load_ui_font(12, bold=False)


class SceneCache:
    def __init__(self) -> None:
        self.glb_scenes: dict[str, LoadedGLBScene] = {}
        self.static_dcs: dict[str, list[dict]] = {}
        self.panoramas: dict[str, np.ndarray] = {}

    def get_scene(self, rel_path: str) -> LoadedGLBScene:
        if rel_path not in self.glb_scenes:
            self.glb_scenes[rel_path] = load_scene_from_path_or_bytes(WORKSPACE / "public" / rel_path)
        return self.glb_scenes[rel_path]

    def get_static_drawcalls(self, rel_path: str) -> list[dict]:
        if rel_path not in self.static_dcs:
            sc = self.get_scene(rel_path)
            raw, _, _ = sc.collect_posed_drawcalls(None, 0.0)
            self.static_dcs[rel_path] = raw
        return self.static_dcs[rel_path]

    def get_panorama(self, rel_path: str) -> np.ndarray:
        if rel_path not in self.panoramas:
            self.panoramas[rel_path] = load_equirect_panorama_linear(rel_path)
        return self.panoramas[rel_path]


def spawn_cached_actor(
    cache: SceneCache,
    body_rel: str,
    pos: list[float],
    face_target: list[float],
    scale: float,
    anim_name: str,
    anim_time: float,
    wpn_rel: str | None = None,
    shd_rel: str | None = None,
    off_rel: str | None = None,
    helm_rel: str | None = None,
) -> list[dict]:
    body_scene = cache.get_scene(body_rel)
    yaw = math.atan2(face_target[0] - pos[0], face_target[2] - pos[2])
    actor_mat = trs_to_mat4(
        np.array(pos, dtype=np.float32),
        yaw_quat(yaw),
        np.array([scale, scale, scale], dtype=np.float32),
    )
    body_dcs, _, _ = body_scene.collect_posed_drawcalls(anim_name, anim_time)
    node_worlds = body_scene.evaluate_world_nodes(anim_name, anim_time)
    out = transform_drawcalls(body_dcs, actor_mat, rim_strength=0.92)

    for slot_rel, bone_name, bone_idx in [
        (wpn_rel, "WeaponMountR", BONE_WEAPON_R),
        (shd_rel, "ShieldMountL", BONE_SHIELD_L),
        (off_rel, "OffhandMountL", BONE_SHIELD_L),
        (helm_rel, "HeadMount", BONE_HEAD),
    ]:
        if not slot_rel:
            continue
        eq_raw = cache.get_static_drawcalls(slot_rel)
        b_node = resolve_bone_node(body_scene, bone_name, bone_idx)
        eq_world = actor_mat @ node_worlds[b_node]
        out.extend(transform_drawcalls(eq_raw, eq_world, rim_strength=0.98))
    return out


def build_stage_prop_drawcalls(cache: SceneCache, props: list[dict]) -> list[dict]:
    out: list[dict] = []
    mat_pedestal_stone = make_emissive_solid_material(
        (0.28, 0.30, 0.34, 1.0), (0.04, 0.14, 0.22), roughness=0.55, metallic=0.25
    )
    mat_blade_aura = make_emissive_solid_material(
        (0.32, 0.92, 1.0, 1.0), (0.65, 1.35, 1.75), roughness=0.14, metallic=0.60
    )

    for p in props:
        kind = p["kind"]
        pos = p["pos"]
        if kind in ("PEDESTAL_BLADE", "FALLEN_BLADE"):
            wpn43_raw = cache.get_static_drawcalls("assets/models/equipment/wpn_43.glb")
            ex, ey, ez = p["euler"]
            mat4 = trs_to_mat4(
                np.array(pos, dtype=np.float32),
                euler_xyz_quat(ex, ey, ez),
                np.array([1.14, 1.14, 1.14], dtype=np.float32),
            )
            out.extend(transform_drawcalls(wpn43_raw, mat4, rim_strength=1.20))
            ped_h = p.get("pedestalH", 0.0)
            if ped_h > 0.01:
                out.append(make_cylinder_drawcall([pos[0], 0.0, pos[2]], 0.36, 0.28, ped_h, mat_pedestal_stone, 20))
                out.append(make_torus_ring_drawcall([pos[0], ped_h + 0.02, pos[2]], 0.30, 0.018, 0.0, 0.0, mat_blade_aura))
            else:
                out.append(make_torus_ring_drawcall([pos[0], max(0.03, pos[1] - 0.06), pos[2]], 0.34, 0.016, 0.0, 0.0, mat_blade_aura))
        elif kind == "OBELISK_PROP":
            ob_raw = cache.get_static_drawcalls("assets/models/props/prop_obelisk.glb")
            mat4 = trs_to_mat4(
                np.array(pos, dtype=np.float32),
                np.array([0.0, 0.0, 0.0, 1.0], dtype=np.float32),
                np.array([1.0, 1.0, 1.0], dtype=np.float32),
            )
            out.extend(transform_drawcalls(ob_raw, mat4, rim_strength=0.85))
        elif kind == "OBELISK_BEAM":
            out.extend(build_obelisk_beam_drawcalls(pos))
        elif kind == "EARTH_MOON_HOLOGRAM":
            out.extend(build_planetary_earth_moon_hologram_drawcalls(pos))
        elif kind == "BEACONS_HOLOGRAM":
            out.extend(build_citadel_beacons_hologram_drawcalls(pos))
    return out


def render_cutscene_cell(
    cache: SceneCache,
    spec: dict,
    cell_w: int = 480,
    cell_h: int = 270,
    ssaa: int = 2,
) -> tuple[Image.Image, dict]:
    W, H = cell_w * ssaa, cell_h * ssaa
    zl = EXTENDED_ZONES[spec["zone"]]
    pano_lin = cache.get_panorama(zl["panorama"])

    arena_raw = cache.get_static_drawcalls(spec["arena"])
    arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.10)

    s_cfg = spec["siris"]
    t_cfg = spec["titan"]
    s_pos = s_cfg["pos"]
    t_pos = t_cfg["pos"] if t_cfg else s_cfg.get("face", [0.0, 0.0, -2.0])

    siris_dcs = spawn_cached_actor(
        cache=cache,
        body_rel=f"assets/models/equipment/{s_cfg['body']}.glb",
        pos=s_pos,
        face_target=s_cfg.get("face", t_pos),
        scale=1.0,
        anim_name=s_cfg["anim"],
        anim_time=s_cfg["t"],
        wpn_rel=f"assets/models/equipment/{s_cfg['wpn']}.glb" if s_cfg.get("wpn") else None,
        shd_rel=f"assets/models/equipment/{s_cfg['shd']}.glb" if s_cfg.get("shd") else None,
        helm_rel=f"assets/models/equipment/{s_cfg['helm']}.glb" if s_cfg.get("helm") else None,
    )

    titan_dcs = []
    if t_cfg:
        titan_dcs = spawn_cached_actor(
            cache=cache,
            body_rel=f"assets/models/characters/{t_cfg['body']}.glb",
            pos=t_pos,
            face_target=s_pos,
            scale=t_cfg["scale"],
            anim_name=t_cfg["anim"],
            anim_time=t_cfg["t"],
            wpn_rel=f"assets/models/equipment/{t_cfg['wpn']}.glb" if t_cfg.get("wpn") else None,
            shd_rel=f"assets/models/equipment/{t_cfg['shd']}.glb" if t_cfg.get("shd") else None,
            off_rel=f"assets/models/equipment/{t_cfg['off']}.glb" if t_cfg.get("off") else None,
        )

    prop_dcs = build_stage_prop_drawcalls(cache, spec["props"])

    cam_pos = np.array(spec["eye"], dtype=np.float32)
    look_target = np.array(spec["lookAt"], dtype=np.float32)
    fov_scale = 1.0 / math.tan(math.radians(spec["fov"] * 0.5))

    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fill_equirect_skybox(fb_hdr, pano_lin, view_rot, fov_scale, exposure=zl["sky_exposure"])
    zbuf = np.full((H, W), np.inf, dtype=np.float32)

    foot_a = np.array(s_pos, dtype=np.float32)
    foot_b = np.array(t_pos, dtype=np.float32) if t_cfg else np.array([0.0, -999.0, 0.0], dtype=np.float32)

    for group_dcs, nclip in [(arena_dcs, 0.65), (siris_dcs, 0.12), (titan_dcs, 0.12), (prop_dcs, 0.12)]:
        for dc in group_dcs:
            v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
            m = dc["mat"]
            em_fac = m["emissive_factor"]
            em_tex = make_solid_tex((0.0, 0.0, 0.0, 1.0)) if np.all(em_fac == 0.0) else m["emissive_tex"]
            rasterize_scene_drawcall(
                fb_hdr,
                zbuf,
                v_cam,
                dc["v_world"],
                dc["n_world"],
                dc["t_world"],
                dc["uv"],
                dc["faces"],
                m["albedo_tex"],
                m["normal_tex"],
                m["orm_tex"],
                em_tex,
                pano_lin,
                m["base_factor"],
                m["metal_factor"],
                m["rough_factor"],
                em_fac,
                m["has_orm_tex"],
                m["has_normal_tex"],
                m["double_sided"],
                dc["rim_strength"],
                cam_pos,
                fov_scale,
                nclip,
                zl["sun_dir"],
                zl["sun_col"],
                zl["sky_col"],
                zl["rim_col"],
                zl["fog_col"],
                zl["fog_density"],
                foot_a,
                foot_b,
            )

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.78, fb_hdr - 0.78, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(4.5 * ssaa, 4.5 * ssaa, 0.0))
    hdr = (fb_hdr + 0.45 * bloom) * 1.08

    vy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None] - 0.5
    vx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :] - 0.5
    vign = np.clip(1.0 - (vx * vx + vy * vy) * 0.65, 0.38, 1.0)
    hdr *= vign[..., None]

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((cell_h, ssaa, cell_w, ssaa, 3)).mean(axis=(1, 3))

    mean_luma = float(srgb.mean())
    pil = Image.fromarray(np.clip(srgb * 255.0, 0, 255).astype(np.uint8)).convert("RGBA")
    overlay = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    # 1) Top-Left Gold-Filigree Chapter Title Plate
    title_str = f"{spec['shortCode']} | {spec['chapterTitle'][:36]}"
    sub_plate_str = spec["chapterSubtitle"][:44]
    plate_w = min(cell_w - 16, max(236, 22 + max(len(title_str) * 6, len(sub_plate_str) * 5)))
    draw.rectangle([8, 8, 8 + plate_w, 44], fill=(8, 12, 20, 218), outline=(218, 175, 76, 235), width=1)
    draw.line([(12, 26), (plate_w + 2, 26)], fill=(218, 175, 76, 120), width=1)
    draw.text((14, 10), title_str, font=FONT_TITLE, fill=(248, 212, 114, 255))
    draw.text((14, 28), sub_plate_str, font=FONT_SUB, fill=(182, 205, 228, 255))

    # Stage Prop Badge (top-right when active)
    if spec["props"]:
        badge_txt = spec["props"][-1]["kind"].replace("_", " ")
        bw = 16 + len(badge_txt) * 6
        draw.rectangle([cell_w - bw - 8, 8, cell_w - 8, 26], fill=(10, 28, 42, 225), outline=(72, 228, 255, 235), width=1)
        draw.text((cell_w - bw - 1, 10), badge_txt, font=FONT_SUB, fill=(135, 242, 255, 255))

    # 2) Bottom Obsidian-Gold Pangean / English Subtitle Ribbon
    sub_txt = spec["subtitle"]
    if len(sub_txt) > 74:
        sub_txt = sub_txt[:72] + "..."
    draw.rectangle([8, cell_h - 32, cell_w - 8, cell_h - 6], fill=(6, 10, 18, 228), outline=(196, 156, 68, 215), width=1)
    draw.text((16, cell_h - 25), sub_txt, font=FONT_RIBBON, fill=(245, 240, 225, 255))

    # Crisp gold cell border
    draw.rectangle([0, 0, cell_w - 1, cell_h - 1], outline=(165, 132, 62, 220), width=1)
    composed = Image.alpha_composite(pil, overlay).convert("RGB")

    telemetry = {
        "sceneId": spec["sceneId"],
        "shortCode": spec["shortCode"],
        "chapterTitle": spec["chapterTitle"],
        "arena": spec["arena"],
        "zone": spec["zone"],
        "propKinds": [p["kind"] for p in spec["props"]],
        "meanLuminance": round(mean_luma, 4),
    }
    return composed, telemetry


def main() -> None:
    t0 = time.perf_counter()
    cache = SceneCache()

    cols, rows = 6, 3
    cell_w, cell_h = 480, 270
    pad = 8
    header_h = 54
    sheet_w = cols * cell_w + (cols + 1) * pad
    sheet_h = header_h + rows * cell_h + (rows + 1) * pad

    sheet = Image.new("RGB", (sheet_w, sheet_h), (9, 13, 20))
    sdraw = ImageDraw.Draw(sheet)
    sdraw.rectangle([0, 0, sheet_w - 1, header_h - 2], fill=(14, 20, 32), outline=(214, 172, 74), width=1)
    sdraw.text(
        (20, 9),
        "INFINITY BLADE (2010, v1.0–v1.4) — ALL 18 REAL-TIME 3D CUTSCENES STORYBOARD & STAGE PROPS (6 × 3 MATRIX)",
        font=FONT_HEADER_MAIN,
        fill=(248, 212, 112),
    )
    sdraw.text(
        (20, 31),
        "Cycle 09 QA: Real 3D Arenas + Skyboxes + Posed Actors + wpn_43 Pedestal/Fallen Blade + NODE_14A Obelisk Beam + NODE_18 Earth & Shattered Moon Hologram",
        font=FONT_HEADER_SUB,
        fill=(168, 206, 236),
    )

    reports = []
    for idx, spec in enumerate(SCENE_STORYBOARD_TABLE):
        c_t0 = time.perf_counter()
        cell_img, rep = render_cutscene_cell(cache, spec, cell_w=cell_w, cell_h=cell_h, ssaa=2)
        col = idx % cols
        row = idx // cols
        x = pad + col * (cell_w + pad)
        y = header_h + pad + row * (cell_h + pad)
        sheet.paste(cell_img, (x, y))
        rep["renderSec"] = round(time.perf_counter() - c_t0, 2)
        reports.append(rep)
        print(
            f"[cutscene_sheet] ({idx + 1:02d}/18) {spec['sceneId']:<38} | props={rep['propKinds']} | luma={rep['meanLuminance']:.3f} | {rep['renderSec']:.2f}s"
        )

    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(PREVIEW_OUT, format="PNG")
    if ARTIFACT_COPY.parent.exists():
        shutil.copy2(PREVIEW_OUT, ARTIFACT_COPY)

    total_sec = round(time.perf_counter() - t0, 2)
    summary = {
        "cycle": "iter-09",
        "grid": "6x3",
        "totalCutscenesRendered": len(reports),
        "sheetResolution": [sheet_w, sheet_h],
        "cellResolution": [cell_w, cell_h],
        "ssaa": 2,
        "totalRenderSec": total_sec,
        "scenes": reports,
    }
    REPORT_OUT.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"[cutscene_sheet] DONE -> {PREVIEW_OUT} ({sheet_w}x{sheet_h}) in {total_sec:.2f}s")


if __name__ == "__main__":
    main()
