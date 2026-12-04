#!/usr/bin/env python3
"""
Cycle 12 Complete 23 Magic Rings (`rng_01..23`) + All 6 Interactive 3D World Props Macro Auditor
(`tools/qa/render_23_rings_and_props_macro_sheet.py`)

Renders a comprehensive `2400 x 2000` (`6 cols x 5 rows = 30 cells` of `400 x 400` @ `2x SSAA`)
studio macro inspection sheet:
  - Cells 1..23: All 23 canonical Ebbsworn Magic Rings (`rng_01` .. `rng_23`) at macro jewelry zoom!
  - Cells 24..29: All 6 interactive 3D World Props (`prop_potion_vial`, `prop_gold_bag`,
                  `prop_chest_wooden`, `prop_chest_ornate`, `prop_key_skeleton`, `prop_tide_lock`),
                  verifying `|yMin| <= 0.005m` ground contact!
  - Cell 30: Combined `Tide Door + Reliquary Chest + Potion + Gold Bag + Skeleton Key` Treasure Ensemble!

Outputs:
  - `build/previews/iter12_rings_and_props_macro_sheet.png`
  - `build/audits/iter_12_rings_and_props_report.json`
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

CATALOG_PATH = WORKSPACE / "public" / "assets" / "data" / "items_catalog.json"
EQUIP_DIR = WORKSPACE / "public" / "assets" / "models" / "equipment"
PROPS_DIR = WORKSPACE / "public" / "assets" / "models" / "props"
PREVIEW_OUT = WORKSPACE / "build" / "previews" / "iter12_rings_and_props_macro_sheet.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_12_rings_and_props_report.json"


def label_tile(rgba: np.ndarray, line1: str, line2: str, cw: int = 400) -> np.ndarray:
    pil_t = Image.fromarray(rgba[..., :3])
    drw = ImageDraw.Draw(pil_t)
    drw.rectangle([0, 0, cw - 1, 34], fill=(13, 17, 25))
    drw.text((6, 4), line1, fill=(246, 226, 168))
    drw.text((6, 19), line2, fill=(162, 204, 238))
    arr = np.asarray(pil_t, dtype=np.uint8).copy()
    arr[0:2, :] = arr[-2:, :] = arr[:, 0:2] = arr[:, -2:] = [60, 74, 96]
    return arr


def translate_dcs(dcs: list[dict], offset: tuple[float, float, float], scale: float = 1.0) -> list[dict]:
    off = np.array(offset, dtype=np.float32)
    out = []
    for dc in dcs:
        out.append({**dc, "v_world": np.ascontiguousarray(dc["v_world"] * scale + off, dtype=np.float32)})
    return out


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    rings = catalog["rings"]
    assert len(rings) == 23, f"Expected 23 rings, got {len(rings)}"

    cw, ch = 400, 400
    cells: list[np.ndarray] = []
    ring_reports: list[dict] = []
    prop_reports: list[dict] = []
    failures: list[str] = []

    # 1. Render all 23 Magic Rings (`rng_01` .. `rng_23`)
    for r in rings:
        rid = r["id"]
        sc = rprev.load_scene_from_path_or_bytes(EQUIP_DIR / f"{rid}.glb")
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        roughs = [
            float(m.pbrMetallicRoughness.roughnessFactor if (m.pbrMetallicRoughness and m.pbrMetallicRoughness.roughnessFactor is not None) else 1.0)
            for m in (sc.gltf.materials or [])
        ]
        r_span = round(max(roughs) - min(roughs), 4) if len(roughs) >= 2 else 0.0
        if r_span < 0.50:
            failures.append(f"{rid}: rSpan={r_span:.3f} < 0.50")

        rgba = rprev.render_single_view(dcs, bmin, bmax, cw, ch, yaw_deg=18.0, pitch_deg=16.0, zoom=1.22, ssaa=2)
        prof = r["visualRecipe"]["bandProfile"]
        cells.append(label_tile(rgba, f"{rid} | {r['name']}", f"{prof} [{tris:,}t | rS={r_span:.2f}]", cw=cw))
        ring_reports.append({"id": rid, "name": r["name"], "triangles": tris, "rSpan": r_span})

    # 2. Render all 6 Interactive 3D World Props (`yMin = 0.000m` verified!)
    prop_specs = [
        ("prop_potion_vial",  "Potion Vial",     "12-Facet Flask + Ruby Core + Cork",    24.0, 16.0, 1.18),
        ("prop_gold_bag",     "Gold Bag",        "12-Pleat Pouch + Drawstring + 22 Coins", 26.0, 18.0, 1.18),
        ("prop_chest_wooden", "Wooden Chest",    "Oak + 36 Iron Rivets + Padlock",       24.0, 18.0, 1.16),
        ("prop_chest_ornate", "Ornate Chest",    "Reliquary + Gold Studs + Sun-Lock",    24.0, 18.0, 1.16),
        ("prop_key_skeleton", "Skeleton Key",    "Quatrefoil Bow + 5-Tooth Bit + Glow",  28.0, 28.0, 1.20),
        ("prop_tide_lock",      "Ancient Tide Door", "B-Rep Slot + Etched Runes + Pyramid",  22.0, 14.0, 1.16),
    ]
    prop_dcs_cache: dict[str, list[dict]] = {}
    for pid, ptitle, psub, yaw, pitch, zm in prop_specs:
        sc = rprev.load_scene_from_path_or_bytes(PROPS_DIR / f"{pid}.glb")
        dcs, bmin, bmax = sc.collect_posed_drawcalls(None, 0.0)
        prop_dcs_cache[pid] = dcs
        tris = int(sum(len(dc["faces"]) for dc in dcs))
        y_min = float(bmin[1])
        if abs(y_min) > 0.005:
            failures.append(f"{pid}: yMin={y_min:.4f}m != 0.000m")

        rgba = rprev.render_single_view(dcs, bmin, bmax, cw, ch, yaw_deg=yaw, pitch_deg=pitch, zoom=zm, ssaa=2)
        cells.append(label_tile(rgba, f"{pid} | {ptitle}", f"{psub} [yMin={y_min:.3f}m | {tris:,}t]", cw=cw))
        prop_reports.append({"id": pid, "triangles": tris, "yMin": round(y_min, 4), "bmax": [round(float(x), 4) for x in bmax]})

    # 3. Cell 30: Combined Grounded Treasure & Tide Door Ensemble (`y = 0.000m` stone floor!)
    ens_dcs = (
        translate_dcs(prop_dcs_cache["prop_tide_lock"], (0.0, 0.0, -0.55), scale=0.85)
        + translate_dcs(prop_dcs_cache["prop_chest_ornate"], (-0.62, 0.0, 0.22), scale=0.82)
        + translate_dcs(prop_dcs_cache["prop_chest_wooden"], (+0.62, 0.0, 0.22), scale=0.82)
        + translate_dcs(prop_dcs_cache["prop_gold_bag"], (-0.22, 0.0, 0.58), scale=0.95)
        + translate_dcs(prop_dcs_cache["prop_potion_vial"], (+0.22, 0.0, 0.58), scale=0.95)
        + translate_dcs(prop_dcs_cache["prop_key_skeleton"], (0.0, 0.0, 0.72), scale=0.80)
    )
    ev_all = np.vstack([dc["v_world"] for dc in ens_dcs])
    ens_rgba = rprev.render_single_view(ens_dcs, ev_all.min(axis=0), ev_all.max(axis=0), cw, ch, yaw_deg=16.0, pitch_deg=18.0, zoom=1.18, ssaa=2)
    cells.append(label_tile(ens_rgba, "Ensemble: All 6 Grounded Props", "yMin=0.000m Tide Door + Chests + Pickups", cw=cw))

    rows = [np.concatenate(cells[r * 6:(r + 1) * 6], axis=1) for r in range(5)]
    sheet = np.concatenate(rows, axis=0)
    PREVIEW_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(PREVIEW_OUT, format="PNG")

    report = {
        "ringsAudited": len(ring_reports),
        "propsAudited": len(prop_reports),
        "minRingRSpan": min(x["rSpan"] for x in ring_reports),
        "maxPropAbsYMin": max(abs(x["yMin"]) for x in prop_reports),
        "failures": failures,
        "previewPath": str(PREVIEW_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "rings": ring_reports,
        "props": prop_reports,
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[render_23_rings_and_props_macro_sheet] Audited 23/23 rings + 6/6 props in {report['elapsedSec']}s | "
        f"minRingRSpan={report['minRingRSpan']:.3f} | maxPropAbsYMin={report['maxPropAbsYMin']:.4f}m | Failures={len(failures)}"
    )
    print(f"[render_23_rings_and_props_macro_sheet] 6x5 Master Sheet -> {PREVIEW_OUT}")
    if failures:
        for fmsg in failures:
            print("  FAIL:", fmsg)
        sys.exit(1)


if __name__ == "__main__":
    main()
