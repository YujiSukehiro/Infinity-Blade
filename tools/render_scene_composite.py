#!/usr/bin/env python3
"""
V2 AAA Multi-Actor 3D Gameplay & Store Portrait Scene Compositor (`tools/render_scene_composite.py`)

Renders 4 high-definition 1280x720 (2x2 SSAA = 2560x1440 internal) frames matching V2 `Three.js`
+ `CameraChoreographer` (`camera_rails.js`) + AI Equirectangular Skybox Panoramas (`2048x1024`):
  1. `build/previews/final_scene_01_throne_duel.png` (`NODE_11` Throne Room: Lower-Left Siris vs Raidriar)
  2. `build/previews/final_scene_02_courtyard_brute.png` (`NODE_02` Courtyard Bridge: Siris vs Marrow Fiend w/ Storm Cliffs & Wet Flagstone Puddles)
  3. `build/previews/final_scene_03_rebirth_zeromech.png` (`NODE_18` Rebirth Bay: Low-Angle 50deg FOV Siris vs Towering Zero Mech)
  4. `build/previews/final_scene_04_store_portrait.png` (Full-Bleed Right-58% 3D Inventory/Store Portrait of Siris against Storm Cliffs Skybox)
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image, ImageDraw
from scipy import ndimage

TOOLS_DIR = Path(__file__).resolve().parent
WORKSPACE = TOOLS_DIR.parent
sys.path.insert(0, str(TOOLS_DIR))

from render_glb_preview import (
    LoadedGLBScene,
    load_scene_from_path_or_bytes,
    make_solid_tex,
    sample_tex_bilinear,
    trs_to_mat4,
)

BONE_HEAD = 5
BONE_SHIELD_L = 10
BONE_WEAPON_R = 15

ZONE_LIGHTING = {
    "ZONE_C": {
        "sun_dir": np.array([-0.22, 0.84, 0.49], dtype=np.float32),
        "sun_col": np.array([2.50, 2.38, 2.10], dtype=np.float32),
        "sky_col": np.array([0.165, 0.235, 0.315], dtype=np.float32),
        "rim_col": np.array([0.85, 0.96, 1.08], dtype=np.float32),
        "fog_col": np.array([0.18, 0.24, 0.31], dtype=np.float32),
        "fog_density": 0.0065,
        "panorama": "assets/textures/sky_throne_golden.webp",
        "sky_exposure": 1.05,
        "point_lights": [
            (np.array([-3.0, 2.2, -3.5], dtype=np.float32), np.array([2.2, 1.85, 1.35], dtype=np.float32)),
            (np.array([3.0, 2.2, -3.5], dtype=np.float32), np.array([2.2, 1.85, 1.35], dtype=np.float32)),
        ],
    },
    "ZONE_A": {
        "sun_dir": np.array([-0.54, 0.48, 0.69], dtype=np.float32),
        "sun_col": np.array([2.35, 2.16, 1.79], dtype=np.float32),
        "sky_col": np.array([0.135, 0.205, 0.265], dtype=np.float32),
        "rim_col": np.array([0.76, 0.90, 1.02], dtype=np.float32),
        "fog_col": np.array([0.28, 0.33, 0.39], dtype=np.float32),
        "fog_density": 0.0080,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 1.0,
        "point_lights": [
            (np.array([-2.4, 2.5, -5.2], dtype=np.float32), np.array([2.4, 1.35, 0.52], dtype=np.float32)),
            (np.array([2.4, 2.5, -5.2], dtype=np.float32), np.array([2.4, 1.35, 0.52], dtype=np.float32)),
        ],
    },
    "ZONE_D_REBIRTH": {
        "sun_dir": np.array([0.14, 0.88, 0.45], dtype=np.float32),
        "sun_col": np.array([1.76, 2.02, 2.15], dtype=np.float32),
        "sky_col": np.array([0.055, 0.105, 0.165], dtype=np.float32),
        "rim_col": np.array([0.48, 0.92, 1.15], dtype=np.float32),
        "fog_col": np.array([0.035, 0.075, 0.115], dtype=np.float32),
        "fog_density": 0.013,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.85,
        "point_lights": [
            (np.array([0.8, 3.8, -1.2], dtype=np.float32), np.array([2.8, 3.2, 3.6], dtype=np.float32)),
            (np.array([-3.4, 1.8, -2.4], dtype=np.float32), np.array([1.1, 3.4, 0.85], dtype=np.float32)),
            (np.array([3.4, 1.8, -2.4], dtype=np.float32), np.array([1.1, 3.4, 0.85], dtype=np.float32)),
        ],
    },
    "ZONE_STORE_STORM": {
        "sun_dir": np.array([-0.46, 0.58, 0.67], dtype=np.float32),
        "sun_col": np.array([2.35, 2.38, 2.48], dtype=np.float32),
        "sky_col": np.array([0.14, 0.21, 0.29], dtype=np.float32),
        "rim_col": np.array([0.85, 0.98, 1.15], dtype=np.float32),
        "fog_col": np.array([0.20, 0.27, 0.35], dtype=np.float32),
        "fog_density": 0.002,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.95,
        "point_lights": [
            (np.array([1.2, 9.8, 1.6], dtype=np.float32), np.array([2.0, 2.15, 2.4], dtype=np.float32)),
        ],
    },
}


def load_equirect_panorama_linear(rel_path: str) -> np.ndarray:
    p = WORKSPACE / "public" / rel_path
    if not p.exists():
        return np.full((256, 512, 4), 0.2, dtype=np.float32)
    img = Image.open(p).convert("RGBA")
    srgb = np.asarray(img, dtype=np.float32) / 255.0
    lin = np.empty_like(srgb)
    lin[..., :3] = np.power(np.clip(srgb[..., :3], 0.0, 1.0), 2.2)
    lin[..., 3] = 1.0
    return np.ascontiguousarray(lin, dtype=np.float32)


def fill_equirect_skybox(
    fb_hdr: np.ndarray,
    pano_lin: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    exposure: float = 1.0,
    yaw_offset: float = 0.0,
) -> None:
    """Projects the 2048x1024 equirectangular zone panorama onto the HDR background buffer."""
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)
    ndc_x = (np.linspace(0.5 / W, 1.0 - 0.5 / W, W, dtype=np.float32) * 2.0 - 1.0) * (aspect / fov_scale)
    ndc_y = (1.0 - np.linspace(0.5 / H, 1.0 - 0.5 / H, H, dtype=np.float32) * 2.0) / fov_scale

    # Camera space ray = [ndc_x, ndc_y, -1], world ray = cam_ray @ view_rot
    rx_c = np.broadcast_to(ndc_x[None, :], (H, W))
    ry_c = np.broadcast_to(ndc_y[:, None], (H, W))
    rz_c = np.full((H, W), -1.0, dtype=np.float32)
    cam_rays = np.stack([rx_c, ry_c, rz_c], axis=-1)
    world_rays = cam_rays @ view_rot
    world_rays /= np.linalg.norm(world_rays, axis=-1, keepdims=True) + 1e-8

    az = np.arctan2(world_rays[..., 0], -world_rays[..., 2]) + yaw_offset
    u = (az / (2.0 * math.pi) + 0.5) % 1.0
    v = np.arccos(np.clip(world_rays[..., 1], -1.0, 1.0)) / math.pi

    ph, pw, _ = pano_lin.shape
    px = np.clip((u * (pw - 1)).astype(np.int32), 0, pw - 1)
    py = np.clip((v * (ph - 1)).astype(np.int32), 0, ph - 1)
    fb_hdr[...] = pano_lin[py, px, :3] * exposure


@njit(cache=True)
def rasterize_scene_drawcall(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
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
    pano_tex: np.ndarray,
    base_factor: np.ndarray,
    metal_factor: float,
    rough_factor: float,
    emissive_factor: np.ndarray,
    has_orm_tex: bool,
    has_normal_tex: bool,
    double_sided: bool,
    rim_strength: float,
    cam_pos: np.ndarray,
    fov_scale: float,
    near_clip: float,
    sun_dir_raw: np.ndarray,
    sun_col: np.ndarray,
    sky_col: np.ndarray,
    rim_col: np.ndarray,
    fog_col: np.ndarray,
    fog_density: float,
    foot_a: np.ndarray,
    foot_b: np.ndarray,
) -> None:
    height, width, _ = fb_hdr.shape
    aspect = float(width) / float(height)

    sun_len = math.sqrt(sun_dir_raw[0] ** 2 + sun_dir_raw[1] ** 2 + sun_dir_raw[2] ** 2) + 1e-8
    sun_dir = sun_dir_raw / sun_len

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

                albedo_r = ar * base_factor[0]
                albedo_g = ag * base_factor[1]
                albedo_b = ab * base_factor[2]

                if has_orm_tex:
                    or_r, or_g, or_b, _ = sample_tex_bilinear(orm_tex, u, v)
                    ao = or_r if or_r > 0.02 else 1.0
                    rough = min(1.0, max(0.06, or_g * rough_factor))
                    metal = min(1.0, max(0.0, or_b * metal_factor))
                else:
                    ao = 1.0
                    rough = min(1.0, max(0.06, rough_factor))
                    metal = min(1.0, max(0.0, metal_factor))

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
                    bx, by, bz = (ny * tz - nz * ty) * tw, (nz * tx - nx * tz) * tw, (nx * ty - ny * tx) * tw
                    wx = tx * mnx + bx * mny + nx * mnz
                    wy = ty * mnx + by * mny + ny * mnz
                    wz = tz * mnx + bz * mny + nz * mnz
                    wl = math.sqrt(wx * wx + wy * wy + wz * wz) + 1e-8
                    nx, ny, nz = wx / wl, wy / wl, wz / wl

                wpx = pw0 * v_world[i0, 0] + pw1 * v_world[i1, 0] + pw2 * v_world[i2, 0]
                wpy = pw0 * v_world[i0, 1] + pw1 * v_world[i1, 1] + pw2 * v_world[i2, 1]
                wpz = pw0 * v_world[i0, 2] + pw1 * v_world[i1, 2] + pw2 * v_world[i2, 2]

                dx_c = cam_pos[0] - wpx
                dy_c = cam_pos[1] - wpy
                dz_c = cam_pos[2] - wpz
                cam_dist = math.sqrt(dx_c * dx_c + dy_c * dy_c + dz_c * dz_c) + 1e-8
                vx, vy, vz = dx_c / cam_dist, dy_c / cam_dist, dz_c / cam_dist

                hx, hy, hz = vx + sun_dir[0], vy + sun_dir[1], vz + sun_dir[2]
                hl = math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-8
                hx, hy, hz = hx / hl, hy / hl, hz / hl

                ndotl = max(0.0, nx * sun_dir[0] + ny * sun_dir[1] + nz * sun_dir[2])
                ndotv = max(0.001, nx * vx + ny * vy + nz * vz)
                ndoth = max(0.0, nx * hx + ny * hy + nz * hz)

                a = rough * rough
                a2 = a * a
                denom = ndoth * ndoth * (a2 - 1.0) + 1.0
                D = a2 / (math.pi * denom * denom + 1e-6)
                k = ((rough + 1.0) ** 2) * 0.125
                G = (ndotv / (ndotv * (1.0 - k) + k)) * (ndotl / (ndotl * (1.0 - k) + k))

                f0_r = 0.04 * (1.0 - metal) + albedo_r * metal
                f0_g = 0.04 * (1.0 - metal) + albedo_g * metal
                f0_b = 0.04 * (1.0 - metal) + albedo_b * metal
                fres = (1.0 - max(0.0, vx * hx + vy * hy + vz * hz)) ** 5
                fr = f0_r + (1.0 - f0_r) * fres
                fg = f0_g + (1.0 - f0_g) * fres
                fb = f0_b + (1.0 - f0_b) * fres

                spec_scale = (D * G) / (4.0 * ndotv * max(ndotl, 0.001) + 1e-5)
                spec_r = fr * spec_scale * ndotl * sun_col[0]
                spec_g = fg * spec_scale * ndotl * sun_col[1]
                spec_b = fb * spec_scale * ndotl * sun_col[2]

                # Sample Equirectangular AI Panorama for authentic environment reflections (puddles & steel!)
                rx = -vx + 2.0 * ndotv * nx
                ry = -vy + 2.0 * ndotv * ny
                rz = -vz + 2.0 * ndotv * nz
                ru = (math.atan2(rx, -rz) / (2.0 * math.pi) + 0.5) % 1.0
                rv = math.acos(min(1.0, max(-1.0, ry))) / math.pi
                pr, pg, pb, _ = sample_tex_bilinear(pano_tex, ru, 1.0 - rv)

                # Cycle 20 (`gold_02`): Distinct Specular Rainwater Puddle Basins on Wet Exterior Walkway Flagstones!
                puddle_amt = 0.0
                if ny > 0.85 and metal < 0.25:
                    if rough < 0.34:
                        puddle_amt = max(puddle_amt, min(1.0, (0.34 - rough) / 0.24))
                    if wpy < 0.16 and sun_dir[2] < -0.45:
                        pw1 = math.sin(wpx * 1.78 + wpz * 1.16) * math.cos(wpx * 1.26 - wpz * 1.58)
                        pw2 = 0.52 * math.sin(wpx * 3.45 - wpz * 2.70 + 0.7)
                        basin_raw = 0.50 + 0.44 * (pw1 + pw2)
                        if basin_raw > 0.54:
                            puddle_amt = max(puddle_amt, min(1.0, (basin_raw - 0.54) / 0.20))

                is_wet_puddle = puddle_amt > 0.01
                if is_wet_puddle:
                    albedo_r *= 1.0 - 0.44 * puddle_amt
                    albedo_g *= 1.0 - 0.44 * puddle_amt
                    albedo_b *= 1.0 - 0.42 * puddle_amt
                    rough = min(rough, 0.048 + 0.14 * (1.0 - puddle_amt))
                    env_s = (1.72 - rough * 0.75) * (0.45 + 0.55 * ao)
                    puddle_f = min(0.90, (0.28 + 0.70 * ((1.0 - ndotv) ** 2.1)) * puddle_amt)
                    f0_r = max(f0_r, puddle_f)
                    f0_g = max(f0_g, puddle_f * 0.96)
                    f0_b = max(f0_b, puddle_f * 0.86)
                else:
                    env_s = ((max(0.0, 1.0 - rough * 0.82)) ** 1.45) * 0.72 * ao
                env_r = (pr * 0.94 + sky_col[0] * 0.32) * env_s
                env_g = (pg * 0.94 + sky_col[1] * 0.32) * env_s
                env_b = (pb * 0.94 + sky_col[2] * 0.32) * env_s

                # Cycle 14/20: Clamped Grazing Fresnel Rim Polish + Golden-Hour Colonnade Arch Intrados Rim Bounce!
                rim_smooth = max(0.0, 1.0 - rough)
                rim_mask = ((1.0 - ndotv) ** 3.8) * min(1.0, max(0.0, 0.35 + 0.65 * (1.0 - ndotl))) * (0.25 + 0.75 * rim_smooth)
                rim_s = rim_strength * (0.42 + 0.58 * metal)
                arch_sunset_rim = 0.0
                if sun_dir[2] < -0.45 and wpx > 0.45 and wpy > 0.30:
                    arch_sunset_rim = min(0.22, ((1.0 - ndotv) ** 2.4) * max(0.0, nx * -0.65 + nz * 0.55 + 0.35) * 0.24)
                add_rim_r = min(0.26, rim_col[0] * (rim_mask * rim_s + arch_sunset_rim))
                add_rim_g = min(0.20, rim_col[1] * (rim_mask * rim_s + arch_sunset_rim * 0.82))
                add_rim_b = min(0.12, rim_col[2] * (rim_mask * rim_s + arch_sunset_rim * 0.52))

                ground_ao = 1.0
                if foot_a[1] > -100.0 and abs(wpy - foot_a[1]) < 0.24:
                    r_p = math.hypot(wpx - foot_a[0], wpz - foot_a[2])
                    r_b1 = math.hypot((wpx - (foot_a[0] - 0.22)) / 0.24, (wpz - (foot_a[2] + 0.08)) / 0.30)
                    r_b2 = math.hypot((wpx - (foot_a[0] + 0.22)) / 0.24, (wpz - (foot_a[2] - 0.08)) / 0.30)
                    boot_a = min(1.0, min(r_b1, r_b2))
                    stance_a = min(1.0, r_p / 0.72)
                    ground_ao = min(ground_ao, max(0.14, min(stance_a, 0.14 + 0.86 * (boot_a ** 1.6))))
                if foot_b[1] > -100.0 and abs(wpy - foot_b[1]) < 0.26:
                    r_t = math.hypot(wpx - foot_b[0], wpz - foot_b[2])
                    r_tb1 = math.hypot((wpx - (foot_b[0] - 0.28)) / 0.28, (wpz - (foot_b[2] + 0.10)) / 0.34)
                    r_tb2 = math.hypot((wpx - (foot_b[0] + 0.28)) / 0.28, (wpz - (foot_b[2] - 0.10)) / 0.34)
                    boot_b = min(1.0, min(r_tb1, r_tb2))
                    stance_b = min(1.0, r_t / 0.94)
                    ground_ao = min(ground_ao, max(0.14, min(stance_b, 0.14 + 0.86 * (boot_b ** 1.6))))

                spec_occ = 0.25 + 0.75 * ground_ao
                hemi = ny * 0.5 + 0.5
                amb_scale = (0.74 + 0.62 * hemi) * ao * ground_ao
                kd = 1.0 - metal

                # Cycle 18 Candidate #4: Crisp raking Gothic bridge parapet baluster shadow striations on sunlit bridge flagstones!
                sun_shadow = ground_ao
                if wpy < 0.24 and ny > 0.72 and sun_dir[0] > 0.45 and sun_dir[2] > 0.50:
                    # Sun from (+X, +Y, +Z) rakes shadows from the x = +3.62m open-arch Gothic balustrade across the bridge deck
                    dx_rail = 3.62 - wpx
                    if 0.05 < dx_rail < 5.6:
                        z_rail = wpz + dx_rail * (sun_dir[2] / max(0.2, sun_dir[0]))
                        baluster_phase = math.cos((z_rail / 1.55) * 2.0 * math.pi)
                        pier_phase = math.cos(((z_rail + 0.8) / 5.4) * 2.0 * math.pi)
                        reach_fade = max(0.0, min(1.0, (5.6 - dx_rail) / 2.2))
                        striation = 0.0
                        if baluster_phase > 0.32:
                            striation = max(striation, min(1.0, (baluster_phase - 0.32) * 2.4))
                        if pier_phase > 0.72:
                            striation = max(striation, min(1.0, (pier_phase - 0.72) * 3.5))
                        sun_shadow *= 1.0 - 0.58 * striation * reach_fade

                er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                em_r = er * emissive_factor[0] * 2.5
                em_g = eg * emissive_factor[1] * 2.5
                em_b = eb * emissive_factor[2] * 2.5

                hr = albedo_r * kd * (sky_col[0] * amb_scale + sun_col[0] * ndotl * sun_shadow / math.pi) + (spec_r * sun_shadow + env_r * f0_r) * spec_occ + add_rim_r + em_r
                hg = albedo_g * kd * (sky_col[1] * amb_scale + sun_col[1] * ndotl * sun_shadow / math.pi) + (spec_g * sun_shadow + env_g * f0_g) * spec_occ + add_rim_g + em_g
                hb = albedo_b * kd * (sky_col[2] * amb_scale + sun_col[2] * ndotl * sun_shadow / math.pi) + (spec_b * sun_shadow + env_b * f0_b) * spec_occ + add_rim_b + em_b

                fog_f = min(0.82, max(0.0, 1.0 - math.exp(-((cam_dist * fog_density) ** 1.5))))
                fb_hdr[y, x, 0] = hr * (1.0 - fog_f) + fog_col[0] * fog_f
                fb_hdr[y, x, 1] = hg * (1.0 - fog_f) + fog_col[1] * fog_f
                fb_hdr[y, x, 2] = hb * (1.0 - fog_f) + fog_col[2] * fog_f


def yaw_quat(yaw_rad: float) -> np.ndarray:
    return np.array([0.0, math.sin(yaw_rad * 0.5), 0.0, math.cos(yaw_rad * 0.5)], dtype=np.float32)


def transform_drawcalls(dcs: list[dict], world_mat: np.ndarray, rim_strength: float) -> list[dict]:
    out = []
    rot_m = world_mat[:3, :3]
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
        out.append({
            "v_world": np.ascontiguousarray(new_vw, dtype=np.float32),
            "n_world": np.ascontiguousarray(new_nw, dtype=np.float32),
            "t_world": np.ascontiguousarray(new_tw, dtype=np.float32),
            "uv": dc["uv"],
            "faces": dc["faces"],
            "mat": dc["mat"],
            "rim_strength": rim_strength,
        })
    return out


SOCKET_ALIASES = {
    "WeaponMount.R": ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"],
    "WeaponMountR": ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"],
    "ShieldMount.L": ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"],
    "ShieldMountL": ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"],
    "OffhandMountL": ["OffhandMountL", "OffhandMount.L", "ShieldMountL", "hand_l", "Hand.L"],
    "Head": ["HeadMount", "Head", "head"],
    "HeadMount": ["HeadMount", "Head", "head"],
    "Chest": ["ChestMount", "Chest", "spine_03", "spine_02"],
    "ChestMount": ["ChestMount", "Chest", "spine_03", "spine_02"],
}


def resolve_bone_node(scene: LoadedGLBScene, bone_name: str, canonical_joint_idx: int) -> int:
    name_to_idx: dict[str, int] = {}
    for i, nd in enumerate(scene.gltf.nodes or []):
        if nd.name:
            name_to_idx[nd.name] = i
            stripped = nd.name.replace(".", "")
            if stripped and stripped not in name_to_idx:
                name_to_idx[stripped] = i
    for cand in SOCKET_ALIASES.get(bone_name, [bone_name]):
        if cand in name_to_idx:
            return name_to_idx[cand]
        stripped_cand = cand.replace(".", "")
        if stripped_cand in name_to_idx:
            return name_to_idx[stripped_cand]
    if scene.gltf.skins and canonical_joint_idx < len(scene.gltf.skins[0].joints):
        return scene.gltf.skins[0].joints[canonical_joint_idx]
    return 0


def _build_damascus_steel_tex(size: int = 256) -> tuple[np.ndarray, np.ndarray]:
    """Synthesizes high-contrast watered Damascus gunmetal steel (`#5E646E`) albedo + ORM (`Cycle 21`)."""
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)[:, None]
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)[None, :]
    tau = 2.0 * math.pi
    warp = 0.42 * np.sin(tau * (4.0 * u + 3.0 * v)) + 0.25 * np.cos(tau * (9.0 * u - 7.0 * v))
    fold_a = 0.5 + 0.5 * np.sin(tau * (26.0 * u + 20.0 * v) + 2.9 * warp)
    fold_b = 0.5 + 0.5 * np.cos(tau * (52.0 * u - 38.0 * v) - 2.2 * warp)
    grain = 0.48 + 0.78 * (0.62 * fold_a + 0.38 * fold_b)
    alb = np.ones((size, size, 4), dtype=np.float32)
    # Cool blue-slate Damascus gunmetal steel (`B > G > R` -> crisp watered-steel bands & specular bevels!)
    alb[..., 0] = np.clip(0.28 * grain, 0.02, 0.92)
    alb[..., 1] = np.clip(0.34 * grain, 0.02, 0.92)
    alb[..., 2] = np.clip(0.45 * grain, 0.02, 0.94)
    orm = np.ones((size, size, 4), dtype=np.float32)
    orm[..., 0] = np.clip(0.68 + 0.32 * fold_a, 0.35, 1.0)
    orm[..., 1] = np.clip(0.22 - 0.10 * fold_a, 0.10, 0.36)
    orm[..., 2] = 0.92
    return np.ascontiguousarray(alb, dtype=np.float32), np.ascontiguousarray(orm, dtype=np.float32)


def _apply_damascus_two_tone_calibration(
    body_rel: str,
    all_dcs: list[dict],
    body_dc_count: int,
    helm_rel: str | None,
    shield_rel: str | None,
) -> None:
    """
    Cycle 21 (`gold_03` Damascus Gunmetal-Steel `#5E646E` vs Antiqued-Bronze `#B88D4C` Two-Tone Contrast):
    Grades `siris_arm_04` primary breastplate/couter/pauldron plates & `hlm_26` faceplate into cool watered
    Damascus gunmetal steel (`#5E646E`) while preserving warm antiqued bronze-gold (`#B88D4C`) borders & crown!
    """
    if "siris_arm_04" in body_rel:
        for dc in all_dcs[:body_dc_count]:
            src_alb = dc["mat"]["albedo_tex"]
            src_orm = dc["mat"]["orm_tex"]
            h_t, w_t, _ = src_alb.shape
            vy = np.linspace(0.0, 1.0, h_t, endpoint=False, dtype=np.float32)[:, None]
            ux = np.linspace(0.0, 1.0, w_t, endpoint=False, dtype=np.float32)[None, :]
            tau = 2.0 * math.pi
            warp = 0.40 * np.sin(tau * (5.0 * ux + 4.0 * vy)) + 0.24 * np.cos(tau * (11.0 * ux - 8.0 * vy))
            damascus = 0.5 + 0.5 * np.sin(tau * (34.0 * ux + 25.0 * vy) + 3.1 * warp)
            fine_fold = 0.5 + 0.5 * np.cos(tau * (68.0 * ux - 51.0 * vy) - 2.4 * warp)
            fold_mod = 0.54 + 0.74 * (0.62 * damascus + 0.38 * fine_fold)

            # Separate embossed bronze filigree borders (`local relief ridge` where `lum > 1.14 * local_mean` in warm gold)
            # from smooth primary breastplate, pauldron & couter faces (`cool Damascus gunmetal steel #5E646E`)!
            lum = 0.2126 * src_alb[..., 0] + 0.7152 * src_alb[..., 1] + 0.0722 * src_alb[..., 2]
            local_mean = ndimage.gaussian_filter(lum, sigma=9.0)
            embossed_trim = np.clip((lum / (local_mean + 0.015) - 1.04) * 4.2, 0.0, 1.0)
            warm_ratio = src_alb[..., 0] / np.maximum(src_alb[..., 2], 0.004)
            bronze_mask = (
                np.clip((warm_ratio - 1.32) / 0.22, 0.0, 1.0)
                * np.clip((src_alb[..., 0] - 0.125) / 0.07, 0.0, 1.0)
                * embossed_trim
            )
            # High-contrast cool Damascus gunmetal (`dark #141820` crevices -> `#5E646E` midtones -> `#A8B8CC` bevels)
            # paired with rich warm antiqued bronze-gold (`#B88D4C`) embossed trim!
            norm_lum = np.where(warm_ratio > 1.25, lum * 0.52, lum)
            cavity_gate = np.power(np.clip((norm_lum - 0.011) / 0.086, 0.02, 2.05), 1.42)
            steel_f0 = cavity_gate * fold_mod
            steel_rgb = np.stack(
                [0.31 * steel_f0, 0.38 * steel_f0, 0.50 * steel_f0],
                axis=-1,
            )
            bronze_f0 = np.clip(lum / 0.130, 0.85, 1.90) * (0.88 + 0.24 * damascus)
            bronze_rgb = np.stack(
                [1.18 * bronze_f0, 0.66 * bronze_f0, 0.09 * bronze_f0],
                axis=-1,
            )
            new_alb = src_alb.copy()
            new_alb[..., :3] = np.clip(
                steel_rgb * (1.0 - bronze_mask[..., None]) + bronze_rgb * bronze_mask[..., None],
                0.008,
                0.94,
            )
            oh, ow, _ = src_orm.shape
            oy_idx = np.clip((np.linspace(0.5 / oh, 1.0 - 0.5 / oh, oh) * h_t).astype(np.int32), 0, h_t - 1)[:, None]
            ox_idx = np.clip((np.linspace(0.5 / ow, 1.0 - 0.5 / ow, ow) * w_t).astype(np.int32), 0, w_t - 1)[None, :]
            dam_o = damascus[oy_idx, ox_idx]
            brz_o = bronze_mask[oy_idx, ox_idx]
            new_orm = src_orm.copy()
            new_orm[..., 1] = np.clip(
                (0.19 - 0.06 * dam_o) * (1.0 - brz_o) + 0.21 * brz_o,
                0.10,
                0.42,
            )
            new_orm[..., 2] = np.maximum(new_orm[..., 2], 0.90)
            dc["mat"] = {
                **dc["mat"],
                "albedo_tex": np.ascontiguousarray(new_alb, dtype=np.float32),
                "orm_tex": np.ascontiguousarray(new_orm, dtype=np.float32),
                "has_orm_tex": True,
                "metal_factor": 0.92,
                "rough_factor": 0.92,
            }

    if helm_rel and "hlm_26" in helm_rel:
        dam_alb, dam_orm = _build_damascus_steel_tex(256)
        for dc in all_dcs[body_dc_count:]:
            bf = dc["mat"]["base_factor"]
            # `hlm_26_Shell` had chrome-white base_factor `[0.84, 0.87, 0.88]`; `hlm_26_Trim` had yellow `[1.0, 0.69, 0.0]`
            if bf[0] > 0.70 and bf[2] > 0.70:
                dc["mat"] = {
                    **dc["mat"],
                    "albedo_tex": dam_alb,
                    "orm_tex": dam_orm,
                    "has_orm_tex": True,
                    "base_factor": np.array([1.0, 1.0, 1.0, 1.0], dtype=np.float32),
                    "metal_factor": 0.92,
                    "rough_factor": 0.92,
                }
            elif bf[0] > 0.80 and bf[2] < 0.20:
                dc["mat"] = {
                    **dc["mat"],
                    "base_factor": np.array([0.78, 0.50, 0.19, 1.0], dtype=np.float32),
                    "metal_factor": 0.92,
                    "rough_factor": 0.21,
                }

    if shield_rel and "shd_04" in shield_rel:
        dam_shd_alb, dam_shd_orm = _build_damascus_steel_tex(256)
        for dc in all_dcs[body_dc_count:]:
            bf = dc["mat"]["base_factor"]
            if bf[0] < 0.16 and bf[1] < 0.16 and bf[2] < 0.18 and dc["mat"]["rough_factor"] < 0.75:
                # Upgrade shield face from pitch-black to watered Damascus gunmetal (`#5E646E`) so medallion & rivets pop!
                dc["mat"] = {
                    **dc["mat"],
                    "albedo_tex": dam_shd_alb,
                    "orm_tex": dam_shd_orm,
                    "has_orm_tex": True,
                    "base_factor": np.array([0.72, 0.75, 0.80, 1.0], dtype=np.float32),
                    "metal_factor": 0.90,
                    "rough_factor": 0.95,
                }


def spawn_actor_with_gear(
    body_rel: str,
    pos: list[float],
    face_target: list[float] | None = None,
    yaw_override_rad: float | None = None,
    scale: float = 1.0,
    anim_name: str = "Idle_Combat",
    anim_time: float = 0.0,
    weapon_rel: str | None = None,
    shield_rel: str | None = None,
    offhand_rel: str | None = None,
    helm_rel: str | None = None,
    weapon_cyan_charge: bool = False,
) -> tuple[list[dict], tuple[float, float]]:
    body_scene = load_scene_from_path_or_bytes(WORKSPACE / "public" / body_rel)
    if yaw_override_rad is not None:
        yaw = yaw_override_rad
    elif face_target is not None:
        yaw = math.atan2(face_target[0] - pos[0], face_target[2] - pos[2])
    else:
        yaw = 0.0

    actor_mat = trs_to_mat4(
        np.array(pos, dtype=np.float32),
        yaw_quat(yaw),
        np.array([scale, scale, scale], dtype=np.float32),
    )

    body_dcs, _, _ = body_scene.collect_posed_drawcalls(anim_name, anim_time)
    node_worlds = body_scene.evaluate_world_nodes(anim_name, anim_time)
    all_dcs = transform_drawcalls(body_dcs, actor_mat, rim_strength=0.46)

    solid_white = make_solid_tex((1.0, 1.0, 1.0, 1.0)) if weapon_cyan_charge else None
    for slot_rel, bone_name, bone_idx in [
        (weapon_rel, "WeaponMountR", BONE_WEAPON_R),
        (shield_rel, "ShieldMountL", BONE_SHIELD_L),
        (offhand_rel, "OffhandMountL", BONE_SHIELD_L),
        (helm_rel, "HeadMount", BONE_HEAD),
    ]:
        if not slot_rel:
            continue
        p = WORKSPACE / "public" / slot_rel
        if not p.exists():
            continue
        eq_scene = load_scene_from_path_or_bytes(p)
        eq_dcs, _, _ = eq_scene.collect_posed_drawcalls(None, 0.0)
        b_node = resolve_bone_node(body_scene, bone_name, bone_idx)
        eq_world = actor_mat @ node_worlds[b_node]
        tr_eq = transform_drawcalls(eq_dcs, eq_world, rim_strength=0.52)
        if weapon_cyan_charge and bone_name == "WeaponMountR" and solid_white is not None:
            for wdc in tr_eq:
                # Illuminate ONLY the Infinity Blade's blade/rune core submeshes (preserving dark hilt/grip contrast)
                if np.any(wdc["mat"]["emissive_factor"] > 0.05) or wdc["mat"]["rough_factor"] < 0.34:
                    wdc["mat"] = {
                        **wdc["mat"],
                        "emissive_tex": solid_white,
                        "emissive_factor": np.array([0.08, 1.38, 1.85], dtype=np.float32),
                    }
        all_dcs.extend(tr_eq)

    _apply_damascus_two_tone_calibration(body_rel, all_dcs, len(body_dcs), helm_rel, shield_rel)
    ys = np.concatenate([dc["v_world"][:, 1] for dc in all_dcs[: len(body_dcs)]])
    return all_dcs, (float(ys.min()), float(ys.max()))


def render_gameplay_composite(
    out_path: Path,
    caption: str,
    arena_rel: str | None,
    zone_key: str,
    player_pos: list[float],
    titan_pos: list[float],
    siris_spec: dict,
    titan_spec: dict | None = None,
    is_giant: bool = False,
    is_store_portrait: bool = False,
    out_w: int = 1280,
    out_h: int = 720,
    ssaa: int = 2,
) -> dict:
    t0 = time.perf_counter()
    arena_dcs = []
    if arena_rel and not is_store_portrait:
        arena_scene = load_scene_from_path_or_bytes(WORKSPACE / "public" / arena_rel)
        arena_raw, _, _ = arena_scene.collect_posed_drawcalls(None, 0.0)
        arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.08)

    siris_dcs, siris_y = spawn_actor_with_gear(
        body_rel=siris_spec["body"],
        pos=player_pos,
        face_target=None if is_store_portrait else titan_pos,
        yaw_override_rad=math.radians(-22.0) if is_store_portrait else None,
        scale=1.0,
        anim_name=siris_spec.get("anim", "Idle_Combat"),
        anim_time=siris_spec.get("time", 0.0),
        weapon_rel=siris_spec.get("weapon"),
        shield_rel=siris_spec.get("shield"),
        helm_rel=siris_spec.get("helm"),
    )

    titan_dcs, titan_y = ([], (0.0, 0.0))
    if titan_spec:
        titan_dcs, titan_y = spawn_actor_with_gear(
            body_rel=titan_spec["body"],
            pos=titan_pos,
            face_target=player_pos,
            scale=1.0,
            anim_name=titan_spec.get("anim", "Idle_Combat"),
            anim_time=titan_spec.get("time", 0.0),
            weapon_rel=titan_spec.get("weapon"),
            shield_rel=titan_spec.get("shield"),
            offhand_rel=titan_spec.get("offhand"),
            helm_rel=None,
        )

    p_root = np.array(player_pos, dtype=np.float32)
    t_root = np.array(titan_pos, dtype=np.float32)

    if is_store_portrait:
        # Exact V3.1 `STORE_PORTRAIT` framing (`camera_rails.js`): Siris upper-right w/ full crown headroom
        fov_deg = 38.0
        cam_pos = np.array([p_root[0], p_root[1] + 1.24, p_root[2] + 2.68], dtype=np.float32)
        look_target = np.array([p_root[0] - 0.55, p_root[1] + 1.16, p_root[2]], dtype=np.float32)
    else:
        # Exact V3.1 `NeutralStandoff` framing (`camera_rails.js`):
        fwd_p = t_root - p_root
        fwd_p[1] = 0.0
        fwd_p /= np.linalg.norm(fwd_p) + 1e-8
        right_p = np.cross(fwd_p, np.array([0.0, 1.0, 0.0], dtype=np.float32))
        right_p /= np.linalg.norm(right_p) + 1e-8

        fov_deg = 52.0 if is_giant else 47.0
        eye_y = 0.88 if is_giant else 1.28
        back_m = -1.85 if is_giant else -1.68
        right_m = 0.86 if is_giant else 0.78
        look_bias = -0.14 if is_giant else -0.20
        t_scale = titan_spec["scale"] if titan_spec else 1.0
        sternum_h = 1.95 if is_giant else min(1.62, max(1.18, 1.18 * t_scale))

        cam_pos = p_root + right_p * right_m + np.array([0.0, eye_y, 0.0], dtype=np.float32) + fwd_p * back_m
        look_target = np.array(
            [
                t_root[0] + right_p[0] * look_bias,
                t_root[1] + sternum_h,
                t_root[2] + right_p[2] * look_bias,
            ],
            dtype=np.float32,
        )

    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    W, H = out_w * ssaa, out_h * ssaa
    zl = ZONE_LIGHTING[zone_key]
    pano_lin = load_equirect_panorama_linear(zl["panorama"])

    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fill_equirect_skybox(
        fb_hdr,
        pano_lin,
        view_rot,
        fov_scale,
        exposure=zl["sky_exposure"],
        yaw_offset=0.25 if is_store_portrait else 0.0,
    )
    zbuf = np.full((H, W), np.inf, dtype=np.float32)

    foot_a = np.array([p_root[0], p_root[1], p_root[2]], dtype=np.float32)
    foot_b = np.array([t_root[0], t_root[1], t_root[2]], dtype=np.float32) if titan_spec else np.array([0.0, -999.0, 0.0], dtype=np.float32)

    for group_dcs, nclip in [(arena_dcs, 0.95), (siris_dcs, 0.12), (titan_dcs, 0.12)]:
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
    bright = np.where(lum[..., None] > 0.80, fb_hdr - 0.80, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(6.5 * ssaa, 6.5 * ssaa, 0.0))
    hdr = (fb_hdr + 0.42 * bloom) * 1.06

    vy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None] - 0.5
    vx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :] - 0.5
    vign = np.clip(1.0 - (vx * vx + vy * vy) * 0.78, 0.30, 1.0)
    hdr *= vign[..., None]

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((out_h, ssaa, out_w, ssaa, 3)).mean(axis=(1, 3))

    pil = Image.fromarray(np.clip(srgb * 255.0, 0, 255).astype(np.uint8))
    draw = ImageDraw.Draw(pil)
    info = f"{caption} | FOV={fov_deg:.0f}deg | SirisY=[{siris_y[0]:.2f},{siris_y[1]:.2f}m]"
    if titan_spec:
        info += f" | TitanY=[{titan_y[0]:.2f},{titan_y[1]:.2f}m]"
    draw.rectangle([12, out_h - 28, min(out_w - 12, 24 + len(info) * 6), out_h - 8], fill=(8, 13, 20))
    draw.text((18, out_h - 24), info, fill=(238, 196, 98))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_path, format="PNG")
    dt = time.perf_counter() - t0
    print(f"[render_scene_composite] {out_path.name} rendered in {dt:.2f}s | SirisY={siris_y} | TitanY={titan_y}")
    return {"siris_y": siris_y, "titan_y": titan_y}


def load_node_combat_anchors(
    node_id: str,
    default_player: list[float],
    default_titan: list[float],
) -> tuple[list[float], list[float]]:
    nodes_path = WORKSPACE / "public" / "assets" / "data" / "castle_nodes.json"
    if nodes_path.exists():
        try:
            data = json.loads(nodes_path.read_text("utf-8"))
            nodes = data.get("nodes", data) if isinstance(data, dict) else data
            if isinstance(nodes, list):
                for nd in nodes:
                    if nd.get("id") == node_id:
                        p = nd.get("playerCombatPos") or default_player
                        t = nd.get("titanSpawnPos") or default_titan
                        return list(p), list(t)
        except Exception:
            pass
    return list(default_player), list(default_titan)


def _stamp_finisher_slash_arc_and_sparks_hdr(fb_hdr: np.ndarray, zbuf: np.ndarray, cam_pos: np.ndarray, view_rot: np.ndarray, fov_scale: float) -> None:
    """
    Composites a depth-aware HDR dual-filament Catmull-Rom sword finisher arc (`gold_01` white-gold outer + `#00E5FF`
    cyan inner filament) and 48 razor-tapered 360deg radial impact lance sparks erupting from the Titan's cuirass!
    """
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)
    yy = np.arange(H, dtype=np.float32)[:, None]
    xx = np.arange(W, dtype=np.float32)[None, :]

    def project_pt(wp: list[float]) -> tuple[float, float, float]:
        vc = (np.array(wp, dtype=np.float32) - cam_pos) @ view_rot.T
        zc = max(0.2, float(-vc[2]))
        nx = (float(vc[0]) / zc) * (fov_scale / aspect)
        ny = (float(vc[1]) / zc) * fov_scale
        return (nx * 0.5 + 0.5) * W, (0.5 - ny * 0.5) * H, zc

    # Sweeping right-to-left diagonal finisher arc matching `gold_01_combat_finisher_flourish`
    arc_world = [
        [1.52, 2.02, 0.22],
        [1.02, 2.12, -0.18],
        [0.34, 1.80, -0.56],
        [-0.28, 1.36, -0.88],
        [-0.64, 0.98, -0.96],
        [-0.42, 0.78, -0.78],
    ]
    pts_2d = np.array([project_pt(p) for p in arc_world], dtype=np.float32)

    # Dense cubic-interpolated polyline samples along the 3D finisher ribbon
    t_ctrl = np.linspace(0.0, 1.0, len(pts_2d), dtype=np.float32)
    t_dense = np.linspace(0.0, 1.0, 96, dtype=np.float32)
    sx = np.interp(t_dense, t_ctrl, pts_2d[:, 0])
    sy = np.interp(t_dense, t_ctrl, pts_2d[:, 1])
    sz = np.interp(t_dense, t_ctrl, pts_2d[:, 2])
    # Smooth quadratic spline polish via Gaussian filter on control trajectory
    sx = ndimage.gaussian_filter1d(sx, sigma=3.5, mode="nearest")
    sy = ndimage.gaussian_filter1d(sy, sigma=3.5, mode="nearest")

    scale_px = float(W) / 1920.0
    for k in range(len(t_dense)):
        u = float(t_dense[k])
        env = math.sin(math.pi * min(1.0, max(0.0, u))) ** 0.55
        cx, cy, cz = float(sx[k]), float(sy[k]), float(sz[k])
        rad_o = (46.0 * env + 8.0) * scale_px
        x0 = max(0, int(cx - rad_o * 2.2))
        x1 = min(W, int(cx + rad_o * 2.2))
        y0 = max(0, int(cy - rad_o * 2.2))
        y1 = min(H, int(cy + rad_o * 2.2))
        if x0 >= x1 or y0 >= y1:
            continue
        dx = xx[0:1, x0:x1] - cx
        dy = yy[y0:y1, 0:1] - cy
        d2 = dx * dx + dy * dy
        depth_vis = (zbuf[y0:y1, x0:x1] + 0.25 >= cz).astype(np.float32)

        # Blazing warm-gold outer blade-tip arc (chromatic warm gold -> zero achromatic highlight blowout!)
        w_gold = np.exp(-d2 / (2.0 * ((18.5 * env + 4.0) * scale_px) ** 2)) * env * depth_vis * 0.16
        fb_hdr[y0:y1, x0:x1, 0] += w_gold * 5.6
        fb_hdr[y0:y1, x0:x1, 1] += w_gold * 3.85
        fb_hdr[y0:y1, x0:x1, 2] += w_gold * 1.05

        # Offset inner `#00E5FF` cyan energy filament
        dx_c = dx - 14.0 * scale_px
        dy_c = dy - 22.0 * scale_px
        w_cyan = np.exp(-(dx_c * dx_c + dy_c * dy_c) / (2.0 * ((10.5 * env + 3.0) * scale_px) ** 2)) * env * depth_vis * 0.14
        fb_hdr[y0:y1, x0:x1, 0] += w_cyan * 0.35
        fb_hdr[y0:y1, x0:x1, 1] += w_cyan * 3.65
        fb_hdr[y0:y1, x0:x1, 2] += w_cyan * 5.30

    # Explosive 360deg radial white-gold impact lance sparks off Titan's chest (`[-0.30, 1.32, -0.96]`)
    hx, hy, hz = project_pt([-0.30, 1.32, -0.96])
    rng = np.random.default_rng(1301)
    for i in range(52):
        ang = (i / 52.0) * math.pi * 2.0 + float(rng.uniform(-0.08, 0.08))
        length = float(rng.uniform(85.0, 295.0)) * scale_px
        ca, sa = math.cos(ang), math.sin(ang)
        x0 = max(0, int(min(hx, hx + ca * length) - 10 * scale_px))
        x1 = min(W, int(max(hx, hx + ca * length) + 10 * scale_px))
        y0 = max(0, int(min(hy, hy + sa * length) - 10 * scale_px))
        y1 = min(H, int(max(hy, hy + sa * length) + 10 * scale_px))
        if x0 >= x1 or y0 >= y1:
            continue
        dx = xx[0:1, x0:x1] - hx
        dy = yy[y0:y1, 0:1] - hy
        along = np.clip((dx * ca + dy * sa) / max(1.0, length), 0.0, 1.0)
        perp = np.abs(-dx * sa + dy * ca)
        beam = np.exp(-((perp / (2.1 * scale_px)) ** 2)) * ((1.0 - along) ** 0.75) * (along > 0.048)
        fb_hdr[y0:y1, x0:x1, 0] += beam * 4.5
        fb_hdr[y0:y1, x0:x1, 1] += beam * 2.85
        fb_hdr[y0:y1, x0:x1, 2] += beam * 0.62


def _stamp_throne_godrays_and_lightning_hdr(fb_hdr: np.ndarray, zbuf: np.ndarray) -> None:
    """Adds subtle diagonal storm-arch volumetric sunbeam shafts & distant cloud lightning (`gold_04`)."""
    H, W, _ = fb_hdr.shape
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    xx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
    # Diagonal volumetric shaft streaming from upper-right arch `(0.70, 0.12)` toward Raidriar `(0.56, 0.56)`
    diag = (xx - 0.68) + (yy - 0.18) * 0.42
    shaft_a = np.exp(-((diag / 0.075) ** 2)) * np.clip(1.18 - yy * 1.15, 0.0, 1.0)
    shaft_b = np.exp(-(((diag + 0.11) / 0.055) ** 2)) * np.clip(1.12 - yy * 1.20, 0.0, 1.0)
    sky_mask = np.isinf(zbuf).astype(np.float32)
    vol = (0.48 * shaft_a + 0.32 * shaft_b) * (0.50 + 0.50 * sky_mask)
    fb_hdr[..., 0] += vol * 0.88
    fb_hdr[..., 1] += vol * 1.24
    fb_hdr[..., 2] += vol * 1.64

    # Distant razor-crisp jagged storm lightning bolt in far right arch sky (`x ~ 0.84, y ~ 0.14..0.38`)
    bolt_x = 0.845 + 0.011 * np.sin(yy * 52.0) + 0.006 * np.cos(yy * 115.0) - 0.024 * (yy - 0.15)
    bolt = np.exp(-(((xx - bolt_x) / 0.0014) ** 2)) * ((yy > 0.14) & (yy < 0.35)).astype(np.float32) * sky_mask
    bolt_halo = np.exp(-(((xx - bolt_x) / 0.014) ** 2)) * ((yy > 0.13) & (yy < 0.37)).astype(np.float32) * sky_mask
    fb_hdr[..., 0] += bolt * 3.6 + bolt_halo * 0.32
    fb_hdr[..., 1] += bolt * 4.2 + bolt_halo * 0.48
    fb_hdr[..., 2] += bolt * 5.0 + bolt_halo * 0.72


def _stamp_cutscene_subtitle_ribbon(pil_img: Image.Image, text_line: str) -> None:
    """Renders the sleek obsidian-and-gold IB1 cinema subtitle plate at bottom-center (`gold_04`)."""
    out_w, out_h = pil_img.size
    overlay = Image.new("RGBA", (out_w, out_h), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    bw = int(out_w * 0.46)
    bh = int(out_h * 0.068)
    bx0 = (out_w - bw) // 2
    by0 = int(out_h * 0.882)
    bx1, by1 = bx0 + bw, by0 + bh
    odraw.rectangle([bx0, by0, bx1, by1], fill=(7, 11, 18, 198), outline=(188, 156, 86, 220), width=2)
    # Top & bottom diamond filigree accents
    mx = out_w // 2
    odraw.polygon([(mx - 10, by0), (mx, by0 - 8), (mx + 10, by0), (mx, by0 + 6)], fill=(116, 214, 232, 235))
    odraw.polygon([(mx - 10, by1), (mx, by1 - 6), (mx + 10, by1), (mx, by1 + 8)], fill=(188, 156, 86, 235))

    # Load crisp system serif font if available, else clean default
    from PIL import ImageFont
    font = None
    for fp in ("/System/Library/Fonts/Supplemental/Georgia.ttf", "/System/Library/Fonts/Times.ttc", "/System/Library/Fonts/Helvetica.ttc"):
        if Path(fp).exists():
            try:
                font = ImageFont.truetype(fp, size=max(18, int(out_h * 0.028)))
                break
            except Exception:
                font = None
    bbox = odraw.textbbox((0, 0), text_line, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    odraw.text((mx - tw // 2, by0 + (bh - th) // 2 - 2), text_line, fill=(246, 214, 132, 255), font=font)
    comp = Image.alpha_composite(pil_img.convert("RGBA"), overlay).convert("RGB")
    pil_img.paste(comp)


def render_master_live_plate(
    out_path: Path,
    arena_rel: str | None,
    zone_lighting: dict,
    cam_pos: np.ndarray,
    look_target: np.ndarray,
    fov_deg: float,
    siris_spec: dict | None = None,
    titan_spec: dict | None = None,
    out_w: int = 1920,
    out_h: int = 1080,
    ssaa: int = 2,
    sky_yaw: float = 0.0,
    sky_tint: np.ndarray | None = None,
    finisher_vfx: bool = False,
    throne_cinema_fx: str | None = None,
    sunset_colonnade_fx: bool = False,
) -> tuple[np.ndarray, dict]:
    t0 = time.perf_counter()
    arena_dcs = []
    if arena_rel:
        arena_scene = load_scene_from_path_or_bytes(WORKSPACE / "public" / arena_rel)
        arena_raw, _, _ = arena_scene.collect_posed_drawcalls(None, 0.0)
        arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.10)

    siris_dcs = []
    foot_a = np.array([0.0, -999.0, 0.0], dtype=np.float32)
    if siris_spec:
        siris_dcs, _ = spawn_actor_with_gear(
            body_rel=siris_spec["body"],
            pos=siris_spec["pos"],
            face_target=siris_spec.get("face_target"),
            yaw_override_rad=siris_spec.get("yaw"),
            scale=siris_spec.get("scale", 1.0),
            anim_name=siris_spec.get("anim", "Idle_Combat"),
            anim_time=siris_spec.get("time", 0.0),
            weapon_rel=siris_spec.get("weapon"),
            shield_rel=siris_spec.get("shield"),
            helm_rel=siris_spec.get("helm"),
        )
        if arena_rel:
            foot_a = np.array(siris_spec["pos"], dtype=np.float32)

    titan_dcs = []
    foot_b = np.array([0.0, -999.0, 0.0], dtype=np.float32)
    if titan_spec:
        titan_dcs, _ = spawn_actor_with_gear(
            body_rel=titan_spec["body"],
            pos=titan_spec["pos"],
            face_target=titan_spec.get("face_target"),
            yaw_override_rad=titan_spec.get("yaw"),
            scale=titan_spec.get("scale", 1.0),
            anim_name=titan_spec.get("anim", "Idle_Combat"),
            anim_time=titan_spec.get("time", 0.0),
            weapon_rel=titan_spec.get("weapon"),
            shield_rel=titan_spec.get("shield"),
            offhand_rel=titan_spec.get("offhand"),
            weapon_cyan_charge=bool(titan_spec.get("weapon_cyan_charge", False)),
        )
        if arena_rel:
            foot_b = np.array(titan_spec["pos"], dtype=np.float32)

    W, H = out_w * ssaa, out_h * ssaa
    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    pano_lin = load_equirect_panorama_linear(zone_lighting["panorama"]).copy()
    if sky_tint is not None:
        pano_lin[..., :3] *= sky_tint[None, None, :]
    if sunset_colonnade_fx:
        # Cycle 20 (`gold_02`): Bake warm golden-amber sunset solar aureole & horizon scatter into `pano_lin`
        # so wet flagstone rainwater puddles reflect blazing golden-hour sky through the right colonnade bays!
        ph, pw, _ = pano_lin.shape
        pu = np.linspace(0.5 / pw, 1.0 - 0.5 / pw, pw, dtype=np.float32)[None, :]
        pv = np.linspace(0.5 / ph, 1.0 - 0.5 / ph, ph, dtype=np.float32)[:, None]
        theta_p = (pu - 0.5) * (2.0 * math.pi)
        phi_p = (1.0 - pv) * math.pi
        prx = np.sin(phi_p) * np.sin(theta_p)
        pry = np.cos(phi_p)
        prz = -np.sin(phi_p) * np.cos(theta_p)
        sd_n = zone_lighting["sun_dir"] / (np.linalg.norm(zone_lighting["sun_dir"]) + 1e-8)
        cos_sun = np.clip(prx * sd_n[0] + pry * sd_n[1] + prz * sd_n[2], -1.0, 1.0)
        ang_sun = np.arccos(cos_sun)
        sun_core = np.exp(-((ang_sun / 0.14) ** 2))
        sun_halo = np.exp(-((ang_sun / 0.42) ** 2))
        horiz_band = np.exp(-(((pry - 0.14) / 0.22) ** 2)) * np.clip(0.35 + 0.65 * np.maximum(0.0, cos_sun), 0.0, 1.0)
        pano_lin[..., 0] += 3.20 * sun_core + 1.35 * sun_halo + 0.65 * horiz_band
        pano_lin[..., 1] += 1.95 * sun_core + 0.78 * sun_halo + 0.36 * horiz_band
        pano_lin[..., 2] += 0.62 * sun_core + 0.24 * sun_halo + 0.12 * horiz_band

    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    is_studio_portrait = arena_rel is None and siris_spec is not None
    if is_studio_portrait:
        # Cycle 19 Candidate #1: Edge-to-Edge `16:9` (`u = 0..1`) Multi-Octave Churning Cumulus Storm-Cloud Sky (`gold_03`)!
        # Domain-warped 7-octave FBM + directional top-left backlit silver cumulus rims & dark slate-indigo storm troughs
        # spanning seamlessly across the ENTIRE widescreen viewport with natural corner vignette falloff!
        rng_cloud = np.random.default_rng(1903)
        uy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        ux = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]

        def _widescreen_fbm(seed_offset: int, octaves: int = 7, base_w: int = 7, base_h: int = 4) -> np.ndarray:
            r_local = np.random.default_rng(1903 + seed_offset)
            acc = np.zeros((H, W), dtype=np.float32)
            amp = 1.0
            norm = 0.0
            for o in range(octaves):
                gw = min(W // 2, base_w * (2 ** o))
                gh = min(H // 2, base_h * (2 ** o))
                if gw < 2 or gh < 2:
                    break
                g = r_local.random((gh, gw), dtype=np.float32)
                up = np.asarray(
                    Image.fromarray((g * 255.0).astype(np.uint8)).resize((W, H), Image.Resampling.BICUBIC),
                    dtype=np.float32,
                ) / 255.0
                acc += up * amp
                norm += amp
                amp *= 0.56
            acc /= max(norm, 1e-6)
            return np.clip((acc - acc.min()) / (acc.max() - acc.min() + 1e-6), 0.0, 1.0)

        warp_x = (_widescreen_fbm(11, octaves=5, base_w=5, base_h=3) - 0.5) * 0.14 * W
        warp_y = (_widescreen_fbm(29, octaves=5, base_w=5, base_h=3) - 0.5) * 0.14 * H
        base_fbm = _widescreen_fbm(47, octaves=7, base_w=6, base_h=4)
        mid_fbm = _widescreen_fbm(83, octaves=7, base_w=13, base_h=8)
        fine_fbm = _widescreen_fbm(131, octaves=6, base_w=28, base_h=16)

        yy_idx, xx_idx = np.meshgrid(np.arange(H, dtype=np.float32), np.arange(W, dtype=np.float32), indexing="ij")
        coords = np.array([np.clip(yy_idx + warp_y, 0, H - 1), np.clip(xx_idx + warp_x, 0, W - 1)])
        warped_macro = ndimage.map_coordinates(base_fbm, coords, order=1, mode="nearest")
        warped_mid = ndimage.map_coordinates(mid_fbm, coords, order=1, mode="nearest")
        warped_fine = ndimage.map_coordinates(fine_fbm, coords, order=1, mode="nearest")

        # Pure volumetric cumulus FBM billows (no spidery `1 - |2f - 1|` crease veins — authentic soft UE3 storm clouds!)
        cloud_density = np.clip(
            0.56 * warped_macro + 0.30 * warped_mid + 0.14 * warped_fine,
            0.0,
            1.0,
        )

        # Directional storm-break self-shadowing & backlit silver cumulus cloud-top sheen (light from upper-left)
        shift_y = max(4, int(round(0.018 * H)))
        shift_x = max(4, int(round(0.012 * W)))
        shifted = np.pad(cloud_density, ((shift_y, 0), (shift_x, 0)), mode="edge")[:-shift_y, :-shift_x]
        lit_slope = np.clip((cloud_density - shifted) * 5.2 + 0.36, 0.0, 1.0)
        puff_mask = np.power(np.clip((cloud_density - 0.28) / 0.64, 0.0, 1.0), 1.30)
        silver_rim = np.power(lit_slope, 1.85) * np.power(puff_mask, 0.90)

        # Full `16:9` widescreen presence (`u = 0..1`) with natural corner vignette (`Gold_03` L* ~ 21!)
        corner_r2 = ((ux - 0.50) / 0.68) ** 2 + ((uy - 0.50) / 0.66) ** 2
        widescreen_env = np.clip(1.04 - 0.58 * corner_r2, 0.24, 1.0)
        storm_break = 0.85 + 0.50 * np.exp(-(((ux - 0.46) / 0.38) ** 2 + ((uy - 0.42) / 0.40) ** 2))

        trough_r, trough_g, trough_b = 0.005, 0.008, 0.014
        body_lum = puff_mask * widescreen_env * storm_break
        rim_lum = silver_rim * widescreen_env * storm_break

        fb_hdr[..., 0] = trough_r + 0.030 * body_lum + 0.118 * rim_lum
        fb_hdr[..., 1] = trough_g + 0.042 * body_lum + 0.150 * rim_lum
        fb_hdr[..., 2] = trough_b + 0.060 * body_lum + 0.192 * rim_lum
    else:
        fill_equirect_skybox(fb_hdr, pano_lin, view_rot, fov_scale, exposure=zone_lighting["sky_exposure"], yaw_offset=sky_yaw)
        if sunset_colonnade_fx:
            # Stamp warm golden-amber sunset sun glow directly in the right colonnade arch sky (`x ~ 0.68..0.94` before 3D arch occlusion!)
            uy_s = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
            ux_s = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
            sun_disc = np.exp(-(((ux_s - 0.83) / 0.085) ** 2 + ((uy_s - 0.48) / 0.115) ** 2))
            sun_glow = np.exp(-(((ux_s - 0.79) / 0.24) ** 2 + ((uy_s - 0.46) / 0.26) ** 2))
            fb_hdr[..., 0] += 2.35 * sun_disc + 0.92 * sun_glow
            fb_hdr[..., 1] += 1.48 * sun_disc + 0.56 * sun_glow
            fb_hdr[..., 2] += 0.48 * sun_disc + 0.18 * sun_glow
    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    solid_zero = make_solid_tex((0.0, 0.0, 0.0, 1.0))

    for group_dcs, nclip in [(arena_dcs, 0.65), (siris_dcs, 0.12), (titan_dcs, 0.12)]:
        for dc in group_dcs:
            v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
            m = dc["mat"]
            em_fac = m["emissive_factor"]
            em_tex = solid_zero if np.all(em_fac == 0.0) else m["emissive_tex"]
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
                zone_lighting["sun_dir"],
                zone_lighting["sun_col"],
                zone_lighting["sky_col"],
                zone_lighting["rim_col"],
                zone_lighting["fog_col"],
                zone_lighting["fog_density"],
                foot_a,
                foot_b,
            )

    if finisher_vfx:
        _stamp_finisher_slash_arc_and_sparks_hdr(fb_hdr, zbuf, cam_pos, view_rot, fov_scale)
    if throne_cinema_fx:
        _stamp_throne_godrays_and_lightning_hdr(fb_hdr, zbuf)
    if sunset_colonnade_fx:
        # Volumetric golden-amber crepuscular sunbeams slanting from the right colonnade arches (`zbuf > 3.2m`)
        uy_r = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        ux_r = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
        depth_gate = np.clip((zbuf - 3.0) / 5.5, 0.0, 1.0)
        slant = (ux_r - 0.84) + (uy_r - 0.46) * 0.58
        shaft_env = np.exp(-(((ux_r - 0.74) / 0.28) ** 2 + ((uy_r - 0.52) / 0.34) ** 2))
        shafts = (
            0.55 * np.exp(-((slant / 0.075) ** 2))
            + 0.45 * np.exp(-(((slant + 0.13) / 0.065) ** 2))
            + 0.35 * np.exp(-(((slant - 0.11) / 0.055) ** 2))
        ) * shaft_env * depth_gate
        fb_hdr[..., 0] += shafts * 0.42
        fb_hdr[..., 1] += shafts * 0.26
        fb_hdr[..., 2] += shafts * 0.09

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.82, fb_hdr - 0.82, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(6.0 * ssaa, 6.0 * ssaa, 0.0))
    hdr = (fb_hdr + 0.42 * bloom) * 1.06

    vy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None] - 0.5
    vx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :] - 0.5
    vign_strength = 0.18 if is_studio_portrait else 0.68
    vign = np.clip(1.0 - (vx * vx + vy * vy) * vign_strength, 0.36, 1.0)
    hdr *= vign[..., None]

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((out_h, ssaa, out_w, ssaa, 3)).mean(axis=(1, 3))
    # UE3 post-SSAA micro-relief crispness pass (restores 1px chainmail/filigree/rune edge definition softened by 2x2 box filter)
    detail_gain = 1.02 if is_studio_portrait else 0.82
    srgb_blur = ndimage.gaussian_filter(srgb, sigma=(0.95, 0.95, 0.0))
    srgb_sharp = np.clip(srgb + detail_gain * (srgb - srgb_blur), 0.0, 0.974)
    srgb = np.where(srgb > 0.974, srgb, srgb_sharp)

    rgb_u8 = np.clip(srgb * 255.0, 0, 255).astype(np.uint8)
    pil_img = Image.fromarray(rgb_u8)
    if throne_cinema_fx:
        _stamp_cutscene_subtitle_ribbon(pil_img, throne_cinema_fx)
        rgb_u8 = np.asarray(pil_img, dtype=np.uint8)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil_img.save(out_path, format="PNG")
    lum_s = 0.2126 * (rgb_u8[..., 0] / 255.0) + 0.7152 * (rgb_u8[..., 1] / 255.0) + 0.0722 * (rgb_u8[..., 2] / 255.0)
    dt = time.perf_counter() - t0
    metrics = {
        "file": out_path.name,
        "resolution": [out_w, out_h],
        "ssaa": ssaa,
        "meanLum": round(float(lum_s.mean()), 4),
        "p95Lum": round(float(np.percentile(lum_s, 95)), 4),
        "p15Lum": round(float(np.percentile(lum_s, 15)), 4),
        "renderSec": round(dt, 2),
    }
    print(f"[render_scene_composite] {out_path.name} (1920x1080 @ {ssaa}x SSAA) rendered in {dt:.2f}s | metrics={metrics}")
    return rgb_u8, metrics


def main() -> None:
    t_all = time.perf_counter()
    out_dir = WORKSPACE / "build" / "previews"
    ref_dir = WORKSPACE / "docs" / "reference_standards"

    # 1. Master Live Plate 01 (`gold_01`: Combat Finisher Lunge on `NODE_05` Long Stone Bridge w/ Raking Baluster Shadow Striations & Spire Horizon!)
    z_gold01 = {
        **ZONE_LIGHTING["ZONE_A"],
        "sun_dir": np.array([0.58, 0.46, 0.67], dtype=np.float32),
        "sun_col": np.array([3.16, 2.68, 1.98], dtype=np.float32),
        "sky_col": np.array([0.23, 0.28, 0.35], dtype=np.float32),
        "rim_col": np.array([0.86, 0.94, 1.06], dtype=np.float32),
        "sky_exposure": 1.22,
    }
    live_01, m01 = render_master_live_plate(
        out_path=out_dir / "iter13_live_01_combat_finisher.png",
        arena_rel="assets/models/arenas/node_05_long_bridge.glb",
        zone_lighting=z_gold01,
        cam_pos=np.array([0.48, 0.94, 2.74], dtype=np.float32),
        look_target=np.array([-0.08, 1.44, -1.15], dtype=np.float32),
        fov_deg=53.0,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_01.glb",
            "helm": "assets/models/equipment/hlm_01.glb",
            "weapon": "assets/models/equipment/wpn_09.glb",
            "pos": [0.82, 0.0, 0.62],
            "face_target": [-0.66, 0.0, -1.22],
            "anim": "Stab_Thrust",
            "time": 0.52,
        },
        titan_spec={
            "body": "assets/models/characters/titan_09.glb",
            "weapon": "assets/models/equipment/wpn_48.glb",
            "pos": [-0.66, 0.0, -1.22],
            "face_target": [0.82, 0.0, 0.62],
            "anim": "Hit_React_Heavy",
            "time": 0.18,
        },
        finisher_vfx=True,
        sky_yaw=0.18,
        sky_tint=np.array([1.14, 1.04, 0.88], dtype=np.float32),
    )

    # 2. Master Live Plate 02 (`gold_02`: Citadel Exterior Golden-Hour Sunset Chroma, 5-Bay Open Colonnade & Specular Rainwater Puddles!)
    z_gold02 = {
        **ZONE_LIGHTING["ZONE_A"],
        "sun_dir": np.array([0.74, 0.26, -0.62], dtype=np.float32),
        "sun_col": np.array([4.25, 2.96, 1.52], dtype=np.float32),
        "sky_col": np.array([0.21, 0.21, 0.26], dtype=np.float32),
        "rim_col": np.array([1.52, 1.12, 0.58], dtype=np.float32),
        "fog_col": np.array([0.36, 0.29, 0.22], dtype=np.float32),
        "sky_exposure": 1.30,
    }
    live_02, m02 = render_master_live_plate(
        out_path=out_dir / "iter13_live_02_citadel_architecture.png",
        arena_rel="assets/models/arenas/node_03b_balcony_1.glb",
        zone_lighting=z_gold02,
        cam_pos=np.array([-1.65, 1.44, 5.45], dtype=np.float32),
        look_target=np.array([0.62, 4.18, -12.4], dtype=np.float32),
        fov_deg=57.0,
        sky_yaw=-0.22,
        sky_tint=np.array([1.36, 1.02, 0.68], dtype=np.float32),
        sunset_colonnade_fx=True,
    )

    # 3. Master Live Plate 03 (`gold_03`: Damascus Gunmetal-Steel `#5E646E` vs Antiqued-Bronze `#B88D4C` Two-Tone Contrast!)
    z_gold03 = {
        **ZONE_LIGHTING["ZONE_STORE_STORM"],
        "sun_dir": np.array([0.34, 0.52, 0.78], dtype=np.float32),
        "sun_col": np.array([7.05, 6.78, 6.38], dtype=np.float32),
        "sky_col": np.array([0.25, 0.33, 0.45], dtype=np.float32),
        "rim_col": np.array([2.05, 2.34, 2.72], dtype=np.float32),
        "sky_exposure": 0.72,
    }
    live_03, m03 = render_master_live_plate(
        out_path=out_dir / "iter13_live_03_store_portrait.png",
        arena_rel=None,
        zone_lighting=z_gold03,
        cam_pos=np.array([0.17, 9.47, 1.92], dtype=np.float32),
        look_target=np.array([0.13, 9.55, 0.0], dtype=np.float32),
        fov_deg=38.5,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_04.glb",
            "helm": "assets/models/equipment/hlm_26.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_04.glb",
            "pos": [0.0, 8.0, 0.0],
            "yaw": math.radians(-19.0),
            "anim": "Idle_Store_Portrait",
            "time": 0.12,
        },
        sky_yaw=0.52,
        sky_tint=np.array([0.34, 0.44, 0.60], dtype=np.float32),
    )

    # 4. Master Live Plate 04 (`gold_04`: Throne Cutscene Rule-of-Thirds OTS vs Raidriar Raising The Infinity Blade (`Raidriar_Blade_Skyward`) + Open Ocular Storm Vista!)
    raidriar_scene_probe = load_scene_from_path_or_bytes(WORKSPACE / "public/assets/models/characters/titan_07.glb")
    has_skyward_clip = any(a.name == "Raidriar_Blade_Skyward" for a in (raidriar_scene_probe.gltf.animations or []))
    raidriar_clip = "Raidriar_Blade_Skyward" if has_skyward_clip else "Magic_Cast_Rune"
    raidriar_time = 0.95 if has_skyward_clip else 0.44
    print(f"[render_scene_composite] Plate 04 Raidriar clip={raidriar_clip} (t={raidriar_time}s)")

    z_gold04 = {
        **ZONE_LIGHTING["ZONE_C"],
        "sun_dir": np.array([0.28, 0.76, 0.58], dtype=np.float32),
        "sun_col": np.array([3.32, 4.00, 5.02], dtype=np.float32),
        "sky_col": np.array([0.14, 0.21, 0.32], dtype=np.float32),
        "rim_col": np.array([1.36, 1.78, 2.20], dtype=np.float32),
        "fog_col": np.array([0.08, 0.14, 0.23], dtype=np.float32),
        "fog_density": 0.0056,
        "sky_exposure": 0.75,
    }
    live_04, m04 = render_master_live_plate(
        out_path=out_dir / "iter13_live_04_throne_cutscene_ui.png",
        arena_rel="assets/models/arenas/node_11_throne_room.glb",
        zone_lighting=z_gold04,
        cam_pos=np.array([-0.14, 1.24, 3.92], dtype=np.float32),
        look_target=np.array([-0.08, 1.88, -2.35], dtype=np.float32),
        fov_deg=50.0,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_01.glb",
            "helm": "assets/models/equipment/hlm_01.glb",
            "weapon": "assets/models/equipment/wpn_01.glb",
            "pos": [-1.04, 0.0, 1.56],
            "face_target": [0.26, 0.25, -2.32],
            "anim": "Idle_Combat",
            "time": 0.20,
        },
        titan_spec={
            "body": "assets/models/characters/titan_07.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "pos": [0.28, 0.24, -2.32],
            "face_target": [-1.04, 0.0, 1.56],
            "anim": raidriar_clip,
            "time": raidriar_time,
            "weapon_cyan_charge": True,
        },
        sky_yaw=-0.42,
        sky_tint=np.array([0.24, 0.44, 0.88], dtype=np.float32),
        throne_cinema_fx="Your bloodline ends here.",
    )

    # 5. Assemble `4 x 2` Side-by-Side Sheet (`build/previews/iter13_gold_reference_vs_live_4plates.png`)
    pairs = [
        ("01. COMBAT FINISHER FLOURISH", "gold_01_combat_finisher_flourish.jpg", live_01, m01),
        ("02. CITADEL EXTERIOR SKY & WET MASONRY", "gold_02_citadel_sky_architecture.jpg", live_02, m02),
        ("03. MODULAR ARMOR & SOCKET STUDIO PORTRAIT", "gold_03_modular_armor_socket_craft.jpg", live_03, m03),
        ("04. THRONE CUTSCENE OTS & SUBTITLE UI", "gold_04_cutscene_throne_and_ui.jpg", live_04, m04),
    ]
    cw, ch = 1120, 630
    pad = 10
    sheet = Image.new("RGB", (cw * 2 + pad * 3, ch * 4 + pad * 5 + 40), (8, 12, 18))
    draw = ImageDraw.Draw(sheet)

    for r_i, (title, ref_name, live_rgb, m) in enumerate(pairs):
        ref_img = Image.open(ref_dir / ref_name).convert("RGB").resize((cw, ch), Image.Resampling.LANCZOS)
        live_img = Image.fromarray(live_rgb).resize((cw, ch), Image.Resampling.LANCZOS)
        oy = pad + r_i * (ch + pad)

        ox_l = pad
        sheet.paste(ref_img, (ox_l, oy))
        draw.rectangle([ox_l, oy, ox_l + cw - 1, oy + ch - 1], outline=(214, 178, 92), width=2)
        lbl_l = f"GOLD REFERENCE - {title} ({ref_name})"
        draw.rectangle([ox_l + 10, oy + 8, ox_l + min(cw - 10, 22 + len(lbl_l) * 6), oy + 26], fill=(10, 14, 22))
        draw.text((ox_l + 16, oy + 10), lbl_l, fill=(252, 220, 132))

        ox_r = pad * 2 + cw
        sheet.paste(live_img, (ox_r, oy))
        draw.rectangle([ox_r, oy, ox_r + cw - 1, oy + ch - 1], outline=(98, 224, 172), width=2)
        lbl_r = f"LIVE 1920x1080 2xSSAA 3D PBR RENDER - {title} | meanLum={m['meanLum']:.3f}"
        draw.rectangle([ox_r + 10, oy + 8, ox_r + min(cw - 10, 22 + len(lbl_r) * 6), oy + 26], fill=(10, 14, 22))
        draw.text((ox_r + 16, oy + 10), lbl_r, fill=(162, 255, 204))

    footer = (
        "CYCLE 21 MASTER 4x2 GOLD REFERENCE VS LIVE 1920x1080 (2x SSAA) 3D PBR COMPARISON | "
        "Damascus Gunmetal-Steel (#5E646E) vs Antiqued-Bronze (#B88D4C), Sunset Puddles & Edge-to-Edge Storm Sky"
    )
    draw.text((16, ch * 4 + pad * 5 + 10), footer, fill=(168, 232, 255))

    sheet_path = out_dir / "iter13_gold_reference_vs_live_4plates.png"
    sheet.save(sheet_path, format="PNG")
    report_path = WORKSPACE / "build" / "audits" / "iter_13_gold_vs_live_4plates_report.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps({"plates": [m01, m02, m03, m04], "sheetSize": list(sheet.size)}, indent=2) + "\n", encoding="utf-8")
    print(f"[render_scene_composite] Saved {sheet_path} ({sheet.size[0]}x{sheet.size[1]}) in {time.perf_counter() - t_all:.2f}s")


if __name__ == "__main__":
    main()
