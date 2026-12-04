/**
 * Ebbsworn v49 — Phase A WebAudio Clock-Slaved Cutscene Sync, Gesture Gate,
 * Zero-Dead-Air Tutorial Transitions & SW Hot 206 Range Cache Suite
 * (`tests/test_phase_a_cinema_sync_v49.mjs`)
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { CUTSCENES, VOICE_LINES } from "../public/js/data/dialogue_skerrant.js";
import { MEDIA_REGISTRY_JSON, FILM_CUTSCENE_IDS } from "./helpers/media_counts.mjs";
import { compileCinemaVideoBeatSchedule } from "../public/js/game/cutscene_director.js";
import {
  CINEMA_AUDIO_TRANSITIONS,
  CutscenePlayer,
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
  buildVeoAlignedLines,
} from "../public/js/ui/cutscene_player.js";
import { SCENE_CLOCK_SYNC_SPEC, WebAudioMixer } from "../public/js/audio/webaudio_mixer.js";
import { EbbGame, compileCutsceneForUI } from "../public/js/main.js";
import { FIXED_DT } from "../public/js/combat/combat_fsm.js";
import { DIR, DIR_VECTORS } from "../public/js/combat/gestures.js";
import { UI_SCREENS } from "../public/js/ui/ui_manager.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function createFakeAudioContext(initialState = "running") {
  const createdSources = [];
  const createdGains = [];
  const makeParam = (initVal = 1) => ({
    value: initVal,
    curves: [],
    ramps: [],
    cancelScheduledValues() {},
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v, t) {
      this.value = v;
      this.ramps.push({ v, t });
    },
    exponentialRampToValueAtTime(v, t) {
      this.value = v;
      this.ramps.push({ v, t });
    },
    setTargetAtTime(v) {
      this.value = v;
    },
    setValueCurveAtTime(curve, startTime, duration) {
      this.value = curve[curve.length - 1];
      this.curves.push({ curve: Float32Array.from(curve), startTime, duration });
    },
  });

  const listeners = new Map();
  const ctx = {
    state: initialState,
    currentTime: 0,
    sampleRate: 44100,
    destination: {},
    createdSources,
    createdGains,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    async resume() {
      this.state = "running";
      for (const fn of listeners.get("statechange") || []) fn();
    },
    createGain() {
      const g = { gain: makeParam(1), connect() {}, disconnect() {} };
      createdGains.push(g);
      return g;
    },
    createBiquadFilter() {
      return { type: "lowpass", frequency: makeParam(20000), Q: makeParam(0.707), connect() {}, disconnect() {} };
    },
    createStereoPanner() {
      return { pan: makeParam(0), connect() {}, disconnect() {} };
    },
    createBuffer(channels, length, sampleRate) {
      const chs = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData: (i) => chs[i],
      };
    },
    createBufferSource() {
      const src = {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        onended: null,
        startedAt: null,
        offsetSec: 0,
        stoppedAt: null,
        connect() {},
        disconnect() {},
        start(when = 0, offset = 0) {
          this.startedAt = when;
          this.offsetSec = offset;
        },
        stop(when = 0) {
          this.stoppedAt = when;
        },
      };
      createdSources.push(src);
      return src;
    },
    createOscillator() {
      return {
        type: "sine",
        frequency: makeParam(110),
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    },
    async decodeAudioData(ab) {
      const dur = ab?._mockDurationSec ?? 34.875;
      return { duration: dur, sampleRate: 44100, numberOfChannels: 2 };
    },
  };
  return ctx;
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
  const rafQueue = [];
  let rafSeq = 0;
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
    dispatchKeyDown(code, key = code === "Space" ? " " : code) {
      for (const fn of winListeners.get("keydown") || []) {
        fn({ code, key, preventDefault() {}, stopPropagation() {} });
      }
    },
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((x) => x.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    flushNextAnimationFrame() {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) item.cb(Date.now());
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
/* 1. Canonical Phase A Beat Schedule & Zero Single-Line Remap Corruption     */
/* -------------------------------------------------------------------------- */

