#!/usr/bin/env python3
"""
Ebbsworn — 3D Shields (29), Helmets (31 + 10 Holiday Skins = 41), & Magic Rings (23) Builder
(`tools/mesh_builders/build_shields_helms_rings.py`)

Strictly respects ownership boundaries (`docs/CONTRACTS.md` & Coordinator #44):
  - Outputs `public/assets/models/equipment/{shd_01..29,hlm_01..31,hlm_09_a..j,rng_01..23}.glb` (93 .glb files)
  - Outputs `public/assets/ui/icons/{shd_*,hlm_*,rng_*}.webp` (93 256x256 RGBA .webp shop icons)
  - Does NOT touch `siris_arm_*` or `arm_*.webp` (owned by `@enemies-bosses`).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))
sys.path.insert(0, str(WORKSPACE / "tools" / "mesh_builders"))

from build_weapons import (
    CATALOG_PATH,
    EQUIP_OUT_DIR,
    ICONS_OUT_DIR,
    PREVIEWS_DIR,
    MatSpec,
    MultiMatGLBBuilder,
    auto_frame_studio_icon,
    compute_planar_or_box_uvs,
    hex_to_rgb,
    hex_to_rgba,
    make_octahedron,
    run_freecad_brep_shapes,
    split_sharp_normals,
)
import io
import pygltflib

_HELM_HAMMERED_PBR_CACHE: tuple[bytes, bytes, bytes] | None = None


def _get_forged_helm_pbr_webp_bytes(size: int = 256) -> tuple[bytes, bytes, bytes]:
    """Synthesizes deterministic 256x256 hammered forged-steel Albedo, Normal & Cavity-AO/Roughness ORM WebPs."""
    global _HELM_HAMMERED_PBR_CACHE
    if _HELM_HAMMERED_PBR_CACHE is not None:
        return _HELM_HAMMERED_PBR_CACHE

    rng = np.random.default_rng(134501)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    u = xx / float(size)
    v = yy / float(size)
    tau = 2.0 * math.pi

    # 1. Multi-scale blacksmith peen dimples (tileable periodic Voronoi-like depression field)
    height = np.zeros((size, size), dtype=np.float32)
    for n_cells, amp in ((10, 0.42), (20, 0.24), (36, 0.12)):
        pts_u = rng.random(n_cells * 2).astype(np.float32)
        pts_v = rng.random(n_cells * 2).astype(np.float32)
        min_d2 = np.full((size, size), 1e9, dtype=np.float32)
        for pu, pv in zip(pts_u, pts_v):
            du = np.abs(u - pu)
            du = np.minimum(du, 1.0 - du)
            dv = np.abs(v - pv)
            dv = np.minimum(dv, 1.0 - dv)
            d2 = du * du + dv * dv
            min_d2 = np.minimum(min_d2, d2)
        rad = 1.0 / float(n_cells)
        dimple = np.clip(1.0 - min_d2 / (rad * rad * 0.85), 0.0, 1.0)
        height -= amp * (dimple ** 1.65)

    # 2. Multi-octave isotropic forged-plate patina (FFT band-limited noise — ZERO carbon-fiber sine stripes!)
    white = rng.standard_normal((size, size)).astype(np.float32)
    spec_fft = np.fft.fft2(white)
    fy = np.fft.fftfreq(size)[:, None]
    fx = np.fft.fftfreq(size)[None, :]
    fr = np.sqrt(fx * fx + fy * fy)
    macro_filt = np.exp(-((fr * size / 7.5) ** 2)) * (fr > 0)
    meso_filt = np.exp(-((fr * size / 22.0) ** 2)) * (1.0 - np.exp(-((fr * size / 5.0) ** 2)))
    micro_filt = np.exp(-((fr * size / 58.0) ** 2)) * (1.0 - np.exp(-((fr * size / 18.0) ** 2)))
    macro_n = np.fft.ifft2(spec_fft * macro_filt).real.astype(np.float32)
    meso_n = np.fft.ifft2(spec_fft * meso_filt).real.astype(np.float32)
    micro_n = np.fft.ifft2(spec_fft * micro_filt).real.astype(np.float32)
    macro_n /= float(np.std(macro_n) + 1e-6)
    meso_n /= float(np.std(meso_n) + 1e-6)
    micro_n /= float(np.std(micro_n) + 1e-6)
    height = 0.28 * height + 0.16 * macro_n + 0.09 * meso_n + 0.035 * micro_n

    # 3. Crisp battle micro-scratches across forged plate
    scratch_mask = np.zeros((size, size), dtype=np.float32)
    for _ in range(36):
        su, sv = float(rng.random()), float(rng.random())
        ang = float(rng.uniform(0.0, math.pi))
        ca, sa = math.cos(ang), math.sin(ang)
        slen = float(rng.uniform(0.04, 0.14))
        du = (u - su + 0.5) % 1.0 - 0.5
        dv = (v - sv + 0.5) % 1.0 - 0.5
        along = du * ca + dv * sa
        perp = -du * sa + dv * ca
        seg = np.exp(-((perp / 0.0032) ** 2)) * np.clip(1.0 - np.abs(along) / slen, 0.0, 1.0)
        scratch_mask = np.maximum(scratch_mask, seg)
    height -= 0.28 * scratch_mask

    # Subtle tangent-space normal map from periodic height gradient (authentic hand-forged steel, never noisy)
    dh_dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 1.15
    dh_dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 1.15
    nx = -dh_dx
    ny = -dh_dy
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nrm_u8 = np.stack(
        [
            np.clip((nx * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((ny * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
            np.clip((nz * inv_len * 0.5 + 0.5) * 255.0, 0, 255),
        ],
        axis=-1,
    ).astype(np.uint8)

    # Albedo neutral forged steel modulation (~0.84 mean so baseColorFactor controls exact gunmetal/bronze tone!)
    patina = (
        0.84
        + 0.12 * np.tanh(height * 1.6)
        + 0.09 * scratch_mask
        + 0.04 * np.sin(tau * (u * 5.0 - v * 4.0))
    )
    alb_val = np.clip(patina, 0.56, 1.0)
    alb_rgb = np.stack(
        [
            alb_val * 0.985,
            alb_val * 0.995,
            np.clip(alb_val * 1.015, 0.0, 1.0),
        ],
        axis=-1,
    )
    alb_u8 = np.clip(alb_rgb * 255.0, 0, 255).astype(np.uint8)

    # ORM: R = Cavity Occlusion, G = Spatially Varying Forged Roughness, B = Metallic
    occ = np.clip(0.88 + 0.22 * height - 0.18 * scratch_mask, 0.50, 1.0)
    rgh = np.clip(0.82 - 0.22 * scratch_mask - 0.14 * np.clip(height, 0.0, 0.4), 0.52, 1.0)
    met = np.clip(0.96 + 0.04 * scratch_mask, 0.90, 1.0)
    orm_u8 = np.stack([occ * 255.0, rgh * 255.0, met * 255.0], axis=-1).astype(np.uint8)

    def _encode_webp(arr: np.ndarray, q: int) -> bytes:
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="WEBP", quality=q)
        return buf.getvalue()

    _HELM_HAMMERED_PBR_CACHE = (
        _encode_webp(alb_u8, 88),
        _encode_webp(nrm_u8, 90),
        _encode_webp(orm_u8, 88),
    )
    return _HELM_HAMMERED_PBR_CACHE


class HelmPBRGLBBuilder(MultiMatGLBBuilder):
    """Extends MultiMatGLBBuilder with embedded 256x256 hammered forged-steel WebP PBR maps (`helm_hammered_steel`)."""

    def export_glb(self, out_path: Path) -> int:
        chunks: list[bytes] = []
        bvs: list[pygltflib.BufferView] = []
        accs: list[pygltflib.Accessor] = []
        images: list[pygltflib.Image] = []
        textures: list[pygltflib.Texture] = []
        materials: list[pygltflib.Material] = []
        primitives: list[pygltflib.Primitive] = []

        uri_to_tex_idx: dict[str, int] = {}

        def push_bytes(b_raw: bytes, target: int | None = None) -> int:
            pad = (4 - (len(b_raw) % 4)) % 4
            offset = sum(len(c) for c in chunks)
            chunks.append(b_raw + b"\x00" * pad)
            bvs.append(pygltflib.BufferView(buffer=0, byteOffset=offset, byteLength=len(b_raw), target=target))
            return len(bvs) - 1

        def get_uri_tex_idx(rel_uri: str) -> int:
            if rel_uri in uri_to_tex_idx:
                return uri_to_tex_idx[rel_uri]
            img_idx = len(images)
            images.append(pygltflib.Image(uri=rel_uri, mimeType="image/webp"))
            tex_idx = len(textures)
            textures.append(pygltflib.Texture(source=img_idx))
            uri_to_tex_idx[rel_uri] = tex_idx
            return tex_idx

        def get_embedded_tex_idx(key: str, raw_webp: bytes) -> int:
            if key in uri_to_tex_idx:
                return uri_to_tex_idx[key]
            bv_idx = push_bytes(raw_webp, target=None)
            img_idx = len(images)
            images.append(pygltflib.Image(bufferView=bv_idx, mimeType="image/webp"))
            tex_idx = len(textures)
            textures.append(pygltflib.Texture(source=img_idx))
            uri_to_tex_idx[key] = tex_idx
            return tex_idx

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
        for _, (mspec, mesh_list, crease_deg) in self.parts_by_mat.items():
            combined = trimesh.util.concatenate(mesh_list)
            V, N, F = split_sharp_normals(combined, crease_deg=crease_deg)
            UV = compute_planar_or_box_uvs(V, N, scale=3.6)
            total_tris += len(F)

            acc_pos = push_acc(V, 5126, "VEC3", 34962, minmax=True)
            acc_nrm = push_acc(N, 5126, "VEC3", 34962)
            acc_uv = push_acc(UV, 5126, "VEC2", 34962)
            acc_idx = push_acc(F.reshape(-1).astype(np.uint32), 5125, "SCALAR", 34963)

            alb_info = None
            orm_info = None
            nrm_info = None
            if mspec.tex_set == "helm_hammered_steel":
                alb_b, nrm_b, orm_b = _get_forged_helm_pbr_webp_bytes()
                if mspec.use_albedo_tex:
                    t_alb = get_embedded_tex_idx("__emb_helm_alb", alb_b)
                    alb_info = pygltflib.TextureInfo(index=t_alb)
                t_orm = get_embedded_tex_idx("__emb_helm_orm", orm_b)
                t_nrm = get_embedded_tex_idx("__emb_helm_nrm", nrm_b)
                orm_info = pygltflib.TextureInfo(index=t_orm)
                nrm_info = pygltflib.NormalMaterialTexture(index=t_nrm, scale=float(mspec.normal_scale))
            elif mspec.tex_set:
                if mspec.use_albedo_tex:
                    t_alb = get_uri_tex_idx(f"../../textures/{mspec.tex_set}_albedo.webp")
                    alb_info = pygltflib.TextureInfo(index=t_alb)
                t_orm = get_uri_tex_idx(f"../../textures/{mspec.tex_set}_orm.webp")
                t_nrm = get_uri_tex_idx(f"../../textures/{mspec.tex_set}_normal.webp")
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


_FC_SHR_CACHE: dict[str, trimesh.Trimesh] | None = None


def get_freecad_shr_parts() -> dict[str, trimesh.Trimesh]:
    """Builds OpenCASCADE B-Rep boolean-cut Visor Faceplates (`step_315_shot_2`) & notched shield bodies once per run."""
    global _FC_SHR_CACHE
    if _FC_SHR_CACHE is not None:
        return _FC_SHR_CACHE
    script = """
import math

def make_v_visor_solid(prow_z=0.130, mid_y=0.112, beak_extra=0.0):
    # Lofts a 5mm-thick V-keeled medieval-scifi knightly visor shell from pointed chin (y=0.004) to brow (y=0.156)
    rows = [
        (0.002, 0.022, 0.094, 0.018, 0.045),
        (0.052, 0.072, 0.118 + beak_extra * 0.45, 0.082, 0.026),
        (mid_y, 0.094, prow_z + beak_extra, 0.094, 0.022),
        (0.156, 0.092, 0.120, 0.092, 0.024),
    ]
    thick = 0.0065
    wires = []
    for y, wx_mid, z_c, wx_end, z_end in rows:
        outer_pts = [
            FreeCAD.Vector(-wx_end, y, z_end),
            FreeCAD.Vector(-wx_mid * 0.56, y, z_c * 0.72 + z_end * 0.28),
            FreeCAD.Vector(0.0, y, z_c),
            FreeCAD.Vector(+wx_mid * 0.56, y, z_c * 0.72 + z_end * 0.28),
            FreeCAD.Vector(+wx_end, y, z_end),
        ]
        inner_pts = [
            FreeCAD.Vector(+wx_end * 0.94, y, z_end - thick),
            FreeCAD.Vector(+wx_mid * 0.53, y, z_c * 0.72 + z_end * 0.28 - thick * 1.15),
            FreeCAD.Vector(0.0, y, z_c - thick * 1.25),
            FreeCAD.Vector(-wx_mid * 0.53, y, z_c * 0.72 + z_end * 0.28 - thick * 1.15),
            FreeCAD.Vector(-wx_end * 0.94, y, z_end - thick),
        ]
        poly = Part.makePolygon(outer_pts + inner_pts + [outer_pts[0]])
        wires.append(poly)
    return Part.makeLoft(wires, True, True)

def cut_box_rot(shp, w, h, d, x, y, z, ang_z=0.0):
    bx = Part.makeBox(w, h, d, FreeCAD.Vector(-w*0.5, -h*0.5, -d*0.5))
    if abs(ang_z) > 1e-4:
        bx.rotate(FreeCAD.Vector(0,0,0), FreeCAD.Vector(0,0,1), ang_z)
    bx.translate(FreeCAD.Vector(x, y, z))
    return shp.cut(bx)

# 1. Watch Cap (`step_315_shot_2`): Fierce slanted eye slits + narrow vertical nasal/mouth slot + 6 breath holes!
v_tslit = make_v_visor_solid(0.130, 0.116, 0.0)
for sgn in (-1.0, 1.0):
    v_tslit = cut_box_rot(v_tslit, 0.044, 0.0105, 0.14, sgn * 0.032, 0.128, 0.10, -sgn * 10.5)
    for bh_i, (bx_o, by_o) in enumerate([(0.030, 0.056), (0.044, 0.068), (0.036, 0.040)]):
        hole = Part.makeCylinder(0.0038, 0.12, FreeCAD.Vector(sgn * bx_o, by_o, 0.04), FreeCAD.Vector(0, 0, 1))
        v_tslit = v_tslit.cut(hole)
v_tslit = cut_box_rot(v_tslit, 0.0095, 0.074, 0.14, 0.0, 0.086, 0.10, 0.0)
SHAPES['visor_t_slit'] = (v_tslit, 0.0042)

# 2. Y-Slot Barbute / Corinthian (`Brass Sou'wester`, `Adamantine`, `Kelp Veil`, `Shadow`)
v_yslot = make_v_visor_solid(0.128, 0.114, 0.0)
for sgn in (-1.0, 1.0):
    v_yslot = cut_box_rot(v_yslot, 0.048, 0.013, 0.14, sgn * 0.030, 0.130, 0.10, -sgn * 14.0)
v_yslot = cut_box_rot(v_yslot, 0.016, 0.095, 0.14, 0.0, 0.076, 0.10, 0.0)
SHAPES['visor_y_slot'] = (v_yslot, 0.0042)

# 3. Authentic 15th-Century Hounskull / Hawk-Beak Armet (`Slate Bonnet`, `Eel Hood` — NO pyramid cone!)
v_beak = make_v_visor_solid(0.126, 0.102, 0.026)
for sgn in (-1.0, 1.0):
    v_beak = cut_box_rot(v_beak, 0.042, 0.009, 0.16, sgn * 0.030, 0.128, 0.10, -sgn * 8.0)
    for rx_i, ry_i in [(0.024, 0.074), (0.038, 0.078), (0.050, 0.082), (0.030, 0.058)]:
        hole = Part.makeCylinder(0.0040, 0.16, FreeCAD.Vector(sgn * rx_i, ry_i, 0.04), FreeCAD.Vector(0, 0, 1))
        v_beak = v_beak.cut(hole)
SHAPES['visor_hawk_beak'] = (v_beak, 0.0042)

# 4. Crusader Greathelm Cross-Slits (`Bollard`, `Keeper's Circlet`)
v_cross = make_v_visor_solid(0.128, 0.115, 0.0)
v_cross = cut_box_rot(v_cross, 0.098, 0.011, 0.14, 0.0, 0.128, 0.10, 0.0)
v_cross = cut_box_rot(v_cross, 0.011, 0.096, 0.14, 0.0, 0.092, 0.10, 0.0)
for sgn in (-1.0, 1.0):
    for ry_i in (0.052, 0.070):
        for rx_i in (0.028, 0.044):
            v_cross = v_cross.cut(Part.makeCylinder(0.0038, 0.14, FreeCAD.Vector(sgn * rx_i, ry_i, 0.04), FreeCAD.Vector(0, 0, 1)))
SHAPES['visor_cross'] = (v_cross, 0.0042)

# 5. Executioner / Gladiator Barred Portcullis Grille (`Binnacle Hood`, `Gladius`, `Libertine`)
v_grate = make_v_visor_solid(0.128, 0.114, 0.0)
for gx in (-0.042, -0.021, 0.0, 0.021, 0.042):
    for gy in (0.068, 0.100, 0.130):
        v_grate = cut_box_rot(v_grate, 0.013, 0.020, 0.14, gx, gy, 0.10, 0.0)
SHAPES['visor_grate'] = (v_grate, 0.0042)

# 6. Skull Visage (`Foghorn`, `Deadeye`)
v_skull = make_v_visor_solid(0.128, 0.112, 0.0)
for sgn in (-1.0, 1.0):
    orb = Part.makeCylinder(0.020, 0.14, FreeCAD.Vector(sgn * 0.032, 0.126, 0.04), FreeCAD.Vector(0, 0, 1))
    v_skull = v_skull.cut(orb)
v_skull = cut_box_rot(v_skull, 0.018, 0.024, 0.14, 0.0, 0.094, 0.10, 0.0)
for tx in (-0.028, -0.014, 0.0, 0.014, 0.028):
    v_skull = cut_box_rot(v_skull, 0.006, 0.026, 0.14, tx, 0.048, 0.10, 0.0)
SHAPES['visor_skull'] = (v_skull, 0.0042)

# 7. Norse Spectacle / Open Jaw Nasal (`Lamp Cage`, `Lookout's Eye`, `Knot Crown`)
v_spec = make_v_visor_solid(0.128, 0.115, 0.0)
for sgn in (-1.0, 1.0):
    orb = Part.makeCylinder(0.022, 0.14, FreeCAD.Vector(sgn * 0.034, 0.126, 0.04), FreeCAD.Vector(0, 0, 1))
    v_spec = v_spec.cut(orb)
v_spec = cut_box_rot(v_spec, 0.068, 0.068, 0.14, 0.0, 0.038, 0.10, 0.0)
SHAPES['visor_spectacle'] = (v_spec, 0.0042)

# 8. Angular Sci-Fi Exo-Visor (`Vim`, `Colossal`, `Fusion`, `Drowned Dome`)
v_scifi = make_v_visor_solid(0.132, 0.118, 0.006)
for sgn in (-1.0, 1.0):
    v_scifi = cut_box_rot(v_scifi, 0.048, 0.008, 0.14, sgn * 0.030, 0.128, 0.10, -sgn * 12.0)
SHAPES['visor_scifi_hud'] = (v_scifi, 0.0042)

# 9. `rng_21` (*Escapement Ring*) — Precision 12-Tooth Chamfered Involute Gear Signet w/ 6 Axial Lightening Bores!
n_teeth = 12
r_bore = 0.068
r_root = 0.098
r_tip = 0.122
hz_gear = 0.026
pts_2d = []
for ti in range(n_teeth):
    a_base = ti * 2.0 * math.pi / n_teeth
    da = 2.0 * math.pi / n_teeth
    # Root valley -> involute flank up -> chamfered tip -> involute flank down
    for frac, rad in [
        (0.00, r_root),
        (0.18, r_root),
        (0.30, (r_root + r_tip) * 0.52),
        (0.37, r_tip),
        (0.63, r_tip),
        (0.70, (r_root + r_tip) * 0.52),
        (0.82, r_root),
    ]:
        ang = a_base + frac * da
        pts_2d.append((rad * math.cos(ang), rad * math.sin(ang)))
pts_2d.append(pts_2d[0])

w_front = Part.makePolygon([FreeCAD.Vector(x * 0.965, y * 0.965, +hz_gear) for x, y in pts_2d])
w_mid_f = Part.makePolygon([FreeCAD.Vector(x, y, +hz_gear * 0.76) for x, y in pts_2d])
w_mid_b = Part.makePolygon([FreeCAD.Vector(x, y, -hz_gear * 0.76) for x, y in pts_2d])
w_back  = Part.makePolygon([FreeCAD.Vector(x * 0.965, y * 0.965, -hz_gear) for x, y in pts_2d])
gear_outer = Part.makeLoft([w_back, w_mid_b, w_mid_f, w_front], True, False)

# Subtract central finger bore + twin recessed web channels + 6 axial lightening holes!
bore_cyl = Part.makeCylinder(r_bore, hz_gear * 3.0, FreeCAD.Vector(0, 0, -hz_gear * 1.5), FreeCAD.Vector(0, 0, 1))
gear_solid = gear_outer.cut(bore_cyl)
for z_s in (-1.0, 1.0):
    web_outer = Part.makeCylinder(0.091, 0.006, FreeCAD.Vector(0, 0, z_s * (hz_gear - 0.003) - 0.003), FreeCAD.Vector(0, 0, 1))
    web_inner = Part.makeCylinder(0.075, 0.008, FreeCAD.Vector(0, 0, z_s * (hz_gear - 0.003) - 0.004), FreeCAD.Vector(0, 0, 1))
    gear_solid = gear_solid.cut(web_outer.cut(web_inner))
for hi in range(6):
    ha = (hi + 0.5) * math.pi / 3.0
    hx, hy = 0.083 * math.cos(ha), 0.083 * math.sin(ha)
    l_hole = Part.makeCylinder(0.0072, hz_gear * 3.0, FreeCAD.Vector(hx, hy, -hz_gear * 1.5), FreeCAD.Vector(0, 0, 1))
    gear_solid = gear_solid.cut(l_hole)
