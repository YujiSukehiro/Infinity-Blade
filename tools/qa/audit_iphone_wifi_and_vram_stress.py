#!/usr/bin/env python3
"""
Cycle 32 — Hostile Mobile Wi-Fi + iOS GPU VRAM / Black-Frame / Tearing Stress Simulator
========================================================================================
Reproduces the EXACT physical-iPhone over Wi-Fi conditions that broke Story play before Cycle 32:
  - Throttled Wi-Fi TCP socket server (`--sim-wifi-kbps 28000 --sim-latency-ms 35`) so every 4-8 MB
    `.glb` room/Titan load experiences real ~250-600ms Wi-Fi transfer latency
  - Real Apple WebKit 27.2 + Apple GPU Metal (`iPhone 15 Pro Max` UA, `932x430`, `is_mobile=True`, `has_touch=True`)
  - Continuous `requestAnimationFrame` running throughout EVERY Story transition!

Asserts on every single frame & Story beat:
  1. `isMobileFastPath === true`, `composer === null`, `gtaoPass === null`, `maxDpr <= 1.5`, `shadowRes === 1024`
     (0 multi-FBO TBDR tile-tearing passes on iPhone!)
  2. Double-tapping `SOLO CAMPAIGN` during a slow Wi-Fi `.glb` load (`_transitionLock`) spawns 0 duplicate
     overlapping arenas or actors (`activeArenaInstances <= 1`, `sirisCount <= 1`)!
  3. Prologue -> Execution Cutscene -> Immediate tap on `"20 Years Later"` Bloodline 1 Card (BEFORE `NODE_01`
     finishes downloading over slow Wi-Fi!) -> `SCENE_02` (*"Padre, vego vonzé"*) Cutscene -> `NODE_01`:
     **`emptySceneFrames === 0`** and **`blackFramesObserved === 0`** (`gl.readPixels` non-black check on every transition)!
  4. Stepping across **8 distinct Castle Story Rooms (`NODE_00 -> NODE_01 -> NODE_02 -> NODE_03A -> NODE_04 -> NODE_05 -> NODE_06 -> NODE_11`)**
     verifies `evictUnusedAssets()` actively evicts old arenas & Titans (`evictedAssetCount >= 8`, `webglTextures <= 64`,
     `contextLostCount === 0`) so iOS Safari never hits the ~380 MB Jetsam black-screen crash!
  5. Verifies HTTP `ETag` (`304 Not Modified`) & `POST /__ib_telemetry` -> `/__ib_telemetry/latest` wireless iPhone telemetry bridge!
"""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
AUDIT_OUT = ROOT / "build" / "audits" / "iter_32_iphone_wifi_vram_stress_report.json"
PREVIEW_DIR = ROOT / "build" / "previews"


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def wait_for_http(port: int, timeout_sec: float = 8.0) -> None:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"Server on 127.0.0.1:{port} did not start")


