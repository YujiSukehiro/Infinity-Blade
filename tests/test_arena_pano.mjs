// Projected-panorama arenas: data on disk, mesh.bin layout, placement / camera clamp maths, the AgX round trip the
// plate shader relies on, and the per-node switch (panorama arena when index.json maps the node, else the old GLB).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PANO_VS, PANO_FS, PANO_ARENA_ROOT, PANO_LAYOUTS, SHOULDER_CAMERA_RIGHT_M, SHOULDER_CAMERA_BACK_M,
  parsePanoMesh, panoFarPlane, resolvePanoArenaId, computePanoPlacement, clampToSafeVolume, makeCameraHook, lightDirection,
  agxToneMap, agxInverse, loadPanoArenaIndex, _resetPanoArenaIndexForTests, assignPanoPropSlots,
  computePanoDuelFraming, FRAMING_HERO_FOE_DEG,
} from '../public/js/engine/arena_pano.js';
import { EbbRenderer } from '../public/js/engine/renderer_pbr.js';
import { CameraChoreographer } from '../public/js/engine/camera_rails.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const ARENAS = path.join(PUBLIC, PANO_ARENA_ROOT);
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const INDEX = readJson(path.join(ARENAS, 'index.json'));
const NODES = readJson(path.join(PUBLIC, 'assets/data/castle_nodes.json'));
const nodeList = Array.isArray(NODES) ? NODES : Array.isArray(NODES.nodes) ? NODES.nodes : Object.values(NODES.nodes || NODES);
const nodeById = new Map(nodeList.map((n) => [n.id, n]));
const arenaIds = Object.keys(INDEX.arenas);
const envOf = (id) => readJson(path.join(ARENAS, id, 'env.json'));
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test('1. index.json maps real climb nodes to arenas whose runtime files are on disk and in the asset manifest', () => {
  assert.ok(arenaIds.length > 0, 'at least one arena is installed');
  assert.ok(PANO_LAYOUTS.includes(INDEX.layout));
  const manifest = readJson(path.join(PUBLIC, 'assets/asset_manifest.json'));
  const manifestPaths = new Set((manifest.files || manifest.assets || []).map((f) => f.path));
  assert.ok(manifestPaths.has(`${PANO_ARENA_ROOT}/index.json`), 'index.json is in the asset manifest');
  for (const [nodeId, arenaId] of Object.entries(INDEX.nodes)) {
    assert.ok(nodeById.has(nodeId), `${nodeId} is a node in castle_nodes.json`);
    assert.ok(INDEX.arenas[arenaId], `${nodeId} -> ${arenaId} is a listed arena`);
    assert.ok(INDEX.arenas[arenaId].nodes.includes(nodeId));
    assert.equal(resolvePanoArenaId(INDEX, nodeId), arenaId);
  }
  for (const id of arenaIds) {
    const env = envOf(id);
    const files = ['env.json', env.mesh.file, ...new Set(Object.values(env.layers))];
    for (const f of files) {
      assert.ok(fs.existsSync(path.join(ARENAS, id, f)), `${id}/${f} exists`);
      assert.ok(manifestPaths.has(`${PANO_ARENA_ROOT}/${id}/${f}`), `${id}/${f} is in the asset manifest`);
    }
    for (const k of ['fgCube', 'bgCube', 'fgHi', 'bgHi']) {
      assert.ok(env.layers[k] && env.layers[`${k}_m`], `${id}: ${k} has a desktop and a phone (_m) file`);
    }
    assert.ok(env.layers.ibl, `${id}: ibl`);
    // only runtime files were copied: no previews, no src/
    const extra = fs.readdirSync(path.join(ARENAS, id)).filter((f) => !files.includes(f));
    assert.deepEqual(extra, [], `${id}: nothing but runtime files`);
  }
  // nodes with no arena keep their GLB
  assert.equal(resolvePanoArenaId(INDEX, 'NODE_03A'), null);
  // the prologue duel (NODE_00) is staged on the Shingle, like NODE_01 (bible: the Reeve's fight on the beach)
  assert.equal(resolvePanoArenaId(INDEX, 'NODE_00'), 'shingle');
  assert.equal(resolvePanoArenaId(null, 'NODE_01'), null);
  assert.equal(resolvePanoArenaId({ nodes: { NODE_01: 'ghost' }, arenas: {} }, 'NODE_01'), null);
});

