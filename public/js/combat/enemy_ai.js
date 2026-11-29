/**
 * Infinity Blade I (2010, v1.0–v1.4) — 60 Hz Deterministic Enemy AI, 16 Attack Chains & Boss Scripts
 * Exclusive Owner: @enemies-bosses
 * Pure ES2024 module (zero external dependencies; synced 1:1 with `01_combat_and_controls.md` & `04_enemies_and_bosses.md`).
 */

import {
  ALL_ELEMENTS,
  ELEMENT_OPPOSITES,
  RIG_CLASSES,
  STAB_SOCKETS,
  computeEnemyStats,
  createSeededRng,
  getTitanById,
  hashStringSeed,
} from '../data/enemies_db.js';

/**
 * 8-Directional Screen-Space Swipe Sectors (`01_combat_and_controls.md` Sec 2.1):
 * +X = Right, +Y = Up in normalized screen math (`U_enemy` = direction enemy weapon/limb travels across screen).
 */
const INV_SQRT2 = Math.SQRT1_2;
export const PARRY_COS_THRESHOLD = Math.cos(Math.PI / 4); // cos(45°) ≈ 0.70710678

export const DIR_VECTORS = Object.freeze({
  R: [1, 0],
  UR: [INV_SQRT2, INV_SQRT2],
  U: [0, 1],
  UL: [-INV_SQRT2, INV_SQRT2],
  L: [-1, 0],
  DL: [-INV_SQRT2, -INV_SQRT2],
  D: [0, -1],
  DR: [INV_SQRT2, -INV_SQRT2],
});

export const TRAJECTORY_VECTORS = Object.freeze({
  'L->R': { origin: 'L', travel: 'R', enemyVec: DIR_VECTORS.R, canonicalParryDir: 'L', canonicalParryVec: DIR_VECTORS.L },
  'R->L': { origin: 'R', travel: 'L', enemyVec: DIR_VECTORS.L, canonicalParryDir: 'R', canonicalParryVec: DIR_VECTORS.R },
  'Up->Down': { origin: 'U', travel: 'D', enemyVec: DIR_VECTORS.D, canonicalParryDir: 'U', canonicalParryVec: DIR_VECTORS.U },
  'Down->Up': { origin: 'D', travel: 'U', enemyVec: DIR_VECTORS.U, canonicalParryDir: 'D', canonicalParryVec: DIR_VECTORS.D },
  'UL->DR': { origin: 'UL', travel: 'DR', enemyVec: DIR_VECTORS.DR, canonicalParryDir: 'UL', canonicalParryVec: DIR_VECTORS.UL },
  'UR->DL': { origin: 'UR', travel: 'DL', enemyVec: DIR_VECTORS.DL, canonicalParryDir: 'UR', canonicalParryVec: DIR_VECTORS.UR },
  'DL->UR': { origin: 'DL', travel: 'UR', enemyVec: DIR_VECTORS.UR, canonicalParryDir: 'DL', canonicalParryVec: DIR_VECTORS.DL },
  'DR->UL': { origin: 'DR', travel: 'UL', enemyVec: DIR_VECTORS.UL, canonicalParryDir: 'DR', canonicalParryVec: DIR_VECTORS.DR },
  'Center': { origin: 'CENTER', travel: 'CENTER', enemyVec: [0, 0], canonicalParryDir: 'L_OR_R', canonicalParryVec: DIR_VECTORS.L },
  'L->Center': { origin: 'L', travel: 'CENTER', enemyVec: DIR_VECTORS.R, canonicalParryDir: null, canonicalParryVec: null },
  'Both->Center': { origin: 'BOTH', travel: 'CENTER', enemyVec: [0, 0], canonicalParryDir: null, canonicalParryVec: null },
});

function swing({
  hitIndex,
  name,
  telegraph,
  attackCategory,
  trajectory,
  windupMs,
  validDodges,
  blockBehavior = 'BLOCKABLE',
  baseSwingShieldDrain = 1,
  parryable = true,
  isChop = false,
  clashChanceOnParry = 0.0,
  abortsChainOnParry = false,
  triggersBlockBreak = false,
  spawnsStabSocket = null,
}) {
  const trajInfo = TRAJECTORY_VECTORS[trajectory];
  if (!trajInfo) {
    throw new Error(`Invalid trajectory "${trajectory}" in swing "${name}"`);
  }
  return Object.freeze({
    hitIndex,
    name,
    telegraph,
    attackCategory,
    trajectory,
    swingOriginDir: trajInfo.origin,
    swingTravelDir: trajInfo.travel,
    enemyVector2D: trajInfo.enemyVec,
    canonicalParryDir: parryable ? trajInfo.canonicalParryDir : null,
    canonicalParryVector2D: parryable ? trajInfo.canonicalParryVec : null,
    windupMs,
    windupDurationSec: windupMs / 1000,
    scratchable: windupMs >= 650,
    parryable: Boolean(parryable),
    isChop: Boolean(isChop),
    clashChanceOnParry: parryable ? clashChanceOnParry : 0.0,
    blockBehavior,
    baseSwingShieldDrain: blockBehavior === 'BLOCKABLE' ? baseSwingShieldDrain : 0,
    validDodges: Object.freeze([...validDodges]),
    abortsChainOnParry: Boolean(abortsChainOnParry),
    triggersBlockBreakOnFinal: Boolean(triggersBlockBreak),
    spawnsStabSocket,
  });
}

/**
 * Human Visual-Motor Fairness Floors (`QUALITY_BENCHMARK_RUBRIC.md` Pillar B & `iter_01_speed_and_human_feel.md`):
 * Guarantees every Titan strike stays genuinely readable above the 310ms human choice-reaction + gesture floor
 * (`>= 480ms` lead light / `>= 450ms` mid-flurry -> `>= 480ms` total impact, `>= 680ms` unparryable/unblockable/medium,
 * `>= 820ms` heavy windup -> `>= 900ms` total impact) even on Archarin (`1.38x`), Ealoseum (`1.35x`), and `<35% HP` Rage.
 */
export const HUMAN_WINDUP_FLOORS_SEC = Object.freeze({
  LEAD_LIGHT: 0.48,
  CHAIN_LIGHT: 0.45,
  MEDIUM_HEAVY_SWING: 0.58,
  UNPARRYABLE_OR_GUARD_CRUSH: 0.68,
  HEAVY_SLAM: 0.82,
});

export function compressTitanSpeedScalar(rawSpeedScalar = 1.0) {
  if (!Number.isFinite(rawSpeedScalar) || rawSpeedScalar <= 1.12) {
    return Math.max(0.35, rawSpeedScalar || 1.0);
  }
  return 1.12 + Math.min(0.26, (rawSpeedScalar - 1.12) * 0.55);
}

export function computeHumanFairWindupSec(rawStrike, animSpeed = 1.0, isLeadStrike = false) {
  const baseSec = rawStrike?.windupDurationSec ?? (rawStrike?.windupMs ? rawStrike.windupMs / 1000 : 0.55);
  const effSpeed = compressTitanSpeedScalar(animSpeed);
  const rawScaled = baseSec / effSpeed;

  // Preserve Ice Slow (`effSpeed < 1.0`) full dilation while clamping high-speed compression to human-reactable floors
  const parryable = rawStrike?.parryable !== false;
  const unblockable = rawStrike?.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
  const cat = String(rawStrike?.attackCategory || 'WEAPON_LIGHT');
  const isHeavyFinisher =
    cat === 'WEAPON_HEAVY' &&
    (baseSec >= 0.64 ||
      Boolean(rawStrike?.triggersBlockBreakOnFinal) ||
      Boolean(rawStrike?.triggersBreakOnDefense?.parry) ||
      Boolean(rawStrike?.isHeavyOvercommit) ||
      Boolean(rawStrike?.isHeavySlam));

  let floorSec = isLeadStrike
    ? HUMAN_WINDUP_FLOORS_SEC.LEAD_LIGHT
    : HUMAN_WINDUP_FLOORS_SEC.CHAIN_LIGHT;

  if (isHeavyFinisher) {
    floorSec = Math.max(floorSec, HUMAN_WINDUP_FLOORS_SEC.HEAVY_SLAM);
  } else if (!parryable || unblockable) {
    floorSec = Math.max(floorSec, HUMAN_WINDUP_FLOORS_SEC.UNPARRYABLE_OR_GUARD_CRUSH);
  } else if (cat === 'WEAPON_HEAVY') {
    floorSec = Math.max(floorSec, HUMAN_WINDUP_FLOORS_SEC.MEDIUM_HEAVY_SWING);
  }

  return Math.max(floorSec, rawScaled);
}

/**
 * All 16 Canonical Frame-Timed IB1 Enemy & Boss Attack Chains (`A1–A3`, `B1–B3`, `C1–C2`, `D1–D3`, `E1–E2`, `GK-1..GK-3`)
 */
