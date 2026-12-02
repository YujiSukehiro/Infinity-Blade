#!/usr/bin/env python3
"""
v47 Next-Gen Neural High-Poly Sculpt -> Game-Ready Cage Baker for Hero Blades, Shields & Helms
(`tools/forge_v3_meshes/forge_hero_gear.py`)

Rebuilds the 8 Prologue + River Bridge Vertical Slice equipment `.glb`s under `public/assets/models/equipment/`:
  - Blades:  `wpn_43.glb` (*The Infinity Blade*, 2048x2048 bake), `wpn_22.glb` (*Iron Claw*), `wpn_01.glb` (*Steel Sword*)
  - Shields: `shd_01.glb` (*Wooden Shield*), `shd_12.glb` (*Sunstorm*), `shd_18.glb` (*The Patriot*)
  - Helms:   `hlm_01.glb` (*Steel Helm*), `hlm_22.glb` (*Oroku*)

Each asset:
  1. Reconstructs a `200,000–360,000`-triangle 3D High-Poly Sculpt from `FLUX.2` + `BiRefNet` RGBA
     studio plates + Screened-Poisson / `DetailGen3D` DINOv2 relief displacement (preserving exact
     `(0,0,0)` grip/mount pivots, `+Y` blade / `+Z` shield & helm axes, pierced *Infinity Blade* fuller
     slot, rear shield enarme straps, and enclosed 3D volumetric helmet domes).
  2. Builds a clean contour-snapped manifold Low-Poly game mesh (`8,000–14,500` tris) with MikkTSpace/Lengyel
     `VEC4` tangents and raycast-bakes `1024x1024` (`2048x2048` on `wpn_43`) Albedo + Tangent-Space Normal
     + Cavity-AO/Roughness/Metallic ORM (+ Emissive rune maps) via `cage_baker.raycast_bake_high_to_low`.
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import pygltflib
from PIL import Image
from scipy.ndimage import binary_dilation, binary_erosion, binary_fill_holes, distance_transform_edt, gaussian_filter

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE / "tools") not in sys.path:
    sys.path.insert(0, str(WORKSPACE / "tools"))

from forge_v3_meshes.cage_baker import (
    compute_mikkt_lengyel_tangents,
    compute_smooth_vertex_normals,
    encode_webp_bytes,
    extract_neural_relief_from_rgba_plate,
    raycast_bake_high_to_low,
    sculpt_high_poly_from_low,
)

TURNAROUNDS_DIR = WORKSPACE / "build" / "v47_forge_plates" / "turnarounds"
EQUIP_OUT_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"


# ==============================================================================
# Compact Single/Multi-Primitive Embedded-WebP PBR GLB Writer
# ==============================================================================

def write_pbr_glb(
    out_path: Path,
    mesh_name: str,
    V: np.ndarray,
    N: np.ndarray,
    T_vec4: np.ndarray,
    UV: np.ndarray,
    F: np.ndarray,
    albedo_u8: np.ndarray,
    normal_u8: np.ndarray,
    orm_u8: np.ndarray,
    emissive_u8: Optional[np.ndarray] = None,
    emissive_factor: Optional[List[float]] = None,
    normal_scale: float = 1.0,
    webp_quality: int = 90,
) -> Dict:
    """Writes a clean, compact, single-material embedded-WebP PBR `.glb` with `uint16`/`uint32` indices."""
    V = np.ascontiguousarray(V, dtype=np.float32)
    N = np.ascontiguousarray(N, dtype=np.float32)
    T_vec4 = np.ascontiguousarray(T_vec4, dtype=np.float32)
    UV = np.ascontiguousarray(UV, dtype=np.float32)
    F_flat = np.ascontiguousarray(F.reshape(-1), dtype=np.uint32)

    chunks: List[bytes] = []
    bvs: List[pygltflib.BufferView] = []
    accs: List[pygltflib.Accessor] = []
    images: List[pygltflib.Image] = []
    textures: List[pygltflib.Texture] = []

    def push_bytes(raw: bytes, target: Optional[int] = None) -> int:
        off = sum(len(c) for c in chunks)
        pad = (4 - (len(raw) % 4)) % 4
        chunks.append(raw + (b"\x00" * pad))
        bvs.append(pygltflib.BufferView(buffer=0, byteOffset=off, byteLength=len(raw), target=target))
        return len(bvs) - 1

    def push_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: Optional[int] = None, minmax: bool = False) -> int:
        bv_i = push_bytes(arr.tobytes(), target=target)
        mn = [float(x) for x in arr.min(axis=0)] if (minmax and arr.ndim > 1) else ([float(arr.min())] if minmax else None)
        mx = [float(x) for x in arr.max(axis=0)] if (minmax and arr.ndim > 1) else ([float(arr.max())] if minmax else None)
        accs.append(pygltflib.Accessor(
            bufferView=bv_i,
            byteOffset=0,
            componentType=comp_type,
            count=int(arr.shape[0]),
            type=acc_type,
            min=mn,
            max=mx,
        ))
        return len(accs) - 1

    def push_webp_tex(arr_u8: np.ndarray, q: int) -> int:
        wb = encode_webp_bytes(arr_u8, quality=q)
        bv_i = push_bytes(wb, target=None)
        im_i = len(images)
        images.append(pygltflib.Image(bufferView=bv_i, mimeType="image/webp"))
        tx_i = len(textures)
        textures.append(pygltflib.Texture(source=im_i))
        return tx_i

    alb_ti = push_webp_tex(albedo_u8, webp_quality)
    nrm_ti = push_webp_tex(normal_u8, min(92, webp_quality + 2))
    orm_ti = push_webp_tex(orm_u8, webp_quality)
    emi_ti = push_webp_tex(emissive_u8, 88) if emissive_u8 is not None else None

    pos_ai = push_acc(V, 5126, "VEC3", target=34962, minmax=True)
    nrm_ai = push_acc(N, 5126, "VEC3", target=34962)
    tan_ai = push_acc(T_vec4, 5126, "VEC4", target=34962)
    uv_ai = push_acc(UV, 5126, "VEC2", target=34962)

    if V.shape[0] < 65535:
        idx_ai = push_acc(F_flat.astype(np.uint16), 5123, "SCALAR", target=34963)
    else:
        idx_ai = push_acc(F_flat, 5125, "SCALAR", target=34963)

    mat = pygltflib.Material(
        name=f"{mesh_name}_neural_pbr",
        pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
            baseColorFactor=[1.0, 1.0, 1.0, 1.0],
            metallicFactor=1.0,
            roughnessFactor=1.0,
            baseColorTexture=pygltflib.TextureInfo(index=alb_ti),
            metallicRoughnessTexture=pygltflib.TextureInfo(index=orm_ti),
        ),
        normalTexture=pygltflib.NormalMaterialTexture(index=nrm_ti, scale=float(normal_scale)),
        occlusionTexture=pygltflib.OcclusionTextureInfo(index=orm_ti, strength=1.0),
        emissiveFactor=emissive_factor if (emi_ti is not None and emissive_factor is not None) else [0.0, 0.0, 0.0],
        emissiveTexture=pygltflib.TextureInfo(index=emi_ti) if emi_ti is not None else None,
        alphaMode="OPAQUE",
        doubleSided=False,
    )

    prim = pygltflib.Primitive(
        attributes=pygltflib.Attributes(
            POSITION=pos_ai,
            NORMAL=nrm_ai,
            TANGENT=tan_ai,
            TEXCOORD_0=uv_ai,
        ),
        indices=idx_ai,
        material=0,
    )

    blob = b"".join(chunks)
    gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=[0])],
        nodes=[pygltflib.Node(name=mesh_name, mesh=0)],
        meshes=[pygltflib.Mesh(name=mesh_name, primitives=[prim])],
        materials=[mat],
        textures=textures,
        images=images,
        accessors=accs,
        bufferViews=bvs,
        buffers=[pygltflib.Buffer(byteLength=len(blob))],
    )
    gltf.set_binary_blob(blob)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    gltf.save_binary(str(out_path))
    return {
        "path": str(out_path),
        "bytes": out_path.stat().st_size,
        "verts": int(V.shape[0]),
        "tris": int(F_flat.shape[0] // 3),
        "boundsMin": [round(float(x), 4) for x in V.min(axis=0)],
        "boundsMax": [round(float(x), 4) for x in V.max(axis=0)],
    }


# ==============================================================================
# Contour-Snapped Bilateral 3D Shell Builder (Blades & Shields)
# ==============================================================================

def _build_smooth_sdf_from_rgba(
    rgba_path: Path,
    punch_studio_gray_voids: bool = True,
    symmetrize_x: bool = True,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Loads `1024x1024` RGBA plate, optionally punches internal `#808080` studio-gray cutouts
    (e.g., *The Infinity Blade*'s hollow central fuller slot & ring pommel hole), and computes
    a smooth sub-pixel Signed Distance Field `phi` (`>0` inside, `<0` outside) in pixel units.
    """
    im = Image.open(rgba_path).convert("RGBA").resize((1024, 1024), Image.Resampling.LANCZOS)
    arr = np.asarray(im, dtype=np.float32) / 255.0
    rgb = arr[:, :, :3]
    alpha = arr[:, :, 3]

    # Estimate exact studio background RGB from border ring
    border = np.concatenate([
        rgb[:20, :, :].reshape(-1, 3),
        rgb[-20:, :, :].reshape(-1, 3),
        rgb[:, :20, :].reshape(-1, 3),
        rgb[:, -20:, :].reshape(-1, 3),
    ], axis=0)
    bg_med = np.median(border, axis=0)

    fg = alpha > 0.45
    if punch_studio_gray_voids:
        bg_dist = np.linalg.norm(rgb - bg_med[None, None, :], axis=-1)
        chroma = np.max(rgb, axis=-1) - np.min(rgb, axis=-1)
        # Studio gray interior cutouts have very close match to bg_med AND near-zero chroma AND smooth neighborhood
        lum = 0.2126 * rgb[:, :, 0] + 0.7152 * rgb[:, :, 1] + 0.0722 * rgb[:, :, 2]
        local_grad = np.hypot(
            np.roll(lum, -1, axis=1) - np.roll(lum, 1, axis=1),
            np.roll(lum, -1, axis=0) - np.roll(lum, 1, axis=0),
        )
        void_px = (bg_dist < 0.036) & (chroma < 0.025) & (local_grad < 0.020)
        # Keep only coherent void regions (> 90 pixels) so neutral brushed steel texels are never punched!
        void_clean = binary_dilation(binary_erosion(void_px, iterations=3), iterations=3)
        fg = fg & (~void_clean)

    # Clean isolated speckles
    fg = binary_dilation(binary_erosion(fg, iterations=2), iterations=2)
    if symmetrize_x:
        # Center silhouette horizontally on its median X before optional mild symmetry stabilization
        ys_f, xs_f = np.nonzero(fg)
        if len(xs_f) > 100:
            cx = int(round(float(np.median(xs_f))))
            shift = 512 - cx
            if abs(shift) > 1 and abs(shift) < 60:
                fg = np.roll(fg, shift, axis=1)

    d_in = distance_transform_edt(fg).astype(np.float32)
    d_out = distance_transform_edt(~fg).astype(np.float32)
    phi = gaussian_filter(d_in - d_out, sigma=1.35).astype(np.float32)
    return phi, fg, bg_med


