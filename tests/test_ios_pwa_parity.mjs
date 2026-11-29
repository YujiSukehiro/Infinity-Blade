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