SHAPES['ring_cog_gear'] = (gear_solid, 0.0065)
"""
    _FC_SHR_CACHE = run_freecad_brep_shapes(script, Path("/tmp/fc_home/ib_shr_brep_iter01b.npz"))
    return _FC_SHR_CACHE


# ===========================================================================
# PART 1: 3D SHIELDS (`shd_01` .. `shd_29`, Origin `(0,0,0)` at ShieldMount.L, Boss Facing `+Z`)
# ===========================================================================

def shield_outline_radius(shape: str, angle: float, w: float, h: float) -> tuple[float, float]:
    """Parametric 2D outline `(x, y)` for angle ∈ [0, 2π) tailored to each Ebbsworn shield silhouette."""
    ca = math.cos(angle)
    sa = math.sin(angle)
    hw = w * 0.5
    hh = h * 0.5

    if shape in ("round_targe", "round_convex_disc", "notched_buckler"):
        notch = 1.0 + (0.08 * math.cos(8.0 * angle) if shape == "notched_buckler" else 0.0)
        return hw * ca * notch, hh * sa * notch

    if shape in ("hexagon_matrix", "hexagonal_tactical"):
        # Crisp 6-sided polygon modulation
        sec = (angle % (math.pi / 3.0)) - (math.pi / 6.0)
        poly = math.cos(math.pi / 6.0) / max(0.5, math.cos(sec))
        return hw * ca * poly, hh * sa * poly

    if shape in ("tower_scutum", "smelter_slab", "imperial_pavise"):
        # Rounded superellipse rectangle
        p = 4.2
        denom = (abs(ca) ** p + abs(sa) ** p) ** (1.0 / p)
        return hw * (ca / max(1e-5, denom)), hh * (sa / max(1e-5, denom))

    if shape in ("coffin_pavise",):
        # Octagonal coffin silhouette
        p = 2.6
        denom = (abs(ca) ** p + abs(sa) ** p) ** (1.0 / p)
        taper = 0.72 + 0.28 * max(0.0, sa + 0.35)
        return hw * taper * (ca / max(1e-5, denom)), hh * (sa / max(1e-5, denom))

    if shape in ("pointed_oval_sunburst", "ribcage_oval", "domed_carapace"):
        taper = 1.0 - 0.26 * (sa ** 2) * (0.6 if sa > 0 else 1.2)
        return hw * ca * taper, hh * sa

    if shape in ("bifurcated_twin_prong", "fanged_maw"):
        # Twin pronged top/bottom indentation!
        indent = 1.0 - 0.30 * math.exp(-((abs(ca)) / 0.24) ** 2)
        taper = 0.85 + 0.20 * sa
        return hw * ca * taper, hh * sa * indent

    if shape in ("phoenix_wings", "winged_crest"):
        wing = 1.0 + 0.24 * max(0.0, sa) * (abs(ca) ** 0.8)
        bottom_point = 1.0 - 0.35 * max(0.0, -sa) * (1.0 - abs(ca))
        return hw * ca * wing * bottom_point, hh * sa

    # Default Heater / Kite / Teardrop / Volcanic Kite shield: flat/arched top (+Y), tapered point at bottom (-Y)!
    if sa >= 0.0:
        # Broad arched top shoulders
        p = 3.2
        denom = (abs(ca) ** p + abs(sa) ** p) ** (1.0 / p)
        return hw * (ca / max(1e-5, denom)), hh * 0.72 * (sa / max(1e-5, denom))
    else:
        # Graceful parabolic kite taper down to -hh*1.12
        u = -sa  # 0 at equator -> 1 at bottom point
        width_taper = (1.0 - (u ** 1.55)) ** 0.68
        return hw * np.sign(ca) * (abs(ca) ** 0.85) * max(0.03, width_taper), -hh * 1.12 * u


def add_shield_interior_rig(
    b: MultiMatGLBBuilder,
    sid: str,
    shape: str,
    w: float,
    h: float,
    curv: float,
    mat_iron_trim: MatSpec,
    mat_leather: MatSpec,
    is_scifi: bool = False,
) -> None:
    """
    Builds the detailed concave `-Z` interior visible in `step_177_shot_1_combat_378s.png`:
      1. 6 distinct 3D beveled weathered oak planks (or gunmetal shock-plates on sci-fi shields) with deep V-seams.
      2. 2 horizontal forged-iron cross-battens + central riveted boss backing plate + domed iron rivets.
      3. Padded leather forearm cushion + dual wide heavy-leather forearm straps (`enarmes`) w/ iron buckle & D-grip!
    """
    mat_wood_back = (
        MatSpec(f"{sid}_BackComposite", [0.22, 0.25, 0.29, 1.0], 0.72, 0.44, tex_set="mat_forged_steel")
        if is_scifi
        else MatSpec(f"{sid}_BackOakPlanks", [0.48, 0.34, 0.21, 1.0], 0.06, 0.78, tex_set="env_heavy_wood", use_albedo_tex=False, normal_scale=0.55)
    )
    mat_seam_back = MatSpec(f"{sid}_BackPlankSeam", [0.07, 0.05, 0.03, 1.0], 0.05, 0.92, tex_set=None, double_sided=True)
    mat_dark_iron = MatSpec(f"{sid}_BackIron", [0.28, 0.30, 0.34, 1.0], 0.86, 0.38, tex_set="mat_forged_steel")
    mat_pad = MatSpec(f"{sid}_ForearmPad", [0.16, 0.12, 0.09, 1.0], 0.08, 0.82, tex_set="mat_aged_leather_mail")

    # 1. Convex/Concave Interior Oak Lining Shell (radial grid strictly inside rf=0.88 so ZERO corners ever poke outside rim!)
    n_rings_b = 7
    n_ang_b = 48
    angs_b = np.linspace(0, 2 * math.pi, n_ang_b, endpoint=False)
    bv_sh, bf_sh = [[0.0, 0.0, curv * 0.42 - 0.015]], []
    for ir in range(1, n_rings_b + 1):
        rf = (ir / n_rings_b) * 0.88
        zb = curv * 0.42 * (1.0 - rf * rf) - 0.015
        for a in angs_b:
            ox, oy = shield_outline_radius(shape, float(a), w, h)
            bv_sh.append([ox * rf, oy * rf, zb])
    for k in range(n_ang_b):
        kn = (k + 1) % n_ang_b
        bf_sh.append([0, 1 + kn, 1 + k])  # Strictly `-Z` normal!
    for ir in range(n_rings_b - 1):
        ba0 = 1 + ir * n_ang_b
        ba1 = 1 + (ir + 1) * n_ang_b
        for k in range(n_ang_b):
            kn = (k + 1) % n_ang_b
            bf_sh.extend([[ba0 + k, ba0 + kn, ba1 + kn], [ba0 + k, ba1 + kn, ba1 + k]])
    b.add_mesh(trimesh.Trimesh(vertices=bv_sh, faces=bf_sh, process=False), mat_wood_back, crease_deg=42.0)

    # 5 Recessed Dark Vertical Plank Grooves across the `-Z` oak interior (`step_177_shot_1_combat_378s.png`!)
    sample_angs = np.linspace(0, 2 * math.pi, 180, endpoint=False)
    outline_pts = np.array([shield_outline_radius(shape, float(a), w * 0.84, h * 0.84) for a in sample_angs], dtype=np.float32)
    for px_frac in (-0.56, -0.28, 0.0, +0.28, +0.56):
        sx = px_frac * w * 0.42
        near = outline_pts[np.abs(outline_pts[:, 0] - sx) < w * 0.06]
        if len(near) < 2:
            continue
        ymin_s, ymax_s = float(near[:, 1].min()) * 0.92, float(near[:, 1].max()) * 0.92
        if ymax_s - ymin_s < 0.06:
            continue
        ys_g = np.linspace(ymin_s, ymax_s, 10)
        gv, gf = [], []
        hw_g = 0.0038
        for yv in ys_g:
            rf2 = min(0.85, (sx / max(1e-4, w * 0.5)) ** 2 + (yv / max(1e-4, h * 0.5)) ** 2)
            zg = curv * 0.42 * (1.0 - rf2) - 0.0195
            gv.extend([[sx - hw_g, yv, zg], [sx + hw_g, yv, zg]])
        for k in range(len(ys_g) - 1):
            a, c = k * 2, (k + 1) * 2
            gf.extend([[a, a + 1, c + 1], [a, c + 1, c]])
        b.add_mesh(trimesh.Trimesh(vertices=gv, faces=gf, process=False), mat_seam_back)

    # 2. Two Horizontal Riveted Forged-Iron Cross-Battens + Central Riveted Boss Backing Plate!
    z_center_back = curv * 0.36 - 0.011
    for by in (-h * 0.19, +h * 0.19):
        near_y = outline_pts[np.abs(outline_pts[:, 1] - by) < h * 0.08]
        span_w = (float(near_y[:, 0].max() - near_y[:, 0].min()) * 0.90) if len(near_y) >= 2 else (w * 0.68)
        batten = trimesh.creation.box(extents=[max(0.12, span_w), 0.032, 0.010])
        rf_y = (by / max(1e-4, h * 0.5)) ** 2
        bz = curv * 0.36 * max(0.0, 1.0 - 0.35 - rf_y * 0.5) - 0.012
        batten.apply_translation([0.0, by, bz])
        b.add_mesh(batten, mat_dark_iron, crease_deg=30.0)
        for rx_f in (-0.36, -0.18, 0.0, 0.18, 0.36):
            riv = trimesh.creation.icosphere(subdivisions=1, radius=0.0075)
            riv.apply_scale([1.0, 1.0, 0.65])
            riv.apply_translation([span_w * rx_f, by, bz - 0.006])
            b.add_mesh(riv, mat_iron_trim, crease_deg=45.0)

    # Central octagonal iron boss backing plate + 6 domed bolts
    boss_plate = trimesh.creation.cylinder(radius=min(w, h) * 0.14, height=0.010, sections=8)
    boss_plate.apply_translation([0.0, 0.01, z_center_back - 0.003])
    b.add_mesh(boss_plate, mat_dark_iron, crease_deg=30.0)
    for bi in range(6):
        ba = bi * math.pi / 3.0
        br = min(w, h) * 0.105
        bolt = trimesh.creation.icosphere(subdivisions=1, radius=0.007)
        bolt.apply_translation([br * math.cos(ba), 0.01 + br * math.sin(ba), z_center_back - 0.009])
        b.add_mesh(bolt, mat_iron_trim, crease_deg=45.0)

    # 3. Quilted Dark-Leather Forearm Cushion + Dual Wide Arched Forearm Straps ANCHORED FLUSH AT `Z = 0.000m` (`#146` fix!)
    # Variable-depth forged iron spine riser bridges from `z = 0.0` forearm plane forward into deep concave shells (`shd_14`, `shd_18`)!
    z_contact = 0.000
    riser_depth = max(0.010, z_center_back - z_contact + 0.008)
    if z_center_back > 0.004:
        riser = trimesh.creation.box(extents=[0.092, min(0.31, h * 0.43), riser_depth])
        riser.apply_translation([0.0, 0.01, z_contact + riser_depth * 0.5 - 0.004])
        b.add_mesh(riser, mat_dark_iron, crease_deg=30.0)

    mat_brass = MatSpec(f"{sid}_BuckleBrass", [0.86, 0.69, 0.28, 1.0], 0.92, 0.20, tex_set="mat_forged_steel", normal_scale=0.18)
    pad_h = min(0.30, h * 0.42)
    pad = trimesh.creation.box(extents=[0.106, pad_h, 0.011])
    pad.apply_translation([0.0, 0.01, z_contact - 0.004])
    b.add_mesh(pad, mat_pad, crease_deg=40.0)

    # 6 Quilted Diamond Leather Cushion Tufts + 4 Brass Tufting Buttons along `-Z` Arm-Cushion!
    for qi_y in (-0.30, 0.0, +0.30):
        for q_sgn in (-1.0, 1.0):
            tuft = trimesh.creation.icosphere(subdivisions=2, radius=0.024)
            tuft.apply_scale([0.92, 1.32, 0.28])
            tuft.apply_translation([q_sgn * 0.024, 0.01 + qi_y * pad_h, z_contact - 0.008])
            b.add_mesh(tuft, mat_leather, crease_deg=55.0)
    for bi_y in (-0.16, +0.16):
        for b_sgn in (-1.0, 1.0):
            t_btn = trimesh.creation.icosphere(subdivisions=1, radius=0.0045)
            t_btn.apply_translation([b_sgn * 0.024, 0.01 + bi_y * pad_h, z_contact - 0.012])
            b.add_mesh(t_btn, mat_brass, crease_deg=45.0)

    for idx_s, sy in enumerate((-min(0.115, h * 0.18), +min(0.125, h * 0.19))):
        # Wide flat arched heavy-leather forearm cuff strap (`width=0.044m, thick=0.007m`) anchored directly at `Z = 0.000m`!
        s_angs = np.linspace(0.0, math.pi, 16)
        sv_s, sf_s = [], []
        strap_hw = 0.022
        for sa in s_angs:
            sx = -0.074 * math.cos(sa)
            sz = (z_contact + 0.001) - 0.044 * math.sin(sa)
            sv_s.extend([
                [sx, sy - strap_hw, sz],
                [sx, sy + strap_hw, sz],
                [sx * 0.90, sy + strap_hw, sz + 0.007],
                [sx * 0.90, sy - strap_hw, sz + 0.007],
            ])
        for k in range(len(s_angs) - 1):
            a, c = k * 4, (k + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                sf_s.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=sv_s, faces=sf_s, process=False), mat_leather, crease_deg=38.0)

        # Riveted Iron Strap Anchor Riser Brackets bridging from `z = 0.0` strap ends into the concave `-Z` oak shell!
        rf_brkt = min(0.82, (0.076 / max(1e-4, w * 0.5)) ** 2 + (sy / max(1e-4, h * 0.5)) ** 2)
        z_shell_brkt = curv * 0.42 * (1.0 - rf_brkt) - 0.015
        brkt_depth = max(0.010, z_shell_brkt - (z_contact - 0.004))
        z_brkt_mid = (z_contact - 0.004) + brkt_depth * 0.5
        for sign in (-1.0, 1.0):
            brkt = trimesh.creation.box(extents=[0.028, 0.052, brkt_depth])
            brkt.apply_translation([sign * 0.076, sy, z_brkt_mid])
            b.add_mesh(brkt, mat_dark_iron, crease_deg=30.0)
            for ry_o in (-0.015, +0.015):
                rv_b = trimesh.creation.icosphere(subdivisions=1, radius=0.0055)
                rv_b.apply_translation([sign * 0.076, sy + ry_o, z_contact - 0.006])
                b.add_mesh(rv_b, mat_brass)

        # Upper enarme strap gets Hollow Beveled Brass Frame Buckle + Prong Tongue + Eyelets;
        # Lower hand-station gets Cord-Wrapped Steel Fist-Bar (`guige` / grip handle) + Brass Ferrules!
        if idx_s == 1:
            bz_bk = z_contact - 0.044
            for bx_b, by_b, bw_b, bh_b in [(0.0, sy + 0.024, 0.036, 0.007), (0.0, sy - 0.024, 0.036, 0.007), (-0.015, sy, 0.007, 0.054), (+0.015, sy, 0.007, 0.054)]:
                b_rail = trimesh.creation.box(extents=[bw_b, bh_b, 0.009])
                b_rail.apply_translation([bx_b, by_b, bz_bk])
                b.add_mesh(b_rail, mat_brass, crease_deg=24.0)
            prong_b = trimesh.creation.box(extents=[0.022, 0.0045, 0.011])
            prong_b.apply_transform(trimesh.transformations.rotation_matrix(0.18, [0, 1, 0]))
            prong_b.apply_translation([0.004, sy, bz_bk - 0.002])
            b.add_mesh(prong_b, mat_brass, crease_deg=24.0)
            for ey_x in (-0.034, -0.048):
                eye_r = trimesh.creation.annulus(r_min=0.0025, r_max=0.0052, height=0.009, sections=12)
                eye_r.apply_translation([ey_x, sy, z_contact - 0.037])
                b.add_mesh(eye_r, mat_brass, crease_deg=32.0)
        else:
            grip_bar = trimesh.creation.cylinder(radius=0.0115, height=0.146, sections=16)
            grip_bar.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
            grip_bar.apply_translation([0.0, sy, z_contact - 0.032])
            b.add_mesh(grip_bar, mat_dark_iron, crease_deg=35.0)
            for gx_r in np.linspace(-0.046, +0.046, 7):
                g_rib = trimesh.creation.torus(major_radius=0.0122, minor_radius=0.0028, major_sections=16, minor_sections=8)
                g_rib.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
                g_rib.apply_translation([float(gx_r), sy, z_contact - 0.032])
                b.add_mesh(g_rib, mat_leather, crease_deg=45.0)
            for fx_g in (-0.058, +0.058):
                g_fer = trimesh.creation.cylinder(radius=0.0145, height=0.010, sections=16)
                g_fer.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
                g_fer.apply_translation([fx_g, sy, z_contact - 0.032])
                b.add_mesh(g_fer, mat_brass, crease_deg=32.0)


def build_sunstorm_shield(item: dict) -> MultiMatGLBBuilder:
    """Hero Shield `shd_12` (*Sunstorm* — the Keeper's iconic gold/platinum sunburst Lamp Court shield)."""
    b = MultiMatGLBBuilder("shd_12_Sunstorm")
    mat_gold = MatSpec("SunstormChampagneGold", [0.91, 0.82, 0.60, 1.0], 0.93, 0.16, tex_set="mat_royal_gold_filigree", use_albedo_tex=False, normal_scale=0.30)
    mat_plat = MatSpec("SunstormPlatinumPlate", [0.87, 0.90, 0.94, 1.0], 0.94, 0.17, tex_set="mat_forged_steel", use_albedo_tex=True, normal_scale=0.35)
    mat_leather = MatSpec("SunstormStrapLeather", [0.22, 0.18, 0.16, 1.0], 0.15, 0.70, tex_set="mat_aged_leather_mail")
    mat_cyan = MatSpec("SunstormAegisCore", [0.20, 0.88, 1.0, 1.0], 0.25, 0.12, emissive=[0.06, 0.50, 0.78], tex_set=None)

    # Outer pointed Lamp Court oval rim
    n_ang = 64
    angs = np.linspace(0, 2 * math.pi, n_ang, endpoint=False)
    rim_v, rim_f = [], []
    for a in angs:
        ox, oy = shield_outline_radius("pointed_oval_sunburst", float(a), 0.64, 0.96)
        ix, iy = ox * 0.83, oy * 0.83
        rim_v.extend([[ix, iy, 0.036], [ox, oy, 0.014], [ox, oy, -0.016], [ix, iy, 0.010]])
    for k in range(n_ang):
        kn = (k + 1) % n_ang
        a, c = k * 4, kn * 4
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            rim_f.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=rim_v, faces=rim_f, process=False), mat_gold, crease_deg=32.0)

    # 8 Tapered Curved Sunburst Sector Plates (spanning 22° of every 45° sector so ALL 8 radial sun-slits stay wide open!)
    for sec_i in range(8):
        a_mid = sec_i * (math.pi / 4.0)
        sub_as = np.linspace(a_mid - 0.19, a_mid + 0.19, 7)
        r_steps = np.linspace(0.18, 0.85, 6)
        pv, pf = [], []
        for ir, rf in enumerate(r_steps):
            dome_z = 0.065 * (1.0 - 0.65 * (rf ** 2))
            for sa in sub_as:
                ox, oy = shield_outline_radius("pointed_oval_sunburst", float(sa), 0.64, 0.96)
                pv.extend([[ox * rf, oy * rf, dome_z + 0.010], [ox * rf, oy * rf, dome_z - 0.010]])
        n_sa = len(sub_as)
        for ir in range(len(r_steps) - 1):
            for ja in range(n_sa - 1):
                p00 = (ir * n_sa + ja) * 2
                p01 = (ir * n_sa + ja + 1) * 2
                p10 = ((ir + 1) * n_sa + ja) * 2
                p11 = ((ir + 1) * n_sa + ja + 1) * 2
                pf.extend([[p00, p10, p11], [p00, p11, p01]])
                pf.extend([[p00 + 1, p01 + 1, p11 + 1], [p00 + 1, p11 + 1, p10 + 1]])
            # Stitch radial slit side walls so every sun-slit has crisp 3D metal thickness!
            for ja_edge, flip in ((0, False), (n_sa - 1, True)):
                pe0 = (ir * n_sa + ja_edge) * 2
                pe1 = ((ir + 1) * n_sa + ja_edge) * 2
                if not flip:
                    pf.extend([[pe0, pe0 + 1, pe1 + 1], [pe0, pe1 + 1, pe1]])
                else:
                    pf.extend([[pe0, pe1, pe1 + 1], [pe0, pe1 + 1, pe0 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=pv, faces=pf, process=False), mat_plat if sec_i % 2 == 0 else mat_gold, crease_deg=30.0)

    # Central Aegis Keyhole Ring Boss + Recessed Cyan Energy Ring
    boss_ring = trimesh.creation.annulus(r_min=0.052, r_max=0.125, height=0.034, sections=40)
    boss_ring.apply_translation([0.0, 0.02, 0.068])
    b.add_mesh(boss_ring, mat_gold, crease_deg=32.0)

    cyan_ring = trimesh.creation.annulus(r_min=0.036, r_max=0.054, height=0.026, sections=32)
    cyan_ring.apply_translation([0.0, 0.02, 0.066])
    b.add_mesh(cyan_ring, mat_cyan)

    # Quilted rear leather arm-pad + golden spine brace + hollow golden buckle & cord-wrapped grip bar (`Z = 0.000m`)!
    add_shield_interior_rig(b, "shd_12", "pointed_oval_sunburst", 0.64, 0.96, 0.065, mat_iron_trim=mat_gold, mat_leather=mat_leather, is_scifi=False)
    return b


def build_wooden_shield(item: dict) -> MultiMatGLBBuilder:
    """
    Hero Starter Shield `shd_01` (*Hatch Cover* — Renn's iconic Ebb 1 round oak targe):
      - 6 individually sculpted 3D cambered weathered-oak planks across the convex `+Z` front face
        (warm heartwood & aged-oak plank alternation, deep chamfered V-seams, `env_heavy_wood` grain normals).
      - Heavy forged wrought-iron tire rim with 16 domed perimeter rivets + 4 cardinal iron rim-clasp plates.
      - Stepped hammered-steel central Umbo Boss: scalloped 8-bolt iron flange collar + deep-drawn dome + central finial stud.
      - Complete `-Z` concave oak interior with riveted iron cross-battens & flush `Z = 0.000m` dual leather forearm straps!
    """
    sid = "shd_01"
    w, h, curv, rim_t = 0.62, 0.62, 0.16, 0.028
    b = MultiMatGLBBuilder("shd_01_Wooden_Shield")

    mat_oak_a = MatSpec("WoodenOakHeartwood", [0.52, 0.36, 0.22, 1.0], 0.05, 0.72, tex_set="env_heavy_wood", use_albedo_tex=False, normal_scale=0.68)
    mat_oak_b = MatSpec("WoodenOakAged", [0.43, 0.29, 0.17, 1.0], 0.05, 0.78, tex_set="env_heavy_wood", use_albedo_tex=False, normal_scale=0.72)
    mat_seam = MatSpec("WoodenPlankGroove", [0.09, 0.06, 0.04, 1.0], 0.04, 0.92, tex_set=None)
    mat_rim_iron = MatSpec("WoodenForgedTireRim", [0.40, 0.44, 0.49, 1.0], 0.88, 0.30, tex_set="mat_forged_steel", normal_scale=0.40)
    mat_umbo_steel = MatSpec("WoodenHammeredUmbo", [0.56, 0.60, 0.66, 1.0], 0.92, 0.22, tex_set="mat_forged_steel", normal_scale=0.32)
    mat_strap = MatSpec("WoodenHarnessLeather", [0.24, 0.17, 0.13, 1.0], 0.10, 0.72, tex_set="mat_aged_leather_mail")

    # 1. Six Individually Sculpted 3D Cambered Oak Planks across the `+Z` Convex Face (`x ∈ [-r_in, +r_in]`)!
    r_disc = w * 0.5 * 0.90  # 0.279m inner oak disc radius inside steel tire rim
    plank_edges = np.linspace(-r_disc, +r_disc, 7)
    gap = 0.0028
    for p_idx in range(6):
        x_lo = float(plank_edges[p_idx]) + (gap if p_idx > 0 else 0.0)
        x_hi = float(plank_edges[p_idx + 1]) - (gap if p_idx < 5 else 0.0)
        xs_p = np.linspace(x_lo, x_hi, 7)
        n_yp = 26
        pv, pf = [], []
        plank_relief_z = 0.0022 if (p_idx % 2 == 0) else 0.0
        for ix, xv in enumerate(xs_p):
            u_plank = (ix / (len(xs_p) - 1)) * 2.0 - 1.0  # -1 left plank bevel -> 0 plank crown -> +1 right plank bevel
            chamfer_z = 0.0052 * (1.0 - (u_plank ** 4)) - 0.0035 * (u_plank ** 6)
            y_lim = math.sqrt(max(0.0004, r_disc * r_disc - min(abs(xv), r_disc * 0.995) ** 2))
            ys_p = np.linspace(-y_lim, +y_lim, n_yp)
            for yv in ys_p:
                rf2 = min(1.0, (xv * xv + yv * yv) / (r_disc * r_disc))
                dome_z = curv * 0.42 * (1.0 - rf2 * 0.82)
                zf = dome_z + 0.011 + chamfer_z + plank_relief_z
                zb = dome_z - 0.006
                pv.extend([[xv, yv, zf], [xv, yv, zb]])
        stride = n_yp * 2
        for ix in range(len(xs_p) - 1):
            for iy in range(n_yp - 1):
                p00 = ix * stride + iy * 2
                p01 = ix * stride + (iy + 1) * 2
                p10 = (ix + 1) * stride + iy * 2
                p11 = (ix + 1) * stride + (iy + 1) * 2
                # +Z outward front normal: (p10 - p00) is +X, (p01 - p00) is +Y -> +X x +Y = +Z!
                pf.extend([[p00, p10, p11], [p00, p11, p01]])
                pf.extend([[p00 + 1, p01 + 1, p11 + 1], [p00 + 1, p11 + 1, p10 + 1]])
        # Stitch left & right chamfered plank V-groove side walls so every seam has real 3D shadow depth!
        for ix_e, flip in ((0, True), (len(xs_p) - 1, False)):
            for iy in range(n_yp - 1):
                pe0 = ix_e * stride + iy * 2
                pe1 = ix_e * stride + (iy + 1) * 2
                if not flip:
                    pf.extend([[pe0, pe0 + 1, pe1 + 1], [pe0, pe1 + 1, pe1]])
                else:
                    pf.extend([[pe0, pe1, pe1 + 1], [pe0, pe1 + 1, pe0 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=pv, faces=pf, process=False), mat_oak_a if p_idx % 2 == 0 else mat_oak_b, crease_deg=36.0)

    # Curved dark backing seal strips following the exact convex dome behind the 5 V-grooves (ZERO straight-bar protrusion!)
    for s_idx in range(1, 6):
        sx_g = float(plank_edges[s_idx])
        y_lg = math.sqrt(max(0.001, r_disc * r_disc - sx_g * sx_g)) * 0.96
        ys_seal = np.linspace(-y_lg, +y_lg, 14)
        sv_g, sf_g = [], []
        for y_s in ys_seal:
            rf2_s = min(1.0, (sx_g * sx_g + y_s * y_s) / (r_disc * r_disc))
            dz_s = curv * 0.42 * (1.0 - rf2_s * 0.82)
            sv_g.extend([
                [sx_g - 0.0045, y_s, dz_s + 0.0072],
                [sx_g + 0.0045, y_s, dz_s + 0.0072],
                [sx_g + 0.0045, y_s, dz_s - 0.0040],
                [sx_g - 0.0045, y_s, dz_s - 0.0040],
            ])
        for k_s in range(len(ys_seal) - 1):
            a_s, c_s = k_s * 4, (k_s + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                sf_g.extend([[a_s + i0, c_s + i1, c_s + i0], [a_s + i0, a_s + i1, c_s + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=sv_g, faces=sf_g, process=False), mat_seam)

    # 2. Heavy Forged Wrought-Iron Tire Rim (`rf = 0.87 .. 1.01`) + 16 Domed Rim Rivets + 4 Cardinal Rim Clasps!
    n_ang = 56
    angs = np.linspace(0, 2 * math.pi, n_ang, endpoint=False)
    thickness = 0.024
    rv, rf_faces = [], []
    for a in angs:
        ox, oy = shield_outline_radius("round_targe", float(a), w, h)
        rv.extend([
            [ox * 0.87, oy * 0.87, thickness * 0.5 + rim_t * 0.52],
            [ox * 1.01, oy * 1.01, thickness * 0.40],
            [ox * 1.01, oy * 1.01, -thickness * 0.65],
            [ox * 0.87, oy * 0.87, -thickness * 0.5 - rim_t * 0.22],
        ])
    for k in range(n_ang):
        kn = (k + 1) % n_ang
        a0, c0 = k * 4, kn * 4
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            rf_faces.extend([[a0 + i0, c0 + i0, c0 + i1], [a0 + i0, c0 + i1, a0 + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=rv, faces=rf_faces, process=False), mat_rim_iron, crease_deg=32.0)

    for rri in range(16):
        ra = (rri + 0.5) * 2.0 * math.pi / 16.0
        ox, oy = shield_outline_radius("round_targe", ra, w, h)
        for z_pos in (thickness * 0.48 + rim_t * 0.42, -thickness * 0.58 - rim_t * 0.12):
            riv = trimesh.creation.icosphere(subdivisions=1, radius=0.011)
            riv.apply_scale([1.0, 1.0, 0.58])
            riv.apply_translation([ox * 0.94, oy * 0.94, z_pos])
            b.add_mesh(riv, mat_umbo_steel, crease_deg=45.0)

    # 4 Forged Iron Radial Clasp Brackets locking the oak planks to the steel rim at N/S/E/W
    for ca_i in range(4):
        ca_ang = ca_i * math.pi * 0.5
        clasp = trimesh.creation.box(extents=[0.036, 0.088, 0.012])
        clasp.apply_transform(trimesh.transformations.rotation_matrix(ca_ang - math.pi * 0.5, [0, 0, 1]))
        clasp.apply_translation([w * 0.39 * math.cos(ca_ang), h * 0.39 * math.sin(ca_ang), 0.032])
        b.add_mesh(clasp, mat_rim_iron, crease_deg=28.0)

    # 3. Stepped Hammered-Steel Central Umbo Boss (`+Z` Front Centerpiece)!
    boss_z = curv * 0.42 + 0.016
    flange = trimesh.creation.annulus(r_min=w * 0.125, r_max=w * 0.255, height=0.016, sections=40)
    flange.apply_translation([0.0, 0.0, boss_z - 0.003])
    b.add_mesh(flange, mat_rim_iron, crease_deg=32.0)

    bevel_collar = trimesh.creation.annulus(r_min=w * 0.115, r_max=w * 0.150, height=0.022, sections=36)
    bevel_collar.apply_translation([0.0, 0.0, boss_z + 0.004])
    b.add_mesh(bevel_collar, mat_umbo_steel, crease_deg=34.0)

    for bri in range(8):
        ba = bri * math.pi / 4.0 + math.pi / 8.0
        riv_b = trimesh.creation.icosphere(subdivisions=1, radius=0.0095)
        riv_b.apply_scale([1.0, 1.0, 0.58])
        riv_b.apply_translation([w * 0.202 * math.cos(ba), w * 0.202 * math.sin(ba), boss_z + 0.007])
        b.add_mesh(riv_b, mat_umbo_steel, crease_deg=45.0)

    cap = trimesh.creation.icosphere(subdivisions=3, radius=w * 0.122)
    cap.apply_scale([1.0, 1.0, 0.58])
    cap.apply_translation([0.0, 0.0, boss_z + 0.008])
    b.add_mesh(cap, mat_umbo_steel, crease_deg=48.0)

    finial_ring = trimesh.creation.annulus(r_min=w * 0.026, r_max=w * 0.052, height=0.016, sections=24)
    finial_ring.apply_translation([0.0, 0.0, boss_z + 0.044])
    b.add_mesh(finial_ring, mat_rim_iron, crease_deg=32.0)

    finial_stud = trimesh.creation.cone(radius=w * 0.032, height=0.024, sections=16)
    finial_stud.apply_translation([0.0, 0.0, boss_z + 0.048])
    b.add_mesh(finial_stud, mat_umbo_steel, crease_deg=32.0)

    # 4. Complete Concave `-Z` Oak Plank + Riveted Iron Cross-Battens + Flush `Z = 0.000m` Dual Leather Straps!
    add_shield_interior_rig(b, sid, "round_targe", w, h, curv, mat_iron_trim=mat_rim_iron, mat_leather=mat_strap, is_scifi=False)
    return b


def build_parametric_shield(item: dict) -> MultiMatGLBBuilder:
    sid = item["id"]
    if sid == "shd_01":
        return build_wooden_shield(item)
    if sid == "shd_12":
        return build_sunstorm_shield(item)

    rec = item["visualRecipe"]
    pal = rec["metalPalette"]
    shape = rec["shieldShape"]
    w = float(rec["width"])
    h = float(rec["height"])
    curv = float(rec["curvature"])
    rim_t = float(rec["rimThickness"])
    spikes = int(rec["spikeCount"])

    b = MultiMatGLBBuilder(f"{sid}_{item['name'].replace(' ', '_')}")

    tex_face = "mat_forged_steel"
    use_alb = False
    if "oak" in rec["reliefMotif"] or "wood" in rec["reliefMotif"] or sid == "shd_01":
        tex_face = "env_heavy_wood"
        use_alb = False  # Use warm oak factor `[0.48, 0.35, 0.22]` + crisp wood grain normal/ORM!
    elif "stone" in rec["reliefMotif"]:
        tex_face = "env_courtyard_stone"
        use_alb = True
    elif "obsidian" in rec["reliefMotif"]:
        tex_face = "mat_dark_obsidian"
    elif "scifi" in shape:
        tex_face = "mat_scifi_root_vault_ceramic"
    elif "skull" in rec["reliefMotif"] or "scutes" in rec["reliefMotif"]:
        tex_face = "mat_bone_chitin"

    mat_face = MatSpec(f"{sid}_Face", hex_to_rgba(pal["primaryHex"]), float(pal["metallic"]), float(pal["roughness"]), tex_set=tex_face, use_albedo_tex=use_alb)
    mat_sec = MatSpec(f"{sid}_Secondary", hex_to_rgba(pal["secondaryHex"]), max(0.2, float(pal["metallic"]) * 0.9), min(0.85, float(pal["roughness"]) + 0.06), tex_set="mat_damascene_steel")
    mat_rim = MatSpec(f"{sid}_Rim", hex_to_rgba(pal["trimHex"]), 0.88, 0.24, tex_set="mat_royal_gold_filigree" if pal["metallic"] > 0.5 else "mat_forged_steel")
    mat_strap = MatSpec(f"{sid}_Straps", [0.24, 0.17, 0.13, 1.0], 0.12, 0.72, tex_set="mat_aged_leather_mail")

    SHIELD_ELEM_COLORS = {
        "fire":   ("#FF4D12", [0.96, 0.26, 0.03]),
        "ice":    ("#5CEBFF", [0.16, 0.86, 1.08]),
        "shock":  ("#4F8BFF", [0.24, 0.62, 1.14]),
        "poison": ("#4CFF6E", [0.22, 1.00, 0.14]),
        "light":  ("#FFF08A", [1.08, 0.96, 0.44]),
        "dark":   ("#BA38FF", [0.76, 0.12, 1.10]),
        "drain":  ("#FF1755", [0.94, 0.08, 0.34]),
    }
    resistances = [str(r).lower() for r in (item.get("resistances") or [])]
    emi_int = float(rec.get("emissiveIntensity", 0.0))
    if resistances:
        emi_int = max(emi_int, 0.95)
    if float(rec.get("emissiveIntensity", 0.0)) <= 0.05 and resistances:
        lead_el = resistances[0]
        sh_hex, sh_rgb = SHIELD_ELEM_COLORS.get(lead_el, ("#40C4FF", [0.18, 0.72, 0.95]))
        mat_emi = MatSpec(f"{sid}_WardEmissive", hex_to_rgba(sh_hex), 0.14, 0.10, emissive=sh_rgb, tex_set=None)
    else:
        mat_emi = MatSpec(
            f"{sid}_Emissive",
            hex_to_rgba(rec.get("emissiveHex", "#FFFFFF")),
            0.16, 0.10,
            emissive=hex_to_rgb(rec.get("emissiveHex", "#000000"), scale=min(1.3, emi_int * 0.6)) if emi_int > 0.05 else [0, 0, 0],
            tex_set=None,
        )

    # 1. Curved convex radial shell (rings r_frac = 0 .. 1, angles 0 .. 2π)
    n_rings = 9
    n_ang = 48
    angs = np.linspace(0, 2 * math.pi, n_ang, endpoint=False)
    thickness = 0.022

    sv, sf = [], []
    # Center front & back vertices
    sv.append([0.0, 0.0, curv * 0.42 + thickness * 0.5])
    sv.append([0.0, 0.0, curv * 0.42 - thickness * 0.5])

    for ir in range(1, n_rings + 1):
        rf = (ir / n_rings) * 0.90  # Inner 90% is shield body; outer 10% is thick raised rim!
        dome_z = curv * 0.42 * (1.0 - rf * rf)
        for a in angs:
            ox, oy = shield_outline_radius(shape, float(a), w, h)
            sv.extend([
                [ox * rf, oy * rf, dome_z + thickness * 0.5],
                [ox * rf, oy * rf, dome_z - thickness * 0.5],
            ])

    # Triangle fan around center (ring 1)
    for k in range(n_ang):
        kn = (k + 1) % n_ang
        c0 = 2 + k * 2
        c1 = 2 + kn * 2
        sf.append([0, c0, c1])
        sf.append([1, c1 + 1, c0 + 1])

    # Quad rings 1 .. n_rings-1
    for ir in range(n_rings - 1):
        base_a = 2 + ir * n_ang * 2
        base_b = 2 + (ir + 1) * n_ang * 2
        for k in range(n_ang):
            kn = (k + 1) % n_ang
            a0, a1 = base_a + k * 2, base_a + kn * 2
            b0, b1 = base_b + k * 2, base_b + kn * 2
            sf.extend([[a0, b0, b1], [a0, b1, a1]])
            sf.extend([[a0 + 1, a1 + 1, b1 + 1], [a0 + 1, b1 + 1, b0 + 1]])

    b.add_mesh(trimesh.Trimesh(vertices=sv, faces=sf, process=False), mat_face, crease_deg=42.0)

    # 2. Raised Beveled Perimeter Rim (`rf = 0.88 .. 1.02`) + Rim Rivets
    rv, rf_faces = [], []
    for a in angs:
        ox, oy = shield_outline_radius(shape, float(a), w, h)
        rv.extend([
            [ox * 0.88, oy * 0.88, thickness * 0.5 + rim_t * 0.45],
            [ox * 1.01, oy * 1.01, thickness * 0.35],
            [ox * 1.01, oy * 1.01, -thickness * 0.65],
            [ox * 0.88, oy * 0.88, -thickness * 0.5 - rim_t * 0.20],
        ])
    for k in range(n_ang):
        kn = (k + 1) % n_ang
        a, c = k * 4, kn * 4
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            rf_faces.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=rv, faces=rf_faces, process=False), mat_rim, crease_deg=32.0)

    # 2B. Heavy Domed Perimeter Rim Rivets (`step_356_shot_2` & `step_177_shot_1`: 14 forged rivets around rim!)
    n_rim_rivets = 14
    for rri in range(n_rim_rivets):
        ra = (rri + 0.5) * 2.0 * math.pi / n_rim_rivets
        ox, oy = shield_outline_radius(shape, ra, w, h)
        for z_side, z_pos in ((+1.0, thickness * 0.45 + rim_t * 0.36), (-1.0, -thickness * 0.58 - rim_t * 0.12)):
            riv = trimesh.creation.icosphere(subdivisions=1, radius=0.0105)
            riv.apply_scale([1.0, 1.0, 0.55])
            riv.apply_translation([ox * 0.945, oy * 0.945, z_pos])
            b.add_mesh(riv, mat_sec if z_side > 0 else mat_rim, crease_deg=45.0)

    # 2C. Exterior Curved 3D Oak Plank Seams on Hatch Cover (`shd_01` — matches `step_356_shot_2` stowed shield!)
    if "oak" in rec["reliefMotif"] or "wood" in rec["reliefMotif"] or sid == "shd_01":
        mat_seam = MatSpec(f"{sid}_PlankSeam", [0.08, 0.05, 0.03, 1.0], 0.05, 0.92, tex_set=None, double_sided=True)
        for px_frac in (-0.56, -0.28, 0.0, +0.28, +0.56):
            sx_seam = px_frac * w * 0.42
            max_y = h * 0.42 * math.sqrt(max(0.04, 1.0 - (px_frac * 0.96) ** 2))
            ys_sm = np.linspace(-max_y, +max_y, 14)
            gv_f, gf_f = [], []
            for yv in ys_sm:
                rf2 = min(0.85, (sx_seam / (w * 0.5)) ** 2 + (yv / (h * 0.5)) ** 2)
                zf = curv * 0.42 * (1.0 - rf2) + thickness * 0.5 + 0.0055
                gv_f.extend([[sx_seam - 0.0045, yv, zf], [sx_seam + 0.0045, yv, zf]])
            for k in range(len(ys_sm) - 1):
                a, c = k * 2, (k + 1) * 2
                gf_f.extend([[a, c + 1, a + 1], [a, c, c + 1]])
            b.add_mesh(trimesh.Trimesh(vertices=gv_f, faces=gf_f, process=False), mat_seam)

    # 3. Central Shield Boss & Heraldic Reliefs
    boss_z = curv * 0.42 + thickness * 0.5
    if sid == "shd_01":
        # Hatch Cover (`step_356_shot_2`): Wide riveted forged-iron umbo flange ring + stepped central iron boss!
        flange = trimesh.creation.annulus(r_min=w * 0.13, r_max=w * 0.25, height=0.016, sections=36)
        flange.apply_translation([0.0, 0.0, boss_z - 0.004])
        b.add_mesh(flange, mat_rim, crease_deg=32.0)
        for bri in range(8):
            ba = bri * math.pi / 4.0
            riv_b = trimesh.creation.icosphere(subdivisions=1, radius=0.0085)
            riv_b.apply_scale([1.0, 1.0, 0.55])
            riv_b.apply_translation([w * 0.195 * math.cos(ba), w * 0.195 * math.sin(ba), boss_z + 0.006])
            b.add_mesh(riv_b, mat_sec, crease_deg=45.0)
        cap = trimesh.creation.icosphere(subdivisions=2, radius=w * 0.125)
        cap.apply_scale([1.0, 1.0, 0.52])
        cap.apply_translation([0.0, 0.0, boss_z + 0.006])
        b.add_mesh(cap, mat_rim, crease_deg=45.0)
        knob = trimesh.creation.cylinder(radius=w * 0.045, height=0.018, sections=20)
        knob.apply_translation([0.0, 0.0, boss_z + 0.036])
        b.add_mesh(knob, mat_sec, crease_deg=32.0)
    elif sid == "shd_18":
        # Ensign Board: Concentric stepped rings + 5-point embossed star boss!
        mid_ring = trimesh.creation.annulus(r_min=w * 0.24, r_max=w * 0.36, height=0.018, sections=40)
        mid_ring.apply_translation([0.0, 0.0, boss_z * 0.68])
        b.add_mesh(mid_ring, mat_sec)
        for p_i in range(5):
            pa = p_i * 2.0 * math.pi / 5.0 + math.pi * 0.5
            ray = trimesh.creation.cone(radius=0.028, height=0.095, sections=4)
            ray.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
            ray.apply_transform(trimesh.transformations.rotation_matrix(pa - math.pi * 0.5, [0, 0, 1]))
            ray.apply_translation([0.0, 0.0, boss_z + 0.008])
            b.add_mesh(ray, mat_sec, crease_deg=25.0)
    elif "skull" in rec["reliefMotif"] or "cranium" in rec["reliefMotif"]:
        # Cycle 06 Fierce Predatory Angular Wyvern / Dragon Skull (`shd_25` *Leviathan Scale* & `shd_05` *Osseous*)!
        # Zero spherical `icosphere` egg & zero round circle eyes:
        #   - Angular V-tapered draconic cranium & maxilla loft with razor sagittal snout ridge & zygomatic cheek-spurs
        #   - Menacing 42° (`0.733 rad`) inward-raked supraorbital brow-horns casting deep shadow over slanted triangular eye-slits
        #   - Glowing vertical slit-pupils + flared oblique nostrils + snarling hinged V-mandible + 10 interlocking curved fangs!
        is_leviathan = sid == "shd_25" or "dragon" in rec["reliefMotif"]
        mat_ivory = MatSpec(
            f"{sid}_WyvernBone",
            [0.74, 0.66, 0.56, 1.0] if is_leviathan else [0.85, 0.81, 0.72, 1.0],
            0.14 if is_leviathan else 0.08,
            0.48 if is_leviathan else 0.46,
            tex_set="mat_bone_chitin",
            normal_scale=0.38,
        )
        mat_fang = MatSpec(
            f"{sid}_PredatorFang",
            [0.92, 0.88, 0.78, 1.0],
            0.10,
            0.22,  # Polished enamel fangs!
            tex_set=None,
        )
        mat_socket = MatSpec(f"{sid}_EyeSocket", [0.03, 0.03, 0.04, 1.0], 0.08, 0.92, tex_set=None)
        sc_d = 1.08 if is_leviathan else 0.98

        # On `shd_05` (*Osseous*), add an 8-ring dome-conforming charred-ossuary medallion behind the pale skull & ribs so ivory pops cleanly!
        if not is_leviathan:
            mat_ossuary = MatSpec(f"{sid}_OssuaryShadow", [0.18, 0.16, 0.14, 1.0], 0.14, 0.78, tex_set="mat_dark_obsidian", normal_scale=0.22)
            bv_o, bf_o = [[0.0, 0.0, curv * 0.42 + thickness * 0.5 + 0.0055]], []
            n_oa = 32
            rfs_o = np.linspace(0.10, 0.62, 8)
            for ir_o, rf_o in enumerate(rfs_o):
                taper_o = 0.0055 if ir_o < len(rfs_o) - 1 else 0.0015
                dz_o = curv * 0.42 * (1.0 - float(rf_o * rf_o)) + thickness * 0.5 + taper_o
                for ka_o in range(n_oa):
                    ao = ka_o * 2.0 * math.pi / n_oa
                    ox_o, oy_o = shield_outline_radius(shape, ao, w, h)
                    bv_o.append([ox_o * float(rf_o), oy_o * float(rf_o), dz_o])
            for ka_o in range(n_oa):
                kan = (ka_o + 1) % n_oa
                bf_o.append([0, 1 + ka_o, 1 + kan])
                for ir_o in range(len(rfs_o) - 1):
                    r0 = 1 + ir_o * n_oa
                    r1 = 1 + (ir_o + 1) * n_oa
                    bf_o.extend([[r0 + ka_o, r1 + ka_o, r1 + kan], [r0 + ka_o, r1 + kan, r0 + kan]])
            b.add_mesh(trimesh.Trimesh(vertices=bv_o, faces=bf_o, process=False), mat_ossuary, crease_deg=36.0)

        # 1. Angular Faceted Wyvern Cranium + V-Tapered Reptilian Maxilla Snout (`y = -0.068 .. +0.205`)!
        ys_sk = np.linspace(-0.068 * sc_d, +0.205 * sc_d, 22)
        n_arc_sk = 15  # odd count so index 7 is the razor-sharp central sagittal snout ridge (`u = 0`)!
        sk_v, sk_f = [], []
        for isk, yk in enumerate(ys_sk):
            tk = isk / (len(ys_sk) - 1)  # 0 at sharp V-snout tip -> 1 at swept occipital crest
            # Width profile: narrow V-tapered snout (`tk < 0.48`) flaring sharply at zygomatic temporal cheek-horns (`tk ~ 0.72`)!
            if tk < 0.52:
                u_s = tk / 0.52
                w_sk = (0.034 + 0.062 * (u_s ** 1.18)) * sc_d
            else:
                u_c = (tk - 0.52) / 0.48
                zyg = 1.0 + 0.22 * math.exp(-(((u_c - 0.36) / 0.20) ** 2))
                w_sk = 0.096 * sc_d * zyg * math.sqrt(max(0.05, 1.0 - 0.88 * (u_c ** 2.4)))

            # Dorsal sagittal ridge protrudes aggressively along snout (`tk ~ 0.20..0.55`) then sweeps back into shield
            z_keel = boss_z + (0.098 * math.sin(min(1.0, tk * 1.15 + 0.14) * math.pi * 0.86) + 0.022 * (1.0 - tk)) * sc_d
            z_base_sk = boss_z - 0.004
            # Deep lateral eye-orbit hollow (`tk ∈ [0.54, 0.74]`) tucked beneath the 42° brow-horns!
            orbit_hollow = 0.028 * math.exp(-(((tk - 0.63) / 0.09) ** 2)) * sc_d

            for jsk in range(n_arc_sk):
                u_a = (jsk / (n_arc_sk - 1)) * 2.0 - 1.0  # -1 left jaw/cheek -> 0 sharp sagittal snout ridge -> +1 right
                au = abs(u_a)
                xk = np.sign(u_a) * (au ** 0.88) * w_sk
                # Angular faceted dragon skull cross-section: sharp central dorsal keel (`1 - 0.52*au`) + concave orbital/maxillary side walls!
                keel_profile = (1.0 - 0.46 * au) * (math.cos(au * math.pi * 0.49) ** 0.78)
                orb_indent = orbit_hollow * math.exp(-(((au - 0.56) / 0.22) ** 2))
                zk_front = max(z_base_sk + 0.008, z_base_sk + (z_keel - z_base_sk) * keel_profile - orb_indent)
                sk_v.append([xk, yk, zk_front])
                sk_v.append([xk * 0.88, yk, z_base_sk])

        st_sk = n_arc_sk * 2
        for isk in range(len(ys_sk) - 1):
            for jsk in range(n_arc_sk - 1):
                a0, a1 = isk * st_sk + jsk * 2, isk * st_sk + (jsk + 1) * 2
                c0, c1 = (isk + 1) * st_sk + jsk * 2, (isk + 1) * st_sk + (jsk + 1) * 2
                # +Z outward front normal (`(a1-a0)` is +X, `(c0-a0)` is +Y -> +X x +Y = +Z!)
                sk_f.extend([[a0, a1, c1], [a0, c1, c0]])
                sk_f.extend([[a0 + 1, c0 + 1, c1 + 1], [a0 + 1, c1 + 1, a1 + 1]])
            for j_edge, flip in ((0, True), (n_arc_sk - 1, False)):
                ae, ce = isk * st_sk + j_edge * 2, (isk + 1) * st_sk + j_edge * 2
                if flip:
                    sk_f.extend([[ae, ce, ce + 1], [ae, ce + 1, ae + 1]])
                else:
                    sk_f.extend([[ae, ae + 1, ce + 1], [ae, ce + 1, ce]])
        # Cap bottom snout lip & top occipital crest
        for jsk in range(n_arc_sk - 1):
            b0, b1 = jsk * 2, (jsk + 1) * 2
            t0, t1 = (len(ys_sk) - 1) * st_sk + jsk * 2, (len(ys_sk) - 1) * st_sk + (jsk + 1) * 2
            sk_f.extend([[b0, b0 + 1, b1 + 1], [b0, b1 + 1, b1], [t0, t1, t1 + 1], [t0, t1 + 1, t0 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=sk_v, faces=sk_f, process=False), mat_ivory, crease_deg=26.0)

        # 5 Serrated Dorsal Snout-Bridge Bone Scutes stepping aggressively up the sagittal nasal ridge!
        for sci_d in range(5):
            ts_d = sci_d / 4.0
            sy_sc = (-0.025 + 0.145 * ts_d) * sc_d
            sz_sc = boss_z + (0.092 + 0.018 * math.sin(ts_d * math.pi)) * sc_d
            scute_fin = trimesh.creation.cone(radius=0.011 * sc_d, height=0.028 * sc_d, sections=4)
            scute_fin.apply_transform(trimesh.transformations.rotation_matrix(-0.48, [1, 0, 0]))
            scute_fin.apply_translation([0.0, sy_sc, sz_sc])
            b.add_mesh(scute_fin, mat_rim, crease_deg=22.0)

        # 2. Menacing `42°` (`0.733 rad`) Inward-Raked Armored Supraorbital Brow-Horns + Slanted Triangular Eye-Slits!
        # Notice the sign of rotation: inner nasal glabella (`x -> 0`) plunges LOW (`y = 0.072`), outer temporal horn sweeps HIGH (`y = 0.142`)!
        scowl_rad = math.radians(42.0)
        for sign in (-1.0, 1.0):
            # Sculpted wedge-shaped armored supraorbital brow ridge overhanging +22mm in +Z to cast shadow over the eye!
            brow_v = np.array([
                [-0.044, -0.008, -0.012], [+0.048, -0.006, -0.012],
                [+0.054, +0.011, +0.018], [-0.040, +0.009, +0.022],
                [-0.044, +0.014, -0.012], [+0.048, +0.016, -0.012],
            ], dtype=np.float32) * sc_d
            brow_f = np.array([
                [0, 1, 2], [0, 2, 3], [3, 2, 5], [3, 5, 4],
                [4, 5, 1], [4, 1, 0], [0, 3, 4], [1, 5, 2],
            ], dtype=np.int64)
            m_brow = trimesh.Trimesh(vertices=brow_v, faces=brow_f, process=False)
            if sign < 0:
                m_brow.vertices[:, 0] *= -1.0
                m_brow.faces = m_brow.faces[:, ::-1]
            # +sign * 42° around Z tilts inner end DOWN toward snout bridge & outer end UP toward horn!
            m_brow.apply_transform(trimesh.transformations.rotation_matrix(sign * scowl_rad, [0, 0, 1]))
            m_brow.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.26, [0, 1, 0]))
            m_brow.apply_translation([sign * 0.052 * sc_d, 0.112 * sc_d, boss_z + 0.088 * sc_d])
            b.add_mesh(m_brow, mat_rim, crease_deg=22.0)

            # Slanted Triangular Predator Eye-Slit Cavity (`42°` angry rake tucked right under the brow overhang!)
            eye_tri = trimesh.creation.cylinder(radius=0.024 * sc_d, height=0.022, sections=3)
            eye_tri.apply_scale([1.45, 0.56, 1.0])
            eye_tri.apply_transform(trimesh.transformations.rotation_matrix(sign * scowl_rad, [0, 0, 1]))
            eye_tri.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.34, [0, 1, 0]))
            eye_tri.apply_translation([sign * 0.048 * sc_d, 0.088 * sc_d, boss_z + 0.074 * sc_d])
            b.add_mesh(eye_tri, mat_socket, crease_deg=20.0)

            # Razor-Sharp Vertical Reptilian Slit-Pupil (`shd_25` glowing molten ember; `shd_05` deep bone-amber glint)!
            mat_pupil = mat_emi if (is_leviathan and emi_int > 0.05) else MatSpec(
                f"{sid}_AmberSlit", [0.85, 0.32, 0.06, 1.0], 0.10, 0.12, emissive=[0.55, 0.14, 0.02], tex_set=None
            )
            slit_p = make_octahedron(radius=0.011 * sc_d)
            slit_p.apply_scale([0.28, 1.15, 0.45])  # Vertical razor cat/dragon slit-pupil!
            slit_p.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.16, [0, 0, 1]))
            slit_p.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.34, [0, 1, 0]))
            slit_p.apply_translation([sign * 0.047 * sc_d, 0.087 * sc_d, boss_z + 0.085 * sc_d])
            b.add_mesh(slit_p, mat_pupil, crease_deg=20.0)

            # Flared Oblique Reptilian Nostril Slits near the sharp V-snout tip!
            nostril = trimesh.creation.box(extents=[0.008 * sc_d, 0.022 * sc_d, 0.018])
            nostril.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.45, [0, 0, 1]))
            nostril.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.38, [0, 1, 0]))
            nostril.apply_translation([sign * 0.021 * sc_d, -0.026 * sc_d, boss_z + 0.078 * sc_d])
            b.add_mesh(nostril, mat_socket, crease_deg=20.0)

            # Sharp Zygomatic Cheek-Spike jutting outward below the temporal arch
            cheek_sp = trimesh.creation.cone(radius=0.015 * sc_d, height=0.058 * sc_d, sections=5)
            cheek_sp.apply_transform(trimesh.transformations.rotation_matrix(sign * 1.15, [0, 1, 0]))
            cheek_sp.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.35, [0, 0, 1]))
            cheek_sp.apply_translation([sign * 0.088 * sc_d, 0.072 * sc_d, boss_z + 0.036 * sc_d])
            b.add_mesh(cheek_sp, mat_ivory, crease_deg=24.0)

        # 3. Snarling Hinged V-Prow Lower Dragon Mandible Loft + Pitch-Dark Maw + 10 Interlocking Curved Predator Fangs!
        maw_core = trimesh.creation.cylinder(radius=0.046 * sc_d, height=0.046 * sc_d, sections=6)
        maw_core.apply_scale([0.92, 1.35, 1.0])
        maw_core.apply_translation([0.0, -0.076 * sc_d, boss_z + 0.036 * sc_d])
        b.add_mesh(maw_core, mat_socket, crease_deg=28.0)

        # Sleek V-Tapered Reptilian Mandibular Arch (curves from left jaw hinge -> razor V-symphysis chin -> right jaw hinge!)
        jv_m, jf_m = [], []
        n_jm = 13  # odd count so index 6 (`uj = 0`) is the razor-sharp V-chin prow!
        for kjm in range(n_jm):
            uj = (kjm / (n_jm - 1)) * 2.0 - 1.0  # -1 left hinge -> 0 sharp V-chin -> +1 right hinge
            auj = abs(uj)
            jx_c = uj * 0.056 * sc_d
            jy_c = (-0.116 + 0.082 * (auj ** 1.35)) * sc_d
            jz_c = boss_z + (0.068 - 0.040 * (auj ** 1.45)) * sc_d
            thk_y = (0.015 - 0.004 * auj) * sc_d
            thk_z = (0.016 - 0.005 * auj) * sc_d
            jv_m.extend([
                [jx_c, jy_c + thk_y * 0.55, jz_c + thk_z * 0.35],   # Alveolar gum ridge
                [jx_c * 1.04, jy_c - thk_y * 0.45, jz_c + thk_z],   # Sharp outer V-bevel keel!
                [jx_c, jy_c - thk_y * 1.05, jz_c - thk_z * 0.45],   # Ventral gular chin edge
                [jx_c * 0.84, jy_c + thk_y * 0.20, jz_c - thk_z],   # Inner lingual wall
            ])
        for kjm in range(n_jm - 1):
            a_m, c_m = kjm * 4, (kjm + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                jf_m.extend([[a_m + i0, a_m + i1, c_m + i1], [a_m + i0, c_m + i1, c_m + i0]])
        b.add_mesh(trimesh.Trimesh(vertices=jv_m, faces=jf_m, process=False), mat_ivory, crease_deg=26.0)

        chin_sp = trimesh.creation.cone(radius=0.015 * sc_d, height=0.042 * sc_d, sections=4)
        chin_sp.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.62, [1, 0, 0]))
        chin_sp.apply_translation([0.0, -0.124 * sc_d, boss_z + 0.066 * sc_d])
        b.add_mesh(chin_sp, mat_rim if is_leviathan else mat_ivory, crease_deg=24.0)

        def _make_curved_fang(rad_f: float, len_f: float, point_down: bool, in_tilt: float) -> trimesh.Trimesh:
            fv_c, ff_c = [], []
            th_fc = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            dir_y = -1.0 if point_down else +1.0
            for ifc in range(7):
                tfc = ifc / 6.0
                fx_i = in_tilt * 0.008 * (tfc ** 1.8)
                fy_i = dir_y * len_f * tfc
                fz_i = -0.009 * (tfc ** 1.9)  # Curves fiercely inward toward throat!
                rf_i = rad_f * ((1.0 - tfc * 0.94) ** 0.76)
                for afc in th_fc:
                    fv_c.append([fx_i + rf_i * math.cos(afc), fy_i, fz_i + rf_i * math.sin(afc)])
            for ifc in range(6):
                for jfc in range(8):
                    jfcn = (jfc + 1) % 8
                    a0, a1 = ifc * 8 + jfc, ifc * 8 + jfcn
                    c0, c1 = (ifc + 1) * 8 + jfc, (ifc + 1) * 8 + jfcn
                    if point_down:
                        ff_c.extend([[a0, a1, c1], [a0, c1, c0]])
                    else:
                        ff_c.extend([[a0, c0, c1], [a0, c1, a1]])
            return trimesh.Trimesh(vertices=fv_c, faces=ff_c, process=False)

        # 6 Upper Maxillary Curved Predator Fangs along the V-snout (including 2 massive Sabre-Canines!)
        upper_fang_specs = [
            (-0.013, -0.064, 0.088, 0.0065, 0.030),
            (+0.013, -0.064, 0.088, 0.0065, 0.030),
            (-0.032, -0.056, 0.080, 0.0092, 0.046),  # Left giant sabre-canine!
            (+0.032, -0.056, 0.080, 0.0092, 0.046),  # Right giant sabre-canine!
            (-0.050, -0.042, 0.064, 0.0072, 0.034),
            (+0.050, -0.042, 0.064, 0.0072, 0.034),
        ]
        for fx_u, fy_u, fz_u, fr_u, fl_u in upper_fang_specs:
            fm_u = _make_curved_fang(fr_u * sc_d, fl_u * sc_d, point_down=True, in_tilt=-np.sign(fx_u))
            fm_u.apply_translation([fx_u * sc_d, fy_u * sc_d, boss_z + fz_u * sc_d])
            b.add_mesh(fm_u, mat_fang, crease_deg=32.0)

        # 4 Lower Mandibular Curved Fangs jutting upward into the upper diastema gaps (`6 + 4 = 10` interlocking fangs!)
        lower_fang_specs = [
            (-0.022, -0.104, 0.072, 0.0078, 0.038),
            (+0.022, -0.104, 0.072, 0.0078, 0.038),
            (-0.041, -0.094, 0.062, 0.0068, 0.030),
            (+0.041, -0.094, 0.062, 0.0068, 0.030),
        ]
        for fx_l, fy_l, fz_l, fr_l, fl_l in lower_fang_specs:
            fm_l = _make_curved_fang(fr_l * sc_d, fl_l * sc_d, point_down=False, in_tilt=-np.sign(fx_l))
            fm_l.apply_translation([fx_l * sc_d, fy_l * sc_d, boss_z + fz_l * sc_d])
            b.add_mesh(fm_l, mat_fang, crease_deg=32.0)

        # 4. Heavy Swept Multi-Ridge Wyvern Crown Horns + Segmented Vertebral Column & 6 Beveled 3D Rib-Blades!
        for sign in (-1.0, 1.0):
            n_hs_s = 16
            hv_s, hf_s = [], []
            th_hs = np.linspace(0, 2 * math.pi, 12, endpoint=False)
            for ih in range(n_hs_s):
                th_t = ih / (n_hs_s - 1)
                hx_c = sign * (0.064 + (0.155 if is_leviathan else 0.130) * (th_t ** 0.86))
                hy_c = 0.135 + (0.175 if is_leviathan else 0.140) * (th_t ** 1.12)
                hz_c = boss_z + 0.042 + 0.022 * math.sin(th_t * math.pi * 0.85) - 0.028 * (th_t ** 1.6)
                hr_c = (0.038 if is_leviathan else 0.032) * ((1.0 - th_t * 0.95) ** 0.80) * (1.0 + 0.09 * math.sin(th_t * 22.0))
                for ah in th_hs:
                    keel_h = 1.0 + 0.18 * math.cos(2.0 * ah)
                    hv_s.append([hx_c + hr_c * 0.52 * keel_h * math.cos(ah), hy_c + hr_c * 0.48 * math.sin(ah), hz_c + hr_c * 0.85 * math.sin(ah)])
            for ih in range(n_hs_s - 1):
                for jh in range(12):
                    jhn = (jh + 1) % 12
                    a0, a1 = ih * 12 + jh, ih * 12 + jhn
                    c0, c1 = (ih + 1) * 12 + jh, (ih + 1) * 12 + jhn
                    if sign > 0:
                        hf_s.extend([[a0, c0, c1], [a0, c1, a1]])
                    else:
                        hf_s.extend([[a0, a1, c1], [a0, c1, c0]])
            b.add_mesh(trimesh.Trimesh(vertices=hv_s, faces=hf_s, process=False), mat_rim, crease_deg=36.0)

        # Central segmented cervical vertebrae + 3 pairs of tapered beveled 3D rib-scythes (replaces thin torus loops!)
        for vi_s, vy_s in enumerate((-0.145, -0.195, -0.245)):
            vert_b = make_octahedron(radius=0.022 * (1.0 - 0.12 * vi_s))
            vert_b.apply_scale([1.15, 0.85, 0.70])
            vert_b.apply_translation([0.0, vy_s, boss_z * 0.76 + 0.012])
            b.add_mesh(vert_b, mat_ivory, crease_deg=26.0)
            for sign in (-1.0, 1.0):
                rv_b, rf_b = [], []
                for iri in range(10):
                    tr_b = iri / 9.0
                    ang_rb = tr_b * 1.45
                    rx_c = sign * w * (0.04 + (0.28 - 0.035 * vi_s) * math.sin(ang_rb))
                    ry_c = vy_s + 0.068 * (1.0 - math.cos(ang_rb))
                    rz_c = boss_z * (0.78 - 0.24 * tr_b) + 0.010
                    rw_t = 0.016 * (1.0 - 0.72 * tr_b)
                    rz_t = 0.011 * (1.0 - 0.65 * tr_b)
                    rv_b.extend([
                        [rx_c, ry_c + rw_t, rz_c],
                        [rx_c, ry_c, rz_c + rz_t],
                        [rx_c, ry_c - rw_t, rz_c],
                        [rx_c, ry_c, rz_c - rz_t],
                    ])
                for iri in range(9):
                    a_r, c_r = iri * 4, (iri + 1) * 4
                    for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                        if sign > 0:
                            rf_b.extend([[a_r + i0, c_r + i0, c_r + i1], [a_r + i0, c_r + i1, a_r + i1]])
                        else:
                            rf_b.extend([[a_r + i0, c_r + i1, c_r + i0], [a_r + i0, a_r + i1, c_r + i1]])
                b.add_mesh(trimesh.Trimesh(vertices=rv_b, faces=rf_b, process=False), mat_ivory, crease_deg=30.0)
    elif sid in ("shd_28", "shd_29"):
        # `Tempest` (`shd_28`) & `Drowned Porthole` (`shd_29`) — Bellman / Lamp Court Aegis Reactive Riot Shields!
        # 3 Stacked Angular Ceramic-Titanium Reactive V-Chevron Armor Plates + Recessed Glowing Aegis Conduits!
        mat_conduit_slot = MatSpec(f"{sid}_ConduitTrench", [0.06, 0.07, 0.09, 1.0], 0.55, 0.74, tex_set=None)
        for ci, cy_off in enumerate((+0.19, +0.01, -0.17)):
            span_x = w * (0.37 - 0.035 * ci)
            for sgn in (-1.0, 1.0):
                plate_v = trimesh.creation.box(extents=[span_x, 0.088, 0.018])
                plate_v.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.28, [0, 0, 1]))
                plate_v.apply_translation([sgn * (span_x * 0.52), cy_off + 0.025, boss_z * 0.80 + 0.006])
                b.add_mesh(plate_v, mat_sec, crease_deg=26.0)
                # Recessed glowing cyan (`shd_28`) or crimson (`shd_29`) Aegis plasma conduit channel!
                cond = trimesh.creation.box(extents=[span_x * 0.92, 0.011, 0.016])
                cond.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.28, [0, 0, 1]))
                cond.apply_translation([sgn * (span_x * 0.52), cy_off - 0.026, boss_z * 0.80 + 0.004])
                b.add_mesh(cond, mat_emi, crease_deg=24.0)
        # Upper armored ballistic viewport frame + Hexagonal Aegis Field Projector Core
        vp_frame = trimesh.creation.box(extents=[w * 0.52, 0.042, 0.020])
        vp_frame.apply_translation([0.0, h * 0.28, boss_z * 0.68 + 0.008])
        b.add_mesh(vp_frame, mat_rim, crease_deg=28.0)
        vp_slit = trimesh.creation.box(extents=[w * 0.40, 0.012, 0.022])
        vp_slit.apply_translation([0.0, h * 0.28, boss_z * 0.68 + 0.009])
        b.add_mesh(vp_slit, mat_emi)
        hex_boss = trimesh.creation.annulus(r_min=w * 0.068, r_max=w * 0.145, height=0.024, sections=6)
        hex_boss.apply_translation([0.0, 0.02, boss_z + 0.008])
        b.add_mesh(hex_boss, mat_rim, crease_deg=28.0)
        hex_trench = trimesh.creation.cylinder(radius=w * 0.070, height=0.018, sections=6)
        hex_trench.apply_translation([0.0, 0.02, boss_z + 0.004])
        b.add_mesh(hex_trench, mat_conduit_slot, crease_deg=28.0)
    elif sid == "shd_24":
        # `Basalt Hex` (`shd_24`) — 7-Cell Honeycomb Lamp Court Force-Matrix Shield!
        hex_r = w * 0.115
        hex_offsets = [(0.0, 0.02)] + [
            (hex_r * 1.78 * math.cos(k * math.pi / 3.0), 0.02 + hex_r * 1.78 * math.sin(k * math.pi / 3.0))
            for k in range(6)
        ]
        for hx_c, hy_c in hex_offsets:
            rf2_h = min(0.85, (hx_c / (w * 0.5)) ** 2 + (hy_c / (h * 0.5)) ** 2)
            hz_c = curv * 0.42 * (1.0 - rf2_h) + thickness * 0.5 + 0.006
            h_bezel = trimesh.creation.annulus(r_min=hex_r * 0.66, r_max=hex_r * 0.96, height=0.016, sections=6)
            h_bezel.apply_translation([hx_c, hy_c, hz_c])
            b.add_mesh(h_bezel, mat_rim, crease_deg=28.0)
            h_core = trimesh.creation.cylinder(radius=hex_r * 0.67, height=0.011, sections=6)
            h_core.apply_translation([hx_c, hy_c, hz_c - 0.001])
            b.add_mesh(h_core, mat_emi, crease_deg=28.0)
    elif sid in ("shd_21", "shd_23"):
        # `Maximus` (`shd_21` Imperial Eagle Laurels) & `Relit Lamp` (`shd_23` Rising Phoenix Crest):
        # Layered 10-feather Swept Golden Wing Relief + Central Spine Medallion!
        for sgn in (-1.0, 1.0):
            for fi_w in range(5):
                tf_w = fi_w / 4.0
                feather_b = trimesh.creation.box(extents=[w * (0.34 - 0.045 * fi_w), 0.028, 0.015])
                feather_b.apply_transform(trimesh.transformations.rotation_matrix(sgn * (0.25 + 0.22 * tf_w), [0, 0, 1]))
                feather_b.apply_translation([sgn * w * (0.19 + 0.02 * tf_w), 0.14 - 0.055 * fi_w, boss_z * 0.78 + 0.006])
                b.add_mesh(feather_b, mat_rim, crease_deg=26.0)
        wreath = trimesh.creation.annulus(r_min=w * 0.11, r_max=w * 0.175, height=0.018, sections=28)
        wreath.apply_translation([0.0, 0.03, boss_z + 0.005])
        b.add_mesh(wreath, mat_rim, crease_deg=32.0)
        spine_bar = trimesh.creation.box(extents=[0.038, h * 0.72, 0.018])
        spine_bar.apply_translation([0.0, 0.0, boss_z * 0.74])
        b.add_mesh(spine_bar, mat_sec, crease_deg=28.0)
    elif sid in ("shd_20", "shd_22", "shd_26", "shd_27"):
        # `Cloven` (`shd_20`), `Terrapin` (`shd_22`), `Foundry` (`shd_26` Smelter Grate), `Furnace Grate` (`shd_27` Magma Fissures)!
        umbo_flange = trimesh.creation.annulus(r_min=w * 0.11, r_max=w * 0.19, height=0.016, sections=8)
        umbo_flange.apply_translation([0.0, 0.02, boss_z + 0.002])
        b.add_mesh(umbo_flange, mat_rim, crease_deg=28.0)
        if sid == "shd_22":
            # 6 surrounding hexagonal tortoise carapace scute bevels
            for sci in range(6):
                sa_t = sci * math.pi / 3.0 + math.pi / 6.0
                scute = trimesh.creation.cylinder(radius=w * 0.115, height=0.016, sections=6)
                scute.apply_translation([w * 0.24 * math.cos(sa_t), 0.02 + h * 0.22 * math.sin(sa_t), boss_z * 0.70])
                b.add_mesh(scute, mat_sec, crease_deg=28.0)
        elif sid == "shd_26":
            # 4 Recessed Glowing Molten-Slag Furnace Grates behind Forged Iron Louver Bars + Central Boss Spike!
            for gx_s in (-1.0, 1.0):
                for gy_s in (-0.14, +0.16):
                    ember_bed = trimesh.creation.box(extents=[w * 0.20, 0.095, 0.012])
                    ember_bed.apply_translation([gx_s * w * 0.21, gy_s, boss_z * 0.72 + 0.004])
                    b.add_mesh(ember_bed, mat_emi)
                    for lb_y in (-0.028, 0.0, +0.028):
                        louver = trimesh.creation.box(extents=[w * 0.22, 0.012, 0.018])
                        louver.apply_translation([gx_s * w * 0.21, gy_s + lb_y, boss_z * 0.72 + 0.008])
                        b.add_mesh(louver, mat_rim, crease_deg=28.0)
            c_sp26 = trimesh.creation.cone(radius=w * 0.048, height=0.078, sections=8)
            c_sp26.apply_translation([0.0, 0.02, boss_z + 0.010])
            b.add_mesh(c_sp26, mat_sec, crease_deg=26.0)
        else:
            # `Cloven` & `Furnace Grate`: Branching Recessed Magma / Crimson Energy Fissure Conduits + Gold Chevron Straps!
            for sgn in (-1.0, 1.0):
                for fy_m, ang_m in [(+0.16, 0.52), (-0.02, 0.22), (-0.18, -0.45)]:
                    fiss = trimesh.creation.box(extents=[w * 0.28, 0.012, 0.015])
                    fiss.apply_transform(trimesh.transformations.rotation_matrix(sgn * ang_m, [0, 0, 1]))
                    fiss.apply_translation([sgn * w * 0.19, fy_m, boss_z * 0.76 + 0.005])
                    b.add_mesh(fiss, mat_emi, crease_deg=24.0)
                    guard_plate = trimesh.creation.box(extents=[w * 0.26, 0.024, 0.016])
                    guard_plate.apply_transform(trimesh.transformations.rotation_matrix(sgn * ang_m, [0, 0, 1]))
                    guard_plate.apply_translation([sgn * w * 0.19, fy_m + 0.026, boss_z * 0.76 + 0.006])
                    b.add_mesh(guard_plate, mat_rim, crease_deg=28.0)
    else:
        # Bespoke Mid-Tier Heraldic Shield Reliefs (`shd_02..19` — Cycle 04 Craft Pass!)
        motif = rec["reliefMotif"]
        umbo_flange = trimesh.creation.annulus(r_min=w * 0.120, r_max=w * 0.195, height=0.014, sections=32)
        umbo_flange.apply_translation([0.0, 0.02, boss_z - 0.002])
        b.add_mesh(umbo_flange, mat_rim, crease_deg=32.0)

        boss = trimesh.creation.icosphere(subdivisions=2, radius=w * 0.130)
        boss.apply_scale([1.0, 1.0, 0.46])
        boss.apply_translation([0.0, 0.02, boss_z])
        b.add_mesh(boss, mat_rim, crease_deg=42.0)

        if "gear_teeth" in motif or sid == "shd_03":
            # `shd_03` (*Barrel Head*): 12-tooth forged bronze-iron gear ring around the umbo!
            for gti in range(12):
                ga_t = gti * 2.0 * math.pi / 12.0
                g_tooth = trimesh.creation.box(extents=[0.024, 0.032, 0.018])
                g_tooth.apply_transform(trimesh.transformations.rotation_matrix(ga_t - math.pi * 0.5, [0, 0, 1]))
                g_tooth.apply_translation([w * 0.22 * math.cos(ga_t), 0.02 + w * 0.22 * math.sin(ga_t), boss_z * 0.85])
                b.add_mesh(g_tooth, mat_sec, crease_deg=28.0)
        elif "interlocking_lames" in motif or sid == "shd_08":
            # `shd_08` (*Prime*): 4 Overlapping V-Chevron Knightly Armor Lames riveted across the face!
            for li_s, ly_s in enumerate((+0.18, +0.05, -0.08, -0.21)):
                lw_s = w * (0.38 - 0.05 * li_s)
                for sgn in (-1.0, 1.0):
                    lame_p = trimesh.creation.box(extents=[lw_s, 0.048, 0.016])
                    lame_p.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.22, [0, 0, 1]))
                    lame_p.apply_translation([sgn * lw_s * 0.48, ly_s, boss_z * 0.78 + 0.004])
                    b.add_mesh(lame_p, mat_sec, crease_deg=28.0)
        elif "tri_ward_nodes" in motif or sid == "shd_09":
            # `shd_09` (*Harbour Seal*): 3 Glowing Aegis Ward Pylons linked by gilded bus-bars!
            for wi_s in range(3):
                wa_s = wi_s * 2.0 * math.pi / 3.0 + math.pi * 0.5
                wx_s, wy_s = w * 0.24 * math.cos(wa_s), 0.02 + h * 0.22 * math.sin(wa_s)
                pylon = trimesh.creation.annulus(r_min=0.018, r_max=0.034, height=0.018, sections=6)
                pylon.apply_translation([wx_s, wy_s, boss_z * 0.80 + 0.005])
                b.add_mesh(pylon, mat_rim, crease_deg=28.0)
                if emi_int > 0.05:
                    w_core = make_octahedron(radius=0.018)
                    w_core.apply_scale([1.0, 1.0, 0.55])
                    w_core.apply_translation([wx_s, wy_s, boss_z * 0.80 + 0.010])
                    b.add_mesh(w_core, mat_emi, crease_deg=24.0)
                strut_w = trimesh.creation.box(extents=[0.022, h * 0.22, 0.014])
                strut_w.apply_transform(trimesh.transformations.rotation_matrix(wa_s - math.pi * 0.5, [0, 0, 1]))
                strut_w.apply_translation([wx_s * 0.5, 0.02 + (wy_s - 0.02) * 0.5, boss_z * 0.84])
                b.add_mesh(strut_w, mat_sec, crease_deg=28.0)
        elif "ruby_core" in motif or "silver_filigree" in motif or sid in ("shd_10", "shd_11"):
            # `shd_10` (*Silverlight*) & `shd_11` (*Port Lamp*): Ornate Gothic Cross-Filigree + Prong-Set Centerpiece!
            v_bar = trimesh.creation.box(extents=[0.032, h * 0.76, 0.018])
            v_bar.apply_translation([0.0, 0.0, boss_z * 0.74])
            b.add_mesh(v_bar, mat_rim, crease_deg=28.0)
            h_bar = trimesh.creation.box(extents=[w * 0.74, 0.032, 0.018])
            h_bar.apply_translation([0.0, 0.04, boss_z * 0.74])
            b.add_mesh(h_bar, mat_rim, crease_deg=28.0)
            # 6 Sculpted Golden/Silver Claws cradling the large central Ruby / Sunburst!
            for pri in range(6):
                pa_r = pri * math.pi / 3.0
                claw_r = trimesh.creation.cone(radius=0.012, height=0.042, sections=5)
                claw_r.apply_transform(trimesh.transformations.rotation_matrix(-0.55, [-math.sin(pa_r), math.cos(pa_r), 0.0]))
                claw_r.apply_translation([w * 0.095 * math.cos(pa_r), 0.02 + w * 0.095 * math.sin(pa_r), boss_z + 0.014])
                b.add_mesh(claw_r, mat_rim, crease_deg=26.0)
            if sid == "shd_11":
                ruby_big = make_octahedron(radius=w * 0.095)
                ruby_big.apply_scale([0.88, 1.22, 0.58])
                ruby_big.apply_translation([0.0, 0.02, boss_z + 0.026])
                b.add_mesh(ruby_big, mat_emi, crease_deg=22.0)
        elif "glacial_ice" in motif or sid == "shd_13":
            # `shd_13` (*Hailstone*): 6 Asymmetric Crystalline Glacier Ridges radiating across the ice slab!
            for gi_s in range(6):
                ga_i = gi_s * math.pi / 3.0 + 0.25
                ice_sp = trimesh.creation.cone(radius=0.028, height=w * 0.34, sections=5)
                ice_sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                ice_sp.apply_transform(trimesh.transformations.rotation_matrix(ga_i - math.pi * 0.5, [0, 0, 1]))
                ice_sp.apply_translation([0.0, 0.02, boss_z * 0.85 + 0.008])
                b.add_mesh(ice_sp, mat_emi if gi_s % 2 == 0 else mat_rim, crease_deg=22.0)
        elif "petrified_stone" in motif or sid == "shd_14":
            # `shd_14` (*Bulkhead*): 4 Heavy Riveted Iron Fortress Cross-Straps + Octagonal Bastion Boss!
            for fy_w in (-0.24, -0.08, +0.10, +0.26):
                f_band = trimesh.creation.box(extents=[w * 0.80, 0.030, 0.018])
                rf_w = (fy_w / (h * 0.5)) ** 2
                f_band.apply_translation([0.0, fy_w, curv * 0.42 * (1.0 - rf_w * 0.75) + thickness * 0.5])
                b.add_mesh(f_band, mat_rim, crease_deg=28.0)
            bastion = trimesh.creation.cylinder(radius=w * 0.145, height=0.026, sections=8)
            bastion.apply_translation([0.0, 0.02, boss_z + 0.008])
            b.add_mesh(bastion, mat_sec, crease_deg=28.0)
        elif "iron_maiden" in motif or sid == "shd_17":
            # `shd_17` (*Figurehead's Face*): Gothic Coffin Pavise with Solemn Sculpted Iron Maiden Visage + Barred Lower Grate!
            mask_m = trimesh.creation.icosphere(subdivisions=2, radius=w * 0.125)
            mask_m.apply_scale([0.74, 1.15, 0.48])
            mask_m.apply_translation([0.0, 0.195, boss_z * 0.76 + 0.018])
            b.add_mesh(mask_m, mat_rim, crease_deg=38.0)
            mat_dark_slit = MatSpec(f"{sid}_MaidenSlit", [0.05, 0.05, 0.07, 1.0], 0.1, 0.88, tex_set=None)
            for sgn_m in (-1.0, 1.0):
                m_eye = trimesh.creation.box(extents=[0.022, 0.007, 0.016])
                m_eye.apply_translation([sgn_m * 0.022, 0.210, boss_z * 0.76 + 0.044])
                b.add_mesh(m_eye, mat_dark_slit)
            for gx_m in (-0.048, -0.016, +0.016, +0.048):
                bar_m = trimesh.creation.box(extents=[0.010, 0.15, 0.018])
                bar_m.apply_translation([gx_m, -0.135, boss_z * 0.76 + 0.006])
                b.add_mesh(bar_m, mat_sec, crease_deg=28.0)
        elif "beast_jaws" in motif or sid == "shd_19":
            # `shd_19` (*Gnash*): Upper & Lower Forged Beast-Fang Jaw Arcs biting inward toward a Glowing Bio-Venom Maw & Ring Core!
            venom_ring = trimesh.creation.annulus(r_min=w * 0.056, r_max=w * 0.092, height=0.018, sections=20)
            venom_ring.apply_translation([0.0, 0.02, boss_z + 0.016])
            b.add_mesh(venom_ring, mat_emi, crease_deg=28.0)
            for y_jaw, dir_j in ((+0.15, -1.0), (-0.11, +1.0)):
                jaw_slit = trimesh.creation.box(extents=[0.19, 0.014, 0.014])
                jaw_slit.apply_translation([0.0, y_jaw + (0.018 if dir_j < 0 else -0.018), boss_z * 0.84 + 0.008])
                b.add_mesh(jaw_slit, mat_emi, crease_deg=24.0)
                for fx_j in (-0.09, -0.045, 0.0, +0.045, +0.09):
                    fang_j = trimesh.creation.cone(radius=0.016, height=0.068, sections=5)
                    fang_j.apply_transform(trimesh.transformations.rotation_matrix(dir_j * math.pi * 0.5, [1, 0, 0]))
                    fang_j.apply_translation([fx_j, y_jaw, boss_z * 0.84 + 0.012])
                    b.add_mesh(fang_j, mat_rim, crease_deg=24.0)
        elif "swept_wings" in motif or sid == "shd_16":
            # `shd_16` (*Sternboard of the Constant Anne*): Twin Swept Valkyrie Wing-Blades + Central Glowing Aegis Conduit!
            for sgn in (-1.0, 1.0):
                for wi_e in range(4):
                    w_blade = trimesh.creation.box(extents=[w * (0.32 - 0.04 * wi_e), 0.026, 0.016])
                    w_blade.apply_transform(trimesh.transformations.rotation_matrix(sgn * (0.35 + 0.18 * wi_e), [0, 0, 1]))
                    w_blade.apply_translation([sgn * w * 0.18, 0.12 - 0.055 * wi_e, boss_z * 0.80 + 0.006])
                    b.add_mesh(w_blade, mat_rim, crease_deg=26.0)
            cond_e = trimesh.creation.box(extents=[0.014, h * 0.62, 0.020])
            cond_e.apply_translation([0.0, 0.0, boss_z * 0.78 + 0.005])
            b.add_mesh(cond_e, mat_emi, crease_deg=26.0)
        else:
            # Classic Heraldic Crossed Reinforcement Bars + Chevron Gussets (`shd_02`, `shd_04`, `shd_06`, `shd_07`, `shd_15`)!
            v_bar = trimesh.creation.box(extents=[0.034, h * 0.74, 0.018])
            v_bar.apply_translation([0.0, 0.0, boss_z * 0.72])
            b.add_mesh(v_bar, mat_sec, crease_deg=30.0)
            h_bar = trimesh.creation.box(extents=[w * 0.74, 0.034, 0.018])
            h_bar.apply_translation([0.0, 0.04, boss_z * 0.72])
            b.add_mesh(h_bar, mat_sec, crease_deg=30.0)
            if "norse" in motif or sid in ("shd_06", "shd_15"):
                knot_r = trimesh.creation.annulus(r_min=w * 0.25, r_max=w * 0.31, height=0.016, sections=36)
                knot_r.apply_translation([0.0, 0.02, boss_z * 0.74])
                b.add_mesh(knot_r, mat_rim, crease_deg=32.0)

        # `gold_03` Spiked Central Umbo Boss (central octagonal war-spike + 6 radial umbo spikes!)
        if spikes > 0 or sid in ("shd_02", "shd_06", "shd_17", "shd_19", "shd_26"):
            c_spike = trimesh.creation.cone(radius=w * 0.048, height=0.078, sections=8)
            c_spike.apply_translation([0.0, 0.02, boss_z + w * 0.048])
            b.add_mesh(c_spike, mat_sec, crease_deg=26.0)
            for rsi in range(6):
                ra_u = rsi * math.pi / 3.0 + math.pi / 6.0
                r_sp = trimesh.creation.cone(radius=0.015, height=0.044, sections=6)
                r_sp.apply_transform(trimesh.transformations.rotation_matrix(0.58, [-math.sin(ra_u), math.cos(ra_u), 0.0]))
                r_sp.apply_translation([w * 0.115 * math.cos(ra_u), 0.02 + w * 0.115 * math.sin(ra_u), boss_z + 0.010])
                b.add_mesh(r_sp, mat_sec, crease_deg=26.0)

    if emi_int > 0.05 and not ("skull" in rec.get("reliefMotif", "") or "cranium" in rec.get("reliefMotif", "")):
        gem = make_octahedron(radius=w * 0.055)
        gem.apply_scale([0.9, 1.20, 0.55])
        gem.apply_translation([0.0, 0.02, boss_z + 0.028])
        b.add_mesh(gem, mat_emi, crease_deg=25.0)
        # Multi-element resistance ward cabochons inlaid symmetrically around the shield umbo!
        if len(resistances) >= 2:
            for ri_w, res_name in enumerate(resistances[:3]):
                w_hex, w_rgb = SHIELD_ELEM_COLORS.get(res_name, ("#40C4FF", [0.18, 0.72, 0.95]))
                m_ward_sub = MatSpec(f"{sid}_Ward_{res_name}", hex_to_rgba(w_hex), 0.12, 0.08, emissive=w_rgb, tex_set=None)
                ang_w = math.pi * 0.5 + (ri_w - 0.5 * (min(len(resistances), 3) - 1)) * 1.15
                wx_r, wy_r = w * 0.21 * math.cos(ang_w), 0.02 + w * 0.21 * math.sin(ang_w)
                rf2_w = min(0.85, (wx_r / (w * 0.5)) ** 2 + (wy_r / (h * 0.5)) ** 2)
                wz_r = curv * 0.42 * (1.0 - rf2_w) + thickness * 0.5 + 0.012
                w_gem = make_octahedron(radius=0.016)
                w_gem.apply_scale([0.95, 0.95, 0.52])
                w_gem.apply_translation([wx_r, wy_r, wz_r])
                b.add_mesh(w_gem, m_ward_sub, crease_deg=24.0)

    # Perimeter spikes (Barrel Head, Osseous, Maiden, Gnash, Leviathan Scale, Foundry)
    if spikes > 0:
        for si in range(spikes):
            ang = (si + 0.5) * 2.0 * math.pi / spikes
            ox, oy = shield_outline_radius(shape, ang, w, h)
            sp = trimesh.creation.cone(radius=0.022, height=0.068, sections=6)
            sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
            sp.apply_transform(trimesh.transformations.rotation_matrix(ang - math.pi * 0.5, [0, 0, 1]))
            sp.apply_translation([ox * 0.99, oy * 0.99, 0.0])
            b.add_mesh(sp, mat_rim, crease_deg=25.0)

    # 4. Detailed Concave `-Z` Interior: 3D Oak Planks + Riveted Iron Cross-Battens + Dual Buckled Leather Forearm Straps!
    add_shield_interior_rig(
        b, sid, shape, w, h, curv,
        mat_iron_trim=mat_rim,
        mat_leather=mat_strap,
        is_scifi=("scifi" in shape or sid in ("shd_24", "shd_28", "shd_29")),
    )

    return b


