/**
 * v47 Next-Gen Neural 3D High-Poly Sculpt -> Cage-Baking Vertical Slice Verification Suite
 * (`tests/test_neural_3d_slice_v47.mjs`)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildThreeAssetFromGLBBuffer } from '../public/js/engine/renderer_pbr.js';
import { parseGLB, GLTFInstance } from '../public/js/engine/gltf_loader.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const PLATES_DIR = path.join(ROOT_DIR, 'build', 'v47_forge_plates');

function parseGLBJsonHeader(fullPath) {
  const buf = fs.readFileSync(fullPath);
  const magic = buf.readUInt32LE(0);
  assert.equal(magic, 0x46546c67, `${fullPath} must have valid glTF binary magic`);
  const jsonLen = buf.readUInt32LE(12);
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8');
  return { buf, gltf: JSON.parse(jsonStr) };
}

test('1. All 6 Photorealistic 16:9 FLUX.2 Concept/Veo-3.1 Ingredient Plates & 15 BiRefNet RGBA Turnarounds Exist', () => {
  const expectedIngredients = [
    'ref_wren.png',
    'ref_hero.png',
    'ref_keeper.png',
    'ref_reeve.png',
    'ref_throne_room.png',
    'ref_river_bridge.png',
  ];
  for (const fn of expectedIngredients) {
    const p = path.join(PLATES_DIR, 'ingredients', fn);
    assert.ok(fs.existsSync(p), `Missing FLUX.2 ingredient plate: ${p}`);
    const st = fs.statSync(p);
    assert.ok(st.size > 500_000, `${fn} should be a full 1920x1080 photorealistic PNG (>500 KB, got ${st.size})`);
    // Check PNG IHDR width=1920, height=1080
    const hdr = fs.readFileSync(p).subarray(0, 24);
    assert.equal(hdr.readUInt32BE(16), 1920, `${fn} width must be 1920`);
    assert.equal(hdr.readUInt32BE(20), 1080, `${fn} height must be 1080`);
  }

  const expectedTurnarounds = [
    'hero_arm_01_rgba.png',
    'hero_arm_05_rgba.png',
    'foe_07_rgba.png',
    'foe_09_rgba.png',
    'foe_17_rgba.png',
    'wpn_43_rgba.png',
    'wpn_22_rgba.png',
    'wpn_01_rgba.png',
    'shd_01_rgba.png',
    'shd_12_rgba.png',
    'shd_18_rgba.png',
    'hlm_01_rgba.png',
    'hlm_22_rgba.png',
    'kit_obsidian_throne_rgba.png',
    'kit_gothic_gargoyle_pier_rgba.png',
  ];
  for (const fn of expectedTurnarounds) {
    const p = path.join(PLATES_DIR, 'turnarounds', fn);
    assert.ok(fs.existsSync(p), `Missing BiRefNet RGBA turnaround plate: ${p}`);
    assert.ok(fs.statSync(p).size > 200_000, `${fn} must be non-trivial 1024x1024 RGBA cutout`);
  }
});

test('2. All 8 Rebuilt Hero Blades, Shields & Helms Carry Full Raycast-Baked PBR Maps (0 Untextured Solid-Color Primitives) & Canonical Mount Pivots', () => {
  const gearSpecs = [
    { rel: 'assets/models/equipment/wpn_43.glb', minTris: 8000, maxTris: 26000, emissive: true, minY: [-0.28, -0.18], maxY: [1.20, 1.34] },
    { rel: 'assets/models/equipment/wpn_22.glb', minTris: 6000, maxTris: 22000, emissive: false, minY: [-0.29, -0.19], maxY: [1.05, 1.18] },
    // wpn_01 is no longer the plate-baked 1.05 m sword: it is the parametric Ship's Cutlass sized to Odalie Renn's animated
    // weapon (tests/test_cast_install.mjs pins its reach)
    { rel: 'assets/models/equipment/shd_01.glb', minTris: 6000, maxTris: 24000, emissive: false, minZ: [-0.06, -0.02], maxZ: [0.08, 0.16] },
    { rel: 'assets/models/equipment/shd_12.glb', minTris: 6000, maxTris: 24000, emissive: true, minZ: [-0.06, -0.02], maxZ: [0.07, 0.15] },
    { rel: 'assets/models/equipment/shd_18.glb', minTris: 6000, maxTris: 24000, emissive: false, minZ: [-0.06, -0.02], maxZ: [0.08, 0.16] },
    { rel: 'assets/models/equipment/hlm_01.glb', minTris: 6000, maxTris: 24000, emissive: false, minY: [0.0, 0.006], maxY: [0.25, 0.30] },
    { rel: 'assets/models/equipment/hlm_22.glb', minTris: 6000, maxTris: 26000, emissive: false, minY: [0.0, 0.006], maxY: [0.30, 0.35] },
  ];

  for (const spec of gearSpecs) {
    const full = path.join(PUBLIC_DIR, spec.rel);
    const { gltf } = parseGLBJsonHeader(full);
    assert.ok(gltf.materials?.length >= 1, `${spec.rel} must define PBR material`);
    for (const mat of gltf.materials) {
      assert.ok(mat.pbrMetallicRoughness?.baseColorTexture, `${spec.rel}:${mat.name} must have baked baseColorTexture (never null!)`);
      assert.ok(mat.pbrMetallicRoughness?.metallicRoughnessTexture, `${spec.rel}:${mat.name} must have baked metallicRoughnessTexture`);
      assert.ok(mat.normalTexture, `${spec.rel}:${mat.name} must have raycast-baked tangent normalTexture`);
      assert.ok(mat.occlusionTexture, `${spec.rel}:${mat.name} must have raycast-baked cavity occlusionTexture`);
      if (spec.emissive) {
        assert.ok(mat.emissiveTexture, `${spec.rel} must carry baked cyan rune emissiveTexture`);
      }
    }

    const prim = gltf.meshes[0].primitives[0];
    assert.ok(prim.attributes.TANGENT !== undefined, `${spec.rel} must carry MikkTSpace/Lengyel TANGENT attribute`);
    const posAcc = gltf.accessors[prim.attributes.POSITION];
    const idxAcc = gltf.accessors[prim.indices];
    const tris = Math.floor(idxAcc.count / 3);
    assert.ok(tris >= spec.minTris && tris <= spec.maxTris, `${spec.rel} tris=${tris} out of [${spec.minTris}, ${spec.maxTris}]`);

    if (spec.minY) {
      assert.ok(posAcc.min[1] >= spec.minY[0] && posAcc.min[1] <= spec.minY[1], `${spec.rel} yMin=${posAcc.min[1]} out of ${spec.minY}`);
      assert.ok(posAcc.max[1] >= spec.maxY[0] && posAcc.max[1] <= spec.maxY[1], `${spec.rel} yMax=${posAcc.max[1]} out of ${spec.maxY}`);
    }
    if (spec.minZ) {
      assert.ok(posAcc.min[2] >= spec.minZ[0] && posAcc.min[2] <= spec.minZ[1], `${spec.rel} zMin=${posAcc.min[2]} out of ${spec.minZ}`);
      assert.ok(posAcc.max[2] >= spec.maxZ[0] && posAcc.max[2] <= spec.maxZ[1], `${spec.rel} zMax=${posAcc.max[2]} out of ${spec.maxZ}`);
    }
  }
});

test('3. All 5 Rebuilt Hero Characters Carry High-to-Low Baked Normal/Cavity/ORM Maps, Calibrated Sockets, Native Animations & HY-Motion Weight Transfer', () => {
  const charSpecs = [
    { rel: 'assets/models/equipment/hero_arm_01.glb', minAnims: 85, headless: true },
    { rel: 'assets/models/equipment/hero_arm_05.glb', minAnims: 85, headless: true },
    { rel: 'assets/models/characters/foe_07.glb', minAnims: 65, headless: false },
    { rel: 'assets/models/characters/foe_09.glb', minAnims: 55, headless: false },
    { rel: 'assets/models/characters/foe_17.glb', minAnims: 58, headless: false },
  ];
  const reqSockets = ['WeaponMountR', 'ShieldMountL', 'OffhandMountL', 'HeadMount', 'ChestMount'];

  for (const spec of charSpecs) {
    const full = path.join(PUBLIC_DIR, spec.rel);
    const { buf, gltf } = parseGLBJsonHeader(full);
    assert.equal(gltf.extras?.v47_hy_motion_applied, true, `${spec.rel} must carry v47 HY-Motion weight-transfer marker`);
    assert.ok((gltf.animations?.length || 0) >= spec.minAnims, `${spec.rel} expected >=${spec.minAnims} native animations`);

    const mat = gltf.materials[0];
    assert.ok(mat.pbrMetallicRoughness?.baseColorTexture, `${spec.rel} must have baked baseColorTexture`);
    assert.ok(mat.pbrMetallicRoughness?.metallicRoughnessTexture, `${spec.rel} must have baked metallicRoughnessTexture`);
    assert.ok(mat.normalTexture, `${spec.rel} must have raycast-baked tangent normalTexture`);
    assert.ok(mat.occlusionTexture, `${spec.rel} must have raycast-baked cavity occlusionTexture`);

    const nodeNames = new Set((gltf.nodes || []).map((n) => n.name).filter(Boolean));
    for (const sock of reqSockets) {
      assert.ok(nodeNames.has(sock), `${spec.rel} missing calibrated socket ${sock}`);
    }

    // Verify clean runtime GLTFInstance skinning & animation evaluation
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const inst = new GLTFInstance(parsed);
    inst.playAnimation('Idle_Combat', { loop: true });
    inst.update(0.25);

    if (spec.headless) {
      const posAcc = gltf.accessors[gltf.meshes[0].primitives[0].attributes.POSITION];
      assert.ok(posAcc.max[1] < 1.62, `${spec.rel} headless Renn suit must keep yMax < 1.62m (got ${posAcc.max[1]})`);
    }
  }
});

test('4. Rebuilt Prologue Lantern & River Bridge Arenas Embed Neural Sculpted Kits & Respect <45,000 Triangle Budget', async () => {
  for (const rel of [
    'assets/models/arenas/node_00_prologue_throne.glb',
    'assets/models/arenas/node_01_river_bridge.glb',
  ]) {
    const full = path.join(PUBLIC_DIR, rel);
    const { buf, gltf } = parseGLBJsonHeader(full);
    const matNames = (gltf.materials || []).map((m) => m.name || '');
    assert.ok(
      matNames.some((n) => n.includes('forge_kit_gothic_gargoyle_pier')),
      `${rel} must instance neural-baked kit_gothic_gargoyle_pier`
    );
    if (rel.includes('node_00')) {
      assert.ok(
        matNames.some((n) => n.includes('forge_kit_obsidian_throne')),
        `${rel} must instance neural-baked kit_obsidian_throne`
      );
    }

    const built = await buildThreeAssetFromGLBBuffer(buf, '', rel);
    let totalTris = 0;
    built.scene.traverse((obj) => {
      if (obj?.isMesh && obj.geometry?.index) {
        totalTris += Math.floor(obj.geometry.index.count / 3);
      }
    });
    assert.ok(totalTris >= 25000 && totalTris < 45000, `${rel} tris=${totalTris} must stay in [25,000, 45,000)`);
  }
});
