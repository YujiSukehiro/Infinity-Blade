/**
 * Ebbsworn - Touch Input, HUD Regions, 8-Way Swipe Slash
 * Recognizer, 1-Slot Late-Cancel Buffer, Stab Reticles & Desktop Input Fallback.
 *
 * Pure ES2024 module with zero external dependencies; runs identically in iOS
 * Safari / desktop Chrome WebGL2 and headless `node --test`.
 */

export const DIR = Object.freeze({
  R: 0,
  UR: 1,
  U: 2,
  UL: 3,
  L: 4,
  DL: 5,
  D: 6,
  DR: 7,
});

export const DIR_NAMES = Object.freeze([
  'Right',
  'Up-Right',
  'Up',
  'Up-Left',
  'Left',
  'Down-Left',
  'Down',
  'Down-Right',
]);

export const DIR_CODES = Object.freeze([
  'R',
  'UR',
  'U',
  'UL',
  'L',
  'DL',
  'D',
  'DR',
]);

const INV_SQRT2 = Math.SQRT1_2;

/**
 * Unit vectors in Ebbsworn logical combat coordinates (+X = Screen Right, +Y = Screen Up).
 */
export const DIR_VECTORS = Object.freeze([
  Object.freeze({ x: 1, y: 0 }),
  Object.freeze({ x: INV_SQRT2, y: INV_SQRT2 }),
  Object.freeze({ x: 0, y: 1 }),
  Object.freeze({ x: -INV_SQRT2, y: INV_SQRT2 }),
  Object.freeze({ x: -1, y: 0 }),
  Object.freeze({ x: -INV_SQRT2, y: -INV_SQRT2 }),
  Object.freeze({ x: 0, y: -1 }),
  Object.freeze({ x: INV_SQRT2, y: -INV_SQRT2 }),
]);

/**
 * Skeletal animation clip names mapped to each 8-way player slash direction.
 */
export const DIR_ANIM_CLIPS = Object.freeze([
  'Slash_L2R',
  'Slash_Diag_DL2UR',
  'Slash_D2U',
  'Slash_Diag_DR2UL',
  'Slash_R2L',
  'Slash_Diag_UR2DL',
  'Slash_U2D',
  'Slash_Diag_UL2DR',
]);

export const GESTURE_CONSTANTS = Object.freeze({
  BASE_LOGICAL_WIDTH: 480,
  BASE_LOGICAL_HEIGHT: 320,
  D_MIN_PT: 42,
  D_EARLY_PT: 64,
  V_MIN_PT_PER_SEC: 320,
  T_MAX_ORIGIN_RESET_SEC: 0.280,
  MIN_STRAIGHTNESS_RATIO: 0.78,

  SLASH_TOTAL_DURATION_SEC: 0.380,
  SLASH_IMPACT_TIME_SEC: 0.160,
  BUFFER_OPEN_TIME_SEC: 0.180,
  DEFENSIVE_CANCEL_TIME_SEC: 0.200,
  OFFENSIVE_CANCEL_TIME_SEC: 0.240,

  STAB_OUTER_RADIUS_PT: 38,
  STAB_INNER_RADIUS_PT: 16,
  STAB_HITBOX_RADIUS_PT: 52,
  STAB_BULLSEYE_RADIUS_PT: 34,
  STAB_MAX_TAP_DURATION_SEC: 0.280,
  STAB_DEFAULT_LIFETIME_SEC: 1.500,
  STAB_CHAIN_LIFETIME_SEC: 1.350,

  DODGE_SCALE_MIN: 0.75,
  DODGE_SCALE_MAX: 1.50,
  SWIPE_SENSITIVITY_MIN: 0.75,
  SWIPE_SENSITIVITY_MAX: 1.50,
  SWIPE_SENSITIVITY_DEFAULT: 1.00,
});

export function clampSwipeSensitivity(multiplier = 1.0) {
  const num = Number(multiplier);
  if (!Number.isFinite(num)) return GESTURE_CONSTANTS.SWIPE_SENSITIVITY_DEFAULT;
  return +Math.min(
    GESTURE_CONSTANTS.SWIPE_SENSITIVITY_MAX,
    Math.max(GESTURE_CONSTANTS.SWIPE_SENSITIVITY_MIN, num)
  ).toFixed(4);
}

export function oppositeDir(dir) {
  return (dir + 4) & 7;
}

export function angleSteps(dirA, dirB) {
  const diff = Math.abs((dirA & 7) - (dirB & 7));
  return diff > 4 ? 8 - diff : diff;
}

export function unitVectorForDir(dir) {
  return DIR_VECTORS[dir & 7];
}

export function normalize2D(dx, dy) {
  const len = Math.hypot(dx, dy);
  if (len < 1e-8) {
    return { x: 0, y: 0, length: 0 };
  }
  return { x: dx / len, y: dy / len, length: len };
}

export function dot2D(a, b) {
  return a.x * b.x + a.y * b.y;
}

/**
 * Quantize a vector (dx, dyUp) where +X = Right and +Y = Up into 8 45-degree sectors.
 */
export function quantizeAngleToDir8(dx, dyUp) {
  const thetaDeg = (Math.atan2(dyUp, dx) * 180) / Math.PI;
  if (thetaDeg >= -22.5 && thetaDeg < 22.5) return DIR.R;
  if (thetaDeg >= 22.5 && thetaDeg < 67.5) return DIR.UR;
  if (thetaDeg >= 67.5 && thetaDeg < 112.5) return DIR.U;
  if (thetaDeg >= 112.5 && thetaDeg < 157.5) return DIR.UL;
  if (thetaDeg >= 157.5 || thetaDeg < -157.5) return DIR.L;
  if (thetaDeg >= -157.5 && thetaDeg < -112.5) return DIR.DL;
  if (thetaDeg >= -112.5 && thetaDeg < -67.5) return DIR.D;
  return DIR.DR;
}

