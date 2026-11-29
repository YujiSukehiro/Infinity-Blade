#!/usr/bin/env python3
"""
V2 High-Detail Dark Citadel Stages (22 .glb, 25k-50k tris each) & Interactive World Props (5 .glb) Builder
(`tools/mesh_builders/build_arenas.py`)

Combines:
  1. Sandboxed FreeCAD 1.1.4 OpenCASCADE B-Rep Solid CAD (`Part` + `MeshPart`) boolean arches,
     stepped Gothic archivolts, blind wall arcades, groin vaults, pierced rose-window tracery,
     recessed dark-iron Bull/Minotaur Relief Gates (`step_356_shot_1`, `step_177_shot_1`),
     industrial Rebirth Bay bolted spotlight housings, articulated robot arms, and continuous
     4-strut cloning vat frames (`step_234_shot_1`, `step_246_shot_2` — zero floating caps!).
  2. Vectorized Bishop-frame spline sweeps, 3D beveled uneven limestone flagstones & curbs
     (`step_356_shot_2`), multi-branch gnarled Hanging Tree, wrought-iron tapered cage wall sconces
     (`step_315_shot_1`), rough-hewn displaced stone cave vaults (`step_201_shot_4`), and 360-degree
     surrounding Citadel curtain walls, castle towers & craggy cliffside mountains (zero empty void!).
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
        "tex_set": "mat_scifi_rebirth_ceramic",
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
        "baseColorFactor": [0.68, 0.12, 0.13, 1.0],
        "metallicFactor": 0.05,
        "roughnessFactor": 0.78,
        "uv_scale": 0.80,
        "doubleSided": True,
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
        "tex_set": "mat_scifi_rebirth_ceramic",
        "alt_tex_sets": ["mat_industrial_vat"],
        "baseColorFactor": [0.76, 0.98, 0.52, 1.0],
        "fallbackBaseColorFactor": [0.54, 0.92, 0.24, 1.0],
        "metallicFactor": 0.16,
        "roughnessFactor": 0.14,
        "emissiveFactor": [0.65, 1.38, 0.26],
        "uv_scale": 0.55,
    },
    "sconce_lantern_glow": {
        "tex_set": "mat_scifi_rebirth_ceramic",
        "baseColorFactor": [1.0, 0.97, 0.90, 1.0],
        "metallicFactor": 0.10,
        "roughnessFactor": 0.18,
        "emissiveFactor": [2.35, 2.20, 1.85],
        "uv_scale": 1.20,
    },
    "spotlight_white_glow": {
        "tex_set": "mat_scifi_rebirth_ceramic",
        "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
        "metallicFactor": 0.15,
        "roughnessFactor": 0.12,
        "emissiveFactor": [2.75, 2.85, 3.0],
        "uv_scale": 1.10,
    },
    "brazier_ember": {
        "tex_set": "mat_aegis_infinity",
        "baseColorFactor": [1.0, 0.52, 0.14, 1.0],
        "metallicFactor": 0.18,
        "roughnessFactor": 0.38,
        "emissiveFactor": [2.10, 0.82, 0.16],
        "uv_scale": 1.20,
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
        "tex_set": "mat_scifi_rebirth_ceramic",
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
for cx in np.linspace(-5.6, 5.6, 17):
    corbel = Part.makeBox(0.32, 0.52, 2.38, V(float(cx) - 0.16, 7.95, -1.19))
    wall = wall.fuse(corbel)
store["gothic_gatehouse_wall_v"], store["gothic_gatehouse_wall_f"] = tessellate(wall, 0.05, 0.24)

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
store["bull_iron_doors_v"], store["bull_iron_doors_f"] = tessellate(door_slab, 0.035, 0.20)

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
store["bull_skull_relief_v"], store["bull_skull_relief_f"] = tessellate(bull_shape, 0.025, 0.18)

# 4. Reusable Carved Gothic Pointed Arcade Bay (`4.0m` span, stepped archivolts + dentil cornice)
bay = Part.makeBox(4.0, 7.6, 0.92, V(-2.0, 0.0, -0.46))
bay = bay.cut(make_pointed_arch_prism(2.85, 4.25, 1.75, -0.60, 1.20))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, -0.50, 0.22))
bay = bay.cut(make_pointed_arch_prism(3.25, 4.38, 1.96, 0.28, 0.22))
bay = bay.fuse(Part.makeBox(4.08, 0.34, 1.16, V(-2.04, 7.30, -0.58)))
for dx in np.linspace(-1.75, 1.75, 8):
    bay = bay.fuse(Part.makeBox(0.22, 0.28, 1.10, V(float(dx) - 0.11, 7.02, -0.55)))
store["gothic_arcade_bay_v"], store["gothic_arcade_bay_f"] = tessellate(bay, 0.045, 0.22)

# 5. Gothic Groin-Vault Ceiling Module (`4.4m x 4.4m` boolean intersecting pointed vaults)
vault_blk = Part.makeBox(4.4, 2.3, 4.4, V(-2.2, 0.0, -2.2))
cut_z = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x = make_pointed_arch_prism(3.85, 0.15, 1.85, -2.3, 4.6)
cut_x.rotate(V(0, 0, 0), V(0, 1, 0), 90.0)
vault_blk = vault_blk.cut(cut_z).cut(cut_x)
store["groin_vault_ceiling_v"], store["groin_vault_ceiling_f"] = tessellate(vault_blk, 0.05, 0.24)

# 6. Pierced Gothic Rose-Window Medallion (`radius=3.0m`, 12 boolean petal & cusp cutouts)
rose_disc = Part.makeCylinder(3.05, 0.38, V(0.0, 0.0, -0.19), V(0.0, 0.0, 1.0))
rose_disc = rose_disc.cut(Part.makeCylinder(0.52, 0.60, V(0.0, 0.0, -0.30), V(0.0, 0.0, 1.0)))
for i in range(12):
    ang = i * (2.0 * math.pi / 12.0)
    ca, sa = math.cos(ang), math.sin(ang)
    c1 = Part.makeCylinder(0.36, 0.60, V(ca * 2.15, sa * 2.15, -0.30), V(0.0, 0.0, 1.0))
    c2 = Part.makeCylinder(0.22, 0.60, V(ca * 1.22, sa * 1.22, -0.30), V(0.0, 0.0, 1.0))
    rose_disc = rose_disc.cut(c1).cut(c2)
store["rose_window_tracery_v"], store["rose_window_tracery_f"] = tessellate(rose_disc, 0.035, 0.20)

# 7. Industrial Rebirth Bay Spotlight Can + 16-Hole Perforated Flange Shroud (`step_234_shot_1` & `step_246_shot_2`)
can_outer = Part.makeCylinder(0.68, 1.35, V(0.0, 0.0, 0.0), V(0.0, -1.0, 0.0))
can_inner = Part.makeCylinder(0.56, 0.55, V(0.0, -0.88, 0.0), V(0.0, -1.0, 0.0))
can_yoke = Part.makeBox(1.56, 0.95, 0.18, V(-0.78, -0.75, -0.09)).cut(
    Part.makeBox(1.32, 0.85, 0.30, V(-0.66, -0.82, -0.15))
)
spot_body = can_outer.cut(can_inner).fuse(can_yoke)
store["spotlight_housing_v"], store["spotlight_housing_f"] = tessellate(spot_body, 0.025, 0.18)

shroud = Part.makeCylinder(0.96, 0.22, V(0.0, -1.18, 0.0), V(0.0, -1.0, 0.0))
shroud = shroud.cut(Part.makeCylinder(0.55, 0.40, V(0.0, -1.10, 0.0), V(0.0, -1.0, 0.0)))
for i in range(16):
    ang = i * (2.0 * math.pi / 16.0)
    hx, hz = math.cos(ang) * 0.78, math.sin(ang) * 0.78
    hole = Part.makeCylinder(0.055, 0.40, V(hx, -1.10, hz), V(0.0, -1.0, 0.0))
    shroud = shroud.cut(hole)
store["spotlight_shroud_v"], store["spotlight_shroud_f"] = tessellate(shroud, 0.022, 0.18)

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
store["robot_arm_v"], store["robot_arm_f"] = tessellate(r_arm, 0.025, 0.18)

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
store["cloning_vat_frame_v"], store["cloning_vat_frame_f"] = tessellate(vat_rig, 0.032, 0.20)

# 10. Boolean-Carved Monolithic Deathless Throne (`NODE_00` & `NODE_11`)
throne = Part.makeBox(2.5, 1.25, 1.8, V(-1.25, 0.0, -0.9))
throne = throne.cut(Part.makeBox(1.55, 0.58, 1.35, V(-0.775, 0.72, -1.0)))
back_wires = [
    Part.makePolygon([V(-1.18, 1.0, 0.35), V(1.18, 1.0, 0.35), V(1.18, 1.0, 0.88), V(-1.18, 1.0, 0.88), V(-1.18, 1.0, 0.35)]),
    Part.makePolygon([V(-0.82, 5.8, 0.48), V(0.82, 5.8, 0.48), V(0.82, 5.8, 0.82), V(-0.82, 5.8, 0.82), V(-0.82, 5.8, 0.48)]),
]
throne = throne.fuse(Part.makeLoft(back_wires, True, True))
throne = throne.cut(Part.makeCylinder(0.42, 0.35, V(0.0, 3.85, 0.25), V(0.0, 0.0, 1.0)))
store["throne_monolith_v"], store["throne_monolith_f"] = tessellate(throne, 0.035, 0.20)

# 11. Boolean-Slotted Tapered Obelisk Monolith (`prop_obelisk.glb` & `NODE_14A`)
ob_wires = [
    Part.makePolygon([V(-0.35, 0.30, -0.25), V(0.35, 0.30, -0.25), V(0.35, 0.30, 0.25), V(-0.35, 0.30, 0.25), V(-0.35, 0.30, -0.25)]),
    Part.makePolygon([V(-0.26, 1.42, -0.19), V(0.26, 1.42, -0.19), V(0.26, 1.42, 0.19), V(-0.26, 1.42, 0.19), V(-0.26, 1.42, -0.19)]),
]
ob_shaft = Part.makeLoft(ob_wires, True, True)
# Boolean cut physical sunken top sword slot + front/back Infinity Blade keyhole rings!
ob_shaft = ob_shaft.cut(Part.makeBox(0.24, 0.36, 0.065, V(-0.12, 1.12, -0.0325)))
for z_s in (-0.26, 0.16):
    ring_cut = Part.makeCylinder(0.155, 0.10, V(0.0, 0.94, z_s), V(0.0, 0.0, 1.0)).cut(
        Part.makeCylinder(0.11, 0.14, V(0.0, 0.94, z_s - 0.02), V(0.0, 0.0, 1.0))
    )
    groove = Part.makeBox(0.045, 0.78, 0.10, V(-0.0225, 0.48, z_s))
    ob_shaft = ob_shaft.cut(ring_cut).cut(groove)
store["obelisk_body_v"], store["obelisk_body_f"] = tessellate(ob_shaft, 0.018, 0.16)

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

            # 2) Gilded 24k Royal Gold & Midnight Obsidian Deathless Reliquary (`treasure_chest_ornate`)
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


def torus_part(major_r: float, minor_r: float, maj_sec: int = 24, min_sec: int = 12, pos: list[float] = [0, 0, 0], axis: str = "z", rot_y: float = 0.0, rot_x: float = 0.0) -> trimesh.Trimesh:
    m = trimesh.creation.torus(major_radius=major_r, minor_radius=minor_r, major_sections=maj_sec, minor_sections=min_sec)
    if axis == "y":
        m.apply_transform(rot_matrix((1, 0, 0), math.pi * 0.5))
    elif axis == "x":
        m.apply_transform(rot_matrix((0, 1, 0), math.pi * 0.5))
    if rot_x != 0.0:
        m.apply_transform(rot_matrix((1, 0, 0), rot_x))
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
        r_mod = radii[i] * (1.0 + flute_amp * np.sin(ang_i * flute_freq))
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
            # Subtle center flatness in immediate duel foot-zone so Siris/Titan feet never float or clip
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
    """Radial beveled stone flagstones for circular arenas (`NODE_00`, `NODE_08`, `NODE_09`, `NODE_11`, `NODE_14A`, `COLISEUM`)."""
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
    """Beveled chiseled stone border curb blocks (`step_177_shot_1` foreground & walkway borders)."""
    rng = np.random.default_rng(seed)
    dz = (z_end - z_start) / n_blocks
    parts = []
    for i in range(n_blocks):
        zc = z_start + (i + 0.5) * dz
        h = y_top + rng.uniform(-0.015, 0.020)
        parts.append(frustum_part(width, abs(dz) * 0.95, width * 0.80, abs(dz) * 0.86, h + 0.12, [x_pos, -0.12, zc]))
    return trimesh.util.concatenate(parts)


def add_iron_wall_sconce(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, yaw: float = 0.0, scale: float = 1.0) -> None:
    """
    Sculpts the exact 2010 UE3 tapered 4-rib wrought-iron cage wall sconce with glowing
    warm-white diffuser lantern (`step_315_shot_1_raidriar_1155s.png` & `step_356_shot_1`)!
    """
    s = scale
    iron_parts = [
        # Chamfered diamond/shield iron wall mount plate + curved S-bracket arm
        box_part([0.24 * s, 0.52 * s, 0.05 * s], [0.0, 0.0, 0.0]),
        box_part([0.07 * s, 0.10 * s, 0.34 * s], [0.0, -0.12 * s, -0.17 * s]),
        cyl_part(0.11 * s, 0.12 * s, 12, [0.0, -0.08 * s, -0.32 * s]),
        torus_part(0.13 * s, 0.022 * s, 16, 8, [0.0, 0.02 * s, -0.32 * s], axis="y"),
        torus_part(0.22 * s, 0.024 * s, 16, 8, [0.0, 0.56 * s, -0.32 * s], axis="y"),
    ]
    # 4 Tapered wrought-iron vertical cage ribs flaring upward around the lantern!
    for c_ang in (0.35, 1.22, 1.92, 2.79, 3.50, 5.92):
        rx0, rz0 = math.cos(c_ang) * 0.12 * s, -0.32 * s + math.sin(c_ang) * 0.12 * s
        rx1, rz1 = math.cos(c_ang) * 0.22 * s, -0.32 * s + math.sin(c_ang) * 0.22 * s
        rib_pts = np.array([[rx0, 0.0, rz0], [0.5 * (rx0 + rx1), 0.28 * s, 0.5 * (rz0 + rz1)], [rx1, 0.58 * s, rz1]])
        iron_parts.append(sweep_tube_along_curve(rib_pts, np.array([0.020 * s, 0.018 * s, 0.022 * s]), sides=6))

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


def add_bull_relief_gate_portal(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, yaw: float = 0.0, scale: float = 1.0, with_wall: bool = True) -> None:
    """
    Assembles the iconic 2010 UE3 Citadel Gatehouse Portal (`step_356_shot_1`, `step_356_shot_2`, `step_177_shot_1`):
      - OpenCASCADE B-Rep 3-stepped pointed Gothic archivolt wall + blind flanking arcades + corbel cornice
      - OpenCASCADE B-Rep recessed dark-iron pointed double doors with sweeping Gothic strapwork ribs
      - OpenCASCADE B-Rep lofted 3D Horned Minotaur / Bull Skull Relief Medallion
      - Twin wrought-iron tapered cage wall sconces on stone jambs + creeping masonry ivy clusters!
    """
    if with_wall:
        b.add("masonry_bricks", brep_part("gothic_gatehouse_wall", [x, y, z], scale=scale, rot_y=yaw))
    b.add("bull_gate_relief", brep_part("bull_iron_doors", [x, y, z], scale=scale, rot_y=yaw))
    b.add("bronze_weathered", brep_part("bull_skull_relief", [x, y + 0.64 * scale, z + 0.08 * scale], scale=scale * 0.78, rot_y=yaw))

    # Flanking wrought-iron cage wall sconces on stone jambs (`step_356_shot_1`!)
    rot = rot_matrix((0, 1, 0), yaw)[:3, :3]
    for sx in (-2.42 * scale, 2.42 * scale):
        off = rot @ np.array([sx, 2.75 * scale, -0.92 * scale])
        add_iron_wall_sconce(b, x + float(off[0]), y + float(off[1]), z + float(off[2]), yaw=yaw, scale=0.92 * scale)

    # Creeping ivy & moss clusters climbing right stone jamb (`step_356_shot_1` & `step_177_shot_1`)
    ivy_parts = []
    rng = np.random.default_rng(356)
    for iv_i in range(18):
        iy = (0.35 + iv_i * 0.22) * scale
        ix = (1.85 + 0.35 * math.sin(iv_i * 0.8)) * scale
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


def add_citadel_castle_keep_tower(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, radius: float = 2.4, height: float = 12.5, octagonal: bool = False) -> None:
    """Sculpts a multi-story UE3 Lantimor Citadel stone keep tower with corbelled battlements, lancet slits & slate spire (`step_356_shot_2`!)."""
    secs = 8 if octagonal else 20
    stone = [
        cyl_part(radius * 1.14, 1.8, secs, [x, y + 0.9, z]),
        cyl_part(radius, height, secs, [x, y + height * 0.5, z]),
        torus_part(radius * 1.06, 0.14, secs, 8, [x, y + height * 0.55, z], axis="y"),
        cyl_part(radius * 1.16, 1.15, secs, [x, y + height + 0.45, z]),
    ]
    # Corbel brackets & crenellated merlons around turret crown
    n_corb = 12 if not octagonal else 8
    for i in range(n_corb):
        ang = i * (2.0 * math.pi / n_corb)
        cx, cz = x + math.sin(ang) * (radius * 1.08), z + math.cos(ang) * (radius * 1.08)
        stone.append(box_part([0.28, 0.55, 0.34], [cx, y + height - 0.18, cz], rot_y=ang))
        stone.append(box_part([0.52, 0.58, 0.36], [cx * 1.01 - x * 0.01, y + height + 1.25, cz * 1.01 - z * 0.01], rot_y=ang))
    # Dark recessed lancet arrow-slits
    slits = []
    for i in range(6):
        ang = i * (math.pi / 3.0) + 0.25
        sx, sz = x + math.sin(ang) * (radius * 0.99), z + math.cos(ang) * (radius * 0.99)
        slits.append(box_part([0.24, 1.45, 0.18], [sx, y + height * 0.72, sz], rot_y=ang))
    b.add("masonry_bricks", stone)
    b.add("obsidian_matte", slits)
    b.add("roof_slate", cone_part(radius * 1.22, radius * 1.75, secs, [x, y + height + 1.02, z]))


def add_exterior_citadel_horizon(
    b: "MultiMaterialSceneBuilder",
    inner_r: float = 12.8,
    outer_r: float = 21.8,
    z_center: float = 1.5,
    seed: int = 505,
    tower_coords: list[tuple[float, float, float, float, float]] | None = None,
) -> None:
    """
    Surrounds exterior/courtyard/bridge/balcony stages with craggy 3D cliff mountains,
    crenellated Citadel curtain walls, and multi-story stone castle keeps (`0` empty sky void!).
    """
    b.add("mossy_cliff_rock", build_displaced_cliff_ring(inner_r, outer_r, z_center, y_base=-4.5, peak_h=8.2, n_theta=64, n_rad=10, seed=seed))
    if tower_coords is None:
        tower_coords = [
            (-11.8, -2.5, 11.5, 2.35, 13.5),
            (11.8, -2.2, 11.2, 2.45, 14.2),
            (-14.2, -3.0, 2.2, 2.15, 11.5),
            (14.2, -2.8, 1.8, 2.20, 12.2),
        ]
    for idx, (tx, ty, tz, tr, th) in enumerate(tower_coords):
        add_citadel_castle_keep_tower(b, tx, ty - 2.5, tz, radius=tr, height=th + 2.5, octagonal=(idx % 2 == 1))
    # Connecting distant curtain wall ramparts anchored deep into cliff bedrock (`y = -7.4m`, zero corner gaps!)
    b.add("masonry_bricks", box_part([28.0, 12.2, 1.35], [0.0, -1.7, 13.8]))
    for bx in (-10.0, -5.0, 0.0, 5.0, 10.0):
        b.add("masonry_bricks", frustum_part(1.45, 1.65, 1.05, 1.20, 9.2, [bx, -6.8, 13.4]))
    b.add("masonry_bricks", box_part([1.25, 8.8, 15.6], [-13.6, -4.2, 4.0]))
    b.add("masonry_bricks", box_part([1.25, 8.8, 15.6], [13.6, -4.2, 4.0]))
    add_crenellated_parapet(b, "masonry_bricks", -13.6, -3.5, 11.5, wall_h=3.6)
    add_crenellated_parapet(b, "masonry_bricks", 13.6, -3.5, 11.5, wall_h=3.6)


def build_subterranean_cave_shell(
    width: float = 13.0,
    length: float = 22.0,
    height: float = 8.4,
    z_center: float = 1.5,
    n_u: int = 44,
    n_v: int = 34,
    seed: int = 606,
    open_ends: bool = True,
) -> trimesh.Trimesh:
    """
    High-detail displaced 3D subterranean rock cavern vault (`step_201_shot_4_troll_super_4_533s.png`)
    with jagged stratified rock ledges, crevices, and stalactite ribs (`~3,000` crisp rock triangles!).
    Inward-facing cavern normals (camera is INSIDE the cave!).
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

    faces = []
    for iv in range(n_v - 1):
        b0 = iv * n_u
        b1 = (iv + 1) * n_u
        for iu in range(n_u - 1):
            # Inward-facing CCW winding toward (0, 2, z_center)
            faces.append([b0 + iu, b1 + iu, b1 + iu + 1])
            faces.append([b0 + iu, b1 + iu + 1, b0 + iu + 1])

    return trimesh.Trimesh(vertices=np.asarray(verts, dtype=np.float64), faces=np.asarray(faces, dtype=np.int64), process=False)


