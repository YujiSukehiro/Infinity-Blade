import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GLTFInstance, parseGLB, retargetSharedClipToParsed } from '../public/js/engine/gltf_loader.js';
import { Quat } from '../public/js/engine/math.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadParsed(relPublicPath) {
  const abs = path.join(ROOT, 'public', relPublicPath);
  assert.ok(fs.existsSync(abs), `Missing GLB: ${abs}`);
  const buf = fs.readFileSync(abs);
  return parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

function makeInst(parsed) {
  const inst = new GLTFInstance({ parsed });
  inst.setTransform([0, 0, 0], Quat.create(0, 0, 0, 1), 1.0);
  inst.update(0);
  return inst;
}

function nodeIdx(parsed, name) {
  for (let i = 0; i < parsed.nodes.length; i++) {
    if (parsed.nodes[i]?.name === name) return i;
  }
  return -1;
}

function getRot3(inst, idx) {
  const m = inst.nodeWorldMatrices[idx];
  const sx = Math.hypot(m[0], m[1], m[2]) || 1;
  const sy = Math.hypot(m[4], m[5], m[6]) || 1;
  const sz = Math.hypot(m[8], m[9], m[10]) || 1;
  return [
    m[0] / sx, m[4] / sy, m[8] / sz,
    m[1] / sx, m[5] / sy, m[9] / sz,
    m[2] / sx, m[6] / sy, m[10] / sz,
  ];
}

function getPos3(inst, idx) {
  const m = inst.nodeWorldMatrices[idx];
  return [m[12], m[13], m[14]];
}

const mul3 = (a, b) => [
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
];
const tr3 = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
const mulVec3 = (m, v) => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const rotDeg3 = (a, b) => {
  const rel = mul3(tr3(a), b);
  const c = Math.max(-1, Math.min(1, (rel[0] + rel[4] + rel[8] - 1) * 0.5));
  return (Math.acos(c) * 180) / Math.PI;
};

function shortestArc3(v0, v1, fb = [1, 0, 0]) {
  const n0 = Math.hypot(...v0) || 1;
  const n1 = Math.hypot(...v1) || 1;
  const u0 = [v0[0] / n0, v0[1] / n0, v0[2] / n0];
  const u1 = [v1[0] / n1, v1[1] / n1, v1[2] / n1];
  const c = Math.max(-1, Math.min(1, u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]));
  if (c > 0.999995) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  let ax;
  let s;
  if (c < -0.999) {
    const d = fb[0] * u0[0] + fb[1] * u0[1] + fb[2] * u0[2];
    ax = [fb[0] - d * u0[0], fb[1] - d * u0[1], fb[2] - d * u0[2]];
    let na = Math.hypot(...ax);
    if (na < 1e-6) {
      ax = Math.abs(u0[0]) < 0.8 ? [0, u0[2], -u0[1]] : [-u0[2], 0, u0[0]];
      na = Math.hypot(...ax);
    }
    ax = [ax[0] / na, ax[1] / na, ax[2] / na];
    s = 0;
  } else {
    ax = [u0[1] * u1[2] - u0[2] * u1[1], u0[2] * u1[0] - u0[0] * u1[2], u0[0] * u1[1] - u0[1] * u1[0]];
    s = Math.hypot(...ax);
    ax = [ax[0] / s, ax[1] / s, ax[2] / s];
  }
  const K = [0, -ax[2], ax[1], ax[2], 0, -ax[0], -ax[1], ax[0], 0];
  const K2 = mul3(K, K);
  const kScale = c < -0.999 ? 2.0 : 1.0 - c;
  return [
    1 + s * K[0] + kScale * K2[0], s * K[1] + kScale * K2[1], s * K[2] + kScale * K2[2],
    s * K[3] + kScale * K2[3], 1 + s * K[4] + kScale * K2[4], s * K[5] + kScale * K2[5],
    s * K[6] + kScale * K2[6], s * K[7] + kScale * K2[7], 1 + s * K[8] + kScale * K2[8],
  ];
}