/**
 * Parse human-readable trajectory strings from `04_enemies_and_bosses.md`
 * (e.g. 'L -> R', 'UL -> DR', 'Up -> Down', 'Down -> Up', 'Center') into
 * travel Dir8 / normalized screen-space travel vector (+X Right, +Y Up).
 */
export function parseEnemyTrajectory(trajectory) {
  if (typeof trajectory === 'number') {
    const dir = trajectory & 7;
    return {
      travelDir: dir,
      originDir: oppositeDir(dir),
      vector: unitVectorForDir(dir),
      isCentered: false,
      isTrackingAllSides: false,
    };
  }
  const raw = String(trajectory || '').trim();
  const upper = raw.toUpperCase();

  if (upper.includes('TRACKING') || upper.includes('BOTH SIDES') || upper.includes('BOTH->CENTER')) {
    return {
      travelDir: null,
      originDir: null,
      vector: { x: 0, y: 0 },
      isCentered: true,
      isTrackingAllSides: true,
    };
  }
  if (upper.startsWith('L -> CENTER') || upper.startsWith('L->CENTER')) {
    return {
      travelDir: DIR.R,
      originDir: DIR.L,
      vector: unitVectorForDir(DIR.R),
      isCentered: false,
      isLowScoopOriginLeft: true,
      isTrackingAllSides: false,
    };
  }
  if (upper.startsWith('R -> CENTER') || upper.startsWith('R->CENTER')) {
    return {
      travelDir: DIR.L,
      originDir: DIR.R,
      vector: unitVectorForDir(DIR.L),
      isCentered: false,
      isLowScoopOriginRight: true,
      isTrackingAllSides: false,
    };
  }
  if (upper.startsWith('CENTER')) {
    return {
      travelDir: null,
      originDir: null,
      vector: { x: 0, y: -1 },
      isCentered: true,
      isCenterThrust: true, // Parryable ONLY if swing.parryable === true!
      isTrackingAllSides: false,
    };
  }

  const arrowParts = upper.split('->').map((s) => s.replace(/\(.*\)/g, '').trim());
  if (arrowParts.length === 2) {
    const [from, to] = arrowParts;
    const key = `${from}->${to}`;
    const table = {
      'L->R': DIR.R,
      'LEFT->RIGHT': DIR.R,
      'R->L': DIR.L,
      'RIGHT->LEFT': DIR.L,
      'UP->DOWN': DIR.D,
      'U->D': DIR.D,
      'DOWN->UP': DIR.U,
      'D->U': DIR.U,
      'UL->DR': DIR.DR,
      'UR->DL': DIR.DL,
      'DL->UR': DIR.UR,
      'DR->UL': DIR.UL,
    };
    if (key in table) {
      const travelDir = table[key];
      return {
        travelDir,
        originDir: oppositeDir(travelDir),
        vector: unitVectorForDir(travelDir),
        isCentered: travelDir === DIR.U || travelDir === DIR.D,
        isTrackingAllSides: false,
      };
    }
  }

  const singleTable = {
    R: DIR.R,
    RIGHT: DIR.R,
    UR: DIR.UR,
    'UP-RIGHT': DIR.UR,
    U: DIR.U,
    UP: DIR.U,
    UL: DIR.UL,
    'UP-LEFT': DIR.UL,
    L: DIR.L,
    LEFT: DIR.L,
    DL: DIR.DL,
    'DOWN-LEFT': DIR.DL,
    D: DIR.D,
    DOWN: DIR.D,
    DR: DIR.DR,
    'DOWN-RIGHT': DIR.DR,
  };
  if (upper in singleTable) {
    const travelDir = singleTable[upper];
    return {
      travelDir,
      originDir: oppositeDir(travelDir),
      vector: unitVectorForDir(travelDir),
      isCentered: travelDir === DIR.U || travelDir === DIR.D,
      isTrackingAllSides: false,
    };
  }

  return {
    travelDir: DIR.D,
    originDir: DIR.U,
    vector: unitVectorForDir(DIR.D),
    isCentered: true,
    isTrackingAllSides: false,
  };
}

/**
 * Compute responsive Ebbsworn HUD hitboxes in bottom-left logical coordinates (+Y Up).
 * Scales proportionally from 480x320 pt baseline and honors safe-area insets + v1.2 Dodge Size Slider.
 */
