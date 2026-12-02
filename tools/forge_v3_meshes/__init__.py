"""
Infinity Blade v47 — Track 2 Neural 3D High-Poly Sculpting & Cage Baking Forge (`tools/forge_v3_meshes`)

Modules:
  - `generate_concept_and_turnaround_plates.py`: `FLUX.2-klein-base-4B` / `FLUX.2-klein-4B` + `BiRefNet`
    16:9 Veo 3.1 Ingredient plates & orthographic RGBA studio turnaround plates.
  - `neural_sculpt_and_bake.py`: `TRELLIS.2-4B` / `DetailGen3D` + multi-view neural depth/normal
    high-poly sculpting (`150k-500k` tris) & Open3D Embree raycast cage baking (`1024`/`2048` Tangent
    Normal, Cavity AO, ORM, Albedo) for hero gear, characters (`SOMA-X` / `Make-It-Animatable` /
    `HY-Motion-1.0` calibrated rigs), and modular Gothic arenas.
"""