export const ATTACK_CHAINS = Object.freeze({
  // ==================== RIG_A_KNIGHT CHAINS ====================
  A1: Object.freeze({
    id: 'A1',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Standard Knight Cross-Combo',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Forehand Diagonal Cut',
        telegraph: 'Steps right foot forward, raises sword over enemy right shoulder (screen-left)',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UL->DR',
        windupMs: 580,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Backhand Horizontal Return',
        telegraph: 'Twists hips immediately from low-right into flat backhand sweep',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 520,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Delayed Overhead Chop',
        telegraph: 'Two-step hop, raises sword high above head with brief hang-time pause',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 920,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.25,
        triggersBlockBreak: true,
        spawnsStabSocket: 'chest',
      }),
    ]),
  }),

  A2: Object.freeze({
    id: 'A2',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Shield-Jab & Kick Mixup',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Quick Low Rising Cut',
        telegraph: 'Dips sword toward left knee (screen-right), flicks upward',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'DR->UL',
        windupMs: 540,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Roundhouse Side Kick',
        telegraph: 'Pivots on lead leg, swings armored boot from screen-left into ribs',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'L->R',
        windupMs: 720,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 3,
        name: 'Spinning Backhand Slash',
        telegraph: 'Carries kick momentum into full 360° clockwise sword spin',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 560,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Lunging Shield Rim Bash',
        telegraph: 'Tucks head behind shield, charges straight down center line with red glint',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
        spawnsStabSocket: 'left_shoulder',
      }),
    ]),
  }),

  A3: Object.freeze({
    id: 'A3',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Triple-Slash Stepback Flurry',
    isFuryStepback: true,
    stepbackMs: 380,
    stepbackDescription: 'Agile back-hop out of range, twirls blade twice (player slashes whiff "Missed!")',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Dash-In Left Slash',
        telegraph: 'Explosive sprint slash from screen-left (parrying Hit 1 aborts Hits 2-4!)',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 540,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
        abortsChainOnParry: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Rapid Right Slash',
        telegraph: 'Instant wrist-snap slash from screen-right',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 490,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Double-Right Feint Slash',
        telegraph: 'Micro-hitch spin back to screen-right, slashes R->L a second time',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UR->DL',
        windupMs: 520,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Jumping Plunge Cleave',
        telegraph: 'Leaps into air, slams glowing blade straight down',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 900,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.25,
        triggersBlockBreak: true,
        spawnsStabSocket: 'head',
      }),
    ]),
  }),

  // ==================== RIG_B_BRUTE CHAINS ====================
  B1: Object.freeze({
    id: 'B1',
    rigClass: 'RIG_B_BRUTE',
    name: "Guardian's Crushing 3-Piece",
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Wide Haymaker Cleave',
        telegraph: 'Roars, pulls blade far behind right hip (screen-left), lumbers into wide sweep',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 760,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Tower Shield Charge Bash',
        telegraph: 'Drops shoulder behind heavy shield, stomps forward down center',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 3,
        name: "Executioner's Overhead Split",
        telegraph: 'Raises glowing elemental sword high overhead, slams ground',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 960,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.30,
        triggersBlockBreak: true,
        spawnsStabSocket: 'stomach',
      }),
    ]),
  }),

  B2: Object.freeze({
    id: 'B2',
    rigClass: 'RIG_B_BRUTE',
    name: "Paladin's Elemental Tempest",
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'High Right-to-Left Chop',
        telegraph: 'Steps left, brings blade down diagonally from screen-right',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'UR->DL',
        windupMs: 700,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Rising Uppercut Rip',
        telegraph: 'Drags sword tip sparks across stone floor upward',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Down->Up',
        windupMs: 680,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Armored Boot Front Kick',
        telegraph: 'Heavy straight-leg Spartan kick to player shield/chest',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'Center',
        windupMs: 740,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Spinning Backhand Cleave',
        telegraph: 'Spins 360° off kick landing into horizontal sweep from screen-left',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 680,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Delayed Lunging Impale Thrust',
        telegraph: 'Coils blade back at waist with elemental flare, lunges straight forward',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Center',
        windupMs: 940,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.30,
        triggersBlockBreak: true,
        spawnsStabSocket: 'chest',
      }),
    ]),
  }),

  B3: Object.freeze({
    id: 'B3',
    rigClass: 'RIG_B_BRUTE',
    name: 'Berserker Fury Stampede',
    isFuryStepback: true,
    stepbackMs: 450,
    stepbackDescription: 'Steps back, slams sword flat against shield twice (CLANG-CLANG!)',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Shield-First Bull Rush',
        telegraph: 'Sprints in with shield bash (must Dodge!)',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 2,
        name: 'Fast Left Cleave',
        telegraph: 'Immediate follow-up slash from screen-left',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 620,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Fast Right Cleave',
        telegraph: 'Immediate return slash from screen-right',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'R->L',
        windupMs: 620,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Gauntlet Backhand Punch',
        telegraph: 'Swings shield-arm fist across player head from screen-right',
        attackCategory: 'BODY_PUNCH_SWEEP',
        trajectory: 'R->L',
        windupMs: 720,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 5,
        name: 'Leaping Volcanic Slam',
        telegraph: 'Huge jump cleave with full elemental explosion on impact',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 940,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        triggersBlockBreak: true,
        spawnsStabSocket: 'right_rib',
      }),
    ]),
  }),

  // ==================== RIG_C_DUAL CHAINS ====================
  C1: Object.freeze({
    id: 'C1',
    rigClass: 'RIG_C_DUAL',
    name: 'Scissor Flurry',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Lead Right-Hand Slash',
        telegraph: 'Crosses arms over chest, snaps screen-left blade diagonally down',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UL->DR',
        windupMs: 540,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Off-Hand Follow Slash',
        telegraph: 'Immediately trails second blade along opposite diagonal',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UR->DL',
        windupMs: 480,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Low Horizontal Twin-Sweep',
        telegraph: 'Crouches low, sweeps blade left-to-right at waist/thigh height',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 500,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Spinning Reverse Slash',
        telegraph: 'Pirouettes 360° into fast right-to-left neck slash',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 500,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Twin X-Scissor Chop',
        telegraph: 'Raises BOTH blades overhead in an X, slams straight down together',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 900,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.25,
        triggersBlockBreak: true,
        spawnsStabSocket: 'chest',
      }),
    ]),
  }),

  C2: Object.freeze({
    id: 'C2',
    rigClass: 'RIG_C_DUAL',
    name: "Jester's Owl-Spin & Acrobatics",
    isFuryStepback: true,
    stepbackMs: 420,
    headSpinYawDeg: 180,
    stepbackDescription: 'Backflips away; head spins 180° to angry demon face with eerie giggle',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Cartwheel Slash Left',
        telegraph: 'Cartwheels forward, scooping upward from lower screen-left',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'DL->UR',
        windupMs: 540,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Cartwheel Slash Right',
        telegraph: 'Lands and whips off-hand blade from upper screen-right',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UR->DL',
        windupMs: 490,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Spinning Sweep Kick',
        telegraph: 'Drops low on one hand, sweeps legs R->L (unparryable trap!)',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'R->L',
        windupMs: 720,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Delayed Fake-Out Slash',
        telegraph: 'Freezes mid-pose for 250ms head-twitch, then snaps fast horizontal cut',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 600,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Handspring Flip Kick',
        telegraph: 'Leaps straight up and drives both boots into chest',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'Center',
        windupMs: 760,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 6,
        name: 'Falling Corkscrew Twin-Slam',
        telegraph: 'Somersaults down with both blades pointed vertically',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 920,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.25,
        triggersBlockBreak: true,
        spawnsStabSocket: 'head',
      }),
    ]),
  }),

  // ==================== RIG_D_GIANT CHAINS (WITH 1ST & 2ND DISARM STAGES) ====================
  D1: Object.freeze({
    id: 'D1',
    rigClass: 'RIG_D_GIANT',
    name: "Giant's 1H Club/Axe Rampage",
    isFuryStepback: false,
    stepbackMs: 0,
    disarmStage: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Earth-Shaking Foot Stomp',
        telegraph: 'Lifts colossal right boot (screen-left) high, slams ground with dust shockwave',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'L->Center',
        windupMs: 760,
        validDodges: ['RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 2,
        name: 'Wide Club/Axe Golf-Swing',
        telegraph: 'Drags weapon along ground on screen-left, rips upward diagonally',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'DL->UR',
        windupMs: 780,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Left-Fist Backhand Swat',
        telegraph: 'Swings massive free left hand from screen-right like swatting a fly',
        attackCategory: 'BODY_PUNCH_SWEEP',
        trajectory: 'R->L',
        windupMs: 720,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Two-Handed Overhead Crater Slam',
        telegraph: 'Grips weapon with both hands, roars, slams straight down',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 960,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        spawnsStabSocket: 'left_knee',
      }),
    ]),
  }),

  D2: Object.freeze({
    id: 'D2',
    rigClass: 'RIG_D_GIANT',
    name: "Pillar / Tree-Trunk 'Bash and Slam' Stepback",
    isFuryStepback: true,
    stepbackMs: 500,
    disarmStage: 1,
    stepbackDescription: 'Stomps backward, plants stone pillar/trunk vertically with deafening thud',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Battering-Ram Horizontal Sweep',
        telegraph: 'Swings entire tree trunk/pillar horizontally across whole arena R->L',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'R->L',
        windupMs: 800,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Reverse Trunk Sweep',
        telegraph: 'Reverses momentum into massive L->R sweep',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 780,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Crushing Left-Hook Punch',
        telegraph: 'Releases one hand from pillar to throw sudden heavy punch from screen-right',
        attackCategory: 'BODY_PUNCH_SWEEP',
        trajectory: 'R->L',
        windupMs: 720,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Pillar Caber Slam',
        telegraph: 'Heaves pillar overhead and slams straight down onto player',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 960,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        spawnsStabSocket: 'stomach',
      }),
    ]),
  }),

  D3: Object.freeze({
    id: 'D3',
    rigClass: 'RIG_D_GIANT',
    name: 'Enraged Bare-Handed Brawler / Grab',
    isFuryStepback: false,
    stepbackMs: 0,
    disarmStage: 2,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Center Gut-Punch Haymaker',
        telegraph: 'Massive fist chambered center-mass (tracks side leans — must Shield Block!)',
        attackCategory: 'BODY_PUNCH_SWEEP',
        trajectory: 'Center',
        windupMs: 740,
        validDodges: [], // Undodgeable tracking punch — must Block!
        blockBehavior: 'BLOCKABLE',
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 2,
        name: 'Double-Arm Wide Clap',
        telegraph: 'Slams both colossal palms inward from left & right simultaneously (must Block!)',
        attackCategory: 'BODY_PUNCH_SWEEP',
        trajectory: 'Both->Center',
        windupMs: 760,
        validDodges: [], // Undodgeable wide clap — must Block!
        blockBehavior: 'BLOCKABLE',
        baseSwingShieldDrain: 3,
        parryable: false,
      }),
      swing({
        hitIndex: 3,
        name: 'Two-Handed Bear-Grab / Ground Pound',
        telegraph: 'Lunges straight down center to grab/crush player into stone',
        attackCategory: 'GRAB_BITE',
        trajectory: 'Center',
        windupMs: 940,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
        spawnsStabSocket: 'head',
      }),
    ]),
  }),

  // ==================== RIG_E_MECH CHAINS ====================
  E1: Object.freeze({
    id: 'E1',
    rigClass: 'RIG_E_MECH',
    name: 'Dynamo Overload Sequence',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Gear-Wind Horizontal Smash',
        telegraph: 'Torso rotates 90° with loud ratcheting click, whips Kraken/Kludd L->R',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 740,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Integrated Forearm Plate Ram',
        telegraph: 'Steam vents from left shoulder; slams iron shield-plate straight ahead',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 3,
        name: 'Piston Uppercut Smash',
        telegraph: 'Crouches hydraulics, fires club straight up from floor with electric arc',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Down->Up',
        windupMs: 700,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Tesla Ground-Discharge Slam',
        telegraph: 'Spins dynamo core overhead, slams floor creating shockwave',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 960,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.30,
        spawnsStabSocket: 'chest',
      }),
    ]),
  }),

  E2: Object.freeze({
    id: 'E2',
    rigClass: 'RIG_E_MECH',
    name: 'Zero-Mech Servo Overdrive',
    isFuryStepback: true,
    stepbackMs: 400,
    turretSpinYawDeg: 360,
    stepbackDescription: 'Booster vents hiss white steam as Zero Mech glides back into combat stance',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Jet-Assisted Diagonal Cut',
        telegraph: 'Boosts forward, slashing X-SC2 ceramic blade UR->DL',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'UR->DL',
        windupMs: 640,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Servo Spin Back-Slash',
        telegraph: 'Full 360° waist-turret rotation slashing L->R without footwork',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'L->R',
        windupMs: 620,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 3,
        name: 'X-Shield Inertial Slam',
        telegraph: 'Slams Tempest/X-Shield edge forward with concussive wave',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Cross-Cut Ceramic Sweep',
        telegraph: 'Rapid follow-up horizontal cut R->L',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'R->L',
        windupMs: 620,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: true,
        isChop: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Reactor Overhead Execution',
        telegraph: 'Red visor flare + twin-hand overhead X-SC2 guillotine chop',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 940,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        triggersBlockBreak: true,
        spawnsStabSocket: 'head',
      }),
    ]),
  }),

  // ==================== RAIDRIAR (GOD KING) EXCLUSIVE CHAINS ====================
  'GK-1': Object.freeze({
    id: 'GK-1',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Royal Execution',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Fast Royal Forehand',
        telegraph: 'Raidriar snaps The Infinity Blade high-left into diagonal cut',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UL->DR',
        windupMs: 560,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Imperial Backhand Slash',
        telegraph: 'Immediate fluid return sweep R->L',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 510,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Sunstorm Shield Bash',
        telegraph: 'Drives golden Sunstorm shield straight into player guard',
        attackCategory: 'SHIELD_BASH',
        trajectory: 'Center',
        windupMs: 780,
        validDodges: ['LEFT', 'RIGHT'],
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        parryable: false,
      }),
      swing({
        hitIndex: 4,
        name: 'Delayed Overhead Infinity Slam',
        telegraph: 'Elevates glowing blue-arc Infinity Blade overhead, cleaves downward',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 940,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.30,
        triggersBlockBreak: true,
        spawnsStabSocket: 'chest',
      }),
    ]),
  }),

  'GK-2': Object.freeze({
    id: 'GK-2',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Imperial Kick-Spin',
    isFuryStepback: false,
    stepbackMs: 0,
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Low Rising Infinity Cut',
        telegraph: 'Scoops Infinity Blade low-right to high-left',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'DR->UL',
        windupMs: 550,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Spinning Jumping Kick',
        telegraph: 'Leaps into spinning martial-arts kick from screen-left',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'L->R',
        windupMs: 720,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 3,
        name: 'Spin Follow Slash',
        telegraph: 'Continues spin into fast horizontal Infinity Blade cut L->R',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 500,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Horizontal Rip Return',
        telegraph: 'Snaps blade back R->L',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 500,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Lunging Center Impale Thrust',
        telegraph: 'Coils Infinity Blade at hip and lunges straight down center',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Center',
        windupMs: 900,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        triggersBlockBreak: true,
        spawnsStabSocket: 'right_rib',
      }),
    ]),
  }),

  'GK-3': Object.freeze({
    id: 'GK-3',
    rigClass: 'RIG_A_KNIGHT',
    name: 'Phase 2 "Infinity Flurry"',
    isFuryStepback: true,
    stepbackMs: 350,
    stepbackDescription: 'Raidriar flourishes The Infinity Blade in a glowing cyan arc as he steps back',
    strikes: Object.freeze([
      swing({
        hitIndex: 1,
        name: 'Dash Slash Left-to-Right',
        telegraph: 'Blistering dash slash from screen-left (aborts flurry on Lv 50 parry; requires 2 parries at Lv 100+)',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L->R',
        windupMs: 540,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
        abortsChainOnParry: true,
      }),
      swing({
        hitIndex: 2,
        name: 'Rapid Return Right-to-Left',
        telegraph: 'Rapid return slash R->L',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R->L',
        windupMs: 480,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 3,
        name: 'Rapid Cross Down-Right',
        telegraph: 'Diagonal slash UL->DR',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UL->DR',
        windupMs: 480,
        validDodges: ['LEFT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 4,
        name: 'Rapid Cross Down-Left',
        telegraph: 'Diagonal slash UR->DL',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UR->DL',
        windupMs: 490,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 1,
        parryable: true,
      }),
      swing({
        hitIndex: 5,
        name: 'Punishing Roundhouse Kick',
        telegraph: 'Unparryable roundhouse kick R->L to punish parry-mashing',
        attackCategory: 'BODY_KICK_STOMP',
        trajectory: 'R->L',
        windupMs: 720,
        validDodges: ['RIGHT'],
        baseSwingShieldDrain: 2,
        parryable: false,
      }),
      swing({
        hitIndex: 6,
        name: 'Leaping Two-Handed Infinity Cleave',
        telegraph: 'Soars into air and cleaves The Infinity Blade straight down',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up->Down',
        windupMs: 960,
        validDodges: ['LEFT', 'RIGHT'],
        baseSwingShieldDrain: 3,
        parryable: true,
        isChop: true,
        clashChanceOnParry: 0.35,
        triggersBlockBreak: true,
        spawnsStabSocket: 'head',
      }),
    ]),
  }),
});