export function computeCombatHudRegions(
  viewportWidth = 480,
  viewportHeight = 320,
  dodgeSizeScale = 1.0,
  safeInsets = { top: 0, right: 0, bottom: 0, left: 0 }
) {
  const W = Math.max(240, viewportWidth);
  const H = Math.max(160, viewportHeight);
  const uiScale = Math.min(W / 480, H / 320);
  const S = Math.min(
    GESTURE_CONSTANTS.DODGE_SCALE_MAX,
    Math.max(GESTURE_CONSTANTS.DODGE_SCALE_MIN, dodgeSizeScale)
  );

  const dodgeSize = 72 * uiScale * S;
  const dodgeCenterOffset = 44 * uiScale * S;

  const blockW = 84 * uiScale;
  const blockH = 76 * uiScale;
  const blockPadW = 110 * uiScale;
  const blockPadH = 96 * uiScale;

  const circleR = 28 * uiScale;

  return {
    uiScale,
    viewportWidth: W,
    viewportHeight: H,
    leftDodge: {
      type: 'rect',
      cx: safeInsets.left + dodgeCenterOffset,
      cy: safeInsets.bottom + dodgeCenterOffset,
      w: dodgeSize,
      h: dodgeSize,
    },
    rightDodge: {
      type: 'rect',
      cx: W - safeInsets.right - dodgeCenterOffset,
      cy: safeInsets.bottom + dodgeCenterOffset,
      w: dodgeSize,
      h: dodgeSize,
    },
    centerBlock: {
      type: 'rect',
      cx: W * 0.5,
      cy: safeInsets.bottom + 42 * uiScale,
      w: blockW,
      h: blockH,
      holdW: blockPadW,
      holdH: blockPadH,
    },
    superButton: {
      type: 'circle',
      cx: safeInsets.left + 36 * uiScale,
      cy: H - safeInsets.top - 64 * uiScale,
      r: circleR,
    },
    magicButton: {
      type: 'circle',
      cx: W - safeInsets.right - 36 * uiScale,
      cy: H - safeInsets.top - 64 * uiScale,
      r: circleR,
    },
    pauseButton: {
      type: 'rect',
      cx: W * 0.5,
      cy: H - safeInsets.top - 22 * uiScale,
      w: 40 * uiScale,
      h: 32 * uiScale,
    },
  };
}

export function pointInRegion(x, yUp, region, useHoldPadding = false) {
  if (!region) return false;
  if (region.type === 'circle') {
    return Math.hypot(x - region.cx, yUp - region.cy) <= region.r;
  }
  const w = useHoldPadding && region.holdW ? region.holdW : region.w;
  const h = useHoldPadding && region.holdH ? region.holdH : region.h;
  return (
    Math.abs(x - region.cx) <= w * 0.5 &&
    Math.abs(yUp - region.cy) <= h * 0.5
  );
}

/**
 * 1-Slot Late-Cancel Input Buffer for Ebbsworn Knight Slashes (`0.38s` swing).
 * - Ignores spam swipes before `0.18s`.
 * - Buffers 1 next swipe in `[0.18s, 0.38s]` (latest wins) and dispatches at `0.24s`.
 * - Allows `Dodge` / `Block` defensive cancels 4 frames earlier at `0.20s`.
 */
export class SlashInputBuffer {
  constructor() {
    this.reset();
  }

  reset() {
    this.activeSlash = null;
    this.bufferedSwipe = null;
  }

  isSwinging() {
    return this.activeSlash !== null;
  }

  startSlash(swipePayload) {
    this.activeSlash = {
      ...swipePayload,
      elapsedSec: 0,
      impactDispatched: false,
    };
    this.bufferedSwipe = null;
  }

  canDefensiveCancel() {
    if (!this.activeSlash) return true;
    return this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.DEFENSIVE_CANCEL_TIME_SEC;
  }

  canOffensiveCancel() {
    if (!this.activeSlash) return true;
    return this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.OFFENSIVE_CANCEL_TIME_SEC;
  }

  cancelForDefense() {
    if (this.canDefensiveCancel()) {
      this.activeSlash = null;
      this.bufferedSwipe = null;
      return true;
    }
    return false;
  }

  /**
   * Queue or immediately accept a swipe.
   * @returns {'IMMEDIATE' | 'BUFFERED' | 'IGNORED_EARLY'}
   */
  offerSwipe(swipePayload) {
    if (!this.activeSlash) {
      return 'IMMEDIATE';
    }
    if (this.activeSlash.elapsedSec < GESTURE_CONSTANTS.BUFFER_OPEN_TIME_SEC) {
      return 'IGNORED_EARLY';
    }
    if (this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.OFFENSIVE_CANCEL_TIME_SEC) {
      return 'IMMEDIATE';
    }
    this.bufferedSwipe = swipePayload;
    return 'BUFFERED';
  }

  /**
   * Advance swing timer and report impact / buffered-cancel / completion events.
   */
  update(dt) {
    const events = {
      impactSlash: null,
      readyBufferedSwipe: null,
      slashCompleted: false,
    };
    if (!this.activeSlash) return events;

    this.activeSlash.elapsedSec += dt;

    if (
      !this.activeSlash.impactDispatched &&
      this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.SLASH_IMPACT_TIME_SEC
    ) {
      this.activeSlash.impactDispatched = true;
      events.impactSlash = this.activeSlash;
    }

    if (
      this.bufferedSwipe &&
      this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.OFFENSIVE_CANCEL_TIME_SEC
    ) {
      events.readyBufferedSwipe = this.bufferedSwipe;
      this.bufferedSwipe = null;
      this.activeSlash = null;
      return events;
    }

    if (this.activeSlash.elapsedSec >= GESTURE_CONSTANTS.SLASH_TOTAL_DURATION_SEC) {
      this.activeSlash = null;
      events.slashCompleted = true;
    }
    return events;
  }
}

/**
 * Manages 1-to-3 sequential or single pulsing Blue Weak-Point Stab Reticles.
 */
export class StabReticleManager {
  constructor() {
    this.reset();
  }

  reset() {
    this.activeReticle = null;
    this.queuedChain = [];
    this.stabsLandedInSequence = 0;
  }

  isActive() {
    return this.activeReticle !== null;
  }

