/**
 * Infinity Blade v48 — Playable Prologue Phase-2 Dark Knight Enrage Overdrive
 * & Video-Clock-Locked Cutscene Voice Sync Suite (`tests/test_prologue_enrage_and_cutscene_sync_v48.mjs`)
 * Exclusive Owner: @prologue-enrage
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  InfinityBladeGame,
  PROLOGUE_ENRAGE_OVERDRIVE_CHAIN,
  compileCutsceneForUI,
  resolveEnemySwingTrajectory,
} from '../public/js/main.js';
import { DUEL_STATES, FIXED_DT } from '../public/js/combat/combat_fsm.js';
import { DIR, DIR_VECTORS, oppositeDir } from '../public/js/combat/gestures.js';
import { CUTSCENES, VOICE_LINES } from '../public/js/data/dialogue_pangean.js';
import {
  ALL_18_CUTSCENE_IDS,
  MIN_VO_TAIL_MARGIN_SEC,
  compileCinemaVideoBeatSchedule,
  compileCutsceneBeatTimeline,
} from '../public/js/game/cutscene_director.js';
import {
  CUTSCENE_VO_TAIL_MARGIN_SEC,
  CutscenePlayer,
  NATIVE_AUDIO_VIDEO_SCENES,
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
  configureVeoCinemaScene,
} from '../public/js/ui/cutscene_player.js';
import { UI_SCREENS } from '../public/js/ui/ui_manager.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function matchesSelector(el, sel) {
  if (!el || !sel) return false;
  const s = sel.trim();
  if (!s) return false;
  if (s.startsWith('#')) return el.id === s.slice(1);
  if (s.startsWith('.')) {
    return s
      .split('.')
      .filter(Boolean)
      .every((c) => el.classList.contains(c));
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1);
    const eqIdx = inner.indexOf('=');
    if (eqIdx < 0) return el.attributes.has(inner);
    const key = inner.slice(0, eqIdx).trim();
    const val = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    return el.attributes.get(key) === val;
  }
  return el.tagName === s.toUpperCase();
}

function createMockDOM(viewportW = 932, viewportH = 430) {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _syncFromAttr(str) {
      this.set.clear();
      for (const tok of String(str || '').split(/\s+/).filter(Boolean)) this.set.add(tok);
    }
    _syncToAttr() {
      this.el._className = [...this.set].join(' ');
    }
    add(...tokens) {
      for (const t of tokens) if (t) this.set.add(t);
      this._syncToAttr();
    }
    remove(...tokens) {
      for (const t of tokens) this.set.delete(t);
      this._syncToAttr();
    }
    contains(t) {
      return this.set.has(t);
    }
    toggle(t, force) {
      const shouldAdd = force !== undefined ? Boolean(force) : !this.set.has(t);
      if (shouldAdd) this.set.add(t);
      else this.set.delete(t);
      this._syncToAttr();
      return shouldAdd;
    }
  }

  class MockElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.id = '';
      this._className = '';
      this.classList = new MockClassList(this);
      this.dataset = {};
      this.attributes = new Map();
      this.style = {
        setProperty(k, v) {
          this[k] = v;
        },
      };
      this.children = [];
      this.parentNode = null;
      this.textContent = '';
      this._innerHTML = '';
      this.listeners = new Map();
      this.width = viewportW;
      this.height = viewportH;
      this.clientWidth = viewportW;
      this.clientHeight = viewportH;
      this.currentTime = 0;
      this.duration = NaN;
      this.readyState = 3;
      this.paused = false;
      this.ended = false;
      this.muted = false;
      this.defaultMuted = false;
      this.volume = 1;
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromAttr(this._className);
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.children = [];
      this.textContent = this._innerHTML
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        const tag = match[1];
        const attrs = match[2] || '';
        if (tag.startsWith('/')) continue;
        const child = new MockElement(tag, this.ownerDocument);
        const clsM = attrs.match(/\bclass="([^"]+)"/);
        if (clsM) child.className = clsM[1];
        const dataRegex = /\b(data-[a-zA-Z0-9-]+)(?:="([^"]*)")?/g;
        let dm;
        while ((dm = dataRegex.exec(attrs)) !== null) {
          child.attributes.set(dm[1], dm[2] ?? '');
        }
        child.parentNode = this;
        this.children.push(child);
      }
    }
    setAttribute(k, v) {
      if (k === 'id') this.id = String(v);
      else if (k === 'class') this.className = String(v);
      this.attributes.set(k, String(v));
    }
    getAttribute(k) {
      return this.attributes.get(k) ?? null;
    }
    removeAttribute(k) {
      this.attributes.delete(k);
    }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) if (n && typeof n === 'object') this.appendChild(n);
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width, height: this.height };
    }
    getContext() {
      return null;
    }
    play() {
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
        defaultPrevented: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {},
      };
      for (const fn of this.listeners.get(e.type) || []) fn(e);
      return !e.defaultPrevented;
    }
    querySelectorAll(selector) {
      const results = [];
      const selectors = String(selector)
        .split(',')
        .map((s) => s.trim());
      const visit = (node) => {
        for (const child of node.children || []) {
          if (selectors.some((sel) => matchesSelector(child, sel))) results.push(child);
          visit(child);
        }
      };
      visit(this);
      return results;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const mockWin = {
    innerWidth: viewportW,
    innerHeight: viewportH,
    devicePixelRatio: 2,
    location: { search: '', protocol: 'https:' },
    addEventListener() {},
    removeEventListener() {},
  };
  const doc = {
    defaultView: mockWin,
    readyState: 'complete',
    documentElement: null,
    body: null,
    createElement: (tag) => new MockElement(tag, doc),
    querySelector: (sel) => doc.body.querySelector(sel),
    querySelectorAll: (sel) => doc.body.querySelectorAll(sel),
    addEventListener() {},
  };
  doc.documentElement = new MockElement('html', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);
  const canvas = doc.createElement('canvas');
  const uiRoot = doc.createElement('div');
  doc.body.append(canvas, uiRoot);
  return { doc, mockWin, canvas, uiRoot };
}

function chooseParryDir(swing) {
  const parsed = resolveEnemySwingTrajectory(swing);
  if (typeof parsed?.travelDir === 'number') {
    return oppositeDir(parsed.travelDir);
  }
  return DIR.L;
}

/* -------------------------------------------------------------------------- */
/* 1. Playable Phase-2 Dark Knight Enrage Overdrive & Shield-Shatter Disarm   */
/* -------------------------------------------------------------------------- */

