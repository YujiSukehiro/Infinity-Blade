#!/usr/bin/env python3
"""
v47 Neural PBR + 6-Step Parallax Occlusion Mapping (POM) + Chiaroscuro Rain/Brazier Showcase Renderer
(`tools/forge_pbr/render_v47_pbr_pom_showcase.py`)

Renders a `2560x1440` (`2x2` Grid, `2x2` SSAA per panel) showcase directly from the live
`.glb` arenas/characters (`node_00_prologue_throne.glb`, `node_01_river_bridge.glb`,
`siris_arm_05/01.glb`, `titan_07/17/09.glb`, `wpn_43.glb`) and newly forged neural PBR
`.webp` material sets (`env_vault_plaster`, `env_bricks`, `env_bridge_stone`,
`env_courtyard_stone`, `mat_forged_steel`, `mat_damascene_steel`, `mat_royal_gold_filigree`),
executing the exact 6-step POM raymarch + cavity self-shadowing + wet firelight bounce +
diagonal rain streaks & roaring fire-brazier plumes!
"""

from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage

WORKSPACE = Path(__file__).resolve().parents[2]
TOOLS_DIR = WORKSPACE / "tools"
sys.path.insert(0, str(TOOLS_DIR))

from render_glb_preview import load_scene_from_path_or_bytes, make_solid_tex, sample_tex_bilinear
from render_scene_composite import (
    ZONE_LIGHTING,
    fill_equirect_skybox,
    load_equirect_panorama_linear,
    spawn_actor_with_gear,
    transform_drawcalls,
)

DEFAULT_OUT = Path(
    "/Users/connor/.gemini/antigravity/brain/36c3f634-637e-4cd5-92fe-65c759fe8224/v47_neural_pbr_pom_showcase.png"
)


