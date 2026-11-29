/**
 * Infinity Blade (2010, v1.0-v1.4) - Deterministic Prefix-Free Combo Evaluator
 *
 * Implements all 30 canonical named combo patterns (`HUGE_01..08`, `MEGA_01..08`,
 * `ULTRA_01..14`) + general 4-distinct-direction Ultra cross-axis extensions:
 *   - HUGE HIT!  (3-Hit: A -> -A -> A)             => 2.0x Physical on Hit 3
 *   - MEGA HIT!  (4-Hit: A -> A -> -A -> -A)       => 2.5x Physical on Hit 4
 *   - ULTRA HIT! (5-Hit: 4 unique dirs + D5 != D4) => 3.0x Physical on Hit 5
 */

import { DIR, DIR_CODES, oppositeDir, angleSteps } from './gestures.js';

export const COMBO_TIERS = Object.freeze({
  NONE: 0,
  HUGE: 1,
  MEGA: 2,
  ULTRA: 3,
});

export const COMBO_CONSTANTS = Object.freeze({
  INTER_HIT_TIMEOUT_SEC: 0.55,
  HUGE_MULTIPLIER: 2.0,
  MEGA_MULTIPLIER: 2.5,
  ULTRA_MULTIPLIER: 3.0,
  NORMAL_SUPER_GAIN: 4.0,
  HUGE_SUPER_GAIN: 8.0,
  MEGA_SUPER_GAIN: 10.0,
  ULTRA_SUPER_GAIN: 12.0,
});

/**
 * All 30 canonical combo patterns from `01_combat_and_controls.md` Section 3.2.
 */
