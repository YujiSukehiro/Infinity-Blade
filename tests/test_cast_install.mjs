/**
 * New-cast bodies installed by tools/character_contract/install_cast.py:
 *  - every castModelPath in enemies_db.js (and the hero body in hero_body.js) exists, fits its budget (+10%): 10 MiB for a
 *    real cast mesh (asset.extras.castBody.kind "real", sharp 2048 maps kept), 3.5 MiB for a stand-in, and parses with the game's loader,
 *    including the compact core-glTF storage the installer writes (normalized SHORT rotations, normalized
 *    UNSIGNED_SHORT weights / UVs, 16-bit indices) decoded back to unit quaternions / weights summing to 1;
 *  - cast bodies are the default; ?cast=0 keeps the old modelPath (which stays in the precached pack as the offline fallback);
 *  - cast bodies are on-demand media (asset_manifest onDemand, not the precached files), at most 220 MiB together (19 bodies at
 *    the 10 MiB real-mesh budget + 10%);
 *  - every cast body declares its weapon (asset.extras.weapons, contract 5.3) and the engine lays the weapon item along it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { FOES_DB as ENEMIES } from '../public/js/data/enemies_db.js';
import { parseGLB, GLTFInstance, computeDeclaredWeaponGrip } from '../public/js/engine/gltf_loader.js';
import { EbbGame, actorHoldsWeapon } from '../public/js/main.js';
import { HERO_CAST_BODY } from '../public/js/data/hero_body.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const castFoes = [...ENEMIES.filter((f) => f.castModelPath), { id: 'hero', castModelPath: HERO_CAST_BODY.modelPath, modelPath: 'assets/models/equipment/hero_arm_01.glb' }];
const MiB = 1048576;
const readGlb = (rel) => { const b = fs.readFileSync(path.join(PUBLIC_DIR, rel)); return parseGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
function glbExtras(rel) {
  const b = fs.readFileSync(path.join(PUBLIC_DIR, rel));
  const n = b.readUInt32LE(12);
  return JSON.parse(b.subarray(20, 20 + n).toString('utf8')).asset?.extras || {};
}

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
    const kind = glbExtras(foe.castModelPath).castBody?.kind;
    assert.ok(kind === 'real' || kind === 'standin', `${foe.castModelPath}: asset.extras.castBody.kind recorded by install_cast.py`);
    const budget = kind === 'real' ? 10 : 3.5;
    assert.ok(buf.length <= budget * MiB * 1.1, `${foe.castModelPath} (${kind}): ${(buf.length / MiB).toFixed(2)} MiB over ${budget} MiB + 10%`);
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

test('cast bodies are the default; ?cast=0 keeps the old model (and ?hero=0 the per-armour hero body)', async () => {
  const foe = castFoes[0];
  const g1 = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await g1.boot({ searchParams: '?fresh=1' });
  assert.equal(g1._resolveFoeModelPath(foe, foe.id), foe.castModelPath);
  assert.equal(g1._resolveHeroBodyPath({ armor: 'arm_01' }, null).path, HERO_CAST_BODY.modelPath);
  g1.destroy();
  const g0 = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await g0.boot({ searchParams: '?fresh=1&cast=0&hero=0' });
  assert.equal(g0._resolveFoeModelPath(foe, foe.id), foe.modelPath);
  assert.match(g0._resolveHeroBodyPath({ armor: 'arm_01' }, null).path, /hero_arm_01\.glb$/);
  g0.destroy();
});

test('cast bodies are on-demand media, outside the precached pack (old models stay precached as the offline fallback)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'assets', 'asset_manifest.json'), 'utf8'));
  const files = new Set(manifest.files.map((f) => f.path));
  const onDemand = new Map((manifest.onDemand || []).map((f) => [f.path, f]));
  let bytes = 0;
  for (const rel of new Set(castFoes.map((f) => f.castModelPath))) {
    assert.ok(onDemand.has(rel), `${rel} listed under onDemand`);
    assert.ok(!files.has(rel), `${rel} not precached`);
    assert.equal(onDemand.get(rel).bytes, fs.statSync(path.join(PUBLIC_DIR, rel)).size, `${rel}: manifest is current`);
    bytes += onDemand.get(rel).bytes;
  }
  for (const f of castFoes) if (f.id !== 'hero') assert.ok(files.has(f.modelPath), `${f.id}: fallback ${f.modelPath} precached`);
  assert.ok(bytes <= 220 * MiB, `on-demand cast bodies ${(bytes / MiB).toFixed(1)} MiB > 220 MiB`);
});

test('every cast body declares its weapon segment; the weapon item lies along it and drives the blade segment', () => {
  for (const rel of new Set(castFoes.map((f) => f.castModelPath))) {
    const P = readGlb(rel);
    const d = P.weaponDecl;
    assert.ok(d && d.segments.some((sg) => sg.slot === 'weapon'), `${rel}: asset.extras.weapons with a main-hand segment`);
    assert.ok(['item', 'baked'].includes(d.mesh) && ['drop', 'stagger'].includes(d.disarm), `${rel}: mesh / disarm modes`);
    for (const sg of d.segments) assert.ok(sg.length > 0.1 && sg.length < 4.0, `${rel}: ${sg.slot} segment ${sg.length} m`);
    // an item attached to the socket is re-oriented so its +Y runs along the declared segment through the grip
    const body = new GLTFInstance(P);
    const item = new GLTFInstance(readGlb('assets/models/equipment/wpn_01.glb'));
    body.attachEquipment('weapon', item);
    body.updateMatrices();
    const att = body.attachments.get('weapon');
    assert.ok(att.gripMatrix, `${rel}: weapon item gets the declared grip`);
    const [b, t] = body.getWeaponBladeSegmentWorld(1.0);
    const [db, dt] = body.getDeclaredWeaponSegmentWorld('weapon');
    const u = [t[0] - b[0], t[1] - b[1], t[2] - b[2]], v = [dt[0] - db[0], dt[1] - db[1], dt[2] - db[2]];
    const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v));
    assert.ok(cos > 0.999, `${rel}: item blade parallel to the declared segment (cos ${cos.toFixed(4)})`);
    // the item's blade line passes through the declared segment's line (grip on the axis)
    const w = [b[0] - db[0], b[1] - db[1], b[2] - db[2]], vn = Math.hypot(...v), proj = (w[0] * v[0] + w[1] * v[1] + w[2] * v[2]) / vn;
    const off = Math.sqrt(Math.max(0, w[0] ** 2 + w[1] ** 2 + w[2] ** 2 - proj * proj));
    assert.ok(off < 0.01, `${rel}: item grip on the declared axis (${(off * 1000).toFixed(1)} mm off)`);
    assert.equal(actorHoldsWeapon(body, 'weapon'), true);
    body.attachEquipment('weapon', null);
    assert.equal(actorHoldsWeapon(body, 'weapon'), d.mesh === 'baked', `${rel}: with the item dropped the body holds a weapon only if it is baked in`);
  }
});

test('a baked-weapon body: no item, trails follow the declared segment, a disarm staggers instead of dropping a mesh', async () => {
  const P = readGlb(castFoes[0].castModelPath);
  const baked = { ...P, weaponDecl: { ...P.weaponDecl, mesh: 'baked', disarm: 'stagger' } };
  const body = new GLTFInstance(baked);
  body.updateMatrices();
  assert.equal(body.attachments.has('weapon'), false);
  assert.equal(actorHoldsWeapon(body, 'weapon'), true, 'the baked weapon counts as held: trails, glints and parry telegraphs run');
  const [b, t] = body.getWeaponBladeSegmentWorld(1.32);
  const [db, dt] = body.getDeclaredWeaponSegmentWorld('weapon');
  assert.deepEqual([...b], [...db]);
  assert.deepEqual([...t], [...dt]);
  // the game's disarm path on such a body: stagger, nothing dropped, still armed
  const g = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.5 });
  await g.boot({ searchParams: '?fresh=1' });
  body._castBody = true;
  const played = [];
  body.playAnimation = (name) => { played.push(name); return true; };
  await g._syncFoeWeaponAttachment(body, { id: 'foe_22', rigClass: 'RIG_D_GIANT', equipment: { weaponId: 'wpn_31' } }, 1);
  assert.deepEqual(g._lastWeaponDisarmPresentation, { foeId: 'foe_22', stage: 1, mode: 'stagger', droppedMesh: false });
  assert.equal(body.attachments.has('weapon'), false);
  assert.equal(actorHoldsWeapon(body, 'weapon'), true);
  assert.ok(played.length > 0, 'a stagger clip was asked for');
  g.destroy();
});

test("the starter weapon (wpn_01, Ship's Cutlass) is sized to the hero body's animated cutlass", () => {
  const P = readGlb(HERO_CAST_BODY.modelPath);
  const seg = P.weaponDecl?.segments.find((sg) => sg.slot === 'weapon');
  assert.ok(seg, 'hero body declares its weapon segment');
  const hand = P.nodes.findIndex((n) => n.name === seg.bone);
  const grip = computeDeclaredWeaponGrip(P, seg, hand);
  const gripToTip = Math.hypot(...grip.position.map((g, i) => seg.tip[i] - g));
  const W = readGlb('assets/models/equipment/wpn_01.glb');
  const tipY = Math.max(...W.meshes.flatMap((m) => m.primitives.map((pr) => pr.boundsMax?.[1] ?? pr.maxY ?? -Infinity)), W.boundsMax?.[1] ?? -Infinity);
  assert.ok(Math.abs(tipY - gripToTip) < 0.08, `wpn_01 reaches ${tipY.toFixed(3)} m from the grip, the hero's clips swing ${gripToTip.toFixed(3)} m`);
});

test("the hero's shield item sits on the body's declared shield plane (the forearm pose its clips were made around)", () => {
  const P = readGlb(HERO_CAST_BODY.modelPath);
  const sh = P.weaponDecl?.shield;
  assert.ok(sh, 'hero body declares a shield plane (asset.extras.weapons.shield)');
  const body = new GLTFInstance(P);
  body.attachEquipment('shield', new GLTFInstance(readGlb('assets/models/equipment/shd_01.glb')));
  body.updateMatrices();
  const att = body.attachments.get('shield');
  assert.ok(att.gripMatrix, 'shield item gets the declared placement');
  // the item's +Z (its face) in the forearm bone's frame equals the declared outward normal
  const mount = P.nodes[att.boneNodeIndex];
  const r = mount.parent === sh.boneNode ? mount.rotation : [0, 0, 0, 1];
  const g = att.gripQuaternion;
  const rot = (q, v) => { const [x, y, z, w] = q; const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; };
  const face = rot(r, rot(g, [0, 0, 1]));
  const dot = face[0] * sh.normal[0] + face[1] * sh.normal[1] + face[2] * sh.normal[2];
  assert.ok(dot > 0.999, `shield face along the declared normal (dot ${dot.toFixed(4)})`);
  // stowed on the back (a mount that is not the forearm) keeps the old placement
  const chest = P.nodes.findIndex((n) => n.name === 'ChestMount' || n.name === 'spine_03');
  body.attachEquipment('shield', new GLTFInstance(readGlb('assets/models/equipment/shd_01.glb')), chest);
  assert.equal(body.attachments.get('shield').gripMatrix, null);
});
