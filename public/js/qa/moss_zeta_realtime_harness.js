/**
 * Infinity Blade (2010, v1.0–v1.4) — Native Zero-Cost MOSS-Zeta Style Real-Time `1.0x`
 * Dual-Loop Game-Testing Harness (`public/js/qa/moss_zeta_realtime_harness.js`)
 *
 * Implements OpenMOSS MOSS-Zeta's asynchronous real-time game-agent architecture in
 * zero-dependency ES2024 JavaScript (`$0.00` cost, `0 GB` VRAM):
 *   1. Shared `200ms` Absolute Control-Window Scheduler (`ACTION_WINDOW_MS = 200`):
 *      - Driven strictly by real `1.0x` wall-clock `performance.now()` / `requestAnimationFrame`
 *        (never fast-forwarding synthetic `dt`).
 *      - Early actions (`nowMs < tStartMs`) wait until their allocated `[tStartMs, tEndMs]` begins.
 *      - Late actions (`tStartMs < nowMs < tEndMs`) keep their original `tEndMs` so lag never compounds.
 *      - Expired actions (`nowMs >= tEndMs`) are discarded immediately on frame jitter.
 *   2. Causal `50 Hz` (`20ms`) System-1 Visual/Scene Policy Loop (`250ms` Perceptual Delay Ring-Buffer):
 *      - Captures visual luminance/flash + visible DOM/actor silhouette observations every `20ms`.
 *      - Reads strictly delayed observations (`t - 250ms`) with zero future oracle peeking, plus a
 *        `16`-round sliding interaction context window (retaining `8` rounds) with repeated-action decay.
 *   3. Asynchronous `1 Hz` (`1000ms`) System-2 Long-Horizon Strategic Brain:
 *      - Runs asynchronously off the micro-action loop to plan castle routing, store purchases,
 *        skill allocation, potion recovery, and boss phases.
 */

import { DIR, DIR_VECTORS, oppositeDir } from '../combat/gestures.js';
import { DUEL_STATES } from '../combat/combat_fsm.js';
import { UI_SCREENS } from '../ui/ui_manager.js';

export const ZETA_CONSTANTS = Object.freeze({
  ACTION_WINDOW_MS: 200,
  POLICY_INTERVAL_MS: 20,
  PERCEPTUAL_DELAY_MS: 250,
  BRAIN_INTERVAL_MS: 1000,
  MAX_HISTORY_ROUNDS: 16,
  RETAIN_HISTORY_ROUNDS: 8,
  OBSERVATION_RING_CAPACITY: 128,
  SWIPE_STROKE_DURATION_MS: 56,
  RUNE_STROKE_DURATION_MS: 132,
});

const DIR_LABELS = Object.freeze(['R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR']);
const COMBO_PATTERNS = Object.freeze([
  Object.freeze([DIR.L, DIR.R, DIR.L]),
  Object.freeze([DIR.U, DIR.D, DIR.L, DIR.R]),
  Object.freeze([DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]),
]);

function clamp01(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Timestamped ring buffer enforcing strict `>= perceptualDelayMs` causal lag (`0` future peeking).
 */
export class ZetaObservationRingBuffer {
  constructor(capacity = ZETA_CONSTANTS.OBSERVATION_RING_CAPACITY) {
    this.capacity = Math.max(16, Number(capacity) || ZETA_CONSTANTS.OBSERVATION_RING_CAPACITY);
    this.entries = [];
  }

  get size() {
    return this.entries.length;
  }

  clear() {
    this.entries.length = 0;
  }

  push(observation, capturedAtMs) {
    const rec = {
      capturedAtMs: Number(capturedAtMs) || 0,
      observation,
    };
    this.entries.push(rec);
    if (this.entries.length > this.capacity) {
      this.entries.shift();
    }
    return rec;
  }

  /**
   * Returns the newest observation captured at or before `nowMs - perceptualDelayMs`.
   * Returns `null` while warming up (`< perceptualDelayMs` since start).
   */
  readLatestCausal(nowMs, perceptualDelayMs = ZETA_CONSTANTS.PERCEPTUAL_DELAY_MS) {
    const cutoffMs = nowMs - Math.max(0, Number(perceptualDelayMs) || 0);
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const item = this.entries[i];
      if (item.capturedAtMs <= cutoffMs + 1e-6) {
        return {
          observation: item.observation,
          capturedAtMs: item.capturedAtMs,
          causalLagMs: Math.max(0, nowMs - item.capturedAtMs),
        };
      }
    }
    return null;
  }
}

/**
 * Shared `200ms` Absolute Control-Window Scheduler (`MOSS-Zeta` Section 1).
 */
export class ZetaSharedActionWindowScheduler {
  constructor({ actionWindowMs = ZETA_CONSTANTS.ACTION_WINDOW_MS } = {}) {
    this.actionWindowMs = Math.max(50, Number(actionWindowMs) || ZETA_CONSTANTS.ACTION_WINDOW_MS);
    this.pendingWindows = [];
    this.activeWindow = null;
    this.nextWindowId = 1;

    this.scheduledWindows = 0;
    this.executedWindows = 0;
    this.completedWindows = 0;
    this.expiredWindowsDropped = 0;
    this.earlyWindowsHeld = 0;
    this.lateWindowsTrimmed = 0;
    this.droppedWindows = [];
  }

  reset() {
    this.pendingWindows.length = 0;
    this.activeWindow = null;
  }

  hasUpcomingCoverage(nowMs) {
    if (this.pendingWindows.length > 0) return true;
    if (this.activeWindow && this.activeWindow.tEndMs - nowMs > 24) return true;
    return false;
  }

  nextAlignedStartMs(nowMs) {
    if (this.pendingWindows.length > 0) {
      return this.pendingWindows[this.pendingWindows.length - 1].tEndMs;
    }
    if (this.activeWindow && this.activeWindow.tEndMs > nowMs) {
      return this.activeWindow.tEndMs;
    }
    return nowMs;
  }

  scheduleWindow(sliceSpec = {}) {
    const tStartMs = Number(sliceSpec.tStartMs ?? 0);
    const tEndMs =
      sliceSpec.tEndMs !== undefined
        ? Number(sliceSpec.tEndMs)
        : tStartMs + this.actionWindowMs;
    const win = {
      windowId: this.nextWindowId++,
      tStartMs,
      tEndMs: Math.max(tStartMs + 1, tEndMs),
      kind: String(sliceSpec.kind || 'WAIT'),
      label: String(sliceSpec.label || sliceSpec.kind || 'WAIT'),
      category: String(sliceSpec.category || 'IDLE'),
      payload: sliceSpec.payload || {},
      _heldEarlyRecorded: false,
      _startedAtMs: null,
      _state: {},
    };
    this.pendingWindows.push(win);
    this.pendingWindows.sort((a, b) => a.tStartMs - b.tStartMs);
    this.scheduledWindows += 1;
    return win;
  }

  step(nowMs, callbacks = {}) {
    // 1) Complete active window once wall-clock reaches `tEndMs`
    if (this.activeWindow && nowMs >= this.activeWindow.tEndMs) {
      const finished = this.activeWindow;
      this.activeWindow = null;
      this.completedWindows += 1;
      callbacks.onWindowFinish?.(finished, nowMs);
    }

    // 2) Sweep pending queue: discard expired slices (`nowMs >= tEndMs`), hold early slices (`nowMs < tStartMs`)
    while (this.pendingWindows.length > 0) {
      const candidate = this.pendingWindows[0];
      if (nowMs >= candidate.tEndMs) {
        this.pendingWindows.shift();
        this.expiredWindowsDropped += 1;
        this.droppedWindows.push({
          windowId: candidate.windowId,
          kind: candidate.kind,
          label: candidate.label,
          tStartMs: candidate.tStartMs,
          tEndMs: candidate.tEndMs,
          droppedAtMs: nowMs,
        });
        if (this.droppedWindows.length > 64) {
          this.droppedWindows.shift();
        }
        callbacks.onWindowExpired?.(candidate, nowMs);
        continue;
      }

      if (this.activeWindow) {
        break;
      }

      if (nowMs < candidate.tStartMs) {
        if (!candidate._heldEarlyRecorded) {
          candidate._heldEarlyRecorded = true;
          this.earlyWindowsHeld += 1;
        }
        break;
      }

      // `tStartMs <= nowMs < tEndMs`: activate while strictly keeping original `tEndMs`!
      this.pendingWindows.shift();
      candidate._startedAtMs = nowMs;
      if (nowMs > candidate.tStartMs + 4) {
        this.lateWindowsTrimmed += 1;
      }
      this.activeWindow = candidate;
      this.executedWindows += 1;
      callbacks.onWindowStart?.(candidate, nowMs);
      break;
    }

    // 3) Stream continuous intra-window progress (`0..1`) at real `1.0x` wall-clock cadence
    if (this.activeWindow && nowMs < this.activeWindow.tEndMs) {
      callbacks.onWindowTick?.(this.activeWindow, nowMs);
    }

    return this.activeWindow;
  }
}