test('2. mesh.bin parses into base (opaque + edge ranges), occluder and shell geometry for every arena', () => {
  for (const id of arenaIds) {
    const env = envOf(id);
    const bytes = fs.readFileSync(path.join(ARENAS, id, env.mesh.file));
    assert.equal(bytes.length, env.mesh.bytes, `${id}: mesh.bin size matches env.mesh.bytes`);
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
    const M = parsePanoMesh(env, buf);
    assert.equal(M.fgPos.length, env.mesh.fgPos.count);
    assert.equal(M.fgOpaqueIdx.length + M.fgEdgeIdx.length + M.occIdx.length + M.shellIdx.length, env.stats.triangles * 3, `${id}: triangle total`);
    assert.ok(M.fgOpaqueIdx.length > 0 && M.shellIdx.length > 0, `${id}: has an opaque base and a shell`);
    assert.ok(M.occOpaqueCount <= M.occIdx.length && M.occOpaqueCount % 3 === 0);
    let finite = true;
    for (let i = 0; i < M.fgPos.length; i += 997) finite = finite && Number.isFinite(M.fgPos[i]);
    assert.ok(finite, `${id}: positions are finite`);
    // the far shell must sit inside the camera far plane the renderer sets for this arena, from anywhere in the safe volume
    const far = panoFarPlane(env, M.shellPos), sv0 = env.safeCameraVolume;
    assert.ok(far >= 280, `${id}: never nearer than the game's own far plane`);
    for (const corner of [sv0.min, sv0.max, [sv0.min[0], sv0.max[1], sv0.max[2]], [sv0.max[0], sv0.min[1], sv0.min[2]]]) {
      let maxR = 0;
      for (let i = 0; i < M.shellPos.length; i += 3) maxR = Math.max(maxR, Math.hypot(M.shellPos[i] - corner[0], M.shellPos[i + 1] - corner[1], M.shellPos[i + 2] - corner[2]));
      assert.ok(maxR < far, `${id}: shell reaches ${maxR.toFixed(1)} m, far plane ${far} m`);
    }
    // the duel circle and the safe camera volume are usable
    const sv = env.safeCameraVolume;
    for (let a = 0; a < 3; a++) assert.ok(sv.max[a] > sv.min[a], `${id}: safe volume axis ${a}`);
    assert.ok(env.duel.radius > 0 && env.duel.camera.fovDeg > 20 && env.duel.camera.fovDeg < 90);
  }
  const env = envOf(arenaIds[0]);
  assert.throws(() => parsePanoMesh(env, new ArrayBuffer(64)), /outside the file/);
  assert.throws(() => parsePanoMesh({}, new ArrayBuffer(64)), /env\.mesh missing/);
});

