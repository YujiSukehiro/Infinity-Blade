/**
 * Infinity Blade (2010, v1.0–v1.4) — Full Human-Player Emulator & 60 Hz Telemetry Bot
 * (`public/js/qa/human_playtest_bot.js`)
 *
 * Drives a complete, non-partial human playthrough strictly via real DOM events
 * (`pointerdown` / `pointermove` / `pointerup` / `.click()` / `input`) on `<canvas>`
 * and UI buttons — ZERO cheat state mutations (`slot.gold`, `titan.hp`, `superMeter`,
 * or `combatFSM.state` are never mutated by the bot).
 *
 * Activated live in the browser via `?bot=human` (or `?playtest_bot=1`), mounting a
 * live `#ib-bot-hud` status pill and publishing `window.__IB_PLAYTEST_REPORT__`,
 * and also runnable deterministically at 60 Hz from Node.js / Three.js test suites
 * via `await bot.runFullPlaythrough()`.
 */

import { DIR, DIR_VECTORS, oppositeDir } from '../combat/gestures.js';
import {
  DUEL_STATES,
  HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
  classifyTitanStrikeFloorTier,
} from '../combat/combat_fsm.js';
import { GAMEPAD_BUTTONS } from '../input/gamepad_controller.js';
import { UI_SCREENS } from '../ui/ui_manager.js';

export function createSyntheticStandardGamepad({
  id = 'Xbox Wireless Controller (STANDARD GAMEPAD)',
  index = 0,
  onRumble = null,
} = {}) {
  const buttons = Array.from({ length: 16 }, () => ({
    pressed: false,
    touched: false,
    value: 0,
  }));
  const actuatorCalls = [];
  return {
    id,
    index,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons,
    actuatorCalls,
    vibrationActuator: {
      type: 'dual-rumble',
      playEffect(type, params) {
        const rec = { type, params: { ...params } };
        actuatorCalls.push(rec);
        if (actuatorCalls.length > 128) actuatorCalls.shift();
        onRumble?.(rec);
        return Promise.resolve('complete');
      },
    },
  };
}

export const PLAYTEST_STAGES = Object.freeze([
  '01_TITLE_AND_ACHIEVEMENTS',
  '02_START_SOLO_PROLOGUE_CUTSCENE',
  '03_PROLOGUE_DARK_KNIGHT_DUEL',
  '04_BLOODLINE_1_TRANSITION',
  '05_NODE_01_EXPLORATION_AND_3D_LOOT',
  '06_STORE_ALL_5_TABS_AND_TURNTABLE',
  '07_ENGAGE_UNSHEATHE_TRANSFER',
  '08_DEFLECT_SHIELD_HOLD_AND_DODGES',
  '09_PARRY_8WAY_SLASHES_AND_COMBOS',
  '10_FINISHING_BONUS_AND_VICTORY_SHEATHE',
  '11_PATH_FORK_TO_NEXT_ROOM',
  '12_STORE_STATS_POTION_AND_BUY_RING',
  '13_COMBAT_MAGIC_RUNE_DRAW',
  '14_COMBAT_STAB_SUPER_AND_PAUSE',
  '15_MULTI_ROOM_CASTLE_CLIMB',
  '16_BOSS_THRONE_AND_ENDING_B',
  '17_RETURN_TO_TITLE_SCREEN',
  '18_SURVIVOR_ARENA_WAVE',
  '19_MULTIPLAYER_1V1_LOBBY',
  '20_MULTIPLAYER_TITAN_COMBAT',
  '21_FINAL_TELEMETRY_AUDIT',
  '22_COMPLETE',
]);

const ALL_8_DIRS = Object.freeze([
  DIR.R,
  DIR.UR,
  DIR.U,
  DIR.UL,
  DIR.L,
  DIR.DL,
  DIR.D,
  DIR.DR,
]);

const DIR_LABELS = Object.freeze({
  [DIR.R]: 'R',
  [DIR.UR]: 'UR',
  [DIR.U]: 'U',
  [DIR.UL]: 'UL',
  [DIR.L]: 'L',
  [DIR.DL]: 'DL',
  [DIR.D]: 'D',
  [DIR.DR]: 'DR',
});

const COMBO_SEQUENCES = Object.freeze({
  HUGE: [DIR.L, DIR.R, DIR.L],
  MEGA: [DIR.L, DIR.L, DIR.R, DIR.R],
  ULTRA: [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L],
});

export class HumanPlaytestBot {
  constructor(
    game,
    {
      mountHUD = true,
      maxCampaignRooms = 12,
      includeBossClimb = true,
      includeArenaModes = true,
      humanLatencyMs = 0,
      inputProfile = 'TOUCH',
      gamepadState = null,
    } = {}
  ) {
    this.game = game;
    this.mountHUD = Boolean(mountHUD);
    this.maxCampaignRooms = maxCampaignRooms;
    this.includeBossClimb = Boolean(includeBossClimb);
    this.includeArenaModes = Boolean(includeArenaModes);
    this.humanLatencyMs = Math.max(0, Number(humanLatencyMs) || 0);
    this.humanLatencySec = this.humanLatencyMs / 1000;
    const explicitProfile = String(inputProfile || '').trim().toUpperCase();
    const rawSearch = String(
      this.game?.uiRoot?.ownerDocument?.defaultView?.location?.search ||
        globalThis.window?.location?.search ||
        globalThis.location?.search ||
        ''
    );
    let urlInputParam = '';
    if (rawSearch) {
      try {
        const sp = new URLSearchParams(rawSearch);
        urlInputParam = String(sp.get('input') || sp.get('bot_input') || '').trim().toUpperCase();
      } catch {
        // Ignore malformed URL query strings
      }
    }
    this.inputProfile =
      explicitProfile === 'GAMEPAD' || explicitProfile === 'KEYBOARD'
        ? explicitProfile
        : urlInputParam === 'GAMEPAD'
          ? 'GAMEPAD'
          : urlInputParam === 'KEYBOARD' || urlInputParam === 'MOUSE' || urlInputParam === 'DESKTOP'
            ? 'KEYBOARD'
            : 'TOUCH';
    this.isGamepadProfile = this.inputProfile === 'GAMEPAD';
    this.isKeyboardProfile = this.inputProfile === 'KEYBOARD';
    this._padState = gamepadState || null;
    this._pendingPadTapButtons = new Set();
    this._pendingPadStickReset = false;
    this._activePadHold = null; // { kind: 'BUTTON' | 'RS_X', btnIndex, remainSec }
    this._activeKeyHold = null; // { code, key, remainSec }
    this.gamepadRumblesObserved = 0;
    this.keyboardEventsDispatched = 0;
    this.wheelEventsDispatched = 0;
    this._lastRumbleRef = null;

    this.running = false;
    this.completed = false;
    this.stageIndex = 0;
    this.stageElapsedSec = 0;
    this.totalSimulatedSec = 0;
    this.framesSimulated = 0;
    this.cooldownSec = 0;

    // Frame-rate tracking
    this._fpsSamples = [];
    this.minFps = Infinity;

    // Telemetry sets & counters
    this.buttonsVerified = new Set();
    this.animationsVerified = new Set();
    this.titanAnimationsVerified = new Set();
    this.combosVerified = new Set();
    this.slashDirsVerified = new Set();
    this.storeTabsVerified = new Set();
    this.visitedNodes = new Set();
    this.socketTransitionsVerified = new Set();

    this.socketViolations = [];
    this.prematureCutoffs = [];
    this.unreactableStrikes = [];
    this.impossibleWindupDetails = [];
    this.impossibleWindupsObserved = 0;
    this.windupsAudited = 0;
    this.nanMatrices = 0;
    this.anomalies = [];

    // Cycle 16 Rich Tactical Combat Mastery Counters (strictly read-only telemetry)
    this.ripostesLanded = 0;
    this.dodgeCountersLanded = 0;
    this.parriesLanded = 0;
    this.dodgesSucceeded = 0;
    this.stabsLanded = 0;
    this.supersCast = 0;
    this.spellsCast = 0;
    this._processedEventIdxByLog = new WeakMap();
    this._prevDodgesByMetrics = new WeakMap();
    this._prevStabsByMetrics = new WeakMap();

    // Perceptual stimulus-onset tracking (`?human_latency=250`)
    this._trackedSwingRef = null;
    this._swingFirstSeenAtSec = 0;
    this._intentionalChipActiveOnSwing = false;
    this._trackedStabId = null;
    this._stabFirstSeenAtSec = 0;
    this._clashFirstSeenAtSec = null;

    // Internal gesture / hold / step sub-states
    this._activeHold = null; // { el, label, remainSec, pointerId }
    this._pendingRuneWaitSec = 0;
    this._storeStep = 0;
    this._storePhase2Step = 0;
    this._combatDrillStep = 0;
    this._comboQueue = [];
    this._nextDirCursor = 0;
    this._tookIntentionalChipForPotion = false;
    this._testedPauseInCombat = false;
    this._pauseDrillPendingResume = false;
    this._inspectClosePending = false;
    this._turntableVerifyPending = false;
    this._yawBeforeGamepadTurntable = 0;
    this._testedMagicCast = false;
    this._testedSuperMove = false;
    this._sawUnsheatheStowedStart = false;
    this._sawUnsheatheHandFinish = false;
    this._sawSheatheHandStart = false;
    this._sawSheatheBackFinish = false;
    this._titanPvpSwipes = 0;
    this._roomsCleared = 0;
    this._prevSirisAnim = null;
    this._lastKnownPhase = null;
    this._intentionalInterruptGraceSec = 0;

    this.hudEl = null;
  }

  get stage() {
    return PLAYTEST_STAGES[Math.min(this.stageIndex, PLAYTEST_STAGES.length - 1)];
  }

  _doc() {
    return (
      this.game.uiRoot?.ownerDocument ||
      this.game.canvas?.ownerDocument ||
      globalThis.document ||
      null
    );
  }

  _win() {
    const doc = this._doc();
    return doc?.defaultView || globalThis.window || null;
  }

  _ensureSyntheticGamepad() {
    if (!this.isGamepadProfile) return null;
    if (!this._padState) {
      const existing = this.game?.gamepad?.getActiveGamepad?.();
      if (existing && Array.isArray(existing.axes) && Array.isArray(existing.buttons)) {
        this._padState = existing;
      } else {
        this._padState = createSyntheticStandardGamepad();
        this.game?.gamepad?.setGamepadProvider?.(() => [this._padState]);
      }
    }
    return this._padState;
  }

  start() {
    if (this.running) return this;
    this.running = true;
    this.completed = false;
    this._ensureSyntheticGamepad();
    if (this.mountHUD) {
      this._mountStatusHUD();
    }
    this._publishReport();
    return this;
  }

  stop() {
    this._releaseActiveHold();
    this._releaseActiveKeyHold();
    this._releaseActiveGamepadHold();
    this._flushPendingGamepadPulses();
    this.running = false;
    this._publishReport();
  }

  destroy() {
    this.stop();
    this.hudEl?.remove?.();
    this.hudEl = null;
  }

  _advanceStage(nextStageName) {
    const idx = PLAYTEST_STAGES.indexOf(nextStageName);
    if (idx >= 0) {
      this.stageIndex = idx;
      this.stageElapsedSec = 0;
      this._updateStatusHUD();
      this._publishReport();
    }
  }

