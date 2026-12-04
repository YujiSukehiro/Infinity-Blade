#!/usr/bin/env python3
"""
Ebbsworn — Parametric & Bespoke 3D Weapon Mesh Builder (`tools/mesh_builders/build_weapons.py`)

Generates all 54 canonical Ebbsworn weapons (`wpn_01.glb` .. `wpn_54.glb`) from `public/assets/data/items_catalog.json`
plus the 3 Giant Disarm backup weapons (`wpn_giant_club.glb`, `wpn_giant_trunk.glb`, `wpn_giant_pillar.glb`),
and optionally renders all 54 transparent 256x256 RGBA `.webp` shop icons + hero turnaround sheets.

Coordinate Contract (`docs/CONTRACTS.md`):
  - Origin `(0, 0, 0)` at right-hand grip center (`WeaponMount.R`).
  - Blade extends along `+Y`; crossguard extends along `±X`; flat blade faces point `±Z` (sharp edges at `±X`).
  - External PBR textures referenced via `../../textures/<set>_{albedo,normal,orm}.webp` so both
    WebGL2 (`gltf_loader.js`) and `tools/render_glb_preview.py` resolve them with zero byte bloat.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pygltflib
import trimesh
from PIL import Image

FREECAD_CMD = Path("/Applications/FreeCAD.app/Contents/Resources/bin/freecadcmd")


def run_freecad_brep_shapes(script_body: str, out_npz: Path) -> dict[str, trimesh.Trimesh]:
    """Executes an OpenCASCADE B-Rep solid script via sandboxed `freecadcmd` and returns tessellated Trimesh solids."""
    if not FREECAD_CMD.exists():
        return {}
    fc_dir = Path("/tmp/fc_home")
    fc_dir.mkdir(parents=True, exist_ok=True)
    script_path = fc_dir / f"_gen_{out_npz.stem}.py"
    full_script = (
        "import numpy as np, FreeCAD, Part\n"
        "SHAPES = {}\n"
        + script_body
        + "\narrays = {}\n"
        "for k, (shp, tol) in SHAPES.items():\n"
        "    pts, tris = shp.tessellate(tol)\n"
        "    arrays[k + '_v'] = np.array([[p.x, p.y, p.z] for p in pts], dtype=np.float32)\n"
        "    arrays[k + '_f'] = np.array(tris, dtype=np.int64)\n"
        f"np.savez({str(out_npz)!r}, **arrays)\n"
    )
    script_path.write_text(full_script, encoding="utf-8")
    env = {
        **os.environ,
        "FREECAD_USER_HOME": str(fc_dir),
        "XDG_DATA_HOME": str(fc_dir),
        "XDG_CONFIG_HOME": str(fc_dir),
        "XDG_CACHE_HOME": str(fc_dir),
    }
    subprocess.run(
        [
            str(FREECAD_CMD),
            "--user-cfg", str(fc_dir / "user.cfg"),
            "--system-cfg", str(fc_dir / "system.cfg"),
            str(script_path),
        ],
        env=env,
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
    )
    data = np.load(out_npz)
    meshes: dict[str, trimesh.Trimesh] = {}
    for key in data.files:
        if key.endswith("_v"):
            base = key[:-2]
            meshes[base] = trimesh.Trimesh(vertices=data[base + "_v"], faces=data[base + "_f"], process=False)
    return meshes

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

CATALOG_PATH = WORKSPACE / "public" / "assets" / "data" / "items_catalog.json"
EQUIP_OUT_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
# texture URIs are relative to the .glb: equipment/ sits two folders under assets/, cast/weapons/ four
TEX_URI_PREFIX = "../../textures/"
CAST_WEAPONS_PATH = Path(__file__).resolve().parent / "cast_weapons.json"
CAST_WEAPONS_OUT_DIR = WORKSPACE / "public" / "assets" / "models" / "characters" / "cast" / "weapons"
ICONS_OUT_DIR = WORKSPACE / "public" / "assets" / "ui" / "icons"
PREVIEWS_DIR = WORKSPACE / "build" / "previews"


def hex_to_rgba(hex_str: str, alpha: float = 1.0) -> list[float]:
    h = (hex_str or "#FFFFFF").lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return [r, g, b, alpha]


def hex_to_rgb(hex_str: str, scale: float = 1.0) -> list[float]:
    rgba = hex_to_rgba(hex_str, 1.0)
    return [rgba[0] * scale, rgba[1] * scale, rgba[2] * scale]


def make_octahedron(radius: float = 1.0) -> trimesh.Trimesh:
    r = float(radius)
    verts = np.array(
        [[r, 0.0, 0.0], [-r, 0.0, 0.0], [0.0, r, 0.0], [0.0, -r, 0.0], [0.0, 0.0, r], [0.0, 0.0, -r]],
        dtype=np.float32,
    )
    faces = np.array(
        [[0, 2, 4], [4, 2, 1], [4, 1, 3], [4, 3, 0], [5, 2, 0], [5, 1, 2], [5, 3, 1], [5, 0, 3]],
        dtype=np.int64,
    )
    return trimesh.Trimesh(vertices=verts, faces=faces, process=False)


def split_sharp_normals(mesh: trimesh.Trimesh, crease_deg: float = 36.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Splits vertices along sharp edges (> crease_deg) so sword bevels & guard facets catch crisp GGX specular."""
    m = mesh.copy()
    m.update_faces(m.nondegenerate_faces())
    m.remove_unreferenced_vertices()
    if len(m.faces) == 0:
        v = np.zeros((3, 3), dtype=np.float32)
        n = np.array([[0, 0, 1]] * 3, dtype=np.float32)
        f = np.array([[0, 1, 2]], dtype=np.uint32)
        return v, n, f

    try:
        from trimesh.graph import connected_components
        cos_thresh = math.cos(math.radians(crease_deg))
        f_normals = m.face_normals
        adj = m.face_adjacency
        if len(adj) > 0:
            dots = np.sum(f_normals[adj[:, 0]] * f_normals[adj[:, 1]], axis=1)
            smooth_edges = adj[dots >= cos_thresh]
        else:
            smooth_edges = np.empty((0, 2), dtype=np.int64)

        # Unroll to per-corner vertices, then weld smooth corners sharing a vertex
        faces = m.faces
        verts = m.vertices[faces.reshape(-1)].astype(np.float32)
        n_faces = len(faces)
        corner_normals = np.repeat(f_normals, 3, axis=0).astype(np.float32)

        # Accumulate smooth normals across smooth-adjacent faces sharing original vertex index
        # Fast vectorized accumulation per smooth edge
        if len(smooth_edges) > 0:
            # Build per-face smooth normal sum initialized with own face normal
            accum = f_normals.copy().astype(np.float64)
            # 2-ring smoothing across smooth edges preserves sharp creases cleanly!
            for _ in range(2):
                nxt = accum.copy()
                np.add.at(nxt, smooth_edges[:, 0], accum[smooth_edges[:, 1]])
                np.add.at(nxt, smooth_edges[:, 1], accum[smooth_edges[:, 0]])
                norms = np.linalg.norm(nxt, axis=1, keepdims=True) + 1e-12
                accum = nxt / norms

            # Also average corners sharing the same original vertex IF their face normals are within crease_deg
            orig_v_ids = faces.reshape(-1)
            order = np.argsort(orig_v_ids)
            sorted_v = orig_v_ids[order]
            splits = np.where(np.diff(sorted_v) != 0)[0] + 1
            groups = np.split(order, splits)
            for grp in groups:
                if len(grp) <= 1:
                    continue
                fn_grp = f_normals[grp // 3]
                # Pairwise dot matrix (small, typically 2..8 faces per vertex)
                dots_mat = fn_grp @ fn_grp.T
                mask = dots_mat >= cos_thresh
                summed = mask.astype(np.float32) @ fn_grp
                lens = np.linalg.norm(summed, axis=1, keepdims=True) + 1e-12
                corner_normals[grp] = (summed / lens).astype(np.float32)

        new_faces = np.arange(n_faces * 3, dtype=np.uint32).reshape((n_faces, 3))
        return verts, corner_normals, new_faces
    except Exception:
        v = m.vertices[m.faces.reshape(-1)].astype(np.float32)
        n = np.repeat(m.face_normals, 3, axis=0).astype(np.float32)
        f = np.arange(len(m.faces) * 3, dtype=np.uint32).reshape((-1, 3))
        return v, n, f


def compute_planar_or_box_uvs(verts: np.ndarray, normals: np.ndarray, scale: float = 2.2) -> np.ndarray:
    """Triplanar/box UV projection aligned with weapon (+Y length, ±X width, ±Z thickness) so normal maps never stretch."""
    an = np.abs(normals)
    uv = np.empty((len(verts), 2), dtype=np.float32)
    z_dom = (an[:, 2] >= an[:, 0]) & (an[:, 2] >= an[:, 1])
    x_dom = (an[:, 0] > an[:, 2]) & (an[:, 0] >= an[:, 1])
    y_dom = ~(z_dom | x_dom)

    uv[z_dom, 0] = verts[z_dom, 0] * scale + 0.5
    uv[z_dom, 1] = verts[z_dom, 1] * scale + 0.25

    uv[x_dom, 0] = verts[x_dom, 2] * scale + 0.5
    uv[x_dom, 1] = verts[x_dom, 1] * scale + 0.25

    uv[y_dom, 0] = verts[y_dom, 0] * scale + 0.5
    uv[y_dom, 1] = verts[y_dom, 2] * scale + 0.5
    return uv


@dataclass
class MatSpec:
    name: str
    base_color: list[float]
    metallic: float = 0.88
    roughness: float = 0.28
    emissive: list[float] | None = None
    tex_set: str | None = "mat_forged_steel"  # Uses normal + orm (+ optional albedo tint)
    use_albedo_tex: bool = False
    normal_scale: float = 0.55
    double_sided: bool = False


class MultiMatGLBBuilder:
    """Packs multiple crisp-creased trimesh parts & shared texture-set PBR materials into a clean glTF 2.0 .glb."""

    def __init__(self, mesh_name: str):
        self.mesh_name = mesh_name
        self.parts_by_mat: dict[str, tuple[MatSpec, list[trimesh.Trimesh], float]] = {}

    def add_mesh(self, mesh: trimesh.Trimesh, mat: MatSpec, crease_deg: float = 36.0) -> None:
        if mesh is None or len(mesh.faces) == 0:
            return
        if mat.name not in self.parts_by_mat:
            self.parts_by_mat[mat.name] = (mat, [], crease_deg)
        self.parts_by_mat[mat.name][1].append(mesh)

    def export_glb(self, out_path: Path) -> int:
        chunks: list[bytes] = []
        bvs: list[pygltflib.BufferView] = []
        accs: list[pygltflib.Accessor] = []
        images: list[pygltflib.Image] = []
        textures: list[pygltflib.Texture] = []
        materials: list[pygltflib.Material] = []
        primitives: list[pygltflib.Primitive] = []

        uri_to_tex_idx: dict[str, int] = {}

        def get_tex_idx(rel_uri: str) -> int:
            if rel_uri in uri_to_tex_idx:
                return uri_to_tex_idx[rel_uri]
            img_idx = len(images)
            images.append(pygltflib.Image(uri=rel_uri, mimeType="image/webp"))
            tex_idx = len(textures)
            textures.append(pygltflib.Texture(source=img_idx))
            uri_to_tex_idx[rel_uri] = tex_idx
            return tex_idx

        def push_bytes(b: bytes, target: int | None = None) -> int:
            pad = (4 - (len(b) % 4)) % 4
            offset = sum(len(c) for c in chunks)
            chunks.append(b + b"\x00" * pad)
            bvs.append(pygltflib.BufferView(buffer=0, byteOffset=offset, byteLength=len(b), target=target))
            return len(bvs) - 1

        def push_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
            bv_idx = push_bytes(arr.tobytes(), target=target)
            mn = [float(x) for x in arr.min(axis=0)] if (minmax and arr.ndim > 1) else ([float(arr.min())] if minmax else None)
            mx = [float(x) for x in arr.max(axis=0)] if (minmax and arr.ndim > 1) else ([float(arr.max())] if minmax else None)
            accs.append(
                pygltflib.Accessor(
                    bufferView=bv_idx,
                    byteOffset=0,
                    componentType=comp_type,
                    count=arr.shape[0],
                    type=acc_type,
                    min=mn,
                    max=mx,
                )
            )
            return len(accs) - 1

        total_tris = 0
        for mat_name, (mspec, mesh_list, crease_deg) in self.parts_by_mat.items():
            combined = trimesh.util.concatenate(mesh_list)
            V, N, F = split_sharp_normals(combined, crease_deg=crease_deg)
            UV = compute_planar_or_box_uvs(V, N, scale=2.4)
            total_tris += len(F)

            acc_pos = push_acc(V, 5126, "VEC3", 34962, minmax=True)
            acc_nrm = push_acc(N, 5126, "VEC3", 34962)
            acc_uv = push_acc(UV, 5126, "VEC2", 34962)
            acc_idx = push_acc(F.reshape(-1).astype(np.uint32), 5125, "SCALAR", 34963)

            alb_info = None
            orm_info = None
            nrm_info = None
            if mspec.tex_set:
                if mspec.use_albedo_tex:
                    t_alb = get_tex_idx(f"{TEX_URI_PREFIX}{mspec.tex_set}_albedo.webp")
                    alb_info = pygltflib.TextureInfo(index=t_alb)
                t_orm = get_tex_idx(f"{TEX_URI_PREFIX}{mspec.tex_set}_orm.webp")
                t_nrm = get_tex_idx(f"{TEX_URI_PREFIX}{mspec.tex_set}_normal.webp")
                orm_info = pygltflib.TextureInfo(index=t_orm)
                nrm_info = pygltflib.NormalMaterialTexture(index=t_nrm, scale=float(mspec.normal_scale))

            mat_idx = len(materials)
            materials.append(
                pygltflib.Material(
                    name=mspec.name,
                    pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
                        baseColorFactor=mspec.base_color,
                        baseColorTexture=alb_info,
                        metallicFactor=float(mspec.metallic),
                        roughnessFactor=float(mspec.roughness),
                        metallicRoughnessTexture=orm_info,
                    ),
                    normalTexture=nrm_info,
                    emissiveFactor=mspec.emissive or [0.0, 0.0, 0.0],
                    doubleSided=mspec.double_sided,
                )
            )

            primitives.append(
                pygltflib.Primitive(
                    attributes=pygltflib.Attributes(POSITION=acc_pos, NORMAL=acc_nrm, TEXCOORD_0=acc_uv),
                    indices=acc_idx,
                    material=mat_idx,
                )
            )

        blob = b"".join(chunks)
        gltf = pygltflib.GLTF2(
            scene=0,
            scenes=[pygltflib.Scene(nodes=[0])],
            nodes=[pygltflib.Node(name=self.mesh_name, mesh=0)],
            meshes=[pygltflib.Mesh(name=self.mesh_name, primitives=primitives)],
            materials=materials,
            textures=textures,
            images=images,
            buffers=[pygltflib.Buffer(byteLength=len(blob))],
            bufferViews=bvs,
            accessors=accs,
        )
        gltf.set_binary_blob(blob)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        gltf.save_binary(str(out_path))
        return total_tris


# ---------------------------------------------------------------------------
# Reusable Lofted & Sculpted Sword / Axe / Mace Primitives
# ---------------------------------------------------------------------------

def loft_blade_profile(
    y_samples: np.ndarray,
    half_widths: np.ndarray,
    half_thicks: np.ndarray,
    fuller_ratio: float = 0.42,
    fuller_recess: float = 0.35,
    x_curve: np.ndarray | None = None,
    single_edged: bool = False,
    spine_notches: list[tuple[float, float, float]] | None = None,
    edge_serrations: tuple[int, float, float, float] | None = None,
) -> tuple[trimesh.Trimesh, trimesh.Trimesh | None]:
    """
    Lofts a crisp hollow-ground / fuller-channeled blade along +Y!
    Cross-section per Y slice has 8 points around the perimeter:
      0: Left cutting edge (-hw, 0)
      1: Front-left bevel ridge (-fw, +ft)
      2: Front-center fuller (-0 or recessed) -> we split outer bevel steel vs inner fuller channel!
    Returns (outer_edge_mesh, inner_fuller_mesh).
    """
    n = len(y_samples)
    if x_curve is None:
        x_curve = np.zeros(n, dtype=np.float32)

    hw_left = half_widths.copy()
    hw_right = half_widths.copy()

    # Apply rectangular spine notches on left edge (-X) e.g. Keelson!
    if spine_notches:
        for ny, n_half_len, n_depth in spine_notches:
            mask = np.abs(y_samples - ny) <= n_half_len
            hw_left[mask] = np.maximum(0.012, hw_left[mask] - n_depth)

    # Apply triangular saw/flame serrations along cutting edge(s)
    if edge_serrations:
        s_count, y_lo, y_hi, s_amp = edge_serrations
        in_band = (y_samples >= y_lo) & (y_samples <= y_hi)
        phase = (y_samples - y_lo) / max(1e-4, (y_hi - y_lo)) * s_count * 2.0 * math.pi
        saw = s_amp * (0.5 + 0.5 * np.sin(phase))
        hw_right[in_band] += saw[in_band]
        if not single_edged:
            hw_left[in_band] += saw[in_band]

    # Build 8-vertex cross-section per slice (except tip slice which collapses to apex)
    verts_edge = []
    faces_edge = []
    verts_fuller = []
    faces_fuller = []

    for i in range(n):
        y = float(y_samples[i])
        xc = float(x_curve[i])
        wl = float(hw_left[i])
        wr = float(hw_right[i])
        ht = float(half_thicks[i])

        if wl < 1e-4 and wr < 1e-4:
            # Tip apex!
            ring = [[xc, y, 0.0]] * 8
        else:
            fl = wl * fuller_ratio
            fr = wr * fuller_ratio
            ft = ht * (1.0 - fuller_recess)
            left_z = ht * 0.85 if single_edged else 0.0
            ring = [
                [xc - wl, y, left_z],      # 0: Left edge (or thick spine if single_edged)
                [xc - fl, y, +ht],         # 1: Front-left ridge
                [xc + fr, y, +ht],         # 2: Front-right ridge
                [xc + wr, y, 0.0],         # 3: Right sharp edge
                [xc + fr, y, -ht],         # 4: Back-right ridge
                [xc - fl, y, -ht],         # 5: Back-left ridge
                [xc - wl, y, -left_z],     # 6: Left back edge
                [xc, y, +ft],              # 7: (unused in outer ring, fuller center)
            ]
        verts_edge.extend(ring[:7])

        # Inner recessed fuller strip (for Y slices before tip taper)
        fl = wl * fuller_ratio * 0.96
        fr = wr * fuller_ratio * 0.96
        ft = ht * (1.0 - fuller_recess)
        verts_fuller.extend([
            [xc - fl, y, +ht * 1.01],
            [xc, y, +ft],
            [xc + fr, y, +ht * 1.01],
            [xc + fr, y, -ht * 1.01],
            [xc, y, -ft],
            [xc - fl, y, -ht * 1.01],
        ])

    # Stitch outer bevels (left bevel 0-1 & 5-6, right bevel 2-3 & 3-4)
    stride = 7
    for i in range(n - 1):
        a = i * stride
        b = (i + 1) * stride
        # Left front bevel (0 -> 1), Right front bevel (2 -> 3), Right back bevel (3 -> 4), Left back bevel (5 -> 6), Left spine (6 -> 0)
        for c0, c1 in ((0, 1), (2, 3), (3, 4), (5, 6), (6, 0)):
            faces_edge.append([a + c0, b + c0, b + c1])
            faces_edge.append([a + c0, b + c1, a + c1])
        if fuller_ratio <= 0.02:
            faces_edge.append([a + 1, b + 1, b + 2])
            faces_edge.append([a + 1, b + 2, a + 2])
            faces_edge.append([a + 4, b + 4, b + 5])
            faces_edge.append([a + 4, b + 5, a + 5])

    # Bottom cap at slice 0
    faces_edge.extend([[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 5, 4], [0, 6, 5]])

    edge_mesh = trimesh.Trimesh(vertices=np.array(verts_edge, dtype=np.float32), faces=np.array(faces_edge, dtype=np.int64), process=False)

    if fuller_ratio <= 0.02:
        return edge_mesh, None

    f_stride = 6
    for i in range(n - 1):
        a = i * f_stride
        b = (i + 1) * f_stride
        for c0, c1 in ((0, 1), (1, 2), (3, 4), (4, 5)):
            faces_fuller.append([a + c0, b + c0, b + c1])
            faces_fuller.append([a + c0, b + c1, a + c1])

    fuller_mesh = trimesh.Trimesh(vertices=np.array(verts_fuller, dtype=np.float32), faces=np.array(faces_fuller, dtype=np.int64), process=False)
    return edge_mesh, fuller_mesh


