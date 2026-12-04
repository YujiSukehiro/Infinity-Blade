import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GLTFInstance, parseGLB } from '../public/js/engine/gltf_loader.js';
import { Quat } from '../public/js/engine/math.js';
import { auditTwistWeights } from '../tools/character_contract/check_character_glb.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

function loadGLBInstance(relPublicPath, pos = [0, 0, 0], yawRad = 0) {
  const abs = path.join(WORKSPACE_ROOT, 'public', relPublicPath);
  assert.ok(fs.existsSync(abs), `Expected GLB on disk: ${abs}`);
  const buf = fs.readFileSync(abs);
  const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const inst = new GLTFInstance({ parsed, url: relPublicPath });
  inst.setTransform(pos, Quat.setAxisAngle(Quat.create(), [0, 1, 0], yawRad), 1.0);
  inst.update(0);
  return inst;
}

function findNodeByExactName(inst, targetName) {
  const nodes = inst.parsed?.nodes || inst.nodes || [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]?.name === targetName) return i;
  }
  return inst.resolveBoneNode(targetName, 0);
}

function sampleClipAt(inst, clipName, tSec) {
  const ok = inst.playAnimation(clipName, { loop: false, speed: 1.0, restart: true, crossFade: 0 });
  assert.equal(ok, true, `Clip ${clipName} missing on ${inst._assetRef?.url || 'GLB'}`);
  inst.animTime = tSec;
  inst._sampleAnimation(inst.activeAnim, tSec);
  inst.updateMatrices();
}

function getBoneWorldPos(inst, nodeIdx) {
  const m = inst.nodeWorldMatrices[nodeIdx];
  return [m[12], m[13], m[14]];
}

test('1. Tuned Neural Bone-Mapping & Skin-Weight Safetensors Checkpoint Integrity (< 25 MiB)', () => {
  const ckptPath = path.join(WORKSPACE_ROOT, 'tools/forge_v2/tuned_bone_skin_weights.safetensors');
  assert.ok(fs.existsSync(ckptPath), 'Expected tools/forge_v2/tuned_bone_skin_weights.safetensors on disk');
  const stat = fs.statSync(ckptPath);
  assert.ok(stat.size > 50_000, `Safetensors checkpoint unexpectedly small: ${stat.size} bytes`);
  assert.ok(stat.size < 25 * 1024 * 1024, `Safetensors checkpoint must stay lean (< 25 MiB), got ${(stat.size / (1024 * 1024)).toFixed(2)} MiB`);

  const raw = fs.readFileSync(ckptPath);
  const headerLen = Number(raw.readBigUInt64LE(0));
  assert.ok(headerLen > 200 && headerLen < stat.size, 'Valid safetensors JSON header length required');
  const header = JSON.parse(raw.subarray(8, 8 + headerLen).toString('utf8'));

  // Verify Stage-1 Pivot LoRA + Fusion MLP & Stage-2 Skin LoRA + SOMA-X PSD weights exist
  const requiredTensorKeys = [
    'pivot_tuner.lora_dca.q_A',
    'pivot_tuner.lora_dca.q_B',
    'pivot_tuner.joints_embed_delta',
    'pivot_tuner.fc1.weight',
    'pivot_tuner.fc2.weight',
    'skin_tuner.lora_bw_dca.q_A',
    'skin_tuner.lora_bwn_dca.q_A',
    'skin_tuner.bw_delta_w',
    'skin_tuner.bwn_delta_w',
    'skin_tuner.skin_fc1.weight',
    'skin_tuner.skin_fc2.weight',
    'skin_tuner.somax_twist_params',
    'somax_psd.vertex_psd_amplitude',
    'mia52.hop_matrix',
  ];
  for (const k of requiredTensorKeys) {
    assert.ok(header[k], `Missing trained neural tensor '${k}' in tuned_bone_skin_weights.safetensors`);
  }

  assert.ok(header.__metadata__?.training_summary_json, 'Expected embedded training_summary_json metadata');
  const meta = JSON.parse(header.__metadata__.training_summary_json);
  assert.equal(meta.characterGlbCount, 37);
  assert.equal(meta.foundationCheckpoints.strictLoadedTensors['joints_coarse.pth'], 318);
  assert.equal(meta.foundationCheckpoints.strictLoadedTensors['joints.pth'], 416);
  assert.equal(meta.foundationCheckpoints.strictLoadedTensors['bw.pth'], 317);
  assert.equal(meta.foundationCheckpoints.strictLoadedTensors['bw_normal.pth'], 327);
  assert.ok(
    meta.stage1PivotOptimization.afterMeanMedialPivotErrMm < meta.stage1PivotOptimization.beforeMeanMedialPivotErrMm,
    'Stage-1 AdamW bone-mapping optimization must measurably reduce medial pivot error'
  );
  assert.ok(
    meta.stage2SkinAndCorrectiveOptimization.afterSubgraphMeanPlateDev < meta.stage2SkinAndCorrectiveOptimization.beforeSubgraphMeanPlateDev,
    'Stage-2 AdamW skin-weight optimization must measurably reduce metallic plate ARAP stretch'
  );
});

