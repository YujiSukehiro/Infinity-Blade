#!/usr/bin/env python3
"""
Infinity Blade — Dedicated Audio Critic & Acoustic Descriptor Extractor (`tools/forge_audio/audio_critic.py`)

Extracts target dark-fantasy vocal descriptors from reference `.wav`s (`Blaidd`, `Death`,
`Morgan_Freeman`, `Gandalf`, `John_Butler`, or user drop-in `assets_src/voices/<role>/*.wav`)
and scores Voice, Music, and SFX waveforms across timbre similarity, pitch authority, HNR clarity,
transient sharpness, loop seam continuity, and broadcast AAC-LC mastering invariants.
"""

from __future__ import annotations

import glob
import math
import os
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

# Canonical role -> assets_src/voices/<folder> & pre-cached dark-fantasy reference specs
ROLE_REFERENCE_SPECS: Dict[str, dict] = {
    "SIRIS_DESCENDANT": {
        "folder": "siris",
        "refs": [("blaidd", 1.0)],
        "target_f0_hz": 116.0,
        "f0_iqr_target_hz": 22.0,
    },
    "PROLOGUE_ANCESTOR": {
        "folder": "father",
        "refs": [("morgan_freeman", 0.60), ("blaidd", 0.40)],
        "target_f0_hz": 108.0,
        "f0_iqr_target_hz": 20.0,
    },
    "RAIDRIAR_GOD_KING": {
        "folder": "raidriar",
        "refs": [("death", 1.0)],
        "target_f0_hz": 92.0,
        "f0_iqr_target_hz": 18.0,
    },
    "ARCHARIN_BLOOD_SLAVE": {
        "folder": "worker",
        "refs": [("gandalf", 0.55), ("morgan_freeman", 0.45)],
        "target_f0_hz": 106.0,
        "f0_iqr_target_hz": 21.0,
    },
    "EALOSEUM_KING": {
        "folder": "ealoseum",
        "refs": [("death", 0.65), ("blaidd", 0.35)],
        "target_f0_hz": 78.0,
        "f0_iqr_target_hz": 15.0,
    },
    "KUERO_KING": {
        "folder": "kuero",
        "refs": [("john_butler", 0.70), ("death", 0.30)],
        "target_f0_hz": 102.0,
        "f0_iqr_target_hz": 19.0,
    },
    "GORTOEL_GIANT": {
        "folder": "gortoel",
        "refs": [("death", 1.0)],
        "target_f0_hz": 64.0,
        "f0_iqr_target_hz": 14.0,
    },
    "ZERO_MECH_SYNTH": {
        "folder": "zero_mech",
        "refs": [("blaidd", 0.60), ("death", 0.40)],
        "target_f0_hz": 82.0,
        "f0_iqr_target_hz": 14.0,
    },
    "TITAN_KNIGHT_TAUNT": {
        "folder": "titan",
        "refs": [("blaidd", 0.75), ("death", 0.25)],
        "target_f0_hz": 90.0,
        "f0_iqr_target_hz": 18.0,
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
    """Locate pre-cached dark-fantasy reference voice recordings in HuggingFace cache."""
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
    """
    Returns `[(path, blend_weight, label), ...]`.
    Prioritizes any user drop-in `.wav`/`.mp3`/`.flac`/`.m4a` in `assets_src/voices/<role>/`,
    otherwise falls back to the cached dark-fantasy `.wav` references.
    """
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


def load_audio_mono(path: Path, target_sr: int = 24000, max_sec: float = 18.0) -> Tuple[np.ndarray, int]:
    """Load `.wav`, `.mp3`, `.m4a`, or `.zip` (containing `.mp3`/`.wav`) cleanly to mono float64."""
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
                subprocess.run(
                    [
                        FFMPEG_BIN,
                        "-y",
                        "-loglevel",
                        "error",
                        "-t",
                        str(max_sec),
                        "-i",
                        str(extracted),
                        "-ar",
                        str(target_sr),
                        "-ac",
                        "1",
                        str(out_wav),
                    ],
                    check=True,
                )
                wav, sr = sf.read(str(out_wav), dtype="float64")
                return wav[: int(max_sec * sr)], sr

    if path.suffix.lower() in {".mp3", ".m4a"}:
        with tempfile.TemporaryDirectory() as td:
            out_wav = Path(td) / "decoded.wav"
            subprocess.run(
                [
                    FFMPEG_BIN,
                    "-y",
                    "-loglevel",
                    "error",
                    "-t",
                    str(max_sec),
                    "-i",
                    str(path),
                    "-ar",
                    str(target_sr),
                    "-ac",
                    "1",
                    str(out_wav),
                ],
                check=True,
            )
            wav, sr = sf.read(str(out_wav), dtype="float64")
            return wav[: int(max_sec * sr)], sr

    wav, sr = sf.read(str(path), dtype="float64")
    if wav.ndim > 1:
        wav = np.mean(wav, axis=1)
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
    """
    Extract objective dark-fantasy speech descriptors:
      - Voiced F0 median & IQR (45..320 Hz parabolic-interpolated autocorrelation)
      - Harmonic-to-Noise Ratio (HNR dB)
      - 4-band formant/chest balance + spectral tilt (dB/octave)
      - 24-dim L2-normalized mean-centered log-mel vocal timbre vector
      - Syllabic speaking rate (3..11 Hz envelope modulation peaks/sec)
    """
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

    # 1. Pitch (F0) & HNR via normalized autocorrelation on 40ms frames / 15ms hop
    win_len = int(0.040 * sr)
    hop_len = int(0.015 * sr)
    min_lag = max(2, int(sr / 320.0))
    max_lag = min(win_len - 2, int(sr / 45.0))

    # Lowpass at 900 Hz for robust glottal fundamental tracking (prevents formant octave errors)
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
        energy = float(np.sum(w_fr * w_fr))
        if energy < 1e-12:
            continue
        # FFT-accelerated autocorrelation
        nfft_ac = 1 << (2 * win_len - 1).bit_length()
        spec_ac = np.fft.rfft(w_fr, n=nfft_ac)
        acf = np.fft.irfft(spec_ac * np.conj(spec_ac), n=nfft_ac)[:win_len]
        acf /= max(acf[0], 1e-12)

        # Full-band ACF for true HNR
        w_full = (fr - np.mean(fr)) * hann
        spec_full = np.fft.rfft(w_full, n=nfft_ac)
        acf_full = np.fft.irfft(spec_full * np.conj(spec_full), n=nfft_ac)[:win_len]
        acf_full /= max(acf_full[0], 1e-12)

        seg = acf[min_lag : max_lag + 1]
        if len(seg) < 3:
            continue
        pk_rel = int(np.argmax(seg))
        pk_lag = min_lag + pk_rel
        r_peak = float(acf[pk_lag])
        if r_peak >= 0.34:
            # Parabolic lag refinement
            if 0 < pk_lag < win_len - 1:
                y0, y1, y2 = acf[pk_lag - 1], acf[pk_lag], acf[pk_lag + 1]
                denom = y0 - 2.0 * y1 + y2
                delta = 0.5 * (y0 - y2) / denom if abs(denom) > 1e-9 else 0.0
                delta = float(np.clip(delta, -0.5, 0.5))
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

    # 2. Active-frame STFT for 4-band formant balance, spectral tilt & 24-band log-mel timbre vector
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

    # Spectral tilt (dB/octave across 100 Hz .. 5000 Hz)
    tilt_mask = (f_bins >= 100.0) & (f_bins <= min(5000.0, sr * 0.45))
    if np.sum(tilt_mask) >= 4:
        log2_f = np.log2(f_bins[tilt_mask])
        spec_db = 10.0 * np.log10(np.maximum(active_spec[tilt_mask], 1e-16))
        slope, _ = np.polyfit(log2_f, spec_db, 1)
        tilt_db_oct = float(slope)
    else:
        tilt_db_oct = -6.0

    # 24-band L2-normalized mean-centered log-mel timbre vector
    fb = _mel_filterbank(sr, n_fft, n_mels=24)
    mel_pow = fb @ active_spec
    log_mel = np.log10(np.maximum(mel_pow, 1e-14))
    log_mel = log_mel - np.mean(log_mel)
    norm = float(np.linalg.norm(log_mel))
    timbre_vec = (log_mel / norm if norm > 1e-9 else log_mel).tolist()

    # 3. Syllabic speaking rate (peaks/sec in 2.5..10 Hz speech envelope)
    env_sr = 100
    env_hop = max(1, sr // env_sr)
    abs_env = np.abs(mono)
    n_env = len(abs_env) // env_hop
    if n_env >= 16:
        env_100 = np.mean(abs_env[: n_env * env_hop].reshape(n_env, env_hop), axis=1)
        sos_syl = signal.butter(2, [2.0 / (env_sr * 0.5), 10.0 / (env_sr * 0.5)], btype="band", output="sos")
        syl_wave = signal.sosfiltfilt(sos_syl, env_100)
        pk_thresh = max(1e-4, float(np.std(syl_wave)) * 0.35)
        peaks, _ = signal.find_peaks(syl_wave, distance=int(0.11 * env_sr), height=pk_thresh)
        active_dur = max(0.35, active_count * (hop_len / float(sr)))
        syl_rate = float(len(peaks)) / active_dur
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
    """Compute weighted centroid of reference `VoiceAcousticProfile`s for a character role."""
    w_sum = sum(w for _, w in profiles_and_weights) or 1.0
    ws = [w / w_sum for _, w in profiles_and_weights]

    f0_med = sum(p.f0_median_hz * w for (p, _), w in zip(profiles_and_weights, ws))
    if target_f0_override is not None:
        # Blend empirical reference F0 with canonical IB1 dark-fantasy character register
        f0_med = 0.45 * f0_med + 0.55 * float(target_f0_override)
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


def compute_active_speech_rms_dbfs(pcm: np.ndarray, sr: int, gate_db: float = -42.0) -> float:
    """Matches `tools/qa/audit_audio_and_cutscenes.py` active RMS formula."""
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
        rms = float(np.sqrt(np.mean(np.square(mono)) + 1e-12))
        return float(20.0 * math.log10(rms + 1e-12))
    pooled = float(np.sqrt(np.mean(np.square(active)) + 1e-12))
    return float(20.0 * math.log10(pooled + 1e-12))


def cosine_similarity(a: List[float], b: List[float]) -> float:
    va = np.asarray(a, dtype=np.float64)
    vb = np.asarray(b, dtype=np.float64)
    denom = float(np.linalg.norm(va) * np.linalg.norm(vb))
    if denom < 1e-12:
        return 0.0
    return float(np.dot(va, vb) / denom)


def score_vo_clip(
    pcm: np.ndarray,
    sr: int,
    target_profile: VoiceAcousticProfile,
    declared_dur_sec: Optional[float] = None,
    line_id: str = "vo",
) -> dict:
    """
    Comprehensive objective critic for a Pangean VO clip:
      - `timbre_cosine_sim`: 24-band log-mel cosine similarity vs dark-fantasy `.wav` reference
      - `formant_band_l1_db`: L1 distance across 4-band chest/formant envelope
      - `pitch_authority_score`: closeness to dark-fantasy baritone/bass target F0 (in semitones)
      - `hnr_clarity_db`: glottal harmonicity
      - `active_rms_dbfs` & `rms_error_db` vs `-15.0 dBFS`
      - `max_abs_sample`, `clipped_samples`, `dc_offset`, `pad_sec`
    """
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
    pad_sec = round(float(declared_dur_sec) - pcm_dur, 4) if declared_dur_sec is not None else 0.30
    dur_sync_ok = (-0.04 <= pad_sec <= 0.72) if declared_dur_sec is not None else True

    # Composite 0..100 score weighting timbre match, pitch authority, HNR clarity, and mastering accuracy
    timbre_pts = 38.0 * np.clip((timbre_cos + 1.0) * 0.5, 0.0, 1.0) + 12.0 * max(0.0, 1.0 - band_l1 / 8.0)
    pitch_pts = 22.0 * pitch_auth
    hnr_pts = 13.0 * np.clip((prof.hnr_db - 2.0) / 14.0, 0.0, 1.0)
    master_pts = 15.0 * max(0.0, 1.0 - rms_err / 3.0)
    penalty = (20.0 if clipped > 0 else 0.0) + (15.0 if not dur_sync_ok else 0.0) + (10.0 if dc_off > 0.005 else 0.0)
    composite = float(np.clip(timbre_pts + pitch_pts + hnr_pts + master_pts - penalty, 0.0, 100.0))

    return {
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


def score_music_stem(pcm_stereo: np.ndarray, sr: int, track_id: str, do_loop: bool = True) -> dict:
    """Objective orchestral stem critic: harmonic richness, stereo width, loop seam continuity & mastering."""
    arr = np.asarray(pcm_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    overall_rms = float(20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12) + 1e-12))
    max_abs = float(np.max(np.abs(arr)))
    dc_off = float(np.max(np.abs(np.mean(arr, axis=0))))

    # Stereo width (decorrelation in [0.05, 0.65] ideal for wide orchestral hall without phase cancellation)
    l_ch, r_ch = arr[:, 0], arr[:, 1]
    denom = float(np.linalg.norm(l_ch) * np.linalg.norm(r_ch)) + 1e-12
    corr = float(np.dot(l_ch, r_ch) / denom)
    stereo_width = round(max(0.0, 1.0 - corr), 4)

    # Loop boundary continuity (step jump across last sample -> first sample)
    seam_jump = float(np.max(np.abs(arr[-1] - arr[0]))) if do_loop and len(arr) > 2 else 0.0

    # Spectral richness across 5 orchestral bands (sub 45-110, cello/low-brass 110-450, choir 450-1600, pocket 1600-3200, air 3200-9000)
    f_bins, pxx = signal.welch(mono, fs=sr, nperseg=min(4096, len(mono)))
    band_ranges = [(45, 110), (110, 450), (450, 1600), (1600, 3200), (3200, 9000)]
    b_dbs = []
    for flo, fhi in band_ranges:
        msk = (f_bins >= flo) & (f_bins < fhi)
        b_dbs.append(10.0 * math.log10(max(float(np.mean(pxx[msk])) if np.any(msk) else 1e-16, 1e-16)))
    spectral_spread_std = float(np.std(b_dbs))
    # Healthy orchestral mix has balanced bands (std ~ 6..12 dB) + carved 2kHz VO pocket relative to 450-1600 Hz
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


def score_sfx_cue(pcm_stereo: np.ndarray, sr: int, cue_id: str) -> dict:
    """Objective combat/magic/UI SFX critic: onset sharpness, full-spectrum weight & zero clipping."""
    arr = np.asarray(pcm_stereo, dtype=np.float64)
    if arr.ndim == 1:
        arr = np.stack([arr, arr], axis=-1)
    mono = np.mean(arr, axis=1)
    overall_rms = float(20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12) + 1e-12))
    max_abs = float(np.max(np.abs(arr)))
    dc_off = float(np.max(np.abs(np.mean(arr, axis=0))))

    # Onset attack sharpness (peak energy in first 60ms vs overall RMS)
    n_onset = min(len(mono), max(64, int(0.060 * sr)))
    onset_peak = float(np.max(np.abs(mono[:n_onset])))
    crest_db = 20.0 * math.log10(max(max_abs, 1e-9)) - overall_rms

    f_bins, pxx = signal.welch(mono, fs=sr, nperseg=min(2048, len(mono)))
    hi_msk = (f_bins >= 2500.0) & (f_bins <= 12000.0)
    lo_msk = (f_bins >= 55.0) & (f_bins <= 500.0)
    hi_db = 10.0 * math.log10(max(float(np.mean(pxx[hi_msk])) if np.any(hi_msk) else 1e-16, 1e-16))
    lo_db = 10.0 * math.log10(max(float(np.mean(pxx[lo_msk])) if np.any(lo_msk) else 1e-16, 1e-16))

    transient_pts = 35.0 * np.clip(onset_peak / max(max_abs * 0.55, 1e-6), 0.0, 1.0)
    bw_pts = 35.0 * np.clip(1.0 - abs((lo_db - hi_db) - 12.0) / 26.0, 0.0, 1.0)
    headroom_pts = 30.0 * (1.0 if (0.45 <= max_abs <= 0.92 and overall_rms >= -31.0) else 0.4)
    penalty = (25.0 if max_abs > 0.95 else 0.0) + (15.0 if dc_off > 0.005 else 0.0)
    composite = float(np.clip(transient_pts + bw_pts + headroom_pts - penalty, 0.0, 100.0))

    return {
        "cueId": cue_id,
        "overallRmsDbfs": round(overall_rms, 3),
        "maxAbsSample": round(max_abs, 6),
        "dcOffset": round(dc_off, 6),
        "onsetPeakRatio": round(onset_peak / max(max_abs, 1e-9), 4),
        "crestDb": round(crest_db, 3),
        "highBandPresenceDb": round(hi_db - lo_db, 3),
        "compositeScore": round(composite, 3),
    }


def decode_m4a_via_afconvert(m4a_path: Path, sr: int = 44100) -> np.ndarray:
    """Decode an `.m4a` using Apple CoreAudio `/usr/bin/afconvert` (exact match to QA audit)."""
    with tempfile.TemporaryDirectory() as td:
        wav_out = Path(td) / "chk.wav"
        subprocess.run(
            [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{sr}", str(m4a_path), str(wav_out)],
            check=True,
            capture_output=True,
        )
        pcm, _ = sf.read(str(wav_out), dtype="float32", always_2d=True)
        return pcm