def build_sculpted_hilt(
    grip_len: float = 0.22,
    grip_rx: float = 0.021,
    grip_rz: float = 0.015,
    guard_style: str = "cross_straight",
    guard_width: float = 0.25,
    pommel_style: str = "wheel",
    grip_style: str = "leather_cord",
) -> tuple[list[trimesh.Trimesh], list[trimesh.Trimesh], list[trimesh.Trimesh]]:
    """
    1:1 Sword Hilt (`step_315_shot_2_char_1345s.png` & `step_356_shot_2`):
      - Tightly bound 18-rib leather cord grip with deep recessed wrap grooves & central riser ring.
      - Recessed coin/wheel pommel with chamfered outer rim, sunken medallion, and riveted peen block.
      - Sculpted tapered octagonal quillons + central pointed triangular Ecusson / Blade Langet cusp!
    """
    grip_parts = []
    guard_parts = []
    trim_parts = []

    # 1. Tight 18-Rib Cord-Bound Leather Grip (-Y..+0.074) matching `step_315_shot_2`!
    n_ys = 76
    ys = np.linspace(-grip_len + 0.052, 0.074, n_ys)
    segs = 24
    thetas = np.linspace(0, 2 * math.pi, segs, endpoint=False)
    g_verts = []
    g_faces = []
    n_ribs = 18.0
    is_katana_wrap = grip_style == "silk_tsuka_ito"
    for i, y in enumerate(ys):
        t = i / (n_ys - 1)
        # Ergonomic barrel taper: flares slightly toward crossguard (+Y) and tapers gently to pommel
        barrel = 0.90 + 0.16 * math.sin(t * math.pi * 0.88) + 0.08 * t
        # Deep crisp cord-wrap ribs (`abs(sin)` gives rounded leather cords separated by sharp dark binding seams!)
        cord_wave = abs(math.sin(t * n_ribs * math.pi)) ** 0.55
        rib_scale = 0.90 + 0.135 * cord_wave
        for th in thetas:
            if is_katana_wrap:
                dia = 0.07 * math.cos(2.0 * th) * math.sin(t * 14.0 * math.pi)
                rx_i = grip_rx * barrel * (0.96 + dia)
                rz_i = grip_rz * barrel * (0.96 - dia)
            else:
                # Subtle spiral twist in the leather cord wrap!
                twist_cord = abs(math.sin((t * n_ribs + 0.18 * math.sin(th)) * math.pi)) ** 0.55
                rs = 0.89 + 0.145 * twist_cord
                rx_i = grip_rx * barrel * rs
                rz_i = grip_rz * barrel * rs
            g_verts.append([rx_i * math.cos(th), y, rz_i * math.sin(th)])
    for i in range(n_ys - 1):
        for j in range(segs):
            jn = (j + 1) % segs
            a0, a1 = i * segs + j, i * segs + jn
            b0, b1 = (i + 1) * segs + j, (i + 1) * segs + jn
            g_faces.append([a0, b0, b1])
            g_faces.append([a0, b1, a1])
    grip_parts.append(trimesh.Trimesh(vertices=g_verts, faces=g_faces, process=False))

    # Central metallic waist riser ring + top & bottom stepped ferrules
    for fy, r_mul, h_f in ((-grip_len + 0.056, 1.18, 0.016), (-0.032, 1.15, 0.012), (0.072, 1.24, 0.018)):
        ferrule = trimesh.creation.cylinder(radius=grip_rx * r_mul, height=h_f, sections=24)
        ferrule.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        ferrule.apply_scale([1.0, 1.0, grip_rz / grip_rx])
        ferrule.apply_translation([0.0, fy, 0.0])
        trim_parts.append(ferrule)

    # 2. Chamfered Wheel / Fluted Gothic Plummet Pommel (`step_356_shot_2` & `gold_03` craft benchmark!)
    y_pom = -grip_len + 0.022
    if pommel_style == "circuit_ring":
        ring = trimesh.creation.annulus(r_min=0.018, r_max=0.040, height=0.024, sections=28)
        ring.apply_translation([0.0, y_pom, 0.0])
        guard_parts.append(ring)
    elif pommel_style == "balloon_knot":
        knot = trimesh.creation.cone(radius=0.034, height=0.05, sections=16)
        knot.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        knot.apply_translation([0.0, y_pom - 0.01, 0.0])
        grip_parts.append(knot)
    elif is_katana_wrap or guard_style == "circular_tsuba":
        # Authentic Japanese Katana Kashira End-Cap + Shitodome Cord Eyelets + Golden Menuki Grip Ornaments (`wpn_45` *Silver*)!
        kashira = trimesh.creation.cylinder(radius=grip_rx * 1.14, height=0.028, sections=24)
        kashira.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        kashira.apply_scale([1.0, 1.0, grip_rz / grip_rx])
        kashira.apply_translation([0.0, y_pom + 0.012, 0.0])
        guard_parts.append(kashira)
        k_cap = trimesh.creation.icosphere(subdivisions=2, radius=grip_rx * 1.12)
        k_cap.apply_scale([1.0, 0.48, grip_rz / grip_rx])
        k_cap.apply_translation([0.0, y_pom - 0.002, 0.0])
        trim_parts.append(k_cap)
        for zs_k in (-1.0, 1.0):
            eyelet = trimesh.creation.torus(major_radius=0.0065, minor_radius=0.0020, major_sections=14, minor_sections=8)
            eyelet.apply_translation([0.0, y_pom + 0.012, zs_k * (grip_rz * 1.12)])
            trim_parts.append(eyelet)
            menuki = make_octahedron(radius=0.009)
            menuki.apply_scale([1.45, 0.75, 0.42])
            menuki.apply_translation([0.004 * zs_k, -0.018 + 0.016 * zs_k, zs_k * (grip_rz * 1.06)])
            trim_parts.append(menuki)
    elif guard_style in ("angular_mech_handguard", "architectural_hex", "minimal_emitter_collar", "forked_energy_prongs", "counterweight_angled"):
        # Lamp Court Root Tech Hexagonal Reactor-Ring Pommel (`wpn_52` *Shard*, `wpn_53` *Bellman's Clapper*, `wpn_54` *Drowned Clapper*)!
        hex_pom = trimesh.creation.annulus(r_min=0.016, r_max=0.038, height=0.024, sections=6)
        hex_pom.apply_translation([0.0, y_pom, 0.0])
        guard_parts.append(hex_pom)
        hex_core = trimesh.creation.annulus(r_min=0.012, r_max=0.018, height=0.018, sections=6)
        hex_core.apply_translation([0.0, y_pom, 0.0])
        trim_parts.append(hex_core)
    elif guard_style in ("vertebra_horns", "split_fang_jaw", "coiled_fangs", "gold_horn_crown", "jagged_obsidian_hooks"):
        # Twin Curved Bone-Claw / Predator Skull Pommel (`wpn_15` *Marrow*, `wpn_18` *Fang*, `wpn_47` *Enslaver*)!
        skull_p = make_octahedron(radius=0.028)
        skull_p.apply_scale([1.05, 1.22, 0.76])
        skull_p.apply_translation([0.0, y_pom + 0.004, 0.0])
        guard_parts.append(skull_p)
        for sgn_c in (-1.0, 1.0):
            claw_p = trimesh.creation.cone(radius=0.011, height=0.044, sections=6)
            claw_p.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
            claw_p.apply_transform(trimesh.transformations.rotation_matrix(-sgn_c * 0.42, [0, 0, 1]))
            claw_p.apply_translation([sgn_c * 0.020, y_pom - 0.006, 0.0])
            trim_parts.append(claw_p)
    elif guard_style in ("swept_basket_filigree", "swept_finger_loop") or any(k in pommel_style for k in ("plummet", "teardrop", "faceted", "skull", "spire", "claw")):
        # Sculpted 8-flute Gothic / Renaissance Pear Plummet Pommel (`wpn_20` *Fid and Needle*, `wpn_26` *Brightwater Steel*, `wpn_44` *Leviathan*)!
        n_py, n_pa = 16, 24
        pys = np.linspace(y_pom - 0.042, y_pom + 0.030, n_py)
        pas = np.linspace(0.0, 2.0 * math.pi, n_pa, endpoint=False)
        pv, pf = [], []
        for idx_y, py in enumerate(pys):
            tp = idx_y / (n_py - 1)  # 0 at finial button -> 1 at grip neck
            swell = math.sin(min(1.0, tp * 1.12 + 0.06) * math.pi * 0.88) ** 0.72
            r_base = 0.008 + 0.028 * swell * (1.0 - 0.28 * tp)
            for pa in pas:
                flute = 1.0 + 0.085 * math.cos(8.0 * pa) * math.sin(tp * math.pi)
                pv.append([r_base * flute * math.cos(pa), py, r_base * 0.82 * flute * math.sin(pa)])
        for i in range(n_py - 1):
            for j in range(n_pa):
                jn = (j + 1) % n_pa
                a0, a1 = i * n_pa + j, i * n_pa + jn
                c0, c1 = (i + 1) * n_pa + j, (i + 1) * n_pa + jn
                pf.extend([[a0, c0, c1], [a0, c1, a1]])
        guard_parts.append(trimesh.Trimesh(vertices=pv, faces=pf, process=False))
        peen = trimesh.creation.icosphere(subdivisions=1, radius=0.009)
        peen.apply_translation([0.0, y_pom - 0.045, 0.0])
        trim_parts.append(peen)
    else:
        # Medieval Knightly Chamfered Wheel Pommel + Sunken Coin Recess + Embossed Crusader Cross + Turk's-Head Wire Rings!
        p_neck = trimesh.creation.cone(radius=0.026, height=0.026, sections=20)
        p_neck.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        p_neck.apply_scale([1.0, 1.0, 0.78])
        p_neck.apply_translation([0.0, y_pom + 0.018, 0.0])
        guard_parts.append(p_neck)

        outer_rim = trimesh.creation.annulus(r_min=0.021, r_max=0.040, height=0.026, sections=28)
        outer_rim.apply_translation([0.0, y_pom, 0.0])
        guard_parts.append(outer_rim)

        inner_coin = trimesh.creation.cylinder(radius=0.022, height=0.015, sections=24)
        inner_coin.apply_translation([0.0, y_pom, 0.0])
        trim_parts.append(inner_coin)

        for zs in (-1.0, 1.0):
            cr_v = trimesh.creation.box(extents=[0.006, 0.028, 0.005])
            cr_v.apply_translation([0.0, y_pom, zs * 0.0095])
            guard_parts.append(cr_v)
            cr_h = trimesh.creation.box(extents=[0.028, 0.006, 0.005])
            cr_h.apply_translation([0.0, y_pom, zs * 0.0095])
            guard_parts.append(cr_h)

        for wy_k in (-grip_len + 0.064, -0.026, 0.064):
            wire_r = trimesh.creation.torus(major_radius=grip_rx * 1.12, minor_radius=0.0034, major_sections=22, minor_sections=8)
            wire_r.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            wire_r.apply_scale([1.0, 1.0, grip_rz / grip_rx])
            wire_r.apply_translation([0.0, wy_k, 0.0])
            guard_parts.append(wire_r)

        peen = trimesh.creation.box(extents=[0.022, 0.014, 0.018])
        peen.apply_translation([0.0, y_pom - 0.040, 0.0])
        trim_parts.append(peen)

    # 3. Sculpted Crossguard + Iconic Pointed Triangular Ecusson / Blade Langet (`step_315_shot_2`!)
    half_gw = guard_width * 0.5
    if guard_style != "circular_tsuba":
        # Octagonal sculpted center cross-block (`ecusson` body)
        ec_v = np.array([
            [-0.042, 0.076, +0.018], [+0.042, 0.076, +0.018], [+0.046, 0.112, +0.016], [-0.046, 0.112, +0.016],
            [-0.042, 0.076, -0.018], [+0.042, 0.076, -0.018], [+0.046, 0.112, -0.016], [-0.046, 0.112, -0.016],
        ], dtype=np.float32)
        ec_f = np.array([
            [0, 1, 2], [0, 2, 3], [5, 4, 7], [5, 7, 6],
            [4, 0, 3], [4, 3, 7], [1, 5, 6], [1, 6, 2],
            [3, 2, 6], [3, 6, 7], [4, 5, 1], [4, 1, 0],
        ], dtype=np.int64)
        guard_parts.append(trimesh.Trimesh(vertices=ec_v, faces=ec_f, process=False))

        # Sharp Pointed Triangular Blade Langet (`step_315_shot_2` signature triangular cusp pointing up the fuller!)
        lang_v = np.array([
            [-0.032, 0.106, +0.017], [+0.032, 0.106, +0.017], [0.0, 0.182, +0.011],
            [-0.032, 0.106, -0.017], [+0.032, 0.106, -0.017], [0.0, 0.182, -0.011],
            [0.0, 0.106, +0.023], [0.0, 0.106, -0.023],
        ], dtype=np.float32)
        lang_f = np.array([
            [0, 6, 2], [6, 1, 2], [3, 2, 7], [7, 2, 4],
            [0, 2, 3], [1, 4, 2], [0, 1, 6], [4, 3, 7],
        ], dtype=np.int64)
        trim_parts.append(trimesh.Trimesh(vertices=lang_v, faces=lang_f, process=False))

    if guard_style in ("swept_flame_wings", "bat_wing_frost", "dragon_wings", "sunray_swept", "forked_storm_crest"):
        half_gw_wing = half_gw * 1.26
        sweep_up = 0.086 if "wings" in guard_style or "sunray" in guard_style else 0.052
        for sign in (-1.0, 1.0):
            xs = np.linspace(0.022, half_gw_wing, 14)
            wv, wf = [], []
            for k, xk in enumerate(xs):
                t0 = k / (len(xs) - 1)
                ym = 0.094 + sweep_up * (t0 ** 1.35)
                hy = 0.024 * (1.0 - 0.65 * t0)
                hz = 0.018 * (1.0 - 0.60 * t0)
                wv.extend([
                    [sign * xk, ym + hy, 0.0],
                    [sign * xk, ym, +hz],
                    [sign * xk, ym - hy * 0.85, 0.0],
                    [sign * xk, ym, -hz],
                ])
            for k in range(len(xs) - 1):
                a, c = k * 4, (k + 1) * 4
                for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    if sign > 0:
                        wf.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
                    else:
                        wf.extend([[a + i0, c + i1, c + i0], [a + i0, a + i1, c + i1]])
            guard_parts.append(trimesh.Trimesh(vertices=wv, faces=wf, process=False))

            spur = trimesh.creation.cone(radius=0.016, height=half_gw_wing * 0.58, sections=6)
            spur.apply_transform(trimesh.transformations.rotation_matrix(sign * math.pi / 2, [0, 1, 0]))
            spur.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.25, [0, 0, 1]))
            spur.apply_translation([sign * 0.045, 0.082, 0.0])
            trim_parts.append(spur)
    elif guard_style in ("circular_tsuba",):
        # Authentic Pierced 4-Spoke Musashi Sukashi Katana Tsuba + Seppa Washer + Fuchi Collar (`wpn_45` *Silver*)!
        outer_tsuba = trimesh.creation.annulus(r_min=0.056, r_max=0.074, height=0.012, sections=36)
        outer_tsuba.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        outer_tsuba.apply_scale([1.0, 1.0, 0.88])
        outer_tsuba.apply_translation([0.0, 0.094, 0.0])
        guard_parts.append(outer_tsuba)
        inner_seppa = trimesh.creation.cylinder(radius=0.028, height=0.020, sections=24)
        inner_seppa.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        inner_seppa.apply_scale([1.0, 1.0, 0.76])
        inner_seppa.apply_translation([0.0, 0.094, 0.0])
        trim_parts.append(inner_seppa)
        for sp_a in (0.0, math.pi * 0.25, math.pi * 0.5, math.pi * 0.75):
            spoke_t = trimesh.creation.box(extents=[0.128, 0.011, 0.011])
            spoke_t.apply_transform(trimesh.transformations.rotation_matrix(sp_a, [0, 1, 0]))
            spoke_t.apply_scale([1.0, 1.0, 0.88])
            spoke_t.apply_translation([0.0, 0.094, 0.0])
            guard_parts.append(spoke_t)
        rim_t = trimesh.creation.torus(major_radius=0.074, minor_radius=0.0055, major_sections=36, minor_sections=12)
        rim_t.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        rim_t.apply_scale([1.0, 1.0, 0.88])
        rim_t.apply_translation([0.0, 0.094, 0.0])
        trim_parts.append(rim_t)
    elif guard_style in ("stepped_twin_forks",):
        bar = trimesh.creation.box(extents=[guard_width, 0.030, 0.032])
        bar.apply_translation([0.0, 0.094, 0.0])
        guard_parts.append(bar)
        for sign in (-1.0, 1.0):
            prong = trimesh.creation.box(extents=[0.024, 0.105, 0.026])
            prong.apply_translation([sign * (half_gw * 0.84), 0.140, 0.0])
            guard_parts.append(prong)
    elif guard_style in ("angular_mech_handguard", "architectural_hex"):
        # Lamp Court Root Tech Chamfered Emitter Shroud + Louvered Aerodynamic D-Bow (`wpn_53` *Bellman's Clapper*, `wpn_54` *Drowned Clapper*)!
        em_shroud = trimesh.creation.cylinder(radius=0.044, height=guard_width * 0.82, sections=6)
        em_shroud.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
        em_shroud.apply_scale([1.0, 0.54, 0.48])
        em_shroud.apply_translation([0.0, 0.100, 0.0])
        guard_parts.append(em_shroud)
        for sign in (-1.0, 1.0):
            fin_m = trimesh.creation.cone(radius=0.022, height=0.088, sections=4)
            fin_m.apply_scale([1.0, 0.58, 1.0])
            fin_m.apply_transform(trimesh.transformations.rotation_matrix(sign * math.pi * 0.5, [0, 1, 0]))
            fin_m.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.34, [0, 0, 1]))
            fin_m.apply_translation([sign * (half_gw * 0.58), 0.106, 0.0])
            trim_parts.append(fin_m)
        # Contoured 12-segment beveled knuckle D-bow + 4 cooling louver fins!
        bv_k, bf_k = [], []
        th_bk = np.linspace(0, 2 * math.pi, 6, endpoint=False)
        for ik_b in range(14):
            tk_b = ik_b / 13.0
            ang_kb = -0.35 + tk_b * (math.pi + 0.55)
            kx_c = 0.022 + (half_gw * 0.58) * max(0.0, math.sin(ang_kb))
            ky_c = -0.008 + 0.108 * math.cos(ang_kb)
            for abk in th_bk:
                bv_k.append([kx_c + 0.009 * math.cos(abk), ky_c + 0.006 * math.sin(abk), 0.012 * math.sin(abk)])
        for ik_b in range(13):
            a_k, c_k = ik_b * 6, (ik_b + 1) * 6
            for jk in range(6):
                jkn = (jk + 1) % 6
                bf_k.extend([[a_k + jk, c_k + jk, c_k + jkn], [a_k + jk, c_k + jkn, a_k + jk]])
        guard_parts.append(trimesh.Trimesh(vertices=bv_k, faces=bf_k, process=False))
        for ly_v in (-0.045, -0.015, +0.015, +0.045):
            louver = trimesh.creation.box(extents=[0.022, 0.006, 0.026])
            louver.apply_translation([half_gw * 0.60, ly_v, 0.0])
            trim_parts.append(louver)
    elif guard_style == "swept_finger_loop":
        # Elven Asymmetric S-Scroll Finger-Ring Hilt (`wpn_26` *Brightwater Steel*): graceful forward pas-d'ane loop + lotus scroll!
        f_loop = trimesh.creation.torus(major_radius=0.032, minor_radius=0.0065, major_sections=24, minor_sections=10)
        f_loop.apply_scale([1.15, 1.35, 0.85])
        f_loop.apply_translation([0.046, 0.132, 0.0])
        guard_parts.append(f_loop)
        r_loop = trimesh.creation.torus(major_radius=0.026, minor_radius=0.0055, major_sections=22, minor_sections=10)
        r_loop.apply_translation([-0.042, 0.072, 0.0])
        trim_parts.append(r_loop)
        s_angs = np.linspace(-1.0, +1.0, 20)
        sv_e, sf_e = [], []
        th_se = np.linspace(0, 2 * math.pi, 8, endpoint=False)
        for u_se in s_angs:
            sx_c = u_se * half_gw * 1.12
            sy_c = 0.098 + 0.042 * math.sin(u_se * math.pi * 0.85)
            sr_c = 0.011 * (1.0 - 0.48 * abs(u_se))
            for ase in th_se:
                sv_e.append([sx_c, sy_c + sr_c * math.cos(ase), sr_c * 0.85 * math.sin(ase)])
        for ke_s in range(len(s_angs) - 1):
            a_e, c_e = ke_s * 8, (ke_s + 1) * 8
            for je in range(8):
                jen = (je + 1) % 8
                sf_e.extend([[a_e + je, c_e + je, c_e + jen], [a_e + je, c_e + jen, a_e + je]])
        guard_parts.append(trimesh.Trimesh(vertices=sv_e, faces=sf_e, process=False))
    elif guard_style == "swept_basket_filigree":
        # Aristocratic Renaissance Swept Cup-and-Basket Hilt (`wpn_20` *Fid and Needle* & rapier duelists)!
        # 1) Scalloped hemispherical bell-cup bowl at the blade base (`y = 0.066..0.116`)
        cup_ys = np.linspace(0.066, 0.116, 10)
        cup_as = np.linspace(0, 2 * math.pi, 28, endpoint=False)
        cv_r, cf_r = [], []
        for ic_r, yc_r in enumerate(cup_ys):
            tc_r = ic_r / (len(cup_ys) - 1)
            rc_o = 0.018 + 0.056 * (math.sin(tc_r * math.pi * 0.55) ** 0.62)
            for ac_r in cup_as:
                flute_r = 1.0 + 0.06 * math.cos(8.0 * ac_r) * tc_r
                cv_r.extend([
                    [rc_o * flute_r * math.cos(ac_r), yc_r, rc_o * 0.86 * flute_r * math.sin(ac_r)],
                    [(rc_o - 0.005) * flute_r * math.cos(ac_r), yc_r + 0.001, (rc_o - 0.005) * 0.86 * flute_r * math.sin(ac_r)],
                ])
        st_cr = 28 * 2
        for ic_r in range(len(cup_ys) - 1):
            for jc_r in range(28):
                jcn = (jc_r + 1) % 28
                p00, p01 = ic_r * st_cr + jc_r * 2, ic_r * st_cr + jcn * 2
                p10, p11 = (ic_r + 1) * st_cr + jc_r * 2, (ic_r + 1) * st_cr + jcn * 2
                cf_r.extend([[p00, p10, p11], [p00, p11, p01], [p00 + 1, p01 + 1, p11 + 1], [p00 + 1, p11 + 1, p10 + 1]])
        guard_parts.append(trimesh.Trimesh(vertices=cv_r, faces=cf_r, process=False))

        # 2) 4 Graceful S-Curved Swept Knuckle-Basket Ribbons spiraling from cup rim down toward pommel!
        for b_ang in (-0.52, -0.18, +0.18, +0.52):
            sv_r, sf_r = [], []
            th_sr = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for is_r in range(18):
                ts_r = is_r / 17.0
                ry_s = 0.108 - 0.225 * ts_r
                r_arc = 0.056 * math.sin(ts_r * math.pi * 0.92) + 0.020 * (1.0 - ts_r)
                rx_s = 0.022 + r_arc * math.cos(b_ang + 0.45 * ts_r)
                rz_s = r_arc * math.sin(b_ang + 0.45 * ts_r)
                for as_r in th_sr:
                    sv_r.append([rx_s + 0.005 * math.cos(as_r), ry_s, rz_s + 0.005 * math.sin(as_r)])
            for is_r in range(17):
                a_s, c_s = is_r * 8, (is_r + 1) * 8
                for js_r in range(8):
                    jsn = (js_r + 1) % 8
                    sf_r.extend([[a_s + js_r, a_s + jsn, c_s + jsn], [a_s + js_r, c_s + jsn, c_s + js_r]])
            guard_parts.append(trimesh.Trimesh(vertices=sv_r, faces=sf_r, process=False))

        # 3) Swept S-Quillons with curled Volute Scroll Finials!
        for sgn_q in (-1.0, 1.0):
            q_bar = trimesh.creation.box(extents=[half_gw * 0.95, 0.012, 0.014])
            q_bar.apply_transform(trimesh.transformations.rotation_matrix(sgn_q * 0.18, [0, 0, 1]))
            q_bar.apply_translation([sgn_q * half_gw * 0.48, 0.104 + sgn_q * 0.012, 0.0])
            guard_parts.append(q_bar)
            volute = trimesh.creation.torus(major_radius=0.016, minor_radius=0.005, major_sections=16, minor_sections=8)
            volute.apply_translation([sgn_q * half_gw * 0.96, 0.104 + sgn_q * 0.028, 0.0])
            trim_parts.append(volute)
    elif guard_style in ("hooked_knuckle", "industrial_knuckle", "offset_duelist"):
        # Forged S-curved Sabre / Duelist Knuckle-Guard Bow (`wpn_02` Talon, `wpn_11` Ripsaw Strake, `wpn_24` Unfaithful)!
        bar = trimesh.creation.box(extents=[guard_width * 0.90, 0.024, 0.026])
        bar.apply_translation([0.0, 0.094, 0.0])
        guard_parts.append(bar)
        k_arc = trimesh.creation.torus(major_radius=0.088, minor_radius=0.009, major_sections=24, minor_sections=12)
        k_arc.apply_scale([0.78, 1.05, 0.85])
        k_arc.apply_translation([0.042, 0.006, 0.0])
        guard_parts.append(k_arc)
        rear_hook = trimesh.creation.cone(radius=0.015, height=0.058, sections=8)
        rear_hook.apply_transform(trimesh.transformations.rotation_matrix(0.55, [0, 0, 1]))
        rear_hook.apply_translation([-half_gw * 0.82, 0.118, 0.0])
        trim_parts.append(rear_hook)
    elif guard_style in ("coiled_fangs", "split_fang_jaw", "swept_bat_horns", "horned_magma", "pitted_bronze_crescent", "vertebra_horns", "jagged_obsidian_hooks"):
        # Twin Curved Predator Fang / Horn Crescent Quillons (`wpn_08` Slither, `wpn_15` Marrow, `wpn_18` Fang, `wpn_29` Ember, `wpn_32` Long Watch, `wpn_37` Gaff of the Cormorant, `wpn_51` Obsidian)!
        for sign in (-1.0, 1.0):
            f_angs = np.linspace(0.0, 1.35, 12)
            fv_g, ff_g = [], []
            th_fg = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for idx_fa, fa_v in enumerate(f_angs):
                t_fg = idx_fa / (len(f_angs) - 1)
                fx_c = sign * (0.024 + (half_gw * 1.04) * math.sin(fa_v * 0.92))
                fy_c = 0.092 + 0.068 * (1.0 - math.cos(fa_v))
                fr_c = 0.019 * ((1.0 - t_fg * 0.84) ** 0.75)
                for af in th_fg:
                    fv_g.append([fx_c, fy_c + fr_c * math.cos(af), fr_c * 0.82 * math.sin(af)])
            for k_fg in range(len(f_angs) - 1):
                a, c = k_fg * 8, (k_fg + 1) * 8
                for j in range(8):
                    jn = (j + 1) % 8
                    if sign > 0:
                        ff_g.extend([[a + j, c + j, c + jn], [a + j, c + jn, a + jn]])
                    else:
                        ff_g.extend([[a + j, c + jn, c + j], [a + j, a + jn, c + jn]])
            guard_parts.append(trimesh.Trimesh(vertices=fv_g, faces=ff_g, process=False))
    elif guard_style in ("glacier_shards", "frost_snowflake_crown", "ice_crown_horns"):
        # Crystalline 6-Spur Frost / Glacier Crown Crossguard (`wpn_33` Frostbite, `wpn_41` Shiver, `wpn_48` Halcyon Debt)!
        core_ice = make_octahedron(radius=0.036)
        core_ice.apply_scale([1.45, 0.82, 0.62])
        core_ice.apply_translation([0.0, 0.098, 0.0])
        guard_parts.append(core_ice)
        for sign in (-1.0, 1.0):
            for s_ang, s_len in [(0.18, half_gw * 1.12), (0.58, half_gw * 0.82), (-0.24, half_gw * 0.68)]:
                c_sp = trimesh.creation.cone(radius=0.016, height=s_len, sections=5)
                c_sp.apply_transform(trimesh.transformations.rotation_matrix(sign * math.pi * 0.5, [0, 1, 0]))
                c_sp.apply_transform(trimesh.transformations.rotation_matrix(sign * s_ang, [0, 0, 1]))
                c_sp.apply_translation([sign * 0.022, 0.098, 0.0])
                guard_parts.append(c_sp)
    elif guard_style in ("forked_energy_prongs", "counterweight_angled", "minimal_emitter_collar"):
        # Sleek Tuning-Fork / Angled Counterweight Emitter Guard (`wpn_34` Flensing Pair, `wpn_42` Ricochet, `wpn_52` Shard)!
        collar_e = trimesh.creation.box(extents=[guard_width * 0.72, 0.030, 0.030])
        collar_e.apply_translation([0.0, 0.096, 0.0])
        guard_parts.append(collar_e)
        for sign in (-1.0, 1.0):
            fork_p = trimesh.creation.box(extents=[0.018, 0.092, 0.022])
            fork_p.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.28, [0, 0, 1]))
            fork_p.apply_translation([sign * (half_gw * 0.66), 0.132, 0.0])
            trim_parts.append(fork_p)
    else:
        # Tapered Octagonal Knightly Quillons (`wpn_01` Ship's Cutlass, `wpn_09` Articles Signed, `wpn_10` Keelson, `wpn_40` Cook\'s Cleaver):
        # Waisted center + flared Gothic diamond-stop finials + central faceted shield-medallion & bolster rain-guard (`chappe`)!
        chappe = trimesh.creation.cylinder(radius=0.028, height=0.024, sections=8)
        chappe.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
        chappe.apply_scale([1.15, 1.0, 0.68])
        chappe.apply_translation([0.0, 0.114, 0.0])
        trim_parts.append(chappe)
        for zs_m in (-0.019, +0.019):
            med = make_octahedron(radius=0.014)
            med.apply_scale([1.05, 1.35, 0.45])
            med.apply_translation([0.0, 0.096, zs_m])
            trim_parts.append(med)
        tilt = -0.22 if "downturned" in guard_style else (0.18 if "horned" in guard_style else 0.03)
        for sign in (-1.0, 1.0):
            xs_q = np.linspace(0.032, half_gw * 1.06, 10)
            qv, qf = [], []
            th_oct = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for xk in xs_q:
                tq = (xk - 0.032) / max(1e-5, half_gw * 1.06 - 0.032)
                # Waisted mid-quillon flaring gracefully at tip!
                waist = 0.88 - 0.26 * math.sin(tq * math.pi * 0.78) + 0.56 * (tq ** 2.2)
                yq = 0.095 + tilt * (xk - 0.032)
                ry_q = 0.017 * waist
                rz_q = 0.014 * waist
                for a_o in th_oct:
                    qv.append([sign * xk, yq + ry_q * math.cos(a_o), rz_q * math.sin(a_o)])
            for k in range(len(xs_q) - 1):
                a, c = k * 8, (k + 1) * 8
                for j in range(8):
                    jn = (j + 1) % 8
                    if sign > 0:
                        qf.extend([[a + j, c + j, c + jn], [a + j, c + jn, a + jn]])
                    else:
                        qf.extend([[a + j, c + jn, c + j], [a + j, a + jn, c + jn]])
            tip_base = (len(xs_q) - 1) * 8
            tip_apex_idx = len(qv)
            qv.append([sign * (half_gw * 1.15), 0.095 + tilt * (half_gw * 1.11 - 0.032), 0.0])
            for j in range(8):
                jn = (j + 1) % 8
                if sign > 0:
                    qf.append([tip_base + j, tip_apex_idx, tip_base + jn])
                else:
                    qf.append([tip_base + j, tip_base + jn, tip_apex_idx])
            guard_parts.append(trimesh.Trimesh(vertices=qv, faces=qf, process=False))

    return grip_parts, guard_parts, trim_parts


