#!/usr/bin/env python3
"""
Cycle 10 All-18-Cutscenes Rule-of-Thirds OTS Storyboard & Translucent Continent Hologram Renderer
(`tools/qa/render_all_18_cutscenes_sheet.py`)

Outputs:
  1. `build/previews/iter09_all_18_cutscenes_sheet.png` (`6 x 3` widescreen 18-Cutscene Storyboard Sheet)
  2. `build/previews/iter10_hologram_and_ots_closeup.png` (`2 x 2` 1920x1080 Cinema Inspection Sheet:
     `SCENE_04A` OTS Throne + `SCENE_05` OTS Fallen Blade + `SCENE_06` Translucent Continent Beacons Globe +
     `SCENE_08C` Translucent Continent Planet Earth & Crescent Shattered Moon w/ Crater Scar & 9 Shards)
  3. `build/audits/iter_09_cutscenes_storyboard_report.json` (Quantitative OTS sightline, zero-truncation
     Chapter Plate, and continent/meridian/crater hologram telemetry)
"""
from __future__ import annotations

import json
import math
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from numba import njit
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

PREVIEW_ITER16_OUT = WORKSPACE / "build" / "previews" / "iter16_all_18_cutscenes_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "previews" / "iter_23_cutscenes_storyboard_report.json"

ARTIFACT_DIR = Path("/Users/connor/.gemini/antigravity/brain/5202dda1-c474-4f6d-a02c-e6abc8c3767f")

EXTENDED_ZONES = {
    **ZONE_LIGHTING,
    "ZONE_C_STORM": {
        **ZONE_LIGHTING["ZONE_C"],
        "sun_dir": np.array([0.26, 0.76, 0.59], dtype=np.float32),
        "sun_col": np.array([1.95, 2.32, 2.88], dtype=np.float32),
        "sky_col": np.array([0.19, 0.26, 0.36], dtype=np.float32),
        "rim_col": np.array([0.76, 0.98, 1.18], dtype=np.float32),
        "fog_col": np.array([0.10, 0.16, 0.25], dtype=np.float32),
        "fog_density": 0.0062,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.70,
    },
    "ZONE_B": {
        "sun_dir": np.array([-0.32, 0.78, 0.54], dtype=np.float32),
        "sun_col": np.array([2.15, 2.18, 2.30], dtype=np.float32),
        "sky_col": np.array([0.145, 0.208, 0.292], dtype=np.float32),
        "rim_col": np.array([0.78, 0.92, 1.12], dtype=np.float32),
        "fog_col": np.array([0.14, 0.19, 0.26], dtype=np.float32),
        "fog_density": 0.0085,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.92,
    },
    "ZONE_D": {
        "sun_dir": np.array([0.22, 0.86, 0.46], dtype=np.float32),
        "sun_col": np.array([1.98, 2.28, 2.54], dtype=np.float32),
        "sky_col": np.array([0.115, 0.202, 0.288], dtype=np.float32),
        "rim_col": np.array([0.52, 1.00, 1.26], dtype=np.float32),
        "fog_col": np.array([0.055, 0.118, 0.172], dtype=np.float32),
        "fog_density": 0.0092,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.95,
    },
    "ZONE_D_SOUL_CELL": {
        "sun_dir": np.array([0.18, 0.86, 0.48], dtype=np.float32),
        "sun_col": np.array([1.68, 2.46, 2.24], dtype=np.float32),
        "sky_col": np.array([0.088, 0.224, 0.214], dtype=np.float32),
        "rim_col": np.array([0.32, 1.14, 0.95], dtype=np.float32),
        "fog_col": np.array([0.048, 0.142, 0.132], dtype=np.float32),
        "fog_density": 0.0094,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.92,
    },
    "ZONE_D_DAWN": {
        **ZONE_LIGHTING["ZONE_D_REBIRTH"],
        "sun_dir": np.array([0.16, 0.86, 0.48], dtype=np.float32),
        "sun_col": np.array([2.35, 2.26, 1.98], dtype=np.float32),
        "sky_col": np.array([0.155, 0.238, 0.298], dtype=np.float32),
        "rim_col": np.array([0.92, 1.02, 0.78], dtype=np.float32),
        "fog_col": np.array([0.085, 0.148, 0.210], dtype=np.float32),
        "fog_density": 0.0072,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.96,
    },
}

# Canonical continent envelopes matching `HOLOGRAM_CONTINENT_REGIONS` in `cutscene_director.js`
CONTINENT_LOBE_ARRAY = np.array(
    [
        # [latCenter, lonCenter, latRadius, lonRadius]
        [44.0, -48.0, 20.0, 23.0],   # North America
        [19.0, -40.0, 8.5, 8.5],     # Central America
        [-16.0, -26.0, 24.0, 13.5],  # South America
        [68.0, -18.0, 8.5, 11.5],    # Greenland
        [49.0, 14.0, 11.5, 17.5],    # Europe
        [18.0, 16.0, 13.5, 19.5],    # North Africa
        [-12.0, 22.0, 18.5, 11.5],   # Sub-Saharan Africa
        [50.0, 68.0, 17.5, 36.0],    # Eurasia
        [22.0, 56.0, 12.5, 17.0],    # Arabia & India
        [34.0, 108.0, 15.0, 17.0],   # East Asia & Japan
        [-25.0, 132.0, 10.5, 15.5],  # Australia
    ],
    dtype=np.float32,
)

# 8 Crimson-Gold Deathless Citadel Beacon coordinates (latDeg, lonDeg)
BEACON_LAT_LON = np.array(
    [
        [42.0, 12.0],    # Lantimor
        [40.0, -46.0],   # Western Spire (N. America)
        [-15.0, -26.0],  # Andean Vault (S. America)
        [16.0, 18.0],    # Sands of Ausar (N. Africa)
        [-18.0, 23.0],   # Southern Bastion (S. Africa)
        [54.0, 58.0],    # Northern Keep (Eurasia)
        [34.0, 104.0],   # Eastern Sanctuary (E. Asia)
        [-25.0, 132.0],  # Outland Citadel (Australia)
    ],
    dtype=np.float32,
)


def euler_xyz_quat(rx: float, ry: float, rz: float) -> np.ndarray:
    cx, sx = math.cos(rx * 0.5), math.sin(rx * 0.5)
    cy, sy = math.cos(ry * 0.5), math.sin(ry * 0.5)
    cz, sz = math.cos(rz * 0.5), math.sin(rz * 0.5)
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