export const AI_STATES = Object.freeze({
  INTRO_TAUNT: 'INTRO_TAUNT',
  NEUTRAL_GUARD: 'NEUTRAL_GUARD',
  STEPBACK_RETREAT: 'STEPBACK_RETREAT',
  WINDUP_TELEGRAPH: 'WINDUP_TELEGRAPH',
  ACTIVE_STRIKE: 'ACTIVE_STRIKE',
  DIZZY_BREAK: 'DIZZY_BREAK',
  GIANT_DISARM_TRANSITION: 'GIANT_DISARM_TRANSITION',
  MID_FIGHT_DISARM_CHOICE: 'MID_FIGHT_DISARM_CHOICE',
  PROLOGUE_SCRIPTED_EXECUTION: 'PROLOGUE_SCRIPTED_EXECUTION',
  FINISHING_BONUS: 'FINISHING_BONUS',
  DEFEATED: 'DEFEATED',
  DARK_ENDING_JOINED: 'DARK_ENDING_JOINED',
});

export const BREAK_SPECS = Object.freeze({
  BLOCK_BREAK: { type: 'BLOCK_BREAK', banner: 'Block Break!', baseDurationSec: 1.35, fastBossDurationSec: 1.15, maxHits: 3 },
  DODGE_BREAK: { type: 'DODGE_BREAK', banner: 'Dodge Break!!', baseDurationSec: 1.85, heavySlamDurationSec: 2.15, maxHits: 4, heavyMaxHits: 5 },
  PARRY_BREAK: { type: 'PARRY_BREAK', banner: 'Parry Break!!', baseDurationSec: 2.35, maxHits: 5 },
  HEAVY_PARRY_BREAK: { type: 'PARRY_BREAK', banner: 'Parry Break!!', baseDurationSec: 2.95, maxHits: 7 },
  STAB_STUN: { type: 'STAB_STUN', banner: 'Stab!', baseDurationSec: 2.40, maxHits: 5 },
  CLASH_WIN: { type: 'CLASH_WIN', banner: 'Clash Won!', baseDurationSec: 2.65, maxHits: 6 },
  MAGIC_STUN: { type: 'MAGIC_STUN', banner: 'Magic Stun!', baseDurationSec: 2.60, maxHits: 5 },
  SUPER_DIZZY: { type: 'SUPER_DIZZY', banner: 'Super Break!!', baseDurationSec: 2.50, maxHits: 5 },
});

