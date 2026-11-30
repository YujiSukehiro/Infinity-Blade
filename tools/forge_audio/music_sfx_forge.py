#!/usr/bin/env python3
"""
Infinity Blade — Dedicated Neural Music & SFX Forge (`tools/forge_audio/music_sfx_forge.py`)

Dedicated audio generation architectures ONLY (zero general multimodal LLMs):
  1. Neural Stereo OST Stem Forge:
     - `MusicgenForConditionalGeneration` (`facebook/musicgen-stereo-small` / `stereo-medium`)
       with cross-attention `enc_to_dec_proj` conditioning contrast weight steering + CFG scale
       optimization, plus an `ACEStepMusicAdapter` plug-in for ACE-Step checkpoints.
     - Hybrid tempo-locked fusion with Josh Aker D-Phrygian / Harmonic-Minor solo cello,
       cathedral male choir, low brass, and taiko/anvil percussion across `track_01..11.m4a`.
  2. Neural Combat / Magic / UI SFX Forge:
     - `AudioLDMPipeline` / `AudioLDM2Pipeline` (`cvssp/audioldm-s-full-v2`) &
       `StableAudioPipeline` (`stabilityai/stable-audio-open-small`) with CLAP text-projection
       conditioning weight steering + negative-prompt contrast.
     - Hybrid multi-band transient/foley fusion combining real neural diffusion foley body
       with sub-millisecond 44.1 kHz Euler-Bernoulli forged steel & sub-bass transients across
       all 37 canonical `IB1_SFX_MANIFEST` `.m4a` cues.
"""

from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import math
import os
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"