@njit(cache=True)
def rasterize_pom_chiaroscuro_drawcall(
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
    pano_rough_tex: np.ndarray,
    base_factor: np.ndarray,
    metal_factor: float,
    rough_factor: float,
    emissive_factor: np.ndarray,
    has_orm_tex: bool,
    has_normal_tex: bool,
    double_sided: bool,
    enable_pom: bool,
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
    point_pos: np.ndarray,
    point_col: np.ndarray,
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

                nx_g = (pw0 * n_world[i0, 0] + pw1 * n_world[i1, 0] + pw2 * n_world[i2, 0]) * flip_norm
                ny_g = (pw0 * n_world[i0, 1] + pw1 * n_world[i1, 1] + pw2 * n_world[i2, 1]) * flip_norm
                nz_g = (pw0 * n_world[i0, 2] + pw1 * n_world[i1, 2] + pw2 * n_world[i2, 2]) * flip_norm
                nl_g = math.sqrt(nx_g * nx_g + ny_g * ny_g + nz_g * nz_g) + 1e-8
                nx_g, ny_g, nz_g = nx_g / nl_g, ny_g / nl_g, nz_g / nl_g

                tx = pw0 * t_world[i0, 0] + pw1 * t_world[i1, 0] + pw2 * t_world[i2, 0]
                ty = pw0 * t_world[i0, 1] + pw1 * t_world[i1, 1] + pw2 * t_world[i2, 1]
                tz = pw0 * t_world[i0, 2] + pw1 * t_world[i1, 2] + pw2 * t_world[i2, 2]
                tw = t_world[i0, 3]
                ndott = nx_g * tx + ny_g * ty + nz_g * tz
                tx -= nx_g * ndott
                ty -= ny_g * ndott
                tz -= nz_g * ndott
                tl = math.sqrt(tx * tx + ty * ty + tz * tz) + 1e-8
                tx, ty, tz = tx / tl, ty / tl, tz / tl
                bx = (ny_g * tz - nz_g * ty) * tw
                by = (nz_g * tx - nx_g * tz) * tw
                bz = (nx_g * ty - ny_g * tx) * tw

                wpx = pw0 * v_world[i0, 0] + pw1 * v_world[i1, 0] + pw2 * v_world[i2, 0]
                wpy = pw0 * v_world[i0, 1] + pw1 * v_world[i1, 1] + pw2 * v_world[i2, 1]
                wpz = pw0 * v_world[i0, 2] + pw1 * v_world[i1, 2] + pw2 * v_world[i2, 2]

                dx_c = cam_pos[0] - wpx
                dy_c = cam_pos[1] - wpy
                dz_c = cam_pos[2] - wpz
                cam_dist = math.sqrt(dx_c * dx_c + dy_c * dy_c + dz_c * dz_c) + 1e-8
                vx, vy, vz = dx_c / cam_dist, dy_c / cam_dist, dz_c / cam_dist

                # 6-Step Parallax Occlusion Mapping (POM) + 2-tap Horizon Cavity Self-Occlusion
                pom_occ = 1.0
                if enable_pom and has_orm_tex and cam_dist < 16.0:
                    fade = 1.0 - max(0.0, min(1.0, (cam_dist - 9.0) / 7.0))
                    pom_scale = (0.015 if rough_factor < 0.6 else 0.024) * fade
                    tsv_x = vx * tx + vy * ty + vz * tz
                    tsv_y = vx * bx + vy * by + vz * bz
                    tsv_z = max(0.34, abs(vx * nx_g + vy * ny_g + vz * nz_g))
                    du = (tsv_x / tsv_z) * pom_scale / 6.0
                    dv = (tsv_y / tsv_z) * pom_scale / 6.0
                    cu, cv = u, v
                    or0, _, _, _ = sample_tex_bilinear(orm_tex, cu, cv)
                    curr_d = min(0.90, max(0.0, 1.0 - or0))
                    layer_d = 0.0
                    for _s in range(6):
                        if layer_d >= curr_d:
                            break
                        cu -= du
                        cv -= dv
                        or_s, _, _, _ = sample_tex_bilinear(orm_tex, cu, cv)
                        curr_d = min(0.90, max(0.0, 1.0 - or_s))
                        layer_d += 1.0 / 6.0
                    pu_prev, pv_prev = cu + du, cv + dv
                    or_prev, _, _, _ = sample_tex_bilinear(orm_tex, pu_prev, pv_prev)
                    after_d = curr_d - layer_d
                    before_d = min(0.90, max(0.0, 1.0 - or_prev)) - layer_d + (1.0 / 6.0)
                    w_sec = min(1.0, max(0.0, after_d / max(1e-4, after_d - before_d)))
                    u = cu * (1.0 - w_sec) + pu_prev * w_sec
                    v = cv * (1.0 - w_sec) + pv_prev * w_sec
                    or_c, _, _, _ = sample_tex_bilinear(orm_tex, u, v)
                    cd = min(0.90, max(0.0, 1.0 - or_c))
                    or_l1, _, _, _ = sample_tex_bilinear(orm_tex, u + 0.006, v + 0.009)
                    or_l2, _, _, _ = sample_tex_bilinear(orm_tex, u + 0.012, v + 0.018)
                    occ1 = max(0.0, cd - min(0.90, max(0.0, 1.0 - or_l1)))
                    occ2 = max(0.0, cd - min(0.90, max(0.0, 1.0 - or_l2)))
                    pom_occ = min(1.0, max(0.54, 1.0 - (occ1 * 0.95 + occ2 * 0.55)))

                ar, ag, ab, aa = sample_tex_bilinear(albedo_tex, u, v)
                if aa * base_factor[3] < 0.15:
                    continue
                zbuf[y, x] = depth

                albedo_r = ar * base_factor[0] * (0.58 + 0.42 * pom_occ)
                albedo_g = ag * base_factor[1] * (0.58 + 0.42 * pom_occ)
                albedo_b = ab * base_factor[2] * (0.58 + 0.42 * pom_occ)

                if has_orm_tex:
                    or_r, or_g, or_b, _ = sample_tex_bilinear(orm_tex, u, v)
                    ao = (or_r if or_r > 0.02 else 1.0) * pom_occ
                    min_r = 0.08 if enable_pom else 0.36
                    rough = min(1.0, max(min_r, or_g * rough_factor))
                    metal = min(1.0, max(0.0, or_b * metal_factor))
                else:
                    ao = pom_occ
                    min_r = 0.08 if enable_pom else 0.38
                    rough = min(1.0, max(min_r, rough_factor))
                    metal = min(1.0, max(0.0, metal_factor))

                nx, ny, nz = nx_g, ny_g, nz_g
                if has_normal_tex:
                    tnx, tny, tnz, _ = sample_tex_bilinear(normal_tex, u, v)
                    n_scale = 1.28 if enable_pom else 0.92
                    mnx = (tnx * 2.0 - 1.0) * n_scale
                    mny = (tny * 2.0 - 1.0) * n_scale
                    mnz = tnz * 2.0 - 1.0
                    # Tri-planar micro-normal relief only on rough masonry (keep polished marble mirror-clean)
                    if enable_pom and rough > 0.58 and cam_dist < 7.5:
                        micro = math.sin(wpx * 14.0 + wpz * 17.0) * math.cos(wpy * 19.0 - wpx * 13.0) * 0.025
                        mnx += micro
                        mny -= micro
                    wx = tx * mnx + bx * mny + nx_g * mnz
                    wy = ty * mnx + by * mny + ny_g * mnz
                    wz = tz * mnx + bz * mny + nz_g * mnz
                    wl = math.sqrt(wx * wx + wy * wy + wz * wz) + 1e-8
                    nx, ny, nz = wx / wl, wy / wl, wz / wl

                # Rain-slicked wet stone / obsidian step sheen (`final_step_135.png` & `final_step_205.png`)
                puddle_amt = 0.0
                if ny_g > 0.76 and metal < 0.30:
                    pw1 = math.sin(wpx * 1.75 + wpz * 1.15) * math.cos(wpx * 1.28 - wpz * 1.62)
                    pw2 = 0.52 * math.sin(wpx * 3.40 - wpz * 2.75 + 0.8)
                    wet_wave = min(1.0, max(0.0, (0.52 + 0.42 * (pw1 + pw2) - 0.12) / 0.52))
                    rough = rough * (1.0 - 0.48 * wet_wave) + 0.09 * (0.48 * wet_wave)
                    if rough < 0.28:
                        puddle_amt = min(1.0, (0.28 - rough) / 0.20)

                hx, hy, hz = vx + sun_dir[0], vy + sun_dir[1], vz + sun_dir[2]
                hl = math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-8
                hx, hy, hz = hx / hl, hy / hl, hz / hl

                ndotl = max(0.0, nx * sun_dir[0] + ny * sun_dir[1] + nz * sun_dir[2])
                ndotv = max(0.001, nx * vx + ny * vy + nz * vz)
                ndotv_g = max(0.0, nx_g * vx + ny_g * vy + nz_g * vz)
                horiz_occ = 1.0 if enable_pom else (min(1.0, max(0.0, (ndotv_g - 0.10) / 0.38)) ** 1.7)
                ndoth = max(0.0, nx * hx + ny * hy + nz * hz)

                a = rough * rough
                a2 = a * a
                denom = ndoth * ndoth * (a2 - 1.0) + 1.0
                D = a2 / (math.pi * denom * denom + 1e-6)
                k = ((rough + 1.0) ** 2) * 0.125
                G = (ndotv / (ndotv * (1.0 - k) + k)) * (ndotl / (ndotl * (1.0 - k) + k))

                f0_r = 0.045 * (1.0 - metal) + albedo_r * metal
                f0_g = 0.045 * (1.0 - metal) + albedo_g * metal
                f0_b = 0.045 * (1.0 - metal) + albedo_b * metal
                if puddle_amt > 0.01:
                    pf = min(0.75, (0.22 + 0.65 * ((1.0 - ndotv) ** 2.4)) * puddle_amt)
                    f0_r = max(f0_r, pf)
                    f0_g = max(f0_g, pf * 0.96)
                    f0_b = max(f0_b, pf * 0.92)

                fres_raw = (1.0 - max(0.0, vx * hx + vy * hy + vz * hz)) ** 5
                fres = fres_raw if enable_pom else (fres_raw * horiz_occ * 0.22)
                fr = f0_r + (1.0 - f0_r) * fres
                fg = f0_g + (1.0 - f0_g) * fres
                fb_f = f0_b + (1.0 - f0_b) * fres

                spec_scale = ((D * G) / (4.0 * max(ndotv, 0.08) * max(ndotl, 0.001) + 1e-5)) * (1.0 if enable_pom else horiz_occ)
                spec_r = fr * spec_scale * ndotl * sun_col[0]
                spec_g = fg * spec_scale * ndotl * sun_col[1]
                spec_b = fb_f * spec_scale * ndotl * sun_col[2]

                # PMREM-style roughness-filtered environment reflection (zero silhouette outline on armor!)
                rx = -vx + 2.0 * ndotv * nx
                ry = -vy + 2.0 * ndotv * ny
                rz = -vz + 2.0 * ndotv * nz
                ru = (math.atan2(rx, -rz) / (2.0 * math.pi) + 0.5) % 1.0
                rv = math.acos(min(1.0, max(-1.0, ry))) / math.pi
                ps_r, ps_g, ps_b, _ = sample_tex_bilinear(pano_tex, ru, 1.0 - rv)
                pb_r, pb_g, pb_b, _ = sample_tex_bilinear(pano_rough_tex, ru, 1.0 - rv)
                rb_mix = min(1.0, max(0.0, rough * 1.65))
                pr = ps_r * (1.0 - rb_mix) + pb_r * rb_mix
                pg = ps_g * (1.0 - rb_mix) + pb_g * rb_mix
                pb = ps_b * (1.0 - rb_mix) + pb_b * rb_mix
                up_mask = 1.0 if enable_pom else ((0.18 + 0.82 * max(0.0, ny)) * (0.06 + 0.94 * horiz_occ))
                env_s = ((max(0.0, 1.0 - rough * 0.82)) ** 1.45) * (0.52 + 0.65 * puddle_amt) * (0.35 + 0.65 * ao) * up_mask
                env_r = (pr * 0.82 + sky_col[0] * 0.26) * env_s
                env_g = (pg * 0.82 + sky_col[1] * 0.26) * env_s
                env_b = (pb * 0.82 + sky_col[2] * 0.26) * env_s

                # Multi-Brazier Warm Firelight Diffuse + Wet Specular Bounce (`point_pos`, `point_col`)
                pt_r, pt_g, pt_b = 0.0, 0.0, 0.0
                pt_spec_occ = 1.0 if enable_pom else (0.10 + 0.90 * horiz_occ)
                for pi in range(point_pos.shape[0]):
                    lp_r, lp_g, lp_b = point_col[pi, 0], point_col[pi, 1], point_col[pi, 2]
                    if lp_r + lp_g + lp_b > 0.01:
                        dxp = point_pos[pi, 0] - wpx
                        dyp = point_pos[pi, 1] - wpy
                        dzp = point_pos[pi, 2] - wpz
                        dsq = dxp * dxp + dyp * dyp + dzp * dzp + 1.05
                        atten = 1.0 / (dsq * (1.0 + 0.05 * dsq))
                        dl = math.sqrt(dxp * dxp + dyp * dyp + dzp * dzp) + 1e-8
                        lpx, lpy, lpz = dxp / dl, dyp / dl, dzp / dl
                        ndotlp = max(0.0, nx * lpx + ny * lpy + nz * lpz)
                        hpx, hpy, hpz = vx + lpx, vy + lpy, vz + lpz
                        hpl = math.sqrt(hpx * hpx + hpy * hpy + hpz * hpz) + 1e-8
                        ndothp = max(0.0, (nx * hpx + ny * hpy + nz * hpz) / hpl)
                        spec_exp = 72.0 * (1.0 - rough) + 8.0 * rough
                        spec_p = (ndothp ** spec_exp) * (0.45 + 1.15 * metal + 0.85 * (1.0 - rough)) * pt_spec_occ
                        kd_p = 1.0 - metal
                        pt_r += (albedo_r * kd_p * 0.68 + f0_r * spec_p) * lp_r * ndotlp * atten
                        pt_g += (albedo_g * kd_p * 0.68 + f0_g * spec_p) * lp_g * ndotlp * atten
                        pt_b += (albedo_b * kd_p * 0.68 + f0_b * spec_p) * lp_b * ndotlp * atten

                # Zero cartoon Fresnel outline on characters; subtle upward sky-sheen only
                if enable_pom:
                    rim_mask = ((1.0 - ndotv) ** 4.0) * max(0.0, ny) * 0.18
                    add_rim_r = min(0.06, rim_col[0] * rim_mask * rim_strength)
                    add_rim_g = min(0.07, rim_col[1] * rim_mask * rim_strength)
                    add_rim_b = min(0.09, rim_col[2] * rim_mask * rim_strength)
                else:
                    up_sheen = (max(0.0, ny) ** 2.2) * horiz_occ * (1.0 - rough * 0.75) * 0.045
                    add_rim_r = rim_col[0] * up_sheen
                    add_rim_g = rim_col[1] * up_sheen
                    add_rim_b = rim_col[2] * up_sheen

                ground_ao = 1.0
                if foot_a[1] > -100.0 and abs(wpy - foot_a[1]) < 0.25:
                    ground_ao = min(ground_ao, max(0.22, min(1.0, math.hypot(wpx - foot_a[0], wpz - foot_a[2]) / 0.72)))
                if foot_b[1] > -100.0 and abs(wpy - foot_b[1]) < 0.25:
                    ground_ao = min(ground_ao, max(0.22, min(1.0, math.hypot(wpx - foot_b[0], wpz - foot_b[2]) / 0.88)))

                hemi = ny * 0.5 + 0.5
                amb_scale = (0.58 + 0.68 * hemi) * ao * ground_ao
                kd = 1.0 - metal

                er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                em_r = er * emissive_factor[0] * 2.4
                em_g = eg * emissive_factor[1] * 2.4
                em_b = eb * emissive_factor[2] * 2.4

                hr = albedo_r * kd * (sky_col[0] * amb_scale + sun_col[0] * ndotl * ground_ao / math.pi) + spec_r * ground_ao + env_r * f0_r + pt_r + add_rim_r + em_r
                hg = albedo_g * kd * (sky_col[1] * amb_scale + sun_col[1] * ndotl * ground_ao / math.pi) + spec_g * ground_ao + env_g * f0_g + pt_g + add_rim_g + em_g
                hb = albedo_b * kd * (sky_col[2] * amb_scale + sun_col[2] * ndotl * ground_ao / math.pi) + spec_b * ground_ao + env_b * f0_b + pt_b + add_rim_b + em_b

                fog_f = min(0.80, max(0.0, 1.0 - math.exp(-((cam_dist * fog_density) ** 1.5))))
                fb_hdr[y, x, 0] = hr * (1.0 - fog_f) + fog_col[0] * fog_f
                fb_hdr[y, x, 1] = hg * (1.0 - fog_f) + fog_col[1] * fog_f
                fb_hdr[y, x, 2] = hb * (1.0 - fog_f) + fog_col[2] * fog_f


def _cluster_brazier_bowls(ember_verts: np.ndarray) -> list[dict]:
    """Splits merged `brazier_ember` dome vertices into individual 3D brazier bowl clusters."""
    clusters: list[list[np.ndarray]] = []
    for v in ember_verts:
        placed = False
        for cl in clusters:
            c0 = cl[0]
            if math.hypot(float(v[0] - c0[0]), float(v[2] - c0[2])) < 1.15:
                cl.append(v)
                placed = True
                break
        if not placed:
            clusters.append([v])
    bowls = []
    for cl in clusters:
        arr = np.asarray(cl, dtype=np.float32)
        cx = float(arr[:, 0].mean())
        cz = float(arr[:, 2].mean())
        ymin = float(arr[:, 1].min())
        ymax = float(arr[:, 1].max())
        rad = max(0.18, float(np.percentile(np.hypot(arr[:, 0] - cx, arr[:, 2] - cz), 92)))
        bowls.append({"pos": np.array([cx, ymin, cz], dtype=np.float32), "rim_y": ymin, "top_y": ymax, "radius": rad})
    return bowls


def stamp_atmospheric_rain_and_braziers_hdr(
    fb_hdr: np.ndarray,
    zbuf: np.ndarray,
    cam_pos: np.ndarray,
    view_rot: np.ndarray,
    fov_scale: float,
    brazier_bowls: list[dict],
    rain_intensity: float = 1.0,
) -> None:
    h, w, _ = fb_hdr.shape
    aspect = float(w) / float(h)

    # 1. Depth-tested jagged multi-tongue alpha-faded flames + warm smoke & sparks inside each 3D brazier bowl!
    rng_e = np.random.default_rng(4711)
    for bi, bowl in enumerate(brazier_bowls[:8]):
        bpos = bowl["pos"]
        rad_w = float(bowl["radius"]) * 1.12
        flame_h = max(0.56, rad_w * 1.95)
        vc = (bpos - cam_pos) @ view_rot.T
        zc = -float(vc[2])
        if zc <= 0.65:
            continue

        # Project bowl base & flame tip to screen bounds
        top_wp = bpos + np.array([0.0, flame_h, 0.0], dtype=np.float32)
        vc_top = (top_wp - cam_pos) @ view_rot.T
        sx_c = ((vc[0] / zc) * (fov_scale / aspect) * 0.5 + 0.5) * w
        sy_base = (0.5 - (vc[1] / zc) * fov_scale * 0.5) * h
        sy_top = (0.5 - (vc_top[1] / max(0.5, -float(vc_top[2]))) * fov_scale * 0.5) * h
        half_pw = max(6.0, (rad_w / zc) * (fov_scale / aspect) * 0.5 * w)
        ph = max(10.0, sy_base - sy_top)

        x0 = max(0, int(math.floor(sx_c - half_pw * 1.35)))
        x1 = min(w - 1, int(math.ceil(sx_c + half_pw * 1.35)))
        y0 = max(0, int(math.floor(sy_top - ph * 0.35)))
        y1 = min(h - 1, int(math.ceil(sy_base + ph * 0.14)))
        if x1 > x0 + 2 and y1 > y0 + 2:
            xs = (np.arange(x0, x1 + 1, dtype=np.float32)[None, :] - sx_c) / max(1.0, half_pw)
            ys = (sy_base - np.arange(y0, y1 + 1, dtype=np.float32)[:, None]) / max(1.0, ph)
            # Depth test against z-buffer (with slight front tolerance for bowl rim)
            z_patch = zbuf[y0 : y1 + 1, x0 : x1 + 1]
            vis = zc <= (z_patch + rad_w * 0.72)

            phase = bi * 1.93 + 0.6
            v01 = np.clip(ys, -0.15, 1.35)
            jag1 = 0.24 * np.sin(v01 * 15.0 + xs * 4.8 + phase) + 0.15 * np.cos(v01 * 27.0 - xs * 7.4 - phase)
            jag2 = 0.12 * np.sin(xs * 11.5 + v01 * 9.5 + phase * 1.7)
            jag = jag1 + jag2

            # 5 distinct jagged flame tongues across the bowl width (zero smooth egg dome!)
            flame_acc = np.zeros_like(vis, dtype=np.float32)
            tongues = [(-0.56, 0.72, 0.26), (-0.24, 0.96, 0.28), (0.04, 1.08, 0.30), (0.31, 0.90, 0.27), (0.58, 0.68, 0.25)]
            for tx_off, th_scale, tw_base in tongues:
                tv = v01 / max(0.25, th_scale)
                sway = 0.14 * np.sin(tv * 7.5 + phase + tx_off * 5.0) * np.clip(tv, 0.0, 1.2)
                tu = xs - tx_off - sway - jag * 0.22
                tw = np.maximum(0.045, tw_base * (1.0 - 0.76 * np.clip(tv, 0.0, 1.15)))
                body = np.exp(-((tu / tw) ** 2.0))
                v_cut = np.clip(1.04 - tv + jag * 0.30, 0.0, 1.0) ** 1.25
                b_fade = np.clip((tv + 0.12) / 0.20, 0.0, 1.0)
                flame_acc = np.maximum(flame_acc, body * v_cut * b_fade)

            # Soft dark-grey/warm smoke plume rising above the tongues
            smoke_w = 0.75 + 0.55 * np.clip(v01, 0.0, 1.4)
            smoke = (
                0.16
                * np.exp(-(((xs - 0.12 * np.sin(v01 * 4.0 + phase)) / smoke_w) ** 2.0))
                * np.clip((v01 - 0.20) / 0.55, 0.0, 1.0)
                * np.clip(1.42 - v01, 0.0, 1.0)
            )

            f_vis = flame_acc * vis
            s_vis = smoke * vis
            # Color ramp: deep crimson-orange outer edge -> fiery orange mid -> hot amber core (never solid yellow!)
            core = (np.clip(f_vis, 0.0, 1.0) ** 2.2) * np.clip(1.0 - 0.68 * v01, 0.0, 1.0)
            patch = fb_hdr[y0 : y1 + 1, x0 : x1 + 1]
            # Subtle smoke alpha darken + warm tint before additive flame tongues
            patch[..., 0] = patch[..., 0] * (1.0 - s_vis * 0.35) + s_vis * 0.22 + f_vis * (1.95 + 1.45 * core)
            patch[..., 1] = patch[..., 1] * (1.0 - s_vis * 0.38) + s_vis * 0.17 + f_vis * (0.42 + 1.25 * core)
            patch[..., 2] = patch[..., 2] * (1.0 - s_vis * 0.35) + s_vis * 0.16 + f_vis * (0.04 + 0.32 * core * core)

        # Tiny rising glowing embers above the flame tips
        for _ in range(12):
            wp = np.array(
                [
                    float(bpos[0]) + float(rng_e.uniform(-rad_w * 0.75, rad_w * 0.75)),
                    float(bpos[1]) + float(rng_e.uniform(0.18, flame_h * 1.45)),
                    float(bpos[2]) + float(rng_e.uniform(-rad_w * 0.75, rad_w * 0.75)),
                ],
                dtype=np.float32,
            )
            vce = (wp - cam_pos) @ view_rot.T
            zce = -float(vce[2])
            if zce <= 0.5:
                continue
            sx = int(((vce[0] / zce) * (fov_scale / aspect) * 0.5 + 0.5) * w)
            sy = int((0.5 - (vce[1] / zce) * fov_scale * 0.5) * h)
            if 2 <= sx < w - 2 and 2 <= sy < h - 2 and zce <= zbuf[sy, sx] + 0.20:
                fb_hdr[sy - 1 : sy + 1, sx - 1 : sx + 1, 0] += 1.95
                fb_hdr[sy - 1 : sy + 1, sx - 1 : sx + 1, 1] += 0.68
                fb_hdr[sy - 1 : sy + 1, sx - 1 : sx + 1, 2] += 0.10

    # 2. Diagonal storm rain streaks
    if rain_intensity > 0.01:
        rng = np.random.default_rng(4709)
        overlay = np.zeros((h, w), dtype=np.float32)
        for _ in range(150):
            rx0 = int(rng.integers(0, w))
            ry0 = int(rng.integers(0, h))
            rlen = int(rng.integers(int(h * 0.045), int(h * 0.10)))
            val = float(rng.uniform(0.05, 0.15)) * rain_intensity
            cv_dx = -int(rlen * 0.16)
            steps = max(8, rlen)
            xs = np.clip(np.linspace(rx0, rx0 + cv_dx, steps).astype(np.int32), 0, w - 1)
            ys = np.clip(np.linspace(ry0, ry0 + rlen, steps).astype(np.int32), 0, h - 1)
            taper = np.sin(np.linspace(0.0, math.pi, steps, dtype=np.float32))
            overlay[ys, xs] = np.maximum(overlay[ys, xs], val * taper)
        overlay = ndimage.gaussian_filter(overlay, sigma=0.75)
        fb_hdr[..., 0] += overlay * 0.68
        fb_hdr[..., 1] += overlay * 0.84
        fb_hdr[..., 2] += overlay * 1.05


def render_v47_panel(
    arena_rel: str,
    zone_key: str,
    cam_pos: np.ndarray,
    look_target: np.ndarray,
    fov_deg: float,
    point_lights: list[tuple[list[float], list[float]]],
    actors: list[dict],
    rain_intensity: float = 1.0,
    out_w: int = 1280,
    out_h: int = 720,
    ssaa: int = 2,
) -> Image.Image:
    z = dict(ZONE_LIGHTING[zone_key])
    if zone_key == "ZONE_C":
        # v47 Veo 3.1 Midnight Slate-Blue Thunderstorm & Silver-Blue Lightning Shafts (`#0d1522` .. `#1e2d42`)
        z["sun_col"] = np.array([1.48, 1.82, 2.22], dtype=np.float32)
        z["sky_col"] = np.array([0.072, 0.112, 0.178], dtype=np.float32)
        z["rim_col"] = np.array([0.68, 0.84, 1.05], dtype=np.float32)
        z["fog_col"] = np.array([0.055, 0.088, 0.138], dtype=np.float32)
        z["fog_density"] = 0.0082
        z["sky_exposure"] = 1.05
    arena_scene = load_scene_from_path_or_bytes(WORKSPACE / "public" / arena_rel)
    arena_raw, _, _ = arena_scene.collect_posed_drawcalls(None, 0.0)
    arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.10)

    actor_groups = []
    feet = []
    for act in actors:
        dcs, _ = spawn_actor_with_gear(
            body_rel=act["body"],
            pos=act["pos"],
            face_target=act.get("face_target"),
            yaw_override_rad=act.get("yaw"),
            scale=act.get("scale", 1.0),
            anim_name=act.get("anim", "Idle_Combat"),
            anim_time=act.get("time", 0.15),
            weapon_rel=act.get("weapon"),
            shield_rel=act.get("shield"),
            helm_rel=act.get("helm"),
            weapon_cyan_charge=bool(act.get("weapon_cyan_charge", False)),
        )
        actor_groups.append(dcs)
        feet.append(np.array(act["pos"], dtype=np.float32))

    foot_a = feet[0] if len(feet) >= 1 else np.array([0.0, -999.0, 0.0], dtype=np.float32)
    foot_b = feet[1] if len(feet) >= 2 else np.array([0.0, -999.0, 0.0], dtype=np.float32)

    W, H = out_w * ssaa, out_h * ssaa
    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    pano_lin = load_equirect_panorama_linear(z["panorama"]).copy()
    pano_rough = ndimage.gaussian_filter(pano_lin, sigma=(22.0, 22.0, 0.0)).astype(np.float32)

    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fill_equirect_skybox(fb_hdr, pano_lin, view_rot, fov_scale, exposure=z["sky_exposure"])
    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    solid_zero = make_solid_tex((0.0, 0.0, 0.0, 1.0))

    # Detect individual 3D brazier bowls & sink solid yellow hemisphere domes into flat glowing coal beds!
    ember_verts_list = []
    filtered_arena_dcs = []
    for dc in arena_dcs:
        ef = dc["mat"]["emissive_factor"]
        if ef[0] > 1.2 and ef[0] > ef[2] * 1.4:
            ember_verts_list.append(dc["v_world"])
            # Flatten dome vertices down to bowl rim as dark red-orange coals (zero protruding yellow egg!)
            bowls_dc = _cluster_brazier_bowls(dc["v_world"])
            vw_flat = dc["v_world"].copy()
            for bw in bowls_dc:
                bx, by_rim, bz = float(bw["pos"][0]), float(bw["rim_y"]), float(bw["pos"][2])
                mask = np.hypot(vw_flat[:, 0] - bx, vw_flat[:, 2] - bz) < 1.15
                vw_flat[mask, 1] = by_rim + (vw_flat[mask, 1] - by_rim) * 0.12
            coal_dc = dict(dc)
            coal_dc["v_world"] = vw_flat
            coal_mat = dict(dc["mat"])
            coal_mat["base_factor"] = np.array([0.06, 0.02, 0.01, 1.0], dtype=np.float32)
            coal_mat["emissive_factor"] = np.array([0.42, 0.08, 0.01], dtype=np.float32)
            coal_dc["mat"] = coal_mat
            filtered_arena_dcs.append(coal_dc)
        else:
            filtered_arena_dcs.append(dc)

    brazier_bowls = _cluster_brazier_bowls(np.vstack(ember_verts_list)) if ember_verts_list else []
    if brazier_bowls:
        p_pos = np.array([b["pos"] + np.array([0.0, 0.32, 0.0], dtype=np.float32) for b in brazier_bowls[:6]], dtype=np.float32)
        p_col = np.tile(np.array([[3.8, 1.62, 0.42]], dtype=np.float32), (p_pos.shape[0], 1))
    else:
        p_pos = np.array([p[0] for p in point_lights], dtype=np.float32)
        p_col = np.array([p[1] for p in point_lights], dtype=np.float32)

    all_batches = [(filtered_arena_dcs, 0.45, True)] + [(g, 0.12, False) for g in actor_groups]
    for group_dcs, nclip, use_pom in all_batches:
        for dc in group_dcs:
            v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
            m = dc["mat"]
            em_fac = m["emissive_factor"]
            em_tex = solid_zero if np.all(em_fac == 0.0) else m["emissive_tex"]
            rasterize_pom_chiaroscuro_drawcall(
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
                pano_rough,
                m["base_factor"],
                m["metal_factor"],
                m["rough_factor"],
                em_fac,
                m["has_orm_tex"],
                m["has_normal_tex"],
                m["double_sided"],
                use_pom,
                dc["rim_strength"],
                cam_pos,
                fov_scale,
                nclip,
                z["sun_dir"],
                z["sun_col"] * 0.82,
                z["sky_col"] * 0.85,
                z["rim_col"],
                z["fog_col"],
                z["fog_density"],
                p_pos,
                p_col,
                foot_a,
                foot_b,
            )

    stamp_atmospheric_rain_and_braziers_hdr(
        fb_hdr, zbuf, cam_pos, view_rot, fov_scale, brazier_bowls, rain_intensity=rain_intensity
    )

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.88, fb_hdr - 0.88, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(5.5 * ssaa, 5.5 * ssaa, 0.0))
    hdr = (fb_hdr + 0.36 * bloom) * 1.04

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((out_h, ssaa, out_w, ssaa, 3)).mean(axis=(1, 3))
    srgb_blur = ndimage.gaussian_filter(srgb, sigma=(0.85, 0.85, 0.0))
    srgb = np.clip(srgb + 0.24 * (srgb - srgb_blur), 0.0, 0.985)
    return Image.fromarray((srgb * 255.0).round().astype(np.uint8))


