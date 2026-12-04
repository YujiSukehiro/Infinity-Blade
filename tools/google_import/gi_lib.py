#!/usr/bin/env python3
"""
Shared library for `tools/google_import/` (file-based Google Flow / AI Studio media import).

Python standard library + the `ffmpeg` / `ffprobe` binaries only. No network, no API keys.

Game contracts encoded here (measured from `public/assets` and the JS that loads it):

  cutscene video   assets/video/cutscenes/<SCENE>.mp4   H.264 High@3.1 yuv420p 1280x720, 24..30 fps, 1 s GOP,
                                                        +faststart, AAC-LC 44.1 kHz stereo 144k muxed in
  cutscene master  assets/audio/cutscenes/<SCENE>.m4a   AAC-LC 44.1 kHz stereo 192k, same duration as the video
                                                        (the <video> is muted; this buffer is the audible track)
  voice line       assets/audio/vo/<id>.m4a             AAC-LC 44.1 kHz stereo 192k, active speech ~-15 dBFS RMS
  sfx              assets/audio/sfx/<id>.m4a            AAC-LC 44.1 kHz stereo 192k, sample peak <= 0.78
  music            assets/audio/music/<id>.m4a          AAC-LC 44.1 kHz stereo 192k, ~-15 dBFS RMS, loopable
  offline cache    assets/asset_manifest.json           every file under assets/ with sha256[:16]; drives the
                                                        IndexedDB pack install and the service worker freshness check
  media registry   assets/data/media_registry.json      the list of cutscenes / voice lines / music / sfx the game
                                                        loads at boot; ingest adds and updates its entries
"""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

REPO_ROOT = Path(__file__).resolve().parents[2]
TOOL_DIR = Path(__file__).resolve().parent
DEFAULT_SHOTLIST = TOOL_DIR / "shotlist.json"
SAMPLE_SHOTLIST = TOOL_DIR / "shotlist.sample.json"
DEFAULT_INBOX = REPO_ROOT / "build" / "google_inbox"
DEFAULT_OUT_ROOT = REPO_ROOT / "public"
DEFAULT_WORK_DIR = REPO_ROOT / "build" / "google_import"

RECIPE_VERSION = 1  # bump to force a re-encode of everything already ingested

KIND_SHOT = "cutscene_shot"
KIND_VO = "vo"
KIND_SFX = "sfx"
KIND_MUSIC = "music"
AUDIO_KINDS = (KIND_VO, KIND_SFX, KIND_MUSIC)
KINDS = (KIND_SHOT,) + AUDIO_KINDS

VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".webm", ".mkv"}
AUDIO_EXTS = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".aif", ".aiff"}
PARTIAL_EXTS = {".crdownload", ".part", ".download", ".tmp"}

DEST_DIR_BY_KIND = {
    KIND_SHOT: "assets/video/cutscenes",
    KIND_VO: "assets/audio/vo",
    KIND_SFX: "assets/audio/sfx",
    KIND_MUSIC: "assets/audio/music",
}
DEST_EXT_BY_KIND = {KIND_SHOT: ".mp4", KIND_VO: ".m4a", KIND_SFX: ".m4a", KIND_MUSIC: ".m4a"}
CUTSCENE_MASTER_DIR = "assets/audio/cutscenes"

VIDEO_SPEC = {
    "width": 1280,
    "height": 720,
    "allowedFps": (24, 25, 30),
    "fallbackFps": 30,
    "crf": 20,
    "maxrateKbps": 3700,
    "muxAudioKbps": 144,
    "hevcCrf": 25,
}
AUDIO_SR = 44100
AUDIO_KBPS = 192


def lin_to_db(x: float) -> float:
    return 20.0 * math.log10(max(x, 1e-12))


# Loudness is plain dBFS RMS / sample peak, matching tools/qa/audit_audio_and_cutscenes.py and the v48/v49
# masterers (not LUFS). `auditRms` is the window the existing auditor accepts for that category.
# Silence is trimmed where the signal stays `trimBelowPeakDb` under the clip's own peak, so a quiet download is not
# eaten by an absolute threshold.
AUDIO_SPEC: Dict[str, Dict[str, Any]] = {
    KIND_VO: {
        "targetRmsDb": -15.0, "rmsMode": "active", "peakCeiling": 0.85, "auditRms": (-24.0, -9.5),
        "trimBelowPeakDb": 42.0, "keepSilenceSec": 0.03, "fadeInSec": 0.012, "fadeOutSec": 0.025, "minDurSec": 1.10,
    },
    KIND_SFX: {
        "targetRmsDb": None, "rmsMode": "overall", "peakCeiling": 0.78, "auditRms": (-35.0, 0.0),
        "trimBelowPeakDb": 48.0, "keepSilenceSec": 0.004, "fadeInSec": 0.002, "fadeOutSec": 0.010, "minDurSec": 0.04,
    },
    KIND_MUSIC: {
        "targetRmsDb": -15.0, "rmsMode": "overall", "peakCeiling": 0.85, "auditRms": (-18.5, -11.5),
        "trimBelowPeakDb": 50.0, "keepSilenceSec": 0.02, "fadeInSec": 0.02, "fadeOutSec": 0.04, "minDurSec": 15.0,
    },
    "cutscene_master": {
        "targetRmsDb": -16.0, "rmsMode": "overall", "peakCeiling": 0.83, "auditRms": (-38.0, 0.0),
        "fadeInSec": 0.015, "fadeOutSec": 0.03,
    },
}

ID_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$")


class ShotlistError(ValueError):
    pass


class MediaError(RuntimeError):
    pass


# ---------------------------------------------------------------------------------------------------------
# Shot list
# ---------------------------------------------------------------------------------------------------------

def default_dest(kind: str, entry_id: str, scene: Optional[str] = None) -> str:
    stem = scene if (kind == KIND_SHOT and scene) else entry_id
    return f"{DEST_DIR_BY_KIND[kind]}/{stem}{DEST_EXT_BY_KIND[kind]}"


def _safe_rel_dest(dest: str) -> bool:
    if not isinstance(dest, str) or not dest or dest.startswith("/") or "\\" in dest:
        return False
    parts = dest.split("/")
    return parts[0] == "assets" and all(p not in ("", ".", "..") for p in parts) and dest != "assets/asset_manifest.json"


