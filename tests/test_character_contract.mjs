// Character pipeline contract: what a character .glb must contain (docs/CHARACTER_PIPELINE_CONTRACT.md),
// the checker that enforces it, and the arm twist-bone drive for rigs whose skin is weighted to twist bones.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGLB, driveTwistBoneChannels, retargetSharedClipToParsed, GLTFInstance } from '../public/js/engine/gltf_loader.js';
import { Quat } from '../public/js/engine/math.js';
import {
  checkCharacter, checkCharacterFile, loadSharedClips, ALL_BONES, CORE_BONES, SOCKETS, REQUIRED_CLIPS,
} from '../tools/character_contract/check_character_glb.mjs';
import { DIR_ANIM_CLIPS } from '../public/js/combat/gestures.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAR_DIR = path.join(ROOT, 'public/assets/models/characters');
const EQUIP_DIR = path.join(ROOT, 'public/assets/models/equipment');
const DOC = path.join(ROOT, 'docs/CHARACTER_PIPELINE_CONTRACT.md');

const FIX = Object.freeze({ version: 1, upperarm_twist: 'counter', upperarm_twist_frac: 0.5, lowerarm_twist: 'with_wrist', lowerarm_twist_frac: 0.75, blend: 'linear' });

/** A bare arm chain in the loader's parsed-node shape; bones run along local +Y like the shipped rigs. */
function makeArmRig({ skinFixups = FIX, restUpper = [0, 0, 0, 1] } = {}) {
  const names = ['root', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_twist_01_l', 'lowerarm_twist_01_l'];
  const parents = [-1, 0, 1, 2, 1, 2];
  const trans = [[0, 0, 0], [0.2, 1.4, 0], [0, 0.28, 0], [0, 0.25, 0], [0, 0.14, 0], [0, 0.12, 0]];
  const nodes = names.map((name, index) => ({
    index, name, parent: parents[index], children: [], mesh: null, skin: null, matrix: null,
    translation: new Float32Array(trans[index]), rotation: new Float32Array(index === 1 ? restUpper : [0, 0, 0, 1]), scale: new Float32Array([1, 1, 1]),
  }));
  nodes.forEach((n) => { if (n.parent >= 0) nodes[n.parent].children.push(n.index); });
  return { nodes, skins: [], meshes: [], materials: [], images: [], animations: [], skinFixups };
}
function clipOf(rig, keysByBone, times) {
  const anim = { name: 'T', duration: times[times.length - 1], samplers: [], channels: [] };
  for (const [bone, quats] of Object.entries(keysByBone)) {
    const idx = rig.nodes.find((n) => n.name === bone).index;
    anim.channels.push({ samplerIndex: anim.samplers.length, targetNode: idx, targetNodeName: bone, path: 'rotation' });
    anim.samplers.push({ input: new Float32Array(times), output: new Float32Array(quats.flat()), interpolation: 'LINEAR' });
  }
  return anim;
}
const axisAngle = (axis, deg) => Array.from(Quat.setAxisAngle(Quat.create(), axis, (deg * Math.PI) / 180));
const mul = (a, b) => Array.from(Quat.multiply(Quat.create(), a, b));
function channelQuats(anim, bone) {
  const ch = anim.channels.find((c) => c.targetNodeName === bone && c.path === 'rotation');
  if (!ch) return null;
  const o = anim.samplers[ch.samplerIndex].output, out = [];
  for (let k = 0; k < o.length; k += 4) out.push([o[k], o[k + 1], o[k + 2], o[k + 3]]);
  return out;
}
/** Signed rotation angle of q about `axis`, in degrees (q is expected to be a pure rotation about it). */
function angleAbout(q, axis) {
  const s = q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2];
  let a = (2 * Math.atan2(s, q[3]) * 180) / Math.PI;
  while (a > 180) a -= 360;
  while (a <= -180) a += 360;
  return a;
}
const offAxis = (q, axis) => Math.hypot(q[0], q[1], q[2]) - Math.abs(q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2]);