test('1. Landing 2 real parry counter-hits in NODE_00 triggers Playable Dark Knight Enrage Overdrive, shatters shield, disarms Ausar at 1 HP, and launches SCENE_01_EXECUTION', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.35,
  });

  const sfxLog = [];
  const vocalLog = [];
  const origPlaySFX = game.audio.playSFX.bind(game.audio);
  const origPlayVocal = game.audio.playCombatVocal.bind(game.audio);
  game.audio.playSFX = (id, opts) => {
    sfxLog.push(id);
    return origPlaySFX(id, opts);
  };
  game.audio.playCombatVocal = (evt, opts) => {
    vocalLog.push(evt);
    return origPlayVocal(evt, opts);
  };

  await game.boot({ searchParams: '?skip_splash=1' });
  game.ui.emit('START_CAMPAIGN', {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_PROLOGUE_INTRO');

  game.ui.emit('CUTSCENE_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.slot.currentNodeId, 'NODE_00');
  assert.equal(game._prologueEnrageTriggered, false);

  // Genuine Phase-1 combat: parry/dodge Dark Knight's chain until BREAK_STUN_WINDOW opens!
  let guardFrames = 0;
  let handledSwing = null;
  while (game.combatFSM.state !== DUEL_STATES.BREAK_STUN_WINDOW && guardFrames < 900) {
    game.stepFrame(FIXED_DT);
    const fsm = game.combatFSM;
    if (!fsm) break;
    if (fsm.state === DUEL_STATES.SWORD_CLASH_QTE && guardFrames % 8 === 0) {
      fsm.handleIntent({ type: 'CLASH_TAP' });
    } else if (fsm.state === DUEL_STATES.STAB_OPPORTUNITY && fsm.stabManager?.activeReticle) {
      const r = fsm.stabManager.activeReticle;
      fsm.handleIntent({ type: 'STAB_KEY_TAP', x: r.x, yUp: r.yUp });
    } else if (
      (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) &&
      fsm.currentSwing &&
      fsm.currentSwing !== handledSwing
    ) {
      const sw = fsm.currentSwing;
      const rem = (sw.scaledWindupSec || 0.55) - fsm.swingElapsedSec;
      if (sw.parryable !== false && fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
        const pDir = chooseParryDir(sw);
        fsm.handleIntent({ type: 'SLASH_SWIPE', dir: pDir, vector: DIR_VECTORS[pDir] });
        handledSwing = sw;
      } else if (sw.parryable === false && sw.validDodges?.length && rem <= 0.34) {
        fsm.handleIntent({ type: 'DODGE_START', side: sw.validDodges[0] });
        handledSwing = sw;
      }
    }
    guardFrames += 1;
  }
  assert.equal(game.combatFSM.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Expected genuine Parry/Dodge Break in Phase 1');
  assert.ok(game.combatFSM.metrics.parries >= 1, 'Expected >=1 real parry in Phase 1');

  const shockwavesBeforeEnrage = game._groundShockwavesTriggered;

  // Land 2 counter slashes -> MUST NOT abruptly end fight; MUST trigger Dark Knight Enrage Overdrive!
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });

  assert.equal(game.phase, 'COMBAT', 'NODE_00 must stay in live playable COMBAT when Enrage Overdrive begins');
  assert.equal(game._prologueEnrageTriggered, true);
  assert.equal(game.combatFSM.prologueEnrageActive, true);
  assert.equal(game.combatFSM.titan.minHP, 1, 'Enraged Dark Knight must have minHP = 1');
  assert.equal(game._lastBossEnrageAura?.intensity, 1.0);
  assert.equal(game._lastBossEnrageAura?.palette, 'RAGE_CRIMSON');
  assert.equal(game._lastPrologueEnrageBanner, 'DARK KNIGHT ENRAGED — UNSTOPPABLE FURY!');
  assert.ok(game._groundShockwavesTriggered > shockwavesBeforeEnrage, 'Enrage roar must spawn a ground shockwave');
  assert.ok(vocalLog.includes('TITAN_ENRAGE'), 'Enrage roar must fire TITAN_ENRAGE vocal');
  assert.ok(sfxLog.includes('titan_swing_colossus'), 'Enrage roar must fire titan_swing_colossus SFX');

  // Verify Dark Knight is unkillable & stagger-immune during Enrage Overdrive
  game.combatFSM._applyDamageToTitan(999_999, { source: 'SLASH' });
  assert.ok(game.combatFSM.titan.hp >= 1, 'Enraged Dark Knight must remain unkillable (hp >= 1)');
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  assert.notEqual(game.combatFSM.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Enraged Dark Knight must be stagger-immune');

  // Verify PROLOGUE_ENRAGE_OVERDRIVE_CHAIN speeds (1.45x..1.65x) & GUARD_CRUSH_UNBLOCKABLE crimson glints
  assert.equal(PROLOGUE_ENRAGE_OVERDRIVE_CHAIN.length, 3);
  for (const strike of PROLOGUE_ENRAGE_OVERDRIVE_CHAIN) {
    assert.ok(strike.enrageAnimSpeed >= 1.45 && strike.enrageAnimSpeed <= 1.65);
    assert.equal(strike.blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE');
  }

  // Hold Shield Block into the Enraged Greatsword Combo -> shatters shield, batters Ausar to 1 HP, triggers "DISARMED!" + 0.35s hitstop -> SCENE_01_EXECUTION!
  game.combatFSM.handleIntent({ type: 'BLOCK_START' });
  let sawCrimsonGlint = false;
  let sawShieldShattered = false;
  let sawDisarmedAt1HP = false;
  let enrageFrames = 0;

  while (game.phase === 'COMBAT' && enrageFrames < 400) {
    game.stepFrame(FIXED_DT);
    enrageFrames += 1;
    if (game._lastTelegraphGlint?.kind === 'CRIMSON_UNBLOCKABLE') {
      sawCrimsonGlint = true;
    }
    if (game.combatFSM?.player?.shieldBroken && game.combatFSM.player.shieldHP === 0) {
      sawShieldShattered = true;
    }
    if (game.combatFSM?.prologueDisarmTriggered) {
      assert.equal(game.combatFSM.player.hp, 1, 'Ausar must drop to 1 HP (never 0 / generic defeat) on Disarm Climax');
      assert.equal(game._lastPrologueDisarmCallout, 'DISARMED!');
      sawDisarmedAt1HP = true;
    }
  }

  assert.equal(sawCrimsonGlint, true, 'Expected CRIMSON_UNBLOCKABLE glint during Enrage Overdrive');
  assert.equal(sawShieldShattered, true, 'Holding block against Enrage Overdrive must shatter shield');
  assert.equal(sawDisarmedAt1HP, true, 'Expected 1 HP DISARMED! climax before cutscene transition');
  assert.ok(enrageFrames * FIXED_DT <= 5.5, `Enrage Overdrive + 0.35s disarm must finish in <= 5.5s (got ${(enrageFrames * FIXED_DT).toFixed(2)}s)`);
  assert.equal(game.phase, 'CUTSCENE', 'Disarm climax must transition cleanly into SCENE_01_EXECUTION');
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_EXECUTION');
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.notEqual(game.ui.activeScreen, UI_SCREENS.DEFEAT, 'Must NEVER show generic DEFEAT modal after Enrage starts');
  assert.equal(game.slot.prologueCompleted, true);
  assert.equal(game._lastBossEnrageAura?.intensity, 0.0, 'Enrage aura must reset cleanly when SCENE_01_EXECUTION starts');

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 2. God-Tier Player Dodging Early Swings + Pre-Enrage Defeat Preservation   */
/* -------------------------------------------------------------------------- */

test('2. God-tier player dodging first 2 enraged swings still gets overwhelmed & disarmed on Swing 3 (<=5.5s), while pre-enrage NODE_00 defeat preserves Negative Bloodline contract', async () => {
  // Part A: Pre-enrage lethal hit in NODE_00 still triggers BATTLE_DEFEAT (Negative Bloodline -1 contract)
  const { canvas: cPre, uiRoot: uPre } = createMockDOM();
  const preGame = new InfinityBladeGame({
    canvas: cPre,
    uiRoot: uPre,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.4,
  });
  await preGame.boot({ searchParams: '?autostart=prologue' });
  assert.equal(preGame._prologueEnrageTriggered, false);
  preGame.combatFSM._applyTitanHitToPlayer(9999, 0, null, 'PRE_ENRAGE_TEST');
  assert.equal(preGame.combatFSM.state, DUEL_STATES.PLAYER_DEFEAT);
  assert.equal(preGame.ui.activeScreen, UI_SCREENS.DEFEAT);
  preGame.destroy();

  // Part B: God-tier player dodges Swing 1 & Swing 2 -> Unstoppable Disarm Cleave on Swing 3 still disarms at 1 HP!
  const { canvas, uiRoot } = createMockDOM();
  const game = new InfinityBladeGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.3,
  });
  await game.boot({ searchParams: '?autostart=prologue' });
  game._forcePlayablePrologueEnrage = true;

  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });

  assert.equal(game.combatFSM.prologueEnrageActive, true);

  let dodgesLandedInEnrage = 0;
  let lastDodgedSwing = null;
  let frames = 0;
  while (game.phase === 'COMBAT' && frames < 400) {
    const fsm = game.combatFSM;
    if (
      fsm &&
      (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) &&
      fsm.currentSwing &&
      fsm.currentSwing !== lastDodgedSwing
    ) {
      const sw = fsm.currentSwing;
      const rem = (sw.scaledWindupSec || 0.55) - fsm.swingElapsedSec;
      if (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING || rem <= 0.25) {
        // Attempt dodge even on Swing 3 (god-tier player mashing dodge!)
        const trySide = sw.validDodges?.[0] || 'LEFT';
        fsm.handleIntent({ type: 'DODGE_START', side: trySide });
        lastDodgedSwing = sw;
      }
    }
    const prevDodges = fsm?.metrics.dodges ?? 0;
    game.stepFrame(FIXED_DT);
    if ((game.combatFSM?.metrics.dodges ?? prevDodges) > prevDodges) {
      dodgesLandedInEnrage += 1;
    }
    frames += 1;
  }

  assert.equal(dodgesLandedInEnrage, 2, 'God-tier player should cleanly evade Enrage Swings 1 and 2');
  assert.ok(frames * FIXED_DT <= 5.5, `Expected disarm climax within <= 5.5s, got ${(frames * FIXED_DT).toFixed(2)}s`);
  assert.equal(game._lastPrologueDisarmCallout, 'DISARMED!');
  assert.equal(game.phase, 'CUTSCENE');
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_EXECUTION');

  // Re-entering NODE_00 resets _prologueEnrageTriggered to false
  game.slot.prologueCompleted = false;
  await game.enterNode('NODE_00', { autoEngage: true, skipIntro: true });
  assert.equal(game._prologueEnrageTriggered, false);
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 3. Video-Clock-Locked Cutscene Sync (Zero Premature Buffering Cut-Off)     */
/* -------------------------------------------------------------------------- */

test('3. CutscenePlayer pauses beat timers while <video> buffers over Wi-Fi, locks to timeupdate & vid.ended, and supports 5-shot / 4-shot Veo hooks', async () => {
  const { root, doc } = (() => {
    const d = createMockDOM();
    return { root: d.uiRoot, doc: d.doc };
  })();

  // Force video-clock sync on created <video> elements to simulate iPhone Safari HTMLVideoElement buffering over Wi-Fi!
  const origCreate = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'video') {
      el._enableVideoClockSync = true;
      el.readyState = 1; // HAVE_METADATA only (buffering over Wi-Fi!)
      el.paused = true;
      el.duration = 2.40;
      el.currentTime = 0;
    }
    return el;
  };

  const events = [];
  const audio = {
    isMuted: false,
    masterVolume: 1.0,
    voVolume: 1.0,
    voiceDuckingActive: false,
    setVoiceDuckingActive(v) {
      this.voiceDuckingActive = Boolean(v);
    },
    playVoiceLine() {},
    stopVoiceLine() {},
    playSFX() {},
  };

  const player = new CutscenePlayer({
    audio,
    onAction: (act, payload) => events.push({ act, payload }),
  });
  player.mount(root);

  player.playScene({
    id: 'SCENE_01_EXECUTION',
    preserveLineDurations: true,
    lines: [
      { voiceId: null, speaker: 'Raidriar', pangean: '', english: 'Enough!', durationSec: 0.32 },
      { voiceId: null, speaker: 'Ausar', pangean: '', english: 'My son... avenge us!', durationSec: 0.32 },
    ],
  });

  const vid = player.el.querySelector('.ib-cutscene-cinema-video');
  assert.ok(vid);
  assert.equal(player.lineIndex, 0);

  // Wait 420ms (> 320ms beat 0 duration!) while <video> is still buffering (readyState=1, paused=true):
  // Old code would have advanced to Beat 1 AND finished the scene prematurely while video was at t=0!
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(player.lineIndex, 0, 'Beat must NOT advance while <video> is buffering at readyState < 3');
  assert.equal(events.some((e) => e.act === 'CUTSCENE_COMPLETE'), false, 'Scene must NOT cut off while <video> buffers');

  // Now <video> finishes buffering and starts playing!
  vid.readyState = 4;
  vid.paused = false;
  vid.dispatchEvent({ type: 'playing' });

  // Advance video clock past Beat 0 (0.32s) -> Beat 1 ("My son... avenge us!")
  vid.currentTime = 0.36;
  vid.dispatchEvent({ type: 'timeupdate' });
  assert.equal(player.lineIndex, 1, 'timeupdate past beatStartOffsets[1] must advance cleanly to Beat 1');

  // Even after Beat 1's nominal 320ms elapses, if vid.currentTime (0.90s) < vid.duration (2.40s) and !vid.ended,
  // CutscenePlayer MUST wait for the video to finish speaking the final line instead of chopping it off!
  vid.currentTime = 0.90;
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(
    events.some((e) => e.act === 'CUTSCENE_COMPLETE'),
    false,
    'CutscenePlayer must wait for vid.ended / duration instead of chopping off final voice line'
  );

  // Video reaches end -> CUTSCENE_COMPLETE fires cleanly!
  vid.currentTime = 2.40;
  vid.ended = true;
  vid.dispatchEvent({ type: 'ended' });
  assert.equal(events.some((e) => e.act === 'CUTSCENE_COMPLETE' && e.payload.skipped === false), true);
  player.destroy();

  // Also verify clean 5-shot SCENE_01_PROLOGUE_INTRO & 4-shot SCENE_01_EXECUTION hook configuration & restore
  const savedIntroDurs = [...VEO_CINEMA_BEAT_DURATIONS.SCENE_01_PROLOGUE_INTRO];
  const savedIntroSubs = [...VEO_CINEMA_SUBTITLES.SCENE_01_PROLOGUE_INTRO];
  const savedIntroVidDur = VEO_CINEMA_VIDEO_DURATIONS.SCENE_01_PROLOGUE_INTRO;
  const savedExecDurs = [...VEO_CINEMA_BEAT_DURATIONS.SCENE_01_EXECUTION];
  const savedExecSubs = [...VEO_CINEMA_SUBTITLES.SCENE_01_EXECUTION];
  const savedExecVidDur = VEO_CINEMA_VIDEO_DURATIONS.SCENE_01_EXECUTION;

  try {
    configureVeoCinemaScene('SCENE_01_PROLOGUE_INTRO', {
      beatDurations: [2.5, 2.5, 2.8, 2.4, 2.3],
      subtitles: [
        { e: 'For ages, the Deathless ruled over mortals...' },
        { e: 'Until one warrior dared enter the Dark Citadel.' },
        { s: 'Ausar', e: 'God King! Your tyranny ends today!' },
        { s: 'Raidriar', e: 'Dark Knight — break him.' },
        { e: '' },
      ],
      videoDurationSec: 12.5,
    });
    configureVeoCinemaScene('SCENE_01_EXECUTION', {
      beatDurations: [1.8, 2.2, 2.6, 3.4],
      subtitles: [
        { e: '' },
        { s: 'Raidriar', e: 'Enough!' },
        { s: 'Raidriar', e: 'Brave... yet foolish.' },
        { s: 'Ausar', e: 'My son... avenge us!' },
      ],
      videoDurationSec: 10.0,
    });

    for (const sid of ['SCENE_01_PROLOGUE_INTRO', 'SCENE_01_EXECUTION']) {
      const sched = compileCinemaVideoBeatSchedule(sid);
      const uiComp = compileCutsceneForUI(CUTSCENES[sid]);
      assert.equal(sched.beats.length, VEO_CINEMA_BEAT_DURATIONS[sid].length);
      assert.equal(uiComp.lines.length, VEO_CINEMA_BEAT_DURATIONS[sid].length);

      const d2 = createMockDOM();
      const p2 = new CutscenePlayer({ audio });
      p2.mount(d2.uiRoot);
      p2.playScene(uiComp);
      assert.deepEqual(
        p2.beatStartOffsets,
        sched.beatStartOffsetsSec.map((x) => Number(x.toFixed(3)))
      );
      p2.destroy();
    }
  } finally {
    configureVeoCinemaScene('SCENE_01_PROLOGUE_INTRO', {
      beatDurations: savedIntroDurs,
      subtitles: savedIntroSubs,
      videoDurationSec: savedIntroVidDur,
    });
    configureVeoCinemaScene('SCENE_01_EXECUTION', {
      beatDurations: savedExecDurs,
      subtitles: savedExecSubs,
      videoDurationSec: savedExecVidDur,
    });
  }
});

