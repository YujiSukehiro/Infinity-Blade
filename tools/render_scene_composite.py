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
                env_s = (1.15 - rough * 0.72) * ao
                env_r = (pr * 0.85 + sky_col[0] * 0.35) * env_s
                env_g = (pg * 0.85 + sky_col[1] * 0.35) * env_s
                env_b = (pb * 0.85 + sky_col[2] * 0.35) * env_s

                rim_mask = ((1.0 - ndotv) ** 3.0) * min(1.0, max(0.0, 0.35 + 0.65 * (1.0 - ndotl)))
                rim_s = rim_strength * (0.4 + 0.6 * metal)

                # Dual Actor Foot Contact Shadow AO
                ground_ao = 1.0
                if foot_a[1] > -100.0 and abs(wpy - foot_a[1]) < 0.25:
                    r_p = math.hypot(wpx - foot_a[0], wpz - foot_a[2])
                    ground_ao = min(ground_ao, max(0.24, min(1.0, r_p / 0.65)))
                if foot_b[1] > -100.0 and abs(wpy - foot_b[1]) < 0.25:
                    r_t = math.hypot(wpx - foot_b[0], wpz - foot_b[2])
                    ground_ao = min(ground_ao, max(0.24, min(1.0, r_t / 0.88)))

                hemi = ny * 0.5 + 0.5
                amb_scale = (0.72 + 0.62 * hemi) * ao * ground_ao
                kd = 1.0 - metal

                er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                em_r = er * emissive_factor[0] * 2.5
                em_g = eg * emissive_factor[1] * 2.5
                em_b = eb * emissive_factor[2] * 2.5

                hr = albedo_r * kd * (sky_col[0] * amb_scale + sun_col[0] * ndotl * ground_ao / math.pi) + spec_r + env_r * f0_r + rim_col[0] * rim_mask * rim_s + em_r
                hg = albedo_g * kd * (sky_col[1] * amb_scale + sun_col[1] * ndotl * ground_ao / math.pi) + spec_g + env_g * f0_g + rim_col[1] * rim_mask * rim_s + em_g
                hb = albedo_b * kd * (sky_col[2] * amb_scale + sun_col[2] * ndotl * ground_ao / math.pi) + spec_b + env_b * f0_b + rim_col[2] * rim_mask * rim_s + em_b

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
    all_dcs = transform_drawcalls(body_dcs, actor_mat, rim_strength=0.90)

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
        all_dcs.extend(transform_drawcalls(eq_dcs, eq_world, rim_strength=0.95))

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


def main() -> None:
    out_dir = WORKSPACE / "build" / "previews"
    p_n11, t_n11 = load_node_combat_anchors("NODE_11", [0.0, 0.0, 1.15], [0.0, 0.0, -1.10])
    p_n02, t_n02 = load_node_combat_anchors("NODE_02", [0.0, 0.0, 1.15], [0.0, 0.0, -1.25])
    p_n18, t_n18 = load_node_combat_anchors("NODE_18", [0.0, 0.0, 1.45], [0.0, 0.0, -1.65])

    # Scene 1: NODE_11 Pinnacle Throne Room — Lower-Left Siris vs Raidriar (w/ Golden Sky Panorama)
    render_gameplay_composite(
        out_path=out_dir / "final_scene_01_throne_duel.png",
        caption="V4 NODE_11 Throne Room: Siris (Lower-Left) vs God King Raidriar (The Infinity Blade)",
        arena_rel="assets/models/arenas/node_11_throne_room.glb",
        zone_key="ZONE_C",
        player_pos=p_n11,
        titan_pos=t_n11,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_04.glb",
            "weapon": "assets/models/equipment/wpn_10.glb",
            "shield": "assets/models/equipment/shd_09.glb",
            "helm": "assets/models/equipment/hlm_18.glb",
            "anim": "Idle_Combat",
            "time": 0.15,
        },
        titan_spec={
            "body": "assets/models/characters/titan_07.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_12.glb",
            "scale": 1.08,
            "anim": "Idle_Combat",
            "time": 0.25,
        },
        is_giant=False,
    )

    # Scene 2: NODE_02 Courtyard Drawbridge — Siris vs Marrow Fiend (w/ Storm Cliffs Panorama & Flagstone Puddles)
    render_gameplay_composite(
        out_path=out_dir / "final_scene_02_courtyard_brute.png",
        caption="V4 NODE_02 Courtyard Bridge: Siris (Lower-Left) vs Marrow Fiend (Storm Cliffs & Wet Flagstones)",
        arena_rel="assets/models/arenas/node_02_drawbridge_tree.glb",
        zone_key="ZONE_A",
        player_pos=p_n02,
        titan_pos=t_n02,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_03.glb",
            "weapon": "assets/models/equipment/wpn_09.glb",
            "shield": "assets/models/equipment/shd_04.glb",
            "helm": "assets/models/equipment/hlm_01.glb",
            "anim": "Idle_Combat",
            "time": 0.10,
        },
        titan_spec={
            "body": "assets/models/characters/titan_15.glb",
            "weapon": "assets/models/equipment/wpn_15.glb",
            "shield": "assets/models/equipment/shd_05.glb",
            "scale": 1.34,
            "anim": "Intro_Taunt",
            "time": 0.30,
        },
        is_giant=False,
    )

    # Scene 3: NODE_18 Sci-Fi Rebirth Bay — Low-Angle 52deg FOV Siris vs Zero Mech (w/ Rebirth Cavern Panorama)
    render_gameplay_composite(
        out_path=out_dir / "final_scene_03_rebirth_zeromech.png",
        caption="V4 NODE_18 Rebirth Bay: Low-Angle Siris (The Infinity Blade) vs Zero Mech (2.15x)",
        arena_rel="assets/models/arenas/node_18_rebirth_chamber.glb",
        zone_key="ZONE_D_REBIRTH",
        player_pos=p_n18,
        titan_pos=t_n18,
        siris_spec={
            "body": "assets/models/equipment/siris_arm_06.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_25.glb",
            "helm": "assets/models/equipment/hlm_23.glb",
            "anim": "Idle_Combat",
            "time": 0.15,
        },
        titan_spec={
            "body": "assets/models/characters/titan_28.glb",
            "weapon": "assets/models/equipment/wpn_53.glb",
            "shield": "assets/models/equipment/shd_28.glb",
            "scale": 2.15,
            "anim": "Idle_Combat",
            "time": 0.20,
        },
        is_giant=True,
    )

    # Scene 4: Full-Bleed Right-58% Store Portrait (`STORE_PORTRAIT`) against Storm Cliffs Skybox!
    render_gameplay_composite(
        out_path=out_dir / "final_scene_04_store_portrait.png",
        caption="V5 STORE_PORTRAIT: Right-58% Full-Bleed 3D Siris (Helio Armor + Infinity Blade) over Storm Cliffs",
        arena_rel=None,
        zone_key="ZONE_STORE_STORM",
        player_pos=[0.0, 8.0, 0.0],
        titan_pos=[0.0, 8.0, 2.5],
        siris_spec={
            "body": "assets/models/equipment/siris_arm_06.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_25.glb",
            "helm": "assets/models/equipment/hlm_23.glb",
            "anim": "Idle_Store_Portrait",
            "time": 0.0,
        },
        titan_spec=None,
        is_store_portrait=True,
    )


if __name__ == "__main__":
    main()
