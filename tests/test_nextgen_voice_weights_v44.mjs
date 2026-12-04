import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  COMBAT_VOCALS_CATALOG,
  getCombatVocalPreloadCueIds,
} from "../public/js/audio/combat_vocals.js";
import {
  NEXTGEN_VOICE_PIPELINE_V44,
  resolveCharacterVocalProfile,
} from "../public/js/audio/character_audio_profiles.js";
import { GAME_SFX_MANIFEST } from "../public/js/audio/webaudio_mixer.js";
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const VOICES_SRC_DIR = path.join(ROOT_DIR, "assets_src/voices");
const FORGE_AUDIO_DIR = path.join(ROOT_DIR, "tools/forge_audio");
const SFX_DIR = path.join(ROOT_DIR, "public/assets/audio/sfx");
const VO_DIR = path.join(ROOT_DIR, "public/assets/audio/vo");
const VOICE_LINES_JSON = path.join(ROOT_DIR, "public/assets/data/voice_lines.json");

test("1. Next-Gen v44 pipeline metadata, 9 curated actor voice directories, and 44 vox + 33 VO .m4a assets sync", () => {
  assert.equal(NEXTGEN_VOICE_PIPELINE_V44.version, "v44");
  assert.deepEqual(NEXTGEN_VOICE_PIPELINE_V44.supportedEngines, ["chatterbox", "qwen3_tts", "csm", "kokoro"]);
  assert.equal(NEXTGEN_VOICE_PIPELINE_V44.gruntEngine, "tangoflux-v44-lora");
  assert.equal(Object.keys(COMBAT_VOCALS_CATALOG).length, 44);
  assert.equal(Object.keys(GAME_SFX_MANIFEST).length, MEDIA_COUNTS.sfx);

  const requiredRoleDirs = [
    "hero",
    "mate",
    "keeper",
    "cantor",
    "briner",
    "tallywife",
    "windlass",
    "bellman",
    "foe",
  ];
  for (const dirName of requiredRoleDirs) {
    const absDir = path.join(VOICES_SRC_DIR, dirName);
    assert.ok(fs.existsSync(absDir), `Missing curated actor voice directory: assets_src/voices/${dirName}`);
    const wavs = fs.readdirSync(absDir).filter((f) => f.endsWith(".wav"));
    assert.ok(wavs.length >= 1, `Expected >= 1 curated reference .wav in assets_src/voices/${dirName}`);
    const st = fs.statSync(path.join(absDir, wavs[0]));
    assert.ok(st.size > 4096, `Reference .wav too small in assets_src/voices/${dirName}/${wavs[0]}`);
  }

  const voiceCatalog = JSON.parse(fs.readFileSync(VOICE_LINES_JSON, "utf8"));
  const voIds = Object.keys(voiceCatalog.voiceLines);
  assert.equal(voIds.length, MEDIA_COUNTS.voiceLines, "Expected exact 33 English campaign VO lines");
  for (const vid of voIds) {
    const voFile = path.join(VO_DIR, `${vid}.m4a`);
    assert.ok(fs.existsSync(voFile), `Missing campaign VO file: ${vid}.m4a`);
    assert.ok(fs.statSync(voFile).size > 8192, `Campaign VO file unexpectedly small: ${vid}.m4a`);
  }

  for (const cid of Object.keys(COMBAT_VOCALS_CATALOG)) {
    const voxFile = path.join(SFX_DIR, `${cid}.m4a`);
    assert.ok(fs.existsSync(voxFile), `Missing combat vocal file: ${cid}.m4a`);
    assert.ok(fs.statSync(voxFile).size >= 4000, `Combat vocal file unexpectedly small: ${cid}.m4a`);
  }

  const prof = resolveCharacterVocalProfile({ foeId: "foe_07" });
  assert.equal(prof.archetype, "KEEPER");
  assert.ok(getCombatVocalPreloadCueIds({ foeId: "foe_07" }).includes("vox_taunt_keeper_03"));
});

