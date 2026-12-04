#!/usr/bin/env python3
"""
Cycle 06 Automated 81-File Audio Mastering & 18-Cutscene Beat Integrity Auditor
(`tools/qa/audit_audio_and_cutscenes.py`)

Audits ALL 81 `.m4a` audio assets under `public/assets/audio/`:
  - 33 Spoken Neural Skerrant VO lines (`public/assets/audio/vo/vo_01..33.m4a`)
  - 37 Combat, UI & Ambient SFX cues (`public/assets/audio/sfx/*.m4a`)
  - 11 Adaptive Soundtrack Music stems (`public/assets/audio/music/track_01..11.m4a`)
  = 81 total `.m4a` files

AND audits ALL 18 real-time 3D cutscenes (`53` beats) in `public/assets/data/voice_lines.json`
against `public/assets/data/castle_nodes.json` and `public/assets/models/characters/forge_shared_clips.glb`:
  1. Valid AAC/M4A container header & sample rate via `/usr/bin/afinfo` (`0` corrupt headers)
  2. Full 44.1 kHz Float32 PCM decode via `/usr/bin/afconvert` + `soundfile` (`0` NaN/Inf, `>0.1s` duration,
     non-silent overall & active RMS dBFS, low DC offset, zero sustained flat-top clipping plateaus)
  3. Tight VO `durationSec` sync (`pcm_dur - 0.06s <= durationSec <= pcm_dur + 0.75s` across all 33 VO lines)
  4. 100% cutscene beat integrity (`chapterTitle`, `chapterSubtitle`, valid `musicTrack`, valid `forge_shared_clips.glb`
     animation names, finite 3D camera rails, and front / 3/4-profile speaker facing `cos >= 0.55`)

Outputs:
  - `build/audits/iter_06_audio_and_cutscenes_report.json`
"""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import json
import math
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import soundfile as sf

try:
    import cv2
except ImportError:
    cv2 = None

WORKSPACE = Path(__file__).resolve().parents[2]
if str(WORKSPACE) not in sys.path:
    sys.path.insert(0, str(WORKSPACE))

from tools.forge_audio.audio_critic import evaluate_musicgen_anti_screech

AUDIO_ROOT = WORKSPACE / "public" / "assets" / "audio"
VIDEO_CUTSCENES_DIR = WORKSPACE / "public" / "assets" / "video" / "cutscenes"
CUTSCENE_PLAYER_JS = WORKSPACE / "public" / "js" / "ui" / "cutscene_player.js"
VOICE_LINES_JSON = WORKSPACE / "public" / "assets" / "data" / "voice_lines.json"
CASTLE_NODES_JSON = WORKSPACE / "public" / "assets" / "data" / "castle_nodes.json"
SHARED_CLIPS_GLB = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
REPORT_PATH = WORKSPACE / "build" / "audits" / "iter_06_audio_and_cutscenes_report.json"

MEDIA_REGISTRY_JSON = WORKSPACE / "public" / "assets" / "data" / "media_registry.json"
# Expected file counts follow the media registry (the list the game itself loads), not literals.
_MEDIA_REGISTRY = json.loads(MEDIA_REGISTRY_JSON.read_text(encoding="utf-8"))
EXPECTED_COUNTS = {
    "vo": len(_MEDIA_REGISTRY["voiceLines"]),
    "sfx": len(_MEDIA_REGISTRY["sfx"]),
    "music": len(_MEDIA_REGISTRY["music"]),
}
EXPECTED_CUTSCENE_COUNT = len(_MEDIA_REGISTRY["cutscenes"])

# Cycle 22 + Cycle 41 Pure-Neural Mastering & Anti-Screech Thresholds across ALL 143 .m4a files (33 VO + 99 SFX + 11 Music)
MAX_ABS_SAMPLE_CEILING = 0.985
MIN_OVERALL_RMS_DBFS = -38.0
MAX_ABS_DC_OFFSET = 0.005
VALID_SAMPLE_RATES_HZ = {44100, 48000}
CRISP_TRANSIENT_CUES = {
    "parry_clang",
    "parry_perfect_ring",
    "parry_break_chord",
    "clash_lock_tick",
    "slash_whoosh",
    "dodge_evade",
    "shield_shatter",
    "ui_tap",
    "ui_back",
    "ui_tab_switch",
    "ui_card_select",
    "ui_modal_open",
    "ui_modal_close",
    "ui_purchase_gold",
    "ui_equip_weapon",
    "ui_equip_armor",
    "ui_equip_shield",
    "ui_equip_ring",
    "ui_stat_upgrade",
    "ui_engage_duel",
}