def normalize_shotlist(raw: Any) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Validate and fill defaults. Returns (entries, warnings); raises ShotlistError listing every hard error."""
    errors: List[str] = []
    warnings: List[str] = []
    if not isinstance(raw, dict) or not isinstance(raw.get("entries"), list):
        raise ShotlistError('shot list must be a JSON object with an "entries" array')
    entries: List[Dict[str, Any]] = []
    seen: Dict[str, int] = {}
    for idx, src in enumerate(raw["entries"]):
        where = f"entries[{idx}]"
        if not isinstance(src, dict):
            errors.append(f"{where}: must be an object")
            continue
        e = dict(src)
        eid = e.get("id")
        if not isinstance(eid, str) or not ID_RE.match(eid):
            errors.append(f"{where}: id must match {ID_RE.pattern}")
            continue
        where = f"{where} ({eid})"
        if eid.lower() in seen:
            errors.append(f"{where}: duplicate id (ids are matched case-insensitively)")
            continue
        seen[eid.lower()] = idx
        kind = e.get("kind")
        if kind not in KINDS:
            errors.append(f"{where}: kind must be one of {', '.join(KINDS)}")
            continue
        if not isinstance(e.get("prompt"), str) or not e["prompt"].strip():
            errors.append(f"{where}: prompt (the text to paste into the Google tool) is required")
        dur = e.get("durationSec")
        if not isinstance(dur, (int, float)) or isinstance(dur, bool) or not (0 < float(dur) <= 600):
            errors.append(f"{where}: durationSec must be a number in (0, 600]")
            continue
        e["durationSec"] = float(dur)
        start = e.get("startSec", 0)
        if not isinstance(start, (int, float)) or isinstance(start, bool) or start < 0:
            errors.append(f"{where}: startSec must be a number >= 0")
            continue
        e["startSec"] = float(start)
        if kind == KIND_SHOT:
            scene = e.get("scene")
            dest = e.get("dest")
            if scene is None and isinstance(dest, str):
                scene = Path(dest).stem
            if scene is None:
                scene = eid
            if not isinstance(scene, str) or not ID_RE.match(scene):
                errors.append(f"{where}: scene must match {ID_RE.pattern}")
                continue
            e["scene"] = scene
            e["order"] = e.get("order", 0)
            if not isinstance(e["order"], (int, float)) or isinstance(e["order"], bool):
                errors.append(f"{where}: order must be a number")
                continue
            if e.get("audio", "native") not in ("native", "mute"):
                errors.append(f'{where}: audio must be "native" or "mute"')
            e["audio"] = e.get("audio", "native")
        dest = e.get("dest") or default_dest(kind, eid, e.get("scene"))
        if not _safe_rel_dest(dest):
            errors.append(f"{where}: dest must be a relative path under assets/ (got {dest!r})")
            continue
        if Path(dest).suffix.lower() != DEST_EXT_BY_KIND[kind]:
            errors.append(f"{where}: dest for kind {kind} must end in {DEST_EXT_BY_KIND[kind]}")
            continue
        e["dest"] = dest
        conv_dir = DEST_DIR_BY_KIND[kind]
        if str(Path(dest).parent.as_posix()) != conv_dir:
            warnings.append(f"{eid}: dest {dest} is outside {conv_dir}/, where the game looks for {kind} files by id")
        if kind == KIND_SHOT and Path(dest).stem != e["scene"]:
            errors.append(f"{where}: scene {e['scene']!r} must equal the dest file stem {Path(dest).stem!r}")
        if kind == KIND_MUSIC:
            lx = e.get("loopCrossfadeSec", 0)
            if not isinstance(lx, (int, float)) or isinstance(lx, bool) or lx < 0:
                errors.append(f"{where}: loopCrossfadeSec must be a number >= 0")
                continue
            e["loopCrossfadeSec"] = float(lx)
        if e.get("fit") not in (None, "trim") or (e.get("fit") and kind == KIND_SHOT):
            errors.append(f'{where}: fit may only be "trim", and only on vo/sfx/music entries')
        if e.get("fps") is not None and e["fps"] not in VIDEO_SPEC["allowedFps"]:
            errors.append(f"{where}: fps must be one of {VIDEO_SPEC['allowedFps']}")
        # Registry metadata (all optional): what the game should know about the file beyond its bytes.
        for key in _META_STR_KEYS.get(kind, ()):
            if e.get(key) is not None and not isinstance(e[key], str):
                errors.append(f"{where}: {key} must be a string")
        if kind == KIND_SHOT and e.get("subtitle") is not None:
            sub = e["subtitle"]
            ok = isinstance(sub, str) or (isinstance(sub, dict) and isinstance(sub.get("e", ""), str)
                                          and isinstance(sub.get("s", ""), str) and set(sub) <= {"s", "e"})
            if not ok:
                errors.append(f'{where}: subtitle must be a string or {{"s": speaker, "e": text}}')
        if kind == KIND_SHOT and e.get("voiceLines") is not None:
            if not isinstance(e["voiceLines"], list) or not all(isinstance(v, str) for v in e["voiceLines"]):
                errors.append(f"{where}: voiceLines must be a list of voice line ids")
        if kind == KIND_SFX and e.get("mixer") is not None:
            mx = e["mixer"]
            if not isinstance(mx, dict) or not set(mx) <= set(DEFAULT_SFX_ROW):
                errors.append(f"{where}: mixer may only set {', '.join(DEFAULT_SFX_ROW)}")
        if kind == KIND_MUSIC:
            for key in ("bpm", "baseHz"):
                if e.get(key) is not None and (not isinstance(e[key], (int, float)) or isinstance(e[key], bool) or e[key] <= 0):
                    errors.append(f"{where}: {key} must be a number > 0")
            if e.get("loop") is not None and not isinstance(e["loop"], bool):
                errors.append(f"{where}: loop must be true or false")
        entries.append(e)

    # dest collisions: only shots of one scene may share a dest
    by_dest: Dict[str, List[Dict[str, Any]]] = {}
    for e in entries:
        by_dest.setdefault(e["dest"], []).append(e)
    for dest, group in by_dest.items():
        if len(group) > 1:
            if any(g["kind"] != KIND_SHOT for g in group):
                errors.append(f"dest {dest} is used by more than one entry: {', '.join(g['id'] for g in group)}")
            else:
                orders = [g["order"] for g in group]
                if len(set(orders)) != len(orders):
                    errors.append(f"scene {group[0]['scene']}: shots need distinct order values ({orders})")
    scene_dests: Dict[str, str] = {}
    for e in entries:
        if e["kind"] == KIND_SHOT:
            if scene_dests.setdefault(e["scene"], e["dest"]) != e["dest"]:
                errors.append(f"scene {e['scene']}: shots disagree on dest")
    if errors:
        raise ShotlistError("invalid shot list:\n  - " + "\n  - ".join(errors))
    return entries, warnings


_META_STR_KEYS = {
    KIND_VO: ("speaker", "speakerName", "text", "subtitle", "direction", "scene"),
    KIND_MUSIC: ("trackTitle", "scene"),
    KIND_SFX: ("scene",),
    KIND_SHOT: (),
}
SCENE_META_STR_KEYS = ("title", "chapterTitle", "chapterSubtitle", "nodeId", "titleCard", "musicTrack", "bible", "summary")
TRIGGER_TYPES = ("ENGINE", "PRE_FIGHT", "MANUAL")
TRANSITION_KEYS = ("headFadeSec", "tailFadeSec", "leadInSec", "nextTrackId", "nextFadeSec", "nextNodeId", "nextZone", "nextInCombat")


def normalize_scene_meta(raw: Any) -> Dict[str, Dict[str, Any]]:
    """The optional top-level "scenes" object of a shot list: scene id -> what the game should know about the
    scene (chapter plate, node, trigger, audio hand-off). Raises ShotlistError listing every problem."""
    if not isinstance(raw, dict) or raw.get("scenes") is None:
        return {}
    scenes = raw["scenes"]
    if not isinstance(scenes, dict):
        raise ShotlistError('"scenes" must be an object keyed by scene id')
    errors: List[str] = []
    out: Dict[str, Dict[str, Any]] = {}
    for sid, meta in scenes.items():
        where = f"scenes.{sid}"
        if not isinstance(sid, str) or not ID_RE.match(sid) or not isinstance(meta, dict):
            errors.append(f"{where}: key must match {ID_RE.pattern} and the value must be an object")
            continue
        for key in SCENE_META_STR_KEYS:
            if meta.get(key) is not None and not isinstance(meta[key], str):
                errors.append(f"{where}: {key} must be a string")
        trig = meta.get("trigger")
        if trig is not None:
            if not isinstance(trig, dict) or trig.get("type") not in TRIGGER_TYPES:
                errors.append(f"{where}: trigger.type must be one of {', '.join(TRIGGER_TYPES)}")
            elif trig["type"] == "PRE_FIGHT" and not isinstance(trig.get("nodeId"), str):
                errors.append(f"{where}: trigger PRE_FIGHT needs nodeId")
        trans = meta.get("audioTransition")
        if trans is not None and (not isinstance(trans, dict) or not set(trans) <= set(TRANSITION_KEYS)):
            errors.append(f"{where}: audioTransition may only set {', '.join(TRANSITION_KEYS)}")
        film = meta.get("film")
        if film is not None and film not in ("shots", "master"):
            errors.append(f'{where}: film must be "shots" (built from the shots below) or "master" (installed with --masters only)')
        cbi = meta.get("cantBeatIndex")
        if cbi is not None and (not isinstance(cbi, int) or isinstance(cbi, bool) or cbi < 0):
            errors.append(f"{where}: cantBeatIndex must be a beat index >= 0")
        for key in ("beats", "subtitles"):
            rows = meta.get(key)
            if rows is None:
                continue
            if not isinstance(rows, list) or not rows:
                errors.append(f"{where}: {key} must be a non-empty list")
                continue
            for i, row in enumerate(rows):
                if not isinstance(row, dict) or not _is_shot_pos(row.get("at")):
                    errors.append(f"{where}.{key}[{i}]: needs \"at\": [shot order (1-based), seconds into that shot >= 0]")
                elif key == "subtitles" and (not isinstance(row.get("e", ""), str) or not isinstance(row.get("s", ""), str)
                                             or not isinstance(row.get("c", ""), str)):
                    errors.append(f"{where}.{key}[{i}]: s, e and c must be strings")
        if isinstance(meta.get("beats"), list) and meta["beats"] and _is_shot_pos(meta["beats"][0].get("at")) \
                and tuple(meta["beats"][0]["at"]) != (1, 0):
            errors.append(f"{where}.beats[0] must start the scene: \"at\": [1, 0]")
        out[sid] = dict(meta)
    if errors:
        raise ShotlistError("invalid shot list:\n  - " + "\n  - ".join(errors))
    return out


def _is_shot_pos(at: Any) -> bool:
    return (isinstance(at, list) and len(at) == 2 and isinstance(at[0], int) and not isinstance(at[0], bool) and at[0] >= 1
            and isinstance(at[1], (int, float)) and not isinstance(at[1], bool) and at[1] >= 0)


def load_scene_meta(path: Path) -> Dict[str, Dict[str, Any]]:
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return normalize_scene_meta(raw)


def load_shotlist(path: Path) -> Tuple[List[Dict[str, Any]], List[str]]:
    if not path.is_file():
        hint = f" Copy {SAMPLE_SHOTLIST.name} to {path.name} and edit it." if path == DEFAULT_SHOTLIST else ""
        raise ShotlistError(f"shot list not found: {path}.{hint}")
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise ShotlistError(f"{path}: not valid JSON ({exc})")
    normalize_scene_meta(raw)  # validated here so a bad "scenes" block is reported with the entries
    return normalize_shotlist(raw)


def scenes_of(entries: Sequence[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    """scene id -> its shots in play order."""
    out: Dict[str, List[Dict[str, Any]]] = {}
    for e in entries:
        if e["kind"] == KIND_SHOT:
            out.setdefault(e["scene"], []).append(e)
    for shots in out.values():
        shots.sort(key=lambda s: (s["order"], s["id"]))
    return out


def master_dest_for(video_dest: str) -> str:
    return f"{CUTSCENE_MASTER_DIR}/{Path(video_dest).stem}.m4a"


# ---------------------------------------------------------------------------------------------------------
# Inbox scanning and matching
# ---------------------------------------------------------------------------------------------------------

def norm_token_string(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def media_class(path: Path) -> Optional[str]:
    ext = path.suffix.lower()
    if ext in VIDEO_EXTS:
        return "video"
    if ext in AUDIO_EXTS:
        return "audio"
    return None


def scan_inbox(inbox: Path) -> Tuple[List[Path], List[Path]]:
    """Returns (media files, skipped files). Top level only; `_`/`.`-prefixed names are ignored entirely."""
    media: List[Path] = []
    skipped: List[Path] = []
    if not inbox.is_dir():
        return media, skipped
    for p in sorted(inbox.iterdir()):
        if not p.is_file() or p.name.startswith((".", "_")):
            continue
        if p.suffix.lower() in PARTIAL_EXTS or media_class(p) is None:
            skipped.append(p)
        else:
            media.append(p)
    return media, skipped


def match_id_in_name(filename: str, ids: Iterable[str]) -> Optional[str]:
    """The entry id that appears in the file name as a whole token run; the longest id wins.

    `cs_intro_01.mp4`, `CS-Intro-01 (1).mp4`, `take2_cs_intro_01_final.mov` all match `cs_intro_01`;
    `cs_intro_010.mp4` does not.
    """
    stem = norm_token_string(Path(filename).stem)
    hay = f"_{stem}_"
    best: Optional[str] = None
    best_len = -1
    for eid in ids:
        needle = norm_token_string(eid)
        if needle and f"_{needle}_" in hay and len(needle) > best_len:
            best, best_len = eid, len(needle)
    return best


_STOPWORDS = {
    "the", "and", "for", "with", "from", "into", "that", "this", "your", "his", "her", "its", "are", "was", "has",
    "have", "not", "but", "you", "all", "one", "two", "out", "over", "under", "then", "than", "them", "they",
    "video", "audio", "sound", "clip", "shot", "scene", "final", "take", "download", "untitled", "replace",
}


def _tokens(text: str) -> List[str]:
    out = []
    for t in re.findall(r"[a-z0-9]+", text.lower()):
        if len(t) < 3 or t in _STOPWORDS or t.isdigit() or re.fullmatch(r"[0-9a-f]{8}", t):
            continue
        # crude stemming so "knights"/"knight", "walking"/"walks" overlap
        for suf in ("ing", "es", "ed", "s"):
            if len(t) - len(suf) >= 4 and t.endswith(suf):
                t = t[: -len(suf)]
                break
        out.append(t)
    return out


def fuzzy_candidates(filename: str, entries: Sequence[Dict[str, Any]], file_class: Optional[str]) -> List[Tuple[float, int, str]]:
    """Rank entries by how much of the file name (Flow names downloads after the prompt) their text covers."""
    ftoks = set(_tokens(Path(filename).stem))
    if not ftoks:
        return []
    ranked: List[Tuple[float, int, str]] = []
    for e in entries:
        if file_class == "audio" and e["kind"] == KIND_SHOT:
            continue
        etoks = set(_tokens(" ".join(str(e.get(k, "")) for k in ("title", "prompt", "matchHints"))))
        overlap = len(ftoks & etoks)
        if overlap:
            ranked.append((overlap / len(ftoks), overlap, e["id"]))
    ranked.sort(key=lambda r: (-r[0], -r[1], r[2]))
    return ranked


def fuzzy_pick(filename: str, entries: Sequence[Dict[str, Any]], file_class: Optional[str]) -> Optional[str]:
    """A fuzzy match only when it is strong (>= 60% of name tokens, >= 2 tokens) and clearly ahead of the runner-up."""
    ranked = fuzzy_candidates(filename, entries, file_class)
    if not ranked:
        return None
    score, overlap, eid = ranked[0]
    if score < 0.6 or overlap < 2:
        return None
    if len(ranked) > 1 and ranked[1][0] > score - 0.2:
        return None
    return eid


def match_inbox(
    files: Sequence[Path],
    entries: Sequence[Dict[str, Any]],
    assignments: Optional[Dict[str, str]] = None,
    fuzzy: bool = False,
    fuzzy_pool: Optional[Sequence[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Assign inbox files to entries.

    Order of precedence per file: explicit assignment (`--assign name=id`), id in the file name, then (only when
    `fuzzy`) prompt-text similarity against `fuzzy_pool` (normally the still-missing entries). When several files
    claim one entry the newest (mtime, then name) wins and the rest are reported as shadowed.
    """
    assignments = assignments or {}
    by_id = {e["id"]: e for e in entries}
    pool = list(fuzzy_pool) if fuzzy_pool is not None else list(entries)
    claims: Dict[str, List[Tuple[Path, str]]] = {}
    unmatched: List[Dict[str, Any]] = []
    problems: List[str] = []
    for f in files:
        cls = media_class(f)
        how = None
        eid = assignments.get(f.name)
        if eid is not None:
            if eid not in by_id:
                problems.append(f"--assign {f.name}={eid}: no such entry id")
                eid = None
            else:
                how = "assigned"
        if eid is None:
            eid = match_id_in_name(f.name, by_id.keys())
            how = "id" if eid else None
        suggestion = None
        if eid is None:
            suggestion = fuzzy_pick(f.name, pool, cls)
            if suggestion and fuzzy:
                eid, how = suggestion, "fuzzy"
        if eid is None:
            unmatched.append({"file": f, "suggestion": suggestion})
            continue
        if cls == "audio" and by_id[eid]["kind"] == KIND_SHOT:
            problems.append(f"{f.name}: matched {eid} but that entry needs a video file")
            continue
        claims.setdefault(eid, []).append((f, how or "id"))
    for name in assignments:
        if not any(f.name == name for f in files):
            problems.append(f"--assign {name}=...: no such file in the inbox")

    chosen: Dict[str, Dict[str, Any]] = {}
    shadowed: List[Dict[str, Any]] = []
    for eid, lst in claims.items():
        # explicit assignment beats a name match beats fuzzy; then newest wins
        rank = {"assigned": 2, "id": 1, "fuzzy": 0}
        lst.sort(key=lambda fh: (rank[fh[1]], _mtime(fh[0]), fh[0].name), reverse=True)
        chosen[eid] = {"file": lst[0][0], "how": lst[0][1]}
        for f, _how in lst[1:]:
            shadowed.append({"file": f, "id": eid, "by": lst[0][0]})
    return {"chosen": chosen, "unmatched": unmatched, "shadowed": shadowed, "problems": problems}


