#!/usr/bin/env python3
"""
Infinity Blade — Closed-Loop Model Weight-Tuning & Studio Audio Benchmark (`tools/forge_audio/weight_tuner.py`)

Updated for Cycle 37:
  - Uses dramatic English spoken script (`--lang en`) + zero-ring-mod natural studio EQ
  - Delegates full M5 Pro Metal GPU synthesis (`Chatterbox-8bit` + `MusicGen-Stereo-Medium` +
    `AudioLDM2-Large`) to `tools/forge_audio/run_metal_studio_audio.py`, while preserving
    `optimize_kokoro_speaker_weights()` for offline CPU Kokoro-82M split-style tuning.
"""

from __future__ import annotations

import copy
import json
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import safetensors.torch as st
import torch

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.audio_critic import (
    ROLE_REFERENCE_SPECS,
    VoiceAcousticProfile,
    blend_voice_profiles,
    extract_voice_acoustic_profile,
    load_audio_mono,
    resolve_user_or_cached_role_wavs,
    score_vo_clip,
)
from tools.forge_audio.voice_forge import (
    MODEL_SR,
    OUT_SR,
    SPEAKER_NEURAL_RECIPES,
    TUNED_META_CACHE,
    TUNED_WEIGHTS_CACHE,
    UNTUNED_BASELINE_RECIPES,
    apply_dark_fantasy_dsp,
    broadcast_master_vo,
    build_split_style_voice_pack,
    load_kokoro_model_and_voices,
    phonemize_pangean_lines,
)


def extract_all_role_target_profiles() -> Tuple[Dict[str, VoiceAcousticProfile], Dict[str, dict]]:
    role_targets: Dict[str, VoiceAcousticProfile] = {}
    role_provenance: Dict[str, dict] = {}
    for role_id, spec in ROLE_REFERENCE_SPECS.items():
        offset_sec = float(spec.get("offset_sec", 0.0))
        resolved = resolve_user_or_cached_role_wavs(role_id)
        weighted_profs: List[Tuple[VoiceAcousticProfile, float]] = []
        sources_meta = []
        for path, w, label in resolved:
            wav, sr = load_audio_mono(path, target_sr=MODEL_SR, max_sec=10.0, offset_sec=offset_sec)
            prof = extract_voice_acoustic_profile(wav, sr, source_id=label)
            weighted_profs.append((prof, w))
            sources_meta.append(
                {
                    "label": label,
                    "offsetSec": offset_sec,
                    "weight": round(w, 3),
                    "f0MedianHz": prof.f0_median_hz,
                    "hnrDb": prof.hnr_db,
                }
            )
        target_prof = blend_voice_profiles(weighted_profs, role_id=role_id, target_f0_override=spec["target_f0_hz"])
        role_targets[role_id] = target_prof
        role_provenance[role_id] = {
            "dropInFolder": f"assets_src/voices/{spec['folder']}/",
            "referenceSources": sources_meta,
            "targetF0Hz": target_prof.f0_median_hz,
        }
    return role_targets, role_provenance


def compute_dark_baritone_manifold_direction(raw_voices: Dict[str, torch.Tensor]) -> torch.Tensor:
    deep_keys = [k for k in ("am_onyx", "am_fenrir", "bm_george", "bm_daniel") if k in raw_voices]
    bright_keys = [k for k in ("am_puck", "am_echo", "am_liam") if k in raw_voices]
    deep_mean = torch.stack([raw_voices[k][:, :, :128] for k in deep_keys], dim=0).mean(dim=0)
    bright_mean = torch.stack([raw_voices[k][:, :, :128] for k in bright_keys], dim=0).mean(dim=0)
    diff = deep_mean - bright_mean
    avg_norm = deep_mean.norm(dim=-1, keepdim=True).clamp(min=1e-6)
    diff_norm = diff.norm(dim=-1, keepdim=True).clamp(min=1e-6)
    return diff * (avg_norm / diff_norm)


