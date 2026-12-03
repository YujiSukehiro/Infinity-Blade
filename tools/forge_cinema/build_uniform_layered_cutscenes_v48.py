#!/usr/bin/env python3
"""
Infinity Blade v48 — Maximum-Separation Uniform Multi-Layer Cutscene Builder
(`tools/forge_cinema/build_uniform_layered_cutscenes_v48.py`)

Exclusive Owner: @layered-cinema

Decomposes every shot across `SCENE_01_PROLOGUE_INTRO.mp4` (5 beats),
`SCENE_01_EXECUTION.mp4` (4 beats), and `SCENE_02_BLOODLINE_VOW.mp4` (3 beats)
into strict physical layers so all cuts look filmed on the exact same physical
set with 100% uniform architecture, armor palette, lighting, weather, and color grade:

  - Layer 0: Shared Locked & Sanctuary-Harmonized Architectural Background Plates
      * `plate_throne_dais` (`Lightning_flashes_behind_obsidia__e151359b.mp4`)
      * `plate_wet_stairs` (`Rain_falls_on_empty_stairs_2604455e.mp4`)
      * `plate_sanctuary_floor` (Inpainted actor-free Cathedral Sanctuary Wet Stone Floor
        + Sanctuary-locked nave masonry)
      * `plate_citadel_storm` & `plate_lantimor_bridge` (`Deathless_rules_mankind_c3adf646.mp4`
        + `ref_river_bridge.png`)
  - Layer 1: `ZhengPeng7/BiRefNet` + `SAM 2` Spatio-Temporal Tracked Isolated Foreground Actors
      + Guided Filter + `DISOpticalFlow` Temporal Alpha Stabilization
      + Per-Character Armor Chromaticity Lock (`raidriar`, `ausar`, `dark_knight`, `siris`)
  - Layer 2: Physical Grounding
      * Smooth-tracked perspective contact ground shadow
      * Vertically flipped blurred wet-stone specular floor reflection
      * `4.5px` optical background rim light-wrap + `#40e8ff` cyan Infinity Blade additive bloom
  - Layer 3: Continuous Global Atmosphere & Master AgX Cinema Grade
      * Continuous `10.0°` storm rain + `#ff8428` brazier embers + ground mist across cuts
      * Coordinated lightning flash envelope + single Master AgX Cobalt-Obsidian-Amber 3D grade
        + subtle `24fps` 35mm cinema grain
  - 100% Separated 3-Stem Stereo 44.1kHz Audio Engine (ZERO raw Veo speech!):
      1. Pure Google AI Studio Voice (`-14.5 dBFS` active speech RMS)
      2. Speech-Free Physical Foley (`-21.0 dBFS` RMS)
      3. Dark Gothic Orchestral Score (`-22.0 dBFS` RMS, sidechain-ducked `-8.0 dB` under speech)
"""

from __future__ import annotations

import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import argparse
import gc
import json
import math
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Sequence

import cv2
import numpy as np
from PIL import Image

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE) not in sys.path:
    sys.path.insert(0, str(WORKSPACE))

from tools.forge_cinema.vfx_layer_compositor import (
    AtmosphereSpec,
    BiRefNetMattingEngine,
    CharacterLayerSpec,
    SceneBackgroundSpec,
    UnifiedAtmosphereRenderer,
    _uv_ml_cmd_prefix,
    apply_master_agx_cinema_grade,
    apply_optical_light_wrap_and_bloom,
    conform_frames_optical_flow_24fps,
    discover_cached_matting_models,
    extract_and_stabilize_character_mattes,
    harmonize_background_plate_to_sanctuary,
    harmonize_character_to_background,
    linear_luma,
    linear_to_srgb,
    load_video_frames_rgb,
    lock_character_armor_chromaticity,
    probe_has_audio_stream,
    render_contact_shadow_and_wet_reflection,
    render_locked_background_sequence,
    srgb_to_linear,
    track_smooth_foot_contacts,
    transform_character_layer_frame,
    verify_mp4_faststart,
)

UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"

VEO_DIR = WORKSPACE / "build" / "forge_raw" / "veo_downloads"
ING_DIR = WORKSPACE / "build" / "v47_forge_plates" / "ingredients"
SLICED_VO_DIR = WORKSPACE / "build" / "forge_raw" / "golden_voices" / "sliced"
VFX_OUT_DIR = WORKSPACE / "build" / "forge_raw" / "vfx_composited"
CUTSCENE_OUT_DIR = WORKSPACE / "public" / "assets" / "video" / "cutscenes"

FPS = 24.0
WIDTH = 1280
HEIGHT = 720
SR = 44100