test("1. Canonical Phase A beat durations, offsets & VEO_CINEMA_SUBTITLES match 1:1 with zero voicedIdx->targetVoIdx corruption", () => {
  // Data-driven from the media registry (rows written by `ingest.py --masters` from each master's beats.json), so a
  // re-cut opening scene needs no edit here. A scene without a film plays as in-engine staging.
  for (const sid of ["SCENE_01_FALSE_LIGHT", "SCENE_01B_BOARDING", "SCENE_02_FIRST_EBB"]) {
    const row = MEDIA_REGISTRY_JSON.cutscenes[sid];
    const uiComp = compileCutsceneForUI(CUTSCENES[sid], { yearsLater: 20, ebb: 1 });
    const sched = compileCinemaVideoBeatSchedule(sid);
    if (row.video === null) {
      assert.equal(VEO_CINEMA_BEAT_DURATIONS[sid], undefined, `${sid} has no film, so no film-timed beats`);
      assert.equal(VEO_CINEMA_VIDEO_DURATIONS[sid], undefined);
      assert.equal(VEO_CINEMA_SUBTITLES[sid], undefined);
      // in-engine: the staged beats keep their own voice lines (played through playVoiceLine) and subtitles
      const voiced = CUTSCENES[sid].beats.filter((b) => b.kind === "dialogue" && b.voiceLineId).map((b) => b.voiceLineId);
      assert.deepEqual(uiComp.lines.filter((l) => l.voiceId).map((l) => l.voiceId), voiced, `${sid} keeps its voice lines`);
      for (const l of uiComp.lines.filter((x) => x.voiceId)) {
        assert.ok(l.english || l.skerrant, `${sid} voiced line ${l.voiceId} needs a subtitle`);
        assert.ok(l.durationSec >= VOICE_LINES[l.voiceId].durationSec, `${sid} ${l.voiceId} line shorter than its voice`);
      }
      assert.equal(sched.beats.length, uiComp.lines.length);
      continue;
    }
    const durs = row.shots.map((x) => x.durationSec);
    assert.deepEqual(VEO_CINEMA_BEAT_DURATIONS[sid], durs);
    assert.equal(VEO_CINEMA_VIDEO_DURATIONS[sid], row.video.durationSec);
    assert.deepEqual(VEO_CINEMA_SUBTITLES[sid], row.shots.map((x) => x.subtitle));
    assert.ok(Math.abs(durs.reduce((a, b) => a + b, 0) - row.video.durationSec) <= 0.15, `${sid} beats cover the film`);
    let acc = 0;
    const offsets = durs.map((d) => { const o = acc; acc += d; return o; });
    sched.beatStartOffsetsSec.forEach((o, i) => assert.ok(Math.abs(o - offsets[i]) <= 0.001, `${sid} beat ${i} offset`));
    assert.ok(sched.beats.every((b) => b.voiceLineId === null), "Native scene beats must never inherit single-line voiceLineId");
    assert.ok(uiComp.lines.every((l) => l.voiceId === null), `${sid} UI lines must have voiceId=null`);
    const aligned = buildVeoAlignedLines(CUTSCENES[sid].beats, sid, false);
    assert.equal(aligned.length, durs.length);
  }
});

/* -------------------------------------------------------------------------- */
/* 2. WebAudioMixer Scene Master Loader (.m4a + .mp4 Fallback) & 60 Hz Servo  */
/* -------------------------------------------------------------------------- */

