/**
 * Infinity Blade (2010, v1.0–v1.4) — Offline-Capable iOS Safari Progressive Web App Service Worker (`sw.js`)
 *
 * Features:
 *  1. Pre-caches 100% of core HTML, CSS, Manifests, Vendored Three.js, Data JSONs, and all ES2024 Game/UI/Audio
 *     modules on `install` for instant offline boot on iPhone & iPad Home-Screen PWAs.
 *  2. Network-first strategy for HTML/JS/CSS/JSON when online (ensuring live updates take effect immediately)
 *     paired with dynamic runtime caching + background `PRECACHE_URLS` / `GET_CACHE_TELEMETRY` support across
 *     all `156` `.webp` shop icons, `22` arena `.glb`s, `28` titan `.glb`s, `9` `siris_arm_*.glb`s, `73` PBR `.webp`
 *     textures, and `81` `.m4a` VO/SFX/Music tracks.
 *  3. Spec-compliant HTTP `206 Partial Content` (`Range: bytes=start-end` & suffix `bytes=-N`) slicing from
 *     cached ArrayBuffers — mandatory for iOS Safari / WebKit `.m4a` audio decoding when offline!
 */

const CACHE_NAME = "infinity-blade-ib1-pwa-v34";
const LEGACY_CACHE_NAMES = [
  "infinity-blade-ib1-pwa-v1",
  "infinity-blade-ib1-pwa-v2",
  "infinity-blade-ib1-pwa-v3",
];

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
  "./js/audio/sound_engine.js",
  "./js/audio/webaudio_mixer.js",
  "./js/combat/combat_fsm.js",
  "./js/combat/combo_tracker.js",
  "./js/combat/enemy_ai.js",
  "./js/combat/gestures.js",
  "./js/combat/magic_runes.js",
  "./js/data/castle_graph.js",
  "./js/data/dialogue_pangean.js",
  "./js/data/enemies_db.js",
  "./js/data/items_db.js",
  "./js/data/spells_db.js",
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
  "./js/game/bloodlines.js",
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
];

const IMMUTABLE_BINARY_EXT_RE = /\.(glb|webp|png|jpg|jpeg|m4a|wav)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      let cursor = 0;
      const workerCount = Math.min(6, CORE_SHELL_ASSETS.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (cursor < CORE_SHELL_ASSETS.length) {
            const url = CORE_SHELL_ASSETS[cursor++];
            if (!url) break;
            try {
              const resp = await fetch(url, { cache: "no-cache" });
              if (resp && resp.ok && resp.status === 200) {
                await cache.put(url, resp);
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
      await self.clients.claim();
    })()
  );
});

/**
 * Builds a spec-compliant `206 Partial Content` response from a full cached Response.
 */
async function buildRangeResponse(request, fullResponse) {
  const rangeHeader = request.headers.get("range");
  if (!rangeHeader || !fullResponse) {
    return fullResponse;
  }
  const arrayBuf = await fullResponse.arrayBuffer();
  const total = arrayBuf.byteLength;
  const match = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
  if (!match) {
    return new Response(null, {
      status: 416,
      statusText: "Range Not Satisfiable",
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  let start = match[1] ? parseInt(match[1], 10) : 0;
  let end = match[2] ? parseInt(match[2], 10) : total - 1;
  if (!match[1] && match[2]) {
    const suffixLen = parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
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
  const contentType = fullResponse.headers.get("Content-Type") || "audio/mp4";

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

async function fetchFullAndCache(cache, cleanUrl) {
  const netResp = await fetch(cleanUrl);
  if (netResp && netResp.ok && netResp.status === 200) {
    await cache.put(cleanUrl, netResp.clone());
  }
  return netResp;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isRange = req.headers.has("range");

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);

      // 1. iOS WebKit Audio/Media HTTP 206 Range Requests (.m4a VO, SFX, Music)
      if (isRange) {
        let fullResp =
          (await cache.match(req.url)) ||
          (await cache.match(url.pathname)) ||
          (await cache.match(`.${url.pathname}`));
        if (!fullResp) {
          try {
            fullResp = await fetchFullAndCache(cache, req.url);
          } catch {
            return new Response("Offline", { status: 503 });
          }
        }
        if (fullResp && fullResp.status === 200) {
          return buildRangeResponse(req, fullResp.clone());
        }
        return fetch(req);
      }

      // 2. Network-first for HTML / ES Modules / CSS / JSON (instant dev/release freshness + offline fallback),
      //    and Stale-While-Revalidate / Network-with-Offline-Fallback for binary .glb / .webp / .png / .m4a assets!
      const isBinaryAsset = IMMUTABLE_BINARY_EXT_RE.test(url.pathname);
      if (isBinaryAsset) {
        const cachedBin =
          (await cache.match(req)) ||
          (await cache.match(url.pathname)) ||
          (await cache.match(`.${url.pathname}`));
        if (cachedBin) {
          // Refresh silently in background if online
          event.waitUntil(
            fetch(req)
              .then((net) => {
                if (net && net.ok && net.status === 200) return cache.put(req, net.clone());
                return undefined;
              })
              .catch(() => {})
          );
          return cachedBin;
        }
      }

      try {
        const net = await fetch(req, isBinaryAsset ? undefined : { cache: "no-cache" });
        if (net && net.ok && net.status === 200) {
          await cache.put(req, net.clone());
          return net;
        }
      } catch {
        // Offline fallback below
      }

      const cached =
        (await cache.match(req)) ||
        (await cache.match(url.pathname)) ||
        (await cache.match(`.${url.pathname}`));
      if (cached) return cached;

      if (req.mode === "navigate") {
        const cachedIndex = (await cache.match("./index.html")) || (await cache.match("./"));
        if (cachedIndex) return cachedIndex;
      }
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
        let cachedCount = 0;
        for (const u of data.urls) {
          const existing = await cache.match(u);
          if (!existing) {
            try {
              const r = await fetchFullAndCache(cache, u);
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