function parentHingeSwingRef3(vFrom, vNow, mPerpIn, r0) {
  const n0 = Math.hypot(...vFrom) || 1;
  const n1 = Math.hypot(...vNow) || 1;
  const u0 = [vFrom[0] / n0, vFrom[1] / n0, vFrom[2] / n0];
  const u1 = [vNow[0] / n1, vNow[1] / n1, vNow[2] / n1];
  const dp = mPerpIn[0] * u0[0] + mPerpIn[1] * u0[1] + mPerpIn[2] * u0[2];
  const mpRaw = [mPerpIn[0] - dp * u0[0], mPerpIn[1] - dp * u0[1], mPerpIn[2] - dp * u0[2]];
  const nm = Math.hypot(...mpRaw) || 1;
  const mp = [mpRaw[0] / nm, mpRaw[1] / nm, mpRaw[2] / nm];
  const fb = [u0[1] * mp[2] - u0[2] * mp[1], u0[2] * mp[0] - u0[0] * mp[2], u0[0] * mp[1] - u0[1] * mp[0]];
  const c = Math.max(-1, Math.min(1, u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]));
  const rSw1 = mul3(shortestArc3(u0, u1, fb), r0);
  if (c >= -0.55) return rSw1;
  const rSw2 = mul3(shortestArc3(mp, u1, fb), mul3(shortestArc3(u0, mp, fb), r0));
  if (c <= -0.85) return rSw2;
  const tB = (-0.55 - c) / 0.30;
  const w = tB * tB * (3 - 2 * tB);
  const mRel = mul3(rSw2, tr3(rSw1));
  const cTw = Math.max(-1, Math.min(1, (mRel[0] + mRel[4] + mRel[8] - 1) * 0.5));
  const sTw = 0.5 * ((mRel[7] - mRel[5]) * u1[0] + (mRel[2] - mRel[6]) * u1[1] + (mRel[3] - mRel[1]) * u1[2]);
  const th = w * Math.atan2(sTw, cTw);
  const ct = Math.cos(th);
  const st = Math.sin(th);
  const omc = 1 - ct;
  const [x, y, z] = u1;
  return mul3([
    ct + x * x * omc, x * y * omc - z * st, x * z * omc + y * st,
    y * x * omc + z * st, ct + y * y * omc, y * z * omc - x * st,
    z * x * omc - y * st, z * y * omc + x * st, ct + z * z * omc,
  ], rSw1);
}

test('1. Runtime retargetSharedClipToParsed eliminates recursive qTmp1 aliasing & bounds limb twist on big Wreckers', () => {
  const sharedParsed = loadParsed('assets/models/characters/forge_shared_clips.glb');
  const bigTitans = [
    'titan_07', 'titan_09', 'titan_14', 'titan_20',
    'titan_22', 'titan_24', 'titan_25', 'titan_26', 'titan_27', 'titan_28',
  ];
  const sharedClipNames = ['Slash_L2R', 'Hit_React_Heavy', 'Giant_Overhead_Smash', 'Mech_Turret_Spin', 'Death_Collapse_Giant'];

  for (const tid of bigTitans) {
    const parsed = loadParsed(`assets/models/characters/${tid}.glb`);
    const bindInst = makeInst(parsed);
    const uaR = nodeIdx(parsed, 'upperarm_r');
    const laR = nodeIdx(parsed, 'lowerarm_r');
    const hdR = nodeIdx(parsed, 'hand_r');
    const thL = nodeIdx(parsed, 'thigh_l');
    const caL = nodeIdx(parsed, 'calf_l');
    const ftL = nodeIdx(parsed, 'foot_l');
    const rUaBind = getRot3(bindInst, uaR);
    const rLaBind = getRot3(bindInst, laR);
    const rThBind = getRot3(bindInst, thL);
    const rCaBind = getRot3(bindInst, caL);
    const lbrLa = mul3(tr3(rUaBind), rLaBind);
    const lbrCa = mul3(tr3(rThBind), rCaBind);
    const pElB = getPos3(bindInst, laR);
    const pWrB = getPos3(bindInst, hdR);
    const dLa = Math.hypot(pWrB[0] - pElB[0], pWrB[1] - pElB[1], pWrB[2] - pElB[2]) || 1;
    const vLaB = [(pWrB[0] - pElB[0]) / dLa, (pWrB[1] - pElB[1]) / dLa, (pWrB[2] - pElB[2]) / dLa];
    const pCaB = getPos3(bindInst, caL);
    const pFtB = getPos3(bindInst, ftL);
    const dCa = Math.hypot(pFtB[0] - pCaB[0], pFtB[1] - pCaB[1], pFtB[2] - pCaB[2]) || 1;
    const vCaB = [(pFtB[0] - pCaB[0]) / dCa, (pFtB[1] - pCaB[1]) / dCa, (pFtB[2] - pCaB[2]) / dCa];

    for (const scName of sharedClipNames) {
      const srcAnim = sharedParsed.animations.find((a) => a.name === scName);
      assert.ok(srcAnim, `Expected ${scName} in forge_shared_clips.glb`);
      const ret = retargetSharedClipToParsed(srcAnim, sharedParsed, parsed);
      assert.ok(ret && ret.channels.length >= 15, `${tid}: retargetSharedClipToParsed(${scName}) returned valid channels`);

      const inst = makeInst(parsed);
      for (const u of [0.0, 0.25, 0.5, 0.75, 1.0]) {
        inst._sampleAnimation(ret, ret.duration * u);
        inst.updateMatrices();
        const rUaNow = getRot3(inst, uaR);
        const rLaNow = getRot3(inst, laR);
        const dRUa = mul3(rUaNow, tr3(rUaBind));
        const pEl = getPos3(inst, laR);
        const pWr = getPos3(inst, hdR);
        const vLaNow = [pWr[0] - pEl[0], pWr[1] - pEl[1], pWr[2] - pEl[2]];
        const rLaZero = mul3(shortestArc3(mulVec3(dRUa, vLaB), vLaNow), mul3(rUaNow, lbrLa));
        const faTwist = rotDeg3(rLaZero, rLaNow);
        assert.ok(faTwist <= 80.0, `${tid} runtime retarget ${scName}@${u} forearm twist ${faTwist.toFixed(1)}° <= 80°`);

        const rThNow = getRot3(inst, thL);
        const rCaNow = getRot3(inst, caL);
        const dRTh = mul3(rThNow, tr3(rThBind));
        const pCa = getPos3(inst, caL);
        const pFt = getPos3(inst, ftL);
        const vCaNow = [pFt[0] - pCa[0], pFt[1] - pCa[1], pFt[2] - pCa[2]];
        const rCaZero = mul3(shortestArc3(mulVec3(dRTh, vCaB), vCaNow), mul3(rThNow, lbrCa));
        const kneeTwist = rotDeg3(rCaZero, rCaNow);
        assert.ok(kneeTwist <= 38.0, `${tid} runtime retarget ${scName}@${u} knee twist ${kneeTwist.toFixed(1)}° <= 38°`);
      }
    }
  }
});

