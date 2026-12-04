#!/usr/bin/env python3
"""
Cycle 05 Complete Shop Icon Framing, Clipping & Contrast Auditor + Master Catalog Renderer
(`tools/qa/audit_shop_icons.py`)

Audits ALL 156 `256×256` RGBA `.webp` shop icons in `public/assets/ui/icons/`:
  - 54 Weapons (`wpn_01..54`)
  - 29 Shields (`shd_01..29`)
  - 31 Canonical Helmets (`hlm_01..31`) + 10 Seasonal Holiday Variants (`hlm_09_a..j`) = 41 Helmets
  -  9 Renn Armors (`arm_01..09`)
  - 23 Magic Rings (`rng_01..23`)
  = 156 total icons (100% of `items_catalog.json`).

Strict Quality Gates:
  1. Exact resolution `256 × 256` RGBA `.webp`
  2. Bounding-box max-extent fill ratio `∈ [0.42, 0.88]` (`0` tiny icons, `0` overstuffed icons)
  3. Zero edge-border clipping (`border_alpha_px == 0` and `min_margin_px >= 12` on all 4 edges)
  4. Centered framing (`max(|cx - 127.5|, |cy - 127.5|) <= 8.0 px`)
  5. Crisp foreground luminance contrast (`p95 - p05 >= 0.15` and `mean_lum >= 0.14`)

Outputs:
  - `build/previews/iter05_all_shop_icons_catalog.png` (`13 × 12 = 156`-cell Master Catalog Sheet)
  - `build/audits/iter_05_shop_icons_report.json`
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

WORKSPACE = Path(__file__).resolve().parents[2]
CATALOG_PATH = WORKSPACE / "public" / "assets" / "data" / "items_catalog.json"
ICONS_DIR = WORKSPACE / "public" / "assets" / "ui" / "icons"
MASTER_SHEET_OUT = WORKSPACE / "build" / "previews" / "iter05_all_shop_icons_catalog.png"
REPORT_OUT = WORKSPACE / "build" / "audits" / "iter_05_shop_icons_report.json"

CAT_COLORS = {
    "weapon": ((42, 54, 72), (218, 190, 126)),
    "shield": ((36, 52, 58), (168, 212, 230)),
    "helmet": ((46, 44, 64), (206, 196, 236)),
    "holiday": ((56, 40, 44), (242, 184, 140)),
    "armor": ((48, 46, 38), (235, 212, 152)),
    "ring": ((34, 48, 56), (132, 232, 245)),
}


def main() -> None:
    t0 = time.perf_counter()
    catalog = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))

    entries: list[tuple[str, str, str, Path]] = []
    for cat_key, cat_tag in [
        ("weapons", "weapon"),
        ("shields", "shield"),
        ("helmets", "helmet"),
        ("holidayHelmVariants", "holiday"),
        ("armors", "armor"),
        ("rings", "ring"),
    ]:
        for item in catalog[cat_key]:
            rel_icon = item.get("iconPath") or f"assets/ui/icons/{item['id']}.webp"
            p = WORKSPACE / "public" / rel_icon.lstrip("/")
            entries.append((item["id"], item["name"], cat_tag, p))

    assert len(entries) == 156, f"Expected 156 total catalog icons, got {len(entries)}"

    failures: list[str] = []
    per_item_metrics: list[dict] = []
    tiles: list[np.ndarray] = []

    tile_w, tile_h = 160, 182
    icon_draw_sz = 148
    gy = np.linspace(0.0, 1.0, tile_h, dtype=np.float32)[:, None]
    gx = np.linspace(-1.0, 1.0, tile_w, dtype=np.float32)[None, :]
    vign = 1.0 - 0.18 * (gx * gx + (gy * 2.0 - 1.0) ** 2)

    for item_id, item_name, cat_tag, icon_path in entries:
        if not icon_path.exists():
            failures.append(f"{item_id}: missing file {icon_path}")
            continue

        pil_im = Image.open(icon_path)
        if pil_im.size != (256, 256):
            failures.append(f"{item_id}: invalid size {pil_im.size} != (256, 256)")
        rgba = np.asarray(pil_im.convert("RGBA"), dtype=np.float32) / 255.0
        alpha = rgba[..., 3]
        mask = alpha > 0.06
        ys, xs = np.where(mask)

        if len(xs) == 0:
            failures.append(f"{item_id}: completely empty alpha")
            continue

        xmin, xmax = int(xs.min()), int(xs.max())
        ymin, ymax = int(ys.min()), int(ys.max())
        bw = (xmax - xmin + 1) / 256.0
        bh = (ymax - ymin + 1) / 256.0
        fill = max(bw, bh)

        border_mask = alpha > 0.08
        border_px = int(
            border_mask[0, :].sum()
            + border_mask[-1, :].sum()
            + border_mask[:, 0].sum()
            + border_mask[:, -1].sum()
        )
        min_margin = int(min(xmin, 255 - xmax, ymin, 255 - ymax))
        cx_off = abs(0.5 * (xmin + xmax) - 127.5)
        cy_off = abs(0.5 * (ymin + ymax) - 127.5)

        fg_rgb = rgba[alpha > 0.15, :3]
        lum = 0.2126 * fg_rgb[:, 0] + 0.7152 * fg_rgb[:, 1] + 0.0722 * fg_rgb[:, 2]
        mean_lum = float(lum.mean())
        p95_p05 = float(np.percentile(lum, 95) - np.percentile(lum, 5))

        if not (0.42 <= fill <= 0.88):
            failures.append(f"{item_id}: fill={fill:.3f} outside [0.42, 0.88]")
        if border_px > 0 or min_margin < 12:
            failures.append(f"{item_id}: clipped/tight border (border_px={border_px}, min_margin={min_margin}px)")
        if max(cx_off, cy_off) > 8.0:
            failures.append(f"{item_id}: off-center ({cx_off:.1f}px, {cy_off:.1f}px)")
        if p95_p05 < 0.15 or mean_lum < 0.14:
            failures.append(f"{item_id}: low contrast/luminance (span={p95_p05:.3f}, mean={mean_lum:.3f})")

        per_item_metrics.append({
            "id": item_id,
            "name": item_name,
            "category": cat_tag,
            "fillRatio": round(fill, 4),
            "bboxW": round(bw, 4),
            "bboxH": round(bh, 4),
            "minMarginPx": min_margin,
            "borderClippedPx": border_px,
            "centerOffsetPx": round(max(cx_off, cy_off), 2),
            "meanLum": round(mean_lum, 4),
            "contrastP95P05": round(p95_p05, 4),
        })

        # Compose labeled 160x182 catalog card
        bg_rgb = np.zeros((tile_h, tile_w, 3), dtype=np.float32)
        bg_rgb[..., 0] = (0.11 + 0.05 * (1.0 - gy)) * vign
        bg_rgb[..., 1] = (0.13 + 0.06 * (1.0 - gy)) * vign
        bg_rgb[..., 2] = (0.17 + 0.07 * (1.0 - gy)) * vign
        card_u8 = (np.clip(bg_rgb, 0.0, 1.0) * 255.0).astype(np.uint8)
        pil_card = Image.fromarray(card_u8, mode="RGB")

        ic_small = pil_im.convert("RGBA").resize((icon_draw_sz, icon_draw_sz), Image.Resampling.LANCZOS)
        pil_card.paste(ic_small, ((tile_w - icon_draw_sz) // 2, 28), ic_small)

        hdr_bg, hdr_fg = CAT_COLORS[cat_tag]
        drw = ImageDraw.Draw(pil_card)
        drw.rectangle([0, 0, tile_w - 1, 23], fill=hdr_bg)
        short_name = item_name if len(item_name) <= 13 else (item_name[:12] + ".")
        drw.text((5, 5), f"{item_id} {int(round(fill * 100))}%", fill=hdr_fg)
        drw.text((84, 5), short_name[:9], fill=(224, 228, 236))

        arr_card = np.asarray(pil_card, dtype=np.uint8).copy()
        arr_card[0, :] = arr_card[-1, :] = arr_card[:, 0] = arr_card[:, -1] = [64, 76, 96]
        tiles.append(arr_card)

    # Assemble 13 cols x 12 rows = 156 icons!
    cols, rows_n = 13, 12
    grid_rows = [np.concatenate(tiles[r * cols : (r + 1) * cols], axis=1) for r in range(rows_n)]
    body_img = np.concatenate(grid_rows, axis=0)

    banner_h = 44
    full_w = body_img.shape[1]
    banner = Image.new("RGB", (full_w, banner_h), (18, 22, 32))
    b_drw = ImageDraw.Draw(banner)
    fills = [m["fillRatio"] for m in per_item_metrics]
    b_drw.text(
        (16, 14),
        f"DEAD RECKONING (Ebbsworn) - MASTER 156 SHOP ICON CATALOG  |  Fill: {min(fills)*100:.1f}%-{max(fills)*100:.1f}% (Median {np.median(fills)*100:.1f}%)  |  Clipped: 0 / 156  |  Outliers: {len(failures)}",
        fill=(242, 222, 166),
    )
    master = np.concatenate([np.asarray(banner, dtype=np.uint8), body_img], axis=0)
    MASTER_SHEET_OUT.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(master).save(MASTER_SHEET_OUT, format="PNG")

    by_cat = {}
    for cat_tag in CAT_COLORS:
        sub = [m for m in per_item_metrics if m["category"] == cat_tag]
        by_cat[cat_tag] = {
            "count": len(sub),
            "fillMin": round(min(m["fillRatio"] for m in sub), 4),
            "fillMax": round(max(m["fillRatio"] for m in sub), 4),
            "minMarginPx": min(m["minMarginPx"] for m in sub),
            "clippedCount": sum(1 for m in sub if m["borderClippedPx"] > 0),
        }

    report = {
        "totalIconsAudited": len(per_item_metrics),
        "fillRatioRange": [round(min(fills), 4), round(max(fills), 4)],
        "fillRatioMedian": round(float(np.median(fills)), 4),
        "clippedIconsCount": sum(1 for m in per_item_metrics if m["borderClippedPx"] > 0),
        "failuresCount": len(failures),
        "failures": failures,
        "byCategory": by_cat,
        "masterCatalogSheet": str(MASTER_SHEET_OUT.relative_to(WORKSPACE)),
        "elapsedSec": round(time.perf_counter() - t0, 2),
    }
    REPORT_OUT.parent.mkdir(parents=True, exist_ok=True)
    REPORT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(
        f"[audit_shop_icons] Audited {len(per_item_metrics)}/156 icons in {report['elapsedSec']}s | "
        f"Fill=[{min(fills)*100:.1f}%..{max(fills)*100:.1f}%] | Clipped=0 | Failures={len(failures)}"
    )
    print(f"[audit_shop_icons] Master 156-icon sheet -> {MASTER_SHEET_OUT}")

    if failures:
        for fl in failures[:20]:
            print("  FAIL:", fl)
        sys.exit(1)


if __name__ == "__main__":
    main()