def compute_active_rms_dbfs(mono: np.ndarray, sr: int, gate_db: float = -42.0) -> float:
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


def max_clipped_run_length(mono: np.ndarray, thresh: float = 0.9999) -> int:
    mask = np.abs(mono) >= thresh
    if not np.any(mask):
        return 0
    padded = np.concatenate(([False], mask, [False]))
    diffs = np.diff(padded.astype(np.int8))
    starts = np.where(diffs == 1)[0]
    ends = np.where(diffs == -1)[0]
    return int(np.max(ends - starts)) if len(starts) else 0


def probe_m4a_file(path: Path, category: str, tmp_dir: Path) -> tuple[dict, list[str]]:
    errors: list[str] = []
    if not path.is_file() or path.stat().st_size < 256:
        return {"file": path.name, "category": category, "valid": False}, [
            f"{category}/{path.name}: missing or empty file"
        ]

    # 1. Container / AAC-LC codec header check via `afinfo`
    af = subprocess.run(["/usr/bin/afinfo", str(path)], capture_output=True, text=True)
    if af.returncode != 0:
        errors.append(f"{category}/{path.name}: afinfo failed ({af.stderr.strip()})")
    af_out = af.stdout
    sr_match = re.search(r"(\d+)\s*Hz", af_out)
    dur_match = re.search(r"estimated duration:\s*([\d.]+)\s*sec", af_out)
    ch_match = re.search(r"(\d+)\s+ch", af_out)
    header_sr = int(sr_match.group(1)) if sr_match else 0
    header_dur = float(dur_match.group(1)) if dur_match else 0.0
    header_channels = int(ch_match.group(1)) if ch_match else 1
    is_aac_lc = ("aac" in af_out.lower()) and ("he-aac" not in af_out.lower())
    if not is_aac_lc:
        errors.append(f"{category}/{path.name}: expected AAC-LC stream in M4A header")
    if header_sr not in VALID_SAMPLE_RATES_HZ:
        errors.append(
            f"{category}/{path.name}: sample rate {header_sr} Hz not in valid {sorted(VALID_SAMPLE_RATES_HZ)} Hz"
        )
    if header_dur <= 0.10:
        errors.append(f"{category}/{path.name}: header duration {header_dur:.3f}s <= 0.10s")

    # 2. Full Multi-Channel Float32 PCM decode via `afconvert` at native header sample rate
    decode_sr = header_sr if header_sr in VALID_SAMPLE_RATES_HZ else 44100
    wav_path = tmp_dir / f"{category}_{path.stem}.wav"
    conv = subprocess.run(
        ["/usr/bin/afconvert", "-f", "WAVE", "-d", f"LEF32@{decode_sr}", str(path), str(wav_path)],
        capture_output=True,
        text=True,
    )
    if conv.returncode != 0 or not wav_path.is_file():
        errors.append(f"{category}/{path.name}: afconvert PCM decode failed ({conv.stderr.strip()})")
        return {"file": path.name, "category": category, "valid": False}, errors

    pcm, sr = sf.read(str(wav_path), dtype="float32")
    try:
        wav_path.unlink()
    except OSError:
        pass

    if not np.all(np.isfinite(pcm)):
        errors.append(f"{category}/{path.name}: decoded PCM contains NaN or Inf samples")

    total_samples = int(pcm.size)
    if total_samples == 0:
        errors.append(f"{category}/{path.name}: decoded 0 PCM samples")
        return {"file": path.name, "category": category, "valid": False}, errors

    mono = np.mean(pcm, axis=1) if pcm.ndim > 1 else pcm
    pcm_dur = float(len(mono)) / float(sr)
    overall_rms = float(np.sqrt(np.mean(np.square(mono)) + 1e-12))
    overall_rms_db = float(20.0 * math.log10(overall_rms + 1e-12))
    active_rms_db = compute_active_rms_dbfs(mono, sr)

    # Multi-channel true sample peak & clipping ratio across ALL decoded channels
    max_abs_sample = float(np.max(np.abs(pcm)))
    peak_db = float(20.0 * math.log10(max_abs_sample + 1e-12))
    crest_db = float(20.0 * math.log10((max_abs_sample + 1e-18) / max(overall_rms, 1e-12)))
    clipped_count = int(np.sum(np.abs(pcm) > MAX_ABS_SAMPLE_CEILING))
    clipped_sample_ratio = float(clipped_count) / float(total_samples)
    clip_run = max_clipped_run_length(
        np.max(np.abs(pcm), axis=1) if pcm.ndim > 1 else pcm,
        thresh=MAX_ABS_SAMPLE_CEILING,
    )

    # Cycle 40 Hanning-window FFT spectral band distribution (anti-mush & high-frequency air verification)
    n_mono = len(mono)
    win = np.hanning(n_mono) if n_mono > 8 else np.ones(n_mono, dtype=np.float64)
    spec = np.square(np.abs(np.fft.rfft(mono.astype(np.float64) * win)))
    freqs = np.fft.rfftfreq(n_mono, 1.0 / float(sr))
    spec_total = float(np.sum(spec) + 1e-18)
    centroid_hz = float(np.sum(freqs * spec) / spec_total)
    mud_140_450_pct = float(np.sum(spec[(freqs >= 140.0) & (freqs <= 450.0)]) / spec_total) * 100.0
    air_over_6k_pct = float(np.sum(spec[freqs >= 6000.0]) / spec_total) * 100.0
    air_over_8k_pct = float(np.sum(spec[freqs >= 8000.0]) / spec_total) * 100.0

    # Worst-channel & mono DC offset
    if pcm.ndim > 1:
        ch_means = np.mean(pcm, axis=0)
        worst_idx = int(np.argmax(np.abs(ch_means)))
        dc_offset = float(ch_means[worst_idx])
    else:
        dc_offset = float(np.mean(pcm))

    min_dur = {"vo": 1.10, "sfx": 0.04, "music": 15.0}[category]
    min_rms_db = max(MIN_OVERALL_RMS_DBFS, {"vo": -32.0, "sfx": -35.0, "music": -18.5}[category])
    if pcm_dur < min_dur:
        errors.append(f"{category}/{path.name}: PCM duration {pcm_dur:.3f}s < {min_dur:.2f}s floor")
    if abs(pcm_dur - header_dur) > 0.15:
        errors.append(
            f"{category}/{path.name}: PCM duration ({pcm_dur:.3f}s) diverges from M4A header ({header_dur:.3f}s)"
        )
    if overall_rms_db < MIN_OVERALL_RMS_DBFS or overall_rms_db < min_rms_db:
        errors.append(
            f"{category}/{path.name}: silent/weak overall RMS {overall_rms_db:.2f} dBFS < {min_rms_db:.1f} dBFS"
        )
    if max_abs_sample > MAX_ABS_SAMPLE_CEILING or clipped_count > 0:
        errors.append(
            f"{category}/{path.name}: digital clipping burst maxAbsSample={max_abs_sample:.5f} > {MAX_ABS_SAMPLE_CEILING} "
            f"(clippedSamples={clipped_count}, ratio={clipped_sample_ratio:.6f})"
        )
    if abs(dc_offset) > MAX_ABS_DC_OFFSET:
        errors.append(
            f"{category}/{path.name}: DC offset |{dc_offset:.6f}| > {MAX_ABS_DC_OFFSET:.3f}"
        )
    if category == "vo" and not (-24.0 <= active_rms_db <= -9.5):
        errors.append(f"{category}/{path.name}: VO active speech RMS {active_rms_db:.2f} dBFS out of [-24.0, -9.5] dBFS")
    anti_screech = None
    if category == "music":
        if not (-18.5 <= overall_rms_db <= -11.5):
            errors.append(f"{category}/{path.name}: Music RMS {overall_rms_db:.2f} dBFS out of [-18.5, -11.5] dBFS")
        anti_screech = evaluate_musicgen_anti_screech(pcm, sr)
        if not anti_screech.get("isClean", False):
            errors.append(
                f"{category}/{path.name}: Music anti-screech critic failed ({anti_screech.get('reason')}: {anti_screech})"
            )
    if category == "sfx" and path.stem in CRISP_TRANSIENT_CUES and crest_db < 10.5:
        errors.append(
            f"{category}/{path.name}: SFX transient crest {crest_db:.2f} dB < 10.5 dB floor"
        )

    metrics = {
        "file": path.name,
        "category": category,
        "sizeBytes": path.stat().st_size,
        "codec": "AAC-LC" if is_aac_lc else "UNKNOWN",
        "aacLcValid": is_aac_lc,
        "channels": int(pcm.shape[1]) if pcm.ndim > 1 else max(1, header_channels),
        "headerSampleRateHz": header_sr,
        "headerDurationSec": round(header_dur, 4),
        "pcmDurationSec": round(pcm_dur, 4),
        "rmsDb": round(overall_rms_db, 2),
        "overallRmsDbfs": round(overall_rms_db, 2),
        "activeRmsDbfs": round(active_rms_db, 2),
        "maxAbsSample": round(max_abs_sample, 6),
        "crestDb": round(crest_db, 2),
        "centroidHz": round(centroid_hz, 1),
        "mud140To450Pct": round(mud_140_450_pct, 2),
        "airOver6kPct": round(air_over_6k_pct, 2),
        "airOver8kPct": round(air_over_8k_pct, 2),
        "antiScreechClean": bool(anti_screech.get("isClean")) if anti_screech else None,
        "clippedSampleCount": clipped_count,
        "clippedSampleRatio": round(clipped_sample_ratio, 8),
        "peakDbfs": round(peak_db, 2),
        "dcOffset": round(dc_offset, 6),
        "maxClipRunSamples": clip_run,
        "valid": len(errors) == 0,
    }
    return metrics, errors