test('2. Cycle 43 Quantitative Before (v43) vs After (v44) Report & SOTA 2025-2026 Rigging Registry', () => {
  const reportPath = path.join(WORKSPACE_ROOT, 'build/audits/c43_neural_bone_weight_tuning_report.json');
  assert.ok(fs.existsSync(reportPath), 'Expected build/audits/c43_neural_bone_weight_tuning_report.json');
  const rep = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

  assert.equal(rep.version, 'v44');
  assert.equal(rep.allGatesPassed, true, 'Expected allGatesPassed === true in c43_neural_bone_weight_tuning_report.json');

  // SOTA 2025-2026 Rigging Model Survey & Plug-and-Play Registry
  const sota = rep.sota2025_2026RiggingSurvey;
  assert.ok(sota.make_it_animatable_cvpr2025?.cached, 'Make-It-Animatable (CVPR 2025 Highlight) must be active & cached');
  assert.ok(sota.nvidia_soma_x_2026?.cached, 'NVIDIA SOMA-X (2025-2026) must be active & cached');
  assert.ok(sota.meta_mhr_2025?.cached, 'Meta Momentum Human Rig (MHR 2025) must be cached');
  assert.ok(sota.vast_ai_unirig_siggraph2025, 'VAST-AI/UniRig (SIGGRAPH 2025) survey entry required');
  assert.ok(sota.seed3d_puppeteer_neurips2025, 'Seed3D/Puppeteer (NeurIPS 2025 Spotlight) survey entry required');
  assert.ok(sota.riganything_siggraph_tog2025, 'Isabellaliu/RigAnything (SIGGRAPH TOG 2025) survey entry required');

  // Measurable Before (v43) vs After (v44) Bone-Pivot & Skin-Deformation Gains across all 37 GLBs
  const bPivot = rep.abComparisonAll37Glbs.beforeV43.medialPivotEccentricityMm.mean;
  const aPivot = rep.abComparisonAll37Glbs.afterV44.medialPivotEccentricityMm.mean;
  assert.ok(
    aPivot < bPivot * 0.82,
    `v44 mean medial-axis pivot error (${aPivot}mm) must improve by >18% over v43 (${bPivot}mm)`
  );

  const bPlate = rep.abComparisonAll37Glbs.beforeV43.armorPlateAndGussetDeformation.meanMetallicPlateStretchDeviation;
  const aPlate = rep.abComparisonAll37Glbs.afterV44.armorPlateAndGussetDeformation.meanMetallicPlateStretchDeviation;
  assert.ok(
    aPlate < bPlate * 0.90,
    `v44 metallic armor plate ARAP stretch deviation (${aPlate}) must improve by >10% over v43 (${bPlate})`
  );

  const bWorst = rep.abComparisonAll37Glbs.beforeV43.armorPlateAndGussetDeformation.globalMaxSingleEdgeStretch;
  const aWorst = rep.abComparisonAll37Glbs.afterV44.armorPlateAndGussetDeformation.globalMaxSingleEdgeStretch;
  assert.ok(
    aWorst < bWorst * 0.80,
    `v44 worst single-edge stretch (${aWorst}x) must drop by >20% vs v43 (${bWorst}x)`
  );

  const bMacro = rep.abComparisonAll37Glbs.beforeV43.iter08ExtremePosesSummary.maxMacroEdgeStretchRatio;
  const aMacro = rep.abComparisonAll37Glbs.afterV44.iter08ExtremePosesSummary.maxMacroEdgeStretchRatio;
  assert.ok(
    aMacro < bMacro && aMacro <= 1.75,
    `v44 extreme-pose maxMacroStretch (${aMacro}x) must beat v43 (${bMacro}x) and stay <= 1.75x`
  );
});

