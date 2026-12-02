#!/usr/bin/env python3
"""
v47 Midnight Slate-Blue Thunderstorm & Silver-Blue Lightning Panorama Forger
(`tools/forge_pbr/forge_throne_storm_sky_v47.py`)

Upgrades `public/assets/textures/sky_throne_golden.webp` (exact `4096x2048` equirectangular,
horizontally 100% seamless) from legacy yellow-orange soup into the Veo 3.1 Throne Sanctuary
palette (`#0d1522` .. `#1e2d42` midnight storm-slate thunderheads + crisp silver-blue
lightning shafts & luminous storm-cloud corona matching `final_step_284.png` & `final_step_339.png`).
"""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

WORKSPACE = Path(__file__).resolve().parents[2]
SKY_PATH = WORKSPACE / "public/assets/textures/sky_throne_golden.webp"
CLIFFS_PATH = WORKSPACE / "public/assets/textures/sky_storm_cliffs.webp"


def _carve_lightning_bolt(
    canvas: np.ndarray,
    u0: float,
    v0: float,
    v1: float,
    rng: np.random.Generator,
    intensity: float = 1.0,
    branch_depth: int = 0,
) -> None:
    """Draws a continuous, razor-sharp connected polyline lightning arc with forked branches."""
    h, w = canvas.shape
    n_knots = 20 if branch_depth == 0 else 10
    knot_vs = np.linspace(v0, v1, n_knots, dtype=np.float32)
    knot_us = np.empty(n_knots, dtype=np.float32)
    cur_u = u0
    drift = float(rng.uniform(-0.016, 0.016) if branch_depth == 0 else rng.uniform(-0.022, 0.022))
    step_jit = 0.0058 if branch_depth == 0 else 0.0048
    for k in range(n_knots):
        knot_us[k] = cur_u
        cur_u += drift / n_knots + float(rng.uniform(-step_jit, step_jit))

    # Rasterize connected anti-aliased line segments between knots
    radius_px = 1.65 if branch_depth == 0 else 1.05
    pad = 4
    for k in range(n_knots - 1):
        x0, y0 = float(knot_us[k] * w), float(knot_vs[k] * h)
        x1, y1 = float(knot_us[k + 1] * w), float(knot_vs[k + 1] * h)
        t_mid = (k + 0.5) / max(1, n_knots - 1)
        env = math.sin(0.14 + math.pi * 0.80 * t_mid) ** 0.45
        if branch_depth > 0:
            env *= max(0.08, 1.0 - 0.88 * t_mid)
        seg_int = intensity * env

        min_x = int(math.floor(min(x0, x1))) - pad
        max_x = int(math.ceil(max(x0, x1))) + pad
        min_y = max(0, int(math.floor(min(y0, y1))) - pad)
        max_y = min(h - 1, int(math.ceil(max(y0, y1))) + pad)
        if max_y <= min_y or max_x <= min_x:
            continue

        xs = np.arange(min_x, max_x + 1, dtype=np.float32)[None, :]
        ys = np.arange(min_y, max_y + 1, dtype=np.float32)[:, None]
        dx, dy = x1 - x0, y1 - y0
        seg_len2 = max(1e-4, dx * dx + dy * dy)
        proj = np.clip(((xs - x0) * dx + (ys - y0) * dy) / seg_len2, 0.0, 1.0)
        dist = np.hypot(xs - (x0 + proj * dx), ys - (y0 + proj * dy))
        core = seg_int * np.exp(-((dist / radius_px) ** 2.0))
        x_wrapped = (np.arange(min_x, max_x + 1, dtype=np.int32) % w)
        canvas[min_y : max_y + 1, x_wrapped] = np.maximum(canvas[min_y : max_y + 1, x_wrapped], core)

    if branch_depth < 2:
        n_branches = 3 if branch_depth == 0 else 1
        for _ in range(n_branches):
            ki = int(rng.integers(2, max(3, n_knots - 3)))
            bv0 = float(knot_vs[ki])
            bv1 = min(0.50, bv0 + float(rng.uniform(0.045, 0.11)))
            bu0 = float(knot_us[ki] % 1.0)
            _carve_lightning_bolt(
                canvas,
                u0=bu0,
                v0=bv0,
                v1=bv1,
                rng=rng,
                intensity=intensity * float(rng.uniform(0.48, 0.72)),
                branch_depth=branch_depth + 1,
            )


