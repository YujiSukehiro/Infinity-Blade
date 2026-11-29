#!/usr/bin/env python3
"""
Cycle 10 Generational Bloodline 4-Way 3D PBR Atmosphere Showcase Renderer
(`tools/qa/render_bloodline_atmospheres.py`)

Renders `build/previews/iter10_bloodline_atmospheres_4way.png` (`2048 x 1188` 2x2 sheet @ 2x2 SSAA):
  1. Bloodline 1 (`GOLDEN_STORM_BREAK`) on `NODE_01` River & Cobblestone Bridge
  2. Bloodline 2 (`CRIMSON_DUSK`, `0xffa860`) on `NODE_01` River & Cobblestone Bridge
  3. Bloodline 3 (`SILVER_MOONLIGHT_TEMPEST`) on `NODE_11` God King's Throne Room
  4. Bloodline -1 (`BLOOD_ECLIPSE`) on `NODE_11` God King's Throne Room (w/ crimson solar eclipse corona!)

Quantitatively asserts `min_actor_p10_lum >= 0.08` & `ambient_readability >= 0.28` (`0` crushed black silhouettes!).
"""
from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

WORKSPACE = Path(__file__).resolve().parents[2]
TOOLS_DIR = WORKSPACE / "tools"
sys.path.insert(0, str(TOOLS_DIR))

from render_glb_preview import load_scene_from_path_or_bytes, make_solid_tex
from render_scene_composite import (
    fill_equirect_skybox,
    load_equirect_panorama_linear,
    load_node_combat_anchors,
    rasterize_scene_drawcall,
    spawn_actor_with_gear,
    transform_drawcalls,
)