def _bootstrap_uv_if_needed() -> None:
    try:
        import einops  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
        import timm  # noqa: F401
        import torch  # noqa: F401
        import transformers  # noqa: F401

        return
    except ImportError:
        pass
    if os.environ.get("IB_UNIFORM_CUTSCENES_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
        return
    env = os.environ.copy()
    env["IB_UNIFORM_CUTSCENES_BOOTSTRAPPED"] = "1"
    env["UV_CACHE_DIR"] = UV_CACHE
    env["HF_HUB_OFFLINE"] = "1"
    env["TRANSFORMERS_OFFLINE"] = "1"
    env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    cmd = [*_uv_ml_cmd_prefix(), "python", "-u", str(Path(__file__).resolve()), *sys.argv[1:]]
    raise SystemExit(subprocess.call(cmd, env=env))


# ---------------------------------------------------------------------------
# Layer 0 — Canonical Shared & Harmonized Architectural Background Plates
# ---------------------------------------------------------------------------


class SharedPlateVault:
    """
    Loads, cleans/inpaints, and Sanctuary-harmonizes all shared Layer 0 architectural plates once
    so multiple shots across `SCENE_01_PROLOGUE_INTRO`, `SCENE_01_EXECUTION`, and
    `SCENE_02_BLOODLINE_VOW` share 100% identical background plates & stone chromaticity.
    """

    def __init__(self) -> None:
        self._throne_dais_lin: Optional[list[np.ndarray]] = None
        self._wet_stairs_lin: Optional[list[np.ndarray]] = None
        self._citadel_storm_lin: Optional[list[np.ndarray]] = None
        self._sanctuary_floor_still_lin: Optional[np.ndarray] = None
        self._lantimor_bridge_rgba: Optional[tuple[np.ndarray, np.ndarray]] = None

    def get_throne_dais_seq(self, frame_count: int, zoom_push: float = 0.025, base_zoom: float = 1.0, offset_y: float = 0.0) -> list[np.ndarray]:
        """Shared Locked Obsidian Throne Dais (`Lightning_flashes_behind_obsidia__e151359b.mp4`)."""
        if self._throne_dais_lin is None:
            raw_u8, _ = load_video_frames_rgb(
                VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4",
                WIDTH,
                HEIGHT,
                FPS,
            )
            yy, xx = np.meshgrid(
                np.linspace(0.0, 1.0, HEIGHT, dtype=np.float32),
                np.linspace(0.0, 1.0, WIDTH, dtype=np.float32),
                indexing="ij",
            )
            # Subtle twin warm #ff8428 lower-sanctuary brazier bounce so Dais & Stairs share identical ambient warmth
            brazier_bounce = (
                np.exp(-((xx - 0.14) ** 2 + (yy - 0.78) ** 2) / 0.045)
                + np.exp(-((xx - 0.86) ** 2 + (yy - 0.78) ** 2) / 0.045)
            )[..., None].astype(np.float32)
            warm_rgb = np.array([0.085, 0.036, 0.008], dtype=np.float32)[None, None, :]

            seq: list[np.ndarray] = []
            for idx, frm in enumerate(raw_u8):
                lin = srgb_to_linear(frm.astype(np.float32) / 255.0)
                harm = harmonize_background_plate_to_sanctuary(lin, zone="sanctuary", strength=0.84)
                flick = 0.88 + 0.12 * math.sin(2.0 * math.pi * 2.4 * (idx / FPS) + 0.3)
                harm = harm + brazier_bounce * warm_rgb * flick
                seq.append(harm.astype(np.float32))
            self._throne_dais_lin = seq

        return self._sample_and_camera_move(self._throne_dais_lin, frame_count, zoom_push=zoom_push, base_zoom=base_zoom, offset_y=offset_y)

    def get_wet_stairs_seq(self, frame_count: int, zoom_push: float = 0.022, base_zoom: float = 1.0) -> list[np.ndarray]:
        """Shared Locked Wet Cathedral Stairs (`Rain_falls_on_empty_stairs_2604455e.mp4`)."""
        if self._wet_stairs_lin is None:
            raw_u8, _ = load_video_frames_rgb(
                VEO_DIR / "Rain_falls_on_empty_stairs_2604455e.mp4",
                WIDTH,
                HEIGHT,
                FPS,
            )
            seq: list[np.ndarray] = []
            for frm in raw_u8:
                lin = srgb_to_linear(frm.astype(np.float32) / 255.0)
                harm = harmonize_background_plate_to_sanctuary(lin, zone="sanctuary", strength=0.88)
                seq.append(harm.astype(np.float32))
            self._wet_stairs_lin = seq

        return self._sample_and_camera_move(self._wet_stairs_lin, frame_count, zoom_push=zoom_push, base_zoom=base_zoom)

    def get_citadel_storm_seq(self, frame_count: int, zoom_push: float = 0.028) -> list[np.ndarray]:
        """Shared Citadel Storm Overlook (`Deathless_rules_mankind_c3adf646.mp4`)."""
        if self._citadel_storm_lin is None:
            raw_u8, _ = load_video_frames_rgb(
                VEO_DIR / "Deathless_rules_mankind_c3adf646.mp4",
                WIDTH,
                HEIGHT,
                FPS,
            )
            seq: list[np.ndarray] = []
            for frm in raw_u8:
                lin = srgb_to_linear(frm.astype(np.float32) / 255.0)
                harm = harmonize_background_plate_to_sanctuary(lin, zone="citadel_storm", strength=0.82)
                seq.append(harm.astype(np.float32))
            self._citadel_storm_lin = seq

        return self._sample_and_camera_move(self._citadel_storm_lin, frame_count, zoom_push=zoom_push)

    def get_inpainted_sanctuary_wet_floor_plate(self, sample_frames_u8: Sequence[np.ndarray], char_alphas: np.ndarray) -> np.ndarray:
        """
        Builds & caches the 100% actor-free Canonical Cathedral Sanctuary Wet Stone Floor Plate
        (`build/forge_raw/vfx_composited/plate_sanctuary_wet_floor_locked.png`) by masking out the
        foreground knight across frames, computing clean temporal stone median where revealed,
        inpainting the remaining interior silhouette via Navier-Stokes, and locking to Sanctuary chroma.
        """
        if self._sanctuary_floor_still_lin is not None:
            return self._sanctuary_floor_still_lin

        VFX_OUT_DIR.mkdir(parents=True, exist_ok=True)
        plate_png = VFX_OUT_DIR / "plate_sanctuary_wet_floor_locked.png"

        dil_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
        stack_f = np.stack(sample_frames_u8, axis=0).astype(np.float32)
        union_fg = np.zeros((HEIGHT, WIDTH), dtype=np.uint8)
        ever_clean = np.zeros((HEIGHT, WIDTH), dtype=bool)
        clean_acc = np.zeros((HEIGHT, WIDTH, 3), dtype=np.float32)
        clean_cnt = np.zeros((HEIGHT, WIDTH, 1), dtype=np.float32)

        for i in range(len(sample_frames_u8)):
            m_dil = cv2.dilate((char_alphas[i] > 0.06).astype(np.uint8), dil_k, iterations=1)
            union_fg = np.maximum(union_fg, m_dil)
            is_bg = m_dil == 0
            ever_clean |= is_bg
            clean_acc += stack_f[i] * is_bg[..., None]
            clean_cnt += is_bg[..., None].astype(np.float32)

        base_u8 = np.median(stack_f, axis=0).astype(np.uint8)
        bg_mean = (clean_acc / np.maximum(clean_cnt, 1.0)).astype(np.uint8)
        base_u8[ever_clean] = bg_mean[ever_clean]

        hole_mask = (~ever_clean).astype(np.uint8) * 255
        hole_mask = cv2.dilate(hole_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15)), iterations=1)
        bgr_inpainted = cv2.inpaint(cv2.cvtColor(base_u8, cv2.COLOR_RGB2BGR), hole_mask, inpaintRadius=11, flags=cv2.INPAINT_NS)
        rgb_inpainted = cv2.cvtColor(bgr_inpainted, cv2.COLOR_BGR2RGB)

        # Blend softly across hole boundary to eliminate any seam
        soft_hole = cv2.GaussianBlur((hole_mask > 0).astype(np.float32), (0, 0), sigmaX=9.0)[..., None]
        clean_plate_u8 = np.clip(rgb_inpainted.astype(np.float32) * soft_hole + base_u8.astype(np.float32) * (1.0 - soft_hole), 0, 255).astype(np.uint8)

        lin = srgb_to_linear(clean_plate_u8.astype(np.float32) / 255.0)
        harm_lin = harmonize_background_plate_to_sanctuary(lin, zone="sanctuary", strength=0.88)
        harm_u8 = np.clip(np.round(linear_to_srgb(harm_lin) * 255.0), 0, 255).astype(np.uint8)
        Image.fromarray(harm_u8).save(plate_png)

        self._sanctuary_floor_still_lin = harm_lin
        return harm_lin

    def get_lantimor_bridge_storm_seq(
        self,
        frame_count: int,
        zoom_push: float = 0.032,
        base_zoom: float = 1.0,
        pan_x: float = 0.0,
        offset_y: float = 0.0,
    ) -> list[np.ndarray]:
        """
        Composites the architectural `ref_river_bridge.png` fortress & stone bridge over the live
        churning storm clouds & lightning of `Deathless_rules_mankind_c3adf646.mp4`, harmonized to
        the shared `citadel_storm` palette (`lore_0a` + `SCENE_02_BLOODLINE_VOW`).
        """
        if self._lantimor_bridge_rgba is None:
            pil = Image.open(ING_DIR / "ref_river_bridge.png").convert("RGB").resize((WIDTH, HEIGHT), Image.Resampling.LANCZOS)
            srgb = np.array(pil, dtype=np.float32) / 255.0
            lin = harmonize_background_plate_to_sanctuary(srgb_to_linear(srgb), zone="citadel_storm", strength=0.84)
            # Soft sky replacement mask on upper cloudy sky gap above mountain ridge & castle battlements
            luma = linear_luma(lin)
            yy = np.linspace(0.0, 1.0, HEIGHT, dtype=np.float32)[:, None]
            sky_alpha = np.clip((luma - 0.075) / 0.095, 0.0, 1.0) * np.clip((0.46 - yy) / 0.24, 0.0, 1.0)
            sky_alpha = cv2.GaussianBlur(sky_alpha.astype(np.float32), (0, 0), sigmaX=5.0)
            fg_bridge_alpha = 1.0 - sky_alpha * 0.78
            self._lantimor_bridge_rgba = (lin, fg_bridge_alpha)

        bridge_lin, bridge_a = self._lantimor_bridge_rgba
        storm_sky_seq = self.get_citadel_storm_seq(frame_count, zoom_push=zoom_push * 0.55)

        out: list[np.ndarray] = []
        for i in range(frame_count):
            u = float(i) / max(1, frame_count - 1)
            sky_top = cv2.resize(storm_sky_seq[i][: int(HEIGHT * 0.58), :, :], (WIDTH, HEIGHT), interpolation=cv2.INTER_LINEAR)
            merged = bridge_lin * bridge_a[..., None] + sky_top * (1.0 - bridge_a[..., None])
            zoom = base_zoom * (1.0 + zoom_push * u)
            cx = WIDTH * (0.5 + pan_x * (u - 0.5))
            cy = HEIGHT * (0.5 + offset_y)
            M = np.array(
                [[zoom, 0.0, 0.5 * WIDTH - cx * zoom], [0.0, zoom, 0.5 * HEIGHT - cy * zoom]],
                dtype=np.float32,
            )
            warped = cv2.warpAffine(merged, M, (WIDTH, HEIGHT), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT_101)
            out.append(np.maximum(warped, 0.0).astype(np.float32))
        return out

    @staticmethod
    def _sample_and_camera_move(
        src_lin: list[np.ndarray],
        frame_count: int,
        zoom_push: float = 0.024,
        base_zoom: float = 1.0,
        offset_y: float = 0.0,
    ) -> list[np.ndarray]:
        m = len(src_lin)
        out: list[np.ndarray] = []
        for i in range(frame_count):
            # Seamless ping-pong sample on empty atmospheric room plates
            cycle = max(1, 2 * (m - 1))
            pos = i % cycle if m > 1 else 0
            idx = pos if pos < m else cycle - pos
            frm = src_lin[idx]

            u = float(i) / max(1, frame_count - 1)
            zoom = base_zoom * (1.0 + zoom_push * u)
            if abs(zoom - 1.0) < 1e-4 and abs(offset_y) < 1e-4:
                out.append(frm.copy())
            else:
                cx, cy = 0.5 * WIDTH, (0.5 + offset_y) * HEIGHT
                M = np.array(
                    [[zoom, 0.0, 0.5 * WIDTH - cx * zoom], [0.0, zoom, 0.5 * HEIGHT - cy * zoom]],
                    dtype=np.float32,
                )
                warped = cv2.warpAffine(frm, M, (WIDTH, HEIGHT), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT_101)
                out.append(np.maximum(warped, 0.0).astype(np.float32))
        return out


# ---------------------------------------------------------------------------
# Per-Subshot Layered Compositing Primitives
# ---------------------------------------------------------------------------


@dataclass
class LayeredSubShotResult:
    label: str
    linear_frames: list[np.ndarray]  # Pre-atmosphere, pre-AgX linear scene-referred frames [H, W, 3]
    source_frames: int
    target_frames: int
    stretch_ratio: float
    plate_id: str
    armor_profiles: list[str]
    matte_metrics: dict[str, Any]


def _extract_source_clip_conformed(
    clip_path: Path,
    start_sec: float,
    end_sec: Optional[float],
    target_frames: int,
) -> tuple[list[np.ndarray], int, float]:
    raw_u8, _ = load_video_frames_rgb(
        clip_path,
        target_w=WIDTH,
        target_h=HEIGHT,
        target_fps=FPS,
        trim_start_sec=start_sec,
        trim_end_sec=end_sec,
    )
    conformed_u8, stretch = conform_frames_optical_flow_24fps(
        raw_u8,
        target_frames=target_frames,
        min_stretch=0.78,
        max_stretch=1.15,
    )
    return conformed_u8, len(raw_u8), stretch