def main() -> None:
    cliffs_img = Image.open(CLIFFS_PATH).convert("RGB")
    w, h = cliffs_img.size
    assert (w, h) == (4096, 2048), f"Expected 4096x2048 sky panorama, got {(w, h)}"

    cliffs = np.asarray(cliffs_img, dtype=np.float32) / 255.0
    lum_base = 0.2126 * cliffs[..., 0] + 0.7152 * cliffs[..., 1] + 0.0722 * cliffs[..., 2]
    # Combine two counter-rolled storm-cloud layers so Throne Sanctuary has bespoke thunderheads
    lum_a = np.roll(lum_base, 1480, axis=1)
    lum_b = np.roll(lum_base[:, ::-1], 620, axis=1)

    v_grid = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    horizon_mask = np.clip((v_grid - 0.44) / 0.14, 0.0, 1.0)
    cloud_luma = np.clip(lum_a * (0.62 + 0.38 * horizon_mask) + lum_b * (0.38 * (1.0 - horizon_mask)), 0.0, 1.0)

    # Remap cloud luminance into Veo 3.1 Midnight Slate-Blue Thunderstorm palette (#0d1522 .. #1e2d42):
    c_curve = np.power(cloud_luma, 1.18)
    highlight_break = np.power(np.clip((cloud_luma - 0.42) / 0.50, 0.0, 1.0), 1.55)

    r = 0.042 + 0.135 * c_curve + 0.235 * highlight_break
    g = 0.068 + 0.205 * c_curve + 0.305 * highlight_break
    b = 0.112 + 0.305 * c_curve + 0.405 * highlight_break

    # Darken zenith & abyssal lower hemisphere so gothic arches frame moody midnight storm clouds
    zenith_darken = 0.62 + 0.38 * np.clip(v_grid / 0.22, 0.0, 1.0)
    abyss_darken = 1.0 - 0.68 * np.clip((v_grid - 0.52) / 0.22, 0.0, 1.0)
    v_env = zenith_darken * abyss_darken
    r *= v_env
    g *= v_env
    b *= v_env

    # Carve crisp silver-blue forked lightning shafts visible behind the Throne Sanctuary arches
    # Camera in NODE_00 looks along -Z (`az = 0 -> u = 0.50`, with side arches around `u = 0.43..0.57`)
    rng = np.random.default_rng(4700)
    bolts = np.zeros((h, w), dtype=np.float32)
    bolt_specs = [
        (0.518, 0.16, 0.45, 1.00),  # Primary forked shaft framed right behind the obsidian throne arch (`final_step_284.png`!)
        (0.455, 0.18, 0.43, 0.78),  # Secondary storm shaft in left gothic arch
        (0.615, 0.15, 0.42, 0.65),
        (0.240, 0.17, 0.44, 0.70),
        (0.820, 0.16, 0.43, 0.68),
    ]
    for bu, bv0, bv1, bint in bolt_specs:
        _carve_lightning_bolt(bolts, u0=bu, v0=bv0, v1=bv1, rng=rng, intensity=bint)

    # Multi-scale atmospheric in-cloud scattering around lightning shafts (wrap mode="wrap" horizontally!)
    glow_tight = ndimage.gaussian_filter(bolts, sigma=(2.2, 2.2), mode=("nearest", "wrap"))
    glow_mid = ndimage.gaussian_filter(bolts, sigma=(14.0, 18.0), mode=("nearest", "wrap"))
    glow_cloud = ndimage.gaussian_filter(bolts, sigma=(58.0, 76.0), mode=("nearest", "wrap"))

    # Cloud-modulated lightning illumination + razor-crisp silver-blue core
    cloud_trans = 0.55 + 0.95 * cloud_luma
    r += glow_cloud * 2.25 * cloud_trans * 0.44 + glow_mid * 1.65 * 0.62 + glow_tight * 1.35 * 0.84 + bolts * 0.94
    g += glow_cloud * 2.25 * cloud_trans * 0.68 + glow_mid * 1.65 * 0.84 + glow_tight * 1.35 * 0.95 + bolts * 0.98
    b += glow_cloud * 2.25 * cloud_trans * 1.02 + glow_mid * 1.65 * 1.08 + glow_tight * 1.35 * 1.10 + bolts * 1.02

    # Soft-knee compress highlights < 0.97 so bloom stays razor-clean without whiteout soup
    rgb = np.stack([r, g, b], axis=-1)
    rgb = np.clip(rgb, 0.0, None)
    knee = 0.82
    peak = np.max(rgb, axis=-1, keepdims=True)
    over = peak > knee
    comp = knee + 0.145 * np.tanh((peak - knee) / 0.18)
    scale = np.where(over, comp / np.maximum(peak, 1e-6), 1.0)
    rgb = np.clip(rgb * scale, 0.0, 0.965)

    out_u8 = (rgb * 255.0).round().astype(np.uint8)
    Image.fromarray(out_u8, mode="RGB").save(SKY_PATH, format="WEBP", quality=88, method=4)
    print(f"[sky_v47] Saved 4096x2048 midnight slate-blue storm panorama -> {SKY_PATH} ({SKY_PATH.stat().st_size:,} B)")


if __name__ == "__main__":
    main()
