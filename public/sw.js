/**
 * Ebbsworn — Offline-Capable iOS Safari Progressive Web App Service Worker (`sw.js`)
 *
 * Features:
 *  1. Pre-caches 100% of core HTML, CSS, Manifests, Vendored Three.js, Data JSONs, and all ES2024 Game/UI/Audio
 *     modules on `install` for instant offline boot on iPhone & iPad Home-Screen PWAs.
 *  2. Network-first strategy for HTML/JS/CSS/JSON when online (ensuring live updates take effect immediately)
 *     paired with dynamic runtime caching + background `PRECACHE_URLS` / `GET_CACHE_TELEMETRY` support across
 *     all `156` `.webp` shop icons, `22` arena `.glb`s, `28` foe `.glb`s, `9` `hero_arm_*.glb`s, `73` PBR `.webp`
 *     textures, and `81` `.m4a` VO/SFX/Music tracks.
 *  3. Spec-compliant HTTP `206 Partial Content` (`Range: bytes=start-end` & suffix `bytes=-N`) slicing from
 *     cached ArrayBuffers — mandatory for iOS Safari / WebKit `.m4a` audio decoding when offline!
 */

const CACHE_NAME = "ebbsworn-pwa-v1";
const LEGACY_CACHE_NAMES = [
  "infinity-blade-ib1-pwa-v1", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v2", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v3", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v37", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v38", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v39", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v40", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v41", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v42", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v43", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v44", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v45", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v46", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v47", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v48", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v49", // LEGACY-KEEP
  "infinity-blade-ib1-pwa-v50", // LEGACY-KEEP
];

const DB_NAME = "ebb_asset_pack_v1";
const LEGACY_DB_NAMES = ["ib_device_asset_pack_v1"]; // LEGACY-KEEP
const DB_VERSION = 2;
const STORE_ASSETS = "assets";
const STORE_BLOBS = "blobs";
const STORE_META = "meta";
const META_KEY = "install_state_v1";
const SHELL_FETCH_TIMEOUT_MS = 1600;
const TELEMETRY_FETCH_TIMEOUT_MS = 500;
const SHELL_BLACKHOLE_COOLDOWN_MS = 8000;
const nowMs = () => (typeof Date !== "undefined" && typeof Date.now === "function" ? Date.now() : 0);
let _blackholeUntilMs = 0;

const idb = typeof indexedDB !== "undefined" ? indexedDB : self.indexedDB;
const AbortControllerCtor =
  typeof AbortController !== "undefined" ? AbortController : self.AbortController;
const setTimer = typeof setTimeout !== "undefined" ? setTimeout : self.setTimeout;
const clearTimer = typeof clearTimeout !== "undefined" ? clearTimeout : self.clearTimeout;