test('2. All 28 Wreckers have 0 contralateral limb skin leaks, 0 ribcage leg leaks & shoulder-girdle blended pauldrons', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/enemies_catalog.json'), 'utf8'));
  for (const t of catalog.titans) {
    const parsed = loadParsed(t.modelPath);
    const skin = parsed.skins[0];
    const slotNames = skin.joints.map((ni) => parsed.nodes[ni]?.name || '');
    const sp2Idx = nodeIdx(parsed, 'spine_02');
    const bindInst = makeInst(parsed);
    const ySp2 = sp2Idx >= 0 ? getPos3(bindInst, sp2Idx)[1] : 999;

    const legSlots = new Set();
    const twistSlots = new Set();
    const leftLimbSlots = new Set();
    const rightLimbSlots = new Set();
    const uaSlots = new Set();

    slotNames.forEach((nm, si) => {
      if (/twist/i.test(nm)) twistSlots.add(si);
      if (/^(thigh|calf|foot|ball)_/.test(nm)) legSlots.add(si);
      if (/^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_l$/.test(nm)) leftLimbSlots.add(si);
      if (/^(clavicle|upperarm|lowerarm|hand|thigh|calf|foot|ball)_r$/.test(nm)) rightLimbSlots.add(si);
      if (nm === 'upperarm_l' || nm === 'upperarm_r') uaSlots.add(si);
    });

    const prim = parsed.meshes[0].primitives[0];
    const pos = prim.positions;
    const jArr = prim.joints;
    const wArr = prim.weights;
    const nVerts = prim.vertexCount;

    let maxTwistW = 0;
    let maxRibLegW = 0;
    let contralateralLeaks = 0;
    let pureUpperarmHighVerts = 0;
    const uaY = Math.max(
      getPos3(bindInst, nodeIdx(parsed, 'upperarm_l'))[1],
      getPos3(bindInst, nodeIdx(parsed, 'upperarm_r'))[1],
    );

    for (let v = 0; v < nVerts; v++) {
      const vy = pos[v * 3 + 1];
      let hasL = false;
      let hasR = false;
      let uaOnlyW = 0;
      for (let c = 0; c < 4; c++) {
        const js = jArr[v * 4 + c];
        const w = wArr[v * 4 + c];
        if (w <= 1e-4) continue;
        if (twistSlots.has(js) && w > maxTwistW) maxTwistW = w;
        if (vy > ySp2 + 0.02 && legSlots.has(js) && w > maxRibLegW) maxRibLegW = w;
        if (leftLimbSlots.has(js) && w > 0.02) hasL = true;
        if (rightLimbSlots.has(js) && w > 0.02) hasR = true;
        if (uaSlots.has(js)) uaOnlyW += w;
      }
      if (hasL && hasR) contralateralLeaks++;
      if (vy > uaY + 0.12 && uaOnlyW > 0.995) pureUpperarmHighVerts++;
    }

    assert.equal(maxTwistW, 0, `${t.id}: twist bone weight must be 0`);
    assert.equal(maxRibLegW, 0, `${t.id}: ribcage leg-bone leak must be 0`);
    assert.equal(contralateralLeaks, 0, `${t.id}: contralateral left/right limb co-blend vertices must be 0 (found ${contralateralLeaks})`);
    assert.equal(pureUpperarmHighVerts, 0, `${t.id}: high shoulder pauldron/pod vertices must co-blend with clavicle/spine_03, not 100% upperarm`);
  }
});

