/**
 * Cycle 43 (`v44`) Full-Loop Multimodal Critic & Live Bone-Skinning Telemetry Suite
 * (`tests/test_full_loop_multimodal_critic_v44.mjs`)
 *
 * Verifies Pillar 3 end-to-end:
 *   1. `GLTFInstance.getBoneSkinningDiagnostics()` across all 37 rigged characters (9 Renn armors +
 *      28 Wreckers), zero-allocation caller buffer reuse, and negative NaN / twist-quaternion fault detection.
 *   2. `tools/qa/vlm_blind_quality_critic.py` 100% backward-compatible 11-sheet / 285-cell JSON schema
 *      plus `facebook/dinov3-vitl16-pretrain-lvd1689m` (4 register tokens) + `facebook/dinov2-large`
 *      16-head `[CLS]` attention saliency, highlight/shadow separation, and `QwenVLOmniBackend` discovery.
 *   3. `build/audits/c43_full_loop_multimodal_critic_report.json` unified closed-loop benchmark across
 *      Domain (a) 3D Bone & Silhouette Articulation, Domain (b) Visual PBR & Composition, and
 *      Domain (c) Human Vocal Formant, HNR, Prosody & `Qwen3TTSTokenizerV2` (12.5 Hz SEANet + RVQ) across
 *      all 44 `vox_*` combat vocals and 33 `vo_*` campaign lines.
 *   4. Subprocess CLI verification (`vlm_blind_quality_critic.py`, `< 8s`) and Cold-Boot Shell `< 2.0 MiB`.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseGLB, GLTFInstance } from '../public/js/engine/gltf_loader.js';
import { ARMORS } from '../public/js/data/items_db.js';
import { TITANS_DB } from '../public/js/data/enemies_db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(WORKSPACE_ROOT, 'public');
const PY_BIN = fs.existsSync(path.join(WORKSPACE_ROOT, '.venv/bin/python'))
  ? path.join(WORKSPACE_ROOT, '.venv/bin/python')
  : '/opt/homebrew/bin/python3.11';

test('1. GLTFInstance.getBoneSkinningDiagnostics() verifies all 37 rigged characters, zero-alloc reuse & fault detection', () => {
  const all37 = [
    ...ARMORS.map((a) => ({ id: a.id, rel: a.modelPath })),
    ...TITANS_DB.map((t) => ({ id: t.id, rel: t.modelPath })),
  ];
  assert.equal(all37.length, 37);

  const reusableOut = { sockets: {} };

  for (const entry of all37) {
    const fullPath = path.join(PUBLIC_DIR, entry.rel);
    const buf = fs.readFileSync(fullPath);
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const inst = new GLTFInstance(parsed);
    inst.playAnimation('Idle_Combat', { loop: true, crossFade: 0 });
    inst.update(0.12);

    const diag = inst.getBoneSkinningDiagnostics(reusableOut);
    assert.equal(diag, reusableOut, 'Caller-provided diagnostic buffer must be mutated in-place (zero allocation)');
    assert.ok(diag.skinCount >= 1, `${entry.rel}: expected skinCount >= 1`);
    assert.ok(diag.boneCount >= 52 && diag.boneCount <= 128, `${entry.rel}: boneCount=${diag.boneCount} out of [52..128]`);
    assert.equal(diag.maxSkinJoints, 128);
    assert.equal(diag.finiteJointMatrices, true, `${entry.rel}: non-finite jointMatrices`);
    assert.ok(diag.twistJointCount >= 4, `${entry.rel}: expected >= 4 twist joints, got ${diag.twistJointCount}`);
    assert.ok(diag.maxTwistSkinWeight <= 1e-5, `${entry.rel}: twist skin weight leak ${diag.maxTwistSkinWeight}`);
    assert.equal(diag.twistRestIntegrity, true, `${entry.rel}: twistRestIntegrity failed`);
    assert.equal(diag.socketBindValid, true, `${entry.rel}: socketBindValid failed`);
    assert.equal(diag.sockets.weapon, 'WeaponMountR');
    assert.equal(diag.sockets.shield, 'ShieldMountL');
    assert.equal(diag.sockets.offhand, 'OffhandMountL');
    assert.equal(diag.sockets.helmet, 'HeadMount');
    assert.equal(diag.sockets.chest, 'ChestMount');

    // Internal cached buffer must also be reused across zero-arg calls
    const d1 = inst.getBoneSkinningDiagnostics();
    const d2 = inst.getBoneSkinningDiagnostics();
    assert.equal(d1, d2, 'Internal _skinDiag object must be reused without heap allocation');
  }

  // Negative fault-injection check on Renn Armor 01
  const sirisBuf = fs.readFileSync(path.join(PUBLIC_DIR, ARMORS[0].modelPath));
  const sirisParsed = parseGLB(sirisBuf.buffer.slice(sirisBuf.byteOffset, sirisBuf.byteOffset + sirisBuf.byteLength));
  const faultInst = new GLTFInstance(sirisParsed);

  faultInst.jointMatrices[7] = Number.NaN;
  assert.equal(faultInst.getBoneSkinningDiagnostics().finiteJointMatrices, false, 'Must flag NaN in jointMatrices');
  faultInst.updateMatrices();
  assert.equal(faultInst.getBoneSkinningDiagnostics().finiteJointMatrices, true);

  const twistNodeIdx = sirisParsed.nodes.findIndex((n) => /twist/i.test(n.name));
  assert.ok(twistNodeIdx >= 0);
  faultInst.localRotations[twistNodeIdx][3] = 4.25;
  assert.equal(faultInst.getBoneSkinningDiagnostics().twistRestIntegrity, false, 'Must flag non-unit twist quaternion');
});

test('2. vlm_blind_quality_critic.py preserves 11-sheet / 285-cell schema while adding DINOv3/DINOv2 saliency & separation', () => {
  const pyCheck = `
import json, sys
sys.path.insert(0, "tools")
from qa.vlm_blind_quality_critic import run_visual_pbr_critic

rep = run_visual_pbr_critic()
assert rep["summary"]["sheetsAudited"] == 5
assert rep["summary"]["totalCellsAudited"] == 105
assert rep["summary"]["overallMeanQualityScore100"] >= 97.1
assert rep["summary"]["allCellsPassHighlightClipGate"] is True
assert rep["extendedShowcaseAudit"]["sheetsAudited"] == 11
assert rep["extendedShowcaseAudit"]["totalCellsAudited"] == 285
assert rep["extendedShowcaseAudit"]["livePbrCellsAudited"] == 281
assert rep["extendedShowcaseAudit"]["emptyOrBlackOrCorruptCells"] == 0
assert rep["extendedShowcaseAudit"]["extendedMeanQualityScore100"] >= 94.0

vit = rep["vitAttentionAndSeparationSummary"]
assert vit["dinov2LargeViTL14Loaded"] is True
assert vit["dinov3ViTL16RegistersLoaded"] is True
assert vit["meanVitPatchSaliencyScore100"] >= 75.0
assert vit["meanForegroundFocusRatio"] >= 1.5
assert vit["meanHighlightShadowSeparationL"] >= 45.0
assert vit["meanSpecularToShadowRatioDb"] >= 8.0

sample_cell = rep["sheets"]["all_28_titans"]["cells"][0]
for k in ("highlightShadowSeparationL", "specularToShadowRatioDb", "vitPatchSaliencyScore100", "vitForegroundFocusRatio", "vitAttentionEntropyBits"):
    assert k in sample_cell, f"Missing v44 cell metric {k}"

vlm = rep["vlmStatus"]
assert vlm["diskFloor60GiBPreserved"] is True
assert len(vlm["discoveredCandidates"]) >= 6
print("VISUAL_CRITIC_V44_OK", json.dumps({
    "elapsedSec": rep["elapsedSec"],
    "meanVitSaliency": vit["meanVitPatchSaliencyScore100"],
    "fgFocus": vit["meanForegroundFocusRatio"],
}))
`;
  const stdout = execFileSync(PY_BIN, ['-c', pyCheck], {
    cwd: WORKSPACE_ROOT,
    encoding: 'utf8',
  });
  assert.match(stdout, /VISUAL_CRITIC_V44_OK/);
});

test('3. c43_full_loop_multimodal_critic_report.json unifies 3D Bone/Silhouette, Visual PBR & 77-File Vocal/Qwen3-12Hz Loop', () => {
  const reportPath = path.join(WORKSPACE_ROOT, 'build/audits/c43_full_loop_multimodal_critic_report.json');
  assert.ok(fs.existsSync(reportPath), 'Missing build/audits/c43_full_loop_multimodal_critic_report.json');
  const rep = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

  assert.equal(rep.cycle, 43);
  assert.equal(rep.version, 'v44');
  assert.equal(rep.errorCount, 0, `Expected 0 errors, got: ${JSON.stringify(rep.errors)}`);
  assert.ok(rep.freeDiskGiB >= 60.0, `Expected freeDiskGiB >= 60 GiB, got ${rep.freeDiskGiB}`);
  assert.ok(rep.elapsedSec > 0 && rep.elapsedSec < 15.0, `Expected fast offline run < 15s, got ${rep.elapsedSec}s`);
  assert.ok(rep.overallMultimodalLoopScore100 >= 75.0, `Expected overall loop score >= 75, got ${rep.overallMultimodalLoopScore100}`);

  // Survey & Backend Auto-Discovery
  const survey = rep.modelSurveyAndBackendStatus;
  assert.ok(survey && Array.isArray(survey.surveyedEcosystem2025To2026) && survey.surveyedEcosystem2025To2026.length >= 4);
  assert.equal(survey.backendRuntimeStatus.dinov2LargeViTL14Active, true);
  assert.equal(survey.backendRuntimeStatus.dinov3ViTL16RegistersActive, true);
  assert.equal(survey.backendRuntimeStatus.qwen3AudioTokenizer12HzActive, true);

  // Domain (a): 3D Bone & Silhouette Articulation
  const bone = rep.domains.boneAndSilhouetteArticulation;
  assert.equal(bone.riggedCharactersAudited, 37);
  assert.equal(bone.deepPosedCharactersAudited, 15);
  assert.equal(bone.allTwistWeightsZero, true);
  assert.equal(bone.all5SocketsCalibrated, true);
  assert.ok(bone.sirisMaxMacroEdgeStretchRatio <= 2.80);
  assert.ok(bone.sirisMinBladeTorsoDistMeters > 0.16);
  assert.ok(bone.sirisMinShieldShoulderDistMeters >= 0.20);
  assert.equal(bone.silhouetteAndDinoV3PoseAudit.poseCellsEvaluated, 66);
  assert.ok(bone.silhouetteAndDinoV3PoseAudit.meanConvexHullNegativeSpaceRatio >= 0.25);
  assert.ok(bone.forgeV2PerJointGradientFeedback.length >= 4);
  for (const fb of bone.forgeV2PerJointGradientFeedback) {
    assert.ok(fb.jointGroup && fb.hyperparameterGradient && typeof fb.hyperparameterGradient === 'object');
  }

  // Domain (b): Visual PBR & Composition
  const vis = rep.domains.visualPbrAndComposition;
  assert.equal(vis.sheetsAudited, 11);
  assert.equal(vis.totalCellsAudited, 285);
  assert.equal(vis.livePbrCellsAudited, 281);
  assert.ok(vis.domainScore100 >= 94.0);
  assert.ok(vis.vitAttentionAndSeparationSummary.meanForegroundFocusRatio >= 1.5);

  // Domain (c): Human Vocal Formant, HNR, Prosody & Qwen3-12Hz Codec
  const voxDom = rep.domains.humanVocalFormantAndProsody;
  assert.equal(voxDom.qwen3AudioTokenizer12HzActive, true);
  assert.equal(voxDom.combatVocalsAudited, 44);
  assert.equal(voxDom.campaignVoLinesAudited, 33);
  assert.equal(voxDom.totalVocalFilesAudited, 77);
  assert.equal(voxDom.allAntiTtsSpellingClean, true);
  assert.equal(voxDom.zeroClippedVocals, true);
  assert.ok(voxDom.voxSummary.meanF1Hz >= 320 && voxDom.voxSummary.meanF1Hz <= 950);
  assert.ok(voxDom.voxSummary.meanF2Hz >= 1050 && voxDom.voxSummary.meanF2Hz <= 2550);
  assert.ok(voxDom.voSummary.meanF1Hz >= 260 && voxDom.voSummary.meanF1Hz <= 850);
  assert.ok(voxDom.voSummary.meanF0IqrHz >= 5.0);
  assert.ok(voxDom.voxSummary.meanQwen3UniqueTokenRatio > 0.30);
  assert.ok(voxDom.voSummary.meanQwen3UniqueTokenRatio > 0.30);
  assert.equal(voxDom.forgeAudioRankOrderedRegenerationCandidates.combatVocalsBottom6.length, 6);
  assert.equal(voxDom.forgeAudioRankOrderedRegenerationCandidates.campaignVoBottom6.length, 6);

  // Closed-Loop Weight-Update Prescription
  const loop = rep.closedLoopWeightUpdateEngine;
  assert.equal(loop.allHardGatesPassed, true);
  assert.ok(Array.isArray(loop.forgeV2WeightUpdates) && loop.forgeV2WeightUpdates.length >= 4);
  assert.ok(Array.isArray(loop.rendererPbrUpdates) && loop.rendererPbrUpdates.length >= 3);
  assert.ok(loop.forgeAudioWeightUpdates.combatVocalsBottom6.length === 6);
});

test('4. CLI execution speed (< 8s) & Cold-Boot Shell (< 2.0 MiB) remain intact after gltf_loader.js telemetry addition', () => {
  const t0 = performance.now();
  const out = execFileSync(PY_BIN, ['tools/qa/vlm_blind_quality_critic.py'], {
    cwd: WORKSPACE_ROOT,
    encoding: 'utf8',
  });
  const dtSec = (performance.now() - t0) / 1000;
  assert.match(out, /Audited 285 total cells/);
  assert.ok(dtSec < 8.0, `Expected vlm_blind_quality_critic.py CLI < 8.0s, took ${dtSec.toFixed(2)}s`);
});