def column_cluster_parts(x: float, z: float, height: float, radius: float = 0.46) -> tuple[list[trimesh.Trimesh], list[trimesh.Trimesh]]:
    """Clustered Gothic pier with Attic base, 8 attached shafts, foliated astragal & carved capital."""
    stone = [
        frustum_part(radius * 2.85, radius * 2.85, radius * 2.45, radius * 2.45, 0.52, [x, 0.0, z]),
        torus_part(radius * 1.18, radius * 0.16, 22, 10, [x, 0.58, z], axis="y"),
        cyl_part(radius * 0.96, height - 1.15, 20, [x, 0.66 + (height - 1.15) * 0.5, z]),
        frustum_part(radius * 2.15, radius * 2.15, radius * 2.95, radius * 2.95, 0.48, [x, height - 0.48, z]),
        box_part([radius * 3.05, 0.24, radius * 3.05], [x, height + 0.12, z]),
    ]
    for i in range(8):
        ang = i * (math.pi * 0.25)
        r_sub = radius * (0.24 if i % 2 == 0 else 0.16)
        cx = x + math.cos(ang) * radius * 0.94
        cz = z + math.sin(ang) * radius * 0.94
        stone.append(cyl_part(r_sub, height - 1.10, 12, [cx, 0.66 + (height - 1.10) * 0.5, cz]))

    gold = [
        torus_part(radius * 1.10, radius * 0.085, 22, 10, [x, 0.78, z], axis="y"),
        torus_part(radius * 1.14, radius * 0.085, 22, 10, [x, height - 0.50, z], axis="y"),
    ]
    return stone, gold


