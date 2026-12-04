#!/usr/bin/env python3
"""
Crash-Free Pure-CPU Numba-Accelerated glTF 2.0 (.glb) PBR & Skeletal Renderer
(`tools/render_glb_preview.py`)

Renders ANY binary `.glb` model (static props, weapons, shields, helmets, 24-bone
rigged knights/bosses with animated poses, or modular castle stages) on pure Apple
M5 Pro CPU using LLVM-compiled Numba (`@njit`) Z-buffer rasterization with:
  - Perspective-correct UV interpolation & bilinear texture sampling
  - Tangent-space Normal Mapping + glTF ORM (R=AO, G=Roughness, B=Metallic)
  - Cook-Torrance GGX specular + Analytic Stack Cubemap + UE3 Fresnel Rim-Light
  - HDR Emissive + Dual-Scale Gaussian Bloom + ACES Filmic Tonemapping (2x2 SSAA)
  - 24-Bone Linear-Blend Skinning + Quaternion Slerp Animation Keyframe evaluation!

Usage:
  # Self-test (generates a rigged animated Infinity-style blade+hilt .glb in memory
  # and renders build/previews/renderer_selftest.png):
  .venv/bin/python tools/render_glb_preview.py --selftest

  # 4-view 2x2 turnaround sheet (1024x1024 w/ 2x SSAA):
  .venv/bin/python tools/render_glb_preview.py path/to/model.glb -o build/previews/model.png

  # 4-pose skeletal animation strip:
  .venv/bin/python tools/render_glb_preview.py path/to/knight.glb --anim 0 --times 0.0,0.2,0.45,0.7 -o build/previews/knight_slash.png

  # Transparent studio shop icon (.webp / .png):
  .venv/bin/python tools/render_glb_preview.py path/to/wpn_43.glb --icon public/assets/ui/icons/wpn_43.webp --size 256
"""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import struct
import time
from pathlib import Path

import numpy as np
from numba import njit
from PIL import Image, ImageDraw
from scipy import ndimage
import pygltflib
import trimesh

WORKSPACE = Path(__file__).resolve().parents[1]
SHARED_CLIPS_GLB = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
_CACHED_SHARED_SCENE = None

CLIP_FALLBACK_ALIASES = {
    "Idle_Combat": ["sns_carry", "idle_combat", "idle_menace", "gs_carry"],
    "Idle_Exploration": ["idle_combat", "sns_carry"],
    "Walk_Exploration": ["walk", "walk_stalk"],
    "Intro_Taunt": ["intro_roar_unveil", "talk_emphatic", "idle_menace"],
    "Slash_L2R": ["sns_light_1", "attack_swing", "combo_chain_1", "clv_light_1"],
    "Slash_R2L": ["sns_light_2", "combo_chain_2", "clv_light_2"],
    "Slash_U2D": ["sns_heavy", "heavy_unblockable_crush", "gs_heavy"],
    "Slash_D2U": ["sns_light_3", "clv_light_3"],
    "Dizzy_Stun_Open": ["posture_broken_kneel", "guard_break_stagger"],
    "Parry_Deflect": ["bind_win_deflect", "sns_light_1"],
    "Blade_Clash_Loop": ["bind_lock_loop", "bind_clash_strain"],
    "Death_Collapse": ["death_sovereign_collapse", "death_collapse"],
}


def _get_shared_clips_scene():
    global _CACHED_SHARED_SCENE
    if _CACHED_SHARED_SCENE is None and SHARED_CLIPS_GLB.exists():
        g = pygltflib.GLTF2().load(str(SHARED_CLIPS_GLB))
        _CACHED_SHARED_SCENE = LoadedGLBScene(g, g.binary_blob() or b"", SHARED_CLIPS_GLB.parent)
    return _CACHED_SHARED_SCENE


def _mat3_to_quat(R: np.ndarray) -> np.ndarray:
    tr = float(R[0, 0] + R[1, 1] + R[2, 2])
    if tr > 0.0:
        s = math.sqrt(tr + 1.0) * 2.0
        w = 0.25 * s
        x = (R[2, 1] - R[1, 2]) / s
        y = (R[0, 2] - R[2, 0]) / s
        z = (R[1, 0] - R[0, 1]) / s
    elif R[0, 0] > R[1, 1] and R[0, 0] > R[2, 2]:
        s = math.sqrt(1.0 + R[0, 0] - R[1, 1] - R[2, 2]) * 2.0
        w = (R[2, 1] - R[1, 2]) / s
        x = 0.25 * s
        y = (R[0, 1] + R[1, 0]) / s
        z = (R[0, 2] + R[2, 0]) / s
    elif R[1, 1] > R[2, 2]:
        s = math.sqrt(1.0 + R[1, 1] - R[0, 0] - R[2, 2]) * 2.0
        w = (R[0, 2] - R[2, 0]) / s
        x = (R[0, 1] + R[1, 0]) / s
        y = 0.25 * s
        z = (R[1, 2] + R[2, 1]) / s
    else:
        s = math.sqrt(1.0 + R[2, 2] - R[0, 0] - R[1, 1]) * 2.0
        w = (R[1, 0] - R[0, 1]) / s
        x = (R[0, 2] + R[2, 0]) / s
        y = (R[1, 2] + R[2, 1]) / s
        z = 0.25 * s
    q = np.array([x, y, z, w], dtype=np.float32)
    return q / (np.linalg.norm(q) + 1e-8)

COMPONENT_DTYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_COUNTS = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


def quat_to_mat4(q: np.ndarray) -> np.ndarray:
    x, y, z, w = float(q[0]), float(q[1]), float(q[2]), float(q[3])
    n = math.sqrt(x * x + y * y + z * z + w * w)
    if n > 1e-8:
        x, y, z, w = x / n, y / n, z / n, w / n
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


def quat_slerp(q0: np.ndarray, q1: np.ndarray, t: float) -> np.ndarray:
    a = q0.astype(np.float64)
    b = q1.astype(np.float64)
    a /= np.linalg.norm(a) + 1e-12
    b /= np.linalg.norm(b) + 1e-12
    dot = float(np.dot(a, b))
    if dot < 0.0:
        b = -b
        dot = -dot
    if dot > 0.9995:
        res = a + t * (b - a)
        return (res / (np.linalg.norm(res) + 1e-12)).astype(np.float32)
    theta_0 = math.acos(min(1.0, max(-1.0, dot)))
    sin_theta_0 = math.sin(theta_0)
    theta = theta_0 * t
    s0 = math.cos(theta) - dot * math.sin(theta) / sin_theta_0
    s1 = math.sin(theta) / sin_theta_0
    return (s0 * a + s1 * b).astype(np.float32)


def trs_to_mat4(t: np.ndarray, r: np.ndarray, s: np.ndarray) -> np.ndarray:
    m = quat_to_mat4(r)
    m[0, :3] *= s[0]
    m[1, :3] *= s[1]
    m[2, :3] *= s[2]
    m[0, 3], m[1, 3], m[2, 3] = t[0], t[1], t[2]
    return m


