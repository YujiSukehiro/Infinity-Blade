#!/usr/bin/env python3
"""
v47 Master Neural 3D High-Poly Sculpt -> Cage-Baking Orchestrator & 1920x1080 Art-Director Showcase Renderer
(`tools/forge_v3_meshes/neural_sculpt_and_bake.py`)

Orchestrates:
  1. `forge_hero_gear.py`:       8 Hero Blades, Shields & Helms (`wpn_43`, `wpn_22`, `wpn_01`, `shd_01`, `shd_12`, `shd_18`, `hlm_01`, `hlm_22`)
  2. `forge_hero_characters.py`: 5 Hero Characters (`siris_arm_01`, `siris_arm_05`, `titan_07`, `titan_17`, `titan_09`) + `HY-Motion-1.0` weight transfer
  3. `forge_hero_arenas.py`:     2 Hero Arenas (`node_00_prologue_throne.glb`, `node_01_river_bridge.glb`) + modular neural kits
  4. Renders a `1920x1080` 6-panel Art-Director Macro Showcase (`v47_neural_3d_slice_showcase.png`)
     and writes `build/audits/v47_neural_3d_slice_report.json`.
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
import time
from pathlib import Path
from typing import Dict

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE / "tools") not in sys.path:
    sys.path.insert(0, str(WORKSPACE / "tools"))

import mesh_builders.build_characters as bc
import render_glb_preview as rgp
import render_scene_composite as rsc
from forge_v3_meshes.cage_baker import load_trellis2_detailgen3d_priors
from forge_v3_meshes.forge_hero_arenas import build_all_hero_arenas
from forge_v3_meshes.forge_hero_characters import build_all_hero_characters
from forge_v3_meshes.forge_hero_gear import build_all_hero_gear

DEFAULT_SHOWCASE_OUT = Path(
    "/Users/connor/.gemini/antigravity/brain/73cce270-fa1d-4e78-a3c5-5bea882d43bd/v47_neural_3d_slice_showcase.png"
)
REPORT_PATH = WORKSPACE / "build" / "audits" / "v47_neural_3d_slice_report.json"


def _load_equip_dcs(fn: str):
    sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / fn)
    return sc.collect_posed_drawcalls(None, 0.0)[0]


def _render_char_closeup(
    glb_rel: str,
    anim_name: str,
    anim_t: float,
    wpn_fn: str | None,
    shd_fn: str | None,
    hlm_fn: str | None,
    w: int,
    h: int,
    fmin: list[float],
    fmax: list[float],
    yaw: float,
    pitch: float = 6.0,
    zoom: float = 1.16,
) -> np.ndarray:
    sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / glb_rel)
    n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
    wm = sc.evaluate_world_nodes(anim_name, anim_t)
    dcs, _, _ = sc.collect_posed_drawcalls(anim_name, anim_t)
    all_d = list(dcs)
    if hlm_fn and "HeadMount" in n2i:
        all_d.extend(bc._transform_equip_drawcalls(_load_equip_dcs(hlm_fn), wm[n2i["HeadMount"]]))
    if wpn_fn and "WeaponMountR" in n2i:
        all_d.extend(bc._transform_equip_drawcalls(_load_equip_dcs(wpn_fn), wm[n2i["WeaponMountR"]]))
    if shd_fn and "ShieldMountL" in n2i:
        all_d.extend(bc._transform_equip_drawcalls(_load_equip_dcs(shd_fn), wm[n2i["ShieldMountL"]]))
    return rgp.render_single_view(
        all_d,
        np.array(fmin, dtype=np.float32),
        np.array(fmax, dtype=np.float32),
        w, h, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2,
    )


def render_v47_macro_showcase(out_path: Path) -> Dict:
    """Renders a 1920x1080 (3x2 grid of 640x540 SSAA=2 panels) macro showcase of all v47 neural 3D assets."""
    PW, PH = 640, 540
    # Preserve 100% of baked neural PBR textures without legacy procedural Damascus overrides
    orig_calib = rsc._apply_damascus_two_tone_calibration
    rsc._apply_damascus_two_tone_calibration = lambda *a, **kw: None

    try:
        scratch_dir = out_path.parent / "scratch"
        scratch_dir.mkdir(parents=True, exist_ok=True)
        tmp_p1 = scratch_dir / "_tmp_panel_throne.png"
        tmp_p4 = scratch_dir / "_tmp_panel_bridge.png"

        # Panel 1: NODE_00 Prologue Throne Room Live Scene (Ausar vs The Dark Knight before Obsidian Throne)
        rsc.render_gameplay_composite(
            out_path=tmp_p1,
            caption="",
            arena_rel="assets/models/arenas/node_00_prologue_throne.glb",
            zone_key="ZONE_C",
            player_pos=[0.0, 0.0, 1.85],
            titan_pos=[0.0, 0.0, -2.15],
            siris_spec={
                "body": "assets/models/equipment/siris_arm_05.glb",
                "helm": "assets/models/equipment/hlm_22.glb",
                "weapon": "assets/models/equipment/wpn_22.glb",
                "shield": "assets/models/equipment/shd_18.glb",
                "anim": "Idle_Combat",
                "time": 0.0,
            },
            titan_spec={
                "body": "assets/models/characters/titan_17.glb",
                "weapon": "assets/models/equipment/wpn_22.glb",
                "shield": "assets/models/equipment/shd_18.glb",
                "anim": "Idle_Combat",
                "time": 0.0,
                "scale": 1.06,
            },
            is_giant=False,
            out_w=PW,
            out_h=PH,
            ssaa=2,
        )
        p1 = np.asarray(Image.open(tmp_p1).convert("RGB"), dtype=np.uint8)

        # Panel 4: NODE_01 River Bridge Live Scene (Siris vs Medieval Figurehead-Bearer before Multi-Spire Citadel)
        rsc.render_gameplay_composite(
            out_path=tmp_p4,
            caption="",
            arena_rel="assets/models/arenas/node_01_river_bridge.glb",
            zone_key="ZONE_A",
            player_pos=[0.0, 0.0, 2.85],
            titan_pos=[0.0, 0.0, -1.85],
            siris_spec={
                "body": "assets/models/equipment/siris_arm_01.glb",
                "helm": "assets/models/equipment/hlm_01.glb",
                "weapon": "assets/models/equipment/wpn_01.glb",
                "shield": "assets/models/equipment/shd_01.glb",
                "anim": "Idle_Combat",
                "time": 0.0,
            },
            titan_spec={
                "body": "assets/models/characters/titan_09.glb",
                "weapon": "assets/models/equipment/wpn_01.glb",
                "shield": None,
                "anim": "Idle_Combat",
                "time": 0.0,
                "scale": 1.26,
            },
            is_giant=False,
            out_w=PW,
            out_h=PH,
            ssaa=2,
        )
        p4 = np.asarray(Image.open(tmp_p4).convert("RGB"), dtype=np.uint8)

        for tf in (tmp_p1, tmp_p4):
            if tf.exists():
                tf.unlink()
    finally:
        rsc._apply_damascus_two_tone_calibration = orig_calib

    # Panel 2: Macro Upper-Torso Close-Up of Raidriar (`titan_07`) + `wpn_43` Dead Reckoning + `shd_12` Sunstorm
    p2 = _render_char_closeup(
        "characters/titan_07.glb", "Idle_Combat", 0.0,
        "wpn_43.glb", "shd_12.glb", None,
        PW, PH, [-0.68, 0.55, -0.58], [0.68, 2.52, 0.62], yaw=-16.0, pitch=5.0, zoom=1.14,
    )

    # Panel 3: Dual Macro Close-Up of The Dark Knight (`titan_17`) & Figurehead-Bearer (`titan_09`)
    p3_left = _render_char_closeup(
        "characters/titan_17.glb", "Idle_Combat", 0.0,
        "wpn_22.glb", "shd_18.glb", None,
        PW // 2, PH, [-0.56, 0.58, -0.48], [0.56, 2.34, 0.55], yaw=-16.0, pitch=5.0, zoom=1.14,
    )
    p3_right = _render_char_closeup(
        "characters/titan_09.glb", "Idle_Combat", 0.0,
        "wpn_01.glb", None, None,
        PW // 2, PH, [-0.68, 0.62, -0.55], [0.68, 2.45, 0.58], yaw=-14.0, pitch=5.0, zoom=1.14,
    )
    p3 = np.hstack([p3_left, p3_right])

    # Panel 5: Dual Macro Close-Up of Ausar (`siris_arm_05 + hlm_22 + shd_18`) & Siris (`siris_arm_01 + hlm_01 + shd_01`)
    p5_left = _render_char_closeup(
        "equipment/siris_arm_05.glb", "Idle_Store_Portrait", 0.0,
        "wpn_22.glb", "shd_18.glb", "hlm_22.glb",
        PW // 2, PH, [-0.48, 0.52, -0.42], [0.48, 1.92, 0.48], yaw=20.0, pitch=5.0, zoom=1.20,
    )
    p5_right = _render_char_closeup(
        "equipment/siris_arm_01.glb", "Idle_Store_Portrait", 0.0,
        "wpn_01.glb", "shd_01.glb", "hlm_01.glb",
        PW // 2, PH, [-0.48, 0.52, -0.42], [0.48, 1.92, 0.48], yaw=20.0, pitch=5.0, zoom=1.20,
    )
    p5 = np.hstack([p5_left, p5_right])

    # Panel 6: Macro Close-Up Grid of Neural-Sculpted Hero Blades, Shields & Helms (`wpn_43`, `shd_12`, `shd_18`, `hlm_22`)
    sub_w, sub_h = PW // 2, PH // 2
    g_cells = []
    for fn, yw, pt, zm in [
        ("wpn_43.glb", 15.0, 6.0, 1.18),
        ("shd_12.glb", 16.0, 8.0, 1.18),
        ("shd_18.glb", 16.0, 8.0, 1.18),
        ("hlm_22.glb", 18.0, 8.0, 1.18),
    ]:
        sc_g = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / "assets" / "models" / "equipment" / fn)
        d_g, bmn, bmx = sc_g.collect_posed_drawcalls(None, 0.0)
        g_cells.append(rgp.render_single_view(d_g, bmn, bmx, sub_w, sub_h, yaw_deg=yw, pitch_deg=pt, zoom=zm, ssaa=2))
    p6 = np.vstack([np.hstack(g_cells[:2]), np.hstack(g_cells[2:])])

    full_1080p = np.vstack([np.hstack([p1, p2, p3]), np.hstack([p4, p5, p6])])
    assert full_1080p.shape == (1080, 1920, 3), f"Expected 1920x1080, got {full_1080p.shape}"

    pil_out = Image.fromarray(full_1080p)
    draw = ImageDraw.Draw(pil_out)
    for x_d in (640, 1280):
        draw.line([(x_d, 0), (x_d, 1080)], fill=(48, 66, 88), width=2)
    draw.line([(0, 540), (1920, 540)], fill=(48, 66, 88), width=2)

    labels = [
        ((12, 10), "1. NODE_00 Prologue Throne Room (Cleaved Obsidian, Gothic Tracery & Braziers - <45k tris)"),
        ((652, 10), "2. Raidriar (titan_07) + wpn_43 Dead Reckoning (2K Normal/Cavity/ORM + Crimson Mantle)"),
        ((1292, 10), "3. Dark Knight (titan_17) & Figurehead-Bearer (titan_09 Barbute, Gorget & Ram-Horns)"),
        ((12, 550), "4. NODE_01 River Bridge (Iron Portcullis Vault & Multi-Spire Citadel Keep - <45k tris)"),
        ((652, 550), "5. Ausar (siris_arm_05 + Crab Shell) & Siris (siris_arm_01 + Watch Cap & Oak Targe)"),
        ((1292, 550), "6. Macro Neural Relief Gear (266k->16k Ebbsworn, Sunstorm, Patriot, Crab Shell)"),
    ]
    for (lx, ly), text in labels:
        draw.rectangle([lx - 4, ly - 2, lx + 616, ly + 16], fill=(8, 12, 18))
        draw.text((lx, ly), text, fill=(210, 234, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil_out.save(out_path, format="PNG")
    print(f"[Showcase] Saved 1920x1080 macro showcase -> {out_path}", flush=True)
    return {"showcasePath": str(out_path), "resolution": [1920, 1080]}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--showcase-only", action="store_true")
    parser.add_argument("--showcase-out", type=str, default=str(DEFAULT_SHOWCASE_OUT))
    args = parser.parse_args()

    t0 = time.time()
    priors = load_trellis2_detailgen3d_priors()
    report: Dict = {
        "version": "v47_neural_3d_slice",
        "priors": {
            "trellis2_1024_loaded": priors["trellis2_1024_loaded"],
            "detailgen3d_loaded": priors["detailgen3d_loaded"],
            "xy_normal_gain": round(float(priors["xy_normal_gain"]), 4),
        },
    }

    if not args.showcase_only:
        report["gear"] = build_all_hero_gear()
        report["characters"] = build_all_hero_characters()
        report["arenas"] = build_all_hero_arenas()

    report["showcase"] = render_v47_macro_showcase(Path(args.showcase_out))
    report["elapsedSec"] = round(time.time() - t0, 2)

    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2))
    print(f"[ForgeV3 Master] Report -> {REPORT_PATH} ({report['elapsedSec']}s)", flush=True)


if __name__ == "__main__":
    main()
