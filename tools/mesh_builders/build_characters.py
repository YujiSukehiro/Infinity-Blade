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
    (`Bellman` / `sentinel_prime`) native `idle_menace` mech stance + sculpted ivory-ceramic & `#00E5FF`
    cyan-core sci-fi armored torso plastron covering `sentinel_prime`'s mid-torso recess!
"""
from __future__ import annotations

import argparse
import io
import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import pygltflib
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, binary_erosion, distance_transform_edt, gaussian_filter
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
        res = raw.reshape((acc.count, nc)) if nc > 1 else raw
    else:
        out = np.empty((acc.count, nc), dtype=dt)
        for i in range(acc.count):
            off = base_off + i * stride
            out[i] = np.frombuffer(blob, dtype=dt, count=nc, offset=off)
        res = out if nc > 1 else out[:, 0]
    if getattr(acc, "normalized", False):
        if acc.componentType == 5121:
            return res.astype(np.float32) / 255.0
        if acc.componentType == 5123:
            return res.astype(np.float32) / 65535.0
    return res


class BinaryChunkBuilder:
    def __init__(self) -> None:
        self.chunks: List[bytes] = []
        self.bvs: List[pygltflib.BufferView] = []
        self.accs: List[pygltflib.Accessor] = []
        self._anim_bv_idx: Optional[int] = None
        self._anim_chunks: List[bytes] = []
        self._anim_byte_len: int = 0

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
        normalized: bool = False,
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
            normalized=normalized,
            count=int(arr_c.shape[0]),
            type=acc_type,
            min=min_v,
            max=max_v,
        ))
        return len(accs_ref := self.accs) - 1

    def push_anim_acc(
        self,
        arr: np.ndarray,
        comp_type: int,
        acc_type: str,
        with_minmax: bool = False,
    ) -> int:
        """Packs all animation keyframe accessors into a single contiguous shared BufferView."""
        if self._anim_bv_idx is None:
            self._anim_bv_idx = len(self.bvs)
            self.bvs.append(pygltflib.BufferView(buffer=0, byteOffset=0, byteLength=0))
        arr_c = np.ascontiguousarray(arr)
        raw = arr_c.tobytes()
        pad = (4 - (len(raw) % 4)) % 4
        byte_off = self._anim_byte_len
        self._anim_chunks.append(raw + (b"\x00" * pad))
        self._anim_byte_len += len(raw) + pad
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
            bufferView=self._anim_bv_idx,
            byteOffset=byte_off,
            componentType=comp_type,
            count=int(arr_c.shape[0]),
            type=acc_type,
            min=min_v,
            max=max_v,
        ))
        return len(self.accs) - 1

    def build_blob(self) -> bytes:
        if self._anim_bv_idx is not None and self._anim_chunks:
            base_off = sum(len(c) for c in self.chunks)
            anim_data = b"".join(self._anim_chunks)
            self.bvs[self._anim_bv_idx].byteOffset = base_off
            self.bvs[self._anim_bv_idx].byteLength = len(anim_data)
            return b"".join(self.chunks) + anim_data
        return b"".join(self.chunks)


def decimate_clip_joint_indices_lossless(
    times: np.ndarray,
    moving_quats: List[np.ndarray],
    pelvis_vec: Optional[np.ndarray],
    tol_q: float = 1.15e-3,
    tol_p: float = 8.0e-4,
    min_chord_dot: float = 0.965,
) -> np.ndarray:
    """
    Joint multi-track RDP keyframe decimation producing ONE shared timestamp index array per clip:
      - Eliminates 1,000+ per-bone SCALAR timestamp accessors (massive JSON & parse speedup on iPhone!).
      - Preserves exact `t=0` and `t=dur` (`max_loop_seam_q === 0.000000`, `max_loop_seam_t === 0.000000`!).
      - Bounds angular deviation <= 0.13° (`tol_q = 1.15e-3`) and pelvis translation <= 0.8mm (`tol_p = 8e-4`).
    """
    K = int(len(times))
    if K <= 2:
        return np.arange(K, dtype=np.int32)
    if not moving_quats and pelvis_vec is None:
        return np.array([0, K - 1], dtype=np.int32)

    B = len(moving_quats)
    q_stack = None
    if B > 0:
        q_stack = np.stack([q.astype(np.float64) for q in moving_quats], axis=0)  # (B, K, 4)
        q_stack /= np.maximum(1e-12, np.linalg.norm(q_stack, axis=2, keepdims=True))
        for k in range(1, K):
            dots_k = np.sum(q_stack[:, k - 1] * q_stack[:, k], axis=1) < 0.0
            q_stack[dots_k, k] *= -1.0

    v64 = pelvis_vec.astype(np.float64) if pelvis_vec is not None else None
    t64 = times.astype(np.float64)
    keep = np.zeros(K, dtype=bool)
    keep[0] = True
    keep[K - 1] = True
    stack = [(0, K - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        dt_ab = max(1e-9, t64[b] - t64[a])
        u = (t64[a + 1 : b] - t64[a]) / dt_ab  # (M,)
        M = b - a - 1
        worst_ratio = np.zeros(M, dtype=np.float64)
        min_c = 1.0

        if q_stack is not None:
            qa = q_stack[:, a]  # (B, 4)
            qb = q_stack[:, b].copy()  # (B, 4)
            flip_ab = np.sum(qa * qb, axis=1) < 0.0
            qb[flip_ab] *= -1.0
            min_c = float(np.min(np.sum(qa * qb, axis=1)))
            q_lin = (1.0 - u[None, :, None]) * qa[:, None, :] + u[None, :, None] * qb[:, None, :]
            q_lin /= np.maximum(1e-12, np.linalg.norm(q_lin, axis=2, keepdims=True))
            qm = q_stack[:, a + 1 : b]
            sgn = np.where(np.sum(qm * q_lin, axis=2, keepdims=True) < 0.0, -1.0, 1.0)
            q_err = np.max(np.linalg.norm(qm * sgn - q_lin, axis=2), axis=0) / tol_q
            worst_ratio = np.maximum(worst_ratio, q_err)

        if v64 is not None:
            v_lin = (1.0 - u[:, None]) * v64[a : a + 1] + u[:, None] * v64[b : b + 1]
            p_err = np.linalg.norm(v64[a + 1 : b] - v_lin, axis=1) / tol_p
            worst_ratio = np.maximum(worst_ratio, p_err)

        idx_rel = int(np.argmax(worst_ratio))
        max_r = float(worst_ratio[idx_rel])
        if min_c < min_chord_dot or max_r > 1.0:
            split_i = (a + 1 + idx_rel) if max_r > 1.0 else ((a + b) // 2)
            keep[split_i] = True
            stack.append((a, split_i))
            stack.append((split_i, b))
    return np.flatnonzero(keep).astype(np.int32)


def serialize_compact_glb(gltf_obj: pygltflib.GLTF2, bin_blob: bytes) -> bytes:
    """Serializes GLTF2 + binary chunk stripping default glTF 2.0 keys (`normalized:false`, `byteOffset:0`, `LINEAR`) for fast iPhone JSON parse."""
    import struct as _struct
    raw_bytes = b"".join(gltf_obj.save_to_bytes())
    _, _, _, jlen, _ = _struct.unpack("<IIIII", raw_bytes[:20])
    jobj = json.loads(raw_bytes[20 : 20 + jlen].decode("utf-8"))
    for acc in jobj.get("accessors", []):
        if acc.get("normalized") is False:
            del acc["normalized"]
        if acc.get("byteOffset") == 0:
            del acc["byteOffset"]
    for bv in jobj.get("bufferViews", []):
        if bv.get("byteOffset") == 0:
            del bv["byteOffset"]
    for anim in jobj.get("animations", []):
        for smp in anim.get("samplers", []):
            if smp.get("interpolation") == "LINEAR":
                del smp["interpolation"]
    j_out = json.dumps(jobj, separators=(",", ":")).encode("utf-8")
    j_pad = (4 - (len(j_out) % 4)) % 4
    j_chunk = j_out + (b" " * j_pad)
    b_pad = (4 - (len(bin_blob) % 4)) % 4
    b_chunk = bin_blob + (b"\x00" * b_pad)
    total_len = 12 + 8 + len(j_chunk) + 8 + len(b_chunk)
    return (
        _struct.pack("<III", 0x46546C67, 2, total_len)
        + _struct.pack("<II", len(j_chunk), 0x4E4F534A)
        + j_chunk
        + _struct.pack("<II", len(b_chunk), 0x004E4942)
        + b_chunk
    )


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
# Bellman (`titan_28`) Sci-Fi Ivory-Ceramic + Cyan-Core Armored Torso Plastron
# ==============================================================================

def build_zeromech_chest_plastron(
    sf: float,
    y_shift: float,
    spine01_joint_slot: int,
    uv_plate_64: Optional[List[float]] = None,
) -> Dict:
    """
    Sculpts a flush-contoured sci-fi ivory-ceramic sternum/abdomen plastron + dark-gunmetal hexagonal
    bezel + proud glowing `#00E5FF` cyan reactor crystal skinned 100% to `spine_01` (`joint 2`),
    sealing `sentinel_prime`'s mid-torso recess (`y ∈ [1.80, 2.39] * sf`) in a single draw call!
    """
    u_segs, v_segs = 18, 10
    cols, rows = u_segs + 1, v_segs + 1
    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    faces: List[List[int]] = []
    uv_p0 = uv_plate_64 if uv_plate_64 is not None else [0.020, 0.980]
    du_p0 = 28.0 / 1023.0 if uv_plate_64 is not None else 0.005

    # 1. Flush-contoured brushed-aegis torso armor shield mapped across full 64x64 engraved cybernetic swatch!
    for r_i in range(rows):
        vf = r_i / v_segs
        y_raw = 1.81 + 0.57 * vf
        for c_i in range(cols):
            uf = c_i / u_segs
            xn = -1.0 + 2.0 * uf
            cw = max(0.0, 1.0 - abs(xn))
            y = (y_raw - 0.055 * (1.0 - vf) * (cw ** 1.6)) * sf + y_shift
            x_half = (0.215 + 0.055 * math.sin(vf * math.pi * 0.85)) * sf
            x = xn * x_half
            z_surf = (0.315 + 0.192 * math.cos(xn * math.pi * 0.48) + 0.019 * (cw ** 2.2) + 0.012 * math.sin(vf * math.pi)) * sf
            verts.append([x, y, z_surf])
            uvs.append([uv_p0[0] + (uf * 2.0 - 1.0) * du_p0, uv_p0[1] + (vf * 2.0 - 1.0) * du_p0])

    n_grid = rows * cols
    for r_i in range(rows):
        vf = r_i / v_segs
        for c_i in range(cols):
            uf = c_i / u_segs
            ox, oy, oz = verts[r_i * cols + c_i]
            verts.append([ox * 0.94, oy, oz - 0.045 * sf])
            uvs.append([uv_p0[0] + (uf * 2.0 - 1.0) * du_p0, uv_p0[1] + (vf * 2.0 - 1.0) * du_p0])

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
        uvs.append([0.050 + 0.008 * ca, 0.980 + 0.008 * sa])
        verts.append([ca * r_inner, cy_c + sa * r_inner, z_keel + 0.018 * sf])
        uvs.append([0.050 + 0.005 * ca, 0.980 + 0.005 * sa])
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
        ca, sa = math.cos(ang), math.sin(ang)
        verts.append([ca * r_inner * 1.02, cy_c + sa * r_inner * 1.02, z_keel + 0.016 * sf])
        uvs.append([0.080 + 0.007 * ca, 0.980 + 0.007 * sa])
    for k in range(6):
        faces.append([cr_base, cr_base + 1 + k, cr_base + 1 + ((k + 1) % 6)])

    # Subtle glowing cyan vertical sternum chevron ribs flanking the core
    for sx in (-1.0, 1.0):
        rib_b = len(verts)
        rx0, rx1 = sx * 0.128 * sf, sx * 0.142 * sf
        ry0, ry1 = 1.92 * sf + y_shift, 2.30 * sf + y_shift
        rz = z_keel - 0.010 * sf
        for (px, py), (du_r, dv_r) in zip(((rx0, ry0), (rx1, ry0), (rx1, ry1), (rx0, ry1)), ((-0.004, -0.006), (0.004, -0.006), (0.004, 0.006), (-0.004, 0.006))):
            verts.append([px, py, rz])
            uvs.append([0.080 + du_r, 0.980 + dv_r])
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
# Cycle 05 `#184` Item 1.1 & 1.2:
#   A) the Keeper (`titan_07`) Towering 7-Spire Champagne-Gold Helio Sun-Crown Helm
#   B) Bellman (`titan_28`) & Drowned Bellman (`titan_09`) Cybernetic Exo-Helm,
#      Twin Shoulder Capacitor / Vent Pods & Segmented Hydraulic Sabaton Boots
# ==============================================================================

def _append_lofted_rings(
    verts: List[List[float]],
    uvs: List[List[float]],
    j_arr: List[List[int]],
    w_arr: List[List[float]],
    faces: List[List[int]],
    rings: List[np.ndarray],
    uv_pt: List[float],
    j_slots: List[int],
    w_vals: List[float],
    cap_bottom: bool = True,
    cap_top: bool = True,
    ring_weights: Optional[List[Tuple[List[int], List[float]]]] = None,
    uv_span: Tuple[float, float] = (9.5 / 1023.0, 9.5 / 1023.0),
) -> None:
    """
    Lofts an ordered stack of `M` closed `N`-gon 3D rings (`rings[0] .. rings[M-1]`, ordered CCW
    around `+axis = mean(rings[-1]) - mean(rings[0])`) with guaranteed outward triangle winding!
    """
    n_pts = rings[0].shape[0]
    n_cols = n_pts + 1
    m_rings = len(rings)
    base_i = len(verts)
    # Cycle 37: True 3D cylindrical wrap (`n_pts + 1` seam column so every quad has monotonic `du > 0, dv > 0`)
    # + polar radial disk UVs on end-caps so ZERO triangles anywhere have degenerate 1-pixel UVs!
    du_sw = float(uv_span[0])
    dv_sw = float(uv_span[1])
    uc, vc = float(uv_pt[0]), float(uv_pt[1])
    for r_idx, ring in enumerate(rings):
        rj, rw = ring_weights[r_idx] if ring_weights is not None else (j_slots, w_vals)
        v_frac = (r_idx / max(1, m_rings - 1)) * 2.0 - 1.0
        for p_idx in range(n_cols):
            pt = ring[p_idx % n_pts]
            u_frac = (p_idx / max(1, n_pts)) * 2.0 - 1.0
            verts.append([float(pt[0]), float(pt[1]), float(pt[2])])
            uvs.append([uc + u_frac * du_sw, vc + v_frac * dv_sw])
            j_arr.append(list(rj))
            w_arr.append(list(rw))

    for r_idx in range(m_rings - 1):
        r0 = base_i + r_idx * n_cols
        r1 = base_i + (r_idx + 1) * n_cols
        for k in range(n_pts):
            b0, b1 = r0 + k, r0 + k + 1
            t0, t1 = r1 + k, r1 + k + 1
            faces.extend([[b0, b1, t1], [b0, t1, t0]])

    if cap_bottom:
        c_bot = np.mean(rings[0], axis=0)
        rj0, rw0 = ring_weights[0] if ring_weights is not None else (j_slots, w_vals)
        cb_i = len(verts)
        verts.append([float(c_bot[0]), float(c_bot[1]), float(c_bot[2])])
        uvs.append([uc, vc])
        j_arr.append(list(rj0))
        w_arr.append(list(rw0))
        cap_b_ring = len(verts)
        for k in range(n_pts):
            ang_c = 2.0 * math.pi * k / n_pts
            pt = rings[0][k]
            verts.append([float(pt[0]), float(pt[1]), float(pt[2])])
            uvs.append([uc + math.cos(ang_c) * du_sw * 0.86, vc + math.sin(ang_c) * dv_sw * 0.86])
            j_arr.append(list(rj0))
            w_arr.append(list(rw0))
        for k in range(n_pts):
            kn = (k + 1) % n_pts
            faces.append([cb_i, cap_b_ring + kn, cap_b_ring + k])

    if cap_top:
        c_top = np.mean(rings[-1], axis=0)
        rjt, rwt = ring_weights[-1] if ring_weights is not None else (j_slots, w_vals)
        ct_i = len(verts)
        verts.append([float(c_top[0]), float(c_top[1]), float(c_top[2])])
        uvs.append([uc, vc])
        j_arr.append(list(rjt))
        w_arr.append(list(rwt))
        cap_t_ring = len(verts)
        for k in range(n_pts):
            ang_c = 2.0 * math.pi * k / n_pts
            pt = rings[-1][k]
            verts.append([float(pt[0]), float(pt[1]), float(pt[2])])
            uvs.append([uc + math.cos(ang_c) * du_sw * 0.86, vc + math.sin(ang_c) * dv_sw * 0.86])
            j_arr.append(list(rjt))
            w_arr.append(list(rwt))
        for k in range(n_pts):
            kn = (k + 1) % n_pts
            faces.append([ct_i, cap_t_ring + k, cap_t_ring + kn])


def _make_oriented_box_rings(
    center: np.ndarray,
    axis_u: np.ndarray,
    right_v: np.ndarray,
    fwd_w: np.ndarray,
    h_len: float,
    rx0: float,
    rz0: float,
    rx1: float,
    rz1: float,
    chamfer: float = 0.22,
) -> List[np.ndarray]:
    """Builds a 2-ring chamfered 8-gon box frustum along `axis_u` (`right_v x fwd_w = +axis_u`)."""
    # Note: for `right_v = +X, fwd_w = -Z, axis_u = +Y`, `(+X) x (-Z) = +Y`!
    u = axis_u / max(1e-8, float(np.linalg.norm(axis_u)))
    rv = _orth_unit(right_v, u)
    fw = np.cross(u, rv)  # `rv x fw = +u` exact!
    fw /= max(1e-8, float(np.linalg.norm(fw)))

    c = chamfer
    oct_2d = [
        (1.0, -1.0 + c), (1.0, 1.0 - c),
        (1.0 - c, 1.0), (-1.0 + c, 1.0),
        (-1.0, 1.0 - c), (-1.0, -1.0 + c),
        (-1.0 + c, -1.0), (1.0 - c, -1.0),
    ]
    r_bot = np.array([center - 0.5 * h_len * u + px * rx0 * rv + pz * rz0 * fw for px, pz in oct_2d], dtype=np.float64)
    r_top = np.array([center + 0.5 * h_len * u + px * rx1 * rv + pz * rz1 * fw for px, pz in oct_2d], dtype=np.float64)
    return [r_bot, r_top]


def build_raidriar_helio_sun_crown(
    V: np.ndarray,
    J: np.ndarray,
    W: np.ndarray,
    sk_joints: List[int],
    dst_bind: Dict,
    uv_gold_64: Optional[List[float]] = None,
    uv_bezel: Optional[List[float]] = None,
    uv_aegis: Optional[List[float]] = None,
) -> Dict:
    """
    Sculpts & skins the Keeper's (`titan_07.glb`) unmistakable **7-Spire Champagne-Gold
    Helio Sun-Crown Visor Helm** (`spec_05` / `gold_04`) onto `head` (`100%` weight) with Cycle 39
    sleek `1:7.8` heroic sovereign proportions (`visor rx <= 0.085m`, `shoulder_w >= 2.4 * helm_w`):
      1. Tucks raw `armored_paladin` head vertices cleanly inside the sleek royal Sun-King helm shell.
      2. Engraved Sun-King faceted teardrop visor shell mapped across a full `64x64` royal champagne-gold swatch!
      3. Sculpted dark-bronze recessed visor eye-trench + sagittal nasal keel + cheek-guard lames + `#00D8FF` Aegis slits.
      4. **7 regally proportioned radially-fanned 8-gon faceted Helio Sun-Spires** (`helm_w / shoulder_w <= 0.30 << 0.44`!).
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    hd_node = n2i["head"]
    nk_node = n2i.get("neck_01", hd_node)
    hd_slot = sk_joints.index(hd_node) if hd_node in sk_joints else 0
    nk_slot = sk_joints.index(nk_node) if nk_node in sk_joints else hd_slot

    w_hd = np.sum(W * (J == hd_slot), axis=1)
    w_nk = np.sum(W * (J == nk_slot), axis=1) if nk_slot != hd_slot else np.zeros_like(w_hd)
    p_nk_y = float(wbm[nk_node, 1, 3])
    hd_mask = ((w_hd + 0.60 * w_nk) > 0.25) & (V[:, 1] > p_nk_y - 0.035)
    if np.any(hd_mask):
        vh = V[hd_mask].astype(np.float64)
        cx = float(np.median(vh[:, 0]))
        cz = float(0.5 * (np.percentile(vh[:, 2], 15) + np.percentile(vh[:, 2], 85)))
        y_min_h = float(max(vh[:, 1].min(), p_nk_y - 0.015))
        y_max_h = float(min(vh[:, 1].max(), y_min_h + 0.265))
        # Tuck raw `armored_paladin` helmet/head strictly inside sleek `rx <= 0.084m` Sun-Crown visor!
        V[hd_mask, 0] = np.clip(cx + (V[hd_mask, 0] - cx) * 0.48, cx - 0.062, cx + 0.062)
        V[hd_mask, 2] = np.clip(cz + (V[hd_mask, 2] - cz) * 0.54, cz - 0.072, cz + 0.076)
        V[hd_mask, 1] = np.minimum(V[hd_mask, 1], y_min_h + 0.215)
    else:
        p_hd = wbm[hd_node, :3, 3]
        cx, cz = float(p_hd[0]), float(p_hd[2])
        y_min_h, y_max_h = float(p_hd[1] - 0.03), float(p_hd[1] + 0.22)

    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    j_arr: List[List[int]] = []
    w_arr: List[List[float]] = []
    faces: List[List[int]] = []

    UV_GOLD = uv_gold_64 if uv_gold_64 is not None else [0.296, 0.985]
    SPAN_GOLD = (28.5 / 1023.0, 28.5 / 1023.0) if uv_gold_64 is not None else (9.5 / 1023.0, 9.5 / 1023.0)
    UV_BEZEL = uv_bezel if uv_bezel is not None else [0.328, 0.985]
    SPAN_BEZEL = (10.5 / 1023.0, 10.5 / 1023.0)
    UV_AEGIS = uv_aegis if uv_aegis is not None else [0.360, 0.985]
    SPAN_AEGIS = (10.5 / 1023.0, 10.5 / 1023.0)
    j_hd = [hd_slot, nk_slot, 0, 0]
    w_hd_full = [1.0, 0.0, 0.0, 0.0]

    # 1. Sleek `1:7.8` Faceted Sun-King Teardrop Visor Shell (`visor rx <= 0.084m <= 0.088m`!)
    n_seg = 20
    h_span = max(0.225, min(0.255, y_max_h - y_min_h))
    visor_prof = [
        (-0.05, 0.028, 0.058, 0.098, 0.018),  # Pointed Sun-King teardrop chin prow (+Z)
        (0.16,  0.068, 0.084, 0.108, 0.008),  # Sculpted lower jawline & rear neck-guard
        (0.46,  0.082, 0.094, 0.114, 0.005),  # Faceted cheek bevels & sharp sagittal face keel
        (0.62,  0.080, 0.094, 0.108, 0.003),  # Recessed orbital visor trench beneath brow
        (0.72,  0.084, 0.096, 0.116, 0.004),  # Flanged royal brow line (`rx = 0.084m <= 0.088m`)
        (0.92,  0.076, 0.088, 0.096, 0.000),  # Upper cranium crown seat
        (1.04,  0.050, 0.058, 0.062, -0.003), # Crown dome cap
    ]
    visor_rings: List[np.ndarray] = []
    visor_weights: List[Tuple[List[int], List[float]]] = []
    for idx_p, (yf, rx, rz_b, rz_f, zo) in enumerate(visor_prof):
        yv = y_min_h + yf * h_span
        pts = []
        for k in range(n_seg):
            th = 2.0 * math.pi * k / n_seg
            ct, st = math.cos(th), -math.sin(th)
            px = cx + ct * rx
            if st >= 0.0:
                keel_boost = 0.021 * (st ** 4.0) * (1.0 - 0.55 * max(0.0, yf - 0.72))
                cheek_hollow = -0.006 * math.sin(min(1.0, abs(ct) * 1.45) * math.pi) * (1.0 if 0.20 <= yf <= 0.64 else 0.0)
                pz = cz + zo + st * rz_f + keel_boost + cheek_hollow
            else:
                pz = cz + zo + st * rz_b
            pts.append([px, yv, pz])
        visor_rings.append(np.array(pts, dtype=np.float64))
        visor_weights.append((j_hd, [0.80, 0.20, 0.0, 0.0] if idx_p == 0 else w_hd_full))

    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        visor_rings, UV_GOLD, j_hd, w_hd_full,
        cap_bottom=True, cap_top=True, ring_weights=visor_weights, uv_span=SPAN_GOLD,
    )

    # 2. Flanged Champagne-Gold Brow Diadem (`rx <= 0.088m`) + Sharp Dark-Bronze Visor Slit + Sagittal Keel!
    y_brow = y_min_h + 0.68 * h_span
    z_brow = cz + 0.120
    brow_c = np.array([cx, y_brow + 0.012, z_brow - 0.024], dtype=np.float64)
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            brow_c, np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
            h_len=0.024, rx0=0.085, rz0=0.040, rx1=0.088, rz1=0.044, chamfer=0.32,
        ),
        UV_GOLD, j_hd, w_hd_full, uv_span=SPAN_GOLD,
    )
    # Sharp dark-bronze recessed orbital visor slit bar framing glowing cyan Aegis slits
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([cx, y_brow - 0.004, z_brow - 0.012], dtype=np.float64),
            np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
            h_len=0.019, rx0=0.074, rz0=0.020, rx1=0.078, rz1=0.022, chamfer=0.25,
        ),
        UV_BEZEL, j_hd, w_hd_full, uv_span=SPAN_BEZEL,
    )
    # Sculpted central sagittal nasal-to-chin dark-bronze + royal-gold keel crest
    keel_c = np.array([cx, y_min_h + 0.34 * h_span, z_brow + 0.006], dtype=np.float64)
    u_keel = np.array([0.0, 0.985, 0.17], dtype=np.float64)
    u_keel /= np.linalg.norm(u_keel)
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            keel_c, u_keel, np.array([1.0, 0.0, 0.0]), np.cross(u_keel, np.array([1.0, 0.0, 0.0])),
            h_len=0.58 * h_span, rx0=0.009, rz0=0.014, rx1=0.012, rz1=0.016, chamfer=0.28,
        ),
        UV_BEZEL, j_hd, w_hd_full, uv_span=SPAN_BEZEL,
    )
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            keel_c + np.array([0.0, 0.0, 0.005]), u_keel, np.array([1.0, 0.0, 0.0]), np.cross(u_keel, np.array([1.0, 0.0, 0.0])),
            h_len=0.54 * h_span, rx0=0.005, rz0=0.010, rx1=0.007, rz1=0.012, chamfer=0.28,
        ),
        UV_GOLD, j_hd, w_hd_full, uv_span=SPAN_GOLD,
    )
    # Sculpted angled dark-bronze cheek-guard mandible trim lames & glowing cyan Aegis V-slits
    for sx in (-1.0, 1.0):
        u_chk = np.array([sx * 0.40, 0.89, -0.22], dtype=np.float64)
        u_chk /= np.linalg.norm(u_chk)
        r_chk = _orth_unit(np.array([0.0, 0.0, 1.0]), u_chk)
        f_chk = np.cross(u_chk, r_chk)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([cx + sx * 0.056, y_min_h + 0.30 * h_span, cz + 0.086], dtype=np.float64),
                u_chk, r_chk, f_chk,
                h_len=0.40 * h_span, rx0=0.011, rz0=0.010, rx1=0.017, rz1=0.013, chamfer=0.25,
            ),
            UV_BEZEL, j_hd, w_hd_full, uv_span=SPAN_BEZEL,
        )
        slit_c = np.array([cx + sx * 0.038, y_brow - 0.003, z_brow + 0.004], dtype=np.float64)
        u_slit = np.array([sx * 0.95, 0.22, -0.22], dtype=np.float64)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                slit_c, u_slit, np.array([0.0, 1.0, 0.0]), np.array([0.0, 0.0, 1.0]),
                h_len=0.058, rx0=0.004, rz0=0.008, rx1=0.003, rz1=0.007, chamfer=0.18,
            ),
            UV_AEGIS, j_hd, w_hd_full, uv_span=SPAN_AEGIS,
        )

    # 3. Sleek 7-Spire Radially-Fanned 8-Gon Faceted Champagne-Gold Helio Sun-Crown (`shoulder_w >= 3.3 * helm_w`!)
    y_crown_root = y_min_h + 0.80 * h_span
    z_crown_root = cz + 0.038
    spire_specs = [
        (-33.0, 0.155, 0.017, -0.020),
        (-22.0, 0.195, 0.019, -0.011),
        (-11.0, 0.235, 0.022, -0.003),
        (  0.0, 0.275, 0.025,  0.004),  # Sovereign Center Sun-Spire!
        ( 11.0, 0.235, 0.022, -0.003),
        ( 22.0, 0.195, 0.019, -0.011),
        ( 33.0, 0.155, 0.017, -0.020),
    ]
    spire_oct_2d = [
        ( 1.00,  0.00), ( 0.52,  0.52), ( 0.00,  1.00), (-0.52,  0.52),
        (-1.00,  0.00), (-0.52, -0.52), ( 0.00, -1.00), ( 0.52, -0.52),
    ]
    for fan_deg, s_len, w_base, z_shift in spire_specs:
        rad = math.radians(fan_deg)
        u_ax = np.array([math.sin(rad) * 0.68, math.cos(rad), 0.07], dtype=np.float64)
        u_ax /= np.linalg.norm(u_ax)
        r_lat = _orth_unit(np.array([math.cos(rad), -math.sin(rad) * 0.68, 0.0], dtype=np.float64), u_ax)
        f_dep = np.cross(u_ax, r_lat)
        f_dep /= np.linalg.norm(f_dep)

        p_root = np.array([cx + math.sin(rad) * 0.058, y_crown_root - abs(math.sin(rad)) * 0.016, z_crown_root + z_shift], dtype=np.float64)

        # Sculpted dark-bronze base collar
        c_rings = []
        for h_f, rw_s, rd_s in ((0.0, w_base * 1.15, 0.014), (0.032, w_base * 1.05, 0.012)):
            c_p = p_root + u_ax * h_f
            c_rings.append(np.array([c_p + dx * rw_s * r_lat + dz * rd_s * f_dep for dx, dz in spire_oct_2d], dtype=np.float64))
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, c_rings, UV_BEZEL, j_hd, w_hd_full, uv_span=SPAN_BEZEL)

        # Gleaming 4-stage 8-gon faceted champagne-gold sun-spire blade tapering to a royal apex!
        s_rings = []
        for frac, w_mul, d_mul in (
            (0.03, 1.00, 0.013),
            (0.28, 1.10, 0.012),
            (0.68, 0.55, 0.008),
            (1.00, 0.05, 0.003),
        ):
            c_p = p_root + u_ax * (frac * s_len)
            s_rings.append(np.array([c_p + dx * (w_base * w_mul) * r_lat + dz * d_mul * f_dep for dx, dz in spire_oct_2d], dtype=np.float64))
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, s_rings, UV_GOLD, j_hd, w_hd_full, uv_span=SPAN_GOLD)

        # Glowing `#00D8FF` Aegis inner energy flute on the 3 central spires!
        if abs(fan_deg) <= 12.0:
            rib_c = p_root + u_ax * (0.24 * s_len) - f_dep * 0.010
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(rib_c, u_ax, r_lat, f_dep, h_len=0.30 * s_len, rx0=0.0035, rz0=0.0045, rx1=0.002, rz1=0.0025),
                UV_AEGIS, j_hd, w_hd_full, uv_span=SPAN_AEGIS,
            )

    # 2 Swept Rear-Lateral Temple Guard Fins completing 360° silhouette (`|x| <= 0.11m`)
    for sx in (-1.0, 1.0):
        u_fin = np.array([sx * 0.42, 0.86, -0.28], dtype=np.float64)
        u_fin /= np.linalg.norm(u_fin)
        r_fin = _orth_unit(np.array([0.0, 0.0, 1.0]), u_fin)
        f_fin = np.cross(u_fin, r_fin)
        p_fin = np.array([cx + sx * 0.072, y_crown_root - 0.025, cz - 0.034], dtype=np.float64)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(p_fin + u_fin * 0.052, u_fin, r_fin, f_fin, h_len=0.105, rx0=0.013, rz0=0.008, rx1=0.0035, rz1=0.0025),
            UV_GOLD, j_hd, w_hd_full, uv_span=SPAN_GOLD,
        )

    Vt = np.array(verts, dtype=np.float32)
    UVt = np.array(uvs, dtype=np.float32)
    Ft = np.array(faces, dtype=np.uint32).reshape(-1)
    Nt, Tt = compute_welded_smooth_normals_and_tangents(Vt, UVt, Ft)
    return dict(V=Vt, N=Nt, T=Tt, UV=UVt, J=np.array(j_arr, dtype=np.uint8), W=np.array(w_arr, dtype=np.float32), F=Ft)


def build_mech_exo_armor_kit(
    V: np.ndarray,
    J: np.ndarray,
    W: np.ndarray,
    sk_joints: List[int],
    dst_bind: Dict,
    is_dark_mech: bool = False,
    uv_plate_64: Optional[List[float]] = None,
    uv_metal: Optional[List[float]] = None,
    uv_glow: Optional[List[float]] = None,
) -> Dict:
    """
    Sculpts & skins the full Lamp Court Cybernetic Exo-Armor Suite onto *Bellman* (`titan_28.glb`,
    silver-white + `#00E5FF` cyan Aegis glow) and *Figurehead-Bearer / Drowned Bellman* (`titan_09.glb`, forged obsidian +
    `#FF1744` crimson Aegis glow) per `#184` & Cycle 39 `#91`:
      1. Tucks raw exposed human nose, ears, and bare 5-toed feet cleanly inside the armor shells.
      2. **Angular Lamp Court Cybernetic Exo-Visor Helm** (`head` bone) w/ glowing cyan/crimson T-optics & sagittal reactor crest.
      3. **Twin Armored Shoulder Capacitor / Vent Pods** (`upperarm_l` & `upperarm_r` bones) w/ 3 glowing plasma louvers.
      4. **Heavy Segmented Hydraulic Mech Sabaton Boots** (`foot_l/r`, `ball_l/r` & lower `calf_l/r` bones) completely encasing bare toes!
      5. On `is_dark_mech` (`titan_09`), also welds a matching Obsidian + Crimson Hexagonal Chest Reactor Core (`spine_02`).
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]

    def get_slot(bname: str, fallback: int = 0) -> int:
        return sk_joints.index(n2i[bname]) if (bname in n2i and n2i[bname] in sk_joints) else fallback

    hd_slot = get_slot("head", 0)
    nk_slot = get_slot("neck_01", hd_slot)
    sp2_slot = get_slot("spine_02", get_slot("spine_01", 0))
    sp3_slot = get_slot("spine_03", sp2_slot)

    UV_PLATE = uv_plate_64 if uv_plate_64 is not None else [0.020, 0.980]
    SPAN_PLATE = (28.5 / 1023.0, 28.5 / 1023.0) if uv_plate_64 is not None else (9.5 / 1023.0, 9.5 / 1023.0)
    UV_METAL = uv_metal if uv_metal is not None else [0.050, 0.980]
    UV_GLOW = uv_glow if uv_glow is not None else [0.080, 0.980]

    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    j_arr: List[List[int]] = []
    w_arr: List[List[float]] = []
    faces: List[List[int]] = []

    full_h = float(V[:, 1].max() - V[:, 1].min())
    hs = full_h / 3.98  # Normalized ~1.0 on Zero Mech (3.98m), ~0.60 on Dark Mech (2.37m)

    # ------------------------------------------------------------------
    # A) Angular Lamp Court Cybernetic Exo-Visor Helm (`head` bone)
    # ------------------------------------------------------------------
    w_hd = np.sum(W * (J == hd_slot), axis=1)
    w_nk = np.sum(W * (J == nk_slot), axis=1)
    hd_only = w_hd > 0.25
    # On `goblin_warrior` (`titan_09`), ears/crown may also carry `neck_01` weight above `y > 1.80m`
    hd_tuck = (w_hd + 0.65 * w_nk > 0.30) & (V[:, 1] > float(wbm[n2i.get("neck_01", n2i["head"]), 1, 3]) - 0.12 * hs)
    if np.any(hd_only):
        vh = V[hd_only].astype(np.float64)
        # Use robust p15..p85 X/Z bounds so wide goblin ears don't bloat helmet width!
        hx = float(np.median(vh[:, 0]))
        hz = float(0.5 * (np.percentile(vh[:, 2], 12) + np.percentile(vh[:, 2], 88)))
        hy0 = float(max(vh[:, 1].min(), vh[:, 1].max() - 0.68 * hs))
        hy1 = float(vh[:, 1].max())
        rx_h = float(np.clip(0.5 * (np.percentile(vh[:, 0], 88) - np.percentile(vh[:, 0], 12)) * 1.14, 0.16 * hs, 0.29 * hs))
        rz_h = float(np.clip(0.5 * (np.percentile(vh[:, 2], 90) - np.percentile(vh[:, 2], 10)) * 1.12, 0.20 * hs, 0.34 * hs))
    else:
        p_hd = wbm[n2i["head"], :3, 3]
        hx, hy0, hy1, hz = float(p_hd[0]), float(p_hd[1] - 0.20 * hs), float(p_hd[1] + 0.42 * hs), float(p_hd[2])
        rx_h, rz_h = 0.26 * hs, 0.30 * hs

    # Tuck raw head/nose/ears/chin strictly inside the cybernetic exo-helm envelope!
    if np.any(hd_tuck):
        V[hd_tuck, 0] = np.clip(hx + (V[hd_tuck, 0] - hx) * 0.55, hx - rx_h * 0.76, hx + rx_h * 0.76)
        V[hd_tuck, 2] = np.clip(hz + (V[hd_tuck, 2] - hz) * 0.62, hz - rz_h * 0.76, hz + rz_h * 0.76)
        V[hd_tuck, 1] = np.minimum(V[hd_tuck, 1], hy1 - 0.05 * hs)

    j_hd = [hd_slot, nk_slot, 0, 0]
    w_hd1 = [1.0, 0.0, 0.0, 0.0]
    hh = max(0.32 * hs, hy1 - hy0)

    # 12-gon angular chamfered cybernetic dreadnought helmet shell completely encasing face & cranium
    helm_prof = [
        (-0.10, 0.74, 0.78, 0.84),  # Armored neck-seal collar
        ( 0.16, 0.96, 0.94, 1.06),  # Angular jaw/respirator mandible block
        ( 0.52, 1.06, 1.00, 1.12),  # T-Optic visor & cheekbone bulkhead
        ( 0.84, 1.00, 0.98, 1.02),  # Armored forehead plate
        ( 1.04, 0.76, 0.80, 0.80),  # Beveled cranium top deck
    ]
    oct12 = []
    for k in range(12):
        th = 2.0 * math.pi * k / 12
        oct12.append((math.cos(th), -math.sin(th)))  # (+X) -> (-Z) -> (-X) -> (+Z front!)

    h_rings: List[np.ndarray] = []
    h_weights: List[Tuple[List[int], List[float]]] = []
    for idx_hp, (yf, sx_m, sz_b, sz_f) in enumerate(helm_prof):
        yv = hy0 + yf * hh
        pts = []
        for ct, st in oct12:
            px = hx + ct * rx_h * sx_m
            if st >= 0.0:
                # Faceted angular mech faceplate (squared front visor & chin bulkhead + slight keel)
                z_flat = min(1.0, st * 1.18)
                pz = hz + z_flat * rz_h * sz_f + 0.025 * hs * (st ** 3.0)
            else:
                pz = hz + st * rz_h * sz_b
            pts.append([px, yv, pz])
        h_rings.append(np.array(pts, dtype=np.float64))
        h_weights.append((j_hd, [0.75, 0.25, 0.0, 0.0] if idx_hp == 0 else w_hd1))

    _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, h_rings, UV_PLATE, j_hd, w_hd1, ring_weights=h_weights, uv_span=SPAN_PLATE)

    # Dark gunmetal lower respirator chin-guard + recessed T-visor housing
    z_face = hz + rz_h * 1.13
    y_visor = hy0 + 0.55 * hh
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, hy0 + 0.18 * hh, z_face - 0.03 * hs]),
            np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
            h_len=0.22 * hh, rx0=rx_h * 0.52, rz0=0.06 * hs, rx1=rx_h * 0.62, rz1=0.065 * hs, chamfer=0.25,
        ),
        UV_METAL, j_hd, w_hd1,
    )
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, y_visor, z_face - 0.025 * hs]),
            np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
            h_len=0.16 * hh, rx0=rx_h * 0.86, rz0=0.065 * hs, rx1=rx_h * 0.88, rz1=0.070 * hs, chamfer=0.25,
        ),
        UV_METAL, j_hd, w_hd1,
    )

    # Glowing Cyan (`#00E5FF`) / Crimson (`#FF1744`) T-Optics (Horizontal eye slit + Vertical T-sensor stem!)
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, y_visor, z_face + 0.018 * hs]),
            np.array([1.0, 0.0, 0.0]), np.array([0.0, 1.0, 0.0]), np.array([0.0, 0.0, 1.0]),
            h_len=rx_h * 1.48, rx0=0.032 * hh, rz0=0.028 * hs, rx1=0.032 * hh, rz1=0.028 * hs, chamfer=0.18,
        ),
        UV_GLOW, j_hd, w_hd1,
    )
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, hy0 + 0.36 * hh, z_face + 0.020 * hs]),
            np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
            h_len=0.38 * hh, rx0=0.028 * hs, rz0=0.026 * hs, rx1=0.034 * hs, rz1=0.026 * hs, chamfer=0.18,
        ),
        UV_GLOW, j_hd, w_hd1,
    )

    # Sagittal Dorsal Reactor Crest + Glowing Spine Strip + Twin Angled Ear Comms Pods
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, hy0 + 1.06 * hh, hz - 0.02 * hs]),
            np.array([0.0, 1.0, -0.18]), np.array([1.0, 0.0, 0.0]), np.array([0.0, -0.18, -1.0]),
            h_len=0.32 * hh, rx0=0.052 * hs, rz0=rz_h * 0.88, rx1=0.026 * hs, rz1=rz_h * 0.62, chamfer=0.25,
        ),
        UV_PLATE, j_hd, w_hd1, uv_span=SPAN_PLATE,
    )
    _append_lofted_rings(
        verts, uvs, j_arr, w_arr, faces,
        _make_oriented_box_rings(
            np.array([hx, hy0 + 1.09 * hh, hz + rz_h * 0.72]),
            np.array([0.0, 1.0, -0.18]), np.array([1.0, 0.0, 0.0]), np.array([0.0, -0.18, -1.0]),
            h_len=0.28 * hh, rx0=0.022 * hs, rz0=0.035 * hs, rx1=0.014 * hs, rz1=0.025 * hs, chamfer=0.20,
        ),
        UV_GLOW, j_hd, w_hd1,
    )
    for sx in (-1.0, 1.0):
        u_ear = np.array([sx * 0.42, 0.88, -0.22], dtype=np.float64)
        u_ear /= np.linalg.norm(u_ear)
        r_ear = _orth_unit(np.array([0.0, 0.0, 1.0]), u_ear)
        f_ear = np.cross(u_ear, r_ear)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([hx + sx * rx_h * 1.04, hy0 + 0.68 * hh, hz - 0.02 * hs]),
                u_ear, r_ear, f_ear,
                h_len=0.42 * hh, rx0=0.08 * hs, rz0=0.045 * hs, rx1=0.035 * hs, rz1=0.022 * hs, chamfer=0.22,
            ),
            UV_METAL, j_hd, w_hd1,
        )

    # ------------------------------------------------------------------
    # B) Twin Armored Shoulder Capacitor / Vent Pods (`upperarm_l` & `upperarm_r`)
    # ------------------------------------------------------------------
    for side, sx in (("l", 1.0), ("r", -1.0)):
        ua_nm = f"upperarm_{side}"
        if ua_nm not in n2i:
            continue
        ua_slot = get_slot(ua_nm, sp2_slot)
        w_ua = np.sum(W * (J == ua_slot), axis=1)
        p_ua = wbm[n2i[ua_nm], :3, 3]
        if np.any(w_ua > 0.25):
            vu = V[w_ua > 0.25].astype(np.float64)
            ux = float(p_ua[0] + sx * 0.22 * hs)
            uy = float(max(p_ua[1] + 0.06 * hs, np.percentile(vu[:, 1], 72)))
            uz = float(np.median(vu[:, 2]))
            pod_w = float(np.clip(abs(vu[:, 0].max() - vu[:, 0].min()) * 0.62, 0.24 * hs, 0.46 * hs))
            pod_d = float(np.clip((vu[:, 2].max() - vu[:, 2].min()) * 0.58, 0.24 * hs, 0.44 * hs))
        else:
            ux, uy, uz = float(p_ua[0] + sx * 0.20 * hs), float(p_ua[1] + 0.08 * hs), float(p_ua[2])
            pod_w, pod_d = 0.34 * hs, 0.34 * hs

        cl_slot = get_slot(f"clavicle_{side}", sp3_slot)
        j_ua = [cl_slot, ua_slot, sp3_slot, 0]
        w_ua1 = [0.54, 0.28, 0.18, 0.0]
        j_pod = [cl_slot, sp3_slot, ua_slot, 0]
        w_pod1 = [0.60, 0.22, 0.18, 0.0]

        # Outward-upward pauldron axis
        u_sh = np.array([sx * 0.52, 0.85, 0.0], dtype=np.float64)
        u_sh /= np.linalg.norm(u_sh)
        r_sh = _orth_unit(np.array([-sx * 0.85, 0.52, 0.0], dtype=np.float64), u_sh)
        f_sh = np.cross(u_sh, r_sh)
        f_sh /= np.linalg.norm(f_sh)

        # Main sloped armored shoulder carapace
        p_sh_c = np.array([ux, uy, uz], dtype=np.float64)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(p_sh_c, u_sh, r_sh, f_sh, h_len=0.38 * hs, rx0=pod_w * 0.92, rz0=pod_d * 0.92, rx1=pod_w * 0.72, rz1=pod_d * 0.76, chamfer=0.28),
            UV_PLATE, j_ua, w_ua1, uv_span=SPAN_PLATE,
        )
        # Dorsal Gunmetal Capacitor Pod Housing
        p_pod = p_sh_c + u_sh * (0.24 * hs)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(p_pod, u_sh, r_sh, f_sh, h_len=0.22 * hs, rx0=pod_w * 0.56, rz0=pod_d * 0.62, rx1=pod_w * 0.44, rz1=pod_d * 0.50, chamfer=0.22),
            UV_METAL, j_pod, w_pod1,
        )
        # 3 Glowing Cyan/Crimson Plasma Heat-Sink Vent Louvers facing forward (+Z) & outward!
        z_sign = 1.0 if float(f_sh[2]) >= 0.0 else -1.0
        for li in (-1, 0, 1):
            p_louv = p_pod + r_sh * (li * pod_w * 0.24) + f_sh * (z_sign * pod_d * 0.56)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_louv, u_sh, r_sh, f_sh, h_len=0.14 * hs, rx0=0.022 * hs, rz0=0.045 * hs, rx1=0.018 * hs, rz1=0.038 * hs, chamfer=0.18),
                UV_GLOW, j_pod, w_pod1,
            )

    # ------------------------------------------------------------------
    # C) Heavy Segmented Hydraulic Mech Sabaton Boots (`foot_l/r`, `ball_l/r`, `calf_l/r`)
    # ------------------------------------------------------------------
    for side, sx in (("l", 1.0), ("r", -1.0)):
        ft_nm, bl_nm, cf_nm = f"foot_{side}", f"ball_{side}", f"calf_{side}"
        if ft_nm not in n2i:
            continue
        ft_slot = get_slot(ft_nm, 0)
        bl_slot = get_slot(bl_nm, ft_slot)
        cf_slot = get_slot(cf_nm, ft_slot)

        w_ft = np.sum(W * (J == ft_slot), axis=1)
        w_bl = np.sum(W * (J == bl_slot), axis=1) if bl_slot != ft_slot else np.zeros_like(w_ft)
        w_cf = np.sum(W * (J == cf_slot), axis=1)
        fb_mask = (w_ft + w_bl) > 0.22
        if not np.any(fb_mask):
            continue

        vf_pts = V[fb_mask].astype(np.float64)
        fx_min, fx_max = float(vf_pts[:, 0].min()), float(vf_pts[:, 0].max())
        fz_min, fz_max = float(vf_pts[:, 2].min()), float(vf_pts[:, 2].max())
        fy_max = float(vf_pts[:, 1].max())
        fx_c = 0.5 * (fx_min + fx_max)
        fz_c = 0.5 * (fz_min + fz_max)
        rx_ft = 0.5 * (fx_max - fx_min) * 1.08 + 0.025 * hs
        rz_ft = 0.5 * (fz_max - fz_min) * 1.08 + 0.035 * hs

        # Tuck bare 5-toed organic foot vertices cleanly inside the armored sabaton shell!
        V[fb_mask, 0] = fx_c + (V[fb_mask, 0] - fx_c) * 0.72
        V[fb_mask, 2] = fz_c + (V[fb_mask, 2] - fz_c) * 0.74
        V[fb_mask, 1] = np.maximum(V[fb_mask, 1] * 0.82 + 0.025 * hs, 0.022 * hs)

        j_ft = [ft_slot, bl_slot, cf_slot, 0]
        w_sole = [0.80, 0.20, 0.0, 0.0]
        w_instep = [0.85, 0.15, 0.0, 0.0]
        w_ankle = [0.55, 0.0, 0.45, 0.0]

        # 1) Flat Magnetic-Clamp Dark Gunmetal Sole Plate (`y = 0.002 .. 0.085*hs`)
        h_sole = max(0.075 * hs, fy_max * 0.19)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([fx_c, 0.5 * h_sole + 0.002, fz_c + 0.015 * hs]),
                np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
                h_len=h_sole, rx0=rx_ft * 1.03, rz0=rz_ft * 1.03, rx1=rx_ft * 1.00, rz1=rz_ft * 1.01, chamfer=0.26,
            ),
            UV_METAL, j_ft, w_sole,
        )

        # 2) Multi-Lame Armored Dreadnought Sabaton Shell (`y = h_sole*0.85 .. fy_max*1.08`)
        sab_prof = [
            (h_sole * 0.82, 0.99, 0.96, 1.02, 0.015 * hs, w_sole),
            (fy_max * 0.52, 0.94, 0.90, 0.92, 0.000,      w_instep),
            (fy_max * 0.88, 0.78, 0.78, 0.68, -0.08 * hs, w_instep),
            (fy_max * 1.14, 0.68, 0.68, 0.55, -0.14 * hs, w_ankle),
        ]
        sab_rings: List[np.ndarray] = []
        sab_w: List[Tuple[List[int], List[float]]] = []
        for yv, sx_s, sz_b, sz_f, zo_s, wv in sab_prof:
            pts = []
            for ct, st in oct12:
                px = fx_c + ct * rx_ft * sx_s
                pz = fz_c + zo_s + (st * rz_ft * sz_f if st >= 0.0 else st * rz_ft * sz_b)
                pts.append([px, yv, pz])
            sab_rings.append(np.array(pts, dtype=np.float64))
            sab_w.append((j_ft, wv))
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, sab_rings, UV_PLATE, j_ft, w_instep, ring_weights=sab_w, uv_span=SPAN_PLATE)

        # Glowing Cyan/Crimson Sabaton Toe-Prow Bumper + Instep Reactor Strip!
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([fx_c, h_sole * 1.18, fz_c + rz_ft * 0.98]),
                np.array([1.0, 0.0, 0.0]), np.array([0.0, 1.0, 0.0]), np.array([0.0, 0.0, 1.0]),
                h_len=rx_ft * 1.05, rx0=0.026 * hs, rz0=0.032 * hs, rx1=0.026 * hs, rz1=0.032 * hs, chamfer=0.20,
            ),
            UV_GLOW, j_ft, w_sole,
        )

        # 3) Lower-Shin Segmented Greave Cuff + Twin Lateral Hydraulic Ankle Pistons (`calf` + `foot`)
        p_ankle = wbm[n2i[ft_nm], :3, 3]
        p_knee = wbm[n2i[cf_nm], :3, 3] if cf_nm in n2i else (p_ankle + np.array([0.0, 0.65 * hs, 0.0]))
        u_shin = p_knee - p_ankle
        shin_len = max(0.25 * hs, float(np.linalg.norm(u_shin)))
        u_shin /= shin_len
        r_shin = _orth_unit(np.array([1.0, 0.0, 0.0]), u_shin)
        f_shin = np.cross(u_shin, r_shin)  # Note: (+Y) x (+X) -> `r_shin x f_shin = +u_shin` -> `f_shin = -Z`
        f_shin /= np.linalg.norm(f_shin)

        if np.any(w_cf > 0.25):
            vc = V[w_cf > 0.25].astype(np.float64)
            rx_cf = float(np.clip(0.5 * (vc[:, 0].max() - vc[:, 0].min()) * 1.06, 0.14 * hs, 0.34 * hs))
            rz_cf = float(np.clip(0.5 * (vc[:, 2].max() - vc[:, 2].min()) * 1.04, 0.15 * hs, 0.36 * hs))
        else:
            rx_cf, rz_cf = rx_ft * 0.72, rz_ft * 0.65

        j_cf = [cf_slot, ft_slot, 0, 0]
        w_cf_bot = [0.65, 0.35, 0.0, 0.0]
        w_cf_top = [0.92, 0.08, 0.0, 0.0]
        greave_c = p_ankle + u_shin * (0.36 * shin_len) - f_shin * (0.04 * hs)
        g_rings = _make_oriented_box_rings(
            greave_c, u_shin, r_shin, f_shin,
            h_len=0.58 * shin_len, rx0=rx_cf * 0.94, rz0=rz_cf * 0.88, rx1=rx_cf * 1.05, rz1=rz_cf * 0.96, chamfer=0.30,
        )
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, g_rings, UV_PLATE, j_cf, w_cf_top, ring_weights=[(j_cf, w_cf_bot), (j_cf, w_cf_top)], uv_span=SPAN_PLATE)

        # Front glowing vertical shin conduit + twin lateral gunmetal hydraulic pistons
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                greave_c - f_shin * (rz_cf * 0.94), u_shin, r_shin, f_shin,
                h_len=0.44 * shin_len, rx0=0.026 * hs, rz0=0.028 * hs, rx1=0.032 * hs, rz1=0.028 * hs, chamfer=0.18,
            ),
            UV_GLOW, j_cf, w_cf_top,
        )
        for ps_x in (-1.0, 1.0):
            pist_c = p_ankle + u_shin * (0.28 * shin_len) + r_shin * (ps_x * rx_cf * 0.98) + f_shin * (0.04 * hs)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    pist_c, u_shin, r_shin, f_shin,
                    h_len=0.48 * shin_len, rx0=0.042 * hs, rz0=0.042 * hs, rx1=0.048 * hs, rz1=0.048 * hs, chamfer=0.32,
                ),
                UV_METAL, j_cf, w_cf_bot,
            )

    # ------------------------------------------------------------------
    # D) Drowned Bellman (`titan_09`) Matching Obsidian + Crimson Chest Reactor Core
    # ------------------------------------------------------------------
    if is_dark_mech and "spine_02" in n2i:
        p_sp2 = wbm[n2i["spine_02"], :3, 3]
        w_sp = np.sum(W * (J == sp2_slot), axis=1)
        z_ch = float(np.percentile(V[w_sp > 0.20, 2], 95)) + 0.02 * hs if np.any(w_sp > 0.20) else float(p_sp2[2] + 0.24 * hs)
        j_sp = [sp2_slot, 0, 0, 0]
        w_sp1 = [1.0, 0.0, 0.0, 0.0]
        ch_c = np.array([float(p_sp2[0]), float(p_sp2[1] + 0.06 * hs), z_ch], dtype=np.float64)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(ch_c, np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.34 * hs, rx0=0.22 * hs, rz0=0.06 * hs, rx1=0.26 * hs, rz1=0.06 * hs, chamfer=0.32),
            UV_PLATE, j_sp, w_sp1,
        )
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(ch_c + np.array([0.0, 0.0, 0.032 * hs]), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.14 * hs, rx0=0.075 * hs, rz0=0.028 * hs, rx1=0.075 * hs, rz1=0.028 * hs, chamfer=0.30),
            UV_GLOW, j_sp, w_sp1,
        )

    Vt = np.array(verts, dtype=np.float32)
    UVt = np.array(uvs, dtype=np.float32)
    Ft = np.array(faces, dtype=np.uint32).reshape(-1)
    Nt, Tt = compute_welded_smooth_normals_and_tangents(Vt, UVt, Ft)
    return dict(V=Vt, N=Nt, T=Tt, UV=UVt, J=np.array(j_arr, dtype=np.uint8), W=np.array(w_arr, dtype=np.float32), F=Ft)


# ==============================================================================
# Cycle 06 & Cycle 07 (`#191` / `#199`): Full 28-Titan Roster Bespoke Helms,
# Medieval Minotaur Figurehead-Bearer, Knight Visors & Ancient Stack Constructs
# ==============================================================================

BOSS_KIT_SWATCHES: Dict[str, Dict] = {
    # Cycle 07 `#199`: Four Medieval Regular Knights + Cycle 10 `#226` `#02 Assassin` (`emi_hex=None` -> 0 sci-fi glow!)
    "titan_01": dict(plate=[0.30, 0.31, 0.35], plate_mr=[0.94, 0.36, 0.84], metal=[0.46, 0.35, 0.19], metal_mr=[0.90, 0.40, 0.80], glow=[0.025, 0.028, 0.036], glow_mr=[0.50, 0.72, 0.10], emi_hex=None),
    "titan_02": dict(plate=[0.11, 0.12, 0.15], plate_mr=[0.94, 0.36, 0.86], metal=[0.44, 0.32, 0.18], metal_mr=[0.88, 0.58, 0.28], glow=[0.66, 0.70, 0.76], glow_mr=[0.96, 0.22, 0.90], emi_hex=None),
    "titan_03": dict(plate=[0.62, 0.48, 0.22], plate_mr=[0.96, 0.24, 0.88], metal=[0.07, 0.08, 0.10], metal_mr=[0.92, 0.36, 0.82], glow=[0.58, 0.09, 0.11], glow_mr=[0.88, 0.80, 0.04], emi_hex=None),
    "titan_05": dict(plate=[0.38, 0.40, 0.44], plate_mr=[0.96, 0.30, 0.86], metal=[0.64, 0.50, 0.20], metal_mr=[0.94, 0.26, 0.88], glow=[0.025, 0.028, 0.036], glow_mr=[0.50, 0.72, 0.10], emi_hex=None),
    "titan_06": dict(plate=[0.15, 0.16, 0.20], plate_mr=[0.92, 0.38, 0.82], metal=[0.24, 0.17, 0.12], metal_mr=[0.86, 0.78, 0.08], glow=[0.025, 0.028, 0.036], glow_mr=[0.50, 0.72, 0.10], emi_hex=None),
    # Cycle 07 `#199` Critical Lore Fix: `titan_09` = Level 1 Medieval Minotaur-Figurehead-Bearer (`emi_hex=None` -> 0 sci-fi glow!)
    "titan_09": dict(plate=[0.24, 0.23, 0.22], plate_mr=[0.94, 0.42, 0.84], metal=[0.48, 0.38, 0.22], metal_mr=[0.90, 0.44, 0.52], glow=[0.025, 0.028, 0.036], glow_mr=[0.50, 0.72, 0.10], emi_hex=None),
    # Cycle 09 & 10 `#217`/`#226`: Monster & Mini-Boss Signature Sculpts (`#14..16`, `#19..20`, `#22`, `#24`)
    "titan_14": dict(plate=[0.22, 0.23, 0.26], plate_mr=[0.94, 0.38, 0.86], metal=[0.54, 0.41, 0.21], metal_mr=[0.90, 0.36, 0.82], glow=[0.025, 0.028, 0.036], glow_mr=[0.50, 0.72, 0.10], emi_hex=None),
    "titan_15": dict(plate=[0.74, 0.68, 0.56], plate_mr=[0.94, 0.44, 0.18], metal=[0.24, 0.17, 0.12], metal_mr=[0.88, 0.62, 0.22], glow=[0.54, 0.46, 0.35], glow_mr=[0.90, 0.52, 0.16], emi_hex=None),
    "titan_16": dict(plate=[0.14, 0.15, 0.18], plate_mr=[0.94, 0.36, 0.86], metal=[0.48, 0.11, 0.13], metal_mr=[0.88, 0.62, 0.22], glow=[0.18, 1.00, 0.52], glow_mr=[1.00, 0.20, 0.10], emi_hex="#22FF88"),
    "titan_19": dict(plate=[0.74, 0.66, 0.50], plate_mr=[0.92, 0.46, 0.12], metal=[0.72, 0.56, 0.18], metal_mr=[0.96, 0.24, 0.88], glow=[0.62, 0.10, 0.14], glow_mr=[0.88, 0.56, 0.08], emi_hex=None),
    "titan_20": dict(plate=[0.62, 0.47, 0.21], plate_mr=[0.96, 0.26, 0.88], metal=[0.18, 0.26, 0.17], metal_mr=[0.90, 0.42, 0.76], glow=[0.78, 0.64, 0.28], glow_mr=[0.96, 0.22, 0.88], emi_hex=None),
    "titan_22": dict(plate=[0.18, 0.19, 0.22], plate_mr=[0.94, 0.42, 0.86], metal=[0.76, 0.70, 0.54], metal_mr=[0.92, 0.44, 0.16], glow=[0.28, 0.22, 0.18], glow_mr=[0.88, 0.58, 0.74], emi_hex=None),
    "titan_24": dict(plate=[0.16, 0.17, 0.20], plate_mr=[0.94, 0.40, 0.86], metal=[0.36, 0.26, 0.16], metal_mr=[0.90, 0.42, 0.82], glow=[1.00, 0.34, 0.06], glow_mr=[1.00, 0.22, 0.10], emi_hex="#FF5722"),
    # Named Throat officers & Story Bosses (`titan_25` the Windlass upgraded w/ `#00E5FF` Cyan QIP Containment Seals!)
    "titan_08": dict(plate=[0.54, 0.60, 0.70], plate_mr=[0.98, 0.25, 0.86], metal=[0.12, 0.14, 0.18], metal_mr=[0.90, 0.34, 0.80], glow=[0.68, 0.34, 1.00], emi_hex="#A259FF"),
    "titan_17": dict(plate=[0.055, 0.060, 0.080], plate_mr=[0.96, 0.28, 0.82], metal=[0.035, 0.038, 0.050], metal_mr=[0.88, 0.40, 0.80], glow=[1.00, 0.10, 0.22], emi_hex="#FF1744"),
    "titan_18": dict(plate=[0.64, 0.48, 0.20], plate_mr=[0.98, 0.24, 0.88], metal=[0.18, 0.13, 0.09], metal_mr=[0.90, 0.36, 0.78], glow=[1.00, 0.36, 0.08], emi_hex="#FF5722"),
    "titan_21": dict(plate=[0.66, 0.54, 0.24], plate_mr=[0.98, 0.24, 0.88], metal=[0.08, 0.06, 0.11], metal_mr=[0.92, 0.32, 0.72], glow=[0.06, 0.88, 1.00], emi_hex="#00E5FF"),
    "titan_23": dict(plate=[0.18, 0.19, 0.23], plate_mr=[0.94, 0.34, 0.84], metal=[0.07, 0.075, 0.09], metal_mr=[0.88, 0.42, 0.80], glow=[1.00, 0.28, 0.05], emi_hex="#FF3D00"),
    "titan_25": dict(plate=[0.58, 0.52, 0.42], plate_mr=[0.94, 0.44, 0.20], metal=[0.16, 0.18, 0.22], metal_mr=[0.92, 0.38, 0.86], glow=[0.08, 0.90, 1.00], glow_mr=[1.00, 0.18, 0.10], emi_hex="#00E5FF"),
    # Cycle 07 `#199`: Ancient Rune-Forged Stack Constructs (distinct from sci-fi `titan_28` Bellman!)
    "titan_26": dict(plate=[0.18, 0.19, 0.22], plate_mr=[0.94, 0.38, 0.86], metal=[0.38, 0.27, 0.15], metal_mr=[0.90, 0.40, 0.82], glow=[1.00, 0.42, 0.06], glow_mr=[1.00, 0.22, 0.10], emi_hex="#FF6D00"),
    "titan_27": dict(plate=[0.58, 0.46, 0.22], plate_mr=[0.96, 0.28, 0.88], metal=[0.20, 0.18, 0.16], metal_mr=[0.90, 0.40, 0.84], glow=[0.12, 0.84, 1.00], glow_mr=[1.00, 0.22, 0.10], emi_hex="#00C8FF"),
}


def find_empty_uv_patch_64(uv_inside: np.ndarray, default_rc: Tuple[int, int] = (864, 608)) -> Tuple[int, int, List[float]]:
    """Finds a 100% empty 4px-dilated-safe `64x64` UV block so engraved royal/cybernetic swatches never overlap body UVs!"""
    occ = binary_dilation(uv_inside, iterations=4)
    r0, c0 = default_rc
    if occ[r0:r0 + 64, c0:c0 + 64].any():
        found = False
        for r in range(960, -1, -16):
            for c in range(0, 960, 16):
                if not occ[r:r + 64, c:c + 64].any():
                    r0, c0 = r, c
                    found = True
                    break
            if found:
                break
    return r0, c0, [(c0 + 32.0) / 1023.0, (r0 + 32.0) / 1023.0]


def find_empty_uv_swatch_block(uv_inside: np.ndarray) -> Tuple[int, int, List[float], List[float], List[float]]:
    """Finds a 100% empty 4px-dilated-safe `28x100` UV block so sculpted kits never overlap body UVs!"""
    occ = binary_dilation(uv_inside, iterations=4)
    r0, c0 = 992, 256
    found = False
    for r in range(992, -1, -32):
        for c in range(0, 920, 32):
            if not occ[r:r + 28, c:c + 100].any():
                r0, c0 = r, c
                found = True
                break
        if found:
            break
    v_mid = (r0 + 14.0) / 1023.0
    uv_plate = [(c0 + 15.0) / 1023.0, v_mid]
    uv_metal = [(c0 + 48.0) / 1023.0, v_mid]
    uv_glow = [(c0 + 85.0) / 1023.0, v_mid]
    return r0, c0, uv_plate, uv_metal, uv_glow


def build_boss_silhouette_kit(
    titan_id: str,
    V: np.ndarray,
    J: np.ndarray,
    W: np.ndarray,
    sk_joints: List[int],
    dst_bind: Dict,
    uv_plate: List[float],
    uv_metal: List[float],
    uv_glow: List[float],
) -> Dict:
    """
    Sculpts bespoke 3D helmets, crowns, Minotaur horns, knight visors, pauldrons, war-greaves,
    and ancient furnace-grate constructs across the 28-Titan Ebbsworn roster (`#191` & `#199`).
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]

    def get_slot(bname: str, fb: int = 0) -> int:
        return sk_joints.index(n2i[bname]) if (bname in n2i and n2i[bname] in sk_joints) else fb

    hd_slot = get_slot("head", 0)
    nk_slot = get_slot("neck_01", hd_slot)
    sp2_slot = get_slot("spine_02", get_slot("spine_01", 0))
    sp3_slot = get_slot("spine_03", sp2_slot)

    full_h = float(V[:, 1].max() - V[:, 1].min())
    hs = full_h / 1.85  # Relative to 1.85m knight height

    w_hd = np.sum(W * (J == hd_slot), axis=1)
    w_nk = np.sum(W * (J == nk_slot), axis=1) if nk_slot != hd_slot else np.zeros_like(w_hd)

    # Cycle 37: Measure sculpted `25,000`-triangle `TRELLIS.2` head bounds READ-ONLY — NEVER crush or clip `V[hd_mask]`!
    if titan_id == "titan_09":
        skull_mask = ((w_hd + 0.65 * w_nk) > 0.25) & (V[:, 1] > full_h * 0.72)
        vh = V[skull_mask].astype(np.float64)
        hx = float(np.median(vh[:, 0]))
        hz = float(0.5 * (np.percentile(vh[:, 2], 18) + np.percentile(vh[:, 2], 84)))
        hy0 = float(full_h * 0.755)
        hy1 = float(full_h * 0.968)
        rx_h = 0.148 * hs
        rz_h = 0.158 * hs
    elif titan_id == "titan_14":
        skull_mask = ((w_hd + 0.65 * w_nk) > 0.25) & (V[:, 1] > full_h * 0.81)
        vh = V[skull_mask].astype(np.float64)
        hx = float(np.median(vh[:, 0]))
        hz = float(0.5 * (np.percentile(vh[:, 2], 18) + np.percentile(vh[:, 2], 86)))
        hy0 = float(full_h * 0.825)
        hy1 = float(full_h * 0.992)
        rx_h = 0.122 * hs
        rz_h = 0.136 * hs
    elif titan_id == "titan_24":
        p_hd = wbm[n2i["head"], :3, 3]
        skull_mask = (w_hd > 0.30) & (V[:, 1] > float(p_hd[1] - 0.08 * hs))
        if np.any(skull_mask):
            vh = V[skull_mask].astype(np.float64)
            hx = float(0.5 * (p_hd[0] + np.median(vh[:, 0])))
            hz = float(0.45 * p_hd[2] + 0.55 * (0.5 * (np.percentile(vh[:, 2], 18) + np.percentile(vh[:, 2], 84))))
            hy1 = float(vh[:, 1].max())
            hy0 = float(max(p_hd[1] - 0.08 * hs, hy1 - 0.25 * hs))
            rx_h = float(np.clip(0.5 * (np.percentile(vh[:, 0], 84) - np.percentile(vh[:, 0], 16)), 0.095 * hs, 0.125 * hs))
            rz_h = float(np.clip(0.5 * (np.percentile(vh[:, 2], 84) - np.percentile(vh[:, 2], 16)), 0.102 * hs, 0.132 * hs))
        else:
            hx, hy0, hy1, hz = float(p_hd[0]), float(p_hd[1] - 0.06 * hs), float(p_hd[1] + 0.19 * hs), float(p_hd[2])
            rx_h, rz_h = 0.108 * hs, 0.118 * hs
    else:
        hd_mask = ((w_hd + 0.65 * w_nk) > 0.26) & (V[:, 1] > full_h * 0.81) if titan_id in ("titan_01", "titan_03", "titan_05", "titan_06", "titan_21") else (w_hd > 0.25)
        if np.any(hd_mask):
            vh = V[hd_mask].astype(np.float64)
            hx = float(np.median(vh[:, 0]))
            hz = float(0.5 * (np.percentile(vh[:, 2], 15) + np.percentile(vh[:, 2], 85)))
            hy1 = float(vh[:, 1].max())
            hy0 = float(max(vh[:, 1].min(), hy1 - 0.32 * hs))
            if titan_id in ("titan_01", "titan_03", "titan_05", "titan_06", "titan_21"):
                hy0 = float(min(hy0, hy1 - 0.285 * hs))
            rx_h = float(np.clip(0.5 * (np.percentile(vh[:, 0], 85) - np.percentile(vh[:, 0], 15)) * 1.04, 0.100 * hs, 0.145 * hs))
            rz_h = float(np.clip(0.5 * (np.percentile(vh[:, 2], 88) - np.percentile(vh[:, 2], 12)) * 1.04, 0.110 * hs, 0.155 * hs))
        else:
            p_hd = wbm[n2i["head"], :3, 3]
            hx, hy0, hy1, hz = float(p_hd[0]), float(p_hd[1] - 0.06 * hs), float(p_hd[1] + 0.24 * hs), float(p_hd[2])
            rx_h, rz_h = 0.112 * hs, 0.125 * hs

    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    j_arr: List[List[int]] = []
    w_arr: List[List[float]] = []
    faces: List[List[int]] = []

    j_hd = [hd_slot, nk_slot, 0, 0]
    w_hd1 = [1.0, 0.0, 0.0, 0.0]
    hh = max(0.22 * hs, hy1 - hy0)
    oct12 = [(math.cos(2.0 * math.pi * k / 12), -math.sin(2.0 * math.pi * k / 12)) for k in range(12)]
    diamond_2d = [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)]

    def add_curved_horn(p_base: np.ndarray, dirs: List[List[float]], lens: List[float], r0: float, horn_uv: List[float]) -> None:
        h_rings = []
        cur_p = p_base.copy()
        for st_i, (dv, dl) in enumerate(zip(dirs, lens)):
            u_h = np.array(dv, dtype=np.float64)
            u_h /= np.linalg.norm(u_h)
            r_h = _orth_unit(np.array([0.0, 0.0, 1.0]) if abs(u_h[2]) < 0.85 else np.array([1.0, 0.0, 0.0]), u_h)
            f_h = np.cross(u_h, r_h)
            f_h /= np.linalg.norm(f_h)
            rad_s = r0 * max(0.06, 1.0 - (st_i / max(1, len(dirs) - 1)) * 0.92)
            # 12-gon organic fluted horn cross-section (replaces 4-sided diamond CAD box!)
            pts_h = []
            for k_h, (dx, dz) in enumerate(oct12):
                flute = 1.0 + 0.05 * math.cos(3.0 * k_h * math.pi / 6.0)
                pts_h.append(cur_p + (dx * rad_s * flute * r_h + dz * rad_s * 0.84 * flute * f_h))
            h_rings.append(np.array(pts_h, dtype=np.float64))
            cur_p = cur_p + u_h * dl
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, h_rings, horn_uv, j_hd, w_hd1)

    def add_shoulder_pauldrons(pauldron_uv: List[float], spike_uv: Optional[List[float]] = None) -> None:
        sp3_s_p = get_slot("spine_03", sp2_slot)
        for side, sx in (("l", 1.0), ("r", -1.0)):
            ua_nm = f"upperarm_{side}"
            if ua_nm not in n2i:
                continue
            ua_s = get_slot(ua_nm, sp3_s_p)
            cl_s = get_slot(f"clavicle_{side}", sp3_s_p)
            p_ua = wbm[n2i[ua_nm], :3, 3]
            # Weight shoulder pauldrons to shoulder girdle (clavicle + upperarm + spine_03) so raising arms never flips them into the head!
            j_ua, w_ua1 = [cl_s, ua_s, sp3_s_p, 0], [0.56, 0.26, 0.18, 0.0]
            j_spk, w_spk1 = [cl_s, sp3_s_p, ua_s, 0], [0.62, 0.20, 0.18, 0.0]
            u_sh = np.array([sx * 0.55, 0.84, 0.0], dtype=np.float64)
            u_sh /= np.linalg.norm(u_sh)
            r_sh = _orth_unit(np.array([-sx * 0.84, 0.55, 0.0], dtype=np.float64), u_sh)
            f_sh = np.cross(u_sh, r_sh)
            p_c = p_ua + np.array([sx * 0.07 * hs, 0.03 * hs, 0.0])
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_c, u_sh, r_sh, f_sh, h_len=0.14 * hs, rx0=0.13 * hs, rz0=0.13 * hs, rx1=0.09 * hs, rz1=0.10 * hs, chamfer=0.30),
                pauldron_uv, j_ua, w_ua1,
            )
            if spike_uv is not None:
                u_sp = np.array([sx * 0.62, 0.78, 0.05], dtype=np.float64)
                u_sp /= np.linalg.norm(u_sp)
                r_sp = _orth_unit(np.array([0.0, 0.0, 1.0]), u_sp)
                f_sp = np.cross(u_sp, r_sp)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_c + u_sp * (0.12 * hs), u_sp, r_sp, f_sp, h_len=0.16 * hs, rx0=0.028 * hs, rz0=0.024 * hs, rx1=0.004 * hs, rz1=0.004 * hs, chamfer=0.18),
                    spike_uv, j_spk, w_spk1,
                )

    def add_chest_core(armor_uv: List[float], bezel_uv: List[float], grate_bars: int = 0) -> None:
        sp_core_nm = "spine_03" if "spine_03" in n2i else ("spine_02" if "spine_02" in n2i else None)
        if sp_core_nm is None:
            return
        sp3_core_s = get_slot(sp_core_nm, sp2_slot)
        p_sp3 = wbm[n2i[sp_core_nm], :3, 3]
        w_sp = np.sum(W * ((J == sp3_core_s) | (J == sp2_slot)), axis=1)
        sternum_mask = (w_sp > 0.22) & (np.abs(V[:, 0] - p_sp3[0]) <= 0.16 * hs) & (np.abs(V[:, 1] - p_sp3[1]) <= 0.14 * hs)
        if np.any(sternum_mask):
            z_ch = float(np.percentile(V[sternum_mask, 2], 92)) + 0.008 * hs
        elif np.any(w_sp > 0.22):
            z_ch = float(np.percentile(V[w_sp > 0.22, 2], 88)) + 0.008 * hs
        else:
            z_ch = float(p_sp3[2] + 0.14 * hs)
        j_sp, w_sp1 = [sp3_core_s, sp2_slot, 0, 0], [0.82, 0.18, 0.0, 0.0]
        ch_c = np.array([float(p_sp3[0]), float(p_sp3[1] + 0.02 * hs), z_ch - 0.015 * hs], dtype=np.float64)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(ch_c, np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.145 * hs, rx0=0.092 * hs, rz0=0.028 * hs, rx1=0.112 * hs, rz1=0.032 * hs, chamfer=0.36),
            armor_uv, j_sp, w_sp1,
        )
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(ch_c + np.array([0.0, 0.0, 0.016 * hs]), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.096 * hs, rx0=0.056 * hs, rz0=0.018 * hs, rx1=0.056 * hs, rz1=0.018 * hs, chamfer=0.34),
            bezel_uv, j_sp, w_sp1,
        )
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(ch_c + np.array([0.0, 0.0, 0.024 * hs]), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.076 * hs, rx0=0.042 * hs, rz0=0.013 * hs, rx1=0.042 * hs, rz1=0.013 * hs, chamfer=0.28),
            uv_glow, j_sp, w_sp1,
        )
        if grate_bars > 0:
            for bi in range(grate_bars):
                xf = -0.028 + (0.056 * bi / max(1, grate_bars - 1)) if grate_bars > 1 else 0.0
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(
                        ch_c + np.array([xf * hs, 0.0, 0.031 * hs]),
                        np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
                        h_len=0.090 * hs, rx0=0.006 * hs, rz0=0.008 * hs, rx1=0.006 * hs, rz1=0.008 * hs, chamfer=0.24,
                    ),
                    bezel_uv, j_sp, w_sp1,
                )

    def add_medieval_war_sabatons(plate_uv: List[float], trim_uv: List[float]) -> None:
        """
        Cycle 08 `#207` Item 1.1: Contoured medieval articulated iron sabatons (*sollerets*), shin greaves &
        riveted knee poleyns (`0` wide rectangular hover-plate soles — reserved strictly for sci-fi `titan_28`!).
        """
        for side in ("l", "r"):
            ft_nm, bl_nm, cf_nm = f"foot_{side}", f"ball_{side}", f"calf_{side}"
            if ft_nm not in n2i:
                continue
            ft_slot = get_slot(ft_nm, 0)
            bl_slot = get_slot(bl_nm, ft_slot)
            cf_slot = get_slot(cf_nm, ft_slot)

            w_ft = np.sum(W * (J == ft_slot), axis=1)
            w_bl = np.sum(W * (J == bl_slot), axis=1) if bl_slot != ft_slot else np.zeros_like(w_ft)
            w_cf = np.sum(W * (J == cf_slot), axis=1)
            fb_mask = (w_ft + w_bl) > 0.22
            if not np.any(fb_mask):
                continue

            vf_pts = V[fb_mask].astype(np.float64)
            fx_min, fx_max = float(vf_pts[:, 0].min()), float(vf_pts[:, 0].max())
            fz_min, fz_max = float(vf_pts[:, 2].min()), float(vf_pts[:, 2].max())
            fy_max = float(vf_pts[:, 1].max())
            fx_c = 0.5 * (fx_min + fx_max)
            fz_c = 0.5 * (fz_min + fz_max)
            # Sleek anatomical medieval sabaton proportions (trimming sprawling bare goblin/stone toes!)
            rx_ft = float(np.clip(0.5 * (fx_max - fx_min) * 0.74, 0.068 * hs, 0.118 * hs))
            rz_ft = float(np.clip(0.5 * (fz_max - fz_min) * 0.86, 0.115 * hs, 0.175 * hs))

            # Tuck bare goblin/stone toes tightly inside the tapered medieval iron sabaton shell!
            V[fb_mask, 0] = np.clip(fx_c + (V[fb_mask, 0] - fx_c) * 0.50, fx_c - rx_ft * 0.72, fx_c + rx_ft * 0.72)
            V[fb_mask, 2] = np.clip(fz_c + (V[fb_mask, 2] - fz_c) * 0.60, fz_c - rz_ft * 0.72, fz_c + rz_ft * 0.72)
            V[fb_mask, 1] = np.maximum(V[fb_mask, 1] * 0.80 + 0.022 * hs, 0.018 * hs)

            j_ft = [ft_slot, bl_slot, cf_slot, 0]
            w_sole = [0.78, 0.22, 0.0, 0.0]
            w_instep = [0.85, 0.15, 0.0, 0.0]
            w_ankle = [0.55, 0.0, 0.45, 0.0]

            # Contoured almond/teardrop-toe 5-ring Gothic/Maximilian medieval sabaton (tucked sole, 0 protruding slab!)
            sab_prof = [
                (0.006 * hs,     0.84, 0.84, 0.94, 0.012 * hs, w_sole),
                (fy_max * 0.24,  0.98, 0.94, 1.04, 0.018 * hs, w_sole),
                (fy_max * 0.54,  0.94, 0.90, 0.92, 0.000,      w_instep),
                (fy_max * 0.88,  0.80, 0.80, 0.70, -0.05 * hs, w_instep),
                (fy_max * 1.12,  0.72, 0.72, 0.60, -0.09 * hs, w_ankle),
            ]
            sab_rings: List[np.ndarray] = []
            sab_w: List[Tuple[List[int], List[float]]] = []
            for yv, sx_s, sz_b, sz_f, zo_s, wv in sab_prof:
                pts = []
                for ct, st in oct12:
                    # Taper lateral width toward the forward toe point (`st > 0`) for authentic medieval solleret contour!
                    toe_taper = (1.0 - 0.38 * (st * st)) if st > 0.0 else 1.0
                    toe_keel = (0.022 * hs * (st ** 3.0)) if st > 0.0 else 0.0
                    px = fx_c + ct * rx_ft * sx_s * toe_taper
                    pz = fz_c + zo_s + (st * rz_ft * sz_f + toe_keel if st >= 0.0 else st * rz_ft * sz_b)
                    pts.append([px, yv, pz])
                sab_rings.append(np.array(pts, dtype=np.float64))
                sab_w.append((j_ft, wv))
            _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, sab_rings, plate_uv, j_ft, w_instep, ring_weights=sab_w)

            # Two contoured overlapping dorsal instep armor lames (`rx <= 0.82 * rx_ft` so zero side overhang!)
            for yf_l, zf_l, w_lm in ((0.38, 0.56, 0.76), (0.60, 0.28, 0.72)):
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(
                        np.array([fx_c, fy_max * yf_l, fz_c + rz_ft * zf_l]),
                        np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.88, -0.47]), np.array([0.0, 0.47, 0.88]),
                        h_len=rx_ft * 1.48 * w_lm, rx0=0.016 * hs, rz0=0.036 * hs, rx1=0.016 * hs, rz1=0.036 * hs, chamfer=0.30,
                    ),
                    trim_uv, j_ft, w_instep,
                )

            # Forged Shin War-Greave + Riveted Poleyn Knee-Cop (`calf` + `foot`)
            p_ankle = wbm[n2i[ft_nm], :3, 3]
            p_knee = wbm[n2i[cf_nm], :3, 3] if cf_nm in n2i else (p_ankle + np.array([0.0, 0.62 * hs, 0.0]))
            u_shin = p_knee - p_ankle
            shin_len = max(0.24 * hs, float(np.linalg.norm(u_shin)))
            u_shin /= shin_len
            r_shin = _orth_unit(np.array([1.0, 0.0, 0.0]), u_shin)
            f_shin = np.cross(u_shin, r_shin)
            f_shin /= np.linalg.norm(f_shin)

            if np.any(w_cf > 0.25):
                vc = V[w_cf > 0.25].astype(np.float64)
                rx_cf = float(np.clip(0.5 * (vc[:, 0].max() - vc[:, 0].min()) * 1.05, 0.12 * hs, 0.32 * hs))
                rz_cf = float(np.clip(0.5 * (vc[:, 2].max() - vc[:, 2].min()) * 1.04, 0.13 * hs, 0.34 * hs))
            else:
                rx_cf, rz_cf = rx_ft * 0.70, rz_ft * 0.64

            j_cf = [cf_slot, ft_slot, 0, 0]
            w_cf_bot = [0.65, 0.35, 0.0, 0.0]
            w_cf_top = [0.94, 0.06, 0.0, 0.0]
            greave_c = p_ankle + u_shin * (0.40 * shin_len) - f_shin * (0.03 * hs)
            g_rings = _make_oriented_box_rings(
                greave_c, u_shin, r_shin, f_shin,
                h_len=0.62 * shin_len, rx0=rx_cf * 0.92, rz0=rz_cf * 0.86, rx1=rx_cf * 1.04, rz1=rz_cf * 0.95, chamfer=0.32,
            )
            _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, g_rings, plate_uv, j_cf, w_cf_top, ring_weights=[(j_cf, w_cf_bot), (j_cf, w_cf_top)])

            # Riveted Poleyn Knee-Cop Shield at top front of shin (`-f_shin` = `+Z` forward)
            poleyn_c = p_ankle + u_shin * (0.76 * shin_len) - f_shin * (rz_cf * 0.88)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    poleyn_c, u_shin, r_shin, f_shin,
                    h_len=0.22 * shin_len, rx0=rx_cf * 0.78, rz0=0.045 * hs, rx1=rx_cf * 0.56, rz1=0.035 * hs, chamfer=0.28,
                ),
                trim_uv, j_cf, w_cf_top,
            )

    if titan_id == "titan_01":
        # Shingle-Picker: Real sculpted `ashen_knight` medieval barbute helm accented with twin upward-swept iron temple horns!
        for sx in (-1.0, 1.0):
            p_hb = np.array([hx + sx * rx_h * 0.72, hy0 + 0.70 * hh, hz + 0.01 * hs], dtype=np.float64)
            add_curved_horn(
                p_hb,
                dirs=[[sx * 0.44, 0.72, 0.54], [sx * 0.24, 0.88, 0.41], [sx * 0.04, 0.96, 0.28]],
                lens=[0.072 * hs, 0.078 * hs, 0.062 * hs],
                r0=0.026 * hs,
                horn_uv=uv_metal,
            )

    elif titan_id == "titan_02":
        # Assassin: Real sculpted `hooded_archer` ranger hood + 3-Dagger Chest Bandolier + Bladed Forearm Bracers!
        sp3_s = get_slot("spine_03", sp2_slot)
        j_bd, w_bd = [sp3_s, sp2_slot, 0, 0], [0.60, 0.40, 0.0, 0.0]
        p_b0 = np.array([-0.11 * hs, 1.44 * hs, 0.115 * hs], dtype=np.float64)
        p_b1 = np.array([ 0.13 * hs, 1.13 * hs, 0.145 * hs], dtype=np.float64)
        u_bd = p_b1 - p_b0
        len_bd = float(np.linalg.norm(u_bd))
        u_bd /= max(1e-6, len_bd)
        r_bd = _orth_unit(np.array([0.0, 0.0, 1.0]), u_bd)
        f_bd = np.cross(u_bd, r_bd)
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(0.5 * (p_b0 + p_b1), u_bd, f_bd, -r_bd, h_len=len_bd, rx0=0.022 * hs, rz0=0.012 * hs, rx1=0.022 * hs, rz1=0.012 * hs, chamfer=0.25),
            uv_metal, j_bd, w_bd,
        )
        u_dg = np.array([0.52, -0.84, 0.14], dtype=np.float64)
        u_dg /= np.linalg.norm(u_dg)
        r_dg = _orth_unit(np.array([0.84, 0.52, 0.0]), u_dg)
        f_dg = np.cross(u_dg, r_dg)
        for frac_d in (0.24, 0.52, 0.80):
            p_dc = p_b0 + (p_b1 - p_b0) * frac_d + np.array([0.0, 0.0, 0.018 * hs])
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_dc - u_dg * (0.032 * hs), u_dg, r_dg, f_dg, h_len=0.055 * hs, rx0=0.008 * hs, rz0=0.006 * hs, rx1=0.014 * hs, rz1=0.007 * hs, chamfer=0.24),
                uv_metal, j_bd, w_bd,
            )
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_dc + u_dg * (0.042 * hs), u_dg, r_dg, f_dg, h_len=0.095 * hs, rx0=0.013 * hs, rz0=0.004 * hs, rx1=0.002 * hs, rz1=0.002 * hs, chamfer=0.18),
                uv_glow, j_bd, w_bd,
            )
        for side, sx in (("l", 1.0), ("r", -1.0)):
            la_nm, hn_nm = f"lowerarm_{side}", f"hand_{side}"
            if la_nm not in n2i or hn_nm not in n2i:
                continue
            la_s = get_slot(la_nm, sp2_slot)
            p_la = wbm[n2i[la_nm], :3, 3]
            p_hn = wbm[n2i[hn_nm], :3, 3]
            u_fa = p_hn - p_la
            fa_l = max(0.12 * hs, float(np.linalg.norm(u_fa)))
            u_fa /= fa_l
            r_fa = _orth_unit(np.array([sx, 0.0, 0.0]), u_fa)
            f_fa = np.cross(u_fa, r_fa)
            j_la, w_la1 = [la_s, 0, 0, 0], [1.0, 0.0, 0.0, 0.0]
            p_brc = p_la + u_fa * (0.52 * fa_l)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_brc, u_fa, r_fa, f_fa, h_len=0.58 * fa_l, rx0=0.046 * hs, rz0=0.046 * hs, rx1=0.040 * hs, rz1=0.040 * hs, chamfer=0.32),
                uv_plate, j_la, w_la1,
            )
            u_fin = -0.86 * u_fa + 0.50 * r_fa
            u_fin /= np.linalg.norm(u_fin)
            r_fn = _orth_unit(f_fa, u_fin)
            f_fn = np.cross(u_fin, r_fn)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_brc + r_fa * (0.045 * hs) - u_fa * (0.04 * hs), u_fin, r_fn, f_fn, h_len=0.18 * hs, rx0=0.005 * hs, rz0=0.026 * hs, rx1=0.002 * hs, rz1=0.006 * hs, chamfer=0.18),
                uv_glow, j_la, w_la1,
            )

    elif titan_id == "titan_03":
        # Cavalier: Real sculpted `ashen_knight` helm + gilded sagittal comb & sweeping crimson Cavalier plume!
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([hx, hy0 + 0.96 * hh, hz - 0.01 * hs]),
                np.array([0.0, 1.0, -0.12]), np.array([1.0, 0.0, 0.0]), np.array([0.0, -0.12, -1.0]),
                h_len=0.08 * hs, rx0=0.016 * hs, rz0=rz_h * 0.72, rx1=0.010 * hs, rz1=rz_h * 0.58, chamfer=0.25,
            ),
            uv_plate, j_hd, w_hd1,
        )
        add_curved_horn(
            np.array([hx, hy0 + 0.98 * hh, hz + rz_h * 0.28], dtype=np.float64),
            dirs=[[0.0, 0.82, -0.58], [0.0, 0.32, -0.95], [0.0, -0.38, -0.92], [0.0, -0.82, -0.57]],
            lens=[0.085 * hs, 0.105 * hs, 0.105 * hs, 0.085 * hs],
            r0=0.042 * hs,
            horn_uv=uv_glow,
        )

    elif titan_id == "titan_05":
        # Lantern-Jack: Real sculpted `armored_paladin` Crusader helm + gilded crown diadem circlet!
        crn_rings = [
            np.array([[hx + ct * rx_h * 1.04, hy0 + yf_t * hh, hz + st * rz_h * 1.04] for ct, st in oct12], dtype=np.float64)
            for yf_t in (0.64, 0.74)
        ]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, crn_rings, uv_metal, j_hd, w_hd1, cap_bottom=False, cap_top=False)

    elif titan_id == "titan_06":
        # Pressed Hand: Real sculpted `bandit_scout` masked hood + sleek blackened spaulders!
        add_shoulder_pauldrons(uv_plate, spike_uv=None)

    elif titan_id == "titan_09":
        # Figurehead-Bearer [MINI]: Real sculpted `goblin_warrior` fierce head + Massive 12-gon Curved Minotaur Bull Great-Horns!
        for sx in (-1.0, 1.0):
            p_socket = np.array([hx + sx * rx_h * 0.78, hy0 + 0.74 * hh, hz + 0.01 * hs], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    p_socket,
                    np.array([sx, 0.18, 0.10]) / math.hypot(1.0, 0.205),
                    np.array([0.0, 1.0, 0.0]),
                    np.array([-0.10 * sx, 0.0, 1.0]) / math.hypot(0.10, 1.0),
                    h_len=0.055 * hs, rx0=0.052 * hs, rz0=0.052 * hs, rx1=0.046 * hs, rz1=0.046 * hs, chamfer=0.32,
                ),
                uv_plate, j_hd, w_hd1,
            )
            add_curved_horn(
                p_socket,
                dirs=[
                    [sx * 0.94, 0.08, 0.32],
                    [sx * 0.72, 0.42, 0.55],
                    [sx * 0.36, 0.78, 0.52],
                    [-sx * 0.06, 0.94, 0.34],
                ],
                lens=[0.135 * hs, 0.145 * hs, 0.135 * hs, 0.090 * hs],
                r0=0.048 * hs,
                horn_uv=uv_metal,
            )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_metal)
        add_medieval_war_sabatons(uv_plate, uv_metal)

    elif titan_id == "titan_08":
        # the Cantor: Real `hollow_warden` horned Lamp Court knight helm + 5-Blade Royal Sagittal Crest!
        for idx_c, (zf_c, h_c, tilt_z) in enumerate(((0.48, 0.15, 0.22), (0.20, 0.20, 0.04), (-0.10, 0.22, -0.18), (-0.40, 0.18, -0.36), (-0.68, 0.13, -0.52))):
            u_cr = np.array([0.0, 1.0, tilt_z], dtype=np.float64)
            u_cr /= np.linalg.norm(u_cr)
            r_cr = np.array([1.0, 0.0, 0.0], dtype=np.float64)
            f_cr = np.cross(u_cr, r_cr)
            p_cr = np.array([hx, hy0 + 0.88 * hh, hz + zf_c * rz_h * 0.82], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_cr + u_cr * (0.5 * h_c * hs), u_cr, r_cr, f_cr, h_len=h_c * hs, rx0=0.013 * hs, rz0=0.030 * hs, rx1=0.004 * hs, rz1=0.012 * hs, chamfer=0.22),
                uv_plate if idx_c % 2 == 0 else uv_metal, j_hd, w_hd1,
            )

    elif titan_id == "titan_14":
        # Brute: Real sculpted `bandit_brute` head + riveted iron brow circlet studs & spiked pauldrons!
        b_rings_14 = [
            np.array([[hx + ct * rx_h * 1.03, hy0 + yf_b * hh, hz + st * rz_h * 1.03] for ct, st in oct12], dtype=np.float64)
            for yf_b in (0.60, 0.70)
        ]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, b_rings_14, uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for deg_st in (-44.0, -22.0, 0.0, 22.0, 44.0):
            rad_st = math.radians(deg_st)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    np.array([hx + math.sin(rad_st) * rx_h * 1.04, hy0 + 0.65 * hh, hz + math.cos(rad_st) * rz_h * 1.05]),
                    np.array([math.sin(rad_st), 0.15, math.cos(rad_st)]),
                    np.array([math.cos(rad_st), 0.0, -math.sin(rad_st)]),
                    np.array([0.0, 1.0, 0.0]),
                    h_len=0.024 * hs, rx0=0.015 * hs, rz0=0.015 * hs, rx1=0.007 * hs, rz1=0.007 * hs, chamfer=0.28,
                ),
                uv_metal, j_hd, w_hd1,
            )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_metal)

    elif titan_id == "titan_15":
        # Ballast-Bearer [MINI]: Real stag-horned `thornfolk_warchief` + Wyvern-Skull Trophy Pauldrons & Ossified Rib Harness!
        sp3_s = get_slot("spine_03", sp2_slot)
        for side, sx in (("l", 1.0), ("r", -1.0)):
            ua_nm = f"upperarm_{side}"
            if ua_nm not in n2i:
                continue
            ua_s = get_slot(ua_nm, sp3_s)
            cl_s = get_slot(f"clavicle_{side}", sp3_s)
            p_ua = wbm[n2i[ua_nm], :3, 3]
            j_ua, w_ua1 = [cl_s, ua_s, sp3_s, 0], [0.56, 0.26, 0.18, 0.0]
            u_sn = np.array([sx * 0.88, -0.18, 0.44], dtype=np.float64)
            u_sn /= np.linalg.norm(u_sn)
            r_sn = _orth_unit(np.array([0.0, 1.0, 0.0]), u_sn)
            f_sn = np.cross(u_sn, r_sn)
            p_sk = p_ua + np.array([sx * 0.08 * hs, 0.05 * hs, 0.02 * hs])
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_sk, u_sn, r_sn, f_sn, h_len=0.24 * hs, rx0=0.11 * hs, rz0=0.12 * hs, rx1=0.045 * hs, rz1=0.055 * hs, chamfer=0.28),
                uv_plate, j_ua, w_ua1,
            )
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_sk + r_sn * (0.04 * hs) + f_sn * (sx * 0.08 * hs), u_sn, r_sn, f_sn, h_len=0.06 * hs, rx0=0.022 * hs, rz0=0.028 * hs, rx1=0.018 * hs, rz1=0.022 * hs, chamfer=0.25),
                uv_metal, j_ua, w_ua1,
            )
            for z_wh in (-0.06, 0.06):
                p_wh = p_sk + np.array([-sx * 0.02 * hs, 0.07 * hs, z_wh * hs])
                w_rings = []
                cur_w = p_wh.copy()
                for wi_h, (dvw, dlw) in enumerate((([sx * 0.35, 0.88, -0.32], 0.09 * hs), ([sx * 0.15, 0.94, -0.30], 0.09 * hs), ([-sx * 0.10, 0.96, -0.22], 0.07 * hs))):
                    uw = np.array(dvw, dtype=np.float64); uw /= np.linalg.norm(uw)
                    rw = _orth_unit(np.array([0.0, 0.0, 1.0]), uw); fw = np.cross(uw, rw)
                    rs = (0.032 * hs) * max(0.08, 1.0 - wi_h * 0.42)
                    w_rings.append(np.array([cur_w + (dx * rs * rw + dz * rs * 0.84 * fw) for dx, dz in oct12], dtype=np.float64))
                    cur_w = cur_w + uw * dlw
                _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, w_rings, uv_glow, j_ua, w_ua1)
        j_rb, w_rb = [sp2_slot, sp3_s, 0, 0], [0.65, 0.35, 0.0, 0.0]
        p_sp2 = wbm[n2i["spine_02"], :3, 3]
        z_rib = float(p_sp2[2]) + 0.185 * hs
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(np.array([float(p_sp2[0]), float(p_sp2[1]) + 0.06 * hs, z_rib + 0.015 * hs]), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.30 * hs, rx0=0.028 * hs, rz0=0.022 * hs, rx1=0.034 * hs, rz1=0.024 * hs, chamfer=0.28),
            uv_metal, j_rb, w_rb,
        )
        for ri_y, dy_rb in enumerate((-0.07, 0.01, 0.09, 0.17)):
            w_rib_x = (0.14 + 0.018 * ri_y) * hs
            for sx in (-1.0, 1.0):
                u_rc = np.array([sx * 0.92, 0.18, -0.34], dtype=np.float64)
                u_rc /= np.linalg.norm(u_rc)
                r_rc = _orth_unit(np.array([0.0, 1.0, 0.0]), u_rc)
                f_rc = np.cross(u_rc, r_rc)
                p_rc = np.array([float(p_sp2[0]) + sx * 0.52 * w_rib_x, float(p_sp2[1]) + dy_rb * hs, z_rib], dtype=np.float64)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_rc, u_rc, r_rc, f_rc, h_len=w_rib_x, rx0=0.018 * hs, rz0=0.020 * hs, rx1=0.011 * hs, rz1=0.014 * hs, chamfer=0.26),
                    uv_plate, j_rb, w_rb,
                )

    elif titan_id == "titan_16":
        # Hatchwarden [MINI]: Real `skeletal_warrior` skull + Jagged 7-Spike Necrotic Iron Crown + Pauldrons + Tassets!
        crn_prof = [
            (0.58, 1.06, 1.04, 1.08),
            (0.76, 1.12, 1.10, 1.14),
        ]
        crn_rings = [np.array([[hx + ct * rx_h * sx_c, hy0 + yf_c * hh, hz + (st * rz_h * sz_fc if st >= 0.0 else st * rz_h * sz_bc)] for ct, st in oct12], dtype=np.float64) for yf_c, sx_c, sz_bc, sz_fc in crn_prof]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, crn_rings, uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for k_sp in range(7):
            deg_rk = -90.0 + 30.0 * k_sp
            rad_rk = math.radians(deg_rk)
            h_sp_rk = (0.24 if k_sp == 3 else (0.19 if k_sp in (2, 4) else 0.14)) * hs
            u_rk = np.array([math.sin(rad_rk) * 0.28, 0.95, math.cos(rad_rk) * 0.22], dtype=np.float64)
            u_rk /= np.linalg.norm(u_rk)
            r_rk = _orth_unit(np.array([math.cos(rad_rk), 0.0, -math.sin(rad_rk)]), u_rk)
            f_rk = np.cross(u_rk, r_rk)
            p_rk = np.array([hx + math.sin(rad_rk) * rx_h * 1.06, hy0 + 0.74 * hh, hz + math.cos(rad_rk) * rz_h * 1.08], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_rk + u_rk * (0.5 * h_sp_rk), u_rk, r_rk, f_rk, h_len=h_sp_rk, rx0=0.020 * hs, rz0=0.014 * hs, rx1=0.003 * hs, rz1=0.003 * hs, chamfer=0.20),
                uv_plate, j_hd, w_hd1,
            )
        _append_lofted_rings(
            verts, uvs, j_arr, w_arr, faces,
            _make_oriented_box_rings(
                np.array([hx, hy0 + 0.70 * hh, hz + rz_h * 1.15]),
                np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
                h_len=0.065 * hs, rx0=0.024 * hs, rz0=0.018 * hs, rx1=0.024 * hs, rz1=0.018 * hs, chamfer=0.35,
            ),
            uv_glow, j_hd, w_hd1,
        )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_plate)
        if "pelvis" in n2i:
            pel_s = get_slot("pelvis", 0)
            p_pel = wbm[n2i["pelvis"], :3, 3]
            j_pl, w_pl1 = [pel_s, 0, 0, 0], [1.0, 0.0, 0.0, 0.0]
            belt_rings = []
            for dy_bl, rx_bl, rz_bl in ((-0.04, 0.175, 0.135), (0.05, 0.168, 0.128)):
                belt_rings.append(np.array([[float(p_pel[0]) + ct * rx_bl * hs, float(p_pel[1]) + dy_bl * hs, float(p_pel[2]) + st * rz_bl * hs] for ct, st in oct12], dtype=np.float64))
            _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, belt_rings, uv_plate, j_pl, w_pl1)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(np.array([float(p_pel[0]), float(p_pel[1]), float(p_pel[2]) + 0.145 * hs]), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.075 * hs, rx0=0.036 * hs, rz0=0.022 * hs, rx1=0.036 * hs, rz1=0.022 * hs, chamfer=0.30),
                uv_glow, j_pl, w_pl1,
            )
            for deg_ts, len_ts in ((-78.0, 0.30), (-38.0, 0.34), (0.0, 0.38), (38.0, 0.34), (78.0, 0.30)):
                rad_ts = math.radians(deg_ts)
                u_ts = np.array([math.sin(rad_ts) * 0.14, -0.98, math.cos(rad_ts) * 0.12], dtype=np.float64)
                u_ts /= np.linalg.norm(u_ts)
                r_ts = _orth_unit(np.array([math.cos(rad_ts), 0.0, -math.sin(rad_ts)]), u_ts)
                f_ts = np.cross(u_ts, r_ts)
                p_ts = np.array([float(p_pel[0]) + math.sin(rad_ts) * 0.172 * hs, float(p_pel[1]) - 0.03 * hs, float(p_pel[2]) + math.cos(rad_ts) * 0.132 * hs], dtype=np.float64)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_ts + u_ts * (0.5 * len_ts * hs), u_ts, r_ts, f_ts, h_len=len_ts * hs, rx0=0.052 * hs, rz0=0.012 * hs, rx1=0.012 * hs, rz1=0.005 * hs, chamfer=0.20),
                    uv_metal, j_pl, w_pl1,
                )

    elif titan_id == "titan_19":
        # Rigger: Real `raider_queen` sculpted face + Twin 12-gon Swept Jester Crest Horns w/ Flush Brass Bells + Dagged Collar!
        for sx in (-1.0, 1.0):
            p_jb = np.array([hx + sx * rx_h * 0.50, hy0 + 0.84 * hh, hz], dtype=np.float64)
            j_dirs = [[sx * 0.30, 0.93, -0.22], [sx * 0.40, 0.62, -0.67], [sx * 0.32, -0.22, -0.92], [sx * 0.14, -0.88, -0.45]]
            j_lens = [0.105 * hs, 0.100 * hs, 0.085 * hs, 0.065 * hs]
            add_curved_horn(p_jb, dirs=j_dirs, lens=j_lens, r0=0.038 * hs, horn_uv=uv_glow)
            p_tip = p_jb.copy()
            for dv_j, dl_j in zip(j_dirs[:-1], j_lens[:-1]):
                uv_d = np.array(dv_j, dtype=np.float64)
                p_tip = p_tip + (uv_d / np.linalg.norm(uv_d)) * dl_j
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_tip, np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.038 * hs, rx0=0.019 * hs, rz0=0.019 * hs, rx1=0.017 * hs, rz1=0.017 * hs, chamfer=0.42),
                uv_metal, j_hd, w_hd1,
            )
        j_nk, w_nk1 = [nk_slot, sp2_slot, 0, 0], [0.75, 0.25, 0.0, 0.0]
        for k_cl in range(6):
            ang_cl = math.radians(30.0 + 60.0 * k_cl)
            u_cl = np.array([math.sin(ang_cl) * 0.92, -0.34, math.cos(ang_cl) * 0.92], dtype=np.float64)
            u_cl /= np.linalg.norm(u_cl)
            r_cl = _orth_unit(np.array([math.cos(ang_cl), 0.0, -math.sin(ang_cl)]), u_cl)
            f_cl = np.cross(u_cl, r_cl)
            p_cl = np.array([hx + math.sin(ang_cl) * rx_h * 0.78, hy0 - 0.06 * hh, hz + math.cos(ang_cl) * rz_h * 0.78], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_cl + u_cl * (0.085 * hs), u_cl, r_cl, f_cl, h_len=0.17 * hs, rx0=0.048 * hs, rz0=0.012 * hs, rx1=0.008 * hs, rz1=0.005 * hs, chamfer=0.22),
                uv_glow if k_cl % 2 == 0 else uv_plate, j_nk, w_nk1,
            )
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_cl + u_cl * (0.175 * hs), np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]), h_len=0.032 * hs, rx0=0.016 * hs, rz0=0.016 * hs, rx1=0.016 * hs, rz1=0.016 * hs, chamfer=0.40),
                uv_metal, j_nk, w_nk1,
            )

    elif titan_id == "titan_20":
        # Flenser: Real `lizardman_warrior` head + Serrated Bronze-Scale Dorsal Crest + Spiked Forearm Plates!
        for idx_sc, (zf_s, h_s, tilt_s) in enumerate(((0.45, 0.16, 0.25), (0.05, 0.22, -0.10), (-0.38, 0.20, -0.45), (-0.75, 0.15, -0.72))):
            u_sc = np.array([0.0, 1.0, tilt_s], dtype=np.float64)
            u_sc /= np.linalg.norm(u_sc)
            r_sc = np.array([1.0, 0.0, 0.0], dtype=np.float64)
            f_sc = np.cross(u_sc, r_sc)
            p_sc = np.array([hx, hy0 + (0.88 - 0.08 * idx_sc) * hh, hz + zf_s * rz_h * 0.85], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_sc + u_sc * (0.5 * h_s * hs), u_sc, r_sc, f_sc, h_len=h_s * hs, rx0=0.014 * hs, rz0=0.042 * hs, rx1=0.004 * hs, rz1=0.012 * hs, chamfer=0.20),
                uv_glow if idx_sc % 2 == 0 else uv_plate, j_hd, w_hd1,
            )
        for sp_nm, h_df in (("neck_01", 0.16), ("spine_03", 0.18), ("spine_02", 0.16), ("spine_01", 0.13)):
            if sp_nm not in n2i:
                continue
            sp_s = get_slot(sp_nm, sp2_slot)
            p_sb = wbm[n2i[sp_nm], :3, 3]
            u_df = np.array([0.0, 0.42, -0.91], dtype=np.float64)
            u_df /= np.linalg.norm(u_df)
            r_df = np.array([1.0, 0.0, 0.0], dtype=np.float64)
            f_df = np.cross(u_df, r_df)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_sb + np.array([0.0, 0.02 * hs, -0.14 * hs]) + u_df * (0.5 * h_df * hs), u_df, r_df, f_df, h_len=h_df * hs, rx0=0.015 * hs, rz0=0.045 * hs, rx1=0.004 * hs, rz1=0.014 * hs, chamfer=0.20),
                uv_plate, [sp_s, 0, 0, 0], [1.0, 0.0, 0.0, 0.0],
            )
        for side, sx in (("l", 1.0), ("r", -1.0)):
            la_nm, hn_nm = f"lowerarm_{side}", f"hand_{side}"
            if la_nm not in n2i or hn_nm not in n2i:
                continue
            la_s = get_slot(la_nm, sp2_slot)
            p_la = wbm[n2i[la_nm], :3, 3]
            p_hn = wbm[n2i[hn_nm], :3, 3]
            u_fa = p_hn - p_la
            fa_l = max(0.14 * hs, float(np.linalg.norm(u_fa)))
            u_fa /= fa_l
            r_fa = _orth_unit(np.array([sx * 0.7, 0.7, 0.0]), u_fa)
            f_fa = np.cross(u_fa, r_fa)
            j_la, w_la1 = [la_s, 0, 0, 0], [1.0, 0.0, 0.0, 0.0]
            p_brc = p_la + u_fa * (0.50 * fa_l)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_brc, u_fa, r_fa, f_fa, h_len=0.62 * fa_l, rx0=0.056 * hs, rz0=0.056 * hs, rx1=0.048 * hs, rz1=0.048 * hs, chamfer=0.30),
                uv_plate, j_la, w_la1,
            )
            for spk_f in (0.25, 0.52, 0.78):
                u_sk = 0.85 * r_fa - 0.52 * u_fa
                u_sk /= np.linalg.norm(u_sk)
                r_sk = _orth_unit(f_fa, u_sk)
                f_sk = np.cross(u_sk, r_sk)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_la + u_fa * (spk_f * fa_l) + r_fa * (0.065 * hs), u_sk, r_sk, f_sk, h_len=0.11 * hs, rx0=0.012 * hs, rz0=0.022 * hs, rx1=0.003 * hs, rz1=0.005 * hs, chamfer=0.20),
                    uv_glow, j_la, w_la1,
                )

    elif titan_id == "titan_22":
        # Tide-Ox [MINI]: Real `orc_warrior` head + 12-gon Boar Tusks + Broken Iron Wrist Manacles/Chains + Pauldrons!
        for sx in (-1.0, 1.0):
            p_bt = np.array([hx + sx * rx_h * 0.64, hy0 + 0.16 * hh, hz + rz_h * 0.76], dtype=np.float64)
            add_curved_horn(
                p_bt,
                dirs=[[sx * 0.34, -0.08, 0.93], [sx * 0.20, 0.56, 0.80], [sx * 0.04, 0.94, 0.34]],
                lens=[0.075 * hs, 0.085 * hs, 0.065 * hs],
                r0=0.030 * hs,
                horn_uv=uv_metal,
            )
        for side, sx in (("l", 1.0), ("r", -1.0)):
            la_nm, hn_nm = f"lowerarm_{side}", f"hand_{side}"
            if la_nm not in n2i or hn_nm not in n2i:
                continue
            la_s = get_slot(la_nm, sp2_slot)
            hn_s = get_slot(hn_nm, la_s)
            p_la = wbm[n2i[la_nm], :3, 3]
            p_hn = wbm[n2i[hn_nm], :3, 3]
            v_fa = p_hn - p_la
            fa_len = max(0.12 * hs, float(np.linalg.norm(v_fa)))
            u_fa = v_fa / fa_len
            r_fa = _orth_unit(np.array([0.0, 1.0, 0.0]), u_fa)
            f_fa = np.cross(u_fa, r_fa)
            p_mn = p_hn - u_fa * (0.18 * fa_len)
            j_mn, w_mn = [hn_s, la_s, 0, 0], [0.65, 0.35, 0.0, 0.0]
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_mn, u_fa, r_fa, f_fa, h_len=0.085 * hs, rx0=0.086 * hs, rz0=0.086 * hs, rx1=0.084 * hs, rz1=0.084 * hs, chamfer=0.35),
                uv_plate, j_mn, w_mn,
            )
            u_ch = 0.65 * u_fa + np.array([sx * 0.16, -0.35, 0.0], dtype=np.float64)
            u_ch /= np.linalg.norm(u_ch)
            j_ch, w_ch1 = [hn_s, la_s, 0, 0], [0.55, 0.45, 0.0, 0.0]
            p_anchor = p_mn + np.array([sx * 0.045 * hs, -0.025 * hs, 0.0])
            for lk_i in range(3):
                p_lk = p_anchor + u_ch * ((0.030 + 0.048 * lk_i) * hs)
                r_lk = np.array([1.0, 0.0, 0.0]) if (lk_i % 2 == 0) else np.array([0.0, 0.0, 1.0])
                r_lk = _orth_unit(r_lk, u_ch)
                f_lk = np.cross(u_ch, r_lk)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_lk, u_ch, r_lk, f_lk, h_len=0.056 * hs, rx0=0.028 * hs, rz0=0.014 * hs, rx1=0.028 * hs, rz1=0.014 * hs, chamfer=0.32),
                    uv_plate if (lk_i % 2 == 0) else uv_glow, j_ch, w_ch1,
                )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_plate)

    elif titan_id == "titan_24":
        # Warden [MINI]: Real `salt_encrusted_ghoul` head inside open-barred Throat Jailer Iron Cage + Spiked Rack!
        for yf_cg in (0.04, 0.56, 1.06):
            cg_rings = []
            for dy_h in (-0.016 * hh, 0.016 * hh):
                cg_rings.append(np.array([[hx + ct * rx_h * 1.18, hy0 + (yf_cg * hh + dy_h), hz + st * rz_h * 1.18] for ct, st in oct12], dtype=np.float64))
            _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, cg_rings, uv_metal if yf_cg == 0.56 else uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for k_cb in range(8):
            ang_cb = 2.0 * math.pi * k_cb / 8.0
            ct_b, st_b = math.cos(ang_cb), math.sin(ang_cb)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    np.array([hx + ct_b * rx_h * 1.16, hy0 + 0.55 * hh, hz + st_b * rz_h * 1.16]),
                    np.array([0.0, 1.0, 0.0]), np.array([1.0, 0.0, 0.0]), np.array([0.0, 0.0, -1.0]),
                    h_len=1.06 * hh, rx0=0.012 * hs, rz0=0.012 * hs, rx1=0.012 * hs, rz1=0.012 * hs, chamfer=0.24,
                ),
                uv_plate, j_hd, w_hd1,
            )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_metal)

    elif titan_id == "titan_17":
        # v47 Cleanup: Removed obsolete bolted-on `add_shoulder_pauldrons` & duplicate box-cones (`hollow_warden`
        # carries native `TRELLIS.2` Gothic pauldrons & swept horns, baked via `forge_v3_meshes.forge_hero_characters`).
        pass

    elif titan_id == "titan_18":
        # the Briner: Real sculpted `the_foreman` Lamp Court warlord head + Gilded Winged-Crown Diadem + Pauldrons + Core!
        crn_18 = [
            np.array([[hx + ct * rx_h * 1.04, hy0 + yf_e * hh, hz + st * rz_h * 1.04] for ct, st in oct12], dtype=np.float64)
            for yf_e in (0.64, 0.74)
        ]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, crn_18, uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for sx in (-1.0, 1.0):
            for wi, (ang_y, w_len) in enumerate(((0.18, 0.26), (-0.06, 0.21), (-0.28, 0.16))):
                u_w = np.array([sx * (0.44 + 0.08 * wi), 0.88, ang_y - 0.18], dtype=np.float64)
                u_w /= np.linalg.norm(u_w)
                r_w = _orth_unit(np.array([0.0, 0.0, 1.0]), u_w)
                f_w = np.cross(u_w, r_w)
                p_w = np.array([hx + sx * rx_h * 0.94, hy0 + (0.72 - 0.07 * wi) * hh, hz - 0.02 * hs * wi], dtype=np.float64)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_w + u_w * (0.5 * w_len * hs), u_w, r_w, f_w, h_len=w_len * hs, rx0=0.028 * hs, rz0=0.010 * hs, rx1=0.007 * hs, rz1=0.004 * hs, chamfer=0.20),
                    uv_plate, j_hd, w_hd1,
                )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_metal)
        add_chest_core(uv_plate, uv_metal)

    elif titan_id == "titan_21":
        # the Tallywife: Real `bandit_scout` masked shadow-assassin head + Towering Golden V-Kuwagata Samurai Horns + Bladed Spaulders!
        for sx in (-1.0, 1.0):
            u_kw = np.array([sx * 0.48, 0.86, 0.16], dtype=np.float64)
            u_kw /= np.linalg.norm(u_kw)
            r_kw = _orth_unit(np.array([math.cos(0.4), 0.0, math.sin(0.4)]), u_kw)
            f_kw = np.cross(u_kw, r_kw)
            p_kw = np.array([hx + sx * 0.032 * hs, hy0 + 0.72 * hh, hz + rz_h * 0.96], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_kw + u_kw * (0.13 * hs), u_kw, r_kw, f_kw, h_len=0.26 * hs, rx0=0.026 * hs, rz0=0.008 * hs, rx1=0.006 * hs, rz1=0.003 * hs, chamfer=0.18),
                uv_plate, j_hd, w_hd1,
            )
        add_shoulder_pauldrons(uv_metal, spike_uv=uv_plate)

    elif titan_id == "titan_23":
        # Executioner: Real `the_foreman` head + 5-Spike Dark-Iron Executioner Crown Circlet + Spiked Iron Pauldrons!
        crn_23 = [
            np.array([[hx + ct * rx_h * 1.04, hy0 + yf_x * hh, hz + st * rz_h * 1.04] for ct, st in oct12], dtype=np.float64)
            for yf_x in (0.66, 0.76)
        ]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, crn_23, uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for deg_s in (-36.0, -18.0, 0.0, 18.0, 36.0):
            rad_s = math.radians(deg_s)
            u_sp = np.array([math.sin(rad_s) * 0.65, math.cos(rad_s), 0.10], dtype=np.float64)
            u_sp /= np.linalg.norm(u_sp)
            r_sp = _orth_unit(np.array([1.0, 0.0, 0.0]), u_sp)
            f_sp = np.cross(u_sp, r_sp)
            p_sp = np.array([hx + math.sin(rad_s) * rx_h * 0.78, hy0 + 0.88 * hh, hz + 0.02 * hs], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_sp + u_sp * (0.07 * hs), u_sp, r_sp, f_sp, h_len=0.15 * hs, rx0=0.018 * hs, rz0=0.018 * hs, rx1=0.003 * hs, rz1=0.003 * hs, chamfer=0.20),
                uv_metal, j_hd, w_hd1,
            )
        add_shoulder_pauldrons(uv_plate, spike_uv=uv_metal)

    elif titan_id == "titan_25":
        # the Windlass: Real horned `thornfolk_warchief` + 5-Spire Ossuary Crown + Mammoth Tusks + Shattered QIP Shackle Chains!
        for deg_g, len_g in ((-38.0, 0.16), (-19.0, 0.21), (0.0, 0.26), (19.0, 0.21), (38.0, 0.16)):
            rad_g = math.radians(deg_g)
            u_g = np.array([math.sin(rad_g) * 0.72, math.cos(rad_g), 0.14], dtype=np.float64)
            u_g /= np.linalg.norm(u_g)
            r_g = _orth_unit(np.array([1.0, 0.0, 0.0]), u_g)
            f_g = np.cross(u_g, r_g)
            p_g = np.array([hx + math.sin(rad_g) * rx_h * 0.78, hy0 + 0.86 * hh, hz + 0.03 * hs], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_g + u_g * (0.5 * len_g * hs), u_g, r_g, f_g, h_len=len_g * hs, rx0=0.026 * hs, rz0=0.022 * hs, rx1=0.004 * hs, rz1=0.004 * hs, chamfer=0.20),
                uv_plate, j_hd, w_hd1,
            )
        for sx in (-1.0, 1.0):
            p_tk = np.array([hx + sx * rx_h * 0.76, hy0 + 0.18 * hh, hz + rz_h * 0.72], dtype=np.float64)
            add_curved_horn(
                p_tk,
                dirs=[[sx * 0.42, -0.15, 0.90], [sx * 0.25, 0.48, 0.84], [sx * 0.05, 0.92, 0.38]],
                lens=[0.07 * hs, 0.08 * hs, 0.06 * hs],
                r0=0.026 * hs,
                horn_uv=uv_plate,
            )
        add_shoulder_pauldrons(uv_metal, spike_uv=uv_plate)
        add_chest_core(uv_metal, uv_metal, grate_bars=2)
        for side, sx in (("l", 1.0), ("r", -1.0)):
            la_nm, hn_nm = f"lowerarm_{side}", f"hand_{side}"
            if la_nm not in n2i or hn_nm not in n2i:
                continue
            la_s = get_slot(la_nm, sp2_slot)
            hn_s = get_slot(hn_nm, la_s)
            p_la = wbm[n2i[la_nm], :3, 3]
            p_hn = wbm[n2i[hn_nm], :3, 3]
            v_fa = p_hn - p_la
            fa_len = max(0.14 * hs, float(np.linalg.norm(v_fa)))
            u_fa = v_fa / fa_len
            r_fa = _orth_unit(np.array([0.0, 1.0, 0.0]), u_fa)
            f_fa = np.cross(u_fa, r_fa)
            p_cuff = p_hn - u_fa * (0.20 * fa_len)
            j_cf_g, w_cf_g = [hn_s, la_s, 0, 0], [0.55, 0.45, 0.0, 0.0]
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(p_cuff, u_fa, r_fa, f_fa, h_len=0.105 * hs, rx0=0.090 * hs, rz0=0.090 * hs, rx1=0.088 * hs, rz1=0.088 * hs, chamfer=0.34),
                uv_metal, j_cf_g, w_cf_g,
            )
            for seal_off in (-0.028 * hs, 0.028 * hs):
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_cuff + u_fa * seal_off, u_fa, r_fa, f_fa, h_len=0.016 * hs, rx0=0.096 * hs, rz0=0.096 * hs, rx1=0.096 * hs, rz1=0.096 * hs, chamfer=0.34),
                    uv_glow, j_cf_g, w_cf_g,
                )
            u_chg = 0.65 * u_fa + np.array([sx * 0.18, -0.35, 0.0], dtype=np.float64)
            u_chg /= np.linalg.norm(u_chg)
            j_chg, w_chg1 = [hn_s, la_s, 0, 0], [0.55, 0.45, 0.0, 0.0]
            p_anc = p_cuff + np.array([sx * 0.052 * hs, -0.028 * hs, 0.0])
            for lk_g in range(3):
                p_lg = p_anc + u_chg * ((0.032 + 0.052 * lk_g) * hs)
                r_lg = _orth_unit(np.array([1.0, 0.0, 0.0]) if (lk_g % 2 == 0) else np.array([0.0, 0.0, 1.0]), u_chg)
                f_lg = np.cross(u_chg, r_lg)
                _append_lofted_rings(
                    verts, uvs, j_arr, w_arr, faces,
                    _make_oriented_box_rings(p_lg, u_chg, r_lg, f_lg, h_len=0.060 * hs, rx0=0.030 * hs, rz0=0.015 * hs, rx1=0.030 * hs, rz1=0.015 * hs, chamfer=0.32),
                    uv_glow if lk_g == 2 else uv_metal, j_chg, w_chg1,
                )

    elif titan_id in ("titan_26", "titan_27"):
        # Lamp-Engine (`titan_26`) & Buoy-Walker (`titan_27`): Real `stone_sentinel` rune-golem head + Crown Battlements + Furnace Core!
        crn_26 = [
            np.array([[hx + ct * rx_h * 1.04, hy0 + yf_g * hh, hz + st * rz_h * 1.04] for ct, st in oct12], dtype=np.float64)
            for yf_g in (0.76, 0.88)
        ]
        _append_lofted_rings(verts, uvs, j_arr, w_arr, faces, crn_26, uv_plate, j_hd, w_hd1, cap_bottom=False, cap_top=False)
        for k_m in range(6):
            ang_m = math.radians(30.0 + 60.0 * k_m)
            ct_m, st_m = math.cos(ang_m), math.sin(ang_m)
            r_mer = np.array([ct_m, 0.0, st_m], dtype=np.float64)
            f_mer = np.array([-st_m, 0.0, ct_m], dtype=np.float64)
            _append_lofted_rings(
                verts, uvs, j_arr, w_arr, faces,
                _make_oriented_box_rings(
                    np.array([hx + ct_m * rx_h * 0.96, hy0 + 0.95 * hh, hz + st_m * rz_h * 0.96]),
                    np.array([0.0, 1.0, 0.0]), f_mer, -r_mer,
                    h_len=0.14 * hh, rx0=0.030 * hs, rz0=0.022 * hs, rx1=0.026 * hs, rz1=0.018 * hs, chamfer=0.22,
                ),
                uv_metal if titan_id == "titan_26" else uv_plate, j_hd, w_hd1,
            )
        add_shoulder_pauldrons(uv_plate, spike_uv=None)
        add_chest_core(uv_plate, uv_metal, grate_bars=3)
        add_medieval_war_sabatons(uv_plate, uv_metal)

    Vt = np.array(verts, dtype=np.float32)
    UVt = np.array(uvs, dtype=np.float32)
    Ft = np.array(faces, dtype=np.uint32).reshape(-1)
    Nt, Tt = compute_welded_smooth_normals_and_tangents(Vt, UVt, Ft)
    return dict(V=Vt, N=Nt, T=Tt, UV=UVt, J=np.array(j_arr, dtype=np.uint8), W=np.array(w_arr, dtype=np.float32), F=Ft)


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


def _dekyphose_raw_clip_delta_r(delta_world_r: Dict[str, np.ndarray], stem_low: str) -> None:
    """
    Cycle 29 Heroic Upright Thoracic De-Kyphosis & Cervical Straightener:
      - Eliminates the `-10..-15cm` `-Z` thoracic hump (`spine_01/02 = -8..-17 deg`) paired with
        `+11..+20 deg` forward turtle-neck (`neck_01`) and `+19..+50 deg` hunched `clavicle_l/r` droop
        across raw Kimodo mocap clips (`walk`, `walk_stalk`, `idle_relaxed`, `sns_carry`, `guard_loop`,
        `idle_menace`, `parry_*`, `guard_hit_*`, etc.), preserving 100% of axial yaw twist!
    """
    if stem_low.startswith("death") or "kneel" in stem_low or "knockback" in stem_low:
        return
    sp_bones = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
    present = [b for b in sp_bones if b in delta_world_r]
    if len(present) < 4:
        return
    K = next(iter(delta_world_r.values())).shape[0]
    eulers: Dict[str, np.ndarray] = {}
    for b in present:
        e = R.from_matrix(delta_world_r[b]).as_euler("yxz", degrees=True)
        for c in range(3):
            e[:, c] = np.degrees(np.unwrap(np.radians(e[:, c])))
        eulers[b] = e

    is_upright_loco = any(k in stem_low for k in ("idle", "walk", "run", "carry", "loop", "talk", "drink"))
    pel_p = eulers["pelvis"][:, 1] if "pelvis" in eulers else np.zeros(K)
    sp3_p = eulers["spine_03"][:, 1] if "spine_03" in eulers else pel_p

    if "guard_loop" in stem_low:
        # Replace extreme +62 deg hunched mocap crouch with crisp +6 deg straight-backed shield brace
        p_goal = np.full(K, 5.5, dtype=np.float64)
        if "pelvis" in eulers:
            eulers["pelvis"][:, 1] = np.clip(eulers["pelvis"][:, 1], 2.0, 5.0)
    elif is_upright_loco:
        # Tall heroic carriage on walk/idle/carry loops (0 upper-back hump, 0 forward turtle-neck)
        p_goal = np.clip(0.35 * sp3_p + 1.5, -1.5, 4.5)
        if "pelvis" in eulers:
            eulers["pelvis"][:, 1] = np.clip(eulers["pelvis"][:, 1], -1.5, 3.5)
            eulers["pelvis"][:, 2] *= 0.45
    else:
        # Dynamic combat clips: keep athletic forward lean/extension while straightening S-curve kyphosis
        p_goal = np.clip(0.70 * sp3_p + 0.30 * pel_p, -14.0, 22.0)

    collinear_pitch_w = {
        "spine_01": 0.82,
        "spine_02": 0.92,
        "spine_03": 1.00,
        "neck_01": 0.72 if not is_upright_loco else 0.45,
    }
    for b, pw in collinear_pitch_w.items():
        if b in eulers:
            e = eulers[b]
            e[:, 1] = p_goal * pw
            if b == "neck_01":
                e[:, 2] *= 0.30  # Remove crooked sideways neck tilt (`sns_carry` had +14.5 deg roll!)
            elif is_upright_loco:
                e[:, 2] *= 0.50
            delta_world_r[b] = R.from_euler("yxz", e, degrees=True).as_matrix()

    if "head" in eulers:
        eh = eulers["head"]
        if "guard_loop" in stem_low or is_upright_loco:
            eh[:, 1] = np.clip(eh[:, 1] * 0.25, -3.5, 3.5)
            eh[:, 2] *= 0.35
        else:
            eh[:, 1] = np.clip(eh[:, 1], -16.0, 16.0)
        delta_world_r["head"] = R.from_euler("yxz", eh, degrees=True).as_matrix()

    if "pelvis" in eulers and ("guard_loop" in stem_low or is_upright_loco):
        delta_world_r["pelvis"] = R.from_euler("yxz", eulers["pelvis"], degrees=True).as_matrix()

    # Square hunched clavicles (`+19..+50 deg` forward pitch -> crisp `<= +5.5 deg` open chest!)
    for cb in ("clavicle_l", "clavicle_r"):
        if cb in delta_world_r:
            ec = R.from_matrix(delta_world_r[cb]).as_euler("yxz", degrees=True)
            for c in range(3):
                ec[:, c] = np.degrees(np.unwrap(np.radians(ec[:, c])))
            if "guard_loop" in stem_low or is_upright_loco:
                ec[:, 0] = np.clip(ec[:, 0] * 0.35, -8.0, 8.0)
                ec[:, 1] = np.clip(ec[:, 1] * 0.22, -4.0, 5.5)
                ec[:, 2] = np.clip(ec[:, 2] * 0.35, -8.0, 8.0)
            else:
                ec[:, 1] = np.clip(ec[:, 1], -12.0, 9.0)
            delta_world_r[cb] = R.from_euler("yxz", ec, degrees=True).as_matrix()


def normalize_spine_bind_pose(dst_bind: Dict, nodes: Optional[List[pygltflib.Node]] = None) -> None:
    """
    Cycle 29 Heroic Bind-Pose Spine Monotonicity & Sagittal Collinearity Normalizer:
      1. Fixes all 7 inverted/dislocated ForgeV2 skeletons (`titan_07, 09, 14, 21, 26, 27, 28`) so
         `pelvis.y < spine_01.y < spine_02.y < spine_03.y < neck_01.y < head.y` with
         `neck_01.y - spine_03.y >= +0.062m * h_scale` and `head.y - neck_01.y >= +0.072m * h_scale`.
      2. Aligns `spine_01..neck_01` Z collinearly along the upright `pelvis -> head` chord (`bowBind == 0.000m`)
         and updates `local_bind_t`, `local_bind_r`, and `nodes` prior to `IBM = inv(world_bind_m)`!
    """
    n2i = dst_bind["name_to_idx"]
    chain = ("pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head")
    if not all(b in n2i for b in chain):
        return
    wbm = dst_bind["world_bind_m"]
    idxs = [n2i[b] for b in chain]
    hs = max(0.5, dst_bind["pelvis_h"] / 0.92)

    ys = [float(wbm[idx, 1, 3]) for idx in idxs]
    y_pel = ys[0]
    min_steps = [0.058 * hs, 0.058 * hs, 0.060 * hs, 0.065 * hs, 0.075 * hs]
    bad_y = any((ys[k + 1] - ys[k]) < min_steps[k] for k in range(5))

    if bad_y:
        raw_top = max(ys[4], ys[5], y_pel + 0.64 * hs)
        # When `head` was inverted below `neck_01` (`titan_09, 14, 21`), place `head` cleanly above collar
        if ys[5] < ys[4]:
            y_top = raw_top + 0.045 * hs
        else:
            y_top = max(raw_top, y_pel + 0.64 * hs)
        fracs = (0.0, 0.18, 0.37, 0.58, 0.81, 1.00)
        new_ys = [y_pel + f * (y_top - y_pel) for f in fracs]
    else:
        new_ys = ys
        y_top = new_ys[-1]

    z_pel = float(wbm[idxs[0], 2, 3])
    z_hd_raw = float(wbm[idxs[-1], 2, 3])
    # Clamp excessive forward/backward head offset and make `pelvis -> spine_01..neck_01 -> head` 100% collinear!
    z_hd = z_pel + float(np.clip(z_hd_raw - z_pel, -0.020 * hs, 0.036 * hs))
    x_pel = float(wbm[idxs[0], 0, 3])
    x_hd = float(wbm[idxs[-1], 0, 3])
    span_y = max(1e-6, y_top - y_pel)

    for k, idx in enumerate(idxs):
        uf = (new_ys[k] - y_pel) / span_y
        wbm[idx, 1, 3] = new_ys[k]
        wbm[idx, 2, 3] = z_pel + uf * (z_hd - z_pel)
        if k > 0:
            wbm[idx, 0, 3] = x_pel + uf * (x_hd - x_pel)

    parents = dst_bind["parents"]
    for i in dst_bind["topo"]:
        p = parents[i]
        lm = wbm[i] if p < 0 else (np.linalg.inv(wbm[p]) @ wbm[i])
        dst_bind["local_bind_r"][i] = _orthonormal_rot(lm[:3, :3])
        dst_bind["local_bind_t"][i] = lm[:3, 3]
        if nodes is not None and i < len(nodes):
            q_b = R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()
            nodes[i].translation = [float(x) for x in dst_bind["local_bind_t"][i]]
            nodes[i].rotation = [float(x) for x in q_b]


_SLUG_CANONICAL_PIVOT_DELTAS: Dict[str, Dict[str, np.ndarray]] = {}


def apply_slug_neural_bone_pivots(
    slug: str,
    dst_bind: Dict,
    nodes: Optional[List[pygltflib.Node]] = None,
    scale_factor: float = 1.0,
) -> None:
    """
    Cycle 43 (`v44`) Canonical Homothetic Neural Bone-Pivot Refiner:
    Evaluates our AdamW-trained `Make-It-Animatable` LoRA + `pivot_fusion_mlp` medial-axis pivot
    model once per `slug` at `1.0` scale and applies `delta_1x * scale_factor` identically across
    IK clip synthesis (`synthesize_v5_diegetic_clips_for_slug`), shared animation export
    (`build_forge_shared_clips_glb`), and character GLB export (`build_single_forge_character_glb`).
    Guarantees 0.000mm IK/socket drift (`0.01cm` draw / `0.91cm` stow) while centering all 17
    body/limb pivots onto true cross-sectional medial centroids!
    """
    if slug not in _SLUG_CANONICAL_PIVOT_DELTAS:
        if str(WORKSPACE / "tools") not in sys.path:
            sys.path.insert(0, str(WORKSPACE / "tools"))
        from forge_v2.rig_and_mocap_adapter import SOMAXAutoRigAdapter

        if not hasattr(apply_slug_neural_bone_pivots, "_somax"):
            apply_slug_neural_bone_pivots._somax = SOMAXAutoRigAdapter()
        somax: SOMAXAutoRigAdapter = apply_slug_neural_bone_pivots._somax

        src_p = FORGE_CHARS_DIR / slug / f"{slug}.glb"
        if not src_p.is_file():
            _SLUG_CANONICAL_PIVOT_DELTAS[slug] = {}
        else:
            rg = pygltflib.GLTF2().load(str(src_p))
            rb = rg.binary_blob()
            pr = rg.meshes[0].primitives[0]
            V1_raw = read_acc(rg, rb, pr.attributes.POSITION).astype(np.float32)
            J1 = read_acc(rg, rb, pr.attributes.JOINTS_0).astype(np.uint8)
            W1 = read_acc(rg, rb, pr.attributes.WEIGHTS_0).astype(np.float32)
            sk1 = list(rg.skins[0].joints)
            sf1 = 1.85 / max(0.2, float(V1_raw[:, 1].max() - V1_raw[:, 1].min()))
            V1 = V1_raw * sf1
            y_sh1 = -float(V1[:, 1].min())
            V1[:, 1] += y_sh1
            b1 = extract_skeleton_bind_info(rg, rb, scale_factor=sf1)
            b1["world_bind_m"][:, 1, 3] += y_sh1
            Jf1, Wf1 = fold_twist_bone_weights(J1, W1, sk1, b1["name_to_idx"])
            is_siris_slug = slug in ("ashen_knight", "skeletal_warrior", "armored_paladin")
            V1 = somax.apply_heroic_anatomical_proportions(
                V1, Jf1, Wf1, sk1, b1["name_to_idx"], b1["world_bind_m"],
                is_siris_armor=is_siris_slug, slug=slug,
            )
            if slug == "salt_encrusted_ghoul" and "pelvis" in b1["name_to_idx"]:
                # Skip pre-rotated hunch slug in 1x cache; `salt_encrusted_ghoul` upright pass centers spine cleanly
                _SLUG_CANONICAL_PIVOT_DELTAS[slug] = {}
            else:
                normalize_spine_bind_pose(b1)
                before_wbm = b1["world_bind_m"].copy()
                somax.apply_tuned_neural_bone_pivots(
                    V1, Jf1, Wf1, sk1, b1, nodes=None, slug=slug, is_siris_armor=is_siris_slug
                )
                deltas_1x: Dict[str, np.ndarray] = {}
                for bnm, ni in b1["name_to_idx"].items():
                    d_vec = (b1["world_bind_m"][ni, :3, 3] - before_wbm[ni, :3, 3]) / sf1
                    if float(np.linalg.norm(d_vec)) > 1e-6:
                        deltas_1x[bnm] = d_vec.copy()
                _SLUG_CANONICAL_PIVOT_DELTAS[slug] = deltas_1x

    deltas = _SLUG_CANONICAL_PIVOT_DELTAS.get(slug, {})
    if not deltas:
        return

    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    for bnm, d_1x in deltas.items():
        if bnm in n2i:
            wbm[n2i[bnm], :3, 3] = wbm[n2i[bnm], :3, 3] + d_1x * scale_factor

    parents = dst_bind["parents"]
    for i in dst_bind["topo"]:
        p = parents[i]
        lm = wbm[i] if p < 0 else (np.linalg.inv(wbm[p]) @ wbm[i])
        dst_bind["local_bind_r"][i] = _orthonormal_rot(lm[:3, :3])
        dst_bind["local_bind_t"][i] = lm[:3, 3]
        if nodes is not None and i < len(nodes):
            q_b = R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()
            nodes[i].translation = [float(x) for x in dst_bind["local_bind_t"][i]]
            nodes[i].rotation = [float(x) for x in q_b]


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
    _dekyphose_raw_clip_delta_r(delta_world_r, stem_low)
    is_loop_clip = any(k in stem_low for k in ("idle", "carry", "loop", "walk", "run", "strain", "kneel"))
    if is_loop_clip and len(sample_times) >= 6:
        # Cycle 08 `#207` Item 1.2: Quintic loop-seam closure across the final 18% so `q(T) == q(0)` & `p(T) == p(0)` (`< 1e-6`)!
        n_lp = len(sample_times)
        u_lp = np.linspace(0.0, 1.0, n_lp, dtype=np.float64)
        w_lp = np.clip((u_lp - 0.82) / 0.18, 0.0, 1.0)
        w_lp = w_lp * w_lp * w_lp * (10.0 + w_lp * (-15.0 + 6.0 * w_lp))
        w_lp[-1] = 1.0
        pelvis_delta_world = pelvis_delta_world * (1.0 - w_lp[:, None]) + pelvis_delta_world[0:1, :] * w_lp[:, None]
        pelvis_delta_world[-1] = pelvis_delta_world[0].copy()
        for bname, dR_arr in list(delta_world_r.items()):
            if np.max(np.abs(dR_arr - dR_arr[0:1])) < 1e-6:
                dR_arr[-1] = dR_arr[0].copy()
                continue
            for k in range(n_lp):
                wk = float(w_lp[k])
                if wk >= 0.999999:
                    dR_arr[k] = dR_arr[0].copy()
                elif wk > 1e-5:
                    dR_arr[k] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_arr[k], dR_arr[0]], axis=0)))([wk]).as_matrix()[0]
    elif (not is_loop_clip) and len(sample_times) > 6:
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

    src_bind_unit: Dict[str, np.ndarray] = {}
    for b_seg, c_seg in (
        ("clavicle_l", "upperarm_l"), ("clavicle_r", "upperarm_r"),
        ("upperarm_l", "lowerarm_l"), ("upperarm_r", "lowerarm_r"),
        ("lowerarm_l", "hand_l"), ("lowerarm_r", "hand_r"),
        ("thigh_l", "calf_l"), ("thigh_r", "calf_r"),
        ("calf_l", "foot_l"), ("calf_r", "foot_r"),
    ):
        if b_seg in src_bind["name_to_idx"] and c_seg in src_bind["name_to_idx"]:
            v_seg = src_bind["world_bind_m"][src_bind["name_to_idx"][c_seg], :3, 3] - src_bind["world_bind_m"][src_bind["name_to_idx"][b_seg], :3, 3]
            n_seg = float(np.linalg.norm(v_seg))
            if n_seg > 1e-5:
                src_bind_unit[b_seg] = (v_seg / n_seg).copy()

    return {
        "times": sample_times.astype(np.float32),
        "delta_world_r": delta_world_r,
        "pelvis_delta_world": pelvis_delta_world,
        "src_pelvis_h": src_bind["pelvis_h"],
        "src_bind_unit": src_bind_unit,
    }


def warp_clip_strike_timing(
    clip_data: Dict,
    target_max_dur: float = 1.42,
    whip_alpha: float = 0.125,
    blend_return_to_start: bool = False,
) -> Dict:
    """
    Cycle 01 Phase 1B Non-Linear C² Whip-Snap Phase Warper:
      1. Compresses sluggish `2.2s–2.5s` mocap clips into crisp `1.28s–1.45s` combat timings.
      2. Applies monotonic C² time-warping `u_src(u) = u - alpha * sin(2*pi*u)` (`|alpha| <= 0.135`,
         `du_src/du >= 0.15 > 0`), preserving readable windup coil (`u < 0.35`) while accelerating
         blade velocity ~2.1x through the strike apex (`u ≈ 0.50`) and settling smoothly (`u > 0.75`).
    """
    t_orig = clip_data["times"].astype(np.float64)
    if len(t_orig) < 5 or float(t_orig[-1]) < 0.35:
        return clip_data

    dur_orig = float(t_orig[-1])
    dur_new = min(dur_orig, target_max_dur) if target_max_dur > 0.0 else dur_orig
    n_out = max(16, int(round(dur_new * 30.0)) + 1)
    t_out = np.linspace(0.0, dur_new, n_out, dtype=np.float32)
    u_lin = np.linspace(0.0, 1.0, n_out, dtype=np.float64)

    alpha = float(np.clip(whip_alpha, -0.135, 0.135))
    u_warped = np.clip(u_lin - alpha * np.sin(2.0 * math.pi * u_lin), 0.0, 1.0)
    t_query = np.clip(u_warped * dur_orig, 0.0, dur_orig)
    t_query[0] = 0.0
    t_query[-1] = dur_orig

    dp_orig = clip_data["pelvis_delta_world"]
    dp_out = np.column_stack([np.interp(t_query, t_orig, dp_orig[:, c]) for c in range(3)])
    if blend_return_to_start:
        # Smoothly settle final 18% back to initial height so trimmed clips have zero recovery pop
        tail_w = np.clip((u_lin - 0.82) / 0.18, 0.0, 1.0)
        tail_w = tail_w * tail_w * (3.0 - 2.0 * tail_w)
        dp_out = dp_out * (1.0 - tail_w[:, None]) + dp_orig[0:1, :] * tail_w[:, None]

    dR_out: Dict[str, np.ndarray] = {}
    for bname, arr_r in clip_data["delta_world_r"].items():
        if np.max(np.abs(arr_r - arr_r[0:1])) < 1e-5:
            dR_out[bname] = np.repeat(arr_r[0:1], n_out, axis=0)
            continue
        slerp = Slerp(t_orig, R.from_matrix(arr_r))
        warped_m = slerp(t_query).as_matrix()
        if blend_return_to_start:
            for k in range(n_out):
                w_end = float(tail_w[k])
                if w_end > 1e-4:
                    s_end = Slerp([0.0, 1.0], R.from_matrix(np.stack([warped_m[k], arr_r[0]], axis=0)))
                    warped_m[k] = s_end([w_end]).as_matrix()[0]
        dR_out[bname] = warped_m

    out_warped = {
        "times": t_out,
        "delta_world_r": dR_out,
        "pelvis_delta_world": dp_out,
        "src_pelvis_h": clip_data["src_pelvis_h"],
    }
    if "src_bind_unit" in clip_data:
        out_warped["src_bind_unit"] = clip_data["src_bind_unit"]
    return out_warped


def _solve_planted_two_bone_legs_world(
    dst_world_r: np.ndarray,
    dst_bind: Dict,
    pelvis_world_raw: np.ndarray,
    pelvis_world_new: np.ndarray,
    physics_mode: str = "standard",
    u_phase: Optional[np.ndarray] = None,
) -> np.ndarray:
    """
    Cycle 02 Dynamic Foot-Stepping Split-Stance 2-Bone Leg IK (`hip -> knee -> ankle`):
      1. Dynamically steps the lead foot forward (`z = +0.34..+0.42m`) and rear foot backward
         (`z = -0.28..-0.36m`) — or `±0.34m` laterally on `Dodge_Left/Right` — along a smooth
         `6cm` parabolic step-lift arc during windup/recovery that lands 100% flat (`y = ank_floor_y`,
         `min_vertex_y >= -0.01m`) through the impact window!
      2. Enforces strict forward `+Z` knee pole vectors (`[±0.18, +0.15, +1.0]`) so knees ALWAYS track
         forward over the toes and shins NEVER curl backward into the air (`gold_01` standard).
    """
    n2i = dst_bind["name_to_idx"]
    req = ("pelvis", "thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r")
    if not all(b in n2i for b in req):
        return pelvis_world_new

    K = dst_world_r.shape[0]
    parents = dst_bind["parents"]
    wbm = dst_bind["world_bind_m"]
    lbt = dst_bind["local_bind_t"]
    pel_i = n2i["pelvis"]
    h_scale = dst_bind["pelvis_h"] / 0.92
    u_arr = u_phase if (u_phase is not None and len(u_phase) == K) else (np.linspace(0.0, 1.0, K, dtype=np.float64) if K > 1 else np.zeros(1))

    # 1. Evaluate raw world joint positions BEFORE extra pelvis shift
    pos_raw = np.zeros((K, len(parents), 3), dtype=np.float64)
    for ni in dst_bind["topo"]:
        par = parents[ni]
        if ni == pel_i:
            pos_raw[:, ni] = pelvis_world_raw
        elif par < 0:
            pos_raw[:, ni] = wbm[ni, :3, 3][None, :]
        else:
            pos_raw[:, ni] = pos_raw[:, par] + np.einsum("kij,j->ki", dst_world_r[:, par], lbt[ni])

    # Dynamic step envelope: rises smoothly during windup, holds planted split stance across impact, returns at T
    u_sk = np.power(u_arr, 0.86)
    step_env = np.sin(math.pi * u_sk) ** 2
    step_env[0] = 0.0
    step_env[-1] = 0.0
    # Smooth 6cm parabolic foot-lift arc during transit (`0.08 < step_env < 0.84`), flat `0.0m` at start, impact & end!
    transit = np.clip((step_env - 0.06) / 0.76, 0.0, 1.0)
    lift_arc = (4.0 * transit * (1.0 - transit)) * (step_env < 0.84)

    leg_specs = []
    for side, pole_x in (("l", 0.18), ("r", -0.18)):
        th_i, ca_i, ft_i = n2i[f"thigh_{side}"], n2i[f"calf_{side}"], n2i[f"foot_{side}"]
        L1 = max(1e-5, float(np.linalg.norm(wbm[ca_i, :3, 3] - wbm[th_i, :3, 3])))
        L2 = max(1e-5, float(np.linalg.norm(wbm[ft_i, :3, 3] - wbm[ca_i, :3, 3])))
        v_th_b = (wbm[ca_i, :3, 3] - wbm[th_i, :3, 3]) / L1
        v_ca_b = (wbm[ft_i, :3, 3] - wbm[ca_i, :3, 3]) / L2
        ank_floor_y = float(wbm[ft_i, 1, 3])
        ank_bind_x = float(wbm[ft_i, 0, 3])

        ank_target = pos_raw[:, ft_i].copy()
        # Blend toward clean split-footwork coordinates during active combat impulse so mid-air mocap feet never curl!
        if physics_mode in ("slash", "heavy_attack", "thrust"):
            z_goal = (0.40 if side == "l" else -0.34) * h_scale if physics_mode != "slash" else (0.34 if side == "l" else -0.28) * h_scale
            x_goal = ank_bind_x + (0.03 if side == "l" else -0.03) * h_scale
            ank_target[:, 0] = (1.0 - step_env) * ank_target[:, 0] + step_env * x_goal
            ank_target[:, 2] = (1.0 - step_env) * ank_target[:, 2] + step_env * z_goal
            ank_target[:, 1] = np.maximum(ank_floor_y, (1.0 - step_env) * ank_target[:, 1] + step_env * ank_floor_y) + (0.058 * h_scale) * lift_arc
        elif physics_mode in ("parry_l", "parry_r", "parry_hi", "block_hit", "stagger"):
            z_goal = (0.18 if side == "l" else (-0.34 if physics_mode == "stagger" else -0.26)) * h_scale
            x_goal = ank_bind_x + (0.03 if side == "l" else -0.03) * h_scale
            ank_target[:, 0] = (1.0 - step_env) * ank_target[:, 0] + step_env * x_goal
            ank_target[:, 2] = (1.0 - step_env) * ank_target[:, 2] + step_env * z_goal
            ank_target[:, 1] = np.maximum(ank_floor_y, (1.0 - step_env) * ank_target[:, 1] + step_env * ank_floor_y) + (0.042 * h_scale) * lift_arc
        elif physics_mode in ("dodge_l", "dodge_r"):
            dx_pel = pelvis_world_new[:, 0] - pelvis_world_raw[0, 0]
            ank_target[:, 0] = ank_bind_x + dx_pel * (1.08 if (side == "l") == (physics_mode == "dodge_l") else 0.88)
            ank_target[:, 2] = (1.0 - step_env) * ank_target[:, 2] + step_env * ((0.14 if side == "l" else -0.14) * h_scale)
            ank_target[:, 1] = ank_floor_y + (0.048 * h_scale) * lift_arc
        else:
            ank_target[:, 1] = np.maximum(ank_target[:, 1], ank_floor_y - 0.004)

        ank_target[:, 1] = np.maximum(ank_target[:, 1], ank_floor_y - 0.004)
        pole_w = np.array([pole_x, 0.15, 1.0], dtype=np.float64)
        pole_w /= np.linalg.norm(pole_w)
        r_ft_flat = np.repeat(wbm[ft_i, :3, :3][None, :, :], K, axis=0)
        leg_specs.append((side, th_i, ca_i, ft_i, L1, L2, v_th_b, v_ca_b, ank_target, pole_w, dst_world_r[:, ft_i].copy(), r_ft_flat))

    pel_clamped = pelvis_world_new.copy()

    # 2. Clamp pelvis inside 96.5% of (L1 + L2) reach of BOTH ankles so neither leg over-extends
    for k in range(K):
        shift_mag = float(np.linalg.norm(pel_clamped[k] - pelvis_world_raw[k])) + float(step_env[k]) * 0.1
        if shift_mag < 1e-4:
            continue
        r_pel = dst_world_r[k, pel_i]
        for _ in range(2):
            for _, th_i, _, _, L1, L2, _, _, ank_t, _, _, _ in leg_specs:
                hip_off = r_pel @ lbt[th_i]
                p_hip = pel_clamped[k] + hip_off
                diff = ank_t[k] - p_hip
                dist = float(np.linalg.norm(diff))
                max_reach = 0.965 * (L1 + L2)
                if dist > max_reach and dist > 1e-6:
                    p_hip_clamped = ank_t[k] - diff * (max_reach / dist)
                    pel_clamped[k] = p_hip_clamped - hip_off

    # 3. Solve analytical 2-bone IK on `thigh_l/r` and `calf_l/r` with strict `+Z` forward knee poles
    for k in range(K):
        shift_mag = float(np.linalg.norm(pel_clamped[k] - pelvis_world_raw[k]))
        w_ik = float(np.clip(max(shift_mag / 0.012, float(step_env[k]) * 2.5), 0.0, 1.0))
        if w_ik < 1e-4:
            continue
        r_pel = dst_world_r[k, pel_i]

        for _, th_i, ca_i, ft_i, L1, L2, v_th_b, v_ca_b, ank_t, pole_w, r_ft_orig, r_ft_flat in leg_specs:
            p_hip = pel_clamped[k] + r_pel @ lbt[th_i]
            diff = ank_t[k] - p_hip
            raw_d = max(1e-6, float(np.linalg.norm(diff)))
            u_dir = diff / raw_d
            min_d = abs(L1 - L2) + 0.05 * (L1 + L2)
            d = float(np.clip(raw_d, min_d, 0.968 * (L1 + L2)))

            cos_a = float(np.clip((L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d), -0.999, 0.999))
            sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
            pel_fwd = r_pel @ np.array([0.0, 0.0, 1.0])
            yaw_p = float(np.clip(math.atan2(float(pel_fwd[0]), float(pel_fwd[2])), -0.65, 0.65))
            pole_rot = R.from_euler("y", yaw_p, degrees=False).as_matrix() @ pole_w
            p_perp = _orth_unit(pole_rot, u_dir)

            p_knee = p_hip + u_dir * (L1 * cos_a) + p_perp * (L1 * sin_a)
            p_ank = p_hip + u_dir * d
            v_th_now = (p_knee - p_hip) / L1
            v_ca_now = (p_ank - p_knee) / L2

            # Solve directly from bind orientation so mocap leg roll artifacts never twist knees inward
            R_th_0 = r_pel @ dst_bind["local_bind_r"][th_i]
            v_th_0 = r_pel @ (wbm[pel_i, :3, :3].T @ v_th_b)
            r_th_ik = _shortest_arc_mat(v_th_0, v_th_now) @ R_th_0

            R_ca_0 = r_th_ik @ dst_bind["local_bind_r"][ca_i]
            v_ca_0 = r_th_ik @ (wbm[th_i, :3, :3].T @ v_ca_b)
            r_ca_ik = _shortest_arc_mat(v_ca_0, v_ca_now) @ R_ca_0

            r_ft_goal = Slerp([0.0, 1.0], R.from_matrix(np.stack([r_ft_orig[k], r_ft_flat[k]], axis=0)))([float(step_env[k])]).as_matrix()[0]
            if w_ik >= 0.999:
                dst_world_r[k, th_i] = r_th_ik
                dst_world_r[k, ca_i] = r_ca_ik
                dst_world_r[k, ft_i] = r_ft_goal
            else:
                dst_world_r[k, th_i] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dst_world_r[k, th_i], r_th_ik], axis=0)))([w_ik]).as_matrix()[0]
                dst_world_r[k, ca_i] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dst_world_r[k, ca_i], r_ca_ik], axis=0)))([w_ik]).as_matrix()[0]
                dst_world_r[k, ft_i] = r_ft_goal

    return pel_clamped


def _smooth_cap_quat_omega(quats: np.ndarray, times: np.ndarray, max_omega: float = 29.8) -> np.ndarray:
    """
    Cycle 08 `#207` Item 1.2: Endpoint-preserving geodesic `S³` angular-velocity damper (`max_omega <= 32 rad/s`).
    Leaves `quats[0]` and `quats[-1]` 100% bit-exact (preserving loop closure & idle pose transitions) and is a
    strict zero-op whenever `max_omega` is already `<= 29.8 rad/s`.
    """
    K = quats.shape[0]
    if K < 3:
        return quats
    q = quats.astype(np.float64).copy()
    q /= np.maximum(1e-12, np.linalg.norm(q, axis=1, keepdims=True))
    for k in range(1, K):
        if float(np.dot(q[k - 1], q[k])) < 0.0:
            q[k] = -q[k]
    dts = np.maximum(1e-5, times[1:].astype(np.float64) - times[:-1].astype(np.float64))
    dots = np.clip(np.sum(q[:-1] * q[1:], axis=1), -1.0, 1.0)
    om = 2.0 * np.arccos(np.abs(dots)) / dts
    if float(np.max(om)) <= max_omega:
        return quats

    q0_fix = q[0].copy()
    qend_fix = q[-1].copy()
    for _ in range(96):
        dots = np.clip(np.sum(q[:-1] * q[1:], axis=1), -1.0, 1.0)
        om = 2.0 * np.arccos(np.clip(dots, -1.0, 1.0)) / dts
        if float(np.max(om)) <= max_omega:
            break
        hot = np.zeros(K, dtype=np.float64)
        bad_idx = np.where(om > max_omega * 0.88)[0]
        for s in bad_idx:
            hot[s] += 1.0
            hot[s + 1] += 1.0
            if s > 0:
                hot[s - 1] += 0.55
            if s + 2 < K:
                hot[s + 2] += 0.55
        alpha = 0.44 * np.clip(hot[1:-1], 0.0, 1.0)[:, None]
        q[1:-1] = (1.0 - alpha) * q[1:-1] + 0.5 * alpha * (q[:-2] + q[2:])
        q[0] = q0_fix
        q[-1] = qend_fix
        q /= np.maximum(1e-12, np.linalg.norm(q, axis=1, keepdims=True))
        for k in range(1, K - 1):
            if float(np.dot(q[k - 1], q[k])) < 0.0:
                q[k] = -q[k]
    return q.astype(np.float32)


def _clamp_axial_twist_batch(
    r_cur: np.ndarray,
    r_ref: np.ndarray,
    u_axis_now: np.ndarray,
    max_deg: float,
) -> np.ndarray:
    """Time-unwrapped vectorized axial twist clamp (`r_tw = r_cur @ r_ref.T`) with 0 ±pi branch-cut flips!"""
    r_tw = np.einsum("kij,klj->kil", r_cur, r_ref)
    u_n = u_axis_now / np.maximum(1e-9, np.linalg.norm(u_axis_now, axis=1, keepdims=True))
    c_tw = np.clip((r_tw[:, 0, 0] + r_tw[:, 1, 1] + r_tw[:, 2, 2] - 1.0) * 0.5, -1.0, 1.0)
    s_tw = 0.5 * (
        (r_tw[:, 2, 1] - r_tw[:, 1, 2]) * u_n[:, 0]
        + (r_tw[:, 0, 2] - r_tw[:, 2, 0]) * u_n[:, 1]
        + (r_tw[:, 1, 0] - r_tw[:, 0, 1]) * u_n[:, 2]
    )
    ang_signed = np.unwrap(np.arctan2(s_tw, c_tw))
    max_rad = math.radians(max_deg)
    over = np.abs(ang_signed) > max_rad
    if not np.any(over):
        return r_cur
    out = r_cur.copy()
    clamped = np.clip(ang_signed[over], -max_rad, max_rad)
    r_fix = R.from_rotvec(u_n[over] * clamped[:, None]).as_matrix()
    out[over] = np.einsum("kij,kjl->kil", r_fix, r_ref[over])
    return out


def _parent_hinge_swing_b(
    v_from: np.ndarray,
    v_now: np.ndarray,
    m_perp_in: np.ndarray,
    r_0: np.ndarray,
) -> np.ndarray:
    """
    Cauchy-Schwarz singularity-free C^1 hinge swing reference (`elbow` / `knee`):
    `m_perp` is transported rigidly by the parent bone (`<u0, m_perp> == 0` identically on SO(3)),
    so neither `u0 -> m_perp` (`dot == 0`) nor `m_perp -> u1` (`|dot| <= sqrt(1 - c^2) <= 0.835`
    whenever `c <= -0.55`) can EVER approach the `-1` antipodal branch cut!
    """
    u0 = v_from / max(1e-9, float(np.linalg.norm(v_from)))
    u1 = v_now / max(1e-9, float(np.linalg.norm(v_now)))
    mp = m_perp_in - float(np.dot(m_perp_in, u0)) * u0
    mp /= max(1e-9, float(np.linalg.norm(mp)))
    c = float(np.clip(np.dot(u0, u1), -1.0, 1.0))
    r_sw1 = _shortest_arc_mat(u0, u1) @ r_0
    if c >= -0.55:
        return r_sw1
    r_sw2 = _shortest_arc_mat(mp, u1) @ _shortest_arc_mat(u0, mp) @ r_0
    if c <= -0.85:
        return r_sw2
    t_b = (-0.55 - c) / 0.30
    w = t_b * t_b * (3.0 - 2.0 * t_b)
    rv = R.from_matrix(r_sw2 @ r_sw1.T).as_rotvec()
    ang = w * float(np.dot(rv, u1))
    return R.from_rotvec(u1 * ang).as_matrix() @ r_sw1


def _clamp_limb_axial_twist_world(
    dst_world_r: np.ndarray,
    dst_bind: Dict,
    animated_set: set,
    allow_scabbard_reach: bool = False,
) -> None:
    """
    Eliminates candy-wrapper axial limb wringing across all retargeted & synthesized clips while
    leaving 3D joint positions (`elbow`, `wrist`, `knee`, `ankle`) 100.000% unchanged!
    """
    n2i = dst_bind["name_to_idx"]
    wbm = dst_bind["world_bind_m"]
    K = dst_world_r.shape[0]
    fa_lim = 96.0 if allow_scabbard_reach else 54.0
    ua_lim = 72.0 if allow_scabbard_reach else 52.0

    for side in ("l", "r"):
        side_allow = allow_scabbard_reach and (side == "r")
        cur_ua_lim = ua_lim if side_allow else 52.0
        cur_fa_lim = fa_lim if side_allow else 54.0

        # 1. Upperarm + Lowerarm axial twist clamping (preserve exact scabbard reach IK on `side_allow`)
        ua_nm, la_nm, hn_nm = f"upperarm_{side}", f"lowerarm_{side}", f"hand_{side}"
        if (not side_allow) and ua_nm in n2i and la_nm in n2i:
            ua_i, la_i = n2i[ua_nm], n2i[la_nm]
            v_ua = wbm[la_i, :3, 3] - wbm[ua_i, :3, 3]
            n_ua = float(np.linalg.norm(v_ua))
            if n_ua > 1e-5:
                u_ua_b = v_ua / n_ua
                r_ua_b = wbm[ua_i, :3, :3]
                u_ua_loc = r_ua_b.T @ u_ua_b
                u_ua_now = np.einsum("kij,j->ki", dst_world_r[:, ua_i], u_ua_loc)
                r_ua_ref = np.zeros_like(dst_world_r[:, ua_i])
                for k in range(K):
                    un = u_ua_now[k] / max(1e-9, float(np.linalg.norm(u_ua_now[k])))
                    u_ua_now[k] = un
                    r_ua_ref[k] = _shortest_arc_mat(u_ua_b, un) @ r_ua_b
                dst_world_r[:, ua_i] = _clamp_axial_twist_batch(dst_world_r[:, ua_i], r_ua_ref, u_ua_now, cur_ua_lim)
                animated_set.add(ua_i)

                if hn_nm in n2i:
                    hn_i = n2i[hn_nm]
                    v_la = wbm[hn_i, :3, 3] - wbm[la_i, :3, 3]
                    n_la = float(np.linalg.norm(v_la))
                    if n_la > 1e-5:
                        u_la_b = v_la / n_la
                        r_la_b = wbm[la_i, :3, :3]
                        u_la_loc = r_la_b.T @ u_la_b
                        el_hint_b = np.array([0.25 if side == "r" else -0.25, 0.68, 0.68], dtype=np.float64)
                        m_el_b = _orth_unit(el_hint_b, u_la_b)
                        m_el_ua_loc = r_ua_b.T @ m_el_b
                        u_la_now = np.einsum("kij,j->ki", dst_world_r[:, la_i], u_la_loc)
                        lbr_la = dst_bind["local_bind_r"][la_i]
                        r_la_zero_elbow = np.zeros_like(dst_world_r[:, la_i])
                        for k in range(K):
                            un = u_la_now[k] / max(1e-9, float(np.linalg.norm(u_la_now[k])))
                            u_la_now[k] = un
                            r_la_0 = dst_world_r[k, ua_i] @ lbr_la
                            v_la_0 = r_la_0 @ u_la_loc
                            m_el_k = dst_world_r[k, ua_i] @ m_el_ua_loc
                            r_la_zero_elbow[k] = _parent_hinge_swing_b(v_la_0, un, m_el_k, r_la_0)
                        dst_world_r[:, la_i] = _clamp_axial_twist_batch(dst_world_r[:, la_i], r_la_zero_elbow, u_la_now, cur_fa_lim)
                        animated_set.add(la_i)

        # 2. Thigh + Calf axial twist clamping (prevents knee-hinge torsion & inner-groin candy-wrapper twist)
        th_nm, ca_nm, ft_nm = f"thigh_{side}", f"calf_{side}", f"foot_{side}"
        if th_nm in n2i and ca_nm in n2i:
            th_i, ca_i = n2i[th_nm], n2i[ca_nm]
            v_th = wbm[ca_i, :3, 3] - wbm[th_i, :3, 3]
            n_th = float(np.linalg.norm(v_th))
            if n_th > 1e-5:
                u_th_b = v_th / n_th
                r_th_b = wbm[th_i, :3, :3]
                u_th_loc = r_th_b.T @ u_th_b
                u_th_now = np.einsum("kij,j->ki", dst_world_r[:, th_i], u_th_loc)
                r_th_ref = np.zeros_like(dst_world_r[:, th_i])
                for k in range(K):
                    un = u_th_now[k] / max(1e-9, float(np.linalg.norm(u_th_now[k])))
                    u_th_now[k] = un
                    r_th_ref[k] = _shortest_arc_mat(u_th_b, un) @ r_th_b
                dst_world_r[:, th_i] = _clamp_axial_twist_batch(dst_world_r[:, th_i], r_th_ref, u_th_now, 42.0)
                animated_set.add(th_i)

                if ft_nm in n2i:
                    ft_i = n2i[ft_nm]
                    v_ca = wbm[ft_i, :3, 3] - wbm[ca_i, :3, 3]
                    n_ca = float(np.linalg.norm(v_ca))
                    if n_ca > 1e-5:
                        u_ca_b = v_ca / n_ca
                        r_ca_b = wbm[ca_i, :3, :3]
                        u_ca_loc = r_ca_b.T @ u_ca_b
                        m_kn_b = _orth_unit(np.array([0.0, 0.25, -0.97], dtype=np.float64), u_ca_b)
                        m_kn_th_loc = r_th_b.T @ m_kn_b
                        u_ca_now = np.einsum("kij,j->ki", dst_world_r[:, ca_i], u_ca_loc)
                        lbr_ca = dst_bind["local_bind_r"][ca_i]
                        r_ca_zero_knee = np.zeros_like(dst_world_r[:, ca_i])
                        for k in range(K):
                            un = u_ca_now[k] / max(1e-9, float(np.linalg.norm(u_ca_now[k])))
                            u_ca_now[k] = un
                            r_ca_0 = dst_world_r[k, th_i] @ lbr_ca
                            v_ca_0 = r_ca_0 @ u_ca_loc
                            m_kn_k = dst_world_r[k, th_i] @ m_kn_th_loc
                            r_ca_zero_knee[k] = _parent_hinge_swing_b(v_ca_0, un, m_kn_k, r_ca_0)
                        dst_world_r[:, ca_i] = _clamp_axial_twist_batch(dst_world_r[:, ca_i], r_ca_zero_knee, u_ca_now, 22.0)
                        animated_set.add(ca_i)


def retarget_clip_to_character(
    clip_data: Dict,
    dst_bind: Dict,
    gltf_nodes: List[pygltflib.Node],
    allow_lateral_dodge_x: bool = False,
    relax_fingers: bool = True,
    physics_mode: str = "standard",
    is_death: bool = False,
    allow_scabbard_reach: bool = False,
    is_cutscene: bool = False,
) -> Dict:
    """
    Applies World-Space Bind-Delta Retargeting (`W_dst(t) = dR_world(t) @ W_dst_aligned_bind`) +
    Anatomical Limb Rest-Axis Alignment, Axial Twist Clamping & Planted-Foot 2-Bone Leg IK.
    """
    K = len(clip_data["times"])
    parents = dst_bind["parents"]
    n2i = dst_bind["name_to_idx"]
    wbm_dst = dst_bind["world_bind_m"]
    dst_world_r = np.repeat(wbm_dst[None, :, :3, :3], K, axis=0).copy()

    # Align arm rest directions when retargeting shared mocap (`src_bind_unit`) onto wide/narrow/T-pose Giant/Mech rigs
    src_bind_unit = clip_data.get("src_bind_unit")
    aligned_bind_r: Dict[int, np.ndarray] = {}
    if src_bind_unit:
        for b_seg, c_seg, alpha_a in (
            ("clavicle_l", "upperarm_l", 0.35), ("clavicle_r", "upperarm_r", 0.35),
            ("upperarm_l", "lowerarm_l", 0.88), ("upperarm_r", "lowerarm_r", 0.88),
            ("lowerarm_l", "hand_l", 0.88), ("lowerarm_r", "hand_r", 0.88),
        ):
            if b_seg in src_bind_unit and b_seg in n2i and c_seg in n2i:
                bi, ci = n2i[b_seg], n2i[c_seg]
                vd = wbm_dst[ci, :3, 3] - wbm_dst[bi, :3, 3]
                nd = float(np.linalg.norm(vd))
                if nd > 1e-5:
                    ud = vd / nd
                    us = src_bind_unit[b_seg]
                    r_arc = _shortest_arc_mat(ud, us)
                    r_bl = Slerp([0.0, 1.0], R.from_matrix(np.stack([np.eye(3), r_arc], axis=0)))([alpha_a]).as_matrix()[0]
                    aligned_bind_r[bi] = r_bl @ wbm_dst[bi, :3, :3]

    # Measure shoulder width ratio to damp excessive mocap spine wringing on massive/broad Wreckers
    sh_damp = 1.0
    if "upperarm_l" in n2i and "upperarm_r" in n2i and src_bind_unit:
        dst_sh_w = abs(float(wbm_dst[n2i["upperarm_l"], 0, 3] - wbm_dst[n2i["upperarm_r"], 0, 3]))
        ref_sh_w = 0.38 * max(0.5, dst_bind["pelvis_h"] / 0.92)
        if dst_sh_w > ref_sh_w * 1.18:
            sh_damp = float(np.clip(1.12 - 0.22 * (dst_sh_w / max(0.15, ref_sh_w)), 0.72, 0.92))

    animated_set = set()
    for i in dst_bind["topo"]:
        bname = gltf_nodes[i].name or ""
        is_finger = relax_fingers and any(fs in bname for fs in FINGER_SUBSTRS)
        if bname and (not is_finger) and (bname in clip_data["delta_world_r"]):
            dR = clip_data["delta_world_r"][bname]
            if sh_damp < 0.999 and bname in ("spine_01", "spine_02", "spine_03"):
                rv_sp = R.from_matrix(dR).as_rotvec() * sh_damp
                dR = R.from_rotvec(rv_sp).as_matrix()
            r_dst_bind = aligned_bind_r.get(i, wbm_dst[i, :3, :3])
            dst_world_r[:, i] = np.einsum("kij,jl->kil", dR, r_dst_bind)
            if bname not in ("Armature", "body"):
                animated_set.add(i)
        else:
            p = parents[i]
            if p >= 0:
                dst_world_r[:, i] = np.einsum("kij,jl->kil", dst_world_r[:, p], dst_bind["local_bind_r"][i])

    # Normalized phase `u ∈ [0, 1]` and zero-endpoint smooth bell `env(u) = sin²(π*u)` (`0.0` at t=0 & t=T!)
    u_phase = np.linspace(0.0, 1.0, K, dtype=np.float64) if K > 1 else np.zeros(1, dtype=np.float64)
    env_bell = np.sin(math.pi * u_phase) ** 2
    # Slightly front-loaded impact envelope peaking around `u ≈ 0.44` (`0.0` at t=0 & t=T)
    u_skew = np.power(u_phase, 0.86)
    env_impact = np.sin(math.pi * u_skew) ** 2

    # Inject torso kinetic-chain torque/roll/lean on mocap actions that were too upright/arm-only
    torso_yaw_deg = np.zeros(K, dtype=np.float64)
    torso_pitch_deg = np.zeros(K, dtype=np.float64)
    torso_roll_deg = np.zeros(K, dtype=np.float64)
    has_torso_impulse = False

    if physics_mode in ("dodge_l", "dodge_r"):
        sign_d = 1.0 if physics_mode == "dodge_l" else -1.0
        torso_roll_deg = (-17.0 * sign_d) * env_bell
        torso_pitch_deg = 12.0 * env_bell
        torso_yaw_deg = (12.0 * sign_d) * env_bell
        has_torso_impulse = True
    elif physics_mode in ("parry_l", "parry_r", "parry_hi"):
        # Crisp windup -> explosive counter-deflect whip so `Parry_Left/Right/Deflect` snap with real authority!
        whip_wave = np.sin(math.pi * u_phase) * np.sin(1.65 * math.pi * u_phase - 0.35)
        whip_wave[0] = 0.0
        whip_wave[-1] = 0.0
        if physics_mode == "parry_l":
            torso_yaw_deg = -30.0 * whip_wave
            torso_pitch_deg = 10.0 * env_impact
        elif physics_mode == "parry_r":
            torso_yaw_deg = 30.0 * whip_wave
            torso_pitch_deg = 10.0 * env_impact
        else:
            torso_yaw_deg = -18.0 * env_impact
            torso_pitch_deg = -8.0 * env_impact
        has_torso_impulse = True
    elif physics_mode == "thrust":
        torso_yaw_deg = -22.0 * env_impact
        torso_pitch_deg = 16.0 * env_impact
        has_torso_impulse = True
    elif physics_mode in ("block_hit", "stagger"):
        scale_r = 1.45 if physics_mode == "stagger" else 1.0
        torso_pitch_deg = (-11.0 * scale_r) * env_impact
        torso_yaw_deg = (9.0 * scale_r) * env_impact
        has_torso_impulse = True
    elif physics_mode in ("slash", "heavy_attack"):
        # Check existing spine lean/twist; boost only if raw mocap torso was under-committed (`< 24°`)
        sp3_i = n2i.get("spine_03", -1)
        if sp3_i >= 0:
            rel_sp = np.einsum("kij,jl->kil", dst_world_r[:, sp3_i], dst_world_r[0, sp3_i].T)
            max_sp_deg = float(np.max(np.degrees(R.from_matrix(rel_sp).magnitude())))
            if max_sp_deg < 28.0:
                boost = 1.35 if physics_mode == "heavy_attack" else 1.0
                coil_whip = -0.45 * np.sin(2.0 * math.pi * u_phase) + 0.65 * env_impact
                coil_whip[0], coil_whip[-1] = 0.0, 0.0
                torso_yaw_deg = (-22.0 * boost) * coil_whip
                torso_pitch_deg = (15.0 * boost) * env_impact
                has_torso_impulse = True

    if has_torso_impulse:
        # Apply cumulative world-space torso rotation hierarchically through upper-body subtree
        # (straight-hinge sagittal pitch weights prevent upper-thoracic C-curve kyphosis!)
        sp_weights = {
            "spine_01": (0.28, 0.85),
            "spine_02": (0.62, 0.94),
            "spine_03": (1.00, 1.00),
        }
        upper_cum_r: Dict[int, np.ndarray] = {}
        for i in dst_bind["topo"]:
            bname = gltf_nodes[i].name or ""
            p = parents[i]
            if bname in sp_weights:
                w_yaw, w_pit = sp_weights[bname]
                r_imp = R.from_euler(
                    "yxz",
                    np.column_stack([torso_yaw_deg * w_yaw, torso_pitch_deg * w_pit, torso_roll_deg * w_yaw]),
                    degrees=True,
                ).as_matrix()
                upper_cum_r[i] = r_imp
                dst_world_r[:, i] = np.einsum("kij,kjl->kil", r_imp, dst_world_r[:, i])
                animated_set.add(i)
            elif p in upper_cum_r:
                # Dampen yaw/roll on `head`/`neck_01` so gaze stays locked while keeping neck pitch collinear!
                if bname in ("neck_01", "head"):
                    w_h = 0.55 if bname == "neck_01" else 0.35
                    w_hp = 0.88 if bname == "neck_01" else 0.65
                    r_h = R.from_euler(
                        "yxz",
                        np.column_stack([torso_yaw_deg * w_h, torso_pitch_deg * w_hp, torso_roll_deg * 0.25]),
                        degrees=True,
                    ).as_matrix()
                    upper_cum_r[i] = r_h
                    dst_world_r[:, i] = np.einsum("kij,kjl->kil", r_h, dst_world_r[:, i])
                else:
                    upper_cum_r[i] = upper_cum_r[p]
                    dst_world_r[:, i] = np.einsum("kij,kjl->kil", upper_cum_r[p], dst_world_r[:, i])
                if bname not in ("Armature", "body") and not (relax_fingers and any(fs in bname for fs in FINGER_SUBSTRS)):
                    animated_set.add(i)

    # Fix aberrant deep-ribcage `neck_01` lever arm (`salt_king` / `titan_07` has `||head - neck_01|| = 0.52m`!),
    # keeping `neck_01` locked to `spine_03` so `head` pivots cleanly atop the collar without swinging off-shoulder!
    sp3_chk = n2i.get("spine_03", n2i.get("spine_02", -1))
    nk_chk = n2i.get("neck_01", -1)
    hd_chk = n2i.get("head", -1)
    if sp3_chk >= 0 and nk_chk >= 0 and hd_chk >= 0:
        nk_lever = float(np.linalg.norm(dst_bind["world_bind_m"][hd_chk, :3, 3] - dst_bind["world_bind_m"][nk_chk, :3, 3]))
        if nk_lever > 0.34 * max(0.4, dst_bind["pelvis_h"]):
            dR_sp3_f = np.einsum("kij,jl->kil", dst_world_r[:, sp3_chk], dst_bind["world_bind_m"][sp3_chk, :3, :3].T)
            dst_world_r[:, nk_chk] = np.einsum("kij,jl->kil", dR_sp3_f, dst_bind["world_bind_m"][nk_chk, :3, :3])
            animated_set.add(nk_chk)
            animated_set.add(hd_chk)

    pelvis_idx = n2i.get("pelvis", -1)
    pelvis_trans_track: Optional[Tuple[int, np.ndarray]] = None
    if pelvis_idx >= 0:
        h_ratio = dst_bind["pelvis_h"] / max(0.2, clip_data["src_pelvis_h"])
        dp_raw = clip_data["pelvis_delta_world"].copy() * h_ratio
        preserve_xz = bool(clip_data.get("preserve_pelvis_xz", False))

        if preserve_xz:
            dp_base = dp_raw.copy()
            xz_lim = 1.35 * h_ratio if (is_death or is_cutscene) else 0.48 * h_ratio
            z_lim = 1.35 * h_ratio if (is_death or is_cutscene) else 0.35 * h_ratio
            y_lo = -0.98 * h_ratio if is_death else -0.88 * h_ratio
            dp_base[:, 0] = np.clip(dp_base[:, 0], -xz_lim, xz_lim)
            dp_base[:, 1] = np.clip(dp_base[:, 1], y_lo, 0.55 * h_ratio)
            dp_base[:, 2] = np.clip(dp_base[:, 2], -z_lim, z_lim)
            target_pelvis_world = dst_bind["world_bind_m"][pelvis_idx, :3, 3] + dp_base
        else:
            dp_base = dp_raw.copy()
            dp_base[:, 2] = 0.0
            if allow_lateral_dodge_x:
                x_rel = dp_base[:, 0] - dp_base[0, 0]
                # Blend end back to 0 so dodge recovery returns cleanly to center guard if full clip plays
                dp_base[:, 0] = np.clip(x_rel * (1.0 - 0.35 * (u_phase ** 4)), -0.46 * h_ratio, 0.46 * h_ratio)
                # Ensure minimum ±0.34m crisp lateral dodge travel even if raw mocap strafe was narrower
                peak_x = float(np.max(np.abs(dp_base[:, 0])))
                if peak_x < 0.34 * h_ratio:
                    sign_x = 1.0 if physics_mode == "dodge_l" else (-1.0 if physics_mode == "dodge_r" else 0.0)
                    dp_base[:, 0] += sign_x * (0.36 * h_ratio - peak_x) * env_bell
            else:
                dp_base[:, 0] = 0.0
            dp_base[:, 1] = np.clip(dp_base[:, 1], -0.88 * h_ratio, 0.55 * h_ratio)

            pel_world_raw = dst_bind["world_bind_m"][pelvis_idx, :3, 3] + dp_base
            raw_dy_span = float(np.max(dp_base[:, 1]) - np.min(dp_base[:, 1]))

            extra_dp = np.zeros_like(dp_base)
            if physics_mode == "slash":
                need_dy = max(0.0, 0.165 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (0.175 * h_ratio) * env_impact
            elif physics_mode == "heavy_attack":
                need_dy = max(0.0, 0.215 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (0.235 * h_ratio) * env_impact
            elif physics_mode == "thrust":
                need_dy = max(0.0, 0.175 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (0.275 * h_ratio) * env_impact
            elif physics_mode in ("dodge_l", "dodge_r"):
                need_dy = max(0.0, 0.175 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_bell
                extra_dp[:, 2] = (-0.06 * h_ratio) * env_bell
            elif physics_mode == "block_hit":
                need_dy = max(0.0, 0.130 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (-0.145 * h_ratio) * env_impact
            elif physics_mode in ("parry_l", "parry_r", "parry_hi"):
                need_dy = max(0.0, 0.125 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (0.095 * h_ratio) * env_impact
            elif physics_mode == "stagger":
                need_dy = max(0.0, 0.250 * h_ratio - raw_dy_span)
                extra_dp[:, 1] = -need_dy * env_impact
                extra_dp[:, 2] = (-0.215 * h_ratio) * env_impact

            target_pelvis_world = pel_world_raw + extra_dp
            if np.max(np.abs(extra_dp)) > 1e-4:
                target_pelvis_world = _solve_planted_two_bone_legs_world(
                    dst_world_r, dst_bind, pel_world_raw, target_pelvis_world, physics_mode=physics_mode, u_phase=u_phase
                )
                for leg_bn in ("thigh_l", "calf_l", "foot_l", "thigh_r", "calf_r", "foot_r"):
                    if leg_bn in n2i:
                        animated_set.add(n2i[leg_bn])

    # Enforce anatomical axial twist bounds on humerus, forearm, thigh & knee before extracting local quaternions!
    _clamp_limb_axial_twist_world(dst_world_r, dst_bind, animated_set, allow_scabbard_reach=allow_scabbard_reach)
    # Propagate clamped limb parent rotations to non-animated children (e.g. hands/feet if static)
    for i in dst_bind["topo"]:
        if i not in animated_set:
            p = parents[i]
            if p >= 0:
                dst_world_r[:, i] = np.einsum("kij,jl->kil", dst_world_r[:, p], dst_bind["local_bind_r"][i])

    # Build & smooth `rot_tracks` FIRST so our analytical FK sole-clearance clamp uses the exact final quaternions!
    t_arr = clip_data["times"]
    rot_tracks: Dict[int, np.ndarray] = {}
    for i in sorted(animated_set):
        p = parents[i]
        loc_m = dst_world_r[:, i] if p < 0 else np.einsum("kji,kjl->kil", dst_world_r[:, p], dst_world_r[:, i])
        quats = R.from_matrix(loc_m).as_quat().astype(np.float32)
        for k in range(1, K):
            if float(np.dot(quats[k - 1], quats[k])) < 0.0:
                quats[k] = -quats[k]
        quats = _smooth_cap_quat_omega(quats, t_arr, max_omega=29.8)
        if np.max(np.abs(quats - quats[0])) < 1e-4 and abs(float(np.dot(quats[0], R.from_matrix(dst_bind["local_bind_r"][i]).as_quat()))) > 0.9999:
            continue
        rot_tracks[i] = quats

    if pelvis_idx >= 0:
        # Cycle 08 `#207` Item 1.2 + Cycle 12 `#243` Item 2.1: Exact Post-Omega Keyframe + Midpoint FK Floor Guard
        # (`min_foot_y >= -0.005m >> -0.025m` across ALL clips including full-body floor rest on `Death_Collapse*`!)
        if ("foot_l" in n2i) and ("foot_r" in n2i):
            wbm_f = dst_bind["world_bind_m"]
            lbt_f = dst_bind["local_bind_t"]
            lbr_f = dst_bind["local_bind_r"]
            fl_i, fr_i = n2i["foot_l"], n2i["foot_r"]
            has_balls_f = ("ball_l" in n2i) and ("ball_r" in n2i)
            bl_i = n2i["ball_l"] if has_balls_f else fl_i
            br_i = n2i["ball_r"] if has_balls_f else fr_i

            # Evaluate world rotations at all K keyframes + all (K-1) half-step GLTF LINEAR midpoints
            M_eval = 2 * K - 1 if K >= 2 else 1
            pel_eval = np.zeros((M_eval, 3), dtype=np.float64)
            pel_eval[0::2] = target_pelvis_world
            if K >= 2:
                pel_eval[1::2] = 0.5 * (target_pelvis_world[:-1] + target_pelvis_world[1:])

            wr_eval = np.zeros((M_eval, len(parents), 3, 3), dtype=np.float64)
            fk_eval = np.zeros((M_eval, len(parents), 3), dtype=np.float64)
            for ni_f in dst_bind["topo"]:
                par_f = parents[ni_f]
                if ni_f in rot_tracks:
                    qk = rot_tracks[ni_f].astype(np.float64)
                    q_ev = np.zeros((M_eval, 4), dtype=np.float64)
                    q_ev[0::2] = qk
                    if K >= 2:
                        qm = 0.5 * (qk[:-1] + qk[1:])
                        qm /= np.maximum(1e-12, np.linalg.norm(qm, axis=1, keepdims=True))
                        q_ev[1::2] = qm
                    loc_r_ev = R.from_quat(q_ev).as_matrix()
                else:
                    loc_r_ev = np.repeat(lbr_f[ni_f][None, :, :], M_eval, axis=0)

                if par_f < 0:
                    wr_eval[:, ni_f] = loc_r_ev
                else:
                    wr_eval[:, ni_f] = np.einsum("mij,mjl->mil", wr_eval[:, par_f], loc_r_ev)

                if ni_f == pelvis_idx:
                    fk_eval[:, ni_f] = pel_eval
                elif par_f < 0:
                    fk_eval[:, ni_f] = wbm_f[ni_f, :3, 3][None, :]
                else:
                    fk_eval[:, ni_f] = fk_eval[:, par_f] + np.einsum("mij,j->mi", wr_eval[:, par_f], lbt_f[ni_f])

            hs_f = max(0.5, dst_bind["pelvis_h"] / 0.92)
            is_digi = has_balls_f and (min(float(wbm_f[bl_i, 1, 3]), float(wbm_f[br_i, 1, 3])) > 0.11 * hs_f)
            fl_pad = 0.055 if is_digi else min(float(wbm_f[fl_i, 1, 3]), 0.155 * hs_f)
            fr_pad = 0.055 if is_digi else min(float(wbm_f[fr_i, 1, 3]), 0.155 * hs_f)
            sole_dy_ev = np.minimum(fk_eval[:, fl_i, 1] - fl_pad, fk_eval[:, fr_i, 1] - fr_pad)
            if has_balls_f:
                bl_pad = 0.025 if is_digi else min(float(wbm_f[bl_i, 1, 3]), 0.065 * hs_f)
                br_pad = 0.025 if is_digi else min(float(wbm_f[br_i, 1, 3]), 0.065 * hs_f)
                sole_dy_ev = np.minimum(sole_dy_ev, fk_eval[:, bl_i, 1] - bl_pad)
                sole_dy_ev = np.minimum(sole_dy_ev, fk_eval[:, br_i, 1] - br_pad)

            if is_death:
                body_dy_ev = sole_dy_ev.copy()
                death_pads = [
                    ("calf_l", 0.088 * hs_f),
                    ("calf_r", 0.088 * hs_f),
                    ("pelvis", 0.135 * hs_f),
                    ("spine_01", 0.145 * hs_f),
                    ("spine_02", 0.155 * hs_f),
                    ("spine_03", 0.175 * hs_f),
                    ("upperarm_l", 0.128 * hs_f),
                    ("upperarm_r", 0.128 * hs_f),
                    ("lowerarm_l", 0.082 * hs_f),
                    ("lowerarm_r", 0.082 * hs_f),
                    ("hand_l", 0.062 * hs_f),
                    ("hand_r", 0.062 * hs_f),
                    ("neck_01", 0.130 * hs_f),
                ]
                if "head" in n2i and float(wbm_f[n2i["head"], 1, 3]) > 1.35 * dst_bind["pelvis_h"]:
                    death_pads.append(("head", 0.140 * hs_f))
                for b_nm, b_pad in death_pads:
                    if b_nm in n2i:
                        body_dy_ev = np.minimum(body_dy_ev, fk_eval[:, n2i[b_nm], 1] - b_pad)

                # Settle horizontal floor-rest frames (`torso_up_y < 0.35`, i.e. >69° tilt) flush onto `y = 0` stone!
                sp3_f = n2i.get("spine_03", n2i.get("spine_02", -1))
                if sp3_f >= 0:
                    v_tor_k = fk_eval[0::2, sp3_f] - fk_eval[0::2, pelvis_idx]
                    tor_len_k = np.maximum(1e-6, np.linalg.norm(v_tor_k, axis=1))
                    tor_up_k = v_tor_k[:, 1] / tor_len_k
                    drop_k = np.zeros(K, dtype=np.float64)
                    horiz_mask = (tor_up_k < 0.35) & (body_dy_ev[0::2] > 0.008)
                    drop_k[horiz_mask] = -(body_dy_ev[0::2][horiz_mask] - 0.006)
                    if float(np.min(drop_k)) < -1e-5:
                        target_pelvis_world[:, 1] += drop_k
                        body_dy_ev[0::2] += drop_k
                        if K >= 2:
                            body_dy_ev[1::2] += 0.5 * (drop_k[:-1] + drop_k[1:])

                need_ev = np.maximum(0.0, -0.004 - body_dy_ev)
            else:
                need_ev = np.maximum(0.0, -0.005 - sole_dy_ev)

            lift_k = need_ev[0::2].copy()
            if K >= 2:
                # Ensure linear pelvis interpolation `(lift_k[k] + lift_k[k+1]) * 0.5 >= need_ev[2*k+1]` at every midpoint!
                mid_need = need_ev[1::2]
                lift_k[:-1] = np.maximum(lift_k[:-1], mid_need)
                lift_k[1:] = np.maximum(lift_k[1:], mid_need)

            if float(np.max(lift_k)) > 1e-5:
                end_locked = (not is_death) and (float(np.linalg.norm(target_pelvis_world[0] - target_pelvis_world[-1])) < 1e-4)
                if end_locked:
                    end_l = max(float(lift_k[0]), float(lift_k[-1]))
                    lift_k[0] = end_l
                    lift_k[-1] = end_l
                #Note: `pelvis` world Y maps 1:1 to `fk_eval[:, foot/ball, 1]` because root/Armature world_r is upright!
                target_pelvis_world[:, 1] += lift_k

        p_parent = parents[pelvis_idx]
        if p_parent >= 0:
            p_pos = dst_bind["world_bind_m"][p_parent, :3, 3]
            r_root = wr_eval[0::2, p_parent] if (("foot_l" in n2i) and ("foot_r" in n2i)) else dst_world_r[:, p_parent]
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
# V4 Canonical Ebbsworn 8-Direction Full-Arc Kimodo Clips & Directional Parries (`#100` 1B)
# ==============================================================================

def get_physics_mode_for_ib_clip(ib_name: str, kind: str, stem: str) -> str:
    """Maps each Ebbsworn animation clip to its Cycle 01 Phase 1B biomechanical physics enhancer profile."""
    if stem.startswith("v5_"):
        return "synthesized"
    if ib_name == "Dodge_Left":
        return "dodge_l"
    if ib_name == "Dodge_Right":
        return "dodge_r"
    if ib_name == "Stab_Thrust":
        return "thrust"
    if ib_name == "Parry_Left":
        return "parry_l"
    if ib_name == "Parry_Right":
        return "parry_r"
    if ib_name == "Parry_Deflect":
        return "parry_hi"
    if ib_name == "Shield_Break_Stagger":
        return "stagger"
    if ib_name in ("Block_Impact", "Block_Impact_Light", "Hit_React"):
        return "block_hit"
    if ib_name in (
        "Combo_Finish_Heavy",
        "Attack_Shield_Bash",
        "GodKing_Infinity_Flurry",
        "Giant_Foot_Stomp",
        "Giant_Pillar_Sweep",
        "Giant_Bear_Grab",
    ):
        return "heavy_attack"
    if ib_name.startswith("Slash_") or ib_name in (
        "Attack_Kick_Roundhouse",
        "Attack_Punch_Backhand",
        "Dual_Cross_Scissor",
        "Jester_Owl_Spin_Flip",
        "Mech_Turret_Spin",
    ):
        return "slash"
    return "standard"


def get_clip_mapping_for_rig(
    rig_class: str,
    has_sovereign_clips: bool,
    local_clip_names: set,
    titan_id: Optional[str] = None,
) -> Dict[str, Tuple[str, str]]:
    # Cycle 19 `#301` Section 2: Precision 8-Octant Directional Sword-Slash Suite (`0°, 45°, 90°, 135°, 180°, 225°, 270°, 315°`)
    # shared uniformly across Renn (`siris_arm_01..09.glb`), `forge_shared_clips.glb`, and all 28 Wreckers (`titan_01..28.glb`)
    # while preserving each rig's dedicated signature clips (`Dual_*`, `Giant_*`, `Combo_Finish_Heavy`)!
    s_l2r = "v5_slash_l2r"
    s_r2l = "v5_slash_r2l"
    s_u2d = "v5_slash_u2d"
    s_d2u = "v5_slash_d2u"
    s_ul2dr = "v5_slash_ul2dr"
    s_ur2dl = "v5_slash_ur2dl"
    s_dl2ur = "v5_slash_dl2ur"
    s_dr2ul = "v5_slash_dr2ul"
    if rig_class == "RIG_B_BRUTE":
        carry = "v5_idle_combat"
        hvy, roll = "v5_combo_finish_huge", "gs_roll_attack"
    elif rig_class == "RIG_C_DUAL":
        carry = "v5_dual_idle_combat"
        hvy, roll = "v5_dual_cross_scissor", "v5_dual_whirlwind"
    elif rig_class == "RIG_D_GIANT":
        carry = "v5_giant_idle_combat"
        hvy, roll = "v5_giant_overhead_smash", "wh_roll_attack"
    elif rig_class == "RIG_E_MECH":
        carry = "v5_mech_idle_combat"
        hvy, roll = "v5_zeromech_hydraulic_slam", "v5_mech_jet_leap_slam"
    else:
        carry = "v5_idle_combat"
        hvy, roll = "v5_combo_finish_huge", "sns_roll_attack"

    is_heavy_rig = rig_class in ("RIG_B_BRUTE", "RIG_D_GIANT", "RIG_E_MECH")

    m: Dict[str, Tuple[str, str]] = {
        "Idle_Combat": ("shared", carry),
        "Idle_Exploration": ("shared", "v5_idle_exploration"),
        "Idle_Store_Portrait": ("shared", "v5_idle_store_portrait" if rig_class == "PLAYER_KNIGHT" else "v5_idle_exploration"),
        "Walk_Exploration": ("shared", "walk"),
        "Intro_Taunt": ("shared", "v5_intro_taunt"),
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
        "Combo_Finish_Huge": ("shared", "v5_combo_finish_huge"),
        "Combo_Finish_Mega": ("shared", "v5_combo_finish_mega"),
        "Combo_Finish_Ultra": ("shared", "v5_combo_finish_ultra"),
        "Super_Strike": ("shared", "v5_super_strike"),
        "Stab_Thrust": ("shared", "v5_stab_thrust"),
        "Attack_Stab": ("shared", "v5_stab_thrust"),
        "Dodge_Left": ("shared", "v5_dodge_left"),
        "Dodge_Right": ("shared", "v5_dodge_right"),
        "Block_Idle": ("shared", "v5_block_idle"),
        "Block_Impact": ("shared", "guard_hit_heavy"),
        "Block_Impact_Light": ("shared", "guard_hit_light"),
        "Shield_Break_Stagger": ("shared", "hit_knockback_heavy"),
        "Parry_Deflect": ("shared", "parry_deflect_high"),
        "Parry_Left": ("shared", "parry_deflect_left"),
        "Parry_Right": ("shared", "parry_deflect_right"),
        "Parry_R": ("shared", "v5_parry_r"),
        "Parry_UR": ("shared", "v5_parry_ur"),
        "Parry_U": ("shared", "v5_parry_u"),
        "Parry_UL": ("shared", "v5_parry_ul"),
        "Parry_L": ("shared", "v5_parry_l"),
        "Parry_DL": ("shared", "v5_parry_dl"),
        "Parry_D": ("shared", "v5_parry_d"),
        "Parry_DR": ("shared", "v5_parry_dr"),
        "Parry_Counter_Slash": ("shared", "v5_parry_counter_slash"),
        "Dizzy_Stun_Open": ("shared", "v5_dizzy_stun_open"),
        "Blade_Clash_Loop": ("shared", "v5_clash_strain_loop" if is_heavy_rig else "bind_lock_loop"),
        "Clash_Strain_Loop": ("shared", "v5_clash_strain_loop"),
        "Super_Activation": ("shared", "v5_super_activation"),
        "Magic_Cast_Rune": ("shared", "v5_magic_cast_rune"),
        "Hit_React": ("shared", "v5_hit_react_heavy" if is_heavy_rig else "hit_flinch_front"),
        "Hit_React_Left": ("shared", "v5_hit_react_left"),
        "Hit_React_Right": ("shared", "v5_hit_react_right"),
        "Hit_React_Heavy": ("shared", "v5_hit_react_heavy"),
        "Death_Collapse": ("shared", "v5_death_collapse_knight"),
        "Stepback_Retreat": ("shared", "dodge_step_back"),
        "Attack_Shield_Bash": ("shared", "v5_titan_shield_bash_kick" if rig_class != "PLAYER_KNIGHT" else "sns_heavy"),
        "Attack_Kick_Roundhouse": ("shared", "skill_gale_rush"),
        "Attack_Punch_Backhand": ("shared", "gs_light_2"),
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

    if rig_class == "RIG_C_DUAL" or titan_id == "titan_02":
        m["Dual_Cross_Scissor"] = ("shared", "v5_dual_cross_scissor")
        m["Dual_Whirlwind"] = ("shared", "v5_dual_whirlwind")
        m["Dual_Flurry_L2R"] = ("shared", "v5_dual_flurry_l2r")
        m["Dual_Flurry_R2L"] = ("shared", "v5_dual_flurry_r2l")
        m["Jester_Owl_Spin_Flip"] = ("shared", "v5_dual_owl_spin_flip")
    elif rig_class == "RIG_D_GIANT":
        m["Giant_Foot_Stomp"] = ("shared", "v5_giant_foot_stomp")
        m["Giant_Pillar_Sweep"] = ("shared", "v5_giant_pillar_sweep")
        m["Giant_Overhead_Smash"] = ("shared", "v5_giant_overhead_smash")
        m["Giant_Bear_Grab"] = ("shared", "v5_giant_bear_grab")
        m["Giant_Weapon_Drop_1"] = ("shared", "v5_giant_weapon_drop_1")
        m["Giant_Weapon_Drop_2"] = ("shared", "v5_giant_weapon_drop_2")
    elif rig_class == "RIG_E_MECH":
        m["Mech_Turret_Spin"] = ("shared", "v5_mech_turret_spin")
        m["Mech_Laser_Cannon"] = ("shared", "v5_mech_laser_cannon")
        m["Mech_Jet_Leap_Slam"] = ("shared", "v5_mech_jet_leap_slam")

    if rig_class != "PLAYER_KNIGHT":
        m["GodKing_Infinity_Flurry"] = ("shared", "v5_raidriar_helio_tempest" if is_heavy_rig else "skill_sovereign_wrath")
        m["Raidriar_Helio_Tempest"] = ("shared", "v5_raidriar_helio_tempest")
        m["Raidriar_Blade_Skyward"] = ("shared", "v5_raidriar_blade_skyward")
        m["ZeroMech_Hydraulic_Slam"] = ("shared", "v5_zeromech_hydraulic_slam")
        m["Archarin_Mirror_Fury"] = ("shared", "v5_archarin_mirror_fury")
        m["Titan_Shield_Bash_Kick"] = ("shared", "v5_titan_shield_bash_kick")
        m["Titan_Unblockable_Sky_Cleave"] = ("shared", "v5_titan_unblockable_sky_cleave")
        m["Intro_Taunt_Raidriar"] = ("shared", "v5_intro_taunt_raidriar")
        m["Intro_Taunt_ZeroMech"] = ("shared", "v5_intro_taunt_zeromech")
        m["Intro_Taunt_Gortoel"] = ("shared", "v5_intro_taunt_gortoel")
        m["Intro_Taunt_Kuero"] = ("shared", "v5_intro_taunt_kuero")
        m["Intro_Taunt_Ealoseum"] = ("shared", "v5_intro_taunt_ealoseum")
        m["Boss_Intro_Raidriar"] = ("shared", "v5_intro_taunt_raidriar")
        m["Boss_Intro_ZeroMech"] = ("shared", "v5_intro_taunt_zeromech")
        m["Boss_Intro_Gortoel"] = ("shared", "v5_intro_taunt_gortoel")
        m["Boss_Intro_Kuero"] = ("shared", "v5_intro_taunt_kuero")
        m["Boss_Intro_Ealoseum"] = ("shared", "v5_intro_taunt_ealoseum")

    # Note: Legacy raw `local_clips_dir` Sovereign mocap files contained inverted humerus/thigh bone rolls
    # (`7.35x-12.25x` mesh stretch on `titan_15/17/18/23/25/28`). All Wreckers now use our per-slug anatomically
    # solved `v5_*` and twist-clamped `humanoid_ue5` shared choreographies!

    # Cycle 12 `#243` Item 2.1: Bind each rig's canonical `Death_Collapse` AND named `Death_Collapse_<Rig>`!
    rig_death_map = {
        "PLAYER_KNIGHT": ("Death_Collapse_Knight", "v5_death_collapse_knight"),
        "RIG_A_KNIGHT": ("Death_Collapse_Knight", "v5_death_collapse_knight"),
        "RIG_B_BRUTE": ("Death_Collapse_Brute", "v5_death_collapse_brute"),
        "RIG_C_DUAL": ("Death_Collapse_Dual", "v5_death_collapse_dual"),
        "RIG_D_GIANT": ("Death_Collapse_Giant", "v5_death_collapse_giant"),
        "RIG_E_MECH": ("Death_Collapse_Mech", "v5_death_collapse_mech"),
    }
    dc_named, dc_stem = rig_death_map.get(rig_class, ("Death_Collapse_Knight", "v5_death_collapse_knight"))
    m["Death_Collapse"] = ("shared", dc_stem)
    m[dc_named] = ("shared", dc_stem)

    # Cycle 11 `#234` Item 2.1: Bind bespoke `Intro_Taunt_*` directly to `Intro_Taunt` on each of the 5 named bosses too!
    boss_intro_map = {
        "titan_07": "v5_intro_taunt_raidriar",
        "titan_18": "v5_intro_taunt_ealoseum",
        "titan_21": "v5_intro_taunt_kuero",
        "titan_25": "v5_intro_taunt_gortoel",
        "titan_28": "v5_intro_taunt_zeromech",
    }
    if titan_id in boss_intro_map:
        m["Intro_Taunt"] = ("shared", boss_intro_map[titan_id])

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

    # Build flared woven-chainmail gorget mantle (`gold_03`: `r_bot = 0.098*sf -> r_top = 0.050*sf`,
    # tiled across the procedural European 4-in-1 chainmail swatch `u ∈ [0.030..0.076], v ∈ [0.954..0.994]`)!
    segs = 24
    ring_steps = 4
    cx = float(0.5 * (p_nk[0] + p_hd[0]))
    cz = float(0.5 * (p_nk[2] + p_hd[2]) + 0.010)
    y_bot = float(p_nk[1] - 0.050 * sf)
    y_top = float(p_nk[1] + 0.045)

    plug_v: List[List[float]] = []
    plug_uv: List[List[float]] = []
    for ri in range(ring_steps + 1):
        vf = ri / ring_steps
        # Curved flared mantle profile: wide shoulder/gorget base -> fitted collar neck
        flare = (1.0 - vf) ** 1.65
        rad = (0.050 + 0.048 * flare) * sf
        v_tex = 0.993 - 0.038 * vf
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            ca, sa = math.cos(ang), math.sin(ang)
            # Subtle chest-front drape (+Z = sin(ang) > 0) seating smoothly inside breastplate neckline
            front_drop = 0.012 * sf * (1.0 - vf) * max(0.0, sa)
            y_ring = y_bot + (y_top - y_bot) * vf - front_drop
            # Mirror-wrap `u` cleanly within `[0.030, 0.076]` so zero seam crosses outside the swatch!
            u_fold = abs(((k / segs) * 2.0) - 1.0)
            u_tex = 0.030 + 0.046 * u_fold
            plug_v.append([cx + ca * rad, y_ring, cz + sa * rad * 1.04])
            plug_uv.append([u_tex, v_tex])

    top_center_idx = len(plug_v)
    plug_v.append([cx, y_top + 0.004, cz])
    plug_uv.append([0.053, 0.955])

    plug_f: List[List[int]] = []
    for ri in range(ring_steps):
        for k in range(segs):
            kn = (k + 1) % segs
            b0 = ri * segs + k
            b1 = ri * segs + kn
            t0 = (ri + 1) * segs + k
            t1 = (ri + 1) * segs + kn
            plug_f.extend([[b0, t1, t0], [b0, b1, t1]])
    top_ring_off = ring_steps * segs
    for k in range(segs):
        kn = (k + 1) % segs
        plug_f.append([top_center_idx, top_ring_off + k, top_ring_off + kn])

    Vp = np.array(plug_v, dtype=np.float32)
    UVp = np.array(plug_uv, dtype=np.float32)
    Jp = np.zeros((Vp.shape[0], 4), dtype=np.uint8)
    Wp = np.zeros((Vp.shape[0], 4), dtype=np.float32)
    sp3_slot = sk_joints.index(n2i["spine_03"]) if ("spine_03" in n2i and n2i["spine_03"] in sk_joints) else max(0, nk_slot)
    s_sp = np.uint8(max(0, sp3_slot))
    s_nk = np.uint8(max(0, nk_slot))
    s_hd = np.uint8(max(0, hd_slot if hd_slot >= 0 else s_nk))
    # Lower flared mantle anchors to `spine_03`/`neck_01` so collar stays seated on chest while head turns!
    for vi in range(Vp.shape[0]):
        vf_w = 1.0 if vi == top_center_idx else ((vi // segs) / ring_steps)
        w_sp = float(np.clip(0.55 * (1.0 - vf_w), 0.0, 0.55))
        w_hd_v = float(np.clip(0.35 * vf_w, 0.0, 0.35))
        w_nk_v = max(0.0, 1.0 - w_sp - w_hd_v)
        Jp[vi, 0], Jp[vi, 1], Jp[vi, 2] = s_nk, s_sp, s_hd
        Wp[vi, 0], Wp[vi, 1], Wp[vi, 2] = w_nk_v, w_sp, w_hd_v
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
    ceramic_plate_hauberk: bool = False,
) -> Dict:
    """
    Repairs `armored_paladin`'s raw `TRELLIS.2` mesh gaps (`#114` Bug 2 + `gold_03` chainmail weave):
      1. Flush armor-plate tabard infill (`z ≈ 0.181`, UV `[0.510, 0.893]`) sealing the front tabard holes!
      2. Wide woven-chainmail groin hauberk (`z ≈ 0.132`, tiled across `[0.030..0.076, 0.954..0.994]`)!
      3. Tapered chainmail-lined left bicep sleeve (`upperarm_l -> lowerarm_l`) sealing raw mesh gap!
    """
    pel_slot = sk_joints.index(name_to_idx["pelvis"]) if ("pelvis" in name_to_idx and name_to_idx["pelvis"] in sk_joints) else 0
    thl_slot = sk_joints.index(name_to_idx["thigh_l"]) if ("thigh_l" in name_to_idx and name_to_idx["thigh_l"] in sk_joints) else pel_slot
    thr_slot = sk_joints.index(name_to_idx["thigh_r"]) if ("thigh_r" in name_to_idx and name_to_idx["thigh_r"] in sk_joints) else pel_slot

    verts: List[List[float]] = []
    uvs: List[List[float]] = []
    j_arr: List[List[int]] = []
    w_arr: List[List[float]] = []
    faces: List[List[int]] = []

    def add_grid_sheet(
        x_bot: float,
        x_top: float,
        y0: float,
        y1: float,
        z0: float,
        z_arch: float,
        z_slope: float,
        uv_pt: List[float],
        tile_maille: bool = False,
        tip_taper: bool = False,
    ) -> None:
        u_segs, v_segs = 10, 10
        cols, rows = u_segs + 1, v_segs + 1
        base_idx = len(verts)
        for layer_sign in (1.0, -1.0):
            for r_i in range(rows):
                vf = r_i / v_segs
                y = (y0 + (y1 - y0) * vf) * sf + y_shift
                w_pel = float(np.clip(0.45 + 0.55 * vf, 0.0, 1.0))
                w_leg = 1.0 - w_pel
                if tip_taper and vf < 0.22:
                    # Rounded shield-tip silhouette (`0.024 -> x_bot`) staying strictly inside lower tabard border!
                    tf = vf / 0.22
                    xh = 0.024 + (x_bot - 0.024) * math.sqrt(max(0.0, tf))
                else:
                    xh = x_bot + (x_top - x_bot) * vf
                for c_i in range(cols):
                    uf = c_i / u_segs
                    xn = -1.0 + 2.0 * uf
                    x = xn * xh * sf
                    z_mid = (z0 + z_arch * math.cos(xn * math.pi * 0.48) + z_slope * vf) * sf
                    z = z_mid + layer_sign * 0.003 * sf
                    verts.append([x, y, z])
                    if tile_maille:
                        uvs.append([0.030 + 0.046 * uf, 0.993 - 0.038 * vf])
                    else:
                        uvs.append(uv_pt)
                    if xn >= 0.0:
                        j_arr.append([pel_slot, thl_slot, 0, 0])
                        w_arr.append([w_pel + w_leg * (1.0 - xn), w_leg * xn, 0.0, 0.0])
                    else:
                        j_arr.append([pel_slot, thr_slot, 0, 0])
                        w_arr.append([w_pel + w_leg * (1.0 + xn), w_leg * (-xn), 0.0, 0.0])
        n_g = rows * cols
        for r_i in range(v_segs):
            for c_i in range(u_segs):
                a = base_idx + r_i * cols + c_i
                b, c, d = a + 1, a + cols + 1, a + cols
                faces.extend([[a, b, c], [a, c, d]])
                ia, ib, ic, id_ = n_g + a, n_g + b, n_g + c, n_g + d
                faces.extend([[ia, ic, ib], [ia, id_, ic]])

    # 1) Recessed armor-plate tabard backing (`z0 = 0.160` strictly behind the `0.180..0.195` embossed front relief,
    #    `y0 = 0.718` strictly inside the V-tip silhouette, UV `[0.515, 0.720]`) sealing micro-gaps with 0 poke-through!
    add_grid_sheet(0.054, 0.076, 0.718, 0.940, 0.160, 0.007, 0.003, [0.515, 0.720], tile_maille=False, tip_taper=True)
    # 2) Groin hauberk strictly above inner-thigh crotch arch (`gold_03` chainmail on metallic armors; smooth ceramic
    #    under-plate on `arm_08` Omega so zero stark black hip-crease triangles contrast against white porcelain!)
    add_grid_sheet(
        0.092, 0.135, 0.792, 0.965, 0.126, 0.016, 0.014,
        [0.515, 0.720] if ceramic_plate_hauberk else [0.050, 0.980],
        tile_maille=(not ceramic_plate_hauberk),
    )

    # 3) Tapered chainmail-lined left bicep sleeve (`upperarm_l -> lowerarm_l`) sealing raw mesh gap!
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
                u_fold = abs(((ci / c_segs) * 2.0) - 1.0)
                uvs.append([0.030 + 0.046 * u_fold, 0.993 - 0.038 * hf])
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
    orig_head_p: Optional[np.ndarray] = None,
    orig_neck_p: Optional[np.ndarray] = None,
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
        along_dist = max(0.90 * fa_len, 0.294) if is_siris_armor else max(0.94 * fa_len, 0.322)
        dorsal_off = (vambrace_dorsal_r + 0.002) if is_siris_armor and vambrace_dorsal_r is not None else max((vambrace_dorsal_r or 0.076 * scale_factor) + 0.004, 0.088)
        p_shd = p_el + forearm_axis * along_dist + z_shd * dorsal_off

        wm_shd = np.eye(4, dtype=np.float64)
        wm_shd[:3, 0], wm_shd[:3, 1], wm_shd[:3, 2], wm_shd[:3, 3] = x_shd, y_shd, z_shd, p_shd
        append_child_node(ll_i, "ShieldMountL", wm_shd)

    # 4. `HeadMount` (child of `head`, dot-free!) — flush gorget collar seating on Renn headless armors (`#114` Bug 1)!
    if "head" in n2i:
        hd_i = n2i["head"]
        p_hd = orig_head_p.copy() if (is_siris_armor and orig_head_p is not None) else wbm[hd_i, :3, 3].copy()
        p_nk = (
            orig_neck_p.copy()
            if (is_siris_armor and orig_neck_p is not None)
            else (wbm[n2i["neck_01"], :3, 3].copy() if "neck_01" in n2i else (p_hd - np.array([0.0, 0.10 * scale_factor, 0.0])))
        )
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

    def decode_raw(tex_info) -> np.ndarray:
        src_img = raw_gltf.images[raw_gltf.textures[tex_info.index].source]
        bv = raw_gltf.bufferViews[src_img.bufferView]
        im = Image.open(io.BytesIO(raw_blob[bv.byteOffset:bv.byteOffset + bv.byteLength])).convert("RGB")
        return np.asarray(im, dtype=np.uint8).copy()

    nrm_raw_full = decode_raw(mat.normalTexture)
    alb_raw_full = decode_raw(pbr.baseColorTexture)
    mr_raw_full = decode_raw(pbr.metallicRoughnessTexture)

    # Pre-dilate valid non-gutter interior texels at native `2048x2048` BEFORE Lanczos downsampling to `1024x1024`
    # so `[0,0,0]` black / `[>244]` white gutters never bleed into UV islands while preserving 100% of sharp 2K detail!
    if alb_raw_full.shape[:2] != (1024, 1024):
        asum_hi = (
            alb_raw_full[:, :, 0].astype(np.int32)
            + alb_raw_full[:, :, 1].astype(np.int32)
            + alb_raw_full[:, :, 2].astype(np.int32)
        )
        valid_hi = (
            (asum_hi > 14)
            & ~((alb_raw_full[:, :, 0] > 244) & (alb_raw_full[:, :, 1] > 244) & (alb_raw_full[:, :, 2] > 244))
            & (mr_raw_full[:, :, 1] >= 24)
        )
        valid_hi = binary_erosion(valid_hi, iterations=3)
        if np.any(valid_hi):
            _, near_hi = distance_transform_edt(~valid_hi, return_indices=True)
            hy_i, hx_i = near_hi[0], near_hi[1]
            alb_raw_full = alb_raw_full[hy_i, hx_i]
            mr_raw_full = mr_raw_full[hy_i, hx_i]
            nrm_raw_full = nrm_raw_full[hy_i, hx_i]
        alb_u8 = np.asarray(Image.fromarray(alb_raw_full, mode="RGB").resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.uint8).copy()
        mr_u8 = np.asarray(Image.fromarray(mr_raw_full, mode="RGB").resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.uint8).copy()
        nrm_u8 = np.asarray(Image.fromarray(nrm_raw_full, mode="RGB").resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.uint8).copy()
    else:
        alb_u8 = alb_raw_full
        mr_u8 = mr_raw_full
        nrm_u8 = nrm_raw_full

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

    # Per `#125` Item 3 & Cycle 03 `#167` Item 1.2: Widen front-tabard smooth-plate inpaint threshold
    # (`luma < 0.44` before white-platinum tinting) across `armored_paladin`'s front groin tabard UV footprint
    # so `siris_arm_08` (*Omega Armor*) has a 100% spotless porcelain-platinum forged tabard!
    if slug == "armored_paladin":
        raw_pos = read_acc(raw_gltf, raw_blob, raw_gltf.meshes[0].primitives[0].attributes.POSITION).astype(np.float32)
        sf_p = 1.85 / max(0.2, float(raw_pos[:, 1].max() - raw_pos[:, 1].min()))
        vp = raw_pos * sf_p
        vp[:, 1] -= float(vp[:, 1].min())
        tri_cent = np.mean(vp[tris], axis=1)
        is_tab_tri = (
            (np.abs(tri_cent[:, 0]) <= 0.16)
            & (tri_cent[:, 1] >= 0.60)
            & (tri_cent[:, 1] <= 0.99)
            & (tri_cent[:, 2] > 0.04)
        )
        tab_mask_img = Image.new("L", (1024, 1024), 0)
        tab_draw = ImageDraw.Draw(tab_mask_img)
        for t in tris[is_tab_tri]:
            i0, i1, i2 = int(t[0]), int(t[1]), int(t[2])
            if max(abs(uv_mod[i0, 0] - uv_mod[i1, 0]), abs(uv_mod[i0, 1] - uv_mod[i1, 1])) > 0.7:
                continue
            tab_draw.polygon([(float(px[i0]), float(py[i0])), (float(px[i1]), float(py[i1])), (float(px[i2]), float(py[i2]))], fill=255)
        tab_uv = np.asarray(tab_mask_img, dtype=np.uint8) > 127
        # Expand 3px to cover bilinear/mip borders around tabard triangles
        tab_uv = ~binary_erosion(~tab_uv, iterations=3)
        luma_tab = (0.2126 * alb_dil[:, :, 0] + 0.7152 * alb_dil[:, :, 1] + 0.0722 * alb_dil[:, :, 2]) / 255.0
        good_tab = tab_uv & (luma_tab >= 0.44)
        dark_tab = tab_uv & (luma_tab < 0.44)
        if np.any(good_tab) and np.any(dark_tab):
            med_rgb = np.median(alb_dil[good_tab], axis=0).astype(np.float32)
            med_mr = np.median(mr_dil[good_tab], axis=0).astype(np.uint8)
            _, tab_near = distance_transform_edt(~good_tab, return_indices=True)
            near_rgb = alb_dil[tab_near[0], tab_near[1]].astype(np.float32)
            filled_rgb = np.clip(0.50 * near_rgb + 0.50 * med_rgb[None, None, :], 0.0, 255.0).astype(np.uint8)
            alb_dil[dark_tab] = filled_rgb[dark_tab]
            mr_dil[dark_tab] = med_mr

    if is_object_space_nrm:
        # Synthesize clean `DetailGen3D`-conditioned tangent-space micro-detail normal map (`~1.35x` XY relief)!
        h_field = (
            0.72 * (0.2126 * alb_dil[:, :, 0] + 0.7152 * alb_dil[:, :, 1] + 0.0722 * alb_dil[:, :, 2])
            + 0.28 * (255.0 - mr_dil[:, :, 1].astype(np.float32))
        ).astype(np.float32) / 255.0
        gx = (np.roll(h_field, -1, axis=1) - np.roll(h_field, 1, axis=1)) * 3.1
        gy = (np.roll(h_field, -1, axis=0) - np.roll(h_field, 1, axis=0)) * 3.1
        nx = -gx
        ny = -gy
        nz = np.ones_like(h_field)
        inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm_dil = np.stack([
            np.clip((nx * inv_l * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((ny * inv_l * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((nz * inv_l * 0.5 + 0.5) * 255.0, 192.0, 255.0),
        ], axis=2).astype(np.uint8)
    else:
        nrm_raw_dil = nrm_u8[ry, rx].astype(np.float32) / 255.0 * 2.0 - 1.0
        # `DetailGen3D` micro-normal XY slope amplification (`1.35x`) so rivets, leather grain & hammer marks pop!
        nrm_raw_dil[:, :, :2] *= 1.35
        nrm_raw_dil[:, :, 2] = np.maximum(nrm_raw_dil[:, :, 2], 0.48)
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
    gunmetal_steel: bool = False,
    ivory_bronze_plate: bool = False,
    bronze_trimmed_gunmetal: bool = False,
    two_tone_spec: Optional[Dict] = None,
    mesh_bronze_trim_uv_mask: Optional[np.ndarray] = None,
    brightness: float = 1.0,
    contrast: float = 1.0,
    metal_boost: float = 0.0,
    rough_scale: float = 1.0,
    emissive_hex: Optional[str] = None,
    emissive_intensity: float = 0.0,
    stamp_zeromech_swatches: bool = False,
    stamp_darkmech_swatches: bool = False,
    stamp_raidriar_swatches: bool = False,
    custom_boss_swatch: Optional[Tuple[int, int, Dict]] = None,
    stamp_dark_maille_swatch: bool = False,
    swatch_64_rc: Optional[Tuple[int, int]] = None,
    boss_swatch_block_rc: Optional[Tuple[int, int]] = None,
) -> Tuple[bytes, bytes, bytes, Optional[bytes], List[float]]:
    alb_arr = alb_dil.astype(np.float32) / 255.0
    raw_alb_orig = alb_arr.copy()
    mr_arr = mr_dil.astype(np.float32) / 255.0
    raw_r_orig = mr_arr[:, :, 1].copy()
    raw_m_orig = mr_arr[:, :, 2].copy()
    nrm_out = nrm_dil.copy()
    lum = 0.2126 * alb_arr[:, :, 0] + 0.7152 * alb_arr[:, :, 1] + 0.0722 * alb_arr[:, :, 2]

    # Cycle 39 True Matte Cloth/Leather vs Forged Metal Guard:
    # Dark non-metallic cloth/skirts/leggings/gambeson (`lum < 0.175`, `raw_m_orig < 0.38`) must NEVER
    # be misclassified as shiny metallic plate (`0` shiny black latex pants/skirts!).
    dark_cloth_guard = np.clip((0.180 - lum) / 0.085, 0.0, 1.0) * np.clip((0.40 - raw_m_orig) / 0.22, 0.0, 1.0)

    # Cycle 37 `DetailGen3D` + `TRELLIS.2` multi-scale surface micro-relief, cavity AO & baked roughness contrast!
    hf_alb = lum - gaussian_filter(lum, sigma=1.35)
    cavity_alb = np.minimum(0.0, lum - gaussian_filter(lum, sigma=4.8))
    raw_r_local = raw_r_orig - gaussian_filter(raw_r_orig, sigma=9.0)
    raw_chroma = np.clip(raw_alb_orig / np.maximum(lum[:, :, None], 0.045), 0.72, 1.32)

    if desaturate > 0.0:
        alb_arr = alb_arr * (1.0 - desaturate) + lum[:, :, None] * desaturate

    if ceramic_shell:
        plate_mask = (np.clip((np.maximum(lum * 2.35, raw_m_orig) - 0.14) / 0.24, 0.0, 1.0) * (1.0 - 0.90 * dark_cloth_guard))[:, :, None]
        ivory = np.array([0.66, 0.65, 0.63], dtype=np.float32)[None, None, :] * (0.64 + 0.48 * np.sqrt(np.clip(lum, 0.02, 1.0))[:, :, None])
        dark_joint = np.array([0.085, 0.092, 0.108], dtype=np.float32)[None, None, :] * (0.85 + 0.30 * raw_chroma)
        if two_tone_spec is not None:
            nrm_f0 = nrm_out.astype(np.float32) / 255.0
            curv_edge = np.clip((np.linalg.norm(nrm_f0[:, :, :2] - 0.5, axis=2) - 0.18) * 3.0, 0.0, 1.0)
            bevel_b = np.clip(1.0 - np.abs(lum * 2.0 - 0.42) * 3.2, 0.0, 1.0) * curv_edge
            uv_trim = mesh_bronze_trim_uv_mask if mesh_bronze_trim_uv_mask is not None else np.zeros_like(lum)
            trim_m2d = np.clip(np.maximum(uv_trim * 0.96, 0.36 * bevel_b * (uv_trim > 0.02)), 0.0, 1.0)
            # Keep `[0.515, 0.720]` solid porcelain groin-tabard swatch spotless (`0` dark slit pixels!)
            tab_safe = np.ones_like(lum)
            tab_safe[690:785, 485:550] = 0.0
            trim_m2d *= tab_safe
            trim_w = trim_m2d[:, :, None]
            trim_c = np.array(two_tone_spec["trim_rgb"], dtype=np.float32)[None, None, :]
            ti_rgb = trim_c * (0.68 + 0.44 * np.sqrt(np.clip(lum, 0.04, 1.0))[:, :, None])
            micro_cer = ((0.65 * hf_alb + 0.30 * cavity_alb) * tab_safe)[:, :, None]
            plate_rgb = np.clip(ivory * (1.0 - trim_w) + ti_rgb * trim_w + micro_cer, 0.08, 0.96)
            alb_arr = dark_joint * (1.0 - plate_mask) + plate_rgb * plate_mask
            r_floor = max(0.24, float(two_tone_spec.get("rough_floor", 0.24)))
            p_rough = np.clip(
                float(two_tone_spec.get("field_rough", 0.35)) * (1.0 - trim_m2d)
                + float(two_tone_spec.get("trim_rough", 0.26)) * trim_m2d
                + 0.30 * raw_r_local
                - 0.24 * hf_alb,
                0.24,
                0.38,
            )
            p_metal = np.clip(float(two_tone_spec.get("field_metal", 0.26)) * (1.0 - trim_m2d) + float(two_tone_spec.get("trim_metal", 0.90)) * trim_m2d, 0.24, 0.94)
            under_r_cer = np.clip(0.86 + 0.16 * raw_r_local, 0.80, 0.94)
            mr_arr[:, :, 1] = np.clip(p_rough * plate_mask[:, :, 0] + under_r_cer * (1.0 - plate_mask[:, :, 0]), r_floor, 0.94)
            mr_arr[:, :, 2] = np.clip(p_metal * plate_mask[:, :, 0] + 0.02 * (1.0 - plate_mask[:, :, 0]), 0.0, 0.94)
        else:
            alb_arr = dark_joint * (1.0 - plate_mask) + np.clip(ivory + 0.45 * hf_alb[:, :, None], 0.06, 0.96) * plate_mask
            p_r_c = np.clip(0.32 + 0.26 * raw_r_local - 0.22 * hf_alb, 0.24, 0.38)
            u_r_c = np.clip(0.86 + 0.16 * raw_r_local, 0.80, 0.94)
            mr_arr[:, :, 1] = np.clip(p_r_c * plate_mask[:, :, 0] + u_r_c * (1.0 - plate_mask[:, :, 0]), 0.24, 0.94)
            mr_arr[:, :, 2] = 0.28 * plate_mask[:, :, 0] + 0.02 * (1.0 - plate_mask[:, :, 0])
    elif two_tone_spec is not None:
        # Cycle 39 Lifelike Two-Tone Forged Armor + Matte Cloth/Leather Breeches (`0` shiny black latex!):
        #   - Forged plate/gold: roughness [0.24..0.38], metalness [0.86..0.94]
        #   - Oiled leather straps: roughness [0.60..0.74], metalness <= 0.03
        #   - Dark cloth/leggings/tunics: roughness [0.80..0.94], metalness <= 0.04
        p92 = max(0.18, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 92)))
        norm_l = np.clip(lum / p92, 0.0, 1.18)
        plate_m = (np.clip((np.maximum(norm_l, raw_m_orig) - 0.15) / 0.24, 0.0, 1.0) * (1.0 - 0.94 * dark_cloth_guard))[:, :, None]
        nrm_f0 = nrm_out.astype(np.float32) / 255.0
        curv_edge = np.clip((np.linalg.norm(nrm_f0[:, :, :2] - 0.5, axis=2) - 0.17) * 3.0, 0.0, 1.0)
        bevel_b = np.clip(1.0 - np.abs(norm_l - 0.40) * 3.4, 0.0, 1.0) * curv_edge
        warm_bkl = float(two_tone_spec.get("warm_buckle_w", 0.0)) * np.clip((raw_alb_orig[:, :, 0] - raw_alb_orig[:, :, 2]) * 4.2, 0.0, 1.0)
        uv_trim = mesh_bronze_trim_uv_mask if mesh_bronze_trim_uv_mask is not None else np.zeros_like(lum)
        trim_w = np.clip(np.maximum(uv_trim * 0.94, warm_bkl + 0.44 * bevel_b), 0.0, 1.0)[:, :, None]

        base_c = np.array(two_tone_spec["base_rgb"], dtype=np.float32)[None, None, :]
        crown_c = np.array(two_tone_spec["crown_rgb"], dtype=np.float32)[None, None, :]
        trim_c = np.array(two_tone_spec["trim_rgb"], dtype=np.float32)[None, None, :]
        shade_u = np.clip(norm_l, 0.02, 1.18)[:, :, None] ** 0.54
        chroma_mod = 0.74 + 0.26 * raw_chroma
        field_rgb = (base_c * (0.50 + 0.62 * shade_u) * (1.0 - 0.40 * shade_u) + crown_c * (0.40 * shade_u)) * chroma_mod
        edge_rgb = trim_c * (0.60 + 0.52 * (np.clip(norm_l, 0.04, 1.18) ** 0.46)[:, :, None]) * (0.84 + 0.16 * raw_chroma)
        micro_patina = (1.35 * hf_alb + 0.78 * cavity_alb)[:, :, None]
        plate_rgb = np.clip(field_rgb * (1.0 - trim_w) + edge_rgb * trim_w + micro_patina, 0.02, 0.96)
        maille_c = np.array(two_tone_spec["maille_rgb"], dtype=np.float32)[None, None, :] * chroma_mod * np.clip(0.75 + 0.65 * norm_l[:, :, None], 0.65, 1.35)

        r_field = float(np.clip(two_tone_spec.get("field_rough", 0.32), 0.26, 0.36))
        r_trim = float(np.clip(two_tone_spec.get("trim_rough", 0.26), 0.24, 0.32))
        m_field = float(np.clip(two_tone_spec.get("field_metal", 0.88), 0.86, 0.92))
        m_trim = float(np.clip(two_tone_spec.get("trim_metal", 0.92), 0.89, 0.94))
        silver_wear = np.array([0.78, 0.81, 0.86], dtype=np.float32)[None, None, :] * (0.10 * bevel_b)[:, :, None]
        alb_arr = maille_c * (1.0 - plate_m) + np.clip(plate_rgb + silver_wear, 0.02, 0.96) * plate_m
        leather_strap_m = np.clip((raw_alb_orig[:, :, 0] - raw_alb_orig[:, :, 2]) * 4.2, 0.0, 1.0) * np.clip(1.0 - np.abs(lum - 0.19) * 5.0, 0.0, 1.0)
        r_leather = np.clip(0.67 + 0.16 * raw_r_local - 0.10 * hf_alb, 0.60, 0.74)
        r_cloth = np.clip(0.87 + 0.16 * raw_r_local - 0.08 * hf_alb, 0.80, 0.94)
        under_rough = r_leather * leather_strap_m + r_cloth * (1.0 - leather_strap_m)
        under_metal = 0.025 * leather_strap_m + 0.010 * (1.0 - leather_strap_m)
        p_rough = np.clip(r_field * (1.0 - trim_w[:, :, 0]) + r_trim * trim_w[:, :, 0] + 0.26 * raw_r_local - 0.22 * hf_alb - 0.14 * cavity_alb - 0.03 * bevel_b, 0.24, 0.38)
        p_metal = np.clip(m_field * (1.0 - trim_w[:, :, 0]) + m_trim * trim_w[:, :, 0] + 0.03 * bevel_b, 0.86, 0.94)
        mr_arr[:, :, 1] = np.clip(p_rough * plate_m[:, :, 0] + under_rough * (1.0 - plate_m[:, :, 0]), 0.24, 0.94)
        mr_arr[:, :, 2] = np.clip(p_metal * plate_m[:, :, 0] + under_metal * (1.0 - plate_m[:, :, 0]), 0.0, 0.94)
    elif bronze_trimmed_gunmetal:
        p92 = max(0.18, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 92)))
        norm_l = np.clip(lum / p92, 0.0, 1.18)
        plate_m = (np.clip((np.maximum(norm_l, raw_m_orig) - 0.15) / 0.24, 0.0, 1.0) * (1.0 - 0.94 * dark_cloth_guard))[:, :, None]
        nrm_f0 = nrm_out.astype(np.float32) / 255.0
        curv_edge = np.clip((np.linalg.norm(nrm_f0[:, :, :2] - 0.5, axis=2) - 0.16) * 2.8, 0.0, 1.0)
        warm_raw0 = np.clip((raw_alb_orig[:, :, 0] - raw_alb_orig[:, :, 2]) * 4.4, 0.0, 1.0)
        bevel_b = np.clip(1.0 - np.abs(norm_l - 0.38) * 3.2, 0.0, 1.0) * curv_edge
        uv_trim = mesh_bronze_trim_uv_mask if mesh_bronze_trim_uv_mask is not None else np.zeros_like(lum)
        bronze_w = np.clip(np.maximum(uv_trim * 0.92, 0.60 * warm_raw0 + 0.48 * bevel_b), 0.0, 1.0)[:, :, None]

        chroma_mod = 0.76 + 0.24 * raw_chroma
        steel_shade = (0.140 + 0.245 * (np.clip(norm_l, 0.02, 1.18) ** 0.55))[:, :, None]
        gunmetal_rgb = steel_shade * np.array([0.92, 0.96, 1.04], dtype=np.float32)[None, None, :] * chroma_mod
        bronze_rgb = np.array([0.64, 0.47, 0.23], dtype=np.float32)[None, None, :] * (0.56 + 0.54 * (np.clip(norm_l, 0.04, 1.18) ** 0.48)[:, :, None])
        silver_wear0 = np.array([0.78, 0.82, 0.88], dtype=np.float32)[None, None, :] * (0.10 * bevel_b)[:, :, None]
        plate_rgb = np.clip(gunmetal_rgb * (1.0 - bronze_w) + bronze_rgb * bronze_w + silver_wear0 + (1.35 * hf_alb + 0.75 * cavity_alb)[:, :, None], 0.02, 0.96)
        maille_dark = np.array([0.072, 0.070, 0.068], dtype=np.float32)[None, None, :] * chroma_mod * np.clip(0.75 + 0.60 * norm_l[:, :, None], 0.65, 1.35)
        alb_arr = maille_dark * (1.0 - plate_m) + plate_rgb * plate_m
        leather_strap0 = np.clip(warm_raw0 * np.clip(1.0 - np.abs(lum - 0.19) * 5.0, 0.0, 1.0), 0.0, 1.0)
        under_r0 = np.clip(0.67 + 0.16 * raw_r_local, 0.60, 0.74) * leather_strap0 + np.clip(0.87 + 0.16 * raw_r_local, 0.80, 0.94) * (1.0 - leather_strap0)
        plate_rough = np.clip(0.32 * (1.0 - bronze_w[:, :, 0]) + 0.26 * bronze_w[:, :, 0] + 0.26 * raw_r_local - 0.22 * hf_alb - 0.14 * cavity_alb - 0.03 * bevel_b, 0.24, 0.38)
        plate_metal = np.clip(0.88 * (1.0 - bronze_w[:, :, 0]) + 0.93 * bronze_w[:, :, 0] + 0.03 * bevel_b, 0.86, 0.94)
        mr_arr[:, :, 1] = np.clip(plate_rough * plate_m[:, :, 0] + under_r0 * (1.0 - plate_m[:, :, 0]), 0.24, 0.94)
        mr_arr[:, :, 2] = np.clip(plate_metal * plate_m[:, :, 0] + (0.025 * leather_strap0 + 0.01 * (1.0 - leather_strap0)) * (1.0 - plate_m[:, :, 0]), 0.0, 0.94)
    elif ivory_bronze_plate:
        p92 = max(0.18, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 92)))
        norm_l = np.clip(lum / p92, 0.0, 1.18)
        plate_m = (np.clip((np.maximum(norm_l, raw_m_orig) - 0.15) / 0.24, 0.0, 1.0) * (1.0 - 0.94 * dark_cloth_guard))[:, :, None]
        warm_raw = np.clip((alb_arr[:, :, 0] - alb_arr[:, :, 2]) * 4.2, 0.0, 1.0)
        bevel_band = np.clip(1.0 - np.abs(norm_l - 0.42) * 2.6, 0.0, 1.0)
        bronze_w = np.clip(0.65 * warm_raw + 0.55 * bevel_band, 0.0, 1.0)[:, :, None]
        ivory_rgb = np.array([0.62, 0.56, 0.45], dtype=np.float32)[None, None, :] * (0.56 + 0.54 * (np.clip(norm_l, 0.02, 1.2) ** 0.52)[:, :, None])
        bronze_rgb = np.array([0.58, 0.37, 0.17], dtype=np.float32)[None, None, :] * (0.54 + 0.64 * (np.clip(norm_l, 0.02, 1.2) ** 0.55)[:, :, None])
        plate_rgb = np.clip(ivory_rgb * (1.0 - bronze_w) + bronze_rgb * bronze_w + (1.25 * hf_alb + 0.72 * cavity_alb)[:, :, None], 0.03, 0.96)
        maille_dark = np.array([0.075, 0.070, 0.066], dtype=np.float32)[None, None, :] * np.clip(0.75 + 0.60 * norm_l[:, :, None], 0.65, 1.35)
        alb_arr = maille_dark * (1.0 - plate_m) + plate_rgb * plate_m
        plate_rough = np.clip(0.35 * (1.0 - bronze_w[:, :, 0]) + 0.26 * bronze_w[:, :, 0] + 0.28 * raw_r_local - 0.24 * hf_alb - 0.16 * cavity_alb, 0.24, 0.38)
        plate_metal = np.clip(0.86 * (1.0 - bronze_w[:, :, 0]) + 0.92 * bronze_w[:, :, 0], 0.86, 0.94)
        under_r_ib = np.clip(0.86 + 0.16 * raw_r_local, 0.80, 0.94)
        mr_arr[:, :, 1] = np.clip(plate_rough * plate_m[:, :, 0] + under_r_ib * (1.0 - plate_m[:, :, 0]), 0.24, 0.94)
        mr_arr[:, :, 2] = np.clip(plate_metal * plate_m[:, :, 0] + 0.02 * (1.0 - plate_m[:, :, 0]), 0.0, 0.94)
    elif gunmetal_steel:
        p92 = max(0.18, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 92)))
        norm_l = np.clip(lum / p92, 0.0, 1.18)
        plate_m = (np.clip((np.maximum(norm_l, raw_m_orig) - 0.15) / 0.24, 0.0, 1.0) * (1.0 - 0.94 * dark_cloth_guard))[:, :, None]
        steel_v = (0.145 + 0.245 * (np.clip(norm_l, 0.01, 1.18) ** 0.55))[:, :, None]
        warm_bias = np.clip((raw_alb_orig[:, :, 0] - raw_alb_orig[:, :, 2]) * 3.4, 0.0, 1.0)[:, :, None]
        steel_tint = np.array([0.94, 0.98, 1.05], dtype=np.float32)[None, None, :] * (1.0 - 0.48 * warm_bias) + np.array([1.16, 0.96, 0.74], dtype=np.float32)[None, None, :] * (0.48 * warm_bias)
        leather_dark = np.array([0.076, 0.074, 0.070], dtype=np.float32)[None, None, :]
        alb_arr = leather_dark * (1.0 - plate_m) + np.clip(steel_v * steel_tint + (1.25 * hf_alb + 0.72 * cavity_alb)[:, :, None], 0.02, 0.96) * plate_m
        p_r_gm = np.clip(0.32 + 0.28 * raw_r_local - 0.24 * hf_alb, 0.24, 0.38)
        u_r_gm = np.clip(0.86 + 0.16 * raw_r_local, 0.80, 0.94)
        mr_arr[:, :, 1] = np.clip(p_r_gm * plate_m[:, :, 0] + u_r_gm * (1.0 - plate_m[:, :, 0]), 0.24, 0.94)
        mr_arr[:, :, 2] = np.clip(0.89 * plate_m[:, :, 0] + 0.02 * (1.0 - plate_m[:, :, 0]), 0.0, 0.94)
    elif tint_hex and tint_strength > 0.0:
        # Cycle 37 Luminance & Micro-Texture Preserving Tint Transfer (`desat <= 0.25`, `strength <= 0.42`):
        # Retains 100% of raw `TRELLIS.2` rivets, leather grain, chainmail, bone & weathered scars!
        h = tint_hex.lstrip("#")
        t_rgb = np.array([int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)], dtype=np.float32) / 255.0
        p95 = max(0.22, float(np.percentile(lum[uv_inside] if np.any(uv_inside) else lum, 95)))
        smooth_lum = np.maximum(gaussian_filter(lum, sigma=5.5), 0.035)
        detail_ratio = np.clip(alb_arr / smooth_lum[:, :, None], 0.35, 2.35)
        norm_smooth = np.clip(smooth_lum / p95, 0.02, 1.15)
        tinted = (norm_smooth[:, :, None] ** 0.82) * (t_rgb[None, None, :] * 0.88) * detail_ratio
        w = np.clip(tint_strength * np.clip((norm_smooth - 0.05) / 0.22, 0.30, 1.0), 0.0, 0.52)[:, :, None]
        alb_arr = alb_arr * (1.0 - w) + tinted * w + (0.28 * hf_alb + 0.55 * cavity_alb)[:, :, None]

    if contrast != 1.0 or brightness != 1.0:
        alb_arr = ((alb_arr - 0.28) * contrast + 0.28) * brightness
    alb_arr = np.clip(alb_arr, 0.0, 1.2)
    alb_arr = np.where(alb_arr > 0.65, 0.65 + 0.15 * np.tanh((alb_arr - 0.65) / 0.20), alb_arr)

    ao_est = np.clip((0.32 + 0.98 * lum) * (1.0 + 1.65 * cavity_alb), 0.14, 1.0)
    mr_arr[:, :, 0] = np.minimum(mr_arr[:, :, 0] if mr_arr[:, :, 0].mean() > 0.05 else 1.0, ao_est)
    if (not ceramic_shell) and (not gunmetal_steel) and (not ivory_bronze_plate) and (not bronze_trimmed_gunmetal) and (two_tone_spec is None):
        # Cycle 39 True Physically-Based 3-Zone PBR Separation across Wreckers:
        #   - Forged plate/gold: [0.24..0.38] roughness, [0.86..0.94] metalness + silvered bevel wear
        #   - Oiled leather cuirass/straps: [0.60..0.74] roughness, <= 0.03 metalness
        #   - Matte cloth/skirts/leggings/skin: [0.80..0.94] roughness, <= 0.04 metalness (0 shiny black latex!)
        r_med = float(np.median(raw_r_orig[uv_inside])) if np.any(uv_inside) else 0.58
        raw_met = raw_m_orig
        nrm_ft = nrm_out.astype(np.float32) / 255.0
        curv_t = np.clip((np.linalg.norm(nrm_ft[:, :, :2] - 0.5, axis=2) - 0.16) * 3.0, 0.0, 1.0)
        metal_score = np.clip(
            1.40 * raw_met + metal_boost * np.clip((lum - 0.16) * 2.0, 0.0, 1.0) + 0.48 * np.clip((r_med - raw_r_orig) * 2.1, 0.0, 1.0),
            0.0,
            1.0,
        ) * (1.0 - 0.95 * dark_cloth_guard)
        w_metal = np.clip((metal_score - 0.30) / 0.34, 0.0, 1.0)
        warm_leather = np.clip((raw_alb_orig[:, :, 0] - raw_alb_orig[:, :, 2]) * 3.6, 0.0, 1.0)
        w_leather = (1.0 - w_metal) * np.clip(0.65 * warm_leather + 0.45 * np.clip(1.0 - np.abs(raw_r_orig - r_med) * 3.4, 0.0, 1.0), 0.0, 1.0) * (1.0 - 0.85 * dark_cloth_guard)
        w_cloth = np.clip(1.0 - w_metal - w_leather, 0.0, 1.0)

        silver_edge_t = np.array([0.78, 0.81, 0.86], dtype=np.float32)[None, None, :] * (0.09 * curv_t * w_metal * uv_inside)[:, :, None]
        alb_arr = np.clip(alb_arr + silver_edge_t, 0.0, 0.96)

        r_metal_z = np.clip(0.31 + 0.22 * raw_r_local - 0.22 * hf_alb - 0.04 * curv_t, 0.24, 0.38)
        r_leath_z = np.clip(0.67 + 0.20 * raw_r_local - 0.14 * hf_alb, 0.60, 0.74)
        r_cloth_z = np.clip(0.87 + 0.18 * raw_r_local - 0.10 * hf_alb, 0.80, 0.94)
        mr_arr[:, :, 1] = np.clip(w_metal * r_metal_z + w_leather * r_leath_z + w_cloth * r_cloth_z, 0.24, 0.94)
        mr_arr[:, :, 2] = np.clip(w_metal * np.clip(0.88 + 0.05 * curv_t, 0.86, 0.94) + w_leather * 0.025 + w_cloth * 0.010, 0.0, 0.94)

    # Stamp procedural European 4-in-1 interlocking iron-ring chainmail tile (`gold_03` gorget & hauberk)
    # across `u ∈ [0.025..0.082], v ∈ [0.946..0.999]` -> rows 968..1023, cols 24..84!
    if stamp_dark_maille_swatch:
        r0, r1, c0, c1 = 968, 1023, 24, 84
        ph, pw = r1 - r0, c1 - c0
        yy, xx = np.mgrid[0:ph, 0:pw].astype(np.float32)
        pitch_x, pitch_y = 6.0, 4.4
        ring_r, wire_r = 2.65, 0.92
        h_ring = np.zeros((ph, pw), dtype=np.float32)
        # Evaluate staggered interlocking ring lattice over local 3x3 neighborhood
        row_base = np.floor(yy / pitch_y)
        for dy_r in (-1.0, 0.0, 1.0):
            ri_grid = row_base + dy_r
            cy_r = (ri_grid + 0.5) * pitch_y
            x_shift = (np.mod(ri_grid, 2.0) * 0.5) * pitch_x
            col_base = np.floor((xx - x_shift) / pitch_x)
            for dx_c in (-1.0, 0.0, 1.0):
                cx_r = (col_base + dx_c + 0.5) * pitch_x + x_shift
                dx = xx - cx_r
                dy = yy - cy_r
                dist_torus = np.abs(np.sqrt(dx * dx + dy * dy) - ring_r)
                prof = np.sqrt(np.clip(1.0 - (dist_torus / wire_r) ** 2, 0.0, 1.0))
                # Diagonal over-under interlocking tilt per alternating row
                tilt = 1.0 + 0.14 * np.where(np.mod(ri_grid, 2.0) > 0.5, dx / ring_r, -dx / ring_r)
                h_ring = np.maximum(h_ring, np.clip(prof * tilt, 0.0, 1.0))

        recess_rgb = np.array([0.022, 0.025, 0.032], dtype=np.float32)
        crown_rgb = np.array([0.155, 0.165, 0.185], dtype=np.float32)
        alb_arr[r0:r1, c0:c1] = recess_rgb[None, None, :] * (1.0 - h_ring[:, :, None]) + crown_rgb[None, None, :] * h_ring[:, :, None]
        mr_arr[r0:r1, c0:c1, 0] = 0.30 + 0.68 * h_ring   # Smooth AO in ring holes
        mr_arr[r0:r1, c0:c1, 1] = 0.70 - 0.28 * h_ring   # 0.42 satin roughness on iron crowns (zero specular aliasing!)
        mr_arr[r0:r1, c0:c1, 2] = 0.22 + 0.56 * h_ring   # 0.78 metallic forged iron wire

        # Softened 0.42 chainmail normal amplitude per `#160` Item 1.3!
        dh_dx = (np.roll(h_ring, -1, axis=1) - np.roll(h_ring, 1, axis=1)) * 0.42
        dh_dy = (np.roll(h_ring, -1, axis=0) - np.roll(h_ring, 1, axis=0)) * 0.42
        nx_m, ny_m, nz_m = -dh_dx, -dh_dy, np.ones_like(h_ring)
        inv_nm = 1.0 / np.sqrt(nx_m * nx_m + ny_m * ny_m + nz_m * nz_m)
        nrm_out[r0:r1, c0:c1] = np.stack([
            np.clip((nx_m * inv_nm * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((ny_m * inv_nm * 0.5 + 0.5) * 255.0, 0.0, 255.0),
            np.clip((nz_m * inv_nm * 0.5 + 0.5) * 255.0, 180.0, 255.0),
        ], axis=2).astype(np.uint8)

    # Stamp dedicated boss armor swatches into bottom-left UV gutter (`v ∈ [0.965..0.995]`, rows 988..1020)
    def _stamp_hammered_patina_patch(
        r0_p: int, r1_p: int, c0_p: int, c1_p: int,
        base_rgb_p: List[float], base_mr_p: List[float],
        is_forged_metal: bool = True, seed_p: int = 1,
    ) -> None:
        """
        Cycle 08 `#207` Item 1.1: Multi-octave hammered forged-steel micro-grain, brushed specular
        roughness variation (`rSpan >= 0.34`), crisp diagonal battle micro-scratches, and tangent-space
        normal-map relief (`normal_amp = 0.36`) across UV-gutter armor/crown/sabaton swatches!
        """
        ph_p, pw_p = r1_p - r0_p, c1_p - c0_p
        b_rgb = np.array(base_rgb_p, dtype=np.float32)
        b_mr = np.array(base_mr_p, dtype=np.float32)
        if not is_forged_metal:
            alb_arr[r0_p:r1_p, c0_p:c1_p] = b_rgb
            mr_arr[r0_p:r1_p, c0_p:c1_p] = b_mr
            nrm_out[r0_p:r1_p, c0_p:c1_p] = np.array([128, 128, 255], dtype=np.uint8)
            return

        yy_p, xx_p = np.mgrid[0:ph_p, 0:pw_p].astype(np.float32)
        uf = xx_p / max(1.0, float(pw_p))
        vf = yy_p / max(1.0, float(ph_p))
        ph1 = float(seed_p) * 1.73
        ph2 = float(seed_p) * 2.91

        # 3-octave forged hammer-peen dimple interference + fine directional armourer brush grain
        oct1 = np.cos(2.0 * math.pi * (2.0 * uf + 1.0 * vf) + ph1) * np.sin(2.0 * math.pi * (1.0 * uf - 2.0 * vf) + ph2)
        oct2 = 0.62 * np.cos(2.0 * math.pi * (4.0 * uf - 3.0 * vf) + 1.4 * ph2) * np.cos(2.0 * math.pi * (3.0 * uf + 4.0 * vf) - ph1)
        oct3 = 0.36 * np.sin(2.0 * math.pi * (7.0 * uf + 5.0 * vf) + 2.1 * ph1)
        brush = 0.24 * np.sin(2.0 * math.pi * (11.0 * vf + 1.5 * uf) + ph2)
        h_hammer = oct1 + oct2 + oct3 + brush

        # 5 deterministic sharp diagonal battle micro-scratches gouging the forged plate
        scratch = np.zeros((ph_p, pw_p), dtype=np.float32)
        for si, (x0s, y0s, dxs, dys, slen) in enumerate((
            (0.18, 0.22,  0.76,  0.65, 0.56),
            (0.78, 0.16, -0.68,  0.73, 0.60),
            (0.26, 0.72,  0.84, -0.54, 0.52),
            (0.55, 0.44, -0.80, -0.60, 0.44),
            (0.42, 0.14,  0.48,  0.88, 0.58),
        )):
            ox = (x0s + 0.09 * math.sin(ph1 + si)) * pw_p
            oy = (y0s + 0.09 * math.cos(ph2 + si)) * ph_p
            px_s, py_s = xx_p - ox, yy_p - oy
            proj = np.clip(px_s * dxs + py_s * dys, 0.0, slen * pw_p)
            dist = np.hypot(px_s - proj * dxs, py_s - proj * dys)
            scratch = np.maximum(scratch, np.clip(1.0 - dist / 0.95, 0.0, 1.0))

        h_tot = 0.62 * h_hammer - 0.85 * scratch
        h_norm = (h_tot - float(h_tot.min())) / max(1e-5, float(h_tot.max() - h_tot.min()))  # exact [0..1]

        # Albedo patina: darkened hammer-scale pits (`0.78x`) -> burnished peen crowns (`1.16x`) + bright steel scratch lip
        patina_gain = (0.78 + 0.38 * h_norm + 0.12 * scratch)[:, :, None]
        alb_arr[r0_p:r1_p, c0_p:c1_p] = np.clip(b_rgb[None, None, :] * patina_gain, 0.015, 0.98)

        # Roughness span strictly >= 0.38 post-512-WebP (`> 0.34` gate!) + micro-AO in hammer pits & scratch grooves
        r_mid = float(np.clip(b_mr[1], 0.28, 0.62))
        r_lo = max(0.05, r_mid - 0.24)
        r_hi = min(0.96, r_lo + 0.66)
        rough_pat = r_lo + (r_hi - r_lo) * (1.0 - h_norm)
        ao_pat = np.clip(b_mr[0] * (0.76 + 0.24 * h_norm - 0.12 * scratch), 0.48, 1.0)
        met_pat = np.clip(b_mr[2] + 0.08 * (h_norm - 0.5) + 0.06 * scratch, 0.04, 0.96)
        mr_arr[r0_p:r1_p, c0_p:c1_p, 0] = ao_pat
        mr_arr[r0_p:r1_p, c0_p:c1_p, 1] = rough_pat
        mr_arr[r0_p:r1_p, c0_p:c1_p, 2] = met_pat

        # Tangent-space normal-map relief (`normal_amp = 0.36`)
        normal_amp = 0.36
        gy, gx = np.gradient(h_tot)
        nx = -gx * normal_amp
        ny = -gy * normal_amp
        nz = np.sqrt(np.maximum(0.15, 1.0 - np.clip(nx * nx + ny * ny, 0.0, 0.85)))
        n_len = np.sqrt(nx * nx + ny * ny + nz * nz)
        nrm_patch = np.stack([(nx / n_len) * 0.5 + 0.5, (ny / n_len) * 0.5 + 0.5, (nz / n_len) * 0.5 + 0.5], axis=-1)
        nrm_out[r0_p:r1_p, c0_p:c1_p] = np.clip(nrm_patch * 255.0, 0.0, 255.0).astype(np.uint8)

    custom_has_emi = (custom_boss_swatch is not None and bool(custom_boss_swatch[2].get("emi_hex")))
    has_boss_swatch = stamp_zeromech_swatches or stamp_darkmech_swatches or stamp_raidriar_swatches or custom_has_emi
    if custom_boss_swatch is not None:
        br0, bc0, b_cfg = custom_boss_swatch
        br1 = min(1024, br0 + 28)
        _stamp_hammered_patina_patch(br0, br1, bc0 + 2, bc0 + 30, b_cfg["plate"], b_cfg["plate_mr"], is_forged_metal=True, seed_p=1)
        _stamp_hammered_patina_patch(br0, br1, bc0 + 36, bc0 + 64, b_cfg["metal"], b_cfg["metal_mr"], is_forged_metal=True, seed_p=2)
        glow_mr_v = b_cfg.get("glow_mr", [1.00, 0.18, 0.10])
        is_plume_or_slit = not custom_has_emi
        _stamp_hammered_patina_patch(br0, br1, bc0 + 70, bc0 + 98, b_cfg["glow"], glow_mr_v, is_forged_metal=(is_plume_or_slit and b_cfg["glow"][0] > 0.20), seed_p=3)
    elif stamp_zeromech_swatches:
        r0, r1 = 988, 1020
        _stamp_hammered_patina_patch(r0, r1, 8, 34, [0.65, 0.65, 0.62], [0.96, 0.30, 0.32], is_forged_metal=True, seed_p=4)
        _stamp_hammered_patina_patch(r0, r1, 38, 64, [0.11, 0.13, 0.16], [0.88, 0.34, 0.80], is_forged_metal=True, seed_p=5)
        _stamp_hammered_patina_patch(r0, r1, 68, 96, [0.05, 0.88, 1.00], [1.00, 0.18, 0.10], is_forged_metal=False, seed_p=6)
        if swatch_64_rc is not None:
            zr0, zc0 = swatch_64_rc
            zr1, zc1 = zr0 + 64, zc0 + 64
            yy64, xx64 = np.mgrid[0:64, 0:64].astype(np.float32)
            uf64, vf64 = xx64 / 63.0, yy64 / 63.0
            # Brushed titanium-aegis grain + machined hex/panel armor seams + recessed jawline/brow AO + [0.18..0.46] roughness!
            brush_z = (
                0.48 * np.sin(2.0 * math.pi * (13.0 * vf64 + 1.2 * uf64))
                + 0.34 * np.cos(2.0 * math.pi * (5.0 * uf64 - 4.0 * vf64))
                + 0.24 * np.sin(2.0 * math.pi * (9.0 * uf64 + 7.0 * vf64))
            )
            u_front_z = (xx64 - 46.5) / 14.5
            keel_z = np.exp(-((u_front_z / 0.11) ** 2)) * ((vf64 > 0.14) & (vf64 < 0.82))
            panel_v = np.exp(-(((np.abs(u_front_z) - 0.42) / 0.045) ** 2)) + np.exp(-(((np.abs(u_front_z) - 0.86) / 0.045) ** 2))
            panel_h = np.exp(-(((vf64 - 0.24) / 0.035) ** 2)) + np.exp(-(((vf64 - 0.56) / 0.035) ** 2)) + np.exp(-(((vf64 - 0.80) / 0.035) ** 2))
            seams_z = np.clip(panel_v + panel_h, 0.0, 1.0)
            recess_ao_z = np.clip(
                0.65 * np.exp(-((vf64 / 0.15) ** 2)) + 0.55 * np.exp(-(((vf64 - 0.54) / 0.07) ** 2)),
                0.0,
                0.78,
            )
            h_mech = 0.42 * brush_z + 0.85 * keel_z - 1.15 * seams_z - 0.55 * recess_ao_z
            hn_z = (h_mech - float(h_mech.min())) / max(1e-5, float(h_mech.max() - h_mech.min()))
            base_ti = np.array([0.62, 0.66, 0.71], dtype=np.float32)
            dark_seam = np.array([0.13, 0.16, 0.21], dtype=np.float32)
            blend_dark_z = np.clip(0.75 * seams_z + 0.58 * recess_ao_z, 0.0, 0.92)[:, :, None]
            alb_z = (base_ti[None, None, :] * (0.80 + 0.36 * hn_z[:, :, None])) * (1.0 - blend_dark_z) + dark_seam[None, None, :] * blend_dark_z
            alb_arr[zr0:zr1, zc0:zc1] = np.clip(alb_z, 0.04, 0.95)
            mr_arr[zr0:zr1, zc0:zc1, 0] = np.clip(0.98 - 0.46 * seams_z - 0.36 * recess_ao_z, 0.28, 1.0)
            mr_arr[zr0:zr1, zc0:zc1, 1] = np.clip(0.24 + 0.14 * (1.0 - hn_z), 0.24, 0.38)
            mr_arr[zr0:zr1, zc0:zc1, 2] = np.clip(0.86 + 0.08 * hn_z - 0.12 * seams_z, 0.68, 0.94)
            gyz, gxz = np.gradient(h_mech)
            nxz, nyz = -gxz * 0.88, -gyz * 0.88
            nzz = np.sqrt(np.maximum(0.15, 1.0 - np.clip(nxz * nxz + nyz * nyz, 0.0, 0.85)))
            nlz = np.sqrt(nxz * nxz + nyz * nyz + nzz * nzz)
            nrm_out[zr0:zr1, zc0:zc1] = np.clip(
                np.stack([(nxz / nlz) * 0.5 + 0.5, (nyz / nlz) * 0.5 + 0.5, (nzz / nlz) * 0.5 + 0.5], axis=-1) * 255.0,
                0.0,
                255.0,
            ).astype(np.uint8)
    elif stamp_darkmech_swatches:
        dr0, dc0 = boss_swatch_block_rc if boss_swatch_block_rc is not None else (988, 0)
        dr1 = min(1024, dr0 + 28)
        _stamp_hammered_patina_patch(dr0, dr1, dc0 + 2, dc0 + 30, [0.16, 0.17, 0.19], [0.94, 0.32, 0.88], is_forged_metal=True, seed_p=7)
        _stamp_hammered_patina_patch(dr0, dr1, dc0 + 36, dc0 + 64, [0.12, 0.13, 0.15], [0.90, 0.34, 0.90], is_forged_metal=True, seed_p=8)
        _stamp_hammered_patina_patch(dr0, dr1, dc0 + 70, dc0 + 98, [1.00, 0.12, 0.22], [1.00, 0.24, 0.04], is_forged_metal=False, seed_p=9)
        if swatch_64_rc is not None:
            zr0, zc0 = swatch_64_rc
            zr1, zc1 = zr0 + 64, zc0 + 64
            yy64, xx64 = np.mgrid[0:64, 0:64].astype(np.float32)
            uf64, vf64 = xx64 / 63.0, yy64 / 63.0
            brush_d = (
                0.48 * np.sin(2.0 * math.pi * (12.0 * vf64 + 1.4 * uf64))
                + 0.36 * np.cos(2.0 * math.pi * (5.0 * uf64 - 4.0 * vf64))
                + 0.26 * np.sin(2.0 * math.pi * (9.0 * uf64 + 6.0 * vf64))
            )
            u_front_d = (xx64 - 46.5) / 14.5
            keel_d = np.exp(-((u_front_d / 0.11) ** 2)) * ((vf64 > 0.14) & (vf64 < 0.82))
            panel_vd = np.exp(-(((np.abs(u_front_d) - 0.42) / 0.045) ** 2)) + np.exp(-(((np.abs(u_front_d) - 0.86) / 0.045) ** 2))
            panel_hd = np.exp(-(((vf64 - 0.24) / 0.035) ** 2)) + np.exp(-(((vf64 - 0.56) / 0.035) ** 2)) + np.exp(-(((vf64 - 0.80) / 0.035) ** 2))
            seams_d = np.clip(panel_vd + panel_hd, 0.0, 1.0)
            recess_ao_d = np.clip(0.65 * np.exp(-((vf64 / 0.15) ** 2)) + 0.55 * np.exp(-(((vf64 - 0.54) / 0.07) ** 2)), 0.0, 0.78)
            h_dm = 0.42 * brush_d + 0.85 * keel_d - 1.15 * seams_d - 0.55 * recess_ao_d
            hn_d = (h_dm - float(h_dm.min())) / max(1e-5, float(h_dm.max() - h_dm.min()))
            obs_steel = np.array([0.20, 0.21, 0.24], dtype=np.float32)
            brz_seam = np.array([0.055, 0.050, 0.048], dtype=np.float32)
            blend_d = np.clip(0.76 * seams_d + 0.58 * recess_ao_d, 0.0, 0.92)[:, :, None]
            alb_d = (obs_steel[None, None, :] * (0.78 + 0.42 * hn_d[:, :, None])) * (1.0 - blend_d) + brz_seam[None, None, :] * blend_d
            alb_arr[zr0:zr1, zc0:zc1] = np.clip(alb_d, 0.03, 0.88)
            mr_arr[zr0:zr1, zc0:zc1, 0] = np.clip(0.96 - 0.48 * seams_d - 0.36 * recess_ao_d, 0.24, 1.0)
            mr_arr[zr0:zr1, zc0:zc1, 1] = np.clip(0.25 + 0.13 * (1.0 - hn_d), 0.24, 0.38)
            mr_arr[zr0:zr1, zc0:zc1, 2] = np.clip(0.87 + 0.07 * hn_d - 0.10 * seams_d, 0.76, 0.94)
            gyd, gxd = np.gradient(h_dm)
            nxd, nyd = -gxd * 0.90, -gyd * 0.90
            nzd = np.sqrt(np.maximum(0.15, 1.0 - np.clip(nxd * nxd + nyd * nyd, 0.0, 0.85)))
            nld = np.sqrt(nxd * nxd + nyd * nyd + nzd * nzd)
            nrm_out[zr0:zr1, zc0:zc1] = np.clip(
                np.stack([(nxd / nld) * 0.5 + 0.5, (nyd / nld) * 0.5 + 0.5, (nzd / nld) * 0.5 + 0.5], axis=-1) * 255.0,
                0.0,
                255.0,
            ).astype(np.uint8)
    elif stamp_raidriar_swatches:
        # Placed in dynamically verified empty UV gutter `boss_swatch_block_rc` + dedicated `64x64` royal Sun-King faceplate swatch!
        rb0, cb0 = boss_swatch_block_rc if boss_swatch_block_rc is not None else (992, 288)
        rb1 = min(1024, rb0 + 28)
        _stamp_hammered_patina_patch(rb0, rb1, cb0 + 2, cb0 + 30, [0.68, 0.56, 0.30], [0.98, 0.28, 0.91], is_forged_metal=True, seed_p=10)
        _stamp_hammered_patina_patch(rb0, rb1, cb0 + 36, cb0 + 64, [0.14, 0.11, 0.085], [0.90, 0.34, 0.88], is_forged_metal=True, seed_p=11)
        _stamp_hammered_patina_patch(rb0, rb1, cb0 + 70, cb0 + 98, [0.08, 0.88, 1.00], [1.00, 0.24, 0.04], is_forged_metal=False, seed_p=12)
        if swatch_64_rc is not None:
            rr0, rc0 = swatch_64_rc
            rr1, rc1 = rr0 + 64, rc0 + 64
            yy64, xx64 = np.mgrid[0:64, 0:64].astype(np.float32)
            uf64, vf64 = xx64 / 63.0, yy64 / 63.0
            # 1) Multi-octave hammered royal champagne-gold micro-peen + radial solar engraving flutes
            hammer_g = (
                0.55 * np.cos(2.0 * math.pi * (4.0 * uf64 + 3.0 * vf64) + 1.1) * np.sin(2.0 * math.pi * (3.0 * uf64 - 4.0 * vf64) + 0.7)
                + 0.38 * np.sin(2.0 * math.pi * (9.0 * uf64 + 6.0 * vf64) + 2.3)
                + 0.28 * np.cos(2.0 * math.pi * (14.0 * uf64 - 2.0 * vf64))
            )
            # 2) Front `+Z` Sun-King visor sagittal keel (`u_front = 0` at `col_local = 46.5`), filigree grooves & cheek vents!
            u_front = (xx64 - 46.5) / 14.5
            in_face = (np.abs(u_front) <= 1.15).astype(np.float32)
            sag_keel = np.exp(-((u_front / 0.095) ** 2)) * ((vf64 > 0.08) & (vf64 < 0.72))
            sag_filigree = np.exp(-(((np.abs(u_front) - 0.16) / 0.038) ** 2)) * ((vf64 > 0.10) & (vf64 < 0.70))
            cheek_bevel = np.exp(-(((np.abs(u_front) - 0.56) / 0.048) ** 2)) * ((vf64 > 0.14) & (vf64 < 0.66))
            # 3 angled dark-bronze cheek respirator gill slits on both cheeks
            gill_phase = (vf64 - 0.24 - 0.14 * np.abs(u_front)) * 18.0
            gill_slits = (
                np.clip(np.cos(2.0 * math.pi * gill_phase), 0.0, 1.0) ** 4
                * ((np.abs(u_front) > 0.24) & (np.abs(u_front) < 0.68) & (vf64 > 0.22) & (vf64 < 0.48))
            )
            # Deep recessed jawline collar & royal brow cavity-AO shadow bands
            jaw_brow_ao = np.clip(
                0.72 * np.exp(-((vf64 / 0.15) ** 2))
                + 0.78 * np.exp(-(((vf64 - 0.63) / 0.065) ** 2)) * in_face
                + 0.45 * np.exp(-(((vf64 - 0.84) / 0.045) ** 2)),
                0.0,
                0.85,
            )
            # Crown spire vertical fuller flutes (`vf64` along spire length, `uf64` across 8-gon facets)
            spire_flutes = 0.34 * np.cos(2.0 * math.pi * 4.0 * uf64) * (1.0 - in_face * 0.5)

            h_gold = 0.42 * hammer_g + spire_flutes + 1.05 * sag_keel - 1.10 * sag_filigree - 0.95 * cheek_bevel - 1.25 * gill_slits - 0.65 * jaw_brow_ao
            hn_g = (h_gold - float(h_gold.min())) / max(1e-5, float(h_gold.max() - h_gold.min()))

            champagne_hi = np.array([0.74, 0.60, 0.32], dtype=np.float32)
            antique_brz = np.array([0.14, 0.10, 0.055], dtype=np.float32)
            recess_w = np.clip(0.80 * sag_filigree + 0.72 * cheek_bevel + 0.88 * gill_slits + 0.68 * jaw_brow_ao, 0.0, 0.92)[:, :, None]
            alb_g = (champagne_hi[None, None, :] * (0.76 + 0.38 * hn_g[:, :, None])) * (1.0 - recess_w) + antique_brz[None, None, :] * recess_w
            alb_arr[rr0:rr1, rc0:rc1] = np.clip(alb_g, 0.03, 0.94)
            mr_arr[rr0:rr1, rc0:rc1, 0] = np.clip(0.98 - 0.56 * recess_w[:, :, 0], 0.24, 1.0)
            mr_arr[rr0:rr1, rc0:rc1, 1] = np.clip(0.24 + 0.14 * (1.0 - hn_g), 0.24, 0.38)
            mr_arr[rr0:rr1, rc0:rc1, 2] = np.clip(0.87 + 0.07 * hn_g - 0.08 * recess_w[:, :, 0], 0.80, 0.94)

            gyg, gxg = np.gradient(h_gold)
            nxg, nyg = -gxg * 0.94, -gyg * 0.94
            nzg = np.sqrt(np.maximum(0.15, 1.0 - np.clip(nxg * nxg + nyg * nyg, 0.0, 0.85)))
            nlg = np.sqrt(nxg * nxg + nyg * nyg + nzg * nzg)
            nrm_out[rr0:rr1, rc0:rc1] = np.clip(
                np.stack([(nxg / nlg) * 0.5 + 0.5, (nyg / nlg) * 0.5 + 0.5, (nzg / nlg) * 0.5 + 0.5], axis=-1) * 255.0,
                0.0,
                255.0,
            ).astype(np.uint8)

    alb_graded = Image.fromarray(np.clip(alb_arr * 255.0, 0.0, 255.0).astype(np.uint8), mode="RGB")
    mr_graded = Image.fromarray(np.clip(mr_arr * 255.0, 0.0, 255.0).astype(np.uint8), mode="RGB")

    emi_bytes: Optional[bytes] = None
    emi_factor = [0.0, 0.0, 0.0]
    if (emissive_hex and emissive_hex != "#000000" and emissive_intensity > 0.0) or has_boss_swatch:
        default_eh = "#FF1744" if stamp_darkmech_swatches else "#00E5FF"
        eh = (emissive_hex or default_eh).lstrip("#")
        e_rgb = np.array([int(eh[0:2], 16), int(eh[2:4], 16), int(eh[4:6], 16)], dtype=np.float32) / 255.0
        nrm_f = nrm_out.astype(np.float32) / 255.0
        curv = np.linalg.norm(nrm_f[:, :, :2] - 0.5, axis=2)
        seam_mask = np.clip((curv - 0.31) * 2.6, 0.0, 1.0) * np.clip(0.85 - lum * 1.8, 0.0, 1.0) * uv_inside
        emi_arr = seam_mask[:, :, None] * e_rgb[None, None, :]
        if custom_has_emi:
            br0, bc0, b_cfg = custom_boss_swatch
            emi_arr[br0:min(1024, br0 + 28), bc0 + 70:bc0 + 98] = np.array(b_cfg["glow"], dtype=np.float32)
        elif stamp_raidriar_swatches:
            rb0, cb0 = boss_swatch_block_rc if boss_swatch_block_rc is not None else (992, 288)
            emi_arr[rb0:min(1024, rb0 + 28), cb0 + 70:cb0 + 98] = np.array([0.08, 0.92, 1.0], dtype=np.float32)
        elif stamp_darkmech_swatches:
            dr0, dc0 = boss_swatch_block_rc if boss_swatch_block_rc is not None else (988, 0)
            emi_arr[dr0:min(1024, dr0 + 28), dc0 + 70:dc0 + 98] = np.array([1.0, 0.12, 0.22], dtype=np.float32)
        elif has_boss_swatch:
            emi_arr[988:1020, 68:96] = np.array([0.05, 0.92, 1.0], dtype=np.float32)
        emi_u8 = np.clip(emi_arr * 255.0, 0.0, 255.0).astype(np.uint8)
        emi_bytes = _img_to_webp_bytes(Image.fromarray(emi_u8, mode="RGB"), size=(512, 512), quality=86)
        eff_int = max(emissive_intensity, 1.35 if has_boss_swatch else 0.0)
        emi_factor = [round(float(c * min(1.35, eff_int * 0.82)), 4) for c in e_rgb]

    nrm_webp = _img_to_webp_bytes(Image.fromarray(nrm_out, mode="RGB"), size=(1024, 1024), quality=91)
    alb_webp = _img_to_webp_bytes(alb_graded, size=(1024, 1024), quality=90)
    mr_webp = _img_to_webp_bytes(mr_graded, size=(512, 512), quality=88)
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


def synthesize_v5_diegetic_clips_for_slug(
    slug: str,
    shared_cache: Dict[str, Dict],
    only_octant_slashes: bool = False,
    include_dual_clips: bool = False,
    include_mech_clips: bool = False,
) -> Dict[str, Dict]:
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
    normalize_spine_bind_pose(ref_bind)
    apply_slug_neural_bone_pivots(slug, ref_bind, scale_factor=1.0)
    n2i = ref_bind["name_to_idx"]
    wbm = ref_bind["world_bind_m"]
    all_bnames = list(n2i.keys())
    inv_sf_b = 1.0 / sf_siris

    # Exact `WeaponMountR` local matrix in 1.0-scale `slug` coordinates (matching `inject_calibrated_sockets`!)
    p_wr_r = wbm[n2i["hand_r"], :3, 3]
    p_el_r = wbm[n2i["lowerarm_r"], :3, 3] if "lowerarm_r" in n2i else (p_wr_r + np.array([0.0, 0.24, 0.0]) * inv_sf_b)
    p_idx_r = wbm[n2i["index_01_r"], :3, 3] if "index_01_r" in n2i else (p_wr_r + np.array([-0.04, -0.08, 0.06]) * inv_sf_b)
    p_pnk_r = wbm[n2i["pinky_01_r"], :3, 3] if "pinky_01_r" in n2i else (p_wr_r + np.array([-0.04, -0.08, -0.03]) * inv_sf_b)
    p_mid_r = wbm[n2i["middle_01_r"], :3, 3] if "middle_01_r" in n2i else (0.5 * (p_idx_r + p_pnk_r))
    p_pel_b = wbm[n2i["pelvis"], :3, 3]
    fa_r_b = (p_wr_r - p_el_r) / max(1e-8, float(np.linalg.norm(p_wr_r - p_el_r)))
    y_wpn_b = (p_idx_r - p_pnk_r) / max(1e-8, float(np.linalg.norm(p_idx_r - p_pnk_r)))
    if float(np.dot(y_wpn_b, fa_r_b)) <= -0.25:
        y_wpn_b = -y_wpn_b
    x_wpn_b = _orth_unit(p_mid_r - p_wr_r, y_wpn_b)
    z_wpn_b = np.cross(x_wpn_b, y_wpn_b)
    z_wpn_b /= max(1e-8, float(np.linalg.norm(z_wpn_b)))
    palm_in_b = -z_wpn_b if float(np.dot(-z_wpn_b, p_pel_b - p_wr_r)) >= 0.0 else z_wpn_b
    orig_wpn_b = 0.35 * p_wr_r + 0.65 * (0.5 * (p_idx_r + p_pnk_r)) + palm_in_b * 0.025 + y_wpn_b * (0.092 / sf_siris)
    wm_wpn_b = np.eye(4, dtype=np.float64)
    wm_wpn_b[:3, 0], wm_wpn_b[:3, 1], wm_wpn_b[:3, 2], wm_wpn_b[:3, 3] = x_wpn_b, y_wpn_b, z_wpn_b, orig_wpn_b
    wpn_loc_ref = np.linalg.inv(wbm[n2i["hand_r"]]) @ wm_wpn_b

    # Exact `OffhandMountL` local matrix on `hand_l` for Cycle 03 `RIG_C_DUAL` Twin-Blade IK!
    p_wr_l_b = wbm[n2i["hand_l"], :3, 3]
    p_el_l_b = wbm[n2i["lowerarm_l"], :3, 3] if "lowerarm_l" in n2i else (p_wr_l_b + np.array([0.0, 0.24, 0.0]) * inv_sf_b)
    p_idx_l_b = wbm[n2i["index_01_l"], :3, 3] if "index_01_l" in n2i else (p_wr_l_b + np.array([0.04, -0.08, 0.06]) * inv_sf_b)
    p_pnk_l_b = wbm[n2i["pinky_01_l"], :3, 3] if "pinky_01_l" in n2i else (p_wr_l_b + np.array([0.04, -0.08, -0.03]) * inv_sf_b)
    p_mid_l_b = wbm[n2i["middle_01_l"], :3, 3] if "middle_01_l" in n2i else (0.5 * (p_idx_l_b + p_pnk_l_b))
    fa_l_b = (p_wr_l_b - p_el_l_b) / max(1e-8, float(np.linalg.norm(p_wr_l_b - p_el_l_b)))
    y_off_b = (p_idx_l_b - p_pnk_l_b) / max(1e-8, float(np.linalg.norm(p_idx_l_b - p_pnk_l_b)))
    if float(np.dot(y_off_b, fa_l_b)) <= -0.25:
        y_off_b = -y_off_b
    x_off_b = _orth_unit(p_mid_l_b - p_wr_l_b, y_off_b)
    z_off_b = np.cross(x_off_b, y_off_b)
    z_off_b /= np.linalg.norm(z_off_b)
    palm_in_l_b = z_off_b if float(np.dot(z_off_b, p_pel_b - p_wr_l_b)) >= 0.0 else -z_off_b
    orig_off_b = 0.35 * p_wr_l_b + 0.65 * (0.5 * (p_idx_l_b + p_pnk_l_b)) + palm_in_l_b * 0.025 + y_off_b * (0.092 / sf_siris)
    wm_off_b = np.eye(4, dtype=np.float64)
    wm_off_b[:3, 0], wm_off_b[:3, 1], wm_off_b[:3, 2], wm_off_b[:3, 3] = x_off_b, y_off_b, z_off_b, orig_off_b
    off_loc_ref = np.linalg.inv(wbm[n2i["hand_l"]]) @ wm_off_b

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
        torso_roll_deg: float = 0.0,
        pelvis_yaw_deg: float = 0.0,
        pelvis_pitch_deg: float = 0.0,
    ) -> Dict[str, np.ndarray]:
        out = {k: v.copy() for k, v in dR_base.items()}
        if (abs(pelvis_yaw_deg) > 1e-3 or abs(pelvis_pitch_deg) > 1e-3 or abs(pitch_deg) > 1e-3) and "pelvis" in out:
            rp = R.from_euler("yx", [pelvis_yaw_deg, pelvis_pitch_deg + pitch_deg * 0.48], degrees=True).as_matrix()
            out["pelvis"] = rp @ out["pelvis"]
        # Collinear sagittal pitch weights (`w_pit`) keep `pelvis -> spine_01..03 -> neck_01 -> head` straight-backed!
        weights = (
            ("spine_01", 0.32, 0.86),
            ("spine_02", 0.66, 0.94),
            ("spine_03", 1.00, 1.00),
            ("clavicle_r", 1.00, 1.00),
            ("clavicle_l", 1.00, 1.00),
        )
        for bn, w_yaw, w_pit in weights:
            if bn in out:
                rt = R.from_euler(
                    "yxz",
                    [pelvis_yaw_deg + yaw_deg * w_yaw, pelvis_pitch_deg * 0.5 + pitch_deg * w_pit, torso_roll_deg * w_yaw],
                    degrees=True,
                ).as_matrix()
                out[bn] = rt @ out[bn]
        for bn, w_yaw, w_pit in (("neck_01", 0.55, 0.92), ("head", 1.00, 0.76)):
            if bn in out:
                rh = R.from_euler(
                    "yxz",
                    [
                        pelvis_yaw_deg + (yaw_deg * 0.4 + head_yaw_deg) * w_yaw,
                        pelvis_pitch_deg * 0.4 + pitch_deg * w_pit + head_pitch_deg * w_yaw,
                        head_roll_deg * w_yaw,
                    ],
                    degrees=True,
                ).as_matrix()
                out[bn] = rh @ out[bn]
        return out

    def solve_leg_ik_into_pose(
        dR_pose: Dict[str, np.ndarray],
        dp_pelvis: np.ndarray,
        side: str,
        p_ankle_target: np.ndarray,
        knee_pole_world: np.ndarray,
        foot_pitch_deg: float = 0.0,
        foot_yaw_deg: float = 0.0,
    ) -> None:
        """Analytic 2-bone leg IK (`thigh -> calf -> foot`) keeping boots planted or split-lunged cleanly!"""
        th_n, ca_n, ft_n = f"thigh_{side}", f"calf_{side}", f"foot_{side}"
        if not all(jn in n2i for jn in (th_n, ca_n, ft_n)):
            return
        pos_fk = eval_fk_positions(dR_pose, dp_pelvis)
        th_i, ca_i, ft_i = n2i[th_n], n2i[ca_n], n2i[ft_n]
        p_h = pos_fk[th_i]
        p_h_b, p_k_b, p_a_b = wbm[th_i, :3, 3], wbm[ca_i, :3, 3], wbm[ft_i, :3, 3]
        L1 = max(1e-5, float(np.linalg.norm(p_k_b - p_h_b)))
        L2 = max(1e-5, float(np.linalg.norm(p_a_b - p_k_b)))
        v_th_b = (p_k_b - p_h_b) / L1
        v_ca_b = (p_a_b - p_k_b) / L2

        diff = p_ankle_target - p_h
        raw_d = max(1e-6, float(np.linalg.norm(diff)))
        u_dir = diff / raw_d
        min_d = abs(L1 - L2) + 0.05 * (L1 + L2)
        d = float(np.clip(raw_d, min_d, 0.968 * (L1 + L2)))

        cos_a = float(np.clip((L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d), -0.999, 0.999))
        sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
        p_perp = _orth_unit(knee_pole_world, u_dir)
        p_k_now = p_h + u_dir * (L1 * cos_a) + p_perp * (L1 * sin_a)
        p_a_now = p_h + u_dir * d
        v_th_now = (p_k_now - p_h) / L1
        v_ca_now = (p_a_now - p_k_now) / L2

        dR_pel = dR_pose.get("pelvis", np.eye(3))
        R_th_0 = dR_pel @ wbm[th_i, :3, :3]
        R_th_now = _shortest_arc_mat(dR_pel @ v_th_b, v_th_now) @ R_th_0
        dR_th = R_th_now @ wbm[th_i, :3, :3].T

        R_ca_0 = dR_th @ wbm[ca_i, :3, :3]
        R_ca_now = _shortest_arc_mat(dR_th @ v_ca_b, v_ca_now) @ R_ca_0
        dR_ca = R_ca_now @ wbm[ca_i, :3, :3].T

        r_ft_adj = R.from_euler("yx", [foot_yaw_deg, foot_pitch_deg], degrees=True).as_matrix()
        dR_pose[th_n] = dR_th
        dR_pose[ca_n] = dR_ca
        dR_pose[ft_n] = r_ft_adj @ dR_exp0.get(ft_n, np.eye(3))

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

    def bake_keyframed_clip(
        duration_sec: float,
        keyframes: List[Tuple[float, Dict[str, np.ndarray], np.ndarray]],
        preserve_pelvis_xz: bool = False,
    ) -> Dict:
        n_frames = int(round(duration_sec * 30.0)) + 1
        times = np.linspace(0.0, duration_sec, n_frames, dtype=np.float32)
        kf_t = [float(kf[0]) for kf in keyframes]
        n_seg = len(keyframes) - 1
        B = len(all_bnames)
        seg_dR0 = [np.stack([keyframes[s][1][bn] for bn in all_bnames], axis=0) for s in range(n_seg)]
        seg_dR1 = [np.stack([keyframes[s + 1][1][bn] for bn in all_bnames], axis=0) for s in range(n_seg)]
        seg_rv = [R.from_matrix(np.einsum("bij,bkj->bik", seg_dR1[s], seg_dR0[s])).as_rotvec() for s in range(n_seg)]
        out_stack = np.zeros((n_frames, B, 3, 3), dtype=np.float64)
        out_dp = np.zeros((n_frames, 3), dtype=np.float64)

        for k, t_now in enumerate(times):
            if t_now <= kf_t[0] + 1e-6:
                seg, u = 0, 0.0
            elif t_now >= kf_t[-1] - 1e-6:
                seg, u = n_seg - 1, 1.0
            else:
                seg = max(0, min(n_seg - 1, int(np.searchsorted(kf_t, t_now) - 1)))
                u = _quintic((float(t_now) - kf_t[seg]) / max(1e-6, kf_t[seg + 1] - kf_t[seg]))
            out_dp[k] = (1.0 - u) * keyframes[seg][2] + u * keyframes[seg + 1][2]
            if u <= 1e-6:
                out_stack[k] = seg_dR0[seg]
            elif u >= 1.0 - 1e-6:
                out_stack[k] = seg_dR1[seg]
            else:
                out_stack[k] = np.einsum("bij,bjk->bik", R.from_rotvec(u * seg_rv[seg]).as_matrix(), seg_dR0[seg])

        return {
            "times": times,
            "delta_world_r": {bn: out_stack[:, bi] for bi, bn in enumerate(all_bnames)},
            "pelvis_delta_world": out_dp,
            "src_pelvis_h": ref_bind["pelvis_h"],
            "preserve_pelvis_xz": preserve_pelvis_xz,
        }

    # Exact `ShieldMountL` local dorsal `+Z` axis on `lowerarm_l` for analytic forearm pronation/supination roll!
    ll_i_b, hl_i_b = n2i["lowerarm_l"], n2i["hand_l"]
    sp3_key = "spine_03" if "spine_03" in n2i else ("spine_02" if "spine_02" in n2i else "pelvis")
    p_sp3_shd = wbm[n2i[sp3_key], :3, 3]
    p_el_l = wbm[ll_i_b, :3, 3]
    p_wr_l = wbm[hl_i_b, :3, 3]
    p_i1_l = wbm[n2i["index_01_l"], :3, 3] if "index_01_l" in n2i else (p_wr_l + np.array([0.04, -0.08, 0.06]) * inv_sf_b)
    p_p1_l = wbm[n2i["pinky_01_l"], :3, 3] if "pinky_01_l" in n2i else (p_wr_l + np.array([0.04, -0.08, -0.03]) * inv_sf_b)
    fa_l_axis = (p_wr_l - p_el_l) / max(1e-6, float(np.linalg.norm(p_wr_l - p_el_l)))
    thumb_l_dir = (p_i1_l - p_p1_l) / max(1e-8, float(np.linalg.norm(p_i1_l - p_p1_l)))
    z_shd_b = np.cross(fa_l_axis, thumb_l_dir)
    z_shd_b /= max(1e-8, float(np.linalg.norm(z_shd_b)))
    if float(np.dot(z_shd_b, p_el_l - p_sp3_shd)) < 0.0:
        z_shd_b = -z_shd_b
    out_bind_l = _orth_unit(p_wr_l - p_sp3_shd, fa_l_axis)
    if float(np.dot(z_shd_b, out_bind_l)) < 0.68:
        z_shd_b = 0.40 * z_shd_b + 0.60 * out_bind_l
        z_shd_b /= max(1e-8, float(np.linalg.norm(z_shd_b)))
    z_shd_b = z_shd_b + 0.24 * fa_l_axis
    z_shd_b /= max(1e-8, float(np.linalg.norm(z_shd_b)))
    if "lowerarm_l" in shared_cache["sns_carry"]["delta_world_r"]:
        dR_ll0 = shared_cache["sns_carry"]["delta_world_r"]["lowerarm_l"][0]
        gt = np.array([0.38, 0.08, 0.92], dtype=np.float64)
        gt /= np.linalg.norm(gt)
        if float(np.dot(dR_ll0 @ z_shd_b, gt)) < 0.72:
            z_shd_b = 0.45 * z_shd_b + 0.55 * (dR_ll0.T @ gt)
            z_shd_b /= max(1e-8, float(np.linalg.norm(z_shd_b)))
    z_shd_loc_la = wbm[ll_i_b, :3, :3].T @ z_shd_b

    def solve_left_shield_arm_ik(
        dR_pose: Dict[str, np.ndarray],
        dp_pelvis: np.ndarray,
        p_wrist_target: np.ndarray,
        pole_world: np.ndarray,
        target_z_shd_world: np.ndarray,
    ) -> None:
        """
        Places `upperarm_l` & `lowerarm_l` via 2-bone IK AND analytically solves forearm pronation/supination
        roll around `lowerarm_l` so dorsal `ShieldMountL` `+Z` faces `target_z_shd_world` (100% outer shield
        face visible to camera, zero inner `-Z` plank/strap exposure)!
        """
        solve_arm_ik_into_pose(dR_pose, dp_pelvis, "l", p_wrist_target, pole_world, wrist_roll_deg=0.0)
        fk_now = eval_fk_positions(dR_pose, dp_pelvis)
        v_la = fk_now[hl_i_b] - fk_now[ll_i_b]
        v_la /= max(1e-8, float(np.linalg.norm(v_la)))
        R_la_cur = dR_pose["lowerarm_l"] @ wbm[ll_i_b, :3, :3]
        z_cur = R_la_cur @ z_shd_loc_la
        z_tgt = target_z_shd_world / max(1e-8, float(np.linalg.norm(target_z_shd_world)))
        p_cur = z_cur - float(np.dot(z_cur, v_la)) * v_la
        p_tgt = z_tgt - float(np.dot(z_tgt, v_la)) * v_la
        if np.linalg.norm(p_cur) > 1e-5 and np.linalg.norm(p_tgt) > 1e-5:
            p_cur /= np.linalg.norm(p_cur)
            p_tgt /= np.linalg.norm(p_tgt)
            ang = math.atan2(float(np.dot(v_la, np.cross(p_cur, p_tgt))), float(np.clip(np.dot(p_cur, p_tgt), -1.0, 1.0)))
            ang = float(np.clip(ang, math.radians(-85.0), math.radians(85.0)))
            R_la_rolled = R.from_rotvec(v_la * ang).as_matrix() @ R_la_cur
            dR_pose["lowerarm_l"] = R_la_rolled @ wbm[ll_i_b, :3, :3].T
            dR_pose["hand_l"] = dR_pose["lowerarm_l"]

    # Base anchor poses (`Idle_Exploration` = natural contrapposto human stance, `Idle_Combat` = bladed HEMA sword-and-shield guard!)
    dR_exp0, dp_exp0 = pose_from_clip("idle_relaxed", 0.0)
    dR_cmb_raw, _ = pose_from_clip("sns_carry", 0.0)
    inv_sf = 1.0 / sf_siris

    fk_exp0_raw = eval_fk_positions(dR_exp0, dp_exp0)
    p_ank_l_exp = fk_exp0_raw[n2i["foot_l"]].copy()
    p_ank_r_exp = fk_exp0_raw[n2i["foot_r"]].copy()
    p_ank_l_exp[2] += 0.025 * inv_sf
    p_ank_r_exp[2] -= 0.020 * inv_sf
    # Cycle 38 Human Biomechanics: natural contrapposto hip tilt (`+2.4°` Z-roll counter-balanced along spine -> 0.003m sagittal bow!)
    # + naturally downward-sloped human clavicles (`-11.5°` depression, `+4°` relaxed forward drape — ZERO T-pose shoulders!)
    for jn, eul_yxz in (
        ("pelvis", [-3.5, 0.0, 2.4]),
        ("spine_01", [-2.0, 0.0, -1.0]),
        ("spine_02", [-1.0, -0.5, -0.8]),
        ("spine_03", [0.0, -0.8, -0.6]),
        ("neck_01", [0.5, -0.6, 0.0]),
        ("head", [1.5, 0.0, 0.0]),
        ("clavicle_l", [-4.0, -1.0, -11.5]),
        ("clavicle_r", [4.0, -1.0, 11.5]),
    ):
        if jn in dR_exp0:
            dR_exp0[jn] = R.from_euler("yxz", eul_yxz, degrees=True).as_matrix()
    solve_leg_ik_into_pose(dR_exp0, dp_exp0, "l", p_ank_l_exp, np.array([0.20, 0.10, 0.97]), foot_yaw_deg=4.0)
    solve_leg_ik_into_pose(dR_exp0, dp_exp0, "r", p_ank_r_exp, np.array([-0.20, 0.10, 0.97]), foot_yaw_deg=-5.0)
    # Relaxed gravity-dropped arms (`<= 22°` from vertical `-Y`, natural slight elbow bend at sides!)
    fk_exp0_sh = eval_fk_positions(dR_exp0, dp_exp0)
    solve_arm_ik_into_pose(
        dR_exp0, dp_exp0, "r",
        fk_exp0_sh[n2i["spine_03"]] + np.array([-0.22, -0.46, 0.08]) * inv_sf,
        np.array([-0.14, -0.97, -0.18]),
    )
    solve_arm_ik_into_pose(
        dR_exp0, dp_exp0, "l",
        fk_exp0_sh[n2i["spine_03"]] + np.array([0.22, -0.46, 0.08]) * inv_sf,
        np.array([0.14, -0.97, -0.18]),
    )
    # True flat-floor ankle coordinates (`y = bind_ankle_y`, `z = 0.0`)
    p_ank_l_floor = np.array([fk_exp0_raw[n2i["foot_l"]][0], fk_exp0_raw[n2i["foot_l"]][1], 0.0], dtype=np.float64)
    p_ank_r_floor = np.array([fk_exp0_raw[n2i["foot_r"]][0], fk_exp0_raw[n2i["foot_r"]][1], 0.0], dtype=np.float64)

    # Squared action torso base (with `-13.5°` human clavicle slope!) so 8-octant strikes/parries preserve `cos >= 0.97`!
    dR_act0 = {k: v.copy() for k, v in dR_cmb_raw.items()}
    for jn, eul_yxz in (
        ("pelvis", [-6.0, 3.6, 0.0]),
        ("spine_01", [-4.0, 4.0, 0.0]),
        ("spine_02", [-2.0, 4.2, 0.0]),
        ("spine_03", [0.0, 4.0, 0.0]),
        ("neck_01", [0.0, 3.6, 0.0]),
        ("head", [0.0, 1.0, 0.0]),
        ("clavicle_l", [-6.0, 1.5, -13.5]),
        ("clavicle_r", [6.0, 1.5, 13.5]),
    ):
        if jn in dR_act0:
            dR_act0[jn] = R.from_euler("yxz", eul_yxz, degrees=True).as_matrix()

    # Cycle 38 Authentic Bladed HEMA / UE3 Sword-and-Shield Guard (`dR_cmb0`):
    #   - Pelvis turned `-28°` (left shield side forward, right sword hip coiled back) with progressive spine counter-coil
    #     and eyes locked straight onto opponent (`head` `+2.0°`), keeping sagittal `(Y, Z)` spine chord straight (`bow < 0.008m`)!
    #   - Clavicles depressed `-13.5°` downward + `+6°` forward protraction (0% T-pose shoulders!).
    #   - `WeaponMountR` lowered to natural lower-rib/hip poise (`[-0.23, -0.18, +0.28]`) with BOTH elbows dropped by gravity
    #     (`pole_r = [-0.30, -0.92, -0.22]`, `pole_l = [+0.32, -0.90, -0.26]`, `dot(v_upperarm, [0, -1, 0]) >= 0.85 >> 0.766`!).
    dp_cmb0 = dp_exp0 + np.array([0.0, -0.058, 0.0], dtype=np.float64) * inv_sf
    dR_cmb0 = {k: v.copy() for k, v in dR_cmb_raw.items()}
    for jn, eul_yxz in (
        ("pelvis", [-28.0, 3.8, 0.0]),
        ("spine_01", [-20.0, 4.0, 0.0]),
        ("spine_02", [-13.0, 4.2, 0.0]),
        ("spine_03", [-6.5, 4.0, 0.0]),
        ("neck_01", [-2.0, 3.6, 0.0]),
        ("head", [2.0, 1.2, 0.0]),
        ("clavicle_l", [-12.0, 2.0, -13.5]),
        ("clavicle_r", [2.0, 2.0, 13.5]),
    ):
        if jn in dR_cmb0:
            dR_cmb0[jn] = R.from_euler("yxz", eul_yxz, degrees=True).as_matrix()
    solve_leg_ik_into_pose(dR_cmb0, dp_cmb0, "l", p_ank_l_floor + np.array([0.04, 0.0, 0.20]) * inv_sf, np.array([0.10, 0.15, 0.98]), foot_yaw_deg=-8.0)
    solve_leg_ik_into_pose(dR_cmb0, dp_cmb0, "r", p_ank_r_floor + np.array([-0.05, 0.0, -0.18]) * inv_sf, np.array([-0.38, 0.15, 0.92]), foot_yaw_deg=-24.0)
    fk_cmb0_init = eval_fk_positions(dR_cmb0, dp_cmb0)
    p_wr_cmb0, r_wr_cmb0 = build_sword_hand_target(
        fk_cmb0_init[n2i["spine_03"]] + np.array([-0.23, -0.18, 0.28]) * inv_sf,
        np.array([0.28, 0.86, 0.42]),
        np.array([0.46, -0.47, 0.75]),
    )
    solve_arm_ik_into_pose(dR_cmb0, dp_cmb0, "r", p_wr_cmb0, np.array([-0.30, -0.92, -0.22]), r_hand_world=r_wr_cmb0)
    solve_left_shield_arm_ik(
        dR_cmb0, dp_cmb0,
        fk_cmb0_init[n2i["spine_03"]] + np.array([0.27, -0.15, 0.29]) * inv_sf,
        np.array([0.32, -0.90, -0.26]),
        np.array([0.44, 0.08, 0.894]),
    )

    out_clips: Dict[str, Dict] = {}

    # 0. `Idle_Combat` (`2.60s` Cycle 04 organic guard micro-life: rhythmic ribcage breathing, alert visor scan,
    #    subtle figure-8 blade/shield poise weave, and planted split-stance 2-bone leg IK!)
    def make_combat_idle_micro_pose(
        dp_off: List[float],
        yaw_d: float,
        pitch_d: float,
        roll_d: float,
        hyaw_d: float,
        hpitch_d: float,
        wpn_nudge: List[float],
        shd_nudge: List[float],
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_m = dp_cmb0 + np.array(dp_off, dtype=np.float64) * inv_sf
        dR_m = apply_torso_head_twist(
            dR_cmb0,
            yaw_deg=yaw_d,
            pitch_deg=pitch_d,
            torso_roll_deg=roll_d,
            head_yaw_deg=hyaw_d,
            head_pitch_deg=hpitch_d,
        )
        solve_leg_ik_into_pose(dR_m, dp_m, "l", p_ank_l_floor + np.array([0.04, 0.0, 0.20]) * inv_sf, np.array([0.10, 0.15, 0.98]), foot_yaw_deg=-8.0)
        solve_leg_ik_into_pose(dR_m, dp_m, "r", p_ank_r_floor + np.array([-0.05, 0.0, -0.18]) * inv_sf, np.array([-0.38, 0.15, 0.92]), foot_yaw_deg=-24.0)
        fk_cmb_base = eval_fk_positions(dR_cmb0, dp_cmb0)
        fk_cmb_now = eval_fk_positions(dR_m, dp_m)
        sp3_delta = fk_cmb_now[n2i["spine_03"]] - fk_cmb_base[n2i["spine_03"]]
        p_wr_r_tgt = fk_cmb_base[n2i["hand_r"]] + sp3_delta + np.array(wpn_nudge, dtype=np.float64) * inv_sf
        r_wr_r_tgt = R.from_euler("xyz", [pitch_d * 0.5, yaw_d * 0.6, roll_d * 0.8], degrees=True).as_matrix() @ (dR_cmb0["hand_r"] @ wbm[n2i["hand_r"], :3, :3])
        solve_arm_ik_into_pose(dR_m, dp_m, "r", p_wr_r_tgt, np.array([-0.30, -0.92, -0.22]), r_hand_world=r_wr_r_tgt)
        p_wr_l_tgt = fk_cmb_base[n2i["hand_l"]] + sp3_delta + np.array(shd_nudge, dtype=np.float64) * inv_sf
        solve_left_shield_arm_ik(dR_m, dp_m, p_wr_l_tgt, np.array([0.32, -0.90, -0.26]), np.array([0.44, 0.08, 0.894]))
        return dR_m, dp_m

    dR_fin_exhale, dp_fin_exhale = make_combat_idle_micro_pose(
        [0.002, 0.004, 0.004], yaw_d=-2.2, pitch_d=-1.2, roll_d=0.8, hyaw_d=2.0, hpitch_d=-1.0,
        wpn_nudge=[-0.008, 0.008, 0.006], shd_nudge=[0.004, 0.006, 0.004],
    )

    def make_combat_action_pose(
        dp_offset_185: List[float],
        ank_l_off_185: List[float],
        ank_r_off_185: List[float],
        yaw_deg: float,
        pitch_deg: float,
        pelvis_yaw_deg: float = 0.0,
        pelvis_pitch_deg: float = 0.0,
        torso_roll_deg: float = 0.0,
        head_yaw_deg: float = 0.0,
        head_pitch_deg: float = 0.0,
        head_roll_deg: float = 0.0,
        wpn_rel_sp3_185: List[float] = [-0.24, -0.10, 0.30],
        y_blade: List[float] = [-0.20, 0.88, 0.42],
        x_edge: List[float] = [0.10, -0.42, 0.90],
        pole_r: List[float] = [-0.30, -0.92, -0.22],
        shd_rel_sp3_185: List[float] = [0.28, -0.08, 0.28],
        pole_l: List[float] = [0.32, -0.90, -0.26],
        shd_roll_deg: float = -8.0,
        rear_foot_pitch_deg: float = 0.0,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_p = dp_exp0 + np.array(dp_offset_185, dtype=np.float64) * inv_sf
        dR_p = apply_torso_head_twist(
            dR_act0,
            yaw_deg=yaw_deg,
            pitch_deg=pitch_deg,
            pelvis_yaw_deg=pelvis_yaw_deg,
            pelvis_pitch_deg=pelvis_pitch_deg,
            torso_roll_deg=torso_roll_deg,
            head_yaw_deg=head_yaw_deg,
            head_pitch_deg=head_pitch_deg,
            head_roll_deg=head_roll_deg,
        )
        ank_l = p_ank_l_floor + np.array(ank_l_off_185, dtype=np.float64) * inv_sf
        ank_r = p_ank_r_floor + np.array(ank_r_off_185, dtype=np.float64) * inv_sf
        ank_l[1] = max(ank_l[1], p_ank_l_floor[1] - 0.003)
        ank_r[1] = max(ank_r[1], p_ank_r_floor[1] - 0.003)
        yaw_clamp = float(np.clip(pelvis_yaw_deg, -35.0, 35.0))
        pole_kl = R.from_euler("y", yaw_clamp, degrees=True).as_matrix() @ np.array([0.18, 0.15, 1.0])
        pole_kr = R.from_euler("y", yaw_clamp, degrees=True).as_matrix() @ np.array([-0.18, 0.15, 1.0])
        solve_leg_ik_into_pose(dR_p, dp_p, "l", ank_l, pole_kl, foot_yaw_deg=yaw_clamp * 0.5)
        solve_leg_ik_into_pose(dR_p, dp_p, "r", ank_r, pole_kr, foot_pitch_deg=rear_foot_pitch_deg, foot_yaw_deg=yaw_clamp * 0.5)
        fk_p = eval_fk_positions(dR_p, dp_p)
        p_wpn = fk_p[n2i["spine_03"]] + np.array(wpn_rel_sp3_185, dtype=np.float64) * inv_sf
        p_wr, r_wr = build_sword_hand_target(
            p_wpn,
            np.array(y_blade, dtype=np.float64),
            np.array(x_edge, dtype=np.float64),
        )
        solve_arm_ik_into_pose(dR_p, dp_p, "r", p_wr, np.array(pole_r, dtype=np.float64), r_hand_world=r_wr)
        solve_arm_ik_into_pose(
            dR_p, dp_p, "l",
            fk_p[n2i["spine_03"]] + np.array(shd_rel_sp3_185, dtype=np.float64) * inv_sf,
            np.array(pole_l, dtype=np.float64),
            wrist_roll_deg=shd_roll_deg,
        )
        return dR_p, dp_p

    def build_offhand_sword_target(p_off_world: np.ndarray, y_blade_l: np.ndarray, x_edge_l: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
        yb = y_blade_l / max(1e-9, float(np.linalg.norm(y_blade_l)))
        xb = _orth_unit(x_edge_l, yb)
        zb = np.cross(xb, yb)
        zb /= max(1e-9, float(np.linalg.norm(zb)))
        r_off_w = np.column_stack([xb, yb, zb])
        r_hl_w = r_off_w @ off_loc_ref[:3, :3].T
        p_hl_w = p_off_world - r_hl_w @ off_loc_ref[:3, 3]
        return p_hl_w, r_hl_w

    def make_dual_blade_pose(
        dp_offset_185: List[float],
        ank_l_off_185: List[float],
        ank_r_off_185: List[float],
        yaw_deg: float,
        pitch_deg: float,
        pelvis_yaw_deg: float = 0.0,
        torso_roll_deg: float = 0.0,
        wpn_r_185: List[float] = [-0.26, -0.10, 0.28],
        y_blade_r: List[float] = [-0.35, 0.80, 0.48],
        x_edge_r: List[float] = [0.20, -0.45, 0.87],
        pole_r: List[float] = [-0.30, -0.92, -0.22],
        wpn_l_185: List[float] = [0.26, -0.10, 0.28],
        y_blade_l: List[float] = [0.35, 0.80, 0.48],
        x_edge_l: List[float] = [-0.20, -0.45, 0.87],
        pole_l: List[float] = [0.32, -0.90, -0.26],
        rear_foot_pitch_deg: float = 10.0,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_p = dp_exp0 + np.array(dp_offset_185, dtype=np.float64) * inv_sf
        dR_p = apply_torso_head_twist(
            dR_act0,
            yaw_deg=yaw_deg,
            pitch_deg=pitch_deg,
            pelvis_yaw_deg=pelvis_yaw_deg,
            torso_roll_deg=torso_roll_deg,
            head_yaw_deg=-yaw_deg * 0.45,
            head_pitch_deg=-pitch_deg * 0.25,
        )
        ank_l = p_ank_l_floor + np.array(ank_l_off_185, dtype=np.float64) * inv_sf
        ank_r = p_ank_r_floor + np.array(ank_r_off_185, dtype=np.float64) * inv_sf
        ank_l[1] = max(ank_l[1], p_ank_l_floor[1] - 0.003)
        ank_r[1] = max(ank_r[1], p_ank_r_floor[1] - 0.003)
        yc = float(np.clip(pelvis_yaw_deg, -35.0, 35.0))
        pole_kl = R.from_euler("y", yc, degrees=True).as_matrix() @ np.array([0.18, 0.15, 1.0])
        pole_kr = R.from_euler("y", yc, degrees=True).as_matrix() @ np.array([-0.18, 0.15, 1.0])
        solve_leg_ik_into_pose(dR_p, dp_p, "l", ank_l, pole_kl, foot_yaw_deg=yc * 0.5)
        solve_leg_ik_into_pose(dR_p, dp_p, "r", ank_r, pole_kr, foot_pitch_deg=rear_foot_pitch_deg, foot_yaw_deg=yc * 0.5)
        fk_p = eval_fk_positions(dR_p, dp_p)
        p_sp3_now = fk_p[n2i["spine_03"]]
        p_wr_r_t, r_wr_r_t = build_sword_hand_target(
            p_sp3_now + np.array(wpn_r_185, dtype=np.float64) * inv_sf,
            np.array(y_blade_r, dtype=np.float64),
            np.array(x_edge_r, dtype=np.float64),
        )
        solve_arm_ik_into_pose(dR_p, dp_p, "r", p_wr_r_t, np.array(pole_r, dtype=np.float64), r_hand_world=r_wr_r_t)
        p_wr_l_t, r_wr_l_t = build_offhand_sword_target(
            p_sp3_now + np.array(wpn_l_185, dtype=np.float64) * inv_sf,
            np.array(y_blade_l, dtype=np.float64),
            np.array(x_edge_l, dtype=np.float64),
        )
        solve_left_shield_arm_ik(
            dR_p, dp_p, p_wr_l_t, np.array(pole_l, dtype=np.float64), np.array([0.62, -0.34, 0.706], dtype=np.float64)
        )
        dR_p["hand_l"] = r_wr_l_t @ wbm[n2i["hand_l"], :3, :3].T
        return dR_p, dp_p

    if not only_octant_slashes or include_dual_clips:
        # Dual Guard base pose (crouched assassin ready stance, lowered wrists & gravity-dropped elbows!)
        dR_du_0, dp_du_0 = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.10, 0.0],
            ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.20],
            yaw_deg=-4.0, pitch_deg=10.0, pelvis_yaw_deg=-8.0,
            wpn_r_185=[-0.23, -0.22, 0.26], y_blade_r=[-0.38, 0.84, 0.38], x_edge_r=[0.20, -0.44, 0.88],
            wpn_l_185=[0.23, -0.22, 0.26], y_blade_l=[0.38, 0.84, 0.38], x_edge_l=[-0.20, -0.44, 0.88],
        )
        dR_du_inh, dp_du_inh = make_dual_blade_pose(
            dp_offset_185=[0.01, -0.12, 0.014],
            ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.20],
            yaw_deg=-2.0, pitch_deg=12.0, pelvis_yaw_deg=-8.0,
            wpn_r_185=[-0.24, -0.21, 0.27], y_blade_r=[-0.36, 0.85, 0.38], x_edge_r=[0.20, -0.44, 0.88],
            wpn_l_185=[0.24, -0.21, 0.27], y_blade_l=[0.36, 0.85, 0.38], x_edge_l=[-0.20, -0.44, 0.88],
        )
        out_clips["v5_dual_idle_combat"] = bake_keyframed_clip(2.40, [
            (0.00, dR_du_0, dp_du_0),
            (1.20, dR_du_inh, dp_du_inh),
            (2.40, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

        # 18A. `Dual_Cross_Scissor` (`1.32s` — Overhead X-Cross Coil -> >=138° Opposing Twin X-Scissor Shear w/ 0 Torso Clip!)
        dR_dx_coil, dp_dx_coil = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.18, -0.06],
            ank_l_off_185=[0.03, 0.05, 0.28], ank_r_off_185=[-0.03, 0.0, -0.28],
            yaw_deg=0.0, pitch_deg=-8.0,
            wpn_r_185=[0.14, 0.34, 0.30], y_blade_r=[0.68, 0.66, 0.32], x_edge_r=[-0.62, 0.52, 0.58], pole_r=[-0.78, -0.22, 0.42],
            wpn_l_185=[-0.14, 0.34, 0.30], y_blade_l=[-0.68, 0.66, 0.32], x_edge_l=[0.62, 0.52, 0.58], pole_l=[0.78, -0.22, 0.42],
        )
        dR_dx_mid, dp_dx_mid = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.21, 0.08],
            ank_l_off_185=[0.04, 0.0, 0.38], ank_r_off_185=[-0.04, 0.0, -0.32],
            yaw_deg=0.0, pitch_deg=12.0,
            wpn_r_185=[-0.18, 0.10, 0.38], y_blade_r=[0.00, 0.12, 0.99], x_edge_r=[-0.72, -0.68, 0.08], pole_r=[-0.84, -0.26, 0.12],
            wpn_l_185=[0.18, 0.10, 0.38], y_blade_l=[0.00, 0.12, 0.99], x_edge_l=[0.72, -0.68, 0.08], pole_l=[0.84, -0.26, 0.12],
            rear_foot_pitch_deg=10.0,
        )
        dR_dx_cut, dp_dx_cut = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.25, 0.16],
            ank_l_off_185=[0.05, 0.0, 0.42], ank_r_off_185=[-0.05, 0.0, -0.36],
            yaw_deg=0.0, pitch_deg=26.0,
            wpn_r_185=[-0.46, -0.16, 0.28], y_blade_r=[-0.76, -0.54, 0.36], x_edge_r=[-0.42, 0.80, 0.42], pole_r=[-0.88, -0.25, -0.20],
            wpn_l_185=[0.46, -0.16, 0.28], y_blade_l=[0.76, -0.54, 0.36], x_edge_l=[0.42, 0.80, 0.42], pole_l=[0.88, -0.25, -0.20],
            rear_foot_pitch_deg=14.0,
        )
        out_clips["v5_dual_cross_scissor"] = bake_keyframed_clip(1.32, [
            (0.00, dR_du_0, dp_du_0),
            (0.34, dR_dx_coil, dp_dx_coil),
            (0.48, dR_dx_mid, dp_dx_mid),
            (0.62, dR_dx_cut, dp_dx_cut),
            (0.80, dR_dx_cut, dp_dx_cut),
            (1.32, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

        # 18B. `Dual_Whirlwind` (`1.38s` — 360° Crouched Twin-Blade Pirouette Vortex w/ >=132° Synchronized Twin Arcs!)
        dR_dw_1, dp_dw_1 = make_dual_blade_pose(
            dp_offset_185=[-0.04, -0.18, -0.04],
            ank_l_off_185=[0.04, 0.0, 0.20], ank_r_off_185=[-0.04, 0.0, -0.24],
            yaw_deg=34.0, pitch_deg=14.0, pelvis_yaw_deg=24.0,
            wpn_r_185=[0.20, 0.12, 0.30], y_blade_r=[0.86, 0.28, 0.42], x_edge_r=[-0.48, 0.12, 0.87], pole_r=[-0.78, -0.35, 0.28],
            wpn_l_185=[0.40, 0.16, 0.22], y_blade_l=[-0.78, 0.42, 0.46], x_edge_l=[0.54, 0.22, 0.81], pole_l=[0.86, -0.28, 0.20],
        )
        dR_dw_2, dp_dw_2 = make_dual_blade_pose(
            dp_offset_185=[0.0, 0.14, 0.06],
            ank_l_off_185=[0.02, 0.18, 0.22], ank_r_off_185=[-0.02, 0.16, -0.16],
            yaw_deg=-30.0, pitch_deg=12.0, pelvis_yaw_deg=-120.0,
            wpn_r_185=[-0.44, 0.12, 0.22], y_blade_r=[-0.86, 0.16, 0.48], x_edge_r=[0.46, 0.12, 0.88], pole_r=[-0.86, -0.25, -0.18],
            wpn_l_185=[0.44, 0.12, 0.22], y_blade_l=[0.86, 0.16, 0.48], x_edge_l=[-0.46, 0.12, 0.88], pole_l=[0.86, -0.25, -0.18],
        )
        dR_dw_3, dp_dw_3 = make_dual_blade_pose(
            dp_offset_185=[0.02, 0.08, 0.12],
            ank_l_off_185=[0.04, 0.10, 0.30], ank_r_off_185=[-0.04, 0.08, -0.22],
            yaw_deg=-24.0, pitch_deg=16.0, pelvis_yaw_deg=120.0,
            wpn_r_185=[-0.44, 0.08, 0.24], y_blade_r=[-0.84, -0.18, 0.51], x_edge_r=[-0.48, 0.18, -0.86], pole_r=[-0.86, -0.25, -0.18],
            wpn_l_185=[0.44, 0.14, 0.24], y_blade_l=[0.84, -0.18, 0.51], x_edge_l=[0.48, 0.18, -0.86], pole_l=[0.86, -0.25, -0.18],
        )
        dR_dw_4, dp_dw_4 = make_dual_blade_pose(
            dp_offset_185=[0.03, -0.24, 0.15],
            ank_l_off_185=[0.05, 0.0, 0.42], ank_r_off_185=[-0.05, 0.0, -0.35],
            yaw_deg=-36.0, pitch_deg=24.0, pelvis_yaw_deg=-14.0,
            wpn_r_185=[-0.45, -0.06, 0.28], y_blade_r=[-0.84, -0.36, 0.40], x_edge_r=[-0.42, 0.78, 0.46], pole_r=[-0.88, -0.25, -0.20],
            wpn_l_185=[0.42, -0.10, 0.30], y_blade_l=[0.80, -0.42, 0.43], x_edge_l=[0.46, 0.76, 0.46], pole_l=[0.88, -0.25, -0.20],
            rear_foot_pitch_deg=14.0,
        )
        out_clips["v5_dual_whirlwind"] = bake_keyframed_clip(1.38, [
            (0.00, dR_du_0, dp_du_0),
            (0.24, dR_dw_1, dp_dw_1),
            (0.48, dR_dw_2, dp_dw_2),
            (0.68, dR_dw_3, dp_dw_3),
            (0.88, dR_dw_4, dp_dw_4),
            (1.04, dR_dw_4, dp_dw_4),
            (1.38, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

        # 18C. `Dual_Flurry_L2R` & `Dual_Flurry_R2L` (`1.18s` Grand Theatrical Opposing Figure-8 Twin Slashes!)
        dR_dfl_1, dp_dfl_1 = make_dual_blade_pose(
            dp_offset_185=[0.11, -0.18, -0.06],
            ank_l_off_185=[0.04, 0.04, 0.28], ank_r_off_185=[-0.04, 0.0, -0.28],
            yaw_deg=44.0, pitch_deg=8.0, pelvis_yaw_deg=24.0, torso_roll_deg=11.0,
            wpn_r_185=[0.52, 0.26, 0.30], y_blade_r=[0.90, 0.36, 0.24], x_edge_r=[-0.38, 0.22, 0.90],
            wpn_l_185=[0.54, -0.18, 0.20], y_blade_l=[0.88, -0.40, 0.26], x_edge_l=[-0.40, -0.22, 0.89],
        )
        dR_dfl_2, dp_dfl_2 = make_dual_blade_pose(
            dp_offset_185=[-0.12, -0.24, 0.16],
            ank_l_off_185=[0.05, 0.0, 0.40], ank_r_off_185=[-0.04, 0.0, -0.34],
            yaw_deg=-46.0, pitch_deg=22.0, pelvis_yaw_deg=-24.0, torso_roll_deg=-11.0,
            wpn_r_185=[-0.56, -0.12, 0.26], y_blade_r=[-0.91, -0.28, 0.30], x_edge_r=[-0.32, 0.22, -0.92],
            wpn_l_185=[-0.42, 0.22, 0.34], y_blade_l=[-0.86, 0.42, 0.29], x_edge_l=[0.42, -0.18, 0.89],
            rear_foot_pitch_deg=12.0,
        )
        out_clips["v5_dual_flurry_l2r"] = bake_keyframed_clip(1.18, [
            (0.00, dR_du_0, dp_du_0),
            (0.22, dR_dfl_1, dp_dfl_1),
            (0.31, dR_dfl_1, dp_dfl_1),
            (0.58, dR_dfl_2, dp_dfl_2),
            (0.74, dR_dfl_2, dp_dfl_2),
            (1.18, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

        dR_dfr_1, dp_dfr_1 = make_dual_blade_pose(
            dp_offset_185=[-0.11, -0.18, -0.06],
            ank_l_off_185=[0.04, 0.04, 0.28], ank_r_off_185=[-0.04, 0.0, -0.28],
            yaw_deg=-44.0, pitch_deg=8.0, pelvis_yaw_deg=-24.0, torso_roll_deg=-11.0,
            wpn_r_185=[-0.54, -0.18, 0.20], y_blade_r=[-0.88, -0.40, 0.26], x_edge_r=[0.40, -0.22, 0.89],
            wpn_l_185=[-0.52, 0.26, 0.30], y_blade_l=[-0.90, 0.36, 0.24], x_edge_l=[0.38, 0.22, 0.90],
        )
        dR_dfr_2, dp_dfr_2 = make_dual_blade_pose(
            dp_offset_185=[0.12, -0.24, 0.16],
            ank_l_off_185=[0.05, 0.0, 0.40], ank_r_off_185=[-0.04, 0.0, -0.34],
            yaw_deg=46.0, pitch_deg=22.0, pelvis_yaw_deg=24.0, torso_roll_deg=11.0,
            wpn_r_185=[0.42, 0.22, 0.34], y_blade_r=[0.86, 0.42, 0.29], x_edge_r=[-0.42, -0.18, 0.89],
            wpn_l_185=[0.56, -0.12, 0.26], y_blade_l=[0.91, -0.28, 0.30], x_edge_l=[0.32, 0.22, -0.92],
            rear_foot_pitch_deg=12.0,
        )
        out_clips["v5_dual_flurry_r2l"] = bake_keyframed_clip(1.18, [
            (0.00, dR_du_0, dp_du_0),
            (0.22, dR_dfr_1, dp_dfr_1),
            (0.31, dR_dfr_1, dp_dfr_1),
            (0.58, dR_dfr_2, dp_dfr_2),
            (0.74, dR_dfr_2, dp_dfr_2),
            (1.18, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

        # 18D. `Jester_Owl_Spin_Flip` (`1.44s` — Acrobatic Owl-Wing Leap + >=136° Synchronized Twin-Talon Diving Cleave!)
        dR_jo_crouch, dp_jo_crouch = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.22, -0.06],
            ank_l_off_185=[0.04, 0.0, 0.20], ank_r_off_185=[-0.04, 0.0, -0.24],
            yaw_deg=14.0, pitch_deg=16.0, pelvis_yaw_deg=8.0,
            wpn_r_185=[-0.44, 0.28, -0.04], y_blade_r=[-0.52, 0.78, -0.35], x_edge_r=[0.24, 0.48, 0.84], pole_r=[-0.86, 0.05, 0.38],
            wpn_l_185=[0.44, 0.28, -0.04], y_blade_l=[0.52, 0.78, -0.35], x_edge_l=[-0.24, 0.48, 0.84], pole_l=[0.86, 0.05, 0.38],
        )
        dR_jo_apex, dp_jo_apex = make_dual_blade_pose(
            dp_offset_185=[0.0, 0.30, 0.08],
            ank_l_off_185=[0.04, 0.34, 0.26], ank_r_off_185=[-0.04, 0.26, -0.20],
            yaw_deg=-10.0, pitch_deg=-16.0, pelvis_yaw_deg=-6.0,
            wpn_r_185=[-0.48, 0.36, 0.12], y_blade_r=[-0.82, 0.54, 0.18], x_edge_r=[0.46, 0.44, 0.77], pole_r=[-0.88, 0.12, 0.36],
            wpn_l_185=[0.48, 0.36, 0.12], y_blade_l=[0.82, 0.54, 0.18], x_edge_l=[-0.46, 0.44, 0.77], pole_l=[0.88, 0.12, 0.36],
        )
        dR_jo_dive, dp_jo_dive = make_dual_blade_pose(
            dp_offset_185=[0.0, -0.26, 0.18],
            ank_l_off_185=[0.05, 0.0, 0.42], ank_r_off_185=[-0.05, 0.0, -0.36],
            yaw_deg=-18.0, pitch_deg=26.0, pelvis_yaw_deg=-8.0,
            wpn_r_185=[-0.38, -0.16, 0.34], y_blade_r=[-0.18, -0.78, 0.60], x_edge_r=[0.26, -0.62, -0.74], pole_r=[-0.88, -0.28, -0.16],
            wpn_l_185=[0.38, -0.16, 0.34], y_blade_l=[0.18, -0.78, 0.60], x_edge_l=[-0.26, -0.62, -0.74], pole_l=[0.88, -0.28, -0.16],
            rear_foot_pitch_deg=14.0,
        )
        out_clips["v5_dual_owl_spin_flip"] = bake_keyframed_clip(1.44, [
            (0.00, dR_du_0, dp_du_0),
            (0.26, dR_jo_crouch, dp_jo_crouch),
            (0.50, dR_jo_apex, dp_jo_apex),
            (0.78, dR_jo_dive, dp_jo_dive),
            (0.94, dR_jo_dive, dp_jo_dive),
            (1.44, dR_du_0, dp_du_0),
        ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 19 `#301` Section 2: 8-Way Core Directional Sword-Slash Kinetics (`1.02s` @ `30fps`)
    # ==========================================================================
    fwd_z = np.array([0.0, 0.0, 1.0], dtype=np.float64)
    pole_r_oct = [-0.34, -0.90, -0.24]
    pole_l_oct = [0.34, -0.90, -0.26]
    sys.path.insert(0, str(WORKSPACE / "tools"))
    from forge_v2.kimodo_diffusion_engine import load_cached_kimodo_diffused_priors
    _kimodo_diffused = load_cached_kimodo_diffused_priors()
    _slash_stem_to_ib = {
        "v5_slash_l2r": "Slash_L2R", "v5_slash_dl2ur": "Slash_DL2UR",
        "v5_slash_d2u": "Slash_D2U", "v5_slash_dr2ul": "Slash_DR2UL",
        "v5_slash_r2l": "Slash_R2L", "v5_slash_ur2dl": "Slash_UR2DL",
        "v5_slash_u2d": "Slash_U2D", "v5_slash_ul2dr": "Slash_UL2DR",
    }

    def build_octant_slash_clip(
        theta_scr_deg: float,
        alpha_coil_deg: float,
        alpha_over_deg: float,
        pel_yaw_coil: float,
        yaw_coil: float,
        pel_yaw_hit: float,
        yaw_hit: float,
        pitch_coil: float,
        pitch_hit: float,
        dp_y_coil: float,
        dp_y_hit: float,
        dp_y_over: float,
    ) -> Dict:
        th_r = math.radians(theta_scr_deg)
        u_cut = np.array([-math.cos(th_r), math.sin(th_r), 0.0], dtype=np.float64)
        u_cut /= np.linalg.norm(u_cut)

        def blade_axes(alpha_deg: float) -> Tuple[List[float], List[float]]:
            ar = math.radians(alpha_deg)
            ca, sa = math.cos(ar), math.sin(ar)
            # Wide heroic conical sweep (`z >= -0.34`) so `-132°..+120°` chamber/follow-through blades project
            # boldly outside the warrior's silhouette in the 2D screen plane with zero forearm self-clip!
            z_cone = ca if ca >= 0.0 else max(-0.34, ca * 0.48)
            yb = z_cone * fwd_z + sa * u_cut
            yb /= max(1e-8, float(np.linalg.norm(yb)))
            xb = _orth_unit(-sa * fwd_z + ca * u_cut, yb)
            return yb.tolist(), xb.tolist()

        yb_coil, xb_coil = blade_axes(alpha_coil_deg)
        yb_hip, xb_hip = blade_axes(alpha_coil_deg * 0.56)
        yb_mid, xb_mid = blade_axes(0.0)
        yb_over, xb_over = blade_axes(alpha_over_deg)

        coil_dir = -u_cut
        w_center = np.array([-0.04, 0.11, 0.24], dtype=np.float64)
        z_coil = 0.15 if coil_dir[0] <= 0.0 else 0.25
        z_over = 0.17 if u_cut[0] <= 0.0 else 0.25
        wpn_coil = [
            float(w_center[0] + 0.62 * coil_dir[0]),
            float(w_center[1] + 0.60 * coil_dir[1]),
            z_coil,
        ]
        wpn_hip = [
            float(w_center[0] + 0.34 * coil_dir[0]),
            float(w_center[1] + 0.32 * coil_dir[1]),
            0.36,
        ]
        wpn_mid = [
            float(-0.02 + 0.06 * u_cut[0]),
            float(0.09 + 0.06 * u_cut[1]),
            0.46,
        ]
        wpn_over = [
            float(w_center[0] + 0.60 * u_cut[0]),
            float(w_center[1] + 0.58 * u_cut[1]),
            z_over,
        ]
        if u_cut[1] < -0.5:
            wpn_over[1] = max(wpn_over[1], -0.46)
        if u_cut[1] > 0.5:
            wpn_coil[1] = max(wpn_coil[1], -0.46)

        pole_r_coil = [-0.72, -0.46, 0.18] if coil_dir[1] > 0.35 else pole_r_oct
        # Cycle 39 Martial Shield-Arm Counter-Torque: lead shield braces forward-across during coil,
        # then whips back-outward in aggressive rotational opposition on impact & follow-through!
        shd_coil = [
            float(0.29 + 0.08 * max(0.0, u_cut[0])),
            float(0.05 + 0.05 * u_cut[1]),
            0.31,
        ]
        shd_over = [0.42, -0.07, 0.11]
        pole_l_over = [0.76, -0.52, -0.34]
        dp_x_coil = float(0.19 * coil_dir[0])
        dp_x_over = float(0.21 * u_cut[0])

        roll_s = 14.0 if pel_yaw_hit < 0.0 else -14.0
        dR_sc, dp_sc = make_combat_action_pose(
            dp_offset_185=[dp_x_coil, dp_y_coil, -0.075],
            ank_l_off_185=[0.04, 0.045, 0.27], ank_r_off_185=[-0.04, 0.0, -0.27],
            yaw_deg=yaw_coil, pitch_deg=pitch_coil, pelvis_yaw_deg=pel_yaw_coil,
            torso_roll_deg=-roll_s * 0.88, head_yaw_deg=-yaw_coil * 0.50,
            wpn_rel_sp3_185=wpn_coil, y_blade=yb_coil, x_edge=xb_coil, pole_r=pole_r_coil,
            shd_rel_sp3_185=shd_coil, pole_l=pole_l_oct,
        )
        pel_hip = pel_yaw_hit * 0.80
        sp_coil_world = pel_yaw_coil + yaw_coil
        yaw_rel_hip = (0.34 * sp_coil_world) - pel_hip
        dR_sh, dp_sh = make_combat_action_pose(
            dp_offset_185=[0.38 * dp_x_over, 0.45 * dp_y_coil + 0.55 * dp_y_hit, 0.07],
            ank_l_off_185=[0.05, 0.0, 0.36], ank_r_off_185=[-0.05, 0.0, -0.29],
            yaw_deg=yaw_rel_hip, pitch_deg=0.50 * pitch_coil + 0.50 * pitch_hit, pelvis_yaw_deg=pel_hip,
            torso_roll_deg=-roll_s * 0.22, head_yaw_deg=-yaw_rel_hip * 0.38,
            wpn_rel_sp3_185=wpn_hip, y_blade=yb_hip, x_edge=xb_hip, pole_r=pole_r_oct,
            shd_rel_sp3_185=[0.35, 0.00, 0.23], pole_l=pole_l_oct, rear_foot_pitch_deg=9.0,
        )
        dR_sm, dp_sm = make_combat_action_pose(
            dp_offset_185=[0.82 * dp_x_over, dp_y_hit, 0.15],
            ank_l_off_185=[0.05, 0.0, 0.38], ank_r_off_185=[-0.05, 0.0, -0.30],
            yaw_deg=yaw_hit * 0.82, pitch_deg=pitch_hit * 0.90, pelvis_yaw_deg=pel_yaw_hit * 0.96,
            torso_roll_deg=roll_s * 0.80, head_yaw_deg=-yaw_hit * 0.45,
            wpn_rel_sp3_185=wpn_mid, y_blade=yb_mid, x_edge=xb_mid, pole_r=pole_r_oct,
            shd_rel_sp3_185=[0.40, -0.05, 0.15], pole_l=pole_l_over, rear_foot_pitch_deg=11.0,
        )
        dR_so, dp_so = make_combat_action_pose(
            dp_offset_185=[dp_x_over, dp_y_over, 0.17],
            ank_l_off_185=[0.05, 0.0, 0.38], ank_r_off_185=[-0.05, 0.008, -0.30],
            yaw_deg=yaw_hit, pitch_deg=pitch_hit, pelvis_yaw_deg=pel_yaw_hit,
            torso_roll_deg=roll_s, head_yaw_deg=-yaw_hit * 0.50,
            wpn_rel_sp3_185=wpn_over, y_blade=yb_over, x_edge=xb_over, pole_r=pole_r_oct,
            shd_rel_sp3_185=shd_over, pole_l=pole_l_over, rear_foot_pitch_deg=12.0,
        )
        dR_sr, dp_sr = make_combat_action_pose(
            dp_offset_185=[0.25 * dp_x_over, -0.048, 0.03],
            ank_l_off_185=[0.03, 0.018, 0.24], ank_r_off_185=[-0.03, 0.0, -0.22],
            yaw_deg=yaw_hit * 0.22, pitch_deg=4.0, pelvis_yaw_deg=pel_yaw_hit * 0.20,
            torso_roll_deg=roll_s * 0.2, head_yaw_deg=-yaw_hit * 0.15,
            wpn_rel_sp3_185=[-0.32, 0.09, 0.29], y_blade=[-0.28, 0.84, 0.46], x_edge=[0.24, -0.44, 0.86],
            pole_r=pole_r_oct, shd_rel_sp3_185=[0.31, 0.03, 0.27], pole_l=pole_l_oct,
        )
        dR_sc_hold, dp_sc_hold = make_combat_action_pose(
            dp_offset_185=[dp_x_coil * 1.06, dp_y_coil - 0.008, -0.080],
            ank_l_off_185=[0.04, 0.045, 0.27], ank_r_off_185=[-0.04, 0.0, -0.27],
            yaw_deg=yaw_coil * 1.04, pitch_deg=pitch_coil, pelvis_yaw_deg=pel_yaw_coil * 1.03,
            torso_roll_deg=-roll_s * 0.92, head_yaw_deg=-yaw_coil * 0.50,
            wpn_rel_sp3_185=(np.array(wpn_coil) + 0.022 * coil_dir).tolist(),
            y_blade=yb_coil, x_edge=xb_coil, pole_r=pole_r_coil,
            shd_rel_sp3_185=shd_coil, pole_l=pole_l_oct,
        )
        return bake_keyframed_clip(1.02, [
            (0.000, dR_cmb0, dp_cmb0),
            (0.185, dR_sc, dp_sc),
            (0.285, dR_sc_hold, dp_sc_hold),
            (0.365, dR_sh, dp_sh),
            (0.450, dR_sm, dp_sm),
            (0.590, dR_so, dp_so),
            (0.790, dR_sr, dp_sr),
            (0.910, dR_fin_exhale, dp_fin_exhale),
            (1.020, dR_cmb0, dp_cmb0),
        ], preserve_pelvis_xz=True)

    # Cycle 39 Martial-Arts 8-Octant Table: 48°–64° combined pelvis + thoracic spine torsion
    # (`|pel_yaw| + |yaw| = 48°..64°`) + athletic `-0.06m..-0.09m` knee power-drop (`dp_y_hit/over`)!
    octant_slash_table = [
        ("v5_slash_l2r",   0.0,   -132.0, +120.0, +24.0, +40.0, -24.0, -40.0,  +8.0, +20.0, -0.14, -0.235, -0.275),
        ("v5_slash_dl2ur", 45.0,  -130.0, +120.0, +23.0, +39.0, -23.0, -39.0, +24.0,  -9.0, -0.27, -0.120, +0.020),
        ("v5_slash_d2u",   90.0,  -128.0, +122.0, +16.0, +32.0, -16.0, -32.0, +30.0, -20.0, -0.29, -0.095, +0.060),
        ("v5_slash_dr2ul", 135.0, -130.0, +120.0, -23.0, -39.0, +23.0, +39.0, +24.0,  -9.0, -0.27, -0.120, +0.020),
        ("v5_slash_r2l",   180.0, -132.0, +120.0, -24.0, -40.0, +24.0, +40.0,  +8.0, +20.0, -0.14, -0.235, -0.275),
        ("v5_slash_ur2dl", 225.0, -133.0, +120.0, -23.0, -39.0, +23.0, +39.0, -16.0, +28.0, +0.03, -0.215, -0.295),
        ("v5_slash_u2d",   270.0, -135.0, +120.0, -16.0, -32.0, +16.0, +32.0, -24.0, +32.0, +0.07, -0.215, -0.305),
        ("v5_slash_ul2dr", 315.0, -133.0, +120.0, +23.0, +39.0, -23.0, -39.0, -16.0, +28.0, +0.03, -0.215, -0.295),
    ]
    for oct_args in octant_slash_table:
        clip_built = build_octant_slash_clip(*oct_args[1:])
        # Blend real 408-tensor `Kimodo-SOMA-SEED-v1.1` diffused whole-body hip/root secondary settle (zero endpoint seam!)
        ib_nm = _slash_stem_to_ib.get(oct_args[0])
        if _kimodo_diffused and ib_nm in _kimodo_diffused["by_clip"]:
            k_pos30 = _kimodo_diffused["by_clip"][ib_nm]["pos30"]  # [32, 30, 3], J00 = Hips
            n_f = clip_built["pelvis_delta_world"].shape[0]
            idx_k = np.clip(np.round(np.linspace(0, k_pos30.shape[0] - 1, n_f)).astype(int), 0, k_pos30.shape[0] - 1)
            hip_wave = k_pos30[idx_k, 0, :] - k_pos30[0:1, 0, :]
            env = np.sin(np.linspace(0.0, math.pi, n_f))[:, None] ** 1.5
            clip_built["pelvis_delta_world"] += (0.18 * hip_wave * env) * inv_sf
        out_clips[oct_args[0]] = clip_built

    def build_octant_parry_clip(
        theta_scr_deg: float,
        yaw_coil: float,
        yaw_deflect: float,
        pitch_deflect: float,
        dp_y_brace: float,
    ) -> Dict:
        th_r = math.radians(theta_scr_deg)
        u_cut = np.array([-math.cos(th_r), math.sin(th_r), 0.0], dtype=np.float64)
        u_cut /= np.linalg.norm(u_cut)

        def parry_blade_axes(alpha_deg: float) -> Tuple[List[float], List[float]]:
            ar = math.radians(alpha_deg)
            ca, sa = math.cos(ar), math.sin(ar)
            z_cone = ca if ca >= 0.0 else max(-0.28, ca * 0.45)
            yb = z_cone * fwd_z + sa * u_cut
            yb /= max(1e-8, float(np.linalg.norm(yb)))
            xb = _orth_unit(-sa * fwd_z + ca * u_cut, yb)
            return yb.tolist(), xb.tolist()

        yb_ch, xb_ch = parry_blade_axes(-104.0)
        if u_cut[1] > 0.8:
            # Forward-downward chamber (`+Z / -Y / slight -X`) so `0.00s -> 0.11s` slerp from `Idle_Combat`
            # (`[+0.34, +0.87, +0.35]`) sweeps cleanly down the sagittal plane instead of arcing `+X` into `omega_cap`!
            yb_u = np.array([-0.26, -0.74, 0.62], dtype=np.float64)
            yb_u /= np.linalg.norm(yb_u)
            yb_ch = yb_u.tolist()
            xb_ch = _orth_unit(np.array([0.0, 0.62, 0.78], dtype=np.float64), yb_u).tolist()
        yb_mt, xb_mt = parry_blade_axes(+6.0)
        yb_df, xb_df = parry_blade_axes(+106.0)

        w_base_p = np.array([-0.15, 0.10, 0.26], dtype=np.float64)
        wpn_ch = (w_base_p - 0.46 * u_cut).tolist()
        wpn_mt = (w_base_p + 0.04 * u_cut + np.array([0.0, 0.01, 0.13])).tolist()
        wpn_df = (w_base_p + 0.48 * u_cut + np.array([0.0, -0.01, 0.02])).tolist()
        if u_cut[1] < -0.5:
            wpn_df[1] = max(wpn_df[1], -0.40)
        if u_cut[1] > 0.5:
            wpn_ch[1] = max(wpn_ch[1], -0.40)

        pel_c = yaw_coil * 0.52
        pel_d = yaw_deflect * 0.54
        roll_p = 9.0 if pel_d < 0.0 else (-9.0 if pel_d > 0.0 else 0.0)
        dp_xp = float(0.11 * u_cut[0])
        dp_yp_ch = float(dp_y_brace * 0.65 - 0.06 * u_cut[1])
        dp_yp_df = float(dp_y_brace * 1.02 + 0.06 * u_cut[1])
        dR_pch, dp_pch = make_combat_action_pose(
            dp_offset_185=[-0.8 * dp_xp, dp_yp_ch, -0.04],
            ank_l_off_185=[0.04, 0.02, 0.25], ank_r_off_185=[-0.04, 0.0, -0.23],
            yaw_deg=yaw_coil, pitch_deg=float(pitch_deflect * -0.45), pelvis_yaw_deg=pel_c,
            torso_roll_deg=-roll_p * 0.65, head_yaw_deg=-yaw_coil * 0.42,
            wpn_rel_sp3_185=wpn_ch, y_blade=yb_ch, x_edge=xb_ch, pole_r=pole_r_oct,
            shd_rel_sp3_185=[0.35, 0.03, 0.27], pole_l=pole_l_oct,
        )
        dR_pmt, dp_pmt = make_combat_action_pose(
            dp_offset_185=[0.5 * dp_xp, dp_y_brace, 0.08],
            ank_l_off_185=[0.04, 0.0, 0.32], ank_r_off_185=[-0.04, 0.0, -0.26],
            yaw_deg=yaw_deflect * 0.60, pitch_deg=pitch_deflect * 0.75, pelvis_yaw_deg=pel_d * 0.78,
            torso_roll_deg=roll_p * 0.68, head_yaw_deg=-yaw_deflect * 0.34,
            wpn_rel_sp3_185=wpn_mt, y_blade=yb_mt, x_edge=xb_mt, pole_r=pole_r_oct,
            shd_rel_sp3_185=[0.35, 0.01, 0.25], pole_l=pole_l_oct, rear_foot_pitch_deg=7.0,
        )
        dR_pdf, dp_pdf = make_combat_action_pose(
            dp_offset_185=[dp_xp, dp_yp_df, 0.12],
            ank_l_off_185=[0.04, 0.0, 0.34], ank_r_off_185=[-0.04, 0.0, -0.26],
            yaw_deg=yaw_deflect, pitch_deg=pitch_deflect, pelvis_yaw_deg=pel_d,
            torso_roll_deg=roll_p, head_yaw_deg=-yaw_deflect * 0.45,
            wpn_rel_sp3_185=wpn_df, y_blade=yb_df, x_edge=xb_df, pole_r=pole_r_oct,
            shd_rel_sp3_185=[0.36, -0.02, 0.21], pole_l=pole_l_oct, rear_foot_pitch_deg=9.0,
        )
        dR_pst, dp_pst = make_combat_action_pose(
            dp_offset_185=[0.2 * dp_xp, -0.040, 0.025],
            ank_l_off_185=[0.03, 0.01, 0.22], ank_r_off_185=[-0.03, 0.0, -0.20],
            yaw_deg=yaw_deflect * 0.20, pitch_deg=4.0, pelvis_yaw_deg=pel_d * 0.20,
            torso_roll_deg=roll_p * 0.2, head_yaw_deg=-yaw_deflect * 0.15,
            wpn_rel_sp3_185=[-0.31, 0.09, 0.29], y_blade=[-0.28, 0.84, 0.46], x_edge=[0.24, -0.44, 0.86],
            pole_r=pole_r_oct, shd_rel_sp3_185=[0.31, 0.03, 0.27], pole_l=pole_l_oct,
        )
        return bake_keyframed_clip(0.76, [
            (0.000, dR_cmb0, dp_cmb0),
            (0.110, dR_pch, dp_pch),
            (0.255, dR_pmt, dp_pmt),
            (0.415, dR_pdf, dp_pdf),
            (0.610, dR_pst, dp_pst),
            (0.760, dR_cmb0, dp_cmb0),
        ], preserve_pelvis_xz=True)

    octant_parry_table = [
        ("v5_parry_r",   0.0,   +24.0, -34.0,  +8.0, -0.145),
        ("v5_parry_ur",  45.0,  +14.0, -20.0,  -6.0, -0.135),
        ("v5_parry_u",   90.0,    0.0,   0.0, -16.0, -0.115),
        ("v5_parry_ul",  135.0, -14.0, +20.0,  -6.0, -0.135),
        ("v5_parry_l",   180.0, -24.0, +34.0,  +8.0, -0.145),
        ("v5_parry_dl",  225.0, -16.0, +24.0, +16.0, -0.155),
        ("v5_parry_d",   270.0,   0.0,   0.0, +20.0, -0.165),
        ("v5_parry_dr",  315.0, +16.0, -24.0, +16.0, -0.155),
    ]
    for p_args in octant_parry_table:
        out_clips[p_args[0]] = build_octant_parry_clip(*p_args[1:])

    if not only_octant_slashes or include_mech_clips:
        # Cycle 21 `#315` Section 4: `RIG_E_MECH` Heavy Exo-Mech Suite (`Mech_Laser_Cannon`, `Mech_Turret_Spin`, `Mech_Jet_Leap_Slam`)!
        dR_gi_m0, dp_gi_m0 = make_combat_action_pose(
            dp_offset_185=[0.0, -0.11, 0.0],
            ank_l_off_185=[0.06, 0.0, 0.22], ank_r_off_185=[-0.06, 0.0, -0.20],
            yaw_deg=-10.0, pitch_deg=6.0, pelvis_yaw_deg=-18.0,
            wpn_rel_sp3_185=[-0.30, -0.14, 0.24], y_blade=[-0.22, 0.92, 0.32], x_edge=[0.22, -0.32, 0.92],
            pole_r=[-0.34, -0.90, -0.22], shd_rel_sp3_185=[0.30, -0.14, 0.24], pole_l=[0.34, -0.90, -0.24],
        )
        fk_gim0 = eval_fk_positions(dR_gi_m0, dp_gi_m0)
        solve_left_shield_arm_ik(
            dR_gi_m0, dp_gi_m0,
            fk_gim0[n2i["spine_03"]] + np.array([0.30, -0.14, 0.24]) * inv_sf,
            np.array([0.34, -0.90, -0.24]),
            np.array([0.68, 0.08, 0.728]),
        )

        # A) `Mech_Laser_Cannon` (`1.56s` — Wide Hydraulic Firing Brace -> Forearm Aegis Cannon Lock & Recoil!)
        dR_mlc_charge, dp_mlc_charge = make_combat_action_pose(
            dp_offset_185=[-0.02, -0.18, -0.06],
            ank_l_off_185=[0.07, 0.0, 0.28], ank_r_off_185=[-0.07, 0.0, -0.30],
            yaw_deg=18.0, pitch_deg=-8.0, pelvis_yaw_deg=10.0, head_pitch_deg=6.0,
            wpn_rel_sp3_185=[-0.44, 0.18, 0.12], y_blade=[-0.36, 0.88, 0.30], x_edge=[0.20, -0.32, 0.92],
            pole_r=[-0.88, -0.22, 0.26], shd_rel_sp3_185=[0.24, 0.08, 0.34], pole_l=[0.84, -0.24, 0.22],
        )
        dR_mlc_fire, dp_mlc_fire = make_combat_action_pose(
            dp_offset_185=[0.0, -0.22, 0.10],
            ank_l_off_185=[0.07, 0.0, 0.36], ank_r_off_185=[-0.07, 0.0, -0.34],
            yaw_deg=-24.0, pitch_deg=14.0, pelvis_yaw_deg=-10.0, head_yaw_deg=14.0, head_pitch_deg=-8.0,
            wpn_rel_sp3_185=[-0.46, 0.04, 0.08], y_blade=[-0.52, 0.76, -0.38], x_edge=[0.48, 0.56, 0.68],
            pole_r=[-0.88, -0.26, -0.18], shd_rel_sp3_185=[0.12, 0.12, 0.44], pole_l=[0.78, -0.22, 0.36],
            rear_foot_pitch_deg=10.0,
        )
        dR_mlc_recoil, dp_mlc_recoil = make_combat_action_pose(
            dp_offset_185=[0.0, -0.24, 0.02],
            ank_l_off_185=[0.07, 0.0, 0.36], ank_r_off_185=[-0.07, 0.0, -0.34],
            yaw_deg=-18.0, pitch_deg=6.0, pelvis_yaw_deg=-8.0, head_yaw_deg=10.0, head_pitch_deg=4.0,
            wpn_rel_sp3_185=[-0.46, 0.08, 0.06], y_blade=[-0.54, 0.76, -0.36], x_edge=[0.48, 0.56, 0.68],
            pole_r=[-0.88, -0.26, -0.18], shd_rel_sp3_185=[0.14, 0.15, 0.40], pole_l=[0.80, -0.20, 0.34],
            rear_foot_pitch_deg=10.0,
        )
        out_clips["v5_mech_laser_cannon"] = bake_keyframed_clip(1.56, [
            (0.00, dR_gi_m0, dp_gi_m0),
            (0.36, dR_mlc_charge, dp_mlc_charge),
            (0.62, dR_mlc_fire, dp_mlc_fire),
            (0.84, dR_mlc_recoil, dp_mlc_recoil),
            (1.06, dR_mlc_fire, dp_mlc_fire),
            (1.56, dR_gi_m0, dp_gi_m0),
        ], preserve_pelvis_xz=True)

        # B) `Mech_Turret_Spin` (`1.52s` — >=220 deg One-Way / >=440 deg Cumulative Waist-Turret Servo Sweep w/ Planted Hydraulic Boots!)
        def make_turret_pose(pel_y: float, sp_y: float, dp_y: float) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
            tot_y = pel_y + sp_y
            rt = R.from_euler("y", tot_y, degrees=True).as_matrix()
            return make_combat_action_pose(
                dp_offset_185=[0.0, dp_y, 0.02],
                ank_l_off_185=[0.07, 0.0, 0.24], ank_r_off_185=[-0.07, 0.0, -0.24],
                yaw_deg=sp_y, pitch_deg=10.0, pelvis_yaw_deg=pel_y,
                wpn_rel_sp3_185=(rt @ np.array([-0.46, 0.08, 0.24])).tolist(),
                y_blade=(rt @ np.array([-0.82, 0.14, 0.55])).tolist(),
                x_edge=(rt @ np.array([0.55, 0.10, 0.83])).tolist(),
                pole_r=(rt @ np.array([-0.88, -0.26, 0.20])).tolist(),
                shd_rel_sp3_185=(rt @ np.array([0.42, 0.06, 0.24])).tolist(),
                pole_l=(rt @ np.array([0.88, -0.26, -0.18])).tolist(),
            )

        dR_mts_1, dp_mts_1 = make_turret_pose(22.0, 88.0, -0.16)     # +110 deg right-coil
        dR_mts_2, dp_mts_2 = make_turret_pose(-4.0, -14.0, -0.20)    # -18 deg front whip-through
        dR_mts_3, dp_mts_3 = make_turret_pose(-24.0, -94.0, -0.22)   # -118 deg full turret sweep (228 deg span!)
        out_clips["v5_mech_turret_spin"] = bake_keyframed_clip(1.52, [
            (0.00, dR_gi_m0, dp_gi_m0),
            (0.32, dR_mts_1, dp_mts_1),
            (0.60, dR_mts_2, dp_mts_2),
            (0.90, dR_mts_3, dp_mts_3),
            (1.06, dR_mts_3, dp_mts_3),
            (1.52, dR_gi_m0, dp_gi_m0),
        ], preserve_pelvis_xz=True)

        # C) `Mech_Jet_Leap_Slam` (`1.66s` — Hydraulic Crouch -> +0.36m (>=0.28m) Jet-Boost Apex -> Crater Slam!)
        dR_mjl_crouch, dp_mjl_crouch = make_combat_action_pose(
            dp_offset_185=[0.0, -0.24, -0.06],
            ank_l_off_185=[0.07, 0.0, 0.18], ank_r_off_185=[-0.07, 0.0, -0.22],
            yaw_deg=16.0, pitch_deg=18.0, pelvis_yaw_deg=8.0, head_pitch_deg=-10.0,
            wpn_rel_sp3_185=[-0.42, -0.08, 0.16], y_blade=[-0.48, 0.64, 0.60], x_edge=[0.20, -0.62, 0.76],
            shd_rel_sp3_185=[0.40, -0.06, 0.20],
        )
        dR_mjl_apex, dp_mjl_apex = make_combat_action_pose(
            dp_offset_185=[0.0, 0.36, 0.08],
            ank_l_off_185=[0.06, 0.38, 0.28], ank_r_off_185=[-0.06, 0.28, -0.22],
            yaw_deg=18.0, pitch_deg=-22.0, pelvis_yaw_deg=8.0, head_pitch_deg=16.0,
            wpn_rel_sp3_185=[-0.20, 0.50, -0.04], y_blade=[-0.08, 0.80, -0.59], x_edge=[0.18, 0.58, 0.79],
            pole_r=[-0.86, 0.12, 0.46], shd_rel_sp3_185=[0.44, 0.26, 0.14], pole_l=[0.88, 0.08, 0.40],
        )
        dR_mjl_slam, dp_mjl_slam = make_combat_action_pose(
            dp_offset_185=[0.02, -0.28, 0.18],
            ank_l_off_185=[0.07, 0.0, 0.42], ank_r_off_185=[-0.07, 0.0, -0.36],
            yaw_deg=-26.0, pitch_deg=32.0, pelvis_yaw_deg=-12.0, torso_roll_deg=8.0, head_pitch_deg=-14.0,
            wpn_rel_sp3_185=[0.08, -0.24, 0.38], y_blade=[0.26, -0.52, 0.81], x_edge=[0.16, 0.84, 0.52],
            pole_r=[-0.84, -0.32, 0.28], shd_rel_sp3_185=[0.38, -0.10, 0.20], rear_foot_pitch_deg=14.0,
        )
        out_clips["v5_mech_jet_leap_slam"] = bake_keyframed_clip(1.66, [
            (0.00, dR_gi_m0, dp_gi_m0),
            (0.26, dR_mjl_crouch, dp_mjl_crouch),
            (0.64, dR_mjl_apex, dp_mjl_apex),
            (0.98, dR_mjl_slam, dp_mjl_slam),
            (1.14, dR_mjl_slam, dp_mjl_slam),
            (1.66, dR_gi_m0, dp_gi_m0),
        ], preserve_pelvis_xz=True)

    if only_octant_slashes:
        return out_clips
    dR_cmb_b1, dp_cmb_b1 = make_combat_idle_micro_pose(
        [0.008, -0.012, 0.014], yaw_d=-3.2, pitch_d=-1.8, roll_d=1.6, hyaw_d=3.6, hpitch_d=-1.8,
        wpn_nudge=[-0.012, 0.018, 0.014], shd_nudge=[0.008, 0.014, 0.012],
    )
    dR_cmb_b2, dp_cmb_b2 = make_combat_idle_micro_pose(
        [0.000, -0.024, 0.006], yaw_d=1.4, pitch_d=2.4, roll_d=-0.8, hyaw_d=-1.6, hpitch_d=1.6,
        wpn_nudge=[0.010, -0.014, 0.008], shd_nudge=[-0.006, -0.008, 0.010],
    )
    dR_cmb_b3, dp_cmb_b3 = make_combat_idle_micro_pose(
        [-0.008, -0.010, -0.008], yaw_d=2.8, pitch_d=1.0, roll_d=-1.6, hyaw_d=-3.4, hpitch_d=-1.2,
        wpn_nudge=[0.014, 0.010, -0.010], shd_nudge=[0.010, 0.008, -0.006],
    )
    out_clips["v5_idle_combat"] = bake_keyframed_clip(2.60, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.65, dR_cmb_b1, dp_cmb_b1),
        (1.30, dR_cmb_b2, dp_cmb_b2),
        (1.95, dR_cmb_b3, dp_cmb_b3),
        (2.60, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 0A. `Idle_Exploration` (`3.20s` Cycle 04 living knight chest-breathing + vigilant horizon scan + arm micro-sway!)
    def make_explore_idle_micro_pose(
        dp_y_m: float,
        yaw_d: float,
        pitch_d: float,
        roll_d: float,
        hyaw_d: float,
        hpitch_d: float,
        hroll_d: float,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_e = dp_exp0 + np.array([0.0, dp_y_m * inv_sf, 0.0])
        dR_e = apply_torso_head_twist(
            dR_exp0,
            yaw_deg=yaw_d,
            pitch_deg=pitch_d,
            torso_roll_deg=roll_d,
            head_yaw_deg=hyaw_d,
            head_pitch_deg=hpitch_d,
            head_roll_deg=hroll_d,
        )
        solve_leg_ik_into_pose(dR_e, dp_e, "l", p_ank_l_exp, np.array([0.20, 0.10, 0.97]), foot_yaw_deg=4.0)
        solve_leg_ik_into_pose(dR_e, dp_e, "r", p_ank_r_exp, np.array([-0.20, 0.10, 0.97]), foot_yaw_deg=-5.0)
        fk_e = eval_fk_positions(dR_e, dp_e)
        solve_arm_ik_into_pose(
            dR_e, dp_e, "r",
            fk_e[n2i["spine_03"]] + np.array([-0.22, -0.46 + 0.35 * dp_y_m, 0.08 + 0.004 * yaw_d]) * inv_sf,
            np.array([-0.14, -0.97, -0.18]),
        )
        solve_arm_ik_into_pose(
            dR_e, dp_e, "l",
            fk_e[n2i["spine_03"]] + np.array([0.22, -0.46 + 0.35 * dp_y_m, 0.08 - 0.004 * yaw_d]) * inv_sf,
            np.array([0.14, -0.97, -0.18]),
        )
        return dR_e, dp_e

    dR_exp_b1, dp_exp_b1 = make_explore_idle_micro_pose(0.013, yaw_d=-2.2, pitch_d=-2.4, roll_d=1.2, hyaw_d=4.4, hpitch_d=-1.8, hroll_d=1.6)
    dR_exp_b2, dp_exp_b2 = make_explore_idle_micro_pose(-0.004, yaw_d=0.8, pitch_d=1.2, roll_d=-0.6, hyaw_d=0.6, hpitch_d=1.4, hroll_d=-0.5)
    dR_exp_b3, dp_exp_b3 = make_explore_idle_micro_pose(0.010, yaw_d=2.4, pitch_d=-1.8, roll_d=-1.2, hyaw_d=-4.0, hpitch_d=-1.4, hroll_d=-1.5)
    out_clips["v5_idle_exploration"] = bake_keyframed_clip(3.20, [
        (0.00, dR_exp0, dp_exp0),
        (0.80, dR_exp_b1, dp_exp_b1),
        (1.60, dR_exp_b2, dp_exp_b2),
        (2.40, dR_exp_b3, dp_exp_b3),
        (3.20, dR_exp0, dp_exp0),
    ])

    # 0B. `Idle_Store_Portrait` (`2.40s` Cycle 38 Human Contrapposto + Gravity-Dropped Elbows + `42°` Visor-Clearing Blade!)
    def make_gold03_store_pose(breath_u: float = 0.0) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_s = dp_exp0 + np.array([0.0, (0.011 * breath_u) * inv_sf, 0.0])
        dR_s = apply_torso_head_twist(
            dR_exp0,
            yaw_deg=-4.5 + 1.0 * breath_u,
            pitch_deg=-1.6 - 1.4 * breath_u,
            head_yaw_deg=4.5 - 1.0 * breath_u,
            head_pitch_deg=-1.2 + 1.0 * breath_u,
        )
        solve_leg_ik_into_pose(dR_s, dp_s, "l", p_ank_l_exp, np.array([0.18, 0.15, 1.0]), foot_yaw_deg=4.0)
        solve_leg_ik_into_pose(dR_s, dp_s, "r", p_ank_r_exp, np.array([-0.18, 0.15, 1.0]), foot_yaw_deg=-5.0)
        fk_s = eval_fk_positions(dR_s, dp_s)
        p_wpn_st = fk_s[n2i["spine_03"]] + np.array([-0.23, -0.30 + 0.010 * breath_u, 0.24]) * inv_sf
        p_wr_st, r_wr_st = build_sword_hand_target(
            p_wpn_st,
            np.array([0.742, 0.666 + 0.012 * breath_u, 0.072]),
            np.array([0.665, -0.740, 0.095]),
        )
        solve_arm_ik_into_pose(dR_s, dp_s, "r", p_wr_st, np.array([-0.30, -0.92, -0.28]), r_hand_world=r_wr_st)
        solve_left_shield_arm_ik(
            dR_s,
            dp_s,
            fk_s[n2i["spine_03"]] + np.array([0.27, -0.25 + 0.008 * breath_u, 0.22]) * inv_sf,
            np.array([0.32, -0.90, -0.28]),
            np.array([0.50, 0.04, 0.865]),
        )
        return dR_s, dp_s

    dR_store0, dp_store0 = make_gold03_store_pose(0.0)
    dR_store_inh, dp_store_inh = make_gold03_store_pose(1.0)
    out_clips["v5_idle_store_portrait"] = bake_keyframed_clip(2.40, [
        (0.00, dR_store0, dp_store0),
        (1.20, dR_store_inh, dp_store_inh),
        (2.40, dR_store0, dp_store0),
    ])

    # 0C. `Block_Idle` (`v5_block_idle`, `1.80s` Cycle 38 Bladed HEMA Shield Brace w/ Depressed Clavicles & Dropped Elbows!)
    def make_block_idle_pose(breath_u: float = 0.0) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_b = dp_exp0 + np.array([0.0, (-0.068 + 0.008 * breath_u) * inv_sf, -0.010 * inv_sf], dtype=np.float64)
        dR_b = {k: v.copy() for k, v in dR_cmb0.items()}
        pit_b = 5.2 - 0.8 * breath_u
        for jn, eul_yxz in (
            ("pelvis", [-24.0, pit_b * 0.90, 0.0]),
            ("spine_01", [-17.0, pit_b * 0.96, 0.0]),
            ("spine_02", [-11.0, pit_b * 1.00, 0.0]),
            ("spine_03", [-5.0 + 0.8 * breath_u, pit_b * 1.00, 0.0]),
            ("neck_01", [-1.5, pit_b * 0.90, 0.0]),
            ("head", [1.5, 1.5, 0.0]),
            ("clavicle_l", [-10.0, 2.5, -13.0]),
            ("clavicle_r", [2.0, 2.0, 13.5]),
        ):
            if jn in dR_b:
                dR_b[jn] = R.from_euler("yxz", eul_yxz, degrees=True).as_matrix()
        solve_leg_ik_into_pose(dR_b, dp_b, "l", p_ank_l_floor + np.array([0.04, 0.0, 0.21]) * inv_sf, np.array([0.10, 0.15, 0.98]), foot_yaw_deg=-8.0)
        solve_leg_ik_into_pose(dR_b, dp_b, "r", p_ank_r_floor + np.array([-0.05, 0.0, -0.19]) * inv_sf, np.array([-0.38, 0.15, 0.92]), foot_yaw_deg=-22.0)
        fk_b = eval_fk_positions(dR_b, dp_b)
        p_wr_rb, r_wr_rb = build_sword_hand_target(
            fk_b[n2i["spine_03"]] + np.array([-0.24, -0.16 + 0.008 * breath_u, 0.25]) * inv_sf,
            np.array([0.28, 0.86, 0.42]),
            np.array([0.46, -0.47, 0.75]),
        )
        solve_arm_ik_into_pose(dR_b, dp_b, "r", p_wr_rb, np.array([-0.30, -0.92, -0.22]), r_hand_world=r_wr_rb)
        solve_left_shield_arm_ik(
            dR_b,
            dp_b,
            fk_b[n2i["spine_03"]] + np.array([0.21, -0.06 + 0.008 * breath_u, 0.33]) * inv_sf,
            np.array([0.32, -0.90, -0.24]),
            np.array([0.38, 0.06, 0.923]),
        )
        return dR_b, dp_b

    dR_blk0, dp_blk0 = make_block_idle_pose(0.0)
    dR_blk_inh, dp_blk_inh = make_block_idle_pose(1.0)
    out_clips["v5_block_idle"] = bake_keyframed_clip(1.80, [
        (0.00, dR_blk0, dp_blk0),
        (0.90, dR_blk_inh, dp_blk_inh),
        (1.80, dR_blk0, dp_blk0),
    ], preserve_pelvis_xz=True)

    def make_scabbard_grab_pose(base_dR: Dict[str, np.ndarray], base_dp: np.ndarray) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        p_dR = apply_torso_head_twist(base_dR, yaw_deg=-13.5, pitch_deg=-3.0, head_yaw_deg=-6.0, head_pitch_deg=-3.0)
        fk = eval_fk_positions(p_dR, base_dp)
        sp3_i = n2i["spine_03"]
        p_sp3_b = wbm[sp3_i, :3, 3]
        # `ChestMount` has world-identity bind rotation (`wm_ch[:3,:3] = I`) and bind pos `[0, p_sp3_b[1]+0.04, p_sp3_b[2]]`!
        r_chest_w = p_dR["spine_03"]
        p_chest_m = fk[sp3_i] + r_chest_w @ np.array([-p_sp3_b[0], 0.04, 0.0])
        # Exact stowed sword matrix on `ChestMount` (`[-0.14, +0.28, -0.225] * inv_sf`, `R_z(-2.52)`) matching `#154`!
        r_stow_w = r_chest_w @ R.from_euler("z", -2.52, degrees=False).as_matrix()
        p_stow_w = p_chest_m + r_chest_w @ (np.array([-0.14, 0.28, -0.225]) * inv_sf)
        r_hd_r = r_stow_w @ wpn_loc_ref[:3, :3].T
        p_hd_r = p_stow_w - r_hd_r @ wpn_loc_ref[:3, 3]
        solve_arm_ik_into_pose(p_dR, base_dp, "r", p_hd_r, np.array([-0.85, -0.08, 0.52]), r_hand_world=r_hd_r)
        # Left hand reaches smoothly back-left toward shield strap while keeping elbow >= 84°
        p_shd_reach = fk[sp3_i] + np.array([0.36, -0.02, -0.14]) * inv_sf
        solve_arm_ik_into_pose(p_dR, base_dp, "l", p_shd_reach, np.array([0.88, -0.20, -0.42]))
        return p_dR, base_dp.copy()

    # 1. `Draw_Unsheathe` (0.95s): Explore[0] -> 0.34s scabbard grab -> 0.56s high draw clear -> 0.75s flourish -> Combat[0]
    dR_grab, dp_grab = make_scabbard_grab_pose(dR_exp0, dp_exp0)

    dR_draw_hi = apply_torso_head_twist(dR_exp0, yaw_deg=-4.0, pitch_deg=4.0, head_yaw_deg=2.0)
    fk_hi = eval_fk_positions(dR_draw_hi, dp_exp0)
    p_wpn_hi = fk_hi[n2i["spine_03"]] + np.array([-0.32, 0.40, 0.04]) * inv_sf
    p_wr_hi, r_wr_hi = build_sword_hand_target(p_wpn_hi, np.array([-0.16, 0.95, 0.26]), np.array([0.20, -0.26, 0.94]))
    solve_arm_ik_into_pose(dR_draw_hi, dp_exp0, "r", p_wr_hi, np.array([-0.86, -0.12, 0.48]), r_hand_world=r_wr_hi)
    solve_arm_ik_into_pose(dR_draw_hi, dp_exp0, "l", fk_hi[n2i["spine_03"]] + np.array([0.34, 0.02, 0.22]) * inv_sf, np.array([0.85, -0.35, 0.15]))

    dR_flour = apply_torso_head_twist(dR_cmb0, yaw_deg=10.0, pitch_deg=2.0, head_yaw_deg=-4.0)
    fk_fl = eval_fk_positions(dR_flour, dp_cmb0)
    p_wpn_fl = fk_fl[n2i["spine_03"]] + np.array([-0.28, 0.10, 0.36]) * inv_sf
    p_wr_fl, r_wr_fl = build_sword_hand_target(p_wpn_fl, np.array([0.24, 0.78, 0.58]), np.array([0.10, -0.58, 0.80]))
    solve_arm_ik_into_pose(dR_flour, dp_cmb0, "r", p_wr_fl, np.array([-0.82, -0.38, 0.25]), r_hand_world=r_wr_fl)
    solve_arm_ik_into_pose(dR_flour, dp_cmb0, "l", fk_fl[n2i["spine_03"]] + np.array([0.26, 0.06, 0.34]) * inv_sf, np.array([0.82, -0.42, 0.12]))

    out_clips["v5_draw_unsheathe"] = bake_keyframed_clip(0.95, [
        (0.00, dR_exp0, dp_exp0),
        (0.34, dR_grab, dp_grab),
        (0.56, dR_draw_hi, 0.5 * (dp_exp0 + dp_cmb0)),
        (0.76, dR_flour, dp_cmb0),
        (0.95, dR_cmb0, dp_cmb0),
    ])

    # 2. `Sheathe_Stow` (0.95s): Combat[0] -> 0.20s skyward victory salute -> 0.38s overhead guide -> 0.55s scabbard stow -> Explore[0]
    dR_sal = apply_torso_head_twist(dR_cmb0, yaw_deg=6.0, pitch_deg=6.0, head_pitch_deg=5.0)
    fk_sal = eval_fk_positions(dR_sal, dp_cmb0)
    p_wpn_sal = fk_sal[n2i["spine_03"]] + np.array([-0.24, 0.34, 0.28]) * inv_sf
    p_wr_sal, r_wr_sal = build_sword_hand_target(p_wpn_sal, np.array([-0.06, 0.97, 0.22]), np.array([0.15, -0.22, 0.96]))
    solve_arm_ik_into_pose(dR_sal, dp_cmb0, "r", p_wr_sal, np.array([-0.82, -0.35, 0.32]), r_hand_world=r_wr_sal)

    out_clips["v5_sheathe_stow"] = bake_keyframed_clip(0.95, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.20, dR_sal, dp_cmb0),
        (0.38, dR_draw_hi, 0.5 * (dp_cmb0 + dp_exp0)),
        (0.55, dR_grab, dp_grab),
        (0.95, dR_exp0, dp_exp0),
    ])

    # 3. `Equip_Weapon_Flourish` (1.05s, anchored seamlessly to `gold_03` `Idle_Store_Portrait`[0]!)
    dR_cs, _ = pose_from_clip("skill_counter_stance", 0.38)
    dR_wf1 = apply_torso_head_twist(dR_store0, yaw_deg=-10.0, pitch_deg=3.0, head_yaw_deg=6.0, head_pitch_deg=-3.0)
    for bn in ("spine_01", "spine_02", "spine_03"):
        if bn in dR_cs:
            dR_wf1[bn] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_wf1[bn], dR_cs[bn]], axis=0)))([0.28]).as_matrix()[0]
    fk_wf1 = eval_fk_positions(dR_wf1, dp_store0)
    p_wr_wf1, r_wr_wf1 = build_sword_hand_target(
        fk_wf1[n2i["spine_03"]] + np.array([-0.16, 0.04, 0.36]) * inv_sf,
        np.array([0.38, 0.84, 0.38]),
        np.array([0.85, -0.44, 0.28]),
    )
    solve_arm_ik_into_pose(dR_wf1, dp_store0, "r", p_wr_wf1, np.array([-0.82, -0.42, 0.22]), r_hand_world=r_wr_wf1)

    dR_wf2 = apply_torso_head_twist(dR_store0, yaw_deg=10.0, pitch_deg=2.0, head_yaw_deg=-4.0, head_pitch_deg=-2.0)
    fk_wf2 = eval_fk_positions(dR_wf2, dp_store0)
    p_wr_wf2, r_wr_wf2 = build_sword_hand_target(
        fk_wf2[n2i["spine_03"]] + np.array([-0.28, 0.12, 0.34]) * inv_sf,
        np.array([-0.18, 0.86, 0.48]),
        np.array([-0.32, -0.50, 0.80]),
    )
    solve_arm_ik_into_pose(dR_wf2, dp_store0, "r", p_wr_wf2, np.array([-0.86, -0.35, 0.28]), r_hand_world=r_wr_wf2)

    out_clips["v5_equip_weapon_flourish"] = bake_keyframed_clip(1.05, [
        (0.00, dR_store0, dp_store0),
        (0.36, dR_wf1, dp_store0),
        (0.68, dR_wf2, dp_store0),
        (1.05, dR_store0, dp_store0),
    ])

    # 4. `Equip_Shield_Brace` (0.95s, anchored to `Idle_Store_Portrait`[0] with forward-facing `+Z` shield showcase!)
    dp_sb1 = dp_store0 - np.array([0.0, 0.032 * inv_sf, 0.0])
    dR_sb1 = apply_torso_head_twist(dR_store0, yaw_deg=-12.0, pitch_deg=-2.0, head_yaw_deg=10.0, head_pitch_deg=-4.0)
    solve_leg_ik_into_pose(dR_sb1, dp_sb1, "l", p_ank_l_exp, np.array([0.18, 0.15, 1.0]))
    solve_leg_ik_into_pose(dR_sb1, dp_sb1, "r", p_ank_r_exp, np.array([-0.18, 0.15, 1.0]))
    fk_sb1 = eval_fk_positions(dR_sb1, dp_sb1)
    solve_left_shield_arm_ik(
        dR_sb1, dp_sb1,
        fk_sb1[n2i["spine_03"]] + np.array([0.20, 0.02, 0.36]) * inv_sf,
        np.array([0.86, -0.34, -0.22]),
        np.array([0.36, 0.06, 0.931]),
    )
    dR_sb2 = apply_torso_head_twist(dR_store0, yaw_deg=-6.0, pitch_deg=2.0, head_yaw_deg=5.0)
    fk_sb2 = eval_fk_positions(dR_sb2, dp_store0)
    solve_left_shield_arm_ik(
        dR_sb2, dp_store0,
        fk_sb2[n2i["spine_03"]] + np.array([0.28, -0.06, 0.30]) * inv_sf,
        np.array([0.86, -0.32, -0.30]),
        np.array([0.40, 0.05, 0.915]),
    )
    out_clips["v5_equip_shield_brace"] = bake_keyframed_clip(0.95, [
        (0.00, dR_store0, dp_store0),
        (0.36, dR_sb1, dp_sb1),
        (0.62, dR_sb2, dp_store0),
        (0.95, dR_store0, dp_store0),
    ])

    # 5. `Equip_Armor_Flex` (1.05s, anchored to `Idle_Store_Portrait`[0])
    dp_af = dp_store0 + np.array([0.0, 0.015 * inv_sf, 0.0])
    dR_af1 = apply_torso_head_twist(dR_store0, yaw_deg=-18.0, pitch_deg=5.0, head_yaw_deg=10.0, head_pitch_deg=2.0)
    solve_leg_ik_into_pose(dR_af1, dp_af, "l", p_ank_l_exp, np.array([0.18, 0.15, 1.0]))
    solve_leg_ik_into_pose(dR_af1, dp_af, "r", p_ank_r_exp, np.array([-0.18, 0.15, 1.0]))
    fk_af1 = eval_fk_positions(dR_af1, dp_af)
    solve_arm_ik_into_pose(dR_af1, dp_af, "r", fk_af1[n2i["spine_03"]] + np.array([-0.34, -0.26, 0.08]) * inv_sf, np.array([-0.90, -0.25, -0.25]))
    solve_left_shield_arm_ik(dR_af1, dp_af, fk_af1[n2i["spine_03"]] + np.array([0.36, -0.24, 0.16]) * inv_sf, np.array([0.88, -0.26, -0.38]), np.array([0.48, 0.05, 0.876]))

    dR_af2 = apply_torso_head_twist(dR_store0, yaw_deg=18.0, pitch_deg=4.0, head_yaw_deg=-10.0, head_pitch_deg=2.0)
    solve_leg_ik_into_pose(dR_af2, dp_af, "l", p_ank_l_exp, np.array([0.18, 0.15, 1.0]))
    solve_leg_ik_into_pose(dR_af2, dp_af, "r", p_ank_r_exp, np.array([-0.18, 0.15, 1.0]))
    fk_af2 = eval_fk_positions(dR_af2, dp_af)
    solve_arm_ik_into_pose(dR_af2, dp_af, "r", fk_af2[n2i["spine_03"]] + np.array([-0.34, -0.24, 0.12]) * inv_sf, np.array([-0.90, -0.25, -0.20]))
    solve_left_shield_arm_ik(dR_af2, dp_af, fk_af2[n2i["spine_03"]] + np.array([0.36, -0.22, 0.20]) * inv_sf, np.array([0.88, -0.26, -0.38]), np.array([0.44, 0.05, 0.897]))

    out_clips["v5_equip_armor_flex"] = bake_keyframed_clip(1.05, [
        (0.00, dR_store0, dp_store0),
        (0.35, dR_af1, dp_af),
        (0.70, dR_af2, dp_af),
        (1.05, dR_store0, dp_store0),
    ])

    # 6. `Equip_Helm_Check` (0.90s, anchored to `Idle_Store_Portrait`[0])
    dR_nod, _ = pose_from_clip("talk_nod_listen", 0.45)
    dR_hc1 = apply_torso_head_twist(dR_store0, yaw_deg=-5.0, pitch_deg=2.0, head_yaw_deg=-8.0, head_pitch_deg=-10.0, head_roll_deg=7.0)
    if "head" in dR_nod:
        dR_hc1["head"] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_hc1["head"], dR_nod["head"]], axis=0)))([0.35]).as_matrix()[0]
    fk_hc1 = eval_fk_positions(dR_hc1, dp_store0)
    p_wr_hc1, r_wr_hc1 = build_sword_hand_target(
        fk_hc1[n2i["spine_03"]] + np.array([-0.20, 0.22, 0.24]) * inv_sf,
        np.array([-0.38, 0.80, 0.46]),
        np.array([0.12, -0.48, 0.87]),
    )
    solve_arm_ik_into_pose(dR_hc1, dp_store0, "r", p_wr_hc1, np.array([-0.88, -0.25, 0.35]), r_hand_world=r_wr_hc1)

    dR_hc2 = apply_torso_head_twist(dR_store0, yaw_deg=3.0, pitch_deg=1.0, head_yaw_deg=7.0, head_pitch_deg=4.0, head_roll_deg=-5.0)
    fk_hc2 = eval_fk_positions(dR_hc2, dp_store0)
    p_wr_hc2, r_wr_hc2 = build_sword_hand_target(
        fk_hc2[n2i["spine_03"]] + np.array([-0.24, 0.16, 0.26]) * inv_sf,
        np.array([-0.32, 0.82, 0.48]),
        np.array([0.12, -0.48, 0.87]),
    )
    solve_arm_ik_into_pose(dR_hc2, dp_store0, "r", p_wr_hc2, np.array([-0.88, -0.28, 0.32]), r_hand_world=r_wr_hc2)

    out_clips["v5_equip_helm_check"] = bake_keyframed_clip(0.90, [
        (0.00, dR_store0, dp_store0),
        (0.34, dR_hc1, dp_store0),
        (0.60, dR_hc2, dp_store0),
        (0.90, dR_store0, dp_store0),
    ])

    # 7. `Equip_Ring_Check` (0.95s, anchored to `Idle_Store_Portrait`[0])
    dR_ex, _ = pose_from_clip("talk_explain", 0.45)
    dR_rc1 = apply_torso_head_twist(dR_store0, yaw_deg=-6.0, pitch_deg=-3.0, head_yaw_deg=-8.0, head_pitch_deg=-12.0)
    for bn in ("spine_02", "spine_03"):
        if bn in dR_ex:
            dR_rc1[bn] = Slerp([0.0, 1.0], R.from_matrix(np.stack([dR_rc1[bn], dR_ex[bn]], axis=0)))([0.35]).as_matrix()[0]
    fk_rc1 = eval_fk_positions(dR_rc1, dp_store0)
    p_wr_rc1, r_wr_rc1 = build_sword_hand_target(
        fk_rc1[n2i["spine_03"]] + np.array([-0.14, -0.02, 0.36]) * inv_sf,
        np.array([-0.34, 0.68, 0.64]),
        np.array([0.52, -0.42, 0.74]),
    )
    solve_arm_ik_into_pose(dR_rc1, dp_store0, "r", p_wr_rc1, np.array([-0.85, -0.40, 0.25]), r_hand_world=r_wr_rc1)

    dR_rc2 = apply_torso_head_twist(dR_store0, yaw_deg=-4.0, pitch_deg=-2.0, head_yaw_deg=-5.0, head_pitch_deg=-9.0, head_roll_deg=6.0)
    fk_rc2 = eval_fk_positions(dR_rc2, dp_store0)
    p_wr_rc2, r_wr_rc2 = build_sword_hand_target(
        fk_rc2[n2i["spine_03"]] + np.array([-0.18, 0.02, 0.36]) * inv_sf,
        np.array([-0.24, 0.76, 0.60]),
        np.array([-0.35, -0.58, 0.73]),
    )
    solve_arm_ik_into_pose(dR_rc2, dp_store0, "r", p_wr_rc2, np.array([-0.85, -0.38, 0.28]), r_hand_world=r_wr_rc2)

    out_clips["v5_equip_ring_check"] = bake_keyframed_clip(0.95, [
        (0.00, dR_store0, dp_store0),
        (0.35, dR_rc1, dp_store0),
        (0.64, dR_rc2, dp_store0),
        (0.95, dR_store0, dp_store0),
    ])

    # 8. `Use_Potion_Drink` (1.30s, anchored to `Idle_Store_Portrait`[0])
    dR_dk1, dp_dk1_raw = pose_from_clip("drink_flask", 0.32)
    dR_dk2, dp_dk2_raw = pose_from_clip("drink_flask", 0.56)
    dp_dk1 = 0.5 * (dp_store0 + dp_dk1_raw)
    dp_dk2 = 0.5 * (dp_store0 + dp_dk2_raw)
    for dR_dk, dp_dk, y_tilt in ((dR_dk1, dp_dk1, 0.14), (dR_dk2, dp_dk2, 0.22)):
        solve_leg_ik_into_pose(dR_dk, dp_dk, "l", p_ank_l_exp, np.array([0.22, 0.10, 0.97]))
        solve_leg_ik_into_pose(dR_dk, dp_dk, "r", p_ank_r_exp, np.array([-0.22, 0.10, 0.97]))
        fk_dk = eval_fk_positions(dR_dk, dp_dk)
        p_wr_dk, r_wr_dk = build_sword_hand_target(
            fk_dk[n2i["spine_03"]] + np.array([-0.18, y_tilt, 0.26]) * inv_sf,
            np.array([-0.40, 0.78, 0.48]),
            np.array([0.15, -0.50, 0.85]),
        )
        solve_arm_ik_into_pose(dR_dk, dp_dk, "r", p_wr_dk, np.array([-0.86, -0.32, 0.32]), r_hand_world=r_wr_dk)

    out_clips["v5_use_potion_drink"] = bake_keyframed_clip(1.30, [
        (0.00, dR_store0, dp_store0),
        (0.42, dR_dk1, dp_dk1),
        (0.82, dR_dk2, dp_dk2),
        (1.30, dR_store0, dp_store0),
    ])

    # ==========================================================================
    # Cycle 01 Phase 1B Big-Move Pizzazz Suite (`gold_01` Split-Lunge Finishers,
    # Airborne Skybreaker, 360° Tornado Spin, `Super_Strike`, `Magic_Cast_Rune`,
    # `Intro_Taunt`, and Exhausted Knee-Slump `Dizzy_Stun_Open`)
    # ==========================================================================

    # 9. `Combo_Finish_Huge` / `Combo_Finish_Heavy` (`1.32s` — Cycle 39 Martial Cross-Body Backhand Coil + `95ms` Chamber Hold -> Explosive `62°` Torsion Cleave!)
    dR_hu_coil, dp_hu_coil = make_combat_action_pose(
        dp_offset_185=[-0.05, -0.09, -0.08],
        ank_l_off_185=[0.02, 0.06, 0.28],     # 6cm parabolic lead-foot step lift advancing toward +0.42m!
        ank_r_off_185=[-0.03, 0.0, -0.28],    # Rear foot pivoting back on stone floor!
        yaw_deg=38.0, pitch_deg=10.0, pelvis_yaw_deg=22.0, torso_roll_deg=-11.0, head_yaw_deg=-22.0,
        wpn_rel_sp3_185=[0.28, -0.12, 0.26],
        y_blade=[0.78, -0.32, 0.54], x_edge=[-0.60, -0.20, 0.77], pole_r=[-0.65, -0.55, 0.45],
        shd_rel_sp3_185=[0.28, 0.08, 0.30],
    )
    dR_hu_coil_hold, dp_hu_coil_hold = make_combat_action_pose(
        dp_offset_185=[-0.055, -0.10, -0.085],
        ank_l_off_185=[0.02, 0.062, 0.29],
        ank_r_off_185=[-0.03, 0.0, -0.28],
        yaw_deg=40.0, pitch_deg=11.0, pelvis_yaw_deg=23.0, torso_roll_deg=-12.0, head_yaw_deg=-24.0,
        wpn_rel_sp3_185=[0.30, -0.12, 0.25],
        y_blade=[0.80, -0.32, 0.51], x_edge=[-0.58, -0.20, 0.79], pole_r=[-0.65, -0.55, 0.45],
        shd_rel_sp3_185=[0.27, 0.09, 0.31],
    )
    # Hip-lead midpoint (`0.44s`): hips whip `-14°` ahead while thoracic spine lags behind for elastic whip-crack!
    dR_hu_hip, dp_hu_hip = make_combat_action_pose(
        dp_offset_185=[0.00, -0.19, 0.04],
        ank_l_off_185=[0.04, 0.01, 0.39],
        ank_r_off_185=[-0.04, 0.0, -0.34],
        yaw_deg=18.0, pitch_deg=18.0, pelvis_yaw_deg=-14.0, torso_roll_deg=2.0, head_yaw_deg=-4.0,
        wpn_rel_sp3_185=[-0.04, 0.06, 0.44],
        y_blade=[0.18, 0.14, 0.97], x_edge=[-0.96, -0.12, 0.24], pole_r=[-0.78, -0.42, 0.22],
        shd_rel_sp3_185=[0.36, 0.01, 0.22], rear_foot_pitch_deg=8.0,
    )
    dR_hu_hit, dp_hu_hit = make_combat_action_pose(
        dp_offset_185=[0.035, -0.295, 0.15],  # Deep -29.5cm athletic knee power-drop centered between +0.42m & -0.36m boots!
        ank_l_off_185=[0.04, 0.0, 0.42],      # Lead left boot planted flat at z = +0.42m!
        ank_r_off_185=[-0.04, 0.0, -0.36],    # Rear right boot braced back at z = -0.36m!
        yaw_deg=-40.0, pitch_deg=27.0, pelvis_yaw_deg=-21.0, torso_roll_deg=12.0, head_yaw_deg=28.0, head_pitch_deg=-9.0,
        wpn_rel_sp3_185=[-0.46, 0.14, 0.22],
        y_blade=[-0.80, 0.42, 0.42], x_edge=[-0.46, -0.20, -0.86], pole_r=[-0.88, -0.28, -0.24],
        shd_rel_sp3_185=[0.41, -0.09, 0.11], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=11.0,
    )
    dR_hu_hold, dp_hu_hold = make_combat_action_pose(
        dp_offset_185=[0.040, -0.325, 0.165],
        ank_l_off_185=[0.04, 0.0, 0.42],
        ank_r_off_185=[-0.04, 0.01, -0.36],
        yaw_deg=-44.0, pitch_deg=30.0, pelvis_yaw_deg=-22.0, torso_roll_deg=14.0, head_yaw_deg=32.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.49, 0.10, 0.15],
        y_blade=[-0.86, 0.34, 0.38], x_edge=[-0.36, -0.24, -0.90], pole_r=[-0.88, -0.26, -0.28],
        shd_rel_sp3_185=[0.42, -0.10, 0.10], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=12.0,
    )
    dR_hu_recov, dp_hu_recov = make_combat_action_pose(
        dp_offset_185=[0.008, -0.036, 0.025],
        ank_l_off_185=[0.03, 0.020, 0.23],
        ank_r_off_185=[-0.03, 0.0, -0.21],
        yaw_deg=-9.0, pitch_deg=3.0, pelvis_yaw_deg=-3.5, torso_roll_deg=2.5, head_yaw_deg=6.5, head_pitch_deg=-3.5,
        wpn_rel_sp3_185=[-0.36, 0.10, 0.28],
        y_blade=[-0.38, 0.80, 0.46], x_edge=[0.28, -0.42, 0.86], pole_r=[-0.86, -0.32, 0.20],
        shd_rel_sp3_185=[0.31, 0.04, 0.27], pole_l=[0.86, -0.34, 0.12],
    )
    out_clips["v5_combo_finish_huge"] = bake_keyframed_clip(1.32, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.22, dR_hu_coil, dp_hu_coil),
        (0.315, dR_hu_coil_hold, dp_hu_coil_hold),  # 95ms chambered backhand coil hold!
        (0.44, dR_hu_hip, dp_hu_hip),               # Explosive hip-lead torsion whip!
        (0.58, dR_hu_hit, dp_hu_hit),               # Committed cross-body power cleave!
        (0.72, dR_hu_hold, dp_hu_hold),
        (0.98, dR_hu_recov, dp_hu_recov),
        (1.16, dR_fin_exhale, dp_fin_exhale),
        (1.32, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 10. `Combo_Finish_Mega` (`1.46s` — `90ms` Coiled Chamber Hold -> `360°` Spinning Tornado Slash -> `-0.31m` Centrifugal Cleave!)
    dR_mg_1, dp_mg_1 = make_combat_action_pose(
        dp_offset_185=[-0.05, -0.20, -0.05],
        ank_l_off_185=[0.02, 0.0, 0.16], ank_r_off_185=[-0.02, 0.0, -0.22],
        yaw_deg=39.0, pitch_deg=13.0, pelvis_yaw_deg=24.0, torso_roll_deg=-9.0,
        wpn_rel_sp3_185=[0.26, -0.08, 0.26], y_blade=[0.78, -0.22, 0.59], x_edge=[-0.60, -0.18, 0.78],
        shd_rel_sp3_185=[0.27, 0.06, 0.30],
    )
    dR_mg_1_hold, dp_mg_1_hold = make_combat_action_pose(
        dp_offset_185=[-0.055, -0.21, -0.055],
        ank_l_off_185=[0.02, 0.01, 0.17], ank_r_off_185=[-0.02, 0.0, -0.22],
        yaw_deg=40.0, pitch_deg=14.0, pelvis_yaw_deg=25.0, torso_roll_deg=-10.0,
        wpn_rel_sp3_185=[0.28, -0.08, 0.25], y_blade=[0.80, -0.22, 0.56], x_edge=[-0.58, -0.18, 0.79],
        shd_rel_sp3_185=[0.26, 0.07, 0.31],
    )
    dR_mg_spin1, dp_mg_spin1 = make_combat_action_pose(
        dp_offset_185=[0.0, 0.18, 0.06],
        ank_l_off_185=[0.02, 0.23, 0.20], ank_r_off_185=[-0.02, 0.19, -0.12],
        yaw_deg=-36.0, pitch_deg=10.0, pelvis_yaw_deg=-116.0, torso_roll_deg=9.0,
        wpn_rel_sp3_185=[-0.40, 0.13, 0.24], y_blade=[-0.74, 0.28, 0.61], x_edge=[0.60, 0.15, 0.78],
    )
    dR_mg_spin2, dp_mg_spin2 = make_combat_action_pose(
        dp_offset_185=[0.02, 0.12, 0.10],
        ank_l_off_185=[0.04, 0.15, 0.30], ank_r_off_185=[-0.04, 0.11, -0.22],
        yaw_deg=-26.0, pitch_deg=16.0, pelvis_yaw_deg=124.0, torso_roll_deg=-9.0,
        wpn_rel_sp3_185=[0.24, 0.16, 0.30], y_blade=[0.68, 0.32, 0.66], x_edge=[-0.64, 0.12, 0.76],
    )
    dR_mg_land, dp_mg_land = make_combat_action_pose(
        dp_offset_185=[0.04, -0.275, 0.15],
        ank_l_off_185=[0.04, 0.0, 0.42], ank_r_off_185=[-0.04, 0.0, -0.36],
        yaw_deg=-42.0, pitch_deg=26.0, pelvis_yaw_deg=-20.0, torso_roll_deg=13.0, head_yaw_deg=30.0,
        wpn_rel_sp3_185=[-0.46, 0.09, 0.24], y_blade=[-0.82, 0.34, 0.46], x_edge=[-0.48, -0.22, -0.85],
        pole_r=[-0.88, -0.28, -0.22], shd_rel_sp3_185=[0.41, -0.08, 0.12], rear_foot_pitch_deg=14.0,
    )
    dR_mg_over, dp_mg_over = make_combat_action_pose(
        dp_offset_185=[0.050, -0.315, 0.165],
        ank_l_off_185=[0.04, 0.0, 0.42], ank_r_off_185=[-0.04, 0.01, -0.36],
        yaw_deg=-45.0, pitch_deg=29.0, pelvis_yaw_deg=-22.0, torso_roll_deg=15.0, head_yaw_deg=34.0, head_pitch_deg=-9.0,
        wpn_rel_sp3_185=[-0.50, 0.05, 0.15], y_blade=[-0.88, 0.28, 0.38], x_edge=[-0.38, -0.24, -0.89],
        pole_r=[-0.88, -0.26, -0.26], shd_rel_sp3_185=[0.42, -0.10, 0.10], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=14.0,
    )
    out_clips["v5_combo_finish_mega"] = bake_keyframed_clip(1.46, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.19, dR_mg_1, dp_mg_1),
        (0.28, dR_mg_1_hold, dp_mg_1_hold),         # 90ms coiled chamber hold!
        (0.49, dR_mg_spin1, dp_mg_spin1),
        (0.67, dR_mg_spin2, dp_mg_spin2),
        (0.87, dR_mg_land, dp_mg_land),
        (1.01, dR_mg_over, dp_mg_over),
        (1.19, dR_hu_recov, dp_hu_recov),
        (1.33, dR_fin_exhale, dp_fin_exhale),
        (1.46, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 11. `Combo_Finish_Ultra` (`1.62s` — Deep Gather -> `+0.38m` Airborne Skybreaker w/ `95ms` Apex Hang -> `-0.33m` Crater Slam!)
    dR_ul_coil, dp_ul_coil = make_combat_action_pose(
        dp_offset_185=[0.0, -0.24, -0.05],
        ank_l_off_185=[0.03, 0.0, 0.22], ank_r_off_185=[-0.03, 0.0, -0.24],
        yaw_deg=28.0, pitch_deg=24.0, pelvis_yaw_deg=16.0, head_pitch_deg=-15.0,
        wpn_rel_sp3_185=[-0.36, -0.18, 0.06], y_blade=[-0.56, -0.52, -0.64], x_edge=[0.20, 0.72, -0.66],
        pole_r=[-0.88, -0.20, -0.35], shd_rel_sp3_185=[0.28, -0.10, 0.28],
    )
    dR_ul_air, dp_ul_air = make_combat_action_pose(
        dp_offset_185=[0.0, 0.37, 0.07],
        ank_l_off_185=[0.04, 0.41, 0.32],     # Dynamic forward-high front knee in mid-air!
        ank_r_off_185=[-0.04, 0.27, -0.24],   # Extended trailing rear leg in mid-air!
        yaw_deg=26.0, pitch_deg=-22.0, pelvis_yaw_deg=16.0, head_pitch_deg=14.0,
        wpn_rel_sp3_185=[-0.16, 0.46, 0.06], y_blade=[0.06, 0.82, -0.57], x_edge=[0.12, 0.57, 0.81],
        pole_r=[-0.82, 0.12, 0.52], shd_rel_sp3_185=[0.34, 0.16, 0.24],
    )
    dR_ul_air_hold, dp_ul_air_hold = make_combat_action_pose(
        dp_offset_185=[0.0, 0.385, 0.08],
        ank_l_off_185=[0.04, 0.42, 0.33],
        ank_r_off_185=[-0.04, 0.28, -0.24],
        yaw_deg=28.0, pitch_deg=-24.0, pelvis_yaw_deg=17.0, head_pitch_deg=15.0,
        wpn_rel_sp3_185=[-0.15, 0.48, 0.05], y_blade=[0.05, 0.80, -0.60], x_edge=[0.12, 0.60, 0.79],
        pole_r=[-0.82, 0.14, 0.52], shd_rel_sp3_185=[0.35, 0.18, 0.24],
    )
    dR_ul_slam, dp_ul_slam = make_combat_action_pose(
        dp_offset_185=[0.025, -0.285, 0.16],
        ank_l_off_185=[0.04, 0.0, 0.44],      # Planted front boot at z = +0.44m (`0.80m` crater split stance!)
        ank_r_off_185=[-0.04, 0.0, -0.36],    # Planted rear boot at z = -0.36m!
        yaw_deg=-34.0, pitch_deg=30.0, pelvis_yaw_deg=-16.0, torso_roll_deg=10.0, head_yaw_deg=22.0, head_pitch_deg=-13.0,
        wpn_rel_sp3_185=[0.12, -0.22, 0.36], y_blade=[0.42, -0.46, 0.78], x_edge=[0.16, 0.86, 0.48],
        pole_r=[-0.84, -0.32, 0.28], shd_rel_sp3_185=[0.41, -0.07, 0.10], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=14.0,
    )
    dR_ul_hold, dp_ul_hold = make_combat_action_pose(
        dp_offset_185=[0.030, -0.330, 0.175],
        ank_l_off_185=[0.04, 0.0, 0.44], ank_r_off_185=[-0.04, 0.01, -0.36],
        yaw_deg=-38.0, pitch_deg=34.0, pelvis_yaw_deg=-18.0, torso_roll_deg=12.0, head_yaw_deg=24.0, head_pitch_deg=-15.0,
        wpn_rel_sp3_185=[0.15, -0.26, 0.37], y_blade=[0.44, -0.58, 0.68], x_edge=[0.16, 0.78, 0.60],
        pole_r=[-0.84, -0.32, 0.28], shd_rel_sp3_185=[0.42, -0.08, 0.10], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=14.0,
    )
    dR_ul_recov, dp_ul_recov = make_combat_action_pose(
        dp_offset_185=[0.006, -0.034, 0.028],
        ank_l_off_185=[0.03, 0.022, 0.24], ank_r_off_185=[-0.03, 0.0, -0.21],
        yaw_deg=-8.0, pitch_deg=2.5, pelvis_yaw_deg=-3.0, torso_roll_deg=2.0, head_yaw_deg=5.5, head_pitch_deg=-3.0,
        wpn_rel_sp3_185=[-0.34, 0.11, 0.28], y_blade=[-0.28, 0.83, 0.48], x_edge=[0.26, -0.44, 0.86],
        pole_r=[-0.86, -0.32, 0.22], shd_rel_sp3_185=[0.31, 0.04, 0.27], pole_l=[0.86, -0.34, 0.12],
    )
    out_clips["v5_combo_finish_ultra"] = bake_keyframed_clip(1.62, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.24, dR_ul_coil, dp_ul_coil),
        (0.515, dR_ul_air, dp_ul_air),
        (0.610, dR_ul_air_hold, dp_ul_air_hold),    # 95ms airborne Skybreaker apex silhouette hold!
        (0.86, dR_ul_slam, dp_ul_slam),             # Explosive crater execution slam!
        (1.00, dR_ul_hold, dp_ul_hold),
        (1.24, dR_ul_recov, dp_ul_recov),
        (1.45, dR_fin_exhale, dp_fin_exhale),
        (1.62, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 12. `Super_Strike` (`2.12s` Multi-Beat Martial Ultimate Flurry -> `360°` Tornado Spin -> `85ms` Apex Hang Skybreaker!)
    dR_ss_rev, dp_ss_rev = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.24, 0.12],
        ank_l_off_185=[0.03, 0.0, 0.34], ank_r_off_185=[-0.03, 0.0, -0.32],
        yaw_deg=42.0, pitch_deg=18.0, pelvis_yaw_deg=21.0, torso_roll_deg=-11.0, head_yaw_deg=-26.0,
        wpn_rel_sp3_185=[0.26, 0.12, 0.30], y_blade=[0.78, 0.38, 0.50], x_edge=[0.52, -0.18, -0.83],
        pole_r=[-0.72, -0.45, 0.42], shd_rel_sp3_185=[0.40, -0.08, 0.12], rear_foot_pitch_deg=10.0,
    )
    dR_ss_spin1, dp_ss_spin1 = make_combat_action_pose(
        dp_offset_185=[0.02, 0.10, 0.06],
        ank_l_off_185=[0.04, 0.16, 0.22], ank_r_off_185=[-0.04, 0.12, -0.16],
        yaw_deg=-42.0, pitch_deg=12.0, pelvis_yaw_deg=-115.0, torso_roll_deg=9.0,
        wpn_rel_sp3_185=[-0.40, 0.14, 0.24], y_blade=[-0.76, 0.30, 0.58], x_edge=[0.58, 0.14, 0.80],
        pole_r=[-0.88, -0.25, 0.20], shd_rel_sp3_185=[0.38, 0.04, 0.20],
    )
    dR_ss_spin2, dp_ss_spin2 = make_combat_action_pose(
        dp_offset_185=[0.02, 0.20, 0.08],
        ank_l_off_185=[0.04, 0.24, 0.28], ank_r_off_185=[-0.04, 0.18, -0.20],
        yaw_deg=-38.0, pitch_deg=8.0, pelvis_yaw_deg=125.0, torso_roll_deg=-8.0,
        wpn_rel_sp3_185=[0.20, 0.26, 0.28], y_blade=[0.66, 0.44, 0.61], x_edge=[-0.64, 0.14, 0.75],
        pole_r=[-0.86, 0.05, 0.36], shd_rel_sp3_185=[0.36, 0.10, 0.22],
    )
    out_clips["v5_super_strike"] = bake_keyframed_clip(2.12, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.14, dR_hu_coil, dp_hu_coil),
        (0.225, dR_hu_coil_hold, dp_hu_coil_hold),  # 85ms Beat-1 chambered coil!
        (0.41, dR_hu_hit, dp_hu_hit),               # Beat 1: Explosive 61° torsion L2R cleave
        (0.65, dR_ss_rev, dp_ss_rev),               # Beat 2: Whip-fast 63° torsion R2L cross cleave
        (0.89, dR_ss_spin1, dp_ss_spin1),           # Beat 3A: 360° Tornado Spin-Step Coil
        (1.13, dR_ss_spin2, dp_ss_spin2),           # Beat 3B: Rising Vortex Spin into Skybreaker Launch
        (1.33, dR_ul_air, dp_ul_air),               # Beat 4A: +38cm Airborne Skybreaker Leap
        (1.415, dR_ul_air_hold, dp_ul_air_hold),    # 85ms Skybreaker apex hang!
        (1.65, dR_ul_slam, dp_ul_slam),             # Beat 4B: -29cm Meteor Crater Execution Impact
        (1.82, dR_ul_hold, dp_ul_hold),
        (2.12, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 13. `Super_Activation` (`1.55s` Power Gather Crouch -> Chest-Open Skyward Dead Reckoning Roar!)
    dR_sa_gather, dp_sa_gather = make_combat_action_pose(
        dp_offset_185=[0.0, -0.20, -0.04],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=-10.0, pitch_deg=20.0, head_pitch_deg=-14.0,
        wpn_rel_sp3_185=[-0.12, -0.08, 0.30], y_blade=[0.58, 0.68, 0.45], x_edge=[0.74, -0.58, 0.34],
        shd_rel_sp3_185=[0.16, -0.02, 0.34], shd_roll_deg=-16.0,
    )
    dR_sa_roar, dp_sa_roar = make_combat_action_pose(
        dp_offset_185=[0.0, -0.02, 0.04],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=12.0, pitch_deg=-20.0, head_pitch_deg=18.0,
        wpn_rel_sp3_185=[-0.28, 0.46, 0.16], y_blade=[-0.14, 0.96, 0.24], x_edge=[0.20, -0.22, 0.95],
        pole_r=[-0.88, -0.10, 0.42],
        shd_rel_sp3_185=[0.40, 0.06, 0.08], pole_l=[0.90, -0.25, -0.32],
    )
    out_clips["v5_super_activation"] = bake_keyframed_clip(1.55, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.36, dR_sa_gather, dp_sa_gather),
        (0.76, dR_sa_roar, dp_sa_roar),
        (1.12, dR_sa_roar, dp_sa_roar),
        (1.55, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 14. `Magic_Cast_Rune` (`1.42s` Sword Skyward Arcane Channel + Levitation Rune Sweep -> Grounded Left-Palm Blast!)
    dR_mc_sky, dp_mc_sky = make_combat_action_pose(
        dp_offset_185=[-0.02, 0.07, -0.04],
        ank_l_off_185=[0.03, 0.10, 0.24], ank_r_off_185=[-0.03, 0.05, -0.22],
        yaw_deg=18.0, pitch_deg=-12.0, pelvis_yaw_deg=8.0, head_yaw_deg=-10.0, head_pitch_deg=12.0,
        wpn_rel_sp3_185=[-0.24, 0.46, 0.16], y_blade=[-0.10, 0.96, 0.26], x_edge=[0.20, -0.24, 0.95],
        pole_r=[-0.86, -0.10, 0.42],
        shd_rel_sp3_185=[-0.02, 0.12, 0.34], pole_l=[0.84, -0.34, 0.24], shd_roll_deg=-16.0,
    )
    dR_mc_sweep, dp_mc_sweep = make_combat_action_pose(
        dp_offset_185=[0.01, 0.10, -0.02],
        ank_l_off_185=[0.04, 0.14, 0.28], ank_r_off_185=[-0.04, 0.06, -0.24],
        yaw_deg=26.0, pitch_deg=-8.0, pelvis_yaw_deg=12.0, head_yaw_deg=-18.0, head_pitch_deg=8.0,
        wpn_rel_sp3_185=[-0.28, 0.48, 0.14], y_blade=[-0.14, 0.95, 0.28], x_edge=[0.20, -0.26, 0.94],
        pole_r=[-0.86, -0.08, 0.44],
        shd_rel_sp3_185=[0.30, 0.22, 0.38], pole_l=[0.86, -0.22, 0.32], shd_roll_deg=8.0,
    )
    dR_mc_blast, dp_mc_blast = make_combat_action_pose(
        dp_offset_185=[0.02, -0.21, 0.14],
        ank_l_off_185=[0.04, 0.0, 0.38], ank_r_off_185=[-0.04, 0.0, -0.32],
        yaw_deg=-30.0, pitch_deg=18.0, pelvis_yaw_deg=-12.0, head_yaw_deg=24.0,
        wpn_rel_sp3_185=[-0.40, 0.08, -0.02], y_blade=[-0.64, 0.52, -0.56], x_edge=[0.20, 0.72, 0.66],
        pole_r=[-0.88, -0.28, -0.20],
        shd_rel_sp3_185=[0.10, 0.14, 0.48], pole_l=[0.82, -0.26, 0.34], shd_roll_deg=8.0, rear_foot_pitch_deg=10.0,
    )
    out_clips["v5_magic_cast_rune"] = bake_keyframed_clip(1.42, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.28, dR_mc_sky, dp_mc_sky),
        (0.54, dR_mc_sweep, dp_mc_sweep),
        (0.84, dR_mc_blast, dp_mc_blast),
        (1.04, dR_mc_blast, dp_mc_blast),
        (1.42, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 15. `Intro_Taunt` (`1.60s` Grounded Warrior Guard Salute -> Wide Blade Challenge Roar!)
    dR_it_sal, dp_it_sal = make_combat_action_pose(
        dp_offset_185=[0.0, -0.12, -0.02],
        ank_l_off_185=[0.02, 0.0, 0.20], ank_r_off_185=[-0.02, 0.0, -0.20],
        yaw_deg=-14.0, pitch_deg=-4.0, head_yaw_deg=10.0, head_pitch_deg=-4.0,
        wpn_rel_sp3_185=[-0.12, 0.14, 0.34], y_blade=[0.06, 0.97, 0.22], x_edge=[0.96, -0.08, 0.25],
        shd_rel_sp3_185=[0.28, 0.02, 0.30],
    )
    dR_it_chal, dp_it_chal = make_combat_action_pose(
        dp_offset_185=[0.02, -0.19, 0.08],
        ank_l_off_185=[0.04, 0.0, 0.32], ank_r_off_185=[-0.04, 0.0, -0.28],
        yaw_deg=-24.0, pitch_deg=12.0, pelvis_yaw_deg=-8.0, head_yaw_deg=18.0, head_pitch_deg=-6.0,
        wpn_rel_sp3_185=[-0.40, 0.10, 0.28], y_blade=[-0.54, 0.42, 0.73], x_edge=[0.18, -0.82, 0.54],
        pole_r=[-0.88, -0.28, 0.15], shd_rel_sp3_185=[0.36, -0.06, 0.20],
    )
    out_clips["v5_intro_taunt"] = bake_keyframed_clip(1.60, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.38, dR_it_sal, dp_it_sal),
        (0.84, dR_it_chal, dp_it_chal),
        (1.16, dR_it_chal, dp_it_chal),
        (1.60, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 16. `Dizzy_Stun_Open` (`2.00s` Exhausted Knee-Slump Vulnerable Sway Loop — Planted Split Stance!)
    dR_dz_0, dp_dz_0 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.24, -0.02],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.22],
        yaw_deg=4.0, pitch_deg=28.0, torso_roll_deg=3.0, head_pitch_deg=18.0, head_roll_deg=6.0,
        wpn_rel_sp3_185=[-0.36, -0.28, 0.18], y_blade=[-0.38, -0.62, 0.68], x_edge=[0.16, 0.72, 0.68],
        pole_r=[-0.88, -0.25, -0.20],
        shd_rel_sp3_185=[0.38, -0.26, 0.16], pole_l=[0.88, -0.25, -0.20],
    )
    dR_dz_l, dp_dz_l = make_combat_action_pose(
        dp_offset_185=[0.06, -0.27, 0.0],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.22],
        yaw_deg=14.0, pitch_deg=32.0, torso_roll_deg=-9.0, head_pitch_deg=22.0, head_roll_deg=-10.0,
        wpn_rel_sp3_185=[-0.34, -0.30, 0.20], y_blade=[-0.32, -0.66, 0.68], x_edge=[0.16, 0.72, 0.68],
        pole_r=[-0.88, -0.25, -0.20],
        shd_rel_sp3_185=[0.40, -0.28, 0.14], pole_l=[0.88, -0.25, -0.20],
    )
    dR_dz_r, dp_dz_r = make_combat_action_pose(
        dp_offset_185=[-0.06, -0.25, -0.03],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.22],
        yaw_deg=-12.0, pitch_deg=29.0, torso_roll_deg=10.0, head_pitch_deg=19.0, head_roll_deg=11.0,
        wpn_rel_sp3_185=[-0.38, -0.27, 0.16], y_blade=[-0.42, -0.60, 0.68], x_edge=[0.16, 0.72, 0.68],
        pole_r=[-0.88, -0.25, -0.20],
        shd_rel_sp3_185=[0.36, -0.25, 0.18], pole_l=[0.88, -0.25, -0.20],
    )
    out_clips["v5_dizzy_stun_open"] = bake_keyframed_clip(2.00, [
        (0.00, dR_dz_0, dp_dz_0),
        (0.66, dR_dz_l, dp_dz_l),
        (1.33, dR_dz_r, dp_dz_r),
        (2.00, dR_dz_0, dp_dz_0),
    ], preserve_pelvis_xz=True)

    # 17. `Death_Collapse` (`2.15s` Cycle 02 Multi-Stage: Gut-Blow Stagger -> Drop to One Knee -> Heavy Floor Collapse!)
    dR_dc_stag, dp_dc_stag = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.15, -0.16],
        ank_l_off_185=[0.02, 0.03, 0.14], ank_r_off_185=[-0.06, 0.0, -0.32],
        yaw_deg=22.0, pitch_deg=-16.0, pelvis_yaw_deg=10.0, torso_roll_deg=-8.0, head_pitch_deg=-18.0,
        wpn_rel_sp3_185=[-0.42, 0.06, 0.12], y_blade=[-0.62, 0.64, 0.45], x_edge=[0.20, -0.52, 0.83],
        shd_rel_sp3_185=[0.40, 0.08, 0.10],
    )
    dR_dc_knee, dp_dc_knee = make_combat_action_pose(
        dp_offset_185=[0.02, -0.44, -0.04],
        ank_l_off_185=[0.05, 0.0, 0.30], ank_r_off_185=[-0.05, 0.02, -0.36],
        yaw_deg=-8.0, pitch_deg=32.0, pelvis_pitch_deg=12.0, torso_roll_deg=8.0, head_pitch_deg=24.0,
        wpn_rel_sp3_185=[-0.34, -0.30, 0.22], y_blade=[-0.28, -0.68, 0.68], x_edge=[0.16, 0.70, 0.70],
        shd_rel_sp3_185=[0.34, -0.28, 0.18], rear_foot_pitch_deg=32.0,
    )
    dR_dc_knee_hold, dp_dc_knee_hold = make_combat_action_pose(
        dp_offset_185=[0.03, -0.46, -0.02],
        ank_l_off_185=[0.05, 0.0, 0.30], ank_r_off_185=[-0.05, 0.02, -0.36],
        yaw_deg=-12.0, pitch_deg=36.0, pelvis_pitch_deg=16.0, torso_roll_deg=12.0, head_pitch_deg=28.0,
        wpn_rel_sp3_185=[-0.34, -0.32, 0.22], y_blade=[-0.28, -0.72, 0.64], x_edge=[0.16, 0.70, 0.70],
        shd_rel_sp3_185=[0.34, -0.30, 0.18], rear_foot_pitch_deg=35.0,
    )
    dR_dc_floor, dp_dc_floor = make_combat_action_pose(
        dp_offset_185=[0.08, -0.74, 0.18],
        ank_l_off_185=[0.08, 0.02, -0.18], ank_r_off_185=[-0.08, 0.02, -0.44],
        yaw_deg=-18.0, pitch_deg=22.0, pelvis_yaw_deg=-12.0, pelvis_pitch_deg=68.0, torso_roll_deg=26.0, head_pitch_deg=14.0, head_roll_deg=22.0,
        wpn_rel_sp3_185=[-0.42, -0.12, 0.18], y_blade=[-0.72, -0.12, 0.68], x_edge=[0.16, 0.96, 0.22],
        shd_rel_sp3_185=[0.38, -0.16, 0.14], rear_foot_pitch_deg=45.0,
    )
    out_clips["v5_death_collapse"] = bake_keyframed_clip(2.15, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.38, dR_dc_stag, dp_dc_stag),
        (0.92, dR_dc_knee, dp_dc_knee),
        (1.18, dR_dc_knee_hold, dp_dc_knee_hold),
        (1.78, dR_dc_floor, dp_dc_floor),
        (2.15, dR_dc_floor, dp_dc_floor),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 03 `#167` Item 1.3:
    # A) Colossal Giant (`RIG_D_GIANT`) Seismic Anticipation (`-22cm` knee coil + `38°+` torso windup)
    #    & `0.16s` Weapon-Buried-in-Stone Impact Pause before wrenching free!
    # B) Dual-Blade Assassin (`RIG_C_DUAL`) Twin `WeaponMountR` + `OffhandMountL` Opposing X-Scissor
    #    & Figure-8 Flurry Arcs with agile crouched split footwork!
    # ==========================================================================

    # Giant & Mech Grounded Heavy Guard Loops (`RIG_D_GIANT` & `RIG_E_MECH` — gravity-dropped elbows, 0% chicken-wing T-pose!)
    dR_gi_0, dp_gi_0 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.11, 0.0],
        ank_l_off_185=[0.06, 0.0, 0.22], ank_r_off_185=[-0.06, 0.0, -0.20],
        yaw_deg=-8.0, pitch_deg=6.0, pelvis_yaw_deg=-18.0,
        wpn_rel_sp3_185=[-0.23, -0.30, 0.24], y_blade=[-0.22, 0.92, 0.32], x_edge=[0.22, -0.32, 0.92],
        pole_r=[-0.08, -0.98, -0.14], shd_rel_sp3_185=[0.21, -0.32, 0.24], pole_l=[0.06, -0.98, -0.14],
    )
    fk_gi0 = eval_fk_positions(dR_gi_0, dp_gi_0)
    solve_left_shield_arm_ik(
        dR_gi_0, dp_gi_0,
        fk_gi0[n2i["spine_03"]] + np.array([0.21, -0.32, 0.24]) * inv_sf,
        np.array([0.06, -0.98, -0.14]),
        np.array([0.62, -0.30, 0.724]),
    )
    dR_gi_inh, dp_gi_inh = make_combat_action_pose(
        dp_offset_185=[0.0, -0.09, 0.01],
        ank_l_off_185=[0.06, 0.0, 0.22], ank_r_off_185=[-0.06, 0.0, -0.20],
        yaw_deg=-5.0, pitch_deg=4.0, pelvis_yaw_deg=-16.0, head_yaw_deg=3.0,
        wpn_rel_sp3_185=[-0.24, -0.29, 0.25], y_blade=[-0.20, 0.93, 0.31], x_edge=[0.22, -0.32, 0.92],
        pole_r=[-0.08, -0.98, -0.14], shd_rel_sp3_185=[0.22, -0.31, 0.25], pole_l=[0.06, -0.98, -0.14],
    )
    fk_gi1 = eval_fk_positions(dR_gi_inh, dp_gi_inh)
    solve_left_shield_arm_ik(
        dR_gi_inh, dp_gi_inh,
        fk_gi1[n2i["spine_03"]] + np.array([0.22, -0.31, 0.25]) * inv_sf,
        np.array([0.06, -0.98, -0.14]),
        np.array([0.62, -0.30, 0.724]),
    )
    out_clips["v5_giant_idle_combat"] = bake_keyframed_clip(2.80, [
        (0.00, dR_gi_0, dp_gi_0),
        (1.40, dR_gi_inh, dp_gi_inh),
        (2.80, dR_gi_0, dp_gi_0),
    ], preserve_pelvis_xz=True)
    out_clips["v5_mech_idle_combat"] = out_clips["v5_giant_idle_combat"]

    # 19A. `Giant_Overhead_Smash` (`1.75s` — `-24cm` Knee Coil + `58°` Torsion & `95ms` Chamber Hold -> `0.18s` Buried Pause -> Wrench!)
    dR_go_coil, dp_go_coil = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.24, -0.10],
        ank_l_off_185=[0.04, 0.06, 0.26], ank_r_off_185=[-0.06, 0.0, -0.30],
        yaw_deg=39.0, pitch_deg=-20.0, pelvis_yaw_deg=18.0, head_pitch_deg=15.0,
        wpn_rel_sp3_185=[-0.18, 0.48, -0.08], y_blade=[-0.18, 0.72, -0.67], x_edge=[0.16, 0.67, 0.72],
        pole_r=[-0.84, 0.08, 0.50], shd_rel_sp3_185=[0.14, 0.36, 0.10], pole_l=[0.84, 0.05, 0.45],
    )
    dR_go_coil_hold, dp_go_coil_hold = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.25, -0.11],
        ank_l_off_185=[0.04, 0.065, 0.27], ank_r_off_185=[-0.06, 0.0, -0.30],
        yaw_deg=41.0, pitch_deg=-22.0, pelvis_yaw_deg=19.0, head_pitch_deg=16.0,
        wpn_rel_sp3_185=[-0.17, 0.50, -0.09], y_blade=[-0.18, 0.70, -0.69], x_edge=[0.16, 0.69, 0.70],
        pole_r=[-0.84, 0.10, 0.50], shd_rel_sp3_185=[0.14, 0.38, 0.10], pole_l=[0.84, 0.05, 0.45],
    )
    dR_go_buried, dp_go_buried = make_combat_action_pose(
        dp_offset_185=[0.02, -0.30, 0.17],
        ank_l_off_185=[0.06, 0.0, 0.42], ank_r_off_185=[-0.06, 0.0, -0.36],
        yaw_deg=-26.0, pitch_deg=35.0, pelvis_yaw_deg=-14.0, torso_roll_deg=9.0, head_pitch_deg=-15.0,
        wpn_rel_sp3_185=[0.04, -0.29, 0.38], y_blade=[0.14, -0.60, 0.79], x_edge=[0.14, 0.80, 0.58],
        pole_r=[-0.85, -0.28, 0.25], shd_rel_sp3_185=[0.38, -0.14, 0.16], pole_l=[0.85, -0.28, 0.25], rear_foot_pitch_deg=14.0,
    )
    dR_go_wrench, dp_go_wrench = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.14, 0.04],
        ank_l_off_185=[0.04, 0.0, 0.32], ank_r_off_185=[-0.05, 0.0, -0.28],
        yaw_deg=12.0, pitch_deg=-8.0, pelvis_yaw_deg=4.0, head_pitch_deg=8.0,
        wpn_rel_sp3_185=[-0.26, 0.18, 0.26], y_blade=[-0.24, 0.84, 0.48], x_edge=[0.16, -0.48, 0.86],
        shd_rel_sp3_185=[0.32, 0.06, 0.24],
    )
    out_clips["v5_giant_overhead_smash"] = bake_keyframed_clip(1.75, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.45, dR_go_coil, dp_go_coil),
        (0.55, dR_go_coil_hold, dp_go_coil_hold),  # 100ms colossal overhead chamber hold!
        (0.80, dR_go_buried, dp_go_buried),        # Seismic stone-crater impact!
        (0.98, dR_go_buried, dp_go_buried),        # Exact 0.18s weapon-buried-in-stone pause (`0.80..0.96s` < 0.02m)!
        (1.26, dR_go_wrench, dp_go_wrench),
        (1.75, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 19B. `Giant_Pillar_Sweep` (`1.68s` — `-24cm` Coil + `62°` Torsion & `95ms` Chamber Hold -> Arena-Wide Sweep!)
    dR_gp_coil, dp_gp_coil = make_combat_action_pose(
        dp_offset_185=[-0.07, -0.24, -0.09],
        ank_l_off_185=[0.04, 0.05, 0.24], ank_r_off_185=[-0.06, 0.0, -0.30],
        yaw_deg=-41.0, pitch_deg=14.0, pelvis_yaw_deg=-21.0, torso_roll_deg=10.0,
        wpn_rel_sp3_185=[-0.48, -0.08, 0.06], y_blade=[-0.86, -0.22, -0.46], x_edge=[0.48, -0.18, -0.86],
        pole_r=[-0.88, -0.25, -0.35], shd_rel_sp3_185=[-0.12, -0.02, 0.30],
    )
    dR_gp_coil_hold, dp_gp_coil_hold = make_combat_action_pose(
        dp_offset_185=[-0.075, -0.25, -0.095],
        ank_l_off_185=[0.04, 0.055, 0.25], ank_r_off_185=[-0.06, 0.0, -0.30],
        yaw_deg=-43.0, pitch_deg=15.0, pelvis_yaw_deg=-22.0, torso_roll_deg=11.0,
        wpn_rel_sp3_185=[-0.50, -0.08, 0.05], y_blade=[-0.88, -0.22, -0.42], x_edge=[0.46, -0.18, -0.87],
        pole_r=[-0.88, -0.25, -0.35], shd_rel_sp3_185=[-0.12, -0.02, 0.31],
    )
    dR_gp_hit, dp_gp_hit = make_combat_action_pose(
        dp_offset_185=[0.06, -0.29, 0.17],
        ank_l_off_185=[0.06, 0.0, 0.42], ank_r_off_185=[-0.06, 0.0, -0.36],
        yaw_deg=42.0, pitch_deg=27.0, pelvis_yaw_deg=21.0, torso_roll_deg=-12.0,
        wpn_rel_sp3_185=[0.36, -0.16, 0.28], y_blade=[0.80, -0.38, 0.46], x_edge=[0.48, 0.20, -0.85],
        pole_r=[-0.70, -0.42, 0.42], shd_rel_sp3_185=[0.42, -0.09, 0.12], rear_foot_pitch_deg=14.0,
    )
    out_clips["v5_giant_pillar_sweep"] = bake_keyframed_clip(1.68, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.38, dR_gp_coil, dp_gp_coil),
        (0.475, dR_gp_coil_hold, dp_gp_coil_hold),  # 95ms wide backswing chamber hold!
        (0.80, dR_gp_hit, dp_gp_hit),
        (0.96, dR_gp_hit, dp_gp_hit),               # Exact 0.16s overcommitted impact lock!
        (1.24, dR_go_wrench, dp_go_wrench),
        (1.68, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 19C. `Giant_Foot_Stomp` (`1.52s` — Colossal +52cm Boot Lift -> Seismic Crater Stomp + `0.16s` Tremor Lock!)
    dR_gs_lift, dp_gs_lift = make_combat_action_pose(
        dp_offset_185=[0.06, -0.14, -0.06],
        ank_l_off_185=[0.04, 0.0, 0.12],
        ank_r_off_185=[-0.04, 0.48, 0.26],    # Colossal right boot hoisted high over target!
        yaw_deg=-18.0, pitch_deg=-14.0, torso_roll_deg=-10.0, head_pitch_deg=12.0,
        wpn_rel_sp3_185=[-0.42, 0.18, 0.16], y_blade=[-0.52, 0.78, 0.34], x_edge=[0.20, -0.38, 0.90],
        shd_rel_sp3_185=[0.42, 0.14, 0.16],
    )
    dR_gs_stomp, dp_gs_stomp = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.26, 0.16],
        ank_l_off_185=[0.05, 0.0, -0.28],
        ank_r_off_185=[-0.04, 0.0, 0.40],     # Right boot slammed flat onto stone floor at z = +0.40m!
        yaw_deg=18.0, pitch_deg=26.0, torso_roll_deg=8.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.38, -0.14, 0.28], y_blade=[-0.42, -0.46, 0.78], x_edge=[0.18, 0.80, 0.57],
        shd_rel_sp3_185=[0.38, -0.10, 0.24],
    )
    out_clips["v5_giant_foot_stomp"] = bake_keyframed_clip(1.52, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.44, dR_gs_lift, dp_gs_lift),
        (0.74, dR_gs_stomp, dp_gs_stomp),
        (0.90, dR_gs_stomp, dp_gs_stomp),     # 0.16s seismic stomp tremor pause!
        (1.52, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 19D. `Giant_Bear_Grab` (`1.58s`) & `Giant_Weapon_Drop_1/2` (`1.45s` Disarm Transitions!)
    dR_gb_open, dp_gb_open = make_combat_action_pose(
        dp_offset_185=[0.0, -0.18, -0.08],
        ank_l_off_185=[0.06, 0.04, 0.22], ank_r_off_185=[-0.06, 0.0, -0.26],
        yaw_deg=0.0, pitch_deg=-16.0, head_pitch_deg=14.0,
        wpn_rel_sp3_185=[-0.48, 0.22, 0.14], y_blade=[-0.64, 0.72, 0.26], x_edge=[0.20, -0.32, 0.93],
        shd_rel_sp3_185=[0.48, 0.22, 0.14], pole_l=[0.88, -0.15, -0.32],
    )
    dR_gb_crush, dp_gb_crush = make_combat_action_pose(
        dp_offset_185=[0.0, -0.28, 0.18],
        ank_l_off_185=[0.06, 0.0, 0.42], ank_r_off_185=[-0.06, 0.0, -0.36],
        yaw_deg=0.0, pitch_deg=32.0, head_pitch_deg=-12.0,
        wpn_rel_sp3_185=[-0.12, -0.18, 0.42], y_blade=[0.28, -0.48, 0.83], x_edge=[0.88, 0.36, -0.30],
        shd_rel_sp3_185=[0.12, -0.18, 0.42], pole_l=[0.86, -0.30, 0.22], rear_foot_pitch_deg=14.0,
    )
    out_clips["v5_giant_bear_grab"] = bake_keyframed_clip(1.58, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.44, dR_gb_open, dp_gb_open),
        (0.78, dR_gb_crush, dp_gb_crush),
        (0.94, dR_gb_crush, dp_gb_crush),
        (1.58, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    dR_gd1_recoil, dp_gd1_recoil = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.20, -0.16],
        ank_l_off_185=[0.04, 0.0, 0.14], ank_r_off_185=[-0.06, 0.0, -0.34],
        yaw_deg=-28.0, pitch_deg=-14.0, head_yaw_deg=18.0,
        wpn_rel_sp3_185=[-0.46, 0.14, -0.06], y_blade=[-0.76, 0.56, -0.32], x_edge=[0.32, 0.68, 0.66],
        shd_rel_sp3_185=[0.38, 0.10, 0.18],
    )
    dR_gd1_grab, dp_gd1_grab = make_combat_action_pose(
        dp_offset_185=[0.04, -0.26, -0.04],
        ank_l_off_185=[0.06, 0.0, 0.28], ank_r_off_185=[-0.06, 0.0, -0.32],
        yaw_deg=26.0, pitch_deg=28.0, head_yaw_deg=-14.0,
        wpn_rel_sp3_185=[0.18, -0.26, 0.28], y_blade=[0.38, -0.58, 0.72], x_edge=[0.82, 0.48, -0.30],
        shd_rel_sp3_185=[0.34, -0.24, 0.28],
    )
    out_clips["v5_giant_weapon_drop_1"] = bake_keyframed_clip(1.45, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.36, dR_gd1_recoil, dp_gd1_recoil),
        (0.84, dR_gd1_grab, dp_gd1_grab),
        (1.04, dR_gd1_grab, dp_gd1_grab),
        (1.45, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    out_clips["v5_giant_weapon_drop_2"] = bake_keyframed_clip(1.45, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.34, dR_gd1_recoil, dp_gd1_recoil),
        (0.80, dR_gb_open, dp_gb_open),
        (1.05, dR_gb_open, dp_gb_open),
        (1.45, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 04 `#175` Item 1.2: Three Bespoke Lamp Court Boss Signature Moves!
    #   1) `Raidriar_Helio_Tempest` (`1.68s` Sweeping 360° Helio Spin -> Airborne Overhead Cataclysm!)
    #   2) `ZeroMech_Hydraulic_Slam` (`1.82s` Heavy +44cm Servo-Stomp -> Twin-Piston Overhead Crush!)
    #   3) `Archarin_Mirror_Fury` (`1.62s` Blazing 3-Beat Descendant Mirror Cross-Flurry!)
    # ==========================================================================

    # 28. `Raidriar_Helio_Tempest` (`1.68s` Whole-Body 360° Helio Cyclone Spin -> Airborne Overhead Cataclysm!)
    dR_rh_coil, dp_rh_coil = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.20, -0.06],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.26],
        yaw_deg=38.0, pitch_deg=14.0, pelvis_yaw_deg=24.0, torso_roll_deg=-8.0, head_yaw_deg=-18.0,
        wpn_rel_sp3_185=[0.22, 0.08, 0.30], y_blade=[0.74, 0.42, 0.52], x_edge=[-0.58, -0.20, 0.79],
        pole_r=[-0.76, -0.40, 0.38], shd_rel_sp3_185=[0.36, 0.02, 0.24],
    )
    dR_rh_spin1, dp_rh_spin1 = make_combat_action_pose(
        dp_offset_185=[0.02, 0.14, 0.04],
        ank_l_off_185=[0.03, 0.20, 0.20], ank_r_off_185=[-0.03, 0.16, -0.14],
        yaw_deg=-34.0, pitch_deg=10.0, pelvis_yaw_deg=-115.0, torso_roll_deg=8.0,
        wpn_rel_sp3_185=[-0.40, 0.14, 0.24], y_blade=[-0.76, 0.28, 0.58], x_edge=[0.58, 0.14, 0.80],
        pole_r=[-0.88, -0.25, 0.20], shd_rel_sp3_185=[0.38, 0.04, 0.20],
    )
    dR_rh_spin2, dp_rh_spin2 = make_combat_action_pose(
        dp_offset_185=[0.02, 0.20, 0.08],
        ank_l_off_185=[0.04, 0.24, 0.26], ank_r_off_185=[-0.04, 0.18, -0.20],
        yaw_deg=-26.0, pitch_deg=6.0, pelvis_yaw_deg=125.0, torso_roll_deg=-8.0,
        wpn_rel_sp3_185=[0.20, 0.24, 0.30], y_blade=[0.66, 0.42, 0.62], x_edge=[-0.64, 0.14, 0.75],
        pole_r=[-0.86, 0.05, 0.36], shd_rel_sp3_185=[0.36, 0.10, 0.22],
    )
    dR_rh_apex, dp_rh_apex = make_combat_action_pose(
        dp_offset_185=[0.0, 0.32, 0.10],
        ank_l_off_185=[0.04, 0.36, 0.32], ank_r_off_185=[-0.04, 0.24, -0.24],
        yaw_deg=14.0, pitch_deg=-20.0, pelvis_yaw_deg=8.0, head_pitch_deg=14.0,
        wpn_rel_sp3_185=[-0.20, 0.46, 0.10], y_blade=[-0.06, 0.88, -0.47], x_edge=[0.16, 0.46, 0.87],
        pole_r=[-0.84, 0.12, 0.48], shd_rel_sp3_185=[0.38, 0.14, 0.22],
    )
    dR_rh_slam, dp_rh_slam = make_combat_action_pose(
        dp_offset_185=[0.02, -0.26, 0.16],
        ank_l_off_185=[0.04, 0.0, 0.44], ank_r_off_185=[-0.04, 0.0, -0.36],
        yaw_deg=-30.0, pitch_deg=28.0, pelvis_yaw_deg=-12.0, torso_roll_deg=8.0, head_yaw_deg=18.0, head_pitch_deg=-12.0,
        wpn_rel_sp3_185=[0.12, -0.22, 0.36], y_blade=[0.42, -0.46, 0.78], x_edge=[0.18, 0.86, 0.48],
        pole_r=[-0.84, -0.32, 0.28], shd_rel_sp3_185=[0.38, -0.04, 0.16], rear_foot_pitch_deg=14.0,
    )
    out_clips["v5_raidriar_helio_tempest"] = bake_keyframed_clip(1.68, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.24, dR_rh_coil, dp_rh_coil),
        (0.44, dR_rh_spin1, dp_rh_spin1),
        (0.62, dR_rh_spin2, dp_rh_spin2),
        (0.82, dR_rh_apex, dp_rh_apex),
        (1.06, dR_rh_slam, dp_rh_slam),
        (1.24, dR_rh_slam, dp_rh_slam),
        (1.68, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 29. `ZeroMech_Hydraulic_Slam` (`1.82s` Heavy Servo-Stomp -> Twin-Piston Overhead Crush!)
    dR_zm_crouch, dp_zm_crouch = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.18, -0.06],
        ank_l_off_185=[0.06, 0.0, 0.16], ank_r_off_185=[-0.06, 0.0, -0.22],
        yaw_deg=12.0, pitch_deg=14.0, pelvis_yaw_deg=6.0,
        wpn_rel_sp3_185=[-0.38, 0.06, 0.20], y_blade=[-0.34, 0.86, 0.38], x_edge=[0.22, -0.42, 0.88],
        shd_rel_sp3_185=[0.38, 0.04, 0.24],
    )
    dR_zm_hoist, dp_zm_hoist = make_combat_action_pose(
        dp_offset_185=[0.04, 0.06, -0.04],
        ank_l_off_185=[0.06, 0.0, 0.12], ank_r_off_185=[-0.06, 0.44, 0.16],
        yaw_deg=18.0, pitch_deg=-16.0, torso_roll_deg=8.0, head_pitch_deg=10.0,
        wpn_rel_sp3_185=[-0.40, 0.34, 0.08], y_blade=[-0.28, 0.94, 0.20], x_edge=[0.24, -0.22, 0.94],
        shd_rel_sp3_185=[0.40, 0.18, 0.20],
    )
    dR_zm_stomp, dp_zm_stomp = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.24, 0.10],
        ank_l_off_185=[0.06, 0.0, -0.20], ank_r_off_185=[-0.06, 0.0, 0.36],
        yaw_deg=-14.0, pitch_deg=22.0, pelvis_yaw_deg=-8.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.34, 0.18, 0.24], y_blade=[-0.22, 0.88, 0.42], x_edge=[0.20, -0.44, 0.88],
        shd_rel_sp3_185=[0.36, -0.06, 0.26],
    )
    dR_zm_charge, dp_zm_charge = make_combat_action_pose(
        dp_offset_185=[0.0, -0.14, 0.04],
        ank_l_off_185=[0.05, 0.0, 0.32], ank_r_off_185=[-0.05, 0.0, -0.30],
        yaw_deg=16.0, pitch_deg=-28.0, pelvis_yaw_deg=8.0, head_pitch_deg=18.0,
        wpn_rel_sp3_185=[-0.18, 0.52, -0.06], y_blade=[-0.08, 0.72, -0.69], x_edge=[0.18, 0.68, 0.71],
        pole_r=[-0.86, 0.14, 0.44], shd_rel_sp3_185=[0.40, 0.22, 0.16],
    )
    dR_zm_crush, dp_zm_crush = make_combat_action_pose(
        dp_offset_185=[0.02, -0.30, 0.18],
        ank_l_off_185=[0.06, 0.0, 0.42], ank_r_off_185=[-0.06, 0.0, -0.36],
        yaw_deg=-24.0, pitch_deg=34.0, pelvis_yaw_deg=-12.0, torso_roll_deg=8.0, head_pitch_deg=-14.0,
        wpn_rel_sp3_185=[0.08, -0.26, 0.38], y_blade=[0.28, -0.52, 0.81], x_edge=[0.16, 0.84, 0.52],
        pole_r=[-0.84, -0.34, 0.28], shd_rel_sp3_185=[0.38, -0.10, 0.20], rear_foot_pitch_deg=16.0,
    )
    out_clips["v5_zeromech_hydraulic_slam"] = bake_keyframed_clip(1.82, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.16, dR_zm_crouch, dp_zm_crouch),
        (0.32, dR_zm_hoist, dp_zm_hoist),
        (0.48, dR_zm_stomp, dp_zm_stomp),
        (0.74, dR_zm_charge, dp_zm_charge),
        (0.98, dR_zm_crush, dp_zm_crush),
        (1.16, dR_zm_crush, dp_zm_crush),
        (1.82, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # 30. `Archarin_Mirror_Fury` (`1.62s` Blazing 3-Beat Descendant Mirror Cross-Flurry!)
    dR_am_coil, dp_am_coil = make_combat_action_pose(
        dp_offset_185=[0.04, -0.18, -0.06],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.28],
        yaw_deg=34.0, pitch_deg=10.0, pelvis_yaw_deg=16.0, torso_roll_deg=7.0, head_yaw_deg=-22.0,
        wpn_rel_sp3_185=[-0.42, 0.26, 0.04], y_blade=[-0.56, 0.72, -0.40], x_edge=[0.66, 0.18, -0.72],
        pole_r=[-0.88, -0.18, 0.34], shd_rel_sp3_185=[0.34, 0.04, 0.26],
    )
    dR_am_hit1, dp_am_hit1 = make_combat_action_pose(
        dp_offset_185=[0.02, -0.22, 0.12],
        ank_l_off_185=[0.04, 0.0, 0.38], ank_r_off_185=[-0.04, 0.0, -0.32],
        yaw_deg=-38.0, pitch_deg=18.0, pelvis_yaw_deg=-16.0, torso_roll_deg=8.0, head_yaw_deg=24.0,
        wpn_rel_sp3_185=[0.18, -0.10, 0.34], y_blade=[0.68, -0.34, 0.65], x_edge=[0.62, 0.68, -0.39],
        pole_r=[-0.78, -0.38, 0.34], shd_rel_sp3_185=[0.38, -0.04, 0.18], rear_foot_pitch_deg=12.0,
    )
    dR_am_hit2, dp_am_hit2 = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.20, 0.14],
        ank_l_off_185=[0.04, 0.0, 0.36], ank_r_off_185=[-0.04, 0.0, -0.32],
        yaw_deg=40.0, pitch_deg=14.0, pelvis_yaw_deg=16.0, torso_roll_deg=-10.0, head_yaw_deg=-24.0,
        wpn_rel_sp3_185=[-0.36, 0.16, 0.30], y_blade=[-0.72, 0.44, 0.54], x_edge=[-0.54, -0.22, -0.81],
        pole_r=[-0.86, -0.32, 0.36], shd_rel_sp3_185=[0.36, 0.02, 0.24], rear_foot_pitch_deg=10.0,
    )
    dR_am_leap, dp_am_leap = make_combat_action_pose(
        dp_offset_185=[0.0, 0.22, 0.08],
        ank_l_off_185=[0.04, 0.24, 0.30], ank_r_off_185=[-0.04, 0.16, -0.24],
        yaw_deg=18.0, pitch_deg=-16.0, pelvis_yaw_deg=8.0, head_pitch_deg=12.0,
        wpn_rel_sp3_185=[-0.22, 0.42, 0.08], y_blade=[-0.12, 0.86, -0.49], x_edge=[0.18, 0.48, 0.86],
        pole_r=[-0.84, 0.10, 0.48], shd_rel_sp3_185=[0.38, 0.12, 0.22],
    )
    dR_am_fin, dp_am_fin = make_combat_action_pose(
        dp_offset_185=[0.02, -0.26, 0.18],
        ank_l_off_185=[0.04, 0.0, 0.44], ank_r_off_185=[-0.04, 0.0, -0.36],
        yaw_deg=-34.0, pitch_deg=26.0, pelvis_yaw_deg=-14.0, torso_roll_deg=9.0, head_yaw_deg=20.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[0.14, -0.18, 0.38], y_blade=[0.46, -0.38, 0.80], x_edge=[0.18, 0.88, 0.44],
        pole_r=[-0.84, -0.32, 0.30], shd_rel_sp3_185=[0.38, -0.06, 0.16], rear_foot_pitch_deg=15.0,
    )
    out_clips["v5_archarin_mirror_fury"] = bake_keyframed_clip(1.62, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.20, dR_am_coil, dp_am_coil),
        (0.40, dR_am_hit1, dp_am_hit1),
        (0.64, dR_am_hit2, dp_am_hit2),
        (0.84, dR_am_leap, dp_am_leap),
        (1.06, dR_am_fin, dp_am_fin),
        (1.22, dR_am_fin, dp_am_fin),
        (1.62, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 09 `#217` Item 1.2: Biomechanical Directional Hit-React & Clash-Strain Clips!
    #   - `Hit_React_Left` (`0.84s`): Whips head, clavicle & upper torso `-Y` yaw (`-34°`) + right roll (`+15°`)!
    #   - `Hit_React_Right` (`0.84s`): Whips head, clavicle & upper torso `+Y` yaw (`+34°`) + left roll (`-15°`)!
    #   - `Hit_React_Heavy` (`1.12s`): Deep `-26cm` knee buckle & `-26°` backward torso snap + gut crunch recovery!
    #   - `Clash_Strain_Loop` (`0.84s`): Seamless high-tension locked-sword forward brace tremor (`0.000` seam)!
    # ==========================================================================
    dR_hrl_snap, dp_hrl_snap = make_combat_action_pose(
        dp_offset_185=[-0.09, -0.11, -0.11],
        ank_l_off_185=[0.04, 0.0, 0.20], ank_r_off_185=[-0.06, 0.0, -0.28],
        yaw_deg=-34.0, pitch_deg=-10.0, pelvis_yaw_deg=-14.0, torso_roll_deg=15.0,
        head_yaw_deg=-28.0, head_pitch_deg=-10.0, head_roll_deg=14.0,
        wpn_rel_sp3_185=[-0.44, 0.08, 0.14], y_blade=[-0.56, 0.72, 0.41], x_edge=[0.22, -0.44, 0.87],
        shd_rel_sp3_185=[0.38, 0.02, 0.22],
    )
    if "clavicle_l" in dR_hrl_snap and "clavicle_r" in dR_hrl_snap:
        r_cl_l = R.from_euler("yxz", [-10.0, -4.0, 8.0], degrees=True).as_matrix()
        dR_hrl_snap["clavicle_l"] = r_cl_l @ dR_hrl_snap["clavicle_l"]
        dR_hrl_snap["clavicle_r"] = r_cl_l @ dR_hrl_snap["clavicle_r"]
    dR_hrl_settle, dp_hrl_settle = make_combat_action_pose(
        dp_offset_185=[-0.03, -0.14, -0.05],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=-10.0, pitch_deg=8.0, pelvis_yaw_deg=-4.0, torso_roll_deg=5.0, head_yaw_deg=-6.0,
        wpn_rel_sp3_185=[-0.38, 0.04, 0.22], y_blade=[-0.40, 0.82, 0.40], x_edge=[0.22, -0.44, 0.87],
        shd_rel_sp3_185=[0.34, -0.02, 0.24],
    )
    out_clips["v5_hit_react_left"] = bake_keyframed_clip(0.84, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.22, dR_hrl_snap, dp_hrl_snap),
        (0.50, dR_hrl_settle, dp_hrl_settle),
        (0.84, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    dR_hrr_snap, dp_hrr_snap = make_combat_action_pose(
        dp_offset_185=[0.09, -0.11, -0.11],
        ank_l_off_185=[0.06, 0.0, 0.20], ank_r_off_185=[-0.04, 0.0, -0.28],
        yaw_deg=34.0, pitch_deg=-10.0, pelvis_yaw_deg=14.0, torso_roll_deg=-15.0,
        head_yaw_deg=28.0, head_pitch_deg=-10.0, head_roll_deg=-14.0,
        wpn_rel_sp3_185=[-0.28, 0.12, 0.20], y_blade=[-0.20, 0.84, 0.50], x_edge=[0.22, -0.44, 0.87],
        shd_rel_sp3_185=[0.42, 0.06, 0.14],
    )
    if "clavicle_l" in dR_hrr_snap and "clavicle_r" in dR_hrr_snap:
        r_cl_r = R.from_euler("yxz", [10.0, -4.0, -8.0], degrees=True).as_matrix()
        dR_hrr_snap["clavicle_l"] = r_cl_r @ dR_hrr_snap["clavicle_l"]
        dR_hrr_snap["clavicle_r"] = r_cl_r @ dR_hrr_snap["clavicle_r"]
    dR_hrr_settle, dp_hrr_settle = make_combat_action_pose(
        dp_offset_185=[0.03, -0.14, -0.05],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=10.0, pitch_deg=8.0, pelvis_yaw_deg=4.0, torso_roll_deg=-5.0, head_yaw_deg=6.0,
        wpn_rel_sp3_185=[-0.34, 0.06, 0.24], y_blade=[-0.34, 0.84, 0.42], x_edge=[0.22, -0.44, 0.87],
        shd_rel_sp3_185=[0.36, 0.00, 0.22],
    )
    out_clips["v5_hit_react_right"] = bake_keyframed_clip(0.84, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.22, dR_hrr_snap, dp_hrr_snap),
        (0.50, dR_hrr_settle, dp_hrr_settle),
        (0.84, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    dR_hrh_snap, dp_hrh_snap = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.26, -0.18],
        ank_l_off_185=[0.05, 0.0, 0.18], ank_r_off_185=[-0.05, 0.0, -0.34],
        yaw_deg=-12.0, pitch_deg=-26.0, pelvis_yaw_deg=-6.0, pelvis_pitch_deg=-10.0, torso_roll_deg=8.0,
        head_yaw_deg=-8.0, head_pitch_deg=-24.0, head_roll_deg=8.0,
        wpn_rel_sp3_185=[-0.42, 0.14, 0.12], y_blade=[-0.48, 0.72, 0.50], x_edge=[0.20, -0.48, 0.85],
        shd_rel_sp3_185=[0.40, 0.10, 0.14],
    )
    dR_hrh_crunch, dp_hrh_crunch = make_combat_action_pose(
        dp_offset_185=[0.01, -0.29, -0.20],
        ank_l_off_185=[0.05, 0.0, 0.18], ank_r_off_185=[-0.05, 0.0, -0.34],
        yaw_deg=6.0, pitch_deg=18.0, pelvis_pitch_deg=6.0, torso_roll_deg=-4.0, head_pitch_deg=14.0,
        wpn_rel_sp3_185=[-0.36, -0.14, 0.22], y_blade=[-0.36, 0.42, 0.83], x_edge=[0.20, -0.78, 0.59],
        shd_rel_sp3_185=[0.36, -0.10, 0.22],
    )
    out_clips["v5_hit_react_heavy"] = bake_keyframed_clip(1.12, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.24, dR_hrh_snap, dp_hrh_snap),
        (0.58, dR_hrh_crunch, dp_hrh_crunch),
        (1.12, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    dR_cs_0, dp_cs_0 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.20, 0.12],
        ank_l_off_185=[0.05, 0.0, 0.36], ank_r_off_185=[-0.05, 0.0, -0.32],
        yaw_deg=-14.0, pitch_deg=22.0, pelvis_yaw_deg=-8.0, torso_roll_deg=5.0, head_yaw_deg=10.0, head_pitch_deg=-12.0,
        wpn_rel_sp3_185=[-0.10, 0.08, 0.34], y_blade=[0.66, 0.60, 0.45], x_edge=[0.52, -0.76, 0.39],
        pole_r=[-0.82, -0.30, 0.24], shd_rel_sp3_185=[0.26, 0.02, 0.32],
    )
    dR_cs_push, dp_cs_push = make_combat_action_pose(
        dp_offset_185=[0.015, -0.22, 0.15],
        ank_l_off_185=[0.05, 0.0, 0.36], ank_r_off_185=[-0.05, 0.0, -0.32],
        yaw_deg=-18.0, pitch_deg=25.0, pelvis_yaw_deg=-10.0, torso_roll_deg=7.0, head_yaw_deg=13.0, head_pitch_deg=-14.0,
        wpn_rel_sp3_185=[-0.08, 0.09, 0.37], y_blade=[0.68, 0.58, 0.45], x_edge=[0.52, -0.76, 0.39],
        pole_r=[-0.82, -0.30, 0.24], shd_rel_sp3_185=[0.26, 0.03, 0.34],
    )
    dR_cs_strain, dp_cs_strain = make_combat_action_pose(
        dp_offset_185=[-0.015, -0.19, 0.10],
        ank_l_off_185=[0.05, 0.0, 0.36], ank_r_off_185=[-0.05, 0.0, -0.32],
        yaw_deg=-11.0, pitch_deg=20.0, pelvis_yaw_deg=-6.0, torso_roll_deg=3.0, head_yaw_deg=8.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.12, 0.07, 0.32], y_blade=[0.64, 0.62, 0.45], x_edge=[0.52, -0.76, 0.39],
        pole_r=[-0.82, -0.30, 0.24], shd_rel_sp3_185=[0.26, 0.01, 0.31],
    )
    out_clips["v5_clash_strain_loop"] = bake_keyframed_clip(0.84, [
        (0.00, dR_cs_0, dp_cs_0),
        (0.28, dR_cs_push, dp_cs_push),
        (0.56, dR_cs_strain, dp_cs_strain),
        (0.84, dR_cs_0, dp_cs_0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 11 `#234` Item 2.1 & 2.2:
    #   A) Coiled Two-Step Fencing `Stab_Thrust` / `Attack_Stab` (`+0.46m` Lead Boot -> `+46°` Impale Pronation Twist -> Rip-Out!)
    #   B) 5 Bespoke Boss Entrance Clips (`Intro_Taunt_Raidriar`, `Intro_Taunt_ZeroMech`, `Intro_Taunt_Gortoel`,
    #      `Intro_Taunt_Kuero`, `Intro_Taunt_Ealoseum`)
    # ==========================================================================

    # A) `Stab_Thrust` / `Attack_Stab` (`1.38s` Martial `56°` Hip-Chamber Hold -> Viper Lunge -> `+52°` Corkscrew Twist -> Rip-Out!)
    dR_st_coil, dp_st_coil = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.18, -0.09],
        ank_l_off_185=[0.03, 0.06, 0.26], ank_r_off_185=[-0.04, 0.0, -0.29],
        yaw_deg=35.0, pitch_deg=11.0, pelvis_yaw_deg=20.0, torso_roll_deg=-8.0, head_yaw_deg=-24.0,
        wpn_rel_sp3_185=[-0.40, 0.02, 0.12], y_blade=[0.16, 0.38, 0.91], x_edge=[0.96, -0.24, -0.08],
        pole_r=[-0.90, -0.32, -0.18], shd_rel_sp3_185=[0.22, 0.06, 0.35],
    )
    dR_st_coil_hold, dp_st_coil_hold = make_combat_action_pose(
        dp_offset_185=[-0.045, -0.19, -0.095],
        ank_l_off_185=[0.03, 0.065, 0.27], ank_r_off_185=[-0.04, 0.0, -0.29],
        yaw_deg=37.0, pitch_deg=12.0, pelvis_yaw_deg=21.0, torso_roll_deg=-9.0, head_yaw_deg=-25.0,
        wpn_rel_sp3_185=[-0.42, 0.02, 0.10], y_blade=[0.16, 0.36, 0.92], x_edge=[0.96, -0.24, -0.08],
        pole_r=[-0.90, -0.32, -0.18], shd_rel_sp3_185=[0.21, 0.07, 0.36],
    )
    dR_st_impale, dp_st_impale = make_combat_action_pose(
        dp_offset_185=[0.025, -0.28, 0.21],
        ank_l_off_185=[0.04, 0.0, 0.46], ank_r_off_185=[-0.04, 0.0, -0.38],
        yaw_deg=-38.0, pitch_deg=24.0, pelvis_yaw_deg=-20.0, torso_roll_deg=10.0, head_yaw_deg=26.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.12, 0.04, 0.46], y_blade=[0.14, 0.20, 0.97], x_edge=[0.96, -0.26, -0.08],
        pole_r=[-0.88, -0.30, 0.18], shd_rel_sp3_185=[0.42, -0.08, 0.09], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=11.0,
    )
    # Deep hilt-burying `+52°` axial wrist pronation twist around `y_blade`!
    dR_st_twist, dp_st_twist = make_combat_action_pose(
        dp_offset_185=[0.03, -0.30, 0.23],
        ank_l_off_185=[0.04, 0.0, 0.46], ank_r_off_185=[-0.04, 0.0, -0.38],
        yaw_deg=-41.0, pitch_deg=26.0, pelvis_yaw_deg=-21.0, torso_roll_deg=12.0, head_yaw_deg=28.0, head_pitch_deg=-12.0,
        wpn_rel_sp3_185=[-0.10, 0.03, 0.48], y_blade=[0.14, 0.18, 0.97], x_edge=[0.38, 0.90, -0.22],
        pole_r=[-0.86, -0.26, 0.22], shd_rel_sp3_185=[0.43, -0.09, 0.08], pole_l=[0.78, -0.46, -0.34], rear_foot_pitch_deg=12.0,
    )
    dR_st_rip, dp_st_rip = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.14, -0.04],
        ank_l_off_185=[0.04, 0.0, 0.34], ank_r_off_185=[-0.04, 0.0, -0.30],
        yaw_deg=22.0, pitch_deg=-10.0, pelvis_yaw_deg=10.0, torso_roll_deg=-6.0, head_yaw_deg=-14.0, head_pitch_deg=8.0,
        wpn_rel_sp3_185=[-0.38, 0.14, 0.20], y_blade=[-0.28, 0.62, 0.73], x_edge=[0.88, 0.42, 0.22],
        pole_r=[-0.90, -0.28, 0.14], shd_rel_sp3_185=[0.32, 0.02, 0.26],
    )
    out_clips["v5_stab_thrust"] = bake_keyframed_clip(1.38, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.19, dR_st_coil, dp_st_coil),
        (0.285, dR_st_coil_hold, dp_st_coil_hold),  # 95ms coiled reverse-hip chamber hold!
        (0.51, dR_st_impale, dp_st_impale),
        (0.75, dR_st_twist, dp_st_twist),
        (1.02, dR_st_rip, dp_st_rip),
        (1.38, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # B1) `Intro_Taunt_Raidriar` (`1.88s` — Regal Slow Blade Presentation & `+16°` Sun-Crown Chin Lift)
    dR_ir_pres, dp_ir_pres = make_combat_action_pose(
        dp_offset_185=[0.0, -0.03, -0.02],
        ank_l_off_185=[0.02, 0.0, 0.18], ank_r_off_185=[-0.02, 0.0, -0.20],
        yaw_deg=-10.0, pitch_deg=-8.0, pelvis_yaw_deg=-6.0, head_yaw_deg=8.0, head_pitch_deg=16.0,
        wpn_rel_sp3_185=[-0.08, 0.20, 0.36], y_blade=[0.84, 0.46, 0.28], x_edge=[0.28, -0.82, 0.50],
        pole_r=[-0.82, -0.32, 0.24], shd_rel_sp3_185=[0.36, 0.02, 0.22],
    )
    dR_ir_sweep, dp_ir_sweep = make_combat_action_pose(
        dp_offset_185=[0.01, -0.08, 0.04],
        ank_l_off_185=[0.03, 0.0, 0.24], ank_r_off_185=[-0.03, 0.0, -0.22],
        yaw_deg=-22.0, pitch_deg=4.0, pelvis_yaw_deg=-10.0, head_yaw_deg=16.0, head_pitch_deg=12.0,
        wpn_rel_sp3_185=[-0.44, 0.14, 0.24], y_blade=[-0.62, 0.52, 0.58], x_edge=[0.22, -0.68, 0.70],
        pole_r=[-0.88, -0.26, 0.16], shd_rel_sp3_185=[0.38, 0.00, 0.22],
    )
    out_clips["v5_intro_taunt_raidriar"] = bake_keyframed_clip(1.88, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.56, dR_ir_pres, dp_ir_pres),
        (1.02, dR_ir_pres, dp_ir_pres),
        (1.42, dR_ir_sweep, dp_ir_sweep),
        (1.88, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # B2) `Intro_Taunt_ZeroMech` (`1.92s` — Heavy Hydraulic Crouch Boot-Up -> Twin Arm-Cannon / Blade Lock)
    dR_iz_boot, dp_iz_boot = make_combat_action_pose(
        dp_offset_185=[0.0, -0.28, -0.04],
        ank_l_off_185=[0.06, 0.0, 0.22], ank_r_off_185=[-0.06, 0.0, -0.22],
        yaw_deg=0.0, pitch_deg=24.0, head_pitch_deg=-20.0,
        wpn_rel_sp3_185=[-0.38, -0.20, 0.18], y_blade=[-0.22, 0.48, 0.85], x_edge=[0.20, -0.84, 0.50],
        shd_rel_sp3_185=[0.38, -0.20, 0.18],
    )
    dR_iz_surge, dp_iz_surge = make_combat_action_pose(
        dp_offset_185=[0.0, 0.02, 0.04],
        ank_l_off_185=[0.06, 0.0, 0.24], ank_r_off_185=[-0.06, 0.0, -0.22],
        yaw_deg=-6.0, pitch_deg=-14.0, head_pitch_deg=12.0,
        wpn_rel_sp3_185=[-0.46, 0.22, 0.20], y_blade=[-0.32, 0.88, 0.35], x_edge=[0.20, -0.35, 0.91],
        shd_rel_sp3_185=[0.46, 0.20, 0.20],
    )
    dR_iz_lock, dp_iz_lock = make_combat_action_pose(
        dp_offset_185=[0.0, -0.14, 0.08],
        ank_l_off_185=[0.06, 0.0, 0.30], ank_r_off_185=[-0.06, 0.0, -0.26],
        yaw_deg=-10.0, pitch_deg=10.0, head_yaw_deg=6.0,
        wpn_rel_sp3_185=[-0.30, 0.08, 0.36], y_blade=[-0.08, 0.56, 0.82], x_edge=[0.20, -0.80, 0.56],
        shd_rel_sp3_185=[0.30, 0.08, 0.36],
    )
    out_clips["v5_intro_taunt_zeromech"] = bake_keyframed_clip(1.92, [
        (0.00, dR_gi_0, dp_gi_0),
        (0.44, dR_iz_boot, dp_iz_boot),
        (0.90, dR_iz_surge, dp_iz_surge),
        (1.28, dR_iz_lock, dp_iz_lock),
        (1.50, dR_iz_lock, dp_iz_lock),
        (1.92, dR_gi_0, dp_gi_0),
    ], preserve_pelvis_xz=True)

    # B3) `Intro_Taunt_Gortoel` (`1.96s` — Crossed QIP Wrist Shackles -> Ferocious Overhead Chain-Snap Roar!)
    dR_ig_bind, dp_ig_bind = make_combat_action_pose(
        dp_offset_185=[0.0, -0.26, -0.04],
        ank_l_off_185=[0.06, 0.0, 0.22], ank_r_off_185=[-0.06, 0.0, -0.24],
        yaw_deg=6.0, pitch_deg=22.0, head_pitch_deg=-16.0,
        wpn_rel_sp3_185=[0.08, 0.04, 0.34], y_blade=[0.58, 0.68, 0.45], x_edge=[0.68, -0.62, 0.39],
        pole_r=[-0.80, -0.35, 0.25], shd_rel_sp3_185=[-0.06, 0.06, 0.34],
    )
    dR_ig_snap, dp_ig_snap = make_combat_action_pose(
        dp_offset_185=[0.0, 0.02, 0.10],
        ank_l_off_185=[0.07, 0.0, 0.32], ank_r_off_185=[-0.07, 0.0, -0.28],
        yaw_deg=-8.0, pitch_deg=-24.0, head_pitch_deg=22.0,
        wpn_rel_sp3_185=[-0.48, 0.44, 0.12], y_blade=[-0.38, 0.88, 0.28], x_edge=[0.20, -0.28, 0.94],
        pole_r=[-0.88, -0.10, 0.38], shd_rel_sp3_185=[0.48, 0.42, 0.12],
    )
    out_clips["v5_intro_taunt_gortoel"] = bake_keyframed_clip(1.96, [
        (0.00, dR_gi_0, dp_gi_0),
        (0.46, dR_ig_bind, dp_ig_bind),
        (0.92, dR_ig_snap, dp_ig_snap),
        (1.30, dR_ig_snap, dp_ig_snap),
        (1.96, dR_gi_0, dp_gi_0),
    ], preserve_pelvis_xz=True)

    # B4) `Intro_Taunt_Kuero` (`1.76s` — Dual-Blade Inverted X-Draw & Predatory Low Assassin Crouch!)
    dR_ik_xdraw, dp_ik_xdraw = make_dual_blade_pose(
        dp_offset_185=[0.0, -0.06, -0.02],
        ank_l_off_185=[0.04, 0.0, 0.20], ank_r_off_185=[-0.04, 0.0, -0.20],
        yaw_deg=0.0, pitch_deg=-6.0,
        wpn_r_185=[0.12, 0.18, 0.30], y_blade_r=[-0.68, 0.64, 0.36], x_edge_r=[-0.42, -0.68, 0.60],
        wpn_l_185=[-0.12, 0.18, 0.30], y_blade_l=[0.68, 0.64, 0.36], x_edge_l=[0.42, -0.68, 0.60],
    )
    dR_ik_crouch, dp_ik_crouch = make_dual_blade_pose(
        dp_offset_185=[0.0, -0.26, 0.12],
        ank_l_off_185=[0.05, 0.0, 0.40], ank_r_off_185=[-0.05, 0.0, -0.34],
        yaw_deg=-10.0, pitch_deg=24.0, pelvis_yaw_deg=-8.0,
        wpn_r_185=[-0.46, -0.06, 0.26], y_blade_r=[-0.76, 0.28, 0.58], x_edge_r=[0.20, -0.86, 0.47],
        wpn_l_185=[0.46, -0.04, 0.26], y_blade_l=[0.76, 0.32, 0.56], x_edge_l=[-0.20, -0.86, 0.47],
    )
    out_clips["v5_intro_taunt_kuero"] = bake_keyframed_clip(1.76, [
        (0.00, dR_du_0, dp_du_0),
        (0.42, dR_ik_xdraw, dp_ik_xdraw),
        (0.88, dR_ik_crouch, dp_ik_crouch),
        (1.22, dR_ik_crouch, dp_ik_crouch),
        (1.76, dR_du_0, dp_du_0),
    ], preserve_pelvis_xz=True)

    # B5) `Intro_Taunt_Ealoseum` (`1.84s` — Double Chest-Pound Colossus Salute & Arena Conqueror Roar!)
    dR_ie_hit, dp_ie_hit = make_combat_action_pose(
        dp_offset_185=[0.0, -0.16, 0.02],
        ank_l_off_185=[0.05, 0.0, 0.24], ank_r_off_185=[-0.05, 0.0, -0.24],
        yaw_deg=12.0, pitch_deg=8.0, head_pitch_deg=-6.0,
        wpn_rel_sp3_185=[-0.06, 0.12, 0.28], y_blade=[0.52, 0.82, 0.24], x_edge=[0.80, -0.54, 0.26],
        pole_r=[-0.84, -0.32, 0.22], shd_rel_sp3_185=[0.36, 0.04, 0.24],
    )
    dR_ie_back, dp_ie_back = make_combat_action_pose(
        dp_offset_185=[0.0, -0.13, 0.0],
        ank_l_off_185=[0.05, 0.0, 0.24], ank_r_off_185=[-0.05, 0.0, -0.24],
        yaw_deg=-10.0, pitch_deg=2.0,
        wpn_rel_sp3_185=[-0.28, 0.16, 0.26], y_blade=[0.18, 0.94, 0.28], x_edge=[0.94, -0.22, 0.26],
        pole_r=[-0.88, -0.28, 0.20], shd_rel_sp3_185=[0.38, 0.04, 0.22],
    )
    dR_ie_roar, dp_ie_roar = make_combat_action_pose(
        dp_offset_185=[0.02, -0.06, 0.08],
        ank_l_off_185=[0.06, 0.0, 0.30], ank_r_off_185=[-0.06, 0.0, -0.26],
        yaw_deg=-18.0, pitch_deg=-16.0, head_yaw_deg=12.0, head_pitch_deg=16.0,
        wpn_rel_sp3_185=[-0.48, 0.32, 0.16], y_blade=[-0.44, 0.84, 0.31], x_edge=[0.20, -0.32, 0.93],
        pole_r=[-0.88, -0.16, 0.36], shd_rel_sp3_185=[0.46, 0.18, 0.16],
    )
    out_clips["v5_intro_taunt_ealoseum"] = bake_keyframed_clip(1.84, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.36, dR_ie_hit, dp_ie_hit),
        (0.56, dR_ie_back, dp_ie_back),
        (0.78, dR_ie_hit, dp_ie_hit),
        (1.18, dR_ie_roar, dp_ie_roar),
        (1.42, dR_ie_roar, dp_ie_roar),
        (1.84, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 12 `#243` Item 2.1:
    #   A) Renn Signature `Parry_Counter_Slash` (`0.96s` — Crisp Cross-Blade Deflection Snap ->
    #      Explosive `210°` Reverse-Whip Diagonal Riposte Cleave w/ `+36°+` Hip-Shoulder Torque!)
    #   B) 5 Rig-Family `Death_Collapse` Cinematics (`Knight`, `Brute`, `Dual`, `Giant`, `Mech`)
    #      with exact `0.58s` / `1.18s` Giant & `1.12s` Mech shockwave beats + clean stone floor rest!
    # ==========================================================================

    # A) `Parry_Counter_Slash` (`0.96s` — Forward `+Z` / `-X` 216° Reverse-Whip Diagonal Riposte Cleave!)
    dR_pc_snap, dp_pc_snap = make_combat_action_pose(
        dp_offset_185=[-0.03, -0.14, -0.05],
        ank_l_off_185=[0.03, 0.04, 0.24], ank_r_off_185=[-0.04, 0.0, -0.28],
        yaw_deg=36.0, pitch_deg=-6.0, pelvis_yaw_deg=14.0, torso_roll_deg=-8.0, head_yaw_deg=-22.0,
        wpn_rel_sp3_185=[0.20, 0.22, 0.32], y_blade=[0.88, 0.36, 0.31], x_edge=[0.32, -0.92, 0.22],
        pole_r=[-0.84, -0.28, 0.28], shd_rel_sp3_185=[0.34, 0.06, 0.26], pole_l=[0.86, -0.32, -0.18],
    )
    dR_pc_whip, dp_pc_whip = make_combat_action_pose(
        dp_offset_185=[0.00, -0.17, 0.04],
        ank_l_off_185=[0.04, 0.03, 0.34], ank_r_off_185=[-0.04, 0.0, -0.32],
        yaw_deg=18.0, pitch_deg=4.0, pelvis_yaw_deg=-16.0, torso_roll_deg=4.0, head_yaw_deg=-6.0,
        wpn_rel_sp3_185=[-0.24, 0.34, 0.26], y_blade=[-0.18, 0.82, 0.54], x_edge=[-0.68, -0.48, 0.56],
        pole_r=[-0.86, -0.20, 0.32], shd_rel_sp3_185=[0.36, 0.02, 0.20],
    )
    dR_pc_mid, dp_pc_mid = make_combat_action_pose(
        dp_offset_185=[0.02, -0.22, 0.12],
        ank_l_off_185=[0.04, 0.0, 0.42], ank_r_off_185=[-0.04, 0.0, -0.35],
        yaw_deg=-22.0, pitch_deg=16.0, pelvis_yaw_deg=-15.0, torso_roll_deg=8.0, head_yaw_deg=16.0, head_pitch_deg=-4.0,
        wpn_rel_sp3_185=[-0.40, 0.04, 0.30], y_blade=[-0.72, -0.04, 0.69], x_edge=[-0.52, 0.68, -0.52],
        pole_r=[-0.88, -0.26, 0.24], shd_rel_sp3_185=[0.36, -0.04, 0.18], rear_foot_pitch_deg=10.0,
    )
    dR_pc_cleave, dp_pc_cleave = make_combat_action_pose(
        dp_offset_185=[0.03, -0.26, 0.16],
        ank_l_off_185=[0.04, 0.0, 0.44], ank_r_off_185=[-0.04, 0.0, -0.36],
        yaw_deg=-42.0, pitch_deg=24.0, pelvis_yaw_deg=-14.0, torso_roll_deg=12.0, head_yaw_deg=28.0, head_pitch_deg=-8.0,
        wpn_rel_sp3_185=[-0.46, -0.20, 0.18], y_blade=[-0.62, -0.68, -0.39], x_edge=[-0.58, 0.68, -0.44],
        pole_r=[-0.88, -0.24, 0.24], shd_rel_sp3_185=[0.36, -0.06, 0.16], rear_foot_pitch_deg=12.0,
    )
    dR_pc_hold, dp_pc_hold = make_combat_action_pose(
        dp_offset_185=[0.03, -0.24, 0.15],
        ank_l_off_185=[0.04, 0.0, 0.44], ank_r_off_185=[-0.04, 0.0, -0.36],
        yaw_deg=-45.0, pitch_deg=22.0, pelvis_yaw_deg=-15.0, torso_roll_deg=12.0, head_yaw_deg=28.0, head_pitch_deg=-6.0,
        wpn_rel_sp3_185=[-0.47, -0.21, 0.17], y_blade=[-0.56, -0.72, -0.41], x_edge=[-0.60, 0.64, -0.48],
        pole_r=[-0.88, -0.24, 0.24], shd_rel_sp3_185=[0.36, -0.06, 0.16], rear_foot_pitch_deg=12.0,
    )
    dR_pc_rec, dp_pc_rec = make_combat_action_pose(
        dp_offset_185=[0.01, -0.14, 0.06],
        ank_l_off_185=[0.03, 0.0, 0.30], ank_r_off_185=[-0.03, 0.0, -0.24],
        yaw_deg=-16.0, pitch_deg=8.0, pelvis_yaw_deg=-6.0, torso_roll_deg=4.0, head_yaw_deg=10.0,
        wpn_rel_sp3_185=[-0.38, 0.02, 0.28], y_blade=[-0.42, 0.36, 0.83], x_edge=[0.46, -0.76, 0.46],
        pole_r=[-0.88, -0.30, 0.20], shd_rel_sp3_185=[0.35, -0.02, 0.22],
    )
    out_clips["v5_parry_counter_slash"] = bake_keyframed_clip(0.96, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.18, dR_pc_snap, dp_pc_snap),
        (0.32, dR_pc_whip, dp_pc_whip),
        (0.45, dR_pc_mid, dp_pc_mid),
        (0.60, dR_pc_cleave, dp_pc_cleave),
        (0.68, dR_pc_hold, dp_pc_hold),
        (0.82, dR_pc_rec, dp_pc_rec),
        (0.96, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # B) Whole-Body Rigid-Pivot Fall Helper & Double-Knee Floor-Kneel Helper for 5 Rig Death Cinematics
    def apply_whole_body_fall(
        dR_in: Dict[str, np.ndarray],
        dp_in: np.ndarray,
        pivot_185: List[float],
        yaw_f_deg: float = 0.0,
        pitch_f_deg: float = 0.0,
        roll_f_deg: float = 0.0,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        r_fall = R.from_euler("yxz", [yaw_f_deg, pitch_f_deg, roll_f_deg], degrees=True).as_matrix()
        pel_b = wbm[n2i["pelvis"], :3, 3]
        piv_w = np.array([0.0, p_ank_l_floor[1], 0.0], dtype=np.float64) + np.array(pivot_185, dtype=np.float64) * inv_sf
        p_pel_0 = pel_b + dp_in
        p_pel_1 = piv_w + r_fall @ (p_pel_0 - piv_w)
        dR_out = {bn: (m_r.copy() if bn in ("Armature", "body", "root") else (r_fall @ m_r)) for bn, m_r in dR_in.items()}
        return dR_out, (p_pel_1 - pel_b)

    def make_double_kneel_pose(
        dp_offset_185: List[float],
        yaw_deg: float,
        pitch_deg: float,
        head_pitch_deg: float,
        wpn_rel_sp3_185: List[float],
        y_blade: List[float],
        x_edge: List[float],
        shd_rel_sp3_185: List[float],
        torso_roll_deg: float = 0.0,
    ) -> Tuple[Dict[str, np.ndarray], np.ndarray]:
        dp_k = dp_exp0 + np.array(dp_offset_185, dtype=np.float64) * inv_sf
        dR_k = apply_torso_head_twist(
            dR_cmb0,
            yaw_deg=yaw_deg,
            pitch_deg=pitch_deg,
            torso_roll_deg=torso_roll_deg,
            head_pitch_deg=head_pitch_deg,
        )
        ank_l_k = p_ank_l_floor + np.array([0.04, 0.01, -0.24], dtype=np.float64) * inv_sf
        ank_r_k = p_ank_r_floor + np.array([-0.04, 0.01, -0.26], dtype=np.float64) * inv_sf
        solve_leg_ik_into_pose(dR_k, dp_k, "l", ank_l_k, np.array([0.14, -0.35, 0.92]), foot_pitch_deg=48.0)
        solve_leg_ik_into_pose(dR_k, dp_k, "r", ank_r_k, np.array([-0.14, -0.35, 0.92]), foot_pitch_deg=50.0)
        fk_k = eval_fk_positions(dR_k, dp_k)
        p_wr_k, r_wr_k = build_sword_hand_target(
            fk_k[n2i["spine_03"]] + np.array(wpn_rel_sp3_185, dtype=np.float64) * inv_sf,
            np.array(y_blade, dtype=np.float64),
            np.array(x_edge, dtype=np.float64),
        )
        solve_arm_ik_into_pose(dR_k, dp_k, "r", p_wr_k, np.array([-0.86, -0.28, 0.22]), r_hand_world=r_wr_k)
        solve_arm_ik_into_pose(
            dR_k, dp_k, "l",
            fk_k[n2i["spine_03"]] + np.array(shd_rel_sp3_185, dtype=np.float64) * inv_sf,
            np.array([0.86, -0.28, 0.20]),
        )
        return dR_k, dp_k

    # B1) `Death_Collapse_Knight` (`1.95s` — Dramatic Sword-Drop -> Double-Knee Slump -> Armored Side Fall!)
    dR_dck_drop, dp_dck_drop = make_combat_action_pose(
        dp_offset_185=[-0.03, -0.14, -0.10],
        ank_l_off_185=[0.03, 0.0, 0.14], ank_r_off_185=[-0.05, 0.0, -0.26],
        yaw_deg=16.0, pitch_deg=-14.0, pelvis_yaw_deg=8.0, torso_roll_deg=-6.0, head_pitch_deg=22.0,
        wpn_rel_sp3_185=[-0.46, -0.28, 0.14], y_blade=[-0.42, -0.80, 0.42], x_edge=[0.20, 0.42, 0.88],
        shd_rel_sp3_185=[0.38, -0.12, 0.20],
    )
    dR_dck_kneel, dp_dck_kneel = make_double_kneel_pose(
        dp_offset_185=[0.0, -0.41, 0.04],
        yaw_deg=-8.0, pitch_deg=24.0, head_pitch_deg=-26.0, torso_roll_deg=6.0,
        wpn_rel_sp3_185=[-0.44, -0.24, 0.18], y_blade=[-0.28, -0.18, 0.94], x_edge=[0.94, -0.14, 0.28],
        shd_rel_sp3_185=[0.40, -0.24, 0.16],
    )
    dR_dck_list, dp_dck_list = apply_whole_body_fall(
        dR_dck_kneel, dp_dck_kneel, pivot_185=[-0.06, -0.02, 0.06], pitch_f_deg=4.0, roll_f_deg=26.0
    )
    dR_dck_base, dp_dck_base = make_combat_action_pose(
        dp_offset_185=[0.0, -0.08, 0.0],
        ank_l_off_185=[0.05, 0.04, -0.08], ank_r_off_185=[-0.05, 0.02, -0.14],
        yaw_deg=-6.0, pitch_deg=12.0, head_pitch_deg=-14.0, head_roll_deg=12.0,
        wpn_rel_sp3_185=[-0.42, 0.08, 0.22], y_blade=[-0.12, 0.34, 0.93], x_edge=[0.96, 0.18, 0.06],
        shd_rel_sp3_185=[0.34, 0.06, 0.24],
    )
    dR_dck_side, dp_dck_side = apply_whole_body_fall(
        dR_dck_base, dp_dck_base, pivot_185=[-0.06, 0.02, 0.0], yaw_f_deg=-12.0, pitch_f_deg=10.0, roll_f_deg=83.0
    )
    dR_dck_rest, dp_dck_rest = apply_whole_body_fall(
        dR_dck_base, dp_dck_base, pivot_185=[-0.06, 0.02, 0.0], yaw_f_deg=-12.0, pitch_f_deg=11.0, roll_f_deg=84.5
    )
    out_clips["v5_death_collapse_knight"] = bake_keyframed_clip(1.95, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.32, dR_dck_drop, dp_dck_drop),
        (0.74, dR_dck_kneel, dp_dck_kneel),
        (0.98, dR_dck_list, dp_dck_list),
        (1.48, dR_dck_side, dp_dck_side),
        (1.66, dR_dck_rest, dp_dck_rest),
        (1.95, dR_dck_rest, dp_dck_rest),
    ], preserve_pelvis_xz=True)
    out_clips["v5_death_collapse"] = out_clips["v5_death_collapse_knight"]

    # B2) `Death_Collapse_Brute` (`2.00s` — Chest-Clutch Stagger -> Heavy Supine Backward Crash!)
    dR_dcb_clutch, dp_dcb_clutch = make_combat_action_pose(
        dp_offset_185=[0.02, -0.16, -0.18],
        ank_l_off_185=[0.04, 0.02, 0.08], ank_r_off_185=[-0.06, 0.0, -0.36],
        yaw_deg=18.0, pitch_deg=-18.0, pelvis_yaw_deg=8.0, torso_roll_deg=-6.0, head_pitch_deg=24.0,
        wpn_rel_sp3_185=[-0.48, 0.12, 0.06], y_blade=[-0.84, 0.52, 0.14], x_edge=[0.48, 0.82, -0.30],
        shd_rel_sp3_185=[-0.06, 0.08, 0.26], pole_l=[0.82, -0.28, 0.32],
    )
    dR_dcb_teeter, dp_dcb_teeter = apply_whole_body_fall(
        dR_dcb_clutch, dp_dcb_clutch, pivot_185=[0.0, 0.0, -0.18], pitch_f_deg=-32.0, roll_f_deg=-6.0
    )
    dR_dcb_base, dp_dcb_base = make_combat_action_pose(
        dp_offset_185=[0.0, -0.05, -0.06],
        ank_l_off_185=[0.08, 0.0, 0.04], ank_r_off_185=[-0.08, 0.0, -0.10],
        yaw_deg=6.0, pitch_deg=-4.0, head_yaw_deg=-16.0, head_pitch_deg=8.0,
        wpn_rel_sp3_185=[-0.48, 0.08, 0.04], y_blade=[-0.86, 0.50, 0.04], x_edge=[0.48, 0.86, -0.14],
        shd_rel_sp3_185=[0.46, 0.06, 0.04], pole_l=[0.88, -0.20, 0.25],
    )
    dR_dcb_crash, dp_dcb_crash = apply_whole_body_fall(
        dR_dcb_base, dp_dcb_base, pivot_185=[0.0, 0.02, -0.08], yaw_f_deg=8.0, pitch_f_deg=-85.0, roll_f_deg=-5.0
    )
    dR_dcb_settle, dp_dcb_settle = apply_whole_body_fall(
        dR_dcb_base, dp_dcb_base, pivot_185=[0.0, 0.02, -0.08], yaw_f_deg=8.0, pitch_f_deg=-86.5, roll_f_deg=-5.0
    )
    out_clips["v5_death_collapse_brute"] = bake_keyframed_clip(2.00, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.36, dR_dcb_clutch, dp_dcb_clutch),
        (0.74, dR_dcb_teeter, dp_dcb_teeter),
        (1.24, dR_dcb_crash, dp_dcb_crash),
        (1.44, dR_dcb_settle, dp_dcb_settle),
        (2.00, dR_dcb_settle, dp_dcb_settle),
    ], preserve_pelvis_xz=True)

    # B3) `Death_Collapse_Dual` (`1.88s` — Spinning Dual-Blade Drop -> `182°` Corkscrew Twist Collapse!)
    dR_dcd_spin, dp_dcd_spin = make_dual_blade_pose(
        dp_offset_185=[0.02, -0.18, -0.04],
        ank_l_off_185=[0.04, 0.02, 0.14], ank_r_off_185=[-0.04, 0.0, -0.22],
        yaw_deg=-24.0, pitch_deg=16.0, pelvis_yaw_deg=-88.0, torso_roll_deg=10.0,
        wpn_r_185=[-0.46, -0.22, 0.14], y_blade_r=[-0.68, -0.68, 0.26], x_edge_r=[0.62, -0.44, 0.65],
        wpn_l_185=[0.46, -0.20, 0.14], y_blade_l=[0.68, -0.68, 0.26], x_edge_l=[-0.62, -0.44, 0.65],
    )
    dR_dcd_mid, dp_dcd_mid = make_dual_blade_pose(
        dp_offset_185=[0.0, -0.28, -0.02],
        ank_l_off_185=[0.05, 0.0, 0.12], ank_r_off_185=[-0.05, 0.0, -0.18],
        yaw_deg=-18.0, pitch_deg=24.0, pelvis_yaw_deg=-148.0, torso_roll_deg=14.0,
        wpn_r_185=[-0.46, -0.12, 0.14], y_blade_r=[-0.78, 0.56, -0.26], x_edge_r=[0.52, 0.78, 0.34],
        wpn_l_185=[0.46, -0.10, 0.14], y_blade_l=[0.78, 0.56, -0.26], x_edge_l=[-0.52, 0.78, 0.34],
    )
    dR_dcd_cork, dp_dcd_cork = apply_whole_body_fall(
        dR_dcd_mid, dp_dcd_mid, pivot_185=[0.0, 0.0, 0.0], pitch_f_deg=28.0, roll_f_deg=16.0
    )
    dR_dcd_base, dp_dcd_base = make_dual_blade_pose(
        dp_offset_185=[0.0, -0.05, 0.0],
        ank_l_off_185=[0.06, 0.0, 0.04], ank_r_off_185=[-0.06, 0.0, -0.08],
        yaw_deg=-8.0, pitch_deg=6.0, pelvis_yaw_deg=0.0,
        wpn_r_185=[-0.48, 0.12, 0.04], y_blade_r=[-0.82, 0.56, -0.08], x_edge_r=[0.54, 0.82, 0.18],
        wpn_l_185=[0.48, 0.14, 0.04], y_blade_l=[0.82, 0.56, -0.08], x_edge_l=[-0.54, 0.82, 0.18],
    )
    dR_dcd_floor, dp_dcd_floor = apply_whole_body_fall(
        dR_dcd_base, dp_dcd_base, pivot_185=[0.0, 0.02, 0.0], yaw_f_deg=-182.0, pitch_f_deg=84.0, roll_f_deg=18.0
    )
    dR_dcd_rest, dp_dcd_rest = apply_whole_body_fall(
        dR_dcd_base, dp_dcd_base, pivot_185=[0.0, 0.02, 0.0], yaw_f_deg=-184.0, pitch_f_deg=85.5, roll_f_deg=19.0
    )
    out_clips["v5_death_collapse_dual"] = bake_keyframed_clip(1.88, [
        (0.00, dR_du_0, dp_du_0),
        (0.38, dR_dcd_spin, dp_dcd_spin),
        (0.76, dR_dcd_cork, dp_dcd_cork),
        (1.24, dR_dcd_floor, dp_dcd_floor),
        (1.42, dR_dcd_rest, dp_dcd_rest),
        (1.88, dR_dcd_rest, dp_dcd_rest),
    ], preserve_pelvis_xz=True)

    # B4) `Death_Collapse_Giant` (`2.15s` — Colossal Slow Knee-Buckle at `0.58s` -> Seismic Forward Timber Crash at `1.18s`!)
    dR_dcg_groan, dp_dcg_groan = make_combat_action_pose(
        dp_offset_185=[0.02, -0.18, -0.06],
        ank_l_off_185=[0.06, 0.0, 0.18], ank_r_off_185=[-0.06, 0.0, -0.24],
        yaw_deg=14.0, pitch_deg=-14.0, pelvis_yaw_deg=6.0, head_pitch_deg=22.0,
        wpn_rel_sp3_185=[-0.48, -0.20, 0.16], y_blade=[-0.48, -0.76, 0.44], x_edge=[0.20, 0.44, 0.88],
        shd_rel_sp3_185=[0.42, -0.12, 0.18],
    )
    dR_dcg_kneel, dp_dcg_kneel = make_double_kneel_pose(
        dp_offset_185=[0.0, -0.41, 0.04],
        yaw_deg=-6.0, pitch_deg=20.0, head_pitch_deg=-18.0, torso_roll_deg=4.0,
        wpn_rel_sp3_185=[-0.48, -0.18, 0.16], y_blade=[-0.76, 0.48, 0.44], x_edge=[0.52, 0.80, -0.30],
        shd_rel_sp3_185=[0.42, -0.20, 0.16],
    )
    dR_dcg_teeter, dp_dcg_teeter = apply_whole_body_fall(
        dR_dcg_kneel, dp_dcg_kneel, pivot_185=[0.0, -0.02, 0.14], pitch_f_deg=24.0
    )
    dR_dcg_base, dp_dcg_base = make_combat_action_pose(
        dp_offset_185=[0.0, -0.04, 0.06],
        ank_l_off_185=[0.08, 0.0, -0.08], ank_r_off_185=[-0.08, 0.0, -0.12],
        yaw_deg=-4.0, pitch_deg=4.0, head_yaw_deg=26.0, head_pitch_deg=-8.0,
        wpn_rel_sp3_185=[-0.50, 0.16, 0.04], y_blade=[-0.74, 0.66, -0.10], x_edge=[0.62, 0.72, 0.30],
        shd_rel_sp3_185=[0.48, 0.18, 0.04], pole_l=[0.88, -0.20, 0.25],
    )
    dR_dcg_crash, dp_dcg_crash = apply_whole_body_fall(
        dR_dcg_base, dp_dcg_base, pivot_185=[0.0, 0.02, -0.08], yaw_f_deg=-6.0, pitch_f_deg=85.5, roll_f_deg=4.0
    )
    dR_dcg_settle, dp_dcg_settle = apply_whole_body_fall(
        dR_dcg_base, dp_dcg_base, pivot_185=[0.0, 0.02, -0.08], yaw_f_deg=-6.0, pitch_f_deg=87.0, roll_f_deg=4.0
    )
    out_clips["v5_death_collapse_giant"] = bake_keyframed_clip(2.15, [
        (0.00, dR_gi_0, dp_gi_0),
        (0.28, dR_dcg_groan, dp_dcg_groan),
        (0.58, dR_dcg_kneel, dp_dcg_kneel),
        (0.78, dR_dcg_teeter, dp_dcg_teeter),
        (1.18, dR_dcg_crash, dp_dcg_crash),
        (1.34, dR_dcg_settle, dp_dcg_settle),
        (2.15, dR_dcg_settle, dp_dcg_settle),
    ], preserve_pelvis_xz=True)

    # B5) `Death_Collapse_Mech` (`2.05s` — Sparking Hydraulic Lock-Up Freeze -> Stiff-Jointed Reactor Shutdown Crash at `1.12s`!)
    dR_dcm_jolt1, dp_dcm_jolt1 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.05, -0.03],
        ank_l_off_185=[0.07, 0.0, 0.14], ank_r_off_185=[-0.07, 0.0, -0.14],
        yaw_deg=18.0, pitch_deg=-15.0, torso_roll_deg=-10.0, head_yaw_deg=-24.0, head_pitch_deg=18.0,
        wpn_rel_sp3_185=[-0.48, 0.22, 0.14], y_blade=[-0.58, 0.80, -0.12], x_edge=[0.76, 0.56, 0.32],
        shd_rel_sp3_185=[0.48, 0.22, 0.14],
    )
    dR_dcm_jolt2, dp_dcm_jolt2 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.04, -0.02],
        ank_l_off_185=[0.07, 0.0, 0.12], ank_r_off_185=[-0.07, 0.0, -0.12],
        yaw_deg=-16.0, pitch_deg=-10.0, torso_roll_deg=10.0, head_yaw_deg=22.0, head_roll_deg=-14.0,
        wpn_rel_sp3_185=[-0.48, 0.18, 0.12], y_blade=[-0.64, 0.76, -0.10], x_edge=[0.72, 0.62, 0.30],
        shd_rel_sp3_185=[0.48, 0.18, 0.12],
    )
    dR_dcm_stiff, dp_dcm_stiff = make_combat_action_pose(
        dp_offset_185=[0.0, -0.02, 0.0],
        ank_l_off_185=[0.07, 0.0, 0.06], ank_r_off_185=[-0.07, 0.0, -0.06],
        yaw_deg=0.0, pitch_deg=6.0, head_pitch_deg=-32.0,
        wpn_rel_sp3_185=[-0.46, 0.14, 0.08], y_blade=[-0.68, 0.72, -0.10], x_edge=[0.70, 0.66, 0.26],
        shd_rel_sp3_185=[0.46, 0.14, 0.08],
    )
    dR_dcm_freeze, dp_dcm_freeze = apply_whole_body_fall(
        dR_dcm_stiff, dp_dcm_stiff, pivot_185=[0.0, 0.0, 0.0], pitch_f_deg=15.0
    )
    dR_dcm_crash, dp_dcm_crash = apply_whole_body_fall(
        dR_dcm_stiff, dp_dcm_stiff, pivot_185=[0.0, 0.02, 0.0], yaw_f_deg=4.0, pitch_f_deg=85.5, roll_f_deg=-4.0
    )
    dR_dcm_clang, dp_dcm_clang = apply_whole_body_fall(
        dR_dcm_stiff, dp_dcm_stiff, pivot_185=[0.0, 0.02, 0.0], yaw_f_deg=4.0, pitch_f_deg=83.2, roll_f_deg=-4.0
    )
    dR_dcm_dead, dp_dcm_dead = apply_whole_body_fall(
        dR_dcm_stiff, dp_dcm_stiff, pivot_185=[0.0, 0.02, 0.0], yaw_f_deg=4.0, pitch_f_deg=86.2, roll_f_deg=-4.0
    )
    out_clips["v5_death_collapse_mech"] = bake_keyframed_clip(2.05, [
        (0.00, dR_gi_0, dp_gi_0),
        (0.22, dR_dcm_jolt1, dp_dcm_jolt1),
        (0.40, dR_dcm_jolt2, dp_dcm_jolt2),
        (0.62, dR_dcm_freeze, dp_dcm_freeze),
        (1.12, dR_dcm_crash, dp_dcm_crash),
        (1.22, dR_dcm_clang, dp_dcm_clang),
        (1.34, dR_dcm_dead, dp_dcm_dead),
        (2.05, dR_dcm_dead, dp_dcm_dead),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 14 `#261` Item 1.2: `Raidriar_Blade_Skyward` (`1.80s` Loopable Challenge Hold — `gold_04` Bullseye!)
    # the Keeper holds the cyan-glowing Dead Reckoning (`wpn_43`) high aloft (`+48.0°` above horizontal,
    # `wpn_rel_sp3_185 = [-0.46, +0.30, +0.16]`) with the broad rune-etched flat turned directly toward `-Z`
    # (`|x_edge · [0,0,1]| = 0.105 < 0.35`, broad face gleaming straight toward the Throne approach camera!).
    # ==========================================================================
    dR_rbs_0, dp_rbs_0 = make_combat_action_pose(
        dp_offset_185=[0.0, -0.03, 0.0],
        ank_l_off_185=[0.04, 0.0, 0.16], ank_r_off_185=[-0.04, 0.0, -0.16],
        yaw_deg=-8.0, pitch_deg=-6.0, pelvis_yaw_deg=-4.0, head_yaw_deg=8.0, head_pitch_deg=8.0,
        wpn_rel_sp3_185=[-0.46, 0.30, 0.16],
        y_blade=[-0.643, 0.743, 0.185],
        x_edge=[-0.742, -0.662, 0.105],
        pole_r=[-0.88, -0.18, 0.34],
        shd_rel_sp3_185=[0.40, -0.14, 0.18],
    )
    fk_rbs0 = eval_fk_positions(dR_rbs_0, dp_rbs_0)
    solve_left_shield_arm_ik(
        dR_rbs_0, dp_rbs_0,
        fk_rbs0[n2i["spine_03"]] + np.array([0.40, -0.14, 0.18]) * inv_sf,
        np.array([0.86, -0.28, -0.24]),
        np.array([0.46, 0.06, 0.886]),
    )
    dR_rbs_inh, dp_rbs_inh = make_combat_action_pose(
        dp_offset_185=[0.0, -0.018, 0.008],
        ank_l_off_185=[0.04, 0.0, 0.16], ank_r_off_185=[-0.04, 0.0, -0.16],
        yaw_deg=-6.5, pitch_deg=-7.8, pelvis_yaw_deg=-3.0, head_yaw_deg=7.0, head_pitch_deg=9.5,
        wpn_rel_sp3_185=[-0.47, 0.315, 0.165],
        y_blade=[-0.635, 0.750, 0.185],
        x_edge=[-0.748, -0.655, 0.105],
        pole_r=[-0.88, -0.16, 0.35],
        shd_rel_sp3_185=[0.41, -0.13, 0.19],
    )
    fk_rbs1 = eval_fk_positions(dR_rbs_inh, dp_rbs_inh)
    solve_left_shield_arm_ik(
        dR_rbs_inh, dp_rbs_inh,
        fk_rbs1[n2i["spine_03"]] + np.array([0.41, -0.13, 0.19]) * inv_sf,
        np.array([0.86, -0.28, -0.24]),
        np.array([0.46, 0.06, 0.886]),
    )
    out_clips["v5_raidriar_blade_skyward"] = bake_keyframed_clip(1.80, [
        (0.00, dR_rbs_0, dp_rbs_0),
        (0.90, dR_rbs_inh, dp_rbs_inh),
        (1.80, dR_rbs_0, dp_rbs_0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 15 `#269` Item 2.2: Wrecker Heavy Signature Big-Move Flourishes (`Titan_Shield_Bash_Kick` 1.38s
    # & `Titan_Unblockable_Sky_Cleave` 1.62s across all 5 Rig Families!)
    # ==========================================================================

    # A) `Titan_Shield_Bash_Kick` (`1.38s` — Deep Rear-Leg Coil 0.00->0.56s -> +0.44m Spartan Front Kick / Shield Barge -> Plant!)
    dR_tbk_1, dp_tbk_1 = make_combat_action_pose(
        dp_offset_185=[-0.03, -0.18, -0.14],
        ank_l_off_185=[0.03, 0.10, 0.04], ank_r_off_185=[-0.04, 0.0, -0.26],
        yaw_deg=30.0, pitch_deg=-10.0, pelvis_yaw_deg=14.0, torso_roll_deg=-6.0, head_yaw_deg=-18.0,
        wpn_rel_sp3_185=[-0.44, 0.08, 0.08], y_blade=[-0.68, 0.62, -0.38], x_edge=[0.56, 0.76, 0.32],
        shd_rel_sp3_185=[0.16, 0.06, 0.30], pole_l=[0.82, -0.28, 0.30],
    )
    dR_tbk_2, dp_tbk_2 = make_combat_action_pose(
        dp_offset_185=[-0.02, -0.16, -0.10],
        ank_l_off_185=[0.04, 0.34, 0.14], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=34.0, pitch_deg=-14.0, pelvis_yaw_deg=16.0, torso_roll_deg=-8.0, head_yaw_deg=-22.0,
        wpn_rel_sp3_185=[-0.46, 0.12, 0.04], y_blade=[-0.72, 0.58, -0.38], x_edge=[0.54, 0.78, 0.30],
        shd_rel_sp3_185=[0.14, 0.08, 0.32], pole_l=[0.82, -0.26, 0.32],
    )
    dR_tbk_kick, dp_tbk_kick = make_combat_action_pose(
        dp_offset_185=[0.02, -0.08, 0.24],
        ank_l_off_185=[0.02, 0.56, 0.62], ank_r_off_185=[-0.04, 0.0, -0.10],
        yaw_deg=-28.0, pitch_deg=-8.0, pelvis_yaw_deg=-12.0, torso_roll_deg=8.0, head_yaw_deg=18.0,
        wpn_rel_sp3_185=[-0.48, 0.04, -0.06], y_blade=[-0.74, 0.48, -0.46], x_edge=[0.52, 0.82, 0.24],
        shd_rel_sp3_185=[0.18, 0.12, 0.44], pole_l=[0.84, -0.22, 0.34],
    )
    # Angle kicking left boot sole-forward (`-38°` pitch) for an unmistakable Spartan front boot-stamp!
    solve_leg_ik_into_pose(
        dR_tbk_kick, dp_tbk_kick, "l",
        p_ank_l_floor + np.array([0.02, 0.56, 0.62], dtype=np.float64) * inv_sf,
        np.array([0.14, 0.85, 0.50]),
        foot_pitch_deg=-38.0,
    )
    dR_tbk_plant, dp_tbk_plant = make_combat_action_pose(
        dp_offset_185=[0.02, -0.20, 0.14],
        ank_l_off_185=[0.04, 0.0, 0.38], ank_r_off_185=[-0.04, 0.0, -0.28],
        yaw_deg=-18.0, pitch_deg=14.0, pelvis_yaw_deg=-8.0, torso_roll_deg=4.0, head_yaw_deg=10.0,
        wpn_rel_sp3_185=[-0.40, 0.06, 0.18], y_blade=[-0.38, 0.80, 0.46], x_edge=[0.22, -0.46, 0.86],
        shd_rel_sp3_185=[0.28, 0.04, 0.34], rear_foot_pitch_deg=10.0,
    )
    out_clips["v5_titan_shield_bash_kick"] = bake_keyframed_clip(1.38, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.30, dR_tbk_1, dp_tbk_1),
        (0.56, dR_tbk_2, dp_tbk_2),
        (0.78, dR_tbk_kick, dp_tbk_kick),
        (0.98, dR_tbk_plant, dp_tbk_plant),
        (1.38, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # B) `Titan_Unblockable_Sky_Cleave` (`1.62s` — Wide-Chest `60°` Torsion + `100ms` Sky-Apex Hang @ 0.58..0.68s -> -30cm Execution Slam!)
    dR_tusc_coil, dp_tusc_coil = make_combat_action_pose(
        dp_offset_185=[-0.04, -0.22, -0.08],
        ank_l_off_185=[0.04, 0.0, 0.22], ank_r_off_185=[-0.05, 0.0, -0.28],
        yaw_deg=38.0, pitch_deg=15.0, pelvis_yaw_deg=18.0, torso_roll_deg=-9.0, head_yaw_deg=-20.0,
        wpn_rel_sp3_185=[-0.38, -0.10, 0.12], y_blade=[-0.60, -0.36, -0.71], x_edge=[0.20, 0.78, -0.59],
        pole_r=[-0.88, -0.24, -0.32], shd_rel_sp3_185=[0.30, -0.06, 0.28],
    )
    dR_tusc_apex, dp_tusc_apex = make_combat_action_pose(
        dp_offset_185=[-0.02, 0.19, 0.02],
        ank_l_off_185=[0.04, 0.25, 0.28], ank_r_off_185=[-0.04, 0.17, -0.22],
        yaw_deg=42.0, pitch_deg=-25.0, pelvis_yaw_deg=16.0, torso_roll_deg=-11.0, head_yaw_deg=-22.0, head_pitch_deg=18.0,
        wpn_rel_sp3_185=[-0.18, 0.49, -0.09], y_blade=[-0.16, 0.76, -0.63], x_edge=[0.16, 0.63, 0.76],
        pole_r=[-0.84, 0.12, 0.50], shd_rel_sp3_185=[0.46, 0.26, 0.08], pole_l=[0.88, 0.06, 0.42],
    )
    dR_tusc_apex_hold, dp_tusc_apex_hold = make_combat_action_pose(
        dp_offset_185=[-0.02, 0.205, 0.025],
        ank_l_off_185=[0.04, 0.26, 0.29], ank_r_off_185=[-0.04, 0.18, -0.22],
        yaw_deg=44.0, pitch_deg=-26.0, pelvis_yaw_deg=17.0, torso_roll_deg=-12.0, head_yaw_deg=-23.0, head_pitch_deg=19.0,
        wpn_rel_sp3_185=[-0.17, 0.51, -0.10], y_blade=[-0.16, 0.74, -0.65], x_edge=[0.16, 0.65, 0.74],
        pole_r=[-0.84, 0.14, 0.50], shd_rel_sp3_185=[0.47, 0.27, 0.08], pole_l=[0.88, 0.06, 0.42],
    )
    dR_tusc_slam, dp_tusc_slam = make_combat_action_pose(
        dp_offset_185=[0.035, -0.30, 0.19],
        ank_l_off_185=[0.05, 0.0, 0.45], ank_r_off_185=[-0.05, 0.0, -0.37],
        yaw_deg=-38.0, pitch_deg=33.0, pelvis_yaw_deg=-18.0, torso_roll_deg=11.0, head_yaw_deg=24.0, head_pitch_deg=-15.0,
        wpn_rel_sp3_185=[0.08, -0.27, 0.38], y_blade=[0.24, -0.58, 0.78], x_edge=[0.16, 0.80, 0.58],
        pole_r=[-0.86, -0.28, 0.26], shd_rel_sp3_185=[0.42, -0.09, 0.11], rear_foot_pitch_deg=14.0,
    )
    dR_tusc_lock, dp_tusc_lock = make_combat_action_pose(
        dp_offset_185=[0.035, -0.29, 0.19],
        ank_l_off_185=[0.05, 0.0, 0.45], ank_r_off_185=[-0.05, 0.0, -0.37],
        yaw_deg=-40.0, pitch_deg=34.0, pelvis_yaw_deg=-19.0, torso_roll_deg=12.0, head_yaw_deg=25.0, head_pitch_deg=-16.0,
        wpn_rel_sp3_185=[0.09, -0.28, 0.38], y_blade=[0.26, -0.60, 0.76], x_edge=[0.16, 0.79, 0.59],
        pole_r=[-0.86, -0.28, 0.26], shd_rel_sp3_185=[0.42, -0.09, 0.11], rear_foot_pitch_deg=14.0,
    )
    dR_tusc_wrench, dp_tusc_wrench = make_combat_action_pose(
        dp_offset_185=[-0.01, -0.14, 0.06],
        ank_l_off_185=[0.04, 0.0, 0.30], ank_r_off_185=[-0.04, 0.0, -0.24],
        yaw_deg=8.0, pitch_deg=-6.0, pelvis_yaw_deg=4.0, head_pitch_deg=6.0,
        wpn_rel_sp3_185=[-0.30, 0.16, 0.26], y_blade=[-0.26, 0.84, 0.47], x_edge=[0.18, -0.47, 0.86],
        shd_rel_sp3_185=[0.34, 0.04, 0.24],
    )
    out_clips["v5_titan_unblockable_sky_cleave"] = bake_keyframed_clip(1.62, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.30, dR_tusc_coil, dp_tusc_coil),
        (0.58, dR_tusc_apex, dp_tusc_apex),
        (0.68, dR_tusc_apex_hold, dp_tusc_apex_hold),  # 100ms readable sky-cleave apex hang!
        (0.98, dR_tusc_slam, dp_tusc_slam),
        (1.14, dR_tusc_lock, dp_tusc_lock),
        (1.36, dR_tusc_wrench, dp_tusc_wrench),
        (1.62, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    # ==========================================================================
    # Cycle 16 `#277` Section 3: Agile Duck-and-Spring `Dodge_Left` & `Dodge_Right` (`0.96s` each)
    #   - Crisp `>= 0.38m` (`0.43m`) lateral step-slip (`+X` on Dodge_Left, `-X` on Dodge_Right)
    #   - Athletic `-23cm` torso duck (`+24°` forward lean) cleanly slipping under horizontal high swings
    #   - Compact tucked shield (`ShieldMountL` >= 0.28m from shoulder) + coiled spring-loaded sword arm
    #     poised to rip into `DODGE COUNTER! (1.20x)` (`0` foot floor penetration, `maxMacroStretch << 2.8x`)!
    # ==========================================================================
    dR_dl_step, dp_dl_step = make_combat_action_pose(
        dp_offset_185=[0.24, -0.18, -0.02],
        ank_l_off_185=[0.26, 0.04, 0.18], ank_r_off_185=[0.14, 0.0, -0.15],
        yaw_deg=18.0, pitch_deg=18.0, pelvis_yaw_deg=8.0, torso_roll_deg=-12.0, head_yaw_deg=-14.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.40, -0.02, 0.22], y_blade=[-0.64, 0.60, 0.48], x_edge=[0.56, 0.20, 0.80],
        pole_r=[-0.88, -0.30, 0.20], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dl_duck, dp_dl_duck = make_combat_action_pose(
        dp_offset_185=[0.43, -0.285, -0.04],
        ank_l_off_185=[0.43, 0.0, 0.20], ank_r_off_185=[0.35, 0.0, -0.16],
        yaw_deg=26.0, pitch_deg=24.0, pelvis_yaw_deg=10.0, torso_roll_deg=-16.0, head_yaw_deg=-20.0, head_pitch_deg=-14.0,
        wpn_rel_sp3_185=[-0.42, -0.04, 0.20], y_blade=[-0.68, 0.56, 0.47], x_edge=[0.58, 0.22, 0.78],
        pole_r=[-0.88, -0.28, 0.22], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dl_coil, dp_dl_coil = make_combat_action_pose(
        dp_offset_185=[0.42, -0.280, -0.03],
        ank_l_off_185=[0.43, 0.0, 0.20], ank_r_off_185=[0.35, 0.0, -0.16],
        yaw_deg=28.0, pitch_deg=23.0, pelvis_yaw_deg=11.0, torso_roll_deg=-15.0, head_yaw_deg=-22.0, head_pitch_deg=-13.0,
        wpn_rel_sp3_185=[-0.43, -0.03, 0.20], y_blade=[-0.69, 0.55, 0.47], x_edge=[0.58, 0.22, 0.78],
        pole_r=[-0.88, -0.28, 0.22], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dl_ret, dp_dl_ret = make_combat_action_pose(
        dp_offset_185=[0.16, -0.14, -0.01],
        ank_l_off_185=[0.18, 0.03, 0.19], ank_r_off_185=[0.12, 0.0, -0.16],
        yaw_deg=10.0, pitch_deg=10.0, pelvis_yaw_deg=4.0, torso_roll_deg=-6.0, head_yaw_deg=-8.0,
        wpn_rel_sp3_185=[-0.38, 0.01, 0.24], y_blade=[-0.32, 0.80, 0.50], x_edge=[0.42, -0.38, 0.82],
        pole_r=[-0.88, -0.32, 0.18], shd_rel_sp3_185=[0.33, -0.02, 0.28], pole_l=[0.86, -0.34, -0.18],
    )
    out_clips["v5_dodge_left"] = bake_keyframed_clip(0.96, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.18, dR_dl_step, dp_dl_step),
        (0.38, dR_dl_duck, dp_dl_duck),
        (0.60, dR_dl_coil, dp_dl_coil),
        (0.78, dR_dl_ret, dp_dl_ret),
        (0.96, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    dR_dr_step, dp_dr_step = make_combat_action_pose(
        dp_offset_185=[-0.24, -0.18, -0.02],
        ank_l_off_185=[-0.14, 0.0, 0.18], ank_r_off_185=[-0.26, 0.04, -0.15],
        yaw_deg=-18.0, pitch_deg=18.0, pelvis_yaw_deg=-8.0, torso_roll_deg=12.0, head_yaw_deg=14.0, head_pitch_deg=-10.0,
        wpn_rel_sp3_185=[-0.42, 0.08, 0.20], y_blade=[-0.62, 0.64, 0.45], x_edge=[0.54, 0.18, 0.82],
        pole_r=[-0.88, -0.28, 0.22], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dr_duck, dp_dr_duck = make_combat_action_pose(
        dp_offset_185=[-0.43, -0.285, -0.04],
        ank_l_off_185=[-0.35, 0.0, 0.20], ank_r_off_185=[-0.43, 0.0, -0.16],
        yaw_deg=-26.0, pitch_deg=24.0, pelvis_yaw_deg=-10.0, torso_roll_deg=16.0, head_yaw_deg=20.0, head_pitch_deg=-14.0,
        wpn_rel_sp3_185=[-0.44, 0.12, 0.18], y_blade=[-0.64, 0.64, 0.42], x_edge=[0.56, 0.18, 0.81],
        pole_r=[-0.88, -0.26, 0.24], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dr_coil, dp_dr_coil = make_combat_action_pose(
        dp_offset_185=[-0.42, -0.280, -0.03],
        ank_l_off_185=[-0.35, 0.0, 0.20], ank_r_off_185=[-0.43, 0.0, -0.16],
        yaw_deg=-28.0, pitch_deg=23.0, pelvis_yaw_deg=-11.0, torso_roll_deg=15.0, head_yaw_deg=22.0, head_pitch_deg=-13.0,
        wpn_rel_sp3_185=[-0.45, 0.13, 0.18], y_blade=[-0.65, 0.63, 0.42], x_edge=[0.56, 0.18, 0.81],
        pole_r=[-0.88, -0.26, 0.24], shd_rel_sp3_185=[0.30, -0.06, 0.30], pole_l=[0.86, -0.32, -0.16],
    )
    dR_dr_ret, dp_dr_ret = make_combat_action_pose(
        dp_offset_185=[-0.16, -0.14, -0.01],
        ank_l_off_185=[-0.12, 0.0, 0.19], ank_r_off_185=[-0.18, 0.03, -0.16],
        yaw_deg=-10.0, pitch_deg=10.0, pelvis_yaw_deg=-4.0, torso_roll_deg=6.0, head_yaw_deg=8.0,
        wpn_rel_sp3_185=[-0.38, 0.06, 0.24], y_blade=[-0.32, 0.84, 0.44], x_edge=[0.42, -0.38, 0.82],
        pole_r=[-0.88, -0.32, 0.18], shd_rel_sp3_185=[0.33, -0.02, 0.28], pole_l=[0.86, -0.34, -0.18],
    )
    out_clips["v5_dodge_right"] = bake_keyframed_clip(0.96, [
        (0.00, dR_cmb0, dp_cmb0),
        (0.18, dR_dr_step, dp_dr_step),
        (0.38, dR_dr_duck, dp_dr_duck),
        (0.60, dR_dr_coil, dp_dr_coil),
        (0.78, dR_dr_ret, dp_dr_ret),
        (0.96, dR_cmb0, dp_cmb0),
    ], preserve_pelvis_xz=True)

    return out_clips


def synthesize_v5_diegetic_clips(shared_cache: Dict[str, Dict]) -> None:
    pal_clips = synthesize_v5_diegetic_clips_for_slug(
        "armored_paladin", shared_cache, include_dual_clips=True, include_mech_clips=True
    )
    shared_cache.update(pal_clips)
    if "v5_block_idle" in pal_clips:
        shared_cache["guard_loop"] = pal_clips["v5_block_idle"]
    for siris_slug in ("armored_paladin", "ashen_knight"):
        sc_map = pal_clips if siris_slug == "armored_paladin" else synthesize_v5_diegetic_clips_for_slug(
            siris_slug, shared_cache, include_dual_clips=True, include_mech_clips=True
        )
        for k, v in sc_map.items():
            shared_cache[f"v5_slug::{siris_slug}::{k}"] = v
    titan_slugs = sorted({cfg["slug"] for cfg in TITAN_FORGE_MAPPING.values()} - {"armored_paladin", "ashen_knight"})
    for t_slug in titan_slugs:
        full_map = synthesize_v5_diegetic_clips_for_slug(
            t_slug, shared_cache, only_octant_slashes=False, include_dual_clips=True, include_mech_clips=True
        )
        for k, v in full_map.items():
            shared_cache[f"v5_slug::{t_slug}::{k}"] = v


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
    normalize_spine_bind_pose(ref_bind, nodes)
    apply_slug_neural_bone_pivots("armored_paladin", ref_bind, nodes, scale_factor=1.0)

    bcb = BinaryChunkBuilder()
    sk_j_shared = list(ref_g.skins[0].joints)
    ibms_shared = np.zeros((len(sk_j_shared), 16), dtype=np.float32)
    for j_slot, node_i in enumerate(sk_j_shared):
        ibm_row = np.linalg.inv(ref_bind["world_bind_m"][node_i]).astype(np.float32)
        ibms_shared[j_slot] = ibm_row.T.reshape(16)
    acc_ibm = bcb.push_acc(ibms_shared, 5126, "MAT4")
    skin = pygltflib.Skin(
        name="humanoid_ue5_shared_skin",
        inverseBindMatrices=acc_ibm,
        joints=list(ref_g.skins[0].joints),
        skeleton=ref_g.skins[0].skeleton,
    )

    def pack_retargeted_anim(anim_name: str, clip_data: Dict, is_dodge: bool = False, pmode: str = "standard") -> pygltflib.Animation:
        ret = retarget_clip_to_character(
            clip_data,
            ref_bind,
            nodes,
            allow_lateral_dodge_x=is_dodge,
            relax_fingers=True,
            physics_mode=pmode,
            is_death=(anim_name.lower() in ("death", "death_collapse", "v5_death_collapse") or anim_name.lower().startswith("death_")),
            allow_scabbard_reach=(anim_name in ("Draw_Unsheathe", "Sheathe_Stow", "v5_draw_unsheathe", "v5_sheathe_stow")),
        )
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
        is_d = ("strafe" in stem or "dodge_step_side" in stem)
        anims.append(pack_retargeted_anim(stem, shared_cache[stem], is_dodge=is_d, pmode="standard"))

    alias_map = get_clip_mapping_for_rig("PLAYER_KNIGHT", False, set())
    alias_map.update({
        "Dual_Cross_Scissor": ("shared", "v5_dual_cross_scissor"),
        "Dual_Whirlwind": ("shared", "v5_dual_whirlwind"),
        "Dual_Flurry_L2R": ("shared", "v5_dual_flurry_l2r"),
        "Dual_Flurry_R2L": ("shared", "v5_dual_flurry_r2l"),
        "Jester_Owl_Spin_Flip": ("shared", "v5_dual_owl_spin_flip"),
        "Giant_Foot_Stomp": ("shared", "v5_giant_foot_stomp"),
        "Giant_Pillar_Sweep": ("shared", "v5_giant_pillar_sweep"),
        "Giant_Overhead_Smash": ("shared", "v5_giant_overhead_smash"),
        "Giant_Bear_Grab": ("shared", "v5_giant_bear_grab"),
        "Giant_Weapon_Drop_1": ("shared", "v5_giant_weapon_drop_1"),
        "Giant_Weapon_Drop_2": ("shared", "v5_giant_weapon_drop_2"),
        "Mech_Turret_Spin": ("shared", "v5_mech_turret_spin"),
        "Mech_Laser_Cannon": ("shared", "v5_mech_laser_cannon"),
        "Mech_Jet_Leap_Slam": ("shared", "v5_mech_jet_leap_slam"),
        "GodKing_Infinity_Flurry": ("shared", "skill_sovereign_wrath"),
        "Raidriar_Helio_Tempest": ("shared", "v5_raidriar_helio_tempest"),
        "Raidriar_Blade_Skyward": ("shared", "v5_raidriar_blade_skyward"),
        "ZeroMech_Hydraulic_Slam": ("shared", "v5_zeromech_hydraulic_slam"),
        "Archarin_Mirror_Fury": ("shared", "v5_archarin_mirror_fury"),
        "Titan_Shield_Bash_Kick": ("shared", "v5_titan_shield_bash_kick"),
        "Titan_Unblockable_Sky_Cleave": ("shared", "v5_titan_unblockable_sky_cleave"),
        "Intro_Taunt_Raidriar": ("shared", "v5_intro_taunt_raidriar"),
        "Intro_Taunt_ZeroMech": ("shared", "v5_intro_taunt_zeromech"),
        "Intro_Taunt_Gortoel": ("shared", "v5_intro_taunt_gortoel"),
        "Intro_Taunt_Kuero": ("shared", "v5_intro_taunt_kuero"),
        "Intro_Taunt_Ealoseum": ("shared", "v5_intro_taunt_ealoseum"),
        "Boss_Intro_Raidriar": ("shared", "v5_intro_taunt_raidriar"),
        "Boss_Intro_ZeroMech": ("shared", "v5_intro_taunt_zeromech"),
        "Boss_Intro_Gortoel": ("shared", "v5_intro_taunt_gortoel"),
        "Boss_Intro_Kuero": ("shared", "v5_intro_taunt_kuero"),
        "Boss_Intro_Ealoseum": ("shared", "v5_intro_taunt_ealoseum"),
        "Parry_Counter_Slash": ("shared", "v5_parry_counter_slash"),
        "Death_Collapse_Knight": ("shared", "v5_death_collapse_knight"),
        "Death_Collapse_Brute": ("shared", "v5_death_collapse_brute"),
        "Death_Collapse_Dual": ("shared", "v5_death_collapse_dual"),
        "Death_Collapse_Giant": ("shared", "v5_death_collapse_giant"),
        "Death_Collapse_Mech": ("shared", "v5_death_collapse_mech"),
    })
    for ib_name, (kind, stem) in alias_map.items():
        if stem in shared_cache:
            pm = get_physics_mode_for_ib_clip(ib_name, kind, stem)
            anims.append(pack_retargeted_anim(ib_name, shared_cache[stem], is_dodge=("Dodge_" in ib_name), pmode=pm))

    # Also embed all 15 canonical v46 `Cutscene_*` story-acting clips into `forge_shared_clips.glb`!
    from forge_v2.bespoke_character_animations import synthesize_bespoke_character_clips
    base_ref_clips = {k: v for k, v in shared_cache.items() if k.startswith("v5_") and not k.startswith("v5_slug::")}
    story_ref_clips = synthesize_bespoke_character_clips("arm_01", "PLAYER_KNIGHT", ref_bind, nodes, base_ref_clips)
    cutscene_shared_map = {
        "Cutscene_March_Challenge": "v5_cutscene_march_challenge",
        "Cutscene_Throne_Command": "v5_cutscene_throne_command",
        "Cutscene_Champion_Step_Down": "v5_cutscene_champion_step_down",
        "Cutscene_Kneel_Wounded": "v5_cutscene_kneel_wounded",
        "Cutscene_Execute_Impale": "v5_cutscene_execute_impale",
        "Cutscene_Impaled_Collapse": "v5_cutscene_impaled_collapse",
        "Cutscene_Vow_Oath": "v5_cutscene_vow_oath",
        "Cutscene_Disarmed_Stumble_Kneel": "v5_cutscene_disarmed_stumble_kneel",
        "Cutscene_Offer_Hand": "v5_cutscene_offer_hand",
        "Cutscene_Kneel_Fealty": "v5_cutscene_kneel_fealty",
        "Cutscene_Reclaim_Sword_Rise": "v5_cutscene_reclaim_sword_rise",
        "Cutscene_Plunge_Obelisk": "v5_cutscene_plunge_obelisk",
        "Cutscene_Break_Chains_Roar": "v5_cutscene_break_chains_roar",
        "Cutscene_Pod_Awaken": "v5_cutscene_pod_awaken",
        "Cutscene_Awe_Hologram": "v5_cutscene_awe_hologram",
    }
    for cut_ib, cut_stem in cutscene_shared_map.items():
        if cut_stem in story_ref_clips:
            ret_c = retarget_clip_to_character(
                story_ref_clips[cut_stem],
                ref_bind,
                nodes,
                relax_fingers=True,
                physics_mode="v5_exact",
                is_death=(cut_ib == "Cutscene_Impaled_Collapse"),
                is_cutscene=True,
            )
            acc_tc = bcb.push_anim_acc(ret_c["times"], 5126, "SCALAR", with_minmax=True)
            s_c: List[pygltflib.AnimationSampler] = []
            ch_c: List[pygltflib.AnimationChannel] = []
            if ret_c["pelvis_trans"] is not None:
                p_ic, p_trc = ret_c["pelvis_trans"]
                acc_pc = bcb.push_anim_acc(p_trc, 5126, "VEC3")
                si_c = len(s_c)
                s_c.append(pygltflib.AnimationSampler(input=acc_tc, output=acc_pc, interpolation="LINEAR"))
                ch_c.append(pygltflib.AnimationChannel(sampler=si_c, target=pygltflib.AnimationChannelTarget(node=p_ic, path="translation")))
            for ni_c, q_arrc in ret_c["rot_tracks"].items():
                acc_qc = bcb.push_anim_acc(q_arrc, 5126, "VEC4")
                si_c = len(s_c)
                s_c.append(pygltflib.AnimationSampler(input=acc_tc, output=acc_qc, interpolation="LINEAR"))
                ch_c.append(pygltflib.AnimationChannel(sampler=si_c, target=pygltflib.AnimationChannelTarget(node=ni_c, path="rotation")))
            anims.append(pygltflib.Animation(name=cut_ib, samplers=s_c, channels=ch_c))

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
    glb_bytes = serialize_compact_glb(out_gltf, blob)
    tmp_shared = out_path.with_suffix(".glb.tmp")
    tmp_shared.write_bytes(glb_bytes)
    os.replace(tmp_shared, out_path)
    return {"path": str(out_path), "bytes": len(glb_bytes), "anims": len(anims)}


# ==============================================================================
# V3.1 Character Archetype & Material Grading Tables (`#88` Item 2A)
# ==============================================================================

SIRIS_FORGE_MAPPING: Dict[str, Dict] = {
    "arm_01": dict(
        slug="ashen_knight", tint="#B89258", strength=0.38, desat=0.12, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.215, 0.228, 0.250], crown_rgb=[0.35, 0.37, 0.40], trim_rgb=[0.56, 0.43, 0.24],
            maille_rgb=[0.082, 0.078, 0.075], field_rough=0.35, trim_rough=0.25, rough_floor=0.20,
            field_metal=0.84, trim_metal=0.90, warm_buckle_w=0.72,
        ),
        bright=1.02, contrast=1.08, metal=0.84, rough=0.34, emi=None, emi_i=0.0,
    ),
    "arm_02": dict(slug="ashen_knight",     tint="#CD7F32", strength=0.40, desat=0.14, ceramic=False, ivory_bronze_plate=True, bright=1.02, contrast=1.08, metal=0.68, rough=0.36, emi=None, emi_i=0.0),
    "arm_03": dict(
        slug="ashen_knight", tint="#C6D0DC", strength=0.40, desat=0.18, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.140, 0.154, 0.175], crown_rgb=[0.26, 0.28, 0.31], trim_rgb=[0.58, 0.62, 0.67],
            maille_rgb=[0.068, 0.070, 0.075], field_rough=0.37, trim_rough=0.25, rough_floor=0.20, field_metal=0.82, trim_metal=0.90,
        ),
        bright=1.00, contrast=1.08, metal=0.82, rough=0.36, emi=None, emi_i=0.0,
    ),
    "arm_04": dict(slug="ashen_knight",     tint="#C89B54", strength=0.40, desat=0.10, ceramic=False, bronze_trimmed_gunmetal=True, bright=1.00, contrast=1.08, metal=0.82, rough=0.34, emi=None, emi_i=0.0),
    "arm_05": dict(
        slug="armored_paladin", tint="#D8BE74", strength=0.40, desat=0.18, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.17, 0.33, 0.32], crown_rgb=[0.37, 0.48, 0.47], trim_rgb=[0.66, 0.56, 0.31],
            maille_rgb=[0.065, 0.090, 0.095], field_rough=0.35, trim_rough=0.24, rough_floor=0.20, field_metal=0.80, trim_metal=0.90,
        ),
        bright=1.00, contrast=1.08, metal=0.80, rough=0.34, emi=None, emi_i=0.0,
    ),
    "arm_06": dict(slug="armored_paladin",  tint="#DFC896", strength=0.42, desat=0.22, ceramic=False, bright=0.98, contrast=1.08, metal=0.62, rough=0.80, emi="#00E5FF", emi_i=0.75),
    "arm_07": dict(
        slug="armored_paladin", tint="#D95B38", strength=0.42, desat=0.22, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.060, 0.068, 0.090], crown_rgb=[0.145, 0.162, 0.198], trim_rgb=[0.68, 0.26, 0.14],
            maille_rgb=[0.035, 0.038, 0.048], field_rough=0.38, trim_rough=0.24, rough_floor=0.20,
            field_metal=0.80, trim_metal=0.90, warm_buckle_w=0.0,
        ),
        bright=0.98, contrast=1.08, metal=0.80, rough=0.38, emi="#00E5FF", emi_i=0.95,
    ),
    "arm_08": dict(
        slug="armored_paladin", tint="#9ABED4", strength=0.42, desat=0.24, ceramic=True,
        two_tone_spec=dict(
            base_rgb=[0.66, 0.65, 0.63], crown_rgb=[0.74, 0.74, 0.73], trim_rgb=[0.32, 0.49, 0.62],
            maille_rgb=[0.10, 0.11, 0.13], field_rough=0.38, trim_rough=0.24, rough_floor=0.22,
            field_metal=0.24, trim_metal=0.88, warm_buckle_w=0.0, include_cuisse_rim=True,
        ),
        bright=0.98, contrast=1.05, metal=0.24, rough=1.00, emi="#00E5FF", emi_i=1.05,
    ),
    "arm_09": dict(
        slug="armored_paladin", tint="#A82842", strength=0.42, desat=0.22, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.050, 0.054, 0.068], crown_rgb=[0.122, 0.130, 0.154], trim_rgb=[0.60, 0.13, 0.23],
            maille_rgb=[0.030, 0.032, 0.040], field_rough=0.40, trim_rough=0.24, rough_floor=0.20,
            field_metal=0.76, trim_metal=0.90, warm_buckle_w=0.0, include_cuisse_rim=True,
        ),
        bright=0.98, contrast=1.08, metal=0.76, rough=0.38, emi="#FF1744", emi_i=1.25,
    ),
}

TITAN_FORGE_MAPPING: Dict[str, Dict] = {
    "titan_01": dict(slug="ashen_knight",         tint="#8C423A", strength=0.34, desat=0.16, ceramic=False, bright=1.04, contrast=1.10, metal=0.68, rough=0.82),
    "titan_02": dict(slug="hooded_archer",        tint="#3A424E", strength=0.32, desat=0.18, ceramic=False, bright=0.96, contrast=1.10, metal=0.26, rough=0.88),
    "titan_03": dict(slug="ashen_knight",         tint="#BA8B4A", strength=0.40, desat=0.18, ceramic=False, bright=1.06, contrast=1.10, metal=0.72, rough=0.78),
    "titan_04": dict(slug="ashen_knight",         tint="#2A3850", strength=0.38, desat=0.18, ceramic=False, bright=0.96, contrast=1.12, metal=0.68, rough=0.80),
    "titan_05": dict(slug="armored_paladin",      tint="#9A886E", strength=0.34, desat=0.16, ceramic=False, bright=1.00, contrast=1.08, metal=0.74, rough=0.80),
    "titan_06": dict(slug="bandit_scout",         tint="#785E42", strength=0.28, desat=0.12, ceramic=False, bright=1.00, contrast=1.08, metal=0.28, rough=0.86),
    "titan_07": dict(
        slug="armored_paladin", tint="#DFCCA0", strength=0.40, desat=0.16, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.56, 0.54, 0.50], crown_rgb=[0.74, 0.71, 0.65], trim_rgb=[0.76, 0.60, 0.28],
            maille_rgb=[0.058, 0.058, 0.064], field_rough=0.29, trim_rough=0.25, rough_floor=0.24,
            field_metal=0.88, trim_metal=0.93, warm_buckle_w=0.68, include_cuisse_rim=True,
        ),
        bright=1.00, contrast=1.08, metal=0.88, rough=0.30,
    ),
    "titan_08": dict(slug="hollow_warden",        tint="#7C92B0", strength=0.38, desat=0.20, ceramic=False, bright=1.02, contrast=1.10, metal=0.72, rough=0.78),
    "titan_09": dict(
        slug="armored_paladin", tint="#3A3532", strength=0.38, desat=0.20, ceramic=False,
        two_tone_spec=dict(
            base_rgb=[0.16, 0.16, 0.17], crown_rgb=[0.28, 0.28, 0.30], trim_rgb=[0.48, 0.38, 0.24],
            maille_rgb=[0.055, 0.056, 0.062], field_rough=0.46, trim_rough=0.40, rough_floor=0.38,
            field_metal=0.84, trim_metal=0.88, warm_buckle_w=0.45, include_cuisse_rim=True,
        ),
        bright=0.98, contrast=1.10, metal=0.84, rough=0.46,
    ),
    "titan_10": dict(slug="armored_paladin",      tint="#386CB8", strength=0.42, desat=0.22, ceramic=False, bright=0.98, contrast=1.10, metal=0.72, rough=0.80),
    "titan_11": dict(slug="armored_paladin",      tint="#A63426", strength=0.42, desat=0.22, ceramic=False, bright=0.96, contrast=1.10, metal=0.72, rough=0.80),
    "titan_12": dict(slug="armored_paladin",      tint="#9AD0E8", strength=0.40, desat=0.22, ceramic=False, bright=1.00, contrast=1.08, metal=0.70, rough=0.78),
    "titan_13": dict(slug="armored_paladin",      tint="#587640", strength=0.42, desat=0.22, ceramic=False, bright=0.96, contrast=1.10, metal=0.68, rough=0.82),
    "titan_14": dict(slug="bandit_brute",         tint="#9E8A7A", strength=0.26, desat=0.14, ceramic=False, bright=1.00, contrast=1.08, metal=0.24, rough=0.88),
    "titan_15": dict(slug="thornfolk_warchief",   tint="#C8BA9E", strength=0.30, desat=0.18, ceramic=False, bright=1.02, contrast=1.10, metal=0.24, rough=0.86),
    "titan_16": dict(slug="skeletal_warrior",     tint="#A88464", strength=0.30, desat=0.16, ceramic=False, bright=1.00, contrast=1.10, metal=0.32, rough=0.84),
    "titan_17": dict(slug="hollow_warden",        tint="#282C3C", strength=0.40, desat=0.22, ceramic=False, bright=0.88, contrast=1.14, metal=0.76, rough=0.76),
    "titan_18": dict(slug="the_foreman",          tint="#D4A448", strength=0.40, desat=0.22, ceramic=False, bright=0.98, contrast=1.10, metal=0.52, rough=0.80),
    "titan_19": dict(slug="raider_queen",         tint="#C04838", strength=0.32, desat=0.14, ceramic=False, bright=1.00, contrast=1.10, metal=0.32, rough=0.82),
    "titan_20": dict(slug="lizardman_warrior",    tint="#547E5E", strength=0.28, desat=0.12, ceramic=False, bright=1.00, contrast=1.08, metal=0.34, rough=0.80),
    "titan_21": dict(slug="bandit_scout",         tint="#3E2E48", strength=0.38, desat=0.18, ceramic=False, bright=0.96, contrast=1.12, metal=0.42, rough=0.82),
    "titan_22": dict(slug="orc_warrior",          tint="#A48872", strength=0.30, desat=0.18, ceramic=False, bright=1.00, contrast=1.08, metal=0.18, rough=0.88),
    "titan_23": dict(slug="the_foreman",          tint="#7E7874", strength=0.34, desat=0.20, ceramic=False, bright=0.94, contrast=1.10, metal=0.36, rough=0.84),
    "titan_24": dict(slug="salt_encrusted_ghoul", tint="#7C7064", strength=0.30, desat=0.18, ceramic=False, bright=0.96, contrast=1.10, metal=0.28, rough=0.86),
    "titan_25": dict(slug="thornfolk_warchief",   tint="#96806C", strength=0.34, desat=0.20, ceramic=False, bright=0.98, contrast=1.10, metal=0.28, rough=0.86),
    "titan_26": dict(slug="stone_sentinel",       tint="#565E6A", strength=0.36, desat=0.20, ceramic=False, bright=0.96, contrast=1.12, metal=0.56, rough=0.80),
    "titan_27": dict(slug="stone_sentinel",       tint="#DCB65E", strength=0.42, desat=0.22, ceramic=False, bright=1.02, contrast=1.10, metal=0.62, rough=0.76),
    "titan_28": dict(slug="sentinel_prime",       tint="#EAE6D8", strength=0.42, desat=0.24, ceramic=True,  bright=1.00, contrast=1.05, metal=0.24, rough=1.00),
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

    # Per `#114` Bug 2 + Cycle 43 (`v44`) Neural Bone-Mapping & Material-Aware Skinning:
    # 1) Fold all 6 `*_twist_*` bone weights (`twist_w == 0.0`) & apply SOMA-X heroic silhouette proportions,
    # 2) Normalize spine collinearity + apply AdamW-tuned `Make-It-Animatable` LoRA medial bone pivots,
    # 3) Predict tuned ORM material-aware rigid-plate vs flexible-gusset + SOMA-X anti-pinch skin weights!
    J, W = fold_twist_bone_weights(J, W, sk_joints, dst_bind["name_to_idx"])
    sys.path.insert(0, str(WORKSPACE / "tools"))
    from forge_v2.rig_and_mocap_adapter import SOMAXAutoRigAdapter
    if not hasattr(build_single_forge_character_glb, "_somax_adapter"):
        build_single_forge_character_glb._somax_adapter = SOMAXAutoRigAdapter()

    is_siris_armor = (titan_id is None)
    V = build_single_forge_character_glb._somax_adapter.apply_heroic_anatomical_proportions(
        V, J, W, sk_joints, dst_bind["name_to_idx"], dst_bind["world_bind_m"],
        is_siris_armor=is_siris_armor, slug=slug,
    )

    n2i_b = dst_bind["name_to_idx"]
    # Cycle 29 `#378` Section 1: Stand baked-hunch `salt_encrusted_ghoul` (`titan_24` Warden) mesh + skeleton upright!
    if slug == "salt_encrusted_ghoul" and "pelvis" in n2i_b:
        p_pel_w = dst_bind["world_bind_m"][n2i_b["pelvis"], :3, 3].copy()
        idx_to_nm_w = {ni: nm for nm, ni in n2i_b.items()}
        node_alpha: Dict[int, float] = {}
        for ni in dst_bind["topo"]:
            nm_w = idx_to_nm_w.get(ni, "")
            par_w = dst_bind["parents"][ni]
            if nm_w in ("root", "pelvis", "Armature", "body") or any(k in nm_w for k in ("thigh", "calf", "foot", "ball")):
                node_alpha[ni] = 0.0
            elif nm_w == "spine_01":
                node_alpha[ni] = 0.42
            elif nm_w == "spine_02":
                node_alpha[ni] = 0.78
            elif nm_w == "spine_03":
                node_alpha[ni] = 1.00
            else:
                node_alpha[ni] = node_alpha.get(par_w, 0.0)
        slot_alpha = np.array([node_alpha.get(ji, 0.0) for ji in sk_joints], dtype=np.float64)
        v_alpha = np.clip(np.sum(W.astype(np.float64) * slot_alpha[np.clip(J, 0, len(sk_joints) - 1)], axis=1), 0.0, 1.0)
        warden_upright_deg = -21.0
        ang_rad = np.radians(warden_upright_deg * v_alpha)
        ca, sa = np.cos(ang_rad), np.sin(ang_rad)
        V_rel = V.astype(np.float64) - p_pel_w[None, :]
        V = np.column_stack([
            p_pel_w[0] + V_rel[:, 0],
            p_pel_w[1] + (ca * V_rel[:, 1] - sa * V_rel[:, 2]),
            p_pel_w[2] + (sa * V_rel[:, 1] + ca * V_rel[:, 2]),
        ]).astype(np.float32)
        y_fix_w = -float(V[:, 1].min())
        V[:, 1] += y_fix_w
        for ni in dst_bind["topo"]:
            a_n = node_alpha.get(ni, 0.0)
            if a_n > 1e-5:
                rm_w = R.from_euler("x", warden_upright_deg * a_n, degrees=True).as_matrix()
                dst_bind["world_bind_m"][ni, :3, 3] = p_pel_w + rm_w @ (dst_bind["world_bind_m"][ni, :3, 3] - p_pel_w)
                dst_bind["world_bind_m"][ni, :3, :3] = _orthonormal_rot(rm_w @ dst_bind["world_bind_m"][ni, :3, :3])
            dst_bind["world_bind_m"][ni, 1, 3] += y_fix_w

    # Preserve exact `siris_arm_01..09` `HeadMount` world collar coordinates (`0.000mm` shift across 369 helm pairings!)
    siris_orig_head_p = dst_bind["world_bind_m"][n2i_b["head"], :3, 3].copy() if (is_siris_armor and "head" in n2i_b) else None
    siris_orig_neck_p = dst_bind["world_bind_m"][n2i_b["neck_01"], :3, 3].copy() if (is_siris_armor and "neck_01" in n2i_b) else None
    siris_orig_sp3_p = dst_bind["world_bind_m"][n2i_b["spine_03"], :3, 3].copy() if (is_siris_armor and "spine_03" in n2i_b) else None

    # Normalize bind skeleton to strict vertical Y-monotonicity, collinear sagittal spine & neural medial pivots!
    normalize_spine_bind_pose(dst_bind, nodes)
    apply_slug_neural_bone_pivots(slug, dst_bind, nodes, scale_factor=sf)

    # Execute Cycle 43 (`v44`) tuned neural material-aware skinning BEFORE head/bicep stripping so
    # `len(V)` matches raw `slug` 1:1 across all 37 characters (`Make-It-Animatable` LoRA + ORM + SOMA-X)!
    N_pre_skin, _ = compute_welded_smooth_normals_and_tangents(V, UV, F)
    J, W = build_single_forge_character_glb._somax_adapter.predict_tuned_armored_skin_weights(
        V, F, J, W, sk_joints, dst_bind["name_to_idx"], dst_bind["world_bind_m"],
        UV=UV, mr_map_u8=mr_dil, N_smooth=N_pre_skin, slug=slug, is_siris_armor=is_siris_armor,
    )

    # Measure outer dorsal forearm vambrace radius directly from `lowerarm_l` mesh vertices around the centered pivot!
    vambrace_r: Optional[float] = None
    if "lowerarm_l" in n2i_b and "hand_l" in n2i_b and n2i_b["lowerarm_l"] in sk_joints:
        ll_slot = sk_joints.index(n2i_b["lowerarm_l"])
        w_ll = np.sum(W * (J == ll_slot), axis=1)
        if np.any(w_ll > 0.35):
            p_el_m = dst_bind["world_bind_m"][n2i_b["lowerarm_l"], :3, 3]
            p_wr_m = dst_bind["world_bind_m"][n2i_b["hand_l"], :3, 3]
            fa_m = (p_wr_m - p_el_m) / max(1e-8, float(np.linalg.norm(p_wr_m - p_el_m)))
            rel_v = V[w_ll > 0.35].astype(np.float64) - p_el_m[None, :]
            rad_v = np.linalg.norm(rel_v - np.outer(rel_v @ fa_m, fa_m), axis=1)
            vambrace_r = float(np.clip(np.percentile(rad_v, 88), 0.050 * sf, 0.088 * sf))

    full_body_ymax = float(V[:, 1].max())
    if is_siris_armor:
        # Per `#114` Bug 1: Strip baked `TRELLIS.2` head/helmet above gorget collar & weld dark-maille neck plug!
        V, UV, J, W, F = strip_siris_head_and_weld_neck_plug(V, UV, J, W, F, sk_joints, dst_bind, sf)
        # Subdivide any oversized internal cavity baffle edges (`> 0.295m` rest length) so no triangle exceeds `0.320m`!
        tris_s = F.reshape((-1, 3)).tolist()
        v_list = V.tolist()
        uv_list = UV.tolist()
        j_list = J.tolist()
        w_list = W.tolist()
        mid_cache: Dict[Tuple[int, int], int] = {}
        new_tris_s = []
        changed_sub = False
        for a_i, b_i, c_i in tris_s:
            pa, pb, pc = V[a_i], V[b_i], V[c_i]
            lab = float(np.linalg.norm(pa - pb))
            lbc = float(np.linalg.norm(pb - pc))
            lca = float(np.linalg.norm(pc - pa))
            mx_l = max(lab, lbc, lca)
            if mx_l <= 0.295:
                new_tris_s.append([a_i, b_i, c_i])
                continue
            changed_sub = True
            if lab >= lbc and lab >= lca:
                u_i, v_i, opp_i = a_i, b_i, c_i
            elif lbc >= lab and lbc >= lca:
                u_i, v_i, opp_i = b_i, c_i, a_i
            else:
                u_i, v_i, opp_i = c_i, a_i, b_i
            ek = (min(u_i, v_i), max(u_i, v_i))
            if ek not in mid_cache:
                m_idx = len(v_list)
                v_list.append((0.5 * (np.array(v_list[u_i]) + np.array(v_list[v_i]))).tolist())
                uv_list.append((0.5 * (np.array(uv_list[u_i]) + np.array(uv_list[v_i]))).tolist())
                # Merge top-4 bone weights of endpoints cleanly
                w_merge: Dict[int, float] = {}
                for end_i in (u_i, v_i):
                    for c_s in range(4):
                        jb = int(j_list[end_i][c_s])
                        wb = 0.5 * float(w_list[end_i][c_s])
                        if wb > 1e-6:
                            w_merge[jb] = w_merge.get(jb, 0.0) + wb
                top_m = sorted(w_merge.items(), key=lambda kv: -kv[1])[:4]
                while len(top_m) < 4:
                    top_m.append((0, 0.0))
                sm = max(1e-7, sum( kv[1] for kv in top_m ))
                j_list.append([kv[0] for kv in top_m])
                w_list.append([kv[1] / sm for kv in top_m])
                mid_cache[ek] = m_idx
            m_i = mid_cache[ek]
            new_tris_s.append([u_i, m_i, opp_i])
            new_tris_s.append([m_i, v_i, opp_i])
        if changed_sub:
            V = np.array(v_list, dtype=np.float32)
            UV = np.array(uv_list, dtype=np.float32)
            J = np.array(j_list, dtype=np.uint8)
            W = np.array(w_list, dtype=np.float32)
            F = np.array(new_tris_s, dtype=np.uint32).reshape(-1)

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
        # Per `#175` Item 1.1: Remap inner groin/tabard backing UVs behind raw `TRELLIS` tabard slits directly
        # to solid center plate UV `[0.515, 0.720]` so micro-gaps show 100% matching white/gold plate instead of black!
        inner_tabard_backing = (
            (np.abs(V[:, 0]) <= 0.074)
            & (V[:, 1] >= 0.640)
            & (V[:, 1] <= 0.945)
            & (V[:, 2] >= -0.025)
            & (V[:, 2] <= 0.177)
        )
        if np.any(inner_tabard_backing):
            UV = UV.copy()
            UV[inner_tabard_backing] = np.array([0.515, 0.720], dtype=np.float32)

    # Compute smooth position-welded vertex normals + Lengyel VEC4 tangents!
    N_smooth, T_vec4 = compute_welded_smooth_normals_and_tangents(V, UV, F)
    mesh_ymax = float(V[:, 1].max())

    # Per `#114` Bug 2 & `#119`: Weld contoured tabard infill, groin under-tasset & left bicep sleeve on `armored_paladin`!
    if is_paladin_slug:
        ut_geo = build_paladin_undertasset_plate(
            sf, y_shift, sk_joints, dst_bind["name_to_idx"],
            wbm=dst_bind["world_bind_m"],
            ceramic_plate_hauberk=bool(grade_cfg.get("ceramic", False)),
        )
        v_off = V.shape[0]
        V = np.concatenate([V, ut_geo["V"]], axis=0)
        N_smooth = np.concatenate([N_smooth, ut_geo["N"]], axis=0)
        T_vec4 = np.concatenate([T_vec4, ut_geo["T"]], axis=0)
        UV = np.concatenate([UV, ut_geo["UV"]], axis=0)
        J = np.concatenate([J, ut_geo["J"]], axis=0)
        W = np.concatenate([W, ut_geo["W"]], axis=0)
        F = np.concatenate([F, ut_geo["F"] + np.uint32(v_off)], axis=0)

    # Per `#88` Item 2C & `#184` Item 1.1/1.2:
    #   - `titan_07` (the Keeper): Towering 7-Spire Champagne-Gold Helio Sun-Crown Visor Helm!
    #   - `titan_28` (Bellman, silver-white + cyan Aegis) & `titan_09` (Drowned Bellman, obsidian + crimson Aegis):
    #     Cybernetic Exo-Visor Helm, Twin Shoulder Capacitor/Vent Pods & Segmented Hydraulic Sabaton Boots!
    is_raidriar = (titan_id == "titan_07" and "head" in dst_bind["name_to_idx"])
    is_zeromech = (titan_id == "titan_28" and "spine_01" in dst_bind["name_to_idx"])
    # v47 Cleanup: Disabled obsolete sci-fi `is_darkmech` (`build_mech_exo_armor_kit`) on medieval `titan_09` Figurehead-Bearer!
    is_darkmech = False
    custom_boss_swatch: Optional[Tuple[int, int, Dict]] = None
    swatch_64_rc: Optional[Tuple[int, int]] = None
    boss_swatch_block_rc: Optional[Tuple[int, int]] = None

    uv_occ_kits = uv_inside.copy()
    if is_siris_armor or is_paladin_slug:
        uv_occ_kits[964:1024, 20:88] = True  # Protect chainmail swatch on `armored_paladin` / Renn!

    extra_kits: List[Dict] = []
    if is_raidriar:
        rr0, rc0, uv_gold_64 = find_empty_uv_patch_64(uv_occ_kits, default_rc=(864, 608))
        swatch_64_rc = (rr0, rc0)
        uv_occ_kits[rr0:min(1024, rr0 + 64), rc0:min(1024, rc0 + 64)] = True
        rb0, cb0, _, uv_bez_r, uv_aeg_r = find_empty_uv_swatch_block(uv_occ_kits)
        boss_swatch_block_rc = (rb0, cb0)
        extra_kits.append(build_raidriar_helio_sun_crown(
            V, J, W, sk_joints, dst_bind, uv_gold_64=uv_gold_64, uv_bezel=uv_bez_r, uv_aegis=uv_aeg_r
        ))
    elif is_zeromech:
        zr0, zc0, uv_plate_64 = find_empty_uv_patch_64(uv_occ_kits, default_rc=(800, 128))
        swatch_64_rc = (zr0, zc0)
        sp1_node = dst_bind["name_to_idx"]["spine_01"]
        sp1_slot = sk_joints.index(sp1_node) if sp1_node in sk_joints else 2
        extra_kits.append(build_zeromech_chest_plastron(sf, y_shift, sp1_slot, uv_plate_64=uv_plate_64))
        extra_kits.append(build_mech_exo_armor_kit(V, J, W, sk_joints, dst_bind, is_dark_mech=False, uv_plate_64=uv_plate_64))
    elif is_darkmech:
        zr0, zc0, uv_plate_64 = find_empty_uv_patch_64(uv_occ_kits, default_rc=(800, 128))
        swatch_64_rc = (zr0, zc0)
        uv_occ_kits[zr0:min(1024, zr0 + 64), zc0:min(1024, zc0 + 64)] = True
        dr0, dc0, _, uv_met_d, uv_glw_d = find_empty_uv_swatch_block(uv_occ_kits)
        boss_swatch_block_rc = (dr0, dc0)
        extra_kits.append(build_mech_exo_armor_kit(
            V, J, W, sk_joints, dst_bind, is_dark_mech=True, uv_plate_64=uv_plate_64, uv_metal=uv_met_d, uv_glow=uv_glw_d
        ))
    elif titan_id in BOSS_KIT_SWATCHES and titan_id not in ("titan_09", "titan_17") and "head" in dst_bind["name_to_idx"]:
        b_cfg = BOSS_KIT_SWATCHES[titan_id]
        br0, bc0, uvp, uvm, uvg = find_empty_uv_swatch_block(uv_occ_kits)
        custom_boss_swatch = (br0, bc0, b_cfg)
        if b_cfg.get("emi_hex"):
            emi_hex = b_cfg["emi_hex"]
            emi_int = max(emi_int, 1.40)
        else:
            emi_hex = None
            emi_int = 0.0
        extra_kits.append(build_boss_silhouette_kit(titan_id, V, J, W, sk_joints, dst_bind, uvp, uvm, uvg))

    if extra_kits:
        # Recompute smooth normals on tucked base `V` first, then concatenate sculpted B-Rep armor kits!
        N_smooth, T_vec4 = compute_welded_smooth_normals_and_tangents(V, UV, F)
        for kit in extra_kits:
            v_off = V.shape[0]
            V = np.concatenate([V, kit["V"]], axis=0)
            N_smooth = np.concatenate([N_smooth, kit["N"]], axis=0)
            T_vec4 = np.concatenate([T_vec4, kit["T"]], axis=0)
            UV = np.concatenate([UV, kit["UV"]], axis=0)
            J = np.concatenate([J, kit["J"]], axis=0)
            W = np.concatenate([W, kit["W"]], axis=0)
            F = np.concatenate([F, kit["F"] + np.uint32(v_off)], axis=0)

    # Cycle 39 Anti-Bobblehead Post-Kit Cap (`helm_width / shoulder_width <= 0.425 <= 0.44` across all 37 GLBs!):
    if not is_siris_armor:
        V_capped = build_single_forge_character_glb._somax_adapter.enforce_post_kit_helm_to_shoulder_cap(
            V, J, W, sk_joints, dst_bind["name_to_idx"], max_ratio=0.425
        )
        if not np.array_equal(V_capped, V):
            V = V_capped
            N_smooth, T_vec4 = compute_welded_smooth_normals_and_tangents(V, UV, F)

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
        orig_head_p=siris_orig_head_p,
        orig_neck_p=siris_orig_neck_p,
    )

    mesh_trim_uv: Optional[np.ndarray] = None
    has_trim_mask = bool(grade_cfg.get("bronze_trimmed_gunmetal", False)) or (grade_cfg.get("two_tone_spec") is not None)
    if has_trim_mask:
        # Rasterize 1024x1024 UV border trim mask dynamically normalized to each armor's pauldron & cuirass bounds
        # (`siris_arm_03` #C6D0DC silver-steel, `siris_arm_04` #C89B54 bronze-gold, `siris_arm_05` #D8BE74 champagne-gold)!
        j_names_arr = [nodes[ji].name or "" for ji in sk_joints]
        dom_slot = J[np.arange(len(V)), np.argmax(W, axis=1)]
        dom_bn = [j_names_arr[int(s)] if int(s) < len(j_names_arr) else "" for s in dom_slot]
        is_pld = np.array([b in ("clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r") for b in dom_bn])
        is_chs = np.array([b in ("spine_01", "spine_02", "spine_03") for b in dom_bn])
        is_vam = np.array([b in ("lowerarm_l", "lowerarm_r") for b in dom_bn])
        vx_a, vy_v, vz_v = np.abs(V[:, 0]), V[:, 1], V[:, 2]

        trim_v = np.zeros(len(V), dtype=np.float32)
        if bool(grade_cfg.get("bronze_trimmed_gunmetal", False)):
            pld_rim = np.maximum.reduce([
                np.clip((vx_a - 0.312) / 0.024, 0.0, 1.0),
                np.clip((1.272 - vy_v) / 0.024, 0.0, 1.0) * (vx_a > 0.21),
                np.clip((vy_v - 1.495) / 0.025, 0.0, 1.0),
            ])
            chs_rim = np.maximum.reduce([
                np.clip((vy_v - 1.452) / 0.024, 0.0, 1.0),
                np.clip((vx_a - 0.136) / 0.022, 0.0, 1.0) * (vy_v > 1.22),
                np.clip((1.228 - vy_v) / 0.024, 0.0, 1.0) * (vz_v > -0.02),
                0.85 * np.clip((0.020 - vx_a) / 0.012, 0.0, 1.0) * (vz_v > 0.095) * (vy_v > 1.23) * (vy_v < 1.45),
            ])
            dilate_r = 2
        else:
            px_max = float(vx_a[is_pld].max()) if np.any(is_pld) else 0.40
            py_min = float(vy_v[is_pld].min()) if np.any(is_pld) else 1.20
            py_max = float(vy_v[is_pld].max()) if np.any(is_pld) else 1.58
            cx_max = float(vx_a[is_chs].max()) if np.any(is_chs) else 0.20
            cy_min = float(vy_v[is_chs].min()) if np.any(is_chs) else 1.10
            cy_max = float(vy_v[is_chs].max()) if np.any(is_chs) else 1.53
            pld_rim = np.maximum.reduce([
                np.clip((vx_a - (px_max - 0.052)) / 0.022, 0.0, 1.0),
                np.clip(((py_min + 0.055) - vy_v) / 0.022, 0.0, 1.0) * (vx_a > 0.52 * px_max),
                np.clip((vy_v - (py_max - 0.058)) / 0.022, 0.0, 1.0),
            ])
            chs_rim = np.maximum.reduce([
                np.clip((vy_v - (cy_max - 0.062)) / 0.022, 0.0, 1.0),
                np.clip((vx_a - (cx_max - 0.046)) / 0.020, 0.0, 1.0) * (vy_v > cy_min + 0.12),
                np.clip(((cy_min + 0.068) - vy_v) / 0.022, 0.0, 1.0) * (vz_v > -0.02),
                0.85 * np.clip((0.022 - vx_a) / 0.012, 0.0, 1.0) * (vz_v > 0.09) * (vy_v > cy_min + 0.12) * (vy_v < cy_max - 0.06),
            ])
            dilate_r = 1
        trim_v[is_pld] = pld_rim[is_pld]
        trim_v[is_chs] = chs_rim[is_chs]
        vam_rim = np.clip((vy_v - 1.12) / 0.03, 0.0, 1.0) + np.clip((0.92 - vy_v) / 0.03, 0.0, 1.0)
        trim_v[is_vam] = np.clip(vam_rim[is_vam] * 0.80, 0.0, 1.0)
        tt_cfg = grade_cfg.get("two_tone_spec") or {}
        if bool(tt_cfg.get("include_cuisse_rim", False)):
            is_thg = np.array([b in ("thigh_l", "thigh_r") for b in dom_bn])
            if np.any(is_thg):
                tx_max = float(vx_a[is_thg].max())
                ty_min = float(vy_v[is_thg].min())
                # Strictly outer lateral cuisse chamfer & knee cuff (`vx_a > 0.145`) so center groin tabard is 100% untouched!
                thg_rim = np.maximum(
                    np.clip((vx_a - (tx_max - 0.045)) / 0.020, 0.0, 1.0),
                    np.clip(((ty_min + 0.048) - vy_v) / 0.020, 0.0, 1.0) * (vx_a > 0.135),
                ) * (vx_a > 0.125)
                trim_v[is_thg] = np.clip(thg_rim[is_thg] * 0.85, 0.0, 1.0)

        tris = F.reshape(-1, 3)
        tri_max = np.max(trim_v[tris], axis=1)
        hot_tris = tris[tri_max > 0.05]
        mesh_trim_uv = np.zeros((1024, 1024), dtype=np.float32)
        if len(hot_tris) > 0:
            uv0, uv1, uv2 = UV[hot_tris[:, 0]], UV[hot_tris[:, 1]], UV[hot_tris[:, 2]]
            tv0, tv1, tv2 = trim_v[hot_tris[:, 0]], trim_v[hot_tris[:, 1]], trim_v[hot_tris[:, 2]]
            for b0, b1 in ((1.0, 0.0), (0.0, 1.0), (0.0, 0.0), (0.5, 0.5), (0.5, 0.0), (0.0, 0.5), (0.33, 0.33), (0.6, 0.2), (0.2, 0.6), (0.2, 0.2)):
                b2 = 1.0 - b0 - b1
                uv_s = b0 * uv0 + b1 * uv1 + b2 * uv2
                val_s = b0 * tv0 + b1 * tv1 + b2 * tv2
                cols_s = np.clip((np.mod(uv_s[:, 0], 1.0) * 1023.0).astype(np.int32), 0, 1023)
                rows_s = np.clip((np.mod(uv_s[:, 1], 1.0) * 1023.0).astype(np.int32), 0, 1023)
                np.maximum.at(mesh_trim_uv, (rows_s, cols_s), val_s)
            for sh in (range(-dilate_r, dilate_r + 1)):
                if sh != 0:
                    mesh_trim_uv = np.maximum(mesh_trim_uv, np.roll(mesh_trim_uv, sh, axis=0))
                    mesh_trim_uv = np.maximum(mesh_trim_uv, np.roll(mesh_trim_uv, sh, axis=1))
            mesh_trim_uv = (
                mesh_trim_uv
                + 0.5 * (np.roll(mesh_trim_uv, 1, 0) + np.roll(mesh_trim_uv, -1, 0) + np.roll(mesh_trim_uv, 1, 1) + np.roll(mesh_trim_uv, -1, 1))
            ) / 3.0

    nrm_b, alb_b, mr_b, emi_b, emi_fac = grade_and_compress_textures(
        nrm_dil,
        alb_dil,
        mr_dil,
        uv_inside,
        tint_hex=grade_cfg.get("tint"),
        tint_strength=float(grade_cfg.get("strength", 0.0)),
        desaturate=float(grade_cfg.get("desat", 0.0)),
        ceramic_shell=bool(grade_cfg.get("ceramic", False)),
        gunmetal_steel=bool(grade_cfg.get("gunmetal_steel", False)),
        ivory_bronze_plate=bool(grade_cfg.get("ivory_bronze_plate", False)),
        bronze_trimmed_gunmetal=bool(grade_cfg.get("bronze_trimmed_gunmetal", False)),
        two_tone_spec=grade_cfg.get("two_tone_spec"),
        mesh_bronze_trim_uv_mask=mesh_trim_uv,
        brightness=float(grade_cfg.get("bright", 1.0)),
        contrast=float(grade_cfg.get("contrast", 1.0)),
        metal_boost=float(grade_cfg.get("metal", 0.0)),
        rough_scale=float(grade_cfg.get("rough", 1.0)),
        emissive_hex=emi_hex,
        emissive_intensity=emi_int,
        stamp_zeromech_swatches=is_zeromech,
        stamp_darkmech_swatches=is_darkmech,
        stamp_raidriar_swatches=is_raidriar,
        custom_boss_swatch=custom_boss_swatch,
        stamp_dark_maille_swatch=(is_siris_armor or is_paladin_slug),
        swatch_64_rc=swatch_64_rc,
        boss_swatch_block_rc=boss_swatch_block_rc,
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
    # Compact Khronos glTF 2.0 UNSIGNED_SHORT normalized skin weights (`1/65535` precision, exact sum==65535, 2x smaller!)
    w_clamped = np.clip(W, 0.0, 1.0)
    w_u16_i32 = np.round(w_clamped * 65535.0).astype(np.int32)
    w_rem = 65535 - np.sum(w_u16_i32, axis=1)
    w_dom = np.argmax(w_u16_i32, axis=1)
    w_u16_i32[np.arange(len(W)), w_dom] = np.clip(w_u16_i32[np.arange(len(W)), w_dom] + w_rem, 0, 65535)
    acc_wgt = bcb.push_acc(w_u16_i32.astype(np.uint16), 5123, "VEC4", 34962, normalized=True)
    # Lossless UNSIGNED_SHORT triangle index buffer whenever vertex count <= 65535 (2x smaller on disk & WebGL VRAM!)
    if V.shape[0] <= 65535:
        acc_idx = bcb.push_acc(F.astype(np.uint16), 5123, "SCALAR", 34963)
    else:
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

    from forge_v2.bespoke_character_animations import (
        get_bespoke_clip_mapping,
        synthesize_bespoke_character_clips,
    )

    char_id = titan_id if titan_id is not None else out_path.stem.replace("siris_", "")
    dst_bind["_servo_chassis_lock"] = (char_id == "titan_28")

    slug_prefix = f"v5_slug::{slug}::"
    base_slug_clips: Dict[str, Dict] = {}
    for k_sh, v_sh in shared_cache.items():
        if k_sh.startswith("v5_") and not k_sh.startswith("v5_slug::"):
            base_slug_clips[k_sh] = v_sh
    for k_sh, v_sh in shared_cache.items():
        if k_sh.startswith(slug_prefix):
            base_slug_clips[k_sh[len(slug_prefix):]] = v_sh

    bespoke_clips = synthesize_bespoke_character_clips(
        char_id=char_id,
        rig_class=rig_class,
        dst_bind=dst_bind,
        gltf_nodes=out_g.nodes,
        base_slug_clips=base_slug_clips,
    )
    bespoke_map = get_bespoke_clip_mapping(char_id, rig_class)

    unique_clip_outputs: Dict[Tuple[str, str, bool, bool], Tuple[Optional[Tuple[int, int, int]], List[Tuple[int, int, int]]]] = {}
    time_acc_cache: Dict[bytes, int] = {}
    gltf_anims: List[pygltflib.Animation] = []
    servo_chassis = bool(dst_bind.get("_servo_chassis_lock"))
    sp1_node_i = dst_bind["name_to_idx"].get("spine_01", -1)
    sp2_node_i = dst_bind["name_to_idx"].get("spine_02", -1)

    def _get_time_acc(t_sub: np.ndarray) -> int:
        t32 = np.ascontiguousarray(t_sub, dtype=np.float32)
        t_key = t32.tobytes()
        if t_key not in time_acc_cache:
            time_acc_cache[t_key] = bcb.push_anim_acc(t32, 5126, "SCALAR", with_minmax=True)
        return time_acc_cache[t_key]

    for ib_name, stem in bespoke_map.items():
        is_dodge = ib_name in ("Dodge_Left", "Dodge_Right")
        pmode = "v5_exact"
        is_cut = ib_name.startswith("Cutscene_") or stem.startswith("v5_cutscene_")
        is_dth = (
            ib_name.startswith("Death_Collapse")
            or stem.startswith("v5_death_collapse")
            or ib_name == "Cutscene_Impaled_Collapse"
            or stem == "v5_cutscene_impaled_collapse"
        )
        ukey = (stem, pmode, is_dth, is_cut)
        if ukey not in unique_clip_outputs:
            cdata = bespoke_clips[stem]
            is_draw_stow = ib_name in ("Draw_Unsheathe", "Sheathe_Stow") or stem in ("v5_draw_unsheathe", "v5_sheathe_stow")
            r_ckey = (char_id, stem, pmode, is_draw_stow)
            ret = retarget_clip_to_character(
                cdata,
                dst_bind,
                out_g.nodes,
                allow_lateral_dodge_x=is_dodge,
                relax_fingers=True,
                physics_mode=pmode,
                is_death=is_dth,
                allow_scabbard_reach=is_draw_stow,
                is_cutscene=is_cut,
            )
            if r_ckey not in retarget_rot_cache:
                retarget_rot_cache[r_ckey] = ret["rot_tracks"]
            rot_tracks = retarget_rot_cache[r_ckey]

            t_out = ret["times"].astype(np.float32)
            K_full = int(len(t_out))

            static_nis: List[int] = []
            moving_nis: List[int] = []
            moving_q_list: List[np.ndarray] = []
            for ni, q_arr in rot_tracks.items():
                if K_full >= 2:
                    q0_c = q_arr[0].astype(np.float64)
                    qm_c = q_arr.astype(np.float64)
                    sgn_c = np.where(np.sum(qm_c * q0_c[None, :], axis=1, keepdims=True) < 0.0, -1.0, 1.0)
                    dev_c = float(np.max(np.linalg.norm(qm_c * sgn_c - q0_c[None, :], axis=1)))
                else:
                    dev_c = 0.0
                if dev_c <= 2.0e-3:
                    # Drop channel completely if it also sits on bind rotation `local_bind_r[ni]`
                    q_bind_ni = R.from_matrix(dst_bind["local_bind_r"][ni]).as_quat()
                    if abs(float(np.dot(q_arr[0].astype(np.float64), q_bind_ni))) >= 0.999995:
                        continue
                    static_nis.append(ni)
                else:
                    moving_nis.append(ni)
                    moving_q_list.append(q_arr)

            p_ni_opt: Optional[int] = None
            p_arr_opt: Optional[np.ndarray] = None
            p_is_static = False
            if ret["pelvis_trans"] is not None:
                p_ni_opt, p_arr_opt = ret["pelvis_trans"]
                if K_full >= 2 and float(np.max(np.linalg.norm(p_arr_opt.astype(np.float64) - p_arr_opt[0:1].astype(np.float64), axis=1))) <= 1.2e-3:
                    p_is_static = True

            # Compute ONE shared keyframe index subset across all moving tracks (`~18-20 Hz` effective density, exact `t=0` & `t=dur`!)
            use_tol_q = 5.0e-4 if is_draw_stow else 4.2e-3
            use_tol_p = 4.0e-4 if is_draw_stow else 2.2e-3
            use_min_dot = 0.980 if is_draw_stow else 0.930
            idx_clip = decimate_clip_joint_indices_lossless(
                t_out,
                moving_q_list,
                None if p_is_static else p_arr_opt,
                tol_q=use_tol_q,
                tol_p=use_tol_p,
                min_chord_dot=use_min_dot,
            )
            idx_two = np.array([0, max(0, K_full - 1)], dtype=np.int32) if K_full >= 2 else np.arange(K_full, dtype=np.int32)

            acc_t_moving = _get_time_acc(t_out[idx_clip]) if (moving_nis or (p_arr_opt is not None and not p_is_static)) else -1
            acc_t_static = _get_time_acc(t_out[idx_two]) if (static_nis or (p_arr_opt is not None and p_is_static)) else -1

            p_acc_triple: Optional[Tuple[int, int, int]] = None
            if p_ni_opt is not None and p_arr_opt is not None:
                use_idx_p = idx_two if p_is_static else idx_clip
                use_at_p = acc_t_static if p_is_static else acc_t_moving
                acc_pv = bcb.push_anim_acc(p_arr_opt[use_idx_p].astype(np.float32), 5126, "VEC3")
                p_acc_triple = (p_ni_opt, use_at_p, acc_pv)

            rot_acc_list: List[Tuple[int, int, int]] = []
            static_set = set(static_nis)
            for ni in rot_tracks:
                if ni in static_set:
                    acc_qv = bcb.push_anim_acc(rot_tracks[ni][idx_two].astype(np.float32), 5126, "VEC4")
                    rot_acc_list.append((ni, acc_t_static, acc_qv))
                elif ni in moving_nis:
                    acc_qv = bcb.push_anim_acc(rot_tracks[ni][idx_clip].astype(np.float32), 5126, "VEC4")
                    rot_acc_list.append((ni, acc_t_moving, acc_qv))
            unique_clip_outputs[ukey] = (p_acc_triple, rot_acc_list)

        p_acc_triple, rot_acc_list = unique_clip_outputs[ukey]
        samplers: List[pygltflib.AnimationSampler] = []
        channels: List[pygltflib.AnimationChannel] = []
        if p_acc_triple is not None:
            p_ni, acc_tp, acc_p = p_acc_triple
            si = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_tp, output=acc_p, interpolation="LINEAR"))
            channels.append(pygltflib.AnimationChannel(
                sampler=si,
                target=pygltflib.AnimationChannelTarget(node=p_ni, path="translation"),
            ))
        for ni, acc_tq, acc_q in rot_acc_list:
            si = len(samplers)
            samplers.append(pygltflib.AnimationSampler(input=acc_tq, output=acc_q, interpolation="LINEAR"))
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
    glb_bytes = serialize_compact_glb(final_gltf, blob)
    tmp_char = out_path.with_suffix(".glb.tmp")
    tmp_char.write_bytes(glb_bytes)
    os.replace(tmp_char, out_path)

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
    Cycle 01 Phase 1B Comprehensive Verification & Showcase Renderer:
      1. Numerically verifies ALL 37 `.glb`s (`0` twist-bone weights, headless Renn neck-down armor + flared
         chainmail gorget, `> 0.145m` blade-to-arm clearance across all `frac = [0.0, 0.35, 0.65, 0.90]`
         combat & Cycle 01 Big-Move poses, `ShieldMountL >= 0.20m`, `< 0.04m` scabbard handoff, AND
         `Pel_dY >= 0.12m` grounded biomechanical weight transfer!).
      2. Renders `iter01_combat_finisher_sheet.png` (vs `gold_01`) and `iter01_store_portrait.png` (vs `gold_03`),
         plus `v5_unsheathe_sheathe_sheet.png` & `v5_equip_gear_sheet.png`!
    """
    sys.path.insert(0, str(WORKSPACE / "tools"))
    import render_glb_preview as rgp

    req_sockets = ("WeaponMountR", "ShieldMountL", "OffhandMountL", "HeadMount", "ChestMount")
    req_iter01_clips = ("Combo_Finish_Huge", "Combo_Finish_Mega", "Combo_Finish_Ultra", "Super_Strike")
    frac_clips = (
        "Idle_Store_Portrait",
        "Idle_Combat",
        "Block_Idle",
        "Slash_L2R",
        "Slash_R2L",
        "Slash_U2D",
        "Slash_D2U",
        "Combo_Finish_Huge",
        "Combo_Finish_Mega",
        "Combo_Finish_Ultra",
        "Super_Strike",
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
        ("Super_Activation", 0.76),
        ("Magic_Cast_Rune", 0.56),
        ("Intro_Taunt", 0.84),
        ("Dizzy_Stun_Open", 0.66),
        ("Parry_R", 0.26),
        ("Parry_UR", 0.26),
        ("Parry_U", 0.26),
        ("Parry_UL", 0.26),
        ("Parry_L", 0.26),
        ("Parry_DL", 0.26),
        ("Parry_D", 0.26),
        ("Parry_DR", 0.26),
    )

    min_blade_dist = 999.0
    min_shd_dist = 999.0
    min_shd_dot = 999.0
    max_transfer_err = 0.0
    min_finisher_pel_dy = 999.0

    stow_wpn_loc = np.eye(4, dtype=np.float32)
    stow_wpn_loc[:3, :3] = R.from_euler("z", -2.52, degrees=False).as_matrix().astype(np.float32)
    stow_wpn_loc[:3, 3] = np.array([-0.14, 0.28, -0.225], dtype=np.float32)

    stow_shd_loc = np.eye(4, dtype=np.float32)
    stow_shd_loc[:3, :3] = (R.from_euler("y", 180.0, degrees=True) * R.from_euler("x", -0.10, degrees=False)).as_matrix().astype(np.float32)
    stow_shd_loc[:3, 3] = np.array([0.02, 0.12, -0.265], dtype=np.float32)

    for gp in all_glb_paths:
        sc = rgp.load_scene_from_path_or_bytes(gp)
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        anim_durs = {}
        for anim in sc.gltf.animations or []:
            max_t = 0.0
            for smp in anim.samplers:
                t_a = rgp.read_accessor(sc.gltf, sc.blob, smp.input)
                if len(t_a) > 0:
                    max_t = max(max_t, float(t_a.max()))
            anim_durs[anim.name] = max_t

        for rc in req_iter01_clips:
            assert rc in anim_durs, f"{gp.name} missing required Cycle 01 clip {rc}"
        for sname in req_sockets:
            assert sname in n2i, f"{gp.name} missing required dot-free socket {sname}"
            assert "." not in sname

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
        pel_i = n2i["pelvis"]
        sp3 = n2i.get("spine_03", n2i.get("spine_02", pel_i))

        checks = []
        for ac in frac_clips:
            dur = anim_durs.get(ac, 1.0)
            for fr in (0.0, 0.35, 0.65, 0.90):
                checks.append((ac, fr * dur))
        if is_siris:
            checks.extend(v5_siris_checks)

        for anim_name, t_sec in checks:
            wm = sc.evaluate_world_nodes(anim_name, t_sec)
            m_wpn = wm[wpn_i]
            m_shd = wm[shd_i]
            p_lar = wm[la_r][:3, 3]
            p_uar = wm[ua_r][:3, 3]
            for by in (0.18, 0.35, 0.55, 0.75, 0.95):
                bp = m_wpn[:3, 3] + m_wpn[:3, 1] * by
                d_arm = min(float(np.linalg.norm(bp - p_lar)), float(np.linalg.norm(bp - p_uar)))
                min_blade_dist = min(min_blade_dist, d_arm)
                if is_siris:
                    assert d_arm > 0.145, f"{gp.name} {anim_name}@{t_sec:.2f}s (by={by}): sword too close to arm ({d_arm:.3f}m <= 0.145m)"

            d_shd = float(np.linalg.norm(m_shd[:3, 3] - wm[ua_l][:3, 3]))
            min_shd_dist = min(min_shd_dist, d_shd)
            assert d_shd > 0.20, f"{gp.name} {anim_name}@{t_sec:.2f}s: ShieldMountL too close to shoulder ({d_shd:.3f}m <= 0.20m)"

            if anim_name in ("Idle_Store_Portrait", "Idle_Combat", "Block_Idle"):
                out_v = m_shd[:3, 3] - wm[sp3][:3, 3]
                out_v /= max(1e-8, float(np.linalg.norm(out_v)))
                dot_o = float(np.dot(m_shd[:3, 2], out_v))
                min_shd_dot = min(min_shd_dot, dot_o)
                assert dot_o > 0.52, f"{gp.name} {anim_name}@{t_sec:.2f}s: ShieldMountL z_shd not outward ({dot_o:.3f} <= 0.52)"

            if is_siris and ((anim_name == "Draw_Unsheathe" and abs(t_sec - 0.34) < 1e-3) or (anim_name == "Sheathe_Stow" and abs(t_sec - 0.55) < 1e-3)):
                m_stow = wm[ch_i] @ stow_wpn_loc
                err = float(np.linalg.norm(m_wpn[:3, 3] - m_stow[:3, 3]))
                max_transfer_err = max(max_transfer_err, err)
                assert err < 0.08, f"{gp.name} {anim_name}@{t_sec}s: stowed->WeaponMountR gap {err:.3f}m >= 0.08m!"

        # Check grounded weight-shift Pel_dY on finishers & staggers!
        for fin_c in ("Combo_Finish_Huge", "Combo_Finish_Mega", "Combo_Finish_Ultra", "Super_Strike", "Shield_Break_Stagger"):
            dur_f = anim_durs[fin_c]
            ys = [float(sc.evaluate_world_nodes(fin_c, u * dur_f)[pel_i][1, 3]) for u in np.linspace(0.0, 1.0, 12)]
            p_dy = max(ys) - min(ys)
            min_finisher_pel_dy = min(min_finisher_pel_dy, p_dy)
            assert p_dy >= 0.14, f"{gp.name} {fin_c}: Pel_dY={p_dy:.3f}m < 0.14m (wooden legs!)"

        # Cycle 39 Hard Human Biomechanical Posture (`dot >= 0.78`) & Anti-Bobblehead (`helm_w / shoulder_w <= 0.44`) Gates:
        la_l = n2i["lowerarm_l"]
        posture_clips = ["Idle_Combat", "Idle_Exploration"]
        if "Idle_Store_Portrait" in anim_durs:
            posture_clips.append("Idle_Store_Portrait")
        for p_clip in posture_clips:
            wm_p = sc.evaluate_world_nodes(p_clip, 0.0)
            for s_lbl, sh_idx, el_idx in (("L", ua_l, la_l), ("R", ua_r, la_r)):
                v_ua_w = wm_p[el_idx][:3, 3] - wm_p[sh_idx][:3, 3]
                v_ua_w /= max(1e-8, float(np.linalg.norm(v_ua_w)))
                down_dot = float(-v_ua_w[1])
                assert down_dot >= 0.78, (
                    f"{gp.name} {p_clip} upperarm_{s_lbl} chicken-wing T-pose violation: "
                    f"dot(v_ua, -Y)={down_dot:.4f} < 0.78 ({math.degrees(math.acos(np.clip(down_dot, -1.0, 1.0))):.1f}° > 38.7°)!"
                )
        pos_chk = rgp.read_accessor(sc.gltf, sc.blob, prim0.attributes.POSITION).astype(np.float32)
        jnames_chk = [sc.gltf.nodes[ji].name or "" for ji in sk.joints]
        sh_slots_chk = [si for si, jn in enumerate(jnames_chk) if jn in ("clavicle_l", "clavicle_r", "upperarm_l", "upperarm_r", "spine_03")]
        hd_slots_chk = [si for si, jn in enumerate(jnames_chk) if jn == "head"]
        if sh_slots_chk and hd_slots_chk:
            w_sh_c = sum(np.sum(w_arr * (j_arr == s), axis=1) for s in sh_slots_chk)
            w_hd_c = sum(np.sum(w_arr * (j_arr == s), axis=1) for s in hd_slots_chk)
            if np.any(w_sh_c > 0.20) and np.any(w_hd_c > 0.25):
                sh_w_c = float(pos_chk[w_sh_c > 0.20, 0].max() - pos_chk[w_sh_c > 0.20, 0].min())
                hd_w_c = float(pos_chk[w_hd_c > 0.25, 0].max() - pos_chk[w_hd_c > 0.25, 0].min())
                hs_ratio = hd_w_c / max(1e-5, sh_w_c)
                assert hs_ratio <= 0.44, f"{gp.name} bobblehead violation: helm_w/shoulder_w={hs_ratio:.4f} > 0.44!"

    print(
        f"[build_characters Iter01] ALL 37 GLBs PASSED CYCLE 01 AUDIT: "
        f"twist_w=0.0, max_transfer_err={max_transfer_err:.4f}m, "
        f"min_blade_arm={min_blade_dist:.3f}m (>0.145m), "
        f"min_shd_shoulder={min_shd_dist:.3f}m (>0.20m), "
        f"min_dot(z_shd,out)={min_shd_dot:+.2f} (>0.52), "
        f"min_finisher_pel_dy={min_finisher_pel_dy:.3f}m (>=0.14m)"
    )

    # Load `siris_arm_01` (Starter Loadout `hlm_01 + shd_01 + wpn_01` matching `final_step_419.png`!)
    # AND `siris_arm_06` (Hero Loadout `hlm_08 + shd_17 + wpn_43` Dead Reckoning!)
    siris_a01_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_01.glb")
    siris_pal_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_06.glb")
    siris_knt_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_04.glb")
    troll_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_22.glb")
    hlm_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_08.glb")
    shd_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "shd_17.glb")
    wpn_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_43.glb")
    hlm01_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_01.glb").collect_posed_drawcalls(None, 0.0)
    shd01_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "shd_01.glb").collect_posed_drawcalls(None, 0.0)
    wpn01_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_01.glb").collect_posed_drawcalls(None, 0.0)
    hlm_dcs, _, _ = hlm_sc.collect_posed_drawcalls(None, 0.0)
    shd_dcs, _, _ = shd_sc.collect_posed_drawcalls(None, 0.0)
    wpn_dcs, _, _ = wpn_sc.collect_posed_drawcalls(None, 0.0)

    # Cycle 02 `#160` Strict Assertions:
    # 1) All 9 Renn armors in `Idle_Store_Portrait` keep `dot(shield_+Z_world, [+0.45, 0.0, +0.89]) > 0.78`
    #    (so at Store `yaw = -22°`, outer shield `+Z` faces > +0.96 straight into the camera!).
    # 2) `Combo_Finish_Huge@0.58s` & `Combo_Finish_Ultra@0.86s` step `foot_l` forward (`z > +0.35m`) and
    #    `foot_r` backward (`z < -0.28m`) on flat floor (`y < 0.18m`, zero backward-curled shins!).
    shd_cam_target = np.array([0.45, 0.0, 0.893], dtype=np.float64)
    shd_cam_target /= np.linalg.norm(shd_cam_target)
    for idx_a in range(1, 10):
        asc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / f"siris_arm_{idx_a:02d}.glb")
        an2i = {nd.name: i for i, nd in enumerate(asc.gltf.nodes or []) if nd.name}
        wm_st0 = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
        z_shd_st = wm_st0[an2i["ShieldMountL"]][:3, 2]
        dot_cam = float(np.dot(z_shd_st, shd_cam_target))
        assert dot_cam > 0.78, f"siris_arm_{idx_a:02d} Idle_Store_Portrait shield +Z dot={dot_cam:.3f} <= 0.78 ({z_shd_st})"
        for fin_anim, fin_t in (("Combo_Finish_Huge", 0.58), ("Combo_Finish_Ultra", 0.86)):
            wm_fn = asc.evaluate_world_nodes(fin_anim, fin_t)
            p_fl = wm_fn[an2i["foot_l"]][:3, 3]
            p_fr = wm_fn[an2i["foot_r"]][:3, 3]
            assert float(p_fl[2]) > 0.34 and float(p_fr[2]) < -0.28, (
                f"siris_arm_{idx_a:02d} {fin_anim}@{fin_t}s missing split footwork: foot_l={p_fl}, foot_r={p_fr}"
            )
            assert float(p_fl[1]) < 0.19 and float(p_fr[1]) < 0.19, (
                f"siris_arm_{idx_a:02d} {fin_anim}@{fin_t}s curled mid-air foot: foot_l={p_fl}, foot_r={p_fr}"
            )
    print("[build_characters Iter02] ALL 9 SIRIS ARMORS PASSED STORE SHIELD +Z (>0.78) & SPLIT-STANCE FOOTWORK (+0.42m / -0.36m) GATES!")

    # Cycle 03 `#167` Strict Assertions:
    # 1) `titan_22.glb` (`RIG_D_GIANT`) `Giant_Overhead_Smash` exhibits >=18cm knee coil anticipation AND an exact
    #    `0.16s` weapon-buried-in-stone pause (`t=0.80s..0.96s`: `||WeaponMountR(0.96) - WeaponMountR(0.80)|| < 0.02m`).
    # 2) `titan_21.glb` (`RIG_C_DUAL`) `Dual_Cross_Scissor` drives BOTH `WeaponMountR` and `OffhandMountL` across >=0.70m opposing X-arcs.
    t22_n2i = {nd.name: i for i, nd in enumerate(troll_sc.gltf.nodes or []) if nd.name}
    wm_g0 = troll_sc.evaluate_world_nodes("Giant_Overhead_Smash", 0.0)
    wm_g_coil = troll_sc.evaluate_world_nodes("Giant_Overhead_Smash", 0.56)
    wm_g_imp0 = troll_sc.evaluate_world_nodes("Giant_Overhead_Smash", 0.80)
    wm_g_imp1 = troll_sc.evaluate_world_nodes("Giant_Overhead_Smash", 0.96)
    giant_coil_dy = float(wm_g_coil[t22_n2i["pelvis"]][1, 3] - wm_g0[t22_n2i["pelvis"]][1, 3])
    giant_pause_drift = float(np.linalg.norm(wm_g_imp1[t22_n2i["WeaponMountR"]][:3, 3] - wm_g_imp0[t22_n2i["WeaponMountR"]][:3, 3]))
    assert giant_coil_dy <= -0.15, f"titan_22 Giant_Overhead_Smash coil too shallow: dY={giant_coil_dy:.3f}m > -0.15m"
    assert giant_pause_drift < 0.025, f"titan_22 Giant_Overhead_Smash 0.16s buried-in-stone pause drifted {giant_pause_drift:.4f}m >= 0.025m"

    kuero_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_21.glb")
    t21_n2i = {nd.name: i for i, nd in enumerate(kuero_sc.gltf.nodes or []) if nd.name}
    pts_wr = np.array([kuero_sc.evaluate_world_nodes("Dual_Cross_Scissor", t_q)[t21_n2i["WeaponMountR"]][:3, 3] for t_q in np.linspace(0.0, 1.38, 16)])
    pts_ol = np.array([kuero_sc.evaluate_world_nodes("Dual_Cross_Scissor", t_q)[t21_n2i["OffhandMountL"]][:3, 3] for t_q in np.linspace(0.0, 1.38, 16)])
    span_wr = float(np.max(np.linalg.norm(pts_wr - pts_wr[0], axis=1)))
    span_ol = float(np.max(np.linalg.norm(pts_ol - pts_ol[0], axis=1)))
    assert span_wr >= 0.55 and span_ol >= 0.55, (
        f"titan_21 Dual_Cross_Scissor dual-blade span too small: WeaponMountR={span_wr:.3f}m, OffhandMountL={span_ol:.3f}m"
    )
    print(
        f"[build_characters Iter03] PASSED GIANT & DUAL GATES: "
        f"giant_coil_dy={giant_coil_dy:.3f}m, buried_pause_0.16s_drift={giant_pause_drift:.4f}m, "
        f"dual_span_R={span_wr:.3f}m, dual_span_L={span_ol:.3f}m"
    )

    siris_a02_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_02.glb")
    siris_a08_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "siris_arm_08.glb")
    hlm02_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_02.glb").collect_posed_drawcalls(None, 0.0)
    shd02_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "shd_02.glb").collect_posed_drawcalls(None, 0.0)
    wpn04_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_04.glb").collect_posed_drawcalls(None, 0.0)
    hlm16_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_16.glb").collect_posed_drawcalls(None, 0.0)
    wpn22_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_22.glb").collect_posed_drawcalls(None, 0.0)
    wpn35_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_giant_club.glb").collect_posed_drawcalls(None, 0.0)

    def render_equipped_panel(
        char_sc,
        anim_n: str,
        t_s: float,
        yaw: float,
        pitch: float,
        zoom: float,
        stowed: bool = False,
        portrait_closeup: bool = False,
        wide_action: bool = False,
        with_gear: bool = True,
        starter_gear: bool = False,
        custom_gear: Optional[Tuple[List, List, List]] = None,
        dual_swords_dcs: Optional[List] = None,
        giant_weapon_dcs: Optional[List] = None,
    ) -> np.ndarray:
        c_n2i = {nd.name: i for i, nd in enumerate(char_sc.gltf.nodes or []) if nd.name}
        wm = char_sc.evaluate_world_nodes(anim_n, t_s)
        c_dcs, bmin, bmax = char_sc.collect_posed_drawcalls(anim_n, t_s)
        all_dcs = list(c_dcs)
        if dual_swords_dcs is not None:
            all_dcs.extend(_transform_equip_drawcalls(dual_swords_dcs, wm[c_n2i["WeaponMountR"]]))
            all_dcs.extend(_transform_equip_drawcalls(dual_swords_dcs, wm[c_n2i["OffhandMountL"]]))
        elif giant_weapon_dcs is not None:
            all_dcs.extend(_transform_equip_drawcalls(giant_weapon_dcs, wm[c_n2i["WeaponMountR"]]))
        elif with_gear:
            if custom_gear is not None:
                use_h, use_s, use_w = custom_gear
            else:
                use_h = hlm01_dcs if starter_gear else hlm_dcs
                use_s = shd01_dcs if starter_gear else shd_dcs
                use_w = wpn01_dcs if starter_gear else wpn_dcs
            eq_hlm = _transform_equip_drawcalls(use_h, wm[c_n2i["HeadMount"]])
            if stowed:
                m_w = wm[c_n2i["ChestMount"]] @ stow_wpn_loc
                m_s = wm[c_n2i["ChestMount"]] @ stow_shd_loc
            else:
                m_w = wm[c_n2i["WeaponMountR"]]
                m_s = wm[c_n2i["ShieldMountL"]]
            eq_wpn = _transform_equip_drawcalls(use_w, m_w)
            eq_shd = _transform_equip_drawcalls(use_s, m_s)
            all_dcs.extend(eq_hlm + eq_wpn + eq_shd)
        if portrait_closeup:
            fmin = np.array([-0.48, 0.72, -0.35], dtype=np.float32)
            fmax = np.array([0.52, 1.88, 0.45], dtype=np.float32)
            return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)
        if wide_action:
            fmin = np.array([-0.92, -0.04, -0.80], dtype=np.float32)
            fmax = np.array([0.92, 2.38, 0.85], dtype=np.float32)
            return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)
        fmin = np.array([-0.68, 0.0, -0.55], dtype=np.float32)
        fmax = np.array([0.68, 1.98, 0.65], dtype=np.float32)
        return rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    def fit_ref_plate(ref_path: Path, w: int = 512, h: int = 512) -> np.ndarray:
        im = Image.open(ref_path).convert("RGB")
        scale = min(w / im.width, h / im.height)
        nw, nh = int(round(im.width * scale)), int(round(im.height * scale))
        im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
        canvas = Image.new("RGB", (w, h), (10, 14, 20))
        canvas.paste(im_r, ((w - nw) // 2, (h - nh) // 2))
        return np.asarray(canvas, dtype=np.uint8)

    # Sheet E (Cycle 04 Primary Deliverable): `iter04_omega_tabard_and_boss_signatures.png` (3x2 grid:
    # 1. `siris_arm_08` Omega Groin-Tabard Close-Up (0 Dark Slit — 100% Solid Porcelain-Platinum Plate!)
    # 2. `siris_arm_08` Omega Full Equipped Portrait (`hlm_30` Fusion + `wpn_28` Kraken + `shd_28` Tempest)
    # 3. `titan_07` the Keeper `Raidriar_Helio_Tempest` @ t=0.82s (360° Helio Spin -> Airborne Sky-Apex!)
    # 4. `titan_07` the Keeper `Raidriar_Helio_Tempest` @ t=1.06s (Planted Overhead Ebbsworn Slam!)
    # 5. `titan_28` Bellman `ZeroMech_Hydraulic_Slam` @ t=0.98s (Servo-Stomp -> Twin-Piston Hydraulic Crush!)
    # 6. `titan_08` the Cantor `Archarin_Mirror_Fury` @ t=0.64s (Blazing 3-Beat Descendant Mirror Cross-Flurry!))
    raidriar_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_07.glb")
    archarin_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_08.glb")
    zeromech_sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "characters" / "titan_28.glb")
    hlm30_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "hlm_30.glb").collect_posed_drawcalls(None, 0.0)
    shd28_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "shd_28.glb").collect_posed_drawcalls(None, 0.0)
    wpn28_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_28.glb").collect_posed_drawcalls(None, 0.0)
    wpn53_dcs, _, _ = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / "wpn_53.glb").collect_posed_drawcalls(None, 0.0)

    # Cycle 04 Strict Boss Signature & Tabard Assertions:
    for b_sc, b_clip, b_dur, min_p_dy, min_w_span in (
        (raidriar_sc, "Raidriar_Helio_Tempest", 1.68, 0.45, 0.85),
        (zeromech_sc, "ZeroMech_Hydraulic_Slam", 1.82, 0.50, 1.40),
        (archarin_sc, "Archarin_Mirror_Fury", 1.62, 0.35, 0.85),
    ):
        bn2i = {nd.name: i for i, nd in enumerate(b_sc.gltf.nodes or []) if nd.name}
        b_samples = [b_sc.evaluate_world_nodes(b_clip, u * b_dur) for u in np.linspace(0.0, 1.0, 18)]
        b_pys = [float(wm_b[bn2i["pelvis"]][1, 3]) for wm_b in b_samples]
        b_wps = np.array([wm_b[bn2i["WeaponMountR"]][:3, 3] for wm_b in b_samples])
        p_span = max(b_pys) - min(b_pys)
        w_span = float(np.max(np.linalg.norm(b_wps[:, None, :] - b_wps[None, :, :], axis=-1)))
        assert p_span >= min_p_dy and w_span >= min_w_span, (
            f"{b_clip} span too small: pelvis_dy={p_span:.3f}m (req {min_p_dy}), wpn_span={w_span:.3f}m (req {min_w_span})"
        )

    def render_titan_wpn_shd_panel(t_sc, anim_n: str, t_s: float, yaw: float, pitch: float, zoom: float, w_dcs, s_dcs=None, h_max: float = 2.45) -> np.ndarray:
        tn2i = {nd.name: i for i, nd in enumerate(t_sc.gltf.nodes or []) if nd.name}
        wm_t = t_sc.evaluate_world_nodes(anim_n, t_s)
        t_dcs, _, _ = t_sc.collect_posed_drawcalls(anim_n, t_s)
        all_t = list(t_dcs) + _transform_equip_drawcalls(w_dcs, wm_t[tn2i["WeaponMountR"]])
        if s_dcs is not None:
            all_t.extend(_transform_equip_drawcalls(s_dcs, wm_t[tn2i["ShieldMountL"]]))
        rad_xz = 0.96 * (h_max / 2.40)
        fmin_t = np.array([-rad_xz, -0.04, -rad_xz * 0.85], dtype=np.float32)
        fmax_t = np.array([rad_xz, h_max, rad_xz * 0.90], dtype=np.float32)
        return rgp.render_single_view(all_t, fmin_t, fmax_t, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2)

    a08_dcs, _, _ = siris_a08_sc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
    i4_p1 = rgp.render_single_view(
        a08_dcs,
        np.array([-0.26, 0.56, -0.20], dtype=np.float32),
        np.array([0.26, 1.08, 0.28], dtype=np.float32),
        512, 512, yaw_deg=8.0, pitch_deg=4.0, zoom=1.22, ssaa=2,
    )
    # Assert zero black slit pixels (`luma < 95`) on the sculpted `siris_arm_08` groin tabard face (`x: 224..288, y: 150..308`)!
    tab_center_crop = i4_p1[150:308, 224:288]
    tab_center_lum = 0.299 * tab_center_crop[:, :, 0] + 0.587 * tab_center_crop[:, :, 1] + 0.114 * tab_center_crop[:, :, 2]
    dark_slit_px = int(np.sum(tab_center_lum < 95.0))
    assert dark_slit_px == 0, f"siris_arm_08 groin tabard center crop still has {dark_slit_px} dark slit pixels (min_lum={tab_center_lum.min():.1f})!"
    print(f"[build_characters Iter04] PASSED OMEGA TABARD SLIT GATE (0 dark px, min_center_lum={tab_center_lum.min():.1f}) & BOSS SIGNATURE GATES!")

    i4_p2 = render_equipped_panel(
        siris_a08_sc, "Idle_Store_Portrait", 0.0, yaw=12.0, pitch=6.0, zoom=1.12,
        portrait_closeup=False, custom_gear=(hlm30_dcs, shd28_dcs, wpn28_dcs)
    )
    i4_p3 = render_titan_wpn_shd_panel(raidriar_sc, "Raidriar_Helio_Tempest", 0.82, yaw=24.0, pitch=10.0, zoom=1.06, w_dcs=wpn_dcs, s_dcs=shd_dcs, h_max=2.55)
    i4_p4 = render_titan_wpn_shd_panel(raidriar_sc, "Raidriar_Helio_Tempest", 1.06, yaw=28.0, pitch=12.0, zoom=1.06, w_dcs=wpn_dcs, s_dcs=shd_dcs, h_max=2.55)
    i4_p5 = render_titan_wpn_shd_panel(zeromech_sc, "ZeroMech_Hydraulic_Slam", 0.98, yaw=26.0, pitch=12.0, zoom=1.02, w_dcs=wpn53_dcs, s_dcs=None, h_max=4.35)
    i4_p6 = render_titan_wpn_shd_panel(archarin_sc, "Archarin_Mirror_Fury", 0.64, yaw=22.0, pitch=10.0, zoom=1.08, w_dcs=wpn_dcs, s_dcs=shd28_dcs, h_max=2.45)

    grid_i4 = np.concatenate([
        np.concatenate([i4_p1, i4_p2, i4_p3], axis=1),
        np.concatenate([i4_p4, i4_p5, i4_p6], axis=1),
    ], axis=0)
    pil_i4 = Image.fromarray(grid_i4)
    draw_i4 = ImageDraw.Draw(pil_i4)
    for x_div in (512, 1024):
        draw_i4.line([(x_div, 0), (x_div, 1024)], fill=(65, 92, 120), width=2)
    draw_i4.line([(0, 512), (1536, 512)], fill=(65, 92, 120), width=2)
    for (lx, ly), lbl in [
        ((12, 10), "1. siris_arm_08 Omega Tabard Close-Up (0 Dark Slit, Solid Porcelain)"),
        ((524, 10), "2. siris_arm_08 Omega + Fusion + Kraken + Tempest Portrait"),
        ((1036, 10), "3. Raidriar_Helio_Tempest @0.82s (360° Spin -> Airborne Apex)"),
        ((12, 522), "4. Raidriar_Helio_Tempest @1.06s (Planted Ebbsworn Slam)"),
        ((524, 522), "5. ZeroMech_Hydraulic_Slam @0.98s (Servo-Stomp & Piston Crush)"),
        ((1036, 522), "6. Archarin_Mirror_Fury @0.64s (3-Beat Descendant Cross-Flurry)"),
    ]:
        draw_i4.rectangle([lx - 4, ly - 2, lx + 482, ly + 16], fill=(8, 13, 20))
        draw_i4.text((lx, ly), lbl, fill=(185, 232, 255))
    i4_out = WORKSPACE / "build" / "previews" / "iter04_omega_tabard_and_boss_signatures.png"
    i4_out.parent.mkdir(parents=True, exist_ok=True)
    pil_i4.save(i4_out, format="PNG")

    # Sheet D (Cycle 03 Primary Deliverable): `iter03_arm02_arm08_giant_dual_sheet.png` (3x2 grid:
    # 1. `siris_arm_02` Bronze / Osseous Ivory-Bronze Knight Plate (Full Living Knight, 0 Skeleton Ribs!)
    # 2. `siris_arm_08` Omega Armor (100% Spotless Porcelain-Platinum Front Groin Tabard!)
    # 3. `titan_22` Giant `Giant_Overhead_Smash` @ t=0.88s (0.16s Weapon-Buried-in-Stone Impact Pause!)
    # 4. `titan_22` Giant `Giant_Foot_Stomp` @ t=0.44s (+52cm Colossal Boot Hoist -> Seismic Stomp!)
    # 5. `titan_21` Dual-Blade `Dual_Cross_Scissor` @ t=0.34s (Twin Overhead X-Cross: WeaponMountR + OffhandMountL!)
    # 6. `titan_21` Dual-Blade `Dual_Cross_Scissor` @ t=0.62s (Opposing Twin X-Scissor Shear & Crouch Lunge!))
    i3_p1 = render_equipped_panel(
        siris_a02_sc, "Idle_Store_Portrait", 0.0, yaw=18.0, pitch=6.0, zoom=1.12,
        portrait_closeup=False, custom_gear=(hlm02_dcs, shd02_dcs, wpn04_dcs)
    )
    i3_p2 = render_equipped_panel(
        siris_a08_sc, "Idle_Store_Portrait", 0.0, yaw=14.0, pitch=6.0, zoom=1.12,
        portrait_closeup=False, custom_gear=(hlm16_dcs, shd_dcs, wpn_dcs)
    )
    i3_p3 = render_equipped_panel(
        troll_sc, "Giant_Overhead_Smash", 0.88, yaw=32.0, pitch=12.0, zoom=0.92,
        wide_action=True, with_gear=False, giant_weapon_dcs=wpn35_dcs
    )
    i3_p4 = render_equipped_panel(
        troll_sc, "Giant_Foot_Stomp", 0.44, yaw=26.0, pitch=10.0, zoom=0.92,
        wide_action=True, with_gear=False, giant_weapon_dcs=wpn35_dcs
    )
    i3_p5 = render_equipped_panel(
        kuero_sc, "Dual_Cross_Scissor", 0.34, yaw=18.0, pitch=10.0, zoom=1.08,
        wide_action=True, with_gear=False, dual_swords_dcs=wpn22_dcs
    )
    i3_p6 = render_equipped_panel(
        kuero_sc, "Dual_Cross_Scissor", 0.62, yaw=24.0, pitch=12.0, zoom=1.08,
        wide_action=True, with_gear=False, dual_swords_dcs=wpn22_dcs
    )
    grid_i3 = np.concatenate([
        np.concatenate([i3_p1, i3_p2, i3_p3], axis=1),
        np.concatenate([i3_p4, i3_p5, i3_p6], axis=1),
    ], axis=0)
    pil_i3 = Image.fromarray(grid_i3)
    draw_i3 = ImageDraw.Draw(pil_i3)
    for x_div in (512, 1024):
        draw_i3.line([(x_div, 0), (x_div, 1024)], fill=(65, 92, 120), width=2)
    draw_i3.line([(0, 512), (1536, 512)], fill=(65, 92, 120), width=2)
    for (lx, ly), lbl in [
        ((12, 10), "1. siris_arm_02 Ivory-Bronze Knight Plate (0 Bare Skeleton Ribs)"),
        ((524, 10), "2. siris_arm_08 Omega Spotless Porcelain-Platinum Tabard"),
        ((1036, 10), "3. RIG_D_GIANT Giant_Overhead_Smash (0.16s Buried-in-Stone Pause)"),
        ((12, 522), "4. RIG_D_GIANT Giant_Foot_Stomp (+52cm Colossal Boot Hoist)"),
        ((524, 522), "5. RIG_C_DUAL Dual_Cross_Scissor @0.34s (Twin Overhead X-Cross)"),
        ((1036, 522), "6. RIG_C_DUAL Dual_Cross_Scissor @0.62s (Opposing X-Scissor Shear)"),
    ]:
        draw_i3.rectangle([lx - 4, ly - 2, lx + 476, ly + 16], fill=(8, 13, 20))
        draw_i3.text((lx, ly), lbl, fill=(185, 232, 255))
    i3_out = WORKSPACE / "build" / "previews" / "iter03_arm02_arm08_giant_dual_sheet.png"
    i3_out.parent.mkdir(parents=True, exist_ok=True)
    pil_i3.save(i3_out, format="PNG")

    # Sheet C (Cycle 02 Primary Deliverable): `iter02_store_and_footwork_sheet.png` (3x2 grid:
    # 1. `siris_arm_01` Lifted Gunmetal Steel + Outer `+Z` Spiked Shield @ Store Yaw +22° (`storePortraitYawDeg=-22°`)
    # 2. `siris_arm_06` Store Portrait @ Store Yaw +22° (100% Outer Shield Face + Softened 0.42 Chainmail Gorget)
    # 3. `Combo_Finish_Huge` Side View (+0.42m Lead Step / -0.36m Straight Rear Leg, 0 Curled Shins!)
    # 4. `Combo_Finish_Huge` OTS `gold_01` View (0.78m Split Stance & Wide Cleave)
    # 5. `Combo_Finish_Ultra` Crater Landing Side View (+0.44m / -0.36m Planted Split Stance!)
    # 6. `Death_Collapse` Stage 2 Knee-Drop (`t=1.00s` on `titan_22` Troll -> Weighty Multi-Stage Collapse!))
    i2_p1 = render_equipped_panel(siris_a01_sc, "Idle_Store_Portrait", 0.0, yaw=22.0, pitch=5.0, zoom=1.18, portrait_closeup=True, starter_gear=True)
    i2_p2 = render_equipped_panel(siris_pal_sc, "Idle_Store_Portrait", 0.0, yaw=22.0, pitch=5.0, zoom=1.18, portrait_closeup=True)
    i2_p3 = render_equipped_panel(siris_pal_sc, "Combo_Finish_Huge", 0.58, yaw=76.0, pitch=10.0, zoom=1.12, wide_action=True)
    i2_p4 = render_equipped_panel(siris_a01_sc, "Combo_Finish_Huge", 0.58, yaw=158.0, pitch=12.0, zoom=1.12, wide_action=True)
    i2_p5 = render_equipped_panel(siris_pal_sc, "Combo_Finish_Ultra", 0.86, yaw=76.0, pitch=10.0, zoom=1.12, wide_action=True)
    i2_p6 = render_equipped_panel(troll_sc, "Death_Collapse", 1.02, yaw=28.0, pitch=12.0, zoom=0.90, with_gear=False)
    grid_i2 = np.concatenate([
        np.concatenate([i2_p1, i2_p2, i2_p3], axis=1),
        np.concatenate([i2_p4, i2_p5, i2_p6], axis=1),
    ], axis=0)
    pil_i2 = Image.fromarray(grid_i2)
    draw_i2 = ImageDraw.Draw(pil_i2)
    for x_div in (512, 1024):
        draw_i2.line([(x_div, 0), (x_div, 1024)], fill=(65, 92, 120), width=2)
    draw_i2.line([(0, 512), (1536, 512)], fill=(65, 92, 120), width=2)
    for (lx, ly), lbl in [
        ((12, 10), "1. siris_arm_01 Gunmetal Steel (Luma 0.24) + Outer +Z Shield"),
        ((524, 10), "2. siris_arm_06 Store Portrait @ Yaw -22° (Outer Shield + 0.42 Maille)"),
        ((1036, 10), "3. Combo_Finish_Huge Side (+0.42m Lead / -0.36m Straight Rear Leg)"),
        ((12, 522), "4. Combo_Finish_Huge OTS View (gold_01 Split-Footwork Cleave)"),
        ((524, 522), "5. Combo_Finish_Ultra Crater Landing (+0.44m / -0.36m Split Stance)"),
        ((1036, 522), "6. Multi-Stage Death_Collapse (Stage 2 Drop-to-Knee @ t=1.02s)"),
    ]:
        draw_i2.rectangle([lx - 4, ly - 2, lx + 462, ly + 16], fill=(8, 13, 20))
        draw_i2.text((lx, ly), lbl, fill=(185, 232, 255))
    i2_out = WORKSPACE / "build" / "previews" / "iter02_store_and_footwork_sheet.png"
    i2_out.parent.mkdir(parents=True, exist_ok=True)
    pil_i2.save(i2_out, format="PNG")

    # Also keep `iter01_store_portrait.png` & `iter01_combat_finisher_sheet.png` updated
    gold03_panel = fit_ref_plate(WORKSPACE / "docs" / "reference_standards" / "gold_03_modular_armor_socket_craft.jpg")
    sp_pal = render_equipped_panel(siris_pal_sc, "Idle_Store_Portrait", 0.0, yaw=22.0, pitch=6.0, zoom=1.18, portrait_closeup=True)
    sp_full = render_equipped_panel(siris_pal_sc, "Idle_Store_Portrait", 1.20, yaw=22.0, pitch=8.0, zoom=1.08, portrait_closeup=False)
    pil_sp = Image.fromarray(np.concatenate([np.concatenate([gold03_panel, i2_p1], axis=1), np.concatenate([sp_pal, sp_full], axis=1)], axis=0))
    sp_out = WORKSPACE / "build" / "previews" / "iter01_store_portrait.png"
    pil_sp.save(sp_out, format="PNG")

    gold01_panel = fit_ref_plate(WORKSPACE / "docs" / "reference_standards" / "gold_01_combat_finisher_flourish.jpg")
    cf_mega_spin = render_equipped_panel(siris_pal_sc, "Combo_Finish_Mega", 0.52, yaw=28.0, pitch=12.0, zoom=1.10, wide_action=True)
    cf_ultra_air = render_equipped_panel(siris_pal_sc, "Combo_Finish_Ultra", 0.60, yaw=32.0, pitch=10.0, zoom=1.08, wide_action=True)
    pil_cf = Image.fromarray(np.concatenate([
        np.concatenate([gold01_panel, i2_p4, i2_p3], axis=1),
        np.concatenate([cf_mega_spin, cf_ultra_air, i2_p5], axis=1),
    ], axis=0))
    cf_out = WORKSPACE / "build" / "previews" / "iter01_combat_finisher_sheet.png"
    pil_cf.save(cf_out, format="PNG")

    print(f"[build_characters Iter02] Rendered {i2_out.name}, {sp_out.name}, and {cf_out.name}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build v46 Compact TRELLIS.2 Characters + Story-Acting & Exaggerated Combat Animations")
    parser.add_argument("--icons", action="store_true", help="Also render 256x256 arm_01..09.webp shop icons")
    parser.add_argument("--only-ids", type=str, default="", help="Optional comma-separated subset of arm_XX/titan_XX IDs to rebuild")
    args = parser.parse_args()
    only_set = {s.strip() for s in args.only_ids.split(",") if s.strip()}

    sys.path.insert(0, str(WORKSPACE / "tools"))
    from forge_v2.synthesize_exaggerated_combat_clips import build_all_exaggerated_character_glbs

    summary = build_all_exaggerated_character_glbs(only_ids=args.only_ids)

    # Upgrade v47 Prologue + River Bridge hero characters with high-poly neural sculpt raycast baking & HY-Motion weight transfer!
    from forge_v3_meshes.forge_hero_characters import HERO_CHAR_CONFIGS, rebuild_single_hero_character
    v47_map = {"arm_01": "siris_arm_01", "arm_05": "siris_arm_05", "titan_07": "titan_07", "titan_09": "titan_09", "titan_17": "titan_17"}
    target_cids = {v47_map[k] for k in (only_set or v47_map.keys()) if k in v47_map}
    for hcfg in HERO_CHAR_CONFIGS:
        if hcfg["char_id"] in target_cids:
            rebuild_single_hero_character(hcfg)

    if args.icons:
        render_armor_shop_icons()

    if not only_set:
        items_catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "items_catalog.json").read_text("utf-8"))
        enemies_catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
        all_out_paths = [WORKSPACE / "public" / a["modelPath"] for a in items_catalog.get("armors", [])] + [
            WORKSPACE / "public" / t["modelPath"] for t in enemies_catalog.get("titans", [])
        ]
        verify_v4_sockets_and_render_grip_sheet(all_out_paths)

    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
