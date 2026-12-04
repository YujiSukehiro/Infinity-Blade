#!/usr/bin/env python3
"""Install (or dry-run) every cast body listed in cast_manifest.json in one go; safe to re-run whenever the forge
improves a mesh.

    python3 tools/character_contract/install_cast.py                 # install every passing body
    python3 tools/character_contract/install_cast.py --dry-run       # convert + check only, print the table
    python3 tools/character_contract/install_cast.py --only gaffman  # one entry (cast name)
    python3 tools/character_contract/install_cast.py --all-sources   # dry-run every source, not just until one passes

Each entry tries its sources in order through install_character.py (WebP textures, key reduction + quantised rotations,
loader pose-deviation proof, contract checker, 3.5 MiB budget) and installs the first that passes as
public/assets/models/characters/cast/<cast>.glb, pointing castModelPath of each target fighter at it. The old modelPath
is untouched and remains the default; the game loads cast bodies with ?cast=1 (and falls back to modelPath if one fails to load).

Sources are read from --src-dir (default: build/forge_v4/animated of this checkout, else of the main checkout when this
is a git worktree). Nothing is written there. Results: build/character_install/cast_table.{json,md}.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MANIFEST = HERE / "cast_manifest.json"
INSTALL = HERE / "install_character.py"


def default_src_dir() -> Path:
    own = ROOT / "build" / "forge_v4" / "animated"
    if own.is_dir():
        return own
    try:
        common = subprocess.run(["git", "rev-parse", "--git-common-dir"], capture_output=True, text=True, cwd=ROOT).stdout.strip()
        main_root = (ROOT / common).resolve().parent
        return main_root / "build" / "forge_v4" / "animated"
    except OSError:
        return own


def run_one(src: Path, entry: dict, dry: bool, out_dir: Path) -> dict:
    cmd = [sys.executable, str(INSTALL), str(src), "--target", ",".join(entry["targets"]), "--cast-name", entry["cast"],
           "--out-dir", str(out_dir)]
    if dry:
        cmd.append("--dry-run")
    res = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT)
    rep_path = out_dir / src.stem / "report.json"
    rep = json.loads(rep_path.read_text()) if rep_path.is_file() else {}
    conv = rep.get("convert") or {}
    anim = conv.get("animation") or {}
    pose = rep.get("pose") or {}
    return {
        "cast": entry["cast"], "source": src.name, "targets": entry["targets"], "targetName": rep.get("targetName"),
        "ok": res.returncode == 0, "installed": res.returncode == 0 and not dry,
        "srcMiB": round(conv.get("sourceBytes", 0) / 1048576, 2), "outMiB": round(conv.get("bytes", 0) / 1048576, 2),
        "keys": [anim.get("keysBefore"), anim.get("keysAfter")],
        "poseWorstDeg": (pose.get("worst") or {}).get("rotDeg"), "poseWorstWorldMm": (pose.get("worst") or {}).get("worldPosMm"),
        "errors": rep.get("errors", []) or ([res.stderr.strip()[-300:]] if res.returncode and not rep else []),
        "warnings": rep.get("warnings", []),
        "log": res.stdout.strip().splitlines(),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", action="append", default=[], help="cast name(s) to run")
    ap.add_argument("--all-sources", action="store_true", help="try every source of an entry, not only until one passes")
    ap.add_argument("--src-dir", type=Path, default=None)
    ap.add_argument("--out-dir", type=Path, default=ROOT / "build" / "character_install")
    a = ap.parse_args()
    src_dir = a.src_dir or default_src_dir()
    man = json.loads(MANIFEST.read_text())
    rows = []
    for entry in man["cast"]:
        if a.only and entry["cast"] not in a.only:
            continue
        passed = False
        for name in entry["sources"]:
            src = src_dir / name
            if not src.is_file():
                rows.append({"cast": entry["cast"], "source": name, "targets": entry["targets"], "ok": False, "installed": False,
                             "errors": [f"missing source {src}"]})
                continue
            if passed and not a.all_sources:
                rows.append({"cast": entry["cast"], "source": name, "targets": entry["targets"], "ok": None, "installed": False,
                             "errors": [], "note": "not tried: an earlier source passed"})
                continue
            row = run_one(src, entry, a.dry_run, a.out_dir)
            rows.append(row)
            print(("PASS " if row["ok"] else "FAIL ") + f"{entry['cast']:<18} {name:<62} {row['srcMiB']:>6} -> {row['outMiB']:>5} MiB  "
                  f"pose {row['poseWorstDeg']} deg / {row['poseWorstWorldMm']} mm" + ("  INSTALLED" if row["installed"] else ""), flush=True)
            for e in row["errors"]:
                print(f"      {e}", flush=True)
            passed = passed or bool(row["ok"])
    for name, why in man.get("excluded", {}).items():
        rows.append({"cast": None, "source": name, "targets": [], "ok": None, "installed": False, "errors": [], "note": f"excluded: {why}"})
    a.out_dir.mkdir(parents=True, exist_ok=True)
    (a.out_dir / "cast_table.json").write_text(json.dumps({"dryRun": a.dry_run, "srcDir": str(src_dir), "rows": rows}, indent=1))
    lines = ["| cast | source | targets | result | MiB (src -> out) | keys | pose worst (deg / mm) | notes |", "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        res = "excluded" if r.get("note", "").startswith("excluded") else ("skipped" if r["ok"] is None else
              ("INSTALLED" if r["installed"] else "PASS" if r["ok"] else "FAIL"))
        mib = f"{r.get('srcMiB', '')} -> {r.get('outMiB', '')}" if r.get("srcMiB") else ""
        keys = f"{r['keys'][0]} -> {r['keys'][1]}" if r.get("keys") and r["keys"][0] else ""
        pose = f"{r.get('poseWorstDeg')} / {r.get('poseWorstWorldMm')}" if r.get("poseWorstDeg") is not None else ""
        notes = "; ".join((r.get("errors") or []) + (r.get("warnings") or []) + ([r["note"]] if r.get("note") else []))
        lines.append(f"| {r['cast'] or ''} | {r['source']} | {','.join(r['targets'])} | {res} | {mib} | {keys} | {pose} | {notes[:300]} |")
    (a.out_dir / "cast_table.md").write_text("\n".join(lines) + "\n")
    print(f"table: {a.out_dir / 'cast_table.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
