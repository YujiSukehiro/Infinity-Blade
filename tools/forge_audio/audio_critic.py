#!/usr/bin/env python3
"""
Infinity Blade — Dedicated Audio Critic, ASR Anti-Stutter & Pure-Neural Foley Scorer
(`tools/forge_audio/audio_critic.py`)

Cycle 37 Studio Upgrades:
  1. Maps all 9 canonical roles to distinct cached human voice-actor `.wav` references:
     - `SIRIS_DESCENDANT` -> `Blaidd` (Elden Ring)
     - `PROLOGUE_ANCESTOR` -> `Morgan Freeman`
     - `RAIDRIAR_GOD_KING` -> `Death` (Puss in Boots)
     - `ARCHARIN_BLOOD_SLAVE` -> `Gandalf` (0..10s segment)
     - `EALOSEUM_KING` -> `Gandalf` (20..30s deeper segment)
     - `KUERO_KING` -> `David Attenborough`
     - `GORTOEL_GIANT` -> `John Butler`
     - `ZERO_MECH_SYNTH` -> `Blaidd` (clean dual-doubled human English, 0 ring-mod)
     - `TITAN_KNIGHT_TAUNT` -> `Blaidd`
  2. `EnglishASRCritic`: Runs cached `mlx-community/parakeet-tdt-0.6b-v3` on Apple Metal GPU
     (or `openai/whisper-tiny.en` if present) + acoustic syllable-cadence checks to reject
     TTS stutters, word drops, or runaway hallucinations during `Chatterbox` best-of-N cloning.
  3. `score_pure_neural_sfx_candidate`: Scores `AudioLDM2-Large` best-of-3 candidates,
     penalizing phantom speech-formant modulation, flat stationary hiss, and tonal buzzers.
"""

from __future__ import annotations

import glob
import inspect
import math
import os
import re
import subprocess
import tempfile
import zipfile
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import soundfile as sf
from scipy import signal

WORKSPACE_ROOT = Path("/Users/connor/Coding/Personal/Games/Infinity Blade")
HF_HUB_CACHE = Path("/Users/connor/.cache/huggingface/hub")
FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"
AFCONVERT_BIN = "/usr/bin/afconvert"