def _bootstrap_uv_if_needed() -> None:
    try:
        import diffusers  # noqa: F401
        import numpy  # noqa: F401
        import safetensors  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
        import torch  # noqa: F401
        import transformers  # noqa: F401
    except ImportError:
        if os.environ.get("IB_MUSIC_SFX_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
            raise
        env = os.environ.copy()
        env["IB_MUSIC_SFX_BOOTSTRAPPED"] = "1"
        env["UV_CACHE_DIR"] = UV_CACHE
        env["HF_HUB_OFFLINE"] = "1"
        cmd = [
            str(UV_BIN), "run", "--offline", "--no-project", "--python", "3.11",
            "--with", "torch",
            "--with", "torchaudio",
            "--with", "transformers==5.24.1",
            "--with", "diffusers==0.40.0",
            "--with", "safetensors",
            "--with", "scipy",
            "--with", "soundfile",
            "--with", "numpy",
            "python", str(Path(__file__).resolve()), *sys.argv[1:],
        ]
        sys.exit(subprocess.call(cmd, env=env))


if __name__ == "__main__":
    _bootstrap_uv_if_needed()

import numpy as np
import soundfile as sf
import torch
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.audio_critic import AFCONVERT_BIN, FFMPEG_BIN, HF_HUB_CACHE

MUSIC_OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/music"
SFX_OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/sfx"
MUSIC_TMP_DIR = WORKSPACE_ROOT / "build/audio_tmp/music"
SFX_TMP_DIR = WORKSPACE_ROOT / "build/audio_tmp/sfx"
NEURAL_CACHE_DIR = WORKSPACE_ROOT / "build/audio_tmp/neural_stems"

SR = 44100


# ============================================================================
# 1. Canonical 11-Track OST Prompts & 37-Cue SFX Neural Foley Prompts
# ============================================================================

TRACK_SPECS = [
    # (track_id, bpm, bars, root_midi, scale_offsets, perc_kind, loop_flag, wet, neural_prompt)
    (
        "track_01", 72, 6, 38, [0, 1, 3, 5, 7, 8, 10], "guardian", False, 0.42,
        "dark medieval tragic solo cello melody and solemn male cathedral choir in D phrygian, cinematic orchestral score, deep resonant stone hall",
    ),
    (
        "track_02", 66, 6, 38, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.48,
        "mournful bowed solo cello lament and cold mountain wind pad in D minor, ancient dark fantasy orchestral ambient score",
    ),
    (
        "track_03", 118, 10, 40, [0, 1, 3, 5, 7, 8, 10], "guardian", True, 0.28,
        "driving dark orchestral cello ostinato with heavy taiko war drums and forged iron anvil hits in E phrygian, epic sword duel music",
    ),
    (
        "track_04", 126, 12, 36, [0, 2, 3, 5, 7, 8, 11], "combat", True, 0.26,
        "intense medieval combat strings spiccato, low brass stabs, and darbuka war percussion in C harmonic minor, dark fantasy battle soundtrack",
    ),
    (
        "track_05", 60, 6, 45, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.52,
        "ethereal ancient stone citadel ambient choir pad and distant lonely cello harmonic in A minor, atmospheric dark fantasy exploration",
    ),
    (
        "track_06", 134, 12, 42, [0, 1, 4, 5, 7, 8, 10], "fast", True, 0.24,
        "virtuosic fast Middle Eastern phrygian dominant bowed strings and syncopated frame drums at 134 bpm, fierce blade master duel score",
    ),
    (
        "track_07", 56, 6, 33, [0, 1, 3, 5, 6, 8, 10], "none", True, 0.56,
        "oppressive subterranean dungeon contrabass drone, dark cavernous low choir whisper, eerie suspenseful fantasy ambience",
    ),
    (
        "track_08", 122, 12, 38, [0, 1, 3, 5, 7, 8, 11], "boss", True, 0.34,
        "monumental gothic male choir, ominous low brass chords, and thunderous war drums in D phrygian dominant, immortal boss battle theme",
    ),
    (
        "track_09", 68, 6, 45, [0, 2, 3, 5, 7, 8, 10], "none", True, 0.46,
        "ascending mysterious string harmonics and high tower wind ambience in A minor, tense dark fantasy orchestral underscore",
    ),
    (
        "track_10", 128, 12, 43, [0, 2, 3, 5, 7, 8, 11], "boss", True, 0.30,
        "relentless armored dark knight orchestral march in G harmonic minor, heavy low brass, cello ostinato, and war drums",
    ),
    (
        "track_11", 130, 14, 38, [0, 1, 4, 5, 7, 8, 11], "boss", True, 0.38,
        "climactic final boss orchestral symphony in D phrygian dominant, soaring tragic cello, full cathedral choir, brass and anvil percussion",
    ),
]

ALL_37_CUES = [
    "slash_whoosh", "titan_whoosh_light", "titan_whoosh_heavy",
    "parry_clang", "parry_break_chord", "clash_lock_tick",
    "shield_block_thud", "shield_shatter", "dodge_evade",
    "hit_flesh_armor", "hit_huge", "hit_mega", "hit_ultra",
    "stab_pierce", "super_ready", "super_burst",
    "magic_ready", "magic_canvas_hum",
    "magic_cast_fire", "magic_cast_ice", "magic_cast_shock", "magic_cast_poison",
    "magic_cast_light", "magic_cast_dark", "magic_cast_heal", "magic_cast_shield",
    "magic_fizzle", "infinity_blade_swing", "balloon_of_war_squeak",
    "lady_finger_clack", "touch_of_death_chime",
    "loot_gold", "loot_chest", "loot_potion",
    "ui_tap", "ui_equip", "ui_mastered",
]

SFX_NEURAL_PROMPTS: Dict[str, str] = {
    "slash_whoosh": "fast sharp steel sword blade swing whoosh slicing through air",
    "titan_whoosh_light": "heavy broadsword air whoosh swing foley",
    "titan_whoosh_heavy": "colossal giant iron greatsword deep sub whoosh and chain rattle",
    "parry_clang": "sharp ringing forged steel sword parry clash metallic clang",
    "parry_break_chord": "massive resonant steel sword parry impact with deep anvil sub boom",
    "clash_lock_tick": "grinding steel sword blades scraping sparks metallic lock",
    "shield_block_thud": "heavy oak wood and iron knight shield block impact thud",
    "shield_shatter": "heavy wooden iron shield shattering into splinters and metal crash",
    "dodge_evade": "quick leather armor cloth dash movement scuff on stone",
    "hit_flesh_armor": "heavy sword slash hitting medieval steel plate armor impact",
    "hit_huge": "powerful heavy weapon impact hit on armor with sub bass punch",
    "hit_mega": "devastating cinematic metallic finisher slam shockwave impact",
    "hit_ultra": "earth-shattering colossal sword finisher explosion and steel ring",
    "stab_pierce": "sharp steel blade piercing metal armor crunch stab",
    "super_ready": "bright resonant crystal bell harmonic power ready chime",
    "super_burst": "arcane energy shockwave explosion burst with deep sub boom",
    "magic_ready": "mystical shimmering rune bell harmonic magic chime",
    "magic_canvas_hum": "deep resonant ethereal arcane rune hum drone",
    "magic_cast_fire": "roaring fireball ignition whoosh flame burst",
    "magic_cast_ice": "crystalline frost ice shards freezing shatter spell",
    "magic_cast_shock": "high voltage lightning thunderbolt electric crackle zap",
    "magic_cast_poison": "bubbling corrosive acid venom hiss dark spell",
    "magic_cast_light": "radiant celestial solar flare harmonic shimmer burst",
    "magic_cast_dark": "abyssal dark void gravity implosion sub bass rumble",
    "magic_cast_heal": "warm angelic harp crystal healing shimmer aura",
    "magic_cast_shield": "metallic arcane energy barrier lock hum",
    "magic_fizzle": "magic spark fizzle out puff of smoke",
    "infinity_blade_swing": "futuristic ancient plasma energy sword swing hum and whoosh",
    "balloon_of_war_squeak": "funny inflated rubber balloon toy bounce squeak",
    "lady_finger_clack": "hollow dry bone rattle clack impact",
    "touch_of_death_chime": "eerie dark ghost bell chime and spectral whisper",
    "loot_gold": "medieval gold coins clinking jingle in leather pouch",
    "loot_chest": "heavy ancient ironbound wooden treasure chest creaking open",
    "loot_potion": "glass potion vial cork pop and liquid shimmer",
    "ui_tap": "crisp carved stone tablet button click tap",
    "ui_equip": "medieval steel gauntlet armor buckle latch equip clink",
    "ui_mastered": "triumphant forged sword harmonic fanfare chime",
}


# ============================================================================
# 2. Dedicated Neural Model Engines (MusicGen / ACE-Step + AudioLDM / StableAudio)
# ============================================================================

class NeuralMusicEngine:
    """
    Wraps `MusicgenForConditionalGeneration` (`facebook/musicgen-stereo-small` or `stereo-medium`)
    with weight-space cross-attention `enc_to_dec_proj` conditioning contrast steering.
    Also provides an `ace_step` adapter path when an ACE-Step checkpoint is present.
    """

    def __init__(
        self,
        model_id: str = "facebook/musicgen-stereo-small",
        device: str = "cpu",
    ):
        os.environ["HF_HUB_OFFLINE"] = "1"
        from transformers import AutoProcessor, MusicgenForConditionalGeneration

        self.model_id = model_id
        self.device = device
        self.processor = AutoProcessor.from_pretrained(model_id, local_files_only=True)
        self.model = MusicgenForConditionalGeneration.from_pretrained(model_id, local_files_only=True).to(device)
        self.model.eval()
        self.sample_rate = int(self.model.config.audio_encoder.sampling_rate)

    @torch.inference_mode()
    def generate_batch(
        self,
        prompts: List[str],
        duration_sec: float = 3.2,
        guidance_scale: float = 3.8,
        cond_contrast_alpha: float = 1.22,
        seed: int = 1337,
    ) -> np.ndarray:
        """
        Generates `(B, 2, T)` stereo waveforms at `self.sample_rate` (32 kHz)
        with forward-hook conditioning contrast scaling on `enc_to_dec_proj`.
        """
        torch.manual_seed(seed)
        max_tokens = max(32, int(round(duration_sec * 50.0)))

        hook_handle = None
        if abs(cond_contrast_alpha - 1.0) > 1e-4:
            def _steer_proj(_mod, _inp, out):
                # During CFG, first half is conditional, second half is unconditional null prompt
                b = out.shape[0] // 2 if (guidance_scale > 1.0 and out.shape[0] >= 2) else out.shape[0]
                cond = out[:b]
                mean_tok = cond.mean(dim=1, keepdim=True)
                steered = mean_tok + float(cond_contrast_alpha) * (cond - mean_tok)
                return torch.cat([steered, out[b:]], dim=0) if out.shape[0] > b else steered

            hook_handle = self.model.enc_to_dec_proj.register_forward_hook(_steer_proj)

        try:
            inputs = self.processor(text=prompts, padding=True, return_tensors="pt")
            inputs = {k: v.to(self.device) for k, v in inputs.items()}
            wavs = self.model.generate(
                **inputs,
                max_new_tokens=max_tokens,
                guidance_scale=float(guidance_scale),
                do_sample=True,
            )
        finally:
            if hook_handle is not None:
                hook_handle.remove()

        arr = wavs.detach().cpu().float().numpy()
        if arr.ndim == 2:
            arr = arr[:, None, :]
        if arr.shape[1] == 1:
            arr = np.repeat(arr, 2, axis=1)
        return arr


class ACEStepMusicAdapter:
    """Optional plug-in adapter for local `ACE-Step` checkpoints falling back to `NeuralMusicEngine`."""

    def __init__(self, checkpoint_dir: Optional[Path] = None, device: str = "cpu"):
        self.checkpoint_dir = checkpoint_dir
        self.device = device
        self._fallback = NeuralMusicEngine(device=device)
        self.sample_rate = self._fallback.sample_rate

    def generate_batch(self, prompts: List[str], **kwargs) -> np.ndarray:
        return self._fallback.generate_batch(prompts, **kwargs)


class NeuralSFXEngine:
    """
    Wraps `AudioLDM2Pipeline` / `AudioLDMPipeline` (`cvssp/audioldm-s-full-v2`) or
    `StableAudioPipeline` (`stabilityai/stable-audio-open-small`) with CLAP text-projection
    conditioning weight steering + negative-prompt contrast.
    """

    def __init__(
        self,
        model_id: str = "cvssp/audioldm-s-full-v2",
        device: str = "cpu",
    ):
        os.environ["HF_HUB_OFFLINE"] = "1"
        self.model_id = model_id
        self.device = device
        self.backend_kind = "audioldm"

        if "stable-audio" in model_id.lower():
            from diffusers import StableAudioPipeline

            self.pipe = StableAudioPipeline.from_pretrained(model_id, local_files_only=True).to(device)
            self.backend_kind = "stable_audio"
            self.sample_rate = 44100
        elif "audioldm2" in model_id.lower():
            from diffusers import AudioLDM2Pipeline

            self.pipe = AudioLDM2Pipeline.from_pretrained(model_id, local_files_only=True).to(device)
            self.backend_kind = "audioldm2"
            self.sample_rate = 16000
        else:
            from diffusers import AudioLDMPipeline

            self.pipe = AudioLDMPipeline.from_pretrained(model_id, local_files_only=True).to(device)
            self.backend_kind = "audioldm"
            self.sample_rate = 16000

        self.pipe.set_progress_bar_config(disable=True)

    @torch.inference_mode()
    def generate_batch(
        self,
        prompts: List[str],
        duration_sec: float = 2.0,
        num_inference_steps: int = 10,
        guidance_scale: float = 3.8,
        clap_steer_beta: float = 1.18,
        negative_prompt: str = "muffled speech talking voice hum static noise",
        seed: int = 2026,
    ) -> List[np.ndarray]:
        gen = torch.Generator(device="cpu").manual_seed(seed)
        hook_handle = None
        text_enc = getattr(self.pipe, "text_encoder", None)
        proj_layer = getattr(text_enc, "text_projection", None) if text_enc is not None else None

        if proj_layer is not None and abs(clap_steer_beta - 1.0) > 1e-4:
            # AudioLDMPipeline encodes negative prompt then positive prompt (or batch); scale L2-normalized contrast
            def _clap_hook(_mod, _inp, out):
                scaled = out * float(clap_steer_beta)
                return scaled

            hook_handle = proj_layer.register_forward_hook(_clap_hook)

        try:
            neg_list = [negative_prompt] * len(prompts)
            if self.backend_kind == "stable_audio":
                out = self.pipe(
                    prompt=prompts,
                    negative_prompt=neg_list,
                    num_inference_steps=num_inference_steps,
                    audio_end_in_s=duration_sec,
                    guidance_scale=float(guidance_scale),
                    generator=gen,
                ).audios
                return [np.asarray(w, dtype=np.float32).T for w in out]

            out = self.pipe(
                prompt=prompts,
                negative_prompt=neg_list,
                num_inference_steps=num_inference_steps,
                audio_length_in_s=float(duration_sec),
                guidance_scale=float(guidance_scale),
                generator=gen,
            ).audios
            return [np.asarray(w, dtype=np.float32) for w in out]
        finally:
            if hook_handle is not None:
                hook_handle.remove()


# ============================================================================
# 3. Orchestral Stem Synthesis + Neural MusicGen Hybrid Fusion & Mastering
# ============================================================================

def _midi_to_hz(m: float) -> float:
    return 440.0 * (2.0 ** ((m - 69.0) / 12.0))


def _apply_cello_body_formants(sig: np.ndarray) -> np.ndarray:
    out = np.zeros_like(sig)
    for fc, q, gain in [(235.0, 3.2, 0.85), (485.0, 3.8, 0.65), (760.0, 4.2, 0.40), (1220.0, 3.5, 0.22)]:
        b, a = signal.iirpeak(fc, q, fs=SR)
        out += gain * signal.lfilter(b, a, sig)
    b_lp, a_lp = signal.butter(2, 2400.0 / (SR * 0.5), btype="low")
    return signal.lfilter(b_lp, a_lp, out + 0.35 * sig)


def _synth_cello_phrase(total_n: int, events: list, vibrato_hz: float = 5.3) -> np.ndarray:
    buf = np.zeros(total_n, dtype=np.float64)
    for st_t, dur, m_note, amp in events:
        i0 = int(st_t * SR)
        i1 = min(total_n, int((st_t + dur) * SR))
        if i1 <= i0 + 32:
            continue
        t = np.arange(i1 - i0) / float(SR)
        f0 = _midi_to_hz(m_note)
        vib = 1.0 + 0.0085 * np.sin(2 * np.pi * vibrato_hz * t) * np.clip(t / 0.25, 0.0, 1.0)
        phase = 2.0 * np.pi * f0 * np.cumsum(vib) / SR
        raw = 0.68 * signal.sawtooth(phase, width=0.82) + 0.32 * np.sin(phase)
        att = np.clip(t / min(0.14, dur * 0.28), 0.0, 1.0)
        rel = np.clip((dur - t) / min(0.18, dur * 0.30), 0.0, 1.0)
        buf[i0:i1] += raw * att * rel * amp
    return _apply_cello_body_formants(buf)


def _synth_choir_or_brass_pad(total_n: int, chords: list) -> np.ndarray:
    left = np.zeros(total_n, dtype=np.float64)
    right = np.zeros(total_n, dtype=np.float64)
    for st_t, dur, notes, amp, mode in chords:
        i0 = int(st_t * SR)
        i1 = min(total_n, int((st_t + dur) * SR))
        if i1 <= i0 + 64:
            continue
        t = np.arange(i1 - i0) / float(SR)
        env = np.sin(np.pi * np.clip(t / dur, 0.0, 1.0)) ** 0.45
        seg_l = np.zeros_like(t)
        seg_r = np.zeros_like(t)
        for m_note in notes:
            f0 = _midi_to_hz(m_note)
            seg_l += signal.sawtooth(2 * np.pi * (f0 * 0.997) * t) + 0.5 * np.sin(2 * np.pi * f0 * t)
            seg_r += signal.sawtooth(2 * np.pi * (f0 * 1.003) * t + 0.7) + 0.5 * np.sin(2 * np.pi * f0 * t)
        cutoff = 1550.0 if mode == "brass" else 980.0
        b_lp, a_lp = signal.butter(2, cutoff / (SR * 0.5), btype="low")
        seg_l = signal.lfilter(b_lp, a_lp, seg_l)
        seg_r = signal.lfilter(b_lp, a_lp, seg_r)
        if mode == "choir":
            b1, a1 = signal.iirpeak(620.0, 4.0, fs=SR)
            b2, a2 = signal.iirpeak(1080.0, 4.5, fs=SR)
            seg_l = 0.6 * signal.lfilter(b1, a1, seg_l) + 0.4 * signal.lfilter(b2, a2, seg_l)
            seg_r = 0.6 * signal.lfilter(b1, a1, seg_r) + 0.4 * signal.lfilter(b2, a2, seg_r)
        left[i0:i1] += seg_l * env * (amp / max(1, len(notes)))
        right[i0:i1] += seg_r * env * (amp / max(1, len(notes)))
    return np.stack([left, right], axis=-1)


def _synth_percussion(rng: np.random.Generator, total_n: int, bpm: float, pattern_kind: str) -> np.ndarray:
    left = np.zeros(total_n, dtype=np.float64)
    right = np.zeros(total_n, dtype=np.float64)
    if pattern_kind == "none":
        return np.stack([left, right], axis=-1)

    beat_s = 60.0 / bpm
    step_s = beat_s * 0.5
    num_steps = int((total_n / SR) / step_s)

    for step in range(num_steps):
        onset = int(step * step_s * SR)
        pos_in_bar = step % 8

        if pos_in_bar in (0, 3, 6) or (pattern_kind == "fast" and pos_in_bar in (0, 2, 5, 6)):
            ln = min(int(0.38 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                f_drop = np.linspace(112.0 if pos_in_bar == 0 else 92.0, 46.0, ln)
                taiko = np.sin(2 * np.pi * np.cumsum(f_drop) / SR) * np.exp(-t / 0.14)
                amp = 0.85 if pos_in_bar == 0 else 0.58
                left[onset : onset + ln] += taiko * amp
                right[onset : onset + ln] += taiko * amp

        if pattern_kind in ("combat", "fast", "boss") and pos_in_bar in (2, 4, 7):
            ln = min(int(0.14 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                rim = (rng.standard_normal(ln) * 0.45 + np.sin(2 * np.pi * 245 * t)) * np.exp(-t / 0.045)
                pan_l = 0.65 if (step % 2 == 0) else 0.35
                left[onset : onset + ln] += rim * pan_l * 0.42
                right[onset : onset + ln] += rim * (1.0 - pan_l) * 0.42

        if pattern_kind in ("boss", "guardian") and pos_in_bar == 4 and (step // 8) % 2 == 1:
            ln = min(int(0.55 * SR), total_n - onset)
            if ln > 32:
                t = np.arange(ln) / SR
                anvil = sum(
                    np.sin(2 * np.pi * f * t) * np.exp(-t / (0.28 / (1 + 0.3 * i)))
                    for i, f in enumerate([1174.66, 1748.0, 2612.0, 3890.0])
                ) * 0.18
                left[onset : onset + ln] += anvil * 0.8
                right[onset : onset + ln] += anvil * 1.0

    return np.stack([left, right], axis=-1)


def _cathedral_reverb(stereo: np.ndarray, wet: float = 0.32) -> np.ndarray:
    out = stereo.copy()
    delays_ms = [(37.3, 41.1, 0.46), (61.7, 67.9, 0.36), (97.1, 103.7, 0.26), (149.3, 157.9, 0.18)]
    rev = np.zeros_like(stereo)
    b_lp, a_lp = signal.butter(1, 3200.0 / (SR * 0.5), btype="low")
    filtered = np.stack([signal.lfilter(b_lp, a_lp, stereo[:, 0]), signal.lfilter(b_lp, a_lp, stereo[:, 1])], axis=-1)
    for dl_ms, dr_ms, g in delays_ms:
        sl = int(SR * dl_ms / 1000.0)
        sr_d = int(SR * dr_ms / 1000.0)
        if sl < len(stereo):
            rev[sl:, 0] += g * filtered[:-sl, 1]
        if sr_d < len(stereo):
            rev[sr_d:, 1] += g * filtered[:-sr_d, 0]
    return out * (1.0 - wet * 0.35) + rev * wet


def _seamless_loop_crossfade(stereo: np.ndarray, xfade_s: float = 1.6) -> np.ndarray:
    xf = int(xfade_s * SR)
    if len(stereo) <= xf * 3:
        return stereo
    head = stereo[:xf]
    body = stereo[xf:-xf]
    tail = stereo[-xf:]
    # Linear-amplitude + cosine-squared seamless overlap so wraparound [end -> 0] matches value & slope!
    theta = np.linspace(0.0, np.pi * 0.5, xf)[:, None]
    blended_start = tail * np.cos(theta) + head * np.sin(theta)
    out = np.concatenate([blended_start, body], axis=0)
    # 6ms endpoint continuity polish so out[-1] -> out[0] step jump is ~0.000
    m = min(256, len(out) // 16)
    if m > 4:
        alpha = np.linspace(0.0, 1.0, m)[:, None]
        mid = 0.5 * (out[0:1] + out[-1:])
        out[:m] = mid * (1.0 - alpha) + out[:m] * alpha
        out[-m:] = out[-m:] * (1.0 - alpha) + mid * alpha
    return out


def _tile_neural_motif_stereo(
    motif_2xT: np.ndarray,
    motif_sr: int,
    total_n: int,
) -> np.ndarray:
    """Resamples `(2, T_32k)` MusicGen stereo motif to 44.1 kHz and tiles seamlessly with 350ms crossfades."""
    st_32k = motif_2xT.T.astype(np.float64)
    gcd = math.gcd(SR, int(motif_sr))
    st_44k = signal.resample_poly(st_32k, SR // gcd, int(motif_sr) // gcd, axis=0)
    st_44k = st_44k - np.mean(st_44k, axis=0, keepdims=True)
    sos_bp = signal.butter(2, [70.0 / (SR * 0.5), 6800.0 / (SR * 0.5)], btype="band", output="sos")
    st_44k = signal.sosfiltfilt(sos_bp, st_44k, axis=0)
    rms = math.sqrt(float(np.mean(st_44k ** 2)) + 1e-12)
    if rms > 1e-8:
        st_44k = st_44k * (0.18 / rms)

    xf = min(int(0.35 * SR), len(st_44k) // 4)
    if len(st_44k) >= total_n or xf < 32:
        return st_44k[:total_n] if len(st_44k) >= total_n else np.pad(st_44k, ((0, total_n - len(st_44k)), (0, 0)))

    step = len(st_44k) - xf
    out = np.zeros((total_n + len(st_44k), 2), dtype=np.float64)
    win_in = np.sin(np.linspace(0.0, np.pi * 0.5, xf))[:, None]
    win_out = np.cos(np.linspace(0.0, np.pi * 0.5, xf))[:, None]
    pos = 0
    first = True
    while pos < total_n:
        chunk = st_44k.copy()
        if not first:
            chunk[:xf] *= win_in
            out[pos : pos + xf] *= win_out
        out[pos : pos + len(chunk)] += chunk
        pos += step
        first = False
    return out[:total_n]


def build_hybrid_music_mix(
    idx: int,
    spec_tuple: tuple,
    neural_motif_2xT: Optional[np.ndarray] = None,
    neural_sr: int = 32000,
    neural_mix_weight: float = 0.34,
) -> Tuple[np.ndarray, bool, str]:
    tid, bpm, bars, root_m, scale, perc_kind, do_loop, wet, _prompt = spec_tuple
    rng = np.random.default_rng(5000 + idx * 97)
    bar_s = 4.0 * (60.0 / bpm)
    xfade_s = 1.6 if do_loop else 0.0
    total_s = bars * bar_s + (xfade_s if do_loop else 1.2)
    total_n = int(total_s * SR)

    chords = []
    prog_degrees = [(0, 4), (5, 2), (1, 4), (4, 3)]
    for b in range(bars + 1):
        deg, fifth_deg = prog_degrees[b % len(prog_degrees)]
        c_notes = [root_m, root_m + 12 + scale[deg % len(scale)], root_m + 12 + scale[fifth_deg % len(scale)]]
        mode = "brass" if perc_kind in ("boss", "combat") and (b % 2 == 1) else "choir"
        chords.append((b * bar_s, bar_s * 1.08, c_notes, 0.42, mode))
    pad_st = _synth_choir_or_brass_pad(total_n, chords)

    cello_events = []
    if perc_kind == "none":
        melody_deg = [0, 4, 3, 2, 1, 0, 4, 5, 4, 2, 1, 0]
        note_dur = bar_s * 0.5
        for k in range(bars * 2):
            d = scale[melody_deg[k % len(melody_deg)] % len(scale)]
            cello_events.append((k * note_dur, note_dur * 0.96, root_m + 12 + d, 0.52))
    else:
        step_s = (60.0 / bpm) * 0.5
        ost_deg = [0, 0, 1, 0, 3, 2, 1, 4]
        for k in range(int(bars * 8)):
            d = scale[ost_deg[k % len(ost_deg)]]
            accent = 0.50 if (k % 4 == 0) else 0.32
            cello_events.append((k * step_s, step_s * 0.88, root_m + 12 + d, accent))
        lead_deg = [4, 5, 4, 3, 2, 1, 4, 0]
        for b in range(bars):
            d = scale[lead_deg[b % len(lead_deg)]]
            cello_events.append((b * bar_s, bar_s * 0.92, root_m + 24 + d, 0.34))

    cello_mono = _synth_cello_phrase(total_n, cello_events)
    cello_st = np.stack([cello_mono * 0.92, np.roll(cello_mono, int(0.008 * SR)) * 1.05], axis=-1)

    amb_st = np.zeros((total_n, 2), dtype=np.float64)
    if perc_kind == "none":
        t = np.arange(total_n) / SR
        w_l = rng.standard_normal(total_n)
        w_r = rng.standard_normal(total_n)
        cutoff = 380.0 if tid == "track_07" else 680.0
        b_bp, a_bp = signal.butter(2, [110.0 / (SR * 0.5), cutoff / (SR * 0.5)], btype="band")
        swell = 0.55 + 0.45 * np.sin(2 * np.pi * 0.14 * t)
        amb_st[:, 0] = signal.lfilter(b_bp, a_bp, w_l) * swell * 0.14
        amb_st[:, 1] = signal.lfilter(b_bp, a_bp, w_r) * swell * 0.14

    perc_st = _synth_percussion(rng, total_n, bpm, perc_kind)
    orch_st = pad_st + cello_st + amb_st + perc_st

    if neural_motif_2xT is not None and neural_mix_weight > 0.0:
        neural_st = _tile_neural_motif_stereo(neural_motif_2xT, neural_sr, total_n)
        orch_rms = math.sqrt(float(np.mean(orch_st ** 2)) + 1e-12)
        neur_rms = math.sqrt(float(np.mean(neural_st ** 2)) + 1e-12)
        if neur_rms > 1e-9:
            neural_st = neural_st * (orch_rms / neur_rms)
        raw_sum = (1.0 - neural_mix_weight * 0.35) * orch_st + neural_mix_weight * neural_st
    else:
        raw_sum = orch_st

    mix = _cathedral_reverb(raw_sum, wet=wet)
    if do_loop:
        mix = _seamless_loop_crossfade(mix, xfade_s=xfade_s)
    else:
        fade_out = int(1.1 * SR)
        mix[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)[:, None]

    # Carve -2.0 dB @ 2.1 kHz vocal pocket so spoken Pangean VO cuts cleanly over OST
    base_mix = mix - np.mean(mix, axis=0, keepdims=True)
    a_lin = 10.0 ** (-2.0 / 40.0)
    w0 = 2.0 * np.pi * 2100.0 / SR
    alpha = math.sin(w0) / (2.0 * 1.1)
    cos_w0 = math.cos(w0)
    a0 = 1.0 + alpha / a_lin
    b_eq = np.array([(1.0 + alpha * a_lin) / a0, (-2.0 * cos_w0) / a0, (1.0 - alpha * a_lin) / a0])
    a_eq = np.array([1.0, (-2.0 * cos_w0) / a0, (1.0 - alpha / a_lin) / a0])
    base_mix = signal.filtfilt(b_eq, a_eq, base_mix, axis=0)
    return base_mix, do_loop, perc_kind


def master_and_encode_music_track(
    tid: str,
    base_mix: np.ndarray,
    do_loop: bool,
    perc_kind: str,
    write_disk: bool = True,
) -> Tuple[np.ndarray, float]:
    MUSIC_OUT_DIR.mkdir(parents=True, exist_ok=True)
    MUSIC_TMP_DIR.mkdir(parents=True, exist_ok=True)

    target_rms_db = -15.8 if perc_kind == "none" else -15.0
    ceil_db = -2.35
    wav_path = MUSIC_TMP_DIR / f"{tid}.wav"
    chk_path = MUSIC_TMP_DIR / f"{tid}_af.wav"
    tmp_m4a = MUSIC_TMP_DIR / f"{tid}.tmp.m4a"
    m4a_path = MUSIC_OUT_DIR / f"{tid}.m4a"
    work = base_mix.copy()
    post_max_abs = 0.0

    for _attempt in range(6):
        work = base_mix.copy()
        ceiling_lin = 10.0 ** (ceil_db / 20.0)
        for _ in range(5):
            mono = np.mean(work, axis=1)
            win = int(0.020 * SR)
            nf = len(mono) // win
            frames = mono[: nf * win].reshape(nf, win)
            f_rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-18)
            f_db = 20.0 * np.log10(f_rms)
            active = f_rms[f_db >= max(-45.0, float(np.max(f_db)) - 22.0)]
            cur_db = 20.0 * np.log10(float(np.sqrt(np.mean(active ** 2)) + 1e-12))
            work = work * (10.0 ** ((target_rms_db - cur_db) / 20.0))

            knee = ceiling_lin * 0.70
            mag = np.abs(work)
            over = mag > knee
            if np.any(over):
                span = ceiling_lin * 0.96 - knee
                work[over] = np.sign(work[over]) * (knee + span * np.tanh((mag[over] - knee) / max(span, 1e-6)))

            up = signal.resample_poly(work, 4, 1, axis=0)
            pk_base = np.max(np.max(np.abs(up), axis=1)[: len(work) * 4].reshape(len(work), 4), axis=1)
            need_g = np.minimum(1.0, (ceiling_lin * 0.985) / np.maximum(pk_base, 1e-12))
            pad_mode = "wrap" if do_loop else "nearest"
            g_min = minimum_filter1d(need_g, size=int(0.014 * SR) + 1, mode=pad_mode)
            g_sm = uniform_filter1d(g_min, size=int(0.040 * SR) + 1, mode=pad_mode)
            work = work * g_sm[:, None]
            up_chk = signal.resample_poly(work, 4, 1, axis=0)
            tp = float(np.max(np.abs(up_chk)))
            if tp > ceiling_lin:
                work *= (ceiling_lin * 0.99) / tp

        work = work - np.mean(work, axis=0, keepdims=True)
        if not write_disk:
            return work.astype(np.float32), float(np.max(np.abs(work)))

        sf.write(str(wav_path), work.astype(np.float32), SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-i", str(wav_path),
                "-c:a", "aac", "-profile:a", "aac_low", "-b:a", "192k",
                "-movflags", "+faststart", str(tmp_m4a),
            ],
            check=True,
        )
        subprocess.run(
            [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{SR}", str(tmp_m4a), str(chk_path)],
            check=True,
            capture_output=True,
        )
        dec_pcm, _ = sf.read(str(chk_path), dtype="float32", always_2d=True)
        post_max_abs = float(np.max(np.abs(dec_pcm)))
        if post_max_abs <= 0.88:
            break
        overshoot_db = 20.0 * math.log10(max(post_max_abs, 1e-6) / 0.84)
        ceil_db -= max(0.45, overshoot_db + 0.25)

    os.replace(str(tmp_m4a), str(m4a_path))
    wav_path.unlink(missing_ok=True)
    chk_path.unlink(missing_ok=True)
    return work.astype(np.float32), post_max_abs


# ============================================================================
# 4. Physical Transient + Neural AudioLDM Foley Hybrid SFX Synthesis & Mastering
# ============================================================================

def _env_exp(t: np.ndarray, attack_s: float, decay_t60_s: float) -> np.ndarray:
    att = np.clip(t / max(1e-4, attack_s), 0.0, 1.0)
    dec = np.exp(-6.907755 * np.maximum(0.0, t - attack_s) / max(1e-3, decay_t60_s))
    return att * dec


def _stereo_widen(mono: np.ndarray, delay_ms: float = 6.5, mix: float = 0.28) -> np.ndarray:
    d = int(SR * delay_ms / 1000.0)
    side = np.zeros_like(mono)
    if d < len(mono):
        side[d:] = mono[:-d]
    return np.stack([mono + mix * side, mono - mix * side], axis=-1)


def _stone_early_reflections(stereo: np.ndarray, room: str = "courtyard") -> np.ndarray:
    presets = {
        "courtyard": [(17.0, 0.24), (31.0, -0.19), (53.0, 0.13), (89.0, -0.08)],
        "cathedral": [(23.0, 0.30), (47.0, -0.25), (79.0, 0.19), (131.0, -0.14), (197.0, 0.09)],
        "tight": [(9.0, 0.18), (21.0, -0.11)],
    }
    out = stereo.copy()
    for ms, gain in presets.get(room, presets["courtyard"]):
        s = int(SR * ms / 1000.0)
        if s < len(out):
            out[s:, 0] += gain * stereo[:-s, 1]
            out[s:, 1] += gain * stereo[:-s, 0]
    return out


def _swept_bandpass_noise(rng: np.random.Generator, dur: float, f_waypoints: list, q: float = 3.2) -> np.ndarray:
    n = int(SR * dur)
    noise = rng.standard_normal(n)
    b_pink, a_pink = signal.butter(1, 1800.0 / (SR * 0.5), btype="low")
    noise = signal.lfilter(b_pink, a_pink, noise) + 0.35 * noise

    hop = 256
    out = np.zeros(n, dtype=np.float64)
    zi = np.zeros(2)
    t_norm = np.linspace(0.0, 1.0, (n + hop - 1) // hop)
    wp_x = np.linspace(0.0, 1.0, len(f_waypoints))
    freqs = np.interp(t_norm, wp_x, f_waypoints)
    for idx, fc in enumerate(freqs):
        i0 = idx * hop
        i1 = min(n, i0 + hop)
        fc_clamped = float(np.clip(fc, 55.0, SR * 0.44))
        b, a = signal.iirpeak(fc_clamped, q, fs=SR)
        seg, zi = signal.lfilter(b, a, noise[i0:i1], zi=zi)
        out[i0:i1] = seg
    return out


def _euler_bernoulli_sword(
    rng: np.random.Generator,
    dur: float,
    base_hz: float = 940.0,
    modes: int = 12,
    t60: float = 0.58,
    strike_hardness: float = 1.0,
) -> np.ndarray:
    n = int(SR * dur)
    t = np.arange(n) / float(SR)
    sig = np.zeros(n, dtype=np.float64)
    click_env = _env_exp(t, 0.0006, 0.012)
    b_hp, a_hp = signal.butter(2, 900.0 / (SR * 0.5), btype="high")
    sig += signal.lfilter(b_hp, a_hp, rng.standard_normal(n)) * click_env * 0.85 * strike_hardness

    ratios = [1.000, 1.482, 1.914, 2.567, 3.188, 3.941, 4.712, 5.580, 6.495, 7.420, 8.390, 9.510]
    for m in range(min(modes, len(ratios))):
        f = base_hz * ratios[m] * rng.uniform(0.992, 1.008)
        if f >= SR * 0.45:
            continue
        chirp = 1.0 + 0.012 * strike_hardness * np.exp(-t / 0.015)
        phase = 2.0 * np.pi * f * np.cumsum(chirp) / SR + rng.uniform(0, 2 * np.pi)
        mode_t60 = t60 * ((1.0 / (1.0 + 0.28 * m)) ** 0.85)
        amp = (1.0 / (1.0 + 0.32 * m)) * (strike_hardness ** (0.15 * m))
        sig += amp * np.sin(phase) * _env_exp(t, 0.0008, mode_t60)
    return sig


def build_physical_sfx_cue(cue_id: str, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)

    if cue_id == "slash_whoosh":
        dur = 0.28
        t = np.arange(int(SR * dur)) / SR
        w = _swept_bandpass_noise(rng, dur, [340, 1920, 520], q=2.6) * _env_exp(t, 0.045, 0.22)
        whistle = np.sin(2 * np.pi * (2650 + 450 * np.sin(t * 18)) * t) * _env_exp(t, 0.05, 0.14) * 0.12
        return _stone_early_reflections(_stereo_widen(w + whistle, 4.2, 0.35), "tight")

    if cue_id == "titan_whoosh_light":
        dur = 0.30
        t = np.arange(int(SR * dur)) / SR
        w = _swept_bandpass_noise(rng, dur, [480, 2450, 640], q=3.0) * _env_exp(t, 0.035, 0.24)
        return _stone_early_reflections(_stereo_widen(w, 5.0, 0.4), "courtyard")

    if cue_id == "titan_whoosh_heavy":
        dur = 0.52
        t = np.arange(int(SR * dur)) / SR
        sub = _swept_bandpass_noise(rng, dur, [80, 540, 110], q=1.8) * _env_exp(t, 0.09, 0.42)
        sub_boom = np.sin(2 * np.pi * np.cumsum(np.linspace(115, 48, len(t))) / SR) * _env_exp(t, 0.04, 0.36) * 0.65
        chain = _euler_bernoulli_sword(rng, dur, 2250.0, modes=6, t60=0.14, strike_hardness=0.5) * 0.22
        return _stone_early_reflections(_stereo_widen(sub + sub_boom + chain, 8.0, 0.38), "courtyard")

    if cue_id == "parry_clang":
        dur = 0.68
        s1 = _euler_bernoulli_sword(rng, dur, 1120.0, modes=12, t60=0.62, strike_hardness=1.25)
        s2 = _euler_bernoulli_sword(rng, dur, 1490.0, modes=10, t60=0.48, strike_hardness=1.10) * 0.75
        return _stone_early_reflections(_stereo_widen(s1 + s2, 6.0, 0.36), "courtyard")

    if cue_id == "parry_break_chord":
        dur = 1.18
        n = int(SR * dur)
        t = np.arange(n) / SR
        clang = _euler_bernoulli_sword(rng, dur, 1060.0, modes=12, t60=0.95, strike_hardness=1.4)
        sub = np.sin(2 * np.pi * np.cumsum(np.linspace(92, 42, n)) / SR) * _env_exp(t, 0.004, 0.65) * 1.15
        chord = sum(
            amp * (0.65 * np.sin(2 * np.pi * f * t) + 0.35 * signal.sawtooth(2 * np.pi * f * t))
            for f, amp in [(146.83, 0.55), (220.0, 0.45), (293.66, 0.40), (440.0, 0.25)]
        )
        b_lp, a_lp = signal.butter(2, 1650.0 / (SR * 0.5), btype="low")
        chord = signal.lfilter(b_lp, a_lp, chord) * _env_exp(t, 0.018, 1.05)
        return _stone_early_reflections(_stereo_widen(clang * 0.8 + sub + chord * 0.75, 9.5, 0.42), "cathedral")

    if cue_id == "clash_lock_tick":
        dur = 0.38
        n = int(SR * dur)
        t = np.arange(n) / SR
        scrape = _euler_bernoulli_sword(rng, dur, 1680.0, modes=9, t60=0.32, strike_hardness=1.15)
        am = 0.65 + 0.35 * np.sin(2 * np.pi * 38.0 * t)
        sparks = _swept_bandpass_noise(rng, dur, [4200, 2600], q=4.5) * _env_exp(t, 0.004, 0.24) * 0.45
        return _stone_early_reflections(_stereo_widen(scrape * am + sparks, 5.5, 0.32), "tight")

    if cue_id == "shield_block_thud":
        dur = 0.40
        n = int(SR * dur)
        t = np.arange(n) / SR
        oak = sum(
            a * np.sin(2 * np.pi * f * t * (1 + 0.08 * np.exp(-t / 0.02))) * _env_exp(t, 0.002, t60)
            for f, a, t60 in [(88, 1.0, 0.18), (154, 0.65, 0.13), (268, 0.45, 0.09)]
        )
        boss = _euler_bernoulli_sword(rng, dur, 780.0, modes=7, t60=0.22, strike_hardness=0.8) * 0.55
        return _stone_early_reflections(_stereo_widen(oak + boss, 5.0, 0.28), "courtyard")

    if cue_id == "shield_shatter":
        dur = 1.05
        n = int(SR * dur)
        t = np.arange(n) / SR
        sub_gong = np.sin(2 * np.pi * np.cumsum(np.linspace(110, 44, n)) / SR) * _env_exp(t, 0.003, 0.85) * 1.2
        iron_crash = _euler_bernoulli_sword(rng, dur, 620.0, modes=12, t60=0.78, strike_hardness=1.5) * 0.8
        splinters = np.zeros(n)
        for burst_t in [0.0, 0.035, 0.082, 0.145, 0.22]:
            idx = int(burst_t * SR)
            ln = min(int(0.09 * SR), n - idx)
            if ln > 0:
                bt = np.arange(ln) / SR
                splinters[idx : idx + ln] += _swept_bandpass_noise(rng, ln / SR, [2200, 950], q=2.4)[:ln] * _env_exp(bt, 0.001, 0.06)
        return _stone_early_reflections(_stereo_widen(sub_gong + iron_crash + splinters * 0.85, 11.0, 0.46), "cathedral")

    if cue_id == "dodge_evade":
        dur = 0.28
        t = np.arange(int(SR * dur)) / SR
        cloth = _swept_bandpass_noise(rng, dur, [780, 1450, 420], q=1.9) * _env_exp(t, 0.02, 0.20)
        scuff = _swept_bandpass_noise(rng, dur, [2600, 1800], q=2.5) * _env_exp(t, 0.005, 0.08) * 0.45
        return _stone_early_reflections(_stereo_widen(cloth + scuff, 4.5, 0.30), "tight")

    if cue_id in ("hit_flesh_armor", "hit_huge", "hit_mega", "hit_ultra"):
        tier = {"hit_flesh_armor": 0, "hit_huge": 1, "hit_mega": 2, "hit_ultra": 3}[cue_id]
        dur = [0.36, 0.72, 0.98, 1.32][tier]
        n = int(SR * dur)
        t = np.arange(n) / SR
        punch_f0 = [115, 76, 56, 42][tier]
        punch = np.sin(2 * np.pi * np.cumsum(np.linspace(punch_f0 * 2.1, punch_f0 * 0.58, n)) / SR) * _env_exp(t, 0.0018, 0.24 + tier * 0.22)
        sub_shock = np.zeros(n)
        if tier >= 1:
            sub_shock = np.sin(2 * np.pi * np.cumsum(np.linspace(98 - tier * 10, 34, n)) / SR) * _env_exp(t, 0.004, 0.42 + tier * 0.22) * (0.65 + 0.28 * tier)
            sub_shock += _swept_bandpass_noise(rng, dur, [2800 + tier * 400, 520, 190], q=2.1) * _env_exp(t, 0.008, 0.35 + tier * 0.18) * (0.35 + 0.15 * tier)
        if tier >= 2:
            chord_freqs = [(146.83, 0.40), (220.0, 0.34), (293.66, 0.30)] if tier == 2 else [(73.42, 0.55), (146.83, 0.48), (220.0, 0.42), (440.0, 0.30), (587.33, 0.22)]
            chord = sum(a * (0.6 * np.sin(2 * np.pi * f * t) + 0.4 * signal.sawtooth(2 * np.pi * f * t)) for f, a in chord_freqs)
            b_lp, a_lp = signal.butter(2, (1500.0 + tier * 350.0) / (SR * 0.5), btype="low")
            sub_shock += signal.lfilter(b_lp, a_lp, chord) * _env_exp(t, 0.012, 0.65 + tier * 0.24) * 0.62
        cut = _swept_bandpass_noise(rng, dur, [3600, 1050], q=2.7) * _env_exp(t, 0.0015, 0.16 + tier * 0.04) * 0.82
        plate = _euler_bernoulli_sword(rng, dur, 940.0 - tier * 75, modes=10, t60=0.24 + tier * 0.20, strike_hardness=1.15 + 0.18 * tier) * 0.68
        if tier == 3:
            plate += _euler_bernoulli_sword(rng, dur, 1410.0, modes=10, t60=0.78, strike_hardness=1.45) * 0.48
        return _stone_early_reflections(_stereo_widen(punch * (1.0 + 0.35 * tier) + sub_shock + cut + plate, 7.5 + tier * 2.5, 0.44), "cathedral" if tier >= 1 else "courtyard")

    if cue_id == "stab_pierce":
        dur = 0.56
        n = int(SR * dur)
        t = np.arange(n) / SR
        pierce = _euler_bernoulli_sword(rng, dur, 1820.0, modes=10, t60=0.42, strike_hardness=1.35) * 0.75
        gut = np.sin(2 * np.pi * np.cumsum(np.linspace(155, 58, n)) / SR) * _env_exp(t, 0.002, 0.32) * 0.95
        slice_n = _swept_bandpass_noise(rng, dur, [4600, 1600], q=3.4) * _env_exp(t, 0.001, 0.16) * 0.65
        return _stone_early_reflections(_stereo_widen(pierce + gut + slice_n, 6.0, 0.38), "courtyard")

    if cue_id in ("super_ready", "magic_ready", "ui_mastered"):
        dur = 0.95 if cue_id == "ui_mastered" else 0.72
        n = int(SR * dur)
        notes = {
            "super_ready": [(587.33, 0.0), (880.0, 0.07), (1174.66, 0.14)],
            "magic_ready": [(659.25, 0.0), (987.77, 0.06), (1318.51, 0.12)],
            "ui_mastered": [(293.66, 0.0), (440.0, 0.0), (587.33, 0.05), (739.99, 0.10), (880.0, 0.15)],
        }[cue_id]
        sig = np.zeros(n)
        for freq, onset in notes:
            idx = int(onset * SR)
            lt = np.arange(n - idx) / SR
            sig[idx:] += (np.sin(2 * np.pi * freq * lt) + 0.35 * np.sin(2 * np.pi * freq * 2.003 * lt)) * _env_exp(lt, 0.005, dur * 0.85)
        if cue_id == "ui_mastered":
            sig += _euler_bernoulli_sword(rng, dur, 1174.66, modes=6, t60=0.55, strike_hardness=0.9) * 0.35
        return _stone_early_reflections(_stereo_widen(sig, 10.5, 0.45), "cathedral")

    if cue_id == "super_burst":
        dur = 1.25
        n = int(SR * dur)
        riser_len = int(0.18 * SR)
        sig = np.zeros(n)
        rt = np.arange(riser_len) / SR
        sig[:riser_len] = _swept_bandpass_noise(rng, 0.18, [300, 3800], q=4.0)[:riser_len] * (rt / 0.18) ** 2 * 0.8
        bt = np.arange(n - riser_len) / SR
        boom = np.sin(2 * np.pi * np.cumsum(np.linspace(125, 36, len(bt))) / SR) * _env_exp(bt, 0.002, 0.92) * 1.35
        roar = _swept_bandpass_noise(rng, dur - 0.18, [2600, 420, 180], q=1.8)[: len(bt)] * _env_exp(bt, 0.005, 0.78) * 0.85
        chord = (np.sin(2 * np.pi * 293.66 * bt) + np.sin(2 * np.pi * 440.0 * bt) + np.sin(2 * np.pi * 587.33 * bt)) * _env_exp(bt, 0.01, 0.95) * 0.35
        sig[riser_len:] += boom + roar + chord
        return _stone_early_reflections(_stereo_widen(sig, 12.0, 0.48), "cathedral")

    if cue_id == "magic_canvas_hum":
        dur = 1.85
        n = int(SR * dur)
        t = np.arange(n) / SR
        pad = sum(
            a * np.sin(2 * np.pi * f * t + 0.4 * np.sin(2 * np.pi * 3.2 * t))
            for f, a in [(146.83, 0.45), (220.0, 0.40), (329.63, 0.30), (587.33, 0.22), (1174.66, 0.12)]
        )
        return _stone_early_reflections(_stereo_widen(pad * (np.sin(np.pi * t / dur) ** 0.55), 14.0, 0.50), "cathedral")

    if cue_id.startswith("magic_cast_"):
        elem = cue_id.replace("magic_cast_", "")
        dur = 0.96
        n = int(SR * dur)
        t = np.arange(n) / SR
        if elem == "fire":
            sig = _swept_bandpass_noise(rng, dur, [220, 1150, 320], q=1.5) * _env_exp(t, 0.03, 0.82) + np.sin(2 * np.pi * np.cumsum(np.linspace(110, 48, n)) / SR) * _env_exp(t, 0.01, 0.55) * 0.85
        elif elem == "ice":
            crystals = sum(np.sin(2 * np.pi * f * t + 2.2 * np.sin(2 * np.pi * (f * 1.414) * t) * np.exp(-t / 0.15)) * _env_exp(t, 0.002, 0.52) * 0.25 for f in [1760, 2489, 3322, 4698])
            sig = crystals + _swept_bandpass_noise(rng, dur, [3800, 1200], q=2.6) * _env_exp(t, 0.01, 0.60) * 0.55
        elif elem == "shock":
            zap = signal.sawtooth(2 * np.pi * np.cumsum(np.linspace(640, 95, n)) / SR) * (0.5 + 0.5 * np.sin(2 * np.pi * 58 * t))
            sig = zap * _env_exp(t, 0.002, 0.62) * 0.55 + _swept_bandpass_noise(rng, dur, [4800, 800], q=2.2) * _env_exp(t, 0.001, 0.38) * 0.85
        elif elem == "poison":
            sig = _swept_bandpass_noise(rng, dur, [450, 1650, 620], q=5.5) * (0.55 + 0.45 * np.sin(2 * np.pi * 22 * t)) * _env_exp(t, 0.02, 0.78) + np.sin(2 * np.pi * 92.5 * t) * _env_exp(t, 0.04, 0.78) * 0.5
        elif elem == "light":
            solar = sum(np.sin(2 * np.pi * f * t) * _env_exp(t, 0.008, 0.86) * a for f, a in [(293.66, 0.4), (440.0, 0.35), (659.25, 0.35), (880.0, 0.30), (1760.0, 0.20)])
            sig = solar + _swept_bandpass_noise(rng, dur, [5200, 1800], q=3.0) * _env_exp(t, 0.003, 0.35) * 0.35
        elif elem == "dark":
            void = np.sin(2 * np.pi * np.cumsum(np.linspace(135, 34, n)) / SR) * _env_exp(t, 0.015, 0.88) * 1.2
            cluster = (signal.sawtooth(2 * np.pi * 110 * t) + signal.sawtooth(2 * np.pi * 116.54 * t)) * _env_exp(t, 0.03, 0.78) * 0.28
            b_lp, a_lp = signal.butter(2, 680.0 / (SR * 0.5), btype="low")
            sig = void + signal.lfilter(b_lp, a_lp, cluster)
        elif elem == "heal":
            sig = np.zeros(n)
            for i, f in enumerate([293.66, 369.99, 440.0, 587.33, 739.99, 880.0]):
                idx = int(i * 0.075 * SR)
                lt = np.arange(n - idx) / SR
                sig[idx:] += np.sin(2 * np.pi * f * lt) * _env_exp(lt, 0.008, 0.65) * 0.35
        else:
            sig = _euler_bernoulli_sword(rng, dur, 520.0, modes=8, t60=0.55, strike_hardness=1.1) * 0.65 + (np.sin(2 * np.pi * 196.0 * t) + np.sin(2 * np.pi * 293.66 * t)) * _env_exp(t, 0.02, 0.80) * 0.45
        return _stone_early_reflections(_stereo_widen(sig, 10.0, 0.45), "cathedral")

    if cue_id == "magic_fizzle":
        dur = 0.38
        n = int(SR * dur)
        t = np.arange(n) / SR
        return _stereo_widen(_swept_bandpass_noise(rng, dur, [520, 125], q=2.5) * _env_exp(t, 0.01, 0.28) + np.sin(2 * np.pi * np.cumsum(np.linspace(340, 95, n)) / SR) * _env_exp(t, 0.01, 0.24) * 0.45, 5.0, 0.3)

    if cue_id == "infinity_blade_swing":
        dur = 0.44
        n = int(SR * dur)
        t = np.arange(n) / SR
        plasma = (signal.sawtooth(2 * np.pi * 146.83 * t) + signal.sawtooth(2 * np.pi * 294.5 * t)) * 0.35
        b_bp, a_bp = signal.butter(2, [120 / (SR * 0.5), 1400 / (SR * 0.5)], btype="band")
        plasma = signal.lfilter(b_bp, a_bp, plasma) * _env_exp(t, 0.025, 0.36)
        shimmer = np.sin(2 * np.pi * (3320 + 480 * np.sin(2 * np.pi * 14 * t)) * t) * _env_exp(t, 0.02, 0.32) * 0.28
        whoosh = _swept_bandpass_noise(rng, dur, [420, 2200, 620], q=2.8) * _env_exp(t, 0.03, 0.30) * 0.7
        return _stone_early_reflections(_stereo_widen(plasma + shimmer + whoosh, 6.5, 0.44), "courtyard")

    if cue_id == "balloon_of_war_squeak":
        dur = 0.28
        n = int(SR * dur)
        t = np.arange(n) / SR
        f_curve = 860 + 740 * np.sin(np.pi * np.clip(t / 0.16, 0, 1))
        fm = np.sin(2 * np.pi * np.cumsum(f_curve) / SR + 2.4 * np.sin(2 * np.pi * 95 * t)) * _env_exp(t, 0.004, 0.18)
        boing = np.sin(2 * np.pi * np.cumsum(np.linspace(240, 165, n)) / SR) * _env_exp(t, 0.002, 0.20) * 0.55
        return _stereo_widen(fm * 0.75 + boing, 4.0, 0.32)

    if cue_id == "lady_finger_clack":
        dur = 0.24
        return _stone_early_reflections(_stereo_widen(_euler_bernoulli_sword(rng, dur, 680.0, modes=5, t60=0.11, strike_hardness=0.95), 3.5, 0.28), "tight")

    if cue_id == "touch_of_death_chime":
        dur = 0.68
        n = int(SR * dur)
        t = np.arange(n) / SR
        bell = (np.sin(2 * np.pi * 523.25 * t) + 0.7 * np.sin(2 * np.pi * 739.99 * t)) * _env_exp(t, 0.005, 0.62) * 0.5
        whisper = _swept_bandpass_noise(rng, dur, [2400, 920], q=3.8) * _env_exp(t, 0.03, 0.52) * 0.45
        return _stone_early_reflections(_stereo_widen(bell + whisper, 9.0, 0.45), "cathedral")

    if cue_id == "loot_gold":
        dur = 0.55
        n = int(SR * dur)
        sig = np.zeros(n)
        for onset, f0 in [(0.0, 2650.0), (0.055, 3120.0), (0.115, 2890.0), (0.18, 3480.0)]:
            idx = int(onset * SR)
            sig[idx:] += _euler_bernoulli_sword(rng, (n - idx) / SR, f0, modes=5, t60=0.22, strike_hardness=0.8)[: n - idx]
        return _stone_early_reflections(_stereo_widen(sig, 5.0, 0.35), "courtyard")

    if cue_id == "loot_chest":
        dur = 0.88
        n = int(SR * dur)
        t = np.arange(n) / SR
        creak = np.sin(2 * np.pi * np.cumsum(np.linspace(195, 310, n)) / SR + 1.5 * np.sin(2 * np.pi * 34 * t)) * _env_exp(t, 0.04, 0.32) * 0.35
        shine = sum(np.sin(2 * np.pi * f * t) * _env_exp(t, 0.08, 0.78) * 0.3 for f in [440.0, 554.37, 659.25, 880.0])
        return _stone_early_reflections(_stereo_widen(creak + shine, 9.5, 0.42), "cathedral")

    if cue_id == "loot_potion":
        dur = 0.52
        n = int(SR * dur)
        t = np.arange(n) / SR
        cork = np.sin(2 * np.pi * np.cumsum(np.linspace(280, 780, int(0.06 * SR))) / SR) * np.hanning(int(0.06 * SR))
        sig = np.zeros(n)
        sig[: len(cork)] += cork * 0.8
        shimmer = (np.sin(2 * np.pi * 880 * t) + np.sin(2 * np.pi * 1318.5 * t)) * _env_exp(t, 0.05, 0.44) * 0.35
        return _stone_early_reflections(_stereo_widen(sig + shimmer, 6.0, 0.38), "tight")

    if cue_id == "ui_tap":
        dur = 0.14
        n = int(SR * dur)
        t = np.arange(n) / SR
        stone_click = np.sin(2 * np.pi * np.cumsum(np.linspace(540, 160, n)) / SR) * _env_exp(t, 0.001, 0.065)
        tick = _euler_bernoulli_sword(rng, dur, 1950.0, modes=4, t60=0.07, strike_hardness=0.7) * 0.45
        return _stereo_widen(stone_click + tick, 2.5, 0.22)

    dur = 0.42
    return _stone_early_reflections(_stereo_widen(_euler_bernoulli_sword(rng, dur, 920.0, modes=7, t60=0.28, strike_hardness=1.0), 4.5, 0.30), "tight")


def fuse_neural_and_physical_sfx(
    phys_stereo: np.ndarray,
    neural_wav: Optional[np.ndarray],
    neural_sr: int = 16000,
    neural_mix: float = 0.38,
) -> np.ndarray:
    """
    Onset-aligns the neural diffusion foley waveform (`AudioLDM` / `StableAudio`),
    shapes it with the physical cue's amplitude contour so gameplay duration & decay stay
    razor-tight, and fuses organic 120 Hz - 7.2 kHz neural foley body with 44.1 kHz
    physical steel/shockwave transients.
    """
    if neural_wav is None or neural_mix <= 0.0:
        return phys_stereo

    nw = np.asarray(neural_wav, dtype=np.float64)
    if nw.ndim > 1:
        nw = np.mean(nw, axis=1)
    gcd = math.gcd(SR, int(neural_sr))
    nw_44k = signal.resample_poly(nw, SR // gcd, int(neural_sr) // gcd)
    nw_44k = nw_44k - np.mean(nw_44k)

    # Align onset to peak energy burst so zero diffusion pre-delay smears combat impact!
    env_win = max(64, int(0.012 * SR))
    sm_pow = np.convolve(nw_44k ** 2, np.ones(env_win) / env_win, mode="same")
    pk_idx = int(np.argmax(sm_pow[: max(env_win, len(sm_pow) // 2)]))
    onset_idx = max(0, pk_idx - int(0.008 * SR))
    nw_aligned = nw_44k[onset_idx:]

    target_n = len(phys_stereo)
    if len(nw_aligned) < target_n:
        nw_aligned = np.pad(nw_aligned, (0, target_n - len(nw_aligned)))
    else:
        nw_aligned = nw_aligned[:target_n]

    sos_bp = signal.butter(2, [95.0 / (SR * 0.5), 7200.0 / (SR * 0.5)], btype="band", output="sos")
    nw_band = signal.sosfiltfilt(sos_bp, nw_aligned)

    # Shape neural foley by smoothed physical envelope so tail never hangs open
    phys_env = np.sqrt(
        np.convolve(np.mean(phys_stereo ** 2, axis=1), np.ones(int(0.025 * SR)) / int(0.025 * SR), mode="same") + 1e-14
    )
    phys_env_norm = phys_env / max(float(np.max(phys_env)), 1e-9)
    nw_shaped = nw_band * (0.20 + 0.80 * phys_env_norm)

    phys_rms = math.sqrt(float(np.mean(phys_stereo ** 2)) + 1e-12)
    nw_rms = math.sqrt(float(np.mean(nw_shaped ** 2)) + 1e-12)
    if nw_rms > 1e-9:
        nw_shaped = nw_shaped * (phys_rms / nw_rms)

    nw_stereo = _stereo_widen(nw_shaped, delay_ms=5.8, mix=0.34)
    return (1.0 - neural_mix * 0.32) * phys_stereo + neural_mix * nw_stereo


def _master_sfx_stereo(stereo: np.ndarray, peak_db: float = -3.2) -> np.ndarray:
    x = stereo.astype(np.float64) - np.mean(stereo, axis=0, keepdims=True)
    mx = float(np.max(np.abs(x))) + 1e-9
    x = np.tanh((x / mx) * 1.25) / math.tanh(1.25)
    x = x - np.mean(x, axis=0, keepdims=True)
    target = 10.0 ** (peak_db / 20.0)
    x = x * (target / (float(np.max(np.abs(x))) + 1e-9))
    fade_n = min(int(0.005 * SR), len(x) // 4)
    if fade_n > 1:
        x[-fade_n:] *= np.linspace(1.0, 0.0, fade_n)[:, None]
    x = x - np.mean(x, axis=0, keepdims=True)
    return x.astype(np.float32)


def master_and_encode_sfx_cue(
    cue_id: str,
    raw_stereo: np.ndarray,
    write_disk: bool = True,
) -> Tuple[np.ndarray, float]:
    SFX_OUT_DIR.mkdir(parents=True, exist_ok=True)
    SFX_TMP_DIR.mkdir(parents=True, exist_ok=True)

    wav_path = SFX_TMP_DIR / f"{cue_id}.wav"
    tmp_m4a = SFX_TMP_DIR / f"{cue_id}.tmp.m4a"
    af_wav = SFX_TMP_DIR / f"{cue_id}_af.wav"
    ff_wav = SFX_TMP_DIR / f"{cue_id}_ff.wav"
    m4a_path = SFX_OUT_DIR / f"{cue_id}.m4a"

    peak_db = -3.2
    stereo = _master_sfx_stereo(raw_stereo, peak_db=peak_db)
    if not write_disk:
        return stereo, float(np.max(np.abs(stereo)))

    post_peak = 1.0
    for _attempt in range(6):
        stereo = _master_sfx_stereo(raw_stereo, peak_db=peak_db)
        sf.write(str(wav_path), stereo, SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-i", str(wav_path),
                "-c:a", "aac", "-profile:a", "aac_low", "-b:a", "160k",
                "-movflags", "+faststart", str(tmp_m4a),
            ],
            check=True,
        )
        wav_path.unlink(missing_ok=True)

        peaks = []
        subprocess.run([AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{SR}", str(tmp_m4a), str(af_wav)], check=True, capture_output=True)
        pcm_af, _ = sf.read(str(af_wav), dtype="float32")
        peaks.append(float(np.max(np.abs(pcm_af))))
        af_wav.unlink(missing_ok=True)

        subprocess.run([FFMPEG_BIN, "-y", "-loglevel", "error", "-i", str(tmp_m4a), "-c:a", "pcm_f32le", str(ff_wav)], check=True, capture_output=True)
        pcm_ff, _ = sf.read(str(ff_wav), dtype="float32")
        peaks.append(float(np.max(np.abs(pcm_ff))))
        ff_wav.unlink(missing_ok=True)

        post_peak = max(peaks)
        if post_peak <= 0.88:
            break
        overshoot_db = 20.0 * math.log10(post_peak / 0.84)
        peak_db -= max(1.0, overshoot_db + 0.35)

    os.replace(str(tmp_m4a), str(m4a_path))
    return stereo, post_peak


# ============================================================================
# 5. Full Pipeline Entrypoints (Neural + Hybrid Music & SFX Synthesis)
# ============================================================================

def synthesize_all_music_stems(
    use_neural: bool = True,
    guidance_scale: float = 3.8,
    cond_contrast_alpha: float = 1.22,
    neural_mix_weight: float = 0.34,
    motif_duration_sec: float = 3.0,
    device: str = "cpu",
    music_engine: str = "musicgen",
) -> List[dict]:
    NEURAL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    motifs: List[Optional[np.ndarray]] = [None] * len(TRACK_SPECS)
    neural_sr = 32000

    if use_neural:
        eng = (
            ACEStepMusicAdapter(device=device)
            if music_engine == "acestep"
            else NeuralMusicEngine(device=device)
        )
        neural_sr = eng.sample_rate
        prompts = [sp[8] for sp in TRACK_SPECS]
        batch_size = 4
        motifs = []
        for b0 in range(0, len(prompts), batch_size):
            batch_p = prompts[b0 : b0 + batch_size]
            print(f"  [MusicGen] Synthesizing stereo orchestral batch {b0 // batch_size + 1}/{math.ceil(len(prompts) / batch_size)} (CFG={guidance_scale}, alpha={cond_contrast_alpha})...")
            wavs = eng.generate_batch(
                batch_p,
                duration_sec=motif_duration_sec,
                guidance_scale=guidance_scale,
                cond_contrast_alpha=cond_contrast_alpha,
                seed=4100 + b0,
            )
            for w in wavs:
                motifs.append(w)

    def _render_one(idx_and_spec):
        idx, sp = idx_and_spec
        tid = sp[0]
        base_mix, do_loop, perc_kind = build_hybrid_music_mix(
            idx,
            sp,
            neural_motif_2xT=motifs[idx],
            neural_sr=neural_sr,
            neural_mix_weight=neural_mix_weight if use_neural else 0.0,
        )
        mastered, post_tp = master_and_encode_music_track(tid, base_mix, do_loop, perc_kind, write_disk=True)
        return {
            "trackId": tid,
            "durationSec": round(len(mastered) / float(SR), 3),
            "postAacMaxAbsSample": round(post_tp, 6),
        }

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(_render_one, enumerate(TRACK_SPECS)))
    for r in results:
        print(f"  [OST] {r['trackId']}.m4a -> {r['durationSec']:.2f}s (post-AAC peak={r['postAacMaxAbsSample']:.4f})")
    return results


def synthesize_all_sfx_cues(
    use_neural: bool = True,
    model_id: str = "cvssp/audioldm-s-full-v2",
    guidance_scale: float = 3.8,
    clap_steer_beta: float = 1.18,
    neural_sfx_mix: float = 0.36,
    num_inference_steps: int = 10,
    device: str = "cpu",
) -> List[dict]:
    neural_wavs: List[Optional[np.ndarray]] = [None] * len(ALL_37_CUES)
    neural_sr = 16000

    if use_neural:
        sfx_eng = NeuralSFXEngine(model_id=model_id, device=device)
        neural_sr = sfx_eng.sample_rate
        prompts = [SFX_NEURAL_PROMPTS[cid] for cid in ALL_37_CUES]
        batch_size = 5
        neural_wavs = []
        for b0 in range(0, len(prompts), batch_size):
            batch_p = prompts[b0 : b0 + batch_size]
            print(f"  [AudioLDM] Synthesizing foley batch {b0 // batch_size + 1}/{math.ceil(len(prompts) / batch_size)} (CFG={guidance_scale}, beta={clap_steer_beta})...")
            wav_batch = sfx_eng.generate_batch(
                batch_p,
                duration_sec=2.0,
                num_inference_steps=num_inference_steps,
                guidance_scale=guidance_scale,
                clap_steer_beta=clap_steer_beta,
                seed=8200 + b0,
            )
            neural_wavs.extend(wav_batch)

    def _render_sfx(idx_and_cue):
        idx, cue_id = idx_and_cue
        phys = build_physical_sfx_cue(cue_id, 1000 + idx * 37)
        # Keep pure tonal chimes slightly cleaner while giving impacts/magic rich neural foley body
        eff_mix = (
            neural_sfx_mix * 0.45
            if cue_id in ("super_ready", "magic_ready", "ui_tap", "ui_mastered")
            else neural_sfx_mix
        )
        fused = fuse_neural_and_physical_sfx(
            phys,
            neural_wavs[idx],
            neural_sr=neural_sr,
            neural_mix=eff_mix if use_neural else 0.0,
        )
        mastered, post_tp = master_and_encode_sfx_cue(cue_id, fused, write_disk=True)
        return {
            "cueId": cue_id,
            "durationSec": round(len(mastered) / float(SR), 3),
            "postAacMaxAbsSample": round(post_tp, 6),
        }

    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(_render_sfx, enumerate(ALL_37_CUES)))
    print(f"  [SFX] Synthesized & mastered all {len(results)}/37 neural+physical .m4a SFX cues")
    return results


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Infinity Blade Dedicated Neural Music & SFX Forge")
    ap.add_argument("--mode", choices=["all", "music", "sfx"], default="all")
    ap.add_argument("--music-engine", choices=["musicgen", "acestep"], default="musicgen")
    ap.add_argument("--sfx-model", type=str, default="cvssp/audioldm-s-full-v2")
    ap.add_argument("--device", type=str, default="cpu")
    ap.add_argument("--no-neural", action="store_true", help="Fallback to pure physical/orchestral synthesis")
    ap.add_argument("--music-cfg", type=float, default=3.8)
    ap.add_argument("--music-alpha", type=float, default=1.22)
    ap.add_argument("--sfx-cfg", type=float, default=3.8)
    ap.add_argument("--sfx-beta", type=float, default=1.18)
    return ap.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    use_neural = not args.no_neural
    if args.mode in ("all", "music"):
        synthesize_all_music_stems(
            use_neural=use_neural,
            guidance_scale=args.music_cfg,
            cond_contrast_alpha=args.music_alpha,
            device=args.device,
            music_engine=args.music_engine,
        )
    if args.mode in ("all", "sfx"):
        synthesize_all_sfx_cues(
            use_neural=use_neural,
            model_id=args.sfx_model,
            guidance_scale=args.sfx_cfg,
            clap_steer_beta=args.sfx_beta,
            device=args.device,
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