test('1. Every shipped fighter and every hero armour body satisfies the contract checker', () => {
  const shared = loadSharedClips();
  assert.ok(shared, 'forge_shared_clips.glb is present');
  const foes = fs.readdirSync(CHAR_DIR).filter((f) => /^foe_\d+\.glb$/.test(f)).sort();
  assert.ok(foes.length >= 28);
  for (const f of foes) {
    const res = checkCharacterFile(path.join(CHAR_DIR, f), { role: 'foe', sharedParsed: shared });
    assert.deepEqual(res.errors, [], `${f}: ${res.errors.join('; ')}`);
    assert.ok(res.info.joints >= 59 && res.info.joints <= 128, `${f}: ${res.info.joints} joints`);
    assert.equal(res.info.skinFixups, null, `${f}: shipped rigs carry no skinFixups`);
  }
  const heroes = fs.readdirSync(EQUIP_DIR).filter((f) => /^hero_arm_\d+\.glb$/.test(f)).sort();
  assert.ok(heroes.length >= 9);
  for (const f of heroes) {
    const res = checkCharacterFile(path.join(EQUIP_DIR, f), { role: 'hero', sharedParsed: shared });
    assert.deepEqual(res.errors, [], `${f}: ${res.errors.join('; ')}`);
    for (const [name, c] of Object.entries(res.clips)) assert.equal(c.source, 'native', `${f}: ${name} is embedded`);
  }
});

test('2. The checker reports what is wrong with a non-conforming rig', () => {
  const shared = loadSharedClips();
  const parsed = parseGLB(fs.readFileSync(path.join(CHAR_DIR, 'foe_01.glb')));
  // rename a core bone, detach a socket, weight nothing differently: three independent faults
  const hand = parsed.nodes.find((n) => n.name === 'hand_r');
  hand.name = 'RightHand';
  const res = checkCharacter(parsed, { role: 'foe', sharedParsed: shared });
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes('missing bone "hand_r"')), res.errors.join('; '));
  assert.ok(res.errors.some((e) => e.includes('"WeaponMountR" must be a child of "hand_r"')), res.errors.join('; '));

  const p2 = parseGLB(fs.readFileSync(path.join(CHAR_DIR, 'foe_01.glb')));
  // give the upper-arm twist bone some skin weight without declaring skinFixups
  const twistJoint = p2.skins[0].joints.findIndex((j) => p2.nodes[j].name === 'upperarm_twist_01_l');
  const prim = p2.meshes[0].primitives[0];
  prim.joints[0] = twistJoint; prim.weights[0] = 0.6;
  const r2 = checkCharacter(p2, { role: 'foe', sharedParsed: shared });
  assert.ok(r2.errors.some((e) => e.includes('weighted to twist bones') && e.includes('skinFixups')), r2.errors.join('; '));
  // the same skin with the declaration is accepted
  p2.skinFixups = { ...FIX };
  const r3 = checkCharacter(p2, { role: 'foe', sharedParsed: shared });
  assert.deepEqual(r3.errors, []);
  // an unknown twist convention is refused rather than guessed at
  p2.skinFixups = { ...FIX, upperarm_twist: 'dual_quat' };
  assert.ok(checkCharacter(p2, { role: 'foe', sharedParsed: shared }).errors.some((e) => e.includes('upperarm_twist')));
});

test('3. Rigs without skinFixups are untouched: no channels added, shared retarget unchanged', () => {
  const shared = loadSharedClips();
  const parsed = parseGLB(fs.readFileSync(path.join(CHAR_DIR, 'foe_01.glb')));
  assert.equal(parsed.skinFixups, null);
  for (const a of parsed.animations) assert.equal(a._twistChannelsDriven, undefined, a.name);
  const anim = parsed.animations.find((a) => a.name === 'Slash_L2R');
  const nCh = anim.channels.length, nS = anim.samplers.length;
  assert.equal(driveTwistBoneChannels(anim, parsed, { replace: true }), 0);
  assert.equal(anim.channels.length, nCh);
  assert.equal(anim.samplers.length, nS);
  const src = shared.animations.find((a) => a.name === 'attack_swing');
  const ret = retargetSharedClipToParsed(src, shared, parsed);
  assert.equal(ret._twistChannelsDriven, undefined);
  const matched = src.channels.filter((ch) => ch.path === 'rotation' && parsed.nodes.some((n) => n.name === ch.targetNodeName)).length;
  assert.equal(ret.channels.filter((ch) => ch.path === 'rotation').length, matched, 'one rotation channel per name-matched source channel, nothing more');
  const inst = new GLTFInstance(parsed);
  assert.equal(inst.getBoneSkinningDiagnostics().twistDriven, false);
});