test('3. Heavy Brute, Colossal Giant & Mech Wreckers satisfy strict forearm, knee, humerus & waist twist bounds across combat clips', () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/data/enemies_catalog.json'), 'utf8'));
  const targetTitans = catalog.titans.filter(
    (t) => ['RIG_B_BRUTE', 'RIG_D_GIANT', 'RIG_E_MECH'].includes(t.rigClass) || ['titan_07', 'titan_20', 'titan_21'].includes(t.id),
  );

  for (const t of targetTitans) {
    const parsed = loadParsed(t.modelPath);
    const bindInst = makeInst(parsed);
    const bones = [
      'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
      'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r',
      'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r',
    ];
    const idx = Object.fromEntries(bones.map((b) => [b, nodeIdx(parsed, b)]));
    const bindR = Object.fromEntries(bones.map((b) => [b, getRot3(bindInst, idx[b])]));
    const bindRT = Object.fromEntries(bones.map((b) => [b, tr3(bindR[b])]));
    const bindVLa = {};
    const bindLbrLa = {};
    const bindVCa = {};
    const bindLbrCa = {};
    for (const s of ['l', 'r']) {
      const pEl = getPos3(bindInst, idx[`lowerarm_${s}`]);
      const pWr = getPos3(bindInst, idx[`hand_${s}`]);
      const dl = Math.hypot(pWr[0] - pEl[0], pWr[1] - pEl[1], pWr[2] - pEl[2]) || 1;
      bindVLa[s] = [(pWr[0] - pEl[0]) / dl, (pWr[1] - pEl[1]) / dl, (pWr[2] - pEl[2]) / dl];
      bindLbrLa[s] = mul3(bindRT[`upperarm_${s}`], bindR[`lowerarm_${s}`]);

      const pCa = getPos3(bindInst, idx[`calf_${s}`]);
      const pFt = getPos3(bindInst, idx[`foot_${s}`]);
      const dc = Math.hypot(pFt[0] - pCa[0], pFt[1] - pCa[1], pFt[2] - pCa[2]) || 1;
      bindVCa[s] = [(pFt[0] - pCa[0]) / dc, (pFt[1] - pCa[1]) / dc, (pFt[2] - pCa[2]) / dc];
      bindLbrCa[s] = mul3(bindRT[`thigh_${s}`], bindR[`calf_${s}`]);
    }

    const clipsToCheck = [
      'Idle_Combat', 'Slash_L2R', 'Slash_UL2DR', 'Slash_U2D',
      'Combo_Finish_Heavy', 'Combo_Finish_Huge', 'Titan_Unblockable_Sky_Cleave',
      'Hit_React_Heavy', 'Death_Collapse',
    ];
    if (t.rigClass === 'RIG_D_GIANT') {
      clipsToCheck.push('Giant_Overhead_Smash', 'Giant_Pillar_Sweep', 'Giant_Foot_Stomp');
    } else if (t.rigClass === 'RIG_E_MECH') {
      clipsToCheck.push('ZeroMech_Hydraulic_Slam', 'Mech_Turret_Spin', 'Mech_Jet_Leap_Slam');
    }

    const inst = makeInst(parsed);
    for (const cname of clipsToCheck) {
      const ok = inst.playAnimation(cname, { loop: false, speed: 1.0, restart: true, crossFade: 0 });
      assert.equal(ok, true, `${t.id} missing clip ${cname}`);
      const dur = inst.activeAnim.duration;
      const steps = 16;
      for (let s = 0; s <= steps; s++) {
        const ts = (dur * s) / steps;
        inst.animTime = ts;
        inst._sampleAnimation(inst.activeAnim, ts);
        inst.updateMatrices();

        if (cname === 'Idle_Combat' && s === 0) {
          for (const side of ['l', 'r']) {
            const pS = getPos3(inst, idx[`upperarm_${side}`]);
            const pE = getPos3(inst, idx[`lowerarm_${side}`]);
            const vy = pE[1] - pS[1];
            const vl = Math.hypot(pE[0] - pS[0], vy, pE[2] - pS[2]) || 1;
            const downDot = -vy / vl;
            assert.ok(downDot >= 0.79, `${t.id} Idle_Combat upperarm_${side} downDot=${downDot.toFixed(3)} >= 0.79`);
          }
        }

        const rPel = getRot3(inst, idx.pelvis);
        const rSp3 = getRot3(inst, idx.spine_03);
        const waistDeg = rotDeg3(mul3(rPel, bindRT.pelvis), mul3(rSp3, bindRT.spine_03));
        assert.ok(waistDeg <= 62.0, `${t.id}::${cname}@${ts.toFixed(2)}s waist twist ${waistDeg.toFixed(1)}° <= 62°`);

        for (const side of ['l', 'r']) {
          const rUa = getRot3(inst, idx[`upperarm_${side}`]);
          const rLa = getRot3(inst, idx[`lowerarm_${side}`]);
          const dRUa = mul3(rUa, bindRT[`upperarm_${side}`]);
          const pEl = getPos3(inst, idx[`lowerarm_${side}`]);
          const pWr = getPos3(inst, idx[`hand_${side}`]);
          const vLaN = [pWr[0] - pEl[0], pWr[1] - pEl[1], pWr[2] - pEl[2]];
          const elHB = [side === 'r' ? 0.25 : -0.25, 0.68, 0.68];
          const rLaSw = parentHingeSwingRef3(mulVec3(dRUa, bindVLa[side]), vLaN, mulVec3(dRUa, elHB), mul3(rUa, bindLbrLa[side]));
          const faDeg = rotDeg3(rLaSw, rLa);
          assert.ok(faDeg <= 75.0, `${t.id}::${cname}@${ts.toFixed(2)}s lowerarm_${side} twist ${faDeg.toFixed(1)}° <= 75°`);

          const rTh = getRot3(inst, idx[`thigh_${side}`]);
          const rCa = getRot3(inst, idx[`calf_${side}`]);
          const dRTh = mul3(rTh, bindRT[`thigh_${side}`]);
          const pCa = getPos3(inst, idx[`calf_${side}`]);
          const pFt = getPos3(inst, idx[`foot_${side}`]);
          const vCaN = [pFt[0] - pCa[0], pFt[1] - pCa[1], pFt[2] - pCa[2]];
          const rCaSw = parentHingeSwingRef3(mulVec3(dRTh, bindVCa[side]), vCaN, mulVec3(dRTh, [0.0, 0.25, -0.97]), mul3(rTh, bindLbrCa[side]));
          const knDeg = rotDeg3(rCaSw, rCa);
          assert.ok(knDeg <= 34.0, `${t.id}::${cname}@${ts.toFixed(2)}s calf_${side} knee twist ${knDeg.toFixed(1)}° <= 34°`);
        }
      }
    }
  }
});