const CORE_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./manifest.webmanifest",
  "./css/style.css",
  "./vendor/three/build/three.core.js",
  "./vendor/three/build/three.module.js",
  "./vendor/three/examples/jsm/environments/RoomEnvironment.js",
  "./vendor/three/examples/jsm/loaders/GLTFLoader.js",
  "./vendor/three/examples/jsm/math/SimplexNoise.js",
  "./vendor/three/examples/jsm/postprocessing/EffectComposer.js",
  "./vendor/three/examples/jsm/postprocessing/GTAOPass.js",
  "./vendor/three/examples/jsm/postprocessing/MaskPass.js",
  "./vendor/three/examples/jsm/postprocessing/OutputPass.js",
  "./vendor/three/examples/jsm/postprocessing/Pass.js",
  "./vendor/three/examples/jsm/postprocessing/RenderPass.js",
  "./vendor/three/examples/jsm/postprocessing/SMAAPass.js",
  "./vendor/three/examples/jsm/postprocessing/ShaderPass.js",
  "./vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js",
  "./vendor/three/examples/jsm/shaders/CopyShader.js",
  "./vendor/three/examples/jsm/shaders/GTAOShader.js",
  "./vendor/three/examples/jsm/shaders/LuminosityHighPassShader.js",
  "./vendor/three/examples/jsm/shaders/OutputShader.js",
  "./vendor/three/examples/jsm/shaders/PoissonDenoiseShader.js",
  "./vendor/three/examples/jsm/shaders/SMAAShader.js",
  "./vendor/three/examples/jsm/utils/BufferGeometryUtils.js",
  "./vendor/three/examples/jsm/utils/SkeletonUtils.js",
  "./js/main.js",
  "./js/audio/character_audio_profiles.js",
  "./js/audio/combat_vocals.js",
  "./js/audio/sound_engine.js",
  "./js/audio/webaudio_mixer.js",
  "./js/combat/combat_fsm.js",
  "./js/combat/combo_tracker.js",
  "./js/combat/enemy_ai.js",
  "./js/combat/gestures.js",
  "./js/combat/magic_runes.js",
  "./js/data/castle_graph.js",
  "./js/data/dialogue_skerrant.js",
  "./js/data/enemies_db.js",
  "./js/data/items_db.js",
  "./js/data/media_registry.js",
  "./js/data/spells_db.js",
  "./js/engine/arena_pano.js",
  "./js/engine/camera_rails.js",
  "./js/engine/device_asset_store.js",
  "./js/engine/gltf_loader.js",
  "./js/engine/math.js",
  "./js/engine/pbr_shaders.js",
  "./js/engine/post_fx.js",
  "./js/engine/renderer_pbr.js",
  "./js/engine/vfx_trails.js",
  "./js/game/achievements.js",
  "./js/game/animation_manifest.js",
  "./js/game/ebbs.js",
  "./js/game/combat_state_machine.js",
  "./js/game/cutscene_director.js",
  "./js/game/progression_xp.js",
  "./js/game/save_system.js",
  "./js/input/gamepad_controller.js",
  "./js/qa/human_playtest_bot.js",
  "./js/qa/moss_zeta_realtime_harness.js",
  "./js/ui/arena_pvp_hud.js",
  "./js/ui/character_store_ui.js",
  "./js/ui/combat_hud.js",
  "./js/ui/cutscene_player.js",
  "./js/ui/exploration_hud.js",
  "./js/ui/store_inventory_modal.js",
  "./js/ui/title_options_ui.js",
  "./js/ui/title_screen.js",
  "./js/ui/ui_manager.js",
  "./js/ui/victory_defeat_modals.js",
  "./js/world/castle_graph.js",
  "./js/world/cutscene_director.js",
  "./js/world/exploration_controller.js",
  "./js/world/save_system.js",
  "./assets/ui/app_icon_180.png",
  "./assets/ui/app_icon_512.png",
  "./assets/ui/title_logo.png",
  "./assets/ui/store_olive_backdrop.png",
  "./assets/ui/shield_crest.png",
  "./assets/ui/rune_atlas.png",
  "./assets/textures/textures_manifest.json",
  "./assets/textures/sky_panoramas.json",
  "./assets/data/items_catalog.json",
  "./assets/data/enemies_catalog.json",
  "./assets/data/castle_nodes.json",
  "./assets/data/voice_lines.json",
  "./assets/data/media_registry.json",
  "./assets/arenas/index.json",
];

const IMMUTABLE_BINARY_EXT_RE = /\.(glb|webp|png|jpg|jpeg|m4a|mp4|wav)$/i;

function getScopeBaseUrl() {
  const regScope = self.registration && self.registration.scope;
  if (regScope) {
    const s = String(regScope);
    return s.endsWith("/") ? s : `${s}/`;
  }
  return new URL("./", self.location.href).href;
}