test('4. Upper-arm twist bone counter-rotates by upperarm_twist_frac of the twist, and ignores swing', () => {
  const Y = [0, 1, 0];
  const rig = makeArmRig();
  const times = [0, 0.25, 0.5, 0.75];
  const twists = [0, 40, 90, -60];
  const anim = clipOf(rig, { upperarm_l: twists.map((d) => axisAngle(Y, d)) }, times);
  assert.equal(driveTwistBoneChannels(anim, rig), 1, 'upper twist written; the hand is unkeyed so the forearm twist bone stays at rest');
  const q = channelQuats(anim, 'upperarm_twist_01_l');
  assert.equal(q.length, times.length);
  twists.forEach((d, k) => {
    assert.ok(Math.abs(angleAbout(q[k], Y) - -0.5 * d) < 0.01, `key ${k}: ${angleAbout(q[k], Y)} vs ${-0.5 * d}`);
    assert.ok(offAxis(q[k], Y) < 1e-6, 'rotation is about the bone axis only');
  });
  assert.equal(channelQuats(anim, 'lowerarm_twist_01_l'), null);

  // pure swing (about X and Z) leaves the twist bone at rest
  const swing = clipOf(rig, { upperarm_l: [axisAngle([1, 0, 0], 0), axisAngle([1, 0, 0], 70), axisAngle([0, 0, 1], -55)] }, [0, 0.3, 0.6]);
  driveTwistBoneChannels(swing, rig);
  for (const k of channelQuats(swing, 'upperarm_twist_01_l')) assert.ok(Math.abs(k[3]) > 1 - 1e-6, 'identity');

  // swing and twist together: only the twist part is shared out; rest rotation of the arm is taken out first
  const rest = axisAngle([0, 0, 1], -80);
  const rig2 = makeArmRig({ restUpper: rest });
  const posed = mul(rest, mul(axisAngle([1, 0, 0], 35), axisAngle(Y, 50)));
  const both = clipOf(rig2, { upperarm_l: [rest, posed] }, [0, 0.4]);
  driveTwistBoneChannels(both, rig2);
  const qb = channelQuats(both, 'upperarm_twist_01_l');
  assert.ok(Math.abs(angleAbout(qb[0], Y)) < 0.01, 'rest pose -> no twist');
  assert.ok(Math.abs(angleAbout(qb[1], Y) - -25) < 0.05, `50 deg twist -> -25 deg, got ${angleAbout(qb[1], Y)}`);
});

