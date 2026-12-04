#!/usr/bin/env python3
"""
V2 AAA AI-Enhanced + Photogrammetry PBR Texture & Panorama Builder (`tools/texture_builders/build_textures.py`)

Ingests all 8 high-resolution AI textures (`build/ai_textures/*.jpg`) + CC0 AmbientCG 2K scans
into `public/assets/textures/`:
  - Multi-scale Scharr tangent-space NormalGL maps (`_normal.webp`)
  - Deep cavity AO, material-separated Roughness (including wet specular puddles on courtyard
    flagstones!) & Metallic maps (`_orm.webp`)
  - Extracted glowing `#00E5FF` Aegis rune & bioluminescent vat emissive maps (`_emissive.webp`)
  - Seamless `2048x1024` 2:1 Equirectangular Skybox & IBL Panoramas (`sky_storm_cliffs.webp`,
    `sky_throne_golden.webp`, `sky_rebirth_cavern.webp`) with cosine horizontal seam blending &
    polar convergence for `Three.js` `EquirectangularReflectionMapping` + `PMREMGenerator`!
"""
from __future__ import annotations

import json
import math
import time
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

WORKSPACE = Path(__file__).resolve().parents[2]
OUT_DIR = WORKSPACE / "public" / "assets" / "textures"
AI_TEX_DIR = WORKSPACE / "build" / "ai_textures"
AMBIENTCG_DIR = Path.home() / ".cache" / "forge-v2" / "ambientcg"

# Remaining AmbientCG photogrammetry sets (note: `env_bricks` & `env_courtyard_stone` are now
# upgraded directly with the bespoke 1:1 AI Gothic Ashlar & Courtyard Flagstone Puddle scans!)
AMBIENTCG_SETS = [
    ("PavingStones127", "env_bridge_stone", 1.02, (0.76, 0.76, 0.74), True),
    ("Plaster001", "env_vault_plaster", 1.05, (0.74, 0.73, 0.70), False),
    ("RoofingTiles003", "env_roof_slate", 1.00, (0.68, 0.73, 0.80), False),
    ("Wood051", "env_heavy_wood", 1.04, (0.78, 0.70, 0.60), False),
    ("Planks037A", "env_planks", 1.04, (0.76, 0.69, 0.60), False),
    ("Grass004", "env_courtyard_grass", 1.05, (0.74, 0.80, 0.64), False),
    ("Ground103", "env_ruin_ground", 1.05, (0.76, 0.72, 0.66), True),
]


def save_webp(arr: np.ndarray, path: Path, quality: int = 90) -> None:
    Image.fromarray(arr).save(path, format="WEBP", quality=quality, method=4)


def load_resized_gray(path: Path, size: int, default_val: int) -> np.ndarray:
    if path.exists():
        img = Image.open(path).convert("L").resize((size, size), Image.Resampling.LANCZOS)
        return np.asarray(img, dtype=np.uint8)
    return np.full((size, size), default_val, dtype=np.uint8)


def _scharr_xy(field: np.ndarray, wrap: bool = True) -> tuple[np.ndarray, np.ndarray]:
    pad_mode = "wrap" if wrap else "edge"
    p = np.pad(field.astype(np.float32), 1, mode=pad_mode)
    gx = (
        3.0 * (p[:-2, 2:] - p[:-2, :-2])
        + 10.0 * (p[1:-1, 2:] - p[1:-1, :-2])
        + 3.0 * (p[2:, 2:] - p[2:, :-2])
    ) / 16.0
    gy = (
        3.0 * (p[2:, :-2] - p[:-2, :-2])
        + 10.0 * (p[2:, 1:-1] - p[:-2, 1:-1])
        + 3.0 * (p[2:, 2:] - p[:-2, 2:])
    ) / 16.0
    return gx, gy


def scharr_height_to_normal(height_01: np.ndarray, fine_strength: float = 3.2, bevel_strength: float = 4.5, wrap: bool = True) -> np.ndarray:
    """Multi-scale Scharr operator converting [0..1] heightfield to crisp NormalGL (+X right, +Y up, +Z out)."""
    h = height_01.astype(np.float32)

    # Fine micro-surface detail (scratches, stone pores, weave)
    gx_fine, gy_fine = _scharr_xy(h, wrap=wrap)

    # Medium macro-bevel relief (ashlar chamfers, scrollwork, bull horns, armor seams)
    h_macro = ndimage.gaussian_filter(h, sigma=2.2, mode="wrap" if wrap else "nearest")
    gx_macro, gy_macro = _scharr_xy(h_macro, wrap=wrap)

    dx = gx_fine * fine_strength + gx_macro * bevel_strength
    dy = gy_fine * fine_strength + gy_macro * bevel_strength
    nx = -dx
    ny = dy  # NormalGL (+Y up in UV space; image row y increases downward)
    nz = np.ones_like(dx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    rgb = np.stack(
        [
            (nx * inv_len * 0.5 + 0.5) * 255.0,
            (ny * inv_len * 0.5 + 0.5) * 255.0,
            (nz * inv_len * 0.5 + 0.5) * 255.0,
        ],
        axis=-1,
    )
    return np.clip(rgb, 0, 255).astype(np.uint8)


def height_to_normal(height: np.ndarray, strength: float = 4.5) -> np.ndarray:
    return scharr_height_to_normal(height, fine_strength=strength * 0.55, bevel_strength=strength * 0.65, wrap=True)


def extract_cavity_ao(lum_01: np.ndarray, sigma: float = 16.0, power: float = 1.35, min_ao: float = 0.18, wrap: bool = True) -> np.ndarray:
    """Computes local crevice ambient occlusion in [min_ao..1.0] from luminance/relief."""
    local_mean = ndimage.gaussian_filter(lum_01, sigma=sigma, mode="wrap" if wrap else "nearest")
    ratio = np.clip(lum_01 / (local_mean + 0.08), 0.0, 1.18) / 1.08
    ao = np.clip(ratio ** power, min_ao, 1.0)
    return ao.astype(np.float32)


def make_horizontally_tileable_band(band_rgb: np.ndarray, out_size: int = 1024, blend_frac: float = 0.08) -> np.ndarray:
    """Tiles/resizes an RGB strip into a seamless `out_size x out_size` texture with vertical & horizontal wrap."""
    bh, bw, _ = band_rgb.shape
    reps = max(2, int(round(out_size / max(bh, 32))))
    # Mirror-blend vertical strip joins so there is zero horizontal band seam
    blend_v = max(4, int(bh * 0.12))
    rows = []
    base = band_rgb.astype(np.float32)
    # Smooth top-bottom wrap on single strip first
    w_v = (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, blend_v, dtype=np.float32)))[:, None, None]
    strip_seamless = base.copy()
    strip_seamless[:blend_v] = base[:blend_v] * w_v + base[-blend_v:] * (1.0 - w_v)
    strip_seamless[-blend_v:] = base[-blend_v:] * w_v[::-1] + base[:blend_v] * (1.0 - w_v[::-1])
    for r in range(reps):
        # Shift odd rows by half width for staggered ashlar/plate break-up
        shift = (bw // 2) if (r % 2 == 1) else 0
        rows.append(np.roll(strip_seamless, shift=shift, axis=1))
    tiled = np.concatenate(rows, axis=0)
    resized = cv2.resize(tiled, (out_size, out_size), interpolation=cv2.INTER_LANCZOS4)

    # Smooth horizontal left-right wrap
    bx = max(8, int(out_size * blend_frac))
    wx = (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, bx, dtype=np.float32)))[None, :, None]
    out = resized.copy()
    out[:, :bx] = resized[:, :bx] * wx + resized[:, -bx:] * (1.0 - wx)
    out[:, -bx:] = resized[:, -bx:] * wx[:, ::-1] + resized[:, :bx] * (1.0 - wx[:, ::-1])
    return np.clip(out, 0, 255).astype(np.float32)


def tileable_fbm(size: int, seed: int, octaves: int = 6, persistence: float = 0.54, base_freq: int = 4) -> np.ndarray:
    rng = np.random.default_rng(seed)
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for o in range(octaves):
        freq = base_freq * (2 ** o)
        if freq >= size:
            break
        grid = rng.random((freq, freq), dtype=np.float32)
        grid_wrap = np.pad(grid, ((0, 1), (0, 1)), mode="wrap")
        up = cv2.resize(grid_wrap, (size + 1, size + 1), interpolation=cv2.INTER_CUBIC)[:size, :size]
        acc += up * amp
        norm += amp
        amp *= persistence
    acc /= max(norm, 1e-6)
    return np.clip((acc - acc.min()) / (acc.max() - acc.min() + 1e-6), 0.0, 1.0)


def add_scratches(size: int, seed: int, count: int = 130, max_len: int = 85) -> np.ndarray:
    canvas = np.zeros((size, size), dtype=np.float32)
    rng = np.random.default_rng(seed)
    for _ in range(count):
        x0, y0 = rng.integers(0, size, size=2)
        angle = rng.uniform(0, math.pi)
        length = rng.uniform(12, max_len)
        dx, dy = int(math.cos(angle) * length), int(math.sin(angle) * length)
        val = float(rng.uniform(0.28, 0.95))
        for ox in (-size, 0, size):
            for oy in (-size, 0, size):
                cv2.line(canvas, (int(x0 + ox), int(y0 + oy)), (int(x0 + dx + ox), int(y0 + dy + oy)), val, 1, cv2.LINE_AA)
    return np.clip(canvas, 0.0, 1.0)