def main() -> None:
    t0 = time.perf_counter()
    out_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUT
    out_path.parent.mkdir(parents=True, exist_ok=True)

    throne_braziers = [
        ([-3.0, 2.15, -2.6], [4.2, 1.85, 0.52]),
        ([3.0, 2.15, -2.6], [4.2, 1.85, 0.52]),
        ([-2.4, 2.55, -5.0], [3.4, 1.48, 0.42]),
        ([2.4, 2.55, -5.0], [3.4, 1.48, 0.42]),
    ]
    throne_actors = [
        {
            "body": "assets/models/equipment/siris_arm_05.glb",
            "pos": np.array([-0.32, 0.0, 1.25], dtype=np.float32),
            "face_target": np.array([0.20, 0.0, -1.25], dtype=np.float32),
            "helm": "assets/models/equipment/hlm_05.glb",
            "weapon": "assets/models/equipment/wpn_05.glb",
        },
        {
            "body": "assets/models/characters/titan_17.glb",
            "pos": np.array([0.52, 0.0, -1.25], dtype=np.float32),
            "face_target": np.array([-0.32, 0.0, 1.25], dtype=np.float32),
            "weapon": "assets/models/equipment/wpn_26.glb",
        },
        {
            "body": "assets/models/characters/titan_07.glb",
            "pos": np.array([0.0, 0.95, -4.65], dtype=np.float32),
            "face_target": np.array([0.0, 0.95, 1.25], dtype=np.float32),
            "weapon": "assets/models/equipment/wpn_43.glb",
            "weapon_cyan_charge": True,
        },
    ]

    bridge_braziers = [
        ([-2.4, 2.5, -5.2], [3.6, 1.65, 0.52]),
        ([2.4, 2.5, -5.2], [3.6, 1.65, 0.52]),
    ]
    bridge_actors = [
        {
            "body": "assets/models/equipment/siris_arm_01.glb",
            "pos": np.array([-0.28, 0.0, 1.30], dtype=np.float32),
            "face_target": np.array([0.22, 0.0, -1.35], dtype=np.float32),
            "helm": "assets/models/equipment/hlm_01.glb",
            "weapon": "assets/models/equipment/wpn_01.glb",
            "shield": "assets/models/equipment/shd_01.glb",
        },
        {
            "body": "assets/models/characters/titan_09.glb",
            "pos": np.array([0.24, 0.0, -1.35], dtype=np.float32),
            "face_target": np.array([-0.28, 0.0, 1.30], dtype=np.float32),
            "weapon": "assets/models/equipment/wpn_18.glb",
        },
    ]

    p1 = render_v47_panel(
        arena_rel="assets/models/arenas/node_00_prologue_throne.glb",
        zone_key="ZONE_C",
        cam_pos=np.array([-0.68, 1.48, 3.05], dtype=np.float32),
        look_target=np.array([0.05, 1.18, -2.40], dtype=np.float32),
        fov_deg=52.0,
        point_lights=throne_braziers,
        actors=throne_actors,
        rain_intensity=0.85,
    )
    p2 = render_v47_panel(
        arena_rel="assets/models/arenas/node_00_prologue_throne.glb",
        zone_key="ZONE_C",
        cam_pos=np.array([-1.75, 0.82, 0.75], dtype=np.float32),
        look_target=np.array([0.45, 0.62, -3.45], dtype=np.float32),
        fov_deg=35.0,
        point_lights=throne_braziers,
        actors=[],
        rain_intensity=0.65,
    )
    p3 = render_v47_panel(
        arena_rel="assets/models/arenas/node_01_river_bridge.glb",
        zone_key="ZONE_A",
        cam_pos=np.array([-0.66, 1.44, 3.05], dtype=np.float32),
        look_target=np.array([0.05, 1.15, -2.20], dtype=np.float32),
        fov_deg=53.0,
        point_lights=bridge_braziers,
        actors=bridge_actors,
        rain_intensity=1.0,
    )
    p4 = render_v47_panel(
        arena_rel="assets/models/arenas/node_01_river_bridge.glb",
        zone_key="ZONE_A",
        cam_pos=np.array([-1.55, 0.58, 1.85], dtype=np.float32),
        look_target=np.array([0.65, 0.12, -2.15], dtype=np.float32),
        fov_deg=35.0,
        point_lights=bridge_braziers,
        actors=[],
        rain_intensity=0.80,
    )

    grid = Image.new("RGB", (2560, 1440), (10, 12, 16))
    panels = [
        (p1, (0, 0), "NODE_00 THRONE SANCTUARY — Veined Wet Marble, 4 Roaring Braziers & Rain Streaks"),
        (p2, (1280, 0), "NODE_00 GRAZING POM RELIEF — Veined Obsidian Marble, Gold Inlay & Gargoyle Stone"),
        (p3, (0, 720), "NODE_01 RIVER BRIDGE — Neural/2K Mossy Wet Cobblestones, Puddles & Storm Rain"),
        (p4, (1280, 720), "NODE_01 GRAZING POM RELIEF — Wet Basalt Cobble Relief, Moss Crevices & Ashlar"),
    ]
    draw = ImageDraw.Draw(grid)
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Menlo.ttc", 22)
    except Exception:
        font = ImageFont.load_default()

    for img, (ox, oy), lbl in panels:
        grid.paste(img, (ox, oy))
        draw.rectangle([ox + 16, oy + 14, ox + 1160, oy + 52], fill=(8, 10, 14))
        draw.text((ox + 26, oy + 20), lbl, fill=(238, 224, 192), font=font)

    grid.save(out_path, format="PNG")
    print(f"[showcase] Rendered 2560x1440 v47 Neural PBR + POM showcase in {time.perf_counter() - t0:.2f}s -> {out_path}")


if __name__ == "__main__":
    main()