function normalize2D(vec) {
  if (!Array.isArray(vec) || vec.length < 2) return [0, 0];
  const len = Math.hypot(vec[0], vec[1]);
  if (len < 1e-6) return [0, 0];
  return [vec[0] / len, vec[1] / len];
}

function normEl(el) {
  return el ? String(el).trim().toLowerCase() : '';
}

function hasElementCI(list, target) {
  const key = normEl(target);
  if (!key || !Array.isArray(list)) return false;
  return list.some((item) => normEl(item) === key);
}

/**
 * Evaluates IB1 blade-plane parry alignment (`|dot(U_player, U_enemy)| >= cos(45°)`).
 * For Center thrusts (`enemyVector2D == [0,0]`), horizontal left/right deflection swipes succeed.
 */
export function isParryAngleValid(swingSpec, playerSwipeVector2D, { strictOpposingOnly = false } = {}) {
  if (!swingSpec?.parryable) return false;
  const uPlayer = normalize2D(playerSwipeVector2D);
  if (uPlayer[0] === 0 && uPlayer[1] === 0) return false;

  if (swingSpec.trajectory === 'Center') {
    return Math.abs(uPlayer[0]) >= PARRY_COS_THRESHOLD;
  }
  const uEnemy = normalize2D(swingSpec.enemyVector2D);
  const dot = uPlayer[0] * uEnemy[0] + uPlayer[1] * uEnemy[1];
  if (strictOpposingOnly) {
    return dot <= -PARRY_COS_THRESHOLD;
  }
  return Math.abs(dot) >= PARRY_COS_THRESHOLD;
}

/**
 * Deterministic 60 Hz Enemy AI & Boss Encounter Controller
 */
export class EnemyAIController {
  constructor(titanOrId, options = {}) {
    this.titan = typeof titanOrId === 'string' ? getTitanById(titanOrId) : titanOrId;
    this.rig = RIG_CLASSES[this.titan.rigClass];
    this.bloodline = options.bloodline ?? 1;
    this.ngPlusCycle = options.ngPlusCycle ?? 0;
    this.godKingKills = options.godKingKills ?? 0;
    this.isPrologueTutorial = Boolean(options.isPrologueTutorial);
    this.seed = options.seed ?? 1;
    this.rng = createSeededRng(hashStringSeed(`ai:${this.titan.id}:${this.bloodline}:${this.seed}`));

    this.stats = options.precomputedStats ?? computeEnemyStats(this.titan, {
      level: options.level ?? null,
      bloodline: this.bloodline,
      encounterIndex: options.encounterIndex ?? 1,
      godKingKills: this.godKingKills,
      ngPlusCycle: this.ngPlusCycle,
      isPrologueTutorial: this.isPrologueTutorial,
      playerStats: options.playerStats ?? null,
      seed: this.seed,
    });

    this.hp = this.stats.maxHp;
    this.maxHp = this.stats.maxHp;
    this.state = AI_STATES.INTRO_TAUNT;
    this.stateTimerSec = options.introDurationSec ?? 0.60;
    this.openingSlashWindowSec = 0.45;
    this.aiCooldownSec = 0.55;

    // Chain & Strike tracking
    this.normalChains = [...this.titan.combatProfile.normalChains];
    this.furyChains = [...this.titan.combatProfile.furyChains];
    this.activeChain = null;
    this.strikeIndex = 0;
    this.parriesInCurrentChain = 0;
    this.scratchedCurrentStrike = false;

    // Special Boss & Rig states
    this.disarmCount = 0;
    this.currentWeaponId = this.titan.equipment.weaponId;
    this.isEnraged = false;
    this.raidriarPhase = 1;
    this.midFightDisarmTriggered = false;
    this.prologuePlayerHitsLanded = 0;
    this.ealoseumDetectedShieldTurtle = false;

    // Status & Break tracking
    this.iceSlowRemainingSec = 0;
    this.breakInfo = null;
    this.breakTimerSec = 0;
    this.breakHitsLanded = 0;
    this.breakMaxHits = 0;
    this.activeStabPrompt = null;
    this.superSlowMoRemainingSec = 0;
    this.finishingHitsLanded = 0;
  }

  get lowHpRageThreshold() {
    return this.titan.combatProfile.lowHpRageThreshold ?? 0.35;
  }

  get isMechOverdrive() {
    return Boolean(this.rig?.id === 'RIG_E_MECH' && this.isEnraged);
  }

  /**
   * Computes current playback speed scalar incorporating Bloodline, Low-HP Rage, Raidriar Phase 2, and Ice Slow.
   */
  getEffectiveSpeedScalar() {
    const blEff = this.bloodline < 0 ? Math.abs(this.bloodline) + 6 : Math.max(1, this.bloodline);
    const bloodlineScalar = Math.min(1.42, 1.00 + 0.035 * (blEff - 1));
    let speed = this.stats.speedScalar * bloodlineScalar;

    if (this.raidriarPhase === 2) {
      speed *= 1.20;
    } else if (this.isEnraged) {
      speed *= 1.15;
    }
    speed = Math.min(1.55, speed);

    if (this.iceSlowRemainingSec > 0) {
      speed *= 0.65;
    }
    return speed;
  }

  getCurrentSwing() {
    if (!this.activeChain) return null;
    return this.activeChain.strikes[this.strikeIndex] ?? null;
  }

  getActiveParryWindowSec() {
    const isFastBoss = this.titan.id === 'titan_07' || this.titan.id === 'titan_21' || this.titan.id === 'titan_08';
    return {
      leadSec: isFastBoss ? 0.20 : 0.24,
      graceSec: 0.03,
    };
  }

  _checkRageAndPhaseTransitions() {
    if (this.hp <= 0) return;
    const hpRatio = this.hp / this.maxHp;

    // Raidriar 33% HP Mid-Fight Disarm Cutscene / Phase 2 Enrage
    if (this.titan.id === 'titan_07' && !this.midFightDisarmTriggered && hpRatio <= 0.33) {
      this.midFightDisarmTriggered = true;
      this.activeChain = null;
      this.activeStabPrompt = null;
      if (this.stats.offersJoinChoiceAtDisarm) {
        this.state = AI_STATES.MID_FIGHT_DISARM_CHOICE;
        this.stateTimerSec = 8.0; // 8s diegetic choice timer
        return;
      }
      this._enterRaidriarPhase2();
      return;
    }

    if (!this.isEnraged && hpRatio <= this.lowHpRageThreshold) {
      this.isEnraged = true;
    }
  }

  _enterRaidriarPhase2() {
    this.raidriarPhase = 2;
    this.isEnraged = true;
    this.state = AI_STATES.NEUTRAL_GUARD;
    this.aiCooldownSec = 0.25;
  }

  /**
   * Diegetic `NODE_11` Raidriar `<=33% HP` Choice Handlers
   */
  chooseJoinGodKing() {
    if (this.state !== AI_STATES.MID_FIGHT_DISARM_CHOICE) {
      return { accepted: false };
    }
    this.state = AI_STATES.DARK_ENDING_JOINED;
    return { accepted: true, ending: 'ENDING_A_JOINED_GOD_KING' };
  }

  chooseReclaimSword() {
    if (this.state !== AI_STATES.MID_FIGHT_DISARM_CHOICE) {
      return { accepted: false };
    }
    this._enterRaidriarPhase2();
    return { accepted: true, phase: 2, unlockedFuryChain: 'GK-3' };
  }