test('5. Forearm twist bone follows lowerarm_twist_frac of the wrist twist, continuously past 180 degrees', () => {
  const Y = [0, 1, 0];
  const rig = makeArmRig();
  const degs = [0, 60, 120, 170, 200, 240];
  const anim = clipOf(rig, { hand_l: degs.map((d) => axisAngle(Y, d)) }, degs.map((_, i) => i * 0.1));
  assert.equal(driveTwistBoneChannels(anim, rig), 1);
  const q = channelQuats(anim, 'lowerarm_twist_01_l');
  degs.forEach((d, k) => {
    const want = 0.75 * d;                       // 240 deg of wrist -> 180 deg on the twist bone, no flip to the short way round
    let got = angleAbout(q[k], Y);
    if (want > 179 && got < 0) got += 360;
    assert.ok(Math.abs(got - want) < 0.02, `wrist ${d}: twist bone ${got}, want ${want}`);
  });
  for (let k = 1; k < q.length; k++) {
    const dot = Math.abs(q[k][0] * q[k - 1][0] + q[k][1] * q[k - 1][1] + q[k][2] * q[k - 1][2] + q[k][3] * q[k - 1][3]);
    assert.ok((2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI < 50, 'no jump between neighbouring keys');
  }
  // custom fractions from the file are honoured
  const rig2 = makeArmRig({ skinFixups: { ...FIX, lowerarm_twist_frac: 0.4, upperarm_twist_frac: 0.25 } });
  const a2 = clipOf(rig2, { hand_l: [axisAngle(Y, 0), axisAngle(Y, 100)], upperarm_l: [axisAngle(Y, 0), axisAngle(Y, 80)] }, [0, 1]);
  assert.equal(driveTwistBoneChannels(a2, rig2), 2);
  assert.ok(Math.abs(angleAbout(channelQuats(a2, 'lowerarm_twist_01_l')[1], Y) - 40) < 0.02);
  assert.ok(Math.abs(angleAbout(channelQuats(a2, 'upperarm_twist_01_l')[1], Y) - -20) < 0.02);
});

test('6. Existing twist keys: kept without replace, overwritten with it; unkeyed driver removes a stale channel', () => {
  const Y = [0, 1, 0];
  const rig = makeArmRig();
  const stale = [axisAngle(Y, 0), axisAngle(Y, 77)];
  const mk = () => clipOf(rig, { upperarm_l: [axisAngle(Y, 0), axisAngle(Y, 90)], upperarm_twist_01_l: stale }, [0, 1]);
  const kept = mk();
  assert.equal(driveTwistBoneChannels(kept, rig), 0);
  assert.ok(Math.abs(angleAbout(channelQuats(kept, 'upperarm_twist_01_l')[1], Y) - 77) < 0.01);
  const replaced = mk();
  const staleSampler = replaced.samplers[1].output;
  assert.equal(driveTwistBoneChannels(replaced, rig, { replace: true }), 1);
  assert.ok(Math.abs(angleAbout(channelQuats(replaced, 'upperarm_twist_01_l')[1], Y) - -45) < 0.01);
  assert.equal(replaced.channels.filter((c) => c.targetNodeName === 'upperarm_twist_01_l').length, 1, 'still one channel for the bone');
  assert.ok(Math.abs(angleAbout([...staleSampler.slice(4, 8)], Y) - 77) < 0.01, 'the old sampler data is not written over (it may be shared)');
  const orphan = clipOf(rig, { upperarm_twist_01_l: stale }, [0, 1]);
  assert.equal(driveTwistBoneChannels(orphan, rig, { replace: true }), 0);
  assert.equal(channelQuats(orphan, 'upperarm_twist_01_l'), null, 'arm at rest -> twist bone at rest');
});

test('7. parseGLB reads asset.extras.skinFixups; a shared clip retargeted onto such a rig gets driven twist channels', () => {
  const glbOf = (json) => {
    const body = Buffer.from(JSON.stringify(json));
    const pad = (4 - (body.length % 4)) % 4;
    const chunk = Buffer.concat([body, Buffer.alloc(pad, 0x20)]);
    const head = Buffer.alloc(20);
    head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(20 + chunk.length, 8);
    head.writeUInt32LE(chunk.length, 12); head.writeUInt32LE(0x4e4f534a, 16);
    return new Uint8Array(Buffer.concat([head, chunk]));
  };
  const nodes = [{ name: 'root', children: [1] }, { name: 'upperarm_l' }];
  assert.deepEqual(parseGLB(glbOf({ asset: { version: '2.0', extras: { skinFixups: FIX } }, nodes })).skinFixups, { ...FIX });
  assert.equal(parseGLB(glbOf({ asset: { version: '2.0' }, nodes })).skinFixups, null);

  // a shipped 59-bone rig, declared as twist-weighted: same skeleton, so this is exactly what a new character sees
  const shared = loadSharedClips();
  const parsed = parseGLB(fs.readFileSync(path.join(CHAR_DIR, 'foe_01.glb')));
  parsed.skinFixups = { ...FIX };
  const src = shared.animations.find((a) => a.name === 'Slash_U2D');
  const plainTarget = parseGLB(fs.readFileSync(path.join(CHAR_DIR, 'foe_01.glb')));
  const plain = retargetSharedClipToParsed(src, shared, plainTarget);
  const driven = retargetSharedClipToParsed(src, shared, parsed);
  assert.equal(driven._twistChannelsDriven, 4, 'both arms, upper and lower');
  assert.equal(driven.channels.length, plain.channels.length, 'channels are replaced, not duplicated');
  for (const side of ['l', 'r']) {
    for (const [tw, drv, gain, restFirst] of [[`upperarm_twist_01_${side}`, `upperarm_${side}`, -0.5, true], [`lowerarm_twist_01_${side}`, `hand_${side}`, 0.75, false]]) {
      const tq = channelQuats(driven, tw), dq = channelQuats(driven, drv);
      assert.equal(tq.length, dq.length);
      const axisNode = parsed.nodes.find((n) => n.name === (restFirst ? `lowerarm_${side}` : `hand_${side}`));
      const len = Math.hypot(...axisNode.translation), ax = Array.from(axisNode.translation).map((v) => v / len);
      const rest = Array.from(parsed.nodes.find((n) => n.name === drv).rotation), restInv = [-rest[0], -rest[1], -rest[2], rest[3]];
      let maxTwist = 0;
      for (let k = 0; k < tq.length; k++) {
        const d = restFirst ? mul(restInv, dq[k]) : mul(dq[k], restInv);
        const want = gain * angleAbout(d, ax);
        const got = angleAbout(tq[k], ax);
        assert.ok(offAxis(tq[k], ax) < 1e-4, `${tw}: rotates about the limb axis only`);
        const diff = Math.abs(((got - want + 540) % 360) - 180);
        assert.ok(diff < 0.2 || Math.abs(Math.abs(angleAbout(d, ax)) - 180) < 2, `${tw} key ${k}: ${got.toFixed(2)} vs ${want.toFixed(2)}`);
        maxTwist = Math.max(maxTwist, Math.abs(got));
      }
      assert.ok(Number.isFinite(maxTwist));
    }
  }
  // the driven clip plays through the loader's own sampler with unit twist quaternions and finite joints
  const inst = new GLTFInstance(parsed);
  inst.bindSharedAnimations(shared);
  parsed.animations.length = 0; inst.animations.length = 0; inst.animMap.clear();
  assert.ok(inst.playAnimation('Slash_U2D', { loop: false }));
  assert.equal(inst.activeAnim._isSharedRetarget, true);
  inst.update?.(0.3);
  const diag = inst.getBoneSkinningDiagnostics();
  assert.equal(diag.twistDriven, true);
  assert.equal(diag.finiteJointMatrices, true);
});

test('8. The contract document names every bone, socket and required clip the checker and the combat code use', () => {
  const doc = fs.readFileSync(DOC, 'utf8');
  assert.equal(ALL_BONES.length, 59);
  assert.equal(CORE_BONES.length, 21);
  for (const b of ALL_BONES) assert.ok(doc.includes(`\`${b}\``), `bone ${b} documented`);
  for (const [s, parent] of Object.entries(SOCKETS)) {
    assert.ok(doc.includes(`\`${s}\``), `socket ${s} documented`);
    assert.ok(doc.includes(`\`${parent}\``));
  }
  for (const c of [...REQUIRED_CLIPS.common, ...REQUIRED_CLIPS.foe, ...REQUIRED_CLIPS.hero]) assert.ok(doc.includes(`\`${c}\``), `clip ${c} documented`);
  // the eight attack directions the parry system reads map onto the eight slash clips in the document
  for (const clip of DIR_ANIM_CLIPS) assert.ok(doc.includes(`\`${clip.replace('_Diag_', '_')}\``), `${clip} documented`);
  for (const p of ['Parry_R', 'Parry_UR', 'Parry_U', 'Parry_UL', 'Parry_L', 'Parry_DL', 'Parry_D', 'Parry_DR']) assert.ok(doc.includes(`\`${p}\``), `${p} documented`);
  for (const key of ['skinFixups', 'upperarm_twist_frac', 'lowerarm_twist_frac', 'check_character_glb.mjs', 'forge_shared_clips.glb', 'enemies_db.js', 'build_asset_manifest.py']) {
    assert.ok(doc.includes(key), `${key} mentioned`);
  }
});
