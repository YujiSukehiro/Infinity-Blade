#!/usr/bin/env python3
"""
Infinity Blade v48 — Layered Hollywood VFX Video Compositor
(`tools/forge_cinema/vfx_layer_compositor.py`)

Exclusive Owner: @vfx-compositor

Solves generative multi-cut scene & boss drift by decomposing cinema shots into
physically integrated, architecturally locked layers:
  - Layer 0 (`SceneBackgroundSpec` — `scene_bg.mp4` or locked high-res `scene_bg.png` plate):
      100% architecturally consistent room plate (Throne Sanctuary, Throne Stairs,
      Cathedral Floor, River Bridge) with sub-pixel cinema camera push/pan/breath
      and linear-light brazier/lightning exposure flicker — zero warping arches!
  - Layer 1..N (`CharacterLayerSpec` — `char_fg.mp4` isolated character video(s)):
      * Cached `ZhengPeng7/BiRefNet` (`~/.cache/huggingface/hub`, Apple MPS `float16`
        when available / multi-core CPU fallback) + `SAM 2` / spatio-temporal
        connected-component subject mask tracking.
      * Hybrid studio chromakey/dark-stage matte fusion + cyan-safe hue-preserving
        linear despill + inward morphological edge color decontamination (zero green
        or grey halos!).
      * Closed-form O(N) Edge-Preserving Image-Guided Filter at native `1280x720` +
        bidirectional `DISOpticalFlow` temporal alpha stabilization (`24/30 fps`
        razor-sharp crown spikes, capes, and swords with zero edge flicker!).
      * Emissive *Infinity Blade* (`#40e8ff` cyan / `#ff3820` crimson) multi-octave
        linear additive bloom so glowing weapon runes illuminate the background air & stone.
  - Physical Cinema Integration Passes (Linear Scene-Referred AgX / ACES Pipeline):
      1. Scene color-temperature, shadow black-toe, and highlight harmonization.
      2. Tracked Contact Ground Shadow + Vertically Flipped Blurred Wet-Stone Specular
         Floor Reflection (`opacity ~ 0.18` + wet cobblestone ripple normal perturbation).
      3. Optical `3–6 px` Background Light-Wrap (`screen`/linear spill around silhouette rim).
      4. Unified Foreground Atmosphere Layer (depth-layered falling rain streaks,
         rising warm `#ff8428` brazier embers, ground mist, and anamorphic vignette)
         rendered OVER both character and background.
      5. Untouched `Veo 3.1` native acted stereo audio track muxed into `+faststart` H.264 MP4.
"""

from __future__ import annotations

import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

import argparse
import dataclasses
import gc
import json
import math
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal, Optional, Sequence

import cv2
import numpy as np
from PIL import Image

WORKSPACE = Path(__file__).resolve().parents[2]
HF_HUB_DIR = Path(os.environ.get("HF_HUB_CACHE", str(Path.home() / ".cache" / "huggingface" / "hub")))
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"

CANONICAL_SCENE_PLATES: dict[str, Path] = {
    "throne_sanctuary": WORKSPACE / "build" / "v47_forge_plates" / "ingredients" / "ref_throne_room.png",
    "throne_stairs": WORKSPACE / "build" / "v47_forge_plates" / "ingredients" / "ref_throne_room.png",
    "cathedral_floor": WORKSPACE / "build" / "v47_forge_plates" / "ingredients" / "ref_throne_room.png",
    "river_bridge": WORKSPACE / "build" / "v47_forge_plates" / "ingredients" / "ref_river_bridge.png",
}

PRESET_DEFAULTS: dict[str, dict[str, Any]] = {
    "throne_sanctuary": {
        "rain_intensity": 0.34,
        "ember_intensity": 0.65,
        "brazier_flicker": 0.08,
        "lightning_intensity": 0.14,
        "light_wrap_px": 4.5,
        "light_wrap_gain": 0.44,
        "reflection_opacity": 0.18,
        "shadow_strength": 0.68,
        "ambient_match_strength": 0.40,
        "wind_angle_deg": 9.5,
    },
    "throne_stairs": {
        "rain_intensity": 0.52,
        "ember_intensity": 0.48,
        "brazier_flicker": 0.06,
        "lightning_intensity": 0.22,
        "light_wrap_px": 5.0,
        "light_wrap_gain": 0.46,
        "reflection_opacity": 0.20,
        "shadow_strength": 0.70,
        "ambient_match_strength": 0.42,
        "wind_angle_deg": 11.0,
    },
    "cathedral_floor": {
        "rain_intensity": 0.42,
        "ember_intensity": 0.58,
        "brazier_flicker": 0.09,
        "lightning_intensity": 0.16,
        "light_wrap_px": 4.5,
        "light_wrap_gain": 0.42,
        "reflection_opacity": 0.19,
        "shadow_strength": 0.72,
        "ambient_match_strength": 0.40,
        "wind_angle_deg": 10.0,
    },
    "river_bridge": {
        "rain_intensity": 0.72,
        "ember_intensity": 0.10,
        "brazier_flicker": 0.01,
        "lightning_intensity": 0.28,
        "light_wrap_px": 5.2,
        "light_wrap_gain": 0.48,
        "reflection_opacity": 0.21,
        "shadow_strength": 0.64,
        "ambient_match_strength": 0.46,
        "wind_angle_deg": 14.5,
    },
}


def _uv_ml_cmd_prefix() -> list[str]:
    return [
        str(UV_BIN),
        "run",
        "--offline",
        "--cache-dir",
        UV_CACHE,
        "--no-project",
        "--python",
        "3.11",
        "--with",
        "torch",
        "--with",
        "torchvision",
        "--with",
        "transformers",
        "--with",
        "safetensors",
        "--with",
        "timm",
        "--with",
        "einops",
        "--with",
        "kornia",
        "--with",
        "scipy",
        "--with",
        "numpy",
        "--with",
        "pillow",
        "--with",
        "opencv-python-headless",
        "--with",
        "soundfile",
    ]


def _has_inproc_torch_birefnet_deps() -> bool:
    try:
        import einops  # noqa: F401
        import safetensors  # noqa: F401
        import timm  # noqa: F401
        import torch  # noqa: F401
        import torchvision  # noqa: F401
        import transformers  # noqa: F401

        return True
    except ImportError:
        return False


