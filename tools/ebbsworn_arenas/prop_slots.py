#!/usr/bin/env python3
"""World-prop slots for a projected-panorama arena, found on the arena's own floor mesh.

    python3 tools/ebbsworn_arenas/prop_slots.py public/assets/arenas/<id> [--json]

A panorama arena replaces the old GLB room, so the climb nodes' pickup / chest anchors (castle_nodes.json, authored for
the GLB rooms) float or sink in it and can land behind a projected wall. This finds where props can stand instead:

  * walkable: a downward ray hits an opaque, upward-facing (ny > 0.9) triangle of the base mesh near the floor plane
    (y within -0.15 .. +0.30 m), and the whole footprint around it (r = 0.28 m small, 0.45 m large) is equally flat;
  * clean projection: nothing in the base mesh or the occluders lies between the capture point and the prop, so the
    pixels behind it are real floor and not a stretched matte edge;
  * seen from the safe volume: the slot is in front of env.safeCameraVolume, inside the view cone (half-angle 32
    degrees, 1.6 .. 5.5 m) of an eye on the volume's front face, so the exploration camera, which renderer.loadPanoArena
    clamps to that volume, sees every prop without leaving it, and a guided walk to it stays a short step forward.

Slots are in the arena's own frame (+X right, +Y up, forward -Z, metres). tools/ebbsworn_arenas/sync_arenas.py writes them to
public/assets/arenas/index.json as arenas.<id>.props = {"slots": [[x, y, z, large], ...]} (best first); the game
(arena_pano.js assignPanoPropSlots) maps them into its duel space and gives each prop the first slot that is clear of the
hero -> foe line and of the props already placed.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

FLOOR_Y_MIN, FLOOR_Y_MAX = -0.15, 0.30
MIN_FLOOR_NY = 0.90
FOOT_SMALL_M, FOOT_LARGE_M = 0.28, 0.45
FOOT_MAX_DY = 0.06
CONE_HALF_DEG = 32.0
CONE_MIN_M, CONE_MAX_M = 1.6, 5.5
EYE_Y_M = 1.6
GRID_M = 0.15
MAX_SLOTS = 10
SLOT_SEP_M = 0.9
PREFER_DIST_M = 3.9      # past the foe (who stands ~2 m out), so the exploration camera sees props above the HUD
RULES_VERSION = 2        # bump when the rules change; sync_arenas.py recomputes slots whose version differs


def _load(env: dict, mesh: bytes):
    import numpy as np  # noqa: PLC0415 - only this tool needs numpy

    M = env["mesh"]

    def arr(k, dt):
        r = M[k]
        return np.frombuffer(mesh, dtype=dt, count=r["count"], offset=r["offset"])

    fg = arr("fgPos", "<f4").reshape(-1, 3).astype(np.float64)
    occ = arr("occPos", "<f4").reshape(-1, 3).astype(np.float64)
    opq = arr("fgOpaqueIdx", "<u4").reshape(-1, 3)
    edg = arr("fgEdgeIdx", "<u4").reshape(-1, 3)
    occi = arr("occIdx", "<u4").reshape(-1, 3)
    floor_tris = fg[opq]                                          # (n, 3, 3)
    block_tris = np.concatenate([fg[opq], fg[edg], occ[occi]]) if len(occi) else np.concatenate([fg[opq], fg[edg]])
    return np, floor_tris, block_tris


def _ray_hits(np, tris, o, d):
    """Möller-Trumbore against every triangle: (t, triangle index) of hits with t > 0 (t in units of |d|)."""
    v0, v1, v2 = tris[:, 0], tris[:, 1], tris[:, 2]
    e1, e2 = v1 - v0, v2 - v0
    p = np.cross(d, e2)
    det = (e1 * p).sum(1)
    ok = np.abs(det) > 1e-12
    inv = np.where(ok, 1.0 / np.where(ok, det, 1.0), 0.0)
    s = o - v0
    u = (s * p).sum(1) * inv
    q = np.cross(s, e1)
    v = (q * d).sum(1) * inv
    t = (e2 * q).sum(1) * inv
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-6)
    idx = np.nonzero(hit)[0]
    return t[idx], idx


def compute_prop_slots(env: dict, mesh: bytes) -> dict:
    np, floor_tris, block_tris = _load(env, mesh)
    n = np.cross(floor_tris[:, 1] - floor_tris[:, 0], floor_tris[:, 2] - floor_tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    ny = np.abs(n[:, 1])
    # keep only near-floor triangles for the downward rays (fast, and walls cannot be "floor")
    near = (floor_tris[:, :, 1].min(1) < FLOOR_Y_MAX + 0.2) & (floor_tris[:, :, 1].max(1) > FLOOR_Y_MIN - 0.2)
    ft, fny = floor_tris[near], ny[near]
    cap = np.array(env["capturePoint"], dtype=np.float64)
    sv = env["safeCameraVolume"]
    eye = np.array([(sv["min"][0] + sv["max"][0]) / 2, EYE_Y_M, sv["min"][2]], dtype=np.float64)
    down = np.array([0.0, -1.0, 0.0])

    def floor_at(x, z):
        t, i = _ray_hits(np, ft, np.array([x, cap[1] + 0.5, z]), down)
        if len(t) == 0:
            return None
        k = int(np.argmin(t))
        y = cap[1] + 0.5 - t[k]
        return (y, float(fny[i[k]]))

    def visible(pt):
        d = pt - cap
        dist = float(np.linalg.norm(d))
        t, _ = _ray_hits(np, block_tris, cap, d / dist)
        return not len(t) or float(t.min()) >= dist * 0.92

    cands = []
    xs = np.arange(-3.0, 3.0 + 1e-6, GRID_M)
    zs = np.arange(sv["min"][2] - 0.3, sv["min"][2] - CONE_MAX_M - 1e-6, -GRID_M)
    for z in zs:
        for x in xs:
            dx, dz = x - eye[0], -(z - eye[2])
            dist = math.hypot(dx, dz)
            if not (CONE_MIN_M <= dist <= CONE_MAX_M) or abs(math.degrees(math.atan2(dx, dz))) > CONE_HALF_DEG:
                continue
            f = floor_at(x, z)
            if not f or not (FLOOR_Y_MIN <= f[0] <= FLOOR_Y_MAX) or f[1] < MIN_FLOOR_NY:
                continue
            y0 = f[0]

            def flat(r):
                for a in range(8):
                    g = floor_at(x + r * math.cos(a * math.pi / 4), z + r * math.sin(a * math.pi / 4))
                    if not g or abs(g[0] - y0) > FOOT_MAX_DY or g[1] < MIN_FLOOR_NY - 0.05:
                        return False
                return True

            if not flat(FOOT_SMALL_M):
                continue
            if not visible(np.array([x, y0 + 0.2, z])):
                continue
            large = flat(FOOT_LARGE_M) and visible(np.array([x, y0 + 0.6, z]))
            # prefer ~3.9 m out and 1.0 - 2.2 m to the side of the camera's line (props flank the duel, not on it)
            lat = abs(dx)
            score = -abs(dist - PREFER_DIST_M) - 0.8 * max(0.0, 1.0 - lat) - 0.4 * max(0.0, lat - 2.2) - 2.0 * abs(y0)
            cands.append((score, float(x), float(y0), float(z), bool(large)))
    cands.sort(key=lambda c: -c[0])
    slots = []
    for _, x, y, z, large in cands:
        if all(math.hypot(x - s[0], z - s[2]) >= SLOT_SEP_M for s in slots):
            slots.append([round(x, 3), round(y, 3), round(z, 3), large])
        if len(slots) >= MAX_SLOTS:
            break
    return {"slots": slots, "candidates": len(cands)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("arena_dir", type=Path)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    env = json.loads((a.arena_dir / "env.json").read_text())
    res = compute_prop_slots(env, (a.arena_dir / env["mesh"]["file"]).read_bytes())
    if a.json:
        print(json.dumps(res))
    else:
        print(f"{a.arena_dir.name}: {len(res['slots'])} slots from {res['candidates']} walkable, visible candidates")
        for s in res["slots"]:
            print(f"  x {s[0]:6.2f}  y {s[1]:5.2f}  z {s[2]:6.2f}  {'large' if s[3] else 'small'}")
    return 0 if res["slots"] else 1


if __name__ == "__main__":
    sys.exit(main())
