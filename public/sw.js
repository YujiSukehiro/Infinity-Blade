/**
 * Infinity Blade (2010) — Offline-First iOS Safari Progressive Web App Service Worker (`sw.js`)
 * Features:
 *  1. Pre-caches core HTML/CSS/Engine/Combat/Data/UI modules on install for instant offline boot.
 *  2. Dynamically caches all binary `.glb` 3D models, `.webp`/`.png` PBR textures & shop icons,
 *     and `.m4a` AAC music/SFX/Pangean VO assets on demand (or via background `PRECACHE_URLS` message).
 *  3. Full HTTP `206 Partial Content` `Range: bytes=start-end` slicing from cached ArrayBuffers,
 *     required by iOS Safari WebKit audio/media decoders for `.m4a` playback when offline!
 */

const CACHE_NAME = "infinity-blade-ib1-pwa-v3";

const CORE_SHELL_ASSETS = [
  "./",
  "./index.html",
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
  "./js/engine/math.js",
  "./js/engine/gltf_loader.js",
  "./js/engine/pbr_shaders.js",
  "./js/engine/post_fx.js",
  "./js/engine/vfx_trails.js",
  "./js/engine/camera_rails.js",
  "./js/engine/renderer_pbr.js",
  "./js/combat/gestures.js",
  "./js/combat/combo_tracker.js",
  "./js/combat/magic_runes.js",
  "./js/combat/combat_fsm.js",
  "./js/combat/enemy_ai.js",
  "./js/data/items_db.js",
  "./js/data/spells_db.js",
  "./js/data/enemies_db.js",
  "./js/data/castle_graph.js",
  "./js/data/dialogue_pangean.js",
  "./js/game/progression_xp.js",
  "./js/game/bloodlines.js",
  "./js/game/save_system.js",
  "./js/game/achievements.js",
  "./js/audio/webaudio_mixer.js",
  "./js/ui/ui_manager.js",
  "./js/ui/title_screen.js",
  "./js/ui/cutscene_player.js",
  "./js/ui/exploration_hud.js",
  "./js/ui/combat_hud.js",
  "./js/ui/character_store_ui.js",
  "./js/ui/victory_defeat_modals.js",
  "./js/ui/arena_pvp_hud.js",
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

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CORE_SHELL_ASSETS.map(async (url) => {
          const resp = await fetch(url, { cache: "no-cache" });
          if (resp.ok && resp.status === 200) {
            await cache.put(url, resp);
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
    // Suffix byte-range-spec: bytes=-500
    const suffixLen = parseInt(match[2], 10);
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }
  if (Number.isNaN(start) || Number.isNaN(end) || start >= total || start > end) {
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

      if (isRange) {
        // Look up full un-ranged asset by URL; fetch full 200 if not yet cached
        let fullResp = await cache.match(url.pathname) || await cache.match(req.url);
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

      // Network-first for ALL HTML / JS / CSS / JSON / GLB / WebP / PNG / M4A with instant offline cache fallback
      // so updated V3 models, textures, and scripts take effect immediately whenever online!
      try {
        const net = await fetch(req, { cache: "no-cache" });
        if (net && net.ok && net.status === 200) {
          await cache.put(req, net.clone());
          return net;
        }
      } catch {
        // Offline fallback below
      }

      const cached = await cache.match(req) || await cache.match(url.pathname);
      if (cached) return cached;
      if (req.mode === "navigate") {
        const cachedIndex = await cache.match("./index.html") || await cache.match("./");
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
        for (const u of data.urls) {
          const existing = await cache.match(u);
          if (!existing) {
            try {
              await fetchFullAndCache(cache, u);
            } catch {
              // Ignore individual offline misses
            }
          }
        }
        event.source?.postMessage?.({ type: "PRECACHE_COMPLETE", count: data.urls.length });
      })()
    );
  }
});
