#!/usr/bin/env python3
"""
What is still missing from the shot list, i.e. what to generate next.

    python3 tools/google_import/status.py              # table of every entry
    python3 tools/google_import/status.py --next 3     # the next 3 things to generate, with their prompts
    python3 tools/google_import/status.py --json       # machine-readable
    python3 tools/google_import/status.py --check      # exit 1 while anything is missing

States:  done     ingested from a Google download and present under the output root
         staged   (cutscene shots) source received, waiting for the scene's other shots / an ingest run
         inbox    a matching file is sitting in the inbox; run ingest.py
         missing  nothing received yet: generate it
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gi_lib as gi  # noqa: E402

SOURCE_EXT_HINT = {gi.KIND_SHOT: ".mp4", gi.KIND_VO: ".wav", gi.KIND_SFX: ".wav", gi.KIND_MUSIC: ".wav"}


def collect(entries: List[Dict[str, Any]], inbox: Path, out_root: Path, work_dir: Optional[Path] = None) -> Dict[str, Any]:
    work = gi.work_dir_for(out_root, work_dir)
    state = gi.load_state(work)
    scene_shots = gi.scenes_of(entries)
    files, _skipped = gi.scan_inbox(inbox)
    base_status = {e["id"]: gi.entry_status(e, state, out_root, scene_shots) for e in entries}
    pool = [e for e in entries if base_status[e["id"]] == "missing"]
    m = gi.match_inbox(files, entries, fuzzy=False, fuzzy_pool=pool)
    consumed = {st.get("sourceSha256") for st in state["entries"].values()}
    rows = []
    for e in entries:
        st = base_status[e["id"]]
        pick = m["chosen"].get(e["id"])
        if pick:
            prev = state["entries"].get(e["id"])
            fresh = not (prev and prev.get("sourceSha256") == gi.sha256_file(pick["file"]))
            if st == "missing" or fresh:
                st = "inbox"
        asset_id = Path(e["dest"]).stem
        rows.append({
            "id": e["id"],
            "kind": e["kind"],
            "status": st,
            "scene": e.get("scene"),
            "tool": e.get("tool", ""),
            "title": e.get("title", ""),
            "durationSec": e["durationSec"],
            "dest": e["dest"],
            "destExists": (out_root / e["dest"]).is_file(),
            "registered": gi.is_registered(e["kind"], asset_id, out_root),
            "saveAs": f"{e['id']}{SOURCE_EXT_HINT[e['kind']]}",
            "inboxFile": pick["file"].name if pick else None,
            "prompt": e["prompt"],
        })
    counts: Dict[str, int] = {}
    for r in rows:
        counts[r["status"]] = counts.get(r["status"], 0) + 1
    return {
        "inbox": str(inbox),
        "outRoot": str(out_root),
        "counts": counts,
        "entries": rows,
        # a file ingested through --assign keeps its id-less name; it is not "unmatched" any more
        "unmatchedFiles": [{"file": u["file"].name, "suggestion": u["suggestion"]} for u in m["unmatched"]
                           if gi.sha256_file(u["file"]) not in consumed],
    }


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--shotlist", type=Path, default=gi.DEFAULT_SHOTLIST)
    ap.add_argument("--inbox", type=Path, default=gi.DEFAULT_INBOX)
    ap.add_argument("--out-root", type=Path, default=gi.DEFAULT_OUT_ROOT)
    ap.add_argument("--work-dir", type=Path, default=None)
    ap.add_argument("--next", type=int, default=0, metavar="N", help="print the next N missing entries with full prompts")
    ap.add_argument("--kind", choices=gi.KINDS, help="only this kind")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--check", action="store_true", help="exit 1 unless every entry is done")
    args = ap.parse_args(argv)
    try:
        entries, warnings = gi.load_shotlist(args.shotlist)
    except gi.ShotlistError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    info = collect(entries, args.inbox, args.out_root, args.work_dir)
    if args.kind:
        info["entries"] = [r for r in info["entries"] if r["kind"] == args.kind]
    rows = info["entries"]
    missing = [r for r in rows if r["status"] == "missing"]
    incomplete = [r for r in rows if r["status"] != "done"]

    if args.json:
        if args.next:
            info["next"] = missing[: args.next]
        print(json.dumps(info, indent=2))
    elif args.next:
        if not missing:
            print("nothing missing" + ("" if not incomplete else f"; {len(incomplete)} waiting on ingest.py"))
        for r in missing[: args.next]:
            print(f"== {r['id']}  [{r['kind']}{', scene ' + r['scene'] if r['scene'] else ''}]  ~{r['durationSec']:g}s"
                  f"{'  tool: ' + r['tool'] if r['tool'] else ''}")
            if r["title"]:
                print(f"   {r['title']}")
            print(f"   save the download as: {Path(info['inbox']) / r['saveAs']}  (any extension; the id must be in the name)")
            print("   prompt:")
            for line in r["prompt"].splitlines() or [""]:
                print(f"     {line}")
            print()
    else:
        for w in warnings:
            print(f"shot list warning: {w}")
        print(f"{'STATUS':<8} {'KIND':<14} {'ID':<28} {'SEC':>5}  {'REG':<5} DEST")
        for r in rows:
            extra = f"   <- {r['inboxFile']}" if r["inboxFile"] and r["status"] == "inbox" else ""
            print(f"{r['status']:<8} {r['kind']:<14} {r['id']:<28} {r['durationSec']:>5g}  {'yes' if r['registered'] else 'no':<5} {r['dest']}{extra}")
        for u in info["unmatchedFiles"]:
            tip = f" (looks like {u['suggestion']})" if u["suggestion"] else ""
            print(f"unmatched inbox file: {u['file']}{tip}")
        c = info["counts"]
        print(f"\n{len(rows)} entries: " + ", ".join(f"{c.get(k, 0)} {k}" for k in ("done", "staged", "inbox", "missing")))
        if any(r["status"] in ("inbox", "staged") for r in rows):
            print("run: python3 tools/google_import/ingest.py")
        if any(not r["registered"] for r in rows):
            print("REG=no: not in assets/data/media_registry.json yet; ingest.py registers an entry when its file arrives.")
    if args.check and incomplete:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
