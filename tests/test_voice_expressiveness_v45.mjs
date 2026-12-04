import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  EXPRESSIVE_VOICE_PIPELINE_V45,
  NEXTGEN_VOICE_PIPELINE_V44,
} from "../public/js/audio/character_audio_profiles.js";
import { COMBAT_VOCALS_CATALOG } from "../public/js/audio/combat_vocals.js";
import { GAME_SFX_MANIFEST, WebAudioMixer } from "../public/js/audio/webaudio_mixer.js";
import {
  CUTSCENES,
  VOICE_LINES,
  VOICE_LINES_CATALOG,
  VOICE_PROFILES,
} from "../public/js/data/dialogue_skerrant.js";
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const FORGE_AUDIO_DIR = path.join(ROOT_DIR, "tools/forge_audio");
const VO_DIR = path.join(ROOT_DIR, "public/assets/audio/vo");
const SFX_DIR = path.join(ROOT_DIR, "public/assets/audio/sfx");
const VOICE_LINES_JSON = path.join(ROOT_DIR, "public/assets/data/voice_lines.json");
const C45_REPORT_PATH = path.join(FORGE_AUDIO_DIR, "c45_expressive_voice_report.json");

test("1. Expressive v45 neural weight checkpoints, pure-neural zero-oscillator hygiene & pitchVar <= 0.035", () => {
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.version, "v45");
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.emotionModes, 7);
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.roleCount, 9);
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.voCueCount, 33);
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.spokenTauntCount, 10);
  assert.equal(EXPRESSIVE_VOICE_PIPELINE_V45.maxPitchVar, 0.035);
  assert.equal(NEXTGEN_VOICE_PIPELINE_V44.version, "v44");

  for (const ckpt of [
    "kokoro_v45_expressive_weights.safetensors",
    "kokoro_tuned_speaker_weights.safetensors",
    "kokoro_v44_lora_weights.safetensors",
    "nextgen_sota_conditioning_weights.safetensors",
    "tangoflux_v44_grunt_conditioning.safetensors",
  ]) {
    const abs = path.join(FORGE_AUDIO_DIR, ckpt);
    assert.ok(fs.existsSync(abs), `Missing neural weight checkpoint: tools/forge_audio/${ckpt}`);
    assert.ok(fs.statSync(abs).size >= 1024, `Checkpoint unexpectedly small: tools/forge_audio/${ckpt}`);
  }

  for (const pyFile of [
    "forge_c45_expressive_voices.py",
    "voice_forge.py",
    "train_voice_and_grunt_weights.py",
  ]) {
    const src = fs.readFileSync(path.join(FORGE_AUDIO_DIR, pyFile), "utf8");
    assert.ok(!src.includes("np.sin("), `${pyFile} must contain zero np.sin synthetic oscillators`);
    assert.ok(!src.includes("np.tanh("), `${pyFile} must contain zero np.tanh wave-shaping exciters`);
    assert.ok(!src.includes("signal.sawtooth"), `${pyFile} must contain zero sawtooth oscillators`);
  }

  const mixerSrc = fs.readFileSync(path.join(ROOT_DIR, "public/js/audio/webaudio_mixer.js"), "utf8");
  assert.ok(!mixerSrc.includes("createConvolver("), "webaudio_mixer.js must never call createConvolver()");
  const mixer = new WebAudioMixer();
  assert.equal(mixer.zoneConvolver, null, "WebAudioMixer.zoneConvolver must remain null");

  assert.equal(Object.keys(GAME_SFX_MANIFEST).length, MEDIA_COUNTS.sfx);
  for (const [cueId, spec] of Object.entries(GAME_SFX_MANIFEST)) {
    assert.ok(
      spec.pitchVar >= 0 && spec.pitchVar <= 0.035,
      `GAME_SFX_MANIFEST.${cueId} pitchVar=${spec.pitchVar} exceeds formant-safe 0.035 ceiling`
    );
  }
  for (const [cueId, spec] of Object.entries(COMBAT_VOCALS_CATALOG)) {
    assert.ok(
      spec.pitchVar >= 0 && spec.pitchVar <= 0.035,
      `COMBAT_VOCALS_CATALOG.${cueId} pitchVar=${spec.pitchVar} exceeds formant-safe 0.035 ceiling`
    );
  }

  const dryOut = execFileSync(
    "python3",
    [path.join(FORGE_AUDIO_DIR, "forge_c45_expressive_voices.py"), "--dry-run"],
    { cwd: ROOT_DIR, encoding: "utf8" }
  );
  assert.match(dryOut, /C45 EXPRESSIVE VOICES DRY-RUN PASSED/);
});

