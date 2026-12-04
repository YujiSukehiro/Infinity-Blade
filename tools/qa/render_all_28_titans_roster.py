#!/usr/bin/env python3
"""
Cycle 26 Remastered Full 28-Titan Equipped Roster Visual Auditor (`tools/qa/render_all_28_titans_roster.py`)

Renders a 7x4 (2688x1536, 384x384 per cell @ 2x2 SSAA) labeled 3D portrait contact sheet of ALL 28
Titans (`titan_01..28.glb`) in `Idle_Combat` wearing their canonical weapons, shields, and offhand
twin blades from `public/assets/data/enemies_catalog.json` (`TITANS_DB`), showcasing Cycle 08-25
upgrades (3-octave hammered patina, medieval sabatons, QIP shackles, twin daggers, Bellman chassis),
and writes `build/audits/iter_26_all_28_titans_roster_report.json`.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rgp  # noqa: E402

OUT_SHEET = WORKSPACE / "build" / "previews" / "iter06_all_28_titans_roster.png"
OUT_REPORT = WORKSPACE / "build" / "audits" / "iter_26_all_28_titans_roster_report.json"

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
    assert len(titans) == 28, f"Expected 28 Wreckers, found {len(titans)}"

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
    roster_records: List[Dict[str, Any]] = []
    failures: List[str] = []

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
        tex_count = len(sc.gltf.textures or [])
        if tex_count < 3:
            failures.append(f"{tid}: expected >=3 PBR textures (albedo+ORM+normal), found {tex_count}")

        anim_name = "Idle_Combat"
        t_sec = 0.25
        body_dcs, bmin, bmax = sc.collect_posed_drawcalls(anim_name, t_sec)
        wm = sc.evaluate_world_nodes(anim_name, t_sec)
        all_dcs = list(body_dcs)
        body_tris = int(sum(len(dc["faces"]) for dc in body_dcs))
        wpn_tris = 0
        off_tris = 0
        shd_tris = 0

        w_dcs = get_equip_dcs(wpn_id)
        if wpn_id:
            if w_dcs is None or "WeaponMountR" not in n2i:
                failures.append(f"{tid}: missing WeaponMountR or weapon GLB for {wpn_id}")
            else:
                tr_w = _transform_equip_dcs(w_dcs, wm[n2i["WeaponMountR"]])
                wpn_tris = int(sum(len(dc["faces"]) for dc in tr_w))
                all_dcs.extend(tr_w)

        o_dcs = get_equip_dcs(off_id)
        if off_id:
            if o_dcs is None or "OffhandMountL" not in n2i:
                failures.append(f"{tid}: missing OffhandMountL or offhand GLB for {off_id}")
            else:
                tr_o = _transform_equip_dcs(o_dcs, wm[n2i["OffhandMountL"]])
                off_tris = int(sum(len(dc["faces"]) for dc in tr_o))
                all_dcs.extend(tr_o)

        s_dcs = get_equip_dcs(shd_id)
        if shd_id and shd_id.startswith("shd_"):
            if s_dcs is None or "ShieldMountL" not in n2i:
                failures.append(f"{tid}: missing ShieldMountL or shield GLB for {shd_id}")
            else:
                tr_s = _transform_equip_dcs(s_dcs, wm[n2i["ShieldMountL"]])
                shd_tris = int(sum(len(dc["faces"]) for dc in tr_s))
                all_dcs.extend(tr_s)

        # Frame tightly around full equipped Wrecker + weapon/shield reach with top banner headroom so
        # hammered patina, sabatons, QIP shackles, twin daggers & Bellman chassis read crisply!
        body_ys = np.concatenate([dc["v_world"][:, 1] for dc in body_dcs])
        all_xs = np.concatenate([dc["v_world"][:, 0] for dc in all_dcs])
        all_ys = np.concatenate([dc["v_world"][:, 1] for dc in all_dcs])
        all_zs = np.concatenate([dc["v_world"][:, 2] for dc in all_dcs])

        foot_bone_ys = [
            float(wm[n2i[bn]][1, 3])
            for bn in ("foot_l", "foot_r", "ball_l", "ball_r")
            if bn in n2i
        ]
        min_foot_y = min(foot_bone_ys) if foot_bone_ys else float(body_ys.min())
        if min_foot_y < -0.025:
            failures.append(f"{tid}: subterranean foot joint yMin={min_foot_y:.4f}m < -0.025m")

        y_min = min(-0.02, float(all_ys.min()) - 0.03)
        raw_y_max = max(float(body_ys.max()) * 1.03, float(all_ys.max()))
        raw_span = max(1.55, raw_y_max - y_min)
        # Reserve ~11% headroom at top for the 30px label plaque while filling ~78% of cell height
        y_max = raw_y_max + 0.13 * raw_span
        h_span = y_max - y_min

        x_center = 0.5 * float(all_xs.min() + all_xs.max())
        z_center = 0.5 * float(all_zs.min() + all_zs.max())
        equip_half_x = 0.5 * float(all_xs.max() - all_xs.min()) * 1.08
        equip_half_z = 0.5 * float(all_zs.max() - all_zs.min()) * 1.12
        half_xz = max(0.36 * h_span, equip_half_x, equip_half_z)

        fmin = np.array([x_center - half_xz, y_min, z_center - half_xz], dtype=np.float32)
        fmax = np.array([x_center + half_xz, y_max, z_center + half_xz], dtype=np.float32)

        img = rgp.render_single_view(
            all_dcs,
            fmin,
            fmax,
            cell_w,
            cell_h,
            yaw_deg=15.0,
            pitch_deg=7.5,
            zoom=1.28,
            ssaa=2,
        )
        cells.append(img)
        boss_tag = " [BOSS]" if titan.get("isBoss") else (" [MINI]" if titan.get("isMiniBoss") else "")
        labels.append(f"{tid.replace('titan_', '#')}: {tname}{boss_tag}")
        gear_parts = [x for x in (wpn_id, off_id, shd_id if (shd_id and shd_id.startswith("shd_")) else None) if x]
        sublabels.append(f"{rig.replace('RIG_', '')} | {'+'.join(gear_parts) if gear_parts else 'unarmed'} | H={float(body_ys.max()):.2f}m")

        roster_records.append({
            "id": tid,
            "name": tname,
            "rigClass": rig,
            "isBoss": bool(titan.get("isBoss")),
            "isMiniBoss": bool(titan.get("isMiniBoss")),
            "weaponId": wpn_id,
            "offhandWeaponId": off_id,
            "shieldId": shd_id if (shd_id and shd_id.startswith("shd_")) else None,
            "pbrTextureCount": tex_count,
            "heightMeters": round(float(body_ys.max()), 4),
            "minFootYMeters": round(min_foot_y, 4),
            "triangles": {
                "body": body_tris,
                "weapon": wpn_tris,
                "offhand": off_tris,
                "shield": shd_tris,
                "totalEquipped": body_tris + wpn_tris + off_tris + shd_tris,
            },
        })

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

    OUT_SHEET.parent.mkdir(parents=True, exist_ok=True)
    pil.save(OUT_SHEET, format="PNG")

    elapsed = round(time.perf_counter() - t0, 2)
    report = {
        "cycle": 26,
        "titansRendered": len(roster_records),
        "gridCols": cols,
        "gridRows": rows,
        "cellSize": [cell_w, cell_h],
        "sheetResolution": [cols * cell_w, rows * cell_h],
        "ssaa": 2,
        "minFootYMeters": round(min(r["minFootYMeters"] for r in roster_records), 4),
        "minPbrTextureCount": min(r["pbrTextureCount"] for r in roster_records),
        "dualWieldEquippedCount": sum(1 for r in roster_records if r["triangles"]["offhand"] > 0),
        "shieldEquippedCount": sum(1 for r in roster_records if r["triangles"]["shield"] > 0),
        "weaponEquippedCount": sum(1 for r in roster_records if r["triangles"]["weapon"] > 0),
        "failures": failures,
        "previewPath": str(OUT_SHEET.relative_to(WORKSPACE)),
        "elapsedSec": elapsed,
        "titans": roster_records,
    }
    OUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    OUT_REPORT.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    assert not failures, f"28-Titan roster audit failures: {failures}"
    print(f"[render_all_28_titans_roster] Rendered 28/28 equipped Wreckers -> {OUT_SHEET} in {elapsed:.2f}s | Failures=0")


if __name__ == "__main__":
    main()
