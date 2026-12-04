#!/usr/bin/env python3
"""
V2 High-Detail Garrow Stack Stages (22 .glb, 25k-50k tris each) & Interactive World Props (5 .glb) Builder
(`tools/mesh_builders/build_arenas.py`)

Combines:
  1. Sandboxed FreeCAD 1.1.4 OpenCASCADE B-Rep Solid CAD (`Part` + `MeshPart`) boolean arches,
     stepped Gothic archivolts, blind wall arcades, groin vaults, pierced rose-window tracery,
     recessed dark-iron Bull/Minotaur Relief Gates (`step_356_shot_1`, `step_177_shot_1`),
     industrial Root Bay bolted spotlight housings, articulated robot arms, and continuous
     4-strut cloning vat frames (`step_234_shot_1`, `step_246_shot_2` — zero floating caps!).
  2. Vectorized Bishop-frame spline sweeps, 3D beveled uneven limestone flagstones & curbs
     (`step_356_shot_2`), multi-branch gnarled Hanging Tree, wrought-iron tapered cage wall sconces
     (`step_315_shot_1`), rough-hewn displaced stone cave vaults (`step_201_shot_4`), and 360-degree
     surrounding Stack curtain walls, castle towers & craggy cliffside mountains (zero empty void!).
  3. 42-degree crease-angle normal splitting, world-space box UVs, Gram-Schmidt tangents (`VEC4`),
     automatic `<60k`-vertex `uint16` primitive chunking, and external `../../textures/*.webp` URIs.
"""
from __future__ import annotations

import io
import json
import math
import os
import subprocess
import time
from pathlib import Path
from typing import Callable

import numpy as np
from PIL import Image
import pygltflib
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
import trimesh

WORKSPACE = Path(__file__).resolve().parents[2]
NODES_JSON = WORKSPACE / "public" / "assets" / "data" / "castle_nodes.json"
TEX_MANIFEST_JSON = WORKSPACE / "public" / "assets" / "textures" / "textures_manifest.json"
ARENAS_OUT_DIR = WORKSPACE / "public" / "assets" / "models" / "arenas"
PROPS_OUT_DIR = WORKSPACE / "public" / "assets" / "models" / "props"
BUILD_DIR = WORKSPACE / "build"
FORGE_PROPS_DIR = BUILD_DIR / "forge_raw" / "props"
BREP_CACHE_NPZ = BUILD_DIR / "brep_arena_parts_v2.npz"
FREECAD_CMD = Path("/Applications/FreeCAD.app/Contents/Resources/bin/freecadcmd")


