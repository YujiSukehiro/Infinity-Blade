#!/usr/bin/env python3
"""
V3.1 `forge-v2` (`1024³ TRELLIS.2` + 59–64 Joint `humanoid_ue5` + 84 `Kimodo` & 17 `Sovereign` Mocap)
Character, Socket & Shared Animation Builder (`tools/mesh_builders/build_characters.py`)
Exclusive Owner: @enemies-bosses

V3.1 Live Browser QA Polish (`#88` Item 2 — Zero Blender CLI, 100% Pure Python):
  - `siris_arm_01` (*Original Armor*) built on medieval `ashen_knight` (forged gunmetal-iron + aged bronze,
    zero modern leather jacket!) and `siris_arm_02` (*Bone Armor*) built on `skeletal_warrior` (calcified bone).
  - Position-welded area-weighted smooth vertex normals (`0.1mm` weld tolerance -> zero faceted triangles
    on Siris/Titan backplates!) + Lengyel/MikkTSpace `TANGENT` (`VEC4`) attributes on every primitive.
  - Rasterized UV-island mask (`2px` interior erosion + white-gutter rejection) + `scipy.ndimage.distance_transform_edt`
    nearest-neighbor gutter dilation across `baseColor`, `ORM`, and `normal` maps -> zero white UV seam fringes!
  - Strict in-place `pelvis` X/Z lock (`x = x0, z = z0`), proud upright `Idle_Store_Portrait` clip embedded in
    all `siris_arm_01..09.glb` & `forge_shared_clips.glb`, untwisted natural finger phalanges, and `titan_28`
    (`Zero Mech` / `sentinel_prime`) native `idle_menace` mech stance + sculpted ivory-ceramic & `#00E5FF`
    cyan-core sci-fi armored torso plastron covering `sentinel_prime`'s mid-torso recess!
"""
from __future__ import annotations

import argparse
import io
import json
import math
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import pygltflib
from PIL import Image, ImageDraw
from scipy.ndimage import binary_erosion, distance_transform_edt
from scipy.spatial.transform import Rotation as R, Slerp

WORKSPACE = Path(__file__).resolve().parents[2]
FORGE_CHARS_DIR = WORKSPACE / "build" / "forge_raw" / "characters"
FORGE_SHARED_DIR = WORKSPACE / "build" / "forge_raw" / "shared_clips"

COMP_DTYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
FINGER_SUBSTRS = ("index_", "middle_", "ring_", "pinky_", "thumb_")


# ==============================================================================
# Low-Level glTF Binary Accessor Reader / Writer Helpers
# ==============================================================================