def _mtime(p: Path) -> float:
    try:
        return p.stat().st_mtime
    except OSError:
        return 0.0


# ---------------------------------------------------------------------------------------------------------
# State (what has been ingested, from which source bytes, with which recipe)
# ---------------------------------------------------------------------------------------------------------

def work_dir_for(out_root: Path, explicit: Optional[Path] = None) -> Path:
    if explicit is not None:
        return explicit
    if out_root.resolve() == DEFAULT_OUT_ROOT.resolve():
        return DEFAULT_WORK_DIR
    return out_root / "_google_import"


def load_state(work_dir: Path) -> Dict[str, Any]:
    p = work_dir / "state.json"
    if p.is_file():
        try:
            st = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(st, dict):
                st.setdefault("entries", {})
                st.setdefault("scenes", {})
                return st
        except json.JSONDecodeError:
            pass
    return {"version": 1, "entries": {}, "scenes": {}}


def save_state(work_dir: Path, state: Dict[str, Any]) -> None:
    work_dir.mkdir(parents=True, exist_ok=True)
    tmp = work_dir / "state.json.tmp"
    tmp.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, work_dir / "state.json")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


_RECIPE_KEYS = ("kind", "dest", "durationSec", "startSec", "fps", "audio", "loopCrossfadeSec", "trimSilence",
                "allowShort", "order", "scene", "fit")


