/**
 * Infinity Blade (2010, v1.0-v1.4) — Polyphonic WebAudio Combat, Music & VO Mixer
 * Canonical Spec: docs/research/05_visuals_ui_audio_and_references.md (Section 6)
 *
 * Features:
 * - Exclusive 11-track Josh Aker IB1 music cue mapping (assets/audio/music/track_01..11.m4a)
 * - 33 combat, magic, novelty weapon, loot & UI SFX cues (assets/audio/sfx/<cue>.m4a)
 * - Pangean spoken dialogue VO bus (assets/audio/vo/<line_id>.m4a)
 * - Real-time 650 Hz 2nd-order low-pass filter + -6 dB ducking on Music during 0.12x Slow-Mo Magic
 * - StereoPannerNode (-0.85..+0.85) swipe/swing directional panning + pitch variance
 * - Zero-crash procedural WebAudio synthesis fallback when .m4a files are still building or offline
 * - Headless Node-safe (graceful mockable state when AudioContext is unavailable)
 */

export const IB1_MUSIC_TRACKS = Object.freeze({
  track_01: { id: "track_01", title: "Father, I Will Avenge You", bpm: 72, loop: false, url: "assets/audio/music/track_01.m4a", baseHz: 73.42 },
  track_02: { id: "track_02", title: "Bloodlines", bpm: 66, loop: true, url: "assets/audio/music/track_02.m4a", baseHz: 73.42 },
  track_03: { id: "track_03", title: "Guardian of the Gate", bpm: 118, loop: true, url: "assets/audio/music/track_03.m4a", baseHz: 82.41 },
  track_04: { id: "track_04", title: "Iron and Blood", bpm: 126, loop: true, url: "assets/audio/music/track_04.m4a", baseHz: 65.41 },
  track_05: { id: "track_05", title: "Citadel", bpm: 60, loop: true, url: "assets/audio/music/track_05.m4a", baseHz: 110.0 },
  track_06: { id: "track_06", title: "The Blade Master", bpm: 134, loop: true, url: "assets/audio/music/track_06.m4a", baseHz: 92.50 },
  track_07: { id: "track_07", title: "Dungeon", bpm: 56, loop: true, url: "assets/audio/music/track_07.m4a", baseHz: 55.00 },
  track_08: { id: "track_08", title: "The Deathless Kings", bpm: 122, loop: true, url: "assets/audio/music/track_08.m4a", baseHz: 73.42 },
  track_09: { id: "track_09", title: "The Tower", bpm: 68, loop: true, url: "assets/audio/music/track_09.m4a", baseHz: 110.0 },
  track_10: { id: "track_10", title: "Dark Knight", bpm: 128, loop: true, url: "assets/audio/music/track_10.m4a", baseHz: 98.00 },
  track_11: { id: "track_11", title: "They'll Be Coming for You Now", bpm: 130, loop: true, url: "assets/audio/music/track_11.m4a", baseHz: 73.42 },
});

