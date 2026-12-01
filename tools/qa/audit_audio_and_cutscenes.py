#!/usr/bin/env python3
"""
Cycle 06 Automated 81-File Audio Mastering & 18-Cutscene Beat Integrity Auditor
(`tools/qa/audit_audio_and_cutscenes.py`)

Audits ALL 81 `.m4a` audio assets under `public/assets/audio/`:
  - 33 Spoken Neural Pangean VO lines (`public/assets/audio/vo/vo_01..33.m4a`)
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

WORKSPACE = Path(__file__).resolve().parents[2]
AUDIO_ROOT = WORKSPACE / "public" / "assets" / "audio"
VOICE_LINES_JSON = WORKSPACE / "public" / "assets" / "data" / "voice_lines.json"
CASTLE_NODES_JSON = WORKSPACE / "public" / "assets" / "data" / "castle_nodes.json"
SHARED_CLIPS_GLB = WORKSPACE / "public" / "assets" / "models" / "characters" / "forge_shared_clips.glb"
REPORT_PATH = WORKSPACE / "build" / "audits" / "iter_06_audio_and_cutscenes_report.json"

EXPECTED_COUNTS = {
    "vo": 33,
    "sfx": 84,
    "music": 11,
}

# Cycle 22 + Cycle 40 Strict Mastering & Anti-Mush Spectral Thresholds across ALL 128 .m4a files (33 VO + 84 SFX + 11 Music)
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
    min_rms_db = max(MIN_OVERALL_RMS_DBFS, {"vo": -28.0, "sfx": -34.0, "music": -20.0}[category])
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
    if category == "vo" and not (-17.5 <= active_rms_db <= -12.5):
        errors.append(f"{category}/{path.name}: VO active speech RMS {active_rms_db:.2f} dBFS out of [-17.5, -12.5] dBFS")
    if category == "vo" and peak_db > -0.50:
        errors.append(f"{category}/{path.name}: VO post-AAC peak {peak_db:.2f} dBTP > -0.50 dBTP ceiling")
    if category == "music" and not (-18.0 <= overall_rms_db <= -11.5):
        errors.append(f"{category}/{path.name}: Music RMS {overall_rms_db:.2f} dBFS out of [-18.0, -11.5] dBFS")
    if category == "music" and peak_db > -0.50:
        errors.append(f"{category}/{path.name}: Music post-AAC peak {peak_db:.2f} dBTP > -0.50 dBTP ceiling")
    if category == "music" and mud_140_450_pct > 36.0:
        errors.append(
            f"{category}/{path.name}: Music 140-450 Hz mud {mud_140_450_pct:.2f}% > 36.0% anti-mush ceiling"
        )
    if category == "music" and air_over_6k_pct < 2.0:
        errors.append(
            f"{category}/{path.name}: Music >6 kHz orchestral air {air_over_6k_pct:.2f}% < 2.0% floor"
        )
    if category == "sfx" and path.stem in CRISP_TRANSIENT_CUES:
        if crest_db < 14.5:
            errors.append(
                f"{category}/{path.name}: SFX transient crest {crest_db:.2f} dB < 14.5 dB anti-smear floor"
            )
        if air_over_8k_pct < 3.0:
            errors.append(
                f"{category}/{path.name}: SFX >8 kHz crisp air {air_over_8k_pct:.2f}% < 3.0% floor"
            )
    if category == "sfx" and path.stem.startswith("ui_") and mud_140_450_pct > 15.0:
        errors.append(
            f"{category}/{path.name}: UI earcon 140-450 Hz mud {mud_140_450_pct:.2f}% > 15.0% ceiling"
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
        "clippedSampleCount": clipped_count,
        "clippedSampleRatio": round(clipped_sample_ratio, 8),
        "peakDbfs": round(peak_db, 2),
        "dcOffset": round(dc_offset, 6),
        "maxClipRunSamples": clip_run,
        "valid": len(errors) == 0,
    }
    return metrics, errors


def load_shared_clip_names(glb_path: Path) -> set[str]:
    raw = glb_path.read_bytes()
    json_len = int.from_bytes(raw[12:16], "little")
    gltf_json = json.loads(raw[20 : 20 + json_len].decode("utf-8"))
    return {a.get("name", "") for a in gltf_json.get("animations", [])}


def run_audit() -> tuple[dict, list[str]]:
    t0 = time.perf_counter()
    all_errors: list[str] = []

    voice_catalog = json.loads(VOICE_LINES_JSON.read_text(encoding="utf-8"))
    castle_catalog = json.loads(CASTLE_NODES_JSON.read_text(encoding="utf-8"))
    voice_lines = voice_catalog["voiceLines"]
    cutscenes = voice_catalog["cutscenes"]
    castle_nodes = castle_catalog["nodes"]
    shared_clips = load_shared_clip_names(SHARED_CLIPS_GLB)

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
    siris_profiles = {"SIRIS_DESCENDANT", "PROLOGUE_ANCESTOR"}

    total_beats = 0
    playable_beats = 0
    dialogue_beats = 0
    cutscene_summaries = []

    if len(cutscenes) != 18:
        all_errors.append(f"CUTSCENES: expected 18 cutscenes, found {len(cutscenes)}")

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
        def_siris_pos = (node_enc or {}).get("playerCombatPos", [0.0, 0.0, 0.85])
        def_titan_pos = (node_enc or {}).get("titanSpawnPos", [0.0, 0.0, -1.20])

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

                for anim_key in ("sirisAnim", "titanAnim"):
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
                        is_siris = vl.get("speakerProfileId") in siris_profiles
                        s_pos = beat.get("sirisPos") or def_siris_pos
                        t_pos = beat.get("titanPos") or def_titan_pos
                        spk_pos = s_pos if is_siris else t_pos
                        fx = (t_pos[0] - s_pos[0]) if is_siris else (s_pos[0] - t_pos[0])
                        fz = (t_pos[2] - s_pos[2]) if is_siris else (s_pos[2] - t_pos[2])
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
                if beat.get("endingCode") not in {"ENDING_A", "ENDING_B", "ENDING_C"}:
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
        "zoneConvolver",
        "sidechainDuckGain",
        "masterCompressor",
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
            all_errors.append(f"webaudio_mixer.js missing Cycle 10/40 foley/mixer token: {req_token}")

    elapsed_s = round(time.perf_counter() - t0, 3)
    all_rows = [m for rows in audio_metrics.values() for m in rows]
    total_audio_files = len(all_rows)
    music_rows = audio_metrics["music"]
    sfx_by_stem = {Path(m["file"]).stem: m for m in audio_metrics["sfx"]}
    ppr = sfx_by_stem.get("parry_perfect_ring", {})
    anti_mush_summary = {
        "allSpectralGatesPassed": len(all_errors) == 0,
        "musicMaxMud140To450Pct": round(max((m.get("mud140To450Pct", 100.0) for m in music_rows), default=100.0), 2),
        "musicMinAirOver6kPct": round(min((m.get("airOver6kPct", 0.0) for m in music_rows), default=0.0), 2),
        "parryPerfectRingCentroidHz": ppr.get("centroidHz", 0.0),
        "parryPerfectRingCrestDb": ppr.get("crestDb", 0.0),
        "parryPerfectRingAirOver8kPct": ppr.get("airOver8kPct", 0.0),
        "uiEquipWeaponCrestDb": sfx_by_stem.get("ui_equip_weapon", {}).get("crestDb", 0.0),
        "uiEquipWeaponAirOver8kPct": sfx_by_stem.get("ui_equip_weapon", {}).get("airOver8kPct", 0.0),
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
        "totalBeatsAudited": total_beats,
        "playableBeatsAudited": playable_beats,
        "dialogueBeatsAudited": dialogue_beats,
        "errorCount": len(all_errors),
        "errors": all_errors,
        "voDurationSync": vo_sync_rows,
        "cutscenes": cutscene_summaries,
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
        f"cutscenes={report['totalCutscenesAudited']}/18 beats={report['totalBeatsAudited']} "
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