/**
 * Full `$0.00` MOSS-Zeta Real-Time `1.0x` Asynchronous Game-Testing Harness (`?bot=zeta`).
 */
export class MossZetaRealtimeHarness {
  constructor(
    game,
    {
      actionWindowMs = ZETA_CONSTANTS.ACTION_WINDOW_MS,
      policyIntervalMs = ZETA_CONSTANTS.POLICY_INTERVAL_MS,
      perceptualDelayMs = ZETA_CONSTANTS.PERCEPTUAL_DELAY_MS,
      brainIntervalMs = ZETA_CONSTANTS.BRAIN_INTERVAL_MS,
      nowMs = null,
    } = {}
  ) {
    this.game = game;
    this.actionWindowMs = Math.max(50, Number(actionWindowMs) || ZETA_CONSTANTS.ACTION_WINDOW_MS);
    this.policyIntervalMs = Math.max(10, Number(policyIntervalMs) || ZETA_CONSTANTS.POLICY_INTERVAL_MS);
    this.perceptualDelayMs = Math.max(
      ZETA_CONSTANTS.PERCEPTUAL_DELAY_MS,
      Number(perceptualDelayMs) || ZETA_CONSTANTS.PERCEPTUAL_DELAY_MS
    );
    this.brainIntervalMs = Math.max(100, Number(brainIntervalMs) || ZETA_CONSTANTS.BRAIN_INTERVAL_MS);
    this._nowFn =
      typeof nowMs === 'function'
        ? nowMs
        : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    this.ringBuffer = new ZetaObservationRingBuffer(ZETA_CONSTANTS.OBSERVATION_RING_CAPACITY);
    this.scheduler = new ZetaSharedActionWindowScheduler({ actionWindowMs: this.actionWindowMs });

    this.running = false;
    this.startedAtWallMs = 0;
    this.lastFrameWallMs = 0;
    this.realtimeFramesObserved = 0;
    this._lastPolicyTickMs = -Infinity;
    this._brainTimerId = null;

    // Causal & strategic telemetry
    this.causalObservationsRead = 0;
    this.lastCausalLagMs = 0;
    this.minObservedCausalLagMs = Infinity;
    this.maxObservedCausalLagMs = 0;
    this.lastVisualLuminance = 0.42;
    this.lastFlashIntensity = 0;

    this.brainTicks = 0;
    this.strategicPlan = {
      goal: 'WARMUP_CAUSAL_BUFFER',
      instruction: 'Buffering 250ms visual stream before first 200ms control window',
      preferStoreVisit: false,
      routePriority: 'UPPER_BOSS_CLIMB',
      updatedAtMs: 0,
    };

    // 16-round sliding interaction history (retaining 8 rounds) + repeated-action decay
    this.interactionHistory = [];
    this._repeatStreakKey = null;
    this._repeatStreakCount = 0;
    this.repeatedActionDecays = 0;

    // Domain execution counters
    this.currentActionLabel = 'WARMUP';
    this.executedCombatWindows = 0;
    this.executedExploreWindows = 0;
    this.executedUiWindows = 0;
    this.visitedNodes = new Set();
    this._comboPatternCursor = 0;
    this._comboStepQueue = [];
    this._slashCursor = 0;
    this._prevBreakWindowFlag = false;
    this._cutsceneEnteredWallMs = null;
    this._storeVisitedAtNode = new Set();
    this._panDoneAtNode = new Set();
    this.lastOverlayTelemetry = null;
  }

  _doc() {
    return (
      this.game?.uiRoot?.ownerDocument ||
      this.game?.canvas?.ownerDocument ||
      globalThis.document ||
      null
    );
  }

  _win() {
    const doc = this._doc();
    return doc?.defaultView || globalThis.window || null;
  }

  _nowMs() {
    return Number(this._nowFn()) || 0;
  }

  start() {
    if (this.running) return this;
    this.running = true;
    const now = this._nowMs();
    this.startedAtWallMs = now;
    this.lastFrameWallMs = now;
    this._lastPolicyTickMs = now - this.policyIntervalMs;

    // Seed initial visual snapshot at `t = startedAtWallMs` (cannot be read until `t + 250ms`!)
    this.ringBuffer.push(this._captureVisualObservation(now), now);

    // Kick off System-2 Asynchronous Strategic Brain (`1 Hz`, with initial planning wakeup right after `250ms` warmup)
    this._scheduleBrainTimer(this.perceptualDelayMs + 15);
    this._syncOverlay(now);
    this._publishGlobalReport(now);
    return this;
  }

  stop() {
    if (this._brainTimerId !== null) {
      clearTimeout(this._brainTimerId);
      this._brainTimerId = null;
    }
    if (this.scheduler.activeWindow) {
      this._finishWindowExecution(this.scheduler.activeWindow, this._nowMs());
      this.scheduler.activeWindow = null;
    }
    this.scheduler.reset();
    this.running = false;
    this._clearOverlay();
    this._publishGlobalReport(this._nowMs());
  }

  destroy() {
    this.stop();
    this.ringBuffer.clear();
  }

  /* ------------------------------------------------------------------------ */
  /* System 2: Asynchronous `1 Hz` Long-Horizon Strategic Brain               */
  /* ------------------------------------------------------------------------ */

  _scheduleBrainTimer(delayMs) {
    if (!this.running) return;
    if (this._brainTimerId !== null) {
      clearTimeout(this._brainTimerId);
    }
    this._brainTimerId = setTimeout(() => {
      this._brainTimerId = null;
      if (!this.running) return;
      this.runAsyncBrainTick();
      this._scheduleBrainTimer(this.brainIntervalMs);
    }, Math.max(15, delayMs));
  }