test('3. shoulder placement lays the arena view along hero -> foe and keeps the camera home inside the safe volume', () => {
  for (const id of arenaIds) {
    const env = envOf(id);
    for (const [playerPos, foePos] of [[[0, 0, 1.16], [0, 0, -1.16]], [[0.4, 0, 0.2], [2.1, 0, -1.3]], [[0, 0, -1], [0, 0, 1.5]]]) {
      const pl = computePanoPlacement(env, { playerPos, foePos });
      assert.equal(pl.layout, 'shoulder');
      // round trip
      const p = [1.25, 0.7, -3.5];
      const back = pl.toArena(pl.toGame(p));
      assert.ok(near(back[0], p[0], 1e-9) && near(back[1], p[1]) && near(back[2], p[2], 1e-9), `${id}: toArena(toGame(p)) == p`);
      // the arena's camera direction maps onto the game's hero -> foe direction
      const cam = env.duel.camera;
      const a0 = pl.toGame(cam.pos), a1 = pl.toGame(cam.lookAt);
      const fa = [a1[0] - a0[0], a1[2] - a0[2]], fg = [foePos[0] - playerPos[0], foePos[2] - playerPos[2]];
      const dot = (fa[0] * fg[0] + fa[1] * fg[1]) / (Math.hypot(...fa) * Math.hypot(...fg));
      assert.ok(dot > 0.99999, `${id}: arena forward is laid along hero -> foe (cos ${dot})`);
      // the game's over-the-shoulder camera home lands inside the safe volume (x and z)
      const sv = env.safeCameraVolume, h = pl.homeEyeArena;
      assert.ok(h[0] >= sv.min[0] - 1e-9 && h[0] <= sv.max[0] + 1e-9 && h[2] >= sv.min[2] - 1e-9 && h[2] <= sv.max[2] + 1e-9, `${id}: camera home inside the safe volume`);
      // and it is where camera_rails puts the neutral duel camera (camera.panoFraming = pl.framing): right of and behind the hero
      const f = [fg[0] / Math.hypot(...fg), fg[1] / Math.hypot(...fg)], r = [-f[1], f[0]];
      const fr = computePanoDuelFraming(env, { sep: Math.hypot(...fg) });
      assert.deepEqual(pl.framing, fr);
      assert.ok(near(pl.homeEyeGame[0], playerPos[0] + r[0] * fr.rightM - f[0] * fr.backM, 1e-9));
      assert.ok(near(pl.homeEyeGame[2], playerPos[2] + r[1] * fr.rightM - f[1] * fr.backM, 1e-9));
      // the fighters stand in front of the arena camera, on the floor the arena cleared for the duel (or nearer)
      const heroA = pl.toArena(playerPos), foeA = pl.toArena(foePos);
      const fwd = [cam.lookAt[0] - cam.pos[0], cam.lookAt[2] - cam.pos[2]], fl = Math.hypot(...fwd);
      const along = (q) => ((q[0] - cam.pos[0]) * fwd[0] + (q[2] - cam.pos[2]) * fwd[1]) / fl;
      const toCentre = along(env.duel.center);
      assert.ok(along(foeA) > along(heroA), `${id}: foe is beyond the hero along the view`);
      assert.ok(along(foeA) <= toCentre + env.duel.radius + 1e-6, `${id}: foe is not beyond the duel circle`);
    }
  }
});

test('3b. fight framing comes from each arena\'s measurements: camera backed off the hero, hero left of the foe, both inside the duel circle', () => {
  const sep = 2.05;
  for (const id of arenaIds) {
    const env = envOf(id);
    const fr = computePanoDuelFraming(env, { sep });
    assert.ok(fr.backM >= 0.85 && fr.backM > SHOULDER_CAMERA_BACK_M * 3, `${id}: camera stands well behind the hero (${fr.backM} m)`);
    const heroDeg = Math.atan(fr.rightM / fr.backM) * 180 / Math.PI, foeDeg = Math.atan(fr.rightM / (fr.backM + sep)) * 180 / Math.PI;
    assert.ok(heroDeg - foeDeg >= FRAMING_HERO_FOE_DEG - 0.5, `${id}: hero sits ${(heroDeg - foeDeg).toFixed(1)} deg left of the foe`);
    assert.ok(heroDeg <= 40, `${id}: hero is not a wall at the frame edge (${heroDeg.toFixed(1)} deg)`);
    assert.ok(fr.eyeY >= 1.5 && fr.eyeY <= env.safeCameraVolume.max[1], `${id}: over-the-shoulder eye height inside the volume`);
    const pl = computePanoPlacement(env, { playerPos: [0, 0, 0.85], foePos: [0, 0, -1.2] });
    const mid = pl.toArena([0, 0, -0.175]), C = env.duel.center;
    assert.ok(Math.hypot(mid[0] - C[0], mid[2] - C[2]) + sep / 2 <= env.duel.radius + 0.05, `${id}: both fighters inside the ${env.duel.radius} m duel circle`);
  }
  // the tight 2 m Gallery of Bells cannot back off as far as the 3 m Shingle
  assert.ok(computePanoDuelFraming(envOf('gallery_of_bells')).backM < computePanoDuelFraming(envOf('shingle')).backM);
});