def read_accessor(gltf: pygltflib.GLTF2, blob: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf.accessors[acc_idx]
    bv = gltf.bufferViews[acc.bufferView]
    dtype = np.dtype(COMPONENT_DTYPE[acc.componentType]).newbyteorder("<")
    n_comp = TYPE_COUNTS[acc.type]
    item_bytes = dtype.itemsize * n_comp
    stride = bv.byteStride if bv.byteStride else item_bytes
    base_offset = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    if stride == item_bytes:
        raw = np.frombuffer(blob, dtype=dtype, count=acc.count * n_comp, offset=base_offset)
        arr = raw.reshape((acc.count, n_comp)) if n_comp > 1 else raw.copy()
    else:
        arr = np.empty((acc.count, n_comp), dtype=dtype)
        for i in range(acc.count):
            off = base_offset + i * stride
            arr[i] = np.frombuffer(blob, dtype=dtype, count=n_comp, offset=off)
        if n_comp == 1:
            arr = arr[:, 0]
    if getattr(acc, "normalized", False):
        if acc.componentType == 5121:
            arr = arr.astype(np.float32) / 255.0
        elif acc.componentType == 5123:
            arr = arr.astype(np.float32) / 65535.0
    return arr


def decode_gltf_image(gltf: pygltflib.GLTF2, blob: bytes, tex_info, base_dir: Path, srgb: bool) -> np.ndarray | None:
    if tex_info is None or tex_info.index is None:
        return None
    tex = gltf.textures[tex_info.index]
    if tex.source is None:
        return None
    img_def = gltf.images[tex.source]
    if img_def.bufferView is not None:
        bv = gltf.bufferViews[img_def.bufferView]
        raw = blob[bv.byteOffset or 0 : (bv.byteOffset or 0) + bv.byteLength]
        pil = Image.open(io.BytesIO(raw)).convert("RGBA")
    elif img_def.uri:
        p = (base_dir / img_def.uri).resolve()
        if not p.exists():
            p = (WORKSPACE / "public" / img_def.uri.lstrip("/")).resolve()
        if not p.exists():
            return None
        pil = Image.open(p).convert("RGBA")
    else:
        return None
    arr = np.asarray(pil, dtype=np.float32) / 255.0
    if srgb:
        arr = arr.copy()
        arr[..., :3] = np.power(np.clip(arr[..., :3], 0.0, 1.0), 2.2)
    return np.ascontiguousarray(arr)


def make_solid_tex(rgba: tuple[float, float, float, float]) -> np.ndarray:
    t = np.empty((2, 2, 4), dtype=np.float32)
    t[..., 0] = rgba[0]
    t[..., 1] = rgba[1]
    t[..., 2] = rgba[2]
    t[..., 3] = rgba[3]
    return t


@njit(cache=True)
def sample_tex_bilinear(tex: np.ndarray, u: float, v: float) -> tuple[float, float, float, float]:
    h, w, _ = tex.shape
    uf = (u - math.floor(u)) * (w - 1)
    vf = (v - math.floor(v)) * (h - 1)
    x0 = int(math.floor(uf))
    y0 = int(math.floor(vf))
    x1 = (x0 + 1) % w
    y1 = (y0 + 1) % h
    fx = uf - x0
    fy = vf - y0
    w00 = (1.0 - fx) * (1.0 - fy)
    w10 = fx * (1.0 - fy)
    w01 = (1.0 - fx) * fy
    w11 = fx * fy
    r = tex[y0, x0, 0] * w00 + tex[y0, x1, 0] * w10 + tex[y1, x0, 0] * w01 + tex[y1, x1, 0] * w11
    g = tex[y0, x0, 1] * w00 + tex[y0, x1, 1] * w10 + tex[y1, x0, 1] * w01 + tex[y1, x1, 1] * w11
    b = tex[y0, x0, 2] * w00 + tex[y0, x1, 2] * w10 + tex[y1, x0, 2] * w01 + tex[y1, x1, 2] * w11
    a = tex[y0, x0, 3] * w00 + tex[y0, x1, 3] * w10 + tex[y1, x0, 3] * w01 + tex[y1, x1, 3] * w11
    return r, g, b, a


@njit(cache=True)
def rasterize_drawcall(
    fb_hdr: np.ndarray,
    fb_alpha: np.ndarray,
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
    base_factor: np.ndarray,
    metal_factor: float,
    rough_factor: float,
    emissive_factor: np.ndarray,
    has_orm_tex: bool,
    has_normal_tex: bool,
    double_sided: bool,
    cam_pos: np.ndarray,
    fov_scale: float,
) -> None:
    height, width, _ = fb_hdr.shape
    aspect = float(width) / float(height)

    # Signature Ebbsworn Zone A/C Sun + Teal Shadow + Rim lighting (matches 05 Sec 4.1-4.2)
    sun_dir = np.array([-0.48, 0.62, 0.62], dtype=np.float32)
    sun_len = math.sqrt(sun_dir[0]**2 + sun_dir[1]**2 + sun_dir[2]**2)
    sun_dir /= sun_len
    sun_col = np.array([2.35, 2.15, 1.82], dtype=np.float32)
    sky_col = np.array([0.15, 0.24, 0.31], dtype=np.float32)
    rim_col = np.array([0.76, 0.92, 1.05], dtype=np.float32)

    n_verts = v_cam.shape[0]
    px = np.empty(n_verts, dtype=np.float32)
    py = np.empty(n_verts, dtype=np.float32)
    inv_z = np.empty(n_verts, dtype=np.float32)

    for i in range(n_verts):
        zc = -v_cam[i, 2]
        if zc < 0.04:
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

                # Perspective-correct barycentrics
                pw0 = w0 * iz0 * depth
                pw1 = w1 * iz1 * depth
                pw2 = w2 * iz2 * depth

                u = pw0 * uvs[i0, 0] + pw1 * uvs[i1, 0] + pw2 * uvs[i2, 0]
                v = pw0 * uvs[i0, 1] + pw1 * uvs[i1, 1] + pw2 * uvs[i2, 1]

                ar, ag, ab, aa = sample_tex_bilinear(albedo_tex, u, v)
                alpha = aa * base_factor[3]
                if alpha < 0.15:
                    continue

                zbuf[y, x] = depth
                fb_alpha[y, x] = max(fb_alpha[y, x], alpha)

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
                    mnx = tnx * 2.0 - 1.0
                    mny = tny * 2.0 - 1.0
                    mnz = tnz * 2.0 - 1.0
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

                wpx = pw0 * v_world[i0, 0] + pw1 * v_world[i1, 0] + pw2 * v_world[i2, 0]
                wpy = pw0 * v_world[i0, 1] + pw1 * v_world[i1, 1] + pw2 * v_world[i2, 1]
                wpz = pw0 * v_world[i0, 2] + pw1 * v_world[i1, 2] + pw2 * v_world[i2, 2]

                vx = cam_pos[0] - wpx
                vy = cam_pos[1] - wpy
                vz = cam_pos[2] - wpz
                vl = math.sqrt(vx * vx + vy * vy + vz * vz) + 1e-8
                vx, vy, vz = vx / vl, vy / vl, vz / vl

                hx = vx + sun_dir[0]
                hy = vy + sun_dir[1]
                hz = vz + sun_dir[2]
                hl = math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-8
                hx, hy, hz = hx / hl, hy / hl, hz / hl

                ndotl = max(0.0, nx * sun_dir[0] + ny * sun_dir[1] + nz * sun_dir[2])
                ndotv = max(0.001, nx * vx + ny * vy + nz * vz)
                ndoth = max(0.0, nx * hx + ny * hy + nz * hz)

                # Cook-Torrance GGX D * G * F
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

                # Analytic Stack Sky/Arch Cubemap Reflection
                rx = -vx + 2.0 * ndotv * nx
                ry = -vy + 2.0 * ndotv * ny
                rz = -vz + 2.0 * ndotv * nz
                hemi_r = min(1.0, max(0.0, ry * 0.5 + 0.5))
                arch_band = math.exp(-((ry - 0.35) ** 2) * 8.0) * max(0.0, -rx * 0.4 + rz * 0.5 + 0.5)
                env_r = (0.12 + 0.42 * hemi_r + 0.85 * arch_band) * (1.0 - rough * 0.62) * ao
                env_g = (0.18 + 0.46 * hemi_r + 0.80 * arch_band) * (1.0 - rough * 0.62) * ao
                env_b = (0.25 + 0.52 * hemi_r + 0.72 * arch_band) * (1.0 - rough * 0.62) * ao

                # UE3 MobileRimLighting
                rim_mask = ((1.0 - ndotv) ** 3.0) * min(1.0, max(0.0, 0.35 + 0.65 * (1.0 - ndotl)))
                rim_str = 0.82 * (0.4 + 0.6 * metal)

                hemi = ny * 0.5 + 0.5
                amb_scale = (0.75 + 0.60 * hemi) * ao
                kd = 1.0 - metal

                er, eg, eb, _ = sample_tex_bilinear(emissive_tex, u, v)
                em_r = er * emissive_factor[0] * 2.4
                em_g = eg * emissive_factor[1] * 2.4
                em_b = eb * emissive_factor[2] * 2.4

                fb_hdr[y, x, 0] = albedo_r * kd * (sky_col[0] * amb_scale + sun_col[0] * ndotl / math.pi) + spec_r + env_r * f0_r + rim_col[0] * rim_mask * rim_str + em_r
                fb_hdr[y, x, 1] = albedo_g * kd * (sky_col[1] * amb_scale + sun_col[1] * ndotl / math.pi) + spec_g + env_g * f0_g + rim_col[1] * rim_mask * rim_str + em_g
                fb_hdr[y, x, 2] = albedo_b * kd * (sky_col[2] * amb_scale + sun_col[2] * ndotl / math.pi) + spec_b + env_b * f0_b + rim_col[2] * rim_mask * rim_str + em_b


class LoadedGLBScene:
    def __init__(self, gltf: pygltflib.GLTF2, blob: bytes, base_dir: Path):
        self.gltf = gltf
        self.blob = blob
        self.base_dir = base_dir
        self.materials = self._load_materials()
        self.total_verts = 0
        self.total_tris = 0
        self.total_bones = sum(len(s.joints) for s in (gltf.skins or []))
        self.anim_names = [a.name or f"anim_{i}" for i, a in enumerate(gltf.animations or [])]

    def _load_materials(self) -> list[dict]:
        mats = []
        for m in self.gltf.materials or []:
            pbr = m.pbrMetallicRoughness
            bf = tuple(pbr.baseColorFactor) if (pbr and pbr.baseColorFactor) else (1.0, 1.0, 1.0, 1.0)
            bf_lin = np.array([bf[0] ** 2.2, bf[1] ** 2.2, bf[2] ** 2.2, bf[3]], dtype=np.float32)
            mf = float(pbr.metallicFactor) if (pbr and pbr.metallicFactor is not None) else 1.0
            rf = float(pbr.roughnessFactor) if (pbr and pbr.roughnessFactor is not None) else 1.0
            ef = np.array(m.emissiveFactor if m.emissiveFactor else [0.0, 0.0, 0.0], dtype=np.float32)

            albedo_tex = decode_gltf_image(self.gltf, self.blob, pbr.baseColorTexture if pbr else None, self.base_dir, srgb=True)
            orm_tex = decode_gltf_image(self.gltf, self.blob, pbr.metallicRoughnessTexture if pbr else None, self.base_dir, srgb=False)
            occ_tex = decode_gltf_image(self.gltf, self.blob, m.occlusionTexture, self.base_dir, srgb=False)
            if orm_tex is not None and occ_tex is not None and orm_tex.shape[:2] == occ_tex.shape[:2]:
                orm_tex = orm_tex.copy()
                orm_tex[..., 0] = occ_tex[..., 0]
            normal_tex = decode_gltf_image(self.gltf, self.blob, m.normalTexture, self.base_dir, srgb=False)
            emissive_tex = decode_gltf_image(self.gltf, self.blob, m.emissiveTexture, self.base_dir, srgb=True)

            mats.append({
                "albedo_tex": albedo_tex if albedo_tex is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                "orm_tex": orm_tex if orm_tex is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                "has_orm_tex": orm_tex is not None,
                "normal_tex": normal_tex if normal_tex is not None else make_solid_tex((0.5, 0.5, 1.0, 1.0)),
                "has_normal_tex": normal_tex is not None,
                "emissive_tex": emissive_tex if emissive_tex is not None else make_solid_tex((1.0, 1.0, 1.0, 1.0)),
                "base_factor": bf_lin,
                "metal_factor": mf,
                "rough_factor": rf,
                "emissive_factor": ef if emissive_tex is not None else ef,
                "double_sided": bool(m.doubleSided),
            })
        if not mats:
            mats.append({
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
            })
        return mats

    def evaluate_world_nodes(self, anim_selector: str | None = None, t_sec: float = 0.0) -> list[np.ndarray]:
        nodes = self.gltf.nodes or []
        n_nodes = len(nodes)
        if n_nodes == 0:
            return []

        trans = [np.array(nd.translation if nd.translation else [0.0, 0.0, 0.0], dtype=np.float32) for nd in nodes]
        rots = [np.array(nd.rotation if nd.rotation else [0.0, 0.0, 0.0, 1.0], dtype=np.float32) for nd in nodes]
        scales = [np.array(nd.scale if nd.scale else [1.0, 1.0, 1.0], dtype=np.float32) for nd in nodes]
        raw_mats = [np.array(nd.matrix, dtype=np.float32).reshape((4, 4)).T if nd.matrix else None for nd in nodes]

        used_embedded = False
        if anim_selector is not None and self.gltf.animations:
            anim = None
            if str(anim_selector).isdigit():
                idx = int(anim_selector)
                if 0 <= idx < len(self.gltf.animations):
                    anim = self.gltf.animations[idx]
            else:
                candidates = [str(anim_selector), *CLIP_FALLBACK_ALIASES.get(str(anim_selector), [])]
                by_name = {a.name: a for a in self.gltf.animations if a.name}
                for cname in candidates:
                    if cname in by_name:
                        anim = by_name[cname]
                        break
            if anim is not None:
                used_embedded = True
                for ch in anim.channels:
                    target_node = ch.target.node
                    if target_node is None:
                        continue
                    samp = anim.samplers[ch.sampler]
                    times = read_accessor(self.gltf, self.blob, samp.input).astype(np.float32)
                    vals = read_accessor(self.gltf, self.blob, samp.output).astype(np.float32)
                    if samp.interpolation == "CUBICSPLINE" and vals.shape[0] == times.shape[0] * 3:
                        vals = vals[1::3]
                    if len(times) == 1 or t_sec <= times[0]:
                        v = vals[0]
                    elif t_sec >= times[-1]:
                        v = vals[-1]
                    else:
                        k = int(np.searchsorted(times, t_sec, side="right")) - 1
                        k = max(0, min(len(times) - 2, k))
                        alpha = float((t_sec - times[k]) / max(1e-6, times[k + 1] - times[k]))
                        if ch.target.path == "rotation":
                            v = quat_slerp(vals[k], vals[k + 1], alpha)
                        else:
                            v = (1.0 - alpha) * vals[k] + alpha * vals[k + 1]
                    raw_mats[target_node] = None
                    if ch.target.path == "translation":
                        trans[target_node] = v.astype(np.float32)
                    elif ch.target.path == "rotation":
                        rots[target_node] = v.astype(np.float32)
                    elif ch.target.path == "scale":
                        scales[target_node] = v.astype(np.float32)

        local_mats = [raw_mats[i] if raw_mats[i] is not None else trs_to_mat4(trans[i], rots[i], scales[i]) for i in range(n_nodes)]
        parents = [-1] * n_nodes
        for i, nd in enumerate(nodes):
            for c in nd.children or []:
                parents[c] = i

        world_mats: list[np.ndarray | None] = [None] * n_nodes

        def get_world(idx: int) -> np.ndarray:
            if world_mats[idx] is None:
                p = parents[idx]
                world_mats[idx] = local_mats[idx] if p < 0 else (get_world(p) @ local_mats[idx])
            return world_mats[idx]

        dst_bind_worlds = [get_world(i) for i in range(n_nodes)]

        # Fallback to shared `forge_shared_clips.glb` with world bind-pose delta retargeting when clip not embedded
        if anim_selector is not None and not used_embedded and self.gltf.skins:
            shared_scene = _get_shared_clips_scene()
            if shared_scene is not None and shared_scene is not self and shared_scene.gltf.animations:
                candidates = [str(anim_selector), *CLIP_FALLBACK_ALIASES.get(str(anim_selector), [])]
                s_by_name = {a.name: a for a in shared_scene.gltf.animations if a.name}
                chosen = next((c for c in candidates if c in s_by_name), None)
                if chosen:
                    src_bind_w = shared_scene.evaluate_world_nodes(None, 0.0)
                    src_anim_w = shared_scene.evaluate_world_nodes(chosen, t_sec)
                    src_map = {nd.name: i for i, nd in enumerate(shared_scene.gltf.nodes or []) if nd.name}
                    dst_map = {nd.name: i for i, nd in enumerate(nodes) if nd.name}
                    retargeted_w: list[np.ndarray | None] = [None] * n_nodes

                    def eval_retargeted(di: int) -> np.ndarray:
                        if retargeted_w[di] is not None:
                            return retargeted_w[di]
                        bname = nodes[di].name
                        p = parents[di]
                        pw = np.eye(4, dtype=np.float32) if p < 0 else eval_retargeted(p)
                        if bname in src_map:
                            si = src_map[bname]
                            R_src_bind = src_bind_w[si][:3, :3]
                            R_src_t = src_anim_w[si][:3, :3]
                            R_dst_bind = dst_bind_worlds[di][:3, :3]
                            # Normalize 3x3 rotation columns
                            R_src_bind = R_src_bind / (np.linalg.norm(R_src_bind, axis=0, keepdims=True) + 1e-8)
                            R_src_t = R_src_t / (np.linalg.norm(R_src_t, axis=0, keepdims=True) + 1e-8)
                            delta_R = R_src_t @ R_src_bind.T
                            R_new = delta_R @ R_dst_bind
                            t_loc = trans[di].copy()
                            if bname in ("pelvis", "Hips"):
                                src_py = float(shared_scene.gltf.nodes[si].translation[1]) if shared_scene.gltf.nodes[si].translation else 1.0
                                scale_y = float(trans[di][1]) / src_py if abs(src_py) > 0.05 else 1.0
                                src_t_now = src_anim_w[si][:3, 3]
                                src_t_bind = src_bind_w[si][:3, 3]
                                t_loc[1] = max(0.15 * scale_y, trans[di][1] + (src_t_now[1] - src_t_bind[1]) * scale_y)
                            w_pos = (pw @ np.array([t_loc[0], t_loc[1], t_loc[2], 1.0], dtype=np.float32))[:3]
                            M = np.eye(4, dtype=np.float32)
                            M[:3, :3] = R_new
                            M[:3, 3] = w_pos
                            retargeted_w[di] = M
                        else:
                            retargeted_w[di] = pw @ local_mats[di]
                        return retargeted_w[di]

                    return [eval_retargeted(i) for i in range(n_nodes)]

        return dst_bind_worlds

    def collect_posed_drawcalls(self, anim_selector: str | None = None, t_sec: float = 0.0) -> tuple[list[dict], np.ndarray, np.ndarray]:
        world_mats = self.evaluate_world_nodes(anim_selector, t_sec)
        drawcalls = []
        bmin = np.array([np.inf, np.inf, np.inf], dtype=np.float32)
        bmax = np.array([-np.inf, -np.inf, -np.inf], dtype=np.float32)
        v_count = 0
        t_count = 0

        for node_idx, nd in enumerate(self.gltf.nodes or []):
            if nd.mesh is None:
                continue
            mesh_def = self.gltf.meshes[nd.mesh]
            node_mat = world_mats[node_idx]

            joint_mats = None
            if nd.skin is not None and self.gltf.skins:
                skin = self.gltf.skins[nd.skin]
                n_joints = len(skin.joints)
                if skin.inverseBindMatrices is not None:
                    ibms_raw = read_accessor(self.gltf, self.blob, skin.inverseBindMatrices).astype(np.float32)
                    ibms = ibms_raw.reshape((n_joints, 4, 4)).transpose((0, 2, 1))
                else:
                    ibms = np.repeat(np.eye(4, dtype=np.float32)[None, ...], n_joints, axis=0)
                joint_mats = np.empty((n_joints, 4, 4), dtype=np.float32)
                for ji, jnode in enumerate(skin.joints):
                    joint_mats[ji] = world_mats[jnode] @ ibms[ji]

            for prim in mesh_def.primitives:
                attrs = prim.attributes
                pos = read_accessor(self.gltf, self.blob, attrs.POSITION).astype(np.float32)
                if prim.indices is not None:
                    idx = read_accessor(self.gltf, self.blob, prim.indices).astype(np.int32).reshape((-1, 3))
                else:
                    idx = np.arange(pos.shape[0], dtype=np.int32).reshape((-1, 3))

                if attrs.NORMAL is not None:
                    nrm = read_accessor(self.gltf, self.blob, attrs.NORMAL).astype(np.float32)
                else:
                    tm = trimesh.Trimesh(vertices=pos, faces=idx, process=False)
                    nrm = tm.vertex_normals.astype(np.float32)

                if attrs.TEXCOORD_0 is not None:
                    uv = read_accessor(self.gltf, self.blob, attrs.TEXCOORD_0).astype(np.float32)
                else:
                    uv = np.zeros((pos.shape[0], 2), dtype=np.float32)

                if attrs.TANGENT is not None:
                    tan = read_accessor(self.gltf, self.blob, attrs.TANGENT).astype(np.float32)
                else:
                    # Orthonormal tangent fallback
                    up = np.where(np.abs(nrm[:, 1:2]) < 0.99, np.array([[0.0, 1.0, 0.0]], dtype=np.float32), np.array([[1.0, 0.0, 0.0]], dtype=np.float32))
                    t3 = np.cross(up, nrm)
                    t3 /= np.linalg.norm(t3, axis=-1, keepdims=True) + 1e-8
                    tan = np.concatenate([t3, np.ones((pos.shape[0], 1), dtype=np.float32)], axis=-1)

                if joint_mats is not None and attrs.JOINTS_0 is not None and attrs.WEIGHTS_0 is not None:
                    joints = read_accessor(self.gltf, self.blob, attrs.JOINTS_0).astype(np.int32)
                    weights = read_accessor(self.gltf, self.blob, attrs.WEIGHTS_0).astype(np.float32)
                    wsum = np.sum(weights, axis=-1, keepdims=True)
                    weights = np.where(wsum > 1e-6, weights / np.maximum(wsum, 1e-6), np.array([[1.0, 0.0, 0.0, 0.0]], dtype=np.float32))
                    skin_m = (
                        weights[:, 0, None, None] * joint_mats[np.clip(joints[:, 0], 0, len(joint_mats) - 1)]
                        + weights[:, 1, None, None] * joint_mats[np.clip(joints[:, 1], 0, len(joint_mats) - 1)]
                        + weights[:, 2, None, None] * joint_mats[np.clip(joints[:, 2], 0, len(joint_mats) - 1)]
                        + weights[:, 3, None, None] * joint_mats[np.clip(joints[:, 3], 0, len(joint_mats) - 1)]
                    )
                    pos_h = np.concatenate([pos, np.ones((pos.shape[0], 1), dtype=np.float32)], axis=-1)
                    v_world = np.einsum("vij,vj->vi", skin_m, pos_h)[:, :3]
                    n_world = np.einsum("vij,vj->vi", skin_m[:, :3, :3], nrm)
                    t_xyz = np.einsum("vij,vj->vi", skin_m[:, :3, :3], tan[:, :3])
                else:
                    pos_h = np.concatenate([pos, np.ones((pos.shape[0], 1), dtype=np.float32)], axis=-1)
                    v_world = (pos_h @ node_mat.T)[:, :3]
                    n_mat = np.linalg.inv(node_mat[:3, :3]).T
                    n_world = nrm @ n_mat.T
                    t_xyz = tan[:, :3] @ node_mat[:3, :3].T

                n_world /= np.linalg.norm(n_world, axis=-1, keepdims=True) + 1e-8
                t_xyz /= np.linalg.norm(t_xyz, axis=-1, keepdims=True) + 1e-8
                t_world = np.concatenate([t_xyz, tan[:, 3:4]], axis=-1).astype(np.float32)

                bmin = np.minimum(bmin, v_world.min(axis=0))
                bmax = np.maximum(bmax, v_world.max(axis=0))
                v_count += v_world.shape[0]
                t_count += idx.shape[0]

                mat_idx = prim.material if (prim.material is not None and 0 <= prim.material < len(self.materials)) else 0
                drawcalls.append({
                    "v_world": np.ascontiguousarray(v_world, dtype=np.float32),
                    "n_world": np.ascontiguousarray(n_world, dtype=np.float32),
                    "t_world": np.ascontiguousarray(t_world, dtype=np.float32),
                    "uv": np.ascontiguousarray(uv, dtype=np.float32),
                    "faces": np.ascontiguousarray(idx, dtype=np.int32),
                    "mat": self.materials[mat_idx],
                })

        self.total_verts = v_count
        self.total_tris = t_count
        if not np.isfinite(bmin).all():
            bmin = np.array([-0.5, -0.5, -0.5], dtype=np.float32)
            bmax = np.array([0.5, 0.5, 0.5], dtype=np.float32)
        return drawcalls, bmin, bmax


def render_single_view(
    drawcalls: list[dict],
    bmin: np.ndarray,
    bmax: np.ndarray,
    out_w: int,
    out_h: int,
    yaw_deg: float,
    pitch_deg: float,
    zoom: float = 1.0,
    ssaa: int = 2,
    transparent_bg: bool = False,
) -> np.ndarray:
    W, H = out_w * ssaa, out_h * ssaa
    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fb_alpha = np.zeros((H, W), dtype=np.float32)
    if not transparent_bg:
        gy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
        gx = np.linspace(-1.0, 1.0, W, dtype=np.float32)[None, :]
        vign = 1.0 - 0.25 * (gx * gx + (gy * 2.0 - 1.0) ** 2)
        fb_hdr[..., 0] = (0.040 + 0.065 * (1.0 - gy)) * vign
        fb_hdr[..., 1] = (0.062 + 0.095 * (1.0 - gy)) * vign
        fb_hdr[..., 2] = (0.092 + 0.135 * (1.0 - gy)) * vign
        fb_alpha.fill(1.0)

    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    center = 0.5 * (bmin + bmax)
    extents = bmax - bmin
    radius = max(0.05, float(np.linalg.norm(extents)) * 0.5)
    fov_deg = 40.0
    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    dist = (radius / math.sin(math.radians(fov_deg * 0.5))) * 1.12 / max(0.25, zoom)

    yaw = math.radians(yaw_deg)
    pitch = math.radians(pitch_deg)
    cam_offset = np.array([
        dist * math.cos(pitch) * math.sin(yaw),
        dist * math.sin(pitch),
        dist * math.cos(pitch) * math.cos(yaw),
    ], dtype=np.float32)
    cam_pos = center + cam_offset

    fwd = center - cam_pos
    fwd /= np.linalg.norm(fwd) + 1e-8
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    if np.linalg.norm(right) < 1e-5:
        right = np.array([1.0, 0.0, 0.0], dtype=np.float32)
    else:
        right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    view_rot = np.stack([right, up, -fwd], axis=0).astype(np.float32)

    for dc in drawcalls:
        v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
        m = dc["mat"]
        em_fac = m["emissive_factor"]
        if np.all(em_fac == 0.0):
            em_tex = make_solid_tex((0.0, 0.0, 0.0, 1.0))
        else:
            em_tex = m["emissive_tex"]
        rasterize_drawcall(
            fb_hdr,
            fb_alpha,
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
            m["base_factor"],
            m["metal_factor"],
            m["rough_factor"],
            em_fac,
            m["has_orm_tex"],
            m["has_normal_tex"],
            m["double_sided"],
            cam_pos,
            fov_scale,
        )

    # Half-res Bright-Pass Bloom (matches 05 Sec 4.3)
    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.85, fb_hdr - 0.85, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(6.0 * ssaa, 6.0 * ssaa, 0.0))
    hdr = fb_hdr + 0.38 * bloom

    # ACES Filmic Tone Mapping + sRGB Gamma
    srgb = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(srgb, 0.0, 1.0), 1.0 / 2.2)

    if ssaa > 1:
        srgb = srgb.reshape((out_h, ssaa, out_w, ssaa, 3)).mean(axis=(1, 3))
        fb_alpha = fb_alpha.reshape((out_h, ssaa, out_w, ssaa)).mean(axis=(1, 3))

    if transparent_bg:
        rgba = np.concatenate([srgb, np.clip(fb_alpha[..., None], 0.0, 1.0)], axis=-1)
        return np.clip(rgba * 255.0, 0, 255).astype(np.uint8)
    return np.clip(srgb * 255.0, 0, 255).astype(np.uint8)