# ===========================================================================
# PART 2: 3D HELMETS (`hlm_01`..`hlm_31` + `hlm_09_a`..`hlm_09_j` = 41 Models)
# Origin `(0,0,0)` at `Head` bone pivot (base of skull); visor faces `+Z`!
# ===========================================================================

def build_helio_helm(item: dict) -> MultiMatGLBBuilder:
    """
    Hero Helmet `hlm_23` (*Lens Hood* — The Keeper of the False Light):
    Exact 1:1 match to `step_50.png` and `spec_05_infinity_blade_and_god_king_ortho.png`:
      - Pure smooth brushed champagne-gold clearcoat (`tex_set=None` so ZERO horizontal normal-map grid lines appear!).
      - Neck collar & chin apex raised to `yMin = -0.0020m` (`chin y = +0.004m`) so it never grazes high gorgets!
      - Five graduated sharp crown spires rising seamlessly from the brow & temples (tall central spire + flanking spires).
    """
    b = MultiMatGLBBuilder("hlm_23_Helio_Helm")
    # Pure mirror-brushed champagne-gold (`tex_set=None` completely eliminates `mat_forged_steel` horizontal grid bands!)
    mat_gold = MatSpec("HelioPaleGold", [0.93, 0.85, 0.66, 1.0], 0.95, 0.14, tex_set=None)
    mat_gold_trim = MatSpec("HelioGoldTrim", [0.78, 0.68, 0.46, 1.0], 0.92, 0.26, tex_set=None)
    mat_carbon = MatSpec("HelioCarbonMesh", [0.14, 0.15, 0.18, 1.0], 0.35, 0.66, tex_set="mat_aged_leather_mail", normal_scale=0.45)

    # 1. Segmented dark carbon-mesh rear cranium & neck column (`yMin = -0.0020m` cleanly above gorgets!)
    neck = trimesh.creation.cylinder(radius=0.078, height=0.110, sections=24)
    neck.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
    neck.apply_scale([0.92, 1.0, 0.98])
    neck.apply_translation([0.0, 0.053, -0.012])
    b.add_mesh(neck, mat_carbon, crease_deg=45.0)

    skull = trimesh.creation.icosphere(subdivisions=3, radius=0.102)
    skull.apply_scale([0.88, 1.12, 1.02])
    skull.apply_translation([0.0, 0.145, -0.024])
    b.add_mesh(skull, mat_carbon, crease_deg=50.0)

    # 2. Sculpted Eyeless V-Faceted Golden Mask Shell (`y = +0.004 .. +0.238` so chin clears high armor gorgets!)
    ys = np.linspace(0.004, 0.238, 28)
    n_arc = 19  # odd count so index 9 is the exact razor-sharp central sagittal V-ridge!
    mv, mf = [], []
    for i, y in enumerate(ys):
        t = i / (len(ys) - 1)  # 0 at sharp chin -> 1 at crown brow
        w_profile = 0.016 + 0.092 * (math.sin(min(1.0, t * 1.28) * math.pi * 0.5) ** 0.65)
        z_prow = 0.114 + 0.034 * math.sin(t * math.pi * 0.80) - 0.022 * ((1.0 - t) ** 1.6)
        z_temple = -0.018 * (t ** 0.85)
        for j in range(n_arc):
            u = (j / (n_arc - 1)) * 2.0 - 1.0  # -1 left temple -> 0 sharp V-center ridge -> +1 right temple
            au = abs(u)
            x = np.sign(u) * math.sin(au * math.pi * 0.5) * w_profile
            # Convex V-prow: crisp crease at u=0 (`-0.38*au`) + full cheek arch (`cos`) so carbon skull NEVER pokes through!
            v_arch = (1.0 - 0.34 * au) * math.cos(au * math.pi * 0.48)
            z_outer = z_temple + (z_prow - z_temple) * v_arch
            mv.append([x, y, z_outer])
            mv.append([x * 0.90, y, z_outer - 0.014])

    stride = n_arc * 2
    for i in range(len(ys) - 1):
        for j in range(n_arc - 1):
            a0, a1 = i * stride + j * 2, i * stride + (j + 1) * 2
            c0, c1 = (i + 1) * stride + j * 2, (i + 1) * stride + (j + 1) * 2
            mf.extend([[a0, a1, c1], [a0, c1, c0]])
            mf.extend([[a0 + 1, c0 + 1, c1 + 1], [a0 + 1, c1 + 1, a1 + 1]])
        for j_edge in (0, n_arc - 1):
            ae = i * stride + j_edge * 2
            ce = (i + 1) * stride + j_edge * 2
            if j_edge == 0:
                mf.extend([[ae, ce, ce + 1], [ae, ce + 1, ae + 1]])
            else:
                mf.extend([[ae, ae + 1, ce + 1], [ae, ce + 1, ce]])

    b.add_mesh(trimesh.Trimesh(vertices=mv, faces=mf, process=False), mat_gold, crease_deg=24.0)

    # 3. Five Graduated Sharp Triangular Crown Spires rising seamlessly from brow & temples (swept slightly back!)
    spire_configs = [
        (0.0, 0.220, 0.112, 0.042, 0.182, 0.0, -0.10),        # Tallest central spire (reaches Y = 0.40!)
        (-0.056, 0.216, 0.076, 0.035, 0.144, 0.14, -0.14),    # Left inner spire
        (+0.056, 0.216, 0.076, 0.035, 0.144, -0.14, -0.14),   # Right inner spire
        (-0.094, 0.204, 0.016, 0.028, 0.104, 0.28, -0.22),    # Left temple fin spire
        (+0.094, 0.204, 0.016, 0.028, 0.104, -0.28, -0.22),   # Right temple fin spire
    ]
    for sx, sy, sz, sw, sh, tilt_z, sweep_x in spire_configs:
        sv = np.array([
            [0.0, 0.0, +0.016],          # Sharp front ridge matching V-mask!
            [+sw, 0.0, -0.008],          # Right base
            [0.0, 0.0, -0.020],          # Inner back base
            [-sw, 0.0, -0.008],          # Left base
            [0.0, sh, -0.006],           # Razor crown tip!
        ], dtype=np.float32)
        sf = np.array([[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 3, 2], [0, 2, 1]], dtype=np.int64)
        sp_m = trimesh.Trimesh(vertices=sv, faces=sf, process=False)
        sp_m.apply_transform(trimesh.transformations.rotation_matrix(sweep_x, [1, 0, 0]))
        sp_m.apply_transform(trimesh.transformations.rotation_matrix(tilt_z, [0, 0, 1]))
        sp_m.apply_translation([sx, sy, sz])
        b.add_mesh(sp_m, mat_gold, crease_deg=20.0)

    # 4. Sculpted Champagne-Gold Rear Occipital Plates, Dorsal Spine Keel & 3-Lame Nape Guard (`180-deg` Turntable!)
    for sgn in (-1.0, 1.0):
        occ_ys = np.linspace(0.092, 0.226, 12)
        occ_as = np.linspace(1.62, 2.94, 12) if sgn > 0 else np.linspace(-2.94, -1.62, 12)
        ov_h, of_h = [], []
        for iy_o, yo in enumerate(occ_ys):
            to = iy_o / (len(occ_ys) - 1)
            dome_o = math.sin(min(1.0, to * 0.90 + 0.14) * math.pi * 0.92) ** 0.58
            rx_o = 0.094 * dome_o
            rz_o = 0.108 * dome_o
            for ao in occ_as:
                xo, zo = rx_o * math.sin(ao), rz_o * math.cos(ao) - 0.022
                ov_h.extend([[xo, yo, zo], [xo * 0.92, yo, zo + 0.008]])
        st_o = len(occ_as) * 2
        for iy_o in range(len(occ_ys) - 1):
            for ja_o in range(len(occ_as) - 1):
                p00, p01 = iy_o * st_o + ja_o * 2, iy_o * st_o + (ja_o + 1) * 2
                p10, p11 = (iy_o + 1) * st_o + ja_o * 2, (iy_o + 1) * st_o + (ja_o + 1) * 2
                of_h.extend([[p00, p01, p11], [p00, p11, p10], [p00 + 1, p10 + 1, p11 + 1], [p00 + 1, p11 + 1, p01 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=ov_h, faces=of_h, process=False), mat_gold, crease_deg=28.0)

    # 3 Articulated Golden Nape Lames (`y = 0.018..0.092`, `baseR <= 0.114m` -> 0 pauldron/gorget collision!)
    for li_h in range(3):
        ly_lo = 0.016 + 0.026 * li_h
        lr_o = 0.094 - 0.004 * li_h
        lame_h = loft_curved_cylinder_shell(lr_o - 0.007, lr_o, ly_lo, ly_lo + 0.024, 2.05, 2.0 * math.pi - 2.05, n_y=4, n_a=16, prow_sharpness=0.0)
        lame_h.apply_translation([0.0, 0.0, -0.020])
        b.add_mesh(lame_h, mat_gold_trim if li_h % 2 == 1 else mat_gold, crease_deg=32.0)

    dorsal_keel = trimesh.creation.box(extents=[0.012, 0.145, 0.016])
    dorsal_keel.apply_transform(trimesh.transformations.rotation_matrix(0.14, [1, 0, 0]))
    dorsal_keel.apply_translation([0.0, 0.125, -0.118])
    b.add_mesh(dorsal_keel, mat_gold_trim, crease_deg=24.0)

    return b


def loft_curved_cylinder_shell(
    r_inner: float,
    r_outer: float,
    y_lo: float,
    y_hi: float,
    ang_lo: float,
    ang_hi: float,
    n_y: int = 8,
    n_a: int = 12,
    prow_sharpness: float = 0.14,
) -> trimesh.Trimesh:
    """Lofts a smoothly curved armored plate around Y (+Z = angle 0) with strictly OUTWARD face normals!"""
    ys = np.linspace(y_lo, y_hi, n_y)
    angs = np.linspace(ang_lo, ang_hi, n_a)
    vv, vf = [], []
    for y in ys:
        ty = (y - y_lo) / max(1e-5, y_hi - y_lo)
        chin_taper = 0.88 + 0.12 * ty
        for a in angs:
            prow = 1.0 + prow_sharpness * max(0.0, math.cos(a)) ** 2
            ro = r_outer * chin_taper * prow
            ri = r_inner * chin_taper * prow
            vv.extend([[ro * math.sin(a), y, ro * math.cos(a)], [ri * math.sin(a), y, ri * math.cos(a)]])
    stride = n_a * 2
    for i in range(n_y - 1):
        for j in range(n_a - 1):
            p00 = i * stride + j * 2
            p01 = i * stride + (j + 1) * 2
            p10 = (i + 1) * stride + j * 2
            p11 = (i + 1) * stride + (j + 1) * 2
            # Outer shell (+radial normal): (p01 - p00) x (p10 - p00) points outward!
            vf.extend([[p00, p01, p11], [p00, p11, p10]])
            # Inner shell (-radial normal):
            vf.extend([[p00 + 1, p10 + 1, p11 + 1], [p00 + 1, p11 + 1, p01 + 1]])
        for j_e, flip in ((0, True), (n_a - 1, False)):
            pe0 = i * stride + j_e * 2
            pe1 = (i + 1) * stride + j_e * 2
            if not flip:
                vf.extend([[pe0, pe1, pe1 + 1], [pe0, pe1 + 1, pe0 + 1]])
            else:
                vf.extend([[pe0, pe0 + 1, pe1 + 1], [pe0, pe1 + 1, pe1]])
    # Top & bottom rim caps so shell is 100% closed watertight!
    for j in range(n_a - 1):
        b0, b1 = j * 2, (j + 1) * 2
        t0, t1 = (n_y - 1) * stride + j * 2, (n_y - 1) * stride + (j + 1) * 2
        vf.extend([[b0, b0 + 1, b1 + 1], [b0, b1 + 1, b1]])
        vf.extend([[t0, t1, t1 + 1], [t0, t1 + 1, t0 + 1]])
    return trimesh.Trimesh(vertices=vv, faces=vf, process=False)


def select_visor_brep_key(visor_style: str) -> str:
    vs = visor_style.lower()
    if "beak" in vs or "fang" in vs:
        return "visor_hawk_beak"
    if "cross" in vs:
        return "visor_cross"
    if "grate" in vs or "grille" in vs or "mesh" in vs:
        return "visor_grate"
    if "skull" in vs or "orbit" in vs:
        return "visor_skull"
    if "spectacle" in vs or "open" in vs:
        return "visor_spectacle"
    if "sealed" in vs or "optic" in vs or "seam" in vs or "bunker" in vs:
        return "visor_scifi_hud"
    if "y_slot" in vs or "v_visor" in vs or "angled" in vs or "ember" in vs:
        return "visor_y_slot"
    return "visor_t_slit"


def build_base_knight_helm_shell(
    b: MultiMatGLBBuilder,
    mat_shell: MatSpec,
    mat_trim: MatSpec,
    mat_dark_visor: MatSpec,
    visor_style: str = "hinged_t_slit",
    mat_sec: MatSpec | None = None,
) -> None:
    """
    1:1 UE3 Medieval-SciFi Visored Close-Helm / Sallet / Barbute (`step_315_shot_2_char_1345s.png` & `step_177_shot_1`):
      - Anatomical tapered cranial vault with raised sagittal keel ridge (`x=0`) & forged sagittal bronze comb,
        scalloped parietal temple plates, sculpted barbute/sallet cheek-plates with bronze borders & rivets,
        articulated 3-lame rear lobster-tail nape guard with bronze trim bands, deep visor-slit cavity AO shroud,
        forged V-chevron brow plate, and OpenCASCADE B-Rep boolean-cut hinged visor faceplate!
    """
    cheek_mat = mat_sec if mat_sec is not None else mat_shell

    # 1. Recessed pitch-dark inner shadow head + deep visor-slit cavity AO shroud directly behind eye & breath slots!
    inner = trimesh.creation.icosphere(subdivisions=2, radius=0.094)
    inner.apply_scale([0.74, 1.14, 0.96])
    inner.apply_translation([0.0, 0.114, 0.020])
    b.add_mesh(inner, mat_dark_visor, crease_deg=55.0)

    visor_ao = loft_curved_cylinder_shell(0.082, 0.094, 0.028, 0.146, -0.82, +0.82, n_y=8, n_a=16, prow_sharpness=0.18)
    b.add_mesh(visor_ao, mat_dark_visor, crease_deg=45.0)

    # 2. Anatomical Sagittal-Keeled Cranial Vault + Flared Lobster-Tail Nape Shell (OUTWARD CCW normals!)
    n_y = 26
    n_th = 40
    ys = np.linspace(0.005, 0.256, n_y)
    ths = np.linspace(0.0, 2 * math.pi, n_th, endpoint=False)  # th=0 is +Z front, pi is -Z nape!
    cv, cf = [], []
    for i, y in enumerate(ys):
        ty = i / (n_y - 1)  # 0 at neck base -> 1 at sagittal crown apex
        if ty >= 0.999:
            for _ in ths:
                cv.append([0.0, 0.256, -0.006])
            continue
        dome_env = math.sin(min(1.0, ty * 0.93 + 0.07) * math.pi * 0.95) ** 0.58
        rx_base = 0.096 * dome_env
        rz_base = 0.115 * dome_env
        for th in ths:
            sa = math.sin(th)
            ca = math.cos(th)
            front_tuck = 0.84 if (ca > 0.35 and ty < 0.48) else 1.0
            keel = 0.015 * max(0.0, ty - 0.40) * math.sin((1.0 - ty) * math.pi * 0.85) * (max(0.0, 1.0 - abs(sa) * 3.0) ** 1.5)
            nape_flare = 0.026 * max(0.0, -ca - 0.10) * (max(0.0, 1.0 - ty / 0.44) ** 1.25)
            lame_rib = 0.003 * abs(math.sin(ty * 18.0)) if (ca < -0.2 and ty < 0.38) else 0.0
            x = rx_base * sa * front_tuck
            z = (rz_base * ca * front_tuck) - nape_flare - lame_rib - 0.006
            cv.append([x, y + keel, z])
    for i in range(n_y - 1):
        for j in range(n_th):
            jn = (j + 1) % n_th
            a0, a1 = i * n_th + j, i * n_th + jn
            c0, c1 = (i + 1) * n_th + j, (i + 1) * n_th + jn
            cf.extend([[a0, a1, c1], [a0, c1, c0]])
    b.add_mesh(trimesh.Trimesh(vertices=cv, faces=cf, process=False), mat_shell, crease_deg=36.0)

    # 2B. Forged Sagittal Medial Comb Spine + 7 Domed Crown/Occipital Rivets (+Z brow -> +Y crown -> -Z nape!)
    comb_phis = np.linspace(-0.56, +1.52, 20)
    cb_v, cb_f = [], []
    for kp, phi_c in enumerate(comb_phis):
        sp_c, cp_c = math.sin(phi_c), math.cos(phi_c)
        yc_in = 0.132 + 0.122 * cp_c
        zc_in = -0.118 * sp_c - 0.004
        h_comb = 0.011 + 0.005 * math.sin((kp / (len(comb_phis) - 1)) * math.pi)
        yc_out = yc_in + h_comb * cp_c
        zc_out = zc_in - h_comb * sp_c
        cb_v.extend([
            [-0.0068, yc_in, zc_in],
            [+0.0068, yc_in, zc_in],
            [+0.0032, yc_out, zc_out],
            [-0.0032, yc_out, zc_out],
        ])
        if kp in (2, 5, 8, 11, 14, 17):
            criv = trimesh.creation.icosphere(subdivisions=1, radius=0.0044)
            criv.apply_translation([0.0, yc_out + 0.0018 * cp_c, zc_out - 0.0018 * sp_c])
            b.add_mesh(criv, mat_trim, crease_deg=45.0)
    for kp in range(len(comb_phis) - 1):
        ac, cc = kp * 4, (kp + 1) * 4
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            cb_f.extend([[ac + i0, cc + i0, cc + i1], [ac + i0, cc + i1, ac + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=cb_v, faces=cb_f, process=False), mat_trim, crease_deg=26.0)

    # 2C. 3 Overlapping Articulated Rear Sallet / Lobster-Tail Nape Lames + Bronze Rim Trim & Rivets!
    for li_r in range(3):
        ly_lo = 0.016 + 0.025 * li_r
        ly_hi = ly_lo + 0.026
        lr_out = 0.106 - 0.004 * li_r
        rear_lame = loft_curved_cylinder_shell(
            lr_out - 0.007, lr_out, ly_lo, ly_hi, 1.92, 2.0 * math.pi - 1.92, n_y=4, n_a=18, prow_sharpness=0.0
        )
        rear_lame.apply_translation([0.0, 0.0, -0.022 + 0.004 * li_r])
        b.add_mesh(rear_lame, cheek_mat, crease_deg=32.0)

        rear_band = loft_curved_cylinder_shell(
            lr_out - 0.003, lr_out + 0.0022, ly_lo, ly_lo + 0.0055, 1.94, 2.0 * math.pi - 1.94, n_y=3, n_a=18, prow_sharpness=0.0
        )
        rear_band.apply_translation([0.0, 0.0, -0.022 + 0.004 * li_r])
        b.add_mesh(rear_band, mat_trim, crease_deg=30.0)
        for rsgn in (-1.0, 1.0):
            ang_lr = math.pi + rsgn * 0.72
            lriv = trimesh.creation.icosphere(subdivisions=1, radius=0.0040)
            lriv.apply_translation([(lr_out + 0.002) * math.sin(ang_lr), ly_lo + 0.013, (lr_out + 0.002) * math.cos(ang_lr) - 0.022 + 0.004 * li_r])
            b.add_mesh(lriv, mat_trim, crease_deg=45.0)

    # 3. Contoured Scalloped Parietal Plates + Sculpted Barbute/Sallet Cheek-Guards with Bronze Borders & Rivets!
    for sign in (-1.0, 1.0):
        n_py, n_pa = 8, 12
        pys = np.linspace(0.032, 0.174, n_py)
        pangs = np.linspace(0.50, 2.28, n_pa) if sign > 0 else np.linspace(-2.28, -0.50, n_pa)
        pv_t, pf_t = [], []
        for y in pys:
            ty = (y - 0.005) / (0.256 - 0.005)
            dome_env = math.sin(min(1.0, ty * 0.93 + 0.07) * math.pi * 0.95) ** 0.58
            rx_o = 0.099 * dome_env
            rz_o = 0.118 * dome_env
            for a in pangs:
                pv_t.extend([
                    [rx_o * math.sin(a), y, rz_o * math.cos(a) - 0.006],
                    [(rx_o - 0.006) * math.sin(a), y, (rz_o - 0.006) * math.cos(a) - 0.006],
                ])
        st_t = n_pa * 2
        for i in range(n_py - 1):
            for j in range(n_pa - 1):
                p00, p01 = i * st_t + j * 2, i * st_t + (j + 1) * 2
                p10, p11 = (i + 1) * st_t + j * 2, (i + 1) * st_t + (j + 1) * 2
                pf_t.extend([[p00, p01, p11], [p00, p11, p10]])
                pf_t.extend([[p00 + 1, p10 + 1, p11 + 1], [p00 + 1, p11 + 1, p01 + 1]])
            for j_e, flip in ((0, True), (n_pa - 1, False)):
                pe0, pe1 = i * st_t + j_e * 2, (i + 1) * st_t + j_e * 2
                if not flip:
                    pf_t.extend([[pe0, pe1, pe1 + 1], [pe0, pe1 + 1, pe0 + 1]])
                else:
                    pf_t.extend([[pe0, pe0 + 1, pe1 + 1], [pe0, pe1 + 1, pe1]])
        for j in range(n_pa - 1):
            t0, t1 = (n_py - 1) * st_t + j * 2, (n_py - 1) * st_t + (j + 1) * 2
            b0, b1 = j * 2, (j + 1) * 2
            pf_t.extend([[t0, t1, t1 + 1], [t0, t1 + 1, t0 + 1], [b0, b0 + 1, b1 + 1], [b0, b1 + 1, b1]])
        b.add_mesh(trimesh.Trimesh(vertices=pv_t, faces=pf_t, process=False), mat_shell, crease_deg=30.0)

        # Sculpted Barbute/Sallet Forward Cheek-Guard Plate (`y = 0.020..0.118`) + Bronze Jaw Edge Trim!
        chk_plate = loft_curved_cylinder_shell(
            0.094, 0.102, 0.020, 0.116,
            0.34 if sign > 0 else -1.42,
            1.42 if sign > 0 else -0.34,
            n_y=6, n_a=10, prow_sharpness=0.14,
        )
        b.add_mesh(chk_plate, cheek_mat, crease_deg=28.0)

        chk_border = loft_curved_cylinder_shell(
            0.098, 0.1045, 0.020, 0.116,
            0.32 if sign > 0 else -0.44,
            0.44 if sign > 0 else -0.32,
            n_y=6, n_a=4, prow_sharpness=0.14,
        )
        b.add_mesh(chk_border, mat_trim, crease_deg=26.0)

        for cy_r, ca_r in ((0.038, 0.62), (0.068, 0.78), (0.098, 0.92)):
            criv_s = trimesh.creation.icosphere(subdivisions=1, radius=0.0042)
            criv_s.apply_translation([sign * 0.102 * math.sin(ca_r), cy_r, 0.106 * math.cos(ca_r)])
            b.add_mesh(criv_s, mat_trim, crease_deg=45.0)

        # Visor hinge pivot rosette & domed parietal rivets
        hinge = trimesh.creation.cylinder(radius=0.012, height=0.008, sections=14)
        hinge.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [0, 1, 0]))
        hinge.apply_translation([sign * 0.094, 0.114, 0.022])
        b.add_mesh(hinge, mat_trim, crease_deg=32.0)

        for rx_a, ry_h in [(0.75, 0.156), (1.18, 0.164), (1.65, 0.156), (2.05, 0.130)]:
            ang_r = sign * rx_a
            ty_r = (ry_h - 0.005) / 0.251
            de_r = math.sin(min(1.0, ty_r * 0.93 + 0.07) * math.pi * 0.95) ** 0.58
            riv = trimesh.creation.icosphere(subdivisions=1, radius=0.0046)
            riv.apply_translation([0.100 * de_r * math.sin(ang_r), ry_h, 0.119 * de_r * math.cos(ang_r) - 0.006])
            b.add_mesh(riv, mat_trim, crease_deg=45.0)

    # Rolled Forged Nape & Cheek Gorget Rim Bead (`ang ∈ [0.78, 2π - 0.78]` hugging rear/side collar, ZERO front under-chin wire!)
    nb_angs = np.linspace(0.78, 2.0 * math.pi - 0.78, 26)
    nb_v, nb_f = [], []
    th_nb = np.linspace(0, 2 * math.pi, 8, endpoint=False)
    de_0 = math.sin(0.07 * math.pi * 0.95) ** 0.58
    for nba in nb_angs:
        ca_b, sa_b = math.cos(nba), math.sin(nba)
        nape_fl = 0.026 * max(0.0, -ca_b - 0.10)
        cx_b = 0.097 * de_0 * sa_b
        cz_b = (0.116 * de_0 * ca_b) - nape_fl - 0.006
        for t_b in th_nb:
            dr_b = 0.0042 * math.cos(t_b)
            dy_b = 0.0042 * math.sin(t_b)
            nb_v.append([cx_b + dr_b * sa_b, 0.009 + dy_b, cz_b + dr_b * ca_b])
    for kb in range(len(nb_angs) - 1):
        a_b, c_b = kb * 8, (kb + 1) * 8
        for jb in range(8):
            jbn = (jb + 1) % 8
            nb_f.extend([[a_b + jb, c_b + jb, c_b + jbn], [a_b + jb, c_b + jbn, a_b + jbn]])
    b.add_mesh(trimesh.Trimesh(vertices=nb_v, faces=nb_f, process=False), mat_trim, crease_deg=42.0)

    # 4. Forged Overhanging V-Chevron Brow Plate (OUTWARD normals, hugging forehead cleanly!)
    b_angs = np.linspace(-1.18, +1.18, 21)
    bv, bf = [], []
    for ba in b_angs:
        aba = abs(ba)
        y_dip = 0.146 + 0.014 * (aba ** 1.25)
        ro = 0.098 + 0.028 * (max(0.0, math.cos(ba)) ** 1.5)
        ri = ro - 0.012
        bv.extend([
            [ro * math.sin(ba), y_dip - 0.006, ro * math.cos(ba)],
            [ro * math.sin(ba), y_dip + 0.010, (ro - 0.003) * math.cos(ba)],
            [ri * math.sin(ba), y_dip + 0.010, ri * math.cos(ba)],
            [ri * math.sin(ba), y_dip - 0.006, ri * math.cos(ba)],
        ])
    for k in range(len(b_angs) - 1):
        a, c = k * 4, (k + 1) * 4
        # Outward normals (+Z/+Y/-Y/-Z): (c+i0 - a+i0) is +X, (a+i1 - a+i0) is +Y -> +X x +Y = +Z!
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            bf.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=bv, faces=bf, process=False), mat_trim, crease_deg=28.0)

    # 6. OpenCASCADE B-Rep Boolean-Cut Visored Knight Faceplate (`step_315_shot_2`!)
    fc_parts = get_freecad_shr_parts()
    vkey = select_visor_brep_key(visor_style)
    if vkey in fc_parts:
        b.add_mesh(fc_parts[vkey], mat_shell, crease_deg=28.0)
    else:
        b.add_mesh(loft_curved_cylinder_shell(0.092, 0.110, 0.018, 0.126, -1.05, -0.14, n_y=8, n_a=12), mat_shell, crease_deg=35.0)
        b.add_mesh(loft_curved_cylinder_shell(0.092, 0.110, 0.018, 0.126, +0.14, +1.05, n_y=8, n_a=12), mat_shell, crease_deg=35.0)

    # 4 Domed Faceplate Rivets + Chamfered Metallic Eye-Slit Glint Lips & Cheek Breath-Vent Bezels (`gold_03` macro craft!)
    if vkey not in ("visor_scifi_hud", "visor_skull"):
        for sign in (-1.0, 1.0):
            for rx_v, ry_v, rz_v in [(0.020, 0.140, 0.122), (0.048, 0.114, 0.106)]:
                friv = trimesh.creation.icosphere(subdivisions=1, radius=0.0042)
                friv.apply_translation([sign * rx_v, ry_v, rz_v])
                b.add_mesh(friv, mat_trim, crease_deg=45.0)
            # Upper & lower chamfered ocular eye-slit glint lips hugging the V-visor slope flush!
            for ey_l, tilt_x in ((0.1360, +0.38), (0.1198, -0.38)):
                lip = trimesh.creation.box(extents=[0.034, 0.0034, 0.005])
                lip.apply_transform(trimesh.transformations.rotation_matrix(tilt_x, [1, 0, 0]))
                lip.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.48, [0, 1, 0]))
                lip.apply_translation([sign * 0.027, ey_l, 0.109])
                b.add_mesh(lip, mat_trim, crease_deg=22.0)
            # 3 Recessed Lower-Cheek Breath-Vent Slots (`y = 0.058..0.082`) seated flush on visor cheek
            for bv_i in range(3):
                b_vent = trimesh.creation.box(extents=[0.015, 0.0032, 0.004])
                b_vent.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.56, [0, 1, 0]))
                b_vent.apply_transform(trimesh.transformations.rotation_matrix(sign * 0.18, [0, 0, 1]))
                b_vent.apply_translation([sign * (0.036 + 0.003 * bv_i), 0.080 - 0.011 * bv_i, 0.098 - 0.004 * bv_i])
                b.add_mesh(b_vent, mat_dark_visor, crease_deg=24.0)

    # Raised Open-Slit Golden Crusader Cruciform Visor Frame (`gold_03_modular_armor_socket_craft.jpg`!)
    # Leaves the `11mm` horizontal eye-slit (`y=0.128`) and `11mm` vertical breath-slit (`x=0.0`) 100% open & dark!
    if vkey == "visor_cross":
        for sign in (-1.0, 1.0):
            # Flanking vertical golden nasal/chin cross-ridges (`x = ±0.0105`, broken cleanly across `y=0.128` eye slit!)
            v_low = trimesh.creation.box(extents=[0.0085, 0.078, 0.009])
            v_low.apply_translation([sign * 0.0102, 0.080, 0.128])
            b.add_mesh(v_low, mat_trim, crease_deg=28.0)
            v_high = trimesh.creation.box(extents=[0.0085, 0.022, 0.009])
            v_high.apply_translation([sign * 0.0102, 0.146, 0.124])
            b.add_mesh(v_high, mat_trim, crease_deg=28.0)

            # Flanking horizontal golden brow & cheek cross-bars framing the `y=0.128` eye-slits!
            for hy_c, hz_c in ((0.1375, 0.120), (0.1185, 0.121)):
                h_bar_c = trimesh.creation.box(extents=[0.044, 0.0075, 0.012])
                h_bar_c.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.24, [0, 1, 0]))
                h_bar_c.apply_translation([sign * 0.035, hy_c, hz_c])
                b.add_mesh(h_bar_c, mat_trim, crease_deg=28.0)

            # Flared trefoil cross-arm finial at left & right temple ends of the Crusader cross
            fin_lr = trimesh.creation.cylinder(radius=0.0095, height=0.010, sections=6)
            fin_lr.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.28, [0, 1, 0]))
            fin_lr.apply_translation([sign * 0.056, 0.128, 0.114])
            b.add_mesh(fin_lr, mat_trim, crease_deg=28.0)

        # Bottom trefoil terminal of the Crusader cross above the pointed chin
        fin_bot = make_octahedron(radius=0.012)
        fin_bot.apply_scale([1.15, 1.15, 0.55])
        fin_bot.apply_translation([0.0, 0.036, 0.124])
        b.add_mesh(fin_bot, mat_trim, crease_deg=26.0)
    elif vkey == "visor_spectacle":
        nasal = trimesh.creation.box(extents=[0.016, 0.072, 0.012])
        nasal.apply_translation([0.0, 0.108, 0.128])
        b.add_mesh(nasal, mat_trim, crease_deg=28.0)


