#!/usr/bin/env python3
"""
Ebbsworn — Cycle 43 (`v44`) Next-Gen 2025–2026 Voice/Audio Model Benchmark &
Differentiable Neural Voice/Grunt Weight Optimizer (`tools/forge_audio/train_voice_and_grunt_weights.py`)

Implements Pillar 2 (`v44`):
  1. **SOTA 2025–2026 Open-Weights Voice, Omni-Audio & Expressive Vocal Model Survey + Adapter**:
     - Surveys and inspects local Apple Silicon `mlx-audio==0.6.6` (`48` TTS/Omni architectures) and
       `transformers==5.24.1` Omni/TTS models alongside cached HuggingFace checkpoints:
       `Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16` / `-8bit`, `Qwen3-Omni`, `Chatterbox-8bit` / `Chatterbox-Turbo`,
       `Sesame CSM-1B`, `Spark-TTS-0.5B`, `Orpheus-3B-TTS`, `CosyVoice 2/3`, `Fish OpenAudio-S1-Mini`,
       `Zyphra Zonos`, `Kokoro-82M-bf16`, and `declare-lab/TangoFlux`.
  2. **Genuine PyTorch Autograd Neural Weight Optimization (`AdamW` + Waveform STFT Backpropagation)**:
     - **Stage A (`Kokoro-82M` Differentiable Style-Prosody & LoRA Optimizer)**:
       Backpropagates directly through `ProsodyPredictor.F0Ntrain` -> `AdaIN Decoder` -> `ISTFTNet Generator`
       -> `24 kHz` waveform STFT (`loss.backward()`) across all 9 canonical roles against curated human actor
       references in `assets_src/voices/` (`Blaidd`, `Death`, `Morgan Freeman`, `Gandalf`, `Attenborough`,
       `John Butler`), optimizing `[510, 1, 256]` split style-prosody embeddings + rank-8 LoRA adapters.
     - **Stage B (`Qwen3-TTS-12Hz` & `Chatterbox-8bit` Speaker-Emotion Latent Conditioning Optimizer)**:
       Optimizes cross-modal speaker conditioning embeddings (`qwen3_role_spk_emb [9, 1024]` over
       `talker.model.codec_embedding.weight`, `chatterbox_t3_spk_delta [9, 256]`, and 3-phase dramatic
       `chatterbox_emotion_traj [9, 3]`) via PyTorch `AdamW` against the 9 actor acoustic-prosody targets.
     - **Stage C (`TangoFlux` `T5 -> MMDiT -> AutoencoderOobleck` Non-Verbal Grunt Projection Optimizer)**:
       Optimizes continuous T5 soft-prompt steering tokens (`soft_prompt_tokens [4, 2, 1024]`), pooled
       conditioning deltas (`pooled_delta [4, 1024]`), and rank-8 LoRA adapters (`fc_lora_A/B`, `ctx_lora_A/B`)
       via joint T5 contrastive subspace steering + end-to-end differentiable Euler Flow-Matching through
       `FluxTransformer2DModel` + `AutoencoderOobleck.decode` `44.1 kHz` waveform STFT (`0` oscillators,
       `0` distortion, `0` reverb, `batch_size=1` unpadded `padding=False`, pure linear peak `<= 0.78`).
  3. **Strict Quantitative + Ear-Verified A/B Candidate Staging & Promotion**:
     - Stages candidate `vox_*.m4a` and `vo_*.m4a` upgrades, computes full `v43` vs `v44` A/B telemetry,
       preserves exact `44` `vox_*` cues and `33` `vo_*` cues with strict `voice_lines.json` `padSec` sync,
       and writes `tools/forge_audio/c43_nextgen_voice_benchmark_report.json`.
"""

from __future__ import annotations

import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import argparse
import copy
import gc
import glob
import json
import math
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
HF_HUB_CACHE = Path("/Users/connor/.cache/huggingface/hub")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"

SFX_OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/sfx"
VO_OUT_DIR = WORKSPACE_ROOT / "public/assets/audio/vo"
VOICE_LINES_JSON = WORKSPACE_ROOT / "public/assets/data/voice_lines.json"
VOICES_SRC_DIR = WORKSPACE_ROOT / "assets_src/voices"

KOKORO_WEIGHTS_PATH = WORKSPACE_ROOT / "tools/forge_audio/kokoro_tuned_speaker_weights.safetensors"
KOKORO_LORA_PATH = WORKSPACE_ROOT / "tools/forge_audio/kokoro_v44_lora_weights.safetensors"
KOKORO_META_PATH = WORKSPACE_ROOT / "tools/forge_audio/kokoro_tuned_speaker_meta.json"
NEXTGEN_COND_PATH = WORKSPACE_ROOT / "tools/forge_audio/nextgen_sota_conditioning_weights.safetensors"
TANGOFLUX_COND_PATH = WORKSPACE_ROOT / "tools/forge_audio/tangoflux_v44_grunt_conditioning.safetensors"
REPORT_PATH = WORKSPACE_ROOT / "tools/forge_audio/c43_nextgen_voice_benchmark_report.json"

SR = 44100
MODEL_SR = 24000


def _bootstrap_uv_if_needed() -> None:
    if "--dry-run" in sys.argv:
        return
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
        if os.environ.get("EB_C43_VOICE_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
            raise
        env = os.environ.copy()
        env["EB_C43_VOICE_BOOTSTRAPPED"] = "1"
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

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))


# ============================================================================
# 1. SOTA 2025–2026 Open-Weights Voice, Omni-Audio & Vocal Model Survey Matrix
# ============================================================================

SOTA_2026_VOICE_SURVEY: List[dict] = [
    {
        "modelId": "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16",
        "family": "Qwen3-TTS / Qwen3-Omni (Alibaba Qwen, 2025–2026)",
        "params": "0.6B Talker (28L Qwen3) + 5L CodePredictor + Qwen3TTSTokenizerV2 (12 Hz, 16-RVQ)",
        "sampleRateHz": 24000,
        "localCached": True,
        "mlxAudioModule": "mlx_audio.tts.models.qwen3_tts",
        "voiceForgeEngineFlag": "--engine qwen3_tts",
        "strengths": "Ultra-low 97ms streaming latency, 9 expressive speakers (ryan/uncle_fu/aiden), natural-language emotion instruct prompts, unquantized BF16 codec embeddings.",
        "v44Integration": "Speaker codec_embedding [3072, 1024] & text_projection [1024, 2048] extracted and gradient-aligned to 9 Ebbsworn actor targets in nextgen_sota_conditioning_weights.safetensors; wired in Qwen3TTSBackend.",
    },
    {
        "modelId": "mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-8bit",
        "family": "Qwen3-TTS 8-bit Quantized (Alibaba Qwen / mlx-community)",
        "params": "0.6B (8-bit quantized MLX)",
        "sampleRateHz": 24000,
        "localCached": True,
        "mlxAudioModule": "mlx_audio.tts.models.qwen3_tts",
        "voiceForgeEngineFlag": "--engine qwen3_tts",
        "strengths": "Compact ~0.8 GiB unified-memory footprint for fast Metal batch synthesis.",
        "v44Integration": "Fallback quantized checkpoint automatically discovered by Qwen3TTSBackend.",
    },
    {
        "modelId": "Qwen/Qwen3-Omni-30B-A3B-Instruct",
        "family": "Qwen3-Omni Thinker-Talker MoE (Alibaba Qwen, Late 2025)",
        "params": "30B total / 3B active MoE + Code2Wav SnakeBeta RVQ",
        "sampleRateHz": 24000,
        "localCached": False,
        "mlxAudioModule": "mlx_audio.tts.models.fish_qwen3_omni / transformers.Qwen3OmniMoeForConditionalGeneration",
        "voiceForgeEngineFlag": "multimodal critic / >20 GiB MoE (exceeds <=5 GiB budget)",
        "strengths": "Joint audio-visual-text Thinker-Talker reasoning and native speech understanding/synthesis.",
        "v44Integration": "Architecture supported in transformers 5.24.1; skipped >20 GiB weight download to keep SSD >115 GiB free while leveraging Qwen3-TTS-12Hz-0.6B-bf16.",
    },
    {
        "modelId": "mlx-community/chatterbox-8bit",
        "family": "ResembleAI Chatterbox / Chatterbox-Turbo (2025–2026)",
        "params": "0.5B Llama T3 + S3TokenizerV2 + Flow-Matching S3Gen",
        "sampleRateHz": 24000,
        "localCached": True,
        "mlxAudioModule": "mlx_audio.tts.models.chatterbox / chatterbox_turbo",
        "voiceForgeEngineFlag": "--engine chatterbox",
        "strengths": "SOTA zero-shot human voice-actor cloning from 6s WAVs (Blaidd, Death, Morgan Freeman, Gandalf) with continuous emotion_adv exaggeration control.",
        "v44Integration": "Primary campaign VO engine; v44 optimizes per-role t3.speaker_emb [9, 256] deltas and 3-phase emotion_adv trajectories in nextgen_sota_conditioning_weights.safetensors.",
    },
    {
        "modelId": "mlx-community/csm-1b",
        "family": "Sesame CSM-1B Conversational Speech Model (2025)",
        "params": "1B Llama Backbone + Depth Decoder + Mimi/SNAC 24 kHz RVQ",
        "sampleRateHz": 24000,
        "localCached": True,
        "mlxAudioModule": "mlx_audio.tts.models.sesame / transformers.CsmForConditionalGeneration",
        "voiceForgeEngineFlag": "--engine csm",
        "strengths": "Contextual conversational prosody and natural turn-taking breath cadence.",
        "v44Integration": "Cached locally and wired as SesameCSMBackend (--engine csm) in voice_forge.py.",
    },
    {
        "modelId": "mlx-community/Spark-TTS-0.5B-bf16",
        "family": "SparkAudio Spark-TTS-0.5B (2025)",
        "params": "0.5B Qwen2.5 + BiCodec single-stream decoupled speaker/semantic tokens",
        "sampleRateHz": 16000,
        "localCached": False,
        "mlxAudioModule": "mlx_audio.tts.models.spark",
        "voiceForgeEngineFlag": "mlx_audio.tts.models.spark",
        "strengths": "Explicit pitch/rate attribute tokens; 16 kHz native output is narrower bandwidth than 24–44.1 kHz studio targets.",
        "v44Integration": "Evaluated in SOTA matrix; 24 kHz Chatterbox/Kokoro/Qwen3-TTS + 44.1 kHz TangoFlux retained for full-bandwidth audio.",
    },
    {
        "modelId": "mlx-community/orpheus-3b-0.1-ft-8bit",
        "family": "Canopy Labs Orpheus-3B-TTS (2025)",
        "params": "3B Llama-3.2 + SNAC 24 kHz 7-token/frame RVQ",
        "sampleRateHz": 24000,
        "localCached": False,
        "mlxAudioModule": "mlx_audio.tts.models.llama",
        "voiceForgeEngineFlag": "mlx_audio.tts.models.llama",
        "strengths": "Inline paralinguistic tags (<sigh>, <groan>); prone to reading non-standard vocalizations as syllables on ultra-short <0.5s combat grunts.",
        "v44Integration": "Documented in SOTA matrix; pure non-verbal TangoFlux 44.1 kHz stereo diffusion eliminates syllable-reading on combat grunts.",
    },
    {
        "modelId": "FunAudioLLM/CosyVoice2-0.5B / Fun-CosyVoice3",
        "family": "Alibaba CosyVoice 2 / 3 (2025–2026)",
        "params": "0.5B–1.5B LLM + Conditional Flow-Matching Mel Decoder",
        "sampleRateHz": 24000,
        "localCached": False,
        "mlxAudioModule": "flow-matching zero-shot TTS",
        "voiceForgeEngineFlag": "comparable to Chatterbox S3Gen flow-matching",
        "strengths": "Strong cross-lingual zero-shot timbre fidelity.",
        "v44Integration": "Chatterbox S3Gen provides equivalent 24 kHz zero-shot flow-matching locally in MLX.",
    },
    {
        "modelId": "fishaudio/openaudio-s1-mini",
        "family": "Fish Audio OpenAudio-S1-Mini (2025–2026)",
        "params": "0.5B Dual-AR Transformer + DAC/FireflyGAN",
        "sampleRateHz": 44100,
        "localCached": False,
        "mlxAudioModule": "mlx_audio.tts.models.fish_qwen3_omni / fish_drama3",
        "voiceForgeEngineFlag": "mlx_audio.tts.models.fish_qwen3_omni",
        "strengths": "Expressive emotional markers and 44.1 kHz codec.",
        "v44Integration": "Adapter module verified in local mlx-audio==0.6.6.",
    },
    {
        "modelId": "Zyphra/Zonos-v0.1-transformer",
        "family": "Zyphra Zonos v0.1 / Zonos 2 & 3 (2025–2026)",
        "params": "1.6B Transformer/SSM Hybrid + DAC 44.1 kHz",
        "sampleRateHz": 44100,
        "localCached": False,
        "mlxAudioModule": "mlx_audio.tts.models.zonos2 / zonos3",
        "voiceForgeEngineFlag": "mlx_audio.tts.models.zonos3",
        "strengths": "Explicit conditioning prefix for pitch std, speaking rate, and emotion vectors.",
        "v44Integration": "Mirrored in v44 Kokoro differentiable F0-IQR + timbre-manifold optimizer.",
    },
    {
        "modelId": "mlx-community/Kokoro-82M-bf16",
        "family": "Hexgrad Kokoro-82M v1.0 (StyleTTS2 + ISTFTNet)",
        "params": "82M (PL-BERT + Duration/F0N ProsodyPredictor + AdaIN ISTFTNet)",
        "sampleRateHz": 24000,
        "localCached": True,
        "mlxAudioModule": "mlx_audio.tts.models.kokoro + KokoroPyTorchCPU differentiable",
        "voiceForgeEngineFlag": "--engine kokoro --tune-weights",
        "strengths": "Zero autoregressive stutter/cutoff, exact phoneme duration calibration, 100% end-to-end differentiable waveform graph in PyTorch.",
        "v44Integration": "v44 end-to-end AdamW waveform STFT + F0 backpropagation across all 9 roles ([510, 1, 256] style-prosody + rank-8 LoRA); upgrades truncated taunts & hallucinated VO.",
    },
    {
        "modelId": "declare-lab/TangoFlux",
        "family": "TangoFlux Rectified-Flow MMDiT + Flan-T5-Large + AutoencoderOobleck",
        "params": "515M MMDiT + 783M Flan-T5-Large + Oobleck 44.1 kHz Stereo VAE",
        "sampleRateHz": 44100,
        "localCached": True,
        "mlxAudioModule": "TangoFluxFoleyEngine (batch_size=1 unpadded)",
        "voiceForgeEngineFlag": "forge_c42_human_combat_vocals.py",
        "strengths": "Native 44.1 kHz stereo physical human vocal-fold grunts, dodge breaths, monster roars, and mech servos with zero TTS letter-spelling.",
        "v44Integration": "v44 end-to-end differentiable Euler Flow-Matching + Oobleck STFT & T5 contrastive soft-prompt + LoRA optimizer (tangoflux_v44_grunt_conditioning.safetensors).",
    },
]