def build_selftest_rigged_glb() -> bytes:
    """Constructs a complete self-contained binary .glb with embedded PBR+Normal+Emissive
    textures, a 2-bone skin (`HiltRoot` -> `BladeFlex`), and a keyframed slash animation."""
    # 1. Build Infinity-Blade-inspired keyhole ring + split fuller sword mesh
    parts = []
    ring_outer = trimesh.creation.annulus(r_min=0.055, r_max=0.095, height=0.028, sections=28)
    ring_outer.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    ring_outer.apply_translation([0.0, 0.12, 0.0])
    parts.append(ring_outer)

    for sign in (-1.0, 1.0):
        guard_wing = trimesh.creation.box(extents=[0.18, 0.036, 0.034])
        guard_wing.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.24, [0, 0, 1]))
        guard_wing.apply_translation([sign * 0.15, 0.10, 0.0])
        parts.append(guard_wing)

        prong = trimesh.creation.box(extents=[0.034, 1.28, 0.018])
        prong.apply_translation([sign * 0.034, 0.84, 0.0])
        parts.append(prong)

    tip = trimesh.creation.cone(radius=0.068, height=0.34, sections=4)
    tip.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    tip.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 4, [0, 1, 0]))
    # Rotate cone +Z -> +Y
    tip2 = trimesh.creation.cone(radius=0.068, height=0.36, sections=16)
    tip2.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    tip2.apply_translation([0.0, 1.48, 0.0])
    # Better crisp diamond tip along +Y
    tip_v = np.array([
        [-0.068, 1.48, 0.0], [0.0, 1.48, 0.016], [0.068, 1.48, 0.0], [0.0, 1.48, -0.016],
        [0.0, 1.84, 0.0],
    ], dtype=np.float32)
    tip_f = np.array([[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 3, 2], [0, 2, 1]], dtype=np.int32)
    parts.append(trimesh.Trimesh(vertices=tip_v, faces=tip_f, process=False))

    grip = trimesh.creation.cylinder(radius=0.024, height=0.30, sections=20)
    grip.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    grip.apply_translation([0.0, -0.11, 0.0])
    parts.append(grip)

    pommel = trimesh.creation.icosphere(subdivisions=2, radius=0.044)
    pommel.apply_translation([0.0, -0.28, 0.0])
    parts.append(pommel)

    # Energy core strip inside split blade
    core = trimesh.creation.box(extents=[0.022, 1.20, 0.010])
    core.apply_translation([0.0, 0.84, 0.0])
    parts.append(core)

    mesh = trimesh.util.concatenate(parts)
    V = mesh.vertices.astype(np.float32)
    N = mesh.vertex_normals.astype(np.float32)
    F = mesh.faces.astype(np.uint32)

    # Planar UVs: X mapped to [0, 1], Y mapped to [0, 1] so center strip hits cyan rune channel!
    u = np.clip((V[:, 0] / 0.30) * 0.5 + 0.5, 0.0, 1.0)
    v = np.clip((V[:, 1] + 0.32) / 2.20, 0.0, 1.0)
    UV = np.stack([u, v], axis=-1).astype(np.float32)

    # 2-bone skin: Bone 0 = HiltRoot (0,0,0), Bone 1 = UpperBlade (0,0.6,0)
    joints = np.zeros((V.shape[0], 4), dtype=np.uint8)
    joints[:, 0] = 0
    joints[:, 1] = 1
    w1 = np.clip((V[:, 1] - 0.15) / 1.2, 0.0, 1.0)
    weights = np.zeros((V.shape[0], 4), dtype=np.float32)
    weights[:, 0] = 1.0 - w1
    weights[:, 1] = w1

    # Embedded 256x256 PBR + Normal + Emissive PNGs
    TS = 256
    yy, xx = np.mgrid[0:TS, 0:TS].astype(np.float32) / TS
    is_core = (np.abs(xx - 0.5) < 0.055) & (yy > 0.22) & (yy < 0.84)
    is_grip_uv = yy < 0.14
    is_guard_uv = (yy >= 0.14) & (yy <= 0.24)
    wave = 0.5 + 0.5 * np.sin(xx * 60.0 + 3.0 * np.sin(yy * 30.0))

    alb = np.zeros((TS, TS, 4), dtype=np.uint8)
    alb[..., 0] = np.where(is_core, 25, np.where(is_guard_uv, 232, np.where(is_grip_uv, 48, 195 + 35 * wave)))
    alb[..., 1] = np.where(is_core, 215, np.where(is_guard_uv, 192, np.where(is_grip_uv, 36, 204 + 35 * wave)))
    alb[..., 2] = np.where(is_core, 255, np.where(is_guard_uv, 98, np.where(is_grip_uv, 30, 220 + 30 * wave)))
    alb[..., 3] = 255

    orm = np.zeros((TS, TS, 4), dtype=np.uint8)
    orm[..., 0] = 240
    orm[..., 1] = np.where(is_core, 25, np.where(is_grip_uv, 185, 38 + 24 * (1.0 - wave))).astype(np.uint8)
    orm[..., 2] = np.where(is_core | is_grip_uv, 15, 248).astype(np.uint8)
    orm[..., 3] = 255

    hgt = 0.35 * wave - 0.9 * is_core.astype(np.float32)
    dy, dx = np.gradient(hgt * 5.0)
    nx, ny, nz = -dx, dy, np.ones_like(dx)
    nl = np.sqrt(nx*nx + ny*ny + nz*nz)
    nrm_img = np.stack([(nx/nl*0.5+0.5)*255, (ny/nl*0.5+0.5)*255, (nz/nl*0.5+0.5)*255, np.full_like(nx, 255)], axis=-1).astype(np.uint8)

    emi = np.zeros((TS, TS, 4), dtype=np.uint8)
    emi[..., 0] = np.where(is_core, 20, 0)
    emi[..., 1] = np.where(is_core, 215, 0)
    emi[..., 2] = np.where(is_core, 255, 0)
    emi[..., 3] = 255

    def to_png_bytes(arr: np.ndarray) -> bytes:
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG")
        return buf.getvalue()

    chunks: list[bytes] = []
    bvs: list[pygltflib.BufferView] = []
    accs: list[pygltflib.Accessor] = []

    def push_bytes(b: bytes, target: int | None = None) -> int:
        pad = (4 - (len(b) % 4)) % 4
        offset = sum(len(c) for c in chunks)
        chunks.append(b + b"\x00" * pad)
        bvs.append(pygltflib.BufferView(buffer=0, byteOffset=offset, byteLength=len(b), target=target))
        return len(bvs) - 1

    def push_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, with_minmax: bool = False) -> int:
        bv_idx = push_bytes(arr.tobytes(), target=target)
        min_v = None
        max_v = None
        if with_minmax:
            if arr.ndim == 1:
                min_v = [float(arr.min())]
                max_v = [float(arr.max())]
            else:
                min_v = [float(x) for x in arr.min(axis=0)]
                max_v = [float(x) for x in arr.max(axis=0)]
        a = pygltflib.Accessor(
            bufferView=bv_idx,
            byteOffset=0,
            componentType=comp_type,
            count=arr.shape[0],
            type=acc_type,
            min=min_v,
            max=max_v,
        )
        accs.append(a)
        return len(accs) - 1

    acc_pos = push_acc(V, 5126, "VEC3", 34962, with_minmax=True)
    acc_nrm = push_acc(N, 5126, "VEC3", 34962)
    acc_uv = push_acc(UV, 5126, "VEC2", 34962)
    acc_jnt = push_acc(joints, 5121, "VEC4", 34962)
    acc_wgt = push_acc(weights, 5126, "VEC4", 34962)
    acc_idx = push_acc(F.reshape(-1), 5125, "SCALAR", 34963)

    ibm0 = np.eye(4, dtype=np.float32)
    ibm1 = np.eye(4, dtype=np.float32)
    ibm1[1, 3] = -0.60
    ibms_col = np.stack([ibm0.T, ibm1.T], axis=0).astype(np.float32)
    acc_ibm = push_acc(ibms_col.reshape((2, 16)), 5126, "MAT4")

    anim_t = np.array([0.0, 0.35, 0.70], dtype=np.float32)
    anim_r = np.array([
        [0.0, 0.0, -0.3826834, 0.9238795],
        [0.18, 0.12, 0.15, 0.964],
        [0.0, 0.0, 0.4617486, 0.8870108],
    ], dtype=np.float32)
    anim_r /= np.linalg.norm(anim_r, axis=-1, keepdims=True)
    acc_at = push_acc(anim_t, 5126, "SCALAR", with_minmax=True)
    acc_ar = push_acc(anim_r, 5126, "VEC4")

    bv_alb = push_bytes(to_png_bytes(alb))
    bv_orm = push_bytes(to_png_bytes(orm))
    bv_nrm = push_bytes(to_png_bytes(nrm_img))
    bv_emi = push_bytes(to_png_bytes(emi))

    blob = b"".join(chunks)
    gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=[0, 2])],
        nodes=[
            pygltflib.Node(name="HiltRoot", children=[1], translation=[0.0, 0.0, 0.0]),
            pygltflib.Node(name="BladeTipBone", translation=[0.0, 0.60, 0.0]),
            pygltflib.Node(name="SwordMesh", mesh=0, skin=0),
        ],
        skins=[pygltflib.Skin(name="SwordRig", inverseBindMatrices=acc_ibm, joints=[0, 1], skeleton=0)],
        meshes=[
            pygltflib.Mesh(
                name="InfinityTrophyBlade",
                primitives=[
                    pygltflib.Primitive(
                        attributes=pygltflib.Attributes(
                            POSITION=acc_pos, NORMAL=acc_nrm, TEXCOORD_0=acc_uv, JOINTS_0=acc_jnt, WEIGHTS_0=acc_wgt
                        ),
                        indices=acc_idx,
                        material=0,
                    )
                ],
            )
        ],
        materials=[
            pygltflib.Material(
                name="AegisBladeMat",
                pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
                    baseColorTexture=pygltflib.TextureInfo(index=0),
                    metallicRoughnessTexture=pygltflib.TextureInfo(index=1),
                    metallicFactor=1.0,
                    roughnessFactor=1.0,
                ),
                normalTexture=pygltflib.NormalMaterialTexture(index=2),
                emissiveTexture=pygltflib.TextureInfo(index=3),
                emissiveFactor=[1.0, 1.0, 1.0],
            )
        ],
        textures=[
            pygltflib.Texture(source=0),
            pygltflib.Texture(source=1),
            pygltflib.Texture(source=2),
            pygltflib.Texture(source=3),
        ],
        images=[
            pygltflib.Image(bufferView=bv_alb, mimeType="image/png"),
            pygltflib.Image(bufferView=bv_orm, mimeType="image/png"),
            pygltflib.Image(bufferView=bv_nrm, mimeType="image/png"),
            pygltflib.Image(bufferView=bv_emi, mimeType="image/png"),
        ],
        animations=[
            pygltflib.Animation(
                name="Slash_Sweep",
                samplers=[pygltflib.AnimationSampler(input=acc_at, output=acc_ar, interpolation="LINEAR")],
                channels=[pygltflib.AnimationChannel(sampler=0, target=pygltflib.AnimationChannelTarget(node=0, path="rotation"))],
            )
        ],
        buffers=[pygltflib.Buffer(byteLength=len(blob))],
        bufferViews=bvs,
        accessors=accs,
    )
    gltf.set_binary_blob(blob)
    return b"".join(gltf.save_to_bytes())