  /**
   * Spawn 1 or up to 3 sequential blue Stab reticles anchored to 3D/screen sockets.
   * @param {Array<{socket: string, x: number, yUp: number, lifetimeSec?: number}>} specs
   */
  spawnSequence(specs, uiScale = 1.0) {
    if (!Array.isArray(specs) || specs.length === 0) return;
    const isChain = specs.length > 1;
    const normalized = specs.map((s, idx) => ({
      id: `stab_${idx}_${s.socket || 'chest'}`,
      socket: s.socket || 'chest',
      x: s.x ?? 240 * uiScale,
      yUp: s.yUp ?? 175 * uiScale,
      lifetimeSec:
        s.lifetimeSec ??
        (isChain
          ? GESTURE_CONSTANTS.STAB_CHAIN_LIFETIME_SEC
          : GESTURE_CONSTANTS.STAB_DEFAULT_LIFETIME_SEC),
      elapsedSec: 0,
      outerRadius: Math.max(38, GESTURE_CONSTANTS.STAB_OUTER_RADIUS_PT * uiScale),
      innerRadius: Math.max(16, GESTURE_CONSTANTS.STAB_INNER_RADIUS_PT * uiScale),
      hitboxRadius: Math.max(52, GESTURE_CONSTANTS.STAB_HITBOX_RADIUS_PT * uiScale),
      bullseyeRadius: Math.max(34, GESTURE_CONSTANTS.STAB_BULLSEYE_RADIUS_PT * uiScale),
    }));

    this.stabsLandedInSequence = 0;
    this.activeReticle = normalized[0];
    this.queuedChain = normalized.slice(1);
  }

  updateSocketPosition(x, yUp) {
    if (this.activeReticle) {
      this.activeReticle.x = x;
      this.activeReticle.yUp = yUp;
    }
  }

  getVisualState() {
    if (!this.activeReticle) return null;
    const r = this.activeReticle;
    const t = Math.min(1, r.elapsedSec / Math.max(0.001, r.lifetimeSec));
    const currentRingRadius = r.outerRadius + (r.innerRadius - r.outerRadius) * t;
    return {
      socket: r.socket,
      x: r.x,
      yUp: r.yUp,
      progress: t,
      currentRingRadius,
      innerRadius: r.innerRadius,
      hitboxRadius: r.hitboxRadius,
      remainingChainCount: this.queuedChain.length,
    };
  }

  hitTest(x, yUp, isBullseyeOnly = false) {
    if (!this.activeReticle) return false;
    const dist = Math.hypot(x - this.activeReticle.x, yUp - this.activeReticle.yUp);
    const limit = isBullseyeOnly
      ? this.activeReticle.bullseyeRadius
      : this.activeReticle.hitboxRadius;
    return dist <= limit;
  }

  consumeHit() {
    if (!this.activeReticle) return null;
    const hit = this.activeReticle;
    this.stabsLandedInSequence += 1;
    if (this.queuedChain.length > 0) {
      this.activeReticle = this.queuedChain.shift();
    } else {
      this.activeReticle = null;
    }
    return {
      socket: hit.socket,
      stabsLandedInSequence: this.stabsLandedInSequence,
      sequenceComplete: this.activeReticle === null,
    };
  }

  update(dt) {
    if (!this.activeReticle) return { expired: false };
    this.activeReticle.elapsedSec += dt;
    if (this.activeReticle.elapsedSec >= this.activeReticle.lifetimeSec) {
      const expiredSocket = this.activeReticle.socket;
      this.activeReticle = null;
      this.queuedChain = [];
      return { expired: true, socket: expiredSocket };
    }
    return { expired: false };
  }
}

/**
 * Unified Ebbsworn Touch / Pointer / Keyboard Input Recognizer.
 * Emits deterministic combat intents consumed by `CombatFSM` or `ArenaTitanController`:
 *   - { type: 'DODGE_START', side: 'LEFT' | 'RIGHT' }
 *   - { type: 'DODGE_END', side: 'LEFT' | 'RIGHT' }
 *   - { type: 'BLOCK_START' }
 *   - { type: 'BLOCK_END' }
 *   - { type: 'SUPER_TAP' }
 *   - { type: 'MAGIC_TAP' }
 *   - { type: 'PAUSE_TAP' }
 *   - { type: 'STAB_TAP', x, yUp }
 *   - { type: 'CLASH_TAP', pointerId, x, yUp }
 *   - { type: 'SLASH_SWIPE', dir, dirName, vector, velocity, distance, earlyFired }
 *   - { type: 'RUNE_POINTER_DOWN' | 'RUNE_POINTER_MOVE' | 'RUNE_POINTER_UP', pointerId, x, yUp }
 */
export class CombatInputController {
  constructor(options = {}) {
    this.viewportWidth = options.viewportWidth ?? 480;
    this.viewportHeight = options.viewportHeight ?? 320;
    this.dodgeSizeScale = options.dodgeSizeScale ?? 1.0;
    this.swipeSensitivity = clampSwipeSensitivity(options.swipeSensitivity ?? 1.0);
    this.safeInsets = options.safeInsets ?? { top: 0, right: 0, bottom: 0, left: 0 };
    this.magicEquipped = options.magicEquipped ?? true;
    this.superReady = Boolean(options.superReady);
    this.stabActive = Boolean(options.stabActive);
    this.mode = options.mode ?? 'COMBAT'; // 'COMBAT' | 'CLASH_QTE' | 'MAGIC_RUNE'

    this.onIntent = options.onIntent ?? null;
    this.stabTestCallback = options.stabTestCallback ?? null;

    this.pointers = new Map();
    this.heldKeys = new Set();
    this._rightMouseBlockPid = null;
    this.queuedIntents = [];
    this._recomputeHud();
  }

