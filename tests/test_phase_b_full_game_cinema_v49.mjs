/**
 * Ebbsworn v49 — Phase B Full-Game 18-Scene Clock-Slaved Cinema,
 * `SCENE_05` Interactive Choice Lock, `SCENE_08C` Subtitle Parity &
 * `NODE_10`..`NODE_18` Boss Soundstage Continuity Suite
 * (`tests/test_phase_b_full_game_cinema_v49.mjs`)
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CUTSCENES, VOICE_LINES } from "../public/js/data/dialogue_skerrant.js";
import {
  ALL_18_CUTSCENE_IDS,
  CutsceneDirector,
  compileCinemaVideoBeatSchedule,
  compileCutsceneBeatTimeline,
} from "../public/js/game/cutscene_director.js";
import {
  CINEMA_AUDIO_TRANSITIONS,
  CutscenePlayer,
  NATIVE_AUDIO_VIDEO_SCENES,
  hasNativeCinemaAudio,
} from "../public/js/ui/cutscene_player.js";
import { EbbGame, compileCutsceneForUI } from "../public/js/main.js";
import { advanceToCastleNode } from "../public/js/game/ebbs.js";
import { FIXED_DT } from "../public/js/combat/combat_fsm.js";
import { DIR, DIR_VECTORS } from "../public/js/combat/gestures.js";
import { UI_SCREENS } from "../public/js/ui/ui_manager.js";
import { MEDIA_COUNTS, FILM_CUTSCENE_IDS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function parseMp4TopBoxes(buf) {
  const out = [];
  let off = 0;
  while (off + 8 <= buf.byteLength) {
    let sz = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    out.push({ type, offset: off, size: sz });
    if (sz === 1) {
      if (off + 16 > buf.byteLength) break;
      sz = Number(buf.readBigUInt64BE(off + 8));
    } else if (sz === 0 || sz < 8) {
      break;
    }
    off += sz;
  }
  return out;
}

function createMockDOM(viewportW = 932, viewportH = 430) {
  const matchesSelector = (el, sel) => {
    const s = sel.trim();
    if (!s) return false;
    if (s.startsWith(".")) return s.split(".").filter(Boolean).every((c) => el.classList.contains(c));
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.slice(1, -1);
      const eq = inner.indexOf("=");
      if (eq < 0) return el.attributes.has(inner);
      const k = inner.slice(0, eq).trim();
      const v = inner.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
      return el.attributes.get(k) === v;
    }
    return el.tagName === s.toUpperCase();
  };

  class MockNode {
    constructor(tag, doc) {
      this.tagName = String(tag || "div").toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.attributes = new Map();
      this.listeners = new Map();
      this._classes = new Set();
      this.style = { setProperty(k, v) { this[k] = v; } };
      this.textContent = "";
      this._html = "";
      this.width = viewportW;
      this.height = viewportH;
      this.clientWidth = viewportW;
      this.clientHeight = viewportH;
      this.currentTime = 0;
      this.duration = NaN;
      this.readyState = 4;
      this.paused = false;
      this.seeking = false;
      this.ended = false;
      this.muted = false;
      this.defaultMuted = false;
      this.playbackRate = 1;
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._classes.add(c)),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
        toggle: (c, f) => {
          const next = f !== undefined ? Boolean(f) : !this._classes.has(c);
          if (next) this._classes.add(c);
          else this._classes.delete(c);
          return next;
        },
      };
    }
    get className() {
      return [...this._classes].join(" ");
    }
    set className(v) {
      this._classes = new Set(String(v || "").split(/\s+/).filter(Boolean));
    }
    get innerHTML() {
      return this._html;
    }
    set innerHTML(v) {
      this._html = String(v || "");
      this.children = [];
      this.textContent = this._html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const re = /<([a-zA-Z0-9-]+)([^>]*)>/g;
      let m;
      while ((m = re.exec(this._html)) !== null) {
        if (m[1].startsWith("/")) continue;
        const ch = new MockNode(m[1], this.ownerDocument);
        const clsM = (m[2] || "").match(/\bclass="([^"]+)"/);
        if (clsM) ch.className = clsM[1];
        const dRe = /\b(data-[a-zA-Z0-9-]+)(?:="([^"]*)")?/g;
        let dm;
        while ((dm = dRe.exec(m[2] || "")) !== null) ch.attributes.set(dm[1], dm[2] ?? "");
        ch.parentNode = this;
        this.children.push(ch);
      }
    }
    setAttribute(k, v) {
      if (k === "class") this.className = v;
      this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    appendChild(ch) {
      if (!ch) return ch;
      ch.parentNode = this;
      this.children.push(ch);
      return ch;
    }
    append(...ns) {
      ns.forEach((n) => n && this.appendChild(n));
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
      this.parentNode = null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width, height: this.height };
    }
    getContext() {
      return null;
    }
    play() {
      this.paused = false;
      return Promise.resolve();
    }
    pause() {
      this.paused = true;
    }
    load() {}
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt) {
      const e = {
        ...evt,
        target: evt?.target || this,
        preventDefault() {},
        stopPropagation() {},
      };
      for (const fn of this.listeners.get(e.type) || []) fn(e);
    }
    querySelectorAll(selector) {
      const out = [];
      const sels = String(selector).split(",").map((s) => s.trim());
      const walk = (n) => {
        for (const c of n.children || []) {
          if (sels.some((s) => matchesSelector(c, s))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const winListeners = new Map();
  const mockWin = {
    innerWidth: viewportW,
    innerHeight: viewportH,
    devicePixelRatio: 2,
    location: { search: "", protocol: "https:" },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
  };

  const doc = {
    defaultView: mockWin,
    readyState: "complete",
    createElement: (t) => new MockNode(t, doc),
    querySelector: (s) => doc.body.querySelector(s),
    querySelectorAll: (s) => doc.body.querySelectorAll(s),
    addEventListener() {},
  };
  doc.documentElement = new MockNode("html", doc);
  doc.body = new MockNode("body", doc);
  doc.documentElement.appendChild(doc.body);
  const canvas = doc.createElement("canvas");
  const uiRoot = doc.createElement("div");
  doc.body.append(canvas, uiRoot);
  return { doc, mockWin, canvas, uiRoot };
}

/* -------------------------------------------------------------------------- */
/* 1. All 18 Cutscenes Enrolled, +faststart Binary Masters & 1:1 Beat Offsets */
/* -------------------------------------------------------------------------- */