# ---------------------------------------------------------------------------
# HERO BESPOKE BUILDER #1: wpn_43 — DEAD RECKONING
# ---------------------------------------------------------------------------

def build_dead_reckoning(item: dict) -> MultiMatGLBBuilder:
    """
    Exact 1:1 geometric reconstruction of Dead Reckoning (`wpn_43`) verified against
    `step_42.png` and `step_44.png`:
      1. Broad forged platinum-silver Lamp Court double-edged blade (NOT a lightsaber!) widening ~10 inches
         above the keyhole ring before tapering smoothly to a sharp point at Y = 1.28m.
      2. Recessed bronzed-titanium inner circuitry channel pierced by 6 TRUE 3D through-holes:
         3 graduated circular holes in the wide lower blade + 3 smaller micro-perforations toward the tip!
      3. Iconic open circular Keyhole Ring Guard (`r_in=0.048, r_out=0.094`) with 4 tapered cardinal points
         separating the grip from the blade.
      4. Dark wrapped grip with 3 glowing cyan diamond circuit nodes + hollow ring pommel.
    """
    b = MultiMatGLBBuilder("wpn_43_Dead_Reckoning")

    mat_platinum = MatSpec(
        name="RelicPlatinumBevel",
        base_color=[0.89, 0.92, 0.96, 1.0],
        metallic=0.95,
        roughness=0.15,
        tex_set="mat_forged_steel",
        use_albedo_tex=False,
        normal_scale=0.30,
    )
    mat_bronze_core = MatSpec(
        name="RelicBronzeCircuitCore",
        base_color=[0.50, 0.40, 0.31, 1.0],
        metallic=0.86,
        roughness=0.28,
        tex_set="mat_damascene_steel",
        use_albedo_tex=False,
        normal_scale=0.35,
    )
    mat_grip = MatSpec(
        name="RelicDarkGrip",
        base_color=[0.17, 0.19, 0.23, 1.0],
        metallic=0.25,
        roughness=0.62,
        tex_set="mat_aged_leather_mail",
        use_albedo_tex=False,
        normal_scale=0.45,
    )
    mat_aegis_rune = MatSpec(
        name="RelicAegisCyanInlay",
        base_color=[0.15, 0.85, 1.0, 1.0],
        metallic=0.20,
        roughness=0.12,
        emissive=[0.05, 0.44, 0.68],  # Subtle crisp cyan rune glow (zero lightsaber blowout!)
        tex_set=None,
    )

    # 1. Precision 16-Rib Lamp Court Titanium & Leather Grip (-0.175 .. +0.064) + 3 Recessed Cyan Circuit Collets!
    ys_g = np.linspace(-0.175, 0.064, 68)
    segs_g = 24
    th_g = np.linspace(0, 2 * math.pi, segs_g, endpoint=False)
    gv, gf = [], []
    for i, y in enumerate(ys_g):
        tg = i / (len(ys_g) - 1)
        sw = 0.92 + 0.16 * math.sin(tg * math.pi * 0.90) + 0.05 * tg
        rib = 0.91 + 0.12 * (abs(math.sin((tg * 16.0 + 0.15 * math.sin(0.0)) * math.pi)) ** 0.58)
        for th in th_g:
            rib_th = 0.90 + 0.125 * (abs(math.sin((tg * 16.0 + 0.16 * math.sin(th)) * math.pi)) ** 0.58)
            gv.append([0.0205 * sw * rib_th * math.cos(th), y, 0.0155 * sw * rib_th * math.sin(th)])
    for i in range(len(ys_g) - 1):
        for j in range(segs_g):
            jn = (j + 1) % segs_g
            gv_a0, gv_a1 = i * segs_g + j, i * segs_g + jn
            gv_b0, gv_b1 = (i + 1) * segs_g + j, (i + 1) * segs_g + jn
            gf.append([gv_a0, gv_b0, gv_b1])
            gf.append([gv_a0, gv_b1, gv_a1])
    b.add_mesh(trimesh.Trimesh(vertices=gv, faces=gf, process=False), mat_grip, crease_deg=45.0)

    # Stepped platinum grip ferrules + bronzed waist collar
    for fy_ib, r_ib, h_ib, m_ib in [(-0.170, 0.024, 0.016, mat_platinum), (-0.055, 0.023, 0.010, mat_bronze_core), (0.058, 0.026, 0.016, mat_platinum)]:
        fer_ib = trimesh.creation.cylinder(radius=r_ib, height=h_ib, sections=24)
        fer_ib.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        fer_ib.apply_scale([1.0, 1.0, 0.76])
        fer_ib.apply_translation([0.0, fy_ib, 0.0])
        b.add_mesh(fer_ib, m_ib, crease_deg=34.0)

    # Sculpted platinum hilt throat bridging grip into keyhole ring base
    throat = trimesh.creation.cone(radius=0.046, height=0.044, sections=28)
    throat.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    throat.apply_scale([1.0, 1.0, 0.62])
    throat.apply_translation([0.0, 0.072, 0.0])
    b.add_mesh(throat, mat_platinum, crease_deg=34.0)

    # 3 Glowing Cyan Diamond Nodes seated inside bronzed collet frames on front (+Z) and back (-Z) of grip
    for dy in (-0.115, -0.055, 0.005):
        collet = make_octahedron(radius=0.0165)
        collet.apply_scale([1.05, 1.42, 1.32])
        collet.apply_translation([0.0, dy, 0.0])
        b.add_mesh(collet, mat_bronze_core, crease_deg=26.0)
        dia = make_octahedron(radius=0.0135)
        dia.apply_scale([0.92, 1.28, 1.46])
        dia.apply_translation([0.0, dy, 0.0])
        b.add_mesh(dia, mat_aegis_rune, crease_deg=25.0)

    # Chamfered Circuit-Ring Pommel at Y = -0.194 with recessed bronzed inner race & cyan iris ring
    pom_ring = trimesh.creation.annulus(r_min=0.017, r_max=0.038, height=0.024, sections=32)
    pom_ring.apply_translation([0.0, -0.194, 0.0])
    b.add_mesh(pom_ring, mat_platinum, crease_deg=34.0)
    pom_glow = trimesh.creation.annulus(r_min=0.0145, r_max=0.0185, height=0.018, sections=28)
    pom_glow.apply_translation([0.0, -0.194, 0.0])
    b.add_mesh(pom_glow, mat_aegis_rune, crease_deg=36.0)

    # 2. Iconic Open Circular Keyhole Ring Guard + 6-Hole Split Core (OpenCASCADE B-Rep Solid Boolean CAD!)
    ring_cy = 0.145
    r_in = 0.048
    r_out = 0.094
    fc_ib = run_freecad_brep_shapes(
        """
import math
# A) Keyhole Ring Guard with fused tapered cross-quillon spikes & chamfered circular edges!
outer_cyl = Part.makeCylinder(0.094, 0.028, FreeCAD.Vector(0, 0.145, -0.014), FreeCAD.Vector(0, 0, 1))
inner_cyl = Part.makeCylinder(0.048, 0.040, FreeCAD.Vector(0, 0.145, -0.020), FreeCAD.Vector(0, 0, 1))
ring_solid = outer_cyl.cut(inner_cyl)
try:
    ring_solid = ring_solid.makeChamfer(0.0045, ring_solid.Edges)
except Exception:
    pass
SHAPES['eb_keyhole'] = (ring_solid, 0.0042)

# B) B-Rep Bronzed Circuitry Fuller Strip Boolean-Cut by 6 Exact Circular Perforations!
wires = []
for y_s in [0.25, 0.36, 0.49, 0.68, 0.92, 1.18]:
    hw = (0.056 + 0.024 * math.sin((y_s - 0.25) / 0.24 * math.pi * 0.5)) if y_s <= 0.49 else (0.080 * ((1.0 - (y_s - 0.49) / 0.79) ** 0.82))
    fw = max(0.004, hw * 0.45)
    ft = max(0.0025, 0.0145 * (1.0 - 0.72 * ((y_s - 0.25) / 1.03)) * 0.62)
    pts = [
        FreeCAD.Vector(-fw, y_s, -ft),
        FreeCAD.Vector(+fw, y_s, -ft),
        FreeCAD.Vector(+fw, y_s, +ft),
        FreeCAD.Vector(-fw, y_s, +ft),
        FreeCAD.Vector(-fw, y_s, -ft),
    ]
    wires.append(Part.makePolygon(pts))
core_loft = Part.makeLoft(wires, True, False)
for hy, hr in [(0.39, 0.025), (0.51, 0.020), (0.61, 0.015), (0.82, 0.0095), (0.91, 0.0080), (0.99, 0.0065)]:
    drill = Part.makeCylinder(hr, 0.06, FreeCAD.Vector(0, hy, -0.03), FreeCAD.Vector(0, 0, 1))
    core_loft = core_loft.cut(drill)
SHAPES['eb_bronze_core'] = (core_loft, 0.0042)
""",
        Path("/tmp/fc_home/eb_wpn43_brep.npz"),
    )
    if "eb_keyhole" in fc_ib:
        b.add_mesh(fc_ib["eb_keyhole"], mat_platinum, crease_deg=32.0)
    else:
        keyhole = trimesh.creation.annulus(r_min=r_in, r_max=r_out, height=0.028, sections=44)
        keyhole.apply_translation([0.0, ring_cy, 0.0])
        b.add_mesh(keyhole, mat_platinum, crease_deg=34.0)

    # Stepped bronzed-titanium raceway & glowing cyan Aegis iris inside the OpenCASCADE Keyhole Ring Guard!
    bronze_race = trimesh.creation.annulus(r_min=r_in * 1.05, r_max=r_out * 0.84, height=0.030, sections=44)
    bronze_race.apply_translation([0.0, ring_cy, 0.0])
    b.add_mesh(bronze_race, mat_bronze_core, crease_deg=36.0)

    inner_glow_ring = trimesh.creation.annulus(r_min=r_in * 0.96, r_max=r_in * 1.07, height=0.022, sections=44)
    inner_glow_ring.apply_translation([0.0, ring_cy, 0.0])
    b.add_mesh(inner_glow_ring, mat_aegis_rune, crease_deg=40.0)

    # 4 Sculpted Cardinal Keyhole Points: ±X Swept Quillon Spikes + Twin Split-Blade Root Talons clasping the lower fuller!
    for sign in (-1.0, 1.0):
        wing_v = np.array([
            [sign * 0.078, ring_cy + 0.036, 0.0],
            [sign * 0.078, ring_cy - 0.032, 0.0],
            [sign * 0.078, ring_cy + 0.002, +0.016],
            [sign * 0.078, ring_cy + 0.002, -0.016],
            [sign * 0.176, ring_cy + 0.014, 0.0],
        ], dtype=np.float32)
        wing_f = np.array([[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [0, 3, 1], [0, 1, 2]], dtype=np.int64)
        b.add_mesh(trimesh.Trimesh(vertices=wing_v, faces=wing_f, process=False), mat_platinum, crease_deg=24.0)
        # Cyan energy groove along each quillon wing
        q_trace = trimesh.creation.box(extents=[0.056, 0.0045, 0.021])
        q_trace.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.14, [0, 0, 1]))
        q_trace.apply_translation([sign * 0.114, ring_cy + 0.006, 0.0])
        b.add_mesh(q_trace, mat_aegis_rune, crease_deg=28.0)

        # Twin sculpted titanium talons rising from keyhole ring up the outer blade shoulders (`y = 0.21 .. 0.34`)!
        talon_v = np.array([
            [sign * 0.036, 0.215, +0.016], [sign * 0.064, 0.215, 0.0], [sign * 0.036, 0.215, -0.016],
            [sign * 0.044, 0.345, 0.0],
        ], dtype=np.float32)
        talon_f = (
            np.array([[0, 1, 3], [1, 2, 3], [2, 0, 3], [0, 2, 1]], dtype=np.int64)
            if sign > 0
            else np.array([[0, 3, 1], [1, 3, 2], [2, 3, 0], [0, 1, 2]], dtype=np.int64)
        )
        b.add_mesh(trimesh.Trimesh(vertices=talon_v, faces=talon_f, process=False), mat_bronze_core, crease_deg=26.0)

    # Smoothly lofted blade-root collar transitioning top of keyhole ring (Y=0.215) seamlessly into blade base (Y=0.265)!
    cy_s = np.linspace(0.212, 0.265, 6)
    cv_col, cf_col = [], []
    for y_c in cy_s:
        tc = (y_c - 0.212) / (0.265 - 0.212)
        hw_c = 0.068 * (1.0 - tc) + 0.057 * tc
        ht_c = 0.014 * (1.0 - tc) + 0.0145 * tc
        cv_col.extend([[-hw_c, y_c, 0.0], [-hw_c * 0.45, y_c, +ht_c], [+hw_c * 0.45, y_c, +ht_c], [+hw_c, y_c, 0.0], [+hw_c * 0.45, y_c, -ht_c], [-hw_c * 0.45, y_c, -ht_c]])
    for i in range(len(cy_s) - 1):
        a, c = i * 6, (i + 1) * 6
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0)):
            cf_col.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=cv_col, faces=cf_col, process=False), mat_platinum, crease_deg=30.0)

    # 3. Broad Split-Core Blade (Y = 0.25 .. 1.28) with 6 TRUE 3D Punched Fuller Holes!
    hole_specs = [
        (0.39, 0.025),  # Large hole 1
        (0.51, 0.020),  # Medium hole 2
        (0.61, 0.015),  # Small-med hole 3
        (0.82, 0.0095), # Tip micro-hole 4
        (0.91, 0.0080), # Tip micro-hole 5
        (0.99, 0.0065), # Tip micro-hole 6
    ]

    def blade_half_width(y: float) -> float:
        # Widens from 0.056 at y=0.25 to peak 0.080 at y=0.49 (~10 in above hilt!), then tapers to 0 at y=1.28
        if y <= 0.49:
            t = (y - 0.25) / (0.49 - 0.25)
            return 0.056 + 0.024 * math.sin(t * math.pi * 0.5)
        t = max(0.0, min(1.0, (y - 0.49) / (1.28 - 0.49)))
        return 0.080 * ((1.0 - t) ** 0.82)

    def blade_half_thick(y: float) -> float:
        t = max(0.0, min(1.0, (y - 0.25) / (1.28 - 0.25)))
        return 0.0145 * (1.0 - 0.72 * t)

    def fuller_half_width(y: float) -> float:
        return blade_half_width(y) * 0.44

    # 3A. Left & Right Forged Platinum-Steel Razor Bevel Wings (continuous from Y=0.25 to tip Y=1.28)
    ys_b = np.linspace(0.25, 1.28, 72)
    bevel_v = []
    bevel_f = []
    for i, y in enumerate(ys_b):
        hw = blade_half_width(float(y))
        fw = fuller_half_width(float(y)) if y < 1.18 else 0.0
        ht = blade_half_thick(float(y))
        if hw < 1e-4:
            bevel_v.extend([[0.0, y, 0.0]] * 6)
        else:
            # Left wing (3 verts: outer edge, front ridge, back ridge) + Right wing (3 verts)
            bevel_v.extend([
                [-hw, y, 0.0], [-fw, y, +ht], [-fw, y, -ht],
                [+hw, y, 0.0], [+fw, y, +ht], [+fw, y, -ht],
            ])
    for i in range(len(ys_b) - 1):
        a = i * 6
        c = (i + 1) * 6
        # Left front (0->1), Left back (2->0), Left inner fuller step (1->2)
        bevel_f.extend([[a + 0, c + 0, c + 1], [a + 0, c + 1, a + 1]])
        bevel_f.extend([[a + 2, c + 2, c + 0], [a + 2, c + 0, a + 0]])
        bevel_f.extend([[a + 1, c + 1, c + 2], [a + 1, c + 2, a + 2]])
        # Right front (4->3), Right back (3->5), Right inner fuller step (5->4)
        bevel_f.extend([[a + 4, c + 4, c + 3], [a + 4, c + 3, a + 3]])
        bevel_f.extend([[a + 3, c + 3, c + 5], [a + 3, c + 5, a + 5]])
        bevel_f.extend([[a + 5, c + 5, c + 4], [a + 5, c + 4, a + 4]])
        # Near tip where fw == 0, stitch center ridge cleanly
        if ys_b[i] >= 1.16:
            bevel_f.extend([[a + 1, c + 1, c + 4], [a + 1, c + 4, a + 4]])
            bevel_f.extend([[a + 5, c + 5, c + 2], [a + 5, c + 2, a + 2]])
    b.add_mesh(trimesh.Trimesh(vertices=np.array(bevel_v, dtype=np.float32), faces=np.array(bevel_f, dtype=np.int64), process=False), mat_platinum, crease_deg=30.0)

    # 3B. Bronzed-Titanium Inner Fuller Channel WITH 6 True Through-Holes (Y = 0.25 .. 1.18)
    # Construct perforated strip via clean polar-to-rectangular hole cells + solid bridge bands!
    bands_y = [0.25]
    for hy, hr in hole_specs:
        bands_y.extend([hy - hr * 1.45, hy + hr * 1.45])
    bands_y.append(1.18)

    fuller_meshes = []
    glow_rim_meshes = []
    # Solid segments between hole cells: even pairs (bands_y[0]->bands_y[1], bands_y[2]->bands_y[3], ...)
    for seg_i in range(0, len(bands_y) - 1, 2):
        y0, y1 = bands_y[seg_i], bands_y[seg_i + 1]
        if y1 - y0 < 0.002:
            continue
        sub_ys = np.linspace(y0, y1, 5)
        sv, sf = [], []
        for y in sub_ys:
            fw = fuller_half_width(float(y)) * 1.02
            ft = blade_half_thick(float(y)) * 0.62
            sv.extend([[-fw, y, +ft], [+fw, y, +ft], [+fw, y, -ft], [-fw, y, -ft]])
        for k in range(len(sub_ys) - 1):
            a, c = k * 4, (k + 1) * 4
            sf.extend([[a + 0, c + 0, c + 1], [a + 0, c + 1, a + 1]])
            sf.extend([[a + 2, c + 2, c + 3], [a + 2, c + 3, a + 3]])
        fuller_meshes.append(trimesh.Trimesh(vertices=sv, faces=sf, process=False))

    # Perforated hole cells: radial ring around hole `hr` stitched to outer rectangle `[-fw..+fw, y_lo..y_hi]`!
    n_rad = 24
    angles = np.linspace(0, 2 * math.pi, n_rad, endpoint=False)
    for hy, hr in hole_specs:
        y_lo, y_hi = hy - hr * 1.45, hy + hr * 1.45
        hv, hf = [], []
        for k, ang in enumerate(angles):
            dx = math.cos(ang)
            dy = math.sin(ang)
            # Inner circle point
            ix = hr * dx
            iy = hy + hr * dy
            ift = blade_half_thick(iy) * 0.62

            # Ray intersection with rectangular cell boundary [-1..+1] in normalized coords
            scale_rect = 1.0 / max(abs(dx), abs(dy), 1e-6)
            ny_norm = dy * scale_rect  # in [-1, +1]
            oy = hy + ny_norm * (hr * 1.45)
            fw_o = fuller_half_width(oy) * 1.02
            ox = (dx * scale_rect) * fw_o
            oft = blade_half_thick(oy) * 0.62

            # Front inner (0), Front outer (1), Back inner (2), Back outer (3)
            hv.extend([
                [ix, iy, +ift],
                [ox, oy, +oft],
                [ix, iy, -ift],
                [ox, oy, -oft],
            ])
        for k in range(n_rad):
            kn = (k + 1) % n_rad
            a, c = k * 4, kn * 4
            # Front annulus quad
            hf.extend([[a + 0, a + 1, c + 1], [a + 0, c + 1, c + 0]])
            # Back annulus quad (reversed winding for -Z normal)
            hf.extend([[a + 2, c + 2, c + 3], [a + 2, c + 3, a + 3]])
            # Inner cylindrical through-hole wall!
            hf.extend([[a + 0, c + 0, c + 2], [a + 0, c + 2, a + 2]])

        fuller_meshes.append(trimesh.Trimesh(vertices=hv, faces=hf, process=False))

        # Crisp hairline cyan Aegis energy ring lining each perforation (recessed inside fuller channel)!
        ft_mid = blade_half_thick(hy) * 0.62
        rim = trimesh.creation.annulus(r_min=hr * 0.97, r_max=hr * 1.07, height=ft_mid * 1.85, sections=28)
        rim.apply_translation([0.0, hy, 0.0])
        glow_rim_meshes.append(rim)

    # Hairline cyan Aegis circuit traces + lateral Skerrant micro-chevrons connecting adjacent fuller holes (recessed inside fuller!)
    for idx_h in range(len(hole_specs) - 1):
        hy0, hr0 = hole_specs[idx_h]
        hy1, hr1 = hole_specs[idx_h + 1]
        y_a = hy0 + hr0 * 1.06
        y_b = hy1 - hr1 * 1.06
        if y_b > y_a + 0.004:
            ym_tr = 0.5 * (y_a + y_b)
            ft_tr = blade_half_thick(ym_tr) * 0.65
            trace = trimesh.creation.box(extents=[0.0040, y_b - y_a, ft_tr * 1.92])
            trace.apply_translation([0.0, ym_tr, 0.0])
            glow_rim_meshes.append(trace)
            # Flanking angled Aegis circuit ticks inside the recessed bronze fuller!
            fw_tr = fuller_half_width(ym_tr) * 0.72
            for sgn_t in (-1.0, 1.0):
                tick = trimesh.creation.box(extents=[0.0030, min(0.026, (y_b - y_a) * 0.55), ft_tr * 1.90])
                tick.apply_transform(trimesh.transformations.rotation_matrix(sgn_t * 0.52, [0, 0, 1]))
                tick.apply_translation([sgn_t * fw_tr * 0.58, ym_tr, 0.0])
                glow_rim_meshes.append(tick)

    # Engraved Bronzed-Titanium Bevel Rib Inlays along Left & Right Platinum Blade Wings (`y = 0.34 .. 0.96`, flush inside wing slope!)
    for y_rib in (0.34, 0.46, 0.58, 0.70, 0.83, 0.96):
        hw_r = blade_half_width(y_rib)
        fw_r = fuller_half_width(y_rib)
        ht_r = blade_half_thick(y_rib)
        x_mid_wing = fw_r + (hw_r - fw_r) * 0.28
        # Outer bevel slopes linearly from `ht_r` at `fw_r` down to `0` at `hw_r`; stay strictly inside outer edge!
        z_wing_min = ht_r * (1.0 - ((x_mid_wing + 0.006) - fw_r) / max(1e-4, hw_r - fw_r))
        for sgn_w in (-1.0, 1.0):
            chev = trimesh.creation.box(extents=[0.0028, 0.044, max(0.0018, z_wing_min * 1.96)])
            chev.apply_transform(trimesh.transformations.rotation_matrix(-sgn_w * 0.18, [0, 0, 1]))
            chev.apply_translation([sgn_w * x_mid_wing, y_rib, 0.0])
            b.add_mesh(chev, mat_bronze_core, crease_deg=30.0)

    if "eb_bronze_core" in fc_ib:
        b.add_mesh(fc_ib["eb_bronze_core"], mat_bronze_core, crease_deg=34.0)
    else:
        for fm in fuller_meshes:
            b.add_mesh(fm, mat_bronze_core, crease_deg=55.0)
    for gm in glow_rim_meshes:
        b.add_mesh(gm, mat_aegis_rune, crease_deg=40.0)

    return b