export const COMBO_PATTERNS = Object.freeze({
  // Tier 1: HUGE HIT! (8 patterns: A -> -A -> A)
  HUGE_01: Object.freeze({ id: 'HUGE_01', tier: 'HUGE', dirs: Object.freeze([DIR.L, DIR.R, DIR.L]) }),
  HUGE_02: Object.freeze({ id: 'HUGE_02', tier: 'HUGE', dirs: Object.freeze([DIR.R, DIR.L, DIR.R]) }),
  HUGE_03: Object.freeze({ id: 'HUGE_03', tier: 'HUGE', dirs: Object.freeze([DIR.U, DIR.D, DIR.U]) }),
  HUGE_04: Object.freeze({ id: 'HUGE_04', tier: 'HUGE', dirs: Object.freeze([DIR.D, DIR.U, DIR.D]) }),
  HUGE_05: Object.freeze({ id: 'HUGE_05', tier: 'HUGE', dirs: Object.freeze([DIR.UL, DIR.DR, DIR.UL]) }),
  HUGE_06: Object.freeze({ id: 'HUGE_06', tier: 'HUGE', dirs: Object.freeze([DIR.DR, DIR.UL, DIR.DR]) }),
  HUGE_07: Object.freeze({ id: 'HUGE_07', tier: 'HUGE', dirs: Object.freeze([DIR.UR, DIR.DL, DIR.UR]) }),
  HUGE_08: Object.freeze({ id: 'HUGE_08', tier: 'HUGE', dirs: Object.freeze([DIR.DL, DIR.UR, DIR.DL]) }),

  // Tier 2: MEGA HIT! (8 patterns: A -> A -> -A -> -A)
  MEGA_01: Object.freeze({ id: 'MEGA_01', tier: 'MEGA', dirs: Object.freeze([DIR.L, DIR.L, DIR.R, DIR.R]) }),
  MEGA_02: Object.freeze({ id: 'MEGA_02', tier: 'MEGA', dirs: Object.freeze([DIR.R, DIR.R, DIR.L, DIR.L]) }),
  MEGA_03: Object.freeze({ id: 'MEGA_03', tier: 'MEGA', dirs: Object.freeze([DIR.U, DIR.U, DIR.D, DIR.D]) }),
  MEGA_04: Object.freeze({ id: 'MEGA_04', tier: 'MEGA', dirs: Object.freeze([DIR.D, DIR.D, DIR.U, DIR.U]) }),
  MEGA_05: Object.freeze({ id: 'MEGA_05', tier: 'MEGA', dirs: Object.freeze([DIR.UL, DIR.UL, DIR.DR, DIR.DR]) }),
  MEGA_06: Object.freeze({ id: 'MEGA_06', tier: 'MEGA', dirs: Object.freeze([DIR.DR, DIR.DR, DIR.UL, DIR.UL]) }),
  MEGA_07: Object.freeze({ id: 'MEGA_07', tier: 'MEGA', dirs: Object.freeze([DIR.UR, DIR.UR, DIR.DL, DIR.DL]) }),
  MEGA_08: Object.freeze({ id: 'MEGA_08', tier: 'MEGA', dirs: Object.freeze([DIR.DL, DIR.DL, DIR.UR, DIR.UR]) }),

  // Tier 3: ULTRA HIT! (14 canonical patterns: 4 distinct directions + non-repeat 5th)
  ULTRA_01: Object.freeze({ id: 'ULTRA_01', tier: 'ULTRA', dirs: Object.freeze([DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) }),
  ULTRA_02: Object.freeze({ id: 'ULTRA_02', tier: 'ULTRA', dirs: Object.freeze([DIR.L, DIR.R, DIR.D, DIR.U, DIR.L]) }),
  ULTRA_03: Object.freeze({ id: 'ULTRA_03', tier: 'ULTRA', dirs: Object.freeze([DIR.R, DIR.L, DIR.U, DIR.D, DIR.R]) }),
  ULTRA_04: Object.freeze({ id: 'ULTRA_04', tier: 'ULTRA', dirs: Object.freeze([DIR.R, DIR.L, DIR.D, DIR.U, DIR.R]) }),
  ULTRA_05: Object.freeze({ id: 'ULTRA_05', tier: 'ULTRA', dirs: Object.freeze([DIR.U, DIR.D, DIR.L, DIR.R, DIR.U]) }),
  ULTRA_06: Object.freeze({ id: 'ULTRA_06', tier: 'ULTRA', dirs: Object.freeze([DIR.U, DIR.D, DIR.R, DIR.L, DIR.U]) }),
  ULTRA_07: Object.freeze({ id: 'ULTRA_07', tier: 'ULTRA', dirs: Object.freeze([DIR.D, DIR.U, DIR.L, DIR.R, DIR.D]) }),
  ULTRA_08: Object.freeze({ id: 'ULTRA_08', tier: 'ULTRA', dirs: Object.freeze([DIR.D, DIR.U, DIR.R, DIR.L, DIR.D]) }),
  ULTRA_09: Object.freeze({ id: 'ULTRA_09', tier: 'ULTRA', dirs: Object.freeze([DIR.UL, DIR.DR, DIR.UR, DIR.DL, DIR.UL]) }),
  ULTRA_10: Object.freeze({ id: 'ULTRA_10', tier: 'ULTRA', dirs: Object.freeze([DIR.DR, DIR.UL, DIR.DL, DIR.UR, DIR.DR]) }),
  ULTRA_11: Object.freeze({ id: 'ULTRA_11', tier: 'ULTRA', dirs: Object.freeze([DIR.UR, DIR.DL, DIR.UL, DIR.DR, DIR.UR]) }),
  ULTRA_12: Object.freeze({ id: 'ULTRA_12', tier: 'ULTRA', dirs: Object.freeze([DIR.DL, DIR.UR, DIR.DR, DIR.UL, DIR.DL]) }),
  ULTRA_13: Object.freeze({ id: 'ULTRA_13', tier: 'ULTRA', dirs: Object.freeze([DIR.U, DIR.R, DIR.D, DIR.L, DIR.U]) }),
  ULTRA_14: Object.freeze({ id: 'ULTRA_14', tier: 'ULTRA', dirs: Object.freeze([DIR.U, DIR.L, DIR.D, DIR.R, DIR.U]) }),
});

function matchCanonicalPatternId(tier, sequence) {
  for (const pat of Object.values(COMBO_PATTERNS)) {
    if (pat.tier !== tier || pat.dirs.length !== sequence.length) continue;
    let same = true;
    for (let i = 0; i < sequence.length; i += 1) {
      if (pat.dirs[i] !== sequence[i]) {
        same = false;
        break;
      }
    }
    if (same) return pat.id;
  }
  return `${tier}_CUSTOM_${sequence.map((d) => DIR_CODES[d]).join('_')}`;
}

/**
 * Prefix-free IB1 Combo State Machine (`01_combat_and_controls.md` Sec 3.2).
 */
export class ComboTracker {
  constructor(options = {}) {
    this.interHitTimeoutSec = options.interHitTimeoutSec ?? COMBO_CONSTANTS.INTER_HIT_TIMEOUT_SEC;
    this.allowFuzzyOppositeSnap = options.allowFuzzyOppositeSnap ?? false;
    this.resetBattleStats();
  }

  resetChain() {
    this.state = 'EMPTY';
    this.history = [];
    this.timeSinceLastHitSec = 0;
  }

  resetBattleStats() {
    this.resetChain();
    this.maxComboTierReached = COMBO_TIERS.NONE;
    this.combosCompleted = { HUGE: 0, MEGA: 0, ULTRA: 0 };
    this.totalComboHits = 0;
  }

  update(dt) {
    if (this.state !== 'EMPTY') {
      this.timeSinceLastHitSec += dt;
      if (this.timeSinceLastHitSec > this.interHitTimeoutSec) {
        this.resetChain();
        return { timedOut: true };
      }
    }
    return { timedOut: false };
  }

  _isOpposite(dA, dB) {
    if (dA === oppositeDir(dB)) return true;
    if (this.allowFuzzyOppositeSnap && dA !== dB && angleSteps(dA, oppositeDir(dB)) <= 1) {
      return true;
    }
    return false;
  }

  /**
   * Register a landed sword slash inside an open Break / Super window.
   * @param {number} rawDir - Quantized direction `0..7` (`DIR.R` .. `DIR.DR`)
   */
  registerHit(rawDir) {
    const dir = rawDir & 7;
    this.timeSinceLastHitSec = 0;
    this.totalComboHits += 1;

    const normalResult = () => ({
      tier: 'NORMAL',
      tierRank: COMBO_TIERS.NONE,
      hitNumber: this.history.length,
      physMultiplier: 1.0,
      elemMultiplier: 1.0,
      banner: null,
      patternId: null,
      slowMoScale: 1.0,
      superGain: COMBO_CONSTANTS.NORMAL_SUPER_GAIN,
      isFinisher: false,
      sequence: this.history.slice(),
    });

    const finisherResult = (tier, tierRank, physMultiplier, banner, slowMoScale, superGain) => {
      const seq = this.history.slice();
      const patternId = matchCanonicalPatternId(tier, seq);
      if (tierRank > this.maxComboTierReached) {
        this.maxComboTierReached = tierRank;
      }
      this.combosCompleted[tier] += 1;
      // Reset combo buffer after finisher so a long stun can start a fresh combo
      this.resetChain();
      return {
        tier,
        tierRank,
        hitNumber: seq.length,
        physMultiplier,
        elemMultiplier: 1.0,
        banner,
        patternId,
        slowMoScale,
        superGain,
        isFinisher: true,
        sequence: seq,
      };
    };

    switch (this.state) {
      case 'EMPTY': {
        this.history = [dir];
        this.state = 'HIT1';
        return normalResult();
      }

      case 'HIT1': {
        const d1 = this.history[0];
        this.history.push(dir);
        if (dir === d1) {
          this.state = 'HIT2_SAME';
        } else if (this._isOpposite(dir, d1)) {
          this.state = 'HIT2_OPP';
        } else {
          this.state = 'HIT2_OTHER';
        }
        return normalResult();
      }

      case 'HIT2_SAME': {
        // History is [D1, D1]
        const d1 = this.history[0];
        if (dir === d1) {
          // 3rd identical direction in a row resets chain to single Hit1
          this.history = [dir];
          this.state = 'HIT1';
          return normalResult();
        }
        if (this._isOpposite(dir, d1)) {
          this.history.push(dir);
          this.state = 'MEGA_STEP3';
          return normalResult();
        }
        // Shifted onto a new axis: treat [D2, D3] as [Hit1, Hit2_Other]
        this.history = [d1, dir];
        this.state = 'HIT2_OTHER';
        return normalResult();
      }

      case 'MEGA_STEP3': {
        // History is [D1, D1, -D1]
        const d1 = this.history[0];
        const d3 = this.history[2];
        if (dir === d3 || this._isOpposite(dir, d1)) {
          // Snap D4 to exact d3 if fuzzy opposite matched
          this.history.push(dir === d3 ? dir : d3);
          return finisherResult(
            'MEGA',
            COMBO_TIERS.MEGA,
            COMBO_CONSTANTS.MEGA_MULTIPLIER,
            'MEGA HIT!',
            0.40,
            COMBO_CONSTANTS.MEGA_SUPER_GAIN
          );
        }
        if (dir === d1) {
          // [D3, D4] = [-D1, D1] -> forms Hit2_Opp!
          this.history = [d3, dir];
          this.state = 'HIT2_OPP';
          return normalResult();
        }
        this.history = [d3, dir];
        this.state = 'HIT2_OTHER';
        return normalResult();
      }

      case 'HIT2_OPP': {
        // History is [D1, D2] where D2 = -D1
        const [d1, d2] = this.history;
        if (dir === d1) {
          this.history.push(dir);
          return finisherResult(
            'HUGE',
            COMBO_TIERS.HUGE,
            COMBO_CONSTANTS.HUGE_MULTIPLIER,
            'HUGE HIT!',
            0.50,
            COMBO_CONSTANTS.HUGE_SUPER_GAIN
          );
        }
        if (dir === d2) {
          // [D2, D3] = [D2, D2] -> forms Hit2_Same!
          this.history = [d2, dir];
          this.state = 'HIT2_SAME';
          return normalResult();
        }
        // D3 is on a distinct axis -> advances toward 5-hit ULTRA HIT!
        this.history.push(dir);
        this.state = 'ULTRA_STEP3';
        return normalResult();
      }

      case 'HIT2_OTHER': {
        // History is [D1, D2] where D2 != D1 and D2 != -D1
        const [d1, d2] = this.history;
        if (dir !== d1 && dir !== d2) {
          this.history.push(dir);
          this.state = 'ULTRA_STEP3';
          return normalResult();
        }
        if (dir === d2) {
          this.history = [d2, dir];
          this.state = 'HIT2_SAME';
          return normalResult();
        }
        // dir === d1 -> shift window [D2, D1]
        this.history = [d2, dir];
        this.state = 'HIT2_OTHER';
        return normalResult();
      }

      case 'ULTRA_STEP3': {
        // History is [D1, D2, D3] (3 distinct directions)
        const [d1, d2, d3] = this.history;
        if (dir !== d1 && dir !== d2 && dir !== d3) {
          this.history.push(dir);
          this.state = 'ULTRA_STEP4';
          return normalResult();
        }
        if (dir === d3) {
          this.history = [d3, dir];
          this.state = 'HIT2_SAME';
          return normalResult();
        }
        if (this._isOpposite(dir, d3)) {
          this.history = [d3, dir];
          this.state = 'HIT2_OPP';
          return normalResult();
        }
        this.history = [d3, dir];
        this.state = 'HIT2_OTHER';
        return normalResult();
      }

      case 'ULTRA_STEP4': {
        // History is [D1, D2, D3, D4] (4 distinct directions!)
        const d4 = this.history[3];
        if (dir !== d4) {
          this.history.push(dir);
          return finisherResult(
            'ULTRA',
            COMBO_TIERS.ULTRA,
            COMBO_CONSTANTS.ULTRA_MULTIPLIER,
            'ULTRA HIT!',
            0.30,
            COMBO_CONSTANTS.ULTRA_SUPER_GAIN
          );
        }
        // Double same direction [D4, D4] shifts into MEGA candidate
        this.history = [d4, dir];
        this.state = 'HIT2_SAME';
        return normalResult();
      }

      default: {
        this.resetChain();
        return this.registerHit(dir);
      }
    }
  }
}