export const IB1_SFX_MANIFEST = Object.freeze({
  slash_whoosh: { pitchVar: 0.08, priority: 0.85, kind: "whoosh" },
  titan_whoosh_light: { pitchVar: 0.06, priority: 0.88, kind: "whoosh_light" },
  titan_whoosh_heavy: { pitchVar: 0.05, priority: 0.90, kind: "whoosh_heavy" },
  parry_clang: { pitchVar: 0.07, priority: 1.00, kind: "parry" },
  parry_break_chord: { pitchVar: 0.02, priority: 1.00, kind: "break_chord" },
  clash_lock_tick: { pitchVar: 0.04, priority: 1.00, kind: "clash" },
  shield_block_thud: { pitchVar: 0.06, priority: 0.92, kind: "block" },
  shield_shatter: { pitchVar: 0.00, priority: 1.00, kind: "shatter" },
  dodge_evade: { pitchVar: 0.05, priority: 0.85, kind: "dodge" },
  hit_flesh_armor: { pitchVar: 0.08, priority: 0.90, kind: "hit" },
  hit_huge: { pitchVar: 0.03, priority: 1.00, kind: "finisher_1" },
  hit_mega: { pitchVar: 0.03, priority: 1.00, kind: "finisher_2" },
  hit_ultra: { pitchVar: 0.02, priority: 1.00, kind: "finisher_3" },
  stab_pierce: { pitchVar: 0.04, priority: 0.98, kind: "stab" },
  super_ready: { pitchVar: 0.00, priority: 0.88, kind: "chime_high" },
  super_burst: { pitchVar: 0.00, priority: 1.00, kind: "super_burst" },
  magic_ready: { pitchVar: 0.00, priority: 0.86, kind: "chime_magic" },
  magic_canvas_hum: { pitchVar: 0.02, priority: 0.85, kind: "magic_hum" },
  magic_cast_fire: { pitchVar: 0.03, priority: 0.98, kind: "cast_fire" },
  magic_cast_ice: { pitchVar: 0.03, priority: 0.98, kind: "cast_ice" },
  magic_cast_shock: { pitchVar: 0.03, priority: 0.98, kind: "cast_shock" },
  magic_cast_poison: { pitchVar: 0.03, priority: 0.98, kind: "cast_poison" },
  magic_cast_light: { pitchVar: 0.03, priority: 0.98, kind: "cast_light" },
  magic_cast_dark: { pitchVar: 0.03, priority: 0.98, kind: "cast_dark" },
  magic_cast_heal: { pitchVar: 0.03, priority: 0.98, kind: "cast_heal" },
  magic_cast_shield: { pitchVar: 0.03, priority: 0.98, kind: "cast_shield" },
  magic_fizzle: { pitchVar: 0.00, priority: 0.75, kind: "fizzle" },
  infinity_blade_swing: { pitchVar: 0.05, priority: 0.90, kind: "ib_plasma" },
  balloon_of_war_squeak: { pitchVar: 0.10, priority: 0.88, kind: "balloon" },
  lady_finger_clack: { pitchVar: 0.08, priority: 0.88, kind: "bone_clack" },
  touch_of_death_chime: { pitchVar: 0.04, priority: 0.88, kind: "dark_whisper" },
  loot_gold: { pitchVar: 0.04, priority: 0.80, kind: "gold" },
  loot_chest: { pitchVar: 0.02, priority: 0.85, kind: "chest" },
  loot_potion: { pitchVar: 0.03, priority: 0.82, kind: "potion" },
  ui_tap: { pitchVar: 0.03, priority: 0.82, kind: "ui_tap" },
  ui_equip: { pitchVar: 0.03, priority: 0.85, kind: "ui_equip" },
  ui_mastered: { pitchVar: 0.00, priority: 0.96, kind: "mastered" },
});

/**
 * Resolves the canonical IB1 Josh Aker track (track_01..track_11) for any Castle Node or Combat Duel.
 */
export function resolveIB1MusicTrack({ screen = "EXPLORATION", nodeId = "NODE_01", titanId = null, rigClass = null } = {}) {
  if (screen === "TITLE" || screen === "BLOODLINE_CARD") return "track_02";
  if (screen === "PROLOGUE_VOW") return "track_01";
  if (screen === "CREDITS") return "track_11";

  if (screen === "COMBAT" || screen === "ARENA_PVP") {
    if (titanId === "titan_07" || titanId === "titan_08") return "track_11"; // Raidriar or Archarin
    if (titanId === "titan_17" || nodeId === "NODE_00" || nodeId === "NODE_10") return "track_10"; // Dark Knight
    if (["titan_18", "titan_21", "titan_25", "titan_28"].includes(titanId)) return "track_08"; // Deathless Kings & Zero Mech
    if (rigClass === "RIG_C_DUAL" || titanId === "titan_02" || screen === "ARENA_PVP") return "track_06"; // Blade Master
    if (nodeId === "NODE_01") return "track_03"; // Guardian of the Gate
    return "track_04"; // Iron and Blood
  }

  // Non-combat Exploration stems
  if (nodeId === "NODE_10" || nodeId === "NODE_11") return "track_09"; // The Tower
  if (nodeId && /^NODE_1[2-8]/.test(nodeId)) return "track_07"; // Dungeon & Subterranean cells
  return "track_05"; // Citadel upper & exterior
}