def optimize_kokoro_speaker_weights(
    model=None,
    raw_voices: Optional[Dict[str, torch.Tensor]] = None,
    role_targets: Optional[Dict[str, VoiceAcousticProfile]] = None,
    save_cache: bool = True,
) -> Tuple[Dict[str, torch.Tensor], Dict[str, dict], Dict[str, dict]]:
    if model is None or raw_voices is None:
        model, raw_voices = load_kokoro_model_and_voices()
    if role_targets is None:
        role_targets, _ = extract_all_role_target_profiles()

    baritone_dir = compute_dark_baritone_manifold_direction(raw_voices)
    probe_ipa = phonemize_pangean_lines(["Father, I will avenge you. Today your reign ends!"], language="en-gb")[0]

    tuned_packs: Dict[str, torch.Tensor] = {}
    tuned_recipes: Dict[str, dict] = {}
    per_role_search_log: Dict[str, dict] = {}

    for role_id, base_rec in SPEAKER_NEURAL_RECIPES.items():
        target_prof = role_targets[role_id]
        untuned_rec = UNTUNED_BASELINE_RECIPES[role_id]
        untuned_pack = build_split_style_voice_pack(raw_voices, untuned_rec)
        w_un = model.synthesize_ipa(probe_ipa, untuned_pack, speed=untuned_rec["speed"], f0_scale=1.0, seed=777)
        st_un = apply_dark_fantasy_dsp(w_un, untuned_rec)
        base_metrics = score_vo_clip((st_un / max(float(np.max(np.abs(st_un))), 1e-6) * 0.45).astype(np.float32), OUT_SR, target_prof)

        best_score = -1.0
        best_rec = copy.deepcopy(base_rec)
        best_pack = build_split_style_voice_pack(raw_voices, base_rec, baritone_timbre_dir=baritone_dir)
        best_metrics = base_metrics

        for alpha in (0.0, 0.14, 0.28):
            for f0_m in (0.95, 1.00, 1.05):
                cand_rec = copy.deepcopy(base_rec)
                cand_rec["timbre_dir_alpha"] = alpha
                cand_rec["f0_scale"] = round(float(np.clip(base_rec["f0_scale"] * f0_m, 0.70, 1.05)), 4)
                cand_pack = build_split_style_voice_pack(raw_voices, cand_rec, baritone_timbre_dir=baritone_dir)
                wav_24k = model.synthesize_ipa(
                    probe_ipa,
                    cand_pack,
                    speed=cand_rec["speed"],
                    f0_scale=cand_rec["f0_scale"],
                    f0_bias_hz=cand_rec["f0_bias_hz"],
                    n_gain=cand_rec["n_gain"],
                    n_bias=cand_rec["n_bias"],
                    seed=777,
                )
                mast = broadcast_master_vo(apply_dark_fantasy_dsp(wav_24k, cand_rec), target_active_rms_db=-15.0, sr=OUT_SR)
                m = score_vo_clip(mast, OUT_SR, target_prof)
                if m["compositeScore"] > best_score:
                    best_score = m["compositeScore"]
                    best_rec = cand_rec
                    best_pack = cand_pack
                    best_metrics = m

        tuned_packs[role_id] = best_pack
        tuned_recipes[role_id] = best_rec
        per_role_search_log[role_id] = {
            "baselineScore": base_metrics["compositeScore"],
            "tunedScore": best_metrics["compositeScore"],
        }

    if save_cache:
        st.save_file(tuned_packs, str(TUNED_WEIGHTS_CACHE))
        TUNED_META_CACHE.write_text(json.dumps({"tunedRecipes": tuned_recipes, "searchLog": per_role_search_log}, indent=2) + "\n", encoding="utf-8")

    return tuned_packs, tuned_recipes, per_role_search_log


def main() -> int:
    runner = WORKSPACE_ROOT / "tools/forge_audio/run_metal_studio_audio.py"
    return subprocess.call([sys.executable, str(runner), *sys.argv[1:]])


if __name__ == "__main__":
    raise SystemExit(main())