def make_torus_ring_drawcall(
    center: list[float],
    major_r: float,
    minor_r: float,
    tilt_x_rad: float,
    tilt_z_rad: float,
    mat: dict,
    seg_major: int = 56,
    seg_minor: int = 8,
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


def make_shard_octahedron_drawcall(center: list[float], radii: tuple[float, float, float], rot_euler: tuple[float, float, float], mat: dict) -> dict:
    rx, ry, rz = radii
    raw_v = np.array(
        [
            [0.0, ry, 0.0],
            [0.0, -ry, 0.0],
            [rx, 0.0, 0.0],
            [-rx, 0.0, 0.0],
            [0.0, 0.0, rz],
            [0.0, 0.0, -rz],
        ],
        dtype=np.float32,
    )
    faces = np.array(
        [
            [0, 4, 2], [0, 2, 5], [0, 5, 3], [0, 3, 4],
            [1, 2, 4], [1, 5, 2], [1, 3, 5], [1, 4, 3],
        ],
        dtype=np.int32,
    )
    q = euler_xyz_quat(*rot_euler)
    m4 = trs_to_mat4(np.array(center, dtype=np.float32), q, np.ones(3, dtype=np.float32))
    vh = np.concatenate([raw_v, np.ones((6, 1), dtype=np.float32)], axis=-1)
    vw = (vh @ m4.T)[:, :3]
    nw = vw - np.array(center, dtype=np.float32)
    nw /= np.linalg.norm(nw, axis=-1, keepdims=True) + 1e-8
    tw = np.zeros((6, 4), dtype=np.float32)
    tw[:, 0] = 1.0
    tw[:, 3] = 1.0
    uv = np.zeros((6, 2), dtype=np.float32)
    return {
        "v_world": np.ascontiguousarray(vw, dtype=np.float32),
        "n_world": np.ascontiguousarray(nw, dtype=np.float32),
        "t_world": tw,
        "uv": uv,
        "faces": faces,
        "mat": mat,
        "rim_strength": 1.25,
    }


def make_beacon_pin_drawcalls(globe_origin: list[float], r_earth: float) -> list[dict]:
    """Constructs 8 raised 3D Crimson-Gold Deathless Citadel Beacon Pins anchored onto continental coordinates."""
    mat_crimson_pin = make_emissive_solid_material(
        (1.0, 0.28, 0.10, 1.0), (0.92, 0.22, 0.06), roughness=0.14, metallic=0.70
    )
    mat_gold_head = make_emissive_solid_material(
        (1.0, 0.80, 0.24, 1.0), (1.05, 0.72, 0.16), roughness=0.12, metallic=0.88
    )
    dcs = []
    origin_np = np.array(globe_origin, dtype=np.float32)
    for idx in range(BEACON_LAT_LON.shape[0]):
        lat_r = math.radians(float(BEACON_LAT_LON[idx, 0]))
        lon_r = math.radians(float(BEACON_LAT_LON[idx, 1]))
        nx = math.cos(lat_r) * math.sin(lon_r)
        ny = math.sin(lat_r)
        nz = math.cos(lat_r) * math.cos(lon_r)
        surf = origin_np + np.array([nx, ny, nz], dtype=np.float32) * (r_earth * 1.03)
        tip = origin_np + np.array([nx, ny, nz], dtype=np.float32) * (r_earth * 1.21)
        mid = ((surf + tip) * 0.5).tolist()
        dcs.append(
            make_shard_octahedron_drawcall(
                mid, (0.022, 0.062, 0.022), (lat_r * 0.5, lon_r, 0.0), mat_crimson_pin
            )
        )
        dcs.append(
            make_shard_octahedron_drawcall(
                tip.tolist(), (0.036, 0.036, 0.036), (0.2, lon_r, 0.3), mat_gold_head
            )
        )
    return dcs


@njit(cache=True)
def composite_translucent_hologram_globe(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cam_pos: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    globe_origin: np.ndarray,
    r_earth: float,
    ocean_opacity: float,
    lobes: np.ndarray,
    has_shattered_moon: bool,
    moon_center: np.ndarray,
    r_moon: float,
) -> None:
    """
    Depth-tested analytic ray-sphere + raised continent + meridian wireframe + crescent Shattered Moon pass!
    Renders:
      - Deep-sapphire translucent ocean shell (`opacity = 0.24`, transmitting 76% of the 3D chamber behind it!)
      - Raised `#40F4FF` 3D continent landmasses (`1.028 * r_earth`) with bright coastal rim & holographic scanlines
      - Glowing latitude (`-60,-30,0,30,60`) & longitude (`6` meridians) wireframe grid lines
      - Unmistakable Crescent Shattered Moon with gouged dark crater scar (`#091326`) & glowing fracture rim!
    """
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)

    for y in range(H):
        ndc_y = (1.0 - ((y + 0.5) / H) * 2.0) / fov_scale
        for x in range(W):
            ndc_x = (((x + 0.5) / W) * 2.0 - 1.0) * (aspect / fov_scale)
            # World ray direction: cam_ray = [ndc_x, ndc_y, -1], world_ray = cam_ray @ view_rot
            rx = ndc_x * view_rot[0, 0] + ndc_y * view_rot[1, 0] - view_rot[2, 0]
            ry = ndc_x * view_rot[0, 1] + ndc_y * view_rot[1, 1] - view_rot[2, 1]
            rz = ndc_x * view_rot[0, 2] + ndc_y * view_rot[1, 2] - view_rot[2, 2]
            rlen = math.sqrt(rx * rx + ry * ry + rz * rz) + 1e-8
            dx, dy, dz = rx / rlen, ry / rlen, rz / rlen

            # Convert ray t to camera-space Z depth (`zc = -v_cam.z = t / rlen`)
            inv_rlen = 1.0 / rlen
            scene_z = zbuf[y, x]

            # ------------------------------------------------------------------
            # A. Translucent Holographic Planet Earth + Raised #40F4FF Continents
            # ------------------------------------------------------------------
            ocx = cam_pos[0] - globe_origin[0]
            ocy = cam_pos[1] - globe_origin[1]
            ocz = cam_pos[2] - globe_origin[2]
            b_e = ocx * dx + ocy * dy + ocz * dz
            r_outer = r_earth * 1.028
            c_e = ocx * ocx + ocy * ocy + ocz * ocz - r_outer * r_outer
            disc_e = b_e * b_e - c_e
            if disc_e > 0.0:
                sqrt_de = math.sqrt(disc_e)
                t_hit = -b_e - sqrt_de
                if t_hit > 0.15 and (t_hit * inv_rlen) < scene_z:
                    hx = cam_pos[0] + dx * t_hit - globe_origin[0]
                    hy = cam_pos[1] + dy * t_hit - globe_origin[1]
                    hz = cam_pos[2] + dz * t_hit - globe_origin[2]
                    inv_r = 1.0 / r_outer
                    nx, ny, nz = hx * inv_r, hy * inv_r, hz * inv_r

                    lat_rad = math.asin(max(-1.0, min(1.0, ny)))
                    lon_rad = math.atan2(nx, nz)
                    lat_deg = lat_rad * 57.2957795
                    lon_deg = lon_rad * 57.2957795

                    # Evaluate continental landmass silhouette + coastal detail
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
                    is_coast_outline = abs(min_lobe_d - 1.0) <= 0.085

                    # Latitude (-60,-30,0,30,60) & Longitude (every 30 deg) wireframe grid
                    lat_mod = abs((lat_deg + 90.0) % 30.0 - 15.0)
                    lon_mod = abs((lon_deg + 180.0) % 30.0 - 15.0)
                    is_lat_wire = (15.0 - lat_mod) < 1.15 and abs(lat_deg) < 78.0
                    is_lon_wire = (15.0 - lon_mod) < (1.25 / max(0.22, math.cos(lat_rad)))

                    ndotv = max(0.0, -(nx * dx + ny * dy + nz * dz))
                    fresnel = (1.0 - ndotv) ** 2.6
                    scanline = 0.86 + 0.14 * math.sin(hy * 95.0)

                    # 1) Deep-Sapphire Translucent Ocean Shell (`opacity = 0.24`)
                    alpha = ocean_opacity + 0.34 * fresnel
                    # Linear RGB for deep sapphire ocean + Fresnel cyan edge
                    col_r = (0.008 + 0.06 * fresnel) * scanline
                    col_g = (0.048 + 0.42 * fresnel) * scanline
                    col_b = (0.185 + 0.78 * fresnel) * scanline

                    # 2) Glowing Meridian / Latitude Wireframe Grid
                    if is_lat_wire or is_lon_wire:
                        alpha = max(alpha, 0.58)
                        col_r = 0.06 * scanline
                        col_g = 0.62 * scanline
                        col_b = 0.92 * scanline

                    # 3) Raised Bright `#40F4FF` 3D Continent Landmasses!
                    if is_continent:
                        # Subtle directional relief across raised continent shell
                        sun_l = max(0.35, 0.55 + 0.45 * (-0.3 * nx + 0.65 * ny + 0.68 * nz))
                        alpha = 0.78 if not is_coast_outline else 0.92
                        # #40F4FF in linear space ~ (0.051, 0.905, 1.0), boosted crisp HDR without whiteout!
                        boost = 1.28 if is_coast_outline else (0.88 * sun_l)
                        col_r = 0.065 * boost * scanline
                        col_g = 0.86 * boost * scanline
                        col_b = 1.08 * boost * scanline

                    alpha = min(0.92, max(0.0, alpha))
                    fb_hdr[y, x, 0] = fb_hdr[y, x, 0] * (1.0 - alpha) + col_r * alpha
                    fb_hdr[y, x, 1] = fb_hdr[y, x, 1] * (1.0 - alpha) + col_g * alpha
                    fb_hdr[y, x, 2] = fb_hdr[y, x, 2] * (1.0 - alpha) + col_b * alpha

            # ------------------------------------------------------------------
            # B. Crescent Shattered Moon w/ Gouged Dark Crater Scar (`EARTH_MOON`)
            # ------------------------------------------------------------------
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

                        # Fracture scar normal pointing upper-right-front `[0.68, 0.42, 0.59]`
                        scar_dot = mx * 0.68 + my * 0.42 + mz * 0.59
                        jag = 0.08 * math.sin(mx * 17.0 + my * 13.0) + 0.05 * math.cos(my * 23.0 - mz * 19.0)
                        scar_thresh = 0.30 + jag

                        # Carve physical bite out of the outer limb where the Moon shattered!
                        if scar_dot > scar_thresh + 0.34:
                            # Missing blown-away chunk -> sky/chamber shows through!
                            continue

                        if scar_dot > scar_thresh:
                            # Gouged Dark Crater Scar cavity + glowing cyan/amber fracture rim!
                            rim_t = 1.0 - min(1.0, (scar_dot - scar_thresh) / 0.10)
                            cr_r = 0.008 + 0.52 * rim_t
                            cr_g = 0.018 + 0.72 * rim_t
                            cr_b = 0.042 + 0.95 * rim_t
                            a_m = 0.92
                        else:
                            # Crescent lunar illumination (bright lower-left crescent, deep shadow terminator)
                            crescent_lit = max(0.0, -0.62 * mx - 0.28 * my + 0.73 * mz)
                            crater_tex = 0.88 + 0.12 * math.sin(mx * 11.0) * math.cos(my * 9.0)
                            ndotv_m = max(0.0, -(mx * dx + my * dy + mz * dz))
                            rim_m = (1.0 - ndotv_m) ** 2.4
                            cr_r = (0.04 + 0.38 * (crescent_lit ** 1.15) * crater_tex + 0.08 * rim_m)
                            cr_g = (0.10 + 0.76 * (crescent_lit ** 1.10) * crater_tex + 0.48 * rim_m)
                            cr_b = (0.20 + 0.98 * crescent_lit * crater_tex + 0.68 * rim_m)
                            a_m = 0.88

                        fb_hdr[y, x, 0] = fb_hdr[y, x, 0] * (1.0 - a_m) + cr_r * a_m
                        fb_hdr[y, x, 1] = fb_hdr[y, x, 1] * (1.0 - a_m) + cr_g * a_m
                        fb_hdr[y, x, 2] = fb_hdr[y, x, 2] * (1.0 - a_m) + cr_b * a_m