# Canonical Cycle 37 role -> human voice actor `.wav` mapping
ROLE_REFERENCE_SPECS: Dict[str, dict] = {
    "SIRIS_DESCENDANT": {
        "folder": "siris",
        "refs": [("blaidd", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 116.0,
        "f0_iqr_target_hz": 24.0,
        "exaggeration": 0.42,
        "cfg_weight": 0.55,
    },
    "PROLOGUE_ANCESTOR": {
        "folder": "father",
        "refs": [("morgan_freeman", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 112.0,
        "f0_iqr_target_hz": 22.0,
        "exaggeration": 0.44,
        "cfg_weight": 0.56,
    },
    "RAIDRIAR_GOD_KING": {
        "folder": "raidriar",
        "refs": [("death", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 88.0,
        "f0_iqr_target_hz": 20.0,
        "exaggeration": 0.46,
        "cfg_weight": 0.58,
    },
    "ARCHARIN_BLOOD_SLAVE": {
        "folder": "worker",
        "refs": [("gandalf", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 102.0,
        "f0_iqr_target_hz": 22.0,
        "exaggeration": 0.40,
        "cfg_weight": 0.55,
    },
    "EALOSEUM_KING": {
        "folder": "ealoseum",
        "refs": [("gandalf", 1.0)],
        "offset_sec": 20.0,
        "target_f0_hz": 92.0,
        "f0_iqr_target_hz": 20.0,
        "exaggeration": 0.44,
        "cfg_weight": 0.58,
    },
    "KUERO_KING": {
        "folder": "kuero",
        "refs": [("attenborough", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 110.0,
        "f0_iqr_target_hz": 22.0,
        "exaggeration": 0.38,
        "cfg_weight": 0.54,
    },
    "GORTOEL_GIANT": {
        "folder": "gortoel",
        "refs": [("john_butler", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 84.0,
        "f0_iqr_target_hz": 18.0,
        "exaggeration": 0.50,
        "cfg_weight": 0.56,
    },
    "ZERO_MECH_SYNTH": {
        "folder": "zero_mech",
        "refs": [("blaidd", 1.0)],
        "offset_sec": 0.0,
        "target_f0_hz": 106.0,
        "f0_iqr_target_hz": 16.0,
        "exaggeration": 0.28,
        "cfg_weight": 0.62,
    },
    "TITAN_KNIGHT_TAUNT": {
        "folder": "titan",
        "refs": [("blaidd", 0.75), ("death", 0.25)],
        "offset_sec": 0.0,
        "target_f0_hz": 102.0,
        "f0_iqr_target_hz": 22.0,
        "exaggeration": 0.48,
        "cfg_weight": 0.55,
    },
}


@dataclass
class VoiceAcousticProfile:
    source_id: str
    f0_median_hz: float
    f0_iqr_hz: float
    voiced_fraction: float
    hnr_db: float
    spectral_tilt_db_per_oct: float
    band_db_4: List[float]
    timbre_vec_24: List[float]
    syllables_per_sec: float
    duration_sec: float

    def to_dict(self) -> dict:
        return asdict(self)


def discover_cached_reference_paths() -> Dict[str, Path]:
    patterns = {
        "blaidd": "models--drewThomasson--Blaidd_Elden_Ring_xtts_fineTune/snapshots/*/ref.wav",
        "death": "models--drewThomasson--death_from_puss_and_boots_xtts/snapshots/*/V2_Denoised_BEST/ref.wav",
        "morgan_freeman": "models--drewThomasson--Morgan_freeman_xtts_model/snapshots/*/7_epoches/ref.wav",
        "john_butler": "models--drewThomasson--xtts-finetune-John-Butler-Author-ASMR-voice/snapshots/*/ref*.wav",
        "attenborough": "models--drewThomasson--xtts_David_Attenborough_fine_tune/snapshots/*/ref.wav",
        "gandalf": "datasets--tino1008--Gandalfvoz/snapshots/*/gandalf.zip",
    }
    found: Dict[str, Path] = {}
    for key, pat in patterns.items():
        matches = sorted(glob.glob(str(HF_HUB_CACHE / pat)))
        if matches:
            found[key] = Path(matches[0])
    return found


def resolve_user_or_cached_role_wavs(
    speaker_profile_id: str,
    voices_root: Path = WORKSPACE_ROOT / "assets_src" / "voices",
    explicit_ref: Optional[Path] = None,
) -> List[Tuple[Path, float, str]]:
    if explicit_ref is not None and Path(explicit_ref).exists():
        p = Path(explicit_ref)
        return [(p, 1.0, f"custom:{p.name}")]

    spec = ROLE_REFERENCE_SPECS.get(speaker_profile_id, ROLE_REFERENCE_SPECS["SIRIS_DESCENDANT"])
    role_dir = voices_root / spec["folder"]
    if role_dir.is_dir():
        custom_files = sorted(
            p
            for p in role_dir.iterdir()
            if p.is_file() and p.suffix.lower() in {".wav", ".mp3", ".flac", ".m4a", ".ogg"}
        )
        if custom_files:
            w = 1.0 / len(custom_files)
            return [(p, w, f"user:{spec['folder']}/{p.name}") for p in custom_files]

    cached = discover_cached_reference_paths()
    resolved: List[Tuple[Path, float, str]] = []
    for ref_key, weight in spec["refs"]:
        if ref_key in cached:
            resolved.append((cached[ref_key], float(weight), f"cached:{ref_key}"))
    return resolved


def load_audio_mono(
    path: Path,
    target_sr: int = 24000,
    max_sec: float = 12.0,
    offset_sec: float = 0.0,
) -> Tuple[np.ndarray, int]:
    """Load `.wav`, `.mp3`, `.m4a`, or `.zip` cleanly to mono float64 with optional offset."""
    path = Path(path)
    if path.suffix.lower() == ".zip":
        with tempfile.TemporaryDirectory() as td:
            with zipfile.ZipFile(path, "r") as zf:
                audio_members = [
                    m for m in zf.namelist() if Path(m).suffix.lower() in {".wav", ".mp3", ".flac", ".m4a"}
                ]
                if not audio_members:
                    raise FileNotFoundError(f"No audio files inside zip {path}")
                zf.extract(audio_members[0], td)
                extracted = Path(td) / audio_members[0]
                out_wav = Path(td) / "decoded.wav"
                cmd = [FFMPEG_BIN, "-y", "-loglevel", "error"]
                if offset_sec > 0.0:
                    cmd.extend(["-ss", str(offset_sec)])
                cmd.extend([
                    "-t", str(max_sec),
                    "-i", str(extracted),
                    "-ar", str(target_sr),
                    "-ac", "1",
                    str(out_wav),
                ])
                subprocess.run(cmd, check=True)
                wav, sr = sf.read(str(out_wav), dtype="float64")
                return wav[: int(max_sec * sr)], sr

    if path.suffix.lower() in {".mp3", ".m4a"}:
        with tempfile.TemporaryDirectory() as td:
            out_wav = Path(td) / "decoded.wav"
            cmd = [FFMPEG_BIN, "-y", "-loglevel", "error"]
            if offset_sec > 0.0:
                cmd.extend(["-ss", str(offset_sec)])
            cmd.extend([
                "-t", str(max_sec),
                "-i", str(path),
                "-ar", str(target_sr),
                "-ac", "1",
                str(out_wav),
            ])
            subprocess.run(cmd, check=True)
            wav, sr = sf.read(str(out_wav), dtype="float64")
            return wav[: int(max_sec * sr)], sr

    wav, sr = sf.read(str(path), dtype="float64")
    if wav.ndim > 1:
        wav = np.mean(wav, axis=1)
    start_idx = int(max(0.0, offset_sec) * sr)
    if start_idx < len(wav) - int(1.0 * sr):
        wav = wav[start_idx:]
    wav = wav[: int(max_sec * sr)]
    if sr != target_sr:
        gcd = math.gcd(int(target_sr), int(sr))
        wav = signal.resample_poly(wav, target_sr // gcd, sr // gcd)
        sr = target_sr
    return wav, sr


def _mel_filterbank(sr: int, n_fft: int, n_mels: int = 24, fmin: float = 70.0, fmax: float = 7600.0) -> np.ndarray:
    def hz_to_mel(f):
        return 2595.0 * np.log10(1.0 + f / 700.0)

    def mel_to_hz(m):
        return 700.0 * (10.0 ** (m / 2595.0) - 1.0)

    fmax = min(fmax, sr * 0.48)
    mels = np.linspace(hz_to_mel(fmin), hz_to_mel(fmax), n_mels + 2)
    hz = mel_to_hz(mels)
    bins = np.floor((n_fft + 1) * hz / sr).astype(int)
    fb = np.zeros((n_mels, n_fft // 2 + 1), dtype=np.float64)
    for m in range(1, n_mels + 1):
        left, center, right = bins[m - 1], bins[m], bins[m + 1]
        if center <= left:
            center = left + 1
        if right <= center:
            right = center + 1
        right = min(right, n_fft // 2)
        for k in range(left, min(center, n_fft // 2 + 1)):
            fb[m - 1, k] = (k - left) / max(1, center - left)
        for k in range(center, min(right, n_fft // 2 + 1)):
            fb[m - 1, k] = (right - k) / max(1, right - center)
    fb /= np.maximum(np.sum(fb, axis=1, keepdims=True), 1e-9)
    return fb


def extract_voice_acoustic_profile(wav: np.ndarray, sr: int, source_id: str = "sample") -> VoiceAcousticProfile:
    mono = np.asarray(wav, dtype=np.float64)
    if mono.ndim > 1:
        mono = np.mean(mono, axis=1)
    mono = mono - np.mean(mono)
    peak = float(np.max(np.abs(mono)))
    if peak > 1e-9:
        mono = mono / peak

    dur_sec = len(mono) / float(sr)
    if len(mono) < int(0.08 * sr):
        return VoiceAcousticProfile(
            source_id=source_id,
            f0_median_hz=110.0,
            f0_iqr_hz=15.0,
            voiced_fraction=0.0,
            hnr_db=0.0,
            spectral_tilt_db_per_oct=-6.0,
            band_db_4=[0.0, 0.0, 0.0, 0.0],
            timbre_vec_24=[0.0] * 24,
            syllables_per_sec=3.5,
            duration_sec=dur_sec,
        )

    win_len = int(0.040 * sr)
    hop_len = int(0.015 * sr)
    min_lag = max(2, int(sr / 320.0))
    max_lag = min(win_len - 2, int(sr / 45.0))

    sos_f0 = signal.butter(3, min(900.0, sr * 0.42) / (sr * 0.5), btype="low", output="sos")
    glottal_sig = signal.sosfiltfilt(sos_f0, mono)

    f0_vals: List[float] = []
    hnr_vals: List[float] = []
    n_frames = max(1, (len(mono) - win_len) // hop_len + 1)
    frame_rms_all = []
    frames_raw = []
    for i in range(n_frames):
        s0 = i * hop_len
        fr = mono[s0 : s0 + win_len]
        if len(fr) < win_len:
            fr = np.pad(fr, (0, win_len - len(fr)))
        frames_raw.append((s0, fr))
        frame_rms_all.append(float(np.sqrt(np.mean(fr * fr) + 1e-16)))

    rms_gate = max(1e-3, float(np.max(frame_rms_all)) * 0.14)
    hann = np.hanning(win_len)

    for (s0, fr), f_rms in zip(frames_raw, frame_rms_all):
        if f_rms < rms_gate:
            continue
        g_fr = glottal_sig[s0 : s0 + win_len]
        if len(g_fr) < win_len:
            g_fr = np.pad(g_fr, (0, win_len - len(g_fr)))
        w_fr = (g_fr - np.mean(g_fr)) * hann
        if float(np.sum(w_fr * w_fr)) < 1e-12:
            continue
        nfft_ac = 1 << (2 * win_len - 1).bit_length()
        spec_ac = np.fft.rfft(w_fr, n=nfft_ac)
        acf = np.fft.irfft(spec_ac * np.conj(spec_ac), n=nfft_ac)[:win_len]
        acf /= max(acf[0], 1e-12)

        w_full = (fr - np.mean(fr)) * hann
        spec_full = np.fft.rfft(w_full, n=nfft_ac)
        acf_full = np.fft.irfft(spec_full * np.conj(spec_full), n=nfft_ac)[:win_len]
        acf_full /= max(acf_full[0], 1e-12)

        seg = acf[min_lag : max_lag + 1]
        if len(seg) < 3:
            continue
        pk_lag = min_lag + int(np.argmax(seg))
        if float(acf[pk_lag]) >= 0.34:
            if 0 < pk_lag < win_len - 1:
                y0, y1, y2 = acf[pk_lag - 1], acf[pk_lag], acf[pk_lag + 1]
                denom = y0 - 2.0 * y1 + y2
                delta = float(np.clip(0.5 * (y0 - y2) / denom if abs(denom) > 1e-9 else 0.0, -0.5, 0.5))
            else:
                delta = 0.0
            f0_hz = float(sr) / max(1.0, pk_lag + delta)
            if 45.0 <= f0_hz <= 320.0:
                f0_vals.append(f0_hz)
                r_full = float(np.clip(acf_full[pk_lag], 0.05, 0.995))
                hnr_vals.append(10.0 * math.log10(r_full / (1.0 - r_full)))

    active_count = max(1, sum(1 for r in frame_rms_all if r >= rms_gate))
    voiced_fraction = len(f0_vals) / float(active_count)
    if f0_vals:
        f0_arr = np.array(f0_vals, dtype=np.float64)
        f0_med = float(np.median(f0_arr))
        f0_iqr = float(np.percentile(f0_arr, 75) - np.percentile(f0_arr, 25))
        hnr_med = float(np.median(hnr_vals))
    else:
        f0_med, f0_iqr, hnr_med = 110.0, 18.0, 6.0

    n_fft = 1024 if sr <= 24000 else 2048
    f_bins, _, zxx = signal.stft(mono, fs=sr, nperseg=n_fft, noverlap=n_fft // 2)
    mag_sq = np.abs(zxx) ** 2
    frame_pow = np.mean(mag_sq, axis=0)
    pow_gate = max(1e-10, float(np.max(frame_pow)) * 0.03)
    active_spec = np.mean(mag_sq[:, frame_pow >= pow_gate], axis=1) if np.any(frame_pow >= pow_gate) else np.mean(mag_sq, axis=1)

    bands = [(80.0, 300.0), (300.0, 1000.0), (1000.0, 2800.0), (2800.0, 6500.0)]
    raw_band_db = []
    for f_lo, f_hi in bands:
        mask = (f_bins >= f_lo) & (f_bins < min(f_hi, sr * 0.48))
        b_pow = float(np.mean(active_spec[mask])) if np.any(mask) else 1e-12
        raw_band_db.append(10.0 * math.log10(max(b_pow, 1e-16)))
    mean_band = float(np.mean(raw_band_db))
    band_db_4 = [round(b - mean_band, 4) for b in raw_band_db]

    tilt_mask = (f_bins >= 100.0) & (f_bins <= min(5000.0, sr * 0.45))
    if np.sum(tilt_mask) >= 4:
        slope, _ = np.polyfit(np.log2(f_bins[tilt_mask]), 10.0 * np.log10(np.maximum(active_spec[tilt_mask], 1e-16)), 1)
        tilt_db_oct = float(slope)
    else:
        tilt_db_oct = -6.0

    fb = _mel_filterbank(sr, n_fft, n_mels=24)
    log_mel = np.log10(np.maximum(fb @ active_spec, 1e-14))
    log_mel = log_mel - np.mean(log_mel)
    norm = float(np.linalg.norm(log_mel))
    timbre_vec = (log_mel / norm if norm > 1e-9 else log_mel).tolist()

    env_sr = 100
    env_hop = max(1, sr // env_sr)
    abs_env = np.abs(mono)
    n_env = len(abs_env) // env_hop
    if n_env >= 16:
        env_100 = np.mean(abs_env[: n_env * env_hop].reshape(n_env, env_hop), axis=1)
        sos_syl = signal.butter(2, [2.0 / (env_sr * 0.5), 10.0 / (env_sr * 0.5)], btype="band", output="sos")
        syl_wave = signal.sosfiltfilt(sos_syl, env_100)
        peaks, _ = signal.find_peaks(syl_wave, distance=int(0.11 * env_sr), height=max(1e-4, float(np.std(syl_wave)) * 0.35))
        syl_rate = float(len(peaks)) / max(0.35, active_count * (hop_len / float(sr)))
    else:
        syl_rate = 3.6

    return VoiceAcousticProfile(
        source_id=source_id,
        f0_median_hz=round(f0_med, 3),
        f0_iqr_hz=round(f0_iqr, 3),
        voiced_fraction=round(voiced_fraction, 4),
        hnr_db=round(hnr_med, 3),
        spectral_tilt_db_per_oct=round(tilt_db_oct, 3),
        band_db_4=[round(x, 4) for x in band_db_4],
        timbre_vec_24=[round(x, 5) for x in timbre_vec],
        syllables_per_sec=round(syl_rate, 3),
        duration_sec=round(dur_sec, 3),
    )


def blend_voice_profiles(
    profiles_and_weights: List[Tuple[VoiceAcousticProfile, float]],
    role_id: str,
    target_f0_override: Optional[float] = None,
) -> VoiceAcousticProfile:
    w_sum = sum(w for _, w in profiles_and_weights) or 1.0
    ws = [w / w_sum for _, w in profiles_and_weights]
    f0_med = sum(p.f0_median_hz * w for (p, _), w in zip(profiles_and_weights, ws))
    if target_f0_override is not None:
        f0_med = 0.55 * f0_med + 0.45 * float(target_f0_override)
    f0_iqr = sum(p.f0_iqr_hz * w for (p, _), w in zip(profiles_and_weights, ws))
    vf = sum(p.voiced_fraction * w for (p, _), w in zip(profiles_and_weights, ws))
    hnr = sum(p.hnr_db * w for (p, _), w in zip(profiles_and_weights, ws))
    tilt = sum(p.spectral_tilt_db_per_oct * w for (p, _), w in zip(profiles_and_weights, ws))
    band4 = np.sum([np.array(p.band_db_4) * w for (p, _), w in zip(profiles_and_weights, ws)], axis=0)
    tvec = np.sum([np.array(p.timbre_vec_24) * w for (p, _), w in zip(profiles_and_weights, ws)], axis=0)
    tvec -= np.mean(tvec)
    tnorm = float(np.linalg.norm(tvec))
    if tnorm > 1e-9:
        tvec = tvec / tnorm
    syl = sum(p.syllables_per_sec * w for (p, _), w in zip(profiles_and_weights, ws))
    dur = sum(p.duration_sec * w for (p, _), w in zip(profiles_and_weights, ws))

    return VoiceAcousticProfile(
        source_id=f"target:{role_id}",
        f0_median_hz=round(float(f0_med), 3),
        f0_iqr_hz=round(float(f0_iqr), 3),
        voiced_fraction=round(float(vf), 4),
        hnr_db=round(float(hnr), 3),
        spectral_tilt_db_per_oct=round(float(tilt), 3),
        band_db_4=[round(float(x), 4) for x in band4],
        timbre_vec_24=[round(float(x), 5) for x in tvec],
        syllables_per_sec=round(float(syl), 3),
        duration_sec=round(float(dur), 3),
    )


# ============================================================================
# English ASR Anti-Stutter & Intelligibility Critic (Parakeet-TDT-0.6B / Whisper)
# ============================================================================

def _normalize_words(text: str) -> List[str]:
    cleaned = re.sub(r"[^a-z0-9'\s]", " ", text.lower())
    return [w.strip("'") for w in cleaned.split() if w.strip("'")]


def compute_word_error_rate(ref_text: str, hyp_text: str) -> Tuple[float, int]:
    """Returns `(wer, stutter_repeat_count)` comparing ASR hypothesis to target English."""
    ref = _normalize_words(ref_text)
    hyp = _normalize_words(hyp_text)
    if not ref:
        return 0.0, 0
    if not hyp:
        return 1.0, 0

    # Count adjacent word / bigram repeats in hypothesis (classic autoregressive TTS stutter!)
    repeats = 0
    for i in range(1, len(hyp)):
        if hyp[i] == hyp[i - 1] and hyp[i] not in {"no", "very"}:
            repeats += 1
    for i in range(2, len(hyp) - 1):
        if hyp[i : i + 2] == hyp[i - 2 : i]:
            repeats += 2

    dp = np.zeros((len(ref) + 1, len(hyp) + 1), dtype=int)
    for i in range(len(ref) + 1):
        dp[i, 0] = i
    for j in range(len(hyp) + 1):
        dp[0, j] = j
    for i in range(1, len(ref) + 1):
        for j in range(1, len(hyp) + 1):
            cost = 0 if ref[i - 1] == hyp[j - 1] else 1
            dp[i, j] = min(dp[i - 1, j] + 1, dp[i, j - 1] + 1, dp[i - 1, j - 1] + cost)

    wer = float(dp[len(ref), len(hyp)]) / float(max(1, len(ref)))
    return round(wer, 4), repeats


class EnglishASRCritic:
    """
    Zero-cost local English ASR intelligibility & anti-stutter critic:
      1. Primary on Apple Metal GPU: `mlx-community/parakeet-tdt-0.6b-v3` (`mlx_audio.stt`)
      2. Secondary PyTorch fallback: `openai/whisper-tiny.en` (if snapshot weights exist)
      3. Always-active acoustic syllable-count & pause-gap anti-hallucination guard.
    """

    def __init__(self):
        self.backend_name = "acoustic_only"
        self._parakeet = None
        self._whisper_pipe = None

        # 1. Try cached Parakeet-TDT-0.6B-v3 on Apple Metal GPU
        parakeet_snaps = sorted(
            glob.glob(str(HF_HUB_CACHE / "models--mlx-community--parakeet-tdt-0.6b-v3/snapshots/*"))
        )
        if parakeet_snaps and (Path(parakeet_snaps[0]) / "model.safetensors").exists():
            try:
                import mlx.core as mx

                if mx.metal.is_available():
                    from mlx_audio.stt.utils import load_model as load_stt_model

                    self._parakeet = load_stt_model(parakeet_snaps[0])
                    self.backend_name = "mlx-community/parakeet-tdt-0.6b-v3"
            except Exception:
                self._parakeet = None

        # 2. Try cached Whisper-tiny.en if Parakeet wasn't loaded
        if self._parakeet is None:
            whisper_snaps = sorted(
                glob.glob(str(HF_HUB_CACHE / "models--openai--whisper-tiny.en/snapshots/*"))
            )
            if whisper_snaps and any(Path(whisper_snaps[0]).glob("*.safetensors")) or (
                whisper_snaps and any(Path(whisper_snaps[0]).glob("*.bin"))
            ):
                try:
                    from transformers import pipeline

                    self._whisper_pipe = pipeline(
                        "automatic-speech-recognition",
                        model=whisper_snaps[0],
                        local_files_only=True,
                    )
                    self.backend_name = "openai/whisper-tiny.en"
                except Exception:
                    self._whisper_pipe = None

    def transcribe(self, wav: np.ndarray, sr: int) -> str:
        mono = np.mean(wav, axis=1) if wav.ndim > 1 else wav
        if self._parakeet is not None:
            with tempfile.TemporaryDirectory() as td:
                p = Path(td) / "cand.wav"
                sf.write(str(p), mono.astype(np.float32), sr)
                sig = inspect.signature(self._parakeet.generate)
                kwargs = {"verbose": False} if "verbose" in sig.parameters else {}
                out = self._parakeet.generate(str(p), **kwargs)
                if isinstance(out, str):
                    return out.strip()
                if hasattr(out, "text"):
                    return str(out.text).strip()
                if hasattr(out, "__iter__"):
                    parts = []
                    for item in out:
                        parts.append(str(getattr(item, "text", item)))
                    return " ".join(parts).strip()
                return str(out).strip()

        if self._whisper_pipe is not None:
            gcd = math.gcd(16000, int(sr))
            w16 = signal.resample_poly(mono.astype(np.float32), 16000 // gcd, int(sr) // gcd)
            res = self._whisper_pipe(w16)
            return str(res.get("text", "")).strip() if isinstance(res, dict) else str(res).strip()

        return ""

    def evaluate_candidate(self, wav: np.ndarray, sr: int, expected_english: str) -> dict:
        mono = np.mean(wav, axis=1) if wav.ndim > 1 else wav
        dur_sec = len(mono) / float(sr)
        exp_words = max(1, len(_normalize_words(expected_english)))
        # Natural dramatic English rate is ~1.8..4.5 words/sec (+ short breath)
        min_exp_dur = max(0.75, exp_words * 0.20)
        max_exp_dur = max(2.60, exp_words * 0.72 + 1.1)
        runaway = dur_sec > max_exp_dur or dur_sec < min_exp_dur * 0.65

        # Detect unnatural mid-utterance dead-air dropout (> 0.95s internal silence)
        win = max(128, int(0.025 * sr))
        nf = len(mono) // win
        internal_gap_sec = 0.0
        if nf > 8:
            frms = np.sqrt(np.mean(mono[: nf * win].reshape(nf, win) ** 2, axis=1) + 1e-16)
            active_idx = np.flatnonzero(frms > max(1e-3, float(np.max(frms)) * 0.05))
            if len(active_idx) >= 2:
                gaps = np.diff(active_idx) * 0.025
                internal_gap_sec = float(np.max(gaps))

        transcript = self.transcribe(mono, sr)
        if transcript:
            wer, repeats = compute_word_error_rate(expected_english, transcript)
        else:
            wer, repeats = 0.15, 0

        asr_score = (
            100.0
            - 55.0 * min(1.2, wer)
            - 20.0 * repeats
            - (25.0 if runaway else 0.0)
            - (18.0 if internal_gap_sec > 1.05 else 0.0)
        )
        return {
            "asrBackend": self.backend_name,
            "transcript": transcript,
            "wer": wer,
            "stutterRepeats": repeats,
            "durationSec": round(dur_sec, 3),
            "internalMaxSilenceSec": round(internal_gap_sec, 3),
            "runawayDuration": runaway,
            "intelligibilityScore": round(float(np.clip(asr_score, 0.0, 100.0)), 3),
        }


def compute_active_speech_rms_dbfs(pcm: np.ndarray, sr: int, gate_db: float = -42.0) -> float:
    mono = np.mean(pcm, axis=1) if pcm.ndim > 1 else pcm
    win = max(256, int(0.050 * sr))
    n_frames = len(mono) // win
    if n_frames <= 0:
        rms = float(np.sqrt(np.mean(np.square(mono)) + 1e-12))
        return float(20.0 * math.log10(rms + 1e-12))
    trimmed = mono[: n_frames * win].reshape(n_frames, win)
    frame_rms = np.sqrt(np.mean(np.square(trimmed), axis=1) + 1e-12)
    frame_db = 20.0 * np.log10(frame_rms + 1e-12)
    active = frame_rms[frame_db >= gate_db]
    if len(active) == 0:
        rms = float(np.sqrt(np.mean(mono)) + 1e-12)
        return float(20.0 * math.log10(rms + 1e-12))
    pooled = float(np.sqrt(np.mean(np.square(active)) + 1e-12))
    return float(20.0 * math.log10(pooled + 1e-12))


def cosine_similarity(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=np.float64)
    vb = np.asarray(b, dtype=np.float64)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    return float(np.dot(va, vb) / denom) if denom >= 1e-12 else 0.0


def score_vo_clip(
    pcm: np.ndarray,
    sr: int,
    target_profile: VoiceAcousticProfile,
    declared_dur_sec: Optional[float] = None,
    line_id: str = "vo",
    asr_metrics: Optional[dict] = None,
) -> dict:
    arr = np.asarray(pcm, dtype=np.float64)
    mono = np.mean(arr, axis=1) if arr.ndim > 1 else arr
    prof = extract_voice_acoustic_profile(mono, sr, source_id=line_id)

    timbre_cos = cosine_similarity(prof.timbre_vec_24, target_profile.timbre_vec_24)
    band_l1 = float(np.mean(np.abs(np.array(prof.band_db_4) - np.array(target_profile.band_db_4))))
    semitone_err = abs(12.0 * math.log2(max(prof.f0_median_hz, 35.0) / max(target_profile.f0_median_hz, 35.0)))
    pitch_auth = max(0.0, 1.0 - semitone_err / 9.0)

    active_rms = compute_active_speech_rms_dbfs(arr, sr)
    overall_rms = float(20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12) + 1e-12))
    rms_err = abs(active_rms - (-15.0))
    max_abs = float(np.max(np.abs(arr)))
    clipped = int(np.sum(np.abs(arr) > 0.90))
    dc_off = float(np.max(np.abs(np.mean(arr, axis=0)))) if arr.ndim > 1 else abs(float(np.mean(arr)))

    pcm_dur = len(mono) / float(sr)
    pad_sec = round(float(declared_dur_sec) - pcm_dur, 4) if declared_dur_sec is not None else 0.28
    dur_sync_ok = (-0.04 <= pad_sec <= 0.72) if declared_dur_sec is not None else True

    timbre_pts = 32.0 * np.clip((timbre_cos + 1.0) * 0.5, 0.0, 1.0) + 10.0 * max(0.0, 1.0 - band_l1 / 8.0)
    pitch_pts = 18.0 * pitch_auth
    hnr_pts = 10.0 * np.clip((prof.hnr_db - 1.0) / 13.0, 0.0, 1.0)
    asr_pts = 18.0 * ((asr_metrics["intelligibilityScore"] / 100.0) if asr_metrics else 0.85)
    master_pts = 12.0 * max(0.0, 1.0 - rms_err / 3.0)
    penalty = (20.0 if clipped > 0 else 0.0) + (15.0 if not dur_sync_ok else 0.0) + (10.0 if dc_off > 0.005 else 0.0)
    composite = float(np.clip(timbre_pts + pitch_pts + hnr_pts + asr_pts + master_pts - penalty, 0.0, 100.0))

    res = {
        "lineId": line_id,
        "f0MedianHz": prof.f0_median_hz,
        "targetF0Hz": target_profile.f0_median_hz,
        "f0SemitoneError": round(semitone_err, 3),
        "pitchAuthorityScore": round(pitch_auth, 4),
        "hnrDb": prof.hnr_db,
        "timbreCosineSim": round(timbre_cos, 4),
        "formantBandL1Db": round(band_l1, 3),
        "spectralTiltDbPerOct": prof.spectral_tilt_db_per_oct,
        "syllablesPerSec": prof.syllables_per_sec,
        "activeRmsDbfs": round(active_rms, 3),
        "overallRmsDbfs": round(overall_rms, 3),
        "rmsErrorDb": round(rms_err, 3),
        "maxAbsSample": round(max_abs, 6),
        "clippedSamplesOver090": clipped,
        "dcOffset": round(dc_off, 6),
        "pcmDurationSec": round(pcm_dur, 4),
        "padSec": pad_sec,
        "durationSyncValid": dur_sync_ok,
        "compositeScore": round(composite, 3),
    }
    if asr_metrics:
        res["asr"] = asr_metrics
    return res


def score_music_stem(pcm_stereo: np.ndarray, sr: int, track_id: str, do_loop: bool = True) -> dict:
    arr = np.asarray(pcm_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    overall_rms = float(20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12) + 1e-12))
    max_abs = float(np.max(np.abs(arr)))
    dc_off = float(np.max(np.abs(np.mean(arr, axis=0))))

    l_ch, r_ch = arr[:, 0], arr[:, 1]
    denom = float(np.linalg.norm(l_ch) * np.linalg.norm(r_ch)) + 1e-12
    corr = float(np.dot(l_ch, r_ch) / denom)
    stereo_width = round(max(0.0, 1.0 - corr), 4)
    seam_jump = float(np.max(np.abs(arr[-1] - arr[0]))) if do_loop and len(arr) > 2 else 0.0

    f_bins, pxx = signal.welch(mono, fs=sr, nperseg=min(4096, len(mono)))
    band_ranges = [(45, 110), (110, 450), (450, 1600), (1600, 3200), (3200, 9000)]
    b_dbs = [
        10.0 * math.log10(max(float(np.mean(pxx[(f_bins >= flo) & (f_bins < fhi)])) if np.any((f_bins >= flo) & (f_bins < fhi)) else 1e-16, 1e-16))
        for flo, fhi in band_ranges
    ]
    spectral_spread_std = float(np.std(b_dbs))
    vo_pocket_dip_db = b_dbs[2] - b_dbs[3]

    richness_pts = 35.0 * np.clip(1.0 - abs(spectral_spread_std - 8.5) / 12.0, 0.0, 1.0)
    pocket_pts = 15.0 * np.clip(vo_pocket_dip_db / 4.5, 0.0, 1.0)
    width_pts = 20.0 * np.clip(stereo_width / 0.22, 0.0, 1.0)
    seam_pts = 15.0 * (np.clip(1.0 - seam_jump / 0.08, 0.0, 1.0) if do_loop else 1.0)
    loud_pts = 15.0 * np.clip(1.0 - abs(overall_rms - (-15.0)) / 3.5, 0.0, 1.0)
    penalty = (25.0 if max_abs > 0.94 else 0.0) + (10.0 if dc_off > 0.005 else 0.0)
    composite = float(np.clip(richness_pts + pocket_pts + width_pts + seam_pts + loud_pts - penalty, 0.0, 100.0))

    return {
        "trackId": track_id,
        "overallRmsDbfs": round(overall_rms, 3),
        "maxAbsSample": round(max_abs, 6),
        "dcOffset": round(dc_off, 6),
        "stereoWidth": stereo_width,
        "loopSeamJump": round(seam_jump, 6),
        "voPocketDipDb": round(vo_pocket_dip_db, 3),
        "bandSpreadStdDb": round(spectral_spread_std, 3),
        "compositeScore": round(composite, 3),
    }


def score_pure_neural_sfx_candidate(wav: np.ndarray, sr: int, cue_id: str) -> dict:
    """
    Best-of-3 candidate critic for `AudioLDM2-Large` pure neural foley:
      - Penalizes phantom speech/babble hallucinations (`speech_babble_ratio` in 350..2400 Hz @ 3..7 Hz mod)
      - Penalizes synthetic narrowband buzzers (`tonal_spike_ratio` on non-chime cues)
      - Penalizes flat stationary noise without dynamic contour (`crest_db < 7.0`)
      - Rewards crisp transient attack, dynamic decay, and broadband organic foley richness.
    """
    mono = np.mean(wav, axis=1) if wav.ndim > 1 else np.asarray(wav, dtype=np.float64)
    mono = mono.astype(np.float64) - float(np.mean(mono))
    peak = float(np.max(np.abs(mono)))
    if peak < 1e-5:
        return {"cueId": cue_id, "candidateScore": 0.0, "speechBabblePenalty": 50.0, "buzzerPenalty": 0.0}
    norm = mono / peak

    rms = math.sqrt(float(np.mean(norm * norm)) + 1e-12)
    crest_db = 20.0 * math.log10(1.0 / rms)

    # 1. Detect phantom vocal babble (syllabic 3.5..7.5 Hz modulation in 350..2400 Hz speech band)
    sos_sp = signal.butter(2, [350.0 / (sr * 0.5), min(2400.0, sr * 0.45) / (sr * 0.5)], btype="band", output="sos")
    sp_band = np.abs(signal.sosfiltfilt(sos_sp, norm))
    hop = max(1, sr // 100)
    n_env = len(sp_band) // hop
    speech_babble_penalty = 0.0
    if n_env >= 24 and cue_id not in ("touch_of_death_chime",):
        env_100 = np.mean(sp_band[: n_env * hop].reshape(n_env, hop), axis=1)
        f_m, p_m = signal.welch(env_100 - np.mean(env_100), fs=100.0, nperseg=min(64, len(env_100)))
        syl_pow = float(np.sum(p_m[(f_m >= 3.2) & (f_m <= 7.5)]))
        tot_pow = float(np.sum(p_m)) + 1e-12
        syl_ratio = syl_pow / tot_pow
        if syl_ratio > 0.52:
            speech_babble_penalty = 35.0 * min(1.0, (syl_ratio - 0.52) / 0.25)

    # 2. Detect synthetic single-frequency buzzer spikes on non-chime cues
    f_bins, pxx = signal.welch(norm, fs=sr, nperseg=min(1024, len(norm)))
    is_tonal_cue = cue_id in ("super_ready", "magic_ready", "ui_mastered", "magic_canvas_hum", "touch_of_death_chime", "magic_cast_heal", "magic_cast_light")
    max_bin_ratio = float(np.max(pxx)) / (float(np.mean(pxx)) + 1e-12)
    buzzer_penalty = 0.0
    if not is_tonal_cue and max_bin_ratio > 85.0:
        buzzer_penalty = 25.0 * min(1.0, (max_bin_ratio - 85.0) / 100.0)

    # 3. Dynamic transient / decay contour (front-half energy vs tail hiss)
    half = max(1, len(norm) // 2)
    e_front = float(np.mean(norm[:half] ** 2)) + 1e-12
    e_back = float(np.mean(norm[half:] ** 2)) + 1e-12
    decay_db = 10.0 * math.log10(e_front / e_back)

    crest_pts = 40.0 * np.clip((crest_db - 5.5) / 11.0, 0.0, 1.0)
    decay_pts = 35.0 * (np.clip((decay_db + 1.0) / 8.0, 0.0, 1.0) if cue_id != "magic_canvas_hum" else 0.85)
    bw_pts = 25.0 * np.clip(1.0 - abs(max_bin_ratio - 25.0) / 90.0, 0.2, 1.0)
    score = float(np.clip(crest_pts + decay_pts + bw_pts - speech_babble_penalty - buzzer_penalty, 0.0, 100.0))

    return {
        "cueId": cue_id,
        "candidateScore": round(score, 3),
        "crestDb": round(crest_db, 3),
        "decayDb": round(decay_db, 3),
        "speechBabblePenalty": round(speech_babble_penalty, 3),
        "buzzerPenalty": round(buzzer_penalty, 3),
    }


def score_sfx_cue(pcm_stereo: np.ndarray, sr: int, cue_id: str) -> dict:
    arr = np.asarray(pcm_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    overall_rms = float(20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12) + 1e-12))
    max_abs = float(np.max(np.abs(arr)))
    dc_off = float(np.max(np.abs(np.mean(arr, axis=0))))

    n_onset = min(len(mono), max(64, int(0.080 * sr)))
    onset_peak = float(np.max(np.abs(mono[:n_onset])))
    crest_db = 20.0 * math.log10(max(max_abs, 1e-9)) - overall_rms

    cand_q = score_pure_neural_sfx_candidate(mono, sr, cue_id)
    transient_pts = 30.0 * np.clip(onset_peak / max(max_abs * 0.48, 1e-6), 0.0, 1.0)
    natural_pts = 40.0 * (cand_q["candidateScore"] / 100.0)
    headroom_pts = 30.0 * (1.0 if (0.35 <= max_abs <= 0.92 and overall_rms >= -31.0) else 0.4)
    penalty = (25.0 if max_abs > 0.95 else 0.0) + (15.0 if dc_off > 0.005 else 0.0)
    composite = float(np.clip(transient_pts + natural_pts + headroom_pts - penalty, 0.0, 100.0))

    return {
        "cueId": cue_id,
        "overallRmsDbfs": round(overall_rms, 3),
        "maxAbsSample": round(max_abs, 6),
        "dcOffset": round(dc_off, 6),
        "onsetPeakRatio": round(onset_peak / max(max_abs, 1e-9), 4),
        "crestDb": round(crest_db, 3),
        "speechBabblePenalty": cand_q["speechBabblePenalty"],
        "buzzerPenalty": cand_q["buzzerPenalty"],
        "compositeScore": round(composite, 3),
    }


def decode_m4a_via_afconvert(
    m4a_path: Path,
    sr: int = 44100,
    scratch_dir: Optional[Path] = None,
) -> np.ndarray:
    base_tmp = Path(scratch_dir) if scratch_dir is not None else (WORKSPACE_ROOT / "build/audio_tmp/af_dec")
    base_tmp.mkdir(parents=True, exist_ok=True)
    wav_out = base_tmp / f"dec_{m4a_path.stem}_{os.getpid() if 'os' in globals() else 0}.wav"
    try:
        subprocess.run(
            [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{sr}", str(m4a_path), str(wav_out)],
            check=True,
            capture_output=True,
        )
        pcm, _ = sf.read(str(wav_out), dtype="float32", always_2d=True)
        return pcm
    finally:
        wav_out.unlink(missing_ok=True)


def extract_melodic_prosody_metrics(pcm: np.ndarray, sr: int = 44100) -> dict:
    """
    Cycle 45 Continuity-Regularized Viterbi Melodic Pitch Contour & Dynamic Tone Critic:
      - Eliminates false 12-semitone vocal-fry / octave-halving jumps via dynamic-programming
        pitch path tracking over candidate harmonic lags (`52..310 Hz`) so whispered monotone
        delivery cannot fake high F0 std via subharmonic fry.
      - Quantifies true human-perceived pitch excursion (`melodicF0StdHz`, `melodicF0StdSemitones`,
        `melodicF0SpanSemitones`), pitch inflection velocity (`pitchInflectionStPerSec`),
        and dynamic tonal energy contour (`dynamicEnergyStdDb`, `dynamicEnergySpanDb`).
    """
    arr = np.asarray(pcm, dtype=np.float64)
    mono = np.mean(arr, axis=1) if arr.ndim > 1 else arr
    mono = mono - float(np.mean(mono))
    dur_sec = len(mono) / float(sr) if sr > 0 else 0.0
    max_abs = float(np.max(np.abs(arr))) if arr.size else 0.0
    if len(mono) < int(0.10 * sr) or max_abs < 1e-6:
        return {
            "durationSec": round(dur_sec, 4),
            "maxAbsSample": round(max_abs, 6),
            "melodicF0MedianHz": 100.0,
            "melodicF0StdHz": 0.0,
            "melodicF0StdSemitones": 0.0,
            "melodicF0SpanSemitones": 0.0,
            "pitchInflectionStPerSec": 0.0,
            "dynamicEnergyStdDb": 0.0,
            "dynamicEnergySpanDb": 0.0,
            "expressivenessScore": 0.0,
        }

    norm = mono / max_abs
    win_len = int(0.045 * sr)
    hop_len = int(0.015 * sr)
    hop_sec = hop_len / float(sr)
    min_lag = max(2, int(sr / 245.0))
    max_lag = min(win_len - 2, int(sr / 58.0))

    # Bandpass strictly to male vocal-fold fundamental band (55..255 Hz) so F1 vowel formants (350..750 Hz)
    # never cause false 2*F0 octave jumps on whispered/raspy voices!
    sos_f0 = signal.butter(4, [52.0 / (sr * 0.5), 255.0 / (sr * 0.5)], btype="band", output="sos")
    glottal = signal.sosfiltfilt(sos_f0, norm)
    hann = np.hanning(win_len)

    n_frames = max(1, (len(norm) - win_len) // hop_len + 1)
    frame_rms = []
    frames_idx = []
    for i in range(n_frames):
        s0 = i * hop_len
        fr = norm[s0 : s0 + win_len]
        if len(fr) < win_len:
            fr = np.pad(fr, (0, win_len - len(fr)))
        frames_idx.append(s0)
        frame_rms.append(float(np.sqrt(np.mean(fr * fr) + 1e-16)))

    rms_gate = max(1e-3, float(np.max(frame_rms)) * 0.15)
    active_dbs = [20.0 * math.log10(r + 1e-12) for r in frame_rms if r >= rms_gate]
    energy_std_db = float(np.std(active_dbs)) if len(active_dbs) >= 3 else 0.0
    energy_span_db = (
        float(np.percentile(active_dbs, 92) - np.percentile(active_dbs, 8))
        if len(active_dbs) >= 4
        else 0.0
    )

    # Extract candidate F0 hypotheses per voiced frame in [58..245 Hz]
    voiced_cands: List[List[Tuple[float, float]]] = []
    voiced_times: List[float] = []
    prelim_hz: List[float] = []
    nfft = 1 << (2 * win_len - 1).bit_length()
    sp_win = np.fft.rfft(hann, n=nfft)
    acf_win = np.fft.irfft(sp_win * np.conj(sp_win), n=nfft)[:win_len]
    acf_win = np.maximum(acf_win / max(float(acf_win[0]), 1e-12), 0.25)

    for s0, r_val in zip(frames_idx, frame_rms):
        if r_val < rms_gate:
            continue
        g_fr = glottal[s0 : s0 + win_len]
        if len(g_fr) < win_len:
            g_fr = np.pad(g_fr, (0, win_len - len(g_fr)))
        w_fr = (g_fr - np.mean(g_fr)) * hann
        if float(np.sum(w_fr * w_fr)) < 1e-12:
            continue
        sp = np.fft.rfft(w_fr, n=nfft)
        raw_acf = np.fft.irfft(sp * np.conj(sp), n=nfft)[:win_len]
        raw_acf /= max(float(raw_acf[0]), 1e-12)
        # Boersma (1993) Praat window-lag normalization removes 2*F0 bias against deep 65-95 Hz bass voices
        acf = np.clip(raw_acf / acf_win, -1.0, 1.0)
        seg = acf[min_lag : max_lag + 1]
        if len(seg) < 5:
            continue
        peaks, _ = signal.find_peaks(seg, height=0.40, distance=max(3, min_lag // 2))
        if len(peaks) == 0:
            pk = int(np.argmax(seg))
            if float(seg[pk]) >= 0.40:
                peaks = np.array([pk])
        if len(peaks) == 0:
            continue
        cands = []
        for p_rel in peaks:
            lag = min_lag + int(p_rel)
            strength = float(acf[lag])
            # Penalize 2nd-harmonic half-period candidates (2*F0) when true fundamental (double lag) is strong
            double_l = lag * 2
            if double_l <= max_lag and float(acf[double_l]) >= strength * 0.80:
                strength *= 0.72
            if 0 < lag < win_len - 1:
                y0, y1, y2 = acf[lag - 1], acf[lag], acf[lag + 1]
                denom = y0 - 2.0 * y1 + y2
                delta = float(np.clip(0.5 * (y0 - y2) / denom if abs(denom) > 1e-9 else 0.0, -0.5, 0.5))
            else:
                delta = 0.0
            hz = float(sr) / max(1.0, lag + delta)
            if 58.0 <= hz <= 245.0:
                cands.append((hz, strength))
        if cands:
            cands.sort(key=lambda x: -x[1])
            voiced_cands.append(cands[:3])
            voiced_times.append(s0 / float(sr))
            prelim_hz.append(cands[0][0])

    if len(voiced_cands) >= 4:
        anchor_hz = float(np.median(prelim_hz))
        m_len = len(voiced_cands)
        dp_cost = [[1e9] * len(c) for c in voiced_cands]
        dp_back = [[0] * len(c) for c in voiced_cands]
        for j, (hz_0, st_0) in enumerate(voiced_cands[0]):
            reg_pen = 0.18 * abs(12.0 * math.log2(hz_0 / anchor_hz))
            dp_cost[0][j] = -3.0 * st_0 + reg_pen
        for t_i in range(1, m_len):
            dt = max(hop_sec, voiced_times[t_i] - voiced_times[t_i - 1])
            pause_scale = 0.45 if dt > 0.18 else 1.0
            for j, (hz_cur, st_cur) in enumerate(voiced_cands[t_i]):
                reg_pen = 0.18 * abs(12.0 * math.log2(hz_cur / anchor_hz))
                node_c = -3.0 * st_cur + reg_pen
                best_c = 1e9
                best_k = 0
                for k, (hz_prev, _) in enumerate(voiced_cands[t_i - 1]):
                    jump_st = abs(12.0 * math.log2(hz_cur / hz_prev))
                    trans_c = pause_scale * (0.42 * jump_st + (2.8 * (jump_st - 3.5) if jump_st > 3.5 else 0.0))
                    tot_c = dp_cost[t_i - 1][k] + trans_c + node_c
                    if tot_c < best_c:
                        best_c = tot_c
                        best_k = k
                dp_cost[t_i][j] = best_c
                dp_back[t_i][j] = best_k

        path_idx = int(np.argmin(dp_cost[-1]))
        f0_track = [0.0] * m_len
        for t_i in range(m_len - 1, -1, -1):
            f0_track[t_i] = voiced_cands[t_i][path_idx][0]
            path_idx = dp_back[t_i][path_idx]
        f0_arr = signal.medfilt(np.array(f0_track, dtype=np.float64), kernel_size=3)
    elif len(voiced_cands) >= 1:
        f0_arr = np.array([c[0][0] for c in voiced_cands], dtype=np.float64)
    else:
        f0_arr = np.array([100.0], dtype=np.float64)

    f0_med = float(np.median(f0_arr))
    f0_std_hz = float(np.std(f0_arr))
    st_arr = 12.0 * np.log2(np.maximum(f0_arr, 35.0) / max(f0_med, 35.0))
    f0_std_st = float(np.std(st_arr))
    f0_span_st = float(np.percentile(st_arr, 95) - np.percentile(st_arr, 5)) if len(st_arr) >= 4 else 0.0

    # Smooth 3-frame melodic slope (semitones/sec) across contiguous voiced segments
    inflect_rates = []
    for i in range(1, len(st_arr)):
        dt = voiced_times[i] - voiced_times[i - 1]
        if 0.005 <= dt <= 0.045:
            inflect_rates.append(abs(float(st_arr[i] - st_arr[i - 1])) / dt)
    inflect_st_per_s = float(np.mean(inflect_rates)) if inflect_rates else 0.0

    # Un-saturated [0..100] expressiveness composite calibrated to dramatic human stage acting:
    # Monotone TTS ~ 35-55; conversational audiobook ~ 55-68; expressive dramatic voice acting ~ 74-94
    pitch_life_pts = 36.0 * np.clip(f0_std_st / 4.2, 0.0, 1.0)
    span_pts = 26.0 * np.clip(f0_span_st / 13.5, 0.0, 1.0)
    inflect_pts = 18.0 * np.clip(inflect_st_per_s / 38.0, 0.0, 1.0)
    energy_pts = 20.0 * np.clip(energy_span_db / 16.5, 0.0, 1.0)
    exp_score = float(np.clip(pitch_life_pts + span_pts + inflect_pts + energy_pts, 0.0, 100.0))

    return {
        "durationSec": round(dur_sec, 4),
        "maxAbsSample": round(max_abs, 6),
        "melodicF0MedianHz": round(f0_med, 2),
        "melodicF0StdHz": round(f0_std_hz, 2),
        "melodicF0StdSemitones": round(f0_std_st, 3),
        "melodicF0SpanSemitones": round(f0_span_st, 3),
        "pitchInflectionStPerSec": round(inflect_st_per_s, 2),
        "dynamicEnergyStdDb": round(energy_std_db, 3),
        "dynamicEnergySpanDb": round(energy_span_db, 3),
        "expressivenessScore": round(exp_score, 2),
    }


# ============================================================================
# Cycle 41 Pure Neural Critics (`MusicGen` Anti-Screech & `TangoFlux` Natural Foley)
# ============================================================================

def evaluate_musicgen_anti_screech(stereo_wav: np.ndarray, sr: int = 32000) -> dict:
    """
    Cycle 41 Anti-Screech / Anti-Stuck-Token Critic for float32 CPU `MusicGen-Stereo-Medium`:
      1. Frame-by-frame (`0.5s` window, `0.25s` hop) narrowband peak-to-median power ratio in `1.5–8.0 kHz`:
         flags stationary tonal screeching / feedback whistles (`spike_ratio > 95` sustained across `>= 4` frames).
      2. Silence collapse / stuck-token drop check (`active_ratio < 0.65` or `rms < 1e-4`).
      3. High-band (`> 5.5 kHz`) runaway energy check (`hi_ratio > 0.55` indicates whistling artifact).
    """
    arr = np.asarray(stereo_wav, dtype=np.float64)
    if arr.ndim == 2 and arr.shape[0] == 2 and arr.shape[1] > 2:
        arr = arr.T
    mono = np.mean(arr, axis=1) if arr.ndim > 1 else arr
    mono = np.nan_to_num(mono, nan=0.0, posinf=0.0, neginf=0.0)
    mono = mono - float(np.mean(mono))

    rms = float(np.sqrt(np.mean(mono ** 2) + 1e-18))
    if rms < 5e-4 or len(mono) < sr * 2:
        return {
            "isClean": False,
            "reason": "silence_collapse",
            "maxNarrowbandSpikeRatio": 999.0,
            "persistentSpikeFrames": 99,
            "activeFrameRatio": 0.0,
            "qualityScore": 0.0,
        }

    win = max(512, int(0.50 * sr))
    hop = max(256, int(0.25 * sr))
    freqs = np.fft.rfftfreq(win, 1.0 / sr)
    screech_mask = (freqs >= 1500.0) & (freqs <= min(8000.0, sr * 0.46))
    hann = np.hanning(win)

    spike_ratios: List[float] = []
    bin_shares: List[float] = []
    peak_bins: List[int] = []
    frame_dbs: List[float] = []
    hi_energy_ratios: List[float] = []

    for i0 in range(0, len(mono) - win + 1, hop):
        seg = mono[i0 : i0 + win]
        f_rms = float(np.sqrt(np.mean(seg ** 2) + 1e-18))
        frame_dbs.append(20.0 * math.log10(f_rms))
        if f_rms < rms * 0.08:
            continue
        spec = np.abs(np.fft.rfft(seg * hann)) ** 2
        tot_e = float(np.sum(spec) + 1e-18)
        hi_e = float(np.sum(spec[freqs >= 5500.0]) / tot_e)
        hi_energy_ratios.append(hi_e)

        band_spec = spec[screech_mask]
        if len(band_spec) > 16:
            mx_idx = int(np.argmax(band_spec))
            mx = float(band_spec[mx_idx])
            mx_share = mx / tot_e
            bin_shares.append(mx_share)
            peak_bins.append(mx_idx)
            # Energy-weighted narrowband prominence: real KV-cache screeches concentrate >8-40% of total power
            # into a single stationary 1.5-8.0 kHz whistle bin, whereas pitched orchestral harmonics carry <2.5%.
            half_w = min(len(band_spec) // 3, max(12, int(250.0 / max(1.0, sr / float(win)))))
            lo_b = max(0, mx_idx - half_w)
            hi_b = min(len(band_spec), mx_idx + half_w + 1)
            local_mean = float(np.mean(band_spec[lo_b:hi_b]) + 1e-18)
            eff_spike = (mx / local_mean) * (mx_share / 0.04)
            spike_ratios.append(eff_spike)

    peak_db = max(frame_dbs) if frame_dbs else -90.0
    active_ratio = float(sum(1 for d in frame_dbs if d >= peak_db - 28.0)) / max(1, len(frame_dbs))
    p90_spike = float(np.percentile(spike_ratios, 90)) if spike_ratios else 0.0
    max_spike = float(max(spike_ratios)) if spike_ratios else 0.0
    p90_bin_share = float(np.percentile(bin_shares, 90)) if bin_shares else 0.0
    stuck_frames = sum(
        1
        for b0, b1, sh in zip(peak_bins, peak_bins[1:], bin_shares[1:])
        if abs(b1 - b0) <= 2 and sh > 0.06
    )
    persistent_spikes = max(stuck_frames, sum(1 for r in spike_ratios if r > 110.0))
    mean_hi_ratio = float(np.mean(hi_energy_ratios)) if hi_energy_ratios else 0.0

    is_clean = True
    reason = "ok"
    if active_ratio < 0.60:
        is_clean = False
        reason = f"dropout_collapse(active={active_ratio:.2f})"
    elif stuck_frames >= 6 or p90_bin_share > 0.10 or persistent_spikes >= 6 or p90_spike > 135.0:
        is_clean = False
        reason = f"narrowband_screech(p90Spike={p90_spike:.1f},p90Share={p90_bin_share:.3f},stuck={stuck_frames})"
    elif mean_hi_ratio > 0.52:
        is_clean = False
        reason = f"ultrasonic_whistle(hiRatio={mean_hi_ratio:.2f})"

    score = (
        100.0
        - min(45.0, max(0.0, p90_spike - 25.0) * 0.45)
        - (40.0 if not is_clean else 0.0)
        + 10.0 * active_ratio
    )
    return {
        "isClean": is_clean,
        "reason": reason,
        "maxNarrowbandSpikeRatio": round(max_spike, 2),
        "p90NarrowbandSpikeRatio": round(p90_spike, 2),
        "persistentSpikeFrames": int(persistent_spikes),
        "activeFrameRatio": round(active_ratio, 3),
        "meanHighBandRatio": round(mean_hi_ratio, 4),
        "qualityScore": round(float(np.clip(score, 0.0, 100.0)), 2),
    }


def score_tangoflux_foley_window(
    window_stereo: np.ndarray,
    sr: int = 44100,
    cue_id: str = "",
) -> dict:
    """
    Scores an extracted `44.1 kHz` stereo `TangoFlux` natural foley event window (`[T, 2]`),
    rewarding crisp natural onset, organic broadband `44.1 kHz` acoustic detail, natural decay,
    and penalizing speech babble, dead silence, or stationary buzzers.
    """
    arr = np.asarray(window_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    mono = mono - float(np.mean(mono))
    pk = float(np.max(np.abs(mono)))
    if pk < 1e-4:
        return {"cueId": cue_id, "score": -100.0, "crestDb": 0.0, "centroidHz": 0.0}

    norm = mono / pk
    rms = float(np.sqrt(np.mean(norm ** 2) + 1e-15))
    crest_db = 20.0 * math.log10(1.0 / rms)

    # Energy concentration in front 40% vs back 35% (ensures single clean foley event, not late cut-off)
    n = len(norm)
    n_front = max(64, int(0.40 * n))
    n_tail = max(64, int(0.35 * n))
    e_front = float(np.mean(norm[:n_front] ** 2) + 1e-15)
    e_tail = float(np.mean(norm[-n_tail:] ** 2) + 1e-15)
    decay_db = 10.0 * math.log10(e_front / e_tail)

    spec = np.abs(np.fft.rfft(norm * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    tot = float(np.sum(spec) + 1e-18)
    centroid = float(np.sum(freqs * spec) / tot)
    hi_4k_ratio = float(np.sum(spec[freqs >= 4000.0]) / tot)

    base_cand = score_pure_neural_sfx_candidate(norm, sr, cue_id)
    is_sustained = cue_id in ("magic_canvas_hum",)
    decay_bonus = 20.0 * np.clip(decay_db / 9.0, -0.5, 1.0) if not is_sustained else 12.0
    clarity_bonus = 18.0 * np.clip(hi_4k_ratio / 0.12, 0.0, 1.2)
    crest_bonus = 20.0 * np.clip((crest_db - 7.0) / 10.0, 0.0, 1.2)

    total_score = (
        0.45 * base_cand["candidateScore"]
        + decay_bonus
        + clarity_bonus
        + crest_bonus
        - base_cand["speechBabblePenalty"] * 0.5
    )
    return {
        "cueId": cue_id,
        "score": round(float(total_score), 2),
        "crestDb": round(crest_db, 2),
        "decayDb": round(decay_db, 2),
        "centroidHz": round(centroid, 1),
        "over4kRatio": round(hi_4k_ratio, 4),
    }


SPOKEN_WORD_BLACKLIST_FOR_GRUNTS = {
    "hi", "hello", "hey", "are", "good", "raw", "get", "out", "die", "stop", "what",
    "yeah", "yes", "okay", "ok", "the", "you", "and", "for", "that", "this", "with",
    "thank", "thanks", "bye", "one", "two", "three", "go", "come", "here", "look",
}


def score_human_combat_vocal(
    window_stereo: np.ndarray,
    sr: int = 44100,
    cue_id: str = "",
    vocal_kind: str = "grunt",
    asr_transcript: str = "",
) -> dict:
    """
    Cycle 42 Human Vocal Fold & Anti-TTS-Speech Critic:
      - Rewards genuine `95–2,400 Hz` human vocal-tract chest/formant energy and glottal pitch periodicity.
      - Penalizes `> 4.5 kHz` mic hiss / metallic sword-clang bleed (`hi_4500_ratio`), stationary buzzers,
        and late cutoffs.
      - Rejects any non-taunt grunt whose ASR transcript contains spoken conversational words
        (eliminating `"Hyah" -> "Hi"`, `"Argh" -> "Are"`, `"Guh" -> "Good"` TTS artifacts).
    """
    arr = np.asarray(window_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    mono = mono - float(np.mean(mono))
    pk = float(np.max(np.abs(mono)))
    if pk < 1e-3:
        return {"cueId": cue_id, "isClean": False, "reason": "silent", "score": -100.0, "centroidHz": 0.0}

    norm = mono / pk
    rms = float(np.sqrt(np.mean(norm ** 2) + 1e-15))
    crest_db = 20.0 * math.log10(1.0 / rms)

    n = len(norm)
    n_front = max(64, int(0.50 * n))
    n_tail = max(64, int(0.28 * n))
    e_front = float(np.mean(norm[:n_front] ** 2) + 1e-15)
    e_tail = float(np.mean(norm[-n_tail:] ** 2) + 1e-15)
    decay_db = 10.0 * math.log10(e_front / e_tail)

    spec = np.abs(np.fft.rfft(norm * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1.0 / sr)
    tot = float(np.sum(spec) + 1e-18)
    centroid = float(np.sum(freqs * spec) / tot)

    vocal_band_ratio = float(np.sum(spec[(freqs >= 85.0) & (freqs <= 2600.0)]) / tot)
    open_throat_ratio = float(np.sum(spec[(freqs >= 520.0) & (freqs <= 2400.0)]) / tot)
    chest_band_ratio = float(np.sum(spec[(freqs >= 85.0) & (freqs <= 900.0)]) / tot)
    hi_4500_ratio = float(np.sum(spec[freqs >= 4500.0]) / tot)

    # Glottal periodicity check in 55..360 Hz
    sos_gl = signal.butter(3, min(800.0, sr * 0.40) / (sr * 0.5), btype="low", output="sos")
    gl = signal.sosfiltfilt(sos_gl, norm)
    mid_slice = gl[int(0.08 * n) : max(int(0.08 * n) + 512, int(0.68 * n))]
    glottal_r = 0.0
    if len(mid_slice) >= 512:
        w_gl = (mid_slice - np.mean(mid_slice)) * np.hanning(len(mid_slice))
        nfft_ac = 1 << (2 * len(w_gl) - 1).bit_length()
        sp_ac = np.fft.rfft(w_gl, n=nfft_ac)
        acf = np.fft.irfft(sp_ac * np.conj(sp_ac), n=nfft_ac)[: len(w_gl)]
        acf /= max(float(acf[0]), 1e-12)
        lo_l = max(2, int(sr / 360.0))
        hi_l = min(len(acf) - 1, int(sr / 50.0))
        if hi_l > lo_l + 2:
            glottal_r = float(np.max(acf[lo_l:hi_l]))

    # Anti-speech gate on non-taunt vocals
    words = _normalize_words(asr_transcript) if asr_transcript else []
    spoken_hit = [w for w in words if w in SPOKEN_WORD_BLACKLIST_FOR_GRUNTS or len(w) >= 5]
    has_spoken_word = (vocal_kind != "taunt") and (len(spoken_hit) > 0 or len(words) >= 3)

    is_breath = vocal_kind == "breath"
    is_mech = vocal_kind == "mech"
    is_monster = vocal_kind == "monster"
    is_taunt = vocal_kind == "taunt"

    hi_limit = 0.42 if (is_breath or is_taunt) else (0.34 if is_mech else 0.22)
    min_vocal_band = 0.42 if (is_breath or is_mech or is_taunt) else 0.62

    hiss_pen = max(0.0, hi_4500_ratio - hi_limit) * 140.0
    thin_pen = max(0.0, min_vocal_band - vocal_band_ratio) * 90.0
    muffled_hum_pen = (
        max(0.0, 0.22 - open_throat_ratio) * 150.0
        if vocal_kind in ("grunt", "mech")
        else 0.0
    )
    speech_pen = 65.0 if has_spoken_word else 0.0
    cutoff_pen = 22.0 if decay_db < 1.2 else 0.0

    formant_pts = 36.0 * np.clip(vocal_band_ratio / 0.78, 0.0, 1.1)
    glottal_pts = (
        22.0 * np.clip(glottal_r / 0.48, 0.0, 1.15)
        if not (is_breath or is_mech)
        else 18.0 * np.clip(crest_db / 13.0, 0.0, 1.1)
    )
    chest_pts = 16.0 * np.clip(chest_band_ratio / (0.55 if is_monster else 0.35), 0.0, 1.15)
    decay_pts = 16.0 * np.clip(decay_db / 7.5, 0.0, 1.1)
    crest_pts = 12.0 * np.clip((crest_db - 6.5) / 9.5, 0.0, 1.1)

    score = float(
        formant_pts + glottal_pts + chest_pts + decay_pts + crest_pts
        - hiss_pen - thin_pen - muffled_hum_pen - speech_pen - cutoff_pen
    )
    min_cent = 520.0 if vocal_kind in ("grunt", "mech") else (260.0 if is_monster else (380.0 if is_taunt else 600.0))
    is_clean = (
        (not has_spoken_word)
        and (hi_4500_ratio <= hi_limit + 0.06)
        and (min_cent <= centroid <= (3600.0 if (is_breath or is_taunt) else (2900.0 if is_mech else 2250.0)))
        and (vocal_kind not in ("grunt", "mech") or open_throat_ratio >= 0.20)
        and (score >= 52.0)
    )
    reason = "ok"
    if has_spoken_word:
        reason = f"spoken_word_detected({','.join(words[:3])})"
    elif centroid < min_cent or (vocal_kind in ("grunt", "mech") and open_throat_ratio < 0.20):
        reason = f"closed_mouth_hum(cent={centroid:.0f}Hz,open={open_throat_ratio:.2f})"
    elif hi_4500_ratio > hi_limit + 0.06 or centroid > 3600.0:
        reason = f"excess_hiss_or_clang(cent={centroid:.0f}Hz,hi4k5={hi_4500_ratio:.2f})"
    elif score < 52.0:
        reason = f"low_vocal_richness(score={score:.1f})"

    return {
        "cueId": cue_id,
        "vocalKind": vocal_kind,
        "isClean": is_clean,
        "reason": reason,
        "score": round(score, 2),
        "centroidHz": round(centroid, 1),
        "vocalBandRatio": round(vocal_band_ratio, 4),
        "glottalPeriodicity": round(glottal_r, 4),
        "hi4500Ratio": round(hi_4500_ratio, 4),
        "crestDb": round(crest_db, 2),
        "decayDb": round(decay_db, 2),
        "asrTranscript": asr_transcript,
    }