test('4. duel placement puts hero and foe on env.duel.hero / env.duel.enemy and drives the camera from env.duel.camera', () => {
  for (const id of arenaIds) {
    const env = envOf(id);
    const d = env.duel, sepA = Math.hypot(d.enemy[0] - d.hero[0], d.enemy[2] - d.hero[2]);
    const playerPos = [0, 0, sepA / 2], foePos = [0, 0, -sepA / 2];           // same separation as authored
    const pl = computePanoPlacement(env, { playerPos, foePos, layout: 'duel' });
    assert.equal(pl.layout, 'duel');
    const h = pl.toGame(d.hero), e = pl.toGame(d.enemy);
    assert.ok(near(h[0], playerPos[0], 1e-6) && near(h[2], playerPos[2], 1e-6), `${id}: env.duel.hero lands on the hero`);
    assert.ok(near(e[0], foePos[0], 1e-6) && near(e[2], foePos[2], 1e-6), `${id}: env.duel.enemy lands on the foe`);
    const hook = makeCameraHook(env, pl);
    const eye = [...pl.homeEyeGame]; eye[1] = 1.38; const target = [0, 1.3, -1];
    hook(eye, target);
    const eyeA = pl.toArena(eye), tgtA = pl.toArena(target);
    for (let a = 0; a < 3; a++) assert.ok(near(eyeA[a], Math.min(env.safeCameraVolume.max[a], Math.max(env.safeCameraVolume.min[a], d.camera.pos[a])), 1e-6), `${id}: eye is env.duel.camera.pos (clamped)`);
    assert.ok(near(tgtA[1], d.camera.lookAt[1], 1e-6) && near(tgtA[2], d.camera.lookAt[2], 1e-6), `${id}: looks at env.duel.camera.lookAt`);
  }
});

test('5. the camera hook clamps the game camera to the safe volume and leaves it alone inside', () => {
  const env = envOf(arenaIds[0]);
  const pl = computePanoPlacement(env, { playerPos: [0, 0, 1.16], foePos: [0, 0, -1.16] });
  const hook = makeCameraHook(env, pl);
  const inside = [...pl.homeEyeGame]; inside[1] = 1.38;
  const before = [...inside];
  hook(inside, [0, 1.3, -1]);
  assert.deepEqual(inside, before, 'an eye inside the volume is not moved');
  const far = [pl.homeEyeGame[0] + 30, 9, pl.homeEyeGame[2] + 40];
  hook(far, [0, 1.3, -1]);
  const a = pl.toArena(far), sv = env.safeCameraVolume;
  for (let i = 0; i < 3; i++) assert.ok(a[i] >= sv.min[i] - 1e-6 && a[i] <= sv.max[i] + 1e-6, `axis ${i} clamped`);
  const p = [sv.max[0] + 1, sv.min[1] - 1, (sv.min[2] + sv.max[2]) / 2];
  assert.equal(clampToSafeVolume(env, p), true);
  assert.deepEqual(p, [sv.max[0], sv.min[1], (sv.min[2] + sv.max[2]) / 2]);
  assert.equal(clampToSafeVolume(env, p), false);

  // CameraChoreographer calls the hook right before it builds the view matrix
  const cam = new CameraChoreographer();
  let calls = 0;
  cam.panoCameraHook = (eye) => { calls += 1; eye[1] = 1.5; };
  cam._rebuildMatrices();
  assert.equal(calls, 1);
  assert.equal(cam.eye[1], 1.5);
  cam.panoCameraHook = null;
  cam._rebuildMatrices();
  assert.equal(calls, 1);
});