test("2. WebAudioMixer loads .m4a (with .mp4 fallback), trims [0.97..1.03]*speed for 8-35ms drift, equal-power re-anchors >35ms/seek/2x, and cleans up one-shot track_01", async () => {
  const mixer = new WebAudioMixer({ musicVolume: 0.75, sfxVolume: 0.9, voVolume: 1.0 });
  const fakeCtx = createFakeAudioContext("running");
  mixer.ctx = fakeCtx;
  mixer.masterGain = fakeCtx.createGain();
  mixer.musicFilter = fakeCtx.createBiquadFilter();
  mixer.musicGain = fakeCtx.createGain();
  mixer.ambienceGain = fakeCtx.createGain();
  mixer.voGain = fakeCtx.createGain();
  mixer.cutsceneMasterGain = fakeCtx.createGain();

  const requestedUrls = [];
  mixer._loadBuffer = async (relUrl) => {
    requestedUrls.push(relUrl);
    if (relUrl === "assets/audio/cutscenes/SCENE_MISSING_M4A.m4a") return null;
    if (relUrl === "assets/video/cutscenes/SCENE_MISSING_M4A.mp4") return { duration: 15.375 };
    return { duration: 34.875 };
  };

  // Primary .m4a path
  const bufPrimary = await mixer.loadSceneMasterBuffer("SCENE_01_FALSE_LIGHT");
  assert.equal(bufPrimary.duration, 34.875);
  assert.equal(mixer.sceneMasterTelemetry.sourceBySceneId.SCENE_01_FALSE_LIGHT, "m4a");

  // Fallback .mp4 decode path if .m4a not staged
  const bufFallback = await mixer.loadSceneMasterBuffer("SCENE_MISSING_M4A");
  assert.equal(bufFallback.duration, 15.375);
  assert.equal(mixer.sceneMasterTelemetry.sourceBySceneId.SCENE_MISSING_M4A, "mp4");

  // Start & test 60 Hz drift controller across hold / trim / re-anchor / 2x
  assert.equal(mixer.startSceneMaster("SCENE_01_FALSE_LIGHT", { offsetSec: 0, playbackRate: 1, fadeInSec: 0.18 }), true);

  // 1) Deadband (|drift| = 4 ms <= 8 ms) -> HOLD at 1.0x
  fakeCtx.currentTime = 1.004;
  const holdRes = mixer.syncSceneMasterToVideo(1.0, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true });
  assert.equal(holdRes.action, "HOLD");
  assert.ok(Math.abs(holdRes.rate - 1.0) < 1e-6);

  // 2) Soft proportional trim (drift = +24 ms in (8ms, 35ms]) -> TRIM within [0.97, 1.03] converging |drift| -> 0!
  fakeCtx.currentTime = 2.024;
  const trimRes = mixer.syncSceneMasterToVideo(2.0, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true });
  assert.equal(trimRes.action, "TRIM");
  assert.ok(trimRes.rate >= SCENE_CLOCK_SYNC_SPEC.trimMin && trimRes.rate < 1.0, `Expected slow-down trim in [0.97, 1.0), got ${trimRes.rate}`);

  // Step 40 frames at 60 Hz after a 28 ms perturbation: verify drift converges and stays <= 35 ms!
  let simVideoSec = 5.0;
  fakeCtx.currentTime = 5.0;
  mixer.syncSceneMasterToVideo(simVideoSec, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true, forceReanchor: true });
  fakeCtx.currentTime += 0.028; // +28 ms audio clock jump
  let maxObservedDriftMs = 0;
  for (let f = 0; f < 45; f += 1) {
    simVideoSec += FIXED_DT;
    fakeCtx.currentTime += FIXED_DT;
    const step = mixer.syncSceneMasterToVideo(simVideoSec, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true });
    maxObservedDriftMs = Math.max(maxObservedDriftMs, Math.abs(step.driftMs ?? 0));
  }
  const finalDriftSec = Math.abs(mixer.getSceneMasterPositionSec() - simVideoSec);
  assert.ok(maxObservedDriftMs <= 35.0, `Expected max |drift| <= 35 ms, got ${maxObservedDriftMs} ms`);
  assert.ok(finalDriftSec <= 0.010, `Expected converged |drift| <= 10 ms, got ${(finalDriftSec * 1000).toFixed(2)} ms`);

  // 3) Sustained >35 ms drift (2 consecutive frames) -> 15 ms equal-power crossfade REANCHORED!
  fakeCtx.currentTime += 0.090;
  const pend = mixer.syncSceneMasterToVideo(simVideoSec, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true });
  assert.equal(pend.action, "DRIFT_PENDING");
  const reanc = mixer.syncSceneMasterToVideo(simVideoSec, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 1, isPlaying: true });
  assert.equal(reanc.action, "REANCHORED");
  assert.ok(Math.abs(mixer.getSceneMasterPositionSec() - simVideoSec) < 1e-4);
  assert.ok(
    fakeCtx.createdGains.some((g) => g.gain.curves.some((c) => Math.abs(c.duration - 0.015) < 1e-6)),
    "Expected 15 ms equal-power setValueCurveAtTime crossfade on re-anchor"
  );

  // 4) 2x playback speed toggle -> immediate REANCHORED at rate = 2.0
  const speed2Res = mixer.syncSceneMasterToVideo(simVideoSec, { sceneId: "SCENE_01_FALSE_LIGHT", playbackSpeed: 2, isPlaying: true });
  assert.equal(speed2Res.action, "REANCHORED");
  assert.equal(speed2Res.rate, 2);

  // 5) One-shot track_01 onended clears currentTrackId so subsequent playMusic('track_01') restarts cleanly
  await mixer.playMusic("track_01", { fadeSec: 0.1 });
  assert.equal(mixer.currentTrackId, "track_01");
  const track01Node = mixer.musicState?.nodes?.[0];
  assert.equal(typeof track01Node?.onended, "function");
  track01Node.onended();
  assert.equal(mixer.currentTrackId, null, "Ended non-looping track_01 must clear currentTrackId");
});