def build_holiday_skin_helm(skin: dict) -> MultiMatGLBBuilder:
    """
    Cycle 07 Bespoke 3D Feast-Day Hood Sculptor (`hlm_09_a` .. `hlm_09_j`):
    Builds 10 distinct, unmistakable seasonal Ebbsworn v1.1 Easter-egg helmets with `rSpan >= 0.54`
    and zero neck-gap / zero pauldron collision across all 9 Renn armor sets!
    """
    sid = skin["id"]
    crest = skin["helmCrest"]
    b = MultiMatGLBBuilder(f"{sid}_{skin['name']}")

    mat_primary = MatSpec(f"{sid}_Primary", hex_to_rgba(skin["primaryHex"]), 0.55, 0.30, tex_set="mat_forged_steel", normal_scale=0.22)
    mat_sec = MatSpec(f"{sid}_Secondary", hex_to_rgba(skin["secondaryHex"]), 0.25, 0.62, tex_set="mat_bone_chitin", normal_scale=0.22)
    mat_steel = MatSpec(f"{sid}_KnightSteel", [0.76, 0.80, 0.85, 1.0], 0.92, 0.20, tex_set="mat_forged_steel", normal_scale=0.20)
    mat_gold = MatSpec(f"{sid}_FestiveGold", [0.92, 0.76, 0.28, 1.0], 0.94, 0.16, tex_set="mat_royal_gold_filigree", normal_scale=0.25)
    mat_dark = MatSpec(f"{sid}_DarkVisor", [0.05, 0.06, 0.08, 1.0], 0.16, 0.84, tex_set=None)
    emi_hex = skin.get("emissiveHex", "#000000")
    mat_emi = MatSpec(
        f"{sid}_Glow",
        hex_to_rgba(emi_hex if emi_hex != "#000000" else "#FFE082"),
        0.10, 0.10,
        emissive=hex_to_rgb(emi_hex, 0.85) if emi_hex != "#000000" else [0, 0, 0],
        tex_set=None,
    )

    # 1. Hallow (`hlm_09_h` — Halloween): Deeply Carved 12-Rib Jack-o'-Lantern War-Helm + Inner Candle Flame!
    if crest == "pumpkin_stem":
        mat_pump = MatSpec(f"{sid}_PumpkinRind", hex_to_rgba(skin["primaryHex"]), 0.06, 0.42, tex_set="mat_bone_chitin", normal_scale=0.26)
        mat_flesh = MatSpec(f"{sid}_CarvedCutRim", [0.96, 0.66, 0.18, 1.0], 0.05, 0.56, tex_set=None)
        mat_stem = MatSpec(f"{sid}_VineStem", hex_to_rgba(skin["secondaryHex"]), 0.08, 0.74, tex_set="env_heavy_wood", normal_scale=0.38)
        mat_char = MatSpec(f"{sid}_CharredHollow", [0.08, 0.04, 0.02, 1.0], 0.06, 0.88, tex_set=None)
        mat_candle = MatSpec(f"{sid}_InnerCandleGlow", [1.0, 0.84, 0.16, 1.0], 0.06, 0.08, emissive=[1.25, 0.62, 0.06], tex_set=None)

        # Continuous 12-rib sculpted organic pumpkin shell (`y = 0.012..0.246`) with carved face cutouts!
        n_py, n_pa = 26, 48
        pys_p = np.linspace(0.012, 0.246, n_py)
        pas_p = np.linspace(0.0, 2.0 * math.pi, n_pa, endpoint=False)  # a=0 is +Z face!
        pv_h, pf_h = [], []
        for ip, yp in enumerate(pys_p):
            tp = ip / (n_py - 1)
            swell = math.sin(min(1.0, tp * 0.94 + 0.06) * math.pi * 0.96) ** 0.56
            r_base = 0.118 * swell
            for ap in pas_p:
                rib = 1.0 + 0.085 * math.cos(12.0 * ap) * math.sin(tp * math.pi)
                xp = r_base * 0.96 * rib * math.sin(ap)
                zp = r_base * 1.02 * rib * math.cos(ap) - 0.004
                pv_h.append([xp, yp - 0.008 * (tp ** 3) * (1.0 - rib), zp])

        def _in_jack_cutout(xc: float, yc: float, zc: float) -> bool:
            if zc < 0.045:
                return False
            ax = abs(xc)
            # Fierce slanted triangular Jack-o'-lantern eyes (`ax ∈ [0.018..0.068], yc ∈ [0.128..0.172]`)
            if 0.016 <= ax <= 0.068 and 0.128 <= yc <= 0.174:
                y_bot = 0.130 + 0.18 * (ax - 0.016)
                y_top = 0.172 - 0.52 * abs(ax - 0.044)
                if y_bot <= yc <= y_top:
                    return True
            # Carved triangular nose (`ax <= 0.018, yc ∈ [0.100..0.126]`)
            if ax <= 0.018 * (1.0 - (yc - 0.100) / 0.028) and 0.100 <= yc <= 0.126:
                return True
            # Jagged zig-zag 5-tooth Jack-o'-lantern grin (`ax <= 0.076, yc ∈ [0.052..0.094]`)
            if ax <= 0.076:
                smile_c = 0.068 + 0.18 * ((ax / 0.076) ** 2) + 0.007 * math.cos(ax * 115.0)
                if abs(yc - smile_c) <= 0.013 * (1.0 - 0.42 * (ax / 0.076)):
                    return True
            return False

        for ip in range(n_py - 1):
            for jp in range(n_pa):
                jpn = (jp + 1) % n_pa
                a0, a1 = ip * n_pa + jp, ip * n_pa + jpn
                c0, c1 = (ip + 1) * n_pa + jp, (ip + 1) * n_pa + jpn
                mid = 0.25 * (np.array(pv_h[a0]) + np.array(pv_h[a1]) + np.array(pv_h[c0]) + np.array(pv_h[c1]))
                if _in_jack_cutout(float(mid[0]), float(mid[1]), float(mid[2])):
                    continue
                pf_h.extend([[a0, a1, c1], [a0, c1, c0]])
        b.add_mesh(trimesh.Trimesh(vertices=pv_h, faces=pf_h, process=False), mat_pump, crease_deg=44.0)

        # Recessed dark charred inner pumpkin wall + blazing inner golden candle core visible ONLY through cutouts!
        inner_dark = trimesh.creation.icosphere(subdivisions=2, radius=0.096)
        inner_dark.apply_scale([0.92, 1.08, 0.94])
        inner_dark.apply_translation([0.0, 0.126, -0.010])
        b.add_mesh(inner_dark, mat_char, crease_deg=55.0)

        candle_glow = trimesh.creation.icosphere(subdivisions=2, radius=0.088)
        candle_glow.apply_scale([0.88, 1.02, 0.92])
        candle_glow.apply_translation([0.0, 0.118, 0.018])
        b.add_mesh(candle_glow, mat_candle, crease_deg=55.0)

        # Carved orange-flesh rim bevels framing the scowling eyes & nose for crisp 3D rind thickness!
        for sgn in (-1.0, 1.0):
            brow_p = trimesh.creation.box(extents=[0.054, 0.008, 0.016])
            brow_p.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.36, [0, 0, 1]))
            brow_p.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.28, [0, 1, 0]))
            brow_p.apply_translation([sgn * 0.042, 0.162, 0.106])
            b.add_mesh(brow_p, mat_flesh, crease_deg=24.0)

        # Continuous 14-slice twisted 6-ridge woody pumpkin stem + curling tendril vine!
        sv_st, sf_st = [], []
        th_st = np.linspace(0, 2 * math.pi, 12, endpoint=False)
        for ist in range(14):
            tst = ist / 13.0
            cx_s = 0.028 * (tst ** 1.65)
            cy_s = 0.236 + 0.095 * (tst ** 0.88)
            cz_s = -0.006 - 0.038 * (tst ** 1.45)
            r_s = 0.030 * ((1.0 - 0.68 * tst) ** 0.85)
            for ast in th_st:
                ridge_s = 1.0 + 0.18 * math.cos(6.0 * (ast + 1.4 * tst))
                sv_st.append([cx_s + r_s * ridge_s * math.cos(ast), cy_s, cz_s + r_s * ridge_s * math.sin(ast)])
        for ist in range(13):
            for jst in range(12):
                jstn = (jst + 1) % 12
                a0, a1 = ist * 12 + jst, ist * 12 + jstn
                c0, c1 = (ist + 1) * 12 + jst, (ist + 1) * 12 + jstn
                sf_st.extend([[a0, c0, c1], [a0, c1, a1]])
        b.add_mesh(trimesh.Trimesh(vertices=sv_st, faces=sf_st, process=False), mat_stem, crease_deg=38.0)

        # Forged blackened-iron & twisted vine gorget collar reaching `yMin = +0.0020m` (`rSpan = 0.80`)!
        mat_iron_dark = MatSpec(f"{sid}_BlackenedGorget", [0.16, 0.14, 0.13, 1.0], 0.78, 0.44, tex_set="mat_forged_steel", normal_scale=0.25)
        vine_collar = trimesh.creation.annulus(r_min=0.064, r_max=0.088, height=0.022, sections=24)
        vine_collar.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        vine_collar.apply_translation([0.0, 0.013, -0.004])
        b.add_mesh(vine_collar, mat_iron_dark, crease_deg=42.0)
        return b

    # 2. Gull's Egg (`hlm_09_d` — Easter): Smooth Pastel Fabergé Easter-Egg Dome + Zig-Zag Filigree + Plush Bunny Ears!
    if crest == "bunny_ears":
        mat_egg = MatSpec(f"{sid}_PastelEgg", hex_to_rgba(skin["primaryHex"]), 0.14, 0.22, tex_set=None)
        mat_aqua = MatSpec(f"{sid}_AquaStripe", hex_to_rgba(skin["secondaryHex"]), 0.18, 0.26, tex_set=None)
        mat_plush = MatSpec(f"{sid}_BunnyPlush", [0.96, 0.96, 0.98, 1.0], 0.04, 0.84, tex_set="mat_aged_leather_mail", normal_scale=0.18)
        mat_inner_ear = MatSpec(f"{sid}_InnerEarPink", [0.95, 0.62, 0.74, 1.0], 0.06, 0.72, tex_set=None)

        build_base_knight_helm_shell(b, mat_egg, mat_gold, mat_dark, visor_style="t_bar")

        # Festive Robin's-Egg Aqua & Gold Fabergé zig-zag chevron band + pearl studs around the egg dome!
        for bi_e in range(16):
            ba_e = bi_e * 2.0 * math.pi / 16.0
            zig = trimesh.creation.box(extents=[0.028, 0.010, 0.008])
            zig.apply_transform(trimesh.transformations.rotation_matrix(0.45 if bi_e % 2 == 0 else -0.45, [0, 0, 1]))
            zig.apply_transform(trimesh.transformations.rotation_matrix(ba_e, [0, 1, 0]))
            zig.apply_translation([0.094 * math.sin(ba_e), 0.190 + (0.006 if bi_e % 2 == 0 else -0.006), 0.108 * math.cos(ba_e) - 0.006])
            b.add_mesh(zig, mat_aqua, crease_deg=26.0)
            if bi_e % 2 == 0:
                pearl = trimesh.creation.icosphere(subdivisions=1, radius=0.0065)
                pearl.apply_translation([0.096 * math.sin(ba_e), 0.212, 0.110 * math.cos(ba_e) - 0.006])
                b.add_mesh(pearl, mat_gold, crease_deg=45.0)

        # Tall Sculpted Curved Plush White Bunny Ears + Recessed Rose-Pink Inner Hollows (right ear jauntily tipped!)
        for sgn in (-1.0, 1.0):
            ev_b, ef_b, iv_b, if_b = [], [], [], []
            th_eb = np.linspace(0, 2 * math.pi, 16, endpoint=False)
            for ie in range(16):
                te = ie / 15.0
                tip_droop = (0.032 * ((max(0.0, te - 0.62) / 0.38) ** 1.8)) if sgn > 0 else 0.008 * (te ** 2)
                ex_c = sgn * (0.042 + 0.034 * math.sin(te * math.pi * 0.72))
                ey_c = 0.236 + 0.195 * te - 0.022 * tip_droop * 8.0
                ez_c = -0.004 + tip_droop * 1.4
                swell_e = math.sin(min(1.0, te * 0.92 + 0.08) * math.pi * 0.96) ** 0.62
                rx_e = 0.028 * swell_e
                rz_e = 0.011 * swell_e
                for a_eb in th_eb:
                    # Flatten front (+Z) face into a spoon-like bunny ear hollow!
                    hollow = 0.55 if math.sin(a_eb) > 0.15 else 1.0
                    ev_b.append([ex_c + rx_e * math.cos(a_eb), ey_c, ez_c + rz_e * hollow * math.sin(a_eb)])
                if 0.12 <= te <= 0.88:
                    iv_b.extend([
                        [ex_c - rx_e * 0.58, ey_c, ez_c + rz_e * 0.64],
                        [ex_c + rx_e * 0.58, ey_c, ez_c + rz_e * 0.64],
                        [ex_c + rx_e * 0.52, ey_c, ez_c + rz_e * 0.42],
                        [ex_c - rx_e * 0.52, ey_c, ez_c + rz_e * 0.42],
                    ])
            for ie in range(15):
                for je in range(16):
                    jen = (je + 1) % 16
                    a0, a1 = ie * 16 + je, ie * 16 + jen
                    c0, c1 = (ie + 1) * 16 + je, (ie + 1) * 16 + jen
                    ef_b.extend([[a0, c0, c1], [a0, c1, a1]])
            n_iv = len(iv_b) // 4
            for ki_e in range(n_iv - 1):
                a_i, c_i = ki_e * 4, (ki_e + 1) * 4
                for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    if_b.extend([[a_i + i0, a_i + i1, c_i + i1], [a_i + i0, c_i + i1, c_i + i0]])
            b.add_mesh(trimesh.Trimesh(vertices=ev_b, faces=ef_b, process=False), mat_plush, crease_deg=55.0)
            b.add_mesh(trimesh.Trimesh(vertices=iv_b, faces=if_b, process=False), mat_inner_ear, crease_deg=45.0)
        return b

    # 3. Tarpaulin (`hlm_09_g` — Football Season): Stitched Pigskin Leather Helmet + Tubular Chrome Gridiron Facemask!
    if crest == "gridiron_stripes":
        mat_pigskin = MatSpec(f"{sid}_PigskinLeather", hex_to_rgba(skin["primaryHex"]), 0.08, 0.72, tex_set="mat_aged_leather_mail", normal_scale=0.45)
        mat_pad = MatSpec(f"{sid}_SaddleTanPad", [0.56, 0.38, 0.24, 1.0], 0.08, 0.66, tex_set="mat_aged_leather_mail", normal_scale=0.35)
        mat_lace = MatSpec(f"{sid}_RawhideLace", [0.92, 0.88, 0.80, 1.0], 0.06, 0.76, tex_set=None)
        mat_chrome = MatSpec(f"{sid}_GridironCage", [0.82, 0.86, 0.90, 1.0], 0.95, 0.14, tex_set="mat_forged_steel", normal_scale=0.14)

        build_base_knight_helm_shell(b, mat_pigskin, mat_pad, mat_dark, visor_style="visor_spectacle")

        # Vintage stitched leather sagittal crown pad + 7 white rawhide cross-laces over the crown!
        c_angs = np.linspace(-0.42, +1.48, 16)
        sv_l, sf_l = [], []
        for ca_l in c_angs:
            sp_l, cp_l = math.sin(ca_l), math.cos(ca_l)
            sv_l.extend([
                [-0.022, 0.140 + 0.104 * cp_l, -0.118 * sp_l - 0.006],
                [+0.022, 0.140 + 0.104 * cp_l, -0.118 * sp_l - 0.006],
                [+0.020, 0.140 + 0.114 * cp_l, -0.128 * sp_l - 0.006],
                [-0.020, 0.140 + 0.114 * cp_l, -0.128 * sp_l - 0.006],
            ])
        for kl in range(len(c_angs) - 1):
            a_l, c_l = kl * 4, (kl + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                sf_l.extend([[a_l + i0, c_l + i0, c_l + i1], [a_l + i0, c_l + i1, a_l + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=sv_l, faces=sf_l, process=False), mat_pad, crease_deg=32.0)

        for li_c in range(7):
            la_c = -0.24 + 1.15 * (li_c / 6.0)
            lace = trimesh.creation.box(extents=[0.032, 0.005, 0.006])
            lace.apply_transform(trimesh.transformations.rotation_matrix(la_c, [1, 0, 0]))
            lace.apply_translation([0.0, 0.140 + 0.116 * math.cos(la_c), -0.130 * math.sin(la_c) - 0.006])
            b.add_mesh(lace, mat_lace, crease_deg=24.0)

        # Padded leather ear-hole rings + Front-Only Curved Tubular Chrome Gridiron Cage Facemask (`ang ∈ [-0.88..+0.88]`)!
        for sgn in (-1.0, 1.0):
            ear_pad = trimesh.creation.annulus(r_min=0.014, r_max=0.028, height=0.014, sections=18)
            ear_pad.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
            ear_pad.apply_translation([sgn * 0.094, 0.105, -0.008])
            b.add_mesh(ear_pad, mat_pad, crease_deg=34.0)
            clip_m = trimesh.creation.box(extents=[0.014, 0.068, 0.022])
            clip_m.apply_translation([sgn * 0.088, 0.088, 0.062])
            b.add_mesh(clip_m, mat_chrome, crease_deg=26.0)

        f_angs = np.linspace(-0.88, +0.88, 22)
        for gy_bar, gz_push in ((0.052, 0.134), (0.082, 0.140), (0.112, 0.136)):
            bv_g, bf_g = [], []
            th_bg = np.linspace(0, 2 * math.pi, 14, endpoint=False)
            for fa_g in f_angs:
                bx_c = 0.096 * math.sin(fa_g)
                bz_c = 0.060 + (gz_push - 0.060) * math.cos(fa_g * 0.95)
                for abg in th_bg:
                    bv_g.append([bx_c + 0.0055 * math.sin(fa_g) * math.cos(abg), gy_bar + 0.0055 * math.sin(abg), bz_c + 0.0055 * math.cos(fa_g) * math.cos(abg)])
            for kg in range(len(f_angs) - 1):
                a_g, c_g = kg * 14, (kg + 1) * 14
                for jg in range(14):
                    jgn = (jg + 1) % 14
                    bf_g.extend([[a_g + jg, c_g + jg, c_g + jgn], [a_g + jg, c_g + jgn, a_g + jg]])
            b.add_mesh(trimesh.Trimesh(vertices=bv_g, faces=bf_g, process=False), mat_chrome, crease_deg=72.0)

        for vx_bar, vz_bar in ((-0.042, 0.128), (0.0, 0.139), (+0.042, 0.128)):
            v_strut = trimesh.creation.cylinder(radius=0.0055, height=0.068, sections=14)
            v_strut.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
            v_strut.apply_translation([vx_bar, 0.082, vz_bar])
            b.add_mesh(v_strut, mat_chrome, crease_deg=72.0)
        return b

    # Remaining 7 Holiday Helms share a polished or tinted Knightly Visor Base + Bespoke Seasonal Crown Topper!
    base_mat = mat_primary if crest in ("cherub_wings_heart", "blooming_vines", "solar_spikes", "icicle_crown") else mat_steel
    trim_mat = mat_gold if crest in ("cherub_wings_heart", "shamrock_tophat", "solar_spikes", "santa_pom_hat", "turkey_plumage") else mat_sec
    build_base_knight_helm_shell(b, base_mat, trim_mat, mat_dark, visor_style="crusader_cross" if crest in ("santa_pom_hat", "solar_spikes") else "t_bar")

    if crest == "santa_pom_hat":
        # 4. Yule Lantern (`hlm_09_j` & `hlm_09` — Christmas): Tufted Plush White Fur Collar + Smooth Lofted Velvet Santa Cone + Holly!
        mat_velvet = MatSpec(f"{sid}_CrimsonVelvet", hex_to_rgba(skin["primaryHex"]), 0.05, 0.76, tex_set="mat_aged_leather_mail", normal_scale=0.22)
        mat_fur = MatSpec(f"{sid}_SnowyFur", [0.97, 0.97, 0.99, 1.0], 0.03, 0.88, tex_set="mat_bone_chitin", normal_scale=0.35)
        mat_holly = MatSpec(f"{sid}_HollyLeaf", [0.12, 0.48, 0.18, 1.0], 0.12, 0.36, tex_set=None)
        mat_berry = MatSpec(f"{sid}_HollyBerry", [0.88, 0.08, 0.12, 1.0], 0.15, 0.14, emissive=[0.18, 0.01, 0.02], tex_set=None)

        # 20-tuft plush cloud-textured white fur trim collar (`y = 0.192`)
        brim_base = trimesh.creation.torus(major_radius=0.106, minor_radius=0.024, major_sections=28, minor_sections=14)
        brim_base.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        brim_base.apply_scale([1.0, 1.0, 1.12])
        brim_base.apply_translation([0.0, 0.192, -0.005])
        b.add_mesh(brim_base, mat_fur, crease_deg=58.0)
        for fi_c in range(20):
            fa_c = fi_c * 2.0 * math.pi / 20.0
            puff = trimesh.creation.icosphere(subdivisions=2, radius=0.026 if fi_c % 2 == 0 else 0.023)
            puff.apply_translation([0.105 * math.sin(fa_c), 0.193 + (0.003 if fi_c % 2 == 0 else -0.002), 0.117 * math.cos(fa_c) - 0.005])
            b.add_mesh(puff, mat_fur, crease_deg=60.0)

        # Continuous 24-slice lofted drooping Crimson Velvet Santa Hat sweeping smoothly over the right temple!
        sv_c, sf_c = [], []
        th_sc = np.linspace(0, 2 * math.pi, 20, endpoint=False)
        for isc in range(24):
            tsc = isc / 23.0
            cx_sc = 0.118 * (tsc ** 1.75)
            cy_sc = 0.198 + 0.185 * math.sin(tsc * 2.05) - 0.055 * (max(0.0, tsc - 0.65) ** 1.6)
            cz_sc = -0.005 - 0.052 * (tsc ** 1.35)
            fold_sc = 1.0 - 0.06 * math.sin(tsc * 4.0 * math.pi)
            rx_sc = 0.102 * ((1.0 - 0.86 * tsc) ** 0.86) * fold_sc
            rz_sc = 0.114 * ((1.0 - 0.86 * tsc) ** 0.86) * fold_sc
            for asc_v in th_sc:
                sv_c.append([cx_sc + rx_sc * math.cos(asc_v), cy_sc + 0.015 * tsc * math.sin(asc_v), cz_sc + rz_sc * math.sin(asc_v)])
        for isc in range(23):
            for jsc in range(20):
                jscn = (jsc + 1) % 20
                a0, a1 = isc * 20 + jsc, isc * 20 + jscn
                c0, c1 = (isc + 1) * 20 + jsc, (isc + 1) * 20 + jscn
                sf_c.extend([[a0, c0, c1], [a0, c1, a1]])
        b.add_mesh(trimesh.Trimesh(vertices=sv_c, faces=sf_c, process=False), mat_velvet, crease_deg=56.0)

        # Fluffy tufted Snowball Pom-Pom at the drooping tip (`(0.120, 0.334, -0.058)`)!
        pom_core = trimesh.creation.icosphere(subdivisions=2, radius=0.032)
        pom_core.apply_translation([0.120, 0.334, -0.058])
        b.add_mesh(pom_core, mat_fur, crease_deg=60.0)
        for pi_c in range(8):
            pa_c = pi_c * math.pi / 4.0
            p_tuft = trimesh.creation.icosphere(subdivisions=1, radius=0.016)
            p_tuft.apply_translation([0.120 + 0.022 * math.cos(pa_c), 0.334 + 0.016 * math.sin(pa_c * 2.0), -0.058 + 0.022 * math.sin(pa_c)])
            b.add_mesh(p_tuft, mat_fur, crease_deg=60.0)

        # Festive Holly Leaves & 3 Glossy Red Berries tucked onto the left-front fur brim!
        for l_sgn in (-1.0, 1.0):
            h_leaf = make_octahedron(radius=0.022)
            h_leaf.apply_scale([1.35, 0.55, 0.25])
            h_leaf.apply_transform(trimesh.transformations.rotation_matrix(l_sgn * 0.52, [0, 0, 1]))
            h_leaf.apply_transform(trimesh.transformations.rotation_matrix(-0.38, [0, 1, 0]))
            h_leaf.apply_translation([-0.048 + l_sgn * 0.018, 0.204, 0.118])
            b.add_mesh(h_leaf, mat_holly, crease_deg=24.0)
        for bx_h, by_h in ((-0.048, 0.208), (-0.041, 0.200), (-0.055, 0.200)):
            berry = trimesh.creation.icosphere(subdivisions=1, radius=0.0065)
            berry.apply_translation([bx_h, by_h, 0.126])
            b.add_mesh(berry, mat_berry, crease_deg=50.0)

    elif crest == "icicle_crown":
        # 5. Frosted (`hlm_09_a` — Winter): Jagged Glacial Ice Crown + 11 Prismatic Icicle Spires + Hanging Brow Stalactites!
        mat_ice = MatSpec(f"{sid}_GlacialCrystal", [0.80, 0.95, 1.0, 1.0], 0.08, 0.06, emissive=[0.14, 0.42, 0.62], tex_set=None)
        mat_rime = MatSpec(f"{sid}_SnowRime", [0.92, 0.97, 1.0, 1.0], 0.04, 0.80, tex_set="mat_bone_chitin", normal_scale=0.30)

        rime_band = trimesh.creation.torus(major_radius=0.104, minor_radius=0.016, major_sections=24, minor_sections=8)
        rime_band.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        rime_band.apply_scale([1.0, 1.0, 1.12])
        rime_band.apply_translation([0.0, 0.188, -0.005])
        b.add_mesh(rime_band, mat_rime, crease_deg=34.0)

        # 11 Asymmetric Faceted Crystalline Icicle Spires rising around the glacial diadem!
        icicle_heights = [0.165, 0.115, 0.142, 0.098, 0.128, 0.088, 0.088, 0.128, 0.098, 0.142, 0.115]
        for ii, ih_len in enumerate(icicle_heights):
            ia = (ii / len(icicle_heights)) * 2.0 * math.pi
            ic_cone = trimesh.creation.cone(radius=0.022 if ii == 0 else 0.017, height=ih_len, sections=5)
            ic_cone.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2 + 0.18, [1, 0, 0]))
            ic_cone.apply_transform(trimesh.transformations.rotation_matrix(ia, [0, 1, 0]))
            ic_cone.apply_translation([0.096 * math.sin(ia), 0.190, 0.110 * math.cos(ia) - 0.005])
            b.add_mesh(ic_cone, mat_ice, crease_deg=20.0)

        # 7 Hanging Frost-Icicle Stalactites dripping downward along the front visor brow!
        for di in range(7):
            da = -0.66 + 1.32 * (di / 6.0)
            dh = 0.036 if di % 2 == 0 else 0.024
            drip = trimesh.creation.cone(radius=0.0065, height=dh, sections=5)
            drip.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            drip.apply_translation([0.094 * math.sin(da), 0.152 - dh * 0.15, 0.124 * math.cos(da * 0.85)])
            b.add_mesh(drip, mat_ice, crease_deg=20.0)

    elif crest == "cherub_wings_heart":
        # 6. Sweetheart Knot (`hlm_09_b` — Valentine's Day): Sculpted 3D Golden/Ruby Heart Crest + Multi-Feather Cherub Temple Wings!
        mat_wing_ivory = MatSpec(f"{sid}_CherubFeather", [0.98, 0.95, 0.92, 1.0], 0.08, 0.58, tex_set="mat_bone_chitin", normal_scale=0.18)
        mat_heart_ruby = MatSpec(f"{sid}_HeartRuby", [1.0, 0.18, 0.46, 1.0], 0.12, 0.08, emissive=[0.55, 0.06, 0.22], tex_set=None)

        def _make_3d_heart(scale_h: float, thick_h: float) -> trimesh.Trimesh:
            ts_h = np.linspace(0, 2 * math.pi, 32, endpoint=False)
            hv_p, hf_p = [[0.0, 0.0, +thick_h], [0.0, 0.0, -thick_h]], []
            for th_v in ts_h:
                xh = 16.0 * (math.sin(th_v) ** 3)
                yh = 13.0 * math.cos(th_v) - 5.0 * math.cos(2 * th_v) - 2.0 * math.cos(3 * th_v) - math.cos(4 * th_v)
                hv_p.append([xh * (scale_h / 16.0), yh * (scale_h / 16.0), 0.0])
            for kh in range(32):
                khn = (kh + 1) % 32
                hf_p.extend([[0, 2 + kh, 2 + khn], [1, 2 + khn, 2 + kh]])
            return trimesh.Trimesh(vertices=hv_p, faces=hf_p, process=False)

        # Golden frame heart + glowing ruby-magenta inner heart crowning the Valentine brow!
        h_frame = _make_3d_heart(0.052, 0.014)
        h_frame.apply_translation([0.0, 0.225, 0.114])
        b.add_mesh(h_frame, mat_gold, crease_deg=26.0)

        h_gem = _make_3d_heart(0.036, 0.018)
        h_gem.apply_translation([0.0, 0.225, 0.116])
        b.add_mesh(h_gem, mat_heart_ruby, crease_deg=24.0)

        # Twin 6-feather sculpted ivory & gold-tipped Cherub Temple Wings anchored flush into the helmet temples!
        for sgn in (-1.0, 1.0):
            w_hub = trimesh.creation.cylinder(radius=0.024, height=0.028, sections=18)
            w_hub.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
            w_hub.apply_translation([sgn * 0.084, 0.168, 0.006])
            b.add_mesh(w_hub, mat_gold, crease_deg=45.0)
            for fi_w in range(6):
                tf_w = fi_w / 5.0
                feather_m = trimesh.creation.capsule(height=0.145 - 0.016 * fi_w, radius=0.013, count=[10, 10])
                feather_m.apply_scale([0.52, 1.0, 1.35])
                feather_m.apply_transform(trimesh.transformations.rotation_matrix(-0.32 - 0.15 * fi_w, [1, 0, 0]))
                feather_m.apply_transform(trimesh.transformations.rotation_matrix(-sgn * (0.28 + 0.08 * tf_w), [0, 0, 1]))
                feather_m.apply_translation([sgn * (0.092 + 0.010 * tf_w), 0.198 + 0.016 * (1.0 - tf_w), -0.008 - 0.022 * fi_w])
                b.add_mesh(feather_m, mat_wing_ivory, crease_deg=55.0)

    elif crest == "shamrock_tophat":
        # 7. Greenweed (`hlm_09_c` — St. Patrick's Day): Flared Emerald Velvet Leprechaun Top-Hat + Hollow Gold Buckle + 3D Shamrock!
        mat_emerald = MatSpec(f"{sid}_EmeraldVelvet", hex_to_rgba(skin["primaryHex"]), 0.08, 0.68, tex_set="mat_aged_leather_mail", normal_scale=0.24)
        mat_band = MatSpec(f"{sid}_SatinHatband", [0.06, 0.08, 0.07, 1.0], 0.16, 0.34, tex_set=None)
        mat_clover = MatSpec(f"{sid}_BrightShamrock", [0.22, 0.86, 0.38, 1.0], 0.12, 0.22, emissive=[0.04, 0.22, 0.08], tex_set=None)

        # Curled aristocratic top-hat brim (`r = 0.095..0.152`, curled side edges!)
        bv_t, bf_t = [], []
        th_tb = np.linspace(0, 2 * math.pi, 36, endpoint=False)
        for ir_t, rt_v in enumerate((0.092, 0.126, 0.152)):
            curl_y = 0.202 + (0.016 * abs(math.sin(0.0)) if ir_t < 2 else 0.0)
            for at_v in th_tb:
                side_curl = 0.018 * (math.sin(at_v) ** 2) if ir_t == 2 else (0.005 * (math.sin(at_v) ** 2) if ir_t == 1 else 0.0)
                bv_t.extend([
                    [rt_v * math.sin(at_v), 0.202 + side_curl, rt_v * 1.08 * math.cos(at_v) - 0.005],
                    [rt_v * math.sin(at_v), 0.193 + side_curl, rt_v * 1.08 * math.cos(at_v) - 0.005],
                ])
        for ir_t in range(2):
            for kt_b in range(36):
                ktn = (kt_b + 1) % 36
                a0, a1 = (ir_t * 36 + kt_b) * 2, (ir_t * 36 + ktn) * 2
                c0, c1 = ((ir_t + 1) * 36 + kt_b) * 2, ((ir_t + 1) * 36 + ktn) * 2
                bf_t.extend([[a0, c0, c1], [a0, c1, a1], [a0 + 1, a1 + 1, c1 + 1], [a0 + 1, c1 + 1, c0 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=bv_t, faces=bf_t, process=False), mat_emerald, crease_deg=38.0)

        # Waisted flared stovepipe velvet crown (`y = 0.200..0.378`) + black satin hatband!
        hv_t, hf_t = [], []
        for ih_t in range(14):
            th_f = ih_t / 13.0
            waist_t = 1.0 - 0.09 * math.sin(th_f * math.pi * 0.82) + 0.12 * (th_f ** 1.8)
            ry_t = 0.200 + 0.178 * th_f
            for at_v in th_tb:
                hv_t.append([0.098 * waist_t * math.sin(at_v), ry_t, 0.106 * waist_t * math.cos(at_v) - 0.005])
        top_c_idx = len(hv_t)
        hv_t.append([0.0, 0.380, -0.005])
        for ih_t in range(13):
            for kt_b in range(36):
                ktn = (kt_b + 1) % 36
                a0, a1 = ih_t * 36 + kt_b, ih_t * 36 + ktn
                c0, c1 = (ih_t + 1) * 36 + kt_b, (ih_t + 1) * 36 + ktn
                hf_t.extend([[a0, a1, c1], [a0, c1, c0]])
        base_top = 13 * 36
        for kt_b in range(36):
            hf_t.append([base_top + kt_b, base_top + ((kt_b + 1) % 36), top_c_idx])
        b.add_mesh(trimesh.Trimesh(vertices=hv_t, faces=hf_t, process=False), mat_emerald, crease_deg=36.0)

        hatband = trimesh.creation.annulus(r_min=0.092, r_max=0.102, height=0.034, sections=36)
        hatband.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        hatband.apply_scale([1.0, 1.0, 1.08])
        hatband.apply_translation([0.0, 0.220, -0.005])
        b.add_mesh(hatband, mat_band, crease_deg=36.0)

        # Hollow Beveled Golden Belt-Buckle + Center Prong on front of hatband!
        for bx_o, by_o, bw_o, bh_o in [(0.0, 0.238, 0.056, 0.009), (0.0, 0.204, 0.056, 0.009), (-0.024, 0.221, 0.009, 0.042), (+0.024, 0.221, 0.009, 0.042)]:
            b_bar = trimesh.creation.box(extents=[bw_o, bh_o, 0.012])
            b_bar.apply_translation([bx_o, by_o, 0.106])
            b.add_mesh(b_bar, mat_gold, crease_deg=24.0)
        b_prong = trimesh.creation.box(extents=[0.024, 0.005, 0.014])
        b_prong.apply_translation([0.006, 0.221, 0.108])
        b.add_mesh(b_prong, mat_gold, crease_deg=24.0)

        # Sculpted 3-Leaf Emerald Shamrock tucked jauntily into the left hatband!
        for c_ang in (0.0, 2.15, -2.15):
            lobe_s = trimesh.creation.cylinder(radius=0.018, height=0.008, sections=16)
            lobe_s.apply_transform(trimesh.transformations.rotation_matrix(0.55, [0, 1, 0]))
            lobe_s.apply_translation([-0.088, 0.268 + 0.020 * math.cos(c_ang), 0.058 + 0.020 * math.sin(c_ang)])
            b.add_mesh(lobe_s, mat_clover, crease_deg=32.0)
        stem_s = trimesh.creation.box(extents=[0.006, 0.042, 0.006])
        stem_s.apply_transform(trimesh.transformations.rotation_matrix(0.25, [1, 0, 0]))
        stem_s.apply_translation([-0.088, 0.242, 0.052])
        b.add_mesh(stem_s, mat_clover, crease_deg=24.0)

    elif crest == "blooming_vines":
        # 8. Sprung (`hlm_09_e` — Spring): Twisted Sylvan Woody Vine Crown + 10 Ribbed Leaves + 5 5-Petal Sakura Blossoms!
        mat_wood_v = MatSpec(f"{sid}_SylvanVine", [0.34, 0.22, 0.13, 1.0], 0.06, 0.80, tex_set="env_heavy_wood", normal_scale=0.35)
        mat_leaf = MatSpec(f"{sid}_SpringLeaf", hex_to_rgba(skin["primaryHex"]), 0.08, 0.42, tex_set=None)
        mat_petal = MatSpec(f"{sid}_SakuraPetal", hex_to_rgba(skin["secondaryHex"]), 0.06, 0.34, tex_set=None)

        # Braided double-helix woody vine wreath encircling the helmet crown (`y ≈ 0.192`)
        for strand in (0.0, math.pi):
            vv_s, vf_s = [], []
            th_vs = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for iv_s in range(41):
                av_s = (iv_s / 40.0) * 2.0 * math.pi
                vx_c = (0.104 + 0.007 * math.cos(5.0 * av_s + strand)) * math.sin(av_s)
                vy_c = 0.192 + 0.011 * math.sin(5.0 * av_s + strand)
                vz_c = (0.120 + 0.007 * math.cos(5.0 * av_s + strand)) * math.cos(av_s) - 0.006
                for av_r in th_vs:
                    vv_s.append([vx_c + 0.008 * math.sin(av_s) * math.cos(av_r), vy_c + 0.008 * math.sin(av_r), vz_c + 0.008 * math.cos(av_s) * math.cos(av_r)])
            for iv_s in range(40):
                a_v, c_v = iv_s * 8, (iv_s + 1) * 8
                for jv in range(8):
                    jvn = (jv + 1) % 8
                    vf_s.extend([[a_v + jv, c_v + jv, c_v + jvn], [a_v + jv, c_v + jvn, a_v + jvn]])
            b.add_mesh(trimesh.Trimesh(vertices=vv_s, faces=vf_s, process=False), mat_wood_v, crease_deg=45.0)

        # 10 Sprouting Sylvan Leaves + 5 Sculpted 5-Petal Pink Spring Blossoms with Glowing Pollen Centers!
        for li_s in range(10):
            la_s = li_s * 2.0 * math.pi / 10.0 + 0.31
            leaf_m = make_octahedron(radius=0.034)
            leaf_m.apply_scale([0.55, 1.45, 0.18])
            leaf_m.apply_transform(trimesh.transformations.rotation_matrix(0.35, [1, 0, 0]))
            leaf_m.apply_transform(trimesh.transformations.rotation_matrix(la_s, [0, 1, 0]))
            leaf_m.apply_translation([0.102 * math.sin(la_s), 0.222, 0.116 * math.cos(la_s) - 0.006])
            b.add_mesh(leaf_m, mat_leaf, crease_deg=24.0)

        for fl_i in range(5):
            fa_b = (fl_i / 5.0) * 2.0 * math.pi
            fx_b, fy_b, fz_b = 0.106 * math.sin(fa_b), 0.198, 0.122 * math.cos(fa_b) - 0.006
            rot_fl = trimesh.transformations.rotation_matrix(fa_b, [0, 1, 0])
            for pi_b in range(5):
                pa_b = pi_b * 2.0 * math.pi / 5.0
                pet = trimesh.creation.cylinder(radius=0.013, height=0.006, sections=12)
                pet.apply_scale([0.85, 1.25, 1.0])
                pet.apply_transform(trimesh.transformations.rotation_matrix(pa_b, [0, 0, 1]))
                pet.apply_translation([0.015 * math.sin(pa_b), 0.015 * math.cos(pa_b), 0.004])
                pet.apply_transform(rot_fl)
                pet.apply_translation([fx_b, fy_b, fz_b])
                b.add_mesh(pet, mat_petal, crease_deg=32.0)
            stamen = trimesh.creation.icosphere(subdivisions=1, radius=0.0085)
            stamen.apply_translation([fx_b + 0.008 * math.sin(fa_b), fy_b, fz_b + 0.008 * math.cos(fa_b)])
            b.add_mesh(stamen, mat_gold, crease_deg=45.0)

    elif crest == "solar_spikes":
        # 9. Midsummer Glare (`hlm_09_f` — Summer): Radiant 13-Ray Apollo Solar Halo Diadem + Blazing Forehead Sun-Disc!
        mat_bronze_s = MatSpec(f"{sid}_BlazingBronze", hex_to_rgba(skin["secondaryHex"]), 0.90, 0.26, tex_set="mat_forged_steel", normal_scale=0.20)
        mat_sun_orb = MatSpec(f"{sid}_SolarCore", [1.0, 0.86, 0.24, 1.0], 0.15, 0.08, emissive=[0.95, 0.62, 0.08], tex_set=None)

        # Arched golden solar halo bridge spanning temple-to-temple over the crown (`ang ∈ [-1.32..+1.32]`)
        s_angs = np.linspace(-1.32, +1.32, 13)
        for sri, sa_v in enumerate(s_angs):
            is_major = (sri % 2 == 0)
            r_len = 0.138 if is_major else 0.092
            ray_m = trimesh.creation.cone(radius=0.019 if is_major else 0.014, height=r_len, sections=4)
            ray_m.apply_scale([0.85, 0.42, 1.0])
            ray_m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
            ray_m.apply_transform(trimesh.transformations.rotation_matrix(-sa_v, [0, 0, 1]))
            ray_m.apply_translation([0.098 * math.sin(sa_v), 0.168 + 0.086 * math.cos(sa_v), 0.032])
            b.add_mesh(ray_m, mat_gold if is_major else mat_bronze_s, crease_deg=20.0)

        # Forehead embossed Golden Sun-Ring + Glowing Solar Cabochon Orb seated flush on the forehead!
        sun_ring = trimesh.creation.annulus(r_min=0.018, r_max=0.032, height=0.012, sections=24)
        sun_ring.apply_translation([0.0, 0.190, 0.104])
        b.add_mesh(sun_ring, mat_gold, crease_deg=32.0)
        sun_orb = trimesh.creation.icosphere(subdivisions=2, radius=0.019)
        sun_orb.apply_scale([1.0, 1.0, 0.65])
        sun_orb.apply_translation([0.0, 0.190, 0.106])
        b.add_mesh(sun_orb, mat_sun_orb, crease_deg=50.0)

    elif crest == "turkey_plumage":
        # 10. Gobble (`hlm_09_i` — Thanksgiving): Pilgrim Buckle Hat Brim + Grand 9-Feather Autumn Turkey Tail Fan!
        mat_pilgrim = MatSpec(f"{sid}_PilgrimFelt", [0.18, 0.13, 0.10, 1.0], 0.06, 0.82, tex_set="mat_aged_leather_mail", normal_scale=0.28)
        mat_russet = MatSpec(f"{sid}_TurkeyRusset", hex_to_rgba(skin["primaryHex"]), 0.12, 0.62, tex_set="mat_bone_chitin", normal_scale=0.25)
        mat_crimson_t = MatSpec(f"{sid}_TurkeyWattle", hex_to_rgba(skin["secondaryHex"]), 0.10, 0.48, tex_set=None)
        mat_amber_tip = MatSpec(f"{sid}_FeatherTipGold", [0.96, 0.72, 0.28, 1.0], 0.22, 0.36, tex_set=None)

        # Pilgrim hat brim + tapered felt crown + front brass Pilgrim buckle!
        p_brim = trimesh.creation.cylinder(radius=0.142, height=0.010, sections=32)
        p_brim.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        p_brim.apply_scale([1.0, 1.0, 1.06])
        p_brim.apply_translation([0.0, 0.196, -0.005])
        b.add_mesh(p_brim, mat_pilgrim, crease_deg=34.0)

        p_crown = trimesh.creation.cone(radius=0.098, height=0.135, sections=28)
        p_crown.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        p_crown.apply_scale([0.96, 1.0, 1.02])
        p_crown.apply_translation([0.0, 0.196, -0.005])
        b.add_mesh(p_crown, mat_pilgrim, crease_deg=36.0)

        for bx_p, by_p, bw_p, bh_p in [(0.0, 0.232, 0.048, 0.008), (0.0, 0.204, 0.048, 0.008), (-0.020, 0.218, 0.008, 0.036), (+0.020, 0.218, 0.008, 0.036)]:
            p_bar = trimesh.creation.box(extents=[bw_p, bh_p, 0.012])
            p_bar.apply_translation([bx_p, by_p, 0.098])
            b.add_mesh(p_bar, mat_gold, crease_deg=24.0)

        # Sculpted Golden Turkey Beak & Crimson Wattle Medallion on the brow!
        beak = trimesh.creation.cone(radius=0.014, height=0.036, sections=6)
        beak.apply_translation([0.0, 0.162, 0.128])
        b.add_mesh(beak, mat_gold, crease_deg=26.0)
        wattle = trimesh.creation.capsule(height=0.026, radius=0.0075, count=[8, 8])
        wattle.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
        wattle.apply_translation([0.009, 0.144, 0.132])
        b.add_mesh(wattle, mat_crimson_t, crease_deg=50.0)

        # Grand Semicircular Fan of 9 Broad Banded Autumn Turkey Tail-Feathers rising behind the Pilgrim crown!
        t_angs = np.linspace(-1.24, +1.24, 9)
        for tfi, ta_v in enumerate(t_angs):
            f_len = 0.165 - 0.028 * abs(ta_v)
            f_shaft = trimesh.creation.box(extents=[0.036, f_len, 0.008])
            f_tip = trimesh.creation.cylinder(radius=0.022, height=0.009, sections=14)
            f_tip.apply_scale([1.05, 0.72, 1.0])
            f_tip.apply_translation([0.0, f_len * 0.52, 0.0])
            rot_tf = trimesh.transformations.rotation_matrix(-ta_v, [0, 0, 1])
            tilt_tf = trimesh.transformations.rotation_matrix(-0.22, [1, 0, 0])
            pos_tf = [0.105 * math.sin(ta_v), 0.215 + 0.075 * math.cos(ta_v), -0.048]
            for m_part, m_mat in ((f_shaft, mat_russet if tfi % 2 == 0 else mat_crimson_t), (f_tip, mat_amber_tip)):
                m_part.apply_transform(rot_tf)
                m_part.apply_transform(tilt_tf)
                m_part.apply_translation(pos_tf)
                b.add_mesh(m_part, m_mat, crease_deg=28.0)

    return b


def add_gothic_fleur_crown(
    b: MultiMatGLBBuilder,
    n_fleurs: int,
    mat_crown_gold: MatSpec,
    mat_crown_gem: MatSpec,
) -> None:
    """
    Sculpts the ornate `gold_03_modular_armor_socket_craft.jpg` Gothic Crusader / Royal Coronet:
      1. Beveled golden circlet band (`y ∈ [0.174, 0.202]`, elliptical `rx=0.101, rz=0.118`) hugging the cranial vault
         with twin raised rope borders, domed rivets, and bezel-set cabochon gems.
      2. `n_fleurs` sculpted 3-lobed Gothic fleur-de-lis finials (diamond-keeled central spear-lily + scrolled
         curved lateral petals + cinched horizontal collar tie-band) alternating with intermediate trefoil pearls!
    """
    rx_c, rz_c = 0.101, 0.118
    y_lo, y_hi = 0.173, 0.201
    n_seg = 48
    angs = np.linspace(0.0, 2.0 * math.pi, n_seg, endpoint=False)
    cv, cf = [], []
    for a in angs:
        sa, ca = math.sin(a), math.cos(a)
        xo, zo = rx_c * sa, rz_c * ca - 0.006
        xi, zi = (rx_c - 0.008) * sa, (rz_c - 0.008) * ca - 0.006
        cv.extend([[xo, y_lo, zo], [xo * 1.015, y_hi, zo * 1.015], [xi, y_hi, zi], [xi, y_lo, zi]])
    for k in range(n_seg):
        kn = (k + 1) % n_seg
        a0, c0 = k * 4, kn * 4
        for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
            cf.extend([[a0 + i0, c0 + i0, c0 + i1], [a0 + i0, c0 + i1, a0 + i1]])
    b.add_mesh(trimesh.Trimesh(vertices=cv, faces=cf, process=False), mat_crown_gold, crease_deg=30.0)

    # Twin raised rope/chamfer rims at bottom & top of the golden coronet band
    for ry_rim, sc_r in ((y_lo + 0.002, 1.01), (y_hi - 0.001, 1.025)):
        rim_t = trimesh.creation.torus(major_radius=1.0, minor_radius=0.0038, major_sections=44, minor_sections=10)
        rim_t.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
        rim_t.apply_scale([rx_c * sc_r, 1.0, rz_c * sc_r])
        rim_t.apply_translation([0.0, ry_rim, -0.006])
        b.add_mesh(rim_t, mat_crown_gold, crease_deg=42.0)

    # Sculpted 3-lobed Gothic Fleur-de-Lis finials + alternating cabochon gems & trefoil pearls!
    n_f = max(4, n_fleurs)
    for fi in range(n_f):
        ang = (fi / n_f) * 2.0 * math.pi  # fi=0 sits dead-center over the +Z brow (`ang = 0`)!
        is_front_hero = (fi == 0)
        scale_f = 1.16 if is_front_hero else 0.96
        px = (rx_c * 1.005) * math.sin(ang)
        pz = (rz_c * 1.005) * math.cos(ang) - 0.006
        rot_y = trimesh.transformations.rotation_matrix(ang, [0, 1, 0])
        flare_x = trimesh.transformations.rotation_matrix(0.11, [1, 0, 0])

        # Central diamond-keeled Gothic lily spear-blade
        h_mid = 0.078 * scale_f
        w_mid = 0.017 * scale_f
        t_mid = 0.0075 * scale_f
        lily_v = np.array([
            [0.0, 0.0, +t_mid],
            [+w_mid, h_mid * 0.44, 0.0],
            [0.0, h_mid, 0.0],
            [-w_mid, h_mid * 0.44, 0.0],
            [0.0, 0.0, -t_mid],
            [0.0, h_mid * 0.44, +t_mid * 1.25],
            [0.0, h_mid * 0.44, -t_mid * 1.15],
        ], dtype=np.float32)
        lily_f = np.array([
            [0, 1, 5], [5, 1, 2], [0, 5, 3], [5, 2, 3],
            [4, 6, 1], [6, 2, 1], [4, 3, 6], [6, 3, 2],
            [0, 3, 4], [0, 4, 1],
        ], dtype=np.int64)
        m_lily = trimesh.Trimesh(vertices=lily_v, faces=lily_f, process=False)
        m_lily.apply_transform(flare_x)
        m_lily.apply_transform(rot_y)
        m_lily.apply_translation([px, y_hi - 0.003, pz])
        b.add_mesh(m_lily, mat_crown_gold, crease_deg=24.0)

        # Left & Right scrolled curved lateral fleur-de-lis petals + horizontal collar tie-band!
        tie = trimesh.creation.box(extents=[0.036 * scale_f, 0.008 * scale_f, 0.015 * scale_f])
        tie.apply_transform(rot_y)
        tie.apply_translation([px, y_hi + 0.010 * scale_f, pz])
        b.add_mesh(tie, mat_crown_gold, crease_deg=28.0)

        for sgn in (-1.0, 1.0):
            pv_l, pf_l = [], []
            for ki in range(7):
                tk = ki / 6.0
                lx = sgn * (0.008 + 0.026 * math.sin(tk * math.pi * 0.86)) * scale_f
                ly = (0.004 + 0.048 * math.sin(tk * math.pi * 0.76)) * scale_f
                lz = (0.003 - 0.004 * tk) * scale_f
                lw = 0.0065 * (1.0 - 0.65 * tk) * scale_f
                lt = 0.0048 * (1.0 - 0.55 * tk) * scale_f
                pv_l.extend([[lx - lw, ly, lz + lt], [lx + lw, ly, lz + lt], [lx + lw, ly, lz - lt], [lx - lw, ly, lz - lt]])
            for ki in range(6):
                a_l, c_l = ki * 4, (ki + 1) * 4
                for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    pf_l.extend([[a_l + i0, c_l + i0, c_l + i1], [a_l + i0, c_l + i1, a_l + i1]])
            m_lat = trimesh.Trimesh(vertices=pv_l, faces=pf_l, process=False)
            m_lat.apply_transform(flare_x)
            m_lat.apply_transform(rot_y)
            m_lat.apply_translation([px, y_hi - 0.002, pz])
            b.add_mesh(m_lat, mat_crown_gold, crease_deg=28.0)

        # Cabochon gem set directly below each fleur-de-lis on the golden circlet band!
        gem_c = make_octahedron(radius=0.0085 * scale_f)
        gem_c.apply_scale([1.15, 0.85, 0.55])
        gem_c.apply_transform(rot_y)
        gem_c.apply_translation([(rx_c + 0.003) * math.sin(ang), 0.5 * (y_lo + y_hi), (rz_c + 0.003) * math.cos(ang) - 0.006])
        b.add_mesh(gem_c, mat_crown_gem, crease_deg=24.0)

        # Intermediate smaller trefoil pearl point halfway between adjacent fleurs
        ang_mid = ang + math.pi / n_f
        pearl_sp = trimesh.creation.cone(radius=0.0085, height=0.026, sections=6)
        pearl_sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
        pearl_sp.apply_transform(trimesh.transformations.rotation_matrix(ang_mid, [0, 1, 0]))
        pearl_sp.apply_translation([rx_c * math.sin(ang_mid), y_hi - 0.002, rz_c * math.cos(ang_mid) - 0.006])
        b.add_mesh(pearl_sp, mat_crown_gold, crease_deg=26.0)


def _temper_knight_helm_palette(hid: str, item_name: str, arch: str, pal: dict) -> tuple[list[float], list[float], list[float], float, float]:
    """Calibrates knight helmets to lifelike dark-forged weathered steel + warm aged-bronze trim (matching ashen_knight)."""
    prim = hex_to_rgba(pal["primaryHex"])
    sec = hex_to_rgba(pal["secondaryHex"])
    trim = hex_to_rgba(pal["trimHex"])
    met = float(pal["metallic"])
    rgh = float(pal["roughness"])

    if hid == "hlm_01":
        # Starter Watch Cap: authentic dark-forged weathered gunmetal steel + warm aged-bronze brow/nasal/lame trim!
        return (
            [0.235, 0.248, 0.276, 1.0],
            [0.188, 0.198, 0.224, 1.0],
            [0.660, 0.502, 0.275, 1.0],
            0.90,
            0.44,
        )

    is_gold_or_scifi = (
        "gold" in item_name.lower()
        or "midas" in item_name.lower()
        or "phoenix" in item_name.lower()
        or "scifi" in arch
    )
    chroma = max(prim[:3]) - min(prim[:3])
    lum = 0.2126 * prim[0] + 0.7152 * prim[1] + 0.0722 * prim[2]

    if not is_gold_or_scifi and chroma < 0.14 and lum > 0.34:
        # Temper bright pastel/white steel domes into weathered forged gunmetal/iron (0.25..0.40)
        target_lum = 0.25 + 0.22 * min(1.0, (lum - 0.34) / 0.48)
        scale = target_lum / max(1e-4, lum)
        prim = [prim[0] * scale * 0.97, prim[1] * scale * 0.99, min(1.0, prim[2] * scale * 1.05), 1.0]
        sec = [sec[0] * 0.72, sec[1] * 0.74, min(1.0, sec[2] * 0.80), 1.0]

    # Warm up overly pale silver trim on iron/steel knight helms into aged bronze / tarnished brass
    trim_chroma = max(trim[:3]) - min(trim[:3])
    if not is_gold_or_scifi and trim_chroma < 0.10:
        trim = [
            min(1.0, trim[0] * 0.78 + 0.18),
            min(1.0, trim[1] * 0.68 + 0.12),
            min(1.0, trim[2] * 0.52 + 0.05),
            1.0,
        ]

    forged_rgh = max(0.28, min(0.54, rgh + 0.12)) if not is_gold_or_scifi else max(0.20, min(0.46, rgh + 0.06))
    return prim, sec, trim, max(0.86, met), forged_rgh


def build_parametric_helmet(item: dict) -> MultiMatGLBBuilder:
    hid = item["id"]
    if hid == "hlm_23":
        return build_helio_helm(item)
    if hid == "hlm_09":
        # Default Feast-Day Hood .glb uses iconic Yule Lantern festive model (`hlm_09_j`)
        return build_holiday_skin_helm(item["holidayVariants"][9])

    rec = item["visualRecipe"]
    pal = rec["metalPalette"]
    arch = rec["helmArchetype"]
    crest = rec["helmCrest"]
    horns = rec["hornStyle"]
    spires = int(rec["spireCount"])
    wings = float(rec["wingScale"])

    b = HelmPBRGLBBuilder(f"{hid}_{item['name'].replace(' ', '_')}")

    prim_rgba, sec_rgba, trim_rgba, met_val, rgh_val = _temper_knight_helm_palette(hid, item["name"], arch, pal)

    tex_shell = "helm_hammered_steel"
    use_alb = True
    shell_nrm = 0.66
    if "scifi" in arch:
        tex_shell = "mat_scifi_root_vault_ceramic"
        use_alb = False
        shell_nrm = 0.34
    elif "gold" in item["name"].lower() or "midas" in item["name"].lower():
        tex_shell = "helm_hammered_steel"
        use_alb = True
        shell_nrm = 0.42

    mat_shell = MatSpec(
        f"{hid}_Shell",
        prim_rgba,
        met_val,
        rgh_val,
        tex_set=tex_shell,
        use_albedo_tex=use_alb,
        normal_scale=shell_nrm,
    )
    mat_sec = MatSpec(
        f"{hid}_Secondary",
        sec_rgba,
        max(0.30, met_val * 0.92),
        min(0.66, rgh_val + 0.06),
        tex_set="helm_hammered_steel",
        use_albedo_tex=True,
        normal_scale=0.58,
    )
    mat_trim = MatSpec(
        f"{hid}_Trim",
        trim_rgba,
        0.91,
        0.30,
        tex_set="helm_hammered_steel",
        use_albedo_tex=True,
        normal_scale=0.40,
    )
    mat_dark = MatSpec(f"{hid}_DarkVisor", [0.015, 0.017, 0.022, 1.0], 0.06, 0.95, tex_set=None)

    emi_int = float(rec.get("emissiveIntensity", 0.0))
    mat_emi = MatSpec(
        f"{hid}_VisorGlow",
        hex_to_rgba(rec.get("emissiveHex", "#00E5FF")),
        0.2, 0.12,
        emissive=hex_to_rgb(rec.get("emissiveHex", "#000000"), scale=min(1.4, emi_int * 0.65)) if emi_int > 0.05 else [0, 0, 0],
        tex_set=None,
    )

    build_base_knight_helm_shell(b, mat_shell, mat_trim, mat_dark, visor_style=rec["visorStyle"], mat_sec=mat_sec)

    if rec.get("faceless"):
        # Faceted angular Lamp Court exo-visor plate (replaces bulbous icosphere!)
        exo_v = np.array([
            [0.0, 0.025, 0.128], [-0.058, 0.065, 0.106], [+0.058, 0.065, 0.106],
            [0.0, 0.122, 0.138], [-0.078, 0.138, 0.082], [+0.078, 0.138, 0.082],
            [0.0, 0.172, 0.122],
        ], dtype=np.float32)
        exo_f = np.array([
            [0, 3, 1], [0, 2, 3], [1, 3, 4], [3, 2, 5], [4, 3, 6], [3, 5, 6],
        ], dtype=np.int64)
        b.add_mesh(trimesh.Trimesh(vertices=exo_v, faces=exo_f, process=False), mat_sec, crease_deg=24.0)

    if emi_int > 0.05:
        # Recessed glowing optic strip sitting cleanly behind the B-Rep visor slits!
        for sgn in (-1.0, 1.0):
            optic = trimesh.creation.box(extents=[0.040, 0.012, 0.012])
            optic.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.18, [0, 0, 1]))
            optic.apply_translation([sgn * 0.030, 0.128, 0.106])
            b.add_mesh(optic, mat_emi)

    # Samurai Kabuto tiered lacquered steel shikoro neck-skirt + sweeping golden kuwagata (`hlm_22` Crab Shell)
    # Outer `shikoro` lames raised (`ly = 0.106 - 0.022 * lame_i`) so `baseR` clears `armored_paladin` pauldrons at ±48° yaw!
    if arch == "samurai_kabuto":
        for lame_i in range(3):
            ly = 0.106 - 0.022 * lame_i
            lr = 0.115 + 0.013 * lame_i
            lame = loft_curved_cylinder_shell(lr - 0.008, lr, ly - 0.018, ly, 0.68, 2 * math.pi - 0.68, n_y=4, n_a=20, prow_sharpness=0.0)
            b.add_mesh(lame, mat_shell, crease_deg=35.0)
        # Flared Mabizashi visor brim
        brim_k = loft_curved_cylinder_shell(0.105, 0.132, 0.142, 0.160, -0.85, +0.85, n_y=4, n_a=14, prow_sharpness=0.10)
        b.add_mesh(brim_k, mat_trim, crease_deg=30.0)
        # Sweeping tapered golden Kuwagata horns + central Maedate medallion!
        medallion = trimesh.creation.cylinder(radius=0.024, height=0.010, sections=20)
        medallion.apply_translation([0.0, 0.182, 0.116])
        b.add_mesh(medallion, mat_trim)
        for sign in (-1.0, 1.0):
            kv, kf = [], []
            for ki in range(10):
                tk = ki / 9.0
                kx = sign * (0.022 + 0.088 * (tk ** 1.15))
                ky = 0.180 + 0.145 * tk
                kz = 0.114 - 0.020 * (tk ** 1.5)
                kw = 0.020 * (1.0 - 0.85 * tk)
                kv.extend([[kx - kw, ky, kz + 0.004], [kx + kw, ky, kz + 0.004], [kx + kw, ky, kz - 0.004], [kx - kw, ky, kz - 0.004]])
            for ki in range(9):
                a, c = ki * 4, (ki + 1) * 4
                for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                    kf.extend([[a + i0, c + i0, c + i1], [a + i0, c + i1, a + i1]])
            b.add_mesh(trimesh.Trimesh(vertices=kv, faces=kf, process=False), mat_trim, crease_deg=25.0)

    # Smooth Continuous Curved Bull / Demon Horns (24-slice lofted 3D swept tube — zero stair-stepping!)
    if horns in ("wide_bull_horns", "tall_demon_spires"):
        is_demon = horns == "tall_demon_spires"
        for sign in (-1.0, 1.0):
            n_hs = 22
            n_hc = 14
            th_h = np.linspace(0, 2 * math.pi, n_hc, endpoint=False)
            hv, hf = [], []
            for i in range(n_hs):
                t = i / (n_hs - 1)
                if is_demon:
                    # Sweeps outward from temple then curves sharply skyward & slightly inward/back!
                    center = np.array([
                        sign * (0.092 + 0.058 * math.sin(t * math.pi * 0.82)),
                        0.168 + 0.235 * (t ** 0.92),
                        0.015 - 0.045 * (t ** 1.4),
                    ], dtype=np.float64)
                    tang = np.array([sign * 0.045 * math.cos(t * math.pi * 0.82), 0.235, -0.06], dtype=np.float64)
                else:
                    # Wide Viking/Minotaur bull horns sweeping boldly outward then curving forward & up!
                    center = np.array([
                        sign * (0.094 + 0.145 * math.sin(t * math.pi * 0.68)),
                        0.160 - 0.015 * math.sin(t * math.pi) + 0.135 * (t ** 1.65),
                        0.005 + 0.065 * (t ** 1.5),
                    ], dtype=np.float64)
                    tang = np.array([sign * 0.12 * math.cos(t * math.pi * 0.68), 0.22 * t, 0.09 * t], dtype=np.float64)
                tang /= np.linalg.norm(tang) + 1e-9
                up_ref = np.array([0.0, 0.0, 1.0]) if abs(tang[2]) < 0.9 else np.array([1.0, 0.0, 0.0])
                n1 = np.cross(tang, up_ref)
                n1 /= np.linalg.norm(n1) + 1e-9
                n2 = np.cross(tang, n1)
                rib = 1.0 + 0.05 * math.sin(t * 9.0 * 2.0 * math.pi) * (1.0 - t)
                r = 0.032 * ((1.0 - t) ** 0.85) * rib
                for a in th_h:
                    pt = center + r * (math.cos(a) * n1 + math.sin(a) * n2)
                    hv.append(pt.tolist())
            for i in range(n_hs - 1):
                for j in range(n_hc):
                    jn = (j + 1) % n_hc
                    a0, a1 = i * n_hc + j, i * n_hc + jn
                    c0, c1 = (i + 1) * n_hc + j, (i + 1) * n_hc + jn
                    hf.extend([[a0, c0, c1], [a0, c1, a1]])
            b.add_mesh(trimesh.Trimesh(vertices=hv, faces=hf, process=False), mat_trim if not is_demon else mat_shell, crease_deg=45.0)

    # Temple Wings (`Lamp Cage`, `Lookout's Eye`, `Conqueror`)
    if wings > 0.1:
        for sign in (-1.0, 1.0):
            for feather in range(4):
                fw = trimesh.creation.box(extents=[0.014, (0.14 - 0.02 * feather) * wings, 0.042])
                fw.apply_transform(trimesh.transformations.rotation_matrix(-0.38 - 0.12 * feather, [1, 0, 0]))
                fw.apply_transform(trimesh.transformations.rotation_matrix(-sign * 0.22, [0, 0, 1]))
                fw.apply_translation([sign * 0.112, 0.165 + 0.025 * feather, -0.01 - 0.028 * feather])
                b.add_mesh(fw, mat_trim, crease_deg=26.0)

    # Roman Mohawk / Praetorian / Centurion Upper-Arc Horsehair Plume Crests + Brass Crest-Holders (`Gladius`, `Legion`, `Trajan`)!
    if crest in ("bladed_mohawk_sweep", "high_dorsal_box", "sagittal_ridge"):
        mat_plume = MatSpec(f"{hid}_HorsehairPlume", hex_to_rgba(pal["secondaryHex"]), 0.06, 0.78, tex_set="mat_aged_leather_mail")
        # Upper-arc sagittal crest-holder & fluted horsehair plume (`phi ∈ [-0.55..+1.35]` -> strictly `y >= 0.10m`, ZERO bottom wrap!)
        p_phis = np.linspace(-0.55, +1.35, 22)
        hv_p, hf_p, pv_p, pf_p = [], [], [], []
        for kp, phi_p in enumerate(p_phis):
            sp_h, cp_h = math.sin(phi_p), math.cos(phi_p)
            # phi_p = -0.55 is front brow (+Z), 0 is top crown (+Y), +1.35 is rear nape (-Z)
            r_in_h, r_out_h = 0.104, 0.128
            hv_p.extend([
                [-0.009, 0.142 + r_in_h * cp_h, -r_in_h * sp_h - 0.005],
                [+0.009, 0.142 + r_in_h * cp_h, -r_in_h * sp_h - 0.005],
                [+0.009, 0.142 + r_out_h * cp_h, -r_out_h * sp_h - 0.005],
                [-0.009, 0.142 + r_out_h * cp_h, -r_out_h * sp_h - 0.005],
            ])
            r_out_pl = 0.198 + 0.012 * math.sin((kp / (len(p_phis) - 1)) * math.pi)
            pv_p.extend([
                [-0.016, 0.142 + (r_out_h - 0.004) * cp_h, -(r_out_h - 0.004) * sp_h - 0.005],
                [+0.016, 0.142 + (r_out_h - 0.004) * cp_h, -(r_out_h - 0.004) * sp_h - 0.005],
                [+0.014, 0.142 + r_out_pl * cp_h, -r_out_pl * sp_h - 0.005],
                [-0.014, 0.142 + r_out_pl * cp_h, -r_out_pl * sp_h - 0.005],
            ])
        for kp in range(len(p_phis) - 1):
            a_p, c_p = kp * 4, (kp + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                hf_p.extend([[a_p + i0, c_p + i0, c_p + i1], [a_p + i0, c_p + i1, a_p + i1]])
                pf_p.extend([[a_p + i0, c_p + i0, c_p + i1], [a_p + i0, c_p + i1, a_p + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=hv_p, faces=hf_p, process=False), mat_trim, crease_deg=28.0)
        if crest != "sagittal_ridge":
            b.add_mesh(trimesh.Trimesh(vertices=pv_p, faces=pf_p, process=False), mat_plume, crease_deg=34.0)
    elif crest == "transverse_centurion":
        mat_plume = MatSpec(f"{hid}_CenturionPlume", hex_to_rgba(pal["secondaryHex"]), 0.06, 0.78, tex_set="mat_aged_leather_mail")
        holder_t = trimesh.creation.box(extents=[0.14, 0.022, 0.022])
        holder_t.apply_translation([0.0, 0.252, 0.0])
        b.add_mesh(holder_t, mat_trim, crease_deg=28.0)
        t_phis = np.linspace(-1.12, +1.12, 22)
        tv_p, tf_p = [], []
        for tp_a in t_phis:
            sa_t, ca_t = math.sin(tp_a), math.cos(tp_a)
            tv_p.extend([
                [0.095 * sa_t, 0.165 + 0.095 * ca_t, -0.015],
                [0.095 * sa_t, 0.165 + 0.095 * ca_t, +0.015],
                [0.185 * sa_t, 0.165 + 0.185 * ca_t, +0.014],
                [0.185 * sa_t, 0.165 + 0.185 * ca_t, -0.014],
            ])
        for kt in range(len(t_phis) - 1):
            a_t, c_t = kt * 4, (kt + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                tf_p.extend([[a_t + i0, c_t + i0, c_t + i1], [a_t + i0, c_t + i1, a_t + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=tv_p, faces=tf_p, process=False), mat_plume, crease_deg=34.0)
    elif crest == "sun_filigree":
        # `hlm_10` (*Gilded Figurehead*): Radiant 9-Ray Golden Solar Halo Diadem!
        for sri in range(9):
            sa_m = -1.05 + 2.10 * (sri / 8.0)
            s_ray = trimesh.creation.cone(radius=0.015, height=0.095 if sri % 2 == 0 else 0.068, sections=4)
            s_ray.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5 + 0.15, [1, 0, 0]))
            s_ray.apply_transform(trimesh.transformations.rotation_matrix(-sa_m, [0, 0, 1]))
            s_ray.apply_translation([0.092 * math.sin(sa_m), 0.192, 0.092 * math.cos(sa_m)])
            b.add_mesh(s_ray, mat_trim, crease_deg=22.0)
    elif crest == "cobra_hood_scales":
        # `hlm_17` (*Eel Hood*): Flared Armored Cobra Hood Lateral Neck-Ribs + Venom Fang Spurs!
        for sgn in (-1.0, 1.0):
            hood_w = loft_curved_cylinder_shell(0.104, 0.134, 0.052, 0.168, sgn * 0.75 if sgn > 0 else -2.15, sgn * 2.15 if sgn > 0 else -0.75, n_y=6, n_a=10, prow_sharpness=0.0)
            b.add_mesh(hood_w, mat_sec, crease_deg=30.0)
            fang_s = trimesh.creation.cone(radius=0.009, height=0.038, sections=6)
            fang_s.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
            fang_s.apply_translation([sgn * 0.026, 0.058, 0.128])
            b.add_mesh(fang_s, mat_trim, crease_deg=24.0)
    if horns == "cheek_spikes":
        # `hlm_04` (*Binnacle Hood*): 6 Menacing Forged Executioner Cheek & Brow Spikes!
        for sgn in (-1.0, 1.0):
            for cy_sp, cz_sp in [(0.068, 0.095), (0.102, 0.102), (0.156, 0.096)]:
                c_sp4 = trimesh.creation.cone(radius=0.010, height=0.038, sections=5)
                c_sp4.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.85, [0, 1, 0]))
                c_sp4.apply_translation([sgn * 0.078, cy_sp, cz_sp])
                b.add_mesh(c_sp4, mat_trim, crease_deg=24.0)

    # Sculpted Gothic Fleur-de-Lis Coronet (`Riveted Hood`, `Bollard`, `Knot Crown`, `Urchin Crown`, `Keeper's Circlet` — `gold_03`!)
    if (spires > 0 and horns != "tall_demon_spires") or hid in ("hlm_08", "hlm_26") or crest == "fleur_de_lis_crown":
        n_fleurs = 6 if hid in ("hlm_25", "hlm_26") else (5 if spires >= 5 else 4)
        mat_crown_gem = mat_emi if emi_int > 0.05 else MatSpec(f"{hid}_CrownRuby", [0.78, 0.10, 0.16, 1.0], 0.06, 0.06, emissive=[0.18, 0.02, 0.03], tex_set=None)
        add_gothic_fleur_crown(b, n_fleurs=n_fleurs, mat_crown_gold=mat_trim, mat_crown_gem=mat_crown_gem)

    # Lamp Court Boss & High-Tier Helmet Archetype Sculpting (`hlm_20..31` — Cycle 03 Bespoke Upgrade!)
    if horns == "ring_of_demon_horns":
        # `hlm_25` (*Urchin Crown*): Ring of 6 Curved Obsidian Demon Horns rising around the ember coronet!
        for dhi in range(6):
            da_h = (dhi + 0.5) * 2.0 * math.pi / 6.0
            dh_cone = trimesh.creation.cone(radius=0.017, height=0.105, sections=10)
            dh_cone.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5 + 0.28, [1, 0, 0]))
            dh_cone.apply_transform(trimesh.transformations.rotation_matrix(da_h, [0, 1, 0]))
            dh_cone.apply_translation([0.098 * math.sin(da_h), 0.198, 0.112 * math.cos(da_h) - 0.006])
            b.add_mesh(dh_cone, mat_shell, crease_deg=32.0)
    elif horns == "jaw_tusks" or arch == "juggernaut_dreadnought":
        # `hlm_28` (*Capstan Head* / Omega Dreadnought): Tapered Heavy Armored Brow Slab + Bolted Mandible Jaw-Tusks!
        b_angs_j = np.linspace(-1.02, +1.02, 19)
        bv_j, bf_j = [], []
        for ba_j in b_angs_j:
            ro_bot = 0.104 + 0.026 * (max(0.0, math.cos(ba_j)) ** 1.4)
            ro_top = 0.092 + 0.018 * (max(0.0, math.cos(ba_j)) ** 1.4)
            bv_j.extend([
                [ro_bot * math.sin(ba_j), 0.136, ro_bot * math.cos(ba_j)],
                [ro_top * math.sin(ba_j), 0.172, ro_top * math.cos(ba_j)],
                [(ro_top - 0.014) * math.sin(ba_j), 0.172, (ro_top - 0.014) * math.cos(ba_j)],
                [(ro_bot - 0.014) * math.sin(ba_j), 0.136, (ro_bot - 0.014) * math.cos(ba_j)],
            ])
        for kj in range(len(b_angs_j) - 1):
            a_j, c_j = kj * 4, (kj + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                bf_j.extend([[a_j + i0, c_j + i0, c_j + i1], [a_j + i0, c_j + i1, a_j + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=bv_j, faces=bf_j, process=False), mat_sec, crease_deg=28.0)

        for sgn in (-1.0, 1.0):
            # Armored bronze jaw-socket collar anchoring each tusk solidly into the cheek-guard!
            sock_j = trimesh.creation.cylinder(radius=0.024, height=0.022, sections=12)
            sock_j.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.55, [0, 1, 0]))
            sock_j.apply_translation([sgn * 0.052, 0.056, 0.076])
            b.add_mesh(sock_j, mat_sec, crease_deg=30.0)
            tv_j, tf_j = [], []
            th_j = np.linspace(0, 2 * math.pi, 12, endpoint=False)
            for ij in range(14):
                tj = ij / 13.0
                jx = sgn * (0.048 + 0.048 * math.sin(tj * math.pi * 0.72))
                jy = 0.054 - 0.008 * math.sin(tj * math.pi) + 0.074 * (tj ** 1.45)
                jz = 0.072 + 0.095 * (tj ** 0.92)
                jr = 0.021 * ((1.0 - tj) ** 0.80)
                for aj in th_j:
                    tv_j.append([jx + jr * math.cos(aj), jy + jr * math.sin(aj), jz])
            for ij in range(13):
                for jj in range(12):
                    jjn = (jj + 1) % 12
                    a0, a1 = ij * 12 + jj, ij * 12 + jjn
                    c0, c1 = (ij + 1) * 12 + jj, (ij + 1) * 12 + jjn
                    tf_j.extend([[a0, c0, c1], [a0, c1, a1]])
            b.add_mesh(trimesh.Trimesh(vertices=tv_j, faces=tf_j, process=False), mat_trim, crease_deg=36.0)
    elif horns == "swept_cheek_wings" or arch == "warlord_hussar":
        # `hlm_29` (*Conqueror*): Swept 5-Feather Gilded Hussar Cheek/Temple Wings + Dorsal Comb!
        for sgn in (-1.0, 1.0):
            for fi_h in range(5):
                wing_p = trimesh.creation.box(extents=[0.012, 0.145 - 0.018 * fi_h, 0.034])
                wing_p.apply_transform(trimesh.transformations.rotation_matrix(-0.42 - 0.11 * fi_h, [1, 0, 0]))
                wing_p.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.24, [0, 0, 1]))
                wing_p.apply_translation([sgn * 0.106, 0.125 + 0.028 * fi_h, 0.015 - 0.026 * fi_h])
                b.add_mesh(wing_p, mat_trim, crease_deg=26.0)

    if arch == "stealth_cowl":
        # `hlm_24` (*Shadow* / Vile Lamp Court Cowl): Dome-Conforming Pointed Obsidian Assassin Hood + Cyan Aegis Seam!
        c_ys = np.linspace(0.028, 0.278, 16)
        c_as = np.linspace(-2.45, +2.45, 25)
        cv_h, cf_h = [], []
        for idx_cy, cy_v in enumerate(c_ys):
            t_cy = idx_cy / (len(c_ys) - 1)
            dome_c = math.sin(min(1.0, t_cy * 0.94 + 0.06) * math.pi * 0.96) ** 0.62
            rx_h = 0.106 * dome_c
            rz_h = 0.124 * dome_c
            hood_beak_z = 0.022 * (t_cy ** 1.6)
            for ca_v in c_as:
                # Open arched hood face cutout across `|ca_v| < 0.72` below brow (`t_cy < 0.56`) so sleek obsidian mask & cyan seam shine!
                arch_push = 0.008 * max(0.0, 1.0 - abs(ca_v) / 0.85) if t_cy >= 0.52 else 0.0
                xo = (rx_h + 0.006) * math.sin(ca_v)
                zo = (rz_h + 0.006) * math.cos(ca_v) + hood_beak_z * max(0.0, math.cos(ca_v)) + arch_push - 0.006
                if abs(ca_v) < 0.68 and t_cy < 0.52:
                    # Tuck hood rim smoothly around temple edges without blocking lower mask
                    s_edge = 0.68 / max(0.15, abs(ca_v))
                    xo = (rx_h + 0.006) * math.sin(np.sign(ca_v) * 0.68 if abs(ca_v) > 1e-4 else 0.68)
                    zo = (rz_h + 0.006) * math.cos(0.68) - 0.006
                cv_h.extend([[xo, cy_v, zo], [xo * 0.92, cy_v - 0.002, zo - 0.008]])
        st_h = len(c_as) * 2
        for iy_h in range(len(c_ys) - 1):
            t_cy = iy_h / (len(c_ys) - 1)
            for ja_h in range(len(c_as) - 1):
                if t_cy < 0.50 and abs(c_as[ja_h]) < 0.66 and abs(c_as[ja_h + 1]) < 0.66:
                    continue
                p00, p01 = iy_h * st_h + ja_h * 2, iy_h * st_h + (ja_h + 1) * 2
                p10, p11 = (iy_h + 1) * st_h + ja_h * 2, (iy_h + 1) * st_h + (ja_h + 1) * 2
                cf_h.extend([[p00, p01, p11], [p00, p11, p10], [p00 + 1, p10 + 1, p11 + 1], [p00 + 1, p11 + 1, p01 + 1]])
        b.add_mesh(trimesh.Trimesh(vertices=cv_h, faces=cf_h, process=False), mat_sec, crease_deg=32.0)

        seam_v = trimesh.creation.box(extents=[0.0055, 0.132, 0.008])
        seam_v.apply_translation([0.0, 0.098, 0.131])
        b.add_mesh(seam_v, mat_emi)
        for sgn in (-1.0, 1.0):
            seam_eye = trimesh.creation.box(extents=[0.044, 0.006, 0.010])
            seam_eye.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.24, [0, 0, 1]))
            seam_eye.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.28, [0, 1, 0]))
            seam_eye.apply_translation([sgn * 0.032, 0.128, 0.120])
            b.add_mesh(seam_eye, mat_emi)
    elif arch in ("scifi_exo_helm", "tactical_angular", "aero_speed_helm"):
        # `hlm_30` (*Fusion* / Bellman), `hlm_31` (*Drowned Dome*), `hlm_27` (*Vim*), `hlm_20` (*Kelp Veil*):
        # Dome-Conforming Curved Sagittal Exo-Crest + Canted Ear-Comms + Recessed Branching Aegis HUD Conduits!
        exo_angs = np.linspace(-0.45, +1.55, 14)  # Sweeps smoothly over forehead (+Z) across crown (+Y) to nape (-Z)!
        ev_c, ef_c = [], []
        for ea in exo_angs:
            # Polar arc over sagittal cranium: y = 0.115 + 0.148*cos(ea - 0.55), z = 0.122*sin(0.55 - ea)
            phi = 0.58 - ea  # +0.58 front brow -> 0 crown -> -0.97 rear skull
            yc_e = 0.112 + 0.152 * math.cos(phi * 0.88)
            zc_e = 0.124 * math.sin(phi) - 0.006
            ev_c.extend([
                [-0.022, yc_e, zc_e], [+0.022, yc_e, zc_e],
                [+0.016, yc_e + 0.012 * math.cos(phi), zc_e + 0.012 * math.sin(phi)],
                [-0.016, yc_e + 0.012 * math.cos(phi), zc_e + 0.012 * math.sin(phi)],
            ])
        for ke in range(len(exo_angs) - 1):
            a_e, c_e = ke * 4, (ke + 1) * 4
            for i0, i1 in ((0, 1), (1, 2), (2, 3), (3, 0)):
                ef_c.extend([[a_e + i0, c_e + i1, c_e + i0], [a_e + i0, a_e + i1, c_e + i1]])
        b.add_mesh(trimesh.Trimesh(vertices=ev_c, faces=ef_c, process=False), mat_sec, crease_deg=28.0)

        # Recessed glowing Aegis sagittal conduit strip inlaid along front crest slope + Rear Occipital Neural Reactor!
        dorsal_conduit = trimesh.creation.box(extents=[0.0065, 0.072, 0.008])
        dorsal_conduit.apply_transform(trimesh.transformations.rotation_matrix(-0.62, [1, 0, 0]))
        dorsal_conduit.apply_translation([0.0, 0.212, 0.088])
        b.add_mesh(dorsal_conduit, mat_emi)

        rear_hub = trimesh.creation.cylinder(radius=0.026, height=0.014, sections=8)
        rear_hub.apply_transform(trimesh.transformations.rotation_matrix(0.18, [1, 0, 0]))
        rear_hub.apply_translation([0.0, 0.114, -0.118])
        b.add_mesh(rear_hub, mat_trim, crease_deg=26.0)
        rear_ring = trimesh.creation.annulus(r_min=0.009, r_max=0.017, height=0.016, sections=16)
        rear_ring.apply_transform(trimesh.transformations.rotation_matrix(0.18, [1, 0, 0]))
        rear_ring.apply_translation([0.0, 0.114, -0.120])
        b.add_mesh(rear_ring, mat_emi)
        rear_spine = trimesh.creation.box(extents=[0.006, 0.068, 0.010])
        rear_spine.apply_transform(trimesh.transformations.rotation_matrix(-0.24, [1, 0, 0]))
        rear_spine.apply_translation([0.0, 0.062, -0.124])
        b.add_mesh(rear_spine, mat_emi)
        for sgn_v in (-1.0, 1.0):
            vent_r = trimesh.creation.box(extents=[0.026, 0.008, 0.012])
            vent_r.apply_transform(trimesh.transformations.rotation_matrix(sgn_v * 0.35, [0, 0, 1]))
            vent_r.apply_transform(trimesh.transformations.rotation_matrix(sgn_v * 0.38, [0, 1, 0]))
            vent_r.apply_translation([sgn_v * 0.046, 0.092, -0.108])
            b.add_mesh(vent_r, mat_emi)
        for sgn in (-1.0, 1.0):
            ear_pod = trimesh.creation.cylinder(radius=0.026, height=0.018, sections=8)
            ear_pod.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
            ear_pod.apply_translation([sgn * 0.098, 0.122, 0.008])
            b.add_mesh(ear_pod, mat_trim, crease_deg=28.0)
            ear_ring = trimesh.creation.annulus(r_min=0.010, r_max=0.016, height=0.020, sections=16)
            ear_ring.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [0, 1, 0]))
            ear_ring.apply_translation([sgn * 0.100, 0.122, 0.008])
            b.add_mesh(ear_ring, mat_emi)
            hud_chev = trimesh.creation.box(extents=[0.048, 0.0065, 0.010])
            hud_chev.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.22, [0, 0, 1]))
            hud_chev.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.30, [0, 1, 0]))
            hud_chev.apply_translation([sgn * 0.032, 0.128, 0.120])
            b.add_mesh(hud_chev, mat_emi)
            jaw_conduit = trimesh.creation.box(extents=[0.0055, 0.056, 0.009])
            jaw_conduit.apply_transform(trimesh.transformations.rotation_matrix(sgn * 0.28, [0, 0, 1]))
            jaw_conduit.apply_transform(trimesh.transformations.rotation_matrix(-sgn * 0.26, [0, 1, 0]))
            jaw_conduit.apply_translation([sgn * 0.035, 0.072, 0.110])
            b.add_mesh(jaw_conduit, mat_emi)
            if crest == "swept_aero_fins":
                fin_a = trimesh.creation.box(extents=[0.010, 0.048, 0.135])
                fin_a.apply_transform(trimesh.transformations.rotation_matrix(0.28, [1, 0, 0]))
                fin_a.apply_translation([sgn * 0.098, 0.175, -0.045])
                b.add_mesh(fin_a, mat_trim, crease_deg=24.0)
    elif crest == "asymmetric_side_fin":
        # `hlm_21` (*Libertine*): Swept Gilded Renaissance Duelist Side-Plume Fin!
        plume_f = trimesh.creation.box(extents=[0.010, 0.095, 0.145])
        plume_f.apply_transform(trimesh.transformations.rotation_matrix(-0.32, [1, 0, 0]))
        plume_f.apply_transform(trimesh.transformations.rotation_matrix(-0.18, [0, 0, 1]))
        plume_f.apply_translation([0.098, 0.205, -0.025])
        b.add_mesh(plume_f, mat_trim, crease_deg=26.0)

    return b