test('3. All 37 Character/Armor GLBs: Zero Cross-Limb Leakage, Twist Weight per skinFixups, Spine Collinearity & Sockets', () => {
  const itemsCatalog = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, 'public/assets/data/items_catalog.json'), 'utf8'));
  const enemiesCatalog = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, 'public/assets/data/enemies_catalog.json'), 'utf8'));

  const allPaths = [
    ...itemsCatalog.armors.map((a) => a.modelPath),
    ...enemiesCatalog.foes.map((t) => t.modelPath),
  ];
  assert.equal(allPaths.length, 37, 'Expected 9 Renn armors + 28 Foes = 37 rigged GLBs');

  for (const rel of allPaths) {
    const inst = loadGLBInstance(rel);
    const diag = inst.getBoneSkinningDiagnostics();
    assert.ok(diag.boneCount >= 52 && diag.boneCount <= 128, `${rel}: expected 52..128 bones, got ${diag.boneCount}`);
    assert.equal(diag.finiteJointMatrices, true, `${rel}: non-finite joint skinning matrices`);
    // Layout A (no asset.extras.skinFixups): twist bones carry zero weight. Layout B (declared): the arm twist
    // bones carry weight consistent with the declaration (docs/CHARACTER_PIPELINE_CONTRACT.md section 4).
    const tw = auditTwistWeights(inst.parsed);
    assert.equal(diag.twistDriven, tw.declared, `${rel}: loader twistDriven must follow the skinFixups declaration`);
    if (!tw.declared) assert.ok(diag.maxTwistSkinWeight <= 1e-5, `${rel}: non-zero twist skin weight ${diag.maxTwistSkinWeight} without skinFixups`);
    else assert.ok(diag.maxTwistSkinWeight > 1e-5, `${rel}: skinFixups declared but no twist skin weight`);
    assert.deepEqual(tw.errors, [], `${rel}: twist weights inconsistent with the declaration`);
    assert.equal(diag.twistRestIntegrity, true, `${rel}: twist rest quaternion integrity failed`);
    assert.equal(diag.socketBindValid, true, `${rel}: calibrated socket bind matrix invalid`);

    // Verify 0.0 leg-bone (`thigh/calf/foot/ball`) weight leakage on upper-ribcage/armpit vertices (`y_rel > 0.66`)!
    const skin = inst.parsed.skins[0];
    const legSlots = new Set();
    skin.joints.forEach((nodeIdx, slotIdx) => {
      const nm = inst.parsed.nodes[nodeIdx]?.name || '';
      if (/^(thigh|calf|foot|ball)_/i.test(nm)) legSlots.add(slotIdx);
    });
    const prim0 = inst.parsed.meshes[0].primitives[0];
    const posArr = prim0.positions;
    const jArr = prim0.joints;
    const wArr = prim0.weights;
    let yMin = Infinity;
    let yMax = -Infinity;
    for (let i = 1; i < posArr.length; i += 3) {
      if (posArr[i] < yMin) yMin = posArr[i];
      if (posArr[i] > yMax) yMax = posArr[i];
    }
    const hTot = Math.max(0.25, yMax - yMin);
    const sp2Y = getBoneWorldPos(inst, findNodeByExactName(inst, 'spine_02'))[1];
    const ribCutY = sp2Y + 0.02 * hTot;
    let maxUpperRibLegLeak = 0;
    const nVerts = posArr.length / 3;
    for (let v = 0; v < nVerts; v++) {
      if (posArr[v * 3 + 1] > ribCutY) {
        for (let k = 0; k < 4; k++) {
          if (legSlots.has(jArr[v * 4 + k]) && wArr[v * 4 + k] > maxUpperRibLegLeak) {
            maxUpperRibLegLeak = wArr[v * 4 + k];
          }
        }
      }
    }
    assert.ok(
      maxUpperRibLegLeak <= 1e-4,
      `${rel}: upper-torso/armpit vertex still has leg-bone skin weight leak (${maxUpperRibLegLeak.toFixed(4)})`
    );

    // Verify vertical spine monotonicity in bind pose
    const spineChain = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'];
    let prevY = -Infinity;
    for (const bName of spineChain) {
      const bi = findNodeByExactName(inst, bName);
      const y = getBoneWorldPos(inst, bi)[1];
      assert.ok(y > prevY, `${rel}: spine bind Y monotonicity broken at ${bName} (${y.toFixed(3)} <= ${prevY.toFixed(3)})`);
      prevY = y;
    }

    // Verify SOMA-X natural dropped clavicles (`minUpperArmDownDot >= 0.79`) in Idle_Combat
    sampleClipAt(inst, 'Idle_Combat', 0.0);
    for (const side of ['l', 'r']) {
      const pUa = getBoneWorldPos(inst, findNodeByExactName(inst, `upperarm_${side}`));
      const pLa = getBoneWorldPos(inst, findNodeByExactName(inst, `lowerarm_${side}`));
      const vx = pLa[0] - pUa[0];
      const vy = pLa[1] - pUa[1];
      const vz = pLa[2] - pUa[2];
      const downDot = -vy / Math.hypot(vx, vy, vz);
      assert.ok(downDot >= 0.79, `${rel}: Idle_Combat upperarm_${side} downDot=${downDot.toFixed(4)} < 0.79`);
    }
  }
});