def parse_mp4_top_level_boxes(raw: bytes) -> list[tuple[str, int]]:
    boxes: list[tuple[str, int]] = []
    off = 0
    n = len(raw)
    while off + 8 <= n:
        sz = int.from_bytes(raw[off : off + 4], "big")
        btype = raw[off + 4 : off + 8].decode("latin1", errors="replace")
        boxes.append((btype, off))
        if sz == 1:
            if off + 16 > n:
                break
            sz = int.from_bytes(raw[off + 8 : off + 16], "big")
        elif sz == 0:
            break
        if sz < 8:
            break
        off += sz
    return boxes


def probe_cutscene_mp4(sid: str, mp4_path: Path, expected_ui_dur: float) -> tuple[dict, list[str]]:
    errs: list[str] = []
    if not mp4_path.is_file() or mp4_path.stat().st_size < 4096:
        return {"id": sid, "valid": False}, [f"video/{sid}.mp4: missing or truncated .mp4 file"]

    raw = mp4_path.read_bytes()
    size_b = len(raw)
    size_mib = round(size_b / (1024 * 1024), 3)
    if raw[4:8] != b"ftyp":
        errs.append(f"video/{sid}.mp4: invalid ISO BMFF ftyp header")
    boxes = parse_mp4_top_level_boxes(raw)
    moov_off = next((o for t, o in boxes if t == "moov"), -1)
    mdat_off = next((o for t, o in boxes if t == "mdat"), -1)
    faststart = moov_off >= 0 and mdat_off >= 0 and moov_off < mdat_off
    if not faststart:
        errs.append(f"video/{sid}.mp4: missing +faststart atom order (moov={moov_off}, mdat={mdat_off})")

    width, height, fps, frame_count, vid_dur, mid_luma = 0, 0, 0.0, 0, 0.0, 0.0
    if cv2 is not None:
        cap = cv2.VideoCapture(str(mp4_path))
        if not cap.isOpened():
            errs.append(f"video/{sid}.mp4: OpenCV VideoCapture failed to open H.264 stream")
        else:
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
            frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            vid_dur = (frame_count / fps) if fps > 0.1 else 0.0
            mid_idx = max(1, frame_count // 2)
            cap.set(cv2.CAP_PROP_POS_FRAMES, mid_idx)
            ok, bgr = cap.read()
            cap.release()
            if not ok or bgr is None:
                errs.append(f"video/{sid}.mp4: failed decoding midpoint frame {mid_idx}/{frame_count}")
            else:
                mid_luma = float(bgr.mean()) / 255.0
                if not (0.06 <= mid_luma <= 0.88):
                    errs.append(f"video/{sid}.mp4: abnormal midpoint luminance {mid_luma:.4f} outside [0.06, 0.88]")
            if (width, height) != (1280, 720):
                errs.append(f"video/{sid}.mp4: expected 1280x720 resolution, got {width}x{height}")
            if not (23.5 <= fps <= 30.5):
                errs.append(f"video/{sid}.mp4: expected 24..30 fps, got {fps:.2f}")
            if vid_dur + 0.05 < expected_ui_dur + 0.25:
                errs.append(
                    f"video/{sid}.mp4: video duration {vid_dur:.2f}s shorter than UI timeline + 0.25s margin ({expected_ui_dur + 0.25:.2f}s)"
                )

    return (
        {
            "id": sid,
            "file": mp4_path.name,
            "bytes": size_b,
            "sizeMiB": size_mib,
            "faststart": faststart,
            "resolution": [width, height],
            "fps": round(fps, 2),
            "frames": frame_count,
            "videoDurationSec": round(vid_dur, 3),
            "uiTimelineDurationSec": round(expected_ui_dur, 3),
            "tailMarginSec": round(vid_dur - expected_ui_dur, 3),
            "midpointLuma": round(mid_luma, 4),
            "valid": len(errs) == 0,
        },
        errs,
    )


def load_glb_clip_names(glb_path: Path) -> set[str]:
    if not glb_path.is_file():
        return set()
    raw = glb_path.read_bytes()
    json_len = int.from_bytes(raw[12:16], "little")
    gltf_json = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    return {a.get("name", "") for a in gltf_json.get("animations", []) if a.get("name")}


def load_character_clip_catalog() -> set[str]:
    char_dir = WORKSPACE / "public" / "assets" / "models" / "characters"
    equip_dir = WORKSPACE / "public" / "assets" / "models" / "equipment"
    names: set[str] = set()
    for p in sorted(equip_dir.glob("hero_arm_*.glb")) + sorted(char_dir.glob("foe_*.glb")):
        names |= load_glb_clip_names(p)
    if SHARED_CLIPS_GLB.is_file():
        names |= load_glb_clip_names(SHARED_CLIPS_GLB)
    return names


def run_audit() -> tuple[dict, list[str]]:
    t0 = time.perf_counter()
    all_errors: list[str] = []

    voice_catalog = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))
    castle_catalog = json.loads(CASTLE_NODES_JSON.read_text(encoding="utf-8"))
    voice_lines = voice_catalog["voiceLines"]
    cutscenes = voice_catalog["cutscenes"]
    castle_nodes = castle_catalog["nodes"]
    shared_clips = load_character_clip_catalog()

    audio_metrics: dict[str, list[dict]] = {"vo": [], "sfx": [], "music": []}
    vo_pcm_dur_by_id: dict[str, float] = {}

    with tempfile.TemporaryDirectory() as td_str:
        td = Path(td_str)
        tasks: list[tuple[str, Path]] = []
        for cat, exp_count in EXPECTED_COUNTS.items():
            cat_dir = AUDIO_ROOT / cat
            files = sorted(cat_dir.glob("*.m4a"))
            if len(files) != exp_count:
                all_errors.append(f"{cat}: expected {exp_count} .m4a files, found {len(files)}")
            for f in files:
                tasks.append((cat, f))

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda item: probe_m4a_file(item[1], item[0], td), tasks))

        for (cat, f), (m, errs) in zip(tasks, results):
            audio_metrics[cat].append(m)
            all_errors.extend(errs)
            if cat == "vo":
                vo_pcm_dur_by_id[f.stem] = m.get("pcmDurationSec", 0.0)

    # 3. Verify 1:1 VO catalog sync & tight `durationSec` bounds
    vo_sync_rows = []
    for vid, vl in voice_lines.items():
        if vid not in vo_pcm_dur_by_id:
            all_errors.append(f"VOICE_LINES.{vid}: missing {vid}.m4a in public/assets/audio/vo/")
            continue
        pcm_dur = vo_pcm_dur_by_id[vid]
        dec_dur = float(vl.get("durationSec", 0.0))
        gap = round(dec_dur - pcm_dur, 4)
        if dec_dur < pcm_dur - 0.06:
            all_errors.append(
                f"VOICE_LINES.{vid}: durationSec ({dec_dur:.2f}s) truncates spoken .m4a ({pcm_dur:.2f}s) by {-gap:.2f}s"
            )
        if dec_dur > pcm_dur + 0.75:
            all_errors.append(
                f"VOICE_LINES.{vid}: durationSec ({dec_dur:.2f}s) leaves excessive dead air (+{gap:.2f}s > +0.75s) over .m4a ({pcm_dur:.2f}s)"
            )
        vo_sync_rows.append({"id": vid, "declaredSec": dec_dur, "pcmSec": round(pcm_dur, 3), "padSec": round(gap, 3)})

    # 4. Verify all 18 Cutscenes & every single beat (`53` beats + compiled timeline beats)
    valid_music_ids = {f"track_{i:02d}" for i in range(1, 12)}
    playable_kinds = {"dialogue", "action", "gesture", "camera_crane", "camera_orbit"}
    hero_profiles = {"HERO_PILOT", "WREN_MATE"}

    total_beats = 0
    playable_beats = 0
    dialogue_beats = 0
    cutscene_summaries = []

    if len(cutscenes) != EXPECTED_CUTSCENE_COUNT:
        all_errors.append(f"CUTSCENES: expected {EXPECTED_CUTSCENE_COUNT} cutscenes, found {len(cutscenes)}")

    for sid, sc in cutscenes.items():
        ch_title = sc.get("chapterTitle", "")
        ch_sub = sc.get("chapterSubtitle", "")
        m_track = sc.get("musicTrack", "")
        if not isinstance(ch_title, str) or len(ch_title.strip()) < 6:
            all_errors.append(f"{sid}: missing/short chapterTitle")
        if not isinstance(ch_sub, str) or len(ch_sub.strip()) < 6:
            all_errors.append(f"{sid}: missing/short chapterSubtitle")
        if m_track not in valid_music_ids:
            all_errors.append(f"{sid}: invalid musicTrack '{m_track}'")

        node_id = sc.get("nodeId")
        node_enc = castle_nodes.get(node_id, {}).get("encounter") if node_id else None
        def_hero_pos = (node_enc or {}).get("playerCombatPos", [0.0, 0.0, 0.85])
        def_foe_pos = (node_enc or {}).get("foeSpawnPos", [0.0, 0.0, -1.20])

        beats = sc.get("beats", [])
        scene_dur = 0.0
        for b_idx, beat in enumerate(beats):
            total_beats += 1
            kind = beat.get("kind")
            if kind in playable_kinds:
                playable_beats += 1
                for vec_key in ("eyeFrom", "eyeTo", "lookAt"):
                    vec = beat.get(vec_key)
                    if not (isinstance(vec, list) and len(vec) == 3 and all(math.isfinite(float(x)) for x in vec)):
                        all_errors.append(f"{sid}[{b_idx}] ({kind}): invalid 3D {vec_key}={vec}")
                fov = float(beat.get("fov", 0.0) or 0.0)
                if not (28.0 <= fov <= 55.0):
                    all_errors.append(f"{sid}[{b_idx}] ({kind}): fov={fov} outside [28, 55]")

                for anim_key in ("heroAnim", "foeAnim"):
                    clip = beat.get(anim_key)
                    if clip is not None and clip not in shared_clips:
                        all_errors.append(f"{sid}[{b_idx}]: {anim_key}='{clip}' missing in forge_shared_clips.glb")

                if kind == "dialogue":
                    dialogue_beats += 1
                    vid = beat.get("voiceLineId")
                    if vid not in voice_lines:
                        all_errors.append(f"{sid}[{b_idx}]: unknown voiceLineId='{vid}'")
                    else:
                        vl = voice_lines[vid]
                        scene_dur += max(2.0, float(vl.get("durationSec", 2.0)))
                        is_hero = vl.get("speakerProfileId") in hero_profiles
                        s_pos = beat.get("heroPos") or def_hero_pos
                        t_pos = beat.get("foePos") or def_foe_pos
                        spk_pos = s_pos if is_hero else t_pos
                        fx = (t_pos[0] - s_pos[0]) if is_hero else (s_pos[0] - t_pos[0])
                        fz = (t_pos[2] - s_pos[2]) if is_hero else (s_pos[2] - t_pos[2])
                        flen = math.hypot(fx, fz) or 1.0
                        fx, fz = fx / flen, fz / flen
                        for eye_key in ("eyeFrom", "eyeTo"):
                            eye = beat[eye_key]
                            vx, vz = eye[0] - spk_pos[0], eye[2] - spk_pos[2]
                            vlen = math.hypot(vx, vz) or 1.0
                            cos_f = (vx * fx + vz * fz) / vlen
                            if cos_f < 0.55:
                                all_errors.append(
                                    f"{sid}[{b_idx}] ({vid}) {eye_key}: speaker framed from behind/side (cos={cos_f:.3f} < 0.55)"
                                )
                        look = beat["lookAt"]
                        look_dist = math.hypot(look[0] - spk_pos[0], look[2] - spk_pos[2])
                        if look_dist > 1.85:
                            all_errors.append(
                                f"{sid}[{b_idx}] ({vid}): lookAt misses speaker/OTS frame XZ by {look_dist:.2f}m > 1.85m"
                            )
                else:
                    b_dur = float(beat.get("durationSec", 0.0) or 0.0)
                    if b_dur < 1.0:
                        all_errors.append(f"{sid}[{b_idx}] ({kind}): durationSec={b_dur} < 1.0s")
                    scene_dur += b_dur
            elif kind == "fade_black":
                b_dur = float(beat.get("durationSec", 0.0) or 0.0)
                if b_dur <= 0.2:
                    all_errors.append(f"{sid}[{b_idx}] (fade_black): durationSec={b_dur} <= 0.2s")
                scene_dur += b_dur
            elif kind == "diegetic_3d_choice":
                if len(beat.get("choices", [])) != 2:
                    all_errors.append(f"{sid}[{b_idx}] (diegetic_3d_choice): expected 2 choices")
            elif kind == "roll_credits":
                if beat.get("endingCode") not in {"ENDING_TEND", "ENDING_BREAK", "ENDING_ROOT"}:
                    all_errors.append(f"{sid}[{b_idx}] (roll_credits): invalid endingCode")
            else:
                all_errors.append(f"{sid}[{b_idx}]: unknown beat kind '{kind}'")

        cutscene_summaries.append(
            {
                "id": sid,
                "chapterTitle": ch_title,
                "beatCount": len(beats),
                "totalDurationSec": round(scene_dur, 2),
            }
        )

    # 4b. Verify all 18 Pre-Rendered Cinema Cutscene `.mp4` Videos & `CutscenePlayer` `<video>` Layer (v45)
    cinema_video_rows = []
    for sid, sc in cutscenes.items():
        ui_dur = 0.0
        for beat in sc.get("beats", []):
            bk = beat.get("kind")
            vid = beat.get("voiceLineId")
            if bk == "dialogue" and vid in voice_lines:
                ui_dur += max(2.0, float(voice_lines[vid].get("durationSec", 3.0)))
            elif bk in ("camera_crane", "camera_orbit"):
                ui_dur += max(1.6, float(beat.get("durationSec", 2.2)))
            elif bk == "gesture" and float(beat.get("durationSec", 0.0) or 0.0) > 0:
                ui_dur += max(1.2, float(beat["durationSec"]))
            elif bk == "action" and float(beat.get("durationSec", 0.0) or 0.0) > 0:
                ui_dur += min(2.8, max(1.1, float(beat["durationSec"])))
        mp4_path = VIDEO_CUTSCENES_DIR / f"{sid}.mp4"
        v_meta, v_errs = probe_cutscene_mp4(sid, mp4_path, ui_dur)
        cinema_video_rows.append(v_meta)
        all_errors.extend(v_errs)

    total_video_mib = round(sum(r.get("sizeMiB", 0.0) for r in cinema_video_rows), 2)
    if total_video_mib > 60.0:
        all_errors.append(f"Cinema MP4 pack {total_video_mib:.2f} MiB exceeds 60.0 MiB offline pack ceiling")

    cp_src = CUTSCENE_PLAYER_JS.read_text(encoding="utf-8") if CUTSCENE_PLAYER_JS.is_file() else ""
    for req_cp in ("eb-cutscene-cinema-video", "playsinline", "preload", "currentTime"):
        if req_cp not in cp_src:
            all_errors.append(f"cutscene_player.js missing v45 cinema video token: {req_cp}")

    # 5. Verify Cycle 10 Sound Engine (`sound_engine.js` / `webaudio_mixer.js`) Material Shield Foley & Footsteps
    sound_engine_js = WORKSPACE / "public" / "js" / "audio" / "sound_engine.js"
    mixer_js = WORKSPACE / "public" / "js" / "audio" / "webaudio_mixer.js"
    if not sound_engine_js.is_file():
        all_errors.append("Missing public/js/audio/sound_engine.js")
    mixer_src = mixer_js.read_text(encoding="utf-8") if mixer_js.is_file() else ""
    for req_token in (
        "playMaterialShieldBlock",
        "playShieldImpact",
        "playExplorationFootstep",
        "FOOTSTEP_BASE_GAIN = 0.10",
        "uiGain",
        "this.zoneConvolver = null",
        "sidechainDuckGain",
        "preloadCoreSFX",
        "playWeaponSwing",
        "playWeaponHit",
        "playFoeSwing",
        "playFoeHitPlayer",
        "setCombatMixState",
        "parry_perfect_ring",
        "resolveEquipFoleyCue",
        'WOOD:',
        'BONE:',
        'STEEL:',
        'ENERGY:',
        'STONE:',
        'DUNGEON:',
    ):
        if req_token not in mixer_src:
            all_errors.append(f"webaudio_mixer.js missing Cycle 10/41 foley/mixer token: {req_token}")
    if "createConvolver(" in mixer_src:
        all_errors.append("webaudio_mixer.js must NOT call createConvolver() (zero synthetic noise-reverb in Cycle 41)")

    elapsed_s = round(time.perf_counter() - t0, 3)
    all_rows = [m for rows in audio_metrics.values() for m in rows]
    total_audio_files = len(all_rows)
    music_rows = audio_metrics["music"]
    sfx_by_stem = {Path(m["file"]).stem: m for m in audio_metrics["sfx"]}
    ppr = sfx_by_stem.get("parry_perfect_ring", {})
    anti_mush_summary = {
        "allSpectralGatesPassed": len(all_errors) == 0,
        "allMusicAntiScreechClean": all(bool(m.get("antiScreechClean")) for m in music_rows),
        "parryPerfectRingCentroidHz": ppr.get("centroidHz", 0.0),
        "parryPerfectRingCrestDb": ppr.get("crestDb", 0.0),
        "uiEquipWeaponCrestDb": sfx_by_stem.get("ui_equip_weapon", {}).get("crestDb", 0.0),
    }
    waveform_summary = {
        "maxAbsSampleObserved": round(max((m.get("maxAbsSample", 0.0) for m in all_rows), default=0.0), 6),
        "maxClippedSampleRatioObserved": round(
            max((m.get("clippedSampleRatio", 0.0) for m in all_rows), default=0.0), 8
        ),
        "minRmsDbObserved": round(min((m.get("rmsDb", 0.0) for m in all_rows), default=0.0), 2),
        "maxAbsDcOffsetObserved": round(max((abs(m.get("dcOffset", 0.0)) for m in all_rows), default=0.0), 6),
        "sampleRatesObservedHz": sorted({m.get("headerSampleRateHz", 0) for m in all_rows}),
        "allAacLcValid": all(bool(m.get("aacLcValid")) for m in all_rows),
        "clippedFilesCount": sum(1 for m in all_rows if m.get("clippedSampleCount", 0) > 0),
        "silentFilesCount": sum(1 for m in all_rows if m.get("rmsDb", -999.0) < MIN_OVERALL_RMS_DBFS),
        "dcOffsetViolationsCount": sum(1 for m in all_rows if abs(m.get("dcOffset", 1.0)) > MAX_ABS_DC_OFFSET),
    }
    report = {
        "cycle": 22,
        "spectralCycle": 40,
        "elapsedSec": elapsed_s,
        "totalAudioFilesAudited": total_audio_files,
        "countsByCategory": {k: len(v) for k, v in audio_metrics.items()},
        "waveformMasteringSummary": waveform_summary,
        "antiMushSpectralSummary": anti_mush_summary,
        "totalCutscenesAudited": len(cutscenes),
        "totalCinemaVideosAudited": len(cinema_video_rows),
        "totalCinemaVideosMiB": total_video_mib,
        "totalBeatsAudited": total_beats,
        "playableBeatsAudited": playable_beats,
        "dialogueBeatsAudited": dialogue_beats,
        "errorCount": len(all_errors),
        "errors": all_errors,
        "voDurationSync": vo_sync_rows,
        "cutscenes": cutscene_summaries,
        "cinemaVideos": cinema_video_rows,
        "audioMetrics": audio_metrics,
    }
    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report, all_errors