test('6. the plate shader keeps the viewer projection and alpha decode, and its AgX inverse is exact', () => {
  assert.match(PANO_VS, /vDir = position - uPanoPos;/);
  assert.match(PANO_VS, /vWin = uWinMat \* vDir;/);
  assert.match(PANO_FS, /f\.a = clamp\(\(f\.a - 0\.25\) \/ 0\.75, 0\.0, 1\.0\);/, 'front alpha: A = 0.25 + 0.75 * solid');
  assert.match(PANO_FS, /b\.a = clamp\(\(1\.0 - b\.a\) \/ 0\.75, 0\.0, 1\.0\);/, 'behind alpha: A = 1 - 0.75 * occluder');
  assert.match(PANO_FS, /vWin\.xy \/ max\(vWin\.z, 1e-4\) \* 0\.5 \+ 0\.5/, 'gnomonic window: one divide');
  for (const mode of ['MODE != 3', 'MODE != 0', 'MODE == 0', 'MODE == 1', 'MODE == 2']) assert.ok(PANO_FS.includes(`#if ${mode}`) || PANO_FS.includes(`#elif ${mode}`), mode);
  // AgX(inverse(d)) == d for display colours inside AgX's range, at the game's exposure
  let worst = 0;
  for (const d of [[0.02, 0.03, 0.04], [0.18, 0.18, 0.18], [0.1, 0.3, 0.32], [0.5, 0.45, 0.4], [0.7, 0.75, 0.8], [0.6, 0.5, 0.25], [0.05, 0.2, 0.22], [0.85, 0.85, 0.85]]) {
    const out = agxToneMap(agxInverse(d, 0.9), 0.9);
    for (let i = 0; i < 3; i++) worst = Math.max(worst, Math.abs(out[i] - d[i]));
  }
  assert.ok(worst < 2e-3, `AgX round trip error ${worst}`);
  assert.ok(agxInverse([0.5, 0.5, 0.5], 0.9).every((v) => v > 0.5), 'mid grey needs a scene value above the display value');
  const up = lightDirection(0, 90), fwd = lightDirection(0, 0), right = lightDirection(90, 0);
  assert.ok(near(up[1], 1) && near(fwd[2], -1) && near(right[0], 1), 'env.json light angles: az 0 = -Z, az 90 = +X, el 90 = up');
});