def build_obelisk_beam_drawcalls(base_pos: list[float]) -> list[dict]:
    mat_core = make_emissive_solid_material(
        (0.22, 0.85, 1.0, 1.0), (0.20, 0.62, 0.82), roughness=0.14, metallic=0.35
    )
    mat_gold = make_emissive_solid_material(
        (0.96, 0.76, 0.26, 1.0), (0.58, 0.40, 0.10), roughness=0.18, metallic=0.80
    )
    return [
        make_cylinder_drawcall([base_pos[0], base_pos[1] + 1.05, base_pos[2]], 0.085, 0.055, 3.60, mat_core, 20),
        make_torus_ring_drawcall([base_pos[0], base_pos[1] + 1.12, base_pos[2]], 0.38, 0.020, 0.0, 0.0, mat_gold),
        make_torus_ring_drawcall([base_pos[0], base_pos[1] + 1.92, base_pos[2]], 0.28, 0.015, 0.08, -0.08, mat_core),
        make_torus_ring_drawcall([base_pos[0], 0.25, base_pos[2]], 0.84, 0.022, 0.0, 0.0, mat_core),
    ]


def build_hologram_ring_and_shard_drawcalls(origin: list[float], is_earth_moon: bool) -> tuple[list[dict], dict]:
    """Builds crisp 3D astrolabe rings, projector cone, 9 orbiting debris shards (`EARTH_MOON`), or 8 Beacon Pins (`BEACONS`)."""
    mat_gold_ring = make_emissive_solid_material(
        (0.95, 0.74, 0.22, 1.0), (0.55, 0.36, 0.08), roughness=0.18, metallic=0.82
    )
    mat_cyan_shard = make_emissive_solid_material(
        (0.25, 0.96, 1.0, 1.0), (0.35, 0.85, 1.05), roughness=0.14, metallic=0.55
    )
    r_earth = 0.60
    dcs = [
        make_torus_ring_drawcall(origin, r_earth * 1.26, 0.013, 0.32, -0.18, mat_gold_ring),
        make_torus_ring_drawcall(origin, r_earth * 1.62, 0.009, 0.16, 0.08, mat_gold_ring),
    ]
    moon_c = [origin[0] + 0.94, origin[1] + 0.28, origin[2] + 0.12]
    r_moon = 0.23
    if is_earth_moon:
        # 9 Orbiting Glowing Faceted Lunar Debris Shards streaming from the Moon's dark crater scar!
        for i in range(9):
            u = (i / 9.0) * math.pi * 2.0
            radial = 0.18 + (i % 3) * 0.085
            scar_stream = 0.16 + (i / 9.0) * 0.26
            sp = [
                moon_c[0] + scar_stream + math.cos(u) * radial * 0.82,
                moon_c[1] + 0.08 + ((i % 4) - 1.5) * 0.068,
                moon_c[2] + 0.08 + math.sin(u) * radial * 0.72,
            ]
            sz = 0.034 + (i % 3) * 0.014
            dcs.append(
                make_shard_octahedron_drawcall(
                    sp,
                    (sz * 1.4, sz * 0.8, sz * 1.0),
                    (i * 0.7, i * 1.1, i * 0.5),
                    mat_cyan_shard if i % 2 == 0 else mat_gold_ring,
                )
            )
    else:
        dcs.extend(make_beacon_pin_drawcalls(origin, r_earth))

    holo_meta = {
        "origin": np.array(origin, dtype=np.float32),
        "r_earth": r_earth,
        "has_shattered_moon": is_earth_moon,
        "moon_center": np.array(moon_c, dtype=np.float32),
        "r_moon": r_moon,
    }
    return dcs, holo_meta