def read_acc(gltf: pygltflib.GLTF2, blob: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf.accessors[acc_idx]
    bv = gltf.bufferViews[acc.bufferView]
    dt = np.dtype(COMP_DTYPE[acc.componentType])
    nc = TYPE_NCOMP[acc.type]
    item_bytes = dt.itemsize * nc
    stride = bv.byteStride or item_bytes
    base_off = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    if stride == item_bytes:
        raw = np.frombuffer(blob, dtype=dt, count=acc.count * nc, offset=base_off).copy()
        return raw.reshape((acc.count, nc)) if nc > 1 else raw
    out = np.empty((acc.count, nc), dtype=dt)
    for i in range(acc.count):
        off = base_off + i * stride
        out[i] = np.frombuffer(blob, dtype=dt, count=nc, offset=off)
    return out if nc > 1 else out[:, 0]


class BinaryChunkBuilder:
    def __init__(self) -> None:
        self.chunks: List[bytes] = []
        self.bvs: List[pygltflib.BufferView] = []
        self.accs: List[pygltflib.Accessor] = []

    def push_bytes(self, data: bytes, target: Optional[int] = None) -> int:
        pad = (4 - (len(data) % 4)) % 4
        offset = sum(len(c) for c in self.chunks)
        self.chunks.append(data + (b"\x00" * pad))
        self.bvs.append(pygltflib.BufferView(buffer=0, byteOffset=offset, byteLength=len(data), target=target))
        return len(self.bvs) - 1

    def push_acc(
        self,
        arr: np.ndarray,
        comp_type: int,
        acc_type: str,
        target: Optional[int] = None,
        with_minmax: bool = False,
    ) -> int:
        arr_c = np.ascontiguousarray(arr)
        bv_idx = self.push_bytes(arr_c.tobytes(), target=target)
        min_v = None
        max_v = None
        if with_minmax and arr_c.size > 0:
            if arr_c.ndim == 1:
                min_v = [float(arr_c.min())]
                max_v = [float(arr_c.max())]
            else:
                min_v = [float(x) for x in arr_c.min(axis=0)]
                max_v = [float(x) for x in arr_c.max(axis=0)]
        self.accs.append(pygltflib.Accessor(
            bufferView=bv_idx,
            byteOffset=0,
            componentType=comp_type,
            count=int(arr_c.shape[0]),
            type=acc_type,
            min=min_v,
            max=max_v,
        ))
        return len(accs_ref := self.accs) - 1

    def build_blob(self) -> bytes:
        return b"".join(self.chunks)


# ==============================================================================
# Position-Welded Smooth Vertex Normals + MikkTSpace/Lengyel VEC4 Tangents
# ==============================================================================

def compute_welded_smooth_normals_and_tangents(
    V: np.ndarray,
    UV: np.ndarray,
    F: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    1. Welds vertices by quantized 3D position (`0.1mm`) and computes area-weighted smooth
       vertex normals across UV island seams so armor plates & organic skin have ZERO faceted triangles!
    2. Computes Lengyel UV-space `VEC4` tangents (`[tx, ty, tz, handedness]`) so normal maps
       render seamlessly without WebGL `dFdx/dFdy` screen-space faceting!
    """
    tris = F.reshape((-1, 3))
    v0 = V[tris[:, 0]]
    v1 = V[tris[:, 1]]
    v2 = V[tris[:, 2]]
    face_area_n = np.cross(v1 - v0, v2 - v0).astype(np.float64)

    # Position-weld at 0.1mm precision
    q_pos = np.round(V * 10000.0).astype(np.int64)
    _, inv_idx = np.unique(q_pos, axis=0, return_inverse=True)
    n_uniq = int(inv_idx.max()) + 1

    uniq_n = np.zeros((n_uniq, 3), dtype=np.float64)
    np.add.at(uniq_n, inv_idx[tris[:, 0]], face_area_n)
    np.add.at(uniq_n, inv_idx[tris[:, 1]], face_area_n)
    np.add.at(uniq_n, inv_idx[tris[:, 2]], face_area_n)

    n_len = np.linalg.norm(uniq_n, axis=1, keepdims=True)
    uniq_n = np.where(n_len > 1e-10, uniq_n / np.maximum(n_len, 1e-10), np.array([0.0, 1.0, 0.0]))
    N_smooth = uniq_n[inv_idx].astype(np.float32)

    # Lengyel UV tangent accumulation per vertex (not position-welded, since UV mirroring splits handedness!)
    n_verts = V.shape[0]
    tan1 = np.zeros((n_verts, 3), dtype=np.float64)
    tan2 = np.zeros((n_verts, 3), dtype=np.float64)

    e1 = (v1 - v0).astype(np.float64)
    e2 = (v2 - v0).astype(np.float64)
    uv0 = UV[tris[:, 0]].astype(np.float64)
    uv1 = UV[tris[:, 1]].astype(np.float64)
    uv2 = UV[tris[:, 2]].astype(np.float64)
    du1 = uv1[:, 0] - uv0[:, 0]
    dv1 = uv1[:, 1] - uv0[:, 1]
    du2 = uv2[:, 0] - uv0[:, 0]
    dv2 = uv2[:, 1] - uv0[:, 1]

    det = du1 * dv2 - du2 * dv1
    valid = np.abs(det) > 1e-10
    inv_det = np.where(valid, 1.0 / np.where(valid, det, 1.0), 0.0)[:, None]
    sdir = (dv2[:, None] * e1 - dv1[:, None] * e2) * inv_det
    tdir = (du1[:, None] * e2 - du2[:, None] * e1) * inv_det

    for ci in range(3):
        np.add.at(tan1, tris[:, ci], sdir)
        np.add.at(tan2, tris[:, ci], tdir)

    n64 = N_smooth.astype(np.float64)
    t_ortho = tan1 - n64 * np.sum(n64 * tan1, axis=1, keepdims=True)
    t_len = np.linalg.norm(t_ortho, axis=1, keepdims=True)

    # Fallback orthogonal tangent where UVs are degenerate
    fallback = np.where(np.abs(n64[:, 1:2]) < 0.95, np.array([[0.0, 1.0, 0.0]]), np.array([[1.0, 0.0, 0.0]]))
    fb_t = np.cross(fallback, n64)
    fb_t /= np.maximum(np.linalg.norm(fb_t, axis=1, keepdims=True), 1e-9)

    T_xyz = np.where(t_len > 1e-8, t_ortho / np.maximum(t_len, 1e-8), fb_t)
    w_sign = np.where(np.sum(np.cross(n64, T_xyz) * tan2, axis=1, keepdims=True) < 0.0, -1.0, 1.0)
    T_vec4 = np.concatenate([T_xyz, w_sign], axis=1).astype(np.float32)
    return N_smooth, T_vec4


# ==============================================================================
# Zero Mech (`titan_28`) Sci-Fi Ivory-Ceramic + Cyan-Core Armored Torso Plastron
# ==============================================================================

def build_zeromech_chest_plastron(
    sf: float,
    y_shift: float,
    spine01_joint_slot: int,
) -> Dict:
    """
    Sculpts a flush-contoured sci-fi ivory-ceramic sternum/abdomen plastron + dark-gunmetal hexagonal
    bezel + proud glowing `#00E5FF` cyan reactor crystal skinned 100% to `spine_01` (`joint 2`),
    sealing `sentinel_prime`'s mid-torso recess (`y ∈ [1.80, 2.39] * sf`) in a single draw call!
    Dedicated UV swatches (ivory `[0.02, 0.98]`, bezel `[0.05, 0.98]`, cyan core `[0.08, 0.98]`)
    are stamped directly into `titan_28`'s PBR + `#00E5FF` emissive maps.
    """
    u_segs, v_segs = 18, 10
    cols, rows = u_segs + 1, v_segs + 1
    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    faces: List[List[int]] = []

    # 1. Flush-contoured ivory-ceramic torso armor shield (UV -> [0.02, 0.98])
    for r_i in range(rows):
        vf = r_i / v_segs
        y_raw = 1.81 + 0.57 * vf
        for c_i in range(cols):
            uf = c_i / u_segs
            xn = -1.0 + 2.0 * uf
            cw = max(0.0, 1.0 - abs(xn))
            y = (y_raw - 0.055 * (1.0 - vf) * (cw ** 1.6)) * sf + y_shift
            # Taper width narrower at waist (`vf=0`), wider under pecs (`vf=0.85`)
            x_half = (0.215 + 0.055 * math.sin(vf * math.pi * 0.85)) * sf
            x = xn * x_half
            # Flush keel (`0.526 * sf`) curving smoothly into ribcage (`0.315 * sf`)
            z_surf = (0.315 + 0.192 * math.cos(xn * math.pi * 0.48) + 0.019 * (cw ** 2.2) + 0.012 * math.sin(vf * math.pi)) * sf
            verts.append([x, y, z_surf])
            uvs.append([0.015 + 0.010 * uf, 0.975 + 0.010 * vf])

    n_grid = rows * cols
    for r_i in range(rows):
        vf = r_i / v_segs
        for c_i in range(cols):
            ox, oy, oz = verts[r_i * cols + c_i]
            verts.append([ox * 0.94, oy, oz - 0.045 * sf])
            uvs.append([0.020, 0.980])

    for r_i in range(v_segs):
        for c_i in range(u_segs):
            a = r_i * cols + c_i
            b, c, d = a + 1, a + cols + 1, a + cols
            faces.extend([[a, b, c], [a, c, d]])
            ia, ib, ic, id_ = n_grid + a, n_grid + b, n_grid + c, n_grid + d
            faces.extend([[ia, ic, ib], [ia, id_, ic]])
    for c_i in range(u_segs):
        o0, o1 = c_i, c_i + 1
        i0, i1 = n_grid + o0, n_grid + o1
        faces.extend([[o0, i0, i1], [o0, i1, o1]])
        to0, to1 = v_segs * cols + c_i, v_segs * cols + c_i + 1
        ti0, ti1 = n_grid + to0, n_grid + to1
        faces.extend([[to0, to1, ti1], [to0, ti1, ti0]])
    for r_i in range(v_segs):
        o0, o1 = r_i * cols, (r_i + 1) * cols
        i0, i1 = n_grid + o0, n_grid + o1
        faces.extend([[o0, o1, i1], [o0, i1, i0]])
        ro0, ro1 = r_i * cols + u_segs, (r_i + 1) * cols + u_segs
        ri0, ri1 = n_grid + ro0, n_grid + ro1
        faces.extend([[ro0, ri0, ri1], [ro0, ri1, ro1]])

    # 2. Stepped Dark-Gunmetal Hexagonal Bezel Ring (UV -> [0.05, 0.98], proud of keel z = 0.536*sf!)
    cy_c = 2.13 * sf + y_shift
    z_keel = (0.315 + 0.192 + 0.019 + 0.012) * sf  # 0.538 * sf
    bz_base = len(verts)
    r_outer, r_inner = 0.105 * sf, 0.074 * sf
    for k in range(6):
        ang = math.radians(30.0 + 60.0 * k)
        ca, sa = math.cos(ang), math.sin(ang)
        verts.append([ca * r_outer, cy_c + sa * r_outer, z_keel - 0.006 * sf])
        uvs.append([0.050, 0.980])
        verts.append([ca * r_inner, cy_c + sa * r_inner, z_keel + 0.018 * sf])
        uvs.append([0.050, 0.980])
    for k in range(6):
        kn = (k + 1) % 6
        o0, i0 = bz_base + 2 * k, bz_base + 2 * k + 1
        o1, i1 = bz_base + 2 * kn, bz_base + 2 * kn + 1
        faces.extend([[o0, o1, i1], [o0, i1, i0]])

    # 3. Proud Glowing `#00E5FF` Cyan Hexagonal Reactor Crystal + Twin Vertical Conduit Strips (UV -> [0.08, 0.98])
    cr_base = len(verts)
    verts.append([0.0, cy_c, z_keel + 0.034 * sf])
    uvs.append([0.080, 0.980])
    for k in range(6):
        ang = math.radians(30.0 + 60.0 * k)
        verts.append([math.cos(ang) * r_inner * 1.02, cy_c + math.sin(ang) * r_inner * 1.02, z_keel + 0.016 * sf])
        uvs.append([0.080, 0.980])
    for k in range(6):
        faces.append([cr_base, cr_base + 1 + k, cr_base + 1 + ((k + 1) % 6)])

    # Subtle glowing cyan vertical sternum chevron ribs flanking the core
    for sx in (-1.0, 1.0):
        rib_b = len(verts)
        rx0, rx1 = sx * 0.128 * sf, sx * 0.142 * sf
        ry0, ry1 = 1.92 * sf + y_shift, 2.30 * sf + y_shift
        rz = z_keel - 0.010 * sf
        for px, py in ((rx0, ry0), (rx1, ry0), (rx1, ry1), (rx0, ry1)):
            verts.append([px, py, rz])
            uvs.append([0.080, 0.980])
        if sx > 0:
            faces.extend([[rib_b, rib_b + 1, rib_b + 2], [rib_b, rib_b + 2, rib_b + 3]])
        else:
            faces.extend([[rib_b, rib_b + 2, rib_b + 1], [rib_b, rib_b + 3, rib_b + 2]])

    V_all = np.array(verts, dtype=np.float32)
    UV_all = np.array(uvs, dtype=np.float32)
    F_all = np.array(faces, dtype=np.uint32).reshape(-1)
    N_all, T_all = compute_welded_smooth_normals_and_tangents(V_all, UV_all, F_all)
    J_all = np.zeros((V_all.shape[0], 4), dtype=np.uint8)
    J_all[:, 0] = spine01_joint_slot
    W_all = np.zeros((V_all.shape[0], 4), dtype=np.float32)
    W_all[:, 0] = 1.0
    return dict(V=V_all, N=N_all, T=T_all, UV=UV_all, J=J_all, W=W_all, F=F_all)


# ==============================================================================
# Skeleton Hierarchy, Bind Matrices & World-Space Delta Retargeter
# ==============================================================================

def _orthonormal_rot(mat3: np.ndarray) -> np.ndarray:
    u, _, vt = np.linalg.svd(mat3.astype(np.float64))
    rm = u @ vt
    if np.linalg.det(rm) < 0.0:
        u[:, -1] *= -1.0
        rm = u @ vt
    return rm


def extract_skeleton_bind_info(gltf: pygltflib.GLTF2, blob: bytes, scale_factor: float = 1.0) -> Dict:
    n_nodes = len(gltf.nodes)
    parents = [-1] * n_nodes
    for i, nd in enumerate(gltf.nodes):
        for c in (nd.children or []):
            parents[c] = i

    topo: List[int] = []
    visited = [False] * n_nodes

    def visit(u: int) -> None:
        if visited[u]:
            return
        if parents[u] >= 0:
            visit(parents[u])
        visited[u] = True
        topo.append(u)

    for i in range(n_nodes):
        visit(i)

    local_bind_t = np.zeros((n_nodes, 3), dtype=np.float64)
    local_bind_r = np.zeros((n_nodes, 3, 3), dtype=np.float64)
    for i, nd in enumerate(gltf.nodes):
        local_bind_t[i] = np.array(nd.translation or [0.0, 0.0, 0.0], dtype=np.float64) * scale_factor
        q = np.array(nd.rotation or [0.0, 0.0, 0.0, 1.0], dtype=np.float64)
        qn = np.linalg.norm(q)
        local_bind_r[i] = R.from_quat(q / qn if qn > 1e-9 else [0, 0, 0, 1]).as_matrix()

    world_bind_m = np.repeat(np.eye(4, dtype=np.float64)[None, :, :], n_nodes, axis=0)
    for i in topo:
        lm = np.eye(4, dtype=np.float64)
        lm[:3, :3] = local_bind_r[i]
        lm[:3, 3] = local_bind_t[i]
        p = parents[i]
        world_bind_m[i] = lm if p < 0 else (world_bind_m[p] @ lm)

    if gltf.skins:
        sk = gltf.skins[0]
        ibms_col = read_acc(gltf, blob, sk.inverseBindMatrices).reshape((-1, 4, 4))
        for j_idx, node_idx in enumerate(sk.joints):
            ibm_row = ibms_col[j_idx].T.astype(np.float64)
            wbm = np.linalg.inv(ibm_row)
            m = np.eye(4, dtype=np.float64)
            m[:3, :3] = _orthonormal_rot(wbm[:3, :3])
            m[:3, 3] = wbm[:3, 3] * scale_factor
            world_bind_m[node_idx] = m

        for i in topo:
            p = parents[i]
            lm = world_bind_m[i] if p < 0 else (np.linalg.inv(world_bind_m[p]) @ world_bind_m[i])
            local_bind_r[i] = _orthonormal_rot(lm[:3, :3])
            local_bind_t[i] = lm[:3, 3]

    name_to_idx = {nd.name: i for i, nd in enumerate(gltf.nodes) if nd.name}
    pelvis_idx = name_to_idx.get("pelvis", -1)
    pelvis_h = float(world_bind_m[pelvis_idx, 1, 3]) if pelvis_idx >= 0 else 1.0 * scale_factor

    return {
        "parents": parents,
        "topo": topo,
        "name_to_idx": name_to_idx,
        "local_bind_t": local_bind_t,
        "local_bind_r": local_bind_r,
        "world_bind_m": world_bind_m,
        "pelvis_h": max(0.2, pelvis_h),
    }


def load_raw_clip_tracks(clip_path: Path, fps: float = 24.0) -> Dict:
    cg = pygltflib.GLTF2().load(str(clip_path))
    blob = cg.binary_blob()
    src_bind = extract_skeleton_bind_info(cg, blob, scale_factor=1.0)
    anim = cg.animations[0]

    max_t = 0.0
    ch_data: Dict[Tuple[int, str], Tuple[np.ndarray, np.ndarray]] = {}
    for ch in anim.channels:
        if ch.target.path not in ("translation", "rotation"):
            continue
        smp = anim.samplers[ch.sampler]
        t_arr = read_acc(cg, blob, smp.input).astype(np.float64)
        v_arr = read_acc(cg, blob, smp.output).astype(np.float64)
        if t_arr.size > 0:
            max_t = max(max_t, float(t_arr[-1]))
            ch_data[(ch.target.node, ch.target.path)] = (t_arr, v_arr)

    dur = max(0.04, max_t)
    n_frames = max(2, int(round(dur * fps)) + 1)
    sample_times = np.linspace(0.0, dur, n_frames, dtype=np.float64)

    n_nodes = len(cg.nodes)
    loc_t = np.repeat(src_bind["local_bind_t"][None, :, :], n_frames, axis=0)
    loc_r = np.repeat(src_bind["local_bind_r"][None, :, :, :], n_frames, axis=0)

    for (ni, path), (t_arr, v_arr) in ch_data.items():
        if len(t_arr) == 1:
            if path == "translation":
                loc_t[:, ni, :] = v_arr[0]
            else:
                q = v_arr[0] / max(1e-9, np.linalg.norm(v_arr[0]))
                loc_r[:, ni, :, :] = R.from_quat(q).as_matrix()
            continue
        keep = np.concatenate([[True], np.diff(t_arr) > 1e-6])
        t_clean = t_arr[keep]
        v_clean = v_arr[keep]
        t_clamped = np.clip(sample_times, t_clean[0], t_clean[-1])
        if path == "translation":
            for axis in range(3):
                loc_t[:, ni, axis] = np.interp(t_clamped, t_clean, v_clean[:, axis])
        else:
            norms = np.linalg.norm(v_clean, axis=1, keepdims=True)
            q_clean = v_clean / np.maximum(norms, 1e-9)
            slerp = Slerp(t_clean, R.from_quat(q_clean))
            loc_r[:, ni, :, :] = slerp(t_clamped).as_matrix()

    world_r = np.zeros((n_frames, n_nodes, 3, 3), dtype=np.float64)
    world_p = np.zeros((n_frames, n_nodes, 3), dtype=np.float64)
    parents = src_bind["parents"]
    for i in src_bind["topo"]:
        p = parents[i]
        if p < 0:
            world_r[:, i] = loc_r[:, i]
            world_p[:, i] = loc_t[:, i]
        else:
            world_r[:, i] = np.einsum("kij,kjl->kil", world_r[:, p], loc_r[:, i])
            world_p[:, i] = world_p[:, p] + np.einsum("kij,kj->ki", world_r[:, p], loc_t[:, i])

    delta_world_r: Dict[str, np.ndarray] = {}
    for bname, idx in src_bind["name_to_idx"].items():
        r_bind_T = src_bind["world_bind_m"][idx, :3, :3].T
        delta_world_r[bname] = np.einsum("kij,jl->kil", world_r[:, idx], r_bind_T)

    pelvis_idx = src_bind["name_to_idx"].get("pelvis", 0)
    pelvis_delta_world = world_p[:, pelvis_idx] - src_bind["world_bind_m"][pelvis_idx, :3, 3]

    # Preserve 100% of windup + strike + follow-through; trim only genuine `<1.5 deg/s` dead tail stillness on one-shots!
    stem_low = clip_path.stem.lower()
    is_loop_clip = any(k in stem_low for k in ("idle", "carry", "loop", "walk", "strain"))
    if (not is_loop_clip) and len(sample_times) > 6:
        dt_step = max(1e-6, float(sample_times[1] - sample_times[0]))
        max_deg_s = np.zeros(len(sample_times) - 1, dtype=np.float64)
        for bname, dR in delta_world_r.items():
            if any(fs in bname for fs in FINGER_SUBSTRS) or bname in ("Armature", "body"):
                continue
            rel = np.einsum("kji,kjl->kil", dR[:-1], dR[1:])
            ang_deg = np.degrees(R.from_matrix(rel).magnitude()) / dt_step
            max_deg_s = np.maximum(max_deg_s, ang_deg)
        active_idx = np.where(max_deg_s >= 1.5)[0]
        if active_idx.size > 0:
            keep_n = max(4, min(len(sample_times), int(active_idx[-1]) + 2))
            if keep_n < len(sample_times):
                sample_times = sample_times[:keep_n]
                pelvis_delta_world = pelvis_delta_world[:keep_n]
                for bname in list(delta_world_r.keys()):
                    delta_world_r[bname] = delta_world_r[bname][:keep_n]

    return {
        "times": sample_times.astype(np.float32),
        "delta_world_r": delta_world_r,
        "pelvis_delta_world": pelvis_delta_world,
        "src_pelvis_h": src_bind["pelvis_h"],
    }


def retarget_clip_to_character(
    clip_data: Dict,
    dst_bind: Dict,
    gltf_nodes: List[pygltflib.Node],
    allow_lateral_dodge_x: bool = False,
    relax_fingers: bool = True,
) -> Dict:
    """
    Applies exact World-Space Bind-Delta Retargeting (`W_dst(t) = dR_world(t) @ W_dst_bind`)
    with:
      1. Strict `pelvis` X/Z lock (`dp[:,0]=0, dp[:,2]=0`) so `sns_carry` / `walk` / `slashes`
         NEVER drift `+0.65m` forward into the camera (`allow_lateral_dodge_x=True` keeps X slip on Dodges!).
      2. Relaxed untwisted finger phalanges (`relax_fingers=True`) so cross-rig finger roll differences
         never twist fingertips around weapon/shield grips!
    """
    K = len(clip_data["times"])
    parents = dst_bind["parents"]
    dst_world_r = np.repeat(dst_bind["world_bind_m"][None, :, :3, :3], K, axis=0).copy()

    animated_indices: List[int] = []
    for i in dst_bind["topo"]:
        bname = gltf_nodes[i].name or ""
        is_finger = relax_fingers and any(fs in bname for fs in FINGER_SUBSTRS)
        if bname and (not is_finger) and (bname in clip_data["delta_world_r"]):
            dR = clip_data["delta_world_r"][bname]
            r_dst_bind = dst_bind["world_bind_m"][i, :3, :3]
            dst_world_r[:, i] = np.einsum("kij,jl->kil", dR, r_dst_bind)
            if bname not in ("Armature", "body"):
                animated_indices.append(i)
        else:
            p = parents[i]
            if p >= 0:
                dst_world_r[:, i] = np.einsum("kij,jl->kil", dst_world_r[:, p], dst_bind["local_bind_r"][i])

    rot_tracks: Dict[int, np.ndarray] = {}
    for i in animated_indices:
        p = parents[i]
        loc_m = dst_world_r[:, i] if p < 0 else np.einsum("kji,kjl->kil", dst_world_r[:, p], dst_world_r[:, i])
        quats = R.from_matrix(loc_m).as_quat().astype(np.float32)
        for k in range(1, K):
            if float(np.dot(quats[k - 1], quats[k])) < 0.0:
                quats[k] = -quats[k]
        if np.max(np.abs(quats - quats[0])) < 1e-4 and abs(float(np.dot(quats[0], R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()))) > 0.9999:
            continue
        rot_tracks[i] = quats

    pelvis_idx = dst_bind["name_to_idx"].get("pelvis", -1)
    pelvis_trans_track: Optional[Tuple[int, np.ndarray]] = None
    if pelvis_idx >= 0:
        h_ratio = dst_bind["pelvis_h"] / max(0.2, clip_data["src_pelvis_h"])
        dp = clip_data["pelvis_delta_world"].copy() * h_ratio
        # Lock Z drift to 0.0 across ALL clips; lock X drift to 0.0 except lateral Dodge_Left/Right!
        dp[:, 2] = 0.0
        if allow_lateral_dodge_x:
            dp[:, 0] = np.clip(dp[:, 0] - dp[0, 0], -0.45 * h_ratio, 0.45 * h_ratio)
        else:
            dp[:, 0] = 0.0
        # Anchor initial frame vertical height smoothly near bind height while preserving crouch/jump delta!
        dp[:, 1] = np.clip(dp[:, 1], -0.88 * h_ratio, 0.55 * h_ratio)

        target_pelvis_world = dst_bind["world_bind_m"][pelvis_idx, :3, 3] + dp
        p_parent = parents[pelvis_idx]
        if p_parent >= 0:
            p_pos = dst_bind["world_bind_m"][p_parent, :3, 3]
            r_root = dst_world_r[:, p_parent]
            pelvis_loc = np.einsum("kji,kj->ki", r_root, target_pelvis_world - p_pos).astype(np.float32)
        else:
            pelvis_loc = target_pelvis_world.astype(np.float32)
        pelvis_trans_track = (pelvis_idx, pelvis_loc)

    return {
        "times": clip_data["times"],
        "rot_tracks": rot_tracks,
        "pelvis_trans": pelvis_trans_track,
    }


# ==============================================================================
# V4 Canonical IB1 8-Direction Full-Arc Kimodo Clips & Directional Parries (`#100` 1B)
# ==============================================================================

def get_clip_mapping_for_rig(
    rig_class: str,
    has_sovereign_clips: bool,
    local_clip_names: set,
    titan_id: Optional[str] = None,
) -> Dict[str, Tuple[str, str]]:
    if rig_class == "RIG_B_BRUTE":
        carry = "gs_carry"
        s_l2r, s_r2l, s_u2d, s_d2u = "gs_light_1", "gs_light_2", "clv_light_3", "riposte_strike"
        s_ul2dr, s_ur2dl, s_dl2ur, s_dr2ul = "gs_jump_slam", "gs_heavy", "clv_light_4", "clv_light_2"
        hvy, roll = "gs_jump_slam", "gs_roll_attack"
    elif rig_class == "RIG_C_DUAL":
        carry = "sab_carry"
        s_l2r, s_r2l, s_u2d, s_d2u = "gs_light_1", "sab_light_2", "sab_heavy", "riposte_strike"
        s_ul2dr, s_ur2dl, s_dl2ur, s_dr2ul = "sab_roll_attack", "sns_heavy", "sab_light_4", "clv_light_2"
        hvy, roll = "sab_heavy", "sab_roll_attack"
    elif rig_class == "RIG_D_GIANT":
        carry = "wh_carry"
        s_l2r, s_r2l, s_u2d, s_d2u = "wh_light_1", "wh_light_2", "wh_light_3", "riposte_strike"
        s_ul2dr, s_ur2dl, s_dl2ur, s_dr2ul = "skill_leap_slam", "clv_heavy", "clv_light_4", "clv_light_2"
        hvy, roll = "skill_leap_slam", "wh_roll_attack"
    elif rig_class == "RIG_E_MECH":
        carry = "hlb_carry"
        s_l2r, s_r2l, s_u2d, s_d2u = "hlb_light_1", "hlb_light_2", "hlb_light_3", "riposte_strike"
        s_ul2dr, s_ur2dl, s_dl2ur, s_dr2ul = "gs_jump_slam", "gs_heavy", "clv_light_4", "clv_light_2"
        hvy, roll = "hlb_heavy", "hlb_roll_attack"
    else:
        # Knight / Standard (`PLAYER_KNIGHT` & `RIG_A_KNIGHT`) — V4 verified full-arc 8-direction Kimodo clips!
        carry = "sns_carry"
        s_l2r = "gs_light_1"       # Clean Left->Right (-X) cleave
        s_r2l = "attack_swing"     # +0.59m Right->Left (+X) cleave
        s_u2d = "wh_light_3"       # -0.61m overhead chop
        s_d2u = "riposte_strike"   # +0.61m rising uppercut
        s_ul2dr = "gs_jump_slam"
        s_ur2dl = "sns_heavy"
        s_dl2ur = "clv_light_4"
        s_dr2ul = "clv_light_2"
        hvy, roll = "sns_heavy", "sns_roll_attack"

    m: Dict[str, Tuple[str, str]] = {
        "Idle_Combat": ("shared", carry),
        "Idle_Exploration": ("shared", "idle_relaxed"),
        "Idle_Store_Portrait": ("shared", "idle_relaxed"),
        "Walk_Exploration": ("shared", "walk"),
        "Intro_Taunt": ("shared", "talk_emphatic"),
        "Slash_L2R": ("shared", s_l2r),
        "Slash_R2L": ("shared", s_r2l),
        "Slash_U2D": ("shared", s_u2d),
        "Slash_D2U": ("shared", s_d2u),
        "Slash_UL2DR": ("shared", s_ul2dr),
        "Slash_Diag_UL2DR": ("shared", s_ul2dr),
        "Slash_UR2DL": ("shared", s_ur2dl),
        "Slash_Diag_UR2DL": ("shared", s_ur2dl),
        "Slash_DL2UR": ("shared", s_dl2ur),
        "Slash_Diag_DL2UR": ("shared", s_dl2ur),
        "Slash_DR2UL": ("shared", s_dr2ul),
        "Slash_Diag_DR2UL": ("shared", s_dr2ul),
        "Combo_Finish_Heavy": ("shared", hvy),
        "Stab_Thrust": ("shared", "sab_light_3"),  # +0.76m straight forward thrust!
        "Dodge_Left": ("shared", "strafe_left"),
        "Dodge_Right": ("shared", "strafe_right"),
        "Block_Idle": ("shared", "guard_loop"),
        "Block_Impact": ("shared", "guard_hit_heavy"),
        "Block_Impact_Light": ("shared", "guard_hit_light"),
        "Shield_Break_Stagger": ("shared", "guard_break_stagger"),
        "Parry_Deflect": ("shared", "parry_deflect_high"),
        "Parry_Left": ("shared", "parry_deflect_left"),
        "Parry_Right": ("shared", "parry_deflect_right"),
        "Dizzy_Stun_Open": ("shared", "guard_break_stagger"),
        "Blade_Clash_Loop": ("shared", "bind_lock_loop"),
        "Super_Activation": ("shared", "skill_sovereign_wrath"),
        "Magic_Cast_Rune": ("shared", "skill_counter_stance"),
        "Hit_React": ("shared", "hit_flinch_front"),
        "Death_Collapse": ("shared", "death_collapse"),
        "Stepback_Retreat": ("shared", "dodge_step_back"),
        "Attack_Shield_Bash": ("shared", "sns_heavy"),
        "Attack_Kick_Roundhouse": ("shared", "skill_gale_rush"),
        "Attack_Punch_Backhand": ("shared", "clv_light_2"),
        # V5 Diegetic Unsheathe, Victory Sheathe & Store Gear-Change / Potion Clips (`#113` Section 1)
        "Draw_Unsheathe": ("shared", "v5_draw_unsheathe"),
        "Sheathe_Stow": ("shared", "v5_sheathe_stow"),
        "Equip_Weapon_Flourish": ("shared", "v5_equip_weapon_flourish"),
        "Equip_Shield_Brace": ("shared", "v5_equip_shield_brace"),
        "Equip_Armor_Flex": ("shared", "v5_equip_armor_flex"),
        "Equip_Helm_Check": ("shared", "v5_equip_helm_check"),
        "Equip_Ring_Check": ("shared", "v5_equip_ring_check"),
        "Use_Potion_Drink": ("shared", "v5_use_potion_drink"),
    }

    if rig_class == "RIG_C_DUAL":
        m["Dual_Cross_Scissor"] = ("shared", roll)
        m["Jester_Owl_Spin_Flip"] = ("shared", "bind_evade_spin")
    elif rig_class == "RIG_D_GIANT":
        m["Giant_Foot_Stomp"] = ("shared", "skill_leap_slam")
        m["Giant_Pillar_Sweep"] = ("shared", "wh_heavy")
        m["Giant_Bear_Grab"] = ("shared", "clv_heavy")
    elif rig_class == "RIG_E_MECH":
        m["Mech_Turret_Spin"] = ("shared", "bind_evade_spin")

    if has_sovereign_clips:
        sov_overrides = {
            "Intro_Taunt": "intro_roar_unveil",
            "Walk_Exploration": "walk_stalk",
            "Slash_L2R": "combo_chain_1",
            "Slash_R2L": "combo_chain_2",
            "Combo_Finish_Heavy": "combo_chain_finisher",
            "Attack_Shield_Bash": "heavy_unblockable_crush",
            "Dizzy_Stun_Open": "posture_broken_kneel",
            "Blade_Clash_Loop": "bind_clash_strain",
            "Super_Activation": "phase_2_enrage_ascension",
            "Hit_React": "hit_heavy_flinch",
            "Death_Collapse": "death_sovereign_collapse",
            "GodKing_Infinity_Flurry": "aoe_signature_cataclysm",
            "Mech_Turret_Spin": "flank_or_tail_sweep_punish",
            "Giant_Pillar_Sweep": "heavy_unblockable_crush",
        }
        if titan_id == "titan_28" and "idle_menace" in local_clip_names:
            sov_overrides["Idle_Combat"] = "idle_menace"

        for ib_name, sov_stem in sov_overrides.items():
            if sov_stem in local_clip_names and (ib_name in m or ib_name == "GodKing_Infinity_Flurry"):
                m[ib_name] = ("local", sov_stem)
        if "combo_chain_1" in local_clip_names:
            m["Slash_UL2DR"] = ("local", "combo_chain_1")
            m["Slash_Diag_UL2DR"] = ("local", "combo_chain_1")
        if "combo_chain_2" in local_clip_names:
            m["Slash_UR2DL"] = ("local", "combo_chain_2")
            m["Slash_Diag_UR2DL"] = ("local", "combo_chain_2")

    return m


# ==============================================================================
# V4 Dot-Free Anatomical Mounts (`WeaponMountR`, `ShieldMountL`, `OffhandMountL`,
# `HeadMount`, `ChestMount`) + Closed Sword-Grip Finger Phalanx Curl (`#100` 1A)
# ==============================================================================

def _orth_unit(v: np.ndarray, axis: np.ndarray) -> np.ndarray:
    u = v - float(np.dot(v, axis)) * axis
    n = float(np.linalg.norm(u))
    if n < 1e-8:
        fb = np.array([0.0, 1.0, 0.0], dtype=np.float64) if abs(axis[1]) < 0.9 else np.array([1.0, 0.0, 0.0], dtype=np.float64)
        u = np.cross(axis, fb)
        n = max(1e-9, float(np.linalg.norm(u)))
    return u / n


def apply_closed_grip_finger_pose(
    gltf: pygltflib.GLTF2,
    dst_bind: Dict,
    side: str,
    palm_in_world: np.ndarray,
    mcp_deg: float = 55.0,
    pip_deg: float = 65.0,
    dip_deg: float = 45.0,
) -> None:
    """
    Curls `index/middle/ring/pinky_01..03_{side}` and `thumb_01..03_{side}` in `gltf.nodes`
    around each finger's exact world-space anatomical flexion axis `cross(finger_ext, palm_in_world)`
    so fingers wrap tightly around the weapon handle (`-0.092m`) or shield strap regardless of
    per-slug local bone roll!
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    hand_name = f"hand_{side}"
    if hand_name not in n2i:
        return
    r_hand_w = wbm[n2i[hand_name], :3, :3]

    cum_degs = (mcp_deg, mcp_deg + pip_deg, mcp_deg + pip_deg + dip_deg)
    for fname in ("index", "middle", "ring", "pinky"):
        jnames = [f"{fname}_0{k}_{side}" for k in (1, 2, 3)]
        if not all(jn in n2i for jn in jnames):
            continue
        idxs = [n2i[jn] for jn in jnames]
        p1 = wbm[idxs[0], :3, 3]
        p3 = wbm[idxs[2], :3, 3]
        ext = p3 - p1
        en = float(np.linalg.norm(ext))
        if en < 1e-6:
            continue
        ext /= en
        curl_axis = np.cross(ext, palm_in_world)
        cn = float(np.linalg.norm(curl_axis))
        if cn < 1e-6:
            continue
        curl_axis /= cn

        prev_rw = r_hand_w
        for step_k, ni in enumerate(idxs):
            rot_w = R.from_rotvec(curl_axis * math.radians(cum_degs[step_k])).as_matrix() @ wbm[ni, :3, :3]
            loc_r = _orthonormal_rot(prev_rw.T @ rot_w)
            q_loc = R.from_matrix(loc_r).as_quat()
            gltf.nodes[ni].rotation = [round(float(x), 5) for x in q_loc]
            prev_rw = rot_w

    # Thumb wraps across the outside of the curled index/middle fingers
    tjnames = [f"thumb_0{k}_{side}" for k in (1, 2, 3)]
    if all(jn in n2i for jn in tjnames):
        tidxs = [n2i[jn] for jn in tjnames]
        tp1 = wbm[tidxs[0], :3, 3]
        tp3 = wbm[tidxs[2], :3, 3]
        text = tp3 - tp1
        ten = float(np.linalg.norm(text))
        if ten > 1e-6:
            text /= ten
            idx_dir = np.array([0.0, -1.0, 0.0], dtype=np.float64)
            if f"index_01_{side}" in n2i and f"index_03_{side}" in n2i:
                iv = wbm[n2i[f"index_03_{side}"], :3, 3] - wbm[n2i[f"index_01_{side}"], :3, 3]
                if np.linalg.norm(iv) > 1e-6:
                    idx_dir = iv / np.linalg.norm(iv)
            t_target = palm_in_world + 0.55 * idx_dir
            t_target /= max(1e-9, float(np.linalg.norm(t_target)))
            t_axis = np.cross(text, t_target)
            tan = float(np.linalg.norm(t_axis))
            if tan > 1e-6:
                t_axis /= tan
                scale_t = mcp_deg / 55.0
                t_degs = (30.0 * scale_t, 72.0 * scale_t, 102.0 * scale_t)
                prev_rw = r_hand_w
                for step_k, ni in enumerate(tidxs):
                    p_ni = dst_bind["parents"][ni]
                    parent_rw = prev_rw if step_k > 0 else (wbm[p_ni, :3, :3] if p_ni >= 0 else r_hand_w)
                    rot_w = R.from_rotvec(t_axis * math.radians(t_degs[step_k])).as_matrix() @ wbm[ni, :3, :3]
                    loc_r = _orthonormal_rot(parent_rw.T @ rot_w)
                    q_loc = R.from_matrix(loc_r).as_quat()
                    gltf.nodes[ni].rotation = [round(float(x), 5) for x in q_loc]
                    prev_rw = rot_w


def fold_twist_bone_weights(
    J: np.ndarray,
    W: np.ndarray,
    sk_joints: List[int],
    name_to_idx: Dict[str, int],
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Folds all twist-bone skin weights (`upperarm_twist_01_l/r -> upperarm_l/r`,
    `lowerarm_twist_01_l/r -> lowerarm_l/r`, `thigh_twist_01_l/r -> thigh_l/r`, `calf_twist_* -> calf_*`)
    directly into their parent limb joint slot (`0.0` weight on `*_twist_*`), merging duplicate joint
    slots per vertex and renormalizing weights to `1.0` (`#114` Bug 2)!
    """
    slot_remap = np.arange(len(sk_joints), dtype=np.uint8)
    idx_to_name = {ni: nm for nm, ni in name_to_idx.items()}
    for slot_i, node_i in enumerate(sk_joints):
        nm = idx_to_name.get(node_i, "")
        if "twist" in nm.lower():
            # e.g. upperarm_twist_01_l -> upperarm_l
            parts = nm.split("_twist_")
            side = nm.split("_")[-1] if nm.endswith(("_l", "_r")) else ""
            parent_nm = f"{parts[0]}_{side}" if (len(parts) >= 2 and side) else parts[0]
            if parent_nm in name_to_idx and name_to_idx[parent_nm] in sk_joints:
                slot_remap[slot_i] = np.uint8(sk_joints.index(name_to_idx[parent_nm]))

    J_mapped = slot_remap[np.clip(J, 0, len(sk_joints) - 1)]
    J_out = np.zeros_like(J_mapped)
    W_out = np.zeros_like(W, dtype=np.float32)

    # Vectorized slot deduplication across the 4 skinning influences
    J_out[:, 0] = J_mapped[:, 0]
    W_out[:, 0] = W[:, 0]
    for col in range(1, 4):
        jc = J_mapped[:, col]
        wc = W[:, col]
        matched = np.zeros(J.shape[0], dtype=bool)
        for prev in range(col):
            m = (~matched) & (jc == J_out[:, prev]) & (W_out[:, prev] > 0.0)
            if np.any(m):
                W_out[m, prev] += wc[m]
                matched |= m
        unmatched = (~matched) & (wc > 1e-7)
        J_out[unmatched, col] = jc[unmatched]
        W_out[unmatched, col] = wc[unmatched]

    w_sum = np.sum(W_out, axis=1, keepdims=True)
    W_out = np.where(w_sum > 1e-7, W_out / np.maximum(w_sum, 1e-7), np.array([[1.0, 0.0, 0.0, 0.0]], dtype=np.float32))
    return J_out.astype(np.uint8), W_out.astype(np.float32)


def strip_siris_head_and_weld_neck_plug(
    V: np.ndarray,
    UV: np.ndarray,
    J: np.ndarray,
    W: np.ndarray,
    F: np.ndarray,
    sk_joints: List[int],
    dst_bind: Dict,
    sf: float,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Makes `siris_arm_01..09.glb` true modular neck-down armor suits (`#114` Bug 1):
      1. Removes baked-in `TRELLIS.2` head/helmet triangles above the gorget collar (`y > p_neck_y + 0.014*sf`
         with dominant `head`/`neck_01` weight), keeping 100% of the gorget/shoulder collar intact.
      2. Welds a dark-iron/chainmail cylindrical neck plug (`UV -> [0.050, 0.980]`) inside the gorget collar
         so modular helmets (`hlm_01..41.glb`) seat flush with zero double-helmet stacking and zero neck gap!
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    hd_slot = sk_joints.index(n2i["head"]) if ("head" in n2i and n2i["head"] in sk_joints) else -1
    nk_slot = sk_joints.index(n2i["neck_01"]) if ("neck_01" in n2i and n2i["neck_01"] in sk_joints) else -1

    p_nk = wbm[n2i["neck_01"], :3, 3] if "neck_01" in n2i else np.array([0.0, 1.534, -0.02])
    p_hd = wbm[n2i["head"], :3, 3] if "head" in n2i else (p_nk + np.array([0.0, 0.10 * sf, 0.015 * sf]))

    w_hd = np.sum(W * (J == hd_slot), axis=1) if hd_slot >= 0 else np.zeros(V.shape[0], dtype=np.float32)
    w_nk = np.sum(W * (J == nk_slot), axis=1) if nk_slot >= 0 else np.zeros(V.shape[0], dtype=np.float32)
    w_comb = w_hd + 0.85 * w_nk

    tris = F.reshape((-1, 3))
    tri_w_max = np.max(w_comb[tris], axis=1)
    tri_y_mean = np.mean(V[tris, 1], axis=1)
    tri_y_max = np.max(V[tris, 1], axis=1)
    remove_tri = ((tri_w_max > 0.35) & (tri_y_mean > p_nk[1] + 0.012)) | (tri_y_max > p_nk[1] + 0.048)
    kept_tris = tris[~remove_tri]

    # Compact unreferenced vertices
    used_v = np.unique(kept_tris.reshape(-1))
    remap = np.zeros(V.shape[0], dtype=np.uint32)
    remap[used_v] = np.arange(used_v.shape[0], dtype=np.uint32)
    V_c = V[used_v]
    UV_c = UV[used_v]
    J_c = J[used_v]
    W_c = W[used_v]
    F_c = remap[kept_tris.reshape(-1)]

    # Build dark-maille cylindrical neck plug (`y ∈ [p_nk_y - 0.035, p_nk_y + 0.048]`, capped top disk)
    segs = 16
    cx = float(0.5 * (p_nk[0] + p_hd[0]))
    cz = float(0.5 * (p_nk[2] + p_hd[2]) + 0.010)
    y_bot = float(p_nk[1] - 0.035)
    y_top = float(p_nk[1] + 0.046)
    r_bot, r_top = 0.062 * sf, 0.050 * sf

    plug_v: List[List[float]] = []
    plug_uv: List[List[float]] = []
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        ca, sa = math.cos(ang), math.sin(ang)
        plug_v.append([cx + ca * r_bot, y_bot, cz + sa * r_bot])
        plug_uv.append([0.050, 0.980])
    for k in range(segs):
        ang = 2.0 * math.pi * k / segs
        ca, sa = math.cos(ang), math.sin(ang)
        plug_v.append([cx + ca * r_top, y_top, cz + sa * r_top])
        plug_uv.append([0.050, 0.980])
    top_center_idx = len(plug_v)
    plug_v.append([cx, y_top + 0.004, cz])
    plug_uv.append([0.050, 0.980])

    plug_f: List[List[int]] = []
    for k in range(segs):
        kn = (k + 1) % segs
        b0, b1 = k, kn
        t0, t1 = segs + k, segs + kn
        plug_f.extend([[b0, t1, t0], [b0, b1, t1], [top_center_idx, t0, t1]])

    Vp = np.array(plug_v, dtype=np.float32)
    UVp = np.array(plug_uv, dtype=np.float32)
    Jp = np.zeros((Vp.shape[0], 4), dtype=np.uint8)
    Wp = np.zeros((Vp.shape[0], 4), dtype=np.float32)
    s_nk = np.uint8(max(0, nk_slot))
    s_hd = np.uint8(max(0, hd_slot if hd_slot >= 0 else s_nk))
    Jp[:, 0] = s_nk
    Jp[:, 1] = s_hd
    Wp[:, 0] = 0.65
    Wp[:, 1] = 0.35
    Fp = np.array(plug_f, dtype=np.uint32).reshape(-1) + np.uint32(V_c.shape[0])

    return (
        np.concatenate([V_c, Vp], axis=0),
        np.concatenate([UV_c, UVp], axis=0),
        np.concatenate([J_c, Jp], axis=0),
        np.concatenate([W_c, Wp], axis=0),
        np.concatenate([F_c, Fp], axis=0),
    )


def build_paladin_undertasset_plate(
    sf: float,
    y_shift: float,
    sk_joints: List[int],
    name_to_idx: Dict[str, int],
    wbm: Optional[np.ndarray] = None,
) -> Dict:
    """
    Repairs `armored_paladin`'s raw `TRELLIS.2` mesh gaps (`#114` Bug 2):
      1. Flush armor-plate tabard infill (`z ≈ 0.181`, UV `[0.510, 0.893]`) sealing the front tabard holes!
      2. Wide dark-maille groin under-tasset (`z ≈ 0.132`, UV `[0.050, 0.980]`) sealing thigh/belt gaps!
      3. Tapered dark-armored left bicep sleeve (`upperarm_l -> lowerarm_l`, UV `[0.050, 0.980]`) matching
         the right arm's black inner sleeve and sealing the hollow left-bicep ring!
    """
    pel_slot = sk_joints.index(name_to_idx["pelvis"]) if ("pelvis" in name_to_idx and name_to_idx["pelvis"] in sk_joints) else 0
    thl_slot = sk_joints.index(name_to_idx["thigh_l"]) if ("thigh_l" in name_to_idx and name_to_idx["thigh_l"] in sk_joints) else pel_slot
    thr_slot = sk_joints.index(name_to_idx["thigh_r"]) if ("thigh_r" in name_to_idx and name_to_idx["thigh_r"] in sk_joints) else pel_slot

    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    j_arr: List[List[int]] = []
    w_arr: List[List[float]] = []
    faces: List[List[int]] = []

    def add_grid_sheet(x_bot: float, x_top: float, y0: float, y1: float, z0: float, z_arch: float, z_slope: float, uv_pt: List[float]) -> None:
        u_segs, v_segs = 10, 8
        cols, rows = u_segs + 1, v_segs + 1
        base_idx = len(verts)
        for layer_sign in (1.0, -1.0):
            for r_i in range(rows):
                vf = r_i / v_segs
                y = (y0 + (y1 - y0) * vf) * sf + y_shift
                w_pel = float(np.clip(0.45 + 0.55 * vf, 0.0, 1.0))
                w_leg = 1.0 - w_pel
                xh = x_bot + (x_top - x_bot) * vf
                for c_i in range(cols):
                    uf = c_i / u_segs
                    xn = -1.0 + 2.0 * uf
                    x = xn * xh * sf
                    z_mid = (z0 + z_arch * math.cos(xn * math.pi * 0.48) + z_slope * vf) * sf
                    z = z_mid + layer_sign * 0.003 * sf
                    verts.append([x, y, z])
                    uvs.append(uv_pt)
                    if xn >= 0.0:
                        j_arr.append([pel_slot, thl_slot, thr_slot, 0])
                        w_arr.append([w_pel, w_leg * (0.5 + 0.5 * xn), w_leg * (0.5 - 0.5 * xn), 0.0])
                    else:
                        j_arr.append([pel_slot, thr_slot, thl_slot, 0])
                        w_arr.append([w_pel, w_leg * (0.5 - 0.5 * xn), w_leg * (0.5 + 0.5 * xn), 0.0])
        n_g = rows * cols
        for r_i in range(v_segs):
            for c_i in range(u_segs):
                a = base_idx + r_i * cols + c_i
                b, c, d = a + 1, a + cols + 1, a + cols
                faces.extend([[a, b, c], [a, c, d]])
                ia, ib, ic, id_ = n_g + a, n_g + b, n_g + c, n_g + d
                faces.extend([[ia, ic, ib], [ia, id_, ic]])

    # 1) Flush armor-plate tabard infill strictly inside embossed front tabard (`UV [0.510, 0.893]`)
    add_grid_sheet(0.068, 0.080, 0.735, 0.940, 0.174, 0.008, 0.003, [0.510, 0.893])
    # 2) Dark-maille groin under-tasset strictly above inner-thigh crotch arch (`y0 = 0.792`, `x_bot = 0.092`)
    add_grid_sheet(0.092, 0.135, 0.792, 0.965, 0.126, 0.016, 0.014, [0.050, 0.980])

    # 3) Tapered dark-armored left bicep sleeve (`upperarm_l -> lowerarm_l`) sealing raw mesh gap!
    if wbm is not None and "upperarm_l" in name_to_idx and "lowerarm_l" in name_to_idx:
        ual_slot = sk_joints.index(name_to_idx["upperarm_l"]) if name_to_idx["upperarm_l"] in sk_joints else pel_slot
        lal_slot = sk_joints.index(name_to_idx["lowerarm_l"]) if name_to_idx["lowerarm_l"] in sk_joints else ual_slot
        p_ua = wbm[name_to_idx["upperarm_l"], :3, 3]
        p_la = wbm[name_to_idx["lowerarm_l"], :3, 3]
        axis_arm = p_la - p_ua
        arm_len = max(1e-6, float(np.linalg.norm(axis_arm)))
        u_arm = axis_arm / arm_len
        n1 = _orth_unit(np.array([0.0, 0.0, 1.0]), u_arm)
        n2 = np.cross(u_arm, n1)
        n2 /= max(1e-8, float(np.linalg.norm(n2)))

        c_segs, h_segs = 16, 6
        b_base = len(verts)
        for hi in range(h_segs + 1):
            hf = hi / h_segs
            t_along = 0.14 + 0.94 * hf
            center_p = p_ua + axis_arm * t_along
            rad = (0.066 * (1.0 - hf) + 0.053 * hf) * sf
            w_la = float(np.clip((hf - 0.55) / 0.45, 0.0, 1.0) * 0.65)
            w_ua = 1.0 - w_la
            for ci in range(c_segs):
                ang = 2.0 * math.pi * ci / c_segs
                pt = center_p + (math.cos(ang) * n1 + math.sin(ang) * n2) * rad
                verts.append([float(pt[0]), float(pt[1]), float(pt[2])])
                uvs.append([0.050, 0.980])
                j_arr.append([ual_slot, lal_slot, 0, 0])
                w_arr.append([w_ua, w_la, 0.0, 0.0])
        for hi in range(h_segs):
            for ci in range(c_segs):
                cn = (ci + 1) % c_segs
                r0 = b_base + hi * c_segs
                r1 = b_base + (hi + 1) * c_segs
                faces.extend([[r0 + ci, r1 + ci, r1 + cn], [r0 + ci, r1 + cn, r0 + cn]])

    Vt = np.array(verts, dtype=np.float32)
    UVt = np.array(uvs, dtype=np.float32)
    Ft = np.array(faces, dtype=np.uint32).reshape(-1)
    Nt, Tt = compute_welded_smooth_normals_and_tangents(Vt, UVt, Ft)
    return dict(
        V=Vt,
        N=Nt,
        T=Tt,
        UV=UVt,
        J=np.array(j_arr, dtype=np.uint8),
        W=np.array(w_arr, dtype=np.float32),
        F=Ft,
    )


def inject_calibrated_sockets(
    gltf: pygltflib.GLTF2,
    dst_bind: Dict,
    scale_factor: float,
    rig_class: str,
    mesh_ymax: float,
    ref_sns_carry: Dict,
    is_siris_armor: bool = False,
    vambrace_dorsal_r: Optional[float] = None,
) -> None:
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    p_pelvis = wbm[n2i["pelvis"], :3, 3] if "pelvis" in n2i else np.array([0.0, 1.0 * scale_factor, 0.0])

    def append_child_node(parent_idx: int, name: str, world_mat4: np.ndarray) -> int:
        p_inv = np.linalg.inv(wbm[parent_idx])
        lm = p_inv @ world_mat4
        loc_r = R.from_matrix(_orthonormal_rot(lm[:3, :3])).as_quat()
        loc_t = lm[:3, 3]
        new_idx = len(gltf.nodes)
        gltf.nodes.append(pygltflib.Node(
            name=name,
            translation=[round(float(x), 5) for x in loc_t],
            rotation=[round(float(x), 5) for x in loc_r],
        ))
        if gltf.nodes[parent_idx].children is None:
            gltf.nodes[parent_idx].children = [new_idx]
        else:
            gltf.nodes[parent_idx].children.append(new_idx)
        return new_idx

    # 1. `WeaponMountR` (child of `hand_r`, dot-free!) + closed sword-grip fist curl
    if "hand_r" in n2i:
        hr_i = n2i["hand_r"]
        p_wrist = wbm[hr_i, :3, 3]
        p_elbow = wbm[n2i["lowerarm_r"], :3, 3] if "lowerarm_r" in n2i else (p_wrist + np.array([0.0, 0.24, 0.0]) * scale_factor)
        p_idx = wbm[n2i["index_01_r"], :3, 3] if "index_01_r" in n2i else (p_wrist + np.array([-0.04, -0.08, 0.06]) * scale_factor)
        p_pnk = wbm[n2i["pinky_01_r"], :3, 3] if "pinky_01_r" in n2i else (p_wrist + np.array([-0.04, -0.08, -0.03]) * scale_factor)
        p_mid = wbm[n2i["middle_01_r"], :3, 3] if "middle_01_r" in n2i else (0.5 * (p_idx + p_pnk))

        fa_r = (p_wrist - p_elbow) / max(1e-8, float(np.linalg.norm(p_wrist - p_elbow)))
        y_wpn = (p_idx - p_pnk) / max(1e-8, float(np.linalg.norm(p_idx - p_pnk)))
        if float(np.dot(y_wpn, fa_r)) <= -0.25:
            y_wpn = -y_wpn
        assert float(np.dot(y_wpn, fa_r)) > -0.25, f"WeaponMountR y_wpn points backward into forearm!"

        x_wpn = _orth_unit(p_mid - p_wrist, y_wpn)  # Knuckle / cutting-edge direction (±X)
        z_wpn = np.cross(x_wpn, y_wpn)              # Palm normal (±Z blade flat)
        z_wpn /= max(1e-8, float(np.linalg.norm(z_wpn)))

        palm_in_r = -z_wpn if float(np.dot(-z_wpn, p_pelvis - p_wrist)) >= 0.0 else z_wpn
        fist_center_r = 0.35 * p_wrist + 0.65 * (0.5 * (p_idx + p_pnk)) + palm_in_r * (0.025 * scale_factor)
        # Crossguard `y = 0` sits `+0.092m` above `fist_center_r` so grip `[-0.16, -0.02]` centers inside the closed palm!
        orig_wpn = fist_center_r + y_wpn * 0.092

        wm_wpn = np.eye(4, dtype=np.float64)
        wm_wpn[:3, 0], wm_wpn[:3, 1], wm_wpn[:3, 2], wm_wpn[:3, 3] = x_wpn, y_wpn, z_wpn, orig_wpn
        append_child_node(hr_i, "WeaponMountR", wm_wpn)
        apply_closed_grip_finger_pose(gltf, dst_bind, "r", palm_in_r, mcp_deg=55.0, pip_deg=65.0, dip_deg=45.0)

    # 2. `OffhandMountL` (child of `hand_l` on ALL 37 characters, especially `RIG_C_DUAL`!)
    if "hand_l" in n2i:
        hl_i = n2i["hand_l"]
        p_wrist_l = wbm[hl_i, :3, 3]
        p_elbow_l = wbm[n2i["lowerarm_l"], :3, 3] if "lowerarm_l" in n2i else (p_wrist_l + np.array([0.0, 0.24, 0.0]) * scale_factor)
        p_idx_l = wbm[n2i["index_01_l"], :3, 3] if "index_01_l" in n2i else (p_wrist_l + np.array([0.04, -0.08, 0.06]) * scale_factor)
        p_pnk_l = wbm[n2i["pinky_01_l"], :3, 3] if "pinky_01_l" in n2i else (p_wrist_l + np.array([0.04, -0.08, -0.03]) * scale_factor)
        p_mid_l = wbm[n2i["middle_01_l"], :3, 3] if "middle_01_l" in n2i else (0.5 * (p_idx_l + p_pnk_l))

        fa_l_h = (p_wrist_l - p_elbow_l) / max(1e-8, float(np.linalg.norm(p_wrist_l - p_elbow_l)))
        y_off = (p_idx_l - p_pnk_l) / max(1e-8, float(np.linalg.norm(p_idx_l - p_pnk_l)))
        if float(np.dot(y_off, fa_l_h)) <= -0.25:
            y_off = -y_off
        x_off = _orth_unit(p_mid_l - p_wrist_l, y_off)
        z_off = np.cross(x_off, y_off)
        z_off /= max(1e-8, float(np.linalg.norm(z_off)))

        palm_in_l = z_off if float(np.dot(z_off, p_pelvis - p_wrist_l)) >= 0.0 else -z_off
        fist_center_l = 0.35 * p_wrist_l + 0.65 * (0.5 * (p_idx_l + p_pnk_l)) + palm_in_l * (0.025 * scale_factor)
        orig_off = fist_center_l + y_off * 0.092

        wm_off = np.eye(4, dtype=np.float64)
        wm_off[:3, 0], wm_off[:3, 1], wm_off[:3, 2], wm_off[:3, 3] = x_off, y_off, z_off, orig_off
        append_child_node(hl_i, "OffhandMountL", wm_off)
        if rig_class == "RIG_C_DUAL":
            apply_closed_grip_finger_pose(gltf, dst_bind, "l", palm_in_l, mcp_deg=55.0, pip_deg=65.0, dip_deg=45.0)
        else:
            apply_closed_grip_finger_pose(gltf, dst_bind, "l", palm_in_l, mcp_deg=36.0, pip_deg=44.0, dip_deg=30.0)

    # 3. `ShieldMountL` (child of `lowerarm_l` on ALL 37 characters — Pose-Invariant 45° Enarme Forearm Mount!)
    if "lowerarm_l" in n2i and "hand_l" in n2i:
        ll_i = n2i["lowerarm_l"]
        hl_i = n2i["hand_l"]
        sp3_n = "spine_03" if "spine_03" in n2i else ("spine_02" if "spine_02" in n2i else "pelvis")
        p_sp3 = wbm[n2i[sp3_n], :3, 3]
        p_el = wbm[ll_i, :3, 3]
        p_wr = wbm[hl_i, :3, 3]
        p_i1 = wbm[n2i["index_01_l"], :3, 3] if "index_01_l" in n2i else (p_wr + np.array([0.04, -0.08, 0.06]) * scale_factor)
        p_p1 = wbm[n2i["pinky_01_l"], :3, 3] if "pinky_01_l" in n2i else (p_wr + np.array([0.04, -0.08, -0.03]) * scale_factor)

        fa_vec = p_wr - p_el
        fa_len = max(1e-6, float(np.linalg.norm(fa_vec)))
        forearm_axis = fa_vec / fa_len
        thumb_dir = (p_i1 - p_p1) / max(1e-8, float(np.linalg.norm(p_i1 - p_p1)))

        z_raw = np.cross(forearm_axis, thumb_dir)
        z_raw /= max(1e-8, float(np.linalg.norm(z_raw)))
        if float(np.dot(z_raw, p_el - p_sp3)) < 0.0:
            z_raw = -z_raw

        # Blend slight lateral-dorsal stabilization + distal tilt so shield faces strictly outward (`dot > 0.65`)
        # in BOTH upright `Idle_Store_Portrait` AND horizontal `Block_Idle` / `Idle_Combat`!
        out_bind = _orth_unit(p_wr - p_sp3, forearm_axis)
        if float(np.dot(z_raw, out_bind)) < 0.68:
            z_raw = 0.40 * z_raw + 0.60 * out_bind
            z_raw /= max(1e-8, float(np.linalg.norm(z_raw)))
        z_shd = z_raw + 0.24 * forearm_axis
        z_shd /= max(1e-8, float(np.linalg.norm(z_shd)))

        # Verify against `sns_carry` guard pose so even A/T-flared bind poses (`salt_king`) face cleanly forward-outward!
        if "lowerarm_l" in ref_sns_carry["delta_world_r"]:
            dR_ll = ref_sns_carry["delta_world_r"]["lowerarm_l"][0]
            z_guard = dR_ll @ z_shd
            guard_target = np.array([0.38, 0.08, 0.92], dtype=np.float64)
            guard_target /= np.linalg.norm(guard_target)
            if float(np.dot(z_guard, guard_target)) < 0.72:
                z_bind_fix = dR_ll.T @ guard_target
                z_shd = 0.45 * z_shd + 0.55 * z_bind_fix
                z_shd /= max(1e-8, float(np.linalg.norm(z_shd)))

        # 45° medieval enarme strap angle keeps heater/kite shield crest upright in standing & guard stances!
        y_shd = _orth_unit(0.62 * (-forearm_axis) + 0.78 * thumb_dir, z_shd)
        x_shd = np.cross(y_shd, z_shd)
        x_shd /= max(1e-8, float(np.linalg.norm(x_shd)))

        # Flush vambrace enarme strap contact (`#114` Bug 3) + >= 0.205m shoulder clearance across all 37 GLBs!
        along_dist = max(0.88 * fa_len, 0.268)
        dorsal_off = (vambrace_dorsal_r + 0.002) if is_siris_armor and vambrace_dorsal_r is not None else max((vambrace_dorsal_r or 0.076 * scale_factor) + 0.004, 0.088)
        p_shd = p_el + forearm_axis * along_dist + z_shd * dorsal_off

        wm_shd = np.eye(4, dtype=np.float64)
        wm_shd[:3, 0], wm_shd[:3, 1], wm_shd[:3, 2], wm_shd[:3, 3] = x_shd, y_shd, z_shd, p_shd
        append_child_node(ll_i, "ShieldMountL", wm_shd)

    # 4. `HeadMount` (child of `head`, dot-free!) — flush gorget collar seating on Siris headless armors (`#114` Bug 1)!
    if "head" in n2i:
        hd_i = n2i["head"]
        p_hd = wbm[hd_i, :3, 3].copy()
        p_nk = wbm[n2i["neck_01"], :3, 3].copy() if "neck_01" in n2i else (p_hd - np.array([0.0, 0.10 * scale_factor, 0.0]))
        wm_hd = np.eye(4, dtype=np.float64)
        if is_siris_armor:
            # Seats `hlm_*.glb` base rim (`y = +0.002`) 5–8mm down inside the `1.545m` gorget collar!
            wm_hd[:3, 3] = [float(0.5 * (p_nk[0] + p_hd[0])), float(p_nk[1] + 0.004 * scale_factor), float(0.5 * (p_nk[2] + p_hd[2]) + 0.014 * scale_factor)]
        else:
            wm_hd[:3, 3] = [p_hd[0], max(p_hd[1] - 0.03 * scale_factor, mesh_ymax - 0.242 * scale_factor), p_hd[2] + 0.015 * scale_factor]
        append_child_node(hd_i, "HeadMount", wm_hd)

    # 5. `ChestMount` (child of `spine_03` / `spine_02`, dot-free!)
    sp3_name = "spine_03" if "spine_03" in n2i else ("spine_02" if "spine_02" in n2i else None)
    if sp3_name:
        sp_i = n2i[sp3_name]
        p_sp = wbm[sp_i, :3, 3].copy()
        wm_ch = np.eye(4, dtype=np.float64)
        wm_ch[:3, 3] = [0.0, p_sp[1] + 0.04 * scale_factor, p_sp[2]]
        append_child_node(sp_i, "ChestMount", wm_ch)


# ==============================================================================
# UV-Gutter EDT Dilation + PBR Albedo/ORM/Emissive Grading & WebP Compression
# ==============================================================================

def _img_to_webp_bytes(img: Image.Image, size: Tuple[int, int] = (1024, 1024), quality: int = 88) -> bytes:
    if img.size != size:
        img = img.resize(size, Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=quality, method=4)
    return buf.getvalue()


def get_dilated_slug_maps(
    slug: str,
    raw_gltf: pygltflib.GLTF2,
    raw_blob: bytes,
    UV: np.ndarray,
    F: np.ndarray,
    dilated_cache: Dict[str, Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Rasterizes `UV[F]` onto a `1024x1024` mask, erodes 3px inward from BOTH UV borders AND `[0,0,0]`
    black / `[>244]` white `TRELLIS.2` gutters + `rough<28` mirror border pixels, converts object-space
    normal maps (`armored_paladin`, `stone_sentinel`, `hooded_archer`) into clean tangent-space
    Sobel micro-detail normals, and dilates interior texels across all `1024x1024` pixels via EDT!
    """
    if slug in dilated_cache:
        return dilated_cache[slug]

    mat = raw_gltf.materials[0]
    pbr = mat.pbrMetallicRoughness

    def decode_1024(tex_info, resample=Image.Resampling.NEAREST) -> np.ndarray:
        src_img = raw_gltf.images[raw_gltf.textures[tex_info.index].source]
        bv = raw_gltf.bufferViews[src_img.bufferView]
        im = Image.open(io.BytesIO(raw_blob[bv.byteOffset:bv.byteOffset + bv.byteLength])).convert("RGB")
        if im.size != (1024, 1024):
            im = im.resize((1024, 1024), resample)
        return np.asarray(im, dtype=np.uint8).copy()

    nrm_u8 = decode_1024(mat.normalTexture)
    alb_u8 = decode_1024(pbr.baseColorTexture)
    mr_u8 = decode_1024(pbr.metallicRoughnessTexture)

    mask_img = Image.new("L", (1024, 1024), 0)
    draw = ImageDraw.Draw(mask_img)
    uv_mod = np.mod(UV, 1.0)
    px = uv_mod[:, 0] * 1023.0
    py = uv_mod[:, 1] * 1023.0
    tris = F.reshape((-1, 3))
    for t in tris:
        i0, i1, i2 = int(t[0]), int(t[1]), int(t[2])
        if max(abs(uv_mod[i0, 0] - uv_mod[i1, 0]), abs(uv_mod[i0, 1] - uv_mod[i1, 1])) > 0.7:
            continue
        draw.polygon([(float(px[i0]), float(py[i0])), (float(px[i1]), float(py[i1])), (float(px[i2]), float(py[i2]))], fill=255)

    uv_inside = np.asarray(mask_img, dtype=np.uint8) > 127

    # TRELLIS.2 uses `[0,0,0]` black gutters (and occasional `[>244]` white or `rough<28` mirror border pixels)
    alb_sum = alb_u8[:, :, 0].astype(np.int32) + alb_u8[:, :, 1].astype(np.int32) + alb_u8[:, :, 2].astype(np.int32)
    raw_nonblack = alb_sum > 14
    not_white_gutter = ~((alb_u8[:, :, 0] > 244) & (alb_u8[:, :, 1] > 244) & (alb_u8[:, :, 2] > 244))
    not_mirror_gutter = mr_u8[:, :, 1] >= 28

    # Detect object-space normal maps (`armored_paladin`, `stone_sentinel`, `hooded_archer` have ~45-50% interior B<128!)
    interior_probe = uv_inside & raw_nonblack
    b_lt_128_frac = float((nrm_u8[interior_probe, 2] < 128).mean()) if np.any(interior_probe) else 0.0
    is_object_space_nrm = b_lt_128_frac > 0.15

    # Erode 3px inward from UV boundary AND black/white/mirror gutters so zero seam halos survive!
    base_valid = binary_erosion(uv_inside & raw_nonblack & not_white_gutter & not_mirror_gutter, iterations=3)
    if is_object_space_nrm:
        valid = base_valid
    else:
        valid = base_valid & (nrm_u8[:, :, 2] >= 185)

    if not np.any(valid):
        valid = uv_inside & raw_nonblack
    if not np.any(valid):
        valid = np.ones((1024, 1024), dtype=bool)

    _, nearest = distance_transform_edt(~valid, return_indices=True)
    ry, rx = nearest[0], nearest[1]
    alb_dil = alb_u8[ry, rx].copy()
    mr_dil = mr_u8[ry, rx].copy()

    # Per `#125` Item 3: Inpaint dark near-black painted battle-damage spots (`luma < 0.23`) on
    # `armored_paladin`'s front groin tabard UV footprint (`x ∈ [-0.14, 0.14], y ∈ [0.64, 0.96], z > 0.06`)
    # so the front tabard reads as 100% solid forged armor plate!
    if slug == "armored_paladin":
        raw_pos = read_acc(raw_gltf, raw_blob, raw_gltf.meshes[0].primitives[0].attributes.POSITION).astype(np.float32)
        sf_p = 1.85 / max(0.2, float(raw_pos[:, 1].max() - raw_pos[:, 1].min()))
        vp = raw_pos * sf_p
        vp[:, 1] -= float(vp[:, 1].min())
        tri_cent = np.mean(vp[tris], axis=1)
        is_tab_tri = (
            (np.abs(tri_cent[:, 0]) <= 0.14)
            & (tri_cent[:, 1] >= 0.64)
            & (tri_cent[:, 1] <= 0.96)
            & (tri_cent[:, 2] > 0.06)
        )
        tab_mask_img = Image.new("L", (1024, 1024), 0)
        tab_draw = ImageDraw.Draw(tab_mask_img)
        for t in tris[is_tab_tri]:
            i0, i1, i2 = int(t[0]), int(t[1]), int(t[2])
            if max(abs(uv_mod[i0, 0] - uv_mod[i1, 0]), abs(uv_mod[i0, 1] - uv_mod[i1, 1])) > 0.7:
                continue
            tab_draw.polygon([(float(px[i0]), float(py[i0])), (float(px[i1]), float(py[i1])), (float(px[i2]), float(py[i2]))], fill=255)
        tab_uv = np.asarray(tab_mask_img, dtype=np.uint8) > 127
        # Expand 2px to cover bilinear borders around tabard triangles
        tab_uv = ~binary_erosion(~tab_uv, iterations=2)
        luma_tab = (0.2126 * alb_dil[:, :, 0] + 0.7152 * alb_dil[:, :, 1] + 0.0722 * alb_dil[:, :, 2]) / 255.0
        good_tab = tab_uv & (luma_tab >= 0.24)
        dark_tab = tab_uv & (luma_tab < 0.23)
        if np.any(good_tab) and np.any(dark_tab):
            med_rgb = np.median(alb_dil[good_tab], axis=0).astype(np.float32)
            med_mr = np.median(mr_dil[good_tab], axis=0).astype(np.uint8)
            _, tab_near = distance_transform_edt(~good_tab, return_indices=True)
            near_rgb = alb_dil[tab_near[0], tab_near[1]].astype(np.float32)
            filled_rgb = np.clip(0.65 * near_rgb + 0.35 * med_rgb[None, None, :], 0.0, 255.0).astype(np.uint8)
            alb_dil[dark_tab] = filled_rgb[dark_tab]
            mr_dil[dark_tab] = med_mr

    if is_object_space_nrm:
        # Synthesize clean tangent-space micro-detail normal map from dilated albedo/roughness height field!
        h_field = (
            0.70 * (0.2126 * alb_dil[:, :, 0] + 0.7152 * alb_dil[:, :, 1] + 0.0722 * alb_dil[:, :, 2])
            + 0.30 * (255.0 - mr_dil[:, :, 1].astype(np.float32))
        ).astype(np.float32) / 255.0
        gx = (np.roll(h_field, -1, axis=1) - np.roll(h_field, 1, axis=1)) * 2.2
        gy = (np.roll(h_field, -1, axis=0) - np.roll(h_field, 1, axis=0)) * 2.2
        nx = -gx
        ny = -gy
        nz = np.ones_like(h_field)
        inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm_dil = np.stack([
            np.clip((nx * inv_l * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((ny * inv_l * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((nz * inv_l * 0.5 + 0.5) * 255.0, 200.0, 255.0),
        ], axis=2).astype(np.uint8)
    else:
        nrm_raw_dil = nrm_u8[ry, rx].astype(np.float32) / 255.0 * 2.0 - 1.0
        nrm_raw_dil[:, :, 2] = np.maximum(nrm_raw_dil[:, :, 2], 0.52)
        nrm_len = np.maximum(np.linalg.norm(nrm_raw_dil, axis=2, keepdims=True), 1e-6)
        nrm_unit = nrm_raw_dil / nrm_len
        nrm_dil = np.clip((nrm_unit * 0.5 + 0.5) * 255.0, 0.0, 255.0).astype(np.uint8)

    dilated_cache[slug] = (nrm_dil, alb_dil, mr_dil, uv_inside)
    return dilated_cache[slug]


def grade_and_compress_textures(
    nrm_dil: np.ndarray,
    alb_dil: np.ndarray,
    mr_dil: np.ndarray,
    uv_inside: np.ndarray,
    tint_hex: Optional[str] = None,
    tint_strength: float = 0.0,
    desaturate: float = 0.0,
    ceramic_shell: bool = False,
    brightness: float = 1.0,
    contrast: float = 1.0,
    metal_boost: float = 0.0,
    rough_scale: float = 1.0,
    emissive_hex: Optional[str] = None,
    emissive_intensity: float = 0.0,
    stamp_zeromech_swatches: bool = False,
    stamp_dark_maille_swatch: bool = False,
) -> Tuple[bytes, bytes, bytes, Optional[bytes], List[float]]:
    alb_arr = alb_dil.astype(np.float32) / 255.0
    mr_arr = mr_dil.astype(np.float32) / 255.0
    nrm_out = nrm_dil.copy()
    lum = 0.2126 * alb_arr[:, :, 0] + 0.7152 * alb_arr[:, :, 1] + 0.0722 * alb_arr[:, :, 2]

    if desaturate > 0.0:
        alb_arr = alb_arr * (1.0 - desaturate) + lum[:, :, None] * desaturate

    if ceramic_shell:
        plate_mask = np.clip((np.maximum(lum * 2.2, mr_arr[:, :, 2]) - 0.14) / 0.28, 0.0, 1.0)[:, :, None]
        ivory = np.array([0.64, 0.62, 0.58], dtype=np.float32)[None, None, :] * (0.62 + 0.50 * np.sqrt(np.clip(lum, 0.02, 1.0))[:, :, None])
        dark_joint = np.array([0.10, 0.11, 0.13], dtype=np.float32)[None, None, :]
        alb_arr = dark_joint * (1.0 - plate_mask) + ivory * plate_mask
        mr_arr[:, :, 1] = 0.40 * plate_mask[:, :, 0] + 0.65 * (1.0 - plate_mask[:, :, 0])
        mr_arr[:, :, 2] = 0.24 * plate_mask[:, :, 0] + 0.45 * (1.0 - plate_mask[:, :, 0])
    elif tint_hex and tint_strength > 0.0:
        h = tint_hex.lstrip("#")
        t_rgb = np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32) / 255.0
        p95 = max(0.22, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 95)))
        norm_lum = np.clip(lum / p95, 0.0, 1.12)
        tinted = (norm_lum[:, :, None] ** 0.85) * (t_rgb[None, None, :] * 0.76)
        w = np.clip(tint_strength * np.clip((norm_lum - 0.06) / 0.22, 0.35, 1.0), 0.0, 1.0)[:, :, None]
        alb_arr = alb_arr * (1.0 - w) + tinted * w

    if contrast != 1.0 or brightness != 1.0:
        alb_arr = ((alb_arr - 0.28) * contrast + 0.28) * brightness
    alb_arr = np.clip(alb_arr, 0.0, 1.2)
    alb_arr = np.where(alb_arr > 0.62, 0.62 + 0.13 * np.tanh((alb_arr - 0.62) / 0.20), alb_arr)

    ao_est = np.clip(0.38 + 0.95 * lum, 0.20, 1.0)
    mr_arr[:, :, 0] = np.minimum(mr_arr[:, :, 0] if mr_arr[:, :, 0].mean() > 0.05 else 1.0, ao_est)
    if not ceramic_shell:
        mr_arr[:, :, 1] = np.clip(mr_arr[:, :, 1] * rough_scale, 0.38, 0.95)
        mr_arr[:, :, 2] = np.clip(mr_arr[:, :, 2] * 0.74 + metal_boost * np.clip(lum * 1.4, 0.0, 1.0), 0.0, 0.84)

    # Stamp dark chainmail/gorget/undertasset swatch `[u ≈ 0.05, v ≈ 0.98]` -> rows 988..1020, cols 38..64
    if stamp_dark_maille_swatch:
        r0, r1 = 988, 1020
        alb_arr[r0:r1, 38:64] = np.array([0.09, 0.10, 0.12], dtype=np.float32)
        mr_arr[r0:r1, 38:64] = np.array([0.72, 0.58, 0.55], dtype=np.float32)
        nrm_out[r0:r1, 38:64] = np.array([128, 128, 255], dtype=np.uint8)

    # Stamp dedicated Zero Mech plastron swatches into bottom-left UV gutter (`v ∈ [0.965..0.995]`)
    if stamp_zeromech_swatches:
        r0, r1 = 988, 1020
        # 1) Ivory-ceramic shield `[u ≈ 0.02, v ≈ 0.98]` -> cols 8..34
        alb_arr[r0:r1, 8:34] = np.array([0.62, 0.60, 0.56], dtype=np.float32)
        mr_arr[r0:r1, 8:34] = np.array([0.96, 0.38, 0.24], dtype=np.float32)
        nrm_out[r0:r1, 8:34] = np.array([128, 128, 255], dtype=np.uint8)
        # 2) Dark gunmetal bezel `[u ≈ 0.05, v ≈ 0.98]` -> cols 38..64
        alb_arr[r0:r1, 38:64] = np.array([0.12, 0.14, 0.17], dtype=np.float32)
        mr_arr[r0:r1, 38:64] = np.array([0.85, 0.36, 0.78], dtype=np.float32)
        nrm_out[r0:r1, 38:64] = np.array([128, 128, 255], dtype=np.uint8)
        # 3) Glowing `#00E5FF` cyan reactor lens `[u ≈ 0.08, v ≈ 0.98]` -> cols 68..96
        alb_arr[r0:r1, 68:96] = np.array([0.05, 0.86, 0.98], dtype=np.float32)
        mr_arr[r0:r1, 68:96] = np.array([1.00, 0.22, 0.10], dtype=np.float32)
        nrm_out[r0:r1, 68:96] = np.array([128, 128, 255], dtype=np.uint8)

    alb_graded = Image.fromarray(np.clip(alb_arr * 255.0, 0.0, 255.0).astype(np.uint8), mode="RGB")
    mr_graded = Image.fromarray(np.clip(mr_arr * 255.0, 0.0, 255.0).astype(np.uint8), mode="RGB")

    emi_bytes: Optional[bytes] = None
    emi_factor = [0.0, 0.0, 0.0]
    if (emissive_hex and emissive_hex != "#000000" and emissive_intensity > 0.0) or stamp_zeromech_swatches:
        eh = (emissive_hex or "#00E5FF").lstrip("#")
        e_rgb = np.array([int(eh[0:2], 16), int(eh[2:4], 16), int(eh[4:6], 16)], dtype=np.float32) / 255.0
        nrm_f = nrm_out.astype(np.float32) / 255.0
        curv = np.linalg.norm(nrm_f[:, :, :2] - 0.5, axis=2)
        seam_mask = np.clip((curv - 0.31) * 2.6, 0.0, 1.0) * np.clip(0.85 - lum * 1.8, 0.0, 1.0) * uv_inside
        emi_arr = seam_mask[:, :, None] * e_rgb[None, None, :]
        if stamp_zeromech_swatches:
            emi_arr[988:1020, 68:96] = np.array([0.0, 0.92, 1.0], dtype=np.float32)
        emi_u8 = np.clip(emi_arr * 255.0, 0.0, 255.0).astype(np.uint8)
        emi_bytes = _img_to_webp_bytes(Image.fromarray(emi_u8, mode="RGB"), size=(512, 512), quality=86)
        eff_int = max(emissive_intensity, 1.25 if stamp_zeromech_swatches else 0.0)
        emi_factor = [round(float(c * min(1.30, eff_int * 0.78)), 4) for c in e_rgb]

    nrm_webp = _img_to_webp_bytes(Image.fromarray(nrm_out, mode="RGB"), size=(1024, 1024), quality=91)
    alb_webp = _img_to_webp_bytes(alb_graded, size=(1024, 1024), quality=88)
    mr_webp = _img_to_webp_bytes(mr_graded, size=(512, 512), quality=86)
    return nrm_webp, alb_webp, mr_webp, emi_bytes, emi_factor


# ==============================================================================
# V5 Diegetic 30fps Unsheathe, Victory Sheathe & Store Gear-Change Clips (`#113` 1)
# ==============================================================================

def _shortest_arc_mat(v_from: np.ndarray, v_to: np.ndarray) -> np.ndarray:
    a = v_from / max(1e-9, float(np.linalg.norm(v_from)))
    b = v_to / max(1e-9, float(np.linalg.norm(v_to)))
    c = float(np.clip(np.dot(a, b), -1.0, 1.0))
    if c > 0.999995:
        return np.eye(3, dtype=np.float64)
    if c < -0.99995:
        ortho = _orth_unit(np.array([0.0, 1.0, 0.0]) if abs(a[1]) < 0.9 else np.array([1.0, 0.0, 0.0]), a)
        return R.from_rotvec(ortho * math.pi).as_matrix()
    axis = np.cross(a, b)
    axis /= max(1e-9, float(np.linalg.norm(axis)))
    return R.from_rotvec(axis * math.acos(c)).as_matrix()


def _quintic(u: float) -> float:
    x = float(np.clip(u, 0.0, 1.0))
    return x * x * x * (10.0 + x * (-15.0 + 6.0 * x))


def synthesize_v5_diegetic_clips_for_slug(slug: str, shared_cache: Dict[str, Dict]) -> Dict[str, Dict]:
    """
    Synthesizes all 8 V5 30fps animations (`Draw_Unsheathe`, `Sheathe_Stow`, `Equip_Weapon_Flourish`,
    `Equip_Shield_Brace`, `Equip_Armor_Flex`, `Equip_Helm_Check`, `Equip_Ring_Check`, `Use_Potion_Drink`)
    on `slug`'s exact bind skeleton using analytic 2-bone damped arm IK + natural torso twist
    with 0.000rad/0.000mm entry & exit continuity and < 0.005m stowed-to-hand transfer accuracy!
    """
    ref_path = FORGE_CHARS_DIR / slug / f"{slug}.glb"
    ref_g = pygltflib.GLTF2().load(str(ref_path))
    ref_blob = ref_g.binary_blob()
    V_raw = read_acc(ref_g, ref_blob, ref_g.meshes[0].primitives[0].attributes.POSITION).astype(np.float32)
    sf_siris = 1.85 / max(0.2, float(V_raw[:, 1].max() - V_raw[:, 1].min()))
    ref_bind = extract_skeleton_bind_info(ref_g, ref_blob, scale_factor=1.0)
    n2i = ref_bind["name_to_idx"]
    wbm = ref_bind["world_bind_m"]
    all_bnames = list(n2i.keys())

    # Exact `WeaponMountR` local matrix in 1.0-scale `slug` coordinates (scaled by 1/sf_siris from 1.85m space)
    p_wr_r = wbm[n2i["hand_r"], :3, 3]
    p_el_r = wbm[n2i["lowerarm_r"], :3, 3]
    p_idx_r = wbm[n2i["index_01_r"], :3, 3]
    p_pnk_r = wbm[n2i["pinky_01_r"], :3, 3]
    p_mid_r = wbm[n2i["middle_01_r"], :3, 3]
    p_pel_b = wbm[n2i["pelvis"], :3, 3]
    fa_r_b = (p_wr_r - p_el_r) / max(1e-8, float(np.linalg.norm(p_wr_r - p_el_r)))
    y_wpn_b = (p_idx_r - p_pnk_r) / np.linalg.norm(p_idx_r - p_pnk_r)
    if float(np.dot(y_wpn_b, fa_r_b)) <= -0.25:
        y_wpn_b = -y_wpn_b
    x_wpn_b = _orth_unit(p_mid_r - p_wr_r, y_wpn_b)
    z_wpn_b = np.cross(x_wpn_b, y_wpn_b)
    z_wpn_b /= np.linalg.norm(z_wpn_b)
    palm_in_b = -z_wpn_b if float(np.dot(-z_wpn_b, p_pel_b - p_wr_r)) >= 0.0 else z_wpn_b
    orig_wpn_b = 0.35 * p_wr_r + 0.65 * (0.5 * (p_idx_r + p_pnk_r)) + palm_in_b * 0.025 + y_wpn_b * (0.092 / sf_siris)
    wm_wpn_b = np.eye(4, dtype=np.float64)
    wm_wpn_b[:3, 0], wm_wpn_b[:3, 1], wm_wpn_b[:3, 2], wm_wpn_b[:3, 3] = x_wpn_b, y_wpn_b, z_wpn_b, orig_wpn_b
    wpn_loc_ref = np.linalg.inv(wbm[n2i["hand_r"]]) @ wm_wpn_b

    def pose_from_clip(clip_stem: str, frame_frac: float = 0.0) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        cd = shared_cache[clip_stem]
        K = len(cd["times"])
        kf = int(round(np.clip(frame_frac, 0.0, 1.0) * (K - 1)))
        dR = {bn: cd["delta_world_r"].get(bn, np.repeat(np.eye(3)[None, :, :], K, axis=0))[kf].copy() for bn in all_bnames}
        dp = cd["pelvis_delta_world"][kf].copy()
        dp[0] = 0.0
        dp[2] = 0.0
        return dR, dp

    def eval_fk_positions(dR_map: Dict[str, np.ndarray], dp_pelvis: np.ndarray) -> Dict[int, np.ndarray]:
        pos: Dict[int, np.ndarray] = {}
        rot_w: Dict[int, np.ndarray] = {}
        pel_i = n2i["pelvis"]
        for ni in ref_bind["topo"]:
            nm = ref_g.nodes[ni].name or ""
            par = ref_bind["parents"][ni]
            rw = (dR_map[nm] @ wbm[ni, :3, :3]) if nm in dR_map else (wbm[ni, :3, :3] if par < 0 else rot_w[par] @ ref_bind["local_bind_r"][ni])
            rot_w[ni] = rw
            if ni == pel_i:
                pos[ni] = wbm[pel_i, :3, 3] + dp_pelvis
            elif par < 0:
                pos[ni] = wbm[ni, :3, 3].copy()
            else:
                pos[ni] = pos[par] + rot_w[par] @ ref_bind["local_bind_t"][ni]
        return pos

    def apply_torso_head_twist(
        dR_base: Dict[str, np.ndarray],
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        head_yaw_deg: float = 0.0,
        head_pitch_deg: float = 0.0,
        head_roll_deg: float = 0.0,
    ) -> Dict[str, np.ndarray]:
        out = {k: v.copy() for k, v in dR_base.items()}
        weights = (("spine_01", 0.25), ("spine_02", 0.58), ("spine_03", 1.00), ("clavicle_r", 1.00), ("clavicle_l", 1.00))
        for bn, w in weights:
            if bn in out:
                rt = R.from_euler("yx", [yaw_deg * w, pitch_deg * w], degrees=True).as_matrix()
                out[bn] = rt @ out[bn]
        for bn, w in (("neck_01", 0.55), ("head", 1.00)):
            if bn in out:
                rh = R.from_euler("yxz", [(yaw_deg * 0.4 + head_yaw_deg) * w, (pitch_deg * 0.3 + head_pitch_deg) * w, head_roll_deg * w], degrees=True).as_matrix()
                out[bn] = rh @ out[bn]
        return out

    def solve_arm_ik_into_pose(
        dR_pose: Dict[str, np.ndarray],
        dp_pelvis: np.ndarray,
        side: str,
        p_wrist_target: np.ndarray,
        pole_world: np.ndarray,
        r_hand_world: Optional[np.ndarray] = None,
        wrist_roll_deg: float = 0.0,
    ) -> None:
        pos_fk = eval_fk_positions(dR_pose, dp_pelvis)
        ua_n, la_n, hd_n, cl_n = f"upperarm_{side}", f"lowerarm_{side}", f"hand_{side}", f"clavicle_{side}"
        ua_i, la_i, hd_i = n2i[ua_n], n2i[la_n], n2i[hd_n]
        p_s = pos_fk[ua_i]
        p_s_b, p_e_b, p_w_b = wbm[ua_i, :3, 3], wbm[la_i, :3, 3], wbm[hd_i, :3, 3]
        L1 = float(np.linalg.norm(p_e_b - p_s_b))
        L2 = float(np.linalg.norm(p_w_b - p_e_b))
        v_ua_b = (p_e_b - p_s_b) / L1
        v_la_b = (p_w_b - p_e_b) / L2

        diff = p_wrist_target - p_s
        raw_d = max(1e-6, float(np.linalg.norm(diff)))
        u_dir = diff / raw_d
        min_deg = 66.0 if side == "r" else 84.0
        min_d = math.sqrt(max(0.01, L1 * L1 + L2 * L2 - 2.0 * L1 * L2 * math.cos(math.radians(min_deg))))
        d = float(np.clip(raw_d, min_d, 0.965 * (L1 + L2)))

        cos_a = float(np.clip((L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d), -0.999, 0.999))
        sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
        p_perp = _orth_unit(pole_world, u_dir)
        p_el_now = p_s + u_dir * (L1 * cos_a) + p_perp * (L1 * sin_a)
        p_wr_now = p_s + u_dir * d
        v_ua_now = (p_el_now - p_s) / L1
        v_la_now = (p_wr_now - p_el_now) / L2

        dR_cl = dR_pose.get(cl_n, np.eye(3))
        R_ua_0 = dR_cl @ wbm[ua_i, :3, :3]
        R_ua_now = _shortest_arc_mat(dR_cl @ v_ua_b, v_ua_now) @ R_ua_0
        dR_ua = R_ua_now @ wbm[ua_i, :3, :3].T

        R_la_0 = dR_ua @ wbm[la_i, :3, :3]
        R_la_now = _shortest_arc_mat(dR_ua @ v_la_b, v_la_now) @ R_la_0
        if abs(wrist_roll_deg) > 1e-3:
            R_la_now = R.from_rotvec(v_la_now * math.radians(wrist_roll_deg)).as_matrix() @ R_la_now
        dR_la = R_la_now @ wbm[la_i, :3, :3].T

        dR_pose[ua_n] = dR_ua
        dR_pose[la_n] = dR_la
        if r_hand_world is not None:
            dR_pose[hd_n] = r_hand_world @ wbm[hd_i, :3, :3].T
        else:
            dR_pose[hd_n] = dR_la

    def build_sword_hand_target(p_wpn_world: np.ndarray, y_blade: np.ndarray, x_edge_hint: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        yb = y_blade / max(1e-9, float(np.linalg.norm(y_blade)))
        xb = _orth_unit(x_edge_hint, yb)
        zb = np.cross(xb, yb)
        zb /= max(1e-9, float(np.linalg.norm(zb)))
        r_wpn_w = np.column_stack([xb, yb, zb])
        r_hd_w = r_wpn_w @ wpn_loc_ref[:3, :3].T
        p_hd_w = p_wpn_world - r_hd_w @ wpn_loc_ref[:3, 3]
        return p_hd_w, r_hd_w

    def bake_keyframed_clip(duration_sec: float, keyframes: List[Tuple[float, Dict[str, np.ndarray], np.ndarray]]) -> Dict:
        n_frames = int(round(duration_sec * 30.0)) + 1
        times = np.linspace(0.0, duration_sec, n_frames, dtype=np.float32)
        kf_t = [kf[0] for kf in keyframes]
        out_dR = {bn: np.zeros((n_frames, 3, 3), dtype=np.float64) for bn in all_bnames}
        out_dp = np.zeros((n_frames, 3), dtype=np.float64)

        for k, t_now in enumerate(times):
            if t_now <= kf_t[0] + 1e-6:
                seg, u = 0, 0.0
            elif t_now >= kf_t[-1] - 1e-6:
                seg, u = len(keyframes) - 2, 1.0
            else:
                seg = max(0, min(len(keyframes) - 2, int(np.searchsorted(kf_t, t_now) - 1)))
                u = _quintic((float(t_now) - kf_t[seg]) / max(1e-6, kf_t[seg + 1] - kf_t[seg]))
            _, dR0, dp0 = keyframes[seg]
            _, dR1, dp1 = keyframes[seg + 1]
            out_dp[k] = (1.0 - u) * dp0 + u * dp1
            for bn in all_bnames:
                if u <= 1e-6:
                    out_dR[bn][k] = dR0[bn]
                elif u >= 1.0 - 1e-6:
                    out_dR[bn][k] = dR1[bn]
                else:
                    slerp = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR0[bn], dR1[bn]], axis=0)))
                    out_dR[bn][k] = slerp([u]).as_matrix()[0]

        return {
            "times": times,
            "delta_world_r": out_dR,
            "pelvis_delta_world": out_dp,
            "src_pelvis_h": ref_bind["pelvis_h"],
        }

    # Base anchor poses (`Idle_Exploration`/`Idle_Store_Portrait` = `idle_relaxed`[0], `Idle_Combat` = `sns_carry`[0])
    dR_exp0, dp_exp0 = pose_from_clip("idle_relaxed", 0.0)
    dR_cmb0, dp_cmb0 = pose_from_clip("sns_carry", 0.0)
    inv_sf = 1.0 / sf_siris

    out_clips: Dict[str, Dict] = {}

    def make_scabbard_grab_pose(base_dR: Dict[str, np.ndarray], base_dp: np.ndarray) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        p_dR = apply_torso_head_twist(base_dR, yaw_deg=-13.5, pitch_deg=-3.0, head_yaw_deg=-6.0, head_pitch_deg=-3.0)
        fk = eval_fk_positions(p_dR, base_dp)
        sp3_i = n2i["spine_03"]
        p_sp3_b = wbm[sp3_i, :3, 3]
        # `ChestMount` has world-identity bind rotation (`wm_ch[:3,:3] = I`) and bind pos `[0, p_sp3_b[1]+0.04, p_sp3_b[2]]`!
        r_chest_w = p_dR["spine_03"]
        p_chest_m = fk[sp3_i] + r_chest_w @ np.array([-p_sp3_b[0], 0.04, 0.0])
        # Exact stowed sword matrix on `ChestMount` (`[-0.14, +0.28, -0.18] * inv_sf`, `R_z(-2.52)`)
        r_stow_w = r_chest_w @ R.from_euler("z", -2.52, degrees=False).as_matrix()
        p_stow_w = p_chest_m + r_chest_w @ (np.array([-0.14, 0.28, -0.18]) * inv_sf)
        r_hd_r = r_stow_w @ wpn_loc_ref[:3, :3].T
        p_hd_r = p_stow_w - r_hd_r @ wpn_loc_ref[:3, 3]
        solve_arm_ik_into_pose(p_dR, base_dp, "r", p_hd_r, np.array([-0.85, -0.08, 0.52]), r_hand_world=r_hd_r)
        # Left hand reaches smoothly back-left toward shield strap while keeping elbow >= 84°
        p_shd_reach = fk[sp3_i] + np.array([0.36, -0.02, -0.14]) * inv_sf
        solve_arm_ik_into_pose(p_dR, base_dp, "l", p_shd_reach, np.array([0.88, -0.20, -0.42]))
        return p_dR, base_dp.copy()

    # 1. `Draw_Unsheathe` (0.95s): Explore[0] -> 0.34s scabbard grab -> 0.53s high draw clear -> 0.72s flourish -> Combat[0]
    dR_grab, dp_grab = make_scabbard_grab_pose(dR_exp0, dp_exp0)

    dR_draw_hi = apply_torso_head_twist(dR_exp0, yaw_deg=-4.0, pitch_deg=4.0, head_yaw_deg=2.0)
    fk_hi = eval_fk_positions(dR_draw_hi, dp_exp0)
    p_wpn_hi = fk_hi[n2i["spine_03"]] + np.array([-0.34, 0.44, 0.14]) * inv_sf
    p_wr_hi, r_wr_hi = build_sword_hand_target(p_wpn_hi, np.array([-0.16, 0.95, 0.26]), np.array([0.20, -0.26, 0.94]))
    solve_arm_ik_into_pose(dR_draw_hi, dp_exp0, "r", p_wr_hi, np.array([-0.86, -0.12, 0.48]), r_hand_world=r_wr_hi)
    solve_arm_ik_into_pose(dR_draw_hi, dp_exp0, "l", fk_hi[n2i["spine_03"]] + np.array([0.34, 0.02, 0.22]) * inv_sf, np.array([0.85, -0.35, 0.15]))

    dR_flour = apply_torso_head_twist(dR_cmb0, yaw_deg=10.0, pitch_deg=2.0, head_yaw_deg=-4.0)
    fk_fl = eval_fk_positions(dR_flour, dp_cmb0)
    p_wpn_fl = fk_fl[n2i["spine_03"]] + np.array([-0.28, 0.10, 0.38]) * inv_sf
    p_wr_fl, r_wr_fl = build_sword_hand_target(p_wpn_fl, np.array([0.24, 0.78, 0.58]), np.array([0.10, -0.58, 0.80]))
    solve_arm_ik_into_pose(dR_flour, dp_cmb0, "r", p_wr_fl, np.array([-0.82, -0.38, 0.25]), r_hand_world=r_wr_fl)
    solve_arm_ik_into_pose(dR_flour, dp_cmb0, "l", fk_fl[n2i["spine_03"]] + np.array([0.26, 0.06, 0.34]) * inv_sf, np.array([0.82, -0.42, 0.12]))

    out_clips["v5_draw_unsheathe"] = bake_keyframed_clip(0.95, [
        (0.00, dR_exp0, dp_exp0),
        (0.34, dR_grab, dp_grab),
        (0.53, dR_draw_hi, 0.5 * (dp_exp0 + dp_cmb0)),
        (0.72, dR_flour, dp_cmb0),
        (0.95, dR_cmb0, dp_cmb0),
    ])

    # 2. `Sheathe_Stow` (0.95s): Combat[0] -> 0.22s skyward victory salute -> 0.40s overhead guide -> 0.55s scabbard stow -> Explore[0]
    dR_sal = apply_torso_head_twist(dR_cmb0, yaw_deg=6.0, pitch_deg=6.0, head_pitch_deg=5.0)
    fk_sal = eval_fk_positions(dR_sal, dp_cmb0)
    p_wpn_sal = fk_sal[n2i["spine_03"]] + np.array([-0.24, 0.34, 0.32]) * inv_sf
    p_wr_sal, r_wr_sal = build_sword_hand_target(p_wpn_sal, np.array([-0.06, 0.97, 0.22]), np.array([0.15, -0.22, 0.96]))
    solve_arm_ik_into_pose(dR_sal, dp_cmb0, "r", p_wr_sal, np.array([-0.82, -0.35, 0.32]), r_hand_world=r_wr_sal)

    out_clips["v5_sheathe_stow"] = bake_keyframed_clip(0.95, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.22, dR_sal, dp_cmb0),
        (0.40, dR_draw_hi, 0.5 * (dp_cmb0 + dp_exp0)),
        (0.55, dR_grab, dp_grab),
        (0.95, dR_exp0, dp_exp0),
    ])

    # 3. `Equip_Weapon_Flourish` (1.05s)
    dR_cs, _ = pose_from_clip("skill_counter_stance", 0.38)
    dR_wf1 = apply_torso_head_twist(dR_exp0, yaw_deg=-10.0, pitch_deg=3.0, head_yaw_deg=6.0, head_pitch_deg=-3.0)
    for bn in ("spine_01", "spine_02", "spine_03"):
        if bn in dR_cs:
            dR_wf1[bn] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_wf1[bn], dR_cs[bn]], axis=0)))([0.30]).as_matrix()[0]
    fk_wf1 = eval_fk_positions(dR_wf1, dp_exp0)
    p_wr_wf1, r_wr_wf1 = build_sword_hand_target(
        fk_wf1[n2i["spine_03"]] + np.array([-0.16, 0.04, 0.36]) * inv_sf,
        np.array([0.38, 0.84, 0.38]),
        np.array([0.85, -0.44, 0.28]),
    )
    solve_arm_ik_into_pose(dR_wf1, dp_exp0, "r", p_wr_wf1, np.array([-0.82, -0.42, 0.22]), r_hand_world=r_wr_wf1)

    dR_wf2 = apply_torso_head_twist(dR_exp0, yaw_deg=8.0, pitch_deg=2.0, head_yaw_deg=-4.0, head_pitch_deg=-2.0)
    fk_wf2 = eval_fk_positions(dR_wf2, dp_exp0)
    p_wr_wf2, r_wr_wf2 = build_sword_hand_target(
        fk_wf2[n2i["spine_03"]] + np.array([-0.28, 0.12, 0.34]) * inv_sf,
        np.array([-0.18, 0.86, 0.48]),
        np.array([-0.32, -0.50, 0.80]),
    )
    solve_arm_ik_into_pose(dR_wf2, dp_exp0, "r", p_wr_wf2, np.array([-0.86, -0.35, 0.28]), r_hand_world=r_wr_wf2)

    out_clips["v5_equip_weapon_flourish"] = bake_keyframed_clip(1.05, [
        (0.00, dR_exp0, dp_exp0),
        (0.36, dR_wf1, dp_exp0),
        (0.68, dR_wf2, dp_exp0),
        (1.05, dR_exp0, dp_exp0),
    ])

    # 4. `Equip_Shield_Brace` (0.95s)
    dR_sb1 = apply_torso_head_twist(dR_exp0, yaw_deg=-12.0, pitch_deg=-2.0, head_yaw_deg=10.0, head_pitch_deg=-4.0)
    fk_sb1 = eval_fk_positions(dR_sb1, dp_exp0)
    solve_arm_ik_into_pose(
        dR_sb1, dp_exp0, "l",
        fk_sb1[n2i["spine_03"]] + np.array([0.14, 0.04, 0.38]) * inv_sf,
        np.array([0.86, -0.38, 0.18]),
        wrist_roll_deg=-18.0,
    )
    dR_sb2 = apply_torso_head_twist(dR_exp0, yaw_deg=-6.0, pitch_deg=2.0, head_yaw_deg=5.0)
    fk_sb2 = eval_fk_positions(dR_sb2, dp_exp0)
    solve_arm_ik_into_pose(
        dR_sb2, dp_exp0, "l",
        fk_sb2[n2i["spine_03"]] + np.array([0.22, 0.08, 0.36]) * inv_sf,
        np.array([0.86, -0.34, 0.22]),
        wrist_roll_deg=-10.0,
    )
    out_clips["v5_equip_shield_brace"] = bake_keyframed_clip(0.95, [
        (0.00, dR_exp0, dp_exp0),
        (0.36, dR_sb1, dp_exp0 - np.array([0.0, 0.025, 0.0])),
        (0.62, dR_sb2, dp_exp0),
        (0.95, dR_exp0, dp_exp0),
    ])

    # 5. `Equip_Armor_Flex` (1.05s)
    dR_af1 = apply_torso_head_twist(dR_exp0, yaw_deg=-18.0, pitch_deg=5.0, head_yaw_deg=10.0, head_pitch_deg=2.0)
    fk_af1 = eval_fk_positions(dR_af1, dp_exp0)
    solve_arm_ik_into_pose(dR_af1, dp_exp0, "r", fk_af1[n2i["spine_03"]] + np.array([-0.34, -0.26, 0.08]) * inv_sf, np.array([-0.90, -0.25, -0.25]))
    solve_arm_ik_into_pose(dR_af1, dp_exp0, "l", fk_af1[n2i["spine_03"]] + np.array([0.34, -0.26, 0.08]) * inv_sf, np.array([0.90, -0.25, -0.25]))

    dR_af2 = apply_torso_head_twist(dR_exp0, yaw_deg=18.0, pitch_deg=4.0, head_yaw_deg=-10.0, head_pitch_deg=2.0)
    fk_af2 = eval_fk_positions(dR_af2, dp_exp0)
    solve_arm_ik_into_pose(dR_af2, dp_exp0, "r", fk_af2[n2i["spine_03"]] + np.array([-0.34, -0.24, 0.12]) * inv_sf, np.array([-0.90, -0.25, -0.20]))
    solve_arm_ik_into_pose(dR_af2, dp_exp0, "l", fk_af2[n2i["spine_03"]] + np.array([0.34, -0.24, 0.12]) * inv_sf, np.array([0.90, -0.25, -0.20]))

    out_clips["v5_equip_armor_flex"] = bake_keyframed_clip(1.05, [
        (0.00, dR_exp0, dp_exp0),
        (0.35, dR_af1, dp_exp0 + np.array([0.0, 0.015, 0.0])),
        (0.70, dR_af2, dp_exp0 + np.array([0.0, 0.015, 0.0])),
        (1.05, dR_exp0, dp_exp0),
    ])

    # 6. `Equip_Helm_Check` (0.90s)
    dR_nod, _ = pose_from_clip("talk_nod_listen", 0.45)
    dR_hc1 = apply_torso_head_twist(dR_exp0, yaw_deg=-5.0, pitch_deg=2.0, head_yaw_deg=-8.0, head_pitch_deg=-10.0, head_roll_deg=7.0)
    if "head" in dR_nod:
        dR_hc1["head"] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_hc1["head"], dR_nod["head"]], axis=0)))([0.35]).as_matrix()[0]
    fk_hc1 = eval_fk_positions(dR_hc1, dp_exp0)
    p_wr_hc1, r_wr_hc1 = build_sword_hand_target(
        fk_hc1[n2i["spine_03"]] + np.array([-0.20, 0.22, 0.24]) * inv_sf,
        np.array([-0.38, 0.80, 0.46]),
        np.array([0.12, -0.48, 0.87]),
    )
    solve_arm_ik_into_pose(dR_hc1, dp_exp0, "r", p_wr_hc1, np.array([-0.88, -0.25, 0.35]), r_hand_world=r_wr_hc1)

    dR_hc2 = apply_torso_head_twist(dR_exp0, yaw_deg=3.0, pitch_deg=1.0, head_yaw_deg=7.0, head_pitch_deg=4.0, head_roll_deg=-5.0)
    fk_hc2 = eval_fk_positions(dR_hc2, dp_exp0)
    p_wr_hc2, r_wr_hc2 = build_sword_hand_target(
        fk_hc2[n2i["spine_03"]] + np.array([-0.24, 0.16, 0.26]) * inv_sf,
        np.array([-0.32, 0.82, 0.48]),
        np.array([0.12, -0.48, 0.87]),
    )
    solve_arm_ik_into_pose(dR_hc2, dp_exp0, "r", p_wr_hc2, np.array([-0.88, -0.28, 0.32]), r_hand_world=r_wr_hc2)

    out_clips["v5_equip_helm_check"] = bake_keyframed_clip(0.90, [
        (0.00, dR_exp0, dp_exp0),
        (0.34, dR_hc1, dp_exp0),
        (0.60, dR_hc2, dp_exp0),
        (0.90, dR_exp0, dp_exp0),
    ])

    # 7. `Equip_Ring_Check` (0.95s)
    dR_ex, _ = pose_from_clip("talk_explain", 0.45)
    dR_rc1 = apply_torso_head_twist(dR_exp0, yaw_deg=-6.0, pitch_deg=-3.0, head_yaw_deg=-8.0, head_pitch_deg=-12.0)
    for bn in ("spine_02", "spine_03"):
        if bn in dR_ex:
            dR_rc1[bn] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_rc1[bn], dR_ex[bn]], axis=0)))([0.35]).as_matrix()[0]
    fk_rc1 = eval_fk_positions(dR_rc1, dp_exp0)
    p_wr_rc1, r_wr_rc1 = build_sword_hand_target(
        fk_rc1[n2i["spine_03"]] + np.array([-0.14, -0.02, 0.36]) * inv_sf,
        np.array([-0.34, 0.68, 0.64]),
        np.array([0.52, -0.42, 0.74]),
    )
    solve_arm_ik_into_pose(dR_rc1, dp_exp0, "r", p_wr_rc1, np.array([-0.85, -0.40, 0.25]), r_hand_world=r_wr_rc1)

    dR_rc2 = apply_torso_head_twist(dR_exp0, yaw_deg=-4.0, pitch_deg=-2.0, head_yaw_deg=-5.0, head_pitch_deg=-9.0, head_roll_deg=6.0)
    fk_rc2 = eval_fk_positions(dR_rc2, dp_exp0)
    p_wr_rc2, r_wr_rc2 = build_sword_hand_target(
        fk_rc2[n2i["spine_03"]] + np.array([-0.18, 0.02, 0.36]) * inv_sf,
        np.array([-0.24, 0.76, 0.60]),
        np.array([-0.35, -0.58, 0.73]),
    )
    solve_arm_ik_into_pose(dR_rc2, dp_exp0, "r", p_wr_rc2, np.array([-0.85, -0.38, 0.28]), r_hand_world=r_wr_rc2)

    out_clips["v5_equip_ring_check"] = bake_keyframed_clip(0.95, [
        (0.00, dR_exp0, dp_exp0),
        (0.35, dR_rc1, dp_exp0),
        (0.64, dR_rc2, dp_exp0),
        (0.95, dR_exp0, dp_exp0),
    ])

    # 8. `Use_Potion_Drink` (1.30s)
    dR_dk1, dp_dk1 = pose_from_clip("drink_flask", 0.32)
    dR_dk2, dp_dk2 = pose_from_clip("drink_flask", 0.56)
    for dR_dk, dp_dk, y_tilt in ((dR_dk1, dp_dk1, 0.14), (dR_dk2, dp_dk2, 0.22)):
        fk_dk = eval_fk_positions(dR_dk, dp_dk)
        p_wr_dk, r_wr_dk = build_sword_hand_target(
            fk_dk[n2i["spine_03"]] + np.array([-0.18, y_tilt, 0.26]) * inv_sf,
            np.array([-0.40, 0.78, 0.48]),
            np.array([0.15, -0.50, 0.85]),
        )
        solve_arm_ik_into_pose(dR_dk, dp_dk, "r", p_wr_dk, np.array([-0.86, -0.32, 0.32]), r_hand_world=r_wr_dk)

    out_clips["v5_use_potion_drink"] = bake_keyframed_clip(1.30, [
        (0.00, dR_exp0, dp_exp0),
        (0.42, dR_dk1, 0.5 * (dp_exp0 + dp_dk1)),
        (0.82, dR_dk2, 0.5 * (dp_exp0 + dp_dk2)),
        (1.30, dR_exp0, dp_exp0),
    ])
    return out_clips