/* -------------------------------------------------------------------------- */
/* 3. Accessible Gesture Gate + readyState>=3 Barrier + Zero Overlap          */
/* -------------------------------------------------------------------------- */

test("3. CutscenePlayer shows accessible [data-cutscene-gesture-gate] only when audio.ctx.state !== 'running', waits for readyState >= 3 + buffer, and starts on same rAF", async (t) => {
  // the prologue when it has a film, else the first filmed story scene (the gate is about native film playback)
  const GATE_SCENE = FILM_CUTSCENE_IDS.includes("SCENE_01_FALSE_LIGHT") ? "SCENE_01_FALSE_LIGHT"
    : MEDIA_REGISTRY_JSON.cutsceneOrder.find((id) => MEDIA_REGISTRY_JSON.cutscenes[id].video?.nativeAudio);
  const { doc, mockWin, uiRoot } = createMockDOM(932, 430);
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === "video") {
      el._enableVideoClockSync = true;
      el.readyState = 1; // Buffering initially!
      el.paused = true;
      el.duration = 34.875;
    }
    return el;
  };

  const fakeCtx = createFakeAudioContext("suspended");
  const mixer = new WebAudioMixer();
  mixer.ctx = fakeCtx;
  mixer.masterGain = fakeCtx.createGain();
  mixer.cutsceneMasterGain = fakeCtx.createGain();
  mixer._loadBuffer = async () => ({ duration: 34.875 });

  const player = new CutscenePlayer({ audio: mixer });
  t.after(() => player.destroy());
  player.mount(uiRoot);
  player.playScene(compileCutsceneForUI(CUTSCENES[GATE_SCENE]));

  const gateBtn = player.el.querySelector('[data-cutscene-gesture-gate="true"]');
  assert.ok(gateBtn, "Expected [data-cutscene-gesture-gate] when audio.ctx.state === 'suspended'");
  assert.equal(gateBtn.type, "button");
  assert.ok((gateBtn.getAttribute("aria-label") || "").length > 10);
  assert.equal(mixer.isSceneMasterPlaying(GATE_SCENE), false, "Must not start audio before gesture + readyState >= 3");

  // Verify 0 px^2 layout overlap against chapter plate (top-left), top notch (top-center), HUD bar (top-right), and subtitle ribbon (bottom-center)
  // Gate button sits centered at (466, 215) ~260x40 => y in [195, 235]; top chrome is y <= 92, bottom subtitle is y >= 340!
  const gateBox = { x0: 466 - 135, y0: 215 - 22, x1: 466 + 135, y1: 215 + 22 };
  const chromeBoxes = [
    { label: "chapterPlate", x0: 16, y0: 10, x1: 388, y1: 86 },
    { label: "topNotch", x0: 446, y0: 0, x1: 486, y1: 32 },
    { label: "hudBar", x0: 548, y0: 10, x1: 916, y1: 50 },
    { label: "subtitleRibbon", x0: 136, y0: 346, x1: 796, y1: 422 },
  ];
  for (const b of chromeBoxes) {
    const ox = Math.max(0, Math.min(gateBox.x1, b.x1) - Math.max(gateBox.x0, b.x0));
    const oy = Math.max(0, Math.min(gateBox.y1, b.y1) - Math.max(gateBox.y0, b.y0));
    assert.equal(ox * oy, 0, `Gesture gate overlaps ${b.label} by ${ox * oy} px^2`);
  }

  // Click gesture gate while video is still at readyState = 1 -> unlocks ctx, removes gate, STILL waits for readyState >= 3!
  gateBtn.dispatchEvent({ type: "click" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fakeCtx.state, "running");
  assert.equal(player.el.querySelector('[data-cutscene-gesture-gate="true"]'), null);
  assert.equal(mixer.isSceneMasterPlaying(GATE_SCENE), false, "Must wait for vid.readyState >= 3 before starting master");

  // Promote video to readyState = 4 and fire canplay -> starts video + sceneMaster on the exact same rAF tick!
  const vid = player.el.querySelector(".eb-cutscene-cinema-video");
  vid.readyState = 4;
  vid.dispatchEvent({ type: "canplay" });
  await new Promise((r) => setTimeout(r, 15));
  mockWin.flushNextAnimationFrame();

  assert.equal(vid.paused, false);
  assert.equal(vid.muted, true);
  assert.equal(mixer.isSceneMasterPlaying(GATE_SCENE), true);
  player.destroy();
});