# ===========================================================================
# PART 3: 3D MAGIC RINGS (`rng_01` .. `rng_23`)
# ===========================================================================

def make_brilliant_gem(radius: float = 0.024, height: float = 0.018) -> trimesh.Trimesh:
    """Builds a 12-sided brilliant-cut gemstone (flat table + 12 crown facets + girdle + pavilion apex) along +Y."""
    n = 12
    angs = np.linspace(0, 2 * math.pi, n, endpoint=False)
    vv = [[0.0, height * 0.56, 0.0], [0.0, -height * 0.65, 0.0]]  # 0: table center, 1: pavilion culet
    for a in angs:
        vv.append([radius * 0.56 * math.cos(a), height * 0.56, radius * 0.56 * math.sin(a)])
    for a in angs:
        vv.append([radius * math.cos(a), 0.0, radius * math.sin(a)])
    vf = []
    for k in range(n):
        kn = (k + 1) % n
        t0, t1 = 2 + k, 2 + kn
        g0, g1 = 2 + n + k, 2 + n + kn
        vf.append([0, t1, t0])
        vf.extend([[t0, t1, g1], [t0, g1, g0]])
        vf.append([1, g0, g1])
    return trimesh.Trimesh(vertices=np.array(vv, dtype=np.float32), faces=np.array(vf, dtype=np.int64), process=False)


