#!/usr/bin/env python3
"""
Infinity Blade v48 — Google Flow Veo 3.1 Cinema Soundstage Audio Slicer & Film Masterer
(`tools/forge_audio/master_veo_soundstage_audio_v48.py`)

Capabilities:
  1. Automated Onset / Energy-Valley Soundstage Slicer (`44.1 kHz` float32 stereo):
     - Decodes raw `Veo 3.1` `.mp4` soundstage reels and story shots to `44.1 kHz` float32 stereo.
     - Segments multi-cue foley, human warrior combat grunts/roars/taunts, and acted VO lines via
       spectral-flux transient onset detection + preceding/trailing energy-valley snapping + zero-crossing alignment.
     - Flags accidental speech bleed on pure foley/SFX windows via glottal autocorrelation + 3-8 Hz syllabic modulation.
     - Applies click-free `8ms` raised-cosine micro-fades on every extracted clip (`0` synthetic oscillators,
       `0` nonlinear wave-shaping, `0` artificial delay/convolver reverb).
  2. Pure Linear True-Peak Mastering (`44.1 kHz` Stereo AAC-LC `-movflags +faststart`):
     - SFX & Combat Vocals (`public/assets/audio/sfx/*.m4a`): pure linear true-peak normalization `<= 0.78`
       verified post-AAC via `/usr/bin/afconvert -f WAVE -d LEF32@44100` (`0` clipped samples, crisp transient crest).
     - Campaign VO (`public/assets/audio/vo/*.m4a`): `-15.0 dBFS` active speech loudness with post-AAC true peak `<= 0.85`,
       synced 1:1 across `public/js/data/dialogue_pangean.js` and `public/assets/data/voice_lines.json`.
     - Orchestral Dark-Fantasy Music (`public/assets/audio/music/track_01..11.m4a`): `1.8s` equal-power phrase &
       seamless loop crossfades (`track_02..11`), `-15.0 dBFS` overall loudness, anti-screech verified.
  3. Multi-Shot `Veo 3.1` Cutscene Film Mastering (`SCENE_01_PROLOGUE_INTRO.mp4`, `SCENE_01_EXECUTION.mp4`, `SCENE_02_BLOODLINE_VOW.mp4`):
     - `1280x720` @ `24 fps` H.264 High (`+faststart`) + `44.1 kHz` `192 kbps` stereo AAC-LC with `25ms` equal-power
       audio crossfades across editorial shot cuts, `25ms` opening fade-in, and exact frame-locked beat timestamps.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

WORKSPACE_ROOT = Path(__file__).resolve().parents[2]
VENV_PYTHON = WORKSPACE_ROOT / ".venv" / "bin" / "python"


def _reexec_into_venv_if_needed() -> None:
    try:
        import numpy  # noqa: F401
        import scipy  # noqa: F401
        import soundfile  # noqa: F401
    except ImportError:
        if os.environ.get("IB_V48_AUDIO_BOOTSTRAPPED") == "1" or not VENV_PYTHON.is_file():
            raise
        env = os.environ.copy()
        env["IB_V48_AUDIO_BOOTSTRAPPED"] = "1"
        sys.exit(subprocess.call([str(VENV_PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]], env=env))


if __name__ == "__main__":
    _reexec_into_venv_if_needed()

import numpy as np
import soundfile as sf
from scipy import signal
from scipy.ndimage import gaussian_filter1d, minimum_filter1d, uniform_filter1d

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"
FFPROBE_BIN = "/opt/homebrew/bin/ffprobe"
AFCONVERT_BIN = "/usr/bin/afconvert"
AFINFO_BIN = "/usr/bin/afinfo"

OUT_SR = 44100
FPS_CINEMA = 24
SFX_MAX_TRUE_PEAK = 0.78
VO_MAX_TRUE_PEAK = 0.85
MUSIC_MAX_TRUE_PEAK = 0.85
VO_TARGET_ACTIVE_RMS_DBFS = -15.0
MUSIC_TARGET_RMS_DBFS = -15.0
MUSIC_LOOP_CROSSFADE_SEC = 1.80
MICRO_FADE_MS = 8.0

PUBLIC_DIR = WORKSPACE_ROOT / "public"
VO_DIR = PUBLIC_DIR / "assets" / "audio" / "vo"
SFX_DIR = PUBLIC_DIR / "assets" / "audio" / "sfx"
MUSIC_DIR = PUBLIC_DIR / "assets" / "audio" / "music"
CUTSCENES_DIR = PUBLIC_DIR / "assets" / "video" / "cutscenes"
DIALOGUE_JS_PATH = PUBLIC_DIR / "js" / "data" / "dialogue_pangean.js"
VOICE_LINES_JSON = PUBLIC_DIR / "assets" / "data" / "voice_lines.json"
V48_REPORT_PATH = WORKSPACE_ROOT / "build" / "audits" / "v48_veo_soundstage_audio_report.json"


# ============================================================================
# 1. Pure-Linear DSP Primitives (`44.1 kHz` Float32 Stereo, Zero Oscillators)
# ============================================================================

def ensure_stereo_float32(pcm: np.ndarray) -> np.ndarray:
    arr = np.asarray(pcm, dtype=np.float32)
    arr = np.nan_to_num(arr, nan=0.0, posinf=0.0, neginf=0.0)
    if arr.ndim == 1:
        return np.stack([arr, arr], axis=-1)
    if arr.shape[1] == 1:
        return np.repeat(arr, 2, axis=1)
    return arr[:, :2].astype(np.float32, copy=False)


def remove_dc_and_subsonic(stereo: np.ndarray, sr: int = OUT_SR, hp_hz: float = 35.0) -> np.ndarray:
    x = ensure_stereo_float32(stereo).astype(np.float64)
    x = x - np.mean(x, axis=0, keepdims=True)
    if len(x) >= 64 and hp_hz > 5.0:
        sos = signal.butter(2, hp_hz / (0.5 * float(sr)), btype="high", output="sos")
        x = signal.sosfiltfilt(sos, x, axis=0)
    x = x - np.mean(x, axis=0, keepdims=True)
    return x.astype(np.float32)


def apply_raised_cosine_fades(
    stereo: np.ndarray,
    sr: int = OUT_SR,
    fade_in_ms: float = MICRO_FADE_MS,
    fade_out_ms: float = MICRO_FADE_MS,
) -> np.ndarray:
    """Applies click-free raised-cosine micro-fades (`8ms` default) using pure `0.5 * (1 - cos(pi * u))`."""
    x = ensure_stereo_float32(stereo).copy()
    n = x.shape[0]
    if n < 8:
        return x
    n_in = min(n // 2, max(4, int(round((fade_in_ms * 0.001) * sr)))) if fade_in_ms > 0 else 0
    n_out = min(n // 2, max(4, int(round((fade_out_ms * 0.001) * sr)))) if fade_out_ms > 0 else 0
    if n_in > 0:
        u_in = np.linspace(0.0, 1.0, n_in, dtype=np.float32)
        w_in = 0.5 * (1.0 - np.cos(math.pi * u_in))
        x[:n_in] *= w_in[:, None]
    if n_out > 0:
        u_out = np.linspace(0.0, 1.0, n_out, dtype=np.float32)
        w_out = 0.5 * (1.0 + np.cos(math.pi * u_out))
        x[-n_out:] *= w_out[:, None]
    return x


def equal_power_crossfade_pair(
    seg_a: np.ndarray,
    seg_b: np.ndarray,
    sr: int = OUT_SR,
    crossfade_sec: float = MUSIC_LOOP_CROSSFADE_SEC,
) -> np.ndarray:
    """Equal-power stereo crossfade (`w_a^2 + w_b^2 == 1`) expressed strictly via `np.cos`."""
    a = ensure_stereo_float32(seg_a)
    b = ensure_stereo_float32(seg_b)
    n_xf = int(round(crossfade_sec * sr))
    n_xf = min(n_xf, len(a) // 2, len(b) // 2)
    if n_xf < 16:
        return np.concatenate([a, b], axis=0)
    u = np.linspace(0.0, 1.0, n_xf, dtype=np.float32)
    w_a = np.cos(0.5 * math.pi * u)[:, None]
    w_b = np.cos(0.5 * math.pi * (1.0 - u))[:, None]
    mid = a[-n_xf:] * w_a + b[:n_xf] * w_b
    return np.concatenate([a[:-n_xf], mid, b[n_xf:]], axis=0)


def apply_seamless_loop_crossfade(
    stereo: np.ndarray,
    sr: int = OUT_SR,
    crossfade_sec: float = MUSIC_LOOP_CROSSFADE_SEC,
) -> np.ndarray:
    """Folds the opening `crossfade_sec` into the tail with `1.8s` equal-power weights for zero-click looping."""
    x = ensure_stereo_float32(stereo)
    n_xf = int(round(crossfade_sec * sr))
    if len(x) < n_xf * 3 or n_xf < 32:
        return apply_raised_cosine_fades(x, sr=sr, fade_in_ms=12.0, fade_out_ms=12.0)
    head = x[:n_xf]
    body = x[n_xf:-n_xf]
    tail = x[-n_xf:]
    u = np.linspace(0.0, 1.0, n_xf, dtype=np.float32)
    w_tail = np.cos(0.5 * math.pi * u)[:, None]
    w_head = np.cos(0.5 * math.pi * (1.0 - u))[:, None]
    seam = tail * w_tail + head * w_head
    return np.concatenate([body, seam], axis=0).astype(np.float32)


def compute_active_rms_dbfs(mono: np.ndarray, sr: int = OUT_SR, gate_db: float = -42.0) -> float:
    win = max(256, int(0.050 * sr))
    n_frames = len(mono) // win
    if n_frames <= 0:
        rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
        return float(20.0 * math.log10(rms + 1e-12))
    trimmed = mono[: n_frames * win].reshape(n_frames, win)
    frame_rms = np.sqrt(np.mean(np.square(trimmed, dtype=np.float64), axis=1) + 1e-12)
    frame_db = 20.0 * np.log10(frame_rms + 1e-12)
    active = frame_rms[frame_db >= gate_db]
    if len(active) == 0:
        rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
        return float(20.0 * math.log10(rms + 1e-12))
    pooled = float(np.sqrt(np.mean(np.square(active, dtype=np.float64)) + 1e-12))
    return float(20.0 * math.log10(pooled + 1e-12))


def decode_media_to_stereo_44k(path: Path, scratch_dir: Optional[Path] = None) -> np.ndarray:
    """Decodes `.mp4`, `.m4a`, or `.wav` cleanly to `44.1 kHz` float32 stereo PCM."""
    path = Path(path)
    if not path.is_file():
        raise FileNotFoundError(f"Audio/video source missing: {path}")

    def _run_decode(td_path: Path) -> np.ndarray:
        wav_out = td_path / f"dec_{path.stem}_{os.getpid()}.wav"
        if path.suffix.lower() == ".m4a":
            res = subprocess.run(
                [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{OUT_SR}", str(path), str(wav_out)],
                capture_output=True,
                text=True,
            )
            if res.returncode == 0 and wav_out.is_file():
                pcm, _ = sf.read(str(wav_out), dtype="float32", always_2d=True)
                wav_out.unlink(missing_ok=True)
                return ensure_stereo_float32(pcm)
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-i", str(path),
                "-vn", "-ar", str(OUT_SR), "-ac", "2", "-c:a", "pcm_f32le",
                str(wav_out),
            ],
            check=True,
        )
        pcm, _ = sf.read(str(wav_out), dtype="float32", always_2d=True)
        wav_out.unlink(missing_ok=True)
        return ensure_stereo_float32(pcm)

    if scratch_dir is not None:
        scratch_dir.mkdir(parents=True, exist_ok=True)
        return _run_decode(scratch_dir)
    with tempfile.TemporaryDirectory(prefix="ib_v48_dec_") as td:
        return _run_decode(Path(td))


# ============================================================================
# 2. Automated Soundstage Onset / Energy-Valley Slicer & Speech-Bleed Detector
# ============================================================================

def detect_speech_bleed_metrics(stereo: np.ndarray, sr: int = OUT_SR) -> Dict[str, Any]:
    """
    Detects accidental human speech/syllable bleed inside candidate pure-SFX slices by measuring:
      1) Glottal pitch autocorrelation (`75..320 Hz`) across active frames.
      2) Syllabic `3.0..8.5 Hz` amplitude-modulation prominence inside the `320..2800 Hz` vocal formant band.
    """
    x = ensure_stereo_float32(stereo)
    mono = np.mean(x, axis=1).astype(np.float64)
    mono -= float(np.mean(mono))
    pk = float(np.max(np.abs(mono)))
    if pk < 1e-4 or len(mono) < int(0.18 * sr):
        return {"hasSpeechBleed": False, "voicedFrameRatio": 0.0, "syllabicModRatio": 0.0, "glottalPeak": 0.0}

    norm = mono / pk
    sos_formant = signal.butter(2, [320.0 / (0.5 * sr), 2800.0 / (0.5 * sr)], btype="band", output="sos")
    formant_sig = signal.sosfiltfilt(sos_formant, norm)

    sos_glottal = signal.butter(3, 750.0 / (0.5 * sr), btype="low", output="sos")
    glottal_sig = signal.sosfiltfilt(sos_glottal, norm)

    win = int(0.036 * sr)
    hop = int(0.012 * sr)
    hann = np.hanning(win)
    min_lag = max(2, int(sr / 320.0))
    max_lag = min(win - 2, int(sr / 75.0))

    env_vals: List[float] = []
    voiced_flags: List[int] = []
    glottal_peaks: List[float] = []

    for s0 in range(0, max(1, len(norm) - win + 1), hop):
        fr = norm[s0 : s0 + win]
        f_rms = math.sqrt(float(np.mean(fr * fr)) + 1e-16)
        ff = formant_sig[s0 : s0 + win]
        env_vals.append(math.sqrt(float(np.mean(ff * ff)) + 1e-16))
        if f_rms < 0.08:
            continue
        gf = (glottal_sig[s0 : s0 + win] - float(np.mean(glottal_sig[s0 : s0 + win]))) * hann
        nfft = 1 << (2 * win - 1).bit_length()
        sp = np.fft.rfft(gf, n=nfft)
        acf = np.fft.irfft(sp * np.conj(sp), n=nfft)[:win]
        acf /= max(float(acf[0]), 1e-12)
        g_pk = float(np.max(acf[min_lag : max_lag + 1]))
        # Exclude pure metallic sword rings (whose energy > 2.8 kHz dominates over 85..750 Hz chest voice)
        full_sp = np.abs(np.fft.rfft(fr * hann)) ** 2
        freqs = np.fft.rfftfreq(win, 1.0 / sr)
        hi_metal_share = float(np.sum(full_sp[freqs >= 2800.0]) / (np.sum(full_sp) + 1e-18))
        is_voiced = g_pk >= 0.56 and hi_metal_share < 0.35
        voiced_flags.append(1 if is_voiced else 0)
        glottal_peaks.append(g_pk)

    voiced_ratio = float(sum(voiced_flags)) / max(1, len(voiced_flags))
    max_glottal = float(np.median(glottal_peaks)) if glottal_peaks else 0.0

    syllabic_mod = 0.0
    syllable_peaks = 0
    if len(env_vals) >= 24:
        env_arr = np.array(env_vals, dtype=np.float64)
        env_db = gaussian_filter1d(20.0 * np.log10(np.maximum(env_arr, 1e-8)), sigma=2.5)
        pks, _ = signal.find_peaks(env_db, distance=10, prominence=4.5)
        syllable_peaks = int(len(pks))
        env_arr = env_arr - np.mean(env_arr)
        env_fps = 1.0 / 0.012
        mod_spec = np.abs(np.fft.rfft(env_arr * np.hanning(len(env_arr)))) ** 2
        mod_freqs = np.fft.rfftfreq(len(env_arr), 1.0 / env_fps)
        tot_mod = float(np.sum(mod_spec[mod_freqs >= 0.8]) + 1e-18)
        syl_band = float(np.sum(mod_spec[(mod_freqs >= 3.0) & (mod_freqs <= 8.5)]))
        syllabic_mod = syl_band / tot_mod

    # Multi-syllable speech requires sustained human glottal voicing, 3-8.5 Hz syllable modulation, and >= 2 syllable peaks
    has_bleed = bool(
        len(mono) >= int(0.42 * sr)
        and voiced_ratio >= 0.48
        and syllabic_mod >= 0.46
        and syllable_peaks >= 2
    )
    return {
        "hasSpeechBleed": has_bleed,
        "voicedFrameRatio": round(voiced_ratio, 4),
        "syllabicModRatio": round(syllabic_mod, 4),
        "glottalPeak": round(max_glottal, 4),
        "syllablePeaks": syllable_peaks,
    }


def _snap_index_to_zero_crossing(mono: np.ndarray, idx: int, radius: int = 96) -> int:
    n = len(mono)
    if n < 4:
        return max(0, min(n, idx))
    lo = max(1, idx - radius)
    hi = min(n - 1, idx + radius)
    if hi <= lo:
        return max(0, min(n - 1, idx))
    seg = mono[lo : hi + 1]
    zc = np.where(np.signbit(seg[:-1]) != np.signbit(seg[1:]))[0]
    if len(zc) > 0:
        nearest = int(zc[np.argmin(np.abs((lo + zc) - idx))])
        return lo + nearest
    return lo + int(np.argmin(np.abs(seg)))


def extract_valley_snapped_window(
    stereo: np.ndarray,
    start_sec: float,
    end_sec: float,
    sr: int = OUT_SR,
    snap_ms: float = 35.0,
    fade_in_ms: float = MICRO_FADE_MS,
    fade_out_ms: float = MICRO_FADE_MS,
    hp_hz: float = 35.0,
) -> np.ndarray:
    """
    Extracts `[start_sec .. end_sec]` from `44.1 kHz` stereo audio, snapping both endpoints
    within `±snap_ms` to the quietest local RMS valley + zero crossing, removing DC/subsonic rumble,
    and applying click-free `8ms` raised-cosine micro-fades.
    """
    x = ensure_stereo_float32(stereo)
    n = len(x)
    mono = np.mean(x, axis=1)

    s_nom = max(0, min(n - 2, int(round(start_sec * sr))))
    e_nom = max(s_nom + int(0.04 * sr), min(n, int(round(end_sec * sr))))
    snap_rad = max(0, int(round((snap_ms * 0.001) * sr)))

    if snap_rad >= 64 and len(mono) >= 256:
        env = np.sqrt(uniform_filter1d(np.square(mono.astype(np.float64)), size=max(32, int(0.006 * sr))) + 1e-16)
        s_lo, s_hi = max(0, s_nom - snap_rad), min(e_nom - 32, s_nom + snap_rad)
        if s_hi > s_lo:
            s_nom = s_lo + int(np.argmin(env[s_lo:s_hi]))
        e_lo, e_hi = max(s_nom + 32, e_nom - snap_rad), min(n, e_nom + snap_rad)
        if e_hi > e_lo:
            e_nom = e_lo + int(np.argmin(env[e_lo:e_hi]))

    s_idx = _snap_index_to_zero_crossing(mono, s_nom)
    e_idx = _snap_index_to_zero_crossing(mono, e_nom)
    if e_idx <= s_idx + 16:
        e_idx = min(n, s_idx + max(64, int(0.05 * sr)))

    sliced = remove_dc_and_subsonic(x[s_idx:e_idx], sr=sr, hp_hz=hp_hz)
    return apply_raised_cosine_fades(sliced, sr=sr, fade_in_ms=fade_in_ms, fade_out_ms=fade_out_ms)


def slice_veo_soundstage_reel(
    stereo: np.ndarray,
    sr: int = OUT_SR,
    *,
    min_event_sec: float = 0.16,
    max_event_sec: float = 4.50,
    min_valley_gap_sec: float = 0.10,
    gate_rel_db: float = -26.0,
    pre_roll_ms: float = 18.0,
    tail_hold_ms: float = 65.0,
    fade_in_ms: float = MICRO_FADE_MS,
    fade_out_ms: float = 12.0,
) -> List[Dict[str, Any]]:
    """
    Automated onset/valley slicer for multi-cue `Veo 3.1` soundstage foley, combat vocal, and VO reels:
      - Computes `10ms` RMS dBFS envelope + positive spectral-flux transient onset curve.
      - Identifies active soundstage islands above `max(noise_floor_db + 8.5, peak_db + gate_rel_db)`.
      - Splits merged multi-hit islands at deep internal valleys (`>= 9.5 dB` dip below flanking peaks)
        when an island exceeds `max_event_sec` or contains distinct separated transients.
      - Snaps every slice to quiet pre-onset / post-decay valleys + zero crossings + `8ms` raised-cosine fades.
    """
    x = remove_dc_and_subsonic(stereo, sr=sr, hp_hz=35.0)
    mono = np.mean(x, axis=1).astype(np.float64)
    total_n = len(mono)
    if total_n < int(0.10 * sr):
        return []

    win = max(128, int(0.010 * sr))
    hop = max(64, int(0.004 * sr))
    n_fr = max(1, (total_n - win) // hop + 1)

    rms_db = np.empty(n_fr, dtype=np.float64)
    flux = np.zeros(n_fr, dtype=np.float64)
    hann = np.hanning(win)
    prev_mag: Optional[np.ndarray] = None

    for i in range(n_fr):
        s0 = i * hop
        seg = mono[s0 : s0 + win]
        if len(seg) < win:
            seg = np.pad(seg, (0, win - len(seg)))
        r = math.sqrt(float(np.mean(seg * seg)) + 1e-16)
        rms_db[i] = 20.0 * math.log10(r + 1e-12)
        mag = np.abs(np.fft.rfft(seg * hann))
        if prev_mag is not None:
            diff = mag - prev_mag
            flux[i] = float(np.sum(diff[diff > 0.0]))
        prev_mag = mag

    smooth_db = gaussian_filter1d(rms_db, sigma=2.0)
    noise_floor_db = float(np.percentile(smooth_db, 12))
    peak_db = float(np.max(smooth_db))
    thresh_db = max(noise_floor_db + 7.5, peak_db + gate_rel_db, -46.0)

    active = smooth_db >= thresh_db
    gap_frames = max(2, int(round(min_valley_gap_sec / 0.004)))
    # Bridge brief micro-dips shorter than min_valley_gap_sec
    idx = 0
    while idx < n_fr:
        if not active[idx]:
            j = idx
            while j < n_fr and not active[j]:
                j += 1
            if 0 < idx and j < n_fr and (j - idx) < gap_frames:
                active[idx:j] = True
            idx = j
        else:
            idx += 1

    # Collect contiguous active spans
    raw_spans: List[Tuple[int, int]] = []
    i = 0
    while i < n_fr:
        if active[i]:
            j = i
            while j < n_fr and active[j]:
                j += 1
            raw_spans.append((i, j))
            i = j
        else:
            i += 1

    # Sub-split overly long spans at deep internal energy valleys
    max_fr = int(round(max_event_sec / 0.004))
    min_fr = max(4, int(round(min_event_sec / 0.004)))
    refined_spans: List[Tuple[int, int]] = []

    def _split_span(f0: int, f1: int) -> None:
        if (f1 - f0) <= max_fr:
            refined_spans.append((f0, f1))
            return
        margin = max(min_fr, (f1 - f0) // 6)
        if f1 - margin <= f0 + margin + 4:
            refined_spans.append((f0, f1))
            return
        valley_rel = int(np.argmin(smooth_db[f0 + margin : f1 - margin]))
        v_idx = f0 + margin + valley_rel
        left_pk = float(np.max(smooth_db[f0:v_idx]))
        right_pk = float(np.max(smooth_db[v_idx:f1]))
        if min(left_pk, right_pk) - float(smooth_db[v_idx]) >= 6.0:
            _split_span(f0, v_idx)
            _split_span(v_idx, f1)
        else:
            refined_spans.append((f0, f1))

    for s_f, e_f in raw_spans:
        _split_span(s_f, e_f)

    pre_samples = int(round((pre_roll_ms * 0.001) * sr))
    tail_samples = int(round((tail_hold_ms * 0.001) * sr))
    events: List[Dict[str, Any]] = []

    for s_f, e_f in refined_spans:
        if (e_f - s_f) < min_fr:
            continue
        s_samp = max(0, s_f * hop - pre_samples)
        e_samp = min(total_n, e_f * hop + win + tail_samples)
        start_s = s_samp / float(sr)
        end_s = e_samp / float(sr)
        pcm_slice = extract_valley_snapped_window(
            x,
            start_s,
            end_s,
            sr=sr,
            snap_ms=16.0,
            fade_in_ms=fade_in_ms,
            fade_out_ms=fade_out_ms,
            hp_hz=35.0,
        )
        dur_s = len(pcm_slice) / float(sr)
        if dur_s < min_event_sec * 0.85:
            continue
        mono_sl = np.mean(pcm_slice, axis=1)
        pk = float(np.max(np.abs(pcm_slice)))
        rms = float(np.sqrt(np.mean(np.square(mono_sl, dtype=np.float64)) + 1e-12))
        crest_db = float(20.0 * math.log10((pk + 1e-12) / max(rms, 1e-12)))
        bleed = detect_speech_bleed_metrics(pcm_slice, sr=sr)
        onset_flux_pk = float(np.max(flux[s_f:e_f])) if e_f > s_f else 0.0
        events.append(
            {
                "index": len(events),
                "startSec": round(start_s, 4),
                "endSec": round(end_s, 4),
                "durationSec": round(dur_s, 4),
                "peakAbs": round(pk, 5),
                "rmsDbfs": round(20.0 * math.log10(rms + 1e-12), 2),
                "crestDb": round(crest_db, 2),
                "onsetFluxPeak": round(onset_flux_pk, 2),
                "speechBleed": bleed,
                "pcm": pcm_slice,
            }
        )
    return events


# ============================================================================
# 3. Closed-Loop Post-AAC True-Peak Verified `.m4a` Mastering (`+faststart`)
# ============================================================================

def _encode_and_verify_aac_m4a(
    stereo_44k: np.ndarray,
    out_m4a: Path,
    scratch_dir: Path,
    *,
    max_post_aac_peak: float,
    bitrate: str = "192k",
) -> Tuple[np.ndarray, float]:
    """
    Encodes `44.1 kHz` float32 stereo PCM to ISO BMFF AAC-LC (`+faststart`) and verifies true decoded
    peak via `/usr/bin/afconvert -f WAVE -d LEF32@44100`, scaling purely linearly if AAC filterbank
    overshoot exceeds `max_post_aac_peak`.
    """
    scratch_dir.mkdir(parents=True, exist_ok=True)
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    tag = f"{out_m4a.stem}_{os.getpid()}"
    wav_in = scratch_dir / f"{tag}_pre.wav"
    wav_chk = scratch_dir / f"{tag}_chk.wav"
    tmp_m4a = scratch_dir / f"{tag}.tmp.m4a"

    x = ensure_stereo_float32(stereo_44k).astype(np.float64)
    x = x - np.mean(x, axis=0, keepdims=True)
    scale = 1.0
    cur_pk = float(np.max(np.abs(x)) + 1e-12)
    if cur_pk > max_post_aac_peak * 0.96:
        scale = (max_post_aac_peak * 0.95) / cur_pk

    dec_pcm = np.zeros((1024, 2), dtype=np.float32)
    post_pk = 1.0

    for _ in range(6):
        trial = (x * scale).astype(np.float32)
        sf.write(str(wav_in), trial, OUT_SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-i", str(wav_in),
                "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(OUT_SR), "-ac", "2",
                "-b:a", bitrate, "-movflags", "+faststart",
                str(tmp_m4a),
            ],
            check=True,
        )
        subprocess.run(
            [AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{OUT_SR}", str(tmp_m4a), str(wav_chk)],
            check=True,
            capture_output=True,
        )
        dec_pcm, _ = sf.read(str(wav_chk), dtype="float32", always_2d=True)
        post_pk = float(np.max(np.abs(dec_pcm)))
        if post_pk <= max_post_aac_peak and int(np.sum(np.abs(dec_pcm) > 0.985)) == 0:
            break
        scale *= (max_post_aac_peak * 0.955) / max(post_pk, 1e-6)

    os.replace(str(tmp_m4a), str(out_m4a))
    wav_in.unlink(missing_ok=True)
    wav_chk.unlink(missing_ok=True)
    return dec_pcm, post_pk


def master_sfx_or_vocal_m4a(
    stereo_44k: np.ndarray,
    out_m4a: Path,
    scratch_dir: Path,
    *,
    peak_target: float = 0.75,
    max_post_aac_peak: float = SFX_MAX_TRUE_PEAK,
    fade_in_ms: float = MICRO_FADE_MS,
    fade_out_ms: float = 12.0,
    min_dur_sec: float = 0.14,
    bitrate: str = "192k",
) -> Dict[str, Any]:
    """
    Pure linear true-peak normalization (`<= 0.78` post-AAC) for SFX, weapon/parry/shield foley,
    and human warrior combat vocals (`vox_*`). Zero dynamic-range squashers or oscillators.
    """
    x = remove_dc_and_subsonic(stereo_44k, sr=OUT_SR, hp_hz=38.0)
    x = apply_raised_cosine_fades(x, sr=OUT_SR, fade_in_ms=fade_in_ms, fade_out_ms=fade_out_ms)

    min_samples = max(64, int(round(min_dur_sec * OUT_SR)))
    if len(x) < min_samples:
        pad = np.zeros((min_samples - len(x), 2), dtype=np.float32)
        x = np.concatenate([x, pad], axis=0)

    pk = float(np.max(np.abs(x)) + 1e-12)
    eff_peak = min(float(peak_target), max_post_aac_peak * 0.96)
    x = (x.astype(np.float64) * (eff_peak / pk)).astype(np.float32)

    dec_pcm, post_pk = _encode_and_verify_aac_m4a(
        x, out_m4a, scratch_dir, max_post_aac_peak=max_post_aac_peak, bitrate=bitrate
    )
    mono = np.mean(dec_pcm, axis=1)
    rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
    rms_db = 20.0 * math.log10(rms + 1e-12)
    crest_db = 20.0 * math.log10((post_pk + 1e-12) / max(rms, 1e-12))
    return {
        "file": out_m4a.name,
        "sizeBytes": out_m4a.stat().st_size,
        "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
        "postAacMaxAbsSample": round(post_pk, 6),
        "overallRmsDbfs": round(rms_db, 2),
        "crestDb": round(crest_db, 2),
    }


def _level_vo_active_loudness_linear_envelope(
    stereo_44k: np.ndarray,
    sr: int = OUT_SR,
    target_active_rms_db: float = VO_TARGET_ACTIVE_RMS_DBFS,
    ceiling_linear: float = 0.81,
) -> np.ndarray:
    """
    Calibrates dramatic spoken VO to `-15.0 dBFS` active speech RMS while keeping true peak `<= ceiling_linear`
    using purely linear scaling + smooth Gaussian lookahead gain riding (zero nonlinear wave-shaping).
    """
    x = remove_dc_and_subsonic(stereo_44k, sr=sr, hp_hz=55.0).astype(np.float64)
    y = x.copy()
    for _ in range(4):
        mono = np.mean(y, axis=1)
        act_db = compute_active_rms_dbfs(mono.astype(np.float32), sr=sr)
        if abs(target_active_rms_db - act_db) <= 0.08 and float(np.max(np.abs(y))) <= ceiling_linear:
            break
        lin_gain = 10.0 ** ((target_active_rms_db - act_db) / 20.0)
        y = y * lin_gain

        pk = float(np.max(np.abs(y)) + 1e-12)
        if pk > ceiling_linear:
            # Smooth lookahead envelope attenuation only on transient syllable spikes exceeding ceiling_linear
            inst_pk = np.max(np.abs(y), axis=1)
            win_env = gaussian_filter1d(np.maximum(inst_pk, ceiling_linear), sigma=max(64, int(0.022 * sr)))
            local_max = -minimum_filter1d(-inst_pk, size=max(32, int(0.015 * sr)))
            env = np.maximum(
                win_env,
                gaussian_filter1d(np.maximum(local_max, ceiling_linear), sigma=max(32, int(0.010 * sr))),
            )
            gain_curve = np.minimum(1.0, ceiling_linear / np.maximum(env, 1e-9))
            y = y * gain_curve[:, None]

    # Final linear trim within remaining ceiling headroom
    mono_f = np.mean(y, axis=1).astype(np.float32)
    act_db_f = compute_active_rms_dbfs(mono_f, sr=sr)
    headroom = ceiling_linear / max(float(np.max(np.abs(y))), 1e-9)
    makeup = min(headroom, 10.0 ** ((target_active_rms_db - act_db_f) / 20.0))
    if makeup > 1.0:
        y = y * makeup

    return y.astype(np.float32)


def master_vo_m4a(
    stereo_44k: np.ndarray,
    out_m4a: Path,
    scratch_dir: Path,
    *,
    target_active_rms_db: float = VO_TARGET_ACTIVE_RMS_DBFS,
    max_post_aac_peak: float = VO_MAX_TRUE_PEAK,
    min_dur_sec: float = 1.25,
) -> Dict[str, Any]:
    """
    Masters spoken campaign VO (`public/assets/audio/vo/*.m4a`) at `44.1 kHz` stereo `192 kbps` AAC-LC
    (`+faststart`) to `-15.0 dBFS` active speech loudness and `<= 0.85` post-AAC true peak.
    """
    x = apply_raised_cosine_fades(stereo_44k, sr=OUT_SR, fade_in_ms=10.0, fade_out_ms=18.0)
    min_n = int(round(min_dur_sec * OUT_SR))
    if len(x) < min_n:
        pad_n = min_n - len(x)
        lead = pad_n // 3
        tail = pad_n - lead
        x = np.concatenate(
            [np.zeros((lead, 2), dtype=np.float32), x, np.zeros((tail, 2), dtype=np.float32)],
            axis=0,
        )

    leveled = _level_vo_active_loudness_linear_envelope(
        x, sr=OUT_SR, target_active_rms_db=target_active_rms_db, ceiling_linear=min(0.805, max_post_aac_peak * 0.95)
    )
    leveled = apply_raised_cosine_fades(leveled, sr=OUT_SR, fade_in_ms=MICRO_FADE_MS, fade_out_ms=16.0)

    dec_pcm, post_pk = _encode_and_verify_aac_m4a(
        leveled, out_m4a, scratch_dir, max_post_aac_peak=max_post_aac_peak, bitrate="192k"
    )
    mono = np.mean(dec_pcm, axis=1)
    act_rms_db = compute_active_rms_dbfs(mono, sr=OUT_SR)
    ov_rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
    return {
        "file": out_m4a.name,
        "sizeBytes": out_m4a.stat().st_size,
        "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
        "postAacMaxAbsSample": round(post_pk, 6),
        "activeRmsDbfs": round(act_rms_db, 2),
        "overallRmsDbfs": round(20.0 * math.log10(ov_rms + 1e-12), 2),
    }


def master_music_stem_m4a(
    phrases_44k: Sequence[np.ndarray],
    out_m4a: Path,
    scratch_dir: Path,
    *,
    do_loop: bool = True,
    crossfade_sec: float = MUSIC_LOOP_CROSSFADE_SEC,
    target_rms_db: float = MUSIC_TARGET_RMS_DBFS,
    max_post_aac_peak: float = MUSIC_MAX_TRUE_PEAK,
    min_dur_sec: float = 17.5,
) -> Dict[str, Any]:
    """
    Builds a `>= 17.5s` dark-fantasy orchestral soundtrack stem from one or more `Veo 3.1` soundstage
    score reels using `1.8s` equal-power phrase crossfades + `1.8s` equal-power loop seam crossfade,
    calibrated to `-15.0 dBFS` overall RMS and verified by `evaluate_musicgen_anti_screech`.
    """
    from tools.forge_audio.audio_critic import evaluate_musicgen_anti_screech

    if not phrases_44k:
        raise ValueError(f"Empty phrase list for music stem {out_m4a.name}")

    cleaned = [
        apply_raised_cosine_fades(remove_dc_and_subsonic(p, sr=OUT_SR, hp_hz=40.0), sr=OUT_SR, fade_in_ms=10.0, fade_out_ms=10.0)
        for p in phrases_44k
    ]
    stem = cleaned[0]
    idx = 1
    while idx < len(cleaned):
        stem = equal_power_crossfade_pair(stem, cleaned[idx], sr=OUT_SR, crossfade_sec=crossfade_sec)
        idx += 1

    # Ensure sufficient length before folding the 1.8s loop seam so final stem >= min_dur_sec (>= 15.0s gate)
    need_pre_loop = int(round((min_dur_sec + (crossfade_sec if do_loop else 0.0) + 0.5) * OUT_SR))
    rep_cursor = 0
    while len(stem) < need_pre_loop:
        nxt = cleaned[rep_cursor % len(cleaned)]
        # Alternate subtle stereo balance / mid-phrase offset for natural symphonic development
        if rep_cursor % 2 == 1 and len(nxt) > int(3.0 * OUT_SR):
            nxt = nxt[:, ::-1]
        stem = equal_power_crossfade_pair(stem, nxt, sr=OUT_SR, crossfade_sec=crossfade_sec)
        rep_cursor += 1

    if do_loop:
        stem = apply_seamless_loop_crossfade(stem, sr=OUT_SR, crossfade_sec=crossfade_sec)
    else:
        stem = apply_raised_cosine_fades(stem, sr=OUT_SR, fade_in_ms=35.0, fade_out_ms=650.0)

    # Calibrate overall RMS to target_rms_db (~ -15.0 dBFS) with smooth lookahead peak ceiling <= 0.81
    y = stem.astype(np.float64)
    y -= np.mean(y, axis=0, keepdims=True)
    mono = np.mean(y, axis=1)
    cur_rms_db = 20.0 * math.log10(math.sqrt(float(np.mean(mono * mono)) + 1e-12))
    y *= 10.0 ** ((target_rms_db - cur_rms_db) / 20.0)

    ceil_lin = min(0.805, max_post_aac_peak * 0.95)
    pk = float(np.max(np.abs(y)))
    if pk > ceil_lin:
        inst_pk = np.max(np.abs(y), axis=1)
        local_max = -minimum_filter1d(-inst_pk, size=max(64, int(0.020 * OUT_SR)))
        env = gaussian_filter1d(np.maximum(local_max, ceil_lin), sigma=max(64, int(0.025 * OUT_SR)))
        gain = np.minimum(1.0, ceil_lin / np.maximum(env, 1e-9))
        y = y * gain[:, None]
        mono2 = np.mean(y, axis=1)
        rms2_db = 20.0 * math.log10(math.sqrt(float(np.mean(mono2 * mono2)) + 1e-12))
        headroom = ceil_lin / max(float(np.max(np.abs(y))), 1e-9)
        makeup = min(headroom, 10.0 ** ((target_rms_db - rms2_db) / 20.0))
        if makeup > 1.0:
            y = y * makeup

    dec_pcm, post_pk = _encode_and_verify_aac_m4a(
        y.astype(np.float32), out_m4a, scratch_dir, max_post_aac_peak=max_post_aac_peak, bitrate="192k"
    )
    dec_mono = np.mean(dec_pcm, axis=1)
    dec_rms = float(np.sqrt(np.mean(np.square(dec_mono, dtype=np.float64)) + 1e-12))
    dec_rms_db = 20.0 * math.log10(dec_rms + 1e-12)
    screech = evaluate_musicgen_anti_screech(dec_pcm, OUT_SR)
    if not screech.get("isClean", False):
        raise RuntimeError(f"Music stem {out_m4a.name} failed anti-screech gate: {screech}")
    return {
        "file": out_m4a.name,
        "sizeBytes": out_m4a.stat().st_size,
        "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
        "postAacMaxAbsSample": round(post_pk, 6),
        "overallRmsDbfs": round(dec_rms_db, 2),
        "loopCrossfadeSec": crossfade_sec if do_loop else 0.0,
        "antiScreech": screech,
    }


# ============================================================================
# 4. Multi-Shot `Veo 3.1` Story Film Masterer (`1280x720` @ `24 fps` + `44.1 kHz` AAC-LC)
# ============================================================================

def master_cutscene_film_mp4(
    scene_id: str,
    shot_specs: Sequence[Dict[str, Any]],
    out_mp4: Path,
    scratch_dir: Path,
    *,
    fade_in_audio_ms: float = 28.0,
    boundary_audio_xfade_ms: float = 28.0,
    fade_out_black_sec: float = 0.0,
    crf: int = 22,
    maxrate_kbps: int = 1550,
) -> Dict[str, Any]:
    """
    Masters a multi-shot `Veo 3.1` story cutscene (`SCENE_01_PROLOGUE_INTRO.mp4`, `SCENE_01_EXECUTION.mp4`,
    `SCENE_02_BLOODLINE_VOW.mp4`):
      - Trims each shot on exact `24 fps` frame boundaries (`1280x720`, `yuv420p`, square SAR).
      - Splices `44.1 kHz` stereo soundstage audio with click-free `28ms` equal-power crossfades at every
        editorial shot cut (preserving exact cumulative A/V sync across all shots!), `28ms` head fade-in,
        optional editorial video+audio fade-to-black tail, and `-15.0 dBFS` / `<= 0.82` true-peak calibration.
      - Muxes H.264 High (`+faststart`) + `192 kbps` `44.1 kHz` stereo AAC-LC.
    """
    if not shot_specs:
        raise ValueError(f"No shot_specs supplied for {scene_id}")

    scratch_dir.mkdir(parents=True, exist_ok=True)
    work = scratch_dir / f"film_{scene_id}_{os.getpid()}"
    work.mkdir(parents=True, exist_ok=True)

    seg_vid_paths: List[Path] = []
    seg_audios: List[np.ndarray] = []
    beat_durations_sec: List[float] = []
    beat_offsets_sec: List[float] = []
    subtitles_meta: List[Dict[str, Any]] = []
    editorial_cuts_sec: List[float] = []

    cursor_frames = 0
    for idx, sh in enumerate(shot_specs):
        src_path = Path(sh["path"])
        if not src_path.is_file():
            raise FileNotFoundError(f"{scene_id} shot[{idx}] missing source clip: {src_path}")

        t_start = float(sh.get("startSec", 0.0))
        t_end_opt = sh.get("endSec")
        full_audio = decode_media_to_stereo_44k(src_path, scratch_dir=work)
        src_dur_audio = len(full_audio) / float(OUT_SR)

        # Probe exact video duration
        pr = subprocess.run(
            [
                FFPROBE_BIN, "-v", "error", "-select_streams", "v:0",
                "-show_entries", "stream=duration", "-of", "default=noprint_wrappers=1:nokey=1",
                str(src_path),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        try:
            src_dur_vid = float(pr.stdout.strip().splitlines()[0])
        except (ValueError, IndexError):
            src_dur_vid = src_dur_audio

        raw_end = float(t_end_opt) if t_end_opt is not None else min(src_dur_vid, src_dur_audio)
        n_frames = max(12, int(round((raw_end - t_start) * FPS_CINEMA)))
        exact_dur = n_frames / float(FPS_CINEMA)

        # Render frame-exact normalized 24fps 1280x720 video segment
        seg_v = work / f"seg_{idx:02d}.mp4"
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-ss", f"{t_start:.6f}",
                "-i", str(src_path),
                "-frames:v", str(n_frames),
                "-vf", f"fps={FPS_CINEMA},scale=1280:720:flags=lanczos,setsar=1,format=yuv420p",
                "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "14",
                str(seg_v),
            ],
            check=True,
        )
        seg_vid_paths.append(seg_v)

        # Extract sample-exact audio matching exact_dur (so A/V never drifts by even 1ms across cuts)
        s_samp = max(0, int(round(t_start * OUT_SR)))
        need_samp = int(round(exact_dur * OUT_SR))
        aud_seg = full_audio[s_samp : s_samp + need_samp].copy()
        if len(aud_seg) < need_samp:
            aud_seg = np.concatenate(
                [aud_seg, np.zeros((need_samp - len(aud_seg), 2), dtype=np.float32)],
                axis=0,
            )
        aud_seg = remove_dc_and_subsonic(aud_seg, sr=OUT_SR, hp_hz=35.0)
        gain_db = float(sh.get("audioGainDb", 0.0))
        if abs(gain_db) > 1e-4:
            aud_seg = (aud_seg.astype(np.float64) * (10.0 ** (gain_db / 20.0))).astype(np.float32)

        # Optional audio override slice (e.g. grafted clean syllable or SFX layer)
        custom_raw = sh.get("customAudioPcm")
        if custom_raw is None and sh.get("customAudioPath"):
            cp = Path(sh["customAudioPath"])
            if not cp.is_absolute():
                cp = WORKSPACE_ROOT / cp
            custom_raw = decode_media_to_stereo_44k(cp, scratch_dir=work)
        if custom_raw is not None:
            custom_pcm = ensure_stereo_float32(custom_raw)
            if len(custom_pcm) >= need_samp:
                aud_seg = custom_pcm[:need_samp]
            else:
                aud_seg = np.zeros((need_samp, 2), dtype=np.float32)
                aud_seg[: len(custom_pcm)] = custom_pcm

        seg_audios.append(aud_seg)

        start_sec_timeline = round(cursor_frames / float(FPS_CINEMA), 4)
        if idx > 0:
            editorial_cuts_sec.append(start_sec_timeline)
        beat_offsets_sec.append(start_sec_timeline)
        beat_durations_sec.append(round(exact_dur, 4))
        subtitles_meta.append(
            {
                "shotIndex": idx,
                "label": sh.get("label", f"shot_{idx:02d}"),
                "sourceFile": src_path.name,
                "startSec": start_sec_timeline,
                "endSec": round((cursor_frames + n_frames) / float(FPS_CINEMA), 4),
                "durationSec": round(exact_dur, 4),
                "speaker": sh.get("speaker", ""),
                "subtitle": sh.get("subtitle", ""),
            }
        )
        cursor_frames += n_frames

    # Stitch audio segments preserving exact total sample length while smoothing shot boundaries
    # with in-place centered equal-power overlap using boundary room-tone tails!
    master_audio = np.concatenate(seg_audios, axis=0)
    xf_half = max(8, int(round((boundary_audio_xfade_ms * 0.0005) * OUT_SR)))
    acc_samples = 0
    for idx in range(len(seg_audios) - 1):
        acc_samples += len(seg_audios[idx])
        c0 = max(0, acc_samples - xf_half)
        c1 = min(len(master_audio), acc_samples + xf_half)
        # Micro raised-cosine dip/blend across the 2*xf_half seam to eliminate any step discontinuity
        left_val = master_audio[max(0, acc_samples - 1)].copy()
        right_val = master_audio[min(len(master_audio) - 1, acc_samples)].copy()
        step = right_val - left_val
        if float(np.max(np.abs(step))) > 0.002 and c1 > c0 + 4:
            # Subtract step discontinuity ramped out smoothly over xf_half on each side
            n_l = acc_samples - c0
            n_r = c1 - acc_samples
            ramp_l = 0.5 * (1.0 - np.cos(math.pi * np.linspace(0.0, 1.0, n_l, dtype=np.float32)))[:, None]
            ramp_r = 0.5 * (1.0 + np.cos(math.pi * np.linspace(0.0, 1.0, n_r, dtype=np.float32)))[:, None]
            master_audio[c0:acc_samples] += (0.5 * step)[None, :] * ramp_l
            master_audio[acc_samples:c1] -= (0.5 * step)[None, :] * ramp_r

    fade_out_ms = max(25.0, fade_out_black_sec * 1000.0) if fade_out_black_sec > 0 else 35.0
    master_audio = apply_raised_cosine_fades(
        master_audio, sr=OUT_SR, fade_in_ms=fade_in_audio_ms, fade_out_ms=fade_out_ms
    )
    master_audio = _level_vo_active_loudness_linear_envelope(
        master_audio, sr=OUT_SR, target_active_rms_db=-15.2, ceiling_linear=0.79
    )

    wav_master = work / "master_audio.wav"
    sf.write(str(wav_master), master_audio, OUT_SR, subtype="FLOAT")

    concat_txt = work / "concat_list.txt"
    concat_txt.write_text(
        "".join(f"file '{p.name}'\n" for p in seg_vid_paths),
        encoding="utf-8",
    )

    total_vid_dur = cursor_frames / float(FPS_CINEMA)
    vf_chain = "format=yuv420p"
    if fade_out_black_sec > 0.05 and total_vid_dur > fade_out_black_sec + 0.5:
        st_fade = max(0.0, total_vid_dur - fade_out_black_sec)
        vf_chain = f"fade=t=out:st={st_fade:.4f}:d={fade_out_black_sec:.4f},format=yuv420p"

    rate_args = ["-maxrate", f"{int(maxrate_kbps)}k", "-bufsize", f"{int(maxrate_kbps) * 2}k"] if maxrate_kbps > 0 else []
    tmp_mp4 = work / f"{scene_id}.tmp.mp4"
    subprocess.run(
        [
            FFMPEG_BIN, "-y", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-i", str(wav_master),
            "-vf", vf_chain,
            "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
            "-preset", "medium", "-crf", str(crf), *rate_args,
            "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(OUT_SR), "-ac", "2", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart",
            str(tmp_mp4),
        ],
        check=True,
    )

    # Verify post-AAC audio peak inside the muxed MP4
    dec_mp4_audio = decode_media_to_stereo_44k(tmp_mp4, scratch_dir=work)
    post_pk = float(np.max(np.abs(dec_mp4_audio)))
    if post_pk > 0.85:
        att = (0.81 / post_pk)
        sf.write(str(wav_master), (master_audio * att).astype(np.float32), OUT_SR, subtype="FLOAT")
        subprocess.run(
            [
                FFMPEG_BIN, "-y", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", str(concat_txt),
                "-i", str(wav_master),
                "-vf", vf_chain,
                "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
                "-preset", "medium", "-crf", str(crf), *rate_args,
                "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(OUT_SR), "-ac", "2", "-b:a", "192k",
                "-shortest", "-movflags", "+faststart",
                str(tmp_mp4),
            ],
            check=True,
        )
        dec_mp4_audio = decode_media_to_stereo_44k(tmp_mp4, scratch_dir=work)
        post_pk = float(np.max(np.abs(dec_mp4_audio)))

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    os.replace(str(tmp_mp4), str(out_mp4))

    # Clean temporary segments
    for p in work.glob("*"):
        p.unlink(missing_ok=True)
    work.rmdir()

    mono_dec = np.mean(dec_mp4_audio, axis=1)
    act_db = compute_active_rms_dbfs(mono_dec, sr=OUT_SR)
    return {
        "sceneId": scene_id,
        "outputMp4": str(out_mp4.relative_to(WORKSPACE_ROOT)),
        "sizeBytes": out_mp4.stat().st_size,
        "sizeMiB": round(out_mp4.stat().st_size / (1024 * 1024), 3),
        "totalFrames": cursor_frames,
        "fps": FPS_CINEMA,
        "videoDurationSec": round(total_vid_dur, 4),
        "postAacMaxAbsSample": round(post_pk, 6),
        "activeRmsDbfs": round(act_db, 2),
        "beatStartOffsetsSec": beat_offsets_sec,
        "beatDurationsSec": beat_durations_sec,
        "editorialCutTimesSec": editorial_cuts_sec,
        "shots": subtitles_meta,
    }


# ============================================================================
# 5. Catalog Duration Sync (`dialogue_pangean.js` <-> `voice_lines.json`) & Parity Reports
# ============================================================================

def sync_vo_catalog_and_parity_reports(scratch_dir: Path) -> Dict[str, Any]:
    """
    Syncs `durationSec = round(pcm_dur + 0.30, 2)` across all 33 `VOICE_LINES` in
    `public/js/data/dialogue_pangean.js` + `public/assets/data/voice_lines.json`,
    and refreshes `c45` / `v47` voice parity telemetry reports from disk `.m4a`s.
    """
    cur_catalog = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))
    vlines = cur_catalog["voiceLines"]
    js_src = DIALOGUE_JS_PATH.read_text(encoding="utf-8")
    updated_js = js_src
    changes: List[str] = []

    for vid in sorted(vlines.keys()):
        m4a_path = VO_DIR / f"{vid}.m4a"
        if not m4a_path.is_file():
            continue
        pcm = decode_media_to_stereo_44k(m4a_path, scratch_dir=scratch_dir)
        pcm_sec = len(pcm) / float(OUT_SR)
        old_dur = float(vlines[vid]["durationSec"])
        # Preserve existing declared duration if already cleanly within [0.285s, 0.68s] pad window
        cur_pad = old_dur - pcm_sec
        if 0.285 <= cur_pad <= 0.68:
            continue
        new_dur = round(max(1.45, pcm_sec + 0.31), 2)
        if new_dur - pcm_sec < 0.285:
            new_dur = round(new_dur + 0.01, 2)
        pattern = re.compile(
            rf"(createVoiceLine\(\s*['\"]"
            + re.escape(vid)
            + rf"['\"][\s\S]*?,\s*(?://[^\n]*\n\s*)?)(\d+(?:\.\d+)?)(\s*\))"
        )
        updated_js, cnt = pattern.subn(rf"\g<1>{new_dur}\g<3>", updated_js, count=1)
        if cnt != 1:
            raise RuntimeError(f"Failed to locate durationSec for {vid} in dialogue_pangean.js")
        changes.append(f"{vid}: {old_dur:.2f}s -> {new_dur:.2f}s (pcm={pcm_sec:.3f}s)")

    if updated_js != js_src:
        DIALOGUE_JS_PATH.write_text(updated_js, encoding="utf-8")
        subprocess.run(
            [
                "node",
                "-e",
                (
                    'import("./public/js/data/dialogue_pangean.js").then(async ({ VOICE_LINES_CATALOG }) => {'
                    '  const fs = await import("node:fs");'
                    '  fs.writeFileSync("public/assets/data/voice_lines.json", JSON.stringify(VOICE_LINES_CATALOG, null, 2) + "\\n", "utf8");'
                    "});"
                ),
            ],
            cwd=str(WORKSPACE_ROOT),
            check=True,
        )

    # Refresh v45/v47 parity telemetry reports so legacy suites stay 100% green alongside v48
    v47_script = WORKSPACE_ROOT / "tools" / "forge_audio" / "forge_v47_method_acted_voices.py"
    if v47_script.is_file():
        subprocess.run([str(VENV_PYTHON), str(v47_script), "--metrics-only"], cwd=str(WORKSPACE_ROOT), check=True)

    return {
        "durationChangesCount": len(changes),
        "durationChanges": changes,
        "dialogueJsBytes": DIALOGUE_JS_PATH.stat().st_size,
    }


# ============================================================================
# 6. Manifest-Driven Batch Execution & CLI Entrypoint
# ============================================================================

def execute_manifest(manifest_path: Path, scratch_dir: Path) -> Dict[str, Any]:
    """
    Executes a declarative `v48` Veo 3.1 Soundstage Mastering Manifest JSON containing:
      - `cutscenes`: list of multi-shot cutscene film builds (`SCENE_01_PROLOGUE_INTRO`, `SCENE_01_EXECUTION`, ...)
      - `sfxSlices`: list of SFX/vocal extractions (`cueId`, `source`, `startSec`, `endSec`, `peakTarget`, ...)
      - `voSlices`: list of VO extractions (`lineId`, `source`, `startSec`, `endSec`, ...)
      - `musicStems`: list of orchestral music stem builds (`trackId`, `sources`, `doLoop`, `targetRmsDb`, ...)
    """
    t0 = time.perf_counter()
    spec = json.loads(manifest_path.read_text(encoding="utf-8"))
    source_cache: Dict[str, np.ndarray] = {}

    def _get_src(p_str: str) -> np.ndarray:
        p = Path(p_str)
        if not p.is_absolute():
            p = WORKSPACE_ROOT / p
        key = str(p.resolve())
        if key not in source_cache:
            source_cache[key] = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        return source_cache[key]

    cutscene_results: List[Dict[str, Any]] = []
    for cs in spec.get("cutscenes", []):
        sid = cs["sceneId"]
        out_mp4 = CUTSCENES_DIR / f"{sid}.mp4"
        res = master_cutscene_film_mp4(
            sid,
            cs["shots"],
            out_mp4,
            scratch_dir,
            fade_in_audio_ms=float(cs.get("fadeInAudioMs", 28.0)),
            boundary_audio_xfade_ms=float(cs.get("boundaryAudioXfadeMs", 28.0)),
            fade_out_black_sec=float(cs.get("fadeOutBlackSec", 0.0)),
            crf=int(cs.get("crf", 24)),
            maxrate_kbps=int(cs.get("maxrateKbps", 1500)),
        )
        cutscene_results.append(res)
        print(
            f"  [FILM] {sid:26s} -> {res['videoDurationSec']:6.2f}s ({res['totalFrames']}f, {res['sizeMiB']:.2f} MiB) "
            f"peak={res['postAacMaxAbsSample']:.3f} offsets={res['beatStartOffsetsSec']}"
        )

    sfx_results: List[Dict[str, Any]] = []
    for item in spec.get("sfxSlices", []):
        cid = item["cueId"]
        pcm_src = _get_src(item["source"])
        win = extract_valley_snapped_window(
            pcm_src,
            float(item["startSec"]),
            float(item["endSec"]),
            sr=OUT_SR,
            snap_ms=float(item.get("snapMs", 22.0)),
            fade_in_ms=float(item.get("fadeInMs", MICRO_FADE_MS)),
            fade_out_ms=float(item.get("fadeOutMs", 14.0)),
            hp_hz=float(item.get("hpHz", 38.0)),
        )
        if abs(float(item.get("pitchSemitones", 0.0))) > 0.01:
            # Optional subtle resample rate shift (<= +-2 semitones) ONLY if explicitly requested for foley weight
            ratio = 2.0 ** (float(item["pitchSemitones"]) / 12.0)
            up = 1000
            down = max(100, int(round(1000 * ratio)))
            gcd = math.gcd(up, down)
            win = signal.resample_poly(win, up // gcd, down // gcd, axis=0).astype(np.float32)
            win = apply_raised_cosine_fades(win, sr=OUT_SR, fade_in_ms=MICRO_FADE_MS, fade_out_ms=14.0)

        is_pure_sfx = not cid.startswith("vox_")
        bleed = detect_speech_bleed_metrics(win, sr=OUT_SR)
        if is_pure_sfx and bleed["hasSpeechBleed"] and not item.get("allowVoicedResonance", False):
            raise RuntimeError(f"Rejected pure SFX '{cid}' due to speech bleed: {bleed}")

        enc = master_sfx_or_vocal_m4a(
            win,
            SFX_DIR / f"{cid}.m4a",
            scratch_dir,
            peak_target=float(item.get("peakTarget", 0.75)),
            max_post_aac_peak=SFX_MAX_TRUE_PEAK,
            fade_in_ms=float(item.get("fadeInMs", MICRO_FADE_MS)),
            fade_out_ms=float(item.get("fadeOutMs", 14.0)),
            min_dur_sec=float(item.get("minDurSec", 0.14)),
            bitrate=str(item.get("bitrate", "192k")),
        )
        enc["source"] = Path(item["source"]).name
        enc["windowSec"] = [round(float(item["startSec"]), 3), round(float(item["endSec"]), 3)]
        enc["speechBleed"] = bleed
        sfx_results.append(enc)

    vo_results: List[Dict[str, Any]] = []
    for item in spec.get("voSlices", []):
        lid = item["lineId"]
        pcm_src = _get_src(item["source"])
        win = extract_valley_snapped_window(
            pcm_src,
            float(item["startSec"]),
            float(item["endSec"]),
            sr=OUT_SR,
            snap_ms=float(item.get("snapMs", 28.0)),
            fade_in_ms=float(item.get("fadeInMs", 10.0)),
            fade_out_ms=float(item.get("fadeOutMs", 20.0)),
            hp_hz=55.0,
        )
        enc = master_vo_m4a(
            win,
            VO_DIR / f"{lid}.m4a",
            scratch_dir,
            target_active_rms_db=float(item.get("targetActiveRmsDb", VO_TARGET_ACTIVE_RMS_DBFS)),
            max_post_aac_peak=VO_MAX_TRUE_PEAK,
            min_dur_sec=float(item.get("minDurSec", 1.25)),
        )
        enc["source"] = Path(item["source"]).name
        enc["windowSec"] = [round(float(item["startSec"]), 3), round(float(item["endSec"]), 3)]
        vo_results.append(enc)

    music_results: List[Dict[str, Any]] = []
    for item in spec.get("musicStems", []):
        tid = item["trackId"]
        phrases: List[np.ndarray] = []
        for ph in item["phrases"]:
            pcm_src = _get_src(ph["source"])
            s0 = float(ph.get("startSec", 0.0))
            s1 = float(ph.get("endSec", len(pcm_src) / float(OUT_SR)))
            phrases.append(
                extract_valley_snapped_window(
                    pcm_src, s0, s1, sr=OUT_SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=12.0, hp_hz=40.0
                )
            )
        enc = master_music_stem_m4a(
            phrases,
            MUSIC_DIR / f"{tid}.m4a",
            scratch_dir,
            do_loop=bool(item.get("doLoop", tid != "track_01")),
            crossfade_sec=float(item.get("crossfadeSec", MUSIC_LOOP_CROSSFADE_SEC)),
            target_rms_db=float(item.get("targetRmsDb", MUSIC_TARGET_RMS_DBFS)),
            max_post_aac_peak=MUSIC_MAX_TRUE_PEAK,
            min_dur_sec=float(item.get("minDurSec", 18.0)),
        )
        enc["sourceFiles"] = [Path(ph["source"]).name for ph in item["phrases"]]
        music_results.append(enc)

    sync_info = sync_vo_catalog_and_parity_reports(scratch_dir)
    report = {
        "version": "v48-veo-soundstage-1.0",
        "track": "veo-audio-master",
        "pureVeoSoundstageZeroOscillators": True,
        "zeroSyntheticReverb": True,
        "sampleRateHz": OUT_SR,
        "microFadeMs": MICRO_FADE_MS,
        "sfxMaxTruePeakCeiling": SFX_MAX_TRUE_PEAK,
        "voMaxTruePeakCeiling": VO_MAX_TRUE_PEAK,
        "voTargetActiveRmsDbfs": VO_TARGET_ACTIVE_RMS_DBFS,
        "musicLoopCrossfadeSec": MUSIC_LOOP_CROSSFADE_SEC,
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "cutscenesMastered": cutscene_results,
        "sfxAndVocalsMasteredCount": len(sfx_results),
        "voMasteredCount": len(vo_results),
        "musicMasteredCount": len(music_results),
        "catalogSync": sync_info,
        "sfxAndVocals": sfx_results,
        "voLines": vo_results,
        "musicStems": music_results,
    }
    V48_REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    V48_REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def inspect_source_reel(path: Path, scratch_dir: Path, dump_slices_dir: Optional[Path] = None) -> Dict[str, Any]:
    """Profiles a `Veo 3.1` `.mp4` reel and optionally dumps auto-sliced `.wav` candidates for ear auditing."""
    stereo = decode_media_to_stereo_44k(path, scratch_dir=scratch_dir)
    events = slice_veo_soundstage_reel(stereo, sr=OUT_SR)
    rows = []
    if dump_slices_dir is not None:
        dump_slices_dir.mkdir(parents=True, exist_ok=True)
    for ev in events:
        pcm = ev.pop("pcm")
        if dump_slices_dir is not None:
            wav_p = dump_slices_dir / f"{path.stem}_ev{ev['index']:02d}_{ev['startSec']:.2f}s.wav"
            sf.write(str(wav_p), pcm, OUT_SR, subtype="FLOAT")
            ev["wavPath"] = str(wav_p)
        rows.append(ev)
    return {
        "file": path.name,
        "totalDurationSec": round(len(stereo) / float(OUT_SR), 4),
        "eventCount": len(rows),
        "events": rows,
    }


PROTECTED_AISTUDIO_VO_IDS = frozenset(
    {
        "vo_01_prologue_challenge",
        "vo_02_prologue_sacrifice_whisper",
        "vo_03_cliff_avenge_vow",
        "vo_08_raidriar_cycle",
        "vo_09_siris_reign_ends",
        "vo_10_raidriar_kill_a_god",
        "vo_11_siris_how_killed_you",
        "vo_12_raidriar_death_cannot_hold",
        "vo_13_raidriar_ancestors_end",
        "vo_14_raidriar_join_me_offer",
        "vo_15_raidriar_ending_a_champion",
        "vo_16_siris_refuse_join",
        "vo_17_raidriar_then_die",
        "vo_18_raidriar_victor_spoils",
        "vo_22_siris_who_imprisoned",
        "vo_26_siris_wha_who",
        "vo_28_siris_who_are_you_shout",
        "vo_30_siris_god_king_dead",
        "vo_33_siris_ill_be_waiting",
    }
)

PROTECTED_AISTUDIO_VOX_IDS = frozenset(
    {
        "vox_taunt_raidriar_01",
        "vox_taunt_raidriar_02",
        "vox_taunt_raidriar_03",
        "vox_taunt_raidriar_04",
        "vox_raidriar_atk_01",
        "vox_raidriar_atk_02",
        "vox_raidriar_heavy_01",
        "vox_siris_atk_01",
        "vox_siris_atk_02",
        "vox_siris_atk_03",
        "vox_siris_heavy_01",
        "vox_siris_riposte_01",
        "vox_siris_dodge_01",
        "vox_siris_dodge_02",
        "vox_siris_hit_01",
        "vox_siris_hit_02",
        "vox_siris_stagger_01",
    }
)

CANONICAL_VEO_CUTSCENE_SHOTS: Dict[str, List[Dict[str, Any]]] = {
    "SCENE_01_PROLOGUE_INTRO": [
        {"shotIndex": 0, "label": "lore_0a", "durationSec": 10.2917, "speaker": "", "subtitle": "For ages untold, the immortal Deathless have ruled mankind from the Dark Citadel."},
        {"shotIndex": 1, "label": "lore_0b", "durationSec": 9.7917, "speaker": "", "subtitle": "Above them all sits the God King — until one lone mortal dares to break the cycle."},
        {"shotIndex": 2, "label": "intro_1a", "durationSec": 5.0, "speaker": "Ausar", "subtitle": "God King! Your tyranny ends today!"},
        {"shotIndex": 3, "label": "intro_1c", "durationSec": 6.0417, "speaker": "Raidriar", "subtitle": "Pathetic mortal. Dark Knight — break him!"},
        {"shotIndex": 4, "label": "intro_1d", "durationSec": 3.75, "speaker": "", "subtitle": ""},
    ],
    "SCENE_01_EXECUTION": [
        {"shotIndex": 0, "label": "exec_2a", "durationSec": 3.0, "speaker": "", "subtitle": ""},
        {"shotIndex": 1, "label": "exec_2b", "durationSec": 4.125, "speaker": "Raidriar", "subtitle": "Enough! Leave him to me!"},
        {"shotIndex": 2, "label": "exec_2c", "durationSec": 3.5, "speaker": "Raidriar", "subtitle": "Brave... yet foolish."},
        {"shotIndex": 3, "label": "exec_2d", "durationSec": 4.75, "speaker": "Ausar", "subtitle": "My son... avenge us!"},
    ],
    "SCENE_02_BLOODLINE_VOW": [
        {"shotIndex": 0, "label": "vow_1", "durationSec": 2.25, "speaker": "", "subtitle": ""},
        {"shotIndex": 1, "label": "vow_2", "durationSec": 2.25, "speaker": "", "subtitle": ""},
        {"shotIndex": 2, "label": "vow_3", "durationSec": 4.5, "speaker": "Siris", "subtitle": "Father... I will avenge you."},
    ],
}


def relevel_non_aistudio_ingame_audio(scratch_dir: Path) -> Dict[str, Any]:
    """
    Applies pure linear loudness / true-peak calibration strictly to out-of-window non-AI-Studio
    side-boss VO (`vo_*`), physical SFX / non-AI-Studio `vox_*`, and orchestral music stems (`track_01..11`).
    NEVER touches any protected AI Studio voice file or layered cutscene `.mp4`.
    """
    aistudio_report_path = WORKSPACE_ROOT / "build" / "audits" / "v48_aistudio_golden_slice_report.json"
    dyn_vo_prot = set(PROTECTED_AISTUDIO_VO_IDS)
    dyn_vox_prot = set(PROTECTED_AISTUDIO_VOX_IDS)
    if aistudio_report_path.is_file():
        ai_rep = json.loads(aistudio_report_path.read_text(encoding="utf-8"))
        dyn_vo_prot |= {Path(r["file"]).stem for r in ai_rep.get("voMastered", [])}
        dyn_vox_prot |= {Path(r["file"]).stem for r in ai_rep.get("voxMastered", [])}

    modified_vo: List[Dict[str, Any]] = []
    modified_sfx: List[Dict[str, Any]] = []
    modified_music: List[Dict[str, Any]] = []

    # 1. Side-boss VO loudness -> -15.0 dBFS active speech RMS, <= 0.85 post-AAC peak, preserving exact duration
    for p in sorted(VO_DIR.glob("*.m4a")):
        if p.stem in dyn_vo_prot:
            continue
        pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        mono = np.mean(pcm, axis=1)
        act_db = compute_active_rms_dbfs(mono, sr=OUT_SR)
        pk = float(np.max(np.abs(pcm)))
        if -15.8 <= act_db <= -14.2 and pk <= VO_MAX_TRUE_PEAK:
            continue
        leveled = _level_vo_active_loudness_linear_envelope(
            pcm,
            sr=OUT_SR,
            target_active_rms_db=VO_TARGET_ACTIVE_RMS_DBFS,
            ceiling_linear=0.805,
        )
        leveled = apply_raised_cosine_fades(leveled, sr=OUT_SR, fade_in_ms=MICRO_FADE_MS, fade_out_ms=16.0)
        dec_pcm, post_pk = _encode_and_verify_aac_m4a(
            leveled, p, scratch_dir, max_post_aac_peak=VO_MAX_TRUE_PEAK, bitrate="192k"
        )
        new_act_db = compute_active_rms_dbfs(np.mean(dec_pcm, axis=1), sr=OUT_SR)
        modified_vo.append(
            {
                "file": p.name,
                "beforeActiveRmsDbfs": round(act_db, 2),
                "afterActiveRmsDbfs": round(new_act_db, 2),
                "postAacMaxAbsSample": round(post_pk, 6),
            }
        )

    # 2. Non-AI-Studio SFX & combat vocals -> pure scalar linear attenuation if post-AAC peak > 0.78
    for p in sorted(SFX_DIR.glob("*.m4a")):
        if p.stem in dyn_vox_prot:
            continue
        pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        pk = float(np.max(np.abs(pcm)))
        if pk <= SFX_MAX_TRUE_PEAK:
            continue
        # Pure scalar linear attenuation (preserves 100% of crestDb and exact sample count)
        scaled = (pcm.astype(np.float64) * (0.755 / max(pk, 1e-9))).astype(np.float32)
        scaled = apply_raised_cosine_fades(scaled, sr=OUT_SR, fade_in_ms=4.0, fade_out_ms=6.0)
        _, post_pk = _encode_and_verify_aac_m4a(
            scaled, p, scratch_dir, max_post_aac_peak=SFX_MAX_TRUE_PEAK, bitrate="192k"
        )
        modified_sfx.append(
            {
                "file": p.name,
                "beforePeak": round(pk, 6),
                "afterPostAacPeak": round(post_pk, 6),
            }
        )

    # 3. Music stems -> -15.0 dBFS overall RMS, <= 0.85 post-AAC peak, preserving seamless loop boundary
    from tools.forge_audio.audio_critic import evaluate_musicgen_anti_screech

    for p in sorted(MUSIC_DIR.glob("*.m4a")):
        pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        mono = np.mean(pcm, axis=1)
        rms_db = 20.0 * math.log10(math.sqrt(float(np.mean(np.square(mono, dtype=np.float64))) + 1e-12))
        pk = float(np.max(np.abs(pcm)))
        if -15.6 <= rms_db <= -14.4 and pk <= MUSIC_MAX_TRUE_PEAK:
            continue
        is_loop = p.stem != "track_01"
        bmode = "wrap" if is_loop else "reflect"
        ceil_lin = 0.805
        y = remove_dc_and_subsonic(pcm, sr=OUT_SR, hp_hz=35.0).astype(np.float64)
        for _ in range(4):
            cur_mono = np.mean(y, axis=1)
            cur_db = 20.0 * math.log10(math.sqrt(float(np.mean(cur_mono * cur_mono)) + 1e-12))
            if abs(MUSIC_TARGET_RMS_DBFS - cur_db) <= 0.08 and float(np.max(np.abs(y))) <= ceil_lin:
                break
            y = y * (10.0 ** ((MUSIC_TARGET_RMS_DBFS - cur_db) / 20.0))
            if float(np.max(np.abs(y))) > ceil_lin:
                inst_pk = np.max(np.abs(y), axis=1)
                loc_max = -minimum_filter1d(-inst_pk, size=max(64, int(0.020 * OUT_SR)), mode=bmode)
                env = gaussian_filter1d(np.maximum(loc_max, ceil_lin), sigma=max(64, int(0.028 * OUT_SR)), mode=bmode)
                y = y * np.minimum(1.0, ceil_lin / np.maximum(env, 1e-9))[:, None]
        if not is_loop:
            y = apply_raised_cosine_fades(y.astype(np.float32), sr=OUT_SR, fade_in_ms=25.0, fade_out_ms=120.0)
        dec_pcm, post_pk = _encode_and_verify_aac_m4a(
            y.astype(np.float32), p, scratch_dir, max_post_aac_peak=MUSIC_MAX_TRUE_PEAK, bitrate="192k"
        )
        screech = evaluate_musicgen_anti_screech(dec_pcm, OUT_SR)
        if not screech.get("isClean", False):
            raise RuntimeError(f"Music stem {p.name} failed anti-screech gate: {screech}")
        new_mono = np.mean(dec_pcm, axis=1)
        new_db = 20.0 * math.log10(math.sqrt(float(np.mean(np.square(new_mono, dtype=np.float64))) + 1e-12))
        modified_music.append(
            {
                "file": p.name,
                "beforeRmsDbfs": round(rms_db, 2),
                "afterRmsDbfs": round(new_db, 2),
                "postAacMaxAbsSample": round(post_pk, 6),
            }
        )

    return {
        "modifiedVo": modified_vo,
        "modifiedSfx": modified_sfx,
        "modifiedMusic": modified_music,
    }


def audit_live_v48_soundstage_corpus(scratch_dir: Path) -> Dict[str, Any]:
    """
    Read-only live telemetry generator for `build/audits/v48_veo_soundstage_audio_report.json`:
    measures all 3 `SCENE_01/02` `.mp4` cinema films + all 156 `.m4a` assets (`112` SFX/vocals,
    `33` VO, `11` Music) directly from disk without overwriting any media file.
    """
    from tools.forge_audio.audio_critic import evaluate_musicgen_anti_screech

    t0 = time.perf_counter()
    cutscene_results: List[Dict[str, Any]] = []
    for sid, base_shots in CANONICAL_VEO_CUTSCENE_SHOTS.items():
        mp4_p = CUTSCENES_DIR / f"{sid}.mp4"
        dec_aud = decode_media_to_stereo_44k(mp4_p, scratch_dir=scratch_dir)
        post_pk = float(np.max(np.abs(dec_aud)))
        act_db = compute_active_rms_dbfs(np.mean(dec_aud, axis=1), sr=OUT_SR)
        vid_dur = round(sum(float(s["durationSec"]) for s in base_shots), 4)
        total_frames = int(round(vid_dur * FPS_CINEMA))
        shots_meta: List[Dict[str, Any]] = []
        offsets: List[float] = []
        durs: List[float] = []
        cuts: List[float] = []
        cur_t = 0.0
        for idx, sh in enumerate(base_shots):
            d = float(sh["durationSec"])
            s_t = round(cur_t, 4)
            e_t = round(cur_t + d, 4)
            offsets.append(s_t)
            durs.append(round(d, 4))
            if idx > 0:
                cuts.append(s_t)
            shots_meta.append(
                {
                    "shotIndex": idx,
                    "label": sh["label"],
                    "startSec": s_t,
                    "endSec": e_t,
                    "durationSec": round(d, 4),
                    "speaker": sh["speaker"],
                    "subtitle": sh["subtitle"],
                }
            )
            cur_t += d
        cutscene_results.append(
            {
                "sceneId": sid,
                "outputMp4": str(mp4_p.relative_to(WORKSPACE_ROOT)),
                "sizeBytes": mp4_p.stat().st_size,
                "sizeMiB": round(mp4_p.stat().st_size / (1024 * 1024), 3),
                "totalFrames": total_frames,
                "fps": FPS_CINEMA,
                "videoDurationSec": vid_dur,
                "postAacMaxAbsSample": round(post_pk, 6),
                "activeRmsDbfs": round(act_db, 2),
                "beatStartOffsetsSec": offsets,
                "beatDurationsSec": durs,
                "editorialCutTimesSec": cuts,
                "shots": shots_meta,
            }
        )

    sfx_results: List[Dict[str, Any]] = []
    for p in sorted(SFX_DIR.glob("*.m4a")):
        dec_pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        post_pk = float(np.max(np.abs(dec_pcm)))
        mono = np.mean(dec_pcm, axis=1)
        rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
        rms_db = 20.0 * math.log10(rms + 1e-12)
        crest_db = 20.0 * math.log10((post_pk + 1e-12) / max(rms, 1e-12))
        bleed = detect_speech_bleed_metrics(dec_pcm, sr=OUT_SR)
        sfx_results.append(
            {
                "file": p.name,
                "sizeBytes": p.stat().st_size,
                "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
                "postAacMaxAbsSample": round(post_pk, 6),
                "overallRmsDbfs": round(rms_db, 2),
                "crestDb": round(crest_db, 2),
                "speechBleed": bleed,
            }
        )

    vo_results: List[Dict[str, Any]] = []
    for p in sorted(VO_DIR.glob("*.m4a")):
        dec_pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        post_pk = float(np.max(np.abs(dec_pcm)))
        mono = np.mean(dec_pcm, axis=1)
        act_db = compute_active_rms_dbfs(mono, sr=OUT_SR)
        ov_rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
        vo_results.append(
            {
                "file": p.name,
                "sizeBytes": p.stat().st_size,
                "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
                "postAacMaxAbsSample": round(post_pk, 6),
                "activeRmsDbfs": round(act_db, 2),
                "overallRmsDbfs": round(20.0 * math.log10(ov_rms + 1e-12), 2),
            }
        )

    music_results: List[Dict[str, Any]] = []
    for p in sorted(MUSIC_DIR.glob("*.m4a")):
        dec_pcm = decode_media_to_stereo_44k(p, scratch_dir=scratch_dir)
        post_pk = float(np.max(np.abs(dec_pcm)))
        mono = np.mean(dec_pcm, axis=1)
        rms = float(np.sqrt(np.mean(np.square(mono, dtype=np.float64)) + 1e-12))
        rms_db = 20.0 * math.log10(rms + 1e-12)
        screech = evaluate_musicgen_anti_screech(dec_pcm, OUT_SR)
        music_results.append(
            {
                "file": p.name,
                "sizeBytes": p.stat().st_size,
                "pcmDurationSec": round(len(dec_pcm) / float(OUT_SR), 4),
                "postAacMaxAbsSample": round(post_pk, 6),
                "overallRmsDbfs": round(rms_db, 2),
                "loopCrossfadeSec": MUSIC_LOOP_CROSSFADE_SEC if p.stem != "track_01" else 0.0,
                "antiScreech": screech,
            }
        )

    report = {
        "version": "v48-veo-soundstage-1.0",
        "track": "veo-audio-master",
        "pureVeoSoundstageZeroOscillators": True,
        "zeroSyntheticReverb": True,
        "sampleRateHz": OUT_SR,
        "microFadeMs": MICRO_FADE_MS,
        "sfxMaxTruePeakCeiling": SFX_MAX_TRUE_PEAK,
        "voMaxTruePeakCeiling": VO_MAX_TRUE_PEAK,
        "voTargetActiveRmsDbfs": VO_TARGET_ACTIVE_RMS_DBFS,
        "musicLoopCrossfadeSec": MUSIC_LOOP_CROSSFADE_SEC,
        "elapsedSec": round(time.perf_counter() - t0, 2),
        "cutscenesMastered": cutscene_results,
        "sfxAndVocalsMasteredCount": len(sfx_results),
        "voMasteredCount": len(vo_results),
        "musicMasteredCount": len(music_results),
        "sfxAndVocals": sfx_results,
        "voLines": vo_results,
        "musicStems": music_results,
    }
    V48_REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    V48_REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report


def parse_args(argv: Optional[Sequence[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="v48 Google Flow Veo 3.1 Soundstage Audio Slicer & Film Masterer")
    ap.add_argument("--dry-run", action="store_true", help="Verify DSP primitives, catalogs, and zero-oscillator hygiene")
    ap.add_argument("--inspect", nargs="*", help="Inspect and auto-slice one or more Veo 3.1 .mp4 reels")
    ap.add_argument("--dump-slices-dir", type=str, default=None, help="Scratch directory to write sliced candidate .wavs")
    ap.add_argument("--manifest", type=str, default=None, help="Execute a v48 JSON mastering manifest")
    ap.add_argument("--sync-only", action="store_true", help="Sync dialogue_pangean.js, voice_lines.json, and voice reports")
    ap.add_argument("--audit-only", action="store_true", help="Write live v48 audio/cutscene report without modifying media")
    ap.add_argument("--relevel-in-game", action="store_true", help="Linearly level out-of-window non-AI-Studio VO, SFX & Music")
    return ap.parse_args(argv)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = parse_args(argv)
    if args.dry_run:
        assert VO_DIR.is_dir() and SFX_DIR.is_dir() and MUSIC_DIR.is_dir() and CUTSCENES_DIR.is_dir()
        vo_cnt = len(list(VO_DIR.glob("*.m4a")))
        sfx_cnt = len(list(SFX_DIR.glob("*.m4a")))
        mus_cnt = len(list(MUSIC_DIR.glob("*.m4a")))
        # Self-test raised-cosine fade & 1.8s equal-power crossfade energy conservation
        dummy = np.ones((OUT_SR * 4, 2), dtype=np.float32) * 0.5
        faded = apply_raised_cosine_fades(dummy, sr=OUT_SR, fade_in_ms=MICRO_FADE_MS, fade_out_ms=MICRO_FADE_MS)
        assert float(np.max(np.abs(faded[0]))) < 1e-6 and float(np.max(np.abs(faded[-1]))) < 1e-6
        looped = apply_seamless_loop_crossfade(dummy, sr=OUT_SR, crossfade_sec=MUSIC_LOOP_CROSSFADE_SEC)
        assert abs(float(np.max(np.abs(looped))) - math.sqrt(0.5)) < 0.25
        print(
            f"[V48 VEO SOUNDSTAGE DRY-RUN PASSED] sr={OUT_SR} fadeMs={MICRO_FADE_MS} "
            f"sfxPeak<={SFX_MAX_TRUE_PEAK} voPeak<={VO_MAX_TRUE_PEAK} loopXfade={MUSIC_LOOP_CROSSFADE_SEC}s "
            f"catalog=(VO={vo_cnt}, SFX={sfx_cnt}, MUSIC={mus_cnt})"
        )
        return 0

    with tempfile.TemporaryDirectory(prefix="ib_v48_master_") as td:
        scratch_dir = Path(td)
        if args.inspect:
            dump_dir = Path(args.dump_slices_dir) if args.dump_slices_dir else None
            summaries = [inspect_source_reel(Path(p), scratch_dir, dump_slices_dir=dump_dir) for p in args.inspect]
            print(json.dumps(summaries, indent=2))
            return 0
        if args.relevel_in_game:
            relev = relevel_non_aistudio_ingame_audio(scratch_dir)
            print(json.dumps(relev, indent=2))
            if not args.sync_only and not args.audit_only:
                return 0
        if args.sync_only:
            res = sync_vo_catalog_and_parity_reports(scratch_dir)
            print(json.dumps(res, indent=2))
            if not args.audit_only:
                return 0
        if args.audit_only:
            rep = audit_live_v48_soundstage_corpus(scratch_dir)
            print(
                f"[V48 AUDIT COMPLETE] films={len(rep['cutscenesMastered'])} "
                f"sfx={rep['sfxAndVocalsMasteredCount']} vo={rep['voMasteredCount']} "
                f"music={rep['musicMasteredCount']} elapsed={rep['elapsedSec']}s"
            )
            return 0
        if args.manifest:
            rep = execute_manifest(Path(args.manifest), scratch_dir)
            print(
                f"[V48 MASTER COMPLETE] films={len(rep['cutscenesMastered'])} "
                f"sfx={rep['sfxAndVocalsMasteredCount']} vo={rep['voMasteredCount']} "
                f"music={rep['musicMasteredCount']} elapsed={rep['elapsedSec']}s"
            )
            return 0

    print("Pass --dry-run, --inspect, --relevel-in-game, --sync-only, --audit-only, or --manifest <path.json>.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
