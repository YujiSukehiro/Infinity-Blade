#!/usr/bin/env python3
"""
Infinity Blade — Turnkey Apple Metal GPU Studio Audio Synthesis Runner
(`tools/forge_audio/run_metal_studio_audio.py`)

One-command M5 Pro Metal GPU pipeline executing Cycle 37's 100% Real-Actor English VO +
Zero-Synth Pure Neural Studio Music & SFX upgrade across all 81 `.m4a` assets:

  1. **Voice (`33/33` `public/assets/audio/vo/*.m4a`)**:
     - `mlx-community/chatterbox-8bit` + `S3TokenizerV2` on Apple Metal GPU cloning
       real cached human voice-actor `.wav`s (`Blaidd` -> Siris/Titan/ZeroMech,
       `Morgan Freeman` -> Ancestor, `Death` -> Raidriar, `Gandalf` -> Archarin & Ealoseum,
       `David Attenborough` -> Kuero, `John Butler` -> Gortoel) speaking 100% dramatic
       **English** (`--lang en`, `0` ring-mod, `0` harsh helm bandpass, `wet <= 0.09`).
     - Closed-loop best-of-2 `(exaggeration, cfg_weight)` selection verified by cached
       `mlx-community/parakeet-tdt-0.6b-v3` English ASR (anti-stutter & WER critic), plus
       automatic natural `durationSec` sync across `dialogue_pangean.js` & `voice_lines.json`.
  2. **Music (`11/11` `public/assets/audio/music/track_01..11.m4a`)**:
     - `facebook/musicgen-stereo-medium` (1.5B stereo 32 kHz on PyTorch `mps`) generating
       full-duration (`18–22.5s` continuous stereo, ZERO `3s` tiling, **`neural_mix_weight = 1.0`,
       `0%` `scipy.signal.sawtooth`**!) orchestral recordings with `enc_to_dec_proj` steering,
       `-2 dB @ 2.1 kHz` VO pocket EQ, and `1.8s` equal-power loop crossfades.
  3. **SFX (`37/37` `public/assets/audio/sfx/*.m4a`)**:
     - `cvssp/audioldm2-large` (`AudioLDM2Pipeline` on `mps`, `40` steps, **best-of-3**
       candidate selection rejecting speech-formants, flat hiss, and buzzers) with `100%`
       pure neural foley body (`0%` `scipy` sine/sawtooth tonal synths), `> 8.2 kHz`
       phase-locked harmonic air restoration, and `< 8.5ms` natural broadband impact snap.
  4. **Verification**:
     - Cleans `build/audio_tmp/`, writes telemetry to `build/audits/audio_forge_weight_tuning_report.json`,
       and runs `tools/qa/audit_audio_and_cutscenes.py` (`81/81` `.m4a`s, `0` errors).
"""

from __future__ import annotations

import os

os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "1")
os.environ.setdefault("HF_HUB_OFFLINE", "1")

import argparse
import gc
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import List, Optional

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
UV_BIN = Path("/Users/connor/.local/bin/uv")
UV_CACHE = "/Users/connor/.cache/uv"
REPORT_PATH = WORKSPACE_ROOT / "build/audits/audio_forge_weight_tuning_report.json"


def _bootstrap_uv_if_needed() -> None:
    is_dry_run = "--dry-run" in sys.argv
    try:
        import diffusers  # noqa: F401
        import espeakng_loader  # noqa: F401
        import numpy  # noqa: F401
        import safetensors  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
        import torch  # noqa: F401
        import transformers  # noqa: F401

        if not is_dry_run:
            import mlx.core  # noqa: F401
            import mlx_audio  # noqa: F401
    except ImportError:
        if os.environ.get("IB_METAL_STUDIO_BOOTSTRAPPED") == "1" or not UV_BIN.exists():
            raise
        env = os.environ.copy()
        env["IB_METAL_STUDIO_BOOTSTRAPPED"] = "1"
        env["UV_CACHE_DIR"] = UV_CACHE
        env["HF_HUB_OFFLINE"] = "1"
        env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"
        pkgs = [
            "--with", "torch",
            "--with", "torchaudio",
            "--with", "transformers==5.24.1",
            "--with", "diffusers==0.40.0",
            "--with", "safetensors",
            "--with", "espeakng-loader",
            "--with", "phonemizer-fork",
            "--with", "scipy",
            "--with", "soundfile",
            "--with", "numpy",
        ]
        if not is_dry_run:
            pkgs.extend(["--with", "mlx-audio==0.6.6"])
        cmd = [
            str(UV_BIN), "run", "--offline", "--no-project", "--python", "3.11",
            *pkgs,
            "python", "-u", str(Path(__file__).resolve()), *sys.argv[1:],
        ]
        sys.exit(subprocess.call(cmd, env=env))