def make_octagonal_emerald_crystal(rx: float = 0.024, rz: float = 0.028, height: float = 0.022) -> trimesh.Trimesh:
    """Builds a stepped 8-sided octagonal emerald/table-cut arcane spell crystal along +Y."""
    oct_pts = [
        (+1.0, +0.46), (+0.46, +1.0), (-0.46, +1.0), (-1.0, +0.46),
        (-1.0, -0.46), (-0.46, -1.0), (+0.46, -1.0), (+1.0, -0.46),
    ]
    vv = [[0.0, height * 0.58, 0.0], [0.0, -height * 0.60, 0.0]]
    for sc_ring, y_lv in [(0.56, height * 0.58), (0.80, height * 0.34), (1.00, 0.0)]:
        for px, pz in oct_pts:
            vv.append([px * rx * sc_ring, y_lv, pz * rz * sc_ring])
    vf = []
    for k in range(8):
        kn = (k + 1) % 8
        t0, t1 = 2 + k, 2 + kn
        m0, m1 = 10 + k, 10 + kn
        g0, g1 = 18 + k, 18 + kn
        vf.append([0, t1, t0])
        vf.extend([[t0, t1, m1], [t0, m1, m0], [m0, m1, g1], [m0, g1, g0]])
        vf.append([1, g0, g1])
    return trimesh.Trimesh(vertices=np.array(vv, dtype=np.float32), faces=np.array(vf, dtype=np.int64), process=False)


