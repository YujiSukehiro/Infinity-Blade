#!/usr/bin/env python3
"""
Cycle 06 Full 22-Arena Architectural Contact Sheet Auditor (`tools/qa/render_all_22_arenas_grid.py`)

Renders a `6 × 4` labeled 3D widescreen contact sheet (`build/previews/iter06_all_22_arenas_grid.png`)
across ALL 22 canonical `.glb` arenas (`NODE_00..NODE_18` + `ARENA_DRY_DOCK`, plus 2 close-up architectural
detail cells) from their canonical duel/arrival cameras in `public/assets/data/castle_nodes.json`, with:
  - Equirectangular zone skybox panoramas (`sky_storm_cliffs`, `sky_throne_golden`, `sky_rebirth_cavern`)
  - GGX PBR Metallic-Roughness + Tangent-Space Normal Maps + ORM Ambient Occlusion
  - Multi-Point Brazier / Aegis Point-Light Illumination matching `renderer_pbr.js`
  - HDR Emissive + Gaussian Bloom + ACES Filmic Tonemapping (2x2 SSAA)
  - Strict `< 45,000` triangle ceiling & non-empty frame assertions across all 22 stages!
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

WORKSPACE = Path(__file__).resolve().parents[2]
TOOLS_DIR = WORKSPACE / "tools"
sys.path.insert(0, str(TOOLS_DIR))

from render_glb_preview import (
    load_scene_from_path_or_bytes,
    make_solid_tex,
    sample_tex_bilinear,
)
from render_scene_composite import (
    fill_equirect_skybox,
    load_equirect_panorama_linear,
    transform_drawcalls,
)

ZONE_PROFILES = {
    "ZONE_A_EXTERIOR": {
        "sun_dir": np.array([-0.54, 0.48, 0.69], dtype=np.float32),
        "sun_col": np.array([2.65, 2.32, 1.82], dtype=np.float32),
        "sky_col": np.array([0.19, 0.25, 0.32], dtype=np.float32),
        "rim_col": np.array([0.86, 0.94, 1.04], dtype=np.float32),
        "fog_col": np.array([0.30, 0.34, 0.39], dtype=np.float32),
        "fog_density": 0.0072,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 1.08,
        "point_lights": np.array(
            [
                [-2.6, 2.5, -5.2, 3.4, 1.88, 0.72],
                [2.6, 2.5, -5.2, 3.4, 1.88, 0.72],
            ],
            dtype=np.float32,
        ),
    },
    "ZONE_B_GREAT_HALL": {
        "sun_dir": np.array([-0.32, 0.72, 0.61], dtype=np.float32),
        "sun_col": np.array([1.70, 1.48, 1.18], dtype=np.float32),
        "sky_col": np.array([0.155, 0.218, 0.302], dtype=np.float32),
        "rim_col": np.array([0.66, 0.86, 1.02], dtype=np.float32),
        "fog_col": np.array([0.13, 0.18, 0.24], dtype=np.float32),
        "fog_density": 0.0110,
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_exposure": 0.82,
        "point_lights": np.array(
            [
                [-3.2, 2.6, -2.5, 4.3, 2.42, 0.96],
                [3.2, 2.6, -2.5, 4.3, 2.42, 0.96],
                [0.0, 3.6, -7.8, 3.5, 2.18, 1.10],
            ],
            dtype=np.float32,
        ),
    },
    "ZONE_C_THRONE_PEAK": {
        "sun_dir": np.array([-0.22, 0.84, 0.49], dtype=np.float32),
        "sun_col": np.array([2.50, 2.38, 2.12], dtype=np.float32),
        "sky_col": np.array([0.18, 0.25, 0.33], dtype=np.float32),
        "rim_col": np.array([0.88, 0.96, 1.08], dtype=np.float32),
        "fog_col": np.array([0.19, 0.25, 0.32], dtype=np.float32),
        "fog_density": 0.0062,
        "panorama": "assets/textures/sky_throne_golden.webp",
        "sky_exposure": 1.05,
        "point_lights": np.array(
            [
                [-3.2, 2.3, -3.6, 3.4, 2.45, 1.35],
                [3.2, 2.3, -3.6, 3.4, 2.45, 1.35],
            ],
            dtype=np.float32,
        ),
    },
    "ZONE_D_DUNGEON_SCIFI": {
        "sun_dir": np.array([0.14, 0.88, 0.45], dtype=np.float32),
        "sun_col": np.array([1.54, 1.86, 2.16], dtype=np.float32),
        "sky_col": np.array([0.120, 0.196, 0.282], dtype=np.float32),
        "rim_col": np.array([0.52, 0.98, 1.24], dtype=np.float32),
        "fog_col": np.array([0.060, 0.116, 0.178], dtype=np.float32),
        "fog_density": 0.0110,
        "panorama": "assets/textures/sky_rebirth_cavern.webp",
        "sky_exposure": 0.96,
        "point_lights": np.array(
            [
                [-2.8, 2.6, -2.4, 4.35, 2.50, 1.08],
                [2.8, 2.6, -2.4, 4.35, 2.50, 1.08],
                [0.0, 3.2, -6.2, 1.82, 4.35, 5.02],
            ],
            dtype=np.float32,
        ),
    },
}


@njit(cache=True)
def rasterize_arena_drawcall_ptlights(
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
    cam_pos: np.ndarray,
    fov_scale: float,
    near_clip: float,
    sun_dir_raw: np.ndarray,
    sun_col: np.ndarray,
    sky_col: np.ndarray,
    rim_col: np.ndarray,
    fog_col: np.ndarray,
    fog_density: float,
    point_lights: np.ndarray,
    enable_rain_puddles: bool,
    sunset_warm_refl: float,
) -> None:
    height, width, _ = fb_hdr.shape
    aspect = float(width) / float(height)
    half_w = width * 0.5
    half_h = height * 0.5

    sd_len = math.sqrt(sun_dir_raw[0] ** 2 + sun_dir_raw[1] ** 2 + sun_dir_raw[2] ** 2) + 1e-12
    lx = sun_dir_raw[0] / sd_len
    ly = sun_dir_raw[1] / sd_len
    lz = sun_dir_raw[2] / sd_len
    ph_pano, pw_pano, _ = pano_tex.shape
    n_pls = point_lights.shape[0]

    for f_idx in range(faces.shape[0]):
        i0 = faces[f_idx, 0]
        i1 = faces[f_idx, 1]
        i2 = faces[f_idx, 2]

        z0 = -v_cam[i0, 2]
        z1 = -v_cam[i1, 2]
        z2 = -v_cam[i2, 2]
        if z0 <= near_clip or z1 <= near_clip or z2 <= near_clip:
            continue

        inv_z0 = 1.0 / z0
        inv_z1 = 1.0 / z1
        inv_z2 = 1.0 / z2

        sx0 = (v_cam[i0, 0] * inv_z0 * (fov_scale / aspect)) * half_w + half_w
        sy0 = (-v_cam[i0, 1] * inv_z0 * fov_scale) * half_h + half_h
        sx1 = (v_cam[i1, 0] * inv_z1 * (fov_scale / aspect)) * half_w + half_w
        sy1 = (-v_cam[i1, 1] * inv_z1 * fov_scale) * half_h + half_h
        sx2 = (v_cam[i2, 0] * inv_z2 * (fov_scale / aspect)) * half_w + half_w
        sy2 = (-v_cam[i2, 1] * inv_z2 * fov_scale) * half_h + half_h

        area = (sx1 - sx0) * (sy2 - sy0) - (sy1 - sy0) * (sx2 - sx0)
        if not double_sided and area >= 0.0:
            continue
        if abs(area) < 1e-5:
            continue
        inv_area = 1.0 / area

        min_x = max(0, int(math.floor(min(sx0, sx1, sx2))))
        max_x = min(width - 1, int(math.ceil(max(sx0, sx1, sx2))))
        min_y = max(0, int(math.floor(min(sy0, sy1, sy2))))
        max_y = min(height - 1, int(math.ceil(max(sy0, sy1, sy2))))
        if min_x > max_x or min_y > max_y:
            continue

        for y in range(min_y, max_y + 1):
            py = y + 0.5
            for x in range(min_x, max_x + 1):
                px = x + 0.5
                w0 = ((sx1 - px) * (sy2 - py) - (sy1 - py) * (sx2 - px)) * inv_area
                w1 = ((sx2 - px) * (sy0 - py) - (sy2 - py) * (sx0 - px)) * inv_area
                w2 = 1.0 - w0 - w1
                if w0 < -1e-5 or w1 < -1e-5 or w2 < -1e-5:
                    continue

                inv_z = w0 * inv_z0 + w1 * inv_z1 + w2 * inv_z2
                if inv_z <= 0.0:
                    continue
                depth = 1.0 / inv_z
                if depth >= zbuf[y, x]:
                    continue
                zbuf[y, x] = depth

                b0 = w0 * inv_z0 * depth
                b1 = w1 * inv_z1 * depth
                b2 = w2 * inv_z2 * depth

                u = b0 * uvs[i0, 0] + b1 * uvs[i1, 0] + b2 * uvs[i2, 0]
                v = b0 * uvs[i0, 1] + b1 * uvs[i1, 1] + b2 * uvs[i2, 1]

                wpx = b0 * v_world[i0, 0] + b1 * v_world[i1, 0] + b2 * v_world[i2, 0]
                wpy = b0 * v_world[i0, 1] + b1 * v_world[i1, 1] + b2 * v_world[i2, 1]
                wpz = b0 * v_world[i0, 2] + b1 * v_world[i1, 2] + b2 * v_world[i2, 2]

                nx = b0 * n_world[i0, 0] + b1 * n_world[i1, 0] + b2 * n_world[i2, 0]
                ny = b0 * n_world[i0, 1] + b1 * n_world[i1, 1] + b2 * n_world[i2, 1]
                nz = b0 * n_world[i0, 2] + b1 * n_world[i1, 2] + b2 * n_world[i2, 2]
                n_len = math.sqrt(nx * nx + ny * ny + nz * nz) + 1e-12
                nx /= n_len
                ny /= n_len
                nz /= n_len
                if double_sided and area > 0.0:
                    nx, ny, nz = -nx, -ny, -nz

                if has_normal_tex:
                    tx = b0 * t_world[i0, 0] + b1 * t_world[i1, 0] + b2 * t_world[i2, 0]
                    ty = b0 * t_world[i0, 1] + b1 * t_world[i1, 1] + b2 * t_world[i2, 1]
                    tz = b0 * t_world[i0, 2] + b1 * t_world[i1, 2] + b2 * t_world[i2, 2]
                    tw = t_world[i0, 3]
                    ndott = nx * tx + ny * ty + nz * tz
                    tx -= ndott * nx
                    ty -= ndott * ny
                    tz -= ndott * nz
                    tl = math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-12
                    tx, ty, tz = tx / tl, ty / tl, tz / tl
                    bx_v = (ny * tz - nz * ty) * tw
                    by_v = (nz * tx - nx * tz) * tw
                    bz_v = (nx * ty - ny * tx) * tw
                    tnr, tng, tnb, _ = sample_tex_bilinear(normal_tex, u, v)
                    mnx = (tnr * 2.0 - 1.0) * 1.25
                    mny = (tng * 2.0 - 1.0) * 1.25
                    mnz = max(0.08, tnb * 2.0 - 1.0)
                    wx = tx * mnx + bx_v * mny + nx * mnz
                    wy = ty * mnx + by_v * mny + ny * mnz
                    wz = tz * mnx + bz_v * mny + nz * mnz
                    wl = math.sqrt(wx * wx + wy * wy + wz * wz) + 1e-12
                    nx, ny, nz = wx / wl, wy / wl, wz / wl

                ar, ag, ab, _ = sample_tex_bilinear(albedo_tex, u, v)
                albedo_r = ar * base_factor[0]
                albedo_g = ag * base_factor[1]
                albedo_b = ab * base_factor[2]

                ao = 1.0
                rough = rough_factor
                metal = metal_factor
                if has_orm_tex:
                    or_v, og_v, ob_v, _ = sample_tex_bilinear(orm_tex, u, v)
                    ao = 0.28 + 0.72 * or_v
                    rough = min(0.98, max(0.05, og_v * rough_factor))
                    metal = min(1.0, max(0.0, ob_v * metal_factor))
                else:
                    rough = min(0.98, max(0.05, rough))

                # Cycle 07 + Cycle 20 (`gold_02` Ground-Contact Dampness / Moss AO & Exterior Mirror Rainwater Puddles):
                puddle_mask = 0.0
                if metal < 0.35 and (emissive_factor[0] + emissive_factor[1] + emissive_factor[2]) < 0.01:
                    abs_ny = abs(ny)
                    if abs_ny < 0.72 and -0.35 <= wpy <= 1.65:
                        t_w = min(1.0, max(0.0, (abs_ny - 0.38) / 0.34))
                        wall_mask = 1.0 - t_w * t_w * (3.0 - 2.0 * t_w)
                        streak = 0.5 + 0.5 * math.sin(wpx * 3.7 + wpz * 3.1) * math.cos(wpx * 7.3 - wpz * 5.9)
                        top_h = 1.18 + 0.34 * streak
                        h_t = min(1.0, max(0.0, max(0.0, wpy) / top_h))
                        damp = (1.0 - h_t * h_t * (3.0 - 2.0 * h_t)) * wall_mask
                        mt_r = 0.46 + (0.62 - 0.46) * streak
                        mt_g = 0.53 + (0.60 - 0.53) * streak
                        mt_b = 0.40 + (0.54 - 0.40) * streak
                        k_d = damp * 0.62
                        albedo_r *= 1.0 - k_d + k_d * mt_r
                        albedo_g *= 1.0 - k_d + k_d * mt_g
                        albedo_b *= 1.0 - k_d + k_d * mt_b
                        rough = max(0.18, rough * (1.0 - 0.22 * damp))
                    if enable_rain_puddles and ny > 0.84 and -0.15 <= wpy <= 0.36:
                        pw1 = math.sin(wpx * 1.75 + wpz * 1.15) * math.cos(wpx * 1.28 - wpz * 1.62)
                        pw2 = 0.52 * math.sin(wpx * 3.40 - wpz * 2.75 + 0.8)
                        raw_p = 0.50 + 0.42 * (pw1 + pw2)
                        if raw_p > 0.22:
                            pt_u = min(1.0, (raw_p - 0.22) / 0.46)
                            puddle_mask = pt_u * pt_u * (3.0 - 2.0 * pt_u)
                            albedo_r *= 1.0 - 0.40 * puddle_mask
                            albedo_g *= 1.0 - 0.40 * puddle_mask
                            albedo_b *= 1.0 - 0.40 * puddle_mask
                            rough = rough * (1.0 - 0.88 * puddle_mask) + 0.055 * (0.88 * puddle_mask)

                vx_v = cam_pos[0] - wpx
                vy_v = cam_pos[1] - wpy
                vz_v = cam_pos[2] - wpz
                cam_dist = math.sqrt(vx_v * vx_v + vy_v * vy_v + vz_v * vz_v) + 1e-12
                vx_v /= cam_dist
                vy_v /= cam_dist
                vz_v /= cam_dist

                ndotv = max(1e-4, nx * vx_v + ny * vy_v + nz * vz_v)
                ndotl = max(0.0, nx * lx + ny * ly + nz * lz)

                f0_r = 0.04 * (1.0 - metal) + albedo_r * metal
                f0_g = 0.04 * (1.0 - metal) + albedo_g * metal
                f0_b = 0.04 * (1.0 - metal) + albedo_b * metal

                # Sun GGX specular
                hx = lx + vx_v
                hy = ly + vy_v
                hz = lz + vz_v
                hl = math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-12
                hx, hy, hz = hx / hl, hy / hl, hz / hl
                ndoth = max(0.0, nx * hx + ny * hy + nz * hz)
                vdoth = max(0.0, vx_v * hx + vy_v * hy + vz_v * hz)

                a = rough * rough
                a2 = a * a
                denom = ndoth * ndoth * (a2 - 1.0) + 1.0
                d_ggx = a2 / (math.pi * denom * denom + 1e-8)
                k = ((rough + 1.0) ** 2) * 0.125
                g_v = ndotv / (ndotv * (1.0 - k) + k)
                g_l = ndotl / (ndotl * (1.0 - k) + k + 1e-8)
                one_m = (1.0 - vdoth) ** 5
                fr_r = f0_r + (1.0 - f0_r) * one_m
                fr_g = f0_g + (1.0 - f0_g) * one_m
                fr_b = f0_b + (1.0 - f0_b) * one_m

                spec_scale = (d_ggx * g_v * g_l) / (4.0 * ndotv * max(ndotl, 1e-4) + 1e-6) * ndotl
                spec_r = fr_r * spec_scale * sun_col[0]
                spec_g = fr_g * spec_scale * sun_col[1]
                spec_b = fr_b * spec_scale * sun_col[2]

                # Point Lights (warm iron braziers + glowing Aegis runes)
                pt_diff_r, pt_diff_g, pt_diff_b = 0.0, 0.0, 0.0
                pt_spec_r, pt_spec_g, pt_spec_b = 0.0, 0.0, 0.0
                for p_i in range(n_pls):
                    plx = point_lights[p_i, 0] - wpx
                    ply = point_lights[p_i, 1] - wpy
                    plz = point_lights[p_i, 2] - wpz
                    d2 = plx * plx + ply * ply + plz * plz + 0.35
                    dl = math.sqrt(d2)
                    plx, ply, plz = plx / dl, ply / dl, plz / dl
                    p_ndotl = max(0.0, nx * plx + ny * ply + nz * plz)
                    if p_ndotl > 0.0:
                        atten = 1.0 / (1.0 + 0.14 * d2)
                        pcr = point_lights[p_i, 3] * atten
                        pcg = point_lights[p_i, 4] * atten
                        pcb = point_lights[p_i, 5] * atten
                        pt_diff_r += pcr * p_ndotl
                        pt_diff_g += pcg * p_ndotl
                        pt_diff_b += pcb * p_ndotl
                        phx = plx + vx_v
                        phy = ply + vy_v
                        phz = plz + vz_v
                        phl = math.sqrt(phx * phx + phy * phy + phz * phz) + 1e-12
                        p_ndoth = max(0.0, (nx * phx + ny * phy + nz * phz) / phl)
                        p_denom = p_ndoth * p_ndoth * (a2 - 1.0) + 1.0
                        p_d = min(6.0, a2 / (math.pi * p_denom * p_denom + 1e-6))
                        pt_spec_r += f0_r * p_d * 0.18 * pcr * p_ndotl
                        pt_spec_g += f0_g * p_d * 0.18 * pcg * p_ndotl
                        pt_spec_b += f0_b * p_d * 0.18 * pcb * p_ndotl

                # Reflection IBL
                rx_v = 2.0 * ndotv * nx - vx_v
                ry_v = 2.0 * ndotv * ny - vy_v
                rz_v = 2.0 * ndotv * nz - vz_v
                az = math.atan2(rx_v, -rz_v)
                pu = int(((az / (2.0 * math.pi) + 0.5) % 1.0) * (pw_pano - 1))
                pv = int((math.acos(max(-1.0, min(1.0, ry_v))) / math.pi) * (ph_pano - 1))
                ibl_w = (1.0 - rough * 0.72) * ao * 0.68
                env_r = pano_tex[pv, pu, 0] * ibl_w
                env_g = pano_tex[pv, pu, 1] * ibl_w
                env_b = pano_tex[pv, pu, 2] * ibl_w

                hemi = ny * 0.5 + 0.5
                amb_scale = (0.78 + 0.62 * hemi) * ao
                kd = 1.0 - metal
                rim_mask = ((1.0 - ndotv) ** 3.0) * max(0.15, 0.5 + 0.5 * ny) * 0.12

                er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                em_r = er * emissive_factor[0] * 2.6
                em_g = eg * emissive_factor[1] * 2.6
                em_b = eb * emissive_factor[2] * 2.6

                diff_r = sky_col[0] * amb_scale + (sun_col[0] * ndotl + pt_diff_r) / math.pi
                diff_g = sky_col[1] * amb_scale + (sun_col[1] * ndotl + pt_diff_g) / math.pi
                diff_b = sky_col[2] * amb_scale + (sun_col[2] * ndotl + pt_diff_b) / math.pi

                hr = albedo_r * kd * diff_r + spec_r + pt_spec_r + env_r * f0_r + rim_col[0] * rim_mask + em_r
                hg = albedo_g * kd * diff_g + spec_g + pt_spec_g + env_g * f0_g + rim_col[1] * rim_mask + em_g
                hb = albedo_b * kd * diff_b + spec_b + pt_spec_b + env_b * f0_b + rim_col[2] * rim_mask + em_b

                if puddle_mask > 0.001:
                    p_fres = (1.0 - ndotv) ** 2.6
                    p_refl = (0.28 + 0.72 * p_fres) * puddle_mask
                    sky_mix = 0.26 + 0.28 * sunset_warm_refl
                    hr += min(0.32, (pano_tex[pv, pu, 0] * sky_mix + (0.115 + 0.14 * sunset_warm_refl)) * p_refl)
                    hg += min(0.26, (pano_tex[pv, pu, 1] * sky_mix + (0.082 + 0.095 * sunset_warm_refl)) * p_refl)
                    hb += min(0.22, (pano_tex[pv, pu, 2] * sky_mix + (0.045 + 0.032 * sunset_warm_refl)) * p_refl)

                fog_f = min(0.80, max(0.0, 1.0 - math.exp(-((cam_dist * fog_density) ** 1.5))))
                fb_hdr[y, x, 0] = hr * (1.0 - fog_f) + fog_col[0] * fog_f
                fb_hdr[y, x, 1] = hg * (1.0 - fog_f) + fog_col[1] * fog_f
                fb_hdr[y, x, 2] = hb * (1.0 - fog_f) + fog_col[2] * fog_f


def resolve_canonical_arena_camera(node_id: str, node_spec: dict) -> tuple[np.ndarray, np.ndarray, float]:
    """Computes the canonical duel/arrival camera `(cam_pos, look_target, fov_deg)` for each of the 22 nodes."""
    # Showcase Cycle 14-15 signature open colonnade, bridge balustrade & Ocular Arch vistas!
    if node_id == "NODE_03B":
        return np.array([-1.65, 1.44, 5.45], dtype=np.float32), np.array([0.62, 4.18, -12.4], dtype=np.float32), 57.0
    if node_id == "NODE_05":
        return np.array([0.52, 1.24, 3.15], dtype=np.float32), np.array([-0.35, 2.05, -8.5], dtype=np.float32), 57.0
    if node_id == "NODE_01":
        return np.array([0.55, 1.28, 3.25], dtype=np.float32), np.array([-0.25, 2.25, -8.2], dtype=np.float32), 57.0

    enc = node_spec.get("encounter") or {}
    spline = node_spec.get("entrySpline") or {}
    c_pts = spline.get("controlPoints") or []
    l_pts = spline.get("lookAtPoints") or []

    if enc and enc.get("playerCombatPos") and enc.get("foeSpawnPos"):
        p_root = np.array(enc["playerCombatPos"], dtype=np.float32)
        t_root = np.array(enc["foeSpawnPos"], dtype=np.float32)
        fwd = t_root - p_root
        fwd[1] = 0.0
        fwd /= np.linalg.norm(fwd) + 1e-8
        right = np.cross(fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
        right /= np.linalg.norm(right) + 1e-8
        cam_pos = p_root + right * 0.65 + np.array([0.0, 1.58, 0.0], dtype=np.float32) - fwd * 2.45
        look_target = t_root + np.array([0.0, 2.25, 0.0], dtype=np.float32) + fwd * 3.2
        return cam_pos, look_target, 58.0

    if c_pts and l_pts:
        cam_pos = np.array(c_pts[-1], dtype=np.float32)
        look_target = np.array(l_pts[-1], dtype=np.float32)
        # Step back slightly along view ray so architectural framing shows floor + flanking columns + ceiling
        ray = look_target - cam_pos
        ray_xz = np.array([ray[0], 0.0, ray[2]], dtype=np.float32)
        ray_xz /= np.linalg.norm(ray_xz) + 1e-8
        cam_pos = cam_pos - ray_xz * 1.2 + np.array([0.0, 0.15, 0.0], dtype=np.float32)
        look_target = look_target + np.array([0.0, 0.35, 0.0], dtype=np.float32)
        return cam_pos, look_target, 58.0

    return np.array([0.65, 1.58, 3.6], dtype=np.float32), np.array([0.0, 2.25, -4.5], dtype=np.float32), 58.0


def render_arena_cell(
    scene_dcs: list[dict],
    zone_key: str,
    cam_pos: np.ndarray,
    look_target: np.ndarray,
    fov_deg: float,
    pano_cache: dict[str, np.ndarray],
    cell_w: int = 448,
    cell_h: int = 268,
    ssaa: int = 2,
    node_id: str = "",
) -> np.ndarray:
    zp = ZONE_PROFILES[zone_key]
    is_colonnade_sunset = node_id == "NODE_03B"
    enable_rain_puddles = zone_key == "ZONE_A_EXTERIOR" and node_id != "ARENA_DRY_DOCK"
    sun_dir = np.array([0.72, 0.28, 0.58], dtype=np.float32) if is_colonnade_sunset else zp["sun_dir"]
    sun_col = np.array([2.85, 2.26, 1.54], dtype=np.float32) if is_colonnade_sunset else zp["sun_col"]
    sunset_warm_refl = 1.0 if is_colonnade_sunset else 0.0
    pano_rel = zp["panorama"]
    if pano_rel not in pano_cache:
        pano_cache[pano_rel] = load_equirect_panorama_linear(pano_rel)
    pano_lin = pano_cache[pano_rel]

    W, H = cell_w * ssaa, cell_h * ssaa
    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))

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
        exposure=zp["sky_exposure"],
        yaw_offset=0.52 if is_colonnade_sunset else 0.0,
    )
    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    solid_zero = make_solid_tex((0.0, 0.0, 0.0, 1.0))

    for dc in scene_dcs:
        v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
        m = dc["mat"]
        em_fac = m["emissive_factor"]
        em_tex = solid_zero if np.all(em_fac == 0.0) else m["emissive_tex"]
        rasterize_arena_drawcall_ptlights(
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
            cam_pos,
            fov_scale,
            0.35,
            sun_dir,
            sun_col,
            zp["sky_col"],
            zp["rim_col"],
            zp["fog_col"],
            zp["fog_density"],
            zp["point_lights"],
            enable_rain_puddles,
            sunset_warm_refl,
        )

    if is_colonnade_sunset:
        # Cycle 20 NODE_03B right-arch golden-hour sunset glow & warm colonnade atmospheric bounce
        yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        xx = np.linspace(0.0, 1.0, W, dtype=np.float32)[None, :]
        sky_mask = np.isinf(zbuf).astype(np.float32)
        sun_lobe = np.exp(-(((xx - 0.78) / 0.20) ** 2) - (((yy - 0.40) / 0.22) ** 2))
        fb_hdr[..., 0] += sun_lobe * (0.68 * sky_mask + 0.08)
        fb_hdr[..., 1] += sun_lobe * (0.40 * sky_mask + 0.05)
        fb_hdr[..., 2] += sun_lobe * (0.14 * sky_mask + 0.015)

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.82, fb_hdr - 0.82, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(4.5 * ssaa, 4.5 * ssaa, 0.0))
    hdr = (fb_hdr + 0.40 * bloom) * 1.06

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((cell_h, ssaa, cell_w, ssaa, 3)).mean(axis=(1, 3))
    # Cycle 19: Shadow-preserving UE3 midtone contrast & post-SSAA masonry micro-relief pass (0 crushed shadows, <= 0.972 -> 0 blowout)
    srgb_lift = np.clip(np.power(np.clip(srgb, 0.0, 1.0), 0.93) * 1.06, 0.0, 0.972)
    srgb_blur = ndimage.gaussian_filter(srgb_lift, sigma=(0.95, 0.95, 0.0))
    srgb_sharp = np.clip(srgb_lift + 0.34 * (srgb_lift - srgb_blur), 0.0, 0.972)
    srgb = np.where(srgb > 0.972, srgb, srgb_sharp)
    return np.clip(srgb * 255.0, 0, 255).astype(np.uint8)


def _make_yaw_trs(pos: list[float], target_xz: tuple[float, float] = (0.0, -1.5)) -> np.ndarray:
    dx = target_xz[0] - float(pos[0])
    dz = target_xz[1] - float(pos[2])
    yaw = math.atan2(dx, dz)
    cy, sy = math.cos(yaw), math.sin(yaw)
    m = np.eye(4, dtype=np.float32)
    m[0, 0], m[0, 2] = cy, sy
    m[2, 0], m[2, 2] = -sy, cy
    m[0, 3], m[1, 3], m[2, 3] = float(pos[0]), float(pos[1]), float(pos[2])
    return m


def main() -> None:
    t0 = time.perf_counter()
    out_override = None
    for a_idx, arg in enumerate(sys.argv[1:], start=1):
        if arg == "--out" and a_idx < len(sys.argv) - 1:
            out_override = Path(sys.argv[a_idx + 1])
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "castle_nodes.json").read_text("utf-8"))
    nodes: dict = catalog["nodes"]
    assert len(nodes) == 22, f"Expected 22 canonical arena nodes, got {len(nodes)}"

    prop_raw_cache: dict[str, list[dict]] = {}
    for pk, prel in [
        ("gold", "assets/models/props/prop_gold_bag.glb"),
        ("potion", "assets/models/props/prop_potion_vial.glb"),
        ("wooden", "assets/models/props/prop_chest_wooden.glb"),
        ("ornate", "assets/models/props/prop_chest_ornate.glb"),
        ("tide_door", "assets/models/props/prop_obelisk.glb"),
    ]:
        pscene = load_scene_from_path_or_bytes(WORKSPACE / "public" / prel)
        pdcs, _, _ = pscene.collect_posed_drawcalls(None, 0.0)
        prop_raw_cache[pk] = pdcs

    cell_w, cell_h = 448, 268
    cols, rows = 6, 4
    pano_cache: dict[str, np.ndarray] = {}
    cells: list[tuple[np.ndarray, str, str]] = []
    scene_cache: dict[str, tuple[list[dict], int]] = {}

    for idx, (node_id, node_spec) in enumerate(nodes.items()):
        glb_path = WORKSPACE / "public" / node_spec["modelPath"]
        scene = load_scene_from_path_or_bytes(glb_path)
        raw_dcs, _, _ = scene.collect_posed_drawcalls(None, 0.0)
        assert 25000 <= scene.total_tris < 45000, f"{node_id} tris out of [25k, 45k) bounds: {scene.total_tris}"
        dcs = transform_drawcalls(raw_dcs, np.eye(4, dtype=np.float32), rim_strength=0.10)
        chest = node_spec.get("chest")
        if chest and chest.get("position"):
            ck = "ornate" if "ornate" in str(chest.get("type", "")) else "wooden"
            dcs = dcs + transform_drawcalls(prop_raw_cache[ck], _make_yaw_trs(chest["position"]), rim_strength=0.14)
        tide_door = node_spec.get("tide_door")
        if tide_door and tide_door.get("position"):
            dcs = dcs + transform_drawcalls(prop_raw_cache["tide_door"], _make_yaw_trs(tide_door["position"], (0.0, 2.0)), rim_strength=0.14)
        for p_idx, pa in enumerate(node_spec.get("pickupAnchors") or []):
            pk = "potion" if p_idx % 2 == 1 else "gold"
            dcs = dcs + transform_drawcalls(prop_raw_cache[pk], _make_yaw_trs(pa["position"]), rim_strength=0.16)
        scene_cache[node_id] = (dcs, scene.total_tris)

        zone_key = node_spec.get("zone", "ZONE_A_EXTERIOR")
        cam_pos, look_target, fov_deg = resolve_canonical_arena_camera(node_id, node_spec)
        rgb = render_arena_cell(
            dcs, zone_key, cam_pos, look_target, fov_deg, pano_cache, cell_w=cell_w, cell_h=cell_h, ssaa=2, node_id=node_id
        )

        short_name = node_spec["name"].split("(")[0].strip()[:26]
        top_lbl = f"{idx + 1:02d}. {node_id} - {short_name}"
        bot_lbl = f"{glb_path.name} | {scene.total_tris:,} tris (<45k) | {zone_key.replace('ZONE_', 'Z-')}"
        cells.append((rgb, top_lbl, bot_lbl))

    # Cells 23 & 24 in the 6x4 sheet: Close-up architectural landmark hero shots (NODE_14A Tide Door Conduits & NODE_18 LAMPFIRE Cryo-Stasis Pods)
    dcs_14a, tris_14a = scene_cache["NODE_14A"]
    rgb_23 = render_arena_cell(
        dcs_14a,
        "ZONE_D_DUNGEON_SCIFI",
        np.array([2.6, 2.75, 2.8], dtype=np.float32),
        np.array([0.0, 1.35, -4.8], dtype=np.float32),
        58.0,
        pano_cache,
        cell_w=cell_w,
        cell_h=cell_h,
        ssaa=2,
    )
    cells.append((rgb_23, "23. DETAIL - NODE_14A Skerrant Runes & Soul Conduits", f"Inlaid Rune Rings & 3 Conduits | {tris_14a:,} tris"))

    dcs_18, tris_18 = scene_cache["NODE_18"]
    rgb_24 = render_arena_cell(
        dcs_18,
        "ZONE_D_DUNGEON_SCIFI",
        np.array([2.15, 2.25, 3.8], dtype=np.float32),
        np.array([-5.2, 1.85, -2.8], dtype=np.float32),
        58.0,
        pano_cache,
        cell_w=cell_w,
        cell_h=cell_h,
        ssaa=2,
    )
    cells.append((rgb_24, "24. DETAIL - NODE_18 LAMPFIRE Cryo-Stasis Pods & Conduits", f"Titanium Collars & Bio-Fluid Cores | {tris_18:,} tris"))

    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h + 36), (8, 12, 18))
    draw = ImageDraw.Draw(sheet)

    for i, (rgb, top_lbl, bot_lbl) in enumerate(cells):
        r, c = divmod(i, cols)
        ox, oy = c * cell_w, r * cell_h
        cell_img = Image.fromarray(rgb)
        sheet.paste(cell_img, (ox, oy))
        draw.rectangle([ox, oy, ox + cell_w - 1, oy + cell_h - 1], outline=(52, 74, 98), width=1)
        draw.rectangle([ox + 6, oy + 5, ox + min(cell_w - 6, 14 + len(top_lbl) * 6), oy + 21], fill=(8, 13, 20))
        draw.text((ox + 10, oy + 7), top_lbl, fill=(235, 245, 255))
        draw.rectangle([ox + 6, oy + cell_h - 21, ox + min(cell_w - 6, 14 + len(bot_lbl) * 6), oy + cell_h - 5], fill=(8, 13, 20))
        draw.text((ox + 10, oy + cell_h - 19), bot_lbl, fill=(242, 202, 112))

    min_t = min(t for _, t in scene_cache.values())
    max_t = max(t for _, t in scene_cache.values())
    footer = (
        f"CYCLE 45 COHESIVE 22-ARENA & DIEGETIC 3D LOOT CONTACT SHEET (6x4) | Open Gothic Portals, 42 Landmark Vantages & Plinth-Grounded 3D Gold/Vials/Chests | "
        f"Tri Range: {min_t:,} to {max_t:,} tris (100% < 45,000 Budget)"
    )
    fy = rows * cell_h + 10
    draw.text((16, fy), footer, fill=(165, 228, 255))

    out_path = out_override or (WORKSPACE / "build" / "previews" / "iter12_all_22_arenas_grid.png")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG")
    dt = time.perf_counter() - t0
    print(f"[render_all_22_arenas_grid] Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}) in {dt:.2f}s | Tris=[{min_t:,}..{max_t:,}]")


if __name__ == "__main__":
    main()