  _recomputeHud() {
    this.hud = computeCombatHudRegions(
      this.viewportWidth,
      this.viewportHeight,
      this.dodgeSizeScale,
      this.safeInsets
    );
  }

  setViewport(width, height, safeInsets = this.safeInsets) {
    this.viewportWidth = width;
    this.viewportHeight = height;
    this.safeInsets = safeInsets;
    this._recomputeHud();
  }

  setDodgeSizeScale(scale) {
    this.dodgeSizeScale = Math.min(
      GESTURE_CONSTANTS.DODGE_SCALE_MAX,
      Math.max(GESTURE_CONSTANTS.DODGE_SCALE_MIN, scale)
    );
    this._recomputeHud();
  }

  /**
   * Cycle 23: Sets runtime touch/mouse swipe sensitivity multiplier (`0.75x .. 1.50x`).
   * Higher sensitivity (`1.50x`) lowers minimum swipe pixel/velocity thresholds so shorter
   * flicks register cleanly; lower sensitivity (`0.75x`) raises thresholds against palm twitches.
   */
  setSwipeSensitivity(multiplier = 1.0) {
    this.swipeSensitivity = clampSwipeSensitivity(multiplier);
    return this.swipeSensitivity;
  }

  getSwipeSensitivity() {
    return this.swipeSensitivity;
  }

  getSwipeThresholds() {
    const scale = this.hud?.uiScale ?? 1.0;
    const sens = this.swipeSensitivity || 1.0;
    return {
      swipeSensitivity: sens,
      uiScale: scale,
      minSwipePx: +((GESTURE_CONSTANTS.D_MIN_PT * scale) / sens).toFixed(4),
      earlySwipePx: +((GESTURE_CONSTANTS.D_EARLY_PT * scale) / sens).toFixed(4),
      minVelocityPxPerSec: +((GESTURE_CONSTANTS.V_MIN_PT_PER_SEC * scale) / sens).toFixed(4),
    };
  }

  setMode(mode) {
    if (this.mode !== mode) {
      this.mode = mode;
      // Release any non-relevant slash pointers cleanly on mode switch
      for (const [pid, state] of this.pointers.entries()) {
        if (state.role === 'CANVAS') {
          this.pointers.delete(pid);
        }
      }
    }
  }

  _emit(intent) {
    this.queuedIntents.push(intent);
    if (typeof this.onIntent === 'function') {
      this.onIntent(intent);
    }
  }

  drainIntents() {
    const out = this.queuedIntents.slice();
    this.queuedIntents.length = 0;
    return out;
  }

  /**
   * Convert DOM top-left coordinates (clientX, clientYDown) to Ebbsworn bottom-left (x, yUp).
   */
  domToLogical(clientX, clientYDown, rect = { left: 0, top: 0, width: this.viewportWidth, height: this.viewportHeight }) {
    const x = clientX - rect.left;
    const yDown = clientYDown - rect.top;
    return {
      x,
      yUp: rect.height - yDown,
    };
  }

  /**
   * Feed a pointer/touch down event in Ebbsworn bottom-left coordinates (x, yUp) and timeSec.
   */
  pointerDown(pointerId, x, yUp, timeSec) {
    if (this.mode === 'MAGIC_RUNE') {
      if (pointInRegion(x, yUp, this.hud.pauseButton)) {
        this._emit({ type: 'PAUSE_TAP', timeSec });
        return;
      }
      this.pointers.set(pointerId, { role: 'RUNE', startX: x, startY: yUp, timeSec });
      this._emit({ type: 'RUNE_POINTER_DOWN', pointerId, x, yUp, timeSec });
      return;
    }

    if (this.mode === 'CLASH_QTE') {
      if (pointInRegion(x, yUp, this.hud.pauseButton)) {
        this._emit({ type: 'PAUSE_TAP', timeSec });
        return;
      }
      this._emit({ type: 'CLASH_TAP', pointerId, x, yUp, timeSec });
      return;
    }

    // Standard COMBAT mode: check HUD exclusion hitboxes first (instant TouchDown activation!)
    if (pointInRegion(x, yUp, this.hud.pauseButton)) {
      this.pointers.set(pointerId, { role: 'PAUSE' });
      this._emit({ type: 'PAUSE_TAP', timeSec });
      return;
    }
    if (pointInRegion(x, yUp, this.hud.superButton)) {
      this.pointers.set(pointerId, { role: 'SUPER' });
      this._emit({ type: 'SUPER_TAP', timeSec });
      return;
    }
    if (this.magicEquipped && pointInRegion(x, yUp, this.hud.magicButton)) {
      this.pointers.set(pointerId, { role: 'MAGIC' });
      this._emit({ type: 'MAGIC_TAP', timeSec });
      return;
    }
    if (pointInRegion(x, yUp, this.hud.leftDodge)) {
      this.pointers.set(pointerId, { role: 'DODGE_LEFT' });
      this._emit({ type: 'DODGE_START', side: 'LEFT', timeSec });
      return;
    }
    if (pointInRegion(x, yUp, this.hud.rightDodge)) {
      this.pointers.set(pointerId, { role: 'DODGE_RIGHT' });
      this._emit({ type: 'DODGE_START', side: 'RIGHT', timeSec });
      return;
    }
    if (pointInRegion(x, yUp, this.hud.centerBlock)) {
      this.pointers.set(pointerId, { role: 'BLOCK' });
      this._emit({ type: 'BLOCK_START', timeSec });
      return;
    }

    // Check instant bullseye hit on an active Blue Stab Reticle
    if (typeof this.stabTestCallback === 'function' && this.stabTestCallback(x, yUp, true)) {
      this.pointers.set(pointerId, { role: 'STAB_CONSUMED' });
      this._emit({ type: 'STAB_TAP', x, yUp, timeSec });
      return;
    }

    // Center Combat Canvas: start tracking potential 8-way swipe slash or outer Stab tap
    this.pointers.set(pointerId, {
      role: 'CANVAS',
      originX: x,
      originY: yUp,
      originTimeSec: timeSec,
      downX: x,
      downY: yUp,
      downTimeSec: timeSec,
      lastX: x,
      lastY: yUp,
      lastTimeSec: timeSec,
      pathLength: 0,
      firedSlash: false,
    });
  }

