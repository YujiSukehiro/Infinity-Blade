/**
 * Infinity Blade v47 — Native Veo 3.1 Cinema Audio Unmute, Volume Sync & Autoplay/Track Fallback Suite
 * (`tests/test_cinema_native_audio_v47.mjs`)
 * Exclusive Owner: @poc-verifier
 */

import test from "node:test";
import assert from "node:assert/strict";

import { CUTSCENES } from "../public/js/data/dialogue_pangean.js";
import { compileCutsceneForUI } from "../public/js/main.js";
import {
  CANONICAL_CHAPTER_PLATES,
  CutscenePlayer,
  NATIVE_AUDIO_VIDEO_SCENES,
  hasNativeCinemaAudio,
} from "../public/js/ui/cutscene_player.js";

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
  const duckHistory = [];
  const audio = {
    isMuted: false,
    voVolume: 0.8,
    masterVolume: 0.75,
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
    setVoiceDuckingActive(active) {
      this.voiceDuckingActive = Boolean(active);
      duckHistory.push(this.voiceDuckingActive);
    },
    playSFX() {},
  };
  return { doc, root, audio, voCalls, duckHistory };
}

test("1. NATIVE_AUDIO_VIDEO_SCENES allowlist covers Prologue + Bloodline Vow and preserves muted default on remaining 15 scenes", () => {
  assert.deepEqual(
    [...NATIVE_AUDIO_VIDEO_SCENES],
    ["SCENE_01_PROLOGUE_INTRO", "SCENE_01_EXECUTION", "SCENE_02_BLOODLINE_VOW"]
  );
  assert.equal(hasNativeCinemaAudio("SCENE_01_PROLOGUE_INTRO"), true);
  assert.equal(hasNativeCinemaAudio("SCENE_01"), true);
  assert.equal(hasNativeCinemaAudio("SCENE_01_EXECUTION"), true);
  assert.equal(hasNativeCinemaAudio("SCENE_02_BLOODLINE_VOW"), true);
  assert.equal(hasNativeCinemaAudio("SCENE_VOW"), true);

  for (const sid of Object.keys(CANONICAL_CHAPTER_PLATES)) {
    const expected = NATIVE_AUDIO_VIDEO_SCENES.has(sid);
    assert.equal(hasNativeCinemaAudio(sid), expected, `Mismatch for ${sid}`);
  }
  assert.equal(hasNativeCinemaAudio({ id: "SCENE_04A_THRONE_CONFRONTATION_FIRST", hasNativeVideoAudio: true }), true);
  assert.equal(hasNativeCinemaAudio({ id: "SCENE_01_PROLOGUE_INTRO", hasNativeVideoAudio: false }), false);
});

test("2. Native Veo 3.1 scenes play unmuted synced to master*VO volume, duck background music, and suppress duplicate playVoiceLine", () => {
  const { root, audio, voCalls } = createTestEnv({ audioOpts: { voVolume: 0.8, masterVolume: 0.75 } });
  const player = new CutscenePlayer({ audio });
  player.mount(root);

  const prologueCompiled = compileCutsceneForUI(CUTSCENES.SCENE_01_PROLOGUE_INTRO);
  player.playScene(prologueCompiled);

  const vid = player.el.querySelector(".ib-cutscene-cinema-video");
  assert.ok(vid);
  assert.equal(vid.muted, false, "Prologue Veo 3.1 <video> must play unmuted when audio is unlocked");
  assert.equal(vid.defaultMuted, false);
  assert.ok(Math.abs(vid.volume - 0.6) < 1e-4, `Expected volume 0.8 * 0.75 = 0.6, got ${vid.volume}`);
  assert.equal(player.isNativeVideoAudioActive(), true);
  assert.equal(audio.voiceDuckingActive, true, "Background WebAudio music must duck under native Veo 3.1 cinema audio");
  assert.equal(voCalls.length, 0, "Duplicate WebAudio playVoiceLine must be suppressed when native video audio is active");

  // Advancing to Beat 2 keeps native <video> audio active and still suppresses duplicate WebAudio VO
  player.advanceBeat();
  assert.equal(player.isNativeVideoAudioActive(), true);
  assert.equal(vid.muted, false);
  assert.equal(voCalls.length, 0);
  assert.equal(audio.voiceDuckingActive, true);

  // Non-native scene (e.g. SCENE_04A) plays muted <video> and triggers normal WebAudio playVoiceLine
  const throneCompiled = compileCutsceneForUI(CUTSCENES.SCENE_04A_THRONE_CONFRONTATION_FIRST);
  player.playScene(throneCompiled);
  const throneVid = player.el.querySelector(".ib-cutscene-cinema-video");
  assert.equal(throneVid.muted, true);
  assert.equal(player.isNativeVideoAudioActive(), false);
  assert.ok(voCalls.length >= 1, "Non-native scene must invoke audio.playVoiceLine normally");

  player.hide();
  assert.equal(audio.voiceDuckingActive, false);
  player.destroy();
});