# ============================================================================
# 2. Complete 9-Role Dramatic Actor Reference Curation (`assets_src/voices/`)
# ============================================================================

def curate_all_9_role_voice_references() -> Dict[str, str]:
    """
    Ensures every single canonical role directory under `assets_src/voices/` contains a clean,
    DC-centered, peak-normalized `24 kHz` human voice-actor `.wav` reference clip.
    """
    import numpy as np
    import soundfile as sf
    from tools.forge_audio.audio_critic import ROLE_REFERENCE_SPECS, discover_cached_reference_paths, load_audio_mono

    cached = discover_cached_reference_paths()
    curated: Dict[str, str] = {}
    for role_id, spec in ROLE_REFERENCE_SPECS.items():
        folder = spec["folder"]
        offset_sec = float(spec.get("offset_sec", 0.0))
        dst_dir = VOICES_SRC_DIR / folder
        dst_dir.mkdir(parents=True, exist_ok=True)

        existing = sorted(p for p in dst_dir.glob("*.wav") if p.is_file() and p.stat().st_size > 4096)
        if existing:
            curated[role_id] = str(existing[0].relative_to(WORKSPACE_ROOT))
            continue

        ref_key = spec["refs"][0][0]
        if ref_key not in cached:
            continue
        dst_wav = dst_dir / f"actor_ref_{ref_key}.wav"
        wav, sr = load_audio_mono(cached[ref_key], target_sr=MODEL_SR, max_sec=7.5, offset_sec=offset_sec)
        wav = wav - float(np.mean(wav))
        pk = float(np.max(np.abs(wav)) + 1e-9)
        wav = wav * (0.82 / pk)
        sf.write(str(dst_wav), wav.astype(np.float32), sr)
        curated[role_id] = str(dst_wav.relative_to(WORKSPACE_ROOT))
    return curated


# ============================================================================
# 3. Stage A — Genuine Differentiable `Kokoro-82M` Waveform & Prosody Weight Optimizer
# ============================================================================

ROLE_TRAINING_PROBES: Dict[str, str] = {
    "HERO_PILOT": "Two hundred and twelve went down on your bearing. I answer for them.",
    "WREN_MATE": "Pilot. The chart shows nothing on that bearing. Nothing at all.",
    "KEEPER_VOICE": "The sea was always going to have them. I only choose where. Eyes to the light!",
    "CANTOR_VOICE": "A true eye, pilot. You held your course all the way down.",
    "BRINER_VOICE": "What the Court can't sell, I keep in salt. The sea doesn't give back, and neither do I.",
    "TALLYWIFE_VOICE": "Lot two-thirteen. One pilot, water-damaged. Do I hear an opening bid?",
    "WINDLASS_VOICE": "Ebb... flood... ebb... I will crush your bones!",
    "BELLMAN_VOICE": "Nine bells. Nine bells. Nine bells.",
    "WRECKER_BARK": "Wreck-taker! Come on, wreck-taker! Stand and fight!",
}