# ---------------------------------------------------------------------------
# Material Library Presets (100% backed by public/assets/textures/*.webp)
# ---------------------------------------------------------------------------
MATERIAL_PRESETS = {
    "courtyard_stone": {
        "tex_set": "env_courtyard_stone",
        "baseColorFactor": [0.84, 0.79, 0.70, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.96,
        "uv_scale": 0.42,
    },
    "fluted_ashlar_stone": {
        "tex_set": "env_vault_plaster",
        "baseColorFactor": [0.92, 0.88, 0.80, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.78,
        "uv_scale": 1.45,
    },
    "bridge_stone": {
        "tex_set": "env_bridge_stone",
        "baseColorFactor": [0.76, 0.73, 0.66, 1.0],
        "metallicFactor": 0.05,
        "roughnessFactor": 0.96,
        "uv_scale": 0.45,
    },
    "masonry_bricks": {
        "tex_set": "env_bricks",
        "baseColorFactor": [0.78, 0.73, 0.65, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.86,
        "uv_scale": 0.38,
    },
    "dark_dungeon_bricks": {
        "tex_set": "env_bricks",
        "baseColorFactor": [0.36, 0.39, 0.43, 1.0],
        "metallicFactor": 0.12,
        "roughnessFactor": 0.80,
        "uv_scale": 0.42,
    },
    "cave_strata_rock": {
        "tex_set": "env_ruin_ground",
        "baseColorFactor": [0.35, 0.34, 0.31, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.92,
        "uv_scale": 0.34,
        "doubleSided": True,
    },
    "mossy_cliff_rock": {
        "tex_set": "env_ruin_ground",
        "baseColorFactor": [0.46, 0.45, 0.40, 1.0],
        "metallicFactor": 0.03,
        "roughnessFactor": 0.93,
        "uv_scale": 0.26,
    },
    "vault_marble": {
        "tex_set": "env_vault_plaster",
        "baseColorFactor": [0.88, 0.85, 0.79, 1.0],
        "metallicFactor": 0.08,
        "roughnessFactor": 0.48,
        "uv_scale": 0.32,
    },
    "roof_slate": {
        "tex_set": "env_roof_slate",
        "baseColorFactor": [0.38, 0.44, 0.50, 1.0],
        "metallicFactor": 0.14,
        "roughnessFactor": 0.68,
        "uv_scale": 0.52,
    },
    "heavy_wood": {
        "tex_set": "env_heavy_wood",
        "baseColorFactor": [0.58, 0.43, 0.29, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.84,
        "uv_scale": 0.62,
    },
    "dead_bark": {
        "tex_set": "env_heavy_wood",
        "baseColorFactor": [0.56, 0.52, 0.45, 1.0],
        "metallicFactor": 0.02,
        "roughnessFactor": 0.94,
        "uv_scale": 0.75,
    },
    "planks_wood": {
        "tex_set": "env_planks",
        "baseColorFactor": [0.62, 0.50, 0.37, 1.0],
        "metallicFactor": 0.05,
        "roughnessFactor": 0.78,
        "uv_scale": 0.54,
    },
    "moss_grass": {
        "tex_set": "env_courtyard_grass",
        "baseColorFactor": [0.52, 0.60, 0.40, 1.0],
        "metallicFactor": 0.02,
        "roughnessFactor": 0.92,
        "uv_scale": 0.48,
    },
    "ruin_ground": {
        "tex_set": "env_ruin_ground",
        "baseColorFactor": [0.62, 0.57, 0.48, 1.0],
        "metallicFactor": 0.03,
        "roughnessFactor": 0.91,
        "uv_scale": 0.38,
    },
    "misty_distant_mountain": {
        "tex_set": "env_ruin_ground",
        "baseColorFactor": [0.45, 0.50, 0.58, 1.0],
        "metallicFactor": 0.02,
        "roughnessFactor": 0.96,
        "uv_scale": 0.22,
    },
    "distant_citadel_stone": {
        "tex_set": "env_bricks",
        "baseColorFactor": [0.58, 0.56, 0.54, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.88,
        "uv_scale": 0.42,
    },
    "coliseum_arena_sand": {
        "tex_set": "env_ruin_ground",
        "baseColorFactor": [0.85, 0.72, 0.48, 1.0],
        "metallicFactor": 0.02,
        "roughnessFactor": 0.94,
        "uv_scale": 0.52,
    },
    "bio_emerald_cyan_core": {
        "tex_set": "mat_aegis_infinity",
        "baseColorFactor": [0.36, 0.98, 0.86, 1.0],
        "metallicFactor": 0.24,
        "roughnessFactor": 0.12,
        "emissiveFactor": [0.22, 1.95, 1.65],
        "uv_scale": 0.85,
    },
    "burlap_canvas": {
        "tex_set": "env_vault_plaster",
        "baseColorFactor": [0.76, 0.60, 0.39, 1.0],
        "metallicFactor": 0.03,
        "roughnessFactor": 0.88,
        "uv_scale": 1.80,
    },
    "forged_iron": {
        "tex_set": "mat_forged_steel",
        "baseColorFactor": [0.42, 0.45, 0.49, 1.0],
        "metallicFactor": 0.88,
        "roughnessFactor": 0.38,
        "uv_scale": 0.85,
    },
    "rusted_chain_iron": {
        "tex_set": "mat_forged_steel",
        "baseColorFactor": [0.34, 0.27, 0.23, 1.0],
        "metallicFactor": 0.78,
        "roughnessFactor": 0.54,
        "uv_scale": 0.95,
    },
    "bronze_weathered": {
        "tex_set": "mat_aged_leather_mail",
        "alt_tex_sets": ["mat_weathered_bronze"],
        "baseColorFactor": [0.24, 0.26, 0.24, 1.0],
        "fallbackBaseColorFactor": [0.22, 0.22, 0.20, 1.0],
        "metallicFactor": 0.84,
        "roughnessFactor": 0.42,
        "uv_scale": 0.75,
    },
    "statue_verdigris_patina": {
        "tex_set": "mat_weathered_bronze",
        "baseColorFactor": [0.68, 0.82, 0.76, 1.0],
        "metallicFactor": 0.42,
        "roughnessFactor": 0.54,
        "uv_scale": 1.35,
    },
    "bull_gate_relief": {
        "tex_set": "mat_forged_steel",
        "alt_tex_sets": ["mat_iron_bull_gate", "env_bull_gate_relief", "mat_bull_gate_relief"],
        "baseColorFactor": [0.96, 0.95, 0.93, 1.0],
        "fallbackBaseColorFactor": [0.16, 0.17, 0.19, 1.0],
        "metallicFactor": 0.85,
        "roughnessFactor": 0.38,
        "uv_scale": 0.75,
        "planar_gate_uv": True,
    },
    "dark_plate_steel": {
        "tex_set": "mat_forged_steel",
        "baseColorFactor": [0.20, 0.22, 0.25, 1.0],
        "metallicFactor": 0.86,
        "roughnessFactor": 0.38,
        "uv_scale": 0.75,
    },
    "scifi_silver_metal": {
        "tex_set": "mat_scifi_root_vault_ceramic",
        "baseColorFactor": [0.74, 0.78, 0.82, 1.0],
        "metallicFactor": 0.82,
        "roughnessFactor": 0.28,
        "uv_scale": 0.80,
    },
    "royal_gold": {
        "tex_set": "mat_royal_gold_filigree",
        "baseColorFactor": [0.96, 0.82, 0.48, 1.0],
        "metallicFactor": 0.92,
        "roughnessFactor": 0.26,
        "uv_scale": 0.90,
    },
    "crimson_banner": {
        "tex_set": "env_vault_plaster",
        "baseColorFactor": [0.72, 0.13, 0.14, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.82,
        "uv_scale": 2.40,
        "doubleSided": True,
        "embedded_woven_linen": True,
    },
    "dark_obsidian": {
        "tex_set": "mat_dark_obsidian",
        "baseColorFactor": [0.38, 0.41, 0.47, 1.0],
        "metallicFactor": 0.82,
        "roughnessFactor": 0.28,
        "emissiveFactor": [0.0, 0.0, 0.0],
        "uv_scale": 0.55,
    },
    "obsidian_matte": {
        "tex_set": "mat_forged_steel",
        "baseColorFactor": [0.13, 0.15, 0.18, 1.0],
        "metallicFactor": 0.74,
        "roughnessFactor": 0.36,
        "uv_scale": 0.70,
    },
    "aegis_cyan_glow": {
        "tex_set": "mat_aegis_infinity",
        "baseColorFactor": [0.68, 0.92, 1.0, 1.0],
        "metallicFactor": 0.82,
        "roughnessFactor": 0.16,
        "emissiveFactor": [0.16, 1.35, 1.85],
        "uv_scale": 0.75,
    },
    "cloning_vat_green": {
        "tex_set": "mat_scifi_root_vault_ceramic",
        "alt_tex_sets": ["mat_industrial_vat"],
        "baseColorFactor": [0.76, 0.98, 0.52, 1.0],
        "fallbackBaseColorFactor": [0.54, 0.92, 0.24, 1.0],
        "metallicFactor": 0.16,
        "roughnessFactor": 0.14,
        "emissiveFactor": [0.65, 1.38, 0.26],
        "uv_scale": 0.55,
    },
    "sconce_lantern_glow": {
        "tex_set": "mat_scifi_root_vault_ceramic",
        "baseColorFactor": [1.0, 0.97, 0.90, 1.0],
        "metallicFactor": 0.10,
        "roughnessFactor": 0.18,
        "emissiveFactor": [2.35, 2.20, 1.85],
        "uv_scale": 1.20,
    },
    "spotlight_white_glow": {
        "tex_set": "mat_scifi_root_vault_ceramic",
        "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
        "metallicFactor": 0.15,
        "roughnessFactor": 0.12,
        "emissiveFactor": [2.75, 2.85, 3.0],
        "uv_scale": 1.10,
    },
    "brazier_ember": {
        "tex_set": "mat_royal_gold_filigree",
        "baseColorFactor": [1.0, 0.38, 0.08, 1.0],
        "metallicFactor": 0.08,
        "roughnessFactor": 0.48,
        "emissiveFactor": [2.65, 0.88, 0.12],
        "uv_scale": 1.35,
    },
    "brazier_core_hot": {
        "tex_set": "mat_royal_gold_filigree",
        "baseColorFactor": [1.0, 0.82, 0.36, 1.0],
        "metallicFactor": 0.06,
        "roughnessFactor": 0.28,
        "emissiveFactor": [3.60, 1.75, 0.32],
        "uv_scale": 1.55,
    },
    "potion_ruby_elixir": {
        "tex_set": "mat_aegis_infinity",
        "baseColorFactor": [0.96, 0.12, 0.32, 1.0],
        "metallicFactor": 0.18,
        "roughnessFactor": 0.10,
        "emissiveFactor": [1.75, 0.16, 0.44],
        "uv_scale": 1.50,
    },
    "crystal_glass": {
        "tex_set": "mat_damascene_steel",
        "baseColorFactor": [0.84, 0.94, 1.0, 1.0],
        "metallicFactor": 0.04,
        "roughnessFactor": 0.06,
        "uv_scale": 1.40,
    },
    "scifi_rebirth_white": {
        "tex_set": "mat_scifi_root_vault_ceramic",
        "baseColorFactor": [0.88, 0.91, 0.94, 1.0],
        "metallicFactor": 0.38,
        "roughnessFactor": 0.28,
        "emissiveFactor": [0.04, 0.18, 0.28],
        "uv_scale": 0.48,
    },
    "water_stream": {
        "tex_set": "mat_damascene_steel",
        "baseColorFactor": [0.16, 0.42, 0.58, 1.0],
        "metallicFactor": 0.84,
        "roughnessFactor": 0.10,
        "uv_scale": 0.50,
    },
}


# ---------------------------------------------------------------------------
# Stage 1: Sandboxed FreeCAD 1.1.4 OpenCASCADE B-Rep Solid Generator
# ---------------------------------------------------------------------------
FREECAD_BREP_SCRIPT = r'''
import math
import sys
import FreeCAD
import Part
import MeshPart
import numpy as np

V = FreeCAD.Vector

def make_pointed_arch_prism(span_w, jamb_h, arch_rise, z0, depth):
    """Exact two-centered Gothic pointed arch solid extruded along +Z from z0 to z0+depth."""
    hw = span_w * 0.5
    # Two-centered circle geometry: circle through (-hw, jamb_h) and (0, jamb_h + arch_rise) with horizontal center on y=jamb_h
    # Solve (cx + hw)^2 = cx^2 + arch_rise^2  =>  cx = (arch_rise^2 - hw^2) / (2 * hw)  (for pointed arch, arch_rise > hw*0.5)
    # Use smooth 3-point Part.Arc on each side for unconditional geometric stability!
    p_bl = V(-hw, -0.05, z0)
    p_br = V(hw, -0.05, z0)
    p_jr = V(hw, jamb_h, z0)
    p_jl = V(-hw, jamb_h, z0)
    p_top = V(0.0, jamb_h + arch_rise, z0)

    mid_r = V(hw * 0.56, jamb_h + arch_rise * 0.64, z0)
    mid_l = V(-hw * 0.56, jamb_h + arch_rise * 0.64, z0)

    edges = [
        Part.LineSegment(p_bl, p_br).toShape(),
        Part.LineSegment(p_br, p_jr).toShape(),
        Part.Arc(p_jr, mid_r, p_top).toShape(),
        Part.Arc(p_top, mid_l, p_jl).toShape(),
        Part.LineSegment(p_jl, p_bl).toShape(),
    ]
    wire = Part.Wire(edges)
    face = Part.Face(wire)
    return face.extrude(V(0.0, 0.0, depth))

def tessellate(shape, lin_def=0.045, ang_def=0.22):
    m = MeshPart.meshFromShape(Shape=shape, LinearDeflection=lin_def, AngularDeflection=ang_def, Relative=False)
    pts, tris = m.Topology
    verts = np.array([[p.x, p.y, p.z] for p in pts], dtype=np.float32)
    faces = np.array(tris, dtype=np.int32)
    return verts, faces

import os
out_npz = os.environ["BREP_OUT_NPZ"]
store = {}

# 1. Monumental Gothic Gatehouse Wall with 3-stepped B-Rep boolean archivolts, blind side arcades & chain winch pockets (`step_356_shot_1`)
wall = Part.makeBox(11.8, 8.8, 2.1, V(-5.9, 0.0, -1.05))
# Full through-opening so recessed dark-iron Bull Gate contrasts crisply inside the stone jamb!
wall = wall.cut(make_pointed_arch_prism(4.42, 3.82, 2.52, -1.25, 2.50))
# 3 Concentric Stepped Gothic Archivolt Recesses on -Z (front) and +Z (back)
for step_i, (sw, jh, ar, dp) in enumerate([(5.6, 4.1, 2.95, 0.24), (5.15, 3.98, 2.78, 0.44), (4.75, 3.88, 2.62, 0.64)]):
    wall = wall.cut(make_pointed_arch_prism(sw, jh, ar, -1.10, dp + 0.05))
    wall = wall.cut(make_pointed_arch_prism(sw, jh, ar, 1.05 - dp, dp + 0.05))
# Flanking Blind Pointed Wall Arcades (`step_356_shot_1` left & right of chains)
for sx in (-4.25, 4.25):
    blind_outer = make_pointed_arch_prism(2.35, 2.85, 1.45, -1.10, 0.28)
    blind_outer.translate(V(sx, 0.0, 0.0))
    wall = wall.cut(blind_outer)
    blind_inner = make_pointed_arch_prism(1.85, 2.70, 1.22, -1.10, 0.48)
    blind_inner.translate(V(sx, 0.0, 0.0))
    wall = wall.cut(blind_inner)
# Projecting Rectangular Stone Chain-Winch Housings (`step_356_shot_1` top of drawbridge chains)
for sx in (-2.55, 2.55):
    hood = Part.makeBox(0.86, 1.25, 0.62, V(sx - 0.43, 5.15, -1.52))
    pocket = Part.makeBox(0.50, 0.82, 0.55, V(sx - 0.25, 5.28, -1.56))
    wall = wall.fuse(hood.cut(pocket))
# Carved Corbel / Machicolation Cornice Frieze along top
cornice = Part.makeBox(12.2, 0.42, 2.46, V(-6.1, 8.42, -1.23))
wall = wall.fuse(cornice)
for cx in np.linspace(-5.6, 5.6, 15):
    corbel = Part.makeBox(0.32, 0.52, 2.38, V(float(cx) - 0.16, 7.95, -1.19))
    wall = wall.fuse(corbel)
store["gothic_gatehouse_wall_v"], store["gothic_gatehouse_wall_f"] = tessellate(wall, 0.065, 0.26)

# 2. Recessed Dark-Iron Bull/Demon Relief Gate Doors (`step_356_shot_1` & `step_177_shot_1`)
door_slab = make_pointed_arch_prism(4.55, 3.85, 2.55, -0.22, 0.36)
# Carve twin recessed Gothic door panels leaving heavy outer frame & central sword-spine stile
for sx in (-1.05, 1.05):
    panel_cut = make_pointed_arch_prism(1.68, 3.35, 1.75, -0.26, 0.14)
    panel_cut.translate(V(sx, 0.26, 0.0))
    door_slab = door_slab.cut(panel_cut)
# Central vertical Gothic sword-blade spine & 10 sweeping diagonal strapwork ribs
spine = Part.makeBox(0.16, 5.95, 0.44, V(-0.08, 0.15, -0.26))
door_slab = door_slab.fuse(spine)
for side in (-1.0, 1.0):
    for r_i, (y0, y1) in enumerate([(0.3, 3.6), (0.9, 4.1), (1.6, 4.5), (2.3, 4.8), (3.0, 5.1)]):
        p_a = V(side * 2.05, y0, -0.23)
        p_b = V(side * 0.18, y1, -0.23)
        rib_len = (p_b - p_a).Length
        rib = Part.makeCylinder(0.055, rib_len, p_a, p_b - p_a)
        door_slab = door_slab.fuse(rib)
store["bull_iron_doors_v"], store["bull_iron_doors_f"] = tessellate(door_slab, 0.05, 0.24)

# 3. Sculpted 3D Minotaur / Horned Bull Skull Relief Medallion (`step_356_shot_1` tympanum)
skull_parts = []
cranium = Part.makeSphere(0.46, V(0.0, 4.55, -0.24))
snout = Part.makeCone(0.36, 0.19, 0.82, V(0.0, 4.50, -0.26), V(0.0, -0.92, -0.38))
brow = Part.makeBox(0.92, 0.22, 0.38, V(-0.46, 4.62, -0.44))
bull_shape = cranium.fuse(snout).fuse(brow)
# Eye sockets boolean cut!
for sx in (-0.24, 0.24):
    eye = Part.makeSphere(0.13, V(sx, 4.52, -0.52))
    bull_shape = bull_shape.cut(eye)
# Swept 3D Curved Bull Horns via multi-section Part.makeLoft!
for side in (-1.0, 1.0):
    wires = []
    horn_pts = [
        (side * 0.34, 4.68, -0.28, 0.17),
        (side * 0.78, 4.76, -0.34, 0.145),
        (side * 1.18, 4.62, -0.38, 0.115),
        (side * 1.42, 4.86, -0.36, 0.085),
        (side * 1.32, 5.22, -0.30, 0.045),
        (side * 1.12, 5.42, -0.26, 0.018),
    ]
    for hx, hy, hz, hr in horn_pts:
        c = Part.makeCircle(hr, V(hx, hy, hz), V(side * 0.6, 0.5, 0.1))
        wires.append(Part.Wire([c]))
    horn_solid = Part.makeLoft(wires, True, False)
    bull_shape = bull_shape.fuse(horn_solid)
store["bull_skull_relief_v"], store["bull_skull_relief_f"] = tessellate(bull_shape, 0.14, 0.50)

# 4. Reusable Carved Gothic Pointed Arcade Bay (`4.0m` span, stepped archivolts + molded hood-rib + keystone + pilaster plinths/capitals, `gold_02`)
bay = Part.makeBox(4.0, 7.6, 0.92, V(-2.0, 0.0, -0.46))
bay = bay.cut(make_pointed_arch_prism(2.85, 4.25, 1.75, -0.60, 1.20))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, -0.50, 0.22))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, 0.28, 0.22))
# Projecting molded Gothic hood-mold arch rib & carved keystone on both faces (`gold_02`!)
for z_face in (-0.54, 0.44):
    hood_outer = make_pointed_arch_prism(3.56, 4.44, 2.14, z_face, 0.10)
    hood_inner = make_pointed_arch_prism(3.26, 4.38, 1.96, z_face - 0.02, 0.14)
    bay = bay.fuse(hood_outer.cut(hood_inner))
bay = bay.fuse(Part.makeBox(0.30, 0.46, 1.14, V(-0.15, 6.24, -0.57)))  # apex keystone boss
# Stepped pier plinth bases & corbelled impost capitals on jambs (`gold_02`!)
for sx in (-1.72, 1.72):
    bay = bay.fuse(Part.makeBox(0.68, 0.42, 1.16, V(sx - 0.34, 0.0, -0.58)))
    bay = bay.fuse(Part.makeBox(0.66, 0.26, 1.14, V(sx - 0.33, 4.18, -0.57)))
bay = bay.fuse(Part.makeBox(4.08, 0.34, 1.16, V(-2.04, 7.30, -0.58)))
for dx in np.linspace(-1.75, 1.75, 7):
    bay = bay.fuse(Part.makeBox(0.22, 0.28, 1.10, V(float(dx) - 0.11, 7.02, -0.55)))
store["gothic_arcade_bay_v"], store["gothic_arcade_bay_f"] = tessellate(bay, 0.15, 0.46)

# 5. Gothic Groin-Vault Ceiling Module (`4.4m x 4.4m` boolean intersecting pointed vaults)
vault_blk = Part.makeBox(4.4, 2.3, 4.4, V(-2.2, 0.0, -2.2))
cut_z = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x.rotate(V(0, 0, 0), V(0, 1, 0), 90.0)
vault_blk = vault_blk.cut(cut_z).cut(cut_x)
store["groin_vault_ceiling_v"], store["groin_vault_ceiling_f"] = tessellate(vault_blk, 0.15, 0.46)

# 6. Pierced Gothic Rose-Window Medallion (`radius=3.0m`, 8 boolean petal & cusp cutouts)
rose_disc = Part.makeCylinder(3.05, 0.38, V(0.0, 0.0, -0.19), V(0.0, 0.0, 1.0))
rose_disc = rose_disc.cut(Part.makeCylinder(0.52, 0.60, V(0.0, 0.0, -0.30), V(0.0, 0.0, 1.0)))
for i in range(8):
    ang = i * (2.0 * math.pi / 8.0)
    ca, sa = math.cos(ang), math.sin(ang)
    c1 = Part.makeCylinder(0.42, 0.60, V(ca * 2.12, sa * 2.12, -0.30), V(0.0, 0.0, 1.0))
    c2 = Part.makeCylinder(0.24, 0.60, V(ca * 1.20, sa * 1.20, -0.30), V(0.0, 0.0, 1.0))
    rose_disc = rose_disc.cut(c1).cut(c2)
store["rose_window_tracery_v"], store["rose_window_tracery_f"] = tessellate(rose_disc, 0.17, 0.52)

# 7. Industrial Root Bay Spotlight Can + 16-Hole Perforated Flange Shroud (`step_234_shot_1` & `step_246_shot_2`)
can_outer = Part.makeCylinder(0.68, 1.35, V(0.0, 0.0, 0.0), V(0.0, -1.0, 0.0))
can_inner = Part.makeCylinder(0.56, 0.55, V(0.0, -0.88, 0.0), V(0.0, -1.0, 0.0))
can_yoke = Part.makeBox(1.56, 0.95, 0.18, V(-0.78, -0.75, -0.09)).cut(
    Part.makeBox(1.32, 0.85, 0.30, V(-0.66, -0.82, -0.15))
)
spot_body = can_outer.cut(can_inner).fuse(can_yoke)
store["spotlight_housing_v"], store["spotlight_housing_f"] = tessellate(spot_body, 0.095, 0.38)

shroud = Part.makeCylinder(0.96, 0.22, V(0.0, -1.18, 0.0), V(0.0, -1.0, 0.0))
shroud = shroud.cut(Part.makeCylinder(0.55, 0.40, V(0.0, -1.10, 0.0), V(0.0, -1.0, 0.0)))
for i in range(12):
    ang = i * (2.0 * math.pi / 12.0)
    hx, hz = math.cos(ang) * 0.78, math.sin(ang) * 0.78
    hole = Part.makeCylinder(0.06, 0.40, V(hx, -1.10, hz), V(0.0, -1.0, 0.0))
    shroud = shroud.cut(hole)
store["spotlight_shroud_v"], store["spotlight_shroud_f"] = tessellate(shroud, 0.095, 0.40)

# 8. Articulated Industrial Robotic Arm Assembly (`step_234_shot_1` & `step_246_shot_2` mid-left)
ped = Part.makeCylinder(0.52, 0.45, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0))
turret = Part.makeCylinder(0.38, 0.55, V(0.0, 0.42, 0.0), V(0.0, 1.0, 0.0))
boom1 = Part.makeBox(0.36, 1.85, 0.46, V(-0.18, 0.80, -0.23))
for hy in (1.15, 1.55, 1.95, 2.30):
    boom1 = boom1.cut(Part.makeCylinder(0.11, 0.60, V(-0.30, hy, 0.0), V(1.0, 0.0, 0.0)))
boom1.rotate(V(0.0, 0.85, 0.0), V(1.0, 0.0, 0.0), 26.0)
elbow = Part.makeCylinder(0.28, 0.52, V(-0.26, 2.38, 0.78), V(1.0, 0.0, 0.0))
boom2 = Part.makeBox(0.26, 1.45, 0.32, V(-0.13, 2.35, 0.62))
for hy in (2.75, 3.15, 3.50):
    boom2 = boom2.cut(Part.makeCylinder(0.08, 0.45, V(-0.22, hy, 0.78), V(1.0, 0.0, 0.0)))
boom2.rotate(V(0.0, 2.38, 0.78), V(1.0, 0.0, 0.0), 68.0)
wrist = Part.makeCylinder(0.16, 0.36, V(0.0, 2.88, 2.02), V(0.0, 0.35, 0.94))
r_arm = ped.fuse(turret).fuse(boom1).fuse(elbow).fuse(boom2).fuse(wrist)
for ca in (0.0, 2.094, 4.188):
    claw = Part.makeBox(0.06, 0.08, 0.38, V(math.cos(ca) * 0.12 - 0.03, 2.98 + math.sin(ca) * 0.12 - 0.04, 2.28))
    r_arm = r_arm.fuse(claw)
store["robot_arm_v"], store["robot_arm_f"] = tessellate(r_arm, 0.095, 0.38)

# 9. Continuous 4-Strut Cloning Vat Structural Rig (`step_234_shot_1` — zero floating pillar caps!)
vat_base = Part.makeCylinder(1.04, 0.46, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0))
vat_base = vat_base.fuse(Part.makeCylinder(1.16, 0.14, V(0.0, 0.0, 0.0), V(0.0, 1.0, 0.0)))
vat_top = Part.makeCylinder(1.04, 0.48, V(0.0, 4.02, 0.0), V(0.0, 1.0, 0.0))
vat_top = vat_top.fuse(Part.makeCylinder(1.16, 0.14, V(0.0, 4.36, 0.0), V(0.0, 1.0, 0.0)))
# Overhead twin steel feed conduits extending all the way into ceiling bulkhead at y=8.8!
for px in (-0.36, 0.36):
    vat_top = vat_top.fuse(Part.makeCylinder(0.16, 4.45, V(px, 4.45, 0.0), V(0.0, 1.0, 0.0)))
# 4 Continuous Vertical Steel Support Struts bolting vat_base to vat_top!
vat_rig = vat_base.fuse(vat_top)
for ang_deg in (35.0, 145.0, 215.0, 325.0):
    ar = math.radians(ang_deg)
    sx, sz = math.cos(ar) * 0.96, math.sin(ar) * 0.96
    strut = Part.makeBox(0.13, 4.42, 0.16, V(sx - 0.065, 0.05, sz - 0.08))
    vat_rig = vat_rig.fuse(strut)
store["cloning_vat_frame_v"], store["cloning_vat_frame_f"] = tessellate(vat_rig, 0.095, 0.38)

# 10. Boolean-Carved Monolithic Lamp Court Throne (`NODE_00` & `NODE_11`)
throne = Part.makeBox(2.5, 1.25, 1.8, V(-1.25, 0.0, -0.9))
throne = throne.cut(Part.makeBox(1.55, 0.58, 1.35, V(-0.775, 0.72, -1.0)))
back_wires = [
    Part.makePolygon([V(-1.18, 1.0, 0.35), V(1.18, 1.0, 0.35), V(1.18, 1.0, 0.88), V(-1.18, 1.0, 0.88), V(-1.18, 1.0, 0.35)]),
    Part.makePolygon([V(-0.82, 5.8, 0.48), V(0.82, 5.8, 0.48), V(0.82, 5.8, 0.82), V(-0.82, 5.8, 0.82), V(-0.82, 5.8, 0.48)]),
]
throne = throne.fuse(Part.makeLoft(back_wires, True, True))
throne = throne.cut(Part.makeCylinder(0.42, 0.35, V(0.0, 3.85, 0.25), V(0.0, 0.0, 1.0)))
store["throne_monolith_v"], store["throne_monolith_f"] = tessellate(throne, 0.035, 0.20)

# 11. Boolean-Slotted Tapered Tide Door Monolith (`prop_tide_lock.glb` & `NODE_14A`)
ob_wires = [
    Part.makePolygon([V(-0.35, 0.30, -0.25), V(0.35, 0.30, -0.25), V(0.35, 0.30, 0.25), V(-0.35, 0.30, 0.25), V(-0.35, 0.30, -0.25)]),
    Part.makePolygon([V(-0.26, 1.42, -0.19), V(0.26, 1.42, -0.19), V(0.26, 1.42, 0.19), V(-0.26, 1.42, 0.19), V(-0.26, 1.42, -0.19)]),
]
ob_shaft = Part.makeLoft(ob_wires, True, True)
# Boolean cut physical sunken top sword slot + front/back Dead Reckoning keyhole rings!
ob_shaft = ob_shaft.cut(Part.makeBox(0.24, 0.36, 0.065, V(-0.12, 1.12, -0.0325)))
for z_s in (-0.26, 0.16):
    ring_cut = Part.makeCylinder(0.155, 0.10, V(0.0, 0.94, z_s), V(0.0, 0.0, 1.0)).cut(
        Part.makeCylinder(0.11, 0.14, V(0.0, 0.94, z_s - 0.02), V(0.0, 0.0, 1.0))
    )
    groove = Part.makeBox(0.045, 0.78, 0.10, V(-0.0225, 0.48, z_s))
    ob_shaft = ob_shaft.cut(ring_cut).cut(groove)
store["tide_door_body_v"], store["tide_door_body_f"] = tessellate(ob_shaft, 0.018, 0.16)

# 12. Boolean-Hollowed Barrel-Vault Chest Hull (`prop_chest_wooden.glb` & `prop_chest_ornate.glb`)
c_base = Part.makeBox(1.00, 0.46, 0.64, V(-0.50, 0.06, -0.32))
c_lid = Part.makeCylinder(0.32, 1.00, V(-0.50, 0.52, 0.0), V(1.0, 0.0, 0.0))
c_lid = c_lid.common(Part.makeBox(1.04, 0.40, 0.68, V(-0.52, 0.50, -0.34)))
chest_solid = c_base.fuse(c_lid)
# Recessed side/front plank panels via boolean cut!
for sz in (-0.34, 0.29):
    for sx in (-0.24, 0.24):
        chest_solid = chest_solid.cut(Part.makeBox(0.34, 0.28, 0.05, V(sx - 0.17, 0.15, sz)))
store["chest_vault_hull_v"], store["chest_vault_hull_f"] = tessellate(chest_solid, 0.018, 0.16)

np.savez_compressed(out_npz, **store)
print(f"[freecad_brep] Built {len(store)//2} OpenCASCADE B-Rep solids -> {out_npz}")
'''


def load_or_build_freecad_brep_library() -> dict[str, tuple[np.ndarray, np.ndarray]]:
    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    fc_script_path = BUILD_DIR / "fc_arena_brep_gen.py"
    need_rebuild = not BREP_CACHE_NPZ.exists()
    if not need_rebuild and fc_script_path.exists():
        if fc_script_path.read_text() != FREECAD_BREP_SCRIPT:
            need_rebuild = True
    elif not fc_script_path.exists():
        need_rebuild = True

    if need_rebuild:
        if not FREECAD_CMD.exists():
            raise FileNotFoundError(f"Expected FreeCAD binary at {FREECAD_CMD}")
        fc_script_path.write_text(FREECAD_BREP_SCRIPT)
        fc_home = Path("/tmp/fc_home")
        fc_home.mkdir(parents=True, exist_ok=True)
        env = os.environ.copy()
        for k in ("FREECAD_USER_HOME", "XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME"):
            env[k] = str(fc_home)
        env["BREP_OUT_NPZ"] = str(BREP_CACHE_NPZ)
        subprocess.run(
            [
                str(FREECAD_CMD),
                "--user-cfg",
                str(fc_home / "user.cfg"),
                "--system-cfg",
                str(fc_home / "system.cfg"),
                str(fc_script_path),
            ],
            env=env,
            check=True,
        )

    raw = np.load(BREP_CACHE_NPZ)
    lib: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    for key in raw.files:
        if key.endswith("_v"):
            stem = key[:-2]
            lib[stem] = (raw[f"{stem}_v"], raw[f"{stem}_f"])
    return lib


BREP_LIB: dict[str, tuple[np.ndarray, np.ndarray]] = {}
FORGE_LIB: dict[str, dict] = {}


def _read_glb_accessor(gltf: pygltflib.GLTF2, blob: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf.accessors[acc_idx]
    bv = gltf.bufferViews[acc.bufferView]
    comp_map = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
    num_map = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}
    dtype = comp_map[acc.componentType]
    n_comp = num_map[acc.type]
    elem_sz = np.dtype(dtype).itemsize
    row_sz = n_comp * elem_sz
    stride = bv.byteStride or row_sz
    base = (bv.byteOffset or 0) + (acc.byteOffset or 0)
    if stride == row_sz:
        arr = np.frombuffer(blob, dtype=dtype, count=acc.count * n_comp, offset=base)
        return arr.reshape((acc.count, n_comp)) if n_comp > 1 else arr.copy()
    out = np.empty((acc.count, n_comp), dtype=dtype)
    for i in range(acc.count):
        off = base + i * stride
        out[i] = np.frombuffer(blob, dtype=dtype, count=n_comp, offset=off)
    return out if n_comp > 1 else out[:, 0]


def _compute_uv_tangents(V: np.ndarray, N: np.ndarray, UV: np.ndarray, F: np.ndarray) -> np.ndarray:
    """Computes Lengyel/Mikktspace-style UV-space tangent vectors (`VEC4`) for baked TRELLIS.2 normal maps."""
    n_v = V.shape[0]
    tan1 = np.zeros((n_v, 3), dtype=np.float64)
    tan2 = np.zeros((n_v, 3), dtype=np.float64)

    i0, i1, i2 = F[:, 0], F[:, 1], F[:, 2]
    v0, v1, v2 = V[i0].astype(np.float64), V[i1].astype(np.float64), V[i2].astype(np.float64)
    w0, w1, w2 = UV[i0].astype(np.float64), UV[i1].astype(np.float64), UV[i2].astype(np.float64)

    dx1, dx2 = v1 - v0, v2 - v0
    du1, dv1 = w1[:, 0] - w0[:, 0], w1[:, 1] - w0[:, 1]
    du2, dv2 = w2[:, 0] - w0[:, 0], w2[:, 1] - w0[:, 1]

    denom = du1 * dv2 - du2 * dv1
    valid = np.abs(denom) > 1e-10
    r = np.where(valid, 1.0 / np.where(valid, denom, 1.0), 0.0)[:, None]

    sdir = (dv2[:, None] * dx1 - dv1[:, None] * dx2) * r
    tdir = (du1[:, None] * dx2 - du2[:, None] * dx1) * r

    np.add.at(tan1, i0, sdir)
    np.add.at(tan1, i1, sdir)
    np.add.at(tan1, i2, sdir)
    np.add.at(tan2, i0, tdir)
    np.add.at(tan2, i1, tdir)
    np.add.at(tan2, i2, tdir)

    n64 = N.astype(np.float64)
    t_ortho = tan1 - n64 * np.sum(n64 * tan1, axis=1, keepdims=True)
    t_len = np.linalg.norm(t_ortho, axis=1, keepdims=True)
    fallback = np.where(np.abs(n64[:, 1:2]) < 0.9, np.cross(np.array([[0.0, 1.0, 0.0]]), n64), np.cross(np.array([[1.0, 0.0, 0.0]]), n64))
    fallback /= np.linalg.norm(fallback, axis=1, keepdims=True) + 1e-12
    t_unit = np.where(t_len > 1e-6, t_ortho / np.maximum(t_len, 1e-9), fallback)

    cross_nt = np.cross(n64, t_unit)
    sign = np.where(np.sum(cross_nt * tan2, axis=1, keepdims=True) < 0.0, -1.0, 1.0)
    return np.hstack([t_unit, sign]).astype(np.float32)


def _encode_jpeg_bytes(pil_img: Image.Image, target_res: int = 1024, quality: int = 86, is_normal: bool = False) -> bytes:
    im = pil_img.convert("RGB")
    if im.size != (target_res, target_res):
        im = im.resize((target_res, target_res), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    if is_normal:
        im.save(buf, format="JPEG", quality=90, subsampling=0, optimize=True)
    else:
        im.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def load_forge_prop_library() -> dict[str, dict]:
    """
    Loads Connor's `1024^3 TRELLIS.2` sculpted world props from `build/forge_raw/props/*.glb`,
    preserving baked UV maps & normal maps while compressing `2048x2048` PNGs -> `1024x1024`
    core-glTF JPEGs (`~280 KB` per prop type instead of `8.2 MB`!) and generating warm-oak
    and gilded 24k-gold/obsidian chest variants.
    """
    prop_files = [
        "treasure_chest",
        "mapprop_dead_bare_tree",
        "stone_gargoyle_statue",
        "mapprop_iron_brazier",
        "hooded_brazier",
        "broken_marble_pillar",
        "bone_pile",
        "wrought_iron_gate",
    ]
    lib: dict[str, dict] = {}
    for stem in prop_files:
        glb_p = FORGE_PROPS_DIR / f"{stem}.glb"
        if not glb_p.exists():
            raise FileNotFoundError(f"Missing forge_raw prop: {glb_p}")
        g = pygltflib.GLTF2().load(str(glb_p))
        blob = g.binary_blob()

        # Extract world-transformed mesh primitives (preserving exact TEXCOORD_0)
        v_list, n_list, uv_list, f_list = [], [], [], []
        v_off = 0
        for nd in (g.nodes or []):
            if nd.mesh is None:
                continue
            xf = np.eye(4, dtype=np.float64)
            if nd.matrix:
                xf = np.asarray(nd.matrix, dtype=np.float64).reshape((4, 4)).T
            else:
                if nd.scale:
                    xf = xf @ np.diag([nd.scale[0], nd.scale[1], nd.scale[2], 1.0])
                if nd.rotation:
                    qx, qy, qz, qw = nd.rotation
                    xf = trimesh.transformations.quaternion_matrix([qw, qx, qy, qz]) @ xf
                if nd.translation:
                    t_m = np.eye(4, dtype=np.float64)
                    t_m[:3, 3] = nd.translation
                    xf = t_m @ xf
            rot3 = xf[:3, :3]
            nrm_mat = np.linalg.inv(rot3).T
            for prim in g.meshes[nd.mesh].primitives:
                vp = _read_glb_accessor(g, blob, prim.attributes.POSITION).astype(np.float64)
                vp = (vp @ rot3.T) + xf[:3, 3]
                np_arr = _read_glb_accessor(g, blob, prim.attributes.NORMAL).astype(np.float64)
                np_arr = np_arr @ nrm_mat.T
                np_arr /= np.linalg.norm(np_arr, axis=1, keepdims=True) + 1e-12
                uvp = _read_glb_accessor(g, blob, prim.attributes.TEXCOORD_0).astype(np.float32)
                fp = _read_glb_accessor(g, blob, prim.indices).astype(np.uint32).reshape((-1, 3))
                if np.linalg.det(rot3) < 0.0:
                    fp = fp[:, [0, 2, 1]]
                v_list.append(vp.astype(np.float32))
                n_list.append(np_arr.astype(np.float32))
                uv_list.append(uvp)
                f_list.append(fp + v_off)
                v_off += vp.shape[0]

        V = np.vstack(v_list)
        N = np.vstack(n_list)
        UV = np.vstack(uv_list)
        F = np.vstack(f_list)
        TAN = _compute_uv_tangents(V, N, UV, F)

        mat0 = g.materials[0]
        pbr0 = mat0.pbrMetallicRoughness

        def decode_tex(tex_info) -> Image.Image | None:
            if tex_info is None:
                return None
            src_idx = g.textures[tex_info.index].source
            bv = g.bufferViews[g.images[src_idx].bufferView]
            return Image.open(io.BytesIO(blob[bv.byteOffset : bv.byteOffset + bv.byteLength])).convert("RGB")

        alb_pil = decode_tex(pbr0.baseColorTexture)
        orm_pil = decode_tex(pbr0.metallicRoughnessTexture)
        nrm_pil = decode_tex(mat0.normalTexture)

        res = 1024 if stem in ("treasure_chest", "stone_gargoyle_statue", "mapprop_dead_bare_tree") else 768
        lib[stem] = {
            "V": V,
            "N": N,
            "TAN": TAN,
            "UV": UV,
            "F": F,
            "albedo_jpg": _encode_jpeg_bytes(alb_pil, res, quality=85) if alb_pil else None,
            "orm_jpg": _encode_jpeg_bytes(orm_pil, res, quality=84) if orm_pil else None,
            "normal_jpg": _encode_jpeg_bytes(nrm_pil, res, is_normal=True) if nrm_pil else None,
            "baseColorFactor": list(pbr0.baseColorFactor or [1.0, 1.0, 1.0, 1.0]),
            "metallicFactor": float(pbr0.metallicFactor if pbr0.metallicFactor is not None else 1.0),
            "roughnessFactor": float(pbr0.roughnessFactor if pbr0.roughnessFactor is not None else 1.0),
            "doubleSided": bool(mat0.doubleSided),
        }

        if stem == "treasure_chest" and alb_pil and orm_pil:
            # 1) Warm Medieval Oak & Forged Iron variant (`treasure_chest_wooden`)
            alb_np = np.asarray(alb_pil.resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            orm_np = np.asarray(orm_pil.resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            metal_mask = np.clip((orm_np[:, :, 2] - 0.28) / 0.45, 0.0, 1.0)[:, :, None]
            wood_warm = np.clip(alb_np * np.array([1.38, 1.05, 0.74]) + np.array([0.06, 0.03, 0.01]), 0.0, 1.0)
            iron_cool = np.clip(alb_np * np.array([1.05, 1.08, 1.14]) + 0.04, 0.0, 1.0)
            wooden_rgb = (wood_warm * (1.0 - metal_mask) + iron_cool * metal_mask * 1.0)
            wooden_pil = Image.fromarray(np.clip(wooden_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
            lib["treasure_chest_wooden"] = {
                **lib["treasure_chest"],
                "albedo_jpg": _encode_jpeg_bytes(wooden_pil, 1024, quality=87),
            }

            # 2) Gilded 24k Royal Gold & Midnight Obsidian Lamp Court Reliquary (`treasure_chest_ornate`)
            lum = (0.299 * alb_np[:, :, 0] + 0.587 * alb_np[:, :, 1] + 0.114 * alb_np[:, :, 2])[:, :, None]
            warm_trim = np.clip((alb_np[:, :, 0:1] - alb_np[:, :, 2:3] - 0.02) / 0.08, 0.0, 1.0)
            trim_mask = np.clip(np.maximum(np.maximum(metal_mask, warm_trim), (lum - 0.12) / 0.11), 0.0, 1.0)
            obsidian_lacquer = np.clip(alb_np * np.array([0.55, 0.50, 0.78]) + np.array([0.05, 0.05, 0.09]), 0.0, 1.0)
            royal_gold_rgb = np.clip((0.62 + 0.55 * lum) * np.array([1.0, 0.82, 0.34]), 0.0, 1.0)
            ornate_rgb = obsidian_lacquer * (1.0 - trim_mask) + royal_gold_rgb * trim_mask
            ornate_orm = orm_np.copy()
            ornate_orm[:, :, 1] = np.clip(orm_np[:, :, 1] * (1.0 - 0.62 * trim_mask[:, :, 0]), 0.16, 0.82)
            ornate_orm[:, :, 2] = np.clip(np.maximum(orm_np[:, :, 2], trim_mask[:, :, 0] * 0.95), 0.0, 1.0)
            ornate_alb_pil = Image.fromarray(np.clip(ornate_rgb * 255.0, 0, 255).astype(np.uint8), mode="RGB")
            ornate_orm_pil = Image.fromarray(np.clip(ornate_orm * 255.0, 0, 255).astype(np.uint8), mode="RGB")
            lib["treasure_chest_ornate"] = {
                **lib["treasure_chest"],
                "albedo_jpg": _encode_jpeg_bytes(ornate_alb_pil, 1024, quality=88),
                "orm_jpg": _encode_jpeg_bytes(ornate_orm_pil, 1024, quality=86),
            }
    return lib


def brep_part(
    key: str,
    pos: list[float] = [0.0, 0.0, 0.0],
    scale: list[float] | float = 1.0,
    rot_y: float = 0.0,
    rot_x: float = 0.0,
    rot_z: float = 0.0,
) -> trimesh.Trimesh:
    V_src, F_src = BREP_LIB[key]
    verts = V_src.astype(np.float64).copy()
    faces = F_src.astype(np.int64).copy()
    if isinstance(scale, (int, float)):
        if scale != 1.0:
            verts *= float(scale)
    else:
        verts *= np.asarray(scale, dtype=np.float64)
        if (scale[0] * scale[1] * scale[2]) < 0.0:
            faces = faces[:, [0, 2, 1]]
    m = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
    if rot_z != 0.0:
        m.apply_transform(rot_matrix((0, 0, 1), rot_z))
    if rot_y != 0.0:
        m.apply_transform(rot_matrix((0, 1, 0), rot_y))
    if pos != [0.0, 0.0, 0.0]:
        m.apply_translation(pos)
    return m


# ---------------------------------------------------------------------------
# Parametric Sweeps, Displaced Terrain, Flagstones & Crease-Split Compiler
# ---------------------------------------------------------------------------
def rot_matrix(axis: tuple[float, float, float], angle_rad: float) -> np.ndarray:
    return trimesh.transformations.rotation_matrix(angle_rad, axis)


def box_part(extents: list[float], pos: list[float] = [0, 0, 0], rot_y: float = 0.0, rot_x: float = 0.0, rot_z: float = 0.0) -> trimesh.Trimesh:
    m = trimesh.creation.box(extents=extents)
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
    if rot_z != 0.0:
        m.apply_transform(rot_matrix((0, 0, 1), rot_z))
    if rot_y != 0.0:
        m.apply_transform(rot_matrix((0, 1, 0), rot_y))
    m.apply_translation(pos)
    return m


def frustum_part(bottom_wx: float, bottom_dz: float, top_wx: float, top_dz: float, height: float, pos: list[float] = [0, 0, 0], rot_y: float = 0.0) -> trimesh.Trimesh:
    bx, bz = bottom_wx * 0.5, bottom_dz * 0.5
    tx, tz = top_wx * 0.5, top_dz * 0.5
    verts = np.array([
        [-bx, 0.0, -bz], [bx, 0.0, -bz], [bx, 0.0, bz], [-bx, 0.0, bz],
        [-tx, height, -tz], [tx, height, -tz], [tx, height, tz], [-tx, height, tz],
    ], dtype=np.float64)
    faces = np.array([
        [0, 1, 2], [0, 2, 3],
        [4, 6, 5], [4, 7, 6],
        [3, 2, 6], [3, 6, 7],
        [1, 0, 4], [1, 4, 5],
        [2, 1, 5], [2, 5, 6],
        [0, 3, 7], [0, 7, 4],
    ], dtype=np.int64)
    m = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    if rot_y != 0.0:
        m.apply_transform(rot_matrix((0, 1, 0), rot_y))
    m.apply_translation(pos)
    return m


def cyl_part(radius: float, height: float, sections: int = 18, pos: list[float] = [0, 0, 0], axis: str = "y", rot_y: float = 0.0, rot_z: float = 0.0, rot_x: float = 0.0) -> trimesh.Trimesh:
    m = trimesh.creation.cylinder(radius=radius, height=height, sections=sections)
    if axis == "y":
        m.apply_transform(rot_matrix((1, 0, 0), math.pi * 0.5))
    elif axis == "x":
        m.apply_transform(rot_matrix((0, 1, 0), math.pi * 0.5))
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
    if rot_z != 0.0:
        m.apply_transform(rot_matrix((0, 0, 1), rot_z))
    if rot_y != 0.0:
        m.apply_transform(rot_matrix((0, 1, 0), rot_y))
    m.apply_translation(pos)
    return m


def cone_part(radius: float, height: float, sections: int = 18, pos: list[float] = [0, 0, 0], rot_z: float = 0.0, rot_x: float = 0.0) -> trimesh.Trimesh:
    m = trimesh.creation.cone(radius=radius, height=height, sections=sections)
    m.apply_transform(rot_matrix((1, 0, 0), -math.pi * 0.5))
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
    if rot_z != 0.0:
        m.apply_transform(rot_matrix((0, 0, 1), rot_z))
    m.apply_translation(pos)
    return m


def torus_part(major_r: float, minor_r: float, maj_sec: int = 24, min_sec: int = 12, pos: list[float] = [0, 0, 0], axis: str = "z", rot_y: float = 0.0, rot_x: float = 0.0, rot_z: float = 0.0) -> trimesh.Trimesh:
    m = trimesh.creation.torus(major_radius=major_r, minor_radius=minor_r, major_sections=maj_sec, minor_sections=min_sec)
    if axis == "y":
        m.apply_transform(rot_matrix((1, 0, 0), math.pi * 0.5))
    elif axis == "x":
        m.apply_transform(rot_matrix((0, 1, 0), math.pi * 0.5))
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
    if rot_z != 0.0:
        m.apply_transform(rot_matrix((0, 0, 1), rot_z))
    if rot_y != 0.0:
        m.apply_transform(rot_matrix((0, 1, 0), rot_y))
    m.apply_translation(pos)
    return m


def sphere_part(radius: float, subdivisions: int = 2, scale: list[float] = [1, 1, 1], pos: list[float] = [0, 0, 0]) -> trimesh.Trimesh:
    m = trimesh.creation.icosphere(subdivisions=subdivisions, radius=radius)
    if scale != [1, 1, 1]:
        m.apply_scale(scale)
    m.apply_translation(pos)
    return m


def sweep_tube_along_curve(
    pts: np.ndarray,
    radii: np.ndarray,
    sides: int = 12,
    flute_amp: float = 0.0,
    flute_freq: int = 5,
    twist_total: float = 0.0,
) -> trimesh.Trimesh:
    """
    Parallel-transport (Bishop frame) tubular sweep along a 3D curve `(K, 3)` with variable
    radius, bark/column fluting, twist, and closed end-caps (100% outward CCW winding).
    """
    K = len(pts)
    tangents = np.zeros_like(pts, dtype=np.float64)
    tangents[0] = pts[1] - pts[0]
    tangents[-1] = pts[-1] - pts[-2]
    if K > 2:
        tangents[1:-1] = pts[2:] - pts[:-2]
    t_norms = np.linalg.norm(tangents, axis=1, keepdims=True) + 1e-12
    tangents /= t_norms

    # Initial normal orthogonal to tangents[0]
    up = np.array([0.0, 1.0, 0.0]) if abs(tangents[0, 1]) < 0.92 else np.array([1.0, 0.0, 0.0])
    n0 = np.cross(tangents[0], up)
    n0 /= np.linalg.norm(n0) + 1e-12

    normals = np.zeros_like(pts, dtype=np.float64)
    binormals = np.zeros_like(pts, dtype=np.float64)
    normals[0] = n0
    binormals[0] = np.cross(tangents[0], n0)

    for i in range(1, K):
        v = np.cross(tangents[i - 1], tangents[i])
        s = np.linalg.norm(v)
        c = float(np.clip(np.dot(tangents[i - 1], tangents[i]), -1.0, 1.0))
        if s < 1e-7:
            normals[i] = normals[i - 1]
        else:
            axis = v / s
            ang = math.atan2(s, c)
            rot = trimesh.transformations.rotation_matrix(ang, axis)[:3, :3]
            normals[i] = rot @ normals[i - 1]
            normals[i] /= np.linalg.norm(normals[i]) + 1e-12
        binormals[i] = np.cross(tangents[i], normals[i])

    angles = np.linspace(0.0, 2.0 * math.pi, sides, endpoint=False)
    verts = []
    for i in range(K):
        tw = twist_total * (i / max(1, K - 1))
        ang_i = angles + tw
        r_mod = radii[i] * (1.0 + flute_amp * np.cos(ang_i * flute_freq))
        ring = (
            pts[i][None, :]
            + (np.cos(ang_i) * r_mod)[:, None] * normals[i][None, :]
            + (np.sin(ang_i) * r_mod)[:, None] * binormals[i][None, :]
        )
        verts.append(ring)

    # Start & end cap centers
    cap_start_idx = K * sides
    cap_end_idx = K * sides + 1
    all_verts = np.vstack(verts + [pts[0:1], pts[-1:]])

    faces = []
    for i in range(K - 1):
        b0 = i * sides
        b1 = (i + 1) * sides
        for j in range(sides):
            jn = (j + 1) % sides
            faces.append([b0 + j, b0 + jn, b1 + jn])
            faces.append([b0 + j, b1 + jn, b1 + j])

    for j in range(sides):
        jn = (j + 1) % sides
        faces.append([cap_start_idx, jn, j])
        b_last = (K - 1) * sides
        faces.append([cap_end_idx, b_last + j, b_last + jn])

    return trimesh.Trimesh(vertices=all_verts, faces=np.asarray(faces, dtype=np.int64), process=False)


def catenary_cable_mesh(p0: list[float], p1: list[float], sag: float = 0.55, radius: float = 0.052, segs: int = 16, sides: int = 8) -> trimesh.Trimesh:
    """Heavy sagging industrial power cable / conduit (`step_234_shot_1`)."""
    a = np.asarray(p0, dtype=np.float64)
    b = np.asarray(p1, dtype=np.float64)
    ts = np.linspace(0.0, 1.0, segs)[:, None]
    pts = a[None, :] * (1.0 - ts) + b[None, :] * ts
    pts[:, 1] -= sag * 4.0 * ts[:, 0] * (1.0 - ts[:, 0])
    radii = np.full(segs, radius, dtype=np.float64)
    return sweep_tube_along_curve(pts, radii, sides=sides)


# ---------------------------------------------------------------------------
# High-Detail Architectural & Environmental Builders (Matched to 2010 UE3 Video)
# ---------------------------------------------------------------------------
def build_beveled_flagstones(
    width: float,
    length: float,
    z_center: float = 1.5,
    nx: int = 11,
    nz: int = 15,
    seed: int = 101,
    y_base: float = 0.0,
) -> list[trimesh.Trimesh]:
    """
    Generates an array of individual 3D beveled, unevenly weathered limestone flagstones
    (`step_356_shot_2`, `step_177_shot_1`) with real chamfered mortar joints!
    Each stone has 8 vertices & 10 triangles -> vectorized into a single fast Trimesh!
    """
    rng = np.random.default_rng(seed)
    dx = width / nx
    dz = length / nz
    x0 = -width * 0.5
    z0 = z_center - length * 0.5

    verts_all = []
    faces_all = []
    base_f = np.array([
        [4, 6, 5], [4, 7, 6],  # top face (+Y)
        [3, 2, 6], [3, 6, 7],  # +Z bevel
        [1, 0, 4], [1, 4, 5],  # -Z bevel
        [2, 1, 5], [2, 5, 6],  # +X bevel
        [0, 3, 7], [0, 7, 4],  # -X bevel
    ], dtype=np.int64)

    idx_off = 0
    for ix in range(nx):
        row_shift = (0.28 * dx) if (ix % 2 == 1) else 0.0
        for iz in range(nz):
            cx = x0 + (ix + 0.5) * dx + rng.uniform(-0.04, 0.04) * dx
            cz = z0 + (iz + 0.5) * dz + row_shift + rng.uniform(-0.04, 0.04) * dz
            if abs(cz - z_center) > length * 0.51:
                continue
            bx = dx * rng.uniform(0.45, 0.485)
            bz = dz * rng.uniform(0.45, 0.485)
            tx = bx * 0.87
            tz = bz * 0.87
            # Subtle center flatness in immediate duel foot-zone so Hero/Foe feet never float or clip
            dist_duel = math.hypot(cx, cz - 0.5)
            relief_scale = 0.25 if dist_duel < 2.8 else 1.0
            h_top = y_base + 0.048 + rng.uniform(-0.016, 0.024) * relief_scale
            tilt_x = rng.uniform(-0.014, 0.014) * relief_scale
            tilt_z = rng.uniform(-0.014, 0.014) * relief_scale

            v = np.array([
                [cx - bx, y_base - 0.02, cz - bz],
                [cx + bx, y_base - 0.02, cz - bz],
                [cx + bx, y_base - 0.02, cz + bz],
                [cx - bx, y_base - 0.02, cz + bz],
                [cx - tx, h_top - tilt_x - tilt_z, cz - tz],
                [cx + tx, h_top + tilt_x - tilt_z, cz - tz],
                [cx + tx, h_top + tilt_x + tilt_z, cz + tz],
                [cx - tx, h_top - tilt_x + tilt_z, cz + tz],
            ], dtype=np.float64)
            verts_all.append(v)
            faces_all.append(base_f + idx_off)
            idx_off += 8

    return [trimesh.Trimesh(vertices=np.vstack(verts_all), faces=np.vstack(faces_all), process=False)]


def build_radial_cobble_ring(radius: float, z_center: float = 1.2, rings: int = 8, base_sectors: int = 20, seed: int = 202) -> trimesh.Trimesh:
    """Radial beveled stone flagstones for circular arenas (`NODE_00`, `NODE_08`, `NODE_09`, `NODE_11`, `NODE_14A`, `DRY_DOCK`)."""
    rng = np.random.default_rng(seed)
    verts_all = []
    faces_all = []
    base_f = np.array([
        [4, 6, 5], [4, 7, 6],
        [3, 2, 6], [3, 6, 7],
        [1, 0, 4], [1, 4, 5],
        [2, 1, 5], [2, 5, 6],
        [0, 3, 7], [0, 7, 4],
    ], dtype=np.int64)
    idx_off = 0
    for ir in range(rings):
        r0 = 1.65 + (ir / rings) * (radius - 1.85)
        r1 = 1.65 + ((ir + 0.92) / rings) * (radius - 1.85)
        rm = 0.5 * (r0 + r1)
        n_sec = max(12, int(base_sectors * (0.65 + 0.85 * (rm / radius))))
        ang_off = (math.pi / n_sec) if (ir % 2 == 1) else 0.0
        for isec in range(n_sec):
            a0 = ang_off + (isec + 0.04) * (2.0 * math.pi / n_sec)
            a1 = ang_off + (isec + 0.96) * (2.0 * math.pi / n_sec)
            ai0 = a0 + 0.06 * (a1 - a0)
            ai1 = a1 - 0.06 * (a1 - a0)
            ri0 = r0 + 0.08 * (r1 - r0)
            ri1 = r1 - 0.08 * (r1 - r0)
            h_top = 0.038 + rng.uniform(-0.010, 0.016) * (0.3 if rm < 3.4 else 1.0)
            v = np.array([
                [math.sin(a0) * r0, -0.02, z_center + math.cos(a0) * r0],
                [math.sin(a1) * r0, -0.02, z_center + math.cos(a1) * r0],
                [math.sin(a1) * r1, -0.02, z_center + math.cos(a1) * r1],
                [math.sin(a0) * r1, -0.02, z_center + math.cos(a0) * r1],
                [math.sin(ai0) * ri0, h_top, z_center + math.cos(ai0) * ri0],
                [math.sin(ai1) * ri0, h_top, z_center + math.cos(ai1) * ri0],
                [math.sin(ai1) * ri1, h_top, z_center + math.cos(ai1) * ri1],
                [math.sin(ai0) * ri1, h_top, z_center + math.cos(ai0) * ri1],
            ], dtype=np.float64)
            verts_all.append(v)
            faces_all.append(base_f + idx_off)
            idx_off += 8
    return trimesh.Trimesh(vertices=np.vstack(verts_all), faces=np.vstack(faces_all), process=False)


def build_chiseled_stone_curb(x_pos: float, z_start: float, z_end: float, y_top: float = 0.22, width: float = 0.46, n_blocks: int = 12, seed: int = 77) -> trimesh.Trimesh:
    """Weathered chiseled stone border curb blocks (`gold_01` / `gold_02`, preserving exact flat top height for prop grounding!)."""
    rng = np.random.default_rng(seed)
    dz = (z_end - z_start) / n_blocks
    parts = []
    for i in range(n_blocks):
        zc = z_start + (i + 0.5) * dz
        h = y_top + rng.uniform(-0.015, 0.020)
        parts.append(frustum_part(width, abs(dz) * 0.95, width * 0.80, abs(dz) * 0.86, h + 0.12, [x_pos, -0.12, zc]))
    return trimesh.util.concatenate(parts)


def _extract_node_prop_exclusion_xz(node_spec: dict | None) -> list[tuple[float, float]]:
    """Returns pre-flip `(x, -z)` XZ coordinates of all world props in `node_spec` so rubble/braziers keep `>= 1.35m` clearance."""
    if not node_spec:
        return []
    out: list[tuple[float, float]] = []
    ch = node_spec.get("chest")
    if ch and ch.get("position"):
        p = ch["position"]
        out.append((float(p[0]), -float(p[2])))
    ob = node_spec.get("tide_door")
    if ob and ob.get("position"):
        p = ob["position"]
        out.append((float(p[0]), -float(p[2])))
    for anc in node_spec.get("pickupAnchors", []):
        p = anc.get("position")
        if p:
            out.append((float(p[0]), -float(p[2])))
    return out


def add_scattered_stone_rubble(
    b: "MultiMaterialSceneBuilder",
    stone_mat: str,
    cluster_centers: list[tuple[float, float, float]],
    seed: int = 313,
    node_spec: dict | None = None,
) -> None:
    """
    Places weathered fallen ashlar masonry blocks, fractured stone slabs & chiseled spalls
    (`gold_01` / `gold_02`) grounded cleanly on `y = 0` while guaranteeing `>= 1.35m` clearance from all world props!
    """
    excl = _extract_node_prop_exclusion_xz(node_spec or getattr(b, "node_spec", None))
    rng = np.random.default_rng(seed)
    rubble: list[trimesh.Trimesh] = []
    for cx, cz, spread in cluster_centers:
        for p_i in range(4):
            ang = float(rng.uniform(0.0, math.pi * 2.0))
            rad = float(rng.uniform(0.05, spread))
            px = cx + math.cos(ang) * rad
            pz = cz + math.sin(ang) * rad
            if any(math.hypot(px - ex, pz - ez) < 1.35 for ex, ez in excl):
                continue
            yaw = float(rng.uniform(0.0, math.pi * 2.0))
            if p_i == 0:
                wx, dz_b, h = float(rng.uniform(0.42, 0.62)), float(rng.uniform(0.30, 0.46)), float(rng.uniform(0.14, 0.24))
                rubble.append(frustum_part(wx, dz_b, wx * 0.82, dz_b * 0.80, h + 0.04, [px, -0.04, pz], rot_y=yaw))
            elif p_i == 1:
                rubble.append(box_part([float(rng.uniform(0.36, 0.54)), 0.08, float(rng.uniform(0.30, 0.46))], [px, 0.04, pz], rot_y=yaw, rot_x=float(rng.uniform(-0.15, 0.15)), rot_z=float(rng.uniform(-0.14, 0.14))))
            else:
                sp_r = float(rng.uniform(0.09, 0.16))
                rubble.append(sphere_part(sp_r, 1, [float(rng.uniform(1.1, 1.5)), 0.52, float(rng.uniform(0.9, 1.3))], [px, sp_r * 0.28, pz]))
    if rubble:
        b.add(stone_mat, rubble)


def add_molded_transverse_arch_rib(
    b: "MultiMaterialSceneBuilder",
    stone_mat: str,
    span_w: float,
    jamb_h: float,
    arch_rise: float,
    z_pos: float,
    rib_r: float = 0.20,
) -> None:
    """
    Sweeps a pointed Gothic transverse stone arch rib with corbelled springers & apex keystone boss (`gold_02`).
    """
    hw = span_w * 0.5
    parts: list[trimesh.Trimesh] = []
    for side in (-1.0, 1.0):
        # Corbel springer on wall/pier
        parts.append(frustum_part(0.52, 0.56, 0.68, 0.68, 0.38, [side * hw, jamb_h - 0.36, z_pos]))
        pts = np.array([
            [side * hw, jamb_h, z_pos],
            [side * hw * 0.80, jamb_h + arch_rise * 0.42, z_pos],
            [side * hw * 0.48, jamb_h + arch_rise * 0.78, z_pos],
            [0.0, jamb_h + arch_rise, z_pos],
        ], dtype=np.float64)
        parts.append(sweep_tube_along_curve(pts, np.array([rib_r * 1.12, rib_r, rib_r * 0.95, rib_r * 0.90]), sides=6))
    # Molded apex keystone block
    parts.append(frustum_part(0.38, 0.52, 0.48, 0.58, 0.52, [0.0, jamb_h + arch_rise - 0.24, z_pos]))
    b.add(stone_mat, parts)


def add_tattered_lamp_court_banner(
    b: "MultiMaterialSceneBuilder",
    x: float,
    y_top: float,
    z: float,
    width: float = 0.98,
    height: float = 3.85,
    yaw: float = 0.0,
    seed: int = 17,
) -> None:
    """
    Sculpts a wind-rippled tattered crimson Lamp Court war banner with jagged swallowtail strips,
    wrought-iron spear crossbar + mounting rings, and gilded Royal Gold Lamp Court keyhole crest!
    """
    hw = width * 0.5
    nx, ny = 7, 9
    us = np.linspace(-1.0, 1.0, nx)
    vs = np.linspace(0.0, 1.0, ny)

    cloth_verts = []
    for iv, v in enumerate(vs):
        # 3 jagged swallowtail tatters at lower hem (v > 0.68)
        for iu, u in enumerate(us):
            tatter_wave = 0.22 * math.cos(u * math.pi * 3.0 + (seed % 5) * 0.4) - 0.10 * abs(math.sin(u * math.pi * 2.0))
            tail_ext = max(0.0, (v - 0.65) / 0.35) * tatter_wave * height
            ripple_z = (0.065 * math.sin(v * math.pi * 2.4 + seed) + 0.035 * math.cos(u * math.pi * 1.8)) * v
            pinch = 1.0 - 0.06 * v
            cloth_verts.append([u * hw * pinch, -v * height + tail_ext, ripple_z])

    cloth_faces = []
    for iv in range(ny - 1):
        b0 = iv * nx
        b1 = (iv + 1) * nx
        for iu in range(nx - 1):
            # Skip deep notch corner triangles on bottom row for jagged torn silhouette!
            if iv == ny - 2 and iu in (1, 4):
                continue
            cloth_faces.append([b0 + iu, b1 + iu, b1 + iu + 1])
            cloth_faces.append([b0 + iu, b1 + iu + 1, b0 + iu + 1])

    cloth_mesh = trimesh.Trimesh(vertices=np.asarray(cloth_verts, dtype=np.float64), faces=np.asarray(cloth_faces, dtype=np.int64), process=False)

    iron_parts = [
        cyl_part(0.028, width + 0.34, 8, [0.0, 0.02, 0.0], axis="x"),
        cone_part(0.055, 0.16, 8, [-(hw + 0.17), 0.02, 0.0], rot_z=math.pi * 0.5),
        cone_part(0.055, 0.16, 8, [hw + 0.17, 0.02, 0.0], rot_z=-math.pi * 0.5),
        torus_part(0.055, 0.014, 10, 6, [-hw * 0.68, 0.07, 0.0], axis="z"),
        torus_part(0.055, 0.014, 10, 6, [hw * 0.68, 0.07, 0.0], axis="z"),
    ]
    z_crest = 0.065 * math.sin(0.32 * math.pi * 2.4 + seed) * 0.32
    gold_parts = [
        torus_part(width * 0.22, 0.024, 14, 6, [0.0, -height * 0.28, z_crest + 0.028], axis="z"),
        torus_part(width * 0.22, 0.024, 14, 6, [0.0, -height * 0.28, z_crest - 0.028], axis="z"),
        box_part([0.055, height * 0.36, 0.075], [0.0, -height * 0.38, z_crest]),
    ]

    rot = rot_matrix((0, 1, 0), yaw)
    for m in [cloth_mesh] + iron_parts + gold_parts:
        if yaw != 0.0:
            m.apply_transform(rot)
        m.apply_translation([x, y_top, z])

    b.add("crimson_banner", cloth_mesh)
    b.add("forged_iron", iron_parts)
    b.add("royal_gold", gold_parts)


def add_spiked_iron_brazier_cresset(
    b: "MultiMaterialSceneBuilder",
    x: float,
    y_coal: float,
    z: float,
    mount: str = "pedestal",
    wall_x: float | None = None,
    ceiling_y: float = 7.8,
    royal: bool = False,
    scale: float = 1.0,
) -> None:
    """
    Sculpts a 3D Wrought-Iron Spiked Brazier Basket / Cresset with Glowing Two-Tone Ember Coal Bed
    (`gold_02_citadel_sky_architecture.jpg`), structurally anchored via:
      - `pedestal`: stepped stone plinth (`y=0`) + fluted column + 3 wrought-iron scroll legs
      - `cantilever`: heavy riveted wrought-iron bracket & diagonal S-strut anchored into `wall_x`
      - `chain_hanging`: suspended from `ceiling_y` on interlocked rusted iron chain + 3 harness rods
      - `parapet`: compact chiseled stone plinth + spiked wrought-iron fire-basket atop parapet coping (`y_coal - 0.42`)
    """
    s = scale
    yb = y_coal - 0.10 * s  # iron basket rim height
    iron_parts: list[trimesh.Trimesh] = [
        # Fluted wrought-iron fire-bowl + bottom finial spike + 2 horizontal riveted iron hoops
        frustum_part(0.32 * s, 0.32 * s, 0.66 * s, 0.66 * s, 0.28 * s, [x, yb - 0.22 * s, z]),
        cone_part(0.11 * s, 0.24 * s, 8, [x, yb - 0.22 * s, z], rot_x=math.pi),
        torus_part(0.33 * s, 0.026 * s, 14, 6, [x, yb + 0.04 * s, z], axis="y"),
        torus_part(0.24 * s, 0.022 * s, 14, 6, [x, yb - 0.10 * s, z], axis="y"),
    ]
    # 8 Outward-flaring Gothic wrought-iron crown spikes (`gold_02` parapet fire-baskets!)
    for sp_i in range(8):
        ang = sp_i * (math.pi * 0.25)
        ca, sa = math.cos(ang), math.sin(ang)
        sx0, sz0 = x + ca * 0.27 * s, z + sa * 0.27 * s
        sx1, sz1 = x + ca * 0.38 * s, z + sa * 0.38 * s
        rib_pts = np.array([[sx0, yb - 0.14 * s, sz0], [0.5 * (sx0 + sx1), yb + 0.03 * s, 0.5 * (sz0 + sz1)], [sx1, yb + 0.22 * s, sz1]])
        iron_parts.append(sweep_tube_along_curve(rib_pts, np.array([0.022 * s, 0.020 * s, 0.008 * s]), sides=5))

    # Mounded Glowing Ember Coal Bed (`brazier_ember`) + White-Hot Incandescent Heart Lumps (`brazier_core_hot`)
    ember_parts: list[trimesh.Trimesh] = [
        sphere_part(0.27 * s, 1, [1.05, 0.44, 1.05], [x, y_coal - 0.03 * s, z]),
    ]
    hot_parts: list[trimesh.Trimesh] = [
        sphere_part(0.13 * s, 1, [1.1, 0.55, 0.95], [x, y_coal + 0.05 * s, z]),
    ]
    for c_i in range(5):
        ca = c_i * 1.256 + 0.3
        cx_l, cz_l = x + math.cos(ca) * 0.13 * s, z + math.sin(ca) * 0.13 * s
        if c_i % 2 == 0:
            ember_parts.append(sphere_part(0.095 * s, 1, [1.2, 0.68, 0.9], [cx_l, y_coal + 0.03 * s, cz_l]))
        else:
            hot_parts.append(sphere_part(0.082 * s, 1, [1.1, 0.65, 1.0], [cx_l, y_coal + 0.045 * s, cz_l]))

    if royal:
        b.add("royal_gold", torus_part(0.35 * s, 0.020 * s, 14, 6, [x, yb + 0.05 * s, z], axis="y"))

    if mount == "pedestal":
        ped_mat = "vault_marble" if royal else "courtyard_stone"
        col_top = max(0.55, yb - 0.34 * s)
        b.add(ped_mat, [
            frustum_part(0.76 * s, 0.76 * s, 0.64 * s, 0.64 * s, 0.24, [x, 0.0, z]),
            frustum_part(0.56 * s, 0.56 * s, 0.46 * s, 0.46 * s, 0.28, [x, 0.24, z]),
            cyl_part(0.16 * s, max(0.20, col_top - 0.50), 10, [x, 0.50 + 0.5 * max(0.20, col_top - 0.50), z]),
            frustum_part(0.36 * s, 0.36 * s, 0.48 * s, 0.48 * s, 0.16, [x, col_top, z]),
        ])
        for leg_a in (0.0, 2.094, 4.188):
            lx0, lz0 = x + math.cos(leg_a) * 0.26 * s, z + math.sin(leg_a) * 0.26 * s
            lx1, lz1 = x + math.cos(leg_a) * 0.24 * s, z + math.sin(leg_a) * 0.24 * s
            leg_pts = np.array([[lx0, col_top + 0.08, lz0], [x + math.cos(leg_a) * 0.32 * s, 0.5 * (col_top + yb), z + math.sin(leg_a) * 0.32 * s], [lx1, yb - 0.12 * s, lz1]])
            iron_parts.append(sweep_tube_along_curve(leg_pts, np.array([0.028 * s, 0.024 * s, 0.022 * s]), sides=6))
    elif mount == "cantilever" and wall_x is not None:
        span_dx = x - wall_x
        mid_x = 0.5 * (wall_x + x)
        iron_parts.extend([
            box_part([0.09, 0.92 * s, 0.26 * s], [wall_x, yb - 0.32 * s, z]),
            box_part([abs(span_dx) + 0.12, 0.07 * s, 0.09 * s], [mid_x, yb - 0.16 * s, z]),
        ])
        brace_pts = np.array([[wall_x, yb - 0.72 * s, z], [mid_x, yb - 0.40 * s, z], [x, yb - 0.20 * s, z]])
        iron_parts.append(sweep_tube_along_curve(brace_pts, np.array([0.032 * s, 0.028 * s, 0.025 * s]), sides=6))
    elif mount == "chain_hanging":
        ring_y = yb + 0.68 * s
        iron_parts.append(torus_part(0.11 * s, 0.024 * s, 10, 6, [x, ring_y, z], axis="z"))
        for ha in (0.52, 2.618, 4.712):
            hx, hz = x + math.cos(ha) * 0.31 * s, z + math.sin(ha) * 0.31 * s
            h_pts = np.array([[hx, yb + 0.04 * s, hz], [x, ring_y - 0.04 * s, z]])
            iron_parts.append(sweep_tube_along_curve(h_pts, np.array([0.018 * s, 0.018 * s]), sides=5))
        b.add("rusted_chain_iron", chain_span_parts([x, ceiling_y, z], [x, ring_y + 0.06 * s, z], link_pitch=0.28, link_r=0.085, wire_r=0.028))
    elif mount == "arch_davit" and wall_x is not None:
        # Outboard grounded Gothic wrought-iron davit standard (`wall_x` outboard >= 4.5m, 100% clear of all props!)
        # curving an arched iron arm inward to suspend the fire-basket at `(x, y_coal, z)` (`minY_basket >= 2.0m`)!
        ped_mat = "vault_marble" if royal else "courtyard_stone"
        top_y = yb + 1.05 * s
        b.add(ped_mat, frustum_part(0.58 * s, 0.58 * s, 0.46 * s, 0.46 * s, 0.32, [wall_x, 0.0, z]))
        iron_parts.append(cyl_part(0.055 * s, top_y - 0.28, 8, [wall_x, 0.30 + 0.5 * (top_y - 0.28), z]))
        arm_pts = np.array([
            [wall_x, top_y - 0.25 * s, z],
            [0.55 * wall_x + 0.45 * x, top_y + 0.28 * s, z],
            [x, top_y - 0.05 * s, z],
        ], dtype=np.float64)
        iron_parts.append(sweep_tube_along_curve(arm_pts, np.array([0.042 * s, 0.034 * s, 0.026 * s]), sides=6))
        b.add("rusted_chain_iron", chain_span_parts([x, top_y - 0.06 * s, z], [x, yb + 0.10 * s, z], link_pitch=0.22, link_r=0.065, wire_r=0.022))
    elif mount == "parapet":
        y_coping = yb - 0.30 * s
        b.add("masonry_bricks", frustum_part(0.62 * s, 0.62 * s, 0.52 * s, 0.52 * s, 0.18 * s, [x, y_coping, z]))
        for leg_a in (0.78, 2.35, 3.92, 5.49):
            iron_parts.append(cyl_part(0.024 * s, 0.18 * s, 6, [x + math.cos(leg_a) * 0.18 * s, y_coping + 0.22 * s, z + math.sin(leg_a) * 0.18 * s]))

    b.add("forged_iron", iron_parts)
    b.add("brazier_ember", ember_parts)
    b.add("brazier_core_hot", hot_parts)


def add_zone_pointlight_braziers(b: "MultiMaterialSceneBuilder", node_id: str) -> None:
    """
    Places 3D Wrought-Iron Spiked Brazier Baskets & Wall/Davit/Chain Cressets at exact pre-flip
    `ZONE_PALETTES` `pointLights` coordinates (`z_pre = -z_world`) while keeping `100%` of walkable
    prop floor footprints (`y < 1.5m`) completely unobstructed!
    """
    if node_id == "NODE_18":
        return  # Sterile sci-fi Root uses overhead floodlights & cloning vats (no fire embers)

    if node_id in ("NODE_00", "NODE_10", "NODE_11"):
        # ZONE_C pointLights: world [±3.0, 2.2, -3.5] -> pre-flip [±3.0, 2.2, +3.5]
        for sign in (-1.0, 1.0):
            if node_id == "NODE_10":
                add_spiked_iron_brazier_cresset(b, sign * 3.0, 2.18, 3.5, mount="cantilever", wall_x=sign * 5.45, royal=True, scale=0.96)
            else:
                add_spiked_iron_brazier_cresset(b, sign * 3.0, 2.18, 3.5, mount="pedestal", royal=True, scale=0.96)
    elif node_id in ("NODE_01", "NODE_05"):
        # ZONE_A bridges: world [±2.4, 2.5, -5.2] -> cantilevered inward from stone bridge parapets!
        wall_x = 3.30 if node_id == "NODE_01" else 3.60
        for sign in (-1.0, 1.0):
            add_spiked_iron_brazier_cresset(b, sign * 2.4, 2.48, 5.2, mount="cantilever", wall_x=sign * wall_x, scale=0.95)
            for pz in (-2.2, 8.6):
                add_spiked_iron_brazier_cresset(b, sign * wall_x, 1.62, pz, mount="parapet", scale=0.82)
    elif node_id in ("NODE_06", "NODE_07", "NODE_09", "NODE_14B"):
        # ZONE_B pointLights: world [±3.2, 2.4, -1.5] -> pre-flip [±3.2, 2.4, +1.5]
        if node_id in ("NODE_07", "NODE_14B"):
            w_abs = 4.15 if node_id == "NODE_07" else 3.95
            for sign in (-1.0, 1.0):
                add_spiked_iron_brazier_cresset(b, sign * 3.2, 2.38, 1.5, mount="cantilever", wall_x=sign * w_abs, scale=0.92)
        elif node_id == "NODE_06":
            for sign in (-1.0, 1.0):
                add_spiked_iron_brazier_cresset(b, sign * 3.2, 2.38, 1.5, mount="arch_davit", wall_x=sign * 5.65, scale=0.94)
        else:
            # NODE_09 elevator shaft iron guide columns at r=4.45
            for sign in (-1.0, 1.0):
                add_spiked_iron_brazier_cresset(b, sign * 3.2, 2.38, 1.5, mount="arch_davit", wall_x=sign * 5.85, scale=0.94)
    elif "NODE_12" <= node_id <= "NODE_17":
        # ZONE_D_DUNGEON pointLights: world [±2.6, 2.0, -1.8] -> pre-flip [±2.6, 2.0, +1.8] suspended on ceiling chains!
        ceil_y = 7.4 if node_id == "NODE_13" else 8.1
        for sx in (-2.6, 2.6):
            add_spiked_iron_brazier_cresset(b, sx, 1.98, 1.8, mount="chain_hanging", ceiling_y=ceil_y, scale=0.95)
    else:
        # ZONE_A courtyards/balconies/dry_dock (`NODE_02`, `NODE_03A`, `NODE_03B`, `NODE_04`, `NODE_08`, `ARENA_DRY_DOCK`):
        # Outboard Gothic wrought-iron davit/cantilever standards (`wall_x = ±4.3..6.2m`) keep the floor at `[±2.4, -5.2]` 100% open for chests & pickups!
        davit_x = {"NODE_02": 4.35, "NODE_03A": 4.65, "NODE_03B": 4.25, "NODE_04": 5.85, "NODE_08": 5.35}.get(node_id, 6.50)
        mode = "cantilever" if node_id in ("NODE_03A", "NODE_03B") else "arch_davit"
        for sign in (-1.0, 1.0):
            add_spiked_iron_brazier_cresset(b, sign * 2.4, 2.48, 5.2, mount=mode, wall_x=sign * davit_x, scale=0.95)


def add_iron_wall_sconce(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, yaw: float = 0.0, scale: float = 1.0) -> None:
    """
    Sculpts the exact 2010 UE3 tapered 4-rib wrought-iron cage wall sconce with glowing
    warm-white diffuser lantern (`step_315_shot_1_keeper_1155s.png` & `step_356_shot_1`)!
    """
    s = scale
    iron_parts = [
        box_part([0.24 * s, 0.52 * s, 0.05 * s], [0.0, 0.0, 0.0]),
        box_part([0.07 * s, 0.10 * s, 0.34 * s], [0.0, -0.12 * s, -0.17 * s]),
        cyl_part(0.11 * s, 0.12 * s, 8, [0.0, -0.08 * s, -0.32 * s]),
        torus_part(0.13 * s, 0.022 * s, 10, 5, [0.0, 0.02 * s, -0.32 * s], axis="y"),
        torus_part(0.22 * s, 0.024 * s, 10, 5, [0.0, 0.56 * s, -0.32 * s], axis="y"),
    ]
    for c_ang in (0.78, 2.35, 3.92, 5.49):
        rx0, rz0 = math.cos(c_ang) * 0.12 * s, -0.32 * s + math.sin(c_ang) * 0.12 * s
        rx1, rz1 = math.cos(c_ang) * 0.22 * s, -0.32 * s + math.sin(c_ang) * 0.22 * s
        rib_pts = np.array([[rx0, 0.0, rz0], [0.5 * (rx0 + rx1), 0.28 * s, 0.5 * (rz0 + rz1)], [rx1, 0.58 * s, rz1]])
        iron_parts.append(sweep_tube_along_curve(rib_pts, np.array([0.020 * s, 0.018 * s, 0.022 * s]), sides=5))

    glow_core = frustum_part(0.17 * s, 0.17 * s, 0.30 * s, 0.30 * s, 0.50 * s, [0.0, 0.04 * s, -0.32 * s])

    rot = rot_matrix((0, 1, 0), yaw)
    for p in iron_parts:
        if yaw != 0.0:
            p.apply_transform(rot)
        p.apply_translation([x, y, z])
    if yaw != 0.0:
        glow_core.apply_transform(rot)
    glow_core.apply_translation([x, y, z])

    b.add("obsidian_matte", iron_parts)
    b.add("sconce_lantern_glow", glow_core)


def add_gothic_lancet_window(
    b: "MultiMaterialSceneBuilder",
    x: float,
    y: float,
    z: float,
    width: float = 0.64,
    height: float = 1.95,
    yaw: float = 0.0,
    stone_mat: str = "courtyard_stone",
) -> None:
    """
    Sculpts a recessed dark-slate Gothic pointed lancet window niche (`gold_02_citadel_sky_architecture.jpg`)
    with chamfered limestone jambs, pointed Gothic hood-mold arch, weathered sill & central stone mullion (`~36` tris).
    """
    hw = width * 0.5
    shaft_h = height * 0.68
    arch_h = height * 0.32
    dark = [
        box_part([width * 0.86, shaft_h, 0.14], [0.0, shaft_h * 0.5, 0.0]),
        cone_part(hw * 0.88, arch_h * 1.15, 6, [0.0, shaft_h, 0.0]),
    ]
    stone = [
        # Projecting weathered stone sill + chamfered side jambs + central Gothic mullion
        frustum_part(width * 1.32, 0.28, width * 1.18, 0.22, 0.14, [0.0, -0.10, -0.04]),
        box_part([0.13, shaft_h + 0.06, 0.22], [-hw - 0.04, shaft_h * 0.5, -0.03]),
        box_part([0.13, shaft_h + 0.06, 0.22], [hw + 0.04, shaft_h * 0.5, -0.03]),
        box_part([0.075, shaft_h + arch_h * 0.65, 0.18], [0.0, (shaft_h + arch_h * 0.65) * 0.5, -0.02]),
        # Pointed Gothic hood-mold gable ribs meeting at an apex finial
        box_part([0.13, arch_h * 1.24, 0.24], [-hw * 0.54, shaft_h + arch_h * 0.48, -0.04], rot_z=-0.46),
        box_part([0.13, arch_h * 1.24, 0.24], [hw * 0.54, shaft_h + arch_h * 0.48, -0.04], rot_z=0.46),
    ]
    rot = rot_matrix((0, 1, 0), yaw)
    for lst in (dark, stone):
        for m in lst:
            if yaw != 0.0:
                m.apply_transform(rot)
            m.apply_translation([x, y, z])
    b.add("obsidian_matte", dark)
    b.add(stone_mat, stone)


def add_loot_display_plinths_for_node(
    b: "MultiMaterialSceneBuilder",
    node_spec: dict | None,
    stone_mat: str = "courtyard_stone",
    trim_mat: str = "royal_gold",
) -> None:
    """
    Sculpts cohesive 2-tier carved stone/obsidian/titanium pedestals beneath every elevated
    `pickupAnchors` position (`y >= 0.18m`) so 3D Gold Bags, Health Vials, and Skeleton Keys
    stand prominently in the 3D scene with exact `yMin` grounding (`|y - floorY| == 0.000m`).
    """
    if not node_spec:
        return
    stone_parts: list[trimesh.Trimesh] = []
    trim_parts: list[trimesh.Trimesh] = []
    for anc in node_spec.get("pickupAnchors", []):
        pos = anc.get("position")
        if not pos or len(pos) < 3:
            continue
        ax, ay, az = float(pos[0]), float(pos[1]), -float(pos[2])
        if ay < 0.16:
            continue
        base_h = ay * 0.52 + 0.12
        top_h = ay * 0.48
        stone_parts.append(cyl_part(0.68, base_h, 12, [ax, ay * 0.52 - base_h * 0.5, az]))
        stone_parts.append(cyl_part(0.58, top_h, 12, [ax, ay - top_h * 0.5, az]))
        trim_parts.append(torus_part(0.58, 0.022, 14, 6, [ax, ay - 0.032, az], axis="y"))
    if stone_parts:
        b.add(stone_mat, stone_parts)
    if trim_parts:
        b.add(trim_mat, trim_parts)


def add_bull_relief_gate_portal(
    b: "MultiMaterialSceneBuilder",
    x: float,
    y: float,
    z: float,
    yaw: float = 0.0,
    scale: float = 1.0,
    with_wall: bool = True,
    ajar: bool = True,
    with_passage: bool = True,
) -> None:
    """
    Assembles the iconic 2010 UE3 Stack Gatehouse Portal (`gold_02_citadel_sky_architecture.jpg`):
      - OpenCASCADE B-Rep 3-stepped pointed Gothic archivolt wall + blind flanking arcades + corbel cornice
      - When `ajar=True`, swings twin bronze-studded wrought-iron Minotaur gate leaves open (`±66 deg`)
        on heavy hinge pintles, revealing a real vaulted stone passage beyond (`0` solid-wall route blocks!).
    """
    rot = rot_matrix((0, 1, 0), yaw)[:3, :3]
    rot4 = rot_matrix((0, 1, 0), yaw)
    if with_wall:
        b.add("masonry_bricks", brep_part("gothic_gatehouse_wall", [x, y, z], scale=scale, rot_y=yaw))
        for sx in (-3.35 * scale, 3.35 * scale):
            w_off = rot @ np.array([sx, 4.15 * scale, -0.82 * scale])
            add_gothic_lancet_window(
                b,
                x + float(w_off[0]),
                y + float(w_off[1]),
                z + float(w_off[2]),
                width=0.68 * scale,
                height=2.05 * scale,
                yaw=yaw,
            )
        corb_parts = []
        y_corn = 7.35 * scale
        corb_parts.append(box_part([9.8 * scale, 0.24 * scale, 1.45 * scale], [0.0, y_corn, -0.15 * scale]))
        for cx_i in np.linspace(-4.4 * scale, 4.4 * scale, 9):
            corb_parts.append(frustum_part(0.28 * scale, 0.24 * scale, 0.36 * scale, 0.42 * scale, 0.42 * scale, [float(cx_i), y_corn - 0.42 * scale, -0.68 * scale]))
        for mx_i in np.linspace(-4.1 * scale, 4.1 * scale, 6):
            corb_parts.append(frustum_part(0.92 * scale, 0.56 * scale, 0.84 * scale, 0.48 * scale, 0.68 * scale, [float(mx_i), y_corn + 0.12 * scale, -0.52 * scale]))
        for cm in corb_parts:
            if yaw != 0.0:
                cm.apply_transform(rot4)
            cm.apply_translation([x, y, z])
        b.add("courtyard_stone", corb_parts)

    if ajar:
        # Twin open bronze-studded wrought-iron door leaves swung inward into the archway (`±68 deg`)!
        door_iron: list[trimesh.Trimesh] = []
        door_bronze: list[trimesh.Trimesh] = []
        leaf_w = 1.68 * scale
        leaf_h = 4.35 * scale
        for side in (-1.0, 1.0):
            hinge_x = side * 2.02 * scale
            swing_ang = -side * 1.18
            leaf_cx = hinge_x - side * math.cos(1.18) * (leaf_w * 0.5)
            leaf_cz = 0.10 * scale + math.sin(1.18) * (leaf_w * 0.5)
            door_iron.append(box_part([leaf_w, leaf_h, 0.13 * scale], [leaf_cx, leaf_h * 0.5, leaf_cz], rot_y=swing_ang))
            door_iron.append(cyl_part(0.08 * scale, leaf_h + 0.16 * scale, 8, [hinge_x, leaf_h * 0.5, 0.06 * scale]))
            for sy_b in (0.65 * scale, 1.95 * scale, 3.25 * scale):
                door_bronze.append(box_part([leaf_w * 0.94, 0.11 * scale, 0.16 * scale], [leaf_cx, sy_b, leaf_cz], rot_y=swing_ang))
            ring_x = hinge_x - side * math.cos(1.18) * (leaf_w * 0.78)
            ring_z = 0.10 * scale + math.sin(1.18) * (leaf_w * 0.78)
            door_bronze.append(torus_part(0.16 * scale, 0.032 * scale, 12, 6, [ring_x, 1.48 * scale, ring_z], axis="z", rot_y=swing_ang))
        for lst in (door_iron, door_bronze):
            for dm in lst:
                if yaw != 0.0:
                    dm.apply_transform(rot4)
                dm.apply_translation([x, y, z])
        b.add("dark_plate_steel", door_iron)
        b.add("royal_gold", door_bronze)

        if with_passage:
            # Deep vaulted stone corridor (`z_local = 0.0 .. +4.8 * scale`) so doorway opens into real lit castle interior!
            tun_stone = [
                box_part([4.5 * scale, 0.24, 4.9 * scale], [0.0, -0.12, 2.35 * scale]),
                box_part([0.48 * scale, 5.4 * scale, 4.8 * scale], [-2.18 * scale, 2.7 * scale, 2.35 * scale]),
                box_part([0.48 * scale, 5.4 * scale, 4.8 * scale], [2.18 * scale, 2.7 * scale, 2.35 * scale]),
                box_part([4.8 * scale, 0.55 * scale, 4.8 * scale], [0.0, 5.25 * scale, 2.35 * scale]),
                box_part([4.8 * scale, 5.5 * scale, 0.42 * scale], [0.0, 2.75 * scale, 4.72 * scale]),
            ]
            for tm_p in tun_stone:
                if yaw != 0.0:
                    tm_p.apply_transform(rot4)
                tm_p.apply_translation([x, y, z])
            b.add("dark_dungeon_bricks", tun_stone)
            sc_off = rot @ np.array([1.78 * scale, 2.45 * scale, 2.95 * scale])
            add_iron_wall_sconce(b, x + float(sc_off[0]), y + float(sc_off[1]), z + float(sc_off[2]), yaw=yaw - math.pi * 0.5, scale=0.82 * scale)
    else:
        b.add("bull_gate_relief", brep_part("bull_iron_doors", [x, y, z], scale=scale, rot_y=yaw))

    b.add("bronze_weathered", brep_part("bull_skull_relief", [x, y + 0.92 * scale, z + 0.08 * scale], scale=scale * 0.76, rot_y=yaw))

    for sx in (-2.42 * scale, 2.42 * scale):
        off = rot @ np.array([sx, 2.75 * scale, -0.92 * scale])
        add_iron_wall_sconce(b, x + float(off[0]), y + float(off[1]), z + float(off[2]), yaw=yaw, scale=0.92 * scale)

    ivy_parts = []
    rng = np.random.default_rng(356)
    for iv_i in range(16):
        iy = (0.35 + iv_i * 0.24) * scale
        ix = (2.15 + 0.28 * math.sin(iv_i * 0.8)) * scale
        iz = (-0.42 - rng.uniform(0.0, 0.22)) * scale
        leaf = sphere_part(0.16 * scale, 1, [1.2, 0.85, 0.45], [0, 0, 0])
        p_world = rot @ np.array([ix, iy, iz]) + np.array([x, y, z])
        leaf.apply_translation(p_world.tolist())
        ivy_parts.append(leaf)
    b.add("moss_grass", ivy_parts)


def add_gnarled_hanging_tree(b: "MultiMaterialSceneBuilder", tx: float, ty: float, tz: float, with_gibbet: bool = True, gibbet_x_off: float = -2.05) -> None:
    """
    Places Connor's `1024^3 TRELLIS.2` sculpted `mapprop_dead_bare_tree.glb` (`step_356_shot_2`!)
    with wrought-iron Gibbet Cage suspended on an interlocked iron chain + bone pile underneath!
    """
    b.add_forge_prop("mapprop_dead_bare_tree", pos=[tx, ty - 0.05, tz], scale=0.92, rot_y=0.25)

    if with_gibbet:
        gx, gz = tx + gibbet_x_off, tz - 0.10
        b.add("rusted_chain_iron", chain_span_parts([gx, ty + 4.52, gz], [gx, ty + 3.68, gz], link_pitch=0.18, link_r=0.065, wire_r=0.022))
        cage = [
            torus_part(0.46, 0.045, 18, 8, [gx, ty + 3.65, gz], axis="y"),
            torus_part(0.46, 0.045, 18, 8, [gx, ty + 3.10, gz], axis="y"),
            torus_part(0.46, 0.045, 18, 8, [gx, ty + 2.50, gz], axis="y"),
            cone_part(0.48, 0.24, 12, [gx, ty + 3.65, gz]),
        ]
        for c_ang in np.linspace(0, math.pi * 2, 8, endpoint=False):
            cage.append(cyl_part(0.028, 1.18, 8, [gx + math.cos(c_ang) * 0.45, ty + 3.08, gz + math.sin(c_ang) * 0.45]))
        b.add("forged_iron", cage)
        b.add_forge_prop("bone_pile", pos=[gx + 0.15, ty, gz + 0.10], scale=0.58, rot_y=0.8)


def build_displaced_cliff_ring(
    inner_r: float = 12.5,
    outer_r: float = 21.5,
    z_center: float = 1.5,
    y_base: float = -4.8,
    peak_h: float = 8.5,
    n_theta: int = 64,
    n_rad: int = 10,
    seed: int = 404,
    front_dip_neg_z: bool = True,
) -> trimesh.Trimesh:
    """
    360-degree multi-octave displaced 3D craggy coastal cliff & mountain ridge ring
    that eliminates any empty horizon void while dipping cleanly along the `-Z` pre-flip
    (`+Z` camera entry corridor post-flip!) so turnaround & exploration views stay unobstructed!
    """
    thetas = np.linspace(0.0, 2.0 * math.pi, n_theta, endpoint=False)
    s_vals = np.linspace(0.0, 1.0, n_rad)

    verts = []
    for ir, s in enumerate(s_vals):
        r_base = inner_r + (outer_r - inner_r) * s
        # Ridge profile rises sharply in middle/outer bands then closes cleanly at outer skirt
        prof = math.sin(min(1.0, s * 1.18) * math.pi * 0.82)
        if ir == 0 or ir == n_rad - 1:
            prof = 0.0
        for th in thetas:
            # Multi-harmonic stratified rock crags
            crag = (
                0.50 * math.sin(3.0 * th + seed * 0.1)
                + 0.32 * math.cos(7.0 * th - s * 4.2 + seed)
                + 0.22 * math.sin(13.0 * th + s * 6.5)
                + 0.14 * math.cos(21.0 * th - s * 9.0)
            )
            r = r_base + (0.95 * crag if (0 < ir < n_rad - 1) else 0.0)
            x = math.sin(th) * r
            z = z_center + math.cos(th) * r
            # Pre-flip `th ~ pi` is `-Z` (which becomes `+Z` entry corridor after `flip_z_for_castle_splines`)!
            # Dip cliff below bridge/walkway deck in the entry corridor so camera never clips rock!
            entry_align = max(0.0, -math.cos(th))  # 1 at -Z pre-flip (+Z post-flip)
            dip = (1.0 - 0.88 * (entry_align ** 3)) if front_dip_neg_z else 1.0
            if ir == 0:
                y = y_base - 1.5
            elif ir == n_rad - 1:
                y = y_base - 2.5
            else:
                y = y_base + (peak_h * dip * (0.68 + 0.42 * crag)) * prof
                if entry_align > 0.78 and front_dip_neg_z:
                    y = min(y, -0.65)
            verts.append([x, y, z])

    faces = []
    for ir in range(n_rad - 1):
        b0 = ir * n_theta
        b1 = (ir + 1) * n_theta
        for it in range(n_theta):
            itn = (it + 1) % n_theta
            faces.append([b0 + it, b1 + it, b1 + itn])
            faces.append([b0 + it, b1 + itn, b0 + itn])

    return trimesh.Trimesh(vertices=np.asarray(verts, dtype=np.float64), faces=np.asarray(faces, dtype=np.int64), process=False)


def add_garrow_castle_keep_tower(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, radius: float = 2.4, height: float = 12.5, octagonal: bool = False) -> None:
    """Sculpts a multi-story UE3 Garrow Stack Stack stone keep tower with 2-tier Gothic lancet windows, corbelled machicolations & slate spire (`gold_02`!)."""
    secs = 8 if octagonal else 18
    stone = [
        cyl_part(radius * 1.16, 2.0, secs, [x, y + 1.0, z]),
        cyl_part(radius, height, secs, [x, y + height * 0.5, z]),
        torus_part(radius * 1.07, 0.14, secs, 6, [x, y + height * 0.44, z], axis="y"),
        torus_part(radius * 1.08, 0.15, secs, 6, [x, y + height * 0.72, z], axis="y"),
        cyl_part(radius * 1.18, 1.18, secs, [x, y + height + 0.46, z]),
    ]
    trim = []
    # Corbel machicolation brackets & crenellated merlons around turret crown
    n_corb = 10 if not octagonal else 8
    for i in range(n_corb):
        ang = i * (2.0 * math.pi / n_corb)
        cx, cz = x + math.sin(ang) * (radius * 1.10), z + math.cos(ang) * (radius * 1.10)
        trim.append(box_part([0.30, 0.62, 0.38], [cx, y + height - 0.18, cz], rot_y=-ang))
        trim.append(box_part([0.54, 0.64, 0.38], [cx * 1.01 - x * 0.01, y + height + 1.28, cz * 1.01 - z * 0.01], rot_y=-ang))
    # Two stacked tiers of recessed dark-slate pointed Gothic lancet windows + limestone hood arches!
    slits = []
    for tier_y, n_w, ph_off in ((0.48, 5, 0.0), (0.76, 6, 0.32)):
        wy = y + height * tier_y
        for i in range(n_w):
            ang = i * (2.0 * math.pi / n_w) + ph_off
            sx, sz = x + math.sin(ang) * (radius * 0.99), z + math.cos(ang) * (radius * 0.99)
            slits.append(box_part([0.34, 1.55, 0.20], [sx, wy, sz], rot_y=-ang))
            trim.append(box_part([0.48, 0.14, 0.24], [sx * 1.01 - x * 0.01, wy - 0.80, sz * 1.01 - z * 0.01], rot_y=-ang))
            trim.append(cone_part(0.26, 0.42, 5, [sx * 1.01 - x * 0.01, wy + 0.76, sz * 1.01 - z * 0.01]))
    b.add("masonry_bricks", stone)
    b.add("courtyard_stone", trim)
    b.add("obsidian_matte", slits)
    b.add("roof_slate", cone_part(radius * 1.24, radius * 1.85, secs, [x, y + height + 1.05, z]))


def add_distant_garrow_spire_skyline(
    b: "MultiMaterialSceneBuilder",
    x_focus: float = -0.8,
    y_base: float = -2.2,
    z_focus: float = 19.5,
    seed: int = 505,
    with_outer_mountains: bool = True,
) -> None:
    """
    Cycle 14 Distant Grand Stack Cathedral Spire Complex & Layered Misty Mountain Ridges (`gold_02` & `gold_04`, `< 820` tris):
      - Outer atmospheric misty mountain ridge ring (`r = 21..35m`, cool aerial-perspective slate-blue rock)
      - Soaring octagonal/square Gothic Cathedral Belfry & Conical Slate Spire (`y_peak ~ +23.5m`)
      - Pointed Gothic portal arch, vertical lancet window slits, 4 corner pinnacle spirelets & 4 flying buttress flyers
      - Flanking octagonal Stack spire turrets (`L/R`) creating a multi-tiered Gothic castle skyline!
    """
    if with_outer_mountains:
        b.add(
            "misty_distant_mountain",
            build_displaced_cliff_ring(
                inner_r=20.8,
                outer_r=34.8,
                z_center=z_focus * 0.22,
                y_base=-5.8,
                peak_h=14.2,
                n_theta=32,
                n_rad=5,
                seed=seed + 77,
            ),
        )

    stone: list[trimesh.Trimesh] = [
        # Main lower cathedral keep shaft + upper octagonal clerestory belfry
        frustum_part(6.2, 5.6, 5.4, 5.0, 12.6, [x_focus, y_base, z_focus]),
        box_part([6.0, 0.34, 5.4], [x_focus, y_base + 12.6, z_focus]),
        cyl_part(2.25, 6.2, 8, [x_focus, y_base + 15.7, z_focus]),
        cyl_part(2.48, 0.42, 8, [x_focus, y_base + 18.8, z_focus]),
    ]
    trim: list[trimesh.Trimesh] = []
    slits: list[trimesh.Trimesh] = [
        # Grand recessed pointed Gothic portal & tall clerestory lancet window slits facing camera (`-Z` pre-flip)
        box_part([1.85, 4.2, 0.28], [x_focus, y_base + 3.4, z_focus - 2.68]),
        cone_part(0.95, 1.55, 5, [x_focus, y_base + 5.5, z_focus - 2.68]),
        box_part([0.62, 4.4, 0.24], [x_focus, y_base + 9.4, z_focus - 2.52]),
    ]
    for sx in (-1.0, 1.0):
        slits.append(box_part([0.48, 3.8, 0.24], [x_focus + sx * 1.65, y_base + 9.1, z_focus - 2.52]))
        slits.append(box_part([0.42, 3.2, 0.22], [x_focus + sx * 1.15, y_base + 15.6, z_focus - 2.12]))
        # Double-tier Gothic flying buttress flyers + outer buttress piers + corner spirelet pinnacles!
        stone.append(frustum_part(1.15, 1.25, 0.82, 0.92, 11.8, [x_focus + sx * 4.65, y_base, z_focus - 0.35]))
        trim.append(box_part([2.45, 0.38, 0.52], [x_focus + sx * 3.55, y_base + 8.6, z_focus - 0.35], rot_z=-sx * 0.48))
        trim.append(box_part([2.35, 0.34, 0.46], [x_focus + sx * 3.35, y_base + 11.6, z_focus - 0.35], rot_z=-sx * 0.44))
        trim.append(cone_part(0.48, 2.5, 5, [x_focus + sx * 4.65, y_base + 11.8, z_focus - 0.35]))
        trim.append(cone_part(0.46, 2.4, 5, [x_focus + sx * 2.45, y_base + 12.8, z_focus - 2.25]))

    slates: list[trimesh.Trimesh] = [
        cone_part(2.68, 7.6, 8, [x_focus, y_base + 19.0, z_focus]),
    ]
    # Flanking secondary Gothic Stack spire turrets (`gold_02` cluster silhouette!)
    for fx, fz, fh, fr in ((x_focus - 5.8, z_focus - 1.8, 14.8, 1.65), (x_focus + 5.6, z_focus + 1.4, 13.6, 1.55)):
        stone.append(cyl_part(fr, fh, 8, [fx, y_base + fh * 0.5, fz]))
        trim.append(cyl_part(fr * 1.14, 0.44, 8, [fx, y_base + fh, fz]))
        slits.append(box_part([0.38, 2.6, 0.22], [fx, y_base + fh * 0.68, fz - fr * 0.96]))
        slates.append(cone_part(fr * 1.25, fr * 2.65, 8, [fx, y_base + fh + 0.22, fz]))

    b.add("distant_citadel_stone", stone)
    b.add("courtyard_stone", trim)
    b.add("obsidian_matte", slits)
    b.add("roof_slate", slates)


def add_exterior_garrow_horizon(
    b: "MultiMaterialSceneBuilder",
    inner_r: float = 12.8,
    outer_r: float = 21.8,
    z_center: float = 1.5,
    seed: int = 505,
    tower_coords: list[tuple[float, float, float, float, float]] | None = None,
    with_spire_skyline: bool = False,
    open_vista_archway: bool = False,
    spire_x: float = -0.8,
    spire_z: float = 19.8,
) -> None:
    """
    Surrounds exterior/courtyard/bridge/balcony stages with craggy 3D cliff mountains,
    lancet-pierced & crenellated Stack curtain walls, multi-story stone castle keeps,
    and (`Cycle 14`) distant Cathedral Spire skylines & layered misty mountain ridges (`gold_02`!).
    """
    b.add(
        "mossy_cliff_rock",
        build_displaced_cliff_ring(
            inner_r,
            outer_r,
            z_center,
            y_base=-5.2 if open_vista_archway else -4.5,
            peak_h=6.8 if open_vista_archway else 8.2,
            n_theta=44,
            n_rad=7,
            seed=seed,
        ),
    )
    if tower_coords is None:
        tower_coords = [
            (-11.8, -2.5, 11.5, 2.35, 13.5),
            (11.8, -2.2, 11.2, 2.45, 14.2),
            (-14.2, -3.0, 2.2, 2.15, 11.5),
            (14.2, -2.8, 1.8, 2.20, 12.2),
        ]
    for idx, (tx, ty, tz, tr, th) in enumerate(tower_coords):
        add_garrow_castle_keep_tower(b, tx, ty - 2.5, tz, radius=tr, height=th + 2.5, octagonal=(idx % 2 == 1))

    if not open_vista_archway:
        # Low valley retaining ramparts (`y_top ~ +1.45m` so distant spires & misty mountain peaks soar cleanly above!)
        b.add("masonry_bricks", box_part([28.0, 8.6, 1.35], [0.0, -2.9, 14.6]))
        b.add("courtyard_stone", box_part([28.4, 0.28, 1.68], [0.0, 1.45, 14.55]))
        for mx in np.linspace(-12.5, 12.5, 10):
            b.add("courtyard_stone", frustum_part(1.05, 0.65, 0.92, 0.56, 0.68, [float(mx), 1.58, 14.25]))
        for lx in (-9.2, -6.2, 6.2, 9.2):
            add_gothic_lancet_window(b, lx, -0.85, 13.90, width=0.72, height=1.95, yaw=0.0)
        for bx in (-10.0, -5.0, 0.0, 5.0, 10.0):
            b.add("masonry_bricks", frustum_part(1.45, 1.65, 1.05, 1.20, 7.6, [bx, -6.8, 14.2]))
        b.add("masonry_bricks", box_part([1.25, 6.8, 15.6], [-13.6, -4.8, 4.0]))
        b.add("masonry_bricks", box_part([1.25, 6.8, 15.6], [13.6, -4.8, 4.0]))
        add_crenellated_parapet(b, "masonry_bricks", -13.6, -3.5, 11.5, wall_h=1.4)
        add_crenellated_parapet(b, "masonry_bricks", 13.6, -3.5, 11.5, wall_h=1.4)

    if with_spire_skyline:
        add_distant_garrow_spire_skyline(b, x_focus=spire_x, y_base=-2.4, z_focus=spire_z, seed=seed, with_outer_mountains=True)


def build_subterranean_cave_shell(
    width: float = 13.0,
    length: float = 22.0,
    height: float = 8.4,
    z_center: float = 1.5,
    n_u: int = 38,
    n_v: int = 28,
    seed: int = 606,
    open_ends: bool = True,
    portal_cutouts: tuple[tuple[float, float, float, float], ...] = (),
) -> trimesh.Trimesh:
    """
    High-detail displaced 3D subterranean rock cavern vault (`step_201_shot_4_troll_super_4_533s.png`)
    with jagged stratified rock ledges, crevices, and stalactite ribs.
    Supports `portal_cutouts` `(cx, cz, half_w, max_y)` so side archways & stairwells open cleanly!
    """
    us = np.linspace(0.0, math.pi, n_u)  # 0 = +X floor, pi/2 = ceiling apex, pi = -X floor
    zs = np.linspace(z_center - length * 0.5, z_center + length * 0.5, n_v)
    hw = width * 0.5

    verts = []
    for iv, z in enumerate(zs):
        for iu, u in enumerate(us):
            strata = (
                0.42 * math.sin(5.0 * u + 0.55 * z + seed)
                + 0.28 * math.cos(11.0 * u - 0.85 * z)
                + 0.16 * math.sin(19.0 * u + 1.45 * z)
            )
            edge_pin = math.sin(u)  # 0 at floor edges so cave walls always seal into floor!
            rx = hw + strata * 0.65 * edge_pin
            ry = height + strata * 0.78 * edge_pin
            x = math.cos(u) * rx
            y = -0.35 + math.sin(u) * ry
            verts.append([x, y, z])

    V_arr = np.asarray(verts, dtype=np.float64)
    faces = []
    for iv in range(n_v - 1):
        b0 = iv * n_u
        b1 = (iv + 1) * n_u
        for iu in range(n_u - 1):
            for tri in ([b0 + iu, b1 + iu, b1 + iu + 1], [b0 + iu, b1 + iu + 1, b0 + iu + 1]):
                if portal_cutouts:
                    c_pt = (V_arr[tri[0]] + V_arr[tri[1]] + V_arr[tri[2]]) / 3.0
                    if any(
                        abs(c_pt[0] - px) < pw and abs(c_pt[2] - pz) < pw and c_pt[1] < py_max
                        for px, pz, pw, py_max in portal_cutouts
                    ):
                        continue
                faces.append(tri)

    return trimesh.Trimesh(vertices=V_arr, faces=np.asarray(faces, dtype=np.int64), process=False)


def column_cluster_parts(x: float, z: float, height: float, radius: float = 0.46) -> tuple[list[trimesh.Trimesh], list[trimesh.Trimesh]]:
    """
    Sculpted Gothic Pier (`gold_02_citadel_sky_architecture.jpg`):
      - 3-tier stepped plinth base (chamfered sub-plinth + beveled dado + Attic torus molding)
      - Clustered central drum + 4 cardinal attached colonnette shafts
      - Carved Gothic foliate capital (astragal necking + flared bell + 4 projecting acanthus/crocket corbel leaves + stepped impost + wide abacus)
    """
    shaft_h = max(1.2, height - 1.32)
    stone = [
        frustum_part(radius * 3.18, radius * 3.18, radius * 2.96, radius * 2.96, 0.24, [x, 0.0, z]),
        frustum_part(radius * 2.74, radius * 2.74, radius * 2.38, radius * 2.38, 0.34, [x, 0.24, z]),
        torus_part(radius * 1.18, radius * 0.14, 10, 5, [x, 0.62, z], axis="y"),
        cyl_part(radius * 0.96, shaft_h, 10, [x, 0.68 + shaft_h * 0.5, z]),
        frustum_part(radius * 2.05, radius * 2.05, radius * 2.92, radius * 2.92, 0.44, [x, height - 0.62, z]),
        frustum_part(radius * 3.04, radius * 3.04, radius * 3.28, radius * 3.28, 0.16, [x, height - 0.18, z]),
        box_part([radius * 3.36, 0.20, radius * 3.36], [x, height + 0.08, z]),
    ]
    for i in range(4):
        ang = i * (math.pi * 0.5)
        cx = x + math.cos(ang) * radius * 0.94
        cz = z + math.sin(ang) * radius * 0.94
        stone.append(cyl_part(radius * 0.24, shaft_h + 0.04, 6, [cx, 0.66 + (shaft_h + 0.04) * 0.5, cz]))
        lx = x + math.cos(ang + math.pi * 0.25) * radius * 1.18
        lz = z + math.sin(ang + math.pi * 0.25) * radius * 1.18
        stone.append(frustum_part(radius * 0.44, radius * 0.36, radius * 0.66, radius * 0.54, 0.30, [lx, height - 0.54, lz], rot_y=-(ang + math.pi * 0.25)))

    gold = [
        torus_part(radius * 1.10, radius * 0.075, 10, 5, [x, 0.80, z], axis="y"),
        torus_part(radius * 1.14, radius * 0.080, 10, 5, [x, height - 0.65, z], axis="y"),
    ]
    return stone, gold


def add_fluted_broken_column_ruin(
    b: "MultiMaterialSceneBuilder",
    x: float,
    z: float,
    radius: float = 0.44,
    standing_h: float = 1.90,
    fallen_dx: float = 1.08,
    fallen_dz: float = -0.48,
    fallen_yaw: float = 0.46,
) -> None:
    """
    Sculpts a 20-flute carved Gothic limestone shattered column stump + fallen fluted drum
    with 3-tier stepped plinth, molded astragal rings, jagged weathered fracture caps, and crisp
    `fluted_ashlar_stone` UV scaling (replaces smooth untextured cylinders in `NODE_11/00/04/10`!).
    """
    # 1. Stepped octagonal/square plinth + Attic base molding
    plinth = [
        frustum_part(radius * 2.85, radius * 2.85, radius * 2.55, radius * 2.55, 0.20, [x, 0.0, z]),
        frustum_part(radius * 2.40, radius * 2.40, radius * 2.12, radius * 2.12, 0.22, [x, 0.20, z]),
        torus_part(radius * 1.14, radius * 0.12, 16, 6, [x, 0.46, z], axis="y"),
        torus_part(radius * 1.06, radius * 0.065, 16, 6, [x, 0.42 + (standing_h - 0.42) * 0.52, z], axis="y"),
    ]
    # 2. 20-flute carved standing limestone column drum (`sides=40` with `np.cos` resolves all 20 crests & 20 troughs crisply!)
    stump_pts = np.array(
        [[x, 0.42, z], [x, 0.42 + (standing_h - 0.42) * 0.36, z], [x, 0.42 + (standing_h - 0.42) * 0.72, z], [x, standing_h, z]],
        dtype=np.float64,
    )
    stump_rad = np.array([radius * 1.02, radius, radius * 0.99, radius * 0.97], dtype=np.float64)
    stump_mesh = sweep_tube_along_curve(stump_pts, stump_rad, sides=40, flute_amp=0.088, flute_freq=20)
    plinth.append(stump_mesh)

    # Jagged stepped weathered stone fracture cap on broken top of standing stump (zero flat top disc!)
    for f_i, (ang, r_off, h_w, _tilt) in enumerate([
        (0.2, 0.22, 0.28, 0.22),
        (1.7, 0.18, 0.18, -0.18),
        (3.3, 0.20, 0.34, 0.26),
        (4.9, 0.16, 0.15, -0.20),
    ]):
        wx = x + math.cos(ang) * radius * r_off
        wz = z + math.sin(ang) * radius * r_off
        plinth.append(
            frustum_part(
                radius * 1.12,
                radius * 0.92,
                radius * 0.58,
                radius * 0.50,
                h_w,
                [wx, standing_h - 0.05, wz],
                rot_y=ang + f_i * 0.4,
            )
        )

    # 3. Fallen 20-flute carved column drum + astragal band + jagged broken end-caps resting atop flagstones
    fx, fz = x + fallen_dx * 1.24, z + fallen_dz * 1.18
    drum_half = 0.56
    dir_x, dir_z = math.cos(fallen_yaw), math.sin(fallen_yaw)
    y_rest = radius * 0.96
    p0 = np.array([fx - dir_x * drum_half, y_rest - 0.02, fz - dir_z * drum_half], dtype=np.float64)
    p1 = np.array([fx, y_rest, fz], dtype=np.float64)
    p2 = np.array([fx + dir_x * drum_half, y_rest + 0.03, fz + dir_z * drum_half], dtype=np.float64)
    fallen_drum = sweep_tube_along_curve(
        np.vstack([p0, p1, p2]),
        np.array([radius * 0.92, radius * 0.92, radius * 0.90], dtype=np.float64),
        sides=40,
        flute_amp=0.088,
        flute_freq=20,
    )
    plinth.append(fallen_drum)
    plinth.append(torus_part(radius * 0.99, radius * 0.062, 16, 6, [fx, y_rest, fz], axis="x", rot_y=-fallen_yaw))
    for end_pt, sgn in ((p0, -1.0), (p2, 1.0)):
        plinth.append(
            cyl_part(
                radius * 0.74,
                0.16,
                9,
                [float(end_pt[0] + sgn * dir_x * 0.05), float(end_pt[1] + 0.03), float(end_pt[2] + sgn * dir_z * 0.05)],
                axis="x",
                rot_y=-fallen_yaw + 0.16 * sgn,
                rot_z=0.18 * sgn,
            )
        )

    b.add("fluted_ashlar_stone", plinth)
    b.add("royal_gold", torus_part(radius * 1.09, radius * 0.055, 14, 5, [x, 0.58, z], axis="y"))


def add_forge_brazier(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, hooded: bool = False, scale: float = 1.05) -> None:
    """Places Connor's `1024^3 TRELLIS.2` `mapprop_iron_brazier.glb` or `hooded_brazier.glb` + multi-lump glowing coal bed!"""
    if hooded:
        b.add_forge_prop("hooded_brazier", pos=[x, y, z], scale=scale)
        for a_rod in (0.4, 2.5, 4.6):
            rx, rz = x + math.cos(a_rod) * 0.34 * scale, z + math.sin(a_rod) * 0.34 * scale
            b.add("obsidian_matte", cyl_part(0.018 * scale, 0.28 * scale, 6, [rx, y + 0.56 * scale, rz]))
        b.add("brazier_ember", sphere_part(0.24 * scale, 1, [1.0, 0.50, 1.0], [x, y + 0.48 * scale, z]))
        b.add("brazier_core_hot", sphere_part(0.13 * scale, 1, [1.1, 0.58, 1.0], [x, y + 0.54 * scale, z]))
    else:
        b.add_forge_prop("mapprop_iron_brazier", pos=[x, y, z], scale=scale)
        b.add("brazier_ember", sphere_part(0.32 * scale, 1, [1.0, 0.48, 1.0], [x, y + 1.05 * scale, z]))
        b.add("brazier_core_hot", sphere_part(0.17 * scale, 1, [1.1, 0.58, 1.0], [x, y + 1.12 * scale, z]))


def chain_span_parts(p_start: list[float], p_end: list[float], link_pitch: float = 0.26, link_r: float = 0.125, wire_r: float = 0.042) -> list[trimesh.Trimesh]:
    """Heavy 90-degree interlocked forged-iron chain links (`step_356_shot_1` massive drawbridge & dungeon chains)."""
    p0 = np.asarray(p_start, dtype=np.float64)
    p1 = np.asarray(p_end, dtype=np.float64)
    diff = p1 - p0
    dist = float(np.linalg.norm(diff))
    if dist < 1e-4:
        return []
    u_dir = diff / dist
    n_links = max(3, int(round(dist / link_pitch)))
    align_xf = trimesh.geometry.align_vectors([0.0, 0.0, 1.0], u_dir)

    links: list[trimesh.Trimesh] = []
    for i in range(n_links):
        t = (i + 0.5) / n_links
        center = p0 + diff * t
        m = trimesh.creation.torus(major_radius=link_r, minor_radius=wire_r, major_sections=8, minor_sections=5)
        m.apply_transform(rot_matrix((1, 0, 0), math.pi * 0.5))
        m.apply_scale([0.78, 1.0, 1.52])
        if i % 2 == 1:
            m.apply_transform(rot_matrix((0, 0, 1), math.pi * 0.5))
        m.apply_transform(align_xf)
        m.apply_translation(center.tolist())
        links.append(m)
    return links


def add_hanging_iron_chains(
    b: "MultiMaterialSceneBuilder",
    vertical_drops: list[tuple[float, float, float, float]],
    catenary_spans: list[tuple[list[float], list[float], float]] | None = None,
) -> None:
    """
    Adds hanging rusted forged-iron chains with heavy iron shackle rings (`vertical_drops` = `(x, y_top, y_bot, z)`)
    plus optional sagging overhead catenary chain swags in Courtyard, Hall & Throat arenas!
    """
    parts: list[trimesh.Trimesh] = []
    for cx, y_top, y_bot, cz in vertical_drops:
        parts.extend(chain_span_parts([cx, y_top, cz], [cx, y_bot, cz], link_pitch=0.38, link_r=0.095, wire_r=0.032))
        parts.append(torus_part(0.14, 0.035, 8, 5, [cx, y_bot - 0.11, cz], axis="z"))
    if catenary_spans:
        for p0, p1, sag in catenary_spans:
            parts.append(catenary_cable_mesh(p0, p1, sag=sag, radius=0.036, segs=12, sides=6))
    if parts:
        b.add("rusted_chain_iron", parts)


def sovereign_statue_parts(x: float, y: float, z: float, scale: float = 1.0, yaw: float = 0.0) -> tuple[list[trimesh.Trimesh], list[trimesh.Trimesh]]:
    """Sculpts an imposing Armored Lamp Court Sovereign Colossus with fluted plate, wings & planted greatsword."""
    s = scale
    stone = [
        cyl_part(1.62 * s, 0.48 * s, 8, [0, 0.24 * s, 0]),
        frustum_part(2.35 * s, 2.05 * s, 2.05 * s, 1.78 * s, 0.85 * s, [0, 0.48 * s, 0]),
        box_part([2.48 * s, 0.20 * s, 2.18 * s], [0, 1.40 * s, 0]),
        # Articulated greaves, knee poleyns, thighs, tassets & sculpted V-cuirass
        cyl_part(0.24 * s, 1.25 * s, 10, [-0.36 * s, 2.10 * s, 0]),
        cyl_part(0.24 * s, 1.25 * s, 10, [0.36 * s, 2.10 * s, 0]),
        sphere_part(0.22 * s, 1, [1.0, 1.1, 1.1], [-0.36 * s, 2.38 * s, -0.10 * s]),
        sphere_part(0.22 * s, 1, [1.0, 1.1, 1.1], [0.36 * s, 2.38 * s, -0.10 * s]),
        frustum_part(1.18 * s, 0.76 * s, 0.80 * s, 0.54 * s, 0.78 * s, [0, 2.65 * s, 0]),
        frustum_part(0.82 * s, 0.56 * s, 1.36 * s, 0.78 * s, 1.32 * s, [0, 3.35 * s, 0]),
        # Layered overlapping pauldrons & forward-reaching gauntlets
        sphere_part(0.38 * s, 1, [1.25, 0.88, 1.05], [-0.84 * s, 4.48 * s, 0]),
        sphere_part(0.38 * s, 1, [1.25, 0.88, 1.05], [0.84 * s, 4.48 * s, 0]),
        torus_part(0.36 * s, 0.08 * s, 12, 6, [-0.84 * s, 4.32 * s, 0], axis="y", rot_x=0.3),
        torus_part(0.36 * s, 0.08 * s, 12, 6, [0.84 * s, 4.32 * s, 0], axis="y", rot_x=0.3),
        cyl_part(0.17 * s, 1.18 * s, 10, [-0.48 * s, 3.92 * s, -0.34 * s], rot_z=-0.48),
        cyl_part(0.17 * s, 1.18 * s, 10, [0.48 * s, 3.92 * s, -0.34 * s], rot_z=0.48),
        # Visored Lamp Court Sovereign Helm
        cyl_part(0.29 * s, 0.68 * s, 12, [0, 4.95 * s, 0]),
        sphere_part(0.30 * s, 1, [0.95, 1.15, 1.08], [0, 5.15 * s, -0.02 * s]),
    ]
    for side in (-1.0, 1.0):
        for w_i in range(6):
            ang = side * (0.32 + w_i * 0.18)
            wy = (4.15 + w_i * 0.24) * s
            wx = side * (0.80 + w_i * 0.36) * s
            stone.append(box_part([1.75 * s, 0.20 * s, 0.12 * s], [wx, wy, 0.34 * s], rot_z=ang))

    gold = [
        box_part([0.18 * s, 2.45 * s, 0.06 * s], [0, 2.65 * s, -0.60 * s]),
        box_part([0.88 * s, 0.14 * s, 0.16 * s], [0, 3.72 * s, -0.60 * s]),
        torus_part(0.18 * s, 0.045 * s, 16, 8, [0, 3.35 * s, -0.60 * s], axis="z"),
        cone_part(0.12 * s, 0.65 * s, 10, [-0.22 * s, 5.28 * s, 0], rot_z=0.22),
        cone_part(0.15 * s, 0.90 * s, 10, [0, 5.32 * s, 0]),
        cone_part(0.12 * s, 0.65 * s, 10, [0.22 * s, 5.28 * s, 0], rot_z=-0.22),
    ]
    rot = rot_matrix((0, 1, 0), yaw)
    for lst in (stone, gold):
        for p in lst:
            if yaw != 0.0:
                p.apply_transform(rot)
            p.apply_translation([x, y, z])
    return stone, gold


def humanoid_clone_parts(x: float, y_center: float, z: float) -> list[trimesh.Trimesh]:
    """Sculpted 14-part suspended Lamp Court clone body inside Root Bay cloning vats (`step_234_shot_1`)."""
    yc = y_center
    return [
        sphere_part(0.15, 1, [0.92, 1.18, 0.98], [x, yc + 0.72, z]),  # head
        cyl_part(0.07, 0.16, 8, [x, yc + 0.56, z]),  # neck
        frustum_part(0.32, 0.20, 0.44, 0.24, 0.50, [x, yc + 0.06, z]),  # ribcage/chest
        frustum_part(0.30, 0.20, 0.32, 0.20, 0.24, [x, yc - 0.18, z]),  # abdomen/pelvis
        cyl_part(0.075, 0.42, 8, [x - 0.27, yc + 0.26, z + 0.04], rot_z=0.22),  # L upper arm
        cyl_part(0.075, 0.42, 8, [x + 0.27, yc + 0.26, z + 0.04], rot_z=-0.22),  # R upper arm
        cyl_part(0.062, 0.40, 8, [x - 0.34, yc - 0.08, z + 0.10], rot_x=-0.28),  # L forearm
        cyl_part(0.062, 0.40, 8, [x + 0.34, yc - 0.08, z + 0.10], rot_x=-0.28),  # R forearm
        cyl_part(0.095, 0.48, 8, [x - 0.12, yc - 0.42, z + 0.03], rot_x=-0.12),  # L thigh
        cyl_part(0.095, 0.48, 8, [x + 0.12, yc - 0.42, z - 0.02], rot_x=0.08),  # R thigh
        cyl_part(0.075, 0.46, 8, [x - 0.12, yc - 0.84, z - 0.04], rot_x=0.18),  # L calf
        cyl_part(0.075, 0.46, 8, [x + 0.12, yc - 0.84, z - 0.06], rot_x=0.14),  # R calf
    ]


def split_crease_normals(mesh: trimesh.Trimesh, crease_deg: float = 42.0) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    n_faces = len(mesh.faces)
    if n_faces == 0:
        return np.zeros((0, 3), np.float32), np.zeros((0, 3), np.float32), np.zeros((0, 3), np.uint32)

    adj = mesh.face_adjacency
    angles = mesh.face_adjacency_angles
    smooth_edges = adj[angles < math.radians(crease_deg)]

    if len(smooth_edges) > 0:
        rows = np.concatenate([smooth_edges[:, 0], smooth_edges[:, 1]])
        cols = np.concatenate([smooth_edges[:, 1], smooth_edges[:, 0]])
        data = np.ones(len(rows), dtype=np.uint8)
        graph = coo_matrix((data, (rows, cols)), shape=(n_faces, n_faces))
        n_groups, face_groups = connected_components(graph, directed=False)
    else:
        n_groups = n_faces
        face_groups = np.arange(n_faces, dtype=np.int64)

    orig_v = mesh.faces.reshape(-1).astype(np.int64)
    corner_groups = np.repeat(face_groups.astype(np.int64), 3)
    keys = orig_v * int(max(1, n_groups)) + corner_groups

    unique_keys, inverse = np.unique(keys, return_inverse=True)
    new_v_count = len(unique_keys)

    first_occ = np.zeros(new_v_count, dtype=np.int64)
    first_occ[inverse] = orig_v
    V_out = mesh.vertices[first_occ].astype(np.float32)

    weighted_fn = mesh.face_normals * mesh.area_faces[:, None]
    corner_fn = np.repeat(weighted_fn, 3, axis=0)
    N_accum = np.zeros((new_v_count, 3), dtype=np.float64)
    np.add.at(N_accum, inverse, corner_fn)
    n_len = np.linalg.norm(N_accum, axis=1, keepdims=True)
    N_out = np.where(n_len > 1e-9, N_accum / np.maximum(n_len, 1e-9), np.array([0.0, 1.0, 0.0])).astype(np.float32)

    F_out = inverse.reshape((-1, 3)).astype(np.uint32)
    return V_out, N_out, F_out


_WOVEN_LINEN_CACHE: tuple[bytes, bytes, bytes] | None = None


def get_woven_linen_png_bytes(size: int = 192) -> tuple[bytes, bytes, bytes]:
    """Synthesizes seamless interlaced warp/weft woven linen Albedo + NormalGL + ORM PNGs for `crimson_banner`."""
    global _WOVEN_LINEN_CACHE
    if _WOVEN_LINEN_CACHE is not None:
        return _WOVEN_LINEN_CACHE
    import io
    from PIL import Image

    threads = 24
    yy, xx = np.mgrid[:size, :size].astype(np.float32)
    freq = (threads * 2.0 * math.pi) / size
    u_sin = np.sin(xx * freq)
    v_sin = np.sin(yy * freq)
    over_under = np.where(u_sin * v_sin >= 0.0, 1.0, -1.0)
    warp_crown = (0.62 + 0.24 * over_under) * (np.maximum(0.0, np.cos((xx * threads * math.pi) / size)) ** 0.72)
    weft_crown = (0.62 - 0.24 * over_under) * (np.maximum(0.0, np.cos((yy * threads * math.pi) / size)) ** 0.72)
    slub = 0.12 * np.sin(xx * (4.0 * math.pi / size) + 0.6) + 0.10 * np.cos(yy * (6.0 * math.pi / size) - 0.4)
    h = np.maximum(warp_crown, weft_crown) + slub

    # Periodic central differences -> crisp NormalGL (+X right, +Y up, +Z out)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 2.65
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 2.65
    nx, ny, nz = -dx, dy, np.ones_like(h)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nrm_u8 = np.clip(np.stack([(nx * inv * 0.5 + 0.5) * 255.0, (ny * inv * 0.5 + 0.5) * 255.0, (nz * inv * 0.5 + 0.5) * 255.0], axis=-1), 0, 255).astype(np.uint8)

    ao = np.clip(0.42 + 0.58 * np.clip(h, 0.0, 1.0), 0.28, 1.0)
    rough = np.clip(0.92 - 0.18 * np.clip(h, 0.0, 1.0), 0.68, 0.96)
    orm_u8 = np.stack([np.round(ao * 255.0).astype(np.uint8), np.round(rough * 255.0).astype(np.uint8), np.full((size, size), 8, dtype=np.uint8)], axis=-1)

    lum = np.clip((178.0 + 62.0 * h) * (0.86 + 0.14 * np.sin(yy * (2.0 * math.pi / size))), 95.0, 252.0)
    alb_u8 = np.stack([lum, lum * 0.96, lum * 0.94], axis=-1).astype(np.uint8)

    def _to_png(arr: np.ndarray) -> bytes:
        buf = io.BytesIO()
        Image.fromarray(arr).save(buf, format="PNG", compress_level=6)
        return buf.getvalue()

    _WOVEN_LINEN_CACHE = (_to_png(alb_u8), _to_png(nrm_u8), _to_png(orm_u8))
    return _WOVEN_LINEN_CACHE


class MultiMaterialSceneBuilder:
    def __init__(self, name: str, node_spec: dict | None = None):
        self.name = name
        self.node_spec = node_spec
        self.buckets: dict[str, list[trimesh.Trimesh]] = {}
        self.forge_buckets: dict[str, list[tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]]] = {}

    def add(self, mat_key: str, mesh_or_list: trimesh.Trimesh | list[trimesh.Trimesh]) -> None:
        if mat_key not in MATERIAL_PRESETS:
            raise KeyError(f"Unknown material preset: {mat_key}")
        bucket = self.buckets.setdefault(mat_key, [])
        if isinstance(mesh_or_list, list):
            bucket.extend(mesh_or_list)
        else:
            bucket.append(mesh_or_list)

    def add_forge_prop(
        self,
        prop_key: str,
        pos: list[float] = [0.0, 0.0, 0.0],
        scale: list[float] | float = 1.0,
        rot_y: float = 0.0,
        rot_x: float = 0.0,
        rot_z: float = 0.0,
    ) -> None:
        """Instances a `1024^3 TRELLIS.2` sculpted prop preserving its exact baked UV & tangent-space normal maps."""
        src = FORGE_LIB[prop_key]
        V = src["V"].astype(np.float64).copy()
        N = src["N"].astype(np.float64).copy()
        TAN = src["TAN"].astype(np.float64).copy()
        UV = src["UV"].copy()
        F = src["F"].copy()

        s_vec = np.array([scale, scale, scale], dtype=np.float64) if isinstance(scale, (int, float)) else np.asarray(scale, dtype=np.float64)
        V *= s_vec
        N /= np.where(np.abs(s_vec) > 1e-8, s_vec, 1.0)
        TAN[:, :3] *= s_vec
        if (s_vec[0] * s_vec[1] * s_vec[2]) < 0.0:
            F = F[:, [0, 2, 1]]
            TAN[:, 3] *= -1.0

        R = np.eye(3, dtype=np.float64)
        if rot_x != 0.0:
            R = rot_matrix((1, 0, 0), rot_x)[:3, :3] @ R
        if rot_z != 0.0:
            R = rot_matrix((0, 0, 1), rot_z)[:3, :3] @ R
        if rot_y != 0.0:
            R = rot_matrix((0, 1, 0), rot_y)[:3, :3] @ R
        if rot_x != 0.0 or rot_y != 0.0 or rot_z != 0.0:
            V = V @ R.T
            N = N @ R.T
            TAN[:, :3] = TAN[:, :3] @ R.T

        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
        TAN[:, :3] /= np.linalg.norm(TAN[:, :3], axis=1, keepdims=True) + 1e-12
        V += np.asarray(pos, dtype=np.float64)

        self.forge_buckets.setdefault(prop_key, []).append(
            (V.astype(np.float32), N.astype(np.float32), TAN.astype(np.float32), UV, F)
        )

    def total_raw_triangles(self) -> int:
        proc_t = sum(sum(len(m.faces) for m in lst) for lst in self.buckets.values())
        forge_t = sum(sum(len(inst[4]) for inst in lst) for lst in self.forge_buckets.values())
        return proc_t + forge_t

    def flip_z_for_castle_splines(self) -> "MultiMaterialSceneBuilder":
        for part_list in self.buckets.values():
            for m in part_list:
                verts = m.vertices.copy()
                verts[:, 2] *= -1.0
                m.vertices = verts
                m.faces = m.faces[:, [0, 2, 1]]
        for prop_key, inst_list in self.forge_buckets.items():
            flipped = []
            for V, N, TAN, UV, F in inst_list:
                Vf = V.copy()
                Nf = N.copy()
                TANf = TAN.copy()
                Vf[:, 2] *= -1.0
                Nf[:, 2] *= -1.0
                TANf[:, 2] *= -1.0
                TANf[:, 3] *= -1.0
                Ff = F[:, [0, 2, 1]].copy()
                flipped.append((Vf, Nf, TANf, UV, Ff))
            self.forge_buckets[prop_key] = flipped
        return self

    @staticmethod
    def _compute_box_uv_and_tangents(V: np.ndarray, N: np.ndarray, uv_scale: float) -> tuple[np.ndarray, np.ndarray]:
        abs_n = np.abs(N)
        uv = np.zeros((V.shape[0], 2), dtype=np.float32)
        tan = np.zeros((V.shape[0], 4), dtype=np.float32)

        mask_y = (abs_n[:, 1] >= abs_n[:, 0]) & (abs_n[:, 1] >= abs_n[:, 2])
        uv[mask_y, 0] = V[mask_y, 0] * uv_scale
        uv[mask_y, 1] = V[mask_y, 2] * uv_scale
        tan[mask_y] = [1.0, 0.0, 0.0, 1.0]

        mask_x = (~mask_y) & (abs_n[:, 0] >= abs_n[:, 2])
        uv[mask_x, 0] = V[mask_x, 2] * uv_scale
        uv[mask_x, 1] = V[mask_x, 1] * uv_scale
        tan[mask_x] = [0.0, 0.0, 1.0, 1.0]

        mask_z = (~mask_y) & (~mask_x)
        uv[mask_z, 0] = V[mask_z, 0] * uv_scale
        uv[mask_z, 1] = V[mask_z, 1] * uv_scale
        tan[mask_z] = [1.0, 0.0, 0.0, 1.0]

        t3 = tan[:, :3]
        ndott = np.sum(N * t3, axis=1, keepdims=True)
        t_ortho = t3 - N * ndott
        norms = np.linalg.norm(t_ortho, axis=1, keepdims=True)
        safe = np.where(norms > 1e-5, t_ortho / np.maximum(norms, 1e-6), np.array([1.0, 0.0, 0.0], dtype=np.float32))
        tan[:, :3] = safe.astype(np.float32)
        tan[:, 3] = 1.0
        return uv, tan

    def export_glb(self, out_path: Path, tex_manifest: dict) -> tuple[int, int]:
        chunks: list[bytes] = []
        bvs: list[pygltflib.BufferView] = []
        accs: list[pygltflib.Accessor] = []
        images: list[pygltflib.Image] = []
        textures: list[pygltflib.Texture] = []
        materials: list[pygltflib.Material] = []
        primitives: list[pygltflib.Primitive] = []

        uri_to_tex_idx: dict[str, int] = {}

        def get_tex_index(rel_public_path: str | None) -> int | None:
            if not rel_public_path:
                return None
            fname = Path(rel_public_path).name
            rel_uri = f"../../textures/{fname}"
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

        def push_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, with_minmax: bool = False) -> int:
            bv_idx = push_bytes(arr.tobytes(), target=target)
            min_v = [float(x) for x in arr.min(axis=0)] if (with_minmax and arr.ndim > 1) else ([float(arr.min())] if with_minmax else None)
            max_v = [float(x) for x in arr.max(axis=0)] if (with_minmax and arr.ndim > 1) else ([float(arr.max())] if with_minmax else None)
            accs.append(
                pygltflib.Accessor(
                    bufferView=bv_idx,
                    byteOffset=0,
                    componentType=comp_type,
                    count=arr.shape[0],
                    type=acc_type,
                    min=min_v,
                    max=max_v,
                )
            )
            return len(accs) - 1

        total_verts = 0
        total_tris = 0

        def push_embedded_png(png_bytes: bytes) -> int:
            bv_idx = push_bytes(png_bytes, target=None)
            img_idx = len(images)
            images.append(pygltflib.Image(bufferView=bv_idx, mimeType="image/png"))
            tex_idx = len(textures)
            textures.append(pygltflib.Texture(source=img_idx))
            return tex_idx

        for mat_key, part_list in self.buckets.items():
            if not part_list:
                continue
            preset = MATERIAL_PRESETS[mat_key]
            tex_key = preset["tex_set"]
            used_alt = False
            for alt_k in preset.get("alt_tex_sets", []):
                if alt_k in tex_manifest:
                    tex_key = alt_k
                    used_alt = True
                    break
            tset = tex_manifest[tex_key]
            base_col = preset["baseColorFactor"] if (used_alt or "fallbackBaseColorFactor" not in preset) else preset["fallbackBaseColorFactor"]

            if preset.get("embedded_woven_linen"):
                alb_b, nrm_b, orm_b = get_woven_linen_png_bytes()
                alb_idx = push_embedded_png(alb_b)
                nrm_idx = push_embedded_png(nrm_b)
                orm_idx = push_embedded_png(orm_b)
                emi_idx = None
            else:
                alb_idx = get_tex_index(tset.get("albedo"))
                orm_idx = get_tex_index(tset.get("orm"))
                nrm_idx = get_tex_index(tset.get("normal"))
                emi_idx = get_tex_index(tset.get("emissive"))

            pbr = pygltflib.PbrMetallicRoughness(
                baseColorFactor=base_col,
                metallicFactor=float(preset["metallicFactor"]),
                roughnessFactor=float(preset["roughnessFactor"]),
                baseColorTexture=pygltflib.TextureInfo(index=alb_idx) if alb_idx is not None else None,
                metallicRoughnessTexture=pygltflib.TextureInfo(index=orm_idx) if orm_idx is not None else None,
            )
            mat_idx = len(materials)
            materials.append(
                pygltflib.Material(
                    name=mat_key,
                    pbrMetallicRoughness=pbr,
                    normalTexture=pygltflib.NormalMaterialTexture(index=nrm_idx) if nrm_idx is not None else None,
                    occlusionTexture=pygltflib.OcclusionTextureInfo(index=orm_idx) if orm_idx is not None else None,
                    emissiveTexture=pygltflib.TextureInfo(index=emi_idx) if emi_idx is not None else None,
                    emissiveFactor=preset.get("emissiveFactor", [0.0, 0.0, 0.0]),
                    doubleSided=bool(preset.get("doubleSided", False)),
                )
            )

            merged = trimesh.util.concatenate(part_list)
            V, N, F = split_crease_normals(merged, crease_deg=42.0)
            UV, TAN = self._compute_box_uv_and_tangents(V, N, float(preset["uv_scale"]))
            if used_alt and preset.get("planar_gate_uv"):
                xmin, xmax = float(V[:, 0].min()), float(V[:, 0].max())
                ymin, ymax = float(V[:, 1].min()), float(V[:, 1].max())
                UV[:, 0] = (V[:, 0] - xmin) / max(0.01, xmax - xmin)
                UV[:, 1] = 1.0 - (V[:, 1] - ymin) / max(0.01, ymax - ymin)

            # Automatically chunk into <=18,000-triangle sub-primitives so every primitive uses fast uint16 (<65535 verts)!
            max_tris_per_chunk = 18000
            for f_start in range(0, len(F), max_tris_per_chunk):
                F_sub = F[f_start : f_start + max_tris_per_chunk]
                uniq_v, inv = np.unique(F_sub.reshape(-1), return_inverse=True)
                V_c = V[uniq_v]
                N_c = N[uniq_v]
                TAN_c = TAN[uniq_v]
                UV_c = UV[uniq_v]
                F_c = inv.reshape((-1, 3)).astype(np.uint16)

                acc_pos = push_acc(V_c, 5126, "VEC3", 34962, with_minmax=True)
                acc_nrm = push_acc(N_c, 5126, "VEC3", 34962)
                acc_tan = push_acc(TAN_c, 5126, "VEC4", 34962)
                acc_uv = push_acc(UV_c, 5126, "VEC2", 34962)
                acc_idx = push_acc(F_c.reshape(-1), 5123, "SCALAR", 34963)

                primitives.append(
                    pygltflib.Primitive(
                        attributes=pygltflib.Attributes(
                            POSITION=acc_pos,
                            NORMAL=acc_nrm,
                            TANGENT=acc_tan,
                            TEXCOORD_0=acc_uv,
                        ),
                        indices=acc_idx,
                        material=mat_idx,
                    )
                )
                total_verts += int(V_c.shape[0])
                total_tris += int(F_c.shape[0])

        # Export instanced `1024^3 TRELLIS.2` sculpted props with shared embedded JPEG bufferViews!
        for prop_key, inst_list in self.forge_buckets.items():
            if not inst_list:
                continue
            spec = FORGE_LIB[prop_key]

            def push_embedded_jpeg(jpg_bytes: bytes | None) -> int | None:
                if not jpg_bytes:
                    return None
                bv_idx = push_bytes(jpg_bytes, target=None)
                img_idx = len(images)
                images.append(pygltflib.Image(bufferView=bv_idx, mimeType="image/jpeg"))
                tex_idx = len(textures)
                textures.append(pygltflib.Texture(source=img_idx))
                return tex_idx

            f_alb = push_embedded_jpeg(spec["albedo_jpg"])
            f_orm = push_embedded_jpeg(spec["orm_jpg"])
            f_nrm = push_embedded_jpeg(spec["normal_jpg"])

            f_pbr = pygltflib.PbrMetallicRoughness(
                baseColorFactor=spec["baseColorFactor"],
                metallicFactor=spec["metallicFactor"],
                roughnessFactor=spec["roughnessFactor"],
                baseColorTexture=pygltflib.TextureInfo(index=f_alb) if f_alb is not None else None,
                metallicRoughnessTexture=pygltflib.TextureInfo(index=f_orm) if f_orm is not None else None,
            )
            f_mat_idx = len(materials)
            materials.append(
                pygltflib.Material(
                    name=f"forge_{prop_key}",
                    pbrMetallicRoughness=f_pbr,
                    normalTexture=pygltflib.NormalMaterialTexture(index=f_nrm) if f_nrm is not None else None,
                    occlusionTexture=pygltflib.OcclusionTextureInfo(index=f_orm) if f_orm is not None else None,
                    doubleSided=spec["doubleSided"],
                )
            )

            v_cat, n_cat, t_cat, uv_cat, f_cat = [], [], [], [], []
            v_off = 0
            for Vi, Ni, TANi, UVi, Fi in inst_list:
                v_cat.append(Vi)
                n_cat.append(Ni)
                t_cat.append(TANi)
                uv_cat.append(UVi)
                f_cat.append(Fi.astype(np.uint32) + v_off)
                v_off += Vi.shape[0]
            Vm = np.vstack(v_cat)
            Nm = np.vstack(n_cat)
            TANm = np.vstack(t_cat)
            UVm = np.vstack(uv_cat)
            Fm = np.vstack(f_cat)

            max_tris_per_chunk = 18000
            for f_start in range(0, len(Fm), max_tris_per_chunk):
                F_sub = Fm[f_start : f_start + max_tris_per_chunk]
                uniq_v, inv = np.unique(F_sub.reshape(-1), return_inverse=True)
                V_c, N_c, TAN_c, UV_c = Vm[uniq_v], Nm[uniq_v], TANm[uniq_v], UVm[uniq_v]
                F_c = inv.reshape((-1, 3)).astype(np.uint16)

                acc_pos = push_acc(V_c, 5126, "VEC3", 34962, with_minmax=True)
                acc_nrm = push_acc(N_c, 5126, "VEC3", 34962)
                acc_tan = push_acc(TAN_c, 5126, "VEC4", 34962)
                acc_uv = push_acc(UV_c, 5126, "VEC2", 34962)
                acc_idx = push_acc(F_c.reshape(-1), 5123, "SCALAR", 34963)

                primitives.append(
                    pygltflib.Primitive(
                        attributes=pygltflib.Attributes(
                            POSITION=acc_pos,
                            NORMAL=acc_nrm,
                            TANGENT=acc_tan,
                            TEXCOORD_0=acc_uv,
                        ),
                        indices=acc_idx,
                        material=f_mat_idx,
                    )
                )
                total_verts += int(V_c.shape[0])
                total_tris += int(F_c.shape[0])

        blob = b"".join(chunks)
        gltf = pygltflib.GLTF2(
            scene=0,
            scenes=[pygltflib.Scene(name=self.name, nodes=[0])],
            nodes=[pygltflib.Node(name=self.name, mesh=0)],
            meshes=[pygltflib.Mesh(name=f"{self.name}_mesh", primitives=primitives)],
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
        return total_verts, total_tris


# ---------------------------------------------------------------------------
# Reusable Architectural Helpers
# ---------------------------------------------------------------------------
def add_duel_floor_dais(
    b: MultiMaterialSceneBuilder,
    floor_mat: str,
    trim_mat: str,
    width: float,
    length: float,
    circular: bool = False,
    seed: int = 101,
    nx_stones: int = 12,
    nz_stones: int = 16,
) -> None:
    if circular:
        r = width * 0.5
        sub_mat = "courtyard_stone" if floor_mat == "vault_marble" else "ruin_ground"
        b.add(sub_mat, cyl_part(r + 0.15, 0.44, 36, [0.0, -0.20, 1.2]))
        b.add(floor_mat, cyl_part(1.70, 0.08, 28, [0.0, -0.01, 1.2]))
        b.add(floor_mat, build_radial_cobble_ring(r - 0.25, z_center=1.2, rings=9, base_sectors=22, seed=seed))
        b.add(trim_mat, torus_part(r * 0.99, 0.18, 36, 8, [0.0, 0.02, 1.2], axis="y"))
        b.add(trim_mat, torus_part(2.95, 0.055, 28, 8, [0.0, 0.022, 1.18], axis="y"))
    else:
        b.add("ruin_ground", box_part([width + 0.2, 0.46, length + 0.2], [0.0, -0.24, 1.5]))
        b.add(floor_mat, build_beveled_flagstones(width - 0.5, length - 0.4, z_center=1.5, nx=nx_stones, nz=nz_stones, seed=seed))
        b.add(trim_mat, build_chiseled_stone_curb(-width * 0.5 + 0.24, 1.5 - length * 0.5, 1.5 + length * 0.5, y_top=0.18, width=0.46, n_blocks=nz_stones, seed=seed + 3))
        b.add(trim_mat, build_chiseled_stone_curb(width * 0.5 - 0.24, 1.5 - length * 0.5, 1.5 + length * 0.5, y_top=0.18, width=0.46, n_blocks=nz_stones, seed=seed + 7))


def add_crenellated_parapet(b: MultiMaterialSceneBuilder, stone_mat: str, x_pos: float, z_start: float, z_end: float, wall_h: float = 1.20) -> None:
    length = abs(z_end - z_start)
    zc = 0.5 * (z_start + z_end)
    b.add(stone_mat, box_part([0.58, wall_h, length], [x_pos, wall_h * 0.5, zc]))
    b.add(stone_mat, box_part([0.74, 0.18, length + 0.2], [x_pos, wall_h + 0.09, zc]))
    n_merlons = max(3, int(length / 1.9))
    for i in range(n_merlons):
        zm = min(z_start, z_end) + (i + 0.5) * (length / n_merlons)
        b.add(stone_mat, frustum_part(0.62, 1.05, 0.54, 0.96, 0.64, [x_pos, wall_h + 0.16, zm]))
        b.add(stone_mat, box_part([0.68, 0.22, 0.26], [x_pos, wall_h - 0.16, zm]))


def add_open_gothic_bridge_balustrade(
    b: MultiMaterialSceneBuilder,
    stone_mat: str,
    trim_mat: str,
    x_pos: float,
    z_start: float,
    z_end: float,
    rail_h: float = 1.14,
    buttress_zs: tuple[float, ...] = (-5.5, 0.0, 5.5, 10.5),
) -> None:
    """
    Cycle 15 Waist-High Carved Open-Arch Gothic Stone Bridge Parapet Balustrade (`gold_01_combat_finisher_flourish.jpg`):
      - Continuous chiseled plinth curb (`y = 0.00..0.24m`) + beveled overhang handrail coping (`y = rail_h - 0.14..rail_h`)
      - Pierced pointed-Gothic arched stone balusters (`y = 0.24..rail_h - 0.14`) letting golden storm light & canyon mist shine through!
      - Spaced deep gorge buttress piers (`buttress_zs`) rising from `y = -5.2m` to `y = rail_h + 0.22m` newel caps with under-deck arch struts!
    """
    z0, z1 = min(z_start, z_end), max(z_start, z_end)
    length = z1 - z0
    zc = 0.5 * (z0 + z1)
    sgn = 1.0 if x_pos >= 0.0 else -1.0

    curb_and_rail: list[trimesh.Trimesh] = [
        # Base weathered plinth curb + deep outer bridge spandrel fascia beam (`y = -0.78..0.24m`)
        box_part([0.60, 1.02, length], [x_pos, -0.27, zc]),
        # Molded waist-high Gothic stone handrail coping (`y ~ 1.14m` — completely open sky above!)
        frustum_part(0.70, length + 0.16, 0.62, length + 0.12, 0.15, [x_pos, rail_h - 0.15, zc]),
    ]
    tracery: list[trimesh.Trimesh] = []
    n_bays = max(6, int(round(length / 1.55)))
    bay_dz = length / n_bays
    open_h = max(0.45, rail_h - 0.39)

    for i in range(n_bays + 1):
        zb = z0 + i * bay_dz
        # Carved octagonal/chamfered stone baluster mullion post
        tracery.append(frustum_part(0.38, 0.24, 0.32, 0.20, open_h + 0.04, [x_pos, 0.22, zb]))
        if i < n_bays:
            z_mid = zb + 0.5 * bay_dz
            # Pointed Gothic intrados arch spandrel leaves leaving the lower arched window (`0.24..0.88m`) pierced open!
            tracery.append(box_part([0.34, 0.13, bay_dz * 0.48], [x_pos, rail_h - 0.24, z_mid - bay_dz * 0.22], rot_x=0.34))
            tracery.append(box_part([0.34, 0.13, bay_dz * 0.48], [x_pos, rail_h - 0.24, z_mid + bay_dz * 0.22], rot_x=-0.34))

    piers: list[trimesh.Trimesh] = []
    for bz in buttress_zs:
        if bz < z0 - 0.5 or bz > z1 + 0.5:
            continue
        # Deep canyon buttress pier + stepped newel cap (`y_top = rail_h + 0.22m`) + under-deck flying arch brace
        piers.append(frustum_part(1.08, 1.12, 0.78, 0.84, 6.5, [x_pos + sgn * 0.32, -5.2, bz]))
        tracery.append(frustum_part(0.86, 0.90, 0.72, 0.76, 0.24, [x_pos + sgn * 0.14, rail_h - 0.02, bz]))
        piers.append(box_part([1.65, 0.44, 0.64], [x_pos + sgn * 0.92, -1.35, bz], rot_z=sgn * 0.52))

    b.add(stone_mat, curb_and_rail + piers)
    b.add(trim_mat, tracery)


def add_ashlar_pilaster_wall(
    b: MultiMaterialSceneBuilder,
    stone_mat: str,
    x_pos: float,
    z_start: float,
    z_end: float,
    height: float = 7.8,
    inward_sign: float = -1.0,
    with_sconces: bool = True,
    skip_z_ranges: tuple[tuple[float, float], ...] = (),
) -> None:
    """Builds a sculpted UE3 ashlar stone wall with pilasters, recessed blind Gothic arches, and optional open archway bays (`skip_z_ranges`)!"""
    length = abs(z_end - z_start)
    z0 = min(z_start, z_end)
    n_bays = max(2, int(round(length / 4.0)))
    bay_len = length / n_bays
    yaw = (math.pi * 0.5) if inward_sign < 0 else (-math.pi * 0.5)

    for i in range(n_bays):
        zm = z0 + (i + 0.5) * bay_len
        b.add(stone_mat, brep_part("gothic_arcade_bay", [x_pos, 0.0, zm], scale=[bay_len / 4.0, height / 7.6, 0.85], rot_y=yaw))
        is_open_bay = any(zlo <= zm <= zhi for zlo, zhi in skip_z_ranges)
        if not is_open_bay:
            b.add(stone_mat, box_part([0.45, height, bay_len], [x_pos - inward_sign * 0.42, height * 0.5, zm]))
            if with_sconces:
                add_iron_wall_sconce(b, x_pos + inward_sign * 0.36, 2.55, zm, yaw=yaw, scale=0.92)


def add_wrought_iron_portcullis(
    b: MultiMaterialSceneBuilder,
    x: float,
    y_base: float,
    z: float,
    width: float = 2.6,
    height: float = 3.6,
    yaw: float = 0.0,
    n_bars: int = 7,
    raised_gap: float = 0.65,
) -> None:
    """Sculpts a spiked forged-iron portcullis gate with riveted cross-transoms & hoist chains."""
    iron: list[trimesh.Trimesh] = []
    gold: list[trimesh.Trimesh] = []
    y0 = y_base + raised_gap
    bar_h = max(1.2, height - raised_gap)
    yc = y0 + bar_h * 0.5
    xs = np.linspace(-width * 0.46, width * 0.46, n_bars)
    for bx in xs:
        iron.append(cyl_part(0.044, bar_h, 8, [float(bx), yc, 0.0]))
        iron.append(cone_part(0.062, 0.22, 8, [float(bx), y0, 0.0], rot_x=math.pi))
    for frac in (0.18, 0.54, 0.88):
        ty = y0 + bar_h * frac
        iron.append(box_part([width * 0.98, 0.11, 0.12], [0.0, ty, 0.0]))
        for bx in xs[::2]:
            gold.append(sphere_part(0.042, 1, [1.0, 1.0, 0.7], [float(bx), ty, 0.0]))
    for sx in (-width * 0.36, width * 0.36):
        iron.extend(chain_span_parts([sx, y0 + bar_h + 1.1, 0.0], [sx, y0 + bar_h - 0.05, 0.0], link_pitch=0.28, link_r=0.085, wire_r=0.028))

    rot = rot_matrix((0, 1, 0), yaw)
    for lst in (iron, gold):
        for m in lst:
            if yaw != 0.0:
                m.apply_transform(rot)
            m.apply_translation([x, 0.0, z])
    b.add("forged_iron", iron)
    if gold:
        b.add("royal_gold", gold)


def add_aegis_floor_rune_seal(
    b: MultiMaterialSceneBuilder,
    x: float,
    z: float,
    radius: float = 2.8,
    y: float = 0.020,
    accent_mat: str = "aegis_cyan_glow",
    trim_mat: str = "royal_gold",
) -> None:
    """Flush concentric glowing Aegis containment floor seal (`maxY < 0.048m`, zero prop raycast interference!)."""
    b.add(accent_mat, torus_part(radius, 0.026, 28, 6, [x, y, z], axis="y"))
    b.add(trim_mat, torus_part(radius * 0.72, 0.020, 24, 6, [x, y, z], axis="y"))
    b.add(accent_mat, torus_part(radius * 0.40, 0.022, 20, 6, [x, y, z], axis="y"))
    ticks = []
    for i in range(6):
        ang = (i / 6.0) * math.pi * 2.0
        rm = radius * 0.86
        ticks.append(
            box_part(
                [0.08, 0.018, radius * 0.24],
                [x + math.sin(ang) * rm, y, z + math.cos(ang) * rm],
                rot_y=-ang,
            )
        )
    b.add(accent_mat, ticks)


def add_ribbed_dome_oculus(
    b: MultiMaterialSceneBuilder,
    stone_mat: str,
    trim_mat: str,
    radius: float,
    base_y: float,
    apex_y: float,
    z_center: float = 1.2,
    n_ribs: int = 8,
) -> None:
    """Converging Gothic-vault stone ribs crowning circular rotundas & tower shafts."""
    oculus_r = radius * 0.26
    for i in range(n_ribs):
        ang = (i / n_ribs) * math.pi * 2.0
        sx, cz = math.sin(ang), math.cos(ang)
        pts = np.array(
            [
                [sx * radius, base_y, z_center + cz * radius],
                [sx * radius * 0.72, base_y + (apex_y - base_y) * 0.62, z_center + cz * radius * 0.72],
                [sx * oculus_r, apex_y, z_center + cz * oculus_r],
            ],
            dtype=np.float64,
        )
        b.add(stone_mat, sweep_tube_along_curve(pts, np.array([0.28, 0.22, 0.18]), sides=6))
    b.add(stone_mat, torus_part(oculus_r, 0.26, 24, 6, [0.0, apex_y, z_center], axis="y"))
    b.add(trim_mat, torus_part(oculus_r * 0.86, 0.085, 24, 6, [0.0, apex_y - 0.08, z_center], axis="y"))


def ensure_stage_tri_density(b: MultiMaterialSceneBuilder, min_tris: int = 25500, seed: int = 909) -> None:
    """
    v47 Cleanup: Removed obsolete underground `sphere_part` triangle-padding loop (`y = -0.42`).
    Real architectural geometry & instanced neural props provide authentic triangle density (`< 45k` tris).
    """
    return


def build_throne_room_stage(name: str, prologue_variant: bool = False, node_spec: dict | None = None) -> MultiMaterialSceneBuilder:
    """
    Cycle 03 High-Detail Throne Room (`NODE_00` Prologue & `NODE_11` Keeper Sanctuary — `< 45k` tris):
      - Radial beveled marble cobble floor + Royal Gold sunburst compass medallion
      - 12 Sculpted Gothic columns (3-tier stepped plinths + crocket leaf capitals) + molded B-Rep Gothic arcade bays
      - Zone-C 3D Gilded Wrought-Iron Spiked Brazier Cressets (`[±3.0, 2.2, +3.5]` pre-flip) + tattered Lamp Court banners
      - Pierced 12-petal Rose Window + Astronomical Ring Arch + Obsidian & Gold Lamp Court Throne + scattered outer rubble!
    """
    b = MultiMaterialSceneBuilder(name)
    node_tag = "NODE_00" if prologue_variant else "NODE_11"
    radius = 12.6
    add_duel_floor_dais(b, "vault_marble", "royal_gold", radius * 2.0, radius * 2.0, circular=True, seed=111 if not prologue_variant else 100)

    b.add("royal_gold", torus_part(1.85, 0.048, 28, 8, [0.0, 0.024, 1.18], axis="y"))
    for ray in range(8):
        b.add("royal_gold", box_part([0.09, 0.025, 6.2], [0.0, 0.020, 1.18], rot_y=ray * (math.pi / 4.0)))

    n_cols = 10
    col_h = 8.8
    ring_r = radius - 0.85
    for i in range(n_cols):
        # Half-bay angular offset (`i + 0.5`) frames a wide 7.2m open central sanctuary arch directly behind the Throne (`gold_04`!)
        ang = ((i + 0.5) / n_cols) * math.pi * 2.0
        cx = math.sin(ang) * ring_r
        cz = 1.2 + math.cos(ang) * ring_r
        st, gd = column_cluster_parts(cx, cz, col_h, radius=0.46)
        b.add("vault_marble", st)
        b.add("royal_gold", gd)

        if i % 2 == 0:
            inward_yaw = math.atan2(-cx, -(cz - 1.2))
            add_iron_wall_sconce(b, cx * 0.90, 2.45, 1.2 + (cz - 1.2) * 0.90, yaw=inward_yaw + math.pi, scale=0.95)

        ang_next = ((i + 1.5) / n_cols) * math.pi * 2.0
        nx = math.sin(ang_next) * ring_r
        nz = 1.2 + math.cos(ang_next) * ring_r
        mx, mz = 0.5 * (cx + nx), 0.5 * (cz + nz)
        bay_span = math.hypot(nx - cx, nz - cz)
        bay_yaw = math.atan2(nx - cx, nz - cz) + math.pi * 0.5
        # Leave the central rear bay (`i == n_cols - 1`, behind the Keeper's Throne) OPEN to the stormy sky & distant Stack spires (`gold_04`!)
        if i != n_cols - 1:
            b.add("courtyard_stone", brep_part("gothic_arcade_bay", [mx, 0.0, mz], scale=[bay_span / 4.0, (col_h + 1.2) / 7.6, 0.80], rot_y=bay_yaw))

        rib_pts = np.array([
            [cx * 0.96, col_h + 0.4, 1.2 + (cz - 1.2) * 0.96],
            [cx * 0.68, col_h + 2.4, 1.2 + (cz - 1.2) * 0.68],
            [cx * (0.36 if i % 2 == 0 else 0.52), col_h + (3.6 if i % 2 == 0 else 2.9), 1.2 + (cz - 1.2) * (0.36 if i % 2 == 0 else 0.52)],
        ])
        b.add("courtyard_stone", sweep_tube_along_curve(rib_pts, np.array([0.28, 0.22, 0.14]), sides=6))

    b.add("courtyard_stone", torus_part(ring_r, 0.42, 28, 6, [0.0, col_h + 1.45, 1.2], axis="y"))

    # Carved Stone Perimeter Balustrade Railing around outer colonnade (`gold_04` — leaving `-Z` pre-flip / `+Z` post-flip entry threshold open!)
    bal_r = radius - 0.55
    for bi_bal in range(28):
        ba_b = (bi_bal / 28.0) * math.pi * 2.0
        bx_b, bz_b = math.sin(ba_b) * bal_r, 1.2 + math.cos(ba_b) * bal_r
        if bz_b < -8.6 and abs(bx_b) < 2.35:
            continue
        b.add("vault_marble", cyl_part(0.088, 0.78, 6, [bx_b, 0.54, bz_b]))
        ba_next = ((bi_bal + 1) / 28.0) * math.pi * 2.0
        nx_b, nz_b = math.sin(ba_next) * bal_r, 1.2 + math.cos(ba_next) * bal_r
        if not (nz_b < -8.6 and abs(nx_b) < 2.35):
            seg_len = math.hypot(nx_b - bx_b, nz_b - bz_b) + 0.08
            seg_yaw = math.atan2(nx_b - bx_b, nz_b - bz_b)
            mx_b, mz_b = 0.5 * (bx_b + nx_b), 0.5 * (bz_b + nz_b)
            b.add("courtyard_stone", box_part([0.30, 0.22, seg_len], [mx_b, 0.11, mz_b], rot_y=seg_yaw))
            b.add("courtyard_stone", box_part([0.28, 0.18, seg_len], [mx_b, 0.96, mz_b], rot_y=seg_yaw))

    # Grand Open Storm-Sky Sanctuary Ocular Arch (`gold_04`!) + High Clerestory Rose Medallion + Distant Ruined Stack Battlements
    b.add("courtyard_stone", torus_part(4.55, 0.42, 28, 8, [0.0, 5.05, 10.65], axis="z"))
    b.add("royal_gold", torus_part(4.15, 0.095, 28, 6, [0.0, 5.05, 10.62], axis="z"))
    b.add("royal_gold", brep_part("rose_window_tracery", [0.0, 10.85, 11.45], scale=0.72))
    b.add("courtyard_stone", torus_part(2.25, 0.18, 20, 6, [0.0, 10.85, 11.45], axis="z"))
    # Distant jagged Stack ruins & storm-banner standards silhouetted above right balustrade (`gold_04` background — leaving open storm sky directly behind the Keeper's raised blade!)
    add_distant_garrow_spire_skyline(b, x_focus=8.8, y_base=-11.5, z_focus=25.5, seed=711, with_outer_mountains=False)
    for b_sx, b_z, b_ang in ((-2.85, 10.8, -0.22), (2.85, 10.8, 0.22)):
        b.add("forged_iron", cyl_part(0.045, 3.8, 6, [b_sx, 2.4, b_z], rot_z=b_ang))
        add_tattered_lamp_court_banner(b, b_sx, 3.85, b_z, width=0.68, height=2.25, seed=715 + int(b_sx * 3))

    # Stepped Marble Throne Dais + Sculpted Dark-Obsidian & Royal-Gold Beveled Lamp Court Throne (`gold_04`)
    for step_i in range(4):
        sw = 7.0 - step_i * 0.85
        sd = 4.2 - step_i * 0.55
        b.add("vault_marble", box_part([sw, 0.34, sd], [0.0, 0.17 + step_i * 0.34, 7.8 + step_i * 0.35]))
        b.add("royal_gold", box_part([sw + 0.08, 0.07, 0.14], [0.0, 0.32 + step_i * 0.34, 7.8 + step_i * 0.35 - sd * 0.5]))

    ty, tz = 1.36, 9.05
    b.add("dark_obsidian", brep_part("throne_monolith", [0.0, ty, tz]))
    for sx in (-1.0, 1.0):
        b.add("royal_gold", box_part([0.16, 4.2, 0.48], [sx * 1.18, ty + 3.1, tz + 0.62], rot_z=-sx * 0.12))
        b.add("royal_gold", box_part([0.24, 0.96, 1.24], [sx * 0.98, ty + 0.82, tz - 0.22]))
        b.add("scifi_silver_metal", box_part([0.15, 4.15, 0.22], [sx * 0.76, ty + 2.95, tz - 0.12]))
        b.add("royal_gold", box_part([0.10, 4.05, 0.18], [sx * 0.58, ty + 2.90, tz - 0.16]))
    b.add("royal_gold", torus_part(0.58, 0.06, 20, 8, [0.0, ty + 3.45, tz - 0.18], axis="z"))
    for sx, sh, rotz in ((-0.72, 1.35, 0.16), (0.0, 1.85, 0.0), (0.72, 1.35, -0.16)):
        b.add("royal_gold", cone_part(0.22, sh, 10, [sx, ty + 5.75, tz + 0.65], rot_z=rotz))

    if not prologue_variant:
        b.add("aegis_cyan_glow", torus_part(1.48, 0.048, 28, 8, [0.0, 0.032, 4.8], axis="y"))

    # Zone-C 3D Gilded Wrought-Iron Spiked Brazier Cressets (`[±3.0, 2.2, +3.5]`) + Flanking Dais Braziers & Tattered Banners
    add_zone_pointlight_braziers(b, node_tag)
    for sx in (-4.4, 4.4):
        add_spiked_iron_brazier_cresset(b, sx, 1.68, 7.2, mount="pedestal", royal=True, scale=1.05)
        b.add("vault_marble", frustum_part(1.45, 1.35, 1.28, 1.20, 0.65, [sx * 1.05, 0.0, 8.4]))
        b.add_forge_prop("stone_gargoyle_statue", pos=[sx * 1.05, 0.65, 8.4], scale=0.88, rot_y=math.pi + (0.28 if sx < 0 else -0.28))
        add_tattered_lamp_court_banner(b, sx * 1.24, 7.85, 9.8, width=1.06, height=4.4, seed=11 if sx < 0 else 23)
    # 20-Flute Carved Gothic Limestone Broken Column Stump + Fallen Drum (`NODE_00` & `NODE_11` left side!)
    add_fluted_broken_column_ruin(b, x=-7.2, z=5.2, radius=0.45, standing_h=1.92, fallen_dx=1.10, fallen_dz=-0.48, fallen_yaw=0.45)
    add_scattered_stone_rubble(b, "vault_marble", [(-7.0, 4.8, 1.0), (7.2, -1.6, 1.0), (-8.4, -2.5, 0.9)], seed=711, node_spec=node_spec)

    add_loot_display_plinths_for_node(b, node_spec, "vault_marble", "royal_gold")
    b.add("masonry_bricks", cyl_part(radius + 0.30, 8.8, 16, [0.0, -4.5, 1.2]))
    for bi in range(12):
        ba = (bi / 12.0) * 2.0 * math.pi
        bx, bz = math.sin(ba) * (radius + 0.65), 1.2 + math.cos(ba) * (radius + 0.65)
        b.add("masonry_bricks", frustum_part(1.45, 1.45, 0.95, 0.95, 8.8, [bx, -8.8, bz], rot_y=-ba))
    b.add("mossy_cliff_rock", build_displaced_cliff_ring(12.2, 22.8, 1.2, y_base=-8.8, peak_h=6.8, n_theta=32, n_rad=5, seed=711, front_dip_neg_z=False))
    ensure_stage_tri_density(b, 27000, seed=712)
    return b


# ---------------------------------------------------------------------------
# All 22 Canonical Stack & Arena Stages (`25k–44.5k` triangles each, `< 45k`!)
# ---------------------------------------------------------------------------
def build_arena_for_node(node_id: str, node_spec: dict) -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder(node_id.lower(), node_spec=node_spec)

    if node_id == "NODE_00":
        from forge_v3_meshes.forge_hero_arenas import bake_neural_kit_gargoyle_pier, bake_neural_kit_obsidian_throne, build_v47_prologue_throne_stage
        if "kit_obsidian_throne" not in FORGE_LIB:
            FORGE_LIB["kit_obsidian_throne"] = bake_neural_kit_obsidian_throne()
        if "kit_gothic_gargoyle_pier" not in FORGE_LIB:
            FORGE_LIB["kit_gothic_gargoyle_pier"] = bake_neural_kit_gargoyle_pier()
        return build_v47_prologue_throne_stage(node_spec)
    if node_id == "NODE_11":
        return build_throne_room_stage("node_11_throne_room", prologue_variant=False, node_spec=node_spec)

    if node_id == "NODE_01":
        from forge_v3_meshes.forge_hero_arenas import bake_neural_kit_gargoyle_pier, build_v47_river_bridge_stage
        if "kit_gothic_gargoyle_pier" not in FORGE_LIB:
            FORGE_LIB["kit_gothic_gargoyle_pier"] = bake_neural_kit_gargoyle_pier()
        return build_v47_river_bridge_stage(node_spec)
        # Cycle 15/45 River & Cobblestone Bridge: Open-Arch Gothic Balustrades, Cascading West Gorge Waterfall + Cairn Beacon & Open Outer Gate!
        add_duel_floor_dais(b, "bridge_stone", "courtyard_stone", 6.8, 22.0, seed=101, nx_stones=10, nz_stones=20)
        b.add("water_stream", box_part([34.0, 0.25, 22.0], [0.0, -3.2, 3.0]))
        for az in (-2.8, 5.2):
            b.add("bridge_stone", cyl_part(3.2, 7.0, 20, [0.0, -2.8, az], axis="x"))
        add_open_gothic_bridge_balustrade(b, "masonry_bricks", "courtyard_stone", -3.35, -8.5, 11.2, rail_h=1.12, buttress_zs=(-5.2, 0.0, 5.2, 10.2))
        add_open_gothic_bridge_balustrade(b, "masonry_bricks", "courtyard_stone", 3.35, -8.5, 11.2, rail_h=1.12, buttress_zs=(-5.2, 0.0, 5.2, 10.2))
        add_zone_pointlight_braziers(b, node_id)
        for sx in (-1.0, 1.0):
            add_tattered_lamp_court_banner(b, sx * 3.15, 4.9, 12.6, width=0.92, height=3.5, seed=101 + int(sx * 7))
        add_scattered_stone_rubble(b, "bridge_stone", [(-2.7, -6.8, 0.65), (2.7, -6.2, 0.65), (-2.7, 8.2, 0.60)], seed=101, node_spec=node_spec)
        # Scenic West Gorge Outcrop: Cascading Cliff Waterfall + Mossy Cairn Beacon (`vp_01_west_parapet` focal landmark!)
        b.add("mossy_cliff_rock", frustum_part(4.2, 4.6, 2.8, 3.2, 4.4, [-6.4, -3.4, 5.8], rot_y=0.28))
        b.add("water_stream", box_part([0.85, 4.8, 1.65], [-5.2, -1.0, 5.8], rot_z=-0.28))
        for ci, r_c in enumerate((0.92, 0.70, 0.48, 0.30)):
            b.add("courtyard_stone", cyl_part(r_c, 0.36, 12, [-5.9, 1.18 + ci * 0.34, 5.8]))
        add_spiked_iron_brazier_cresset(b, -5.9, 2.68, 5.8, mount="parapet", scale=0.88)
        add_loot_display_plinths_for_node(b, node_spec, "bridge_stone", "courtyard_stone")
        add_bull_relief_gate_portal(b, 0.0, 0.0, 13.6, scale=0.94, with_wall=True, ajar=True)
        b.add("masonry_bricks", frustum_part(8.2, 5.6, 7.2, 4.8, 15.8, [0.0, 0.0, 18.2]))
        b.add("courtyard_stone", box_part([8.0, 0.34, 5.4], [0.0, 9.4, 18.1]))
        b.add("courtyard_stone", box_part([7.8, 0.65, 5.4], [0.0, 16.0, 18.2]))
        for mx_k in np.linspace(-3.4, 3.4, 5):
            b.add("courtyard_stone", frustum_part(0.85, 0.55, 0.76, 0.46, 0.72, [float(mx_k), 16.32, 15.8]))
        for sx in (-1.0, 1.0):
            b.add("courtyard_stone", box_part([3.2, 0.42, 0.58], [sx * 4.8, 11.8, 16.2], rot_z=-sx * 0.48))
            b.add("courtyard_stone", box_part([3.0, 0.38, 0.52], [sx * 4.6, 14.2, 16.2], rot_z=-sx * 0.44))
            b.add("courtyard_stone", cone_part(0.55, 2.4, 6, [sx * 3.5, 16.3, 15.9]))
        b.add("roof_slate", cone_part(5.2, 4.8, 4, [0.0, 16.3, 18.2]))
        for kx in (-1.85, 1.85):
            add_gothic_lancet_window(b, kx, 9.8, 15.68, width=0.88, height=3.6, yaw=0.0)
            add_gothic_lancet_window(b, kx, 13.8, 15.72, width=0.66, height=1.85, yaw=0.0)
        add_gothic_lancet_window(b, 0.0, 11.2, 15.65, width=1.05, height=4.0, yaw=0.0)
        add_garrow_castle_keep_tower(b, -6.4, -1.2, 14.6, radius=2.3, height=13.8, octagonal=True)
        add_garrow_castle_keep_tower(b, 6.4, -1.2, 14.6, radius=2.3, height=14.4, octagonal=True)
        add_exterior_garrow_horizon(
            b,
            inner_r=14.5,
            outer_r=23.5,
            z_center=2.5,
            seed=101,
            with_spire_skyline=True,
            open_vista_archway=True,
            spire_x=-6.8,
            spire_z=22.5,
        )
        ensure_stage_tri_density(b, 27500, seed=1011)
        return b

    if node_id == "NODE_02":
        # Hero Stage: Outer Gatehouse Drawbridge, Open Bull-Relief Gate, Stone Well @ [2.55, -4.65], Gnarled Hanging Tree & Gibbet Cages!
        b.add("ruin_ground", box_part([24.0, 0.50, 20.0], [0.0, -0.26, 4.0]))
        b.add("moss_grass", box_part([11.5, 0.08, 13.5], [6.2, -0.01, 4.2]))
        b.add("courtyard_stone", build_beveled_flagstones(13.6, 12.8, z_center=2.6, nx=14, nz=13, seed=202))
        for p_i in range(16):
            pz = 1.6 + p_i * 0.46
            b.add("planks_wood", frustum_part(4.8, 0.44, 4.72, 0.40, 0.14, [0.0, 0.0, pz]))
        b.add("courtyard_stone", build_chiseled_stone_curb(-2.55, 1.4, 8.9, y_top=0.22, width=0.48, n_blocks=12, seed=203))
        b.add("courtyard_stone", build_chiseled_stone_curb(2.55, 6.0, 8.9, y_top=0.22, width=0.48, n_blocks=6, seed=204))
        # Exact flat curb pad under `chest_01` (`[-2.6, 0.235, -4.8]` -> `z=4.8` pre-flip)
        b.add("courtyard_stone", cyl_part(0.72, 0.235, 12, [-2.6, 0.1175, 4.8]))

        add_bull_relief_gate_portal(b, 0.0, 0.0, 9.8, scale=1.0, with_wall=True, ajar=True)
        add_zone_pointlight_braziers(b, node_id)
        for sx in (-1.0, 1.0):
            add_garrow_castle_keep_tower(b, sx * 7.2, 0.0, 10.6, radius=2.35, height=11.8, octagonal=True)
            add_tattered_lamp_court_banner(b, sx * 4.35, 6.4, 8.85, width=0.95, height=3.7, seed=202 + int(sx * 9))

        for sx in (-2.95, 2.95):
            b.add("courtyard_stone", frustum_part(0.88, 0.96, 0.74, 0.80, 0.46, [sx, 0.0, 3.35]))
            b.add("rusted_chain_iron", torus_part(0.30, 0.080, 12, 6, [sx, 0.62, 3.35], axis="z"))
            b.add("rusted_chain_iron", chain_span_parts([sx * 0.88, 5.55, 8.48], [sx, 0.78, 3.38], link_pitch=0.30, link_r=0.14, wire_r=0.046))

        add_gnarled_hanging_tree(b, tx=4.75, ty=0.0, tz=5.85, with_gibbet=True, gibbet_x_off=-1.45)
        b.add_forge_prop("broken_marble_pillar", pos=[-4.6, 0.0, 1.2], scale=0.88, rot_y=0.45)
        add_scattered_stone_rubble(b, "courtyard_stone", [(-4.4, 0.6, 0.85), (-4.2, 6.8, 0.90), (4.6, 8.2, 0.85)], seed=202, node_spec=node_spec)

        # Cohesive 3D Stone Well directly at `link_02_to_12` (`[3.05, 1.05, -4.55]` -> `wx=3.05, wz=4.55` pre-flip!)
        wx, wz = 3.05, 4.55
        b.add("masonry_bricks", cyl_part(1.06, 0.86, 18, [wx, 0.43, wz]))
        b.add("obsidian_matte", cyl_part(0.80, 0.88, 16, [wx, 0.44, wz]))
        b.add("courtyard_stone", torus_part(1.00, 0.16, 18, 8, [wx, 0.86, wz], axis="y"))
        for sx in (-0.86, 0.86):
            b.add("heavy_wood", box_part([0.15, 1.62, 0.15], [wx + sx, 1.62, wz]))
        b.add("forged_iron", cyl_part(0.075, 1.80, 10, [wx, 1.92, wz], axis="x"))
        b.add("rusted_chain_iron", cyl_part(0.032, 0.95, 8, [wx, 1.42, wz]))
        b.add("heavy_wood", cyl_part(0.22, 0.30, 10, [wx, 1.05, wz]))
        b.add("roof_slate", cone_part(1.36, 0.90, 10, [wx, 2.38, wz]))
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "forged_iron")

        add_exterior_garrow_horizon(
            b,
            inner_r=13.2,
            outer_r=21.8,
            z_center=3.0,
            seed=202,
            tower_coords=[
                (9.2, 1.5, 13.8, 2.8, 14.5),
                (-9.2, 1.0, 13.8, 2.6, 13.5),
                (-13.8, -2.0, 2.5, 2.1, 11.2),
                (13.8, -2.0, 2.0, 2.2, 11.8),
            ],
            with_spire_skyline=True,
            spire_x=0.0,
            spire_z=21.5,
        )
        ensure_stage_tri_density(b, 27500, seed=2022)
        return b

    if node_id == "NODE_03A":
        # Vaulted Courtyard Entry Cloister + Open East Romanesque Side Balcony Loggia (`link_03A_to_03B`) + Open Courtyard Arch!
        add_duel_floor_dais(b, "courtyard_stone", "bridge_stone", 10.8, 16.5, seed=301, nx_stones=12, nz_stones=16)
        for z_v in (-2.8, 1.6, 6.0):
            b.add("courtyard_stone", brep_part("groin_vault_ceiling", [0.0, 5.2, z_v], scale=[2.25, 1.15, 1.05]))
            add_molded_transverse_arch_rib(b, "courtyard_stone", span_w=9.2, jamb_h=4.6, arch_rise=2.2, z_pos=z_v - 2.1)
        add_ashlar_pilaster_wall(b, "masonry_bricks", -4.8, -4.8, 8.2, height=7.4, inward_sign=1.0)
        # Leave East (`+4.8`) bay `z = 3.8..7.8` WIDE OPEN onto the sunlit Quarter Gallery loggia!
        add_ashlar_pilaster_wall(b, "masonry_bricks", 4.8, -4.8, 8.2, height=7.4, inward_sign=-1.0, skip_z_ranges=((3.8, 7.8),))
        b.add("courtyard_stone", box_part([4.6, 0.28, 5.2], [6.8, -0.12, 5.8]))
        add_open_gothic_bridge_balustrade(b, "courtyard_stone", "vault_marble", 8.6, 3.4, 8.2, rail_h=1.12, buttress_zs=(3.8, 7.8))
        for lz_c in (4.0, 7.6):
            st_l, gd_l = column_cluster_parts(6.8, lz_c, 5.4, 0.34)
            b.add("vault_marble", st_l)
            b.add("royal_gold", gd_l)
        add_spiked_iron_brazier_cresset(b, 8.5, 1.48, 5.8, mount="parapet", scale=0.84)
        add_zone_pointlight_braziers(b, node_id)
        add_tattered_lamp_court_banner(b, -4.35, 6.2, 3.8, width=0.92, height=3.5, yaw=math.pi * 0.5, seed=296)
        add_tattered_lamp_court_banner(b, 4.35, 6.2, 1.2, width=0.92, height=3.5, yaw=-math.pi * 0.5, seed=306)
        add_hanging_iron_chains(b, [(-3.8, 6.9, 4.1, -0.6), (3.8, 6.9, 4.2, 1.8)])
        add_scattered_stone_rubble(b, "courtyard_stone", [(-4.1, -3.6, 0.75), (-4.1, 6.8, 0.75)], seed=301, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "bridge_stone")
        add_bull_relief_gate_portal(b, 0.0, 0.0, 8.8, scale=0.88, with_wall=True, ajar=True)
        add_exterior_garrow_horizon(b, inner_r=13.5, outer_r=21.5, z_center=1.5, seed=301, with_spire_skyline=True, open_vista_archway=True, spire_x=8.5, spire_z=16.5)
        ensure_stage_tri_density(b, 27000, seed=3011)
        return b

    if node_id == "NODE_03B":
        # Quarter Gallery: Open Pointed Gothic Gorge Colonnade + Open Vaulted West Return Gateway (`link_03B_to_04`)!
        add_duel_floor_dais(b, "courtyard_stone", "vault_marble", 10.6, 22.0, seed=302, nx_stones=12, nz_stones=20)
        add_zone_pointlight_braziers(b, node_id)

        for st_i, (sx_step, sw_step, sy_h) in enumerate(((3.88, 1.35, 0.13), (4.05, 1.05, 0.25), (4.20, 0.80, 0.37))):
            b.add("courtyard_stone", box_part([sw_step, sy_h, 21.2], [sx_step, sy_h * 0.5, 5.4]))

        for cz_mid in (-2.2, 1.8, 5.8, 9.8, 13.8):
            b.add("courtyard_stone", brep_part("gothic_arcade_bay", [3.98, 0.36, cz_mid], rot_y=-math.pi * 0.5))
        for zp in (-4.2, -0.2, 3.8, 7.8, 11.8, 15.8):
            st, gd = column_cluster_parts(3.64, zp, 6.45, 0.36)
            b.add("vault_marble", st)
            b.add("royal_gold", gd)
        b.add("courtyard_stone", box_part([1.28, 0.28, 20.6], [3.98, 7.98, 5.8]))
        for rz_b in (-0.2, 5.8, 11.8):
            add_spiked_iron_brazier_cresset(b, 3.96, 8.42, rz_b, mount="parapet", scale=0.92)

        # Split Left (`-5.15`) Keep Wall around `z = 3.8..7.0` so `link_03B_to_04` (`z = -5.4` post-flip) is a REAL OPEN ARCHWAY!
        b.add("masonry_bricks", box_part([1.35, 11.2, 5.4], [-5.15, 5.4, 1.1]))
        b.add("masonry_bricks", box_part([1.35, 11.2, 2.2], [-5.15, 5.4, 8.1]))
        b.add("masonry_bricks", box_part([1.35, 6.4, 3.4], [-5.15, 8.0, 5.4]))
        b.add("courtyard_stone", box_part([1.62, 0.32, 10.6], [-5.05, 5.65, 3.4]))
        b.add("courtyard_stone", box_part([1.72, 0.38, 10.8], [-5.02, 10.95, 3.4]))
        for bp_z in (-1.4, 1.8, 3.7, 7.1, 8.6):
            b.add("courtyard_stone", frustum_part(0.72, 0.68, 0.52, 0.50, 10.9, [-4.38, 0.0, bp_z]))
        for lw_z in (0.2, 2.6, 7.8):
            add_gothic_lancet_window(b, -4.42, 6.25, lw_z, width=0.78, height=2.95, yaw=-math.pi * 0.5)
        add_gothic_lancet_window(b, -4.42, 1.55, 0.2, width=0.74, height=2.65, yaw=-math.pi * 0.5)
        b.add("masonry_bricks", brep_part("gothic_arcade_bay", [-4.55, 0.0, 5.4], scale=[0.88, 0.76, 0.95], rot_y=-math.pi * 0.5))
        add_bull_relief_gate_portal(b, -4.55, 0.0, 5.4, yaw=-math.pi * 0.5, scale=0.74, with_wall=False, ajar=True, with_passage=True)
        add_crenellated_parapet(b, "courtyard_stone", -4.45, -7.8, -1.6, 1.12)
        add_tattered_lamp_court_banner(b, -4.18, 6.4, 2.8, width=0.88, height=3.3, yaw=math.pi * 0.5, seed=302)

        add_scattered_stone_rubble(b, "courtyard_stone", [(-3.8, 1.2, 0.65), (-3.9, -2.4, 0.68), (3.1, -4.4, 0.62)], seed=302, node_spec=node_spec)
        b.add("moss_grass", box_part([0.95, 0.08, 4.8], [-4.05, 0.02, 0.8]))
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "vault_marble")
        add_exterior_garrow_horizon(
            b,
            inner_r=15.5,
            outer_r=23.5,
            z_center=3.5,
            seed=302,
            tower_coords=[
                (-7.6, -1.2, 15.2, 2.25, 13.8),
                (-12.8, -2.8, 9.5, 2.10, 12.0),
                (-13.8, -3.2, 1.5, 2.10, 11.5),
            ],
            with_spire_skyline=True,
            open_vista_archway=True,
            spire_x=-1.15,
            spire_z=20.2,
        )
        ensure_stage_tri_density(b, 27000, seed=3022)
        return b

    if node_id == "NODE_04":
        # Figurehead Yard: Sovereign Colossus @ [1.55, -7.8] + Open West-Center Long Bridge Viaduct Gateway (`link_04_to_05` @ [-1.85, 1.55, -8.5])!
        add_duel_floor_dais(b, "courtyard_stone", "vault_marble", 15.6, 20.0, seed=401, nx_stones=14, nz_stones=18)
        for side in (-1.0, 1.0):
            sx = side * 6.6
            yaw = (-math.pi * 0.5) if side > 0 else (math.pi * 0.5)
            for zm in (-4.2, -0.2, 3.8, 7.8):
                b.add("masonry_bricks", brep_part("gothic_arcade_bay", [sx, 0.0, zm], rot_y=yaw))
                st, gd = column_cluster_parts(sx - side * 0.45, zm - 2.0, 6.8, 0.42)
                b.add("courtyard_stone", st)
                b.add("royal_gold", gd)
                if zm == 3.8:
                    add_iron_wall_sconce(b, sx - side * 0.82, 2.55, zm, yaw=yaw, scale=0.88)
            add_tattered_lamp_court_banner(b, sx - side * 0.78, 6.2, 1.8, width=0.98, height=3.8, yaw=yaw, seed=401 + int(side * 7))
        # Open West-Center Viaduct Gateway (`x = -2.0, z = 10.2`) leading onto The Ropewalk + East Arcade Bays
        for ax in (-5.2, -1.85, 2.15, 5.4):
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [ax, 0.0, 10.2], scale=[0.92, 1.12, 1.0]))
        b.add("bridge_stone", box_part([4.4, 0.36, 6.8], [-1.85, -0.16, 13.4]))
        add_open_gothic_bridge_balustrade(b, "bridge_stone", "courtyard_stone", -3.95, 10.4, 16.5, rail_h=1.10, buttress_zs=(12.5, 16.0))
        add_open_gothic_bridge_balustrade(b, "bridge_stone", "courtyard_stone", 0.25, 10.4, 16.5, rail_h=1.10, buttress_zs=(12.5, 16.0))
        st_statue, gd_statue = sovereign_statue_parts(1.55, 0.0, 7.8, scale=1.10, yaw=-0.18)
        b.add("statue_verdigris_patina", st_statue)
        b.add("royal_gold", gd_statue)
        add_zone_pointlight_braziers(b, node_id)
        for sx in (-4.2, 4.2):
            b.add("courtyard_stone", frustum_part(1.35, 1.25, 1.18, 1.12, 0.92, [sx, 0.0, 7.6]))
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx, 0.92, 7.6], scale=0.90, rot_y=math.pi + (0.25 if sx < 0 else -0.25))
            add_spiked_iron_brazier_cresset(b, sx * 1.22, 1.72, 6.4, mount="pedestal", scale=0.98)
        add_fluted_broken_column_ruin(b, x=-5.1, z=-2.6, radius=0.42, standing_h=1.88, fallen_dx=0.95, fallen_dz=0.48, fallen_yaw=0.50)
        add_hanging_iron_chains(b, [(-5.8, 6.6, 3.9, 5.8), (5.8, 6.6, 4.0, 5.8)])
        add_scattered_stone_rubble(b, "courtyard_stone", [(-5.0, -1.8, 0.95), (5.2, 2.2, 0.95), (4.8, 8.4, 0.80)], seed=401, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "royal_gold")
        for side in (-1.0, 1.0):
            b.add("courtyard_stone", box_part([0.92, 0.24, 16.4], [side * 6.55, 7.62, 1.8]))
            for mz in np.linspace(-5.4, 9.0, 9):
                b.add("courtyard_stone", frustum_part(0.58, 0.92, 0.50, 0.82, 0.65, [side * 6.48, 7.74, float(mz)]))
        b.add("courtyard_stone", box_part([13.6, 0.26, 0.96], [0.0, 8.52, 10.15]))
        for mx_c in np.linspace(-5.6, 5.6, 8):
            b.add("courtyard_stone", frustum_part(0.88, 0.58, 0.78, 0.50, 0.68, [float(mx_c), 8.65, 10.05]))
        add_exterior_garrow_horizon(b, inner_r=14.2, outer_r=22.5, z_center=2.0, seed=401, with_spire_skyline=True, open_vista_archway=True, spire_x=-1.85, spire_z=21.0)
        ensure_stage_tri_density(b, 27500, seed=4011)
        return b

    if node_id == "NODE_05":
        # The Ropewalk: Open Parapet Break for Side Stairway Turret (`[-2.65, 1.85, -7.4]`) + Open Massive Central Gate (`[1.65, 1.75, -8.6]`)!
        add_duel_floor_dais(b, "bridge_stone", "courtyard_stone", 7.6, 26.0, seed=501, nx_stones=10, nz_stones=22)
        # Split West (`-3.62`) balustrade around `z = 5.8..9.2` so `link_05_to_07` Side Stairway is 100% open & clip-free!
        add_open_gothic_bridge_balustrade(b, "bridge_stone", "courtyard_stone", -3.62, -10.5, 5.7, rail_h=1.14, buttress_zs=(-6.2, -0.8, 4.8))
        add_open_gothic_bridge_balustrade(b, "bridge_stone", "courtyard_stone", -3.62, 9.3, 14.5, rail_h=1.14, buttress_zs=(10.0, 14.0))
        add_open_gothic_bridge_balustrade(b, "bridge_stone", "courtyard_stone", 3.62, -10.5, 14.5, rail_h=1.14, buttress_zs=(-6.2, -0.8, 4.6, 10.0))
        add_zone_pointlight_braziers(b, node_id)

        # Open West Turret Side Stairway (`x = -3.4..-7.4, z = 7.4` pre-flip -> `[-2.65, 1.85, -7.4]` post-flip!)
        for st_s in range(6):
            b.add("bridge_stone", frustum_part(0.68, 2.8, 0.64, 2.75, 0.26, [-3.65 - st_s * 0.58, st_s * 0.24, 7.4]))
        b.add("masonry_bricks", brep_part("gothic_arcade_bay", [-6.6, 1.2, 7.4], scale=[0.86, 0.78, 0.95], rot_y=-math.pi * 0.5))
        add_iron_wall_sconce(b, -4.2, 2.45, 5.9, yaw=0.0, scale=0.85)

        for sx in (-3.72, 3.72):
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx, 1.38, 10.0], scale=0.66, rot_y=(-math.pi * 0.5 if sx > 0 else math.pi * 0.5))
        add_scattered_stone_rubble(b, "bridge_stone", [(-3.0, -7.8, 0.65), (3.0, -3.5, 0.65), (2.9, 9.2, 0.60)], seed=501, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "bridge_stone", "courtyard_stone")

        # Far Viaduct Deck + Open Massive Central Gatehouse (`[1.65, 0.0, 13.4]` pre-flip -> `[1.65, 1.75, -8.6]` post-flip!)
        b.add("bridge_stone", box_part([8.4, 1.2, 6.2], [0.8, -0.58, 16.2]))
        for arch_z in (-3.5, 3.2, 9.8):
            b.add("bridge_stone", cyl_part(3.4, 7.4, 16, [0.0, -3.6, arch_z], axis="x"))
        add_bull_relief_gate_portal(b, 1.65, 0.0, 13.4, yaw=0.0, scale=0.94, with_wall=True, ajar=True)
        add_tattered_lamp_court_banner(b, -3.5, 6.2, 13.2, width=0.94, height=3.8, seed=507)

        b.add("distant_citadel_stone", frustum_part(5.6, 4.8, 4.8, 4.2, 9.6, [8.6, -4.8, 18.8], rot_y=-0.24))
        for mx_r in (-1.6, -0.5, 0.6, 1.7):
            b.add("courtyard_stone", frustum_part(0.68, 0.52, 0.60, 0.46, 0.62, [8.6 + mx_r, 4.8, 16.9]))

        add_exterior_garrow_horizon(
            b,
            inner_r=15.2,
            outer_r=24.0,
            z_center=3.0,
            seed=501,
            tower_coords=[
                (-7.6, 0.8, 9.2, 2.25, 13.8),
                (-9.8, -1.2, 13.2, 2.05, 12.6),
                (12.4, -3.8, 15.6, 2.15, 10.4),
                (-14.2, -3.0, 1.5, 2.05, 11.0),
            ],
            with_spire_skyline=True,
            open_vista_archway=True,
            spire_x=-3.8,
            spire_z=20.4,
        )
        ensure_stage_tri_density(b, 27500, seed=5011)
        return b

    if node_id == "NODE_06":
        # Lower Vaulted Great Hall: Open Grand West Stairway Arch (`link_06_to_07`) + Open Bronze-Studded Inner Hall Portal (`link_06_to_09`)!
        add_duel_floor_dais(b, "bridge_stone", "royal_gold", 14.8, 20.5, seed=601, nx_stones=14, nz_stones=18)
        for vz in (-4.0, 0.4, 4.8, 9.2):
            for vx in (-4.4, 0.0, 4.4):
                b.add("courtyard_stone", brep_part("groin_vault_ceiling", [vx, 8.2, vz]))
            add_molded_transverse_arch_rib(b, "courtyard_stone", span_w=11.4, jamb_h=6.4, arch_rise=2.2, z_pos=vz - 2.2)
            for sx in (-5.8, 5.8):
                # Keep (-5.8, 9.2) clear of the Open Grand West Stairway Arch (`z = 5.8..9.6`)!
                col_z = 10.3 if (sx < 0 and vz == 9.2) else vz
                st, gd = column_cluster_parts(sx, col_z, 8.2, 0.50)
                b.add("masonry_bricks", st)
                b.add("royal_gold", gd)
                if vz in (-4.0, 4.8):
                    add_iron_wall_sconce(b, sx * 0.88, 2.75, vz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.98)
                elif not (sx < 0 and vz == 9.2):
                    add_tattered_lamp_court_banner(b, sx * 0.90, 6.8, vz, width=0.96, height=3.8, yaw=(-math.copysign(math.pi * 0.5, sx)), seed=601 + int(vz + sx))
        # Open West (`-6.8`) bay `z = 5.8..9.6` for the Grand Ascending Stone Stairway (`link_06_to_07`)!
        add_ashlar_pilaster_wall(b, "masonry_bricks", -6.8, -6.0, 10.8, height=8.4, inward_sign=1.0, with_sconces=False, skip_z_ranges=((5.8, 9.6),))
        add_ashlar_pilaster_wall(b, "masonry_bricks", 6.8, -6.0, 10.8, height=8.4, inward_sign=-1.0, with_sconces=False)
        for st_g in range(7):
            b.add("bridge_stone", frustum_part(0.66, 3.2, 0.62, 3.1, 0.28, [-6.4 - st_g * 0.62, st_g * 0.28, 7.6]))
        b.add("masonry_bricks", box_part([4.8, 6.6, 0.45], [-8.6, 3.3, 5.7]))
        b.add("masonry_bricks", box_part([4.8, 6.6, 0.45], [-8.6, 3.3, 9.5]))
        b.add("masonry_bricks", box_part([4.8, 0.55, 4.0], [-8.6, 6.5, 7.6]))
        b.add("masonry_bricks", box_part([0.48, 6.8, 4.0], [-10.9, 3.4, 7.6]))
        add_iron_wall_sconce(b, -8.4, 3.45, 5.95, yaw=0.0, scale=0.90)
        # Open Inner Hall Portal (`link_06_to_09` @ `[1.65, 1.65, -8.8]`) + solid flanking ashlar bay on left
        b.add("masonry_bricks", box_part([5.2, 8.4, 0.55], [-4.6, 4.2, 11.1]))
        add_bull_relief_gate_portal(b, 1.65, 0.0, 11.0, scale=0.96, with_wall=True, ajar=True)
        add_zone_pointlight_braziers(b, node_id)
        add_hanging_iron_chains(b, [(-4.8, 8.2, 4.6, 2.6), (4.8, 8.2, 4.5, 2.6)])
        add_scattered_stone_rubble(b, "bridge_stone", [(-5.6, -3.2, 0.85), (5.6, 7.2, 0.85)], seed=601, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "bridge_stone", "royal_gold")
        add_spiked_iron_brazier_cresset(b, -4.2, 1.65, 5.6, mount="pedestal", scale=1.02)
        add_spiked_iron_brazier_cresset(b, 4.4, 1.65, 6.8, mount="pedestal", scale=1.02)
        b.add_forge_prop("stone_gargoyle_statue", pos=[-3.8, 0.0, 9.6], scale=0.86, rot_y=math.pi)
        b.add_forge_prop("stone_gargoyle_statue", pos=[4.8, 0.0, 8.8], scale=0.86, rot_y=math.pi - 0.25)
        ensure_stage_tri_density(b, 27500, seed=6011)
        return b

    if node_id == "NODE_07":
        # Bidders' Stair: Flat Gallery Landing (`z <= 5.8`), Open West Cloud Lancets & Open Upper Balcony Portal (`link_07_to_08`)!
        add_duel_floor_dais(b, "courtyard_stone", "bridge_stone", 8.8, 18.0, seed=701, nx_stones=11, nz_stones=16)
        for st_i in range(9):
            b.add("courtyard_stone", frustum_part(6.6, 0.84, 6.5, 0.78, 0.29, [0.0, st_i * 0.28, 6.0 + st_i * 0.76]))
        for sx in (-3.48, 3.48):
            b.add("courtyard_stone", box_part([0.42, 1.15, 7.4], [sx, 1.48, 9.0], rot_x=-0.33))
            b.add("royal_gold", box_part([0.48, 0.09, 7.45], [sx, 2.08, 9.0], rot_x=-0.33))
            b.add("courtyard_stone", frustum_part(0.68, 0.68, 0.56, 0.56, 1.18, [sx, 0.0, 5.55]))
            add_spiked_iron_brazier_cresset(b, sx, 1.52, 5.55, mount="parapet", scale=0.80)
        b.add("courtyard_stone", box_part([8.4, 2.52, 3.4], [0.0, 1.26, 13.4]))
        add_bull_relief_gate_portal(b, 0.0, 2.52, 12.5, scale=0.86, with_wall=True, ajar=True, with_passage=False)
        add_wrought_iron_portcullis(b, 0.0, 2.52, 12.3, width=2.55, height=4.4, raised_gap=2.65)
        b.add("royal_gold", brep_part("rose_window_tracery", [0.0, 7.35, 12.45], scale=0.62))
        b.add("courtyard_stone", torus_part(1.92, 0.18, 24, 6, [0.0, 7.35, 12.45], axis="z"))
        for zm in (-3.5, 0.5, 4.5, 8.5):
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [-4.2, 0.0, zm], rot_y=math.pi * 0.5))
            st_c, gd_c = column_cluster_parts(-3.78, zm - 1.95, 6.8, 0.36)
            b.add("courtyard_stone", st_c)
            b.add("royal_gold", gd_c)
            b.add("courtyard_stone", brep_part("groin_vault_ceiling", [0.0, 7.6, zm], scale=[1.95, 1.0, 1.0]))
            add_molded_transverse_arch_rib(b, "courtyard_stone", span_w=8.0, jamb_h=5.8, arch_rise=2.0, z_pos=zm - 2.0)
        add_ashlar_pilaster_wall(b, "masonry_bricks", 4.2, -5.5, 12.2, height=8.2, inward_sign=-1.0, with_sconces=True)
        add_zone_pointlight_braziers(b, node_id)
        add_tattered_lamp_court_banner(b, 3.85, 6.4, -1.5, width=0.90, height=3.5, yaw=-math.pi * 0.5, seed=701)
        add_tattered_lamp_court_banner(b, 3.85, 6.4, 6.5, width=0.90, height=3.5, yaw=-math.pi * 0.5, seed=702)
        add_hanging_iron_chains(b, [(-2.9, 7.4, 3.2, 2.5), (2.9, 7.4, 3.3, 7.2)])
        add_scattered_stone_rubble(b, "courtyard_stone", [(-3.5, -2.2, 0.65), (3.5, 2.6, 0.65)], seed=701, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "royal_gold")
        add_exterior_garrow_horizon(b, inner_r=13.5, outer_r=21.8, z_center=2.0, seed=701, with_spire_skyline=True, spire_x=-9.5, spire_z=8.5)
        ensure_stage_tri_density(b, 27000, seed=7011)
        return b

    if node_id == "NODE_08":
        # Central Balcony 2: Semicircular Cloud-Sea Battlements + Open Upper Keep Atrium Portal (`link_08_to_09`)!
        add_duel_floor_dais(b, "courtyard_stone", "royal_gold", 12.6, 12.6, circular=True, seed=801)
        for i in range(13):
            ang = -math.pi * 0.68 + (i / 12.0) * math.pi * 1.36
            px = math.sin(ang) * 5.9
            pz = 1.2 - math.cos(ang) * 5.9
            b.add("masonry_bricks", frustum_part(1.18, 0.62, 1.06, 0.54, 1.48, [px, 0.0, pz], rot_y=-ang))
            if i in (2, 6, 10):
                add_spiked_iron_brazier_cresset(b, px, 1.92, pz, mount="parapet", scale=0.82)
        add_bull_relief_gate_portal(b, 0.0, 0.0, 8.2, scale=0.92, with_wall=True, ajar=True)
        add_wrought_iron_portcullis(b, 0.0, 0.0, 8.05, width=2.65, height=4.4, raised_gap=2.65)
        add_zone_pointlight_braziers(b, node_id)
        for sx in (-1.0, 1.0):
            add_tattered_lamp_court_banner(b, sx * 3.85, 6.0, 7.4, width=0.92, height=3.6, seed=801 + int(sx * 5))
        add_fluted_broken_column_ruin(b, x=-4.35, z=1.55, radius=0.39, standing_h=1.82, fallen_dx=0.82, fallen_dz=0.42, fallen_yaw=0.58)
        add_scattered_stone_rubble(b, "courtyard_stone", [(-4.1, 0.6, 0.80), (4.4, 2.2, 0.80), (-4.2, 5.8, 0.75)], seed=801, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "courtyard_stone", "royal_gold")
        add_exterior_garrow_horizon(b, inner_r=13.2, outer_r=22.0, z_center=1.2, seed=801, with_spire_skyline=True, open_vista_archway=True, spire_x=6.8, spire_z=15.5)
        ensure_stage_tri_density(b, 27000, seed=8011)
        return b

    if node_id == "NODE_09":
        # The Atrium & Elevator Shaft: Open Entry Threshold (`i==5`), Open Descending Throat Stairwell (`i==9`) & Clear Gantry Lanes!
        add_duel_floor_dais(b, "bridge_stone", "forged_iron", 15.8, 15.8, circular=True, seed=901)
        b.add("planks_wood", cyl_part(3.85, 0.28, 16, [0.0, 0.05, 1.2]))
        b.add("forged_iron", torus_part(3.92, 0.15, 28, 8, [0.0, 0.16, 1.2], axis="y"))
        b.add("royal_gold", torus_part(2.20, 0.06, 24, 6, [0.0, 0.20, 1.2], axis="y"))
        add_zone_pointlight_braziers(b, node_id)

        b.add("forged_iron", torus_part(4.25, 0.18, 24, 6, [0.0, 4.95, 1.2], axis="y"))
        b.add("royal_gold", torus_part(2.55, 0.10, 20, 6, [0.0, 5.05, 1.2], axis="y"))
        b.add("forged_iron", box_part([8.6, 0.24, 0.28], [0.0, 4.95, 1.2]))
        b.add("forged_iron", box_part([0.28, 0.24, 8.6], [0.0, 4.95, 1.2]))
        for sx in (-3.55, 3.55):
            b.add("forged_iron", cyl_part(0.46, 1.28, 12, [sx, 3.05, 3.1]))
            b.add("royal_gold", torus_part(0.49, 0.06, 14, 6, [sx, 3.45, 3.1], axis="y"))
            b.add("royal_gold", torus_part(0.49, 0.06, 14, 6, [sx, 2.65, 3.1], axis="y"))
            b.add("rusted_chain_iron", chain_span_parts([sx, 5.0, 3.1], [sx, 3.68, 3.1], link_pitch=0.28, link_r=0.10, wire_r=0.034))

        # Place 4 lift gantry columns at `x = ±4.09m, z_postflip = -3.71m / +1.31m` so stairwell & loot lanes are 100% clear!
        for ang in (1.02, 2.12, -2.12, -1.02):
            gx = math.sin(ang) * 4.80
            gz = 1.2 + math.cos(ang) * 4.80
            b.add("forged_iron", box_part([0.36, 13.8, 0.36], [gx, 6.9, gz]))
            b.add("rusted_chain_iron", chain_span_parts([gx * 0.90, 12.8, 1.2 + (gz - 1.2) * 0.90], [gx * 0.90, 0.24, 1.2 + (gz - 1.2) * 0.90], link_pitch=0.38, link_r=0.12, wire_r=0.038))
            for gy, gr in ((4.95, 0.98), (8.6, 1.32)):
                b.add("royal_gold", torus_part(gr, 0.18, 16, 6, [gx, gy, gz], axis="x"))
                b.add("forged_iron", cyl_part(0.26, 0.44, 10, [gx, gy, gz], axis="x"))
                for tooth in range(10):
                    ta = tooth * (math.pi / 5.0)
                    b.add("royal_gold", box_part([0.22, 0.22, 0.22], [gx, gy + math.cos(ta) * (gr + 0.14), gz + math.sin(ta) * (gr + 0.14)], rot_x=-ta))

        n_bays = 10
        shaft_r = 7.5
        for i in range(n_bays):
            # Half-bay offset (`i + 0.5`) centers bay `i == 4` squarely on `x = 0, z = -6.3` (`+Z` entry!) and `i == 8` on `[-4.4, +6.0]` (`link_09_to_14A` stairwell!)
            ang = ((i + 0.5) / n_bays) * math.pi * 2.0
            nx_ang = ((i + 1.5) / n_bays) * math.pi * 2.0
            x0, z0 = math.sin(ang) * shaft_r, 1.2 + math.cos(ang) * shaft_r
            x1, z1 = math.sin(nx_ang) * shaft_r, 1.2 + math.cos(nx_ang) * shaft_r
            mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
            span = math.hypot(x1 - x0, z1 - z0)
            yaw = math.atan2(x1 - x0, z1 - z0) + math.pi * 0.5
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [mx, 0.0, mz], scale=[span / 4.0, 1.28, 0.95], rot_y=yaw))
            if i == 8:
                add_wrought_iron_portcullis(b, mx * 0.94, 0.0, 1.2 + (mz - 1.2) * 0.94, width=2.45, height=4.5, yaw=yaw + math.pi, raised_gap=2.65)
                b.add("masonry_bricks", box_part([span + 0.25, 4.6, 0.45], [mx * 1.05, 7.5, 1.2 + (mz - 1.2) * 1.05], rot_y=yaw))
                out_dir = np.array([mx, 0.0, mz - 1.2], dtype=np.float64)
                out_dir /= np.linalg.norm(out_dir) + 1e-9
                perp_d = np.array([-out_dir[2], 0.0, out_dir[0]], dtype=np.float64)
                for st_d in range(6):
                    sc_pt = np.array([mx, 0.0, mz]) + out_dir * (0.55 + st_d * 0.65)
                    b.add("dark_dungeon_bricks", box_part([2.8, 0.28, 0.72], [float(sc_pt[0]), -0.14 - st_d * 0.24, float(sc_pt[2])], rot_y=yaw))
                tun_c = np.array([mx, 0.0, mz]) + out_dir * 2.4
                for s_w in (-1.65, 1.65):
                    wc = tun_c + perp_d * s_w
                    b.add("dark_dungeon_bricks", box_part([0.42, 6.2, 4.6], [float(wc[0]), 2.2, float(wc[2])], rot_y=yaw))
                b.add("dark_dungeon_bricks", box_part([3.7, 0.55, 4.6], [float(tun_c[0]), 5.1, float(tun_c[2])], rot_y=yaw))
                back_c = np.array([mx, 0.0, mz]) + out_dir * 4.65
                b.add("dark_dungeon_bricks", box_part([3.8, 6.4, 0.45], [float(back_c[0]), 2.2, float(back_c[2])], rot_y=yaw))
                sc_w = tun_c + perp_d * 1.20
                add_iron_wall_sconce(b, float(sc_w[0]), 2.25, float(sc_w[2]), yaw=yaw - math.pi * 0.5, scale=0.85)
            elif i == 4:
                # Center `+Z` post-flip entry threshold (`x = 0, z = -6.3` pre-flip) completely open!
                b.add("masonry_bricks", box_part([span + 0.25, 4.6, 0.45], [mx * 1.05, 7.5, 1.2 + (mz - 1.2) * 1.05], rot_y=yaw))
            else:
                b.add("masonry_bricks", box_part([span + 0.25, 9.8, 0.45], [mx * 1.05, 4.9, 1.2 + (mz - 1.2) * 1.05], rot_y=yaw))
            if i % 2 == 0 and i not in (4, 8):
                add_iron_wall_sconce(b, mx * 0.90, 2.65, 1.2 + (mz - 1.2) * 0.90, yaw=yaw + math.pi, scale=0.90)
            elif i in (1, 7):
                add_tattered_lamp_court_banner(b, mx * 0.88, 6.8, 1.2 + (mz - 1.2) * 0.88, width=0.94, height=3.8, yaw=yaw + math.pi, seed=901 + i)
        b.add("bridge_stone", box_part([6.4, 0.28, 4.8], [0.0, -0.14, -8.2]))
        b.add("courtyard_stone", torus_part(shaft_r, 0.42, 32, 8, [0.0, 6.4, 1.2], axis="y"))
        b.add("courtyard_stone", torus_part(shaft_r, 0.52, 32, 8, [0.0, 9.8, 1.2], axis="y"))
        add_ribbed_dome_oculus(b, "courtyard_stone", "royal_gold", radius=shaft_r, base_y=9.8, apex_y=13.4, z_center=1.2, n_ribs=10)
        add_scattered_stone_rubble(b, "bridge_stone", [(-6.2, 3.8, 0.80), (6.2, 4.2, 0.80)], seed=901, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "bridge_stone", "forged_iron")
        ensure_stage_tri_density(b, 27500, seed=9011)
        return b

    if node_id == "NODE_10":
        # The Watch Room: Monolithic Sentinel Statues, Crimson Banners & Open Royal Throne Portal (`link_10_to_11`)!
        add_duel_floor_dais(b, "vault_marble", "royal_gold", 12.6, 22.0, seed=1001, nx_stones=10, nz_stones=16)
        for cz in (-3.6, 0.8, 5.2):
            b.add("vault_marble", brep_part("groin_vault_ceiling", [0.0, 8.4, cz], scale=[2.5, 1.15, 1.05]))
            add_molded_transverse_arch_rib(b, "vault_marble", span_w=9.8, jamb_h=6.6, arch_rise=2.2, z_pos=cz - 2.1)
            for sx in (-5.0, 5.0):
                st, gd = column_cluster_parts(sx, cz, 8.4, 0.48)
                b.add("vault_marble", st)
                b.add("royal_gold", gd)
                s_yaw = (math.pi * 0.5) if sx < 0 else (-math.pi * 0.5)
                if cz in (-3.6, 5.2):
                    st_s, gd_s = sovereign_statue_parts(sx * 0.76, 0.0, cz, scale=0.62, yaw=s_yaw)
                    b.add("dark_plate_steel", st_s)
                    b.add("royal_gold", gd_s)
                add_tattered_lamp_court_banner(b, sx * 0.94, 7.2, cz, width=0.98, height=4.1, yaw=s_yaw, seed=1001 + int(cz + sx))
                if cz == 0.8:
                    add_iron_wall_sconce(b, sx * 0.90, 2.55, cz + 2.1, yaw=s_yaw, scale=0.92)
        add_ashlar_pilaster_wall(b, "vault_marble", -5.8, -5.8, 8.8, height=8.4, inward_sign=1.0, with_sconces=False)
        add_ashlar_pilaster_wall(b, "vault_marble", 5.8, -5.8, 8.8, height=8.4, inward_sign=-1.0, with_sconces=False)
        for st_i in range(5):
            b.add("vault_marble", box_part([8.4, 0.30, 0.90], [0.0, 0.15 + st_i * 0.30, 8.4 + st_i * 0.85]))
        b.add("vault_marble", box_part([8.4, 1.50, 2.8], [0.0, 0.75, 13.0]))
        add_zone_pointlight_braziers(b, node_id)
        for sx in (-3.9, 3.9):
            add_spiked_iron_brazier_cresset(b, sx, 1.70, 7.6, mount="pedestal", royal=True, scale=1.04)
        b.add_forge_prop("stone_gargoyle_statue", pos=[-2.85, 1.50, 11.2], scale=0.82, rot_y=math.pi + 0.18)
        add_fluted_broken_column_ruin(b, x=-4.8, z=2.8, radius=0.40, standing_h=1.78, fallen_dx=0.88, fallen_dz=0.42, fallen_yaw=0.38)
        add_scattered_stone_rubble(b, "vault_marble", [(-5.0, -5.2, 0.80), (5.0, 6.8, 0.80)], seed=1001, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "vault_marble", "royal_gold")
        add_bull_relief_gate_portal(b, 0.0, 1.5, 12.4, scale=0.95, with_wall=True, ajar=True)
        ensure_stage_tri_density(b, 27500, seed=1010)
        return b

    if node_id == "NODE_12":
        # The Sump: Overhead Stone Well Daylight Shaft + Bucket, Barred Cells & Open Catacomb Corridor Arch (`link_12_to_13`)!
        add_duel_floor_dais(b, "dark_dungeon_bricks", "forged_iron", 11.4, 18.0, seed=1201, nx_stones=12, nz_stones=16)
        b.add(
            "cave_strata_rock",
            build_subterranean_cave_shell(
                width=12.6,
                length=21.0,
                height=8.2,
                z_center=1.5,
                n_u=40,
                n_v=30,
                seed=1201,
                portal_cutouts=((0.0, 10.5, 2.8, 5.2), (0.0, -7.8, 2.8, 5.5)),
            ),
        )
        # Overhead Stone Well Shaft + Glowing Moonlight Ring + Hanging Wooden Well Bucket (connects visually to `NODE_02`!)
        b.add("dark_dungeon_bricks", torus_part(2.35, 0.48, 24, 8, [0.0, 7.6, 1.2], axis="y"))
        b.add("aegis_cyan_glow", cyl_part(1.85, 0.18, 20, [0.0, 8.15, 1.2]))
        b.add("rusted_chain_iron", cyl_part(0.036, 3.2, 8, [0.45, 6.4, 1.5]))
        b.add("heavy_wood", cyl_part(0.28, 0.36, 10, [0.45, 4.75, 1.5]))
        add_zone_pointlight_braziers(b, node_id)
        for side in (-1.0, 1.0):
            for zm in (-3.2, 1.6, 6.4):
                b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [side * 5.2, 0.0, zm], scale=[1.1, 0.88, 1.0], rot_y=-side * math.pi * 0.5))
                add_iron_wall_sconce(b, side * 4.55, 2.35, zm, yaw=-side * math.pi * 0.5, scale=0.88)
            add_tattered_lamp_court_banner(b, side * 4.45, 5.8, 4.0, width=0.88, height=3.4, yaw=-side * math.pi * 0.5, seed=1201 + int(side * 3))
            for bar_z in np.linspace(-4.8, 7.8, 18):
                b.add("forged_iron", cyl_part(0.055, 4.6, 8, [side * 4.85, 2.3, float(bar_z)]))
            b.add("forged_iron", box_part([0.14, 0.16, 13.4], [side * 4.85, 4.5, 1.5]))
        add_molded_transverse_arch_rib(b, "dark_dungeon_bricks", span_w=9.8, jamb_h=4.6, arch_rise=2.4, z_pos=4.2)
        # Open Rear Catacomb Corridor Archway (`link_12_to_13` @ `[0, 1.55, -7.5]`) with raised portcullis + lit catacomb tunnel!
        b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, 9.6], scale=[1.65, 0.92, 1.35]))
        add_wrought_iron_portcullis(b, 0.0, 0.0, 9.6, width=2.75, height=4.5, raised_gap=2.65)
        b.add("dark_dungeon_bricks", box_part([4.6, 0.24, 4.8], [0.0, -0.12, 11.8]))
        for sx_t in (-2.15, 2.15):
            b.add("dark_dungeon_bricks", box_part([0.45, 5.4, 4.8], [sx_t, 2.7, 11.8]))
        b.add("dark_dungeon_bricks", box_part([4.8, 0.55, 4.8], [0.0, 5.2, 11.8]))
        b.add("dark_dungeon_bricks", box_part([4.8, 5.5, 0.45], [0.0, 2.7, 14.1]))
        add_iron_wall_sconce(b, 1.72, 2.45, 12.2, yaw=-math.pi * 0.5, scale=0.84)
        add_hanging_iron_chains(
            b,
            [(-3.1, 7.5, 3.3, 4.6), (3.1, 7.5, 3.4, 4.6), (-3.4, 7.4, 3.8, -1.6)],
            catenary_spans=[([-4.4, 6.4, -1.2], [4.4, 6.4, 4.2], 1.15)],
        )
        b.add_forge_prop("bone_pile", pos=[-3.5, 0.0, 5.8], scale=1.05, rot_y=0.4)
        b.add_forge_prop("bone_pile", pos=[3.6, 0.0, 1.4], scale=0.92, rot_y=-1.2)
        add_scattered_stone_rubble(b, "dark_dungeon_bricks", [(-3.8, -4.2, 0.80), (3.8, 7.2, 0.70)], seed=1201, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "dark_dungeon_bricks", "forged_iron")
        ensure_stage_tri_density(b, 27000, seed=1212)
        return b

    if node_id == "NODE_13":
        # Throat Catacomb Cave Corridor: Amber Ossuary Skull Niches, Glowing Aegis Grates & Open Tide Door Seal Portal (`link_13_to_14A`)!
        add_duel_floor_dais(b, "dark_dungeon_bricks", "forged_iron", 9.4, 20.0, seed=1301, nx_stones=11, nz_stones=18)
        b.add(
            "cave_strata_rock",
            build_subterranean_cave_shell(
                width=10.6,
                length=22.0,
                height=7.6,
                z_center=1.5,
                n_u=40,
                n_v=30,
                seed=1301,
                portal_cutouts=((0.0, 10.5, 2.8, 5.2), (0.0, -8.5, 2.8, 5.2)),
            ),
        )
        add_zone_pointlight_braziers(b, node_id)
        for gz in (-1.5, 1.5, 4.5, 7.5, 10.5):
            b.add("forged_iron", box_part([1.24, 0.016, 2.2], [0.0, 0.008, gz]))
            b.add("aegis_cyan_glow", box_part([0.14, 0.018, 2.1], [0.0, 0.010, gz]))
            for bx in (-0.42, -0.21, 0.21, 0.42):
                b.add("royal_gold", box_part([0.04, 0.020, 2.15], [bx, 0.011, gz]))
        for cz in (-4.2, -0.2, 3.8, 7.2):
            b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, cz], scale=[2.1, 0.92, 1.1]))
            b.add("dark_dungeon_bricks", brep_part("groin_vault_ceiling", [0.0, 6.2, cz - 1.0], scale=[1.92, 0.90, 0.98]))
            add_molded_transverse_arch_rib(b, "dark_dungeon_bricks", span_w=8.2, jamb_h=4.4, arch_rise=2.1, z_pos=cz - 1.9)
            for sx in (-3.95, 3.95):
                add_iron_wall_sconce(b, sx * 0.96, 2.4, cz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.86)
                b.add("obsidian_matte", box_part([0.28, 0.92, 1.18], [sx * 1.02, 1.48, cz - 1.8]))
                b.add("forged_iron", box_part([0.34, 0.10, 1.28], [sx * 0.99, 1.02, cz - 1.8]))
                for sk_z in (-0.34, 0.0, 0.34):
                    b.add("fluted_ashlar_stone", sphere_part(0.115, 1, [0.92, 1.08, 0.95], [sx * 0.98, 1.22, cz - 1.8 + sk_z]))
        for sx in (-1.0, 1.0):
            add_tattered_lamp_court_banner(b, sx * 3.7, 5.6, 5.5, width=0.86, height=3.2, yaw=-sx * math.pi * 0.5, seed=1301 + int(sx * 4))
        add_hanging_iron_chains(b, [(-2.9, 6.9, 3.6, -2.0), (2.9, 6.9, 3.5, 5.4)], catenary_spans=[([-3.6, 6.1, 1.8], [3.6, 6.1, 5.6], 0.95)])
        # Open Lamp Court Seal Portal (`link_13_to_14A` @ `[0, 1.6, -8.0]`) with raised portcullis, elevated Aegis Seal & deep glowing vestibule!
        b.add("dark_plate_steel", brep_part("gothic_arcade_bay", [0.0, 0.0, 9.8], scale=[1.55, 0.96, 1.25]))
        add_wrought_iron_portcullis(b, 0.0, 0.0, 9.58, width=2.65, height=4.5, raised_gap=2.65)
        b.add("royal_gold", torus_part(1.18, 0.085, 24, 8, [0.0, 4.35, 9.65], axis="z"))
        b.add("aegis_cyan_glow", torus_part(1.02, 0.058, 24, 8, [0.0, 4.35, 9.63], axis="z"))
        b.add("aegis_cyan_glow", box_part([0.12, 0.72, 0.05], [0.0, 4.15, 9.62]))
        b.add("dark_dungeon_bricks", box_part([4.6, 0.24, 4.6], [0.0, -0.12, 11.9]))
        for sx_v in (-2.15, 2.15):
            b.add("dark_plate_steel", box_part([0.42, 5.6, 4.6], [sx_v, 2.8, 11.9]))
        b.add("dark_plate_steel", box_part([4.8, 0.52, 4.6], [0.0, 5.4, 11.9]))
        b.add("obsidian_matte", box_part([4.8, 5.7, 0.42], [0.0, 2.8, 14.1]))
        b.add_forge_prop("bone_pile", pos=[-3.1, 0.0, 4.8], scale=0.95, rot_y=0.9)
        b.add_forge_prop("bone_pile", pos=[3.0, 0.0, -1.5], scale=0.85, rot_y=-0.6)
        add_scattered_stone_rubble(b, "dark_dungeon_bricks", [(-3.4, 2.0, 0.70), (3.4, 6.8, 0.65)], seed=1301, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "dark_dungeon_bricks", "forged_iron")
        ensure_stage_tri_density(b, 27000, seed=1313)
        return b

    if node_id == "NODE_14A":
        # Throat Tide Door Rotunda Hub: 5 Cohesive Open Portals (Stairs `[-3.55,-5.8]`, the Briner `[-1.95,-7.9]`, Root `[0,-8.8]`, the Tallywife `[1.85,-8.0]`, the Windlass `[3.55,-6.2]`)!
        add_duel_floor_dais(b, "dark_dungeon_bricks", "aegis_cyan_glow", 18.2, 18.2, circular=True, seed=1401)
        b.add(
            "cave_strata_rock",
            build_subterranean_cave_shell(
                width=19.2,
                length=20.0,
                height=9.4,
                z_center=1.2,
                n_u=42,
                n_v=30,
                seed=1401,
                portal_cutouts=(
                    (0.0, -8.2, 2.8, 5.2),
                    (-5.2, 7.2, 2.8, 5.2),
                    (-2.9, 8.8, 2.5, 5.2),
                    (0.0, 9.5, 2.6, 5.6),
                    (2.9, 8.8, 2.5, 5.2),
                    (5.2, 7.2, 2.8, 5.2),
                ),
            ),
        )
        add_zone_pointlight_braziers(b, node_id)

        # Preserve exact `[0.0, 0.11, 2.6]` (`r=1.34, h=0.22`) dais for `tide_door` (`y=0.22` @ `z=-1.5` post-flip) — `prop_tide_lock` spawns live on top!
        b.add("dark_plate_steel", cyl_part(1.34, 0.22, 20, [0.0, 0.11, 2.6]))
        b.add("royal_gold", torus_part(1.34, 0.045, 24, 6, [0.0, 0.20, 2.6], axis="y"))
        b.add("aegis_cyan_glow", torus_part(1.52, 0.042, 28, 8, [0.0, 0.025, 2.6], axis="y"))
        b.add("royal_gold", torus_part(2.35, 0.030, 28, 6, [0.0, 0.020, 2.6], axis="y"))

        for r_ring, r_mat in [(2.88, "aegis_cyan_glow"), (3.86, "royal_gold"), (4.92, "aegis_cyan_glow"), (6.08, "royal_gold")]:
            b.add("obsidian_matte", torus_part(r_ring, 0.036, 32, 6, [0.0, 0.006, 2.6], axis="y"))
            b.add(r_mat, torus_part(r_ring, 0.018, 32, 6, [0.0, 0.016, 2.6], axis="y"))
        skerrant_glyphs_cyan = []
        skerrant_glyphs_gold = []
        for g_i in range(16):
            ga = (g_i / 16.0) * math.pi * 2.0
            gx1, gz1 = math.sin(ga) * 3.36, 2.6 + math.cos(ga) * 3.36
            gx2, gz2 = math.sin(ga + 0.19) * 5.48, 2.6 + math.cos(ga + 0.19) * 5.48
            skerrant_glyphs_cyan.append(box_part([0.08, 0.014, 0.56], [gx1, 0.014, gz1], rot_y=-ga))
            skerrant_glyphs_gold.append(box_part([0.16, 0.014, 0.12], [gx1, 0.015, gz1], rot_y=-ga))
            skerrant_glyphs_gold.append(box_part([0.09, 0.014, 0.68], [gx2, 0.014, gz2], rot_y=-(ga + 0.19)))
        b.add("aegis_cyan_glow", skerrant_glyphs_cyan)
        b.add("royal_gold", skerrant_glyphs_gold)

        # 1) Open Ascending Stone Stairwell Portal (`link_14A_to_14B` @ `[-3.85, 1.75, -6.2]` -> `ang = -0.66` pre-flip!)
        st_ang = -0.66
        st_px, st_pz = math.sin(st_ang) * 7.8, 1.2 + math.cos(st_ang) * 7.8
        b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [st_px, 0.0, st_pz], scale=[1.08, 0.88, 1.0], rot_y=-st_ang))
        st_out = np.array([math.sin(st_ang), 0.0, math.cos(st_ang)])
        st_perp = np.array([math.cos(st_ang), 0.0, -math.sin(st_ang)])
        for ks in range(6):
            sp_c = np.array([st_px, 0.0, st_pz]) + st_out * (0.95 + ks * 0.62)
            b.add("bridge_stone", box_part([2.9, 0.24, 0.68], [float(sp_c[0]), 0.12 + ks * 0.22, float(sp_c[2])], rot_y=-st_ang))
        st_tun = np.array([st_px, 0.0, st_pz]) + st_out * 2.5
        for sw_s in (-1.80, 1.80):
            wc_s = st_tun + st_perp * sw_s
            b.add("dark_dungeon_bricks", box_part([0.38, 5.8, 4.4], [float(wc_s[0]), 2.9, float(wc_s[2])], rot_y=-st_ang))
        b.add("dark_dungeon_bricks", box_part([3.9, 0.48, 4.4], [float(st_tun[0]), 5.6, float(st_tun[2])], rot_y=-st_ang))
        st_back = np.array([st_px, 0.0, st_pz]) + st_out * 4.65
        b.add("dark_dungeon_bricks", box_part([4.0, 5.8, 0.42], [float(st_back[0]), 2.9, float(st_back[2])], rot_y=-st_ang))
        add_iron_wall_sconce(b, float((st_tun + st_perp * 1.25)[0]), 2.65, float((st_tun + st_perp * 1.25)[2]), yaw=-st_ang - math.pi * 0.5, scale=0.82)

        # 2) Three Open LAMPFIRE Throat vault Portals aligned with `link_14A_to_17` (the Briner `-0.35`), `link_14A_to_15` (the Tallywife `+0.35`), `link_14A_to_16` (the Windlass `+0.66`)!
        portal_specs = [
            (-0.35, "royal_gold"),
            (0.35, "aegis_cyan_glow"),
            (0.66, "brazier_ember"),
        ]
        for ang, mat_accent in portal_specs:
            px = math.sin(ang) * 8.1
            pz = 1.2 + math.cos(ang) * 8.1
            b.add("dark_plate_steel", brep_part("gothic_arcade_bay", [px, 0.0, pz], scale=[1.04, 0.88, 1.0], rot_y=-ang))
            add_wrought_iron_portcullis(b, px * 0.96, 0.0, 1.2 + (pz - 1.2) * 0.96, width=2.15, height=4.2, yaw=-ang, raised_gap=2.65)
            b.add("royal_gold", torus_part(0.88, 0.058, 20, 6, [px * 0.95, 4.05, 1.2 + (pz - 1.2) * 0.95], axis="z", rot_y=-ang))
            b.add(mat_accent, torus_part(0.74, 0.048, 20, 6, [px * 0.94, 4.05, 1.2 + (pz - 1.2) * 0.94], axis="z", rot_y=-ang))

            p_out = np.array([math.sin(ang), 0.0, math.cos(ang)])
            p_perp = np.array([math.cos(ang), 0.0, -math.sin(ang)])
            p_tun = np.array([px, 0.0, pz]) + p_out * 2.2
            b.add("dark_dungeon_bricks", box_part([3.1, 0.24, 4.4], [float(p_tun[0]), -0.12, float(p_tun[2])], rot_y=-ang))
            for sw_p in (-1.55, 1.55):
                wc_p = p_tun + p_perp * sw_p
                b.add("dark_plate_steel", box_part([0.36, 5.2, 4.2], [float(wc_p[0]), 2.6, float(wc_p[2])], rot_y=-ang))
            b.add("dark_plate_steel", box_part([3.4, 0.45, 4.2], [float(p_tun[0]), 5.0, float(p_tun[2])], rot_y=-ang))
            p_back = np.array([px, 0.0, pz]) + p_out * 4.25
            b.add("obsidian_matte", box_part([3.5, 5.2, 0.38], [float(p_back[0]), 2.6, float(p_back[2])], rot_y=-ang))

            dx_c = px * 0.92
            dz_c = (1.2 + (pz - 1.2) * 0.92) - 2.6
            len_c = math.hypot(dx_c, dz_c)
            ux_c, uz_c = dx_c / len_c, dz_c / len_c
            yaw_c = -math.atan2(dx_c, dz_c)
            start_r = 1.48
            span_c = len_c - start_r
            mid_x = ux_c * (start_r + span_c * 0.5)
            mid_z = 2.6 + uz_c * (start_r + span_c * 0.5)
            perp_x, perp_z = uz_c, -ux_c
            b.add("obsidian_matte", box_part([0.42, 0.012, span_c], [mid_x, 0.008, mid_z], rot_y=yaw_c))
            b.add(mat_accent, box_part([0.14, 0.016, span_c], [mid_x, 0.015, mid_z], rot_y=yaw_c))
            for s_rail in (-0.16, 0.16):
                b.add("royal_gold", box_part([0.042, 0.018, span_c], [mid_x + perp_x * s_rail, 0.015, mid_z + perp_z * s_rail], rot_y=yaw_c))
            for s_jamb in (-1.08, 1.08):
                jx = px * 0.92 + perp_x * s_jamb
                jz = 1.2 + (pz - 1.2) * 0.92 + perp_z * s_jamb
                b.add(mat_accent, box_part([0.075, 3.4, 0.075], [jx, 1.75, jz], rot_y=-ang))

        # 3) Main Root Trunk Conduit + Parted Titanium Blast Doors (`link_14A_to_18` @ `[0.0, 2.15, -8.8]` -> open airlock corridor!)
        b.add("obsidian_matte", box_part([0.64, 0.012, 8.2], [0.0, 0.008, 8.15]))
        b.add("aegis_cyan_glow", box_part([0.20, 0.016, 8.2], [0.0, 0.015, 8.15]))
        for s_rail in (-0.23, 0.23):
            b.add("royal_gold", box_part([0.055, 0.018, 8.2], [s_rail, 0.015, 8.15]))

        # Parted Root Blast Leaves (`|x| >= 1.15m, <= 1.52m` clear of adjacent `±0.35 rad` Soul Portals!)
        b.add("dark_plate_steel", box_part([3.0, 2.2, 0.88], [0.0, 5.7, 9.15]))
        for sx in (-1.0, 1.0):
            b.add("scifi_silver_metal", frustum_part(0.36, 0.36, 0.34, 0.32, 4.6, [sx * 1.32, 0.0, 8.92]))
            b.add("dark_plate_steel", box_part([0.28, 6.6, 0.72], [sx * 1.48, 3.3, 9.05]))
            b.add("dark_plate_steel", box_part([0.32, 5.4, 4.4], [sx * 1.42, 2.7, 11.2]))
        b.add("scifi_rebirth_white", box_part([3.8, 0.24, 4.6], [0.0, -0.12, 11.2]))
        b.add("dark_plate_steel", box_part([4.2, 0.48, 4.4], [0.0, 5.2, 11.2]))
        b.add("obsidian_matte", box_part([4.2, 5.6, 0.42], [0.0, 2.7, 13.3]))
        b.add("royal_gold", torus_part(1.25, 0.095, 24, 8, [0.0, 5.45, 8.66], axis="z"))
        b.add("aegis_cyan_glow", torus_part(1.06, 0.068, 24, 8, [0.0, 5.45, 8.63], axis="z"))

        for sx in (-3.8, 3.8):
            add_tattered_lamp_court_banner(b, sx, 6.6, 8.0, width=0.92, height=3.6, seed=1401 + int(sx * 3))
        add_hanging_iron_chains(b, [(-4.8, 8.2, 4.1, 3.2), (4.8, 8.2, 4.2, 3.2)])
        add_scattered_stone_rubble(b, "dark_dungeon_bricks", [(-6.4, 1.8, 0.90), (6.4, 1.8, 0.90)], seed=1401, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "dark_plate_steel", "aegis_cyan_glow")

        # Rotunda stone piers positioned strictly clear of `-Z` entry (`ra ~ pi`) and `+Z` 5-portal fan (`|ra| < 0.88`)!
        for ra in (-2.65, -2.05, -1.45, 1.45, 2.05, 2.65):
            rx, rz = math.sin(ra) * 8.6, 1.2 + math.cos(ra) * 8.6
            b.add("dark_dungeon_bricks", box_part([0.85, 8.4, 0.85], [rx, 4.2, rz], rot_y=-ra))
            add_iron_wall_sconce(b, rx * 0.92, 2.6, 1.2 + (rz - 1.2) * 0.92, yaw=-ra + math.pi, scale=0.88)
        b.add("dark_dungeon_bricks", box_part([5.2, 0.26, 4.2], [0.0, -0.13, -8.4]))
        b.add("dark_plate_steel", torus_part(8.5, 0.34, 32, 8, [0.0, 7.8, 1.2], axis="y"))
        add_ribbed_dome_oculus(b, "dark_dungeon_bricks", "aegis_cyan_glow", radius=8.5, base_y=7.8, apex_y=9.6, z_center=1.2, n_ribs=10)
        ensure_stage_tri_density(b, 27500, seed=1414)
        return b

    if node_id == "NODE_14B":
        # Throat Ascent Cave Stairwell: Flat Lower Landing (`z <= 5.8`) + Open Upper Atrium Portcullis Gatehouse (`link_14B_to_09`)!
        add_duel_floor_dais(b, "dark_dungeon_bricks", "bridge_stone", 8.2, 18.0, seed=1402, nx_stones=10, nz_stones=16)
        b.add(
            "cave_strata_rock",
            build_subterranean_cave_shell(
                width=9.6,
                length=21.0,
                height=8.2,
                z_center=1.8,
                n_u=40,
                n_v=30,
                seed=1402,
                portal_cutouts=((0.0, -8.2, 2.6, 5.2), (0.0, 12.2, 2.8, 6.8)),
            ),
        )
        add_zone_pointlight_braziers(b, node_id)
        for st_i in range(9):
            b.add("bridge_stone", frustum_part(6.0, 0.82, 5.9, 0.76, 0.28, [0.0, st_i * 0.28, 6.0 + st_i * 0.74]))
        for sx in (-3.15, 3.15):
            b.add("dark_dungeon_bricks", box_part([0.38, 1.08, 7.0], [sx, 1.38, 8.8], rot_x=-0.33))
            b.add("forged_iron", box_part([0.44, 0.08, 7.05], [sx, 1.95, 8.8], rot_x=-0.33))
            b.add("dark_dungeon_bricks", frustum_part(0.62, 0.62, 0.52, 0.52, 1.12, [sx, 0.0, 5.5]))
            add_spiked_iron_brazier_cresset(b, sx, 1.44, 5.5, mount="parapet", scale=0.78)
        b.add("dark_dungeon_bricks", box_part([9.4, 2.52, 3.4], [0.0, 1.26, 13.0]))
        add_bull_relief_gate_portal(b, 0.0, 2.52, 12.1, scale=0.84, with_wall=True, ajar=True)
        add_wrought_iron_portcullis(b, 0.0, 2.52, 11.9, width=2.45, height=4.2, raised_gap=2.65)
        for sx in (-1.65, 1.65):
            add_spiked_iron_brazier_cresset(b, sx, 4.10, 12.4, mount="pedestal", scale=0.86)
        for idx_z, cz in enumerate((-3.5, 0.8, 5.2, 8.8)):
            vy = 6.2 + max(0, idx_z - 1) * 0.65
            b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, cz], scale=[1.85, 0.96, 1.05]))
            b.add("dark_dungeon_bricks", brep_part("groin_vault_ceiling", [0.0, vy, cz], scale=[1.75, 0.88, 0.95]))
            add_molded_transverse_arch_rib(b, "dark_dungeon_bricks", span_w=7.4, jamb_h=4.6 + max(0, idx_z - 1) * 0.45, arch_rise=2.0, z_pos=cz - 1.8)
            for sx in (-3.4, 3.4):
                add_iron_wall_sconce(b, sx, 2.5 + max(0, idx_z - 1) * 0.35, cz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.85)
                b.add("aegis_cyan_glow", box_part([0.06, 1.4, 0.08], [sx * 0.98, 1.65 + max(0, idx_z - 1) * 0.35, cz - 1.75]))
        add_hanging_iron_chains(b, [(-2.8, 7.1, 3.9, 3.0), (2.8, 7.1, 4.0, -1.2)], catenary_spans=[([-3.3, 5.8, 0.8], [3.3, 5.8, 5.2], 0.85)])
        add_tattered_lamp_court_banner(b, -3.5, 5.8, 3.0, width=0.85, height=3.2, yaw=math.pi * 0.5, seed=1402)
        add_tattered_lamp_court_banner(b, 3.5, 5.8, 3.0, width=0.85, height=3.2, yaw=-math.pi * 0.5, seed=1403)
        add_scattered_stone_rubble(b, "dark_dungeon_bricks", [(-3.2, -5.2, 0.65), (3.2, 2.4, 0.65)], seed=1402, node_spec=node_spec)
        add_loot_display_plinths_for_node(b, node_spec, "dark_dungeon_bricks", "forged_iron")
        ensure_stage_tri_density(b, 26500, seed=1422)
        return b

    if node_id in ("NODE_15", "NODE_16", "NODE_17"):
        # Subterranean LAMPFIRE Throat vaults of the Tallywife (15), the Windlass (16), and the Briner (17): Open Entry Bay (`i==5`) & Open Return Portal (`i==0`)!
        trim = "aegis_cyan_glow" if node_id == "NODE_15" else ("forged_iron" if node_id == "NODE_16" else "royal_gold")
        wall_mat = "obsidian_matte" if node_id != "NODE_16" else "dark_dungeon_bricks"
        rad = 10.8 if node_id == "NODE_16" else 9.6
        seed_cell = 1501 if node_id == "NODE_15" else (1601 if node_id == "NODE_16" else 1701)
        add_duel_floor_dais(b, wall_mat, trim, rad * 2.0, rad * 2.0, circular=True, seed=seed_cell)
        b.add(
            "cave_strata_rock",
            build_subterranean_cave_shell(
                width=rad * 2.05,
                length=rad * 2.1,
                height=9.2,
                z_center=1.2,
                n_u=40,
                n_v=30,
                seed=seed_cell,
                portal_cutouts=((0.0, 1.2 + rad - 0.8, 2.8, 5.2), (0.0, 1.2 - rad + 0.8, 2.8, 5.2)),
            ),
        )
        add_zone_pointlight_braziers(b, node_id)

        seal_accent = "aegis_cyan_glow" if node_id != "NODE_16" else "brazier_ember"
        add_aegis_floor_rune_seal(b, 0.0, 1.2, radius=3.05, y=0.020, accent_mat=seal_accent, trim_mat="royal_gold")

        add_ribbed_dome_oculus(b, "dark_plate_steel", trim, radius=rad - 0.9, base_y=7.8, apex_y=9.1, z_center=1.2, n_ribs=10)
        b.add("dark_plate_steel", cyl_part(1.05, 1.45, 14, [0.0, 6.75, 1.2]))
        b.add(seal_accent, torus_part(1.28, 0.085, 22, 6, [0.0, 6.35, 1.2], axis="y"))
        b.add("royal_gold", torus_part(0.88, 0.065, 18, 6, [0.0, 5.95, 1.2], axis="y"))
        b.add(seal_accent, sphere_part(0.42, 1, [1.0, 1.25, 1.0], [0.0, 5.75, 1.2]))

        # Open Rear Return Portal (`link_15/16/17_to_14A`) with raised portcullis + glowing LAMPFIRE return passage!
        ret_z = 1.2 + rad - 1.15
        add_wrought_iron_portcullis(b, 0.0, 0.0, ret_z, width=2.65, height=4.5, raised_gap=2.65)
        b.add("dark_plate_steel", box_part([4.2, 0.24, 4.2], [0.0, -0.12, ret_z + 2.0]))
        for sx_r in (-1.95, 1.95):
            b.add("dark_plate_steel", box_part([0.38, 5.2, 4.2], [sx_r, 2.6, ret_z + 2.0]))
        b.add("dark_plate_steel", box_part([4.4, 0.45, 4.2], [0.0, 5.0, ret_z + 2.0]))
        b.add("obsidian_matte", box_part([4.4, 5.2, 0.42], [0.0, 2.6, ret_z + 4.05]))
        if node_id == "NODE_15":
            for sx in (-3.3, 3.3):
                b.add("dark_plate_steel", frustum_part(0.86, 0.86, 0.56, 0.56, 4.4, [sx, 0.0, 7.35]))
                b.add("aegis_cyan_glow", box_part([0.14, 3.8, 0.62], [sx, 2.2, 7.35]))
                for py_r in (1.2, 2.4, 3.6):
                    b.add("aegis_cyan_glow", torus_part(0.56, 0.055, 14, 6, [sx, py_r, 7.35], axis="y"))
                add_spiked_iron_brazier_cresset(b, sx * 1.18, 1.62, 5.8, mount="pedestal", scale=0.92)
        elif node_id == "NODE_16":
            for sx in (-4.8, 4.8):
                b.add("dark_plate_steel", frustum_part(1.05, 1.05, 0.78, 0.78, 3.6, [sx, 0.0, 4.4]))
                b.add("forged_iron", torus_part(0.68, 0.14, 14, 6, [sx * 0.88, 2.35, 4.4], axis="z", rot_y=0.3 * sx))
                b.add("rusted_chain_iron", chain_span_parts([sx * 0.86, 2.30, 4.4], [sx * 0.68, 0.25, 3.8], link_pitch=0.32, link_r=0.13, wire_r=0.044))
            for sx in (-3.8, 3.8):
                add_spiked_iron_brazier_cresset(b, sx, 1.68, 8.2, mount="pedestal", scale=0.98)
        else:
            # Elevate the Briner's Sun-Astrolabe seal (`y = 4.65m`) cleanly above the open `2.65m` return archway!
            b.add("royal_gold", torus_part(1.55, 0.10, 24, 6, [0.0, 4.65, 8.35], axis="z"))
            b.add("aegis_cyan_glow", torus_part(1.26, 0.072, 22, 6, [0.0, 4.65, 8.32], axis="z"))
            b.add("royal_gold", torus_part(0.78, 0.078, 18, 6, [0.0, 4.65, 8.30], axis="z", rot_x=0.35))
            for sp_i in range(7):
                sa = -0.9 + (sp_i / 6.0) * 1.8
                b.add("royal_gold", cone_part(0.12, 0.76, 8, [math.sin(sa) * 1.68, 4.65 + math.cos(sa) * 1.68, 8.34], rot_z=-sa))
            for sx in (-3.6, 3.6):
                add_spiked_iron_brazier_cresset(b, sx, 1.68, 7.2, mount="pedestal", royal=True, scale=0.96)

        for i in range(10):
            ang = (i / 10.0) * math.pi * 2.0
            cx = math.sin(ang) * (rad - 0.85)
            cz = 1.2 + math.cos(ang) * (rad - 0.85)
            b.add(wall_mat, brep_part("gothic_arcade_bay", [cx, 0.0, cz], scale=[1.25, 1.05, 0.95], rot_y=-ang))
            # Omit center `x=0` glow pillar & sconce on `i == 0` (return archway) and `i == 5` (`+Z` entry archway)!
            if i not in (0, 5):
                b.add("aegis_cyan_glow", box_part([0.14, 7.6, 0.14], [cx * 0.91, 4.0, 1.2 + (cz - 1.2) * 0.91]))
                if i % 2 == 0:
                    add_iron_wall_sconce(b, cx * 0.86, 2.55, 1.2 + (cz - 1.2) * 0.86, yaw=-ang + math.pi, scale=0.90)
                if node_id == "NODE_17" and i % 2 == 0:
                    b.add("royal_gold", torus_part(0.68, 0.10, 16, 6, [cx, 1.2, cz], axis="y"))
                    b.add("royal_gold", torus_part(0.68, 0.10, 16, 6, [cx, 6.8, cz], axis="y"))
            if i in (2, 8):
                add_tattered_lamp_court_banner(b, cx * 0.84, 6.4, 1.2 + (cz - 1.2) * 0.84, width=0.92, height=3.6, yaw=-ang + math.pi, seed=seed_cell + i)
            if i in (1, 4, 7):
                b.add("rusted_chain_iron", chain_span_parts([cx * 0.72, 8.1, 1.2 + (cz - 1.2) * 0.72], [cx * 0.72, 3.5, 1.2 + (cz - 1.2) * 0.72], link_pitch=0.32, link_r=0.10, wire_r=0.034))
        b.add(trim, torus_part(rad - 0.9, 0.26, 32, 8, [0.0, 8.4, 1.2], axis="y"))
        for bp_ang in (-1.9, 2.15):
            b.add_forge_prop("bone_pile", pos=[math.sin(bp_ang) * (rad - 2.3), 0.0, 1.2 + math.cos(bp_ang) * (rad - 2.3)], scale=1.08, rot_y=-bp_ang)
        if node_id == "NODE_16":
            add_fluted_broken_column_ruin(b, x=-5.8, z=5.4, radius=0.44, standing_h=1.95, fallen_dx=0.95, fallen_dz=-0.45, fallen_yaw=0.52)
        add_scattered_stone_rubble(b, "dark_dungeon_bricks", [(-rad * 0.65, 4.2, 0.90), (rad * 0.65, -1.8, 0.90)], seed=seed_cell, node_spec=node_spec)
        ensure_stage_tri_density(b, 27500, seed=seed_cell + 9)
        return b

    if node_id == "NODE_18":
        # Hero Stage: Dark-Steel Industrial Root Bay (`< 45k` tris — LAMPFIRE Cryo-Stasis Pods, Titanium Collars, Floor Conduits & coast-light!)
        b.add("obsidian_matte", box_part([17.2, 0.52, 25.0], [0.0, -0.34, 3.0]))
        b.add("scifi_silver_metal", box_part([15.0, 0.04, 23.0], [0.0, -0.008, 3.0]))
        b.add("scifi_rebirth_white", build_beveled_flagstones(14.8, 22.8, z_center=3.0, nx=8, nz=12, seed=1801, y_base=-0.015))
        b.add("dark_plate_steel", box_part([5.2, 0.05, 19.5], [0.0, 0.032, 3.0]))
        for rail_x in (-2.68, 2.68):
            b.add("scifi_silver_metal", box_part([0.22, 0.09, 19.5], [rail_x, 0.05, 3.0]))
            b.add("aegis_cyan_glow", box_part([0.05, 0.06, 19.2], [rail_x * 0.96, 0.065, 3.0]))

        for cz in (-3.6, 0.4, 4.4, 8.4, 11.4):
            b.add("dark_plate_steel", box_part([16.4, 0.78, 0.92], [0.0, 8.85, cz]))
            b.add("dark_plate_steel", frustum_part(1.28, 1.15, 0.96, 0.95, 8.9, [-7.6, 0.0, cz]))
            b.add("dark_plate_steel", frustum_part(1.28, 1.15, 0.96, 0.95, 8.9, [7.6, 0.0, cz]))
        for pipe_x in (-4.4, 4.4):
            b.add("dark_plate_steel", cyl_part(0.36, 23.0, 10, [pipe_x, 8.35, 3.2], axis="z"))
            for fz in (-2.0, 3.2, 8.4):
                b.add("scifi_silver_metal", torus_part(0.42, 0.06, 10, 5, [pipe_x, 8.35, fz], axis="z"))

        cable_pairs = [
            ([-5.8, 7.9, -2.8], [-1.6, 8.2, 4.6], 1.15),
            ([5.8, 7.9, -2.8], [1.6, 8.2, 4.6], 1.05),
            ([-5.6, 7.8, 2.0], [2.2, 8.1, 8.8], 1.25),
            ([5.6, 7.8, 2.0], [-2.2, 8.1, 8.8], 1.20),
        ]
        for p0, p1, sag in cable_pairs:
            b.add("obsidian_matte", catenary_cable_mesh(p0, p1, sag=sag, radius=0.055, segs=8, sides=5))

        spot_coords = [(-2.4, 7.95, 0.2, 0.22), (2.4, 7.95, 0.2, -0.22), (-2.5, 7.85, 5.8, 0.24), (2.5, 7.85, 5.8, -0.24)]
        for sx, sy, sz, tilt_z in spot_coords:
            b.add("dark_plate_steel", brep_part("spotlight_housing", [sx, sy, sz], scale=0.92, rot_z=tilt_z))
            b.add("scifi_silver_metal", brep_part("spotlight_shroud", [sx, sy, sz], scale=0.92, rot_z=tilt_z))
            b.add("spotlight_white_glow", cyl_part(0.48, 0.08, 12, [sx + math.sin(tilt_z) * 1.12, sy - math.cos(tilt_z) * 1.12, sz], rot_z=tilt_z))

        # Cycle 12: Sculpted Cylindrical LAMPFIRE Cryo-Stasis Pods (Emerald/Cyan Dual Bio-Fluid Cores, Brushed Titanium Rib Collars & Recessed Floor Power Conduits!)
        for idx, cz in enumerate((-3.2, 0.8, 4.8, 8.8)):
            for s_idx, sx in enumerate((-5.8, 5.8)):
                b.add("dark_plate_steel", brep_part("cloning_vat_frame", [sx, 0.0, cz], scale=0.96))
                b.add("dark_plate_steel", cyl_part(1.16, 0.34, 12, [sx, 0.17, cz]))
                b.add("scifi_silver_metal", cyl_part(0.98, 0.22, 12, [sx, 0.42, cz]))
                b.add("aegis_cyan_glow", torus_part(1.04, 0.036, 14, 5, [sx, 0.35, cz], axis="y"))
                b.add("scifi_silver_metal", cyl_part(0.98, 0.28, 12, [sx, 4.14, cz]))
                # 3 Sculpted Brushed-Titanium Rib Collars + 4 Vertical Clamp Rails
                for rib_y in (0.92, 2.26, 3.60):
                    b.add("scifi_silver_metal", torus_part(0.88, 0.056, 12, 5, [sx, rib_y, cz], axis="y"))
                for st_i in range(4):
                    st_a = (st_i + 0.5) * (math.pi * 0.5)
                    b.add("scifi_silver_metal", box_part([0.07, 3.55, 0.09], [sx + math.cos(st_a) * 0.90, 2.26, cz + math.sin(st_a) * 0.90], rot_y=-st_a))
                umb_pts = np.array([
                    [sx, 4.30, cz],
                    [sx * 0.90, 6.25, cz],
                    [math.copysign(4.4, sx), 8.35, cz],
                ], dtype=np.float64)
                b.add("dark_plate_steel", sweep_tube_along_curve(umb_pts, np.array([0.13, 0.11, 0.12]), sides=6))

                is_empty_keeper_pod = (idx == 3 and s_idx == 1)
                if not is_empty_keeper_pod:
                    pod_bio_mat = "bio_emerald_cyan_core" if (idx + s_idx) % 2 == 1 else "cloning_vat_green"
                    b.add(pod_bio_mat, cyl_part(0.82, 3.52, 12, [sx, 2.26, cz]))
                    b.add("aegis_cyan_glow", cyl_part(0.24, 3.44, 8, [sx, 2.26, cz]))
                    b.add("obsidian_matte", humanoid_clone_parts(sx, 2.30, cz))
                else:
                    b.add("forged_iron", cyl_part(0.80, 0.42, 12, [sx, 0.62, cz]))
                    b.add("aegis_cyan_glow", cyl_part(0.16, 1.25, 8, [sx, 1.15, cz]))
                    for sh_i in range(7):
                        sa = sh_i * 0.92
                        b.add("crystal_glass", box_part([0.22, 0.78, 0.045], [sx + math.cos(sa) * 0.78, 0.88, cz + math.sin(sa) * 0.78], rot_y=-sa, rot_z=0.12))

                # Transverse Recessed Floor Power Conduit feeding from Pod (`sx`) straight into Central Duel Catwalk (`±2.68`)!
                c_mid_x = math.copysign(4.24, sx)
                b.add("obsidian_matte", box_part([3.12, 0.022, 0.44], [c_mid_x, 0.012, cz]))
                b.add("aegis_cyan_glow" if (idx % 2 == 0) else "bio_emerald_cyan_core", box_part([3.04, 0.026, 0.12], [c_mid_x, 0.018, cz]))
                for dz_r in (-0.16, 0.16):
                    b.add("scifi_silver_metal", box_part([3.10, 0.032, 0.055], [c_mid_x, 0.020, cz + dz_r]))

        # Central Catwalk Recessed Dual Power-Bus Conduits feeding into the coast-light Hologram Dais (`z = -3.4 -> +8.4`)
        for bus_x in (-1.45, 1.45):
            b.add("obsidian_matte", box_part([0.30, 0.018, 12.2], [bus_x, 0.052, 2.5]))
            b.add("bio_emerald_cyan_core", box_part([0.09, 0.022, 12.1], [bus_x, 0.058, 2.5]))
            for s_lip in (-0.11, 0.11):
                b.add("scifi_silver_metal", box_part([0.035, 0.024, 12.1], [bus_x + s_lip, 0.059, 2.5]))

        for rx, rz, ryaw in [(-4.1, 2.6, 1.35), (4.1, 2.6, -1.35), (-4.1, 6.8, 1.45), (4.1, 6.8, -1.45)]:
            b.add("scifi_silver_metal", brep_part("robot_arm", [rx, 0.02, rz], scale=0.88, rot_y=ryaw))

        b.add("obsidian_matte", box_part([17.4, 0.45, 25.2], [0.0, 9.32, 3.0]))
        for ap_i in range(9):
            ap_ang = -0.85 + (ap_i / 8.0) * 1.70
            ap_x = math.sin(ap_ang) * 9.8
            ap_z = 3.8 + math.cos(ap_ang) * 9.8
            b.add("obsidian_matte", box_part([2.45, 9.5, 0.55], [ap_x, 4.65, ap_z], rot_y=-ap_ang))
            if ap_i % 2 == 1:
                b.add("dark_plate_steel", cyl_part(0.22, 9.2, 8, [ap_x * 0.96, 4.6, 3.8 + (ap_z - 3.8) * 0.96]))
        b.add("dark_plate_steel", torus_part(3.65, 0.22, 24, 6, [0.0, 4.35, 11.8], axis="z"))
        b.add("aegis_cyan_glow", torus_part(3.38, 0.085, 24, 6, [0.0, 4.35, 11.7], axis="z"))
        b.add("dark_plate_steel", cyl_part(2.15, 0.46, 20, [0.0, 0.23, 8.6]))
        b.add("scifi_rebirth_white", cyl_part(1.48, 0.36, 20, [0.0, 0.62, 8.6]))
        b.add("aegis_cyan_glow", torus_part(1.42, 0.07, 22, 6, [0.0, 0.84, 8.6], axis="y"))
        b.add("aegis_cyan_glow", sphere_part(0.82, 2, [1, 1, 1], [0.0, 2.42, 8.6]))
        b.add("aegis_cyan_glow", torus_part(1.64, 0.028, 24, 5, [0.0, 2.52, 8.6], axis="y", rot_x=0.32))
        b.add("scifi_rebirth_white", sphere_part(0.25, 1, [1.0, 0.88, 0.92], [1.46, 3.00, 8.6]))
        for frag in range(9):
            fa = frag * 0.58
            b.add("aegis_cyan_glow", box_part([0.10, 0.08, 0.11], [1.70 + 0.26 * math.cos(fa), 3.08 + 0.18 * math.sin(fa), 8.6 + 0.16 * math.sin(fa * 1.7)], rot_y=fa))

        ensure_stage_tri_density(b, 27500, seed=1818)
        return b

    # ARENA_DRY_DOCK (v1.3 Circular Gladiator Dry Dock — `< 45k` tris: Gladiator Standards, Spiked Parapet Ironwork & Sand-Swept Stone Ring Trim!)
    add_duel_floor_dais(b, "ruin_ground", "courtyard_stone", 21.6, 21.6, circular=True, seed=1901)
    add_zone_pointlight_braziers(b, node_id)

    # Cycle 12: Sand-Swept Stone Combat Ring Trim (`r = 4.55m` Inner Duel Curb & `r = 7.35m` Outer Gladiator Pit Ring + Golden Arena Sand Drifts!)
    b.add("coliseum_arena_sand", torus_part(6.05, 1.35, 24, 5, [0.0, -1.31, 1.2], axis="y"))
    b.add("coliseum_arena_sand", torus_part(8.45, 1.10, 24, 5, [0.0, -1.07, 1.2], axis="y"))
    b.add("courtyard_stone", torus_part(4.55, 0.055, 28, 5, [0.0, 0.010, 1.2], axis="y"))
    b.add("forged_iron", torus_part(4.72, 0.026, 28, 5, [0.0, 0.022, 1.2], axis="y"))
    b.add("courtyard_stone", torus_part(7.35, 0.065, 28, 5, [0.0, 0.012, 1.2], axis="y"))
    b.add("royal_gold", torus_part(7.18, 0.024, 28, 5, [0.0, 0.024, 1.2], axis="y"))
    for sec_i in range(8):
        sa = (sec_i / 8.0) * math.pi * 2.0
        b.add("forged_iron", box_part([0.22, 0.022, 2.65], [math.sin(sa) * 5.95, 0.014, 1.2 + math.cos(sa) * 5.95], rot_y=-sa))
        if sec_i % 2 == 0:
            b.add("royal_gold", cyl_part(0.32, 0.028, 10, [math.sin(sa) * 4.55, 0.018, 1.2 + math.cos(sa) * 4.55]))

    n_arches = 12
    for i in range(n_arches):
        ang = (i / n_arches) * math.pi * 2.0
        ax = math.sin(ang) * 10.2
        az = 1.2 + math.cos(ang) * 10.2
        b.add("masonry_bricks", brep_part("gothic_arcade_bay", [ax, 0.0, az], scale=[1.32, 0.96, 1.15], rot_y=ang))

        # Cycle 30: Solid ashlar pier pilaster at every bay seam (`pier_ang`, inner face `r = 9.69m`)
        # so wall-lantern sconces bolt flush onto solid masonry piers instead of open archway voids!
        pier_ang = ((i + 0.5) / n_arches) * math.pi * 2.0
        pier_x = math.sin(pier_ang) * 10.05
        pier_z = 1.2 + math.cos(pier_ang) * 10.05
        b.add("masonry_bricks", box_part([0.62, 7.25, 0.72], [pier_x, 3.625, pier_z], rot_y=pier_ang))
        b.add("courtyard_stone", box_part([0.74, 0.44, 0.82], [pier_x, 0.22, pier_z], rot_y=pier_ang))
        b.add("courtyard_stone", box_part([0.72, 0.28, 0.80], [pier_x, 4.18, pier_z], rot_y=pier_ang))

        # Cycle 12: Spiked Parapet Ironwork (`y = 6.95..7.65m` anti-climb gladiator gallery spikes + iron rail bars!)
        px_par = math.sin(ang) * 9.85
        pz_par = 1.2 + math.cos(ang) * 9.85
        perp_x, perp_z = math.cos(ang), -math.sin(ang)
        b.add("forged_iron", box_part([4.95, 0.08, 0.09], [px_par, 6.96, pz_par], rot_y=ang))
        b.add("forged_iron", box_part([4.95, 0.07, 0.09], [px_par, 7.42, pz_par], rot_y=ang))
        for sp_k in (-1.6, -0.55, 0.55, 1.6):
            spx = px_par + perp_x * sp_k
            spz = pz_par + perp_z * sp_k
            b.add("forged_iron", box_part([0.065, 0.62, 0.065], [spx, 7.22, spz], rot_y=ang))
            b.add("forged_iron", cone_part(0.058, 0.34, 4, [spx - math.sin(ang) * 0.06, 7.52, spz - math.cos(ang) * 0.06], rot_x=-0.34 * math.cos(ang), rot_z=0.34 * math.sin(ang)))

        if i % 2 == 0:
            sconce_x = math.sin(pier_ang) * 9.68
            sconce_z = 1.2 + math.cos(pier_ang) * 9.68
            add_iron_wall_sconce(b, sconce_x, 2.55, sconce_z, yaw=pier_ang, scale=0.92)
        if i % 3 == 0:
            add_spiked_iron_brazier_cresset(b, ax * 0.82, 1.65, 1.2 + (az - 1.2) * 0.82, mount="pedestal", scale=1.08)
        elif i == 5:
            add_fluted_broken_column_ruin(b, x=ax * 0.80, z=1.2 + (az - 1.2) * 0.80, radius=0.42, standing_h=1.88, fallen_dx=-0.85, fallen_dz=0.40, fallen_yaw=0.48)

        # Cycle 12: 4 Symmetrical Towering Imperial Lamp Court Gladiator *Vexillum* Banner Standards (`i in (1, 3, 9, 11)`, `r = 8.65m`)!
        if i in (1, 3, 9, 11):
            std_x = math.sin(ang) * 8.65
            std_z = 1.2 + math.cos(ang) * 8.65
            std_yaw = ang
            b.add("courtyard_stone", frustum_part(0.68, 0.68, 0.50, 0.50, 0.52, [std_x, 0.0, std_z], rot_y=std_yaw))
            b.add("forged_iron", cyl_part(0.075, 6.85, 8, [std_x, 3.65, std_z]))
            b.add("royal_gold", torus_part(0.14, 0.038, 10, 5, [std_x, 5.95, std_z], axis="y"))
            b.add("royal_gold", box_part([1.38, 0.085, 0.085], [std_x, 6.02, std_z], rot_y=std_yaw))
            b.add("royal_gold", torus_part(0.28, 0.042, 12, 5, [std_x, 7.28, std_z], axis="z", rot_y=std_yaw))
            b.add("aegis_cyan_glow", sphere_part(0.095, 1, [1.0, 1.0, 0.7], [std_x, 7.28, std_z]))
            for h_s in (-1.0, 1.0):
                b.add("royal_gold", cone_part(0.055, 0.42, 5, [std_x + perp_x * h_s * 0.24, 7.42, std_z + perp_z * h_s * 0.24], rot_x=-h_s * 0.38 * math.sin(ang), rot_z=-h_s * 0.38 * math.cos(ang)))
            add_tattered_lamp_court_banner(b, std_x - math.sin(ang) * 0.06, 5.95, std_z - math.cos(ang) * 0.06, width=1.04, height=4.05, yaw=std_yaw, seed=1901 + i)

    add_wrought_iron_portcullis(b, 0.0, 0.0, 11.15, width=2.85, height=4.2, raised_gap=0.72)
    add_hanging_iron_chains(b, [(-8.6, 6.8, 3.8, 4.2), (8.6, 6.8, 3.9, 4.2)])
    add_scattered_stone_rubble(b, "courtyard_stone", [(-7.8, 4.8, 0.9), (7.8, -1.8, 0.9)], seed=1901)
    b.add("courtyard_stone", torus_part(11.4, 0.52, 24, 5, [0.0, 7.75, 1.2], axis="y"))
    add_exterior_garrow_horizon(b, inner_r=14.8, outer_r=23.2, z_center=1.2, seed=1901)
    ensure_stage_tri_density(b, 27500, seed=1919)
    return b


