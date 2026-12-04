/**
 * Ebbsworn v47 — Native Veo 3.1 Cinema Audio Unmute, Volume Sync & Autoplay/Track Fallback Suite
 * (`tests/test_cinema_native_audio_v47.mjs`)
 * Exclusive Owner: @poc-verifier
 */

import test from "node:test";
import assert from "node:assert/strict";

import { CUTSCENES } from "../public/js/data/dialogue_skerrant.js";
import { compileCutsceneForUI } from "../public/js/main.js";
import {
  CANONICAL_CHAPTER_PLATES,
  CutscenePlayer,
  NATIVE_AUDIO_VIDEO_SCENES,
  hasNativeCinemaAudio,
} from "../public/js/ui/cutscene_player.js";
import { MEDIA_COUNTS, MEDIA_REGISTRY_JSON } from './helpers/media_counts.mjs';

// Data-driven: which scenes have a film comes from the registry (a finished master installs one); a scene without a
// film plays as in-engine staging. The native-film checks run on the prologue when it is filmed, else on the first
// filmed story scene.
const REG = MEDIA_REGISTRY_JSON.cutscenes;
const isNative = (id) => Boolean(REG[id]?.video?.nativeAudio);
const NATIVE_SCENE = isNative("SCENE_01_FALSE_LIGHT") ? "SCENE_01_FALSE_LIGHT"
  : MEDIA_REGISTRY_JSON.cutsceneOrder.find((id) => isNative(id));
const subtitleText = (row) => (row?.e ? (row.s ? `${row.s}: ${row.e}` : row.e) : "");