  pointerMove(pointerId, x, yUp, timeSec) {
    const state = this.pointers.get(pointerId);
    if (!state) return;

    if (state.role === 'RUNE') {
      this._emit({ type: 'RUNE_POINTER_MOVE', pointerId, x, yUp, timeSec });
      return;
    }

    if (state.role === 'BLOCK') {
      if (!pointInRegion(x, yUp, this.hud.centerBlock, true)) {
        this.pointers.delete(pointerId);
        this._emit({ type: 'BLOCK_END', timeSec });
      }
      return;
    }

    if (state.role !== 'CANVAS' || state.firedSlash) {
      return;
    }

    const segLen = Math.hypot(x - state.lastX, yUp - state.lastY);
    state.pathLength += segLen;

    const scale = this.hud.uiScale;
    const sens = this.swipeSensitivity || 1.0;
    const dMin = (GESTURE_CONSTANTS.D_MIN_PT * scale) / sens;
    const dEarly = (GESTURE_CONSTANTS.D_EARLY_PT * scale) / sens;
    const vMin = (GESTURE_CONSTANTS.V_MIN_PT_PER_SEC * scale) / sens;

    let dx = x - state.originX;
    let dy = yUp - state.originY;
    let chordLen = Math.hypot(dx, dy);
    let dt = Math.max(0.001, timeSec - state.originTimeSec);

    // Resting-thumb reset: if finger rested > 280ms without crossing D_min, re-anchor origin to current point/time
    if (dt > GESTURE_CONSTANTS.T_MAX_ORIGIN_RESET_SEC && chordLen < dMin) {
      state.originX = x;
      state.originY = yUp;
      state.originTimeSec = timeSec;
      state.pathLength = 0;
      state.lastX = x;
      state.lastY = yUp;
      state.lastTimeSec = timeSec;
      return;
    }

    state.lastX = x;
    state.lastY = yUp;
    state.lastTimeSec = timeSec;

    const velocity = chordLen / dt;
    const straightness = state.pathLength > 1e-5 ? chordLen / state.pathLength : 1.0;

    if (
      chordLen >= dEarly &&
      velocity >= vMin &&
      straightness >= GESTURE_CONSTANTS.MIN_STRAIGHTNESS_RATIO
    ) {
      state.firedSlash = true;
      const dir = quantizeAngleToDir8(dx, dy);
      const norm = normalize2D(dx, dy);
      this._emit({
        type: 'SLASH_SWIPE',
        dir,
        dirName: DIR_NAMES[dir],
        vector: { x: norm.x, y: norm.y },
        snappedVector: unitVectorForDir(dir),
        velocity: velocity / scale,
        distance: chordLen / scale,
        earlyFired: true,
        timeSec,
      });
    }
  }

  pointerUp(pointerId, x, yUp, timeSec) {
    const state = this.pointers.get(pointerId);
    if (!state) return;
    this.pointers.delete(pointerId);

    if (state.role === 'RUNE') {
      this._emit({ type: 'RUNE_POINTER_UP', pointerId, x, yUp, timeSec });
      return;
    }
    if (state.role === 'DODGE_LEFT') {
      this._emit({ type: 'DODGE_END', side: 'LEFT', timeSec });
      return;
    }
    if (state.role === 'DODGE_RIGHT') {
      this._emit({ type: 'DODGE_END', side: 'RIGHT', timeSec });
      return;
    }
    if (state.role === 'BLOCK') {
      this._emit({ type: 'BLOCK_END', timeSec });
      return;
    }
    if (state.role !== 'CANVAS' || state.firedSlash) {
      return;
    }

    const scale = this.hud.uiScale;
    const sens = this.swipeSensitivity || 1.0;
    const dMin = (GESTURE_CONSTANTS.D_MIN_PT * scale) / sens;
    const vMin = (GESTURE_CONSTANTS.V_MIN_PT_PER_SEC * scale) / sens;

    const totalDisp = Math.hypot(x - state.downX, yUp - state.downY);
    const totalDur = Math.max(0.001, timeSec - state.downTimeSec);

    // Outer hitbox tap on Blue Stab Reticle (lift within 200ms and < 42pt movement)
    if (
      totalDisp < dMin &&
      totalDur <= GESTURE_CONSTANTS.STAB_MAX_TAP_DURATION_SEC &&
      typeof this.stabTestCallback === 'function' &&
      this.stabTestCallback(x, yUp, false)
    ) {
      this._emit({ type: 'STAB_TAP', x, yUp, timeSec });
      return;
    }

    // Short flick that lifted between D_min (42pt) and D_early (64pt)
    const dx = x - state.originX;
    const dy = yUp - state.originY;
    const chordLen = Math.hypot(dx, dy);
    const dt = Math.max(0.001, timeSec - state.originTimeSec);
    const velocity = chordLen / dt;
    const pathLen = state.pathLength + Math.hypot(x - state.lastX, yUp - state.lastY);
    const straightness = pathLen > 1e-5 ? chordLen / pathLen : 1.0;

    if (
      chordLen >= dMin &&
      velocity >= vMin &&
      straightness >= GESTURE_CONSTANTS.MIN_STRAIGHTNESS_RATIO
    ) {
      const dir = quantizeAngleToDir8(dx, dy);
      const norm = normalize2D(dx, dy);
      this._emit({
        type: 'SLASH_SWIPE',
        dir,
        dirName: DIR_NAMES[dir],
        vector: { x: norm.x, y: norm.y },
        snappedVector: unitVectorForDir(dir),
        velocity: velocity / scale,
        distance: chordLen / scale,
        earlyFired: false,
        timeSec,
      });
    }
  }