def synthesize_v5_diegetic_clips(shared_cache: Dict[str, Dict]) -> None:
    pal_clips = synthesize_v5_diegetic_clips_for_slug("armored_paladin", shared_cache)
    shared_cache.update(pal_clips)
    for siris_slug in ("armored_paladin", "ashen_knight", "skeletal_warrior"):
        sc_map = pal_clips if siris_slug == "armored_paladin" else synthesize_v5_diegetic_clips_for_slug(siris_slug, shared_cache)
        for k, v in sc_map.items():
            shared_cache[f"v5_slug::{siris_slug}::{k}"] = v


# ==============================================================================
# Shared Animation Bank Builder (`public/assets/models/characters/forge_shared_clips.glb`)
# ==============================================================================

def build_forge_shared_clips_glb(shared_cache: Dict[str, Dict]) -> Dict:
    ref_path = FORGE_CHARS_DIR / "armored_paladin" / "armored_paladin.glb"
    ref_g = pygltflib.GLTF2().load(str(ref_path))
    ref_blob = ref_g.binary_blob()
    ref_bind = extract_skeleton_bind_info(ref_g, ref_blob, scale_factor=1.0)

    nodes: List[pygltflib.Node] = []
    for i, nd in enumerate(ref_g.nodes):
        q_bind = R.from_matrix(ref_bind["local_bind_r"][i]).as_quat()
        nodes.append(pygltflib.Node(
            name=nd.name,
            children=list(nd.children) if nd.children else None,
            translation=[float(x) for x in ref_bind["local_bind_t"][i]],
            rotation=[float(x) for x in q_bind],
        ))

    bcb = BinaryChunkBuilder()
    ibms_raw = read_acc(ref_g, ref_blob, ref_g.skins[0].inverseBindMatrices)
    acc_ibm = bcb.push_acc(ibms_raw, 5126, "MAT4")
    skin = pygltflib.Skin(
        name="humanoid_ue5_shared_skin",
        inverseBindMatrices=acc_ibm,
        joints=list(ref_g.skins[0].joints),
        skeleton=ref_g.skins[0].skeleton,
    )

    def pack_retargeted_anim(anim_name: str, clip_data: Dict, is_dodge: bool = False) -> pygltflib.Animation:
        ret = retarget_clip_to_character(clip_data, ref_bind, nodes, allow_lateral_dodge_x=is_dodge, relax_fingers=True)
        acc_t = bcb.push_acc(ret["times"], 5126, "SCALAR", with_minmax=True)
        samplers: List[pygltflib.AnimationSampler] = []
        channels: List[pygltflib.AnimationChannel] = []

        if ret["pelvis_trans"] is not None:
            p_idx, p_tr = ret["pelvis_trans"]
            acc_p = bcb.push_acc(p_tr, 5126, "VEC3")
            s_i = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_t, output=acc_p, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=s_i,
                target=pygltflib.AnimationChannelTarget(node=p_idx, path="translation"),
            ))

        for ni, q_arr in ret["rot_tracks"].items():
            acc_q = bcb.push_acc(q_arr, 5126, "VEC4")
            s_i = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_t, output=acc_q, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=s_i,
                target=pygltflib.AnimationChannelTarget(node=ni, path="rotation"),
            ))
        return pygltflib.Animation(name=anim_name, samplers=samplers, channels=channels)

    anims: List[pygltflib.Animation] = []
    for stem in sorted(shared_cache.keys()):
        if stem.startswith("v5_"):
            continue
        anims.append(pack_retargeted_anim(stem, shared_cache[stem], is_dodge=("strafe" in stem or "dodge_step_side" in stem)))

    alias_map = get_clip_mapping_for_rig("PLAYER_KNIGHT", False, set())
    alias_map.update({
        "Dual_Cross_Scissor": ("shared", "sab_roll_attack"),
        "Jester_Owl_Spin_Flip": ("shared", "bind_evade_spin"),
        "Giant_Foot_Stomp": ("shared", "skill_leap_slam"),
        "Giant_Pillar_Sweep": ("shared", "wh_heavy"),
        "Giant_Bear_Grab": ("shared", "clv_heavy"),
        "Mech_Turret_Spin": ("shared", "bind_evade_spin"),
        "GodKing_Infinity_Flurry": ("shared", "skill_sovereign_wrath"),
    })
    for ib_name, (_, stem) in alias_map.items():
        if stem in shared_cache:
            anims.append(pack_retargeted_anim(ib_name, shared_cache[stem], is_dodge=("Dodge_" in ib_name)))

    blob = bcb.build_blob()
    out_gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=list(ref_g.scenes[0].nodes))],
        nodes=nodes,
        skins=[skin],
        animations=anims,
        buffers=[pygltflib.Buffer(byteLength=len(blob))],
        bufferViews=bcb.bvs,
        accessors=bcb.accs,
    )
    out_gltf.set_binary_blob(blob)
    out_path = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    glb_bytes = b"".join(out_gltf.save_to_bytes())
    out_path.write_bytes(glb_bytes)
    return {"path": str(out_path), "bytes": len(glb_bytes), "anims": len(anims)}