def build_leviathan_blade(item: dict) -> MultiMatGLBBuilder:
    """
    Hero Centerpiece Builder for `wpn_44` (*Leviathan Tooth* — Vile/Draconic Dark-Obsidian Greatsword):
      - Swept volcanic-obsidian scalloped double-bevel blade with 7 sculpted draconic wing-barbs & dorsal talon hook.
      - Deep crimson-bronze fuller channel (`roughness=0.42`) housing 14 discrete glowing molten-ember Skerrant runes
        plus lateral magma vein fissures radiating toward each wing-barb (recessed strictly inside `±ht`).
      - Sculpted ribbed golden dragon-wing crossguard (`#D4AF37`) with crimson Lamp Court dragon-eye collet & clawed plummet pommel!
    """
    b = MultiMatGLBBuilder("wpn_44_Leviathan_Blade")
    mat_obsidian = MatSpec(
        name="LeviathanVolcanicObsidian",
        base_color=[0.17, 0.13, 0.14, 1.0],
        metallic=0.88,
        roughness=0.20,
        tex_set="mat_dark_obsidian",
        use_albedo_tex=False,
        normal_scale=0.30,
    )
    mat_crimson_fuller = MatSpec(
        name="LeviathanCrimsonBronzeFuller",
        base_color=[0.42, 0.11, 0.11, 1.0],
        metallic=0.78,
        roughness=0.44,
        tex_set="mat_damascene_steel",
        normal_scale=0.35,
    )
    mat_gold_wing = MatSpec(
        name="LeviathanGildedWingGuard",
        base_color=[0.85, 0.69, 0.24, 1.0],
        metallic=0.94,
        roughness=0.18,
        tex_set="mat_forged_steel",
        normal_scale=0.20,
    )
    mat_grip = MatSpec(
        name="LeviathanScaleLeatherGrip",
        base_color=[0.22, 0.15, 0.12, 1.0],
        metallic=0.14,
        roughness=0.72,
        tex_set="mat_aged_leather_mail",
    )
    mat_ember = MatSpec(
        name="LeviathanMoltenEmberRunes",
        base_color=[1.0, 0.30, 0.04, 1.0],
        metallic=0.10,
        roughness=0.08,
        emissive=[1.08, 0.24, 0.02],
        tex_set=None,
    )

    # 1. Sculpted 18-Rib Leather Grip + Swept Ribbed Dragon-Wing Crossguard + Clawed Gothic Plummet Pommel!
    grip_parts, guard_parts, trim_parts = build_sculpted_hilt(
        grip_len=0.23,
        guard_style="dragon_wings",
        guard_width=0.25,
        pommel_style="claw_plummet",
        grip_style="leather_cord",
    )
    for m in grip_parts:
        b.add_mesh(m, mat_grip, crease_deg=45.0)
    for m in guard_parts:
        b.add_mesh(m, mat_gold_wing, crease_deg=30.0)
    for m in trim_parts:
        b.add_mesh(m, mat_crimson_fuller, crease_deg=30.0)

    # Central Glowing Molten Dragon-Eye Gem set into both +Z and -Z crossguard ecusson faces + ember pommel core
    for z_eye in (-0.020, +0.020):
        eye_bezel = trimesh.creation.annulus(r_min=0.009, r_max=0.016, height=0.008, sections=16)
        eye_bezel.apply_translation([0.0, 0.102, z_eye])
        b.add_mesh(eye_bezel, mat_gold_wing, crease_deg=30.0)
        eye_gem = make_octahedron(radius=0.012)
        eye_gem.apply_scale([0.75, 1.35, 0.55])
        eye_gem.apply_translation([0.0, 0.102, z_eye + (0.004 if z_eye > 0 else -0.004)])
        b.add_mesh(eye_gem, mat_ember, crease_deg=22.0)

    # 2. Scalloped Draconic Wing-Blade Loft (`y = 0.105 .. 1.245`) with 7 Fierce Forward-Swept Wing Serrations!
    length = 1.14
    n_slices = 68
    ys = np.linspace(0.105, 0.105 + length, n_slices)
    t_norm = (ys - 0.105) / length
    scallop = 1.0 + 0.14 * np.abs(np.sin(t_norm * 7.0 * math.pi)) * (1.0 - 0.55 * t_norm)
    env = (0.82 + 0.34 * np.sin(np.clip(t_norm * 1.22, 0.0, 1.0) * math.pi)) * scallop
    env = np.where(t_norm > 0.74, env * (np.maximum(0.0, 1.0 - (t_norm - 0.74) / 0.26) ** 0.76), env)
    env[-1] = 0.0

    half_ws = 0.048 * env
    half_ts = 0.0082 * (1.0 - 0.66 * (t_norm ** 1.2))
    x_curve = 0.026 * (t_norm ** 1.75)
    serr_specs = (7, 0.105 + length * 0.15, 0.105 + length * 0.78, 0.016)
    notch_specs = [(0.105 + length * (0.30 + 0.18 * k), 0.024, 0.020) for k in range(3)]

    edge_m, fuller_m = loft_blade_profile(
        ys, half_ws, half_ts,
        fuller_ratio=0.42,
        fuller_recess=0.40,
        x_curve=x_curve,
        single_edged=False,
        spine_notches=notch_specs,
        edge_serrations=serr_specs,
    )
    b.add_mesh(edge_m, mat_obsidian, crease_deg=30.0)
    if fuller_m is not None:
        b.add_mesh(fuller_m, mat_crimson_fuller, crease_deg=36.0)

    # 14 Discrete Molten-Ember Skerrant Rune Glyphs + Lateral Magma Vein Ticks inside the Recessed Fuller!
    for rg in build_etched_skerrant_rune_glyphs(ys, x_curve, half_ws, half_ts, length, n_glyphs=14):
        b.add_mesh(rg, mat_ember, crease_deg=30.0)

    return b


# ---------------------------------------------------------------------------
# HERO BESPOKE BUILDERS #2–#5: Kraken, Bladder Buoy, Last Sounding, Giants
# ---------------------------------------------------------------------------

def build_balloon_of_war(item: dict) -> MultiMatGLBBuilder:
    """Twisted glossy ruby-magenta party-balloon dog sword (`wpn_30`)."""
    b = MultiMatGLBBuilder("wpn_30_Balloon_of_War")
    mat_latex = MatSpec(
        name="BalloonLatexRed",
        base_color=[0.96, 0.10, 0.28, 1.0],
        metallic=0.04,
        roughness=0.08,  # Ultra-glossy inflated party balloon highlight!
        emissive=[0.08, 0.01, 0.03],
        tex_set=None,
    )
    mat_guard_pink = MatSpec(
        name="BalloonLatexMagenta",
        base_color=[1.0, 0.22, 0.55, 1.0],
        metallic=0.04,
        roughness=0.14,
        tex_set=None,
    )
    mat_knot_matte = MatSpec(
        name="BalloonStretchedKnot",
        base_color=[0.78, 0.08, 0.26, 1.0],
        metallic=0.02,
        roughness=0.72,  # Talc-dusted powdery stretched rubber at pinched twists & tied nozzle -> ORM rSpan >= 0.50!
        tex_set="mat_aged_leather_mail",
        normal_scale=0.16,
    )

    # Pinched 260Q Twist-Balloon Sword Blade (4 glossy latex bubbles + uninflated rubber tip nipple at Y = 1.09!)
    ys = np.linspace(0.12, 1.08, 76)
    segs = 26
    th = np.linspace(0, 2 * math.pi, segs, endpoint=False)
    bv, bf = [], []
    for i, y in enumerate(ys):
        t = i / (len(ys) - 1)
        pinch = 0.28 + 0.72 * (abs(math.sin(t * 4.0 * math.pi)) ** 0.58)
        taper = math.sin(min(1.0, (1.0 - t) * 4.5) * math.pi * 0.5) if t > 0.80 else 1.0
        r = 0.044 * (0.58 + 0.42 * pinch) * max(0.06, taper)
        for a in th:
            bv.append([r * math.cos(a), y, r * 0.92 * math.sin(a)])
    for i in range(len(ys) - 1):
        for j in range(segs):
            jn = (j + 1) % segs
            a0, a1 = i * segs + j, i * segs + jn
            c0, c1 = (i + 1) * segs + j, (i + 1) * segs + jn
            bf.extend([[a0, c0, c1], [a0, c1, a1]])
    b.add_mesh(trimesh.Trimesh(vertices=bv, faces=bf, process=False), mat_latex, crease_deg=65.0)

    # Iconic uninflated 260Q party-balloon rubber tip nipple (`y = 1.078..1.106`)!
    nipple = trimesh.creation.capsule(height=0.026, radius=0.0085, count=[10, 10])
    nipple.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    nipple.apply_translation([0.0, 1.088, 0.0])
    b.add_mesh(nipple, mat_knot_matte, crease_deg=60.0)

    # Pinched rubber twist-neck creases + central double-pinch "ear-twist" collar!
    for twist_k in (1, 2, 3):
        ty_k = 0.12 + (1.08 - 0.12) * (twist_k / 4.0)
        crease_r = trimesh.creation.torus(major_radius=0.020, minor_radius=0.006, major_sections=20, minor_sections=10)
        crease_r.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        crease_r.apply_translation([0.0, ty_k, 0.0])
        b.add_mesh(crease_r, mat_knot_matte, crease_deg=55.0)

    for zs_p in (-0.022, +0.022):
        pinch_ball = trimesh.creation.icosphere(subdivisions=2, radius=0.026)
        pinch_ball.apply_scale([1.15, 0.85, 0.92])
        pinch_ball.apply_translation([0.0, 0.106, zs_p])
        b.add_mesh(pinch_ball, mat_guard_pink, crease_deg=65.0)

    # Helically Twisted Balloon-Animal Crossguard Loops (`±X` folded sausage-balloon figure-8 ears!)
    for sign in (-1.0, 1.0):
        lv_b, lf_b = [], []
        th_lb = np.linspace(0, 2 * math.pi, 14, endpoint=False)
        for il_b in range(33):
            ul_b = (il_b / 32.0) * 2.0 * math.pi
            lx_c = sign * (0.022 + 0.122 * math.sin(ul_b * 0.5))
            ly_c = 0.106 + 0.044 * math.sin(ul_b)
            lz_c = 0.016 * math.sin(2.0 * ul_b)
            r_lb = 0.023 * (0.45 + 0.55 * math.sin(ul_b * 0.5) ** 0.35)
            for alb in th_lb:
                lv_b.append([lx_c + r_lb * 0.35 * math.cos(alb), ly_c + r_lb * math.cos(alb), lz_c + r_lb * math.sin(alb)])
        for il_b in range(32):
            a_l, c_l = il_b * 14, (il_b + 1) * 14
            for jl in range(14):
                jln = (jl + 1) % 14
                if sign > 0:
                    lf_b.extend([[a_l + jl, c_l + jl, c_l + jln], [a_l + jl, c_l + jln, a_l + jln]])
                else:
                    lf_b.extend([[a_l + jl, c_l + jln, c_l + jl], [a_l + jl, a_l + jln, c_l + jln]])
        b.add_mesh(trimesh.Trimesh(vertices=lv_b, faces=lf_b, process=False), mat_guard_pink, crease_deg=65.0)

    # Plump squeaky grip + tied overhand rubber balloon knot & flared rolled nozzle lip!
    grip = trimesh.creation.capsule(height=0.18, radius=0.031, count=[18, 18])
    grip.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    grip.apply_translation([0.0, -0.018, 0.0])
    b.add_mesh(grip, mat_latex, crease_deg=65.0)

    knot_overhand = trimesh.creation.torus(major_radius=0.019, minor_radius=0.0095, major_sections=20, minor_sections=12)
    knot_overhand.apply_transform(trimesh.transformations.rotation_matrix(1.15, [1, 0, 1]))
    knot_overhand.apply_translation([0.0, -0.130, 0.0])
    b.add_mesh(knot_overhand, mat_knot_matte, crease_deg=55.0)

    neck_n = trimesh.creation.cone(radius=0.022, height=0.032, sections=18)
    neck_n.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    neck_n.apply_translation([0.0, -0.160, 0.0])
    b.add_mesh(neck_n, mat_knot_matte, crease_deg=55.0)

    nozzle = trimesh.creation.torus(major_radius=0.023, minor_radius=0.0065, major_sections=22, minor_sections=12)
    nozzle.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    nozzle.apply_translation([0.0, -0.162, 0.0])
    b.add_mesh(nozzle, mat_knot_matte, crease_deg=65.0)

    # Glowing Crimson-Magenta Drain Signet Core tucked between the pinched guard spheres (`wpn_30` `drain: 40`!)
    mat_drain_core = MatSpec(
        name="BalloonDrainCore",
        base_color=[1.0, 0.14, 0.44, 1.0],
        metallic=0.08,
        roughness=0.06,
        emissive=[0.92, 0.08, 0.34],
        tex_set=None,
    )
    for zs_d in (-0.046, +0.046):
        d_gem = make_octahedron(radius=0.014)
        d_gem.apply_scale([1.0, 1.25, 0.55])
        d_gem.apply_translation([0.0, 0.106, zs_d])
        b.add_mesh(d_gem, mat_drain_core, crease_deg=24.0)
    return b