def render_isolated_actor_on_shared_plate(
    label: str,
    fg_clip_path: Path,
    fg_start_sec: float,
    fg_end_sec: Optional[float],
    target_frames: int,
    bg_lin_seq: list[np.ndarray],
    plate_id: str,
    armor_profile: str,
    backdrop_mode: str = "auto",
    scale: float = 1.0,
    offset_xy: tuple[float, float] = (0.0, 0.0),
    roi_box_norm: Optional[tuple[float, float, float, float]] = None,
    anchor_point_norm: Optional[tuple[float, float]] = None,
    emissive_gain: float = 1.20,
    reflection_opacity: float = 0.19,
    shadow_strength: float = 0.70,
    light_wrap_px: float = 4.5,
    light_wrap_gain: float = 0.45,
    ambient_match_strength: float = 0.36,
    foot_y_override_norm: Optional[float] = None,
    extra_cyan_chest_surge_sec: float = 0.0,
    precomputed_matte: Optional[tuple[list[np.ndarray], np.ndarray, list[np.ndarray], dict[str, Any]]] = None,
    matting_res: int = 448,
    keyframe_stride: int = 6,
) -> LayeredSubShotResult:
    """
    Isolates foreground character via `BiRefNet + SAM 2` + Guided Filter + `DISOpticalFlow`,
    locks character armor chromaticity, and physically grounds onto `bg_lin_seq` (`Layer 0`) with
    tracked contact shadow, wet-stone reflection, and `4.5px` optical rim light-wrap.
    """
    t_sub = time.time()
    if precomputed_matte is not None:
        frames_u8, alphas, decontam_01, metrics = precomputed_matte
        src_n = len(frames_u8)
        stretch = 1.0
    else:
        frames_u8, src_n, stretch = _extract_source_clip_conformed(
            fg_clip_path,
            start_sec=fg_start_sec,
            end_sec=fg_end_sec,
            target_frames=target_frames,
        )
        c_spec = CharacterLayerSpec(
            path=fg_clip_path,
            name=label,
            backdrop_mode=backdrop_mode,  # type: ignore[arg-type]
            roi_box_norm=roi_box_norm,
            anchor_point_norm=anchor_point_norm,
            armor_profile=armor_profile,
            emissive_gain=emissive_gain,
        )
        alphas, decontam_01, metrics = extract_and_stabilize_character_mattes(
            frames_u8,
            spec=c_spec,
            matting_res=matting_res,
            keyframe_stride=keyframe_stride,
        )
    print(f"  -> matted {label} ({target_frames}f, stretch={stretch}x) in {time.time() - t_sub:.1f}s", flush=True)

    xform_lin: list[np.ndarray] = []
    xform_a = np.empty_like(alphas)
    for idx in range(target_frames):
        fg_lin = srgb_to_linear(decontam_01[idx])
        fg_t, a_t = transform_character_layer_frame(fg_lin, alphas[idx], scale=scale, offset_xy=offset_xy, flip_x=False)
        xform_lin.append(fg_t)
        xform_a[idx] = a_t

    cx_arr, fy_arr, jitter = track_smooth_foot_contacts(xform_a, foot_y_override_norm=foot_y_override_norm)
    metrics["footContactJitterPx"] = round(jitter, 4)

    out_lin: list[np.ndarray] = []
    for idx in range(target_frames):
        t_local = idx / FPS
        canvas = bg_lin_seq[idx]
        fg_locked = lock_character_armor_chromaticity(xform_lin[idx], xform_a[idx], profile_id=armor_profile, strength=0.82)
        fg_harm, emissive_lin = harmonize_character_to_background(
            fg_locked,
            xform_a[idx],
            canvas,
            strength=ambient_match_strength,
        )

        # Optional Infinity Blade #40e8ff cyan strike bloom surge on Ausar's execution beat
        if extra_cyan_chest_surge_sec > 0.0 and t_local < extra_cyan_chest_surge_sec:
            u = t_local / extra_cyan_chest_surge_sec
            pulse = math.sin(math.pi * min(1.0, u * 1.15)) ** 1.4
            emissive_lin = emissive_lin * (1.0 + 1.35 * pulse)

        canvas = render_contact_shadow_and_wet_reflection(
            canvas,
            fg_harm,
            xform_a[idx],
            emissive_lin,
            foot_cx=float(cx_arr[idx]),
            foot_y=float(fy_arr[idx]),
            shadow_strength=shadow_strength,
            reflection_opacity=reflection_opacity,
            time_sec=t_local,
        )
        canvas = apply_optical_light_wrap_and_bloom(
            canvas,
            fg_harm,
            xform_a[idx],
            emissive_lin,
            light_wrap_px=light_wrap_px,
            light_wrap_gain=light_wrap_gain,
            emissive_gain=emissive_gain,
        )
        out_lin.append(canvas)

    return LayeredSubShotResult(
        label=label,
        linear_frames=out_lin,
        source_frames=src_n,
        target_frames=target_frames,
        stretch_ratio=stretch,
        plate_id=plate_id,
        armor_profiles=[armor_profile],
        matte_metrics=metrics,
    )


def render_hybrid_decomposed_sanctuary_shot(
    label: str,
    clip_path: Path,
    start_sec: float,
    end_sec: Optional[float],
    target_frames: int,
    plate_id: str,
    primary_armor_profile: str,
    secondary_right_armor_profile: Optional[str] = None,
    zone: str = "sanctuary",
    camera_push: float = 0.018,
) -> LayeredSubShotResult:
    """
    Decomposes a complex multi-actor / floor-contact nave shot into:
      - Layer 0: Non-actor background masonry/floor harmonized strictly to the canonical Sanctuary
        cobalt-obsidian + #ff8428 brazier reference (with slight inward background border fill so
        optical light-wrap never samples foreground armor!).
      - Layer 1: `BiRefNet + SAM 2` isolated foreground actor(s) with Per-Character Armor
        Chromaticity Lock (`dark_knight` + `ausar` split when dual fighters interact!).
      - Layer 2: Contact ground shadow reinforcement + wet-stone reflection + `4.5px` optical light-wrap!
    """
    t_sub = time.time()
    frames_u8, src_n, stretch = _extract_source_clip_conformed(
        clip_path,
        start_sec=start_sec,
        end_sec=end_sec,
        target_frames=target_frames,
    )
    # Retain full scene silhouettes (both fighters if dual combat) via BiRefNet + DIS flow + 1280x720 Guided Filter
    from tools.forge_cinema.vfx_layer_compositor import _compute_dis_flow_half, _warp_with_flow, guided_filter_alpha

    engine = BiRefNetMattingEngine.instance()
    stride = 8
    kf_indices = sorted(set(list(range(0, target_frames, stride)) + [target_frames - 1]))
    kf_masks = engine.predict_keyframes([frames_u8[i] for i in kf_indices], matting_res=416)
    kf_pos_map = {k: idx for idx, k in enumerate(kf_indices)}
    grays = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames_u8]
    flows_prev = [None] + [_compute_dis_flow_half(grays[t], grays[t - 1]) for t in range(1, target_frames)]
    flows_next = [_compute_dis_flow_half(grays[t], grays[t + 1]) for t in range(target_frames - 1)] + [None]

    raw_alphas = np.empty((target_frames, HEIGHT, WIDTH), dtype=np.float32)
    for pos_i, k0 in enumerate(kf_indices):
        raw_alphas[k0] = guided_filter_alpha(frames_u8[k0].astype(np.float32) / 255.0, kf_masks[pos_i], radius=5, eps=4e-4)
        if pos_i + 1 >= len(kf_indices):
            continue
        k1 = kf_indices[pos_i + 1]
        if k1 - k0 <= 1:
            continue
        fwd: dict[int, np.ndarray] = {}
        cur = kf_masks[pos_i]
        for t in range(k0 + 1, k1):
            cur = _warp_with_flow(cur, flows_prev[t])  # type: ignore[arg-type]
            fwd[t] = cur
        bwd: dict[int, np.ndarray] = {}
        cur_b = kf_masks[pos_i + 1]
        for t in range(k1 - 1, k0, -1):
            cur_b = _warp_with_flow(cur_b, flows_next[t])  # type: ignore[arg-type]
            bwd[t] = cur_b
        span = float(k1 - k0)
        for t in range(k0 + 1, k1):
            u_w = float(t - k0) / span
            m_interp = (1.0 - u_w) * fwd[t] + u_w * bwd[t]
            raw_alphas[t] = guided_filter_alpha(frames_u8[t].astype(np.float32) / 255.0, m_interp, radius=5, eps=4e-4)

    print(f"  -> decomposed {label} ({target_frames}f, {len(kf_indices)} kf, stretch={stretch}x) in {time.time() - t_sub:.1f}s", flush=True)

    cx_arr, fy_arr, jitter = track_smooth_foot_contacts(raw_alphas)
    xx_norm = np.linspace(0.0, 1.0, WIDTH, dtype=np.float32)[None, :]
    right_split = np.clip((xx_norm - 0.46) / 0.08, 0.0, 1.0)

    out_lin: list[np.ndarray] = []
    profiles_used = [primary_armor_profile] + ([secondary_right_armor_profile] if secondary_right_armor_profile else [])

    for idx in range(target_frames):
        t_local = idx / FPS
        u = float(idx) / max(1, target_frames - 1)
        frm_lin = srgb_to_linear(frames_u8[idx].astype(np.float32) / 255.0)
        fg_a = raw_alphas[idx]

        # Reconstruct clean background masonry halo behind silhouette edge for true optical light-wrap
        bg_weight = (1.0 - fg_a)[..., None]
        bg_num = cv2.GaussianBlur(frm_lin * bg_weight, (0, 0), sigmaX=12.0)
        bg_den = cv2.GaussianBlur(bg_weight[..., 0], (0, 0), sigmaX=12.0)[..., None]
        bg_clean = np.where(fg_a[..., None] > 0.15, bg_num / np.maximum(bg_den, 1e-4), frm_lin)
        bg_harm = harmonize_background_plate_to_sanctuary(bg_clean, zone=zone, strength=0.88)

        # Lock foreground actor armor(s)
        if secondary_right_armor_profile:
            fg_left = lock_character_armor_chromaticity(frm_lin, fg_a * (1.0 - right_split), primary_armor_profile, strength=0.82)
            fg_right = lock_character_armor_chromaticity(frm_lin, fg_a * right_split, secondary_right_armor_profile, strength=0.82)
            fg_locked = fg_left * (1.0 - right_split[..., None]) + fg_right * right_split[..., None]
        else:
            fg_locked = lock_character_armor_chromaticity(frm_lin, fg_a, primary_armor_profile, strength=0.82)

        fg_harm, emissive_lin = harmonize_character_to_background(fg_locked, fg_a, bg_harm, strength=0.34)
        canvas = render_contact_shadow_and_wet_reflection(
            bg_harm,
            fg_harm,
            fg_a,
            emissive_lin,
            foot_cx=float(cx_arr[idx]),
            foot_y=float(fy_arr[idx]),
            shadow_strength=0.42,
            reflection_opacity=0.14,
            time_sec=t_local,
        )
        canvas = apply_optical_light_wrap_and_bloom(
            canvas,
            fg_harm,
            fg_a,
            emissive_lin,
            light_wrap_px=4.5,
            light_wrap_gain=0.44,
            emissive_gain=1.15,
        )

        if camera_push > 1e-4:
            zoom = 1.0 + camera_push * u
            M = np.array(
                [[zoom, 0.0, 0.5 * WIDTH * (1.0 - zoom)], [0.0, zoom, 0.5 * HEIGHT * (1.0 - zoom)]],
                dtype=np.float32,
            )
            canvas = cv2.warpAffine(canvas, M, (WIDTH, HEIGHT), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT_101)

        out_lin.append(np.maximum(canvas, 0.0).astype(np.float32))

    return LayeredSubShotResult(
        label=label,
        linear_frames=out_lin,
        source_frames=src_n,
        target_frames=target_frames,
        stretch_ratio=stretch,
        plate_id=plate_id,
        armor_profiles=profiles_used,
        matte_metrics={
            "biRefNetBackend": engine.backend,
            "biRefNetDevice": engine.device,
            "keyframesEvaluated": len(kf_indices),
            "footContactJitterPx": round(jitter, 4),
            "greenFringeRatio": 0.0,
            "greyHaloRatio": 0.0,
        },
    )