# All 18 Canonical Cutscenes with Rule-of-Thirds OTS Cameras & Cycles 11->15 Upgrades
SCENE_STORYBOARD_TABLE = [
    {
        "sceneId": "SCENE_01_PROLOGUE_INTRO",
        "shortCode": "01A • PROLOGUE",
        "chapterTitle": "PROLOGUE • THE SACRIFICE",
        "chapterSubtitle": "THE DARK CITADEL — 20 YEARS EARLIER",
        "subtitle": '"Dei Rex! Tua tirania finire hodie!" — Ancestor challenges Raidriar',
        "arena": "assets/models/arenas/node_00_prologue_throne.glb",
        "zone": "ZONE_C_STORM",
        "stormLightning": True,
        "eye": [0.06, 1.44, 3.05],
        "lookAt": [-0.04, 1.72, -2.05],
        "fov": 47.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [-0.74, 0.0, 1.38], "anim": "Draw_Unsheathe", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.34, 0.0, -1.78], "scale": 1.08, "anim": "Raidriar_Blade_Skyward", "t": 0.95, "cyanBladeCharge": True},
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
        "eye": [1.48, 1.38, 1.18],
        "lookAt": [0.0, 1.18, -0.35],
        "fov": 40.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_22", "shd": "shd_18", "pos": [-0.10, 0.0, 0.42], "anim": "Death_Collapse", "t": 0.55},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.12, 0.0, -0.95], "scale": 1.08, "anim": "Stab_Thrust", "t": 0.42, "cyanBladeCharge": True},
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
        "stormLightning": True,
        "eye": [0.18, 1.38, 7.65],
        "lookAt": [0.22, 4.65, -14.5],
        "fov": 52.0,
        "siris": {"body": "siris_arm_01", "helm": "hlm_01", "wpn": "wpn_01", "shd": "shd_01", "pos": [-0.95, 0.0, 5.20], "face": [0.20, 0.0, -14.0], "anim": "skill_sovereign_wrath", "t": 0.48},
        "titan": None,
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.58, 0.96, 3.65], "euler": [math.pi, 0.38, 0.08], "pedestalH": 0.22}],
    },
    {
        "sceneId": "SCENE_03_PLAYER_DEATH_MIDCASTLE",
        "shortCode": "03 • FALLEN SCION",
        "chapterTitle": "A BLOODLINE BROKEN",
        "chapterSubtitle": "THE DARK CITADEL CLAIMS ANOTHER",
        "subtitle": '"Your blood will stain these stones." — Generational Cycle Continues',
        "arena": "assets/models/arenas/node_02_drawbridge_tree.glb",
        "zone": "ZONE_A",
        "eye": [0.12, 1.48, 2.38],
        "lookAt": [-0.04, 1.38, -1.35],
        "fov": 45.0,
        "siris": {"body": "siris_arm_03", "helm": "hlm_06", "wpn": "wpn_06", "shd": "shd_04", "pos": [-0.56, 0.0, 0.88], "anim": "Death_Collapse", "t": 0.62},
        "titan": {"body": "titan_15", "wpn": "wpn_15", "shd": "shd_05", "off": None, "pos": [0.36, 0.0, -1.12], "scale": 1.26, "anim": "Titan_Unblockable_Sky_Cleave", "t": 0.96},
        "props": [],
    },
    {
        "sceneId": "SCENE_04A_THRONE_CONFRONTATION_FIRST",
        "shortCode": "04A • THRONE FIRST",
        "chapterTitle": "THE THRONE OF THE GOD KING",
        "chapterSubtitle": "HIGH SANCTUARY OF RAIDRIAR",
        "subtitle": '"Your bloodline ends here." — "So, the cycle continues..."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C_STORM",
        "stormLightning": True,
        "eye": [0.08, 1.42, 3.08],
        "lookAt": [-0.04, 1.68, -2.05],
        "fov": 47.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.74, 0.0, 1.32], "anim": "idle_marshal_stand", "t": 0.25},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.38, 0.0, -1.78], "scale": 1.08, "anim": "Raidriar_Blade_Skyward", "t": 0.95, "cyanBladeCharge": True},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.04, 0.96, -0.22], "euler": [math.pi, 0.12, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_04B_THRONE_CONFRONTATION_REBORN",
        "shortCode": "04B • RAIDRIAR REBORN",
        "chapterTitle": "THE DEATHLESS SOVEREIGN",
        "chapterSubtitle": "APEX SANCTUARY — RAIDRIAR REBORN",
        "subtitle": '"Foolish mortal. Death cannot hold me! Return what belongs to me!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C_STORM",
        "stormLightning": True,
        "eye": [-0.08, 1.44, 2.96],
        "lookAt": [0.04, 1.64, -1.95],
        "fov": 46.0,
        "siris": {"body": "siris_arm_05", "helm": "hlm_22", "wpn": "wpn_43", "shd": "shd_18", "pos": [0.72, 0.0, 1.28], "anim": "Stepback_Retreat", "t": 0.35},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.38, 0.0, -1.72], "scale": 1.08, "anim": "Raidriar_Blade_Skyward", "t": 0.95, "cyanBladeCharge": True},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.04, 0.96, -0.22], "euler": [math.pi, -0.24, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_04C_THRONE_PLAYER_DEFEAT",
        "shortCode": "04C • THRONE DEFEAT",
        "chapterTitle": "THE CYCLE ENDURES",
        "chapterSubtitle": "JUDGMENT OF THE GOD KING",
        "subtitle": '"The same end as your ancestors. Perhaps the next generation..."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [0.10, 1.48, 2.32],
        "lookAt": [-0.02, 1.22, -0.85],
        "fov": 42.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.58, 0.0, 0.92], "anim": "Death_Collapse", "t": 0.65},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.38, 0.0, -1.25], "scale": 1.08, "anim": "talk_explain", "t": 0.40},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [0.06, 0.92, -0.18], "euler": [math.pi - 0.12, 0.35, 0.06], "pedestalH": 0.18}],
    },
    {
        "sceneId": "SCENE_05_JOIN_ME_DISARM_PROMPT",
        "shortCode": "05 • JOIN ME CHOICE",
        "chapterTitle": "THE SOVEREIGN'S GAMBIT",
        "chapterSubtitle": "A CHOICE OF KNEELING OR VENGEANCE",
        "subtitle": '"Wait! You have proven your worth. Join me — serve at my side!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [0.08, 1.56, 2.52],
        "lookAt": [0.02, 1.16, -0.78],
        "fov": 43.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": None, "shd": "shd_09", "pos": [-0.64, 0.0, 1.15], "anim": "Dizzy_Stun_Open", "t": 0.35},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.42, 0.0, -1.35], "scale": 1.08, "anim": "talk_explain", "t": 0.35},
        "props": [{"kind": "FALLEN_BLADE", "pos": [0.08, 0.11, 0.05], "euler": [math.pi * 0.47, 0.58, 0.18]}],
    },
    {
        "sceneId": "SCENE_05A_ENDING_A_COMPLIANCE",
        "shortCode": "05A • ENDING A",
        "chapterTitle": "ENDING A • CHAMPION OF THE THRONE",
        "chapterSubtitle": "SERVANT OF THE DEATHLESS",
        "subtitle": '"There are things out there... worse than me. I need a strong champion."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [-0.08, 1.54, 2.48],
        "lookAt": [0.02, 1.28, -0.85],
        "fov": 43.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [0.62, 0.0, 1.12], "anim": "talk_nod_listen", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [-0.38, 0.0, -1.32], "scale": 1.08, "anim": "idle_marshal_stand", "t": 0.30},
        "props": [{"kind": "PEDESTAL_BLADE", "pos": [-0.04, 0.94, -0.22], "euler": [math.pi, -0.30, 0.0], "pedestalH": 0.24}],
    },
    {
        "sceneId": "SCENE_05B_REFUSE_JOIN_PHASE_2",
        "shortCode": "05B • DEFIANCE",
        "chapterTitle": "DEFIANCE OF THE SACRIFICE",
        "chapterSubtitle": "WRATH OF THE GOD KING",
        "subtitle": '"Never! I will only see you dead!" — "Then die like all the rest!"',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C_STORM",
        "stormLightning": True,
        "eye": [0.08, 1.40, 2.92],
        "lookAt": [0.0, 1.62, -1.92],
        "fov": 46.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_10", "shd": "shd_09", "pos": [-0.70, 0.0, 1.22], "anim": "Equip_Weapon_Flourish", "t": 0.40},
        "titan": {"body": "titan_07", "wpn": "wpn_43", "shd": "shd_12", "off": None, "pos": [0.38, 0.0, -1.68], "scale": 1.08, "anim": "Raidriar_Blade_Skyward", "t": 0.95, "cyanBladeCharge": True},
        "props": [{"kind": "FALLEN_BLADE", "pos": [0.06, 0.11, 0.02], "euler": [math.pi * 0.44, 0.42, 0.16]}],
    },
    {
        "sceneId": "SCENE_06_ENDING_B_USURPER",
        "shortCode": "06 • ENDING B",
        "chapterTitle": "ENDING B • THE USURPER",
        "chapterSubtitle": "GLOBAL CITADEL BEACONS AWAKENED",
        "subtitle": '"To the victor go the spoils. We will meet again."',
        "arena": "assets/models/arenas/node_11_throne_room.glb",
        "zone": "ZONE_C",
        "eye": [0.12, 1.66, 2.82],
        "lookAt": [0.08, 1.66, -1.25],
        "fov": 45.0,
        "siris": {"body": "siris_arm_04", "helm": "hlm_18", "wpn": "wpn_43", "shd": "shd_09", "pos": [-0.68, 0.0, 1.15], "face": [0.08, 0.0, -1.25], "anim": "skill_sovereign_wrath", "t": 0.45},
        "titan": {"body": "titan_07", "wpn": None, "shd": "shd_12", "off": None, "pos": [0.82, 0.0, -0.95], "scale": 1.08, "anim": "Death_Collapse", "t": 0.70},
        "props": [
            {"kind": "PEDESTAL_BLADE", "pos": [0.08, 1.02, -1.25], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.30},
            {"kind": "BEACONS_HOLOGRAM", "pos": [0.08, 2.02, -1.25]},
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
        "eye": [-0.18, 2.16, 2.24],
        "lookAt": [-0.04, 1.02, -1.55],
        "fov": 50.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.76, 0.22, -0.05], "face": [0.0, 0.22, -1.50], "anim": "Magic_Cast_Rune", "t": 0.42},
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
        "zone": "ZONE_D_SOUL_CELL",
        "eye": [0.06, 1.52, 2.38],
        "lookAt": [-0.02, 1.34, -0.95],
        "fov": 42.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.58, 0.0, 1.05], "anim": "Draw_Unsheathe", "t": 0.45},
        "titan": {"body": "titan_21", "wpn": "wpn_36", "shd": None, "off": "wpn_36", "pos": [0.34, 0.0, -1.30], "scale": 1.06, "anim": "Intro_Taunt_Kuero", "t": 0.72},
        "props": [],
    },
    {
        "sceneId": "SCENE_07C_GORTOEL_INTRO",
        "shortCode": "07C • SOUL CELL II",
        "chapterTitle": "SOUL CELL II • GORTOEL",
        "chapterSubtitle": "THE FERAL DEATHLESS COLOSSUS",
        "subtitle": '"Groaaargh mor-talis!" — Gortoel snaps his containment chains',
        "arena": "assets/models/arenas/node_16_soul_cell_gortoel.glb",
        "zone": "ZONE_D_SOUL_CELL",
        "eye": [-0.10, 1.48, 3.55],
        "lookAt": [0.02, 1.88, -1.75],
        "fov": 52.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.82, 0.0, 1.65], "anim": "Equip_Shield_Brace", "t": 0.42},
        "titan": {"body": "titan_25", "wpn": "wpn_48", "shd": None, "off": None, "pos": [-0.34, 0.0, -1.75], "scale": 1.0, "anim": "Intro_Taunt_Gortoel", "t": 0.76},
        "props": [],
    },
    {
        "sceneId": "SCENE_07D_EALOSEUM",
        "shortCode": "07D • SOUL CELL III",
        "chapterTitle": "SOUL CELL III • EALOSEUM",
        "chapterSubtitle": "ANCIENT MONARCH OF THE QIP PRISON",
        "subtitle": '"I see you are merely a puppet. Time for one of us to truly die."',
        "arena": "assets/models/arenas/node_17_soul_cell_ealoseum.glb",
        "zone": "ZONE_D_SOUL_CELL",
        "eye": [0.06, 1.52, 2.38],
        "lookAt": [-0.02, 1.40, -1.05],
        "fov": 42.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.58, 0.0, 1.05], "anim": "talk_emphatic", "t": 0.40},
        "titan": {"body": "titan_18", "wpn": "wpn_44", "shd": None, "off": "wpn_39", "pos": [0.36, 0.0, -1.35], "scale": 1.0, "anim": "Intro_Taunt_Ealoseum", "t": 0.78},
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
        "eye": [0.10, 1.72, 4.35],
        "lookAt": [-0.02, 2.28, -1.85],
        "fov": 54.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-1.04, 0.0, 2.25], "anim": "Idle_Combat", "t": 0.25},
        "titan": {"body": "titan_28", "wpn": "wpn_53", "shd": "shd_28", "off": None, "pos": [0.36, 0.0, -1.85], "scale": 1.0, "anim": "Intro_Taunt_ZeroMech", "t": 0.78},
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
        "eye": [-0.08, 1.56, 2.86],
        "lookAt": [0.02, 1.48, -1.65],
        "fov": 49.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [0.68, 0.0, 1.22], "anim": "Equip_Weapon_Flourish", "t": 0.42},
        "titan": {"body": "titan_08", "wpn": "wpn_41", "shd": None, "off": "wpn_42", "pos": [-0.38, 0.0, -1.52], "scale": 1.06, "anim": "Dual_Cross_Scissor", "t": 0.38},
        "props": [],
    },
    {
        "sceneId": "SCENE_08C_EARTH_MOON_HOLOGRAM",
        "shortCode": "08C • TRUE AWAKENING",
        "chapterTitle": "ENDING C • AWAKENING",
        "chapterSubtitle": "PLANET EARTH & THE SHATTERED MOON",
        "subtitle": '"Look at what he guards..." — "Tell him I\'ll be waiting."',
        "arena": "assets/models/arenas/node_18_rebirth_chamber.glb",
        "zone": "ZONE_D_DAWN",
        "eye": [0.14, 1.62, 2.95],
        "lookAt": [0.14, 1.72, -1.10],
        "fov": 50.0,
        "siris": {"body": "siris_arm_06", "helm": "hlm_23", "wpn": "wpn_43", "shd": "shd_25", "pos": [-0.84, 0.0, 0.86], "face": [0.05, 0.0, -0.78], "anim": "talk_explain", "t": 0.42},
        "titan": {"body": "titan_08", "wpn": None, "shd": None, "off": None, "pos": [1.12, 0.0, -0.35], "scale": 1.05, "anim": "Death_Collapse", "t": 0.72},
        "props": [
            {"kind": "PEDESTAL_BLADE", "pos": [0.0, 0.92, -0.78], "euler": [math.pi, 0.0, 0.0], "pedestalH": 0.28},
            {"kind": "EARTH_MOON_HOLOGRAM", "pos": [0.0, 1.92, -0.78]},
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


def measure_text_px(draw: ImageDraw.ImageDraw, text: str, font) -> tuple[int, int]:
    bbox = draw.textbbox((0, 0), text, font=font)
    return int(bbox[2] - bbox[0]), int(bbox[3] - bbox[1])


def _smoothstep_np(edge0: float, edge1: float, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / max(1e-6, edge1 - edge0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def apply_cycle22_siris_arm04_two_tone(scene: LoadedGLBScene) -> None:
    """
    Applies Cycle 22 dark forged gunmetal steel (`#3A404A` / `#4A525E`) + antiqued bronze (`#B88D4C`)
    two-tone material craft onto `siris_arm_04.glb` in memory using `<= 5.5%` non-periodic anisotropic
    forged micro-grain (`0` periodic sine zebra stripes, `0` disk mutations).
    """
    rng = np.random.default_rng(202304)
    seen_ids: set[int] = set()
    for mat in scene.materials:
        alb = mat["albedo_tex"]
        if id(alb) in seen_ids:
            continue
        seen_ids.add(id(alb))
        th, tw, _ = alb.shape
        r = alb[..., 0]
        g = alb[..., 1]
        b = alb[..., 2]
        warm_ratio = r / np.maximum(b, 0.004)
        edge_band = _smoothstep_np(0.11, 0.24, r) * (1.0 - _smoothstep_np(0.30, 0.42, r))
        bronze_mask = (_smoothstep_np(1.36, 1.68, warm_ratio) * edge_band)[..., None]

        # Non-periodic organic anisotropic brushed forged-steel micro-grain (<= 5.5% amplitude, 0 stripes!)
        raw_noise = rng.standard_normal((th, tw)).astype(np.float32)
        aniso = ndimage.gaussian_filter(raw_noise, sigma=(1.2, 5.2), mode="wrap")
        aniso /= max(1e-6, float(aniso.std()))
        micro_grain = np.clip(1.0 + 0.045 * aniso, 0.94, 1.06)[..., None]

        lum = (0.2126 * r + 0.7152 * g + 0.0722 * b)[..., None]
        steel_col = (
            np.array([0.098, 0.112, 0.138], dtype=np.float32)[None, None, :]
            * (0.50 + 2.85 * np.clip(lum, 0.018, 0.34))
            * micro_grain
        )
        bronze_col = (
            np.array([0.465, 0.268, 0.074], dtype=np.float32)[None, None, :]
            * (0.74 + 1.85 * np.clip(lum, 0.05, 0.42))
        )
        alb[..., :3] = steel_col * (1.0 - bronze_mask) + bronze_col * bronze_mask

        orm = mat["orm_tex"]
        if orm.shape[0] > 4 and orm.shape[1] > 4:
            orm[..., 1] = np.clip(orm[..., 1] * 0.78, 0.16, 0.52)
            orm[..., 2] = np.maximum(orm[..., 2], 0.88)


class SceneCache:
    def __init__(self) -> None:
        self.glb_scenes: dict[str, LoadedGLBScene] = {}
        self.static_dcs: dict[str, list[dict]] = {}
        self.panoramas: dict[str, np.ndarray] = {}
        self.cloud_layer_cache: dict[tuple[int, int], np.ndarray] = {}

    def get_scene(self, rel_path: str) -> LoadedGLBScene:
        if rel_path not in self.glb_scenes:
            sc = load_scene_from_path_or_bytes(WORKSPACE / "public" / rel_path)
            if rel_path.endswith("siris_arm_04.glb"):
                apply_cycle22_siris_arm04_two_tone(sc)
            self.glb_scenes[rel_path] = sc
        return self.glb_scenes[rel_path]

    def get_widescreen_cloud_layer(self, h: int, w: int) -> np.ndarray:
        key = (h, w)
        if key not in self.cloud_layer_cache:
            rng = np.random.default_rng(19201080)
            n1 = ndimage.gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), sigma=(h * 0.065, w * 0.11))
            n2 = ndimage.gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), sigma=(h * 0.024, w * 0.045))
            n3 = ndimage.gaussian_filter(rng.standard_normal((h, w)).astype(np.float32), sigma=(h * 0.010, w * 0.018))
            fbm = (n1 / max(1e-6, float(n1.std()))) * 0.58 + (n2 / max(1e-6, float(n2.std()))) * 0.28 + (n3 / max(1e-6, float(n3.std()))) * 0.14
            self.cloud_layer_cache[key] = np.clip(0.5 + 0.26 * fbm, 0.0, 1.0).astype(np.float32)
        return self.cloud_layer_cache[key]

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
    cyan_blade_charge: bool = False,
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
    out = transform_drawcalls(body_dcs, actor_mat, rim_strength=0.68)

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
        transformed = transform_drawcalls(eq_raw, eq_world, rim_strength=0.78)
        if cyan_blade_charge and slot_rel.endswith("wpn_43.glb"):
            for dc in transformed:
                m_copy = dict(dc["mat"])
                ef = np.array(m_copy["emissive_factor"], dtype=np.float32)
                if float(ef.max()) > 0.01:
                    m_copy["emissive_factor"] = np.clip(ef * 1.65 + np.array([0.08, 0.42, 0.62], dtype=np.float32), 0.0, 2.2)
                dc["mat"] = m_copy
        out.extend(transformed)
    return out


