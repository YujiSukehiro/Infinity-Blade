#!/usr/bin/env python3
"""Copy the built projected-panorama arenas into the game and map them to climb nodes.

    python3 tools/ebbsworn_arenas/sync_arenas.py            # copy, write index.json, rebuild the asset manifest
    python3 tools/ebbsworn_arenas/sync_arenas.py --check    # exit 1 if public/assets/arenas is out of date
    python3 tools/ebbsworn_arenas/sync_arenas.py --src DIR  # arenas folder to read (default: build/ebbsworn_arenas of
                                                            # this checkout, else of the main checkout of this worktree)
    python3 tools/ebbsworn_arenas/sync_arenas.py --prune    # also delete arenas in public/ that the source no longer has

Source: <src>/<id>/ as written by tools/ebbsworn/gen_arena.py. Only the runtime files are copied: env.json, mesh.bin
and every file named in env.layers (the cube atlases, the hi-res windows, their `_m` phone variants and ibl.jpg).
Previews, src/ and logs stay behind.

Output: public/assets/arenas/<id>/... and public/assets/arenas/index.json:
    {"version": 1, "layout": "shoulder",
     "arenas": {"<id>": {"name": ..., "nodes": [...], "bytes": N, "props": {"mesh": sha16, "rules": N, "slots": [[x, y, z, large], ...]}}},
     "nodes": {"NODE_01": "<id>"}}
props.slots are floor points for the world props (gold, chests, potions, keys), computed from the arena's own mesh by
tools/ebbsworn_arenas/prop_slots.py (walkable, cleanly projected, seen from the safe camera volume) and recomputed only
when mesh.bin or the slot rules (prop_slots.RULES_VERSION) change.
The game (public/js/engine/arena_pano.js) uses the panorama arena for a node listed under "nodes" and the old GLB
for every other node. Re-run this whenever the arenas are rebuilt; it only rewrites files whose bytes changed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
OUT_DIR = REPO_ROOT / "public" / "assets" / "arenas"

# Arena id -> climb nodes (docs/ORIGINAL_GAME_BIBLE.md section 6; node names in public/assets/data/castle_nodes.json).
NODE_MAP = {
    "shingle": ["NODE_01"],                 # The Shingle
    "causeway": ["NODE_02"],                # The Causeway and Chain Gate
    "figurehead_yard": ["NODE_04"],         # Figurehead Yard
    "ropewalk": ["NODE_05"],                # The Ropewalk
    "auction_floor": ["NODE_06"],           # The Auction Floor
    "gallery_of_bells": ["NODE_08"],        # The Gallery of Bells
    "oil_stair": ["NODE_09"],               # The Oil Stair and Hoist
    "lantern": ["NODE_10", "NODE_11"],      # The Watch Room and the Lantern (one location in the bible)
    "bilgeway": ["NODE_13"],                # The Throat
    "tide_door": ["NODE_14A"],
    "counting_vault": ["NODE_15"],
    "windlass_pit": ["NODE_16"],
    "brine_cistern": ["NODE_17"],
    "root": ["NODE_18"],
    "dry_dock": ["ARENA_DRY_DOCK"],
}
REQUIRED_ENV_KEYS = ("capturePoint", "window", "layers", "mesh", "safeCameraVolume", "duel", "light", "fog")


def default_source() -> Path:
    local = REPO_ROOT / "build" / "ebbsworn_arenas"
    if local.is_dir():
        return local
    try:
        common = subprocess.run(["git", "-C", str(REPO_ROOT), "rev-parse", "--git-common-dir"], capture_output=True, text=True, check=True).stdout.strip()
        main = (REPO_ROOT / common).resolve().parent if not Path(common).is_absolute() else Path(common).resolve().parent
        cand = main / "build" / "ebbsworn_arenas"
        if cand.is_dir():
            return cand
    except (OSError, subprocess.CalledProcessError):
        pass
    return local


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def runtime_files(arena_dir: Path):
    """(env, [file names]) for a built arena, or (None, reason)."""
    env_path = arena_dir / "env.json"
    if not env_path.is_file():
        return None, "no env.json (not built yet)"
    try:
        env = json.loads(env_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return None, f"env.json is not valid JSON ({exc})"
    missing = [k for k in REQUIRED_ENV_KEYS if k not in env]
    if missing:
        return None, f"env.json lacks {', '.join(missing)}"
    names = ["env.json", env["mesh"].get("file", "mesh.bin")] + sorted(set(env["layers"].values()))
    for n in names:
        if "/" in n or "\\" in n or n.startswith("."):
            return None, f"unexpected file name {n!r} in env.json"
        if not (arena_dir / n).is_file():
            return None, f"{n} is missing"
    if (arena_dir / names[1]).stat().st_size != env["mesh"].get("bytes", (arena_dir / names[1]).stat().st_size):
        return None, "mesh.bin size does not match env.mesh.bytes (arena is being rebuilt?)"
    return env, names


def plan(src: Path):
    arenas, skipped = {}, {}
    for d in sorted(p for p in src.iterdir() if p.is_dir() and not p.name.startswith(("_", "."))):
        env, names = runtime_files(d)
        if env is None:
            skipped[d.name] = names
            continue
        arenas[d.name] = {"env": env, "files": names, "dir": d}
    return arenas, skipped


def prop_slots(a: dict, prev: dict | None) -> dict:
    """arenas.<id>.props for index.json: floor slots for world props (prop_slots.py), keyed to the mesh they came from."""
    mesh_path = a["dir"] / a["env"]["mesh"].get("file", "mesh.bin")
    from prop_slots import RULES_VERSION, compute_prop_slots  # noqa: PLC0415 - numpy is imported only to compute
    key = sha(mesh_path)[:16]
    if prev and prev.get("mesh") == key and prev.get("rules") == RULES_VERSION and isinstance(prev.get("slots"), list):
        return prev                              # same mesh and rules: keep the slots (and any hand edits to them)
    return {"mesh": key, "rules": RULES_VERSION, "slots": compute_prop_slots(a["env"], mesh_path.read_bytes())["slots"]}


def build_index(arenas, out_dir: Path, existing: dict) -> dict:
    index = {"version": 1, "layout": existing.get("layout", "shoulder"), "arenas": {}, "nodes": {}}
    for aid, a in arenas.items():
        nodes = NODE_MAP.get(aid, [])
        row = {"name": a["env"].get("name", aid), "nodes": nodes, "bytes": sum((a["dir"] / n).stat().st_size for n in a["files"])}
        prev_row = existing.get("arenas", {}).get(aid) or {}
        prev_layout = prev_row.get("layout")
        if prev_layout:
            row["layout"] = prev_layout          # a hand-set per-arena layout survives a re-sync
        row["props"] = prop_slots(a, prev_row.get("props"))
        index["arenas"][aid] = row
        for n in nodes:
            index["nodes"][n] = aid
    index["nodes"] = dict(sorted(index["nodes"].items()))
    return index


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--src", type=Path, default=None)
    ap.add_argument("--out", type=Path, default=OUT_DIR)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--prune", action="store_true")
    ap.add_argument("--no-manifest", action="store_true")
    args = ap.parse_args()
    src = args.src or default_source()
    if not src.is_dir():
        print(f"arena source not found: {src}", file=sys.stderr)
        return 2
    arenas, skipped = plan(src)
    out = args.out
    index_path = out / "index.json"
    existing = json.loads(index_path.read_text()) if index_path.is_file() else {}
    index = build_index(arenas, out, existing)
    index_text = json.dumps(index, indent=1) + "\n"

    stale = []
    for aid, a in arenas.items():
        for n in a["files"]:
            s, d = a["dir"] / n, out / aid / n
            if not d.is_file() or d.stat().st_size != s.stat().st_size or sha(d) != sha(s):
                stale.append((s, d))
        for extra in sorted((out / aid).iterdir()) if (out / aid).is_dir() else []:
            if extra.name not in a["files"]:
                stale.append((None, extra))
    gone = sorted(p.name for p in out.iterdir() if p.is_dir() and p.name not in arenas) if out.is_dir() else []
    index_stale = not index_path.is_file() or index_path.read_text() != index_text

    for aid, why in skipped.items():
        print(f"skip {aid}: {why}")
    unmapped = [a for a in arenas if not NODE_MAP.get(a)]
    if unmapped:
        print(f"no node mapping (copied, not used by any node): {', '.join(unmapped)}")
    if args.check:
        for s, d in stale:
            print(f"out of date: {d.relative_to(REPO_ROOT) if d.is_relative_to(REPO_ROOT) else d}")
        if index_stale:
            print("out of date: index.json")
        for g in gone:
            print(f"in public/ but not in the source: {g} (re-run with --prune to delete)")
        print(f"{len(arenas)} arenas, {len(stale)} files out of date")
        return 1 if (stale or index_stale) else 0

    for s, d in stale:
        if s is None:
            d.unlink()
            continue
        d.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(s, d)
    if args.prune:
        for g in gone:
            shutil.rmtree(out / g)
    elif gone:
        print(f"left in place (not in the source; --prune deletes): {', '.join(gone)}")
        # they stay unmapped: index.json only lists arenas the source has
    out.mkdir(parents=True, exist_ok=True)
    if index_stale:
        index_path.write_text(index_text)
    total = sum(r["bytes"] for r in index["arenas"].values())
    print(f"{len(arenas)} arenas ({total / 1048576:.1f} MiB), {len([1 for s, _ in stale if s])} files copied, "
          f"{len(index['nodes'])} nodes mapped: " + ", ".join(f"{n}={a}" for n, a in index["nodes"].items()))
    if not args.no_manifest and out.resolve() == OUT_DIR.resolve() and (stale or index_stale or (args.prune and gone)):
        res = subprocess.run([sys.executable, str(REPO_ROOT / "tools" / "build_asset_manifest.py")], capture_output=True, text=True)
        print((res.stdout or res.stderr).strip().splitlines()[-1] if (res.stdout or res.stderr).strip() else "asset manifest rebuilt")
        if res.returncode != 0:
            return res.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
