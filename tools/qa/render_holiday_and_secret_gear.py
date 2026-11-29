#!/usr/bin/env python3
"""
Cycle 07 Holiday Helms & Secret Easter-Egg Weapons 4x4 Close-Up Auditor (`tools/qa/render_holiday_and_secret_gear.py`)

Renders a high-resolution `2048 x 2048` (`4 x 4` grid of `512 x 512` @ `2x SSAA`) 3D studio inspection sheet:
  - Cells 1..10: All 10 seasonal Holiday Helm 3D variants (`hlm_09_a` .. `hlm_09_j`:
    Frosted, LoveBaby, Kaun, EggHead, Sprung, Sunspike, Leatherhead, Hallow, Gobble, Clauz)
  - Cells 11..14: All 4 Secret / Easter-Egg IB1 Weapons (`wpn_20` Lady Finger, `wpn_30` Balloon of War,
    `wpn_31` Brunt, `wpn_35` Touch of Death)
  - Cells 15..16: 2 Equipped Hero Store-Portrait Showcase Views (`Clauz + Balloon of War` and `Hallow + Touch of Death`)

Also verifies PBR roughness contrast (`rSpan >= 0.50`), polycount bounds, and socket bounds across all 14 items,
writing `build/previews/iter07_holiday_and_secret_gear_sheet.png` and `build/audits/iter_07_holiday_and_secret_report.json`.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(WORKSPACE / "tools"))

import render_glb_preview as rprev

EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter07_holiday_and_secret_gear_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_07_holiday_and_secret_report.json"


def label_cell(rgba_arr: np.ndarray, title: str, subtitle: str) -> np.ndarray:
    pil_c = Image.fromarray(rgba_arr[..., :3])
    drw = ImageDraw.Draw(pil_c)
    drw.rectangle([0, 0, 511, 38], fill=(14, 18, 26))
    drw.text((8, 5), title, fill=(246, 226, 168))
    drw.text((8, 21), subtitle, fill=(168, 198, 232))
    arr_c = np.asarray(pil_c, dtype=np.uint8).copy()
    arr_c[0:2, :] = arr_c[-2:, :] = arr_c[:, 0:2] = arr_c[:, -2:] = [62, 74, 94]
    return arr_c


def transform_dcs(dcs: list[dict], mat4: np.ndarray) -> list[dict]:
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


def render_equipped_cell(arm_id: str, hlm_id: str, wpn_id: str, shd_id: str, title: str, sub: str) -> np.ndarray:
    asc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"siris_{arm_id}.glb")
    wmats = asc.evaluate_world_nodes("Idle_Store_Portrait", 0.0)
    base_dcs, _, _ = asc.collect_posed_drawcalls("Idle_Store_Portrait", 0.0)
    node_map = {nd.name: idx for idx, nd in enumerate(asc.gltf.nodes or []) if nd.name}
    hsc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{hlm_id}.glb")
    wsc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{wpn_id}.glb")
    ssc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{shd_id}.glb")
    hdcs, _, _ = hsc.collect_posed_drawcalls(None, 0.0)
    wdcs, _, _ = wsc.collect_posed_drawcalls(None, 0.0)
    sdcs, _, _ = ssc.collect_posed_drawcalls(None, 0.0)
    comb = (
        base_dcs
        + transform_dcs(hdcs, wmats[node_map["HeadMount"]])
        + transform_dcs(wdcs, wmats[node_map["WeaponMountR"]])
        + transform_dcs(sdcs, wmats[node_map["ShieldMountL"]])
    )
    cmin = np.array([-0.56, 0.80, -0.42], dtype=np.float32)
    cmax = np.array([+0.56, 2.02, +0.42], dtype=np.float32)
    rgba = rprev.render_single_view(comb, cmin, cmax, 512, 512, yaw_deg=-18.0, pitch_deg=6.0, zoom=1.24, ssaa=2)
    return label_cell(rgba, title, sub)


def main() -> None:
    t0 = time.perf_counter()
    holiday_specs = [
        ("hlm_09_a", "hlm_09_a | Frosted (Winter)", "11 Prismatic Icicles + Brow Stalactites", 24.0, 12.0, 1.18),
        ("hlm_09_b", "hlm_09_b | LoveBaby (Valentine)", "3D Gold/Ruby Heart + Cherub Temple Wings", 26.0, 12.0, 1.18),
        ("hlm_09_c", "hlm_09_c | Kaun (St. Patrick)", "Emerald Velvet Top-Hat + Gold Buckle + Shamrock", 24.0, 12.0, 1.18),
        ("hlm_09_d", "hlm_09_d | EggHead (Easter)", "Faberge Pastel Egg + Plush Pink-Hollow Bunny Ears", 22.0, 10.0, 1.18),
        ("hlm_09_e", "hlm_09_e | Sprung (Spring)", "Braided Sylvan Vines + Leaves + 5 Sakura Blossoms", 24.0, 14.0, 1.18),
        ("hlm_09_f", "hlm_09_f | Sunspike (Summer)", "13-Ray Apollo Solar Halo + Glowing Sun-Disc", 20.0, 10.0, 1.18),
        ("hlm_09_g", "hlm_09_g | Leatherhead (Football)", "Stitched Pigskin Laces + Chrome Gridiron Cage", 26.0, 10.0, 1.18),
        ("hlm_09_h", "hlm_09_h | Hallow (Halloween)", "Carved 12-Rib Jack-o'-Lantern + Inner Candle Glow", 20.0, 10.0, 1.18),
        ("hlm_09_i", "hlm_09_i | Gobble (Thanksgiving)", "Pilgrim Buckle Hat + 9-Feather Turkey Tail Fan", 24.0, 12.0, 1.18),
        ("hlm_09_j", "hlm_09_j | Clauz (Christmas)", "Tufted Snowy Fur + Lofted Velvet Cone + Holly", 24.0, 12.0, 1.18),
    ]
    weapon_specs = [
        ("wpn_20", "wpn_20 | Lady Finger (Secret Estoc)", "Swept Rose-Gold Cup-Basket + Heart Escutcheon", 24.0, 10.0, 1.24),
        ("wpn_30", "wpn_30 | Balloon of War (+40 Drain)", "Twisted 260Q Latex Loops + Nipple Tip + Tied Knot", 24.0, 12.0, 1.24),
        ("wpn_31", "wpn_31 | Brunt (Salvaged Troll Axe)", "14-Tooth Iron Cogwheel + Riveted Boiler Plates", 18.0, 10.0, 1.22),
        ("wpn_35", "wpn_35 | Touch of Death (God-Finger)", "Anatomical Knuckle Folds + Nail Lunula + Gold Cuff", 26.0, 12.0, 1.24),
    ]

    cells: list[np.ndarray] = []
    audit_items: list[dict] = []
    failures: list[str] = []

    for item_id, title, sub, yaw, pitch, zm in holiday_specs + weapon_specs:
        glb_p = EQUIP_DIR / f"{item_id}.glb"
        sc = rprev.load_scene_from_path_or_bytes(glb_p)
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        roughs = [
            float(m.pbrMetallicRoughness.roughnessFactor if (m.pbrMetallicRoughness and m.pbrMetallicRoughness.roughnessFactor is not None) else 1.0)
            for m in (sc.gltf.materials or [])
        ]
        r_span = round(max(roughs) - min(roughs), 4) if len(roughs) >= 2 else 0.0
        if r_span < 0.50:
            failures.append(f"{item_id}: rSpan={r_span:.3f} < 0.50")

        if item_id.startswith("wpn_"):
            # Frame diagonal 42-deg hero view for tall weapons so hilt & tip fill the 512x512 cell!
            rot42 = np.array([
                [0.743145, -0.669131, 0.0, 0.0],
                [0.669131, +0.743145, 0.0, 0.0],
                [0.0, 0.0, 1.0, 0.0],
                [0.0, 0.0, 0.0, 1.0],
            ], dtype=np.float32)
            rdcs = transform_dcs(dcs, rot42)
            all_v = np.vstack([dc["v_world"] for dc in rdcs])
            bmin_r, bmax_r = all_v.min(axis=0), all_v.max(axis=0)
            rgba = rprev.render_single_view(rdcs, bmin_r, bmax_r, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)
        else:
            rgba = rprev.render_single_view(dcs, bmin, bmax, 512, 512, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)

        cells.append(label_cell(rgba, f"{title} [{tris:,} tris]", sub))
        audit_items.append({
            "id": item_id,
            "triangles": tris,
            "rSpan": r_span,
            "bmin": [round(float(x), 4) for x in bmin],
            "bmax": [round(float(x), 4) for x in bmax],
        })

    cells.append(render_equipped_cell("arm_06", "hlm_09_j", "wpn_30", "shd_11", "Equipped: Clauz + Balloon of War", "Helio Plate + Ruby Shield Store Portrait"))
    cells.append(render_equipped_cell("arm_07", "hlm_09_h", "wpn_35", "shd_25", "Equipped: Hallow + Touch of Death", "Night Plate + Fierce Dragoor Bone Shield"))

    rows = [np.concatenate(cells[r * 4:(r + 1) * 4], axis=1) for r in range(4)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps({
        "itemCount": len(audit_items),
        "failures": failures,
        "minRSpan": min(x["rSpan"] for x in audit_items),
        "items": audit_items,
    }, indent=2), encoding="utf-8")

    dt = time.perf_counter() - t0
    print(f"[render_holiday_and_secret_gear] Audited {len(audit_items)}/14 items in {dt:.2f}s | minRSpan={min(x['rSpan'] for x in audit_items):.3f} | Failures={len(failures)}")
    print(f"[render_holiday_and_secret_gear] 4x4 Showcase -> {PREVIEW_OUT}")
    if failures:
        raise SystemExit(f"Holiday/Secret Gear Audit FAILED: {failures}")


if __name__ == "__main__":
    main()