  /**
   * Selects next normal or Fury/Stepback attack chain using AI heuristics.
   */
  selectNextChain() {
    let furyProb = 0.20;
    if (this.raidriarPhase === 2 || (this.titan.id === 'titan_28' && this.isEnraged)) {
      furyProb = 0.75;
    } else if (this.isEnraged) {
      furyProb = 0.60;
    } else if (this.titan.id === 'titan_18' && this.ealoseumDetectedShieldTurtle) {
      // Ealoseum shield-bleed pressure AI
      furyProb = 0.65;
    }

    const useFury = this.furyChains.length > 0 && this.rng() < furyProb;
    const pool = useFury ? this.furyChains : this.normalChains;
    const chainId = pool[Math.floor(this.rng() * pool.length)];
    const chain = ATTACK_CHAINS[chainId];

    this.activeChain = chain;
    this.strikeIndex = 0;
    this.parriesInCurrentChain = 0;
    this.scratchedCurrentStrike = false;

    if (chain.isFuryStepback && chain.stepbackMs > 0) {
      this.state = AI_STATES.STEPBACK_RETREAT;
      this.stateTimerSec = (chain.stepbackMs / 1000) / this.getEffectiveSpeedScalar();
    } else {
      this._beginStrikeWindup(0);
    }
    return chain;
  }

  _beginStrikeWindup(index) {
    this.strikeIndex = index;
    this.scratchedCurrentStrike = false;
    const strike = this.activeChain.strikes[index];
    const scaledWindupSec = computeHumanFairWindupSec(
      strike,
      this.getEffectiveSpeedScalar(),
      index === 0
    );
    this.currentStrikeTotalWindupSec = scaledWindupSec;
    this.state = AI_STATES.WINDUP_TELEGRAPH;
    this.stateTimerSec = scaledWindupSec;
  }

  _advanceChainOrReset() {
    if (!this.activeChain) {
      this._enterNeutralGuard();
      return;
    }
    const nextIdx = this.strikeIndex + 1;
    if (nextIdx < this.activeChain.strikes.length) {
      this._beginStrikeWindup(nextIdx);
    } else {
      this._enterNeutralGuard();
    }
  }

  _enterNeutralGuard(customCooldownSec = null) {
    this.activeChain = null;
    this.strikeIndex = 0;
    this.parriesInCurrentChain = 0;
    this.activeStabPrompt = null;
    this.state = AI_STATES.NEUTRAL_GUARD;
    this.openingSlashWindowSec = 0;
    const defaultIdle = this.isEnraged || this.raidriarPhase === 2 ? 0.25 : 0.65;
    this.aiCooldownSec = customCooldownSec ?? defaultIdle;
  }

  _enterBreakWindow(breakSpec, { customDurationSec = null, customMaxHits = null, spawnStabSocket = null, triggersGiantDisarm = false } = {}) {
    this.activeChain = null;
    this.state = AI_STATES.DIZZY_BREAK;
    this.breakInfo = breakSpec;
    this.breakTimerSec = customDurationSec ?? breakSpec.baseDurationSec;
    this.breakHitsLanded = 0;
    this.breakMaxHits = customMaxHits ?? breakSpec.maxHits;

    if (spawnStabSocket && STAB_SOCKETS[spawnStabSocket]) {
      this.activeStabPrompt = {
        socketName: spawnStabSocket,
        ...STAB_SOCKETS[spawnStabSocket],
        lifetimeRemainingSec: 0.80,
      };
    } else {
      this.activeStabPrompt = null;
    }

    let disarmEvent = null;
    if (triggersGiantDisarm && this.stats.disarmable && this.disarmCount < this.stats.maxDisarms) {
      disarmEvent = this._applyGiantDisarm();
    }
    return disarmEvent;
  }

  /**
   * 1st & 2nd `RIG_D_GIANT` Weapon Disarm State Transition (`D1 -> D2 -> D3`)
   */
  _applyGiantDisarm() {
    this.disarmCount += 1;
    const previousWeapon = this.currentWeaponId;
    if (this.disarmCount === 1) {
      this.currentWeaponId = this.titan.equipment.disarmBackupWeapons[0] ?? 'prop_tree_trunk';
      this.normalChains = ['D2'];
      this.furyChains = ['D2'];
      return {
        disarmStage: 1,
        droppedWeaponId: previousWeapon,
        equippedBackupWeaponId: this.currentWeaponId,
        newChains: ['D2'],
      };
    }
    this.currentWeaponId = 'bare_fists';
    this.normalChains = ['D3'];
    this.furyChains = ['D3'];
    return {
      disarmStage: 2,
      droppedWeaponId: previousWeapon,
      equippedBackupWeaponId: 'bare_fists',
      newChains: ['D3'],
    };
  }

  /**
   * Deterministic 60 Hz simulation step (`dt` in seconds).
   */
  update(dt) {
    const events = [];
    if (dt <= 0) return events;

    if (this.iceSlowRemainingSec > 0) {
      this.iceSlowRemainingSec = Math.max(0, this.iceSlowRemainingSec - dt);
    }

    if (this.activeStabPrompt) {
      this.activeStabPrompt.lifetimeRemainingSec -= dt;
      if (this.activeStabPrompt.lifetimeRemainingSec <= 0) {
        this.activeStabPrompt = null;
      }
    }

    switch (this.state) {
      case AI_STATES.INTRO_TAUNT: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          this.state = AI_STATES.NEUTRAL_GUARD;
          this.openingSlashWindowSec = 0.45;
          this.aiCooldownSec = 0.55;
          events.push({ type: 'ENTER_NEUTRAL_GUARD', openingSlashWindowSec: 0.45 });
        }
        break;
      }

      case AI_STATES.NEUTRAL_GUARD: {
        if (this.openingSlashWindowSec > 0) {
          this.openingSlashWindowSec = Math.max(0, this.openingSlashWindowSec - dt);
        }
        this.aiCooldownSec -= dt;
        if (this.aiCooldownSec <= 0) {
          const chain = this.selectNextChain();
          events.push({ type: 'CHAIN_STARTED', chainId: chain.id, state: this.state });
        }
        break;
      }