export class WebAudioMixer {
  constructor(options = {}) {
    this.basePath = options.basePath ?? "";
    this.maxVoices = options.maxVoices ?? 24;
    this.musicVolume = clamp01(options.musicVolume ?? 0.75);
    this.sfxVolume = clamp01(options.sfxVolume ?? 0.90);
    this.voVolume = clamp01(options.voVolume ?? 1.00);

    this.ctx = null;
    this.unlocked = false;
    this.slowMoDucked = false;
    this.currentTrackId = null;

    this.bufferCache = new Map();
    this.failedUrls = new Set();
    this.activeVoices = [];
    this.musicState = null;

    this._initContextIfBrowser();
  }

  _initContextIfBrowser() {
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;
      this.masterGain.connect(this.ctx.destination);

      // Music Bus with 650 Hz Slow-Mo LPF Ducking
      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = "lowpass";
      this.musicFilter.frequency.value = 20000;
      this.musicFilter.Q.value = 0.707;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.voGain = this.ctx.createGain();
      this.voGain.gain.value = this.voVolume;
      this.voGain.connect(this.masterGain);
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Must be bound to first touchstart/pointerdown/keydown on iOS Safari PWA.
   */
  async unlockAudio() {
    if (!this.ctx) {
      this.unlocked = true;
      return true;
    }
    if (this.ctx.state === "suspended") {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore until next user gesture
      }
    }
    this.unlocked = this.ctx.state === "running";
    return this.unlocked;
  }

  setMusicVolume(vol) {
    this.musicVolume = clamp01(vol);
    if (this.ctx && this.musicGain) {
      const duckScalar = this.slowMoDucked ? 0.50 : 1.0;
      this.musicGain.gain.setTargetAtTime(this.musicVolume * duckScalar, this.ctx.currentTime, 0.04);
    }
  }