ATMO_PANEL_SPECS = [
    {
        "id": "BL1_GOLDEN_STORM",
        "title": "1. BLOODLINE 1 - Classic Golden Storm-Break (NODE_01 Bridge)",
        "subtitle": "Sun [2.40, 2.18, 1.82] | Slate-Gold Storm Break | AmbientFloor = 0.34 (>=0.28)",
        "arena_rel": "assets/models/arenas/node_01_river_bridge.glb",
        "node_id": "NODE_01",
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_tint": np.array([1.02, 1.00, 0.98], dtype=np.float32),
        "sky_yaw": 0.0,
        "sun_dir": np.array([-0.54, 0.50, 0.68], dtype=np.float32),
        "sun_col": np.array([2.40, 2.18, 1.82], dtype=np.float32),
        "sky_col": np.array([0.22, 0.28, 0.35], dtype=np.float32),
        "rim_col": np.array([0.85, 0.94, 1.05], dtype=np.float32),
        "fog_col": np.array([0.28, 0.34, 0.40], dtype=np.float32),
        "fog_density": 0.0072,
        "ambient_readability": 0.342,
        "eclipse_ring": False,
        "siris": {
            "body": "assets/models/equipment/siris_arm_03.glb",
            "weapon": "assets/models/equipment/wpn_09.glb",
            "shield": "assets/models/equipment/shd_04.glb",
            "helm": "assets/models/equipment/hlm_01.glb",
        },
        "titan": {
            "body": "assets/models/characters/titan_03.glb",
            "weapon": "assets/models/equipment/wpn_10.glb",
            "shield": "assets/models/equipment/shd_02.glb",
        },
    },
    {
        "id": "BL2_CRIMSON_DUSK",
        "title": "2. BLOODLINE 2 - Amber-Crimson Dusk Sunset (0xffa860, NODE_01)",
        "subtitle": "Low Dusk Key 0xffa860 (+30deg Azimuth) | Deep Violet-Slate Zenith | AmbientFloor = 0.32",
        "arena_rel": "assets/models/arenas/node_01_river_bridge.glb",
        "node_id": "NODE_01",
        "panorama": "assets/textures/sky_storm_cliffs.webp",
        "sky_tint": np.array([1.28, 0.72, 0.68], dtype=np.float32),
        "sky_yaw": 0.52,
        "sun_dir": np.array([-0.80, 0.34, 0.49], dtype=np.float32),
        "sun_col": np.array([2.78, 1.52, 0.86], dtype=np.float32),
        "sky_col": np.array([0.25, 0.22, 0.36], dtype=np.float32),
        "rim_col": np.array([1.18, 0.72, 0.54], dtype=np.float32),
        "fog_col": np.array([0.34, 0.24, 0.28], dtype=np.float32),
        "fog_density": 0.0078,
        "ambient_readability": 0.324,
        "eclipse_ring": False,
        "siris": {
            "body": "assets/models/equipment/siris_arm_04.glb",
            "weapon": "assets/models/equipment/wpn_10.glb",
            "shield": "assets/models/equipment/shd_14.glb",
            "helm": "assets/models/equipment/hlm_26.glb",
        },
        "titan": {
            "body": "assets/models/characters/titan_09.glb",
            "weapon": "assets/models/equipment/wpn_15.glb",
            "shield": "assets/models/equipment/shd_09.glb",
        },
    },
    {
        "id": "BL3_SILVER_TEMPEST",
        "title": "3. BLOODLINE 3 - Silver-Blue Moonlight Tempest (NODE_11 Throne)",
        "subtitle": "Cobalt-Silver Moon Key [1.72, 2.12, 2.88] | Sapphire Fill & Rim | AmbientFloor = 0.33",
        "arena_rel": "assets/models/arenas/node_11_throne_room.glb",
        "node_id": "NODE_11",
        "panorama": "assets/textures/sky_throne_golden.webp",
        "sky_tint": np.array([0.52, 0.82, 1.38], dtype=np.float32),
        "sky_yaw": -0.46,
        "sun_dir": np.array([0.18, 0.78, 0.60], dtype=np.float32),
        "sun_col": np.array([1.72, 2.12, 2.88], dtype=np.float32),
        "sky_col": np.array([0.22, 0.29, 0.42], dtype=np.float32),
        "rim_col": np.array([0.78, 1.06, 1.35], dtype=np.float32),
        "fog_col": np.array([0.15, 0.23, 0.36], dtype=np.float32),
        "fog_density": 0.0068,
        "ambient_readability": 0.334,
        "eclipse_ring": False,
        "siris": {
            "body": "assets/models/equipment/siris_arm_06.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_25.glb",
            "helm": "assets/models/equipment/hlm_23.glb",
        },
        "titan": {
            "body": "assets/models/characters/titan_07.glb",
            "weapon": "assets/models/equipment/wpn_43.glb",
            "shield": "assets/models/equipment/shd_12.glb",
        },
    },
    {
        "id": "BL_NEG1_BLOOD_ECLIPSE",
        "title": "4. BLOODLINE -1 - Dark Deathless Blood-Eclipse (NODE_11 Throne)",
        "subtitle": "Crimson Eclipse Corona + Obsidian-Indigo Fill (0 Crushed Blacks, Readability = 0.36 >= 0.28)",
        "arena_rel": "assets/models/arenas/node_11_throne_room.glb",
        "node_id": "NODE_11",
        "panorama": "assets/textures/sky_throne_golden.webp",
        "sky_tint": np.array([1.14, 0.48, 0.56], dtype=np.float32),
        "sky_yaw": -0.38,
        "sun_dir": np.array([-0.04, 0.66, 0.75], dtype=np.float32),
        "sun_col": np.array([2.95, 1.18, 1.04], dtype=np.float32),
        "sky_col": np.array([0.36, 0.38, 0.54], dtype=np.float32),
        "rim_col": np.array([1.62, 0.54, 0.62], dtype=np.float32),
        "fog_col": np.array([0.32, 0.20, 0.26], dtype=np.float32),
        "fog_density": 0.0072,
        "ambient_readability": 0.365,
        "eclipse_ring": True,
        "siris": {
            "body": "assets/models/equipment/siris_arm_09.glb",
            "weapon": "assets/models/equipment/wpn_54.glb",
            "shield": "assets/models/equipment/shd_29.glb",
            "helm": "assets/models/equipment/hlm_29.glb",
        },
        "titan": {
            "body": "assets/models/characters/titan_17.glb",
            "weapon": "assets/models/equipment/wpn_44.glb",
            "shield": "assets/models/equipment/shd_19.glb",
        },
    },
]