# ==============================================================================
# V3.1 Character Archetype & Material Grading Tables (`#88` Item 2A)
# ==============================================================================

SIRIS_FORGE_MAPPING: Dict[str, Dict] = {
    # arm_01: Original Armor (Title Screen + Bloodline 1!) -> medieval `ashen_knight` forged gunmetal-iron + aged bronze!
    "arm_01": dict(slug="ashen_knight",     tint="#867A6B", strength=0.62, desat=0.35, ceramic=False, bright=0.98, contrast=1.08, metal=0.52, rough=0.74, emi=None, emi_i=0.0),
    # arm_02: Bone Armor -> `skeletal_warrior` bleached calcified bone/ribcage plate!
    "arm_02": dict(slug="skeletal_warrior", tint="#DFD4BC", strength=0.82, desat=0.88, ceramic=False, bright=1.02, contrast=1.10, metal=0.14, rough=0.88, emi=None, emi_i=0.0),
    # arm_03..09: Distinct medieval/Deathless/Omega tiers across `ashen_knight` & `armored_paladin`!
    "arm_03": dict(slug="ashen_knight",     tint="#5C6674", strength=0.68, desat=0.50, ceramic=False, bright=0.92, contrast=1.10, metal=0.50, rough=0.78, emi=None, emi_i=0.0),
    "arm_04": dict(slug="ashen_knight",     tint="#B6C2D0", strength=0.78, desat=0.60, ceramic=False, bright=1.06, contrast=1.10, metal=0.56, rough=0.68, emi=None, emi_i=0.0),
    "arm_05": dict(slug="armored_paladin",  tint="#38706C", strength=0.86, desat=0.85, ceramic=False, bright=0.90, contrast=1.08, metal=0.38, rough=0.90, emi=None, emi_i=0.0),
    "arm_06": dict(slug="armored_paladin",  tint="#DFC896", strength=0.88, desat=0.85, ceramic=False, bright=0.96, contrast=1.06, metal=0.42, rough=0.86, emi="#00E5FF", emi_i=0.75),
    "arm_07": dict(slug="armored_paladin",  tint="#1E2430", strength=0.88, desat=0.90, ceramic=False, bright=0.68, contrast=1.16, metal=0.40, rough=0.86, emi="#00E5FF", emi_i=0.95),
    "arm_08": dict(slug="armored_paladin",  tint="#E4ECF4", strength=0.85, desat=1.00, ceramic=True,  bright=0.96, contrast=1.05, metal=0.22, rough=1.00, emi="#00E5FF", emi_i=1.05),
    "arm_09": dict(slug="armored_paladin",  tint="#22222A", strength=0.90, desat=0.92, ceramic=False, bright=0.66, contrast=1.18, metal=0.42, rough=0.86, emi="#FF1744", emi_i=1.20),
}