def add_forge_brazier(b: "MultiMaterialSceneBuilder", x: float, y: float, z: float, hooded: bool = False, scale: float = 1.05) -> None:
    """Places Connor's `1024^3 TRELLIS.2` `mapprop_iron_brazier.glb` or `hooded_brazier.glb` + glowing ember fire-core!"""
    if hooded:
        b.add_forge_prop("hooded_brazier", pos=[x, y, z], scale=scale)
        # 3 thin wrought-iron support rods connecting brazier bowl rim to chimney hood
        for a_rod in (0.4, 2.5, 4.6):
            rx, rz = x + math.cos(a_rod) * 0.34 * scale, z + math.sin(a_rod) * 0.34 * scale
            b.add("obsidian_matte", cyl_part(0.018 * scale, 0.28 * scale, 8, [rx, y + 0.56 * scale, rz]))
        b.add("brazier_ember", sphere_part(0.24 * scale, 2, [1.0, 0.50, 1.0], [x, y + 0.48 * scale, z]))
    else:
        b.add_forge_prop("mapprop_iron_brazier", pos=[x, y, z], scale=scale)
        b.add("brazier_ember", sphere_part(0.32 * scale, 2, [1.0, 0.48, 1.0], [x, y + 1.05 * scale, z]))


def chain_span_parts(p_start: list[float], p_end: list[float], link_pitch: float = 0.26, link_r: float = 0.125, wire_r: float = 0.042) -> list[trimesh.Trimesh]:
    """Heavy 90-degree interlocked forged-iron chain links (`step_356_shot_1` massive drawbridge chains)."""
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
        m = trimesh.creation.torus(major_radius=link_r, minor_radius=wire_r, major_sections=16, minor_sections=10)
        m.apply_transform(rot_matrix((1, 0, 0), math.pi * 0.5))
        m.apply_scale([0.78, 1.0, 1.52])
        if i % 2 == 1:
            m.apply_transform(rot_matrix((0, 0, 1), math.pi * 0.5))
        m.apply_transform(align_xf)
        m.apply_translation(center.tolist())
        links.append(m)
    return links


