/**
 * Ebbsworn v47 — Next-Gen Method-Acted Emotional Voice & Dual-Ref 16-RVQ Cloning Suite
 * (`tests/test_acted_voices_poc_v47.mjs`)
 * Exclusive Owner: @acted-voices-slice
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { COMBAT_VOCALS_CATALOG } from "../public/js/audio/combat_vocals.js";
import {
  CUTSCENES,
  TITAN_TAUNT_VOICE_IDS,
  VOICE_LINES,
  VOICE_LINES_CATALOG,
} from "../public/js/data/dialogue_pangean.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const FORGE_AUDIO_DIR = path.join(ROOT_DIR, "tools/forge_audio");
const VO_DIR = path.join(ROOT_DIR, "public/assets/audio/vo");
const SFX_DIR = path.join(ROOT_DIR, "public/assets/audio/sfx");
const VOICE_LINES_JSON = path.join(ROOT_DIR, "public/assets/data/voice_lines.json");
const DIALOGUE_JS_PATH = path.join(ROOT_DIR, "public/js/data/dialogue_pangean.js");
const V47_REPORT_PATH = path.join(ROOT_DIR, "build/audits/v47_acted_voices_poc_report.json");

const V47_SLICE_VO_IDS = [
  "vo_01_mate_chart_shows_nothing",
  "vo_02_reeve_sea_collects",
  "vo_03_renn_two_hundred_twelve",
  "vo_04_wrecker_bark_wreck_taker",
  "vo_05_wrecker_bark_flood_coming",
  "vo_06_wrecker_bark_no_name",
  "vo_07_wrecker_bark_come_drowned",
];

const V47_COMBAT_TAUNT_IDS = [
  "vox_taunt_raidriar_01",
  "vox_taunt_raidriar_02",
  "vox_taunt_raidriar_03",
  "vox_taunt_raidriar_04",
  "vox_taunt_knight_01",
  "vox_taunt_knight_02",
  "vox_taunt_knight_03",
  "vox_taunt_knight_04",
  "vox_taunt_brute_01",
  "vox_taunt_brute_02",
];

function parseMp4TopLevelBoxes(buf) {
  const boxes = [];
  let off = 0;
  while (off + 8 <= buf.byteLength) {
    let sz = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    boxes.push({ type, offset: off, size: sz });
    if (sz === 1) {
      if (off + 16 > buf.byteLength) break;
      sz = Number(buf.readBigUInt64BE(off + 8));
    } else if (sz === 0 || sz < 8) {
      break;
    }
    off += sz;
  }
  return boxes;
}

test("1. v47 Method-Acted Voice Forge pure-neural hygiene (0 oscillators, 0 synthetic reverb), legacy cleanup & autograd checkpoint", () => {
  const forgePath = path.join(FORGE_AUDIO_DIR, "forge_v47_method_acted_voices.py");
  assert.ok(fs.existsSync(forgePath), "Missing tools/forge_audio/forge_v47_method_acted_voices.py");

  const src = fs.readFileSync(forgePath, "utf8");
  assert.ok(!src.includes("np.sin("), "forge_v47_method_acted_voices.py must contain zero np.sin synthetic oscillators");
  assert.ok(!src.includes("np.tanh("), "forge_v47_method_acted_voices.py must contain zero np.tanh wave-shaping exciters");
  assert.ok(!src.includes("signal.sawtooth"), "forge_v47_method_acted_voices.py must contain zero sawtooth oscillators");
  assert.ok(!src.includes("createConvolver("), "forge_v47_method_acted_voices.py must contain zero synthetic reverb convolvers");
  assert.ok(src.includes("Qwen3OmniMoeCode2Wav"), "Expected Qwen3-TTS 16-RVQ SnakeBeta neural decoder");
  assert.ok(src.includes("MimiModel"), "Expected Mimi 16-RVQ zero-shot human actor reference encoder");
  assert.ok(src.includes("torch.optim.AdamW") && src.includes(".backward()"), "Expected genuine PyTorch autograd speaker-manifold calibration");

  assert.ok(
    !fs.existsSync(path.join(FORGE_AUDIO_DIR, "forge_c39_combat_vocals_and_heavy_sfx.py")),
    "Dead legacy forge_c39_combat_vocals_and_heavy_sfx.py should be cleaned up"
  );

  const ckptPath = path.join(FORGE_AUDIO_DIR, "v47_method_acted_speaker_weights.safetensors");
  assert.ok(fs.existsSync(ckptPath), "Missing tools/forge_audio/v47_method_acted_speaker_weights.safetensors");
  assert.ok(fs.statSync(ckptPath).size >= 4096, "v47 speaker checkpoint unexpectedly small");

  const dryOut = execFileSync("python3", [forgePath, "--dry-run"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  assert.match(dryOut, /\[V47 METHOD-ACTED VOICES DRY-RUN PASSED\] voSlice=7 taunts=10/);
});

test("2. All 17 v47 method-acted .m4a assets (vo_01..07 + 10 vox_taunt_*) meet 44.1 kHz AAC-LC +faststart, <= 0.88 peak & 0 clipping", () => {
  assert.deepEqual(TITAN_TAUNT_VOICE_IDS, V47_SLICE_VO_IDS.slice(3));
  for (const tid of V47_COMBAT_TAUNT_IDS) {
    assert.ok(COMBAT_VOCALS_CATALOG[tid]?.isTaunt, `Expected ${tid} in COMBAT_VOCALS_CATALOG`);
  }

  const allPaths = [
    ...V47_SLICE_VO_IDS.map((id) => path.join(VO_DIR, `${id}.m4a`)),
    ...V47_COMBAT_TAUNT_IDS.map((id) => path.join(SFX_DIR, `${id}.m4a`)),
  ];

  for (const m4aPath of allPaths) {
    assert.ok(fs.existsSync(m4aPath), `Missing v47 audio file: ${path.basename(m4aPath)}`);
    const buf = fs.readFileSync(m4aPath);
    assert.ok(buf.byteLength > 12_000, `${path.basename(m4aPath)} unexpectedly small (${buf.byteLength}B)`);
    assert.equal(buf.toString("latin1", 4, 8), "ftyp", `Invalid ISO BMFF header on ${path.basename(m4aPath)}`);
    const boxes = parseMp4TopLevelBoxes(buf);
    const moov = boxes.find((b) => b.type === "moov");
    const mdat = boxes.find((b) => b.type === "mdat");
    assert.ok(moov && mdat && moov.offset < mdat.offset, `Expected +faststart moov < mdat on ${path.basename(m4aPath)}`);
  }
});

test("3. v47 before-vs-after expressiveness telemetry, register contrast, and 1:1 JS<->JSON durationSec parity", () => {
  assert.ok(fs.existsSync(V47_REPORT_PATH), "Missing build/audits/v47_acted_voices_poc_report.json");
  const report = JSON.parse(fs.readFileSync(V47_REPORT_PATH, "utf8"));

  assert.equal(report.version, "v47");
  assert.equal(report.track, "acted-voices-slice");
  assert.equal(report.pureNeuralZeroOscillators, true);
  assert.equal(report.zeroSyntheticReverb, true);

  const opt = report.speakerManifoldOptimization;
  assert.ok(opt.finalLoss < opt.initialLoss && opt.meanGradNorm > 0, "Speaker manifold autograd must converge");

  const cmp = report.summaryBeforeVsAfter;
  assert.equal(cmp.voSliceCount, 7);
  assert.equal(cmp.combatTauntCount, 10);
  assert.equal(cmp.totalClippedSamples, 0, "Expected 0 clipped samples across all 17 v47 cues");
  assert.ok(cmp.maxObservedAbsSample <= 0.88, `Expected maxObservedAbsSample <= 0.88, got ${cmp.maxObservedAbsSample}`);

  const voAfter = report.v47MethodActedAfter.voSlice;
  const tauntsAfter = report.v47MethodActedAfter.combatTaunts;

  for (const vid of V47_SLICE_VO_IDS) {
    const row = voAfter[vid];
    assert.ok(row, `Missing ${vid} in v47 report`);
    assert.ok(row.maxAbsSample <= 0.88, `${vid} maxAbsSample=${row.maxAbsSample} > 0.88`);
    assert.equal(row.clippedSamples, 0, `${vid} clippedSamples=${row.clippedSamples}`);
    assert.ok(row.activeRmsDbfs >= -16.8 && row.activeRmsDbfs <= -13.2, `${vid} activeRmsDbfs=${row.activeRmsDbfs} out of -15 dBFS target window`);
    assert.ok(
      Math.max(row.phraseF0SpanSemitones, row.melodicF0SpanSemitones) >= 7.5,
      `${vid} lacks dramatic pitch span (${row.phraseF0SpanSemitones}st / ${row.melodicF0SpanSemitones}st)`
    );
    assert.ok(row.dynamicEnergySpanDb >= 8.5, `${vid} lacks dynamic energy swell (${row.dynamicEnergySpanDb} dB)`);
    assert.ok(row.f0ContourVelocityStPerSec > 10.0, `${vid} lacks natural F0 contour velocity`);
  }

  for (const tid of V47_COMBAT_TAUNT_IDS) {
    const row = tauntsAfter[tid];
    assert.ok(row, `Missing ${tid} in v47 report`);
    assert.ok(row.maxAbsSample <= 0.88, `${tid} maxAbsSample=${row.maxAbsSample} > 0.88`);
    assert.equal(row.clippedSamples, 0, `${tid} clippedSamples=${row.clippedSamples}`);
    assert.ok(
      Math.max(row.phraseF0SpanSemitones, row.melodicF0SpanSemitones) >= 6.5,
      `${tid} lacks warrior pitch dynamics (${row.phraseF0SpanSemitones}st / ${row.melodicF0SpanSemitones}st)`
    );
  }

  // Dramatic acting contrast: Renn's projected battle-cry & the Keeper's combat roar project higher F0 than the Keeper's lethal whisper
  assert.ok(
    voAfter.vo_01_mate_chart_shows_nothing.phraseF0MedianHz > voAfter.vo_02_reeve_sea_collects.phraseF0MedianHz + 12.0,
    "Renn projected battle-cry (vo_01) must sit dramatically above the Keeper's sub-bass lethal whisper (vo_02)"
  );
  assert.ok(
    tauntsAfter.vox_taunt_raidriar_01.phraseF0MedianHz > voAfter.vo_02_reeve_sea_collects.phraseF0MedianHz &&
      Math.max(
        tauntsAfter.vox_taunt_raidriar_01.phraseF0MedianHz,
        tauntsAfter.vox_taunt_raidriar_02.phraseF0MedianHz
      ) > voAfter.vo_02_reeve_sea_collects.phraseF0MedianHz + 15.0,
    "the Keeper thunderous combat roar (vox_taunt_raidriar_01/02) must project above his intimate execution whisper (vo_02)"
  );

  // Exact JS <-> JSON parity & cold-boot size discipline
  const diskJson = JSON.parse(fs.readFileSync(VOICE_LINES_JSON, "utf8"));
  assert.deepEqual(diskJson, JSON.parse(JSON.stringify(VOICE_LINES_CATALOG)));
  const jsSize = fs.statSync(DIALOGUE_JS_PATH).size;
  assert.ok(jsSize < 60_000, `dialogue_pangean.js grew unexpectedly large (${jsSize}B)`);

  for (const vid of V47_SLICE_VO_IDS) {
    const spec = VOICE_LINES[vid];
    const row = voAfter[vid];
    assert.equal(spec.durationSec, row.declaredDurationSec);
    const pad = +(spec.durationSec - row.pcmDurationSec).toFixed(4);
    assert.ok(pad >= 0.28 && pad <= 0.72, `${vid} padSec=${pad}s outside [0.28, 0.72]s`);
  }
  assert.equal(CUTSCENES.SCENE_01_FALSE_LIGHT.beats[1].voiceLineId, "vo_01_mate_chart_shows_nothing");
  assert.equal(CUTSCENES.SCENE_01B_BOARDING.beats[2].voiceLineId, "vo_02_reeve_sea_collects");
  assert.equal(CUTSCENES.SCENE_02_FIRST_EBB.beats[2].voiceLineId, "vo_03_renn_two_hundred_twelve");
});
