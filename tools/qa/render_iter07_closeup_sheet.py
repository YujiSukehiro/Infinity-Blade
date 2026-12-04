#!/usr/bin/env python3
"""
Cycle 07 Close-Up Lore & Headgear Verification Sheet (`tools/qa/render_iter07_closeup_sheet.py`)

Renders a 4x2 (2048x1024, 512x512 per cell @ 2x2 SSAA) high-resolution close-up sheet inspecting:
  1. #09 Figurehead-Bearer [MINI] — Upper-Body Minotaur Greathelm Close-Up (0 sci-fi glow!)
  2. #09 Figurehead-Bearer [MINI] — Full Equipped Drawbridge Stance (Medieval War-Greaves & Pauldrons)
  3. #03 Cavalier — Gilded Plumed Morion / Bascinet Visor Helm Close-Up
  4. #01 Shingle-Picker — Weathered Steel Kettle-Barbute Helm Close-Up
  5. #05 Lantern-Jack — Flat-Topped Crusader Greathelm w/ Gilded Cross Close-Up
  6. #06 Pressed Hand — Blackened Houndskull Visor & Dark Leather Hood Cowl Close-Up
  7. #26 Lamp-Engine — Wrought-Iron Riveted Furnace-Grate Helm & War-Sabatons
  8. #27 Buoy-Walker — Antique Electrum-Bronze Rune-Grate Helm & War-Sabatons
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rgp  # noqa: E402


WEAPON_ID_FALLBACKS = {
    "prop_skeleton_pillar": "wpn_giant_pillar",
    "prop_stone_pillar": "wpn_giant_pillar",
    "prop_tree_trunk": "wpn_giant_club",
}


def _transform_equip_dcs(dcs: List[Dict], world_mat: np.ndarray) -> List[Dict]:
    out = []
    rot_m = world_mat[:3, :3].astype(np.float32)
    inv_t = np.linalg.inv(rot_m).T
    for dc in dcs:
        vw = dc["v_world"]
        pos_h = np.concatenate([vw, np.ones((vw.shape[0], 1), dtype=np.float32)], axis=-1)
        new_vw = (pos_h @ world_mat.T)[:, :3]
        new_nw = dc["n_world"] @ inv_t.T
        new_nw /= np.linalg.norm(new_nw, axis=-1, keepdims=True) + 1e-8
        txyz = dc["t_world"][:, :3] @ rot_m.T
        txyz /= np.linalg.norm(txyz, axis=-1, keepdims=True) + 1e-8
        new_tw = np.concatenate([txyz, dc["t_world"][:, 3:4]], axis=-1)
        dc_copy = dict(dc)
        dc_copy["v_world"] = np.ascontiguousarray(new_vw, dtype=np.float32)
        dc_copy["n_world"] = np.ascontiguousarray(new_nw, dtype=np.float32)
        dc_copy["t_world"] = np.ascontiguousarray(new_tw, dtype=np.float32)
        out.append(dc_copy)
    return out


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads((WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json").read_text("utf-8"))
    by_id = {t["id"]: t for t in catalog.get("titans", [])}
    equip_cache: Dict[str, List[Dict]] = {}

    def get_equip_dcs(item_id: Optional[str]) -> Optional[List[Dict]]:
        if not item_id:
            return None
        mapped_id = WEAPON_ID_FALLBACKS.get(item_id, item_id)
        if not (mapped_id.startswith("wpn_") or mapped_id.startswith("shd_") or mapped_id.startswith("hlm_")):
            return None
        if mapped_id not in equip_cache:
            glb_p = WORKSPACE / "public" / "assets" / "models" / "equipment" / f"{mapped_id}.glb"
            if not glb_p.exists():
                return None
            sc = rgp.load_scene_from_path_or_bytes(glb_p)
            dcs, _, _ = sc.collect_posed_drawcalls(None, 0.0)
            equip_cache[mapped_id] = dcs
        return equip_cache[mapped_id]

    specs = [
        ("titan_09", True,  16.0, 6.0, 1.22, "1. #09 Figurehead-Bearer [MINI] — Minotaur Greathelm Close-Up"),
        ("titan_09", False, 16.0, 7.0, 1.14, "2. #09 Figurehead-Bearer [MINI] — Full Medieval Drawbridge Boss"),
        ("titan_03", True,  20.0, 6.0, 1.24, "3. #03 Cavalier — Gilded Plumed Morion / Bascinet Helm"),
        ("titan_01", True,  16.0, 6.0, 1.24, "4. #01 Shingle-Picker — Steel Kettle-Barbute Visor Helm"),
        ("titan_05", True,  14.0, 6.0, 1.24, "5. #05 Lantern-Jack — Crusader Greathelm w/ Brass Cross"),
        ("titan_06", True,  18.0, 6.0, 1.24, "6. #06 Pressed Hand — Blackened Houndskull & Leather Cowl"),
        ("titan_26", False, 16.0, 7.0, 1.14, "7. #26 Lamp-Engine — Wrought-Iron Furnace-Grate & Sabatons"),
        ("titan_27", False, 16.0, 7.0, 1.14, "8. #27 Buoy-Walker — Electrum Rune-Grate & Sabatons"),
    ]

    cells = []
    for tid, bust_only, yaw, pitch, zoom, _ in specs:
        titan = by_id[tid]
        eq = titan.get("equipment", {}) or {}
        sc = rgp.load_scene_from_path_or_bytes(WORKSPACE / "public" / titan["modelPath"])
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}
        body_dcs, _, _ = sc.collect_posed_drawcalls("Idle_Combat", 0.25)
        wm = sc.evaluate_world_nodes("Idle_Combat", 0.25)
        all_dcs = list(body_dcs)
        for key, sock in (("weaponId", "WeaponMountR"), ("offhandWeaponId", "OffhandMountL"), ("shieldId", "ShieldMountL")):
            edcs = get_equip_dcs(eq.get(key))
            if edcs is not None and sock in n2i:
                all_dcs.extend(_transform_equip_dcs(edcs, wm[n2i[sock]]))

        bys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        bxs = np.concatenate([dc["v_world"][:, 0] for dc in body_dcs])
        bzs = np.concatenate([dc["v_world"][:, 2] for dc in body_dcs])
        ymx = float(bys.max())
        if bust_only:
            y0 = ymx * 0.50
            y1 = ymx * 1.05
            h_sp = y1 - y0
            rxz = max(0.38 * h_sp, float(max(abs(bxs.min()), abs(bxs.max()))) * 0.78)
            fmin = np.array([-rxz, y0, float(bzs.min()) * 0.75], dtype=np.float32)
            fmax = np.array([rxz, y1, float(bzs.max()) * 0.90], dtype=np.float32)
        else:
            y0 = min(-0.02, float(bys.min()))
            y1 = ymx * 1.06
            h_sp = max(1.6, y1 - y0)
            rxz = max(0.46 * h_sp, float(max(abs(bxs.min()), abs(bxs.max()))) * 1.22)
            fmin = np.array([-rxz, y0, float(bzs.min()) - 0.22 * h_sp], dtype=np.float32)
            fmax = np.array([rxz, y1, float(bzs.max()) + 0.26 * h_sp], dtype=np.float32)

        cells.append(rgp.render_single_view(all_dcs, fmin, fmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zoom, ssaa=2))

    grid = np.concatenate([
        np.concatenate(cells[0:4], axis=1),
        np.concatenate(cells[4:8], axis=1),
    ], axis=0)
    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, 4):
        draw.line([(c * 512, 0), (c * 512, 1024)], fill=(62, 88, 116), width=2)
    draw.line([(0, 512), (2048, 512)], fill=(62, 88, 116), width=2)

    for idx, (_, _, _, _, _, lbl) in enumerate(specs):
        r, c = divmod(idx, 4)
        x0, y0 = c * 512 + 10, r * 512 + 8
        draw.rectangle([x0 - 4, y0 - 2, x0 + 488, y0 + 18], fill=(8, 13, 20))
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if "#09" in lbl else (188, 234, 255))

    out_path = WORKSPACE / "build" / "previews" / "iter07_horned_guardian_knights_golems_sheet.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_path, format="PNG")
    print(f"[render_iter07_closeup_sheet] Saved {out_path} in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
