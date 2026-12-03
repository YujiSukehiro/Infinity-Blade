#!/usr/bin/env python3
"""
Infinity Blade v49 — Phase A Slice A1: Audio Stems, Music & 3-Stem Scene Masters
(`tools/forge_audio/build_phase_a_audio_v49.py`)

Deterministic and resumable. Each step writes its outputs, verifies them, and records a
SHA-256 + gate result in `build/audits/checkpoint_slice1_audio.json`. A re-run skips every
step whose outputs still match the recorded hashes and passed their gates (use `--force`).

Steps:
  1. split    : `golden_voices/sliced/intro_1c.wav` -> `intro_1c_clause_a.wav` (0.000-2.600 s)
                + `intro_1c_clause_b.wav` (2.600-end), 15 ms / 35 ms raised-cosine fades.
                The original `intro_1c.wav` is never modified.
  2. music    : Remaster `public/assets/audio/music/track_10.m4a` + `track_11.m4a` from the
                `v48_veo_soundstage_manifest.json` Veo 3.1 score recipes (1.80 s equal-power
                loop crossfades, -15.0 dBFS RMS, post-AAC peak <= 0.85, anti-screech clean).
  3. scenes   : Build 3-stem 44.1 kHz stereo masters for the 3 Tutorial cutscenes:
                  (1) Google AI Studio voice only (-14.5 dBFS active speech),
                  (2) speech-free Veo 3.1 rain bed + foley events (-21.0 dBFS, -3.5 dB duck),
                  (3) Veo 3.1 dark gothic score (-22.0 dBFS, -8.0 dB sidechain duck).
                Writes `build/forge_raw/phase_a_audio_masters/<SCENE>.wav` (PCM_16, exact
                frame-locked sample count) and `public/assets/audio/cutscenes/<SCENE>.m4a`
                (192 kbps AAC-LC, +faststart, post-AAC peak <= 0.85 via /usr/bin/afconvert).
  4. gate     : Gate A1 re-verification of every output from disk.

Purity: linear gains and smooth gain envelopes only. Zero oscillators, zero wave-shaping or
hard clipping, zero synthetic reverb. Every foley slice passes the glottal + syllabic
speech-bleed detector; raw Veo dialogue is never used.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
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
        if os.environ.get("IB_V49_A1_BOOTSTRAPPED") == "1" or not VENV_PYTHON.is_file():
            raise
        env = os.environ.copy()
        env["IB_V49_A1_BOOTSTRAPPED"] = "1"
        sys.exit(subprocess.call([str(VENV_PYTHON), str(Path(__file__).resolve()), *sys.argv[1:]], env=env))


if __name__ == "__main__":
    _reexec_into_venv_if_needed()

import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter1d

if str(WORKSPACE_ROOT) not in sys.path:
    sys.path.insert(0, str(WORKSPACE_ROOT))

from tools.forge_audio.master_veo_soundstage_audio_v48 import (  # noqa: E402
    AFCONVERT_BIN,
    FFMPEG_BIN,
    _level_vo_active_loudness_linear_envelope,
    apply_raised_cosine_fades,
    compute_active_rms_dbfs,
    decode_media_to_stereo_44k,
    detect_speech_bleed_metrics,
    ensure_stereo_float32,
    extract_valley_snapped_window,
    master_music_stem_m4a,
    remove_dc_and_subsonic,
)

SR = 44100
FPS = 24

VEO_DIR = WORKSPACE_ROOT / "build" / "forge_raw" / "veo_downloads"
SLICED_DIR = WORKSPACE_ROOT / "build" / "forge_raw" / "golden_voices" / "sliced"
MASTERS_DIR = WORKSPACE_ROOT / "build" / "forge_raw" / "phase_a_audio_masters"
CUTSCENE_AUDIO_DIR = WORKSPACE_ROOT / "public" / "assets" / "audio" / "cutscenes"
MUSIC_DIR = WORKSPACE_ROOT / "public" / "assets" / "audio" / "music"
VEO_MANIFEST = WORKSPACE_ROOT / "build" / "forge_raw" / "v48_veo_soundstage_manifest.json"
CHECKPOINT_PATH = WORKSPACE_ROOT / "build" / "audits" / "checkpoint_slice1_audio.json"

POST_AAC_PEAK_MAX = 0.85
M4A_DUAL_DECODER_PEAK_MAX = 0.83
MASTER_PRE_AAC_CEILING = 0.80
VOICE_TARGET_ACTIVE_DB = -14.5
VOICE_LINE_CEILING = 0.78
FOLEY_TARGET_RMS_DB = -21.0
FOLEY_DUCK_DB = -3.5
SCORE_TARGET_RMS_DB = -22.0
SCORE_DUCK_DB = -8.0

CLAUSE_SPLIT_SEC = 2.600

RAIN = "Rain_falls_on_empty_stairs_2604455e.mp4"
SCORE = "Dark_gothic_orchestral_soundtrac__2397647b.mp4"
THUNDER = "Lightning_flashes_behind_obsidia__e151359b.mp4"
DOORS = "Knight_steps_inside_castle_637cf4b3.mp4"
BOOTS = "Knight_walking_down_stairs_f318e556.mp4"
SHING = "Knight_raising_greatsword_078f4f91.mp4"
SWORDS = "Broadsword_swings_and_sword_parries_ad449f3a.mp4"
DROP = "Knight_drops_sword_on_floor_827986b3.mp4"
GUARDS = "Two_armored_knights_bracing_guards_ed1ecae7.mp4"
SPELLS = "Creating_sound_effects_for_sword_6bb3cdf4.mp4"
VOW_TAKE = "Knight_vowing_revenge_before_for__37520119.mp4"


# ============================================================================
# Scene specifications (all times in the cutscene timeline, seconds)
#   foley: (label, targetSec, source, srcStart, srcEnd, gainLinear, align)
#     align = "onset": first transient (-18 dB below slice peak) lands on targetSec (J-cut leads)
#     align = "peak" : strongest transient lands on targetSec (impacts, thunder cracks)
# ============================================================================

SCENES: Dict[str, Dict[str, Any]] = {
    "SCENE_01_PROLOGUE_INTRO": {
        "frames": 837,
        "fadeInSec": 0.25,
        "fadeOutSec": 0.28,
        "rainBedGain": 1.00,
        "voice": [
            (0.0800, "lore_0a.wav"),
            (10.0500, "lore_0b.wav"),
            (20.1233, "intro_1a.wav"),
            (24.7413, "intro_1c_clause_a.wav"),
            (27.7033, "intro_1c_clause_b.wav"),
        ],
        "foley": [
            ("thunder_1", 1.280, THUNDER, 0.00, 1.30, 0.62, "peak"),
            ("low_rumble_jcut", 3.550, THUNDER, 1.10, 3.85, 0.42, "onset"),
            ("thunder_2", 8.172, THUNDER, 0.00, 1.30, 0.55, "peak"),
            ("thunder_bolt_native", 9.255, THUNDER, 0.00, 1.30, 0.66, "peak"),
            ("portal_doors_jcut", 10.072, DOORS, 0.04, 1.22, 0.72, "onset"),
            ("wet_boots_jcut", 13.592, BOOTS, 0.05, 1.65, 0.78, "onset"),
            ("sword_draw_jcut", 19.883, SHING, 3.42, 3.91, 0.85, "onset"),
            ("slash_whoosh", 23.350, SWORDS, 0.86, 1.40, 0.70, "peak"),
            ("stair_boots_jcut", 30.155, BOOTS, 0.05, 3.68, 1.05, "onset"),
            ("blade_unplant", 31.650, SWORDS, 3.33, 3.78, 0.60, "peak"),
            ("final_guard_slash", 34.588, SWORDS, 0.02, 0.86, 0.70, "onset"),
        ],
    },
    "SCENE_01_EXECUTION": {
        "frames": 369,
        "fadeInSec": 0.15,
        "fadeOutSec": 0.32,
        "rainBedGain": 1.00,
        "voice": [
            (2.7780, "exec_2b.wav"),
            (6.6630, "exec_2c.wav"),
            (10.3530, "exec_2d.wav"),
        ],
        "foley": [
            ("sword_drop_clatter", 0.040, DROP, 0.02, 1.56, 0.95, "onset"),
            ("guard_crush_spark", 0.820, GUARDS, 5.76, 6.46, 0.80, "peak"),
            ("knee_thud", 1.440, GUARDS, 0.02, 0.76, 0.70, "peak"),
            ("crossguard_slam_ring", 3.180, SWORDS, 1.40, 2.18, 0.80, "peak"),
            ("thunder_1", 3.320, THUNDER, 0.00, 1.30, 0.58, "peak"),
            ("marble_boots_jcut", 6.675, BOOTS, 0.45, 3.60, 0.82, "onset"),
            ("cyan_surge_jcut", 10.405, SPELLS, 2.90, 4.15, 0.70, "onset"),
            ("chest_burst", 11.180, SPELLS, 4.28, 5.05, 0.80, "peak"),
            ("thunder_2", 11.330, THUNDER, 0.00, 1.30, 0.55, "peak"),
            ("gauntlet_brace", 13.350, VOW_TAKE, 1.22, 1.72, 0.60, "peak"),
        ],
    },
    "SCENE_02_BLOODLINE_VOW": {
        "frames": 216,
        "fadeInSec": 0.20,
        "fadeOutSec": 0.28,
        "rainBedGain": 1.08,
        "voice": [
            (4.3080, "vow_3.wav"),
        ],
        "foley": [
            ("thunder_1", 0.680, THUNDER, 0.00, 1.30, 0.66, "peak"),
            ("hilt_grip", 2.450, SWORDS, 3.33, 3.78, 0.55, "peak"),
            ("rise_armor_shift", 4.520, VOW_TAKE, 1.22, 1.72, 0.62, "onset"),
            ("vow_crossguard_ring", 6.520, SHING, 3.42, 3.91, 0.80, "peak"),
            ("thunder_2", 6.660, THUNDER, 0.00, 1.30, 0.60, "peak"),
        ],
    },
}

MUSIC_TRACKS = ("track_10", "track_11")
MUSIC_TARGET_RMS_DB = -15.0

# The v48 manifest recipe for track_10 splices `Knight_drops_sword_on_floor_827986b3.mp4` 2.45-3.91 s
# (a sword-clatter transient, not score). Its crest forces the 0.805 peak ceiling to pull the whole
# stem down to -17.5 dBFS. Slice A1 restricts the boss-combat stems to the two pure Veo 3.1 score
# reels (`87c2919f` war drums/brass/choir + `2397647b` gothic cello/choir).
MUSIC_RECIPE_OVERRIDES: Dict[str, Dict[str, Any]] = {
    "track_10": {
        "trackId": "track_10",
        "doLoop": True,
        "minDurSec": 19.0,
        "phrases": [
            {"source": f"build/forge_raw/veo_downloads/Dark_fantasy_boss_battle_music_87c2919f.mp4", "startSec": 1.20, "endSec": 7.90},
            {"source": f"build/forge_raw/veo_downloads/{SCORE}", "startSec": 0.50, "endSec": 4.20},
            {"source": f"build/forge_raw/veo_downloads/Dark_fantasy_boss_battle_music_87c2919f.mp4", "startSec": 0.05, "endSec": 7.90},
        ],
    },
}


# ============================================================================
# Utilities: hashing, checkpoint, small DSP helpers
# ============================================================================

def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def rel(p: Path) -> str:
    return str(p.relative_to(WORKSPACE_ROOT))


def load_checkpoint() -> Dict[str, Any]:
    if CHECKPOINT_PATH.is_file():
        try:
            return json.loads(CHECKPOINT_PATH.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            pass
    return {"version": "v49-phase-a-slice-a1", "steps": {}}


def save_checkpoint(cp: Dict[str, Any]) -> None:
    CHECKPOINT_PATH.parent.mkdir(parents=True, exist_ok=True)
    cp["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    CHECKPOINT_PATH.write_text(json.dumps(cp, indent=2) + "\n", encoding="utf-8")


def step_is_done(cp: Dict[str, Any], key: str) -> bool:
    st = cp.get("steps", {}).get(key)
    if not st or not st.get("gatePassed"):
        return False
    for path_s, digest in st.get("outputs", {}).items():
        p = WORKSPACE_ROOT / path_s
        if not p.is_file() or sha256_file(p) != digest:
            return False
    return True


def record_step(cp: Dict[str, Any], key: str, outputs: Sequence[Path], gate_passed: bool, details: Dict[str, Any]) -> None:
    cp.setdefault("steps", {})[key] = {
        "gatePassed": bool(gate_passed),
        "outputs": {rel(p): sha256_file(p) for p in outputs if p.is_file()},
        "details": details,
        "completedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
    }
    save_checkpoint(cp)


def frames_to_samples(frames: int) -> int:
    return int(math.floor(frames * SR / FPS + 0.5))


def rms_db(x: np.ndarray) -> float:
    if x.size == 0:
        return -120.0
    return float(20.0 * math.log10(math.sqrt(float(np.mean(np.square(x, dtype=np.float64)))) + 1e-12))


def cosine_fades(x: np.ndarray, fade_in_sec: float, fade_out_sec: float) -> np.ndarray:
    y = ensure_stereo_float32(x).copy()
    n = len(y)
    fi = min(n // 2, int(round(fade_in_sec * SR)))
    fo = min(n // 2, int(round(fade_out_sec * SR)))
    if fi > 1:
        y[:fi] *= (0.5 * (1.0 - np.cos(np.pi * np.linspace(0.0, 1.0, fi, dtype=np.float32))))[:, None]
    if fo > 1:
        y[-fo:] *= (0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, fo, dtype=np.float32))))[:, None]
    return y


def read_wav_stereo_44k(p: Path) -> np.ndarray:
    x, sr = sf.read(str(p), dtype="float32", always_2d=True)
    if sr != SR:
        raise RuntimeError(f"{p.name}: expected {SR} Hz, got {sr} Hz")
    return ensure_stereo_float32(x)


def boundary_rms_db(mono: np.ndarray, t_sec: float, radius_ms: float = 20.0) -> float:
    c = int(round(t_sec * SR))
    r = int(round(radius_ms * 0.001 * SR))
    seg = mono[max(0, c - r): min(len(mono), c + r)]
    return rms_db(seg)


def transient_index(pcm: np.ndarray, mode: str) -> int:
    """Sample index of the first transient (-18 dB re slice peak) or of the strongest 5 ms window."""
    mono = np.mean(ensure_stereo_float32(pcm), axis=1).astype(np.float64)
    env = np.sqrt(uniform_filter1d(mono * mono, size=max(16, int(0.005 * SR))) + 1e-16)
    pk_i = int(np.argmax(env))
    if mode == "peak":
        return pk_i
    thr = float(env[pk_i]) * (10.0 ** (-18.0 / 20.0))
    above = np.where(env[: pk_i + 1] >= thr)[0]
    return int(above[0]) if len(above) else pk_i


def loop_bed(phrase: np.ndarray, n_samples: int, xfade_sec: float) -> np.ndarray:
    """Equal-power looped bed (cos/sin weights) of exactly n_samples."""
    ph = ensure_stereo_float32(phrase)
    xf = min(len(ph) // 4, int(round(xfade_sec * SR)))
    out = np.zeros((n_samples + len(ph), 2), dtype=np.float32)
    u = np.linspace(0.0, 1.0, max(xf, 2), dtype=np.float32)
    w_in = np.sin(0.5 * np.pi * u)[:, None]
    w_out = np.cos(0.5 * np.pi * u)[:, None]
    pos = 0
    first = True
    while pos < n_samples:
        if first:
            out[: len(ph)] = ph
            first = False
        else:
            out[pos: pos + xf] = out[pos: pos + xf] * w_out + ph[:xf] * w_in
            out[pos + xf: pos + len(ph)] = ph[xf:]
        pos += len(ph) - xf
    return out[:n_samples]


def smooth_peak_ceiling(mix: np.ndarray, ceiling: float) -> np.ndarray:
    """Smooth lookahead gain envelope (no clipping, no wave-shaping) holding |x| <= ceiling."""
    x = ensure_stereo_float32(mix).astype(np.float64)
    for _ in range(4):
        inst = np.max(np.abs(x), axis=1)
        if float(np.max(inst)) <= ceiling:
            break
        held = maximum_filter1d(inst, size=max(32, int(0.020 * SR)))
        env = gaussian_filter1d(np.maximum(held, ceiling), sigma=max(16, int(0.006 * SR)))
        env = np.maximum(env, held)  # envelope never under the held peak => gain*peak <= ceiling
        x = x * np.minimum(1.0, ceiling / np.maximum(env, 1e-9))[:, None]
    return x.astype(np.float32)


def mp4_faststart(p: Path) -> bool:
    """True when the `moov` atom precedes `mdat` (ISO BMFF top-level scan)."""
    with open(p, "rb") as f:
        data = f.read(min(p.stat().st_size, 8 << 20))
    i = 0
    while i + 8 <= len(data):
        size = int.from_bytes(data[i: i + 4], "big")
        kind = data[i + 4: i + 8]
        if kind == b"moov":
            return True
        if kind == b"mdat":
            return False
        if size == 1 and i + 16 <= len(data):
            size = int.from_bytes(data[i + 8: i + 16], "big")
        if size < 8:
            return False
        i += size
    return False


def encode_aac_m4a(pcm: np.ndarray, out_m4a: Path, scratch: Path) -> None:
    wav_in = scratch / f"{out_m4a.stem}_enc.wav"
    sf.write(str(wav_in), ensure_stereo_float32(pcm), SR, subtype="FLOAT")
    tmp = scratch / f"{out_m4a.stem}.tmp.m4a"
    subprocess.run(
        [FFMPEG_BIN, "-y", "-loglevel", "error", "-i", str(wav_in),
         "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(SR), "-ac", "2", "-b:a", "192k",
         "-movflags", "+faststart", str(tmp)],
        check=True,
    )
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    os.replace(str(tmp), str(out_m4a))
    wav_in.unlink(missing_ok=True)


def decode_with_ffmpeg(m4a: Path, scratch: Path) -> np.ndarray:
    chk = scratch / f"{m4a.stem}_ffchk.wav"
    subprocess.run([FFMPEG_BIN, "-y", "-loglevel", "error", "-i", str(m4a), "-ar", str(SR), "-ac", "2", "-c:a", "pcm_f32le", str(chk)], check=True)
    pcm, _ = sf.read(str(chk), dtype="float32", always_2d=True)
    chk.unlink(missing_ok=True)
    return ensure_stereo_float32(pcm)


def decode_with_afconvert(m4a: Path, scratch: Path) -> np.ndarray:
    chk = scratch / f"{m4a.stem}_chk.wav"
    subprocess.run([AFCONVERT_BIN, "-f", "WAVE", "-d", f"LEF32@{SR}", str(m4a), str(chk)], check=True, capture_output=True)
    pcm, _ = sf.read(str(chk), dtype="float32", always_2d=True)
    chk.unlink(missing_ok=True)
    return ensure_stereo_float32(pcm)


# ============================================================================
# Step 1 — intro_1c clause split
# ============================================================================

def step_split(cp: Dict[str, Any], force: bool) -> Dict[str, Any]:
    key = "split_intro_1c"
    out_a = SLICED_DIR / "intro_1c_clause_a.wav"
    out_b = SLICED_DIR / "intro_1c_clause_b.wav"
    if not force and step_is_done(cp, key):
        print("[A1.1] split: already verified, skipping")
        return cp["steps"][key]["details"]

    src = SLICED_DIR / "intro_1c.wav"
    src_hash_before = sha256_file(src)
    x, sr = sf.read(str(src), dtype="float32", always_2d=True)
    if sr != SR:
        raise RuntimeError(f"intro_1c.wav must be {SR} Hz, got {sr}")
    mono = np.mean(x, axis=1)
    cut = int(round(CLAUSE_SPLIT_SEC * SR))
    b_db = boundary_rms_db(mono, CLAUSE_SPLIT_SEC, radius_ms=20.0)
    if b_db > -50.0:
        raise RuntimeError(f"intro_1c split at {CLAUSE_SPLIT_SEC}s is inside active speech ({b_db:.1f} dBFS)")

    a = cosine_fades(x[:cut], 0.015, 0.035)
    b = cosine_fades(x[cut:], 0.015, 0.035)
    sf.write(str(out_a), a, SR, subtype="PCM_16")
    sf.write(str(out_b), b, SR, subtype="PCM_16")

    if sha256_file(src) != src_hash_before:
        raise RuntimeError("intro_1c.wav was modified; it must stay intact")
    ra = read_wav_stereo_44k(out_a)
    rb = read_wav_stereo_44k(out_b)
    details = {
        "source": rel(src),
        "sourceSha256": src_hash_before,
        "sourceDurationSec": round(len(x) / SR, 4),
        "splitSec": CLAUSE_SPLIT_SEC,
        "boundaryRmsDbfs": round(b_db, 2),
        "clauseA": {"file": rel(out_a), "durationSec": round(len(ra) / SR, 4), "peak": round(float(np.max(np.abs(ra))), 4)},
        "clauseB": {"file": rel(out_b), "durationSec": round(len(rb) / SR, 4), "peak": round(float(np.max(np.abs(rb))), 4)},
        "samplesConserved": len(ra) + len(rb) == len(x),
        "fadesMs": [15.0, 35.0],
    }
    ok = details["samplesConserved"] and abs(details["clauseA"]["durationSec"] - CLAUSE_SPLIT_SEC) < 1e-3
    record_step(cp, key, [out_a, out_b], ok, details)
    print(f"[A1.1] split: boundary {b_db:.2f} dBFS, A={details['clauseA']['durationSec']}s B={details['clauseB']['durationSec']}s -> {'PASS' if ok else 'FAIL'}")
    if not ok:
        raise RuntimeError(f"Split gate failed: {details}")
    return details


# ============================================================================
# Step 2 — track_10 / track_11 Veo 3.1 score remaster
# ============================================================================

def step_music(cp: Dict[str, Any], force: bool) -> Dict[str, Any]:
    spec = json.loads(VEO_MANIFEST.read_text(encoding="utf-8"))
    by_id = {m["trackId"]: m for m in spec.get("musicStems", [])}
    by_id.update(MUSIC_RECIPE_OVERRIDES)
    results: Dict[str, Any] = {}
    with tempfile.TemporaryDirectory(prefix="ib_v49_a1_music_") as td:
        scratch = Path(td)
        cache: Dict[str, np.ndarray] = {}
        for tid in MUSIC_TRACKS:
            key = f"music_{tid}"
            out = MUSIC_DIR / f"{tid}.m4a"
            if not force and step_is_done(cp, key):
                print(f"[A1.2] {tid}: already verified, skipping")
                results[tid] = cp["steps"][key]["details"]
                continue
            item = by_id[tid]
            phrases: List[np.ndarray] = []
            phrase_meta: List[Dict[str, Any]] = []
            for ph in item["phrases"]:
                src = WORKSPACE_ROOT / ph["source"]
                if str(src) not in cache:
                    cache[str(src)] = decode_media_to_stereo_44k(src, scratch_dir=scratch)
                win = extract_valley_snapped_window(
                    cache[str(src)], float(ph["startSec"]), float(ph["endSec"]),
                    sr=SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=12.0, hp_hz=40.0,
                )
                bleed = detect_speech_bleed_metrics(win, sr=SR)
                phrase_meta.append({"source": src.name, "window": [ph["startSec"], ph["endSec"]], "speechBleed": bleed})
                if bleed["hasSpeechBleed"]:
                    print(f"  [A1.2] {tid}: dropping phrase {src.name} {ph['startSec']}..{ph['endSec']} (speech bleed)")
                    continue
                phrases.append(win)
            if not phrases:
                raise RuntimeError(f"{tid}: every phrase was rejected")
            # Closed-loop RMS correction: the shared masterer applies one smooth 0.805 peak-ceiling pass,
            # which lands high-crest war-drum material below the requested RMS. Re-aim its target until the
            # decoded stem measures within 0.4 dB of -15.0 dBFS (max 4 passes, target capped at -12 dBFS).
            aim = MUSIC_TARGET_RMS_DB
            res: Dict[str, Any] = {}
            dec = np.zeros((1, 2), dtype=np.float32)
            ov = -120.0
            aim_trace: List[Dict[str, float]] = []
            for _ in range(4):
                res = master_music_stem_m4a(
                    phrases, out, scratch,
                    do_loop=bool(item.get("doLoop", True)),
                    crossfade_sec=1.80,
                    target_rms_db=aim,
                    max_post_aac_peak=POST_AAC_PEAK_MAX,
                    min_dur_sec=float(item.get("minDurSec", 19.0)),
                )
                dec = decode_with_afconvert(out, scratch)
                ov = rms_db(np.mean(dec, axis=1))
                aim_trace.append({"aimDb": round(aim, 2), "measuredDb": round(ov, 2)})
                if abs(ov - MUSIC_TARGET_RMS_DB) <= 0.4:
                    break
                aim = min(-12.0, aim + (MUSIC_TARGET_RMS_DB - ov))
            post_pk = float(np.max(np.abs(dec)))
            clipped = int(np.sum(np.abs(dec) > 0.985))
            details = {
                **res,
                "phrases": phrase_meta,
                "rmsAimTrace": aim_trace,
                "verifyPostAacPeak": round(post_pk, 6),
                "verifyClippedSamples": clipped,
                "verifyRmsDbfs": round(ov, 2),
                "faststart": mp4_faststart(out),
            }
            ok = (
                post_pk <= POST_AAC_PEAK_MAX
                and clipped == 0
                and bool(res.get("antiScreech", {}).get("isClean"))
                and abs(ov - MUSIC_TARGET_RMS_DB) <= 1.0
                and details["faststart"]
            )
            record_step(cp, key, [out], ok, details)
            print(
                f"[A1.2] {tid}: dur={res['pcmDurationSec']}s peak={post_pk:.3f} rms={ov:.2f} dBFS "
                f"spikeMax={res['antiScreech'].get('maxNarrowbandSpikeRatio')} -> {'PASS' if ok else 'FAIL'}"
            )
            if not ok:
                raise RuntimeError(f"{tid} music gate failed: {details}")
            results[tid] = details
    return results


# ============================================================================
# Step 3 — 3-stem scene masters
# ============================================================================

def build_scene_master(scene_id: str, spec: Dict[str, Any], scratch: Path, src_cache: Dict[str, np.ndarray]) -> Tuple[np.ndarray, Dict[str, Any]]:
    # 44100 / 24 = 1837.5 samples per frame, so odd frame counts round to the nearest sample (<= 11 us).
    n = frames_to_samples(int(spec["frames"]))
    dur = n / SR

    def src_pcm(name: str) -> np.ndarray:
        p = VEO_DIR / name
        if str(p) not in src_cache:
            src_cache[str(p)] = decode_media_to_stereo_44k(p, scratch_dir=scratch)
        return src_cache[str(p)]

    # --- Stem 1: pure Google AI Studio voice --------------------------------
    voice_bus = np.zeros((n, 2), dtype=np.float32)
    speech_gate = np.zeros(n, dtype=np.float32)
    voice_rows: List[Dict[str, Any]] = []
    for onset, fname in spec["voice"]:
        stem = read_wav_stereo_44k(SLICED_DIR / fname)
        lev = _level_vo_active_loudness_linear_envelope(stem, sr=SR, target_active_rms_db=VOICE_TARGET_ACTIVE_DB, ceiling_linear=VOICE_LINE_CEILING)
        lev = cosine_fades(lev, 0.015, 0.035)
        i0 = int(round(onset * SR))
        i1 = min(n, i0 + len(lev))
        if i1 - i0 < len(lev):
            raise RuntimeError(f"{scene_id}: {fname} at {onset}s overruns the scene end ({dur:.4f}s)")
        voice_bus[i0:i1] += lev[: i1 - i0]
        mono = np.mean(lev, axis=1).astype(np.float64)
        env = np.sqrt(uniform_filter1d(mono * mono, size=int(0.025 * SR)) + 1e-16)
        gate = (env >= max(10.0 ** (-40.0 / 20.0), 0.10 * float(np.max(env)))).astype(np.float32)
        speech_gate[i0:i1] = np.maximum(speech_gate[i0:i1], gate[: i1 - i0])
        first_voiced = int(np.argmax(gate > 0)) if np.any(gate > 0) else 0
        voice_rows.append({
            "stem": fname,
            "placedSec": round(onset, 4),
            "endSec": round(i1 / SR, 4),
            "durationSec": round(len(lev) / SR, 4),
            "firstVoicedSec": round((i0 + first_voiced) / SR, 4),
            "activeRmsDbfs": round(compute_active_rms_dbfs(mono.astype(np.float32), sr=SR), 2),
            "linePeak": round(float(np.max(np.abs(lev))), 4),
        })

    # --- Stem 2: speech-free Veo 3.1 rain bed + foley events ----------------
    rain_phrase = extract_valley_snapped_window(src_pcm(RAIN), 0.08, 3.78, sr=SR, snap_ms=20.0, fade_in_ms=10.0, fade_out_ms=10.0, hp_hz=35.0)
    rain_bleed = detect_speech_bleed_metrics(rain_phrase, sr=SR)
    if rain_bleed["hasSpeechBleed"]:
        raise RuntimeError(f"Rain bed has speech bleed: {rain_bleed}")
    foley_bus = loop_bed(rain_phrase, n, xfade_sec=0.50) * (0.42 * float(spec["rainBedGain"]))
    foley_rows: List[Dict[str, Any]] = []
    for label, t_target, src_name, s0, s1, gain, align in spec["foley"]:
        win = extract_valley_snapped_window(src_pcm(src_name), s0, s1, sr=SR, snap_ms=12.0, fade_in_ms=6.0, fade_out_ms=40.0, hp_hz=38.0)
        bleed = detect_speech_bleed_metrics(win, sr=SR)
        if bleed["hasSpeechBleed"]:
            raise RuntimeError(f"{scene_id}/{label}: speech bleed in {src_name} {s0}..{s1}: {bleed}")
        t_idx = transient_index(win, align)
        start = int(round(t_target * SR)) - t_idx
        lead_trim = max(0, -start)
        seg = win[lead_trim:] * float(gain)
        start = max(0, start)
        end = min(n, start + len(seg))
        if end > start:
            foley_bus[start:end] += seg[: end - start]
        foley_rows.append({
            "label": label,
            "targetSec": t_target,
            "align": align,
            "source": src_name,
            "window": [s0, s1],
            "placedStartSec": round(start / SR, 4),
            "transientAtSec": round((start + t_idx - lead_trim) / SR, 4),
            "speechBleed": bleed,
        })
    foley_bus *= float(np.clip(10.0 ** ((FOLEY_TARGET_RMS_DB - rms_db(foley_bus)) / 20.0), 0.25, 2.8))
    foley_rms = rms_db(foley_bus)
    duck_fast = np.clip(gaussian_filter1d(maximum_filter1d(speech_gate, size=int(0.09 * SR)), sigma=int(0.055 * SR)), 0.0, 1.0)[:, None]
    foley_ducked = foley_bus * (1.0 - (1.0 - 10.0 ** (FOLEY_DUCK_DB / 20.0)) * duck_fast)

    # --- Stem 3: Veo 3.1 dark gothic score -----------------------------------
    score_phrase = extract_valley_snapped_window(src_pcm(SCORE), 0.12, 7.77, sr=SR, snap_ms=15.0, fade_in_ms=12.0, fade_out_ms=12.0, hp_hz=40.0)
    score = loop_bed(score_phrase, n, xfade_sec=0.65)
    score *= float(np.clip(10.0 ** ((SCORE_TARGET_RMS_DB - rms_db(score)) / 20.0), 0.2, 2.5))
    score_rms = rms_db(score)
    sc = np.clip(gaussian_filter1d(maximum_filter1d(speech_gate, size=int(0.18 * SR)), sigma=int(0.095 * SR)), 0.0, 1.0)[:, None]
    score_ducked = score * (1.0 - (1.0 - 10.0 ** (SCORE_DUCK_DB / 20.0)) * sc)

    # --- Sum, master fades, smooth peak ceiling ------------------------------
    mix = voice_bus + foley_ducked + score_ducked
    mix = cosine_fades(mix, float(spec["fadeInSec"]), float(spec["fadeOutSec"]))
    mix = smooth_peak_ceiling(mix, MASTER_PRE_AAC_CEILING)
    mix = remove_dc_and_subsonic(mix, sr=SR, hp_hz=25.0)
    mix = smooth_peak_ceiling(mix, MASTER_PRE_AAC_CEILING)
    assert len(mix) == n

    meta = {
        "sceneId": scene_id,
        "frames": int(spec["frames"]),
        "durationSec": round(dur, 4),
        "samples": n,
        "voicePlacements": voice_rows,
        "foleyEvents": foley_rows,
        "rainBedSpeechBleed": rain_bleed,
        "voiceActiveRmsDbfs": round(compute_active_rms_dbfs(np.mean(voice_bus, axis=1), sr=SR), 2),
        "foleyBaseRmsDbfs": round(foley_rms, 2),
        "scoreUnduckedRmsDbfs": round(score_rms, 2),
        "foleyDuckDb": FOLEY_DUCK_DB,
        "scoreDuckDb": SCORE_DUCK_DB,
        "fadeInSec": spec["fadeInSec"],
        "fadeOutSec": spec["fadeOutSec"],
        "sources": {"voice": "Google AI Studio golden_voices/sliced", "rainBed": RAIN, "score": SCORE},
        "purity": {"oscillators": 0, "waveShapers": 0, "hardClip": 0, "syntheticReverb": 0, "rawVeoSpeech": 0},
    }
    return mix, meta


def step_scenes(cp: Dict[str, Any], force: bool) -> Dict[str, Any]:
    MASTERS_DIR.mkdir(parents=True, exist_ok=True)
    CUTSCENE_AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    results: Dict[str, Any] = {}
    with tempfile.TemporaryDirectory(prefix="ib_v49_a1_scenes_") as td:
        scratch = Path(td)
        src_cache: Dict[str, np.ndarray] = {}
        for scene_id, spec in SCENES.items():
            key = f"scene_{scene_id}"
            out_wav = MASTERS_DIR / f"{scene_id}.wav"
            out_m4a = CUTSCENE_AUDIO_DIR / f"{scene_id}.m4a"
            if not force and step_is_done(cp, key):
                print(f"[A1.3] {scene_id}: already verified, skipping")
                results[scene_id] = cp["steps"][key]["details"]
                continue
            mix, meta = build_scene_master(scene_id, spec, scratch, src_cache)

            # The WAV master is written untouched (already <= 0.80 by the smooth ceiling). Only the runtime
            # .m4a gets a closed-loop linear trim so BOTH decoders (afconvert + ffmpeg float AAC) read
            # <= M4A_DUAL_DECODER_PEAK_MAX, leaving margin for decoder-to-decoder peak spread (~0.002).
            sf.write(str(out_wav), mix.astype(np.float32), SR, subtype="PCM_16")
            scale = 1.0
            post_pk = 1.0
            ff_pk = 1.0
            dec = None
            for _ in range(8):
                encode_aac_m4a(mix * scale, out_m4a, scratch)
                dec = decode_with_afconvert(out_m4a, scratch)
                post_pk = float(np.max(np.abs(dec)))
                ff_pk = float(np.max(np.abs(decode_with_ffmpeg(out_m4a, scratch))))
                worst = max(post_pk, ff_pk)
                if worst <= M4A_DUAL_DECODER_PEAK_MAX and int(np.sum(np.abs(dec) > 0.985)) == 0:
                    break
                scale *= (M4A_DUAL_DECODER_PEAK_MAX * 0.985) / max(worst, 1e-6)

            wav_back = read_wav_stereo_44k(out_wav)
            assert dec is not None
            meta.update({
                "wav": rel(out_wav),
                "m4a": rel(out_m4a),
                "finalLinearTrim": round(scale, 5),
                "m4aLinearTrimDb": round(20.0 * math.log10(scale), 3),
                "wavSamples": len(wav_back),
                "wavPeak": round(float(np.max(np.abs(wav_back))), 5),
                "masterRmsDbfs": round(rms_db(np.mean(wav_back, axis=1)), 2),
                "m4aPostAacPeak": round(post_pk, 6),
                "m4aPostAacPeakFfmpeg": round(ff_pk, 6),
                "m4aClippedSamples": int(np.sum(np.abs(dec) > 0.985)),
                "m4aDecodedDurationSec": round(len(dec) / SR, 4),
                "m4aFaststart": mp4_faststart(out_m4a),
            })
            ok, fails = gate_a1_scene(meta)
            meta["gateA1"] = {"passed": ok, "failures": fails}
            record_step(cp, key, [out_wav, out_m4a], ok, meta)
            print(
                f"[A1.3] {scene_id}: {meta['durationSec']}s ({meta['wavSamples']} smp) voice={meta['voiceActiveRmsDbfs']} "
                f"foley={meta['foleyBaseRmsDbfs']} score={meta['scoreUnduckedRmsDbfs']} wavPk={meta['wavPeak']} "
                f"aacPk={meta['m4aPostAacPeak']} -> {'PASS' if ok else 'FAIL ' + '; '.join(fails)}"
            )
            if not ok:
                raise RuntimeError(f"{scene_id} Gate A1 failed: {fails}")
            results[scene_id] = meta
    return results


def gate_a1_scene(meta: Dict[str, Any]) -> Tuple[bool, List[str]]:
    fails: List[str] = []
    expected = frames_to_samples(meta["frames"])
    if meta["wavSamples"] != expected:
        fails.append(f"wav samples {meta['wavSamples']} != {expected}")
    if meta["wavPeak"] > POST_AAC_PEAK_MAX:
        fails.append(f"wav peak {meta['wavPeak']} > {POST_AAC_PEAK_MAX}")
    if meta["m4aPostAacPeak"] > M4A_DUAL_DECODER_PEAK_MAX or meta.get("m4aPostAacPeakFfmpeg", 1.0) > M4A_DUAL_DECODER_PEAK_MAX:
        fails.append(f"post-AAC peak afconvert={meta['m4aPostAacPeak']} ffmpeg={meta.get('m4aPostAacPeakFfmpeg')} > {M4A_DUAL_DECODER_PEAK_MAX}")
    if meta["m4aClippedSamples"] != 0:
        fails.append(f"{meta['m4aClippedSamples']} clipped AAC samples")
    if abs(meta["m4aDecodedDurationSec"] - meta["durationSec"]) > 0.030:
        fails.append(f"m4a duration {meta['m4aDecodedDurationSec']} vs {meta['durationSec']}")
    if not meta["m4aFaststart"]:
        fails.append("m4a moov not before mdat")
    if abs(meta["voiceActiveRmsDbfs"] - VOICE_TARGET_ACTIVE_DB) > 2.0:
        fails.append(f"voice active {meta['voiceActiveRmsDbfs']} dBFS off target {VOICE_TARGET_ACTIVE_DB}")
    if abs(meta["foleyBaseRmsDbfs"] - FOLEY_TARGET_RMS_DB) > 0.6:
        fails.append(f"foley {meta['foleyBaseRmsDbfs']} dBFS off target {FOLEY_TARGET_RMS_DB}")
    if abs(meta["scoreUnduckedRmsDbfs"] - SCORE_TARGET_RMS_DB) > 0.6:
        fails.append(f"score {meta['scoreUnduckedRmsDbfs']} dBFS off target {SCORE_TARGET_RMS_DB}")
    if meta["rainBedSpeechBleed"]["hasSpeechBleed"] or any(ev["speechBleed"]["hasSpeechBleed"] for ev in meta["foleyEvents"]):
        fails.append("speech bleed in foley")
    for ev in meta["foleyEvents"]:
        if abs(ev["transientAtSec"] - ev["targetSec"]) > 0.0105:
            fails.append(f"{ev['label']} transient {ev['transientAtSec']} vs target {ev['targetSec']}")
    for vp in meta["voicePlacements"]:
        if vp["endSec"] > meta["durationSec"] + 1e-6:
            fails.append(f"{vp['stem']} ends after scene")
    return (not fails), fails


# ============================================================================
# Step 4 — Gate A1 re-verification from disk
# ============================================================================

def step_gate(cp: Dict[str, Any]) -> Dict[str, Any]:
    summary: Dict[str, Any] = {"files": {}, "passed": True}
    with tempfile.TemporaryDirectory(prefix="ib_v49_a1_gate_") as td:
        scratch = Path(td)
        for key, st in cp.get("steps", {}).items():
            if key == "gateA1":
                continue
            for path_s, digest in st.get("outputs", {}).items():
                p = WORKSPACE_ROOT / path_s
                row: Dict[str, Any] = {"exists": p.is_file()}
                if p.is_file():
                    row["shaMatch"] = sha256_file(p) == digest
                    if p.suffix == ".m4a":
                        dec = decode_with_afconvert(p, scratch)
                        row["postAacPeak"] = round(float(np.max(np.abs(dec))), 6)
                        row["durationSec"] = round(len(dec) / SR, 4)
                        row["faststart"] = mp4_faststart(p)
                        row["ok"] = row["shaMatch"] and row["postAacPeak"] <= POST_AAC_PEAK_MAX and row["faststart"]
                    else:
                        x = read_wav_stereo_44k(p)
                        row["peak"] = round(float(np.max(np.abs(x))), 6)
                        row["durationSec"] = round(len(x) / SR, 4)
                        row["ok"] = row["shaMatch"] and row["peak"] <= POST_AAC_PEAK_MAX
                else:
                    row["ok"] = False
                row["ok"] = bool(row["ok"] and st.get("gatePassed"))
                summary["files"][path_s] = row
                summary["passed"] = summary["passed"] and row["ok"]
    expected_keys = {"split_intro_1c", *(f"music_{t}" for t in MUSIC_TRACKS), *(f"scene_{s}" for s in SCENES)}
    missing = sorted(expected_keys - set(cp.get("steps", {}).keys()))
    summary["missingSteps"] = missing
    summary["passed"] = summary["passed"] and not missing
    cp["gateA1"] = {"passed": summary["passed"], "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "files": summary["files"], "missingSteps": missing}
    cp["slice"] = "A1"
    cp["status"] = "done" if summary["passed"] else "incomplete"
    save_checkpoint(cp)
    print(f"[A1.4] Gate A1: {'PASS' if summary['passed'] else 'FAIL'} ({len(summary['files'])} files, missing={missing})")
    return summary


def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(description="v49 Phase A Slice A1 audio builder (resumable)")
    ap.add_argument("--only", choices=["split", "music", "scenes", "gate"], default=None)
    ap.add_argument("--force", action="store_true", help="Rebuild even if checkpoint says verified")
    args = ap.parse_args(argv)
    t0 = time.perf_counter()
    cp = load_checkpoint()
    if args.only in (None, "split"):
        step_split(cp, args.force)
    if args.only in (None, "music"):
        step_music(cp, args.force)
    if args.only in (None, "scenes"):
        if not step_is_done(cp, "split_intro_1c"):
            step_split(cp, False)
        step_scenes(cp, args.force)
    summary = step_gate(cp)
    print(f"[A1] elapsed {time.perf_counter() - t0:.1f}s")
    return 0 if summary["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