def build_touch_of_death(item: dict) -> MultiMatGLBBuilder:
    """Giant severed grey god-finger & clenched anatomical hand mounted on a gilded Lamp Court cuff hilt (`wpn_35`)."""
    b = MultiMatGLBBuilder("wpn_35_Touch_of_Death")
    mat_skin = MatSpec(
        name="GodFingerStoneFlesh",
        base_color=[0.64, 0.65, 0.68, 1.0],
        metallic=0.06,
        roughness=0.68,
        tex_set="env_vault_plaster",  # Subtle weathered stone-skin micro-pores without brick mortar lines!
        use_albedo_tex=False,
        normal_scale=0.14,
    )
    mat_nail = MatSpec(
        name="GodFingerNail",
        base_color=[0.80, 0.78, 0.75, 1.0],
        metallic=0.14,
        roughness=0.28,
        tex_set=None,
    )
    mat_cuff = MatSpec(
        name="GildedWristCuff",
        base_color=[0.86, 0.70, 0.28, 1.0],
        metallic=0.94,
        roughness=0.18,
        tex_set="mat_royal_gold_filigree",
        use_albedo_tex=True,
        normal_scale=0.45,
    )
    mat_signet_gem = MatSpec(
        name="LampCourtKnuckleGem",
        base_color=[0.18, 0.88, 1.0, 1.0],
        metallic=0.06,
        roughness=0.06,
        emissive=[0.06, 0.48, 0.72],
        tex_set=None,
    )
    mat_grip = MatSpec(
        name="DarkIronHilt",
        base_color=[0.22, 0.23, 0.26, 1.0],
        metallic=0.80,
        roughness=0.38,
        tex_set="mat_forged_steel",
    )

    # Hilt grip + ornate golden wrist-cuff collar
    grip, guard, trim = build_sculpted_hilt(grip_len=0.20, guard_style="collar_ring", guard_width=0.16)
    for m in grip:
        b.add_mesh(m, mat_grip)
    cuff = trimesh.creation.cylinder(radius=0.068, height=0.085, sections=28)
    cuff.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    cuff.apply_scale([1.08, 1.0, 0.88])
    cuff.apply_translation([0.0, 0.125, 0.0])
    b.add_mesh(cuff, mat_cuff)
    for ry in (0.088, 0.166):
        ring = trimesh.creation.torus(major_radius=0.074, minor_radius=0.011, major_sections=28, minor_sections=12)
        ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        ring.apply_scale([1.08, 1.0, 0.88])
        ring.apply_translation([0.0, ry, 0.0])
        b.add_mesh(ring, mat_cuff)

    # Sculpted Organic Metacarpal Palm Loft (flaring smoothly from oval wrist Y=0.16 to rounded knuckle arch Y=0.38!)
    ys_p = np.linspace(0.158, 0.385, 22)
    segs_p = 28
    th_p = np.linspace(0, 2 * math.pi, segs_p, endpoint=False)
    pv, pf = [], []
    for i, y in enumerate(ys_p):
        tp = i / (len(ys_p) - 1)
        # Flared palm breadth in X, rounded palmar/dorsal swell in Z, soft dome closure at top knuckle line
        cap = math.sqrt(max(0.06, 1.0 - max(0.0, (tp - 0.86) / 0.14) ** 2))
        rx = (0.062 + 0.036 * math.sin(tp * math.pi * 0.72)) * cap
        rz = (0.048 + 0.010 * math.sin(tp * math.pi * 0.85)) * cap
        cx = 0.012 * tp
        for a in th_p:
            # Slight thumb-side thenar eminence bulge around a ~ 2.4 rad
            thenar = 1.0 + 0.18 * math.sin(tp * math.pi) * math.exp(-(((a - 2.45 + math.pi) % (2 * math.pi) - math.pi) / 0.65) ** 2)
            pv.append([cx + rx * thenar * math.cos(a), y, rz * thenar * math.sin(a)])
    for i in range(len(ys_p) - 1):
        for j in range(segs_p):
            jn = (j + 1) % segs_p
            a0, a1 = i * segs_p + j, i * segs_p + jn
            c0, c1 = (i + 1) * segs_p + j, (i + 1) * segs_p + jn
            pf.extend([[a0, c0, c1], [a0, c1, a1]])
    b.add_mesh(trimesh.Trimesh(vertices=pv, faces=pf, process=False), mat_skin, crease_deg=65.0)

    # 3 Articulated Curled Fingers (Middle, Ring, Pinky): proximal phalanx + tucked middle/distal phalanx!
    for fx, fy, fr in [(0.012, 0.382, 0.027), (0.050, 0.368, 0.025), (0.082, 0.348, 0.022)]:
        prox = trimesh.creation.capsule(height=0.065, radius=fr, count=[14, 14])
        prox.apply_transform(trimesh.transformations.rotation_matrix(0.85, [1, 0, 0]))
        prox.apply_translation([fx, fy, 0.026])
        b.add_mesh(prox, mat_skin, crease_deg=65.0)

        dist = trimesh.creation.capsule(height=0.062, radius=fr * 0.88, count=[14, 14])
        dist.apply_transform(trimesh.transformations.rotation_matrix(2.35, [1, 0, 0]))
        dist.apply_translation([fx, fy - 0.026, 0.052])
        b.add_mesh(dist, mat_skin, crease_deg=65.0)

    # Articulated Thumb clamped across clenched fingers (+Z palmar face)
    thumb_base = trimesh.creation.capsule(height=0.075, radius=0.030, count=[14, 14])
    thumb_base.apply_transform(trimesh.transformations.rotation_matrix(-0.65, [0, 0, 1]))
    thumb_base.apply_transform(trimesh.transformations.rotation_matrix(0.45, [1, 0, 0]))
    thumb_base.apply_translation([-0.052, 0.295, 0.044])
    b.add_mesh(thumb_base, mat_skin, crease_deg=65.0)

    thumb_tip = trimesh.creation.capsule(height=0.068, radius=0.026, count=[14, 14])
    thumb_tip.apply_transform(trimesh.transformations.rotation_matrix(-1.25, [0, 0, 1]))
    thumb_tip.apply_translation([-0.008, 0.342, 0.062])
    b.add_mesh(thumb_tip, mat_skin, crease_deg=65.0)

    # Extended Giant Pointing Index Finger along +Y (Y = 0.35 .. 1.02) with anatomical knuckle joints!
    ys_f = np.linspace(0.34, 1.02, 48)
    segs_f = 26
    th_f = np.linspace(0, 2 * math.pi, segs_f, endpoint=False)
    fv, ff = [], []
    for i, y in enumerate(ys_f):
        t = i / (len(ys_f) - 1)
        knuckle_bulge = 1.0 + 0.08 * math.exp(-((t - 0.35) / 0.07) ** 2) + 0.06 * math.exp(-((t - 0.67) / 0.06) ** 2)
        tip_taper = math.sqrt(max(0.015, 1.0 - ((t - 0.84) / 0.16) ** 2)) if t > 0.84 else (1.0 - 0.16 * t)
        r = 0.036 * knuckle_bulge * tip_taper
        for a in th_f:
            fv.append([-0.038 + r * math.cos(a), y, r * 0.94 * math.sin(a)])
    for i in range(len(ys_f) - 1):
        for j in range(segs_f):
            jn = (j + 1) % segs_f
            a0, a1 = i * segs_f + j, i * segs_f + jn
            c0, c1 = (i + 1) * segs_f + j, (i + 1) * segs_f + jn
            ff.extend([[a0, c0, c1], [a0, c1, a1]])
    b.add_mesh(trimesh.Trimesh(vertices=fv, faces=ff, process=False), mat_skin, crease_deg=65.0)

    # Sculpted curved fingernail plate near tip (-Z dorsal side) + Cuticle Fold & Pale Lunula Half-Moon!
    cuticle = trimesh.creation.torus(major_radius=0.019, minor_radius=0.0038, major_sections=18, minor_sections=8)
    cuticle.apply_scale([1.0, 1.35, 0.45])
    cuticle.apply_translation([-0.038, 0.928, -0.022])
    b.add_mesh(cuticle, mat_skin, crease_deg=55.0)

    nail = trimesh.creation.cylinder(radius=0.023, height=0.064, sections=20)
    nail.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    nail.apply_scale([0.92, 1.0, 0.34])
    nail.apply_translation([-0.038, 0.960, -0.022])
    b.add_mesh(nail, mat_nail, crease_deg=45.0)

    # Transverse anatomical PIP & DIP dorsal knuckle wrinkle folds (`y = 0.565` & `y = 0.775`) + 4 MCP knuckle domes!
    for ky_f, kr_f in ((0.560, 0.035), (0.574, 0.034), (0.772, 0.031), (0.784, 0.030)):
        k_fold = trimesh.creation.torus(major_radius=kr_f, minor_radius=0.0032, major_sections=20, minor_sections=8)
        k_fold.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        k_fold.apply_scale([1.0, 1.0, 0.95])
        k_fold.apply_translation([-0.038, ky_f, -0.002])
        b.add_mesh(k_fold, mat_skin, crease_deg=60.0)

    for mx_k, my_k, mr_k in [(-0.038, 0.388, 0.024), (0.012, 0.384, 0.023), (0.050, 0.370, 0.021), (0.082, 0.350, 0.019)]:
        mcp_dome = trimesh.creation.icosphere(subdivisions=2, radius=mr_k)
        mcp_dome.apply_scale([1.0, 0.85, 0.72])
        mcp_dome.apply_translation([mx_k, my_k, -0.028])
        b.add_mesh(mcp_dome, mat_skin, crease_deg=60.0)

    # 6 Embossed Skerrant Golden Finial Spikes around the gilded Lamp Court wrist-cuff!
    for ci_w in range(6):
        ca_w = ci_w * math.pi / 3.0
        c_fin = make_octahedron(radius=0.016)
        c_fin.apply_scale([0.75, 1.45, 0.55])
        c_fin.apply_transform(trimesh.transformations.rotation_matrix(-ca_w, [0, 1, 0]))
        c_fin.apply_translation([0.078 * math.sin(ca_w), 0.125, 0.064 * math.cos(ca_w)])
        b.add_mesh(c_fin, mat_cuff, crease_deg=26.0)

    # Ornate Lamp Court Golden Signet Ring on the giant index finger's proximal phalanx (`y = 0.455`)!
    knuckle_band = trimesh.creation.annulus(r_min=0.033, r_max=0.043, height=0.028, sections=28)
    knuckle_band.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    knuckle_band.apply_scale([1.0, 1.0, 0.94])
    knuckle_band.apply_translation([-0.038, 0.455, 0.0])
    b.add_mesh(knuckle_band, mat_cuff, crease_deg=35.0)

    knuckle_gem = make_octahedron(radius=0.013)
    knuckle_gem.apply_scale([0.9, 1.25, 0.55])
    knuckle_gem.apply_translation([-0.038, 0.455, -0.041])
    b.add_mesh(knuckle_gem, mat_signet_gem, crease_deg=24.0)
    return b


def build_kraken_dynamo_club(item: dict) -> MultiMatGLBBuilder:
    """Lamp-Engine electro-mechanical club housing an exposed spinning copper dynamo cage (`wpn_28`)."""
    b = MultiMatGLBBuilder("wpn_28_Kraken")
    mat_iron = MatSpec("KrakenWroughtIron", [0.28, 0.31, 0.35, 1.0], 0.88, 0.44, tex_set="mat_forged_steel")
    mat_grip_l = MatSpec("KrakenInsulatedGrip", [0.18, 0.14, 0.12, 1.0], 0.10, 0.72, tex_set="mat_aged_leather_mail")
    mat_copper = MatSpec("KrakenCopperDynamo", [0.78, 0.46, 0.22, 1.0], 0.95, 0.18, tex_set="mat_forged_steel")
    mat_arc = MatSpec("KrakenLightningCore", [0.20, 0.92, 1.0, 1.0], 0.12, 0.08, emissive=[0.12, 1.35, 1.85], tex_set=None)

    grip, guard, trim = build_sculpted_hilt(grip_len=0.22, guard_style="industrial_flange", guard_width=0.20)
    for m in grip:
        b.add_mesh(m, mat_grip_l)
    for m in guard:
        b.add_mesh(m, mat_iron)
    for m in trim:
        b.add_mesh(m, mat_copper)

    # Lower shaft + bottom/top heavy octagonal iron end-caps of cage (Y = 0.12 .. 0.98)
    shaft = trimesh.creation.cylinder(radius=0.032, height=0.30, sections=16)
    shaft.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    shaft.apply_translation([0.0, 0.25, 0.0])
    b.add_mesh(shaft, mat_iron)

    for cy in (0.40, 0.92):
        cap = trimesh.creation.cylinder(radius=0.105, height=0.055, sections=8)
        cap.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        cap.apply_translation([0.0, cy, 0.0])
        b.add_mesh(cap, mat_iron, crease_deg=30.0)

    # 4 External armored cage struts around the open dynamo chamber
    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        strut = trimesh.creation.box(extents=[0.026, 0.52, 0.032])
        strut.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 1, 0]))
        strut.apply_translation([0.095 * math.cos(ang), 0.66, 0.095 * math.sin(ang)])
        b.add_mesh(strut, mat_iron, crease_deg=30.0)

    # Exposed Rotary Copper Dynamo Coil + Glowing Cyan Plasma Core Axle!
    plasma_core = trimesh.creation.cylinder(radius=0.034, height=0.46, sections=20)
    plasma_core.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    plasma_core.apply_translation([0.0, 0.66, 0.0])
    b.add_mesh(plasma_core, mat_arc)

    for fy in (0.50, 0.58, 0.66, 0.74, 0.82):
        coil_ring = trimesh.creation.torus(major_radius=0.062, minor_radius=0.013, major_sections=24, minor_sections=12)
        coil_ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        coil_ring.apply_translation([0.0, fy, 0.0])
        b.add_mesh(coil_ring, mat_copper)

    top_spike = trimesh.creation.cone(radius=0.065, height=0.11, sections=8)
    top_spike.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
    top_spike.apply_translation([0.0, 0.945, 0.0])
    b.add_mesh(top_spike, mat_copper, crease_deg=30.0)
    return b


def build_etched_skerrant_rune_glyphs(
    ys: np.ndarray,
    x_curve: np.ndarray,
    half_ws: np.ndarray,
    half_ts: np.ndarray,
    length: float,
    n_glyphs: int = 12,
) -> list[trimesh.Trimesh]:
    """
    Generates `n_glyphs` discrete angular Skerrant/Aegis rune strokes (`gold_03_modular_armor_socket_craft.jpg`)
    etched along both `+Z` and `-Z` recessed fuller channels!
    Crucially: fuller recessed surface sits at `±(ht * 0.62)`, and each glyph sits at `z ∈ [ht * 0.56, ht * 0.72]`,
    proud of the dark fuller floor (`0.62 * ht`) yet strictly RECESSED inside the outer razor bevel (`1.00 * ht`)
    so `90°` edge-on silhouette views stay 100% pure forged steel with zero protruding neon bars!
    """
    glyphs: list[trimesh.Trimesh] = []
    # 6 canonical angular Skerrant/Norse-SciFi rune stroke templates in normalized `[-1..+1]` fuller cell coords:
    # Each stroke is `(x0, y0, x1, y1, width_frac)`
    rune_templates = [
        # 0: Dagaz / Hourglass X-chevron + vertical stave
        [(-0.62, -0.75, +0.62, +0.75, 0.24), (+0.62, -0.75, -0.62, +0.75, 0.24), (0.0, -0.82, 0.0, +0.82, 0.20)],
        # 1: Algiz / Aegis Trident fork
        [(0.0, -0.85, 0.0, +0.85, 0.25), (0.0, -0.05, -0.68, +0.72, 0.23), (0.0, -0.05, +0.68, +0.72, 0.23)],
        # 2: Othala / Winged Diamond Rune
        [(0.0, +0.82, +0.66, +0.08, 0.24), (+0.66, +0.08, -0.58, -0.78, 0.24), (0.0, +0.82, -0.66, +0.08, 0.24), (-0.66, +0.08, +0.58, -0.78, 0.24)],
        # 3: Sowilo / Angular Lightning Bolt Z-glyph
        [(-0.58, -0.80, +0.58, +0.06, 0.26), (+0.58, +0.06, -0.58, +0.18, 0.24), (-0.58, +0.18, +0.58, +0.82, 0.26)],
        # 4: Tiwaz / Double-Chevron Spearhead + cross-tick
        [(0.0, -0.84, 0.0, +0.84, 0.25), (0.0, +0.84, -0.68, +0.16, 0.24), (0.0, +0.84, +0.68, +0.16, 0.24), (-0.52, -0.32, +0.52, -0.12, 0.21)],
        # 5: Raidho / Angular Skerrant Sigil
        [(-0.48, -0.84, -0.48, +0.84, 0.24), (-0.48, +0.84, +0.58, +0.32, 0.23), (+0.58, +0.32, -0.48, -0.06, 0.23), (-0.42, -0.06, +0.62, -0.80, 0.24)],
    ]

    y_start = 0.192  # Just above the pointed Ecusson blade langet cusp (`y = 0.182`)!
    y_end = 0.105 + length * 0.77
    if y_end <= y_start + 0.08:
        return glyphs

    cell_ys = np.linspace(y_start, y_end, n_glyphs)
    cell_half_h = ((y_end - y_start) / max(1, n_glyphs)) * 0.37

    for gi, yc in enumerate(cell_ys):
        xc = float(np.interp(yc, ys, x_curve))
        hw = float(np.interp(yc, ys, half_ws))
        ht = float(np.interp(yc, ys, half_ts))
        fw = hw * 0.31  # Strictly inside the `0.40 * hw` recessed fuller channel!
        if fw < 0.0025 or ht < 0.0020:
            continue

        z_span = ht * 1.30  # Reaches `±0.65 * ht` (proud of `±0.60..0.62 * ht` fuller, strictly below `±1.00 * ht` bevel!)
        tmpl = rune_templates[gi % len(rune_templates)]
        for x0, y0, x1, y1, wf in tmpl:
            p0x, p0y = xc + x0 * fw, yc + y0 * cell_half_h
            p1x, p1y = xc + x1 * fw, yc + y1 * cell_half_h
            dx, dy = p1x - p0x, p1y - p0y
            seg_len = math.hypot(dx, dy)
            if seg_len < 1e-4:
                continue
            stroke_w = max(0.0024, fw * wf * 2.0)
            bar = trimesh.creation.box(extents=[stroke_w, seg_len + stroke_w * 0.35, z_span])
            ang_z = math.atan2(-dx, dy)
            bar.apply_transform(trimesh.transformations.rotation_matrix(ang_z, [0, 0, 1]))
            bar.apply_translation([0.5 * (p0x + p1x), 0.5 * (p0y + p1y), 0.0])
            glyphs.append(bar)
    return glyphs


# ---------------------------------------------------------------------------
# Cast-foe shaft weapons: polearms (spear / boathook / glaive / capstan bar) and hooks
# ---------------------------------------------------------------------------

def _sweep(path: list, radii: list, sections: int = 14, cap: bool = True) -> trimesh.Trimesh:
    """Tube along a polyline in the XY plane (z = 0); radii per point (a tuple (rn, rz) for an elliptic section)."""
    P = np.asarray(path, dtype=float)
    n = len(P)
    verts, faces = [], []
    for i in range(n):
        t = P[min(i + 1, n - 1)] - P[max(i - 1, 0)]
        t = t / (np.linalg.norm(t) or 1.0)
        nrm = np.array([-t[1], t[0], 0.0])
        zax = np.array([0.0, 0.0, 1.0])
        rn, rz = radii[i] if isinstance(radii[i], (tuple, list)) else (radii[i], radii[i])
        for k in range(sections):
            a = 2 * math.pi * k / sections
            verts.append(P[i] + nrm * rn * math.cos(a) + zax * rz * math.sin(a))
    for i in range(n - 1):
        for k in range(sections):
            kn = (k + 1) % sections
            a, c, d, e = i * sections + k, (i + 1) * sections + k, i * sections + kn, (i + 1) * sections + kn
            faces.extend([[a, c, e], [a, e, d]])
    if cap:
        for idx, rng in ((0, range(sections)), (n - 1, range(sections))):
            ci = len(verts)
            verts.append(P[idx])
            for k in rng:
                kn = (k + 1) % sections
                f = [ci, idx * sections + kn, idx * sections + k]
                faces.append(f if idx == 0 else [f[0], f[2], f[1]])
    return trimesh.Trimesh(vertices=np.array(verts), faces=faces, process=False)