  /**
   * First-Class Mac Keyboard + Mouse/Trackpad Controls alongside iPhone Touch:
   * - A / ArrowLeft: Hold Left Dodge
   * - D / ArrowRight: Hold Right Dodge
   * - S / ArrowDown / Shift (Left or Right): Hold Shield Block
   * - Space: Sword Clash Tap (`CLASH_QTE`) | Stab Tap (`stabActive`) | Super Move (`superReady`) | Hold Block
   * - Q / E / M: Magic Rune Canvas (`Q` triggers Super when `superReady`, or Magic Rune Canvas via `fallbackMagicTap`)
   * - Escape / P: Toggle Pause / Resume (or cancel Magic Rune Canvas)
   * - I/J/K/L + U/O/N/. (or Numpad 8/4/2/6/7/9/1/3, W/ArrowUp): Instant 8-directional slashes!
   * - Keys 1..8 inside `MAGIC_RUNE` mode quick-cast equipped Ring Spell slot.
   */
  keyDown(code, timeSec = 0, shiftKey = false) {
    if (code === 'Escape' || code === 'KeyP') {
      this._emit({ type: 'PAUSE_TAP', timeSec });
      return;
    }

    if (this.mode === 'CLASH_QTE' && (code === 'Space' || code === 'KeyF' || code === 'Enter')) {
      this._emit({
        type: 'CLASH_TAP',
        pointerId: `key_${code}`,
        x: this.viewportWidth * 0.5,
        yUp: this.viewportHeight * 0.5,
        timeSec,
      });
      return;
    }

    if (this.mode === 'MAGIC_RUNE') {
      const digitMatch = /^Digit([1-8])$/.exec(code);
      if (digitMatch) {
        this._emit({ type: 'RUNE_QUICK_KEY', slotIndex: Number(digitMatch[1]) - 1, timeSec });
      }
      return;
    }

    // Spacebar smart contextual trigger on Mac: Stab Reticle -> Super Move (`superReady`) -> Hold Block!
    if (code === 'Space') {
      if (this.stabActive) {
        this._emit({ type: 'STAB_KEY_TAP', timeSec });
        return;
      }
      if (this.superReady) {
        this._emit({ type: 'SUPER_TAP', fromKey: 'Space', timeSec });
        return;
      }
    }

    const isShiftCode = code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Shift';
    const isHoldKey =
      code === 'KeyA' ||
      code === 'KeyD' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space' ||
      code === 'KeyS' ||
      code === 'ArrowDown' ||
      isShiftCode;

    if (isHoldKey) {
      if (this.heldKeys.has(code)) return;
      this.heldKeys.add(code);
    }

    const emitKeySlash = (dir) => {
      const vec = unitVectorForDir(dir);
      this._emit({
        type: 'SLASH_SWIPE',
        dir,
        dirName: DIR_NAMES[dir],
        vector: vec,
        snappedVector: vec,
        velocity: 600,
        distance: 80,
        earlyFired: true,
        fromKeyboard: true,
        timeSec,
      });
    };

    // Dedicated 8-way keyboard slash cluster (IJKL + UON. and Numpad)
    const slashKeyMap = {
      KeyL: DIR.R,
      Numpad6: DIR.R,
      KeyO: DIR.UR,
      Numpad9: DIR.UR,
      KeyI: DIR.U,
      Numpad8: DIR.U,
      KeyU: DIR.UL,
      Numpad7: DIR.UL,
      KeyJ: DIR.L,
      Numpad4: DIR.L,
      KeyN: DIR.DL,
      Numpad1: DIR.DL,
      KeyK: DIR.D,
      Numpad2: DIR.D,
      Period: DIR.DR,
      Numpad3: DIR.DR,
    };
    if (code in slashKeyMap) {
      emitKeySlash(slashKeyMap[code]);
      return;
    }

    // Note: Do NOT hijack `A`/`D`/`ArrowLeft`/`ArrowRight` when `Shift` is held so players holding
    // `Shift` (Shield Block) can seamlessly transition directly into Left/Right Dodge!
    if (code === 'KeyA' || code === 'ArrowLeft') {
      this._emit({ type: 'DODGE_START', side: 'LEFT', timeSec });
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      this._emit({ type: 'DODGE_START', side: 'RIGHT', timeSec });
    } else if (code === 'Space' || code === 'KeyS' || code === 'ArrowDown' || isShiftCode) {
      this._emit({ type: 'BLOCK_START', timeSec });
    } else if (code === 'KeyW' || code === 'ArrowUp') {
      emitKeySlash(DIR.U);
    } else if (code === 'KeyQ') {
      this._emit({ type: 'SUPER_TAP', fromKey: 'KeyQ', fallbackMagicTap: true, timeSec });
    } else if (code === 'KeyE' || code === 'KeyM') {
      if (this.magicEquipped) {
        this._emit({ type: 'MAGIC_TAP', fromKey: code, timeSec });
      }
    } else if (code === 'KeyF' || code === 'Enter') {
      this._emit({
        type: 'STAB_KEY_TAP',
        timeSec,
      });
    }
  }