test('3b. Twist-weight rule follows asset.extras.skinFixups: zero when undeclared, weighted arm twist bones when declared', () => {
  const FIX = { version: 1, upperarm_twist: 'counter', upperarm_twist_frac: 0.5, lowerarm_twist: 'with_wrist', lowerarm_twist_frac: 0.75, blend: 'linear' };
  const load = () => { const b = fs.readFileSync(path.join(WORKSPACE_ROOT, 'public/assets/models/characters/foe_01.glb')); return parseGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
  const slotOf = (p, name) => p.skins[0].joints.findIndex((j) => p.nodes[j].name === name);
  const weight = (p, name, w, at = 0) => { const pr = p.meshes[0].primitives[0]; pr.joints[at * 4] = slotOf(p, name); pr.weights[at * 4] = w; };

  // shipped layout A: no declaration, no weight
  const a = load();
  assert.equal(a.skinFixups, null);
  assert.deepEqual(auditTwistWeights(a).errors, []);
  // weighted without a declaration: refused
  weight(a, 'upperarm_twist_01_l', 0.6);
  assert.ok(auditTwistWeights(a).errors.some((e) => e.includes('skinFixups is not declared')));
  // the same skin declared: accepted, and the loader treats it as driven rather than as a twist fault
  a.skinFixups = { ...FIX };
  assert.deepEqual(auditTwistWeights(a).errors, []);
  const inst = new GLTFInstance({ parsed: a, url: 'synthetic' }); inst.update(0);
  const d = inst.getBoneSkinningDiagnostics();
  assert.equal(d.twistDriven, true);
  assert.equal(d.twistRestIntegrity, true);
  // declared but nothing weighted: the declaration does not describe the skin
  const b = load(); b.skinFixups = { ...FIX };
  assert.ok(auditTwistWeights(b).errors.some((e) => e.includes('no arm twist bone carries skin weight')));
  // declared, but a thigh twist bone (never driven) is weighted
  const c = load(); c.skinFixups = { ...FIX };
  weight(c, 'lowerarm_twist_01_r', 0.7, 0); weight(c, 'thigh_twist_01_l', 0.3, 1);
  assert.ok(auditTwistWeights(c).errors.some((e) => e.includes('thigh_twist_01_l')));
  // unimplemented convention
  c.skinFixups = { ...FIX, lowerarm_twist: 'free' };
  assert.ok(auditTwistWeights(c).errors.some((e) => e.includes('lowerarm_twist')));
});

test('4. Scabbard Draw/Stow Socket Handoff Precision (<= 1.20cm) Preserved Under v44 Neural Bone Pivots', () => {
  const STOWED_LOCAL = [-0.14, 0.28, -0.232];
  for (const armId of ['arm_01', 'arm_02', 'arm_04', 'arm_06', 'arm_08', 'arm_09']) {
    const hero = loadGLBInstance(`assets/models/equipment/hero_${armId}.glb`);
    const wpnIdx = findNodeByExactName(hero, 'WeaponMountR');
    const chIdx = findNodeByExactName(hero, 'ChestMount');

    const evalScabbardGapCm = (clip, tStart, tEnd) => {
      let minDistM = Infinity;
      const steps = 90;
      for (let i = 0; i <= steps; i++) {
        const t = tStart + ((tEnd - tStart) * i) / steps;
        sampleClipAt(hero, clip, t);
        const mw = hero.nodeWorldMatrices[wpnIdx];
        const mc = hero.nodeWorldMatrices[chIdx];
        const sx = mc[0] * STOWED_LOCAL[0] + mc[4] * STOWED_LOCAL[1] + mc[8] * STOWED_LOCAL[2] + mc[12];
        const sy = mc[1] * STOWED_LOCAL[0] + mc[5] * STOWED_LOCAL[1] + mc[9] * STOWED_LOCAL[2] + mc[13];
        const sz = mc[2] * STOWED_LOCAL[0] + mc[6] * STOWED_LOCAL[1] + mc[10] * STOWED_LOCAL[2] + mc[14];
        const d = Math.hypot(mw[12] - sx, mw[13] - sy, mw[14] - sz);
        if (d < minDistM) minDistM = d;
      }
      return minDistM * 100.0;
    };

    const drawCm = evalScabbardGapCm('Draw_Unsheathe', 0.08, 0.45);
    const stowCm = evalScabbardGapCm('Sheathe_Stow', 0.45, 0.85);
    assert.ok(drawCm <= 1.20, `hero_${armId} Draw_Unsheathe scabbard transfer (${drawCm.toFixed(3)}cm) > 1.20cm`);
    assert.ok(stowCm <= 1.20, `hero_${armId} Sheathe_Stow scabbard transfer (${stowCm.toFixed(3)}cm) > 1.20cm`);
  }
});

test('5. Physics 3,118-Clip Suite & Scapulohumeral Overhead Clavicle Elevation Verification', () => {
  const reportPath = path.join(WORKSPACE_ROOT, 'build/audits/c43_neural_bone_weight_tuning_report.json');
  const rep = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(rep.physics150ClipSuiteGate.failures, 0, 'Expected 0 physics/anatomical failures across all 3,118 clips');
  assert.ok(rep.physics150ClipSuiteGate.maxWaistTwistDeg <= 62.0, `maxWaistTwistDeg (${rep.physics150ClipSuiteGate.maxWaistTwistDeg}) <= 62.0°`);
  assert.ok(rep.physics150ClipSuiteGate.maxSpineStepDeg <= 32.0, `maxSpineStepDeg (${rep.physics150ClipSuiteGate.maxSpineStepDeg}) <= 32.0°`);
  assert.ok(rep.physics150ClipSuiteGate.maxHumerusTwistDeg <= 82.0, `maxHumerusTwistDeg (${rep.physics150ClipSuiteGate.maxHumerusTwistDeg}) <= 82.0°`);
  assert.ok(rep.physics150ClipSuiteGate.maxWristBendDeg <= 68.0, `maxWristBendDeg (${rep.physics150ClipSuiteGate.maxWristBendDeg}) <= 68.0°`);

  // Verify the Keeper (`foe_07`) & Renn (`hero_arm_06`) actively elevate `clavicle_r` shoulder socket on overhead apex!
  for (const [rel, clip, tApex] of [
    ['assets/models/characters/foe_07.glb', 'Keeper_Helio_Tempest', 0.85],
    ['assets/models/equipment/hero_arm_06.glb', 'Combo_Finish_Ultra', 0.62],
  ]) {
    const inst = loadGLBInstance(rel);
    const sp3Idx = findNodeByExactName(inst, 'spine_03');
    const uaRIdx = findNodeByExactName(inst, 'upperarm_r');
    sampleClipAt(inst, 'Idle_Combat', 0.0);
    const idleShoulderRelY = getBoneWorldPos(inst, uaRIdx)[1] - getBoneWorldPos(inst, sp3Idx)[1];
    sampleClipAt(inst, clip, tApex);
    const apexShoulderRelY = getBoneWorldPos(inst, uaRIdx)[1] - getBoneWorldPos(inst, sp3Idx)[1];
    assert.ok(
      apexShoulderRelY > idleShoulderRelY + 0.015,
      `${rel}::${clip}@${tApex}s scapulohumeral shoulder elevation (${apexShoulderRelY.toFixed(4)}m) must rise above Idle_Combat (${idleShoulderRelY.toFixed(4)}m)`
    );
  }
});