function getScopePath() {
  const p = new URL(getScopeBaseUrl()).pathname || "/";
  return p.endsWith("/") ? p : `${p}/`;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const scopeBase = getScopeBaseUrl();
      let cursor = 0;
      const workerCount = Math.min(6, CORE_SHELL_ASSETS.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < CORE_SHELL_ASSETS.length) {
            const url = CORE_SHELL_ASSETS[cursor++];
            if (!url) break;
            try {
              const targetUrl = new URL(url, scopeBase).href;
              const resp = await fetch(targetUrl, { cache: "no-cache" });
              if (resp && resp.ok && resp.status === 200) {
                await cache.put(targetUrl, resp);
              }
            } catch {
              // Ignore transient shell pre-cache error; runtime fetch still caches on demand
            }
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      );
      // Explicitly drop every cache name an older install may have used, and the old asset database.
      await Promise.all(LEGACY_CACHE_NAMES.map((k) => caches.delete(k).catch(() => false)));
      try {
        for (const legacyDb of LEGACY_DB_NAMES) idb?.deleteDatabase?.(legacyDb);
      } catch {}
      await self.clients.claim();
    })()
  );
});

let _dbPromise = null;
let _liveManifestHashes = null;
let _manifestHashesInitPromise = null;

function ingestManifestJson(manifestObj) {
  if (!manifestObj || !Array.isArray(manifestObj.files)) return;
  const map = new Map();
  // on-demand films (`onDemand`) are never precached, but a copy kept after streaming is still checked against its hash
  const onDemand = Array.isArray(manifestObj.onDemand) ? manifestObj.onDemand : [];
  for (const f of [...manifestObj.files, ...onDemand]) {
    if (f && typeof f.path === "string" && typeof f.hash === "string") {
      map.set(f.path, f.hash);
    }
  }
  if (map.size > 0) {
    _liveManifestHashes = map;
  }
}

function openAssetDb() {
  if (!idb || typeof idb.open !== "function") {
    return Promise.resolve(null);
  }
  if (_dbPromise) return _dbPromise;

  _dbPromise = new Promise((resolve) => {
    let req;
    try {
      req = idb.open(DB_NAME, DB_VERSION);
    } catch {
      _dbPromise = null;
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ASSETS)) {
        db.createObjectStore(STORE_ASSETS, { keyPath: "path" });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: "path" });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: "key" });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      if (!db) {
        _dbPromise = null;
        resolve(null);
        return;
      }
      db.onversionchange = () => {
        try {
          db.close();
        } catch {
          // Ignore close error
        }
        _dbPromise = null;
      };
      db.onclose = () => {
        _dbPromise = null;
      };
      db.onerror = () => {
        _dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      _dbPromise = null;
      resolve(null);
    };
    req.onblocked = () => {
      _dbPromise = null;
      resolve(null);
    };
  });

  return _dbPromise;
}

function normalizeSwAssetPath(urlObjOrStr) {
  let pathname = "";
  if (typeof urlObjOrStr === "string") {
    let s = urlObjOrStr.trim();
    try {
      if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) {
        pathname = new URL(s).pathname || "";
      } else {
        pathname = s;
      }
    } catch {
      pathname = s;
    }
  } else if (urlObjOrStr && typeof urlObjOrStr.pathname === "string") {
    pathname = urlObjOrStr.pathname;
  }
  const qIdx = pathname.indexOf("?");
  if (qIdx >= 0) pathname = pathname.slice(0, qIdx);
  const hIdx = pathname.indexOf("#");
  if (hIdx >= 0) pathname = pathname.slice(0, hIdx);

  const scopePath = getScopePath();
  let rel = "";
  if (pathname.startsWith(scopePath)) {
    rel = pathname.slice(scopePath.length);
  } else if (scopePath !== "/" && pathname === scopePath.slice(0, -1)) {
    rel = "";
  } else {
    rel = pathname;
  }
  rel = rel.replace(/^(\.\/)+/, "").replace(/^\/+/, "");
  const assetsIdx = rel.indexOf("assets/");
  if (assetsIdx > 0) {
    rel = rel.slice(assetsIdx);
  }
  return rel;
}

function inferAssetMime(normPath, recMime) {
  if (recMime && typeof recMime === "string" && recMime !== "application/octet-stream") {
    return recMime;
  }
  const lower = String(normPath || "").toLowerCase();
  if (lower.endsWith(".glb")) return "model/gltf-binary";
  if (lower.endsWith(".gltf")) return "model/gltf+json";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".m4a")) return "audio/mp4";
  if (lower.endsWith(".mp3")) return "audio/mpeg";
  if (lower.endsWith(".wav")) return "audio/wav";
  if (lower.endsWith(".ogg")) return "audio/ogg";
  if (lower.endsWith(".json")) return "application/json; charset=utf-8";
  if (lower.endsWith(".webmanifest")) return "application/manifest+json; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".html")) return "text/html; charset=utf-8";
  return "application/octet-stream";
}