test("1. All 18 canonical cutscenes enroll in NATIVE_AUDIO_VIDEO_SCENES + CINEMA_AUDIO_TRANSITIONS with +faststart .m4a/.mp4 masters and 1:1 beat timing", () => {
  assert.equal(ALL_18_CUTSCENE_IDS.length, MEDIA_COUNTS.directedCutscenes);
  assert.equal(NATIVE_AUDIO_VIDEO_SCENES.size, MEDIA_COUNTS.nativeAudioCutscenes);

  for (const sid of ALL_18_CUTSCENE_IDS) {
    if (!FILM_CUTSCENE_IDS.includes(sid)) {
      // no film yet: in-engine staging with the scene's own voice lines, so no continuous master and no files
      assert.equal(NATIVE_AUDIO_VIDEO_SCENES.has(sid), false, `${sid} has no film, so no native master`);
      assert.equal(hasNativeCinemaAudio(sid), false);
      for (const rel of [`assets/audio/cutscenes/${sid}.m4a`, `assets/video/cutscenes/${sid}.mp4`]) {
        assert.ok(!fs.existsSync(path.join(ROOT_DIR, "public", rel)), `${rel} is shipped but ${sid} has no film`);
      }
      continue;
    }
    assert.equal(NATIVE_AUDIO_VIDEO_SCENES.has(sid), true, `Missing ${sid} in NATIVE_AUDIO_VIDEO_SCENES`);
    assert.equal(hasNativeCinemaAudio(sid), true);
    const trans = CINEMA_AUDIO_TRANSITIONS[sid];
    assert.ok(trans, `Missing CINEMA_AUDIO_TRANSITIONS[${sid}]`);
    assert.ok(trans.headFadeSec >= 0.18 && trans.headFadeSec <= 0.30, `${sid} headFadeSec out of [0.18, 0.30]`);
    assert.ok(trans.tailFadeSec >= 0.22 && trans.tailFadeSec <= 0.35, `${sid} tailFadeSec out of [0.22, 0.35]`);

    const m4aPath = path.join(ROOT_DIR, "public", "assets", "audio", "cutscenes", `${sid}.m4a`);
    const mp4Path = path.join(ROOT_DIR, "public", "assets", "video", "cutscenes", `${sid}.mp4`);
    assert.ok(fs.existsSync(m4aPath), `Missing cutscene master audio: ${m4aPath}`);
    assert.ok(fs.existsSync(mp4Path), `Missing cutscene video: ${mp4Path}`);

    for (const [label, binPath] of [["m4a", m4aPath], ["mp4", mp4Path]]) {
      const boxes = parseMp4TopBoxes(fs.readFileSync(binPath));
      assert.equal(boxes[0]?.type, "ftyp", `${sid}.${label} must start with ftyp`);
      const moov = boxes.find((b) => b.type === "moov");
      const mdat = boxes.find((b) => b.type === "mdat");
      assert.ok(moov && mdat && moov.offset < mdat.offset, `${sid}.${label} must be +faststart (moov < mdat)`);
    }
  }

  // Verify 1:1 beat offset alignment between compileCutsceneForUI and compileCutsceneBeatTimeline for every filmed scene
  for (const sid of ALL_18_CUTSCENE_IDS.filter((id) => FILM_CUTSCENE_IDS.includes(id))) {
    const tl = compileCutsceneBeatTimeline(sid);
    const ui = compileCutsceneForUI(CUTSCENES[sid]);
    assert.ok(ui.lines.every((l) => l.voiceId === null), `${sid} native scene lines must set voiceId=null`);
    const playableTlBeats = tl.beats.filter((b) => b.kind !== "roll_credits");
    assert.equal(ui.lines.length, playableTlBeats.length, `${sid} playable beat count mismatch`);
    for (let i = 0; i < ui.lines.length; i += 1) {
      if (playableTlBeats[i].kind === "diegetic_3d_choice") {
        assert.ok(Array.isArray(ui.lines[i].choices) && ui.lines[i].choices.length === 2);
      } else {
        assert.ok(
          Math.abs(ui.lines[i].durationSec - playableTlBeats[i].durationSec) <= 0.05,
          `${sid} beat ${i} UI dur ${ui.lines[i].durationSec} != timeline dur ${playableTlBeats[i].durationSec}`
        );
      }
    }
  }
});