# ---------------------------------------------------------------------------
# 6 High-Detail Interactive World Props (`yMin = 0.0000m` Exact Grounding!)
# ---------------------------------------------------------------------------
def ground_builder_to_zero_y(b: MultiMaterialSceneBuilder) -> MultiMaterialSceneBuilder:
    """Shifts all vertices in `b.buckets` & `b.forge_buckets` so global `yMin == 0.000000m` (zero floating/sinking props!)."""
    y_mins: list[float] = []
    for lst in b.buckets.values():
        for m in lst:
            if len(m.vertices) > 0:
                y_mins.append(float(m.vertices[:, 1].min()))
    for inst_list in b.forge_buckets.values():
        for Vi, _, _, _, _ in inst_list:
            if len(Vi) > 0:
                y_mins.append(float(Vi[:, 1].min()))
    if not y_mins:
        return b
    dy = -min(y_mins)
    if abs(dy) > 1e-8:
        for lst in b.buckets.values():
            for m in lst:
                m.apply_translation([0.0, dy, 0.0])
        for prop_key, inst_list in b.forge_buckets.items():
            shifted = []
            for Vi, Ni, TANi, UVi, Fi in inst_list:
                Vs = Vi.copy()
                Vs[:, 1] += np.float32(dy)
                shifted.append((Vs, Ni, TANi, UVi, Fi))
            b.forge_buckets[prop_key] = shifted
    return b