      case AI_STATES.STEPBACK_RETREAT: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          this._beginStrikeWindup(0);
          events.push({ type: 'STRIKE_WINDUP', chainId: this.activeChain.id, hitIndex: 1 });
        }
        break;
      }

      case AI_STATES.WINDUP_TELEGRAPH: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          this.state = AI_STATES.ACTIVE_STRIKE;
          this.stateTimerSec = 0.05; // 3-frame impact resolution window
          events.push({
            type: 'STRIKE_IMPACT_WINDOW',
            chainId: this.activeChain.id,
            swing: this.getCurrentSwing(),
          });
        }
        break;
      }

      case AI_STATES.ACTIVE_STRIKE: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          // Unanswered strike hits the player!
          const hitOutcome = this.resolveUnansweredHit();
          events.push({ type: 'PLAYER_HIT_UNDEFENDED', ...hitOutcome });
        }
        break;
      }

      case AI_STATES.DIZZY_BREAK: {
        if (this.superSlowMoRemainingSec > 0) {
          this.superSlowMoRemainingSec = Math.max(0, this.superSlowMoRemainingSec - dt);
          if (this.superSlowMoRemainingSec === 0) {
            // Transition from 1.80s Super slow-mo into 2.50s post-Super Dizzy Stars!
            this.breakInfo = BREAK_SPECS.SUPER_DIZZY;
            this.breakTimerSec = BREAK_SPECS.SUPER_DIZZY.baseDurationSec;
            this.breakHitsLanded = 0;
            this.breakMaxHits = BREAK_SPECS.SUPER_DIZZY.maxHits;
            events.push({ type: 'SUPER_DIZZY_STARS_STARTED', durationSec: this.breakTimerSec });
          }
          break;
        }
        this.breakTimerSec -= dt;
        if (this.breakTimerSec <= 0) {
          this._enterNeutralGuard();
          events.push({ type: 'BREAK_RECOVERED' });
        }
        break;
      }

      case AI_STATES.MID_FIGHT_DISARM_CHOICE: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          // Default to reclaiming sword if timer elapses without kneeling
          this.chooseReclaimSword();
          events.push({ type: 'RAIDRIAR_PHASE_2_AUTO_START' });
        }
        break;
      }

      case AI_STATES.FINISHING_BONUS: {
        this.stateTimerSec -= dt;
        if (this.stateTimerSec <= 0) {
          this.state = AI_STATES.DEFEATED;
          events.push({ type: 'ENEMY_COLLAPSED', finishingHitsLanded: this.finishingHitsLanded });
        }
        break;
      }

      default:
        break;
    }

    return events;
  }

  /**
   * Resolves an unanswered enemy strike landing cleanly on the player.
   */
  resolveUnansweredHit({ shieldResistances = [] } = {}) {
    const swingSpec = this.getCurrentSwing();
    if (!swingSpec) return { physicalDamage: 0, elementalDamage: 0, totalDamage: 0 };

    const physDmg = swingSpec.isChop ? this.stats.chopDmg : this.stats.slashDmg;
    let elemDmg = 0;
    let enemyHealed = 0;

    if ((swingSpec.isChop || this.activeChain?.isFuryStepback || this.titan.id === 'titan_08') && this.stats.elementalPortion > 0) {
      elemDmg = this.stats.elementalPortion;
      const primaryElem = this.stats.attackElements[0];
      if (primaryElem && hasElementCI(shieldResistances, primaryElem)) {
        // Passive 50% elemental reduction from matching resistant shield (`02` Sec 2)
        elemDmg = Math.floor(elemDmg * 0.50);
      }
      if (hasElementCI(this.stats.attackElements, 'drain') && !hasElementCI(shieldResistances, 'drain')) {
        enemyHealed = Math.round(elemDmg * (this.stats.drainHealRatio || 0.50));
        this.hp = Math.min(this.maxHp, this.hp + enemyHealed);
      }
    }

    const totalDamage = physDmg + elemDmg;
    this._advanceChainOrReset();
    return {
      swingName: swingSpec.name,
      physicalDamage: physDmg,
      elementalDamage: elemDmg,
      attackElements: [...this.stats.attackElements],
      enemyHealed,
      totalDamage,
    };
  }

  /**
   * Resolves Player Parry attempt against the current incoming strike.
   * `timeToImpactSec`: seconds remaining before impact (`<=0` up to `-0.03s` grace).
   */
  resolvePlayerParry(playerSwipeVector2D, timeToImpactSec = 0.10, {
    strictOpposingOnly = false,
    clashCooldownSec = 0,
    rng = null,
  } = {}) {
    const swingSpec = this.getCurrentSwing();
    if (!swingSpec || (this.state !== AI_STATES.WINDUP_TELEGRAPH && this.state !== AI_STATES.ACTIVE_STRIKE)) {
      return { outcome: 'INVALID_STATE' };
    }

    if (!swingSpec.parryable) {
      const hit = this.resolveUnansweredHit();
      return { outcome: 'UNPARRYABLE_HIT', reason: swingSpec.attackCategory, ...hit };
    }

    const { leadSec, graceSec } = this.getActiveParryWindowSec();
    if (timeToImpactSec > leadSec) {
      return { outcome: 'TOO_EARLY' };
    }
    if (timeToImpactSec < -graceSec) {
      const hit = this.resolveUnansweredHit();
      return { outcome: 'TOO_LATE_HIT', ...hit };
    }

    if (!isParryAngleValid(swingSpec, playerSwipeVector2D, { strictOpposingOnly })) {
      const hit = this.resolveUnansweredHit();
      return { outcome: 'WRONG_ANGLE_HIT', ...hit };
    }

    // Valid IB1 Single-Grade Parry!
    this.parriesInCurrentChain += 1;
    const rollFn = rng ?? this.rng;

    // Optional Blade Clash QTE check on heavy weapon swings (`25%-35%` roll when off cooldown)
    if (swingSpec.clashChanceOnParry > 0 && clashCooldownSec <= 0 && rollFn() < swingSpec.clashChanceOnParry) {
      this.activeChain = null;
      return {
        outcome: 'SWORD_CLASH_TRIGGERED',
        banner: 'TAP!',
        superMeterGain: 10,
        pushDecayRate: Math.min(0.68, Math.max(0.32, 0.32 + 0.004 * this.stats.level)),
      };
    }

    const isFinalStrike = this.strikeIndex === this.activeChain.strikes.length - 1;
    // Raidriar GK-3 at Lv 100+ requires 2 parries inside the flurry; Lv 50 aborts on Hit 1!
    const earlyAbortAllowed = swingSpec.abortsChainOnParry
      && !(this.activeChain.id === 'GK-3' && this.stats.level >= 100 && this.parriesInCurrentChain < 2);

    const triggersBreak = earlyAbortAllowed
      || isFinalStrike
      || this.parriesInCurrentChain >= this.stats.parriesRequired;

    if (triggersBreak) {
      const isHeavyOvercommit = swingSpec.isChop || this.titan.rigClass === 'RIG_D_GIANT' || this.titan.rigClass === 'RIG_E_MECH';
      const spec = isHeavyOvercommit ? BREAK_SPECS.HEAVY_PARRY_BREAK : BREAK_SPECS.PARRY_BREAK;
      const shouldSpawnStab = swingSpec.spawnsStabSocket ?? (rollFn() < 0.50 ? 'chest' : null);
      const disarmEvent = this._enterBreakWindow(spec, {
        spawnStabSocket: shouldSpawnStab,
        triggersGiantDisarm: true,
      });

      return {
        outcome: 'PARRY_BREAK',
        banner: spec.banner,
        breakDurationSec: this.breakTimerSec,
        maxBreakHits: this.breakMaxHits,
        superMeterGain: 10,
        stabPrompt: this.activeStabPrompt,
        giantDisarm: disarmEvent,
      };
    }

    // Multi-parry continuation: sparks + metallic ring + next strike in chain!
    this._advanceChainOrReset();
    return {
      outcome: 'PARRY_CONTINUE',
      banner: 'Parry!',
      superMeterGain: 10,
      parriesInChain: this.parriesInCurrentChain,
      nextSwing: this.getCurrentSwing(),
    };
  }

  /**
   * Resolves Player Left/Right Dodge against the current incoming strike.
   */
  resolvePlayerDodge(dodgeDirection) {
    const dir = String(dodgeDirection).toUpperCase();
    const swingSpec = this.getCurrentSwing();
    if (!swingSpec || (this.state !== AI_STATES.WINDUP_TELEGRAPH && this.state !== AI_STATES.ACTIVE_STRIKE)) {
      return { outcome: 'INVALID_STATE' };
    }

    if (!swingSpec.validDodges.includes(dir)) {
      const hit = this.resolveUnansweredHit();
      return {
        outcome: swingSpec.validDodges.length === 0 ? 'UNDODGEABLE_TRACKING_HIT' : 'CLIPPED_WRONG_DODGE_SIDE',
        attemptedDodge: dir,
        validDodges: swingSpec.validDodges,
        ...hit,
      };
    }

    const isFinalStrike = this.strikeIndex === this.activeChain.strikes.length - 1;
    if (isFinalStrike) {
      const isHeavyWhiff = swingSpec.isChop || swingSpec.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
      const durationSec = isHeavyWhiff
        ? BREAK_SPECS.DODGE_BREAK.heavySlamDurationSec
        : BREAK_SPECS.DODGE_BREAK.baseDurationSec;
      const maxHits = isHeavyWhiff
        ? BREAK_SPECS.DODGE_BREAK.heavyMaxHits
        : BREAK_SPECS.DODGE_BREAK.maxHits;
      const stabSocket = isHeavyWhiff && swingSpec.spawnsStabSocket && this.rng() < 0.35
        ? swingSpec.spawnsStabSocket
        : null;

      this._enterBreakWindow(BREAK_SPECS.DODGE_BREAK, {
        customDurationSec: durationSec,
        customMaxHits: maxHits,
        spawnStabSocket: stabSocket,
      });

      return {
        outcome: 'DODGE_BREAK',
        banner: BREAK_SPECS.DODGE_BREAK.banner,
        breakDurationSec: durationSec,
        maxBreakHits: maxHits,
        superMeterGain: 4,
        stabPrompt: this.activeStabPrompt,
      };
    }

    this._advanceChainOrReset();
    return {
      outcome: 'DODGED_CONTINUE',
      banner: 'Dodged!',
      superMeterGain: 4,
      nextSwing: this.getCurrentSwing(),
    };
  }

  /**
   * Resolves Player Center Shield Block against the current incoming strike.
   */
  resolvePlayerBlock({
    playerShieldHp = 19,
    shieldResistances = [],
    bloodlineIndex = 1,
    hasBluntShieldMod = false,
  } = {}) {
    const swingSpec = this.getCurrentSwing();
    if (!swingSpec || (this.state !== AI_STATES.WINDUP_TELEGRAPH && this.state !== AI_STATES.ACTIVE_STRIKE)) {
      return { outcome: 'INVALID_STATE' };
    }

    if (playerShieldHp <= 0) {
      const hit = this.resolveUnansweredHit({ shieldResistances });
      return { outcome: 'SHIELD_ALREADY_BROKEN_HIT', ...hit };
    }

    // Ealoseum notes player blocking behavior to prioritize Fire+Drain chops
    if (this.titan.id === 'titan_18') {
      const lacksFireOrDrain = !hasElementCI(shieldResistances, 'fire') || !hasElementCI(shieldResistances, 'drain');
      if (lacksFireOrDrain) this.ealoseumDetectedShieldTurtle = true;
    }

    // 1. Unblockable Guard-Crush Attacks (Shield Bashes, Stomps, Rams, Grabs, Crater Slams)
    if (swingSpec.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE') {
      const hit = this.resolveUnansweredHit({ shieldResistances });
      const shieldHpAfter = Math.max(0, playerShieldHp - 2);
      return {
        outcome: 'UNBLOCKABLE_GUARD_CRUSH',
        banner: 'Unblockable!',
        shieldDrain: Math.min(playerShieldHp, 2),
        shieldHpAfter,
        ...hit,
      };
    }

    // 2. Flat Integer Shield Point Drain (`01` Sec 4.2)
    const blBonus = Math.floor(Math.max(0, bloodlineIndex) / 4);
    const divisor = hasBluntShieldMod && swingSpec.baseSwingShieldDrain >= 2 ? 2 : 1;
    const shieldDrain = Math.max(1, Math.floor((swingSpec.baseSwingShieldDrain + blBonus) / divisor));

    // 3. Elemental Chip Bleed-Through (`100%` bleed for every unresisted enemy element!)
    let elementalBleedDamage = 0;
    let enemyHealed = 0;
    if (this.stats.elementalPortion > 0 && this.stats.attackElements.length > 0) {
      const unresistedElements = this.stats.attackElements.filter(
        (el) => !hasElementCI(shieldResistances, el)
      );
      if (unresistedElements.length > 0) {
        elementalBleedDamage = this.stats.elementalPortion;
        if (hasElementCI(unresistedElements, 'drain')) {
          enemyHealed = Math.round(elementalBleedDamage * (this.stats.drainHealRatio || 0.50));
          this.hp = Math.min(this.maxHp, this.hp + enemyHealed);
        }
      }
    }

    // 4. Check Shield Shatter (`Shield Broken!`)
    if (playerShieldHp - shieldDrain <= 0) {
      const overflowRatio = Math.max(0, shieldDrain - playerShieldHp) / shieldDrain;
      const basePhys = swingSpec.isChop ? this.stats.chopDmg : this.stats.slashDmg;
      const overflowPhysDamage = Math.round(0.50 * overflowRatio * basePhys);
      this._advanceChainOrReset();
      return {
        outcome: 'SHIELD_BROKEN',
        banner: 'Shield Broken!',
        shieldDrain: playerShieldHp,
        shieldHpAfter: 0,
        physicalDamage: overflowPhysDamage,
        elementalBleedDamage,
        enemyHealed,
        totalDamage: overflowPhysDamage + elementalBleedDamage,
        playerStaggerSec: 0.35,
      };
    }

    const shieldHpAfter = playerShieldHp - shieldDrain;
    const isFinalStrike = this.strikeIndex === this.activeChain.strikes.length - 1;
    if (isFinalStrike && swingSpec.triggersBlockBreakOnFinal) {
      const isFast = this.titan.id === 'titan_02' || this.titan.id === 'titan_07' || this.titan.id === 'titan_21';
      const dur = isFast ? BREAK_SPECS.BLOCK_BREAK.fastBossDurationSec : BREAK_SPECS.BLOCK_BREAK.baseDurationSec;
      this._enterBreakWindow(BREAK_SPECS.BLOCK_BREAK, { customDurationSec: dur });
      return {
        outcome: 'BLOCK_BREAK',
        banner: BREAK_SPECS.BLOCK_BREAK.banner,
        shieldDrain,
        shieldHpAfter,
        physicalDamage: 0,
        elementalBleedDamage,
        enemyHealed,
        totalDamage: elementalBleedDamage,
        breakDurationSec: dur,
        maxBreakHits: BREAK_SPECS.BLOCK_BREAK.maxHits,
        superMeterGain: 2.5,
      };
    }

    this._advanceChainOrReset();
    return {
      outcome: 'BLOCKED_CONTINUE',
      banner: 'Blocked!',
      shieldDrain,
      shieldHpAfter,
      physicalDamage: 0,
      elementalBleedDamage,
      enemyHealed,
      totalDamage: elementalBleedDamage,
      superMeterGain: 2.5,
      nextSwing: this.getCurrentSwing(),
    };
  }

  /**
   * Resolves Blade Clash (`TAP!`) QTE completion.
   */
  resolveSwordClashOutcome(playerWon, { rng = null } = {}) {
    if (playerWon) {
      const rollFn = rng ?? this.rng;
      const stabSocket = rollFn() < 0.50 ? 'chest' : null;
      this._enterBreakWindow(BREAK_SPECS.CLASH_WIN, { spawnStabSocket: stabSocket });
      return {
        outcome: 'CLASH_WON',
        banner: BREAK_SPECS.CLASH_WIN.banner,
        breakDurationSec: this.breakTimerSec,
        maxBreakHits: this.breakMaxHits,
        superMeterGain: 25,
        stabPrompt: this.activeStabPrompt,
      };
    }
    const physDmg = Math.round(1.25 * this.stats.slashDmg);
    this._enterNeutralGuard(0.45);
    return {
      outcome: 'CLASH_LOST',
      physicalDamage: physDmg,
      totalDamage: physDmg,
    };
  }

  /**
   * Applies a player sword attack, Stab tap, Super slash, or mid-windup Scratch.
   */
  applyPlayerAttack({
    rawPhysDmg = 14,
    weaponElement = null,
    weaponElemDmg = 0,
    comboMultiplier = 1.0,
    isStab = false,
    isSuperSlash = false,
  } = {}) {
    if (this.state === AI_STATES.DEFEATED || this.state === AI_STATES.DARK_ENDING_JOINED) {
      return { outcome: 'ALREADY_ENDED', damageDealt: 0 };
    }

    // Post-KO `FINISHING BONUS!` (`1.75s` frantic slashes)
    if (this.state === AI_STATES.FINISHING_BONUS) {
      this.finishingHitsLanded += 1;
      return {
        outcome: 'FINISHING_OVERKILL_HIT',
        banner: 'FINISHING BONUS!',
        finishingHitsLanded: this.finishingHitsLanded,
        damageDealt: Math.round(rawPhysDmg * comboMultiplier),
      };
    }

    // Slashing during a Stepback Retreat whiffs ("Missed!")
    if (this.state === AI_STATES.STEPBACK_RETREAT && !isSuperSlash) {
      return { outcome: 'MISSED_STEPBACK', banner: 'Missed!', damageDealt: 0 };
    }

    // Slashing a guarded Titan in Neutral Guard outside the 0.45s Opening Slash window gets blocked & countered!
    if (this.state === AI_STATES.NEUTRAL_GUARD && this.openingSlashWindowSec <= 0 && !isSuperSlash) {
      this.aiCooldownSec = 0.15; // Immediate counter-chain!
      return { outcome: 'BLOCKED_BY_TITAN_COUNTER', banner: 'Blocked!', damageDealt: 0 };
    }

    // Mid-Windup `Scratch!` Check (`first 45%` of slow windups `>= 0.65s`, does NOT interrupt swing!)
    let isScratch = false;
    if (this.state === AI_STATES.WINDUP_TELEGRAPH && !isSuperSlash) {
      const swingSpec = this.getCurrentSwing();
      const elapsedRatio = 1.0 - (this.stateTimerSec / Math.max(0.001, this.currentStrikeTotalWindupSec));
      if (swingSpec?.scratchable && elapsedRatio <= 0.45 && !this.scratchedCurrentStrike) {
        isScratch = true;
        this.scratchedCurrentStrike = true;
      } else {
        return { outcome: 'WINDUP_POISE_NO_WINDOW', damageDealt: 0 };
      }
    }

    // Calculate Physical + Elemental Damage against Titan Immunities, Resistances & Vulnerabilities
    let physPortion = 0;
    if (isStab) {
      physPortion = Math.round(rawPhysDmg * 2.0);
    } else if (isScratch) {
      physPortion = Math.max(1, Math.round(rawPhysDmg * 0.20));
    } else {
      physPortion = Math.round(rawPhysDmg * comboMultiplier);
    }

    let elemPortion = 0;
    let elementBanner = null;
    let playerDrainHealed = 0;

    if (!isStab && weaponElement && weaponElemDmg > 0) {
      const elemInfo = this._computeIncomingElementMultiplier(weaponElement);
      if (elemInfo.immune) {
        elemPortion = 0;
        elementBanner = 'IMMUNE!';
      } else {
        elemPortion = Math.round(weaponElemDmg * elemInfo.multiplier);
        if (normEl(weaponElement) === 'drain') {
          playerDrainHealed = elemPortion;
        }
      }
    }

    const totalDamage = physPortion + elemPortion;
    this.hp = Math.max(0, this.hp - totalDamage);

    // Prologue Tutorial Dark Knight: landing 1-2 counter-hits triggers Raidriar's scripted execution cutscene!
    if (this.isPrologueTutorial && !isScratch) {
      this.prologuePlayerHitsLanded += 1;
      if (this.prologuePlayerHitsLanded >= 2) {
        this.state = AI_STATES.PROLOGUE_SCRIPTED_EXECUTION;
        return {
          outcome: 'PROLOGUE_RAIDRIAR_INTERVENTION',
          damageDealt: totalDamage,
          enemyHp: this.hp,
          triggersCutscene: 'SCENE_01_SACRIFICE_EXECUTION',
        };
      }
    }

    // Check KO -> Enter 1.75s `FINISHING BONUS!` (or Boss Cinematic Execution)
    if (this.hp <= 0) {
      const hasScriptedDeath = this.titan.id === 'titan_07' || this.titan.id === 'titan_28' || this.titan.id === 'titan_08';
      this.activeChain = null;
      this.activeStabPrompt = null;
      if (hasScriptedDeath) {
        this.state = AI_STATES.DEFEATED;
        return {
          outcome: 'BOSS_CINEMATIC_KO',
          damageDealt: totalDamage,
          playerDrainHealed,
          elementBanner,
          enemyHp: 0,
        };
      }
      this.state = AI_STATES.FINISHING_BONUS;
      this.stateTimerSec = 1.75;
      this.finishingHitsLanded = 0;
      return {
        outcome: 'ENTER_FINISHING_BONUS',
        banner: 'FINISHING BONUS!',
        finishingWindowSec: 1.75,
        damageDealt: totalDamage,
        playerDrainHealed,
        elementBanner,
        enemyHp: 0,
      };
    }

    this._checkRageAndPhaseTransitions();
    if (this.state === AI_STATES.MID_FIGHT_DISARM_CHOICE) {
      return {
        outcome: 'RAIDRIAR_MID_FIGHT_DISARM',
        damageDealt: totalDamage,
        enemyHp: this.hp,
      };
    }

    if (isScratch) {
      return {
        outcome: 'SCRATCH_LANDED',
        banner: 'Scratch!',
        damageDealt: totalDamage,
        playerDrainHealed,
        elementBanner,
        enemyHp: this.hp,
      };
    }

    if (isStab) {
      this.activeStabPrompt = null;
      this.state = AI_STATES.DIZZY_BREAK;
      this.breakInfo = BREAK_SPECS.STAB_STUN;
      this.breakTimerSec = BREAK_SPECS.STAB_STUN.baseDurationSec;
      this.breakHitsLanded = 0;
      this.breakMaxHits = BREAK_SPECS.STAB_STUN.maxHits;
      return {
        outcome: 'STAB_LANDED',
        banner: 'Stab!',
        damageDealt: totalDamage,
        breakDurationSec: this.breakTimerSec,
        enemyHp: this.hp,
      };
    }

    // Opening Slash in first 0.45s transitions into brief flinch/combo window
    if (this.state === AI_STATES.NEUTRAL_GUARD && this.openingSlashWindowSec > 0) {
      this._enterBreakWindow(BREAK_SPECS.BLOCK_BREAK, { customDurationSec: 1.20, customMaxHits: 3 });
    }

    if (this.state === AI_STATES.DIZZY_BREAK && this.superSlowMoRemainingSec <= 0) {
      this.breakHitsLanded += 1;
      if (this.breakHitsLanded >= this.breakMaxHits) {
        this._enterNeutralGuard();
      }
    }

    return {
      outcome: 'HIT_LANDED',
      damageDealt: totalDamage,
      physicalDamage: physPortion,
      elementalDamage: elemPortion,
      playerDrainHealed,
      elementBanner,
      enemyHp: this.hp,
      enemyState: this.state,
    };
  }

  /**
   * Case-insensitive incoming elemental multiplier helper (`'fire'` === `'Fire'`, etc.).
   */
  _computeIncomingElementMultiplier(incomingElement) {
    const elKey = normEl(incomingElement);
    if (!elKey) return { immune: false, multiplier: 1.0 };
    if (this.stats.immuneToAllMagicAndElements || hasElementCI(this.stats.immunities, elKey)) {
      return { immune: true, multiplier: 0.0 };
    }
    if (hasElementCI(this.stats.resistances, elKey)) {
      return { immune: false, multiplier: 0.50 };
    }
    if (elKey === 'fire' && this.stats.fireVulnerabilityMultiplier) {
      return { immune: false, multiplier: this.stats.fireVulnerabilityMultiplier };
    }
    const primaryEnemyAtkEl = normEl(this.stats.attackElements[0]);
    const oppositeKey = primaryEnemyAtkEl ? normEl(ELEMENT_OPPOSITES[primaryEnemyAtkEl]) : '';
    if (hasElementCI(this.stats.vulnerableElements, elKey) || (oppositeKey && oppositeKey === elKey)) {
      return { immune: false, multiplier: 2.0 };
    }
    return { immune: false, multiplier: 1.0 };
  }

  /**
   * Resolves offensive Magic Spell cast against the Titan (`Fire`/`fire`, `Ice`/`ice`, `Shock`, `Poison`, `Light`, `Dark`).
   */
  applyPlayerMagic({ spellElement, spellDamage = 150, stunDurationSec = 2.60 } = {}) {
    const elemInfo = this._computeIncomingElementMultiplier(spellElement);
    if (elemInfo.immune) {
      return {
        outcome: 'MAGIC_IMMUNE',
        banner: 'IMMUNE!',
        damageDealt: 0,
        enemyHp: this.hp,
      };
    }

    const finalDmg = Math.round(spellDamage * elemInfo.multiplier);
    this.hp = Math.max(0, this.hp - finalDmg);

    const isIce = normEl(spellElement) === 'ice';
    if (isIce) {
      this.iceSlowRemainingSec = 8.0;
    }

    if (this.hp <= 0) {
      const hasScriptedDeath = this.titan.id === 'titan_07' || this.titan.id === 'titan_28' || this.titan.id === 'titan_08';
      this.state = hasScriptedDeath ? AI_STATES.DEFEATED : AI_STATES.FINISHING_BONUS;
      this.stateTimerSec = hasScriptedDeath ? 0 : 1.75;
      return { outcome: 'MAGIC_KO', damageDealt: finalDmg, enemyHp: 0 };
    }

    this._checkRageAndPhaseTransitions();
    if (this.state !== AI_STATES.MID_FIGHT_DISARM_CHOICE) {
      this._enterBreakWindow(BREAK_SPECS.MAGIC_STUN, { customDurationSec: stunDurationSec });
    }

    return {
      outcome: 'MAGIC_HIT_STUN',
      damageDealt: finalDmg,
      iceSlowApplied: isIce,
      breakDurationSec: this.breakTimerSec,
      enemyHp: this.hp,
    };
  }

  /**
   * Activates Player Super Move (`1.80s` slow-mo free slashes + `2.50s` post-Super Dizzy Stars;
   * triggers Giant Disarm on `RIG_D_GIANT`!).
   */
  activatePlayerSuper() {
    const disarmEvent = this._enterBreakWindow(BREAK_SPECS.SUPER_DIZZY, {
      customDurationSec: 2.50,
      customMaxHits: 5,
      triggersGiantDisarm: true,
    });
    this.superSlowMoRemainingSec = 1.80;
    return {
      outcome: 'SUPER_ACTIVATED',
      shockwaveStunSec: 0.45,
      slowMoSlashWindowSec: 1.80,
      postSuperDizzySec: 2.50,
      giantDisarm: disarmEvent,
    };
  }
}

