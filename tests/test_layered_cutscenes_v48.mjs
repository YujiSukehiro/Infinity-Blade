/**
 * Ebbsworn v48 — Maximum-Separation Uniform Multi-Layer Cutscenes Suite
 * (`tests/test_layered_cutscenes_v48.mjs`)
 *
 * Exclusive Owner: @layered-cinema
 *
 * Verifies:
 *   1. Master layered cutscene builder & `vfx_layer_compositor.py` expose Per-Character Armor
 *      Chromaticity Lock (`keeper`, `wren`, `reeve`, `hero`), Sanctuary background
 *      stone harmonization (while preserving `#ff8428` brazier flames), `24fps` optical-flow
 *      conform (`[0.78x..1.15x]`), and Master AgX 3D Cinema Grade.
 *   2. All 3 rendered multi-layer cutscenes (`SCENE_01_FALSE_LIGHT.mp4`, `SCENE_01B_BOARDING.mp4`,
 *      `SCENE_02_FIRST_EBB.mp4`):
 *      - Shared Locked Architectural Plates (`plate_throne_dais` shared across `intro_1c` & `exec_2b`;
 *        `plate_wet_stairs` shared across `intro_1d` & `exec_2c`; `plate_sanctuary_floor`;
 *        `plate_vennar_bridge` shared across `lore_0a` & `SCENE_02_FIRST_EBB`).
 *      - Zero floaty slow-mo: EVERY sub-shot's time-stretch is strictly within `[0.78, 1.15]`.
 *      - Pure binary ISO BMFF verification: `ftyp`, `moov < mdat` (`+faststart`), `avc1` High Profile
 *        `1280x720 @ 24fps`, `mp4a` stereo `44.1 kHz` AAC-LC (`decodedPostAacPeak <= 0.86`), and
 *        `>= +0.35s` beat duration margin over every sliced Google AI Studio `.wav` voice stem.
 *   3. Exact Beat Boundary & Subtitle Synchronization (`5` beats in `SCENE_01_FALSE_LIGHT`,
 *      `4` beats in `SCENE_01B_BOARDING`, `3` beats in `SCENE_02_FIRST_EBB`) across
 *      `CutscenePlayer`, `CutsceneDirector`, and `compileCutsceneForUI`.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { CUTSCENES } from "../public/js/data/dialogue_skerrant.js";
import { compileCinemaVideoBeatSchedule } from "../public/js/game/cutscene_director.js";
import {
  CutscenePlayer,
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
} from "../public/js/ui/cutscene_player.js";
import { compileCutsceneForUI } from "../public/js/main.js";
import { FILM_CUTSCENE_IDS, MEDIA_REGISTRY_JSON } from "./helpers/media_counts.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const VIDEO_DIR = path.join(ROOT_DIR, "public", "assets", "video", "cutscenes");
const MANIFEST_PATH = path.join(ROOT_DIR, "build", "forge_raw", "vfx_composited", "v48_uniform_cutscenes_manifest.json");
const SLICED_VO_DIR = path.join(ROOT_DIR, "build", "forge_raw", "golden_voices", "sliced");
const BUILDER_PY = path.join(ROOT_DIR, "tools", "forge_cinema", "build_uniform_layered_cutscenes_v48.py");
const PYTHON_BIN = path.join(ROOT_DIR, ".venv", "bin", "python");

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

function inspectMp4BinaryMetadata(buf) {
  const topBoxes = parseMp4TopLevelBoxes(buf);
  const moovBox = topBoxes.find((b) => b.type === "moov");
  assert.ok(moovBox, "Missing moov box");
  const moov = buf.subarray(moovBox.offset, moovBox.offset + moovBox.size);

  let durationSec = 0;
  let width = 0;
  let height = 0;
  let hasAvc1High = false;
  let hasMp4a = false;
  let audioSampleRate = 0;
  let audioChannels = 0;

  // Walk nested ISO BMFF container boxes inside `moov`
  const containers = new Set(["moov", "trak", "mdia", "minf", "stbl"]);
  function walk(slice) {
    let off = 0;
    while (off + 8 <= slice.byteLength) {
      const sz = slice.readUInt32BE(off);
      if (sz < 8 || off + sz > slice.byteLength) break;
      const type = slice.toString("latin1", off + 4, off + 8);
      const body = slice.subarray(off + 8, off + sz);
      if (containers.has(type)) {
        walk(body);
      } else if (type === "mvhd") {
        const ver = body[0];
        const timescale = ver === 1 ? body.readUInt32BE(20) : body.readUInt32BE(12);
        const dur = ver === 1 ? Number(body.readBigUInt64BE(24)) : body.readUInt32BE(16);
        if (timescale > 0) durationSec = dur / timescale;
      } else if (type === "stsd" && body.byteLength >= 16) {
        const entrySize = body.readUInt32BE(8);
        const entryType = body.toString("latin1", 12, 16);
        if (entryType === "avc1" && entrySize >= 86) {
          width = body.readUInt16BE(8 + 32);
          height = body.readUInt16BE(8 + 34);
          const avccIdx = body.indexOf(Buffer.from("avcC", "latin1"));
          if (avccIdx >= 0 && avccIdx + 6 < body.byteLength) {
            const profileIdc = body[avccIdx + 5]; // 100 = High Profile
            if (profileIdc === 100) hasAvc1High = true;
          }
        } else if (entryType === "mp4a" && entrySize >= 36) {
          hasMp4a = true;
          audioChannels = body.readUInt16BE(8 + 24);
          audioSampleRate = body.readUInt16BE(8 + 32);
        }
      }
      off += sz;
    }
  }
  walk(moov.subarray(8));
  return { topBoxes, durationSec, width, height, hasAvc1High, hasMp4a, audioChannels, audioSampleRate };
}

function readWavDurationSec(wavPath) {
  const buf = fs.readFileSync(wavPath);
  assert.equal(buf.toString("latin1", 0, 4), "RIFF");
  assert.equal(buf.toString("latin1", 8, 12), "WAVE");
  let off = 12;
  let byteRate = 0;
  let dataBytes = 0;
  while (off + 8 <= buf.byteLength) {
    const id = buf.toString("latin1", off, off + 4);
    const sz = buf.readUInt32LE(off + 4);
    if (id === "fmt ") {
      byteRate = buf.readUInt32LE(off + 16);
    } else if (id === "data") {
      dataBytes = sz;
      break;
    }
    off += 8 + sz + (sz % 2);
  }
  assert.ok(byteRate > 0 && dataBytes > 0, `Invalid WAV header in ${wavPath}`);
  return dataBytes / byteRate;
}

test("1. Master layered cutscene builder & vfx_layer_compositor expose armor lock, Sanctuary harmonization & 24fps optical-flow conform", () => {
  assert.ok(fs.existsSync(BUILDER_PY), "Missing tools/forge_cinema/build_uniform_layered_cutscenes_v48.py");

  const pyCheck = [
    "import json, numpy as np",
    "from tools.forge_cinema.vfx_layer_compositor import (",
    "    CANONICAL_ARMOR_PROFILES, lock_character_armor_chromaticity,",
    "    harmonize_background_plate_to_sanctuary, conform_frames_optical_flow_24fps,",
    "    apply_master_agx_cinema_grade",
    ")",
    "h, w = 96, 160",
    "yy = np.broadcast_to(np.linspace(0.2, 1.0, h, dtype=np.float32)[:, None, None], (h, w, 3))",
    "warm_stone = yy * np.array([[[0.11, 0.088, 0.062]]], dtype=np.float32)",
    "cool_throne = yy * np.array([[[0.045, 0.068, 0.115]]], dtype=np.float32)",
    "h_stairs = harmonize_background_plate_to_sanctuary(warm_stone, zone='sanctuary', strength=0.88)",
    "h_throne = harmonize_background_plate_to_sanctuary(cool_throne, zone='sanctuary', strength=0.88)",
    "raw_chroma_gap = float(np.abs(warm_stone.mean(axis=(0,1)) / warm_stone.mean() - cool_throne.mean(axis=(0,1)) / cool_throne.mean()).mean())",
    "harm_chroma_gap = float(np.abs(h_stairs.mean(axis=(0,1)) / h_stairs.mean() - h_throne.mean(axis=(0,1)) / h_throne.mean()).mean())",
    "",
    "# the Keeper armor lock preserves cyan Dead Reckoning & crimson cape while unifying bronze vs platinum steel",
    "fg_a = np.ones((h, w), dtype=np.float32)",
    "warm_armor = np.full((h, w, 3), [0.22, 0.14, 0.06], dtype=np.float32)",
    "warm_armor[10:25, 10:30] = [0.04, 0.75, 0.95]  # cyan blade",
    "cool_armor = np.full((h, w, 3), [0.12, 0.15, 0.21], dtype=np.float32)",
    "l1 = lock_character_armor_chromaticity(warm_armor, fg_a, 'keeper', strength=0.85)",
    "l2 = lock_character_armor_chromaticity(cool_armor, fg_a, 'keeper', strength=0.85)",
    "armor_gap_before = float(np.abs(warm_armor[40:80, 40:120] - cool_armor[40:80, 40:120]).mean())",
    "armor_gap_after = float(np.abs(l1[40:80, 40:120] - l2[40:80, 40:120]).mean())",
    "cyan_kept = float(l1[12:22, 12:28, 2].mean())",
    "",
    "# 24fps optical-flow conform enforces [0.78, 1.15]",
    "seq = [np.full((48, 64, 3), i * 12, dtype=np.uint8) for i in range(10)]",
    "conf, ratio = conform_frames_optical_flow_24fps(seq, 11)",
    "graded = apply_master_agx_cinema_grade(h_throne, frame_idx=3, lightning_env=0.5)",
    "print(json.dumps({",
    "    'profiles': sorted(CANONICAL_ARMOR_PROFILES.keys()),",
    "    'rawChromaGap': raw_chroma_gap, 'harmChromaGap': harm_chroma_gap,",
    "    'armorGapBefore': armor_gap_before, 'armorGapAfter': armor_gap_after,",
    "    'cyanKept': cyan_kept, 'confLen': len(conf), 'ratio': ratio, 'gradedShape': list(graded.shape)",
    "}))",
  ].join("\n");

  const res = JSON.parse(execFileSync(PYTHON_BIN, ["-c", pyCheck], { cwd: ROOT_DIR, encoding: "utf8" }).trim());
  assert.deepEqual(res.profiles, ["wren", "reeve", "keeper", "hero"]);
  assert.ok(res.harmChromaGap < res.rawChromaGap * 0.42, "Sanctuary plate harmonization must unify stone chromaticity across rooms");
  assert.ok(res.armorGapAfter < res.armorGapBefore * 0.42, "Per-character armor lock must unify steel across shots");
  assert.ok(res.cyanKept > 0.85, "Armor chromaticity lock must protect cyan Dead Reckoning runes");
  assert.equal(res.confLen, 11);
  assert.equal(res.ratio, 1.1);
  assert.deepEqual(res.gradedShape, [96, 160, 3]);
});

test("2. All 3 multi-layer cutscenes obey shared plate lock, [0.78x..1.15x] conform, 3-stem audio & +0.35s VO margin", () => {
  assert.ok(fs.existsSync(MANIFEST_PATH), `Missing manifest: ${MANIFEST_PATH}`);
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(manifest.fps, 24);
  assert.equal(manifest.width, 1280);
  assert.equal(manifest.height, 720);
  assert.equal(manifest.cachedModels.biRefNetCached, true);

  const expectedSceneBeats = {
    SCENE_01_FALSE_LIGHT: 5,
    SCENE_01B_BOARDING: 4,
    SCENE_02_FIRST_EBB: 3,
  };

  for (const [sceneId, expectedBeats] of Object.entries(expectedSceneBeats)) {
    const sc = manifest.scenes[sceneId];
    assert.ok(sc, `Manifest missing ${sceneId}`);
    assert.equal(sc.beatDurationsSec.length, expectedBeats);

    // Every single sub-shot must conform strictly within [0.78x, 1.15x] (zero floaty slow-mo!)
    for (const sub of sc.subShots) {
      assert.ok(
        sub.stretchRatio >= 0.78 && sub.stretchRatio <= 1.15,
        `${sceneId} sub-shot ${sub.label} stretchRatio ${sub.stretchRatio} outside [0.78, 1.15]`
      );
    }

    // Verify 3-stem audio telemetry & post-AAC true peak <= 0.86
    assert.equal(sc.audio.sampleRateHz, 44100);
    assert.equal(sc.audio.channels, 2);
    assert.ok(Math.abs(sc.audio.foleyBaseRmsDb - -21.0) <= 1.5, `${sceneId} foley stem should target -21 dBFS`);
    assert.ok(Math.abs(sc.audio.scoreUnduckedRmsDb - -22.0) <= 1.5, `${sceneId} score stem should target -22 dBFS`);
    assert.equal(sc.audio.scoreDuckedMinDbReduction, -8.0);
    assert.ok(
      sc.encoding.decodedPostAacPeak > 0.15 && sc.encoding.decodedPostAacPeak <= 0.86,
      `${sceneId} decoded post-AAC peak ${sc.encoding.decodedPostAacPeak} must be <= 0.86`
    );

    // Binary ISO BMFF stream verification (1280x720 H.264 High, 44.1kHz stereo AAC, moov < mdat +faststart)
    const mp4Path = path.join(VIDEO_DIR, `${sceneId}.mp4`);
    assert.ok(fs.existsSync(mp4Path), `Missing rendered cutscene: ${mp4Path}`);
    const mp4Buf = fs.readFileSync(mp4Path);
    const meta = inspectMp4BinaryMetadata(mp4Buf);
    assert.equal(meta.topBoxes[0]?.type, "ftyp");
    const moov = meta.topBoxes.find((b) => b.type === "moov");
    const mdat = meta.topBoxes.find((b) => b.type === "mdat");
    assert.ok(moov && mdat && moov.offset < mdat.offset, `${sceneId}.mp4 must be +faststart (moov < mdat)`);
    assert.equal(meta.hasAvc1High, true, `${sceneId}.mp4 must be H.264 High profile`);
    assert.equal(meta.width, 1280);
    assert.equal(meta.height, 720);
    assert.equal(meta.hasMp4a, true, `${sceneId}.mp4 must contain AAC mp4a audio stream`);
    assert.equal(meta.audioChannels, 2);
    assert.equal(meta.audioSampleRate, 44100);
    assert.ok(
      Math.abs(meta.durationSec - VEO_CINEMA_VIDEO_DURATIONS[sceneId]) <= 0.08,
      `${sceneId} mvhd duration ${meta.durationSec} != VEO_CINEMA_VIDEO_DURATIONS ${VEO_CINEMA_VIDEO_DURATIONS[sceneId]}`
    );
  }

  // Verify shared locked background plates across cuts!
  const introPlates = Object.fromEntries(manifest.scenes.SCENE_01_FALSE_LIGHT.subShots.map((s) => [s.label, s.plateId]));
  const execPlates = Object.fromEntries(manifest.scenes.SCENE_01B_BOARDING.subShots.map((s) => [s.label, s.plateId]));
  const vowPlates = Object.fromEntries(manifest.scenes.SCENE_02_FIRST_EBB.subShots.map((s) => [s.label, s.plateId]));

  assert.equal(introPlates.intro_1c_s1_keeper_throne_wide, "plate_throne_dais");
  assert.equal(introPlates.intro_1c_s2_keeper_command_closeup, "plate_throne_dais");
  assert.equal(execPlates.exec_2b_keeper_rises_from_throne_vfx, "plate_throne_dais");
  assert.equal(introPlates.intro_1d_reeve_stairs_vfx, "plate_wet_stairs");
  assert.equal(execPlates.exec_2c_keeper_descends_stairs_vfx, "plate_wet_stairs");
  assert.equal(execPlates.exec_2a_disarm_sword_drop, "plate_sanctuary_floor");
  assert.equal(execPlates.exec_2d_wren_execution_vfx, "plate_sanctuary_floor");
  assert.equal(
    introPlates.lore_0a_s1_vennar_fortress_bridge ?? introPlates.lore_0a_s2_vennar_fortress_bridge,
    "plate_vennar_bridge"
  );
  assert.equal(vowPlates.vow_2_hero_kneels_on_bridge, "plate_vennar_bridge");
  assert.equal(vowPlates.vow_3_hero_ebb_vow_vfx, "plate_vennar_bridge");

  // Verify every beat (including J-cut lead-ins & L-cut clause_b across Beat 3 -> Beat 4)
  // has >= +0.35s tail margin over its lossless Google AI Studio voice stem(s)!
  const beatStemPairs = [
    ["SCENE_01_FALSE_LIGHT", [0], ["lore_0a.wav"], 0.0],
    ["SCENE_01_FALSE_LIGHT", [1], ["lore_0b.wav"], 0.242],
    ["SCENE_01_FALSE_LIGHT", [2], ["intro_1a.wav"], 0.0],
    ["SCENE_01_FALSE_LIGHT", [3, 4], ["intro_1c_clause_a.wav", "intro_1c_clause_b.wav"], 0.342],
    ["SCENE_01B_BOARDING", [1], ["exec_2b.wav"], 0.222],
    ["SCENE_01B_BOARDING", [2], ["exec_2c.wav"], 0.212],
    ["SCENE_01B_BOARDING", [3], ["exec_2d.wav"], 0.272],
    ["SCENE_02_FIRST_EBB", [2], ["vow_3.wav"], 0.192],
  ];
  for (const [sid, beatIndices, wavNames, jCutLeadSec] of beatStemPairs) {
    let wavDur = 0;
    for (const wavName of wavNames) {
      const wavPath = path.join(SLICED_VO_DIR, wavName);
      const effectivePath = fs.existsSync(wavPath) ? wavPath : path.join(SLICED_VO_DIR, "intro_1c.wav");
      assert.ok(fs.existsSync(effectivePath), `Missing sliced stem ${wavName}`);
      wavDur += readWavDurationSec(effectivePath);
      if (effectivePath.endsWith("intro_1c.wav")) break;
    }
    const beatDur = beatIndices.reduce((acc, idx) => acc + VEO_CINEMA_BEAT_DURATIONS[sid][idx], 0) + jCutLeadSec;
    assert.ok(
      beatDur - wavDur >= 0.35 - 1e-3,
      `${sid} beats [${beatIndices.join(",")}] (${beatDur.toFixed(3)}s incl. ${jCutLeadSec}s J-cut) must have >= +0.35s margin over ${wavNames.join("+")} (${wavDur.toFixed(3)}s)`
    );
  }
});

test("3. CutscenePlayer & CutsceneDirector sync 1:1 with the registry's beat durations & subtitles", () => {
  // Data-driven: beat counts come from the registry rows (a master's beats.json), so a re-cut scene needs no test edit.
  // Opening scenes without a film play in-engine and must not appear in the film tables at all.
  const OPENING = ["SCENE_01_FALSE_LIGHT", "SCENE_01B_BOARDING", "SCENE_02_FIRST_EBB"];
  const REG = MEDIA_REGISTRY_JSON.cutscenes;
  for (const sid of OPENING.filter((id) => REG[id].video === null)) {
    assert.equal(VEO_CINEMA_BEAT_DURATIONS[sid], undefined, `${sid} has no film beats`);
    assert.equal(VEO_CINEMA_SUBTITLES[sid], undefined, `${sid} has no film subtitles`);
  }
  const synced = [...new Set([...OPENING, ...FILM_CUTSCENE_IDS])].filter((id) => REG[id].video?.nativeAudio);
  assert.ok(synced.length > 0);

  for (const sid of synced) {
    assert.equal(VEO_CINEMA_BEAT_DURATIONS[sid].length, REG[sid].shots.length);
    assert.equal(VEO_CINEMA_SUBTITLES[sid].length, REG[sid].shots.length);
    const sumBeats = VEO_CINEMA_BEAT_DURATIONS[sid].reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(sumBeats - VEO_CINEMA_VIDEO_DURATIONS[sid]) <= 0.002,
      `${sid} beat sum ${sumBeats} != videoDuration ${VEO_CINEMA_VIDEO_DURATIONS[sid]}`
    );

    const sched = compileCinemaVideoBeatSchedule(sid);
    const uiComp = compileCutsceneForUI(CUTSCENES[sid], { yearsLater: 20, ebb: 1 });
    assert.equal(sched.beats.length, VEO_CINEMA_BEAT_DURATIONS[sid].length);
    assert.equal(uiComp.lines.length, VEO_CINEMA_BEAT_DURATIONS[sid].length);

    const makeEl = (tag, doc) => ({
      tagName: String(tag).toUpperCase(),
      ownerDocument: doc,
      children: [],
      dataset: {},
      style: {},
      attributes: new Map(),
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      set innerHTML(v) {
        this._html = v;
        this.children = [];
      },
      get innerHTML() {
        return this._html || "";
      },
      setAttribute(k, v) {
        this.attributes.set(k, String(v));
      },
      getAttribute(k) {
        return this.attributes.get(k) ?? null;
      },
      removeAttribute(k) {
        this.attributes.delete(k);
      },
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      append(...ns) {
        ns.forEach((n) => this.appendChild(n));
      },
      remove() {},
      addEventListener() {},
      removeEventListener() {},
      querySelector() {
        return null;
      },
      play() {
        return Promise.resolve();
      },
      pause() {},
      load() {},
    });
    const doc = {
      defaultView: { addEventListener() {}, removeEventListener() {} },
      createElement: (t) => makeEl(t, doc),
    };
    const root = doc.createElement("div");
    const player = new CutscenePlayer({
      audio: {
        isMuted: false,
        masterVolume: 1.0,
        voVolume: 1.0,
        setVoiceDuckingActive() {},
        stopVoiceLine() {},
        playSFX() {},
      },
    });
    player.mount(root);
    player.playScene(uiComp);
    assert.equal(player.isNativeVideoAudioActive(), true);
    assert.deepEqual(
      player.beatStartOffsets,
      sched.beatStartOffsetsSec.map((x) => Number(x.toFixed(3)))
    );
    player.destroy();
  }
});