class MockMediaNode {
  constructor(tag, doc, { rejectUnmutedPlay = false } = {}) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this._className = "";
    this.textContent = "";
    this.title = "";
    this.src = "";
    this.currentTime = 0;
    this.playbackRate = 1;
    this.muted = false;
    this.defaultMuted = false;
    this.volume = 1;
    this.playsInline = false;
    this.preload = "";
    this.readyState = 3;
    this.error = null;
    this.playCalls = [];
    this.pauseCalls = 0;
    this._rejectUnmutedPlay = rejectUnmutedPlay;
    this.classList = {
      add: (...cls) => {
        const s = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => s.add(c));
        this._className = [...s].join(" ");
      },
      remove: (...cls) => {
        const s = new Set(this._className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => s.delete(c));
        this._className = [...s].join(" ");
      },
      toggle: (c, force) => {
        const next = force !== undefined ? Boolean(force) : !this.classList.contains(c);
        if (next) this.classList.add(c);
        else this.classList.remove(c);
        return next;
      },
      contains: (c) => this._className.split(/\s+/).filter(Boolean).includes(c),
    };
  }
  get className() {
    return this._className;
  }
  set className(v) {
    this._className = String(v || "");
  }
  set innerHTML(html) {
    this._rawHtml = String(html || "");
    this.children = [];
    if (this._rawHtml.includes("data-skip-hold-fill")) {
      const sp = new MockMediaNode("span", this.ownerDocument);
      sp.setAttribute("data-skip-hold-fill", "true");
      this.appendChild(sp);
    }
  }
  get innerHTML() {
    return this._rawHtml || "";
  }
  setAttribute(k, v) {
    this.attributes.set(k, String(v));
  }
  getAttribute(k) {
    return this.attributes.has(k) ? this.attributes.get(k) : null;
  }
  removeAttribute(k) {
    this.attributes.delete(k);
    if (k === "src") this.src = "";
  }
  appendChild(ch) {
    ch.parentNode = this;
    this.children.push(ch);
    return ch;
  }
  append(...nodes) {
    nodes.forEach((n) => this.appendChild(n));
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, evt = {}) {
    const e = { stopPropagation() {}, preventDefault() {}, ...evt };
    for (const fn of this.listeners.get(type) || []) fn(e);
  }
  play() {
    this.playCalls.push({ muted: this.muted, volume: this.volume, currentTime: this.currentTime });
    if (this._rejectUnmutedPlay && !this.muted) {
      return Promise.reject(new Error("NotAllowedError: play() can only be initiated by a user gesture"));
    }
    return Promise.resolve();
  }
  pause() {
    this.pauseCalls += 1;
  }
  load() {}
  querySelector(sel) {
    const match = (n) => {
      if (sel.startsWith(".")) return n.classList.contains(sel.slice(1));
      if (sel.startsWith("[") && sel.endsWith("]")) {
        const body = sel.slice(1, -1);
        const [attr, rawVal] = body.split("=");
        if (!n.attributes.has(attr)) return false;
        if (rawVal === undefined) return true;
        return n.getAttribute(attr) === rawVal.replace(/^["']|["']$/g, "");
      }
      return n.tagName.toLowerCase() === sel.toLowerCase();
    };
    const stack = [...this.children];
    while (stack.length > 0) {
      const cur = stack.shift();
      if (match(cur)) return cur;
      stack.unshift(...cur.children);
    }
    return null;
  }
}

function createTestEnv({ rejectUnmutedPlay = false, audioOpts = {} } = {}) {
  const doc = {
    defaultView: { addEventListener() {}, removeEventListener() {} },
    createElement(tag) {
      return new MockMediaNode(tag, doc, { rejectUnmutedPlay: tag === "video" && rejectUnmutedPlay });
    },
  };
  const root = doc.createElement("div");
  const voCalls = [];
  const masterStarts = [];
  const masterSyncs = [];
  const duckHistory = [];
  const cutsceneMasterGain = { gain: { value: 1 } };
  const audio = {
    isMuted: false,
    voVolume: 0.8,
    masterVolume: 0.75,
    cutsceneMasterGain,
    activeVoiceLineId: null,
    voiceDuckingActive: false,
    ...audioOpts,
    playVoiceLine(id, opts) {
      voCalls.push({ id, opts });
      this.activeVoiceLineId = id;
      this.setVoiceDuckingActive(true);
    },
    stopVoiceLine() {
      this.activeVoiceLineId = null;
      this.setVoiceDuckingActive(false);
    },
    startSceneMaster(sceneId, opts) {
      masterStarts.push({ sceneId, opts });
      this.setVoiceDuckingActive(true);
      return true;
    },
    syncSceneMasterToVideo(sec, opts) {
      masterSyncs.push({ sec, opts });
      return { action: opts?.forceReanchor ? "REANCHORED" : "HOLD", driftMs: 0, rate: opts?.playbackSpeed ?? 1 };
    },
    stopSceneMaster() {
      return true;
    },
    setVoiceDuckingActive(active) {
      this.voiceDuckingActive = Boolean(active);
      duckHistory.push(this.voiceDuckingActive);
    },
    playSFX() {},
  };
  return { doc, root, audio, voCalls, masterStarts, masterSyncs, duckHistory };
}

test("1. NATIVE_AUDIO_VIDEO_SCENES allowlist covers all 18 canonical cutscenes and honors explicit hasNativeVideoAudio overrides", () => {
  assert.equal(NATIVE_AUDIO_VIDEO_SCENES.size, MEDIA_COUNTS.nativeAudioCutscenes);
  assert.deepEqual([...NATIVE_AUDIO_VIDEO_SCENES].sort(), Object.keys(CANONICAL_CHAPTER_PLATES).filter(isNative).sort());
  assert.equal(hasNativeCinemaAudio("SCENE_01_FALSE_LIGHT"), isNative("SCENE_01_FALSE_LIGHT"));
  assert.equal(hasNativeCinemaAudio("SCENE_01"), isNative("SCENE_01_FALSE_LIGHT"));
  assert.equal(hasNativeCinemaAudio("SCENE_01B_BOARDING"), isNative("SCENE_01B_BOARDING"));
  assert.equal(hasNativeCinemaAudio("SCENE_02_FIRST_EBB"), isNative("SCENE_02_FIRST_EBB"));
  assert.equal(hasNativeCinemaAudio("SCENE_VOW"), isNative("SCENE_02_FIRST_EBB"));
  assert.equal(hasNativeCinemaAudio("SCENE_04_THRONE_CONFRONTATION"), true);
  assert.equal(hasNativeCinemaAudio("SCENE_08C"), true);

  for (const sid of Object.keys(CANONICAL_CHAPTER_PLATES)) {
    assert.equal(hasNativeCinemaAudio(sid), isNative(sid), `native master audio for ${sid} follows the registry`);
    if (REG[sid].video === null) assert.equal(hasNativeCinemaAudio({ id: sid, hasNativeVideoAudio: false }), false);
  }
  assert.equal(hasNativeCinemaAudio("CUSTOM_INLINE_SCENE"), false);
  assert.equal(hasNativeCinemaAudio({ id: "CUSTOM_INLINE_SCENE", hasNativeVideoAudio: true }), true);
  assert.equal(hasNativeCinemaAudio({ id: "SCENE_01_FALSE_LIGHT", hasNativeVideoAudio: false }), false);
});

test("2. Native scenes keep <video> muted, route continuous master audio via cutsceneMasterGain, duck background music, and suppress duplicate playVoiceLine", () => {
  const { root, audio, voCalls, masterStarts, masterSyncs } = createTestEnv({
    audioOpts: { voVolume: 0.8, masterVolume: 0.75 },
  });
  const player = new CutscenePlayer({ audio });
  player.mount(root);

  const prologueCompiled = compileCutsceneForUI(CUTSCENES[NATIVE_SCENE]);
  player.playScene(prologueCompiled);

  const vid = player.el.querySelector(".eb-cutscene-cinema-video");
  assert.ok(vid);
  assert.equal(vid.muted, true, "Prologue Veo 3.1 <video> must stay muted while WebAudio sceneMaster drives continuous audio");
  assert.equal(vid.defaultMuted, true);
  assert.ok(
    Math.abs(audio.cutsceneMasterGain.gain.value - 0.6) < 1e-4,
    `Expected cutsceneMasterGain 0.8 * 0.75 = 0.6, got ${audio.cutsceneMasterGain.gain.value}`
  );
  assert.equal(player.isNativeVideoAudioActive(), true);
  assert.equal(masterStarts.length, 1);
  assert.equal(masterStarts[0].sceneId, NATIVE_SCENE);
  assert.equal(audio.voiceDuckingActive, true, "Background WebAudio music must duck under continuous cinema master");
  assert.equal(voCalls.length, 0, "Duplicate single-line playVoiceLine must be suppressed when native scene master is active");

  // Advancing to Beat 2 keeps <video> muted, re-anchors sceneMaster to beatStartOffsets[1], and suppresses single-line VO
  player.advanceBeat();
  assert.equal(player.isNativeVideoAudioActive(), true);
  assert.equal(vid.muted, true);
  assert.equal(voCalls.length, 0);
  assert.ok(masterSyncs.some((s) => s.opts?.forceReanchor === true && Math.abs(s.sec - REG[NATIVE_SCENE].shots[0].durationSec) < 0.01));
  assert.equal(audio.voiceDuckingActive, true);

  // Explicit opt-out (`hasNativeVideoAudio: false`) plays muted <video> and triggers normal WebAudio playVoiceLine
  const throneOptOut = compileCutsceneForUI({
    ...CUTSCENES.SCENE_04A_LANTERN_FIRST,
    hasNativeVideoAudio: false,
  });
  player.playScene(throneOptOut);
  const throneVid = player.el.querySelector(".eb-cutscene-cinema-video");
  assert.equal(throneVid.muted, true);
  assert.equal(player.isNativeVideoAudioActive(), false);
  // 04A's cut opens on a silent establishing beat; the Keeper's first line is beat 2
  player.advanceBeat();
  assert.ok(voCalls.length >= 1, "Opt-out non-native scene must invoke audio.playVoiceLine normally");

  player.hide();
  assert.equal(audio.voiceDuckingActive, false);
  player.destroy();
});

test("3. Always-muted <video> never triggers NotAllowedError or transient audioTracks.length===0 fallback, and avoids half-baked single-line VO", async () => {
  // Case A: Browser configured to reject unmuted <video>.play() succeeds on try 1 because <video> is always muted!
  const envBlocked = createTestEnv({ rejectUnmutedPlay: true });
  const playerBlocked = new CutscenePlayer({ audio: envBlocked.audio });
  playerBlocked.mount(envBlocked.root);

  const introCompiled = compileCutsceneForUI(CUTSCENES[NATIVE_SCENE]);
  playerBlocked.playScene(introCompiled);
  const vidBlocked = playerBlocked.el.querySelector(".eb-cutscene-cinema-video");
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(vidBlocked.playCalls.length, 1, "Muted <video> must play cleanly on the first attempt with zero NotAllowedError retry");
  assert.equal(vidBlocked.playCalls[0].muted, true);
  assert.equal(vidBlocked.muted, true);
  assert.equal(playerBlocked.isNativeVideoAudioActive(), true);
  assert.equal(envBlocked.voCalls.length, 0, "Must NEVER degrade into broken single-line playVoiceLine fallback");
  playerBlocked.destroy();

  // Case B: Safari/WebKit transient loadedmetadata audioTracks.length === 0 does NOT kill WebAudio sceneMaster!
  const envSilentTrack = createTestEnv();
  const playerSilentTrack = new CutscenePlayer({ audio: envSilentTrack.audio });
  playerSilentTrack.mount(envSilentTrack.root);
  const vowCompiled = compileCutsceneForUI(CUTSCENES[NATIVE_SCENE]);
  playerSilentTrack.playScene(vowCompiled);
  const vidVow = playerSilentTrack.el.querySelector(".eb-cutscene-cinema-video");
  vidVow.audioTracks = [];
  vidVow.dispatch("loadedmetadata");
  assert.equal(vidVow.muted, true);
  assert.equal(playerSilentTrack.isNativeVideoAudioActive(), true, "WebAudio sceneMaster stays active regardless of WebKit audioTracks race");
  assert.equal(envSilentTrack.voCalls.length, 0);
  playerSilentTrack.destroy();

  // Case C: Muted mixer (`audio.isMuted = true`) suppresses sceneMaster cleanly while keeping <video> muted
  const envMuted = createTestEnv({ audioOpts: { isMuted: true } });
  const playerMuted = new CutscenePlayer({ audio: envMuted.audio });
  playerMuted.mount(envMuted.root);
  playerMuted.playScene(vowCompiled);
  const vidMuted = playerMuted.el.querySelector(".eb-cutscene-cinema-video");
  assert.equal(vidMuted.muted, true);
  assert.equal(playerMuted.isNativeVideoAudioActive(), false);
  assert.equal(envMuted.masterStarts.length, 0);
  playerMuted.destroy();
});

test("4. VEO_CINEMA_SUBTITLES render unconditionally across all beats (even when muted or after loadedmetadata) with zero null title-card leaks", () => {
  const findSubtitle = (player) => player.el.querySelector(".eb-subtitle-text")?.textContent ?? null;
  // Every beat shows exactly its subtitle: the film's rows (from the master's beats.json) when the scene is filmed,
  // the staged lines' own text (English, else the cant line under its speaker) when it plays in-engine. Muting never hides them.
  for (const sid of ["SCENE_01B_BOARDING", "SCENE_02_FIRST_EBB"]) {
    const env = createTestEnv({ audioOpts: { isMuted: true } });
    const player = new CutscenePlayer({ audio: env.audio });
    player.mount(env.root);
    const compiled = compileCutsceneForUI(CUTSCENES[sid]);
    player.playScene(compiled);
    assert.equal(player.isNativeVideoAudioActive(), false);
    const filmed = REG[sid].video !== null;
    const expected = filmed
      ? REG[sid].shots.map((row) => subtitleText(row.subtitle))
      : player.activeScene.lines.map((l) => l.english || l.skerrant || "");
    assert.equal(expected.length, player.activeScene.lines.length);
    assert.ok(expected.some(Boolean), `${sid} carries its spoken lines as subtitles`);
    assert.equal(findSubtitle(player), expected[0], `${sid} beat 0 (never a title-card leak)`);
    for (let i = 1; i < expected.length; i += 1) {
      player.advanceBeat();
      assert.equal(findSubtitle(player), expected[i], `${sid} beat ${i}`);
    }
    const vid = player.el.querySelector(".eb-cutscene-cinema-video");
    assert.equal(Boolean(vid), filmed, `${sid}: a <video> exactly when the scene has a film`);
    if (vid) {
      vid.audioTracks = [];
      vid.dispatch("loadedmetadata");
      assert.equal(findSubtitle(player), expected[expected.length - 1], "VEO_CINEMA_SUBTITLES must never vanish on loadedmetadata or mute");
    }
    player.destroy();
  }
});