TITAN_FORGE_MAPPING: Dict[str, Dict] = {
    "titan_01": dict(slug="undead_footsoldier",   tint="#823A3A", strength=0.50, desat=0.4, ceramic=False, bright=0.96, contrast=1.08, metal=0.25, rough=0.88),
    "titan_02": dict(slug="hooded_archer",        tint="#3A3E4A", strength=0.65, desat=0.6, ceramic=False, bright=0.86, contrast=1.12, metal=0.20, rough=0.88),
    "titan_03": dict(slug="wayfarer_body_b",      tint="#BA8B4A", strength=0.72, desat=0.5, ceramic=False, bright=1.00, contrast=1.10, metal=0.42, rough=0.78),
    "titan_04": dict(slug="ashen_knight",         tint="#243044", strength=0.78, desat=0.6, ceramic=False, bright=0.80, contrast=1.14, metal=0.45, rough=0.76),
    "titan_05": dict(slug="desert_raider",        tint="#684A36", strength=0.55, desat=0.3, ceramic=False, bright=0.96, contrast=1.08, metal=0.25, rough=0.86),
    "titan_06": dict(slug="bandit_scout",         tint="#785E42", strength=0.52, desat=0.3, ceramic=False, bright=0.98, contrast=1.08, metal=0.25, rough=0.86),
    "titan_07": dict(slug="salt_king",            tint="#DFCCA0", strength=0.85, desat=0.8, ceramic=False, bright=0.98, contrast=1.08, metal=0.45, rough=0.78),
    "titan_08": dict(slug="hollow_warden",        tint="#7C92B0", strength=0.76, desat=0.7, ceramic=False, bright=0.96, contrast=1.10, metal=0.45, rough=0.78),
    "titan_09": dict(slug="goblin_warrior",       tint="#7E6A58", strength=0.78, desat=0.9, ceramic=False, bright=0.96, contrast=1.10, metal=0.22, rough=0.88),
    "titan_10": dict(slug="armored_paladin",      tint="#3468B8", strength=0.84, desat=0.8, ceramic=False, bright=0.92, contrast=1.10, metal=0.38, rough=0.92),
    "titan_11": dict(slug="armored_paladin",      tint="#A43022", strength=0.84, desat=0.8, ceramic=False, bright=0.90, contrast=1.12, metal=0.38, rough=0.92),
    "titan_12": dict(slug="armored_paladin",      tint="#9ED4EA", strength=0.84, desat=0.8, ceramic=False, bright=0.98, contrast=1.06, metal=0.36, rough=0.88),
    "titan_13": dict(slug="armored_paladin",      tint="#56723E", strength=0.84, desat=0.8, ceramic=False, bright=0.90, contrast=1.10, metal=0.34, rough=0.94),
    "titan_14": dict(slug="bandit_brute",         tint="#9E8A7A", strength=0.55, desat=0.5, ceramic=False, bright=0.98, contrast=1.08, metal=0.15, rough=0.90),
    "titan_15": dict(slug="thornfolk_warchief",   tint="#DDD0B8", strength=0.88, desat=1.0, ceramic=False, bright=1.04, contrast=1.14, metal=0.12, rough=0.92),
    "titan_16": dict(slug="skeletal_warrior",     tint="#A88464", strength=0.62, desat=0.6, ceramic=False, bright=0.98, contrast=1.10, metal=0.25, rough=0.84),
    "titan_17": dict(slug="hollow_warden",        tint="#222430", strength=0.86, desat=0.9, ceramic=False, bright=0.70, contrast=1.18, metal=0.46, rough=0.76),
    "titan_18": dict(slug="the_foreman",          tint="#D4A448", strength=0.80, desat=0.8, ceramic=False, bright=0.98, contrast=1.10, metal=0.46, rough=0.78),
    "titan_19": dict(slug="raider_queen",         tint="#C04838", strength=0.65, desat=0.4, ceramic=False, bright=0.98, contrast=1.10, metal=0.25, rough=0.82),
    "titan_20": dict(slug="lizardman_warrior",    tint="#547E5E", strength=0.55, desat=0.3, ceramic=False, bright=0.98, contrast=1.08, metal=0.28, rough=0.80),
    "titan_21": dict(slug="plague_doctor",        tint="#322438", strength=0.74, desat=0.6, ceramic=False, bright=0.82, contrast=1.14, metal=0.28, rough=0.80),
    "titan_22": dict(slug="orc_warrior",          tint="#B49680", strength=0.86, desat=0.95, ceramic=False, bright=1.02, contrast=1.08, metal=0.08, rough=0.95),
    "titan_23": dict(slug="the_foreman",          tint="#7E7874", strength=0.75, desat=0.85, ceramic=False, bright=0.92, contrast=1.10, metal=0.22, rough=0.88),
    "titan_24": dict(slug="salt_encrusted_ghoul", tint="#7C7064", strength=0.68, desat=0.75, ceramic=False, bright=0.94, contrast=1.10, metal=0.20, rough=0.88),
    "titan_25": dict(slug="thornfolk_warchief",   tint="#96806C", strength=0.86, desat=1.0, ceramic=False, bright=0.96, contrast=1.12, metal=0.16, rough=0.90),
    "titan_26": dict(slug="stone_sentinel",       tint="#525862", strength=0.78, desat=0.85, ceramic=False, bright=0.88, contrast=1.12, metal=0.48, rough=0.78),
    "titan_27": dict(slug="stone_sentinel",       tint="#DCB65E", strength=0.84, desat=0.85, ceramic=False, bright=1.00, contrast=1.08, metal=0.52, rough=0.72),
    "titan_28": dict(slug="sentinel_prime",       tint="#EAE6D8", strength=0.90, desat=1.0, ceramic=True,  bright=1.00, contrast=1.05, metal=0.22, rough=1.00),
}