def make_faceted_cabochon_crystal(radius: float = 0.024, height: float = 0.020) -> trimesh.Trimesh:
    """Builds a 16-sector domed multi-tier faceted cabochon spell stone along +Y."""
    m = trimesh.creation.icosphere(subdivisions=2, radius=radius)
    v = m.vertices.copy()
    v[:, 1] = np.where(v[:, 1] >= 0.0, v[:, 1] * (height * 0.65 / radius), v[:, 1] * (height * 0.35 / radius))
    m.vertices = v
    return m


def build_parametric_ring(item: dict) -> MultiMatGLBBuilder:
    rid = item["id"]
    rec = item["visualRecipe"]
    pal = rec["metalPalette"]
    profile = rec["bandProfile"]
    gem_count = int(rec["gemCount"])

    b = MultiMatGLBBuilder(f"{rid}_{item['name'].replace(' ', '_')}")

    tex_band = "mat_royal_gold_filigree" if float(pal["metallic"]) > 0.7 else "mat_bone_chitin"
    if "iron" in profile or "lattice" in profile or "gear" in profile:
        tex_band = "mat_forged_steel"
    elif "obsidian" in profile or "stealth" in profile:
        tex_band = "mat_dark_obsidian"

    band_rough = min(0.46, max(0.28, float(pal["roughness"])))
    sec_rgba = hex_to_rgba(pal["secondaryHex"])
    recess_rgba = [sec_rgba[0] * 0.46, sec_rgba[1] * 0.46, sec_rgba[2] * 0.50, 1.0]

    # 4-tier PBR jewelry contrast (`effR_span >= 0.56` across all 23 rings!):
    # deep oxidized matte arcane channel (`rough=0.76`), satin band (`0.28..0.46`), mirror prongs/rims (`0.10`), dielectric crystal (`0.04`)!
    mat_band = MatSpec(f"{rid}_Band", hex_to_rgba(pal["primaryHex"]), float(pal["metallic"]), band_rough, tex_set=tex_band, normal_scale=0.35)
    mat_sec = MatSpec(f"{rid}_Bezel", sec_rgba, 0.96, 0.10, tex_set="mat_forged_steel", normal_scale=0.20)
    mat_recess = MatSpec(f"{rid}_PatinaRecess", recess_rgba, 0.34, 0.76, tex_set="mat_aged_leather_mail", normal_scale=0.36)

    emi_int = float(rec.get("emissiveIntensity", 1.2))
    gem_hex = pal.get("gemHex", "#00E5FF")
    mat_gem = MatSpec(
        f"{rid}_Gemstone",
        hex_to_rgba(gem_hex),
        0.04, 0.04,
        emissive=hex_to_rgb(rec.get("emissiveHex", gem_hex), scale=min(0.88, emi_int * 0.36)),
        tex_set=None,
    )

    r_major = 0.095
    if profile == "industrial_gear_teeth":
        fc_parts = get_freecad_shr_parts()
        if "ring_cog_gear" in fc_parts:
            b.add_mesh(fc_parts["ring_cog_gear"].copy(), mat_band, crease_deg=30.0)
        else:
            ann = trimesh.creation.annulus(r_min=0.074, r_max=0.106, height=0.052, sections=40)
            b.add_mesh(ann, mat_band, crease_deg=32.0)
        inner_race = trimesh.creation.annulus(r_min=0.065, r_max=0.071, height=0.054, sections=44)
        b.add_mesh(inner_race, mat_recess, crease_deg=36.0)
        for z_c in (-0.024, +0.024):
            c_rim = trimesh.creation.torus(major_radius=0.094, minor_radius=0.0038, major_sections=44, minor_sections=12)
            c_rim.apply_translation([0.0, 0.0, z_c])
            b.add_mesh(c_rim, mat_sec, crease_deg=42.0)
        for hi in range(6):
            ha = hi * math.pi / 3.0
            pin = trimesh.creation.cylinder(radius=0.0042, height=0.054, sections=12)
            pin.apply_translation([0.083 * math.cos(ha), 0.083 * math.sin(ha), 0.0])
            b.add_mesh(pin, mat_gem, crease_deg=30.0)
    else:
        # Lofted Signet / Chamfered Architectural Band WITH Deep Recessed Central Arcane Channel!
        n_maj = 56
        n_min = 24
        maj_angs = np.linspace(0, 2 * math.pi, n_maj, endpoint=False)
        min_angs = np.linspace(0, 2 * math.pi, n_min, endpoint=False)
        bv, bf = [], []
        is_flat_band = gem_count == 0 or "band" in profile or "lattice" in profile
        for ma in maj_angs:
            top_w = max(0.0, math.sin(ma)) ** 2.2 if gem_count > 0 else 0.0
            rad_thick = 0.018 + 0.014 * top_w
            band_half_w = (0.036 if is_flat_band else 0.029) + 0.018 * top_w
            rc = r_major + 0.006 * top_w
            cx, cy = rc * math.cos(ma), rc * math.sin(ma)
            rx_dir, ry_dir = math.cos(ma), math.sin(ma)
            for na in min_angs:
                ca_n, sa_n = math.cos(na), math.sin(na)
                p_exp = 3.2 if is_flat_band else 2.3
                den = (abs(ca_n) ** p_exp + abs(sa_n) ** p_exp) ** (1.0 / p_exp)
                # Carve a crisp recessed central arcane channel on the outer face (`ca_n > 0.55` and `|sa_n| < 0.42`)!
                groove_indent = 0.0038 * math.exp(-((sa_n / 0.28) ** 2)) if (ca_n > 0.45 and top_w < 0.45) else 0.0
                dr = rad_thick * (ca_n / den) - groove_indent
                dz = band_half_w * (sa_n / den)
                bv.append([cx + dr * rx_dir, cy + dr * ry_dir, dz])
        for i in range(n_maj):
            inext = (i + 1) % n_maj
            for j in range(n_min):
                jn = (j + 1) % n_min
                a0, a1 = i * n_min + j, i * n_min + jn
                c0, c1 = inext * n_min + j, inext * n_min + jn
                bf.extend([[a0, c0, c1], [a0, c1, a1]])
        b.add_mesh(trimesh.Trimesh(vertices=bv, faces=bf, process=False), mat_band, crease_deg=42.0)

        # Oxidized recessed arcane channel floor band + twin mirror-burnished outer rope/chamfer rims + comfort liner!
        ch_ring = trimesh.creation.annulus(r_min=r_major + 0.011, r_max=r_major + 0.0155, height=0.015, sections=48)
        b.add_mesh(ch_ring, mat_recess, crease_deg=38.0)

        bw_rim = 0.037 if is_flat_band else 0.030
        for z_off in (-bw_rim, +bw_rim):
            rim = trimesh.creation.torus(major_radius=r_major + 0.011, minor_radius=0.0046, major_sections=48, minor_sections=12)
            rim.apply_translation([0.0, 0.0, z_off])
            b.add_mesh(rim, mat_sec, crease_deg=45.0)
        liner = trimesh.creation.annulus(r_min=r_major - 0.020, r_max=r_major - 0.015, height=bw_rim * 1.75, sections=44)
        b.add_mesh(liner, mat_recess, crease_deg=38.0)

        if rid == "rng_23" or gem_count == 0:
            # `rng_23` (*Drowned Hitch*): Continuous Recessed Crimson Aegis Halo Ring + 4 Stealth Mech Clamp Bridges!
            halo_core = trimesh.creation.annulus(r_min=r_major + 0.014, r_max=r_major + 0.019, height=0.010, sections=48)
            b.add_mesh(halo_core, mat_gem, crease_deg=38.0)
            for c_ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
                clamp_b = trimesh.creation.box(extents=[0.018, 0.016, bw_rim * 2.15])
                clamp_b.apply_transform(trimesh.transformations.rotation_matrix(c_ang, [0, 0, 1]))
                clamp_b.apply_translation([(r_major + 0.016) * math.cos(c_ang), (r_major + 0.016) * math.sin(c_ang), 0.0])
                b.add_mesh(clamp_b, mat_sec, crease_deg=28.0)

        # Discrete Etched Arcane Channel Glyphs & Profile Reliefs (`pyramid` studs, `flame` tongues, `scale` chevrons)!
        if emi_int > 0.25:
            glyph_angles = (-2.35, -1.65, -1.05, 1.05, 1.65, 2.35, math.pi) if gem_count > 0 else np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for idx_ga, r_ang in enumerate(glyph_angles):
                r_gl = r_major + 0.0152
                rx = -r_gl * math.sin(float(r_ang))
                ry = r_gl * math.cos(float(r_ang))
                if "pyramid" in profile:
                    pyr = trimesh.creation.cone(radius=0.011, height=0.011, sections=4)
                    pyr.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                    pyr.apply_transform(trimesh.transformations.rotation_matrix(float(r_ang), [0, 0, 1]))
                    pyr.apply_translation([rx, ry, 0.0])
                    b.add_mesh(pyr, mat_sec if idx_ga % 2 == 0 else mat_gem, crease_deg=22.0)
                else:
                    # Angular Skerrant chevron rune + circular conduit eyelet seated flush inside the recessed arcane channel!
                    rune_ring = trimesh.creation.annulus(r_min=0.0052, r_max=0.0086, height=0.0036, sections=16)
                    rune_ring.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
                    rune_ring.apply_transform(trimesh.transformations.rotation_matrix(float(r_ang), [0, 0, 1]))
                    rune_ring.apply_translation([rx, ry, 0.0])
                    b.add_mesh(rune_ring, mat_gem)
                    for sgn_ch in (-1.0, 1.0):
                        tick_r = trimesh.creation.box(extents=[0.0030, 0.011, 0.0036])
                        tick_r.apply_transform(trimesh.transformations.rotation_matrix(sgn_ch * 0.55, [0, 1, 0]))
                        tick_r.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
                        tick_r.apply_transform(trimesh.transformations.rotation_matrix(float(r_ang), [0, 0, 1]))
                        tick_r.apply_translation([rx, ry, sgn_ch * 0.013])
                        b.add_mesh(tick_r, mat_sec, crease_deg=26.0)

    # Spikes on Thorne (`rng_22`) & Bespoke Band-Profile Jewelry Filigree (`rng_01..23` Cycle 12 Macro Craft!)
    if profile == "razor_spiked_iron":
        for si in range(10):
            ang = si * 2.0 * math.pi / 10.0
            sp = trimesh.creation.cone(radius=0.013, height=0.038, sections=5)
            sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi / 2, [1, 0, 0]))
            sp.apply_transform(trimesh.transformations.rotation_matrix(ang, [0, 0, 1]))
            sp.apply_translation([-(r_major + 0.015) * math.sin(ang), (r_major + 0.015) * math.cos(ang), 0.0])
            b.add_mesh(sp, mat_sec, crease_deg=25.0)
    elif profile in ("coiled_serpent", "vine_filigree_gold"):
        # Braided Twin-Serpent / Sylvan Vine Helix Coils wrapping around the ring band!
        for strand_p in (0.0, math.pi):
            sv_r, sf_r = [], []
            th_sr = np.linspace(0, 2 * math.pi, 8, endpoint=False)
            for iv_r in range(49):
                av_r = (iv_r / 48.0) * 2.0 * math.pi
                rad_w = r_major + 0.0185 + 0.0036 * math.cos(6.0 * av_r + strand_p)
                zw_r = 0.020 * math.sin(6.0 * av_r + strand_p)
                cx_w, cy_w = rad_w * math.cos(av_r), rad_w * math.sin(av_r)
                for ar_s in th_sr:
                    sv_r.append([cx_w + 0.0046 * math.cos(av_r) * math.cos(ar_s), cy_w + 0.0046 * math.sin(av_r) * math.cos(ar_s), zw_r + 0.0046 * math.sin(ar_s)])
            for iv_r in range(48):
                a_r, c_r = iv_r * 8, (iv_r + 1) * 8
                for jr in range(8):
                    jrn = (jr + 1) % 8
                    sf_r.extend([[a_r + jr, c_r + jr, c_r + jrn], [a_r + jr, c_r + jrn, a_r + jrn]])
            b.add_mesh(trimesh.Trimesh(vertices=sv_r, faces=sf_r, process=False), mat_sec, crease_deg=45.0)
    elif profile in ("flame_sculpted_gold", "halo_of_flames"):
        # 8 Swept Solar Flame-Tongue Spurs licking tangentially around the golden band!
        for fi_r in range(8):
            fa_r = (fi_r + 0.5) * 2.0 * math.pi / 8.0
            fl_sp = trimesh.creation.cone(radius=0.009, height=0.034, sections=4)
            fl_sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
            fl_sp.apply_transform(trimesh.transformations.rotation_matrix(0.68, [0, 0, 1]))
            fl_sp.apply_transform(trimesh.transformations.rotation_matrix(fa_r, [0, 0, 1]))
            fl_sp.apply_translation([-(r_major + 0.017) * math.sin(fa_r), (r_major + 0.017) * math.cos(fa_r), 0.0])
            b.add_mesh(fl_sp, mat_sec if fi_r % 2 == 0 else mat_gem, crease_deg=22.0)
    elif profile in ("carved_glacier_crystal", "cryo_vent_chrome"):
        # 8 Faceted Glacial Frost Shards radiating cleanly around the ice band!
        for gi_r in range(8):
            ga_r = (gi_r + 0.5) * 2.0 * math.pi / 8.0
            ic_sp = trimesh.creation.cone(radius=0.0085, height=0.026, sections=5)
            ic_sp.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
            ic_sp.apply_transform(trimesh.transformations.rotation_matrix(ga_r, [0, 0, 1]))
            ic_sp.apply_translation([-(r_major + 0.016) * math.sin(ga_r), (r_major + 0.016) * math.cos(ga_r), (0.011 if gi_r % 2 == 0 else -0.011)])
            b.add_mesh(ic_sp, mat_gem, crease_deg=20.0)
    elif profile == "armored_dragon_scale":
        # 10 Overlapping Beveled Draconic Scale Scutes along the Leviathan ring shoulders!
        for dsi in range(10):
            dsa = (dsi / 10.0) * 2.0 * math.pi
            if abs(math.sin(dsa)) < 0.35 and math.cos(dsa) > 0.0:
                continue
            scute = make_octahedron(radius=0.015)
            scute.apply_scale([0.95, 0.38, 1.40])
            scute.apply_transform(trimesh.transformations.rotation_matrix(dsa, [0, 0, 1]))
            scute.apply_translation([-(r_major + 0.0185) * math.sin(dsa), (r_major + 0.0185) * math.cos(dsa), 0.0])
            b.add_mesh(scute, mat_sec, crease_deg=24.0)
    elif profile == "lattice_cage":
        # Criss-crossing Open Diamond Structural Struts across the Gridiron cage ring!
        for li_r in range(12):
            la_r = (li_r / 12.0) * 2.0 * math.pi
            for sgn_l in (-1.0, 1.0):
                strut_l = trimesh.creation.box(extents=[0.0045, 0.006, 0.066])
                strut_l.apply_transform(trimesh.transformations.rotation_matrix(sgn_l * 0.52, [0, 1, 0]))
                strut_l.apply_transform(trimesh.transformations.rotation_matrix(la_r, [0, 0, 1]))
                strut_l.apply_translation([-(r_major + 0.0175) * math.sin(la_r), (r_major + 0.0175) * math.cos(la_r), 0.0])
                b.add_mesh(strut_l, mat_sec, crease_deg=26.0)

    # Cathedral Shoulder Buttress Arches & Millegrain Pearl Beading flanking all Gemstone Signet Crowns!
    if gem_count > 0 and profile != "industrial_gear_teeth":
        for sh_sgn in (-1.0, 1.0):
            sh_ang = sh_sgn * (0.46 if gem_count == 1 else 0.66)
            buttress = trimesh.creation.torus(major_radius=0.016, minor_radius=0.0038, major_sections=16, minor_sections=8)
            buttress.apply_transform(trimesh.transformations.rotation_matrix(math.pi * 0.5, [1, 0, 0]))
            buttress.apply_transform(trimesh.transformations.rotation_matrix(sh_ang, [0, 0, 1]))
            buttress.apply_translation([-(r_major + 0.020) * math.sin(sh_ang), (r_major + 0.020) * math.cos(sh_ang), 0.0])
            b.add_mesh(buttress, mat_sec, crease_deg=42.0)
            for z_pearl in (-0.018, 0.0, +0.018):
                pearl_r = trimesh.creation.icosphere(subdivisions=1, radius=0.0044)
                pearl_r.apply_translation([-(r_major + 0.024) * math.sin(sh_ang * 0.78), (r_major + 0.024) * math.cos(sh_ang * 0.78), z_pearl])
                b.add_mesh(pearl_r, mat_sec, crease_deg=48.0)

    # Sculpted Multi-Prong Bezel Gem Collets & Faceted Cabochon / Octagonal Emerald / Brilliant Spell Crystals!
    if gem_count > 0:
        span_angles = [0.0] if gem_count == 1 else ([-0.28, 0.28] if gem_count == 2 else [-0.38, 0.0, 0.38])
        use_emerald = any(k in profile for k in ("tri_bezel", "conduit", "trace", "pyramid", "archaic", "lattice", "gear"))
        use_cabochon = any(k in profile for k in ("fractured", "jade", "vine", "halo_arc", "serpent", "rusted"))
        # Dual-element Ice (`#00E5FF`) & Fire (`#FF3D00`) crystal pair for `rng_13` (*Fire-and-Rime Splice*)!
        mat_ice_dual = (
            MatSpec(f"{rid}_IceCrystal", [0.05, 0.88, 1.0, 1.0], 0.04, 0.04, emissive=[0.04, 0.56, 0.78], tex_set=None)
            if rid == "rng_13"
            else mat_gem
        )
        for gi, ga in enumerate(span_angles):
            is_center = gi == len(span_angles) // 2
            bezel_r = 0.029 if is_center else 0.021
            r_seat = r_major + (0.028 if profile == "industrial_gear_teeth" else 0.036)
            gx = -r_seat * math.sin(ga)
            gy = r_seat * math.cos(ga)
            rot_ga = trimesh.transformations.rotation_matrix(ga, [0, 0, 1])

            # Stepped Signet Gallery Basket + 6 (or 4) Sculpted Mirror-Burnished Claws/Prongs gripping the crystal girdle!
            cup = trimesh.creation.annulus(r_min=bezel_r * 0.64, r_max=bezel_r * 1.10, height=0.015, sections=8 if use_emerald else 12)
            cup.apply_transform(trimesh.transformations.rotation_matrix(math.pi / 2, [1, 0, 0]))
            cup.apply_transform(rot_ga)
            cup.apply_translation([gx, gy, 0.0])
            b.add_mesh(cup, mat_sec, crease_deg=28.0)

            n_prongs = 4 if use_emerald else 6
            for pi_c in range(n_prongs):
                pa_c = (pi_c + (0.5 if use_emerald else 0.0)) * 2.0 * math.pi / n_prongs
                px_l = bezel_r * 1.02 * math.cos(pa_c)
                pz_l = bezel_r * 1.02 * math.sin(pa_c)
                prong_m = trimesh.creation.cone(radius=0.0042 if is_center else 0.0034, height=0.022 if is_center else 0.017, sections=6)
                # Cone points +Z by default; rotate to point +Y and tilt inward (-16°) over crystal crown!
                prong_m.apply_transform(trimesh.transformations.rotation_matrix(-math.pi * 0.5, [1, 0, 0]))
                prong_m.apply_transform(trimesh.transformations.rotation_matrix(0.28, [math.sin(pa_c), 0.0, -math.cos(pa_c)]))
                prong_m.apply_translation([px_l, 0.002, pz_l])
                prong_m.apply_transform(rot_ga)
                prong_m.apply_translation([gx, gy, 0.0])
                b.add_mesh(prong_m, mat_sec, crease_deg=26.0)

            g_h = 0.026 if is_center else 0.019
            if use_emerald:
                gem = make_octagonal_emerald_crystal(rx=bezel_r * 0.88, rz=bezel_r * 0.98, height=g_h)
            elif use_cabochon:
                gem = make_faceted_cabochon_crystal(radius=bezel_r * 0.94, height=g_h * 1.05)
            else:
                gem = make_brilliant_gem(radius=bezel_r * 0.96, height=g_h)
            gem.apply_transform(rot_ga)
            gem.apply_translation([-(r_seat + 0.010) * math.sin(ga), (r_seat + 0.010) * math.cos(ga), 0.0])
            active_gem_mat = mat_ice_dual if (rid == "rng_13" and gi == 0) else mat_gem
            b.add_mesh(gem, active_gem_mat, crease_deg=18.0)

    # Pose ring at 3/4 oblique jewelry showcase angle (-28° Y yaw + +24° X forward tilt -> ~55° oblique band + crown gem!)
    rot_show = trimesh.transformations.euler_matrix(math.radians(24.0), math.radians(-28.0), 0.0)
    for _, (_, m_list, _) in b.parts_by_mat.items():
        for m in m_list:
            m.apply_transform(rot_show)

    return b