def build_contour_snapped_shell(
    phi_1024: np.ndarray,
    nx: int,
    ny: int,
    u_min: float,
    u_max: float,
    v_min: float,
    v_max: float,
    map_uv_to_xy_fn,
    thickness_fn,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Constructs a watertight, closed, bilateral 3D mesh (`+Z` front, `-Z` back, and stitched
    perimeter + internal cutout rim walls) with Newton-step sub-pixel boundary contour snapping
    so diagonal edges, circular shields, and pierced blade rings have ZERO staircasing!
    """
    H_p, W_p = phi_1024.shape
    dphi_du = (np.roll(phi_1024, -1, axis=1) - np.roll(phi_1024, 1, axis=1)) * 0.5 * (W_p - 1)
    dphi_dv = (np.roll(phi_1024, -1, axis=0) - np.roll(phi_1024, 1, axis=0)) * 0.5 * (H_p - 1)

    us = np.linspace(u_min, u_max, nx, dtype=np.float32)
    vs = np.linspace(v_min, v_max, ny, dtype=np.float32)
    UU, VV = np.meshgrid(us, vs)  # [ny, nx]

    def sample_2d(grid2d: np.ndarray, u_arr: np.ndarray, v_arr: np.ndarray) -> np.ndarray:
        px = np.clip(u_arr * (W_p - 1), 0.0, W_p - 1.001)
        py = np.clip(v_arr * (H_p - 1), 0.0, H_p - 1.001)
        x0 = np.floor(px).astype(np.int32)
        y0 = np.floor(py).astype(np.int32)
        x1 = np.minimum(x0 + 1, W_p - 1)
        y1 = np.minimum(y0 + 1, H_p - 1)
        wx = px - x0
        wy = py - y0
        return (
            (1.0 - wx) * (1.0 - wy) * grid2d[y0, x0]
            + wx * (1.0 - wy) * grid2d[y0, x1]
            + (1.0 - wx) * wy * grid2d[y1, x0]
            + wx * wy * grid2d[y1, x1]
        )

    phi_g = sample_2d(phi_1024, UU, VV)
    inside_v = phi_g >= 0.0

    # Active cells: quads where at least 3 corners are inside (or >=2 with positive center)
    c00 = inside_v[:-1, :-1]
    c10 = inside_v[:-1, 1:]
    c01 = inside_v[1:, :-1]
    c11 = inside_v[1:, 1:]
    u_mid = 0.5 * (us[:-1] + us[1:])[None, :]
    v_mid = 0.5 * (vs[:-1] + vs[1:])[:, None]
    phi_mid = sample_2d(phi_1024, np.broadcast_to(u_mid, c00.shape), np.broadcast_to(v_mid, c00.shape))
    n_in = c00.astype(np.int32) + c10.astype(np.int32) + c01.astype(np.int32) + c11.astype(np.int32)
    active_cell = (n_in >= 3) | ((n_in == 2) & (phi_mid > 0.25))

    # Mark vertices referenced by active cells & identify boundary vertices
    used_v = np.zeros((ny, nx), dtype=bool)
    used_v[:-1, :-1] |= active_cell
    used_v[:-1, 1:] |= active_cell
    used_v[1:, :-1] |= active_cell
    used_v[1:, 1:] |= active_cell

    # A vertex is on the mesh boundary if it belongs to < 4 active cells
    cell_count = np.zeros((ny, nx), dtype=np.int32)
    cell_count[:-1, :-1] += active_cell.astype(np.int32)
    cell_count[:-1, 1:] += active_cell.astype(np.int32)
    cell_count[1:, :-1] += active_cell.astype(np.int32)
    cell_count[1:, 1:] += active_cell.astype(np.int32)
    is_boundary = used_v & (cell_count < 4)

    # Snap boundary vertices directly onto the smooth `phi(u, v) = 0` contour via 3 damped Newton steps!
    du_cell = (u_max - u_min) / max(1, nx - 1)
    dv_cell = (v_max - v_min) / max(1, ny - 1)
    UU_s = UU.copy()
    VV_s = VV.copy()
    by, bx = np.nonzero(is_boundary)
    if len(bx) > 0:
        ub = UU_s[by, bx]
        vb = VV_s[by, bx]
        for _ in range(3):
            pb = sample_2d(phi_1024, ub, vb)
            gx = sample_2d(dphi_du, ub, vb)
            gy = sample_2d(dphi_dv, ub, vb)
            g2 = np.maximum(gx * gx + gy * gy, 1e-4)
            step_u = np.clip(-0.75 * pb * gx / g2, -0.85 * du_cell, 0.85 * du_cell)
            step_v = np.clip(-0.75 * pb * gy / g2, -0.85 * dv_cell, 0.85 * dv_cell)
            ub = np.clip(ub + step_u, 0.001, 0.999)
            vb = np.clip(vb + step_v, 0.001, 0.999)
        UU_s[by, bx] = ub
        VV_s[by, bx] = vb

    # Relax interior neighbors adjacent to snapped boundary slightly to prevent skinny triangles
    UU_rel = UU_s.copy()
    VV_rel = VV_s.copy()
    interior_used = used_v & (~is_boundary)
    interior_inner = interior_used.copy()
    interior_inner[0, :] = False
    interior_inner[-1, :] = False
    interior_inner[:, 0] = False
    interior_inner[:, -1] = False
    iy, ix = np.nonzero(interior_inner)
    UU_rel[iy, ix] = 0.70 * UU_s[iy, ix] + 0.075 * (
        UU_s[iy - 1, ix] + UU_s[iy + 1, ix] + UU_s[iy, ix - 1] + UU_s[iy, ix + 1]
    )
    VV_rel[iy, ix] = 0.70 * VV_s[iy, ix] + 0.075 * (
        VV_s[iy - 1, ix] + VV_s[iy + 1, ix] + VV_s[iy, ix - 1] + VV_s[iy, ix + 1]
    )

    phi_snapped = np.maximum(0.0, sample_2d(phi_1024, UU_rel, VV_rel))
    phi_snapped[is_boundary] = 0.0

    # Assign compact vertex indices for front (+Z) and back (-Z) sheets
    vy, vx = np.nonzero(used_v)
    n_sheet = len(vx)
    vid_grid = np.full((ny, nx), -1, dtype=np.int32)
    vid_grid[vy, vx] = np.arange(n_sheet, dtype=np.int32)

    u_flat = UU_rel[vy, vx]
    v_flat = VV_rel[vy, vx]
    phi_flat = phi_snapped[vy, vx]
    bnd_flat = is_boundary[vy, vx]

    x_w, y_w = map_uv_to_xy_fn(u_flat, v_flat)
    z_front, z_back = thickness_fn(x_w, y_w, u_flat, v_flat, phi_flat, bnd_flat)

    V_front = np.column_stack([x_w, y_w, z_front]).astype(np.float32)
    V_back = np.column_stack([x_w, y_w, z_back]).astype(np.float32)
    UV_sheet = np.column_stack([u_flat, v_flat]).astype(np.float32)

    V_all = np.vstack([V_front, V_back])
    UV_all = np.vstack([UV_sheet, UV_sheet])

    # Build front (+Z CCW) and back (-Z CCW) triangles
    cy, cx = np.nonzero(active_cell)
    i00 = vid_grid[cy, cx]
    i10 = vid_grid[cy, cx + 1]
    i01 = vid_grid[cy + 1, cx]
    i11 = vid_grid[cy + 1, cx + 1]

    # Note: v increases downward (y_w decreases), u increases rightward (x_w increases):
    # (i00 -> top-left, i10 -> top-right, i01 -> bottom-left, i11 -> bottom-right)
    # Front (+Z normal): (i00, i01, i11) and (i00, i11, i10) -> cross((0,-dy), (+dx,-dy)) = +dx*dy (+Z)!
    tris_front = np.vstack([
        np.column_stack([i00, i01, i11]),
        np.column_stack([i00, i11, i10]),
    ])
    tris_back = np.vstack([
        np.column_stack([n_sheet + i00, n_sheet + i11, n_sheet + i01]),
        np.column_stack([n_sheet + i00, n_sheet + i10, n_sheet + i11]),
    ])

    # Stitch boundary edges where active_cell transitions to False!
    rim_quads = []
    # Top edge of active cell (cy == 0 or not active_cell[cy-1, cx]): oriented left->right along top (i10 -> i00 for +Z CCW)
    top_b = (cy == 0) | (~active_cell[np.maximum(0, cy - 1), cx])
    if np.any(top_b):
        rim_quads.append(np.column_stack([i10[top_b], i00[top_b]]))
    # Bottom edge: (i01 -> i11)
    bot_b = (cy == (ny - 2)) | (~active_cell[np.minimum(ny - 2, cy + 1), cx])
    if np.any(bot_b):
        rim_quads.append(np.column_stack([i01[bot_b], i11[bot_b]]))
    # Left edge: (i00 -> i01)
    lft_b = (cx == 0) | (~active_cell[cy, np.maximum(0, cx - 1)])
    if np.any(lft_b):
        rim_quads.append(np.column_stack([i00[lft_b], i01[lft_b]]))
    # Right edge: (i11 -> i10)
    rgt_b = (cx == (nx - 2)) | (~active_cell[cy, np.minimum(nx - 2, cx + 1)])
    if np.any(rgt_b):
        rim_quads.append(np.column_stack([i11[rgt_b], i10[rgt_b]]))

    tris_list = [tris_front, tris_back]
    if rim_quads:
        rq = np.vstack(rim_quads)
        a_f, b_f = rq[:, 0], rq[:, 1]
        a_b, b_b = n_sheet + a_f, n_sheet + b_f
        tris_list.append(np.column_stack([a_f, b_f, b_b]))
        tris_list.append(np.column_stack([a_f, b_b, a_b]))

    F_all = np.vstack(tris_list).astype(np.uint32)
    return V_all, UV_all, F_all


# ==============================================================================
# 1. Hero Blades (`wpn_43` The Infinity Blade, `wpn_22` Iron Claw, `wpn_01` Steel Sword)
# ==============================================================================

BLADE_SPECS = {
    "wpn_43": {
        "name": "wpn_43_The_Infinity_Blade",
        "y_min": -0.232,
        "y_max": 1.280,
        "max_half_x": 0.176,
        "half_z_blade": 0.0125,
        "half_z_guard": 0.0255,
        "half_z_grip": 0.0165,
        "tex_size": 2048,
        "emissive_cyan": True,
        "default_metal": 0.90,
        "default_rough": 0.26,
        "wear_rgb": (0.88, 0.91, 0.96),
    },
    "wpn_22": {
        "name": "wpn_22_Iron_Claw",
        "y_min": -0.245,
        "y_max": 1.125,
        "max_half_x": 0.132,
        "half_z_blade": 0.0110,
        "half_z_guard": 0.0235,
        "half_z_grip": 0.0155,
        "tex_size": 1024,
        "emissive_cyan": False,
        "default_metal": 0.89,
        "default_rough": 0.30,
        "wear_rgb": (0.76, 0.79, 0.84),
    },
    "wpn_01": {
        "name": "wpn_01_Steel_Sword",
        "y_min": -0.245,
        "y_max": 1.045,
        "max_half_x": 0.128,
        "half_z_blade": 0.0105,
        "half_z_guard": 0.0225,
        "half_z_grip": 0.0150,
        "tex_size": 1024,
        "emissive_cyan": False,
        "default_metal": 0.90,
        "default_rough": 0.28,
        "wear_rgb": (0.82, 0.85, 0.90),
    },
}


def build_neural_blade(wid: str) -> Dict:
    t0 = time.time()
    spec = BLADE_SPECS[wid]
    rgba_path = TURNAROUNDS_DIR / f"{wid}_rgba.png"
    phi, fg, _ = _build_smooth_sdf_from_rgba(rgba_path, punch_studio_gray_voids=(wid == "wpn_43"), symmetrize_x=True)
    plate = extract_neural_relief_from_rgba_plate(
        rgba_path,
        size=int(spec["tex_size"]),
        default_metal=float(spec["default_metal"]),
        default_rough=float(spec["default_rough"]),
    )

    ys_fg, xs_fg = np.nonzero(fg)
    r_top, r_bot = int(ys_fg.min()), int(ys_fg.max())
    c_lft, c_rgt = int(xs_fg.min()), int(xs_fg.max())
    c_mid = 0.5 * (c_lft + c_rgt)

    # Auto-locate upper-grip index-knuckle origin `(0,0,0)` so `y_min == spec['y_min']` and `y_max == spec['y_max']`!
    total_y = float(spec["y_max"] - spec["y_min"])
    px_span_y = max(1.0, float(r_bot - r_top))
    m_per_px_y = total_y / px_span_y
    raw_half_x_m = 0.5 * float(c_rgt - c_lft) * m_per_px_y
    m_per_px_x = m_per_px_y * min(1.08, float(spec["max_half_x"]) / max(0.06, raw_half_x_m))

    # Exact row corresponding to y = 0.0 given [y_min, y_max]
    grip_row = float(r_bot) + float(spec["y_min"]) / m_per_px_y
    row_widths = fg.sum(axis=1).astype(np.float32)
    guard_lo = int(r_top + 0.52 * (r_bot - r_top))
    guard_hi = int(r_top + 0.80 * (r_bot - r_top))
    guard_row = int(guard_lo + np.argmax(row_widths[guard_lo:guard_hi]))

    v_grip = grip_row / 1023.0
    y_guard_w = (grip_row - guard_row) * m_per_px_y

    def map_uv_to_xy(u: np.ndarray, v: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        x = (u * 1023.0 - c_mid) * m_per_px_x
        y = (v_grip * 1023.0 - v * 1023.0) * m_per_px_y
        return x, y

    # Clamp exact y_min / y_max if grip auto-detect shifted slightly
    _, y_probe = map_uv_to_xy(np.array([0.5, 0.5]), np.array([r_top / 1023.0, r_bot / 1023.0]))
    # Smooth thickness law: round cylindrical hilt, bold 3D crossguard, honed diamond/hollow-ground blade
    def blade_thickness(x, y, u, v, phi_px, is_bnd):
        # Normalized distance from silhouette edge
        d_blade = np.clip(phi_px / 24.0, 0.0, 1.0)
        d_hilt = np.clip(phi_px / 15.0, 0.0, 1.0)

        w_hilt = 1.0 / (1.0 + np.exp((y - (y_guard_w - 0.045)) / 0.018))
        w_guard = np.exp(-(((y - y_guard_w) / 0.055) ** 2))
        w_blade = np.clip(1.0 - w_hilt - 0.65 * w_guard, 0.0, 1.0)

        # Tip taper along top 20% of blade
        tip_taper = np.clip((float(y_probe[0]) - y) / 0.22, 0.16, 1.0)

        z_h = float(spec["half_z_grip"]) * np.sqrt(np.clip(d_hilt, 0.02, 1.0))
        z_g = float(spec["half_z_guard"]) * (0.28 + 0.72 * (d_blade ** 0.65))
        z_b = float(spec["half_z_blade"]) * tip_taper * (0.04 + 0.96 * (d_blade ** 0.76))

        z_half = w_hilt * z_h + w_guard * z_g + w_blade * z_b
        z_half = np.where(is_bnd, np.minimum(z_half, 0.0008 + 0.0025 * w_hilt + 0.0025 * w_guard), z_half)
        return z_half, -z_half

    u0 = max(0.01, (c_lft - 14) / 1023.0)
    u1 = min(0.99, (c_rgt + 14) / 1023.0)
    v0 = max(0.01, (r_top - 14) / 1023.0)
    v1 = min(0.99, (r_bot + 14) / 1023.0)

    # Low-poly contour-snapped manifold game mesh (~10k-14k tris)
    V_low, UV_low, F_low = build_contour_snapped_shell(
        phi, nx=64 if wid != "wpn_43" else 76, ny=152 if wid != "wpn_43" else 178,
        u_min=u0, u_max=u1, v_min=v0, v_max=v1,
        map_uv_to_xy_fn=map_uv_to_xy, thickness_fn=blade_thickness,
    )
    N_low = compute_smooth_vertex_normals(V_low, F_low)
    T_low = compute_mikkt_lengyel_tangents(V_low, N_low, UV_low, F_low)

    # High-poly neural-displaced sculpt (`220,000–350,000` tris!)
    hi = sculpt_high_poly_from_low(
        V_low, UV_low, F_low,
        height_map=plate["height"],
        disp_amp_m=0.0042 if wid == "wpn_43" else 0.0036,
        min_high_tris=240_000 if wid == "wpn_43" else 190_000,
        phong_alpha=0.22,
    )

    baked = raycast_bake_high_to_low(
        V_low, N_low, T_low, UV_low, F_low,
        hi_sculpt=hi,
        neural_plate=plate,
        tex_size=int(spec["tex_size"]),
        cage_offset_m=0.016,
        bevel_wear_rgb=spec["wear_rgb"],
        bevel_wear_strength=0.18,
    )

    emi_u8 = None
    emi_fac = None
    if spec["emissive_cyan"]:
        cyn = baked["cyan_glow"]
        emi_rgb = np.stack([cyn * 0.08, cyn * 0.88, cyn * 1.0], axis=-1)
        emi_u8 = np.clip(emi_rgb * 255.0, 0, 255).astype(np.uint8)
        emi_fac = [0.15, 1.35, 1.65]

    out_info = write_pbr_glb(
        EQUIP_OUT_DIR / f"{wid}.glb",
        spec["name"],
        V_low, N_low, T_low, UV_low, F_low,
        baked["albedo_u8"], baked["normal_u8"], baked["orm_u8"],
        emissive_u8=emi_u8, emissive_factor=emi_fac,
        normal_scale=1.15,
        webp_quality=90,
    )
    out_info["highPolyTris"] = hi["high_tris"]
    out_info["cageHitRate"] = baked["hit_rate"]
    out_info["texSize"] = int(spec["tex_size"])
    out_info["elapsedSec"] = round(time.time() - t0, 2)
    print(f"[ForgeGear] {wid}.glb: low={out_info['tris']} tris, hi={hi['high_tris']} tris, hit={baked['hit_rate']*100:.1f}%, {out_info['bytes']//1024} KB ({out_info['elapsedSec']}s)", flush=True)
    return out_info


# ==============================================================================
# 2. Hero Shields (`shd_01` Wooden Shield, `shd_12` Sunstorm, `shd_18` The Patriot)
# ==============================================================================

SHIELD_SPECS = {
    "shd_01": {
        "name": "shd_01_Wooden_Shield",
        "span_x": 0.520,
        "span_y": 0.520,
        "camber_z": 0.088,
        "boss_z": 0.032,
        "punch_voids": False,
        "emissive_cyan": False,
        "default_metal": 0.36,
        "default_rough": 0.64,
        "wear_rgb": (0.72, 0.68, 0.62),
    },
    "shd_12": {
        "name": "shd_12_Sunstorm",
        "span_x": 0.540,
        "span_y": 0.540,
        "camber_z": 0.068,
        "boss_z": 0.026,
        "punch_voids": False,
        "emissive_cyan": True,
        "default_metal": 0.90,
        "default_rough": 0.27,
        "wear_rgb": (0.92, 0.84, 0.58),
    },
    "shd_18": {
        "name": "shd_18_The_Patriot",
        "span_x": 0.530,
        "span_y": 0.560,
        "camber_z": 0.086,
        "boss_z": 0.018,
        "punch_voids": False,
        "emissive_cyan": False,
        "default_metal": 0.88,
        "default_rough": 0.31,
        "wear_rgb": (0.84, 0.76, 0.52),
    },
}


def _make_enarme_strap_arch(x0: float, x1: float, y_c: float, half_w: float, z_base: float, z_arch: float, uv_pt: Tuple[float, float]) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Sculpts a 3D curved leather forearm enarme strap loop on the `-Z` rear of a shield (`(0,0,0)` grip)."""
    nu, nv = 14, 5
    ts = np.linspace(0.0, 1.0, nu, dtype=np.float32)
    ws = np.linspace(-half_w, half_w, nv, dtype=np.float32)
    TT, WW = np.meshgrid(ts, ws)  # [nv, nu]
    xx = x0 + (x1 - x0) * TT
    yy = y_c + WW
    arch = np.sin(math.pi * TT)
    zz_outer = z_base - z_arch * arch - 0.005
    zz_inner = z_base - z_arch * arch * 0.82
    V_top = np.column_stack([xx.reshape(-1), yy.reshape(-1), zz_outer.reshape(-1)])
    V_in = np.column_stack([xx.reshape(-1), yy.reshape(-1), zz_inner.reshape(-1)])
    V_s = np.vstack([V_top, V_in]).astype(np.float32)
    UV_s = np.tile(np.array([[uv_pt[0], uv_pt[1]]], dtype=np.float32), (V_s.shape[0], 1))
    n = nu * nv
    tris = []
    for r in range(nv - 1):
        for c in range(nu - 1):
            a = r * nu + c
            b = a + 1
            d = (r + 1) * nu + c
            e = d + 1
            # Rear (-Z outward) + inner (+Z) faces
            tris.append([a, b, e])
            tris.append([a, e, d])
            tris.append([n + a, n + e, n + b])
            tris.append([n + a, n + d, n + e])
    return V_s, UV_s, np.array(tris, dtype=np.uint32)


def build_neural_shield(sid: str) -> Dict:
    t0 = time.time()
    spec = SHIELD_SPECS[sid]
    rgba_path = TURNAROUNDS_DIR / f"{sid}_rgba.png"
    phi, fg, _ = _build_smooth_sdf_from_rgba(rgba_path, punch_studio_gray_voids=bool(spec["punch_voids"]), symmetrize_x=True)
    plate = extract_neural_relief_from_rgba_plate(
        rgba_path,
        size=1024,
        default_metal=float(spec["default_metal"]),
        default_rough=float(spec["default_rough"]),
    )

    # For Wooden Shield (shd_01), separate metallic rim/boss (cool steel) from warm oak planks!
    if sid == "shd_01":
        alb = plate["albedo"]
        warm_oak = np.clip((alb[:, :, 0] - alb[:, :, 2]) * 5.2, 0.0, 1.0)
        plate["metallic"] = np.clip(0.90 * (1.0 - warm_oak) + 0.03 * warm_oak, 0.02, 0.94)
        plate["roughness"] = np.clip(0.32 * (1.0 - warm_oak) + 0.74 * warm_oak - 0.12 * plate["height"], 0.24, 0.88)

    ys_fg, xs_fg = np.nonzero(fg)
    r_top, r_bot = int(ys_fg.min()), int(ys_fg.max())
    c_lft, c_rgt = int(xs_fg.min()), int(xs_fg.max())
    c_mid = 0.5 * (c_lft + c_rgt)
    r_mid = 0.5 * (r_top + r_bot)
    sx_m = float(spec["span_x"]) / max(1.0, float(c_rgt - c_lft))
    sy_m = float(spec["span_y"]) / max(1.0, float(r_bot - r_top))

    def map_uv_to_xy(u: np.ndarray, v: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        x = (u * 1023.0 - c_mid) * sx_m
        y = (r_mid - v * 1023.0) * sy_m
        return x, y

    rx_half = 0.5 * float(spec["span_x"])
    ry_half = 0.5 * float(spec["span_y"])

    def shield_thickness(x, y, u, v, phi_px, is_bnd):
        r2 = (x / max(0.1, rx_half)) ** 2 + (y / max(0.1, ry_half)) ** 2
        camber = float(spec["camber_z"]) * np.clip(1.0 - 0.82 * r2, 0.0, 1.0) + 0.012
        boss = float(spec["boss_z"]) * np.exp(-(r2 / 0.055))
        rim_bevel = np.clip(phi_px / 18.0, 0.15, 1.0) ** 0.55
        half_t = 0.0105 * rim_bevel + 0.5 * boss
        z_f = camber + half_t
        z_b = camber - 0.0115
        return z_f, z_b

    u0 = max(0.01, (c_lft - 12) / 1023.0)
    u1 = min(0.99, (c_rgt + 12) / 1023.0)
    v0 = max(0.01, (r_top - 12) / 1023.0)
    v1 = min(0.99, (r_bot + 12) / 1023.0)

    V_sh, UV_sh, F_sh = build_contour_snapped_shell(
        phi, nx=70, ny=70,
        u_min=u0, u_max=u1, v_min=v0, v_max=v1,
        map_uv_to_xy_fn=map_uv_to_xy, thickness_fn=shield_thickness,
    )

    # Append sculpted 3D forearm enarme leather straps on `-Z` extending to `z = -0.040m` around `(0,0,0)`!
    s1_v, s1_uv, s1_f = _make_enarme_strap_arch(-0.088, 0.088, 0.068, 0.022, 0.008, 0.044, (0.50, 0.25))
    s2_v, s2_uv, s2_f = _make_enarme_strap_arch(-0.088, 0.088, -0.068, 0.022, 0.008, 0.044, (0.50, 0.75))
    off1 = V_sh.shape[0]
    off2 = off1 + s1_v.shape[0]
    V_low = np.vstack([V_sh, s1_v, s2_v])
    UV_low = np.vstack([UV_sh, s1_uv, s2_uv])
    F_low = np.vstack([F_sh, s1_f + off1, s2_f + off2]).astype(np.uint32)

    N_low = compute_smooth_vertex_normals(V_low, F_low)
    T_low = compute_mikkt_lengyel_tangents(V_low, N_low, UV_low, F_low)

    hi = sculpt_high_poly_from_low(
        V_low, UV_low, F_low,
        height_map=plate["height"],
        disp_amp_m=0.0068,
        min_high_tris=220_000,
        phong_alpha=0.24,
    )

    baked = raycast_bake_high_to_low(
        V_low, N_low, T_low, UV_low, F_low,
        hi_sculpt=hi,
        neural_plate=plate,
        tex_size=1024,
        cage_offset_m=0.022,
        bevel_wear_rgb=spec["wear_rgb"],
        bevel_wear_strength=0.16,
    )

    emi_u8 = None
    emi_fac = None
    if spec["emissive_cyan"]:
        cyn = baked["cyan_glow"]
        emi_rgb = np.stack([cyn * 0.06, cyn * 0.86, cyn * 1.0], axis=-1)
        emi_u8 = np.clip(emi_rgb * 255.0, 0, 255).astype(np.uint8)
        emi_fac = [0.12, 1.30, 1.60]

    out_info = write_pbr_glb(
        EQUIP_OUT_DIR / f"{sid}.glb",
        spec["name"],
        V_low, N_low, T_low, UV_low, F_low,
        baked["albedo_u8"], baked["normal_u8"], baked["orm_u8"],
        emissive_u8=emi_u8, emissive_factor=emi_fac,
        normal_scale=1.18,
        webp_quality=90,
    )
    out_info["highPolyTris"] = hi["high_tris"]
    out_info["cageHitRate"] = baked["hit_rate"]
    out_info["texSize"] = 1024
    out_info["elapsedSec"] = round(time.time() - t0, 2)
    print(f"[ForgeGear] {sid}.glb: low={out_info['tris']} tris, hi={hi['high_tris']} tris, hit={baked['hit_rate']*100:.1f}%, {out_info['bytes']//1024} KB ({out_info['elapsedSec']}s)", flush=True)
    return out_info


# ==============================================================================
# 3. Hero Enclosed Volumetric 3D Helms (`hlm_01` Steel Helm, `hlm_22` Oroku)
# ==============================================================================

def _build_volumetric_knight_helm_base(hid: str, alpha_1024: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Constructs a taut, battle-authentic 3D volumetric medieval Gothic close-helm / T-visor knight helmet (`hlm_01`)
    or horned Oroku war-helm (`hlm_22`) with per-scanline silhouette-locked UVs so ZERO background gutter
    ever touches the 3D cheek or gorget plates!
    """
    n_theta = 56
    n_rings = 38
    thetas = np.linspace(0.0, 2.0 * math.pi, n_theta, endpoint=False, dtype=np.float32)
    us_ring = np.linspace(0.0, 1.0, n_rings, dtype=np.float32)

    is_oroku = (hid == "hlm_22")
    y_top = 0.270 if not is_oroku else 0.264

    # Measure foreground vertical & per-row horizontal interior bounds from alpha_1024
    fg = alpha_1024 > 0.50
    ys_fg, _ = np.nonzero(fg)
    # Exclude horn tips above skull dome on hlm_22 when mapping helmet shell V
    r_bot = int(np.percentile(ys_fg, 98.5))
    r_top = int(np.percentile(ys_fg, 3.0 if not is_oroku else 14.0))

    def row_interior_span(v_norm: float) -> Tuple[float, float]:
        r_idx = int(np.clip(round(v_norm * 1023.0), 0, 1023))
        r_lo = max(0, r_idx - 4)
        r_hi = min(1023, r_idx + 4)
        cols = np.nonzero(fg[r_lo : r_hi + 1].any(axis=0))[0]
        if len(cols) < 12:
            return 0.50, 0.18
        u_l = float(cols.min()) / 1023.0
        u_r = float(cols.max()) / 1023.0
        u_c = 0.5 * (u_l + u_r)
        # Stay 8% inside foreground silhouette edge so cheek/gorget wraps 100% pure armor metal!
        u_hw = max(0.04, 0.44 * (u_r - u_l))
        return u_c, u_hw

    verts = []
    uvs = []
    for ri, u_h in enumerate(us_ring):
        y = 0.002 + (y_top - 0.002) * u_h
        # Taut, crisp Gothic Great-Helm / Armet silhouette (slight bevelled gorget base, strong straight jaw/cheek wall, arched crown dome)
        gorget_bevel = 0.07 * math.exp(-((u_h / 0.11) ** 2))
        jaw_taper = -0.03 * math.exp(-(((u_h - 0.16) / 0.08) ** 2))
        crown_dome = math.sqrt(max(0.0006, 1.0 - (max(0.0, (u_h - 0.52) / 0.48) ** 1.88)))
        rad_prof = crown_dome * (1.0 + gorget_bevel + jaw_taper)

        rx = (0.098 if not is_oroku else 0.101) * rad_prof
        rz = (0.118 if not is_oroku else 0.120) * rad_prof

        v_tex = (r_bot - u_h * (r_bot - r_top)) / 1023.0
        u_c_row, u_hw_row = row_interior_span(v_tex)

        for ti, th in enumerate(thetas):
            st, ct = math.sin(th), math.cos(th)
            x = st * rx
            z = ct * rz

            # Crisp Gothic central visor keel (+Z prow) from chin to brow (`u_h ∈ [0.12, 0.62]`)
            front_w = max(0.0, ct)
            keel_profile = math.exp(-(((u_h - 0.40) / 0.24) ** 2)) * (1.0 - 0.55 * abs(st))
            z += (0.022 if not is_oroku else 0.025) * (front_w ** 1.9) * max(0.0, keel_profile)

            # Raised central cranial comb ridge (`u_h > 0.54`)
            comb = 0.012 * math.exp(-((st / 0.11) ** 2)) * np.clip((u_h - 0.52) / 0.14, 0.0, 1.0) * math.sqrt(max(0.0, 1.0 - u_h))
            y_v = y + comb
            z += 0.35 * comb * ct

            # Deep recessed T-visor / ocular slit (`u_h ≈ 0.54`)
            eye_u = math.exp(-(((u_h - 0.545) / 0.030) ** 2))
            nasal_guard = 1.0 - 0.85 * math.exp(-((st / 0.058) ** 2))
            eye_lat = np.clip(1.0 - ((abs(st) - 0.24) / 0.24) ** 4, 0.0, 1.0) if abs(st) < 0.48 else 0.0
            z -= 0.017 * eye_u * nasal_guard * eye_lat * (front_w ** 1.6)

            if is_oroku:
                # Subtle Gothic flared cheek/neck guard edge without lightbulb pinch
                flare = 0.014 * math.exp(-((u_h / 0.20) ** 2)) * (0.4 + 0.6 * abs(st))
                x += math.copysign(flare, st)

            verts.append([x, y_v, z])
            # Front (`ct >= 0`) maps cleanly across `[u_c - u_hw, u_c + u_hw]`; back (`ct < 0`) mirrors clean interior metal!
            lat_param = st if ct >= 0.0 else (st * 0.62)
            u_tex = u_c_row + lat_param * u_hw_row
            uvs.append([u_tex, v_tex])

    pole_idx = len(verts)
    verts.append([0.0, y_top + 0.005, 0.0])
    uvs.append([0.50, (r_top + 8) / 1023.0])

    base_center_idx = len(verts)
    verts.append([0.0, 0.008, 0.0])
    uvs.append([0.50, 0.52])

    tris = []
    for ri in range(n_rings - 1):
        r0 = ri * n_theta
        r1 = (ri + 1) * n_theta
        for ti in range(n_theta):
            tn = (ti + 1) % n_theta
            a, b = r0 + ti, r0 + tn
            c, d = r1 + ti, r1 + tn
            tris.append([a, b, d])
            tris.append([a, d, c])

    r_last = (n_rings - 1) * n_theta
    for ti in range(n_theta):
        tn = (ti + 1) % n_theta
        tris.append([r_last + ti, r_last + tn, pole_idx])
    for ti in range(n_theta):
        tn = (ti + 1) % n_theta
        tris.append([tn, ti, base_center_idx])

    if is_oroku:
        for sx in (-1.0, 1.0):
            n_seg = 16
            n_cs = 14
            h_start = len(verts)
            for si in range(n_seg):
                t_h = si / float(n_seg - 1)
                cx_h = sx * (0.080 + 0.052 * math.sin(t_h * math.pi * 0.72))
                cy_h = 0.200 + 0.123 * (t_h ** 1.08)
                cz_h = 0.018 + 0.022 * math.sin(t_h * math.pi * 0.65)
                tx_h = sx * 0.052 * 0.72 * math.pi * math.cos(t_h * math.pi * 0.72)
                ty_h = 0.123 * 1.08 * (max(0.02, t_h) ** 0.08)
                tz_h = 0.022 * 0.65 * math.pi * math.cos(t_h * math.pi * 0.65)
                t_vec = np.array([tx_h, ty_h, tz_h], dtype=np.float64)
                t_vec /= np.linalg.norm(t_vec)
                n1 = np.cross(t_vec, np.array([0.0, 0.0, 1.0]))
                n1 /= max(1e-8, np.linalg.norm(n1))
                n2 = np.cross(t_vec, n1)

                rad_h = 0.022 * ((1.0 - 0.88 * t_h) ** 0.82) * (1.0 + 0.04 * math.sin(t_h * 26.0))
                for ci in range(n_cs):
                    ang = (2.0 * math.pi * ci) / n_cs
                    flute = 1.0 + 0.045 * math.cos(4.0 * ang)
                    pt = np.array([cx_h, cy_h, cz_h]) + rad_h * flute * (math.cos(ang) * n1 + 0.82 * math.sin(ang) * n2)
                    verts.append(pt.tolist())
                    u_horn = (0.50 + sx * (0.225 + 0.030 * t_h)) + 0.010 * math.cos(ang)
                    v_horn = 0.28 - 0.18 * t_h
                    uvs.append([u_horn, v_horn])

            tip_i = len(verts)
            verts.append([sx * 0.116, 0.324, 0.028])
            uvs.append([0.50 + sx * 0.255, 0.10])

            for si in range(n_seg - 1):
                s0 = h_start + si * n_cs
                s1 = h_start + (si + 1) * n_cs
                for ci in range(n_cs):
                    cn = (ci + 1) % n_cs
                    tris.append([s0 + ci, s0 + cn, s1 + cn])
                    tris.append([s0 + ci, s1 + cn, s1 + ci])
            s_top = h_start + (n_seg - 1) * n_cs
            for ci in range(n_cs):
                cn = (ci + 1) % n_cs
                tris.append([s_top + ci, s_top + cn, tip_i])

    return np.array(verts, dtype=np.float32), np.array(uvs, dtype=np.float32), np.array(tris, dtype=np.uint32)


def build_neural_helm(hid: str) -> Dict:
    t0 = time.time()
    rgba_path = TURNAROUNDS_DIR / f"{hid}_rgba.png"
    plate = extract_neural_relief_from_rgba_plate(
        rgba_path,
        size=1024,
        default_metal=0.91,
        default_rough=0.28 if hid == "hlm_01" else 0.29,
    )

    V_base, UV_base, F_base = _build_volumetric_knight_helm_base(hid, plate["alpha"])
    # 1x Phong subdivision on low-poly base (~7k -> ~11k smooth curved triangles, zero faceting!)
    from forge_v3_meshes.cage_baker import subdivide_phong_Once
    V_low, UV_low, F_low = subdivide_phong_Once(V_base, UV_base, F_base, phong_alpha=0.30)
    # Re-clamp exact y_min = 0.002m seating
    V_low[:, 1] -= float(V_low[:, 1].min()) - 0.002

    N_low = compute_smooth_vertex_normals(V_low, F_low)
    T_low = compute_mikkt_lengyel_tangents(V_low, N_low, UV_low, F_low)

    hi = sculpt_high_poly_from_low(
        V_low, UV_low, F_low,
        height_map=plate["height"],
        disp_amp_m=0.0038,
        min_high_tris=185_000,
        phong_alpha=0.26,
    )

    baked = raycast_bake_high_to_low(
        V_low, N_low, T_low, UV_low, F_low,
        hi_sculpt=hi,
        neural_plate=plate,
        tex_size=1024,
        cage_offset_m=0.015,
        bevel_wear_rgb=(0.82, 0.84, 0.88) if hid == "hlm_01" else (0.86, 0.74, 0.48),
        bevel_wear_strength=0.15,
    )

    name = "hlm_01_Steel_Helm" if hid == "hlm_01" else "hlm_22_Oroku"
    out_info = write_pbr_glb(
        EQUIP_OUT_DIR / f"{hid}.glb",
        name,
        V_low, N_low, T_low, UV_low, F_low,
        baked["albedo_u8"], baked["normal_u8"], baked["orm_u8"],
        normal_scale=1.12,
        webp_quality=90,
    )
    out_info["highPolyTris"] = hi["high_tris"]
    out_info["cageHitRate"] = baked["hit_rate"]
    out_info["texSize"] = 1024
    out_info["elapsedSec"] = round(time.time() - t0, 2)
    print(f"[ForgeGear] {hid}.glb: low={out_info['tris']} tris, hi={hi['high_tris']} tris, hit={baked['hit_rate']*100:.1f}%, {out_info['bytes']//1024} KB ({out_info['elapsedSec']}s)", flush=True)
    return out_info


def build_all_hero_gear() -> Dict[str, Dict]:
    results: Dict[str, Dict] = {}
    for wid in ("wpn_43", "wpn_22", "wpn_01"):
        results[wid] = build_neural_blade(wid)
    for sid in ("shd_01", "shd_12", "shd_18"):
        results[sid] = build_neural_shield(sid)
    for hid in ("hlm_01", "hlm_22"):
        results[hid] = build_neural_helm(hid)
    return results


if __name__ == "__main__":
    summary = build_all_hero_gear()
    print(json.dumps(summary, indent=2))