  setSFXVolume(vol) {
    this.sfxVolume = clamp01(vol);
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.03);
    }
  }

  /**
   * Applies authentic IB1 650 Hz 2nd-order low-pass filter & -6 dB duck during 0.12x Slow-Mo Magic.
   */
  setSlowMoDucking(active, transitionSec = 0.12) {
    this.slowMoDucked = Boolean(active);
    if (!this.ctx || !this.musicFilter || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const targetHz = this.slowMoDucked ? 650 : 20000;
    const targetGain = this.musicVolume * (this.slowMoDucked ? 0.50 : 1.0);
    this.musicFilter.frequency.cancelScheduledValues(now);
    this.musicFilter.frequency.setTargetAtTime(targetHz, now, Math.max(0.02, transitionSec * 0.4));
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(targetGain, now, Math.max(0.02, transitionSec * 0.4));
  }

  async _loadBuffer(relUrl) {
    const url = this.basePath ? `${this.basePath.replace(/\/$/, "")}/${relUrl}` : relUrl;
    if (this.bufferCache.has(url)) return this.bufferCache.get(url);
    if (this.failedUrls.has(url) || !this.ctx || typeof globalThis.fetch !== "function") return null;
    try {
      const resp = await fetch(url);
      if (!resp.ok) {
        this.failedUrls.add(url);
        return null;
      }
      const arr = await resp.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      this.bufferCache.set(url, buf);
      return buf;
    } catch {
      this.failedUrls.add(url);
      return null;
    }
  }

  /**
   * Crossfades cleanly into one of the 11 canonical IB1 Josh Aker tracks.
   */
  async playMusic(trackId, { fadeSec = 0.80 } = {}) {
    const spec = IB1_MUSIC_TRACKS[trackId];
    if (!spec) return false;
    if (this.currentTrackId === trackId && this.musicState) return true;

    this.stopMusic(fadeSec);
    this.currentTrackId = trackId;
    if (!this.ctx) return true;

    const buffer = await this._loadBuffer(spec.url);
    if (this.currentTrackId !== trackId) return false; // Superseded during async fetch

    const now = this.ctx.currentTime;
    const trackGain = this.ctx.createGain();
    trackGain.gain.setValueAtTime(0.0001, now);
    trackGain.gain.linearRampToValueAtTime(1.0, now + Math.max(0.05, fadeSec));
    trackGain.connect(this.musicFilter);

    if (buffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = spec.loop;
      src.connect(trackGain);
      src.start(now);
      this.musicState = { trackId, gain: trackGain, nodes: [src] };
    } else {
      // Musical cello/cathedral fifth drone fallback when .m4a is not yet built on disk
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const droneFilter = this.ctx.createBiquadFilter();
      osc1.type = "sawtooth";
      osc2.type = "triangle";
      osc1.frequency.value = spec.baseHz;
      osc2.frequency.value = spec.baseHz * 1.498; // Open fifth
      droneFilter.type = "lowpass";
      droneFilter.frequency.value = spec.bpm >= 110 ? 340 : 210;
      const subGain = this.ctx.createGain();
      subGain.gain.value = 0.12;
      osc1.connect(droneFilter);
      osc2.connect(droneFilter);
      droneFilter.connect(subGain);
      subGain.connect(trackGain);
      osc1.start(now);
      osc2.start(now);
      this.musicState = { trackId, gain: trackGain, nodes: [osc1, osc2] };
    }
    return true;
  }

  stopMusic(fadeSec = 0.50) {
    if (!this.musicState) {
      this.currentTrackId = null;
      return;
    }
    const prev = this.musicState;
    this.musicState = null;
    this.currentTrackId = null;
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    try {
      prev.gain.gain.cancelScheduledValues(now);
      prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
      prev.gain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.04, fadeSec));
      setTimeout(() => {
        for (const n of prev.nodes) {
          try { n.stop(); n.disconnect(); } catch {}
        }
        try { prev.gain.disconnect(); } catch {}
      }, Math.ceil(fadeSec * 1000) + 60);
    } catch {}
  }

  /**
   * Plays a combat, magic, weapon, or UI SFX cue with stereo swipe panning & pitch jitter.
   * @param {string} cueId - Key in IB1_SFX_MANIFEST
   * @param {object} opts - { pan (-1..+1), volume (0..1), pitchScale (number), weaponId (string) }
   */
  async playSFX(cueId, opts = {}) {
    // Novelty weapon override support (02_items_equipment_and_magic.md & 05 Sec 6.2)
    let resolvedCue = cueId;
    if (cueId === "slash_whoosh" || cueId === "hit_flesh_armor") {
      if (opts.weaponId === "wpn_43") resolvedCue = "infinity_blade_swing";
      else if (opts.weaponId === "wpn_30") resolvedCue = "balloon_of_war_squeak";
      else if (opts.weaponId === "wpn_20") resolvedCue = "lady_finger_clack";
      else if (opts.weaponId === "wpn_35") resolvedCue = "touch_of_death_chime";
    }

    const spec = IB1_SFX_MANIFEST[resolvedCue] || { pitchVar: 0.04, priority: 0.80, kind: "ui_tap" };
    const pan = Math.max(-0.85, Math.min(0.85, Number(opts.pan ?? 0)));
    const vol = clamp01(opts.volume ?? 1.0);
    const jitter = 1.0 + (Math.random() * 2 - 1) * spec.pitchVar;
    const rate = Math.max(0.5, Math.min(2.0, (opts.pitchScale ?? 1.0) * jitter));

    if (!this.ctx) return { cueId: resolvedCue, pan, rate, synthesized: true };

    this._pruneVoices();
    const relUrl = `assets/audio/sfx/${resolvedCue}.m4a`;
    const buf = await this._loadBuffer(relUrl);

    const outNode = this._makePanAndGain(pan, vol, this.sfxGain);
    if (buf) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate;
      src.connect(outNode.entry);
      src.start(this.ctx.currentTime);
      this._trackVoice(src, spec.priority, this.ctx.currentTime + buf.duration / rate);
      return { cueId: resolvedCue, pan, rate, synthesized: false };
    }

    // Immediate zero-latency procedural modal synthesis fallback
    this._synthesizeSFX(spec.kind, outNode.entry, rate);
    return { cueId: resolvedCue, pan, rate, synthesized: true };
  }

  /**
   * Plays a Pangean spoken voiceover clip (`assets/audio/vo/<lineId>.m4a`) with formant fallback.
   */
  async playVoiceLine(lineId, { durationHintSec = 1.8, pitchScale = 1.0, onEnded = null } = {}) {
    if (!this.ctx) {
      if (onEnded) setTimeout(onEnded, 10);
      return true;
    }
    this.stopVoiceLine();
    const buf = await this._loadBuffer(`assets/audio/vo/${lineId}.m4a`);
    const now = this.ctx.currentTime;
    if (buf) {
      this.stopVoiceLine();
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = pitchScale;
      src.connect(this.voGain);
      this._activeVoiceSrc = src;
      src.onended = () => {
        if (this._activeVoiceSrc === src) this._activeVoiceSrc = null;
        if (onEnded) onEnded();
      };
      src.start(now);
      return true;
    }
    // Subtle low Pangean vocal formant murmur fallback
    const osc = this.ctx.createOscillator();
    const f1 = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(118 * pitchScale, now);
    osc.frequency.linearRampToValueAtTime(96 * pitchScale, now + Math.min(1.2, durationHintSec));
    f1.type = "bandpass";
    f1.frequency.value = 620;
    f1.Q.value = 4.5;
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.16, now + 0.06);
    env.gain.exponentialRampToValueAtTime(0.001, now + Math.min(1.2, durationHintSec));
    osc.connect(f1);
    f1.connect(env);
    env.connect(this.voGain);
    osc.start(now);
    osc.stop(now + Math.min(1.25, durationHintSec + 0.05));
    if (onEnded) setTimeout(onEnded, Math.round(durationHintSec * 1000));
    return false;
  }

  stopVoiceLine() {
    if (this._activeVoiceSrc) {
      try {
        this._activeVoiceSrc.onended = null;
        this._activeVoiceSrc.stop();
        this._activeVoiceSrc.disconnect();
      } catch {}
      this._activeVoiceSrc = null;
    }
  }

  _makePanAndGain(pan, vol, destBus) {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (typeof this.ctx.createStereoPanner === "function") {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(g);
      g.connect(destBus);
      return { entry: p, gain: g };
    }
    g.connect(destBus);
    return { entry: g, gain: g };
  }

  _pruneVoices() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.activeVoices = this.activeVoices.filter((v) => v.endTime > now);
    while (this.activeVoices.length >= this.maxVoices) {
      this.activeVoices.sort((a, b) => a.priority - b.priority || a.endTime - b.endTime);
      const victim = this.activeVoices.shift();
      try { victim.node.stop(); victim.node.disconnect(); } catch {}
    }
  }

  _trackVoice(node, priority, endTime) {
    this.activeVoices.push({ node, priority, endTime });
  }

  _synthesizeSFX(kind, dest, rate) {
    const now = this.ctx.currentTime;
    if (kind === "parry" || kind === "break_chord" || kind === "clash") {
      // 3-layer forged-steel inharmonic ring
      const freqs = kind === "break_chord" ? [293.66, 440, 1180, 1740, 2630] : [1180, 1740, 2630, 3880];
      const dur = kind === "break_chord" ? 0.75 : 0.42;
      for (const f of freqs) {
        const osc = this.ctx.createOscillator();
        const eg = this.ctx.createGain();
        osc.type = f < 500 ? "sawtooth" : "sine";
        osc.frequency.value = f * rate;
        eg.gain.setValueAtTime(0.16, now);
        eg.gain.exponentialRampToValueAtTime(0.0008, now + dur);
        osc.connect(eg);
        eg.connect(dest);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      }
      return;
    }

    if (kind === "balloon") {
      const osc = this.ctx.createOscillator();
      const eg = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(860 * rate, now);
      osc.frequency.exponentialRampToValueAtTime(1480 * rate, now + 0.14);
      eg.gain.setValueAtTime(0.28, now);
      eg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(eg);
      eg.connect(dest);
      osc.start(now);
      osc.stop(now + 0.20);
      return;
    }

    // General modal strike / chime / whoosh fallback
    const osc = this.ctx.createOscillator();
    const eg = this.ctx.createGain();
    const isChime = kind.startsWith("chime") || kind === "mastered" || kind === "gold" || kind.startsWith("cast_");
    osc.type = isChime ? "triangle" : "sine";
    const startHz = isChime ? 660 * rate : (kind.includes("heavy") || kind === "shatter" ? 95 : 260) * rate;
    const endHz = isChime ? 990 * rate : 68 * rate;
    const dur = kind === "mastered" || kind === "shatter" ? 0.55 : 0.22;
    osc.frequency.setValueAtTime(startHz, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, endHz), now + dur);
    eg.gain.setValueAtTime(0.24, now);
    eg.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(eg);
    eg.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }
}

function clamp01(v) {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(1, n));
}