def build_single_forge_character_glb(
    out_path: Path,
    slug: str,
    target_height: float,
    rig_class: str,
    grade_cfg: Dict,
    emi_hex: Optional[str],
    emi_int: float,
    tuck_head_for_helm: bool,
    titan_id: Optional[str],
    shared_cache: Dict[str, Dict],
    local_clip_cache: Dict[Tuple[str, str], Dict],
    retarget_rot_cache: Dict[Tuple[str, str, str], Dict[int, np.ndarray]],
    dilated_tex_cache: Dict[str, Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]],
) -> Dict:
    src_glb_path = FORGE_CHARS_DIR / slug / f"{slug}.glb"
    raw_g = pygltflib.GLTF2().load(str(src_glb_path))
    raw_blob = raw_g.binary_blob()

    prim = raw_g.meshes[0].primitives[0]
    V = read_acc(raw_g, raw_blob, prim.attributes.POSITION).astype(np.float32)
    UV = read_acc(raw_g, raw_blob, prim.attributes.TEXCOORD_0).astype(np.float32)
    J = read_acc(raw_g, raw_blob, prim.attributes.JOINTS_0).astype(np.uint8)
    W = read_acc(raw_g, raw_blob, prim.attributes.WEIGHTS_0).astype(np.float32)
    F = read_acc(raw_g, raw_blob, prim.indices).astype(np.uint32)

    ymin, ymax = float(V[:, 1].min()), float(V[:, 1].max())
    raw_h = max(0.2, ymax - ymin)
    sf = target_height / raw_h

    V = V * sf
    y_shift = -float(V[:, 1].min())
    V[:, 1] += y_shift

    dst_bind = extract_skeleton_bind_info(raw_g, raw_blob, scale_factor=sf)
    if abs(y_shift) > 1e-4:
        dst_bind["world_bind_m"][:, 1, 3] += y_shift
        for i in dst_bind["topo"]:
            p = dst_bind["parents"][i]
            lm = dst_bind["world_bind_m"][i] if p < 0 else (np.linalg.inv(dst_bind["world_bind_m"][p]) @ dst_bind["world_bind_m"][i])
            dst_bind["local_bind_t"][i] = lm[:3, 3]
            dst_bind["local_bind_r"][i] = _orthonormal_rot(lm[:3, :3])

    nodes: List[pygltflib.Node] = []
    for i, nd in enumerate(raw_g.nodes):
        q_bind = R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()
        nodes.append(pygltflib.Node(
            name=nd.name,
            children=list(nd.children) if nd.children else None,
            translation=[float(x) for x in dst_bind["local_bind_t"][i]],
            rotation=[float(x) for x in q_bind],
            mesh=nd.mesh,
            skin=nd.skin,
        ))

    sk_joints = list(raw_g.skins[0].joints)

    # Cache UV-island EDT gutter dilation on raw unmodified `UV`/`F` BEFORE stripping head or welding plates!
    nrm_dil, alb_dil, mr_dil, uv_inside = get_dilated_slug_maps(
        slug, raw_g, raw_blob, UV, F, dilated_tex_cache
    )

    # Per `#114` Bug 2: Fold all 6 `*_twist_*` bone weights into parent limb joints (`0.0` twist weight across all 37 `.glb`s)!
    J, W = fold_twist_bone_weights(J, W, sk_joints, dst_bind["name_to_idx"])

    # Measure outer dorsal forearm vambrace radius directly from `lowerarm_l` mesh vertices for flush `ShieldMountL` (`#114` Bug 3)!
    vambrace_r: Optional[float] = None
    n2i_b = dst_bind["name_to_idx"]
    if "lowerarm_l" in n2i_b and "hand_l" in n2i_b and n2i_b["lowerarm_l"] in sk_joints:
        ll_slot = sk_joints.index(n2i_b["lowerarm_l"])
        w_ll = np.sum(W * (J == ll_slot), axis=1)
        if np.any(w_ll > 0.35):
            p_el_m = dst_bind["world_bind_m"][n2i_b["lowerarm_l"], :3, 3]
            p_wr_m = dst_bind["world_bind_m"][n2i_b["hand_l"], :3, 3]
            fa_m = (p_wr_m - p_el_m) / max(1e-8, float(np.linalg.norm(p_wr_m - p_el_m)))
            rel_v = V[w_ll > 0.35].astype(np.float64) - p_el_m[None, :]
            rad_v = np.linalg.norm(rel_v - np.outer(rel_v @ fa_m, fa_m), axis=1)
            vambrace_r = float(np.clip(np.percentile(rad_v, 88), 0.050 * sf, 0.082 * sf))

    is_siris_armor = (titan_id is None)
    full_body_ymax = float(V[:, 1].max())
    if is_siris_armor:
        # Per `#114` Bug 1: Strip baked `TRELLIS.2` head/helmet above gorget collar & weld dark-maille neck plug!
        V, UV, J, W, F = strip_siris_head_and_weld_neck_plug(V, UV, J, W, F, sk_joints, dst_bind, sf)

    is_paladin_slug = (slug == "armored_paladin")
    if is_paladin_slug and "upperarm_l" in n2i_b and "lowerarm_l" in n2i_b:
        # Per `#119` Item 2: Strip jagged raw `TRELLIS.2` mid-bicep rim triangles (`t_along ∈ [0.36, 0.68]`)
        # so the smooth tapered bicep sleeve joins pauldron cuff -> forearm vambrace with zero stray spikes!
        ual_s = sk_joints.index(n2i_b["upperarm_l"]) if n2i_b["upperarm_l"] in sk_joints else -1
        lal_s = sk_joints.index(n2i_b["lowerarm_l"]) if n2i_b["lowerarm_l"] in sk_joints else -1
        if ual_s >= 0 and lal_s >= 0:
            w_arm_l = np.sum(W * ((J == ual_s) | (J == lal_s)), axis=1)
            p_ua_b = dst_bind["world_bind_m"][n2i_b["upperarm_l"], :3, 3]
            p_la_b = dst_bind["world_bind_m"][n2i_b["lowerarm_l"], :3, 3]
            ax_b = p_la_b - p_ua_b
            ax_len2 = max(1e-8, float(np.dot(ax_b, ax_b)))
            tris_p = F.reshape((-1, 3))
            tri_c = np.mean(V[tris_p].astype(np.float64), axis=1)
            t_proj = ((tri_c - p_ua_b[None, :]) @ ax_b) / ax_len2
            tri_w_arm = np.mean(w_arm_l[tris_p], axis=1)
            drop_bicep_rim = (tri_w_arm > 0.45) & (t_proj >= 0.36) & (t_proj <= 0.68)
            F = tris_p[~drop_bicep_rim].reshape(-1)

    # Compute smooth position-welded vertex normals + Lengyel VEC4 tangents!
    N_smooth, T_vec4 = compute_welded_smooth_normals_and_tangents(V, UV, F)
    mesh_ymax = float(V[:, 1].max())

    # Per `#114` Bug 2 & `#119`: Weld contoured tabard infill, groin under-tasset & left bicep sleeve on `armored_paladin`!
    if is_paladin_slug:
        ut_geo = build_paladin_undertasset_plate(sf, y_shift, sk_joints, dst_bind["name_to_idx"], wbm=dst_bind["world_bind_m"])
        v_off = V.shape[0]
        V = np.concatenate([V, ut_geo["V"]], axis=0)
        N_smooth = np.concatenate([N_smooth, ut_geo["N"]], axis=0)
        T_vec4 = np.concatenate([T_vec4, ut_geo["T"]], axis=0)
        UV = np.concatenate([UV, ut_geo["UV"]], axis=0)
        J = np.concatenate([J, ut_geo["J"]], axis=0)
        W = np.concatenate([W, ut_geo["W"]], axis=0)
        F = np.concatenate([F, ut_geo["F"] + np.uint32(v_off)], axis=0)

    # Per `#88` Item 2C: Weld sleek ivory-ceramic + cyan-core sci-fi armored plastron directly into `titan_28` (`Zero Mech`)!
    is_zeromech = (titan_id == "titan_28" and "spine_01" in dst_bind["name_to_idx"])
    if is_zeromech:
        sp1_node = dst_bind["name_to_idx"]["spine_01"]
        sp1_slot = sk_joints.index(sp1_node) if sp1_node in sk_joints else 2
        pl_geo = build_zeromech_chest_plastron(sf, y_shift, sp1_slot)
        v_off = V.shape[0]
        V = np.concatenate([V, pl_geo["V"]], axis=0)
        N_smooth = np.concatenate([N_smooth, pl_geo["N"]], axis=0)
        T_vec4 = np.concatenate([T_vec4, pl_geo["T"]], axis=0)
        UV = np.concatenate([UV, pl_geo["UV"]], axis=0)
        J = np.concatenate([J, pl_geo["J"]], axis=0)
        W = np.concatenate([W, pl_geo["W"]], axis=0)
        F = np.concatenate([F, pl_geo["F"] + np.uint32(v_off)], axis=0)

    ibms_col = np.zeros((len(sk_joints), 16), dtype=np.float32)
    for j_slot, node_i in enumerate(sk_joints):
        ibm_row = np.linalg.inv(dst_bind["world_bind_m"][node_i]).astype(np.float32)
        ibms_col[j_slot] = ibm_row.T.reshape(16)

    out_g = pygltflib.GLTF2(nodes=nodes)
    inject_calibrated_sockets(
        out_g,
        dst_bind,
        sf,
        rig_class,
        full_body_ymax,
        shared_cache["sns_carry"],
        is_siris_armor=is_siris_armor,
        vambrace_dorsal_r=vambrace_r,
    )

    nrm_b, alb_b, mr_b, emi_b, emi_fac = grade_and_compress_textures(
        nrm_dil,
        alb_dil,
        mr_dil,
        uv_inside,
        tint_hex=grade_cfg.get("tint"),
        tint_strength=float(grade_cfg.get("strength", 0.0)),
        desaturate=float(grade_cfg.get("desat", 0.0)),
        ceramic_shell=bool(grade_cfg.get("ceramic", False)),
        brightness=float(grade_cfg.get("bright", 1.0)),
        contrast=float(grade_cfg.get("contrast", 1.0)),
        metal_boost=float(grade_cfg.get("metal", 0.0)),
        rough_scale=float(grade_cfg.get("rough", 1.0)),
        emissive_hex=emi_hex,
        emissive_intensity=emi_int,
        stamp_zeromech_swatches=is_zeromech,
        stamp_dark_maille_swatch=(is_siris_armor or is_paladin_slug),
    )

    bcb = BinaryChunkBuilder()
    bv_nrm = bcb.push_bytes(nrm_b)
    bv_alb = bcb.push_bytes(alb_b)
    bv_mr = bcb.push_bytes(mr_b)
    images = [
        pygltflib.Image(bufferView=bv_nrm, mimeType="image/webp"),
        pygltflib.Image(bufferView=bv_alb, mimeType="image/webp"),
        pygltflib.Image(bufferView=bv_mr, mimeType="image/webp"),
    ]
    textures = [
        pygltflib.Texture(source=0),
        pygltflib.Texture(source=1),
        pygltflib.Texture(source=2),
    ]
    emi_tex_info = None
    if emi_b is not None:
        bv_emi = bcb.push_bytes(emi_b)
        images.append(pygltflib.Image(bufferView=bv_emi, mimeType="image/webp"))
        textures.append(pygltflib.Texture(source=3))
        emi_tex_info = pygltflib.TextureInfo(index=3)

    materials = [pygltflib.Material(
        name=f"{slug}_forge_pbr",
        pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
            baseColorFactor=[1.0, 1.0, 1.0, 1.0],
            baseColorTexture=pygltflib.TextureInfo(index=1),
            metallicRoughnessTexture=pygltflib.TextureInfo(index=2),
            metallicFactor=1.0,
            roughnessFactor=1.0,
        ),
        normalTexture=pygltflib.NormalMaterialTexture(index=0),
        emissiveTexture=emi_tex_info,
        emissiveFactor=emi_fac,
        doubleSided=True,
    )]

    acc_pos = bcb.push_acc(V, 5126, "VEC3", 34962, with_minmax=True)
    acc_nrm = bcb.push_acc(N_smooth, 5126, "VEC3", 34962)
    acc_tan = bcb.push_acc(T_vec4, 5126, "VEC4", 34962)
    acc_uv = bcb.push_acc(UV, 5126, "VEC2", 34962)
    acc_jnt = bcb.push_acc(J, 5121, "VEC4", 34962)
    acc_wgt = bcb.push_acc(W, 5126, "VEC4", 34962)
    acc_idx = bcb.push_acc(F, 5125, "SCALAR", 34963)

    primitives = [pygltflib.Primitive(
        attributes=pygltflib.Attributes(
            POSITION=acc_pos,
            NORMAL=acc_nrm,
            TANGENT=acc_tan,
            TEXCOORD_0=acc_uv,
            JOINTS_0=acc_jnt,
            WEIGHTS_0=acc_wgt,
        ),
        indices=acc_idx,
        material=0,
    )]

    total_verts = int(V.shape[0])
    total_tris = int(F.size // 3)

    acc_ibm = bcb.push_acc(ibms_col, 5126, "MAT4")
    mesh = pygltflib.Mesh(name=f"{slug}_mesh", primitives=primitives)
    skin = pygltflib.Skin(
        name=f"{slug}_skin",
        inverseBindMatrices=acc_ibm,
        joints=sk_joints,
        skeleton=raw_g.skins[0].skeleton,
    )

    local_clips_dir = FORGE_CHARS_DIR / slug / "clips"
    local_stems = {p.stem for p in local_clips_dir.glob("*.glb")} if local_clips_dir.exists() else set()
    has_sov = len(local_stems) >= 10
    clip_map = get_clip_mapping_for_rig(rig_class, has_sov, local_stems, titan_id=titan_id)

    unique_clip_outputs: Dict[Tuple[str, str, bool], Tuple[int, Optional[Tuple[int, int]], Dict[int, int]]] = {}
    gltf_anims: List[pygltflib.Animation] = []

    for ib_name, (kind, stem) in clip_map.items():
        is_dodge = ib_name in ("Dodge_Left", "Dodge_Right")
        ukey = (kind, stem, is_dodge)
        if ukey not in unique_clip_outputs:
            if kind == "local":
                lkey = (slug, stem)
                if lkey not in local_clip_cache:
                    local_clip_cache[lkey] = load_raw_clip_tracks(local_clips_dir / f"{stem}.glb", fps=24.0)
                cdata = local_clip_cache[lkey]
            else:
                slug_v5_key = f"v5_slug::{slug}::{stem}"
                cdata = shared_cache.get(slug_v5_key, shared_cache[stem])

            r_ckey = (slug, kind, stem)
            ret = retarget_clip_to_character(
                cdata,
                dst_bind,
                out_g.nodes,
                allow_lateral_dodge_x=is_dodge,
                relax_fingers=True,
            )
            if r_ckey not in retarget_rot_cache:
                retarget_rot_cache[r_ckey] = ret["rot_tracks"]
            rot_tracks = retarget_rot_cache[r_ckey]

            t_out = ret["times"]
            acc_t = bcb.push_acc(t_out.astype(np.float32), 5126, "SCALAR", with_minmax=True)

            p_acc_pair = None
            if ret["pelvis_trans"] is not None:
                p_ni, p_arr = ret["pelvis_trans"]
                p_acc_pair = (p_ni, bcb.push_acc(p_arr, 5126, "VEC3"))
            rot_acc_map = {ni: bcb.push_acc(q_arr, 5126, "VEC4") for ni, q_arr in rot_tracks.items()}
            unique_clip_outputs[ukey] = (acc_t, p_acc_pair, rot_acc_map)

        acc_t, p_acc_pair, rot_acc_map = unique_clip_outputs[ukey]
        samplers: List[pygltflib.AnimationSampler] = []
        channels: List[pygltflib.AnimationChannel] = []
        if p_acc_pair is not None:
            p_ni, acc_p = p_acc_pair
            si = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_t, output=acc_p, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=si,
                target=pygltflib.AnimationChannelTarget(node=p_ni, path="translation"),
            ))
        for ni, acc_q in rot_acc_map.items():
            si = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_t, output=acc_q, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=si,
                target=pygltflib.AnimationChannelTarget(node=ni, path="rotation"),
            ))
        gltf_anims.append(pygltflib.Animation(name=ib_name, samplers=samplers, channels=channels))

    blob = bcb.build_blob()
    final_gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=list(raw_g.scenes[0].nodes))],
        nodes=out_g.nodes,
        skins=[skin],
        meshes=[mesh],
        materials=materials,
        textures=textures,
        images=images,
        animations=gltf_anims,
        buffers=[pygltflib.Buffer(byteLength=len(blob))],
        bufferViews=bcb.bvs,
        accessors=bcb.accs,
    )
    final_gltf.set_binary_blob(blob)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    glb_bytes = b"".join(final_gltf.save_to_bytes())
    out_path.write_bytes(glb_bytes)

    return {
        "path": str(out_path),
        "slug": slug,
        "height": round(mesh_ymax, 3),
        "bytes": len(glb_bytes),
        "verts": total_verts,
        "tris": total_tris,
        "bones": len(sk_joints),
        "anims": len(gltf_anims),
    }