test("2. Measurable v45 pitch contour, semitone span & dynamic energy lift with 0 clipped samples across 33 VO + 10 taunts", () => {
  assert.ok(fs.existsSync(C45_REPORT_PATH), "Missing tools/forge_audio/c45_expressive_voice_report.json");
  const report = JSON.parse(fs.readFileSync(C45_REPORT_PATH, "utf8"));

  assert.equal(report.cycle, 45);
  assert.equal(report.version, "v45");
  assert.equal(report.pureNeuralZeroOscillators, true);

  const s1 = report.neuralWeightOptimization.stage1_kokoroPlBertAndProsodyPredictor;
  const s2 = report.neuralWeightOptimization.stage2_perRoleDecoderMultiScaleStft;
  const s3 = report.neuralWeightOptimization.stage3_chatterboxT3LlmAndQwen3Conditioning;
  assert.ok(s1.finalLoss < s1.initialLoss && s1.meanGradNorm > 0, "Stage 1 PL-BERT + ProsodyPredictor must converge");
  assert.ok(s2.meanFinalLoss < s2.meanInitialLoss, "Stage 2 per-role Decoder STFT autograd must reduce loss");
  assert.ok(s3.finalLoss < s3.initialLoss && s3.emotionAdvFcNormGain > 1.05, "Stage 3 Chatterbox T3 emotion_adv_fc must amplify");

  const after = report.v45CorpusAfter.summary;
  const delta = report.expressivenessLiftDelta;

  assert.equal(after.voCount, 33);
  assert.equal(after.tauntCount, 10);
  assert.equal(after.totalClippedSamples, 0, "Expected 0 clipped samples across all 33 VO files");
  assert.ok(after.maxVoAbsSample <= 0.89, `Expected maxVoAbsSample <= 0.89, got ${after.maxVoAbsSample}`);

  // Verify measurable pitch std, semitone span & dynamic tone contour lift over flat baseline
  assert.ok(delta.meanVoF0StdSemitonesDelta > 0, `Expected positive VO F0 semitone std lift, got ${delta.meanVoF0StdSemitonesDelta}`);
  assert.ok(after.minVoF0StdSemitones >= 3.0 && after.minVoF0StdSemitones > delta.minVoF0StdSemitonesBefore + 0.8,
    `Expected monotone floor lifted from ${delta.minVoF0StdSemitonesBefore}st to >= 3.0st, got ${after.minVoF0StdSemitones}st`
  );
  assert.ok(delta.meanVoF0SpanSemitonesDelta > 0, `Expected positive VO semitone span lift, got ${delta.meanVoF0SpanSemitonesDelta}`);
  assert.ok(delta.meanVoDynamicEnergySpanDbDelta > 0, `Expected positive dynamic energy span lift, got ${delta.meanVoDynamicEnergySpanDbDelta}`);
  assert.ok(after.meanVoTimbreCosineSim >= 0.96, `Expected strong actor timbre cosine >= 0.96, got ${after.meanVoTimbreCosineSim}`);

  // Spoken taunts expressiveness lift & zero clipping
  assert.ok(delta.meanTauntF0StdSemitonesDelta > 0, `Expected positive taunt F0 semitone std lift, got ${delta.meanTauntF0StdSemitonesDelta}`);
  assert.ok(after.minTauntF0StdSemitones >= 3.0, `Expected min spoken taunt F0 std >= 3.0st, got ${after.minTauntF0StdSemitones}st`);
  for (const [tid, tRow] of Object.entries(report.v45CorpusAfter.spokenTaunts)) {
    assert.ok(tRow.maxAbsSample <= 0.89, `${tid} maxAbsSample=${tRow.maxAbsSample} exceeds 0.89`);
    assert.ok(fs.existsSync(path.join(SFX_DIR, `${tid}.m4a`)), `Missing ${tid}.m4a`);
  }

  // Character register separation & dramatic scene escalation
  const vo = report.v45CorpusAfter.voLines;
  assert.ok(
    vo.vo_10_keeper_choose_where.f0MedianHz > vo.vo_02_reeve_sea_collects.f0MedianHz &&
      vo.vo_17_keeper_hands_off_light.f0MedianHz > vo.vo_02_reeve_sea_collects.f0MedianHz,
    "the Keeper wrathful thunder (vo_10/vo_17) must project above cold prologue whisper (vo_02)"
  );
  assert.ok(
    vo.vo_28_renn_name_it.f0MedianHz > vo.vo_33_renn_then_ill_walk.f0MedianHz,
    "Renn shocked shout (vo_28) must project higher than quiet lethal resolve (vo_33)"
  );
  assert.ok(
    vo.vo_20_windlass_ebb_flood.f0MedianHz < vo.vo_03_renn_two_hundred_twelve.f0MedianHz - 14.0,
    "the Windlass giant bass register must sit distinctly deeper than Renn baritone"
  );

  for (const [vid, row] of Object.entries(vo)) {
    assert.ok(
      row.activeRmsDbfs >= -17.0 && row.activeRmsDbfs <= -13.0,
      `${vid} activeRmsDbfs=${row.activeRmsDbfs} outside [-17.0, -13.0] dBFS target window`
    );
    assert.equal(row.clippedSamplesOver090, 0, `${vid} has clipped samples`);
  }
});