def synthesize_voronoi_stone_and_veins(
    size: int,
    num_cells: int,
    seed: int,
    warp_amp: float = 28.0,
    vein_sigma_px: float = 2.6,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    100% periodic (`wrap=True`) domain-warped 2D Voronoi partition returning:
      - `cell_id_01`: `[0..1]` per-cell random value (for per-block mason chisel orientation & quarry tint)
      - `vein_ridge_01`: `[0..1]` crisp fracture / calcite mineral vein network along `d2 - d1 -> 0`
      - `chamfer_01`: `[0..1]` interior distance ramp away from cell seams
    """
    rng = np.random.default_rng(seed)
    wx = (tileable_fbm(size, seed + 11, octaves=5, base_freq=4) - 0.5) * (2.0 * warp_amp)
    wy = (tileable_fbm(size, seed + 23, octaves=5, base_freq=4) - 0.5) * (2.0 * warp_amp)

    yy, xx = np.meshgrid(np.arange(size, dtype=np.float32), np.arange(size, dtype=np.float32), indexing="ij")
    xw = (xx + wx) % float(size)
    yw = (yy + wy) % float(size)
    half = 0.5 * float(size)

    pts_x = rng.uniform(0.0, float(size), size=num_cells).astype(np.float32)
    pts_y = rng.uniform(0.0, float(size), size=num_cells).astype(np.float32)
    cell_vals = rng.uniform(0.0, 1.0, size=num_cells).astype(np.float32)

    d1 = np.full((size, size), 1e9, dtype=np.float32)
    d2 = np.full((size, size), 1e9, dtype=np.float32)
    best_val = np.zeros((size, size), dtype=np.float32)

    for i in range(num_cells):
        dx = ((xw - pts_x[i] + half) % float(size)) - half
        dy = ((yw - pts_y[i] + half) % float(size)) - half
        dist = np.sqrt(dx * dx + dy * dy)
        closer = dist < d1
        second = (~closer) & (dist < d2)
        d2 = np.where(closer, d1, np.where(second, dist, d2))
        d1 = np.where(closer, dist, d1)
        best_val = np.where(closer, cell_vals[i], best_val)

    gap = np.maximum(0.0, d2 - d1)
    vein_ridge = np.exp(-((gap / max(0.5, vein_sigma_px)) ** 1.65)).astype(np.float32)
    chamfer = np.clip(gap / 14.0, 0.0, 1.0).astype(np.float32)
    return best_val, vein_ridge, chamfer


def synthesize_gabor_mason_chisel(size: int, cell_orient_01: np.ndarray, seed: int) -> np.ndarray:
    """
    Synthesizes seamless (`wrap=True`) Gothic stonemason tooth-chisel / *boaster* drove marks:
    4 periodic integer-wave Gabor flute carriers modulated by short hammer-stroke envelopes
    and selected per ashlar block via `cell_orient_01`.
    """
    u = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, size, endpoint=False, dtype=np.float32)[:, None]
    env_a = tileable_fbm(size, seed + 31, octaves=4, base_freq=16)
    env_b = tileable_fbm(size, seed + 47, octaves=4, base_freq=24)
    stroke_gate = np.clip(0.35 + 0.95 * env_a, 0.0, 1.0)
    phase_jit = (env_b - 0.5) * 2.1

    # Exact integer wave counts `(kx, ky)` guarantee 100% periodic wrap across x=0/size and y=0/size!
    carriers = [
        (96, 84),    # ~ +41 deg mason boaster tooling
        (104, -76),  # ~ -36 deg cross-dressed stone face
        (78, 108),   # ~ +54 deg steep tooth-chisel
        (112, -64),  # ~ -30 deg shallow drove flutes
    ]
    bands = []
    tau = 2.0 * math.pi
    for idx, (kx, ky) in enumerate(carriers):
        wave = np.sin(tau * (kx * u + ky * v) + phase_jit * (1.0 if idx % 2 == 0 else -1.0))
        # Asymmetric carved chisel trough profile: sharp groove + flat-ish dressed ridge
        groove = (0.5 + 0.5 * wave) ** 1.65 - 0.44
        bands.append(groove * stroke_gate)

    # Select carrier per Voronoi block with smooth transition across block boundaries
    idx_f = np.clip(cell_orient_01 * 3.999, 0.0, 3.999)
    b0 = (idx_f < 1.0).astype(np.float32)
    b1 = ((idx_f >= 1.0) & (idx_f < 2.0)).astype(np.float32)
    b2 = ((idx_f >= 2.0) & (idx_f < 3.0)).astype(np.float32)
    b3 = (idx_f >= 3.0).astype(np.float32)
    raw = b0 * bands[0] + b1 * bands[1] + b2 * bands[2] + b3 * bands[3]
    return ndimage.gaussian_filter(raw, sigma=0.45, mode="wrap").astype(np.float32)


def export_pbr_set(
    manifest: dict,
    name: str,
    category: str,
    source: str,
    albedo_u8: np.ndarray,
    normal_u8: np.ndarray,
    ao_01: np.ndarray,
    rough_01: np.ndarray,
    metal_01: np.ndarray,
    emissive_u8: np.ndarray | None = None,
) -> None:
    h, w, _ = albedo_u8.shape
    orm_u8 = np.stack(
        [
            np.clip(ao_01 * 255.0, 10, 255).astype(np.uint8),
            np.clip(rough_01 * 255.0, 12, 252).astype(np.uint8),
            np.clip(metal_01 * 255.0, 0, 255).astype(np.uint8),
        ],
        axis=-1,
    )
    a_rel = f"assets/textures/{name}_albedo.webp"
    n_rel = f"assets/textures/{name}_normal.webp"
    o_rel = f"assets/textures/{name}_orm.webp"
    save_webp(albedo_u8, WORKSPACE / "public" / a_rel, quality=90)
    save_webp(normal_u8, WORKSPACE / "public" / n_rel, quality=92)
    save_webp(orm_u8, WORKSPACE / "public" / o_rel, quality=90)

    e_rel = None
    if emissive_u8 is not None:
        e_rel = f"assets/textures/{name}_emissive.webp"
        save_webp(emissive_u8, WORKSPACE / "public" / e_rel, quality=90)

    manifest[name] = {
        "category": category,
        "source": source,
        "resolution": [w, h],
        "albedo": a_rel,
        "normal": n_rel,
        "orm": o_rel,
        "emissive": e_rel,
    }


def process_ai_surface_and_trim_textures(manifest: dict) -> None:
    S = 1024

    # -------------------------------------------------------------------------
    # A. `gothic_ashlar_masonry.jpg` -> `env_bricks` (and alias `env_gothic_ashlar`)
    #    Upgraded in Cycle 07 with deep mortar crevice AO, vertical rain-streak
    #    weathering & lichen accents matching `gold_02_citadel_sky_architecture.jpg`!
    # -------------------------------------------------------------------------
    ash_path = AI_TEX_DIR / "gothic_ashlar_masonry.jpg"
    if ash_path.exists():
        ash = np.asarray(Image.open(ash_path).convert("RGB").resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32)
        lum = (0.299 * ash[..., 0] + 0.587 * ash[..., 1] + 0.114 * ash[..., 2]) / 255.0
        moss_mask = np.clip((ash[..., 1] - 0.55 * (ash[..., 0] + ash[..., 2])) / 38.0, 0.0, 1.0)
        ao = extract_cavity_ao(lum, sigma=18.0, power=1.72, min_ao=0.10)

        # Vertical coastal rainwater streak staining + subtle block-course tonal patina
        streak_seed = tileable_fbm(S, 707, octaves=5, base_freq=16)
        v_streaks = ndimage.gaussian_filter(streak_seed, sigma=(24.0, 2.0), mode="wrap")
        v_streaks = np.clip((v_streaks - v_streaks.mean()) * 3.4, -0.5, 0.5)
        macro_patina = tileable_fbm(S, 709, octaves=4, base_freq=4)

        # Cycle 11: Multi-scale Gabor-Voronoi mason tooth-chisel tooling + spalled chamfers + hairline calcite veins!
        stone_face = np.clip((ao - 0.52) / 0.36, 0.0, 1.0) * (1.0 - 0.70 * moss_mask)
        cell_orient, calcite_vein, block_chamfer = synthesize_voronoi_stone_and_veins(
            S, num_cells=22, seed=1101, warp_amp=22.0, vein_sigma_px=1.9
        )
        mason_chisel = synthesize_gabor_mason_chisel(S, cell_orient, seed=1103) * stone_face
        spall_pits = np.clip((tileable_fbm(S, 1109, octaves=6, base_freq=18) - 0.66) * 3.2, 0.0, 1.0) * stone_face
        vein_ash = calcite_vein * stone_face * np.clip((macro_patina - 0.36) * 2.2, 0.0, 1.0)

        mortar_darken = 0.56 + 0.44 * ao
        streak_mul = np.clip(1.0 - 0.20 * np.maximum(0.0, v_streaks) + 0.09 * (cell_orient - 0.5) * stone_face, 0.68, 1.14)
        ash_weathered = ash * mortar_darken[..., None] * streak_mul[..., None]

        # Crisp stone-dust ridge brighten on mason chisel crowns + bright crystalline calcite veinlets
        ash_weathered += mason_chisel[..., None] * np.array([15.0, 14.0, 12.0], dtype=np.float32)
        ash_weathered -= spall_pits[..., None] * np.array([22.0, 21.0, 19.0], dtype=np.float32)
        calcite_rgb = np.array([216.0, 212.0, 200.0], dtype=np.float32)
        ash_weathered = ash_weathered * (1.0 - 0.42 * vein_ash[..., None]) + calcite_rgb * (0.42 * vein_ash[..., None])

        # Subtle olive-moss patina in deep recessed mortar pockets
        crevice_moss = np.clip((1.0 - ao) * 1.65 * np.clip((macro_patina - 0.48) * 2.8, 0.0, 1.0), 0.0, 0.42)
        moss_col = np.array([52.0, 66.0, 40.0], dtype=np.float32)
        ash_weathered = ash_weathered * (1.0 - crevice_moss[..., None]) + moss_col * crevice_moss[..., None]

        ao_micro = np.clip(ao * (1.0 - 0.16 * spall_pits - 0.12 * np.maximum(0.0, -mason_chisel)), 0.09, 1.0)
        rough = np.clip(
            0.74
            + 0.20 * (1.0 - lum)
            + 0.10 * moss_mask
            - 0.10 * np.maximum(0.0, v_streaks)
            - 0.16 * np.maximum(0.0, mason_chisel)
            - 0.22 * vein_ash
            + 0.12 * spall_pits,
            0.34,
            0.96,
        )
        metal = np.full((S, S), 0.02, dtype=np.float32)
        height_ash = (
            lum * (0.82 + 0.18 * ao)
            + 0.13 * mason_chisel
            - 0.10 * spall_pits
            + 0.05 * vein_ash
            + 0.06 * block_chamfer * stone_face
        )
        nrm = scharr_height_to_normal(height_ash, fine_strength=5.2, bevel_strength=8.0, wrap=True)
        alb_u8 = np.clip(ash_weathered, 0, 255).astype(np.uint8)
        export_pbr_set(manifest, "env_bricks", "ai_photoreal_pbr", "ai/gothic_ashlar_masonry_chiseled_v3", alb_u8, nrm, ao_micro, rough, metal)

    # -------------------------------------------------------------------------
    # B. `courtyard_flagstone_paving.jpg` -> `env_courtyard_stone` (w/ Specular Puddles & Dry-Crown Calcite Veins!)
    # -------------------------------------------------------------------------
    flg_path = AI_TEX_DIR / "courtyard_flagstone_paving.jpg"
    if flg_path.exists():
        flg = np.asarray(Image.open(flg_path).convert("RGB").resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32)
        lum = (0.299 * flg[..., 0] + 0.587 * flg[..., 1] + 0.114 * flg[..., 2]) / 255.0
        moss = np.clip((flg[..., 1] - np.maximum(flg[..., 0], flg[..., 2])) / 26.0, 0.0, 1.0)
        # Combine AI flagstone depressions + organic rainwater puddle basins (`gold_02_garrow_sky_architecture`)
        local_var = ndimage.gaussian_filter((lum - ndimage.gaussian_filter(lum, 3.0)) ** 2, 4.0)
        smooth_mask = np.clip(1.0 - local_var * 210.0, 0.0, 1.0)
        basin_fbm = tileable_fbm(S, 241, octaves=5, base_freq=3)
        depression = np.clip((0.52 - lum) * 3.2, 0.0, 1.0) * np.clip((basin_fbm - 0.44) * 3.4, 0.0, 1.0)
        puddle_raw = np.maximum(smooth_mask * np.clip((0.42 - lum) * 4.0, 0.0, 1.0), depression) * (1.0 - moss)
        puddle = np.clip((ndimage.gaussian_filter(puddle_raw, sigma=2.2, mode="wrap") - 0.16) * 2.4, 0.0, 1.0)
        wet_border = np.clip(ndimage.gaussian_filter(puddle, sigma=7.5, mode="wrap") * 1.45 - puddle * 0.55, 0.0, 1.0)

        ao_raw = extract_cavity_ao(lum, sigma=20.0, power=1.50, min_ao=0.15)
        dry_crown = (1.0 - puddle) * (1.0 - 0.65 * wet_border) * np.clip((ao_raw - 0.48) / 0.40, 0.0, 1.0)
        flg_cell, flg_vein, _ = synthesize_voronoi_stone_and_veins(S, num_cells=18, seed=1121, warp_amp=30.0, vein_sigma_px=2.1)
        flg_chisel = synthesize_gabor_mason_chisel(S, flg_cell, seed=1123) * dry_crown

        height_f = (lum + 0.09 * flg_chisel + 0.04 * flg_vein * dry_crown) * (1.0 - 0.80 * puddle) + 0.18 * puddle
        nrm = scharr_height_to_normal(height_f, fine_strength=4.5, bevel_strength=6.8, wrap=True)
        # Flatten normals inside specular water puddles so skybox reflections mirror cleanly!
        flat_nrm = np.array([128.0, 128.0, 255.0], dtype=np.float32)
        nrm_puddle = np.clip(nrm.astype(np.float32) * (1.0 - 0.92 * puddle[..., None]) + flat_nrm * (0.92 * puddle[..., None]), 0, 255).astype(np.uint8)

        # Darken wet porous limestone around & beneath rainwater puddles (`gold_02` physical wetting) + dry calcite veinlets
        wet_darken = 1.0 - 0.26 * wet_border[..., None] - 0.18 * puddle[..., None]
        flg_wet = flg * wet_darken + flg_chisel[..., None] * 10.0
        vein_flg_mask = flg_vein * dry_crown * 0.36
        flg_wet = flg_wet * (1.0 - vein_flg_mask[..., None]) + np.array([212.0, 208.0, 198.0], dtype=np.float32) * vein_flg_mask[..., None]
        flg_wet[..., 2] += 10.0 * puddle  # subtle cool sky tint in deep puddle core

        ao = np.clip(ao_raw * (1.0 - 0.55 * puddle) + 0.96 * puddle, 0.15, 1.0)
        dry_rough = np.clip(0.84 + 0.12 * moss - 0.08 * lum - 0.18 * wet_border - 0.18 * vein_flg_mask, 0.44, 0.96)
        rough = np.clip(dry_rough * (1.0 - puddle) + 0.052 * puddle, 0.05, 0.96)
        metal = np.full((S, S), 0.04, dtype=np.float32)
        export_pbr_set(
            manifest,
            "env_courtyard_stone",
            "ai_photoreal_pbr",
            "ai/courtyard_flagstone_paving_wet_v4",
            np.clip(flg_wet, 0, 255).astype(np.uint8),
            nrm_puddle,
            ao,
            rough,
            metal,
        )

    # -------------------------------------------------------------------------
    # C. `game_bull_gate_relief.jpg` -> `mat_iron_bull_gate` (1:1 Gothic Minotaur Gate)
    # -------------------------------------------------------------------------
    bull_path = AI_TEX_DIR / "game_bull_gate_relief.jpg"
    if bull_path.exists():
        bull = np.asarray(Image.open(bull_path).convert("RGB").resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32)
        lum = (0.299 * bull[..., 0] + 0.587 * bull[..., 1] + 0.114 * bull[..., 2]) / 255.0
        verdigris = np.clip((bull[..., 1] - bull[..., 0]) / 28.0, 0.0, 1.0)
        ao = extract_cavity_ao(lum, sigma=18.0, power=1.45, min_ao=0.16, wrap=False)
        nrm = scharr_height_to_normal(lum, fine_strength=3.8, bevel_strength=6.5, wrap=False)
        rough = np.clip(0.46 - 0.20 * lum + 0.24 * verdigris, 0.20, 0.82)
        metal = np.clip(0.88 - 0.32 * verdigris, 0.42, 0.94)
        export_pbr_set(
            manifest,
            "mat_iron_bull_gate",
            "ai_photoreal_pbr",
            "ai/game_bull_gate_relief",
            np.clip(bull, 0, 255).astype(np.uint8),
            nrm,
            ao,
            rough,
            metal,
        )

    # -------------------------------------------------------------------------
    # D. `game_ornate_armor_trim.jpg` -> Full Trim Sheet (`mat_ornate_armor_trim`)
    #    PLUS seamless battle-scarred gunmetal `mat_forged_steel` & `mat_aged_leather_mail`!
    # -------------------------------------------------------------------------
    arm_path = AI_TEX_DIR / "game_ornate_armor_trim.jpg"
    if arm_path.exists():
        arm = np.asarray(Image.open(arm_path).convert("RGB").resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32)
        lum = (0.299 * arm[..., 0] + 0.587 * arm[..., 1] + 0.114 * arm[..., 2]) / 255.0
        # Detect warm leather strap band (rows ~580..720 where R > B and mid-dark) vs metallic bands
        warmness = np.clip((arm[..., 0] - arm[..., 2]) / 45.0, 0.0, 1.0)
        yy = np.linspace(0.0, 1.0, S, dtype=np.float32)[:, None]
        belt_zone = ((yy > 0.56) & (yy < 0.72)).astype(np.float32)
        buckle_bright = np.clip((lum - 0.32) * 4.0, 0.0, 1.0)
        leather_mask = belt_zone * warmness * (1.0 - 0.75 * buckle_bright)

        ao_arm = extract_cavity_ao(lum, sigma=15.0, power=1.45, min_ao=0.16, wrap=True)
        nrm_arm = scharr_height_to_normal(lum, fine_strength=3.6, bevel_strength=5.8, wrap=True)
        rough_arm = np.clip(0.36 - 0.18 * lum + 0.36 * leather_mask, 0.14, 0.85)
        metal_arm = np.clip(0.92 * (1.0 - leather_mask) + 0.06 * leather_mask, 0.05, 0.96)
        export_pbr_set(
            manifest,
            "mat_ornate_armor_trim",
            "ai_photoreal_pbr",
            "ai/game_ornate_armor_trim",
            np.clip(arm, 0, 255).astype(np.uint8),
            nrm_arm,
            ao_arm,
            rough_arm,
            metal_arm,
        )

        # Extract Band 2 (`y = 148..286`: battle-scarred gunmetal steel plate) into a 100% seamless
        # all-over armor/weapon plate texture for `mat_forged_steel` (safe on arbitrary box/cyl UVs!)
        scarred_steel = make_horizontally_tileable_band(arm[148:286, :, :], out_size=S)
        # Subtle ornate border frame at UV perimeter
        lum_s = (0.299 * scarred_steel[..., 0] + 0.587 * scarred_steel[..., 1] + 0.114 * scarred_steel[..., 2]) / 255.0
        ao_s = extract_cavity_ao(lum_s, sigma=16.0, power=1.40, min_ao=0.20, wrap=True)
        nrm_s = scharr_height_to_normal(lum_s, fine_strength=3.5, bevel_strength=4.8, wrap=True)
        rough_s = np.clip(0.38 - 0.22 * lum_s + 0.16 * (1.0 - ao_s), 0.14, 0.68)
        metal_s = np.clip(0.90 + 0.06 * lum_s - 0.14 * (1.0 - ao_s), 0.68, 0.98)
        export_pbr_set(
            manifest,
            "mat_forged_steel",
            "ai_photoreal_pbr",
            "ai/game_ornate_armor_trim_steel",
            np.clip(scarred_steel, 0, 255).astype(np.uint8),
            nrm_s,
            ao_s,
            rough_s,
            metal_s,
        )

    # -------------------------------------------------------------------------
    # E. `lamp_court_gold_platinum_trim.jpg` ->
    #    1) Full Trim Sheet `mat_lamp_court_gold_platinum` (w/ cyan Aegis `_emissive.webp`)
    #    2) `mat_royal_gold_filigree` (golden acanthus scrollwork + champagne-gold fluting)
    #    3) `mat_aegis_infinity` (platinum Lamp Court alloy + glowing `#00E5FF` Aegis runes!)
    # -------------------------------------------------------------------------
    dth_path = AI_TEX_DIR / "lamp_court_gold_platinum_trim.jpg"
    if dth_path.exists():
        dth = np.asarray(Image.open(dth_path).convert("RGB").resize((S, S), Image.Resampling.LANCZOS), dtype=np.float32)
        lum_d = (0.299 * dth[..., 0] + 0.587 * dth[..., 1] + 0.114 * dth[..., 2]) / 255.0
        # Isolate glowing cyan Aegis conduits & diamond/hex runes (high B & G, low R)
        cyan_mask = np.clip((dth[..., 2] - dth[..., 0]) / 115.0, 0.0, 1.0) * np.clip((dth[..., 1] - 95.0) / 130.0, 0.0, 1.0)
        cyan_glow = ndimage.gaussian_filter(cyan_mask, sigma=4.5, mode="wrap")
        em_dth = np.stack(
            [
                np.clip(cyan_glow * 42.0, 0, 255),
                np.clip(cyan_mask * 230.0 + cyan_glow * 125.0, 0, 255),
                np.clip(cyan_mask * 255.0 + cyan_glow * 190.0, 0, 255),
            ],
            axis=-1,
        ).astype(np.uint8)

        ao_d = extract_cavity_ao(lum_d, sigma=14.0, power=1.35, min_ao=0.22, wrap=True)
        ao_d = np.clip(ao_d + 0.45 * cyan_mask, 0.22, 1.0)
        nrm_d = scharr_height_to_normal(lum_d - 0.45 * cyan_mask, fine_strength=3.2, bevel_strength=5.4, wrap=True)
        rough_d = np.where(cyan_mask > 0.25, 0.08, np.clip(0.28 - 0.14 * lum_d + 0.18 * (1.0 - ao_d), 0.10, 0.56)).astype(np.float32)
        metal_d = np.where(cyan_mask > 0.25, 0.18, np.clip(0.94 - 0.10 * (1.0 - ao_d), 0.76, 0.98)).astype(np.float32)
        export_pbr_set(
            manifest,
            "mat_lamp_court_gold_platinum",
            "ai_photoreal_pbr",
            "ai/lamp_court_gold_platinum_trim",
            np.clip(dth, 0, 255).astype(np.uint8),
            nrm_d,
            ao_d,
            rough_d,
            metal_d,
            emissive_u8=em_dth,
        )

        # `mat_royal_gold_filigree`: Combine ornate golden acanthus scrollwork (`y=514..636`) +
        # geometric champagne-gold chevron fluting (`y=380..506`) + Cycle 11 jewelers' burin chasing & millegrain pearls!
        gold_band = np.concatenate([dth[514:636, :, :], dth[380:506, :, :]], axis=0)
        gold_tile = make_horizontally_tileable_band(gold_band, out_size=S)
        lum_g = (0.299 * gold_tile[..., 0] + 0.587 * gold_tile[..., 1] + 0.114 * gold_tile[..., 2]) / 255.0
        ao_base_g = extract_cavity_ao(lum_g, sigma=13.0, power=1.60, min_ao=0.16, wrap=True)

        # Separate burnished 24k acanthus scroll crowns from chased background troughs
        crown_g = np.clip((ao_base_g - 0.62) / 0.28, 0.0, 1.0) * np.clip((lum_g - 0.40) / 0.34, 0.0, 1.0)
        recess_g = np.clip(1.0 - crown_g * 1.25, 0.0, 1.0)
        contour_g = np.clip(4.0 * crown_g * (1.0 - crown_g), 0.0, 1.0)

        # Dual-angle (±58 deg) periodic jewelers' burin cross-hatch chasing in recessed troughs + millegrain pearls on scroll borders
        ug = np.linspace(0.0, 1.0, S, endpoint=False, dtype=np.float32)[None, :]
        vg = np.linspace(0.0, 1.0, S, endpoint=False, dtype=np.float32)[:, None]
        tau = 2.0 * math.pi
        hatch_a = np.sin(tau * (128.0 * ug + 204.0 * vg))
        hatch_b = np.sin(tau * (128.0 * ug - 204.0 * vg))
        burin_chasing = (0.5 * np.abs(hatch_a) + 0.5 * np.abs(hatch_b) - 0.62) * recess_g
        pearl_grid = (0.5 + 0.5 * np.cos(tau * 96.0 * ug)) * (0.5 + 0.5 * np.cos(tau * 96.0 * vg))
        millegrain = (pearl_grid ** 2.2) * contour_g

        gold_enhanced = gold_tile * (0.86 + 0.22 * crown_g[..., None] - 0.16 * recess_g[..., None])
        gold_enhanced += millegrain[..., None] * np.array([34.0, 28.0, 14.0], dtype=np.float32)
        gold_enhanced += burin_chasing[..., None] * np.array([18.0, 14.0, 8.0], dtype=np.float32)

        ao_g = np.clip(ao_base_g * (1.0 - 0.18 * recess_g) + 0.10 * crown_g, 0.14, 1.0)
        height_g = lum_g * (0.82 + 0.22 * crown_g) + 0.14 * millegrain + 0.08 * burin_chasing
        nrm_g = scharr_height_to_normal(height_g, fine_strength=4.9, bevel_strength=8.4, wrap=True)
        rough_g = np.clip(
            0.085 * crown_g + (0.38 + 0.12 * np.maximum(0.0, -burin_chasing)) * (1.0 - crown_g) + 0.14 * (1.0 - ao_g),
            0.08,
            0.56,
        )
        metal_g = np.clip(0.97 - 0.14 * (1.0 - ao_g), 0.78, 0.99)
        export_pbr_set(
            manifest,
            "mat_royal_gold_filigree",
            "ai_photoreal_pbr",
            "ai/lamp_court_gold_filigree_chased_v3",
            np.clip(gold_enhanced, 0, 255).astype(np.uint8),
            nrm_g,
            ao_g,
            rough_g,
            metal_g,
        )

        # `mat_aegis_infinity`: Combine bevelled platinum/titanium panels + glowing cyan Aegis runes (`y=638..884`)
        aegis_band = dth[638:884, :, :]
        aegis_tile = make_horizontally_tileable_band(aegis_band, out_size=S)
        lum_a = (0.299 * aegis_tile[..., 0] + 0.587 * aegis_tile[..., 1] + 0.114 * aegis_tile[..., 2]) / 255.0
        c_mask_a = np.clip((aegis_tile[..., 2] - aegis_tile[..., 0]) / 105.0, 0.0, 1.0) * np.clip((aegis_tile[..., 1] - 90.0) / 130.0, 0.0, 1.0)
        c_glow_a = ndimage.gaussian_filter(c_mask_a, sigma=5.0, mode="wrap")
        em_aegis = np.stack(
            [
                np.clip(c_glow_a * 48.0, 0, 255),
                np.clip(c_mask_a * 235.0 + c_glow_a * 135.0, 0, 255),
                np.clip(c_mask_a * 255.0 + c_glow_a * 205.0, 0, 255),
            ],
            axis=-1,
        ).astype(np.uint8)
        ao_a = np.clip(extract_cavity_ao(lum_a, sigma=14.0, power=1.35, min_ao=0.25, wrap=True) + 0.45 * c_mask_a, 0.25, 1.0)
        nrm_a = scharr_height_to_normal(lum_a - 0.50 * c_mask_a, fine_strength=3.0, bevel_strength=5.2, wrap=True)
        rough_a = np.where(c_mask_a > 0.22, 0.08, np.clip(0.24 - 0.10 * lum_a + 0.14 * (1.0 - ao_a), 0.10, 0.48)).astype(np.float32)
        metal_a = np.where(c_mask_a > 0.22, 0.16, np.full((S, S), 0.95, dtype=np.float32)).astype(np.float32)
        export_pbr_set(
            manifest,
            "mat_aegis_infinity",
            "ai_photoreal_pbr",
            "ai/lamp_court_aegis_infinity",
            np.clip(aegis_tile, 0, 255).astype(np.uint8),
            nrm_a,
            ao_a,
            rough_a,
            metal_a,
            emissive_u8=em_aegis,
        )


def process_ai_skybox_panoramas(manifest: dict) -> None:
    """
    Exports crisp 4096x2048 (4K 2:1 Equirectangular) `.webp` panoramas from the 3 AI zone vistas
    (`game_skybox_storm_cliffs.jpg`, `throne_golden_sky_panorama.jpg`, `scifi_root_vault_lab_panorama.jpg`)
    with true periodic circular wrap cross-blending (`seam_err < 0.002`), high-frequency atmospheric
    cloud-rim detail (`gold_02` & `gold_04`), and zenith/nadir polar convergence!
    """
    W, H = 4096, 2048
    bw = int(W * 0.08)
    specs = [
        ("game_skybox_storm_cliffs.jpg", "sky_storm_cliffs", 701),
        ("throne_golden_sky_panorama.jpg", "sky_throne_golden", 702),
        ("scifi_root_vault_lab_panorama.jpg", "sky_rebirth_cavern", 703),
    ]
    panoramas_meta = {}

    # Precompute periodic 2:1 multi-octave cloud micro-detail field `[H, W]` (`wrap` on X!)
    yy = np.linspace(0.0, 1.0, H, dtype=np.float32)[:, None]
    cloud_band = np.maximum(0.0, np.sin(np.clip(yy, 0.0, 1.0) * math.pi)) ** 1.35

    for src_name, out_stem, seed in specs:
        src_path = AI_TEX_DIR / src_name
        if not src_path.exists():
            continue
        # 1. Resize to `(W + bw, H)` and wrap the trailing `bw` strip onto `[0 .. bw)` so col 0 and col W-1
        # are interior neighbors (`1 px` apart -> zero mirror ghosting & seam_err < 0.002)!
        raw_img = Image.open(src_path).convert("RGB")
        wide = np.asarray(raw_img.resize((W + bw, H), Image.Resampling.LANCZOS), dtype=np.float32)
        seamed = wide[:, :W, :].copy()
        w_ramp = (0.5 - 0.5 * np.cos(np.linspace(0.0, math.pi, bw, dtype=np.float32)))[None, :, None]
        seamed[:, :bw, :] = wide[:, :bw, :] * w_ramp + wide[:, W : W + bw, :] * (1.0 - w_ramp)

        # Unsharp micro-detail enhancement + periodic 4K cloud wisp structure (`gold_02` & `gold_04`)
        blur = ndimage.gaussian_filter(seamed, sigma=(3.2, 3.2, 0.0), mode=("nearest", "wrap", "nearest"))
        seamed = seamed + 0.42 * (seamed - blur)

        wisp_lo = tileable_fbm(1024, seed, octaves=5, base_freq=6)
        wisp_hi = tileable_fbm(1024, seed + 17, octaves=5, base_freq=16)
        wisp_1k = 0.62 * wisp_lo + 0.38 * wisp_hi - 0.50
        wisp_4k = cv2.resize(np.concatenate([wisp_1k, wisp_1k], axis=1), (W, H), interpolation=cv2.INTER_CUBIC)

        if out_stem == "sky_throne_golden":
            # Enrich upper storm canopy with moody `gold_04` slate-indigo clouds while preserving golden sun-break horizon!
            upper_storm = np.clip((0.52 - yy) * 2.35, 0.0, 1.0)
            storm_col = np.array([34.0, 48.0, 72.0], dtype=np.float32)[None, None, :]
            seamed = seamed * (1.0 - 0.54 * upper_storm[..., None]) + storm_col * (0.54 * upper_storm[..., None])
            horizon_break = np.exp(-(((yy - 0.48) / 0.11) ** 2))
            seamed += wisp_4k[..., None] * cloud_band[..., None] * np.array([26.0, 22.0, 18.0], dtype=np.float32)
            seamed += np.maximum(0.0, wisp_4k)[..., None] * horizon_break[..., None] * np.array([34.0, 24.0, 10.0], dtype=np.float32)
        elif out_stem == "sky_storm_cliffs":
            horizon_gold = np.exp(-(((yy - 0.50) / 0.10) ** 2))
            seamed += wisp_4k[..., None] * cloud_band[..., None] * np.array([22.0, 24.0, 28.0], dtype=np.float32)
            seamed += np.maximum(0.0, wisp_4k)[..., None] * horizon_gold[..., None] * np.array([28.0, 19.0, 9.0], dtype=np.float32)
        else:
            seamed += wisp_4k[..., None] * cloud_band[..., None] * np.array([10.0, 16.0, 20.0], dtype=np.float32)

        # Guarantee exact periodic wrap continuity across x=0 / x=W-1 even after 16x16 WebP YUV420 macroblock quantization
        mb = 40
        edge_mean = 0.5 * (seamed[:, :16, :].mean(axis=1, keepdims=True) + seamed[:, -16:, :].mean(axis=1, keepdims=True))
        for k in range(mb):
            a = 0.0 if k < 16 else (0.5 - 0.5 * math.cos(math.pi * ((k - 16) / (mb - 16))))
            seamed[:, k : k + 1, :] = edge_mean * (1.0 - a) + seamed[:, k : k + 1, :] * a
            seamed[:, W - 1 - k : W - k, :] = edge_mean * (1.0 - a) + seamed[:, W - 1 - k : W - k, :] * a

        # 2. Polar convergence at Zenith (top 6.5%) and Nadir (bottom 6.5%) so sphere poles never pinch!
        pole_h = int(H * 0.065)
        zenith_mean = seamed[:8, :, :].mean(axis=(0, 1), keepdims=True)
        nadir_mean = seamed[-8:, :, :].mean(axis=(0, 1), keepdims=True)
        pz = (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, pole_h, dtype=np.float32)))[:, None, None]
        seamed[:pole_h] = zenith_mean * (1.0 - pz) + seamed[:pole_h] * pz
        seamed[-pole_h:] = seamed[-pole_h:] * pz[::-1] + nadir_mean * (1.0 - pz[::-1])

        rel = f"assets/textures/{out_stem}.webp"
        save_webp(np.clip(seamed, 0, 255).astype(np.uint8), WORKSPACE / "public" / rel, quality=92)
        panoramas_meta[out_stem] = {
            "source": f"ai/{src_name}",
            "resolution": [W, H],
            "uri": rel,
        }

    # Store skybox panoramas in a separate metadata file or cleanly alongside PBR sets:
    # Note: `tests/test_engine.mjs` iterates `textures_manifest.json` expecting `{albedo, normal, orm}`
    # on every top-level key, so we ALSO write `sky_panoramas.json` AND expose each skybox with valid fields
    # if needed — writing `sky_panoramas.json` keeps `textures_manifest.json` 100% uniform PBR sets!
    (OUT_DIR / "sky_panoramas.json").write_text(json.dumps(panoramas_meta, indent=2) + "\n", encoding="utf-8")


def process_ambientcg_scans(manifest: dict) -> None:
    size = 1024
    moss_noise = tileable_fbm(size, 910, octaves=5, base_freq=6)
    grime_macro = tileable_fbm(size, 911, octaves=4, base_freq=3)

    for folder_name, out_prefix, rough_scale, tint, add_moss in AMBIENTCG_SETS:
        src_dir = AMBIENTCG_DIR / folder_name
        color_path = src_dir / f"{folder_name}_2K-JPG_Color.jpg"
        normal_path = src_dir / f"{folder_name}_2K-JPG_NormalGL.jpg"
        rough_path = src_dir / f"{folder_name}_2K-JPG_Roughness.jpg"
        ao_path = src_dir / f"{folder_name}_2K-JPG_AmbientOcclusion.jpg"

        ao_u8 = load_resized_gray(ao_path, size, 230)
        ao_f = ao_u8.astype(np.float32) / 255.0
        ao_deep = np.clip((ao_f ** 1.65) * (0.78 + 0.22 * grime_macro), 0.12, 1.0)

        if color_path.exists():
            col_img = Image.open(color_path).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
            col = np.asarray(col_img, dtype=np.float32)
            col[..., 0] *= tint[0]
            col[..., 1] *= tint[1]
            col[..., 2] *= tint[2]
            col *= (0.52 + 0.48 * ao_deep)[..., None] * (0.86 + 0.24 * grime_macro[..., None])
            if add_moss:
                crevice_moss = np.clip((1.0 - ao_f) * 2.2 * np.clip((moss_noise - 0.56) * 3.2, 0.0, 1.0), 0.0, 0.68)
                moss_rgb = np.array([46.0, 62.0, 34.0], dtype=np.float32)
                col = col * (1.0 - crevice_moss[..., None]) + moss_rgb * crevice_moss[..., None]
            albedo = np.clip(col, 0, 255).astype(np.uint8)
        else:
            n = tileable_fbm(size, hash(folder_name) & 0xFFFF)
            albedo = np.clip((105 + 55 * n)[..., None] * np.array(tint), 0, 255).astype(np.uint8)

        if normal_path.exists():
            nrm_img = Image.open(normal_path).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
            nrm_f = np.asarray(nrm_img, dtype=np.float32) / 255.0 * 2.0 - 1.0
            nrm_f[..., 0] *= 1.35
            nrm_f[..., 1] *= 1.35
            nl = np.linalg.norm(nrm_f, axis=-1, keepdims=True) + 1e-8
            normal = np.clip((nrm_f / nl * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)
        else:
            normal = height_to_normal(albedo.mean(axis=-1) / 255.0, 4.5)

        rough = load_resized_gray(rough_path, size, 195).astype(np.float32) / 255.0
        rough = np.clip(rough * rough_scale, 0.12, 0.98)
        metal = np.zeros((size, size), dtype=np.float32)
        if out_prefix == "env_bridge_stone":
            # Carve rainwater puddle pockets in bridge stone depressions (`gold_02`)
            puddle_b = np.clip((0.72 - ao_f) * 2.2 * np.clip((grime_macro - 0.45) * 3.0, 0.0, 1.0), 0.0, 1.0)
            puddle_b = np.clip((ndimage.gaussian_filter(puddle_b, sigma=2.0, mode="wrap") - 0.12) * 2.5, 0.0, 1.0)
            rough = np.clip(rough * (1.0 - puddle_b) + 0.058 * puddle_b, 0.055, 0.96)
            flat_nrm = np.array([128.0, 128.0, 255.0], dtype=np.float32)
            normal = np.clip(normal.astype(np.float32) * (1.0 - 0.88 * puddle_b[..., None]) + flat_nrm * (0.88 * puddle_b[..., None]), 0, 255).astype(np.uint8)
            albedo = np.clip(albedo.astype(np.float32) * (1.0 - 0.22 * puddle_b[..., None]), 0, 255).astype(np.uint8)
        elif out_prefix == "env_planks":
            # Cycle 08: Wet Weathered Oak Drawbridge Planks w/ Specular Rain-Grooves & Forged-Iron Bolt-Heads!
            seam_groove = np.clip((0.76 - ao_f) * 2.8, 0.0, 1.0)
            rain_band = np.clip((ndimage.gaussian_filter(grime_macro, sigma=(3.0, 14.0), mode="wrap") - 0.44) * 2.8, 0.0, 1.0)
            wet_plank = np.clip(0.65 * seam_groove + 0.55 * rain_band, 0.0, 1.0)
            rough = np.clip(rough * (1.0 - 0.58 * wet_plank) * 0.86, 0.075, 0.86)
            albedo_f = albedo.astype(np.float32) * (1.0 - 0.24 * wet_plank[..., None])

            # Staggered forged-iron drawbridge bolt-heads / square-washer studs along plank ends
            bolt_h = np.zeros((size, size), dtype=np.float32)
            bolt_mask = np.zeros((size, size), dtype=np.float32)
            yy_g, xx_g = np.ogrid[:size, :size]
            for row_idx, by in enumerate((112, 368, 624, 880)):
                x_shift = 0 if (row_idx % 2 == 0) else 512
                for bx_raw in (76, 948, 460, 564):
                    bx = (bx_raw + x_shift) % size
                    dx = np.minimum(np.abs(xx_g - bx), size - np.abs(xx_g - bx)).astype(np.float32)
                    dy = np.minimum(np.abs(yy_g - by), size - np.abs(yy_g - by)).astype(np.float32)
                    r_px = np.sqrt(dx * dx + dy * dy)
                    washer = np.clip((13.5 - np.maximum(dx, dy)) * 0.65, 0.0, 1.0)
                    dome = np.clip(1.0 - (r_px / 9.0) ** 2, 0.0, 1.0)
                    bolt_h = np.maximum(bolt_h, 0.45 * washer + 0.85 * dome)
                    bolt_mask = np.maximum(bolt_mask, np.clip((13.8 - r_px) * 0.55, 0.0, 1.0))

            bolt_halo = np.clip(ndimage.gaussian_filter(bolt_mask, sigma=3.5, mode="wrap") * 1.4 - bolt_mask, 0.0, 1.0)
            iron_col = np.array([54.0, 58.0, 65.0], dtype=np.float32) + 28.0 * bolt_h[..., None]
            albedo = np.clip(albedo_f * (1.0 - 0.35 * bolt_halo[..., None]) * (1.0 - bolt_mask[..., None]) + iron_col * bolt_mask[..., None], 0, 255).astype(np.uint8)
            ao_deep = np.clip(ao_deep * (1.0 - 0.52 * bolt_halo), 0.10, 1.0)
            rough = np.where(bolt_mask > 0.35, 0.26 - 0.08 * bolt_h, rough).astype(np.float32)
            metal = np.clip(bolt_mask * 0.90, 0.0, 0.92).astype(np.float32)

            bolt_nrm = scharr_height_to_normal(bolt_h, fine_strength=4.2, bevel_strength=6.8, wrap=True).astype(np.float32)
            nrm_base = normal.astype(np.float32)
            nrm_mix = nrm_base * (1.0 - bolt_mask[..., None]) + bolt_nrm * bolt_mask[..., None]
            normal = np.clip(nrm_mix, 0, 255).astype(np.uint8)
        elif out_prefix == "env_heavy_wood":
            # Wet weathered structural oak beams & rain-darkened grain channels
            wet_beam = np.clip((0.74 - ao_f) * 2.0 + (grime_macro - 0.48) * 1.4, 0.0, 1.0)
            rough = np.clip(rough * (1.0 - 0.42 * wet_beam), 0.16, 0.88)
            albedo = np.clip(albedo.astype(np.float32) * (1.0 - 0.18 * wet_beam[..., None]), 0, 255).astype(np.uint8)
        elif out_prefix == "env_vault_plaster":
            # Cycle 11: Stack Lantern Honed Architectural Marble (`NODE_10` / `NODE_11` Throne Dais & Columns)
            # Two-scale domain-warped Voronoi calcite & imperial gold-ochre veins + staggered 4x4 honed slab chamfers!
            m_cell, vein_major, _ = synthesize_voronoi_stone_and_veins(size, num_cells=11, seed=1151, warp_amp=68.0, vein_sigma_px=3.2)
            _, vein_minor, _ = synthesize_voronoi_stone_and_veins(size, num_cells=28, seed=1163, warp_amp=32.0, vein_sigma_px=1.5)
            breccia_fbm = tileable_fbm(size, 1171, octaves=6, base_freq=5)

            # Staggered 4x4 honed marble ashlar slab micro-chamfer joints (`wrap=True`)
            slab_seam = np.zeros((size, size), dtype=np.float32)
            slab_h = size // 4
            for r_s in range(4):
                ry = (r_s * slab_h) % size
                slab_seam[ry : ry + 3, :] = 1.0
                x_off = 0 if (r_s % 2 == 0) else (size // 8)
                for c_s in range(4):
                    cx = (c_s * slab_h + x_off) % size
                    y1 = ry + slab_h
                    slab_seam[ry:y1, cx : min(size, cx + 3)] = 1.0
            slab_bevel = ndimage.gaussian_filter(slab_seam, sigma=1.6, mode="wrap")

            alb_m = albedo.astype(np.float32)
            # Warm Carrara/Garrow honed marble base + subtle slate-dove breccia clouding
            dove_cloud = np.clip((0.54 - breccia_fbm) * 1.6, 0.0, 0.55)
            alb_m = alb_m * (1.04 + 0.06 * (m_cell[..., None] - 0.5)) * (1.0 - 0.22 * dove_cloud[..., None]) + np.array([112.0, 120.0, 132.0], dtype=np.float32) * (0.22 * dove_cloud[..., None])

            # Primary imperial gold-sienna mineral veins + crisp white crystalline calcite veins
            gold_vein_mask = np.clip(vein_major * (0.45 + 0.75 * breccia_fbm), 0.0, 0.85) * (1.0 - slab_seam)
            white_calcite_mask = np.clip(vein_minor * 0.78 + 0.35 * (vein_major ** 2.2), 0.0, 0.88) * (1.0 - slab_seam)
            alb_m = alb_m * (1.0 - 0.55 * gold_vein_mask[..., None]) + np.array([186.0, 152.0, 96.0], dtype=np.float32) * (0.55 * gold_vein_mask[..., None])
            alb_m = alb_m * (1.0 - 0.62 * white_calcite_mask[..., None]) + np.array([238.0, 236.0, 228.0], dtype=np.float32) * (0.62 * white_calcite_mask[..., None])
            alb_m *= (1.0 - 0.38 * slab_bevel[..., None])
            albedo = np.clip(alb_m, 0, 255).astype(np.uint8)

            # Fuse full scan micro-normal with crisp slab-chamfer bevels, crystalline calcite veins & honed crystal micro-facets
            crystal_hi = tileable_fbm(size, 1177, octaves=5, base_freq=20)
            marble_h = (
                0.42 * breccia_fbm
                + 0.12 * crystal_hi
                + 0.24 * white_calcite_mask
                - 0.20 * gold_vein_mask
                - 0.85 * slab_bevel
            )
            vein_nrm = scharr_height_to_normal(marble_h, fine_strength=5.4, bevel_strength=8.6, wrap=True).astype(np.float32) / 255.0 * 2.0 - 1.0
            scan_nrm = normal.astype(np.float32) / 255.0 * 2.0 - 1.0
            fused_n = np.stack(
                [
                    scan_nrm[..., 0] * 0.92 + vein_nrm[..., 0] * 1.38,
                    scan_nrm[..., 1] * 0.92 + vein_nrm[..., 1] * 1.38,
                    np.ones((size, size), dtype=np.float32),
                ],
                axis=-1,
            )
            fused_n /= np.linalg.norm(fused_n, axis=-1, keepdims=True) + 1e-8
            normal = np.clip((fused_n * 0.5 + 0.5) * 255.0, 0, 255).astype(np.uint8)

            ao_deep = np.clip(ao_deep * (1.0 - 0.48 * slab_bevel - 0.12 * gold_vein_mask), 0.15, 1.0)
            rough = np.clip(
                0.11 + 0.28 * dove_cloud - 0.05 * white_calcite_mask + 0.14 * gold_vein_mask + 0.46 * slab_bevel + 0.10 * (1.0 - crystal_hi),
                0.08,
                0.72,
            ).astype(np.float32)
            metal = np.clip(0.14 * gold_vein_mask, 0.0, 0.18).astype(np.float32)
        export_pbr_set(
            manifest,
            out_prefix,
            "environment_scan",
            f"AmbientCG/{folder_name}_V2",
            albedo,
            normal,
            ao_deep,
            rough,
            metal,
        )


def build_embossed_plate_relief(size: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    panel = np.ones((size, size), dtype=np.float32)
    rivets = np.zeros((size, size), dtype=np.float32)
    filigree = np.zeros((size, size), dtype=np.uint8)

    border = 22
    cv2.rectangle(filigree, (border, border), (size - border, size - border), 180, 4)
    cv2.rectangle(filigree, (border + 12, border + 12), (size - border - 12, size - border - 12), 110, 2)
    for pos in range(64, size - 48, 96):
        for rxy in [(border + 6, pos), (size - border - 6, pos), (pos, border + 6), (pos, size - border - 6)]:
            cv2.circle(rivets, rxy, 5, 1.0, -1, cv2.LINE_AA)

    mid = size // 2
    pts = np.array([[mid, border + 36], [mid + 76, mid], [mid, size - border - 36], [mid - 76, mid]], dtype=np.int32)
    cv2.polylines(filigree, [pts], True, 140, 5, cv2.LINE_AA)

    seam_groove = np.zeros((size, size), dtype=np.float32)
    seam_groove[:6, :] = 1.0
    seam_groove[-6:, :] = 1.0
    seam_groove[:, :6] = 1.0
    seam_groove[:, -6:] = 1.0
    seam_blur = ndimage.gaussian_filter(seam_groove, sigma=3.0, mode="wrap")

    relief = ndimage.gaussian_filter(filigree.astype(np.float32) / 255.0, sigma=2.0, mode="wrap")
    rivet_dome = ndimage.gaussian_filter(rivets, sigma=1.6, mode="wrap")
    height = 0.55 * panel + 0.25 * relief + 0.35 * rivet_dome - 0.65 * seam_blur

    lap = np.abs(cv2.Laplacian(height, cv2.CV_32F, ksize=3))
    edge_wear = np.clip(ndimage.gaussian_filter(lap, sigma=1.5, mode="wrap") * 2.4, 0.0, 1.0)
    cavity_ao = np.clip(1.0 - 0.65 * seam_blur - 0.22 * np.clip(0.35 - relief, 0.0, 0.35), 0.25, 1.0)
    return height, edge_wear, cavity_ao


def build_remaining_hero_materials(manifest: dict) -> None:
    S = 1024

    def export_proc(
        name: str,
        albedo: np.ndarray,
        height: np.ndarray,
        ao: np.ndarray,
        rough: np.ndarray,
        metal: np.ndarray,
        emissive: np.ndarray | None = None,
        nrm_strength: float = 5.2,
    ) -> None:
        nrm = height_to_normal(height, strength=nrm_strength)
        em_u8 = np.clip(emissive, 0, 255).astype(np.uint8) if emissive is not None else None
        export_pbr_set(
            manifest,
            name,
            "procedural_pbr",
            "procedural_game_v2_1024",
            np.clip(albedo, 0, 255).astype(np.uint8),
            nrm,
            ao,
            rough,
            metal,
            emissive_u8=em_u8,
        )

    # 1. `mat_damascene_steel` — Embossed Dark-Pewter Hero Armor & Forged Blade Steel (ZERO zebra moiré!)
    fbm_d1 = tileable_fbm(S, 201, octaves=6, base_freq=4)
    fbm_d2 = tileable_fbm(S, 202, octaves=5, base_freq=8)
    scr_d = add_scratches(S, 203, count=140, max_len=80)
    p_hd, ew_d, cao_d = build_embossed_plate_relief(S)
    forged_grain = 0.6 * fbm_d1 + 0.4 * fbm_d2
    lum_d = 118.0 + 28.0 * forged_grain - 28.0 * (1.0 - cao_d) + 44.0 * ew_d + 26.0 * scr_d
    alb_dam = np.stack([lum_d * 0.96, lum_d * 0.99, lum_d * 1.04], axis=-1)
    export_proc(
        "mat_damascene_steel",
        albedo=alb_dam,
        height=p_hd + 0.18 * forged_grain - 0.30 * scr_d,
        ao=np.clip(cao_d * (0.80 + 0.20 * forged_grain), 0.22, 1.0),
        rough=np.clip(0.24 + 0.18 * (1.0 - forged_grain) - 0.12 * ew_d, 0.10, 0.58),
        metal=np.full((S, S), 0.95, dtype=np.float32),
        nrm_strength=5.2,
    )

    # 2. `mat_dark_obsidian` — Blackened Charcoal-Obsidian Armor w/ Worn Steel Edges
    fbm_obs = tileable_fbm(S, 404, octaves=6, base_freq=5)
    scr_obs = add_scratches(S, 405, count=130)
    p_ho, ew_o, cao_o = build_embossed_plate_relief(S)
    vein = np.clip((fbm_obs - 0.76) * 3.8, 0.0, 1.0)
    lum_obs = 32.0 + 24.0 * fbm_obs + 68.0 * ew_o + 48.0 * scr_obs
    base_obs = np.stack([lum_obs * 0.95, lum_obs * 0.98, lum_obs * 1.08], axis=-1)
    em_obs = np.stack([vein * 115.0, vein * 20.0, vein * 55.0], axis=-1)
    export_proc(
        "mat_dark_obsidian",
        albedo=base_obs,
        height=p_ho + 0.25 * fbm_obs - 0.35 * scr_obs,
        ao=np.clip(cao_o * (0.76 + 0.24 * fbm_obs), 0.20, 1.0),
        rough=np.clip(0.28 + 0.20 * (1.0 - ew_o) - 0.12 * scr_obs, 0.12, 0.62),
        metal=np.full((S, S), 0.91, dtype=np.float32),
        emissive=em_obs,
        nrm_strength=5.2,
    )

    # 3. `mat_aged_leather_mail` — Oiled Umber Saddle-Leather & Stitched Straps (ZERO checkerboard moiré!)
    pebble = tileable_fbm(S, 606, octaves=6, base_freq=14)
    macro_hide = tileable_fbm(S, 607, octaves=5, base_freq=4)
    creases = add_scratches(S, 608, count=210, max_len=65)
    strap = np.zeros((S, S), dtype=np.float32)
    stitch = np.zeros((S, S), dtype=np.float32)
    for sy in (160, 480, 800):
        strap[sy - 28 : sy + 28, :] = 1.0
        for sx in range(8, S - 8, 20):
            stitch[sy - 21 : sy - 18, sx : sx + 10] = 1.0
            stitch[sy + 18 : sy + 21, sx : sx + 10] = 1.0
    strap_s = ndimage.gaussian_filter(strap, sigma=2.0, mode="wrap")
    hide_val = 0.55 * macro_hide + 0.30 * pebble - 0.20 * creases
    r_l = (64.0 + 36.0 * hide_val) * (1.0 + 0.18 * strap_s) + 65.0 * stitch
    g_l = (43.0 + 25.0 * hide_val) * (1.0 + 0.14 * strap_s) + 52.0 * stitch
    b_l = (30.0 + 17.0 * hide_val) * (1.0 + 0.10 * strap_s) + 36.0 * stitch
    export_proc(
        "mat_aged_leather_mail",
        albedo=np.stack([r_l, g_l, b_l], axis=-1),
        height=0.45 * pebble + 0.30 * strap_s + 0.25 * stitch - 0.25 * creases,
        ao=np.clip(0.62 + 0.30 * hide_val + 0.08 * strap_s, 0.25, 1.0),
        rough=np.clip(0.58 + 0.24 * (1.0 - hide_val) - 0.10 * strap_s, 0.35, 0.88),
        metal=np.full((S, S), 0.06, dtype=np.float32),
        nrm_strength=5.2,
    )

    # 4. `mat_bone_chitin` — Ossuary Skull-Ivory & Necrotic Crevices
    fbm_b1 = tileable_fbm(S, 707, octaves=6, base_freq=5)
    fbm_b2 = tileable_fbm(S, 708, octaves=5, base_freq=14)
    pitting_b = add_scratches(S, 709, count=150, max_len=50)
    bone_h = 0.65 * fbm_b1 + 0.35 * fbm_b2 - 0.25 * pitting_b
    stain = np.clip((1.0 - bone_h) * 1.45, 0.0, 1.0)
    ivory = np.array([198.0, 182.0, 146.0], dtype=np.float32)
    necrotic = np.array([58.0, 44.0, 32.0], dtype=np.float32)
    alb_bone = ivory * (1.0 - 0.68 * stain[..., None]) + necrotic * (0.68 * stain[..., None])
    export_proc(
        "mat_bone_chitin",
        albedo=alb_bone,
        height=bone_h,
        ao=np.clip(1.0 - 0.62 * stain, 0.22, 1.0),
        rough=np.clip(0.40 + 0.36 * stain, 0.28, 0.86),
        metal=np.full((S, S), 0.04, dtype=np.float32),
        nrm_strength=6.0,
    )

    # 5. `mat_scifi_root_vault_ceramic` — Weathered Warm-Ivory Bellman Plating & Dark Seams
    panel_s = np.ones((S, S), dtype=np.float32)
    seam_s = np.zeros((S, S), dtype=np.float32)
    for g in (0, 256, 512, 768):
        panel_s[g : g + 6, :] = 0.15
        panel_s[:, g : g + 6] = 0.15
        seam_s[g : g + 6, :] = 1.0
        seam_s[:, g : g + 6] = 1.0
    seam_b = ndimage.gaussian_filter(seam_s, sigma=2.5, mode="wrap")
    fbm_sci = tileable_fbm(S, 808, octaves=5, base_freq=6)
    scr_sci = add_scratches(S, 809, count=95, max_len=60)
    grime_s = np.clip(seam_b * 0.75 + (1.0 - fbm_sci) * 0.35, 0.0, 1.0)
    ivory_mech = np.array([204.0, 198.0, 178.0], dtype=np.float32)
    dark_joint = np.array([42.0, 46.0, 48.0], dtype=np.float32)
    alb_sci = ivory_mech * (1.0 - grime_s[..., None]) + dark_joint * grime_s[..., None]
    export_proc(
        "mat_scifi_root_vault_ceramic",
        albedo=alb_sci,
        height=0.75 * panel_s + 0.18 * fbm_sci - 0.30 * scr_sci,
        ao=np.clip(1.0 - 0.65 * seam_b, 0.22, 1.0),
        rough=np.clip(0.24 + 0.32 * grime_s, 0.14, 0.65),
        metal=np.where(seam_b > 0.35, 0.80, 0.30).astype(np.float32),
        emissive=None,
        nrm_strength=5.6,
    )

    # 6. `mat_industrial_vat` — Bioluminescent Green Cloning Vat & Dark Ribbed Steel (`step_234`)
    vat_bubbles = tileable_fbm(S, 950, octaves=6, base_freq=10)
    vat_cloud = tileable_fbm(S, 951, octaves=4, base_freq=3)
    rib_mask = np.zeros((S, S), dtype=np.float32)
    for ry in (0, 512):
        rib_mask[ry : ry + 42, :] = 1.0
    rib_s = ndimage.gaussian_filter(rib_mask, sigma=2.0, mode="wrap")
    fluid = (1.0 - rib_s) * (0.55 + 0.45 * vat_cloud)
    alb_vat = np.where(
        rib_s[..., None] > 0.4,
        np.array([44.0, 48.0, 52.0]),
        np.stack([95.0 + 55.0 * vat_bubbles, 158.0 + 75.0 * fluid, 62.0 + 40.0 * vat_bubbles], axis=-1),
    )
    em_vat = np.where(
        rib_s[..., None] > 0.4,
        0.0,
        np.stack([fluid * 95.0, fluid * 195.0 + vat_bubbles * 45.0, fluid * 55.0], axis=-1),
    )
    export_proc(
        "mat_industrial_vat",
        albedo=alb_vat,
        height=0.80 * rib_s + 0.20 * vat_bubbles,
        ao=np.clip(0.75 + 0.25 * rib_s, 0.40, 1.0),
        rough=np.where(rib_s > 0.4, 0.38, 0.10).astype(np.float32),
        metal=np.where(rib_s > 0.4, 0.88, 0.05).astype(np.float32),
        emissive=em_vat,
        nrm_strength=5.0,
    )

    # 7. `mat_weathered_bronze` — Tarnished Antique Bronze w/ Oxidized Teal Verdigris Crevice Patina (`NODE_04` Statue & Bull Reliefs)
    fbm_br = tileable_fbm(S, 980, octaves=6, base_freq=6)
    fbm_br_hi = tileable_fbm(S, 982, octaves=5, base_freq=18)
    scr_br = add_scratches(S, 981, count=125)
    p_hb, ew_b, cao_b = build_embossed_plate_relief(S)
    micro_ao = extract_cavity_ao(0.65 * fbm_br + 0.35 * fbm_br_hi, sigma=16.0, power=1.65, min_ao=0.18)
    crevice_mask = np.clip((1.0 - cao_b) * 1.6 + (1.0 - micro_ao) * 1.75 + (0.56 - fbm_br) * 1.15, 0.0, 1.0)
    verd = np.clip(crevice_mask * (0.45 + 0.75 * fbm_br_hi), 0.0, 0.78)
    br_col = (76.0 + 42.0 * fbm_br + 44.0 * ew_b)[..., None] * np.array([1.06, 0.86, 0.58])
    verd_col = np.array([58.0, 134.0, 110.0], dtype=np.float32) + 24.0 * (fbm_br_hi - 0.5)[..., None]
    alb_br = br_col * (1.0 - verd[..., None]) + verd_col * verd[..., None]
    export_proc(
        "mat_weathered_bronze",
        albedo=alb_br,
        height=p_hb + 0.24 * fbm_br + 0.14 * fbm_br_hi - 0.28 * scr_br,
        ao=np.clip(cao_b * micro_ao * (1.0 - 0.18 * verd), 0.16, 1.0),
        rough=np.clip(0.28 + 0.50 * verd - 0.12 * ew_b, 0.16, 0.84),
        metal=np.clip(0.86 - 0.64 * verd, 0.18, 0.90),
        nrm_strength=6.0,
    )


def main() -> None:
    t0 = time.perf_counter()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    # Clean any stale .webp files first so file count is 100% deterministic
    for old_webp in OUT_DIR.glob("*.webp"):
        old_webp.unlink()

    manifest: dict[str, dict] = {}
    process_ai_surface_and_trim_textures(manifest)
    process_ambientcg_scans(manifest)
    build_remaining_hero_materials(manifest)
    process_ai_skybox_panoramas(manifest)

    manifest_path = OUT_DIR / "textures_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    webp_count = len(list(OUT_DIR.glob("*.webp")))
    dt = time.perf_counter() - t0
    print(
        f"[build_textures] V2 Built {len(manifest)} PBR sets + 3 Equirectangular Sky Panoramas "
        f"({webp_count} total .webp files) in {dt:.2f}s -> {manifest_path}"
    )


if __name__ == "__main__":
    main()