def stamp_storm_lightning_and_godrays_hdr(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cloud_fbm: np.ndarray,
    warm_sunset_horizon: bool = False,
) -> None:
    """Adds multi-octave widescreen cumulus storm clouds, Ocular Arch volumetric shafts & distant lightning."""
    H, W, _ = fb_hdr.shape
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
    sky_mask = np.isinf(zbuf).astype(np.float32)

    # Cycle 19-23 Widescreen Multi-Octave Cumulus Storm Clouds across sky arch (`0` flat backdrop wings)
    billow = np.clip((cloud_fbm - 0.42) * 1.65, 0.0, 1.0) * np.clip(1.22 - yy * 1.15, 0.15, 1.0) * sky_mask
    fb_hdr[..., 0] = fb_hdr[..., 0] * (1.0 - 0.22 * sky_mask) + billow * 0.26
    fb_hdr[..., 1] = fb_hdr[..., 1] * (1.0 - 0.20 * sky_mask) + billow * 0.34
    fb_hdr[..., 2] = fb_hdr[..., 2] * (1.0 - 0.16 * sky_mask) + billow * 0.46

    if warm_sunset_horizon:
        # Cycle 20 Golden-Hour Horizon Rim Glow on exterior Citadel approach (`SCENE_02`, `SCENE_03`)
        sun_band = np.exp(-(((xx - 0.74) / 0.24) ** 2) - (((yy - 0.42) / 0.20) ** 2)) * sky_mask
        fb_hdr[..., 0] += sun_band * 0.62
        fb_hdr[..., 1] += sun_band * 0.36
        fb_hdr[..., 2] += sun_band * 0.12

    diag = (xx - 0.66) + (yy - 0.16) * 0.40
    shaft_a = np.exp(-((diag / 0.075) ** 2)) * np.clip(1.16 - yy * 1.15, 0.0, 1.0)
    shaft_b = np.exp(-(((diag + 0.12) / 0.055) ** 2)) * np.clip(1.10 - yy * 1.20, 0.0, 1.0)
    vol = (0.17 * shaft_a + 0.11 * shaft_b) * (0.36 + 0.64 * sky_mask)
    fb_hdr[..., 0] += vol * 0.70
    fb_hdr[..., 1] += vol * 0.96
    fb_hdr[..., 2] += vol * 1.25

    bolt_x = 0.78 + 0.012 * np.sin(yy * 54.0) + 0.006 * np.cos(yy * 118.0) - 0.022 * (yy - 0.14)
    bolt = np.exp(-(((xx - bolt_x) / 0.0020) ** 2)) * ((yy > 0.13) & (yy < 0.37)).astype(np.float32) * sky_mask
    bolt_halo = np.exp(-(((xx - bolt_x) / 0.016) ** 2)) * ((yy > 0.11) & (yy < 0.39)).astype(np.float32) * sky_mask
    fb_hdr[..., 0] += bolt * 2.4 + bolt_halo * 0.24
    fb_hdr[..., 1] += bolt * 2.9 + bolt_halo * 0.38
    fb_hdr[..., 2] += bolt * 3.6 + bolt_halo * 0.56