function toArrayBuffer(data) {
  if (!data) return null;
  if (data instanceof ArrayBuffer) {
    return data.byteLength > 0 ? data : null;
  }
  if (Object.prototype.toString.call(data) === "[object ArrayBuffer]") {
    return data.byteLength > 0 ? data : null;
  }
  if (
    ArrayBuffer.isView(data) ||
    (data.buffer && typeof data.byteOffset === "number" && typeof data.byteLength === "number")
  ) {
    if (data.byteLength <= 0) return null;
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  }
  return null;
}

async function readAssetRecordFromIdb(normPath) {
  if (!normPath) return null;
  const db = await openAssetDb();
  if (!db || !db.objectStoreNames) return null;

  const hasAssets = db.objectStoreNames.contains(STORE_ASSETS);
  const hasBlobs = db.objectStoreNames.contains(STORE_BLOBS);
  const storeList = [];
  if (hasAssets) storeList.push(STORE_ASSETS);
  if (hasBlobs) storeList.push(STORE_BLOBS);
  if (storeList.length === 0) return null;

  return new Promise((resolve) => {
    let tx;
    try {
      tx = db.transaction(storeList.length === 1 ? storeList[0] : storeList, "readonly");
    } catch {
      _dbPromise = null;
      resolve(null);
      return;
    }

    const unwrapRecord = (rec) => {
      if (!rec) return null;
      const ab = toArrayBuffer(rec.data);
      return ab ? { ...rec, data: ab } : null;
    };

    const queryBlobs = () => {
      if (!hasBlobs) {
        resolve(null);
        return;
      }
      try {
        const blobReq = tx.objectStore(STORE_BLOBS).get(normPath);
        blobReq.onsuccess = () => resolve(unwrapRecord(blobReq.result));
        blobReq.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    };

    if (hasAssets) {
      try {
        const assetReq = tx.objectStore(STORE_ASSETS).get(normPath);
        assetReq.onsuccess = () => {
          const hit = unwrapRecord(assetReq.result);
          if (hit) {
            resolve(hit);
          } else {
            queryBlobs();
          }
        };
        assetReq.onerror = () => queryBlobs();
      } catch {
        queryBlobs();
      }
    } else {
      queryBlobs();
    }
  });
}

async function readCachedManifestFromIdb() {
  const db = await openAssetDb();
  if (!db || !db.objectStoreNames || !db.objectStoreNames.contains(STORE_META)) {
    return null;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, "readonly");
      const req = tx.objectStore(STORE_META).get(META_KEY);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec && rec.manifest && typeof rec.manifest === "object") {
          ingestManifestJson(rec.manifest);
          resolve(rec.manifest);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      _dbPromise = null;
      resolve(null);
    }
  });
}

async function ensureManifestHashesLoaded() {
  if (_liveManifestHashes) return _liveManifestHashes;
  if (!_manifestHashesInitPromise) {
    _manifestHashesInitPromise = readCachedManifestFromIdb()
      .catch(() => null)
      .finally(() => {
        _manifestHashesInitPromise = null;
      });
  }
  await _manifestHashesInitPromise;
  return _liveManifestHashes;
}

function buildResponseFromArrayBuffer(request, arrayBuf, contentType) {
  const rangeHeader = request.headers.get("range");
  const total = arrayBuf.byteLength;
  if (!rangeHeader) {
    return new Response(arrayBuf, {
      status: 200,
      statusText: "OK",
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(total),
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=31536000",
      },
    });
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2]) || total <= 0) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  let start = 0;
  let end = total - 1;
  if (!match[1] && match[2]) {
    const suffixLen = parseInt(match[2], 10);
    if (Number.isNaN(suffixLen) || suffixLen <= 0) {
      return new Response(null, {
        status: 416,
        statusText: "Range Not Satisfiable",
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  } else {
    start = parseInt(match[1], 10);
    end = match[2] ? parseInt(match[2], 10) : total - 1;
  }

  if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || start > end) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  end = Math.min(end, total - 1);
  const sliced = arrayBuf.slice(start, end + 1);

  return new Response(sliced, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(sliced.byteLength),
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000",
    },
  });
}

