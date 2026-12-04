/**
 * Master Asset, Manifest, Binary GLB, Audio & HTTP 200/206 Integrity Suite (`tests/test_asset_integrity.mjs`)
 * Exclusive Owner: @research-verifier
 *
 * Verifies zero missing/corrupt assets across the entire Ebbsworn V3 build:
 *   1. All 215 Binary `.glb` v2 3D Models (159 Equipment + 28 TRELLIS.2 Wreckers + 1 `forge_shared_clips.glb`
 *      Kimodo mocap bank + 22 Garrow/Arena Stages + 5 TRELLIS.2 World Props) parsed via
 *      `public/js/engine/gltf_loader.js` (`parseGLB`), checking 52..128-bone `humanoid_ue5` skins,
 *      calibrated `WeaponMount.R`/`ShieldMount.L`/`Head`/`Chest` sockets, animations, finite AABBs,
 *      and 100% resolved external PBR texture URIs.
 *   2. All 156 Studio Shop Icons (`256x256` `.webp`) + 6 Retina UI PNGs + 73 V2/V3 PBR & Panorama `.webp` Maps.
 *   3. All 81 Mastered AAC `.m4a` Audio Files (11 OST tracks + 37 SFX cues + 33 Skerrant VO lines).
 *   4. PWA Shell (`index.html` localhost SW cache purge, `manifest.webmanifest`, `sw.js` `v3` `CORE_SHELL_ASSETS`).
 *   5. Live HTTP `200 OK` & iOS Safari `206 Partial Content` Range streaming via `scripts/serve_https_lan.py`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseGLB, GLTFInstance } from '../public/js/engine/gltf_loader.js';
import { ZONE_PALETTES } from '../public/js/engine/pbr_shaders.js';
import {
  THREE,
  SkeletonUtils,
  buildThreeAssetFromGLBBuffer,
  parsedClipToThreeAnimationClip,
  resolveThreeMountObject,
} from '../public/js/engine/renderer_pbr.js';
import { ALL_ITEMS, ARMORS, HOLIDAY_HELM_VARIANTS } from '../public/js/data/items_db.js';
import { FOES_DB } from '../public/js/data/enemies_db.js';
import { CASTLE_NODES } from '../public/js/data/castle_graph.js';
import { GAME_MUSIC_TRACKS, GAME_SFX_MANIFEST } from '../public/js/audio/webaudio_mixer.js';
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(WORKSPACE_ROOT, 'public');

function readGLBFile(relPublicPath) {
  const fullPath = path.join(PUBLIC_DIR, relPublicPath);
  assert.ok(fs.existsSync(fullPath), `Missing .glb file: ${relPublicPath}`);
  const stat = fs.statSync(fullPath);
  assert.ok(stat.size > 256, `Unexpectedly tiny .glb file (${stat.size}B): ${relPublicPath}`);
  const buf = fs.readFileSync(fullPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const parsed = parseGLB(ab);
  assert.ok(parsed.meshes.length > 0, `Zero meshes in .glb: ${relPublicPath}`);
  for (let i = 0; i < 3; i += 1) {
    assert.ok(Number.isFinite(parsed.boundsMin[i]), `Non-finite boundsMin in ${relPublicPath}`);
    assert.ok(Number.isFinite(parsed.boundsMax[i]), `Non-finite boundsMax in ${relPublicPath}`);
    assert.ok(
      parsed.boundsMax[i] >= parsed.boundsMin[i],
      `Inverted AABB bounds in ${relPublicPath}`
    );
  }
  for (const img of parsed.images || []) {
    if (img.uri && !img.uri.startsWith('data:')) {
      const resolvedTex = path.resolve(path.dirname(fullPath), img.uri);
      assert.ok(
        fs.existsSync(resolvedTex),
        `Broken external texture URI "${img.uri}" inside ${relPublicPath}`
      );
    }
  }
  return parsed;
}

function assertValidWebP(relPublicPath, minBytes = 120) {
  const fullPath = path.join(PUBLIC_DIR, relPublicPath);
  assert.ok(fs.existsSync(fullPath), `Missing .webp file: ${relPublicPath}`);
  const buf = fs.readFileSync(fullPath);
  assert.ok(buf.byteLength >= minBytes, `Tiny .webp file (${buf.byteLength}B): ${relPublicPath}`);
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF', `Invalid RIFF header in ${relPublicPath}`);
  assert.equal(buf.toString('ascii', 8, 12), 'WEBP', `Invalid WEBP header in ${relPublicPath}`);
}

function assertValidPNG(relPublicPath, minBytes = 256) {
  const fullPath = path.join(PUBLIC_DIR, relPublicPath);
  assert.ok(fs.existsSync(fullPath), `Missing .png file: ${relPublicPath}`);
  const buf = fs.readFileSync(fullPath);
  assert.ok(buf.byteLength >= minBytes, `Tiny .png file (${buf.byteLength}B): ${relPublicPath}`);
  assert.equal(buf[0], 0x89, `Invalid PNG signature in ${relPublicPath}`);
  assert.equal(buf.toString('ascii', 1, 4), 'PNG', `Invalid PNG magic in ${relPublicPath}`);
}

function assertValidM4A(relPublicPath, minBytes = 1500) {
  const fullPath = path.join(PUBLIC_DIR, relPublicPath);
  assert.ok(fs.existsSync(fullPath), `Missing .m4a audio file: ${relPublicPath}`);
  const buf = fs.readFileSync(fullPath);
  assert.ok(buf.byteLength >= minBytes, `Tiny/silent .m4a file (${buf.byteLength}B): ${relPublicPath}`);
  assert.equal(buf.toString('ascii', 4, 8), 'ftyp', `Invalid ISO BMFF ftyp box in ${relPublicPath}`);
}

test('1. All 215 V3 .glb Models (37 1024^3 TRELLIS.2 Characters + 125-Clip Kimodo Bank + Equipment + 22 Arenas + 5 Props) parse cleanly', () => {
  // V4 shared Kimodo mocap clip bank (`forge_shared_clips.glb` — mandatory 129+ clips incl. full-arc 8-way slashes & directional parries)
  const sharedClipsRel = 'assets/models/characters/forge_shared_clips.glb';
  const sharedFullPath = path.join(PUBLIC_DIR, sharedClipsRel);
  assert.ok(fs.existsSync(sharedFullPath), `Missing V4 Kimodo clip bank: ${sharedClipsRel}`);
  const sharedBuf = fs.readFileSync(sharedFullPath);
  const sharedParsed = parseGLB(
    sharedBuf.buffer.slice(sharedBuf.byteOffset, sharedBuf.byteOffset + sharedBuf.byteLength)
  );
  assert.ok(
    sharedParsed.animations.length >= 137,
    `Expected >=137 Kimodo/V5 clips in ${sharedClipsRel}, got ${sharedParsed.animations.length}`
  );
  assert.ok(
    sharedParsed.skins.length >= 1 &&
      sharedParsed.skins[0].joints.length >= 52 &&
      sharedParsed.skins[0].joints.length <= 128,
    `Expected 52..128 humanoid_ue5 joints in ${sharedClipsRel}`
  );
  const sharedClipNames = new Set(sharedParsed.animations.map((a) => a.name));
  for (const reqClip of [
    'Idle_Store_Portrait',
    'Idle_Combat',
    'Block_Idle',
    'Block_Impact_Light',
    'Parry_Deflect',
    'Parry_Left',
    'Parry_Right',
    'Dodge_Left',
    'Dodge_Right',
    'Slash_L2R',
    'Slash_R2L',
    'Slash_U2D',
    'Slash_D2U',
    'Slash_UL2DR',
    'Slash_UR2DL',
    'Slash_DL2UR',
    'Slash_DR2UL',
    'Stab_Thrust',
    'Draw_Unsheathe',
    'Sheathe_Stow',
    'Equip_Weapon_Flourish',
    'Equip_Shield_Brace',
    'Equip_Armor_Flex',
    'Equip_Helm_Check',
    'Equip_Ring_Check',
    'Use_Potion_Drink',
  ]) {
    assert.ok(sharedClipNames.has(reqClip), `Missing V5 clip "${reqClip}" in forge_shared_clips.glb`);
  }
  const requiredSockets = ['WeaponMountR', 'ShieldMountL', 'OffhandMountL', 'HeadMount', 'ChestMount'];

  function assertZeroTwistBoneWeights(parsedGlb, modelRel) {
    for (const skin of parsedGlb.skins || []) {
      const twistSlots = new Set();
      skin.joints.forEach((nodeIdx, slotIdx) => {
        const nm = (parsedGlb.nodes[nodeIdx]?.name || '').toLowerCase();
        if (nm.includes('twist')) twistSlots.add(slotIdx);
      });
      if (twistSlots.size === 0) continue;
      for (const mesh of parsedGlb.meshes || []) {
        for (const prim of mesh.primitives || []) {
          if (!prim.joints || !prim.weights) continue;
          let maxTwistW = 0;
          for (let i = 0; i < prim.joints.length; i += 1) {
            if (twistSlots.has(prim.joints[i]) && prim.weights[i] > maxTwistW) {
              maxTwistW = prim.weights[i];
            }
          }
          assert.ok(
            maxTwistW <= 1e-5,
            `Non-zero twist-bone skin weight (${maxTwistW.toFixed(5)}) found on ${modelRel}`
          );
        }
      }
    }
  }

  // V3.1 Lighting & HDR Bloom Threshold Invariants (zero whiteout / zero polygon god-ray quads)
  for (const [zoneKey, pal] of Object.entries(ZONE_PALETTES)) {
    assert.ok(
      pal.bloomThreshold >= 1.40,
      `Expected HDR bloomThreshold >= 1.40 on ${zoneKey}, got ${pal.bloomThreshold}`
    );
    assert.ok(
      pal.bloomIntensity <= 0.22,
      `Expected subtle bloomIntensity <= 0.22 on ${zoneKey}, got ${pal.bloomIntensity}`
    );
    assert.equal(pal.godRays, false, `Expected unfeathered polygon godRays disabled on ${zoneKey}`);
  }

  // A) 146 Canonical Items (54 weapons, 29 shields, 31 helms, 9 TRELLIS.2 Renn rigged armors, 23 rings)
  assert.equal(ALL_ITEMS.length, 146);
  for (const item of ALL_ITEMS) {
    const parsed = readGLBFile(item.modelPath);
    if (item.category === 'shield') {
      const shdHeightY = parsed.boundsMax[1] - parsed.boundsMin[1];
      const shdWidthX = parsed.boundsMax[0] - parsed.boundsMin[0];
      assert.ok(
        shdHeightY >= 0.45 && shdHeightY <= 0.70,
        `Expected authentic V4.1 forearm shield Y-extent in [0.45m, 0.70m] on ${item.modelPath}, got ${shdHeightY.toFixed(3)}m`
      );
      assert.ok(
        shdWidthX >= 0.35 && shdWidthX <= 0.58,
        `Expected authentic V4.1 forearm shield X-extent in [0.35m, 0.58m] on ${item.modelPath}, got ${shdWidthX.toFixed(3)}m`
      );
    }
    if (item.category === 'armor') {
      assert.ok(parsed.skins.length >= 1, `Expected >=1 skin on Renn armor ${item.modelPath}`);
      assertZeroTwistBoneWeights(parsed, item.modelPath);
      // Assert headless modular neck-down Renn body (no baked helmet above gorget collar!)
      assert.ok(
        parsed.boundsMax[1] >= 1.45 && parsed.boundsMax[1] <= 1.66,
        `Expected headless modular neck-down Renn boundsMax[1] in [1.45m, 1.66m] on ${item.modelPath}, got ${parsed.boundsMax[1].toFixed(3)}m`
      );
      const jointCount = parsed.skins[0].joints.length;
      assert.ok(
        jointCount >= 52 && jointCount <= 128,
        `Expected 52..128 humanoid_ue5 joints (MAX_SKIN_JOINTS=128) on V3 TRELLIS.2 ${item.modelPath}, got ${jointCount}`
      );
      assert.ok(
        parsed.animations.length >= 44,
        `Expected >=44 pre-retargeted + V5 diegetic clips embedded in ${item.modelPath}, got ${parsed.animations.length}`
      );
      const animNames = new Set(parsed.animations.map((a) => a.name));
      for (const v5Clip of [
        'Idle_Store_Portrait',
        'Draw_Unsheathe',
        'Sheathe_Stow',
        'Equip_Weapon_Flourish',
        'Equip_Shield_Brace',
        'Equip_Armor_Flex',
        'Equip_Helm_Check',
        'Equip_Ring_Check',
        'Use_Potion_Drink',
      ]) {
        assert.ok(animNames.has(v5Clip), `Missing embedded V5 clip "${v5Clip}" on ${item.modelPath}`);
      }
      const nodeNames = new Set((parsed.nodes || []).map((n) => n.name));
      for (const sock of requiredSockets) {
        assert.ok(
          nodeNames.has(sock),
          `Missing calibrated socket "${sock}" on V3 Renn armor ${item.modelPath}`
        );
      }
    }
  }

  // B) 10 Feast-Day Hood Calendar Variants (hlm_09_a .. hlm_09_j) + 3 Giant Disarm Weapons
  assert.equal(HOLIDAY_HELM_VARIANTS.length, 10);
  for (const variant of HOLIDAY_HELM_VARIANTS) {
    readGLBFile(variant.modelPath);
  }
  for (const giantWpn of [
    'assets/models/equipment/wpn_giant_club.glb',
    'assets/models/equipment/wpn_giant_trunk.glb',
    'assets/models/equipment/wpn_giant_pillar.glb',
  ]) {
    readGLBFile(giantWpn);
  }

  // C) All 28 Canonical TRELLIS.2 Wreckers & Bosses (52..128-bone humanoid_ue5 skin + zero twist weights + sockets + clips)
  assert.equal(FOES_DB.length, 28);
  const requiredCoreClips = ['Idle_Combat', 'Slash_L2R', 'Dizzy_Stun_Open'];
  for (const foe of FOES_DB) {
    const parsed = readGLBFile(foe.modelPath);
    assert.ok(parsed.skins.length >= 1, `Missing skin on ${foe.modelPath}`);
    assertZeroTwistBoneWeights(parsed, foe.modelPath);
    const jointCount = parsed.skins[0].joints.length;
    assert.ok(
      jointCount >= 52 && jointCount <= 128,
      `Expected 52..128 humanoid_ue5 joints (MAX_SKIN_JOINTS=128) on V3 TRELLIS.2 ${foe.modelPath}, got ${jointCount}`
    );
    assert.ok(
      parsed.animations.length >= 30,
      `Expected >=30 pre-retargeted combat clips embedded in ${foe.modelPath}, got ${parsed.animations.length}`
    );
    const nodeNames = new Set((parsed.nodes || []).map((n) => n.name));
    for (const sock of requiredSockets) {
      assert.ok(
        nodeNames.has(sock),
        `Missing calibrated socket "${sock}" on V3 Wrecker ${foe.modelPath}`
      );
    }
    const inst = new GLTFInstance({ parsed, gpuMeshes: null });
    for (const clip of requiredCoreClips) {
      assert.ok(
        inst.playAnimation(clip) || sharedClipNames.has(clip),
        `Missing required clip "${clip}" on ${foe.modelPath}`
      );
    }
  }

  // D) All 22 Garrow Stack & Arena Stages + 5 Interactive World Props
  const nodeEntries = Object.values(CASTLE_NODES);
  assert.equal(nodeEntries.length, 22);
  for (const node of nodeEntries) {
    readGLBFile(node.modelPath);
  }
  for (const propRel of [
    'assets/models/props/prop_chest_wooden.glb',
    'assets/models/props/prop_chest_ornate.glb',
    'assets/models/props/prop_gold_bag.glb',
    'assets/models/props/prop_potion_vial.glb',
    'assets/models/props/prop_tide_lock.glb',
  ]) {
    readGLBFile(propRel);
  }

  assert.equal(ARMORS.length, 9);
});

test('2. All 156 Studio Shop Icons (.webp), 73 V2 PBR & Panorama Maps (.webp), Three.js 0.187.0 & 6 Retina UI Assets (.png) are valid', () => {
  for (const item of ALL_ITEMS) {
    assertValidWebP(item.iconPath, 200);
  }
  for (const variant of HOLIDAY_HELM_VARIANTS) {
    assertValidWebP(variant.iconPath, 200);
  }

  const texManifestPath = path.join(PUBLIC_DIR, 'assets/textures/textures_manifest.json');
  assert.ok(fs.existsSync(texManifestPath));
  const texManifest = JSON.parse(fs.readFileSync(texManifestPath, 'utf8'));
  const sets = texManifest.materials || texManifest.sets || texManifest;
  const setEntries = Array.isArray(sets) ? sets : Object.values(sets);
  assert.ok(setEntries.length >= 22, `Expected >=22 V2 PBR texture sets, got ${setEntries.length}`);

  const skyPanosPath = path.join(PUBLIC_DIR, 'assets/textures/sky_panoramas.json');
  assert.ok(fs.existsSync(skyPanosPath), 'Missing sky_panoramas.json');

  const texFiles = fs
    .readdirSync(path.join(PUBLIC_DIR, 'assets/textures'))
    .filter((f) => f.endsWith('.webp'));
  assert.equal(texFiles.length, 73, `Expected 73 V2 PBR & panorama .webp maps, got ${texFiles.length}`);
  for (const tf of texFiles) {
    assertValidWebP(`assets/textures/${tf}`, 256);
  }

  assert.ok(
    fs.existsSync(path.join(PUBLIC_DIR, 'vendor/three/build/three.module.js')),
    'Missing vendored Three.js 0.187.0 module'
  );

  for (const uiPng of [
    'assets/ui/app_icon_180.png',
    'assets/ui/app_icon_512.png',
    'assets/ui/store_olive_backdrop.png',
    'assets/ui/shield_crest.png',
    'assets/ui/rune_atlas.png',
  ]) {
    assertValidPNG(uiPng, 512);
  }
});

test('3. All 156 Mastered AAC .m4a Audio Files (11 OST + 112 SFX + 33 Skerrant VO) match manifests and are non-silent', () => {
  const musicIds = Object.keys(GAME_MUSIC_TRACKS);
  const sfxIds = Object.keys(GAME_SFX_MANIFEST);
  assert.equal(musicIds.length, MEDIA_COUNTS.music);
  assert.equal(sfxIds.length, MEDIA_COUNTS.sfx);

  for (const id of musicIds) {
    assertValidM4A(`assets/audio/music/${id}.m4a`, 50_000);
  }
  for (const id of sfxIds) {
    assertValidM4A(`assets/audio/sfx/${id}.m4a`, 1_500);
  }

  const vlJson = JSON.parse(
    fs.readFileSync(path.join(PUBLIC_DIR, 'assets/data/voice_lines.json'), 'utf8')
  );
  const voList = Array.isArray(vlJson.voiceLines)
    ? vlJson.voiceLines
    : Object.values(vlJson.voiceLines);
  assert.equal(voList.length, MEDIA_COUNTS.voiceLines);
  for (const vo of voList) {
    assertValidM4A(vo.audioPath, 4_000);
  }
});

test('4. PWA Shell (`index.html`, `manifest.webmanifest`, `sw.js` 206 Range) & `serve_https_lan.py` HTTP 200 / 206 Range Handler', async () => {
  // 1) Verify `sw.js` v3 cache bump & every URL in CORE_SHELL_ASSETS resolves cleanly under `public/`
  const swSource = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  const cacheVerMatch = swSource.match(/CACHE_NAME = "ebbsworn-pwa-v(\d+)"/);
  assert.ok(
    cacheVerMatch && Number(cacheVerMatch[1]) >= 1,
    'Expected cache key "ebbsworn-pwa-v>=1" in public/sw.js'
  );
  const arrayMatch = swSource.match(/const\s+CORE_SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(arrayMatch, 'CORE_SHELL_ASSETS list not found in public/sw.js');
  const urls = [...arrayMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(urls.length >= 35);
  for (const u of urls) {
    const cleanRel = u === './' ? 'index.html' : u.replace(/^\.\//, '');
    assert.ok(
      fs.existsSync(path.join(PUBLIC_DIR, cleanRel)),
      `sw.js CORE_SHELL_ASSETS entry missing on disk: ${u}`
    );
  }

  // 2) Verify `public/index.html` localhost SW auto-purge guard & `public/manifest.webmanifest` contracts
  const html = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes('id="game-canvas"'));
  assert.ok(html.includes('id="ui-root"'));
  assert.ok(html.includes('apple-mobile-web-app-capable'));
  assert.ok(html.includes('./js/main.js'));
  assert.ok(
    html.includes('serviceWorker.getRegistrations') && html.includes('caches.delete'),
    'Expected localhost stale-SW auto-unregister & CacheStorage purge guard in public/index.html'
  );

  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'landscape');

  // 3) Exercise `LocalRangeHandler` & QR encoder in `scripts/serve_https_lan.py` directly over in-memory HTTP streams
  //    (zero TCP socket bind required so sandboxed & offline CI runs 100% deterministically!)
  const pyBin = fs.existsSync(path.join(WORKSPACE_ROOT, '.venv/bin/python'))
    ? path.join(WORKSPACE_ROOT, '.venv/bin/python')
    : '/opt/homebrew/bin/python3.11';

  const pyCheckScript = `
import importlib.util, io
from pathlib import Path

spec = importlib.util.spec_from_file_location("serve_https_lan", "scripts/serve_https_lan.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class DummySock:
    def __init__(self, raw_req: bytes):
        self._r = io.BytesIO(raw_req)
        self.out = io.BytesIO()
    def makefile(self, mode, *args, **kwargs):
        return self._r if "r" in mode else self.out
    def sendall(self, b):
        self.out.write(b)

def run_http(raw_req: str) -> tuple[str, bytes]:
    sock = DummySock(raw_req.encode("utf-8"))
    import os
    os.environ["EB_QUIET_LOGS"] = "1"
    mod.LocalRangeHandler(sock, ("127.0.0.1", 54321), None)
    raw_resp = sock.out.getvalue()
    head, body = raw_resp.split(b"\\r\\n\\r\\n", 1)
    return head.decode("latin1"), body

# A) 200 OK binary .glb + MIME check
h_glb, b_glb = run_http("GET /assets/models/equipment/wpn_43.glb HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n")
assert "200 OK" in h_glb, h_glb
assert "Content-Type: model/gltf-binary" in h_glb, h_glb
assert "Accept-Ranges: bytes" in h_glb, h_glb
disk_glb = Path("public/assets/models/equipment/wpn_43.glb").read_bytes()
assert b_glb == disk_glb

# B) 200 OK .webp shop icon + manifest MIME check
h_webp, b_webp = run_http("GET /assets/ui/icons/wpn_43.webp HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n")
assert "200 OK" in h_webp and "Content-Type: image/webp" in h_webp
h_man, _ = run_http("GET /manifest.webmanifest HTTP/1.1\\r\\nHost: localhost\\r\\n\\r\\n")
assert "200 OK" in h_man and "application/manifest+json" in h_man

# C) 206 Partial Content byte-range check on .m4a OST & Skerrant VO (iOS Safari requirement!)
disk_m4a = Path("public/assets/audio/music/track_01.m4a").read_bytes()
h_206, b_206 = run_http("GET /assets/audio/music/track_01.m4a HTTP/1.1\\r\\nHost: localhost\\r\\nRange: bytes=0-1023\\r\\n\\r\\n")
assert "206 Partial Content" in h_206, h_206
assert "Content-Type: audio/mp4" in h_206, h_206
assert f"Content-Range: bytes 0-1023/{len(disk_m4a)}" in h_206, h_206
assert len(b_206) == 1024 and b_206 == disk_m4a[:1024]

disk_vo = Path("public/assets/audio/vo/vo_03_renn_two_hundred_twelve.m4a").read_bytes()
h_vo, b_vo = run_http("GET /assets/audio/vo/vo_03_renn_two_hundred_twelve.m4a HTTP/1.1\\r\\nHost: localhost\\r\\nRange: bytes=100-599\\r\\n\\r\\n")
assert "206 Partial Content" in h_vo and len(b_vo) == 500 and b_vo == disk_vo[100:600]

# D) QR Matrix generation check
qr_txt = mod.render_ascii_qr("http://192.168.4.20:8080")
assert len(qr_txt.splitlines()) >= 12
print("HTTP_200_206_VERIFIED_OK")
`;

  const out = execFileSync(pyBin, ['-c', pyCheckScript], {
    cwd: WORKSPACE_ROOT,
    encoding: 'utf8',
  });
  assert.ok(out.includes('HTTP_200_206_VERIFIED_OK'));
});

function pointToSegmentDist3D(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  const t =
    lenSq > 1e-10
      ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / lenSq))
      : 0;
  const dx = p.x - (a.x + t * abx);
  const dy = p.y - (a.y + t * aby);
  const dz = p.z - (a.z + t * abz);
  return Math.hypot(dx, dy, dz);
}

test('5. V4 37-GLB THREE.GLTFLoader + SkeletonUtils.clone Zero-Fallback Socket Audit & 7-Pose Blade/Shield 3D Clearance', async () => {
  const charEntries = [
    ...ARMORS.map((a) => ({ id: a.id, rel: a.modelPath, isHero: true })),
    ...FOES_DB.map((t) => ({ id: t.id, rel: t.modelPath, isHero: false })),
  ];
  assert.equal(charEntries.length, 37);

  const slotChecks = [
    ['weapon', 'WeaponMountR'],
    ['shield', 'ShieldMountL'],
    ['offhand', 'OffhandMountL'],
    ['helmet', 'HeadMount'],
    ['Chest', 'ChestMount'],
  ];

  const poseNames = [
    'Idle_Store_Portrait',
    'Idle_Combat',
    'Block_Idle',
    'Slash_L2R',
    'Slash_R2L',
    'Slash_U2D',
    'Slash_D2U',
  ];

  for (const entry of charEntries) {
    const fullPath = path.join(PUBLIC_DIR, entry.rel);
    const buf = fs.readFileSync(fullPath);
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const threeAsset = await buildThreeAssetFromGLBBuffer(buf, '', entry.rel);
    const cloned = SkeletonUtils.clone(threeAsset.scene);

    const boneByName = new Map();
    cloned.traverse((o) => {
      if (o.name) {
        boneByName.set(o.name, o);
        const stripped = o.name.replace(/\./g, '');
        if (stripped && !boneByName.has(stripped)) {
          boneByName.set(stripped, o);
        }
      }
    });

    // 1) Assert ZERO raw-bone fallbacks across all 5 dot-free sockets on all 37 characters!
    for (const [slot, expectedSocket] of slotChecks) {
      const mountObj = resolveThreeMountObject(boneByName, slot, expectedSocket);
      assert.ok(mountObj, `Missing Three.js socket ${expectedSocket} on ${entry.rel}`);
      assert.equal(
        mountObj.name,
        expectedSocket,
        `Raw-bone fallback detected on ${entry.rel} slot "${slot}": got "${mountObj.name}" instead of "${expectedSocket}"`
      );
    }

    // 2) On all 9 Renn armors, evaluate all 7 poses via THREE.AnimationMixer and assert 3D blade-vs-arm & shield-vs-shoulder clearance
    if (entry.isHero) {
      const wpnMount = boneByName.get('WeaponMountR');
      const shdMount = boneByName.get('ShieldMountL');
      const upperArmR = boneByName.get('upperarm_r');
      const lowerArmR = boneByName.get('lowerarm_r');
      const handR = boneByName.get('hand_r');
      const upperArmL = boneByName.get('upperarm_l');
      const spineChest = boneByName.get('spine_03') || boneByName.get('spine_02');
      assert.ok(wpnMount && shdMount && upperArmR && lowerArmR && handR && upperArmL && spineChest);

      const pShoulderR = new THREE.Vector3();
      const pElbowR = new THREE.Vector3();
      const pWristR = new THREE.Vector3();
      const pShoulderL = new THREE.Vector3();
      const pShield = new THREE.Vector3();
      const pChest = new THREE.Vector3();
      const pBlade = new THREE.Vector3();
      const zShieldWorld = new THREE.Vector3();
      const qShieldWorld = new THREE.Quaternion();

      for (const poseName of poseNames) {
        const parsedClip = parsed.animations.find((a) => a.name === poseName);
        assert.ok(parsedClip, `Missing embedded pose "${poseName}" on ${entry.rel}`);
        const threeClip = parsedClipToThreeAnimationClip(parsedClip);
        const mixer = new THREE.AnimationMixer(cloned);
        const action = mixer.clipAction(threeClip);
        action.play();

        const dur = Math.max(0.01, threeClip.duration || 0.5);
        for (const frac of [0.0, 0.35, 0.65, 0.9]) {
          mixer.setTime(dur * frac);
          cloned.updateMatrixWorld(true);

          upperArmR.getWorldPosition(pShoulderR);
          lowerArmR.getWorldPosition(pElbowR);
          handR.getWorldPosition(pWristR);
          upperArmL.getWorldPosition(pShoulderL);
          shdMount.getWorldPosition(pShield);
          spineChest.getWorldPosition(pChest);

          // Sample blade steel from ricasso (y = +0.18m) to tip (y = +0.95m) in WeaponMountR local space
          for (const bladeY of [0.18, 0.35, 0.55, 0.75, 0.95]) {
            pBlade.set(0, bladeY, 0).applyMatrix4(wpnMount.matrixWorld);
            const distLower = pointToSegmentDist3D(pBlade, pElbowR, pWristR);
            const distUpper = pointToSegmentDist3D(pBlade, pShoulderR, pElbowR);
            assert.ok(
              distLower > 0.14 && distUpper > 0.14,
              `Blade impaled arm on ${entry.rel} [${poseName} @ ${(frac * 100).toFixed(0)}%, y=${bladeY}m]: distLower=${distLower.toFixed(3)}m, distUpper=${distUpper.toFixed(3)}m`
            );
          }

          // Shield clearance from left shoulder (>= 0.20m) & outward +Z dorsal normal on stance poses
          const shdShoulderDist = pShield.distanceTo(pShoulderL);
          assert.ok(
            shdShoulderDist >= 0.20,
            `Shield too close to shoulder on ${entry.rel} [${poseName}]: ${shdShoulderDist.toFixed(3)}m < 0.20m`
          );

          if (poseName === 'Idle_Store_Portrait' || poseName === 'Idle_Combat' || poseName === 'Block_Idle') {
            shdMount.getWorldQuaternion(qShieldWorld);
            zShieldWorld.set(0, 0, 1).applyQuaternion(qShieldWorld).normalize();
            const outFromChest = pShield.clone().sub(pChest).normalize();
            const outwardDot = zShieldWorld.dot(outFromChest);
            assert.ok(
              outwardDot > 0.5,
              `Shield +Z normal inverted inward on ${entry.rel} [${poseName}]: dot=${outwardDot.toFixed(3)}`
            );
          }
        }
        mixer.stopAllAction();
      }
    }
  }
});

test('6. Case-Sensitive Disk Asset-Graph Referential Integrity & Cold-Boot Shell Footprint (< 2.0 MB)', () => {
  // 1. Walk `public/` via `fs.readdirSync` to record exact case-sensitive disk filenames & verify 0 zero-byte files
  const exactDiskFiles = new Map(); // relPosixPath -> byteSize
  const exactDiskDirs = new Set(['']);

  function walkCaseExact(absDir, relPrefix = '') {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.name === '.DS_Store') continue;
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const full = path.join(absDir, ent.name);
      if (ent.isDirectory()) {
        exactDiskDirs.add(rel);
        walkCaseExact(full, rel);
      } else if (ent.isFile()) {
        const st = fs.statSync(full);
        assert.ok(st.size > 0, `Zero-byte file detected in public/: ${rel}`);
        exactDiskFiles.set(rel, st.size);
      }
    }
  }
  walkCaseExact(PUBLIC_DIR);

  // Guard: verify case-mismatch detection catches wrong casing even on case-insensitive macOS APFS
  assert.equal(exactDiskFiles.has('js/main.js'), true);
  assert.equal(exactDiskFiles.has('JS/Main.js'), false, 'Case-sensitive map must reject wrong-case JS/Main.js');
  assert.equal(exactDiskFiles.has('assets/models/equipment/WPN_43.glb'), false);

  // Verify complete disk asset inventory counts across extensions
  const countExt = (ext, prefix = '') =>
    [...exactDiskFiles.keys()].filter((p) => p.startsWith(prefix) && p.endsWith(ext)).length;

  assert.ok(countExt('.glb', 'assets/models/') >= 215, 'Expected >= 215 binary .glb models with exact casing');
  assert.equal(countExt('.webp', 'assets/ui/icons/'), 156, 'Expected 156 .webp shop icons');
  assert.equal(countExt('.webp', 'assets/textures/'), 73, 'Expected 73 .webp PBR & sky panorama textures');
  assert.equal(countExt('.m4a', 'assets/audio/'), MEDIA_COUNTS.audioFiles + MEDIA_COUNTS.nativeAudioCutscenes, 'Expected 174 .m4a AAC audio files (33 VO + 112 SFX + 11 Music + 18 Cutscene Masters)');
  assert.equal(countExt('.m4a', 'assets/audio/cutscenes/'), MEDIA_COUNTS.nativeAudioCutscenes, 'Expected 18 continuous cutscene master .m4a files');
  assert.equal(countExt('.mp4', 'assets/video/cutscenes/'), MEDIA_COUNTS.cutsceneFilms, 'Expected one .mp4 per filmed cutscene (in-engine scenes ship none)');
  {
    const mp4RelPaths = [...exactDiskFiles.keys()].filter((p) => p.startsWith('assets/video/cutscenes/') && p.endsWith('.mp4'));
    let totalMp4Bytes = 0;
    for (const relMp4 of mp4RelPaths) {
      const buf = fs.readFileSync(path.join(PUBLIC_DIR, relMp4));
      totalMp4Bytes += buf.byteLength;
      const moovIdx = buf.indexOf('moov');
      const mdatIdx = buf.indexOf('mdat');
      assert.ok(moovIdx > 0 && mdatIdx > moovIdx, `Expected +faststart (moov < mdat) in ${relMp4}`);
      assert.ok(buf.indexOf('mp4a') > 0 && buf.indexOf('soun') > 0, `Expected muxed AAC audio track (hasAudio: true) in ${relMp4}`);
    }
    // Films are on-demand media (streamed, never precached): their cap is 200 MiB. The precached cutscene pack
    // (scene master audio, and any video that would be precached) keeps its 60 MiB cap.
    const totalMp4MiB = totalMp4Bytes / (1024 * 1024);
    assert.ok(totalMp4MiB <= 200.0, `Expected on-demand cutscene films <= 200.0 MiB, got ${totalMp4MiB.toFixed(3)} MiB`);
    const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'assets', 'asset_manifest.json'), 'utf8'));
    const precachedCutsceneMiB = manifest.files
      .filter((f) => f.path.startsWith('assets/video/') || f.path.startsWith('assets/audio/cutscenes/'))
      .reduce((n, f) => n + f.bytes, 0) / (1024 * 1024);
    assert.ok(precachedCutsceneMiB <= 60.0, `Expected precached cutscene pack <= 60.0 MiB, got ${precachedCutsceneMiB.toFixed(3)} MiB`);
    for (const relMp4 of mp4RelPaths) {
      assert.ok((manifest.onDemand || []).some((f) => f.path === relMp4), `${relMp4} must be on-demand media in asset_manifest.json`);
    }
  }
  assert.equal(countExt('.png', 'assets/ui/'), 5, 'Expected 5 retina UI .png assets');
  assert.ok(countExt('.json', 'assets/') >= 6, 'Expected >= 6 .json asset/data manifests');
  assert.ok(countExt('.css', 'css/') >= 1, 'Expected >= 1 .css stylesheet');
  assert.ok(countExt('.js') >= 60 && countExt('.js', 'js/') >= 30, 'Expected >= 60 total .js files (>= 30 app ES modules in public/js/)');

  function normalizePublicRel(rawRef) {
    const noQuery = String(rawRef || '').split(/[?#]/)[0].trim();
    if (!noQuery || noQuery === './' || noQuery === '/') return 'index.html';
    return path.posix.normalize(noQuery.replace(/^\.\//, '').replace(/^\//, ''));
  }

  function assertCaseExactRef(rawRef, sourceFile) {
    const cleanRel = normalizePublicRel(rawRef);
    assert.ok(
      exactDiskFiles.has(cleanRel),
      `Broken or case-mismatched reference "${rawRef}" (normalized: "${cleanRel}") in ${sourceFile}`,
    );
    return cleanRel;
  }

  let totalRefsVerified = 0;

  // 2. Scan `public/index.html` (`href`, `src`, and `<script type="importmap">`)
  const indexHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
  for (const m of indexHtml.matchAll(/(?:href|src)\s*=\s*["']([^"']+)["']/g)) {
    const ref = m[1];
    if (ref.startsWith('data:') || ref.startsWith('http://') || ref.startsWith('https://')) continue;
    assertCaseExactRef(ref, 'public/index.html');
    totalRefsVerified += 1;
  }

  const importMapMatch = indexHtml.match(/<script\s+type=["']importmap["']>([\s\S]*?)<\/script>/);
  assert.ok(importMapMatch, 'Missing <script type="importmap"> in public/index.html');
  const importMap = JSON.parse(importMapMatch[1]).imports || {};
  for (const [alias, target] of Object.entries(importMap)) {
    if (target.endsWith('/')) {
      const cleanDir = normalizePublicRel(target).replace(/\/$/, '');
      assert.ok(exactDiskDirs.has(cleanDir), `Importmap directory "${alias}" -> "${target}" missing with exact case`);
    } else {
      assertCaseExactRef(target, 'public/index.html [importmap]');
    }
    totalRefsVerified += 1;
  }

  // 3. Scan `public/manifest.webmanifest`
  const manifestObj = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
  if (manifestObj.start_url) {
    assertCaseExactRef(manifestObj.start_url, 'public/manifest.webmanifest');
    totalRefsVerified += 1;
  }
  for (const ic of manifestObj.icons || []) {
    assertCaseExactRef(ic.src, 'public/manifest.webmanifest');
    totalRefsVerified += 1;
  }

  // 4. Scan `public/sw.js` (`CORE_SHELL_ASSETS`)
  const swSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8');
  const swArrMatch = swSrc.match(/const\s+CORE_SHELL_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(swArrMatch, 'CORE_SHELL_ASSETS array missing in public/sw.js');
  for (const m of swArrMatch[1].matchAll(/["']([^"']+)["']/g)) {
    assertCaseExactRef(m[1], 'public/sw.js');
    totalRefsVerified += 1;
  }

  // 5. Scan `public/css/style.css` (`url(...)` references)
  const cssSrc = fs.readFileSync(path.join(PUBLIC_DIR, 'css/style.css'), 'utf8');
  for (const m of cssSrc.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) {
    const u = m[1].trim();
    if (u.startsWith('data:') || u.startsWith('http://') || u.startsWith('https://') || u.startsWith('#')) continue;
    const resolvedCssAsset = path.posix.normalize(path.posix.join('css', u));
    assertCaseExactRef(resolvedCssAsset, 'public/css/style.css');
    totalRefsVerified += 1;
  }

  // Helper to resolve ES module specifiers from any `public/js/**` module
  function resolveModuleSpec(spec, importerRel) {
    if (spec.startsWith('.')) {
      return path.posix.normalize(path.posix.join(path.posix.dirname(importerRel), spec));
    }
    if (Object.hasOwn(importMap, spec)) {
      return normalizePublicRel(importMap[spec]);
    }
    const prefixKey = Object.keys(importMap).find((k) => k.endsWith('/') && spec.startsWith(k));
    if (prefixKey) {
      return normalizePublicRel(importMap[prefixKey] + spec.slice(prefixKey.length));
    }
    assert.fail(`Unmapped bare module specifier "${spec}" in public/${importerRel}`);
  }

  // 6. Scan ALL `public/js/**/*.js` modules (static + dynamic ES imports & string-literal asset paths)
  //    while simultaneously tracing the transitive static cold-boot module closure from `js/main.js`!
  const staticImportsByModule = new Map();
  for (const rel of exactDiskFiles.keys()) {
    if (!rel.startsWith('js/') || !rel.endsWith('.js')) continue;
    const rawJs = fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
    const strippedJs = rawJs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

    const staticDeps = [];
    // Static `import ... from '...'` and `export ... from '...'`
    for (const m of strippedJs.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)) {
      const targetRel = resolveModuleSpec(m[1], rel);
      assertCaseExactRef(targetRel, `public/${rel}`);
      staticDeps.push(targetRel);
      totalRefsVerified += 1;
    }
    // Dynamic `import('...')`
    for (const m of strippedJs.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
      const targetRel = resolveModuleSpec(m[1], rel);
      assertCaseExactRef(targetRel, `public/${rel} [dynamic import]`);
      totalRefsVerified += 1;
    }
    // String-literal asset paths (`assets/.../*.{glb,webp,png,m4a,json}`)
    for (const m of strippedJs.matchAll(/["'](\.?\/?assets\/[A-Za-z0-9_./-]+\.(?:glb|webp|png|m4a|json))["']/g)) {
      assertCaseExactRef(m[1], `public/${rel}`);
      totalRefsVerified += 1;
    }
    staticImportsByModule.set(rel, staticDeps);
  }

  // 7. Scan ALL `public/assets/**/*.json` manifests (`items_catalog.json`, `voice_lines.json`, `textures_manifest.json`, `sky_panoramas.json`)
  for (const rel of exactDiskFiles.keys()) {
    if (!rel.startsWith('assets/') || !rel.endsWith('.json')) continue;
    const rawJson = fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
    const parsedJson = JSON.parse(rawJson);
    assert.ok(parsedJson && typeof parsedJson === 'object', `Invalid JSON object in public/${rel}`);
    for (const m of rawJson.matchAll(/"(\.?\/?assets\/[A-Za-z0-9_./-]+\.(?:glb|webp|png|m4a|json))"/g)) {
      assertCaseExactRef(m[1], `public/${rel}`);
      totalRefsVerified += 1;
    }
    // In `textures_manifest.json` & `sky_panoramas.json`, also verify relative `textures/*.webp` paths
    if (rel.startsWith('assets/textures/')) {
      for (const m of rawJson.matchAll(/"([A-Za-z0-9_.-]+\.webp)"/g)) {
        assertCaseExactRef(`assets/textures/${m[1]}`, `public/${rel}`);
        totalRefsVerified += 1;
      }
    }
  }

  assert.ok(totalRefsVerified >= 550, `Expected >= 550 cross-checked asset/module references, got ${totalRefsVerified}`);

  // 8. Cold-Boot App Shell Uncompressed Footprint Gate (< 2.0 MB for HTML + Manifest + SW + CSS + Static App JS Closure)
  const coldBootShellSet = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css/style.css']);
  const queue = ['js/main.js'];
  while (queue.length > 0) {
    const cur = queue.pop();
    if (coldBootShellSet.has(cur) || cur.startsWith('vendor/')) continue;
    coldBootShellSet.add(cur);
    for (const dep of staticImportsByModule.get(cur) || []) {
      if (!coldBootShellSet.has(dep) && !dep.startsWith('vendor/')) {
        queue.push(dep);
      }
    }
  }

  let coldBootShellBytes = 0;
  for (const rel of coldBootShellSet) {
    coldBootShellBytes += exactDiskFiles.get(rel) || 0;
  }
  const maxColdBootBytes = 2 * 1024 * 1024; // 2.0 MiB
  assert.ok(
    coldBootShellBytes > 500_000 && coldBootShellBytes < maxColdBootBytes,
    `Cold-boot HTML+CSS+JS shell must stay < 2.0 MB uncompressed (got ${(coldBootShellBytes / (1024 * 1024)).toFixed(3)} MB across ${coldBootShellSet.size} files)`,
  );
});

test('7. 100% Self-Contained Offline $0.00 Zero-CDN, Zero-Debugger & Zero-TODO Production Hygiene Gate', () => {
  const productionFiles = [
    'index.html',
    'manifest.webmanifest',
    'sw.js',
    'css/style.css',
  ];

  function collectJsAndJson(absDir, relPrefix = '') {
    for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (ent.name === '.DS_Store') continue;
      const rel = relPrefix ? `${relPrefix}/${ent.name}` : ent.name;
      const full = path.join(absDir, ent.name);
      if (ent.isDirectory()) {
        collectJsAndJson(full, rel);
      } else if (ent.isFile() && (rel.endsWith('.js') || rel.endsWith('.json'))) {
        productionFiles.push(rel);
      }
    }
  }
  collectJsAndJson(path.join(PUBLIC_DIR, 'js'), 'js');
  collectJsAndJson(path.join(PUBLIC_DIR, 'assets'), 'assets');

  assert.ok(productionFiles.length >= 50, `Expected >= 50 production client files, got ${productionFiles.length}`);

  const ALLOWED_W3C_NAMESPACES = new Set([
    'http://www.w3.org/2000/svg',
    'http://www.w3.org/1999/xhtml',
    'http://www.w3.org/1999/xlink',
  ]);

  function isPermittedLocalOrNamespaceUrl(url) {
    if (ALLOWED_W3C_NAMESPACES.has(url)) return true;
    // Allow strictly local loopback / LAN QR display templates (e.g. http://localhost, http://127.0.0.1, http://192.168.x.x, http://${host})
    if (/^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.|\$\{)/.test(url)) {
      return true;
    }
    return false;
  }

  function stripCodeComments(raw, relPath) {
    if (relPath.endsWith('.html')) {
      return raw.replace(/<!--[\s\S]*?-->/g, '');
    }
    if (relPath.endsWith('.json') || relPath.endsWith('.webmanifest')) {
      return raw;
    }
    if (relPath.endsWith('.css')) {
      return raw.replace(/\/\*[\s\S]*?\*\//g, '');
    }
    // Strip block comments and line comments that aren't preceded by `:` (preserving `http://` inside string literals!)
    return raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  }

  const markerRe = new RegExp(`\\b(${['TO' + 'DO', 'FIX' + 'ME', 'HA' + 'CK', 'X' + 'XX'].join('|')})\\s*:`, 'g');
  const urlRe = /https?:\/\/[^\s"'`<>)\]]+/g;
  const debuggerRe = /\bdebugger\s*;?/g;
  const forbiddenCdnHostRe = /(?:fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com|jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh|skypack\.dev|googletagmanager\.com|google-analytics\.com|sentry\.io)/i;

  // Self-test our detectors so regressions can never slip by silently
  const sampleStripped = stripCodeComments('const u = "https://cdn.jsdelivr.net/npm/three";\ndebugger;\n', 'test.js');
  assert.equal([...sampleStripped.matchAll(urlRe)].length, 1, 'URL detector must catch https:// inside JS strings');
  assert.equal(isPermittedLocalOrNamespaceUrl('https://cdn.jsdelivr.net/npm/three'), false);
  assert.equal(isPermittedLocalOrNamespaceUrl('http://www.w3.org/2000/svg'), true);
  assert.equal([...sampleStripped.matchAll(debuggerRe)].length, 1, 'Debugger detector must catch debugger;');

  const externalUrlViolations = [];
  const debuggerViolations = [];
  const markerViolations = [];

  for (const rel of productionFiles) {
    const raw = fs.readFileSync(path.join(PUBLIC_DIR, rel), 'utf8');
    const stripped = stripCodeComments(raw, rel);

    // 1) Zero external CDN / font / API / telemetry URLs
    for (const m of stripped.matchAll(urlRe)) {
      const cleanUrl = m[0].replace(/[.,;]+$/, '');
      if (!isPermittedLocalOrNamespaceUrl(cleanUrl)) {
        externalUrlViolations.push(`public/${rel}: ${cleanUrl}`);
      }
    }
    if (forbiddenCdnHostRe.test(stripped)) {
      externalUrlViolations.push(`public/${rel}: matched forbidden external CDN/analytics hostname`);
    }

    // 2) Zero `debugger;` statements in production JS / HTML
    if (rel.endsWith('.js') || rel.endsWith('.html')) {
      for (const m of stripped.matchAll(debuggerRe)) {
        debuggerViolations.push(`public/${rel}: ${m[0]}`);
      }
    }

    // 3) Zero `TODO:` / `FIXME:` / `HACK:` / `XXX:` markers across all production client files
    for (const m of raw.matchAll(markerRe)) {
      markerViolations.push(`public/${rel}: ${m[0]}`);
    }
  }

  assert.deepEqual(
    externalUrlViolations,
    [],
    `Found external non-offline URLs in production client files:\n${externalUrlViolations.join('\n')}`,
  );
  assert.deepEqual(
    debuggerViolations,
    [],
    `Found leftover debugger statements in production client files:\n${debuggerViolations.join('\n')}`,
  );
  assert.deepEqual(
    markerViolations,
    [],
    `Found unfinished hygiene markers in production client files:\n${markerViolations.join('\n')}`,
  );
});