  keyUp(code, timeSec = 0) {
    if (!this.heldKeys.has(code)) return;
    this.heldKeys.delete(code);

    const isShiftCode = code === 'ShiftLeft' || code === 'ShiftRight' || code === 'Shift';
    if (code === 'KeyA' || code === 'ArrowLeft') {
      this._emit({ type: 'DODGE_END', side: 'LEFT', timeSec });
    } else if (code === 'KeyD' || code === 'ArrowRight') {
      this._emit({ type: 'DODGE_END', side: 'RIGHT', timeSec });
    } else if (code === 'Space' || code === 'KeyS' || code === 'ArrowDown' || isShiftCode) {
      this._emit({ type: 'BLOCK_END', timeSec });
    }
  }

  /**
   * Bind DOM PointerEvents + KeyboardEvents to an interactive element / window.
   * Returns an `unbind()` cleanup function. Safe no-op if `element` is null.
   */
  attachDOMListeners(element, win = globalThis.window) {
    if (!element || typeof element.addEventListener !== 'function') {
      return () => {};
    }

    const nowSec = () =>
      typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;
    const eventTimeSec = (e) =>
      typeof e?.timeStamp === 'number' && e.timeStamp > 0 ? e.timeStamp * 0.001 : nowSec();

    const onContextMenu = (e) => {
      if (e.cancelable) e.preventDefault();
    };

    const onPointerDown = (e) => {
      if (e.cancelable) e.preventDefault();
      // Mac Mouse / Trackpad Secondary Click (`button === 2`) holds Shield Block!
      if (e.button === 2) {
        this._rightMouseBlockPid = e.pointerId ?? 'rmb';
        this._emit({ type: 'BLOCK_START', timeSec: eventTimeSec(e), fromRightMouse: true });
        return;
      }
      const rect = element.getBoundingClientRect();
      this.setViewport(rect.width, rect.height, this.safeInsets);
      const { x, yUp } = this.domToLogical(e.clientX, e.clientY, rect);
      if (typeof element.setPointerCapture === 'function') {
        try {
          element.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events may not support pointer capture
        }
      }
      this.pointerDown(e.pointerId, x, yUp, eventTimeSec(e));
    };

    const onPointerMove = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      if (e.cancelable) e.preventDefault();
      const rect = element.getBoundingClientRect();
      const { x, yUp } = this.domToLogical(e.clientX, e.clientY, rect);
      this.pointerMove(e.pointerId, x, yUp, eventTimeSec(e));
    };

    const onPointerUp = (e) => {
      if (
        this._rightMouseBlockPid !== null &&
        (e.button === 2 || (e.pointerId ?? 'rmb') === this._rightMouseBlockPid)
      ) {
        this._rightMouseBlockPid = null;
        if (e.cancelable) e.preventDefault();
        this._emit({ type: 'BLOCK_END', timeSec: eventTimeSec(e), fromRightMouse: true });
        return;
      }
      if (!this.pointers.has(e.pointerId)) return;
      if (e.cancelable) e.preventDefault();
      const rect = element.getBoundingClientRect();
      const { x, yUp } = this.domToLogical(e.clientX, e.clientY, rect);
      this.pointerUp(e.pointerId, x, yUp, eventTimeSec(e));
    };

    const resolveEventCode = (e) => {
      if (e.code) return e.code;
      const k = String(e.key || '');
      if (k === 'Shift') return 'ShiftLeft';
      if (k.length === 1 && /[a-z]/i.test(k)) return `Key${k.toUpperCase()}`;
      if (k.length === 1 && /[0-9]/.test(k)) return `Digit${k}`;
      if (k === ' ') return 'Space';
      if (k === '.') return 'Period';
      return k;
    };

    const onKeyDown = (e) => {
      if (e.repeat) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
        return;
      }
      const code = resolveEventCode(e);
      if (code) this.keyDown(code, nowSec(), Boolean(e.shiftKey));
    };

    const onKeyUp = (e) => {
      const code = resolveEventCode(e);
      if (code) this.keyUp(code, nowSec());
    };

    element.addEventListener('contextmenu', onContextMenu);
    element.addEventListener('pointerdown', onPointerDown, { passive: false });
    element.addEventListener('pointermove', onPointerMove, { passive: false });
    element.addEventListener('pointerup', onPointerUp, { passive: false });
    element.addEventListener('pointercancel', onPointerUp, { passive: false });

    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('keydown', onKeyDown);
      win.addEventListener('keyup', onKeyUp);
    }

    return () => {
      element.removeEventListener('contextmenu', onContextMenu);
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerUp);
      element.removeEventListener('pointercancel', onPointerUp);
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('keydown', onKeyDown);
        win.removeEventListener('keyup', onKeyUp);
      }
    };
  }
}