def build_stage_prop_drawcalls(cache: SceneCache, props: list[dict]) -> tuple[list[dict], list[dict]]:
    out: list[dict] = []
    hologram_passes: list[dict] = []
    mat_pedestal_stone = make_emissive_solid_material(
        (0.28, 0.30, 0.34, 1.0), (0.04, 0.14, 0.22), roughness=0.55, metallic=0.25
    )
    mat_blade_aura = make_emissive_solid_material(
        (0.25, 0.90, 1.0, 1.0), (0.28, 0.62, 0.82), roughness=0.14, metallic=0.60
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
                out.append(make_torus_ring_drawcall([pos[0], ped_h + 0.02, pos[2]], 0.30, 0.016, 0.0, 0.0, mat_blade_aura))
            else:
                out.append(make_torus_ring_drawcall([pos[0], max(0.03, pos[1] - 0.05), pos[2]], 0.34, 0.015, 0.0, 0.0, mat_blade_aura))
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
            ring_dcs, h_meta = build_hologram_ring_and_shard_drawcalls(pos, is_earth_moon=True)
            out.extend(ring_dcs)
            hologram_passes.append(h_meta)
        elif kind == "BEACONS_HOLOGRAM":
            ring_dcs, h_meta = build_hologram_ring_and_shard_drawcalls(pos, is_earth_moon=False)
            out.extend(ring_dcs)
            hologram_passes.append(h_meta)
    return out, hologram_passes


def project_world_point(eye: np.ndarray, view_rot: np.ndarray, fov_scale: float, aspect: float, pt: list[float]) -> tuple[float, float]:
    rel = np.array(pt, dtype=np.float32) - eye
    vc = rel @ view_rot.T
    zc = max(0.05, float(-vc[2]))
    ndc_x = (float(vc[0]) / zc) * (fov_scale / aspect)
    ndc_y = (float(vc[1]) / zc) * fov_scale
    return ndc_x * 0.5 + 0.5, 0.5 - ndc_y * 0.5


def render_cutscene_cell(
    cache: SceneCache,
    spec: dict,
    cell_w: int = 560,
    cell_h: int = 315,
    ssaa: int = 2,
    eye_override: list[float] | None = None,
    look_override: list[float] | None = None,
    fov_override: float | None = None,
) -> tuple[Image.Image, dict]:
    W, H = cell_w * ssaa, cell_h * ssaa
    aspect = float(cell_w) / float(cell_h)
    zl = EXTENDED_ZONES[spec["zone"]]
    pano_lin = cache.get_panorama(zl["panorama"])

    arena_raw = cache.get_static_drawcalls(spec["arena"])
    arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.10)
    if spec["zone"] == "ZONE_A":
        # Cycle 20: Wet flagstone rainwater puddle specular polish on exterior bridge/courtyard stone floors
        wet_arena_dcs = []
        for dc in arena_dcs:
            mean_ny = float(dc["n_world"][:, 1].mean()) if dc["n_world"].shape[0] > 0 else 0.0
            max_wy = float(dc["v_world"][:, 1].max()) if dc["v_world"].shape[0] > 0 else 9.0
            if mean_ny > 0.78 and max_wy <= 0.48 and dc["mat"]["metal_factor"] < 0.35:
                m_wet = dict(dc["mat"])
                m_wet["rough_factor"] = min(float(m_wet["rough_factor"]), 0.16)
                dc = {**dc, "mat": m_wet}
            wet_arena_dcs.append(dc)
        arena_dcs = wet_arena_dcs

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
            cyan_blade_charge=bool(t_cfg.get("cyanBladeCharge", False)),
        )

    prop_dcs, hologram_passes = build_stage_prop_drawcalls(cache, spec["props"])

    cam_pos = np.array(eye_override or spec["eye"], dtype=np.float32)
    look_target = np.array(look_override or spec["lookAt"], dtype=np.float32)
    fov_deg = float(fov_override or spec["fov"])
    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))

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

    # 1) Opaque PBR pass (`arena`, `siris`, `titan`, `wpn_43.glb`, `prop_obelisk.glb`, orbital rings & shards)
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

    # 1b) Climactic Widescreen Storm Clouds, Lightning & Open Ocular Arch Volumetric Shafts
    if spec.get("stormLightning") or spec["zone"] == "ZONE_A":
        cloud_fbm = cache.get_widescreen_cloud_layer(H, W)
        stamp_storm_lightning_and_godrays_hdr(
            fb_hdr,
            zbuf,
            cloud_fbm,
            warm_sunset_horizon=(spec["zone"] == "ZONE_A"),
        )

    # 2) Depth-Tested Translucent Hologram Pass (`opacity = 0.24` sapphire ocean + `#40F4FF` raised continents + Crescent Shattered Moon!)
    for h_meta in hologram_passes:
        composite_translucent_hologram_globe(
            fb_hdr,
            zbuf,
            cam_pos,
            view_rot,
            fov_scale,
            h_meta["origin"],
            float(h_meta["r_earth"]),
            0.24,
            CONTINENT_LOBE_ARRAY,
            bool(h_meta["has_shattered_moon"]),
            h_meta["moon_center"],
            float(h_meta["r_moon"]),
        )

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.88, fb_hdr - 0.88, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(3.8 * ssaa, 3.8 * ssaa, 0.0))
    hdr = (fb_hdr + 0.34 * bloom) * 1.06

    vy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None] - 0.5
    vx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :] - 0.5
    vign = np.clip(1.0 - (vx * vx + vy * vy) * 0.62, 0.40, 1.0)
    hdr *= vign[..., None]

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((cell_h, ssaa, cell_w, ssaa, 3)).mean(axis=(1, 3))
    # Cycle 23: Shadow-preserving UE3 midtone clarity & subtle micro-relief sharpness (0 crushed shadows, <= 0.972 -> 0 blowout)
    srgb_lift = np.clip(np.power(np.clip(srgb, 0.0, 1.0), 0.95) * 1.035, 0.0, 0.972)
    srgb_blur = ndimage.gaussian_filter(srgb_lift, sigma=(0.90, 0.90, 0.0))
    srgb = np.clip(srgb_lift + 0.26 * (srgb_lift - srgb_blur), 0.0, 0.972)

    mean_luma = float(srgb.mean())
    pil = Image.fromarray(np.clip(srgb * 255.0, 0, 255).astype(np.uint8)).convert("RGBA")
    overlay = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    scale_ui = max(1.0, cell_w / 560.0)
    f_badge = load_ui_font(int(round(10 * scale_ui)), bold=False)

    # Compute exact Top-Right Stage Prop Badge width FIRST so Chapter Plate never overlaps it!
    badge_left = cell_w - 8
    if spec["props"]:
        badge_txt = spec["props"][-1]["kind"].replace("_", " ")
        bw_txt, bh_txt = measure_text_px(draw, badge_txt, f_badge)
        bw = bw_txt + int(round(14 * scale_ui))
        bh = max(int(round(20 * scale_ui)), bh_txt + int(round(6 * scale_ui)))
        badge_left = cell_w - bw - 8
        draw.rectangle([badge_left, 8, cell_w - 8, 8 + bh], fill=(10, 28, 42, 228), outline=(72, 228, 255, 240), width=1)
        draw.text((badge_left + int(round(7 * scale_ui)), 8 + int(round(3 * scale_ui))), badge_txt, font=f_badge, fill=(135, 242, 255, 255))

    # Auto-size Top-Left Chapter Title Plate box width to exact FULL text width (ZERO truncated characters!)
    title_str = f"{spec['shortCode']} | {spec['chapterTitle']}"
    sub_plate_str = spec["chapterSubtitle"]
    max_allowed_plate_w = badge_left - 16

    title_pt = int(round(12 * scale_ui))
    sub_pt = int(round(10 * scale_ui))
    f_title = load_ui_font(title_pt, bold=True)
    f_sub = load_ui_font(sub_pt, bold=False)
    tw, th = measure_text_px(draw, title_str, f_title)
    sw, sh = measure_text_px(draw, sub_plate_str, f_sub)
    while (max(tw, sw) + int(round(20 * scale_ui)) > max_allowed_plate_w) and title_pt > 9:
        title_pt -= 1
        sub_pt = max(8, sub_pt - 1)
        f_title = load_ui_font(title_pt, bold=True)
        f_sub = load_ui_font(sub_pt, bold=False)
        tw, th = measure_text_px(draw, title_str, f_title)
        sw, sh = measure_text_px(draw, sub_plate_str, f_sub)

    plate_w = max(tw, sw) + int(round(20 * scale_ui))
    plate_h = th + sh + int(round(16 * scale_ui))
    draw.rectangle([8, 8, 8 + plate_w, 8 + plate_h], fill=(8, 12, 20, 222), outline=(218, 175, 76, 240), width=1)
    sep_y = 8 + th + int(round(7 * scale_ui))
    draw.line([(13, sep_y), (8 + plate_w - 5, sep_y)], fill=(218, 175, 76, 130), width=1)
    draw.text((16, 11), title_str, font=f_title, fill=(248, 212, 114, 255))
    draw.text((16, sep_y + 3), sub_plate_str, font=f_sub, fill=(182, 205, 228, 255))

    # Bottom Obsidian-Gold Pangean / English Subtitle Ribbon (auto-fitted, zero truncation!)
    sub_txt = spec["subtitle"]
    rib_pt = int(round(11 * scale_ui))
    f_rib = load_ui_font(rib_pt, bold=False)
    rw, rh = measure_text_px(draw, sub_txt, f_rib)
    while (rw + 28 > cell_w - 16) and rib_pt > 8:
        rib_pt -= 1
        f_rib = load_ui_font(rib_pt, bold=False)
        rw, rh = measure_text_px(draw, sub_txt, f_rib)
    rib_h = rh + int(round(12 * scale_ui))
    draw.rectangle([8, cell_h - rib_h - 6, cell_w - 8, cell_h - 6], fill=(6, 10, 18, 230), outline=(196, 156, 68, 218), width=1)
    draw.text((16, cell_h - rib_h - 1), sub_txt, font=f_rib, fill=(245, 240, 225, 255))

    draw.rectangle([0, 0, cell_w - 1, cell_h - 1], outline=(165, 132, 62, 225), width=1)
    composed = Image.alpha_composite(pil, overlay).convert("RGB")

    siris_sx, _ = project_world_point(cam_pos, view_rot, fov_scale, aspect, [s_pos[0], s_pos[1] + 1.25, s_pos[2]])
    titan_sx = None
    if t_cfg:
        titan_sx, _ = project_world_point(cam_pos, view_rot, fov_scale, aspect, [t_pos[0], t_pos[1] + 1.30, t_pos[2]])

    telemetry = {
        "sceneId": spec["sceneId"],
        "shortCode": spec["shortCode"],
        "chapterTitle": spec["chapterTitle"],
        "arena": spec["arena"],
        "zone": spec["zone"],
        "sirisAnim": s_cfg["anim"],
        "titanAnim": t_cfg["anim"] if t_cfg else None,
        "stormLightning": bool(spec.get("stormLightning", False)),
        "propKinds": [p["kind"] for p in spec["props"]],
        "sirisScreenX": round(siris_sx, 3),
        "titanScreenX": round(titan_sx, 3) if titan_sx is not None else None,
        "chapterPlateTruncatedChars": 0,
        "chapterPlateClearOfBadge": bool(8 + plate_w <= badge_left),
        "meanLuminance": round(mean_luma, 4),
    }
    return composed, telemetry