def recipe_fingerprint(entry: Dict[str, Any], extra: Any = None) -> str:
    payload = {k: entry.get(k) for k in _RECIPE_KEYS}
    blob = json.dumps([RECIPE_VERSION, payload, extra], sort_keys=True)
    return hashlib.sha1(blob.encode("utf-8")).hexdigest()[:16]


def outputs_intact(out_root: Path, outputs: Sequence[Dict[str, Any]], verify_hash: bool = False) -> bool:
    if not outputs:
        return False
    for o in outputs:
        p = out_root / o["path"]
        if not p.is_file() or p.stat().st_size != o.get("bytes"):
            return False
        if verify_hash and sha256_file(p) != o.get("sha256"):
            return False
    return True


def entry_status(entry: Dict[str, Any], state: Dict[str, Any], out_root: Path, scene_shots: Dict[str, List[Dict[str, Any]]]) -> str:
    """One of: done | staged (shot source held, scene not built yet) | missing."""
    if entry["kind"] == KIND_SHOT:
        st = state["entries"].get(entry["id"])
        if not st or st.get("recipe") != recipe_fingerprint(entry):
            return "missing"
        sc = state["scenes"].get(entry["scene"])
        if sc and outputs_intact(out_root, sc.get("outputs", [])) and sc.get("fingerprint") == scene_fingerprint(
            scene_shots[entry["scene"]], state
        ):
            return "done"
        return "staged"
    st = state["entries"].get(entry["id"])
    if st and st.get("recipe") == recipe_fingerprint(entry) and outputs_intact(out_root, st.get("outputs", [])):
        return "done"
    return "missing"


def scene_fingerprint(shots: Sequence[Dict[str, Any]], state: Dict[str, Any], codec: Optional[str] = None) -> Optional[str]:
    """Hash of every shot's source bytes + recipe + the encoder settings, or None while a shot is still missing."""
    parts = []
    for s in shots:
        st = state["entries"].get(s["id"])
        if not st or st.get("recipe") != recipe_fingerprint(s):
            return None
        parts.append([s["id"], st["sourceSha256"], st["recipe"]])
    if codec is None:
        sc = state["scenes"].get(shots[0]["scene"]) or {}
        codec = sc.get("codec", "h264")
    return hashlib.sha1(json.dumps([RECIPE_VERSION, codec, VIDEO_SPEC, parts], sort_keys=True).encode("utf-8")).hexdigest()[:16]


# ---------------------------------------------------------------------------------------------------------
# asset_manifest.json (same algorithm as tools/build_asset_manifest.py, parameterised on the output root)
# ---------------------------------------------------------------------------------------------------------

_bam = None


