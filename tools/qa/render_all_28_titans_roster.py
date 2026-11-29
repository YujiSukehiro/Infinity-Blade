#!/usr/bin/env python3
"""
Cycle 06 Full 28-Titan Equipped Roster Visual Auditor (`tools/qa/render_all_28_titans_roster.py`)

Renders a 7x4 (2688x1536, 384x384 per cell @ 2x2 SSAA) labeled 3D portrait contact sheet of ALL 28
Titans (`titan_01..28.glb`) in `Idle_Combat` wearing their canonical weapons, shields, and offhand
blades from `public/assets/data/enemies_catalog.json` (`TITANS_DB`).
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
    catalog_path = WORKSPACE / "public" / "assets" / "data" / "enemies_catalog.json"
    catalog = json.loads(catalog_path.read_text("utf-8"))
    titans = catalog.get("titans", [])
    assert len(titans) == 28, f"Expected 28 Titans, found {len(titans)}"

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

    cell_w, cell_h = 384, 384
    cols, rows = 7, 4
    cells: List[np.ndarray] = []
    labels: List[str] = []
    sublabels: List[str] = []

    for titan in titans:
        tid = titan["id"]
        tname = titan["name"]
        rig = titan["rigClass"]
        eq = titan.get("equipment", {}) or {}
        wpn_id = eq.get("weaponId")
        off_id = eq.get("offhandWeaponId")
        shd_id = eq.get("shieldId")

        glb_path = WORKSPACE / "public" / titan["modelPath"]
        sc = rgp.load_scene_from_path_or_bytes(glb_path)
        n2i = {nd.name: i for i, nd in enumerate(sc.gltf.nodes or []) if nd.name}

        anim_name = "Idle_Combat"
        t_sec = 0.25
        body_dcs, bmin, bmax = sc.collect_posed_drawcalls(anim_name, t_sec)
        wm = sc.evaluate_world_nodes(anim_name, t_sec)
        all_dcs = list(body_dcs)

        w_dcs = get_equip_dcs(wpn_id)
        if w_dcs is not None and "WeaponMountR" in n2i:
            all_dcs.extend(_transform_equip_dcs(w_dcs, wm[n2i["WeaponMountR"]]))

        o_dcs = get_equip_dcs(off_id)
        if o_dcs is not None and "OffhandMountL" in n2i:
            all_dcs.extend(_transform_equip_dcs(o_dcs, wm[n2i["OffhandMountL"]]))

        s_dcs = get_equip_dcs(shd_id)
        if s_dcs is not None and "ShieldMountL" in n2i:
            all_dcs.extend(_transform_equip_dcs(s_dcs, wm[n2i["ShieldMountL"]]))

        # Frame cleanly around the Titan's body height + weapon/shield reach so crown spires & feet fit!
        body_ys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        body_xs = np.concatenate([dc["v_world"][:, 0] for dc in body_dcs])
        body_zs = np.concatenate([dc["v_world"][:, 2] for dc in body_dcs])
        all_ys = np.concatenate([dc["v_world"][:, 1] for dc in all_dcs])
        y_min = min(-0.02, float(body_ys.min()))
        y_max = max(float(body_ys.max()) * 1.05, min(float(all_ys.max()), float(body_ys.max()) * 1.24))
        h_span = max(1.6, y_max - y_min)
        half_xz = max(0.46 * h_span, float(max(abs(body_xs.min()), abs(body_xs.max()))) * 1.28)

        fmin = np.array([-half_xz, y_min, float(body_zs.min()) - 0.25 * h_span], dtype=np.float32)
        fmax = np.array([half_xz, y_max, float(body_zs.max()) + 0.30 * h_span], dtype=np.float32)

        img = rgp.render_single_view(
            all_dcs,
            fmin,
            fmax,
            cell_w,
            cell_h,
            yaw_deg=14.0,
            pitch_deg=7.0,
            zoom=1.14,
            ssaa=2,
        )
        cells.append(img)
        boss_tag = " [BOSS]" if titan.get("isBoss") else (" [MINI]" if titan.get("isMiniBoss") else "")
        labels.append(f"{tid.replace('titan_', '#')}: {tname}{boss_tag}")
        gear_parts = [x for x in (wpn_id, off_id, shd_id if (shd_id and shd_id.startswith("shd_")) else None) if x]
        sublabels.append(f"{rig.replace('RIG_', '')} • {'+'.join(gear_parts) if gear_parts else 'unarmed'} • H={float(body_ys.max()):.2f}m")

    row_imgs = []
    for r in range(rows):
        row_imgs.append(np.concatenate(cells[r * cols:(r + 1) * cols], axis=1))
    grid = np.concatenate(row_imgs, axis=0)

    pil = Image.fromarray(grid)
    draw = ImageDraw.Draw(pil)
    for c in range(1, cols):
        draw.line([(c * cell_w, 0), (c * cell_w, rows * cell_h)], fill=(62, 88, 116), width=2)
    for r in range(1, rows):
        draw.line([(0, r * cell_h), (cols * cell_w, r * cell_h)], fill=(62, 88, 116), width=2)

    for idx, (lbl, sub) in enumerate(zip(labels, sublabels)):
        r, c = divmod(idx, cols)
        x0, y0 = c * cell_w + 8, r * cell_h + 6
        draw.rectangle([x0 - 4, y0 - 2, x0 + cell_w - 16, y0 + 28], fill=(8, 13, 20))
        is_boss = "[BOSS]" in lbl
        draw.text((x0, y0), lbl, fill=(255, 214, 102) if is_boss else (188, 234, 255))
        draw.text((x0, y0 + 13), sub, fill=(138, 168, 196))

    out_path = WORKSPACE / "build" / "previews" / "iter06_all_28_titans_roster.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pil.save(out_path, format="PNG")
    print(f"[render_all_28_titans_roster] Rendered 28/28 equipped Titans -> {out_path} in {time.perf_counter() - t0:.2f}s")


if __name__ == "__main__":
    main()