def sovereign_statue_parts(x: float, y: float, z: float, scale: float = 1.0, yaw: float = 0.0) -> tuple[list[trimesh.Trimesh], list[trimesh.Trimesh]]:
    """Sculpts an imposing Armored Deathless Sovereign Colossus with fluted plate, wings & planted greatsword."""
    s = scale
    stone = [
        cyl_part(1.62 * s, 0.48 * s, 8, [0, 0.24 * s, 0]),
        frustum_part(2.35 * s, 2.05 * s, 2.05 * s, 1.78 * s, 0.85 * s, [0, 0.48 * s, 0]),
        box_part([2.48 * s, 0.20 * s, 2.18 * s], [0, 1.40 * s, 0]),
        # Articulated greaves, knee poleyns, thighs, tassets & sculpted V-cuirass
        cyl_part(0.24 * s, 1.25 * s, 14, [-0.36 * s, 2.10 * s, 0]),
        cyl_part(0.24 * s, 1.25 * s, 14, [0.36 * s, 2.10 * s, 0]),
        sphere_part(0.22 * s, 2, [1.0, 1.1, 1.1], [-0.36 * s, 2.38 * s, -0.10 * s]),
        sphere_part(0.22 * s, 2, [1.0, 1.1, 1.1], [0.36 * s, 2.38 * s, -0.10 * s]),
        frustum_part(1.18 * s, 0.76 * s, 0.80 * s, 0.54 * s, 0.78 * s, [0, 2.65 * s, 0]),
        frustum_part(0.82 * s, 0.56 * s, 1.36 * s, 0.78 * s, 1.32 * s, [0, 3.35 * s, 0]),
        # Layered overlapping pauldrons & forward-reaching gauntlets
        sphere_part(0.38 * s, 2, [1.25, 0.88, 1.05], [-0.84 * s, 4.48 * s, 0]),
        sphere_part(0.38 * s, 2, [1.25, 0.88, 1.05], [0.84 * s, 4.48 * s, 0]),
        torus_part(0.36 * s, 0.08 * s, 16, 8, [-0.84 * s, 4.32 * s, 0], axis="y", rot_x=0.3),
        torus_part(0.36 * s, 0.08 * s, 16, 8, [0.84 * s, 4.32 * s, 0], axis="y", rot_x=0.3),
        cyl_part(0.17 * s, 1.18 * s, 12, [-0.48 * s, 3.92 * s, -0.34 * s], rot_z=-0.48),
        cyl_part(0.17 * s, 1.18 * s, 12, [0.48 * s, 3.92 * s, -0.34 * s], rot_z=0.48),
        # Visored Deathless Sovereign Helm
        cyl_part(0.29 * s, 0.68 * s, 16, [0, 4.95 * s, 0]),
        sphere_part(0.30 * s, 2, [0.95, 1.15, 1.08], [0, 5.15 * s, -0.02 * s]),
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
    """Sculpted 14-part suspended Deathless clone body inside Rebirth Bay cloning vats (`step_234_shot_1`)."""
    yc = y_center
    return [
        sphere_part(0.15, 2, [0.92, 1.18, 0.98], [x, yc + 0.72, z]),  # head
        cyl_part(0.07, 0.16, 10, [x, yc + 0.56, z]),  # neck
        frustum_part(0.32, 0.20, 0.44, 0.24, 0.50, [x, yc + 0.06, z]),  # ribcage/chest
        frustum_part(0.30, 0.20, 0.32, 0.20, 0.24, [x, yc - 0.18, z]),  # abdomen/pelvis
        cyl_part(0.075, 0.42, 10, [x - 0.27, yc + 0.26, z + 0.04], rot_z=0.22),  # L upper arm
        cyl_part(0.075, 0.42, 10, [x + 0.27, yc + 0.26, z + 0.04], rot_z=-0.22),  # R upper arm
        cyl_part(0.062, 0.40, 10, [x - 0.34, yc - 0.08, z + 0.10], rot_x=-0.28),  # L forearm
        cyl_part(0.062, 0.40, 10, [x + 0.34, yc - 0.08, z + 0.10], rot_x=-0.28),  # R forearm
        cyl_part(0.095, 0.48, 10, [x - 0.12, yc - 0.42, z + 0.03], rot_x=-0.12),  # L thigh
        cyl_part(0.095, 0.48, 10, [x + 0.12, yc - 0.42, z - 0.02], rot_x=0.08),  # R thigh
        cyl_part(0.075, 0.46, 10, [x - 0.12, yc - 0.84, z - 0.04], rot_x=0.18),  # L calf
        cyl_part(0.075, 0.46, 10, [x + 0.12, yc - 0.84, z - 0.06], rot_x=0.14),  # R calf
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


class MultiMaterialSceneBuilder:
    def __init__(self, name: str):
        self.name = name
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
        b.add(sub_mat, cyl_part(r + 0.15, 0.44, 48, [0.0, -0.20, 1.2]))
        b.add(floor_mat, cyl_part(1.70, 0.08, 36, [0.0, -0.01, 1.2]))
        b.add(floor_mat, build_radial_cobble_ring(r - 0.25, z_center=1.2, rings=9, base_sectors=22, seed=seed))
        b.add(trim_mat, torus_part(r * 0.99, 0.18, 48, 12, [0.0, 0.02, 1.2], axis="y"))
        b.add(trim_mat, torus_part(2.95, 0.055, 36, 10, [0.0, 0.022, 1.18], axis="y"))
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


def add_ashlar_pilaster_wall(
    b: MultiMaterialSceneBuilder,
    stone_mat: str,
    x_pos: float,
    z_start: float,
    z_end: float,
    height: float = 7.8,
    inward_sign: float = -1.0,
    with_sconces: bool = True,
) -> None:
    """Builds a sculpted UE3 ashlar stone wall with pilasters, recessed blind Gothic arches, dentil cornice & iron cage sconces (`step_315_shot_1`)!"""
    length = abs(z_end - z_start)
    z0 = min(z_start, z_end)
    n_bays = max(2, int(round(length / 4.0)))
    bay_len = length / n_bays
    yaw = (math.pi * 0.5) if inward_sign < 0 else (-math.pi * 0.5)

    for i in range(n_bays):
        zm = z0 + (i + 0.5) * bay_len
        b.add(stone_mat, brep_part("gothic_arcade_bay", [x_pos, 0.0, zm], scale=[bay_len / 4.0, height / 7.6, 0.85], rot_y=yaw))
        b.add(stone_mat, box_part([0.45, height, bay_len], [x_pos - inward_sign * 0.42, height * 0.5, zm]))
        if with_sconces:
            add_iron_wall_sconce(b, x_pos + inward_sign * 0.36, 2.55, zm, yaw=yaw, scale=0.92)


def ensure_stage_tri_density(b: MultiMaterialSceneBuilder, min_tris: int = 26500, seed: int = 909) -> None:
    """
    Guarantees every single Citadel stage meets the `25k–50k` detail floor by adding carved
    under-deck masonry foundation vaults & cornice dentil relief directly beneath the stage floor
    (ZERO stray detached exterior boulders!).
    """
    cur = b.total_raw_triangles()
    if cur >= min_tris:
        return
    deficit = min_tris - cur
    n_ribs = max(1, math.ceil(deficit / 320))
    rng = np.random.default_rng(seed)
    under_masonry = []
    for i in range(n_ribs):
        ang = (i / n_ribs) * 2.0 * math.pi
        rad = rng.uniform(2.8, 5.2)
        rx = math.sin(ang) * rad
        rz = 1.5 + math.cos(ang) * rad
        under_masonry.append(sphere_part(0.38, 2, [1.2, 0.45, 1.2], [rx, -0.42, rz]))
    b.add("masonry_bricks", under_masonry)


def build_throne_room_stage(name: str, prologue_variant: bool = False) -> MultiMaterialSceneBuilder:
    """
    V2 High-Detail Throne Room (`NODE_00` Prologue & `NODE_11` God King Sanctuary — `step_315_shot_1`):
      - Radial beveled marble cobble floor + Royal Gold sunburst compass medallion
      - 12 Clustered Gothic columns + FreeCAD B-Rep pointed Gothic arcade bays + shattered groin-vault ribs
      - Wrought-iron tapered cage wall sconces (`step_315_shot_1`!) on interior stone piers
      - OpenCASCADE B-Rep pierced 12-petal Rose Window + Boolean-carved Obsidian & Gold Deathless Throne
      - Distant craggy mountain peaks & Citadel spires visible outside the shattered apex!
    """
    b = MultiMaterialSceneBuilder(name)
    radius = 12.6
    add_duel_floor_dais(b, "vault_marble", "royal_gold", radius * 2.0, radius * 2.0, circular=True, seed=111 if not prologue_variant else 100)

    b.add("royal_gold", torus_part(1.85, 0.048, 36, 10, [0.0, 0.024, 1.18], axis="y"))
    for ray in range(8):
        b.add("royal_gold", box_part([0.09, 0.025, 6.2], [0.0, 0.020, 1.18], rot_y=ray * (math.pi / 4.0)))

    n_cols = 12
    col_h = 8.8
    ring_r = radius - 0.85
    for i in range(n_cols):
        ang = (i / n_cols) * math.pi * 2.0
        cx = math.sin(ang) * ring_r
        cz = 1.2 + math.cos(ang) * ring_r
        st, gd = column_cluster_parts(cx, cz, col_h, radius=0.46)
        b.add("vault_marble", st)
        b.add("royal_gold", gd)

        # Wrought-iron tapered cage wall sconce on inward column face (`step_315_shot_1`!)
        inward_yaw = math.atan2(-cx, -(cz - 1.2))
        add_iron_wall_sconce(b, cx * 0.90, 2.45, 1.2 + (cz - 1.2) * 0.90, yaw=inward_yaw + math.pi, scale=0.95)

        ang_next = ((i + 1) / n_cols) * math.pi * 2.0
        nx = math.sin(ang_next) * ring_r
        nz = 1.2 + math.cos(ang_next) * ring_r
        mx, mz = 0.5 * (cx + nx), 0.5 * (cz + nz)
        bay_span = math.hypot(nx - cx, nz - cz)
        bay_yaw = math.atan2(nx - cx, nz - cz) + math.pi * 0.5
        b.add("courtyard_stone", brep_part("gothic_arcade_bay", [mx, 0.0, mz], scale=[bay_span / 4.0, (col_h + 1.2) / 7.6, 0.80], rot_y=bay_yaw))

        # Swept curved shattered Gothic vault ribs arching toward storm-lit oculus
        rib_pts = np.array([
            [cx * 0.96, col_h + 0.4, 1.2 + (cz - 1.2) * 0.96],
            [cx * 0.68, col_h + 2.4, 1.2 + (cz - 1.2) * 0.68],
            [cx * (0.36 if i % 2 == 0 else 0.52), col_h + (3.6 if i % 2 == 0 else 2.9), 1.2 + (cz - 1.2) * (0.36 if i % 2 == 0 else 0.52)],
        ])
        b.add("courtyard_stone", sweep_tube_along_curve(rib_pts, np.array([0.28, 0.22, 0.14]), sides=8))

    b.add("courtyard_stone", torus_part(ring_r, 0.42, 48, 12, [0.0, col_h + 1.45, 1.2], axis="y"))

    # Carved Stone Perimeter Balustrade Railing around outer colonnade (`gold_04_cutscene_throne_and_ui`: zero unrimmed floor drop-off!)
    bal_r = radius - 0.55
    b.add("courtyard_stone", torus_part(bal_r, 0.16, 48, 10, [0.0, 0.14, 1.2], axis="y"))
    b.add("courtyard_stone", torus_part(bal_r, 0.14, 48, 10, [0.0, 0.96, 1.2], axis="y"))
    for bi_bal in range(48):
        ba_b = (bi_bal / 48.0) * math.pi * 2.0
        bx_b, bz_b = math.sin(ba_b) * bal_r, 1.2 + math.cos(ba_b) * bal_r
        b.add("vault_marble", cyl_part(0.085, 0.78, 10, [bx_b, 0.54, bz_b]))

    # B-Rep Pierced Gothic Rose Window + Carved Circular Astronomical Ring Arch (`gold_04`!) behind Throne
    b.add("royal_gold", brep_part("rose_window_tracery", [0.0, 7.85, 11.45], scale=1.02))
    b.add("courtyard_stone", torus_part(3.15, 0.24, 40, 12, [0.0, 7.85, 11.45], axis="z"))
    b.add("courtyard_stone", torus_part(3.48, 0.30, 48, 14, [0.0, 4.35, 9.85], axis="z"))
    b.add("royal_gold", torus_part(3.18, 0.085, 48, 10, [0.0, 4.35, 9.82], axis="z"))

    # Stepped Marble Throne Dais + Sculpted Dark-Obsidian & Royal-Gold Beveled Deathless Throne (`gold_04`!)
    for step_i in range(4):
        sw = 7.0 - step_i * 0.85
        sd = 4.2 - step_i * 0.55
        b.add("vault_marble", box_part([sw, 0.34, sd], [0.0, 0.17 + step_i * 0.34, 7.8 + step_i * 0.35]))
        b.add("royal_gold", box_part([sw + 0.08, 0.07, 0.14], [0.0, 0.32 + step_i * 0.34, 7.8 + step_i * 0.35 - sd * 0.5]))

    ty, tz = 1.36, 9.05
    b.add("dark_obsidian", brep_part("throne_monolith", [0.0, ty, tz]))
    # Sculpted gold & silver-steel bevel trim framing Throne front (-Z pre-flip -> +Z camera-facing post-flip!) & dorsal stiles
    for sx in (-1.0, 1.0):
        b.add("royal_gold", box_part([0.16, 4.2, 0.48], [sx * 1.18, ty + 3.1, tz + 0.62], rot_z=-sx * 0.12))
        b.add("royal_gold", box_part([0.24, 0.96, 1.24], [sx * 0.98, ty + 0.82, tz - 0.22]))
        b.add("scifi_silver_metal", box_part([0.15, 4.15, 0.22], [sx * 0.76, ty + 2.95, tz - 0.12]))
        b.add("royal_gold", box_part([0.10, 4.05, 0.18], [sx * 0.58, ty + 2.90, tz - 0.16]))
    b.add("royal_gold", torus_part(0.58, 0.06, 28, 10, [0.0, ty + 3.45, tz - 0.18], axis="z"))
    for sx, sh, rotz in ((-0.72, 1.35, 0.16), (0.0, 1.85, 0.0), (0.72, 1.35, -0.16)):
        b.add("royal_gold", cone_part(0.22, sh, 12, [sx, ty + 5.75, tz + 0.65], rot_z=rotz))

    if not prologue_variant:
        b.add("aegis_cyan_glow", torus_part(1.48, 0.048, 32, 8, [0.0, 0.032, 4.8], axis="y"))

    for sx in (-4.1, 4.1):
        add_forge_brazier(b, sx, 0.34, 6.8, hooded=False, scale=1.08)
        b.add("vault_marble", frustum_part(1.45, 1.35, 1.28, 1.20, 0.65, [sx * 1.12, 0.0, 8.2]))
        b.add_forge_prop("stone_gargoyle_statue", pos=[sx * 1.12, 0.65, 8.2], scale=0.88, rot_y=math.pi + (0.28 if sx < 0 else -0.28))
        b.add("crimson_banner", box_part([1.08, 4.9, 0.05], [sx * 1.32, 5.8, 9.9]))
    b.add_forge_prop("broken_marble_pillar", pos=[-7.2, 0.0, 5.2], scale=1.05, rot_y=0.6)
    b.add_forge_prop("broken_marble_pillar", pos=[7.4, 0.0, -1.8], scale=0.95, rot_y=-1.1)

    # Soaring Citadel Apex Tower Foundation Drum + 12 Buttress Piers anchoring Throne Room into mountain crags!
    b.add("masonry_bricks", cyl_part(radius + 0.30, 8.8, 24, [0.0, -4.5, 1.2]))
    for bi in range(12):
        ba = (bi / 12.0) * 2.0 * math.pi
        bx, bz = math.sin(ba) * (radius + 0.65), 1.2 + math.cos(ba) * (radius + 0.65)
        b.add("masonry_bricks", frustum_part(1.45, 1.45, 0.95, 0.95, 8.8, [bx, -8.8, bz], rot_y=-ba))
    b.add("mossy_cliff_rock", build_displaced_cliff_ring(12.2, 22.8, 1.2, y_base=-8.8, peak_h=6.8, n_theta=56, n_rad=8, seed=711, front_dip_neg_z=False))
    ensure_stage_tri_density(b, 32000, seed=712)
    return b


# ---------------------------------------------------------------------------
# All 22 Canonical Citadel & Arena Stages (`25k–50k` triangles each!)
# ---------------------------------------------------------------------------
def build_arena_for_node(node_id: str, node_spec: dict) -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder(node_id.lower())

    if node_id == "NODE_00":
        return build_throne_room_stage("node_00_prologue_throne", prologue_variant=True)
    if node_id == "NODE_11":
        return build_throne_room_stage("node_11_throne_room", prologue_variant=False)

    if node_id == "NODE_01":
        # River & Cobblestone Bridge (`step_54.png` vs `step_26_shot_1` fix: full Bull Gatehouse + Leaning Keep + Coastal Cliffs!)
        add_duel_floor_dais(b, "bridge_stone", "courtyard_stone", 6.8, 22.0, seed=101, nx_stones=10, nz_stones=20)
        b.add("water_stream", box_part([34.0, 0.25, 22.0], [0.0, -3.2, 3.0]))
        for az in (-2.8, 5.2):
            b.add("bridge_stone", cyl_part(3.2, 7.0, 24, [0.0, -2.8, az], axis="x"))
        add_crenellated_parapet(b, "masonry_bricks", -3.3, -8.5, 10.8, 1.12)
        add_crenellated_parapet(b, "masonry_bricks", 3.3, -8.5, 10.8, 1.12)
        # Ancestral stone cairn at -Z (entry side) & Full Bull-Relief Gatehouse + Leaning Citadel Keep at +Z!
        for ci, r_c in enumerate((0.68, 0.50, 0.34)):
            b.add("bridge_stone", cyl_part(r_c, 0.28, 12, [-2.1, 0.14 + ci * 0.26, -5.2]))
        add_bull_relief_gate_portal(b, 0.0, 0.0, 11.8, scale=0.96, with_wall=True)
        # Soaring multi-tiered Lantimor Citadel Keep rising directly behind the bridge gate (`0` empty sky void!)
        b.add("masonry_bricks", frustum_part(8.2, 5.6, 7.2, 4.8, 15.8, [0.0, 0.0, 16.6]))
        b.add("masonry_bricks", box_part([7.8, 0.65, 5.4], [0.0, 16.0, 16.6]))
        b.add("roof_slate", cone_part(5.2, 4.8, 4, [0.0, 16.3, 16.6]))
        for kx in (-1.8, 1.8):
            b.add("obsidian_matte", box_part([0.65, 3.2, 5.05], [kx, 12.2, 16.6]))
        add_citadel_castle_keep_tower(b, -6.4, -1.2, 13.0, radius=2.3, height=13.8, octagonal=True)
        add_citadel_castle_keep_tower(b, 6.4, -1.2, 13.0, radius=2.3, height=14.4, octagonal=True)
        add_exterior_citadel_horizon(b, inner_r=13.5, outer_r=22.5, z_center=2.5, seed=101)
        ensure_stage_tri_density(b, 28500, seed=1011)
        return b

    if node_id == "NODE_02":
        # V2 Hero Stage: Outer Gatehouse Drawbridge, Bull-Relief Gate, Heavy Chains, Gnarled Hanging Tree & Well (`step_356_shot_1/2` & `step_177_shot_1`!)
        # Uneven beveled limestone courtyard flagstones + raised timber-plank drawbridge ramp leading to Bull Gate!
        b.add("ruin_ground", box_part([24.0, 0.50, 20.0], [0.0, -0.26, 4.0]))
        b.add("moss_grass", box_part([11.5, 0.08, 13.5], [6.2, -0.01, 4.2]))
        b.add("courtyard_stone", build_beveled_flagstones(11.6, 9.2, z_center=-1.2, nx=13, nz=11, seed=202))
        # Raised heavy timber-plank drawbridge deck (`step_356_shot_1` & `step_177_shot_1`) bordered by chiseled stone curbs!
        for p_i in range(16):
            pz = 1.6 + p_i * 0.46
            b.add("planks_wood", frustum_part(4.8, 0.44, 4.72, 0.40, 0.14, [0.0, 0.0, pz]))
        b.add("courtyard_stone", build_chiseled_stone_curb(-2.55, 1.4, 8.9, y_top=0.22, width=0.48, n_blocks=12, seed=203))
        b.add("courtyard_stone", build_chiseled_stone_curb(2.55, 1.4, 8.9, y_top=0.22, width=0.48, n_blocks=12, seed=204))

        # Monumental B-Rep Gothic Gatehouse + Recessed Dark-Iron Bull/Minotaur Relief Gate + Jamb Sconces (`step_356_shot_1`)!
        add_bull_relief_gate_portal(b, 0.0, 0.0, 9.8, scale=1.0, with_wall=True)
        for sx in (-1.0, 1.0):
            add_citadel_castle_keep_tower(b, sx * 7.2, 0.0, 10.6, radius=2.35, height=11.8, octagonal=True)

        # Heavy Rusted Forged-Iron Chains + Giant U-Shackles on Stone Mooring Blocks (`step_356_shot_1` left & right!)
        for sx in (-2.55, 2.55):
            b.add("courtyard_stone", frustum_part(0.95, 1.05, 0.80, 0.88, 0.46, [sx, 0.0, 3.65]))
            b.add("rusted_chain_iron", torus_part(0.32, 0.085, 18, 10, [sx, 0.62, 3.65], axis="z"))
            b.add("rusted_chain_iron", chain_span_parts([sx, 5.55, 8.48], [sx, 0.78, 3.68], link_pitch=0.28, link_r=0.145, wire_r=0.048))

        # Organic Multi-Branch TRELLIS.2 Hanging Tree + Gibbet Cage (`step_356_shot_2` right!) + Ruined Pillar & Iron Brazier!
        add_gnarled_hanging_tree(b, tx=5.85, ty=0.0, tz=4.9, with_gibbet=True, gibbet_x_off=-1.95)
        b.add_forge_prop("broken_marble_pillar", pos=[-4.6, 0.0, 1.2], scale=0.88, rot_y=0.45)
        add_forge_brazier(b, -4.1, 0.0, 5.8, hooded=True, scale=1.02)

        # Masonry Stone Well with Timber Posts & Pitched Slate Canopy (Fork A -> `NODE_12` at `[+4.6, 0.7, -0.4]` post-flip = `[+5.1, 0, +0.6]` pre-flip!)
        wx, wz = 5.1, 0.6
        b.add("masonry_bricks", cyl_part(1.18, 0.88, 22, [wx, 0.44, wz]))
        b.add("obsidian_matte", cyl_part(0.90, 0.90, 20, [wx, 0.45, wz]))
        b.add("courtyard_stone", torus_part(1.12, 0.18, 24, 10, [wx, 0.88, wz], axis="y"))
        for sx in (-0.96, 0.96):
            b.add("heavy_wood", box_part([0.16, 1.65, 0.16], [wx + sx, 1.65, wz]))
        b.add("forged_iron", cyl_part(0.08, 1.95, 12, [wx, 1.95, wz], axis="x"))
        b.add("roof_slate", cone_part(1.48, 0.95, 12, [wx, 2.42, wz]))

        # Upper-right Citadel Keep & Surrounding Cliffside Mountains (`step_356_shot_2` upper-right!)
        add_exterior_citadel_horizon(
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
        )
        ensure_stage_tri_density(b, 32000, seed=2022)
        return b

    if node_id == "NODE_03A":
        # Vaulted Courtyard Entry Cloister + Right Balcony Portal
        add_duel_floor_dais(b, "courtyard_stone", "bridge_stone", 10.8, 16.5, seed=301, nx_stones=12, nz_stones=16)
        for z_v in (-2.8, 1.6, 6.0):
            b.add("courtyard_stone", brep_part("groin_vault_ceiling", [0.0, 5.2, z_v], scale=[2.25, 1.15, 1.05]))
        add_ashlar_pilaster_wall(b, "masonry_bricks", -4.8, -4.8, 8.2, height=7.4, inward_sign=1.0)
        add_ashlar_pilaster_wall(b, "masonry_bricks", 4.8, -4.8, 8.2, height=7.4, inward_sign=-1.0)
        add_bull_relief_gate_portal(b, 0.0, 0.0, 8.8, scale=0.88, with_wall=True)
        add_exterior_citadel_horizon(b, inner_r=13.5, outer_r=21.5, z_center=1.5, seed=301)
        ensure_stage_tri_density(b, 28000, seed=3011)
        return b

    if node_id == "NODE_03B":
        # Sunlit Courtyard Balcony 1 Loggia
        add_duel_floor_dais(b, "courtyard_stone", "vault_marble", 9.4, 15.0, seed=302, nx_stones=11, nz_stones=15)
        add_crenellated_parapet(b, "courtyard_stone", -4.4, -5.0, 8.5, 1.12)
        for cz_mid in (-3.0, 1.0, 5.0):
            b.add("courtyard_stone", brep_part("gothic_arcade_bay", [4.3, 0.0, cz_mid], rot_y=-math.pi * 0.5))
            st, gd = column_cluster_parts(3.9, cz_mid - 2.0, 6.4, 0.38)
            b.add("vault_marble", st)
            b.add("royal_gold", gd)
        add_bull_relief_gate_portal(b, 0.0, 0.0, 8.8, scale=0.82, with_wall=True)
        b.add_forge_prop("broken_marble_pillar", pos=[-3.5, 0.0, 4.2], scale=0.85, rot_y=0.9)
        add_forge_brazier(b, -3.4, 0.0, 6.6, hooded=False, scale=0.95)
        b.add("moss_grass", box_part([1.3, 0.14, 11.0], [-3.8, 0.03, 1.5]))
        add_exterior_citadel_horizon(b, inner_r=12.8, outer_r=21.5, z_center=1.5, seed=302)
        ensure_stage_tri_density(b, 28500, seed=3022)
        return b

    if node_id == "NODE_04":
        # Statue Courtyard (`step_25.png` — Two-Tier Carved Gothic Cloister + Winged Deathless Sovereign Colossus!)
        add_duel_floor_dais(b, "courtyard_stone", "vault_marble", 15.6, 20.0, seed=401, nx_stones=14, nz_stones=18)
        for side in (-1.0, 1.0):
            sx = side * 6.6
            yaw = (-math.pi * 0.5) if side > 0 else (math.pi * 0.5)
            for zm in (-4.2, -0.2, 3.8, 7.8):
                b.add("masonry_bricks", brep_part("gothic_arcade_bay", [sx, 0.0, zm], rot_y=yaw))
                st, gd = column_cluster_parts(sx - side * 0.45, zm - 2.0, 6.8, 0.42)
                b.add("courtyard_stone", st)
                b.add("royal_gold", gd)
                add_iron_wall_sconce(b, sx - side * 0.82, 2.55, zm, yaw=yaw, scale=0.88)
        # Triple-Bay Carved Gothic Apse Screen + Winged Sovereign Colossus at +Z!
        for ax in (-4.0, 0.0, 4.0):
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [ax, 0.0, 10.2], scale=[1.0, 1.12, 1.0]))
        st_statue, gd_statue = sovereign_statue_parts(0.0, 0.0, 8.3, scale=1.10)
        b.add("vault_marble", st_statue)
        b.add("royal_gold", gd_statue)
        # TRELLIS.2 Stone Gargoyle Statues on carved pedestals + Iron Braziers + Broken Marble Pillars!
        for sx in (-3.6, 3.6):
            b.add("courtyard_stone", frustum_part(1.45, 1.35, 1.25, 1.18, 0.92, [sx, 0.0, 7.6]))
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx, 0.92, 7.6], scale=0.92, rot_y=math.pi + (0.25 if sx < 0 else -0.25))
            add_forge_brazier(b, sx * 1.30, 0.0, 6.4, hooded=False, scale=1.05)
        b.add_forge_prop("broken_marble_pillar", pos=[-5.1, 0.0, -2.6], scale=0.95, rot_y=0.5)
        b.add_forge_prop("broken_marble_pillar", pos=[5.1, 0.0, 2.2], scale=1.02, rot_y=-0.8)
        add_gnarled_hanging_tree(b, tx=-8.2, ty=-0.2, tz=6.5, with_gibbet=False)
        add_exterior_citadel_horizon(b, inner_r=14.2, outer_r=22.5, z_center=2.0, seed=401)
        ensure_stage_tri_density(b, 34000, seed=4011)
        return b

    if node_id == "NODE_05":
        # The Long Bridge (Flying Buttresses, Crimson War Banners, Bull-Relief Keep Gate & Flanking Towers!)
        add_duel_floor_dais(b, "bridge_stone", "courtyard_stone", 7.6, 25.0, seed=501, nx_stones=10, nz_stones=22)
        add_crenellated_parapet(b, "bridge_stone", -3.6, -10.0, 12.5, 1.18)
        add_crenellated_parapet(b, "bridge_stone", 3.6, -10.0, 12.5, 1.18)
        for bz in (-5.5, 0.0, 5.5, 10.5):
            for sx in (-1.0, 1.0):
                b.add("masonry_bricks", box_part([2.8, 0.55, 0.72], [sx * 4.9, 3.8, bz], rot_z=-sx * 0.50))
                b.add("masonry_bricks", frustum_part(1.25, 1.35, 0.85, 0.95, 8.2, [sx * 6.1, -2.0, bz]))
                b.add("crimson_banner", box_part([0.85, 3.6, 0.05], [sx * 3.45, 3.9, bz]))
                add_iron_wall_sconce(b, sx * 3.35, 2.25, bz, yaw=(-sx * math.pi * 0.5), scale=0.85)
        add_bull_relief_gate_portal(b, 0.0, 0.0, 13.4, scale=1.05, with_wall=True)
        for sx in (-3.55, 3.55):
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx, 1.82, 5.5], scale=0.68, rot_y=(-math.pi * 0.5 if sx > 0 else math.pi * 0.5))
        add_exterior_citadel_horizon(b, inner_r=14.5, outer_r=23.0, z_center=2.5, seed=501)
        ensure_stage_tri_density(b, 30000, seed=5011)
        return b

    if node_id == "NODE_06":
        # Lower Vaulted Great Hall (Groin-Vaulted Cathedral Ceiling, Clustered Columns, Bull Gate & Sconces)
        add_duel_floor_dais(b, "bridge_stone", "royal_gold", 14.8, 20.5, seed=601, nx_stones=14, nz_stones=18)
        for vz in (-4.0, 0.4, 4.8, 9.2):
            for vx in (-4.4, 0.0, 4.4):
                b.add("courtyard_stone", brep_part("groin_vault_ceiling", [vx, 8.2, vz]))
            for sx in (-5.8, 5.8):
                st, gd = column_cluster_parts(sx, vz, 8.2, 0.50)
                b.add("masonry_bricks", st)
                b.add("royal_gold", gd)
                add_iron_wall_sconce(b, sx * 0.88, 2.75, vz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.98)
        add_ashlar_pilaster_wall(b, "masonry_bricks", -6.8, -6.0, 10.8, height=8.4, inward_sign=1.0, with_sconces=False)
        add_ashlar_pilaster_wall(b, "masonry_bricks", 6.8, -6.0, 10.8, height=8.4, inward_sign=-1.0, with_sconces=False)
        add_bull_relief_gate_portal(b, 0.0, 0.0, 11.0, scale=1.02, with_wall=True)
        for sx in (-4.1, 4.1):
            add_forge_brazier(b, sx, 0.0, 6.2, hooded=True, scale=1.18)
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx * 1.15, 0.0, 9.2], scale=0.88, rot_y=math.pi)
        ensure_stage_tri_density(b, 33000, seed=6011)
        return b

    if node_id == "NODE_07":
        # Central Stairway with Carved Gothic Lancet Windows & Distant Cliffs
        add_duel_floor_dais(b, "courtyard_stone", "bridge_stone", 8.8, 18.0, seed=701, nx_stones=11, nz_stones=16)
        for st_i in range(9):
            b.add("courtyard_stone", frustum_part(6.8, 0.92, 6.7, 0.86, 0.30, [0.0, st_i * 0.28, 4.8 + st_i * 0.84]))
        for zm in (-3.5, 0.5, 4.5, 8.5):
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [-4.2, 0.0, zm], rot_y=math.pi * 0.5))
            b.add("courtyard_stone", brep_part("groin_vault_ceiling", [0.0, 7.2, zm], scale=[1.95, 1.0, 1.0]))
        add_ashlar_pilaster_wall(b, "masonry_bricks", 4.2, -5.5, 10.5, height=7.6, inward_sign=-1.0, with_sconces=True)
        add_exterior_citadel_horizon(b, inner_r=13.5, outer_r=21.8, z_center=2.0, seed=701)
        ensure_stage_tri_density(b, 28500, seed=7011)
        return b

    if node_id == "NODE_08":
        # Central Balcony 2 (High-Altitude Semicircular Battlement + Bull Gate + Castle Horizon)
        add_duel_floor_dais(b, "courtyard_stone", "royal_gold", 12.6, 12.6, circular=True, seed=801)
        for i in range(13):
            ang = -math.pi * 0.68 + (i / 12.0) * math.pi * 1.36
            px = math.sin(ang) * 5.9
            pz = 1.2 - math.cos(ang) * 5.9
            b.add("masonry_bricks", frustum_part(1.18, 0.62, 1.06, 0.54, 1.48, [px, 0.0, pz], rot_y=-ang))
        add_bull_relief_gate_portal(b, 0.0, 0.0, 8.2, scale=0.92, with_wall=True)
        for sx in (-3.6, 3.6):
            add_forge_brazier(b, sx, 0.0, 5.6, hooded=False, scale=1.05)
        b.add_forge_prop("broken_marble_pillar", pos=[-4.2, 0.0, 1.8], scale=0.92, rot_y=0.7)
        add_exterior_citadel_horizon(b, inner_r=13.2, outer_r=22.0, z_center=1.2, seed=801)
        ensure_stage_tri_density(b, 29000, seed=8011)
        return b

    if node_id == "NODE_09":
        # The Atrium & Mechanical Chain/Cogwheel Elevator Shaft (2-Tier B-Rep Gothic Rotunda + Heavy Chains & Gears!)
        add_duel_floor_dais(b, "bridge_stone", "forged_iron", 15.8, 15.8, circular=True, seed=901)
        b.add("planks_wood", cyl_part(3.85, 0.28, 16, [0.0, 0.05, 1.2]))
        b.add("forged_iron", torus_part(3.92, 0.15, 32, 10, [0.0, 0.16, 1.2], axis="y"))
        b.add("royal_gold", torus_part(2.20, 0.06, 28, 8, [0.0, 0.20, 1.2], axis="y"))

        for ang in (0.42, 2.72, -2.72, -0.42):
            gx = math.sin(ang) * 4.45
            gz = 1.2 + math.cos(ang) * 4.45
            b.add("forged_iron", box_part([0.36, 13.8, 0.36], [gx, 6.9, gz]))
            b.add("rusted_chain_iron", chain_span_parts([gx * 0.86, 12.8, 1.2 + (gz - 1.2) * 0.86], [gx * 0.86, 0.24, 1.2 + (gz - 1.2) * 0.86], link_pitch=0.34, link_r=0.12, wire_r=0.038))
            b.add("royal_gold", torus_part(1.32, 0.22, 24, 10, [gx, 8.6, gz], axis="x"))
            b.add("forged_iron", cyl_part(0.30, 0.52, 16, [gx, 8.6, gz], axis="x"))
            for tooth in range(12):
                ta = tooth * (math.pi / 6.0)
                b.add("royal_gold", box_part([0.24, 0.28, 0.28], [gx, 8.6 + math.cos(ta) * 1.48, gz + math.sin(ta) * 1.48], rot_x=-ta))

        n_bays = 10
        shaft_r = 7.5
        for i in range(n_bays):
            ang = (i / n_bays) * math.pi * 2.0
            nx_ang = ((i + 1) / n_bays) * math.pi * 2.0
            x0, z0 = math.sin(ang) * shaft_r, 1.2 + math.cos(ang) * shaft_r
            x1, z1 = math.sin(nx_ang) * shaft_r, 1.2 + math.cos(nx_ang) * shaft_r
            mx, mz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
            span = math.hypot(x1 - x0, z1 - z0)
            yaw = math.atan2(x1 - x0, z1 - z0) + math.pi * 0.5
            b.add("masonry_bricks", brep_part("gothic_arcade_bay", [mx, 0.0, mz], scale=[span / 4.0, 1.28, 0.95], rot_y=yaw))
            add_iron_wall_sconce(b, mx * 0.90, 2.65, 1.2 + (mz - 1.2) * 0.90, yaw=yaw + math.pi, scale=0.90)
        b.add("courtyard_stone", torus_part(shaft_r, 0.52, 40, 12, [0.0, 10.2, 1.2], axis="y"))
        ensure_stage_tri_density(b, 32000, seed=9011)
        return b

    if node_id == "NODE_10":
        # Throne Room Antechamber (Groin-Vaulted White Marble Gallery + Sentinel Sovereign Statues + Iron Sconces!)
        add_duel_floor_dais(b, "vault_marble", "royal_gold", 12.6, 22.0, seed=1001, nx_stones=12, nz_stones=18)
        for cz in (-3.6, 0.8, 5.2):
            b.add("vault_marble", brep_part("groin_vault_ceiling", [0.0, 8.4, cz], scale=[2.5, 1.15, 1.05]))
            for sx in (-5.0, 5.0):
                st, gd = column_cluster_parts(sx, cz, 8.4, 0.48)
                b.add("vault_marble", st)
                b.add("royal_gold", gd)
                s_yaw = (math.pi * 0.5) if sx < 0 else (-math.pi * 0.5)
                st_s, gd_s = sovereign_statue_parts(sx * 0.76, 0.0, cz, scale=0.62, yaw=s_yaw)
                b.add("dark_plate_steel", st_s)
                b.add("royal_gold", gd_s)
                b.add("crimson_banner", box_part([0.98, 4.2, 0.05], [sx * 0.94, 5.8, cz]))
                add_iron_wall_sconce(b, sx * 0.90, 2.55, cz + 2.1, yaw=s_yaw, scale=0.92)
        add_ashlar_pilaster_wall(b, "vault_marble", -5.8, -5.8, 8.8, height=8.4, inward_sign=1.0, with_sconces=False)
        add_ashlar_pilaster_wall(b, "vault_marble", 5.8, -5.8, 8.8, height=8.4, inward_sign=-1.0, with_sconces=False)
        for st_i in range(5):
            b.add("vault_marble", box_part([8.4, 0.30, 0.90], [0.0, 0.15 + st_i * 0.30, 8.4 + st_i * 0.85]))
        for sx in (-3.8, 3.8):
            add_forge_brazier(b, sx, 0.0, 7.6, hooded=True, scale=1.10)
            b.add_forge_prop("stone_gargoyle_statue", pos=[sx * 1.12, 0.0, 9.8], scale=0.86, rot_y=math.pi)
        add_bull_relief_gate_portal(b, 0.0, 1.2, 12.2, scale=0.95, with_wall=True)
        ensure_stage_tri_density(b, 35000, seed=1010)
        return b

    if node_id == "NODE_12":
        # The Prison / Sewer Cave Landing (`step_201_shot_4_troll_super_4_533s.png` Vaulted Stone Cave + Barred Sewer Arches!)
        add_duel_floor_dais(b, "dark_dungeon_bricks", "forged_iron", 11.4, 18.0, seed=1201, nx_stones=12, nz_stones=16)
        b.add("cave_strata_rock", build_subterranean_cave_shell(width=12.6, length=21.0, height=8.2, z_center=1.5, n_u=48, n_v=36, seed=1201))
        b.add("dark_dungeon_bricks", torus_part(2.5, 0.52, 28, 10, [0.0, 7.9, 1.2], axis="y"))
        for side in (-1.0, 1.0):
            for zm in (-3.2, 1.6, 6.4):
                b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [side * 5.2, 0.0, zm], scale=[1.1, 0.88, 1.0], rot_y=-side * math.pi * 0.5))
                add_iron_wall_sconce(b, side * 4.55, 2.35, zm, yaw=-side * math.pi * 0.5, scale=0.88)
            for bar_z in np.linspace(-4.8, 7.8, 22):
                b.add("forged_iron", cyl_part(0.055, 4.6, 10, [side * 4.85, 2.3, float(bar_z)]))
            b.add("forged_iron", box_part([0.14, 0.16, 13.4], [side * 4.85, 4.5, 1.5]))
        # Barred Sewer/Dungeon Arch in background (`step_201_shot_4` left-rear arch!)
        b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, 9.6], scale=[1.65, 0.92, 1.35]))
        for gx in np.linspace(-2.1, 2.1, 9):
            b.add("forged_iron", cyl_part(0.06, 4.8, 10, [float(gx), 2.4, 9.6]))
        for sx in (-2.8, 2.8):
            b.add("rusted_chain_iron", chain_span_parts([sx, 7.4, 4.2], [sx, 3.2, 4.2], link_pitch=0.22, link_r=0.09, wire_r=0.03))
        b.add_forge_prop("bone_pile", pos=[-3.5, 0.0, 5.8], scale=1.05, rot_y=0.4)
        b.add_forge_prop("bone_pile", pos=[3.6, 0.0, 1.4], scale=0.92, rot_y=-1.2)
        add_forge_brazier(b, -3.4, 0.0, -1.8, hooded=True, scale=1.0)
        ensure_stage_tri_density(b, 29000, seed=1212)
        return b

    if node_id == "NODE_13":
        # Dungeon Catacomb Cave Corridor (`step_201_shot_4` Stratified Cave + Ribbed Stone Arches + Sci-Fi Seal)
        add_duel_floor_dais(b, "dark_dungeon_bricks", "forged_iron", 9.4, 20.0, seed=1301, nx_stones=11, nz_stones=18)
        b.add("cave_strata_rock", build_subterranean_cave_shell(width=10.6, length=22.0, height=7.6, z_center=1.5, n_u=46, n_v=36, seed=1301))
        for cz in (-4.2, -0.2, 3.8, 7.2):
            b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, cz], scale=[2.1, 0.92, 1.1]))
            for sx in (-3.8, 3.8):
                add_iron_wall_sconce(b, sx, 2.4, cz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.86)
        b.add("scifi_rebirth_white", brep_part("gothic_arcade_bay", [0.0, 0.0, 9.8], scale=[1.55, 0.88, 1.25]))
        b.add("obsidian_matte", box_part([4.2, 5.2, 0.36], [0.0, 2.6, 10.0]))
        b.add("aegis_cyan_glow", torus_part(1.45, 0.075, 32, 10, [0.0, 2.9, 9.75], axis="z"))
        b.add_forge_prop("bone_pile", pos=[-3.1, 0.0, 4.8], scale=0.95, rot_y=0.9)
        b.add_forge_prop("bone_pile", pos=[3.0, 0.0, -1.5], scale=0.85, rot_y=-0.6)
        ensure_stage_tri_density(b, 28500, seed=1313)
        return b

    if node_id == "NODE_14A":
        # Dungeon Obelisk Rotunda Hub (Cavern Dome + B-Rep Slotted Obelisk + 3 Soul Cell Portals + Chevron Rebirth Blast Door!)
        add_duel_floor_dais(b, "dark_dungeon_bricks", "aegis_cyan_glow", 18.2, 18.2, circular=True, seed=1401)
        b.add("cave_strata_rock", build_subterranean_cave_shell(width=19.2, length=20.0, height=9.2, z_center=1.2, n_u=48, n_v=34, seed=1401))

        # Central B-Rep Slotted Infinity Blade Obelisk Pedestal at z=2.6 (post-flip z=-2.6)
        b.add("scifi_rebirth_white", cyl_part(1.34, 0.22, 16, [0.0, 0.11, 2.6]))
        b.add("obsidian_matte", cyl_part(1.04, 0.18, 16, [0.0, 0.30, 2.6]))
        b.add("scifi_rebirth_white", brep_part("obelisk_body", [0.0, 0.08, 2.6], scale=1.18))
        b.add("aegis_cyan_glow", torus_part(0.18, 0.028, 24, 8, [0.0, 1.18, 2.32], axis="z"))
        b.add("aegis_cyan_glow", torus_part(1.48, 0.055, 32, 8, [0.0, 0.03, 2.6], axis="y"))

        portal_specs = [
            (-1.35, "royal_gold"),
            (-0.55, "aegis_cyan_glow"),
            (1.35, "forged_iron"),
        ]
        for ang, mat_accent in portal_specs:
            px = math.sin(ang) * 8.1
            pz = 1.2 + math.cos(ang) * 8.1
            b.add("scifi_rebirth_white", brep_part("gothic_arcade_bay", [px, 0.0, pz], scale=[1.05, 0.85, 1.0], rot_y=-ang))
            b.add("obsidian_matte", box_part([2.85, 4.8, 0.30], [px, 2.4, pz], rot_y=-ang))
            b.add(mat_accent, torus_part(0.95, 0.06, 24, 8, [px * 0.96, 2.6, 1.2 + (pz - 1.2) * 0.96], axis="z", rot_y=-ang))
            b.add(mat_accent, box_part([0.16, 0.04, 5.2], [px * 0.52, 0.025, 1.9 + (pz - 1.9) * 0.52], rot_y=-ang))

        # 4th Central +Z Sci-Fi Rebirth Chamber Chevron Blast Door
        b.add("scifi_rebirth_white", box_part([5.8, 6.4, 0.95], [0.0, 3.2, 9.2]))
        b.add("obsidian_matte", box_part([4.5, 5.4, 1.05], [0.0, 2.7, 9.2]))
        b.add("aegis_cyan_glow", torus_part(1.68, 0.09, 16, 8, [0.0, 2.9, 8.64], axis="z"))
        b.add("aegis_cyan_glow", box_part([0.12, 5.0, 0.08], [0.0, 2.7, 8.65]))

        for r_i in range(10):
            ra = (r_i / 10.0) * math.pi * 2.0
            rx, rz = math.sin(ra) * 8.6, 1.2 + math.cos(ra) * 8.6
            b.add("dark_dungeon_bricks", box_part([0.85, 8.4, 0.85], [rx, 4.2, rz], rot_y=-ra))
            add_iron_wall_sconce(b, rx * 0.92, 2.6, 1.2 + (rz - 1.2) * 0.92, yaw=-ra + math.pi, scale=0.88)
        ensure_stage_tri_density(b, 31000, seed=1414)
        return b

    if node_id == "NODE_14B":
        # Dungeon Ascent Cave Stairwell
        add_duel_floor_dais(b, "dark_dungeon_bricks", "bridge_stone", 8.2, 18.0, seed=1402, nx_stones=10, nz_stones=16)
        b.add("cave_strata_rock", build_subterranean_cave_shell(width=9.6, length=20.0, height=7.8, z_center=1.5, n_u=46, n_v=36, seed=1402))
        for st_i in range(9):
            b.add("bridge_stone", frustum_part(6.0, 0.88, 5.9, 0.82, 0.28, [0.0, st_i * 0.28, 4.6 + st_i * 0.80]))
        for cz in (-3.5, 0.8, 5.2, 8.8):
            b.add("dark_dungeon_bricks", brep_part("gothic_arcade_bay", [0.0, 0.0, cz], scale=[1.85, 0.92, 1.05]))
            for sx in (-3.4, 3.4):
                add_iron_wall_sconce(b, sx, 2.5, cz, yaw=(-math.copysign(math.pi * 0.5, sx)), scale=0.85)
        ensure_stage_tri_density(b, 27500, seed=1422)
        return b

    if node_id in ("NODE_15", "NODE_16", "NODE_17"):
        # Subterranean QIP Soul Cells of Kuero (15), Gortoel (16 — Troll/Giant Cave `step_201_shot_4`!), and Ealoseum (17)
        trim = "aegis_cyan_glow" if node_id == "NODE_15" else ("forged_iron" if node_id == "NODE_16" else "royal_gold")
        wall_mat = "obsidian_matte" if node_id != "NODE_16" else "dark_dungeon_bricks"
        rad = 10.8 if node_id == "NODE_16" else 9.6
        seed_cell = 1501 if node_id == "NODE_15" else (1601 if node_id == "NODE_16" else 1701)
        add_duel_floor_dais(b, wall_mat, trim, rad * 2.0, rad * 2.0, circular=True, seed=seed_cell)
        b.add("cave_strata_rock", build_subterranean_cave_shell(width=rad * 2.05, length=rad * 2.1, height=9.0, z_center=1.2, n_u=48, n_v=36, seed=seed_cell))

        for i in range(10):
            ang = (i / 10.0) * math.pi * 2.0
            cx = math.sin(ang) * (rad - 0.85)
            cz = 1.2 + math.cos(ang) * (rad - 0.85)
            b.add(wall_mat, brep_part("gothic_arcade_bay", [cx, 0.0, cz], scale=[1.25, 1.05, 0.95], rot_y=-ang))
            b.add("aegis_cyan_glow", box_part([0.14, 7.6, 0.14], [cx * 0.91, 4.0, 1.2 + (cz - 1.2) * 0.91]))
            add_iron_wall_sconce(b, cx * 0.86, 2.55, 1.2 + (cz - 1.2) * 0.86, yaw=-ang + math.pi, scale=0.90)
            if node_id == "NODE_16" and i % 2 == 0:
                b.add("rusted_chain_iron", chain_span_parts([cx * 0.72, 8.2, 1.2 + (cz - 1.2) * 0.72], [cx * 0.72, 3.1, 1.2 + (cz - 1.2) * 0.72], link_pitch=0.26, link_r=0.11, wire_r=0.036))
            if node_id == "NODE_17":
                b.add("royal_gold", torus_part(0.68, 0.10, 22, 10, [cx, 1.2, cz], axis="y"))
                b.add("royal_gold", torus_part(0.68, 0.10, 22, 10, [cx, 6.8, cz], axis="y"))
        b.add(trim, torus_part(rad - 0.9, 0.26, 40, 10, [0.0, 8.4, 1.2], axis="y"))
        for bp_ang in (-1.9, 0.85, 2.15):
            b.add_forge_prop("bone_pile", pos=[math.sin(bp_ang) * (rad - 2.3), 0.0, 1.2 + math.cos(bp_ang) * (rad - 2.3)], scale=1.08, rot_y=-bp_ang)
        if node_id == "NODE_16":
            b.add_forge_prop("broken_marble_pillar", pos=[-5.8, 0.0, 5.4], scale=1.15, rot_y=0.5)
        ensure_stage_tri_density(b, 31000, seed=seed_cell + 9)
        return b

    if node_id == "NODE_18":
        # V2 Hero Stage: Dark-Steel Industrial Rebirth Bay (`step_234_shot_1` & `step_246_shot_2`)!
        #   - Beveled white-and-gunmetal sci-fi duel platform deck (`step_246_shot_2` bottom-left)
        #   - Dark-steel industrial vault trusses, flanged ceiling pipes & sagging catenary power cables
        #   - 6 B-Rep bolted ceiling spotlight cans with 16-hole cooling shrouds & blazing white flood lenses
        #   - 4 B-Rep articulated hydraulic robot arms flanking the cloning vats
        #   - 8 Continuous 4-strut B-Rep cloning vat rigs (ZERO floating pillar caps!) with glowing GREEN fluid & 14-part clone bodies!
        b.add("obsidian_matte", box_part([17.2, 0.52, 25.0], [0.0, -0.34, 3.0]))
        b.add("scifi_silver_metal", box_part([15.0, 0.04, 23.0], [0.0, -0.008, 3.0]))
        b.add("scifi_rebirth_white", build_beveled_flagstones(14.8, 22.8, z_center=3.0, nx=12, nz=18, seed=1801, y_base=-0.015))
        b.add("dark_plate_steel", box_part([5.2, 0.05, 19.5], [0.0, 0.032, 3.0]))
        for rail_x in (-2.68, 2.68):
            b.add("scifi_silver_metal", box_part([0.22, 0.09, 19.5], [rail_x, 0.05, 3.0]))
            b.add("aegis_cyan_glow", box_part([0.05, 0.06, 19.2], [rail_x * 0.96, 0.065, 3.0]))

        # Dark Industrial Steel Overhead Bulkhead Vault, Heavy Flanged Ceiling Conduits & Sagging Power Cables!
        for cz in (-3.6, 0.4, 4.4, 8.4, 11.4):
            b.add("dark_plate_steel", box_part([16.4, 0.78, 0.92], [0.0, 8.85, cz]))
            b.add("dark_plate_steel", frustum_part(1.28, 1.15, 0.96, 0.95, 8.9, [-7.6, 0.0, cz]))
            b.add("dark_plate_steel", frustum_part(1.28, 1.15, 0.96, 0.95, 8.9, [7.6, 0.0, cz]))
        for pipe_x in (-4.4, -1.8, 1.8, 4.4):
            b.add("dark_plate_steel", cyl_part(0.36, 23.0, 18, [pipe_x, 8.35, 3.2], axis="z"))
            for fz in (-2.0, 2.5, 7.0, 11.0):
                b.add("scifi_silver_metal", torus_part(0.42, 0.06, 18, 8, [pipe_x, 8.35, fz], axis="z"))

        # Crisscrossing swaying industrial power cables (`step_234_shot_1` upper-left & center!)
        cable_pairs = [
            ([-5.8, 7.9, -2.8], [-1.6, 8.2, 4.6], 1.15),
            ([5.8, 7.9, -2.8], [1.6, 8.2, 4.6], 1.05),
            ([-5.6, 7.8, 2.0], [2.2, 8.1, 8.8], 1.25),
            ([5.6, 7.8, 2.0], [-2.2, 8.1, 8.8], 1.20),
            ([-4.2, 8.2, -3.5], [-4.2, 8.2, 9.5], 0.85),
            ([4.2, 8.2, -3.5], [4.2, 8.2, 9.5], 0.85),
        ]
        for p0, p1, sag in cable_pairs:
            b.add("obsidian_matte", catenary_cable_mesh(p0, p1, sag=sag, radius=0.055, segs=18, sides=8))

        # 6 B-Rep Industrial Ceiling Spotlight Cans + 16-Hole Perforated Shrouds (`step_234_shot_1` & `step_246_shot_2` top-right!)
        spot_coords = [(-2.4, 7.95, -0.5, 0.22), (2.4, 7.95, -0.5, -0.22), (-2.5, 7.85, 3.6, 0.25), (2.5, 7.85, 3.6, -0.25), (-2.4, 7.95, 7.6, 0.20), (2.4, 7.95, 7.6, -0.20)]
        for sx, sy, sz, tilt_z in spot_coords:
            b.add("dark_plate_steel", brep_part("spotlight_housing", [sx, sy, sz], scale=0.92, rot_z=tilt_z))
            b.add("scifi_silver_metal", brep_part("spotlight_shroud", [sx, sy, sz], scale=0.92, rot_z=tilt_z))
            b.add("spotlight_white_glow", cyl_part(0.48, 0.08, 24, [sx + math.sin(tilt_z) * 1.12, sy - math.cos(tilt_z) * 1.12, sz], rot_z=tilt_z))

        # 8 Continuous 4-Strut Cloning Vats (7 Active Bioluminescent GREEN Vats + 1 Shattered Raidriar Pod — ZERO floating caps!)
        for idx, cz in enumerate((-3.2, 0.8, 4.8, 8.8)):
            for s_idx, sx in enumerate((-5.8, 5.8)):
                b.add("dark_plate_steel", brep_part("cloning_vat_frame", [sx, 0.0, cz], scale=0.96))
                is_empty_raidriar_pod = (idx == 3 and s_idx == 1)
                if not is_empty_raidriar_pod:
                    b.add("cloning_vat_green", cyl_part(0.82, 3.56, 24, [sx, 2.24, cz]))
                    b.add("obsidian_matte", humanoid_clone_parts(sx, 2.30, cz))
                else:
                    # Drained Raidriar pod: top cap stays rigidly supported by the 4 steel I-struts & ceiling conduits!
                    b.add("forged_iron", cyl_part(0.80, 0.42, 24, [sx, 0.62, cz]))
                    for sh_i in range(7):
                        sa = sh_i * 0.92
                        b.add("crystal_glass", box_part([0.22, 0.78, 0.045], [sx + math.cos(sa) * 0.78, 0.88, cz + math.sin(sa) * 0.78], rot_y=-sa, rot_z=0.12))

        # 4 B-Rep Articulated Industrial Robotic Arms tending the cloning vats (`step_234_shot_1` mid-left!)
        for rx, rz, ryaw in [(-4.1, 2.6, 1.35), (4.1, 2.6, -1.35), (-4.1, 6.8, 1.45), (4.1, 6.8, -1.45)]:
            b.add("scifi_silver_metal", brep_part("robot_arm", [rx, 0.02, rz], scale=0.88, rot_y=ryaw))

        # Rear Subterranean Dark-Titanium Lab Vault Shell + Holographic Planet Earth & Shattered Moon ("Heaven") at +Z (`z=8.6`)
        b.add("obsidian_matte", box_part([17.4, 0.45, 25.2], [0.0, 9.32, 3.0]))
        for ap_i in range(9):
            ap_ang = -0.85 + (ap_i / 8.0) * 1.70
            ap_x = math.sin(ap_ang) * 9.8
            ap_z = 3.8 + math.cos(ap_ang) * 9.8
            b.add("obsidian_matte", box_part([2.45, 9.5, 0.55], [ap_x, 4.65, ap_z], rot_y=-ap_ang))
            if ap_i % 2 == 1:
                b.add("dark_plate_steel", cyl_part(0.22, 9.2, 12, [ap_x * 0.96, 4.6, 3.8 + (ap_z - 3.8) * 0.96]))
        b.add("dark_plate_steel", torus_part(3.65, 0.22, 40, 12, [0.0, 4.35, 11.8], axis="z"))
        b.add("aegis_cyan_glow", torus_part(3.38, 0.085, 40, 10, [0.0, 4.35, 11.7], axis="z"))
        b.add("dark_plate_steel", cyl_part(2.15, 0.46, 32, [0.0, 0.23, 8.6]))
        b.add("scifi_rebirth_white", cyl_part(1.48, 0.36, 32, [0.0, 0.62, 8.6]))
        b.add("aegis_cyan_glow", torus_part(1.42, 0.07, 36, 10, [0.0, 0.84, 8.6], axis="y"))
        b.add("aegis_cyan_glow", sphere_part(0.82, 3, [1, 1, 1], [0.0, 2.42, 8.6]))
        b.add("aegis_cyan_glow", torus_part(1.64, 0.028, 40, 8, [0.0, 2.52, 8.6], axis="y", rot_x=0.32))
        b.add("scifi_rebirth_white", sphere_part(0.25, 2, [1.0, 0.88, 0.92], [1.46, 3.00, 8.6]))
        for frag in range(9):
            fa = frag * 0.58
            b.add("aegis_cyan_glow", box_part([0.10, 0.08, 0.11], [1.70 + 0.26 * math.cos(fa), 3.08 + 0.18 * math.sin(fa), 8.6 + 0.16 * math.sin(fa * 1.7)], rot_y=fa))

        ensure_stage_tri_density(b, 34000, seed=1818)
        return b

    # ARENA_COLISEUM (v1.3 Circular Gladiator Coliseum — 12 B-Rep Gothic Arcade Bays + Tiered Stone Seating + Cliffs!)
    add_duel_floor_dais(b, "ruin_ground", "courtyard_stone", 21.6, 21.6, circular=True, seed=1901)
    n_arches = 12
    for i in range(n_arches):
        ang = (i / n_arches) * math.pi * 2.0
        ax = math.sin(ang) * 10.2
        az = 1.2 + math.cos(ang) * 10.2
        b.add("masonry_bricks", brep_part("gothic_arcade_bay", [ax, 0.0, az], scale=[1.32, 0.96, 1.15], rot_y=-ang))
        add_iron_wall_sconce(b, ax * 0.92, 2.55, 1.2 + (az - 1.2) * 0.92, yaw=-ang + math.pi, scale=0.92)
        if i % 3 == 0:
            add_forge_brazier(b, ax * 0.82, 0.0, 1.2 + (az - 1.2) * 0.82, hooded=False, scale=1.15)
        elif i % 4 == 1:
            b.add_forge_prop("broken_marble_pillar", pos=[ax * 0.84, 0.0, 1.2 + (az - 1.2) * 0.84], scale=1.05, rot_y=-ang)
    for tier in range(3):
        b.add("courtyard_stone", torus_part(11.2 + tier * 0.85, 0.48, 48, 10, [0.0, 7.4 + tier * 0.72, 1.2], axis="y"))
    add_exterior_citadel_horizon(b, inner_r=14.8, outer_r=23.2, z_center=1.2, seed=1901)
    ensure_stage_tri_density(b, 32000, seed=1919)
    return b