test("2. Genuine PyTorch neural weight checkpoints (.safetensors) and zero-oscillator optimizer source audit", () => {
  const requiredCheckpoints = [
    "kokoro_tuned_speaker_weights.safetensors",
    "kokoro_v44_lora_weights.safetensors",
    "nextgen_sota_conditioning_weights.safetensors",
    "tangoflux_v44_grunt_conditioning.safetensors",
  ];
  for (const ckpt of requiredCheckpoints) {
    const p = path.join(FORGE_AUDIO_DIR, ckpt);
    assert.ok(fs.existsSync(p), `Missing v44 neural weight checkpoint: tools/forge_audio/${ckpt}`);
    assert.ok(fs.statSync(p).size >= 1024, `Checkpoint unexpectedly tiny: tools/forge_audio/${ckpt}`);
  }

  const trainerSrc = fs.readFileSync(path.join(FORGE_AUDIO_DIR, "train_voice_and_grunt_weights.py"), "utf8");
  assert.ok(trainerSrc.includes("torch.optim.AdamW"), "Optimizer must use real PyTorch AdamW gradient updates");
  assert.ok(trainerSrc.includes(".backward()"), "Optimizer must execute genuine autograd backward() passes");
  assert.ok(trainerSrc.includes("forward_differentiable"), "Stage A must differentiate through Kokoro waveform decoder");
  assert.ok(trainerSrc.includes("tf.vae.decode"), "Stage C must differentiate through TangoFlux + Oobleck VAE");
  assert.ok(!trainerSrc.includes("np.sin("), "Trainer must contain zero np.sin synthetic oscillators");
  assert.ok(!trainerSrc.includes("np.tanh("), "Trainer must contain zero np.tanh distortion exciters");

  const voiceForgeSrc = fs.readFileSync(path.join(FORGE_AUDIO_DIR, "voice_forge.py"), "utf8");
  assert.ok(voiceForgeSrc.includes("Qwen3TTSBackend"), "voice_forge.py must include Qwen3TTSBackend adapter");
  assert.ok(voiceForgeSrc.includes("SesameCSMBackend"), "voice_forge.py must include SesameCSMBackend adapter");

  const dryOut = execFileSync("python3", [path.join(FORGE_AUDIO_DIR, "train_voice_and_grunt_weights.py"), "--dry-run"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  assert.match(dryOut, /C43 V44 DRY-RUN PASSED/);
});

test("3. Cycle 43 SOTA benchmark & weight-optimization A/B telemetry verifies strictly positive gains", () => {
  const reportPath = path.join(FORGE_AUDIO_DIR, "c43_nextgen_voice_benchmark_report.json");
  assert.ok(fs.existsSync(reportPath), "Missing tools/forge_audio/c43_nextgen_voice_benchmark_report.json");
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

  assert.equal(report.cycle, 43);
  assert.equal(report.version, "v44");
  assert.ok(Array.isArray(report.sota2026Survey) && report.sota2026Survey.length >= 10);

  const surveyedIds = report.sota2026Survey.map((m) => m.modelId).join(" ");
  for (const keyModel of ["Qwen3-TTS", "Qwen3-Omni", "chatterbox", "csm-1b", "Spark-TTS", "orpheus", "Kokoro-82M", "TangoFlux"]) {
    assert.ok(surveyedIds.includes(keyModel), `SOTA survey missing ${keyModel}`);
  }

  const opt = report.neuralWeightOptimization;
  assert.ok(opt.stageA_kokoroStyleProsodyAndLoRA.meanV44TunedScore > opt.stageA_kokoroStyleProsodyAndLoRA.meanUntunedScore);
  const roles = Object.values(opt.stageA_kokoroStyleProsodyAndLoRA.roles);
  const meanUntunedCos = roles.reduce((s, r) => s + r.untunedTimbreCosineSim, 0) / roles.length;
  const meanTunedCos = roles.reduce((s, r) => s + r.v44TimbreCosineSim, 0) / roles.length;
  assert.ok(meanTunedCos > 0.965 && meanTunedCos > meanUntunedCos + 0.03, `Expected tuned timbre cosine > 0.965, got ${meanTunedCos}`);
  assert.ok(opt.stageB_qwen3TtsAndChatterboxLatents.finalLoss < opt.stageB_qwen3TtsAndChatterboxLatents.initialLoss);
  assert.ok(opt.stageB_qwen3TtsAndChatterboxLatents.meanGradNorm > 0);
  assert.ok(opt.stageC_tangoFluxGruntProjectionAndLoRA.subspaceFinalLoss < opt.stageC_tangoFluxGruntProjectionAndLoRA.subspaceInitialLoss);
  assert.ok(opt.stageC_tangoFluxGruntProjectionAndLoRA.e2eMeanGradNorm > 0);

  const after = report.v44CorpusAfter;
  const delta = report.corpusComparisonDelta;
  assert.equal(after.voCount, 33);
  assert.equal(after.voxCount, 44);
  assert.ok(after.voPadSecMin >= -0.06 && after.voPadSecMax <= 0.75, `VO padSec out of bounds: [${after.voPadSecMin}, ${after.voPadSecMax}]`);
  assert.ok(after.nonTauntVoxCleanCount >= 31, `Expected >= 31/34 non-taunt combat vocals clean, got ${after.nonTauntVoxCleanCount}`);
  assert.ok(after.voxCleanCount > report.v43CorpusBefore.voxCleanCount);
  assert.ok(delta.meanVoxScoreAll44Delta > 0, `Expected positive vox corpus gain, got ${delta.meanVoxScoreAll44Delta}`);
  assert.ok(delta.minVoxScoreAll44Delta >= 20.0, `Expected fixed truncated taunt minVoxScore gain >= +20, got ${delta.minVoxScoreAll44Delta}`);
  assert.ok(delta.meanVoCompositeScoreDelta > 0, `Expected positive VO corpus gain, got ${delta.meanVoCompositeScoreDelta}`);
  assert.ok(report.promotedEarVerifiedUpgrades.totalPromotedCount >= 6);
});