/* -------------------------------------------------------------------------- */
/* 4. Seamless Tutorial Transitions, J/L-Cuts & skipWalk:false on NODE_01     */
/* -------------------------------------------------------------------------- */

test("4. Full Tutorial arc pre-warms masters, suppresses duplicate track_01, fires 34.625s track_10 J-cut, holds 0.80s disarm w/ +0.60s Execution J-cut, and walks onto NODE_01 bridge", async () => {
  // Data-driven: each opening scene either has a film (registry `video`, from a finished master) or plays as
  // in-engine staging; the film-only hand-offs (master prewarm, tail J-cuts, audio J-cut) are checked only for films.
  const filmed = (id) => FILM_CUTSCENE_IDS.includes(id);
  const reg = MEDIA_REGISTRY_JSON.cutscenes;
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
    rng: () => 0.35,
  });

  const prewarmedScenes = [];
  const prewarmedTracks = [];
  const musicCalls = [];
  const masterStarts = [];

  game.audio.prewarmSceneMaster = async (id) => {
    prewarmedScenes.push(id);
    return { duration: VEO_CINEMA_VIDEO_DURATIONS[id] || 10 };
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

  await game.boot({ searchParams: "?skip_splash=1" });
  musicCalls.length = 0;

  game.ui.emit("START_CAMPAIGN", {});
  await new Promise((r) => setTimeout(r, 35));

  assert.equal(game.phase, "CUTSCENE");
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_01_FALSE_LIGHT");
  assert.equal(prewarmedScenes.includes("SCENE_01_FALSE_LIGHT"), filmed("SCENE_01_FALSE_LIGHT"), "only a film has a master to prewarm");
  assert.ok(prewarmedTracks.includes("track_10"));
  assert.equal(Boolean(game.ui.cutscenePlayer._videoEl), filmed("SCENE_01_FALSE_LIGHT"), "in-engine scenes mount no <video>");
  if (filmed("SCENE_01_FALSE_LIGHT")) {
    assert.equal(
      musicCalls.some((m) => m.tid === "track_01"),
      false,
      "Native cinema SCENE_01_FALSE_LIGHT must NOT start duplicate track_01 background score"
    );
  } else {
    // in-engine staging has no master track: it scores itself with the scene's own music
    assert.ok(musicCalls.some((m) => m.tid === CUTSCENES.SCENE_01_FALSE_LIGHT.musicTrack), "in-engine prologue plays its musicTrack");
  }
  if (filmed("SCENE_01_FALSE_LIGHT")) {
    assert.equal(game.audio.currentAmbienceZone, "astral_hall", "NODE_00 Prologue film must preserve astral_hall room-tone");
  } else {
    assert.ok(game.audio.currentAmbienceZone, "in-engine prologue keeps the arena's room tone");
  }

  // Verify beat advance & 2x playback speed lock cutsceneElapsedSec
  game.ui.cutscenePlayer.setPlaybackSpeed(2);
  assert.equal(game._cutscenePlaybackSpeed, 2);
  game.ui.cutscenePlayer.advanceBeat();
  const beat1At = filmed("SCENE_01_FALSE_LIGHT") ? reg.SCENE_01_FALSE_LIGHT.shots[0].durationSec : game.ui.cutscenePlayer.beatStartOffsets[1];
  assert.ok(beat1At > 0 && Math.abs(game.cutsceneElapsedSec - beat1At) < 0.01, "CUTSCENE_BEAT_ADVANCE must sync main.js cutsceneElapsedSec");

  if (filmed("SCENE_01_FALSE_LIGHT")) {
    // Simulate the film reaching its tail -> 250ms track_10 J-cut fires BEFORE CUTSCENE_COMPLETE!
    const introVid = game.ui.cutscenePlayer._videoEl;
    const filmSec = reg.SCENE_01_FALSE_LIGHT.video.durationSec;
    introVid.duration = filmSec;
    introVid.currentTime = filmSec - 0.245;
    game.ui.cutscenePlayer.stepClockSync(false);
    assert.ok(
      musicCalls.some((m) => m.tid === "track_10" && Math.abs((m.opts?.fadeSec ?? 0) - 0.25) < 1e-3),
      "Expected 250ms track_10 J-cut at the film's tail"
    );
  }
  assert.equal(CINEMA_AUDIO_TRANSITIONS.SCENE_01_FALSE_LIGHT.tailFadeSec, 0.28);

  // Finish Prologue Intro -> Seamless handoff into NODE_00 Combat (track_10 continues without restart!)
  const musicCountAfterJCut = musicCalls.filter((m) => m.tid === "track_10").length;
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, "COMBAT");
  if (filmed("SCENE_01_FALSE_LIGHT")) {
    assert.equal(
      musicCalls.filter((m) => m.tid === "track_10").length,
      musicCountAfterJCut,
      "track_10 started during J-cut must continue seamlessly into NODE_00 combat with zero re-trigger"
    );
  }

  // Trigger Phase-2 Enrage -> pre-warms SCENE_01B_BOARDING + track_02
  game._forcePlayablePrologueEnrage = true;
  game.combatFSM._enterBreakWindow("PARRY_BREAK", 3.0, 5);
  game.combatFSM.handleIntent({ type: "SLASH_SWIPE", dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: "SLASH_SWIPE", dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(game.combatFSM.prologueEnrageActive, true);
  assert.equal(prewarmedScenes.includes("SCENE_01B_BOARDING"), filmed("SCENE_01B_BOARDING"));
  assert.ok(prewarmedTracks.includes("track_02"));

  // Trigger Disarm Climax -> _prologueDisarmPendingSec = 0.80s, +0.60s fires 200ms J-cut into SCENE_01B_BOARDING!
  game.combatFSM._triggerPrologueDisarmClimax("UNSTOPPABLE_DISARM_CLEAVE");
  assert.ok(Math.abs(game._prologueDisarmPendingSec - 0.80) < 1e-6);

  masterStarts.length = 0;
  for (let i = 0; i < 38; i += 1) game.stepFrame(FIXED_DT); // ~0.633s elapsed -> remaining <= 0.20s!
  assert.equal(game.phase, "COMBAT", "At +0.63s post-disarm, Combat HUD is still finishing its 0.80s read");
  assert.equal(
    masterStarts.some((s) => s.id === "SCENE_01B_BOARDING" && Math.abs((s.opts?.fadeInSec ?? 0) - 0.20) < 1e-3),
    Boolean(reg.SCENE_01B_BOARDING.video?.nativeAudio),
    "200ms SCENE_01B_BOARDING audio J-cut at +0.60s post-disarm when (and only when) it has a film master"
  );

  for (let i = 0; i < 15; i += 1) game.stepFrame(FIXED_DT); // Finish remaining 0.20s -> enters SCENE_01B_BOARDING!
  assert.equal(game.phase, "CUTSCENE");
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_01B_BOARDING");

  // Complete Execution -> Ebb 1 Card (450ms track_02 + garrow_wind, background pre-warm of SCENE_02_FIRST_EBB + track_05)
  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);
  assert.ok(musicCalls.some((m) => m.tid === "track_02" && Math.abs((m.opts?.fadeSec ?? 0) - 0.45) < 1e-3));
  assert.equal(prewarmedScenes.includes("SCENE_02_FIRST_EBB"), filmed("SCENE_02_FIRST_EBB"));
  assert.ok(prewarmedTracks.includes("track_05"));

  // Complete Card -> SCENE_02_FIRST_EBB -> NODE_01 Exploration with skipWalk: false!
  game.ui.emit("EBB_CARD_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.activeCutsceneCompiled?.id, "SCENE_02_FIRST_EBB");

  game.ui.emit("CUTSCENE_COMPLETE", {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, "EXPLORATION");
  assert.equal(game.slot.currentNodeId, "NODE_01");
  assert.equal(game.renderer.camera.isWalkingRail, true, "NODE_01 entry after Ebb Vow must use skipWalk: false");
  assert.equal(game.renderer.camera.railProgress, 0);
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 5. Service Worker (`public/sw.js`) 12s Hot 206 Range Cache & Cold Stream   */
/* -------------------------------------------------------------------------- */

test("5. sw.js serves consecutive HTTP 206 Range probes from 1-entry 12s hot ArrayBuffer cache (1 decode copy) and passes cold Range straight through", async () => {
  const swCode = fs.readFileSync(path.join(ROOT_DIR, "public", "sw.js"), "utf8");
  let fetchHandler = null;
  let fakeNowMs = 1_000_000;
  let arrayBufferReads = 0;
  let networkFetches = [];

  const fullVideoBytes = new Uint8Array(4096);
  for (let i = 0; i < fullVideoBytes.length; i += 1) fullVideoBytes[i] = i & 0xff;

  const cachedStore = new Map();
  const putCachedVideo = (urlStr) => {
    cachedStore.set(urlStr, {
      status: 200,
      ok: true,
      headers: new Headers({ "Content-Type": "video/mp4" }),
      clone() {
        return this;
      },
      async arrayBuffer() {
        arrayBufferReads += 1;
        return fullVideoBytes.buffer.slice(0);
      },
    });
  };
  putCachedVideo("https://ib.test/assets/video/cutscenes/SCENE_01_FALSE_LIGHT.mp4");

  const sandbox = {
    URL,
    Headers,
    Response,
    Request,
    AbortController,
    ArrayBuffer,
    Uint8Array,
    Date: { now: () => fakeNowMs },
    setTimeout,
    clearTimeout,
    indexedDB: null,
    caches: {
      async open() {
        return {
          async match(k) {
            const key = typeof k === "string" ? k : k?.url;
            return cachedStore.get(key) || null;
          },
          async put(k, resp) {
            const key = typeof k === "string" ? k : k?.url;
            cachedStore.set(key, resp);
          },
        };
      },
      async keys() {
        return [];
      },
    },
    fetch: async (reqOrUrl) => {
      const url = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
      const range = typeof reqOrUrl === "object" ? reqOrUrl.headers?.get?.("range") : null;
      networkFetches.push({ url, range });
      if (range) {
        return new Response(fullVideoBytes.slice(0, 256), {
          status: 206,
          headers: {
            "Content-Type": "video/mp4",
            "Content-Range": `bytes 0-255/${fullVideoBytes.byteLength}`,
          },
        });
      }
      return new Response(fullVideoBytes, { status: 200, headers: { "Content-Type": "video/mp4" } });
    },
    self: null,
  };
  sandbox.self = {
    location: new URL("https://ib.test/sw.js"),
    registration: { scope: "https://ib.test/" },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    addEventListener(type, fn) {
      if (type === "fetch") fetchHandler = fn;
    },
  };

  vm.runInNewContext(swCode, sandbox);
  assert.equal(typeof fetchHandler, "function");

  const dispatchRange = async (urlStr, rangeStr) => {
    let respPromise = null;
    const req = new Request(urlStr, { headers: { Range: rangeStr } });
    fetchHandler({
      request: req,
      respondWith(p) {
        respPromise = p;
      },
      waitUntil() {},
    });
    return respPromise;
  };

  // 5 consecutive WebKit Range probes within 12s -> only 1 fullResponse.arrayBuffer() read!
  for (const [start, end] of [[0, 63], [64, 511], [512, 1023], [1024, 2047], [2048, 4095]]) {
    const r = await dispatchRange("https://ib.test/assets/video/cutscenes/SCENE_01_FALSE_LIGHT.mp4", `bytes=${start}-${end}`);
    assert.equal(r.status, 206);
    assert.equal(r.headers.get("Content-Range"), `bytes ${start}-${end}/4096`);
    const slice = new Uint8Array(await r.arrayBuffer());
    assert.equal(slice.byteLength, end - start + 1);
    assert.equal(slice[0], start & 0xff);
  }
  assert.equal(arrayBufferReads, 1, "5 sequential Range probes within 12s TTL must read cached ArrayBuffer only once");

  // Advance clock past 12s TTL -> refreshes hot entry cleanly
  fakeNowMs += 13_000;
  const rAfterTtl = await dispatchRange("https://ib.test/assets/video/cutscenes/SCENE_01_FALSE_LIGHT.mp4", "bytes=0-31");
  assert.equal(rAfterTtl.status, 206);
  assert.equal(arrayBufferReads, 2);

  // Cold uncached Range request -> passes Range straight through to fetch(req) (206) without blocking on full download first!
  networkFetches = [];
  const rCold = await dispatchRange("https://ib.test/assets/video/cutscenes/SCENE_01B_BOARDING.mp4", "bytes=0-255");
  assert.equal(rCold.status, 206);
  assert.equal(networkFetches[0]?.range, "bytes=0-255", "First network fetch on cold Range request must preserve Range header");
});