test("3. Automatic fallback to vid.muted=true + audio.playVoiceLine when iOS autoplay rejects unmuted <video> or MP4 has 0 audio tracks", async () => {
  // Case A: iOS Safari blocks unmuted <video>.play() before user gesture -> falls back to muted play + WebAudio VO
  const envBlocked = createTestEnv({ rejectUnmutedPlay: true });
  const playerBlocked = new CutscenePlayer({ audio: envBlocked.audio });
  playerBlocked.mount(envBlocked.root);

  playerBlocked.playScene({
    id: "SCENE_01_PROLOGUE_INTRO",
    lines: [{ voiceId: "vo_01_raidriar_sacrifice", speaker: "Raidriar", pangean: "Test", english: "Test", durationSec: 3.0 }],
  });
  const vidBlocked = playerBlocked.el.querySelector(".ib-cutscene-cinema-video");
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(vidBlocked.playCalls.length, 2, "Expected initial unmuted play() attempt followed by muted retry");
  assert.equal(vidBlocked.playCalls[0].muted, false);
  assert.equal(vidBlocked.playCalls[1].muted, true);
  assert.equal(vidBlocked.muted, true);
  assert.equal(playerBlocked.isNativeVideoAudioActive(), false);
  assert.equal(envBlocked.voCalls.length, 1, "Fallback on voiced Beat 0 must immediately fire WebAudio playVoiceLine");

  // Also verify fallback on unvoiced crane/action Beat 0 (SCENE_01_EXECUTION) releases ducking cleanly, then plays first voiced beat
  const execCompiled = compileCutsceneForUI(CUTSCENES.SCENE_01_EXECUTION);
  playerBlocked.playScene(execCompiled);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(envBlocked.audio.voiceDuckingActive, false);
  while (
    playerBlocked.lineIndex < execCompiled.lines.length - 1 &&
    !execCompiled.lines[playerBlocked.lineIndex]?.voiceId
  ) {
    playerBlocked.advanceBeat();
  }
  assert.equal(envBlocked.voCalls.length, 2, "Advancing to first voiced beat after fallback must play WebAudio VO");
  playerBlocked.destroy();

  // Case B: Safari/WebKit loadedmetadata reports audioTracks.length === 0 (video-only MP4) -> falls back to WebAudio VO
  const envSilentTrack = createTestEnv();
  const playerSilentTrack = new CutscenePlayer({ audio: envSilentTrack.audio });
  playerSilentTrack.mount(envSilentTrack.root);
  const vowCompiled = compileCutsceneForUI(CUTSCENES.SCENE_02_BLOODLINE_VOW);
  playerSilentTrack.playScene(vowCompiled);
  const vidVow = playerSilentTrack.el.querySelector(".ib-cutscene-cinema-video");
  assert.equal(vidVow.muted, false);
  assert.equal(envSilentTrack.voCalls.length, 0);

  vidVow.audioTracks = [];
  vidVow.dispatch("loadedmetadata");
  assert.equal(vidVow.muted, true);
  assert.equal(playerSilentTrack.isNativeVideoAudioActive(), false);
  while (
    playerSilentTrack.lineIndex < vowCompiled.lines.length - 1 &&
    !vowCompiled.lines[playerSilentTrack.lineIndex]?.voiceId
  ) {
    playerSilentTrack.advanceBeat();
  }
  assert.equal(envSilentTrack.voCalls.length, 1, "0-audio-track MP4 must fall back to WebAudio VO on voiced beat");
  playerSilentTrack.destroy();

  // Case C: Muted mixer (`audio.isMuted = true`) keeps <video> muted from frame 0 and runs normal VO path
  const envMuted = createTestEnv({ audioOpts: { isMuted: true } });
  const playerMuted = new CutscenePlayer({ audio: envMuted.audio });
  playerMuted.mount(envMuted.root);
  playerMuted.playScene(vowCompiled);
  const vidMuted = playerMuted.el.querySelector(".ib-cutscene-cinema-video");
  assert.equal(vidMuted.muted, true);
  assert.equal(playerMuted.isNativeVideoAudioActive(), false);
  playerMuted.destroy();
});

test("4. Native Veo 3.1 subtitles show the spoken English lines; fallback restores the WebAudio VO subtitle", async () => {
  const findSubtitle = (player) => player.el.querySelector(".ib-subtitle-text")?.textContent ?? null;

  const env = createTestEnv();
  const player = new CutscenePlayer({ audio: env.audio });
  player.mount(env.root);
  const execCompiled = compileCutsceneForUI(CUTSCENES.SCENE_01_EXECUTION);
  player.playScene(execCompiled);
  assert.equal(player.isNativeVideoAudioActive(), true);
  assert.equal(findSubtitle(player), "");
  player.advanceBeat();
  assert.equal(findSubtitle(player), "Raidriar: Enough! Leave him to me!");
  player.advanceBeat();
  assert.equal(findSubtitle(player), "Raidriar: Brave... yet foolish.");
  player.advanceBeat();
  assert.equal(findSubtitle(player), "Ausar: My son... avenge us!");

  // Simulate a 0-audio-track MP4: fallback must re-render with the original VO subtitle
  const vid = player.el.querySelector(".ib-cutscene-cinema-video");
  vid.audioTracks = [];
  vid.dispatch("loadedmetadata");
  const original = execCompiled.lines[3];
  assert.equal(findSubtitle(player), original.english || original.pangean);
  player.destroy();

  const envVow = createTestEnv();
  const vowPlayer = new CutscenePlayer({ audio: envVow.audio });
  vowPlayer.mount(envVow.root);
  vowPlayer.playScene(compileCutsceneForUI(CUTSCENES.SCENE_02_BLOODLINE_VOW));
  vowPlayer.advanceBeat();
  vowPlayer.advanceBeat();
  assert.equal(findSubtitle(vowPlayer), "Siris: Father... I will avenge you.");
  vowPlayer.destroy();
});
