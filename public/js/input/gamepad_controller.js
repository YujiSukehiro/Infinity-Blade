/**
 * Infinity Blade (2010, v1.0-v1.4) — HTML5 W3C Standard Gamepad Controller & Dual-Rumble Haptics
 * (`Xbox Wireless`, `PlayStation DualSense`, and `Apple MFi` on Mac & iPhone/iPad).
 *
 * Pure ES2024 module with zero external dependencies; supports both browser
 * `navigator.getGamepads()` and deterministic `gamepadProvider` injection for `node --test`.
 */

import {
  DIR_NAMES,
  unitVectorForDir,
  quantizeAngleToDir8,
} from '../combat/gestures.js';

export const GAMEPAD_STICK_THRESHOLDS = Object.freeze({
  FLICK_MAG_MIN: 0.62,
  FLICK_RESET_MAX: 0.32,
  LEFT_DODGE_X_MIN: 0.52,
  LEFT_DODGE_X_RESET: 0.25,
  TRIGGER_PRESS_MIN: 0.50,
  TRIGGER_RELEASE_MAX: 0.30,
  STICK_DEADZONE_MIN: 0.05,
  STICK_DEADZONE_MAX: 0.45,
  STICK_DEADZONE_DEFAULT: 0.20,
  FLICK_THRESHOLD_MIN: 0.38,
  FLICK_THRESHOLD_MAX: 0.92,
});

export const GAMEPAD_BUTTONS = Object.freeze({
  A_CROSS: 0,
  B_CIRCLE: 1,
  X_SQUARE: 2,
  Y_TRIANGLE: 3,
  LB_L1: 4,
  RB_R1: 5,
  LT_L2: 6,
  RT_R2: 7,
  BACK_SELECT: 8,
  START_OPTIONS: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
});

export const HAPTIC_RUMBLE_PRESETS = Object.freeze({
  PERFECT_PARRY: Object.freeze({
    preset: 'PERFECT_PARRY',
    duration: 115,
    strongMagnitude: 0.74,
    weakMagnitude: 0.96,
  }),
  SHIELD_BLOCK: Object.freeze({
    preset: 'SHIELD_BLOCK',
    duration: 95,
    strongMagnitude: 0.62,
    weakMagnitude: 0.42,
  }),
  SHIELD_SHATTERED: Object.freeze({
    preset: 'SHIELD_SHATTERED',
    duration: 260,
    strongMagnitude: 1.00,
    weakMagnitude: 0.88,
  }),
  COMBO_FINISHER: Object.freeze({
    preset: 'COMBO_FINISHER',
    duration: 165,
    strongMagnitude: 0.86,
    weakMagnitude: 0.74,
  }),
  SWORD_CLASH: Object.freeze({
    preset: 'SWORD_CLASH',
    duration: 75,
    strongMagnitude: 0.54,
    weakMagnitude: 0.82,
  }),
  SUPER_STRIKE: Object.freeze({
    preset: 'SUPER_STRIKE',
    duration: 220,
    strongMagnitude: 0.96,
    weakMagnitude: 0.90,
  }),
});

const MAX_RUMBLE_HISTORY = 64;