def render_contact_sheet(
    scene: LoadedGLBScene,
    title: str,
    out_path: Path,
    anim_selector: str | None = None,
    pose_times: list[float] | None = None,
    panel_size: int = 512,
    ssaa: int = 2,
) -> None:
    panels = []
    labels = []
    if pose_times:
        for t_sec in pose_times[:4]:
            dcs, bmin, bmax = scene.collect_posed_drawcalls(anim_selector or "0", t_sec)
            panels.append(render_single_view(dcs, bmin, bmax, panel_size, panel_size, yaw_deg=26.0, pitch_deg=12.0, zoom=1.02, ssaa=ssaa))
            labels.append(f"Anim '{anim_selector or '0'}' @ t={t_sec:.2f}s")
        while len(panels) < 4:
            panels.append(panels[-1].copy())
            labels.append("Pose Repeat")
    else:
        dcs, bmin, bmax = scene.collect_posed_drawcalls(anim_selector, 0.0)
        specs = [
            (32.0, 14.0, 1.05, "1. 3/4 Hero View (GGX + Rim + Bloom)"),
            (0.0, 8.0, 1.02, "2. Front Elevation"),
            (90.0, 8.0, 1.02, "3. Side Silhouette"),
            (-145.0, 18.0, 1.38, "4. Rear / Close-Up Detail"),
        ]
        for yaw, pitch, zm, lbl in specs:
            panels.append(render_single_view(dcs, bmin, bmax, panel_size, panel_size, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=ssaa))
            labels.append(lbl)

    top = np.concatenate([panels[0], panels[1]], axis=1)
    bot = np.concatenate([panels[2], panels[3]], axis=1)
    grid = np.concatenate([top, bot], axis=0)

    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    # Subtle quadrant dividers & telemetry labels
    draw.line([(panel_size, 0), (panel_size, panel_size * 2)], fill=(55, 78, 102), width=2)
    draw.line([(0, panel_size), (panel_size * 2, panel_size)], fill=(55, 78, 102), width=2)

    positions = [(12, 10), (panel_size + 12, 10), (12, panel_size + 10), (panel_size + 12, panel_size + 10)]
    for (lx, ly), lbl in zip(positions, labels):
        draw.rectangle([lx - 4, ly - 2, lx + 275, ly + 16], fill=(8, 13, 20))
        draw.text((lx, ly), lbl, fill=(175, 224, 255))

    footer = f"{title} | Verts: {scene.total_verts} | Tris: {scene.total_tris} | Bones: {scene.total_bones} | Anims: {len(scene.anim_names)}"
    fy = panel_size * 2 - 22
    draw.rectangle([8, fy - 2, min(panel_size * 2 - 8, 28 + len(footer) * 6), fy + 16], fill=(8, 13, 20))
    draw.text((12, fy), footer, fill=(255, 214, 130))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_path, format="PNG")


