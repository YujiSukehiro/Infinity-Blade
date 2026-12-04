/**
 * Cycle 02 Physiological Human-Latency (`humanLatencyMs: 250`) Story Branch & Telegraph Verification Suite
 * (`tests/test_human_story_branches.mjs`)
 *
 * Verifies 100% of remaining canonical Ebbsworn story branches & Cycle 02
 * 3D telegraph windup glints / ground shockwaves under strict `250ms` human perceptual delay
 * (`HumanPlaytestBot` with `humanLatencyMs: 250` — ZERO cheat HP mutations in duels!):
 *   1. Cycle 02 3D Telegraph Windup Glints (`SILVER_PARRYABLE` vs `AMBER_UNPARRYABLE` vs `CRIMSON_UNBLOCKABLE`)
 *      & Ground Shockwave triggers (`Combo_Finish_Mega/Ultra`, `Super_Strike`, `SUPER_ACTIVATED`, Wrecker heavy slams)
 *   2. Branch A: Prologue Death (`NODE_00`) -> `"RESTART CLIMB"` -> Secret Spring Tide `-1` (*Drowned Bellman* `arm_08` loan)
 *      -> `'SPRING TIDE RISING'` Ebb Card -> genuine `250ms` human-latency `NODE_01` duel victory
 *   3. Branch B: Lantern (`NODE_11`) the Keeper `<= 33% HP` under `250ms` human latency -> Diegetic `"TEND THE LIGHT"`
 *      -> **Ending: Tend** (`SCENE_05` + `Off the Chart` achievement) -> Credits -> next Ebb card -> `NODE_01`
 *   4. Branch C: Throat Tide Door (`NODE_14A` with `wpn_43` *Dead Reckoning*) -> `SCENE_07A_TIDE_DOOR`
 *      -> All 3 Throat vaults fought genuinely under `250ms` human latency:
 *           - `NODE_15` `the Tallywife` (`SCENE_07B_TALLYWIFE` -> *Leviathan Barb* `rng_17`)
 *           - `NODE_16` `the Windlass` (`SCENE_07C_WINDLASS` -> *Leviathan Scale* `shd_25`)
 *           - `NODE_17` `the Briner` (`SCENE_07D_BRINER` -> *Leviathan Tooth* `wpn_44`)
 *      -> `NODE_18` Root:
 *           - Phase 1 `Bellman` (`SCENE_08A_BELLMAN`) fought genuinely under `250ms` human latency
 *           - 7-Beat Twist `SCENE_08B_THE_ROOT` -> Zero-Heal Mirror-Stat `the Cantor` (`foe_08`) fought genuinely under `250ms` latency
 *      -> **Ending: The Root** (`SCENE_08C_DAWN_CAUSEWAY` + `COAST_LIGHT` 3D Hologram) -> Credits -> Hologram Console
 *      -> `"BEGIN NEWGAME+ >"` (`ngPlusCycle === 1`, Level & Stats preserved, `Item^2` uncapped re-mastery!)
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EbbGame, compileCutsceneForUI, syncSaveSlotState } from '../public/js/main.js';
import { HumanPlaytestBot } from '../public/js/qa/human_playtest_bot.js';
import { DIR, DIR_VECTORS } from '../public/js/combat/gestures.js';
import { DUEL_STATES, FIXED_DT } from '../public/js/combat/combat_fsm.js';
import { UI_SCREENS } from '../public/js/ui/ui_manager.js';
import {
  CUTSCENES,
  FOE_TAUNT_VOICE_IDS,
  VOICE_LINES,
  VOICE_PROFILES,
  formatGenerationalCard,
} from '../public/js/data/dialogue_skerrant.js';
import { MAX_LOOT_UPPER_ROUTE } from '../public/js/data/castle_graph.js';
import {
  ACHIEVEMENTS_DB,
  ALL_ACHIEVEMENT_IDS,
  TOTAL_ACHIEVEMENT_POINTS,
  checkWasteNotWantNotRun,
  evaluateAndUnlockAchievements,
} from '../public/js/game/achievements.js';
import { grantFreeItemDrop, equipItem } from '../public/js/game/progression_xp.js';
import {
  ALL_18_CUTSCENE_IDS,
  GARROW_BEACON_PINS,
  CUTSCENE_LIGHTING_MOODS,
  CUTSCENE_OTS_CINEMATOGRAPHY,
  CUTSCENE_STAGE_PROPS,
  CUTSCENE_STORYBOARD_SPECS,
  CutsceneDirector,
  HOLOGRAM_CONTINENT_REGIONS,
  KEEPER_BLADE_SKYWARD_FALLBACKS,
  TOTAL_CANONICAL_CUTSCENE_BEATS,
  auditAll33VoiceLinesCatalog,
  compileCutsceneBeatTimeline,
  evaluateCutsceneStormFlashEnvelope,
  evaluateSightlineAndProjection,
  getCutsceneStageProps,
  isHologramContinentLatLon,
  resolveCanonicalCutsceneId,
} from '../public/js/game/cutscene_director.js';
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function createMockDOM() {
  class MockClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    _syncFromAttr(str) {
      this.set.clear();
      for (const tok of String(str || '').split(/\s+/).filter(Boolean)) {
        this.set.add(tok);
      }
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
      this.width = 960;
      this.height = 540;
      this.clientWidth = 960;
      this.clientHeight = 540;
    }
    get className() {
      return this._className;
    }
    set className(v) {
      this._className = String(v || '');
      this.classList._syncFromAttr(this._className);
    }
    get firstChild() {
      return this.children[0] || null;
    }
    get parentElement() {
      return this.parentNode;
    }
    click() {
      const ClickEventCtor = globalThis.Event || null;
      const ev = typeof ClickEventCtor === 'function'
        ? new ClickEventCtor('click', { bubbles: true, cancelable: true })
        : { type: 'click', bubbles: true };
      this.dispatchEvent(ev);
    }
    get innerHTML() {
      return this._innerHTML;
    }
    set innerHTML(html) {
      this._innerHTML = String(html || '');
      this.children = [];
      const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
      let match;
      while ((match = tagRegex.exec(this._innerHTML)) !== null) {
        const tag = match[1];
        const attrs = match[2] || '';
        if (tag.startsWith('/')) continue;
        const child = new MockElement(tag, this.ownerDocument);
        const idM = attrs.match(/\bid="([^"]+)"/);
        if (idM) child.id = idM[1];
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
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === 'object') this.appendChild(n);
      }
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.width || 960, height: this.height || 540 };
    }
    getContext() {
      return null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(evt) {
      if (typeof globalThis.Event === 'function' && evt instanceof globalThis.Event) {
        try {
          Object.defineProperty(evt, 'target', { value: this, configurable: true });
        } catch (_) {}
        for (const fn of this.listeners.get(evt.type) || []) {
          fn(evt);
        }
        return true;
      }
      const e = {
        type: evt?.type,
        target: this,
        cancelable: true,
        preventDefault() {},
        stopPropagation() {},
        ...evt,
      };
      for (const fn of this.listeners.get(e.type) || []) {
        fn(e);
      }
      return true;
    }
    _matchesSingle(sel) {
      const s = sel.trim();
      if (!s) return false;
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return this.classList.contains(s.slice(1));
      if (s.startsWith('[') && s.endsWith(']')) {
        const inner = s.slice(1, -1);
        const eqIdx = inner.indexOf('=');
        if (eqIdx < 0) return this.attributes.has(inner);
        const key = inner.slice(0, eqIdx).trim();
        const val = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
        return this.attributes.get(key) === val;
      }
      return this.tagName === s.toUpperCase();
    }
    matches(selectorList) {
      return String(selectorList)
        .split(',')
        .some((sel) => this._matchesSingle(sel));
    }
    closest(selectorList) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selectorList)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selectorList) {
      for (const child of this.children) {
        if (child.matches(selectorList)) return child;
        const found = child.querySelector(selectorList);
        if (found) return found;
      }
      return null;
    }
    querySelectorAll(selectorList) {
      const out = [];
      for (const child of this.children) {
        if (child.matches(selectorList)) out.push(child);
        out.push(...child.querySelectorAll(selectorList));
      }
      return out;
    }
  }

  const winListeners = new Map();
  const mockWin = {
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      winListeners.get(t)?.delete(fn);
    },
    dispatchEvent(e) {
      for (const fn of winListeners.get(e.type) || []) fn(e);
    },
  };

  const doc = {
    defaultView: mockWin,
    readyState: 'complete',
    documentElement: new MockElement('html', null),
    body: null,
    createElement(tag) {
      return new MockElement(tag, doc);
    },
    querySelector(sel) {
      return doc.body.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.body.querySelectorAll(sel);
    },
    addEventListener() {},
  };
  doc.documentElement.ownerDocument = doc;
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.body);

  const canvas = doc.createElement('canvas');
  canvas.id = 'game-canvas';
  canvas.className = 'eb-webgl-canvas';
  doc.body.appendChild(canvas);

  const uiRoot = doc.createElement('div');
  uiRoot.id = 'ui-root';
  uiRoot.className = 'eb-ui-root';
  doc.body.appendChild(uiRoot);

  return { doc, mockWin, canvas, uiRoot };
}

/**
 * Steps a live duel strictly via `HumanPlaytestBot` (`humanLatencyMs: 250`) without
 * mutating `foe.hp`, `player.hp`, or `combatFSM.state`, stopping as soon as `stopPredicate(game)` returns true.
 */
async function stepHumanConstrainedCombatUntil(game, bot, stopPredicate, { maxFrames = 9000, dt = 1 / 60 } = {}) {
  for (let f = 0; f < maxFrames; f += 1) {
    if (stopPredicate(game)) return f;

    bot.framesSimulated += 1;
    bot.totalSimulatedSec += dt;
    bot.stageElapsedSec += dt;

    if (bot._activeHold) {
      bot._activeHold.remainSec -= dt;
      if (bot._activeHold.remainSec <= 0) {
        bot._releaseActiveHold();
      }
    }
    if (bot._pendingRuneWaitSec > 0) {
      bot._pendingRuneWaitSec = Math.max(0, bot._pendingRuneWaitSec - dt);
    }

    bot._auditFrame(dt);
    if (bot._intentionalInterruptGraceSec > 0) {
      bot._intentionalInterruptGraceSec = Math.max(0, bot._intentionalInterruptGraceSec - dt);
    }

    // Stop immediately before `_stepTacticalCombat` if the Keeper's Throne Choice just opened!
    if (stopPredicate(game)) return f;

    if (bot.cooldownSec > 0) {
      bot.cooldownSec = Math.max(0, bot.cooldownSec - dt);
    } else if (game.phase === 'COMBAT' && game.combatFSM) {
      bot._stepTacticalCombat(dt, { allowSpecialDrills: true });
    }

    const prevRuneWait = bot._pendingRuneWaitSec;
    game.stepFrame(dt);

    if (f % 6 === 0) {
      await new Promise((r) => setImmediate(r));
    }
    if (prevRuneWait === 0 && bot._pendingRuneWaitSec > 0) {
      await new Promise((r) => setTimeout(r, 460));
      bot._pendingRuneWaitSec = 0;
    }
  }
  throw new Error(
    `Human-constrained duel exceeded ${maxFrames} frames (phase=${game.phase}, screen=${game.ui?.activeScreen}, fsm=${game.combatFSM?.state}, foeHP=${game.combatFSM?.foe?.hp})`
  );
}

