#!/usr/bin/env python3
"""
Ingest media downloaded from Google Flow / AI Studio into the game's asset tree.

    python3 tools/google_import/ingest.py                 # scan build/google_inbox/ once, write into public/ and
                                                          # register what arrived in assets/data/media_registry.json
    python3 tools/google_import/ingest.py --dry-run       # show what would happen, write nothing
    python3 tools/google_import/ingest.py --watch         # keep polling the inbox
    python3 tools/google_import/ingest.py --out-root /tmp/scratch_public   # write somewhere other than public/
    python3 tools/google_import/ingest.py --masters       # install finished scene masters (<id>.mp4 + <id>.beats.json)
                                                          # from build/cutscene_masters/ without re-cutting them
    python3 tools/google_import/ingest.py --masters DIR --scene SCENE_01B_BOARDING   # one master from DIR

Files are matched to shot-list entries by the entry id appearing in the file name (`cs_intro_01.mp4`,
`cs_intro_01 (1).mp4`, `take3-cs_intro_01.mov`). See README.md for the fallbacks.
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gi_lib as gi  # noqa: E402
import masters as gm  # noqa: E402


ACTIVE_GATE_DB = -42.0  # same gate tools/qa/audit_audio_and_cutscenes.py uses for VO "active speech" RMS


def _fmt_db(v: Optional[float]) -> str:
    return "silent" if v is None or v == float("-inf") else f"{v:.1f}"


def ingest_audio_entry(entry: Dict[str, Any], src: Path, out_root: Path, scratch: Path) -> Dict[str, Any]:
    kind = entry["kind"]
    spec = gi.AUDIO_SPEC[kind]
    info = gi.probe(src)
    if not info["audio"]:
        raise gi.MediaError(f"{entry['id']}: {src.name} has no audio stream")
    src_peak = gi.measure_levels(src)["peakDb"]
    if src_peak == float("-inf"):
        raise gi.MediaError(f"{entry['id']}: {src.name} is digital silence")
    wav = scratch / f"{entry['id']}.wav"
    gi.prepare_audio_wav(src, wav, entry, src_peak)
    dur = gi.probe(wav)["durationSec"]
    if dur < 0.02:
        raise gi.MediaError(f"{entry['id']}: nothing left after trimming silence from {src.name}")
    lv = gi.measure_levels(wav)
    if lv["peakDb"] == float("-inf"):
        raise gi.MediaError(f"{entry['id']}: {src.name} is digital silence")
    # "Active" RMS = speech only, pauses excluded. The auditor gates at -42 dBFS on the mastered file, which sits
    # about 40 dB under the mastered peak, so gate the unmastered audio the same distance under its own peak.
    gate = ACTIVE_GATE_DB if spec["rmsMode"] == "active" else None
    rms_in = lv["rmsDb"]
    if gate is not None:
        active = gi.measure_levels(wav, lv["peakDb"] + gate - gi.lin_to_db(spec["peakCeiling"]))["rmsDb"]
        if active != float("-inf"):
            rms_in = active
    plan = gi.plan_gain(kind, lv["peakDb"], rms_in)
    looped = float(entry.get("loopCrossfadeSec") or 0) > 0
    tmp_out = scratch / f"{entry['id']}.m4a"
    enc = gi.encode_aac_closed_loop(
        wav, tmp_out, plan["gainDb"], plan["ceilingDb"], plan["limiter"],
        0.0 if looped else spec["fadeInSec"], 0.0 if looped else spec["fadeOutSec"],
    )
    final_rms = enc["rmsDb"]
    if gate is not None:
        active = gi.measure_levels(tmp_out, gate)["rmsDb"]
        final_rms = active if active != float("-inf") else final_rms
    final_dur = gi.probe(tmp_out)["durationSec"]
    meta = gi.install_file(tmp_out, out_root / entry["dest"])
    warnings = []
    if final_dur < spec["minDurSec"]:
        warnings.append(f"duration {final_dur:.2f}s is under the {spec['minDurSec']}s floor the audio auditor uses for {kind}")
    lo, hi = spec["auditRms"]
    if not (lo <= final_rms <= hi):
        warnings.append(f"RMS {final_rms:.1f} dBFS is outside the auditor window [{lo}, {hi}] for {kind}")
    if abs(final_dur - entry["durationSec"]) > max(0.5, 0.25 * entry["durationSec"]):
        warnings.append(f"duration {final_dur:.2f}s is far from the shot list target {entry['durationSec']:.2f}s")
    return {
        "outputs": [{"path": entry["dest"], **meta}],
        "durationSec": round(final_dur, 4),
        "peakDb": round(enc["peakDb"], 2),
        "rmsDb": round(final_rms, 2),
        "gainDb": enc["gainDb"],
        "limiter": plan["limiter"],
        "warnings": warnings,
    }


def build_scene(scene: str, shots: List[Dict[str, Any]], sources: List[Path], out_root: Path, scratch: Path, codec: str) -> Dict[str, Any]:
    probes = [gi.probe(p) for p in sources]
    v_only = scratch / f"{scene}.video.mp4"
    wav = scratch / f"{scene}.wav"
    res = gi.build_scene_video_and_wav(shots, sources, probes, v_only, wav, codec=codec)
    spec = gi.AUDIO_SPEC["cutscene_master"]
    lv = gi.measure_levels(wav)
    silent = res["allSilent"] or lv["peakDb"] == float("-inf")
    ceil_db = gi.lin_to_db(spec["peakCeiling"])
    if silent:
        plan = {"gainDb": 0.0, "limiter": False, "ceilingDb": ceil_db}
    else:
        plan = gi.plan_gain("cutscene_master", lv["peakDb"], lv["rmsDb"])
    tmp_master = scratch / f"{scene}.m4a"
    enc = gi.encode_aac_closed_loop(wav, tmp_master, plan["gainDb"], plan["ceilingDb"], plan["limiter"],
                                    spec["fadeInSec"], spec["fadeOutSec"])
    tmp_mp4 = scratch / f"{scene}.mp4"
    gi.encode_aac_closed_loop(wav, tmp_mp4, plan["gainDb"], plan["ceilingDb"], plan["limiter"],
                              spec["fadeInSec"], spec["fadeOutSec"], kbps=gi.VIDEO_SPEC["muxAudioKbps"], video=v_only)
    out = gi.probe(tmp_mp4)
    v = out["video"]
    problems = []
    if (v["width"], v["height"]) != (gi.VIDEO_SPEC["width"], gi.VIDEO_SPEC["height"]):
        problems.append(f"resolution {v['width']}x{v['height']}")
    if not gi.moov_before_mdat(tmp_mp4):
        problems.append("moov atom is not before mdat")
    master_dur = gi.probe(tmp_master)["durationSec"]
    if abs(master_dur - v["durationSec"]) > 0.05:
        problems.append(f"master audio {master_dur:.3f}s vs video {v['durationSec']:.3f}s")
    if problems:
        raise gi.MediaError(f"scene {scene}: output failed self-check: " + "; ".join(problems))
    video_dest = shots[0]["dest"]
    outputs = [
        {"path": video_dest, **gi.install_file(tmp_mp4, out_root / video_dest)},
        {"path": gi.master_dest_for(video_dest), **gi.install_file(tmp_master, out_root / gi.master_dest_for(video_dest))},
    ]
    warnings = []
    if silent:
        warnings.append("no audio in any shot: wrote a silent master track")
    if res["letterboxed"]:
        warnings.append("not 16:9, letterboxed/pillarboxed to 1280x720: " + ", ".join(res["letterboxed"]))
    if codec == "hevc":
        warnings.append("HEVC output: the existing audit/tests and older WebKit builds expect H.264 (avc1)")
    return {
        "outputs": outputs,
        "codec": codec,
        "fps": res["fps"],
        "durationSec": round(v["durationSec"], 4),
        "shotIds": [s["id"] for s in shots],
        "shotDurationsSec": res["shotDurationsSec"],
        "peakDb": None if silent else round(enc["peakDb"], 2),
        "rmsDb": None if silent else round(enc["rmsDb"], 2),
        "warnings": warnings,
    }


def run_once(args: argparse.Namespace, entries: List[Dict[str, Any]]) -> Dict[str, Any]:
    out_root: Path = args.out_root
    work_dir = gi.work_dir_for(out_root, args.work_dir)
    state = gi.load_state(work_dir)
    scene_shots = gi.scenes_of(entries)
    by_id = {e["id"]: e for e in entries}
    report: Dict[str, Any] = {"actions": [], "errors": [], "notes": [], "wiring": [], "manifest": None, "registry": None,
                              "changed": False, "assetsChanged": False}
    scene_meta = gi.load_scene_meta(args.shotlist) if getattr(args, "shotlist", None) else {}
    act = report["actions"]

    files, skipped = gi.scan_inbox(args.inbox)
    if args.settle_sec > 0:
        now = time.time()
        files = [f for f in files if now - f.stat().st_mtime >= args.settle_sec]
    for p in skipped:
        report["notes"].append(f"ignored {p.name} (partial download or not a media file)")
    missing_pool = [e for e in entries if gi.entry_status(e, state, out_root, scene_shots) == "missing"]
    m = gi.match_inbox(files, entries, args.assignments, fuzzy=args.fuzzy, fuzzy_pool=missing_pool)
    report["errors"] += m["problems"]
    for sh in m["shadowed"]:
        report["notes"].append(f"{sh['file'].name}: older duplicate for {sh['id']}, using {sh['by'].name}")
    for um in m["unmatched"]:
        tip = f' (looks like {um["suggestion"]}: rename it, pass --assign "{um["file"].name}={um["suggestion"]}", or use --fuzzy)' if um["suggestion"] else ""
        report["notes"].append(f"unmatched: {um['file'].name}{tip}")

    scratch: Optional[Path] = None

    def get_scratch() -> Path:
        nonlocal scratch
        if scratch is None:
            scratch = gi.make_scratch(work_dir)
        return scratch

    pending_shot_sources: Dict[str, Path] = {}  # dry-run stand-in for staged copies
    try:
        for e in entries:
            pick = m["chosen"].get(e["id"])
            if not pick:
                continue
            src: Path = pick["file"]
            eid = e["id"]
            sha = gi.sha256_file(src)
            recipe = gi.recipe_fingerprint(e)
            prev = state["entries"].get(eid)
            same_source = bool(prev and prev.get("sourceSha256") == sha and prev.get("recipe") == recipe)
            base = {"id": eid, "kind": e["kind"], "file": src.name, "how": pick["how"], "dest": e["dest"]}
            try:
                if e["kind"] == gi.KIND_SHOT:
                    staged_ok = same_source and (work_dir / prev.get("sourcePath", "_")).is_file()
                    if staged_ok:
                        act.append({**base, "action": "skip", "why": "source already staged"})
                        continue
                    info = gi.probe(src)
                    if not info["video"]:
                        raise gi.MediaError(f"{eid}: {src.name} has no video stream")
                    if args.dry_run:
                        pending_shot_sources[eid] = src
                        act.append({**base, "action": "would-stage", "sourceDurationSec": round(info["video"]["durationSec"], 3)})
                        continue
                    rel = f"sources/{eid}{src.suffix.lower()}"
                    (work_dir / "sources").mkdir(parents=True, exist_ok=True)
                    for old in (work_dir / "sources").glob(f"{eid}.*"):
                        old.unlink()
                    shutil.copyfile(src, work_dir / rel)
                    state["entries"][eid] = {"kind": e["kind"], "sourceName": src.name, "sourceSha256": sha,
                                             "recipe": recipe, "sourcePath": rel, "scene": e["scene"]}
                    report["changed"] = True
                    act.append({**base, "action": "staged", "sourceDurationSec": round(info["video"]["durationSec"], 3)})
                else:
                    if same_source and gi.outputs_intact(out_root, prev.get("outputs", [])):
                        act.append({**base, "action": "skip", "why": "unchanged"})
                        continue
                    if args.dry_run:
                        info = gi.probe(src)
                        if not info["audio"]:
                            raise gi.MediaError(f"{eid}: {src.name} has no audio stream")
                        act.append({**base, "action": "would-ingest", "sourceDurationSec": round(info["audio"]["durationSec"], 3),
                                    "replaces": (out_root / e["dest"]).is_file()})
                        continue
                    res = ingest_audio_entry(e, src, out_root, get_scratch())
                    warnings = res.pop("warnings")
                    state["entries"][eid] = {"kind": e["kind"], "sourceName": src.name, "sourceSha256": sha, "recipe": recipe, **res}
                    report["changed"] = report["assetsChanged"] = True
                    act.append({**base, "action": "ingested", "warnings": warnings,
                                **{k: res[k] for k in ("durationSec", "peakDb", "rmsDb", "gainDb")}})
                if args.archive and not args.dry_run:
                    done_dir = args.inbox / "_done"
                    done_dir.mkdir(exist_ok=True)
                    shutil.move(str(src), str(done_dir / src.name))
            except gi.MediaError as exc:
                report["errors"].append(str(exc))

        # Scenes: built once every shot has a staged source; rebuilt when any shot's bytes or recipe change.
        try:
            registry_rows = gi.load_registry(out_root)[0].get("cutscenes", {})
        except gi.MediaError:
            registry_rows = {}
        for scene, shots in scene_shots.items():
            sources: List[Path] = []
            waiting: List[str] = []
            for s in shots:
                if s["id"] in pending_shot_sources:
                    sources.append(pending_shot_sources[s["id"]])
                    continue
                st = state["entries"].get(s["id"])
                p = work_dir / st["sourcePath"] if st and st.get("sourcePath") else None
                if st and st.get("recipe") == gi.recipe_fingerprint(s) and p is not None and p.is_file():
                    sources.append(p)
                else:
                    waiting.append(s["id"])
            base = {"id": scene, "kind": "scene", "dest": shots[0]["dest"], "shots": [s["id"] for s in shots]}
            if gi.scene_film_is_master(scene, scene_meta.get(scene), registry_rows.get(scene)):
                act.append({**base, "action": "skip", "why": "film comes from a finished master (ingest.py --masters)"})
                continue
            if waiting:
                if len(waiting) < len(shots) or any(s["id"] in m["chosen"] for s in shots):
                    act.append({**base, "action": "waiting", "missingShots": waiting})
                continue
            prev = state["scenes"].get(scene)
            fp = gi.scene_fingerprint(shots, state, codec=args.video_codec) if not pending_shot_sources else None
            if prev and fp and prev.get("fingerprint") == fp and gi.outputs_intact(out_root, prev.get("outputs", [])):
                act.append({**base, "action": "skip", "why": "unchanged"})
                continue
            try:
                if args.dry_run:
                    probes = [gi.probe(p) for p in sources]
                    fps = gi.pick_scene_fps(shots, probes)
                    plans = [gi.shot_frame_plan(s, p, fps) for s, p in zip(shots, probes)]
                    act.append({**base, "action": "would-build", "fps": fps,
                                "durationSec": round(sum(p["durationSec"] for p in plans), 4),
                                "shotDurationsSec": [round(p["durationSec"], 4) for p in plans],
                                "replaces": (out_root / shots[0]["dest"]).is_file()})
                    continue
                if args.video_codec == "hevc" and not gi.has_encoder("libx265"):
                    raise gi.MediaError("this ffmpeg build has no libx265 encoder; use --video-codec h264")
                res = build_scene(scene, shots, sources, out_root, get_scratch(), args.video_codec)
                warnings = res.pop("warnings")
                state["scenes"][scene] = {"fingerprint": fp, **res}
                report["changed"] = report["assetsChanged"] = True
                act.append({**base, "action": "built", "warnings": warnings,
                            **{k: res[k] for k in ("fps", "durationSec", "shotDurationsSec", "peakDb", "rmsDb")}})
            except gi.MediaError as exc:
                report["errors"].append(str(exc))

        # Registries: the media registry first (it is an asset itself), then the offline asset manifest.
        would_write = [a for a in act if a["action"] in ("would-ingest", "would-build")]
        registry_after: Optional[Dict[str, Any]] = None
        if args.dry_run:
            paths = []
            for a in would_write:
                paths.append(a["dest"])
                if a["kind"] == "scene":
                    paths.append(gi.master_dest_for(a["dest"]))
            report["manifest"] = {"dryRun": True, "wouldTouch": paths}
            report["registry"] = {"dryRun": True, "wouldRegister": [
                {"section": gi.REGISTRY_SECTION_BY_KIND[gi.KIND_SHOT if a["kind"] == "scene" else a["kind"]],
                 "id": Path(a["dest"]).stem} for a in would_write]}
        else:
            registry_changed = False
            try:
                reg, existed = gi.load_registry(out_root)
                registry_after, changes = gi.plan_registry_updates(reg, entries, scene_meta, state)
                if changes:
                    gi.write_registry(out_root, registry_after)
                    registry_changed = True
                    report["registry"] = {"path": gi.REGISTRY_REL, "created": not existed, "changes": changes}
                    note = gi.sync_derived_catalogs(out_root)
                    if note:
                        report["notes"].append(note)
            except gi.MediaError as exc:
                report["errors"].append(str(exc))
            if (report["assetsChanged"] or registry_changed or args.rebuild_manifest) and (out_root / "assets").is_dir():
                report["manifest"] = gi.write_manifest(out_root)
            if report["changed"]:
                gi.save_state(work_dir, state)

        if registry_after is not None:
            for a in act:
                if a["action"] in ("ingested", "built"):
                    kind = gi.KIND_SHOT if a["kind"] == "scene" else a["kind"]
                    note = gi.registration_note(kind, Path(a["dest"]).stem, registry_after)
                    if note:
                        report["wiring"].append(note)
    finally:
        if scratch is not None:
            shutil.rmtree(scratch, ignore_errors=True)
    return report


def print_report(report: Dict[str, Any], args: argparse.Namespace) -> None:
    tag = "[dry-run] " if args.dry_run else ""
    for a in report["actions"]:
        k = a["action"]
        if k == "skip":
            print(f"{tag}skip      {a['id']:<28} {a['why']}")
        elif k in ("staged", "would-stage"):
            print(f"{tag}{k:<9} {a['id']:<28} <- {a['file']} [{a['how']}] ({a['sourceDurationSec']}s source)")
        elif k == "would-ingest":
            print(f"{tag}{k:<9} {a['id']:<28} <- {a['file']} [{a['how']}] -> {a['dest']}"
                  f"{' (replaces existing)' if a['replaces'] else ''}")
        elif k == "ingested":
            print(f"{tag}ingested  {a['id']:<28} <- {a['file']} [{a['how']}] -> {a['dest']}  "
                  f"{a['durationSec']}s peak {_fmt_db(a['peakDb'])} dBFS rms {_fmt_db(a['rmsDb'])} dBFS (gain {a['gainDb']:+.1f} dB)")
        elif k == "waiting":
            print(f"{tag}waiting   scene {a['id']:<22} needs shots: {', '.join(a['missingShots'])}")
        elif k == "would-build":
            print(f"{tag}{k:<9} scene {a['id']:<22} -> {a['dest']} + {gi.master_dest_for(a['dest'])}  "
                  f"{a['durationSec']}s @ {a['fps']} fps, shots {a['shotDurationsSec']}"
                  f"{' (replaces existing)' if a['replaces'] else ''}")
        elif k in ("installed", "would-install"):
            how = ("transcoded: " + "; ".join(a["transcode"])) if a.get("transcode") else "copied (already in the game's format)"
            print(f"{tag}{k:<9} master {a['id']:<21} -> {a['dest']}  {a['durationSec']}s, {a['beats']} beats, {how}"
                  + (f", {a['kbps']} kbit/s" if a.get("kbps") else ""))
        elif k == "built":
            print(f"{tag}built     scene {a['id']:<22} -> {a['dest']} + {gi.master_dest_for(a['dest'])}  "
                  f"{a['durationSec']}s @ {a['fps']} fps, shots {a['shotDurationsSec']}, "
                  f"audio peak {_fmt_db(a['peakDb'])} rms {_fmt_db(a['rmsDb'])} dBFS")
        for w in a.get("warnings", []):
            print(f"          warning: {w}")
    for n in report["notes"]:
        print(f"{tag}note: {n}")
    man = report["manifest"]
    if man and man.get("dryRun"):
        if man["wouldTouch"]:
            print(f"{tag}would rebuild {args.out_root / 'assets' / 'asset_manifest.json'} for: {', '.join(man['wouldTouch'])}")
    elif man:
        print(f"asset_manifest.json: {man['totalFiles']} precached + {man.get('onDemandFiles', 0)} on-demand files, pack {man['packVersion']} "
              f"(+{len(man['added'])} added, {len(man['changed'])} changed, {len(man['removed'])} removed"
              f"{'' if man['wrote'] else ', already current'})")
    regrep = report.get("registry")
    if regrep and regrep.get("dryRun"):
        if regrep["wouldRegister"]:
            print(f"{tag}would update {gi.REGISTRY_REL}: " + ", ".join(f"{c['section']}.{c['id']}" for c in regrep["wouldRegister"]))
    elif regrep:
        print(f"{regrep['path']}{' (created)' if regrep['created'] else ''}: "
              + ", ".join(f"{c['action']} {c['section']}.{c['id']}" for c in regrep["changes"]))
    for w in dict.fromkeys(report["wiring"]):
        print(f"{tag}note: {w}")
    for err in report["errors"]:
        print(f"{tag}ERROR: {err}", file=sys.stderr)
    if not report["actions"] and not report["errors"] and not report["notes"]:
        print(f"{tag}nothing to do: no matching files in {getattr(args, 'masters_dir', None) or args.inbox}")


def parse_args(argv: Optional[List[str]] = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--shotlist", type=Path, default=gi.DEFAULT_SHOTLIST)
    ap.add_argument("--inbox", type=Path, default=gi.DEFAULT_INBOX, help="folder the downloads land in (default build/google_inbox)")
    ap.add_argument("--out-root", type=Path, default=gi.DEFAULT_OUT_ROOT,
                    help="directory that contains assets/ (default public/). Use a scratch dir to try things out.")
    ap.add_argument("--work-dir", type=Path, default=None,
                    help="state + staged shot sources (default build/google_import, or <out-root>/_google_import)")
    ap.add_argument("--dry-run", action="store_true", help="match and probe only; write nothing")
    ap.add_argument("--watch", action="store_true", help="keep polling the inbox until interrupted")
    ap.add_argument("--interval", type=float, default=3.0, help="seconds between polls with --watch")
    ap.add_argument("--assign", action="append", default=[], metavar="FILE=ID",
                    help="force an inbox file name onto an entry id (repeatable)")
    ap.add_argument("--fuzzy", action="store_true",
                    help="accept strong, unambiguous prompt-text matches for files whose name carries no id")
    ap.add_argument("--archive", action="store_true", help="move ingested source files into <inbox>/_done/")
    ap.add_argument("--video-codec", choices=("h264", "hevc"), default="h264",
                    help="cutscene codec (default h264, which is what the game and its audits expect)")
    ap.add_argument("--rebuild-manifest", action="store_true", help="rewrite asset_manifest.json even if nothing was ingested")
    ap.add_argument("--json", action="store_true", help="print the run report as JSON")
    ap.add_argument("--masters", nargs="?", type=Path, const=Path("__default__"), default=None, metavar="DIR",
                    help="master mode: install finished scene masters from DIR (default build/cutscene_masters, of the "
                         "main checkout when run in a git worktree); the folder is only read")
    ap.add_argument("--scene", action="append", default=[], dest="scenes", metavar="SCENE_ID",
                    help="with --masters: only this scene (repeatable)")
    args = ap.parse_args(argv)
    args.assignments = {}
    for item in args.assign:
        name, sep, eid = item.partition("=")
        if not sep or not name or not eid:
            ap.error(f"--assign expects FILE=ID, got {item!r}")
        args.assignments[Path(name).name] = eid
    args.settle_sec = 1.5 if args.watch else 0.0
    if args.masters is not None:
        args.masters_dir = gm.default_masters_dir() if str(args.masters) == "__default__" else args.masters
        if args.watch:
            ap.error("--masters runs once; drop --watch")
    elif args.scenes:
        ap.error("--scene needs --masters")
    return args


def main(argv: Optional[List[str]] = None) -> int:
    args = parse_args(argv)
    try:
        gi.require_ffmpeg()
        entries, warnings = gi.load_shotlist(args.shotlist)
    except (gi.ShotlistError, gi.MediaError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    for w in warnings:
        print(f"shot list warning: {w}")
    if args.masters is not None:
        report = gm.run_masters(args)
        if args.json:
            print(json.dumps(report, indent=2, default=str))
        else:
            print_report(report, args)
        return 1 if report["errors"] else 0
    if not args.inbox.is_dir():
        if args.dry_run:
            print(f"[dry-run] inbox {args.inbox} does not exist yet")
        else:
            args.inbox.mkdir(parents=True, exist_ok=True)
            print(f"created inbox {args.inbox}")

    if not args.watch:
        report = run_once(args, entries)
        if args.json:
            print(json.dumps(report, indent=2, default=str))
        else:
            print_report(report, args)
        return 1 if report["errors"] else 0

    print(f"watching {args.inbox} every {args.interval:g}s (Ctrl-C to stop)")
    last_sig = None
    try:
        while True:
            report = run_once(args, entries)
            busy = [a for a in report["actions"] if a["action"] != "skip"]
            sig = json.dumps([busy, report["errors"], report["notes"]], default=str, sort_keys=True)
            if sig != last_sig and (busy or report["errors"] or report["notes"]):
                print_report(report, args)
                sys.stdout.flush()
            last_sig = sig
            time.sleep(max(0.5, args.interval))
    except KeyboardInterrupt:
        print("stopped")
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