  runAsyncBrainTick(nowOverrideMs = null) {
    if (!this.running) return null;
    const now = nowOverrideMs !== null ? Number(nowOverrideMs) : this._nowMs();
    const causal = this.ringBuffer.readLatestCausal(now, this.perceptualDelayMs);
    if (!causal) {
      return this.strategicPlan;
    }

    const obs = causal.observation;
    this.brainTicks += 1;
    if (obs.nodeId) {
      this.visitedNodes.add(obs.nodeId);
    }

    let goal = 'EXPLORE_AND_ENGAGE';
    let instruction = 'Scan room props, collect loot, and engage chamber Titan';
    let preferStoreVisit = false;

    if (obs.activeScreen === UI_SCREENS.TITLE || obs.phase === 'TITLE') {
      goal = 'TITLE_LAUNCH_CAMPAIGN';
      instruction = 'Dismiss splash and enter Solo Campaign';
    } else if (obs.activeScreen === UI_SCREENS.CUTSCENE || obs.phase === 'CUTSCENE') {
      goal = 'CUTSCENE_OBSERVE_THEN_ADVANCE';
      instruction = 'Watch real-time Pangean cutscene beat then advance';
    } else if (obs.activeScreen === UI_SCREENS.THRONE_CHOICE) {
      goal = 'THRONE_RECLAIM_BLADE';
      instruction = 'Reject Raidriar offer and reclaim sword to fight';
    } else if (
      obs.activeScreen === UI_SCREENS.VICTORY ||
      obs.activeScreen === UI_SCREENS.DEFEAT ||
      obs.activeScreen === UI_SCREENS.BLOODLINE_CARD ||
      obs.activeScreen === UI_SCREENS.CREDITS ||
      obs.activeScreen === UI_SCREENS.HOLOGRAM_CONSOLE
    ) {
      goal = 'MODAL_ADVANCE_BLOODLINE';
      instruction = 'Confirm post-duel modal transition';
    } else if (obs.phase === 'STORE' || obs.activeScreen === UI_SCREENS.CHARACTER_STORE) {
      goal = 'STORE_EQUIP_ALLOCATE_AND_RETURN';
      instruction = 'Drink potion if hurt, allocate stats, acquire ring, and return to castle';
    } else if (obs.phase === 'EXPLORATION') {
      const needsHealOrPoints =
        (obs.hpRatio < 0.72 && obs.potions > 0) ||
        obs.unspentPoints > 0 ||
        (!obs.hasRingEquipped && obs.gold >= 490);
      if (needsHealOrPoints && !this._storeVisitedAtNode.has(obs.nodeId)) {
        goal = 'EXPLORE_OPEN_CHARACTER_STORE';
        instruction = 'Open Store notch to spend skill points, heal, or equip Magic Ring';
        preferStoreVisit = true;
      } else if (obs.hasLootBadge || obs.worldPropsCount > 0) {
        goal = 'EXPLORE_SWEEP_ROOM_LOOT';
        instruction = 'Collect visible 3D gold bags, potions, and unlocked chests';
      } else if (obs.hasEngageOrb) {
        goal = obs.nodeId === 'NODE_11' ? 'BOSS_ENGAGE_GOD_KING' : 'EXPLORE_ENGAGE_TITAN';
        instruction = 'Tap Engage reticle to draw blade at 1.0x real-time';
      } else {
        goal = 'EXPLORE_ASCEND_CITADEL_ROUTE';
        instruction = 'Select upper Dark Citadel path fork toward Throne Room';
      }
    } else if (obs.phase === 'COMBAT' || obs.phase === 'ARENA_PVP') {
      if (obs.nodeId === 'NODE_00') {
        goal = 'PROLOGUE_PARRY_AND_RIPOSTE';
        instruction = 'Parry Dark Knight windups after 250ms perceptual read';
      } else if (obs.nodeId === 'NODE_11') {
        goal = 'BOSS_GOD_KING_DUEL';
        instruction = 'Counter Raidriar chains, cast ring magic, and unleash combos';
      } else if (obs.hpRatio < 0.35) {
        goal = 'DUEL_DEFENSIVE_SURVIVAL';
        instruction = 'Prioritize clean dodges, parries, and Super stun recovery';
      } else {
        goal = 'DUEL_COUNTER_AND_COMBO';
        instruction = 'Read enemy windups at t-250ms -> Parry/Dodge -> 3/4/5-hit combo';
      }
    }

    this.strategicPlan = {
      goal,
      instruction,
      preferStoreVisit,
      routePriority: 'UPPER_BOSS_CLIMB',
      updatedAtMs: now,
    };
    this._syncOverlay(now);
    return this.strategicPlan;
  }

  /* ------------------------------------------------------------------------ */
  /* System 1: `50 Hz` (`20ms`) Visual/Scene Observation & Causal Policy      */
  /* ------------------------------------------------------------------------ */