  _recordAnomaly(code, detail) {
    const msg = `${code}: ${detail}`;
    if (!this.anomalies.includes(msg)) {
      this.anomalies.push(msg);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Live `#ib-bot-hud` Status Pill & `window.__IB_PLAYTEST_REPORT__`         */
  /* ------------------------------------------------------------------------ */

  _mountStatusHUD() {
    const doc = this._doc();
    const host = this.game.uiRoot || doc?.body;
    if (!doc || !host || this.hudEl) return;
    const pill = doc.createElement('div');
    pill.id = 'ib-bot-hud';
    pill.style.cssText = [
      'position:fixed',
      'top:44px',
      'left:46%',
      'transform:translateX(-50%)',
      'z-index:9999',
      'padding:3px 9px',
      'border-radius:999px',
      'background:rgba(4, 12, 24, 0.88)',
      'border:1px solid rgba(92, 214, 255, 0.72)',
      'color:#dff6ff',
      'font:700 10px/1.2 system-ui, -apple-system, sans-serif',
      'white-space:nowrap',
      'letter-spacing:0.03em',
      'pointer-events:none',
      'box-shadow:0 2px 10px rgba(0,0,0,0.65)',
    ].join(';');
    pill.textContent = '[BOT] Initializing...';
    host.appendChild(pill);
    this.hudEl = pill;
  }

  _updateStatusHUD() {
    if (!this.hudEl) return;
    const statusTag = this.completed
      ? (this.anomalies.length === 0 ? 'PASS' : `WARN(${this.anomalies.length})`)
      : `Stage ${this.stageIndex + 1}/${PLAYTEST_STAGES.length}`;
    const fps = this._fpsSamples.length
      ? Math.round(this._fpsSamples[this._fpsSamples.length - 1])
      : 60;
    if (this.hudEl.dataset) {
      this.hudEl.dataset.anomalies = this.anomalies.join(' | ');
    }
    const errSuffix =
      this.anomalies.length > 0 ? ` [${this.anomalies[0].slice(0, 38)}]` : '';
    this.hudEl.textContent = `[BOT ${statusTag}] ${this.stage} • ${fps}fps • Btns:${this.buttonsVerified.size} Anims:${this.animationsVerified.size} • Err:${this.anomalies.length}${errSuffix}`;
  }

  getSummary() {
    return {
      completed: this.completed,
      currentStage: this.stage,
      stageIndex: this.stageIndex,
      totalStages: PLAYTEST_STAGES.length,
      framesSimulated: this.framesSimulated,
      totalSimulatedSec: +this.totalSimulatedSec.toFixed(2),
      inputProfile: this.inputProfile,
      humanLatencyMs: this.humanLatencyMs,
      gamepadRumblesObserved: this.gamepadRumblesObserved,
      keyboardEventsDispatched: this.keyboardEventsDispatched,
      wheelEventsDispatched: this.wheelEventsDispatched,
      roomsCleared: this._roomsCleared,
      ripostesLanded: this.ripostesLanded,
      dodgeCountersLanded: this.dodgeCountersLanded,
      parriesLanded: this.parriesLanded,
      dodgesSucceeded: this.dodgesSucceeded,
      stabsLanded: this.stabsLanded,
      supersCast: this.supersCast,
      spellsCast: this.spellsCast,
      impossibleWindupsObserved: this.impossibleWindupsObserved,
      windupsAudited: this.windupsAudited,
      unreactableStrikesCount: this.unreactableStrikes.length,
      anomaliesCount: this.anomalies.length,
      combosVerified: [...this.combosVerified],
      slashDirsVerified: [...this.slashDirsVerified],
    };
  }

  getReport() {
    const avgFps =
      this._fpsSamples.length > 0
        ? +(this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length).toFixed(1)
        : 60.0;
    const summary = this.getSummary();
    return {
      completed: this.completed,
      currentStage: this.stage,
      stageIndex: this.stageIndex,
      totalStages: PLAYTEST_STAGES.length,
      framesSimulated: this.framesSimulated,
      totalSimulatedSec: +this.totalSimulatedSec.toFixed(2),
      inputProfile: this.inputProfile,
      gamepadRumblesObserved: this.gamepadRumblesObserved,
      keyboardEventsDispatched: this.keyboardEventsDispatched,
      wheelEventsDispatched: this.wheelEventsDispatched,
      minFps: Number.isFinite(this.minFps) ? +this.minFps.toFixed(1) : 60.0,
      avgFps,
      roomsCleared: this._roomsCleared,
      visitedNodes: [...this.visitedNodes],
      buttonsVerified: [...this.buttonsVerified],
      animationsVerified: [...this.animationsVerified],
      titanAnimationsVerified: [...this.titanAnimationsVerified],
      storeTabsVerified: [...this.storeTabsVerified],
      slashDirsVerified: [...this.slashDirsVerified],
      combosVerified: [...this.combosVerified],
      socketTransitionsVerified: [...this.socketTransitionsVerified],
      socketViolations: [...this.socketViolations],
      prematureCutoffs: [...this.prematureCutoffs],
      humanLatencyMs: this.humanLatencyMs,
      ripostesLanded: this.ripostesLanded,
      dodgeCountersLanded: this.dodgeCountersLanded,
      parriesLanded: this.parriesLanded,
      dodgesSucceeded: this.dodgesSucceeded,
      stabsLanded: this.stabsLanded,
      supersCast: this.supersCast,
      spellsCast: this.spellsCast,
      impossibleWindupsObserved: this.impossibleWindupsObserved,
      impossibleWindupDetails: [...this.impossibleWindupDetails],
      windupsAudited: this.windupsAudited,
      unreactableStrikes: [...this.unreactableStrikes],
      nanMatrices: this.nanMatrices,
      anomalies: [...this.anomalies],
      summary,
    };
  }

  _publishReport() {
    const report = this.getReport();
    const win = this._win();
    if (win) {
      win.__IB_PLAYTEST_REPORT__ = report;
      win.__IB_PLAYTEST_BOT__ = this;
    }
    if (typeof globalThis.window !== 'undefined') {
      globalThis.window.__IB_PLAYTEST_REPORT__ = report;
      globalThis.window.__IB_PLAYTEST_BOT__ = this;
    }
    return report;
  }

  /* ------------------------------------------------------------------------ */
  /* Real DOM Pointer / Click / Drag / Canvas Gesture Dispatchers             */
  /* ------------------------------------------------------------------------ */

  _makeDOMEvent(type, init = {}) {
    const EventCtor = this._win()?.Event || globalThis.Event || null;
    if (typeof EventCtor === 'function') {
      const ev = new EventCtor(type, {
        bubbles: init.bubbles ?? true,
        cancelable: init.cancelable ?? true,
      });
      if (init.clientX !== undefined) ev.clientX = init.clientX;
      if (init.clientY !== undefined) ev.clientY = init.clientY;
      return ev;
    }
    return {
      type,
      target: init.target || null,
      bubbles: init.bubbles ?? true,
      cancelable: init.cancelable ?? true,
      preventDefault() {},
      stopPropagation() {},
    };
  }

  _defaultPointerType() {
    return this.isKeyboardProfile ? 'mouse' : 'touch';
  }

  _makePointerEvent(type, init = {}) {
    const win = this._win();
    const tsMs = init.timeStamp ?? Math.max(1, (this.totalSimulatedSec + 0.01) * 1000);
    const btnVal = init.button ?? 0;
    const buttonsVal =
      init.buttons ?? (type === 'pointerup' || type === 'pointercancel' ? 0 : btnVal === 2 ? 2 : 1);
    const defaultClientX = Math.round((this.game?._viewportWidth?.() || 932) * 0.5);
    const defaultClientY = Math.round((this.game?._viewportHeight?.() || 430) * 0.5);
    const ptrType = init.pointerType || this._defaultPointerType();
    const PointerEventCtor = win?.PointerEvent || globalThis.PointerEvent || null;
    if (typeof PointerEventCtor === 'function') {
      try {
        const ev = new PointerEventCtor(type, {
          bubbles: true,
          cancelable: true,
          pointerId: init.pointerId ?? 1,
          pointerType: ptrType,
          isPrimary: true,
          clientX: init.clientX ?? defaultClientX,
          clientY: init.clientY ?? defaultClientY,
          button: btnVal,
          buttons: buttonsVal,
        });
        try {
          Object.defineProperty(ev, 'timeStamp', { value: tsMs, configurable: true });
        } catch (_) {}
        return ev;
      } catch (_) {
        // Fall through to standard Event constructor
      }
    }

    const EventCtor = win?.Event || globalThis.Event || null;
    if (typeof EventCtor === 'function') {
      const ev = new EventCtor(type, { bubbles: true, cancelable: true });
      Object.assign(ev, {
        pointerId: init.pointerId ?? 1,
        pointerType: ptrType,
        isPrimary: true,
        clientX: init.clientX ?? defaultClientX,
        clientY: init.clientY ?? defaultClientY,
        button: btnVal,
        buttons: buttonsVal,
      });
      try {
        Object.defineProperty(ev, 'timeStamp', { value: tsMs, configurable: true });
      } catch (_) {}
      return ev;
    }

    return {
      type,
      bubbles: true,
      cancelable: true,
      pointerId: init.pointerId ?? 1,
      pointerType: ptrType,
      clientX: init.clientX ?? defaultClientX,
      clientY: init.clientY ?? defaultClientY,
      timeStamp: tsMs,
      button: btnVal,
      buttons: buttonsVal,
      preventDefault() {},
      stopPropagation() {},
    };
  }

  _makeKeyboardEvent(type, { code = '', key = '', shiftKey = false } = {}) {
    const win = this._win();
    const KeyEventCtor = win?.KeyboardEvent || globalThis.KeyboardEvent || null;
    if (typeof KeyEventCtor === 'function') {
      try {
        return new KeyEventCtor(type, {
          bubbles: true,
          cancelable: true,
          code,
          key,
          shiftKey: Boolean(shiftKey),
          repeat: false,
        });
      } catch (_) {
        // Fall through to standard Event constructor
      }
    }
    const EventCtor = win?.Event || globalThis.Event || null;
    if (typeof EventCtor === 'function') {
      const ev = new EventCtor(type, { bubbles: true, cancelable: true });
      Object.assign(ev, { code, key, shiftKey: Boolean(shiftKey), repeat: false });
      return ev;
    }
    return {
      type,
      code,
      key,
      shiftKey: Boolean(shiftKey),
      repeat: false,
      bubbles: true,
      cancelable: true,
      preventDefault() {},
      stopPropagation() {},
    };
  }

  tapKey(code, key = '', verifyKey = null) {
    const win = this._win();
    if (!win || typeof win.dispatchEvent !== 'function') return false;
    this._intentionalInterruptGraceSec = 0.18;
    const shiftKey = code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Shift';
    win.dispatchEvent(this._makeKeyboardEvent('keydown', { code, key, shiftKey }));
    win.dispatchEvent(this._makeKeyboardEvent('keyup', { code, key, shiftKey }));
    this.keyboardEventsDispatched += 2;
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  beginHoldKey(code, key = '', durationSec = 0.28, verifyKey = null) {
    const win = this._win();
    if (!win || typeof win.dispatchEvent !== 'function') return false;
    this._releaseActiveKeyHold();
    this._intentionalInterruptGraceSec = 0.18;
    const shiftKey = code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Shift';
    win.dispatchEvent(this._makeKeyboardEvent('keydown', { code, key, shiftKey }));
    this.keyboardEventsDispatched += 1;
    this._activeKeyHold = { code, key, shiftKey, remainSec: durationSec };
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  _releaseActiveKeyHold() {
    if (!this._activeKeyHold) return;
    const { code, key, shiftKey } = this._activeKeyHold;
    this._activeKeyHold = null;
    this._intentionalInterruptGraceSec = 0.18;
    const win = this._win();
    if (win && typeof win.dispatchEvent === 'function') {
      win.dispatchEvent(this._makeKeyboardEvent('keyup', { code, key, shiftKey }));
      this.keyboardEventsDispatched += 1;
    }
  }

  wheelCanvas({ deltaX = 160, deltaY = 0 } = {}, verifyKey = null) {
    const canvas = this.game.canvas;
    if (!canvas || typeof canvas.dispatchEvent !== 'function') return false;
    const win = this._win();
    const W = this.game._viewportWidth();
    const H = this.game._viewportHeight();
    const clientX = Math.round(W * 0.65);
    const clientY = Math.round(H * 0.50);
    let ev = null;
    const WheelEventCtor = win?.WheelEvent || globalThis.WheelEvent || null;
    if (typeof WheelEventCtor === 'function') {
      try {
        ev = new WheelEventCtor('wheel', {
          bubbles: true,
          cancelable: true,
          deltaX,
          deltaY,
          deltaMode: 0,
          clientX,
          clientY,
        });
      } catch (_) {
        ev = null;
      }
    }
    if (!ev) {
      ev = this._makeDOMEvent('wheel', { bubbles: true, cancelable: true, clientX, clientY });
      Object.assign(ev, { deltaX, deltaY, deltaMode: 0 });
    }
    canvas.dispatchEvent(ev);
    this.wheelEventsDispatched += 1;
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  _elementCenter(el) {
    const rect = el?.getBoundingClientRect?.();
    if (rect && rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left + rect.width * 0.5,
        y: rect.top + rect.height * 0.5,
      };
    }
    return {
      x: this.game._viewportWidth() * 0.5,
      y: this.game._viewportHeight() * 0.5,
    };
  }

  clickElement(el, verifyKey = null) {
    if (!el || el.disabled) return false;
    this._intentionalInterruptGraceSec = 0.18;
    const { x, y } = this._elementCenter(el);
    el.dispatchEvent?.(this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 2 }));
    el.dispatchEvent?.(this._makePointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 2 }));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent?.(this._makeDOMEvent('click', { clientX: x, clientY: y, target: el, bubbles: true }));
    }
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  beginHoldElement(el, durationSec, verifyKey, pointerId = 11) {
    if (!el) return false;
    this._releaseActiveHold();
    this._intentionalInterruptGraceSec = 0.18;
    const { x, y } = this._elementCenter(el);
    el.dispatchEvent?.(this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId }));
    this._activeHold = { el, remainSec: durationSec, pointerId, x, y };
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  _releaseActiveHold() {
    if (!this._activeHold) return;
    const { el, pointerId, x, y } = this._activeHold;
    this._activeHold = null;
    this._intentionalInterruptGraceSec = 0.18;
    const upEvt = this._makePointerEvent('pointerup', { clientX: x, clientY: y, pointerId });
    el?.dispatchEvent?.(upEvt);
    this._win()?.dispatchEvent?.(upEvt);
  }

  tapCanvas(screenX, screenY, verifyKey = null) {
    const canvas = this.game.canvas;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0 };
    const cx = rect.left + screenX;
    const cy = rect.top + screenY;
    const panLayer = this._q('[data-exp-pan-layer]');
    const targetSurface = this.game.phase === 'EXPLORATION' && panLayer ? panLayer : canvas;
    targetSurface.dispatchEvent?.(this._makePointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 5 }));
    targetSurface.dispatchEvent?.(this._makePointerEvent('pointerup', { clientX: cx, clientY: cy, pointerId: 5 }));
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  _panExplorationTowardPoint(worldPt) {
    const cam = this.game?.renderer?.camera;
    if (!cam || !worldPt) return false;
    const dx = worldPt[0] - cam.eye[0];
    const dz = worldPt[2] - cam.eye[2];
    const dotRight = dx * cam.camRight[0] + dz * cam.camRight[2];
    const dirSign = dotRight >= 0 ? 1 : -1;
    if (this.isGamepadProfile) {
      return this.beginHoldGamepadRightStickX(dirSign * 0.85, 0.22, 'explore_pan_look');
    }
    if (this.isKeyboardProfile) {
      return this.beginHoldKey(dirSign > 0 ? 'ArrowRight' : 'ArrowLeft', dirSign > 0 ? 'ArrowRight' : 'ArrowLeft', 0.22, 'explore_pan_look');
    }
    const panLayer = this._q('[data-exp-pan-layer]') || this.game.canvas;
    return this.dragElementHorizontal(panLayer, dirSign * 145, 'explore_pan_look');
  }

  /* ------------------------------------------------------------------------ */
  /* Synthetic W3C Standard Gamepad Physical Actuators (`inputProfile=GAMEPAD`)*/
  /* ------------------------------------------------------------------------ */

  _setPadButton(btnIndex, pressed) {
    const pad = this._ensureSyntheticGamepad();
    if (!pad || !pad.buttons[btnIndex]) return false;
    const on = Boolean(pressed);
    pad.buttons[btnIndex].pressed = on;
    pad.buttons[btnIndex].touched = on;
    pad.buttons[btnIndex].value = on ? 1 : 0;
    return true;
  }

  _flushPendingGamepadPulses() {
    if (!this._padState) return;
    if (this._pendingPadTapButtons.size > 0) {
      for (const btnIdx of this._pendingPadTapButtons) {
        if (this._activePadHold?.kind === 'BUTTON' && this._activePadHold.btnIndex === btnIdx) {
          continue;
        }
        if (this._padState.buttons[btnIdx]) {
          this._padState.buttons[btnIdx].pressed = false;
          this._padState.buttons[btnIdx].touched = false;
          this._padState.buttons[btnIdx].value = 0;
        }
      }
      this._pendingPadTapButtons.clear();
    }
    if (this._pendingPadStickReset && this._activePadHold?.kind !== 'RS_X') {
      this._padState.axes[2] = 0;
      this._padState.axes[3] = 0;
      this._pendingPadStickReset = false;
    }
  }

  _releaseActiveGamepadHold() {
    if (!this._activePadHold || !this._padState) {
      this._activePadHold = null;
      return;
    }
    const hold = this._activePadHold;
    this._activePadHold = null;
    this._intentionalInterruptGraceSec = 0.18;
    if (hold.kind === 'BUTTON' && this._padState.buttons[hold.btnIndex]) {
      this._padState.buttons[hold.btnIndex].pressed = false;
      this._padState.buttons[hold.btnIndex].touched = false;
      this._padState.buttons[hold.btnIndex].value = 0;
    } else if (hold.kind === 'RS_X') {
      this._padState.axes[2] = 0;
      this._padState.axes[3] = 0;
    }
  }

  tapGamepadButton(btnIndex, verifyKey = null) {
    if (!this._setPadButton(btnIndex, true)) return false;
    this._intentionalInterruptGraceSec = 0.18;
    this._pendingPadTapButtons.add(btnIndex);
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  beginHoldGamepadButton(btnIndex, durationSec, verifyKey = null) {
    this._releaseActiveGamepadHold();
    if (!this._setPadButton(btnIndex, true)) return false;
    this._intentionalInterruptGraceSec = 0.18;
    this._activePadHold = {
      kind: 'BUTTON',
      btnIndex,
      remainSec: durationSec,
    };
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  beginHoldGamepadRightStickX(axisVal, durationSec, verifyKey = null) {
    const pad = this._ensureSyntheticGamepad();
    if (!pad) return false;
    this._releaseActiveGamepadHold();
    this._pendingPadStickReset = false;
    pad.axes[2] = axisVal;
    pad.axes[3] = 0;
    this._activePadHold = {
      kind: 'RS_X',
      btnIndex: -1,
      remainSec: durationSec,
    };
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  flickGamepadRightStickDir(dirEnum) {
    const pad = this._ensureSyntheticGamepad();
    if (!pad) return false;
    this._intentionalInterruptGraceSec = 0.18;
    const vec = DIR_VECTORS[dirEnum & 7] || DIR_VECTORS[DIR.R];
    // W3C Gamepad `axes[3]` has `-1.0 = Up` and `+1.0 = Down`, whereas `DIR_VECTORS` has `+Y = Up`!
    pad.axes[2] = +(vec.x * 0.92).toFixed(4);
    pad.axes[3] = +(-vec.y * 0.92).toFixed(4);
    this._pendingPadStickReset = true;
    const label = DIR_LABELS[dirEnum & 7];
    if (label) {
      this.slashDirsVerified.add(label);
      this.buttonsVerified.add(`gamepad_rs_slash_${label}`);
    }
    return true;
  }

  swipeCanvasDir(dirEnum, { lengthPx } = {}) {
    if (this.isGamepadProfile) {
      return this.flickGamepadRightStickDir(dirEnum);
    }
    const canvas = this.game.canvas;
    if (!canvas) return false;
    this._intentionalInterruptGraceSec = 0.18;
    const W = this.game._viewportWidth();
    const H = this.game._viewportHeight();
    const uiScale = Math.max(0.75, Math.min(W / 480, H / 320));
    const effectiveLengthPx =
      lengthPx !== undefined
        ? lengthPx
        : Math.max(104, Math.min(Math.round(H * 0.34), Math.round(96 * uiScale)));
    const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: W, height: H };
    const vec = DIR_VECTORS[dirEnum & 7] || DIR_VECTORS[DIR.R];
    // `DIR_VECTORS` has `+Y` upward, while DOM `clientY` is downward (`dy = -vec.y`)!
    const startX = rect.left + W * 0.50 - vec.x * (effectiveLengthPx * 0.35);
    const startY = rect.top + H * 0.45 + vec.y * (effectiveLengthPx * 0.35);
    const endX = startX + vec.x * effectiveLengthPx;
    const endY = startY - vec.y * effectiveLengthPx;

    const baseMs = Math.max(1, (this.totalSimulatedSec + 0.01) * 1000);
    canvas.dispatchEvent?.(
      this._makePointerEvent('pointerdown', {
        clientX: startX,
        clientY: startY,
        pointerId: 7,
        timeStamp: baseMs,
      })
    );
    const steps = 5;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      canvas.dispatchEvent?.(
        this._makePointerEvent('pointermove', {
          clientX: startX + (endX - startX) * t,
          clientY: startY + (endY - startY) * t,
          pointerId: 7,
          timeStamp: baseMs + i * 8,
        })
      );
    }
    canvas.dispatchEvent?.(
      this._makePointerEvent('pointerup', {
        clientX: endX,
        clientY: endY,
        pointerId: 7,
        timeStamp: baseMs + 48,
      })
    );

    const label = DIR_LABELS[dirEnum & 7];
    if (label) {
      this.slashDirsVerified.add(label);
      this.buttonsVerified.add(`canvas_swipe_${label}`);
    }
    return true;
  }

  dragElementHorizontal(el, deltaXPx = 90, verifyKey = null) {
    if (!el) return false;
    const W = this.game?._viewportWidth?.() || 932;
    const scaledDeltaX = Math.round(deltaXPx * Math.max(0.72, Math.min(2.2, W / 932)));
    const { x, y } = this._elementCenter(el);
    el.dispatchEvent?.(this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 9 }));
    for (let i = 1; i <= 4; i += 1) {
      el.dispatchEvent?.(
        this._makePointerEvent('pointermove', {
          clientX: x + (scaledDeltaX * i) / 4,
          clientY: y,
          pointerId: 9,
        })
      );
    }
    el.dispatchEvent?.(
      this._makePointerEvent('pointerup', { clientX: x + scaledDeltaX, clientY: y, pointerId: 9 })
    );
    if (verifyKey) this.buttonsVerified.add(verifyKey);
    return true;
  }

  drawSpellRuneOnOverlay(spellId = 'fire') {
    const runeCanvas = this.game.uiRoot?.querySelector?.('.ib-rune-draw-canvas');
    if (!runeCanvas) return false;
    const rect = runeCanvas.getBoundingClientRect?.() || { left: 0, top: 0, width: 960, height: 640 };
    const toClient = (nx, ny) => ({
      x: rect.left + (nx / 960) * (rect.width || 960),
      y: rect.top + (ny / 640) * (rect.height || 640),
    });

    let strokes = [];
    const s = String(spellId || 'fire').toLowerCase();
    if (s === 'ice') {
      // `┐` Horizontal right -> sharp 90° corner -> vertical down
      strokes = [[
        { nx: 360, ny: 210 }, { nx: 460, ny: 210 }, { nx: 560, ny: 210 },
        { nx: 560, ny: 320 }, { nx: 560, ny: 440 },
      ]];
    } else if (s === 'shock') {
      strokes = [[
        { nx: 540, ny: 180 }, { nx: 400, ny: 310 }, { nx: 550, ny: 330 }, { nx: 410, ny: 470 },
      ]];
    } else if (s === 'heal') {
      strokes = [[
        { nx: 380, ny: 190 }, { nx: 380, ny: 430 }, { nx: 580, ny: 430 }, { nx: 580, ny: 190 },
      ]];
    } else if (s === 'light') {
      strokes = [[
        { nx: 370, ny: 430 }, { nx: 480, ny: 190 }, { nx: 590, ny: 430 },
      ]];
    } else if (s === 'dark') {
      strokes = [[
        { nx: 370, ny: 190 }, { nx: 480, ny: 440 }, { nx: 590, ny: 190 },
      ]];
    } else if (s === 'poison') {
      strokes = [
        [{ nx: 380, ny: 190 }, { nx: 580, ny: 440 }],
        [{ nx: 580, ny: 190 }, { nx: 380, ny: 440 }],
      ];
    } else if (s === 'shield') {
      strokes = [
        [{ nx: 420, ny: 190 }, { nx: 420, ny: 440 }],
        [{ nx: 540, ny: 190 }, { nx: 540, ny: 440 }],
      ];
    } else {
      // Default `O` closed circle (`fire`)
      const pts = [];
      for (let i = 0; i <= 24; i += 1) {
        const th = (i / 24) * Math.PI * 2;
        pts.push({ nx: 480 + Math.cos(th) * 110, ny: 320 + Math.sin(th) * 110 });
      }
      strokes = [pts];
    }

    let pid = 21;
    for (const stroke of strokes) {
      const p0 = toClient(stroke[0].nx, stroke[0].ny);
      runeCanvas.dispatchEvent?.(
        this._makePointerEvent('pointerdown', { clientX: p0.x, clientY: p0.y, pointerId: pid })
      );
      for (let i = 1; i < stroke.length; i += 1) {
        const pi = toClient(stroke[i].nx, stroke[i].ny);
        runeCanvas.dispatchEvent?.(
          this._makePointerEvent('pointermove', { clientX: pi.x, clientY: pi.y, pointerId: pid })
        );
      }
      const pEnd = toClient(stroke[stroke.length - 1].nx, stroke[stroke.length - 1].ny);
      runeCanvas.dispatchEvent?.(
        this._makePointerEvent('pointerup', { clientX: pEnd.x, clientY: pEnd.y, pointerId: pid })
      );
      pid += 1;
    }

    this._pendingRuneWaitSec = 0.42;
    this.buttonsVerified.add('magic_btn_and_rune');
    return true;
  }

  /* ------------------------------------------------------------------------ */
  /* DOM Query Helpers (Strictly Filtered to Active Non-Hidden UI Screens!)   */
  /* ------------------------------------------------------------------------ */

  _isVisibleDOM(el) {
    let cur = el;
    while (cur && cur !== this.game.uiRoot) {
      if (cur.classList?.contains?.('is-hidden')) return false;
      if (cur.style?.display === 'none') return false;
      cur = cur.parentElement || cur.parentNode || null;
    }
    return Boolean(el);
  }

  _parentOrSelf(el) {
    return el?.parentElement || el?.parentNode || el;
  }

  _elementTextUpper(el) {
    if (!el) return '';
    const direct = String(el.textContent || '');
    if (direct.trim()) return direct.toUpperCase();
    return String(el.innerHTML || '').replace(/<[^>]+>/g, ' ').toUpperCase();
  }

  _q(selector) {
    for (const el of this._qAll(selector)) {
      return el;
    }
    return null;
  }

  _qAll(selector) {
    const list = this.game.uiRoot?.querySelectorAll?.(selector);
    if (!list) return [];
    return [...list].filter((el) => this._isVisibleDOM(el));
  }

  _findButtonByText(substr) {
    const needle = String(substr).toUpperCase();
    for (const btn of this._qAll('button, .ib-tap-start-prompt, .ib-world-node')) {
      const txt = this._elementTextUpper(btn);
      if (txt.includes(needle) && !btn.disabled) {
        return btn;
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------------ */
  /* 60 Hz Continuous Telemetry & Invariant Audit (`_auditFrame`)             */
  /* ------------------------------------------------------------------------ */

  _getActorClipState(actor) {
    if (!actor) return null;
    if (typeof actor.getActiveAnimationState === 'function') {
      const st = actor.getActiveAnimationState();
      if (st?.clipName || st?.threeClipName) {
        return {
          clipName: st.threeClipName || st.clipName,
          progress: st.progress ?? 0,
          loop: Boolean(st.loop),
          desiredIdleClip: st.desiredIdleClip || actor.desiredIdleClip,
        };
      }
    }
    const anim = actor.activeAnim;
    if (!anim) return null;
    const dur = Math.max(0.001, anim.duration || 0.6);
    return {
      clipName: anim.name,
      progress: Math.min(1, (actor.animTime || 0) / dur),
      loop: Boolean(actor.animLoop),
      desiredIdleClip: actor.desiredIdleClip,
    };
  }

  _checkMatrixFinite(actor, label) {
    if (!actor?.modelMatrix) return;
    for (let i = 0; i < 16; i += 1) {
      if (!Number.isFinite(actor.modelMatrix[i])) {
        this.nanMatrices += 1;
        this._recordAnomaly('NAN_MATRIX', `${label} modelMatrix[${i}] is non-finite`);
        break;
      }
    }
  }

  _auditFrame(dt) {
    if (dt > 0.0005) {
      const instFps = Math.min(240, 1.0 / dt);
      this._fpsSamples.push(instFps);
      if (this._fpsSamples.length > 360) this._fpsSamples.shift();
      if (instFps < this.minFps) this.minFps = instFps;
    }

    const siris = this.game.sceneActors?.siris;
    const titan = this.game.sceneActors?.titan;
    this._checkMatrixFinite(siris, 'siris');
    this._checkMatrixFinite(titan, 'titan');

    if (this.game.slot?.currentNodeId) {
      this.visitedNodes.add(this.game.slot.currentNodeId);
    }

    // Reset queued combo swipes whenever a brand-new `BREAK_STUN_WINDOW` opens so
    // leftover swipes from an expired stun window never corrupt HUGE / MEGA / ULTRA!
    const fsm = this.game.combatFSM;
    const curFsmState = fsm?.state || null;
    const fsmStateChanged = this._prevFsmState !== curFsmState;
    if (curFsmState === DUEL_STATES.BREAK_STUN_WINDOW && fsmStateChanged) {
      this._comboQueue = [];
    }

    // Track visual stimulus onset timestamps & physiological windup floors (`420ms / 520ms / 620ms`)!
    if (fsm && Array.isArray(fsm.eventLog)) {
      const startIdx = this._processedEventIdxByLog.get(fsm.eventLog) || 0;
      for (let i = startIdx; i < fsm.eventLog.length; i += 1) {
        const evt = fsm.eventLog[i];
        if (!evt) continue;
        switch (evt.type) {
          case 'PARRY_RIPOSTE_HIT':
            this.ripostesLanded += 1;
            break;
          case 'DODGE_COUNTER_HIT':
            this.dodgeCountersLanded += 1;
            break;
          case 'PLAYER_PARRY_SUCCESS':
            this.parriesLanded += 1;
            break;
          case 'SUPER_ACTIVATED':
            this.supersCast += 1;
            break;
          case 'MAGIC_CAST_SUCCESS':
            this.spellsCast += 1;
            if (this.isGamepadProfile) {
              this._testedMagicCast = true;
              this.buttonsVerified.add('magic_btn_and_rune');
            }
            break;
          default:
            break;
        }
      }
      this._processedEventIdxByLog.set(fsm.eventLog, fsm.eventLog.length);
    }

    const latestRumble = this.game.gamepad?.lastRumble || null;
    if (latestRumble && latestRumble !== this._lastRumbleRef) {
      this._lastRumbleRef = latestRumble;
      this.gamepadRumblesObserved += 1;
    }

    if (fsm?.metrics && typeof fsm.metrics === 'object') {
      const prevDodges = this._prevDodgesByMetrics.get(fsm.metrics) || 0;
      const curDodges = Number(fsm.metrics.dodges) || 0;
      if (curDodges > prevDodges) {
        this.dodgesSucceeded += curDodges - prevDodges;
        this._prevDodgesByMetrics.set(fsm.metrics, curDodges);
      }
      const prevStabs = this._prevStabsByMetrics.get(fsm.metrics) || 0;
      const curStabs = Number(fsm.metrics.stabs) || 0;
      if (curStabs > prevStabs) {
        this.stabsLanded += curStabs - prevStabs;
        this._prevStabsByMetrics.set(fsm.metrics, curStabs);
      }
    }

    const activeSwing =
      fsm && (curFsmState === DUEL_STATES.TITAN_WINDUP || curFsmState === DUEL_STATES.TITAN_ACTIVE_SWING)
        ? fsm.currentSwing
        : null;
    if (activeSwing && activeSwing !== this._trackedSwingRef) {
      this._trackedSwingRef = activeSwing;
      this._swingFirstSeenAtSec = this.totalSimulatedSec;
      this._intentionalChipActiveOnSwing = false;

      if (!activeSwing.isStepback) {
        this.windupsAudited += 1;
        const tier = classifyTitanStrikeFloorTier(activeSwing);
        const minPhysioSec =
          tier === 'UNBLOCKABLE_HEAVY'
            ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC
            : tier === 'SHIELD_BREAK_KICK'
              ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC
              : HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC;
        const effWindupSec = Number(
          activeSwing.scaledWindupSec ?? activeSwing.windupDurationSec ?? 0
        );
        if (!Number.isFinite(effWindupSec) || effWindupSec + 1e-6 < minPhysioSec) {
          this.impossibleWindupsObserved += 1;
          const moveLabel = activeSwing.name || activeSwing.moveName || 'Titan Strike';
          const detail = `${moveLabel} (${tier}) scaledWindupSec=${effWindupSec.toFixed(3)}s < ${minPhysioSec.toFixed(2)}s floor`;
          this.impossibleWindupDetails.push(detail);
          this._recordAnomaly('IMPOSSIBLE_WINDUP', detail);
        }
      }
    } else if (!activeSwing && curFsmState !== DUEL_STATES.PLAYER_HIT_STAGGER) {
      this._trackedSwingRef = null;
      this._intentionalChipActiveOnSwing = false;
    }

    if (
      this.humanLatencySec > 0 &&
      curFsmState === DUEL_STATES.PLAYER_HIT_STAGGER &&
      fsmStateChanged &&
      this._trackedSwingRef &&
      !this._intentionalChipActiveOnSwing
    ) {
      const impactElapsedSec = this.totalSimulatedSec - this._swingFirstSeenAtSec;
      const minReactableSec = this.humanLatencySec + 0.06;
      if (impactElapsedSec < minReactableSec) {
        const moveLabel =
          this._trackedSwingRef.name || this._trackedSwingRef.moveName || 'Titan Strike';
        const msg = `${moveLabel} impacted in ${Math.round(impactElapsedSec * 1000)}ms (< ${Math.round(minReactableSec * 1000)}ms human floor)`;
        this.unreactableStrikes.push(msg);
        this.impossibleWindupsObserved += 1;
        this._recordAnomaly('UNREACTABLE_STRIKE', msg);
      }
    }

    if (curFsmState === DUEL_STATES.SWORD_CLASH_QTE) {
      if (this._clashFirstSeenAtSec === null) {
        this._clashFirstSeenAtSec = this.totalSimulatedSec;
      }
    } else {
      this._clashFirstSeenAtSec = null;
    }

    const curStabId = fsm?.stabManager?.activeReticle?.id || null;
    if (curStabId && curStabId !== this._trackedStabId) {
      this._trackedStabId = curStabId;
      this._stabFirstSeenAtSec = this.totalSimulatedSec;
    } else if (!curStabId) {
      this._trackedStabId = null;
    }

    // Track verified animations & check against premature one-shot cutoffs on the SAME actor instance
    if (siris !== this._prevSirisRef) {
      this._prevSirisRef = siris;
      this._prevSirisAnim = null;
    }
    const sirisAnim = this._getActorClipState(siris);
    if (sirisAnim?.clipName) {
      this.animationsVerified.add(sirisAnim.clipName);

      if (
        this._prevSirisAnim &&
        !this._prevSirisAnim.loop &&
        this._prevSirisAnim.clipName !== sirisAnim.clipName &&
        sirisAnim.clipName.startsWith('Idle_') &&
        this._prevSirisAnim.progress < 0.45 &&
        this._lastKnownPhase === this.game.phase &&
        this.game.phase !== 'ARENA_PVP' &&
        !fsmStateChanged &&
        this._intentionalInterruptGraceSec <= 0
      ) {
        const msg = `${this._prevSirisAnim.clipName} cut off at ${(this._prevSirisAnim.progress * 100).toFixed(0)}% -> ${sirisAnim.clipName}`;
        if (!this.prematureCutoffs.includes(msg)) {
          this.prematureCutoffs.push(msg);
        }
      }
      this._prevSirisAnim = sirisAnim;
    }
    this._lastKnownPhase = this.game.phase;
    this._prevFsmState = curFsmState;

    const titanAnim = this._getActorClipState(titan);
    if (titanAnim?.clipName) {
      this.titanAnimationsVerified.add(titanAnim.clipName);
      this.animationsVerified.add(`Titan:${titanAnim.clipName}`);
    }

    // Track combos completed in active CombatFSM
    const combos = this.game.combatFSM?.comboTracker?.combosCompleted;
    if (combos) {
      if (combos.HUGE > 0) this.combosVerified.add('HUGE');
      if (combos.MEGA > 0) this.combosVerified.add('MEGA');
      if (combos.ULTRA > 0) this.combosVerified.add('ULTRA');
    }

    // Audit diegetic socket transitions (`Draw_Unsheathe` & `Sheathe_Stow`) and steady-state sockets
    if (siris && siris.visible) {
      const sockNames = siris.getAttachedSocketNames?.() || null;
      const wpnSock = sockNames?.weapon || null;

      if (sirisAnim?.clipName === 'Draw_Unsheathe') {
        if (siris._gearStowedOnBack) {
          this._sawUnsheatheStowedStart = true;
        } else if (this._sawUnsheatheStowedStart) {
          this._sawUnsheatheHandFinish = true;
          this.socketTransitionsVerified.add('ChestMount->WeaponMountR');
        }
      }
      if (sirisAnim?.clipName === 'Sheathe_Stow') {
        if (!siris._gearStowedOnBack) {
          this._sawSheatheHandStart = true;
        } else if (this._sawSheatheHandStart) {
          this._sawSheatheBackFinish = true;
          this.socketTransitionsVerified.add('WeaponMountR->ChestMount');
        }
      }

      // Steady-state combat socket audit (once `UNSHEATHE` transfer has completed)
      if (
        this.game.phase === 'COMBAT' &&
        !this.game._pendingGearTransfer &&
        this.game.combatFSM &&
        this.game.combatFSM.state !== DUEL_STATES.VICTORY_SUMMARY
      ) {
        if (siris._gearStowedOnBack) {
          const v = 'Combat active with gear still stowed on back after transfer window';
          if (!this.socketViolations.includes(v)) this.socketViolations.push(v);
        }
        if (wpnSock && (wpnSock === 'hand_r' || wpnSock === 'lowerarm_r')) {
          const v = `Raw-bone weapon fallback detected in Three.js: ${wpnSock}`;
          if (!this.socketViolations.includes(v)) this.socketViolations.push(v);
        }
      }

      if (this.game.phase === 'EXPLORATION' && !siris._gearStowedOnBack) {
        const v = 'Exploration phase has Siris gear unstowed';
        if (!this.socketViolations.includes(v)) this.socketViolations.push(v);
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Intelligent Human-Input Combat Driver (Parry, Dodge, Combo, Stab, Magic) */
  /* ------------------------------------------------------------------------ */

  _chooseParryDirForSwing(swing) {
    if (!swing) return DIR.L;
    const traj = String(swing.trajectory || '').replace(/\s+/g, '').toUpperCase();
    if (traj.includes('L->R')) return DIR.L; // Opposing Left swipe -> `Parry_Left`!
    if (traj.includes('R->L')) return DIR.R; // Opposing Right swipe -> `Parry_Right`!
    if (traj.includes('UP->DOWN') || traj.includes('U->D')) return DIR.U; // `Parry_Deflect`!
    if (traj.includes('DOWN->UP') || traj.includes('D->U')) return DIR.D;
    if (traj.includes('UL->DR')) return DIR.UL;
    if (traj.includes('UR->DL')) return DIR.UR;
    if (traj.includes('DL->UR')) return DIR.DL;
    if (traj.includes('DR->UL')) return DIR.DR;
    if (typeof swing.swingTravelDir === 'number') {
      return oppositeDir(swing.swingTravelDir);
    }
    return DIR.L;
  }

  _stepTacticalCombat(dt, { allowSpecialDrills = true } = {}) {
    const fsm = this.game.combatFSM;
    if (!fsm) return;

    if (this._pauseDrillPendingResume && this.game.combatPaused) {
      if (this.isGamepadProfile) {
        this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS, 'resume_combat_btn');
      } else if (this.isKeyboardProfile) {
        this.tapKey('Escape', 'Escape', 'resume_combat_btn');
      } else {
        const resumeBtn = this._q('[data-resume]');
        if (resumeBtn) this.clickElement(resumeBtn, 'resume_combat_btn');
      }
      this._pauseDrillPendingResume = false;
      this._testedPauseInCombat = true;
      this.cooldownSec = 0.14;
      return;
    }

    // 1) Handle Throne Room <= 33% HP Diegetic Choice (`RECLAIM SWORD & FIGHT!`)
    if (
      this.game.ui?.activeScreen === UI_SCREENS.THRONE_CHOICE ||
      fsm.state === DUEL_STATES.RAIDRIAR_THRONE_CHOICE
    ) {
      if (this.isGamepadProfile) {
        this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'throne_reclaim_sword');
        this.cooldownSec = 0.20;
        return;
      }
      const swordBtn = this._findButtonByText('RECLAIM SWORD');
      if (swordBtn) {
        this.clickElement(swordBtn, 'throne_reclaim_sword');
        this.cooldownSec = 0.20;
      }
      return;
    }

    // 2) Handle active `MAGIC_RUNE_CANVAS`
    if (fsm.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
      if (this._pendingRuneWaitSec <= 0) {
        const ringSpells = fsm.magicController?.getAllowedSpellIds?.() || ['fire'];
        this.drawSpellRuneOnOverlay(ringSpells[0] || 'fire');
        this._testedMagicCast = true;
      }
      return;
    }

    // 3) Handle `SWORD_CLASH_QTE` rapid tapping (`<= 5.13 taps/sec` realistic human cadence!)
    if (fsm.state === DUEL_STATES.SWORD_CLASH_QTE) {
      if (
        this.humanLatencySec > 0 &&
        this._clashFirstSeenAtSec !== null &&
        this.totalSimulatedSec - this._clashFirstSeenAtSec < this.humanLatencySec
      ) {
        return;
      }
      if (this.isGamepadProfile) {
        this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'sword_clash_tap');
        this.cooldownSec = 0.195;
        return;
      }
      if (this.isKeyboardProfile) {
        this.tapKey('Space', ' ', 'sword_clash_tap');
        this.cooldownSec = 0.195;
        return;
      }
      const clashEl = this._q('.ib-clash-widget');
      if (clashEl) {
        this.clickElement(clashEl, 'sword_clash_tap');
      } else {
        this.tapCanvas(this.game._viewportWidth() * 0.5, this.game._viewportHeight() * 0.5, 'sword_clash_tap');
      }
      this.cooldownSec = 0.195;
      return;
    }

    // 4) Handle `STAB_OPPORTUNITY` blue 3D weak-point reticle tap
    if (fsm.state === DUEL_STATES.STAB_OPPORTUNITY) {
      if (
        this.humanLatencySec > 0 &&
        this.totalSimulatedSec - this._stabFirstSeenAtSec < this.humanLatencySec + 0.10
      ) {
        return;
      }
      if (this.isGamepadProfile) {
        this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'stab_reticle_tap');
        this.cooldownSec = 0.16;
        return;
      }
      if (this.isKeyboardProfile) {
        this.tapKey('Space', ' ', 'stab_reticle_tap');
        this.cooldownSec = 0.16;
        return;
      }
      const stabEl = this._q('.ib-stab-reticle');
      if (stabEl) {
        this.clickElement(stabEl, 'stab_reticle_tap');
        this.cooldownSec = 0.16;
        return;
      }
    }

    // 5) Handle `FINISHING_BONUS_PHASE` frantic overkill slashes
    if (fsm.state === DUEL_STATES.FINISHING_BONUS_PHASE) {
      const d = ALL_8_DIRS[this._nextDirCursor++ % ALL_8_DIRS.length];
      this.swipeCanvasDir(d);
      this.cooldownSec = 0.17;
      return;
    }

    // 6) Handle `SUPER_SEQUENCE` slow-mo flurry slashes
    if (fsm.state === DUEL_STATES.SUPER_SEQUENCE) {
      if (fsm.superPhase === 'SLOW_MO_SLASHES') {
        const d = ALL_8_DIRS[this._nextDirCursor++ % ALL_8_DIRS.length];
        this.swipeCanvasDir(d);
        this.cooldownSec = 0.15;
      }
      return;
    }

    // 7) Handle `BREAK_STUN_WINDOW` -> execute HUGE, MEGA, ULTRA combos + all 8 directions!
    if (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) {
      if (!fsm.slashBuffer.canOffensiveCancel() && fsm.slashBuffer.bufferedSwipe !== null) {
        return;
      }
      if (this._comboQueue.length === 0) {
        if (!this.combosVerified.has('HUGE')) {
          this._comboQueue = [...COMBO_SEQUENCES.HUGE];
        } else if (!this.combosVerified.has('MEGA')) {
          this._comboQueue = [...COMBO_SEQUENCES.MEGA];
        } else if (!this.combosVerified.has('ULTRA')) {
          this._comboQueue = [...COMBO_SEQUENCES.ULTRA];
        } else {
          // Sweep any remaining of the 8 slash directions so 8/8 directions are verified!
          const missingDir = ALL_8_DIRS.find((d) => !this.slashDirsVerified.has(DIR_LABELS[d]));
          this._comboQueue = [missingDir ?? ALL_8_DIRS[this._nextDirCursor++ % ALL_8_DIRS.length]];
        }
      }
      const nextDir = this._comboQueue.shift();
      this.swipeCanvasDir(nextDir);
      this.cooldownSec = 0.24;
      return;
    }

    // 8) Special one-time combat HUD button drills (`Pause/Resume`, `Magic`, `Super`)
    if (allowSpecialDrills && fsm.state === DUEL_STATES.NEUTRAL_STANDOFF) {
      if (!this._testedPauseInCombat) {
        if (this.isGamepadProfile && !this.game.combatPaused) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS, 'pause_combat_btn');
          this._pauseDrillPendingResume = true;
          this.cooldownSec = 0.08;
          return;
        }
        if (this.isKeyboardProfile && !this.game.combatPaused) {
          this.tapKey('Escape', 'Escape', 'pause_combat_btn');
          this._pauseDrillPendingResume = true;
          this.cooldownSec = 0.08;
          return;
        }
        const pauseBtn = this._q('[data-pause-btn]');
        if (pauseBtn && !this.game.combatPaused) {
          this.clickElement(pauseBtn, 'pause_combat_btn');
          const resumeBtn = this._q('[data-resume]');
          if (resumeBtn) {
            this.clickElement(resumeBtn, 'resume_combat_btn');
            this._testedPauseInCombat = true;
            this.cooldownSec = 0.15;
            return;
          }
        }
      }

      if (
        fsm.magicController?.hasCastableSpells?.() &&
        fsm.magicController.isReady() &&
        !fsm.titan.immuneToAllElements
      ) {
        if (this.isGamepadProfile) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'magic_btn');
          this.cooldownSec = 0.14;
          return;
        }
        if (this.isKeyboardProfile) {
          this.tapKey('KeyE', 'e', 'magic_btn');
          this.cooldownSec = 0.12;
          return;
        }
        const magicBtn = this._q('[data-magic-btn]');
        if (magicBtn && magicBtn.style.display !== 'none') {
          this.clickElement(magicBtn, 'magic_btn');
          this.cooldownSec = 0.10;
          return;
        }
      }

      if (fsm.superMeter >= 100) {
        if (this.isGamepadProfile) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.RB_R1, 'super_btn_tap');
          this._testedSuperMove = true;
          this.cooldownSec = 0.25;
          return;
        }
        if (this.isKeyboardProfile) {
          this.tapKey('Space', ' ', 'super_btn_tap');
          this._testedSuperMove = true;
          this.cooldownSec = 0.25;
          return;
        }
        const superBtn = this._q('[data-super-btn]');
        if (superBtn) {
          this.clickElement(superBtn, 'super_btn_tap');
          this._testedSuperMove = true;
          this.cooldownSec = 0.25;
          return;
        }
      }
    }

    // 9) Active Defense against Titan Windup / Active Swing!
    if (
      (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) &&
      fsm.currentSwing
    ) {
      const sw = fsm.currentSwing;
      const remaining = (sw.scaledWindupSec || 0.55) - fsm.swingElapsedSec;

      //Once in the campaign (`NODE_01` or `NODE_02`), allow ONE safe light hit (or shield chip) so
      // `playerHP < playerMaxHP` and `USE POTION` is genuinely enabled in the Store!
      if (
        !this._tookIntentionalChipForPotion &&
        this.game.slot.currentNodeId !== 'NODE_00' &&
        !this.game.survivorSession &&
        fsm.player.hp >= fsm.player.maxHP &&
        fsm.titan.slashDamage < fsm.player.hp * 0.45
      ) {
        this._tookIntentionalChipForPotion = true;
        this._intentionalChipActiveOnSwing = true;
        this.cooldownSec = 0.45;
        return;
      }

      // `?human_latency=250` physiological gate: cannot react until 250ms after swing onset!
      const swingPerceived =
        this.humanLatencySec <= 0 ||
        this.totalSimulatedSec - this._swingFirstSeenAtSec >= this.humanLatencySec;
      if (!swingPerceived) {
        return;
      }

      // If we haven't yet verified a `DODGE COUNTER! (1.20x)` flank opener and this is a final chain strike
      // with a valid dodge side (after Stage 09), evade it via DOM Dodge button or D-Pad to open a `DODGE_BREAK` window!
      const isFinalStrike =
        Boolean(sw.isFinalChainPip) ||
        (Array.isArray(fsm.activeChain) && fsm.chainIndex >= fsm.activeChain.length - 1);
      const validDodges = sw.validDodges || [];
      if (
        this.dodgeCountersLanded < 1 &&
        allowSpecialDrills &&
        isFinalStrike &&
        validDodges.length > 0 &&
        (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING || remaining <= 0.38)
      ) {
        const side = validDodges[0];
        if (this.isGamepadProfile) {
          this.beginHoldGamepadButton(
            side === 'LEFT' ? GAMEPAD_BUTTONS.DPAD_LEFT : GAMEPAD_BUTTONS.DPAD_RIGHT,
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold'
          );
          this.cooldownSec = 0.40;
          return;
        }
        if (this.isKeyboardProfile) {
          this.beginHoldKey(
            side === 'LEFT' ? 'KeyA' : 'KeyD',
            side === 'LEFT' ? 'a' : 'd',
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold'
          );
          this.cooldownSec = 0.40;
          return;
        }
        const dodgeEl = side === 'LEFT' ? this._q('[data-dodge-left]') : this._q('[data-dodge-right]');
        if (dodgeEl) {
          this.beginHoldElement(
            dodgeEl,
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold',
            side === 'LEFT' ? 12 : 13
          );
          this.cooldownSec = 0.40;
          return;
        }
      }

      if (sw.parryable) {
        // Time parries inside `TITAN_ACTIVE_SWING` (`~250ms` window) when seeking Perfect-Parry Ripostes!
        const shouldWaitForPerfectParry = this.ripostesLanded < 2 && fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING;
        const maxWindupRemain = this.isGamepadProfile ? 0.26 : 0.36;
        if (
          fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING ||
          (!shouldWaitForPerfectParry && remaining <= maxWindupRemain)
        ) {
          const parryDir = this._chooseParryDirForSwing(sw);
          this.swipeCanvasDir(parryDir);
          this.cooldownSec = this.isGamepadProfile ? 0.14 : 0.16;
        }
        return;
      }

      // Unparryable shield bash / kick / grab -> hold valid Dodge button (or Shield if blockable)!
      if (validDodges.length > 0 && (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING || remaining <= 0.40)) {
        const side = validDodges[0];
        if (this.isGamepadProfile) {
          this.beginHoldGamepadButton(
            side === 'LEFT' ? GAMEPAD_BUTTONS.DPAD_LEFT : GAMEPAD_BUTTONS.DPAD_RIGHT,
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold'
          );
          this.cooldownSec = 0.40;
          return;
        }
        if (this.isKeyboardProfile) {
          this.beginHoldKey(
            side === 'LEFT' ? 'KeyA' : 'KeyD',
            side === 'LEFT' ? 'a' : 'd',
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold'
          );
          this.cooldownSec = 0.40;
          return;
        }
        const dodgeEl = side === 'LEFT' ? this._q('[data-dodge-left]') : this._q('[data-dodge-right]');
        if (dodgeEl) {
          this.beginHoldElement(
            dodgeEl,
            0.38,
            side === 'LEFT' ? 'dodge_left_hold' : 'dodge_right_hold',
            side === 'LEFT' ? 12 : 13
          );
          this.cooldownSec = 0.40;
          return;
        }
      }

      if (
        sw.blockBehavior === 'BLOCKABLE' &&
        fsm.player.shieldHP > 2 &&
        (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING || remaining <= 0.40)
      ) {
        if (this.isGamepadProfile) {
          this.beginHoldGamepadButton(GAMEPAD_BUTTONS.LB_L1, 0.40, 'shield_block_hold');
          this.cooldownSec = 0.42;
          return;
        }
        if (this.isKeyboardProfile) {
          this.beginHoldKey('ShiftLeft', 'Shift', 0.40, 'shield_block_hold');
          this.cooldownSec = 0.42;
          return;
        }
        const shdEl = this._q('[data-shield-btn]');
        if (shdEl) {
          this.beginHoldElement(shdEl, 0.40, 'shield_block_hold', 14);
          this.cooldownSec = 0.42;
        }
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Per-Frame Step (`onFrame(dt)`) Driving All 22 Stages                     */
  /* ------------------------------------------------------------------------ */

  /**
   * Read-only passive telemetry hook for external/manual emulator scripts (e.g. Mac Keyboard/Mouse Viewport 2).
   */
  auditPassiveFrame(dt = 1 / 60) {
    this.framesSimulated += 1;
    this.totalSimulatedSec += dt;
    this._auditFrame(dt);
  }

  onFrame(dt) {
    if (!this.running || this.completed) return;

    // Release 1-frame Gamepad button taps & right-stick flicks AFTER `main.js:stepFrame` polled them!
    if (this.isGamepadProfile) {
      this._flushPendingGamepadPulses();
      if (this._activePadHold) {
        this._activePadHold.remainSec -= dt;
        if (this._activePadHold.remainSec <= 0) {
          this._releaseActiveGamepadHold();
        }
      }
    }

    this.framesSimulated += 1;
    this.totalSimulatedSec += dt;
    this.stageElapsedSec += dt;

    // Tick active button hold (`[data-shield-btn]`, `[data-dodge-left]`, `[data-dodge-right]`) or Keyboard hold
    if (this._activeHold) {
      this._activeHold.remainSec -= dt;
      if (this._activeHold.remainSec <= 0) {
        this._releaseActiveHold();
      }
    }
    if (this._activeKeyHold) {
      this._activeKeyHold.remainSec -= dt;
      if (this._activeKeyHold.remainSec <= 0) {
        this._releaseActiveKeyHold();
      }
    }

    if (this._pendingRuneWaitSec > 0) {
      this._pendingRuneWaitSec = Math.max(0, this._pendingRuneWaitSec - dt);
    }

    this._auditFrame(dt);
    if (this._intentionalInterruptGraceSec > 0) {
      this._intentionalInterruptGraceSec = Math.max(0, this._intentionalInterruptGraceSec - dt);
    }

    if (this.cooldownSec > 0) {
      this.cooldownSec = Math.max(0, this.cooldownSec - dt);
      if (this.framesSimulated % 15 === 0) this._updateStatusHUD();
      return;
    }

    const screen = this.game.ui?.activeScreen;
    const phase = this.game.phase;

    switch (this.stage) {
      case '01_TITLE_AND_ACHIEVEMENTS': {
        const splash = this._q('.ib-splash-overlay');
        if (splash) {
          if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'splash_tap');
          else this.clickElement(splash, 'splash_tap');
          this.cooldownSec = 0.10;
          break;
        }
        const achModal = this._q('[data-achievements-modal]');
        if (achModal) {
          const rows = achModal.querySelectorAll('[data-ach-id]');
          if (rows.length !== 15) {
            this._recordAnomaly('ACHIEVEMENT_COUNT', `Expected 15 achievements, got ${rows.length}`);
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.B_CIRCLE, 'achievements_close');
          } else if (this.isKeyboardProfile) {
            this.tapKey('Escape', 'Escape', 'achievements_close');
          } else {
            const closeBtn = achModal.querySelector('[data-ach-close]');
            this.clickElement(closeBtn, 'achievements_close');
          }
          this.cooldownSec = 0.10;
          this._advanceStage('02_START_SOLO_PROLOGUE_CUTSCENE');
          break;
        }
        const tapStart = this._q('.ib-tap-start-prompt');
        if (tapStart) {
          if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'tap_to_start');
          else this.clickElement(tapStart, 'tap_to_start');
          this.cooldownSec = 0.10;
          break;
        }
        const achBtn = this._findButtonByText('ACHIEVEMENTS');
        if (achBtn && !this.buttonsVerified.has('achievements_modal')) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.Y_TRIANGLE, 'achievements_modal');
          } else {
            this.clickElement(achBtn, 'achievements_modal');
          }
          this.cooldownSec = 0.10;
          break;
        }
        this._advanceStage('02_START_SOLO_PROLOGUE_CUTSCENE');
        break;
      }

      case '02_START_SOLO_PROLOGUE_CUTSCENE': {
        if (screen === UI_SCREENS.TITLE) {
          const tapStart = this._q('.ib-tap-start-prompt');
          if (tapStart) {
            if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'tap_to_start');
            else this.clickElement(tapStart, 'tap_to_start');
            this.cooldownSec = 0.10;
            break;
          }
          const soloBtn = this._findButtonByText('SOLO CAMPAIGN') || this._findButtonByText('CONTINUE BLOODLINE');
          if (soloBtn) {
            if (this.isGamepadProfile) {
              if ((this.game._gamepadTitleMenuIndex ?? 0) !== 0) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_UP, 'title_dpad_nav');
                this.cooldownSec = 0.06;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'solo_campaign');
                this.cooldownSec = 0.18;
              }
            } else {
              this.clickElement(soloBtn, 'solo_campaign');
              this.cooldownSec = 0.18;
            }
            break;
          }
        }
        if (screen === UI_SCREENS.CUTSCENE) {
          // Watch a brief beat of the real-time Prologue cutscene, then press `A` / `>>` skip!
          if (this.stageElapsedSec >= 0.25) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'cutscene_skip');
              this.cooldownSec = 0.18;
            } else {
              const skipBtn = this._q('.ib-cutscene-ff-btn');
              if (skipBtn) {
                this.clickElement(skipBtn, 'cutscene_skip');
                this.cooldownSec = 0.18;
              }
            }
          }
          break;
        }
        if (phase === 'COMBAT' && this.game.slot.currentNodeId === 'NODE_00') {
          this._advanceStage('03_PROLOGUE_DARK_KNIGHT_DUEL');
        } else if (phase === 'EXPLORATION') {
          this._advanceStage('05_NODE_01_EXPLORATION_AND_3D_LOOT');
        }
        break;
      }

      case '03_PROLOGUE_DARK_KNIGHT_DUEL': {
        if (screen === UI_SCREENS.CUTSCENE) {
          if (!this.game.slot.prologueCompleted) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'cutscene_skip');
              this.cooldownSec = 0.16;
            } else {
              const skipBtn = this._q('.ib-cutscene-ff-btn');
              if (skipBtn) {
                this.clickElement(skipBtn, 'cutscene_skip');
                this.cooldownSec = 0.16;
              }
            }
          } else {
            this._advanceStage('04_BLOODLINE_1_TRANSITION');
          }
          break;
        }
        if (this.game.slot.prologueCompleted || screen === UI_SCREENS.BLOODLINE_CARD) {
          this._advanceStage('04_BLOODLINE_1_TRANSITION');
          break;
        }
        if (screen === UI_SCREENS.DEFEAT) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'prologue_retry');
          } else {
            const retry = this._findButtonByText('RESTART BATTLE');
            if (retry) this.clickElement(retry, 'prologue_retry');
          }
          this.cooldownSec = 0.20;
          break;
        }
        this._stepTacticalCombat(dt, { allowSpecialDrills: false });
        break;
      }

      case '04_BLOODLINE_1_TRANSITION': {
        if (screen === UI_SCREENS.CUTSCENE) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'cutscene_skip');
            this.cooldownSec = 0.16;
          } else {
            const skipBtn = this._q('.ib-cutscene-ff-btn');
            if (skipBtn) {
              this.clickElement(skipBtn, 'cutscene_skip');
              this.cooldownSec = 0.16;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.BLOODLINE_CARD) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'bloodline_enter');
            this.cooldownSec = 0.18;
          } else {
            const enterBtn = this._q('[data-begin-bl]');
            if (enterBtn) {
              this.clickElement(enterBtn, 'bloodline_enter');
              this.cooldownSec = 0.18;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.DEFEAT) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'prologue_retry');
          } else {
            const retry = this._findButtonByText('RESTART BATTLE') || this._findButtonByText('SAVE & NEXT BLOODLINE');
            if (retry) this.clickElement(retry, 'prologue_retry');
          }
          this.cooldownSec = 0.20;
          break;
        }
        if (phase === 'COMBAT') {
          this._stepTacticalCombat(dt, { allowSpecialDrills: false });
          break;
        }
        if (phase === 'EXPLORATION') {
          this._advanceStage('05_NODE_01_EXPLORATION_AND_3D_LOOT');
        }
        break;
      }

      case '05_NODE_01_EXPLORATION_AND_3D_LOOT': {
        if (this.game.isGuidedWalking || (this.game.renderer.camera.isWalkingRail && this.stageElapsedSec < 4.2)) {
          // Let Siris complete his guided POI walk so `Walk_Exploration` & footsteps play out naturally!
          break;
        }
        // Toggle `!` inspect modal once
        if (!this.buttonsVerified.has('explore_inspect_toggle')) {
          const inspBtn = this._q('.ib-inspect-btn');
          if (inspBtn) {
            if (this.isGamepadProfile) {
              if (!this._inspectClosePending) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.Y_TRIANGLE);
                this._inspectClosePending = true;
                this.cooldownSec = 0.08;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.Y_TRIANGLE, 'explore_inspect_toggle');
                this._inspectClosePending = false;
                this.cooldownSec = 0.08;
              }
              break;
            }
            this.clickElement(inspBtn, 'explore_inspect_toggle');
            this.clickElement(inspBtn);
            this.cooldownSec = 0.10;
            break;
          }
        }
        // Collect 3D world prop via Gamepad `X` or diegetic 3D viewport tap (panning to spot it if off-axis)!
        const props = (this.game.sceneActors.worldProps || []).filter(
          (pr) => !(pr.kind === 'chest' && pr.requiresKey && (this.game.slot?.keyCount || 0) <= 0)
        );
        if (props.length > 0 && !this.buttonsVerified.has('explore_3d_loot_tap')) {
          const p = props[0];
          const W = this.game._viewportWidth();
          const H = this.game._viewportHeight();
          const proj = this.game.renderer.camera.projectToViewport(
            [p.position[0], p.position[1] + 0.28, p.position[2]],
            W,
            H
          );
          const inView =
            proj.visible &&
            proj.x >= W * 0.05 &&
            proj.x <= W * 0.95 &&
            proj.y >= H * 0.06 &&
            proj.y <= H * 0.94;
          if (inView) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'explore_3d_loot_tap');
            } else {
              this.tapCanvas(proj.x, proj.y, 'explore_3d_loot_tap');
            }
            this.cooldownSec = 0.14;
            break;
          }
          const returnEntryVp = this._q('[data-vantage-id="entry"]');
          if (returnEntryVp && Math.abs(this.game.renderer.camera.panYawDeg || 0) > 45) {
            this.clickElement(returnEntryVp, 'explore_return_entry');
            this.cooldownSec = 0.14;
            break;
          }
          this._panExplorationTowardPoint(p.position);
          this.cooldownSec = 0.24;
          break;
        }
        // Select a curated Room Vantage POI once in NODE_01 to exercise guided walking & `Walk_Exploration`!
        if (!this.buttonsVerified.has('explore_vantage_poi')) {
          const vantageNode = this._q('[data-hotspot-kind="vantage"]');
          if (vantageNode) {
            this.clickElement(vantageNode, 'explore_vantage_poi');
            this.cooldownSec = 0.12;
            break;
          }
          this.buttonsVerified.add('explore_vantage_poi');
        }
        // Collect any remaining visible HUD loot badges in NODE_01
        const lootBadge = this._q('.ib-loot-target:not(.is-locked-chest)');
        if (lootBadge) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'explore_loot_badge');
          } else {
            this.clickElement(this._parentOrSelf(lootBadge), 'explore_loot_badge');
          }
          this.cooldownSec = 0.12;
          break;
        }
        // Open Store via Gamepad `Start` or top-center silver crossed-swords notch!
        if (this.isGamepadProfile) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS, 'open_store_notch');
          this._storeStep = 0;
          this.cooldownSec = 0.20;
          this._advanceStage('06_STORE_ALL_5_TABS_AND_TURNTABLE');
          break;
        }
        const storeNotch = this._q('.ib-top-sword-notch');
        if (storeNotch) {
          this.clickElement(storeNotch, 'open_store_notch');
          this._storeStep = 0;
          this.cooldownSec = 0.20;
          this._advanceStage('06_STORE_ALL_5_TABS_AND_TURNTABLE');
        }
        break;
      }

      case '06_STORE_ALL_5_TABS_AND_TURNTABLE': {
        if (screen !== UI_SCREENS.CHARACTER_STORE) break;
        const tabPlan = [
          { label: 'Blades', slot: 'weapon', expectedClip: 'Equip_Weapon_Flourish' },
          { label: 'Shields', slot: 'shield', expectedClip: 'Equip_Shield_Brace' },
          { label: 'Helms', slot: 'helmet', expectedClip: 'Equip_Helm_Check' },
          { label: 'Armor', slot: 'armor', expectedClip: 'Equip_Armor_Flex' },
          { label: 'Rings', slot: 'ring', expectedClip: 'Equip_Ring_Check' },
        ];

        if (this._storeStep < tabPlan.length * 2) {
          const tabIdx = Math.floor(this._storeStep / 2);
          const isSelectCard = this._storeStep % 2 === 1;
          const spec = tabPlan[tabIdx];

          if (!isSelectCard) {
            if (this.isGamepadProfile) {
              const curCat = this.game.ui?.characterStoreUI?.activeCategory || 'weapon';
              if (curCat !== spec.slot) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.RB_R1, `store_tab_${spec.slot}`);
                this.cooldownSec = 0.10;
                break;
              }
              this.buttonsVerified.add(`store_tab_${spec.slot}`);
              this.storeTabsVerified.add(spec.slot);
              this._storeStep += 1;
              this.cooldownSec = 0.08;
            } else {
              const tabBtn = this._findButtonByText(spec.label);
              if (tabBtn) {
                this.clickElement(tabBtn, `store_tab_${spec.slot}`);
                this.storeTabsVerified.add(spec.slot);
              }
              this._storeStep += 1;
              this.cooldownSec = 0.12;
            }
          } else {
            // Preview an unequipped card in this category so `PREVIEW_STORE_ITEM` triggers `Equip_*`!
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_RIGHT, `store_preview_${spec.slot}`);
            } else {
              const cards = this._qAll('.ib-carousel-card');
              const unequippedCard = cards.find((c) => !c.querySelector('.ib-carousel-eq-tick')) || cards[1] || cards[0];
              if (unequippedCard) {
                this.clickElement(unequippedCard, `store_preview_${spec.slot}`);
              }
            }
            this._storeStep += 1;
            // Hold 0.48s so human viewers & `onFrame` clearly see each `Equip_*` animation play out!
            this.cooldownSec = 0.48;
          }
          break;
        }

        if (this._storeStep === tabPlan.length * 2) {
          if (this.isGamepadProfile) {
            if (!this._turntableVerifyPending) {
              this._yawBeforeGamepadTurntable = this.game.storePortraitYawDeg;
              this.beginHoldGamepadRightStickX(0.85, 0.25, 'store_turntable_drag');
              this._turntableVerifyPending = true;
              this.cooldownSec = 0.28;
            } else {
              if (Math.abs(this.game.storePortraitYawDeg - this._yawBeforeGamepadTurntable) < 1.0) {
                this._recordAnomaly('TURNTABLE_DRAG', 'Store right-stick turntable did not rotate Siris yaw');
              }
              this._turntableVerifyPending = false;
              this._storeStep += 1;
              this.cooldownSec = 0.12;
            }
            break;
          }
          if (this.isKeyboardProfile) {
            const yawBeforeWheel = this.game.storePortraitYawDeg;
            this.wheelCanvas({ deltaX: 160, deltaY: 0 }, 'store_turntable_drag');
            if (Math.abs(this.game.storePortraitYawDeg - yawBeforeWheel) < 1.0) {
              this._recordAnomaly('TURNTABLE_DRAG', 'Store wheel scroll did not rotate Siris yaw');
            }
            this._storeStep += 1;
            this.cooldownSec = 0.15;
            break;
          }
          const rightStage = this._q('.ib-inv-right-stage');
          const yawBefore = this.game.storePortraitYawDeg;
          this.dragElementHorizontal(rightStage, 85, 'store_turntable_drag');
          if (Math.abs(this.game.storePortraitYawDeg - yawBefore) < 1.0) {
            this._recordAnomaly('TURNTABLE_DRAG', 'Store right-stage drag did not rotate Siris yaw');
          }
          this._storeStep += 1;
          this.cooldownSec = 0.15;
          break;
        }

        // Return to `NODE_01` Exploration (re-syncing Siris's actual equipped starter gear on `ChestMount`)!
        if (this.isGamepadProfile) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.B_CIRCLE, 'store_return');
          this.cooldownSec = 0.22;
          this._advanceStage('07_ENGAGE_UNSHEATHE_TRANSFER');
          break;
        }
        if (this.isKeyboardProfile) {
          this.tapKey('Escape', 'Escape', 'store_return');
          this.cooldownSec = 0.22;
          this._advanceStage('07_ENGAGE_UNSHEATHE_TRANSFER');
          break;
        }
        const returnBtn = this._findButtonByText('< RETURN');
        if (returnBtn) {
          this.clickElement(returnBtn, 'store_return');
          this.cooldownSec = 0.22;
          this._advanceStage('07_ENGAGE_UNSHEATHE_TRANSFER');
        }
        break;
      }

      case '07_ENGAGE_UNSHEATHE_TRANSFER': {
        if (phase === 'EXPLORATION') {
          this._combatEnteredAtStageSec = null;
          if (this.game.isGuidedWalking) {
            break;
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'engage_titan_orb');
            this.cooldownSec = 0.12;
            break;
          }
          const engageOrb = this._q('.ib-engage-reticle');
          if (engageOrb) {
            this.clickElement(this._parentOrSelf(engageOrb), 'engage_titan_orb');
            this.cooldownSec = 0.12;
            break;
          }
          const returnEntryVp = this._q('[data-vantage-id="entry"]');
          if (returnEntryVp) {
            this.clickElement(returnEntryVp, 'explore_return_entry');
            this.cooldownSec = 0.14;
            break;
          }
          this._panExplorationTowardPoint([0, 1.2, -2.2]);
          this.cooldownSec = 0.22;
          break;
        }
        if (phase === 'COMBAT') {
          if (this._combatEnteredAtStageSec == null) {
            this._combatEnteredAtStageSec = this.stageElapsedSec;
          }
          // Wait through `Draw_Unsheathe` (`0.95s`) so `ChestMount -> WeaponMountR` transfer completes cleanly!
          if (this.stageElapsedSec - this._combatEnteredAtStageSec >= 1.05) {
            if (!this.animationsVerified.has('Draw_Unsheathe')) {
              this._recordAnomaly('MISSING_UNSHEATHE', 'Draw_Unsheathe was not observed on Engage');
            }
            this._combatDrillStep = 0;
            this._advanceStage('08_DEFLECT_SHIELD_HOLD_AND_DODGES');
          }
        }
        break;
      }

      case '08_DEFLECT_SHIELD_HOLD_AND_DODGES': {
        const fsm = this.game.combatFSM;
        if (!fsm) break;

        // If Titan starts swinging mid-drill, defend cleanly first!
        if (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
          const swingPerceived =
            this.humanLatencySec <= 0 ||
            this.totalSimulatedSec - this._swingFirstSeenAtSec >= this.humanLatencySec;
          if (!swingPerceived) {
            break;
          }
          if (this._combatDrillStep === 1 && fsm.currentSwing?.blockBehavior === 'BLOCKABLE') {
            if (this.isGamepadProfile && !this._activePadHold) {
              this.beginHoldGamepadButton(GAMEPAD_BUTTONS.LB_L1, 0.58, 'shield_block_hold');
              this._combatDrillStep = 2;
              this.cooldownSec = 0.60;
              break;
            }
            if (this.isKeyboardProfile && !this._activeKeyHold) {
              this.beginHoldKey('ShiftLeft', 'Shift', 0.58, 'shield_block_hold');
              this._combatDrillStep = 2;
              this.cooldownSec = 0.60;
              break;
            }
            // Hold Shield Block right into a real Titan strike to verify `Block_Idle` + `Block_Impact`!
            const shdBtn = this._q('[data-shield-btn]');
            if (shdBtn && !this._activeHold) {
              this.beginHoldElement(shdBtn, 0.58, 'shield_block_hold', 14);
              this._combatDrillStep = 2;
              this.cooldownSec = 0.60;
            }
            break;
          }
          this._stepTacticalCombat(dt, { allowSpecialDrills: false });
          break;
        }

        if (fsm.state !== DUEL_STATES.NEUTRAL_STANDOFF) {
          // If we accidentally entered break stun during drills, just wait or advance after drills
          if (this._combatDrillStep >= 4) {
            this._advanceStage('09_PARRY_8WAY_SLASHES_AND_COMBOS');
          }
          break;
        }

        if (this._combatDrillStep === 0) {
          // Drill 0: Swipe / Right-Stick flick against guarded Titan -> `Slash_*` + `"Deflected!"` + `Block_Impact_Light`
          this.swipeCanvasDir(DIR.L);
          this.buttonsVerified.add('guarded_deflect_swipe');
          this._combatDrillStep = 1;
          this.cooldownSec = 0.22;
        } else if (this._combatDrillStep === 1) {
          // Drill 1: Hold `LB` / `ShiftLeft` / `[data-shield-btn]` in neutral to verify `Block_Idle` loop!
          if (this.isGamepadProfile) {
            this.beginHoldGamepadButton(GAMEPAD_BUTTONS.LB_L1, 0.28, 'shield_block_hold');
            this._combatDrillStep = 2;
            this.cooldownSec = 0.34;
          } else if (this.isKeyboardProfile) {
            this.beginHoldKey('ShiftLeft', 'Shift', 0.28, 'shield_block_hold');
            this._combatDrillStep = 2;
            this.cooldownSec = 0.34;
          } else {
            const shdBtn = this._q('[data-shield-btn]');
            if (shdBtn) {
              this.beginHoldElement(shdBtn, 0.28, 'shield_block_hold', 14);
              this._combatDrillStep = 2;
              this.cooldownSec = 0.34;
            }
          }
        } else if (this._combatDrillStep === 2) {
          // Drill 2: Hold `D-Pad Left` / `KeyA` / `[data-dodge-left]` -> `Dodge_Left`
          if (this.isGamepadProfile) {
            this.beginHoldGamepadButton(GAMEPAD_BUTTONS.DPAD_LEFT, 0.25, 'dodge_left_hold');
            this._combatDrillStep = 3;
            this.cooldownSec = 0.58;
          } else if (this.isKeyboardProfile) {
            this.beginHoldKey('KeyA', 'a', 0.25, 'dodge_left_hold');
            this._combatDrillStep = 3;
            this.cooldownSec = 0.58;
          } else {
            const dl = this._q('[data-dodge-left]');
            if (dl) {
              this.beginHoldElement(dl, 0.25, 'dodge_left_hold', 12);
              this._combatDrillStep = 3;
              this.cooldownSec = 0.58;
            }
          }
        } else if (this._combatDrillStep === 3) {
          // Drill 3: Hold `D-Pad Right` / `KeyD` / `[data-dodge-right]` -> `Dodge_Right`
          if (this.isGamepadProfile) {
            this.beginHoldGamepadButton(GAMEPAD_BUTTONS.DPAD_RIGHT, 0.25, 'dodge_right_hold');
            this._combatDrillStep = 4;
            this.cooldownSec = 0.58;
          } else if (this.isKeyboardProfile) {
            this.beginHoldKey('KeyD', 'd', 0.25, 'dodge_right_hold');
            this._combatDrillStep = 4;
            this.cooldownSec = 0.58;
          } else {
            const dr = this._q('[data-dodge-right]');
            if (dr) {
              this.beginHoldElement(dr, 0.25, 'dodge_right_hold', 13);
              this._combatDrillStep = 4;
              this.cooldownSec = 0.58;
            }
          }
        } else {
          this._advanceStage('09_PARRY_8WAY_SLASHES_AND_COMBOS');
        }
        break;
      }

      case '09_PARRY_8WAY_SLASHES_AND_COMBOS': {
        const fsm = this.game.combatFSM;
        if (!fsm || fsm.state === DUEL_STATES.FINISHING_BONUS_PHASE || phase === 'VICTORY_SHEATHE' || screen === UI_SCREENS.VICTORY) {
          this._advanceStage('10_FINISHING_BONUS_AND_VICTORY_SHEATHE');
          break;
        }
        this._stepTacticalCombat(dt, { allowSpecialDrills: true });
        break;
      }

      case '10_FINISHING_BONUS_AND_VICTORY_SHEATHE': {
        if (this.game.combatFSM?.state === DUEL_STATES.FINISHING_BONUS_PHASE) {
          this._stepTacticalCombat(dt, { allowSpecialDrills: false });
          break;
        }
        if (phase === 'VICTORY_SHEATHE') {
          // Watch Siris's `0.95s` `Sheathe_Stow` (`WeaponMountR -> ChestMount`) complete over the fallen Titan!
          break;
        }
        if (screen === UI_SCREENS.VICTORY) {
          this._roomsCleared += 1;
          if (!this.animationsVerified.has('Sheathe_Stow')) {
            this._recordAnomaly('MISSING_SHEATHE', 'Sheathe_Stow was not observed on duel victory');
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'victory_continue');
            this.cooldownSec = 0.22;
            this._advanceStage('11_PATH_FORK_TO_NEXT_ROOM');
            break;
          }
          const contBtn = this._q('[data-continue]');
          if (contBtn) {
            this.clickElement(contBtn, 'victory_continue');
            this.cooldownSec = 0.22;
            this._advanceStage('11_PATH_FORK_TO_NEXT_ROOM');
          }
        }
        break;
      }

      case '11_PATH_FORK_TO_NEXT_ROOM': {
        if (phase === 'EXPLORATION') {
          if (this.game.slot.currentNodeId !== 'NODE_01') {
            this._storePhase2Step = 0;
            this._advanceStage('12_STORE_STATS_POTION_AND_BUY_RING');
            break;
          }
          if (this.game.isGuidedWalking) {
            break;
          }
          // Collect any post-victory unlocked chest or loot first
          const lootBadge = this._q('.ib-loot-target:not(.is-locked-chest)');
          if (lootBadge) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'explore_loot_badge');
            } else {
              this.clickElement(this._parentOrSelf(lootBadge), 'explore_loot_badge');
            }
            this.cooldownSec = 0.12;
            break;
          }
          const pathNode = this._q('.ib-blue-path-ring');
          if (pathNode) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'blue_path_fork');
            } else {
              this.clickElement(this._parentOrSelf(pathNode), 'blue_path_fork');
            }
            this.cooldownSec = 0.15;
            break;
          }
          const returnEntryVp = this._q('[data-vantage-id="entry"]');
          if (returnEntryVp) {
            this.clickElement(returnEntryVp, 'explore_return_entry');
            this.cooldownSec = 0.14;
          } else {
            this._panExplorationTowardPoint([0, 1.4, -6.5]);
            this.cooldownSec = 0.22;
          }
        }
        break;
      }

      case '12_STORE_STATS_POTION_AND_BUY_RING': {
        if (phase === 'EXPLORATION') {
          if (this.game.isGuidedWalking || (this.game.renderer.camera.isWalkingRail && this.stageElapsedSec < 4.5)) {
            break;
          }
          // Pan & pick up `chest_01` / room loot in NODE_02 so we have plenty of Gold for `rng_01` / `rng_02`!
          if (this.game.slot.currentNodeId === 'NODE_02' && !this.buttonsVerified.has('node02_pan')) {
            if (this.isGamepadProfile) {
              this.beginHoldGamepadRightStickX(-0.85, 0.24, 'node02_pan');
              this.cooldownSec = 0.28;
              break;
            }
            if (this.isKeyboardProfile) {
              this.wheelCanvas({ deltaX: -140, deltaY: -30 }, 'node02_pan');
              this.cooldownSec = 0.15;
              break;
            }
            const panLayer = this._q('.ib-interactive');
            if (panLayer) {
              this.dragElementHorizontal(panLayer, -140, 'node02_pan');
              this.cooldownSec = 0.15;
              break;
            }
          }
          const lootBadge = this._q('.ib-loot-target');
          if (lootBadge) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'explore_loot_badge');
            } else {
              this.clickElement(this._parentOrSelf(lootBadge), 'explore_loot_badge');
            }
            this.cooldownSec = 0.12;
            break;
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS, 'open_store_notch_2');
            this.cooldownSec = 0.20;
            break;
          }
          const storeNotch = this._q('.ib-top-sword-notch');
          if (storeNotch) {
            this.clickElement(storeNotch, 'open_store_notch_2');
            this.cooldownSec = 0.20;
          }
          break;
        }

        if (screen !== UI_SCREENS.CHARACTER_STORE) break;

        if (this._storePhase2Step === 0) {
          // Drink potion via top-bar `POTION x...` pill (`Y` on Gamepad) if Siris took chip damage -> verifies `Use_Potion_Drink`!
          const quickPot = this._findButtonByText('POTION X');
          if (quickPot) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.Y_TRIANGLE, 'store_use_potion');
            } else {
              this.clickElement(quickPot, 'store_use_potion');
            }
            this._storePhase2Step = 1;
            this.cooldownSec = 0.30;
            break;
          }
          this._storePhase2Step = 1;
        }

        if (this._storePhase2Step === 1) {
          // Switch to STATS / CHARACTER mode (`X` on Gamepad) to allocate any earned Skill Points (`+`) & check `USE POTION`!
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'store_mode_stats');
          } else {
            const statsBtn = this._findButtonByText('STATS') || this._findButtonByText('CHARACTER');
            if (statsBtn) {
              this.clickElement(statsBtn, 'store_mode_stats');
            }
          }
          this._storePhase2Step = 2;
          this.cooldownSec = 0.12;
          break;
        }

        if (this._storePhase2Step === 2) {
          const usePotBtn = this._findButtonByText('USE POTION');
          if (usePotBtn && !usePotBtn.disabled) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.Y_TRIANGLE, 'store_use_potion');
            } else {
              this.clickElement(usePotBtn, 'store_use_potion');
            }
            this.cooldownSec = 0.28;
            this._storePhase2Step = 3;
            break;
          }
          const plusBtns = this._qAll('button').filter((b) => b.textContent.trim() === '+' && !b.disabled);
          if (plusBtns.length > 0) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'store_stats_allocate');
            } else {
              this.clickElement(plusBtns[0], 'store_stats_allocate');
            }
            this.cooldownSec = 0.12;
            break;
          }
          if (this.isGamepadProfile && this.game.ui?.characterStoreUI?.viewMode === 'STATS') {
            this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE);
            this._storePhase2Step = 3;
            this.cooldownSec = 0.10;
            break;
          }
          this._storePhase2Step = 3;
        }

        if (this._storePhase2Step === 3) {
          // Switch to `Rings` tab (`RB` on Gamepad) to buy & auto-equip an affordable Magic Ring (`rng_01` $490 / `rng_02` $520)!
          if (this.isGamepadProfile) {
            if (this.game.ui?.characterStoreUI?.viewMode === 'STATS') {
              this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE);
              this.cooldownSec = 0.10;
              break;
            }
            if (this.game.ui?.characterStoreUI?.activeCategory !== 'ring') {
              this.tapGamepadButton(GAMEPAD_BUTTONS.RB_R1, 'store_rings_for_buy');
              this.cooldownSec = 0.10;
              break;
            }
            this.buttonsVerified.add('store_rings_for_buy');
            this._storePhase2Step = 4;
            this.cooldownSec = 0.08;
            break;
          }
          const ringsTab = this._findButtonByText('Rings');
          if (ringsTab) this.clickElement(ringsTab, 'store_rings_for_buy');
          this._storePhase2Step = 4;
          this.cooldownSec = 0.12;
          break;
        }

        if (this._storePhase2Step === 4) {
          const cards = this._qAll('.ib-carousel-card');
          if (this.isGamepadProfile) {
            const firstId = cards[0]?.dataset?.itemId || cards[0]?.getAttribute?.('data-item-id') || null;
            if (firstId && this.game.ui?.characterStoreUI?.selectedItemId !== firstId) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_LEFT);
              this.cooldownSec = 0.10;
              break;
            }
            this._storePhase2Step = 5;
            this.cooldownSec = 0.08;
            break;
          }
          // Pick cheapest ring card (`rng_01` or `rng_02`)
          if (cards[0]) this.clickElement(cards[0]);
          this._storePhase2Step = 5;
          this.cooldownSec = 0.12;
          break;
        }

        if (this._storePhase2Step === 5) {
          const actionOrb = this._q('.ib-action-orb-lg');
          if (actionOrb && !actionOrb.disabled && actionOrb.textContent !== '✓') {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'store_buy_or_equip');
            } else {
              this.clickElement(actionOrb, 'store_buy_or_equip');
            }
          }
          this._storePhase2Step = 6;
          this.cooldownSec = 0.25;
          break;
        }

        if (this.isGamepadProfile) {
          this.tapGamepadButton(GAMEPAD_BUTTONS.B_CIRCLE, 'store_return_2');
          this.cooldownSec = 0.22;
          this._advanceStage('13_COMBAT_MAGIC_RUNE_DRAW');
          break;
        }
        if (this.isKeyboardProfile) {
          this.tapKey('Escape', 'Escape', 'store_return_2');
          this.cooldownSec = 0.22;
          this._advanceStage('13_COMBAT_MAGIC_RUNE_DRAW');
          break;
        }
        const returnBtn = this._findButtonByText('< RETURN');
        if (returnBtn) {
          this.clickElement(returnBtn, 'store_return_2');
          this.cooldownSec = 0.22;
          this._advanceStage('13_COMBAT_MAGIC_RUNE_DRAW');
        }
        break;
      }

      case '13_COMBAT_MAGIC_RUNE_DRAW': {
        if (phase === 'EXPLORATION') {
          if (this.game.isGuidedWalking) {
            break;
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'engage_titan_orb');
            this.cooldownSec = 0.25;
            break;
          }
          const engageOrb = this._q('.ib-engage-reticle');
          if (engageOrb) {
            this.clickElement(this._parentOrSelf(engageOrb), 'engage_titan_orb');
            this.cooldownSec = 0.25;
            break;
          }
          const pathNode = this._q('[data-hotspot-kind="path"]');
          if (pathNode) {
            this.clickElement(pathNode, 'path_fork_tap');
            this.cooldownSec = 0.25;
          }
          break;
        }
        if (phase === 'COMBAT') {
          this._stepTacticalCombat(dt, { allowSpecialDrills: true });
          if (this._testedMagicCast || !this.game.combatFSM?.magicController?.hasCastableSpells?.()) {
            this._advanceStage('14_COMBAT_STAB_SUPER_AND_PAUSE');
          }
        } else if (phase === 'VICTORY_SHEATHE' || screen === UI_SCREENS.VICTORY) {
          this._advanceStage('15_MULTI_ROOM_CASTLE_CLIMB');
        }
        break;
      }

      case '14_COMBAT_STAB_SUPER_AND_PAUSE': {
        if (phase === 'COMBAT') {
          this._stepTacticalCombat(dt, { allowSpecialDrills: true });
        } else if (phase === 'VICTORY_SHEATHE') {
          break;
        } else if (screen === UI_SCREENS.VICTORY) {
          this._roomsCleared += 1;
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'victory_continue');
            this.cooldownSec = 0.22;
            this._advanceStage('15_MULTI_ROOM_CASTLE_CLIMB');
            break;
          }
          const contBtn = this._q('[data-continue]');
          if (contBtn) {
            this.clickElement(contBtn, 'victory_continue');
            this.cooldownSec = 0.22;
            this._advanceStage('15_MULTI_ROOM_CASTLE_CLIMB');
          }
        }
        break;
      }

      case '15_MULTI_ROOM_CASTLE_CLIMB': {
        if (!this.includeBossClimb && this._roomsCleared >= this.maxCampaignRooms) {
          this._advanceStage(this.includeArenaModes ? '17_RETURN_TO_TITLE_SCREEN' : '21_FINAL_TELEMETRY_AUDIT');
          break;
        }

        if (screen === UI_SCREENS.CUTSCENE) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'cutscene_skip');
            this.cooldownSec = 0.16;
          } else {
            const skipBtn = this._q('.ib-cutscene-ff-btn');
            if (skipBtn) {
              this.clickElement(skipBtn, 'cutscene_skip');
              this.cooldownSec = 0.16;
            }
          }
          break;
        }

        if (screen === UI_SCREENS.THRONE_CHOICE) {
          this._advanceStage('16_BOSS_THRONE_AND_ENDING_B');
          break;
        }

        if (screen === UI_SCREENS.VICTORY) {
          this._roomsCleared += 1;
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'victory_continue');
            this.cooldownSec = 0.20;
          } else {
            const contBtn = this._q('[data-continue]');
            if (contBtn) {
              this.clickElement(contBtn, 'victory_continue');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }

        if (screen === UI_SCREENS.DEFEAT) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'defeat_recover');
            this.cooldownSec = 0.25;
          } else {
            const retry = this._findButtonByText('RESTART BATTLE') || this._findButtonByText('SAVE & NEXT BLOODLINE');
            if (retry) {
              this.clickElement(retry, 'defeat_recover');
              this.cooldownSec = 0.25;
            }
          }
          break;
        }

        if (screen === UI_SCREENS.BLOODLINE_CARD) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'bloodline_enter');
            this.cooldownSec = 0.20;
          } else {
            const enterBtn = this._q('[data-begin-bl]');
            if (enterBtn) {
              this.clickElement(enterBtn, 'bloodline_enter');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }

        if (phase === 'EXPLORATION') {
          if (this.game.isGuidedWalking) {
            break;
          }
          if (this._roomsCleared >= this.maxCampaignRooms) {
            this._advanceStage(this.includeArenaModes ? '17_RETURN_TO_TITLE_SCREEN' : '21_FINAL_TELEMETRY_AUDIT');
            break;
          }

          // Collect visible room loot / chests (skipping unopenable key-locked chests)
          const lootBadge = this._q('.ib-loot-target:not(.is-locked-chest)');
          if (lootBadge) {
            const lootHost = this._parentOrSelf(lootBadge);
            const lootKey = `${this.game.slot.currentNodeId}:${lootHost?.getAttribute?.('data-loot-id') || lootBadge.textContent}`;
            if (!this._skippedLootKeys) this._skippedLootKeys = new Set();
            if (!this._skippedLootKeys.has(lootKey)) {
              this._skippedLootKeys.add(lootKey);
              if (this.isGamepadProfile) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.X_SQUARE, 'explore_loot_badge');
              } else {
                this.clickElement(lootHost, 'explore_loot_badge');
              }
              this.cooldownSec = 0.10;
              break;
            }
          }

          // If we still haven't bought a Magic Ring and now have >= $490 gold, pop into Store and buy `rng_01`!
          if (!this.game.slot.equipped?.ring && (this.game.slot.gold || 0) >= 490) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS, 'open_store_for_ring');
              this._storePhase2Step = 3;
              this.cooldownSec = 0.18;
              this._advanceStage('12_STORE_STATS_POTION_AND_BUY_RING');
              break;
            }
            const storeNotch = this._q('.ib-top-sword-notch');
            if (storeNotch) {
              this.clickElement(storeNotch, 'open_store_for_ring');
              this._storePhase2Step = 3;
              this.cooldownSec = 0.18;
              this._advanceStage('12_STORE_STATS_POTION_AND_BUY_RING');
              break;
            }
          }

          // Engage room Titan if alive!
          const engageOrb = this._q('.ib-engage-reticle');
          if (engageOrb) {
            if (this.game.slot.currentNodeId === 'NODE_11') {
              this._advanceStage('16_BOSS_THRONE_AND_ENDING_B');
            }
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'engage_titan_orb');
            } else {
              this.clickElement(this._parentOrSelf(engageOrb), 'engage_titan_orb');
            }
            this.cooldownSec = 0.20;
            break;
          }

          // Otherwise advance along the upper Castle Boss route (Courtyard -> Brute NODE_04 -> Giant NODE_06 -> Dark Knight NODE_10 -> Raidriar NODE_11)!
          const pathBadges = this._qAll('.ib-world-node').filter((n) =>
            Boolean(n.querySelector('.ib-blue-path-ring'))
          );
          if (pathBadges.length > 0) {
            let targetIdx = pathBadges.findIndex((n) =>
              /GOD KING|THRONE ROOM|MASSIVE CENTRAL GATE|CHALLENGE COURTYARD|MAIN COURTYARD|ATRIUM & ELEVATOR|INNER HALL/i.test(
                this._elementTextUpper(n)
              )
            );
            if (targetIdx < 0) targetIdx = 0;
            if (this.isGamepadProfile) {
              const curPathIdx = (this.game._gamepadExplorePathIndex ?? 0) % pathBadges.length;
              if (curPathIdx !== targetIdx) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_RIGHT, 'dpad_path_select');
                this.cooldownSec = 0.06;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'blue_path_fork');
                this.cooldownSec = 0.25;
              }
            } else {
              this.clickElement(pathBadges[targetIdx], 'blue_path_fork');
              this.cooldownSec = 0.25;
            }
          }
          break;
        }

        if (phase === 'COMBAT') {
          if (this.game.slot.currentNodeId === 'NODE_11') {
            this._advanceStage('16_BOSS_THRONE_AND_ENDING_B');
            break;
          }
          this._stepTacticalCombat(dt, { allowSpecialDrills: true });
        }
        break;
      }

      case '16_BOSS_THRONE_AND_ENDING_B': {
        if (screen === UI_SCREENS.DEFEAT) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'defeat_recover');
          } else {
            const retry = this._findButtonByText('RESTART BATTLE') || this._findButtonByText('SAVE & NEXT BLOODLINE');
            if (retry) this.clickElement(retry, 'defeat_recover');
          }
          this.cooldownSec = 0.25;
          this._advanceStage('15_MULTI_ROOM_CASTLE_CLIMB');
          break;
        }
        if (screen === UI_SCREENS.CUTSCENE) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'cutscene_skip');
            this.cooldownSec = 0.16;
          } else {
            const skipBtn = this._q('.ib-cutscene-ff-btn');
            if (skipBtn) {
              this.clickElement(skipBtn, 'cutscene_skip');
              this.cooldownSec = 0.16;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.THRONE_CHOICE) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'throne_reclaim_sword');
            this.cooldownSec = 0.20;
          } else {
            const fightBtn = this._findButtonByText('RECLAIM SWORD');
            if (fightBtn) {
              this.clickElement(fightBtn, 'throne_reclaim_sword');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }
        if (phase === 'EXPLORATION' && this.game.slot.currentNodeId === 'NODE_11') {
          if (this.game.isGuidedWalking) {
            break;
          }
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'engage_raidriar');
            this.cooldownSec = 0.20;
          } else {
            const engageOrb = this._q('.ib-engage-reticle');
            if (engageOrb) {
              this.clickElement(this._parentOrSelf(engageOrb), 'engage_raidriar');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }
        if (phase === 'COMBAT') {
          this._stepTacticalCombat(dt, { allowSpecialDrills: true });
          break;
        }
        if (screen === UI_SCREENS.VICTORY) {
          this._roomsCleared += 1;
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'raidriar_victory_continue');
            this.cooldownSec = 0.20;
          } else {
            const contBtn = this._q('[data-continue]');
            if (contBtn) {
              this.clickElement(contBtn, 'raidriar_victory_continue');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.CREDITS) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'credits_continue');
            this.cooldownSec = 0.20;
          } else {
            const credBtn = this._findButtonByText('CONTINUE') || this._findButtonByText('PROCEED');
            if (credBtn) {
              this.clickElement(credBtn, 'credits_continue');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.HOLOGRAM_CONSOLE) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'beacons_hologram_tap');
            this.cooldownSec = 0.20;
          } else {
            const holoNode = this._q('.ib-world-node');
            if (holoNode) {
              this.clickElement(holoNode, 'beacons_hologram_tap');
              this.cooldownSec = 0.20;
            }
          }
          break;
        }
        if (screen === UI_SCREENS.BLOODLINE_CARD) {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'post_raidriar_bloodline');
            this.cooldownSec = 0.22;
            this._advanceStage(this.includeArenaModes ? '17_RETURN_TO_TITLE_SCREEN' : '21_FINAL_TELEMETRY_AUDIT');
          } else {
            const enterBtn = this._q('[data-begin-bl]');
            if (enterBtn) {
              this.clickElement(enterBtn, 'post_raidriar_bloodline');
              this.cooldownSec = 0.22;
              this._advanceStage(this.includeArenaModes ? '17_RETURN_TO_TITLE_SCREEN' : '21_FINAL_TELEMETRY_AUDIT');
            }
          }
          break;
        }
        break;
      }

      case '17_RETURN_TO_TITLE_SCREEN': {
        if (screen === UI_SCREENS.TITLE) {
          this._advanceStage('18_SURVIVOR_ARENA_WAVE');
          break;
        }
        if (screen === UI_SCREENS.CUTSCENE) {
          if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS);
          else {
            const skipBtn = this._q('.ib-cutscene-ff-btn');
            if (skipBtn) this.clickElement(skipBtn);
          }
          this.cooldownSec = 0.16;
          break;
        }
        if (phase === 'COMBAT') {
          if (this.isGamepadProfile) {
            if (!this.game.combatPaused) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS);
              this.cooldownSec = 0.10;
            } else {
              this.tapGamepadButton(GAMEPAD_BUTTONS.B_CIRCLE, 'exit_to_title');
              this.cooldownSec = 0.22;
            }
            break;
          }
          const pauseBtn = this._q('[data-pause-btn]');
          if (pauseBtn && !this.game.combatPaused) {
            this.clickElement(pauseBtn);
            this.cooldownSec = 0.10;
            break;
          }
          const exitBtn = this._q('[data-title]');
          if (exitBtn) {
            this.clickElement(exitBtn, 'exit_to_title');
            this.cooldownSec = 0.22;
          }
          break;
        }
        if (phase === 'EXPLORATION') {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS);
            this.cooldownSec = 0.20;
            break;
          }
          // Engage room Titan briefly so we can use the authentic Combat Pause -> `EXIT TO TITLE` button!
          const engageOrb = this._q('.ib-engage-reticle');
          if (engageOrb) {
            this.clickElement(this._parentOrSelf(engageOrb));
            this.cooldownSec = 0.20;
          } else {
            const pathNode = this._q('.ib-blue-path-ring');
            if (pathNode) this.clickElement(this._parentOrSelf(pathNode));
            this.cooldownSec = 0.20;
          }
        }
        break;
      }

      case '18_SURVIVOR_ARENA_WAVE': {
        if (screen === UI_SCREENS.TITLE) {
          const tapStart = this._q('.ib-tap-start-prompt');
          if (tapStart) {
            if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS);
            else this.clickElement(tapStart);
            this.cooldownSec = 0.10;
            break;
          }
          const survBtn = this._findButtonByText('SURVIVOR ARENA');
          if (survBtn) {
            if (this.isGamepadProfile) {
              if ((this.game._gamepadTitleMenuIndex ?? 0) !== 1) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_DOWN, 'title_dpad_survivor');
                this.cooldownSec = 0.06;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'survivor_arena');
                this.cooldownSec = 0.22;
              }
            } else {
              this.clickElement(survBtn, 'survivor_arena');
              this.cooldownSec = 0.22;
            }
          }
          break;
        }

        if (phase === 'COMBAT' && this.game.survivorSession) {
          // Once Wave 2 has started, exit cleanly via Pause -> `EXIT TO TITLE` to test 1v1 Multiplayer next!
          if (this.game.survivorSession.wave >= 2) {
            if (this.isGamepadProfile) {
              if (!this.game.combatPaused) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.START_OPTIONS);
                this.cooldownSec = 0.10;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.B_CIRCLE, 'survivor_exit_title');
                this.cooldownSec = 0.22;
                this._advanceStage('19_MULTIPLAYER_1V1_LOBBY');
              }
              break;
            }
            const pauseBtn = this._q('[data-pause-btn]');
            if (pauseBtn && !this.game.combatPaused) {
              this.clickElement(pauseBtn);
              this.cooldownSec = 0.10;
              break;
            }
            const exitBtn = this._q('[data-title]');
            if (exitBtn) {
              this.clickElement(exitBtn, 'survivor_exit_title');
              this.cooldownSec = 0.22;
              this._advanceStage('19_MULTIPLAYER_1V1_LOBBY');
              break;
            }
          }
          this._stepTacticalCombat(dt, { allowSpecialDrills: true });
          break;
        }

        if (screen === UI_SCREENS.ARENA_PVP && this.game.ui.arenaHUD?.state.subMode === 'SURVIVOR_BANNER') {
          if (this.isGamepadProfile) {
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'survivor_next_wave');
            this.cooldownSec = 0.22;
          } else {
            const nextWaveBtn = this._q('[data-surv-next]');
            if (nextWaveBtn) {
              this.clickElement(nextWaveBtn, 'survivor_next_wave');
              this.cooldownSec = 0.22;
            }
          }
        }
        break;
      }

      case '19_MULTIPLAYER_1V1_LOBBY': {
        if (screen === UI_SCREENS.TITLE) {
          const tapStart = this._q('.ib-tap-start-prompt');
          if (tapStart) {
            if (this.isGamepadProfile) this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS);
            else this.clickElement(tapStart);
            this.cooldownSec = 0.10;
            break;
          }
          const mpBtn = this._findButtonByText('MULTIPLAYER 1V1');
          if (mpBtn) {
            if (this.isGamepadProfile) {
              if ((this.game._gamepadTitleMenuIndex ?? 0) !== 2) {
                this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_DOWN, 'title_dpad_mp');
                this.cooldownSec = 0.06;
              } else {
                this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'multiplayer_1v1_titan');
                this.cooldownSec = 0.22;
              }
            } else {
              this.clickElement(mpBtn, 'multiplayer_1v1_titan');
              this.cooldownSec = 0.22;
            }
          }
          break;
        }

        if (screen === UI_SCREENS.ARENA_PVP && this.game.ui.arenaHUD?.state.subMode === 'MP_LOBBY') {
          if (this.isGamepadProfile) {
            this.buttonsVerified.add('mp_pick_titan_01');
            this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'mp_start_round');
            this._titanPvpSwipes = 0;
            this.cooldownSec = 0.25;
            this._advanceStage('20_MULTIPLAYER_TITAN_COMBAT');
            break;
          }
          const pickT1 = this._q('[data-pick-titan="titan_01"]');
          if (pickT1) this.clickElement(pickT1, 'mp_pick_titan_01');
          const startRoundBtn = this._q('[data-start-round]');
          if (startRoundBtn) {
            this.clickElement(startRoundBtn, 'mp_start_round');
            this._titanPvpSwipes = 0;
            this.cooldownSec = 0.25;
            this._advanceStage('20_MULTIPLAYER_TITAN_COMBAT');
          }
        }
        break;
      }

      case '20_MULTIPLAYER_TITAN_COMBAT': {
        if (
          phase === 'ARENA_PVP' &&
          !this.game._transitionLock &&
          this.game.sceneActors?.titan &&
          this.game.sceneActors?.siris &&
          this.game.arenaTitanCtrl &&
          this.game.combatFSM
        ) {
          // Adjust heavy/fast slider on first frame via D-Pad Up or genuine DOM `Event`!
          if (this._titanPvpSwipes === 0 && !this.buttonsVerified.has('titan_pvp_speed_slider')) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.DPAD_UP, 'titan_pvp_speed_slider');
              this.cooldownSec = 0.08;
              break;
            }
            const slider = this._q('[data-titan-slider]');
            if (slider) {
              slider.value = '0.80';
              slider.dispatchEvent?.(this._makeDOMEvent('input', { target: slider }));
              slider.dispatchEvent?.(this._makeDOMEvent('change', { target: slider }));
              this.buttonsVerified.add('titan_pvp_speed_slider');
            }
          }

          // Pop any floating Fury Skulls if Knight stunned Titan
          const skullEl = this._q('.ib-fury-skull-pop');
          if (skullEl) {
            if (this.isGamepadProfile) {
              this.tapGamepadButton(GAMEPAD_BUTTONS.A_CROSS, 'titan_pvp_fury_skull');
            } else {
              this.clickElement(skullEl, 'titan_pvp_fury_skull');
            }
            this.cooldownSec = 0.10;
            break;
          }

          if (this.game.combatFSM.state === DUEL_STATES.NEUTRAL_STANDOFF) {
            const swipeDirs = [DIR.L, DIR.R, DIR.D, DIR.UL];
            const d = swipeDirs[this._titanPvpSwipes % swipeDirs.length];
            this.swipeCanvasDir(d);
            this._titanPvpSwipes += 1;
            this.buttonsVerified.add('titan_pvp_swipe_attack');
            this.cooldownSec = 0.25;
          }

          if (this._titanPvpSwipes >= 4 && this.stageElapsedSec >= 2.2) {
            this._advanceStage('21_FINAL_TELEMETRY_AUDIT');
          }
        } else if (this._titanPvpSwipes >= 2) {
          this._advanceStage('21_FINAL_TELEMETRY_AUDIT');
        }
        break;
      }

      case '21_FINAL_TELEMETRY_AUDIT': {
        this._releaseActiveHold();
        this._releaseActiveKeyHold();
        this._releaseActiveGamepadHold();
        this._flushPendingGamepadPulses();
        const requiredAnims = [
          'Draw_Unsheathe',
          'Sheathe_Stow',
          'Equip_Weapon_Flourish',
          'Equip_Shield_Brace',
          'Equip_Helm_Check',
          'Equip_Armor_Flex',
          'Equip_Ring_Check',
          'Block_Idle',
          'Dodge_Left',
          'Dodge_Right',
          'Combo_Finish_Heavy',
        ];
        const hasFinisherAnim =
          this.animationsVerified.has('Combo_Finish_Heavy') ||
          this.animationsVerified.has('Combo_Finish_Huge') ||
          this.animationsVerified.has('Combo_Finish_Mega') ||
          this.animationsVerified.has('Combo_Finish_Ultra');
        for (const req of requiredAnims) {
          if (req === 'Combo_Finish_Heavy' && hasFinisherAnim) continue;
          if (!this.animationsVerified.has(req)) {
            this._recordAnomaly('MISSING_REQUIRED_ANIM', `${req} was never observed during playthrough`);
          }
        }
        if (this.storeTabsVerified.size < 5) {
          this._recordAnomaly(
            'INCOMPLETE_STORE_TABS',
            `Expected 5 store tabs verified, got ${this.storeTabsVerified.size}`
          );
        }
        if (this.slashDirsVerified.size < 8) {
          this._recordAnomaly(
            'INCOMPLETE_SLASH_DIRS',
            `Expected all 8 slash directions verified, got ${this.slashDirsVerified.size}`
          );
        }
        if (this.socketViolations.length > 0) {
          for (const sv of this.socketViolations) {
            this._recordAnomaly('SOCKET_VIOLATION', sv);
          }
        }
        if (this.prematureCutoffs.length > 0) {
          for (const pc of this.prematureCutoffs) {
            this._recordAnomaly('PREMATURE_CLIP_CUTOFF', pc);
          }
        }
        this._advanceStage('22_COMPLETE');
        this.completed = true;
        this.running = false;
        this._updateStatusHUD();
        this._publishReport();
        break;
      }

      case '22_COMPLETE': {
        this.completed = true;
        this.running = false;
        this._publishReport();
        break;
      }

      default:
        break;
    }

    if (this.framesSimulated % 12 === 0) {
      this._updateStatusHUD();
      this._publishReport();
    }
  }

  /**
   * Deterministically steps the entire human playthrough at `60 Hz` (`dt = 1/60`),
   * yielding to microtasks whenever async `.glb` scene loads or `CombatHUD`'s `320ms`
   * multi-stroke rune timer is active.
   */
  async runFullPlaythrough({
    dt = 1 / 60,
    maxFrames = 36_000,
  } = {}) {
    this.start();
    const yieldMacrotask =
      typeof setImmediate === 'function'
        ? () => new Promise((resolve) => setImmediate(resolve))
        : typeof MessageChannel === 'function'
          ? () =>
              new Promise((resolve) => {
                const ch = new MessageChannel();
                ch.port1.onmessage = () => resolve();
                ch.port2.postMessage(0);
              })
          : () => new Promise((resolve) => setTimeout(resolve, 0));

    let frame = 0;
    while (!this.completed && frame < maxFrames) {
      while (this.game._transitionLock) {
        await yieldMacrotask();
      }
      const prevRuneWait = this._pendingRuneWaitSec;
      this.game.stepFrame(dt);
      frame += 1;

      // Yield to macrotasks every 4 frames so async `loadGLBAsset` / `enterNode` fetch Promises resolve!
      if (frame % 4 === 0) {
        await yieldMacrotask();
      }

      // When `drawSpellRuneOnOverlay` just finished a stroke on `.ib-rune-draw-canvas`,
      // yield once for `CombatHUD`'s real `440ms` multi-stroke `setTimeout` to fire cleanly!
      if (prevRuneWait === 0 && this._pendingRuneWaitSec > 0) {
        await new Promise((resolve) => setTimeout(resolve, 460));
        this._pendingRuneWaitSec = 0;
      }
    }

    if (!this.completed) {
      this._recordAnomaly(
        'MAX_FRAMES_TIMEOUT',
        `Playthrough did not reach 22_COMPLETE within ${maxFrames} frames (stuck at ${this.stage}, phase=${this.game.phase}, screen=${this.game.ui?.activeScreen}, fsm=${this.game.combatFSM?.state}, node=${this.game.slot?.currentNodeId})`
      );
      this._publishReport();
    }
    return this.getReport();
  }
}