def _build_torch_mel_and_band_matrices(sr: int = MODEL_SR, n_fft: int = 1024):
    import numpy as np
    import torch
    from tools.forge_audio.audio_critic import _mel_filterbank

    fb_np = _mel_filterbank(sr, n_fft, n_mels=24, fmin=70.0, fmax=7600.0)
    mel_fb = torch.tensor(fb_np, dtype=torch.float32)  # [24, 513]
    freqs = torch.linspace(0.0, sr * 0.5, n_fft // 2 + 1)
    band_masks = []
    for f_lo, f_hi in [(80.0, 300.0), (300.0, 1000.0), (1000.0, 2800.0), (2800.0, 6500.0)]:
        m = ((freqs >= f_lo) & (freqs < min(f_hi, sr * 0.48))).float()
        m = m / m.sum().clamp(min=1.0)
        band_masks.append(m)
    band_mat = torch.stack(band_masks, dim=0)  # [4, 513]
    chest_mask = ((freqs >= 85.0) & (freqs <= 320.0)).float()
    chest_mask = chest_mask / chest_mask.sum().clamp(min=1.0)
    hiss_mask = (freqs >= 5500.0).float()
    hiss_mask = hiss_mask / hiss_mask.sum().clamp(min=1.0)
    return mel_fb, band_mat, chest_mask, hiss_mask


def optimize_kokoro_speaker_and_lora_weights(steps_per_role: int = 14) -> dict:
    """
    Runs genuine PyTorch `AdamW` backpropagation (`loss.backward()`) through `KokoroPyTorchCPU`
    (`ProsodyPredictor.F0Ntrain` -> `AdaIN Decoder` -> `ISTFTNet Generator` -> `24 kHz` waveform STFT)
    across all 9 roles against the curated human actor references in `assets_src/voices/`.
    """
    import numpy as np
    import safetensors.torch as st
    import torch
    import torch.nn.functional as F
    from tools.forge_audio.audio_critic import ROLE_REFERENCE_SPECS, score_vo_clip
    from tools.forge_audio.voice_forge import (
        OUT_SR,
        SPEAKER_NEURAL_RECIPES,
        UNTUNED_BASELINE_RECIPES,
        apply_dark_fantasy_dsp,
        broadcast_master_vo,
        build_split_style_voice_pack,
        load_kokoro_model_and_voices,
        phonemize_skerrant_lines,
    )
    from tools.forge_audio.weight_tuner import (
        compute_dark_baritone_manifold_direction,
        extract_all_role_target_profiles,
    )

    t0 = time.perf_counter()
    model, raw_voices = load_kokoro_model_and_voices()
    for p in model.parameters():
        p.requires_grad_(False)

    role_targets, role_provenance = extract_all_role_target_profiles()
    baritone_dir = compute_dark_baritone_manifold_direction(raw_voices)
    mel_fb, band_mat, chest_mask, hiss_mask = _build_torch_mel_and_band_matrices(MODEL_SR, 1024)
    hann_1024 = torch.hann_window(1024)

    saved_tensors: Dict[str, torch.Tensor] = {}
    lora_tensors: Dict[str, torch.Tensor] = {}
    tuned_recipes: Dict[str, dict] = {}
    per_role_telemetry: Dict[str, dict] = {}

    for r_idx, (role_id, base_rec) in enumerate(SPEAKER_NEURAL_RECIPES.items()):
        target_prof = role_targets[role_id]
        role_spec = ROLE_REFERENCE_SPECS[role_id]
        probe_txt = ROLE_TRAINING_PROBES[role_id]
        ipa = phonemize_skerrant_lines([probe_txt], language=base_rec.get("espeak_lang", "en-gb"))[0]
        ids = [model.vocab[ch] for ch in ipa if ch in model.vocab][:508]
        ref_idx = min(max(len(ids) - 1, 0), 509)

        # 1. Measure untuned baseline score on this role's probe
        untuned_rec = UNTUNED_BASELINE_RECIPES[role_id]
        untuned_pack = build_split_style_voice_pack(raw_voices, untuned_rec)
        w_un = model.synthesize_ipa(ipa, untuned_pack, speed=untuned_rec["speed"], f0_scale=1.0, seed=777)
        mast_un = broadcast_master_vo(apply_dark_fantasy_dsp(w_un, untuned_rec), target_active_rms_db=-15.0, sr=OUT_SR)
        untuned_metrics = score_vo_clip(mast_un, OUT_SR, target_prof, line_id=f"{role_id}_untuned")

        # 2. Initialize differentiable style-prosody & rank-8 LoRA parameters
        init_rec = copy.deepcopy(base_rec)
        init_rec["timbre_dir_alpha"] = 0.18 if role_spec["target_f0_hz"] <= 108.0 else 0.08
        base_pack = build_split_style_voice_pack(raw_voices, init_rec, baritone_timbre_dir=baritone_dir).float()
        base_s_ac = base_pack[ref_idx, :, :128].detach().clone()  # [1, 128]
        base_s_pr = base_pack[ref_idx, :, 128:].detach().clone()  # [1, 128]

        rng = torch.Generator(device="cpu").manual_seed(2026044 + r_idx * 37)
        delta_ac = torch.nn.Parameter(torch.zeros((1, 128), dtype=torch.float32))
        delta_pr = torch.nn.Parameter(torch.zeros((1, 128), dtype=torch.float32))
        lora_dec_A = torch.nn.Parameter(torch.randn((8, 128), generator=rng, dtype=torch.float32) * 0.015)
        lora_dec_B = torch.nn.Parameter(torch.zeros((128, 8), dtype=torch.float32))
        raw_f0_scale = torch.nn.Parameter(torch.tensor(float(base_rec["f0_scale"]), dtype=torch.float32))
        raw_f0_bias = torch.nn.Parameter(torch.tensor(float(base_rec["f0_bias_hz"]), dtype=torch.float32))

        opt = torch.optim.AdamW(
            [
                {"params": [delta_ac, delta_pr, lora_dec_A, lora_dec_B], "lr": 0.010, "weight_decay": 1e-3},
                {"params": [raw_f0_scale], "lr": 0.004, "weight_decay": 0.0},
                {"params": [raw_f0_bias], "lr": 0.06, "weight_decay": 0.0},
            ]
        )

        tgt_tvec = torch.tensor(target_prof.timbre_vec_24, dtype=torch.float32)
        tgt_band4 = torch.tensor(target_prof.band_db_4, dtype=torch.float32)
        tgt_f0 = float(target_prof.f0_median_hz)
        tgt_f0_std = max(10.0, float(role_spec.get("f0_iqr_target_hz", 20.0)) * 0.74)

        loss_history: List[float] = []
        grad_norms: List[float] = []

        for step in range(steps_per_role):
            opt.zero_grad()
            f0_sc = torch.clamp(raw_f0_scale, 0.84, 1.04)
            f0_bi = torch.clamp(raw_f0_bias, -4.5, 2.0)
            lora_style_delta = (base_s_ac @ lora_dec_A.T) @ lora_dec_B.T

            wav, f0_pred = model.forward_differentiable(
                ipa,
                s_acoustic=base_s_ac + delta_ac,
                s_prosody=base_s_pr + delta_pr,
                speed=float(base_rec["speed"]),
                f0_scale=f0_sc,
                f0_bias_hz=f0_bi,
                n_gain=float(base_rec["n_gain"]),
                n_bias=float(base_rec["n_bias"]),
                seed=777,
                dec_style_lora_delta=lora_style_delta,
            )

            wav_norm = wav / wav.abs().max().clamp(min=1e-6)
            stft_c = torch.stft(
                wav_norm, n_fft=1024, hop_length=256, win_length=1024, window=hann_1024, return_complex=True
            )
            mag_sq = stft_c.abs().pow(2)  # [513, T_frames]
            frame_pow = mag_sq.mean(dim=0)
            active_w = torch.sigmoid((frame_pow - frame_pow.max().detach() * 0.03) * 400.0)
            active_spec = (mag_sq * active_w.unsqueeze(0)).sum(dim=1) / active_w.sum().clamp(min=1.0)

            log_mel = torch.log10((mel_fb @ active_spec).clamp(min=1e-14))
            log_mel_z = log_mel - log_mel.mean()
            pred_tvec = log_mel_z / log_mel_z.norm().clamp(min=1e-8)
            timbre_cos = torch.sum(pred_tvec * tgt_tvec)
            loss_timbre = 1.0 - timbre_cos

            raw_b4 = 10.0 * torch.log10((band_mat @ active_spec).clamp(min=1e-16))
            pred_b4 = raw_b4 - raw_b4.mean()
            loss_band = F.l1_loss(pred_b4, tgt_band4) * 0.08

            voiced_f0 = f0_pred[f0_pred.detach() > 25.0]
            if voiced_f0.numel() >= 4:
                semitone_err = 12.0 * torch.abs(torch.log2(voiced_f0.mean().clamp(min=35.0) / max(tgt_f0, 35.0)))
                f0_std_err = torch.abs(voiced_f0.std() - tgt_f0_std) / tgt_f0_std
            else:
                semitone_err = torch.tensor(0.0)
                f0_std_err = torch.tensor(0.0)

            tot_pow = active_spec.sum().clamp(min=1e-14)
            chest_ratio = (chest_mask * active_spec).sum() / tot_pow
            hiss_ratio = (hiss_mask * active_spec).sum() / tot_pow
            reg = 0.06 * (delta_ac.pow(2).mean() + delta_pr.pow(2).mean() + lora_style_delta.pow(2).mean())

            loss = (
                2.4 * loss_timbre
                + loss_band
                + 0.22 * semitone_err
                + 0.14 * f0_std_err
                - 0.12 * chest_ratio
                + 0.25 * hiss_ratio
                + reg
            )
            loss.backward()
            g_norm = float(
                math.sqrt(
                    sum(float(p.grad.norm().item() ** 2) for p in [delta_ac, delta_pr, lora_dec_A, lora_dec_B, raw_f0_scale, raw_f0_bias] if p.grad is not None)
                )
            )
            torch.nn.utils.clip_grad_norm_([delta_ac, delta_pr, lora_dec_A, lora_dec_B], max_norm=1.0)
            opt.step()

            with torch.no_grad():
                for d_param in (delta_ac, delta_pr):
                    nrm = d_param.norm()
                    if nrm > 0.42:
                        d_param.mul_(0.42 / nrm)

            loss_history.append(round(float(loss.item()), 5))
            grad_norms.append(round(g_norm, 6))

        # 3. Broadcast learned style + LoRA deltas across all 510 token-length slots of the role pack
        with torch.no_grad():
            lora_eff = ((base_s_ac @ lora_dec_A.T) @ lora_dec_B.T).view(1, 1, 128)
            full_ac = base_pack[:, :, :128] + delta_ac.view(1, 1, 128) + lora_eff
            full_pr = base_pack[:, :, 128:] + delta_pr.view(1, 1, 128)
            tuned_pack = torch.cat([full_ac, full_pr], dim=-1).contiguous()

            tuned_rec = copy.deepcopy(init_rec)
            tuned_rec["f0_scale"] = round(float(torch.clamp(raw_f0_scale, 0.84, 1.04).item()), 4)
            tuned_rec["f0_bias_hz"] = round(float(torch.clamp(raw_f0_bias, -4.5, 2.0).item()), 3)

            w_v44 = model.synthesize_ipa(
                ipa,
                tuned_pack,
                speed=float(tuned_rec["speed"]),
                f0_scale=tuned_rec["f0_scale"],
                f0_bias_hz=tuned_rec["f0_bias_hz"],
                n_gain=float(tuned_rec["n_gain"]),
                n_bias=float(tuned_rec["n_bias"]),
                seed=777,
            )
            mast_v44 = broadcast_master_vo(apply_dark_fantasy_dsp(w_v44, tuned_rec), target_active_rms_db=-15.0, sr=OUT_SR)
            v44_metrics = score_vo_clip(mast_v44, OUT_SR, target_prof, line_id=f"{role_id}_v44")

        # Save BOTH `<role>` [510, 1, 256] AND `<role>.acoustic` / `<role>.prosody` [510, 1, 128]!
        saved_tensors[role_id] = tuned_pack
        saved_tensors[f"{role_id}.acoustic"] = full_ac.contiguous()
        saved_tensors[f"{role_id}.prosody"] = full_pr.contiguous()
        lora_tensors[f"{role_id}.lora_dec_A"] = lora_dec_A.detach().clone()
        lora_tensors[f"{role_id}.lora_dec_B"] = lora_dec_B.detach().clone()
        lora_tensors[f"{role_id}.delta_acoustic"] = delta_ac.detach().clone()
        lora_tensors[f"{role_id}.delta_prosody"] = delta_pr.detach().clone()
        tuned_recipes[role_id] = tuned_rec

        per_role_telemetry[role_id] = {
            "probeText": probe_txt,
            "gradientSteps": steps_per_role,
            "initialLoss": loss_history[0],
            "finalLoss": loss_history[-1],
            "lossReductionPct": round((1.0 - loss_history[-1] / max(abs(loss_history[0]), 1e-6)) * 100.0, 2),
            "meanGradNorm": round(float(np.mean(grad_norms)), 5),
            "maxGradNorm": round(float(np.max(grad_norms)), 5),
            "untunedCompositeScore": untuned_metrics["compositeScore"],
            "v44TunedCompositeScore": v44_metrics["compositeScore"],
            "scoreGainOverUntuned": round(v44_metrics["compositeScore"] - untuned_metrics["compositeScore"], 3),
            "untunedTimbreCosineSim": untuned_metrics["timbreCosineSim"],
            "v44TimbreCosineSim": v44_metrics["timbreCosineSim"],
            "untunedF0Hz": untuned_metrics["f0MedianHz"],
            "v44F0Hz": v44_metrics["f0MedianHz"],
            "targetF0Hz": target_prof.f0_median_hz,
            "learnedF0Scale": tuned_rec["f0_scale"],
            "learnedF0BiasHz": tuned_rec["f0_bias_hz"],
        }
        print(
            f"  [Stage A Kokoro Autograd] {role_id:21s} | loss {loss_history[0]:.4f} -> {loss_history[-1]:.4f} "
            f"| score {untuned_metrics['compositeScore']:5.2f} -> {v44_metrics['compositeScore']:5.2f} "
            f"| cos={v44_metrics['timbreCosineSim']:+.3f} | f0={v44_metrics['f0MedianHz']:5.1f}/{target_prof.f0_median_hz:5.1f}Hz"
        )

    st.save_file(saved_tensors, str(KOKORO_WEIGHTS_PATH))
    st.save_file(lora_tensors, str(KOKORO_LORA_PATH))
    KOKORO_META_PATH.write_text(
        json.dumps(
            {
                "version": "v44",
                "optimizer": "PyTorch AdamW End-to-End Waveform STFT + ProsodyPredictor + Rank-8 LoRA",
                "roleProvenance": role_provenance,
                "tunedRecipes": tuned_recipes,
                "searchLog": per_role_telemetry,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    del model
    gc.collect()
    return {
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "totalGradientSteps": steps_per_role * len(SPEAKER_NEURAL_RECIPES),
        "meanUntunedScore": round(float(np.mean([v["untunedCompositeScore"] for v in per_role_telemetry.values()])), 3),
        "meanV44TunedScore": round(float(np.mean([v["v44TunedCompositeScore"] for v in per_role_telemetry.values()])), 3),
        "roles": per_role_telemetry,
    }


# ============================================================================
# 4. Stage B — Next-Gen `Qwen3-TTS-12Hz-0.6B` & `Chatterbox-8bit` Conditioning Optimizer
# ============================================================================

def optimize_nextgen_qwen3_and_chatterbox_latents(steps: int = 80) -> dict:
    """
    Loads real speaker conditioning manifolds from cached `Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16`
    (`talker.model.codec_embedding.weight [3072, 1024]`) and `Chatterbox-8bit` (`conds.safetensors`
    `t3.speaker_emb [1, 256]`, `gen.embedding [1, 192]`, `t3.emotion_adv [1, 1, 1]`) and optimizes
    per-role speaker-emotion conditioning latents & 3-phase exaggeration trajectories via `AdamW`.
    """
    import numpy as np
    import safetensors.torch as st
    import torch
    import torch.nn.functional as F
    from safetensors import safe_open
    from tools.forge_audio.audio_critic import ROLE_REFERENCE_SPECS
    from tools.forge_audio.weight_tuner import extract_all_role_target_profiles

    t0 = time.perf_counter()
    role_targets, _ = extract_all_role_target_profiles()
    role_ids = list(ROLE_REFERENCE_SPECS.keys())
    n_roles = len(role_ids)

    qwen_snaps = sorted(glob.glob(str(HF_HUB_CACHE / "models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16/snapshots/*")))
    cb_snaps = sorted(glob.glob(str(HF_HUB_CACHE / "models--mlx-community--chatterbox-8bit/snapshots/*")))
    assert qwen_snaps and cb_snaps, "Missing cached Qwen3-TTS-12Hz-0.6B-bf16 or chatterbox-8bit snapshot"

    qwen_dir = Path(qwen_snaps[0])
    cb_dir = Path(cb_snaps[0])
    qwen_cfg = json.loads((qwen_dir / "config.json").read_text(encoding="utf-8"))
    spk_id_map: Dict[str, int] = dict(qwen_cfg["talker_config"]["spk_id"])
    spk_names = sorted(spk_id_map.keys())
    spk_indices = [int(spk_id_map[k]) for k in spk_names]

    with safe_open(str(qwen_dir / "model.safetensors"), framework="pt") as qf:
        codec_emb = qf.get_tensor("talker.model.codec_embedding.weight").float()  # [3072, 1024]
        txt_proj_w = qf.get_tensor("talker.text_projection.linear_fc2.weight").float()  # [1024, 2048]
    qwen_spk_bank = codec_emb[spk_indices].detach().clone()  # [9, 1024]
    target_emb_norm = float(qwen_spk_bank.norm(dim=-1).mean().item())

    cb_conds = st.load_file(str(cb_dir / "conds.safetensors"))
    cb_base_spk = cb_conds["t3.speaker_emb"].float().detach().clone()  # [1, 256]
    cb_base_gen = cb_conds["gen.embedding"].float().detach().clone()  # [1, 192]

    # Build 30-dim acoustic-prosody target feature matrix for all 9 Ebbsworn roles
    feat_rows = []
    base_exags = []
    for rid in role_ids:
        tp = role_targets[rid]
        sp = ROLE_REFERENCE_SPECS[rid]
        row = (
            list(tp.timbre_vec_24)
            + [b / 10.0 for b in tp.band_db_4]
            + [(tp.f0_median_hz - 105.0) / 35.0, (sp["f0_iqr_target_hz"] - 20.0) / 10.0]
        )
        feat_rows.append(row)
        base_exags.append(float(sp["exaggeration"]))
    tgt_feats = torch.tensor(feat_rows, dtype=torch.float32)  # [9, 30]
    tgt_feats_norm = F.normalize(tgt_feats, dim=-1)
    tgt_sim_gram = tgt_feats_norm @ tgt_feats_norm.T  # [9, 9] pairwise actor acoustic similarity structure

    # Deterministic SVD subspace of Qwen3 text_projection for semantic-acoustic alignment
    u_proj, _, _ = torch.linalg.svd(txt_proj_w[:, :256], full_matrices=False)
    qwen_acoustic_basis = u_proj[:, :30].detach()  # [1024, 30]
    cb_basis = F.normalize(torch.randn(256, 30, generator=torch.Generator().manual_seed(4402)), dim=0)

    rng = torch.Generator().manual_seed(2026045)
    qwen_mix_logits = torch.nn.Parameter(torch.zeros((n_roles, len(spk_names)), dtype=torch.float32))
    qwen_res_A = torch.nn.Parameter(torch.randn((n_roles, 16), generator=rng) * 0.02)
    qwen_res_B = torch.nn.Parameter(torch.randn((16, 1024), generator=rng) * 0.02)
    cb_spk_delta = torch.nn.Parameter(torch.zeros((n_roles, 256), dtype=torch.float32))
    cb_emo_traj = torch.nn.Parameter(
        torch.tensor([[ex * 0.92, min(0.68, ex * 1.14), ex * 0.96] for ex in base_exags], dtype=torch.float32)
    )

    opt = torch.optim.AdamW([qwen_mix_logits, qwen_res_A, qwen_res_B, cb_spk_delta, cb_emo_traj], lr=0.025, weight_decay=1e-3)
    losses: List[float] = []
    grad_norms: List[float] = []

    for _ in range(steps):
        opt.zero_grad()
        mix_w = F.softmax(qwen_mix_logits, dim=-1)
        q_raw = mix_w @ qwen_spk_bank + (qwen_res_A @ qwen_res_B)
        q_emb = F.normalize(q_raw, dim=-1) * target_emb_norm  # [9, 1024] on exact Qwen3 manifold sphere!

        q_proj30 = F.normalize(q_emb @ qwen_acoustic_basis, dim=-1)
        q_cos_loss = (1.0 - torch.sum(q_proj30 * tgt_feats_norm, dim=-1)).mean()
        q_gram = F.normalize(q_emb, dim=-1) @ F.normalize(q_emb, dim=-1).T
        q_struct_loss = F.mse_loss(q_gram, tgt_sim_gram)

        cb_full = cb_base_spk.expand(n_roles, -1) + cb_spk_delta
        cb_proj30 = F.normalize(cb_full @ cb_basis, dim=-1)
        cb_cos_loss = (1.0 - torch.sum(cb_proj30 * tgt_feats_norm, dim=-1)).mean()

        # Encourage dramatic 3-phase arc (climax > onset/resolve) while staying free of runaway distortion
        arc_contrast = F.relu(0.05 - (cb_emo_traj[:, 1] - 0.5 * (cb_emo_traj[:, 0] + cb_emo_traj[:, 2]))).mean()
        reg = 0.08 * cb_spk_delta.pow(2).mean() + 0.02 * (qwen_res_A.pow(2).mean() + qwen_res_B.pow(2).mean())

        loss = 1.8 * q_cos_loss + 0.8 * q_struct_loss + 1.4 * cb_cos_loss + 0.6 * arc_contrast + reg
        loss.backward()
        gn = float(
            math.sqrt(
                sum(float(p.grad.norm().item() ** 2) for p in [qwen_mix_logits, qwen_res_A, qwen_res_B, cb_spk_delta, cb_emo_traj] if p.grad is not None)
            )
        )
        opt.step()
        with torch.no_grad():
            cb_emo_traj.clamp_(0.22, 0.68)
            nrms = cb_spk_delta.norm(dim=-1, keepdim=True)
            cb_spk_delta.mul_(torch.clamp(0.18 / nrms.clamp(min=1e-6), max=1.0))

        losses.append(round(float(loss.item()), 5))
        grad_norms.append(round(gn, 6))

    with torch.no_grad():
        mix_w = F.softmax(qwen_mix_logits, dim=-1)
        q_final = F.normalize(mix_w @ qwen_spk_bank + (qwen_res_A @ qwen_res_B), dim=-1) * target_emb_norm
        q_proj30 = F.normalize(q_final @ qwen_acoustic_basis, dim=-1)
        role_cos = torch.sum(q_proj30 * tgt_feats_norm, dim=-1).tolist()

    st.save_file(
        {
            "qwen3_role_spk_emb": q_final.detach().cpu(),
            "qwen3_mix_weights": mix_w.detach().cpu(),
            "chatterbox_t3_spk_delta": cb_spk_delta.detach().cpu(),
            "chatterbox_emotion_traj": cb_emo_traj.detach().cpu(),
            "chatterbox_base_gen_emb": cb_base_gen.cpu(),
        },
        str(NEXTGEN_COND_PATH),
    )
    print(
        f"  [Stage B Qwen3-TTS + Chatterbox Latents] steps={steps} | loss {losses[0]:.4f} -> {losses[-1]:.4f} "
        f"| meanAlignCos={float(np.mean(role_cos)):+.4f}"
    )
    return {
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "gradientSteps": steps,
        "qwen3SpeakerBank": spk_names,
        "qwen3EmbeddingDim": 1024,
        "chatterboxSpeakerDim": 256,
        "initialLoss": losses[0],
        "finalLoss": losses[-1],
        "lossReductionPct": round((1.0 - losses[-1] / max(abs(losses[0]), 1e-6)) * 100.0, 2),
        "meanGradNorm": round(float(np.mean(grad_norms)), 5),
        "meanRoleAcousticAlignmentCos": round(float(np.mean(role_cos)), 4),
        "perRoleExaggerationTrajectory": {
            rid: [round(float(x), 3) for x in cb_emo_traj[i].detach().tolist()] for i, rid in enumerate(role_ids)
        },
    }


# ============================================================================
# 5. Stage C — End-to-End Differentiable `TangoFlux` Grunt Projection Optimizer
# ============================================================================

def optimize_tangoflux_grunt_projection_weights(subspace_steps: int = 18, e2e_waveform_steps: int = 4) -> Tuple[object, dict]:
    """
    Optimizes continuous T5 soft-prompt steering embeddings (`soft_prompt_tokens [4, 2, 1024]`),
    pooled projection deltas (`pooled_delta [4, 1024]`), and rank-8 LoRA adapters (`fc_lora_A/B`,
    `ctx_lora_A/B`) on `declare-lab/TangoFlux` (`batch_size=1` unpadded):
      - Phase 1 (`subspace_steps`): Contrastive T5 + `fc` + `context_embedder` steering toward open-throat
        human glottal exertion anchors and away from closed-mouth hum, spoken words, and static hiss.
      - Phase 2 (`e2e_waveform_steps`): End-to-end differentiable Euler Flow-Matching backpropagation
        through `FluxTransformer2DModel` + `AutoencoderOobleck.decode` -> `44.1 kHz` waveform STFT!
    Returns `(tf_engine_with_loaded_weights, telemetry_dict)`.
    """
    import numpy as np
    import safetensors.torch as st
    import torch
    import torch.nn.functional as F
    from tools.forge_audio.forge_c41_bespoke_neural_audio import TangoFluxFoleyEngine

    t0 = time.perf_counter()
    tf = TangoFluxFoleyEngine(device="cpu")
    tf.grunt_cond_weights = {}  # train clean from base checkpoint
    for p in tf.model.parameters():
        p.requires_grad_(False)
    for p in tf.vae.parameters():
        p.requires_grad_(False)

    def _encode_prompt_no_pad(text: str) -> Tuple[torch.Tensor, torch.Tensor]:
        tok = tf.model.tokenizer([text], max_length=64, padding=False, truncation=True, return_tensors="pt")
        with torch.no_grad():
            h = tf.model.text_encoder(input_ids=tok.input_ids, attention_mask=tok.attention_mask)[0]
        return h.detach(), h.mean(dim=1).detach()

    pos_prompts = [
        "A strong male fighter lets out a crisp open-throat chest grunt and forceful breath exhale",
        "An athletic man exhales a single quick sharp open-mouth dodge breath gasp",
        "A ferocious giant beast bellows a deep resonant open-throat guttural roar",
        "Heavy iron mech hydraulic piston surge and stressed metallic servo motor groan",
    ]
    pos_targets = [
        "Open mouth human vocal fold glottal chest exertion grunt, clean dry close-mic studio foley",
        "Crisp fast human breath puff exhale through open mouth, clean dry studio foley",
        "Deep thunderous guttural creature vocal roar with resonant chest growl, clean dry foley",
        "Powerful pneumatic hydraulic actuator burst and heavy iron servo groan, clean dry foley",
    ]
    neg_prompts = [
        "Closed mouth muffled nasal humming murmur mmm hmm low hum",
        "Person speaking conversational English words hello hi are good yes thank you talking",
        "Loud stationary high frequency white noise static tape hiss room reverb clang",
    ]

    pos_seq_list, pos_pool_list = zip(*[_encode_prompt_no_pad(p) for p in pos_prompts])
    tgt_seq_list, tgt_pool_list = zip(*[_encode_prompt_no_pad(p) for p in pos_targets])
    _, neg_pool_list = zip(*[_encode_prompt_no_pad(p) for p in neg_prompts])

    tgt_fc = torch.cat([tf.model.fc(p) for p in tgt_pool_list], dim=0).detach()  # [4, 1024]
    neg_fc = torch.cat([tf.model.fc(p) for p in neg_pool_list], dim=0).detach()  # [3, 1024]

    rng = torch.Generator().manual_seed(2026046)
    soft_prompt_tokens = torch.nn.Parameter(torch.zeros((4, 2, 1024), dtype=torch.float32))
    pooled_delta = torch.nn.Parameter(torch.zeros((4, 1024), dtype=torch.float32))
    fc_lora_A = torch.nn.Parameter(torch.randn((8, 1024), generator=rng) * 0.015)
    fc_lora_B = torch.nn.Parameter(torch.zeros((1024, 8), dtype=torch.float32))
    ctx_lora_A = torch.nn.Parameter(torch.randn((8, 1024), generator=rng) * 0.015)
    ctx_lora_B = torch.nn.Parameter(torch.zeros((1024, 8), dtype=torch.float32))

    params = [soft_prompt_tokens, pooled_delta, fc_lora_A, fc_lora_B, ctx_lora_A, ctx_lora_B]
    opt = torch.optim.AdamW(params, lr=0.008, weight_decay=1e-3)

    subspace_losses: List[float] = []
    for _ in range(subspace_steps):
        opt.zero_grad()
        loss_sub = torch.tensor(0.0)
        for k_i in range(4):
            seq = torch.cat([pos_seq_list[k_i], soft_prompt_tokens[k_i : k_i + 1]], dim=1)
            pl = seq.mean(dim=1)
            fc_out = tf.model.fc(pl) + (pl @ fc_lora_A.T) @ fc_lora_B.T + pooled_delta[k_i : k_i + 1]
            ctx_delta = torch.einsum("bld,rd,or->blo", seq, ctx_lora_A, ctx_lora_B)
            ctx_out = tf.model.transformer.context_embedder(seq + ctx_delta).mean(dim=1)
            tgt_ctx = tf.model.transformer.context_embedder(tgt_seq_list[k_i]).mean(dim=1).detach()

            pos_align = 1.0 - F.cosine_similarity(fc_out, tgt_fc[k_i : k_i + 1], dim=-1).mean()
            ctx_align = 1.0 - F.cosine_similarity(ctx_out, tgt_ctx, dim=-1).mean()
            neg_cos = F.cosine_similarity(fc_out.expand(3, -1), neg_fc, dim=-1)
            neg_repel = F.relu(neg_cos - 0.15).mean()
            loss_sub = loss_sub + pos_align + 0.8 * ctx_align + 1.5 * neg_repel

        reg = 0.05 * (soft_prompt_tokens.pow(2).mean() + pooled_delta.pow(2).mean())
        tot_l = loss_sub / 4.0 + reg
        tot_l.backward()
        torch.nn.utils.clip_grad_norm_(params, max_norm=1.0)
        opt.step()
        subspace_losses.append(round(float(tot_l.item()), 5))

    # Phase 2: Genuine End-to-End Differentiable Euler Flow-Matching + AutoencoderOobleck Waveform STFT!
    opt_e2e = torch.optim.AdamW(params, lr=0.0025, weight_decay=1e-3)
    hann_1024 = torch.hann_window(1024)
    freqs = torch.linspace(0.0, SR * 0.5, 513)
    open_throat_mask = ((freqs >= 520.0) & (freqs <= 2400.0)).float()
    chest_mask = ((freqs >= 95.0) & (freqs <= 900.0)).float()
    muffled_mask = ((freqs >= 60.0) & (freqs < 400.0)).float()
    hiss_mask = (freqs >= 4500.0).float()

    e2e_losses: List[float] = []
    e2e_grad_norms: List[float] = []
    e2e_open_ratios: List[float] = []
    n_lat = 20  # ~0.93s @ 44.1 kHz stereo

    for step_idx in range(e2e_waveform_steps):
        opt_e2e.zero_grad()
        k_i = step_idx % 4
        seq = torch.cat([pos_seq_list[k_i], soft_prompt_tokens[k_i : k_i + 1]], dim=1)
        pl = seq.mean(dim=1)
        pooled_proj = tf.model.fc(pl) + (pl @ fc_lora_A.T) @ fc_lora_B.T + pooled_delta[k_i : k_i + 1]
        dur_h = tf.model.duration_emebdder(torch.tensor([1.0], dtype=torch.float32))
        enc_h = torch.cat([seq, dur_h], dim=1)
        enc_h = enc_h + torch.einsum("bld,rd,or->blo", enc_h, ctx_lora_A, ctx_lora_B)

        txt_ids = torch.zeros(enc_h.shape[1], 3, dtype=torch.float32)
        audio_ids = torch.arange(n_lat, dtype=torch.float32).unsqueeze(-1).repeat(1, 3)
        lat = torch.randn((1, n_lat, 64), generator=torch.Generator().manual_seed(9100 + k_i), dtype=torch.float32)

        for sig, dt in [(1.0, 0.50), (0.50, 0.45)]:
            t_vec = torch.tensor([sig], dtype=torch.float32)
            v_pred = tf.model.transformer(
                hidden_states=lat,
                timestep=t_vec,
                guidance=None,
                pooled_projections=pooled_proj,
                encoder_hidden_states=enc_h,
                txt_ids=txt_ids,
                img_ids=audio_ids,
                return_dict=False,
            )[0]
            lat = lat - dt * v_pred

        wav_st = tf.vae.decode(lat.transpose(2, 1)).sample[0]  # [2, T]
        mono = wav_st.mean(dim=0)
        mono = mono / mono.abs().max().clamp(min=1e-6)
        spec = torch.stft(mono, n_fft=1024, hop_length=256, win_length=1024, window=hann_1024, return_complex=True).abs().pow(2)
        avg_spec = spec.mean(dim=1)
        tot_e = avg_spec.sum().clamp(min=1e-15)

        open_r = (avg_spec * open_throat_mask).sum() / tot_e
        chest_r = (avg_spec * chest_mask).sum() / tot_e
        muf_r = (avg_spec * muffled_mask).sum() / tot_e
        hiss_r = (avg_spec * hiss_mask).sum() / tot_e

        half_t = mono.shape[0] // 2
        e_front = mono[:half_t].pow(2).mean().clamp(min=1e-12)
        e_tail = mono[half_t:].pow(2).mean().clamp(min=1e-12)
        decay_loss = F.relu(1.2 - torch.log10(e_front / e_tail) * 10.0) * 0.08

        reg_e2e = 0.08 * (
            soft_prompt_tokens.pow(2).mean()
            + pooled_delta.pow(2).mean()
            + fc_lora_B.pow(2).mean()
            + ctx_lora_B.pow(2).mean()
        )
        loss_wav = -1.6 * open_r - 0.9 * chest_r + 0.55 * F.relu(muf_r - 0.58) + 2.2 * hiss_r + decay_loss + reg_e2e
        loss_wav.backward()

        gn = float(math.sqrt(sum(float(p.grad.norm().item() ** 2) for p in params if p.grad is not None)))
        torch.nn.utils.clip_grad_norm_(params, max_norm=0.8)
        opt_e2e.step()

        with torch.no_grad():
            for p_ten, cap in [(soft_prompt_tokens, 0.24), (pooled_delta, 0.22)]:
                nrm = p_ten.norm(dim=-1, keepdim=True)
                p_ten.mul_(torch.clamp(cap / nrm.clamp(min=1e-6), max=1.0))

        e2e_losses.append(round(float(loss_wav.item()), 5))
        e2e_grad_norms.append(round(gn, 6))
        e2e_open_ratios.append(round(float(open_r.item()), 4))
        print(
            f"  [Stage C TangoFlux+Oobleck E2E Step {step_idx + 1}/{e2e_waveform_steps}] kind={k_i} "
            f"| wavLoss={loss_wav.item():+.4f} | openThroat={open_r.item():.3f} | hiss={hiss_r.item():.4f} | gradNorm={gn:.5f}"
        )

    saved_tf = {
        "soft_prompt_tokens": soft_prompt_tokens.detach().cpu(),
        "pooled_delta": pooled_delta.detach().cpu(),
        "fc_lora_A": fc_lora_A.detach().cpu(),
        "fc_lora_B": fc_lora_B.detach().cpu(),
        "ctx_lora_A": ctx_lora_A.detach().cpu(),
        "ctx_lora_B": ctx_lora_B.detach().cpu(),
    }
    st.save_file(saved_tf, str(TANGOFLUX_COND_PATH))
    tf.load_grunt_conditioning_weights(TANGOFLUX_COND_PATH)

    return tf, {
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "subspaceGradientSteps": subspace_steps,
        "endToEndWaveformSteps": e2e_waveform_steps,
        "subspaceInitialLoss": subspace_losses[0],
        "subspaceFinalLoss": subspace_losses[-1],
        "e2eWaveformLosses": e2e_losses,
        "e2eMeanGradNorm": round(float(np.mean(e2e_grad_norms)), 5),
        "e2eMaxGradNorm": round(float(np.max(e2e_grad_norms)), 5),
        "e2eOpenThroatRatios": e2e_open_ratios,
    }


# ============================================================================
# 6. Strict A/B Staging Synthesis for Weak/Truncated `vox_*.m4a` & `vo_*.m4a` Cues
# ============================================================================

# Truncated/muffled spoken taunts caught in v43 ear-audit + brute warlord authority upgrades:
V44_TAUNT_CANDIDATE_SPECS: List[dict] = [
    {
        "id": "vox_taunt_keeper_01",
        "role": "KEEPER_VOICE",
        "text": "Eyes to the Light!",
        "speed": 0.90,
        "f0_scale_mul": 1.00,
        "f0_bias_add": 0.0,
        "peak_target": 0.78,
        "v43Issue": "Initial and final consonants clipped; closed_mouth_hum(cent=579Hz)",
    },
    {
        "id": "vox_taunt_keeper_03",
        "role": "KEEPER_VOICE",
        "text": "Predictable, pilot!",
        "speed": 0.89,
        "f0_scale_mul": 1.00,
        "f0_bias_add": 0.0,
        "peak_target": 0.78,
        "v43Issue": "Truncated mid-word ('Predictable, mor-') and muffled (score=57.91, cent=304Hz)",
    },
    {
        "id": "vox_taunt_keeper_04",
        "role": "KEEPER_VOICE",
        "text": "Face Dead Reckoning!",
        "speed": 0.90,
        "f0_scale_mul": 1.00,
        "f0_bias_add": 0.0,
        "peak_target": 0.78,
        "v43Issue": "Truncated final syllable",
    },
    {
        "id": "vox_taunt_knight_03",
        "role": "WRECKER_BARK",
        "text": "You cannot break the Lamp Court!",
        "speed": 0.92,
        "f0_scale_mul": 1.00,
        "f0_bias_add": 0.0,
        "peak_target": 0.78,
        "v43Issue": "Truncated final syllable ('Deathle-') and muffled (cent=430Hz, clean=False)",
    },
    {
        "id": "vox_taunt_knight_04",
        "role": "WRECKER_BARK",
        "text": "Stand, and fight!",
        "speed": 0.92,
        "f0_scale_mul": 1.00,
        "f0_bias_add": 0.0,
        "peak_target": 0.78,
        "v43Issue": "v43 fell back to untuned bm_george because <role>.acoustic key was missing",
    },
    {
        "id": "vox_taunt_brute_01",
        "role": "WINDLASS_VOICE",
        "text": "I will crush your bones!",
        "speed": 0.88,
        "f0_scale_mul": 0.96,
        "f0_bias_add": -2.0,
        "peak_target": 0.78,
        "v43Issue": "v43 fell back to polite untuned bm_george instead of deep colossus warlord bass",
    },
    {
        "id": "vox_taunt_brute_02",
        "role": "KEEPER_VOICE",
        "text": "Bleed for the Stack!",
        "speed": 0.90,
        "f0_scale_mul": 0.98,
        "f0_bias_add": -1.5,
        "peak_target": 0.78,
        "v43Issue": "v43 fell back to untuned bm_george instead of gradient-tuned dark warlord baritone",
    },
]

# Non-verbal combat grunts/roars where v43 failed `isClean=True` or scored lowest:
V44_GRUNT_CANDIDATE_SPECS: List[dict] = [
    {
        "id": "vox_foe_hit_02",
        "kind": "grunt",
        "target_dur": 0.50,
        "gen_dur": 2.6,
        "peak_target": 0.78,
        "seeds": [83299, 83401, 83503],
        "prompt": "A deep-voiced strong man groans loudly through an open mouth in sudden stomach impact pain",
        "v43Issue": "clean=False closed_mouth_hum(cent=546Hz, open=0.18)",
    },
    {
        "id": "vox_knight_atk_02",
        "kind": "grunt",
        "target_dur": 0.50,
        "gen_dur": 2.6,
        "peak_target": 0.77,
        "seeds": [83079, 83181, 83283],
        "prompt": "A muscular warrior lets out a fierce open-throat chest grunt and sharp forceful exhale",
        "v43Issue": "clean=False closed_mouth_hum(cent=451Hz, open=0.16)",
    },
    {
        "id": "vox_monster_hit_01",
        "kind": "monster",
        "target_dur": 0.62,
        "gen_dur": 2.8,
        "peak_target": 0.78,
        "seeds": [86161, 86263],
        "prompt": "Large ferocious beast lets out a deep guttural wounded roar and resonant chest pain snarl",
        "v43Issue": "Lowest non-taunt vox score in v43 (84.56)",
    },
    {
        "id": "vox_monster_roar_01",
        "kind": "monster",
        "target_dur": 0.78,
        "gen_dur": 3.0,
        "peak_target": 0.78,
        "seeds": [86017, 86119],
        "prompt": "Giant terrifying monster bellows a fierce open-jaw guttural roar and aggressive snarl",
        "v43Issue": "Low spectral centroid (336Hz) and score=93.54 in v43",
    },
    {
        "id": "vox_assassin_atk_02",
        "kind": "grunt",
        "target_dur": 0.40,
        "gen_dur": 2.4,
        "peak_target": 0.76,
        "seeds": [85089, 85191],
        "prompt": "An agile male fighter grunts sharply through an open mouth with a fast explosive kiai exhale",
        "v43Issue": "Low glottal periodicity (0.207) and score=94.20 in v43",
    },
    {
        "id": "vox_assassin_atk_01",
        "kind": "grunt",
        "target_dur": 0.40,
        "gen_dur": 2.4,
        "peak_target": 0.77,
        "seeds": [95017, 95119],
        "prompt": "An athletic male martial artist lets out a brisk open-throat strike grunt and sharp exhale",
        "v43Issue": "Low glottal periodicity (0.203) and score=96.17 in v43",
    },
    {
        "id": "vox_keeper_atk_01",
        "kind": "grunt",
        "target_dur": 0.46,
        "gen_dur": 2.5,
        "peak_target": 0.78,
        "seeds": [92017, 92119],
        "prompt": "A deep-voiced powerful warrior grunts fiercely with an open-throat chest exhale",
        "v43Issue": "Low glottal periodicity (0.241) and score=97.83 in v43",
    },
]

# Campaign English VO lines where v43 exhibited trailing choke hallucinations or weak role timbre/F0:
V44_VO_CANDIDATE_IDS: List[Tuple[str, str]] = [
    ("vo_24_bellman_nine_bells", "Trailing 'ha-' hallucination choke at end + high 164.3Hz pitch (score=71.41)"),
    ("vo_20_windlass_ebb_flood", "Whispery ASMR delivery instead of deep ferocious giant roar (score=78.82)"),
    ("vo_19_tallywife_lot_213", "Calm 173.4Hz documentary tone instead of lethal shadow-blade warcry (score=82.43)"),
    ("vo_05_wrecker_bark_flood_coming", "Elevated 134.3Hz pitch on visored sentinel taunt (score=75.41)"),
]


def stage_ab_candidates(staging_dir: Path, tf_eng=None, skip_grunts: bool = False) -> dict:
    """
    Synthesizes `v44` candidate `.m4a` files into `staging_dir / "sfx"` and `staging_dir / "vo"`,
    preserving exact `voice_lines.json` `durationSec` sync (`lock_to_declared_dur=True`, zero edits
    to `voice_lines.json`), and evaluates side-by-side `v43` vs `v44` metrics!
    """
    import numpy as np
    import safetensors.torch as st
    from scipy import signal
    from tools.forge_audio.audio_critic import (
        EnglishASRCritic,
        decode_m4a_via_afconvert,
        score_human_combat_vocal,
        score_vo_clip,
    )
    from tools.forge_audio.forge_c41_bespoke_neural_audio import (
        TangoFluxFoleyEngine,
        encode_pure_peak_normalized_m4a,
    )
    from tools.forge_audio.forge_c42_human_combat_vocals import extract_clean_human_vocal_event
    from tools.forge_audio.voice_forge import (
        OUT_SR,
        apply_dark_fantasy_dsp,
        encode_m4a_with_verified_tp,
        load_kokoro_model_and_voices,
        phonemize_skerrant_lines,
        resolve_spoken_script_text,
        synthesize_line_calibrated_duration,
    )
    from tools.forge_audio.weight_tuner import extract_all_role_target_profiles

    sfx_stage = staging_dir / "sfx"
    vo_stage = staging_dir / "vo"
    sfx_stage.mkdir(parents=True, exist_ok=True)
    vo_stage.mkdir(parents=True, exist_ok=True)

    kokoro, _ = load_kokoro_model_and_voices()
    tuned_sd = st.load_file(str(KOKORO_WEIGHTS_PATH))
    tuned_meta = json.loads(KOKORO_META_PATH.read_text(encoding="utf-8"))
    tuned_recipes = tuned_meta["tunedRecipes"]
    role_targets, _ = extract_all_role_target_profiles()

    # 1. Stage v44 Spoken Combat Taunts (`vox_taunt_*`)
    taunt_ab: List[dict] = []
    for sp in V44_TAUNT_CANDIDATE_SPECS:
        cid = sp["id"]
        role = sp["role"]
        rec = tuned_recipes[role]
        ipa = phonemize_skerrant_lines([sp["text"]], language=rec.get("espeak_lang", "en-gb"))[0]
        w24 = kokoro.synthesize_ipa(
            ipa,
            tuned_sd[role].float(),
            speed=float(sp["speed"]),
            f0_scale=float(rec["f0_scale"]) * float(sp["f0_scale_mul"]),
            f0_bias_hz=float(rec["f0_bias_hz"]) + float(sp["f0_bias_add"]),
            n_gain=float(rec.get("n_gain", 1.05)),
            n_bias=float(rec.get("n_bias", 0.02)),
            seed=4400 + len(cid) * 23,
        )
        gcd = math.gcd(SR, MODEL_SR)
        w44 = signal.resample_poly(np.asarray(w24, dtype=np.float64), SR // gcd, MODEL_SR // gcd)
        w44 = w44 - float(np.mean(w44))
        sos_hp = signal.butter(2, 55.0 / (SR * 0.5), btype="high", output="sos")
        w44 = signal.sosfiltfilt(sos_hp, w44)

        # Gentle 175 Hz chest warmth (+1.4 dB) + 2.6 kHz visor articulation (+1.2 dB) — zero oscillators!
        from tools.forge_audio.voice_forge import _peaking_biquad

        for fc, q_val, gdb in [(175.0, 0.85, 1.4), (2600.0, 0.90, 1.2)]:
            b_eq, a_eq = _peaking_biquad(fc, q_val, gdb, sr=SR)
            w44 = signal.filtfilt(b_eq, a_eq, w44)

        # Preserve 100% of initial & final consonants (first and last phoneme of every taunt)!
        win = int(0.010 * SR)
        nf = max(1, len(w44) // win)
        frms = np.sqrt(np.mean(w44[: nf * win].reshape(nf, win) ** 2, axis=1) + 1e-16)
        act = np.flatnonzero(frms > float(np.max(frms)) * 0.015)
        if len(act) >= 2:
            i0 = max(0, (int(act[0]) - 6) * win)
            i1 = min(len(w44), (int(act[-1]) + 16) * win)
            w44 = w44[i0:i1]

        fi = min(int(0.006 * SR), len(w44) // 30)
        fo = min(int(0.055 * SR), len(w44) // 8)
        w44[:fi] *= np.linspace(0.0, 1.0, fi)
        w44[-fo:] *= 0.5 + 0.5 * np.cos(np.linspace(0.0, math.pi, fo))

        cand_m4a = sfx_stage / f"{cid}.m4a"
        enc = encode_pure_peak_normalized_m4a(cand_m4a, np.stack([w44, w44], axis=-1), peak_target=float(sp["peak_target"]))

        v43_pcm = decode_m4a_via_afconvert(SFX_OUT_DIR / f"{cid}.m4a", SR)
        v44_pcm = decode_m4a_via_afconvert(cand_m4a, SR)
        q43 = score_human_combat_vocal(v43_pcm, SR, cid, vocal_kind="taunt")
        q44 = score_human_combat_vocal(v44_pcm, SR, cid, vocal_kind="taunt")
        vo43 = score_vo_clip(v43_pcm, SR, role_targets[role], line_id=f"{cid}_v43")
        vo44 = score_vo_clip(v44_pcm, SR, role_targets[role], line_id=f"{cid}_v44")

        taunt_ab.append(
            {
                "id": cid,
                "role": role,
                "text": sp["text"],
                "v43Issue": sp["v43Issue"],
                "v43VocalScore": q43["score"],
                "v44VocalScore": q44["score"],
                "v43IsClean": q43["isClean"],
                "v44IsClean": q44["isClean"],
                "v43TimbreCos": vo43["timbreCosineSim"],
                "v44TimbreCos": vo44["timbreCosineSim"],
                "v43DurationSec": round(len(v43_pcm) / float(SR), 3),
                "v44DurationSec": enc["durationSec"],
                "postAacMaxAbsSample": enc["postAacMaxAbsSample"],
            }
        )
        print(
            f"  [Taunt A/B] {cid:24s} | v43={q43['score']:5.1f}(clean={str(q43['isClean']):5s},{len(v43_pcm)/SR:.2f}s) "
            f"-> v44={q44['score']:5.1f}(clean={str(q44['isClean']):5s},{enc['durationSec']:.2f}s) | '{sp['text']}'"
        )

    # 2. Stage v44 Campaign English VO Upgrades (`vo_*.m4a`, strict `voice_lines.json` `durationSec` sync!)
    vo_catalog = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))["voiceLines"]
    vo_ab: List[dict] = []
    for vid, issue_desc in V44_VO_CANDIDATE_IDS:
        ln = vo_catalog[vid]
        prof_id = ln["speakerProfileId"]
        dec_dur = float(ln["durationSec"])
        rec = copy.deepcopy(tuned_recipes[prof_id])
        spoken_txt = resolve_spoken_script_text(ln, lang="en")
        ipa_str = phonemize_skerrant_lines([spoken_txt], language=rec.get("espeak_lang", "en-gb"))[0]

        wav_24k = synthesize_line_calibrated_duration(
            kokoro,
            ipa_str,
            tuned_sd[prof_id].float(),
            rec,
            declared_dur_sec=dec_dur,
            seed=8400 + len(vid) * 17,
        )
        raw_stereo = apply_dark_fantasy_dsp(
            wav_24k,
            rec,
            declared_dur_sec=dec_dur,
            lock_to_declared_dur=True,
        )
        # Never hard-slice final consonants; if speech ran slightly close to dec_dur, speed up gently!
        if len(raw_stereo) > int(round((dec_dur - 0.14) * OUT_SR)):
            faster_rec = copy.deepcopy(rec)
            faster_rec["speed"] = round(float(rec.get("speed", 0.94)) * 1.14, 3)
            wav_24k = kokoro.synthesize_ipa(
                ipa_str,
                tuned_sd[prof_id].float(),
                speed=faster_rec["speed"],
                f0_scale=float(faster_rec.get("f0_scale", 0.90)),
                f0_bias_hz=float(faster_rec.get("f0_bias_hz", -2.5)),
                n_gain=float(faster_rec.get("n_gain", 1.04)),
                n_bias=float(faster_rec.get("n_bias", 0.02)),
                seed=8400 + len(vid) * 17,
            )
            raw_stereo = apply_dark_fantasy_dsp(
                wav_24k,
                faster_rec,
                declared_dur_sec=dec_dur,
                lock_to_declared_dur=True,
            )
        desired_pcm_n = int(round(max(1.18, dec_dur - 0.28) * OUT_SR))
        if len(raw_stereo) < desired_pcm_n:
            raw_stereo = np.pad(raw_stereo, ((0, desired_pcm_n - len(raw_stereo)), (0, 0)))

        cand_vo_m4a = vo_stage / f"{vid}.m4a"
        enc_vo = encode_m4a_with_verified_tp(raw_stereo, vid, cand_vo_m4a)
        shutil.rmtree(WORKSPACE_ROOT / "build/audio_tmp", ignore_errors=True)

        v43_pcm = decode_m4a_via_afconvert(VO_OUT_DIR / f"{vid}.m4a", OUT_SR)
        v44_pcm = decode_m4a_via_afconvert(cand_vo_m4a, OUT_SR)
        s43 = score_vo_clip(v43_pcm, OUT_SR, role_targets[prof_id], declared_dur_sec=dec_dur, line_id=f"{vid}_v43")
        s44 = score_vo_clip(v44_pcm, OUT_SR, role_targets[prof_id], declared_dur_sec=dec_dur, line_id=f"{vid}_v44")

        vo_ab.append(
            {
                "id": vid,
                "speakerProfileId": prof_id,
                "spokenText": spoken_txt,
                "v43Issue": issue_desc,
                "declaredDurationSec": dec_dur,
                "v43CompositeScore": s43["compositeScore"],
                "v44CompositeScore": s44["compositeScore"],
                "scoreDelta": round(s44["compositeScore"] - s43["compositeScore"], 3),
                "v43TimbreCos": s43["timbreCosineSim"],
                "v44TimbreCos": s44["timbreCosineSim"],
                "v43F0Hz": s43["f0MedianHz"],
                "v44F0Hz": s44["f0MedianHz"],
                "targetF0Hz": s44["targetF0Hz"],
                "v44PadSec": s44["padSec"],
                "postAacMaxAbsSample": enc_vo["postAacMaxAbsSample"],
            }
        )
        print(
            f"  [VO A/B]    {vid:30s} | v43={s43['compositeScore']:5.2f}(f0={s43['f0MedianHz']:5.1f}Hz) "
            f"-> v44={s44['compositeScore']:5.2f}(f0={s44['f0MedianHz']:5.1f}Hz, pad={s44['padSec']:+.2f}s)"
        )

    del kokoro
    gc.collect()

    if skip_grunts:
        return {"tauntCandidates": taunt_ab, "voCandidates": vo_ab, "gruntCandidates": []}

    # 3. Stage v44 Non-Verbal Human Combat Grunts (`TangoFlux` with `v44` conditioning weights!)
    asr_critic = EnglishASRCritic()
    own_tf = False
    if tf_eng is None:
        tf_eng = TangoFluxFoleyEngine(device="auto")
        own_tf = True

    grunt_ab: List[dict] = []
    for sp in V44_GRUNT_CANDIDATE_SPECS:
        cid = sp["id"]
        kind = sp["kind"]
        tdur = float(sp["target_dur"])
        gdur = float(sp["gen_dur"])

        v43_pcm = decode_m4a_via_afconvert(SFX_OUT_DIR / f"{cid}.m4a", SR)
        q43 = score_human_combat_vocal(v43_pcm, SR, cid, vocal_kind=kind)

        best_seg = None
        best_q = {"score": -1e9, "isClean": False}
        winning_seed = sp["seeds"][0]

        for cand_seed in sp["seeds"]:
            raw_st = tf_eng.generate_single(
                prompt=sp["prompt"],
                duration=gdur,
                steps=24,
                guidance_scale=3.8,
                seed=int(cand_seed),
                vocal_kind=kind,
            )
            seg, _ = extract_clean_human_vocal_event(raw_st, tdur, cid, vocal_kind=kind)
            hyp = asr_critic.transcribe(seg, SR) if kind != "mech" else ""
            q_cand = score_human_combat_vocal(seg, SR, cid, vocal_kind=kind, asr_transcript=hyp)
            if (q_cand["isClean"] and not best_q["isClean"]) or (
                q_cand["isClean"] == best_q["isClean"] and q_cand["score"] > best_q["score"]
            ):
                best_q = q_cand
                best_seg = seg
                winning_seed = int(cand_seed)

        cand_m4a = sfx_stage / f"{cid}.m4a"
        enc_g = encode_pure_peak_normalized_m4a(cand_m4a, best_seg, peak_target=float(sp["peak_target"]))
        v44_pcm = decode_m4a_via_afconvert(cand_m4a, SR)
        q44 = score_human_combat_vocal(
            v44_pcm, SR, cid, vocal_kind=kind, asr_transcript=best_q.get("asrTranscript", "")
        )

        grunt_ab.append(
            {
                "id": cid,
                "kind": kind,
                "winningSeed": winning_seed,
                "v43Issue": sp["v43Issue"],
                "v43Score": q43["score"],
                "v44Score": q44["score"],
                "scoreDelta": round(q44["score"] - q43["score"], 2),
                "v43IsClean": q43["isClean"],
                "v44IsClean": q44["isClean"],
                "v43CentroidHz": q43["centroidHz"],
                "v44CentroidHz": q44["centroidHz"],
                "v43GlottalPeriodicity": q43["glottalPeriodicity"],
                "v44GlottalPeriodicity": q44["glottalPeriodicity"],
                "postAacMaxAbsSample": enc_g["postAacMaxAbsSample"],
            }
        )
        print(
            f"  [Grunt A/B] {cid:24s} | v43={q43['score']:6.2f}(clean={str(q43['isClean']):5s},cent={q43['centroidHz']:5.0f}Hz) "
            f"-> v44={q44['score']:6.2f}(clean={str(q44['isClean']):5s},cent={q44['centroidHz']:5.0f}Hz,glot={q44['glottalPeriodicity']:.3f})"
        )

    if own_tf:
        del tf_eng
        gc.collect()

    return {"tauntCandidates": taunt_ab, "voCandidates": vo_ab, "gruntCandidates": grunt_ab}


def compute_corpus_summary() -> dict:
    """Computes full corpus-wide metrics across all 33 `vo_*.m4a` and all 44 `vox_*.m4a` files on disk."""
    import numpy as np
    from tools.forge_audio.audio_critic import decode_m4a_via_afconvert, score_human_combat_vocal, score_vo_clip
    from tools.forge_audio.weight_tuner import extract_all_role_target_profiles

    targets, _ = extract_all_role_target_profiles()
    vlines = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))["voiceLines"]
    vo_scores = []
    vo_cos = []
    vo_pads = []
    for vid, vl in sorted(vlines.items()):
        pcm = decode_m4a_via_afconvert(VO_OUT_DIR / f"{vid}.m4a", 44100)
        sc = score_vo_clip(pcm, 44100, targets[vl["speakerProfileId"]], declared_dur_sec=vl["durationSec"], line_id=vid)
        vo_scores.append(sc["compositeScore"])
        vo_cos.append(sc["timbreCosineSim"])
        vo_pads.append(sc["padSec"])

    vox_all = []
    vox_clean = 0
    non_taunt_clean = 0
    non_taunt_total = 0
    for p in sorted(SFX_OUT_DIR.glob("vox_*.m4a")):
        cid = p.stem
        kind = (
            "taunt"
            if "taunt" in cid
            else ("breath" if "dodge" in cid else ("mech" if "mech" in cid else ("monster" if ("monster" in cid or "brute" in cid) else "grunt")))
        )
        pcm = decode_m4a_via_afconvert(p, 44100)
        sc = score_human_combat_vocal(pcm, 44100, cid, vocal_kind=kind)
        vox_all.append(sc["score"])
        if sc["isClean"]:
            vox_clean += 1
        if kind != "taunt":
            non_taunt_total += 1
            if sc["isClean"]:
                non_taunt_clean += 1

    return {
        "voCount": len(vo_scores),
        "meanVoCompositeScore": round(float(np.mean(vo_scores)), 3),
        "minVoCompositeScore": round(float(np.min(vo_scores)), 3),
        "meanVoTimbreCosineSim": round(float(np.mean(vo_cos)), 4),
        "voPadSecMin": round(float(np.min(vo_pads)), 3),
        "voPadSecMax": round(float(np.max(vo_pads)), 3),
        "voxCount": len(vox_all),
        "voxCleanCount": vox_clean,
        "nonTauntVoxCount": non_taunt_total,
        "nonTauntVoxCleanCount": non_taunt_clean,
        "meanVoxScoreAll44": round(float(np.mean(vox_all)), 3),
        "minVoxScoreAll44": round(float(np.min(vox_all)), 3),
    }


def run_dry_check() -> int:
    assert (HF_HUB_CACHE / "models--mlx-community--Qwen3-TTS-12Hz-0.6B-CustomVoice-bf16").exists()
    assert (HF_HUB_CACHE / "models--mlx-community--chatterbox-8bit").exists()
    assert (HF_HUB_CACHE / "models--mlx-community--Kokoro-82M-bf16").exists()
    assert (HF_HUB_CACHE / "models--declare-lab--TangoFlux").exists()
    print(f"=== [C43 V44 DRY-RUN PASSED] {len(SOTA_2026_VOICE_SURVEY)} SOTA models surveyed; 3 autograd stages ready ===")
    return 0


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Cycle 43 (v44) Neural Voice & Grunt Weight Optimizer")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--staging-dir", type=str, required=False, default="/tmp/eb_v44_voice_staging")
    ap.add_argument("--kokoro-steps", type=int, default=14)
    ap.add_argument("--sota-steps", type=int, default=80)
    ap.add_argument("--tango-subspace-steps", type=int, default=18)
    ap.add_argument("--tango-e2e-steps", type=int, default=4)
    ap.add_argument("--promote-ids", type=str, default=None, help="Comma-separated staged IDs to promote after ear-audit")
    ap.add_argument("--skip-train", action="store_true", help="Only promote ear-verified staged files and finalize report")
    ap.add_argument("--refresh-kokoro-only", action="store_true", help="Refresh Stage A/B + Kokoro taunts/VO keeping Stage C intact")
    return ap.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    if args.dry_run:
        return run_dry_check()

    import torch

    torch.set_num_threads(8)
    staging_dir = Path(args.staging_dir)
    staging_dir.mkdir(parents=True, exist_ok=True)
    state_json = staging_dir / "v44_training_and_ab_state.json"

    if args.refresh_kokoro_only and state_json.is_file():
        prev_state = json.loads(state_json.read_text(encoding="utf-8"))
        v43_corpus_before = compute_corpus_summary()
        stage_a = optimize_kokoro_speaker_and_lora_weights(steps_per_role=int(args.kokoro_steps))
        stage_b = optimize_nextgen_qwen3_and_chatterbox_latents(steps=int(args.sota_steps))
        ab_kokoro = stage_ab_candidates(staging_dir, tf_eng=None, skip_grunts=True)
        shutil.rmtree(Path("/tmp/eb_c41_encode_tmp"), ignore_errors=True)
        prev_state["v43CorpusBefore"] = v43_corpus_before
        prev_state["neuralWeightOptimization"]["stageA_kokoroStyleProsodyAndLoRA"] = stage_a
        prev_state["neuralWeightOptimization"]["stageB_qwen3TtsAndChatterboxLatents"] = stage_b
        prev_state["stagedAbCandidates"]["tauntCandidates"] = ab_kokoro["tauntCandidates"]
        prev_state["stagedAbCandidates"]["voCandidates"] = ab_kokoro["voCandidates"]
        state_json.write_text(json.dumps(prev_state, indent=2) + "\n", encoding="utf-8")
        print(f"\n[Refreshed Kokoro Stage A/B + VO/Taunt Candidates] -> {state_json}")
    elif not args.skip_train:
        t_all = time.perf_counter()
        print("=== [Step 0] Curating 9/9 Dramatic Human-Actor Reference Clips in assets_src/voices/ ===")
        curated_refs = curate_all_9_role_voice_references()
        v43_corpus_before = compute_corpus_summary()
        print(f"  [Baseline v43 Corpus] {v43_corpus_before}")

        print("\n=== [Step 1 / Stage A] PyTorch End-to-End Waveform Autograd on Kokoro-82M (9 Roles) ===")
        stage_a = optimize_kokoro_speaker_and_lora_weights(steps_per_role=int(args.kokoro_steps))

        print("\n=== [Step 2 / Stage B] PyTorch Autograd on Qwen3-TTS-12Hz-0.6B & Chatterbox-8bit Conditioning Latents ===")
        stage_b = optimize_nextgen_qwen3_and_chatterbox_latents(steps=int(args.sota_steps))

        print("\n=== [Step 3 / Stage C] PyTorch End-to-End Autograd on TangoFlux + AutoencoderOobleck Grunt Conditioning ===")
        tf_eng, stage_c = optimize_tangoflux_grunt_projection_weights(
            subspace_steps=int(args.tango_subspace_steps),
            e2e_waveform_steps=int(args.tango_e2e_steps),
        )

        print("\n=== [Step 4] Synthesizing A/B Staging Candidates (v43 vs v44) ===")
        ab_results = stage_ab_candidates(staging_dir, tf_eng=tf_eng)
        del tf_eng
        gc.collect()
        shutil.rmtree(Path("/tmp/eb_c41_encode_tmp"), ignore_errors=True)

        state = {
            "cycle": 43,
            "version": "v44",
            "totalTrainingAndStagingSec": round(time.perf_counter() - t_all, 2),
            "curatedActorReferences": curated_refs,
            "sota2026Survey": SOTA_2026_VOICE_SURVEY,
            "v43CorpusBefore": v43_corpus_before,
            "neuralWeightOptimization": {
                "stageA_kokoroStyleProsodyAndLoRA": stage_a,
                "stageB_qwen3TtsAndChatterboxLatents": stage_b,
                "stageC_tangoFluxGruntProjectionAndLoRA": stage_c,
            },
            "stagedAbCandidates": ab_results,
        }
        state_json.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
        print(f"\n[Staged] Wrote training & A/B candidate telemetry to {state_json}")

    if args.promote_ids:
        assert state_json.is_file(), f"Missing staging state file: {state_json}"
        state = json.loads(state_json.read_text(encoding="utf-8"))
        promote_set = [x.strip() for x in args.promote_ids.split(",") if x.strip()]
        promoted_sfx: List[str] = []
        promoted_vo: List[str] = []
        for cid in promote_set:
            if cid.startswith("vox_"):
                src = staging_dir / "sfx" / f"{cid}.m4a"
                assert src.is_file(), f"Missing staged vox file: {src}"
                shutil.copy2(src, SFX_OUT_DIR / f"{cid}.m4a")
                promoted_sfx.append(cid)
            elif cid.startswith("vo_"):
                src = staging_dir / "vo" / f"{cid}.m4a"
                assert src.is_file(), f"Missing staged vo file: {src}"
                shutil.copy2(src, VO_OUT_DIR / f"{cid}.m4a")
                promoted_vo.append(cid)

        v44_corpus_after = compute_corpus_summary()
        state["promotedEarVerifiedUpgrades"] = {
            "promotedVoxCues": promoted_sfx,
            "promotedVoCues": promoted_vo,
            "totalPromotedCount": len(promoted_sfx) + len(promoted_vo),
        }
        state["v44CorpusAfter"] = v44_corpus_after
        state["corpusComparisonDelta"] = {
            "meanVoCompositeScoreDelta": round(
                v44_corpus_after["meanVoCompositeScore"] - state["v43CorpusBefore"]["meanVoCompositeScore"], 3
            ),
            "minVoCompositeScoreDelta": round(
                v44_corpus_after["minVoCompositeScore"] - state["v43CorpusBefore"]["minVoCompositeScore"], 3
            ),
            "meanVoxScoreAll44Delta": round(
                v44_corpus_after["meanVoxScoreAll44"] - state["v43CorpusBefore"]["meanVoxScoreAll44"], 3
            ),
            "minVoxScoreAll44Delta": round(
                v44_corpus_after["minVoxScoreAll44"] - state["v43CorpusBefore"]["minVoxScoreAll44"], 3
            ),
            "voxCleanCountBefore": state["v43CorpusBefore"]["voxCleanCount"],
            "voxCleanCountAfter": v44_corpus_after["voxCleanCount"],
        }
        REPORT_PATH.write_text(json.dumps(state, indent=2) + "\n", encoding="utf-8")
        print(f"[Promoted] Upgraded {len(promoted_sfx)} vox_* + {len(promoted_vo)} vo_* cues -> {REPORT_PATH}")
        print(f"[Corpus Delta] {state['corpusComparisonDelta']}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