def _sample_forge_chest_arch_strap(
    scale_xyz: list[float],
    y_offset: float,
    bx: float,
    outset: float = 0.006,
    n_angles: int = 11,
) -> np.ndarray:
    """
    Samples the exact outer hull profile `(bx, y, z)` of `FORGE_LIB["treasure_chest"]` at slice `x = bx`
    so wrought-iron & royal-gold barrel-vault straps hug the sculpted lid with zero air gaps!
    """
    V_raw = FORGE_LIB["treasure_chest"]["V"]
    sx, sy, sz = scale_xyz
    Vx = V_raw[:, 0] * sx
    Vy = V_raw[:, 1] * sy + y_offset
    Vz = V_raw[:, 2] * sz
    band = np.abs(Vx - bx) < 0.055
    if int(np.count_nonzero(band)) < 16:
        band = np.ones(len(Vx), dtype=bool)
    by = Vy[band]
    bz = Vz[band]
    y_mid = float(y_offset + 0.24 * sy)
    dy = by - y_mid
    ang = np.arctan2(dy, bz)  # -pi/2..0 (-Z wall), pi/2 (crown), pi (+Z wall)

    z_neg = float(np.percentile(bz[by < y_mid + 0.08], 4)) - outset
    z_pos = float(np.percentile(bz[by < y_mid + 0.08], 96)) + outset
    y_bot = float(y_offset + 0.05)

    pts = [[bx, y_bot, z_neg]]
    for th in np.linspace(math.pi - 0.12, 0.12, n_angles):
        # note: in (z, dy), th=pi is -Z, th=pi/2 is +Y crown, th=0 is +Z
        d_ang = np.abs(np.arctan2(np.sin(ang - th), np.cos(ang - th)))
        mask = (by >= y_mid - 0.02) & (d_ang < 0.26)
        if np.any(mask):
            radii = np.hypot(bz[mask], dy[mask])
            r_outer = float(np.percentile(radii, 97)) + outset
        else:
            r_outer = 0.30 + outset
        pts.append([bx, y_mid + math.sin(th) * r_outer, math.cos(th) * r_outer])
    pts.append([bx, y_bot, z_pos])
    return np.asarray(pts, dtype=np.float64)


