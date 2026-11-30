/**
 * Cycle 12 iPhone / iPad Native `WKWebView` Swift Wrapper & Offline PWA Touch / Safe-Area / WebAudio Parity Suite
 * (`tests/test_ios_pwa_parity.mjs`)
 *
 * Verifies:
 *   1. `public/manifest.json` & `public/manifest.webmanifest` 1:1 parity, `display: "fullscreen"` / `"standalone"`,
 *      `orientation: "landscape"`, and real PNG icon binary dimensions (`180x180`, `512x512`).
 *   2. `public/index.html` `viewport-fit=cover`, standalone PWA meta tags, Three.js ESM importmap resolution,
 *      `overscroll-behavior: none`, `touch-action: none`, `-webkit-user-select: none`, pinch-zoom guards,
 *      and iOS `24px` screen-edge back-swipe slash protection.
 *   3. `public/css/style.css` Dynamic Island `env(safe-area-inset-*)` variables & portrait rotate guard.
 *   4. `public/sw.js` syntax, 100% `CORE_SHELL_ASSETS` & `public/js/` ES module pre-cache coverage, plus full
 *      `public/assets/` tree inventory (`156` shop icons, `22` arenas, `28` titans, `9` armors, `81` `.m4a` tracks).
 *   5. Live Service Worker execution (`vm` harness): `install` pre-cache, `activate` stale-cache purge,
 *      network-first online HTML/JS freshness, offline cache fallback, and iOS WebKit HTTP `206 Partial Content`
 *      `Range: bytes=start-end` & suffix `bytes=-N` slicing on real `.m4a` audio!
 *   6. Native iOS / iPadOS `WKWebView` Swift Wrapper (`ios/InfinityBladeWrapper/`) configuration:
 *      `allowsInlineMediaPlayback = true`, `mediaTypesRequiringUserActionForPlayback = []`,
 *      `allowsBackForwardNavigationGestures = false`, `preferredScreenEdgesDeferringSystemGestures = .all`,
 *      `BundledGameSchemeHandler` `ibapp://` HTTP 206 slicing & path-traversal guard, `AVAudioSession`, and `Info.plist`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const IOS_DIR = path.join(ROOT_DIR, 'ios', 'InfinityBladeWrapper');

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, followed by IHDR chunk width (offset 16) & height (offset 20)
  assert.equal(buf[0], 0x89);
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function walkFiles(dirPath, extFilter = null) {
  const results = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extFilter));
    } else if (!extFilter || extFilter(entry.name)) {
      results.push(full);
    }
  }
  return results.sort();
}

test('1. PWA Manifest (manifest.json & manifest.webmanifest) fullscreen landscape & PNG icon binary parity', () => {
  const manifestJsonPath = path.join(PUBLIC_DIR, 'manifest.json');
  const manifestWebPath = path.join(PUBLIC_DIR, 'manifest.webmanifest');
  assert.ok(fs.existsSync(manifestJsonPath), 'public/manifest.json must exist');
  assert.ok(fs.existsSync(manifestWebPath), 'public/manifest.webmanifest must exist');

  const manifestJson = JSON.parse(fs.readFileSync(manifestJsonPath, 'utf8'));
  const manifestWeb = JSON.parse(fs.readFileSync(manifestWebPath, 'utf8'));
  assert.deepEqual(manifestJson, manifestWeb, 'manifest.json and manifest.webmanifest must stay 1:1 identical');

  assert.ok(
    manifestJson.display === 'fullscreen' || manifestJson.display === 'standalone',
    `Expected fullscreen/standalone display mode, got ${manifestJson.display}`
  );
  assert.ok(Array.isArray(manifestJson.display_override) && manifestJson.display_override.includes('fullscreen'));
  assert.ok(manifestJson.display_override.includes('standalone'));
  assert.equal(manifestJson.orientation, 'landscape');
  assert.equal(manifestJson.background_color, '#05070b');
  assert.equal(manifestJson.theme_color, '#05070b');

  const startFile = path.resolve(PUBLIC_DIR, manifestJson.start_url);
  assert.ok(fs.existsSync(startFile), `Manifest start_url target missing: ${startFile}`);

  assert.ok(Array.isArray(manifestJson.icons) && manifestJson.icons.length >= 2);
  for (const icon of manifestJson.icons) {
    const iconFile = path.resolve(PUBLIC_DIR, icon.src);
    assert.ok(fs.existsSync(iconFile), `Manifest icon missing on disk: ${icon.src}`);
    assert.equal(icon.type, 'image/png');
    const dims = readPngDimensions(iconFile);
    const [expectedW, expectedH] = icon.sizes.split('x').map(Number);
    assert.equal(dims.width, expectedW, `${icon.src} PNG width mismatch`);
    assert.equal(dims.height, expectedH, `${icon.src} PNG height mismatch`);
  }
});

test('2. index.html & style.css iOS Safari viewport-fit=cover, Dynamic Island safe-area & touch/edge-swipe guards', () => {
  const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(PUBLIC_DIR, 'css', 'style.css'), 'utf8');

  // Viewport & standalone iOS meta tags
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /user-scalable=no/);
  assert.match(html, /name="apple-mobile-web-app-capable"\s+content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-status-bar-style"\s+content="black-translucent"/);

  // Linked manifest & apple-touch-icon exist on disk
  const manifestHref = html.match(/<link\s+rel="manifest"\s+href="([^"]+)"/)?.[1];
  assert.ok(manifestHref, 'index.html must link web app manifest');
  assert.ok(fs.existsSync(path.resolve(PUBLIC_DIR, manifestHref)));

  const touchIconHref = html.match(/<link\s+rel="apple-touch-icon"[^>]*href="([^"]+)"/)?.[1];
  assert.ok(touchIconHref && fs.existsSync(path.resolve(PUBLIC_DIR, touchIconHref)));

  // ImportMap Three.js resolution check
  const importMapJson = html.match(/<script\s+type="importmap">\s*([\s\S]*?)\s*<\/script>/)?.[1];
  assert.ok(importMapJson, 'index.html must declare vendored Three.js importmap');
  const parsedMap = JSON.parse(importMapJson);
  assert.ok(fs.existsSync(path.resolve(PUBLIC_DIR, parsedMap.imports.three)));
  assert.ok(fs.existsSync(path.resolve(PUBLIC_DIR, parsedMap.imports['three/addons/'], 'loaders/GLTFLoader.js')));

  // Touch-action, rubber-band overscroll & edge-back-swipe invariants
  assert.match(html, /overscroll-behavior:\s*none/);
  assert.match(html, /touch-action:\s*none/);
  assert.match(html, /-webkit-user-select:\s*none/);
  assert.match(html, /gesturestart/);
  assert.match(html, /window\.innerWidth\s*-\s*24/, 'index.html must guard 24px left/right iOS edge-back-swipe');

  // Dynamic Island landscape safe-area CSS custom properties
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-right/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /env\(safe-area-inset-left/);
  assert.match(css, /touch-action:\s*none/);
  assert.match(css, /-webkit-user-select:\s*none/);
  assert.match(css, /\.ib-portrait-guard/);
});

test('3. sw.js CORE_SHELL_ASSETS & Full public/ Tree Coverage (156 Icons, 22 Arenas, 28 Titans, 9 Armors, 81 .m4a)', () => {
  const swSource = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  const listMatch = swSource.match(/const\s+CORE_SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(listMatch, 'sw.js must define CORE_SHELL_ASSETS');
  const coreUrls = JSON.parse(`[${listMatch[1].replace(/,\s*$/, '')}]`);

  // Every single pre-cached CORE_SHELL_ASSETS entry must resolve to a real file/dir in `public/`
  for (const rel of coreUrls) {
    const resolved = rel === './' ? path.join(PUBLIC_DIR, 'index.html') : path.resolve(PUBLIC_DIR, rel);
    assert.ok(fs.existsSync(resolved), `CORE_SHELL_ASSETS entry missing on disk: ${rel}`);
  }

  // Every ES module in `public/js/` must be included in `CORE_SHELL_ASSETS` so offline boot never 503s an import!
  const allJsFiles = walkFiles(path.join(PUBLIC_DIR, 'js'), (n) => n.endsWith('.js'));
  const coreSet = new Set(coreUrls);
  for (const absJs of allJsFiles) {
    const relUrl = './' + path.relative(PUBLIC_DIR, absJs).split(path.sep).join('/');
    assert.ok(coreSet.has(relUrl), `ES module missing from sw.js CORE_SHELL_ASSETS: ${relUrl}`);
  }

  // Verify full offline-cacheable `public/assets/` counts match canonical IB1 inventory
  const shopIcons = walkFiles(path.join(PUBLIC_DIR, 'assets/ui/icons'), (n) => n.endsWith('.webp'));
  const arenas = walkFiles(path.join(PUBLIC_DIR, 'assets/models/arenas'), (n) => n.endsWith('.glb'));
  const titans = walkFiles(path.join(PUBLIC_DIR, 'assets/models/characters'), (n) => /^titan_\d+\.glb$/.test(n));
  const sirisArmors = walkFiles(path.join(PUBLIC_DIR, 'assets/models/equipment'), (n) => /^siris_arm_\d+\.glb$/.test(n));
  const audioTracks = walkFiles(path.join(PUBLIC_DIR, 'assets/audio'), (n) => n.endsWith('.m4a'));

  assert.equal(shopIcons.length, 156, 'Expected all 156 .webp shop icons');
  assert.equal(arenas.length, 22, 'Expected all 22 Citadel & Coliseum arena .glb stages');
  assert.equal(titans.length, 28, 'Expected all 28 bespoke Titan .glb models');
  assert.equal(sirisArmors.length, 9, 'Expected all 9 Siris armor .glb rigs');
  assert.equal(audioTracks.length, 81, 'Expected all 81 .m4a VO/SFX/Music audio tracks');
});

test('4. Live sw.js Execution: Install Pre-Cache, Stale Purge, Network-First Dev/Offline Fallback & iOS HTTP 206 Range Slicing', async () => {
  const swSource = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  const origin = 'https://ib1.local';

  // Build in-memory CacheStorage & disk-backed network simulator
  const cacheBuckets = new Map();
  cacheBuckets.set('infinity-blade-ib1-pwa-v1-stale', new Map([['https://ib1.local/old.js', new Response('old')]]));

  const normalizeKey = (reqOrUrl) => {
    const raw = typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url;
    return new URL(raw, `${origin}/`).href;
  };

  const mockCaches = {
    async open(name) {
      if (!cacheBuckets.has(name)) cacheBuckets.set(name, new Map());
      const bucket = cacheBuckets.get(name);
      return {
        async put(reqOrUrl, resp) {
          bucket.set(normalizeKey(reqOrUrl), resp.clone());
        },
        async match(reqOrUrl) {
          const hit = bucket.get(normalizeKey(reqOrUrl));
          return hit ? hit.clone() : undefined;
        },
        async keys() {
          return [...bucket.keys()].map((u) => new Request(u));
        },
      };
    },
    async keys() {
      return [...cacheBuckets.keys()];
    },
    async delete(name) {
      return cacheBuckets.delete(name);
    },
  };

  let networkOnline = true;
  let liveHtmlOverride = null;
  const mockFetch = async (reqOrUrl) => {
    if (!networkOnline) {
      throw new TypeError('Failed to fetch (Simulated Offline Airplane Mode)');
    }
    const u = new URL(typeof reqOrUrl === 'string' ? reqOrUrl : reqOrUrl.url, `${origin}/`);
    const relPath = u.pathname === '/' ? 'index.html' : u.pathname.replace(/^\/+/, '');
    if (relPath === 'index.html' && liveHtmlOverride !== null) {
      return new Response(liveHtmlOverride, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    const diskPath = path.join(PUBLIC_DIR, relPath);
    if (!fs.existsSync(diskPath)) {
      return new Response('Not Found', { status: 404 });
    }
    const bytes = fs.readFileSync(diskPath);
    const ext = path.extname(diskPath).toLowerCase();
    const mime =
      ext === '.m4a' ? 'audio/mp4' :
      ext === '.glb' ? 'model/gltf-binary' :
      ext === '.webp' ? 'image/webp' :
      ext === '.js' ? 'text/javascript' : 'application/octet-stream';
    return new Response(bytes, { status: 200, headers: { 'Content-Type': mime } });
  };

  const listeners = new Map();
  let skippedWaiting = false;
  let claimedClients = false;
  const selfObj = {
    location: new URL(`${origin}/sw.js`),
    skipWaiting: async () => { skippedWaiting = true; },
    clients: { claim: async () => { claimedClients = true; } },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
  };

  const ctx = vm.createContext({
    self: selfObj,
    caches: mockCaches,
    fetch: mockFetch,
    Request,
    Response,
    Headers,
    URL,
    Promise,
    parseInt,
    Number,
    Math,
  });
  vm.runInContext(swSource, ctx, { filename: 'sw.js' });

  // 1) Run `install` -> pre-caches all CORE_SHELL_ASSETS
  const installPromises = [];
  listeners.get('install')({ waitUntil: (p) => installPromises.push(p) });
  await Promise.all(installPromises);
  assert.equal(skippedWaiting, true);

  // 2) Run `activate` -> deletes stale `v1` cache while preserving active v12 cache!
  const activatePromises = [];
  listeners.get('activate')({ waitUntil: (p) => activatePromises.push(p) });
  await Promise.all(activatePromises);
  assert.equal(claimedClients, true);
  assert.equal(cacheBuckets.has('infinity-blade-ib1-pwa-v1-stale'), false, 'activate must purge stale cache versions');
  assert.equal(cacheBuckets.size, 1);

  const dispatchSwFetch = async (urlStr, init = {}) => {
    const { mode, ...restInit } = init;
    const req = new Request(new URL(urlStr, `${origin}/`).href, restInit);
    if (mode) {
      Object.defineProperty(req, 'mode', { value: mode, configurable: true });
    }
    let responsePromise = null;
    const bgPromises = [];
    listeners.get('fetch')({
      request: req,
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => bgPromises.push(p),
    });
    const resp = await responsePromise;
    await Promise.all(bgPromises);
    return resp;
  };

  // 3) Network-First Online HTML/JS: live edit takes effect immediately & updates cache
  liveHtmlOverride = '<!DOCTYPE html><!-- LIVE_DEV_UPDATE_MARKER -->';
  const onlineHtmlResp = await dispatchSwFetch('/index.html');
  assert.equal(onlineHtmlResp.status, 200);
  assert.match(await onlineHtmlResp.text(), /LIVE_DEV_UPDATE_MARKER/);

  // Warm one real `.m4a` VO track and one `.glb` arena while online
  const voTrackUrl = '/assets/audio/vo/vo_03_cliff_avenge_vow.m4a';
  const realVoBytes = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/audio/vo/vo_03_cliff_avenge_vow.m4a'));
  const warmVo = await dispatchSwFetch(voTrackUrl);
  assert.equal(warmVo.status, 200);
  const warmArena = await dispatchSwFetch('/assets/models/arenas/node_01_river_bridge.glb');
  assert.equal(warmArena.status, 200);

  // 4) Switch to Airplane Mode (`networkOnline = false`) -> HTML, ES modules, GLBs & HTTP 206 Range `.m4a` all work offline!
  networkOnline = false;
  const offlineHtml = await dispatchSwFetch('/index.html', { mode: 'navigate' });
  assert.equal(offlineHtml.status, 200);
  assert.match(await offlineHtml.text(), /LIVE_DEV_UPDATE_MARKER/);

  const offlineMainJs = await dispatchSwFetch('/js/main.js');
  assert.equal(offlineMainJs.status, 200);
  assert.match(await offlineMainJs.text(), /InfinityBladeGame/);

  const offlineArena = await dispatchSwFetch('/assets/models/arenas/node_01_river_bridge.glb');
  assert.equal(offlineArena.status, 200);

  // iOS WebKit HTTP `206 Partial Content` Range request (`bytes=0-255`, `bytes=128-511`, suffix `bytes=-64`, invalid `416`)
  const range0 = await dispatchSwFetch(voTrackUrl, { headers: { Range: 'bytes=0-255' } });
  assert.equal(range0.status, 206);
  assert.equal(range0.headers.get('Content-Range'), `bytes 0-255/${realVoBytes.length}`);
  assert.equal(range0.headers.get('Content-Length'), '256');
  const slice0 = Buffer.from(await range0.arrayBuffer());
  assert.deepEqual(slice0, realVoBytes.subarray(0, 256));

  const suffixRange = await dispatchSwFetch(voTrackUrl, { headers: { Range: 'bytes=-64' } });
  assert.equal(suffixRange.status, 206);
  const suffixBuf = Buffer.from(await suffixRange.arrayBuffer());
  assert.deepEqual(suffixBuf, realVoBytes.subarray(realVoBytes.length - 64));

  const badRange = await dispatchSwFetch(voTrackUrl, { headers: { Range: `bytes=${realVoBytes.length + 500}-${realVoBytes.length + 900}` } });
  assert.equal(badRange.status, 416, 'Out-of-bounds Range header must return 416 Range Not Satisfiable');
});

test('5. Native iPhone / iPad WKWebView Swift Wrapper (ios/InfinityBladeWrapper/) & Info.plist Parity', () => {
  const gameWebViewSwift = fs.readFileSync(path.join(IOS_DIR, 'GameWebView.swift'), 'utf8');
  const appSwift = fs.readFileSync(path.join(IOS_DIR, 'InfinityBladeApp.swift'), 'utf8');
  const infoPlist = fs.readFileSync(path.join(IOS_DIR, 'Info.plist'), 'utf8');
  const readmeXcode = fs.readFileSync(path.join(IOS_DIR, 'README_XCODE.md'), 'utf8');

  // Mandatory WKWebView inline & zero-gesture media/WebAudio playback configuration
  assert.match(gameWebViewSwift, /allowsInlineMediaPlayback\s*=\s*true/);
  assert.match(gameWebViewSwift, /mediaTypesRequiringUserActionForPlayback\s*=\s*\[\s*\]/);
  assert.match(gameWebViewSwift, /setURLSchemeHandler\(BundledGameSchemeHandler\(\),\s*forURLScheme:\s*"ibapp"\)/);

  // Rubber-banding, edge-back-swipe, link-preview & system-edge-gesture deferral locks
  assert.match(gameWebViewSwift, /scrollView\.isScrollEnabled\s*=\s*false/);
  assert.match(gameWebViewSwift, /scrollView\.bounces\s*=\s*false/);
  assert.match(gameWebViewSwift, /scrollView\.contentInsetAdjustmentBehavior\s*=\s*\.never/);
  assert.match(gameWebViewSwift, /allowsBackForwardNavigationGestures\s*=\s*false/);
  assert.match(gameWebViewSwift, /allowsLinkPreview\s*=\s*false/);
  assert.match(gameWebViewSwift, /preferredScreenEdgesDeferringSystemGestures:\s*UIRectEdge\s*\{\s*\.all\s*\}/);
  assert.match(gameWebViewSwift, /prefersHomeIndicatorAutoHidden:\s*Bool\s*\{\s*true\s*\}/);
  assert.match(gameWebViewSwift, /AVAudioSession\.sharedInstance\(\)/);

  // BundledGameSchemeHandler MIME coverage, path-traversal guard & HTTP 206 byte-range slicing
  for (const ext of ['html', 'css', 'js', 'json', 'webmanifest', 'glb', 'webp', 'png', 'm4a']) {
    assert.match(gameWebViewSwift, new RegExp(`"${ext}":`));
  }
  assert.match(gameWebViewSwift, /hasPrefix\(publicRoot\.standardizedFileURL\.path\)/);
  assert.match(gameWebViewSwift, /statusCode:\s*206/);
  assert.match(gameWebViewSwift, /"Content-Range":\s*"bytes /);

  // SwiftUI App container & Info.plist landscape-only fullscreen flags
  assert.match(appSwift, /\.ignoresSafeArea\(\.all\)/);
  assert.match(appSwift, /\.statusBar\(hidden:\s*true\)/);
  assert.match(appSwift, /\.persistentSystemOverlays\(\.hidden\)/);

  assert.match(infoPlist, /<key>UIRequiresFullScreen<\/key>\s*<true\/>/);
  assert.match(infoPlist, /<key>UIStatusBarHidden<\/key>\s*<true\/>/);
  assert.match(infoPlist, /UIInterfaceOrientationLandscapeLeft/);
  assert.match(infoPlist, /UIInterfaceOrientationLandscapeRight/);
  assert.doesNotMatch(infoPlist, /UIInterfaceOrientationPortrait/, 'iOS Info.plist must lock strictly to Landscape');
  assert.ok(readmeXcode.length > 100);
});

test('6. Cycle 25 Live Ephemeral-Port serve_https_lan.py HTTP 200 / 206 Partial Content / HEAD / MIME / SIGTERM End-to-End Gate', async () => {
  const { spawn } = await import('node:child_process');
  const http = await import('node:http');

  const venvPy = path.join(ROOT_DIR, '.venv', 'bin', 'python');
  const pythonBin = fs.existsSync(venvPy) ? venvPy : 'python3';
  const serverScript = path.join(ROOT_DIR, 'scripts', 'serve_https_lan.py');

  // Spawn a real child `serve_https_lan.py` process on 127.0.0.1 with ephemeral OS port `--port 0`
  const proc = spawn(pythonBin, [serverScript, '--host', '127.0.0.1', '--port', '0', '--stdio-rpc'], {
    cwd: ROOT_DIR,
    env: { ...process.env, IB_QUIET_LOGS: '1', PYTHONUNBUFFERED: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let stdoutAcc = '';
  let stdoutLineBuf = '';
  let stderrAcc = '';
  let nextRpcId = 1;
  let useStdioFallback = false;
  const pendingRpc = new Map();

  proc.stderr.on('data', (chunk) => {
    stderrAcc += chunk.toString('utf8');
  });

  proc.stdout.on('data', (chunk) => {
    const str = chunk.toString('utf8');
    stdoutAcc += str;
    stdoutLineBuf += str;
    let nlIdx;
    while ((nlIdx = stdoutLineBuf.indexOf('\n')) >= 0) {
      const line = stdoutLineBuf.slice(0, nlIdx).trim();
      stdoutLineBuf = stdoutLineBuf.slice(nlIdx + 1);
      if (line.startsWith('STDIO_HTTP_RESP:')) {
        const parsed = JSON.parse(line.slice('STDIO_HTTP_RESP:'.length));
        const waiter = pendingRpc.get(parsed.id);
        if (waiter) {
          pendingRpc.delete(parsed.id);
          if (parsed.error) waiter.reject(new Error(parsed.error));
          else waiter.resolve(Buffer.from(parsed.rawRespB64, 'base64'));
        }
      }
    }
  });

  const waitForBoundPort = () =>
    new Promise((resolve, reject) => {
      const mExisting = stdoutAcc.match(/HTTP\s+server listening on http:\/\/localhost:(\d+)/);
      if (mExisting) {
        resolve(Number(mExisting[1]));
        return;
      }
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for serve_https_lan.py banner (stdout=${stdoutAcc}, stderr=${stderrAcc})`));
      }, 5000);

      proc.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      proc.on('exit', (code, sig) => {
        clearTimeout(timer);
        reject(new Error(`serve_https_lan.py exited prematurely (code=${code}, sig=${sig}, stderr=${stderrAcc})`));
      });
      const onData = () => {
        const m = stdoutAcc.match(/HTTP\s+server listening on http:\/\/localhost:(\d+)/);
        if (m) {
          clearTimeout(timer);
          proc.stdout.off('data', onData);
          resolve(Number(m[1]));
        }
      };
      proc.stdout.on('data', onData);
    });

  const parseRawHttp11Response = (rawBuf) => {
    const sep = Buffer.from('\r\n\r\n');
    const idx = rawBuf.indexOf(sep);
    assert.ok(idx >= 0, 'Expected CRLFCRLF header boundary in HTTP/1.1 wire response');
    const headText = rawBuf.subarray(0, idx).toString('latin1');
    const body = rawBuf.subarray(idx + 4);
    const lines = headText.split('\r\n');
    const statusMatch = lines[0].match(/^HTTP\/1\.\d\s+(\d+)/);
    assert.ok(statusMatch, `Invalid HTTP status line: ${lines[0]}`);
    const headers = {};
    for (let i = 1; i < lines.length; i += 1) {
      const colon = lines[i].indexOf(':');
      if (colon > 0) {
        const k = lines[i].slice(0, colon).trim().toLowerCase();
        const v = lines[i].slice(colon + 1).trim();
        headers[k] = v;
      }
    }
    return { status: Number(statusMatch[1]), headers, body };
  };

  const stdioHttpRequest = (port, method, urlPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const id = nextRpcId++;
      const hdrLines = [`Host: 127.0.0.1:${port}`, 'Connection: close'];
      for (const [k, v] of Object.entries(headers)) {
        hdrLines.push(`${k}: ${v}`);
      }
      const rawHttp = `${method} ${urlPath} HTTP/1.1\r\n${hdrLines.join('\r\n')}\r\n\r\n`;
      pendingRpc.set(id, {
        resolve: (rawRespBuf) => resolve(parseRawHttp11Response(rawRespBuf)),
        reject,
      });
      proc.stdin.write(JSON.stringify({ id, rawHttp }) + '\n');
    });

  const tcpHttpRequest = (port, method, urlPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          method,
          path: urlPath,
          headers: { Connection: 'close', ...headers },
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: Buffer.concat(chunks),
            });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });

  const rawHttpRequest = async (port, method, urlPath, headers = {}) => {
    if (!useStdioFallback) {
      try {
        return await tcpHttpRequest(port, method, urlPath, headers);
      } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EACCES')) {
          useStdioFallback = true;
        } else {
          throw err;
        }
      }
    }
    return stdioHttpRequest(port, method, urlPath, headers);
  };

  let exitPromise = null;
  try {
    const port = await waitForBoundPort();
    assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, `Invalid ephemeral port: ${port}`);

    exitPromise = new Promise((resolve) => {
      proc.once('exit', (code, signal) => resolve({ code, signal }));
    });

    // 1) Root HTML (`GET /` & `HEAD /index.html`) + Service Worker (`/sw.js`) + Manifest (`/manifest.webmanifest`)
    const diskHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'));
    const getHtml = await rawHttpRequest(port, 'GET', '/');
    assert.equal(getHtml.status, 200);
    assert.match(String(getHtml.headers['content-type']), /^text\/html/i);
    assert.equal(getHtml.headers['accept-ranges'], 'bytes');
    assert.equal(Number(getHtml.headers['content-length']), diskHtml.length);
    assert.deepEqual(getHtml.body, diskHtml);

    const headHtml = await rawHttpRequest(port, 'HEAD', '/index.html');
    assert.equal(headHtml.status, 200);
    assert.match(String(headHtml.headers['content-type']), /^text\/html/i);
    assert.equal(headHtml.headers['accept-ranges'], 'bytes');
    assert.equal(Number(headHtml.headers['content-length']), diskHtml.length);
    assert.equal(headHtml.body.length, 0, 'HEAD request must return 0 body bytes');

    const diskSw = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'));
    const getSw = await rawHttpRequest(port, 'GET', '/sw.js');
    assert.equal(getSw.status, 200);
    assert.match(String(getSw.headers['content-type']), /^text\/javascript/i);
    assert.equal(getSw.headers['service-worker-allowed'], '/');
    assert.deepEqual(getSw.body, diskSw);

    const diskManifest = fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'));
    const getManifest = await rawHttpRequest(port, 'GET', '/manifest.webmanifest');
    assert.equal(getManifest.status, 200);
    assert.match(String(getManifest.headers['content-type']), /^application\/manifest\+json/i);
    assert.deepEqual(getManifest.body, diskManifest);

    // 2) Binary `.glb` (`model/gltf-binary`) & `.webp` (`image/webp`) GET + HEAD parity
    const diskGlb = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/models/equipment/wpn_43.glb'));
    const getGlb = await rawHttpRequest(port, 'GET', '/assets/models/equipment/wpn_43.glb');
    assert.equal(getGlb.status, 200);
    assert.equal(getGlb.headers['content-type'], 'model/gltf-binary');
    assert.equal(getGlb.headers['accept-ranges'], 'bytes');
    assert.equal(Number(getGlb.headers['content-length']), diskGlb.length);
    assert.deepEqual(getGlb.body, diskGlb);

    const headGlb = await rawHttpRequest(port, 'HEAD', '/assets/models/equipment/wpn_43.glb');
    assert.equal(headGlb.status, 200);
    assert.equal(headGlb.headers['content-type'], 'model/gltf-binary');
    assert.equal(Number(headGlb.headers['content-length']), diskGlb.length);
    assert.equal(headGlb.body.length, 0);

    const diskWebp = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/ui/icons/wpn_43.webp'));
    const getWebp = await rawHttpRequest(port, 'GET', '/assets/ui/icons/wpn_43.webp');
    assert.equal(getWebp.status, 200);
    assert.equal(getWebp.headers['content-type'], 'image/webp');
    assert.equal(getWebp.headers['accept-ranges'], 'bytes');
    assert.deepEqual(getWebp.body, diskWebp);

    // 3) iOS Safari `<audio>` HTTP 200 + HTTP 206 Partial Content Range Slicing (`bytes=0-1023`, mid-range, suffix, HEAD, 416)
    const diskM4a = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/audio/music/track_01.m4a'));
    const fullM4a = await rawHttpRequest(port, 'GET', '/assets/audio/music/track_01.m4a');
    assert.equal(fullM4a.status, 200);
    assert.equal(fullM4a.headers['content-type'], 'audio/mp4');
    assert.equal(fullM4a.headers['accept-ranges'], 'bytes');
    assert.deepEqual(fullM4a.body, diskM4a);

    const range1024 = await rawHttpRequest(port, 'GET', '/assets/audio/music/track_01.m4a', {
      Range: 'bytes=0-1023',
    });
    assert.equal(range1024.status, 206);
    assert.equal(range1024.headers['content-type'], 'audio/mp4');
    assert.equal(range1024.headers['accept-ranges'], 'bytes');
    assert.equal(range1024.headers['content-range'], `bytes 0-1023/${diskM4a.length}`);
    assert.equal(Number(range1024.headers['content-length']), 1024);
    assert.deepEqual(range1024.body, diskM4a.subarray(0, 1024));

    const headRange = await rawHttpRequest(port, 'HEAD', '/assets/audio/music/track_01.m4a', {
      Range: 'bytes=0-1023',
    });
    assert.equal(headRange.status, 206);
    assert.equal(headRange.headers['content-range'], `bytes 0-1023/${diskM4a.length}`);
    assert.equal(Number(headRange.headers['content-length']), 1024);
    assert.equal(headRange.body.length, 0);

    const diskVo = fs.readFileSync(path.join(PUBLIC_DIR, 'assets/audio/vo/vo_03_cliff_avenge_vow.m4a'));
    const midVo = await rawHttpRequest(port, 'GET', '/assets/audio/vo/vo_03_cliff_avenge_vow.m4a', {
      Range: 'bytes=256-767',
    });
    assert.equal(midVo.status, 206);
    assert.equal(midVo.headers['content-range'], `bytes 256-767/${diskVo.length}`);
    assert.equal(midVo.body.length, 512);
    assert.deepEqual(midVo.body, diskVo.subarray(256, 768));

    const suffixVo = await rawHttpRequest(port, 'GET', '/assets/audio/vo/vo_03_cliff_avenge_vow.m4a', {
      Range: 'bytes=-128',
    });
    assert.equal(suffixVo.status, 206);
    assert.equal(
      suffixVo.headers['content-range'],
      `bytes ${diskVo.length - 128}-${diskVo.length - 1}/${diskVo.length}`
    );
    assert.deepEqual(suffixVo.body, diskVo.subarray(diskVo.length - 128));

    const invalidRange = await rawHttpRequest(port, 'GET', '/assets/audio/vo/vo_03_cliff_avenge_vow.m4a', {
      Range: `bytes=${diskVo.length + 1000}-${diskVo.length + 2000}`,
    });
    assert.equal(invalidRange.status, 416);
    assert.equal(invalidRange.headers['content-range'], `bytes */${diskVo.length}`);

    // 4) 404 Not Found & Path-Traversal Security Guard
    const missing = await rawHttpRequest(port, 'GET', '/assets/models/equipment/nonexistent_999.glb');
    assert.equal(missing.status, 404);

    const traversal = await rawHttpRequest(port, 'GET', '/%2e%2e/scripts/serve_https_lan.py');
    assert.equal(traversal.status, 404, 'Path traversal outside public/ must strictly return 404');

    // 5) Graceful SIGTERM Shutdown -> Clean Exit Code 0
    proc.kill('SIGTERM');
    const exitInfo = await Promise.race([
      exitPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('SIGTERM shutdown timed out')), 3000)),
    ]);
    assert.equal(exitInfo.code, 0, `Expected clean exit code 0 on SIGTERM, got code=${exitInfo.code} signal=${exitInfo.signal}`);
    assert.match(stdoutAcc, /Shutting down\./);
  } finally {
    if (proc.exitCode === null && proc.signalCode === null) {
      proc.kill('SIGKILL');
    }
  }
});

test('7. Cycle 28 Turnkey package.json Scripts, Mac + iPhone README Guide Accuracy & Xcode Wrapper Source Completeness', () => {
  // 1) Verify package.json exists, preserves ESM ("type": "module"), has $0 zero runtime npm dependencies, and defines turnkey scripts
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  assert.ok(fs.existsSync(pkgPath), 'Root package.json must exist');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

  assert.equal(pkg.type, 'module', 'package.json must preserve "type": "module"');
  assert.equal(
    Object.keys(pkg.dependencies || {}).length,
    0,
    'package.json must maintain zero external runtime npm dependencies'
  );
  assert.ok(pkg.scripts && typeof pkg.scripts === 'object', 'package.json must define scripts');

  for (const reqScript of ['start', 'serve', 'test', 'audit:critic']) {
    assert.ok(
      typeof pkg.scripts[reqScript] === 'string' && pkg.scripts[reqScript].trim().length > 0,
      `package.json missing required script "${reqScript}"`
    );
  }

  assert.equal(
    pkg.scripts.start,
    'python3 scripts/serve_https_lan.py --host 0.0.0.0 --port 8090',
    'npm start must launch serve_https_lan.py on 0.0.0.0:8090'
  );
  assert.match(pkg.scripts.serve, /scripts\/serve_https_lan\.py.*--port\s+8090/);
  assert.match(pkg.scripts.test, /^node\s+--test\s+tests\//);
  assert.match(pkg.scripts['audit:critic'], /tools\/qa\/vlm_blind_quality_critic\.py/);

  // Verify every script target referenced in package.json physically exists on disk
  assert.ok(fs.existsSync(path.join(ROOT_DIR, 'scripts', 'serve_https_lan.py')));
  assert.ok(fs.existsSync(path.join(ROOT_DIR, 'tools', 'qa', 'vlm_blind_quality_critic.py')));
  const testSuiteFiles = walkFiles(path.join(ROOT_DIR, 'tests'), (n) => /^test_.*\.mjs$/.test(n));
  assert.ok(testSuiteFiles.length >= 13, `Expected >= 13 test_*.mjs suites in tests/, got ${testSuiteFiles.length}`);

  // 2) Verify README.md turnkey Mac + iPhone/iPad PWA + Xcode + Controls + Accessibility + Story Routes + QA accuracy
  const readmePath = path.join(ROOT_DIR, 'README.md');
  assert.ok(fs.existsSync(readmePath), 'Root README.md must exist');
  const readme = fs.readFileSync(readmePath, 'utf8');

  // Turnkey CLI commands, autonomous playtest URLs (?bot=zeta & ?bot=human) & local URLs
  assert.match(readme, /\bnpm start\b/);
  assert.match(readme, /python3 scripts\/serve_https_lan\.py --host 0\.0\.0\.0 --port 8090/);
  assert.match(readme, /http:\/\/localhost:8090/);
  assert.match(readme, /http:\/\/localhost:8090\/\?bot=zeta/);
  assert.match(readme, /http:\/\/localhost:8090\/\?bot=human/);
  assert.match(readme, /MOSS-Zeta/i);
  assert.match(readme, /1\.0x/);
  assert.match(readme, /200ms/);
  assert.match(readme, /250ms/);
  assert.match(readme, /\bnpm run serve\b/);
  assert.match(readme, /\bnpm test\b/);
  assert.match(readme, /\bnpm run audit:critic\b/);

  // Wireless iPhone / iPad PWA & offline 21x21 QR workflow
  assert.match(readme, /21×21|21x21/);
  assert.match(readme, /Play on iPhone \/ iPad/);
  assert.match(readme, /Add to Home Screen/);
  assert.match(readme, /public\/sw\.js/);

  // Native Xcode $0.00 Personal Team wrapper
  assert.match(readme, /ios\/InfinityBladeWrapper\//);
  assert.match(readme, /\$0\.00/);
  assert.match(readme, /Personal Team/);
  assert.match(readme, /WKWebView/);

  // All 3 input modalities + Accessibility + Canonical Story Routes & Arena Modes
  for (const requiredTopic of [
    'Touch',
    'Keyboard',
    'Gamepad',
    'DualSense',
    'MFi',
    'Okabe-Ito',
    'Reduced Motion',
    'Large Subtitles',
    'Ending A',
    'Ending B',
    'Ending C',
    'Negative Bloodlines',
    'Kuero',
    'Gortoel',
    'Ealoseum',
    'Archarin',
    'NewGame+',
    'Survivor',
    'Multiplayer',
  ]) {
    assert.ok(
      readme.includes(requiredTopic),
      `README.md must document canonical feature/topic "${requiredTopic}"`
    );
  }

  // Every repository path mentioned in README.md must resolve on disk (including ?bot=zeta & ?bot=human harnesses)
  for (const relRepoPath of [
    'scripts/serve_https_lan.py',
    'scripts/play_on_mac_and_iphone.sh',
    'scripts/build_all_assets.sh',
    'public/sw.js',
    'public/js/qa/moss_zeta_realtime_harness.js',
    'public/js/qa/human_playtest_bot.js',
    'ios/InfinityBladeWrapper',
    'ios/InfinityBladeWrapper/README_XCODE.md',
  ]) {
    assert.ok(
      readme.includes(relRepoPath) && fs.existsSync(path.join(ROOT_DIR, relRepoPath)),
      `README.md referenced path missing or undocumented: ${relRepoPath}`
    );
  }

  // Explicitly verify sw.js CORE_SHELL_ASSETS pre-caches moss_zeta_realtime_harness.js for 100% offline ?bot=zeta
  const swText = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  assert.match(
    swText,
    /['"]\.\/js\/qa\/moss_zeta_realtime_harness\.js['"]/,
    'public/sw.js CORE_SHELL_ASSETS must pre-cache ./js/qa/moss_zeta_realtime_harness.js'
  );

  // 3) Verify ios/InfinityBladeWrapper/ source completeness & structural integrity
  const requiredIosFiles = [
    'InfinityBladeApp.swift',
    'GameWebView.swift',
    'Info.plist',
    'README_XCODE.md',
  ];
  for (const fname of requiredIosFiles) {
    const fpath = path.join(IOS_DIR, fname);
    assert.ok(fs.existsSync(fpath), `Missing Xcode wrapper file: ios/InfinityBladeWrapper/${fname}`);
    const content = fs.readFileSync(fpath, 'utf8');
    assert.ok(content.trim().length > 100, `ios/InfinityBladeWrapper/${fname} must be non-trivial`);

    if (fname.endsWith('.swift')) {
      const opens = (content.match(/\{/g) || []).length;
      const closes = (content.match(/\}/g) || []).length;
      assert.ok(opens >= 2 && opens === closes, `${fname} must have balanced Swift braces (${opens} vs ${closes})`);
    }
  }

  const appSwift = fs.readFileSync(path.join(IOS_DIR, 'InfinityBladeApp.swift'), 'utf8');
  const webSwift = fs.readFileSync(path.join(IOS_DIR, 'GameWebView.swift'), 'utf8');
  const plistXml = fs.readFileSync(path.join(IOS_DIR, 'Info.plist'), 'utf8');

  assert.match(appSwift, /@main\s+struct\s+InfinityBladeApp:\s*App/);
  assert.match(appSwift, /GameWebViewContainer\(\)/);
  assert.match(webSwift, /final\s+class\s+BundledGameSchemeHandler:\s*NSObject,\s*WKURLSchemeHandler/);
  assert.match(webSwift, /struct\s+GameWebViewContainer:\s*UIViewControllerRepresentable/);
  assert.match(webSwift, /ibapp:\/\/local\/index\.html/);
  assert.match(plistXml, /<\?xml\s+version="1\.0"/);
  assert.match(plistXml, /<plist\s+version="1\.0">/);
  assert.match(plistXml, /<\/plist>/);
});

test('8. Cycle 31 iOS Multi-Touch Shield/Dodge Hold Isolation, WebKit "interrupted" AudioContext Recovery & Turnkey InfinityBlade.xcodeproj + run_ios_simulator.sh Gate', async () => {
  // 1) Verify WebAudioMixer recovers from iOS Safari / WKWebView non-standard `"interrupted"` AudioContext state
  //    (triggered on physical iPhones after Control Center, Lock Screen, or incoming call interruptions)
  const { WebAudioMixer } = await import('../public/js/audio/webaudio_mixer.js');
  const mixer = new WebAudioMixer();
  let resumeCalled = 0;
  let silentBufferStarted = 0;
  mixer.ctx = {
    state: 'interrupted',
    destination: {},
    async resume() {
      resumeCalled += 1;
      this.state = 'running';
    },
    createBuffer() {
      return {};
    },
    createBufferSource() {
      return {
        buffer: null,
        connect() {},
        start() {
          silentBufferStarted += 1;
        },
      };
    },
  };
  const unlocked = await mixer.unlockAudio();
  assert.equal(unlocked, true, 'unlockAudio() must recover iOS Safari "interrupted" AudioContext to "running"');
  assert.equal(resumeCalled, 1, 'unlockAudio() must invoke ctx.resume() when state === "interrupted"');
  assert.equal(silentBufferStarted, 1, 'unlockAudio() must prime iOS hardware output pipeline once with 1-sample silent buffer');

  // 2) Verify CombatHUD multi-touch isolation: holding Finger 1 on Center Shield Block while Finger 2 taps & lifts
  //    elsewhere on the screen (firing window `touchend` with `e.pointerId === undefined`) MUST NOT drop Shield Block!
  const combatHudSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'js/ui/combat_hud.js'), 'utf8');
  assert.match(combatHudSrc, /activeTouchId/, 'CombatHUD bindHoldControl must track activeTouchId for iOS TouchEvents');
  assert.match(combatHudSrc, /ourTouchStillDown\s*&&\s*!ourTouchLifted/, 'CombatHUD must keep hold active when a second touch lifts');

  // 3) Verify turnkey Xcode project (`InfinityBlade.xcodeproj/project.pbxproj`) & `scripts/run_ios_simulator.sh`
  const pbxprojPath = path.join(IOS_DIR, 'InfinityBlade.xcodeproj', 'project.pbxproj');
  assert.ok(fs.existsSync(pbxprojPath), 'Missing turnkey Xcode project: ios/InfinityBladeWrapper/InfinityBlade.xcodeproj/project.pbxproj');
  const pbxproj = fs.readFileSync(pbxprojPath, 'utf8');
  assert.match(pbxproj, /InfinityBladeApp\.swift/);
  assert.match(pbxproj, /GameWebView\.swift/);
  assert.match(pbxproj, /path = \.\.\/\.\.\/public;/);
  assert.match(pbxproj, /PRODUCT_BUNDLE_IDENTIFIER = com\.local\.infinityblade\.ib1;/);
  assert.match(pbxproj, /SUPPORTED_PLATFORMS = "iphoneos iphonesimulator";/);

  const simLauncherPath = path.join(ROOT_DIR, 'scripts', 'run_ios_simulator.sh');
  assert.ok(fs.existsSync(simLauncherPath), 'Missing official iOS Simulator launcher: scripts/run_ios_simulator.sh');
  const simLauncher = fs.readFileSync(simLauncherPath, 'utf8');
  assert.match(simLauncher, /xcrun simctl/);
  assert.match(simLauncher, /xcodebuild/);
  assert.match(simLauncher, /CODE_SIGNING_ALLOWED=NO/);
});

test('9. Cycle 32 Physical iPhone GPU Fast-Path, DPR Clamp, Atomic Wi-Fi Prefetch, VRAM LRU Eviction & Live Wireless Telemetry Gate', async () => {
  const { detectMobileGPUFastPath, InfinityBladeRenderer } = await import('../public/js/engine/renderer_pbr.js');

  // 1) Verify mobile GPU fast-path detection for iPhone, iPadOS (MacIntel + touch), Android, and Desktop Mac
  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        platform: 'iPhone',
        maxTouchPoints: 5,
      },
    });
    assert.equal(detectMobileGPUFastPath(), true, 'iPhone Safari UA must activate mobile GPU fast-path');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15',
        platform: 'MacIntel',
        maxTouchPoints: 5,
      },
    });
    assert.equal(detectMobileGPUFastPath(), true, 'iPadOS desktop-class UA (MacIntel + maxTouchPoints > 1) must activate mobile GPU fast-path');

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        maxTouchPoints: 0,
      },
    });
    assert.equal(detectMobileGPUFastPath(), false, 'Desktop Mac without touch points must keep full AAA EffectComposer + GTAO path');
  } finally {
    if (origNav) Object.defineProperty(globalThis, 'navigator', origNav);
  }

  // 2) Verify uncompromised 2.0x Retina maxDpr + LRU VRAM eviction protecting in-use assets
  const mobileRenderer = new InfinityBladeRenderer(null, {
    headlessThree: true,
    mobileFastPath: true,
    maxDpr: 2.0,
  });
  assert.equal(mobileRenderer.isMobileFastPath, true);
  assert.equal(mobileRenderer.maxDpr, 2.0, 'Mobile GPU fast-path must preserve full 2.0x Retina maxDpr');

  let closedBitmaps = 0;
  let disposedTextures = 0;
  let disposedGeoms = 0;
  const makeMockAsset = (lastUsedAt) => {
    const tex = {
      source: { data: { close() { closedBitmaps += 1; } } },
      dispose() { disposedTextures += 1; },
    };
    const mat = { map: tex, dispose() {} };
    const mesh = {
      isMesh: true,
      geometry: { dispose() { disposedGeoms += 1; } },
      material: mat,
    };
    return {
      _lastUsedAt: lastUsedAt,
      parsed: { dummy: true },
      threeTemplate: {
        scene: {
          traverse(fn) {
            fn(mesh);
          },
        },
        animations: [{}],
      },
    };
  };

  const activeArena = makeMockAsset(10);
  const oldArena1 = makeMockAsset(1);
  const oldTitan1 = makeMockAsset(2);
  const activeWeapon = makeMockAsset(11);
  mobileRenderer.assetCache.set('./assets/models/arenas/node_01_river_bridge.glb', activeArena);
  mobileRenderer.assetCache.set('./assets/models/arenas/node_00_prologue_throne.glb', oldArena1);
  mobileRenderer.assetCache.set('./assets/models/characters/titan_07.glb', oldTitan1);
  mobileRenderer.assetCache.set('./assets/models/equipment/wpn_01.glb', activeWeapon);

  // Mark activeArena & attached activeWeapon as live in-scene instances
  mobileRenderer.instances.add({
    _assetRef: activeArena,
    attachments: new Map([['weapon', { instance: { _assetRef: activeWeapon } }]]),
  });

  const evictedCount = mobileRenderer.evictUnusedAssets();
  assert.equal(evictedCount, 2, 'evictUnusedAssets() on mobile must evict unreferenced arena + Titan while keeping active scene & gear');
  assert.equal(closedBitmaps, 2, 'evictUnusedAssets() must call ImageBitmap.close() on evicted embedded textures');
  assert.equal(disposedTextures, 2);
  assert.equal(disposedGeoms, 2);
  assert.equal(mobileRenderer.assetCache.has('./assets/models/arenas/node_01_river_bridge.glb'), true);
  assert.equal(mobileRenderer.assetCache.has('./assets/models/equipment/wpn_01.glb'), true);
  assert.equal(mobileRenderer.assetCache.has('./assets/models/arenas/node_00_prologue_throne.glb'), false);
  assert.equal(mobileRenderer.assetCache.has('./assets/models/characters/titan_07.glb'), false);

  // 3) Verify 382.4 MiB on-device asset_manifest.json + DeviceAssetStore + warmSceneGPU + HTTP/1.1 ETag & /__ib_telemetry
  const { normalizeAssetPath } = await import('../public/js/engine/device_asset_store.js');
  assert.equal(normalizeAssetPath('./assets/models/arenas/node_01_river_bridge.glb?v=2'), 'assets/models/arenas/node_01_river_bridge.glb');
  assert.equal(normalizeAssetPath('http://192.168.1.10:8090/assets/ui/icons/wpn_43.webp'), 'assets/ui/icons/wpn_43.webp');

  const manifestPath = path.join(PUBLIC_DIR, 'assets', 'asset_manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'Missing deterministic on-device asset_manifest.json');
  const assetManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.ok(assetManifest.totalFiles >= 530, `Expected >= 530 asset files in asset_manifest.json, got ${assetManifest.totalFiles}`);
  assert.ok(assetManifest.totalMiB >= 350, `Expected >= 350 MiB total asset pack, got ${assetManifest.totalMiB}`);
  for (const entry of assetManifest.files) {
    assert.ok(fs.existsSync(path.join(PUBLIC_DIR, entry.path)), `Manifest entry missing on disk: ${entry.path}`);
  }

  const mainSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'js/main.js'), 'utf8');
  assert.match(mainSrc, /installGameOnDevice/, 'main.js must expose installGameOnDevice() for persistent on-device installation');
  assert.match(mainSrc, /warmSceneGPU/, 'main.js must pre-warm shaders and textures via warmSceneGPU() during scene loads');
  assert.match(mainSrc, /_prefetchUrlsParallel/, 'main.js must prefetch .glb URLs in parallel BEFORE clearScene()');
  assert.match(mainSrc, /_bloodlineVowStagePromise/, 'main.js must synchronize Bloodline 1 card background staging with BLOODLINE_CARD_COMPLETE');
  assert.match(mainSrc, /\/__ib_telemetry/, 'main.js must stream mobile diagnostics beacons to /__ib_telemetry');

  const lanServerSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'serve_https_lan.py'), 'utf8');
  assert.match(lanServerSrc, /protocol_version\s*=\s*"HTTP\/1\.1"/, 'serve_https_lan.py must use HTTP/1.1 Keep-Alive');
  assert.match(lanServerSrc, /If-None-Match/, 'serve_https_lan.py must support ETag -> 304 Not Modified');
  assert.match(lanServerSrc, /\/__ib_telemetry\/latest/, 'serve_https_lan.py must expose /__ib_telemetry/latest');

  const swSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  assert.match(swSrc, /infinity-blade-ib1-pwa-v3\d/, 'sw.js must bump cache version to v33+ so physical iPhones purge stale caches');
});
