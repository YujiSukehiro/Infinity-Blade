/**
 * Ebbsworn v48 — Google Flow Veo 3.1 Cinema Soundstage Audio Slicer & Story Film Mastering Suite
 * (`tests/test_veo_game_audio_v48.mjs`)
 * Exclusive Owner: @veo-audio-master
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { COMBAT_VOCALS_CATALOG } from "../public/js/audio/combat_vocals.js";
import { GAME_MUSIC_TRACKS, GAME_SFX_MANIFEST } from "../public/js/audio/webaudio_mixer.js";
import {
  CUTSCENES,
  VOICE_LINES,
  VOICE_LINES_CATALOG,
} from "../public/js/data/dialogue_skerrant.js";
import { MEDIA_COUNTS, FILM_CUTSCENE_IDS } from './helpers/media_counts.mjs';

// Opening scenes without a film yet (no finished master) play as in-engine staging: they ship no mp4 at all.
const FILMED = new Set(FILM_CUTSCENE_IDS);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const MASTER_PY = path.join(ROOT_DIR, "tools/forge_audio/master_veo_soundstage_audio_v48.py");
const V48_REPORT_PATH = path.join(ROOT_DIR, "build/audits/v48_veo_soundstage_audio_report.json");
const CUTSCENES_DIR = path.join(ROOT_DIR, "public/assets/video/cutscenes");
const SFX_DIR = path.join(ROOT_DIR, "public/assets/audio/sfx");
const VO_DIR = path.join(ROOT_DIR, "public/assets/audio/vo");
const MUSIC_DIR = path.join(ROOT_DIR, "public/assets/audio/music");
const VOICE_LINES_JSON = path.join(ROOT_DIR, "public/assets/data/voice_lines.json");
const DIALOGUE_JS_PATH = path.join(ROOT_DIR, "public/js/data/dialogue_skerrant.js");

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

test("1. v48 Veo 3.1 Soundstage Masterer hygiene (0 oscillators, 0 tanh, 0 synthetic reverb) & dry-run self-test", () => {
  assert.ok(fs.existsSync(MASTER_PY), "Missing tools/forge_audio/master_veo_soundstage_audio_v48.py");
  const src = fs.readFileSync(MASTER_PY, "utf8");

  const forbidden = ["np." + "sin(", "np." + "tanh(", "saw" + "tooth", "create" + "Convolver("];
  for (const tok of forbidden) {
    assert.ok(!src.includes(tok), `master_veo_soundstage_audio_v48.py must contain zero '${tok}'`);
  }
  assert.ok(src.includes("apply_raised_cosine_fades"), "Expected 8ms raised-cosine micro-fade helper");
  assert.ok(src.includes("apply_seamless_loop_crossfade"), "Expected 1.8s equal-power music loop crossfade helper");
  assert.ok(src.includes("slice_veo_soundstage_reel"), "Expected automated onset/valley soundstage slicer");
  assert.ok(src.includes("detect_speech_bleed_metrics"), "Expected speech-bleed detector for pure SFX slices");

  const dryOut = execFileSync("python3", [MASTER_PY, "--dry-run"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  assert.match(
    dryOut,
    /\[V48 VEO SOUNDSTAGE DRY-RUN PASSED\] sr=44100 fadeMs=8\.0 sfxPeak<=0\.78 voPeak<=0\.85 loopXfade=1\.8s/
  );
});

test("2. Mastered Veo 3.1 Prologue, Execution & Ebb Vow MP4 films meet +faststart, multi-shot story arc & peak gates", () => {
  for (const sid of ["SCENE_01_FALSE_LIGHT", "SCENE_01B_BOARDING", "SCENE_02_FIRST_EBB"]) {
    const mp4Path = path.join(CUTSCENES_DIR, `${sid}.mp4`);
    if (!FILMED.has(sid)) {
      assert.equal(fs.existsSync(mp4Path), false, `${sid} plays in-engine: no stale film may ship`);
      continue;
    }
    assert.ok(fs.existsSync(mp4Path), `Missing cutscene MP4: ${sid}.mp4`);
    const buf = fs.readFileSync(mp4Path);
    assert.ok(buf.byteLength > 500_000, `${sid}.mp4 unexpectedly small (${buf.byteLength}B)`);
    assert.equal(buf.toString("latin1", 4, 8), "ftyp", `Invalid ISO BMFF ftyp header on ${sid}.mp4`);
    const boxes = parseMp4TopLevelBoxes(buf);
    const moov = boxes.find((b) => b.type === "moov");
    const mdat = boxes.find((b) => b.type === "mdat");
    assert.ok(moov && mdat && moov.offset < mdat.offset, `Expected +faststart moov < mdat on ${sid}.mp4`);
  }

  assert.ok(fs.existsSync(V48_REPORT_PATH), "Missing build/audits/v48_veo_soundstage_audio_report.json");
  const report = JSON.parse(fs.readFileSync(V48_REPORT_PATH, "utf8"));
  assert.equal(report.version, "v48-veo-soundstage-1.0");
  assert.equal(report.pureVeoSoundstageZeroOscillators, true);
  assert.equal(report.zeroSyntheticReverb, true);

  const byScene = Object.fromEntries((report.cutscenesMastered || []).map((c) => [c.sceneId, c]));
  assert.ok(byScene.SCENE_01_FALSE_LIGHT, "Expected SCENE_01_FALSE_LIGHT in v48 report");
  assert.ok(byScene.SCENE_01B_BOARDING, "Expected SCENE_01B_BOARDING in v48 report");
  // The v48 report audits the historical masters; its story-arc gates only bind while those scenes are filmed.
  if (FILMED.has("SCENE_01_FALSE_LIGHT")) assert.ok(
    byScene.SCENE_01_FALSE_LIGHT.shots.length >= 4 && byScene.SCENE_01_FALSE_LIGHT.videoDurationSec >= 13.5,
    "SCENE_01_FALSE_LIGHT must include Lore tale + Renn challenge + the Keeper command + Shingle Reeve descending stairs"
  );
  if (FILMED.has("SCENE_01B_BOARDING")) assert.ok(
    byScene.SCENE_01B_BOARDING.shots.length >= 4 && byScene.SCENE_01B_BOARDING.videoDurationSec >= 12.5,
    "SCENE_01B_BOARDING must include Disarm + the Keeper 'Enough!' standing + Descending stairs + Execution"
  );
  for (const sc of Object.values(byScene)) {
    assert.ok(sc.postAacMaxAbsSample <= 0.85, `${sc.sceneId} audio peak ${sc.postAacMaxAbsSample} > 0.85`);
  }
});

test("3. Veo 3.1 Soundstage SFX, Combat Vocals, Campaign VO & Music Stems meet true-peak, zero-speech-bleed & catalog parity", () => {
  const report = JSON.parse(fs.readFileSync(V48_REPORT_PATH, "utf8"));
  assert.ok(report.sfxAndVocalsMasteredCount >= 20, `Expected >= 20 Veo soundstage SFX/vocal cues, got ${report.sfxAndVocalsMasteredCount}`);
  assert.ok(report.voMasteredCount >= 3, `Expected >= 3 Veo soundstage VO lines, got ${report.voMasteredCount}`);
  assert.ok(report.musicMasteredCount >= 4, `Expected >= 4 Veo soundstage music stems, got ${report.musicMasteredCount}`);

  for (const row of report.sfxAndVocals) {
    assert.ok(row.postAacMaxAbsSample <= 0.78, `${row.file} post-AAC peak ${row.postAacMaxAbsSample} > 0.78`);
    const stem = path.basename(row.file, ".m4a");
    assert.ok(GAME_SFX_MANIFEST[stem], `Mastered SFX ${stem} missing from GAME_SFX_MANIFEST`);
    if (!stem.startsWith("vox_")) {
      assert.equal(row.speechBleed?.hasSpeechBleed, false, `Pure SFX ${row.file} has speech bleed!`);
    }
    assert.ok(fs.existsSync(path.join(SFX_DIR, row.file)));
  }

  for (const row of report.voLines) {
    assert.ok(row.postAacMaxAbsSample <= 0.85, `${row.file} post-AAC peak ${row.postAacMaxAbsSample} > 0.85`);
    assert.ok(
      row.activeRmsDbfs >= -16.8 && row.activeRmsDbfs <= -13.2,
      `${row.file} activeRmsDbfs=${row.activeRmsDbfs} outside [-16.8, -13.2] dBFS`
    );
    assert.ok(fs.existsSync(path.join(VO_DIR, row.file)));
  }

  for (const row of report.musicStems) {
    assert.ok(row.postAacMaxAbsSample <= 0.85, `${row.file} post-AAC peak ${row.postAacMaxAbsSample} > 0.85`);
    assert.ok(row.pcmDurationSec >= 15.5, `${row.file} duration ${row.pcmDurationSec}s < 15.5s`);
    assert.equal(row.antiScreech?.isClean, true, `${row.file} failed anti-screech check`);
    const stem = path.basename(row.file, ".m4a");
    assert.ok(GAME_MUSIC_TRACKS[stem], `Mastered music ${stem} missing from GAME_MUSIC_TRACKS`);
    assert.ok(fs.existsSync(path.join(MUSIC_DIR, row.file)));
  }

  // Exact JS <-> JSON parity & cold-boot shell size budget preserved
  const diskJson = JSON.parse(fs.readFileSync(VOICE_LINES_JSON, "utf8"));
  assert.deepEqual(diskJson, JSON.parse(JSON.stringify(VOICE_LINES_CATALOG)));
  assert.equal(Object.keys(VOICE_LINES).length, MEDIA_COUNTS.voiceLines);
  assert.equal(Object.keys(CUTSCENES).length, MEDIA_COUNTS.cutscenes);
  assert.equal(Object.keys(COMBAT_VOCALS_CATALOG).length, 44);
  assert.ok(fs.statSync(DIALOGUE_JS_PATH).size < 60_000, "dialogue_skerrant.js exceeded cold-boot budget");
});