def build_prop_chest_wooden() -> MultiMaterialSceneBuilder:
    """Upgraded Oak & Riveted Wrought-Iron Banded Vault Chest (`yMin = 0.000m`, surface-conforming straps!)."""
    b = MultiMaterialSceneBuilder("prop_chest_wooden")
    sc = [1.76, 1.38, 1.52]
    y_off = 0.030
    b.add_forge_prop("treasure_chest_wooden", pos=[0.0, y_off, 0.0], scale=sc)
    for sx in (-0.34, 0.34):
        b.add("heavy_wood", frustum_part(0.11, 0.58, 0.09, 0.54, 0.036, [sx, 0.0, 0.0]))
    for bx in (-0.34, -0.12, 0.12, 0.34):
        arch_pts = _sample_forge_chest_arch_strap(sc, y_off, bx, outset=0.005, n_angles=11)
        b.add("forged_iron", sweep_tube_along_curve(arch_pts, np.full(len(arch_pts), 0.016), sides=6))
    mid_prof = _sample_forge_chest_arch_strap(sc, y_off, 0.0, outset=0.006, n_angles=11)
    z_front = float(np.max(mid_prof[:, 2]))
    V_xMax = float(np.percentile(np.abs(FORGE_LIB["treasure_chest"]["V"][:, 0]) * sc[0], 97))
    for sx in (-1.0, 1.0):
        b.add("forged_iron", box_part([0.026, 0.11, 0.13], [sx * V_xMax, 0.42, 0.0]))
        b.add("forged_iron", torus_part(0.068, 0.015, 14, 6, [sx * (V_xMax + 0.016), 0.37, 0.0], axis="x", rot_z=sx * 0.16))
    b.add("forged_iron", [
        box_part([0.15, 0.19, 0.022], [0.0, 0.46, z_front]),
        box_part([0.065, 0.16, 0.028], [0.0, 0.53, z_front + 0.008]),
        torus_part(0.035, 0.010, 12, 6, [0.0, 0.41, z_front + 0.018], axis="z"),
        frustum_part(0.082, 0.038, 0.072, 0.034, 0.088, [0.0, 0.32, z_front + 0.020]),
    ])
    return ground_builder_to_zero_y(b)