/* -------------------------------------------------------------------------- */
/* 2. Clean Subtitles Across All 18 Scenes & SCENE_08C Hologram Parity        */
/* -------------------------------------------------------------------------- */

test("2. Pure-action/camera/fade beats render empty subtitles with zero titleCard leaks, while dialogue beats and SCENE_08C 'Another light, further up the coast...' render crisply", (t) => {
  const { uiRoot } = createMockDOM();
  const player = new CutscenePlayer({
    audio: {
      isMuted: false,
      masterVolume: 1,
      voVolume: 1,
      cutsceneMasterGain: { gain: { value: 1 } },
      startSceneMaster: () => true,
      syncSceneMasterToVideo: () => ({ action: "HOLD", driftMs: 0, rate: 1 }),
      stopSceneMaster: () => true,
      setVoiceDuckingActive() {},
      stopVoiceLine() {},
      playSFX() {},
    },
  });
  t.after(() => player.destroy());
  player.mount(uiRoot);

  // Pure-action scenes SCENE_03 and SCENE_07A must render "" on every beat
  for (const pureActionId of ["SCENE_03_THE_FLOOD", "SCENE_07A_TIDE_DOOR"]) {
    const comp = compileCutsceneForUI({ ...CUTSCENES[pureActionId], titleCard: "SHOULD_NEVER_LEAK" });
    player.playScene(comp);
    for (let b = 0; b < comp.lines.length; b += 1) {
      if (b > 0) player.advanceBeat();
      const subText = player.el.querySelector(".eb-subtitle-text")?.textContent ?? "";
      assert.equal(subText, "", `${pureActionId} beat ${b} must render empty subtitle ribbon, got "${subText}"`);
    }
  }

  // Opening action beats on 04C, 05, 05A, 05B, 06, 07B, 07C, 08A, 08B, 08C must render ""
  for (const sid of [
    "SCENE_04C_BLEACHED",
    "SCENE_05_THE_LENS",
    "SCENE_05A_ENDING_TEND",
    "SCENE_05B_BREAK_PHASE_2",
    "SCENE_06_ENDING_BREAK",
    "SCENE_07B_TALLYWIFE",
    "SCENE_07C_WINDLASS",
    "SCENE_08A_BELLMAN",
    "SCENE_08B_THE_ROOT",
    "SCENE_08C_DAWN_CAUSEWAY",
  ]) {
    const comp = compileCutsceneForUI(CUTSCENES[sid]);
    player.playScene(comp);
    const b0Text = player.el.querySelector(".eb-subtitle-text")?.textContent ?? "";
    assert.equal(b0Text, "", `${sid} action beat 0 must render empty subtitle, got "${b0Text}"`);
  }

  // SCENE_08C: Beat 0 "", Beat 1 the Cantor, Beat 2 Renn, Final Hologram Beat "Another light, further up the coast..."
  const c08c = compileCutsceneForUI(CUTSCENES.SCENE_08C_DAWN_CAUSEWAY);
  const sched08c = compileCinemaVideoBeatSchedule("SCENE_08C_DAWN_CAUSEWAY");
  assert.equal(sched08c.beats[sched08c.beats.length - 1].subtitle, "Another light, further up the coast...");

  player.playScene(c08c);
  assert.equal(player.el.querySelector(".eb-subtitle-text")?.textContent, "");
  player.advanceBeat();
  assert.match(player.el.querySelector(".eb-subtitle-text")?.textContent || "", /there is always another light/i);
  assert.match(player.el.querySelector(".eb-subtitle-skerrant")?.textContent || "", /skar-harr lum ve/i);
  player.advanceBeat();
  assert.match(player.el.querySelector(".eb-subtitle-text")?.textContent || "", /Then I'll walk/i);
  player.advanceBeat();
  assert.equal(player.el.querySelector(".eb-subtitle-text")?.textContent, "Another light, further up the coast...");
});

/* -------------------------------------------------------------------------- */
/* 3. SCENE_05 Interactive Choice Lock & Smooth 220ms Fade Into 05A / 05B     */
/* -------------------------------------------------------------------------- */

test("3. SCENE_05_THE_LENS locks onto [data-cutscene-choice-bar] on Beat 2 and vid.ended without auto-completing, and fades stopSceneMaster(0.22) on Join / Reclaim", async (t) => {
  const { doc, uiRoot } = createMockDOM();
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === "video") {
      el._enableVideoClockSync = true;
      el.duration = 11.25;
      el.readyState = 4;
    }
    return el;
  };

  const stopFadeCalls = [];
  const emittedActions = [];
  const player = new CutscenePlayer({
    audio: {
      isMuted: false,
      masterVolume: 1,
      voVolume: 1,
      cutsceneMasterGain: { gain: { value: 1 } },
      startSceneMaster: () => true,
      syncSceneMasterToVideo: () => ({ action: "HOLD", driftMs: 0, rate: 1 }),
      stopSceneMaster(fadeSec) {
        stopFadeCalls.push(fadeSec);
        return true;
      },
      setVoiceDuckingActive() {},
      stopVoiceLine() {},
      playSFX() {},
    },
    onAction: (act, payload) => emittedActions.push({ act, payload }),
  });
  t.after(() => player.destroy());
  player.mount(uiRoot);

  // Play compiled SCENE_05 and simulate <video> reaching end -> locks onto choice bar without firing CUTSCENE_COMPLETE!
  const compiled05 = compileCutsceneForUI(CUTSCENES.SCENE_05_THE_LENS);
  player.playScene(compiled05);
  stopFadeCalls.length = 0;
  emittedActions.length = 0;

  const vid = player.el.querySelector(".eb-cutscene-cinema-video");
  vid.currentTime = 11.25;
  vid.ended = true;
  vid.dispatchEvent({ type: "timeupdate" });
  vid.dispatchEvent({ type: "ended" });

  // Attempt Tap/Space advanceBeat() while choice bar is mounted -> must NOT skip past mandatory choice!
  player.advanceBeat();
  assert.equal(
    emittedActions.some((e) => e.act === "CUTSCENE_COMPLETE"),
    false,
    "SCENE_05 must NEVER auto-finish past [data-cutscene-choice-bar]"
  );

  const choiceBar = player.el.querySelector('[data-cutscene-choice-bar="true"]');
  assert.ok(choiceBar, "Expected [data-cutscene-choice-bar='true'] to stay mounted and visible");
  const tendBtn = choiceBar.querySelector('[data-cutscene-choice="CHOICE_TEND_LIGHT"]');
  const fightBtn = choiceBar.querySelector('[data-cutscene-choice="CHOICE_BREAK_LENS"]');
  assert.ok(tendBtn && fightBtn);
  assert.equal(tendBtn.textContent, "TEND THE LIGHT");
  assert.equal(fightBtn.textContent, "BREAK THE LENS");

  // Click "TEND THE LIGHT" -> fades stopSceneMaster(0.22) and emits LENS_CHOICE_TEND!
  stopFadeCalls.length = 0;
  tendBtn.dispatchEvent({ type: "click" });
  assert.ok(stopFadeCalls.some((f) => Math.abs(f - 0.22) < 1e-4), `Expected stopSceneMaster(0.22), got ${stopFadeCalls}`);
  assert.ok(emittedActions.some((e) => e.act === "LENS_CHOICE_TEND"));

  // Re-mount SCENE_05 and click "BREAK THE LENS" -> fades stopSceneMaster(0.22) and emits LENS_CHOICE_BREAK!
  player.playScene(CUTSCENES.SCENE_05_THE_LENS);
  player.advanceBeat();
  player.advanceBeat(); // Beat 2 choice bar
  stopFadeCalls.length = 0;
  emittedActions.length = 0;
  const fightBtn2 = player.el.querySelector('[data-cutscene-choice="CHOICE_BREAK_LENS"]');
  assert.ok(fightBtn2);
  fightBtn2.dispatchEvent({ type: "click" });
  assert.ok(stopFadeCalls.some((f) => Math.abs(f - 0.22) < 1e-4));
  assert.ok(emittedActions.some((e) => e.act === "LENS_CHOICE_BREAK"));
});