test("3. VOICE_LINES <-> voice_lines.json 1:1 parity & >= 0.28s cutscene VO tail margin across all 33 lines", () => {
  const diskCatalog = JSON.parse(fs.readFileSync(VOICE_LINES_JSON, "utf8"));
  assert.deepEqual(diskCatalog, JSON.parse(JSON.stringify(VOICE_LINES_CATALOG)));
  assert.equal(Object.keys(VOICE_PROFILES).length, 9);
  assert.equal(Object.keys(VOICE_LINES).length, MEDIA_COUNTS.voiceLines);
  assert.equal(Object.keys(CUTSCENES).length, MEDIA_COUNTS.cutscenes);

  const report = JSON.parse(fs.readFileSync(C45_REPORT_PATH, "utf8"));
  for (const [vid, spec] of Object.entries(VOICE_LINES)) {
    const m4aPath = path.join(VO_DIR, `${vid}.m4a`);
    assert.ok(fs.existsSync(m4aPath), `Missing ${vid}.m4a`);
    assert.ok(fs.statSync(m4aPath).size > 8192, `${vid}.m4a unexpectedly small`);

    const row = report.v45CorpusAfter.voLines[vid];
    assert.ok(row, `Missing ${vid} telemetry in c45_expressive_voice_report.json`);
    assert.equal(spec.durationSec, row.declaredDurationSec);
    const tailMargin = +(spec.durationSec - row.pcmDurationSec).toFixed(4);
    assert.ok(
      tailMargin >= 0.28 && tailMargin <= 0.72,
      `${vid} cutscene tail margin ${tailMargin}s outside [0.28s, 0.72s] (declared=${spec.durationSec}s, pcm=${row.pcmDurationSec}s)`
    );
  }
});