/* -------------------------------------------------------------------------- */
/* 4. Non-Veo Cutscenes (SCENE_03..SCENE_08C) 100% WebAudio VO & >=0.35s Tail */
/* -------------------------------------------------------------------------- */

test('4. All 15 non-Veo cutscenes (SCENE_03..SCENE_08C) keep _nativeAudioActive=false, fire 100% of VOICE_LINES, and enforce >=0.35s VO tail margin', async () => {
  assert.ok(
    MIN_VO_TAIL_MARGIN_SEC >= 0.35,
    `Expected MIN_VO_TAIL_MARGIN_SEC >= 0.35s, got ${MIN_VO_TAIL_MARGIN_SEC}`
  );
  assert.ok(
    CUTSCENE_VO_TAIL_MARGIN_SEC >= 0.35,
    `Expected CUTSCENE_VO_TAIL_MARGIN_SEC >= 0.35s, got ${CUTSCENE_VO_TAIL_MARGIN_SEC}`
  );

  const nonVeoScenes = ALL_18_CUTSCENE_IDS.filter((id) => !NATIVE_AUDIO_VIDEO_SCENES.has(id));
  assert.equal(nonVeoScenes.length, 15);

  let totalExpectedVoBeats = 0;
  const playedVoIds = [];

  for (const sceneId of nonVeoScenes) {
    const tl = compileCutsceneBeatTimeline(sceneId);
    for (const beat of tl.beats) {
      if (beat.kind === 'dialogue' && beat.voiceLineId) {
        assert.ok(
          beat.voTailMarginSec + 1e-6 >= 0.35,
          `${sceneId} beat ${beat.beatIndex} (${beat.voiceLineId}) tail margin ${beat.voTailMarginSec}s < 0.35s`
        );
      }
    }

    const { uiRoot } = createMockDOM();
    const sceneVoCalls = [];
    const mockAudio = {
      isMuted: false,
      masterVolume: 1.0,
      voVolume: 1.0,
      activeVoiceLineId: null,
      _activeVoiceSrc: null,
      playVoiceLine(id, opts) {
        sceneVoCalls.push({ id, opts });
        playedVoIds.push(id);
        this.activeVoiceLineId = id;
      },
      stopVoiceLine() {
        this.activeVoiceLineId = null;
        this._activeVoiceSrc = null;
      },
      setVoiceDuckingActive() {},
      playSFX() {},
    };

    const player = new CutscenePlayer({ audio: mockAudio });
    player.mount(uiRoot);
    const compiled = compileCutsceneForUI(CUTSCENES[sceneId], { yearsLater: 20, bloodline: 2 });
    const expectedIds = compiled.lines.map((l) => l.voiceId).filter(Boolean);
    totalExpectedVoBeats += expectedIds.length;

    player.playScene(compiled);
    assert.equal(player._nativeAudioActive, false, `${sceneId} must keep _nativeAudioActive strictly false`);
    assert.equal(player.isNativeVideoAudioActive(), false);
    const vid = player.el.querySelector('.ib-cutscene-cinema-video');
    assert.equal(vid.muted, true, `${sceneId} <video> must remain muted so WebAudio VO plays cleanly`);

    while (player.lineIndex + 1 < compiled.lines.length) {
      player.advanceBeat();
      assert.equal(player._nativeAudioActive, false);
    }

    assert.deepEqual(
      sceneVoCalls.map((c) => c.id),
      expectedIds,
      `${sceneId} must invoke audio.playVoiceLine on 100% of voiced dialogue beats`
    );
    for (const call of sceneVoCalls) {
      const vlDur = VOICE_LINES[call.id]?.durationSec ?? 0;
      assert.ok(
        (call.opts?.durationHintSec ?? 0) + 1e-6 >= vlDur + 0.35,
        `${sceneId} (${call.id}) durationHintSec must include >=0.35s tail margin`
      );
    }
    player.destroy();
  }

  assert.ok(totalExpectedVoBeats >= 25, `Expected >=25 non-Veo cutscene VO beats, verified ${totalExpectedVoBeats}`);
  assert.equal(playedVoIds.length, totalExpectedVoBeats);

  // Verify active WebAudio _activeVoiceSrc protection prevents auto-timer from chopping off a still-speaking VO buffer!
  const { uiRoot: holdRoot } = createMockDOM();
  let completed = false;
  const slowWifiAudio = {
    isMuted: false,
    masterVolume: 1.0,
    voVolume: 1.0,
    activeVoiceLineId: null,
    _activeVoiceSrc: null,
    playVoiceLine(id) {
      this.activeVoiceLineId = id;
      this._activeVoiceSrc = { playing: true }; // Still speaking due to Wi-Fi fetch latency!
    },
    stopVoiceLine() {
      this.activeVoiceLineId = null;
      this._activeVoiceSrc = null;
    },
    setVoiceDuckingActive() {},
    playSFX() {},
  };
  const holdPlayer = new CutscenePlayer({
    audio: slowWifiAudio,
    onAction: (act) => {
      if (act === 'CUTSCENE_COMPLETE') completed = true;
    },
  });
  holdPlayer.mount(holdRoot);
  holdPlayer.playScene({
    id: 'SCENE_04C_THRONE_PLAYER_DEFEAT',
    lines: [{ voiceId: 'vo_06_titan_taunt_mortal', speaker: 'Raidriar', pangean: 'Test', english: 'Test', durationSec: 0.30 }],
  });
  // Wait for nominal beat timer (~2.33s for vo_06 1.95s + 0.38s tail) — let's test custom voiceId without catalog override for fast 320ms check:
  holdPlayer.playScene({
    id: 'SCENE_04C_THRONE_PLAYER_DEFEAT',
    lines: [{ voiceId: 'custom_wifi_vo', speaker: 'Raidriar', pangean: 'Test', english: 'Test', durationSec: 0.31 }],
  });
  await new Promise((r) => setTimeout(r, 420));
  assert.equal(completed, false, 'Must NOT chop off non-Veo cutscene while WebAudio _activeVoiceSrc is still speaking');

  // Now WebAudio buffer finishes speaking -> scene completes cleanly within ~60ms!
  slowWifiAudio.activeVoiceLineId = null;
  slowWifiAudio._activeVoiceSrc = null;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(completed, true, 'Scene must complete cleanly right after WebAudio VO finishes');
  holdPlayer.destroy();
});