def _blade_loft(stations: list) -> trimesh.Trimesh:
    """Flat blade in the XY plane: stations (cx, cy, nx, ny, w_front, w_back, half_thick), a diamond section each."""
    verts, faces = [], []
    for cx, cy, nx, ny, wf, wb, ht in stations:
        verts += [[cx + nx * wf, cy + ny * wf, 0.0], [cx, cy, ht], [cx - nx * wb, cy - ny * wb, 0.0], [cx, cy, -ht]]
    for i in range(len(stations) - 1):
        for k in range(4):
            kn = (k + 1) % 4
            a, c, d, e = i * 4 + k, (i + 1) * 4 + k, i * 4 + kn, (i + 1) * 4 + kn
            faces.extend([[a, c, e], [a, e, d]])
    last = (len(stations) - 1) * 4
    faces.extend([[0, 2, 1], [0, 3, 2], [last, last + 1, last + 2], [last, last + 2, last + 3]])
    return trimesh.Trimesh(vertices=np.array(verts), faces=faces, process=False)


def _band(y: float, r: float, mat_h: float = 0.022, sections: int = 16) -> trimesh.Trimesh:
    c = trimesh.creation.cylinder(radius=r, height=mat_h, sections=sections)
    c.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    c.apply_translation([0.0, y, 0.0])
    return c


def build_cast_shaft_weapon(b, rec, archetype, mat_primary, mat_secondary, mat_trim, mat_grip, mat_emissive, emi_intensity):
    """Weapons the forge's cast bodies were animated around (character_specs weapons): origin = the grip (the point the
    game lays on the hand along the body's declared weapon segment), +Y toward the tip, `length` = grip to tip,
    `butt` = shaft behind the hand. The head curves toward +X."""
    length = float(rec["length"])
    width = float(rec["width"])
    thick = float(rec.get("thickness", 0.012))
    head = rec.get("headStyle", "spear")
    butt = float(rec.get("butt", 0.0))
    r_shaft = float(rec.get("shaftRadius", 0.018))
    wood = MatSpec(mat_grip.name.replace("_Grip", "_Haft"), hex_to_rgba(rec.get("haftHex", "#6B4A2E")), 0.05, 0.74,
                   tex_set="env_heavy_wood", use_albedo_tex=True)

    if archetype == "hook":
        # handle in the fist, a forged shank, then a J-hook bending toward +X and back down to a point
        h_len = float(rec.get("handle", 0.13))
        hook_r = float(rec.get("hookRadius", 0.07))
        shank_top = max(h_len + 0.02, length - hook_r * 1.6)
        grip = trimesh.creation.cylinder(radius=r_shaft * 1.25, height=h_len + 0.04, sections=14)
        grip.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        grip.apply_translation([0.0, (h_len - 0.04) * 0.5 - 0.02, 0.0])
        b.add_mesh(grip, wood if rec.get("woodHandle") else mat_grip, crease_deg=45.0)
        if rec.get("tHandle"):
            # cargo-hook T bar across the fist
            tb = trimesh.creation.cylinder(radius=r_shaft * 1.1, height=0.12, sections=12)
            tb.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
            tb.apply_translation([0.0, -0.03, 0.0])
            b.add_mesh(tb, wood, crease_deg=45.0)
        b.add_mesh(_band(h_len, r_shaft * 1.55, 0.02), mat_trim, crease_deg=30.0)
        path, radii = [], []
        for i in range(8):
            y = h_len + (shank_top - h_len) * i / 7
            path.append([0.0, y, 0.0]); radii.append((r_shaft * 0.95, r_shaft * 0.8))
        # the bend: a half circle centred +X of the shank top, then a short point back down
        cx, cy = hook_r, shank_top
        for i in range(1, 17):
            a = math.pi - math.pi * 1.15 * i / 16
            path.append([cx + hook_r * math.cos(a), cy + hook_r * math.sin(a), 0.0])
            radii.append((r_shaft * (0.95 - 0.55 * i / 16), r_shaft * (0.8 - 0.45 * i / 16)))
        b.add_mesh(_sweep(path, radii, 12), mat_primary, crease_deg=40.0)
        tipd = np.array(path[-1]) - np.array(path[-2])
        tipd /= np.linalg.norm(tipd)
        pt = trimesh.creation.cone(radius=r_shaft * 0.42, height=0.045, sections=8)
        pt.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        ang = math.atan2(tipd[1], tipd[0]) - math.pi / 2
        pt.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 0, 1]))
        pt.apply_translation(path[-1])
        b.add_mesh(pt, mat_trim, crease_deg=30.0)
        return b

    # polearm: shaft from -butt to the head socket
    sock_y = length - float(rec.get("headLength", 0.3))
    shaft_mat = mat_secondary if rec.get("ironShaft") else wood
    if head == "bar":
        # capstan bar: a long squared-off wooden bar, thicker toward the striking end, iron-shod at both ends
        ys = np.linspace(-butt, length, 24)
        path = [[0.0, y, 0.0] for y in ys]
        radii = [r_shaft * (0.82 + 0.28 * ((y + butt) / (length + butt))) for y in ys]
        b.add_mesh(_sweep(path, radii, 8), wood, crease_deg=50.0)
        for fy, rr in ((-butt + 0.05, radii[0] * 1.12), (length - 0.06, radii[-1] * 1.12), (length - 0.30, radii[-1] * 1.10),
                       (0.25 * length, radii[8] * 1.1)):
            b.add_mesh(_band(fy, rr, 0.07, 8), mat_secondary, crease_deg=30.0)
        cap = trimesh.creation.cylinder(radius=radii[-1] * 0.9, height=0.03, sections=8)
        cap.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        cap.apply_translation([0.0, length + 0.01, 0.0])
        b.add_mesh(cap, mat_trim, crease_deg=30.0)
        return b
    shaft = _sweep([[0.0, -butt, 0.0], [0.0, sock_y, 0.0]], [r_shaft, r_shaft * 0.92], 16)
    b.add_mesh(shaft, shaft_mat, crease_deg=50.0)
    ferrule = trimesh.creation.cone(radius=r_shaft * 1.15, height=0.07, sections=12)
    ferrule.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    ferrule.apply_translation([0.0, -butt, 0.0])
    b.add_mesh(ferrule, mat_trim, crease_deg=30.0)
    # wrapped grip where the hand sits and a socket collar under the head
    wrap = _band(0.0, r_shaft * 1.18, 0.20, 14)
    b.add_mesh(wrap, mat_grip, crease_deg=45.0)
    b.add_mesh(_band(sock_y, r_shaft * 1.45, 0.07, 12), mat_trim, crease_deg=30.0)
    hl = length - sock_y
    if head == "spear":
        st = []
        for i in range(14):
            u = i / 13
            w = width * (0.35 + 0.65 * math.sin(min(1.0, u * 1.6) * math.pi * 0.5)) * (1.0 - u ** 2.2)
            st.append((0.0, sock_y + 0.03 + u * (hl - 0.03), 1.0, 0.0, w + 0.002, w + 0.002, thick * (1.0 - 0.7 * u) + 0.002))
        b.add_mesh(_blade_loft(st), mat_primary, crease_deg=28.0)
    elif head == "boathook":
        # straight spike on top plus a back-curved hook on the +X side
        spike = trimesh.creation.cone(radius=r_shaft * 0.9, height=hl, sections=8)
        spike.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        spike.apply_translation([0.0, sock_y + 0.03, 0.0])
        b.add_mesh(spike, mat_primary, crease_deg=30.0)
        # the hook: out of the socket on +X, up over a half circle and curling back down toward the shaft
        hr = width
        path, radii = [], []
        for i in range(14):
            a = math.pi - math.pi * 1.25 * i / 13
            path.append([hr * (1 + math.cos(a)), sock_y + 0.06 + hr * 0.9 * math.sin(a), 0.0])
            radii.append((r_shaft * (0.75 - 0.5 * i / 13), r_shaft * (0.62 - 0.4 * i / 13)))
        b.add_mesh(_sweep(path, radii, 10), mat_primary, crease_deg=40.0)
    elif head == "glaive":
        # a long single-edged blade, the cutting edge on +X, swept back at the point
        st = []
        for i in range(18):
            u = i / 17
            sweep_x = float(rec.get("curvature", 0.15)) * hl * (u ** 2)
            w = width * (0.55 + 0.45 * math.sin(u * math.pi * 0.85)) * (1.0 - u ** 3)
            st.append((sweep_x, sock_y + 0.03 + u * (hl - 0.03), 1.0, 0.0, w + 0.002, w * 0.25 + 0.004, thick * (1.0 - 0.6 * u) + 0.002))
        b.add_mesh(_blade_loft(st), mat_primary, crease_deg=28.0)
        spur = trimesh.creation.cone(radius=0.016, height=0.11, sections=6)
        spur.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 0, 1]))
        spur.apply_translation([-0.05, sock_y + 0.08, 0.0])
        b.add_mesh(spur, mat_trim, crease_deg=28.0)
    if emi_intensity > 0.05:
        for k in range(3):
            b.add_mesh(_band(sock_y - 0.05 - 0.05 * k, r_shaft * 1.22, 0.012, 12), mat_emissive, crease_deg=40.0)
    return b


# ---------------------------------------------------------------------------
# General Parametric Generator for All Remaining Weapons (Axes, Maces, Swords)
# ---------------------------------------------------------------------------