/* -------------------------------------------------------------------------- */
/* 4. NODE_10..18 Pre-Warms, Boss J/L-Cuts & Zero Duplicate VO w/ Director    */
/* -------------------------------------------------------------------------- */

test("4. NODE_10..NODE_18 pre-warm cutscene masters + boss tracks, preserve ambience zones, J-cut Bellman -> SCENE_08B -> the Cantor -> SCENE_08C -> Credits, and suppress duplicate CutsceneDirector VO", async (t) => {
  const { canvas, uiRoot } = createMockDOM();
  const storage = new Map();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(String(k), String(v)),
      removeItem: (k) => storage.delete(k),
      clear: () => storage.clear(),
    },
    rng: () => 0.4,
  });
  t.after(() => game.destroy());

  const prewarmedScenes = [];
  const prewarmedTracks = [];
  const musicCalls = [];
  const masterStarts = [];
  const singleLineVoCalls = [];

  game.audio.prewarmSceneMaster = async (id) => {
    prewarmedScenes.push(id);
    return { duration: 15 };
  };
  game.audio.prewarmMusicTrack = async (tid) => {
    prewarmedTracks.push(tid);
    return { duration: 20 };
  };
  const origPlayMusic = game.audio.playMusic.bind(game.audio);
  game.audio.playMusic = async (tid, opts = {}) => {
    musicCalls.push({ tid, opts });
    return origPlayMusic(tid, opts);
  };
  game.audio.startSceneMaster = (id, opts = {}) => {
    masterStarts.push({ id, opts });
    return true;
  };
  game.audio.playVoiceLine = async (voId) => {
    singleLineVoCalls.push(voId);
    return true;
  };

  await game.boot({ searchParams: "?skip_splash=1" });
  const director = CutsceneDirector.attachToGame(game);
  assert.ok(director);
  game.slot.prologueCompleted = true;
  game.slot.ebb = 2;

  // 1) NODE_10 & NODE_11 Lantern Room pre-warms + the Keeper SCENE_04A -> track_11 J-cut + astral_hall continuity
  await game.enterNode("NODE_10", { autoEngage: false, skipWalk: true });
  assert.ok(prewarmedScenes.includes("SCENE_04A_LANTERN_FIRST"));
  assert.ok(prewarmedTracks.includes("track_10") && prewarmedTracks.includes("track_11"));

  await game.enterNode("NODE_11", { autoEngage: false, skipWalk: true });
  assert.ok(prewarmedScenes.includes("SCENE_04C_BLEACHED"));
  assert.ok(prewarmedScenes.includes("SCENE_05_THE_LENS"));

  singleLineVoCalls.length = 0;
  game.ui.emit("ENGAGE_FOE", {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_04A_LANTERN_FIRST");
  assert.equal(game.audio.currentAmbienceZone, "astral_hall");
  for (let i = 0; i < 12; i += 1) game.stepFrame(FIXED_DT);
  assert.equal(singleLineVoCalls.length, 0, "Attached CutsceneDirector must not fire duplicate playVoiceLine during native cutscene");

  // Simulate SCENE_04A tail -> 260ms track_11 J-cut -> seamless the Keeper combat entry!
  const vid04a = game.ui.cutscenePlayer._videoEl;
  vid04a.duration = 20.833;
  vid04a.currentTime = 20.62;
  musicCalls.length = 0;
  game.ui.cutscenePlayer.stepClockSync(false);
  assert.equal(musicCalls.filter((m) => m.tid === "track_11").length, 1, "Expected 260ms track_11 J-cut at SCENE_04A tail");
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.phase, "COMBAT");
  assert.equal(musicCalls.filter((m) => m.tid === "track_11").length, 1, "track_11 must continue seamlessly into the Keeper duel without restart");

  // 2) NODE_14A Tide Door + Throat vaults NODE_15 (the Tallywife), NODE_16 (the Windlass), NODE_17 (the Briner) -> dungeon_braziers continuity
  game.slot.itemProgress.wpn_43.owned = true;
  game.slot.equipped.weapon = "wpn_43";
  await game.enterNode("NODE_14A", { autoEngage: false, skipWalk: true });
  assert.ok(prewarmedScenes.includes("SCENE_07A_TIDE_DOOR"));
  game.handleCollectWorldLoot("tide_door_14a", "tide_door");
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_07A_TIDE_DOOR");
  assert.equal(game.audio.currentAmbienceZone, "dungeon_braziers");
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 20));

  for (const [cellNode, expectedScene, expectedTrack] of [
    ["NODE_15", "SCENE_07B_TALLYWIFE", "track_06"],
    ["NODE_16", "SCENE_07C_WINDLASS", "track_08"],
    ["NODE_17", "SCENE_07D_BRINER", "track_08"],
  ]) {
    await game.enterNode(cellNode, { autoEngage: false, skipWalk: true });
    assert.ok(prewarmedScenes.includes(expectedScene), `${cellNode} must pre-warm ${expectedScene}`);
    assert.ok(prewarmedTracks.includes(expectedTrack), `${cellNode} must pre-warm ${expectedTrack}`);
    game.ui.emit("ENGAGE_FOE", {});
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(game.activeCutsceneCompiled?.id, expectedScene);
    assert.equal(game.audio.currentAmbienceZone, "dungeon_braziers");
    const vCell = game.ui.cutscenePlayer._videoEl;
    vCell.duration = 10.0;
    vCell.currentTime = 9.85;
    musicCalls.length = 0;
    game.ui.cutscenePlayer.stepClockSync(false);
    assert.equal(musicCalls.filter((m) => m.tid === expectedTrack).length, 1);
    game.ui.emit("CUTSCENE_COMPLETE", {});
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(game.phase, "COMBAT");
    assert.equal(musicCalls.filter((m) => m.tid === expectedTrack).length, 1, `${cellNode} boss track must continue seamlessly`);
    game.slot.throatBossesCleared[cellNode === "NODE_15" ? "tallywife" : cellNode === "NODE_16" ? "windlass" : "briner"] = true;
  }

  // 3) NODE_18 Root: SCENE_08A -> Bellman -> 220ms SCENE_08B J-cut -> the Cantor -> SCENE_08C -> Credits track_11!
  await game.enterNode("NODE_18", { autoEngage: false, skipWalk: true });
  assert.ok(prewarmedScenes.includes("SCENE_08A_BELLMAN"));
  assert.ok(prewarmedScenes.includes("SCENE_08B_THE_ROOT"));
  assert.ok(prewarmedScenes.includes("SCENE_08C_DAWN_CAUSEWAY"));

  game.ui.emit("ENGAGE_FOE", {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_08A_BELLMAN");
  assert.equal(game.audio.currentAmbienceZone, "astral_hall");
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.combatFSM.foe.id, "foe_28");

  // Slay Bellman -> fires 220ms SCENE_08B J-cut before spawning the Cantor!
  masterStarts.length = 0;
  game.combatFSM._enterBreakWindow("PARRY_BREAK", 3.0, 6);
  game.combatFSM.foe.hp = 5;
  game.combatFSM.handleIntent({ type: "SLASH_SWIPE", dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.advanceTime(2.90);
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_08B_THE_ROOT");
  assert.ok(
    masterStarts.some((s) => s.id === "SCENE_08B_THE_ROOT" && Math.abs((s.opts?.fadeInSec ?? 0) - 0.22) < 1e-3),
    "Expected 220ms SCENE_08B_THE_ROOT J-cut on Bellman defeat"
  );

  // Slay the Cantor -> SCENE_08C tail J-cuts track_11 -> Credits continues track_11 seamlessly with 0 restarts!
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.combatFSM.foe.id, "foe_08");
  game.combatFSM._enterBreakWindow("PARRY_BREAK", 3.0, 6);
  game.combatFSM.foe.hp = 5;
  game.combatFSM.handleIntent({ type: "SLASH_SWIPE", dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  game.advanceTime(2.90);
  await new Promise((r) => setTimeout(r, 20));
  await game.continueAfterVictoryModal();
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_08C_DAWN_CAUSEWAY");

  const vid08c = game.ui.cutscenePlayer._videoEl;
  vid08c.duration = 17.333;
  vid08c.currentTime = 17.12;
  musicCalls.length = 0;
  game.ui.cutscenePlayer.stepClockSync(false);
  assert.equal(musicCalls.filter((m) => m.tid === "track_11").length, 1, "Expected 260ms track_11 J-cut at SCENE_08C tail");
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);
  assert.equal(
    musicCalls.filter((m) => m.tid === "track_11").length,
    1,
    "playCredits must seamlessly continue pre-started track_11 without restarting"
  );
  assert.equal(singleLineVoCalls.length, 0);
});