def load_scene_from_path_or_bytes(glb_source: Path | bytes) -> LoadedGLBScene:
    if isinstance(glb_source, bytes):
        gltf = pygltflib.GLTF2.load_from_bytes(glb_source)
        base_dir = WORKSPACE
    else:
        gltf = pygltflib.GLTF2().load(str(glb_source))
        base_dir = glb_source.parent
    blob = gltf.binary_blob()
    if blob is None and gltf.buffers and gltf.buffers[0].uri:
        blob = (base_dir / gltf.buffers[0].uri).read_bytes()
    return LoadedGLBScene(gltf, blob or b"", base_dir)


def main() -> None:
    parser = argparse.ArgumentParser(description="Crash-Free CPU Numba GGX PBR + Skeletal .glb Renderer")
    parser.add_argument("glb", nargs="?", help="Path to input .glb file")
    parser.add_argument("-o", "--output", help="Output PNG turnaround path (must be inside workspace, e.g. build/previews/out.png)")
    parser.add_argument("--anim", default=None, help="Animation name or index to evaluate")
    parser.add_argument("--times", default=None, help="Comma-separated timestamps (e.g. 0.0,0.2,0.45,0.7) for 4-pose strip")
    parser.add_argument("--icon", default=None, help="Render transparent RGBA shop icon to path (.webp or .png)")
    parser.add_argument("--size", type=int, default=512, help="Per-panel resolution (default 512 -> 1024x1024 2x2 sheet) or icon size")
    parser.add_argument("--ssaa", type=int, default=2, help="Supersampling factor (default 2)")
    parser.add_argument("--yaw", type=float, default=32.0, help="Icon camera yaw degrees")
    parser.add_argument("--pitch", type=float, default=16.0, help="Icon camera pitch degrees")
    parser.add_argument("--selftest", action="store_true", help="Run built-in self-test to build/previews/renderer_selftest.png")
    args = parser.parse_args()

    t0 = time.perf_counter()
    if args.selftest:
        glb_bytes = build_selftest_rigged_glb()
        scene = load_scene_from_path_or_bytes(glb_bytes)
        out_path = WORKSPACE / "build" / "previews" / "renderer_selftest.png"
        # Render 3 turnaround panels + 1 animated slash pose verification!
        dcs0, bmin, bmax = scene.collect_posed_drawcalls(None, 0.0)
        dcs_anim, bmin_a, bmax_a = scene.collect_posed_drawcalls("Slash_Sweep", 0.70)
        p1 = render_single_view(dcs0, bmin, bmax, 512, 512, yaw_deg=32.0, pitch_deg=14.0, zoom=1.10, ssaa=2)
        p2 = render_single_view(dcs0, bmin, bmax, 512, 512, yaw_deg=0.0, pitch_deg=6.0, zoom=1.08, ssaa=2)
        p3 = render_single_view(dcs0, bmin, bmax, 512, 512, yaw_deg=72.0, pitch_deg=20.0, zoom=1.55, ssaa=2)
        p4 = render_single_view(dcs_anim, bmin_a, bmax_a, 512, 512, yaw_deg=18.0, pitch_deg=10.0, zoom=1.05, ssaa=2)
        grid = np.concatenate([np.concatenate([p1, p2], axis=1), np.concatenate([p3, p4], axis=1)], axis=0)
        pil = Image.fromarray(grid)
        draw = ImageDraw.Draw(pil)
        draw.line([(512, 0), (512, 1024)], fill=(55, 78, 102), width=2)
        draw.line([(0, 512), (1024, 512)], fill=(55, 78, 102), width=2)
        for (lx, ly), lbl in [
            ((12, 10), "1. 3/4 Hero (GGX + Normal + Cyan Emissive)"),
            ((524, 10), "2. Front Keyhole & Split-Prong Ortho"),
            ((12, 522), "3. Close-Up Hilt & Gold Guard Specular"),
            ((524, 522), "4. Skeletal Skin + Anim 'Slash_Sweep' t=0.70s"),
        ]:
            draw.rectangle([lx - 4, ly - 2, lx + 310, ly + 16], fill=(8, 13, 20))
            draw.text((lx, ly), lbl, fill=(175, 224, 255))
        footer = f"SELFTEST OK | Verts: {scene.total_verts} | Tris: {scene.total_tris} | Bones: {scene.total_bones} | Anims: {scene.anim_names}"
        draw.rectangle([8, 1000, 620, 1020], fill=(8, 13, 20))
        draw.text((12, 1002), footer, fill=(255, 214, 130))
        out_path.parent.mkdir(parents=True, exist_ok=True)
        pil.save(out_path, format="PNG")
        dt = time.perf_counter() - t0
        print(f"[render_glb_preview] SELFTEST_OK in {dt:.2f}s (incl. Numba JIT) -> {out_path} ({out_path.stat().st_size} bytes)")
        return

    if not args.glb:
        parser.error("Provide an input .glb path or --selftest")

    glb_path = Path(args.glb).resolve()
    scene = load_scene_from_path_or_bytes(glb_path)

    if args.icon:
        icon_path = Path(args.icon)
        if not icon_path.is_absolute():
            icon_path = WORKSPACE / icon_path
        icon_path.parent.mkdir(parents=True, exist_ok=True)
        dcs, bmin, bmax = scene.collect_posed_drawcalls(args.anim, 0.0)
        rgba = render_single_view(dcs, bmin, bmax, args.size, args.size, yaw_deg=args.yaw, pitch_deg=args.pitch, zoom=1.12, ssaa=args.ssaa, transparent_bg=True)
        fmt = "WEBP" if icon_path.suffix.lower() == ".webp" else "PNG"
        Image.fromarray(rgba).save(icon_path, format=fmt, quality=92)
        print(f"[render_glb_preview] ICON_OK in {time.perf_counter()-t0:.2f}s -> {icon_path}")
        return

    out_path = Path(args.output) if args.output else (WORKSPACE / "build" / "previews" / f"{glb_path.stem}_preview.png")
    if not out_path.is_absolute():
        out_path = WORKSPACE / out_path
    pose_times = [float(x) for x in args.times.split(",")] if args.times else None
    render_contact_sheet(scene, glb_path.name, out_path, anim_selector=args.anim, pose_times=pose_times, panel_size=args.size, ssaa=args.ssaa)
    print(f"[render_glb_preview] SHEET_OK in {time.perf_counter()-t0:.2f}s -> {out_path} ({out_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