/**
 * `NODE_18` Rebirth Chamber Back-to-Back Boss Sequence (`Zero Mech` -> Zero-Heal Transition -> `Archarin`)
 */
export class RebirthChamberSequenceController {
  constructor({ ngPlusCycle = 0, playerState, seed = 1 } = {}) {
    this.ngPlusCycle = ngPlusCycle;
    this.seed = seed;
    this.stage = 'ZERO_MECH';
    this.potionsLockedBetweenStages = false;

    this.playerSnapshot = {
      hp: playerState?.hp ?? 12000,
      maxHp: playerState?.maxHp ?? 12000,
      shieldHp: playerState?.shieldHp ?? 80,
      maxShieldHp: playerState?.maxShieldHp ?? 80,
      baseSlashDmg: playerState?.baseSlashDmg ?? 850,
      level: playerState?.level ?? 150,
      superMeter: playerState?.superMeter ?? 0,
      ringCooldownSec: playerState?.ringCooldownSec ?? 0,
    };

    this.activeController = new EnemyAIController('titan_28', {
      ngPlusCycle,
      seed,
    });
  }

  /**
   * Transitions directly from defeated `Zero Mech` into `Archarin` with ZERO HP refill,
   * ZERO Shield refill, and Potions locked!
   */
  transitionAfterZeroMechVictory(endOfZeroMechPlayerState = {}) {
    if (this.stage !== 'ZERO_MECH' || this.activeController.hp > 0) {
      throw new Error('Cannot spawn Archarin before Zero Mech HP reaches 0');
    }

    // Preserve exact damaged HP, Shield HP, Super Meter & Ring Cooldown (zero healing!)
    this.playerSnapshot = {
      ...this.playerSnapshot,
      ...endOfZeroMechPlayerState,
      hp: endOfZeroMechPlayerState.hp ?? this.playerSnapshot.hp,
      shieldHp: endOfZeroMechPlayerState.shieldHp ?? this.playerSnapshot.shieldHp,
      superMeter: endOfZeroMechPlayerState.superMeter ?? this.playerSnapshot.superMeter,
      ringCooldownSec: endOfZeroMechPlayerState.ringCooldownSec ?? this.playerSnapshot.ringCooldownSec,
    };
    this.stage = 'ARCHARIN';
    this.potionsLockedBetweenStages = true;

    this.activeController = new EnemyAIController('titan_08', {
      ngPlusCycle: this.ngPlusCycle,
      playerStats: {
        maxHp: this.playerSnapshot.maxHp,
        baseSlashDmg: this.playerSnapshot.baseSlashDmg,
        level: this.playerSnapshot.level,
      },
      seed: this.seed + 1,
    });

    return {
      stage: 'ARCHARIN',
      cutsceneId: 'SCENE_07_ARCHARIN_LINEAGE_REVEAL',
      healedPlayerHp: 0,
      refilledShieldHp: 0,
      potionsAllowed: false,
      preservedPlayerState: { ...this.playerSnapshot },
      archarinStats: { ...this.activeController.stats },
    };
  }
}