test('4. Cold-boot static app shell closure from public/js/main.js stays under 2.000 MiB & neural safetensors is compact', () => {
  const pubDir = path.join(ROOT, 'public');
  const coldBootSet = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css/style.css']);
  const queue = ['js/main.js'];
  while (queue.length > 0) {
    const cur = queue.pop();
    if (coldBootSet.has(cur) || cur.startsWith('vendor/')) continue;
    const abs = path.join(pubDir, cur);
    if (!fs.existsSync(abs)) continue;
    coldBootSet.add(cur);
    const stripped = fs.readFileSync(abs, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const m of stripped.matchAll(/(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g)) {
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(cur), m[1]));
      if (!coldBootSet.has(dep) && !dep.startsWith('vendor/')) queue.push(dep);
    }
  }
  let totalBytes = 0;
  for (const rel of coldBootSet) {
    const abs = path.join(pubDir, rel);
    if (fs.existsSync(abs)) totalBytes += fs.statSync(abs).size;
  }
  assert.ok(
    totalBytes > 500_000 && totalBytes < 2 * 1024 * 1024,
    `Cold-boot app shell (${totalBytes} bytes) must stay < 2,097,152 bytes (2.000 MiB)`,
  );

  const stPath = path.join(ROOT, 'tools/forge_v2/tuned_bone_skin_weights.safetensors');
  assert.ok(fs.existsSync(stPath), 'tuned_bone_skin_weights.safetensors must exist');
  const stSize = fs.statSync(stPath).size;
  assert.ok(stSize > 1_000_000 && stSize < 12 * 1024 * 1024, `safetensors size (${stSize} B) must be between 1MB and 12MB`);
});