def render_shr_icons_and_sheets(
    shields: list[dict],
    helmets: list[dict],
    holiday_variants: list[dict],
    rings: list[dict],
    render_icons: bool,
    preview_tag: str | None,
) -> None:
    import render_glb_preview as rprev

    if preview_tag:
        # Individual 1024x1024 4-view sheets for Watch Cap (`hlm_01`), Hatch Cover (`shd_01` front+interior!), Sunstorm (`shd_12`), and Lens Hood (`hlm_23`)
        for hid in ("hlm_01", "hlm_06", "shd_01", "shd_12", "hlm_23"):
            scene = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{hid}.glb")
            rprev.render_contact_sheet(scene, f"{hid}.glb ({preview_tag})", PREVIEWS_DIR / f"{hid}_{preview_tag}.png", panel_size=512, ssaa=2)

        # Hero 2x2 sheets for Shields, Helmets, and Rings
        for group_name, ids_list in [
            ("shields_heroes", ["shd_01", "shd_12", "shd_18", "shd_05"]),
            ("helms_heroes", ["hlm_01", "hlm_23", "hlm_11", "hlm_22"]),
            ("rings_heroes", ["rng_02", "rng_13", "rng_20", "rng_22"]),
        ]:
            panels = []
            for item_id in ids_list:
                scene = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{item_id}.glb")
                dcs, bmin, bmax = scene.collect_posed_drawcalls(None, 0.0)
                panels.append(rprev.render_single_view(dcs, bmin, bmax, 512, 512, yaw_deg=26.0, pitch_deg=16.0, zoom=1.08, ssaa=2))
            grid = np.concatenate([np.concatenate(panels[:2], axis=1), np.concatenate(panels[2:], axis=1)], axis=0)
            out_p = PREVIEWS_DIR / f"{group_name}_{preview_tag}.png"
            Image.fromarray(grid).save(out_p, format="PNG")
            print(f"[build_shields_helms_rings] Preview sheet -> {out_p}")

        if preview_tag == "iter01":
            # Render the Cycle 01 Phase 1B `gold_03` Modular Craft Comparison Sheet (`1440x1080` 2x2 showcase)!
            pw, ph = 720, 540
            half_w = pw // 2

            def _render_pair(id_a: str, yaw_a: float, pitch_a: float, zoom_a: float, rot_z_a: float,
                             id_b: str, yaw_b: float, pitch_b: float, zoom_b: float, rot_z_b: float) -> np.ndarray:
                halves = []
                for gid, yaw, pitch, zm, rz in [(id_a, yaw_a, pitch_a, zoom_a, rot_z_a), (id_b, yaw_b, pitch_b, zoom_b, rot_z_b)]:
                    sc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{gid}.glb")
                    dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
                    if abs(rz) > 1e-4:
                        rm = np.array([[math.cos(rz), -math.sin(rz), 0.0], [math.sin(rz), math.cos(rz), 0.0], [0.0, 0.0, 1.0]], dtype=np.float32)
                        ndcs = []
                        bmin = np.array([1e9, 1e9, 1e9], dtype=np.float32)
                        bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float32)
                        for dc in dcs:
                            vp = np.ascontiguousarray(dc["v_world"] @ rm.T, dtype=np.float32)
                            vn = np.ascontiguousarray(dc["n_world"] @ rm.T, dtype=np.float32)
                            vt = dc["t_world"].copy()
                            vt[:, :3] = vt[:, :3] @ rm.T
                            bmin = np.minimum(bmin, vp.min(axis=0))
                            bmax = np.maximum(bmax, vp.max(axis=0))
                            ndcs.append({**dc, "v_world": vp, "n_world": vn, "t_world": vt})
                        dcs = ndcs
                    rgba = rprev.render_single_view(dcs, bmin, bmax, half_w, ph, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)
                    halves.append(rgba[..., :3])
                cell = np.concatenate(halves, axis=1)
                cell[0:2, :] = cell[-2:, :] = cell[:, 0:2] = cell[:, -2:] = [62, 74, 94]
                return cell

            # Panel 1 (TL): Etched Skerrant Rune Greatswords (`wpn_04` First Light & `wpn_44` Leviathan Tooth)
            p_tl = _render_pair("wpn_04", 20.0, 10.0, 1.22, -0.52, "wpn_44", 22.0, 10.0, 1.22, -0.52)
            # Panel 2 (TR): Gothic Fleur-de-Lis Crowned Crusader `hlm_26` Keeper's Circlet & Grid-Free `hlm_23` Lens Hood
            p_tr = _render_pair("hlm_26", 24.0, 12.0, 1.12, 0.0, "hlm_23", 24.0, 10.0, 1.12, 0.0)
            # Panel 3 (BL): Spiked Umbo Heater `shd_02` Iron Guard (front) & High-Curvature `shd_14` Bulkhead (`-Z` flush Z=0 straps!)
            p_bl = _render_pair("shd_02", 26.0, 12.0, 1.12, 0.0, "shd_14", 152.0, 14.0, 1.12, 0.0)
            # Panel 4 (BR): FreeCAD B-Rep Involute Gear `rng_21` Escapement Ring & High-Contrast Crystal Signet `rng_02`
            p_br = _render_pair("rng_21", 22.0, 18.0, 1.14, 0.0, "rng_02", 24.0, 18.0, 1.14, 0.0)

            craft_sheet = np.concatenate([np.concatenate([p_tl, p_tr], axis=1), np.concatenate([p_bl, p_br], axis=1)], axis=0)
            craft_out = PREVIEWS_DIR / "iter01_gear_craft_sheet.png"
            Image.fromarray(craft_sheet).save(craft_out, format="PNG")
            print(f"[build_shields_helms_rings] Craft benchmark sheet -> {craft_out}")

        if preview_tag == "iter03":
            # Render Cycle 03 `iter03_exotic_boss_gear_sheet.png` (`1600x1200` = `3 rows x 4 cols` of `400x400` @ `2x SSAA`)!
            from PIL import ImageDraw
            cw, ch = 400, 400
            exotic_specs = [
                # Row 1: Heavy Cleaver, Mantis Scythe, Horned Mace, Folded Katana
                ("wpn_22", 20.0, 10.0, 1.18, -0.52, "wpn_22 Grapnel (War Cleaver)"),
                ("wpn_46", 20.0, 10.0, 1.14, -0.45, "wpn_46 Verdigris Sickle (Mantis)"),
                ("wpn_47", 22.0, 12.0, 1.14, -0.45, "wpn_47 Enslaver (Horned Mace)"),
                ("wpn_45", 20.0, 10.0, 1.20, -0.52, "wpn_45 Silver (Shinogi Katana)"),
                # Row 2: Crystal & Split-Rail Tech Blades + High-Tier Shields
                ("wpn_52", 20.0, 10.0, 1.20, -0.52, "wpn_52 Shard (Aegis Crystal)"),
                ("wpn_53", 20.0, 10.0, 1.20, -0.52, "wpn_53 Bellman's Clapper (Split-Rail Tech)"),
                ("shd_25", 24.0, 12.0, 1.12, 0.0,   "shd_25 Leviathan Scale Shield"),
                ("shd_28", 24.0, 12.0, 1.12, 0.0,   "shd_28 Tempest (Aegis Riot)"),
                # Row 3: Dark Aegis Shield + Lamp Court Boss Helmets
                ("shd_29", 24.0, 12.0, 1.12, 0.0,   "shd_29 Drowned Porthole (Aegis)"),
                ("hlm_24", 26.0, 12.0, 1.12, 0.0,   "hlm_24 Shadow (Vile Cowl)"),
                ("hlm_28", 26.0, 12.0, 1.12, 0.0,   "hlm_28 Colossal (Juggernaut)"),
                ("hlm_30", 26.0, 12.0, 1.12, 0.0,   "hlm_30 Fusion (Bellman Exo)"),
            ]
            tiles = []
            for gid, yaw, pitch, zm, rz, title in exotic_specs:
                sc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{gid}.glb")
                dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
                if abs(rz) > 1e-4:
                    rm = np.array([[math.cos(rz), -math.sin(rz), 0.0], [math.sin(rz), math.cos(rz), 0.0], [0.0, 0.0, 1.0]], dtype=np.float32)
                    ndcs = []
                    bmin = np.array([1e9, 1e9, 1e9], dtype=np.float32)
                    bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float32)
                    for dc in dcs:
                        vp = np.ascontiguousarray(dc["v_world"] @ rm.T, dtype=np.float32)
                        vn = np.ascontiguousarray(dc["n_world"] @ rm.T, dtype=np.float32)
                        vt = dc["t_world"].copy()
                        vt[:, :3] = vt[:, :3] @ rm.T
                        bmin = np.minimum(bmin, vp.min(axis=0))
                        bmax = np.maximum(bmax, vp.max(axis=0))
                        ndcs.append({**dc, "v_world": vp, "n_world": vn, "t_world": vt})
                    dcs = ndcs
                rgba = rprev.render_single_view(dcs, bmin, bmax, cw, ch, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)
                pil_t = Image.fromarray(rgba[..., :3])
                drw = ImageDraw.Draw(pil_t)
                drw.rectangle([0, 0, cw - 1, 22], fill=(14, 18, 26))
                drw.text((8, 5), title, fill=(235, 220, 182))
                arr_t = np.asarray(pil_t, dtype=np.uint8).copy()
                arr_t[0:2, :] = arr_t[-2:, :] = arr_t[:, 0:2] = arr_t[:, -2:] = [58, 70, 90]
                tiles.append(arr_t)
            sheet_3x4 = np.concatenate([
                np.concatenate(tiles[0:4], axis=1),
                np.concatenate(tiles[4:8], axis=1),
                np.concatenate(tiles[8:12], axis=1),
            ], axis=0)
            out_exotic = PREVIEWS_DIR / "iter03_exotic_boss_gear_sheet.png"
            Image.fromarray(sheet_3x4).save(out_exotic, format="PNG")
            print(f"[build_shields_helms_rings] Exotic boss gear sheet -> {out_exotic}")

        if preview_tag == "iter04":
            # Render Cycle 04 `iter04_starter_mid_and_rings_sheet.png` (`1600x1200` = `3 rows x 4 cols` of `400x400` @ `2x SSAA`)!
            from PIL import ImageDraw
            cw, ch = 400, 400
            iter04_specs = [
                # Row 1: Early & Mid Blades (`wpn_01..14`, `29..42`)
                ("wpn_01", 20.0, 10.0, 1.20, -0.52, "wpn_01 Ship's Cutlass (Schilt Ricasso)"),
                ("wpn_07", 20.0, 10.0, 1.20, -0.52, "wpn_07 Gale Warning (Lightning)"),
                ("wpn_09", 20.0, 10.0, 1.20, -0.52, "wpn_09 Articles Signed (Knight Longsword)"),
                ("wpn_33", 20.0, 10.0, 1.20, -0.52, "wpn_33 Frostbite (Glacier Crown)"),
                # Row 2: Mid Shields (`shd_02..19`) & Knightly Helmets (`hlm_01..19`)
                ("shd_11", 24.0, 12.0, 1.12, 0.0,   "shd_11 Port Lamp (6-Prong Ruby)"),
                ("shd_17", 24.0, 12.0, 1.12, 0.0,   "shd_17 Figurehead's Face (Visage Pavise)"),
                ("hlm_06", 26.0, 12.0, 1.12, 0.0,   "hlm_06 Slate Bonnet (Hounskull Armet)"),
                ("hlm_19", 28.0, 12.0, 1.10, 0.0,   "hlm_19 Trajan (Praetorian Plume)"),
                # Row 3: All-Star Magic Rings w/ Multi-Prong Collets & Arcane Channels (`rng_01..23`)
                ("rng_02", 24.0, 18.0, 1.14, 0.0,   "rng_02 Flare Hitch (6-Prong)"),
                ("rng_05", 24.0, 18.0, 1.14, 0.0,   "rng_05 Four-Winds Knot (3-Emerald)"),
                ("rng_13", 24.0, 18.0, 1.14, 0.0,   "rng_13 Ring of Ice & Fire (Dual)"),
                ("rng_20", 24.0, 18.0, 1.14, 0.0,   "rng_20 Beacon Hitch (Pyramid Band)"),
            ]
            tiles = []
            for gid, yaw, pitch, zm, rz, title in iter04_specs:
                sc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{gid}.glb")
                dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
                if abs(rz) > 1e-4:
                    rm = np.array([[math.cos(rz), -math.sin(rz), 0.0], [math.sin(rz), math.cos(rz), 0.0], [0.0, 0.0, 1.0]], dtype=np.float32)
                    ndcs = []
                    bmin = np.array([1e9, 1e9, 1e9], dtype=np.float32)
                    bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float32)
                    for dc in dcs:
                        vp = np.ascontiguousarray(dc["v_world"] @ rm.T, dtype=np.float32)
                        vn = np.ascontiguousarray(dc["n_world"] @ rm.T, dtype=np.float32)
                        vt = dc["t_world"].copy()
                        vt[:, :3] = vt[:, :3] @ rm.T
                        bmin = np.minimum(bmin, vp.min(axis=0))
                        bmax = np.maximum(bmax, vp.max(axis=0))
                        ndcs.append({**dc, "v_world": vp, "n_world": vn, "t_world": vt})
                    dcs = ndcs
                rgba = rprev.render_single_view(dcs, bmin, bmax, cw, ch, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)
                pil_t = Image.fromarray(rgba[..., :3])
                drw = ImageDraw.Draw(pil_t)
                drw.rectangle([0, 0, cw - 1, 22], fill=(14, 18, 26))
                drw.text((8, 5), title, fill=(235, 220, 182))
                arr_t = np.asarray(pil_t, dtype=np.uint8).copy()
                arr_t[0:2, :] = arr_t[-2:, :] = arr_t[:, 0:2] = arr_t[:, -2:] = [58, 70, 90]
                tiles.append(arr_t)
            sheet_04 = np.concatenate([
                np.concatenate(tiles[0:4], axis=1),
                np.concatenate(tiles[4:8], axis=1),
                np.concatenate(tiles[8:12], axis=1),
            ], axis=0)
            out_04 = PREVIEWS_DIR / "iter04_starter_mid_and_rings_sheet.png"
            Image.fromarray(sheet_04).save(out_04, format="PNG")
            print(f"[build_shields_helms_rings] Cycle 04 starter/mid/rings sheet -> {out_04}")

        if preview_tag == "iter06":
            # Render Cycle 06 `iter06_fierce_leviathan_osseous_sheet.png` (`1536x1024` = `2 rows x 3 cols` of `512x512` @ `2x SSAA`)!
            # Row 1: `shd_25` (*Leviathan Scale*) Front Close-Up | `shd_25` 3/4 Angle | Equipped on Renn `Helio + Ebbsworn` Store Portrait!
            # Row 2: `shd_05` (*Osseous*) Front Close-Up      | `shd_05` 3/4 Angle | Equipped on Renn `Night + Tarred Cowl + Leviathan Tooth`!
            from PIL import ImageDraw

            def _label_cell(rgba_arr: np.ndarray, title: str) -> np.ndarray:
                pil_c = Image.fromarray(rgba_arr[..., :3])
                drw = ImageDraw.Draw(pil_c)
                drw.rectangle([0, 0, 511, 24], fill=(14, 18, 26))
                drw.text((8, 6), title, fill=(242, 222, 166))
                arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
                arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [62, 74, 94]
                return arr_c

            def _transform_dcs(dcs: list[dict], mat4: np.ndarray) -> list[dict]:
                R = mat4[:3, :3].astype(np.float32)
                inv_RT = np.linalg.inv(R).T.astype(np.float32)
                out = []
                for dc in dcs:
                    v = dc["v_world"]
                    vh = np.concatenate([v, np.ones((v.shape[0], 1), dtype=np.float32)], axis=-1)
                    vw = np.ascontiguousarray((vh @ mat4.T)[:, :3], dtype=np.float32)
                    nw = dc["n_world"] @ inv_RT.T
                    nw /= np.linalg.norm(nw, axis=-1, keepdims=True) + 1e-8
                    tw_xyz = dc["t_world"][:, :3] @ R.T
                    tw_xyz /= np.linalg.norm(tw_xyz, axis=-1, keepdims=True) + 1e-8
                    tw = np.concatenate([tw_xyz, dc["t_world"][:, 3:4]], axis=-1).astype(np.float32)
                    out.append({**dc, "v_world": vw, "n_world": np.ascontiguousarray(nw, dtype=np.float32), "t_world": tw})
                return out

            def _render_equipped(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, title: str) -> np.ndarray:
                asc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"siris_{arm_id}.glb")
                wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
                base_dcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
                node_map = {nd.name: idx for idx, nd in enumerate(asc.gltf.nodes or []) if nd.name}
                hsc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{hlm_id}.glb")
                wsc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{wpn_id}.glb")
                ssc = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{shd_id}.glb")
                hdcs, _, _ = hsc.collect_posed_drawcalls(None, 0.0)
                wdcs, _, _ = wsc.collect_posed_drawcalls(None, 0.0)
                sdcs, _, _ = ssc.collect_posed_drawcalls(None, 0.0)
                comb = (
                    base_dcs
                    + _transform_dcs(hdcs, wmats[node_map["HeadMount"]])
                    + _transform_dcs(wdcs, wmats[node_map["WeaponMountR"]])
                    + _transform_dcs(sdcs, wmats[node_map["ShieldMountL"]])
                )
                cmin = np.array([-0.56, 0.78, -0.42], dtype=np.float32)
                cmax = np.array([+0.56, 1.98, +0.42], dtype=np.float32)
                rgba = rprev.render_single_view(comb, cmin, cmax, 512, 512, yaw_deg=-22.0, pitch_deg=6.0, zoom=1.24, ssaa=2)
                return _label_cell(rgba, title)

            sc25 = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / "shd_25.glb")
            d25, bmin25, bmax25 = sc25.collect_posed_drawcalls(None, 0.0)
            sc05 = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / "shd_05.glb")
            d05, bmin05, bmax05 = sc05.collect_posed_drawcalls(None, 0.0)

            r1 = np.concatenate([
                _label_cell(rprev.render_single_view(d25, bmin25, bmax25, 512, 512, yaw_deg=0.0, pitch_deg=6.0, zoom=1.18, ssaa=2), "shd_25 Leviathan Scale | Front Wyvern Skull (42 deg Scowl)"),
                _label_cell(rprev.render_single_view(d25, bmin25, bmax25, 512, 512, yaw_deg=28.0, pitch_deg=12.0, zoom=1.16, ssaa=2), "shd_25 Leviathan Scale | 3/4 Snout, Brow Overhang & 10 Fangs"),
                _render_equipped("arm_06", "hlm_23", "wpn_43", "shd_25", "Store Portrait: Helio + Dead Reckoning + Fierce Leviathan"),
            ], axis=1)
            r2 = np.concatenate([
                _label_cell(rprev.render_single_view(d05, bmin05, bmax05, 512, 512, yaw_deg=0.0, pitch_deg=6.0, zoom=1.18, ssaa=2), "shd_05 Osseous | Front Wyvern Skull & 3D Rib-Blades"),
                _label_cell(rprev.render_single_view(d05, bmin05, bmax05, 512, 512, yaw_deg=28.0, pitch_deg=12.0, zoom=1.16, ssaa=2), "shd_05 Osseous | 3/4 Predatory Maxilla & Curved Horns"),
                _render_equipped("arm_07", "hlm_11", "wpn_44", "shd_05", "Store Portrait: Night + Tarred Cowl + Leviathan + Osseous"),
            ], axis=1)

            out_06 = PREVIEWS_DIR / "iter06_fierce_leviathan_osseous_sheet.png"
            Image.fromarray(np.concatenate([r1, r2], axis=0)).save(out_06, format="PNG")
            print(f"[build_shields_helms_rings] Cycle 06 fierce Wyvern skull sheet -> {out_06}")

    if render_icons:
        t0 = time.perf_counter()
        ICONS_OUT_DIR.mkdir(parents=True, exist_ok=True)
        all_icon_targets = (
            [(s["id"], 24.0, 12.0, 0.810) for s in shields]
            + [(h["id"], 28.0, 14.0, 0.795) for h in helmets]
            + [(hv["id"], 28.0, 14.0, 0.795) for hv in holiday_variants]
            + [(r["id"], 32.0, 24.0, 0.775) for r in rings]
        )
        for item_id, yaw, pitch, tgt_fill in all_icon_targets:
            scene = rprev.load_scene_from_path_or_bytes(EQUIP_OUT_DIR / f"{item_id}.glb")
            dcs, bmin, bmax = scene.collect_posed_drawcalls(None, 0.0)
            rgba_hi = rprev.render_single_view(
                dcs, bmin, bmax, 384, 384,
                yaw_deg=yaw, pitch_deg=pitch, zoom=1.06, ssaa=2, transparent_bg=True,
            )
            rgba = auto_frame_studio_icon(rgba_hi, out_size=256, target_fill=tgt_fill)
            Image.fromarray(rgba).save(ICONS_OUT_DIR / f"{item_id}.webp", format="WEBP", quality=92)
        print(f"[build_shields_helms_rings] Rendered all {len(all_icon_targets)} .webp icons in {time.perf_counter() - t0:.2f}s")
        # Build a 4x6 shop icon montage sheet across Weapons, Shields, Helms, Holiday Skins & Rings for visual sign-off!
        sample_icons = [
            "wpn_01", "wpn_10", "wpn_28", "wpn_30", "wpn_43", "wpn_44",
            "shd_01", "shd_05", "shd_12", "shd_18", "shd_25", "shd_29",
            "hlm_01", "hlm_11", "hlm_22", "hlm_23", "hlm_09_h", "hlm_09_j",
            "rng_02", "rng_04", "rng_13", "rng_20", "rng_21", "rng_22",
        ]
        rows = []
        for r_idx in range(4):
            row_cells = []
            for c_idx in range(6):
                ic_name = sample_icons[r_idx * 6 + c_idx]
                ic_path = ICONS_OUT_DIR / f"{ic_name}.webp"
                if ic_path.exists():
                    rgba = np.array(Image.open(ic_path).convert("RGBA"), dtype=np.float32) / 255.0
                    bg = np.array([0.13, 0.16, 0.21], dtype=np.float32)
                    comp_rgb = rgba[..., :3] * rgba[..., 3:4] + bg * (1.0 - rgba[..., 3:4])
                    # Thin subtle cell border
                    comp_u8 = (np.clip(comp_rgb, 0.0, 1.0) * 255.0).astype(np.uint8)
                    comp_u8[0, :] = comp_u8[-1, :] = comp_u8[:, 0] = comp_u8[:, -1] = [52, 64, 82]
                    row_cells.append(comp_u8)
            if len(row_cells) == 6:
                rows.append(np.concatenate(row_cells, axis=1))
        if len(rows) == 4:
            mont_path = PREVIEWS_DIR / f"shop_icons_montage_{preview_tag or 'v2'}.png"
            Image.fromarray(np.concatenate(rows, axis=0)).save(mont_path, format="PNG")
            print(f"[build_shields_helms_rings] Shop icons montage -> {mont_path}")


def normalize_shield_forearm_scale(b: MultiMatGLBBuilder, shape: str) -> MultiMatGLBBuilder:
    """
    Normalizes all 29 shields (`shd_01..29`) to authentic Ebbsworn forearm dimensions (`#106` V4.1):
      - Round/buckler shields: `0.50m–0.53m` diameter (`W <= 0.53m, H <= 0.53m`)
      - Hexagonal shields: `0.55m–0.56m` height (`W <= 0.51m`)
      - Heater/kite/sunburst/pavise/tower shields: `0.62m–0.675m` max Y height, `<= 0.515m` max X width
      - Strictly preserves the `Z = 0` forearm strap mount plane!
    """
    bmin = np.array([1e9, 1e9, 1e9], dtype=np.float64)
    bmax = np.array([-1e9, -1e9, -1e9], dtype=np.float64)
    for _, (_, m_list, _) in b.parts_by_mat.items():
        for m in m_list:
            if len(m.vertices) > 0:
                bmin = np.minimum(bmin, m.vertices.min(axis=0))
                bmax = np.maximum(bmax, m.vertices.max(axis=0))

    cur_w = max(1e-5, float(bmax[0] - bmin[0]))
    cur_h = max(1e-5, float(bmax[1] - bmin[1]))
    cx = 0.5 * float(bmin[0] + bmax[0])
    cy = 0.5 * float(bmin[1] + bmax[1])

    if shape == "notched_buckler":
        s = 0.50 / max(cur_w, cur_h)
        sx = sy = sz = s
    elif shape in ("round_targe", "round_convex_disc"):
        target_d = 0.52 if shape == "round_targe" else 0.53
        s = target_d / max(cur_w, cur_h)
        sx = sy = sz = s
    elif shape in ("hexagonal_tactical", "hexagon_matrix"):
        s = min(0.51 / cur_w, 0.56 / cur_h)
        sx = sy = sz = s
    else:
        t_tall = max(0.0, min(1.0, (cur_h - 0.69) / 0.32))
        target_h = 0.62 + 0.055 * t_tall
        sy = target_h / cur_h
        sx = min(sy, 0.515 / cur_w)
        sz = 0.5 * (sx + sy)

    for _, (_, m_list, _) in b.parts_by_mat.items():
        for m in m_list:
            if len(m.vertices) > 0:
                v = m.vertices.copy()
                v[:, 0] = (v[:, 0] - cx) * sx
                v[:, 1] = (v[:, 1] - cy) * sy
                v[:, 2] = v[:, 2] * sz  # Preserves Z = 0 forearm strap plane!
                m.vertices = v
    return b


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Ebbsworn Shields (29), Helmets (41), & Rings (23)")
    parser.add_argument("--icons", action="store_true", help="Render 256x256 RGBA .webp icons")
    parser.add_argument("--helmets-only", action="store_true", help="Regenerate only hlm_*.glb files")
    parser.add_argument("--preview-tag", default=None, help="Render hero sheets (e.g. v1, v2) to build/previews/")
    args = parser.parse_args()

    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    shields = [] if args.helmets_only else catalog["shields"]
    helmets = catalog["helmets"]
    holiday_variants = catalog["holidayHelmVariants"]
    rings = [] if args.helmets_only else catalog["rings"]

    EQUIP_OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_tris = 0

    from forge_v3_meshes.forge_hero_gear import SHIELD_SPECS, build_neural_helm, build_neural_shield
    v47_helms = {"hlm_01", "hlm_22"}
    for shd in shields:
        sid = shd["id"]
        if sid in SHIELD_SPECS:
            total_tris += int(build_neural_shield(sid)["tris"])
        else:
            shd_b = normalize_shield_forearm_scale(build_parametric_shield(shd), shd["visualRecipe"]["shieldShape"])
            total_tris += shd_b.export_glb(EQUIP_OUT_DIR / f"{sid}.glb")
    for hlm in helmets:
        hid = hlm["id"]
        if hid in v47_helms:
            total_tris += int(build_neural_helm(hid)["tris"])
        else:
            total_tris += build_parametric_helmet(hlm).export_glb(EQUIP_OUT_DIR / f"{hid}.glb")
    for hv in holiday_variants:
        total_tris += build_holiday_skin_helm(hv).export_glb(EQUIP_OUT_DIR / f"{hv['id']}.glb")
    for rng in rings:
        total_tris += build_parametric_ring(rng).export_glb(EQUIP_OUT_DIR / f"{rng['id']}.glb")

    total_files = len(shields) + len(helmets) + len(holiday_variants) + len(rings)
    print(f"[build_shields_helms_rings] Built {total_files} .glb files ({total_tris:,} total tris) in {time.perf_counter() - t0:.2f}s")
    if args.icons or args.preview_tag:
        render_shr_icons_and_sheets(shields, helmets, holiday_variants, rings, args.icons, args.preview_tag)


if __name__ == "__main__":
    main()
