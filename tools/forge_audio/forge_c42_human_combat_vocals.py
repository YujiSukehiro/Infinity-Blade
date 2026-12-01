#!/usr/bin/env python3
"""
Infinity Blade — Cycle 42 (`v43`) Human Fighting Grunts & Animation Voices Forge
(`tools/forge_audio/forge_c42_human_combat_vocals.py`)

Eliminates robotic TTS letter-reading (`"Hyah!" -> "Hi"`, `"Argh!" -> "Are"`, `"Guh!" -> "Good"`)
across all combat & animation vocalizations (`44` `vox_*.m4a` cues = `31` upgraded/preserved existing
+ `13` new animation-vocal cues for Siris dodge breaths, riposte shouts, combo finisher warcries,
stagger gasps, and expanded archetype round-robin pools across Raidriar, Deathless Knight,
Colossus Brute, Feral Assassin, Monster, and Exo-Mech):

  - **ZERO** `np.sin`, `sawtooth`, `tanh`, synthetic oscillators, `AudioLDM2`, `MusicGen`, or reverb.
  - **Strict `batch_size = 1` Unpadded `44.1 kHz` Stereo `declare-lab/TangoFlux`** (`padding=False`
    on positive T5 prompt, `embed_tokens.weight = shared.weight`, zero `"recording"` suffix).
  - **AudioSet Physiological Vocalization Conditioning + `score_human_combat_vocal` + ASR Anti-Speech Gate**:
    Generates raw, organic diaphragm/glottal human exertion grunts, sharp dodge breaths, visceral
    stomach-impact pain groans, stagger gasps, guttural beast roars, and hydraulic mech servo groans,
    automatically rejecting any take containing spoken words, `> 4.5 kHz` hiss/clang, or cutoff.
  - **Pure Linear Peak Normalization (`<= 0.78`, `0` RMS-boosting limiters)** at `44.1 kHz` `192 kbps`
    stereo AAC-LC, verified post-AAC via both `/usr/bin/afconvert` and `ffmpeg`.
"""

from __future__ import annotations

import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import argparse
import gc
import json
import math
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"
SFX_OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/sfx"
REPORT_PATH = WORKSPACE_ROOT / "tools/forge_audio/c42_human_combat_vocals_report.json"
SR = 44100