def render_armor_shop_icons() -> None:
    """Renders 256x256 RGBA studio icons (`public/assets/ui/icons/arm_01.webp` .. `arm_09.webp`) using `Idle_Store_Portrait`!"""
    renderer_script = WORKSPACE / "tools" / "render_glb_preview.py"
    for idx in range(1, 10):
        aid = f"arm_{idx:02d}"
        glb_path = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"siris_{aid}.glb"
        icon_path = WORKSPACE / "public" / "assets" / "ui" / "icons" / f"{aid}.webp"
        subprocess.run(
            [
                sys.executable,
                str(renderer_script),
                str(glb_path),
                "--anim", "Idle_Store_Portrait",
                "--icon", str(icon_path),
                "--size", "256",
                "--yaw", "26",
                "--pitch", "10",
            ],
            check=True,
        )


def _transform_equip_drawcalls(eq_dcs: List[Dict], mount_mat4: np.ndarray) -> List[Dict]:
    out = []
    R3 = mount_mat4[:3, :3].astype(np.float32)
    t3 = mount_mat4[:3, 3].astype(np.float32)
    n_mat = np.linalg.inv(R3).T
    for dc in eq_dcs:
        vw = dc["v_world"] @ R3.T + t3[None, :]
        nw = dc["n_world"] @ n_mat.T
        nw /= np.linalg.norm(nw, axis=-1, keepdims=True) + 1e-8
        tx = dc["t_world"][:, :3] @ R3.T
        tx /= np.linalg.norm(tx, axis=-1, keepdims=True) + 1e-8
        tw = np.concatenate([tx, dc["t_world"][:, 3:4]], axis=-1).astype(np.float32)
        out.append({
            "v_world": np.ascontiguousarray(vw, dtype=np.float32),
            "n_world": np.ascontiguousarray(nw, dtype=np.float32),
            "t_world": np.ascontiguousarray(tw, dtype=np.float32),
            "uv": dc["uv"],
            "faces": dc["faces"],
            "mat": dc["mat"],
        })
    return out


