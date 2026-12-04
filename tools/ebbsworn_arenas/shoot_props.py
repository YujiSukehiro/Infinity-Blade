#!/usr/bin/env python3
"""Headless WebKit check of world props (chest, gold, potion) in the projected-panorama arenas.

    <python with playwright> tools/ebbsworn_arenas/shoot_props.py [NODE_ID ...] [--mobile] [--out DIR]

Serves public/ on 127.0.0.1 (ephemeral port), boots the game, and for each node puts one pickup on every pickup anchor
of the node (so every slot is exercised), enters the node in exploration (no fight) and saves a screenshot plus
report.json: each prop's game position, its arena-frame position, whether that is on the floor plane, and whether it
projects inside the viewport from the exploration camera. Default nodes: those mapped in assets/arenas/index.json.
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


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.send_response(204)
        self.end_headers()


SEED_JS = """async (id) => {
  const g = window.ebGame || window.__EB_GAME__;
  const nodes = (await (await fetch('assets/data/castle_nodes.json')).json()).nodes;
  const n = nodes[id], run = g.slot.currentRun;
  run.spawnedPickupsByNode = run.spawnedPickupsByNode || {};
  run.spawnedPickupsByNode[id] = (n.pickupAnchors || []).map((a, i) => ({ anchorId: a.id, kind: i % 3 === 1 ? 'potion' : 'gold',
    position: a.position.slice(), goldAmount: 25, collected: false }));
  run.openedChests = (run.openedChests || []).filter((c) => !n.chest || c !== n.chest.id);
  await g.enterNode(id, { autoEngage: false, skipIntro: true, skipWalk: true });
  return true; }"""

INFO_JS = """() => { const g = window.ebGame || window.__EB_GAME__, r = g.renderer, a = r._panoArena;
  const cam = r.threeCamera; cam.updateMatrixWorld(); const v = new cam.position.constructor();
  return { phase: g.phase, pano: r.getPanoArenaTelemetry ? r.getPanoArenaTelemetry() : null,
    eye: Array.from(r.camera.eye), props: (g.sceneActors.worldProps || []).map((p) => {
      v.set(p.position[0], p.position[1] + 0.2, p.position[2]).project(cam);
      const ar = a && a.placement ? a.placement.toArena(p.position) : null;
      return { id: p.id, kind: p.kind, game: p.position.map((x) => +x.toFixed(3)), arena: ar && ar.map((x) => +x.toFixed(3)),
        onFloor: ar ? Math.abs(ar[1]) <= 0.3 : null, onScreen: Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 && v.z < 1,
        ndc: [+v.x.toFixed(3), +v.y.toFixed(3)] }; }) }; }"""


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("nodes", nargs="*")
    ap.add_argument("--mobile", action="store_true")
    ap.add_argument("--out", type=Path, default=ROOT / "build" / "previews" / "pano_props")
    a = ap.parse_args()
    from playwright.sync_api import sync_playwright
    index = json.loads((PUBLIC / "assets" / "arenas" / "index.json").read_text())
    nodes = a.nodes or list(index["nodes"])
    a.out.mkdir(parents=True, exist_ok=True)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(PUBLIC)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    q = "autostart=combat&nosw=1&skip_install=1&fresh=1&allow_portrait=1" + ("&mobile=1" if a.mobile else "&quality=desktop")
    tag = "_mobile" if a.mobile else ""
    report = {}
    try:
        with sync_playwright() as p:
            b = p.webkit.launch()
            vp = {"width": 932, "height": 430} if a.mobile else {"width": 1280, "height": 591}
            pg = b.new_page(viewport=vp, device_scale_factor=1)
            logs = []
            pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
            pg.on("pageerror", lambda e: logs.append(f"[pageerror] {e}"))
            pg.goto(f"http://127.0.0.1:{srv.server_address[1]}/?{q}", wait_until="domcontentloaded")
            pg.wait_for_function("() => { const g = window.ebGame || window.__EB_GAME__; return Boolean(g && g.sceneActors && g.sceneActors.arena && g.sceneActors.hero); }", timeout=120000)
            for node in nodes:
                logs.clear()
                pg.evaluate(SEED_JS, node)
                pg.wait_for_timeout(2500)
                info = pg.evaluate(INFO_JS)
                shot = a.out / f"{node}{tag}.png"
                pg.screenshot(path=str(shot))
                info["console"] = list(logs)
                report[node] = info
                props = info["props"]
                print(node, (info["pano"] or {}).get("id"), f"{sum(1 for x in props if x['onFloor'])}/{len(props)} on floor,",
                      f"{sum(1 for x in props if x['onScreen'])}/{len(props)} on screen", logs[:3], flush=True)
            b.close()
    finally:
        srv.shutdown()
    (a.out / f"report{tag}.json").write_text(json.dumps(report, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