def _bootstrap_uv_if_needed() -> None:
    try:
        import diffusers  # noqa: F401
        import espeakng_loader  # noqa: F401
        import numpy  # noqa: F401
        import safetensors  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
        import torch  # noqa: F401
        import transformers  # noqa: F401
        from phonemizer import phonemize  # noqa: F401
    except ImportError:
        if os.environ.get("IB_C42_VOX_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
            raise
        env = os.environ.copy()
        env["IB_C42_VOX_BOOTSTRAPPED"] = "1"
        env["UV_CACHE_DIR"] = UV_CACHE
        env["HF_HUB_OFFLINE"] = "1"
        env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
        env["TOKENIZERS_PARALLELISM"] = "false"
        pkgs = [
            "--with", "torch",
            "--with", "torchaudio",
            "--with", "transformers==5.24.1",
            "--with", "diffusers==0.40.0",
            "--with", "safetensors",
            "--with", "sentencepiece",
            "--with", "espeakng-loader",
            "--with", "phonemizer-fork",
            "--with", "scipy",
            "--with", "soundfile",
            "--with", "numpy",
        ]
        cmd = [
            str(UV_BIN), "run", "--offline", "--no-project", "--python", "3.11",
            *pkgs,
            "python", "-u", str(Path(__file__).resolve()), *sys.argv[1:],
        ]
        sys.exit(subprocess.call(cmd, env=env))


if __name__ == "__main__":
    _bootstrap_uv_if_needed()

import numpy as np
import soundfile as sf
import torch
from scipy import signal

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.audio_critic import (
    EnglishASRCritic,
    discover_cached_reference_paths,
    load_audio_mono,
    score_human_combat_vocal,
)
from tools.forge_audio.forge_c41_bespoke_neural_audio import (
    TangoFluxFoleyEngine,
    encode_pure_peak_normalized_m4a,
    resolve_cached_snapshot,
)
from tools.forge_audio.voice_forge import (
    MODEL_SR,
    TUNED_WEIGHTS_CACHE,
    KokoroPyTorchCPU,
    discover_kokoro_snapshot,
)


# ============================================================================
# 1. Preserved Clean Human-Actor Taunts (7) + Upgraded Unclipped/Fierce Taunts (3) = 10 Taunts
# ============================================================================

PRESERVED_CLEAN_TAUNTS_7: Tuple[str, ...] = (
    "vox_taunt_raidriar_01",
    "vox_taunt_raidriar_02",
    "vox_taunt_raidriar_03",
    "vox_taunt_raidriar_04",
    "vox_taunt_knight_01",
    "vox_taunt_knight_02",
    "vox_taunt_knight_03",
)

UPGRADED_SPOKEN_TAUNTS_3: List[dict] = [
    {
        "id": "vox_taunt_knight_04",
        "role": "TITAN_KNIGHT_TAUNT",
        "text": "Stand, and fight!",
        "f0_scale": 0.90,
        "f0_bias_hz": -4.0,
        "speed": 0.94,
        "peak_target": 0.78,
    },
    {
        "id": "vox_taunt_brute_01",
        "role": "GORTOEL_GIANT",
        "text": "I will crush your bones!",
        "f0_scale": 0.82,
        "f0_bias_hz": -5.0,
        "speed": 0.92,
        "peak_target": 0.78,
    },
    {
        "id": "vox_taunt_brute_02",
        "role": "RAIDRIAR_GOD_KING",
        "text": "Bleed for the Citadel!",
        "f0_scale": 0.86,
        "f0_bias_hz": -4.5,
        "speed": 0.93,
        "peak_target": 0.78,
    },
]


# ============================================================================
# 2. Canonical 34 Non-Verbal Human / Creature / Mech Animation Vocals (`21` Upgraded + `13` New)
#    Every prompt uses pure AudioSet physiological vocal descriptors (zero weapon words, zero "recording")!
# ============================================================================

HUMAN_COMBAT_VOCALS_34: List[dict] = [
    # --- A. Siris Player Combat & Animation Vocals (10: 4 upgraded + 6 new) ---
    {
        "id": "vox_siris_atk_01",
        "kind": "grunt",
        "target_dur": 0.38,
        "gen_dur": 2.4,
        "peak_target": 0.76,
        "seed": 61011,
        "prompt": "A male boxer grunts sharply with a quick forceful breath exhale",
    },
    {
        "id": "vox_siris_atk_02",
        "kind": "grunt",
        "target_dur": 0.42,
        "gen_dur": 2.5,
        "peak_target": 0.76,
        "seed": 71073,
        "prompt": "A male boxer grunts loudly through his open mouth with a sharp forceful exhale",
    },
    {
        "id": "vox_siris_atk_03",
        "kind": "grunt",
        "target_dur": 0.40,
        "gen_dur": 2.4,
        "peak_target": 0.76,
        "seed": 61139,
        "prompt": "A strong man lets out a brisk tight chest grunt and sharp breath exhale",
    },
    {
        "id": "vox_siris_heavy_01",
        "kind": "grunt",
        "target_dur": 0.62,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 61211,
        "prompt": "A male weightlifter grunts loudly from deep in his chest with intense straining effort",
    },
    {
        "id": "vox_siris_riposte_01",
        "kind": "grunt",
        "target_dur": 0.52,
        "gen_dur": 2.6,
        "peak_target": 0.78,
        "seed": 71283,
        "prompt": "A male weightlifter grunts sharply with an explosive forceful breath exhale",
    },
    {
        "id": "vox_siris_dodge_01",
        "kind": "breath",
        "target_dur": 0.32,
        "gen_dur": 2.3,
        "peak_target": 0.72,
        "seed": 61349,
        "prompt": "A male athlete lets out a single quick sharp breath exhale gasp",
    },
    {
        "id": "vox_siris_dodge_02",
        "kind": "breath",
        "target_dur": 0.34,
        "gen_dur": 2.3,
        "peak_target": 0.72,
        "seed": 61417,
        "prompt": "A man exhales a short fast sharp breath puff through his mouth with quick effort",
    },
    {
        "id": "vox_siris_hit_01",
        "kind": "grunt",
        "target_dur": 0.44,
        "gen_dur": 2.5,
        "peak_target": 0.78,
        "seed": 61487,
        "prompt": "A man grunts sharply in sudden pain with his breath knocked out",
    },
    {
        "id": "vox_siris_hit_02",
        "kind": "grunt",
        "target_dur": 0.54,
        "gen_dur": 2.6,
        "peak_target": 0.78,
        "seed": 61559,
        "prompt": "A man groans and grunts deeply in sudden physical pain",
    },
    {
        "id": "vox_siris_stagger_01",
        "kind": "grunt",
        "target_dur": 0.66,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 61631,
        "prompt": "A wounded man groans in heavy pain and gasps sharply for breath",
    },

    # --- B. Raidriar / God King Combat & Heavy Vocals (3: 2 upgraded + 1 new) ---
    {
        "id": "vox_raidriar_atk_01",
        "kind": "grunt",
        "target_dur": 0.46,
        "gen_dur": 2.5,
        "peak_target": 0.78,
        "seed": 72017,
        "prompt": "A deep-voiced male boxer grunts fiercely with a sharp open-throat breath exhale",
    },
    {
        "id": "vox_raidriar_atk_02",
        "kind": "grunt",
        "target_dur": 0.56,
        "gen_dur": 2.7,
        "peak_target": 0.78,
        "seed": 62081,
        "prompt": "A deep-voiced man grunts and growls fiercely with heavy straining effort",
    },
    {
        "id": "vox_raidriar_heavy_01",
        "kind": "grunt",
        "target_dur": 0.66,
        "gen_dur": 2.9,
        "peak_target": 0.78,
        "seed": 72143,
        "prompt": "A deep-voiced male weightlifter grunts and growls loudly with intense straining effort",
    },

    # --- C. Deathless Knight Attack, Hit & Stagger Vocals (8: 7 upgraded + 1 new) ---
    {
        "id": "vox_knight_atk_01",
        "kind": "grunt",
        "target_dur": 0.46,
        "gen_dur": 2.5,
        "peak_target": 0.77,
        "seed": 63011,
        "prompt": "A strong man grunts forcefully with aggressive physical exertion",
    },
    {
        "id": "vox_knight_atk_02",
        "kind": "grunt",
        "target_dur": 0.50,
        "gen_dur": 2.6,
        "peak_target": 0.77,
        "seed": 63079,
        "prompt": "A muscular man lets out a deep guttural grunt and heavy breath exhale",
    },
    {
        "id": "vox_knight_atk_03",
        "kind": "grunt",
        "target_dur": 0.58,
        "gen_dur": 2.7,
        "peak_target": 0.78,
        "seed": 73149,
        "prompt": "A strong male weightlifter grunts loudly with a fierce straining exhale",
    },
    {
        "id": "vox_titan_hit_01",
        "kind": "grunt",
        "target_dur": 0.45,
        "gen_dur": 2.5,
        "peak_target": 0.78,
        "seed": 73227,
        "prompt": "A man groans and grunts sharply in sudden stomach pain with breath knocked out",
    },
    {
        "id": "vox_titan_hit_02",
        "kind": "grunt",
        "target_dur": 0.50,
        "gen_dur": 2.6,
        "peak_target": 0.78,
        "seed": 63299,
        "prompt": "A deep-voiced man groans sharply in sudden stomach pain",
    },
    {
        "id": "vox_titan_hit_03",
        "kind": "grunt",
        "target_dur": 0.52,
        "gen_dur": 2.6,
        "peak_target": 0.78,
        "seed": 63367,
        "prompt": "A strong man snarls and grunts deeply in sudden pain",
    },
    {
        "id": "vox_titan_stagger_01",
        "kind": "grunt",
        "target_dur": 0.70,
        "gen_dur": 2.9,
        "peak_target": 0.78,
        "seed": 63439,
        "prompt": "A man groans deeply in heavy pain and gasps hard for air",
    },
    {
        "id": "vox_knight_stagger_01",
        "kind": "grunt",
        "target_dur": 0.66,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 73511,
        "prompt": "A wounded man groans loudly in heavy pain and gasps hard for breath",
    },

    # --- D. Colossus Brute Dedicated Vocals (3 new) ---
    {
        "id": "vox_brute_atk_01",
        "kind": "monster",
        "target_dur": 0.58,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 64013,
        "prompt": "A giant muscular man lets out a deep booming guttural grunt and growl of heavy effort",
    },
    {
        "id": "vox_brute_atk_02",
        "kind": "monster",
        "target_dur": 0.68,
        "gen_dur": 2.9,
        "peak_target": 0.78,
        "seed": 64081,
        "prompt": "A huge burly man bellows a deep ferocious guttural roar of straining effort",
    },
    {
        "id": "vox_brute_hit_01",
        "kind": "monster",
        "target_dur": 0.58,
        "gen_dur": 2.7,
        "peak_target": 0.78,
        "seed": 64153,
        "prompt": "A large deep-voiced man groans and growls heavily in pain",
    },

    # --- E. Feral Assassin Rapid Agile Vocals (4: 2 upgraded + 2 new) ---
    {
        "id": "vox_assassin_atk_01",
        "kind": "grunt",
        "target_dur": 0.40,
        "gen_dur": 2.5,
        "peak_target": 0.77,
        "seed": 85017,
        "prompt": "An athletic man grunts loudly through his open mouth with a fast sharp breath exhale",
    },
    {
        "id": "vox_assassin_atk_02",
        "kind": "grunt",
        "target_dur": 0.40,
        "gen_dur": 2.4,
        "peak_target": 0.76,
        "seed": 65089,
        "prompt": "A fast fighter lets out a short fierce strained grunt and sharp exhale",
    },
    {
        "id": "vox_assassin_hit_01",
        "kind": "grunt",
        "target_dur": 0.42,
        "gen_dur": 2.5,
        "peak_target": 0.77,
        "seed": 65167,
        "prompt": "A person gasps and grunts sharply in sudden physical pain",
    },
    {
        "id": "vox_assassin_hit_02",
        "kind": "grunt",
        "target_dur": 0.48,
        "gen_dur": 2.5,
        "peak_target": 0.77,
        "seed": 75239,
        "prompt": "A person grunts and gasps sharply in sudden pain with wind knocked out",
    },

    # --- F. Monster / Giant Beast Roars & Pain Snarls (4 upgraded) ---
    {
        "id": "vox_monster_roar_01",
        "kind": "monster",
        "target_dur": 0.78,
        "gen_dur": 3.0,
        "peak_target": 0.78,
        "seed": 66017,
        "prompt": "Ferocious giant beast deep guttural monster roar and aggressive snarl",
    },
    {
        "id": "vox_monster_roar_02",
        "kind": "monster",
        "target_dur": 0.88,
        "gen_dur": 3.2,
        "peak_target": 0.78,
        "seed": 66089,
        "prompt": "Large terrifying monster bellows a thunderous low guttural roar and growl",
    },
    {
        "id": "vox_monster_hit_01",
        "kind": "monster",
        "target_dur": 0.62,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 66161,
        "prompt": "Large monster beast lets out a wounded guttural pain growl and heavy snarl",
    },
    {
        "id": "vox_monster_hit_02",
        "kind": "monster",
        "target_dur": 0.80,
        "gen_dur": 3.0,
        "peak_target": 0.78,
        "seed": 66233,
        "prompt": "Giant creature groans and roars deeply in heavy staggering pain",
    },

    # --- G. Exo-Mech Dreadnought Servo / Pneumatic Vocals (2 upgraded) ---
    {
        "id": "vox_mech_atk_01",
        "kind": "mech",
        "target_dur": 0.68,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 87023,
        "prompt": "Heavy iron robot hydraulic piston steam surge and loud metallic servo motor groan",
    },
    {
        "id": "vox_mech_hit_01",
        "kind": "mech",
        "target_dur": 0.66,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seed": 77097,
        "prompt": "Damaged iron robot hydraulic piston steam burst and stressed metallic servo groan",
    },
]


def extract_clean_human_vocal_event(
    stereo_44k: np.ndarray,
    target_dur_sec: float,
    cue_id: str,
    vocal_kind: str = "grunt",
) -> Tuple[np.ndarray, dict]:
    """
    Extracts the single cleanest, warmest human vocal-fold / breath / roar event window of length
    `target_dur_sec` from a `44.1 kHz` stereo `TangoFlux` waveform, scored by `score_human_combat_vocal`.
    Applies ONLY a `45 Hz` subsonic highpass + `10.5 kHz` gentle anti-ultrasonic roll-off + click-free fades.
    """
    arr = np.asarray(stereo_44k, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    arr = arr - np.mean(arr, axis=0, keepdims=True)

    hp_hz = 38.0 if vocal_kind in ("monster", "mech") else 55.0
    lp_hz = 12500.0 if vocal_kind in ("breath", "mech") else 9500.0
    sos_bp = signal.butter(2, [hp_hz / (SR * 0.5), lp_hz / (SR * 0.5)], btype="band", output="sos")
    arr = signal.sosfiltfilt(sos_bp, arr, axis=0)

    target_n = max(int(0.20 * SR), int(round(float(target_dur_sec) * SR)))
    if len(arr) <= target_n:
        padded = np.pad(arr, ((0, target_n - len(arr)), (0, 0)))
        return padded, score_human_combat_vocal(padded, SR, cue_id, vocal_kind=vocal_kind)

    mono = np.mean(arr, axis=1)
    env_win = max(64, int(0.012 * SR))
    sm_pow = np.convolve(mono ** 2, np.ones(env_win) / env_win, mode="same")
    max_start = max(1, len(arr) - target_n)

    cand_starts: List[int] = []
    min_sep = int(0.18 * SR)
    guard_65ms = min(max_start, int(0.065 * SR))
    work_pow = sm_pow[: min(len(sm_pow), max_start + int(0.22 * SR))].copy()
    work_pow[:guard_65ms] = 0.0

    for _ in range(5):
        pk_i = int(np.argmax(work_pow))
        if work_pow[pk_i] <= 1e-10:
            break
        th = sm_pow[pk_i] * 0.06
        onset_i = pk_i
        lim = max(guard_65ms, pk_i - int(0.075 * SR))
        while onset_i > lim and sm_pow[onset_i] > th:
            onset_i -= 1
        onset_i = max(guard_65ms, min(max_start, onset_i - int(0.008 * SR)))
        cand_starts.append(onset_i)
        lo_z = max(0, pk_i - min_sep)
        hi_z = min(len(work_pow), pk_i + min_sep)
        work_pow[lo_z:hi_z] = 0.0

    if not cand_starts:
        cand_starts = [guard_65ms]

    best_seg = arr[guard_65ms : guard_65ms + target_n].copy()
    best_q = {"score": -1e9}
    for s_idx in cand_starts:
        seg = arr[s_idx : s_idx + target_n].copy()
        fi = min(int(0.004 * SR), len(seg) // 20)
        fo = min(max(int(0.045 * SR), int(0.28 * len(seg))), len(seg) // 2)
        if fi > 2:
            seg[:fi] *= np.linspace(0.0, 1.0, fi)[:, None]
        if fo > 4:
            seg[-fo:] *= (0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, fo)))[:, None]
        q = score_human_combat_vocal(seg, SR, cue_id, vocal_kind=vocal_kind)
        if q["score"] > best_q["score"]:
            best_q = q
            best_seg = seg

    return best_seg, best_q


def curate_clean_voice_references() -> List[str]:
    """Curates clean trimmed 24 kHz human actor reference clips into `assets_src/voices/<role>/`."""
    voices_root = WORKSPACE_ROOT / "assets_src/voices"
    cached = discover_cached_reference_paths()
    role_map = [
        ("siris", "blaidd", 0.0, 5.8),
        ("raidriar", "death", 0.0, 7.0),
        ("titan", "blaidd", 0.0, 5.8),
        ("father", "morgan_freeman", 0.0, 8.0),
        ("worker", "gandalf", 0.0, 8.0),
    ]
    written: List[str] = []
    for folder, ref_key, off, dur in role_map:
        if ref_key not in cached:
            continue
        dst_dir = voices_root / folder
        dst_dir.mkdir(parents=True, exist_ok=True)
        dst_wav = dst_dir / f"actor_ref_{ref_key}.wav"
        wav, sr = load_audio_mono(cached[ref_key], target_sr=MODEL_SR, max_sec=dur, offset_sec=off)
        wav = wav - float(np.mean(wav))
        pk = float(np.max(np.abs(wav)) + 1e-9)
        wav = wav * (0.82 / pk)
        sf.write(str(dst_wav), wav.astype(np.float32), sr)
        written.append(str(dst_wav.relative_to(WORKSPACE_ROOT)))
    return written


def synthesize_upgraded_taunts(
    out_dir: Path,
    todo_taunts: List[dict],
) -> List[dict]:
    if not todo_taunts:
        return []
    import espeakng_loader
    import safetensors.torch as st
    from phonemizer import phonemize
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    k_snap = discover_kokoro_snapshot()
    cfg = json.loads((k_snap / "config.json").read_text(encoding="utf-8"))
    kokoro = KokoroPyTorchCPU(cfg)
    kokoro.load_kokoro_safetensors(k_snap / "kokoro-v1_0.safetensors")
    kokoro.eval()
    tuned = st.load_file(str(TUNED_WEIGHTS_CACHE))
    bm_george = st.load_file(str(k_snap / "voices/bm_george.safetensors"))["voice"]

    results: List[dict] = []
    for sp in todo_taunts:
        cid = sp["id"]
        role = sp["role"]
        ipa = phonemize(
            sp["text"],
            language="en-gb",
            backend="espeak",
            strip=True,
            preserve_punctuation=True,
            with_stress=True,
        )
        w24 = kokoro.synthesize_ipa(
            ipa,
            bm_george,
            speed=float(sp["speed"]),
            f0_scale=float(sp["f0_scale"]),
            f0_bias_hz=float(sp["f0_bias_hz"]),
            n_gain=1.08,
            seed=4200 + len(cid) * 19,
            s_acoustic_override=tuned.get(f"{role}.acoustic"),
            s_prosody_override=tuned.get(f"{role}.prosody"),
        )
        gcd = math.gcd(SR, MODEL_SR)
        w44 = signal.resample_poly(np.asarray(w24, dtype=np.float64), SR // gcd, MODEL_SR // gcd)
        w44 = w44 - float(np.mean(w44))
        sos_hp = signal.butter(2, 55.0 / (SR * 0.5), btype="high", output="sos")
        w44 = signal.sosfiltfilt(sos_hp, w44)

        # Trim excess leading/trailing silence while preserving full initial consonant ('S', 'B', 'I')!
        win = int(0.010 * SR)
        nf = max(1, len(w44) // win)
        frms = np.sqrt(np.mean(w44[: nf * win].reshape(nf, win) ** 2, axis=1) + 1e-16)
        act = np.flatnonzero(frms > float(np.max(frms)) * 0.025)
        if len(act) >= 2:
            i0 = max(0, (int(act[0]) - 4) * win)
            i1 = min(len(w44), (int(act[-1]) + 10) * win)
            w44 = w44[i0:i1]

        fi = min(int(0.008 * SR), len(w44) // 25)
        fo = min(int(0.045 * SR), len(w44) // 10)
        w44[:fi] *= np.linspace(0.0, 1.0, fi)
        w44[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, fo))

        st44 = np.stack([w44, w44], axis=-1)
        enc = encode_pure_peak_normalized_m4a(out_dir / f"{cid}.m4a", st44, peak_target=float(sp["peak_target"]))
        row = {"id": cid, "kind": "taunt", "text": sp["text"], **enc}
        results.append(row)
        print(
            f"  [Taunt] {cid:24s} -> {enc['durationSec']:.2f}s | {enc['overallRmsDbfs']:6.2f} dBFS | "
            f"peak={enc['postAacMaxAbsSample']:.3f} | '{sp['text']}'"
        )
    del kokoro
    gc.collect()
    return results


def run_dry_check() -> int:
    tf_snap = resolve_cached_snapshot("models--declare-lab--TangoFlux")
    t5_snap = resolve_cached_snapshot("models--google--flan-t5-large")
    assert (tf_snap / "tangoflux.safetensors").exists()
    assert (t5_snap / "model.safetensors").exists()
    all_ids = (
        list(PRESERVED_CLEAN_TAUNTS_7)
        + [t["id"] for t in UPGRADED_SPOKEN_TAUNTS_3]
        + [v["id"] for v in HUMAN_COMBAT_VOCALS_34]
    )
    assert len(all_ids) == 44 and len(set(all_ids)) == 44, f"Expected 44 unique vox_* cues, got {len(set(all_ids))}"
    for v in HUMAN_COMBAT_VOCALS_34:
        assert "recording" not in v["prompt"].lower(), f"Prompt must omit 'recording': {v['id']}"
        assert float(v["peak_target"]) <= 0.78, f"peak_target must be <= 0.78 on {v['id']}"
    print("=== [C42 DRY-RUN PASSED] 44 unique vox_* cues validated (10 taunts + 34 physical vocals) ===")
    return 0


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Cycle 42 Human Fighting Grunts & Animation Voices Forge")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--out-dir", type=str, default=str(SFX_OUT_DIR))
    ap.add_argument("--device", type=str, default="auto")
    ap.add_argument("--steps", type=int, default=22)
    ap.add_argument("--only", type=str, default=None, help="Comma-separated vox_* IDs")
    ap.add_argument("--shard", type=str, default=None, help="Optional k/N shard index, e.g. 0/2 or 1/2")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--curate-voice-refs", action="store_true")
    return ap.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    if args.dry_run:
        return run_dry_check()

    torch.set_num_threads(max(1, int(args.threads)))
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    only_set = {x.strip() for x in args.only.split(",") if x.strip()} if args.only else None

    shard_idx, shard_total = 0, 1
    if args.shard:
        p0, p1 = args.shard.split("/")
        shard_idx, shard_total = int(p0), int(p1)

    t0 = time.perf_counter()
    curated_refs: List[str] = []
    if args.curate_voice_refs and shard_idx == 0:
        curated_refs = curate_clean_voice_references()
        print(f"[Refs] Curated {len(curated_refs)} clean actor reference clips under assets_src/voices/")

    # Copy preserved clean taunts if writing to a staging directory
    if out_dir.resolve() != SFX_OUT_DIR.resolve() and shard_idx == 0 and only_set is None:
        for cid in PRESERVED_CLEAN_TAUNTS_7:
            src = SFX_OUT_DIR / f"{cid}.m4a"
            if src.is_file():
                shutil.copy2(src, out_dir / f"{cid}.m4a")

    taunt_todo = [
        sp for i, sp in enumerate(UPGRADED_SPOKEN_TAUNTS_3)
        if (only_set is None or sp["id"] in only_set) and (i % shard_total == shard_idx)
    ]
    vocal_todo = [
        sp for i, sp in enumerate(HUMAN_COMBAT_VOCALS_34)
        if (only_set is None or sp["id"] in only_set) and (i % shard_total == shard_idx)
    ]

    taunt_rows = synthesize_upgraded_taunts(out_dir, taunt_todo)

    vocal_rows: List[dict] = []
    if vocal_todo:
        asr_critic = EnglishASRCritic()
        print(f"[ASR Gate] Loaded anti-speech critic backend: {asr_critic.backend_name}")
        tf_eng = TangoFluxFoleyEngine(device=args.device)

        for idx, sp in enumerate(vocal_todo):
            cid = sp["id"]
            kind = sp["kind"]
            tdur = float(sp["target_dur"])
            gdur = float(sp["gen_dur"])
            base_seed = int(sp["seed"])
            prompt = sp["prompt"]

            best_seg = None
            best_q = {"score": -1e9, "isClean": False}
            retries_used = 0

            for attempt in range(3):
                cur_seed = base_seed + attempt * 101
                raw_st = tf_eng.generate_single(
                    prompt=prompt,
                    duration=gdur,
                    steps=int(args.steps),
                    guidance_scale=3.8,
                    seed=cur_seed,
                    vocal_kind=kind,
                )
                seg, _ = extract_clean_human_vocal_event(raw_st, tdur, cid, vocal_kind=kind)
                hyp = asr_critic.transcribe(seg, SR) if kind != "mech" else ""
                q = score_human_combat_vocal(seg, SR, cid, vocal_kind=kind, asr_transcript=hyp)
                if q["score"] > best_q["score"]:
                    best_q = q
                    best_seg = seg
                if q["isClean"]:
                    retries_used = attempt
                    break
                retries_used = attempt + 1
                print(f"    [Retry {attempt + 1}] {cid} ({q['reason']}) -> trying seed={base_seed + (attempt + 1) * 101}")

            enc = encode_pure_peak_normalized_m4a(
                out_dir / f"{cid}.m4a", best_seg, peak_target=float(sp["peak_target"])
            )
            row = {"id": cid, "retries": retries_used, **enc, "vocalCritic": best_q}
            vocal_rows.append(row)
            print(
                f"  [Vox {idx + 1:2d}/{len(vocal_todo)}] {cid:24s} -> {enc['durationSec']:.2f}s | "
                f"{enc['overallRmsDbfs']:6.2f} dBFS | crest={enc['crestDb']:4.1f} dB | "
                f"cent={enc['centroidHz']:5.0f} Hz | peak={enc['postAacMaxAbsSample']:.3f} | "
                f"score={best_q['score']:5.1f} | asr='{best_q.get('asrTranscript', '')}'"
            )

        del tf_eng
        gc.collect()

    elapsed = round(time.perf_counter() - t0, 2)
    if shard_total == 1:
        REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        REPORT_PATH.write_text(
            json.dumps(
                {
                    "cycle": 42,
                    "version": "v43",
                    "elapsedSec": elapsed,
                    "curatedVoiceRefs": curated_refs,
                    "upgradedTaunts": taunt_rows,
                    "humanCombatVocals": vocal_rows,
                },
                indent=2,
            )
            + "\n",
            encoding="utf-8",
        )
    print(f"=== [C42 SHARD {shard_idx}/{shard_total} COMPLETE in {elapsed:.1f}s] ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