const HOT_RANGE_TTL_MS = 12000;
let _hotRangeEntry = null;

function getHotRangeSlice(request, normPath) {
  if (!_hotRangeEntry || !normPath || _hotRangeEntry.normPath !== normPath) return null;
  const tNow = nowMs();
  if (tNow > 0 && tNow >= _hotRangeEntry.expiresAt) {
    _hotRangeEntry = null;
    return null;
  }
  return buildResponseFromArrayBuffer(request, _hotRangeEntry.arrayBuf, _hotRangeEntry.contentType);
}

function setHotRangeEntry(normPath, arrayBuf, contentType) {
  if (!normPath || !arrayBuf || !(arrayBuf.byteLength > 0)) return;
  const tNow = nowMs();
  _hotRangeEntry = {
    normPath,
    arrayBuf,
    contentType: contentType || inferAssetMime(normPath, null),
    expiresAt: (tNow > 0 ? tNow : 0) + HOT_RANGE_TTL_MS,
  };
}

/**
 * Builds a spec-compliant `206 Partial Content` response from a full cached Response,
 * memoizing the single hot ArrayBuffer for 12s so sequential WebKit Range probes slice in O(1).
 */
async function buildRangeResponse(request, fullResponse, normPath = "") {
  const rangeHeader = request.headers.get("range");
  if (!rangeHeader || !fullResponse) {
    return fullResponse;
  }
  const hotHit = getHotRangeSlice(request, normPath);
  if (hotHit) return hotHit;
  const arrayBuf = await fullResponse.arrayBuffer();
  const contentType =
    fullResponse.headers.get("Content-Type") || inferAssetMime(normPath, null) || "audio/mp4";
  setHotRangeEntry(normPath, arrayBuf, contentType);
  return buildResponseFromArrayBuffer(request, arrayBuf, contentType);
}

async function fetchWithTimeout(reqOrUrl, timeoutMs = SHELL_FETCH_TIMEOUT_MS, init = undefined) {
  const hasAbort = typeof AbortControllerCtor === "function";
  const hasSetTimer = typeof setTimer === "function";
  if (!hasSetTimer) {
    return init !== undefined ? fetch(reqOrUrl, init) : fetch(reqOrUrl);
  }
  const controller = hasAbort ? new AbortControllerCtor() : null;
  const mergedInit = controller
    ? init
      ? { ...init, signal: controller.signal }
      : { signal: controller.signal }
    : init;

  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimer(() => {
      if (controller) {
        try {
          controller.abort();
        } catch {
          // Ignore abort errors
        }
      }
      const abortErr = new Error(`Network timeout after ${timeoutMs}ms`);
      abortErr.name = "AbortError";
      reject(abortErr);
    }, timeoutMs);
  });

  const fetchPromise = mergedInit !== undefined ? fetch(reqOrUrl, mergedInit) : fetch(reqOrUrl);
  fetchPromise.catch(() => {});

  try {
    return await Promise.race([fetchPromise, timeoutPromise]);
  } finally {
    if (timer !== null && typeof clearTimer === "function") {
      clearTimer(timer);
    }
  }
}

async function matchInCache(cache, req, url, relPath = "") {
  const scopeBase = getScopeBaseUrl();
  const scopeResolved = new URL(relPath ? `./${relPath}` : "./", scopeBase).href;
  return (
    (await cache.match(req)) ||
    (await cache.match(req.url)) ||
    (await cache.match(scopeResolved)) ||
    (await cache.match(url.pathname)) ||
    (await cache.match(`.${url.pathname}`))
  );
}