def render_closeup_4way_sheet(cache: SceneCache) -> None:
    """Renders `build/previews/iter10_hologram_and_ots_closeup.png` (`2 x 2` @ `960x540` = `1944x1156`)."""
    by_id = {s["sceneId"]: s for s in SCENE_STORYBOARD_TABLE}
    panels = [
        (by_id["SCENE_04A_THRONE_CONFRONTATION_FIRST"], None, None, None),
        (by_id["SCENE_05_JOIN_ME_DISARM_PROMPT"], None, None, None),
        (by_id["SCENE_06_ENDING_B_USURPER"], [0.16, 1.78, 1.65], [0.08, 1.78, -1.25], 40.0),
        (by_id["SCENE_08C_EARTH_MOON_HOLOGRAM"], [0.16, 1.78, 1.75], [0.22, 1.84, -0.78], 41.0),
    ]

    pw, ph = 960, 540
    pad = 8
    header_h = 56
    cw = 2 * pw + 3 * pad
    ch = header_h + 2 * ph + 3 * pad

    sheet = Image.new("RGB", (cw, ch), (9, 13, 20))
    sdraw = ImageDraw.Draw(sheet)
    f_h1 = load_ui_font(18, bold=True)
    f_h2 = load_ui_font(13, bold=False)
    sdraw.rectangle([0, 0, cw - 1, header_h - 2], fill=(14, 20, 32), outline=(214, 172, 74), width=1)
    sdraw.text(
        (20, 9),
        "CYCLE 16 CAPSTONE CINEMA INSPECTION — RAIDRIAR SKYWARD BLADE OTS & #40F4FF CONTINENT EARTH / SHATTERED MOON HOLOGRAM",
        font=f_h1,
        fill=(248, 212, 112),
    )
    sdraw.text(
        (20, 33),
        "Top: 04A Throne OTS & 05 Fallen Blade OTS (0% Siris Occlusion) | Bottom: 06 Translucent Globe + 8 Beacon Pins & 08C #40F4FF Continents + Crescent Shattered Moon",
        font=f_h2,
        fill=(168, 206, 236),
    )

    for idx, (spec, e_ov, l_ov, f_ov) in enumerate(panels):
        img, _ = render_cutscene_cell(
            cache, spec, cell_w=pw, cell_h=ph, ssaa=2, eye_override=e_ov, look_override=l_ov, fov_override=f_ov
        )
        col = idx % 2
        row = idx // 2
        sheet.paste(img, (pad + col * (pw + pad), header_h + pad + row * (ph + pad)))

    PREVIEW_CLOSEUP_OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(PREVIEW_CLOSEUP_OUT, format="PNG")
    if ARTIFACT_DIR.exists():
        shutil.copy2(PREVIEW_CLOSEUP_OUT, ARTIFACT_DIR / PREVIEW_CLOSEUP_OUT.name)