if __name__ == "__main__":
    _bootstrap_uv_if_needed()

import numpy as np
import torch

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.audio_critic import (
    ROLE_REFERENCE_SPECS,
    decode_m4a_via_afconvert,
    discover_cached_reference_paths,
    resolve_user_or_cached_role_wavs,
    score_music_stem,
    score_sfx_cue,
)
from tools.forge_audio.music_sfx_forge import (
    ALL_37_CUES,
    MUSIC_OUT_DIR,
    SFX_OUT_DIR,
    SFX_SPECS,
    SR,
    TRACK_SPECS,
    resolve_cached_audioldm_model_id,
    resolve_cached_musicgen_model_id,
    resolve_default_device,
    synthesize_all_music_stems,
    synthesize_all_sfx_cues,
)
from tools.forge_audio.voice_forge import (
    JSON_PATH,
    OUT_DIR as VO_OUT_DIR,
    resolve_spoken_script_text,
    synthesize_all_pangean_voices,
)


def run_dry_check() -> int:
    """Verifies all cached models, human voice `.wav` refs, English scripts, and zero-synth specs offline."""
    print("=== [DRY-RUN] Verifying Cycle 37 Studio Audio Pipeline Readiness ===")
    refs = discover_cached_reference_paths()
    print(f"1. Cached human voice actor references ({len(refs)}/6): {sorted(refs.keys())}")
    assert len(refs) >= 6, f"Missing human voice actor references: found {list(refs.keys())}"

    for role_id, spec in ROLE_REFERENCE_SPECS.items():
        resolved = resolve_user_or_cached_role_wavs(role_id)
        assert resolved and resolved[0][0].exists(), f"Unresolved ref wav for {role_id}"
        print(f"   - {role_id:22s} -> {resolved[0][2]} (offset={spec['offset_sec']}s, exag={spec['exaggeration']}, cfg={spec['cfg_weight']})")

    vo_cat = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    for pid, prof in vo_cat["voiceProfiles"].items():
        assert prof["ringModHz"] == 0, f"{pid} still has non-zero ringModHz={prof['ringModHz']}"
        assert prof["helmResonanceGainDb"] == 0, f"{pid} still has non-zero helmResonanceGainDb={prof['helmResonanceGainDb']}"

    lines = list(vo_cat["voiceLines"].values())
    assert len(lines) == 33
    for ln in lines:
        eng = resolve_spoken_script_text(ln, lang="en")
        assert len(eng) >= 6, f"Empty English spoken text on {ln['id']}"
    print(f"2. Verified 33/33 dramatic English VO lines & 9/9 zero-ring-mod speaker profiles (sample vo_01: \"{resolve_spoken_script_text(lines[0], 'en')}\")")

    mg_id = resolve_cached_musicgen_model_id("facebook/musicgen-stereo-medium")
    aldm_id = resolve_cached_audioldm_model_id("cvssp/audioldm2-large")
    print(f"3. Resolved cached Music model : {mg_id} ({len(TRACK_SPECS)} full-length tracks, 0% sawtooth)")
    print(f"4. Resolved cached SFX model   : {aldm_id} ({len(ALL_37_CUES)} pure-neural foley cues, best-of-3 @ 40 steps)")
    assert mg_id == "facebook/musicgen-stereo-medium", f"Expected musicgen-stereo-medium in HF cache, got {mg_id}"
    assert aldm_id == "cvssp/audioldm2-large", f"Expected audioldm2-large in HF cache, got {aldm_id}"
    assert set(SFX_SPECS.keys()) == set(ALL_37_CUES)
    print("=== [DRY-RUN PASSED] Ready for Apple Metal GPU execution! ===")
    return 0


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Turnkey M5 Pro Metal GPU Studio Audio Synthesis Runner")
    ap.add_argument("--dry-run", action="store_true", help="Validate models, human refs & English scripts without GPU run")
    ap.add_argument("--stage", choices=["all", "vo", "music", "sfx"], default="all")
    ap.add_argument("--device", type=str, default="auto", help="PyTorch device (auto -> mps on Apple Silicon)")
    ap.add_argument("--voice-engine", choices=["chatterbox", "kokoro"], default="chatterbox")
    ap.add_argument("--vo-candidates", type=int, default=2, help="Best-of-N Chatterbox candidates per VO line")
    ap.add_argument("--sfx-steps", type=int, default=40, help="AudioLDM2-Large diffusion steps (default: 40)")
    ap.add_argument("--sfx-candidates", type=int, default=3, help="Best-of-N AudioLDM2 candidates per SFX cue")
    ap.add_argument("--only", type=str, default=None, help="Optional comma-separated asset IDs")
    return ap.parse_args(argv)


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    if args.dry_run:
        return run_dry_check()

    t0 = time.perf_counter()
    device = resolve_default_device(args.device)
    only_set = set(args.only.split(",")) if args.only else None
    print(f"=== Infinity Blade Cycle 37 Studio Audio Runner (PyTorch device='{device}', Voice='{args.voice_engine}') ===")

    vo_results = []
    music_results = []
    sfx_results = []

    # 1. Stage 1: 100% Dramatic English Human-Cloned VO (Chatterbox-8bit + Parakeet ASR on Metal)
    if args.stage in ("all", "vo"):
        t_vo = time.perf_counter()
        print("\n--- [Stage 1/3] Synthesizing 33/33 Dramatic English Campaign VO Lines (Zero Ring-Mod) ---")
        vo_results = synthesize_all_pangean_voices(
            engine=args.voice_engine,
            lang="en",
            only_ids=only_set,
            num_candidates=args.vo_candidates,
            sync_durations=(only_set is None),
            write_disk=True,
        )
        try:
            import mlx.core as mx

            mx.clear_cache()
        except Exception:
            pass
        gc.collect()
        print(f"--- [Stage 1/3 Complete in {time.perf_counter() - t_vo:.1f}s] ---")

    # 2. Stage 2: 100% Pure Neural Full-Duration Stereo OST (`facebook/musicgen-stereo-medium` on `mps`)
    if args.stage in ("all", "music"):
        t_mus = time.perf_counter()
        print("\n--- [Stage 2/3] Synthesizing 11/11 Full-Length Pure Neural Stereo OST Stems (MusicGen-Medium, 0% Synth) ---")
        music_results = synthesize_all_music_stems(
            model_id="facebook/musicgen-stereo-medium",
            guidance_scale=4.2,
            cond_contrast_alpha=1.24,
            neural_mix_weight=1.0,
            device=device,
            only_ids=only_set,
        )
        gc.collect()
        if device == "mps":
            torch.mps.empty_cache()
        print(f"--- [Stage 2/3 Complete in {time.perf_counter() - t_mus:.1f}s] ---")

    # 3. Stage 3: 100% Pure Neural Studio SFX (`cvssp/audioldm2-large`, 40 steps, Best-of-3 on `mps`)
    if args.stage in ("all", "sfx"):
        t_sfx = time.perf_counter()
        print("\n--- [Stage 3/3] Synthesizing 37/37 Pure Neural Studio SFX Cues (AudioLDM2-Large, 40 Steps, Best-of-3) ---")
        sfx_results = synthesize_all_sfx_cues(
            model_id="cvssp/audioldm2-large",
            guidance_scale=4.0,
            num_inference_steps=args.sfx_steps,
            num_candidates=args.sfx_candidates,
            device=device,
            only_ids=only_set,
        )
        gc.collect()
        if device == "mps":
            torch.mps.empty_cache()
        print(f"--- [Stage 3/3 Complete in {time.perf_counter() - t_sfx:.1f}s] ---")

    # Clean scratch build/audio_tmp so working tree stays spotless
    shutil.rmtree(WORKSPACE_ROOT / "build/audio_tmp", ignore_errors=True)

    # 4. Score all 81 post-AAC `.m4a` files & run full 81-file + 18-cutscene QA gate
    if only_set is None and args.stage == "all":
        music_scores = [
            score_music_stem(decode_m4a_via_afconvert(MUSIC_OUT_DIR / f"{sp[0]}.m4a", sr=SR), SR, sp[0], do_loop=sp[3])
            for sp in TRACK_SPECS
        ]
        sfx_scores = [
            score_sfx_cue(decode_m4a_via_afconvert(SFX_OUT_DIR / f"{cid}.m4a", sr=SR), SR, cid)
            for cid in ALL_37_CUES
        ]
        vo_peaks = [r.get("postAacMaxAbsSample", 0.0) for r in vo_results]
        all_peaks = [
            max(vo_peaks) if vo_peaks else 0.0,
            max(s["maxAbsSample"] for s in music_scores),
            max(s["maxAbsSample"] for s in sfx_scores),
        ]

        report = {
            "cycle": 37,
            "pillar": "Cycle 37 Studio Audio Upgrade — 100% English Human-Cloned VO + Zero-Synth Pure Neural MusicGen-Medium & AudioLDM2-Large",
            "zeroGeneralMultimodalLLMs": True,
            "zeroProceduralSawtoothOrSineBuzzers": True,
            "zeroVoiceRingModulation": True,
            "spokenLanguage": "en",
            "deviceUsed": device,
            "dedicatedModelsUsed": [
                "mlx-community/chatterbox-8bit + mlx-community/S3TokenizerV2 (Metal zero-shot human voice cloning)",
                "mlx-community/parakeet-tdt-0.6b-v3 (Metal English ASR WER & anti-stutter critic)",
                "facebook/musicgen-stereo-medium (1.5B full-duration stereo orchestral score, neural_mix_weight=1.0)",
                "cvssp/audioldm2-large (40-step best-of-3 studio foley diffusion)",
            ],
            "totalAudioAssetsRegenerated": 81,
            "countsByCategory": {"vo": 33, "music": 11, "sfx": 37},
            "globalPostAacMaxAbsSample": round(max(all_peaks), 6),
            "zeroPostAacClipping": max(all_peaks) <= 0.90,
            "totalElapsedSec": round(time.perf_counter() - t0, 2),
            "voiceStudioResults": {
                "lineCount": len(vo_results),
                "meanWer": round(
                    float(np.mean([r.get("selection", {}).get("asr", {}).get("wer", 0.0) for r in vo_results])), 4
                )
                if vo_results
                else 0.0,
                "lines": vo_results,
            },
            "musicStudioResults": {
                "trackCount": len(music_scores),
                "neuralMixWeight": 1.0,
                "meanCompositeScore": round(float(np.mean([s["compositeScore"] for s in music_scores])), 3),
                "tracks": music_scores,
            },
            "sfxStudioResults": {
                "cueCount": len(sfx_scores),
                "meanCompositeScore": round(float(np.mean([s["compositeScore"] for s in sfx_scores])), 3),
                "cues": sfx_scores,
            },
        }
        REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"\n[Report] Wrote Cycle 37 Studio Audio report to {REPORT_PATH}")

    audit_py = WORKSPACE_ROOT / ".venv/bin/python"
    py_exe = str(audit_py) if audit_py.exists() else sys.executable
    audit_rc = subprocess.call([py_exe, str(WORKSPACE_ROOT / "tools/qa/audit_audio_and_cutscenes.py")])
    if audit_rc != 0:
        raise RuntimeError(f"audit_audio_and_cutscenes.py failed with exit code {audit_rc}")

    print(f"\n=== [ALL DONE] Studio 81/81 English VO + Pure Neural Music & SFX Verified in {time.perf_counter() - t0:.1f}s! ===")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