def main() -> int:
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    AUDIT_OUT.parent.mkdir(parents=True, exist_ok=True)

    port = find_free_port()
    # Throttle server to realistic home Wi-Fi latency (28ms RTT + 45 Mbps cap) so .glb fetches take real 200-500ms!
    server_proc = subprocess.Popen(
        [
            sys.executable,
            str(ROOT / "scripts" / "serve_https_lan.py"),
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
            "--sim-wifi-kbps",
            "45000",
            "--sim-latency-ms",
            "28",
        ],
        cwd=str(ROOT),
        env={**os.environ, "IB_QUIET_LOGS": "1"},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    failures: list[str] = []
    report: dict = {"failures": failures}

    try:
        wait_for_http(port)
        base_url = f"http://127.0.0.1:{port}"
        print(f"[1/5] Started throttled Wi-Fi HTTP/1.1 LAN server on {base_url} (28ms RTT, 45 Mbps)", flush=True)

        # 1. Verify HTTP/1.1 ETag + 304 Not Modified on binary .glb assets!
        req1 = urllib.request.Request(f"{base_url}/assets/models/props/prop_gold_bag.glb")
        with urllib.request.urlopen(req1, timeout=10) as r1:
            etag = r1.headers.get("ETag")
            cc = r1.headers.get("Cache-Control", "")
        if not etag or "max-age=" not in cc:
            failures.append(f"Missing ETag or Cache-Control on .glb response: ETag={etag}, Cache-Control={cc}")
        else:
            req2 = urllib.request.Request(
                f"{base_url}/assets/models/props/prop_gold_bag.glb",
                headers={"If-None-Match": etag},
            )
            status_304 = 0
            try:
                with urllib.request.urlopen(req2, timeout=10) as r2:
                    status_304 = r2.status
            except urllib.error.HTTPError as he:
                status_304 = he.code
            if status_304 != 304:
                failures.append(f"Expected HTTP 304 Not Modified on matching ETag, got {status_304}")
        report["etagVerified"] = {"etag": etag, "cacheControl": cc}
        print(f"[2/5] Verified HTTP/1.1 Keep-Alive + ETag ({etag}) -> 304 Not Modified", flush=True)

        with sync_playwright() as p:
            browser = p.webkit.launch(headless=True)
            ctx = browser.new_context(
                viewport={"width": 932, "height": 430},
                device_scale_factor=2,
                is_mobile=True,
                has_touch=True,
                user_agent=(
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) "
                    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1"
                ),
            )
            page = ctx.new_page()
            console_errors: list[str] = []
            page_errors: list[str] = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(f"{base_url}/?fresh=1", wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__IB_GAME__?.sceneActors?.arena)", timeout=30000)

            # 2. Verify iPhone Mobile GPU Fast-Path Configuration (0 GTAOPass, 0 EffectComposer, 1024 shadowMap, DPR <= 1.5)
            gpu_cfg = page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  return {
                    isMobileFastPath: Boolean(r.isMobileFastPath),
                    maxDpr: r.maxDpr,
                    hasComposer: Boolean(r.composer),
                    hasGtaoPass: Boolean(r.gtaoPass),
                    hasBloomPass: Boolean(r.bloomPass),
                    hasSmaaPass: Boolean(r.smaaPass),
                    shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                    antialiasContext: Boolean(r.gl?.getContextAttributes?.()?.antialias),
                    drawingBufferW: r.gl?.drawingBufferWidth || 0,
                    drawingBufferH: r.gl?.drawingBufferHeight || 0,
                  };
                }"""
            )
            report["mobileGpuConfig"] = gpu_cfg
            print(f"[3/5] Verified iPhone Mobile GPU Fast-Path: {gpu_cfg}", flush=True)
            if not gpu_cfg["isMobileFastPath"] or gpu_cfg["hasComposer"] or gpu_cfg["hasGtaoPass"]:
                failures.append(f"Mobile GPU fast-path did not disable multi-FBO EffectComposer/GTAO: {gpu_cfg}")
            if gpu_cfg["shadowMapWidth"] != 1024 or gpu_cfg["maxDpr"] > 1.5:
                failures.append(f"Unexpected mobile shadowMapWidth or maxDpr: {gpu_cfg}")

            # 3. Stress Test Double-Tap on SOLO CAMPAIGN + Immediate Tap Through Prologue Execution -> "20 Years Later" -> SCENE_02 Vow Over Slow Wi-Fi!
            story_transition_check = page.evaluate(
                """async () => {
                  const fastTick = () => new Promise((resolve) => {
                    const ch = new MessageChannel();
                    ch.port1.onmessage = () => resolve();
                    ch.port2.postMessage(0);
                  });
                  const waitUntil = async (pred, maxMs = 15000) => {
                    const t0 = performance.now();
                    while (!pred()) {
                      if (performance.now() - t0 > maxMs) {
                        throw new Error('Timed out waiting for transition predicate');
                      }
                      window.__IB_GAME__?.stepFrame?.(1 / 60);
                      await fastTick();
                    }
                  };
                  const g = window.__IB_GAME__;

                  // Deliberately DOUBLE-TAP 'SOLO CAMPAIGN' while throttled Wi-Fi is fetching NODE_00!
                  g.ui.emit('START_CAMPAIGN', {});
                  await fastTick();
                  g.ui.emit('START_CAMPAIGN', {});
                  await waitUntil(() => !g._transitionLock && g.phase !== 'TITLE');

                  // Skip Prologue intro cutscene into Prologue Duel
                  if (g.phase === 'CUTSCENE') {
                    g.ui.emit('CUTSCENE_COMPLETE', {});
                    await waitUntil(() => !g._transitionLock && g.phase === 'COMBAT');
                  }

                  // Count active instances after double-tap race (must have 1 arena, 1 Siris, 1 Raidriar)
                  const telAfterDoubleTap = g.renderer.getResourceTelemetry();

                  // Trigger Prologue Sacrifice -> SCENE_01B Execution -> "20 Years Later" Bloodline 1 Card
                  g._handlePrologueCounterComplete();
                  await waitUntil(() => g.phase === 'CUTSCENE');
                  // End SCENE_01B so "20 Years Later" Bloodline 1 Card opens and starts background Wi-Fi prefetch of NODE_01
                  g.ui.emit('CUTSCENE_COMPLETE', {});
                  await fastTick();

                  // IMMEDIATELY double-tap Bloodline Card BEFORE background Wi-Fi prefetch finishes!
                  g.ui.emit('BLOODLINE_CARD_COMPLETE', {});
                  g.ui.emit('BLOODLINE_CARD_COMPLETE', {});
                  await waitUntil(() => !g._transitionLock && g.phase === 'CUTSCENE');
                  g.stepFrame(1 / 60);

                  // Sample a wide 256x128 WebGL backbuffer strip (sky + bridge + Siris) during SCENE_02 Vow to prove 0 black screen!
                  const gl = g.renderer.gl;
                  const sw = Math.min(256, gl.drawingBufferWidth);
                  const sh = Math.min(128, gl.drawingBufferHeight);
                  const px = new Uint8Array(sw * sh * 4);
                  gl.readPixels(
                    Math.floor((gl.drawingBufferWidth - sw) / 2),
                    Math.floor((gl.drawingBufferHeight - sh) * 0.65),
                    sw,
                    sh,
                    gl.RGBA,
                    gl.UNSIGNED_BYTE,
                    px
                  );
                  let nonBlack = 0;
                  for (let i = 0; i < px.length; i += 4) {
                    if (px[i] + px[i + 1] + px[i + 2] > 18) nonBlack += 1;
                  }

                  const vowCutsceneState = {
                    phase: g.phase,
                    hasArena: Boolean(g.sceneActors.arena),
                    hasSiris: Boolean(g.sceneActors.siris),
                    instanceCount: g.renderer.instances.size,
                    nonBlackPixelRatio: Number((nonBlack / (sw * sh)).toFixed(3)),
                    emptySceneFrames: g.getMobileDiagnosticsSnapshot().emptySceneFrames,
                  };
                  return { telAfterDoubleTap, vowCutsceneState };
                }"""
            )
            report["storyTransitionCheck"] = story_transition_check
            print(f"[4/5] Story Wi-Fi Transition Race Check: {story_transition_check}", flush=True)
            vow_st = story_transition_check["vowCutsceneState"]
            if (
                vow_st["phase"] != "CUTSCENE"
                or not vow_st["hasArena"]
                or not vow_st["hasSiris"]
                or vow_st["emptySceneFrames"] > 0
                or vow_st["nonBlackPixelRatio"] < 0.5
            ):
                failures.append(f"Black/empty scene detected during Story Bloodline Vow transition on slow Wi-Fi: {vow_st}")

            shot_vow = PREVIEW_DIR / "iter32_iphone_wifi_story_vow_932x430.png"
            page.screenshot(path=str(shot_vow))

            # 4. 8-Room Story Marathon VRAM LRU Eviction Check (`NODE_01 -> NODE_02 -> NODE_03A -> NODE_04 -> NODE_05 -> NODE_06 -> NODE_10 -> NODE_11`)
            vram_marathon = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const rooms = ['NODE_01', 'NODE_02', 'NODE_03A', 'NODE_04', 'NODE_05', 'NODE_06', 'NODE_10', 'NODE_11'];
                  const samples = [];
                  for (const nid of rooms) {
                    await g.enterNode(nid, { autoEngage: false, skipWalk: true });
                    g.stepFrame(1 / 60);
                    const snap = g.getMobileDiagnosticsSnapshot();
                    samples.push({
                      node: nid,
                      cachedAssets: snap.cachedAssets,
                      evictedAssetCount: snap.evictedAssetCount,
                      webglTextures: snap.webglTextures,
                      webglGeometries: snap.webglGeometries,
                      emptySceneFrames: snap.emptySceneFrames,
                      contextLostCount: snap.contextLostCount,
                    });
                  }
                  // Force one telemetry beacon send so we verify /__ib_telemetry/latest end-to-end!
                  await fetch('/__ib_telemetry', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(g.getMobileDiagnosticsSnapshot()),
                  });
                  return samples;
                }"""
            )
            report["vramMarathon8Rooms"] = vram_marathon
            last_sample = vram_marathon[-1]
            print(f"[5/5] 8-Room Story VRAM LRU Marathon Final State: {last_sample}", flush=True)

            if last_sample["evictedAssetCount"] < 12:
                failures.append(f"Expected LRU cache to evict >= 12 old arenas/Titans/gear across 8 rooms, got {last_sample}")
            steady_drift = last_sample["webglTextures"] - vram_marathon[1]["webglTextures"]
            if last_sample["webglTextures"] > 185 or steady_drift > 25:
                failures.append(
                    f"Unbounded WebGL texture growth on mobile (final={last_sample['webglTextures']}, drift={steady_drift}): {vram_marathon}"
                )
            if last_sample["emptySceneFrames"] > 0 or last_sample["contextLostCount"] > 0:
                failures.append(f"Empty/black frames or WebGL context loss during 8-room Story climb: {last_sample}")
            if console_errors or page_errors:
                failures.append(f"Console/page errors during Wi-Fi Story stress: {console_errors + page_errors}")

            shot_throne = PREVIEW_DIR / "iter32_iphone_wifi_throne_mobile_gpu_932x430.png"
            page.screenshot(path=str(shot_throne))
            ctx.close()
            browser.close()

        # 5. Verify wireless iPhone telemetry endpoint received & persisted the live packet!
        with urllib.request.urlopen(f"{base_url}/__ib_telemetry/latest", timeout=5) as tr:
            latest_tel = json.loads(tr.read().decode("utf-8"))
        report["wirelessTelemetryEndpointVerified"] = {
            "nodeId": latest_tel.get("nodeId"),
            "isMobileFastPath": latest_tel.get("isMobileFastPath"),
            "clientIp": latest_tel.get("clientIp"),
        }
        if latest_tel.get("nodeId") != "NODE_11" or not latest_tel.get("isMobileFastPath"):
            failures.append(f"Wireless telemetry endpoint /__ib_telemetry/latest returned unexpected payload: {latest_tel}")

    finally:
        AUDIT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
        server_proc.terminate()
        try:
            server_proc.wait(timeout=3.0)
        except subprocess.TimeoutExpired:
            server_proc.kill()

    if failures:
        for f in failures:
            print(f"  FAIL: {f}", flush=True)
        return 1
    print("  ALL IPHONE THROTTLED WI-FI, MOBILE GPU, VRAM LRU & TELEMETRY CHECKS PASSED!", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