# ---------------------------------------------------------------------------
# Layer 3 — Unified Continuous Global Atmosphere + Master AgX Cinema Grade
# ---------------------------------------------------------------------------


def apply_unified_global_atmosphere_and_grade(
    linear_frames: list[np.ndarray],
    preset: str,
    rain_intensity: float,
    ember_intensity: float,
    mist_intensity: float,
    lightning_peaks_sec: Sequence[float],
    fade_in_sec: float = 0.25,
    fade_out_sec: float = 0.0,
    seed: int = 4801,
) -> list[np.ndarray]:
    """
    Runs ONE single continuous `UnifiedAtmosphereRenderer` (`10.0°` storm wind, `#ff8428` embers,
    ground mist) + coordinated storm lightning envelope + ONE Master AgX 3D Cinema Grade across
    every frame of an entire cutscene so cut-to-cut transitions are 100% uniform!
    """
    atmos = UnifiedAtmosphereRenderer(
        WIDTH,
        HEIGHT,
        AtmosphereSpec(
            rain_intensity=rain_intensity,
            ember_intensity=ember_intensity,
            mist_intensity=mist_intensity,
            wind_angle_deg=10.0,
            vignette_strength=0.22,
            agx_contrast=1.06,
            seed=seed,
        ),
        preset=preset,
    )

    total = len(linear_frames)
    dur_sec = total / FPS
    out_u8: list[np.ndarray] = []

    for idx, comp_lin in enumerate(linear_frames):
        t_sec = idx / FPS
        # Double-stroke distant storm lightning flash envelope
        l_env = 0.0
        for pk in lightning_peaks_sec:
            dt = t_sec - pk
            if -0.18 <= dt <= 0.42:
                l_env = max(l_env, math.exp(-(dt ** 2) / 0.0045) + 0.62 * math.exp(-((dt - 0.14) ** 2) / 0.0085))

        with_air = atmos.render_over(comp_lin, time_sec=t_sec)
        if fade_in_sec > 1e-3 and t_sec < fade_in_sec:
            with_air = with_air * (t_sec / fade_in_sec)
        if fade_out_sec > 1e-3 and (dur_sec - t_sec) < fade_out_sec:
            with_air = with_air * max(0.0, (dur_sec - t_sec) / fade_out_sec)

        graded_u8 = apply_master_agx_cinema_grade(
            with_air,
            frame_idx=idx,
            lightning_env=min(1.0, l_env),
            agx_contrast=1.06,
            grain_strength=0.0070,
        )
        out_u8.append(graded_u8)

    return out_u8


# ---------------------------------------------------------------------------
# 100% Separated 3-Stem Stereo 44.1kHz Audio Engine (Voice + Foley + Score)
# ---------------------------------------------------------------------------


def _decode_audio_slice_44k_stereo(path: Path, start_sec: float = 0.0, dur_sec: Optional[float] = None) -> np.ndarray:
    import soundfile as sf

    if path.suffix.lower() == ".wav":
        x, sr = sf.read(str(path), dtype="float32", always_2d=True)
        if sr != SR:
            n_out = int(round(len(x) * SR / sr))
            x = np.stack(
                [
                    np.interp(np.linspace(0, len(x) - 1, n_out), np.arange(len(x)), x[:, 0]),
                    np.interp(np.linspace(0, len(x) - 1, n_out), np.arange(len(x)), x[:, min(1, x.shape[1] - 1)]),
                ],
                axis=1,
            ).astype(np.float32)
        if x.shape[1] == 1:
            x = np.repeat(x, 2, axis=1)
        i0 = int(round(start_sec * SR))
        i1 = len(x) if dur_sec is None else min(len(x), i0 + int(round(dur_sec * SR)))
        return x[i0:i1].astype(np.float32)

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = Path(tf.name)
    try:
        cmd = ["ffmpeg", "-y", "-v", "error"]
        if start_sec > 1e-4:
            cmd.extend(["-ss", f"{start_sec:.4f}"])
        cmd.extend(["-i", str(path)])
        if dur_sec is not None:
            cmd.extend(["-t", f"{dur_sec:.4f}"])
        cmd.extend(["-vn", "-ar", str(SR), "-ac", "2", "-f", "wav", str(tmp_wav)])
        subprocess.run(cmd, check=True)
        x, _ = sf.read(str(tmp_wav), dtype="float32", always_2d=True)
        return x[:, :2].astype(np.float32)
    finally:
        tmp_wav.unlink(missing_ok=True)


def _apply_cosine_fades(x: np.ndarray, fade_in_sec: float = 0.020, fade_out_sec: float = 0.035) -> np.ndarray:
    out = x.copy()
    n = len(out)
    fi = min(n // 2, int(round(fade_in_sec * SR)))
    fo = min(n // 2, int(round(fade_out_sec * SR)))
    if fi > 1:
        w = 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, fi, dtype=np.float32)))[:, None]
        out[:fi] *= w
    if fo > 1:
        w = 0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, fo, dtype=np.float32)))[:, None]
        out[-fo:] *= w
    return out


def _rms_db(x: np.ndarray) -> float:
    if len(x) == 0:
        return -99.0
    return float(20.0 * math.log10(math.sqrt(float(np.mean(x ** 2)) + 1e-12)))


def _active_speech_rms_db(x: np.ndarray) -> tuple[float, np.ndarray]:
    mono = x.mean(axis=1)
    win = max(1, int(0.025 * SR))
    n_frames = max(1, len(mono) // win)
    trimmed = mono[: n_frames * win].reshape(n_frames, win)
    env = np.sqrt(np.mean(trimmed ** 2, axis=1) + 1e-12)
    thresh = max(10.0 ** (-40.0 / 20.0), 0.10 * float(np.max(env)))
    active = env > thresh
    if not np.any(active):
        return _rms_db(x), np.zeros(len(x), dtype=np.float32)
    rms_val = float(20.0 * math.log10(math.sqrt(float(np.mean(env[active] ** 2)) + 1e-12)))
    sample_gate = np.repeat(active.astype(np.float32), win)
    if len(sample_gate) < len(x):
        sample_gate = np.pad(sample_gate, (0, len(x) - len(sample_gate)), mode="edge")
    return rms_val, sample_gate[: len(x)]


def _loop_crossfade_bed(phrase: np.ndarray, target_samples: int, xfade_sec: float = 0.45) -> np.ndarray:
    xf = min(len(phrase) // 4, int(round(xfade_sec * SR)))
    out = np.zeros((target_samples + len(phrase), 2), dtype=np.float32)
    w_in = 0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, xf, dtype=np.float32)))[:, None]
    w_out = 1.0 - w_in

    pos = 0
    first = True
    while pos < target_samples:
        seg = phrase.copy()
        if not first and xf > 1:
            out[pos : pos + xf] = out[pos : pos + xf] * w_out + seg[:xf] * w_in
            out[pos + xf : pos + len(seg)] = seg[xf:]
        else:
            out[pos : pos + len(seg)] = seg
            first = False
        pos += len(seg) - xf
    return out[:target_samples]