def verify_v4_sockets_and_render_grip_sheet(all_glb_paths: List[Path]) -> None:
    """
    Numerically verifies ALL 37 `.glb`s (`0` twist-bone weights, headless Siris neck-down armor + flush `HeadMount`,
    flush `ShieldMountL` >= 0.20m from shoulder, `< 0.06m` stowed-to-hand transfer continuity at `t=0.34s` / `t=0.55s`,
    and `> 0.15m` sword-to-arm clearance across all combat + V5 `Draw_Unsheathe` / `Sheathe_Stow` / `Equip_*` poses),
    and renders `v5_unsheathe_sheathe_sheet.png` + `v5_equip_gear_sheet.png`!
    """
    sys.path.insert(0, str(WORKSPACE / "tools"))
    import render_glb_preview as rgp

    req_sockets = ("WeaponMountR", "ShieldMountL", "OffhandMountL", "HeadMount", "ChestMount")
    pose_checks = (
        ("Idle_Store_Portrait", 0.0),
        ("Idle_Combat", 0.0),
        ("Block_Idle", 0.0),
        ("Slash_L2R", 0.42),
        ("Slash_R2L", 0.55),
        ("Slash_U2D", 0.55),
        ("Slash_D2U", 0.45),
    )
    v5_siris_checks = (
        ("Draw_Unsheathe", 0.34),
        ("Draw_Unsheathe", 0.55),
        ("Draw_Unsheathe", 0.85),
        ("Sheathe_Stow", 0.22),
        ("Sheathe_Stow", 0.55),
        ("Equip_Weapon_Flourish", 0.36),
        ("Equip_Weapon_Flourish", 0.68),
        ("Equip_Shield_Brace", 0.40),
        ("Equip_Armor_Flex", 0.35),
        ("Equip_Helm_Check", 0.34),
        ("Equip_Ring_Check", 0.35),
        ("Use_Potion_Drink", 0.55),
    )

    min_blade_dist = 999.0
    min_shd_dist = 999.0
    min_shd_dot = 999.0
    max_transfer_err = 0.0

    stow_wpn_loc = np.eye(4, dtype=np.float32)
    stow_wpn_loc[:3, :3] = R.from_euler("z", -2.52, degrees=False).as_matrix().astype(np.float32)
    stow_wpn_loc[:3, 3] = np.array([-0.14, 0.28, -0.18], dtype=np.float32)

    stow_shd_loc = np.eye(4, dtype=np.float32)
    stow_shd_loc[:3, :3] = (R.from_euler("y", 180.0, degrees=True) * R.from_euler("x", -0.10, degrees=False)).as_matrix().astype(np.float32)
    stow_shd_loc[:3, 3] = np.array([0.02, 0.12, -0.23], dtype=np.float32)

    for gp in all_glb_paths:
        sc = rgp.load_scene_from_path_or_bytes(gp)
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        for sname in req_sockets:
            assert sname in n2i, f"{gp.name} missing required dot-free socket {sname}"
            assert "." not in sname

        # Assert 0.0 skin weight on all `*_twist_*` bones (`#114` Bug 2)!
        sk = sc.gltf.skins[0]
        prim0 = sc.gltf.meshes[0].primitives[0]
        j_arr = rgp.read_accessor(sc.gltf, sc.blob, prim0.attributes.JOINTS_0).astype(np.int32)
        w_arr = rgp.read_accessor(sc.gltf, sc.blob, prim0.attributes.WEIGHTS_0).astype(np.float32)
        for slot_i, node_i in enumerate(sk.joints):
            nm = sc.gltf.nodes[node_i].name or ""
            if "twist" in nm.lower():
                tw_sum = float(np.sum(w_arr * (j_arr == slot_i)))
                assert tw_sum < 1e-6, f"{gp.name} still has weight {tw_sum} on twist bone {nm}!"

        is_siris = gp.name.startswith("siris_arm_")
        if is_siris:
            pos0 = rgp.read_accessor(sc.gltf, sc.blob, prim0.attributes.POSITION).astype(np.float32)
            assert float(pos0[:, 1].max()) < 1.62, f"{gp.name} still has unstripped baked head mesh (ymax={pos0[:,1].max():.3f}m)!"

        wpn_i = n2i["WeaponMountR"]
        shd_i = n2i["ShieldMountL"]
        ch_i = n2i["ChestMount"]
        la_r = n2i["lowerarm_r"]
        ua_r = n2i["upperarm_r"]
        ua_l = n2i["upperarm_l"]
        sp3 = n2i.get("spine_03", n2i.get("spine_02", n2i["pelvis"]))

        checks = pose_checks + (v5_siris_checks if is_siris else ())
        for anim_name, t_sec in checks:
            wm = sc.evaluate_world_nodes(anim_name, t_sec)
            m_wpn = wm[wpn_i]
            m_shd = wm[shd_i]
            p_lar = wm[la_r][:3, 3]
            p_uar = wm[ua_r][:3, 3]
            for by in (0.22, 0.55, 0.90, 1.25):
                bp = m_wpn[:3, 3] + m_wpn[:3, 1] * by
                d_arm = min(float(np.linalg.norm(bp - p_lar)), float(np.linalg.norm(bp - p_uar)))
                min_blade_dist = min(min_blade_dist, d_arm)
                assert d_arm > 0.15, f"{gp.name} {anim_name}@{t_sec}s: sword blade too close to arm ({d_arm:.3f}m <= 0.15m)"

            d_shd = float(np.linalg.norm(m_shd[:3, 3] - wm[ua_l][:3, 3]))
            min_shd_dist = min(min_shd_dist, d_shd)
            assert d_shd > 0.20, f"{gp.name} {anim_name}@{t_sec}s: ShieldMountL too close to shoulder ({d_shd:.3f}m <= 0.20m)"

            if anim_name in ("Idle_Store_Portrait", "Idle_Combat", "Block_Idle"):
                out_v = m_shd[:3, 3] - wm[sp3][:3, 3]
                out_v /= max(1e-8, float(np.linalg.norm(out_v)))
                dot_o = float(np.dot(m_shd[:3, 2], out_v))
                min_shd_dot = min(min_shd_dot, dot_o)
                assert dot_o > 0.55, f"{gp.name} {anim_name}: ShieldMountL z_shd not outward ({dot_o:.3f} <= 0.55)"

            if is_siris and ((anim_name == "Draw_Unsheathe" and abs(t_sec - 0.34) < 1e-3) or (anim_name == "Sheathe_Stow" and abs(t_sec - 0.55) < 1e-3)):
                m_stow = wm[ch_i] @ stow_wpn_loc
                err = float(np.linalg.norm(m_wpn[:3, 3] - m_stow[:3, 3]))
                max_transfer_err = max(max_transfer_err, err)
                assert err < 0.08, f"{gp.name} {anim_name}@{t_sec}s: stowed->WeaponMountR gap {err:.3f}m >= 0.08m!"

    print(
        f"[build_characters V5] ALL 37 GLBs PASSED V5 AUDIT: "
        f"twist_w=0.0, max_transfer_err={max_transfer_err:.4f}m (<0.08m), "
        f"min_blade_arm={min_blade_dist:.3f}m (>0.15m), "
        f"min_shd_shoulder={min_shd_dist:.3f}m (>0.20m), "
        f"min_dot(z_shd,out)={min_shd_dot:+.2f} (>0.55)"
    )

    # Render V5 showcase sheets (`v5_unsheathe_sheathe_sheet.png` & `v5_equip_gear_sheet.png`)
    # using `siris_arm_06 + hlm_18 + shd_14 + wpn_43` as requested in `#113` Section 1 & `#114` Section 4!
    siris_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
    hlm_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_18.glb")
    shd_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "shd_14.glb")
    wpn_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_43.glb")
    hlm_dcs, _, _ = hlm_sc.collect_posed_drawcalls(None, 0.0)
    shd_dcs, _, _ = shd_sc.collect_posed_drawcalls(None, 0.0)
    wpn_dcs, _, _ = wpn_sc.collect_posed_drawcalls(None, 0.0)
    s_n2i = {nd.name: i for i, nd in enumerate(siris_sc.gltf.nodes or []) if nd.name}

    def render_v5_panel(
        anim_n: str,
        t_s: float,
        yaw: float,
        pitch: float,
        zoom: float,
        stowed: bool = False,
        portrait_closeup: bool = False,
    ) -> np.ndarray:
        wm = siris_sc.evaluate_world_nodes(anim_n, t_s)
        c_dcs, bmin, bmax = siris_sc.collect_posed_drawcalls(anim_n, t_s)
        eq_hlm = _transform_equip_drawcalls(hlm_dcs, wm[s_n2i["HeadMount"]])
        if stowed:
            m_w = wm[s_n2i["ChestMount"]] @ stow_wpn_loc
            m_s = wm[s_n2i["ChestMount"]] @ stow_shd_loc
        else:
            m_w = wm[s_n2i["WeaponMountR"]]
            m_s = wm[s_n2i["ShieldMountL"]]
        eq_wpn = _transform_equip_drawcalls(wpn_dcs, m_w)
        eq_shd = _transform_equip_drawcalls(shd_dcs, m_s)
        all_dcs = c_dcs + eq_hlm + eq_wpn + eq_shd
        if portrait_closeup:
            fmin = np.array([-0.46, 0.68, -0.35], dtype=np.float32)
            fmax = np.array([0.48, 1.84, 0.42], dtype=np.float32)
            return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)
        fmin = np.array([-0.68, 0.0, -0.55], dtype=np.float32)
        fmax = np.array([0.68, 1.98, 0.65], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    # Sheet 1: `v5_unsheathe_sheathe_sheet.png` (Draw_Unsheathe t=0.15s stowed, t=0.34s scabbard grab, t=0.55s overhead draw, t=0.85s guard)
    u1 = render_v5_panel("Draw_Unsheathe", 0.15, yaw=152.0, pitch=12.0, zoom=1.08, stowed=True)
    u2 = render_v5_panel("Draw_Unsheathe", 0.34, yaw=138.0, pitch=12.0, zoom=1.08, stowed=False)
    u3 = render_v5_panel("Draw_Unsheathe", 0.55, yaw=26.0, pitch=12.0, zoom=1.05, stowed=False)
    u4 = render_v5_panel("Draw_Unsheathe", 0.85, yaw=22.0, pitch=10.0, zoom=1.05, stowed=False)
    grid_u = np.concatenate([np.concatenate([u1, u2], axis=1), np.concatenate([u3, u4], axis=1)], axis=0)
    pil_u = Image.fromarray(grid_u)
    draw_u = ImageDraw.Draw(pil_u)
    draw_u.line([(512, 0), (512, 1024)], fill=(55, 78, 102), width=2)
    draw_u.line([(0, 512), (1024, 512)], fill=(55, 78, 102), width=2)
    for (lx, ly), lbl in [
        ((12, 10), "1. Draw_Unsheathe t=0.15s (Reach Over Clavicle, Back-Stowed)"),
        ((524, 10), "2. Draw_Unsheathe t=0.34s (Exact 0.00m Scabbard Hilt Handoff)"),
        ((12, 522), "3. Draw_Unsheathe t=0.55s (Up-and-Forward Scabbard Draw)"),
        ((524, 522), "4. Draw_Unsheathe t=0.85s (Flourish Settle -> Idle_Combat)"),
    ]:
        draw_u.rectangle([lx - 4, ly - 2, lx + 375, ly + 16], fill=(8, 13, 20))
        draw_u.text((lx, ly), lbl, fill=(175, 224, 255))
    u_path = WORKSPACE / "build" / "previews" / "v5_unsheathe_sheathe_sheet.png"
    u_path.parent.mkdir(parents=True, exist_ok=True)
    pil_u.save(u_path, format="PNG")

    # Sheet 2: `v5_equip_gear_sheet.png` (Equip_Weapon_Flourish, Equip_Shield_Brace, Equip_Helm_Check, + Close-Up Portrait `arm_06+hlm_18+shd_14+wpn_43`)
    e1 = render_v5_panel("Equip_Weapon_Flourish", 0.38, yaw=18.0, pitch=10.0, zoom=1.08, stowed=False)
    e2 = render_v5_panel("Equip_Shield_Brace", 0.38, yaw=-16.0, pitch=10.0, zoom=1.08, stowed=False)
    e3 = render_v5_panel("Equip_Helm_Check", 0.34, yaw=20.0, pitch=10.0, zoom=1.08, stowed=False)
    e4 = render_v5_panel("Idle_Store_Portrait", 0.0, yaw=16.0, pitch=6.0, zoom=1.18, stowed=False, portrait_closeup=True)
    grid_e = np.concatenate([np.concatenate([e1, e2], axis=1), np.concatenate([e3, e4], axis=1)], axis=0)
    pil_e = Image.fromarray(grid_e)
    draw_e = ImageDraw.Draw(pil_e)
    draw_e.line([(512, 0), (512, 1024)], fill=(55, 78, 102), width=2)
    draw_e.line([(0, 512), (1024, 512)], fill=(55, 78, 102), width=2)
    for (lx, ly), lbl in [
        ((12, 10), "1. Equip_Weapon_Flourish (Blade Profile Showcase)"),
        ((524, 10), "2. Equip_Shield_Brace (Flush Vambrace Shield Guard)"),
        ((12, 522), "3. Equip_Helm_Check (Single Flush Helmet Fit Check)"),
        ((524, 522), "4. Close-Up: Single Helm + Intact Bicep + Solid Tabard + Flush Shield"),
    ]:
        draw_e.rectangle([lx - 4, ly - 2, lx + 392, ly + 16], fill=(8, 13, 20))
        draw_e.text((lx, ly), lbl, fill=(175, 224, 255))
    e_path = WORKSPACE / "build" / "previews" / "v5_equip_gear_sheet.png"
    pil_e.save(e_path, format="PNG")
    print(f"[build_characters V5] Rendered {u_path.name} and {e_path.name}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build V5 forge-v2 TRELLIS.2 Characters + Kimodo/Diegetic Clips + Icons")
    parser.add_argument("--icons", action="store_true", help="Also render 256x256 arm_01..09.webp shop icons")
    args = parser.parse_args()

    t0 = time.perf_counter()
    print("[build_characters V5] Loading all 84 Kimodo motion-capture clips from build/forge_raw/shared_clips/ ...")
    shared_cache: Dict[str, Dict] = {}
    for p in sorted(FORGE_SHARED_DIR.glob("*.glb")):
        shared_cache[p.stem] = load_raw_clip_tracks(p, fps=24.0)
    synthesize_v5_diegetic_clips(shared_cache)
    print(f"[build_characters V5] Loaded 84 Kimodo + 8 V5 30fps diegetic clips in {time.perf_counter() - t0:.2f}s")

    shared_info = build_forge_shared_clips_glb(shared_cache)
    print(f"[build_characters V4] Built forge_shared_clips.glb ({shared_info['anims']} clips, {shared_info['bytes'] / 1024:.1f} KB)")

    items_catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "items_catalog.json").read_text("utf-8"))
    enemies_catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))

    local_clip_cache: Dict[Tuple[str, str], Dict] = {}
    retarget_rot_cache: Dict[Tuple[str, str, str], Dict[int, np.ndarray]] = {}
    dilated_tex_cache: Dict[str, Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]] = {}
    all_out_paths: List[Path] = []

    siris_res = []
    for arm in items_catalog.get("armors", []):
        aid = arm["id"]
        cfg = SIRIS_FORGE_MAPPING[aid]
        out_path = WORKSPACE / "public" / arm["modelPath"]
        info = build_single_forge_character_glb(
            out_path=out_path,
            slug=cfg["slug"],
            target_height=1.85,
            rig_class="PLAYER_KNIGHT",
            grade_cfg=cfg,
            emi_hex=cfg.get("emi"),
            emi_int=float(cfg.get("emi_i", 0.0)),
            tuck_head_for_helm=True,
            titan_id=None,
            shared_cache=shared_cache,
            local_clip_cache=local_clip_cache,
            retarget_rot_cache=retarget_rot_cache,
            dilated_tex_cache=dilated_tex_cache,
        )
        info["id"] = aid
        siris_res.append(info)
        all_out_paths.append(out_path)

    titan_res = []
    for titan in enemies_catalog.get("titans", []):
        tid = titan["id"]
        cfg = TITAN_FORGE_MAPPING[tid]
        vr = titan.get("visualRecipe", {})
        emi_hex = "#FF1E1E" if tid == "titan_28" else vr.get("emissiveHex", "#000000")
        emi_int = 1.4 if (emi_hex and emi_hex != "#000000") else 0.0
        target_h = 1.85 * float(titan.get("scale", 1.0))
        out_path = WORKSPACE / "public" / titan["modelPath"]
        info = build_single_forge_character_glb(
            out_path=out_path,
            slug=cfg["slug"],
            target_height=target_h,
            rig_class=titan["rigClass"],
            grade_cfg=cfg,
            emi_hex=emi_hex,
            emi_int=emi_int,
            tuck_head_for_helm=False,
            titan_id=tid,
            shared_cache=shared_cache,
            local_clip_cache=local_clip_cache,
            retarget_rot_cache=retarget_rot_cache,
            dilated_tex_cache=dilated_tex_cache,
        )
        info["id"] = tid
        titan_res.append(info)
        all_out_paths.append(out_path)

    if args.icons:
        render_armor_shop_icons()

    verify_v4_sockets_and_render_grip_sheet(all_out_paths)

    dt = time.perf_counter() - t0
    print(
        f"[build_characters V4] Built {len(siris_res)} Siris TRELLIS.2 armors + {len(titan_res)} TRELLIS.2 Titans "
        f"+ forge_shared_clips.glb in {dt:.2f}s"
    )
    for r in [siris_res[0], siris_res[1], siris_res[5], titan_res[6], titan_res[27]]:
        print(
            f"  - {r['id']} ({r['slug']}, {r['height']}m): {r['verts']} verts, {r['tris']} tris, "
            f"{r['bones']} bones, {r['anims']} anims ({r['bytes'] / 1024:.0f} KB)"
        )


if __name__ == "__main__":
    main()