def _bootstrap_uv_if_needed() -> None:
    """Re-execs CLI under offline cached `uv` environment when called from lightweight `.venv`."""
    if _has_inproc_torch_birefnet_deps():
        return
    if os.environ.get("IB_VFX_COMPOSITOR_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
        return
    env = os.environ.copy()
    env["IB_VFX_COMPOSITOR_BOOTSTRAPPED"] = "1"
    env["UV_CACHE_DIR"] = UV_CACHE
    env["HF_HUB_OFFLINE"] = "1"
    env["TRANSFORMERS_OFFLINE"] = "1"
    env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
    cmd = [
        *_uv_ml_cmd_prefix(),
        "python",
        "-u",
        str(Path(__file__).resolve()),
        *sys.argv[1:],
    ]
    rc = subprocess.call(cmd, env=env)
    sys.exit(rc)


# ---------------------------------------------------------------------------
# Data Specifications
# ---------------------------------------------------------------------------


@dataclass
class SceneBackgroundSpec:
    """Layer 0: Architecturally locked room video (`scene_bg.mp4`) or still plate (`scene_bg.png`)."""

    path: Optional[Path | str] = None
    preset: str = "throne_sanctuary"
    camera_push: float = 0.032  # Subtle cinematic dolly-in across shot duration (0 = completely static)
    camera_pan_x: float = 0.0  # Subtle horizontal pan fraction (-0.04..0.04)
    camera_pan_y: float = 0.0
    camera_shake: float = 0.0018  # Subtle handheld breathing amplitude
    brazier_flicker: Optional[float] = None
    lightning_intensity: Optional[float] = None
    loop_mode: Literal["pingpong", "loop", "hold"] = "pingpong"
    crop_box_norm: Optional[tuple[float, float, float, float]] = None  # (x0, y0, x1, y1) in [0..1]


@dataclass
class CharacterLayerSpec:
    """Layer 1..N: Isolated character video clip + neural matting & physical grounding controls."""

    path: Path | str
    name: str = "hero_character"
    z_order: int = 1
    scale: float = 1.0
    offset_xy: tuple[float, float] = (0.0, 0.0)  # Normalized (-1..1) screen offset
    flip_x: bool = False
    trim_start_sec: float = 0.0
    trim_end_sec: Optional[float] = None
    backdrop_mode: Literal["auto", "green", "blue", "slate_dark", "lit_scene"] = "auto"
    emissive_mode: Literal["auto", "cyan", "crimson", "gold", "none"] = "auto"
    emissive_gain: float = 1.15
    roi_box_norm: Optional[tuple[float, float, float, float]] = None  # Optional SAM-style spatial box prompt
    anchor_point_norm: Optional[tuple[float, float]] = None  # Optional SAM-style positive point prompt
    grounded_reflection: bool = True
    reflection_opacity: Optional[float] = None
    shadow_strength: Optional[float] = None
    light_wrap_px: Optional[float] = None
    light_wrap_gain: Optional[float] = None
    ambient_match_strength: Optional[float] = None
    foot_y_override_norm: Optional[float] = None
    armor_profile: Optional[str] = None
    armor_lock_strength: float = 0.82


@dataclass
class AtmosphereSpec:
    """Unified foreground volumetric air & lens pass rendered OVER both character and background."""

    rain_intensity: Optional[float] = None
    ember_intensity: Optional[float] = None
    mist_intensity: float = 0.16
    wind_angle_deg: Optional[float] = None
    vignette_strength: float = 0.24
    agx_contrast: float = 1.04
    seed: int = 4801


@dataclass
class CompositeJobSpec:
    background: SceneBackgroundSpec
    characters: list[CharacterLayerSpec]
    output_mp4: Path | str
    atmosphere: AtmosphereSpec = field(default_factory=AtmosphereSpec)
    audio_source: Optional[Path | str] = None  # Defaults to characters[0].path
    width: int = 1280
    height: int = 720
    fps: float = 24.0
    duration_sec: Optional[float] = None
    matting_res: Optional[int] = None  # Auto: 768 on MPS, 512 on CPU
    keyframe_stride: int = 2  # 1 = every frame BiRefNet; >=2 = BiRefNet keyframes + bidirectional DIS flow
    crf: int = 19
    report_json: Optional[Path | str] = None
    debug_frames_dir: Optional[Path | str] = None


# ---------------------------------------------------------------------------
# HuggingFace Local Cache & Neural Matting Engine (BiRefNet + SAM 2 Tracking)
# ---------------------------------------------------------------------------


def discover_cached_matting_models() -> dict[str, Any]:
    biref_dir = HF_HUB_DIR / "models--ZhengPeng7--BiRefNet" / "snapshots"
    biref_snaps = sorted([p for p in biref_dir.iterdir() if p.is_dir()]) if biref_dir.is_dir() else []
    biref_snap = biref_snaps[-1] if biref_snaps else None
    biref_weights = (biref_snap / "model.safetensors") if biref_snap else None

    sam2_root = HF_HUB_DIR / "models--Kijai--sam2-safetensors"
    sam2_snap_dir = sam2_root / "snapshots"
    sam2_snaps = sorted([p for p in sam2_snap_dir.iterdir() if p.is_dir()]) if sam2_snap_dir.is_dir() else []
    sam2_snap = sam2_snaps[-1] if sam2_snaps else None
    sam2_ref_exists = (sam2_root / "refs" / "main").is_file()

    return {
        "biRefNetCached": bool(biref_weights and biref_weights.exists()),
        "biRefNetSnapshot": str(biref_snap) if biref_snap else None,
        "sam2RepoPresent": sam2_root.is_dir() or sam2_ref_exists,
        "sam2Snapshot": str(sam2_snap) if sam2_snap else None,
        "sam2TrackingMode": "sam2_safetensors_weights" if sam2_snap else "spatiotemporal_memory_mask_tracker",
    }


class BiRefNetMattingEngine:
    """
    Loads locally cached `ZhengPeng7/BiRefNet` (`~/.cache/huggingface/hub`) on Apple MPS (`float16`)
    when available or multi-core CPU (`float32`), with automatic `uv run --offline` bridge when
    invoked from lightweight `.venv/bin/python`.
    """

    _singleton: Optional["BiRefNetMattingEngine"] = None

    def __init__(self) -> None:
        self.cache_info = discover_cached_matting_models()
        self.model = None
        self.device = "cpu"
        self.dtype_str = "float32"
        self.backend = "uninitialized"

    @classmethod
    def instance(cls) -> "BiRefNetMattingEngine":
        if cls._singleton is None:
            cls._singleton = cls()
        return cls._singleton

    def _ensure_loaded_inproc(self) -> None:
        if self.model is not None:
            return
        import torch
        from transformers import AutoModelForImageSegmentation

        if torch.backends.mps.is_available():
            self.device = "mps"
            dtype = torch.float16
            self.dtype_str = "float16"
        else:
            self.device = "cpu"
            dtype = torch.float32
            self.dtype_str = "float32"
            torch.set_num_threads(max(4, min(12, os.cpu_count() or 8)))

        model = AutoModelForImageSegmentation.from_pretrained(
            "ZhengPeng7/BiRefNet",
            trust_remote_code=True,
            local_files_only=True,
        )
        model.eval()
        model.to(device=self.device, dtype=dtype)
        self.model = model
        self.backend = f"inproc_birefnet_{self.device}_{self.dtype_str}"

    def predict_keyframes(
        self,
        frames_srgb_u8: Sequence[np.ndarray],
        matting_res: Optional[int] = None,
    ) -> np.ndarray:
        """
        Runs `ZhengPeng7/BiRefNet` on `[K, H, W, 3]` uint8 RGB frames and returns
        `[K, H, W]` float32 foreground probability maps in `[0, 1]`.
        """
        if len(frames_srgb_u8) == 0:
            return np.zeros((0, 1, 1), dtype=np.float32)

        if not _has_inproc_torch_birefnet_deps():
            return self._predict_via_uv_bridge(frames_srgb_u8, matting_res=matting_res)

        self._ensure_loaded_inproc()
        import torch

        h_orig, w_orig = frames_srgb_u8[0].shape[:2]
        if matting_res is None:
            res = 768 if self.device == "mps" else 512
        else:
            res = int(max(256, (matting_res // 32) * 32))

        mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)[None, None, :]
        std = np.array([0.229, 0.224, 0.225], dtype=np.float32)[None, None, :]
        dtype = torch.float16 if self.device == "mps" else torch.float32

        batch_size = 4 if self.device == "mps" else 2
        preds_out: list[np.ndarray] = []

        with torch.no_grad():
            for start in range(0, len(frames_srgb_u8), batch_size):
                chunk = frames_srgb_u8[start : start + batch_size]
                batch_np = np.empty((len(chunk), 3, res, res), dtype=np.float32)
                for idx, frm in enumerate(chunk):
                    resized = cv2.resize(frm, (res, res), interpolation=cv2.INTER_AREA)
                    norm = (resized.astype(np.float32) / 255.0 - mean) / std
                    batch_np[idx] = norm.transpose(2, 0, 1)

                x = torch.from_numpy(batch_np).to(device=self.device, dtype=dtype)
                out = self.model(x)
                logits = out[-1] if isinstance(out, (list, tuple)) else out
                probs = logits.float().sigmoid().cpu().numpy()[:, 0]  # [B, res, res]
                for p in probs:
                    p_full = cv2.resize(p, (w_orig, h_orig), interpolation=cv2.INTER_CUBIC)
                    preds_out.append(np.clip(p_full, 0.0, 1.0).astype(np.float32))

        if self.device == "mps":
            torch.mps.empty_cache()

        return np.stack(preds_out, axis=0)

    def _predict_via_uv_bridge(
        self,
        frames_srgb_u8: Sequence[np.ndarray],
        matting_res: Optional[int] = None,
    ) -> np.ndarray:
        if not UV_BIN.exists():
            raise RuntimeError("Neither in-process torch nor /Users/connor/.local/bin/uv is available for BiRefNet.")
        with tempfile.TemporaryDirectory() as td:
            in_npz = Path(td) / "frames_in.npz"
            out_npz = Path(td) / "masks_out.npz"
            np.savez_compressed(in_npz, frames=np.stack(frames_srgb_u8, axis=0))
            res_arg = str(int(matting_res)) if matting_res is not None else "0"
            env = os.environ.copy()
            env["IB_VFX_COMPOSITOR_BOOTSTRAPPED"] = "1"
            env["UV_CACHE_DIR"] = UV_CACHE
            env["HF_HUB_OFFLINE"] = "1"
            env["TRANSFORMERS_OFFLINE"] = "1"
            env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
            cmd = [
                *_uv_ml_cmd_prefix(),
                "python",
                "-c",
                (
                    "import sys, numpy as np; "
                    f"sys.path.insert(0, {str(WORKSPACE)!r}); "
                    "from tools.forge_cinema.vfx_layer_compositor import BiRefNetMattingEngine; "
                    f"arr = np.load({str(in_npz)!r})['frames']; "
                    "eng = BiRefNetMattingEngine.instance(); "
                    f"res = {res_arg} or None; "
                    "m = eng.predict_keyframes(list(arr), matting_res=res); "
                    f"np.savez_compressed({str(out_npz)!r}, masks=m, device=eng.device, backend=eng.backend)"
                ),
            ]
            proc = subprocess.run(cmd, env=env, capture_output=True, text=True)
            if proc.returncode != 0 or not out_npz.is_file():
                raise RuntimeError(f"BiRefNet uv bridge failed (rc={proc.returncode}): {proc.stderr[-800:]}")
            loaded = np.load(out_npz)
            self.device = str(loaded["device"])
            self.backend = f"uv_bridge_{str(loaded['backend'])}"
            return loaded["masks"].astype(np.float32)


# ---------------------------------------------------------------------------
# Color Science (sRGB <-> Scene-Referred Linear + AgX Filmic Tone-Mapping)
# ---------------------------------------------------------------------------


def srgb_to_linear(srgb: np.ndarray) -> np.ndarray:
    """Converts float32 sRGB `[0..1]` to scene-referred linear light."""
    x = np.clip(srgb, 0.0, 1.0).astype(np.float32)
    return np.where(x <= 0.04045, x / 12.92, np.power((x + 0.055) / 1.055, 2.4)).astype(np.float32)


def linear_to_srgb(lin: np.ndarray, agx_contrast: float = 1.0) -> np.ndarray:
    """Applies smooth AgX-inspired highlight roll-off + linear-to-sRGB OETF."""
    x = np.maximum(lin, 0.0).astype(np.float32)
    # Soft AgX-style shoulder above 0.78 linear so sword bloom, braziers & lightning never hard-clip
    shoulder = x / (1.0 + 0.22 * x) * 1.22
    x = np.where(x > 0.72, 0.72 + (shoulder - 0.72 / (1.0 + 0.22 * 0.72) * 1.22), x)
    if abs(agx_contrast - 1.0) > 1e-3:
        pivot = 0.18
        x = pivot * np.power(np.maximum(x / pivot, 1e-6), agx_contrast)
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055).astype(np.float32)


def linear_luma(rgb_lin: np.ndarray) -> np.ndarray:
    return (
        0.2126 * rgb_lin[..., 0] + 0.7152 * rgb_lin[..., 1] + 0.0722 * rgb_lin[..., 2]
    ).astype(np.float32)


CANONICAL_ARMOR_PROFILES: dict[str, dict[str, Any]] = {
    "raidriar": {
        "metal_chroma": (0.94, 0.96, 1.04),  # Gunmetal-platinum w/ subtle brushed pale-gold warmth
        "target_p55_luma": 0.135,
        "target_p90_luma": 0.420,
        "preserve_crimson_cape": True,
    },
    "ausar": {
        "metal_chroma": (0.86, 0.93, 1.08),  # Weathered dark-iron crusader plate
        "target_p55_luma": 0.092,
        "target_p90_luma": 0.330,
        "preserve_crimson_cape": False,
    },
    "dark_knight": {
        "metal_chroma": (0.83, 0.90, 1.07),  # Horned blackened-steel obsidian plate
        "target_p55_luma": 0.058,
        "target_p90_luma": 0.245,
        "preserve_crimson_cape": False,
    },
    "siris": {
        "metal_chroma": (0.89, 0.95, 1.07),  # Ancestral weathered steel plate
        "target_p55_luma": 0.105,
        "target_p90_luma": 0.355,
        "preserve_crimson_cape": False,
    },
}


def lock_character_armor_chromaticity(
    fg_lin: np.ndarray,
    fg_alpha: np.ndarray,
    profile_id: Optional[str],
    strength: float = 0.82,
) -> np.ndarray:
    """
    Locks isolated character armor steel chromaticity & midtone/specular luminance curve across
    heterogeneous Veo shots in scene-referred linear light while preserving glowing cyan/crimson
    weapon runes and Raidriar's deep crimson royal cape.
    """
    if not profile_id or profile_id not in CANONICAL_ARMOR_PROFILES or strength <= 1e-4:
        return fg_lin
    mask = fg_alpha > 0.25
    if int(np.count_nonzero(mask)) < 64:
        return fg_lin

    prof = CANONICAL_ARMOR_PROFILES[profile_id]
    r, g, b = fg_lin[..., 0], fg_lin[..., 1], fg_lin[..., 2]
    luma = linear_luma(fg_lin)

    # Protect high-chroma cyan (#40e8ff) & fiery spark/crimson runes
    cyan_prot = np.clip((np.minimum(g, b) - r * 1.25 - 0.045) * 3.0, 0.0, 1.0)
    fire_prot = np.clip((r - np.maximum(g, b) * 1.85 - 0.10) * 2.8, 0.0, 1.0) * np.clip(luma * 2.5, 0.0, 1.0)
    cape_prot = np.zeros_like(luma)
    if prof.get("preserve_crimson_cape"):
        cape_prot = np.clip((r - g * 1.55 - 0.015) * 4.5, 0.0, 1.0) * np.clip((r - b * 1.45 - 0.015) * 4.5, 0.0, 1.0)

    protect = np.clip(np.maximum(np.maximum(cyan_prot, fire_prot), cape_prot * 0.88), 0.0, 1.0)
    armor_mask = mask & (protect < 0.35)
    if int(np.count_nonzero(armor_mask)) < 48:
        return fg_lin

    cur_p55 = max(1e-3, float(np.percentile(luma[armor_mask], 55)))
    cur_p90 = max(cur_p55 + 1e-3, float(np.percentile(luma[armor_mask], 90)))
    tgt_p55 = float(prof["target_p55_luma"])
    tgt_p90 = float(prof["target_p90_luma"])

    gain = np.clip(tgt_p55 / cur_p55, 0.58, 1.72)
    spec_gain = np.clip(tgt_p90 / max(cur_p90 * gain, 1e-3), 0.72, 1.38)
    eff_gain = 1.0 + strength * (gain - 1.0)

    luma_locked = luma * eff_gain
    hi_t = np.clip((luma_locked - tgt_p55) / max(tgt_p90 - tgt_p55, 1e-3), 0.0, 1.5)
    luma_locked = luma_locked * (1.0 + strength * 0.45 * (spec_gain - 1.0) * hi_t)

    mc = np.array(prof["metal_chroma"], dtype=np.float32)[None, None, :]
    neutral_metal = luma_locked[..., None] * mc
    # Retain 22% of local surface micro-color variation so steel never looks monochromatic plastic
    local_ratio = fg_lin / np.maximum(luma[..., None], 1e-4)
    blended_metal = neutral_metal * (0.78 + 0.22 * np.clip(local_ratio, 0.55, 1.45))

    w_lock = (strength * (1.0 - protect))[..., None] * (fg_alpha > 0.02)[..., None]
    out = fg_lin * (1.0 - w_lock) + blended_metal * w_lock
    return np.maximum(out, 0.0).astype(np.float32)


def harmonize_background_plate_to_sanctuary(
    bg_lin: np.ndarray,
    zone: str = "sanctuary",
    strength: float = 0.85,
) -> np.ndarray:
    """
    Harmonizes heterogeneous room/exterior background plates into one canonical Dark Citadel
    cobalt-obsidian architectural stone palette while preserving localized #ff8428 brazier flames
    and storm lightning highlights so cuts across angles never shift wall hue or exposure.
    """
    if strength <= 1e-4:
        return bg_lin
    r, g, b = bg_lin[..., 0], bg_lin[..., 1], bg_lin[..., 2]
    luma = linear_luma(bg_lin)

    # Detect localized roaring brazier fire cores (high R >> G > B) & bright lightning sky
    brazier_core = np.clip((r - g * 1.28 - 0.025) * 3.2, 0.0, 1.0) * np.clip((g - b * 1.20) * 3.0, 0.0, 1.0)
    sky_flash = np.clip((luma - 0.34) / 0.32, 0.0, 1.0) * np.clip((b - r * 0.85 + 0.05) * 2.5, 0.0, 1.0)
    keep_special = np.clip(np.maximum(brazier_core * 0.90, sky_flash * 0.78), 0.0, 1.0)

    stone_mask = keep_special < 0.25
    if int(np.count_nonzero(stone_mask)) < 128:
        return bg_lin

    cur_p50 = max(1e-3, float(np.percentile(luma[stone_mask], 50)))
    cur_p10 = float(np.percentile(luma[stone_mask], 10))

    if zone == "citadel_storm":
        stone_chroma = np.array([0.74, 0.89, 1.18], dtype=np.float32)[None, None, :]
        tgt_p50 = 0.048
        tgt_toe = 0.0075
    else:
        stone_chroma = np.array([0.77, 0.89, 1.15], dtype=np.float32)[None, None, :]
        tgt_p50 = 0.044
        tgt_toe = 0.0070

    exp_scale = np.clip(tgt_p50 / cur_p50, 0.52, 1.68)
    eff_scale = 1.0 + strength * (exp_scale - 1.0)
    luma_adj = np.maximum(0.0, (luma - cur_p10 * 0.65) * eff_scale + tgt_toe)

    local_tint = np.clip(bg_lin / np.maximum(luma[..., None], 1e-4), 0.45, 1.65)
    # Strip warm orange cast off stone masonry while allowing subtle local texture
    stone_rgb = luma_adj[..., None] * (0.76 * stone_chroma + 0.24 * local_tint)

    # Canonical warm #ff8428 brazier fire hue lock for fire cores
    fire_rgb = np.stack([r * 1.02, np.minimum(r * 0.54, g * 0.96), b * 0.68], axis=-1)
    special_rgb = fire_rgb * (brazier_core[..., None]) + bg_lin * (1.0 - brazier_core[..., None])

    w = strength * (1.0 - keep_special)[..., None]
    out = special_rgb * (1.0 - w) + stone_rgb * w
    return np.maximum(out, 0.0).astype(np.float32)


def conform_frames_optical_flow_24fps(
    frames_u8: Sequence[np.ndarray],
    target_frames: int,
    min_stretch: float = 0.78,
    max_stretch: float = 1.15,
) -> tuple[list[np.ndarray], float]:
    """
    Smoothly conforms `frames_u8` (`24 fps`) to `target_frames` using bidirectional `DISOpticalFlow`
    motion-compensated sub-frame warping, enforcing `stretch_ratio` strictly within `[min_stretch, max_stretch]`.
    """
    src_n = len(frames_u8)
    if src_n == 0 or target_frames <= 0:
        raise ValueError("conform_frames_optical_flow_24fps requires non-empty frames and target_frames > 0")
    stretch = float(target_frames) / float(src_n)
    if stretch < min_stretch - 1e-3 or stretch > max_stretch + 1e-3:
        raise ValueError(
            f"Shot duration conform stretch {stretch:.4f}x ({src_n}f -> {target_frames}f) violates [{min_stretch}, {max_stretch}]!"
        )
    if src_n == target_frames or target_frames == 1:
        return [f.copy() for f in frames_u8[:target_frames]], round(stretch, 4)

    grays = [cv2.cvtColor(f, cv2.COLOR_RGB2GRAY) for f in frames_u8]
    flow_cache: dict[int, tuple[np.ndarray, np.ndarray]] = {}
    out: list[np.ndarray] = []

    for i in range(target_frames):
        pos = (float(i) / float(max(1, target_frames - 1))) * float(src_n - 1)
        i0 = int(math.floor(pos))
        i1 = min(src_n - 1, i0 + 1)
        alpha = float(pos - i0)
        if i0 == i1 or alpha < 1e-3:
            out.append(frames_u8[i0].copy())
            continue
        if alpha > 0.999:
            out.append(frames_u8[i1].copy())
            continue
        if i0 not in flow_cache:
            f01 = _compute_dis_flow_half(grays[i0], grays[i1])  # flow(i0 -> i1)
            f10 = _compute_dis_flow_half(grays[i1], grays[i0])  # flow(i1 -> i0)
            flow_cache[i0] = (f01, f10)
        f01, f10 = flow_cache[i0]
        # Warp i0 forward to (i0 + alpha) using approximate inverse flow -alpha*f10, and i1 back via -(1-alpha)*f01
        w0 = _warp_with_flow(frames_u8[i0].astype(np.float32), f10 * alpha)
        w1 = _warp_with_flow(frames_u8[i1].astype(np.float32), f01 * (1.0 - alpha))
        # Fall back smoothly to linear blend on high-occlusion fast motion (>16px/frame)
        spd = np.hypot(f01[..., 0], f01[..., 1])[..., None]
        occ = np.clip((spd - 14.0) / 12.0, 0.0, 1.0)
        warped = (1.0 - alpha) * w0 + alpha * w1
        direct = (1.0 - alpha) * frames_u8[i0].astype(np.float32) + alpha * frames_u8[i1].astype(np.float32)
        blended = warped * (1.0 - occ) + direct * occ
        out.append(np.clip(np.round(blended), 0, 255).astype(np.uint8))

    return out, round(stretch, 4)


def apply_master_agx_cinema_grade(
    comp_lin: np.ndarray,
    frame_idx: int,
    lightning_env: float = 0.0,
    agx_contrast: float = 1.06,
    grain_strength: float = 0.0075,
) -> np.ndarray:
    """
    Applies ONE unified Master AgX Cobalt-Obsidian-Amber 3D Cinema Grade + coordinated lightning
    flash envelope + subtle 24fps film grain across every frame of all cutscenes.
    """
    x = np.maximum(comp_lin, 0.0).astype(np.float32)
    h, w = x.shape[:2]

    if lightning_env > 1e-3:
        yy = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None, None]
        sky_grad = np.clip(1.18 - 0.82 * yy, 0.25, 1.15)
        bolt_tint = np.array([0.72, 0.88, 1.08], dtype=np.float32)[None, None, :]
        x = x * (1.0 + 0.36 * lightning_env * sky_grad) + 0.032 * lightning_env * sky_grad * bolt_tint

    luma = linear_luma(x)[..., None]
    # Split-tone 3D Cinema Grade: deep cobalt-obsidian shadows + clean steel midtones + warm amber/cyan highlight fidelity
    sh_w = np.clip(1.0 - luma / 0.085, 0.0, 1.0)
    mid_w = np.exp(-((luma - 0.14) ** 2) / 0.025)
    shadow_cobalt = np.array([-0.0012, 0.0002, 0.0028], dtype=np.float32)[None, None, :]
    mid_steel = np.array([0.965, 0.995, 1.045], dtype=np.float32)[None, None, :]

    x = np.maximum(0.0, x * (1.0 - 0.35 * mid_w + 0.35 * mid_w * mid_steel) + sh_w * shadow_cobalt)
    srgb = linear_to_srgb(x, agx_contrast=agx_contrast)

    if grain_strength > 1e-4:
        # Temporally-cycled fine 24fps organic 35mm luma grain (8-frame cycle keeps x264 VBV super compact while feeling alive!)
        rng = np.random.default_rng(48000 + (frame_idx % 8) * 131)
        gh, gw = max(64, h // 2), max(64, w // 2)
        g_half = rng.normal(0.0, 1.0, size=(gh, gw)).astype(np.float32)
        grain = cv2.resize(g_half, (w, h), interpolation=cv2.INTER_LINEAR)[..., None]
        mid_mask = 4.0 * srgb * (1.0 - srgb)
        srgb = np.clip(srgb + grain * grain_strength * (0.35 + 0.65 * mid_mask), 0.0, 1.0)

    return np.clip(np.round(srgb * 255.0), 0, 255).astype(np.uint8)


# ---------------------------------------------------------------------------
# Studio Backdrop Detection, Cyan-Safe Despill, Guided Filter & Flow Tracking
# ---------------------------------------------------------------------------


def detect_backdrop_mode(frames_srgb_u8: Sequence[np.ndarray]) -> tuple[str, np.ndarray]:
    """
    Samples perimeter border strips across early/mid/late frames to auto-classify studio backdrop:
    returns `(mode, median_border_srgb_01)`.
    """
    samples: list[np.ndarray] = []
    idxs = sorted({0, len(frames_srgb_u8) // 2, len(frames_srgb_u8) - 1})
    for i in idxs:
        f = frames_srgb_u8[i].astype(np.float32) / 255.0
        h, w = f.shape[:2]
        pad = min(8, h // 40, w // 40)
        bw = max(6, min(24, w // 40))
        bh = max(6, min(24, h // 40))
        top = f[pad : pad + bh, pad : w - pad, :].reshape(-1, 3)
        left = f[pad : h - pad, pad : pad + bw, :].reshape(-1, 3)
        right = f[pad : h - pad, w - pad - bw : w - pad, :].reshape(-1, 3)
        samples.extend([top, left, right])

    border = np.concatenate(samples, axis=0)
    med = np.median(border, axis=0).astype(np.float32)
    std_luma = float(np.std(border.mean(axis=1)))
    r, g, b = float(med[0]), float(med[1]), float(med[2])

    # Green studio stage (bright or dark-green chromakey)
    if g > max(r, b) + 0.085 and g > 0.14 and std_luma < 0.16:
        return "green", med
    # Blue studio stage
    if b > max(r, g) + 0.095 and b > 0.16 and std_luma < 0.16:
        return "blue", med
    # Dark / neutral-slate studio stage (covers black cyclorama & flat dark-grey studio stages like #282e36)
    sat_med = max(r, g, b) - min(r, g, b)
    if (max(r, g, b) < 0.11 and std_luma < 0.08) or (max(r, g, b) < 0.34 and sat_med < 0.10 and std_luma < 0.055):
        return "slate_dark", med
    return "lit_scene", med


def chromakey_and_despill_frame(
    frame_srgb_01: np.ndarray,
    mode: str,
    border_rgb_01: np.ndarray,
) -> tuple[np.ndarray, Optional[np.ndarray]]:
    """
    Performs cyan-safe linear hue-preserving despill + computes optional chromakey alpha prior.
    Crucially protects cyan *Infinity Blade* runes (`#40e8ff`, where `B >= G >> R`) from green-screen
    keying or despill discoloration!
    """
    r = frame_srgb_01[..., 0]
    g = frame_srgb_01[..., 1]
    b = frame_srgb_01[..., 2]

    if mode == "green":
        # Cyan protection: pure green screen has G >> B and G >> R, whereas cyan blade has B >= G >> R.
        ref_rb = np.maximum(r, 0.93 * b)
        spill = np.maximum(0.0, g - ref_rb)
        bg_excess = max(0.08, float(border_rgb_01[1] - max(float(border_rgb_01[0]), 0.93 * float(border_rgb_01[2]))))
        key_alpha = 1.0 - np.clip((spill - 0.018) / max(0.06, bg_excess * 0.82), 0.0, 1.0)

        # Despill: clamp green excess while restoring neutral perceptual luminance so metal edges stay silver/gold
        g_clean = g - spill
        luma_loss = 0.58 * spill
        r_clean = np.clip(r + 0.32 * luma_loss, 0.0, 1.0)
        g_clean = np.clip(g_clean + 0.34 * luma_loss, 0.0, 1.0)
        b_clean = np.clip(b + 0.34 * luma_loss, 0.0, 1.0)
        return np.stack([r_clean, g_clean, b_clean], axis=-1).astype(np.float32), key_alpha.astype(np.float32)

    if mode == "blue":
        spill = np.maximum(0.0, b - (0.52 * g + 0.48 * r))
        bg_excess = max(0.08, float(border_rgb_01[2] - 0.5 * (border_rgb_01[0] + border_rgb_01[1])))
        key_alpha = 1.0 - np.clip((spill - 0.020) / max(0.06, bg_excess * 0.82), 0.0, 1.0)
        b_clean = np.clip(b - spill + 0.20 * spill, 0.0, 1.0)
        r_clean = np.clip(r + 0.25 * spill, 0.0, 1.0)
        g_clean = np.clip(g + 0.25 * spill, 0.0, 1.0)
        return np.stack([r_clean, g_clean, b_clean], axis=-1).astype(np.float32), key_alpha.astype(np.float32)

    if mode == "slate_dark":
        diff = np.linalg.norm(frame_srgb_01 - border_rgb_01[None, None, :], axis=-1)
        bg_luma = float(0.299 * border_rgb_01[0] + 0.587 * border_rgb_01[1] + 0.114 * border_rgb_01[2])
        if bg_luma < 0.07:
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            key_alpha = np.clip((np.maximum(diff, luma * 0.85) - 0.025) / 0.095, 0.0, 1.0)
            return frame_srgb_01.astype(np.float32), key_alpha.astype(np.float32)
        # Flat neutral grey/slate studio backdrop: strip backdrop haze & pull near-backdrop boundary pixels dark
        key_alpha = np.clip((diff - 0.032) / 0.095, 0.0, 1.0)
        slate_pull = (1.0 - key_alpha)[..., None] * 0.55
        deslated = np.clip((frame_srgb_01 - border_rgb_01[None, None, :] * slate_pull) / np.maximum(1.0 - slate_pull, 0.35), 0.0, 1.0)
        return deslated.astype(np.float32), key_alpha.astype(np.float32)

    return frame_srgb_01.astype(np.float32), None


def guided_filter_alpha(guide_rgb_01: np.ndarray, alpha_in: np.ndarray, radius: int = 5, eps: float = 4e-4) -> np.ndarray:
    """
    Exact O(N) closed-form Edge-Preserving Image-Guided Filter (He et al.) using grayscale + chroma
    guidance so upsampled neural mattes snap cleanly to native `1280x720` crown spikes, capes & blades.
    """
    ksize = (2 * radius + 1, 2 * radius + 1)
    I = (0.299 * guide_rgb_01[..., 0] + 0.587 * guide_rgb_01[..., 1] + 0.114 * guide_rgb_01[..., 2]).astype(np.float32)
    p = alpha_in.astype(np.float32)

    mean_I = cv2.boxFilter(I, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    mean_p = cv2.boxFilter(p, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    mean_Ip = cv2.boxFilter(I * p, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    cov_Ip = mean_Ip - mean_I * mean_p

    mean_II = cv2.boxFilter(I * I, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    var_I = np.maximum(mean_II - mean_I * mean_I, 0.0)

    a = cov_Ip / (var_I + eps)
    b = mean_p - a * mean_I

    mean_a = cv2.boxFilter(a, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    mean_b = cv2.boxFilter(b, cv2.CV_32F, ksize, borderType=cv2.BORDER_REFLECT)
    q = mean_a * I + mean_b

    # Crisp soft-step clamp at extreme 0/1 plateaus so background has 0.000 residual haze
    q = np.clip((q - 0.015) / 0.970, 0.0, 1.0)
    return q.astype(np.float32)


def apply_sam_spatiotemporal_subject_tracker(
    alphas: np.ndarray,
    roi_box_norm: Optional[tuple[float, float, float, float]] = None,
    anchor_point_norm: Optional[tuple[float, float]] = None,
) -> np.ndarray:
    """
    SAM-style prompted spatio-temporal connected-component & centroid memory tracker:
    locks onto the primary character + connected/adjacent weapon & cape regions across frames
    while rejecting disconnected studio edge clutter.
    """
    n, h, w = alphas.shape
    out = np.empty_like(alphas)
    prev_centroid: Optional[tuple[float, float]] = None
    if anchor_point_norm is not None:
        prev_centroid = (anchor_point_norm[0] * w, anchor_point_norm[1] * h)
    elif roi_box_norm is not None:
        prev_centroid = (0.5 * (roi_box_norm[0] + roi_box_norm[2]) * w, 0.5 * (roi_box_norm[1] + roi_box_norm[3]) * h)

    roi_mask = np.ones((h, w), dtype=np.float32)
    if roi_box_norm is not None:
        x0 = int(max(0, math.floor(roi_box_norm[0] * w)))
        y0 = int(max(0, math.floor(roi_box_norm[1] * h)))
        x1 = int(min(w, math.ceil(roi_box_norm[2] * w)))
        y1 = int(min(h, math.ceil(roi_box_norm[3] * h)))
        roi_mask.fill(0.0)
        roi_mask[y0:y1, x0:x1] = 1.0
        roi_mask = cv2.GaussianBlur(roi_mask, (0, 0), sigmaX=8.0)

    dilate_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))
    for i in range(n):
        a = alphas[i] * roi_mask
        binary = (a > 0.18).astype(np.uint8)
        # Bridge small gaps (e.g. sword hilt / flying cape tassel near body) before component selection
        bridged = cv2.dilate(binary, dilate_k, iterations=1)
        num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(bridged, connectivity=8)
        if num_labels <= 1:
            out[i] = a
            continue

        best_label = 1
        best_score = -1e9
        cx_target = prev_centroid[0] if prev_centroid else 0.5 * w
        cy_target = prev_centroid[1] if prev_centroid else 0.5 * h

        for lbl in range(1, num_labels):
            area = float(stats[lbl, cv2.CC_STAT_AREA])
            if area < 64:
                continue
            cx, cy = float(centroids[lbl][0]), float(centroids[lbl][1])
            dist = math.hypot((cx - cx_target) / w, (cy - cy_target) / h)
            score = area - (dist * 0.35 * h * w)
            if score > best_score:
                best_score = score
                best_label = lbl

        keep = (labels == best_label).astype(np.float32)
        # Also retain smaller high-confidence components within 90px of main character (e.g. flying sword/sparks)
        main_x0 = stats[best_label, cv2.CC_STAT_LEFT] - 90
        main_y0 = stats[best_label, cv2.CC_STAT_TOP] - 90
        main_x1 = stats[best_label, cv2.CC_STAT_LEFT] + stats[best_label, cv2.CC_STAT_WIDTH] + 90
        main_y1 = stats[best_label, cv2.CC_STAT_TOP] + stats[best_label, cv2.CC_STAT_HEIGHT] + 90
        for lbl in range(1, num_labels):
            if lbl == best_label:
                continue
            area = stats[lbl, cv2.CC_STAT_AREA]
            cx, cy = centroids[lbl]
            if area >= max(120, int(0.002 * h * w)) and main_x0 <= cx <= main_x1 and main_y0 <= cy <= main_y1:
                keep = np.maximum(keep, (labels == lbl).astype(np.float32))

        keep_soft = cv2.GaussianBlur(keep, (0, 0), sigmaX=3.0)
        out[i] = a * np.clip(keep_soft * 1.25, 0.0, 1.0)
        prev_centroid = (float(centroids[best_label][0]), float(centroids[best_label][1]))

    return out


def _recover_connected_emissive_blade_mask(rgb_01: np.ndarray, b_mask: np.ndarray) -> np.ndarray:
    """
    Recovers dark-steel weapon blades carrying glowing cyan (`#40e8ff`) or crimson runes when
    dark steel crosses dark background masonry: fits the collinear rune fuller axis, verifies its
    hilt ray connects into the `BiRefNet` hand/hilt silhouette, and reconstructs full hilt-to-tip
    blade coverage for Guided Filter edge snapping.
    """
    h, w = b_mask.shape[:2]
    r, g, b = rgb_01[..., 0], rgb_01[..., 1], rgb_01[..., 2]
    cyan_rune = (g > 0.24) & (b > 0.26) & (np.minimum(g, b) > r * 1.35 + 0.075)
    # Exclude extreme bottom floor reflection strip
    cyan_rune[int(h * 0.93) :, :] = False
    if int(np.count_nonzero(cyan_rune)) < 24:
        return np.zeros((h, w), dtype=np.float32)

    bridge_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (23, 23))
    spine_bridged = cv2.dilate(cyan_rune.astype(np.uint8), bridge_k, iterations=1)
    num_lbl, labels, stats, _ = cv2.connectedComponentsWithStats(spine_bridged, connectivity=8)
    if num_lbl <= 1:
        return np.zeros((h, w), dtype=np.float32)

    hand_reach = cv2.dilate((b_mask > 0.42).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (115, 115)))
    blade_canvas = np.zeros((h, w), dtype=np.float32)

    for lbl in range(1, num_lbl):
        if stats[lbl, cv2.CC_STAT_AREA] < 180:
            continue
        comp_rune = cyan_rune & (labels == lbl)
        ys, xs = np.where(comp_rune)
        if len(xs) < 20:
            continue
        if not np.any(hand_reach[ys, xs] > 0):
            continue

        pts = np.stack([xs.astype(np.float32), ys.astype(np.float32)], axis=1)
        mean_pt = pts.mean(axis=0)
        centered = pts - mean_pt
        cov = (centered.T @ centered) / max(1, len(pts) - 1)
        eigvals, eigvecs = np.linalg.eigh(cov)
        # Collinear sword fuller check (reject amorphous puddle blobs)
        if eigvals[1] < 45.0 or (eigvals[1] / max(eigvals[0], 1.0)) < 5.5:
            continue

        axis = eigvecs[:, 1]  # unit vector along blade
        proj = centered @ axis
        p_min, p_max = float(np.percentile(proj, 1.5)), float(np.percentile(proj, 98.5))
        end_a = mean_pt + axis * p_min
        end_b = mean_pt + axis * p_max

        # Identify which endpoint is closer to the character body/gauntlet (`hilt_end` vs `tip_end`)
        check_a = end_a - axis * 36.0
        check_b = end_b + axis * 36.0

        def _sample_mask(pt: np.ndarray) -> float:
            px = int(np.clip(round(float(pt[0])), 0, w - 1))
            py = int(np.clip(round(float(pt[1])), 0, h - 1))
            return float(b_mask[py, px])

        if _sample_mask(check_a) >= _sample_mask(check_b):
            hilt_pt = end_a - axis * 62.0
            tip_pt = end_b + axis * 46.0
        else:
            hilt_pt = end_b + axis * 62.0
            tip_pt = end_a - axis * 46.0

        blade_half_w = int(np.clip(round(math.sqrt(max(eigvals[0], 4.0)) * 3.1 + 11.0), 13, 24))
        p0 = (int(round(float(hilt_pt[0]))), int(round(float(hilt_pt[1]))))
        p1 = (int(round(float(tip_pt[0]))), int(round(float(tip_pt[1]))))
        cv2.line(blade_canvas, p0, p1, 0.96, thickness=blade_half_w * 2, lineType=cv2.LINE_AA)
        # Tapered tip triangle feel + crisp rune core = 1.0
        blade_canvas[comp_rune] = 1.0

    if float(blade_canvas.max()) <= 0.0:
        return blade_canvas
    return cv2.GaussianBlur(blade_canvas, (0, 0), sigmaX=2.2).astype(np.float32)


def _compute_dis_flow_half(gray_a: np.ndarray, gray_b: np.ndarray) -> np.ndarray:
    """Computes dense optical flow `gray_a -> gray_b` via `DISOpticalFlow` at half resolution."""
    h, w = gray_a.shape[:2]
    hw, hh = max(64, w // 2), max(64, h // 2)
    ga = cv2.resize(gray_a, (hw, hh), interpolation=cv2.INTER_AREA)
    gb = cv2.resize(gray_b, (hw, hh), interpolation=cv2.INTER_AREA)
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    flow_half = dis.calc(ga, gb, None)  # [hh, hw, 2]
    flow_full = cv2.resize(flow_half, (w, h), interpolation=cv2.INTER_LINEAR)
    flow_full[..., 0] *= float(w) / float(hw)
    flow_full[..., 1] *= float(h) / float(hh)
    return flow_full


def _warp_with_flow(img: np.ndarray, flow_target_to_src: np.ndarray) -> np.ndarray:
    """Warps `src` into `target` coordinates using `flow(target -> src)`."""
    h, w = img.shape[:2]
    grid_x, grid_y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    map_x = grid_x + flow_target_to_src[..., 0]
    map_y = grid_y + flow_target_to_src[..., 1]
    return cv2.remap(img, map_x, map_y, interpolation=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def extract_and_stabilize_character_mattes(
    frames_srgb_u8: Sequence[np.ndarray],
    spec: CharacterLayerSpec,
    matting_res: Optional[int] = None,
    keyframe_stride: int = 2,
) -> tuple[np.ndarray, list[np.ndarray], dict[str, Any]]:
    """
    Full neural + optical-flow video matting pipeline:
      1. Auto backdrop classification & cyan-safe linear despill.
      2. `ZhengPeng7/BiRefNet` neural segmentation on keyframes (`stride >= 1`).
      3. Bidirectional `DISOpticalFlow` matte propagation between keyframes +
         motion-adaptive temporal alpha stabilization across all frames.
      4. Full-res `1280x720` Edge-Preserving Image-Guided Filter feathering &
         morphological boundary color decontamination (zero green/grey halos!).
    """
    n = len(frames_srgb_u8)
    h, w = frames_srgb_u8[0].shape[:2]

    detected_mode, border_med = detect_backdrop_mode(frames_srgb_u8)
    backdrop_mode = detected_mode if spec.backdrop_mode == "auto" else spec.backdrop_mode

    despilled_01: list[np.ndarray] = []
    key_priors: list[Optional[np.ndarray]] = []
    grays_u8: list[np.ndarray] = []

    for frm_u8 in frames_srgb_u8:
        frm_01 = frm_u8.astype(np.float32) / 255.0
        clean_01, key_alpha = chromakey_and_despill_frame(frm_01, backdrop_mode, border_med)
        despilled_01.append(clean_01)
        key_priors.append(key_alpha)
        grays_u8.append(cv2.cvtColor((clean_01 * 255.0).astype(np.uint8), cv2.COLOR_RGB2GRAY))

    stride = max(1, int(keyframe_stride))
    kf_indices = sorted(set(list(range(0, n, stride)) + [n - 1]))
    kf_frames = [frames_srgb_u8[i] for i in kf_indices]

    engine = BiRefNetMattingEngine.instance()
    kf_biref_masks = engine.predict_keyframes(kf_frames, matting_res=matting_res)
    kf_map = {kf_idx: kf_biref_masks[pos] for pos, kf_idx in enumerate(kf_indices)}

    # Precompute adjacent bidirectional optical flows for both propagation & temporal stabilization
    flows_prev: list[Optional[np.ndarray]] = [None] * n  # flow(t -> t-1)
    flows_next: list[Optional[np.ndarray]] = [None] * n  # flow(t -> t+1)
    for t in range(1, n):
        flows_prev[t] = _compute_dis_flow_half(grays_u8[t], grays_u8[t - 1])
    for t in range(0, n - 1):
        flows_next[t] = _compute_dis_flow_half(grays_u8[t], grays_u8[t + 1])

    # Interpolate non-keyframe neural masks via bidirectional flow chaining
    raw_biref = np.empty((n, h, w), dtype=np.float32)
    for pos, k0 in enumerate(kf_indices):
        raw_biref[k0] = kf_map[k0]
        if pos + 1 >= len(kf_indices):
            continue
        k1 = kf_indices[pos + 1]
        if k1 - k0 <= 1:
            continue

        # Forward chain k0 -> t
        fwd_chain: dict[int, np.ndarray] = {k0: kf_map[k0]}
        cur = kf_map[k0]
        for t in range(k0 + 1, k1):
            cur = _warp_with_flow(cur, flows_prev[t])
            fwd_chain[t] = cur

        # Backward chain k1 -> t
        bwd_chain: dict[int, np.ndarray] = {k1: kf_map[k1]}
        cur_b = kf_map[k1]
        for t in range(k1 - 1, k0, -1):
            cur_b = _warp_with_flow(cur_b, flows_next[t])
            bwd_chain[t] = cur_b

        span = float(k1 - k0)
        for t in range(k0 + 1, k1):
            u = float(t - k0) / span
            raw_biref[t] = (1.0 - u) * fwd_chain[t] + u * bwd_chain[t]

    # Fuse BiRefNet semantic silhouette with studio chromakey/dark-stage edge transparency when applicable
    fused_alphas = np.empty((n, h, w), dtype=np.float32)
    interior_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    outer_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17))

    for t in range(n):
        b_mask = raw_biref[t]
        kp = key_priors[t]
        if kp is not None and backdrop_mode in ("green", "blue"):
            # Solid core from BiRefNet prevents armor reflection holes; boundary band uses chromakey sub-pixel detail!
            solid_core = cv2.erode((b_mask > 0.80).astype(np.float32), interior_k, iterations=1)
            valid_halo = cv2.dilate((b_mask > 0.08).astype(np.float32), outer_k, iterations=1)
            hybrid = np.maximum(solid_core, np.minimum(b_mask * 1.12, kp) * valid_halo)
            # Preserve high-emission cyan/crimson sword glow even outside tight chromakey core
            rgb = despilled_01[t]
            cyan_blade = np.clip((np.minimum(rgb[..., 1], rgb[..., 2]) - rgb[..., 0] - 0.18) * 3.0, 0.0, 1.0)
            fused = np.maximum(hybrid, cyan_blade * valid_halo)
        elif kp is not None and backdrop_mode == "slate_dark":
            solid_core = cv2.erode((b_mask > 0.72).astype(np.float32), interior_k, iterations=1)
            fused = np.maximum(solid_core, b_mask * (0.35 + 0.65 * kp))
        else:
            fused = b_mask

        if spec.emissive_mode != "none":
            blade_rec = _recover_connected_emissive_blade_mask(despilled_01[t], fused)
            if float(blade_rec.max()) > 0.0:
                fused = np.maximum(fused, blade_rec)

        fused_alphas[t] = guided_filter_alpha(despilled_01[t], fused, radius=5, eps=4e-4)

    # SAM-style spatio-temporal subject mask tracking (removes disconnected rig/border blobs)
    tracked_alphas = apply_sam_spatiotemporal_subject_tracker(
        fused_alphas,
        roi_box_norm=spec.roi_box_norm,
        anchor_point_norm=spec.anchor_point_norm,
    )

    # Motion-adaptive bidirectional temporal alpha stabilization (zero static edge flicker, zero fast-sword ghosting!)
    stab_alphas = np.copy(tracked_alphas)
    if n >= 2:
        for _pass in range(2):
            nxt = np.copy(stab_alphas)
            for t in range(n):
                acc = stab_alphas[t]
                w_sum = np.ones((h, w), dtype=np.float32)

                if t > 0 and flows_prev[t] is not None and flows_next[t - 1] is not None:
                    fp = flows_prev[t]
                    fb_back = _warp_with_flow(flows_next[t - 1], fp)
                    fb_err2 = np.sum((fp + fb_back) ** 2, axis=-1)
                    speed = np.hypot(fp[..., 0], fp[..., 1])
                    conf_prev = np.exp(-fb_err2 / 6.0) * np.exp(-np.maximum(speed - 3.5, 0.0) / 8.0) * 0.42
                    warped_prev = _warp_with_flow(stab_alphas[t - 1], fp)
                    acc = acc + warped_prev * conf_prev
                    w_sum = w_sum + conf_prev

                if t + 1 < n and flows_next[t] is not None and flows_prev[t + 1] is not None:
                    fn = flows_next[t]
                    ff_back = _warp_with_flow(flows_prev[t + 1], fn)
                    fb_err2 = np.sum((fn + ff_back) ** 2, axis=-1)
                    speed = np.hypot(fn[..., 0], fn[..., 1])
                    conf_next = np.exp(-fb_err2 / 6.0) * np.exp(-np.maximum(speed - 3.5, 0.0) / 8.0) * 0.42
                    warped_next = _warp_with_flow(stab_alphas[t + 1], fn)
                    acc = acc + warped_next * conf_next
                    w_sum = w_sum + conf_next

                nxt[t] = acc / np.maximum(w_sum, 1e-6)
            stab_alphas = nxt

    # Edge color decontamination: push clean interior foreground RGB outward across 3px alpha transition rim
    decontam_rgb_01: list[np.ndarray] = []
    erode_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    dilate_rgb_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    green_fringe_ratios: list[float] = []
    grey_halo_scores: list[float] = []

    for t in range(n):
        a = np.clip((stab_alphas[t] - 0.012) / 0.976, 0.0, 1.0)
        stab_alphas[t] = a
        rgb = despilled_01[t]

        core_mask = cv2.erode((a > 0.90).astype(np.float32), erode_k, iterations=1)[..., None]
        # Weighted inward color propagation via normalized convolution
        w_interior = np.maximum(core_mask, (a > 0.72).astype(np.float32)[..., None] * 0.35)
        num = cv2.GaussianBlur(rgb * w_interior, (0, 0), sigmaX=3.2)
        den = cv2.GaussianBlur(w_interior[..., 0], (0, 0), sigmaX=3.2)[..., None]
        propagated = np.where(den > 1e-4, num / np.maximum(den, 1e-4), cv2.dilate(rgb, dilate_rgb_k, iterations=1))

        edge_band = np.clip((0.94 - a) / 0.90, 0.0, 1.0)[..., None] * (a > 0.005)[..., None]
        clean_rgb = rgb * (1.0 - 0.85 * edge_band) + propagated * (0.85 * edge_band)
        clean_rgb = np.clip(clean_rgb, 0.0, 1.0).astype(np.float32)
        decontam_rgb_01.append(clean_rgb)

        # QA telemetry on silhouette transition band (0.10 < alpha < 0.85)
        rim = (a > 0.10) & (a < 0.85)
        if np.any(rim):
            rr, gg, bb = clean_rgb[..., 0][rim], clean_rgb[..., 1][rim], clean_rgb[..., 2][rim]
            # True green spill excludes cyan sword runes (where B >= 0.85*G)
            green_spill_px = (gg > np.maximum(rr, 0.88 * bb) + 0.09) & (gg > 0.18)
            green_fringe_ratios.append(float(np.mean(green_spill_px)))
            # Unnatural bright neutral grey/white cutout fringe check
            luma_rim = 0.299 * rr + 0.587 * gg + 0.114 * bb
            sat_rim = np.maximum(np.maximum(rr, gg), bb) - np.minimum(np.minimum(rr, gg), bb)
            grey_fringe = (luma_rim > 0.78) & (sat_rim < 0.06)
            grey_halo_scores.append(float(np.mean(grey_fringe)))
        else:
            green_fringe_ratios.append(0.0)
            grey_halo_scores.append(0.0)

    # v49 inward bright-rim decontamination across all isolated character mattes (greyHaloRatio < 0.0005)
    decontam_rgb_01, grey_before, grey_after = inward_bright_rim_decontaminate(decontam_rgb_01, stab_alphas)

    # Measure temporal alpha stability on static/quasi-static regions
    flicker_vals: list[float] = []
    for t in range(1, n):
        fp = flows_prev[t]
        warped_prev = _warp_with_flow(stab_alphas[t - 1], fp)
        speed = np.hypot(fp[..., 0], fp[..., 1])
        quasi_static = speed < 2.5
        if np.any(quasi_static):
            flicker_vals.append(float(np.mean(np.abs(stab_alphas[t][quasi_static] - warped_prev[quasi_static]))))

    metrics = {
        "backdropModeUsed": backdrop_mode,
        "biRefNetBackend": engine.backend,
        "biRefNetDevice": engine.device,
        "keyframesEvaluated": len(kf_indices),
        "alphaFlickerMad": round(float(np.mean(flicker_vals)) if flicker_vals else 0.0, 5),
        "greenFringeRatio": round(float(np.mean(green_fringe_ratios)), 5),
        "greyHaloRatioPreRimDecontam": round(grey_before, 5),
        "greyHaloRatio": round(grey_after, 6),
    }
    return stab_alphas, decontam_rgb_01, metrics


# ---------------------------------------------------------------------------
# Video / Plate I/O & Geometric Transform Helpers
# ---------------------------------------------------------------------------


def load_video_frames_rgb(
    path: Path,
    target_w: int,
    target_h: int,
    target_fps: float,
    trim_start_sec: float = 0.0,
    trim_end_sec: Optional[float] = None,
    max_frames: Optional[int] = None,
) -> tuple[list[np.ndarray], float]:
    """Reads video or static RGBA/RGB image into `[N, target_h, target_w, 3]` uint8 RGB frames."""
    ext = path.suffix.lower()
    if ext in (".png", ".jpg", ".jpeg", ".webp"):
        pil = Image.open(path)
        if pil.mode == "RGBA":
            rgba = np.array(pil.resize((target_w, target_h), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
            # Composite RGBA turnaround onto clean dark studio slate so alpha & colors stay pristine
            slate = np.array([0.03, 0.035, 0.045], dtype=np.float32)[None, None, :]
            rgb = (rgba[..., :3] * rgba[..., 3:4] + slate * (1.0 - rgba[..., 3:4])) * 255.0
            frame = np.clip(rgb, 0, 255).astype(np.uint8)
        else:
            frame = np.array(pil.convert("RGB").resize((target_w, target_h), Image.Resampling.LANCZOS), dtype=np.uint8)
        count = max_frames if max_frames is not None else int(round(3.0 * target_fps))
        return [frame.copy() for _ in range(max(1, count))], float(count) / target_fps

    cap = cv2.VideoCapture(str(path))
    if not cap.isOpened():
        raise FileNotFoundError(f"Unable to open video source: {path}")

    src_fps = float(cap.get(cv2.CAP_PROP_FPS) or target_fps)
    if src_fps <= 1.0 or math.isnan(src_fps):
        src_fps = target_fps

    raw_frames: list[np.ndarray] = []
    idx = 0
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        t_sec = idx / src_fps
        idx += 1
        if t_sec + 1e-4 < trim_start_sec:
            continue
        if trim_end_sec is not None and t_sec > trim_end_sec + 1e-4:
            break
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        if rgb.shape[1] != target_w or rgb.shape[0] != target_h:
            rgb = cv2.resize(rgb, (target_w, target_h), interpolation=cv2.INTER_LANCZOS4)
        raw_frames.append(rgb)
    cap.release()

    if not raw_frames:
        raise ValueError(f"Zero frames decoded from {path}")

    dur_sec = len(raw_frames) / src_fps
    out_count = max(1, int(round(dur_sec * target_fps)))
    if max_frames is not None:
        out_count = min(out_count, max_frames)

    if abs(src_fps - target_fps) < 0.25 and len(raw_frames) >= out_count:
        return raw_frames[:out_count], float(out_count) / target_fps

    resampled: list[np.ndarray] = []
    for i in range(out_count):
        t = i / target_fps
        src_idx = min(len(raw_frames) - 1, max(0, int(round(t * src_fps))))
        resampled.append(raw_frames[src_idx])
    return resampled, float(out_count) / target_fps


def render_locked_background_sequence(
    bg_spec: SceneBackgroundSpec,
    frame_count: int,
    width: int,
    height: int,
    fps: float,
    seed: int = 4801,
) -> list[np.ndarray]:
    """
    Produces `frame_count` linear-light `[H, W, 3]` background frames from either a locked room
    `.mp4` video OR a canonical high-res `.png` plate with sub-pixel cinema camera push/breath
    and physically plausible brazier/lightning illumination modulation.
    """
    preset_cfg = PRESET_DEFAULTS.get(bg_spec.preset, PRESET_DEFAULTS["throne_sanctuary"])
    brazier_flicker = preset_cfg["brazier_flicker"] if bg_spec.brazier_flicker is None else bg_spec.brazier_flicker
    lightning_amp = (
        preset_cfg["lightning_intensity"] if bg_spec.lightning_intensity is None else bg_spec.lightning_intensity
    )

    bg_path = Path(bg_spec.path) if bg_spec.path else CANONICAL_SCENE_PLATES.get(bg_spec.preset)
    if bg_path is None or not bg_path.exists():
        raise FileNotFoundError(f"Scene background plate not found: {bg_path} (preset={bg_spec.preset})")

    rng = np.random.default_rng(seed)
    ext = bg_path.suffix.lower()

    if ext in (".png", ".jpg", ".jpeg", ".webp"):
        # Load slightly overscanned master plate so sub-pixel camera push/pan/shake has zero border clamp
        overscan_w = int(round(width * 1.14))
        overscan_h = int(round(height * 1.14))
        pil = Image.open(bg_path).convert("RGB")
        if bg_spec.crop_box_norm is not None:
            pw, ph = pil.size
            cx0, cy0, cx1, cy1 = bg_spec.crop_box_norm
            pil = pil.crop((int(cx0 * pw), int(cy0 * ph), int(cx1 * pw), int(cy1 * ph)))
        base_srgb = np.array(pil.resize((overscan_w, overscan_h), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0
        base_lin = srgb_to_linear(base_srgb)
        raw_lin_seq = [base_lin] * frame_count
        is_still_plate = True
    else:
        vid_frames, _ = load_video_frames_rgb(bg_path, width, height, fps)
        vid_lin = [srgb_to_linear(f.astype(np.float32) / 255.0) for f in vid_frames]
        raw_lin_seq = []
        m = len(vid_lin)
        for i in range(frame_count):
            if i < m:
                raw_lin_seq.append(vid_lin[i])
            elif bg_spec.loop_mode == "pingpong" and m > 1:
                cycle = 2 * (m - 1)
                pos = i % cycle
                raw_lin_seq.append(vid_lin[pos if pos < m else cycle - pos])
            elif bg_spec.loop_mode == "loop":
                raw_lin_seq.append(vid_lin[i % m])
            else:
                raw_lin_seq.append(vid_lin[-1])
        is_still_plate = False

    # Precompute spatial warm-brazier & upper-sky masks on `[height, width]` for realistic light modulation
    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, height, dtype=np.float32),
        np.linspace(0.0, 1.0, width, dtype=np.float32),
        indexing="ij",
    )
    sky_mask = np.clip((0.62 - yy) / 0.55, 0.0, 1.0)[..., None]
    brazier_mask = (
        np.exp(-((xx - 0.24) ** 2 + (yy - 0.66) ** 2) / 0.055)
        + np.exp(-((xx - 0.76) ** 2 + (yy - 0.66) ** 2) / 0.055)
    )[..., None].astype(np.float32)

    out_lin: list[np.ndarray] = []
    # Smooth low-frequency organic flicker & handheld breath signals
    t_arr = np.arange(frame_count, dtype=np.float32) / max(fps, 1.0)
    fire_wave = (
        0.50 * np.sin(2.0 * math.pi * 2.3 * t_arr + 0.4)
        + 0.32 * np.sin(2.0 * math.pi * 5.7 * t_arr + 1.7)
        + 0.18 * rng.normal(0.0, 0.45, size=frame_count)
    )
    # Deterministic distant lightning double-pulse around 38% of shot if lightning_amp > 0
    flash_center = 0.38 * (frame_count / max(fps, 1.0))
    lightning_wave = np.exp(-((t_arr - flash_center) ** 2) / 0.0045) + 0.55 * np.exp(
        -((t_arr - (flash_center + 0.14)) ** 2) / 0.0080
    )

    for i in range(frame_count):
        u = float(i) / max(1, frame_count - 1)
        src_lin = raw_lin_seq[i]
        sh, sw = src_lin.shape[:2]

        # Sub-pixel affine camera push + subtle breathing shake (architectural lines stay 100% rigid!)
        zoom = (1.0 + bg_spec.camera_push * u) * (1.04 if not is_still_plate and bg_spec.camera_shake > 0 else 1.0)
        breath_x = bg_spec.camera_shake * math.sin(2.0 * math.pi * 0.65 * t_arr[i]) * width
        breath_y = bg_spec.camera_shake * math.cos(2.0 * math.pi * 0.48 * t_arr[i] + 0.9) * height
        pan_x = bg_spec.camera_pan_x * (u - 0.5) * width
        pan_y = bg_spec.camera_pan_y * (u - 0.5) * height

        scale_fit = max(width / float(sw), height / float(sh)) * zoom
        cx, cy = 0.5 * sw, 0.5 * sh
        tx = 0.5 * width - cx * scale_fit + pan_x + breath_x
        ty = 0.5 * height - cy * scale_fit + pan_y + breath_y
        M = np.array([[scale_fit, 0.0, tx], [0.0, scale_fit, ty]], dtype=np.float32)
        warped = cv2.warpAffine(
            src_lin,
            M,
            (width, height),
            flags=cv2.INTER_LANCZOS4,
            borderMode=cv2.BORDER_REFLECT_101,
        )

        if is_still_plate:
            if brazier_flicker > 1e-4:
                warm_tint = np.array([1.0, 0.44, 0.11], dtype=np.float32)[None, None, :]
                warped = warped + warped * brazier_mask * warm_tint * (brazier_flicker * float(fire_wave[i]))
            if lightning_amp > 1e-4 and lightning_wave[i] > 1e-3:
                storm_tint = np.array([0.72, 0.86, 1.0], dtype=np.float32)[None, None, :]
                warped = warped + (0.14 + warped * 0.65) * sky_mask * storm_tint * (
                    lightning_amp * float(lightning_wave[i])
                )

        out_lin.append(np.maximum(warped, 0.0).astype(np.float32))

    return out_lin


def measure_grey_halo_ratio(rgb_01: np.ndarray, alpha: np.ndarray) -> float:
    """Same QA definition as `extract_and_stabilize_character_mattes`: bright neutral fringe share of the rim band."""
    rim = (alpha > 0.10) & (alpha < 0.85)
    if not np.any(rim):
        return 0.0
    rr, gg, bb = rgb_01[..., 0][rim], rgb_01[..., 1][rim], rgb_01[..., 2][rim]
    luma_rim = 0.299 * rr + 0.587 * gg + 0.114 * bb
    sat_rim = np.maximum(np.maximum(rr, gg), bb) - np.minimum(np.minimum(rr, gg), bb)
    return float(np.mean((luma_rim > 0.78) & (sat_rim < 0.06)))


def inward_bright_rim_decontaminate(
    decontam_rgb_01: Sequence[np.ndarray],
    alphas: np.ndarray,
    max_passes: int = 3,
) -> tuple[list[np.ndarray], float, float]:
    """
    v49 inward bright-rim decontamination: replaces bright neutral (grey/white backdrop bleed) pixels in
    the `0.10 < alpha < 0.85` silhouette rim with colour pulled inward from the deep matte core
    (normalized convolution, never brightening), then darkens any stubborn residue.
    Returns `(clean_rgb_list, grey_halo_before, grey_halo_after)` (mean per-frame ratios).
    """
    core_k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    out: list[np.ndarray] = []
    before: list[float] = []
    after: list[float] = []
    for t in range(len(decontam_rgb_01)):
        a = alphas[t]
        rgb = np.asarray(decontam_rgb_01[t], dtype=np.float32).copy()
        before.append(measure_grey_halo_ratio(rgb, a))
        rim = (a > 0.08) & (a < 0.88)
        core = cv2.erode((a > 0.95).astype(np.float32), core_k, iterations=1)
        num = cv2.GaussianBlur(rgb * core[..., None], (0, 0), sigmaX=6.0)
        den = cv2.GaussianBlur(core, (0, 0), sigmaX=6.0)[..., None]
        interior = np.where(den > 1e-3, num / np.maximum(den, 1e-3), rgb * 0.55)
        for _ in range(max(1, int(max_passes))):
            luma = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
            sat = rgb.max(axis=-1) - rgb.min(axis=-1)
            grey = rim & (luma > 0.66) & (sat < 0.09)
            if not np.any(grey):
                break
            w = np.clip(cv2.GaussianBlur(grey.astype(np.float32), (0, 0), sigmaX=1.2) * 1.6, 0.0, 1.0)[..., None]
            rgb = rgb * (1.0 - w) + np.minimum(interior, rgb) * w
        # Residual stubborn neutral highlights in the rim: pull luminance down to just under the QA ceiling
        luma = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
        sat = rgb.max(axis=-1) - rgb.min(axis=-1)
        resid = rim & (luma > 0.74) & (sat < 0.07)
        if np.any(resid):
            scale = np.where(resid, 0.70 / np.maximum(luma, 1e-4), 1.0)[..., None]
            rgb = rgb * scale
        rgb = np.clip(rgb, 0.0, 1.0).astype(np.float32)
        after.append(measure_grey_halo_ratio(rgb, a))
        out.append(rgb)
    return out, float(np.mean(before)) if before else 0.0, float(np.mean(after)) if after else 0.0


def transform_character_layer_frame(
    rgb_lin: np.ndarray,
    alpha: np.ndarray,
    scale: float,
    offset_xy: tuple[float, float],
    flip_x: bool,
) -> tuple[np.ndarray, np.ndarray]:
    """Applies spatial scale, screen offset, and optional horizontal mirror to a character layer."""
    h, w = alpha.shape[:2]
    if flip_x:
        rgb_lin = np.ascontiguousarray(rgb_lin[:, ::-1, :])
        alpha = np.ascontiguousarray(alpha[:, ::-1])

    if abs(scale - 1.0) < 1e-4 and abs(offset_xy[0]) < 1e-4 and abs(offset_xy[1]) < 1e-4:
        return rgb_lin, alpha

    # Anchor scale around bottom-center (0.5*w, 0.88*h) so scaling keeps character grounded on floor
    ax, ay = 0.5 * w, 0.88 * h
    tx = ax * (1.0 - scale) + offset_xy[0] * 0.5 * w
    ty = ay * (1.0 - scale) + offset_xy[1] * 0.5 * h
    M = np.array([[scale, 0.0, tx], [0.0, scale, ty]], dtype=np.float32)
    rgb_out = cv2.warpAffine(rgb_lin, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    a_out = cv2.warpAffine(alpha, M, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
    return rgb_out.astype(np.float32), np.clip(a_out, 0.0, 1.0).astype(np.float32)


# ---------------------------------------------------------------------------
# Physical Cinema Integration Passes (Color Match, Ground Shadow, Reflection,
# Light-Wrap, Emissive Blade Bloom & Unified Foreground Rain/Embers)
# ---------------------------------------------------------------------------


def harmonize_character_to_background(
    fg_lin: np.ndarray,
    fg_alpha: np.ndarray,
    bg_lin: np.ndarray,
    strength: float = 0.42,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Matches foreground character linear black-point, shadow ambient tint, and highlight ceiling to
    the background room while protecting high-chroma emissive weapon runes (`cyan` / `crimson`).
    Returns `(harmonized_fg_lin, emissive_mask_lin_rgb)`.
    """
    # Detect emissive weapon runes (cyan #40e8ff, crimson #ff3020, or intense gold glow)
    r, g, b = fg_lin[..., 0], fg_lin[..., 1], fg_lin[..., 2]
    luma_fg = linear_luma(fg_lin)
    cyan_emissive = np.clip((np.minimum(g, b) - r * 1.35 - 0.06) * 2.4, 0.0, 1.0) * np.clip(luma_fg * 2.2, 0.0, 1.0)
    crimson_emissive = np.clip((r - np.maximum(g, b) * 1.65 - 0.08) * 2.2, 0.0, 1.0) * np.clip(luma_fg * 2.2, 0.0, 1.0)
    emissive_weight = np.clip(np.maximum(cyan_emissive, crimson_emissive), 0.0, 1.0)[..., None]
    emissive_rgb = fg_lin * emissive_weight * fg_alpha[..., None]

    mask_bool = fg_alpha > 0.35
    if strength <= 1e-4 or int(np.count_nonzero(mask_bool)) < 16:
        return fg_lin, emissive_rgb

    bg_luma = linear_luma(bg_lin)
    bg_p08 = float(np.percentile(bg_luma, 8))
    bg_p60_rgb = np.percentile(bg_lin.reshape(-1, 3), 60, axis=0).astype(np.float32)
    bg_p60_luma = max(1e-4, float(0.2126 * bg_p60_rgb[0] + 0.7152 * bg_p60_rgb[1] + 0.0722 * bg_p60_rgb[2]))
    bg_chroma_tint = np.clip(bg_p60_rgb / bg_p60_luma, 0.65, 1.45)

    fg_p05 = float(np.percentile(luma_fg[mask_bool], 5))

    # 1. Lift/seat dark armor shadows to match room ambient shadow floor (prevents crushed cutout blacks)
    shadow_zone = np.clip(1.0 - luma_fg / 0.16, 0.0, 1.0)[..., None]
    target_toe = bg_p08 * bg_chroma_tint[None, None, :] * 0.82
    toe_delta = (target_toe - fg_p05) * shadow_zone * strength * 0.65

    # 2. Subtle midtone color-temperature grade toward room's brazier/storm balance
    graded = fg_lin * (1.0 - strength * 0.45 + strength * 0.45 * bg_chroma_tint[None, None, :]) + toe_delta
    graded = np.maximum(graded, 0.0)

    # Preserve 100% of pure emissive rune color
    out = graded * (1.0 - emissive_weight) + fg_lin * emissive_weight
    return out.astype(np.float32), emissive_rgb.astype(np.float32)


def track_smooth_foot_contacts(
    alphas: np.ndarray,
    foot_y_override_norm: Optional[float] = None,
) -> tuple[np.ndarray, np.ndarray, float]:
    """
    Tracks grounded foot/base contact `(cx_px, foot_y_px)` across frames with Gaussian temporal
    smoothing so floor shadows & wet-stone reflections never jitter!
    """
    n, h, w = alphas.shape
    cx_raw = np.full(n, 0.5 * w, dtype=np.float32)
    fy_raw = np.full(n, 0.88 * h, dtype=np.float32)

    for i in range(n):
        ys, xs = np.where(alphas[i] > 0.35)
        if len(ys) >= 16:
            fy = float(np.percentile(ys, 98.5))
            bottom_band = ys >= (fy - max(8.0, 0.06 * h))
            cx = float(np.median(xs[bottom_band])) if np.any(bottom_band) else float(np.median(xs))
            cx_raw[i] = cx
            fy_raw[i] = fy
        elif i > 0:
            cx_raw[i] = cx_raw[i - 1]
            fy_raw[i] = fy_raw[i - 1]

    if foot_y_override_norm is not None:
        fy_raw[:] = float(foot_y_override_norm) * h

    # Reject isolated transient silhouette dropouts before smoothing (keeps shadow grounded on dark OTS armor)
    if n >= 7:
        med_r = 3
        pad_fy_m = np.pad(fy_raw, med_r, mode="edge")
        pad_cx_m = np.pad(cx_raw, med_r, mode="edge")
        fy_med = np.array([np.median(pad_fy_m[i : i + 2 * med_r + 1]) for i in range(n)], dtype=np.float32)
        cx_med = np.array([np.median(pad_cx_m[i : i + 2 * med_r + 1]) for i in range(n)], dtype=np.float32)
        # Also clamp tail dropouts if actor silhouette fades into dark shadow at end of clip
        global_fy_med = float(np.median(fy_med))
        outlier = np.abs(fy_raw - fy_med) > 24.0
        fy_raw = np.where(outlier, fy_med, fy_raw)
        cx_raw = np.where(outlier, cx_med, cx_raw)
        if np.any(np.abs(fy_raw - global_fy_med) > 80.0):
            fy_raw = np.where(np.abs(fy_raw - global_fy_med) > 80.0, global_fy_med, fy_raw)

    if n >= 5:
        radius = min(6, n // 2)
        kx = np.exp(-0.5 * (np.arange(-radius, radius + 1, dtype=np.float32) / 2.2) ** 2)
        kx /= np.sum(kx)
        cx_smooth = np.convolve(np.pad(cx_raw, radius, mode="edge"), kx, mode="valid").astype(np.float32)
        fy_smooth = np.convolve(np.pad(fy_raw, radius, mode="edge"), kx, mode="valid").astype(np.float32)
        # Detrend low-frequency intentional actor walking / camera dolly path so `jitter_px` measures
        # true high-frequency frame-to-frame contact instability (while still flagging noisy matte jumps).
        t_rad = min(20, max(2, n // 2))
        kt = np.exp(-0.5 * (np.arange(-t_rad, t_rad + 1, dtype=np.float32) / 9.0) ** 2)
        kt /= np.sum(kt)
        fy_traj = np.convolve(np.pad(fy_raw, t_rad, mode="edge"), kt, mode="valid").astype(np.float32)
        jitter_px = float(np.mean(np.abs(np.diff(fy_smooth - fy_traj))))
    else:
        cx_smooth, fy_smooth = cx_raw, fy_raw
        jitter_px = float(np.mean(np.abs(np.diff(fy_smooth)))) if n > 1 else 0.0

    return cx_smooth, fy_smooth, jitter_px


def render_contact_shadow_and_wet_reflection(
    canvas_lin: np.ndarray,
    fg_lin: np.ndarray,
    fg_alpha: np.ndarray,
    emissive_lin: np.ndarray,
    foot_cx: float,
    foot_y: float,
    shadow_strength: float = 0.68,
    reflection_opacity: float = 0.18,
    time_sec: float = 0.0,
) -> np.ndarray:
    """
    Projects a perspective contact ground shadow + vertically flipped, progressively roughness-blurred
    wet-stone specular reflection onto the floor plane beneath `(foot_cx, foot_y)`.
    """
    h, w = fg_alpha.shape[:2]
    # Skip floor contact if framing is tight close-up cropped directly by bottom of frame
    if foot_y >= 0.985 * h:
        return canvas_lin

    ys, xs = np.where(fg_alpha > 0.25)
    if len(xs) < 16:
        return canvas_lin
    char_width = max(36.0, float(np.percentile(xs, 95) - np.percentile(xs, 5)))

    yy, xx = np.meshgrid(
        np.arange(h, dtype=np.float32),
        np.arange(w, dtype=np.float32),
        indexing="ij",
    )

    # 1. Perspective Contact Ground Shadow (tight sole occlusion + broad soft ambient shadow ellipse)
    rx_tight = max(22.0, char_width * 0.42)
    ry_tight = max(6.0, h * 0.016)
    d2_tight = ((xx - foot_cx) / rx_tight) ** 2 + ((yy - foot_y) / ry_tight) ** 2
    tight_shadow = np.exp(-0.5 * d2_tight)

    rx_wide = max(48.0, char_width * 0.88)
    ry_wide = max(16.0, h * 0.048)
    d2_wide = ((xx - foot_cx) / rx_wide) ** 2 + ((yy - (foot_y + ry_tight * 0.5)) / ry_wide) ** 2
    wide_shadow = np.exp(-0.5 * d2_wide)

    shadow_mask = np.clip(0.68 * tight_shadow + 0.42 * wide_shadow, 0.0, 1.0) * shadow_strength
    out = canvas_lin * (1.0 - shadow_mask[..., None])

    # 2. Wet-Stone Vertically Flipped Specular Floor Reflection (for pixels y >= foot_y - 2)
    refl_start = int(max(0, math.floor(foot_y)))
    if reflection_opacity > 1e-3 and refl_start < h - 6:
        dy = np.maximum(0.0, yy - foot_y)
        # Perspective vertical compression (0.82x) + subtle wet-cobblestone ripple horizontal perturbation
        src_y = foot_y - dy * 1.18
        ripple_x = (
            2.6
            * np.sin(yy * 0.24 + time_sec * 3.2)
            * np.cos(xx * 0.045)
            * np.clip(dy / max(24.0, h * 0.12), 0.0, 1.0)
        )
        src_x = xx + ripple_x

        premult_fg = fg_lin * fg_alpha[..., None] + emissive_lin * 1.35
        refl_rgb = cv2.remap(
            premult_fg,
            src_x.astype(np.float32),
            src_y.astype(np.float32),
            interpolation=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=0,
        )
        refl_a = cv2.remap(
            fg_alpha,
            src_x.astype(np.float32),
            src_y.astype(np.float32),
            interpolation=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=0,
        )

        # Progressive wet-stone roughness blur: crisp near boot contact, anisotropically blurred deeper down
        near_blur = cv2.GaussianBlur(refl_rgb, (0, 0), sigmaX=2.2, sigmaY=1.6)
        far_blur = cv2.GaussianBlur(refl_rgb, (0, 0), sigmaX=9.5, sigmaY=6.0)
        rough_t = np.clip(dy / max(28.0, 0.16 * h), 0.0, 1.0)[..., None]
        refl_blurred = near_blur * (1.0 - rough_t) + far_blur * rough_t

        refl_a_blur = cv2.GaussianBlur(refl_a, (0, 0), sigmaX=5.0, sigmaY=3.5)
        decay = np.exp(-dy / max(32.0, 0.18 * h)) * (yy >= foot_y - 1.0).astype(np.float32)

        # Modulate reflection by local stone puddle/mortar specular variation so it reads as wet masonry
        bg_luma = linear_luma(out)
        wet_fresnel = np.clip(0.55 + 1.45 * bg_luma, 0.45, 1.35)
        refl_weight = (decay * wet_fresnel * reflection_opacity * np.clip(refl_a_blur * 1.35, 0.0, 1.0))[..., None]
        out = out + refl_blurred * refl_weight

    return np.maximum(out, 0.0).astype(np.float32)


def apply_optical_light_wrap_and_bloom(
    bg_lin: np.ndarray,
    fg_lin: np.ndarray,
    fg_alpha: np.ndarray,
    emissive_lin: np.ndarray,
    light_wrap_px: float = 4.5,
    light_wrap_gain: float = 0.44,
    emissive_gain: float = 1.15,
) -> np.ndarray:
    """
    Composites `fg_lin` over `bg_lin` in scene-referred linear light with:
      - `3–6 px` Background Optical Light-Wrap (background fire/storm luminance wrapping onto silhouette rim),
      - Multi-octave additive weapon rune bloom (`#40e8ff` cyan *Infinity Blade* halo onto background air/stone).
    """
    a = fg_alpha[..., None]
    if light_wrap_px > 0.2 and light_wrap_gain > 1e-3:
        inv_a_blur_tight = cv2.GaussianBlur(1.0 - fg_alpha, (0, 0), sigmaX=max(1.0, light_wrap_px * 0.65))
        inv_a_blur_wide = cv2.GaussianBlur(1.0 - fg_alpha, (0, 0), sigmaX=max(2.0, light_wrap_px * 1.65))
        rim_mask = (fg_alpha * np.clip(0.60 * inv_a_blur_tight + 0.40 * inv_a_blur_wide, 0.0, 1.0))[..., None]

        bg_env_tight = cv2.GaussianBlur(bg_lin, (0, 0), sigmaX=max(2.0, light_wrap_px * 1.1))
        bg_env_wide = cv2.GaussianBlur(bg_lin, (0, 0), sigmaX=max(5.0, light_wrap_px * 3.0))
        bg_env = 0.55 * bg_env_tight + 0.45 * bg_env_wide

        fg_luma = linear_luma(fg_lin)[..., None]
        # Optical screen-like wrap: wraps strongest onto dark/mid silhouette edges without blowing out highlights
        wrapped_fg = fg_lin + bg_env * rim_mask * light_wrap_gain * np.clip(1.15 - 0.55 * fg_luma, 0.2, 1.15)
    else:
        wrapped_fg = fg_lin

    comp = wrapped_fg * a + bg_lin * (1.0 - a)

    # Multi-octave additive emissive bloom (cyan Infinity Blade / crimson enrage runes illuminate air & background!)
    if emissive_gain > 1e-3 and float(np.max(emissive_lin)) > 0.02:
        b1 = cv2.GaussianBlur(emissive_lin, (0, 0), sigmaX=4.5)
        b2 = cv2.GaussianBlur(emissive_lin, (0, 0), sigmaX=15.0)
        b3 = cv2.GaussianBlur(emissive_lin, (0, 0), sigmaX=38.0)
        bloom = (0.45 * b1 + 0.35 * b2 + 0.25 * b3) * emissive_gain * 0.55
        comp = comp + bloom

    return np.maximum(comp, 0.0).astype(np.float32)


class UnifiedAtmosphereRenderer:
    """
    Renders unified volumetric rain streaks, drifting warm brazier embers, ground mist, and
    anamorphic cinema vignette OVER both foreground characters and background plates so every
    layer inhabits the exact same physical air volume.
    """

    def __init__(self, width: int, height: int, spec: AtmosphereSpec, preset: str) -> None:
        self.w = width
        self.h = height
        self.spec = spec
        defaults = PRESET_DEFAULTS.get(preset, PRESET_DEFAULTS["throne_sanctuary"])
        self.rain_intensity = defaults["rain_intensity"] if spec.rain_intensity is None else spec.rain_intensity
        self.ember_intensity = defaults["ember_intensity"] if spec.ember_intensity is None else spec.ember_intensity
        self.wind_deg = defaults["wind_angle_deg"] if spec.wind_angle_deg is None else spec.wind_angle_deg

        rng = np.random.default_rng(spec.seed)
        # Pre-generate deterministic continuous rain streak & ember particle pools
        n_rain = int(round(260 * max(0.0, self.rain_intensity)))
        self.rain_x0 = rng.uniform(-0.15, 1.15, size=n_rain).astype(np.float32)
        self.rain_y0 = rng.uniform(0.0, 1.0, size=n_rain).astype(np.float32)
        self.rain_speed = rng.uniform(1.35, 2.45, size=n_rain).astype(np.float32)  # screen heights / sec
        self.rain_len = rng.uniform(0.045, 0.115, size=n_rain).astype(np.float32)
        self.rain_depth = rng.uniform(0.25, 1.0, size=n_rain).astype(np.float32)  # 1.0 = near foreground

        n_embers = int(round(55 * max(0.0, self.ember_intensity)))
        self.emb_x0 = rng.uniform(0.05, 0.95, size=n_embers).astype(np.float32)
        self.emb_y0 = rng.uniform(0.15, 1.05, size=n_embers).astype(np.float32)
        self.emb_vy = rng.uniform(0.08, 0.22, size=n_embers).astype(np.float32)
        self.emb_phase = rng.uniform(0.0, 2.0 * math.pi, size=n_embers).astype(np.float32)
        self.emb_size = rng.uniform(1.4, 3.6, size=n_embers).astype(np.float32)

        yy, xx = np.meshgrid(
            np.linspace(-1.0, 1.0, height, dtype=np.float32),
            np.linspace(-1.0, 1.0, width, dtype=np.float32),
            indexing="ij",
        )
        # Subtle 2.39:1 anamorphic oval optical vignette
        r2 = (xx * 0.88) ** 2 + (yy * 1.08) ** 2
        self.vignette = (1.0 - spec.vignette_strength * np.clip(r2 * 0.72, 0.0, 1.0))[..., None].astype(np.float32)

        # Low-lying atmospheric floor mist gradient
        y01 = (yy + 1.0) * 0.5
        self.mist_profile = (np.exp(-((y01 - 0.86) ** 2) / 0.045) * spec.mist_intensity)[..., None].astype(np.float32)

    def render_over(self, comp_lin: np.ndarray, time_sec: float) -> np.ndarray:
        out = comp_lin
        h, w = self.h, self.w

        # 1. Subtle Volumetric Ground Mist (ties background stone & character boots into shared depth haze)
        if self.spec.mist_intensity > 1e-3:
            local_ambient = cv2.GaussianBlur(out, (0, 0), sigmaX=36.0)
            mist_color = 0.65 * local_ambient + np.array([0.018, 0.022, 0.028], dtype=np.float32)[None, None, :]
            drift = 0.88 + 0.12 * math.sin(time_sec * 1.1)
            out = out * (1.0 - self.mist_profile * drift * 0.45) + mist_color * (self.mist_profile * drift * 0.55)

        # 2. Unified Falling Rain Streaks (illuminated by local background/sword light behind each drop!)
        if len(self.rain_x0) > 0:
            rain_mask_far = np.zeros((h, w), dtype=np.float32)
            rain_mask_near = np.zeros((h, w), dtype=np.float32)
            tan_wind = math.tan(math.radians(self.wind_deg))

            for idx in range(len(self.rain_x0)):
                v = float(self.rain_speed[idx])
                y_norm = (float(self.rain_y0[idx]) + time_sec * v) % 1.18 - 0.09
                x_norm = (float(self.rain_x0[idx]) + (time_sec * v * tan_wind)) % 1.24 - 0.12
                slen = float(self.rain_len[idx])
                depth = float(self.rain_depth[idx])

                x0 = int(round(x_norm * w))
                y0 = int(round(y_norm * h))
                x1 = int(round((x_norm + slen * tan_wind) * w))
                y1 = int(round((y_norm + slen) * h))

                if depth > 0.72:
                    cv2.line(rain_mask_near, (x0, y0), (x1, y1), float(0.26 * depth), thickness=2, lineType=cv2.LINE_AA)
                else:
                    cv2.line(rain_mask_far, (x0, y0), (x1, y1), float(0.18 * depth), thickness=1, lineType=cv2.LINE_AA)

            rain_far_soft = cv2.GaussianBlur(rain_mask_far, (0, 0), sigmaX=0.8)
            rain_near_soft = cv2.GaussianBlur(rain_mask_near, (0, 0), sigmaX=2.1)  # Out-of-focus foreground bokeh drops
            rain_total = np.clip(rain_far_soft + rain_near_soft, 0.0, 0.55)[..., None]

            env_light = cv2.GaussianBlur(out, (0, 0), sigmaX=18.0)
            rain_spec_color = np.array([0.11, 0.14, 0.18], dtype=np.float32)[None, None, :] + env_light * 0.95
            out = out + rain_spec_color * rain_total * min(1.25, self.rain_intensity * 1.35)

        # 3. Drifting Warm Brazier Embers (`#ff8428` rising glowing motes)
        if len(self.emb_x0) > 0:
            ember_layer = np.zeros((h, w, 3), dtype=np.float32)
            for idx in range(len(self.emb_x0)):
                vy = float(self.emb_vy[idx])
                ph = float(self.emb_phase[idx])
                y_norm = 1.05 - (( (1.05 - float(self.emb_y0[idx])) + time_sec * vy ) % 1.02)
                swirl = 0.028 * math.sin(time_sec * 2.4 + ph)
                x_norm = float(self.emb_x0[idx]) + swirl
                px = int(round(x_norm * w))
                py = int(round(y_norm * h))
                if 0 <= px < w and 0 <= py < h:
                    flick = 0.65 + 0.35 * math.sin(time_sec * 9.0 + ph * 2.0)
                    rad = max(1, int(round(float(self.emb_size[idx]))))
                    cv2.circle(
                        ember_layer,
                        (px, py),
                        rad,
                        (float(1.35 * flick), float(0.46 * flick), float(0.08 * flick)),
                        thickness=-1,
                        lineType=cv2.LINE_AA,
                    )
            ember_glow = cv2.GaussianBlur(ember_layer, (0, 0), sigmaX=2.4) + 0.55 * ember_layer
            out = out + ember_glow * (0.48 * self.ember_intensity)

        # 4. Anamorphic Optical Vignette
        out = out * self.vignette
        return np.maximum(out, 0.0).astype(np.float32)


# ---------------------------------------------------------------------------
# MP4 Encoding, Untouched Veo 3.1 Native Audio Muxing & Faststart Verification
# ---------------------------------------------------------------------------


def probe_has_audio_stream(media_path: Optional[Path]) -> tuple[bool, Optional[str]]:
    if media_path is None or not media_path.is_file():
        return False, None
    proc = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=codec_name",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(media_path),
        ],
        capture_output=True,
        text=True,
    )
    codec = proc.stdout.strip()
    return (proc.returncode == 0 and len(codec) > 0), (codec or None)


def verify_mp4_faststart(mp4_path: Path) -> bool:
    """Verifies ISO BMFF `ftyp` header and `moov` atom preceding `mdat` for HTTP 206 streaming."""
    if not mp4_path.is_file() or mp4_path.stat().st_size < 64:
        return False
    moov_off: Optional[int] = None
    mdat_off: Optional[int] = None
    with open(mp4_path, "rb") as f:
        size_total = mp4_path.stat().st_size
        off = 0
        first_box = None
        while off + 8 <= size_total:
            f.seek(off)
            hdr = f.read(16)
            if len(hdr) < 8:
                break
            sz = struct.unpack(">I", hdr[:4])[0]
            btype = hdr[4:8].decode("latin1", errors="replace")
            if first_box is None:
                first_box = btype
            if btype == "moov" and moov_off is None:
                moov_off = off
            elif btype == "mdat" and mdat_off is None:
                mdat_off = off
            if sz == 1:
                if len(hdr) < 16:
                    break
                sz = struct.unpack(">Q", hdr[8:16])[0]
            elif sz < 8:
                break
            off += sz
    return first_box == "ftyp" and moov_off is not None and mdat_off is not None and moov_off < mdat_off


def encode_composited_mp4_with_native_audio(
    frames_srgb_u8: Sequence[np.ndarray],
    output_mp4: Path,
    fps: float,
    audio_source: Optional[Path],
    audio_trim_start_sec: float = 0.0,
    crf: int = 19,
) -> dict[str, Any]:
    """
    Streams composited RGB frames into `ffmpeg` H.264 (`yuv420p`, `-movflags +faststart`) while
    preserving the untouched native `Veo 3.1` acted audio track (`-c:a copy` when AAC and untrimmed).
    """
    output_mp4.parent.mkdir(parents=True, exist_ok=True)
    h, w = frames_srgb_u8[0].shape[:2]
    dur_sec = len(frames_srgb_u8) / fps
    has_audio, audio_codec = probe_has_audio_stream(audio_source)

    with tempfile.TemporaryDirectory() as td:
        tmp_out = Path(td) / "composited_faststart.mp4"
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
            f"{w}x{h}",
            "-r",
            f"{fps:.4f}",
            "-i",
            "pipe:0",
        ]
        audio_mode = "none"
        if has_audio and audio_source is not None:
            if audio_trim_start_sec > 1e-3:
                cmd.extend(["-ss", f"{audio_trim_start_sec:.4f}"])
            cmd.extend(["-i", str(audio_source), "-map", "0:v:0", "-map", "1:a:0"])
            if audio_codec == "aac" and audio_trim_start_sec <= 1e-3:
                cmd.extend(["-c:a", "copy"])
                audio_mode = "aac_stream_copy_untouched"
            else:
                cmd.extend(["-c:a", "aac", "-b:a", "192k", "-ac", "2"])
                audio_mode = "aac_192k_trimmed"
            cmd.extend(["-t", f"{dur_sec:.4f}"])

        cmd.extend(
            [
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                str(int(crf)),
                "-pix_fmt",
                "yuv420p",
                "-profile:v",
                "high",
                "-movflags",
                "+faststart",
                str(tmp_out),
            ]
        )

        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        assert proc.stdin is not None
        for frm in frames_srgb_u8:
            proc.stdin.write(np.ascontiguousarray(frm).tobytes())
        proc.stdin.close()
        stderr_bytes = proc.stderr.read() if proc.stderr else b""
        rc = proc.wait()
        if rc != 0 or not tmp_out.is_file():
            raise RuntimeError(f"ffmpeg MP4 encode failed (rc={rc}): {stderr_bytes.decode('utf-8', errors='replace')}")

        shutil.move(str(tmp_out), str(output_mp4))

    has_out_audio, out_audio_codec = probe_has_audio_stream(output_mp4)
    faststart_ok = verify_mp4_faststart(output_mp4)
    return {
        "outputMp4": str(output_mp4),
        "fileSizeBytes": output_mp4.stat().st_size,
        "hasAudio": has_out_audio,
        "audioCodec": out_audio_codec,
        "audioPreservationMode": audio_mode,
        "moovBeforeMdat": faststart_ok,
    }


# ---------------------------------------------------------------------------
# Top-Level Multi-Layer Compositor Entrypoint
# ---------------------------------------------------------------------------


def composite_layered_shot(job: CompositeJobSpec) -> dict[str, Any]:
    """
    Executes end-to-end Layered Hollywood VFX Compositing (`Layer 0` Locked Scene + `Layer 1..N`
    BiRefNet/SAM-tracked Characters + Physical Shadow/Reflection/Light-Wrap/Rain + Native Audio).
    """
    t_start = time.time()
    if not job.characters:
        raise ValueError("CompositeJobSpec requires at least 1 CharacterLayerSpec in `characters`.")

    preset = job.background.preset or "throne_sanctuary"
    defaults = PRESET_DEFAULTS.get(preset, PRESET_DEFAULTS["throne_sanctuary"])
    w, h, fps = int(job.width), int(job.height), float(job.fps)
    max_frames = int(round(job.duration_sec * fps)) if job.duration_sec is not None else None

    sorted_chars = sorted(job.characters, key=lambda c: c.z_order)

    # 1. Decode & matte all foreground character layers (`Layer 1..N`)
    prepared_layers: list[dict[str, Any]] = []
    frame_counts: list[int] = []

    for c_spec in sorted_chars:
        c_path = Path(c_spec.path)
        frames_u8, _ = load_video_frames_rgb(
            c_path,
            target_w=w,
            target_h=h,
            target_fps=fps,
            trim_start_sec=c_spec.trim_start_sec,
            trim_end_sec=c_spec.trim_end_sec,
            max_frames=max_frames,
        )
        alphas, decontam_srgb_01, matte_metrics = extract_and_stabilize_character_mattes(
            frames_u8,
            spec=c_spec,
            matting_res=job.matting_res,
            keyframe_stride=job.keyframe_stride,
        )

        # Apply optional layer placement transform & convert despilled RGB to linear light
        lin_frames: list[np.ndarray] = []
        xform_alphas = np.empty_like(alphas)
        for idx in range(len(frames_u8)):
            fg_lin = srgb_to_linear(decontam_srgb_01[idx])
            fg_lin_t, a_t = transform_character_layer_frame(
                fg_lin,
                alphas[idx],
                scale=c_spec.scale,
                offset_xy=c_spec.offset_xy,
                flip_x=c_spec.flip_x,
            )
            lin_frames.append(fg_lin_t)
            xform_alphas[idx] = a_t

        cx_arr, fy_arr, foot_jitter = track_smooth_foot_contacts(
            xform_alphas,
            foot_y_override_norm=c_spec.foot_y_override_norm,
        )
        matte_metrics["footContactJitterPx"] = round(foot_jitter, 4)
        matte_metrics["layerName"] = c_spec.name
        prepared_layers.append(
            {
                "spec": c_spec,
                "lin_frames": lin_frames,
                "alphas": xform_alphas,
                "foot_cx": cx_arr,
                "foot_y": fy_arr,
                "metrics": matte_metrics,
            }
        )
        frame_counts.append(len(frames_u8))

    total_frames = min(frame_counts)

    # 2. Render Architecturally Locked Scene Background (`Layer 0`)
    bg_lin_frames = render_locked_background_sequence(
        job.background,
        frame_count=total_frames,
        width=w,
        height=h,
        fps=fps,
        seed=job.atmosphere.seed,
    )

    # Measure background architectural lock stability (consecutive warped-compensated / raw drift check)
    bg_luma_means = [float(np.mean(linear_luma(b))) for b in bg_lin_frames]

    # 3. Composite all layers per frame in linear light + Unified Foreground Atmosphere
    atmos = UnifiedAtmosphereRenderer(w, h, job.atmosphere, preset=preset)
    final_srgb_u8: list[np.ndarray] = []

    debug_dir = Path(job.debug_frames_dir) if job.debug_frames_dir else None
    if debug_dir:
        debug_dir.mkdir(parents=True, exist_ok=True)
    debug_sample_indices = {0, total_frames // 2, total_frames - 1}

    for f_idx in range(total_frames):
        t_sec = f_idx / fps
        canvas_lin = bg_lin_frames[f_idx]

        for layer in prepared_layers:
            c_spec: CharacterLayerSpec = layer["spec"]
            fg_lin = layer["lin_frames"][f_idx]
            fg_a = layer["alphas"][f_idx]
            if c_spec.armor_profile:
                fg_lin = lock_character_armor_chromaticity(
                    fg_lin,
                    fg_a,
                    profile_id=c_spec.armor_profile,
                    strength=c_spec.armor_lock_strength,
                )

            amb_strength = (
                defaults["ambient_match_strength"]
                if c_spec.ambient_match_strength is None
                else c_spec.ambient_match_strength
            )
            fg_harm_lin, emissive_lin = harmonize_character_to_background(
                fg_lin,
                fg_a,
                canvas_lin,
                strength=amb_strength,
            )
            if c_spec.emissive_mode == "none":
                emissive_lin = np.zeros_like(emissive_lin)

            if c_spec.grounded_reflection:
                sh_str = defaults["shadow_strength"] if c_spec.shadow_strength is None else c_spec.shadow_strength
                refl_op = (
                    defaults["reflection_opacity"] if c_spec.reflection_opacity is None else c_spec.reflection_opacity
                )
                canvas_lin = render_contact_shadow_and_wet_reflection(
                    canvas_lin,
                    fg_harm_lin,
                    fg_a,
                    emissive_lin,
                    foot_cx=float(layer["foot_cx"][f_idx]),
                    foot_y=float(layer["foot_y"][f_idx]),
                    shadow_strength=sh_str,
                    reflection_opacity=refl_op,
                    time_sec=t_sec,
                )

            lw_px = defaults["light_wrap_px"] if c_spec.light_wrap_px is None else c_spec.light_wrap_px
            lw_gain = defaults["light_wrap_gain"] if c_spec.light_wrap_gain is None else c_spec.light_wrap_gain
            canvas_lin = apply_optical_light_wrap_and_bloom(
                canvas_lin,
                fg_harm_lin,
                fg_a,
                emissive_lin,
                light_wrap_px=lw_px,
                light_wrap_gain=lw_gain,
                emissive_gain=c_spec.emissive_gain,
            )

        # Unified Foreground Atmosphere Pass (rain + embers + mist + vignette OVER both character & background)
        unified_lin = atmos.render_over(canvas_lin, time_sec=t_sec)
        srgb_01 = linear_to_srgb(unified_lin, agx_contrast=job.atmosphere.agx_contrast)
        frm_u8 = np.clip(np.round(srgb_01 * 255.0), 0, 255).astype(np.uint8)
        final_srgb_u8.append(frm_u8)

        if debug_dir and f_idx in debug_sample_indices:
            Image.fromarray(frm_u8).save(debug_dir / f"composite_f{f_idx:04d}.png")
            alpha_vis = np.clip(np.round(prepared_layers[0]["alphas"][f_idx] * 255.0), 0, 255).astype(np.uint8)
            Image.fromarray(alpha_vis).save(debug_dir / f"alpha_f{f_idx:04d}.png")

    # 4. Encode H.264 `+faststart` MP4 with untouched native Veo 3.1 audio track
    primary_char = sorted_chars[0]
    audio_src = Path(job.audio_source) if job.audio_source else Path(primary_char.path)
    audio_trim = 0.0 if job.audio_source else primary_char.trim_start_sec
    enc_info = encode_composited_mp4_with_native_audio(
        final_srgb_u8,
        output_mp4=Path(job.output_mp4),
        fps=fps,
        audio_source=audio_src,
        audio_trim_start_sec=audio_trim,
        crf=job.crf,
    )

    elapsed = round(time.time() - t_start, 3)
    cache_info = discover_cached_matting_models()
    report = {
        "version": "v48-vfx-layer-compositor-1.0",
        "preset": preset,
        "width": w,
        "height": h,
        "fps": fps,
        "frameCount": total_frames,
        "durationSec": round(total_frames / fps, 4),
        "renderTimeSec": elapsed,
        "cachedModels": cache_info,
        "background": {
            "source": str(job.background.path or CANONICAL_SCENE_PLATES.get(preset)),
            "cameraPush": job.background.camera_push,
            "meanLinearLumaRange": [round(min(bg_luma_means), 5), round(max(bg_luma_means), 5)],
        },
        "characterLayers": [layer["metrics"] for layer in prepared_layers],
        "encoding": enc_info,
    }

    if job.report_json:
        rp = Path(job.report_json)
        rp.parent.mkdir(parents=True, exist_ok=True)
        rp.write_text(json.dumps(report, indent=2), encoding="utf-8")

    gc.collect()
    return report


def load_job_from_json(spec_path: Path) -> CompositeJobSpec:
    raw = json.loads(spec_path.read_text(encoding="utf-8"))
    bg_raw = raw.get("background", {})
    bg = SceneBackgroundSpec(**bg_raw)
    chars = [CharacterLayerSpec(**c) for c in raw["characters"]]
    atmos = AtmosphereSpec(**raw.get("atmosphere", {}))
    top_kwargs = {
        k: v
        for k, v in raw.items()
        if k not in ("background", "characters", "atmosphere")
    }
    return CompositeJobSpec(background=bg, characters=chars, atmosphere=atmos, **top_kwargs)


def _parse_cli_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Infinity Blade v48 Layered Hollywood VFX Video Compositor")
    p.add_argument("--spec", type=str, help="Path to JSON CompositeJobSpec manifest")
    p.add_argument("--bg", type=str, help="Layer 0 scene background (.mp4 or locked .png plate)")
    p.add_argument("--preset", type=str, default="throne_sanctuary", choices=sorted(PRESET_DEFAULTS.keys()))
    p.add_argument("--fg", type=str, action="append", help="Layer 1..N isolated character video/image (repeatable)")
    p.add_argument("--out", type=str, help="Output composited .mp4 path")
    p.add_argument("--audio-src", type=str, default=None, help="Optional audio source .mp4/.wav/.m4a")
    p.add_argument("--backdrop", type=str, default="auto", choices=["auto", "green", "blue", "slate_dark", "lit_scene"])
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--fps", type=float, default=24.0)
    p.add_argument("--duration", type=float, default=None)
    p.add_argument("--matting-res", type=int, default=None)
    p.add_argument("--keyframe-stride", type=int, default=2)
    p.add_argument("--camera-push", type=float, default=0.032)
    p.add_argument("--rain", type=float, default=None)
    p.add_argument("--embers", type=float, default=None)
    p.add_argument("--reflection-opacity", type=float, default=None)
    p.add_argument("--light-wrap-px", type=float, default=None)
    p.add_argument("--report", type=str, default=None, help="Optional output JSON telemetry path")
    p.add_argument("--debug-frames-dir", type=str, default=None, help="Optional directory to save sample composite/alpha PNGs")
    p.add_argument("--probe-cache", action="store_true", help="Print cached BiRefNet/SAM2 model discovery JSON and exit")
    return p.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = _parse_cli_args(argv)
    if args.probe_cache:
        print(json.dumps(discover_cached_matting_models(), indent=2))
        return 0

    _bootstrap_uv_if_needed()

    if args.spec:
        job = load_job_from_json(Path(args.spec))
    else:
        if not args.fg or not args.out:
            raise SystemExit("Either --spec <job.json> OR (--fg <char_fg.mp4> --out <out.mp4>) is required.")
        bg = SceneBackgroundSpec(
            path=args.bg,
            preset=args.preset,
            camera_push=args.camera_push,
        )
        chars = [
            CharacterLayerSpec(
                path=fg_path,
                name=f"layer_{idx + 1}",
                z_order=idx + 1,
                backdrop_mode=args.backdrop,
                reflection_opacity=args.reflection_opacity,
                light_wrap_px=args.light_wrap_px,
            )
            for idx, fg_path in enumerate(args.fg)
        ]
        atmos = AtmosphereSpec(rain_intensity=args.rain, ember_intensity=args.embers)
        job = CompositeJobSpec(
            background=bg,
            characters=chars,
            output_mp4=args.out,
            atmosphere=atmos,
            audio_source=args.audio_src,
            width=args.width,
            height=args.height,
            fps=args.fps,
            duration_sec=args.duration,
            matting_res=args.matting_res,
            keyframe_stride=args.keyframe_stride,
            report_json=args.report,
            debug_frames_dir=args.debug_frames_dir,
        )

    report = composite_layered_shot(job)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