function clamp01(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function readButtonValue(buttons, index) {
  const b = buttons?.[index];
  if (!b) return 0;
  if (typeof b === 'number') return clamp01(b);
  if (typeof b === 'boolean') return b ? 1 : 0;
  if (typeof b.value === 'number' && Number.isFinite(b.value)) {
    return b.pressed ? Math.max(1, clamp01(b.value)) : clamp01(b.value);
  }
  return b.pressed ? 1 : 0;
}

function isDigitalPressed(buttons, index, threshold = 0.50) {
  const b = buttons?.[index];
  if (!b) return false;
  if (typeof b === 'boolean') return b;
  if (typeof b === 'number') return b >= threshold;
  return Boolean(b.pressed) || (typeof b.value === 'number' && b.value >= threshold);
}

export class GamepadController {
  constructor({
    gamepadProvider = null,
    onAction = null,
    onConnectionChange = null,
    invertRightStickY = true,
    stickDeadzone = GAMEPAD_STICK_THRESHOLDS.STICK_DEADZONE_DEFAULT,
    flickThreshold = GAMEPAD_STICK_THRESHOLDS.FLICK_MAG_MIN,
    rumbleEnabled = true,
    win = typeof globalThis.window !== 'undefined' ? globalThis.window : null,
  } = {}) {
    this.gamepadProvider = gamepadProvider;
    this.onAction = onAction;
    this.onConnectionChange = onConnectionChange;
    this.invertRightStickY = Boolean(invertRightStickY);
    this.win = win;

    this.stickDeadzone = GAMEPAD_STICK_THRESHOLDS.STICK_DEADZONE_DEFAULT;
    this.flickThreshold = GAMEPAD_STICK_THRESHOLDS.FLICK_MAG_MIN;
    this.flickResetThreshold = GAMEPAD_STICK_THRESHOLDS.FLICK_RESET_MAX;
    this.leftDodgeThreshold = GAMEPAD_STICK_THRESHOLDS.LEFT_DODGE_X_MIN;
    this.leftDodgeResetThreshold = GAMEPAD_STICK_THRESHOLDS.LEFT_DODGE_X_RESET;
    this.rumbleEnabled = true;
    this.setDeadzone({ stickDeadzone, flickThreshold, rumbleEnabled });

    this.activeGamepadIndex = null;
    this.connected = false;
    this._rsArmed = true;
    this._holdingBlock = false;
    this._activeDodgeSide = null; // 'LEFT' | 'RIGHT' | null
    this._prevButtons = new Map(); // buttonIndex -> boolean

    this.lastRumble = null;
    this.rumbleHistory = [];
    this.queuedActions = [];

    this._onConnectBound = (e) => {
      this.connected = true;
      if (typeof e?.gamepad?.index === 'number') {
        this.activeGamepadIndex = e.gamepad.index;
      }
      this.onConnectionChange?.({ connected: true, gamepad: e?.gamepad || null });
    };
    this._onDisconnectBound = (e) => {
      const pads = this._readGamepads();
      const anyLeft = pads.some((p) => p && p.connected !== false);
      this.connected = anyLeft;
      if (!anyLeft) {
        this._resetHeldStates();
        this.activeGamepadIndex = null;
      }
      this.onConnectionChange?.({ connected: false, gamepad: e?.gamepad || null });
    };

    if (this.win && typeof this.win.addEventListener === 'function') {
      this.win.addEventListener('gamepadconnected', this._onConnectBound);
      this.win.addEventListener('gamepaddisconnected', this._onDisconnectBound);
    }
  }

  setGamepadProvider(provider) {
    this.gamepadProvider = provider;
    return this;
  }

  /**
   * Cycle 23: Runtime-configurable Gamepad stick deadzone, right-stick slash flick threshold,
   * and dual-motor haptic rumble toggle (`setDeadzone({ stickDeadzone, flickThreshold, rumbleEnabled })`).
   */
  setDeadzone(config = {}) {
    const opts =
      typeof config === 'number'
        ? { stickDeadzone: config }
        : config && typeof config === 'object'
          ? config
          : {};

    if (opts.stickDeadzone !== undefined && Number.isFinite(Number(opts.stickDeadzone))) {
      const clampedDz = Math.max(
        GAMEPAD_STICK_THRESHOLDS.STICK_DEADZONE_MIN,
        Math.min(GAMEPAD_STICK_THRESHOLDS.STICK_DEADZONE_MAX, Number(opts.stickDeadzone))
      );
      this.stickDeadzone = +clampedDz.toFixed(4);
    }

    if (opts.flickThreshold !== undefined && Number.isFinite(Number(opts.flickThreshold))) {
      const rawFlick = Number(opts.flickThreshold);
      const clampedFlick = Math.max(
        GAMEPAD_STICK_THRESHOLDS.FLICK_THRESHOLD_MIN,
        Math.min(GAMEPAD_STICK_THRESHOLDS.FLICK_THRESHOLD_MAX, rawFlick)
      );
      this.flickThreshold = +clampedFlick.toFixed(4);
    }

    // Guarantee clean separation (`>= 0.08`) between flick activation and stick deadzone / hysteresis reset
    if (this.flickThreshold < this.stickDeadzone + 0.08) {
      this.flickThreshold = +Math.min(
        GAMEPAD_STICK_THRESHOLDS.FLICK_THRESHOLD_MAX,
        this.stickDeadzone + 0.08
      ).toFixed(4);
    }
    const baseReset = Math.max(GAMEPAD_STICK_THRESHOLDS.FLICK_RESET_MAX, this.stickDeadzone + 0.04);
    this.flickResetThreshold = +Math.min(this.flickThreshold - 0.06, baseReset).toFixed(4);

    const isDefaultDeadzone =
      Math.abs(this.stickDeadzone - GAMEPAD_STICK_THRESHOLDS.STICK_DEADZONE_DEFAULT) < 1e-4;
    this.leftDodgeThreshold = isDefaultDeadzone
      ? GAMEPAD_STICK_THRESHOLDS.LEFT_DODGE_X_MIN
      : +Math.min(0.88, Math.max(GAMEPAD_STICK_THRESHOLDS.LEFT_DODGE_X_MIN, this.stickDeadzone + 0.22)).toFixed(4);
    this.leftDodgeResetThreshold = isDefaultDeadzone
      ? GAMEPAD_STICK_THRESHOLDS.LEFT_DODGE_X_RESET
      : +Math.min(this.leftDodgeThreshold - 0.08, Math.max(0.12, this.stickDeadzone)).toFixed(4);

    if (opts.rumbleEnabled !== undefined) {
      this.rumbleEnabled = Boolean(opts.rumbleEnabled);
    }

    return this.getDeadzoneConfig();
  }

  getDeadzoneConfig() {
    return {
      stickDeadzone: this.stickDeadzone,
      flickThreshold: this.flickThreshold,
      flickResetThreshold: this.flickResetThreshold,
      leftDodgeThreshold: this.leftDodgeThreshold,
      leftDodgeResetThreshold: this.leftDodgeResetThreshold,
      rumbleEnabled: this.rumbleEnabled,
    };
  }

  _readGamepads() {
    try {
      if (typeof this.gamepadProvider === 'function') {
        const res = this.gamepadProvider();
        return Array.isArray(res) ? res : res ? [res] : [];
      }
      if (typeof globalThis.navigator?.getGamepads === 'function') {
        const raw = globalThis.navigator.getGamepads();
        return raw ? Array.from(raw) : [];
      }
    } catch {
      // Safe fallback when Gamepad API is restricted by Permissions-Policy
    }
    return [];
  }

  getActiveGamepad() {
    const pads = this._readGamepads();
    if (
      this.activeGamepadIndex !== null &&
      pads[this.activeGamepadIndex] &&
      pads[this.activeGamepadIndex].connected !== false
    ) {
      return pads[this.activeGamepadIndex];
    }
    for (let i = 0; i < pads.length; i += 1) {
      const p = pads[i];
      if (p && p.connected !== false && (p.mapping === 'standard' || !p.mapping)) {
        this.activeGamepadIndex = p.index ?? i;
        return p;
      }
    }
    for (let i = 0; i < pads.length; i += 1) {
      const p = pads[i];
      if (p && p.connected !== false) {
        this.activeGamepadIndex = p.index ?? i;
        return p;
      }
    }
    return null;
  }

  _emitAction(action) {
    this.queuedActions.push(action);
    if (this.queuedActions.length > 64) {
      this.queuedActions.shift();
    }
    if (typeof this.onAction === 'function') {
      this.onAction(action);
    }
  }

  drainActions() {
    const out = this.queuedActions.slice();
    this.queuedActions.length = 0;
    return out;
  }

  _resetHeldStates() {
    if (this._holdingBlock) {
      this._holdingBlock = false;
      this._emitAction({ type: 'BLOCK_END', source: 'GAMEPAD_DISCONNECT' });
    }
    if (this._activeDodgeSide) {
      const prevSide = this._activeDodgeSide;
      this._activeDodgeSide = null;
      this._emitAction({ type: 'DODGE_END', side: prevSide, source: 'GAMEPAD_DISCONNECT' });
    }
    this._rsArmed = true;
    this._prevButtons.clear();
  }

  /**
   * Polls W3C Standard Gamepad axes & buttons once per frame (`60 Hz`).
   */
  poll(_dt = 1 / 60) {
    const pad = this.getActiveGamepad();
    if (!pad) {
      if (this.connected) {
        this.connected = false;
        this._resetHeldStates();
      }
      return [];
    }
    this.connected = true;

    const emittedThisPoll = [];
    const pushAct = (act) => {
      emittedThisPoll.push(act);
      this._emitAction(act);
    };

    const axes = pad.axes || [];
    const buttons = pad.buttons || [];

    // 1. Right Stick (`axes[2], axes[3]`) 8-Octant Sword Slash & Opposing Parry Flick
    //    Applies radial `this.stickDeadzone`, fires on `mag >= this.flickThreshold`,
    //    and disarms until returned inside hysteresis `< this.flickResetThreshold`!
    const rsX = Number.isFinite(axes[2]) ? axes[2] : 0;
    const rawRsY = Number.isFinite(axes[3]) ? axes[3] : 0;
    const rsYUp = this.invertRightStickY ? -rawRsY : rawRsY;
    const rawRsMag = Math.hypot(rsX, rsYUp);
    const rsMag = rawRsMag <= this.stickDeadzone ? 0 : rawRsMag;

    if (!this._rsArmed) {
      if (rawRsMag < this.flickResetThreshold) {
        this._rsArmed = true;
      }
    } else if (rsMag >= this.flickThreshold) {
      this._rsArmed = false;
      const dir = quantizeAngleToDir8(rsX, rsYUp);
      const nx = rsX / rawRsMag;
      const ny = rsYUp / rawRsMag;
      pushAct({
        type: 'SLASH_SWIPE',
        dir,
        dirName: DIR_NAMES[dir],
        vector: { x: nx, y: ny },
        snappedVector: unitVectorForDir(dir),
        magnitude: +rawRsMag.toFixed(4),
        source: 'GAMEPAD_RIGHT_STICK',
      });
    }

    // 2. Left Bumper (`buttons[4]`) or Left Trigger (`buttons[6]`) -> Hold Shield Block
    const lbDown = isDigitalPressed(buttons, GAMEPAD_BUTTONS.LB_L1);
    const ltVal = readButtonValue(buttons, GAMEPAD_BUTTONS.LT_L2);
    const blockWanted = this._holdingBlock
      ? (lbDown || ltVal > GAMEPAD_STICK_THRESHOLDS.TRIGGER_RELEASE_MAX)
      : (lbDown || ltVal >= GAMEPAD_STICK_THRESHOLDS.TRIGGER_PRESS_MIN);

    if (blockWanted && !this._holdingBlock) {
      this._holdingBlock = true;
      pushAct({ type: 'BLOCK_START', source: lbDown ? 'GAMEPAD_LB' : 'GAMEPAD_LT' });
    } else if (!blockWanted && this._holdingBlock) {
      this._holdingBlock = false;
      pushAct({ type: 'BLOCK_END', source: 'GAMEPAD_BLOCK_RELEASE' });
    }

    // 3. Left Stick X (`axes[0]`) or D-Pad Left/Right (`buttons[14]` / `buttons[15]`) -> Dodge Left / Right
    const rawLsX = Number.isFinite(axes[0]) ? axes[0] : 0;
    const lsX = Math.abs(rawLsX) <= this.stickDeadzone ? 0 : rawLsX;
    const dpadLeft = isDigitalPressed(buttons, GAMEPAD_BUTTONS.DPAD_LEFT);
    const dpadRight = isDigitalPressed(buttons, GAMEPAD_BUTTONS.DPAD_RIGHT);

    let desiredDodge = null;
    if (dpadLeft && !dpadRight) {
      desiredDodge = 'LEFT';
    } else if (dpadRight && !dpadLeft) {
      desiredDodge = 'RIGHT';
    } else if (this._activeDodgeSide === 'LEFT') {
      if (rawLsX <= -this.leftDodgeResetThreshold) {
        desiredDodge = 'LEFT';
      } else if (lsX >= this.leftDodgeThreshold) {
        desiredDodge = 'RIGHT';
      }
    } else if (this._activeDodgeSide === 'RIGHT') {
      if (rawLsX >= this.leftDodgeResetThreshold) {
        desiredDodge = 'RIGHT';
      } else if (lsX <= -this.leftDodgeThreshold) {
        desiredDodge = 'LEFT';
      }
    } else if (lsX <= -this.leftDodgeThreshold) {
      desiredDodge = 'LEFT';
    } else if (lsX >= this.leftDodgeThreshold) {
      desiredDodge = 'RIGHT';
    }

    if (desiredDodge !== this._activeDodgeSide) {
      if (this._activeDodgeSide) {
        pushAct({
          type: 'DODGE_END',
          side: this._activeDodgeSide,
          source: 'GAMEPAD_DODGE_RELEASE',
        });
      }
      this._activeDodgeSide = desiredDodge;
      if (desiredDodge) {
        pushAct({
          type: 'DODGE_START',
          side: desiredDodge,
          source: dpadLeft || dpadRight ? 'GAMEPAD_DPAD' : 'GAMEPAD_LEFT_STICK',
        });
      }
    }

    // Helper for rising-edge button presses
    const consumeRisingEdge = (btnIndex, threshold = 0.50) => {
      const nowDown = isDigitalPressed(buttons, btnIndex, threshold);
      const wasDown = Boolean(this._prevButtons.get(btnIndex));
      this._prevButtons.set(btnIndex, nowDown);
      return nowDown && !wasDown;
    };

    // 4. `A` / Cross (`buttons[0]`): Stab QTE / Clash QTE / Advance Cutscene / Primary Confirm
    if (consumeRisingEdge(GAMEPAD_BUTTONS.A_CROSS)) {
      pushAct({ type: 'PRIMARY_CONFIRM', source: 'GAMEPAD_A' });
    }

    // 5. `Y` / Triangle (`buttons[3]`) or `RB` (`buttons[5]`): Activate Super
    const yEdge = consumeRisingEdge(GAMEPAD_BUTTONS.Y_TRIANGLE);
    const rbEdge = consumeRisingEdge(GAMEPAD_BUTTONS.RB_R1);
    if (yEdge || rbEdge) {
      pushAct({
        type: 'ACTIVATE_SUPER',
        source: rbEdge ? 'GAMEPAD_RB' : 'GAMEPAD_Y',
      });
    }

    // 6. `X` / Square (`buttons[2]`) or `RT` (`buttons[7]`): Cast Equipped Ring's Primary Magic Spell
    const xEdge = consumeRisingEdge(GAMEPAD_BUTTONS.X_SQUARE);
    const rtEdge = consumeRisingEdge(
      GAMEPAD_BUTTONS.RT_R2,
      GAMEPAD_STICK_THRESHOLDS.TRIGGER_PRESS_MIN
    );
    if (xEdge || rtEdge) {
      pushAct({
        type: 'CAST_PRIMARY_MAGIC',
        source: rtEdge ? 'GAMEPAD_RT' : 'GAMEPAD_X',
      });
    }

    // 7. `Start` / Options (`buttons[9]`): Toggle Pause / Character Store
    if (consumeRisingEdge(GAMEPAD_BUTTONS.START_OPTIONS)) {
      pushAct({ type: 'TOGGLE_PAUSE_OR_STORE', source: 'GAMEPAD_START' });
    }

    return emittedThisPoll;
  }

  /**
   * Triggers calibrated W3C `dual-rumble` haptics with safe no-op fallback when unsupported
   * or muted via `setDeadzone({ rumbleEnabled: false })`.
   */
  triggerRumble(presetKey = 'PERFECT_PARRY', intensityScale = 1.0) {
    const key = String(presetKey || 'PERFECT_PARRY').trim().toUpperCase();
    const spec = HAPTIC_RUMBLE_PRESETS[key] || HAPTIC_RUMBLE_PRESETS.PERFECT_PARRY;
    if (!this.rumbleEnabled) {
      const mutedRec = {
        preset: spec.preset,
        startDelay: 0,
        duration: 0,
        strongMagnitude: 0,
        weakMagnitude: 0,
        actuatorInvoked: false,
        muted: true,
      };
      this.lastRumble = mutedRec;
      return mutedRec;
    }
    const scale = Math.max(0.1, Math.min(1.5, Number(intensityScale) || 1.0));
    const effectParams = {
      startDelay: 0,
      duration: Math.max(20, Math.round(spec.duration * Math.min(1.25, scale))),
      strongMagnitude: +clamp01(spec.strongMagnitude * scale).toFixed(4),
      weakMagnitude: +clamp01(spec.weakMagnitude * scale).toFixed(4),
    };

    let actuatorInvoked = false;
    const pad = this.getActiveGamepad();
    const actuator = pad?.vibrationActuator || pad?.hapticActuators?.[0] || null;
    if (actuator && typeof actuator.playEffect === 'function') {
      try {
        const maybePromise = actuator.playEffect('dual-rumble', effectParams);
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
        actuatorInvoked = true;
      } catch {
        // Safe no-op when browser / OS denies haptic playback
      }
    } else if (actuator && typeof actuator.pulse === 'function') {
      try {
        actuator.pulse(effectParams.strongMagnitude, effectParams.duration);
        actuatorInvoked = true;
      } catch {
        // Safe no-op
      }
    }

    const record = {
      preset: spec.preset,
      ...effectParams,
      actuatorInvoked,
    };
    this.lastRumble = record;
    this.rumbleHistory.push(record);
    if (this.rumbleHistory.length > MAX_RUMBLE_HISTORY) {
      this.rumbleHistory.shift();
    }
    return record;
  }

  destroy() {
    if (this.win && typeof this.win.removeEventListener === 'function') {
      this.win.removeEventListener('gamepadconnected', this._onConnectBound);
      this.win.removeEventListener('gamepaddisconnected', this._onDisconnectBound);
    }
    this.queuedActions.length = 0;
  }
}