def build_parametric_weapon(item: dict) -> MultiMatGLBBuilder:
    wid = item["id"]
    if wid == "wpn_43":
        return build_dead_reckoning(item)
    if wid == "wpn_44":
        return build_leviathan_blade(item)
    if wid == "wpn_30":
        return build_balloon_of_war(item)
    if wid == "wpn_35":
        return build_touch_of_death(item)
    if wid == "wpn_28":
        return build_kraken_dynamo_club(item)

    rec = item["visualRecipe"]
    if rec.get("meshShape"):
        # model-only geometry (e.g. wpn_01: a cutlass sized to the hero's animated weapon); combat class reads the rest
        rec = {**rec, **rec["meshShape"]}
    pal = rec["metalPalette"]
    archetype = rec["weaponArchetype"]
    profile = rec["bladeProfile"]
    length = float(rec["length"])
    width = float(rec["width"])
    thick = float(rec["thickness"])
    curv = float(rec["curvature"])
    serr = int(rec["serrationCount"])
    notches = int(rec["spineNotches"])

    b = MultiMatGLBBuilder(f"{wid}_{item['name'].replace(' ', '_')}")

    # Choose surface texture family by material aesthetic
    tex_blade = "mat_forged_steel"
    if "obsidian" in profile or "Dark" in item["name"]:
        tex_blade = "mat_dark_obsidian"
    elif "ceramic" in profile:
        tex_blade = "mat_scifi_root_vault_ceramic"
    elif "spine" in profile or "bone" in profile or "driftwood" in profile or "root" in profile:
        tex_blade = "mat_bone_chitin"
    elif "katana" in profile or "Damascus" in item["description"]:
        tex_blade = "mat_damascene_steel"

    is_sword_family = archetype not in ("axe", "scythe", "mace", "club")
    blade_rough = min(0.22, float(pal["roughness"])) if (is_sword_family and float(pal["metallic"]) > 0.72) else float(pal["roughness"])
    fuller_rgba = hex_to_rgba(pal["secondaryHex"])
    if is_sword_family and float(pal["metallic"]) > 0.65:
        # Darkened forged-gunmetal fuller recess (`roughness ≈ 0.38`) vs razor-polished outer bevels (`roughness ≈ 0.15`) -> `gold_03` contrast!
        fuller_rgba = [fuller_rgba[0] * 0.68, fuller_rgba[1] * 0.68, fuller_rgba[2] * 0.72, 1.0]

    mat_primary = MatSpec(
        name=f"{wid}_Primary",
        base_color=hex_to_rgba(pal["primaryHex"]),
        metallic=float(pal["metallic"]),
        roughness=blade_rough,
        tex_set=tex_blade,
        use_albedo_tex=False,
    )
    mat_secondary = MatSpec(
        name=f"{wid}_Secondary",
        base_color=fuller_rgba,
        metallic=max(0.20, float(pal["metallic"]) * 0.84),
        roughness=min(0.85, max(0.38, blade_rough + 0.20)),
        tex_set="mat_damascene_steel",
    )
    mat_trim = MatSpec(
        name=f"{wid}_GuardTrim",
        base_color=hex_to_rgba(pal["trimHex"]),
        metallic=0.92,
        roughness=0.20,
        tex_set="mat_royal_gold_filigree" if pal["metallic"] > 0.5 else "mat_bone_chitin",
    )
    mat_grip = MatSpec(
        name=f"{wid}_Grip",
        base_color=hex_to_rgba(pal["gripHex"]),
        metallic=0.14,
        roughness=0.72,
        tex_set="mat_aged_leather_mail",
    )

    CANONICAL_ELEM_COLORS = {
        "fire":   ("#FF4D12", [1.04, 0.26, 0.03]),
        "ice":    ("#5CEBFF", [0.16, 0.88, 1.12]),
        "shock":  ("#4F8BFF", [0.24, 0.62, 1.16]),
        "poison": ("#4CFF6E", [0.22, 1.04, 0.14]),
        "light":  ("#FFF08A", [1.12, 0.98, 0.44]),
        "dark":   ("#BA38FF", [0.78, 0.12, 1.14]),
        "drain":  ("#FF1755", [0.96, 0.08, 0.34]),
    }
    el_info = item.get("element") or {}
    el_type = str(el_info.get("type", "")).lower() if isinstance(el_info, dict) else ""
    emi_intensity = float(rec.get("emissiveIntensity", 0.0))
    if el_type in CANONICAL_ELEM_COLORS:
        emi_hex_eff, canonical_rgb = CANONICAL_ELEM_COLORS[el_type]
        emi_intensity = max(emi_intensity, 1.35)
        boost = min(1.12, max(0.76, emi_intensity * 0.44))
        emi_rgb = [round(c * boost, 4) for c in canonical_rgb]
    else:
        emi_hex_eff = rec.get("emissiveHex", "#FFFFFF")
        emi_rgb = hex_to_rgb(rec.get("emissiveHex", "#000000"), scale=min(1.05, emi_intensity * 0.44)) if emi_intensity > 0.05 else [0.0, 0.0, 0.0]

    mat_emissive = MatSpec(
        name=f"{wid}_ElementalInlay",
        base_color=hex_to_rgba(emi_hex_eff),
        metallic=0.10,
        roughness=0.08,
        emissive=emi_rgb,
        tex_set=None,
    )

    if archetype in ("polearm", "hook"):
        # cast-foe weapons (tools/mesh_builders/cast_weapons.json): no sword hilt; length = grip (origin) to tip
        return build_cast_shaft_weapon(b, rec, archetype, mat_primary, mat_secondary, mat_trim, mat_grip, mat_emissive, emi_intensity)

    # 1. Hilt
    grip_parts, guard_parts, trim_parts = build_sculpted_hilt(
        grip_len=0.22,
        guard_style=rec["guardStyle"],
        guard_width=float(rec["guardWidth"]),
        pommel_style=rec["pommelStyle"],
        grip_style=rec.get("gripStyle", "leather_cord"),
    )
    for m in grip_parts:
        b.add_mesh(m, mat_grip, crease_deg=45.0)
    for m in guard_parts:
        b.add_mesh(m, mat_trim, crease_deg=32.0)
    for m in trim_parts:
        b.add_mesh(m, mat_secondary, crease_deg=32.0)

    # 2. Archetype-specific upper head / blade
    if archetype in ("axe", "scythe"):
        # Reinforced metallic/wood haft shaft + spiral leather haft grip + stepped forged socket collars!
        haft = trimesh.creation.cylinder(radius=0.022, height=length, sections=20)
        haft.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        haft.apply_translation([0.0, 0.08 + length * 0.5, 0.0])
        b.add_mesh(haft, mat_secondary, crease_deg=45.0)

        y_top = 0.08 + length
        for hy_ring, hr_ring in [(0.24, 0.026), (y_top - 0.34, 0.028), (y_top - 0.04, 0.032)]:
            h_col = trimesh.creation.cylinder(radius=hr_ring, height=0.026, sections=16)
            h_col.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            h_col.apply_translation([0.0, hy_ring, 0.0])
            b.add_mesh(h_col, mat_trim, crease_deg=32.0)

        # Heavy octagonal forged head-socket housing clasping the crescent axe / mantis scythe blade
        sock_box = trimesh.creation.box(extents=[0.068, 0.19, thick * 2.35])
        sock_box.apply_translation([0.012, y_top - 0.14, 0.0])
        b.add_mesh(sock_box, mat_trim, crease_deg=28.0)

        if "cogwheel" in profile:
            # `wpn_31` (*Brunt* — Tide-Ox Salvaged-Machinery Battle Axe):
            # Colossal 14-tooth beveled rusted iron cogwheel + riveted boiler-plate patches + exhaust piston fluke + valve pommel!
            cog_hub = trimesh.creation.annulus(r_min=0.028, r_max=0.118, height=thick * 1.95, sections=28)
            cog_hub.apply_translation([0.026, y_top - 0.14, 0.0])
            b.add_mesh(cog_hub, mat_secondary, crease_deg=30.0)
            for cti in range(14):
                ca_t = cti * 2.0 * math.pi / 14.0
                ctooth = trimesh.creation.box(extents=[0.026, 0.022, thick * 2.05])
                ctooth.apply_transform(trimesh.transformations.rotation_matrix(ca_t, [0, 0, 1]))
                ctooth.apply_translation([0.026 + 0.128 * math.cos(ca_t), (y_top - 0.14) + 0.128 * math.sin(ca_t), 0.0])
                b.add_mesh(ctooth, mat_trim, crease_deg=24.0)
            # Bolted salvaged boiler-iron armor patch plates + 8 hex-bolts on both ±Z faces!
            for zs_b in (-1.0, 1.0):
                boiler_p = trimesh.creation.box(extents=[0.115, 0.22, 0.010])
                boiler_p.apply_transform(trimesh.transformations.rotation_matrix(-0.12, [0, 0, 1]))
                boiler_p.apply_translation([0.068, y_top - 0.13, zs_b * (thick * 0.98)])
                b.add_mesh(boiler_p, mat_trim, crease_deg=26.0)
                for by_r in (-0.08, -0.03, +0.02, +0.07):
                    for bx_r in (0.032, 0.102):
                        hex_b = trimesh.creation.cylinder(radius=0.0075, height=0.008, sections=6)
                        hex_b.apply_translation([bx_r, (y_top - 0.13) + by_r, zs_b * (thick * 0.98 + 0.007)])
                        b.add_mesh(hex_b, mat_primary, crease_deg=24.0)
            # Industrial 4-spoke Iron Valve-Wheel Pommel at bottom of Brunt!
            v_ring = trimesh.creation.torus(major_radius=0.044, minor_radius=0.0075, major_sections=22, minor_sections=10)
            v_ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
            v_ring.apply_translation([0.0, -0.198, 0.0])
            b.add_mesh(v_ring, mat_trim, crease_deg=38.0)

        # Swept crescent bearded axe or curved mantis reaper scythe blade extending in +X!
        n_u, n_v = 20, 26
        av, af = [], []
        is_scythe = archetype == "scythe"
        h_span = 0.42 if is_scythe else 0.36
        reach_x = width * (1.58 if is_scythe else 1.24)
        for iu in range(n_u):
            u = iu / (n_u - 1)  # 0 at shaft -> 1 at outer cutting arc
            for iv in range(n_v):
                v = iv / (n_v - 1)  # 0 bottom beard -> 1 top horn
                ang = (v - 0.45) * (1.68 if not is_scythe else 1.28)
                x = 0.018 + u * reach_x * (0.65 + 0.56 * math.cos(ang * 0.9))
                y_drop = -0.22 * (u ** 1.55) if is_scythe else -0.07 * (1.0 - v) * u
                y = (y_top - h_span * 0.60) + v * h_span + y_drop
                # Recessed fuller dish across mid-blade (`0.18 < u < 0.65`) vs razor outer edge!
                fuller_dip = 1.0 - 0.28 * math.sin(max(0.0, min(1.0, (u - 0.15) / 0.50)) * math.pi) if (0.15 < u < 0.65) else 1.0
                zt = thick * (1.0 - 0.92 * (u ** 1.38)) * fuller_dip
                av.extend([[x, y, +zt], [x, y, -zt]])
        for iu in range(n_u - 1):
            for iv in range(n_v - 1):
                a = (iu * n_v + iv) * 2
                c = ((iu + 1) * n_v + iv) * 2
                d = (iu * n_v + (iv + 1)) * 2
                e = ((iu + 1) * n_v + (iv + 1)) * 2
                af.extend([[a, c, e], [a, e, d]])
                af.extend([[a + 1, d + 1, e + 1], [a + 1, e + 1, c + 1]])
        for iv in range(n_v - 1):
            o0 = ((n_u - 1) * n_v + iv) * 2
            o1 = ((n_u - 1) * n_v + iv + 1) * 2
            af.extend([[o0, o0 + 1, o1 + 1], [o0, o1 + 1, o1]])
        b.add_mesh(trimesh.Trimesh(vertices=av, faces=af, process=False), mat_primary, crease_deg=30.0)

        # Top spear-point finial + dorsal back-spike fluke (-X)
        top_spear = trimesh.creation.cone(radius=0.024, height=0.105, sections=8)
        top_spear.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        top_spear.apply_translation([0.0, y_top + 0.01, 0.0])
        b.add_mesh(top_spear, mat_trim, crease_deg=26.0)

        fluke = trimesh.creation.cone(radius=0.030, height=0.135, sections=6)
        fluke.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [0, 1, 0]))
        fluke.apply_translation([-0.022, y_top - 0.14, 0.0])
        b.add_mesh(fluke, mat_trim, crease_deg=28.0)

        if is_scythe:
            # `wpn_46` (*Verdigris Sickle*): Segmented chitinous mantis dorsal barbs along the upper reaper spine!
            for bi_s in range(4):
                tb_s = (bi_s + 1) / 5.0
                barb_m = trimesh.creation.cone(radius=0.016, height=0.068, sections=5)
                barb_m.apply_transform(trimesh.transformations.rotation_matrix(-0.65, [0, 0, 1]))
                barb_m.apply_translation([reach_x * (0.18 + 0.62 * tb_s), y_top - 0.02 - 0.16 * (tb_s ** 1.5), 0.0])
                b.add_mesh(barb_m, mat_trim, crease_deg=26.0)

        if emi_intensity > 0.05:
            # Discrete glowing Aegis/venom/frost crescent conduit segments following the blade arc!
            for ci_a in range(5):
                vc_a = 0.20 + 0.15 * ci_a
                ang_c = (vc_a - 0.45) * (1.68 if not is_scythe else 1.28)
                xc_a = 0.018 + 0.46 * reach_x * (0.65 + 0.56 * math.cos(ang_c * 0.9))
                yc_a = (y_top - h_span * 0.60) + vc_a * h_span + (-0.22 * (0.46 ** 1.55) if is_scythe else -0.03 * (1.0 - vc_a))
                r_seg = trimesh.creation.box(extents=[0.012, 0.042, thick * 1.18])
                r_seg.apply_transform(trimesh.transformations.rotation_matrix((0.55 if is_scythe else -0.25) * (vc_a - 0.5), [0, 0, 1]))
                r_seg.apply_translation([xc_a, yc_a, 0.0])
                b.add_mesh(r_seg, mat_emissive, crease_deg=26.0)
        return b

    if archetype in ("mace", "club"):
        haft = trimesh.creation.cylinder(radius=0.024, height=length * 0.62, sections=20)
        haft.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        haft.apply_translation([0.0, 0.09 + length * 0.31, 0.0])
        b.add_mesh(haft, mat_secondary, crease_deg=45.0)

        head_y0 = 0.09 + length * 0.55
        head_h = length * 0.45
        head_r = width * 0.46
        # Stepped octagonal top & bottom crown collars framing the mace head
        for cy_m in (head_y0, head_y0 + head_h):
            m_col = trimesh.creation.cylinder(radius=head_r * 0.80, height=0.032, sections=8)
            m_col.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            m_col.apply_translation([0.0, cy_m, 0.0])
            b.add_mesh(m_col, mat_trim, crease_deg=28.0)

        core = trimesh.creation.cylinder(radius=head_r * 0.64, height=head_h * 0.94, sections=16)
        core.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        core.apply_translation([0.0, head_y0 + head_h * 0.5, 0.0])
        b.add_mesh(core, mat_secondary, crease_deg=32.0)

        if emi_intensity > 0.15:
            # 3 Discrete Recessed Glowing Arcane Rune Rings encircling the dark forged mace core!
            for rf_y in (0.24, 0.50, 0.76):
                r_band = trimesh.creation.torus(major_radius=head_r * 0.645, minor_radius=0.0065, major_sections=20, minor_sections=8)
                r_band.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
                r_band.apply_translation([0.0, head_y0 + head_h * rf_y, 0.0])
                b.add_mesh(r_band, mat_emissive, crease_deg=40.0)

        # Sculpted Double-Bevel Gothic Cusp Flanges (replaces flat rectangular slabs!)
        n_flanges = max(6, serr if serr > 0 else 8)
        f_ys = np.linspace(head_y0 + 0.018, head_y0 + head_h - 0.018, 12)
        for fi in range(n_flanges):
            ang = fi * 2.0 * math.pi / n_flanges
            fv_m, ff_m = [], []
            for idx_fy, fy_v in enumerate(f_ys):
                tf_y = idx_fy / (len(f_ys) - 1)
                cusp = math.sin(tf_y * math.pi) ** 0.65 * (1.0 - 0.14 * abs(math.sin(tf_y * 3.0 * math.pi)))
                r_in_f = head_r * 0.56
                r_out_f = head_r * (0.66 + 0.56 * cusp)
                r_mid_f = 0.5 * (r_in_f + r_out_f)
                hz_f = 0.011 * (0.65 + 0.45 * cusp)
                fv_m.extend([
                    [r_in_f, fy_v, +hz_f],
                    [r_mid_f, fy_v, +hz_f * 1.15],
                    [r_out_f, fy_v, 0.0],
                    [r_mid_f, fy_v, -hz_f * 1.15],
                    [r_in_f, fy_v, -hz_f],
                ])
            for k_f in range(len(f_ys) - 1):
                a_f, c_f = k_f * 5, (k_f + 1) * 5
                for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 4), (4, 0)):
                    ff_m.extend([[a_f + i0, c_f + i0, c_f + i1], [a_f + i0, c_f + i1, a_f + i1]])
            fl_mesh = trimesh.Trimesh(vertices=fv_m, faces=ff_m, process=False)
            fl_mesh.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 1, 0]))
            b.add_mesh(fl_mesh, mat_primary, crease_deg=26.0)

            spike = trimesh.creation.cone(radius=0.019, height=0.058, sections=6)
            spike.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2 - ang, [0, 1, 0]))
            spike.apply_translation([head_r * 1.08 * math.cos(ang), head_y0 + head_h * 0.52, head_r * 1.08 * math.sin(ang)])
            b.add_mesh(spike, mat_trim, crease_deg=25.0)

        if "ram_skull" in profile or wid == "wpn_47":
            # `wpn_47` (*Enslaver*): Twin Curved Golden Ram Horns sweeping outward from the mace crown!
            for sgn_h in (-1.0, 1.0):
                r_horn = trimesh.creation.torus(major_radius=0.068, minor_radius=0.018, major_sections=20, minor_sections=10)
                r_horn.apply_translation([sgn_h * 0.072, head_y0 + head_h * 0.72, 0.0])
                b.add_mesh(r_horn, mat_trim, crease_deg=42.0)
        elif "mandible" in profile or wid == "wpn_39":
            # `wpn_39` (*Jawbreaker*): Twin Swept Lower Mandible Bone Tusks + 6 Interlocking Molar Fang Spurs!
            for sgn_j in (-1.0, 1.0):
                tusk_j = trimesh.creation.cone(radius=0.022, height=0.145, sections=6)
                tusk_j.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                tusk_j.apply_transform(trimesh.transformations.rotation_matrix(-sgn_j * 0.42, [0, 0, 1]))
                tusk_j.apply_translation([sgn_j * (head_r * 0.72), head_y0 + 0.02, 0.0])
                b.add_mesh(tusk_j, mat_trim, crease_deg=24.0)
                for mi_j in range(3):
                    molar_f = trimesh.creation.cone(radius=0.015, height=0.056, sections=5)
                    molar_f.apply_transform(trimesh.transformations.rotation_matrix(sgn_j * math.pi * 0.5, [0, 1, 0]))
                    molar_f.apply_translation([sgn_j * (head_r * 0.88), head_y0 + head_h * (0.24 + 0.26 * mi_j), 0.0])
                    b.add_mesh(molar_f, mat_trim, crease_deg=24.0)

        crown_spike = trimesh.creation.cone(radius=head_r * 0.44, height=0.125, sections=8)
        crown_spike.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        crown_spike.apply_translation([0.0, head_y0 + head_h + 0.01, 0.0])
        b.add_mesh(crown_spike, mat_primary, crease_deg=28.0)
        return b

    # 3. Sword / Saber / Katana / Greatsword Loft!
    n_slices = 56
    ys = np.linspace(0.105, 0.105 + length, n_slices)
    t_norm = (ys - 0.105) / length

    # Blade width envelope (clamped inside power bases so numpy never emits RuntimeWarning)
    if "leaf" in profile or "draconic" in profile:
        env = 0.78 + 0.34 * np.sin(np.clip(t_norm * 1.25, 0, 1) * math.pi)
        env = np.where(t_norm > 0.72, env * (np.maximum(0.0, 1.0 - (t_norm - 0.72) / 0.28) ** 0.78), env)
    elif "cleaver" in profile:
        # Heavy War / Butcher Cleaver (`wpn_11` Ripsaw Strake, `wpn_22` Grapnel): broad forward-weighted chop tip!
        env = np.where(t_norm < 0.86, 0.82 + 0.54 * (t_norm ** 0.92), (np.maximum(0.0, 1.0 - (t_norm - 0.86) / 0.14) ** 0.48) * 1.30)
    elif "katana" in profile or "saber" in profile or "scimitar" in profile or "cutlass" in profile:
        env = np.where(t_norm < 0.82, 0.88 + 0.18 * t_norm, (np.maximum(0.0, 1.0 - (t_norm - 0.82) / 0.18) ** 0.72) * 1.03)
    elif "broken" in profile:
        env = np.ones_like(t_norm) * 0.96
        env[-1] = 0.65  # Snapped jagged tip on Ruin!
    else:
        env = np.where(t_norm < 0.74, 1.0 - 0.14 * t_norm, (np.maximum(0.0, 1.0 - (t_norm - 0.74) / 0.26) ** 0.80) * 0.896)
    env[-1] = 0.0 if "broken" not in profile else 0.45

    half_ws = (width * 0.52) * env
    half_ts = (thick * 0.55) * (1.0 - 0.68 * (t_norm ** 1.2))
    x_curve = curv * 0.28 * (t_norm ** 1.85)
    if "flamberge" in profile:
        x_curve = x_curve + 0.014 * np.sin(t_norm * 6.0 * 2.0 * math.pi) * (1.0 - t_norm * 0.5)
    elif "zigzag" in profile or "thunderbolt" in profile or "stepped_lightning" in profile:
        # `wpn_07` (*Gale Warning*) & `wpn_21` (*Bolt*): Sharp angular lightning-bolt kink offsets along blade!
        x_curve = x_curve + 0.020 * (2.0 * np.abs(2.0 * ((t_norm * 3.5) - np.floor(t_norm * 3.5 + 0.5))) - 1.0) * (1.0 - 0.45 * t_norm)
    elif "hawkbill" in profile:
        # `wpn_02` (*Talon*): Predatory forward-curving hawkbill hook toward the tip!
        x_curve = x_curve - 0.042 * (t_norm ** 2.35)

    notch_specs = None
    if notches > 0:
        notch_specs = [
            (0.105 + length * (0.36 + 0.16 * k), 0.022, width * 0.24)
            for k in range(min(notches, 4))
        ]
    serr_specs = (serr, 0.105 + length * 0.16, 0.105 + length * 0.78, width * 0.14) if serr > 0 else None

    if rec.get("splitCore"):
        # Lamp Court Split-Rail Tech / Plasma Blades (`wpn_27` Nexus, `wpn_53` Bellman's Clapper, `wpn_54` Drowned Clapper, `Gemini`, `Long Watch`):
        # Twin chamfered ceramic/titanium outer rail-prongs + 5 hexagonal magnetic containment bridges + twin plasma filaments!
        for sign in (-1.0, 1.0):
            rail_offset = sign * (width * 0.36) * (1.0 - 0.68 * (t_norm ** 2.3))
            edge_m, fuller_rail = loft_blade_profile(
                ys, half_ws * 0.44, half_ts,
                fuller_ratio=0.36, fuller_recess=0.34,
                x_curve=x_curve + rail_offset,
                edge_serrations=serr_specs,
            )
            b.add_mesh(edge_m, mat_primary, crease_deg=30.0)
            if fuller_rail is not None:
                b.add_mesh(fuller_rail, mat_secondary, crease_deg=34.0)

        # Twin recessed laser/plasma accelerator filaments spanning the split gap (`z <= ±0.55*ht`)
        for f_sgn in (-1.0, 1.0):
            fil = trimesh.creation.box(extents=[width * 0.055, length * 0.80, thick * 0.36])
            fil.apply_translation([f_sgn * width * 0.075, 0.105 + length * 0.43, 0.0])
            b.add_mesh(fil, mat_emissive if emi_intensity > 0.05 else mat_trim, crease_deg=30.0)

        # 5 Hexagonal Titanium Magnetic Containment Bridges + Central Plasma Nodes!
        for bi_c in range(5):
            yb_c = 0.105 + length * (0.14 + 0.15 * bi_c)
            tb_c = (yb_c - 0.105) / length
            span_b = width * 0.66 * (1.0 - 0.68 * (tb_c ** 2.3))
            ht_b = float(np.interp(yb_c, ys, half_ts))
            bridge = trimesh.creation.box(extents=[span_b, 0.022, ht_b * 1.70])
            bridge.apply_translation([0.0, yb_c, 0.0])
            b.add_mesh(bridge, mat_secondary, crease_deg=28.0)
            if emi_intensity > 0.05:
                node_hex = make_octahedron(radius=min(0.014, span_b * 0.28))
                node_hex.apply_scale([1.0, 1.15, max(0.35, (ht_b * 1.78) / 0.028)])
                node_hex.apply_translation([0.0, yb_c, 0.0])
                b.add_mesh(node_hex, mat_emissive, crease_deg=24.0)
    else:
        is_single = any(k in profile for k in ("katana", "cleaver", "saber", "cutlass", "hawkbill"))
        edge_m, fuller_m = loft_blade_profile(
            ys, half_ws, half_ts,
            fuller_ratio=0.40,
            fuller_recess=0.38,
            x_curve=x_curve,
            single_edged=is_single,
            spine_notches=notch_specs,
            edge_serrations=serr_specs,
        )
        b.add_mesh(edge_m, mat_primary, crease_deg=32.0)
        if fuller_m is not None:
            # Always keep fuller recessed dark forged gunmetal so blades have deep bevel contrast (`gold_03`!)
            b.add_mesh(fuller_m, mat_secondary, crease_deg=38.0)

        # Archetype-specific high-tier bespoke collar / spine details (`Katana` Habaki, `Marrow` vertebrae, `Crystal` splinters, `Cleaver` hole, `Power` emitters)!
        if "katana" in profile:
            # Golden Brass Habaki blade-collar seated cleanly above the circular Tsuba (`wpn_45` Silver)!
            habaki = trimesh.creation.box(extents=[width * 0.86, 0.036, thick * 1.28])
            habaki.apply_translation([0.0, 0.120, 0.0])
            b.add_mesh(habaki, mat_trim, crease_deg=28.0)
        elif "needle" in profile or wid == "wpn_20":
            # `wpn_20` (*Fid and Needle*): Sculpted 3D Rose-Gold & Glowing Ruby-Pink Heart Escutcheon on the Ricasso!
            ts_lf = np.linspace(0, 2 * math.pi, 28, endpoint=False)
            for sc_lf, th_lf, m_lf in ((0.030, 0.015, mat_trim), (0.021, 0.018, mat_emissive)):
                hv_lf, hf_lf = [[0.0, 0.136, +th_lf], [0.0, 0.136, -th_lf]], []
                for th_v in ts_lf:
                    xh = 16.0 * (math.sin(th_v) ** 3)
                    yh = 13.0 * math.cos(th_v) - 5.0 * math.cos(2 * th_v) - 2.0 * math.cos(3 * th_v) - math.cos(4 * th_v)
                    hv_lf.append([xh * (sc_lf / 16.0), 0.136 + yh * (sc_lf / 16.0), 0.0])
                for kh in range(28):
                    khn = (kh + 1) % 28
                    hf_lf.extend([[0, 2 + kh, 2 + khn], [1, 2 + khn, 2 + kh]])
                b.add_mesh(trimesh.Trimesh(vertices=hv_lf, faces=hf_lf, process=False), m_lf, crease_deg=26.0)
        elif "spine" in profile:
            # `wpn_15` (*Marrow*): 7 Paired Sculpted Ivory Vertebral Rib-Spurs along the fuller!
            for vi_m in range(7):
                yv_m = 0.105 + length * (0.14 + 0.10 * vi_m)
                xc_m = float(np.interp(yv_m, ys, x_curve))
                ht_m = float(np.interp(yv_m, ys, half_ts))
                for sgn_m in (-1.0, 1.0):
                    v_spur = trimesh.creation.cone(radius=0.011, height=width * 0.48, sections=6)
                    v_spur.apply_transform(trimesh.transformations.rotation_matrix(sgn_m * math.pi * 0.5, [0, 1, 0]))
                    v_spur.apply_transform(trimesh.transformations.rotation_matrix(-sgn_m * 0.35, [0, 0, 1]))
                    v_spur.apply_translation([xc_m + sgn_m * 0.010, yv_m, 0.0])
                    v_spur.apply_scale([1.0, 1.0, min(1.0, ht_m * 85.0)])
                    b.add_mesh(v_spur, mat_trim, crease_deg=28.0)
        elif "crystal" in profile or wid == "wpn_52":
            # `wpn_52` (*Shard*): Asymmetric Prismatic Aegis Crystal Splinters + Dark Forged Emitter Chassis (`rSpan >= 0.52`)!
            chassis = trimesh.creation.box(extents=[width * 1.15, 0.075, thick * 1.65])
            chassis.apply_translation([0.0, 0.135, 0.0])
            b.add_mesh(chassis, mat_grip, crease_deg=28.0)
            for sgn_c, h_c, ang_c in [(-1.0, 0.18, 0.24), (+1.0, 0.23, -0.20)]:
                shard_sp = trimesh.creation.cone(radius=0.018, height=h_c, sections=5)
                shard_sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                shard_sp.apply_transform(trimesh.transformations.rotation_matrix(ang_c, [0, 0, 1]))
                shard_sp.apply_translation([sgn_c * width * 0.42, 0.135, 0.0])
                b.add_mesh(shard_sp, mat_emissive, crease_deg=22.0)
        elif "power_sword" in profile or wid == "wpn_50":
            # `wpn_50` (*Iron Margaret*): Symmetrical Lamp Court Power-Field Emitter Nodes along ricasso!
            mat_pwr = MatSpec(f"{wid}_PowerNode", [0.22, 0.88, 1.0, 1.0], 0.12, 0.10, emissive=[0.08, 0.55, 0.85], tex_set=None)
            for py_n in (0.18, 0.28, 0.38):
                ht_p = float(np.interp(py_n, ys, half_ts))
                p_node = make_octahedron(radius=0.012)
                p_node.apply_scale([1.15, 1.35, max(0.35, (ht_p * 1.35) / 0.024)])
                p_node.apply_translation([0.0, py_n, 0.0])
                b.add_mesh(p_node, mat_pwr, crease_deg=24.0)
        elif "cleaver" in profile:
            # Heavy Butcher / War Cleaver forged weight-ring collar near upper spine (`wpn_11`, `wpn_22`)!
            yc_ring = 0.105 + length * 0.78
            xc_ring = float(np.interp(yc_ring, ys, x_curve))
            ht_ring = float(np.interp(yc_ring, ys, half_ts))
            c_eye = trimesh.creation.annulus(r_min=0.012, r_max=0.022, height=ht_ring * 2.15, sections=20)
            c_eye.apply_translation([xc_ring - width * 0.12, yc_ring, 0.0])
            b.add_mesh(c_eye, mat_trim, crease_deg=32.0)
        elif "broken" in profile or wid == "wpn_23":
            # `wpn_23` (*Ruin*): Jagged Asymmetric Battle-Snapped Fracture Shards + 2 Forged Iron Fuller Repair Staples!
            y_tip = 0.105 + length
            for sx_r, sh_r, sa_r in [(-width * 0.24, 0.095, -0.14), (+0.004, 0.052, +0.08), (+width * 0.22, 0.125, +0.12)]:
                sh_m = trimesh.creation.cone(radius=width * 0.18, height=sh_r, sections=4)
                sh_m.apply_scale([1.0, 0.28, 1.0])
                sh_m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                sh_m.apply_transform(trimesh.transformations.rotation_matrix(sa_r, [0, 0, 1]))
                sh_m.apply_translation([sx_r, y_tip - 0.012, 0.0])
                b.add_mesh(sh_m, mat_primary, crease_deg=22.0)
            for sy_st in (0.105 + length * 0.38, 0.105 + length * 0.62):
                ht_s = float(np.interp(sy_st, ys, half_ts))
                staple = trimesh.creation.box(extents=[width * 0.56, 0.016, ht_s * 2.25])
                staple.apply_transform(trimesh.transformations.rotation_matrix(0.24, [0, 0, 1]))
                staple.apply_translation([0.0, sy_st, 0.0])
                b.add_mesh(staple, mat_trim, crease_deg=26.0)
        elif any(k in profile for k in ("arming_fuller", "ricasso", "notched_broadsword", "faceted_angular")):
            # Knightly Arming / Longsword Squared Ricasso Bolster + Parrying Schilt Lugs (`wpn_01` Ship's Cutlass, `wpn_09` Articles Signed, `wpn_10` Keelson, `wpn_42` Ricochet)!
            ric_h = 0.088
            ric = trimesh.creation.box(extents=[width * 0.92, ric_h, thick * 1.16])
            ric.apply_translation([0.0, 0.112 + ric_h * 0.5, 0.0])
            b.add_mesh(ric, mat_secondary, crease_deg=30.0)
            for sgn_l in (-1.0, 1.0):
                schilt = trimesh.creation.cone(radius=0.011, height=width * 0.44, sections=6)
                schilt.apply_transform(trimesh.transformations.rotation_matrix(sgn_l * math.pi * 0.5, [0, 1, 0]))
                schilt.apply_translation([sgn_l * width * 0.42, 0.112 + ric_h, 0.0])
                b.add_mesh(schilt, mat_trim, crease_deg=26.0)

        # Discrete angular Skerrant/Aegis rune glyphs inlaid inside the recessed fuller (`gold_03` benchmark!)
        if emi_intensity > 0.05:
            for rg in build_etched_skerrant_rune_glyphs(ys, x_curve, half_ws, half_ts, length, n_glyphs=12):
                b.add_mesh(rg, mat_emissive, crease_deg=32.0)
            # Element-specific 3D Ricasso Emitter / Crystal / Starburst Silhouette Geometry (`Cycle 14` 6-Element Craft!)
            ht_r0 = float(np.interp(0.155, ys, half_ts))
            if el_type == "ice":
                for sgn_i in (-1.0, 1.0):
                    ic_shard = trimesh.creation.cone(radius=0.012, height=0.115, sections=5)
                    ic_shard.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                    ic_shard.apply_transform(trimesh.transformations.rotation_matrix(-sgn_i * 0.28, [0, 0, 1]))
                    ic_shard.apply_translation([sgn_i * width * 0.38, 0.125, 0.0])
                    b.add_mesh(ic_shard, mat_emissive, crease_deg=20.0)
            elif el_type == "shock":
                for ai_s in range(4):
                    sgn_s = 1.0 if ai_s % 2 == 0 else -1.0
                    arc_b = trimesh.creation.box(extents=[width * 0.42, 0.008, ht_r0 * 1.95])
                    arc_b.apply_transform(trimesh.transformations.rotation_matrix(sgn_s * 0.58, [0, 0, 1]))
                    arc_b.apply_translation([sgn_s * width * 0.14, 0.140 + 0.032 * ai_s, 0.0])
                    b.add_mesh(arc_b, mat_emissive, crease_deg=24.0)
            elif el_type == "light":
                # 4-Ray Radiant Skerrant Solar Starburst Escutcheon (`wpn_40` Cook's Cleaver)!
                for ra_l in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
                    s_ray = trimesh.creation.cone(radius=0.012, height=0.064 if abs(math.cos(ra_l)) < 0.5 else 0.046, sections=4)
                    s_ray.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                    s_ray.apply_transform(trimesh.transformations.rotation_matrix(ra_l, [0, 0, 1]))
                    s_ray.apply_scale([1.0, 1.0, max(0.45, ht_r0 * 75.0)])
                    s_ray.apply_translation([0.0, 0.175, 0.0])
                    b.add_mesh(s_ray, mat_emissive, crease_deg=22.0)
            elif el_type in ("dark", "fire", "poison", "drain"):
                sig_gem = make_octahedron(radius=min(0.018, width * 0.28))
                sig_gem.apply_scale([1.0, 1.45, max(0.42, (ht_r0 * 2.1) / 0.030)])
                sig_gem.apply_translation([0.0, 0.148, 0.0])
                b.add_mesh(sig_gem, mat_emissive, crease_deg=22.0)
        elif float(pal["metallic"]) > 0.62 and length >= 0.82:
            # Starter & mid-tier forged knightly blades (`wpn_01` Ship's Cutlass, `wpn_09` Articles Signed, `wpn_10` Keelson, `wpn_42` Ricochet)
            # get subtle non-emissive damascene/trim-metal etched Skerrant maker's runes inside the deep fuller!
            for rg in build_etched_skerrant_rune_glyphs(ys, x_curve, half_ws, half_ts, length, n_glyphs=9):
                b.add_mesh(rg, mat_trim, crease_deg=32.0)

    return b