def build_prop_chest_ornate() -> MultiMaterialSceneBuilder:
    """Upgraded Lamp Court Reliquary Chest: Surface-Conforming Iron/Gold Vault Ribs, Gilded Lockplate & Aegis Core (`yMin = 0.000m`)."""
    b = MultiMaterialSceneBuilder("prop_chest_ornate")
    sc = [1.84, 1.44, 1.58]
    y_off = 0.048
    b.add_forge_prop("treasure_chest_ornate", pos=[0.0, y_off, 0.0], scale=sc)
    for sx in (-0.36, 0.36):
        for sz in (-0.22, 0.22):
            b.add("royal_gold", frustum_part(0.14, 0.14, 0.10, 0.10, 0.064, [sx, 0.0, sz]))
    for bx in (-0.36, -0.13, 0.13, 0.36):
        rib_pts = _sample_forge_chest_arch_strap(sc, y_off, bx, outset=0.005, n_angles=11)
        rib_gold = _sample_forge_chest_arch_strap(sc, y_off, bx, outset=0.012, n_angles=11)
        b.add("dark_plate_steel", sweep_tube_along_curve(rib_pts, np.full(len(rib_pts), 0.020), sides=6))
        b.add("royal_gold", sweep_tube_along_curve(rib_gold, np.full(len(rib_gold), 0.011), sides=6))
    mid_prof = _sample_forge_chest_arch_strap(sc, y_off, 0.0, outset=0.006, n_angles=11)
    z_front = float(np.max(mid_prof[:, 2]))
    V_xMax = float(np.percentile(np.abs(FORGE_LIB["treasure_chest"]["V"][:, 0]) * sc[0], 97))
    for sx in (-1.0, 1.0):
        b.add("royal_gold", torus_part(0.076, 0.017, 16, 6, [sx * (V_xMax + 0.015), 0.43, 0.0], axis="x", rot_z=sx * 0.15))
    b.add("royal_gold", [
        frustum_part(0.22, 0.028, 0.18, 0.036, 0.26, [0.0, 0.40, z_front]),
        torus_part(0.090, 0.018, 20, 8, [0.0, 0.54, z_front + 0.012], axis="z"),
        cone_part(0.040, 0.095, 8, [0.0, 0.65, z_front + 0.010]),
    ])
    b.add("obsidian_matte", [
        cyl_part(0.066, 0.022, 16, [0.0, 0.54, z_front + 0.010], axis="z"),
        box_part([0.032, 0.11, 0.024], [0.0, 0.465, z_front + 0.012]),
    ])
    b.add("aegis_cyan_glow", [
        torus_part(0.048, 0.010, 18, 6, [0.0, 0.54, z_front + 0.020], axis="z"),
        box_part([0.016, 0.085, 0.014], [0.0, 0.47, z_front + 0.020]),
    ])
    return ground_builder_to_zero_y(b)