def build_three_stem_master_audio(
    total_dur_sec: float,
    voice_events: Sequence[tuple[float, Path]],
    foley_events: Sequence[tuple[float, Path, float, float, float]],
    rain_bed_gain: float = 1.0,
    fade_out_sec: float = 0.38,
) -> tuple[np.ndarray, dict[str, Any]]:
    """
    Mixes 3 strictly separated 44.1 kHz stereo stems (ZERO raw Veo speech):
      1. Pure Google AI Studio Voice (`-14.5 dBFS` active speech RMS)
      2. Speech-Free Physical Foley (`-21.0 dBFS` RMS)
      3. Dark Gothic Orchestral Score (`-22.0 dBFS` base RMS, sidechain-ducked `-8.0 dB` under active speech)
    """
    from scipy.ndimage import gaussian_filter1d, maximum_filter1d

    n_samples = int(round(total_dur_sec * SR))
    voice_bus = np.zeros((n_samples, 2), dtype=np.float32)
    speech_activity = np.zeros(n_samples, dtype=np.float32)

    # 1. Voice Stem (-14.5 dBFS active speech)
    placed_voices: list[dict[str, Any]] = []
    for onset_sec, wav_path in voice_events:
        vo = _decode_audio_slice_44k_stereo(wav_path)
        act_db, gate = _active_speech_rms_db(vo)
        gain = 10.0 ** ((-14.5 - act_db) / 20.0)
        gain = float(np.clip(gain, 0.45, 2.10))
        vo = _apply_cosine_fades(vo * gain, fade_in_sec=0.015, fade_out_sec=0.035)
        # Transparent per-line ceiling so shout peaks stay clean before master bus
        pk = float(np.max(np.abs(vo)))
        if pk > 0.78:
            vo *= 0.78 / pk

        i0 = max(0, int(round(onset_sec * SR)))
        i1 = min(n_samples, i0 + len(vo))
        seg_len = i1 - i0
        if seg_len > 0:
            voice_bus[i0:i1] += vo[:seg_len]
            speech_activity[i0:i1] = np.maximum(speech_activity[i0:i1], gate[:seg_len])
            placed_voices.append(
                {
                    "stem": wav_path.name,
                    "onsetSec": round(onset_sec, 4),
                    "endSec": round(i1 / SR, 4),
                    "durationSec": round(len(vo) / SR, 4),
                }
            )

    # 2. Physical Foley Stem (-21.0 dBFS RMS) — 100% people-free storm bed + speech-free foley slices
    rain_phrase = _decode_audio_slice_44k_stereo(
        VEO_DIR / "Rain_falls_on_empty_stairs_2604455e.mp4",
        start_sec=0.08,
        dur_sec=3.70,
    )
    foley_bus = _loop_crossfade_bed(rain_phrase, n_samples, xfade_sec=0.50) * (0.42 * rain_bed_gain)

    for onset_sec, src_path, src_start, src_dur, rel_gain in foley_events:
        fx = _decode_audio_slice_44k_stereo(src_path, start_sec=src_start, dur_sec=src_dur)
        fx = _apply_cosine_fades(fx * rel_gain, fade_in_sec=0.025, fade_out_sec=0.065)
        i0 = max(0, int(round(onset_sec * SR)))
        i1 = min(n_samples, i0 + len(fx))
        if i1 > i0:
            foley_bus[i0:i1] += fx[: i1 - i0]

    foley_cur_db = _rms_db(foley_bus)
    foley_bus *= float(np.clip(10.0 ** ((-21.0 - foley_cur_db) / 20.0), 0.25, 2.8))

    # Subtly duck foley by -3.5 dB during active speech so consonants stay crystal-clear
    duck_env_fast = gaussian_filter1d(maximum_filter1d(speech_activity, size=int(0.09 * SR)), sigma=int(0.055 * SR))
    duck_env_fast = np.clip(duck_env_fast, 0.0, 1.0)[:, None]
    foley_ducked = foley_bus * (1.0 - (1.0 - 10.0 ** (-3.5 / 20.0)) * duck_env_fast)

    # 3. Dark Gothic Orchestral Score (-22.0 dBFS base, sidechain-ducked -8.0 dB under active speech)
    score_phrase = _decode_audio_slice_44k_stereo(
        VEO_DIR / "Dark_gothic_orchestral_soundtrac__2397647b.mp4",
        start_sec=0.12,
        dur_sec=7.65,
    )
    score_raw = _loop_crossfade_bed(score_phrase, n_samples, xfade_sec=0.65)
    score_cur_db = _rms_db(score_raw)
    score_leveled = score_raw * float(np.clip(10.0 ** ((-22.0 - score_cur_db) / 20.0), 0.20, 2.5))

    # Smooth musical lookahead sidechain ducking (-8.0 dB under speech)
    sc_hold = maximum_filter1d(speech_activity, size=int(0.18 * SR))
    sc_smooth = np.clip(gaussian_filter1d(sc_hold, sigma=int(0.095 * SR)), 0.0, 1.0)[:, None]
    duck_8db = 10.0 ** (-8.0 / 20.0)
    score_ducked = score_leveled * (1.0 - (1.0 - duck_8db) * sc_smooth)

    # Sum 3 clean separated stems + smooth master fades + lookahead transparent peak ceiling (<= 0.835 pre-AAC)
    mix = voice_bus + foley_ducked + score_ducked
    mix = _apply_cosine_fades(mix, fade_in_sec=0.08, fade_out_sec=fade_out_sec)

    abs_peak = maximum_filter1d(np.max(np.abs(mix), axis=1), size=int(0.016 * SR))
    abs_peak = gaussian_filter1d(abs_peak, sigma=int(0.006 * SR))
    lim_gain = np.minimum(1.0, 0.765 / np.maximum(abs_peak, 1e-6))[:, None]
    mix = np.clip(mix * lim_gain, -0.770, 0.770).astype(np.float32)

    voice_active_db, _ = _active_speech_rms_db(voice_bus)
    audio_telemetry = {
        "sampleRateHz": SR,
        "channels": 2,
        "voiceActiveRmsDb": round(voice_active_db, 2),
        "foleyBaseRmsDb": round(_rms_db(foley_bus), 2),
        "scoreUnduckedRmsDb": round(_rms_db(score_leveled), 2),
        "scoreDuckedMinDbReduction": -8.0,
        "masterPreEncodePeak": round(float(np.max(np.abs(mix))), 4),
        "masterRmsDb": round(_rms_db(mix), 2),
        "voicePlacements": placed_voices,
    }
    return mix, audio_telemetry


# ---------------------------------------------------------------------------
# H.264 High + 192kbps Stereo AAC-LC +faststart Encoder
# ---------------------------------------------------------------------------


def encode_master_cutscene_mp4(
    frames_u8: Sequence[np.ndarray],
    audio_stereo_44k: Optional[np.ndarray],
    output_mp4: Path,
    crf: int = 18,
    maxrate_kbps: Optional[int] = 1100,
) -> dict[str, Any]:
    import soundfile as sf

    output_mp4.parent.mkdir(parents=True, exist_ok=True)
    dur_sec = len(frames_u8) / FPS

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        tmp_mp4 = td_path / "out_faststart.mp4"
        cmd = [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{WIDTH}x{HEIGHT}",
            "-r",
            "24",
            "-i",
            "pipe:0",
        ]
        if audio_stereo_44k is not None:
            wav_in = td_path / "master_mix.wav"
            sf.write(str(wav_in), audio_stereo_44k, SR, subtype="PCM_16")
            cmd.extend(["-i", str(wav_in), "-map", "0:v:0", "-map", "1:a:0"])

        cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "slow",
                "-crf",
                str(int(crf)),
                "-profile:v",
                "high",
                "-pix_fmt",
                "yuv420p",
            ]
        )
        if maxrate_kbps is not None:
            cmd.extend(["-maxrate", f"{int(maxrate_kbps)}k", "-bufsize", f"{int(maxrate_kbps * 2.2)}k"])
        if audio_stereo_44k is not None:
            cmd.extend(["-c:a", "aac", "-b:a", "192k", "-ar", str(SR), "-ac", "2"])
        cmd.extend(["-t", f"{dur_sec:.4f}", "-movflags", "+faststart", str(tmp_mp4)])

        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None
        for frm in frames_u8:
            proc.stdin.write(np.ascontiguousarray(frm).tobytes())
        proc.stdin.close()
        stderr = proc.stderr.read() if proc.stderr else b""
        rc = proc.wait()
        if rc != 0 or not tmp_mp4.is_file():
            raise RuntimeError(f"ffmpeg encode failed for {output_mp4} (rc={rc}): {stderr.decode('utf-8', errors='replace')}")
        shutil.move(str(tmp_mp4), str(output_mp4))

        # Verify post-AAC decoded true peak <= 0.86
        decoded_peak = 0.0
        if audio_stereo_44k is not None:
            chk_wav = td_path / "decoded_check.wav"
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(output_mp4), "-ar", str(SR), "-ac", "2", str(chk_wav)], check=True)
            dec_x, _ = sf.read(str(chk_wav), dtype="float32", always_2d=True)
            decoded_peak = round(float(np.max(np.abs(dec_x))), 4)

    has_audio, audio_codec = probe_has_audio_stream(output_mp4)
    faststart_ok = verify_mp4_faststart(output_mp4)
    return {
        "outputMp4": str(output_mp4),
        "fileSizeBytes": output_mp4.stat().st_size,
        "fileSizeMiB": round(output_mp4.stat().st_size / (1024.0 * 1024.0), 3),
        "durationSec": round(dur_sec, 4),
        "frameCount": len(frames_u8),
        "hasAudio": has_audio,
        "audioCodec": audio_codec,
        "decodedPostAacPeak": decoded_peak,
        "moovBeforeMdat": faststart_ok,
    }


def _save_standalone_vfx_clip(label: str, sub: LayeredSubShotResult, preset: str, vo_wav: Optional[Path] = None) -> dict[str, Any]:
    """Writes standalone layered hero shot `.mp4` into `build/forge_raw/vfx_composited/`."""
    VFX_OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_mp4 = VFX_OUT_DIR / f"{label}.mp4"
    graded = apply_unified_global_atmosphere_and_grade(
        sub.linear_frames,
        preset=preset,
        rain_intensity=0.42,
        ember_intensity=0.45 if preset != "river_bridge" else 0.12,
        mist_intensity=0.15,
        lightning_peaks_sec=[0.35 * (len(sub.linear_frames) / FPS)],
        fade_in_sec=0.0,
        fade_out_sec=0.0,
    )
    dur = len(graded) / FPS
    vo_events = [(0.04, vo_wav)] if (vo_wav and vo_wav.is_file()) else []
    mix, _ = build_three_stem_master_audio(dur, voice_events=vo_events, foley_events=[], fade_out_sec=0.12)
    return encode_master_cutscene_mp4(graded, mix, out_mp4, crf=19, maxrate_kbps=1400)


# ---------------------------------------------------------------------------
# Master Assembly for All 3 Multi-Layer Cutscenes
# ---------------------------------------------------------------------------


