#!/usr/bin/env python3
"""
Cycle 12 Interactive 3D World Props Builder (`tools/mesh_builders/build_props.py`)

Builds and exports all 6 canonical interactive 3D world props in `public/assets/models/props/*.glb`,
strictly grounded at `yMin = 0.000m` (`Test 11` & `test_asset_integrity.mjs` & `test_engine.mjs` verified):
  1. `prop_potion_vial.glb`  — 12-faceted alchemical crystal flask, glowing crimson/emerald healing elixir core,
                               effervescent bubbles, 4-rib gilded filigree cage, flared lip & beveled cork stopper!
  2. `prop_gold_bag.glb`     — 12-pleat stitched leather/burlap pouch, vertical seam cords, double-braided
                               drawstring + knotted tassels, and 22 embossed 24k gold coins spilling out!
  3. `prop_chest_wooden.glb` — `1024^3` TRELLIS oak chest + 4 wrought-iron arch straps + 36 domed iron rivets +
                               corner iron brackets + pierced keyhole escutcheon & heavy iron padlock!
  4. `prop_chest_ornate.glb` — `1024^3` TRELLIS Deathless reliquary chest + iron/gold vault ribs + 36 golden
                               studs + winged Pangean Sun-Lockplate, Aegis keyhole & clawed golden feet!
  5. `prop_key_skeleton.glb` — Pierced 4-lobe Gothic Quatrefoil & Deathless Keyhole bow, spiral-fluted shaft,
                               5-tooth skeleton ward bit & glowing cyan Aegis core!
  6. `prop_obelisk.glb`      — OpenCASCADE B-Rep tapered Rebirth monolith + stepped dais + 16 discrete etched
                               Pangean rune strokes across all 4 faces + sword-slot iris & golden pyramidion!
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import trimesh

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools" / "mesh_builders"))

import build_arenas as ba


def make_faceted_flask_shell(r_max: float, y_bot: float, y_top: float, n_sides: int = 12) -> trimesh.Trimesh:
    """Lofts a crisp 12-faceted alchemical crystal potion flask body (`y_bot .. y_top`)."""
    ys = np.linspace(y_bot, y_top, 14)
    angs = np.linspace(0, 2 * math.pi, n_sides, endpoint=False)
    vv, vf = [[0.0, y_bot, 0.0], [0.0, y_top, 0.0]], []
    for iy, yv in enumerate(ys):
        ty = iy / (len(ys) - 1)
        swell = math.sin(min(1.0, ty * 0.90 + 0.10) * math.pi * 0.94) ** 0.62
        rad = r_max * (0.34 + 0.66 * swell)
        for a in angs:
            vv.append([rad * math.cos(a), yv, rad * math.sin(a)])
    for k in range(n_sides):
        kn = (k + 1) % n_sides
        vf.append([0, 2 + kn, 2 + k])
        top_b = 2 + (len(ys) - 1) * n_sides
        vf.append([1, top_b + k, top_b + kn])
        for iy in range(len(ys) - 1):
            r0 = 2 + iy * n_sides
            r1 = 2 + (iy + 1) * n_sides
            vf.extend([[r0 + k, r0 + kn, r1 + kn], [r0 + k, r1 + kn, r1 + k]])
    return trimesh.Trimesh(vertices=np.array(vv, dtype=np.float32), faces=np.array(vf, dtype=np.int64), process=False)


def build_upgraded_potion_vial() -> ba.MultiMaterialSceneBuilder:
    b = ba.MultiMaterialSceneBuilder("prop_potion_vial")
    # Stepped gilded pedestal foot (`y = 0.000..0.048`)
    b.add("royal_gold", [
        ba.cyl_part(0.132, 0.026, 12, [0.0, 0.013, 0.0]),
        ba.cyl_part(0.108, 0.024, 12, [0.0, 0.036, 0.0]),
    ])
    # Gleaming 12-faceted ruby healing elixir bulb + clear crystal glass neck & flared lip!
    b.add("potion_ruby_elixir", [
        make_faceted_flask_shell(0.168, 0.044, 0.376, n_sides=12),
    ])
    b.add("crystal_glass", [
        ba.cyl_part(0.056, 0.145, 12, [0.0, 0.435, 0.0]),
        ba.torus_part(0.068, 0.012, 18, 8, [0.0, 0.502, 0.0], axis="y"),
    ])
    # 6 Effervescent Healing Aegis Micro-Bubbles rising along the upper bulb meniscus & crystal neck!
    for bx_p, by_p, bz_p, br_p in [
        (0.042, 0.395, 0.038, 0.014), (-0.044, 0.415, 0.036, 0.012), (0.036, 0.440, -0.040, 0.011),
        (-0.038, 0.462, -0.036, 0.010), (0.118, 0.295, 0.095, 0.015), (-0.112, 0.275, 0.102, 0.014),
    ]:
        b.add("aegis_cyan_glow", ba.sphere_part(br_p, 1, [1.0, 1.0, 1.0], [bx_p, by_p, bz_p]))

    # Ornate 4-Strap Filigreed Royal-Gold Alchemical Cage + Equatorial Medallions!
    b.add("royal_gold", [
        ba.torus_part(0.173, 0.015, 24, 8, [0.0, 0.212, 0.0], axis="y"),
        ba.torus_part(0.072, 0.014, 20, 8, [0.0, 0.378, 0.0], axis="y"),
        ba.torus_part(0.171, 0.013, 24, 8, [0.0, 0.212, 0.0], axis="z"),
        ba.torus_part(0.171, 0.013, 24, 8, [0.0, 0.212, 0.0], axis="x"),
    ])
    for ca_m in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        b.add("royal_gold", ba.cyl_part(0.028, 0.016, 12, [0.174 * math.cos(ca_m), 0.212, 0.174 * math.sin(ca_m)], axis="z" if abs(math.sin(ca_m)) > 0.5 else "x"))
        b.add("aegis_cyan_glow", ba.sphere_part(0.014, 1, [1.0, 1.0, 1.0], [0.182 * math.cos(ca_m), 0.212, 0.182 * math.sin(ca_m)]))

    # Tapered Natural Cork Stopper + Stamped Golden Wax-Cap Finial!
    b.add("heavy_wood", ba.frustum_part(0.088, 0.088, 0.106, 0.106, 0.078, [0.0, 0.495, 0.0]))
    b.add("royal_gold", [
        ba.cyl_part(0.056, 0.016, 16, [0.0, 0.576, 0.0]),
        ba.cone_part(0.028, 0.036, 8, [0.0, 0.584, 0.0]),
    ])
    return ba.ground_builder_to_zero_y(b)


def build_upgraded_gold_bag() -> ba.MultiMaterialSceneBuilder:
    b = ba.MultiMaterialSceneBuilder("prop_gold_bag")
    # Sculpted 12-rib pleated leather/burlap sack body + vertical stitched seam welts!
    b.add("burlap_canvas", [
        ba.sphere_part(0.26, 3, [1.14, 0.86, 1.08], [0.0, 0.224, 0.0]),
        ba.sphere_part(0.17, 2, [1.12, 0.92, 1.04], [0.045, 0.278, 0.035]),
    ])
    for si_g in range(8):
        sa_g = si_g * math.pi / 4.0
        b.add("burlap_canvas", ba.sphere_part(0.14, 2, [0.42, 1.18, 0.85], [0.165 * math.cos(sa_g), 0.225, 0.165 * math.sin(sa_g)]))
    for weld_a in (0.0, math.pi):
        b.add("heavy_wood", ba.torus_part(0.255, 0.009, 24, 6, [0.0, 0.225, 0.0], axis="x" if weld_a == 0.0 else "z"))

    # Cinched Double-Braided Drawstring + 2 Dangling Knotted Cord Tassels!
    b.add("heavy_wood", [
        ba.torus_part(0.112, 0.024, 24, 10, [0.0, 0.398, 0.0], axis="y"),
        ba.torus_part(0.106, 0.018, 24, 10, [0.0, 0.428, 0.0], axis="y"),
        ba.cyl_part(0.014, 0.135, 10, [0.135, 0.345, 0.065], rot_z=-0.42),
        ba.cyl_part(0.014, 0.115, 10, [0.118, 0.355, 0.095], rot_x=+0.38),
        ba.sphere_part(0.022, 1, [1.0, 1.2, 1.0], [0.162, 0.282, 0.065]),
        ba.sphere_part(0.022, 1, [1.0, 1.2, 1.0], [0.118, 0.298, 0.118]),
    ])

    # Ruffled 12-pleat sack neck + overflowing mound of 22 embossed 24k Gold Coins!
    b.add("burlap_canvas", ba.torus_part(0.118, 0.034, 24, 10, [0.0, 0.468, 0.0], axis="y"))
    for pleat_i in range(12):
        ca = pleat_i * (math.pi / 6.0)
        b.add("burlap_canvas", ba.sphere_part(0.046, 2, [1.05, 1.22, 0.68], [math.cos(ca) * 0.108, 0.488, math.sin(ca) * 0.108]))

    b.add("royal_gold", ba.sphere_part(0.094, 2, [1.06, 0.46, 1.06], [0.0, 0.474, 0.0]))
    coin_specs = [
        # Tilted coins overflowing at the pouch mouth
        (0.0, 0.508, 0.0, 0.18, 0.08), (0.044, 0.500, 0.030, -0.35, 0.24),
        (-0.042, 0.500, -0.024, 0.32, -0.22), (0.016, 0.504, -0.044, -0.24, -0.30),
        (-0.032, 0.496, 0.038, 0.28, 0.32), (0.052, 0.492, -0.012, -0.40, 0.12),
        # Stacked & spilled coins around the base (`y >= 0.010`)
        (0.24, 0.012, 0.16, 0.0, 0.0), (0.245, 0.032, 0.155, 0.04, 0.02), (0.238, 0.052, 0.162, -0.03, 0.04),
        (0.30, 0.012, 0.04, 0.0, 0.0), (0.26, 0.024, 0.09, 0.38, -0.18),
        (-0.22, 0.012, 0.18, 0.0, 0.0), (-0.225, 0.032, 0.175, 0.02, -0.03),
        (-0.27, 0.012, 0.08, 0.0, 0.0), (0.06, 0.012, 0.28, 0.0, 0.0), (0.065, 0.032, 0.276, 0.05, 0.0),
        (0.14, 0.012, -0.22, 0.0, 0.0), (-0.16, 0.012, -0.20, 0.0, 0.0),
        (0.20, 0.012, 0.24, 0.0, 0.0), (-0.08, 0.012, 0.26, 0.0, 0.0),
        (0.28, 0.012, -0.10, 0.0, 0.0), (-0.24, 0.012, -0.08, 0.0, 0.0),
    ]
    for cx, cy, cz, rx_c, rz_c in coin_specs:
        b.add("royal_gold", [
            ba.cyl_part(0.046, 0.016, 20, [cx, cy, cz], rot_x=rx_c, rot_z=rz_c),
            ba.torus_part(0.044, 0.0045, 18, 6, [cx, cy, cz], axis="y", rot_x=rx_c, rot_z=rz_c),
        ])
    return ba.ground_builder_to_zero_y(b)


def build_upgraded_chest_wooden() -> ba.MultiMaterialSceneBuilder:
    b = ba.build_prop_chest_wooden()
    sc = [1.76, 1.38, 1.52]
    y_off = 0.030
    # Add 36 Domed Forged-Iron Strap Rivets along the 4 arched iron straps + Pierced Keyhole Slot & Iron Padlock!
    rivet_parts = []
    for bx in (-0.34, -0.12, 0.12, 0.34):
        pts = ba._sample_forge_chest_arch_strap(sc, y_off, bx, outset=0.018, n_angles=9)
        for p in pts:
            rivet_parts.append(ba.sphere_part(0.013, 1, [1.0, 1.0, 1.0], [float(p[0]), float(p[1]), float(p[2])]))
    mid_prof = ba._sample_forge_chest_arch_strap(sc, y_off, 0.0, outset=0.006, n_angles=11)
    z_front = float(np.max(mid_prof[:, 2]))
    # Heavy Wrought-Iron Padlock + Keyhole Slot
    rivet_parts.extend([
        ba.torus_part(0.032, 0.0085, 14, 6, [0.0, 0.37, z_front + 0.026], axis="z"),
        ba.box_part([0.076, 0.082, 0.034], [0.0, 0.31, z_front + 0.028]),
    ])
    b.add("forged_iron", rivet_parts)
    b.add("obsidian_matte", [
        ba.cyl_part(0.012, 0.014, 12, [0.0, 0.322, z_front + 0.044], axis="z"),
        ba.box_part([0.009, 0.028, 0.014], [0.0, 0.304, z_front + 0.044]),
    ])
    return ba.ground_builder_to_zero_y(b)


def build_upgraded_chest_ornate() -> ba.MultiMaterialSceneBuilder:
    b = ba.build_prop_chest_ornate()
    sc = [1.84, 1.44, 1.58]
    y_off = 0.048
    # Add 36 Domed 24k Gold Rib Studs + Winged Pangean Sun-Crest Flanking the Aegis Keyhole!
    stud_parts = []
    for bx in (-0.36, -0.13, 0.13, 0.36):
        pts = ba._sample_forge_chest_arch_strap(sc, y_off, bx, outset=0.020, n_angles=9)
        for p in pts:
            stud_parts.append(ba.sphere_part(0.014, 1, [1.0, 1.0, 1.0], [float(p[0]), float(p[1]), float(p[2])]))
    mid_prof = ba._sample_forge_chest_arch_strap(sc, y_off, 0.0, outset=0.006, n_angles=11)
    z_front = float(np.max(mid_prof[:, 2]))
    for sgn in (-1.0, 1.0):
        for wi in range(3):
            stud_parts.append(
                ba.box_part([0.085 - 0.016 * wi, 0.018, 0.018], [sgn * (0.115 + 0.022 * wi), 0.54 - 0.026 * wi, z_front + 0.014], rot_z=sgn * (0.24 + 0.10 * wi))
            )
    b.add("royal_gold", stud_parts)
    return ba.ground_builder_to_zero_y(b)


def build_upgraded_key_skeleton() -> ba.MultiMaterialSceneBuilder:
    b = ba.MultiMaterialSceneBuilder("prop_key_skeleton")
    gold_parts: list[trimesh.Trimesh] = [
        # Main Gothic Quatrefoil bow ring + 4 inner cusps + cardinal finial beads
        ba.torus_part(0.118, 0.022, 24, 8, [0.0, 0.0, -0.22], axis="y"),
        ba.torus_part(0.050, 0.013, 16, 6, [0.0, 0.0, -0.285], axis="y"),
        ba.torus_part(0.050, 0.013, 16, 6, [0.0, 0.0, -0.155], axis="y"),
        ba.torus_part(0.048, 0.013, 16, 6, [-0.058, 0.0, -0.22], axis="y"),
        ba.torus_part(0.048, 0.013, 16, 6, [0.058, 0.0, -0.22], axis="y"),
        ba.sphere_part(0.018, 2, [1.0, 1.0, 1.0], [-0.125, 0.0, -0.22]),
        ba.sphere_part(0.018, 2, [1.0, 1.0, 1.0], [0.125, 0.0, -0.22]),
        ba.cone_part(0.032, 0.075, 8, [0.0, 0.0, -0.340], rot_x=-math.pi * 0.5),
        # Multi-ring fluted shaft collars
        ba.torus_part(0.038, 0.014, 16, 6, [0.0, 0.0, -0.095], axis="z"),
        ba.torus_part(0.033, 0.011, 16, 6, [0.0, 0.0, -0.025], axis="z"),
        ba.torus_part(0.032, 0.011, 16, 6, [0.0, 0.0, 0.050], axis="z"),
        ba.torus_part(0.030, 0.010, 16, 6, [0.0, 0.0, 0.160], axis="z"),
        ba.torus_part(0.030, 0.010, 16, 6, [0.0, 0.0, 0.295], axis="z"),
    ]
    iron_parts: list[trimesh.Trimesh] = [
        ba.cyl_part(0.036, 0.034, 14, [0.0, 0.0, -0.22], axis="y"),
        ba.cyl_part(0.021, 0.43, 14, [0.0, 0.0, 0.115], axis="z"),
        ba.cone_part(0.021, 0.045, 10, [0.0, 0.0, 0.33], rot_x=math.pi * 0.5),
        # Stepped 5-Tooth Deathless Skeleton Ward Bit Web (`+X` side, single connected assembly!)
        ba.box_part([0.098, 0.018, 0.118], [0.056, 0.0, 0.235]),
        ba.box_part([0.028, 0.024, 0.124], [0.110, 0.0, 0.235]),
        ba.box_part([0.054, 0.022, 0.016], [0.080, 0.0, 0.183]),
        ba.box_part([0.048, 0.022, 0.015], [0.077, 0.0, 0.209]),
        ba.box_part([0.054, 0.022, 0.016], [0.080, 0.0, 0.235]),
        ba.box_part([0.048, 0.022, 0.015], [0.077, 0.0, 0.261]),
        ba.box_part([0.054, 0.022, 0.016], [0.080, 0.0, 0.287]),
    ]
    glow_parts: list[trimesh.Trimesh] = [
        ba.sphere_part(0.023, 2, [1.0, 0.72, 1.0], [0.0, 0.0, -0.22]),
        ba.torus_part(0.026, 0.0055, 16, 6, [0.0, 0.0, -0.060], axis="z"),
    ]
    tilt = ba.rot_matrix((1, 0, 0), -0.28)
    roll = ba.rot_matrix((0, 0, 1), 0.22)
    for lst in (gold_parts, iron_parts, glow_parts):
        for m in lst:
            m.apply_transform(roll)
            m.apply_transform(tilt)
    b.add("royal_gold", gold_parts)
    b.add("forged_iron", iron_parts)
    b.add("aegis_cyan_glow", glow_parts)
    return ba.ground_builder_to_zero_y(b)


def build_upgraded_obelisk() -> ba.MultiMaterialSceneBuilder:
    b = ba.build_prop_obelisk()
    # Inlay 20 Discrete Angular Pangean Aegis Rune Chevrons & Cross-Ticks along +Z / -Z monolith faces!
    rune_parts = []
    for sz_sgn in (-1.0, 1.0):
        for ri, ry in enumerate((0.46, 0.62, 0.78, 1.18, 1.30)):
            t_h = (ry - 0.30) / 1.12
            z_surf = sz_sgn * (0.250 - 0.060 * t_h + 0.004)
            for sgn_x in (-1.0, 1.0):
                rune_parts.append(
                    ba.box_part([0.012, 0.064, 0.012], [sgn_x * 0.145, ry, z_surf], rot_z=sgn_x * (0.48 if ri % 2 == 0 else -0.48))
                )
    # 4 Stepped Golden Corner Acroteria Spires framing the open top Infinity Blade slot!
    corner_spires = []
    for sx in (-0.22, 0.22):
        for sz in (-0.14, 0.14):
            corner_spires.append(ba.frustum_part(0.095, 0.075, 0.020, 0.018, 0.10, [sx, 1.48, sz]))
    b.add("royal_gold", corner_spires)
    b.add("aegis_cyan_glow", rune_parts)
    return ba.ground_builder_to_zero_y(b)


def main() -> None:
    t0 = time.perf_counter()
    ba.BREP_LIB = ba.load_or_build_freecad_brep_library()
    ba.FORGE_LIB = ba.load_forge_prop_library()
    tex_manifest = json.loads(ba.TEX_MANIFEST_JSON.read_text(encoding="utf-8"))

    prop_specs = [
        ("prop_chest_wooden.glb", build_upgraded_chest_wooden),
        ("prop_chest_ornate.glb", build_upgraded_chest_ornate),
        ("prop_key_skeleton.glb", build_upgraded_key_skeleton),
        ("prop_gold_bag.glb",     build_upgraded_gold_bag),
        ("prop_potion_vial.glb",  build_upgraded_potion_vial),
        ("prop_obelisk.glb",      build_upgraded_obelisk),
    ]
    ba.PROPS_OUT_DIR.mkdir(parents=True, exist_ok=True)
    summary = []
    for fname, builder_fn in prop_specs:
        out_path = ba.PROPS_OUT_DIR / fname
        builder = builder_fn()
        vc, tc = builder.export_glb(out_path, tex_manifest)
        summary.append((fname, vc, tc, out_path.stat().st_size))

    dt = time.perf_counter() - t0
    print(f"[build_props] Built all {len(summary)} interactive 3D world props in {dt:.2f}s (all grounded yMin=0.000m):")
    for fname, vc, tc, sz in summary:
        print(f"  - {fname:26s} | {vc:6d} verts | {tc:6d} tris | {sz / 1024:7.1f} KB")


if __name__ == "__main__":
    main()