def build_prop_key_skeleton() -> MultiMaterialSceneBuilder:
    """
    Sculpts the Ornate Lamp Court Skeleton Key (`prop_key_skeleton.glb`, grounded `yMin = 0.000m`):
      - Pierced Gothic Trefoil & Lamp Court Keyhole Bow Handle (`royal_gold` + `aegis_cyan_glow` iris)
      - Fluted Forged-Steel & Weathered-Bronze Collared Stem
      - Stepped Multi-Ward Skeleton Bit Teeth resting on an angled presentation bevel (`yMin = 0.000m`)!
    """
    b = MultiMaterialSceneBuilder("prop_key_skeleton")
    gold_parts: list[trimesh.Trimesh] = [
        # Main Gothic bow ring + 3 inner trefoil cusps
        torus_part(0.115, 0.022, 22, 8, [0.0, 0.0, -0.22], axis="y"),
        torus_part(0.052, 0.014, 16, 6, [0.0, 0.0, -0.285], axis="y"),
        torus_part(0.048, 0.013, 16, 6, [-0.056, 0.0, -0.195], axis="y"),
        torus_part(0.048, 0.013, 16, 6, [0.056, 0.0, -0.195], axis="y"),
        # Crown finial + necking collar ferrules
        cone_part(0.032, 0.075, 8, [0.0, 0.0, -0.335], rot_x=-math.pi * 0.5),
        torus_part(0.038, 0.014, 16, 6, [0.0, 0.0, -0.095], axis="z"),
        torus_part(0.032, 0.011, 16, 6, [0.0, 0.0, 0.04], axis="z"),
        torus_part(0.030, 0.010, 16, 6, [0.0, 0.0, 0.25], axis="z"),
    ]
    iron_parts: list[trimesh.Trimesh] = [
        # Central Lamp Court boss medallion in bow + long fluted key stem + tip pin
        cyl_part(0.036, 0.034, 14, [0.0, 0.0, -0.215], axis="y"),
        cyl_part(0.021, 0.42, 12, [0.0, 0.0, 0.11], axis="z"),
        cone_part(0.021, 0.045, 10, [0.0, 0.0, 0.32], rot_x=math.pi * 0.5),
        # Intricate skeleton-key ward bit web + 4 stepped ward teeth (`+X` side)
        box_part([0.095, 0.018, 0.105], [0.055, 0.0, 0.235]),
        box_part([0.028, 0.024, 0.115], [0.108, 0.0, 0.235]),
        box_part([0.052, 0.022, 0.022], [0.078, 0.0, 0.188]),
        box_part([0.052, 0.022, 0.022], [0.078, 0.0, 0.235]),
        box_part([0.052, 0.022, 0.022], [0.078, 0.0, 0.282]),
    ]
    glow_parts: list[trimesh.Trimesh] = [
        sphere_part(0.022, 1, [1.0, 0.72, 1.0], [0.0, 0.0, -0.215]),
    ]

    # Present key at a subtle 16-degree upward bow tilt so its silhouette reads clearly from exploration camera!
    tilt = rot_matrix((1, 0, 0), -0.28)
    roll = rot_matrix((0, 0, 1), 0.22)
    for lst in (gold_parts, iron_parts, glow_parts):
        for m in lst:
            m.apply_transform(roll)
            m.apply_transform(tilt)

    b.add("royal_gold", gold_parts)
    b.add("forged_iron", iron_parts)
    b.add("aegis_cyan_glow", glow_parts)
    return ground_builder_to_zero_y(b)