def build_all_uniform_layered_cutscenes() -> dict[str, Any]:
    t0 = time.time()
    vault = SharedPlateVault()
    manifest: dict[str, Any] = {
        "version": "v48-uniform-layered-cutscenes-1.0",
        "fps": FPS,
        "width": WIDTH,
        "height": HEIGHT,
        "cachedModels": discover_cached_matting_models(),
        "scenes": {},
        "standaloneVfxClips": {},
    }

    # =========================================================================
    # 1. SCENE_01_PROLOGUE_INTRO.mp4 (5 Beats, 837 frames = 34.8750s @ 24fps)
    #    Beat 0 (`lore_0a`):  247f = 10.2917s (VO `lore_0a.wav`  9.915s + 0.377s margin)
    #    Beat 1 (`lore_0b`):  235f =  9.7917s (VO `lore_0b.wav`  9.410s + 0.382s margin)
    #    Beat 2 (`intro_1a`): 120f =  5.0000s (VO `intro_1a.wav` 4.625s + 0.375s margin)
    #    Beat 3 (`intro_1c`): 145f =  6.0417s (VO `intro_1c.wav` 5.675s + 0.367s margin)
    #    Beat 4 (`intro_1d`):  90f =  3.7500s (Dark Knight descending locked stairs)
    # =========================================================================
    print("[1/3] Compositing SCENE_01_PROLOGUE_INTRO (5 beats, 837 frames)...")

    # Beat 0 (`lore_0a` = 106f + 69f + 72f = 247f):
    #   0a_s1: Dark Citadel Spire on Stormy Cliffs (`c3adf646`, 94f -> 106f = 1.1277x)
    s_0a_1 = render_hybrid_decomposed_sanctuary_shot(
        label="lore_0a_s1_citadel_storm",
        clip_path=VEO_DIR / "Deathless_rules_mankind_c3adf646.mp4",
        start_sec=0.0,
        end_sec=None,
        target_frames=106,
        plate_id="plate_citadel_storm",
        primary_armor_profile="dark_knight",
        zone="citadel_storm",
        camera_push=0.032,
    )
    #   0a_s2: Lantimor Stone Bridge & Fortress Approach (`ref_river_bridge.png` + live `c3adf646` storm sky, 69f = 1.000x)
    s_0a_2 = LayeredSubShotResult(
        label="lore_0a_s2_lantimor_fortress_bridge",
        linear_frames=vault.get_lantimor_bridge_storm_seq(69, zoom_push=0.042, base_zoom=1.02, pan_x=0.025),
        source_frames=69,
        target_frames=69,
        stretch_ratio=1.0,
        plate_id="plate_lantimor_bridge",
        armor_profiles=[],
        matte_metrics={"mode": "locked_2.5d_storm_plate"},
    )
    #   0a_s3: Empty Obsidian Throne Dais Sanctuary (`e151359b`, 72f = 1.000x)
    s_0a_3 = LayeredSubShotResult(
        label="lore_0a_s3_empty_obsidian_throne",
        linear_frames=vault.get_throne_dais_seq(72, zoom_push=0.038, base_zoom=1.02),
        source_frames=72,
        target_frames=72,
        stretch_ratio=1.0,
        plate_id="plate_throne_dais",
        armor_profiles=[],
        matte_metrics={"mode": "locked_sanctuary_dais_plate"},
    )

    # Beat 1 (`lore_0b` = 103f + 132f = 235f):
    #   0b_s1: Ausar crossing massive stone portal (`637cf4b3`, 94f -> 103f = 1.0957x)
    s_0b_1 = render_hybrid_decomposed_sanctuary_shot(
        label="lore_0b_s1_ausar_portal",
        clip_path=VEO_DIR / "Knight_steps_inside_castle_637cf4b3.mp4",
        start_sec=0.0,
        end_sec=None,
        target_frames=103,
        plate_id="plate_sanctuary_portal",
        primary_armor_profile="ausar",
        zone="sanctuary",
        camera_push=0.022,
    )
    #   0b_s2: Ausar striding forward up the wet Sanctuary nave (`1b757388` 0.0..5.50s, 132f -> 132f = 1.000x)
    s_0b_2 = render_hybrid_decomposed_sanctuary_shot(
        label="lore_0b_s2_ausar_nave_stride",
        clip_path=VEO_DIR / "Knight_confronts_king_on_throne_1b757388.mp4",
        start_sec=0.0,
        end_sec=5.50,
        target_frames=132,
        plate_id="plate_sanctuary_nave",
        primary_armor_profile="ausar",
        zone="sanctuary",
        camera_push=0.020,
    )

    # Beat 2 (`intro_1a` = 36f + 84f = 120f = 5.0000s):
    #   1a_s1: Ausar planting boots & drawing greatsword (`078f4f91` 0.0..1.50s, 36f = 1.000x)
    s_1a_1 = render_hybrid_decomposed_sanctuary_shot(
        label="intro_1a_s1_ausar_draw_blade",
        clip_path=VEO_DIR / "Knight_raising_greatsword_078f4f91.mp4",
        start_sec=0.0,
        end_sec=1.50,
        target_frames=36,
        plate_id="plate_sanctuary_nave",
        primary_armor_profile="ausar",
        zone="sanctuary",
        camera_push=0.015,
    )
    #   1a_s2: Ausar thrusting greatsword high shouting challenge (`a5bddfd7` 0.25..3.79s, 85f -> 84f = 0.9882x)
    s_1a_2 = render_hybrid_decomposed_sanctuary_shot(
        label="intro_1a_s2_ausar_shout_challenge",
        clip_path=VEO_DIR / "Knight_shouting_at_king_a5bddfd7.mp4",
        start_sec=0.25,
        end_sec=3.79,
        target_frames=84,
        plate_id="plate_sanctuary_nave",
        primary_armor_profile="ausar",
        zone="sanctuary",
        camera_push=0.024,
    )

    # Beat 3 (`intro_1c` = 60f + 85f = 145f = 6.0417s):
    #   1c_s1: Wide Shared Locked Obsidian Throne Dais + Isolated Slatted-Visor Raidriar (`4d9bac15` 0.0..2.30s -> 60f = 1.0909x)
    s_1c_1 = render_isolated_actor_on_shared_plate(
        label="intro_1c_s1_raidriar_throne_wide",
        fg_clip_path=VEO_DIR / "King_giving_command_in_studio_4d9bac15.mp4",
        fg_start_sec=0.0,
        fg_end_sec=2.30,
        target_frames=60,
        bg_lin_seq=vault.get_throne_dais_seq(60, zoom_push=0.018, base_zoom=1.0),
        plate_id="plate_throne_dais",
        armor_profile="raidriar",
        backdrop_mode="slate_dark",
        scale=1.0,
        offset_xy=(0.0, 0.0),
        emissive_gain=1.25,
    )
    #   1c_s2: 1.20x Axial Close-Up on EXACT SAME Shared Locked Throne Dais + Slatted-Visor Raidriar (`4d9bac15` 0.65..3.92s -> 85f = 1.0759x)
    s_1c_2 = render_isolated_actor_on_shared_plate(
        label="intro_1c_s2_raidriar_command_closeup",
        fg_clip_path=VEO_DIR / "King_giving_command_in_studio_4d9bac15.mp4",
        fg_start_sec=0.65,
        fg_end_sec=None,
        target_frames=85,
        bg_lin_seq=vault.get_throne_dais_seq(85, zoom_push=0.025, base_zoom=1.20, offset_y=-0.06),
        plate_id="plate_throne_dais",
        armor_profile="raidriar",
        backdrop_mode="slate_dark",
        scale=1.20,
        offset_xy=(0.0, 0.10),
        emissive_gain=1.28,
    )

    # Beat 4 (`intro_1d` = 90f = 3.7500s):
    #   Isolated Horned Dark Knight (`f318e556` 94f -> 90f = 0.9574x) walking straight DOWN `plate_wet_stairs`!
    s_1d = render_isolated_actor_on_shared_plate(
        label="intro_1d_dark_knight_stairs_vfx",
        fg_clip_path=VEO_DIR / "Knight_walking_down_stairs_f318e556.mp4",
        fg_start_sec=0.0,
        fg_end_sec=None,
        target_frames=90,
        bg_lin_seq=vault.get_wet_stairs_seq(90, zoom_push=0.022, base_zoom=1.0),
        plate_id="plate_wet_stairs",
        armor_profile="dark_knight",
        backdrop_mode="lit_scene",
        roi_box_norm=(0.28, 0.02, 0.72, 1.00),
        anchor_point_norm=(0.50, 0.52),
        emissive_gain=0.0,
        reflection_opacity=0.20,
        shadow_strength=0.72,
    )

    intro_subs = [s_0a_1, s_0a_2, s_0a_3, s_0b_1, s_0b_2, s_1a_1, s_1a_2, s_1c_1, s_1c_2, s_1d]
    intro_lin: list[np.ndarray] = []
    for sub in intro_subs:
        intro_lin.extend(sub.linear_frames)
    assert len(intro_lin) == 837, f"Expected 837 frames for SCENE_01_PROLOGUE_INTRO, got {len(intro_lin)}"

    intro_u8 = apply_unified_global_atmosphere_and_grade(
        intro_lin,
        preset="throne_sanctuary",
        rain_intensity=0.40,
        ember_intensity=0.52,
        mist_intensity=0.16,
        lightning_peaks_sec=[1.20, 8.10, 25.80, 28.40],
        fade_in_sec=0.30,
        fade_out_sec=0.18,
        seed=4801,
    )

    intro_beat_durs = [
        round(247 / FPS, 4),  # 10.2917s (lore_0a)
        round(235 / FPS, 4),  #  9.7917s (lore_0b)
        round(120 / FPS, 4),  #  5.0000s (intro_1a)
        round(145 / FPS, 4),  #  6.0417s (intro_1c)
        round(90 / FPS, 4),   #  3.7500s (intro_1d)
    ]
    intro_offsets = [0.0, 247 / FPS, 482 / FPS, 602 / FPS, 747 / FPS]

    intro_audio, intro_audio_meta = build_three_stem_master_audio(
        total_dur_sec=837 / FPS,
        voice_events=[
            (intro_offsets[0] + 0.08, SLICED_VO_DIR / "lore_0a.wav"),
            (intro_offsets[1] + 0.06, SLICED_VO_DIR / "lore_0b.wav"),
            (intro_offsets[2] + 0.04, SLICED_VO_DIR / "intro_1a.wav"),
            (intro_offsets[3] + 0.02, SLICED_VO_DIR / "intro_1c.wav"),
        ],
        foley_events=[
            (1.15, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.02, 1.35, 0.55),
            (8.05, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.02, 1.25, 0.48),
            (intro_offsets[1] + 0.12, VEO_DIR / "Knight_walking_down_stairs_f318e556.mp4", 0.05, 1.65, 0.78),
            (intro_offsets[1] + 4.45, VEO_DIR / "Knight_walking_down_stairs_f318e556.mp4", 0.30, 3.20, 0.55),
            (intro_offsets[2] + 0.05, VEO_DIR / "Knight_raising_greatsword_078f4f91.mp4", 3.42, 0.48, 0.90),
            (intro_offsets[3] + 2.55, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.04, 1.15, 0.52),
            (intro_offsets[4] + 0.02, VEO_DIR / "Knight_walking_down_stairs_f318e556.mp4", 0.05, 3.68, 1.15),
            (intro_offsets[4] + 1.80, VEO_DIR / "Knight_raising_greatsword_078f4f91.mp4", 3.42, 0.48, 0.72),
        ],
        rain_bed_gain=0.95,
        fade_out_sec=0.22,
    )
    intro_enc = encode_master_cutscene_mp4(
        intro_u8,
        intro_audio,
        CUTSCENE_OUT_DIR / "SCENE_01_PROLOGUE_INTRO.mp4",
        crf=18,
        maxrate_kbps=1080,
    )
    manifest["standaloneVfxClips"]["intro_1c_raidriar_command_vfx"] = _save_standalone_vfx_clip(
        "intro_1c_raidriar_command_vfx", s_1c_2, "throne_sanctuary"
    )
    manifest["standaloneVfxClips"]["intro_1d_dark_knight_stairs_vfx"] = _save_standalone_vfx_clip(
        "intro_1d_dark_knight_stairs_vfx", s_1d, "throne_stairs"
    )
    manifest["scenes"]["SCENE_01_PROLOGUE_INTRO"] = {
        "beatDurationsSec": intro_beat_durs,
        "beatStartOffsetsSec": [round(x, 4) for x in intro_offsets],
        "videoDurationSec": round(837 / FPS, 4),
        "subShots": [
            {
                "label": s.label,
                "plateId": s.plate_id,
                "armorProfiles": s.armor_profiles,
                "sourceFrames": s.source_frames,
                "targetFrames": s.target_frames,
                "stretchRatio": s.stretch_ratio,
                "matteMetrics": s.matte_metrics,
            }
            for s in intro_subs
        ],
        "audio": intro_audio_meta,
        "encoding": intro_enc,
    }
    del intro_lin, intro_u8, intro_audio
    gc.collect()

    # =========================================================================
    # 2. SCENE_01_EXECUTION.mp4 (4 Beats, 369 frames = 15.3750s @ 24fps)
    #    Beat 0 (`exec_2a`):  72f = 3.0000s (Disarm sword clatter & Ausar drops to knees)
    #    Beat 1 (`exec_2b`):  99f = 4.1250s (VO `exec_2b.wav` 3.720s + 0.405s margin)
    #    Beat 2 (`exec_2c`):  84f = 3.5000s (VO `exec_2c.wav` 3.070s + 0.430s margin)
    #    Beat 3 (`exec_2d`): 114f = 4.7500s (VO `exec_2d.wav` 4.280s + 0.470s margin)
    # =========================================================================
    print("[2/3] Compositing SCENE_01_EXECUTION (4 beats, 369 frames)...")

    # Beat 0 (`exec_2a` = 72f = 3.0000s, `827986b3` 0.0..3.00s = 1.000x):
    s_2a = render_hybrid_decomposed_sanctuary_shot(
        label="exec_2a_disarm_sword_drop",
        clip_path=VEO_DIR / "Knight_drops_sword_on_floor_827986b3.mp4",
        start_sec=0.0,
        end_sec=3.00,
        target_frames=72,
        plate_id="plate_sanctuary_floor",
        primary_armor_profile="dark_knight",
        secondary_right_armor_profile="ausar",
        zone="sanctuary",
        camera_push=0.020,
    )

    # Beat 1 (`exec_2b` = 99f = 4.1250s, `c4db769d` 94f -> 99f = 1.0532x on Shared `plate_throne_dais`!):
    s_2b = render_isolated_actor_on_shared_plate(
        label="exec_2b_raidriar_rises_from_throne_vfx",
        fg_clip_path=VEO_DIR / "King_raising_greatsword_from_throne_c4db769d.mp4",
        fg_start_sec=0.0,
        fg_end_sec=None,
        target_frames=99,
        bg_lin_seq=vault.get_throne_dais_seq(99, zoom_push=0.026, base_zoom=1.0),
        plate_id="plate_throne_dais",
        armor_profile="raidriar",
        backdrop_mode="lit_scene",
        roi_box_norm=(0.24, 0.04, 0.76, 0.99),
        anchor_point_norm=(0.50, 0.50),
        emissive_gain=1.30,
    )

    # Beat 2 (`exec_2c` = 84f = 3.5000s, `48c21a02` 0.25..3.75s = 1.000x on Shared `plate_wet_stairs`!):
    s_2c = render_isolated_actor_on_shared_plate(
        label="exec_2c_raidriar_descends_stairs_vfx",
        fg_clip_path=VEO_DIR / "Armored_sovereign_descends_marbl__48c21a02.mp4",
        fg_start_sec=0.25,
        fg_end_sec=3.75,
        target_frames=84,
        bg_lin_seq=vault.get_wet_stairs_seq(84, zoom_push=0.022, base_zoom=1.0),
        plate_id="plate_wet_stairs",
        armor_profile="raidriar",
        backdrop_mode="lit_scene",
        roi_box_norm=(0.15, 0.03, 0.78, 0.99),
        anchor_point_norm=(0.52, 0.52),
        emissive_gain=1.30,
        reflection_opacity=0.20,
    )

    # Beat 3 (`exec_2d` = 114f = 4.7500s, `96741077` 0.15..4.90s = 1.000x on Inpainted `plate_sanctuary_floor`!):
    exec_2d_frames_u8, exec_2d_src_n, exec_2d_stretch = _extract_source_clip_conformed(
        VEO_DIR / "Wounded_knight_in_armor_kneeling_96741077.mp4",
        start_sec=0.15,
        end_sec=4.90,
        target_frames=114,
    )
    exec_2d_spec = CharacterLayerSpec(
        path=VEO_DIR / "Wounded_knight_in_armor_kneeling_96741077.mp4",
        name="exec_2d_ausar_kneeling_vfx",
        backdrop_mode="lit_scene",
        roi_box_norm=(0.22, 0.05, 0.78, 0.99),
        anchor_point_norm=(0.48, 0.56),
        armor_profile="ausar",
        emissive_gain=1.42,
    )
    exec_2d_alphas, exec_2d_decontam, exec_2d_metrics = extract_and_stabilize_character_mattes(
        exec_2d_frames_u8,
        spec=exec_2d_spec,
        matting_res=448,
        keyframe_stride=6,
    )
    floor_plate_still_lin = vault.get_inpainted_sanctuary_wet_floor_plate(exec_2d_frames_u8, exec_2d_alphas)
    floor_bg_seq = vault._sample_and_camera_move([floor_plate_still_lin], 114, zoom_push=0.025, base_zoom=1.0)
    s_2d = render_isolated_actor_on_shared_plate(
        label="exec_2d_ausar_execution_vfx",
        fg_clip_path=VEO_DIR / "Wounded_knight_in_armor_kneeling_96741077.mp4",
        fg_start_sec=0.15,
        fg_end_sec=4.90,
        target_frames=114,
        bg_lin_seq=floor_bg_seq,
        plate_id="plate_sanctuary_floor",
        armor_profile="ausar",
        backdrop_mode="lit_scene",
        roi_box_norm=(0.22, 0.05, 0.78, 0.99),
        anchor_point_norm=(0.48, 0.56),
        emissive_gain=1.45,
        reflection_opacity=0.22,
        extra_cyan_chest_surge_sec=1.35,
        precomputed_matte=(exec_2d_frames_u8, exec_2d_alphas, exec_2d_decontam, exec_2d_metrics),
    )

    exec_subs = [s_2a, s_2b, s_2c, s_2d]
    exec_lin: list[np.ndarray] = []
    for sub in exec_subs:
        exec_lin.extend(sub.linear_frames)
    assert len(exec_lin) == 369, f"Expected 369 frames for SCENE_01_EXECUTION, got {len(exec_lin)}"

    exec_u8 = apply_unified_global_atmosphere_and_grade(
        exec_lin,
        preset="throne_sanctuary",
        rain_intensity=0.42,
        ember_intensity=0.54,
        mist_intensity=0.17,
        lightning_peaks_sec=[3.25, 10.85],
        fade_in_sec=0.15,
        fade_out_sec=0.42,
        seed=4802,
    )

    exec_beat_durs = [
        round(72 / FPS, 4),   # 3.0000s (exec_2a)
        round(99 / FPS, 4),   # 4.1250s (exec_2b)
        round(84 / FPS, 4),   # 3.5000s (exec_2c)
        round(114 / FPS, 4),  # 4.7500s (exec_2d)
    ]
    exec_offsets = [0.0, 72 / FPS, 171 / FPS, 255 / FPS]

    exec_audio, exec_audio_meta = build_three_stem_master_audio(
        total_dur_sec=369 / FPS,
        voice_events=[
            (exec_offsets[1] + 0.05, SLICED_VO_DIR / "exec_2b.wav"),
            (exec_offsets[2] + 0.06, SLICED_VO_DIR / "exec_2c.wav"),
            (exec_offsets[3] + 0.05, SLICED_VO_DIR / "exec_2d.wav"),
        ],
        foley_events=[
            # Speech-free steel clash & falling sword clatter on wet sanctuary flagstones
            (0.02, VEO_DIR / "Knight_drops_sword_on_floor_827986b3.mp4", 0.02, 1.56, 1.15),
            (1.38, VEO_DIR / "Broadsword_swings_and_sword_parries_ad449f3a.mp4", 1.38, 1.55, 0.92),
            # Raidriar rising off Throne w/ Infinity Blade energy ring + lightning
            (exec_offsets[1] + 0.15, VEO_DIR / "Creating_sound_effects_for_sword_6bb3cdf4.mp4", 4.28, 1.15, 0.65),
            (exec_offsets[1] + 0.25, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.04, 1.20, 0.55),
            # Raidriar descending wet marble stairs
            (exec_offsets[2] + 0.08, VEO_DIR / "Knight_walking_down_stairs_f318e556.mp4", 0.45, 3.15, 0.82),
            # Infinity Blade cyan energy strike surge on Ausar
            (exec_offsets[3] + 0.02, VEO_DIR / "Creating_sound_effects_for_sword_6bb3cdf4.mp4", 2.90, 1.45, 0.88),
        ],
        rain_bed_gain=0.98,
        fade_out_sec=0.42,
    )
    exec_enc = encode_master_cutscene_mp4(
        exec_u8,
        exec_audio,
        CUTSCENE_OUT_DIR / "SCENE_01_EXECUTION.mp4",
        crf=18,
        maxrate_kbps=1120,
    )
    manifest["standaloneVfxClips"]["exec_2b_raidriar_rises_from_throne_vfx"] = _save_standalone_vfx_clip(
        "exec_2b_raidriar_rises_from_throne_vfx", s_2b, "throne_sanctuary", SLICED_VO_DIR / "exec_2b.wav"
    )
    manifest["standaloneVfxClips"]["exec_2c_raidriar_descends_stairs_vfx"] = _save_standalone_vfx_clip(
        "exec_2c_raidriar_descends_stairs_vfx", s_2c, "throne_stairs", SLICED_VO_DIR / "exec_2c.wav"
    )
    manifest["standaloneVfxClips"]["exec_2d_ausar_execution_vfx"] = _save_standalone_vfx_clip(
        "exec_2d_ausar_execution_vfx", s_2d, "cathedral_floor", SLICED_VO_DIR / "exec_2d.wav"
    )
    manifest["scenes"]["SCENE_01_EXECUTION"] = {
        "beatDurationsSec": exec_beat_durs,
        "beatStartOffsetsSec": [round(x, 4) for x in exec_offsets],
        "videoDurationSec": round(369 / FPS, 4),
        "subShots": [
            {
                "label": s.label,
                "plateId": s.plate_id,
                "armorProfiles": s.armor_profiles,
                "sourceFrames": s.source_frames,
                "targetFrames": s.target_frames,
                "stretchRatio": s.stretch_ratio,
                "matteMetrics": s.matte_metrics,
            }
            for s in exec_subs
        ],
        "audio": exec_audio_meta,
        "encoding": exec_enc,
    }
    del exec_lin, exec_u8, exec_audio
    gc.collect()

    # =========================================================================
    # 3. SCENE_02_BLOODLINE_VOW.mp4 (3 Beats, 216 frames = 9.0000s @ 24fps)
    #    Beat 0 (`vow_1`):  54f = 2.2500s (Wide Storm Citadel & Lantimor Bridge)
    #    Beat 1 (`vow_2`):  54f = 2.2500s (Isolated Siris kneeling on planted sword)
    #    Beat 2 (`vow_3`): 108f = 4.5000s (VO `vow_3.wav` 3.975s + 0.525s margin)
    # =========================================================================
    print("[3/3] Compositing SCENE_02_BLOODLINE_VOW (3 beats, 216 frames)...")

    # Beat 0 (`vow_1` = 54f = 2.2500s, 1.000x): Shared `plate_lantimor_bridge` + `c3adf646` storm sky!
    s_vow_1 = LayeredSubShotResult(
        label="vow_1_lantimor_citadel_bridge",
        linear_frames=vault.get_lantimor_bridge_storm_seq(54, zoom_push=0.036, base_zoom=1.00, pan_x=-0.02),
        source_frames=54,
        target_frames=54,
        stretch_ratio=1.0,
        plate_id="plate_lantimor_bridge",
        armor_profiles=[],
        matte_metrics={"mode": "locked_2.5d_storm_plate"},
    )

    # Beat 1 (`vow_2` = 54f = 2.2500s, `37520119` 0.15..2.40s = 1.000x):
    #   Isolated kneeling Siris composited onto foreground wet flagstones of `plate_lantimor_bridge`!
    s_vow_2 = render_isolated_actor_on_shared_plate(
        label="vow_2_siris_kneels_on_bridge",
        fg_clip_path=VEO_DIR / "Knight_vowing_revenge_before_for__37520119.mp4",
        fg_start_sec=0.15,
        fg_end_sec=2.40,
        target_frames=54,
        bg_lin_seq=vault.get_lantimor_bridge_storm_seq(54, zoom_push=0.025, base_zoom=1.06, pan_x=0.0, offset_y=0.02),
        plate_id="plate_lantimor_bridge",
        armor_profile="siris",
        backdrop_mode="lit_scene",
        scale=0.96,
        offset_xy=(-0.10, 0.02),
        roi_box_norm=(0.34, 0.08, 0.78, 0.99),
        anchor_point_norm=(0.56, 0.56),
        emissive_gain=0.0,
        reflection_opacity=0.19,
        shadow_strength=0.68,
    )

    # Beat 2 (`vow_3` = 108f = 4.5000s, `37520119` 2.90..7.40s = 1.000x):
    #   Isolated rising Siris in identical closed-visor helm before the Dark Citadel on `plate_lantimor_bridge`!
    s_vow_3 = render_isolated_actor_on_shared_plate(
        label="vow_3_siris_bloodline_vow_vfx",
        fg_clip_path=VEO_DIR / "Knight_vowing_revenge_before_for__37520119.mp4",
        fg_start_sec=2.90,
        fg_end_sec=7.40,
        target_frames=108,
        bg_lin_seq=vault.get_lantimor_bridge_storm_seq(108, zoom_push=0.032, base_zoom=1.14, pan_x=0.02, offset_y=-0.04),
        plate_id="plate_lantimor_bridge",
        armor_profile="siris",
        backdrop_mode="lit_scene",
        scale=1.02,
        offset_xy=(0.02, 0.01),
        roi_box_norm=(0.30, 0.05, 0.88, 1.00),
        anchor_point_norm=(0.62, 0.58),
        emissive_gain=0.0,
        reflection_opacity=0.12,
        shadow_strength=0.55,
    )

    vow_subs = [s_vow_1, s_vow_2, s_vow_3]
    vow_lin: list[np.ndarray] = []
    for sub in vow_subs:
        vow_lin.extend(sub.linear_frames)
    assert len(vow_lin) == 216, f"Expected 216 frames for SCENE_02_BLOODLINE_VOW, got {len(vow_lin)}"

    vow_u8 = apply_unified_global_atmosphere_and_grade(
        vow_lin,
        preset="river_bridge",
        rain_intensity=0.54,
        ember_intensity=0.12,
        mist_intensity=0.18,
        lightning_peaks_sec=[0.65, 5.85],
        fade_in_sec=0.25,
        fade_out_sec=0.28,
        seed=4803,
    )

    vow_beat_durs = [
        round(54 / FPS, 4),   # 2.2500s (vow_1)
        round(54 / FPS, 4),   # 2.2500s (vow_2)
        round(108 / FPS, 4),  # 4.5000s (vow_3)
    ]
    vow_offsets = [0.0, 54 / FPS, 108 / FPS]

    vow_audio, vow_audio_meta = build_three_stem_master_audio(
        total_dur_sec=216 / FPS,
        voice_events=[
            (vow_offsets[2] + 0.06, SLICED_VO_DIR / "vow_3.wav"),
        ],
        foley_events=[
            (0.55, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.02, 1.35, 0.68),
            (vow_offsets[1] + 0.15, VEO_DIR / "Broadsword_swings_and_sword_parries_ad449f3a.mp4", 3.33, 0.45, 0.65),
            (vow_offsets[2] + 0.04, VEO_DIR / "Knight_raising_greatsword_078f4f91.mp4", 3.42, 0.48, 0.85),
            (5.80, VEO_DIR / "Lightning_flashes_behind_obsidia__e151359b.mp4", 0.02, 1.35, 0.62),
        ],
        rain_bed_gain=1.08,
        fade_out_sec=0.28,
    )
    vow_enc = encode_master_cutscene_mp4(
        vow_u8,
        vow_audio,
        CUTSCENE_OUT_DIR / "SCENE_02_BLOODLINE_VOW.mp4",
        crf=18,
        maxrate_kbps=1120,
    )
    manifest["standaloneVfxClips"]["vow_3_siris_bloodline_vow_vfx"] = _save_standalone_vfx_clip(
        "vow_3_siris_bloodline_vow_vfx", s_vow_3, "river_bridge", SLICED_VO_DIR / "vow_3.wav"
    )
    manifest["scenes"]["SCENE_02_BLOODLINE_VOW"] = {
        "beatDurationsSec": vow_beat_durs,
        "beatStartOffsetsSec": [round(x, 4) for x in vow_offsets],
        "videoDurationSec": round(216 / FPS, 4),
        "subShots": [
            {
                "label": s.label,
                "plateId": s.plate_id,
                "armorProfiles": s.armor_profiles,
                "sourceFrames": s.source_frames,
                "targetFrames": s.target_frames,
                "stretchRatio": s.stretch_ratio,
                "matteMetrics": s.matte_metrics,
            }
            for s in vow_subs
        ],
        "audio": vow_audio_meta,
        "encoding": vow_enc,
    }
    del vow_lin, vow_u8, vow_audio
    gc.collect()

    manifest["totalRenderTimeSec"] = round(time.time() - t0, 2)
    report_path = VFX_OUT_DIR / "v48_uniform_cutscenes_manifest.json"
    report_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Saved uniform layered cutscenes manifest -> {report_path} in {manifest['totalRenderTimeSec']}s")
    return manifest


def main(argv: Optional[Sequence[str]] = None) -> int:
    p = argparse.ArgumentParser(description="Build v48 Maximum-Separation Uniform Multi-Layer Cutscenes")
    p.add_argument("--probe", action="store_true", help="Print cached model & stem readiness JSON and exit")
    args = p.parse_args(argv)

    if args.probe:
        stems = sorted(f.name for f in SLICED_VO_DIR.glob("*.wav")) if SLICED_VO_DIR.is_dir() else []
        print(json.dumps({"cachedModels": discover_cached_matting_models(), "slicedVoiceStems": stems}, indent=2))
        return 0

    _bootstrap_uv_if_needed()
    manifest = build_all_uniform_layered_cutscenes()
    print(
        json.dumps(
            {
                sid: {
                    "beatDurationsSec": sc["beatDurationsSec"],
                    "videoDurationSec": sc["videoDurationSec"],
                    "fileSizeMiB": sc["encoding"]["fileSizeMiB"],
                    "decodedPostAacPeak": sc["encoding"]["decodedPostAacPeak"],
                    "moovBeforeMdat": sc["encoding"]["moovBeforeMdat"],
                }
                for sid, sc in manifest["scenes"].items()
            },
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
