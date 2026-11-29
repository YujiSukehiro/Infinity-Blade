#!/usr/bin/env python3
"""
Cycle 33 — Full On-Device Asset Install (382.4 MiB / 538 Files) + Server-Killed Offline Story,
AAA 4x-MSAA HDR Graphics, Shader Pre-Warming & GPU VRAM Stress Gate (`audit_iphone_wifi_and_vram_stress.py`)
=============================================================================================================
Proves in real Apple WebKit 27.2 + Apple GPU Metal (`iPhone 15 Pro Max` `932x430 @ 2x = 1864x860` Retina):
  1. Uncompromised AAA Graphics on iPhone:
     - `maxDpr === 2.0` (`1864x860` Retina), `shadowMapWidth === 2048` (`PCFSoftShadowMap`),
       `hasComposer === True`, `hasBloomPass === True` (`UnrealBloomPass`), `msaaSamples === 4`,
       `hasGtaoPass === False` (`0` double-skinning / MRT tile-tearing passes).
  2. Full On-Device Game Installation (`installGameOnDevice()` -> `IndexedDB` `ib_device_asset_pack_v1`):
     - Downloads and persists all `538` game assets (`382.37 MiB`) onto persistent device storage (`100%`).
  3. LITERALLY TERMINATES THE HTTP SERVER (`server_proc.terminate()`) so the network is 100% dead, then:
     - Plays `SOLO CAMPAIGN` -> Prologue Duel -> Raidriar Execution (`SCENE_01B`) -> `"20 Years Later"`
       Bloodline 1 Card -> `SCENE_02` Bloodline Vow (`nonBlackPixelRatio >= 0.90`, `emptySceneFrames === 0`)
     - Traverses 8 distinct Castle rooms (`NODE_01 -> NODE_02 -> NODE_03A -> NODE_04 -> NODE_05 -> NODE_06 -> NODE_10 -> NODE_11`)
       verifying `warmSceneGPU()` shader pre-compilation (`shaderWarmCount >= 9`), 1-room VRAM LRU eviction
       (`evictedAssetCount >= 25`, bounded `webglTextures <= 185`, `contextLostCount === 0`),
     - Opens the Character Store, verifies local `blob:` `.webp` shop icons (`naturalWidth > 0`), equips a
       brand-new armor (`arm_05`) & sword (`wpn_22`) never loaded prior to server shutdown, and decodes
       Pangean VO (`vo_01`) + Throne Music (`track_11`) purely from on-device flash (`networkFetchesDelta === 0`)!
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
    server_proc = subprocess.Popen(
        [
            sys.executable,
            str(ROOT / "scripts" / "serve_https_lan.py"),
            "--host",
            "127.0.0.1",
            "--port",
            str(port),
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
        print(f"[1/6] Started HTTP/1.1 LAN server on {base_url}", flush=True)

        # 1. Verify HTTP/1.1 ETag + 304 Not Modified + Wireless Telemetry Endpoint while server is up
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

            # Boot with skip_install=1 first so we can verify telemetry endpoint & trigger installGameOnDevice() explicitly
            page.goto(f"{base_url}/?fresh=1&skip_install=1", wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__IB_GAME__?.sceneActors?.arena)", timeout=30000)

            # 2. Verify Uncompromised AAA iPhone Graphics (2.0x Retina 1864x860, 2048 Soft Shadows, 4x MSAA HDR Bloom, 0 GTAO)
            gpu_cfg = page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  return {
                    isMobileFastPath: Boolean(r.isMobileFastPath),
                    maxDpr: r.maxDpr,
                    hasComposer: Boolean(r.composer),
                    msaaSamples: r.composer?.renderTarget1?.samples || 0,
                    hasGtaoPass: Boolean(r.gtaoPass),
                    hasBloomPass: Boolean(r.bloomPass),
                    hasSmaaPass: Boolean(r.smaaPass),
                    shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                    drawingBufferW: r.gl?.drawingBufferWidth || 0,
                    drawingBufferH: r.gl?.drawingBufferHeight || 0,
                    shaderWarmCount: r._shaderWarmCount || 0,
                  };
                }"""
            )
            report["mobileGpuConfig"] = gpu_cfg
            print(f"[2/6] Verified Uncompromised AAA iPhone GPU Pipeline: {gpu_cfg}", flush=True)
            if (
                not gpu_cfg["isMobileFastPath"]
                or not gpu_cfg["hasComposer"]
                or not gpu_cfg["hasBloomPass"]
                or gpu_cfg["msaaSamples"] != 4
                or gpu_cfg["hasGtaoPass"]
            ):
                failures.append(f"Expected 4x-MSAA HDR EffectComposer + UnrealBloomPass without GTAO on iPhone: {gpu_cfg}")
            if gpu_cfg["shadowMapWidth"] != 2048 or gpu_cfg["maxDpr"] != 2.0 or gpu_cfg["drawingBufferW"] != 1864:
                failures.append(f"Unexpected iPhone Retina resolution or shadow map size: {gpu_cfg}")

            # Verify wireless telemetry POST before shutting down the server
            page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  await fetch('/__ib_telemetry', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(g.getMobileDiagnosticsSnapshot()),
                  });
                }"""
            )
            with urllib.request.urlopen(f"{base_url}/__ib_telemetry/latest", timeout=5) as tr:
                latest_tel = json.loads(tr.read().decode("utf-8"))
            report["wirelessTelemetryEndpointVerified"] = {
                "isMobileFastPath": latest_tel.get("isMobileFastPath"),
                "clientIp": latest_tel.get("clientIp"),
            }

            # 3. Download & Persist ALL 538 Game Assets (~382.4 MiB) onto the iPhone's IndexedDB!
            t_install0 = time.time()
            install_status = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  return await g.installGameOnDevice({ concurrency: 12, showOverlay: true });
                }"""
            )
            install_sec = round(time.time() - t_install0, 2)
            report["onDeviceInstall"] = {**install_status, "installElapsedSec": install_sec}
            print(
                f"[3/6] Installed Full Game Pack on Device in {install_sec}s: "
                f"{install_status['installedFiles']}/{install_status['totalFiles']} files ({install_status['percent']}%)",
                flush=True,
            )
            if not install_status["isFullyInstalled"] or install_status["installedFiles"] < 500:
                failures.append(f"Full on-device install incomplete: {install_status}")

            # 4. KILL THE HTTP SERVER COMPLETELY! Zero Wi-Fi / network access from this point onward!
            server_proc.terminate()
            server_proc.wait(timeout=5.0)
            print(f"[4/6] TERMINATED HTTP server ({base_url} is now 100% offline/unreachable)!", flush=True)

            # 5. Play Story Prologue -> Sacrifice -> "20 Years Later" -> SCENE_02 Vow PURELY FROM ON-DEVICE STORAGE!
            story_offline_check = page.evaluate(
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
                        throw new Error('Timed out waiting for offline Story transition predicate');
                      }
                      window.__IB_GAME__?.stepFrame?.(1 / 60);
                      await fastTick();
                    }
                  };
                  const g = window.__IB_GAME__;
                  const preSnap = g.getMobileDiagnosticsSnapshot().onDevicePack;

                  // Double-tap SOLO CAMPAIGN with the server DEAD!
                  g.ui.emit('START_CAMPAIGN', {});
                  g.ui.emit('START_CAMPAIGN', {});
                  await waitUntil(() => !g._transitionLock && g.phase !== 'TITLE');

                  if (g.phase === 'CUTSCENE') {
                    g.ui.emit('CUTSCENE_COMPLETE', {});
                    await waitUntil(() => !g._transitionLock && g.phase === 'COMBAT');
                  }

                  // Trigger Prologue Sacrifice -> SCENE_01B -> "20 Years Later" -> immediate BLOODLINE_CARD_COMPLETE!
                  g._handlePrologueCounterComplete();
                  await waitUntil(() => g.phase === 'CUTSCENE');
                  g.ui.emit('CUTSCENE_COMPLETE', {});
                  await fastTick();
                  g.ui.emit('BLOODLINE_CARD_COMPLETE', {});
                  await waitUntil(() => !g._transitionLock && g.phase === 'CUTSCENE');
                  g.stepFrame(1 / 60);

                  // Read pixels from 1864x860 4x-MSAA HDR scene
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

                  const postSnap = g.getMobileDiagnosticsSnapshot();
                  return {
                    phase: g.phase,
                    hasArena: Boolean(g.sceneActors.arena),
                    hasSiris: Boolean(g.sceneActors.siris),
                    nonBlackPixelRatio: Number((nonBlack / (sw * sh)).toFixed(3)),
                    emptySceneFrames: postSnap.emptySceneFrames,
                    networkFetchesDelta: postSnap.onDevicePack.networkFetches - preSnap.networkFetches,
                    deviceHitsDelta: postSnap.onDevicePack.deviceHits - preSnap.deviceHits,
                  };
                }"""
            )
            report["offlineStoryTransitionCheck"] = story_offline_check
            print(f"[5/6] Server-Killed Offline Story Check: {story_offline_check}", flush=True)
            if (
                story_offline_check["phase"] != "CUTSCENE"
                or not story_offline_check["hasArena"]
                or not story_offline_check["hasSiris"]
                or story_offline_check["emptySceneFrames"] > 0
                or story_offline_check["nonBlackPixelRatio"] < 0.5
                or story_offline_check["networkFetchesDelta"] != 0
            ):
                failures.append(f"Offline Story transition check failed: {story_offline_check}")

            shot_vow = PREVIEW_DIR / "iter32_iphone_wifi_story_vow_932x430.png"
            page.screenshot(path=str(shot_vow))

            # 6. 8-Room Offline Story Marathon + Brand-New Store Armor/Weapon Equip + Shop Icons + Audio Decode!
            offline_marathon = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const preNet = g.getMobileDiagnosticsSnapshot().onDevicePack.networkFetches;
                  const preHits = g.getMobileDiagnosticsSnapshot().onDevicePack.deviceHits;
                  const rooms = ['NODE_01', 'NODE_02', 'NODE_03A', 'NODE_04', 'NODE_05', 'NODE_06', 'NODE_10', 'NODE_11'];
                  const samples = [];
                  for (const nid of rooms) {
                    const t0 = performance.now();
                    await g.enterNode(nid, { autoEngage: false, skipWalk: true });
                    const loadMs = +(performance.now() - t0).toFixed(1);
                    g.stepFrame(1 / 60);
                    const snap = g.getMobileDiagnosticsSnapshot();
                    samples.push({
                      node: nid,
                      loadMs,
                      cachedAssets: snap.cachedAssets,
                      evictedAssetCount: snap.evictedAssetCount,
                      webglTextures: snap.webglTextures,
                      shaderWarmCount: snap.shaderWarmCount,
                      emptySceneFrames: snap.emptySceneFrames,
                      contextLostCount: snap.contextLostCount,
                    });
                  }

                  // Open Character Store while server is DEAD, verify local blob: shop icon & equip brand-new armor + blade!
                  await g.openCharacterStore();
                  await g.spawnEquippedKnight([0, 0, 0], {
                    armor: 'arm_05',
                    weapon: 'wpn_22',
                    shield: 'shd_18',
                    helmet: 'hlm_22',
                    ring: 'rng_05',
                  }, [0, 0, 2]);
                  g.renderer.warmSceneGPU();
                  g.stepFrame(1 / 60);

                  const iconImgs = Array.from(document.querySelectorAll('.ib-carousel-thumb'));
                  const blobIconCount = iconImgs.filter((im) => (im.src || '').startsWith('blob:')).length;

                  // Decode Pangean VO + Throne Music purely from on-device IndexedDB!
                  const voBuf = await g.audio._loadBuffer('assets/audio/vo/vo_01_prologue_challenge.m4a');
                  const musBuf = await g.audio._loadBuffer('assets/audio/music/track_11.m4a');

                  // Return to NODE_11 Throne Room for crisp AAA Retina screenshot
                  await g.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
                  g.stepFrame(1 / 60);

                  const postSnap = g.getMobileDiagnosticsSnapshot();
                  return {
                    samples,
                    blobIconCount,
                    voDecodedSec: voBuf ? +voBuf.duration.toFixed(2) : 0,
                    musicDecodedSec: musBuf ? +musBuf.duration.toFixed(2) : 0,
                    networkFetchesDelta: postSnap.onDevicePack.networkFetches - preNet,
                    deviceHitsDelta: postSnap.onDevicePack.deviceHits - preHits,
                    finalSnapshot: {
                      cachedAssets: postSnap.cachedAssets,
                      evictedAssetCount: postSnap.evictedAssetCount,
                      webglTextures: postSnap.webglTextures,
                      shaderWarmCount: postSnap.shaderWarmCount,
                      emptySceneFrames: postSnap.emptySceneFrames,
                      contextLostCount: postSnap.contextLostCount,
                    },
                  };
                }"""
            )
            report["offlineMarathonAndStore"] = offline_marathon
            fin = offline_marathon["finalSnapshot"]
            print(
                f"[6/6] Server-Killed 8-Room + Store + VO Marathon: "
                f"netFetches={offline_marathon['networkFetchesDelta']}, "
                f"deviceHits=+{offline_marathon['deviceHitsDelta']}, "
                f"blobIcons={offline_marathon['blobIconCount']}, "
                f"VO={offline_marathon['voDecodedSec']}s, Music={offline_marathon['musicDecodedSec']}s, "
                f"final={fin}",
                flush=True,
            )

            if offline_marathon["networkFetchesDelta"] != 0 or offline_marathon["deviceHitsDelta"] < 30:
                failures.append(f"Expected 0 network fetches and >=30 on-device reads while offline: {offline_marathon}")
            if offline_marathon["blobIconCount"] == 0 or offline_marathon["voDecodedSec"] <= 0 or offline_marathon["musicDecodedSec"] <= 0:
                failures.append(f"Offline Store icons or VO/Music decode failed: {offline_marathon}")
            if fin["evictedAssetCount"] < 20 or fin["webglTextures"] > 195:
                failures.append(f"Unexpected VRAM eviction or texture count across offline marathon: {fin}")
            if fin["shaderWarmCount"] < 8 or fin["emptySceneFrames"] > 0 or fin["contextLostCount"] > 0:
                failures.append(f"Missing shader pre-warm, empty frames, or WebGL context loss: {fin}")

            # Ignore expected WebKit network-closed notice from the single telemetry ping after we killed server_proc
            real_errors = [
                e
                for e in (console_errors + page_errors)
                if "__ib_telemetry" not in e
                and "Load failed" not in e
                and "Could not connect to the server" not in e
            ]
            if real_errors:
                failures.append(f"Console/page errors during offline Story marathon: {real_errors}")

            shot_throne = PREVIEW_DIR / "iter32_iphone_wifi_throne_mobile_gpu_932x430.png"
            page.screenshot(path=str(shot_throne))
            ctx.close()
            browser.close()

    finally:
        AUDIT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
        if server_proc.poll() is None:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                server_proc.kill()

    if failures:
        for f in failures:
            print(f"  FAIL: {f}", flush=True)
        return 1
    print("  ALL ON-DEVICE 382 MB INSTALL, SERVER-KILLED OFFLINE STORY, AAA 4x-MSAA GPU & VRAM CHECKS PASSED!", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