  _isVisibleDOM(el) {
    if (!el || el.disabled) return false;
    let cur = el;
    const root = this.game?.uiRoot;
    while (cur && cur !== root) {
      if (cur.classList?.contains?.('is-hidden') || cur.style?.display === 'none') {
        return false;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return true;
  }

  _qAll(selector) {
    const list = this.game?.uiRoot?.querySelectorAll?.(selector);
    if (!list) return [];
    return [...list].filter((el) => this._isVisibleDOM(el));
  }

  _q(selector) {
    return this._qAll(selector)[0] || null;
  }

  _findButtonByText(substr) {
    const needle = String(substr || '').toUpperCase();
    for (const btn of this._qAll('button, .ib-tap-start-prompt, .ib-world-node')) {
      const txt = String(btn.textContent || btn.innerHTML || '')
        .replace(/<[^>]+>/g, ' ')
        .toUpperCase();
      if (txt.includes(needle) && !btn.disabled) {
        return btn;
      }
    }
    return null;
  }

  _captureVisualObservation(nowMs) {
    const g = this.game;
    const renderer = g?.renderer;
    const fsm = g?.combatFSM;
    const screen = g?.ui?.activeScreen || null;
    const phase = g?.phase || 'BOOT';

    // Screen-space luminance / flash visual signal (zero future oracle access)
    const flashRemain = Number(renderer?.contactFlashRemainSec || 0);
    const flashIntensity = clamp01(flashRemain / 0.12);
    const enrageGlow = clamp01(renderer?._bossEnrageAura?.intensity || 0);
    const luminance = +clamp01(0.42 + flashIntensity * 0.45 + enrageGlow * 0.13).toFixed(4);
    this.lastVisualLuminance = luminance;
    this.lastFlashIntensity = flashIntensity;

    const sirisClip = g?.sceneActors?.siris?.activeAnim?.name || null;
    const titanClip = g?.sceneActors?.titan?.activeAnim?.name || null;

    const combatState = fsm?.state || null;
    const sw =
      fsm &&
      (combatState === DUEL_STATES.TITAN_WINDUP || combatState === DUEL_STATES.TITAN_ACTIVE_SWING)
        ? fsm.currentSwing
        : null;
    const hpRatio = fsm
      ? clamp01(fsm.player.hp / Math.max(1, fsm.player.maxHP))
      : clamp01((g?.slot?.currentHP ?? 100) / Math.max(1, g?.slot?.maxHP ?? 100));
    const shieldRatio = fsm
      ? clamp01(fsm.player.shieldHP / Math.max(1, fsm.player.maxShieldHP))
      : 1.0;

    return {
      capturedAtMs: nowMs,
      luminance,
      flashIntensity,
      phase,
      activeScreen: screen,
      combatPaused: Boolean(g?.combatPaused),
      nodeId: g?.slot?.currentNodeId || null,
      sirisClip,
      titanClip,
      isWalkingRail: Boolean(renderer?.camera?.isWalkingRail || g?.isGuidedWalking),
      worldPropsCount: Array.isArray(g?.sceneActors?.worldProps)
        ? g.sceneActors.worldProps.length
        : 0,
      gold: Number(g?.slot?.gold || 0),
      potions: Number(g?.slot?.potions || 0),
      unspentPoints: Number(g?.slot?.unspentStatPoints || 0),
      hasRingEquipped: Boolean(g?.slot?.equipped?.ring),
      hpRatio,
      shieldRatio,
      shieldHP: fsm ? Number(fsm.player.shieldHP || 0) : 10,
      combatState,
      isEnemyWindingUp: combatState === DUEL_STATES.TITAN_WINDUP,
      isEnemyActiveSwing: combatState === DUEL_STATES.TITAN_ACTIVE_SWING,
      swingTrajectory: sw ? String(sw.trajectory || '') : '',
      swingTravelDir: typeof sw?.swingTravelDir === 'number' ? sw.swingTravelDir : null,
      swingParryable: Boolean(sw?.parryable),
      swingValidDodges: Array.isArray(sw?.validDodges) ? [...sw.validDodges] : [],
      swingBlockBehavior: sw?.blockBehavior || 'BLOCKABLE',
      swingRemainingSec: sw
        ? Math.max(0, Number(sw.scaledWindupSec || 0.55) - Number(fsm?.swingElapsedSec || 0))
        : 0,
      isFinalStrike: Boolean(
        sw?.isFinalChainPip ||
          (Array.isArray(fsm?.activeChain) && fsm.chainIndex >= fsm.activeChain.length - 1)
      ),
      canOffensiveCancel: fsm ? Boolean(fsm.slashBuffer?.canOffensiveCancel?.()) : true,
      hasBufferedSwipe: fsm ? fsm.slashBuffer?.bufferedSwipe !== null : false,
      superReady: Boolean(fsm && fsm.superMeter >= 100),
      magicReady: Boolean(
        fsm &&
          fsm.magicController?.hasCastableSpells?.() &&
          fsm.magicController.isReady() &&
          !fsm.titan?.immuneToAllElements
      ),
      allowedSpellId: fsm?.magicController?.getAllowedSpellIds?.()?.[0] || 'fire',
      hasSplash: Boolean(this._q('.ib-splash-overlay')),
      hasAchievementsModal: Boolean(this._q('[data-achievements-modal]')),
      hasTapStart: Boolean(this._q('.ib-tap-start-prompt')),
      hasSoloBtn: Boolean(
        this._findButtonByText('SOLO CAMPAIGN') || this._findButtonByText('CONTINUE BLOODLINE')
      ),
      hasCutsceneSkip: Boolean(this._q('.ib-cutscene-ff-btn')),
      hasBloodlineBegin: Boolean(this._q('[data-begin-bl]')),
      hasVictoryContinue: Boolean(this._q('[data-continue]')),
      hasDefeatRetry: Boolean(
        this._findButtonByText('RESTART BATTLE') || this._findButtonByText('SAVE & NEXT BLOODLINE')
      ),
      hasThroneReclaim: Boolean(this._findButtonByText('RECLAIM SWORD')),
      hasEngageOrb: Boolean(this._q('.ib-engage-reticle')),
      hasLootBadge: Boolean(this._q('.ib-loot-target:not(.is-locked-chest)')),
      hasPathFork: Boolean(this._q('.ib-blue-path-ring')),
      hasStabReticle: Boolean(this._q('.ib-stab-reticle')),
      hasClashWidget: Boolean(this._q('.ib-clash-widget')),
      hasRuneCanvas: Boolean(this.game?.uiRoot?.querySelector?.('.ib-rune-draw-canvas')),
      storeViewMode: g?.ui?.characterStoreUI?.viewMode || 'STORE',
      storeActiveCategory: g?.ui?.characterStoreUI?.activeCategory || 'weapon',
    };
  }

  _recordInteractionRound(actionKey, windowSlice) {
    this.interactionHistory.push({
      windowId: windowSlice.windowId,
      actionKey,
      kind: windowSlice.kind,
      label: windowSlice.label,
      tStartMs: windowSlice.tStartMs,
      tEndMs: windowSlice.tEndMs,
    });
    // MOSS-Zeta 16-round sliding history retaining 8 rounds on rollover
    if (this.interactionHistory.length > ZETA_CONSTANTS.MAX_HISTORY_ROUNDS) {
      this.interactionHistory = this.interactionHistory.slice(
        this.interactionHistory.length - ZETA_CONSTANTS.RETAIN_HISTORY_ROUNDS
      );
    }
  }

  _applyRepeatedActionDecay(actionKey, allowRepeat = false) {
    if (allowRepeat || actionKey === 'WAIT') {
      this._repeatStreakKey = actionKey;
      this._repeatStreakCount = 1;
      return false;
    }
    if (this._repeatStreakKey === actionKey) {
      this._repeatStreakCount += 1;
      if (this._repeatStreakCount >= 4) {
        this._repeatStreakCount = 0;
        this.repeatedActionDecays += 1;
        return true;
      }
    } else {
      this._repeatStreakKey = actionKey;
      this._repeatStreakCount = 1;
    }
    return false;
  }

  _chooseParryDir(obs) {
    const traj = String(obs.swingTrajectory || '').replace(/\s+/g, '').toUpperCase();
    if (traj.includes('L->R')) return DIR.L;
    if (traj.includes('R->L')) return DIR.R;
    if (traj.includes('UP->DOWN') || traj.includes('U->D')) return DIR.U;
    if (traj.includes('DOWN->UP') || traj.includes('D->U')) return DIR.D;
    if (traj.includes('UL->DR')) return DIR.UL;
    if (traj.includes('UR->DL')) return DIR.UR;
    if (traj.includes('DL->UR')) return DIR.DL;
    if (traj.includes('DR->UL')) return DIR.DR;
    if (typeof obs.swingTravelDir === 'number') {
      return oppositeDir(obs.swingTravelDir);
    }
    return DIR.L;
  }

  _inferNextActionSlice(obs, nowMs) {
    const inBreakWindow = obs.combatState === DUEL_STATES.BREAK_STUN_WINDOW;
    if (inBreakWindow && !this._prevBreakWindowFlag) {
      this._comboStepQueue = [...COMBO_PATTERNS[this._comboPatternCursor++ % COMBO_PATTERNS.length]];
    }
    this._prevBreakWindowFlag = inBreakWindow;

    if (obs.activeScreen === UI_SCREENS.CUTSCENE || obs.phase === 'CUTSCENE') {
      if (this._cutsceneEnteredWallMs === null) {
        this._cutsceneEnteredWallMs = nowMs;
      }
    } else {
      this._cutsceneEnteredWallMs = null;
    }

    // 1) Pause recovery in Combat
    if (obs.combatPaused) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'RESUME_COMBAT',
        payload: { selector: '[data-resume]' },
      };
    }

    // 2) Title & Modal flows
    if (obs.hasSplash) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'DISMISS_SPLASH',
        payload: { selector: '.ib-splash-overlay' },
      };
    }
    if (obs.hasAchievementsModal) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'CLOSE_ACHIEVEMENTS',
        payload: { selector: '[data-ach-close]' },
      };
    }
    if (obs.activeScreen === UI_SCREENS.TITLE || obs.phase === 'TITLE') {
      if (obs.hasTapStart) {
        return {
          kind: 'TAP_SELECTOR',
          category: 'UI',
          label: 'TAP_TO_START',
          payload: { selector: '.ib-tap-start-prompt' },
        };
      }
      if (obs.hasSoloBtn) {
        return {
          kind: 'TAP_TEXT',
          category: 'UI',
          label: 'START_SOLO_CAMPAIGN',
          payload: { texts: ['SOLO CAMPAIGN', 'CONTINUE BLOODLINE'] },
        };
      }
    }

    if (obs.activeScreen === UI_SCREENS.CUTSCENE || obs.phase === 'CUTSCENE') {
      const watchedMs = this._cutsceneEnteredWallMs !== null ? nowMs - this._cutsceneEnteredWallMs : 0;
      if (watchedMs >= 900 && obs.hasCutsceneSkip) {
        return {
          kind: 'TAP_SELECTOR',
          category: 'UI',
          label: 'ADVANCE_CUTSCENE',
          payload: { selector: '.ib-cutscene-ff-btn' },
        };
      }
      return { kind: 'WAIT', category: 'IDLE', label: 'WATCH_CUTSCENE_1X', payload: {} };
    }

    if (obs.activeScreen === UI_SCREENS.THRONE_CHOICE || obs.combatState === DUEL_STATES.RAIDRIAR_THRONE_CHOICE) {
      return {
        kind: 'TAP_TEXT',
        category: 'UI',
        label: 'RECLAIM_SWORD',
        payload: { texts: ['RECLAIM SWORD'] },
      };
    }
    if (obs.activeScreen === UI_SCREENS.VICTORY && obs.hasVictoryContinue) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'VICTORY_CONTINUE',
        payload: { selector: '[data-continue]' },
      };
    }
    if (obs.activeScreen === UI_SCREENS.BLOODLINE_CARD && obs.hasBloodlineBegin) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'ENTER_BLOODLINE',
        payload: { selector: '[data-begin-bl]' },
      };
    }
    if (obs.activeScreen === UI_SCREENS.DEFEAT && obs.hasDefeatRetry) {
      return {
        kind: 'TAP_TEXT',
        category: 'UI',
        label: 'RECOVER_DEFEAT',
        payload: { texts: ['RESTART BATTLE', 'SAVE & NEXT BLOODLINE'] },
      };
    }
    if (obs.activeScreen === UI_SCREENS.CREDITS) {
      return {
        kind: 'TAP_TEXT',
        category: 'UI',
        label: 'CREDITS_PROCEED',
        payload: { texts: ['CONTINUE', 'PROCEED'] },
      };
    }
    if (obs.activeScreen === UI_SCREENS.HOLOGRAM_CONSOLE) {
      return {
        kind: 'TAP_SELECTOR',
        category: 'UI',
        label: 'TAP_BEACONS_HOLOGRAM',
        payload: { selector: '.ib-world-node' },
      };
    }

    // 3) Store / Character Hub strategic upgrades
    if (obs.phase === 'STORE' || obs.activeScreen === UI_SCREENS.CHARACTER_STORE) {
      if (obs.nodeId) this._storeVisitedAtNode.add(obs.nodeId);
      if (obs.hpRatio < 0.85 && obs.potions > 0) {
        const potCandidate = this._findButtonByText('POTION X') || this._findButtonByText('USE POTION');
        if (potCandidate) {
          return {
            kind: 'TAP_TEXT',
            category: 'UI',
            label: 'DRINK_POTION',
            payload: { texts: ['POTION X', 'USE POTION'] },
          };
        }
      }
      if (obs.unspentPoints > 0) {
        if (obs.storeViewMode !== 'STATS') {
          return {
            kind: 'TAP_TEXT',
            category: 'UI',
            label: 'OPEN_STATS_PANEL',
            payload: { texts: ['STATS', 'CHARACTER'] },
          };
        }
        return {
          kind: 'ALLOCATE_STAT_PLUS',
          category: 'UI',
          label: 'ALLOCATE_SKILL_POINT',
          payload: {},
        };
      }
      if (!obs.hasRingEquipped && obs.gold >= 490) {
        if (obs.storeActiveCategory !== 'ring') {
          return {
            kind: 'TAP_TEXT',
            category: 'UI',
            label: 'SELECT_RINGS_TAB',
            payload: { texts: ['Rings'] },
          };
        }
        return {
          kind: 'BUY_OR_EQUIP_CARD',
          category: 'UI',
          label: 'ACQUIRE_MAGIC_RING',
          payload: {},
        };
      }
      return {
        kind: 'TAP_TEXT',
        category: 'UI',
        label: 'RETURN_TO_CASTLE',
        payload: { texts: ['< RETURN'] },
      };
    }

    // 4) Castle Exploration (`1.0x` walk, 3D loot raycast, pan, store notch, engage, path fork)
    if (obs.phase === 'EXPLORATION') {
      if (obs.isWalkingRail) {
        return { kind: 'WAIT', category: 'EXPLORE', label: 'SPLINE_WALK_1X', payload: {} };
      }
      if (this.strategicPlan.preferStoreVisit && !this._storeVisitedAtNode.has(obs.nodeId)) {
        return {
          kind: 'TAP_SELECTOR',
          category: 'EXPLORE',
          label: 'OPEN_STORE_NOTCH',
          payload: { selector: '.ib-top-sword-notch' },
        };
      }
      if (obs.nodeId && !this._panDoneAtNode.has(obs.nodeId)) {
        this._panDoneAtNode.add(obs.nodeId);
        return {
          kind: 'PAN_EXPLORE',
          category: 'EXPLORE',
          label: 'PAN_CHAMBER_LOOK',
          payload: { deltaXPx: 110 },
        };
      }
      if (obs.worldPropsCount > 0) {
        const decayed = this._applyRepeatedActionDecay(`PROP3D:${obs.nodeId}`);
        if (!decayed) {
          return {
            kind: 'TAP_PROP_3D',
            category: 'EXPLORE',
            label: 'COLLECT_3D_PROP',
            payload: {},
          };
        }
      }
      if (obs.hasLootBadge) {
        const decayed = this._applyRepeatedActionDecay(`LOOT:${obs.nodeId}`);
        if (!decayed) {
          return {
            kind: 'TAP_LOOT_BADGE',
            category: 'EXPLORE',
            label: 'COLLECT_LOOT_BADGE',
            payload: {},
          };
        }
      }
      if (obs.hasEngageOrb) {
        return {
          kind: 'TAP_ENGAGE_ORB',
          category: 'EXPLORE',
          label: 'ENGAGE_TITAN',
          payload: {},
        };
      }
      if (obs.hasPathFork) {
        return {
          kind: 'TAP_PATH_FORK',
          category: 'EXPLORE',
          label: 'ASCEND_CITADEL_PATH',
          payload: {},
        };
      }
      return { kind: 'WAIT', category: 'EXPLORE', label: 'EXPLORE_IDLE', payload: {} };
    }

    // 5) Real-Time `1.0x` Duel Combat (`COMBAT` / `ARENA_PVP`)
    if (obs.phase === 'COMBAT' || obs.phase === 'ARENA_PVP') {
      if (obs.combatState === DUEL_STATES.MAGIC_RUNE_CANVAS && obs.hasRuneCanvas) {
        return {
          kind: 'DRAW_RUNE',
          category: 'COMBAT',
          label: `TRACE_RUNE_${String(obs.allowedSpellId || 'fire').toUpperCase()}`,
          payload: { spellId: obs.allowedSpellId || 'fire' },
        };
      }

      if (obs.combatState === DUEL_STATES.SWORD_CLASH_QTE) {
        return {
          kind: 'CLASH_TAP',
          category: 'COMBAT',
          label: 'CLASH_MASH_5HZ',
          payload: {},
        };
      }

      if (obs.combatState === DUEL_STATES.STAB_OPPORTUNITY && obs.hasStabReticle) {
        return {
          kind: 'TAP_SELECTOR',
          category: 'COMBAT',
          label: 'STAB_WEAKPOINT',
          payload: { selector: '.ib-stab-reticle' },
        };
      }

      if (
        obs.combatState === DUEL_STATES.FINISHING_BONUS_PHASE ||
        obs.combatState === DUEL_STATES.SUPER_SEQUENCE
      ) {
        const dir = this._slashCursor++ & 7;
        return {
          kind: 'CANVAS_SWIPE',
          category: 'COMBAT',
          label: `FLURRY_SWIPE_${DIR_LABELS[dir]}`,
          payload: { dir },
        };
      }

      if (obs.combatState === DUEL_STATES.BREAK_STUN_WINDOW) {
        if (!obs.canOffensiveCancel && obs.hasBufferedSwipe) {
          return { kind: 'WAIT', category: 'COMBAT', label: 'HOLD_COMBO_CADENCE', payload: {} };
        }
        const dir =
          this._comboStepQueue.length > 0
            ? this._comboStepQueue.shift()
            : this._slashCursor++ & 7;
        return {
          kind: 'CANVAS_SWIPE',
          category: 'COMBAT',
          label: `COMBO_SWIPE_${DIR_LABELS[dir & 7]}`,
          payload: { dir: dir & 7 },
        };
      }

      if (obs.combatState === DUEL_STATES.NEUTRAL_STANDOFF) {
        if (obs.superReady) {
          return {
            kind: 'TAP_SELECTOR',
            category: 'COMBAT',
            label: 'ACTIVATE_SUPER',
            payload: { selector: '[data-super-btn]' },
          };
        }
        if (obs.magicReady) {
          return {
            kind: 'TAP_SELECTOR',
            category: 'COMBAT',
            label: 'OPEN_MAGIC_CANVAS',
            payload: { selector: '[data-magic-btn]' },
          };
        }
        // Occasional guarded probe slash if neutral standoff lingers, with repeated-action decay
        const decayedProbe = this._applyRepeatedActionDecay('NEUTRAL_PROBE');
        if (!decayedProbe && this.scheduler.executedWindows % 5 === 1) {
          const dir = (this._slashCursor++ & 1) === 0 ? DIR.L : DIR.R;
          return {
            kind: 'CANVAS_SWIPE',
            category: 'COMBAT',
            label: `PROBE_SLASH_${DIR_LABELS[dir]}`,
            payload: { dir },
          };
        }
        return { kind: 'WAIT', category: 'COMBAT', label: 'READ_ENEMY_STANCE', payload: {} };
      }

      if (obs.isEnemyWindingUp || obs.isEnemyActiveSwing) {
        if (obs.swingParryable && (obs.isEnemyActiveSwing || obs.swingRemainingSec <= 0.36)) {
          const pDir = this._chooseParryDir(obs);
          return {
            kind: 'CANVAS_SWIPE',
            category: 'COMBAT',
            label: `PARRY_${DIR_LABELS[pDir]}`,
            payload: { dir: pDir },
          };
        }
        if (
          obs.swingValidDodges.length > 0 &&
          (obs.isEnemyActiveSwing || obs.swingRemainingSec <= 0.40)
        ) {
          const side = obs.swingValidDodges[0];
          return {
            kind: 'HOLD_DODGE',
            category: 'COMBAT',
            label: `DODGE_${side}`,
            payload: { side },
          };
        }
        if (
          obs.swingBlockBehavior === 'BLOCKABLE' &&
          obs.shieldHP > 2 &&
          (obs.isEnemyActiveSwing || obs.swingRemainingSec <= 0.40)
        ) {
          return {
            kind: 'HOLD_BLOCK',
            category: 'COMBAT',
            label: 'HOLD_SHIELD_BLOCK',
            payload: {},
          };
        }
      }
    }

    return { kind: 'WAIT', category: 'IDLE', label: 'HOLD_WINDOW', payload: {} };
  }

  /* ------------------------------------------------------------------------ */
  /* Real-Time Streamed DOM / Canvas Actuators (`200ms` Window Execution)     */
  /* ------------------------------------------------------------------------ */

  _makePointerEvent(type, { clientX = 466, clientY = 215, pointerId = 31, timeStamp = 1 } = {}) {
    const win = this._win();
    const buttons = type === 'pointerup' || type === 'pointercancel' ? 0 : 1;
    const PointerCtor = win?.PointerEvent || globalThis.PointerEvent || null;
    if (typeof PointerCtor === 'function') {
      try {
        const ev = new PointerCtor(type, {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: 'touch',
          isPrimary: true,
          clientX,
          clientY,
          button: 0,
          buttons,
        });
        try {
          Object.defineProperty(ev, 'timeStamp', { value: timeStamp, configurable: true });
        } catch (_) {}
        return ev;
      } catch (_) {}
    }
    const EventCtor = win?.Event || globalThis.Event || null;
    if (typeof EventCtor === 'function') {
      const ev = new EventCtor(type, { bubbles: true, cancelable: true });
      Object.assign(ev, {
        pointerId,
        pointerType: 'touch',
        isPrimary: true,
        clientX,
        clientY,
        button: 0,
        buttons,
      });
      try {
        Object.defineProperty(ev, 'timeStamp', { value: timeStamp, configurable: true });
      } catch (_) {}
      return ev;
    }
    return {
      type,
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: 'touch',
      clientX,
      clientY,
      timeStamp,
      button: 0,
      buttons,
      preventDefault() {},
      stopPropagation() {},
    };
  }

  _elementCenter(el) {
    const rect = el?.getBoundingClientRect?.();
    if (rect && rect.width > 0 && rect.height > 0) {
      return { x: rect.left + rect.width * 0.5, y: rect.top + rect.height * 0.5 };
    }
    return {
      x: (this.game?._viewportWidth?.() || 932) * 0.5,
      y: (this.game?._viewportHeight?.() || 430) * 0.5,
    };
  }

  _clickElement(el, nowMs) {
    if (!el || el.disabled) return false;
    const { x, y } = this._elementCenter(el);
    el.dispatchEvent?.(
      this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 32, timeStamp: nowMs })
    );
    el.dispatchEvent?.(
      this._makePointerEvent('pointerup', { clientX: x, clientY: y, pointerId: 32, timeStamp: nowMs + 8 })
    );
    if (typeof el.click === 'function') {
      el.click();
    }
    return true;
  }

  _buildRunePoints(spellId) {
    const s = String(spellId || 'fire').toLowerCase();
    if (s === 'ice') {
      return [
        { nx: 360, ny: 210 },
        { nx: 460, ny: 210 },
        { nx: 560, ny: 210 },
        { nx: 560, ny: 325 },
        { nx: 560, ny: 440 },
      ];
    }
    if (s === 'shock') {
      return [
        { nx: 540, ny: 180 },
        { nx: 400, ny: 310 },
        { nx: 550, ny: 330 },
        { nx: 410, ny: 470 },
      ];
    }
    if (s === 'heal') {
      return [
        { nx: 380, ny: 190 },
        { nx: 380, ny: 430 },
        { nx: 580, ny: 430 },
        { nx: 580, ny: 190 },
      ];
    }
    if (s === 'light') {
      return [
        { nx: 370, ny: 430 },
        { nx: 480, ny: 190 },
        { nx: 590, ny: 430 },
      ];
    }
    if (s === 'dark') {
      return [
        { nx: 370, ny: 190 },
        { nx: 480, ny: 440 },
        { nx: 590, ny: 190 },
      ];
    }
    const circlePts = [];
    for (let i = 0; i <= 20; i += 1) {
      const th = (i / 20) * Math.PI * 2;
      circlePts.push({ nx: 480 + Math.cos(th) * 110, ny: 320 + Math.sin(th) * 110 });
    }
    return circlePts;
  }

  _startWindowExecution(win, nowMs) {
    this.currentActionLabel = win.label;
    this._recordInteractionRound(`${win.kind}:${win.label}`, win);

    if (win.category === 'COMBAT') this.executedCombatWindows += 1;
    else if (win.category === 'EXPLORE') this.executedExploreWindows += 1;
    else if (win.category === 'UI') this.executedUiWindows += 1;

    switch (win.kind) {
      case 'TAP_SELECTOR': {
        const el = this._q(win.payload.selector);
        if (el) this._clickElement(el, nowMs);
        break;
      }
      case 'TAP_TEXT': {
        for (const t of win.payload.texts || []) {
          const btn = this._findButtonByText(t);
          if (btn) {
            this._clickElement(btn, nowMs);
            break;
          }
        }
        break;
      }
      case 'ALLOCATE_STAT_PLUS': {
        const plus = this._qAll('button').find((b) => b.textContent?.trim() === '+' && !b.disabled);
        if (plus) this._clickElement(plus, nowMs);
        break;
      }
      case 'BUY_OR_EQUIP_CARD': {
        const cards = this._qAll('.ib-carousel-card');
        if (cards[0]) this._clickElement(cards[0], nowMs);
        const orb = this._q('.ib-action-orb-lg');
        if (orb && !orb.disabled && orb.textContent?.trim() !== '✓') {
          this._clickElement(orb, nowMs + 4);
        }
        break;
      }
      case 'TAP_ENGAGE_ORB': {
        const orb = this._q('.ib-engage-reticle');
        if (orb) this._clickElement(orb.parentElement || orb.parentNode || orb, nowMs);
        break;
      }
      case 'TAP_LOOT_BADGE': {
        const badge = this._q('.ib-loot-target:not(.is-locked-chest)');
        if (badge) this._clickElement(badge.parentElement || badge.parentNode || badge, nowMs);
        break;
      }
      case 'TAP_PROP_3D': {
        const props = (this.game?.sceneActors?.worldProps || []).filter(
          (pr) => !(pr.kind === 'chest' && pr.requiresKey && (this.game?.slot?.keyCount || 0) <= 0)
        );
        const canvas = this.game?.canvas;
        const panLayer = this._q('[data-exp-pan-layer]') || canvas;
        if (props.length > 0 && panLayer) {
          const p = props[0];
          const W = this.game._viewportWidth();
          const H = this.game._viewportHeight();
          const proj = this.game.renderer.camera.projectToViewport(
            [p.position[0], p.position[1] + 0.28, p.position[2]],
            W,
            H
          );
          if (proj.visible && proj.x >= W * 0.04 && proj.x <= W * 0.96 && proj.y >= H * 0.05 && proj.y <= H * 0.95) {
            const rect = (canvas || panLayer).getBoundingClientRect?.() || { left: 0, top: 0 };
            const cx = rect.left + proj.x;
            const cy = rect.top + proj.y;
            panLayer.dispatchEvent?.(
              this._makePointerEvent('pointerdown', { clientX: cx, clientY: cy, pointerId: 33, timeStamp: nowMs })
            );
            panLayer.dispatchEvent?.(
              this._makePointerEvent('pointerup', { clientX: cx, clientY: cy, pointerId: 33, timeStamp: nowMs + 10 })
            );
          } else {
            const cam = this.game.renderer.camera;
            const dotRight =
              (p.position[0] - cam.eye[0]) * cam.camRight[0] +
              (p.position[2] - cam.eye[2]) * cam.camRight[2];
            const deltaX = dotRight >= 0 ? 120 : -120;
            const { x, y } = this._elementCenter(panLayer);
            panLayer.dispatchEvent?.(
              this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 34, timeStamp: nowMs })
            );
            win._state = { el: panLayer, startX: x, endX: x + deltaX, y, pointerId: 34, active: true };
          }
        }
        break;
      }
      case 'TAP_PATH_FORK': {
        const pathBadges = this._qAll('.ib-world-node').filter((n) =>
          Boolean(n.querySelector?.('.ib-blue-path-ring'))
        );
        if (pathBadges.length > 0) {
          const preferred =
            pathBadges.find((n) =>
              /GOD KING|THRONE ROOM|MASSIVE CENTRAL GATE|CHALLENGE COURTYARD|MAIN COURTYARD|ATRIUM|INNER HALL/i.test(
                String(n.textContent || '')
              )
            ) || pathBadges[0];
          this._clickElement(preferred, nowMs);
        }
        break;
      }
      case 'PAN_EXPLORE': {
        const panLayer = this._q('.ib-interactive') || this.game?.canvas;
        if (panLayer) {
          const W = this.game?._viewportWidth?.() || 932;
          const deltaX = Math.round((win.payload.deltaXPx || 110) * Math.max(0.75, Math.min(2.0, W / 932)));
          const { x, y } = this._elementCenter(panLayer);
          panLayer.dispatchEvent?.(
            this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 34, timeStamp: nowMs })
          );
          win._state = { el: panLayer, startX: x, endX: x + deltaX, y, pointerId: 34, active: true };
        }
        break;
      }
      case 'CLASH_TAP': {
        const clashEl = this._q('.ib-clash-widget');
        if (clashEl) {
          this._clickElement(clashEl, nowMs);
        } else if (this.game?.canvas) {
          const W = this.game._viewportWidth();
          const H = this.game._viewportHeight();
          this.game.canvas.dispatchEvent?.(
            this._makePointerEvent('pointerdown', {
              clientX: W * 0.5,
              clientY: H * 0.5,
              pointerId: 35,
              timeStamp: nowMs,
            })
          );
          this.game.canvas.dispatchEvent?.(
            this._makePointerEvent('pointerup', {
              clientX: W * 0.5,
              clientY: H * 0.5,
              pointerId: 35,
              timeStamp: nowMs + 10,
            })
          );
        }
        break;
      }
      case 'HOLD_DODGE': {
        const sel = win.payload.side === 'LEFT' ? '[data-dodge-left]' : '[data-dodge-right]';
        const el = this._q(sel);
        if (el) {
          const { x, y } = this._elementCenter(el);
          const pid = win.payload.side === 'LEFT' ? 36 : 37;
          el.dispatchEvent?.(
            this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: pid, timeStamp: nowMs })
          );
          win._state = { holdEl: el, x, y, pointerId: pid, released: false };
        }
        break;
      }
      case 'HOLD_BLOCK': {
        const el = this._q('[data-shield-btn]');
        if (el) {
          const { x, y } = this._elementCenter(el);
          el.dispatchEvent?.(
            this._makePointerEvent('pointerdown', { clientX: x, clientY: y, pointerId: 38, timeStamp: nowMs })
          );
          win._state = { holdEl: el, x, y, pointerId: 38, released: false };
        }
        break;
      }
      case 'CANVAS_SWIPE': {
        const canvas = this.game?.canvas;
        if (canvas) {
          const W = this.game._viewportWidth();
          const H = this.game._viewportHeight();
          const uiScale = Math.max(0.75, Math.min(W / 480, H / 320));
          const lenPx = Math.max(104, Math.min(Math.round(H * 0.34), Math.round(96 * uiScale)));
          const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0, width: W, height: H };
          const vec = DIR_VECTORS[win.payload.dir & 7] || DIR_VECTORS[DIR.R];
          const startX = rect.left + W * 0.50 - vec.x * (lenPx * 0.35);
          const startY = rect.top + H * 0.45 + vec.y * (lenPx * 0.35);
          const endX = startX + vec.x * lenPx;
          const endY = startY - vec.y * lenPx;
          const strokeEndMs = Math.min(win.tEndMs - 4, nowMs + ZETA_CONSTANTS.SWIPE_STROKE_DURATION_MS);

          canvas.dispatchEvent?.(
            this._makePointerEvent('pointerdown', {
              clientX: startX,
              clientY: startY,
              pointerId: 39,
              timeStamp: nowMs,
            })
          );
          win._state = {
            canvas,
            startX,
            startY,
            endX,
            endY,
            strokeStartMs: nowMs,
            strokeEndMs: Math.max(nowMs + 12, strokeEndMs),
            pointerId: 39,
            lifted: false,
          };
        }
        break;
      }
      case 'DRAW_RUNE': {
        const runeCanvas = this.game?.uiRoot?.querySelector?.('.ib-rune-draw-canvas');
        if (runeCanvas) {
          const rect = runeCanvas.getBoundingClientRect?.() || { left: 0, top: 0, width: 960, height: 640 };
          const rawPts = this._buildRunePoints(win.payload.spellId);
          const pts = rawPts.map((pt) => ({
            x: rect.left + (pt.nx / 960) * (rect.width || 960),
            y: rect.top + (pt.ny / 640) * (rect.height || 640),
          }));
          runeCanvas.dispatchEvent?.(
            this._makePointerEvent('pointerdown', {
              clientX: pts[0].x,
              clientY: pts[0].y,
              pointerId: 40,
              timeStamp: nowMs,
            })
          );
          win._state = {
            runeCanvas,
            pts,
            lastIdx: 0,
            strokeStartMs: nowMs,
            strokeEndMs: Math.min(win.tEndMs - 4, nowMs + ZETA_CONSTANTS.RUNE_STROKE_DURATION_MS),
            pointerId: 40,
            lifted: false,
          };
        }
        break;
      }
      default:
        break;
    }

    this._syncOverlay(nowMs);
  }

  _tickWindowExecution(win, nowMs) {
    const st = win._state;
    if (!st) return;

    if (win.kind === 'CANVAS_SWIPE' && st.canvas && !st.lifted) {
      const span = Math.max(1, st.strokeEndMs - st.strokeStartMs);
      const t = clamp01((nowMs - st.strokeStartMs) / span);
      const cx = st.startX + (st.endX - st.startX) * t;
      const cy = st.startY + (st.endY - st.startY) * t;
      st.canvas.dispatchEvent?.(
        this._makePointerEvent('pointermove', {
          clientX: cx,
          clientY: cy,
          pointerId: st.pointerId,
          timeStamp: nowMs,
        })
      );
      if (t >= 1) {
        st.lifted = true;
        st.canvas.dispatchEvent?.(
          this._makePointerEvent('pointerup', {
            clientX: st.endX,
            clientY: st.endY,
            pointerId: st.pointerId,
            timeStamp: nowMs + 1,
          })
        );
      }
    } else if (win.kind === 'PAN_EXPLORE' && st.el && st.active) {
      const span = Math.max(1, win.tEndMs - (win._startedAtMs || win.tStartMs));
      const t = clamp01((nowMs - (win._startedAtMs || win.tStartMs)) / span);
      const cx = st.startX + (st.endX - st.startX) * t;
      st.el.dispatchEvent?.(
        this._makePointerEvent('pointermove', {
          clientX: cx,
          clientY: st.y,
          pointerId: st.pointerId,
          timeStamp: nowMs,
        })
      );
    } else if (win.kind === 'DRAW_RUNE' && st.runeCanvas && !st.lifted) {
      const span = Math.max(1, st.strokeEndMs - st.strokeStartMs);
      const t = clamp01((nowMs - st.strokeStartMs) / span);
      const targetIdx = Math.min(st.pts.length - 1, Math.floor(t * (st.pts.length - 1)));
      while (st.lastIdx < targetIdx) {
        st.lastIdx += 1;
        const p = st.pts[st.lastIdx];
        st.runeCanvas.dispatchEvent?.(
          this._makePointerEvent('pointermove', {
            clientX: p.x,
            clientY: p.y,
            pointerId: st.pointerId,
            timeStamp: nowMs,
          })
        );
      }
      if (t >= 1) {
        st.lifted = true;
        const pEnd = st.pts[st.pts.length - 1];
        st.runeCanvas.dispatchEvent?.(
          this._makePointerEvent('pointerup', {
            clientX: pEnd.x,
            clientY: pEnd.y,
            pointerId: st.pointerId,
            timeStamp: nowMs + 1,
          })
        );
      }
    }
  }

  _finishWindowExecution(win, nowMs) {
    const st = win?._state;
    if (!st) return;

    if (win.kind === 'CANVAS_SWIPE' && st.canvas && !st.lifted) {
      st.lifted = true;
      st.canvas.dispatchEvent?.(
        this._makePointerEvent('pointermove', {
          clientX: st.endX,
          clientY: st.endY,
          pointerId: st.pointerId,
          timeStamp: nowMs,
        })
      );
      st.canvas.dispatchEvent?.(
        this._makePointerEvent('pointerup', {
          clientX: st.endX,
          clientY: st.endY,
          pointerId: st.pointerId,
          timeStamp: nowMs + 2,
        })
      );
    } else if (win.kind === 'PAN_EXPLORE' && st.el && st.active) {
      st.active = false;
      st.el.dispatchEvent?.(
        this._makePointerEvent('pointerup', {
          clientX: st.endX,
          clientY: st.y,
          pointerId: st.pointerId,
          timeStamp: nowMs,
        })
      );
    } else if (win.kind === 'DRAW_RUNE' && st.runeCanvas && !st.lifted) {
      st.lifted = true;
      while (st.lastIdx < st.pts.length - 1) {
        st.lastIdx += 1;
        const p = st.pts[st.lastIdx];
        st.runeCanvas.dispatchEvent?.(
          this._makePointerEvent('pointermove', {
            clientX: p.x,
            clientY: p.y,
            pointerId: st.pointerId,
            timeStamp: nowMs,
          })
        );
      }
      const pEnd = st.pts[st.pts.length - 1];
      st.runeCanvas.dispatchEvent?.(
        this._makePointerEvent('pointerup', {
          clientX: pEnd.x,
          clientY: pEnd.y,
          pointerId: st.pointerId,
          timeStamp: nowMs + 2,
        })
      );
    } else if ((win.kind === 'HOLD_DODGE' || win.kind === 'HOLD_BLOCK') && st.holdEl && !st.released) {
      st.released = true;
      const upEvt = this._makePointerEvent('pointerup', {
        clientX: st.x,
        clientY: st.y,
        pointerId: st.pointerId,
        timeStamp: nowMs,
      });
      st.holdEl.dispatchEvent?.(upEvt);
      this._win()?.dispatchEvent?.(upEvt);
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Live `1.0x` Frame Hook (`onRealtimeFrame`) & HUD Telemetry Publishing    */
  /* ------------------------------------------------------------------------ */

  onRealtimeFrame(_dt = 1 / 60) {
    if (!this.running) return null;
    const nowMs = this._nowMs();
    this.lastFrameWallMs = nowMs;
    this.realtimeFramesObserved += 1;

    // 1) `50 Hz` (`20ms`) System-1 Policy & Causal Ring-Buffer Loop
    if (nowMs - this._lastPolicyTickMs >= this.policyIntervalMs) {
      this._lastPolicyTickMs = nowMs;
      const obs = this._captureVisualObservation(nowMs);
      this.ringBuffer.push(obs, nowMs);

      const causal = this.ringBuffer.readLatestCausal(nowMs, this.perceptualDelayMs);
      if (causal) {
        this.causalObservationsRead += 1;
        this.lastCausalLagMs = causal.causalLagMs;
        if (causal.causalLagMs < this.minObservedCausalLagMs) {
          this.minObservedCausalLagMs = causal.causalLagMs;
        }
        if (causal.causalLagMs > this.maxObservedCausalLagMs) {
          this.maxObservedCausalLagMs = causal.causalLagMs;
        }

        if (this.brainTicks === 0) {
          this.runAsyncBrainTick(nowMs);
        }

        if (!this.scheduler.hasUpcomingCoverage(nowMs)) {
          const nextSlice = this._inferNextActionSlice(causal.observation, nowMs);
          const tStartMs = this.scheduler.nextAlignedStartMs(nowMs);
          this.scheduler.scheduleWindow({
            ...nextSlice,
            tStartMs,
            tEndMs: tStartMs + this.actionWindowMs,
          });
        }
      }
    }

    // 2) Step Shared `200ms` Action-Window Scheduler at real wall-clock `nowMs`
    this.scheduler.step(nowMs, {
      onWindowStart: (w, t) => this._startWindowExecution(w, t),
      onWindowTick: (w, t) => this._tickWindowExecution(w, t),
      onWindowFinish: (w, t) => this._finishWindowExecution(w, t),
    });

    if (this.realtimeFramesObserved % 10 === 0) {
      this._syncOverlay(nowMs);
      this._publishGlobalReport(nowMs);
    }

    return this.lastOverlayTelemetry;
  }

  getTelemetry(nowOverrideMs = null) {
    const nowMs = nowOverrideMs !== null ? Number(nowOverrideMs) : this._nowMs();
    const wallElapsedSec = this.startedAtWallMs > 0 ? Math.max(0, (nowMs - this.startedAtWallMs) / 1000) : 0;
    return {
      active: this.running,
      label: 'MOSS-ZETA 1.0x REALTIME',
      mode: '1.0x',
      speedLabel: '1.0x',
      realtimeMultiplier: 1.0,
      windowMs: this.actionWindowMs,
      actionWindowMs: this.actionWindowMs,
      policyIntervalMs: this.policyIntervalMs,
      perceptualDelayMs: this.perceptualDelayMs,
      brainIntervalMs: this.brainIntervalMs,
      causalLagMs: Math.round(this.lastCausalLagMs || this.perceptualDelayMs),
      minObservedCausalLagMs: Number.isFinite(this.minObservedCausalLagMs)
        ? +this.minObservedCausalLagMs.toFixed(2)
        : null,
      maxObservedCausalLagMs: +this.maxObservedCausalLagMs.toFixed(2),
      causalObservationsRead: this.causalObservationsRead,
      ringBufferSize: this.ringBuffer.size,
      luminance: this.lastVisualLuminance,
      flashIntensity: this.lastFlashIntensity,
      goal: this.strategicPlan.goal,
      currentGoal: this.strategicPlan.goal,
      stageInstruction: this.strategicPlan.instruction,
      action: this.currentActionLabel,
      currentAction: this.currentActionLabel,
      lastAction: this.currentActionLabel,
      phase: this.game?.phase || 'BOOT',
      windowId: this.scheduler.activeWindow?.windowId ?? this.scheduler.scheduledWindows,
      scheduledWindows: this.scheduler.scheduledWindows,
      executedWindows: this.scheduler.executedWindows,
      completedWindows: this.scheduler.completedWindows,
      expiredWindowsDropped: this.scheduler.expiredWindowsDropped,
      earlyWindowsHeld: this.scheduler.earlyWindowsHeld,
      lateWindowsTrimmed: this.scheduler.lateWindowsTrimmed,
      executedCombatWindows: this.executedCombatWindows,
      executedExploreWindows: this.executedExploreWindows,
      executedUiWindows: this.executedUiWindows,
      brainTicks: this.brainTicks,
      historyRounds: this.interactionHistory.length,
      repeatedActionDecays: this.repeatedActionDecays,
      realtimeFramesObserved: this.realtimeFramesObserved,
      wallElapsedSec: +wallElapsedSec.toFixed(3),
    };
  }

  getReport() {
    return {
      ...this.getTelemetry(),
      visitedNodes: [...this.visitedNodes],
      droppedWindows: [...this.scheduler.droppedWindows],
      interactionHistory: [...this.interactionHistory],
    };
  }

  _syncOverlay(nowMs) {
    const telemetry = this.getTelemetry(nowMs);
    this.lastOverlayTelemetry = telemetry;
    const ui = this.game?.ui;
    if (ui) {
      if (typeof ui.updateZetaRealtimeOverlay === 'function') {
        ui.updateZetaRealtimeOverlay(telemetry);
      }
      if (
        typeof ui.updateZetaOverlay === 'function' &&
        ui.updateZetaOverlay !== ui.updateZetaRealtimeOverlay
      ) {
        ui.updateZetaOverlay(telemetry);
      }
    }
    return telemetry;
  }

  _clearOverlay() {
    this.lastOverlayTelemetry = null;
    const ui = this.game?.ui;
    if (ui) {
      ui.updateZetaRealtimeOverlay?.(null);
      if (ui.updateZetaOverlay !== ui.updateZetaRealtimeOverlay) {
        ui.updateZetaOverlay?.(null);
      }
    }
  }

  _publishGlobalReport(nowMs) {
    const report = this.getTelemetry(nowMs);
    const win = this._win();
    if (win) {
      win.__IB_ZETA_REPORT__ = report;
      win.__IB_ZETA_HARNESS__ = this;
    }
    if (typeof globalThis.window !== 'undefined') {
      globalThis.window.__IB_ZETA_REPORT__ = report;
      globalThis.window.__IB_ZETA_HARNESS__ = this;
    }
    return report;
  }
}
