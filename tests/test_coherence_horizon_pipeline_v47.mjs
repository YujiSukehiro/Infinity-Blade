/**
 * Infinity Blade v47 — Empirical Veo 3.1 Coherence Horizon Profiler & Pre-Horizon Relative-Anchor Relay Suite
 * (`tests/test_coherence_horizon_pipeline_v47.mjs`)
 * Exclusive Owner: @poc-verifier
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PIPELINE_PY = path.join(ROOT_DIR, "tools", "forge_cinema", "coherence_horizon_pipeline.py");
const REPORT_JSON = path.join(ROOT_DIR, "build", "audits", "v47_veo_coherence_horizon_report.json");
const PYTHON_BIN = path.join(ROOT_DIR, ".venv", "bin", "python");

test("1. Coherence Horizon report: fixed thresholds, manual-label agreement & computed findings across Veo 3.1 clips", () => {
  assert.ok(fs.existsSync(PIPELINE_PY), "Missing tools/forge_cinema/coherence_horizon_pipeline.py");
  assert.ok(fs.existsSync(REPORT_JSON), "Missing build/audits/v47_veo_coherence_horizon_report.json");

  const report = JSON.parse(fs.readFileSync(REPORT_JSON, "utf8"));
  assert.equal(report.version, "v47-coherence-horizon-1.0");

  const summary = report.empiricalSummary;
  assert.ok(summary.clipsProfiled >= 11, `Expected >= 11 Veo 3.1 clips profiled, got ${summary.clipsProfiled}`);
  assert.equal(summary.enforcedMaxGoldWindowSec, 4.8);
  assert.equal(summary.enforcedMaxGoldWindowFrames24fps, 115);
  assert.equal(summary.preOnsetSafetyMarginSec, 0.35);

  // Thresholds must be recorded, and identity signals must not gate onset (they were tuned post hoc)
  assert.equal(summary.detectorThresholds.shotBoundaryBhattacharyya, 0.4);
  assert.equal(summary.detectorThresholds.identitySignals, "advisory only (not used for onset)");

  // Manual-label agreement must be reported honestly (no assertion on how good it is)
  const agree = summary.manualLabelAgreement;
  assert.ok(agree && agree.scoredClips >= 8, "Expected manual-label agreement over >= 8 scored clips");
  assert.equal(agree.truePositives + agree.falsePositives + agree.falseNegatives + agree.trueNegatives >= agree.scoredClips, true);
  assert.ok(typeof agree.caveat === "string" && agree.caveat.length > 20);

  // keyFinding must be computed from the actual metrics, not hardcoded prose
  assert.ok(summary.keyFinding.includes(`precision ${agree.precision.toFixed(2)}`), "keyFinding must embed computed precision");
  assert.ok(summary.keyFinding.includes(`recall ${agree.recall.toFixed(2)}`), "keyFinding must embed computed recall");

  const cmp = summary.v1VsV2Comparison;
  assert.ok(cmp, "Missing v1VsV2Comparison block");
  assert.equal(cmp.v2MasteredFramesPastOnset, report.masteredCutscenesGate.totalFramesPastHallucinationOnset);

  for (const row of report.rawClipProfiles) {
    assert.equal(row.dinoV3Active, true, `Expected cached DINOv3-ViT-L/16 active on ${row.file}`);
    assert.ok(row.totalFrames >= 90 && row.fps >= 23.5);
    assert.ok(row.recommendedGoldCutSec <= 4.8001, `Gold cut ${row.recommendedGoldCutSec}s exceeds 4.80s ceiling`);
    if (row.hallucinationOnsetSec !== null) {
      assert.ok(
        row.recommendedGoldCutSec <= row.hallucinationOnsetSec - 0.349,
        `Gold cut ${row.recommendedGoldCutSec}s must stay >= 0.35s before onset ${row.hallucinationOnsetSec}s on ${row.file}`
      );
    }
  }
});

test("2. Pre-Horizon Relative-Anchor Relay extracts sharp anchor_next.png, gold_segment.mp4 & Qwen/Flow relative camera conditioning", () => {
  const report = JSON.parse(fs.readFileSync(REPORT_JSON, "utf8"));
  assert.ok(Array.isArray(report.preHorizonRelayAnchors) && report.preHorizonRelayAnchors.length >= 2);

  for (const relay of report.preHorizonRelayAnchors) {
    assert.equal(relay.framesPastHallucinationOnset, 0);
    assert.ok(relay.cutSec <= 4.8001 && relay.segmentDurationSec >= 1.0);
    assert.ok(fs.existsSync(relay.anchorNextPng), `Missing terminal anchor PNG: ${relay.anchorNextPng}`);
    assert.ok(fs.statSync(relay.anchorNextPng).size > 50_000, "Terminal anchor PNG unexpectedly small");
    assert.ok(fs.existsSync(relay.goldSegmentMp4), `Missing trimmed gold MP4: ${relay.goldSegmentMp4}`);

    const cond = relay.nextShotConditioning;
    assert.ok(cond?.qwenMultipleAnglesLoRA?.prompt?.startsWith("<sks> "));
    assert.equal(cond?.qwenMultipleAnglesLoRA?.cachedLocally, true);
    assert.equal(cond?.flowFirstLastFrameRelay?.mode, "Veo 3.1 - Quality (First + Last Frame)");
  }

  // Also unit-test `snap_cut_to_phrase_valley` directly in Python so cuts never sever an active spoken syllable
  const pyCheck = execFileSync(
    PYTHON_BIN,
    [
      "-c",
      [
        "import json",
        "from tools.forge_cinema.coherence_horizon_pipeline import snap_cut_to_phrase_valley, build_relative_next_shot_conditioning",
        "from pathlib import Path",
        "cut = snap_cut_to_phrase_valley(4.60, [2.10, 3.88, 4.75], [[1.20, 2.05], [2.40, 3.82], [4.10, 4.90]])",
        "cond = build_relative_next_shot_conditioning(Path('anchor.png'), scene_id='SCENE_01_PROLOGUE_INTRO', shot_index=0, azimuth_delta_deg=45, elevation_delta_deg=-12, distance_scale=0.75, next_beat_action='Raise broadsword')",
        "print(json.dumps({'cut': cut, 'prompt': cond['qwenMultipleAnglesLoRA']['prompt']}))",
      ].join("\n"),
    ],
    { cwd: ROOT_DIR, encoding: "utf8" }
  );
  const res = JSON.parse(pyCheck.trim());
  assert.equal(res.cut, 3.88, "Must snap 4.60s ceiling out of active [4.10..4.90s] speech span to clean 3.88s valley");
  assert.match(res.prompt, /^<sks> front-right quarter view low-angle shot close-up, Raise broadsword$/);
});

test("3. Hard Zero-Hallucination Release Gate: 0 post-horizon frames across all mastered Prologue & Vow Veo 3.1 cutscenes", () => {
  const report = JSON.parse(fs.readFileSync(REPORT_JSON, "utf8"));
  const gate = report.masteredCutscenesGate;
  assert.equal(gate.passed, true, `Mastered cutscenes gate failed: ${(gate.errors || []).join("; ")}`);
  assert.equal(gate.totalFramesPastHallucinationOnset, 0);
  assert.equal(gate.masteredScenes.length, 3);

  for (const sc of gate.masteredScenes) {
    assert.equal(sc.passed, true, `${sc.sceneId} failed coherence horizon gate`);
    assert.equal(sc.framesPastHallucinationOnset, 0, `${sc.sceneId} has post-horizon frames`);
    assert.equal(sc.directMasterScanOnsetFrame, null, `${sc.sceneId} direct scan detected drift`);
  }
});