def main() -> int:
    report, errors = run_audit()
    vo_rms = [m["activeRmsDbfs"] for m in report["audioMetrics"]["vo"] if "activeRmsDbfs" in m]
    mus_rms = [m["overallRmsDbfs"] for m in report["audioMetrics"]["music"] if "overallRmsDbfs" in m]
    sfx_rms = [m["overallRmsDbfs"] for m in report["audioMetrics"]["sfx"] if "overallRmsDbfs" in m]
    print(
        f"[AUDIO+CUTSCENE AUDIT] files={report['totalAudioFilesAudited']}/{sum(EXPECTED_COUNTS.values())} "
        f"(VO={report['countsByCategory']['vo']} activeRMS=[{min(vo_rms):.1f}..{max(vo_rms):.1f} dBFS], "
        f"SFX={report['countsByCategory']['sfx']} RMS=[{min(sfx_rms):.1f}..{max(sfx_rms):.1f} dBFS], "
        f"MUSIC={report['countsByCategory']['music']} RMS=[{min(mus_rms):.1f}..{max(mus_rms):.1f} dBFS]) | "
        f"cutscenes={report['totalCutscenesAudited']}/{EXPECTED_CUTSCENE_COUNT} beats={report['totalBeatsAudited']} "
        f"(playable={report['playableBeatsAudited']}, dialogue={report['dialogueBeatsAudited']}) | "
        f"errors={report['errorCount']} ({report['elapsedSec']}s)"
    )
    if errors:
        for e in errors[:25]:
            print(f"  ERROR: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
