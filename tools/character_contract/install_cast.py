#!/usr/bin/env python3
"""Install every cast body listed in cast_manifest.json, picking the best available source per character; re-run it
whenever the forge delivers a better body.

    python3 tools/character_contract/install_cast.py                 # install the best passing source of every entry
    python3 tools/character_contract/install_cast.py --dry-run       # convert + check only, print the table
    python3 tools/character_contract/install_cast.py --only gaffman  # one entry (cast name)
    python3 tools/character_contract/install_cast.py --all-sources   # dry-run every candidate, not just until one passes

Candidates for a cast name C are discovered in --src-dir (default: build/forge_v4/animated of this checkout, else of the
main checkout when this is a git worktree) and ranked:

  1. C_cast_animated.glb                         the finished cast body (real mesh) with its final clips
  2. *_on_C_rigged_skinfix_animated.glb          real mesh, earlier clip transfer (twist skin fix)
  3. *_on_C_rigged_animated.glb                  real mesh, earlier clip transfer
  4. C_v5_animated.glb                           the character's clips on the stand-in rig its spec names (knight / monster)
  plus any extra file names an entry lists under "sources" (ranked after the above).

A real-mesh candidate is skipped when build/ebbsworn_cast/STATUS.json marks the character accepted:false (rejected);
accepted:true ranks it first within its tier, a missing verdict is "pending" (still preferred over a stand-in body).
Within a tier the newest file wins. Candidates are tried in that order through install_character.py (WebP textures, key
reduction + quantised rotations, loader pose-deviation proof, contract checker, size budget: 10 MiB for a real-mesh body,
whose 2048 maps are kept, 3.5 MiB for a stand-in; weapon declaration from the forge's <stem>.weapons.json) and the first
that passes is installed:

  role foe:  public/assets/models/characters/cast/C.glb, castModelPath of each target fighter (default on; ?cast=0 = old)
  role hero: public/assets/models/characters/cast/C.glb, public/js/data/hero_body.js            (default on; ?hero=0 = old)

The table of what was chosen and why is printed and written to build/character_install/cast_table.{json,md}.
Nothing is written to the source directory.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MANIFEST = HERE / "cast_manifest.json"
# per-file size targets (+10% tolerance in install_character.py): a real cast body keeps its sharp 2048 colour / normal maps
# (fetched on demand per fight, not precached); a stand-in v5 body stays small
REAL_MESH_BUDGET_MIB = 10.0
STANDIN_BUDGET_MIB = 3.5
INSTALL = HERE / "install_character.py"


def main_checkout() -> Path:
    try:
        common = subprocess.run(["git", "rev-parse", "--git-common-dir"], capture_output=True, text=True, cwd=ROOT).stdout.strip()
        return (ROOT / common).resolve().parent if common else ROOT
    except OSError:
        return ROOT


def default_src_dir() -> Path:
    own = ROOT / "build" / "forge_v4" / "animated"
    return own if own.is_dir() else main_checkout() / "build" / "forge_v4" / "animated"


def load_status(src_dir: Path) -> dict:
    for base in (src_dir.parents[1] if len(src_dir.parents) > 1 else ROOT, ROOT, main_checkout()):
        p = base / "ebbsworn_cast" / "STATUS.json" if base.name == "build" else base / "build" / "ebbsworn_cast" / "STATUS.json"
        if p.is_file():
            try:
                return json.loads(p.read_text()).get("characters", {})
            except json.JSONDecodeError:
                return {}
    return {}


def load_spec(cast: str) -> dict:
    for base in (ROOT, main_checkout()):
        p = base / "tools" / "forge_v4" / "character_specs" / f"{cast}.json"
        if p.is_file():
            return json.loads(p.read_text())
    return {}


TIERS = [
    ("cast", lambda c: re.compile(rf"^{re.escape(c)}_cast_animated\.glb$"), "finished cast body + final clips"),
    ("on_rigged_skinfix", lambda c: re.compile(rf"^.+_on_{re.escape(c)}_rigged_skinfix_animated\.glb$"), "real mesh, earlier clip transfer (skin fix)"),
    ("on_rigged", lambda c: re.compile(rf"^.+_on_{re.escape(c)}_rigged_animated\.glb$"), "real mesh, earlier clip transfer"),
    ("v5_standin", lambda c: re.compile(rf"^{re.escape(c)}_v5_animated\.glb$"), "clips on the stand-in rig"),
]


def candidates(entry: dict, src_dir: Path, status: dict) -> list[dict]:
    cast = entry["cast"]
    st = status.get(cast, {})
    accepted = st.get("accepted")
    spec = load_spec(cast)
    standin = Path(spec.get("rig", "")).stem.replace("_v5_skinfix", "").replace("_skinfix", "") or "stand-in"
    files = sorted(src_dir.glob("*.glb")) if src_dir.is_dir() else []
    out, seen = [], set()
    for rank, (tier, rx, why) in enumerate(TIERS):
        pat = rx(cast)
        hits = sorted((f for f in files if pat.match(f.name)), key=lambda f: f.stat().st_mtime, reverse=True)
        for f in hits:
            seen.add(f.name)
            real = tier != "v5_standin"
            c = {"file": f, "tier": tier, "rank": rank, "realMesh": real,
                 "why": why + ("" if real else f" ({standin})"), "skip": None}
            if real and accepted is False:
                c["skip"] = "STATUS.json: body not accepted"
            if real:
                c["why"] += "; STATUS " + ({True: "accepted", False: "rejected", None: "pending"}[accepted if accepted in (True, False) else None])
            out.append(c)
    for extra in entry.get("sources", []):
        if extra in seen:
            continue
        f = src_dir / extra
        out.append({"file": f, "tier": "listed", "rank": len(TIERS), "realMesh": None, "why": "listed in cast_manifest.json", "skip": None})
    # accepted real meshes first within their tier (stable sort keeps newest-first inside)
    out.sort(key=lambda c: (c["rank"], 0 if (c["realMesh"] and accepted is True) else 1))
    return out


def weapon_length_from_spec(cast: str):
    for w in load_spec(cast).get("weapons") or []:
        if w.get("hand", "r") == "r" and w.get("type") != "shield" and w.get("length"):
            return float(w["length"])
    return None


def run_one(src: Path, entry: dict, dry: bool, out_dir: Path, budget_mib: float = 3.5, body_kind: str | None = None) -> dict:
    role = entry.get("role", "foe")
    cmd = [sys.executable, str(INSTALL), str(src), "--target", ",".join(entry["targets"]), "--cast-name", entry["cast"],
           "--role", role, "--out-dir", str(out_dir), "--weapon-mesh", entry.get("weaponMesh", "item"),
           "--budget-mib", str(budget_mib)] + (["--body-kind", body_kind] if body_kind else [])
    if entry.get("downscaleToBudget") and body_kind == "real":
        # a body with more texture sets than the budget holds at 2048: its metallic-roughness maps go to 1024 first
        cmd.append("--downscale-to-budget")
    if entry.get("disarm"):
        cmd += ["--disarm", entry["disarm"]]
    wl = weapon_length_from_spec(entry["cast"])
    if wl:
        cmd += ["--weapon-length", str(wl)]
    if dry:
        cmd.append("--dry-run")
    res = subprocess.run(cmd, capture_output=True, text=True, cwd=ROOT)
    rep_path = out_dir / src.stem / "report.json"
    rep = json.loads(rep_path.read_text()) if rep_path.is_file() else {}
    conv = rep.get("convert") or {}
    anim = conv.get("animation") or {}
    pose = rep.get("pose") or {}
    wd = rep.get("weapons") or {}
    return {
        "cast": entry["cast"], "role": role, "source": src.name, "targets": entry["targets"], "targetName": rep.get("targetName"),
        "ok": res.returncode == 0, "installed": res.returncode == 0 and not dry,
        "srcMiB": round(conv.get("sourceBytes", 0) / 1048576, 2), "outMiB": round(conv.get("bytes", 0) / 1048576, 2),
        "keys": [anim.get("keysBefore"), anim.get("keysAfter")],
        "poseWorstDeg": (pose.get("worst") or {}).get("rotDeg"), "poseWorstWorldMm": (pose.get("worst") or {}).get("worldPosMm"),
        "weapons": {"mesh": wd.get("mesh"), "disarm": wd.get("disarm"), "source": wd.get("source"),
                    "segments": [f"{s['slot']}:{s.get('name')}" for s in wd.get("segments", [])]} if wd else None,
        "errors": rep.get("errors", []) or ([res.stderr.strip()[-300:]] if res.returncode and not rep else []),
        "warnings": rep.get("warnings", []),
        "log": res.stdout.strip().splitlines(),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", action="append", default=[], help="cast name(s) to run")
    ap.add_argument("--all-sources", action="store_true", help="try every candidate of an entry, not only until one passes")
    ap.add_argument("--src-dir", type=Path, default=None)
    ap.add_argument("--out-dir", type=Path, default=ROOT / "build" / "character_install")
    a = ap.parse_args()
    src_dir = a.src_dir or default_src_dir()
    status = load_status(src_dir)
    man = json.loads(MANIFEST.read_text())
    rows, chosen = [], []
    for entry in man["cast"]:
        if a.only and entry["cast"] not in a.only:
            continue
        passed = None
        cands = candidates(entry, src_dir, status)
        if not cands:
            rows.append({"cast": entry["cast"], "source": "-", "targets": entry["targets"], "ok": False, "installed": False,
                         "errors": [f"no candidate for {entry['cast']} in {src_dir}"], "why": ""})
        for c in cands:
            base = {"cast": entry["cast"], "role": entry.get("role", "foe"), "source": c["file"].name, "targets": entry["targets"],
                    "tier": c["tier"], "why": c["why"], "realMesh": c["realMesh"]}
            if c["skip"]:
                rows.append({**base, "ok": None, "installed": False, "errors": [], "note": f"skipped: {c['skip']}"})
                continue
            if not c["file"].is_file():
                rows.append({**base, "ok": False, "installed": False, "errors": [f"missing source {c['file']}"]})
                continue
            if passed and not a.all_sources:
                rows.append({**base, "ok": None, "installed": False, "errors": [], "note": f"not tried: {passed} ranks higher and passed"})
                continue
            budget = REAL_MESH_BUDGET_MIB if c["realMesh"] else STANDIN_BUDGET_MIB
            row = {**base, **run_one(c["file"], entry, a.dry_run or bool(passed), a.out_dir, budget,
                                         "real" if c["realMesh"] else ("standin" if c["realMesh"] is False else None)), "budgetMiB": budget}
            if passed:
                row["installed"] = False
            rows.append(row)
            print(("PASS " if row["ok"] else "FAIL ") + f"{entry['cast']:<18} {c['file'].name:<58} {row['srcMiB']:>6} -> {row['outMiB']:>5} MiB  "
                  f"pose {row['poseWorstDeg']} deg / {row['poseWorstWorldMm']} mm" + ("  INSTALLED" if row["installed"] else ""), flush=True)
            for e in row["errors"]:
                print(f"      {e}", flush=True)
            if row["ok"] and not passed:
                passed = c["file"].name
                chosen.append({"cast": entry["cast"], "role": entry.get("role", "foe"), "source": c["file"].name, "tier": c["tier"],
                               "why": c["why"], "outMiB": row["outMiB"], "weapons": row.get("weapons"), "installed": row["installed"]})
        if not passed:
            chosen.append({"cast": entry["cast"], "role": entry.get("role", "foe"), "source": None, "tier": None,
                           "why": "no candidate passed; the old model stays", "installed": False})
    for name, why in man.get("excluded", {}).items():
        rows.append({"cast": None, "source": name, "targets": [], "ok": None, "installed": False, "errors": [], "note": f"excluded: {why}"})
    a.out_dir.mkdir(parents=True, exist_ok=True)
    (a.out_dir / "cast_table.json").write_text(json.dumps({"dryRun": a.dry_run, "srcDir": str(src_dir), "chosen": chosen, "rows": rows}, indent=1))
    lines = ["## Chosen", "", "| cast | role | chosen source | tier | why | MiB | weapon (mesh / disarm / segments) |", "|---|---|---|---|---|---|---|"]
    for c in chosen:
        w = c.get("weapons") or {}
        lines.append(f"| {c['cast']} | {c['role']} | {c['source'] or '-'} | {c['tier'] or '-'} | {c['why']} | {c.get('outMiB', '')} | "
                     f"{w.get('mesh', '')} / {w.get('disarm', '')} / {', '.join(w.get('segments') or [])} |")
    lines += ["", "## Every candidate", "", "| cast | source | tier | result | MiB (src -> out) | keys | pose worst (deg / mm) | notes |",
              "|---|---|---|---|---|---|---|---|"]
    for r in rows:
        res = "excluded" if r.get("note", "").startswith("excluded") else ("skipped" if r["ok"] is None else
              ("INSTALLED" if r["installed"] else "PASS" if r["ok"] else "FAIL"))
        mib = f"{r.get('srcMiB', '')} -> {r.get('outMiB', '')}" if r.get("srcMiB") else ""
        keys = f"{r['keys'][0]} -> {r['keys'][1]}" if r.get("keys") and r["keys"][0] else ""
        pose = f"{r.get('poseWorstDeg')} / {r.get('poseWorstWorldMm')}" if r.get("poseWorstDeg") is not None else ""
        notes = "; ".join((r.get("errors") or []) + (r.get("warnings") or []) + ([r["note"]] if r.get("note") else []))
        lines.append(f"| {r['cast'] or ''} | {r['source']} | {r.get('tier', '')} | {res} | {mib} | {keys} | {pose} | {notes[:300]} |")
    (a.out_dir / "cast_table.md").write_text("\n".join(lines) + "\n")
    print("\nchosen:")
    print(f"  {'cast':<18} {'role':<5} {'source':<58} why")
    for c in chosen:
        print(f"  {c['cast']:<18} {c['role']:<5} {(c['source'] or '-'):<58} {c['why']}" + ("" if c["installed"] or a.dry_run else "  (not installed)"))
    print(f"table: {a.out_dir / 'cast_table.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