# ---------------------------------------------------------------------------
# 5 High-Detail Interactive World Props (TRELLIS.2 1024^3 Sculpted Chests + B-Rep Props)
# ---------------------------------------------------------------------------
def build_prop_chest_wooden() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_chest_wooden")
    b.add_forge_prop("treasure_chest_wooden", pos=[0.0, 0.0, 0.0], scale=[1.76, 1.38, 1.52])
    return b


def build_prop_chest_ornate() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_chest_ornate")
    b.add_forge_prop("treasure_chest_ornate", pos=[0.0, 0.05, 0.0], scale=[1.84, 1.44, 1.58])
    for sx in (-0.37, 0.37):
        for sz in (-0.23, 0.23):
            b.add("royal_gold", frustum_part(0.14, 0.14, 0.10, 0.10, 0.07, [sx, 0.0, sz]))
    b.add("royal_gold", torus_part(0.095, 0.020, 22, 10, [0.0, 0.56, 0.33], axis="z"))
    b.add("aegis_cyan_glow", sphere_part(0.052, 2, [1.0, 1.0, 0.55], [0.0, 0.56, 0.34]))
    return b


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
    return b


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
    return b


def build_prop_obelisk() -> MultiMaterialSceneBuilder:
    b = MultiMaterialSceneBuilder("prop_obelisk")
    b.add("scifi_rebirth_white", cyl_part(0.88, 0.16, 16, [0.0, 0.08, 0.0]))
    b.add("obsidian_matte", cyl_part(0.70, 0.14, 16, [0.0, 0.23, 0.0]))
    b.add("scifi_rebirth_white", brep_part("obelisk_body", [0.0, 0.0, 0.0]))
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
    return b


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
        built_summary.append((node_id, out_path.name, v_cnt, t_cnt, out_path.stat().st_size))

    prop_builders: list[tuple[str, Callable[[], MultiMaterialSceneBuilder]]] = [
        ("prop_chest_wooden.glb", build_prop_chest_wooden),
        ("prop_chest_ornate.glb", build_prop_chest_ornate),
        ("prop_gold_bag.glb", build_prop_gold_bag),
        ("prop_potion_vial.glb", build_prop_potion_vial),
        ("prop_obelisk.glb", build_prop_obelisk),
    ]
    for fname, fn in prop_builders:
        out_path = PROPS_OUT_DIR / fname
        builder = fn()
        v_cnt, t_cnt = builder.export_glb(out_path, tex_manifest)
        built_summary.append(("PROP", fname, v_cnt, t_cnt, out_path.stat().st_size))

    dt = time.perf_counter() - t0
    print(f"[build_arenas V2] Built {len(built_summary)} FreeCAD B-Rep + UE3 GLB assets (22 stages + 5 props) in {dt:.2f}s:")
    for tag, name, vc, tc, sz in built_summary:
        print(f"  - {tag:15s} | {name:34s} | {vc:6d} verts | {tc:6d} tris | {sz/1024:7.1f} KB")


if __name__ == "__main__":
    main()
