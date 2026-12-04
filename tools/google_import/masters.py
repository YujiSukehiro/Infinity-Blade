"""Install finished per-scene cutscene masters (`ingest.py --masters`).

A master is what the cutscene assembler (tools/cutscene_edit/assemble.py) writes into build/cutscene_masters/:

    <SCENE_ID>.mp4          the finished, already-cut film
    <SCENE_ID>.beats.json   beat / subtitle timing from the same timeline, in the media registry's format:
                            {id, video{durationSec}, shots[{durationSec, subtitle{s?,e,c?}}], cuts[], cutPointsSec[],
                             subtitleCues[{atSec, s?, e, c?}], cantBeatIndex, incomplete, plate?, trigger?}
    <SCENE_ID>.m4a          optional: the scene's master audio (else the film's own audio track is used)

Nothing is re-cut. The film is copied (remuxed for +faststart) when it already meets the game's format, and
transcoded only when it does not (codec, size, frame rate, pixel format or bitrate); the master audio is copied when
it is AAC-LC 44.1 kHz stereo under the cutscene peak ceiling, else re-encoded to it. Beats, subtitles and shots go
straight from beats.json into the registry row, which is marked `"master"` so raw-shot ingest never overwrites it.
The masters folder is only read.
"""
from __future__ import annotations

import copy
import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import gi_lib as gi

MASTERS_STATE_KEY = "masters"
DURATION_TOLERANCE_SEC = 0.12  # beats.json shot sum vs measured film; one frame at 24 fps is 0.042 s
AUDIO_VIDEO_TOLERANCE_SEC = 0.06


def default_masters_dir() -> Path:
    """build/cutscene_masters of this checkout, or of the main checkout when this is a git worktree."""
    own = gi.REPO_ROOT / "build" / "cutscene_masters"
    if own.is_dir():
        return own
    try:
        common = subprocess.run(["git", "rev-parse", "--git-common-dir"], capture_output=True, text=True,
                                cwd=gi.REPO_ROOT).stdout.strip()
        if common:
            main_root = (gi.REPO_ROOT / common).resolve().parent
            return main_root / "build" / "cutscene_masters"
    except OSError:
        pass
    return own


def list_masters(masters_dir: Path) -> List[str]:
    return sorted(p.name[: -len(".beats.json")] for p in masters_dir.glob("*.beats.json") if not p.name.startswith((".", "_")))


def _num(v: Any) -> Optional[float]:
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def _sub(row: Any) -> Dict[str, str]:
    return gi._subtitle_row(row)  # {s?, e, c?}