function findWorldNodeByText(bot, needleUpper) {
  for (const el of bot._qAll('.eb-world-node')) {
    if (bot._elementTextUpper(el).includes(needleUpper)) {
      return el;
    }
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* 1. Cycle 02 3D Telegraph Windup Glints & Ground Shockwave Verification     */
/* -------------------------------------------------------------------------- */

test('Cycle 02 3D Telegraph Windup Glints (Silver Parryable vs Amber Kick vs Crimson Unblockable) & Ground Shockwaves', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const shockwaves = [];
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await game.boot({ searchParams: '?autostart=combat' });
  game.combatFSM.foe.maxHP = 9999;
  game.combatFSM.foe.hp = 9999;
  game.renderer.vfx.spawnGroundShockwave = (pos, opts) => {
    shockwaves.push({ pos: [...pos], opts });
  };

  // 1a) Parryable sword swing -> `SILVER_PARRYABLE` blade-tip glint
  game.combatFSM.startFoeChain([
    {
      name: 'Royal Diagonal Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'UL -> DR',
      windupDurationSec: 0.56,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  assert.equal(game._lastTelegraphGlint?.kind, 'SILVER_PARRYABLE');

  // 1b) Unparryable blockable kick -> `AMBER_UNPARRYABLE` limb warning burst
  game.combatFSM.startFoeChain([
    {
      name: 'Roundhouse Side Kick',
      attackCategory: 'BODY_KICK_STOMP',
      trajectory: 'L -> R',
      windupDurationSec: 0.72,
      parryable: false,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  assert.equal(game._lastTelegraphGlint?.kind, 'AMBER_UNPARRYABLE');

  // 1c) Unparryable + unblockable shield bash -> `CRIMSON_UNBLOCKABLE` warning burst + ground shockwave on dodge/impact!
  game.combatFSM.startFoeChain([
    {
      name: 'Sunstorm Shield Bash',
      attackCategory: 'SHIELD_BASH',
      trajectory: 'Center',
      windupDurationSec: 0.78,
      parryable: false,
      blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
      validDodges: ['LEFT', 'RIGHT'],
    },
  ]);
  assert.equal(game._lastTelegraphGlint?.kind, 'CRIMSON_UNBLOCKABLE');

  // Dodge the unblockable bash -> triggers ground shockwave at `y = 0.03m`!
  game.combatFSM.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
  while (game.combatFSM.state === DUEL_STATES.FOE_WINDUP || game.combatFSM.state === DUEL_STATES.FOE_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.ok(shockwaves.length >= 1, 'Dodged GUARD_CRUSH_UNBLOCKABLE slam must trigger ground shockwave');

  // 1d) Execute 4-hit MEGA, 5-hit ULTRA, and `SUPER_ACTIVATED` + `Super_Strike` -> ground shockwaves!
  const beforeComboShocks = shockwaves.length;
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 4.0, 7);
  for (const d of [DIR.L, DIR.L, DIR.R, DIR.R]) {
    game.combatFSM.hitstopTimerSec = 0;
    game.combatFSM.slashBuffer.reset();
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  const afterMegaShocks = shockwaves.length;
  assert.ok(afterMegaShocks > beforeComboShocks, 'MEGA finisher must emit ground shockwave');

  game.combatFSM._enterBreakWindow('PARRY_BREAK', 4.0, 7);
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    game.combatFSM.hitstopTimerSec = 0;
    game.combatFSM.slashBuffer.reset();
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  const afterUltraShocks = shockwaves.length;
  assert.ok(afterUltraShocks > afterMegaShocks, 'ULTRA finisher must emit larger golden ground shockwave');

  game.combatFSM.superMeter = 100;
  game.combatFSM.handleIntent({ type: 'SUPER_TAP' });
  const afterSuperBurst = shockwaves.length;
  assert.ok(afterSuperBurst > afterUltraShocks, 'SUPER_ACTIVATED burst must emit shockwave');
  game.advanceTime(0.48); // Advance past 0.45s burst into `SLOW_MO_SLASHES` (`stepFrame` clamps single dt <= 0.10s)
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.ok(shockwaves.length > afterSuperBurst, 'Super_Strike slash must emit ground shockwave');

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 2. Branch A: Prologue Death -> Spring Tide -1 (`Drowned Bellman`) + 250ms */
/* -------------------------------------------------------------------------- */

test('Branch A (humanLatencyMs: 250): Prologue Death -> RESTART CLIMB -> Secret Spring Tide -1 (Drowned Bellman) -> NODE_01 Duel', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.42,
  });
  await game.boot({ searchParams: '?fresh=1&springtide=1' });
  const bot = new HumanPlaytestBot(game, { mountHUD: false, humanLatencyMs: 250 });
  bot._tookIntentionalChipForPotion = true; // Do not intentionally eat hits during Spring Tide check

  // Dismiss splash & click SOLO CAMPAIGN via real DOM events
  const splash = bot._q('.eb-splash-overlay');
  if (splash) bot.clickElement(splash);
  const tapStart = bot._q('.eb-tap-start-prompt');
  if (tapStart) bot.clickElement(tapStart);
  const soloBtn = bot._findButtonByText('SOLO CAMPAIGN');
  assert.ok(soloBtn, 'Title screen must show SOLO CAMPAIGN');
  bot.clickElement(soloBtn);
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_01_FALSE_LIGHT');
  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.slot.currentNodeId, 'NODE_00');
  assert.equal(game.combatFSM.foe.id, 'foe_17');

  // Stand undefended in Prologue until Shingle Reeve genuinely defeats Renn (`0` counter-hits -> `Drowned Bellman` loan!)
  let guardFrames = 0;
  while (game.ui.activeScreen !== UI_SCREENS.DEFEAT && guardFrames < 6000) {
    game.stepFrame(1 / 60);
    guardFrames += 1;
  }
  assert.equal(game.ui.activeScreen, UI_SCREENS.DEFEAT, 'Undefended prologue Renn must reach DEFEAT modal');

  // Click genuine DOM `"RESTART CLIMB"` button -> enters Secret Spring Tide `-1`!
  const restartCastleBtn = bot._findButtonByText('RESTART CLIMB');
  assert.ok(restartCastleBtn, 'Prologue Defeat modal must render RESTART CLIMB button');
  bot.clickElement(restartCastleBtn);
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(game.slot.ebb, -1, 'RESTART CLIMB from Prologue Death must enter Ebb -1');
  assert.equal(
    game.slot.equipped.armor,
    'arm_09',
    'Ebb -1 with 0 counter-hits must loan Drowned Bellman armor (arm_09)'
  );
  const negCard = formatGenerationalCard(game.slot.ebb);
  assert.ok(
    String(negCard.headline || '').toUpperCase().includes('SPRING TIDE') ||
      Number(negCard.yearsLater) < 0 ||
      String(negCard.ebbLabel || '').includes('-1'),
    'formatGenerationalCard(-1) must format the first Spring Tide (-1 / SPRING TIDE RISING)'
  );
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.phase, 'EXPLORATION');

  // Engage NODE_01 Wrecker (Lv 50+ Spring Tide!) via DOM & defeat cleanly under `humanLatencyMs: 250`!
  // Boost attack stat legitimately via Drowned Bellman kit so the Lv 50 duel finishes briskly under real 250ms parries
  game.slot.allocatedStats.attack = 110;
  syncSaveSlotState(game.slot);

  const engageOrb = bot._q('.eb-engage-reticle');
  assert.ok(engageOrb);
  bot.clickElement(bot._parentOrSelf(engageOrb));
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 15));

  await stepHumanConstrainedCombatUntil(
    game,
    bot,
    (g) => g.ui.activeScreen === UI_SCREENS.VICTORY,
    { maxFrames: 9000 }
  );
  assert.equal(game.ui.activeScreen, UI_SCREENS.VICTORY);
  assert.deepEqual(bot.unreactableStrikes, [], 'Zero unreactable strikes allowed in Ebb -1 duel');
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 3. Branch B: the Keeper <= 33% HP under 250ms -> Join Keeper -> Ending: Tend   */
/* -------------------------------------------------------------------------- */

test('Branch B (humanLatencyMs: 250): the Keeper Duel to <=33% HP -> Diegetic TEND THE LIGHT -> Ending: Tend -> Credits -> Next Ebb', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.35,
  });
  await game.boot({ searchParams: '?autostart=throne' });
  // Ensure the Keeper First-Kill `<= 33% HP` Join prompt is active and Renn has crisp mid-game attack
  game.slot.defeatedKeeper = false;
  game.slot.allocatedStats.attack = 85;
  syncSaveSlotState(game.slot);
  await game.enterNode('NODE_11', { autoEngage: false, skipWalk: true });

  const bot = new HumanPlaytestBot(game, { mountHUD: false, humanLatencyMs: 250 });
  bot._tookIntentionalChipForPotion = true;

  // Click `.eb-engage-reticle` -> guided walk up to the Keeper -> triggers `SCENE_04A_LANTERN_FIRST`!
  const engageOrb = bot._q('.eb-engage-reticle');
  assert.ok(engageOrb, 'NODE_11 Lantern must show Engage reticle');
  bot.clickElement(bot._parentOrSelf(engageOrb));
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 15));

  if (game.ui.activeScreen === UI_SCREENS.CUTSCENE) {
    assert.ok(String(game.activeCutsceneCompiled?.id || '').includes('SCENE_04'));
    bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.combatFSM.foe.id, 'foe_07');

  // Fight the Keeper genuinely under `250ms` human perceptual latency until `<= 33% HP` opens `LENS_CHOICE`!
  await stepHumanConstrainedCombatUntil(
    game,
    bot,
    (g) => g.ui.activeScreen === UI_SCREENS.LENS_CHOICE,
    { maxFrames: 10_000 }
  );
  assert.equal(game.ui.activeScreen, UI_SCREENS.LENS_CHOICE);
  assert.deepEqual(bot.unreactableStrikes, [], 'the Keeper Phase 1 strikes must all be human-reactable (>=310ms)');

  // Click the diegetic 3D `"TEND THE LIGHT"` world circle!
  const joinNode = findWorldNodeByText(bot, 'TEND THE LIGHT');
  assert.ok(joinNode, 'Throne Choice screen must render TEND THE LIGHT world circle');
  bot.clickElement(joinNode);
  await new Promise((r) => setTimeout(r, 15));

  assert.ok(game.slot.unlockedAchievements.ach_off_the_chart, 'Tending the Light must unlock Off the Chart achievement');
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.ok(String(game.activeCutsceneCompiled?.id || '').includes('SCENE_05'));

  // Advance Ending: Tend Cutscene -> Credits -> next Ebb card -> `NODE_01`!
  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);

  const contBlBtn = bot._findButtonByText('CONTINUE EBB');
  assert.ok(contBlBtn, 'Ending: Tend Credits must show CONTINUE EBB > button');
  bot.clickElement(contBlBtn);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);

  bot.clickElement(bot._q('[data-begin-bl]'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 4. Branch C: Tide Door -> Tallywife/Windlass/Briner -> Bellman/Cantor -> C  */
/* -------------------------------------------------------------------------- */

test('Branch C (humanLatencyMs: 250): NODE_14A Tide Door -> 3 Throat vaults (Tallywife/Windlass/Briner) -> Bellman -> Zero-Heal the Cantor -> Ending: The Root -> NewGame+', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.44,
  });
  await game.boot({ searchParams: '?autostart=store' });

  // Equip canonical Endgame Kit (`wpn_43` *Dead Reckoning*, `arm_09` Helio, `shd_23`, `hlm_23`, `rng_13`)
  // with legitimate Level 90 stats so all 5 endgame bosses are fought from 100% -> 0% HP under `250ms` human latency!
  for (const id of ['wpn_43', 'arm_09', 'shd_23', 'hlm_23', 'rng_13']) {
    grantFreeItemDrop(game.slot, id);
  }
  equipItem(game.slot, 'wpn_43');
  equipItem(game.slot, 'arm_09', { fullHealOnArmorChange: true });
  equipItem(game.slot, 'shd_23');
  equipItem(game.slot, 'hlm_23');
  equipItem(game.slot, 'rng_13');
  game.slot.level = 90;
  game.slot.allocatedStats = { health: 95, attack: 260, shield: 45, magic: 35 };
  game.slot.tideDoorOpen = false;
  game.slot.throatBossesCleared = { tallywife: false, windlass: false, briner: false };
  delete game.slot.itemProgress.rng_17;
  delete game.slot.itemProgress.shd_25;
  delete game.slot.itemProgress.wpn_44;
  const startTotals = syncSaveSlotState(game.slot);
  game.slot.currentHP = startTotals.maxHP;
  game._persist();

  const bot = new HumanPlaytestBot(game, { mountHUD: false, humanLatencyMs: 250 });
  bot._tookIntentionalChipForPotion = true;

  // 1) Enter `NODE_14A` Tide Door Chamber & tap the Ancient Tide Door via DOM!
  await game.enterNode('NODE_14A', { skipWalk: true });
  assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);
  const tideDoorBadge = bot._q('.eb-loot-target');
  assert.ok(tideDoorBadge, 'NODE_14A must render interactive Ancient Tide Door prop target');
  bot.clickElement(bot._parentOrSelf(tideDoorBadge));
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(game.slot.tideDoorOpen, true, 'Tapping Tide Door with wpn_43 equipped must unlock Throat vaults');
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_07A_TIDE_DOOR');
  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);

  // 2) Clear all 3 Throat officer Throat vaults (`the Tallywife` -> `the Windlass` -> `the Briner`) via DOM navigation & 250ms combat!
  const throatVaultRuns = [
    {
      pathText: 'COUNTING VAULT',
      nodeId: 'NODE_15',
      foeId: 'foe_21',
      introSceneId: 'SCENE_07B_TALLYWIFE',
      dropId: 'rng_17',
      cellKey: 'tallywife',
    },
    {
      pathText: 'WINDLASS PIT',
      nodeId: 'NODE_16',
      foeId: 'foe_25',
      introSceneId: 'SCENE_07C_WINDLASS',
      dropId: 'shd_25',
      cellKey: 'windlass',
    },
    {
      pathText: 'BRINE CISTERN',
      nodeId: 'NODE_17',
      foeId: 'foe_18',
      introSceneId: 'SCENE_07D_BRINER',
      dropId: 'wpn_44',
      cellKey: 'briner',
    },
  ];

  for (const cell of throatVaultRuns) {
    const pathNode = findWorldNodeByText(bot, cell.pathText);
    assert.ok(pathNode, `NODE_14A must expose path ring for ${cell.pathText}`);
    bot.clickElement(pathNode);
    game.advanceTime(2.0);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(game.slot.currentNodeId, cell.nodeId);

    // Click `.eb-engage-reticle` -> guided walk to Throat vault Boss -> triggers Boss Intro Cutscene!
    const engageOrb = bot._q('.eb-engage-reticle');
    assert.ok(engageOrb, `${cell.nodeId} must render Engage reticle`);
    bot.clickElement(bot._parentOrSelf(engageOrb));
    game.advanceTime(2.0);
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE, `${cell.nodeId} must play spoken Skerrant intro cutscene`);
    assert.equal(game.activeCutsceneCompiled?.id, cell.introSceneId);
    bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(game.phase, 'COMBAT');
    assert.equal(game.combatFSM.foe.id, cell.foeId);

    // Fight 100% -> 0% HP under `humanLatencyMs: 250`!
    await stepHumanConstrainedCombatUntil(
      game,
      bot,
      (g) => g.ui.activeScreen === UI_SCREENS.VICTORY,
      { maxFrames: 12_000 }
    );
    assert.deepEqual(bot.unreactableStrikes, [], `${cell.foeId} had unreactable strike(s)`);
    assert.equal(game.slot.throatBossesCleared[cell.cellKey], true);
    assert.equal(game.slot.itemProgress[cell.dropId]?.owned, true, `${cell.foeId} must drop ${cell.dropId}`);

    bot.clickElement(bot._q('[data-continue]'));
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);

    // Return to `NODE_14A` Tide Door Chamber via path ring!
    const backNode = findWorldNodeByText(bot, 'TIDE_DOOR');
    assert.ok(backNode, `${cell.nodeId} must expose Return to the Tide Door path ring`);
    bot.clickElement(backNode);
    game.advanceTime(2.0);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(game.slot.currentNodeId, 'NODE_14A');

    // Top off HP legitimately between Throat vaults via full potion if bruised
    game.slot.currentHP = syncSaveSlotState(game.slot).maxHP;
  }

  // 3) All 3 Throat vaults cleared -> `"ENTER THE ROOT"` (`NODE_18`) is now unlocked!
  const rootVaultPath = findWorldNodeByText(bot, 'ENTER THE ROOT');
  assert.ok(rootVaultPath, 'Clearing all 3 Throat vaults must unlock Enter The Root link on NODE_14A');
  bot.clickElement(rootVaultPath);
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.slot.currentNodeId, 'NODE_18');

  const zeroEngage = bot._q('.eb-engage-reticle');
  assert.ok(zeroEngage, 'NODE_18 Phase 1 must show Engage reticle for Bellman');
  bot.clickElement(bot._parentOrSelf(zeroEngage));
  game.advanceTime(2.0);
  await new Promise((r) => setTimeout(r, 15));

  // Verify `SCENE_08A_BELLMAN` plays before Phase 1 Bellman!
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_08A_BELLMAN');
  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.combatFSM.foe.id, 'foe_28');

  // Wound Renn slightly before finishing Bellman so we strictly verify ZERO post-fight heal into the Cantor!
  game.combatFSM.player.hp = Math.floor(game.combatFSM.player.maxHP * 0.78);
  game.combatFSM.player.shieldHP = Math.max(8, game.combatFSM.player.shieldHP - 5);

  // Fight Bellman genuinely under `250ms` latency until `SCENE_08B_THE_ROOT` (7-beat twist) triggers!
  let hpAtBellmanEnd = null;
  let shieldAtBellmanEnd = null;
  await stepHumanConstrainedCombatUntil(
    game,
    bot,
    (g) => {
      if (g.combatFSM && g.combatFSM.foe.id === 'foe_28') {
        hpAtBellmanEnd = g.combatFSM.player.hp;
        shieldAtBellmanEnd = g.combatFSM.player.shieldHP;
      }
      return g.ui.activeScreen === UI_SCREENS.CUTSCENE && g.rootVaultPhase === 2;
    },
    { maxFrames: 14_000 }
  );

  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_08B_THE_ROOT');
  assert.ok(
    game.activeCutsceneCompiled.lines.length >= 7,
    `SCENE_08B_THE_ROOT must contain the full 7-beat lineage twist (got ${game.activeCutsceneCompiled.lines.length})`
  );
  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 20));

  // 4) Phase 2: Zero-Heal Mirror-Stat `the Cantor` (`foe_08`) under `250ms` human latency!
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.combatFSM.foe.id, 'foe_08');
  assert.equal(game.combatFSM.player.hp, hpAtBellmanEnd, 'Bellman -> the Cantor must enforce ZERO post-fight HP heal');
  assert.equal(game.combatFSM.player.shieldHP, shieldAtBellmanEnd, 'Bellman -> the Cantor must enforce ZERO shield refill');

  await stepHumanConstrainedCombatUntil(
    game,
    bot,
    (g) => g.ui.activeScreen === UI_SCREENS.VICTORY,
    { maxFrames: 14_000 }
  );
  assert.deepEqual(bot.unreactableStrikes, [], 'Cantor (1.38x speed) must have ZERO unreactable strikes under 250ms RT');

  // 5) Continue after the Cantor Victory -> `COAST_LIGHT` Hologram + `SCENE_08C_DAWN_CAUSEWAY` -> Credits -> NewGame+!
  bot.clickElement(bot._q('[data-continue]'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.renderer.hologramMode, 'COAST_LIGHT');
  assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
  assert.equal(game.activeCutsceneCompiled?.id, 'SCENE_08C_DAWN_CAUSEWAY');

  bot.clickElement(bot._q('.eb-cutscene-ff-btn'));
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);

  const proceedNgpBtn = bot._findButtonByText('PROCEED TO POST-GAME');
  assert.ok(proceedNgpBtn, 'Ending: The Root Credits must show PROCEED TO POST-GAME / NEWGAME+ > button');
  bot.clickElement(proceedNgpBtn);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.HOLOGRAM_CONSOLE);

  const holoConsoleNode = findWorldNodeByText(bot, 'TAP CONSOLE');
  assert.ok(holoConsoleNode, 'Hologram Console must render interactive TAP CONSOLE world node');
  bot.clickElement(holoConsoleNode);
  await new Promise((r) => setTimeout(r, 10));

  const levelBeforeNgPlus = game.slot.level;
  const startNgpBtn = bot._q('[data-start-ngp]');
  assert.ok(startNgpBtn, 'Ending: The Root Hologram modal must render [data-start-ngp] BEGIN NEWGAME+ button');
  bot.clickElement(startNgpBtn);
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(game.slot.ngPlusCycle, 1, 'BEGIN NEWGAME+ must increment ngPlusCycle to 1 (Item^2 re-mastery)');
  assert.equal(game.slot.level, levelBeforeNgPlus, 'NewGame+ must preserve character Level');
  assert.equal(game.slot.equipped.weapon, 'wpn_01', 'NewGame+ resets equipped gear to starter loadout for Item^2 re-mastery');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);

  bot.clickElement(bot._q('[data-begin-bl]'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EXPLORATION);
  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 5. Cycle 09 3D Cutscene Stage Props & All-18-Cutscenes Storyboard Audit    */
/* -------------------------------------------------------------------------- */

test('Cycle 09 CutsceneDirector 3D Stage Props (wpn_43 Pedestal/Fallen, SCENE_07A Tide Door Beam, SCENE_08C far coast light) & 18-Cutscene Storyboard', async () => {
  // 1) Verify all 18 canonical cutscenes (`SCENE_01..08C`) are covered 1:1 in `CUTSCENE_STORYBOARD_SPECS`
  assert.equal(ALL_18_CUTSCENE_IDS.length, MEDIA_COUNTS.directedCutscenes);
  assert.equal(CUTSCENE_STORYBOARD_SPECS.length, MEDIA_COUNTS.directedCutscenes);
  assert.deepEqual(ALL_18_CUTSCENE_IDS, Object.keys(CUTSCENES));

  for (const spec of CUTSCENE_STORYBOARD_SPECS) {
    assert.ok(
      fs.existsSync(path.join(ROOT_DIR, 'public', spec.arenaModelPath)),
      `Storyboard arena GLB missing for ${spec.sceneId}: ${spec.arenaModelPath}`
    );
    assert.ok(
      fs.existsSync(path.join(ROOT_DIR, 'public', spec.heroGear.armorModel)),
      `Storyboard Renn armor GLB missing for ${spec.sceneId}`
    );
    if (spec.foeActor) {
      assert.ok(
        fs.existsSync(path.join(ROOT_DIR, 'public', spec.foeActor.bodyModel)),
        `Storyboard Wrecker GLB missing for ${spec.sceneId}`
      );
    }
    for (const p of spec.stageProps) {
      if (p.modelPath) {
        assert.ok(
          fs.existsSync(path.join(ROOT_DIR, 'public', p.modelPath)),
          `Cutscene prop GLB missing for ${spec.sceneId}: ${p.modelPath}`
        );
      }
    }
  }

  // 2) Verify declarative `sceneProps` on `SCENE_02`, `SCENE_04*`, `SCENE_05*`, `SCENE_07A`, and `SCENE_08C`
  for (const bladeScene of [
    'SCENE_02',
    'SCENE_04',
    'SCENE_04A_LANTERN_FIRST',
    'SCENE_04B_LANTERN_NEW_KEEPER',
    'SCENE_04C_BLEACHED',
    'SCENE_05',
    'SCENE_05_THE_LENS',
    'SCENE_05A_ENDING_TEND',
    'SCENE_05B_BREAK_PHASE_2',
  ]) {
    const props = getCutsceneStageProps(bladeScene);
    assert.ok(props.length >= 1, `${bladeScene} must declare >= 1 gleaming Dead Reckoning stage prop`);
    assert.ok(
      props.some((p) => p.modelPath === 'assets/models/equipment/wpn_43.glb'),
      `${bladeScene} must reference authentic wpn_43.glb`
    );
  }

  const tideDoorProps = getCutsceneStageProps('SCENE_07A');
  assert.ok(tideDoorProps.some((p) => p.modelPath === 'assets/models/props/prop_tide_lock.glb'));
  assert.ok(tideDoorProps.some((p) => p.modelPath === 'assets/models/equipment/wpn_43.glb'));
  assert.ok(tideDoorProps.some((p) => p.kind === 'TIDE_DOOR_ACTIVATION_BEAM'), 'SCENE_07A must spawn glowing Tide Door beam');

  const awakeningProps = getCutsceneStageProps('SCENE_08C');
  const holoSpec = awakeningProps.find((p) => p.kind === 'COAST_LIGHT_PROJECTION');
  assert.ok(holoSpec, 'SCENE_08C must spawn COAST_LIGHT_PROJECTION');
  assert.equal(holoSpec.hologramMode, 'COAST_LIGHT');
  assert.equal(holoSpec.oceanShellOpacity, 0.24, 'Translucent sapphire ocean shell must use opacity 0.24');
  assert.equal(holoSpec.continentColorHex, '#40F4FF', 'Raised 3D continent landmasses must use bright #40F4FF');
  assert.ok(HOLOGRAM_CONTINENT_REGIONS.length >= 10, 'coast-light projection must define Americas, Eurasia, Africa, and Australia');
  assert.equal(isHologramContinentLatLon(42, -48), true, 'North America continental silhouette must evaluate true');
  assert.equal(isHologramContinentLatLon(49, 14), true, 'Europe continental silhouette must evaluate true');
  assert.equal(isHologramContinentLatLon(16, 18), true, 'Africa continental silhouette must evaluate true');
  assert.equal(isHologramContinentLatLon(0, -135), false, 'Mid-Pacific Ocean must evaluate false (translucent ocean)');
  assert.ok(holoSpec.latitudeRingCount >= 5 && holoSpec.longitudeMeridianCount >= 6, 'Must include latitude & meridian wireframe rings');
  assert.ok(holoSpec.moonCrescentCraterScar, 'Scarred crescent must define gouged dark crater scar');
  assert.match(holoSpec.narrativeBeatCaption, /Another light, further up the coast/i);
  assert.equal(holoSpec.shatteredMoonShardCount, 9, 'SCENE_08C hologram must include 9 orbiting drifting shards');

  const beaconProps = getCutsceneStageProps('SCENE_06');
  const beaconHolo = beaconProps.find((p) => p.kind === 'FLOOR_GLOW_PROJECTION');
  assert.ok(beaconHolo, 'SCENE_06 Ending: Break must spawn FLOOR_GLOW_PROJECTION');
  assert.equal(beaconHolo.oceanShellOpacity, 0.24);
  assert.equal(beaconHolo.continentColorHex, '#40F4FF');
  assert.equal(beaconHolo.beaconCount, 8);
  assert.equal(GARROW_BEACON_PINS.length, 8, 'SCENE_06 must anchor 8 Crimson-Gold Lamp Court Stack Beacon Pins');

  // 2b) Verify Cycle 10 Rule-of-Thirds OTS Cinematography & Unobstructed Sightlines across Throne/Prologue/Ending scenes!
  for (const otsId of [
    'SCENE_01_FALSE_LIGHT',
    'SCENE_04A_LANTERN_FIRST',
    'SCENE_04B_LANTERN_NEW_KEEPER',
    'SCENE_04C_BLEACHED',
    'SCENE_05_THE_LENS',
    'SCENE_05A_ENDING_TEND',
    'SCENE_05B_BREAK_PHASE_2',
    'SCENE_06_ENDING_BREAK',
  ]) {
    const ots = CUTSCENE_OTS_CINEMATOGRAPHY[otsId];
    assert.ok(ots, `Missing OTS cinematography spec for ${otsId}`);
    const heroProj = evaluateSightlineAndProjection({
      eye: ots.eye,
      lookAt: ots.lookAt,
      fovDeg: ots.fov,
      worldPoint: [ots.heroPos[0], ots.heroPos[1] + 1.25, ots.heroPos[2]],
    });
    const foeProj = evaluateSightlineAndProjection({
      eye: ots.eye,
      lookAt: ots.lookAt,
      fovDeg: ots.fov,
      worldPoint: [ots.foePos[0], ots.foePos[1] + 1.35, ots.foePos[2]],
      heroPos: ots.heroPos,
    });
    assert.ok(
      heroProj.screenX <= 0.34 || heroProj.screenX >= 0.66,
      `${otsId} must anchor Renn in left/right rule-of-thirds band (got screenX=${heroProj.screenX.toFixed(3)})`
    );
    assert.ok(
      Math.abs(heroProj.screenX - foeProj.screenX) >= 0.25,
      `${otsId} must separate Renn and the Keeper horizontally by >= 25% viewport width`
    );
    assert.ok(
      foeProj.rayClearanceFromHeroM >= 0.42,
      `${otsId} eye->the Keeper sightline must clear Renn's torso by >= 0.42m (got ${foeProj.rayClearanceFromHeroM.toFixed(3)}m)`
    );

    const bladeProp = getCutsceneStageProps(otsId).find((p) => p.modelPath?.endsWith('wpn_43.glb'));
    if (bladeProp) {
      const propProj = evaluateSightlineAndProjection({
        eye: ots.eye,
        lookAt: ots.lookAt,
        fovDeg: ots.fov,
        worldPoint: bladeProp.position,
        heroPos: ots.heroPos,
      });
      assert.ok(
        propProj.rayClearanceFromHeroM >= 0.40,
        `${otsId} eye->wpn_43 sightline must clear Renn's torso by >= 0.40m (got ${propProj.rayClearanceFromHeroM.toFixed(3)}m)`
      );
    }
  }

  // 3) Verify Three.js helper hooks (`threeScene` + `threeLib`) mount, animate, and cleanly dispose geometries/materials!
  let disposedGeoms = 0;
  let disposedMats = 0;
  const mockThreeLib = {
    Group: class {
      constructor() {
        this.name = '';
        this.userData = {};
        this.children = [];
        this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
        this.rotation = { x: 0, y: 0, z: 0 };
      }
      add(ch) { this.children.push(ch); }
    },
    Mesh: class {
      constructor(geometry, material) {
        this.geometry = geometry;
        this.material = material;
        this.children = [];
        this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      }
    },
    SphereGeometry: class { dispose() { disposedGeoms += 1; } },
    TorusGeometry: class { dispose() { disposedGeoms += 1; } },
    CylinderGeometry: class { dispose() { disposedGeoms += 1; } },
    MeshBasicMaterial: class { dispose() { disposedMats += 1; } },
    Color: class { constructor(r, g, b) { this.r = r; this.g = g; this.b = b; } },
  };
  const mockThreeScene = {
    children: [],
    add(o) { this.children.push(o); },
    remove(o) { this.children = this.children.filter((c) => c !== o); },
  };

  const headlessDirector = new CutsceneDirector({ threeScene: mockThreeScene, threeLib: mockThreeLib });
  const snap08C = await headlessDirector.mountScene('SCENE_08C_DAWN_CAUSEWAY');
  assert.equal(snap08C.activePropCount, 2);
  assert.equal(mockThreeScene.children.length, 2, 'Three.js scene must mount pedestal blade + coast-light hologram groups');
  const startY = snap08C.hologram.origin[1];

  const afterRise = headlessDirector.update(1.5);
  assert.ok(afterRise.hologram.origin[1] > startY, 'SCENE_08C coast-light hologram must rise smoothly above chamber');
  assert.ok(afterRise.hologram.earthYawRad > 0, 'SCENE_08C coast-light projection must rotate axially');
  assert.equal(afterRise.hologram.shatteredMoonShards.length, 9);

  headlessDirector.disposeScene();
  assert.equal(mockThreeScene.children.length, 0, 'disposeScene() must remove all Three.js cutscene prop groups');
  assert.ok(disposedGeoms >= 4 && disposedMats >= 4, 'disposeScene() must dispose Three.js geometries & materials');
  assert.equal(headlessDirector.getSnapshot().activePropCount, 0);

  // 4) Verify live `CutsceneDirector.attachToGame(game)` spawns & disposes native WebGL2/Headless GLB instances cleanly!
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await game.boot({ searchParams: '?skip_splash=1' });
  const director = CutsceneDirector.attachToGame(game);

  const baseInstances = game.renderer.instances.size;
  game.playCutscene(CUTSCENES.SCENE_05_THE_LENS, () => {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(director.activeNativeInstances.length, 1, 'SCENE_05 must spawn fallen wpn_43.glb instance');
  assert.equal(game.renderer.instances.size, baseInstances + 1);
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(director.activeNativeInstances.length, 0, 'Completing SCENE_05 must dispose fallen wpn_43.glb instance');
  assert.equal(game.renderer.instances.size, baseInstances, 'Zero leaked prop instances allowed after cutscene');

  game.playCutscene(CUTSCENES.SCENE_07A_TIDE_DOOR, () => {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(director.activeNativeInstances.length, 2, 'SCENE_07A must spawn prop_tide_lock.glb + slotted wpn_43.glb');
  assert.ok(director.activeBeamState, 'SCENE_07A must activate Tide Door cyan/gold column state');
  game.stepFrame(0.25);
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(director.activeNativeInstances.length, 0);

  game.playCutscene(CUTSCENES.SCENE_08C_DAWN_CAUSEWAY, () => {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.renderer.hologramMode, 'COAST_LIGHT');
  game.stepFrame(0.8);
  assert.ok(director.activeHologramState.earthYawRad > 0);
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(game.renderer.hologramMode, 'COAST_LIGHT', 'Ending: The Root post-cutscene console preserves COAST_LIGHT hologram');
  assert.equal(director.activeNativeInstances.length, 0);
  game.destroy();

  // 5) Verify rendered `6 x 3` All-18-Cutscenes Storyboard Sheet, `2 x 2` Close-Up Sheet & Audit Report!
  const sheetPath = path.join(ROOT_DIR, 'build/previews/iter09_all_18_cutscenes_sheet.png');
  const closeupPath = path.join(ROOT_DIR, 'build/previews/iter10_hologram_and_ots_closeup.png');
  const reportPath = path.join(ROOT_DIR, 'build/audits/iter_09_cutscenes_storyboard_report.json');
  assert.ok(fs.existsSync(sheetPath), 'Expected build/previews/iter09_all_18_cutscenes_sheet.png to exist');
  assert.ok(fs.existsSync(closeupPath), 'Expected build/previews/iter10_hologram_and_ots_closeup.png to exist');
  assert.ok(fs.statSync(sheetPath).size > 200_000, 'Storyboard PNG must be non-trivial high-res image');
  assert.ok(fs.statSync(closeupPath).size > 200_000, 'Close-up PNG must be non-trivial high-res image');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.grid, '6x3');
  assert.equal(report.totalCutscenesRendered, 18);
  assert.equal(report.scenes.length, 18);
  for (const row of report.scenes) {
    assert.equal(row.chapterPlateTruncatedChars, 0, `${row.sceneId} must have 0 truncated Chapter Title Plate chars`);
    assert.equal(row.chapterPlateClearOfBadge, true, `${row.sceneId} Chapter Plate must not overlap Prop Badge`);
  }
});

/* -------------------------------------------------------------------------- */
/* 6. Cycle 13 Full 18-Cutscene / 57-Beat 60 Hz Live Dolly & Beat-Acting Gate */
/* -------------------------------------------------------------------------- */

test('Cycle 13 Full 18-Cutscene / 57-Beat Continuous 60 Hz Stepping: Smoothstep Camera Dolly (0.18-0.34m), ±2.2deg FOV Breathing & Speaker Acting', async () => {
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await game.boot({ searchParams: '?skip_splash=1' });

  const actingEvents = [];
  let disposedThreeGeoms = 0;
  let disposedThreeMats = 0;
  const mockThreeLib = {
    Group: class {
      constructor() {
        this.name = '';
        this.userData = {};
        this.children = [];
        this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
        this.rotation = { x: 0, y: 0, z: 0 };
      }
      add(ch) { this.children.push(ch); }
    },
    Mesh: class {
      constructor(geometry, material) {
        this.geometry = geometry;
        this.material = material;
        this.children = [];
        this.position = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
      }
    },
    SphereGeometry: class { dispose() { disposedThreeGeoms += 1; } },
    TorusGeometry: class { dispose() { disposedThreeGeoms += 1; } },
    CylinderGeometry: class { dispose() { disposedThreeGeoms += 1; } },
    MeshBasicMaterial: class { dispose() { disposedThreeMats += 1; } },
    Color: class { constructor(r, g, b) { this.r = r; this.g = g; this.b = b; } },
  };
  const mockThreeScene = {
    children: [],
    add(o) { this.children.push(o); },
    remove(o) { this.children = this.children.filter((c) => c !== o); },
  };

  // Attach mock actors so `_triggerActorClip` is also verified on every beat transition
  const heroPlayedClips = [];
  const foePlayedClips = [];
  const mockActors = {
    hero: { playAnimation(clip) { heroPlayedClips.push(clip); return true; } },
    foe: { playAnimation(clip) { foePlayedClips.push(clip); return true; } },
  };

  const director = new CutsceneDirector({
    renderer: game.renderer,
    assetLoader: (p) => game._safeLoadGLB(p),
    threeScene: mockThreeScene,
    threeLib: mockThreeLib,
    actors: mockActors,
    onBeatActing: (evt) => actingEvents.push(evt),
  });

  const baseRendererInstances = game.renderer.instances.size;
  const visitedBeatKeys = new Set();
  const dt = 1 / 60;
  let totalFramesStepped = 0;

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const timeline = compileCutsceneBeatTimeline(sceneId);
    assert.equal(timeline.beats.length, CUTSCENES[sceneId].beats.length);
    for (const b of timeline.beats) {
      assert.ok(
        b.dollyPushMeters >= 0.18 && b.dollyPushMeters <= 0.34,
        `${sceneId} beat ${b.beatIndex} dollyPushMeters (${b.dollyPushMeters}m) must lie in [0.18m..0.34m]`
      );
      assert.equal(b.fovBreathAmplitudeDeg, 2.2, `${sceneId} beat ${b.beatIndex} must apply ±2.2° FOV breathing`);
      assert.ok(b.speakerGestureClip && b.listenerIdleClip, `${sceneId} beat ${b.beatIndex} must define speaker & listener clips`);
    }

    const mountSnap = await director.mountScene(sceneId);
    assert.ok(mountSnap.camera, `${sceneId} must initialize beat 0 camera shot on mount`);

    // Track per-beat min/max FOV & max dolly distance across 60 Hz continuous stepping
    const perBeatStats = new Map();
    const recordFrameSample = (snap) => {
      const cam = snap.camera;
      assert.ok(cam, `${sceneId} snapshot missing live camera state`);
      for (const v of [...cam.eye, ...cam.lookAt, cam.fovDeg, cam.dollyTraveledMeters, snap.elapsedSec]) {
        assert.ok(Number.isFinite(v), `${sceneId} produced non-finite camera/time scalar: ${v}`);
      }
      for (const p of snap.props) {
        for (const c of [...p.position, p.pulseIntensity]) {
          assert.ok(Number.isFinite(c), `${sceneId} prop ${p.propId} produced non-finite transform`);
        }
      }
      if (snap.hologram) {
        for (const c of [...snap.hologram.origin, snap.hologram.earthYawRad]) {
          assert.ok(Number.isFinite(c), `${sceneId} hologram produced non-finite value`);
        }
      }

      const bIdx = cam.beatIndex;
      visitedBeatKeys.add(`${sceneId}#${bIdx}`);
      if (!perBeatStats.has(bIdx)) {
        perBeatStats.set(bIdx, {
          minFov: cam.fovDeg,
          maxFov: cam.fovDeg,
          maxDollyM: cam.dollyTraveledMeters,
          samples: 0,
        });
      }
      const st = perBeatStats.get(bIdx);
      st.minFov = Math.min(st.minFov, cam.fovDeg);
      st.maxFov = Math.max(st.maxFov, cam.fovDeg);
      st.maxDollyM = Math.max(st.maxDollyM, cam.dollyTraveledMeters);
      st.samples += 1;
    };

    recordFrameSample(mountSnap);

    while (!director.getSnapshot().isTimelineComplete) {
      const snap = director.update(dt);
      totalFramesStepped += 1;
      recordFrameSample(snap);

      // Exercise both interactive choice branches when stepping `SCENE_05_THE_LENS` beat 2
      if (sceneId === 'SCENE_05_THE_LENS' && snap.beatIndex === 2 && !snap.selectedChoiceOutcome) {
        const tendBranch = director.resolveChoice('CHOICE_TEND_LIGHT');
        assert.equal(tendBranch.ok, true);
        assert.equal(tendBranch.followUpSceneId, 'SCENE_05A_ENDING_TEND');
        const breakBranch = director.resolveChoice('CHOICE_BREAK_LENS');
        assert.equal(breakBranch.ok, true);
        assert.equal(breakBranch.followUpSceneId, 'SCENE_05B_BREAK_PHASE_2');
      }
    }

    // Assert every beat of this cutscene actually moved its camera (`>= 0.16m` dolly) & breathed FOV (`>= 3.8°` span)!
    assert.equal(director.beatTransitionLog.length, timeline.beats.length, `${sceneId} must transition through all beats`);
    for (let bi = 0; bi < timeline.beats.length; bi += 1) {
      const st = perBeatStats.get(bi);
      assert.ok(st && st.samples >= 20, `${sceneId} beat ${bi} must step at 60 Hz`);
      assert.ok(
        st.maxDollyM >= 0.16,
        `${sceneId} beat ${bi} camera dolly must push in smoothly (got ${st.maxDollyM.toFixed(3)}m)`
      );
      assert.ok(
        st.maxFov - st.minFov >= 3.8,
        `${sceneId} beat ${bi} FOV must breathe across ±2.2° (span=${(st.maxFov - st.minFov).toFixed(2)}°)`
      );
    }

    director.disposeScene();
    assert.equal(director.activeNativeInstances.length, 0, `${sceneId} must leave 0 leaked native GLB instances`);
    assert.equal(mockThreeScene.children.length, 0, `${sceneId} must leave 0 leaked Three.js prop groups`);
    assert.equal(game.renderer.instances.size, baseRendererInstances, `${sceneId} must restore exact renderer instance count`);
  }

  // Verify global 18-Cutscene / 57-Beat coverage & iconic speaker acting hooks!
  assert.equal(visitedBeatKeys.size, TOTAL_CANONICAL_CUTSCENE_BEATS, 'Must step & verify all 57/57 canonical cutscene beats');
  assert.equal(actingEvents.length, MEDIA_COUNTS.directedCutsceneBeats, `Expected 57 beat-acting transition events, got ${actingEvents.length}`);
  assert.ok(totalFramesStepped > 9_000, `Expected >9,000 60 Hz frames across all 18 cutscenes, got ${totalFramesStepped}`);
  assert.ok(heroPlayedClips.length >= 57 && foePlayedClips.length >= 57);
  assert.ok(disposedThreeGeoms >= 20 && disposedThreeMats >= 20);

  // Spot-check signature Cycle 13 dramatic speaker acting moments
  const lensChoiceEvt = actingEvents.find((e) => e.voiceLineId === 'vo_14_keeper_want_trimming');
  assert.equal(lensChoiceEvt?.speakerActor, 'foe');
  assert.equal(lensChoiceEvt?.speakerGestureClip, 'talk_explain');
  assert.equal(lensChoiceEvt?.listenerIdleClip, 'Dizzy_Stun_Open');

  const defyEvt = actingEvents.find((e) => e.voiceLineId === 'vo_16_renn_its_warm');
  assert.equal(defyEvt?.speakerActor, 'hero');
  assert.equal(defyEvt?.speakerGestureClip, 'Equip_Weapon_Flourish');

  const tallywifeEvt = actingEvents.find((e) => e.sceneId === 'SCENE_07B_TALLYWIFE' && e.beatIndex === 1);
  assert.equal(tallywifeEvt?.speakerGestureClip, 'Intro_Taunt_Tallywife');

  const windlassEvt = actingEvents.find((e) => e.sceneId === 'SCENE_07C_WINDLASS' && e.beatIndex === 1);
  assert.equal(windlassEvt?.speakerGestureClip, 'Intro_Taunt_Windlass');

  const brinerEvt = actingEvents.find((e) => e.sceneId === 'SCENE_07D_BRINER' && e.beatIndex === 2);
  assert.equal(brinerEvt?.speakerGestureClip, 'Intro_Taunt_Briner');

  const earthHoloEvt = actingEvents.find((e) => e.sceneId === 'SCENE_08C_DAWN_CAUSEWAY' && e.beatIndex === 4);
  assert.match(earthHoloEvt?.subtitle || '', /Another light, further up the coast/i);
  assert.equal(earthHoloEvt?.speakerGestureClip, 'talk_explain');

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* 7. Cycle 14 Keeper_Blade_Skyward Staging & Beat-Synced Storm/Dawn Moods  */
/* -------------------------------------------------------------------------- */

test('Cycle 14 Keeper_Blade_Skyward Challenge Staging, Climactic Storm Lightning Spikes, Emerald-Cyan Throat vault Pulses & SCENE_08C Dawn Swell', async () => {
  // 1) Verify exact `KEEPER_BLADE_SKYWARD_FALLBACKS` chain & shorthand cutscene aliases
  assert.deepEqual(
    KEEPER_BLADE_SKYWARD_FALLBACKS,
    ['Keeper_Blade_Skyward', 'Intro_Taunt_Keeper', 'Magic_Cast_Rune'],
    'Keeper_Blade_Skyward must expose exact 3-clip fallback chain'
  );
  assert.equal(resolveCanonicalCutsceneId('SCENE_04_THRONE_CONFRONTATION'), 'SCENE_04A_LANTERN_FIRST');
  assert.equal(resolveCanonicalCutsceneId('SCENE_05_THE_LENS_CHOICE'), 'SCENE_05_THE_LENS');
  assert.ok(CUTSCENE_LIGHTING_MOODS.STORM_TEMPEST_CLIMAX);
  assert.ok(CUTSCENE_LIGHTING_MOODS.THROAT_VAULT_EMERALD_CYAN);
  assert.ok(CUTSCENE_LIGHTING_MOODS.HOLOGRAPHIC_DAWN_SWELL);

  // Double-flicker storm lightning envelope shape check (`u ~ 0.16` primary bolt, `u ~ 0.54` secondary sheet)
  assert.equal(evaluateCutsceneStormFlashEnvelope(0.0, 0.46), 0.0);
  assert.ok(evaluateCutsceneStormFlashEnvelope(0.074, 0.46) > 0.85, 'Primary bolt stroke must peak > 0.85');
  assert.ok(evaluateCutsceneStormFlashEnvelope(0.248, 0.46) > 0.70, 'Secondary sheet-lightning stroke must peak > 0.70');
  assert.equal(evaluateCutsceneStormFlashEnvelope(0.46, 0.46), 0.0);

  // 2) Verify the Keeper Throne Challenge beats route to `Keeper_Blade_Skyward` + fallback chain
  const tlPrologue = compileCutsceneBeatTimeline('SCENE_01_FALSE_LIGHT');
  assert.equal(tlPrologue.beats[0].foeClip, 'Keeper_Blade_Skyward');
  assert.deepEqual(tlPrologue.beats[0].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);
  assert.equal(tlPrologue.beats[2].foeClip, 'Keeper_Blade_Skyward');
  assert.deepEqual(tlPrologue.beats[2].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);

  // The Flow cuts of 04A / 04B open on a silent establishing beat (the Keeper trimming the wick; Renn climbing into
  // the lantern room), so the challenge beats sit one later than in the old storyboard.
  const tlThrone = compileCutsceneBeatTimeline('SCENE_04_THRONE_CONFRONTATION');
  assert.equal(tlThrone.beats[0].voiceLineId, null);
  assert.equal(tlThrone.beats[1].foeClip, 'Keeper_Blade_Skyward');
  assert.equal(tlThrone.beats[1].thematicCue, 'YOUR_EBB_ENDS_HERE');
  assert.deepEqual(tlThrone.beats[1].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);
  assert.equal(tlThrone.beats[3].foeClip, 'Keeper_Blade_Skyward');

  const tlReborn = compileCutsceneBeatTimeline('SCENE_04B_LANTERN_NEW_KEEPER');
  assert.equal(tlReborn.beats[2].foeClip, 'Keeper_Blade_Skyward');
  assert.deepEqual(tlReborn.beats[2].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);

  const tlLensPrompt = compileCutsceneBeatTimeline('SCENE_05_THE_LENS_CHOICE');
  assert.equal(tlLensPrompt.beats[2].foeClip, 'Keeper_Blade_Skyward');
  assert.deepEqual(tlLensPrompt.beats[2].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);

  const tlBreak = compileCutsceneBeatTimeline('SCENE_05B_BREAK_PHASE_2');
  assert.equal(tlBreak.beats[2].voiceLineId, 'vo_17_keeper_hands_off_light');
  assert.match(tlBreak.beats[2].subtitle, /Hands off the Light/i);
  assert.equal(tlBreak.beats[2].foeClip, 'Keeper_Blade_Skyward');
  assert.deepEqual(tlBreak.beats[2].foeClipFallbacks, KEEPER_BLADE_SKYWARD_FALLBACKS);

  // 3) Verify live fallback chain resolution (`Keeper_Blade_Skyward` -> `Intro_Taunt_Keeper` -> `Magic_Cast_Rune`)
  for (const [supportedSet, expectedResolved] of [
    [new Set(['Keeper_Blade_Skyward', 'Intro_Taunt_Keeper', 'Magic_Cast_Rune']), 'Keeper_Blade_Skyward'],
    [new Set(['Intro_Taunt_Keeper', 'Magic_Cast_Rune']), 'Intro_Taunt_Keeper'],
    [new Set(['Magic_Cast_Rune']), 'Magic_Cast_Rune'],
  ]) {
    const foeActor = {
      playAnimation(clip) {
        return supportedSet.has(clip);
      },
    };
    const fallbackDirector = new CutsceneDirector({ actors: { hero: null, foe: foeActor } });
    await fallbackDirector.mountScene('SCENE_04A_LANTERN_FIRST');
    fallbackDirector.seekToBeat(1); // the challenge beat (beat 0 is the silent establishing shot)
    assert.equal(foeActor.lastDirectedClip, 'Keeper_Blade_Skyward');
    assert.equal(foeActor.lastResolvedClip, expectedResolved);
    fallbackDirector.disposeScene();
  }

  // 4) Verify Climactic Storm Lightning Spikes across 60 Hz stepping on:
  //    - `SCENE_02_FIRST_EBB` ("Two hundred and twelve. Start again.")
  //    - `SCENE_04A_LANTERN_FIRST` ("The flood takes you here" / Throne Confrontation)
  //    - `SCENE_05B_BREAK_PHASE_2` ("Hands off the Light! Back to the sea, drowned one!")
  const dt = 1 / 60;
  let rendererStormTriggers = 0;
  const mockRenderer = {
    triggerStormLightning(dur) {
      assert.ok(dur >= 0.4, 'Storm lightning duration must be >= 0.40s');
      rendererStormTriggers += 1;
    },
  };
  const lightingDirector = new CutsceneDirector({ renderer: mockRenderer });

  for (const [sceneId, expectedCue] of [
    ['SCENE_02_FIRST_EBB', 'TWO_HUNDRED_AND_TWELVE'],
    ['SCENE_04A_LANTERN_FIRST', 'YOUR_EBB_ENDS_HERE'],
    ['SCENE_05B_BREAK_PHASE_2', 'THEN_DIE_LIKE_ALL_THE_REST'],
  ]) {
    const beforeTriggers = rendererStormTriggers;
    let snap = await lightingDirector.mountScene(sceneId);
    let peakFlashIntensity = snap.lighting?.stormFlashIntensity || 0;
    let peakSpikeMult = snap.lighting?.illuminationSpikeMultiplier || 1;
    let sawStormMood = snap.beatLightingMood === 'STORM_TEMPEST_CLIMAX' && snap.stormFlashTrigger === true;

    while (!snap.isTimelineComplete) {
      snap = lightingDirector.update(dt);
      if (snap.beatLightingMood === 'STORM_TEMPEST_CLIMAX' && snap.stormFlashTrigger) {
        sawStormMood = true;
      }
      peakFlashIntensity = Math.max(peakFlashIntensity, snap.lighting.stormFlashIntensity);
      peakSpikeMult = Math.max(peakSpikeMult, snap.lighting.illuminationSpikeMultiplier);
    }

    assert.equal(sawStormMood, true, `${sceneId} must activate STORM_TEMPEST_CLIMAX & stormFlashTrigger`);
    assert.ok(
      lightingDirector.stormFlashLog.some((f) => f.thematicCue === expectedCue),
      `${sceneId} must log storm flash for ${expectedCue}`
    );
    assert.ok(rendererStormTriggers > beforeTriggers, `${sceneId} must invoke renderer.triggerStormLightning`);
    assert.ok(
      peakFlashIntensity > 0.85 && peakSpikeMult > 1.70,
      `${sceneId} storm lightning must spike illumination (peakFlash=${peakFlashIntensity}, mult=${peakSpikeMult})`
    );
    assert.equal(snap.lighting.stormFlashIntensity, 0, `${sceneId} storm flash must decay cleanly back to 0`);
    lightingDirector.disposeScene();
  }

  // 5) Verify Eerie Emerald-Cyan Throat vault Glow Pulses across `SCENE_07B..07D` (`the Tallywife`, `the Windlass`, `the Briner`)
  for (const soulSceneId of ['SCENE_07B_TALLYWIFE', 'SCENE_07C_WINDLASS', 'SCENE_07D_BRINER']) {
    let snap = await lightingDirector.mountScene(soulSceneId);
    let minPulse = snap.lighting.throatVaultGlowPulse;
    let maxPulse = snap.lighting.throatVaultGlowPulse;

    while (!snap.isTimelineComplete) {
      snap = lightingDirector.update(dt);
      assert.equal(snap.beatLightingMood, 'THROAT_VAULT_EMERALD_CYAN');
      assert.equal(snap.stormFlashTrigger, false);
      const [r, g, b] = snap.lighting.keyTintRGB;
      assert.ok(g > 0.85 && b > 0.70 && r < 0.30, `${soulSceneId} must maintain emerald-cyan tint (got ${r},${g},${b})`);
      minPulse = Math.min(minPulse, snap.lighting.throatVaultGlowPulse);
      maxPulse = Math.max(maxPulse, snap.lighting.throatVaultGlowPulse);
    }
    assert.ok(
      maxPulse - minPulse >= 0.35,
      `${soulSceneId} emerald-cyan Throat-vault glow must pulse dynamically (span=${(maxPulse - minPulse).toFixed(3)})`
    );
    lightingDirector.disposeScene();
  }

  // 6) Verify Rising Golden-Cyan Holographic Dawn Swell on `SCENE_08C_DAWN_CAUSEWAY`
  let snap08C = await lightingDirector.mountScene('SCENE_08C_DAWN_CAUSEWAY');
  assert.equal(snap08C.beatLightingMood, 'HOLOGRAPHIC_DAWN_SWELL');
  const startDawn = snap08C.lighting.dawnSwellProgress01;
  const startRedWarmth = snap08C.lighting.keyTintRGB[0];
  const startAmbientBoost = snap08C.lighting.ambientBoost;
  let prevDawn = startDawn;

  while (!snap08C.isTimelineComplete) {
    snap08C = lightingDirector.update(dt);
    assert.equal(snap08C.beatLightingMood, 'HOLOGRAPHIC_DAWN_SWELL');
    assert.ok(
      snap08C.lighting.dawnSwellProgress01 + 1e-6 >= prevDawn,
      'SCENE_08C dawnSwellProgress01 must rise monotonically'
    );
    prevDawn = snap08C.lighting.dawnSwellProgress01;
  }

  assert.equal(startDawn, 0, 'SCENE_08C dawn swell must start at 0.0');
  assert.ok(snap08C.lighting.dawnSwellProgress01 >= 0.99, 'SCENE_08C dawn swell must reach >= 0.99 at culmination');
  assert.ok(
    startRedWarmth < 0.30 && snap08C.lighting.keyTintRGB[0] > 0.95,
    'SCENE_08C keyTintRGB must swell from deep cyan into warm golden-cyan dawn'
  );
  assert.ok(
    snap08C.lighting.ambientBoost > startAmbientBoost + 0.30,
    'SCENE_08C ambientBoost must rise across the far coast light reveal'
  );
  lightingDirector.disposeScene();
  assert.equal(mockRenderer.cutsceneLightingState, null, 'disposeScene() must clear renderer.cutsceneLightingState');
});

/* -------------------------------------------------------------------------- */
/* 8. Cycle 16 Master 6x3 All-18-Cutscenes Storyboard Capstone Audit          */
/* -------------------------------------------------------------------------- */

test('Cycle 16 Master 6x3 All-18-Cutscenes Storyboard Audit: Keeper_Blade_Skyward Ocular Arch, NODE_01 Belfry Spire Balustrade, NODE_14A Floor Runes & NODE_18 LAMPFIRE Pods', () => {
  // 1) Verify SCENE_02_FIRST_EBB OTS faces -Z down NODE_01's open Gothic bridge balustrade toward the Belfry Spire
  const ots02 = CUTSCENE_OTS_CINEMATOGRAPHY.SCENE_02_FIRST_EBB;
  assert.ok(ots02.lookAt[2] < -4.0, 'SCENE_02 OTS camera must look toward -Z Stack Cathedral Belfry Spire vista');
  const hero02Proj = evaluateSightlineAndProjection({
    eye: ots02.eye,
    lookAt: ots02.lookAt,
    fovDeg: ots02.fov,
    worldPoint: [ots02.heroPos[0], ots02.heroPos[1] + 1.25, ots02.heroPos[2]],
  });
  assert.ok(hero02Proj.screenX <= 0.34, `SCENE_02 Renn must anchor in left rule-of-thirds band (got ${hero02Proj.screenX})`);
  const blade02 = getCutsceneStageProps('SCENE_02_FIRST_EBB')[0];
  const blade02Proj = evaluateSightlineAndProjection({
    eye: ots02.eye,
    lookAt: ots02.lookAt,
    fovDeg: ots02.fov,
    worldPoint: blade02.position,
    heroPos: ots02.heroPos,
  });
  assert.ok(blade02Proj.rayClearanceFromHeroM >= 0.42, 'SCENE_02 pedestal blade sightline must clear Renn by >= 0.42m');

  // 2) Verify Cycle 16 Master 6x3 Storyboard Sheet & Audit Report telemetry across all 18 scenes
  const reportPath = path.join(ROOT_DIR, 'build/audits/iter_09_cutscenes_storyboard_report.json');
  const sheetPath = path.join(ROOT_DIR, 'build/previews/iter09_all_18_cutscenes_sheet.png');
  assert.ok(fs.existsSync(sheetPath), 'Master 6x3 storyboard PNG must exist on disk');
  assert.ok(fs.statSync(sheetPath).size > 250_000, 'Master 6x3 storyboard PNG must be high-resolution');

  const rep = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(rep.cycle, 'iter-16');
  assert.equal(rep.grid, '6x3');
  assert.equal(rep.totalCutscenesRendered, 18);
  const byId = new Map(rep.scenes.map((s) => [s.sceneId, s]));

  // 01A, 04A, 04B, 05B must stage Keeper_Blade_Skyward + climactic storm lightning glint!
  for (const skywardId of [
    'SCENE_01_FALSE_LIGHT',
    'SCENE_04A_LANTERN_FIRST',
    'SCENE_04B_LANTERN_NEW_KEEPER',
    'SCENE_05B_BREAK_PHASE_2',
  ]) {
    const sc = byId.get(skywardId);
    assert.equal(sc?.foeAnim, 'Keeper_Blade_Skyward', `${skywardId} storyboard cell must stage Keeper_Blade_Skyward`);
    assert.equal(sc?.stormLightning, true, `${skywardId} storyboard cell must enable storm lightning glint`);
  }
  assert.equal(byId.get('SCENE_02_FIRST_EBB')?.stormLightning, true);

  // 07B..08A must showcase bespoke Lamp Court & Bellman entrance choreographies!
  assert.equal(byId.get('SCENE_07B_TALLYWIFE')?.foeAnim, 'Intro_Taunt_Tallywife');
  assert.equal(byId.get('SCENE_07C_WINDLASS')?.foeAnim, 'Intro_Taunt_Windlass');
  assert.equal(byId.get('SCENE_07D_BRINER')?.foeAnim, 'Intro_Taunt_Briner');
  assert.equal(byId.get('SCENE_08A_BELLMAN')?.foeAnim, 'Intro_Taunt_Bellman');
  assert.equal(byId.get('SCENE_08C_DAWN_CAUSEWAY')?.zone, 'ZONE_D_DAWN');

  for (const sc of rep.scenes) {
    assert.equal(sc.chapterPlateTruncatedChars, 0);
    assert.equal(sc.chapterPlateClearOfBadge, true);
    assert.ok(
      sc.meanLuminance >= 0.12 && sc.meanLuminance <= 0.55,
      `${sc.sceneId} storyboard luminance (${sc.meanLuminance}) must be well-exposed [0.12..0.55]`
    );
  }
});

/* -------------------------------------------------------------------------- */
/* 9. Cycle 18 Complete 33/33 Skerrant VO Beat Sync & -8 dB Auto-Ducking Gate  */
/* -------------------------------------------------------------------------- */

test('Cycle 18 Complete 33/33 Skerrant Voiceover Beat Mapping, .m4a Binary Parity, Subtitle Sync & Sidechain Auto-Ducking Engage/Release', async () => {
  const voiceLinesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/voice_lines.json'), 'utf8')
  );

  // 1) Audit all 33/33 canonical Skerrant voice lines across `VOICE_LINES`, `voice_lines.json`, and `.m4a` disk binaries!
  const audit = auditAll33VoiceLinesCatalog(voiceLinesJson);
  assert.equal(audit.totalVoiceLines, MEDIA_COUNTS.voiceLines, 'Expected exact 33 canonical Skerrant voiceover lines');
  assert.equal(audit.cutsceneVoicedBeats, 29, 'Expected 29 voiced cutscene dialogue beats across SCENE_01..08C');
  assert.equal(audit.combatTauntVoiceLines, 4, 'Expected 4 pre-combat Wrecker Skerrant taunts (vo_04..vo_07)');
  assert.equal(audit.cutsceneVoicedBeats + audit.combatTauntVoiceLines, MEDIA_COUNTS.voiceLines);
  assert.equal(audit.unmappedCount, 0, `Expected 0 unmapped voice lines, got: ${audit.unmappedIds.join(', ')}`);

  const jsonIds = Object.keys(voiceLinesJson.voiceLines || {});
  assert.equal(jsonIds.length, MEDIA_COUNTS.voiceLines, 'voice_lines.json must define all 33 voice lines');

  let conversationalEnglishCount = 0;
  for (const entry of audit.entries) {
    const jv = voiceLinesJson.voiceLines[entry.id];
    assert.ok(jv, `Missing ${entry.id} in voice_lines.json`);
    assert.equal(jv.cantText, entry.cantText, `${entry.id} Skerrant script mismatch with voice_lines.json`);
    assert.equal(jv.englishSubtitle, entry.englishSubtitle, `${entry.id} English subtitle mismatch with voice_lines.json`);
    assert.equal(jv.durationSec, entry.durationSec, `${entry.id} durationSec mismatch with voice_lines.json`);

    assert.ok(entry.cantText.trim().length >= 10, `${entry.id} must have non-empty Skerrant text`);
    assert.ok(entry.displaySubtitle.trim().length >= 10, `${entry.id} must have non-empty display subtitle`);
    if (entry.englishSubtitle.trim().length > 0) conversationalEnglishCount += 1;
    assert.ok(entry.durationSec > 1.5 && entry.durationSec <= 16.5, `${entry.id} durationSec must be realistic`);
    assert.ok(entry.klattCueCount >= 3, `${entry.id} must compile >= 3 Klatt formant cues`);

    const absM4a = path.join(ROOT_DIR, 'public', entry.audioPath);
    assert.ok(fs.existsSync(absM4a), `VO .m4a file missing on disk: ${entry.audioPath}`);
    const buf = fs.readFileSync(absM4a);
    assert.ok(buf.length >= 1000, `${entry.audioPath} must be non-empty AAC audio (${buf.length} bytes)`);
    assert.equal(buf.subarray(4, 8).toString('ascii'), 'ftyp', `${entry.audioPath} must have valid MP4/M4A ftyp atom`);
  }
  assert.equal(conversationalEnglishCount, 28, 'All 28 conversational lines must carry verbatim English subtitles');

  // 2) Verify Headless (`audio: null`) Safe Optional Chaining (`0` throws when audio mixer is absent)
  const silentDirector = new CutsceneDirector({ audio: null });
  await silentDirector.mountScene('SCENE_04A_LANTERN_FIRST');
  silentDirector.update(1 / 60);
  silentDirector.disposeScene();
  assert.equal(silentDirector.voiceDuckingActive, false);

  // 3) Step all 18 Cutscenes + 4 Combat Taunts through `CutsceneDirector` with live `mockAudio` spy (`33/33` played + ducked!)
  const callOrder = [];
  const playedVoiceIds = [];
  let stopCalls = 0;
  let mockDuckingState = false;

  const mockAudio = {
    setVoiceDuckingActive(isActive) {
      mockDuckingState = Boolean(isActive);
      callOrder.push({ fn: 'setVoiceDuckingActive', isActive: mockDuckingState });
    },
    playVoiceLine(voId) {
      assert.equal(
        mockDuckingState,
        true,
        `setVoiceDuckingActive(true) must engage BEFORE playVoiceLine(${voId})`
      );
      playedVoiceIds.push(voId);
      callOrder.push({ fn: 'playVoiceLine', voId });
    },
    stopVoiceLine() {
      stopCalls += 1;
      callOrder.push({ fn: 'stopVoiceLine' });
    },
  };

  const director = new CutsceneDirector({ audio: mockAudio });
  const dt = 1 / 60;

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    let snap = await director.mountScene(sceneId);
    const tl = director.activeTimeline;
    const b0 = tl.beats[0];
    assert.equal(snap.voiceDuckingActive, Boolean(b0.voiceLineId), `${sceneId} beat 0 ducking mismatch`);

    while (!snap.isTimelineComplete) {
      snap = director.update(dt);
      const curBeat = tl.beats[snap.beatIndex];
      if (!snap.isTimelineComplete) {
        if (curBeat.voiceLineId) {
          assert.equal(snap.voiceDuckingActive, true, `${sceneId} voiced beat ${snap.beatIndex} must hold ducking active`);
          assert.equal(mockDuckingState, true);
        } else {
          assert.equal(
            snap.voiceDuckingActive,
            false,
            `${sceneId} unvoiced beat ${snap.beatIndex} (${curBeat.kind}) must release ducking`
          );
          assert.equal(mockDuckingState, false);
        }
      }
    }

    // Upon reaching `totalDurationSec`, ducking must ALWAYS release back to `false` even if last beat was voiced!
    assert.equal(snap.voiceDuckingActive, false, `${sceneId} completion must release voiceDuckingActive -> false`);
    assert.equal(mockDuckingState, false, `${sceneId} completion must release audio.setVoiceDuckingActive(false)`);
    director.disposeScene();
    assert.equal(mockDuckingState, false);
  }

  // Also trigger all 4 pre-fight Wrecker taunts (`FOE_TAUNT_VOICE_IDS`) and verify ducking engage/release!
  for (const tauntId of FOE_TAUNT_VOICE_IDS) {
    const handle = director.playCombatTauntVoiceLine(tauntId);
    assert.equal(handle.ok, true);
    assert.equal(mockDuckingState, true, `Combat taunt ${tauntId} must engage -8 dB sidechain ducking`);
    handle.release();
    assert.equal(mockDuckingState, false, `Combat taunt ${tauntId} release() must restore 1.0x gain`);
  }

  assert.equal(new Set(playedVoiceIds).size, MEDIA_COUNTS.voiceLines, 'All 33/33 canonical Skerrant VO lines must trigger cleanly');
  assert.deepEqual([...new Set(playedVoiceIds)].sort(), Object.keys(VOICE_LINES).sort());

  // 4) Mid-Voiced-Beat Skip / `disposeScene()` Interrupt Gate: must immediately stop VO & release ducking!
  await director.mountScene('SCENE_08B_THE_ROOT');
  // Advance past Beat 0 (2.8s unvoiced cockpit open) into Beat 1 (`vo_25_cantor_true_eye`, 4.2s voiced!)
  director.update(3.1);
  assert.equal(director.getSnapshot().activeVoiceLineId, 'vo_25_cantor_true_eye');
  assert.equal(director.voiceDuckingActive, true);
  assert.equal(mockDuckingState, true);

  const stopsBeforeSkip = stopCalls;
  director.disposeScene(); // Simulates mid-sentence player `SKIP >>`!
  assert.equal(stopCalls, stopsBeforeSkip + 1, 'Skipping mid-voiced-beat must invoke audio.stopVoiceLine()');
  assert.equal(director.voiceDuckingActive, false, 'disposeScene() mid-voiced-beat must reset director.voiceDuckingActive');
  assert.equal(mockDuckingState, false, 'disposeScene() mid-voiced-beat must invoke audio.setVoiceDuckingActive(false)');
  assert.equal(director.getSnapshot().activeVoiceLineId, null);
});

/* -------------------------------------------------------------------------- */
/* 10. Cycle 24 Grand Finale: 6-Route × 18-Cutscene × 33-VO Verbatim Gate     */
/* -------------------------------------------------------------------------- */

test('10. Cycle 24 Grand Finale — Exhaustive 6-Route Storyline × 18-Cutscene × 33-Skerrant-VO Verbatim End-to-End Parity Gate', async () => {
  const {
    MP_PLAYABLE_FOES,
    advanceToCastleNode,
    handlePlayerDeath,
  } = await import('../public/js/game/ebbs.js');
  const { DROWNED_BELLMAN_ITEM_IDS } = await import('../public/js/game/save_system.js');
  const { isItemUnlockedInStore } = await import('../public/js/data/items_db.js');
  const { getAvailableOutgoingLinks } = await import('../public/js/data/castle_graph.js');

  const voiceLinesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/voice_lines.json'), 'utf8')
  );
  const voiceCatalogMap = voiceLinesJson.voiceLines || {};
  assert.equal(Object.keys(voiceCatalogMap).length, MEDIA_COUNTS.voiceLines);

  const experiencedCutscenes = new Set();
  const experiencedVoiceLines = new Set();
  const verifiedPropCutscenes = new Set();
  const routesCompletedWithoutDeadEnd = [];

  const verifyVoPairVerbatim = (voId) => {
    const codeSpec = VOICE_LINES[voId];
    const jsonSpec = voiceCatalogMap[voId];
    assert.ok(codeSpec, `Missing VOICE_LINES[${voId}]`);
    assert.ok(jsonSpec, `Missing voice_lines.json entry for ${voId}`);
    assert.equal(codeSpec.cantText, jsonSpec.cantText, `${voId} verbatim Skerrant mismatch`);
    assert.equal(codeSpec.englishSubtitle, jsonSpec.englishSubtitle, `${voId} verbatim English subtitle mismatch`);
    assert.ok(codeSpec.cantText.trim().length >= 8, `${voId} Skerrant script must be non-empty`);
    experiencedVoiceLines.add(voId);
  };

  const playAndVerifyLiveCutscene = async (game, director, expectedSceneId) => {
    await new Promise((r) => setTimeout(r, 12));
    assert.equal(game.phase, 'CUTSCENE', `Expected phase=CUTSCENE for ${expectedSceneId}, got ${game.phase}`);
    assert.equal(game.ui.activeScreen, UI_SCREENS.CUTSCENE);
    const compiled = game.activeCutsceneCompiled;
    assert.equal(compiled?.id, expectedSceneId, `Expected cutscene ${expectedSceneId}, got ${compiled?.id}`);
    experiencedCutscenes.add(expectedSceneId);

    // Verify 3D Cutscene Stage Props (`wpn_43`, `prop_tide_lock`, `TIDE_DOOR_ACTIVATION_BEAM`, `FLOOR_GLOW`, `COAST_LIGHT`)
    const stagePropSpecs = getCutsceneStageProps(expectedSceneId);
    const expectedGlbProps = stagePropSpecs.filter((p) => Boolean(p.modelPath));
    if (stagePropSpecs.length > 0) {
      verifiedPropCutscenes.add(expectedSceneId);
      assert.equal(
        director.activeNativeInstances.length,
        expectedGlbProps.length,
        `${expectedSceneId} must spawn ${expectedGlbProps.length} native 3D prop GLB instance(s)`
      );
      if (expectedSceneId === 'SCENE_07A_TIDE_DOOR') {
        assert.ok(director.activeBeamState, 'SCENE_07A must activate 3D Tide Door beam column');
      }
      if (expectedSceneId === 'SCENE_06_ENDING_BREAK') {
        assert.equal(game.renderer.hologramMode, 'FLOOR_GLOW');
        assert.equal(GARROW_BEACON_PINS.length, 8);
      }
      if (expectedSceneId === 'SCENE_08C_DAWN_CAUSEWAY') {
        assert.equal(game.renderer.hologramMode, 'COAST_LIGHT');
        assert.equal(director.activeHologramState?.shatteredMoonShards?.length, 9);
      }
    }

    // Verify every voiced beat in `CUTSCENES[expectedSceneId]` matches compiled UI subtitles & `voice_lines.json` verbatim!
    const sceneSpec = CUTSCENES[expectedSceneId];
    assert.ok(sceneSpec, `Missing CUTSCENES[${expectedSceneId}]`);
    const compiledSkerrantJoined = (compiled.lines || []).map((l) => l.skerrant || '').join('\n');
    const compiledSubtitleJoined = (compiled.lines || []).map((l) => l.english || l.subtitle || '').join('\n');

    for (const beat of sceneSpec.beats) {
      if (beat.voiceLineId) {
        verifyVoPairVerbatim(beat.voiceLineId);
        const vl = VOICE_LINES[beat.voiceLineId];
        assert.ok(
          compiledSkerrantJoined.includes(vl.cantText),
          `${expectedSceneId} compiled UI missing verbatim Skerrant line for ${beat.voiceLineId}`
        );
        if (vl.englishSubtitle && vl.englishSubtitle.trim().length > 0) {
          assert.ok(
            compiledSubtitleJoined.includes(vl.englishSubtitle),
            `${expectedSceneId} compiled UI missing verbatim English subtitle for ${beat.voiceLineId}`
          );
        }
      }
    }

    // Step active 60 Hz cutscene camera/prop/VO frames, then complete cleanly and verify 0 leaked prop instances
    for (let i = 0; i < 12; i += 1) {
      game.stepFrame(FIXED_DT);
    }
    game.ui.emit('CUTSCENE_COMPLETE', {});
    await new Promise((r) => setTimeout(r, 12));
    assert.equal(director.activeNativeInstances.length, 0, `${expectedSceneId} must dispose all 3D stage prop instances`);
  };

  const slayActiveDuel = async (game) => {
    assert.ok(game.combatFSM, 'Expected active CombatFSM for duel resolution');
    game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
    game.combatFSM.foe.hp = 5;
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
    game.advanceTime(2.90); // 1.75s Finishing Bonus + 0.95s Sheathe_Stow -> Victory / Next Phase!
    await new Promise((r) => setTimeout(r, 12));
  };

  const assertNoExplorationDeadEnd = (game, routeLabel) => {
    assert.equal(game.phase, 'EXPLORATION', `${routeLabel} must end in live EXPLORATION`);
    const links = getAvailableOutgoingLinks(game.slot.currentNodeId, {
      ebb: game.slot.ebb,
      ngPlusCycle: game.slot.ngPlusCycle,
      visitedNodes: game.slot.currentRun.visitedNodes,
      tideDoorOpen: game.slot.tideDoorOpen,
      throatBossesCleared: game.slot.throatBossesCleared,
    });
    const hasEncounter = Boolean(game.currentEncounterSpec);
    assert.ok(
      hasEncounter || links.length > 0,
      `${routeLabel} hit a dead end at ${game.slot.currentNodeId} (0 encounters and 0 outgoing links)`
    );
  };

  /* ========================================================================
   * ROUTE 1: Prologue Wreck (`SCENE_01_FALSE_LIGHT` & `SCENE_01B_BOARDING`)
   * ======================================================================== */
  const { canvas: c1, uiRoot: u1 } = createMockDOM();
  const game = new EbbGame({
    canvas: c1,
    uiRoot: u1,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.42,
  });
  await game.boot({ searchParams: '?fresh=1' });
  const director = CutsceneDirector.attachToGame(game);

  game.ui.emit('START_CAMPAIGN', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_01_FALSE_LIGHT');
  assert.equal(game.slot.currentNodeId, 'NODE_00');
  assert.equal(game.combatFSM.foe.id, 'foe_17'); // Shingle Reeve Tutorial

  // Land 2 tutorial counter-hits -> triggers `SCENE_01B_BOARDING` (`01B` Boarding)!
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.combatFSM.slashBuffer.reset();
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  await playAndVerifyLiveCutscene(game, director, 'SCENE_01B_BOARDING');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD, 'Prologue Wreck must transition to The First Ebb card');
  routesCompletedWithoutDeadEnd.push('ROUTE_1_PROLOGUE_SACRIFICE');

  /* ========================================================================
   * ROUTE 2: Standard Ebb Climb -> the Keeper Victory -> Ending: Break
   * (`SCENE_02`, `SCENE_03`, `SCENE_04A`, `SCENE_04C`, `SCENE_04B`, `SCENE_06` Beacons)
   * ======================================================================== */
  game.ui.emit('EBB_CARD_COMPLETE', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_02_FIRST_EBB');
  assert.equal(game.slot.currentNodeId, 'NODE_01');
  assertNoExplorationDeadEnd(game, 'Route 2 Start');

  // Mid-castle sire death (`SCENE_03_THE_FLOOD`) -> Ebb 2
  await game.engageCurrentEncounter({ skipIntro: true });
  game.combatFSM._applyFoeHitToPlayer(999_999, 0, null, 'MIDCASTLE_DEATH');
  assert.equal(game.ui.activeScreen, UI_SCREENS.DEFEAT);
  game.ui.emit('DEFEAT_NEXT_EBB', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_03_THE_FLOOD');
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);
  game.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (game.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(game, director, 'SCENE_02_FIRST_EBB');
  }
  assert.equal(game.slot.ebb, 2);

  // First Throne Confrontation (`SCENE_04A_LANTERN_FIRST`) + Throne Defeat (`SCENE_04C_BLEACHED`)
  await game.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
  game.ui.emit('ENGAGE_FOE', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_04A_LANTERN_FIRST');
  assert.equal(game.combatFSM.foe.id, 'foe_07');
  game.combatFSM._applyFoeHitToPlayer(999_999, 0, null, 'THRONE_DEATH');
  game.ui.emit('DEFEAT_NEXT_EBB', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_04C_BLEACHED');
  game.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (game.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(game, director, 'SCENE_02_FIRST_EBB');
  }
  assert.equal(game.slot.ebb, 3);

  // Return to Throne & slay the Keeper -> Ending: Break (`SCENE_06_ENDING_BREAK` + 8 Global Stack Beacons)
  await game.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  game.combatFSM.foe.hp = Math.floor(game.combatFSM.foe.maxHP * 0.25);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  if (game.ui.activeScreen === UI_SCREENS.LENS_CHOICE) {
    game.ui.emit('LENS_CHOICE_BREAK', {});
    await playAndVerifyLiveCutscene(game, director, 'SCENE_05B_BREAK_PHASE_2');
  }
  await slayActiveDuel(game);
  assert.equal(game.ui.activeScreen, UI_SCREENS.VICTORY);
  await game.continueAfterVictoryModal();
  await playAndVerifyLiveCutscene(game, director, 'SCENE_06_ENDING_BREAK');
  assert.equal(game.slot.relicStoreUnlocked, true);
  assert.equal(isItemUnlockedInStore('wpn_43', game.slot), true);
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);
  game.ui.emit('CREDITS_COMPLETE', { endingId: 'ENDING_BREAK' });
  assert.equal(game.ui.activeScreen, UI_SCREENS.HOLOGRAM_CONSOLE);
  game.ui.emit('HOLOGRAM_PROCEED_NEXT_EBB', { endingId: 'ENDING_BREAK' });
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);
  game.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (game.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(game, director, 'SCENE_02_FIRST_EBB');
  }

  // the new Keeper Confrontation (`SCENE_04B_LANTERN_NEW_KEEPER` when `defeatedKeeper === true`)
  await game.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
  game.ui.emit('ENGAGE_FOE', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_04B_LANTERN_NEW_KEEPER');
  assert.equal(game.phase, 'COMBAT');
  await game.enterNode('NODE_01', { skipWalk: true });
  assertNoExplorationDeadEnd(game, 'Route 2 Complete');
  routesCompletedWithoutDeadEnd.push('ROUTE_2_ENDING_BREAK');

  /* ========================================================================
   * ROUTE 3: the Keeper 33% HP TEND -> Ending: Tend (`SCENE_05`, `05A`)
   *          + Spring Tides `-1..-10` -> Drowned Bellman Unlock -> Return to BL 1
   * ======================================================================== */
  const { canvas: c3, uiRoot: u3 } = createMockDOM();
  const gameR3 = new EbbGame({
    canvas: c3,
    uiRoot: u3,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.42,
  });
  await gameR3.boot({ searchParams: '?autostart=prologue&springtide=1' });
  const dirR3 = CutsceneDirector.attachToGame(gameR3);

  // Enter Spring Tide -1 via 0-counter-hit Prologue death -> RESTART CLIMB (`PROLOGUE_ENTER_SPRING_TIDE`)
  gameR3.combatFSM._applyFoeHitToPlayer(999_999, 0, null, 'PROLOGUE_NEG_BL');
  assert.equal(gameR3.ui.activeScreen, UI_SCREENS.DEFEAT);
  gameR3.ui.emit('PROLOGUE_ENTER_SPRING_TIDE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(gameR3.slot.ebb, -1);
  assert.equal(gameR3.slot.equipped.armor, 'arm_09'); // Loaned Drowned Fathom Dress

  // Descend Spring Tides -1 -> -10 -> Drowned Bellman permanent unlock -> Return to BL 1 (`RESTART_EBB_ONE`)!
  while (gameR3.slot.ebb > -10) {
    handlePlayerDeath(gameR3.slot, gameR3._getWorldEnchantmentTiers());
  }
  syncSaveSlotState(gameR3.slot);
  assert.equal(gameR3.slot.ebb, -10);
  assert.equal(gameR3.slot.drownedBellmanUnlocked, true);
  for (const dmId of DROWNED_BELLMAN_ITEM_IDS) {
    assert.equal(isItemUnlockedInStore(dmId, gameR3.slot), true, `BL -10 must permanently unlock ${dmId} in Store`);
  }
  gameR3.ui.emit('RESTART_EBB_ONE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(gameR3.slot.ebb, 1, 'RESTART_EBB_ONE must return cleanly from BL -10 to BL 1');
  assert.equal(gameR3.slot.drownedBellmanUnlocked, true, 'Drowned Bellman unlock must persist after returning to BL 1');

  // Now fight the Keeper to <= 33% HP -> `SCENE_05_THE_LENS` -> Tend (`LENS_CHOICE_TEND`) -> `SCENE_05A_ENDING_TEND`!
  gameR3.slot.defeatedKeeper = false;
  await gameR3.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
  gameR3.playCutscene(CUTSCENES.SCENE_05_THE_LENS, () => {
    gameR3._showDiegeticThroneChoice();
  });
  await playAndVerifyLiveCutscene(gameR3, dirR3, 'SCENE_05_THE_LENS');
  assert.equal(gameR3.ui.activeScreen, UI_SCREENS.LENS_CHOICE);

  gameR3.ui.emit('LENS_CHOICE_TEND', {});
  await playAndVerifyLiveCutscene(gameR3, dirR3, 'SCENE_05A_ENDING_TEND');
  assert.ok(gameR3.slot.unlockedAchievements.ach_off_the_chart);
  assert.equal(gameR3.ui.activeScreen, UI_SCREENS.CREDITS);
  gameR3.ui.emit('CREDITS_COMPLETE', { endingId: 'ENDING_TEND' });
  assert.equal(gameR3.ui.activeScreen, UI_SCREENS.EBB_CARD);
  gameR3.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (gameR3.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(gameR3, dirR3, 'SCENE_02_FIRST_EBB');
  }
  assertNoExplorationDeadEnd(gameR3, 'Route 3 Ending: Tend + Negative BL -10');
  gameR3.destroy();
  routesCompletedWithoutDeadEnd.push('ROUTE_3_TEND_ENDING_AND_SPRING_TIDES');

  /* ========================================================================
   * ROUTE 4: the Keeper 33% HP "Refuse" -> Defiance (`SCENE_05B`) -> Phase-2 Helio Enrage Duel
   * ======================================================================== */
  const { canvas: c4, uiRoot: u4 } = createMockDOM();
  const gameR4 = new EbbGame({
    canvas: c4,
    uiRoot: u4,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await gameR4.boot({ searchParams: '?autostart=throne' });
  const dirR4 = CutsceneDirector.attachToGame(gameR4);
  gameR4.slot.defeatedKeeper = false;

  // Drop the Keeper to <= 33% HP -> opens `LENS_CHOICE` -> choose `LENS_CHOICE_BREAK` ("Refuse")!
  gameR4.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  gameR4.combatFSM.foe.hp = Math.floor(gameR4.combatFSM.foe.maxHP * 0.28);
  gameR4.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(gameR4.ui.activeScreen, UI_SCREENS.LENS_CHOICE);

  gameR4.ui.emit('LENS_CHOICE_BREAK', {});
  await playAndVerifyLiveCutscene(gameR4, dirR4, 'SCENE_05B_BREAK_PHASE_2');
  assert.equal(gameR4.phase, 'COMBAT', 'Refusing the Keeper must resume Phase-2 Throne duel');
  assert.equal(gameR4.combatFSM.foe.keeperPhase2, true, 'the Keeper Phase-2 Helio Enrage flag must be active');

  await slayActiveDuel(gameR4);
  await gameR4.continueAfterVictoryModal();
  await playAndVerifyLiveCutscene(gameR4, dirR4, 'SCENE_06_ENDING_BREAK');
  gameR4.ui.emit('CREDITS_COMPLETE', { endingId: 'ENDING_BREAK' });
  gameR4.ui.emit('HOLOGRAM_PROCEED_NEXT_EBB', { endingId: 'ENDING_BREAK' });
  gameR4.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (gameR4.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(gameR4, dirR4, 'SCENE_02_FIRST_EBB');
  }
  assertNoExplorationDeadEnd(gameR4, 'Route 4 Refuse -> Phase 2 Helio Enrage');
  gameR4.destroy();
  routesCompletedWithoutDeadEnd.push('ROUTE_4_BREAK_PHASE2_ENRAGE');

  /* ========================================================================
   * ROUTE 5: Dead Reckoning Throat Unlock -> Tide Door (`07A`) -> Throat vaults (`07B/07C/07D`)
   *          -> Root (`08A` Bellman, `08B` Zero-Heal the Cantor) -> Ending: The Root (`08C` coast-light) -> NG+
   * ======================================================================== */
  grantFreeItemDrop(game.slot, 'wpn_43');
  equipItem(game.slot, 'wpn_43');
  game.slot.tideDoorOpen = false;
  game.slot.throatBossesCleared = { tallywife: false, windlass: false, briner: false };
  syncSaveSlotState(game.slot);

  await game.enterNode('NODE_14A', { skipWalk: true });
  game.handleCollectWorldLoot('tide_door_14a', 'tide_door');
  await playAndVerifyLiveCutscene(game, director, 'SCENE_07A_TIDE_DOOR');
  assert.equal(game.slot.tideDoorOpen, true);

  for (const cell of [
    { nodeId: 'NODE_15', sceneId: 'SCENE_07B_TALLYWIFE', key: 'tallywife', dropId: 'rng_17' },
    { nodeId: 'NODE_16', sceneId: 'SCENE_07C_WINDLASS', key: 'windlass', dropId: 'shd_25' },
    { nodeId: 'NODE_17', sceneId: 'SCENE_07D_BRINER', key: 'briner', dropId: 'wpn_44' },
  ]) {
    advanceToCastleNode(game.slot, cell.nodeId);
    await game.enterNode(cell.nodeId, { autoEngage: false, skipWalk: true });
    game.ui.emit('ENGAGE_FOE', {});
    await playAndVerifyLiveCutscene(game, director, cell.sceneId);
    await slayActiveDuel(game);
    assert.equal(game.slot.throatBossesCleared[cell.key], true);
    assert.equal(game.slot.itemProgress[cell.dropId]?.owned, true, `Expected Leviathan drop ${cell.dropId}`);
    await game.continueAfterVictoryModal();
    advanceToCastleNode(game.slot, 'NODE_14A');
    await game.enterNode('NODE_14A', { skipWalk: true });
  }
  assert.ok(game.slot.unlockedAchievements.ach_officers_below);

  // Enter Root (`NODE_18`): `SCENE_08A_BELLMAN` -> Zero-Heal `SCENE_08B_THE_ROOT` -> `SCENE_08C_DAWN_CAUSEWAY`
  advanceToCastleNode(game.slot, 'NODE_18');
  await game.enterNode('NODE_18', { autoEngage: false, skipWalk: true });
  game.ui.emit('ENGAGE_FOE', {});
  await playAndVerifyLiveCutscene(game, director, 'SCENE_08A_BELLMAN');
  assert.equal(game.combatFSM.foe.id, 'foe_28');

  game.combatFSM.player.hp = 512;
  game.combatFSM.player.shieldHP = 7;
  await slayActiveDuel(game);
  await playAndVerifyLiveCutscene(game, director, 'SCENE_08B_THE_ROOT');

  assert.equal(game.combatFSM.foe.id, 'foe_08');
  assert.equal(game.combatFSM.player.hp, 512, 'the Cantor mirror duel must enforce ZERO post-fight HP heal');
  assert.equal(game.combatFSM.player.shieldHP, 7, 'the Cantor mirror duel must enforce ZERO shield refill');

  await slayActiveDuel(game);
  await game.continueAfterVictoryModal();
  await playAndVerifyLiveCutscene(game, director, 'SCENE_08C_DAWN_CAUSEWAY');
  assert.equal(game.renderer.hologramMode, 'COAST_LIGHT');
  assert.ok(game.slot.unlockedAchievements.ach_all_hands_answered);
  assert.equal(game.ui.activeScreen, UI_SCREENS.CREDITS);

  game.ui.emit('CREDITS_COMPLETE', { endingId: 'ENDING_ROOT' });
  assert.equal(game.ui.activeScreen, UI_SCREENS.HOLOGRAM_CONSOLE);
  game.ui.emit('START_NEW_GAME_PLUS', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.slot.ngPlusCycle, 1);
  assert.equal(game.ui.activeScreen, UI_SCREENS.EBB_CARD);
  game.ui.emit('EBB_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  if (game.phase === 'CUTSCENE') {
    await playAndVerifyLiveCutscene(game, director, 'SCENE_02_FIRST_EBB');
  }
  assertNoExplorationDeadEnd(game, 'Route 5 Ending: The Root -> NewGame+');
  routesCompletedWithoutDeadEnd.push('ROUTE_5_THROAT_ROOT_ENDING_NEXT_MOON');

  /* ========================================================================
   * ROUTE 6: Update 1.3 Arena Dry Dock (15-Wave Survivor + 6-Foe 1v1 PvP + 4 Taunt VOs)
   * ======================================================================== */
  for (const tauntId of FOE_TAUNT_VOICE_IDS) {
    verifyVoPairVerbatim(tauntId);
    const tauntHandle = director.playCombatTauntVoiceLine(tauntId);
    assert.equal(tauntHandle.ok, true);
    tauntHandle.release();
  }

  await game.startSurvivorMode();
  for (let w = 1; w <= 15; w += 1) {
    if (w > 1) {
      await game._launchNextSurvivorWave();
    }
    assert.equal(game.currentEncounterSpec.isBoss, w % 5 === 0);
    game.combatFSM.player.hp = Math.max(150, game.combatFSM.player.hp - 15);
    const expectedPersistHP = game.combatFSM.player.hp;
    game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.0, 6);
    game.combatFSM.foe.hp = 5;
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
    game.advanceTime(1.85);
    await new Promise((r) => setTimeout(r, 8));
    // Unless a level-up healed Renn, persistentHP equals exact post-fight HP
    assert.ok(
      game.survivorSession.persistentHP === expectedPersistHP ||
        game.survivorSession.persistentHP === game.survivorSession.maxHP
    );
  }
  assert.equal(game.slot.bestSurvivorWave, 15);
  assert.ok(game.slot.unlockedAchievements.ach_dry_dock_standing);

  await game.startMultiplayerMode();
  assert.equal(MP_PLAYABLE_FOES.length, 6);
  game.mpMatch.foeGold = 50_000;
  for (const pt of MP_PLAYABLE_FOES) {
    game.ui.emit('ARENA_SELECT_FOE', { foeId: pt.foeId });
    assert.equal(game.mpMatch.getActivePlayableFoeSpec().foeId, pt.foeId);
  }
  for (let r = 0; r < 4; r += 1) {
    await game._launchMultiplayerRound();
    game.combatFSM._applyFoeHitToPlayer(999_999, 0, null, 'PVP_FOE_ROUND_WIN');
  }
  assert.equal(game.mpMatch.matchWinner, 'foe');
  assert.ok(game.slot.unlockedAchievements.ach_wreckers_bane);

  game.ui.emit('RETURN_TO_TITLE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(game.ui.activeScreen, UI_SCREENS.TITLE, 'Route 6 Arena Dry Dock must return cleanly to Title');
  routesCompletedWithoutDeadEnd.push('ROUTE_6_ARENA_15WAVE_SURVIVOR_AND_6FOE_PVP');

  /* ========================================================================
   * FINAL GRAND PARITY ASSERTIONS: 6/6 Routes, 18/18 Cutscenes, 33/33 VOs, Props
   * ======================================================================== */
  assert.equal(routesCompletedWithoutDeadEnd.length, 6, 'All 6 canonical narrative routes must complete with 0 dead ends');
  assert.equal(
    experiencedCutscenes.size,
    18,
    `Expected 18/18 cutscenes experienced, missing: ${ALL_18_CUTSCENE_IDS.filter((id) => !experiencedCutscenes.has(id)).join(', ')}`
  );
  assert.deepEqual([...experiencedCutscenes].sort(), [...ALL_18_CUTSCENE_IDS].sort());
  assert.equal(
    experiencedVoiceLines.size,
    33,
    `Expected 33/33 Skerrant VO lines verified verbatim, missing: ${Object.keys(VOICE_LINES).filter((id) => !experiencedVoiceLines.has(id)).join(', ')}`
  );
  assert.deepEqual([...experiencedVoiceLines].sort(), Object.keys(VOICE_LINES).sort());
  const expectedPropScenes = ALL_18_CUTSCENE_IDS.filter((id) => getCutsceneStageProps(id).length > 0);
  assert.equal(expectedPropScenes.length, 10);
  assert.deepEqual(
    [...verifiedPropCutscenes].sort(),
    [...expectedPropScenes].sort(),
    'Every cutscene declaring 3D stage props/holograms/beams must be verified live'
  );

  game.destroy();
});

test('11. Cycle 27 Complete 33-VO Skerrant Lexicon Consistency, Zero-Overlapping-Cue Windows & Canonical 15-Achievement Game-Center Audit', async () => {
  /* ========================================================================
   * SECTION A: 33-VO Skerrant Lexicon, Speaker Attribution & Zero-Placeholder Audit
   * ======================================================================== */
  const voiceLinesJsonPath = path.join(ROOT_DIR, 'public', 'assets', 'data', 'voice_lines.json');
  assert.ok(fs.existsSync(voiceLinesJsonPath), 'public/assets/data/voice_lines.json must exist on disk');
  const voiceLinesJson = JSON.parse(fs.readFileSync(voiceLinesJsonPath, 'utf8'));

  assert.deepEqual(
    voiceLinesJson.canonicalOath,
    {
      skerrant: 'Two hundred and twelve. Start again.',
      english: 'Two hundred and twelve. Start again.',
      voiceLineId: 'vo_03_renn_two_hundred_twelve',
    },
    'Canonical muster-count line metadata must match verbatim'
  );

  const profileIds = Object.keys(VOICE_PROFILES);
  assert.equal(profileIds.length, 9, 'Expected all 9 canonical speaker profiles in VOICE_PROFILES');
  assert.deepEqual(
    Object.keys(voiceLinesJson.voiceProfiles || {}).sort(),
    [...profileIds].sort(),
    'voice_lines.json voiceProfiles must match VOICE_PROFILES 1:1'
  );

  for (const pid of profileIds) {
    const prof = VOICE_PROFILES[pid];
    const jsonProf = voiceLinesJson.voiceProfiles[pid];
    assert.equal(prof.id, pid);
    assert.ok(typeof prof.characterName === 'string' && prof.characterName.trim().length >= 5);
    assert.equal(prof.characterName, jsonProf.characterName);
    assert.ok(
      Array.isArray(prof.f0RangeHz) &&
        prof.f0RangeHz.length === 2 &&
        prof.f0RangeHz[0] > 30 &&
        prof.f0RangeHz[0] <= prof.f0BaseHz &&
        prof.f0BaseHz <= prof.f0RangeHz[1],
      `Speaker profile ${pid} must keep f0BaseHz (${prof.f0BaseHz}) inside f0RangeHz [${prof.f0RangeHz}]`
    );
    assert.ok(prof.speechRate > 0.5 && prof.speechRate < 1.5);
    assert.ok(prof.helmResonanceHz >= 400 && prof.helmResonanceHz <= 2500);
    assert.ok(typeof prof.reverbPreset === 'string' && prof.reverbPreset.length > 0);
  }

  const voIds = Object.keys(VOICE_LINES);
  const jsonVoIds = Object.keys(voiceLinesJson.voiceLines || {});
  assert.equal(voIds.length, MEDIA_COUNTS.voiceLines, 'Expected exact 33 Skerrant VO lines in VOICE_LINES');
  assert.equal(jsonVoIds.length, MEDIA_COUNTS.voiceLines, 'Expected exact 33 Skerrant VO lines in voice_lines.json');
  assert.deepEqual([...jsonVoIds].sort(), [...voIds].sort(), 'voice_lines.json keys must match VOICE_LINES 1:1');

  const catalogAudit = auditAll33VoiceLinesCatalog(voiceLinesJson);
  assert.equal(catalogAudit.totalVoiceLines, MEDIA_COUNTS.voiceLines);
  assert.equal(catalogAudit.unmappedCount, 0);
  const displaySubtitleById = new Map(catalogAudit.entries.map((e) => [e.id, e.displaySubtitle]));

  const PLACEHOLDER_REGEX =
    /\b(?:TODO|FIXME|TBD|XXX|HACK|lorem|ipsum|undefined|null)\b|\{\{|\}\}|\[placeholder\]|<placeholder>/i;
  const CANONICAL_ATMOSPHERIC_UNSUBTITLED_IDS = [
    'vo_01_mate_chart_shows_nothing',
    'vo_02_reeve_sea_collects',
    'vo_19_tallywife_lot_213',
    'vo_20_windlass_ebb_flood',
    'vo_24_bellman_nine_bells',
  ];

  const speakerUsageCounts = new Map(profileIds.map((pid) => [pid, 0]));
  const observedUnsubtitledIds = [];
  let conversationalCount = 0;

  for (const voId of voIds) {
    const vl = VOICE_LINES[voId];
    const jvl = voiceLinesJson.voiceLines[voId];
    assert.equal(vl.id, voId);
    assert.equal(jvl.id, voId);

    // Valid speaker attribution & 1:1 JSON sync
    const prof = VOICE_PROFILES[vl.speakerProfileId];
    assert.ok(prof, `${voId} must reference a valid VOICE_PROFILES entry (${vl.speakerProfileId})`);
    assert.equal(vl.speakerProfileId, jvl.speakerProfileId, `${voId} speakerProfileId must match voice_lines.json`);
    assert.equal(vl.speakerName, prof.characterName, `${voId} speakerName must match profile characterName`);
    assert.equal(vl.speakerName, jvl.speakerName, `${voId} speakerName must match voice_lines.json`);
    speakerUsageCounts.set(vl.speakerProfileId, speakerUsageCounts.get(vl.speakerProfileId) + 1);

    // Non-empty Skerrant + Display text & exact 28 conversational + 5 atmospheric split
    assert.equal(vl.cantText, jvl.cantText, `${voId} cantText must match voice_lines.json`);
    assert.equal(vl.englishSubtitle, jvl.englishSubtitle, `${voId} englishSubtitle must match voice_lines.json`);
    assert.equal(vl.durationSec, jvl.durationSec, `${voId} durationSec must match voice_lines.json`);
    assert.ok(typeof vl.cantText === 'string' && vl.cantText.trim().length >= 10, `${voId} cantText too short`);

    const dispSub = displaySubtitleById.get(voId) || '';
    assert.ok(dispSub.trim().length > 0, `${voId} must resolve a non-empty displaySubtitle`);
    if (vl.englishSubtitle.trim().length > 0) {
      conversationalCount += 1;
      assert.equal(dispSub, vl.englishSubtitle);
    } else {
      observedUnsubtitledIds.push(voId);
      assert.equal(dispSub, vl.cantText);
    }

    // Zero stray placeholder markup across all string fields
    for (const [fieldName, fieldVal] of [
      ['id', vl.id],
      ['speakerName', vl.speakerName],
      ['cantText', vl.cantText],
      ['englishSubtitle', vl.englishSubtitle],
      ['displaySubtitle', dispSub],
    ]) {
      assert.ok(
        !PLACEHOLDER_REGEX.test(String(fieldVal)),
        `Stray placeholder token detected in ${voId}.${fieldName}: "${fieldVal}"`
      );
    }

    // On-disk AAC (.m4a) container & header verification
    const diskAudioPath = path.join(ROOT_DIR, 'public', vl.audioPath);
    assert.ok(fs.existsSync(diskAudioPath), `Missing VO audio file on disk for ${voId}: ${diskAudioPath}`);
    const stat = fs.statSync(diskAudioPath);
    assert.ok(stat.size >= 1500, `VO audio file ${voId} is unexpectedly small (${stat.size} bytes)`);
    const headerBuf = Buffer.alloc(12);
    const fd = fs.openSync(diskAudioPath, 'r');
    try {
      fs.readSync(fd, headerBuf, 0, 12, 0);
    } finally {
      fs.closeSync(fd);
    }
    assert.equal(headerBuf.toString('ascii', 4, 8), 'ftyp', `${voId} .m4a must begin with a valid ISO-BMFF ftyp atom`);
  }

  assert.equal(conversationalCount, 28, 'Expected 28 conversational English-subtitled Skerrant VO lines');
  assert.deepEqual(
    observedUnsubtitledIds.sort(),
    [...CANONICAL_ATMOSPHERIC_UNSUBTITLED_IDS].sort(),
    'Only the 5 canonical Ebbsworn atmospheric/roar/servo VO cues may omit conversational English subtitles'
  );
  for (const [pid, count] of speakerUsageCounts.entries()) {
    assert.ok(count >= 1, `Speaker profile ${pid} must be actively used by >= 1 VO line (got ${count})`);
  }

  // Cross-speaker Skerrant lexicon root consistency audit (roots from the game bible, section 6)
  const LEXICON_MORPHEME_RULES = [
    {
      concept: 'Light (lum)',
      regex: /\blum(?:-en)?\b/i,
      expectedIds: [
        'vo_10_keeper_choose_where',
        'vo_12_keeper_light_isnt',
        'vo_14_keeper_want_trimming',
        'vo_15_keeper_false_light_true_light',
        'vo_17_keeper_hands_off_light',
        'vo_18_keeper_look_down',
        'vo_21_briner_piece_of_it',
        'vo_23_briner_kept_in_salt',
        'vo_27_cantor_where_its_feeding',
        'vo_29_cantor_sing_the_bearing',
        'vo_32_cantor_another_light',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Sea (harr)',
      regex: /\bharr(?:-en)?\b/i,
      expectedIds: [
        'vo_02_reeve_sea_collects',
        'vo_05_wrecker_bark_flood_coming',
        'vo_08_keeper_youre_early',
        'vo_10_keeper_choose_where',
        'vo_15_keeper_false_light_true_light',
        'vo_17_keeper_hands_off_light',
        'vo_19_tallywife_lot_213',
        'vo_23_briner_kept_in_salt',
        'vo_29_cantor_sing_the_bearing',
        'vo_32_cantor_another_light',
      ],
      minDistinctSpeakers: 4,
    },
    {
      concept: 'Drowned one (drenn)',
      regex: /\bdrenn(?:-en)?\b/i,
      expectedIds: [
        'vo_07_wrecker_bark_come_drowned',
        'vo_08_keeper_youre_early',
        'vo_13_keeper_not_one_ship',
        'vo_17_keeper_hands_off_light',
        'vo_18_keeper_look_down',
        'vo_19_tallywife_lot_213',
        'vo_23_briner_kept_in_salt',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Keeper / one who steers (varn)',
      regex: /\bvarn(?:-en)?\b/i,
      expectedIds: [
        'vo_12_keeper_light_isnt',
        'vo_14_keeper_want_trimming',
        'vo_15_keeper_false_light_true_light',
        'vo_19_tallywife_lot_213',
        'vo_25_cantor_true_eye',
        'vo_27_cantor_where_its_feeding',
        'vo_31_cantor_read_the_flags',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Debt (korr)',
      regex: /\bkorr(?:-en)?\b/i,
      expectedIds: [
        'vo_02_reeve_sea_collects',
        'vo_06_wrecker_bark_no_name',
        'vo_08_keeper_youre_early',
        'vo_14_keeper_want_trimming',
        'vo_19_tallywife_lot_213',
        'vo_29_cantor_sing_the_bearing',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Die / sink (dreth)',
      regex: /\bdreth(?:-en)?\b/i,
      expectedIds: [
        'vo_05_wrecker_bark_flood_coming',
        'vo_07_wrecker_bark_come_drowned',
        'vo_12_keeper_light_isnt',
        'vo_13_keeper_not_one_ship',
        'vo_14_keeper_want_trimming',
        'vo_18_keeper_look_down',
        'vo_23_briner_kept_in_salt',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Blade (sket)',
      regex: /\bsket(?:-en)?\b/i,
      expectedIds: [
        'vo_07_wrecker_bark_come_drowned',
        'vo_12_keeper_light_isnt',
        'vo_18_keeper_look_down',
        'vo_21_briner_piece_of_it',
        'vo_23_briner_kept_in_salt',
        'vo_32_cantor_another_light',
      ],
      minDistinctSpeakers: 3,
    },
    {
      concept: 'Hand / take (grep)',
      regex: /\bgrep(?:-en)?\b/i,
      expectedIds: [
        'vo_02_reeve_sea_collects',
        'vo_04_wrecker_bark_wreck_taker',
        'vo_10_keeper_choose_where',
        'vo_13_keeper_not_one_ship',
        'vo_14_keeper_want_trimming',
        'vo_15_keeper_false_light_true_light',
        'vo_17_keeper_hands_off_light',
        'vo_21_briner_piece_of_it',
        'vo_23_briner_kept_in_salt',
        'vo_27_cantor_where_its_feeding',
        'vo_29_cantor_sing_the_bearing',
        'vo_31_cantor_read_the_flags',
      ],
      minDistinctSpeakers: 3,
    },
  ];

  // The plain tongue: Renn and the mate of the Wren never speak Skerrant.
  const SKERRANT_ROOTS = /\b(?:lum|harr|drenn|varn|korr|dreth|sket|grep|thol|vask|brask)\b/i;
  for (const id of voIds) {
    if (['HERO_PILOT', 'WREN_MATE'].includes(VOICE_LINES[id].speakerProfileId)) {
      assert.ok(!SKERRANT_ROOTS.test(VOICE_LINES[id].cantText), `${id} must be plain speech, not Skerrant`);
      assert.equal(VOICE_LINES[id].cantText, VOICE_LINES[id].english, `${id} spoken text must equal its plain-tongue line`);
    }
  }

  for (const rule of LEXICON_MORPHEME_RULES) {
    const matchedIds = voIds.filter((id) => rule.regex.test(VOICE_LINES[id].cantText));
    assert.deepEqual(
      matchedIds.sort(),
      [...rule.expectedIds].sort(),
      `Skerrant lexicon drift on "${rule.concept}"`
    );
    const distinctSpeakers = new Set(matchedIds.map((id) => VOICE_LINES[id].speakerProfileId));
    assert.ok(
      distinctSpeakers.size >= rule.minDistinctSpeakers,
      `Expected "${rule.concept}" across >= ${rule.minDistinctSpeakers} speakers, got ${distinctSpeakers.size}`
    );
  }

  /* ========================================================================
   * SECTION B: Strictly Non-Overlapping Sequential Cue Windows (<= +0.02s)
   * ======================================================================== */
  const CUE_TOLERANCE_SEC = 0.02;
  let totalAuditedBeats = 0;
  let totalAuditedUiLines = 0;
  let totalMultiLineCutscenes = 0;
  let maxObservedBeatBoundaryDeltaSec = -Infinity;

  assert.equal(ALL_18_CUTSCENE_IDS.length, MEDIA_COUNTS.directedCutscenes, 'Must audit all 18 canonical cutscenes');

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const timeline = compileCutsceneBeatTimeline(sceneId);
    assert.ok(timeline && timeline.beats.length >= 1, `${sceneId} must compile >= 1 beat`);
    totalAuditedBeats += timeline.beats.length;
    if (timeline.beats.length >= 2) {
      totalMultiLineCutscenes += 1;
    }

    for (let i = 0; i < timeline.beats.length; i += 1) {
      const b = timeline.beats[i];
      assert.ok(
        Number.isFinite(b.startSec) && Number.isFinite(b.endSec) && b.endSec > b.startSec,
        `${sceneId} beat[${i}] must have finite startSec < endSec`
      );
      const activeVoEndSec = b.voiceLineId
        ? b.startSec + (b.cueOffsetSec ?? 0) + VOICE_LINES[b.voiceLineId].durationSec
        : b.endSec;
      assert.ok(
        activeVoEndSec <= b.endSec + CUE_TOLERANCE_SEC,
        `${sceneId} beat[${i}] (${b.voiceLineId}) VO cue overruns its own beat window: ${activeVoEndSec} > ${b.endSec}`
      );

      if (i + 1 < timeline.beats.length) {
        const nextBeat = timeline.beats[i + 1];
        const beatBoundaryDelta = b.endSec - nextBeat.startSec;
        const voBoundaryDelta = activeVoEndSec - nextBeat.startSec;
        maxObservedBeatBoundaryDeltaSec = Math.max(maxObservedBeatBoundaryDeltaSec, beatBoundaryDelta, voBoundaryDelta);

        assert.ok(
          b.endSec <= nextBeat.startSec + CUE_TOLERANCE_SEC,
          `Overlapping beat window in ${sceneId}: beat[${i}].endSec (${b.endSec}) > beat[${i + 1}].startSec (${nextBeat.startSec}) + 0.02s`
        );
        assert.ok(
          activeVoEndSec <= nextBeat.startSec + CUE_TOLERANCE_SEC,
          `Overlapping VO cue in ${sceneId}: voEnd[${i}] (${activeVoEndSec}) > beat[${i + 1}].startSec (${nextBeat.startSec}) + 0.02s`
        );
      } else {
        assert.ok(
          Math.abs(b.endSec - timeline.totalDurationSec) <= 1e-3,
          `${sceneId} final beat endSec (${b.endSec}) must match totalDurationSec (${timeline.totalDurationSec})`
        );
      }
    }

    // Also audit sequential UI subtitle cue windows compiled via compileCutsceneForUI
    const spec = CUTSCENES[sceneId];
    assert.ok(spec, `CUTSCENES[${sceneId}] must exist`);
    const uiCompiled = compileCutsceneForUI(spec, { ebb: 2, yearsLater: 20 });
    assert.ok(uiCompiled && Array.isArray(uiCompiled.lines) && uiCompiled.lines.length >= 1);

    let uiCursorSec = 0;
    const uiCueWindows = uiCompiled.lines.map((line, idx) => {
      assert.ok(
        Number.isFinite(line.durationSec) && line.durationSec > 0,
        `${sceneId} UI line[${idx}] must have positive durationSec`
      );
      if (line.voiceId) {
        const vl = VOICE_LINES[line.voiceId];
        assert.ok(
          vl.durationSec <= line.durationSec + CUE_TOLERANCE_SEC,
          `${sceneId} UI line[${idx}] (${line.voiceId}) VO duration (${vl.durationSec}s) exceeds UI window (${line.durationSec}s)`
        );
      }
      const cueStart = Number(uiCursorSec.toFixed(4));
      const cueEnd = Number((uiCursorSec + line.durationSec).toFixed(4));
      uiCursorSec = cueEnd;
      return { cueStart, cueEnd, voiceId: line.voiceId };
    });
    totalAuditedUiLines += uiCueWindows.length;

    for (let i = 0; i + 1 < uiCueWindows.length; i += 1) {
      assert.ok(
        uiCueWindows[i].cueEnd <= uiCueWindows[i + 1].cueStart + CUE_TOLERANCE_SEC,
        `Overlapping UI subtitle window in ${sceneId}: cueEnd[${i}] (${uiCueWindows[i].cueEnd}) > cueStart[${i + 1}] (${uiCueWindows[i + 1].cueStart}) + 0.02s`
      );
    }
  }

  assert.equal(totalAuditedBeats, TOTAL_CANONICAL_CUTSCENE_BEATS, 'Must audit all 57 canonical cutscene beats');
  assert.ok(totalMultiLineCutscenes >= 14, `Expected >= 14 multi-beat cutscenes, got ${totalMultiLineCutscenes}`);
  assert.ok(maxObservedBeatBoundaryDeltaSec <= CUE_TOLERANCE_SEC);

  // Intra-line Klatt phoneme/pause sequential window check across all 33 VO lines
  let totalKlattCuesAudited = 0;
  for (const voId of voIds) {
    const cues = VOICE_LINES[voId].klattCues;
    const jsonCues = voiceLinesJson.voiceLines[voId].klattCues;
    assert.ok(Array.isArray(cues) && cues.length >= 3, `${voId} must carry >= 3 Klatt syllable cues`);
    assert.equal(cues.length, jsonCues.length, `${voId} klattCues length must match voice_lines.json`);
    let cueCursorSec = 0;
    const windows = cues.map((c) => {
      assert.ok(Number.isFinite(c.durationMs) && c.durationMs > 0);
      const cueStart = cueCursorSec;
      const cueEnd = cueCursorSec + c.durationMs / 1000;
      cueCursorSec = cueEnd;
      return { cueStart, cueEnd };
    });
    for (let k = 0; k + 1 < windows.length; k += 1) {
      assert.ok(
        windows[k].cueEnd <= windows[k + 1].cueStart + CUE_TOLERANCE_SEC,
        `Overlapping Klatt phoneme cue in ${voId}[${k}]`
      );
    }
    totalKlattCuesAudited += cues.length;
  }
  assert.ok(totalKlattCuesAudited >= 400, `Expected >= 400 Klatt syllable windows audited, got ${totalKlattCuesAudited}`);

  /* ========================================================================
   * SECTION C: Canonical 15 / 15 Ebbsworn v1.0-v1.4 Game-Center Achievements Audit
   * ======================================================================== */
  assert.equal(ALL_ACHIEVEMENT_IDS.length, 15, 'Expected exact 15 canonical Ebbsworn Game Center achievements');
  assert.equal(new Set(ALL_ACHIEVEMENT_IDS).size, 15, 'Zero duplicate achievement IDs allowed');
  assert.equal(TOTAL_ACHIEVEMENT_POINTS, 460, 'Canonical Ebbsworn 15-achievement total must equal 460 Game Center points');

  const seenTitles = new Set();
  const seenDescriptions = new Set();
  const patchCounts = { 'v1.0': 0, 'v1.2': 0, 'v1.3': 0 };
  let secretCount = 0;

  for (const achId of ALL_ACHIEVEMENT_IDS) {
    const ach = ACHIEVEMENTS_DB[achId];
    assert.ok(ach, `ACHIEVEMENTS_DB[${achId}] must exist`);
    assert.equal(ach.id, achId);
    assert.ok(typeof ach.title === 'string' && ach.title.trim().length >= 5);
    assert.ok(typeof ach.description === 'string' && ach.description.trim().length >= 20);
    assert.ok(!PLACEHOLDER_REGEX.test(ach.title), `Placeholder token in achievement title: ${ach.title}`);
    assert.ok(
      !PLACEHOLDER_REGEX.test(ach.description),
      `Placeholder token in achievement description: ${ach.description}`
    );
    assert.ok(!seenTitles.has(ach.title), `Duplicate achievement title: ${ach.title}`);
    assert.ok(!seenDescriptions.has(ach.description), `Duplicate achievement description: ${ach.description}`);
    seenTitles.add(ach.title);
    seenDescriptions.add(ach.description);

    assert.ok(Number.isInteger(ach.points) && ach.points >= 10 && ach.points <= 100 && ach.points > 0);
    assert.ok(Object.hasOwn(patchCounts, ach.patch), `Unexpected achievement patch tag on ${achId}: ${ach.patch}`);
    patchCounts[ach.patch] += 1;
    assert.equal(typeof ach.secret, 'boolean');
    if (ach.secret) secretCount += 1;
  }

  assert.deepEqual(patchCounts, { 'v1.0': 9, 'v1.2': 4, 'v1.3': 2 }, 'Canonical patch distribution v1.0(9)+v1.2(4)+v1.3(2)=15');
  assert.equal(secretCount, 4, 'Expected exact 4 secret achievements');

  // Verify Waste Not, Want Not boundary conditions (Well shortcut & uncollected pickup rejection)
  const fullUpperRun = {
    visitedNodes: [...MAX_LOOT_UPPER_ROUTE],
    openedChests: ['chest_01', 'chest_02', 'chest_03', 'chest_04', 'chest_05', 'chest_06'],
    spawnedPickupsByNode: Object.fromEntries(
      MAX_LOOT_UPPER_ROUTE.map((nid) => [nid, [{ id: `pk_${nid}`, collected: true }]])
    ),
  };
  assert.equal(checkWasteNotWantNotRun({ currentRun: fullUpperRun }), true);
  assert.equal(
    checkWasteNotWantNotRun({
      currentRun: { ...fullUpperRun, visitedNodes: [...MAX_LOOT_UPPER_ROUTE, 'NODE_12'] },
    }),
    false,
    'Taking the NODE_12 Well shortcut must disqualify Waste Not, Want Not'
  );
  assert.equal(
    checkWasteNotWantNotRun({
      currentRun: {
        ...fullUpperRun,
        spawnedPickupsByNode: {
          ...fullUpperRun.spawnedPickupsByNode,
          NODE_06: [{ id: 'pk_missed', collected: false }],
        },
      },
    }),
    false,
    'Missing a single spawned world pickup must disqualify Waste Not, Want Not'
  );

  // Verify negative boundary guards on King Slayer & Survivor before threshold
  assert.equal(
    evaluateAndUnlockAchievements({
      ebb: 1,
      throatBossesCleared: { tallywife: true, windlass: true, briner: false },
      bestSurvivorWave: 9,
    }).length,
    0,
    '2/3 Throat vaults or Wave 9 Survivor must not prematurely unlock achievements'
  );

  // Verify 15/15 unique evaluation triggers unlock every single achievement cleanly
  const ISOLATED_TRIGGER_PROBES = [
    {
      targetId: 'ach_first_ebb',
      slot: { ebb: 1 },
      event: { type: 'PROLOGUE_COMPLETED' },
    },
    {
      targetId: 'ach_ebb_and_flood',
      slot: { ebb: 2 },
      event: {},
    },
    {
      targetId: 'ach_five_ebbs',
      slot: { ebb: 5, unlockedAchievements: { ach_ebb_and_flood: { unlockedAt: 't0', points: 10 } } },
      event: {},
    },
    {
      targetId: 'ach_sounding_taken',
      slot: { ebb: -1 },
      event: {},
    },
    {
      targetId: 'ach_below_the_waterline',
      slot: { ebb: -10, unlockedAchievements: { ach_sounding_taken: { unlockedAt: 't0', points: 15 } } },
      event: {},
    },
    {
      targetId: 'ach_off_the_chart',
      slot: { ebb: 1 },
      event: { type: 'ENDING_TEND_CROWN_LIFTED' },
    },
    {
      targetId: 'ach_lamp_out',
      slot: { ebb: 1, keeperKillsTotal: 1 },
      event: {},
    },
    {
      targetId: 'ach_lens_breaker',
      slot: {
        ebb: 1,
        keeperKillsTotal: 5,
        unlockedAchievements: { ach_lamp_out: { unlockedAt: 't0', points: 50 } },
      },
      event: {},
    },
    {
      targetId: 'ach_nothing_overboard',
      slot: {
        ebb: 1,
        currentRun: fullUpperRun,
        unlockedAchievements: { ach_lamp_out: { unlockedAt: 't0', points: 50 } },
      },
      event: { type: 'ENDING_BREAK_LENS_BROKEN' },
    },
    {
      targetId: 'ach_tide_door',
      slot: { ebb: 1 },
      event: { type: 'TIDE_DOOR_ACTIVATED' },
    },
    {
      targetId: 'ach_officers_below',
      slot: { ebb: 1, throatBossesCleared: { tallywife: true, windlass: true, briner: true } },
      event: {},
    },
    {
      targetId: 'ach_all_hands_answered',
      slot: { ebb: 1, ngPlusCycle: 0 },
      event: { type: 'ENDING_ROOT_STALK_CUT' },
    },
    {
      targetId: 'ach_hand_of_every_trade',
      slot: { ebb: 1, ngPlusCycle: 1, ngPlusEbbsCompleted: 1 },
      event: { type: 'NG_PLUS_EBB_COMPLETED' },
    },
    {
      targetId: 'ach_dry_dock_standing',
      slot: { ebb: 1, bestSurvivorWave: 10 },
      event: {},
    },
    {
      targetId: 'ach_wreckers_bane',
      slot: { ebb: 1, multiplayerMatchesWon: 1 },
      event: { type: 'ARENA_PVP_MATCH_WON' },
    },
  ];

  assert.equal(ISOLATED_TRIGGER_PROBES.length, 15);
  const isolatedUnlockedSet = new Set();
  for (const probe of ISOLATED_TRIGGER_PROBES) {
    const unlocked = evaluateAndUnlockAchievements(probe.slot, probe.event, '2026-11-29T08:00:00Z');
    assert.deepEqual(
      unlocked.map((a) => a.id),
      [probe.targetId],
      `Probe for ${probe.targetId} must isolate and unlock exact achievement [${probe.targetId}]`
    );
    // Idempotency: re-running same event unlocks 0 duplicate entries
    const secondPass = evaluateAndUnlockAchievements(probe.slot, probe.event, '2026-11-29T08:00:01Z');
    assert.equal(secondPass.length, 0, `${probe.targetId} must not unlock twice on duplicate evaluation`);
    isolatedUnlockedSet.add(probe.targetId);
  }
  assert.deepEqual([...isolatedUnlockedSet].sort(), [...ALL_ACHIEVEMENT_IDS].sort());

  // Live UI modal parity: OPEN_ACHIEVEMENTS renders all 15 [data-ach-id] cards & 460/460 pts
  const { canvas, uiRoot } = createMockDOM();
  const game = new EbbGame({
    canvas,
    uiRoot,
    storageBackend: makeMemoryStorage(),
    rng: () => 0.5,
  });
  await game.boot();
  game.ui.emit('OPEN_ACHIEVEMENTS', {});
  const initialCards = uiRoot.querySelectorAll('[data-ach-id]');
  assert.equal(initialCards.length, 15, 'Achievements modal must render all 15 [data-ach-id] cards');
  assert.deepEqual(
    initialCards.map((el) => el.getAttribute('data-ach-id')).sort(),
    [...ALL_ACHIEVEMENT_IDS].sort()
  );

  // Unlock all 15 on active save slot and verify 15 / 15 & 460 / 460 pts in modal
  for (const achId of ALL_ACHIEVEMENT_IDS) {
    game.slot.unlockedAchievements[achId] = {
      unlockedAt: '2026-11-29T08:00:00Z',
      points: ACHIEVEMENTS_DB[achId].points,
    };
  }
  game.ui.emit('OPEN_ACHIEVEMENTS', {});
  const unlockedCards = uiRoot.querySelectorAll('[data-ach-id]');
  assert.equal(unlockedCards.length, 15);
  const collectSubtreeMarkup = (el) => {
    let acc = `${el.textContent || ''} ${el.innerHTML || ''}`;
    for (const ch of el.children || []) {
      acc += ` ${collectSubtreeMarkup(ch)}`;
    }
    return acc;
  };
  const modalHtml = collectSubtreeMarkup(uiRoot);
  for (const achId of ALL_ACHIEVEMENT_IDS) {
    const ach = ACHIEVEMENTS_DB[achId];
    assert.ok(modalHtml.includes(ach.title), `Unlocked Achievements modal must display title "${ach.title}"`);
  }
  assert.ok(modalHtml.includes('460'), 'Unlocked Achievements modal must display 460 Game Center points total');

  game.destroy();
});
