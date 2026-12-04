#!/usr/bin/env python3
"""Headless WebKit check of the projected-panorama arenas inside the shipping game.

    <python with playwright> tools/ebbsworn_arenas/shoot_game_arenas.py [NODE_ID ...] [--mobile] [--glb] [--layout duel]
                                                                         [--out DIR] [--settle SEC]

Serves public/, boots the game with ?autostart=combat (no service worker, no install step), enters each node with a duel
engaged and saves a screenshot per node plus report.json (panorama telemetry, console errors, page errors).
Default nodes: every node public/assets/arenas/index.json maps to an arena. report.json also carries frame timing,
draw calls, triangles and the number of visible skinned meshes (two characters) per node. --glb forces the old GLB arenas (?pano=0)
for an A/B. --mobile selects the phone fast path (`_m` textures, 512 px cube faces, no GTAO/SMAA).
CPU / WebKit only. Needs `playwright` with WebKit installed (the main checkout's .venv has it).
"""
import argparse
import functools
import http.server
import json
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "public"


# Frame timing over N seconds (requestAnimationFrame deltas) plus draw calls / triangles of the last frame and the
# number of skinned characters drawn. Headless WebKit renders WebGL on the CPU: absolute fps is not a device number.
PERF_JS = """(sec) => new Promise((res) => { const g = window.ebGame || window.__EB_GAME__, r = g.renderer, t = [];
  let last = performance.now(); const end = last + sec * 1000;
  const step = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(step); else {
    t.shift(); t.sort((x, y) => x - y); const mean = t.reduce((x, y) => x + y, 0) / Math.max(1, t.length);
    let skinned = 0; r.threeScene && r.threeScene.traverse((o) => { if (o.isSkinnedMesh && o.visible) skinned++; });
    // one whole frame's draws (shadow map + scene + post passes): stop the per-render auto reset for two frames
    const ri = r.threeRenderer && r.threeRenderer.info;
    if (!ri) { res({ frames: t.length, meanMs: +mean.toFixed(1) }); return; }
    ri.autoReset = false;
    requestAnimationFrame(() => { ri.reset(); requestAnimationFrame(() => { setTimeout(() => {
      const info = { calls: ri.render.calls, triangles: ri.render.triangles }; ri.autoReset = true;
    res({ frames: t.length, meanMs: +mean.toFixed(1), p95Ms: +(t[Math.floor(t.length * 0.95)] || 0).toFixed(1), fps: +(1000 / mean).toFixed(1),
          drawCalls: info.calls ?? null, triangles: info.triangles ?? null, skinnedMeshesVisible: skinned,
          hero: Boolean(g.sceneActors.hero), foe: Boolean(g.sceneActors.foe || g.sceneActors.enemy) }); }, 0); }); }); } };
  requestAnimationFrame(step); })"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):  # the game posts telemetry to its dev server; swallow it
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.send_response(204)
        self.end_headers()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("nodes", nargs="*")
    ap.add_argument("--mobile", action="store_true")
    ap.add_argument("--glb", action="store_true")
    ap.add_argument("--layout", choices=("shoulder", "duel"), default=None)
    ap.add_argument("--out", type=Path, default=ROOT / "build" / "previews" / "pano_arenas_in_game")
    ap.add_argument("--settle", type=float, default=3.0)
    ap.add_argument("--extra", default="")
    ap.add_argument("--perf-sec", type=float, default=3.0, help="seconds of frame timing per node")
    ap.add_argument("--hold", action="store_true", help="freeze the duel's fight logic once it starts (no foe attacks), so a "
                    "level-1 test hero is not killed by a late-game boss before the shot; rendering and idles keep running")
    a = ap.parse_args()
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("playwright is not installed in this python", file=sys.stderr)
        return 2
    index = json.loads((PUBLIC / "assets" / "arenas" / "index.json").read_text())
    nodes = a.nodes or list(index["nodes"])
    a.out.mkdir(parents=True, exist_ok=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(PUBLIC)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    q = "autostart=combat&nosw=1&skip_install=1&fresh=1&allow_portrait=1"
    q += "&mobile=1" if a.mobile else "&quality=desktop"
    if a.glb:
        q += "&pano=0"
    if a.layout:
        q += f"&panoLayout={a.layout}"
    if a.extra:
        q += f"&{a.extra}"
    tag = ("_mobile" if a.mobile else "") + ("_glb" if a.glb else "") + (f"_{a.layout}" if a.layout else "")
    report = {"query": q, "nodes": {}}
    with sync_playwright() as p:
        b = p.webkit.launch()
        vp = {"width": 932, "height": 430} if a.mobile else {"width": 1280, "height": 591}
        pg = b.new_page(viewport=vp, device_scale_factor=2 if a.mobile else 1)
        logs = []
        pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
        pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
        pg.goto(f"http://127.0.0.1:{srv.server_address[1]}/?{q}", wait_until="domcontentloaded")
        pg.wait_for_function("() => Boolean(window.ebGame || window.__EB_GAME__)", timeout=30000)
        pg.wait_for_function("() => { const g = window.ebGame || window.__EB_GAME__; return Boolean(g.sceneActors && g.sceneActors.arena && g.sceneActors.hero); }", timeout=60000)
        for node in nodes:
            logs.clear()
            err = None
            try:
                pg.evaluate("(a) => { const g = window.ebGame || window.__EB_GAME__; return g.enterNode(a.id, { autoEngage: true, skipIntro: true }).then(() => { if (a.hold) g.combatPaused = true; if (a.hold && g.slot) g.slot.currentHP = g.slot.maxHP; return true; }); }", {"id": node, "hold": a.hold})
            except Exception as exc:  # noqa: BLE001 - reported, the run goes on
                err = str(exc)
            pg.wait_for_timeout(int(a.settle * 1000))
            perf = pg.evaluate(PERF_JS, a.perf_sec)
            info = pg.evaluate("""() => { const g = window.ebGame || window.__EB_GAME__; const r = g.renderer;
                return { pano: r.getPanoArenaTelemetry ? r.getPanoArenaTelemetry() : null, phase: g.phase, node: g.slot && g.slot.currentNodeId,
                         arena: g.sceneActors && g.sceneActors.arena ? { isPanoArena: Boolean(g.sceneActors.arena.isPanoArena), url: g.sceneActors.arena.url || null } : null,
                         mobileFastPath: Boolean(r.isMobileFastPath), calls: r.threeRenderer ? r.threeRenderer.info.render.calls : null,
                         eye: Array.from(r.camera.eye), target: Array.from(r.camera.target) }; }""")
            shot = a.out / f"{node}{tag}.png"
            pg.screenshot(path=str(shot))
            report["nodes"][node] = {"info": info, "perf": perf, "enterError": err, "console": list(logs), "shot": shot.name}
            print(node, json.dumps(info), json.dumps(perf), "ERR" if (err or logs) else "ok", (err or "")[:200], logs[:4], flush=True)
        b.close()
    (a.out / f"report{tag}.json").write_text(json.dumps(report, indent=1))
    bad = [n for n, r in report["nodes"].items() if r["enterError"] or any(l.startswith(("[error]", "[pageerror]")) for l in r["console"])]
    print(f"{len(nodes)} nodes, {len(bad)} with errors: {bad}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