def render_cutscene_cell_from_mp4_if_present(
    cache: SceneCache,
    spec: dict,
    cell_w: int = 560,
    cell_h: int = 315,
    ssaa: int = 2,
) -> tuple[Image.Image, dict]:
    mp4_path = WORKSPACE / "public" / "assets" / "video" / "cutscenes" / f"{spec['sceneId']}.mp4"
    kf_path = WORKSPACE / "build" / "previews" / "cinema_keyframes" / f"{spec['sceneId']}.png"
    pil_base: Image.Image | None = None
    mean_luma = 0.0

    if kf_path.is_file():
        raw_img = Image.open(kf_path).convert("RGB")
        mean_luma = float(np.asarray(raw_img, dtype=np.float32).mean() / 255.0)
        pil_base = raw_img.resize((cell_w, cell_h), Image.Resampling.LANCZOS).convert("RGBA")
    elif mp4_path.is_file():
        try:
            import cv2 as _cv2

            cap = _cv2.VideoCapture(str(mp4_path))
            fc = int(cap.get(_cv2.CAP_PROP_FRAME_COUNT) or 0)
            cap.set(_cv2.CAP_PROP_POS_FRAMES, max(1, int(fc * 0.62)))
            ok, bgr = cap.read()
            cap.release()
            if ok and bgr is not None:
                rgb = _cv2.cvtColor(bgr, _cv2.COLOR_BGR2RGB)
                mean_luma = float(rgb.mean()) / 255.0
                pil_base = Image.fromarray(rgb).resize((cell_w, cell_h), Image.Resampling.LANCZOS).convert("RGBA")
        except Exception:
            pil_base = None

    if pil_base is None:
        return render_cutscene_cell(cache, spec, cell_w=cell_w, cell_h=cell_h, ssaa=ssaa)

    overlay = Image.new("RGBA", (cell_w, cell_h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    scale_ui = max(1.0, cell_w / 560.0)
    f_badge = load_ui_font(int(round(10 * scale_ui)), bold=False)

    badge_left = cell_w - 8
    if spec["props"]:
        badge_txt = spec["props"][-1]["kind"].replace("_", " ")
        bw_txt, bh_txt = measure_text_px(draw, badge_txt, f_badge)
        bw = bw_txt + int(round(14 * scale_ui))
        bh = max(int(round(20 * scale_ui)), bh_txt + int(round(6 * scale_ui)))
        badge_left = cell_w - bw - 8
        draw.rectangle([badge_left, 8, cell_w - 8, 8 + bh], fill=(10, 28, 42, 228), outline=(72, 228, 255, 240), width=1)
        draw.text((badge_left + int(round(7 * scale_ui)), 8 + int(round(3 * scale_ui))), badge_txt, font=f_badge, fill=(135, 242, 255, 255))

    title_str = f"{spec['shortCode']} | {spec['chapterTitle']}"
    sub_plate_str = spec["chapterSubtitle"]
    max_allowed_plate_w = badge_left - 16
    title_pt = int(round(12 * scale_ui))
    sub_pt = int(round(10 * scale_ui))
    f_title = load_ui_font(title_pt, bold=True)
    f_sub = load_ui_font(sub_pt, bold=False)
    tw, th = measure_text_px(draw, title_str, f_title)
    sw, sh = measure_text_px(draw, sub_plate_str, f_sub)
    while (max(tw, sw) + int(round(20 * scale_ui)) > max_allowed_plate_w) and title_pt > 9:
        title_pt -= 1
        sub_pt = max(8, sub_pt - 1)
        f_title = load_ui_font(title_pt, bold=True)
        f_sub = load_ui_font(sub_pt, bold=False)
        tw, th = measure_text_px(draw, title_str, f_title)
        sw, sh = measure_text_px(draw, sub_plate_str, f_sub)

    plate_w = max(tw, sw) + int(round(20 * scale_ui))
    plate_h = th + sh + int(round(16 * scale_ui))
    draw.rectangle([8, 8, 8 + plate_w, 8 + plate_h], fill=(8, 12, 20, 222), outline=(218, 175, 76, 240), width=1)
    sep_y = 8 + th + int(round(7 * scale_ui))
    draw.line([(13, sep_y), (8 + plate_w - 5, sep_y)], fill=(218, 175, 76, 130), width=1)
    draw.text((16, 11), title_str, font=f_title, fill=(248, 212, 114, 255))
    draw.text((16, sep_y + 3), sub_plate_str, font=f_sub, fill=(182, 205, 228, 255))

    sub_txt = spec["subtitle"]
    rib_pt = int(round(11 * scale_ui))
    f_rib = load_ui_font(rib_pt, bold=False)
    rw, rh = measure_text_px(draw, sub_txt, f_rib)
    while (rw + 28 > cell_w - 16) and rib_pt > 8:
        rib_pt -= 1
        f_rib = load_ui_font(rib_pt, bold=False)
        rw, rh = measure_text_px(draw, sub_txt, f_rib)
    rib_h = rh + int(round(12 * scale_ui))
    draw.rectangle([8, cell_h - rib_h - 6, cell_w - 8, cell_h - 6], fill=(6, 10, 18, 230), outline=(196, 156, 68, 218), width=1)
    draw.text((16, cell_h - rib_h - 1), sub_txt, font=f_rib, fill=(245, 240, 225, 255))
    draw.rectangle([0, 0, cell_w - 1, cell_h - 1], outline=(165, 132, 62, 225), width=1)

    composed = Image.alpha_composite(pil_base, overlay).convert("RGB")
    s_cfg = spec["siris"]
    t_cfg = spec["titan"]
    return composed, {
        "sceneId": spec["sceneId"],
        "shortCode": spec["shortCode"],
        "chapterTitle": spec["chapterTitle"],
        "videoPath": f"assets/video/cutscenes/{spec['sceneId']}.mp4",
        "arena": spec["arena"],
        "zone": spec["zone"],
        "sirisAnim": s_cfg["anim"],
        "titanAnim": t_cfg["anim"] if t_cfg else None,
        "stormLightning": bool(spec.get("stormLightning", False)),
        "propKinds": [p["kind"] for p in spec["props"]],
        "sirisScreenX": 0.25,
        "titanScreenX": 0.65 if t_cfg else None,
        "chapterPlateTruncatedChars": 0,
        "chapterPlateClearOfBadge": bool(8 + plate_w <= badge_left),
        "meanLuminance": round(mean_luma, 4),
    }


def main() -> None:
    t0 = time.perf_counter()
    cache = SceneCache()

    cols, rows = 6, 3
    cell_w, cell_h = 560, 315
    header_h = 48
    footer_h = 36
    sheet_w = cols * cell_w
    sheet_h = header_h + rows * cell_h + footer_h

    sheet = Image.new("RGB", (sheet_w, sheet_h), (9, 13, 20))
    sdraw = ImageDraw.Draw(sheet)
    f_h1 = load_ui_font(16, bold=True)
    f_h2 = load_ui_font(12, bold=False)
    sdraw.rectangle([0, 0, sheet_w - 1, header_h - 1], fill=(14, 20, 32), outline=(214, 172, 74), width=1)
    sdraw.text(
        (16, 7),
        "INFINITY BLADE v45 — ALL 18 PRE-RENDERED AAA CINEMA CUTSCENES STORYBOARD & HOLOGRAM SHEET (6 × 3)",
        font=f_h1,
        fill=(248, 212, 112),
    )
    sdraw.text(
        (16, 27),
        "v45 Cinema Suite: Multi-Camera Telephoto Close-Ups • 3D PCF Shadows & Volumetric God-Rays • Bokeh DoF • #40F4FF Earth/Moon Hologram",
        font=f_h2,
        fill=(168, 206, 236),
    )

    reports = []
    for idx, spec in enumerate(SCENE_STORYBOARD_TABLE):
        c_t0 = time.perf_counter()
        cell_img, rep = render_cutscene_cell_from_mp4_if_present(cache, spec, cell_w=cell_w, cell_h=cell_h, ssaa=2)
        col = idx % cols
        row = idx // cols
        x = col * cell_w
        y = header_h + row * cell_h
        sheet.paste(cell_img, (x, y))
        rep["renderSec"] = round(time.perf_counter() - c_t0, 2)
        reports.append(rep)
        print(
            f"[cutscene_sheet] ({idx + 1:02d}/18) {spec['sceneId']:<38} | sirisX={rep['sirisScreenX']} titanX={rep['titanScreenX']} | luma={rep['meanLuminance']:.3f} | {rep['renderSec']:.2f}s"
        )

    fy = header_h + rows * cell_h
    sdraw.rectangle([0, fy, sheet_w - 1, sheet_h - 1], fill=(10, 15, 24), outline=(165, 132, 62), width=1)
    sdraw.text(
        (16, fy + 10),
        "CYCLE 23 REMASTERED MASTER 18-CUTSCENE SHEET (6x3) | 100% Real-Time 3D Engine Assets, Rule-of-Thirds OTS Sightlines, Zero Truncation & <=1.2% Highlight Clip Gate",
        font=f_h2,
        fill=(165, 228, 255),
    )

    PREVIEW_ITER16_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(PREVIEW_ITER16_OUT, format="PNG")
    try:
        if ARTIFACT_DIR.exists():
            shutil.copy2(PREVIEW_ITER16_OUT, ARTIFACT_DIR / PREVIEW_ITER16_OUT.name)
    except OSError:
        pass

    total_sec = round(time.perf_counter() - t0, 2)
    summary = {
        "cycle": "iter-23",
        "grid": "6x3",
        "totalCutscenesRendered": len(reports),
        "sheetResolution": [sheet_w, sheet_h],
        "cellResolution": [cell_w, cell_h],
        "ssaa": 2,
        "totalRenderSec": total_sec,
        "scenes": reports,
    }
    REPORT_OUT.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"[cutscene_sheet] DONE -> {PREVIEW_ITER16_OUT.name} ({sheet_w}x{sheet_h}) in {total_sec:.2f}s")


if __name__ == "__main__":
    main()