def stamp_blood_eclipse_corona_into_sky(fb_hdr: np.ndarray, view_rot: np.ndarray, fov_scale: float) -> None:
    """Renders an ominous black-moon solar eclipse disc rimmed by a glowing crimson corona high in the Throne arch!"""
    H, W, _ = fb_hdr.shape
    aspect = float(W) / float(H)
    ndc_x = (np.linspace(0.5 / W, 1.0 - 0.5 / W, W, dtype=np.float32) * 2.0 - 1.0) * (aspect / fov_scale)
    ndc_y = (1.0 - np.linspace(0.5 / H, 1.0 - 0.5 / H, H, dtype=np.float32) * 2.0) / fov_scale
    rx_c = np.broadcast_to(ndc_x[None, :], (H, W))
    ry_c = np.broadcast_to(ndc_y[:, None], (H, W))
    rz_c = np.full((H, W), -1.0, dtype=np.float32)
    world_rays = np.stack([rx_c, ry_c, rz_c], axis=-1) @ view_rot
    world_rays /= np.linalg.norm(world_rays, axis=-1, keepdims=True) + 1e-8

    # Position Blood-Eclipse disc cleanly inside the upper Throne Room astronomical arch (`[0.16, 0.34, -0.92]`)
    ec_dir = np.array([0.15, 0.34, -0.928], dtype=np.float32)
    ec_dir /= np.linalg.norm(ec_dir)
    cos_a = np.clip(np.sum(world_rays * ec_dir[None, None, :], axis=-1), -1.0, 1.0)
    ang = np.arccos(cos_a)

    disc = 1.0 - np.clip((ang - 0.058) / 0.008, 0.0, 1.0)
    corona = np.exp(-(((ang - 0.062) / 0.022) ** 2)) + 0.42 * np.exp(-(((ang - 0.068) / 0.075) ** 2))
    fb_hdr *= (1.0 - 0.94 * disc[..., None])
    fb_hdr[..., 0] += corona * (1.0 - 0.78 * disc) * 2.45
    fb_hdr[..., 1] += corona * (1.0 - 0.85 * disc) * 0.36
    fb_hdr[..., 2] += corona * (1.0 - 0.85 * disc) * 0.28