def read_master(masters_dir: Path, scene: str) -> Dict[str, Any]:
    """Load and check one master. Raises MediaError listing every problem."""
    beats_p = masters_dir / f"{scene}.beats.json"
    mp4_p = masters_dir / f"{scene}.mp4"
    m4a_p = masters_dir / f"{scene}.m4a"
    errs: List[str] = []
    try:
        beats = json.loads(beats_p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise gi.MediaError(f"master {scene}: cannot read {beats_p.name} ({exc})")
    if not gi.ID_RE.match(scene):
        errs.append(f"scene id {scene!r} is not a valid id")
    if beats.get("id") not in (None, scene):
        errs.append(f"beats.json id is {beats.get('id')!r}, file name says {scene}")
    if not mp4_p.is_file():
        errs.append(f"{mp4_p.name} is missing")
    if beats.get("incomplete"):
        errs.append("beats.json says incomplete: true (the assembler is missing shots); not installing")
    shots = beats.get("shots")
    if not isinstance(shots, list) or not shots:
        errs.append("shots must be a non-empty list")
        shots = []
    rows = []
    for i, s in enumerate(shots):
        d = _num((s or {}).get("durationSec"))
        if d is None or d <= 0:
            errs.append(f"shots[{i}].durationSec must be > 0")
            continue
        rows.append({"durationSec": round(d, 4), "subtitle": _sub((s or {}).get("subtitle"))})
    cues_in = beats.get("subtitleCues")
    cues: List[Dict[str, Any]] = []
    if cues_in is not None:
        if not isinstance(cues_in, list):
            errs.append("subtitleCues must be a list")
        else:
            last = -1.0
            for i, c in enumerate(cues_in):
                at = _num((c or {}).get("atSec"))
                if at is None or at < 0 or at + 1e-9 < last:
                    errs.append(f"subtitleCues[{i}].atSec must be >= 0 and sorted")
                    continue
                last = at
                cues.append({"atSec": round(at, 4), **_sub(c)})
    cuts = beats.get("cuts")
    if cuts is not None and (not isinstance(cuts, list) or any((_num(c) or 0) <= 0 for c in cuts)):
        errs.append("cuts must be a list of durations > 0")
        cuts = None
    cut_points = beats.get("cutPointsSec") or []
    if not isinstance(cut_points, list) or any(_num(c) is None for c in cut_points):
        errs.append("cutPointsSec must be a list of seconds")
        cut_points = []
    cbi = beats.get("cantBeatIndex")
    if cbi is not None and (not isinstance(cbi, int) or isinstance(cbi, bool) or not 0 <= cbi < max(1, len(rows))):
        errs.append(f"cantBeatIndex {cbi!r} is not a beat index")
    trig = beats.get("trigger")
    if trig is not None and (not isinstance(trig, dict) or trig.get("type") not in gi.TRIGGER_TYPES
                             or (trig["type"] == "PRE_FIGHT" and not isinstance(trig.get("nodeId"), str))):
        errs.append("trigger must be {type: ENGINE|PRE_FIGHT|MANUAL, nodeId (PRE_FIGHT)}")
    if errs:
        raise gi.MediaError(f"master {scene}: " + "; ".join(errs))
    return {
        "scene": scene, "beatsPath": beats_p, "mp4Path": mp4_p, "m4aPath": m4a_p if m4a_p.is_file() else None,
        "rows": rows, "cues": cues or None, "cuts": [round(float(c), 4) for c in cuts] if cuts else [r["durationSec"] for r in rows],
        "cutPointsSec": [float(c) for c in cut_points], "cantBeatIndex": cbi, "trigger": trig,
        "plate": beats.get("plate") if isinstance(beats.get("plate"), dict) else None,
        "provenance": {k: beats[k] for k in ("generatedBy", "edl") if isinstance(beats.get(k), str)},
    }


def master_fingerprint(m: Dict[str, Any]) -> str:
    parts = [gi.sha256_file(m["beatsPath"]), gi.sha256_file(m["mp4Path"]),
             gi.sha256_file(m["m4aPath"]) if m["m4aPath"] else None, gi.VIDEO_SPEC, gi.RECIPE_VERSION]
    return hashlib.sha1(json.dumps(parts, sort_keys=True).encode("utf-8")).hexdigest()[:16]


def video_format_problems(info: Dict[str, Any], size_bytes: int) -> List[str]:
    """Why a film cannot be shipped as-is (empty: copy it)."""
    v = info.get("video")
    if not v:
        return ["no video stream"]
    out = []
    if v["codec"] != "h264":
        out.append(f"codec {v['codec']}")
    if (v["width"], v["height"]) != (gi.VIDEO_SPEC["width"], gi.VIDEO_SPEC["height"]):
        out.append(f"size {v['width']}x{v['height']}")
    if not any(abs(v["fps"] - f) < 0.01 for f in gi.VIDEO_SPEC["allowedFps"]):
        out.append(f"{v['fps']:.3f} fps")
    if v["pixFmt"] != "yuv420p":
        out.append(f"pixel format {v['pixFmt']}")
    dur = v["durationSec"] or info["durationSec"]
    kbps = size_bytes * 8 / 1000.0 / max(dur, 1e-3)
    cap = gi.VIDEO_SPEC["maxrateKbps"] * 1.08 + gi.VIDEO_SPEC["muxAudioKbps"] + 64
    if kbps > cap:
        out.append(f"{kbps:.0f} kbit/s over the {cap:.0f} kbit/s streaming cap")
    return out


def _audio_ok(info: Dict[str, Any]) -> bool:
    a = info.get("audio")
    return bool(a) and a["codec"] == "aac" and a["sampleRate"] == gi.AUDIO_SR and a["channels"] == 2 \
        and (a.get("profile") or "LC") == "LC"


def install_master(m: Dict[str, Any], out_root: Path, scratch: Path) -> Dict[str, Any]:
    """Write <video dir>/<scene>.mp4 and <master dir>/<scene>.m4a. Returns {outputs, durationSec, transcoded, ...}."""
    ff, _fp = gi.require_ffmpeg()
    scene = m["scene"]
    src = m["mp4Path"]
    info = gi.probe(src)
    problems = video_format_problems(info, src.stat().st_size)
    fps = next((f for f in gi.VIDEO_SPEC["allowedFps"] if info["video"] and abs(info["video"]["fps"] - f) < 0.6),
               gi.VIDEO_SPEC["fallbackFps"])
    v_only = scratch / f"{scene}.video.mp4"
    if problems:
        W, H = gi.VIDEO_SPEC["width"], gi.VIDEO_SPEC["height"]
        keys = sorted({round(t, 3) for t in m["cutPointsSec"]} | _beat_starts(m["rows"]))
        cmd = [ff, "-y", "-v", "error", "-i", str(src), "-map", "0:v:0", "-an",
               "-vf", f"fps={fps},scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos,"
                      f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p",
               "-c:v", "libx264", "-preset", "medium", "-crf", str(gi.VIDEO_SPEC["crf"]), "-profile:v", "high",
               "-level:v", "3.1", "-g", str(fps), "-keyint_min", str(fps), "-sc_threshold", "0",
               "-maxrate", f"{gi.VIDEO_SPEC['maxrateKbps']}k", "-bufsize", f"{gi.VIDEO_SPEC['maxrateKbps'] * 2}k",
               "-pix_fmt", "yuv420p", "-r", str(fps)]
        keys = [k for k in keys if k > 0]
        if keys:
            cmd += ["-force_key_frames", ",".join(f"{k:.4f}" for k in keys)]
        cmd += gi._BITEXACT + ["-flags:v", "+bitexact", "-movflags", "+faststart", str(v_only)]
    else:
        cmd = [ff, "-y", "-v", "error", "-i", str(src), "-map", "0:v:0", "-an", "-c:v", "copy"] + gi._BITEXACT + \
              ["-movflags", "+faststart", str(v_only)]
    gi._run(cmd)
    v_dur = gi.probe(v_only)["video"]["durationSec"]

    # master audio: the separate .m4a if the assembler wrote one, else the film's own audio
    spec = gi.AUDIO_SPEC["cutscene_master"]
    ceil_db = gi.lin_to_db(spec["peakCeiling"])
    a_src = m["m4aPath"] or src
    a_info = gi.probe(a_src)
    if not a_info.get("audio"):
        raise gi.MediaError(f"master {scene}: {a_src.name} has no audio")
    wav = scratch / f"{scene}.wav"
    gi._run([ff, "-y", "-v", "error", "-i", str(a_src), "-vn", "-af",
             f"aresample={gi.AUDIO_SR},aformat=sample_fmts=flt:channel_layouts=stereo,apad=whole_dur={v_dur:.6f},atrim=duration={v_dur:.6f}"]
            + gi._BITEXACT + ["-c:a", "pcm_f32le", str(wav)])
    lv = gi.measure_levels(a_src)
    tmp_master = scratch / f"{scene}.m4a"
    audio_copied = False
    a_dur = a_info["audio"]["durationSec"]
    if m["m4aPath"] and _audio_ok(a_info) and lv["peakDb"] <= ceil_db and abs(a_dur - v_dur) <= AUDIO_VIDEO_TOLERANCE_SEC:
        gi._run([ff, "-y", "-v", "error", "-i", str(a_src), "-map", "0:a:0", "-c:a", "copy"] + gi._BITEXACT
                + ["-movflags", "+faststart", "-f", "ipod", str(tmp_master)])
        audio_copied = True
    else:
        gain = 0.0 if lv["peakDb"] == float("-inf") else min(0.0, ceil_db - lv["peakDb"])
        gi.encode_aac_closed_loop(wav, tmp_master, gain, ceil_db, False, 0.0, 0.0)
    # the film's muxed track: same audio at the streaming bitrate (the game mutes the <video> and plays the master)
    tmp_mp4 = scratch / f"{scene}.mp4"
    gain = 0.0 if lv["peakDb"] == float("-inf") else min(0.0, ceil_db - lv["peakDb"])
    gi.encode_aac_closed_loop(wav, tmp_mp4, gain, ceil_db, False, 0.0, 0.0, kbps=gi.VIDEO_SPEC["muxAudioKbps"], video=v_only)

    out = gi.probe(tmp_mp4)
    checks = []
    if video_format_problems(out, tmp_mp4.stat().st_size):
        checks += video_format_problems(out, tmp_mp4.stat().st_size)
    if not gi.moov_before_mdat(tmp_mp4):
        checks.append("moov atom is not before mdat")
    md = gi.probe(tmp_master)["durationSec"]
    if abs(md - out["video"]["durationSec"]) > AUDIO_VIDEO_TOLERANCE_SEC:
        checks.append(f"master audio {md:.3f}s vs film {out['video']['durationSec']:.3f}s")
    beat_sum = sum(r["durationSec"] for r in m["rows"])
    if abs(beat_sum - out["video"]["durationSec"]) > DURATION_TOLERANCE_SEC:
        checks.append(f"beats.json shots add up to {beat_sum:.3f}s but the film is {out['video']['durationSec']:.3f}s")
    if checks:
        raise gi.MediaError(f"master {scene}: output failed self-check: " + "; ".join(checks))
    video_dest = f"{gi.DEST_DIR_BY_KIND[gi.KIND_SHOT]}/{scene}.mp4"
    master_dest = gi.master_dest_for(video_dest)
    outputs = [
        {"path": video_dest, **gi.install_file(tmp_mp4, out_root / video_dest)},
        {"path": master_dest, **gi.install_file(tmp_master, out_root / master_dest)},
    ]
    return {
        "outputs": outputs, "durationSec": round(out["video"]["durationSec"], 4), "fps": fps,
        "transcoded": problems, "audioCopied": audio_copied,
        "kbps": round(outputs[0]["bytes"] * 8 / 1000.0 / max(out["video"]["durationSec"], 1e-3)),
    }


def _beat_starts(rows: List[Dict[str, Any]]) -> set:
    t, out = 0.0, set()
    for r in rows[:-1]:
        t += r["durationSec"]
        out.add(round(t, 3))
    return out


def apply_master_to_registry(reg: Dict[str, Any], m: Dict[str, Any], installed: Dict[str, Any]) -> Tuple[Dict[str, Any], List[str]]:
    """The registry row for an installed master: video, shots, cuts, cues and timing straight from beats.json. The
    staged 3D spec keeps its beats when they line up 1:1 with the master's beats (durations follow the master);
    otherwise it is re-laid as one staging beat per master beat, reusing the old beats' cameras and clips.
    Returns (row, warnings)."""
    scene = m["scene"]
    warnings: List[str] = []
    old = reg["cutscenes"].get(scene)
    cs = copy.deepcopy(old) if old else {"id": scene}
    video_dest = installed["outputs"][0]["path"]
    cs["video"] = {"file": video_dest, "masterAudio": installed["outputs"][1]["path"], "nativeAudio": True,
                   "durationSec": installed["durationSec"]}
    rows = m["rows"]
    cs["shots"] = [{"durationSec": r["durationSec"], "subtitle": r["subtitle"]} for r in rows]
    cs["cuts"] = m["cuts"]
    if m["cues"]:
        cs["subtitleCues"] = m["cues"]
    else:
        cs.pop("subtitleCues", None)
    cs["cantBeatIndex"] = m["cantBeatIndex"] if isinstance(m["cantBeatIndex"], int) else None
    plate = dict(cs.get("plate") or {})
    if m["plate"]:
        plate.update({k: v for k, v in m["plate"].items() if k in ("chapterTitle", "chapterSubtitle") and isinstance(v, str)})
    plate.setdefault("chapterTitle", gi._title_from_id(scene))
    plate.setdefault("chapterSubtitle", "")
    cs["plate"] = plate
    cs["audioTransition"] = {**gi.DEFAULT_TRANSITION, **(cs.get("audioTransition") or {})}
    if m["trigger"]:
        cs["trigger"] = dict(m["trigger"])
    cs.setdefault("trigger", {"type": "MANUAL"})
    cs["master"] = {"fingerprint": installed.get("fingerprint"), **m["provenance"]}
    spec = cs.get("spec")
    if not spec:
        spec = {
            "id": scene, "nodeId": (cs["trigger"] or {}).get("nodeId") or "NODE_01", "titleCard": None,
            "chapterTitle": plate["chapterTitle"], "chapterSubtitle": plate["chapterSubtitle"], "musicTrack": None,
            "usesPlayerEquippedGear": True, "skippable": True,
            "beats": [{"kind": "action", "anim": None, "durationSec": r["durationSec"]} for r in rows],
        }
    else:
        spec = copy.deepcopy(spec)
        vls = reg.get("voiceLines", {})
        playable = gi._ui_playable_beats(spec, vls)
        fits = len(playable) == len(rows) and all(
            not (vls.get(b.get("voiceLineId") or "")) or
            r["durationSec"] + 1e-6 >= float(vls[b["voiceLineId"]].get("durationSec") or 0) + gi.VO_TAIL_MARGIN_SEC
            for b, r in zip(playable, rows))
        if fits:
            for b, r in zip(playable, rows):
                if b.get("kind") != "diegetic_3d_choice":
                    b["durationSec"] = r["durationSec"]
        else:
            if any(b.get("kind") == "diegetic_3d_choice" for b in playable):
                raise gi.MediaError(f"master {scene}: the staged scene has a story choice and {len(playable)} playable "
                                    f"beats; the master has {len(rows)}. Re-time the choice in the master's beats.json")
            dropped = [b["voiceLineId"] for b in playable if b.get("voiceLineId")]
            tail = [b for b in spec["beats"] if b not in playable and b.get("kind") == "roll_credits"]
            new_beats = []
            for i, r in enumerate(rows):
                tpl = copy.deepcopy(playable[min(i, len(playable) - 1)]) if playable else {}
                tpl.pop("voiceLineId", None)
                tpl.update({"kind": "action", "durationSec": r["durationSec"]})
                new_beats.append(tpl)
            spec["beats"] = new_beats + tail
            if dropped:
                warnings.append(f"spec re-laid as {len(rows)} staging beats to match the master; the master's own audio "
                                f"carries the dialogue (voice lines no longer on a beat: {', '.join(dropped)})")
        spec["chapterTitle"] = plate["chapterTitle"]
        spec["chapterSubtitle"] = plate["chapterSubtitle"]
    cs["spec"] = spec
    return cs, warnings


def run_masters(args: Any) -> Dict[str, Any]:
    """Install every (or the --scene) master found in args.masters_dir. Returns a report like run_once."""
    out_root: Path = args.out_root
    masters_dir: Path = args.masters_dir
    work_dir = gi.work_dir_for(out_root, args.work_dir)
    state = gi.load_state(work_dir)
    state.setdefault(MASTERS_STATE_KEY, {})
    report: Dict[str, Any] = {"actions": [], "errors": [], "notes": [], "wiring": [], "manifest": None, "registry": None,
                              "changed": False, "assetsChanged": False, "mastersDir": str(masters_dir)}
    if not masters_dir.is_dir():
        report["notes"].append(f"no masters folder at {masters_dir}")
        return report
    scenes = list_masters(masters_dir)
    if args.scenes:
        missing = [s for s in args.scenes if s not in scenes]
        for s in missing:
            report["errors"].append(f"no master for {s} in {masters_dir}")
        scenes = [s for s in scenes if s in args.scenes]
    if not scenes:
        report["notes"].append(f"no <SCENE_ID>.beats.json masters in {masters_dir}")
        return report
    reg, existed = gi.load_registry(out_root)
    new_reg = copy.deepcopy(reg)
    changes = []
    scratch: Optional[Path] = None
    try:
        for scene in scenes:
            base = {"id": scene, "kind": "master", "dest": f"{gi.DEST_DIR_BY_KIND[gi.KIND_SHOT]}/{scene}.mp4"}
            try:
                m = read_master(masters_dir, scene)
                fp = master_fingerprint(m)
                prev = state[MASTERS_STATE_KEY].get(scene)
                if prev and prev.get("fingerprint") == fp and gi.outputs_intact(out_root, prev.get("outputs", [])):
                    installed = prev
                    act = {**base, "action": "skip", "why": "unchanged"}
                elif args.dry_run:
                    info = gi.probe(m["mp4Path"])
                    report["actions"].append({**base, "action": "would-install", "durationSec": round(info["durationSec"], 4),
                                              "beats": len(m["rows"]),
                                              "transcode": video_format_problems(info, m["mp4Path"].stat().st_size)})
                    continue
                else:
                    if scratch is None:
                        scratch = gi.make_scratch(work_dir)
                    installed = install_master(m, out_root, scratch)
                    installed["fingerprint"] = fp
                    state[MASTERS_STATE_KEY][scene] = installed
                    report["changed"] = report["assetsChanged"] = True
                    act = {**base, "action": "installed", "durationSec": installed["durationSec"], "beats": len(m["rows"]),
                           "transcode": installed["transcoded"], "kbps": installed["kbps"]}
                row, warns = apply_master_to_registry(new_reg, m, installed)
                act["warnings"] = warns
                if new_reg["cutscenes"].get(scene) != row:
                    changes.append({"section": "cutscenes", "id": scene,
                                    "action": "updated" if scene in reg["cutscenes"] else "added"})
                    new_reg["cutscenes"][scene] = row
                report["actions"].append(act)
            except gi.MediaError as exc:
                report["errors"].append(str(exc))
        if not args.dry_run:
            if changes:
                gi.write_registry(out_root, new_reg)
                report["registry"] = {"path": gi.REGISTRY_REL, "created": not existed, "changes": changes}
                note = gi.sync_derived_catalogs(out_root)
                if note:
                    report["notes"].append(note)
                for c in changes:
                    note = gi.registration_note(gi.KIND_SHOT, c["id"], new_reg)
                    if note:
                        report["wiring"].append(note)
            if (report["assetsChanged"] or changes or args.rebuild_manifest) and (out_root / "assets").is_dir():
                report["manifest"] = gi.write_manifest(out_root)
            if report["changed"]:
                gi.save_state(work_dir, state)
    finally:
        if scratch is not None:
            shutil.rmtree(scratch, ignore_errors=True)
    return report
