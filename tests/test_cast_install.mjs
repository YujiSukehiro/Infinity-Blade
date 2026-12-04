/**
 * New-cast bodies installed by tools/character_contract/install_cast.py:
 *  - every castModelPath in enemies_db.js exists, fits the 3.5 MiB budget (+10%) and parses with the game's loader,
 *    including the compact core-glTF storage the installer writes (normalized SHORT rotations, normalized
 *    UNSIGNED_SHORT weights / UVs, 16-bit indices) decoded back to unit quaternions / weights summing to 1;
 *  - the old modelPath stays the default and the fallback; ?cast=1 switches the fighters to their cast bodies.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FOES_DB as ENEMIES } from '../public/js/data/enemies_db.js';
import { parseGLB } from '../public/js/engine/gltf_loader.js';
import { EbbGame } from '../public/js/main.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const castFoes = ENEMIES.filter((f) => f.castModelPath);

function makeMemoryStorage() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(String(k), String(v)), removeItem: (k) => map.delete(k), clear: () => map.clear() };
}

test('cast bodies exist, fit the budget and decode to unit rotations / normalised weights', () => {
  assert.ok(castFoes.length >= 1, 'at least one fighter has a cast body');
  const seen = new Set();
  for (const foe of castFoes) {
    assert.match(foe.castModelPath, /^assets\/models\/characters\/cast\/[a-z0-9_]+\.glb$/);
    assert.ok(fs.existsSync(path.join(PUBLIC_DIR, foe.modelPath)), `${foe.id}: fallback ${foe.modelPath} kept`);
    if (seen.has(foe.castModelPath)) continue;
    seen.add(foe.castModelPath);
    const buf = fs.readFileSync(path.join(PUBLIC_DIR, foe.castModelPath));
    assert.ok(buf.length <= 3.5 * 1048576 * 1.1, `${foe.castModelPath}: ${(buf.length / 1048576).toFixed(2)} MiB`);
    const P = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(P.skins.length >= 1 && P.animations.length >= 10, `${foe.castModelPath}: skinned with clips`);
    let worstQ = 0;
    for (const an of P.animations) {
      for (const ch of an.channels) {
        if (ch.path !== 'rotation') continue;
        const o = an.samplers[ch.samplerIndex].output;
        for (let i = 0; i < o.length; i += 4) worstQ = Math.max(worstQ, Math.abs(Math.hypot(o[i], o[i + 1], o[i + 2], o[i + 3]) - 1));
      }
    }
    assert.ok(worstQ < 2e-3, `${foe.castModelPath}: rotation keys are unit quaternions after decoding (worst |q|-1 = ${worstQ})`);
    for (const mesh of P.meshes) {
      for (const prim of mesh.primitives) {
        if (prim.weights) {
          let worstW = 0;
          for (let i = 0; i < prim.weights.length; i += 4) {
            const s = prim.weights[i] + prim.weights[i + 1] + prim.weights[i + 2] + prim.weights[i + 3];
            if (s > 0) worstW = Math.max(worstW, Math.abs(s - 1));
          }
          assert.ok(worstW < 1e-3, `${foe.castModelPath}: skin weights sum to 1 (worst ${worstW})`);
        }
        if (prim.uvs) assert.ok(prim.uvs.every(Number.isFinite), `${foe.castModelPath}: UVs decode to finite floats`);
      }
    }
  }
});

test('the game keeps the old model by default and loads the cast body with ?cast=1', async () => {
  const foe = castFoes[0];
  const g1 = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await g1.boot({ searchParams: '?fresh=1&cast=1' });
  assert.equal(g1._resolveFoeModelPath(foe, foe.id), foe.castModelPath);
  g1.destroy();
  const g0 = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await g0.boot({ searchParams: '?fresh=1' });
  assert.equal(g0._resolveFoeModelPath(foe, foe.id), foe.modelPath);
  g0.destroy();
});