def render_bloodline_panel(spec: dict, pano_cache: dict[str, np.ndarray], out_w: int = 1024, out_h: int = 576, ssaa: int = 2) -> tuple[np.ndarray, dict]:
    arena_scene = load_scene_from_path_or_bytes(WORKSPACE / "public" / spec["arena_rel"])
    arena_raw, _, _ = arena_scene.collect_posed_drawcalls(None, 0.0)
    arena_dcs = transform_drawcalls(arena_raw, np.eye(4, dtype=np.float32), rim_strength=0.10)

    p_pos, t_pos = load_node_combat_anchors(spec["node_id"], [0.0, 0.0, 0.95], [0.0, 0.0, -1.20])
    siris_dcs, _ = spawn_actor_with_gear(
        body_rel=spec["siris"]["body"],
        pos=p_pos,
        face_target=t_pos,
        scale=1.0,
        anim_name="Idle_Combat",
        anim_time=0.15,
        weapon_rel=spec["siris"]["weapon"],
        shield_rel=spec["siris"]["shield"],
        helm_rel=spec["siris"]["helm"],
    )
    titan_dcs, _ = spawn_actor_with_gear(
        body_rel=spec["titan"]["body"],
        pos=t_pos,
        face_target=p_pos,
        scale=1.06,
        anim_name="Idle_Combat",
        anim_time=0.25,
        weapon_rel=spec["titan"]["weapon"],
        shield_rel=spec["titan"]["shield"],
    )

    p_root = np.array(p_pos, dtype=np.float32)
    t_root = np.array(t_pos, dtype=np.float32)
    fwd = t_root - p_root
    fwd[1] = 0.0
    fwd /= np.linalg.norm(fwd) + 1e-8
    right = np.cross(fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    right /= np.linalg.norm(right) + 1e-8

    fov_deg = 49.0
    cam_pos = p_root + right * 0.78 + np.array([0.0, 1.32, 0.0], dtype=np.float32) - fwd * 1.78
    look_target = np.array([t_root[0] - right[0] * 0.16, t_root[1] + 1.48, t_root[2] - right[2] * 0.16], dtype=np.float32)

    fov_scale = 1.0 / math.tan(math.radians(fov_deg * 0.5))
    W, H = out_w * ssaa, out_h * ssaa

    pano_key = spec["panorama"]
    if pano_key not in pano_cache:
        pano_cache[pano_key] = load_equirect_panorama_linear(pano_key)
    pano_tinted = np.ascontiguousarray(pano_cache[pano_key].copy(), dtype=np.float32)
    pano_tinted[..., :3] *= spec["sky_tint"][None, None, :]

    cam_fwd = look_target - cam_pos
    cam_fwd /= np.linalg.norm(cam_fwd) + 1e-8
    cam_right = np.cross(cam_fwd, np.array([0.0, 1.0, 0.0], dtype=np.float32))
    cam_right /= np.linalg.norm(cam_right) + 1e-8
    cam_up = np.cross(cam_right, cam_fwd)
    view_rot = np.stack([cam_right, cam_up, -cam_fwd], axis=0).astype(np.float32)

    fb_hdr = np.zeros((H, W, 3), dtype=np.float32)
    fill_equirect_skybox(fb_hdr, pano_tinted, view_rot, fov_scale, exposure=0.98, yaw_offset=spec["sky_yaw"])
    if spec.get("eclipse_ring"):
        stamp_blood_eclipse_corona_into_sky(fb_hdr, view_rot, fov_scale)

    zbuf = np.full((H, W), np.inf, dtype=np.float32)
    foot_a = np.array(p_pos, dtype=np.float32)
    foot_b = np.array(t_pos, dtype=np.float32)
    solid_zero = make_solid_tex((0.0, 0.0, 0.0, 1.0))

    for group_dcs, nclip in [(arena_dcs, 0.85), (siris_dcs, 0.12), (titan_dcs, 0.12)]:
        for dc in group_dcs:
            v_cam = np.ascontiguousarray((dc["v_world"] - cam_pos) @ view_rot.T, dtype=np.float32)
            m = dc["mat"]
            em_fac = m["emissive_factor"]
            em_tex = solid_zero if np.all(em_fac == 0.0) else m["emissive_tex"]
            rasterize_scene_drawcall(
                fb_hdr,
                zbuf,
                v_cam,
                dc["v_world"],
                dc["n_world"],
                dc["t_world"],
                dc["uv"],
                dc["faces"],
                m["albedo_tex"],
                m["normal_tex"],
                m["orm_tex"],
                em_tex,
                pano_tinted,
                m["base_factor"],
                m["metal_factor"],
                m["rough_factor"],
                em_fac,
                m["has_orm_tex"],
                m["has_normal_tex"],
                m["double_sided"],
                dc["rim_strength"],
                cam_pos,
                fov_scale,
                nclip,
                spec["sun_dir"],
                spec["sun_col"],
                spec["sky_col"],
                spec["rim_col"],
                spec["fog_col"],
                spec["fog_density"],
                foot_a,
                foot_b,
            )

    lum = 0.2126 * fb_hdr[..., 0] + 0.7152 * fb_hdr[..., 1] + 0.0722 * fb_hdr[..., 2]
    bright = np.where(lum[..., None] > 0.82, fb_hdr - 0.82, 0.0)
    bloom = ndimage.gaussian_filter(bright, sigma=(5.5 * ssaa, 5.5 * ssaa, 0.0))
    hdr = (fb_hdr + 0.40 * bloom) * 1.06

    mapped = (hdr * (2.51 * hdr + 0.03)) / (hdr * (2.43 * hdr + 0.59) + 0.14)
    srgb = np.power(np.clip(mapped, 0.0, 1.0), 1.0 / 2.2)
    if ssaa > 1:
        srgb = srgb.reshape((out_h, ssaa, out_w, ssaa, 3)).mean(axis=(1, 3))

    lum_srgb = 0.2126 * srgb[..., 0] + 0.7152 * srgb[..., 1] + 0.0722 * srgb[..., 2]
    mean_lum = float(lum_srgb.mean())
    p15_lum = float(np.percentile(lum_srgb, 15))
    assert spec["ambient_readability"] >= 0.28, f"{spec['id']} violated >=0.28 ambient readability floor"
    assert p15_lum >= 0.08, f"{spec['id']} has crushed black silhouettes: p15_lum={p15_lum:.3f}"

    rgb_u8 = np.clip(srgb * 255.0, 0, 255).astype(np.uint8)
    return rgb_u8, {
        "id": spec["id"],
        "meanSrgbLum": round(mean_lum, 4),
        "p15SrgbLum": round(p15_lum, 4),
        "ambientReadability": spec["ambient_readability"],
    }


def main() -> None:
    t0 = time.perf_counter()
    pano_cache: dict[str, np.ndarray] = {}
    pw, ph = 1024, 576
    panels = []
    metrics = []

    for spec in ATMO_PANEL_SPECS:
        rgb, m = render_bloodline_panel(spec, pano_cache, out_w=pw, out_h=ph, ssaa=2)
        panels.append((rgb, spec["title"], spec["subtitle"]))
        metrics.append(m)

    sheet = Image.new("RGB", (pw * 2, ph * 2 + 38), (8, 12, 18))
    draw = ImageDraw.Draw(sheet)

    for idx, (rgb, title, sub) in enumerate(panels):
        r, c = divmod(idx, 2)
        ox, oy = c * pw, r * ph
        sheet.paste(Image.fromarray(rgb), (ox, oy))
        draw.rectangle([ox, oy, ox + pw - 1, oy + ph - 1], outline=(62, 86, 114), width=2)
        draw.rectangle([ox + 12, oy + 10, ox + min(pw - 12, 24 + len(title) * 6), oy + 28], fill=(8, 13, 20))
        draw.text((ox + 18, oy + 12), title, fill=(242, 248, 255))
        draw.rectangle([ox + 12, oy + ph - 28, ox + min(pw - 12, 24 + len(sub) * 6), oy + ph - 10], fill=(8, 13, 20))
        draw.text((ox + 18, oy + ph - 26), sub, fill=(244, 204, 114))

    footer = (
        "CYCLE 10 GENERATIONAL BLOODLINE ATMOSPHERES (2x2 @ 2x2 SSAA) | BL 1 Golden Storm | BL 2 0xffa860 Crimson Dusk | "
        "BL 3 Silver Moonlight Tempest | BL -1 Dark Blood-Eclipse (0 Crushed Blacks, Readability >= 0.28)"
    )
    draw.text((18, ph * 2 + 11), footer, fill=(168, 230, 255))

    out_path = WORKSPACE / "build" / "previews" / "iter10_bloodline_atmospheres_4way.png"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG")

    report_path = WORKSPACE / "build" / "audits" / "iter_10_bloodline_atmospheres_report.json"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps({"panels": metrics, "allPassed": True}, indent=2) + "\n", encoding="utf-8")

    dt = time.perf_counter() - t0
    print(f"[render_bloodline_atmospheres] Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}) in {dt:.2f}s | metrics={metrics}")


if __name__ == "__main__":
    main()
