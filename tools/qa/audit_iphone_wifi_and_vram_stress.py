#!/usr/bin/env python3
"""
Cycle 34 — Physical iPhone iOS 18.7 HTTPS Service Worker (`v35`), Hard `<= 135 MB` GPU + Image RAM Budget,
Live Portrait <-> Landscape Thrash, Forced `WEBGL_lose_context` Recovery & `30s` Blackhole Cellular Reload Gate
(`tools/qa/audit_iphone_wifi_and_vram_stress.py`)
===============================================================================================================
Closes every blind spot in real Apple WebKit + Metal (`iPhone 15 Pro Max`, `932x430 @ 3x`, `iOS 18.7` UA):
  - Gate 1: Local HTTPS (`https://127.0.0.1:<https_port>`) WITH `sw.js` (`v35`) ENABLED, `538`-file (`382.4 MiB`)
            install into `ib_device_asset_pack_v1`, and `pinnedBlobCount === 0`.
  - Gate 2: Hard mathematical GPU + Image RAM byte budget (`totalMB <= 135.0` & `totalDecimalMB <= 135.0`) across
            `Title -> Prologue -> Bloodline Vow (SCENE_02) -> NODE_01 -> Character Store -> NODE_11 -> Combat`,
            with `cpuImageBitmapBytes === 0` after `warmSceneGPU()`, `shadowMapWidth === 2048`,
            `hasComposer === True`, `hasBloomPass === True`, `msaaSamples === 0`, `maxRenderPixels <= 1_250_000`,
            and global `PBRTexturePool` deduplication (`totalPoolRefs > pooledUniqueTextures`).
  - Gate 3: Live Orientation Thrash (`Portrait 430x932 @ 3x -> Landscape 932x430 @ 3x -> Portrait -> Landscape`)
            verifying `.ib-portrait-guard` (`"ROTATE DEVICE TO LANDSCAPE"`), paused portrait FBOs, `0` context
            losses, `0` black frames (`nonBlackPixelRatio >= 0.70`), and peak `totalMB <= 135.0`.
  - Gate 4: Forced hardware `WEBGL_lose_context.loseContext()` -> `restoreContext()` mid-Story (`EXPLORATION`
            `NODE_11`) AND mid-`COMBAT` (`NODE_11` Raidriar duel), recovering in `< 1.5s` with `0` black frames
            (`nonBlackPixelRatio >= 0.65`, `meanLum > 0.03`) and intact `siris` + `titan` + `arena` + HUD!
  - Gate 5: Hanging `30s` TLS Blackhole Cellular Socket Server on the exact same `<https_port>` after killing
            `serve_https_lan.py` — full cold `page.reload()` -> Title -> Solo Campaign Story transition + `206`
            `.m4a` VO/Music decode completing in `< 3.0s` (`0` hung requests, `0` black frames)!
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
AUDIT_OUT = ROOT / "build" / "audits" / "iter_32_iphone_wifi_vram_stress_report.json"
TELEMETRY_LOG_PATH = ROOT / "build" / "audits" / "live_iphone_telemetry.jsonl"
PREVIEW_DIR = ROOT / "build" / "previews"
STRESS_SHOT_DIR = ROOT / "build" / "audits" / "webkit_iphone_stress"
ASSET_MANIFEST_PATH = ROOT / "public" / "assets" / "asset_manifest.json"
CERT_DIR = ROOT / "build" / "tls"

IPHONE_15_PRO_MAX_IOS_18_7_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) "
    "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1"
)


def find_two_free_ports() -> tuple[int, int]:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s1, socket.socket(
        socket.AF_INET, socket.SOCK_STREAM
    ) as s2:
        s1.bind(("127.0.0.1", 0))
        s2.bind(("127.0.0.1", 0))
        return int(s1.getsockname()[1]), int(s2.getsockname()[1])


def wait_for_https(port: int, timeout_sec: float = 10.0) -> None:
    unverified_ctx = ssl._create_unverified_context()
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.6) as raw_sock:
                with unverified_ctx.wrap_socket(raw_sock, server_hostname="127.0.0.1"):
                    return
        except OSError:
            time.sleep(0.1)
    raise RuntimeError(f"HTTPS server on https://127.0.0.1:{port} did not become ready within {timeout_sec}s")


class HangingTlsBlackholeServer:
    """
    Binds to `127.0.0.1:<port>` with the exact self-signed TLS cert (`lan_cert.pem` / `lan_key.pem`),
    accepts incoming TLS/TCP connections, reads client HTTP request headers, and stalls for `stall_sec`
    (default `30.0s`) without writing any response bytes — simulating a dead cellular blackhole socket.
    """

    def __init__(self, host: str, port: int, cert_file: Path, key_file: Path, stall_sec: float = 30.0) -> None:
        self.host = host
        self.port = port
        self.stall_sec = stall_sec
        self.accepted_connections = 0
        self.tls_handshakes = 0
        self.requests_seen: list[str] = []
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._ssl_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self._ssl_ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self._sock.bind((self.host, self.port))
        self._sock.listen(64)
        self._sock.settimeout(0.2)
        self._thread = threading.Thread(target=self._accept_loop, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def _handle_client(self, raw_conn: socket.socket) -> None:
        with self._lock:
            self.accepted_connections += 1
        tls_conn: ssl.SSLSocket | None = None
        try:
            raw_conn.settimeout(2.0)
            tls_conn = self._ssl_ctx.wrap_socket(raw_conn, server_side=True)
            with self._lock:
                self.tls_handshakes += 1
            tls_conn.settimeout(0.4)
            try:
                head = tls_conn.recv(4096)
                if head:
                    first_line = head.decode("latin1", errors="replace").splitlines()[0][:120]
                    with self._lock:
                        if len(self.requests_seen) < 20:
                            self.requests_seen.append(first_line)
            except OSError:
                pass
            # Stall silently for 30s (or until test shuts down) without sending a single HTTP byte!
            self._stop_event.wait(self.stall_sec)
        except OSError:
            pass
        finally:
            for c in (tls_conn, raw_conn):
                if c is not None:
                    try:
                        c.close()
                    except OSError:
                        pass

    def _accept_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                conn, _addr = self._sock.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            threading.Thread(target=self._handle_client, args=(conn,), daemon=True).start()

    def stop(self) -> None:
        self._stop_event.set()
        try:
            self._sock.close()
        except OSError:
            pass
        self._thread.join(timeout=2.0)


SAMPLE_FRAMEBUFFER_INIT_SCRIPT = r"""
(() => {
window.__ibSampleFramebuffer = () => {
  const g = window.__IB_GAME__;
  const r = g?.renderer;
  const gl = r?.gl;
  if (!gl) return { hasGL: false, nonBlackPixelRatio: 0, meanLum: 0, stdLum: 0 };
  // Render TWO consecutive frames so any EffectComposer read/write swap bug is immediately caught!
  r.renderFrame(1 / 60);
  r.renderFrame(1 / 60);
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  const gxCount = 32;
  const gyCount = 16;
  const px = new Uint8Array(4);
  let nonBlack = 0;
  let sumLum = 0;
  let sumLumSq = 0;
  const total = gxCount * gyCount;
  for (let gy = 0; gy < gyCount; gy++) {
    for (let gx = 0; gx < gxCount; gx++) {
      const sx = Math.min(w - 1, Math.floor(((gx + 0.5) / gxCount) * w));
      const sy = Math.min(h - 1, Math.floor(((gy + 0.5) / gyCount) * h));
      gl.readPixels(sx, sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const lum = (0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2]) / 255.0;
      if (px[0] > 2 || px[1] > 2 || px[2] > 2) nonBlack += 1;
      sumLum += lum;
      sumLumSq += lum * lum;
    }
  }
  const mean = sumLum / total;
  const std = Math.sqrt(Math.max(0, sumLumSq / total - mean * mean));
  return {
    hasGL: true,
    drawingBufferW: w,
    drawingBufferH: h,
    composerReadW: r.composer?.readBuffer?.width || 0,
    composerReadDepth: Boolean(r.composer?.readBuffer?.depthBuffer),
    nonBlackPixelRatio: Number((nonBlack / total).toFixed(4)),
    meanLum: Number(mean.toFixed(4)),
    stdLum: Number(std.toFixed(4)),
  };
};
window.__ibMeasureCanvasWhiteout = () => {
  const g = window.__IB_GAME__;
  const gl = g?.renderer?.gl;
  if (!gl) return { hasGL: false, clippedWhitePixelRatio: 1.0 };
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  const gxCount = 64;
  const gyCount = 32;
  const px = new Uint8Array(4);
  let clippedWhite = 0;
  const total = gxCount * gyCount;
  for (let gy = 0; gy < gyCount; gy += 1) {
    for (let gx = 0; gx < gxCount; gx += 1) {
      const sx = Math.min(w - 1, Math.floor(((gx + 0.5) / gxCount) * w));
      const sy = Math.min(h - 1, Math.floor(((gy + 0.5) / gyCount) * h));
      gl.readPixels(sx, sy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[0] > 250 && px[1] > 250 && px[2] > 250) clippedWhite += 1;
    }
  }
  return {
    hasGL: true,
    clippedWhitePixelRatio: Number((clippedWhite / total).toFixed(4)),
  };
};
})()
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="Cycle 34 iPhone HTTPS + VRAM + Rotation + Context-Loss + Blackhole QA")
    parser.add_argument(
        "--artifact-dir",
        default=os.environ.get("IB_ARTIFACT_SCREENSHOT_DIR", ""),
        help="Optional directory to also copy the 3 timeline screenshots into",
    )
    args = parser.parse_args()

    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    STRESS_SHOT_DIR.mkdir(parents=True, exist_ok=True)
    AUDIT_OUT.parent.mkdir(parents=True, exist_ok=True)
    expected_manifest = json.loads(ASSET_MANIFEST_PATH.read_text(encoding="utf-8"))
    expected_total_files = int(expected_manifest.get("totalFiles", 538))
    expected_total_mib = round(int(expected_manifest.get("totalBytes", 0)) / (1024 * 1024), 1)
    telemetry_existed_before = TELEMETRY_LOG_PATH.exists()
    telemetry_bytes_before = TELEMETRY_LOG_PATH.read_bytes() if telemetry_existed_before else b""

    http_port, https_port = find_two_free_ports()
    server_proc = subprocess.Popen(
        [
            sys.executable,
            str(ROOT / "scripts" / "serve_https_lan.py"),
            "--host",
            "127.0.0.1",
            "--port",
            str(http_port),
            "--https",
            "--https-port",
            str(https_port),
        ],
        cwd=str(ROOT),
        env={**os.environ, "IB_QUIET_LOGS": "1"},
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    blackhole_srv: HangingTlsBlackholeServer | None = None
    failures: list[str] = []
    report: dict = {
        "cycle": 34,
        "profile": {
            "device": "iPhone 15 Pro Max",
            "viewport": {"width": 932, "height": 430},
            "deviceScaleFactor": 3,
            "userAgent": IPHONE_15_PRO_MAX_IOS_18_7_UA,
        },
        "failures": failures,
    }

    shot_0_loading = STRESS_SHOT_DIR / "00_loading_screen.png"
    shot_1b_freescan = STRESS_SHOT_DIR / "01b_exploration_free_scan.png"
    shot_1c_prologue = STRESS_SHOT_DIR / "01c_prologue_cutscene_continuity.png"
    shot_1d_windup = STRESS_SHOT_DIR / "01d_grand_parry_windup.png"
    shot_1e_framing = STRESS_SHOT_DIR / "01e_unobstructed_combat_framing.png"
    shot_1f_vfx = STRESS_SHOT_DIR / "01f_flashy_parry_sparks_ribbons.png"
    shot_1_throne = PREVIEW_DIR / "c34_01_landscape_throne_pbr_bloom_932x430.png"
    shot_2_portrait = PREVIEW_DIR / "c34_02_portrait_guard_430x932.png"
    shot_3_restored = PREVIEW_DIR / "c34_03_post_context_loss_combat_932x430.png"

    try:
        wait_for_https(https_port)
        https_base = f"https://127.0.0.1:{https_port}"
        ssl_unverified = ssl._create_unverified_context()
        loopback_opener = urllib.request.build_opener(
            urllib.request.ProxyHandler({}),
            urllib.request.HTTPSHandler(context=ssl_unverified),
        )
        print(f"[Gate 1/5] Started local HTTPS/1.1 PWA server on {https_base} (HTTP :{http_port})", flush=True)

        # Verify HTTPS ETag + 304 Not Modified while server is live
        req1 = urllib.request.Request(f"{https_base}/assets/models/props/prop_gold_bag.glb")
        with loopback_opener.open(req1, timeout=10) as r1:
            etag = r1.headers.get("ETag")
            cc = r1.headers.get("Cache-Control", "")
        if not etag or "max-age=" not in cc:
            failures.append(f"Missing ETag or Cache-Control on HTTPS .glb response: ETag={etag}, Cache-Control={cc}")
        else:
            req2 = urllib.request.Request(
                f"{https_base}/assets/models/props/prop_gold_bag.glb",
                headers={"If-None-Match": etag},
            )
            status_304 = 0
            try:
                with loopback_opener.open(req2, timeout=10) as r2:
                    status_304 = r2.status
            except urllib.error.HTTPError as he:
                status_304 = he.code
            if status_304 != 304:
                failures.append(f"Expected HTTPS 304 Not Modified on matching ETag, got {status_304}")
        report["httpsEtagVerified"] = {"etag": etag, "cacheControl": cc}

        with sync_playwright() as p:
            browser = p.webkit.launch(headless=True)
            report["webkitVersion"] = browser.version
            ctx = browser.new_context(
                viewport={"width": 932, "height": 430},
                device_scale_factor=3,
                is_mobile=True,
                has_touch=True,
                ignore_https_errors=True,
                user_agent=IPHONE_15_PRO_MAX_IOS_18_7_UA,
            )
            ctx.add_init_script(SAMPLE_FRAMEBUFFER_INIT_SCRIPT)
            page = ctx.new_page()
            console_errors: list[str] = []
            page_errors: list[str] = []
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            # =========================================================================
            # GATE 1: Local HTTPS WITH `sw.js` (`v35`) ENABLED + 100% 538-File Install
            # =========================================================================
            page.goto(f"{https_base}/?fresh=1&skip_install=1", wait_until="domcontentloaded")
            page.wait_for_function("() => Boolean(window.__IB_GAME__?.sceneActors?.arena)", timeout=30000)

            sw_info = page.evaluate(
                """async () => {
                  if (!('serviceWorker' in navigator)) return { supported: false };
                  const reg = await navigator.serviceWorker.ready;
                  if (!navigator.serviceWorker.controller) {
                    await new Promise((resolve) => {
                      const t = setTimeout(resolve, 5000);
                      navigator.serviceWorker.addEventListener('controllerchange', () => {
                        clearTimeout(t);
                        resolve();
                      }, { once: true });
                    });
                  }
                  const cacheKeys = 'caches' in window ? await caches.keys() : [];
                  const ctrl = navigator.serviceWorker.controller;
                  return {
                    supported: true,
                    scope: reg?.scope || null,
                    activeState: reg?.active?.state || null,
                    hasController: Boolean(ctrl),
                    controllerScriptURL: ctrl?.scriptURL || null,
                    cacheKeys,
                  };
                }"""
            )

            # Verify wireless telemetry POST over HTTPS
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
            with loopback_opener.open(f"{https_base}/__ib_telemetry/latest", timeout=5) as tr:
                latest_tel = json.loads(tr.read().decode("utf-8"))

            t_install0 = time.perf_counter()
            install_status = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  return await g.installGameOnDevice({ concurrency: 12, showOverlay: true });
                }"""
            )
            install_sec = round(time.perf_counter() - t_install0, 2)
            total_mib = round(install_status.get("totalBytes", 0) / (1024 * 1024), 1)
            gate1 = {
                "sw": sw_info,
                "installStatus": install_status,
                "installTotalMiB": total_mib,
                "installElapsedSec": install_sec,
                "telemetryVerified": bool(latest_tel.get("isMobileFastPath")),
            }
            report["gate1_httpsServiceWorkerAndInstall"] = gate1
            print(
                f"[Gate 1/5] HTTPS sw.js v45 controller={sw_info.get('hasController')} "
                f"caches={sw_info.get('cacheKeys')} installed={install_status.get('installedFiles')}/"
                f"{install_status.get('totalFiles')} ({total_mib} MiB) in {install_sec}s "
                f"pinnedBlobCount={install_status.get('pinnedBlobCount')}",
                flush=True,
            )

            if not sw_info.get("hasController") or "infinity-blade-ib1-pwa-v45" not in (sw_info.get("cacheKeys") or []):
                failures.append(f"Gate 1 failed: expected active sw.js v45 controller & cache: {sw_info}")
            if (
                expected_total_files != 631
                or not install_status.get("isFullyInstalled")
                or install_status.get("installedFiles") != expected_total_files
                or install_status.get("totalFiles") != expected_total_files
                or abs(total_mib - expected_total_mib) > 1.5
                or not install_status.get("swControlled")
                or install_status.get("pinnedBlobCount") != 0
            ):
                failures.append(
                    f"Gate 1 failed: expected 631/631 ({expected_total_mib} MiB), "
                    f"swControlled=True, pinnedBlobCount=0: {install_status}"
                )

            # =========================================================================
            # GATE 1B: Ceremonial Loading Screen (`[data-ib-loading-screen]`) Visual & State Gate
            # =========================================================================
            loading_active_check = page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  g.ui.setLoadingScreen({
                    visible: true,
                    title: 'THE CITADEL — PREPARING DUEL',
                    subtitle: 'RIVER APPROACH • BLOODLINE 1',
                    progressPct: 68,
                    immediate: true,
                  });
                  const el = document.querySelector('[data-ib-loading-screen]');
                  const cs = el ? window.getComputedStyle(el) : null;
                  const state = g.ui.getLoadingScreenState?.() || {};
                  return {
                    isVisibleApi: Boolean(g.ui.isLoadingScreenVisible?.()),
                    domMounted: Boolean(el),
                    dataVisible: el?.getAttribute('data-loading-visible') || null,
                    display: cs?.display || null,
                    titleText: (el?.querySelector('[data-loading-title]')?.textContent || el?.textContent || '').trim().slice(0, 80),
                    pctText: (el?.querySelector('[data-loading-pct]')?.textContent || '').trim(),
                    progressPct: state.progressPct ?? null,
                  };
                }"""
            )
            page.screenshot(path=str(shot_0_loading))
            page.evaluate("() => window.__IB_GAME__.ui.setLoadingScreen({ visible: false, immediate: true })")
            if (
                not loading_active_check.get("isVisibleApi")
                or not loading_active_check.get("domMounted")
                or loading_active_check.get("dataVisible") != "true"
                or loading_active_check.get("display") == "none"
                or "CITADEL" not in (loading_active_check.get("titleText") or "").upper()
                or loading_active_check.get("progressPct") != 68
            ):
                failures.append(f"Ceremonial loading screen active check failed: {loading_active_check}")

            # =========================================================================
            # GATE 2: Hard Mathematical GPU + Image RAM Budget (<= 135.0 MB at EVERY step)
            # =========================================================================
            gate2_transitions = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  const fastTick = () => new Promise((resolve) => {
                    const ch = new MessageChannel();
                    ch.port1.onmessage = () => resolve();
                    ch.port2.postMessage(0);
                  });
                  const waitUntil = async (pred, maxMs = 20000, label = 'predicate') => {
                    const t0 = performance.now();
                    while (!pred()) {
                      if (performance.now() - t0 > maxMs) {
                        throw new Error('Timed out waiting for ' + label + ' (phase=' + g.phase + ')');
                      }
                      g.stepFrame(1 / 60);
                      await fastTick();
                    }
                  };
                  const recordCheckpoint = async (stageName) => {
                    if (r._skyPanoramaPromises && r._skyPanoramaPromises.size > 0) {
                      await Promise.allSettled([...r._skyPanoramaPromises.values()]);
                    }
                    r.warmSceneGPU();
                    g.stepFrame(1 / 60);
                    r.renderFrame(1 / 60);
                    const bk = r.getVramByteBreakdown();
                    const snap = g.getMobileDiagnosticsSnapshot();
                    return {
                      stage: stageName,
                      phase: g.phase,
                      nodeId: g.slot?.currentNodeId || null,
                      drawingBufferW: r.gl?.drawingBufferWidth || 0,
                      drawingBufferH: r.gl?.drawingBufferHeight || 0,
                      renderPixels: (r.gl?.drawingBufferWidth || 0) * (r.gl?.drawingBufferHeight || 0),
                      shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                      hasComposer: Boolean(r.composer),
                      hasBloomPass: Boolean(r.bloomPass),
                      hasGtaoPass: Boolean(r.gtaoPass),
                      msaaSamples: r.composer?.readBuffer?.samples || 0,
                      pinnedBlobCount: snap.onDevicePack?.pinnedBlobCount ?? -1,
                      cachedAssets: snap.cachedAssets,
                      evictedAssetCount: snap.evictedAssetCount,
                      webglTextures: snap.webglTextures,
                      ...bk,
                    };
                  };

                  const checkpoints = [];

                  // 1. Title
                  checkpoints.push(await recordCheckpoint('1_Title'));

                  // 2. Prologue (NODE_00 Duel) + Dual Raidriar/DarkKnight Continuity + Instant Cutscene->Combat (<150ms) + Zero Contact-Flash Shader Recompile
                  g.ui.emit('START_CAMPAIGN', {});
                  await waitUntil(() => !g._transitionLock && g.phase !== 'TITLE', 20000, 'Prologue start');
                  const cutsceneRaidriarRef = g.sceneActors?.titan || null;
                  const cutsceneDarkKnightRef = g._prewarmedPrologueTitan || null;
                  const bothMountedInCutscene = Boolean(
                    cutsceneRaidriarRef &&
                    cutsceneDarkKnightRef &&
                    cutsceneRaidriarRef.visible !== false &&
                    cutsceneDarkKnightRef.visible !== false &&
                    r.instances.has(cutsceneRaidriarRef) &&
                    r.instances.has(cutsceneDarkKnightRef)
                  );
                  let prologueCutsceneToCombatMs = 0;
                  if (g.phase === 'CUTSCENE') {
                    const tFight0 = performance.now();
                    g.ui.emit('CUTSCENE_COMPLETE', {});
                    await waitUntil(() => !g._transitionLock && g.phase === 'COMBAT', 20000, 'Prologue combat');
                    prologueCutsceneToCombatMs = Number((performance.now() - tFight0).toFixed(2));
                  }
                  const combatDarkKnightRef = g.sceneActors?.titan || null;
                  const combatRaidriarObserverRef = g._prologueThroneObserver || null;
                  const prologueContinuity = {
                    bothMountedInCutscene,
                    sameDarkKnightInstance: Boolean(cutsceneDarkKnightRef && combatDarkKnightRef === cutsceneDarkKnightRef),
                    sameRaidriarObserverInstance: Boolean(
                      cutsceneRaidriarRef &&
                      combatRaidriarObserverRef === cutsceneRaidriarRef &&
                      combatRaidriarObserverRef.visible !== false &&
                      r.instances.has(combatRaidriarObserverRef)
                    ),
                  };
                  const prologueCkpt = await recordCheckpoint('2_Prologue');
                  const progsBeforePrologueFlash = r.threeRenderer?.info?.programs?.length || 0;
                  r.triggerContactFlash([0, 1.3, 0], 3.0, 2.0, 1.0);
                  g.stepFrame(1 / 60);
                  r.renderFrame(1 / 60);
                  const progsAfterPrologueFlash = r.threeRenderer?.info?.programs?.length || 0;
                  prologueCkpt.prologueCutsceneToCombatMs = prologueCutsceneToCombatMs;
                  prologueCkpt.prologueContinuity = prologueContinuity;
                  prologueCkpt.programsBeforeFlash = progsBeforePrologueFlash;
                  prologueCkpt.programsAfterFlash = progsAfterPrologueFlash;
                  prologueCkpt.programsCompiledOnFlashDelta = progsAfterPrologueFlash - progsBeforePrologueFlash;
                  checkpoints.push(prologueCkpt);
                  return checkpoints;
                }"""
            )

            # Ensure loading fade-out overlay is immediately dismissed before capturing 01c_prologue_cutscene_continuity.png!
            page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  g?.ui?.setLoadingScreen?.({ visible: false, immediate: true });
                  g?.renderer?.renderFrame?.(1 / 60);
                }"""
            )
            page.screenshot(path=str(shot_1c_prologue))
            prologue_cont = (gate2_transitions[-1].get("prologueContinuity") or {}) if gate2_transitions else {}
            if (
                not prologue_cont.get("bothMountedInCutscene")
                or not prologue_cont.get("sameDarkKnightInstance")
                or not prologue_cont.get("sameRaidriarObserverInstance")
            ):
                failures.append(f"Prologue NODE_00 Raidriar + Dark Knight actor continuity check failed: {prologue_cont}")

            gate2_vow_and_node01 = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  const fastTick = () => new Promise((resolve) => {
                    const ch = new MessageChannel();
                    ch.port1.onmessage = () => resolve();
                    ch.port2.postMessage(0);
                  });
                  const waitUntil = async (pred, maxMs = 20000, label = 'predicate') => {
                    const t0 = performance.now();
                    while (!pred()) {
                      if (performance.now() - t0 > maxMs) {
                        throw new Error('Timed out waiting for ' + label + ' (phase=' + g.phase + ')');
                      }
                      g.stepFrame(1 / 60);
                      await fastTick();
                    }
                  };
                  const recordCheckpoint = async (stageName) => {
                    if (r._skyPanoramaPromises && r._skyPanoramaPromises.size > 0) {
                      await Promise.allSettled([...r._skyPanoramaPromises.values()]);
                    }
                    r.warmSceneGPU();
                    g.stepFrame(1 / 60);
                    r.renderFrame(1 / 60);
                    const bk = r.getVramByteBreakdown();
                    const snap = g.getMobileDiagnosticsSnapshot();
                    return {
                      stage: stageName,
                      phase: g.phase,
                      nodeId: g.slot?.currentNodeId || null,
                      drawingBufferW: r.gl?.drawingBufferWidth || 0,
                      drawingBufferH: r.gl?.drawingBufferHeight || 0,
                      renderPixels: (r.gl?.drawingBufferWidth || 0) * (r.gl?.drawingBufferHeight || 0),
                      shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                      hasComposer: Boolean(r.composer),
                      hasBloomPass: Boolean(r.bloomPass),
                      hasGtaoPass: Boolean(r.gtaoPass),
                      msaaSamples: r.composer?.readBuffer?.samples || 0,
                      pinnedBlobCount: snap.onDevicePack?.pinnedBlobCount ?? -1,
                      cachedAssets: snap.cachedAssets,
                      evictedAssetCount: snap.evictedAssetCount,
                      webglTextures: snap.webglTextures,
                      ...bk,
                    };
                  };
                  const checkpoints = [];

                  // 3. Bloodline Vow (SCENE_02)
                  g._handlePrologueCounterComplete();
                  await waitUntil(() => g.phase === 'CUTSCENE', 15000, 'SCENE_01B');
                  g.ui.emit('CUTSCENE_COMPLETE', {});
                  await fastTick();
                  g.ui.emit('BLOODLINE_CARD_COMPLETE', {});
                  await waitUntil(() => !g._transitionLock && g.phase === 'CUTSCENE' && Boolean(g.sceneActors.arena), 20000, 'SCENE_02 Bloodline Vow');
                  checkpoints.push(await recordCheckpoint('3_Bloodline_Vow_SCENE_02'));

                  // 4. NODE_01 Exploration
                  await g.enterNode('NODE_01', { autoEngage: false, skipWalk: true });
                  checkpoints.push(await recordCheckpoint('4_NODE_01'));
                  return checkpoints;
                }"""
            )
            gate2_transitions.extend(gate2_vow_and_node01)

            # Verify Loading Screen auto-hid after NODE_01 settled + Exploration Free-Scan (>=60px drag on [data-exp-pan-layer])!
            free_scan_check = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  // Wait past 180ms loading fade-out if active
                  await new Promise((r) => setTimeout(r, 240));
                  const loadingVisibleAfterSettle = Boolean(g.ui.isLoadingScreenVisible?.());
                  const panLayerBefore = document.querySelector('[data-exp-pan-layer]');
                  if (!panLayerBefore) return { foundPanLayer: false };

                  // Also test dragging across an active hotspot / panLayer >= 180px (>= 60px gate)
                  const engageOrPan = document.querySelector('[data-hotspot-kind="engage"]') || panLayerBefore;
                  const yawBefore = Number(g.renderer.camera.panYawDeg || 0);
                  const firePtr = (el, type, x, y, buttons) => {
                    el.dispatchEvent(new PointerEvent(type, {
                      bubbles: true,
                      cancelable: true,
                      composed: true,
                      pointerId: 7,
                      pointerType: 'touch',
                      isPrimary: true,
                      button: 0,
                      buttons,
                      clientX: x,
                      clientY: y,
                    }));
                  };
                  firePtr(engageOrPan, 'pointerdown', 620, 215, 1);
                  for (const x of [560, 500, 440, 380]) {
                    firePtr(engageOrPan, 'pointermove', x, 215, 1);
                  }
                  firePtr(engageOrPan, 'pointerup', 380, 215, 0);
                  // Dispatch trailing click that mobile browsers emit on release over an element: must be suppressed!
                  engageOrPan.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 380, clientY: 215 }));

                  g.stepFrame(1 / 60);
                  g.renderer.renderFrame(1 / 60);
                  const panLayerAfter = document.querySelector('[data-exp-pan-layer]');
                  const yawAfter = Number(g.renderer.camera.panYawDeg || 0);
                  const deltaYaw = Number((yawAfter - yawBefore).toFixed(2));
                  return {
                    foundPanLayer: true,
                    loadingVisibleAfterSettle,
                    sameNode: panLayerAfter === panLayerBefore,
                    yawBefore: Number(yawBefore.toFixed(2)),
                    yawAfter: Number(yawAfter.toFixed(2)),
                    deltaYaw,
                    phaseAfterDrag: g.phase,
                    transitionLockAfterDrag: Boolean(g._transitionLock),
                  };
                }"""
            )
            page.screenshot(path=str(shot_1b_freescan))
            report["gate2b_loadingAndExplorationFreeScan"] = {
                "loadingScreenActive": loading_active_check,
                "explorationFreeScan": free_scan_check,
            }
            if (
                not free_scan_check.get("foundPanLayer")
                or free_scan_check.get("loadingVisibleAfterSettle")
                or not free_scan_check.get("sameNode")
                or abs(free_scan_check.get("deltaYaw", 0.0)) < 15.0
                or free_scan_check.get("phaseAfterDrag") != "EXPLORATION"
                or free_scan_check.get("transitionLockAfterDrag")
            ):
                failures.append(f"Exploration Free-Scan or Loading hide check failed in NODE_01: {free_scan_check}")

            gate2_part2 = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  const recordCheckpoint = async (stageName) => {
                    if (r._skyPanoramaPromises && r._skyPanoramaPromises.size > 0) {
                      await Promise.allSettled([...r._skyPanoramaPromises.values()]);
                    }
                    r.warmSceneGPU();
                    g.stepFrame(1 / 60);
                    r.renderFrame(1 / 60);
                    const bk = r.getVramByteBreakdown();
                    const snap = g.getMobileDiagnosticsSnapshot();
                    return {
                      stage: stageName,
                      phase: g.phase,
                      nodeId: g.slot?.currentNodeId || null,
                      drawingBufferW: r.gl?.drawingBufferWidth || 0,
                      drawingBufferH: r.gl?.drawingBufferHeight || 0,
                      renderPixels: (r.gl?.drawingBufferWidth || 0) * (r.gl?.drawingBufferHeight || 0),
                      shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                      hasComposer: Boolean(r.composer),
                      hasBloomPass: Boolean(r.bloomPass),
                      hasGtaoPass: Boolean(r.gtaoPass),
                      msaaSamples: r.composer?.readBuffer?.samples || 0,
                      pinnedBlobCount: snap.onDevicePack?.pinnedBlobCount ?? -1,
                      cachedAssets: snap.cachedAssets,
                      evictedAssetCount: snap.evictedAssetCount,
                      webglTextures: snap.webglTextures,
                      ...bk,
                    };
                  };
                  const checkpoints = [];

                  // 5. Character Store (with heavy new armor/weapon/shield/helm/ring swap)
                  await g.openCharacterStore();
                  await g.spawnEquippedKnight([0, 8.0, 0], {
                    armor: 'arm_05',
                    weapon: 'wpn_22',
                    shield: 'shd_18',
                    helmet: 'hlm_22',
                    ring: 'rng_05',
                  }, [0, 8.0, 2.0]);
                  checkpoints.push(await recordCheckpoint('5_Character_Store'));

                  // 6. NODE_11 Throne Room Exploration
                  await g.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
                  checkpoints.push(await recordCheckpoint('6_NODE_11'));

                  return checkpoints;
                }"""
            )
            gate2_transitions.extend(gate2_part2)

            # Capture Timeline Screenshot 1 in NODE_11 Landscape (932x430 @ 3x) Throne PBR + Bloom!
            page.screenshot(path=str(shot_1_throne))

            # Advance to step 7 of Gate 2: Active Combat in NODE_11 (Raidriar Duel)
            combat_ckpt = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  await g.engageCurrentEncounter({ skipIntro: true });
                  if (r._skyPanoramaPromises && r._skyPanoramaPromises.size > 0) {
                    await Promise.allSettled([...r._skyPanoramaPromises.values()]);
                  }
                  r.warmSceneGPU();
                  g.stepFrame(1 / 60);
                  r.renderFrame(1 / 60);
                  const progsBeforeCombatFlash = r.threeRenderer?.info?.programs?.length || 0;
                  r.triggerContactFlash([0, 1.3, 0], 3.0, 2.0, 1.0);
                  g.stepFrame(1 / 60);
                  r.renderFrame(1 / 60);
                  const progsAfterCombatFlash = r.threeRenderer?.info?.programs?.length || 0;
                  const bk = r.getVramByteBreakdown();
                  const snap = g.getMobileDiagnosticsSnapshot();
                  return {
                    stage: '7_Combat_NODE_11',
                    phase: g.phase,
                    nodeId: g.slot?.currentNodeId || null,
                    drawingBufferW: r.gl?.drawingBufferWidth || 0,
                    drawingBufferH: r.gl?.drawingBufferHeight || 0,
                    renderPixels: (r.gl?.drawingBufferWidth || 0) * (r.gl?.drawingBufferHeight || 0),
                    shadowMapWidth: r.sunLight?.shadow?.mapSize?.width || 0,
                    hasComposer: Boolean(r.composer),
                    hasBloomPass: Boolean(r.bloomPass),
                    hasGtaoPass: Boolean(r.gtaoPass),
                    msaaSamples: r.composer?.readBuffer?.samples || 0,
                    pinnedBlobCount: snap.onDevicePack?.pinnedBlobCount ?? -1,
                    cachedAssets: snap.cachedAssets,
                    evictedAssetCount: snap.evictedAssetCount,
                    webglTextures: snap.webglTextures,
                    programsBeforeFlash: progsBeforeCombatFlash,
                    programsAfterFlash: progsAfterCombatFlash,
                    programsCompiledOnFlashDelta: progsAfterCombatFlash - progsBeforeCombatFlash,
                    ...bk,
                  };
                }"""
            )
            gate2_transitions.append(combat_ckpt)

            # Cycle 38 Gate 2D: Human Dropped-Elbow Posture (THREE.Skeleton Idle_Combat) + 100% Unobstructed Enemy Framing!
            posture_and_framing = page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  const W = window.innerWidth || 932;
                  const H = window.innerHeight || 430;
                  g.combatFSM._enterNeutralStandoff(3.0);
                  r.camera.setState('NEUTRAL_STANDOFF', { snap: true });
                  g.sceneActors.siris?.playAnimation?.('Idle_Combat', { loop: true, crossFade: 0 });
                  g.sceneActors.titan?.playAnimation?.('Idle_Combat', { loop: true, crossFade: 0 });
                  g.stepFrame(1 / 60);
                  r.renderFrame(1 / 60);

                  const measureArmDownDots = (inst) => {
                    inst?._threeRoot?.updateMatrixWorld?.(true);
                    const bm = inst?._threeBoneByName;
                    const getWorld = (names) => {
                      for (const nm of names) {
                        const b = bm?.get?.(nm);
                        if (b?.matrixWorld?.elements) {
                          const e = b.matrixWorld.elements;
                          return [e[12], e[13], e[14]];
                        }
                      }
                      return null;
                    };
                    const uaL = getWorld(['upperarm_l', 'UpperArm.L', 'UpperArmL']);
                    const laL = getWorld(['lowerarm_l', 'ForeArm.L', 'ForeArmL']);
                    const uaR = getWorld(['upperarm_r', 'UpperArm.R', 'UpperArmR']);
                    const laR = getWorld(['lowerarm_r', 'ForeArm.R', 'ForeArmR']);
                    const downDot = (a, b) => {
                      if (!a || !b) return -1;
                      const dx = b[0] - a[0];
                      const dy = b[1] - a[1];
                      const dz = b[2] - a[2];
                      const len = Math.hypot(dx, dy, dz) || 1;
                      return Number((-dy / len).toFixed(4));
                    };
                    return { leftDownDot: downDot(uaL, laL), rightDownDot: downDot(uaR, laR) };
                  };

                  const projectActorSpan = (inst, centerY = 1.16) => {
                    const bm = inst?._threeBoneByName;
                    let minNx = 9;
                    let maxNx = -9;
                    if (bm) {
                      for (const [nm, b] of bm.entries()) {
                        if (!b?.isBone || nm === 'Root' || nm.includes('Mount') || nm.includes('twist')) continue;
                        const e = b.matrixWorld.elements;
                        const pr = r.camera.projectToViewport([e[12], e[13], e[14]], W, H);
                        if (pr.visible && pr.y / H >= 0.0 && pr.y / H <= 1.0) {
                          minNx = Math.min(minNx, pr.x / W);
                          maxNx = Math.max(maxNx, pr.x / W);
                        }
                      }
                    }
                    if (minNx > maxNx) {
                      minNx = -0.1;
                      maxNx = 0.1;
                    }
                    const pelvisB = bm?.get?.('pelvis') || bm?.get?.('Hips');
                    const pEl = pelvisB?.matrixWorld?.elements;
                    const pPr = pEl ? r.camera.projectToViewport([pEl[12], pEl[13], pEl[14]], W, H) : null;
                    const cPr = r.camera.projectToViewport([inst.position[0], centerY, inst.position[2]], W, H);
                    const crownPr = r.camera.projectToViewport([inst.position[0], 1.92, inst.position[2]], W, H);
                    const bootsPr = r.camera.projectToViewport([inst.position[0], 0.0, inst.position[2]], W, H);
                    return {
                      centerNx: Number((cPr.x / W).toFixed(4)),
                      pelvisNy: pPr ? Number((pPr.y / H).toFixed(4)) : null,
                      pelvisVisible: pPr ? Boolean(pPr.visible && pPr.y / H <= 1.0 && pPr.y / H >= 0.0) : false,
                      minNx: Number(minNx.toFixed(4)),
                      maxNx: Number(maxNx.toFixed(4)),
                      crownNy: Number((crownPr.y / H).toFixed(4)),
                      bootsNy: Number((bootsPr.y / H).toFixed(4)),
                    };
                  };

                  const sirisArms = measureArmDownDots(g.sceneActors.siris);
                  const titanArms = measureArmDownDots(g.sceneActors.titan);
                  const sirisSpan = projectActorSpan(g.sceneActors.siris, 1.15);
                  const titanSpan = projectActorSpan(g.sceneActors.titan, 1.18);
                  const scabbardVisible = Boolean(g.sceneActors.siris?._backScabbardGroup?.visible);
                  const whiteout = window.__ibMeasureCanvasWhiteout();
                  return {
                    sirisArms,
                    titanArms,
                    scabbardHiddenInCombat: !scabbardVisible,
                    sirisSpan,
                    titanSpan,
                    silhouetteClearanceNx: Number((titanSpan.minNx - sirisSpan.maxNx).toFixed(4)),
                    centerSeparationNx: Number((titanSpan.centerNx - sirisSpan.maxNx).toFixed(4)),
                    clippedWhitePixelRatio: whiteout.clippedWhitePixelRatio,
                  };
                }"""
            )
            page.screenshot(path=str(shot_1e_framing))
            report["gate2d_humanPostureAndUnobstructedFraming"] = posture_and_framing
            s_arms = posture_and_framing.get("sirisArms") or {}
            t_arms = posture_and_framing.get("titanArms") or {}
            s_span = posture_and_framing.get("sirisSpan") or {}
            t_span = posture_and_framing.get("titanSpan") or {}
            if (
                s_arms.get("leftDownDot", -1) < 0.78
                or s_arms.get("rightDownDot", -1) < 0.78
                or t_arms.get("leftDownDot", -1) < 0.78
                or t_arms.get("rightDownDot", -1) < 0.78
                or not posture_and_framing.get("scabbardHiddenInCombat")
                or s_span.get("centerNx", 9) > 0.16
                or (s_span.get("pelvisVisible") and (s_span.get("pelvisNy") or 0) <= 1.0)
                or s_span.get("maxNx", 9) >= (t_span.get("minNx", 0) - 0.08)
                or not (0.42 <= t_span.get("centerNx", 0) <= 0.60)
                or not (0.08 <= t_span.get("crownNy", 0) <= 0.38)
                or not (0.72 <= t_span.get("bootsNy", 9) <= 0.96)
                or posture_and_framing.get("clippedWhitePixelRatio", 1.0) >= 0.015
            ):
                failures.append(f"Cycle 39 tight OTS posture / framing / anti-whiteout gate failed: {posture_and_framing}")

            # Advance Raidriar duel into TITAN_WINDUP (u ~ 0.55) to verify grand chamber hold + 3D & HUD directional parry arc!
            windup_glint_check = page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  let reachedWindupHold = false;
                  let windupU = 0;
                  for (let step = 0; step < 360; step += 1) {
                    g.stepFrame(1 / 60);
                    if (g.combatFSM?.state === 'TITAN_WINDUP' && g.combatFSM.currentSwing) {
                      const sw = g.combatFSM.currentSwing;
                      const totalW = Math.max(
                        0.16,
                        sw.windupPhaseSec || (sw.scaledWindupSec ? sw.scaledWindupSec * 0.56 : 0) || sw.windupDurationSec || 0.36
                      );
                      windupU = Math.min(1.0, Math.max(0.0, (g.combatFSM.swingElapsedSec || 0) / totalW));
                      if (windupU >= 0.45 && windupU <= 0.72) {
                        reachedWindupHold = true;
                        break;
                      }
                    }
                  }
                  r.renderFrame(1 / 60);
                  const glint = r.getTitanBladeGlintState?.() || null;
                  const hasTelegraphTrail = Boolean(r.vfx?.trails?.has?.('titan_sword'));
                  const activeClip = g.sceneActors?.titan?.activeAnim?.name || null;
                  const ptEl = document.querySelector('[data-parry-telegraph]');
                  const ptCs = ptEl ? window.getComputedStyle(ptEl) : null;
                  const ptLabel = (ptEl?.querySelector('[data-parry-telegraph-label]')?.textContent || '').trim();
                  const hudParryTelegraphActive = Boolean(
                    ptEl && ptCs && ptCs.display !== 'none' && Number(ptCs.opacity || 1) > 0.05 && ptLabel.length > 0
                  );
                  return {
                    reachedWindupHold,
                    windupU: Number(windupU.toFixed(3)),
                    fsmState: g.combatFSM?.state || null,
                    activeClip,
                    swingDir: g.combatFSM?.currentSwing?.trajectory || g.combatFSM?.currentSwing?.dir || null,
                    glintActive: Boolean(glint?.active),
                    has3dStrikeArc: Boolean(Array.isArray(glint?.swingDir) && Array.isArray(glint?.parryDir)),
                    glintKind: glint?.kind || null,
                    glintIntensity: glint?.intensity ?? 0,
                    hasTelegraphTrail,
                    hudParryTelegraphActive,
                    hudParryLabel: ptLabel,
                  };
                }"""
            )
            page.screenshot(path=str(shot_1d_windup))
            report["gate2c_grandWindupAndBladeGlint"] = windup_glint_check
            if (
                not windup_glint_check.get("reachedWindupHold")
                or not windup_glint_check.get("glintActive")
                or not windup_glint_check.get("has3dStrikeArc")
                or not windup_glint_check.get("hudParryTelegraphActive")
                or not windup_glint_check.get("hasTelegraphTrail")
                or windup_glint_check.get("activeClip") in (None, "Idle_Combat")
            ):
                failures.append(f"Cycle 39 grand TITAN_WINDUP + 3D/HUD directional parry arc check failed: {windup_glint_check}")

            # Cycle 39 + Cycle 40 Gate 2E: Crescent Plasma Blade-Wake + Sparks + Shockwave + Anti-Whiteout + WebAudioMixer v2!
            vfx_burst_check = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const r = g.renderer;
                  await g.audio?.unlockAudio?.();
                  g.audio?.resetCombatVocals?.();
                  const vocalRes = await g.audio?.playCombatVocal?.('TITAN_TAUNT', {
                    titanId: 'titan_07',
                    forceTaunt: true,
                  });
                  const mixerV2TopologyOk = Boolean(
                    g.audio?.uiGain &&
                    g.audio?.zoneConvolver === null &&
                    g.audio?.sidechainDuckGain &&
                    typeof g.audio?.playWeaponSwing === 'function' &&
                    typeof g.audio?.playTitanSwing === 'function'
                  );
                  const pprRes = await g.audio?.playSFX?.('parry_perfect_ring');
                  const duckSnap = g.audio?.lastSidechainDuck ? { ...g.audio.lastSidechainDuck } : null;
                  const uiEquipRes = await g.audio?.playSFX?.('ui_equip_weapon');
                  const wpnSwingRes = await g.audio?.playWeaponSwing?.('wpn_43');
                  const titanSwingRes = await g.audio?.playTitanSwing?.('titan_22', { isHeavy: true });

                  const siris = g.sceneActors?.siris;
                  const titan = g.sceneActors?.titan;
                  siris?.playAnimation?.('Parry_Counter_Slash', { loop: false, crossFade: 0 });
                  titan?.playAnimation?.('Parry_Staggered_Open', { loop: false, crossFade: 0 });
                  g._seekActorClipTime?.(siris, 0.44);
                  g._seekActorClipTime?.(titan, 0.24);
                  const clashPt = [0.04, 1.32, -0.46];
                  const tNow = r.elapsedTime || 1.0;
                  r.vfx.clearTrail('player_sword');
                  for (let i = 0; i <= 7; i += 1) {
                    const u = i / 7;
                    const ang = -0.95 + u * 2.05;
                    const bx = -0.22 + Math.sin(ang) * 0.26;
                    const by = 1.12 + Math.cos(ang) * 0.16;
                    const bz = 0.28 - u * 0.24;
                    const tx = bx + Math.sin(ang + 0.24) * 1.18;
                    const ty = by + Math.cos(ang + 0.18) * 0.68;
                    const tz = bz - 0.88;
                    r.vfx.pushBladeSample('player_sword', [bx, by, bz], [tx, ty, tz], tNow - (1 - u) * 0.08, 'infinity');
                  }
                  r.vfx.spawnParrySparks(clashPt, [0, 0.55, 0.84], 68, { accent: 'cyan' });
                  r.vfx.spawnClashShockwave?.(clashPt, { radius: 1.55 });
                  r.triggerContactFlash(clashPt, 1.0, 1.0, 1.0);
                  r.renderFrame(1 / 60);
                  const whiteout = window.__ibMeasureCanvasWhiteout();
                  const playerRibbon = r._ribbonMeshes?.get?.('player_sword') || null;
                  const ribbonVerts = playerRibbon?.geometry?.attributes?.position?.count || 0;
                  return {
                    activeParticles: r.vfx?.particles?.length || 0,
                    activeShockwaves: r.vfx?.shockwaves?.length || 0,
                    ribbonVerts,
                    hasPlayerRibbon: Boolean(playerRibbon && playerRibbon.visible !== false),
                    clippedWhitePixelRatio: whiteout.clippedWhitePixelRatio,
                    combatVocalPlayed: Boolean(vocalRes?.played && vocalRes?.synthesized === false),
                    combatVocalCueId: vocalRes?.cueId || null,
                    mixerV2TopologyOk,
                    zoneConvolverIsNull: Boolean(g.audio && g.audio.zoneConvolver === null),
                    parryPerfectRingDecoded: Boolean(pprRes && pprRes.synthesized === false),
                    sidechainDuckTargetScalar: duckSnap?.targetScalar ?? null,
                    sidechainDuckAttackSec: duckSnap?.attackSec ?? null,
                    uiEquipBus: uiEquipRes?.bus ?? null,
                    uiEquipDecoded: Boolean(uiEquipRes && uiEquipRes.synthesized === false),
                    bespokeWeaponDecoded: Boolean(wpnSwingRes && wpnSwingRes.synthesized === false),
                    bespokeTitanDecoded: Boolean(titanSwingRes && titanSwingRes.synthesized === false),
                  };
                }"""
            )
            page.screenshot(path=str(shot_1f_vfx))
            page.evaluate(
                """() => {
                  const g = window.__IB_GAME__;
                  g.renderer?.vfx?.clearTrail?.('player_sword');
                  g.combatFSM?._enterNeutralStandoff?.(2.0);
                  g.sceneActors?.siris?.playAnimation?.('Idle_Combat', { loop: true, crossFade: 0 });
                  g.sceneActors?.titan?.playAnimation?.('Idle_Combat', { loop: true, crossFade: 0 });
                  g.stepFrame(1 / 60);
                  g.renderer?.renderFrame?.(1 / 60);
                }"""
            )
            report["gate2e_flashyCombatVfxBurst"] = vfx_burst_check
            if (
                vfx_burst_check.get("activeParticles", 0) < 48
                or vfx_burst_check.get("activeShockwaves", 0) < 1
                or not vfx_burst_check.get("hasPlayerRibbon")
                or vfx_burst_check.get("ribbonVerts", 0) < 18
                or vfx_burst_check.get("clippedWhitePixelRatio", 1.0) >= 0.015
                or not vfx_burst_check.get("combatVocalPlayed")
                or not vfx_burst_check.get("mixerV2TopologyOk")
                or not vfx_burst_check.get("zoneConvolverIsNull")
                or not vfx_burst_check.get("parryPerfectRingDecoded")
                or vfx_burst_check.get("sidechainDuckTargetScalar") != 0.78
                or vfx_burst_check.get("sidechainDuckAttackSec") != 0.008
                or vfx_burst_check.get("uiEquipBus") != "ui"
                or not vfx_burst_check.get("uiEquipDecoded")
                or not vfx_burst_check.get("bespokeWeaponDecoded")
                or not vfx_burst_check.get("bespokeTitanDecoded")
            ):
                failures.append(f"Cycle 41 Gate 2E VFX / anti-whiteout / direct neural WebAudioMixer gate failed: {vfx_burst_check}")

            peak_mib = max(c["totalMB"] for c in gate2_transitions)
            peak_dec_mb = max(c["totalDecimalMB"] for c in gate2_transitions)
            max_pool_dedup_delta = max(c["totalPoolRefs"] - c["pooledUniqueTextures"] for c in gate2_transitions)
            report["gate2_vramByteBudget"] = {
                "peakTotalMB": peak_mib,
                "peakTotalDecimalMB": peak_dec_mb,
                "maxPoolDedupSavedRefs": max_pool_dedup_delta,
                "transitions": gate2_transitions,
            }
            print(
                f"[Gate 2/5] Peak VRAM across 7 Story transitions: {peak_mib} MiB ({peak_dec_mb} MB decimal) <= 135.0 MB; "
                f"poolDedupSavedRefs={max_pool_dedup_delta}; stages={[ (c['stage'], c['totalMB'], c['cpuImageBitmapBytes']) for c in gate2_transitions ]}",
                flush=True,
            )

            for ck in gate2_transitions:
                if ck["totalMB"] > 135.0 or ck["totalDecimalMB"] > 135.0:
                    failures.append(f"Gate 2 VRAM budget exceeded 135.0 MB at {ck['stage']}: {ck}")
                if ck["cpuImageBitmapBytes"] != 0:
                    failures.append(f"Gate 2 unclosed CPU ImageBitmaps after warmSceneGPU() at {ck['stage']}: {ck}")
                if (
                    ck["shadowMapWidth"] != 2048
                    or not ck["hasComposer"]
                    or not ck["hasBloomPass"]
                    or ck["hasGtaoPass"]
                    or ck["msaaSamples"] != 0
                    or ck["maxRenderPixels"] > 1_250_000
                    or ck["renderPixels"] > 1_250_000
                ):
                    failures.append(f"Gate 2 GPU pipeline invariant failed at {ck['stage']}: {ck}")
                if ck["pooledUniqueTextures"] <= 0 or ck["pinnedBlobCount"] != 0:
                    failures.append(f"Gate 2 texture pool or zero-blob invariant failed at {ck['stage']}: {ck}")
                if ck.get("programsCompiledOnFlashDelta", 0) != 0:
                    failures.append(f"Gate 2 contact flash triggered unexpected shader recompilation at {ck['stage']}: {ck}")
                if ck["stage"] == "2_Prologue" and ck.get("prologueCutsceneToCombatMs", 9999) >= 150.0:
                    failures.append(f"Gate 2 Prologue SCENE_01 -> COMBAT transition exceeded 150ms ({ck.get('prologueCutsceneToCombatMs')}ms): {ck}")
            if max_pool_dedup_delta <= 0:
                failures.append(f"Gate 2 expected PBRTexturePool deduplication (totalPoolRefs > pooledUniqueTextures): {gate2_transitions}")

            # =========================================================================
            # GATE 3: Live Orientation Thrash (Portrait 430x932 <-> Landscape 932x430 x2)
            # =========================================================================
            orientation_steps: list[dict] = []
            rotation_plan = [
                ("Portrait_1", 430, 932, True),
                ("Landscape_1", 932, 430, False),
                ("Portrait_2", 430, 932, True),
                ("Landscape_2", 932, 430, False),
            ]
            for step_label, vw, vh, expect_portrait in rotation_plan:
                page.set_viewport_size({"width": vw, "height": vh})
                page.wait_for_timeout(240)
                if step_label == "Portrait_1":
                    # Capture Timeline Screenshot 2: Portrait 430x932 "ROTATE DEVICE TO LANDSCAPE" Guard!
                    page.screenshot(path=str(shot_2_portrait))

                step_info = page.evaluate(
                    """(expectPortrait) => {
                      const g = window.__IB_GAME__;
                      const r = g.renderer;
                      if (!expectPortrait) {
                        g.stepFrame(1 / 60);
                      }
                      const guardEl = document.querySelector('.ib-portrait-guard');
                      const cs = guardEl ? window.getComputedStyle(guardEl) : null;
                      const guardVisible = Boolean(
                        guardEl &&
                        cs &&
                        cs.display !== 'none' &&
                        cs.visibility !== 'hidden' &&
                         parseFloat(cs.opacity || '0') > 0.85
                      );
                      const guardText = (guardEl?.textContent || '').trim();
                      const bk = r.getVramByteBreakdown();
                      const fb = expectPortrait
                        ? { drawingBufferW: r.gl?.drawingBufferWidth || 0, drawingBufferH: r.gl?.drawingBufferHeight || 0, nonBlackPixelRatio: 1.0, meanLum: 0.1 }
                        : window.__ibSampleFramebuffer();
                      return {
                        viewportW: window.innerWidth,
                        viewportH: window.innerHeight,
                        guardVisible,
                        guardHeadlineMatch: guardText.toUpperCase().includes('ROTATE DEVICE TO LANDSCAPE'),
                        portraitGuardActive: Boolean(g._portraitGuardActive),
                        rendererPortraitPaused: Boolean(r.isPortraitPaused),
                        contextLostCount: r._contextLostCount || 0,
                        totalMB: bk.totalMB,
                        totalDecimalMB: bk.totalDecimalMB,
                        fboBytes: bk.fboBytes,
                        ...fb,
                      };
                    }""",
                    expect_portrait,
                )
                step_info["step"] = step_label
                orientation_steps.append(step_info)

                if expect_portrait:
                    if (
                        not step_info["guardVisible"]
                        or not step_info["guardHeadlineMatch"]
                        or not step_info["portraitGuardActive"]
                        or not step_info["rendererPortraitPaused"]
                        or step_info["drawingBufferH"] > step_info["drawingBufferW"]
                    ):
                        failures.append(f"Gate 3 Portrait guard or FBO pause failed at {step_label}: {step_info}")
                else:
                    if (
                        step_info["guardVisible"]
                        or step_info["portraitGuardActive"]
                        or step_info["nonBlackPixelRatio"] < 0.70
                    ):
                        failures.append(f"Gate 3 Landscape recovery or non-black frame check failed at {step_label}: {step_info}")

                if step_info["contextLostCount"] != 0 or step_info["totalMB"] > 135.0 or step_info["totalDecimalMB"] > 135.0:
                    failures.append(f"Gate 3 context loss or >135 MB spike during {step_label}: {step_info}")

            report["gate3_orientationThrash"] = orientation_steps
            print(
                f"[Gate 3/5] Orientation Thrash 430x932 <-> 932x430 x2 passed: "
                f"{[ (s['step'], 'guard=' + str(s['guardVisible']), 'nonBlack=' + str(s['nonBlackPixelRatio']), str(s['totalMB']) + 'MiB') for s in orientation_steps ]}",
                flush=True,
            )

            # =========================================================================
            # GATE 4: Forced Hardware `WEBGL_lose_context` -> `restoreContext()` Mid-Story & Mid-Combat
            # =========================================================================
            # 4A: Mid-Story (`EXPLORATION` in `NODE_11`)
            loss_explore = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  await g.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
                  g.stepFrame(1 / 60);

                  const gl = g.renderer.gl;
                  const loseExt = gl.getExtension('WEBGL_lose_context');
                  if (!loseExt) return { supported: false };

                  loseExt.loseContext();
                  await new Promise((r) => setTimeout(r, 100));
                  const lostObserved = Boolean(gl.isContextLost() || g.renderer._isContextLost);

                  const t0 = performance.now();
                  const restoredEventPromise = new Promise((resolve) => {
                    const timer = setTimeout(resolve, 2000);
                    g.renderer.canvas.addEventListener('webglcontextrestored', () => {
                      clearTimeout(timer);
                      resolve();
                    }, { once: true });
                  });
                  loseExt.restoreContext();
                  await restoredEventPromise;
                  await g.getContextRecoveryPromise();
                  g.stepFrame(1 / 60);
                  const recoveryMs = Number((performance.now() - t0).toFixed(1));

                  const fb = window.__ibSampleFramebuffer();
                  const bk = g.renderer.getVramByteBreakdown();
                  const snap = g.getMobileDiagnosticsSnapshot();
                  return {
                    supported: true,
                    lostObserved,
                    recoveryMs,
                    phase: g.phase,
                    hasArena: Boolean(g.sceneActors.arena),
                    hasSiris: Boolean(g.sceneActors.siris),
                    contextRestoredCount: snap.contextRestoredCount,
                    totalMB: bk.totalMB,
                    cpuImageBitmapBytes: bk.cpuImageBitmapBytes,
                    ...fb,
                  };
                }"""
            )

            # 4B: Mid-Combat (`COMBAT` in `NODE_11` Raidriar Duel)
            loss_combat = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  await g.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
                  g.stepFrame(1 / 60);
                  if (g.combatFSM?.titan) {
                    g.combatFSM.titan.hp = Math.max(250, g.combatFSM.titan.hp);
                  }
                  const prePlayerHP = g.combatFSM?.player?.hp || 0;
                  const preTitanHP = g.combatFSM?.titan?.hp || 0;

                  const gl = g.renderer.gl;
                  const loseExt = gl.getExtension('WEBGL_lose_context');
                  if (!loseExt) return { supported: false };

                  loseExt.loseContext();
                  await new Promise((r) => setTimeout(r, 100));
                  const lostObserved = Boolean(gl.isContextLost() || g.renderer._isContextLost);

                  const t0 = performance.now();
                  const restoredEventPromise = new Promise((resolve) => {
                    const timer = setTimeout(resolve, 2000);
                    g.renderer.canvas.addEventListener('webglcontextrestored', () => {
                      clearTimeout(timer);
                      resolve();
                    }, { once: true });
                  });
                  loseExt.restoreContext();
                  await restoredEventPromise;
                  await g.getContextRecoveryPromise();
                  g.stepFrame(1 / 60);
                  const recoveryMs = Number((performance.now() - t0).toFixed(1));

                  const fb = window.__ibSampleFramebuffer();
                  const bk = g.renderer.getVramByteBreakdown();
                  const snap = g.getMobileDiagnosticsSnapshot();
                  const hudShieldVisible = Boolean(document.querySelector('[data-shield-btn]')?.offsetParent !== null);
                  return {
                    supported: true,
                    lostObserved,
                    recoveryMs,
                    phase: g.phase,
                    hasArena: Boolean(g.sceneActors.arena),
                    hasSiris: Boolean(g.sceneActors.siris),
                    hasTitan: Boolean(g.sceneActors.titan),
                    hudShieldVisible,
                    hpPreserved: g.combatFSM?.player?.hp === prePlayerHP && g.combatFSM?.titan?.hp === preTitanHP,
                    contextRestoredCount: snap.contextRestoredCount,
                    totalMB: bk.totalMB,
                    cpuImageBitmapBytes: bk.cpuImageBitmapBytes,
                    ...fb,
                  };
                }"""
            )

            # Capture Timeline Screenshot 3: Post-`WEBGL_lose_context` Restored Combat Duel!
            page.screenshot(path=str(shot_3_restored))

            report["gate4_webglContextLossRecovery"] = {
                "explorationNode11": loss_explore,
                "combatNode11": loss_combat,
            }
            print(
                f"[Gate 4/5] Forced WEBGL_lose_context recovery: "
                f"Explore({loss_explore.get('recoveryMs')}ms, nonBlack={loss_explore.get('nonBlackPixelRatio')}, lum={loss_explore.get('meanLum')}) | "
                f"Combat({loss_combat.get('recoveryMs')}ms, restoredCount={loss_combat.get('contextRestoredCount')}, "
                f"nonBlack={loss_combat.get('nonBlackPixelRatio')}, lum={loss_combat.get('meanLum')})",
                flush=True,
            )

            for label, res in [("EXPLORATION", loss_explore), ("COMBAT", loss_combat)]:
                if (
                    not res.get("supported")
                    or not res.get("lostObserved")
                    or res.get("recoveryMs", 9999) >= 1500.0
                    or res.get("nonBlackPixelRatio", 0) < 0.65
                    or res.get("meanLum", 0) <= 0.03
                    or res.get("composerReadW") != res.get("drawingBufferW")
                    or not res.get("composerReadDepth")
                    or not res.get("hasArena")
                    or not res.get("hasSiris")
                    or res.get("totalMB", 999) > 135.0
                ):
                    failures.append(f"Gate 4 {label} WEBGL_lose_context recovery failed: {res}")
            if (
                loss_combat.get("contextRestoredCount", 0) < 2
                or not loss_combat.get("hasTitan")
                or not loss_combat.get("hudShieldVisible")
                or not loss_combat.get("hpPreserved")
            ):
                failures.append(f"Gate 4 COMBAT actor/HUD/HP preservation failed: {loss_combat}")

            # =========================================================================
            # GATE 5: Hanging 30s TLS Blackhole Cellular Socket Reload (< 3.0s Cold Reload + Story!)
            # =========================================================================
            server_proc.terminate()
            server_proc.wait(timeout=5.0)

            cert_file = CERT_DIR / "lan_cert.pem"
            key_file = CERT_DIR / "lan_key.pem"
            blackhole_srv = HangingTlsBlackholeServer(
                host="127.0.0.1",
                port=https_port,
                cert_file=cert_file,
                key_file=key_file,
                stall_sec=30.0,
            )
            blackhole_srv.start()

            t_blackhole0 = time.perf_counter()
            page.reload(wait_until="domcontentloaded", timeout=10000)
            page.wait_for_function("() => Boolean(window.__IB_GAME__?.sceneActors?.arena)", timeout=8000)

            blackhole_story = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  // Transition Title -> Solo Campaign Story (NODE_00 / NODE_01) while server stalls 30s!
                  await g.enterNode('NODE_01', { autoEngage: false, skipWalk: true });
                  g.renderer.warmSceneGPU();
                  g.stepFrame(1 / 60);
                  const fb = window.__ibSampleFramebuffer();
                  return {
                    phase: g.phase,
                    nodeId: g.slot?.currentNodeId || null,
                    swControlled: Boolean(navigator.serviceWorker?.controller),
                    hasArena: Boolean(g.sceneActors.arena),
                    hasSiris: Boolean(g.sceneActors.siris),
                    emptySceneFrames: g.getMobileDiagnosticsSnapshot().emptySceneFrames,
                    pinnedBlobCount: g.getMobileDiagnosticsSnapshot().onDevicePack.pinnedBlobCount,
                    ...fb,
                  };
                }"""
            )
            reload_and_story_sec = round(time.perf_counter() - t_blackhole0, 3)

            # Verify HTTP 206 Partial Content .m4a & .mp4 slicing & WebAudio decode purely from sw.js + IndexedDB while blackhole stalls!
            blackhole_audio = page.evaluate(
                """async () => {
                  const g = window.__IB_GAME__;
                  const rangeResp = await fetch('assets/audio/vo/vo_01_prologue_challenge.m4a', {
                    headers: { Range: 'bytes=0-4095' },
                  });
                  const rangeSliceBytes = (await rangeResp.arrayBuffer()).byteLength;
                  const mp4RangeResp = await fetch('assets/video/cutscenes/SCENE_01_PROLOGUE_INTRO.mp4', {
                    headers: { Range: 'bytes=0-4095' },
                  });
                  const mp4SliceBytes = (await mp4RangeResp.arrayBuffer()).byteLength;
                  const voBuf = await g.audio._loadBuffer('assets/audio/vo/vo_01_prologue_challenge.m4a');
                  const musBuf = await g.audio._loadBuffer('assets/audio/music/track_11.m4a');
                  return {
                    rangeStatus: rangeResp.status,
                    contentRange: rangeResp.headers.get('Content-Range'),
                    rangeSliceBytes,
                    mp4RangeStatus: mp4RangeResp.status,
                    mp4ContentType: mp4RangeResp.headers.get('Content-Type'),
                    mp4SliceBytes,
                    sharedRetargetFallbackCount: g.renderer?.sharedRetargetFallbackCount ?? -1,
                    voDecodedSec: voBuf ? Number(voBuf.duration.toFixed(2)) : 0,
                    musicDecodedSec: musBuf ? Number(musBuf.duration.toFixed(2)) : 0,
                  };
                }"""
            )

            gate5 = {
                "reloadAndStoryElapsedSec": reload_and_story_sec,
                "blackholeAcceptedConnections": blackhole_srv.accepted_connections,
                "blackholeTlsHandshakes": blackhole_srv.tls_handshakes,
                "blackholeRequestsSeen": blackhole_srv.requests_seen,
                "storyState": blackhole_story,
                "audio206AndDecode": blackhole_audio,
            }
            report["gate5_blackholeCellularReload"] = gate5
            print(
                f"[Gate 5/5] 30s Blackhole TLS Reload -> Title -> NODE_01 Story finished in {reload_and_story_sec}s (< 3.0s)! "
                f"stalledSocketsAccepted={blackhole_srv.accepted_connections}, "
                f"audio206={blackhole_audio['rangeStatus']} mp4_206={blackhole_audio['mp4RangeStatus']} "
                f"sharedFallback={blackhole_audio['sharedRetargetFallbackCount']} "
                f"(VO={blackhole_audio['voDecodedSec']}s, Music={blackhole_audio['musicDecodedSec']}s), "
                f"nonBlack={blackhole_story['nonBlackPixelRatio']}",
                flush=True,
            )

            if reload_and_story_sec >= 3.0:
                failures.append(f"Gate 5 blackhole reload + Story exceeded 3.0s budget: {reload_and_story_sec}s ({gate5})")
            if blackhole_srv.accepted_connections < 1:
                failures.append(f"Gate 5 blackhole server did not receive stalled reload socket attempt: {gate5}")
            if (
                not blackhole_story.get("swControlled")
                or not blackhole_story.get("hasArena")
                or not blackhole_story.get("hasSiris")
                or blackhole_story.get("emptySceneFrames", 1) > 0
                or blackhole_story.get("nonBlackPixelRatio", 0) < 0.65
                or blackhole_story.get("pinnedBlobCount", -1) != 0
            ):
                failures.append(f"Gate 5 blackhole Story transition state/frame check failed: {blackhole_story}")
            if (
                blackhole_audio.get("rangeStatus") != 206
                or blackhole_audio.get("rangeSliceBytes") != 4096
                or blackhole_audio.get("mp4RangeStatus") != 206
                or blackhole_audio.get("mp4ContentType") != "video/mp4"
                or blackhole_audio.get("mp4SliceBytes") != 4096
                or blackhole_audio.get("sharedRetargetFallbackCount") != 0
                or blackhole_audio.get("voDecodedSec", 0) <= 0
                or blackhole_audio.get("musicDecodedSec", 0) <= 0
            ):
                failures.append(f"Gate 5 blackhole 206 Range / MP4 / native-anim / WebAudio decode failed: {blackhole_audio}")

            real_errors = [
                e
                for e in (console_errors + page_errors)
                if "__ib_telemetry" not in e
                and "Load failed" not in e
                and "cancelled" not in e.lower()
                and "aborted" not in e.lower()
                and "timed out" not in e.lower()
                and "could not connect" not in e.lower()
            ]
            report["consoleAndPageErrors"] = real_errors
            if real_errors:
                failures.append(f"Unexpected WebKit console/page errors: {real_errors}")

            ctx.close()
            browser.close()

        if args.artifact_dir:
            art_dir = Path(args.artifact_dir)
            art_dir.mkdir(parents=True, exist_ok=True)
            for src_shot in (
                shot_0_loading,
                shot_1b_freescan,
                shot_1c_prologue,
                shot_1d_windup,
                shot_1e_framing,
                shot_1f_vfx,
                shot_1_throne,
                shot_2_portrait,
                shot_3_restored,
            ):
                if src_shot.exists():
                    shutil.copy2(src_shot, art_dir / src_shot.name)

    finally:
        if blackhole_srv is not None:
            blackhole_srv.stop()
        if server_proc.poll() is None:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=3.0)
            except subprocess.TimeoutExpired:
                server_proc.kill()
        if "gate1_httpsServiceWorkerAndInstall" in report:
            AUDIT_OUT.write_text(json.dumps(report, indent=2), encoding="utf-8")
        if telemetry_existed_before:
            TELEMETRY_LOG_PATH.write_bytes(telemetry_bytes_before)
        elif TELEMETRY_LOG_PATH.exists():
            try:
                TELEMETRY_LOG_PATH.unlink()
            except OSError:
                pass

    if failures:
        for f in failures:
            print(f"  FAIL: {f}", flush=True)
        return 1
    print(
        "  ALL 5 GATES PASSED: HTTPS sw.js v45 (631/631, 0 Blobs), <=135 MB VRAM Budget, "
        "Live Portrait<->Landscape Thrash, Forced WEBGL_lose_context Recovery & <3.0s 30s-Blackhole Reload!",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