test('7. per-node switch: panorama arena when mapped and loadable, the old GLB otherwise', async () => {
  // no document / no WebGL (node, the headless test renderer): the renderer declines and the caller spawns the GLB
  const renderer = new EbbRenderer(null, { headlessThree: true, width: 932, height: 430 });
  assert.equal(await renderer.loadPanoArena('NODE_01', { playerPos: [0, 0, 1.16], foePos: [0, 0, -1.16] }), null);
  assert.equal(renderer.getPanoArenaTelemetry(), null);
  renderer.clearPanoArena(); renderer.clearScene();                       // both are safe with nothing loaded

  // the index loader: one fetch, null when there is no index
  _resetPanoArenaIndexForTests();
  let fetches = 0;
  const okFetch = async (url) => { fetches += 1; assert.equal(url, `${PANO_ARENA_ROOT}/index.json`); return { ok: true, json: async () => INDEX }; };
  assert.deepEqual(await loadPanoArenaIndex(okFetch), INDEX);
  assert.deepEqual(await loadPanoArenaIndex(okFetch), INDEX);
  assert.equal(fetches, 1);
  _resetPanoArenaIndexForTests();
  assert.equal(await loadPanoArenaIndex(async () => ({ ok: false })), null);
  _resetPanoArenaIndexForTests();
  assert.equal(await loadPanoArenaIndex(async () => { throw new Error('offline'); }), null);
  _resetPanoArenaIndexForTests();

  // main.js routes every climb / arena-mode arena load through the switch; title and store stay on their GLBs
  const main = fs.readFileSync(path.join(PUBLIC, 'js/main.js'), 'utf8');
  assert.match(main, /async _spawnArenaForNode\(nodeId,modelPath,stillCurrent=null\)/);
  assert.equal((main.match(/await this\._spawnArenaForNode\(/g) || []).length, 7);
  assert.equal((main.match(/this\.sceneActors\.arena=this\.renderer\.spawnInstance\(arenaAsset\)/g) || []).length, 3, 'helper fallback + title + store');
  const rsrc = fs.readFileSync(path.join(PUBLIC, 'js/engine/renderer_pbr.js'), 'utf8');
  assert.match(rsrc, /clearScene\(\)\{this\.clearPanoArena\(\);/, 'clearScene takes the panorama arena out');
  assert.match(rsrc, /if\(this\._panoArena\)\{this\._panoArena\.applyFrame\(this,/, 'per-frame light / fog / environment override');
  assert.match(rsrc, /gp\._overrideVisibility=\(\)=>\{ov\(\);const a=this\._panoArena;/, 'plates are left out of the GTAO pre-pass');
});

test('8. every arena carries floor slots for world props, and each mapped node can place its chest and pickups on them', () => {
  for (const id of arenaIds) {
    const env = envOf(id), sv = env.safeCameraVolume;
    const slots = INDEX.arenas[id].props?.slots;
    assert.ok(Array.isArray(slots) && slots.length >= 3, `${id}: index.json props.slots missing or too few (${slots?.length})`);
    for (const s of slots) {
      assert.equal(s.length, 4, `${id}: slot is [x, y, z, large]`);
      assert.ok(Math.abs(s[1]) <= 0.3, `${id}: slot ${s} is not on the floor plane`);
      assert.ok(s[2] < sv.min[2], `${id}: slot ${s} is not in front of the safe camera volume`);
      // seen from an eye on the volume's front face, within the view cone the generator uses
      const cx = (sv.min[0] + sv.max[0]) / 2, dx = s[0] - cx, dz = sv.min[2] - s[2];
      assert.ok(Math.abs(Math.atan2(dx, dz)) <= (32 * Math.PI) / 180 + 1e-6 && Math.hypot(dx, dz) <= 5.5 + 1e-6, `${id}: slot ${s} outside the view cone`);
    }
  }
  for (const [nodeId, id] of Object.entries(INDEX.nodes)) {
    const node = nodeById.get(nodeId), enc = node.encounter || {};
    const env = envOf(id), pl = computePanoPlacement(env, { playerPos: enc.playerCombatPos, foePos: enc.foeSpawnPos });
    const props = [...(node.chest ? [{ large: true }] : []), ...(node.pickupAnchors || []).map(() => ({ large: false }))];
    const pos = assignPanoPropSlots(INDEX.arenas[id].props.slots, pl, { playerPos: enc.playerCombatPos, foePos: enc.foeSpawnPos, props });
    const placed = pos.filter(Boolean);
    assert.ok(placed.length >= Math.min(props.length, 2), `${nodeId}: only ${placed.length} of ${props.length} props found a slot`);
    for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) {
      assert.ok(Math.hypot(placed[i][0] - placed[j][0], placed[i][2] - placed[j][2]) >= 0.9 - 1e-9, `${nodeId}: props overlap`);
    }
  }
});

test('9. assignPanoPropSlots: large props first and on large slots when free, off the duel line, apart, null when out of slots', () => {
  const ident = { toGame: (p) => [p[0], p[1], p[2]] };
  const P = [0, 0, 0], F = [0, 0, -2.5];
  const slots = [[0, 0, -1, true], [1.2, 0, -1, false], [-1.2, 0, -1.2, true], [1.5, 0, -1.4, true], [-1.3, 0.05, -3, false]];
  const out = assignPanoPropSlots(slots, ident, { playerPos: P, foePos: F, props: [{ large: false }, { large: true }, { large: false }, { large: false }] });
  assert.deepEqual(out[1], [-1.2, 0, -1.2], 'chest takes the first large slot that is off the line');
  assert.deepEqual(out[0], [1.2, 0, -1], 'the on-line slot [0, 0, -1] is skipped');
  assert.deepEqual(out[2], [-1.3, 0.05, -3], '[1.5, 0, -1.4] is too close to [1.2, 0, -1]');
  assert.equal(out[3], null);
  assert.deepEqual(assignPanoPropSlots([[1.5, 0, -1, false]], ident, { playerPos: P, foePos: F, props: [{ large: true }] }), [[1.5, 0, -1]], 'no large slot: a chest still gets a floor slot');
  assert.deepEqual(assignPanoPropSlots([], ident, { props: [{}] }), [null]);
  assert.deepEqual(assignPanoPropSlots(slots, null, { props: [{}] }), [null]);
});