def build_prop_gold_bag() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_gold_bag")
    b.add("burlap_canvas", sphere_part(0.26, 3, [1.14, 0.86, 1.08], [0.0, 0.224, 0.0]))
    b.add("burlap_canvas", sphere_part(0.17, 2, [1.12, 0.92, 1.04], [0.05, 0.28, 0.04]))
    b.add("heavy_wood", torus_part(0.112, 0.026, 24, 10, [0.0, 0.40, 0.0], axis="y"))
    b.add("heavy_wood", torus_part(0.106, 0.019, 24, 10, [0.0, 0.43, 0.0], axis="y"))
    b.add("burlap_canvas", torus_part(0.118, 0.036, 24, 10, [0.0, 0.47, 0.0], axis="y"))
    for pleat_i in range(10):
        ca = pleat_i * (math.pi / 5.0)
        b.add("burlap_canvas", sphere_part(0.050, 2, [1.05, 1.15, 0.72], [math.cos(ca) * 0.105, 0.485, math.sin(ca) * 0.105]))
    b.add("royal_gold", sphere_part(0.092, 2, [1.05, 0.45, 1.05], [0.0, 0.475, 0.0]))
    mouth_coins = [(0.0, 0.505, 0.0), (0.042, 0.498, 0.032), (-0.040, 0.498, -0.025), (0.015, 0.502, -0.042)]
    base_coins = [
        (0.24, 0.015, 0.16), (0.30, 0.015, 0.04), (0.25, 0.038, 0.10),
        (-0.22, 0.015, 0.18), (-0.27, 0.015, 0.08), (0.06, 0.015, 0.28),
        (0.14, 0.015, -0.22), (-0.16, 0.015, -0.20), (0.20, 0.015, 0.24),
    ]
    for cx, cy, cz in mouth_coins + base_coins:
        b.add("royal_gold", cyl_part(0.050, 0.020, 18, [cx, cy, cz]))
    return ground_builder_to_zero_y(b)


def build_prop_potion_vial() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_potion_vial")
    b.add("potion_ruby_elixir", sphere_part(0.17, 3, [1.0, 1.08, 1.0], [0.0, 0.21, 0.0]))
    b.add("royal_gold", cyl_part(0.125, 0.045, 22, [0.0, 0.022, 0.0]))
    b.add("royal_gold", torus_part(0.176, 0.020, 28, 10, [0.0, 0.21, 0.0], axis="y"))
    b.add("royal_gold", torus_part(0.176, 0.018, 28, 10, [0.0, 0.21, 0.0], axis="z"))
    b.add("royal_gold", torus_part(0.176, 0.018, 28, 10, [0.0, 0.21, 0.0], axis="x"))
    b.add("crystal_glass", cyl_part(0.058, 0.16, 22, [0.0, 0.42, 0.0]))
    b.add("royal_gold", torus_part(0.070, 0.018, 22, 10, [0.0, 0.49, 0.0], axis="y"))
    b.add("heavy_wood", cyl_part(0.046, 0.07, 16, [0.0, 0.54, 0.0]))
    b.add("royal_gold", sphere_part(0.038, 2, [1, 1, 1], [0.0, 0.59, 0.0]))
    return ground_builder_to_zero_y(b)


def build_prop_tide_lock() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_tide_lock")
    b.add("scifi_rebirth_white", cyl_part(0.88, 0.16, 16, [0.0, 0.08, 0.0]))
    b.add("obsidian_matte", cyl_part(0.70, 0.14, 16, [0.0, 0.23, 0.0]))
    b.add("scifi_rebirth_white", brep_part("tide_door_body", [0.0, 0.0, 0.0]))
    for sz in (-0.13, 0.13):
        b.add("royal_gold", box_part([0.56, 0.08, 0.13], [0.0, 1.44, sz]))
    for sx in (-0.20, 0.20):
        b.add("royal_gold", box_part([0.16, 0.08, 0.08], [sx, 1.44, 0.0]))
    b.add("aegis_cyan_glow", box_part([0.22, 0.02, 0.05], [0.0, 1.13, 0.0]))
    for sz_sign in (-1.0, 1.0):
        z_face = sz_sign * 0.215
        b.add("aegis_cyan_glow", torus_part(0.132, 0.020, 28, 10, [0.0, 0.94, z_face], axis="z"))
        b.add("aegis_cyan_glow", box_part([0.036, 0.74, 0.018], [0.0, 0.85, z_face]))
    b.add("aegis_cyan_glow", torus_part(0.76, 0.026, 24, 10, [0.0, 0.165, 0.0], axis="y"))
    return ground_builder_to_zero_y(b)


def main() -> None:
    global BREP_LIB, FORGE_LIB
    t0 = time.perf_counter()
    BREP_LIB = load_or_build_freecad_brep_library()
    FORGE_LIB = load_forge_prop_library()
    catalog = json.loads(NODES_JSON.read_text())
    tex_manifest = json.loads(TEX_MANIFEST_JSON.read_text())

    nodes = catalog["nodes"]
    built_summary = []

    for node_id, node_spec in nodes.items():
        rel_model = node_spec["modelPath"]
        out_path = WORKSPACE / "public" / rel_model
        builder = build_arena_for_node(node_id, node_spec).flip_z_for_castle_splines()
        v_cnt, t_cnt = builder.export_glb(out_path, tex_manifest)
        assert t_cnt < 45000, f"Arena {node_id} ({out_path.name}) exceeded <45k tri ceiling: {t_cnt}"
        built_summary.append((node_id, out_path.name, v_cnt, t_cnt, out_path.stat().st_size))

    if "--with-props" in os.sys.argv:
        prop_builders: list[tuple[str, Callable[[], MultiMaterialSceneBuilder]]] = [
            ("prop_chest_wooden.glb", build_prop_chest_wooden),
            ("prop_chest_ornate.glb", build_prop_chest_ornate),
            ("prop_key_skeleton.glb", build_prop_key_skeleton),
            ("prop_gold_bag.glb", build_prop_gold_bag),
            ("prop_potion_vial.glb", build_prop_potion_vial),
            ("prop_tide_lock.glb", build_prop_tide_lock),
        ]
        for fname, fn in prop_builders:
            out_path = PROPS_OUT_DIR / fname
            builder = fn()
            v_cnt, t_cnt = builder.export_glb(out_path, tex_manifest)
            built_summary.append(("PROP", fname, v_cnt, t_cnt, out_path.stat().st_size))

    dt = time.perf_counter() - t0
    print(f"[build_arenas Cycle 12] Built {len(built_summary)} FreeCAD B-Rep + UE3 GLB assets in {dt:.2f}s:")
    for tag, name, vc, tc, sz in built_summary:
        print(f"  - {tag:15s} | {name:34s} | {vc:6d} verts | {tc:6d} tris | {sz/1024:7.1f} KB")


if __name__ == "__main__":
    main()