async function fetchFullAndCache(cache, cleanUrl) {
  const netResp = await fetch(cleanUrl);
  if (netResp && netResp.ok && netResp.status === 200) {
    await cache.put(cleanUrl, netResp.clone());
  }
  return netResp;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const scopePath = getScopePath();
  const normPath = normalizeSwAssetPath(url);

  if (
    req.method === "POST" &&
    (normPath === "__eb_telemetry" ||
      normPath.startsWith("__eb_telemetry/") ||
      url.pathname === "/__eb_telemetry" ||
      url.pathname.startsWith("/__eb_telemetry/"))
  ) {
    event.respondWith(
      (async () => {
        try {
          const net = await fetchWithTimeout(req, TELEMETRY_FETCH_TIMEOUT_MS);
          if (net && (net.ok || net.status === 204)) {
            return net;
          }
        } catch {
          // Offline or tunnel shut down -> fast 204 no-op so background telemetry never stalls!
        }
        return new Response(null, { status: 204 });
      })()
    );
    return;
  }

  if (req.method !== "GET") return;
  if (
    scopePath !== "/" &&
    !url.pathname.startsWith(scopePath) &&
    url.pathname !== scopePath.slice(0, -1)
  ) {
    return;
  }

  const isRange = req.headers.has("range");
  const isAssetPackRequest =
    normPath.startsWith("assets/") && normPath !== "assets/asset_manifest.json";

  event.respondWith(
    (async () => {
      // 1. Unified On-Device Asset Pipeline (`assets/*` EXCEPT `assets/asset_manifest.json`):
      //    IndexedDB (`assets` || legacy `blobs` in 1 readonly tx, verifying hash freshness against manifest!)
      //    -> CacheStorage (0 bg fetch!) -> Network
      if (isAssetPackRequest) {
        if (isRange) {
          const hotResp = getHotRangeSlice(req, normPath);
          if (hotResp) return hotResp;
        }
        const idbRec = await readAssetRecordFromIdb(normPath);
        if (idbRec && idbRec.data) {
          await ensureManifestHashesLoaded();
          const expectedHash = _liveManifestHashes ? _liveManifestHashes.get(normPath) : null;
          const isStaleIdbRecord = Boolean(
            expectedHash &&
              idbRec.hash &&
              idbRec.hash !== " opportunistic" &&
              idbRec.hash !== expectedHash
          );
          const mime = inferAssetMime(normPath, idbRec.mime);
          if (!isStaleIdbRecord) {
            if (isRange) setHotRangeEntry(normPath, idbRec.data, mime);
            return buildResponseFromArrayBuffer(req, idbRec.data, mime);
          }
          // Asset hash changed in updated `asset_manifest.json`: fetch fresh from network when online,
          // falling back to existing on-device `idbRec` if offline!
          try {
            const cache = await caches.open(CACHE_NAME);
            if (isRange) {
              const netFull = await fetch(req.url, { cache: "no-cache" });
              if (netFull && netFull.ok && netFull.status === 200) {
                await cache.put(req.url, netFull.clone());
                return buildRangeResponse(req, netFull.clone(), normPath);
              }
            } else {
              const netFresh = await fetch(req, { cache: "no-cache" });
              if (netFresh && netFresh.ok && netFresh.status === 200) {
                await cache.put(req, netFresh.clone());
                return netFresh;
              }
            }
          } catch {
            // Offline while delta update pending -> serve existing on-device asset cleanly
          }
          return buildResponseFromArrayBuffer(req, idbRec.data, mime);
        }

        const cache = await caches.open(CACHE_NAME);
        const cachedResp = await matchInCache(cache, req, url, normPath);
        if (cachedResp) {
          if (isRange && cachedResp.status === 200) {
            return buildRangeResponse(req, cachedResp.clone(), normPath);
          }
          return cachedResp;
        }

        if (isRange) {
          try {
            const netRangeResp = await fetch(req);
            if (netRangeResp && (netRangeResp.status === 206 || netRangeResp.ok)) {
              if (typeof event.waitUntil === "function") {
                event.waitUntil(fetchFullAndCache(cache, req.url).catch(() => {}));
              } else {
                fetchFullAndCache(cache, req.url).catch(() => {});
              }
              if (netRangeResp.status === 200) {
                return buildRangeResponse(req, netRangeResp.clone(), normPath);
              }
              return netRangeResp;
            }
          } catch {
            return new Response("Offline", { status: 503 });
          }
          return new Response("Offline", { status: 503 });
        }

        try {
          const net = await fetch(req);
          if (net && net.ok && net.status === 200) {
            await cache.put(req, net.clone());
          }
          if (net) return net;
        } catch {
          // Offline fallback
        }
        return new Response("Offline", { status: 503 });
      }

      // 2. Shell & Manifest Requests (`navigate`, `/`, `index.html`, `.js`, `.mjs`, `.css`, `manifest.*`, `assets/asset_manifest.json`):
      //    Network-first with 1600ms AbortController timeout -> immediate CacheStorage / IDB meta fallback
      const cache = await caches.open(CACHE_NAME);
      const scopeBase = getScopeBaseUrl();
      const resolveCachedShellOrManifest = async () => {
        const hit = await matchInCache(cache, req, url, normPath);
        if (hit) return hit;
        if (normPath === "assets/asset_manifest.json") {
          const idbManifest = await readCachedManifestFromIdb();
          if (idbManifest) {
            return new Response(JSON.stringify(idbManifest), {
              status: 200,
              headers: { "Content-Type": "application/json; charset=utf-8" },
            });
          }
        }
        if (req.mode === "navigate") {
          const cachedIndex =
            (await cache.match(new URL("./index.html", scopeBase).href)) ||
            (await cache.match(new URL("./", scopeBase).href)) ||
            (await cache.match("./index.html")) ||
            (await cache.match("./"));
          if (cachedIndex) return cachedIndex;
        }
        return null;
      };

      if (_blackholeUntilMs > 0 && nowMs() < _blackholeUntilMs) {
        const fastFallback = await resolveCachedShellOrManifest();
        if (fastFallback) return fastFallback;
      }

      try {
        const net = await fetchWithTimeout(req, SHELL_FETCH_TIMEOUT_MS, { cache: "no-cache" });
        if (net && net.ok && net.status === 200) {
          _blackholeUntilMs = 0;
          if (normPath === "assets/asset_manifest.json") {
            try {
              ingestManifestJson(await net.clone().json());
            } catch {
              // Ignore malformed manifest JSON
            }
          }
          await cache.put(req, net.clone());
          return net;
        }
      } catch {
        // Timeout (`AbortError`) or offline failure -> engage short blackhole cooldown & fall back immediately!
        const tNow = nowMs();
        if (tNow > 0) _blackholeUntilMs = tNow + SHELL_BLACKHOLE_COOLDOWN_MS;
      }

      const cachedFallback = await resolveCachedShellOrManifest();
      if (cachedFallback) return cachedFallback;
      return new Response("Offline", { status: 503 });
    })()
  );
});

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data) return;
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (data.type === "PRECACHE_URLS" && Array.isArray(data.urls)) {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const scopeBase = getScopeBaseUrl();
        let cachedCount = 0;
        for (const u of data.urls) {
          const targetUrl = new URL(u, scopeBase).href;
          const existing = await cache.match(targetUrl);
          if (!existing) {
            try {
              const r = await fetchFullAndCache(cache, targetUrl);
              if (r && r.ok) cachedCount += 1;
            } catch {
              // Ignore individual offline misses
            }
          } else {
            cachedCount += 1;
          }
        }
        event.source?.postMessage?.({
          type: "PRECACHE_COMPLETE",
          cacheName: CACHE_NAME,
          count: cachedCount,
        });
      })()
    );
  } else if (data.type === "GET_CACHE_TELEMETRY") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const keys = await cache.keys();
        event.source?.postMessage?.({
          type: "CACHE_TELEMETRY",
          cacheName: CACHE_NAME,
          coreShellCount: CORE_SHELL_ASSETS.length,
          cachedEntryCount: keys.length,
        });
      })()
    );
  }
});