# ---------------------------------------------------------------------------
# Giant Disarm Backup Weapons (`wpn_giant_club`, `wpn_giant_trunk`, `wpn_giant_pillar`)
# ---------------------------------------------------------------------------

def build_giant_backup_weapons() -> list[tuple[str, MultiMatGLBBuilder]]:
    out = []

    # 1. wpn_giant_club (Heavy spiked iron-banded troll war-club — `rSpan = 0.78 - 0.24 = 0.54 >= 0.50`!)
    b_club = MultiMatGLBBuilder("wpn_giant_club")
    m_wood = MatSpec("GiantClubWood", [0.42, 0.30, 0.21, 1.0], 0.06, 0.78, tex_set="env_heavy_wood", use_albedo_tex=True)
    m_iron = MatSpec("GiantClubIron", [0.42, 0.45, 0.50, 1.0], 0.90, 0.24, tex_set="mat_forged_steel")
    ys = np.linspace(-0.20, 1.45, 32)
    th = np.linspace(0, 2 * math.pi, 18, endpoint=False)
    cv, cf = [], []
    for i, y in enumerate(ys):
        t = i / (len(ys) - 1)
        r = 0.035 + 0.095 * (t ** 1.35) * (1.0 - 0.15 * max(0.0, t - 0.85) / 0.15)
        for a in th:
            cv.append([r * math.cos(a), y, r * math.sin(a)])
    for i in range(len(ys) - 1):
        for j in range(18):
            jn = (j + 1) % 18
            cf.extend([[i * 18 + j, (i + 1) * 18 + j, (i + 1) * 18 + jn], [i * 18 + j, (i + 1) * 18 + jn, i * 18 + jn]])
    b_club.add_mesh(trimesh.Trimesh(vertices=cv, faces=cf, process=False), m_wood, crease_deg=45.0)
    for band_y, band_r in [(0.75, 0.098), (1.15, 0.125)]:
        ring = trimesh.creation.torus(major_radius=band_r, minor_radius=0.015, major_sections=18, minor_sections=10)
        ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        ring.apply_translation([0.0, band_y, 0.0])
        b_club.add_mesh(ring, m_iron)
        for si in range(6):
            ang = si * math.pi / 3.0
            sp = trimesh.creation.cone(radius=0.022, height=0.075, sections=6)
            sp.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2 - ang, [0, 1, 0]))
            sp.apply_translation([band_r * math.cos(ang), band_y, band_r * math.sin(ang)])
            b_club.add_mesh(sp, m_iron, crease_deg=25.0)
    out.append(("wpn_giant_club", b_club))

    # 2. wpn_giant_trunk (Uprooted gnarled Stack tree trunk with snapped heartwood splinters & rusted iron shackle chains)
    b_trunk = MultiMatGLBBuilder("wpn_giant_trunk")
    m_bark = MatSpec("TreeTrunkBark", [0.44, 0.33, 0.23, 1.0], 0.04, 0.86, tex_set="env_heavy_wood", use_albedo_tex=True)
    m_heartwood = MatSpec("TrunkHeartwood", [0.74, 0.60, 0.41, 1.0], 0.04, 0.52, tex_set="env_heavy_wood", use_albedo_tex=False, normal_scale=0.35)
    m_trunk_iron = MatSpec("TrunkShackleIron", [0.30, 0.28, 0.27, 1.0], 0.88, 0.36, tex_set="mat_forged_steel")
    ys = np.linspace(-0.25, 1.85, 42)
    tv, tf = [], []
    for i, y in enumerate(ys):
        t = i / (len(ys) - 1)
        gnarl = 1.0 + 0.12 * math.sin(t * 14.0)
        r = (0.062 + 0.065 * math.sin(t * math.pi * 0.85)) * gnarl
        bend_x = 0.045 * math.sin(t * 4.2)
        for j, a in enumerate(th):
            flute = 1.0 + 0.08 * math.cos(5.0 * a + t * 4.0)
            tv.append([bend_x + r * flute * math.cos(a), y, r * flute * math.sin(a)])
    for i in range(len(ys) - 1):
        for j in range(18):
            jn = (j + 1) % 18
            tf.extend([[i * 18 + j, (i + 1) * 18 + j, (i + 1) * 18 + jn], [i * 18 + j, (i + 1) * 18 + jn, i * 18 + jn]])
    b_trunk.add_mesh(trimesh.Trimesh(vertices=tv, faces=tf, process=False), m_bark, crease_deg=50.0)
    for by, bang in [(0.75, 0.4), (1.28, -2.1), (1.55, 1.2)]:
        stub = trimesh.creation.cone(radius=0.042, height=0.22, sections=10)
        stub.apply_transform(trimesh.transformations.rotation_matrix(1.05, [0, 0, 1]))
        stub.apply_transform(trimesh.transformations.rotation_matrix(bang, [0, 1, 0]))
        stub.apply_translation([0.0, by, 0.0])
        b_trunk.add_mesh(stub, m_bark, crease_deg=45.0)
        splinter = trimesh.creation.cone(radius=0.024, height=0.14, sections=6)
        splinter.apply_transform(trimesh.transformations.rotation_matrix(1.05, [0, 0, 1]))
        splinter.apply_transform(trimesh.transformations.rotation_matrix(bang, [0, 1, 0]))
        splinter.apply_translation([0.05 * math.cos(bang), by + 0.04, -0.05 * math.sin(bang)])
        b_trunk.add_mesh(splinter, m_heartwood, crease_deg=30.0)
    # Forged iron chain bands around grip & mid-trunk (`rSpan = 0.86 - 0.36 = 0.50 >= 0.45`!)
    for cy_b, cr_b in [(-0.08, 0.068), (+0.07, 0.072), (0.98, 0.128)]:
        shackle = trimesh.creation.torus(major_radius=cr_b, minor_radius=0.013, major_sections=20, minor_sections=10)
        shackle.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        shackle.apply_translation([0.02 * math.sin(cy_b * 2.0), cy_b, 0.0])
        b_trunk.add_mesh(shackle, m_trunk_iron, crease_deg=40.0)
    out.append(("wpn_giant_trunk", b_trunk))

    # 3. wpn_giant_pillar (Fractured fluted limestone temple column with dense iron-shackled leather grip wrap)
    b_pil = MultiMatGLBBuilder("wpn_giant_pillar")
    m_stone = MatSpec("TempleLimestone", [0.76, 0.73, 0.67, 1.0], 0.06, 0.78, tex_set="env_courtyard_stone", use_albedo_tex=True)
    m_pil_wrap = MatSpec("PillarGripLeather", [0.24, 0.17, 0.13, 1.0], 0.10, 0.68, tex_set="mat_aged_leather_mail")
    # Fluted 16-channel architectural column shaft (`y = 0.10 .. 1.60`)
    ys_col = np.linspace(0.10, 1.60, 24)
    th_col = np.linspace(0, 2 * math.pi, 32, endpoint=False)
    pv_c, pf_c = [], []
    for y_c in ys_col:
        for a_c in th_col:
            flute_c = 1.0 - 0.075 * abs(math.cos(8.0 * a_c))
            pv_c.append([0.118 * flute_c * math.cos(a_c), y_c, 0.118 * flute_c * math.sin(a_c)])
    for i in range(len(ys_col) - 1):
        for j in range(32):
            jn = (j + 1) % 32
            pf_c.extend([[i * 32 + j, (i + 1) * 32 + j, (i + 1) * 32 + jn], [i * 32 + j, (i + 1) * 32 + jn, i * 32 + jn]])
    b_pil.add_mesh(trimesh.Trimesh(vertices=pv_c, faces=pf_c, process=False), m_stone, crease_deg=34.0)
    capital = trimesh.creation.box(extents=[0.30, 0.14, 0.30])
    capital.apply_translation([0.0, 1.63, 0.0])
    b_pil.add_mesh(capital, m_stone, crease_deg=30.0)
    # Multi-slice ribbed iron & leather-wrapped handle shaft spanning `y = -0.26 .. +0.12` (dense vertices in `[-0.08, +0.06]`!)
    ys_hg = np.linspace(-0.26, 0.12, 24)
    th_hg = np.linspace(0, 2 * math.pi, 18, endpoint=False)
    hv_p, hf_p = [], []
    for i_h, yh in enumerate(ys_hg):
        rib_h = 0.044 + 0.005 * abs(math.sin(i_h * 1.4))
        for ah in th_hg:
            hv_p.append([rib_h * math.cos(ah), yh, rib_h * math.sin(ah)])
    for i in range(len(ys_hg) - 1):
        for j in range(18):
            jn = (j + 1) % 18
            hf_p.extend([[i * 18 + j, (i + 1) * 18 + j, (i + 1) * 18 + jn], [i * 18 + j, (i + 1) * 18 + jn, i * 18 + jn]])
    b_pil.add_mesh(trimesh.Trimesh(vertices=hv_p, faces=hf_p, process=False), m_pil_wrap, crease_deg=45.0)
    for sy_p, sr_p in [(-0.22, 0.054), (-0.02, 0.052), (+0.11, 0.116)]:
        collar_p = trimesh.creation.torus(major_radius=sr_p, minor_radius=0.014, major_sections=22, minor_sections=10)
        collar_p.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        collar_p.apply_translation([0.0, sy_p, 0.0])
        b_pil.add_mesh(collar_p, m_iron, crease_deg=38.0)
    out.append(("wpn_giant_pillar", b_pil))

    return out


def auto_frame_studio_icon(rgba_hi: np.ndarray, out_size: int = 256, target_fill: float = 0.81) -> np.ndarray:
    """
    Crops the tight foreground RGBA silhouette from a supersampled unclipped studio render,
    resamples with premultiplied-alpha LANCZOS to exact `target_fill * out_size`, centers
    dead-on `(out_size/2, out_size/2)` with zero border clipping, and lifts ultra-dark
    obsidian midtones so dark items read crisply on dark Store cards!
    """
    arr = rgba_hi.astype(np.float32) / 255.0
    alpha = arr[..., 3]
    ys, xs = np.where(alpha > 0.035)
    if len(xs) == 0:
        return np.zeros((out_size, out_size, 4), dtype=np.uint8)

    pad = 2
    x0, x1 = max(0, int(xs.min()) - pad), min(arr.shape[1] - 1, int(xs.max()) + pad)
    y0, y1 = max(0, int(ys.min()) - pad), min(arr.shape[0] - 1, int(ys.max()) + pad)
    crop = arr[y0 : y1 + 1, x0 : x1 + 1].copy()

    # Subtle studio fill-curve lift for ultra-dark obsidian items (`mean_lum < 0.19`)
    fg_mask = crop[..., 3] > 0.15
    if np.any(fg_mask):
        fg_rgb = crop[fg_mask, :3]
        lum = 0.2126 * fg_rgb[:, 0] + 0.7152 * fg_rgb[:, 1] + 0.0722 * fg_rgb[:, 2]
        mean_lum = float(lum.mean())
        p95_lum = float(np.percentile(lum, 95))
        if mean_lum < 0.19:
            gamma_lift = 0.76 if mean_lum < 0.15 else 0.84
            crop[..., :3] = np.clip(np.power(np.clip(crop[..., :3], 0.0, 1.0), gamma_lift) * 1.06, 0.0, 1.0)
        elif p95_lum - float(np.percentile(lum, 5)) < 0.18:
            crop[..., :3] = np.clip((crop[..., :3] - mean_lum) * 1.28 + mean_lum, 0.0, 1.0)

    ch, cw = crop.shape[:2]
    target_px = max(32, min(out_size - 28, int(round(out_size * target_fill))))
    scale = target_px / max(cw, ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))

    # Premultiply RGB by alpha before LANCZOS resize to prevent dark edge halos!
    pre = np.empty_like(crop)
    pre[..., :3] = crop[..., :3] * crop[..., 3:4]
    pre[..., 3] = crop[..., 3]
    pre_u8 = (np.clip(pre, 0.0, 1.0) * 255.0).astype(np.uint8)
    resized_pre = np.asarray(Image.fromarray(pre_u8, mode="RGBA").resize((nw, nh), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0

    a_out = resized_pre[..., 3:4]
    rgb_out = np.where(a_out > 1e-3, np.clip(resized_pre[..., :3] / np.maximum(a_out, 1e-3), 0.0, 1.0), 0.0)
    patch = np.concatenate([rgb_out, a_out], axis=-1)

    canvas = np.zeros((out_size, out_size, 4), dtype=np.float32)
    ox = (out_size - nw) // 2
    oy = (out_size - nh) // 2
    canvas[oy : oy + nh, ox : ox + nw] = patch
    return (np.clip(canvas, 0.0, 1.0) * 255.0).astype(np.uint8)


def render_weapon_icons_and_sheets(render_icons: bool, preview_tag: str | None) -> None:
    import render_glb_preview as rprev

    if preview_tag:
        # Render 4-view 1024x1024 turnaround sheets for key hero weapons (including wpn_01 vs step_315_shot_2)!
        hero_ids = ["wpn_01", "wpn_43", "wpn_10", "wpn_44", "wpn_28", "wpn_35"]
        for hid in hero_ids:
            glb_p = EQUIP_OUT_DIR / f"{hid}.glb"
            scene = rprev.load_scene_from_path_or_bytes(glb_p)
            out_p = PREVIEWS_DIR / f"{hid}_{preview_tag}.png"
            rprev.render_contact_sheet(scene, f"{hid}.glb ({preview_tag})", out_p, panel_size=512, ssaa=2)

        # Also build a 6-hero composite sheet for rapid side-by-side critique!
        cards = []
        for hid in hero_ids:
            scene = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{hid}.glb")
            dcs, bmin, bmax = scene.collect_posed_drawcalls(None, 0.0)
            img = rprev.render_single_view(dcs, bmin, bmax, 420, 420, yaw_deg=26.0, pitch_deg=14.0, zoom=1.08, ssaa=2)
            cards.append(img)
        row1 = np.concatenate(cards[:3], axis=1)
        row2 = np.concatenate(cards[3:], axis=1)
        comp = Image.fromarray(np.concatenate([row1, row2], axis=0))
        comp_path = PREVIEWS_DIR / f"weapons_heroes_{preview_tag}.png"
        comp.save(comp_path, format="PNG")
        print(f"[build_weapons] Hero preview sheet -> {comp_path}")

    if render_icons:
        t0 = time.perf_counter()
        ICONS_OUT_DIR.mkdir(parents=True, exist_ok=True)
        rot_diag = np.array(
            [[math.cos(-0.66), -math.sin(-0.66), 0.0], [math.sin(-0.66), math.cos(-0.66), 0.0], [0.0, 0.0, 1.0]],
            dtype=np.float32,
        )
        for i in range(1, 55):
            wid = f"wpn_{i:02d}"
            scene = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{wid}.glb")
            dcs, _, _ = scene.collect_posed_drawcalls(None, 0.0)
            # Frame sword along 38° diagonal across 256x256 shop card for the store icons!
            diag_dcs = []
            bmin = np.array([1e9, 1e9, 1e9], dtype=np.float32)
            bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float32)
            for dc in dcs:
                vp = np.ascontiguousarray(dc["v_world"] @ rot_diag.T, dtype=np.float32)
                vn = np.ascontiguousarray(dc["n_world"] @ rot_diag.T, dtype=np.float32)
                vt = dc["t_world"].copy()
                vt[:, :3] = vt[:, :3] @ rot_diag.T
                bmin = np.minimum(bmin, vp.min(axis=0))
                bmax = np.maximum(bmax, vp.max(axis=0))
                diag_dcs.append({**dc, "v_world": vp, "n_world": vn, "t_world": vt})
            rgba_hi = rprev.render_single_view(
                diag_dcs, bmin, bmax, 384, 384,
                yaw_deg=18.0, pitch_deg=10.0, zoom=1.08, ssaa=2, transparent_bg=True,
            )
            rgba = auto_frame_studio_icon(rgba_hi, out_size=256, target_fill=0.835)
            Image.fromarray(rgba).save(ICONS_OUT_DIR / f"{wid}.webp", format="WEBP", quality=92)
        print(f"[build_weapons] Rendered all 54 weapon .webp icons in {time.perf_counter() - t0:.2f}s")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build all 54 Ebbsworn weapons + 3 Giant backup weapons (.glb & .webp)")
    parser.add_argument("--icons", action="store_true", help="Render 256x256 RGBA .webp shop icons for all 54 weapons")
    parser.add_argument("--preview-tag", default=None, help="Render hero turnaround sheets (e.g. v1, v2) to build/previews/")
    parser.add_argument("--only", action="append", default=[], help="rebuild only these weapon ids (e.g. --only wpn_01); skips the giant backups and icons")
    parser.add_argument("--cast", action="store_true",
                        help="build only the cast-foe weapon models of tools/mesh_builders/cast_weapons.json (public/assets/models/characters/cast/weapons/ + index.json)")
    args = parser.parse_args()

    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    weapons = catalog["weapons"]
    assert len(weapons) == 54, f"Expected 54 weapons, got {len(weapons)}"
    if args.cast:
        # a cast foe keeps its enemies_db weapon item (combat class, audio, element); only the model it holds is its own:
        # the base item's recipe + meshShape, the shape the forge animated the body around (character_specs weapons)
        global TEX_URI_PREFIX
        TEX_URI_PREFIX = "../../../../textures/"
        by_id = {w["id"]: w for w in weapons}
        out_dir = CAST_WEAPONS_OUT_DIR
        out_dir.mkdir(parents=True, exist_ok=True)
        index: dict[str, dict] = {}
        for e in json.loads(CAST_WEAPONS_PATH.read_text(encoding="utf-8"))["weapons"]:
            base = json.loads(json.dumps(by_id[e["baseItem"]]))
            base["id"] = e["id"]
            base["visualRecipe"]["meshShape"] = e["meshShape"]
            tris = build_parametric_weapon(base).export_glb(out_dir / f"{e['id']}.glb")
            rel = f"assets/models/characters/cast/weapons/{e['id']}.glb"
            for foe in e["foes"]:
                slots = ("weapon", "offhand") if e.get("hand") == "both" else (e.get("hand", "weapon"),)
                for slot in slots:
                    index.setdefault(foe, {})[slot] = rel
            print(f"[build_weapons] cast/weapons/{e['id']}.glb ({e['baseItem']} {base['name']}): {tris:,} tris")
        (out_dir / "index.json").write_text(json.dumps(index, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        return
    if args.only:
        EQUIP_OUT_DIR.mkdir(parents=True, exist_ok=True)
        for item in weapons:
            if item["id"] in args.only:
                # a parametric build (the --only path never runs the neural plate rebuild of forge_hero_gear.BLADE_SPECS)
                tris = build_parametric_weapon(item).export_glb(EQUIP_OUT_DIR / f"{item['id']}.glb")
                print(f"[build_weapons] {item['id']} {item['name']}: {tris:,} tris")
        return

    from forge_v3_meshes.forge_hero_gear import BLADE_SPECS, build_neural_blade
    EQUIP_OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_tris = 0
    for item in weapons:
        wid = item["id"]
        if wid in BLADE_SPECS:
            info = build_neural_blade(wid)
            total_tris += int(info["tris"])
        else:
            builder = build_parametric_weapon(item)
            out_p = EQUIP_OUT_DIR / f"{wid}.glb"
            total_tris += builder.export_glb(out_p)

    for gid, gbuilder in build_giant_backup_weapons():
        total_tris += gbuilder.export_glb(EQUIP_OUT_DIR / f"{gid}.glb")

    dt = time.perf_counter() - t0
    print(f"[build_weapons] Built 57 weapon .glb files ({total_tris:,} total tris) in {dt:.2f}s")
    render_weapon_icons_and_sheets(args.icons, args.preview_tag)


if __name__ == "__main__":
    main()