def _build_asset_manifest_module():
    global _bam
    if _bam is None:
        spec = importlib.util.spec_from_file_location("eb_build_asset_manifest", REPO_ROOT / "tools" / "build_asset_manifest.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)  # defines MIME_BY_EXT / classify_priority; main() is not run
        _bam = mod
    return _bam


def build_manifest(out_root: Path) -> Dict[str, Any]:
    """Same manifest as tools/build_asset_manifest.py (one implementation): precached `files` plus `onDemand` films."""
    return _build_asset_manifest_module().build_manifest(out_root)


def manifest_diff(old: Optional[Dict[str, Any]], new: Dict[str, Any]) -> Dict[str, List[str]]:
    o = {f["path"]: f["hash"] for f in (old or {}).get("files", []) + (old or {}).get("onDemand", [])}
    n = {f["path"]: f["hash"] for f in new.get("files", []) + new.get("onDemand", [])}
    return {
        "added": sorted(p for p in n if p not in o),
        "changed": sorted(p for p in n if p in o and o[p] != n[p]),
        "removed": sorted(p for p in o if p not in n),
    }


def write_manifest(out_root: Path) -> Dict[str, Any]:
    """Rebuild <out_root>/assets/asset_manifest.json. Returns {packVersion, totalFiles, added, changed, removed, wrote}."""
    path = out_root / "assets" / "asset_manifest.json"
    old = None
    if path.is_file():
        try:
            old = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            old = None
    new = build_manifest(out_root)
    diff = manifest_diff(old, new)
    text = json.dumps(new, separators=(",", ":"))
    wrote = False
    if old is None or path.read_text(encoding="utf-8") != text:
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(text, encoding="utf-8")
        os.replace(tmp, path)
        wrote = True
    return {"packVersion": new["packVersion"], "totalFiles": new["totalFiles"], "onDemandFiles": new.get("onDemandFiles", 0),
            "wrote": wrote, **diff}


# ---------------------------------------------------------------------------------------------------------
# Media registry (<out_root>/assets/data/media_registry.json): the list the game loads at boot. An id that is
# in it can be played; ingest keeps it in step with what has been ingested, so public/js is never edited.
# ---------------------------------------------------------------------------------------------------------

REGISTRY_REL = "assets/data/media_registry.json"
REGISTRY_SCHEMA_VERSION = 1
VO_DURATION_PAD_SEC = 0.30
VO_TAIL_MARGIN_SEC = 0.38  # MIN_VO_TAIL_MARGIN_SEC in cutscene_director.js: a dialogue beat lasts at least its line + this  # registry durationSec = file length + this (the audio auditor allows [-0.06, +0.75])
DEFAULT_SFX_ROW = {"pitchVar": 0.03, "priority": 0.8, "kind": "sfx", "bus": "combat", "sidechainDb": 0}
DEFAULT_MUSIC_BPM = 90
DEFAULT_MUSIC_BASE_HZ = 73.42
DEFAULT_TRANSITION = {"headFadeSec": 0.22, "tailFadeSec": 0.26, "leadInSec": 0.25, "nextTrackId": None,
                      "nextFadeSec": 0.3, "nextNodeId": None, "nextZone": None, "nextInCombat": False}
REGISTRY_SECTION_BY_KIND = {KIND_SHOT: "cutscenes", KIND_VO: "voiceLines", KIND_SFX: "sfx", KIND_MUSIC: "music"}


def registry_path(out_root: Path) -> Path:
    return out_root / REGISTRY_REL


def empty_registry() -> Dict[str, Any]:
    return {
        "schemaVersion": REGISTRY_SCHEMA_VERSION,
        "description": "Media registry: every cutscene, voice line, music track and sound effect the game can play.",
        "paths": {"video": DEST_DIR_BY_KIND[KIND_SHOT], "cutsceneMasterAudio": CUTSCENE_MASTER_DIR,
                  "vo": DEST_DIR_BY_KIND[KIND_VO], "sfx": DEST_DIR_BY_KIND[KIND_SFX], "music": DEST_DIR_BY_KIND[KIND_MUSIC]},
        "cutsceneOrder": [],
        "cutsceneAliases": {},
        "cutscenes": {},
        "foeTauntVoiceIds": [],
        "atmosphericEnglishScript": {},
        "voiceLines": {},
        "music": {},
        "sfx": {},
    }


def load_registry(out_root: Path) -> Tuple[Dict[str, Any], bool]:
    """(registry, existed). A missing file gives an empty registry; a broken one is an error, never overwritten."""
    p = registry_path(out_root)
    if not p.is_file():
        return empty_registry(), False
    try:
        reg = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise MediaError(f"{p}: not valid JSON ({exc}); fix or restore it before ingesting")
    if not isinstance(reg, dict) or reg.get("schemaVersion") != REGISTRY_SCHEMA_VERSION:
        raise MediaError(f"{p}: schemaVersion must be {REGISTRY_SCHEMA_VERSION}")
    for key, empty in (("cutscenes", {}), ("voiceLines", {}), ("music", {}), ("sfx", {}), ("cutsceneOrder", [])):
        reg.setdefault(key, empty)
    return reg, True


def write_registry(out_root: Path, reg: Dict[str, Any]) -> None:
    p = registry_path(out_root)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(reg, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, p)


def is_registered(kind: str, asset_id: str, out_root: Path = DEFAULT_OUT_ROOT) -> bool:
    """True when the registry lists this id, i.e. the game can play the file."""
    try:
        reg, _existed = load_registry(out_root)
    except MediaError:
        return False
    return asset_id in reg.get(REGISTRY_SECTION_BY_KIND[kind], {})


def _subtitle_row(sub: Any) -> Dict[str, str]:
    if isinstance(sub, str):
        return {"e": sub}
    if isinstance(sub, dict):
        row = {}
        if sub.get("s"):
            row["s"] = sub["s"]
        row["e"] = sub.get("e", "")
        if sub.get("c"):
            row["c"] = sub["c"]  # the words as spoken (Skerrant), shown above the English
        return row
    return {"e": ""}


# beats that become a line of the compiled scene (compileCutsceneForUI): the timeline rows map onto these 1:1
def _ui_playable_beats(spec: Dict[str, Any], voice_lines: Dict[str, Any]) -> List[Dict[str, Any]]:
    out = []
    for b in spec.get("beats") or []:
        k = b.get("kind")
        if (k == "dialogue" and b.get("voiceLineId") in voice_lines) or (k == "diegetic_3d_choice" and isinstance(b.get("choices"), list)) \
                or k in ("camera_crane", "camera_orbit", "fade_black") or (k in ("gesture", "action") and (b.get("durationSec") or 0) > 0):
            out.append(b)
    return out


def scene_timeline(meta: Dict[str, Any], shots: Sequence[Dict[str, Any]], durs: Sequence[float]) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """(beat rows, subtitle cues) of a built scene in video time. Beat rows: the story beats laid over the cuts,
    from scenes.<id>.beats (a beat may start inside a shot and run across cuts) or one per shot. Cues: timed
    subtitles from scenes.<id>.subtitles, else each shot's subtitle at its cut. A row's subtitle is the cue
    showing when the beat starts."""
    starts = [0.0]
    for d in durs[:-1]:
        starts.append(starts[-1] + d)
    total = round(sum(durs), 4)

    def abs_time(at: Sequence[Any], what: str) -> float:
        shot, off = int(at[0]), float(at[1])
        if shot > len(durs) or off >= durs[shot - 1] + 1e-6:
            raise MediaError(f"{what}: [{shot}, {off}] is outside the scene ({len(durs)} shots, shot lengths {list(durs)})")
        return round(starts[shot - 1] + off, 4)

    if meta.get("subtitles"):
        cues = [{"atSec": abs_time(c["at"], "subtitles"), **_subtitle_row(c)} for c in meta["subtitles"]]
    else:
        cues = [{"atSec": round(st, 4), **_subtitle_row(sh.get("subtitle"))} for st, sh in zip(starts, shots)]
    cues.sort(key=lambda c: c["atSec"])

    def cue_at(t: float) -> Dict[str, str]:
        cur = {"e": ""}
        for c in cues:
            if c["atSec"] <= t + 1e-6:
                cur = {k: v for k, v in c.items() if k != "atSec"}
        return cur

    if meta.get("beats"):
        bstarts = [abs_time(b["at"], "beats") for b in meta["beats"]]
        if any(b2 <= b1 for b1, b2 in zip(bstarts, bstarts[1:])):
            raise MediaError(f"beats must start in increasing order, got {bstarts}")
        bounds = bstarts + [total]
        rows = [{"durationSec": round(b2 - b1, 4), "startSec": b1, "subtitle": cue_at(b1)} for b1, b2 in zip(bounds, bounds[1:])]
    else:
        rows = [{"durationSec": round(d, 4), "startSec": round(st, 4), "subtitle": cue_at(st)} for st, d in zip(starts, durs)]
    return rows, cues


def _title_from_id(scene: str) -> str:
    words = re.sub(r"^(SCENE|CS)[_-]?", "", scene, flags=re.I).replace("_", " ").replace("-", " ").strip()
    return (words or scene).upper()


def plan_registry_updates(
    reg: Dict[str, Any],
    entries: Sequence[Dict[str, Any]],
    scene_meta: Dict[str, Dict[str, Any]],
    state: Dict[str, Any],
) -> Tuple[Dict[str, Any], List[Dict[str, str]]]:
    """Registry after applying everything `state` says has been ingested. Returns (new_registry, changes), where
    each change is {section, id, action: "added"|"updated"}. Pure: nothing is written."""
    new = copy.deepcopy(reg)
    changes: List[Dict[str, str]] = []

    def put(section: str, key: str, row: Dict[str, Any]) -> None:
        old = reg.get(section, {}).get(key)
        if old != row:
            changes.append({"section": section, "id": key, "action": "updated" if old is not None else "added"})
        new[section][key] = row

    for e in entries:
        st = state["entries"].get(e["id"])
        if e["kind"] == KIND_SHOT or not st or not st.get("outputs"):
            continue
        asset_id = Path(e["dest"]).stem
        if e["kind"] == KIND_VO:
            old = reg["voiceLines"].get(asset_id, {})
            row = dict(old)
            row.update({
                "id": asset_id,
                "speakerProfileId": e.get("speaker") or old.get("speakerProfileId") or "NARRATOR",
                "cantText": e["text"] if e.get("text") is not None else old.get("cantText", ""),
                "englishSubtitle": e["subtitle"] if e.get("subtitle") is not None else old.get("englishSubtitle", ""),
                "durationSec": round(float(st["durationSec"]) + VO_DURATION_PAD_SEC, 2),
                "file": e["dest"],
            })
            if e.get("speakerName"):
                row["speakerName"] = e["speakerName"]
            put("voiceLines", asset_id, row)
        elif e["kind"] == KIND_MUSIC:
            old = reg["music"].get(asset_id, {})
            row = dict(old)
            row.update({
                "id": asset_id,
                "title": e.get("trackTitle") or old.get("title") or asset_id,
                "bpm": e.get("bpm") or old.get("bpm") or DEFAULT_MUSIC_BPM,
                "loop": e["loop"] if e.get("loop") is not None else old.get("loop", float(e.get("loopCrossfadeSec") or 0) > 0),
                "url": e["dest"],
                "baseHz": e.get("baseHz") or old.get("baseHz") or DEFAULT_MUSIC_BASE_HZ,
            })
            put("music", asset_id, row)
        elif e["kind"] == KIND_SFX:
            row = {**DEFAULT_SFX_ROW, **reg["sfx"].get(asset_id, {}), **(e.get("mixer") or {})}
            put("sfx", asset_id, row)

    for scene, shots in scenes_of(entries).items():
        st = state["scenes"].get(scene)
        if not st or not st.get("outputs") or len(st.get("shotDurationsSec", [])) != len(shots):
            continue
        meta = scene_meta.get(scene, {})
        old = reg["cutscenes"].get(scene)
        if scene_film_is_master(scene, meta, old):
            continue  # finished masters own this scene's row (ingest.py --masters); raw shots never overwrite it
        cs = copy.deepcopy(old) if old else {"id": scene}
        video_dest = shots[0]["dest"]
        durs = [round(float(d), 4) for d in st["shotDurationsSec"]]
        cs["video"] = {"file": video_dest, "masterAudio": master_dest_for(video_dest), "nativeAudio": True,
                       "durationSec": round(float(st["durationSec"]), 4)}
        rows, cues = scene_timeline(meta, shots, durs)
        cs["cuts"] = durs
        cs["shots"] = [{"durationSec": r["durationSec"], "subtitle": r["subtitle"]} for r in rows]
        cs["subtitleCues"] = cues
        plate = dict(cs.get("plate") or {})
        plate["chapterTitle"] = meta.get("chapterTitle") or plate.get("chapterTitle") or _title_from_id(scene)
        plate["chapterSubtitle"] = meta.get("chapterSubtitle") if meta.get("chapterSubtitle") is not None else plate.get("chapterSubtitle", "")
        cs["plate"] = plate
        cbi = meta.get("cantBeatIndex", cs.get("cantBeatIndex"))
        cs["cantBeatIndex"] = cbi if isinstance(cbi, int) and 0 <= cbi < len(rows) else None
        cs["audioTransition"] = {**DEFAULT_TRANSITION, **(cs.get("audioTransition") or {}), **(meta.get("audioTransition") or {})}
        if meta.get("trigger"):
            cs["trigger"] = dict(meta["trigger"])
        cs.setdefault("trigger", {"type": "MANUAL"})
        spec = cs.get("spec")
        if not spec:
            # A scene the game has never seen: a video scene. One plain beat per shot keeps the 3D stage idle
            # behind the video; the player takes its timing and subtitles from `shots`.
            spec = {
                "id": scene,
                "nodeId": meta.get("nodeId") or (meta.get("trigger") or {}).get("nodeId") or "NODE_01",
                "titleCard": meta.get("titleCard"),
                "chapterTitle": plate["chapterTitle"],
                "chapterSubtitle": plate["chapterSubtitle"],
                "musicTrack": meta.get("musicTrack"),
                "usesPlayerEquippedGear": True,
                "skippable": True,
                "beats": [{"kind": "action", "anim": None, "durationSec": r["durationSec"]} for r in rows],
            }
        else:
            # The staged scene and the film share one beat structure: playable beat i spans timeline row i, so the
            # 3D timeline, the compiled lines and the video schedule agree. A dialogue beat must be long enough
            # for its voice line plus the tail margin, or the 3D timeline would outrun the film.
            playable = _ui_playable_beats(spec, reg.get("voiceLines", {}))
            if meta.get("beats") or len(playable) == len(rows):
                if len(playable) != len(rows):
                    raise MediaError(f"scene {scene}: the shot list lays {len(rows)} beats over the cuts but spec has "
                                     f"{len(playable)} playable beats; edit scenes.{scene}.beats or the spec")
                for b, r in zip(playable, rows):
                    if b.get("kind") == "diegetic_3d_choice":
                        continue
                    vl = reg.get("voiceLines", {}).get(b.get("voiceLineId") or "")
                    if vl and r["durationSec"] + 1e-6 < float(vl.get("durationSec") or 0) + VO_TAIL_MARGIN_SEC:
                        raise MediaError(f"scene {scene}: beat {b.get('voiceLineId')} gets {r['durationSec']} s of film, "
                                         f"shorter than its line ({vl.get('durationSec')} s) + {VO_TAIL_MARGIN_SEC} s")
                    b["durationSec"] = r["durationSec"]
            for key in ("nodeId", "titleCard", "musicTrack"):
                if meta.get(key) is not None:
                    spec[key] = meta[key]
            spec["chapterTitle"] = plate["chapterTitle"]
            spec["chapterSubtitle"] = plate["chapterSubtitle"]
        cs["spec"] = spec
        put("cutscenes", scene, cs)
    return new, changes


def scene_film_is_master(scene: str, meta: Optional[Dict[str, Any]], row: Optional[Dict[str, Any]]) -> bool:
    """True when the scene's film must come from a finished master (shot list `"film": "master"`, or a registry
    row a master was installed into), so raw-shot ingest neither builds nor registers it."""
    return (meta or {}).get("film") == "master" or bool((row or {}).get("master"))


def sync_derived_catalogs(out_root: Path, repo_root: Path = REPO_ROOT) -> Optional[str]:
    """Regenerate the files derived from the registry (assets/data/voice_lines.json) with the game's own modules.
    Returns None on success or when there is nothing to run, else a note for the report."""
    script = repo_root / "tools" / "media_registry" / "sync_catalogs.mjs"
    if not (out_root / "js" / "data" / "media_registry.js").is_file() or not script.is_file():
        return None  # a scratch out-root with no game code next to it: nothing derived to refresh
    node = shutil.which("node")
    if not node:
        return "node is not installed: run `node tools/media_registry/sync_catalogs.mjs` later to refresh assets/data/voice_lines.json"
    res = subprocess.run([node, str(script), "--public-root", str(out_root)], capture_output=True, text=True)
    if res.returncode != 0:
        tail = (res.stderr or res.stdout).strip().splitlines()[-6:]
        return "registry check reported problems: " + " | ".join(tail)
    return None


def registration_note(kind: str, asset_id: str, reg: Dict[str, Any]) -> Optional[str]:
    """What, if anything, is still needed before the game plays this id on its own."""
    if kind == KIND_SHOT:
        cs = reg["cutscenes"].get(asset_id)
        if cs and (cs.get("trigger") or {}).get("type") == "MANUAL":
            return (f"scene {asset_id} is registered with trigger MANUAL: it plays through game.playCutsceneById('{asset_id}'). "
                    f'To have the story play it, set scenes.{asset_id}.trigger in the shot list, e.g. '
                    '{"type": "PRE_FIGHT", "nodeId": "NODE_05"}')
        return None
    if kind == KIND_MUSIC:
        used = any((c.get("spec") or {}).get("musicTrack") == asset_id or (c.get("audioTransition") or {}).get("nextTrackId") == asset_id
                   for c in reg["cutscenes"].values())
        if not used:
            return (f"music {asset_id} is registered; it plays when something names it (a scene's musicTrack, an "
                    "audioTransition.nextTrackId, or a node's music track in assets/data/castle_nodes.json)")
    return None


# ---------------------------------------------------------------------------------------------------------
# ffmpeg / ffprobe
# ---------------------------------------------------------------------------------------------------------

def find_tool(name: str) -> Optional[str]:
    return shutil.which(name)


def require_ffmpeg() -> Tuple[str, str]:
    ff, fp = find_tool("ffmpeg"), find_tool("ffprobe")
    if not ff or not fp:
        raise MediaError(
            "ffmpeg/ffprobe not found on PATH. Install ffmpeg (e.g. `brew install ffmpeg`) and re-run; "
            "this tool does not install system packages."
        )
    return ff, fp


def _run(cmd: Sequence[str]) -> subprocess.CompletedProcess:
    proc = subprocess.run(list(cmd), capture_output=True, text=True, errors="replace")
    if proc.returncode != 0:
        tail = "\n".join(proc.stderr.strip().splitlines()[-12:])
        raise MediaError(f"{Path(cmd[0]).name} failed ({proc.returncode}):\n{tail}")
    return proc


def probe(path: Path) -> Dict[str, Any]:
    """{durationSec, video: {width,height,fps,codec,profile,pixFmt,durationSec}|None, audio: {...}|None, moovFirst}"""
    _ff, fp = require_ffmpeg()
    proc = _run([fp, "-v", "error", "-of", "json", "-show_format", "-show_streams", str(path)])
    data = json.loads(proc.stdout or "{}")
    info: Dict[str, Any] = {"durationSec": float(data.get("format", {}).get("duration") or 0.0), "video": None, "audio": None}
    for s in data.get("streams", []):
        if s.get("codec_type") == "video" and info["video"] is None and not s.get("disposition", {}).get("attached_pic"):
            num, _, den = str(s.get("r_frame_rate", "0/1")).partition("/")
            fps = float(num) / float(den or 1) if float(den or 1) else 0.0
            info["video"] = {
                "width": int(s.get("width") or 0), "height": int(s.get("height") or 0), "fps": fps,
                "codec": s.get("codec_name"), "profile": s.get("profile"), "level": s.get("level"),
                "pixFmt": s.get("pix_fmt"), "tag": s.get("codec_tag_string"),
                "durationSec": float(s.get("duration") or info["durationSec"] or 0.0),
                "frames": int(s["nb_frames"]) if str(s.get("nb_frames", "")).isdigit() else None,
            }
        elif s.get("codec_type") == "audio" and info["audio"] is None:
            info["audio"] = {
                "codec": s.get("codec_name"), "profile": s.get("profile"), "sampleRate": int(s.get("sample_rate") or 0),
                "channels": int(s.get("channels") or 0),
                "durationSec": float(s.get("duration") or info["durationSec"] or 0.0),
            }
    return info


def moov_before_mdat(path: Path) -> bool:
    """+faststart check by walking top-level ISO BMFF boxes (headers only)."""
    order = []
    size_total = path.stat().st_size
    with open(path, "rb") as fh:
        off = 0
        while off + 8 <= size_total:
            fh.seek(off)
            hdr = fh.read(16)
            sz = int.from_bytes(hdr[0:4], "big")
            typ = hdr[4:8].decode("latin1", "replace")
            order.append(typ)
            if sz == 1:
                sz = int.from_bytes(hdr[8:16], "big")
            elif sz == 0:
                break
            if sz < 8:
                break
            off += sz
    return "moov" in order and "mdat" in order and order.index("moov") < order.index("mdat")


def measure_levels(path: Path, active_gate_db: Optional[float] = None) -> Dict[str, float]:
    """Sample peak and RMS in dBFS of the audio in `path`. With `active_gate_db`, RMS covers only non-silent audio."""
    ff, _fp = require_ffmpeg()
    chain = []
    if active_gate_db is not None:
        chain.append(
            f"silenceremove=start_periods=1:start_threshold={active_gate_db}dB:stop_periods=-1:"
            f"stop_duration=0.05:stop_threshold={active_gate_db}dB"
        )
    chain.append("astats=measure_perchannel=none:measure_overall=Peak_level+RMS_level")
    proc = _run([ff, "-hide_banner", "-nostats", "-v", "info", "-i", str(path), "-vn", "-af", ",".join(chain), "-f", "null", "-"])
    peak = re.findall(r"Peak level dB:\s*(-?inf|-?[\d.]+)", proc.stderr)
    rms = re.findall(r"RMS level dB:\s*(-?inf|-?[\d.]+)", proc.stderr)

    def _f(vals: List[str]) -> float:
        if not vals or "inf" in vals[-1]:
            return float("-inf")
        return float(vals[-1])

    return {"peakDb": _f(peak), "rmsDb": _f(rms)}


def plan_gain(kind: str, peak_db: float, rms_db: float) -> Dict[str, Any]:
    """Linear gain (dB) that reaches the kind's RMS target without passing its peak ceiling; flags when a limiter
    is needed to land inside the auditor's RMS window."""
    spec = AUDIO_SPEC[kind]
    ceil_db = lin_to_db(spec["peakCeiling"])
    peak_gain = ceil_db - peak_db
    if spec["targetRmsDb"] is None:
        return {"gainDb": peak_gain, "limiter": False, "ceilingDb": ceil_db}
    want = spec["targetRmsDb"] - rms_db
    if want <= peak_gain:
        return {"gainDb": want, "limiter": False, "ceilingDb": ceil_db}
    # Peak-bound. Accept the quieter linear result while it is within 1.5 dB of target, otherwise limit.
    if want - peak_gain <= 1.5:
        return {"gainDb": peak_gain, "limiter": False, "ceilingDb": ceil_db}
    return {"gainDb": want, "limiter": True, "ceilingDb": ceil_db}


_BITEXACT = ["-map_metadata", "-1", "-fflags", "+bitexact"]


def prepare_audio_wav(src: Path, out_wav: Path, entry: Dict[str, Any], source_peak_db: float) -> None:
    """Decode to 44.1 kHz stereo float WAV: optional head offset, subsonic/DC high-pass, leading/trailing silence
    trimmed, optional hard cap at durationSec (`fit: "trim"`) and optional loop crossfade (music)."""
    ff, _fp = require_ffmpeg()
    spec = AUDIO_SPEC[entry["kind"]]
    trim_db = max(-80.0, source_peak_db - spec["trimBelowPeakDb"])
    chain = [f"aresample={AUDIO_SR}", "aformat=sample_fmts=flt:channel_layouts=stereo", "highpass=f=20"]
    if entry.get("startSec"):
        chain.append(f"atrim=start={entry['startSec']:.4f}")
        chain.append("asetpts=PTS-STARTPTS")
    if entry.get("trimSilence", True):
        sr = (
            f"silenceremove=start_periods=1:start_duration=0:start_threshold={trim_db:.2f}dB:"
            f"start_silence={spec['keepSilenceSec']}:detection=peak"
        )
        chain += [sr, "areverse", sr, "areverse"]
    if entry.get("fit") == "trim":
        chain.append(f"atrim=duration={entry['durationSec']:.4f}")
    lx = float(entry.get("loopCrossfadeSec") or 0)
    if lx > 0:
        # Seamless loop: the tail fades into the first `lx` seconds, and playback restarts right after them.
        graph = (
            f"[0:a]{','.join(chain)},asplit[x][y];"
            f"[x]atrim=start={lx:.4f},asetpts=PTS-STARTPTS[A];[y]atrim=end={lx:.4f},asetpts=PTS-STARTPTS[B];"
            f"[A][B]acrossfade=d={lx:.4f}:c1=qsin:c2=qsin[out]"
        )
        cmd = [ff, "-y", "-v", "error", "-i", str(src), "-filter_complex", graph, "-map", "[out]"]
    else:
        cmd = [ff, "-y", "-v", "error", "-i", str(src), "-vn", "-af", ",".join(chain)]
    _run(cmd + _BITEXACT + ["-c:a", "pcm_f32le", str(out_wav)])


def encode_aac_closed_loop(
    wav: Path,
    out_path: Path,
    gain_db: float,
    ceiling_db: float,
    limiter: bool,
    fade_in: float,
    fade_out: float,
    kbps: int = AUDIO_KBPS,
    video: Optional[Path] = None,
) -> Dict[str, float]:
    """Encode `wav` (+gain, optional limiter, edge fades) to AAC-LC and re-measure the decoded result; AAC overshoots
    the source peak, so back the gain off and retry until the decoded peak is under the ceiling. With `video`, the
    video stream is copied and the audio is muxed into an .mp4 instead of a bare .m4a."""
    ff, _fp = require_ffmpeg()
    dur = probe(wav)["durationSec"]
    backoff = 0.0  # dB taken off the gain (or, when limiting, off the limiter threshold) after each overshoot
    levels: Dict[str, float] = {}
    for attempt in range(8):
        if limiter:
            chain = [f"volume={gain_db:.3f}dB",
                     f"alimiter=limit={10 ** ((ceiling_db - backoff) / 20.0):.5f}:level=0:attack=5:release=60:latency=1"]
        else:
            chain = [f"volume={gain_db - backoff:.3f}dB"]
        if fade_in > 0 and dur > fade_in + fade_out:
            chain.append(f"afade=t=in:st=0:d={fade_in:.4f}")
        if fade_out > 0 and dur > fade_in + fade_out:
            chain.append(f"afade=t=out:st={max(0.0, dur - fade_out):.4f}:d={fade_out:.4f}")
        cmd = [ff, "-y", "-v", "error"]
        if video is not None:
            cmd += ["-i", str(video), "-i", str(wav), "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy"]
        else:
            cmd += ["-i", str(wav)]
        cmd += ["-af", ",".join(chain), "-c:a", "aac", "-profile:a", "aac_low", "-ar", str(AUDIO_SR), "-ac", "2",
                "-b:a", f"{kbps}k"] + _BITEXACT + ["-flags:a", "+bitexact", "-movflags", "+faststart",
                "-f", "mp4" if video is not None else "ipod", str(out_path)]
        _run(cmd)
        levels = measure_levels(out_path)
        over = levels["peakDb"] - ceiling_db
        if over <= 0.0:
            break
        backoff += over + 0.05
    else:
        raise MediaError(f"{out_path.name}: could not bring post-AAC peak under {ceiling_db:.2f} dBFS")
    levels["gainDb"] = round(gain_db if limiter else gain_db - backoff, 3)
    levels["backoffDb"] = round(backoff, 3)
    return levels


def pick_scene_fps(shots: Sequence[Dict[str, Any]], probes: Sequence[Dict[str, Any]]) -> int:
    for s in shots:
        if s.get("fps"):
            return int(s["fps"])
    src = probes[0]["video"]["fps"] if probes and probes[0].get("video") else 0
    for f in VIDEO_SPEC["allowedFps"]:
        if abs(src - f) < 0.6:
            return f
    return VIDEO_SPEC["fallbackFps"]


def shot_frame_plan(entry: Dict[str, Any], info: Dict[str, Any], fps: int, tolerance_sec: float = 0.25) -> Dict[str, Any]:
    """How many frames of this source the scene uses. Raises MediaError when the clip is too short."""
    if not info.get("video"):
        raise MediaError(f"{entry['id']}: source has no video stream")
    avail = max(0.0, info["video"]["durationSec"] - entry["startSec"])
    want = entry["durationSec"]
    if avail + tolerance_sec < want and not entry.get("allowShort"):
        raise MediaError(
            f"{entry['id']}: source has {avail:.2f}s after startSec, shot list wants {want:.2f}s "
            f'(regenerate, lower durationSec, or set "allowShort": true)'
        )
    use = min(want, avail)
    frames = int(math.floor(use * fps + 1e-6))
    if frames < 1:
        raise MediaError(f"{entry['id']}: nothing left after startSec")
    return {"startFrame": int(round(entry["startSec"] * fps)), "frames": frames, "durationSec": frames / float(fps)}


def has_encoder(name: str) -> bool:
    ff, _fp = require_ffmpeg()
    return re.search(r"\s" + re.escape(name) + r"\s", _run([ff, "-hide_banner", "-encoders"]).stdout) is not None


def build_scene_video_and_wav(
    shots: Sequence[Dict[str, Any]],
    sources: Sequence[Path],
    probes: Sequence[Dict[str, Any]],
    out_video: Path,
    out_wav: Path,
    codec: str = "h264",
) -> Dict[str, Any]:
    """One encode: every shot trimmed / fitted to 1280x720 / retimed, concatenated with a forced keyframe at each
    cut, to a video-only .mp4; the matching audio (25 ms edge fades per shot, silence for muted shots) to a WAV."""
    ff, _fp = require_ffmpeg()
    W, H = VIDEO_SPEC["width"], VIDEO_SPEC["height"]
    fps = pick_scene_fps(shots, probes)
    plans = [shot_frame_plan(s, p, fps) for s, p in zip(shots, probes)]
    cmd = [ff, "-y", "-v", "error"]
    graph = []
    labels = ""
    for i, (s, src, info, plan) in enumerate(zip(shots, sources, probes, plans)):
        cmd += ["-i", str(src)]
        T = plan["durationSec"]
        graph.append(
            f"[{i}:v:0]fps={fps},trim=start_frame={plan['startFrame']}:end_frame={plan['startFrame'] + plan['frames']},"
            f"setpts=PTS-STARTPTS,scale={W}:{H}:force_original_aspect_ratio=decrease:flags=lanczos,"
            f"pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,format=yuv420p[v{i}]"
        )
        if info.get("audio") and s.get("audio", "native") == "native":
            fo = min(0.025, T / 4)
            graph.append(
                f"[{i}:a:0]aresample={AUDIO_SR},aformat=sample_fmts=flt:channel_layouts=stereo,"
                f"atrim=start={s['startSec']:.4f},asetpts=PTS-STARTPTS,apad=whole_dur={T:.6f},atrim=duration={T:.6f},"
                f"afade=t=in:st=0:d={fo:.4f},afade=t=out:st={T - fo:.4f}:d={fo:.4f}[a{i}]"
            )
        else:
            graph.append(f"anullsrc=r={AUDIO_SR}:cl=stereo,aformat=sample_fmts=flt,atrim=duration={T:.6f}[a{i}]")
        labels += f"[v{i}][a{i}]"
    graph.append(f"{labels}concat=n={len(shots)}:v=1:a=1[vcat][acat]")
    graph.append("[acat]highpass=f=20[aout]")
    cuts, t = [], 0.0
    for plan in plans[:-1]:
        t += plan["durationSec"]
        cuts.append(f"{t:.6f}")
    cmd += ["-filter_complex", ";".join(graph), "-map", "[vcat]", "-an"]
    if codec == "hevc":
        cmd += ["-c:v", "libx265", "-preset", "medium", "-crf", str(VIDEO_SPEC["hevcCrf"]), "-tag:v", "hvc1",
                "-x265-params", f"keyint={fps}:min-keyint={fps}:scenecut=0:log-level=error"]
    else:
        cmd += ["-c:v", "libx264", "-preset", "medium", "-crf", str(VIDEO_SPEC["crf"]), "-profile:v", "high",
                "-level:v", "3.1", "-g", str(fps), "-keyint_min", str(fps), "-sc_threshold", "0"]
    cmd += ["-maxrate", f"{VIDEO_SPEC['maxrateKbps']}k", "-bufsize", f"{VIDEO_SPEC['maxrateKbps'] * 2}k",
            "-pix_fmt", "yuv420p", "-r", str(fps)]
    if cuts:
        cmd += ["-force_key_frames", ",".join(cuts)]
    cmd += _BITEXACT + ["-flags:v", "+bitexact", "-movflags", "+faststart", str(out_video)]
    cmd += ["-map", "[aout]"] + _BITEXACT + ["-c:a", "pcm_f32le", str(out_wav)]
    _run(cmd)
    non169 = [s["id"] for s, p in zip(shots, probes) if abs(p["video"]["width"] * H - p["video"]["height"] * W) > 2 * W]
    return {
        "fps": fps,
        "shotDurationsSec": [round(p["durationSec"], 4) for p in plans],
        "durationSec": round(sum(p["durationSec"] for p in plans), 4),
        "allSilent": not any(p.get("audio") and s.get("audio", "native") == "native" for s, p in zip(shots, probes)),
        "letterboxed": non169,
    }


def install_file(tmp: Path, final: Path) -> Dict[str, Any]:
    final.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.replace(tmp, final)
    except OSError:
        shutil.copyfile(tmp, final)
        tmp.unlink()
    return {"bytes": final.stat().st_size, "sha256": sha256_file(final)}


def make_scratch(work_dir: Path) -> Path:
    work_dir.mkdir(parents=True, exist_ok=True)
    return Path(tempfile.mkdtemp(prefix="tmp_", dir=str(work_dir)))
