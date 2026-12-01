/**
 * Infinity Blade (2010, v1.0-v1.4) — Canonical 3D Character Animation Manifest &
 * Directional Hit-React / Clash-Strain Routing (`public/js/game/animation_manifest.js`).
 *
 * Maps incoming 8-way strike vectors (`LEFT` / `RIGHT` / `OVERHEAD` / `HEAVY`) to
 * biomechanically distinct directional hit-recoil clips (`Hit_React_Left`, `Hit_React_Right`,
 * `Hit_React_Heavy`) and locked-blade `Clash_Strain_Loop` with graceful fallback chains.
 */

export const ANIMATION_MANIFEST = Object.freeze({
  // Directional Hit-Recoil Clips (Cycle 09)
  Hit_React_Left: Object.freeze({
    name: 'Hit_React_Left',
    durationSec: 0.62,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Left', 'Hit_React_Light', 'Hit_React']),
  }),
  Hit_React_Right: Object.freeze({
    name: 'Hit_React_Right',
    durationSec: 0.62,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Right', 'Hit_React_Light', 'Hit_React']),
  }),
  Hit_React_Heavy: Object.freeze({
    name: 'Hit_React_Heavy',
    durationSec: 0.84,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Heavy', 'Hit_React', 'Hit_React_Light']),
  }),
  Hit_React_Light: Object.freeze({
    name: 'Hit_React_Light',
    durationSec: 0.54,
    loop: false,
    fallbacks: Object.freeze(['Hit_React_Light', 'Hit_React']),
  }),
  Hit_React: Object.freeze({
    name: 'Hit_React',
    durationSec: 0.58,
    loop: false,
    fallbacks: Object.freeze(['Hit_React', 'Hit_React_Light']),
  }),

  // Sword-Clash Tug-of-War Strain Loop (Cycle 09)
  Clash_Strain_Loop: Object.freeze({
    name: 'Clash_Strain_Loop',
    durationSec: 0.90,
    loop: true,
    fallbacks: Object.freeze(['Clash_Strain_Loop', 'Blade_Clash_Loop', 'Block_Idle']),
  }),
  Blade_Clash_Loop: Object.freeze({
    name: 'Blade_Clash_Loop',
    durationSec: 0.90,
    loop: true,
    fallbacks: Object.freeze(['Blade_Clash_Loop', 'Block_Idle']),
  }),

  // Bespoke Boss Entrance Choreographies & Standard Taunt Fallback (Cycle 11)
  Intro_Taunt: Object.freeze({
    name: 'Intro_Taunt',
    durationSec: 1.20,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Raidriar: Object.freeze({
    name: 'Intro_Taunt_Raidriar',
    titanId: 'titan_07',
    durationSec: 1.52,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Raidriar', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_ZeroMech: Object.freeze({
    name: 'Intro_Taunt_ZeroMech',
    titanId: 'titan_28',
    durationSec: 1.56,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_ZeroMech', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Gortoel: Object.freeze({
    name: 'Intro_Taunt_Gortoel',
    titanId: 'titan_25',
    durationSec: 1.50,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Gortoel', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Kuero: Object.freeze({
    name: 'Intro_Taunt_Kuero',
    titanId: 'titan_21',
    durationSec: 1.46,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Kuero', 'Intro_Taunt', 'Idle_Combat']),
  }),
  Intro_Taunt_Ealoseum: Object.freeze({
    name: 'Intro_Taunt_Ealoseum',
    titanId: 'titan_18',
    durationSec: 1.50,
    loop: false,
    fallbacks: Object.freeze(['Intro_Taunt_Ealoseum', 'Intro_Taunt', 'Idle_Combat']),
  }),

  // Signature Perfect-Parry Counter-Slash Riposte Flourish (Cycle 12)
  Parry_Counter_Slash: Object.freeze({
    name: 'Parry_Counter_Slash',
    durationSec: 0.96,
    loop: false,
    fallbacks: Object.freeze(['Parry_Counter_Slash', 'Slash_UL2DR', 'Slash_L2R']),
  }),

  // Titan Shield-Break & Climactic Unblockable Heavy Big-Move Signatures (Cycle 15)
  Titan_Shield_Bash_Kick: Object.freeze({
    name: 'Titan_Shield_Bash_Kick',
    durationSec: 1.38,
    loop: false,
    fallbacks: Object.freeze([
      'Titan_Shield_Bash_Kick',
      'Attack_Shield_Bash',
      'Attack_Kick_Roundhouse',
      'Block_Impact',
      'Slash_L2R',
    ]),
  }),
  Titan_Unblockable_Sky_Cleave: Object.freeze({
    name: 'Titan_Unblockable_Sky_Cleave',
    durationSec: 1.62,
    loop: false,
    fallbacks: Object.freeze([
      'Titan_Unblockable_Sky_Cleave',
      'Combo_Finish_Heavy',
      'Slash_U2D',
    ]),
  }),

  // 5 Rig-Family `Death_Collapse` Cinematics + Canonical Fallback (Cycle 12)
  Death_Collapse: Object.freeze({
    name: 'Death_Collapse',
    durationSec: 1.25,
    loop: false,
    shockwaveBeatsSec: Object.freeze([]),
    fallbacks: Object.freeze(['Death_Collapse']),
  }),
  Death_Collapse_Knight: Object.freeze({
    name: 'Death_Collapse_Knight',
    rigClass: 'RIG_A_KNIGHT',
    durationSec: 1.26,
    loop: false,
    shockwaveBeatsSec: Object.freeze([]),
    fallbacks: Object.freeze(['Death_Collapse_Knight', 'Death_Collapse']),
  }),
  Death_Collapse_Brute: Object.freeze({
    name: 'Death_Collapse_Brute',
    rigClass: 'RIG_B_BRUTE',
    durationSec: 1.32,
    loop: false,
    shockwaveBeatsSec: Object.freeze([]),
    fallbacks: Object.freeze(['Death_Collapse_Brute', 'Death_Collapse']),
  }),
  Death_Collapse_Dual: Object.freeze({
    name: 'Death_Collapse_Dual',
    rigClass: 'RIG_C_DUAL',
    durationSec: 1.24,
    loop: false,
    shockwaveBeatsSec: Object.freeze([]),
    fallbacks: Object.freeze(['Death_Collapse_Dual', 'Death_Collapse']),
  }),
  Death_Collapse_Giant: Object.freeze({
    name: 'Death_Collapse_Giant',
    rigClass: 'RIG_D_GIANT',
    durationSec: 1.48,
    loop: false,
    shockwaveBeatsSec: Object.freeze([0.58, 1.18]),
    fallbacks: Object.freeze(['Death_Collapse_Giant', 'Death_Collapse']),
  }),
  Death_Collapse_Mech: Object.freeze({
    name: 'Death_Collapse_Mech',
    rigClass: 'RIG_E_MECH',
    durationSec: 1.42,
    loop: false,
    shockwaveBeatsSec: Object.freeze([1.12]),
    fallbacks: Object.freeze(['Death_Collapse_Mech', 'Death_Collapse']),
  }),
});

export const CLASH_STRAIN_CLIP_CANDIDATES = ANIMATION_MANIFEST.Clash_Strain_Loop.fallbacks;
export const PARRY_COUNTER_SLASH_CANDIDATES = ANIMATION_MANIFEST.Parry_Counter_Slash.fallbacks;
export const TITAN_SHIELD_BASH_KICK_CANDIDATES = ANIMATION_MANIFEST.Titan_Shield_Bash_Kick.fallbacks;
export const TITAN_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES =
  ANIMATION_MANIFEST.Titan_Unblockable_Sky_Cleave.fallbacks;

/**
 * Resolves ordered clip candidates for Cycle 15 Titan Big Moves (`Titan_Shield_Bash_Kick` for
 * shield-break bashes/kicks, and `Titan_Unblockable_Sky_Cleave` for climactic combo-ending
 * `GUARD_CRUSH_UNBLOCKABLE` overhead heavies) with rig-aware graceful fallbacks, or `null`
 * when standard directional/signature routing applies.
 */
export function resolveTitanBigMoveCandidates(swing = {}, dbTitan = {}) {
  if (!swing) return null;
  const cat = String(swing.attackCategory || 'WEAPON_LIGHT').toUpperCase();
  const rig = String(dbTitan?.rigClass || dbTitan?.rig || 'RIG_A_KNIGHT').trim();
  const titanId = String(dbTitan?.id || '').trim();

  if (cat === 'BODY_KICK' || cat === 'BODY_KICK_STOMP') {
    return ['Titan_Shield_Bash_Kick', 'Attack_Kick_Roundhouse', 'Giant_Foot_Stomp', 'Slash_R2L'];
  }
  if (
    cat === 'SHIELD_BASH' &&
    (!swing.blockBehavior ||
      swing.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE' ||
      swing.blockBehavior === 'BLOCKABLE')
  ) {
    return ['Titan_Shield_Bash_Kick', 'Attack_Shield_Bash', 'Block_Impact', 'Slash_L2R'];
  }

  const isUnblockable = swing.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
  const trajUpper = String(swing.trajectory || swing.incomingDir || swing.swingTravelDir || '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const isOverheadOrCenter =
    trajUpper === 'D' ||
    trajUpper === 'DOWN' ||
    trajUpper.endsWith('->D') ||
    trajUpper.endsWith('->DOWN') ||
    trajUpper.includes('CENTER') ||
    Boolean(swing.isChop) ||
    Boolean(swing.isHeavySlam);
  const isClimacticFinisher = Boolean(
    swing.isFinalChainPip ||
      swing.triggersBlockBreakOnFinal ||
      swing.triggersBreakOnDefense?.parry ||
      swing.triggersBreakOnDefense?.dodge ||
      swing.isHeavyOvercommit ||
      swing.isChop ||
      swing.isHeavySlam ||
      (swing.damageMultiplier ?? 1) >= 1.35
  );

  if (isUnblockable && cat === 'WEAPON_HEAVY' && isOverheadOrCenter && isClimacticFinisher) {
    // Preserve bespoke primary signatures on the 3 unique story bosses while chaining Sky_Cleave fallback
    if (titanId === 'titan_07') {
      return [
        'Raidriar_Helio_Tempest',
        'Titan_Unblockable_Sky_Cleave',
        'GodKing_Infinity_Flurry',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    if (titanId === 'titan_28') {
      return [
        'ZeroMech_Hydraulic_Slam',
        'Titan_Unblockable_Sky_Cleave',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    if (titanId === 'titan_08') {
      return [
        'Archarin_Mirror_Fury',
        'Titan_Unblockable_Sky_Cleave',
        'Combo_Finish_Ultra',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    if (rig === 'RIG_D_GIANT') {
      return [
        'Titan_Unblockable_Sky_Cleave',
        'Giant_Overhead_Smash',
        'Giant_Pillar_Sweep',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    if (rig === 'RIG_C_DUAL') {
      return [
        'Titan_Unblockable_Sky_Cleave',
        'Dual_Cross_Scissor',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    if (rig === 'RIG_E_MECH') {
      return [
        'Titan_Unblockable_Sky_Cleave',
        'ZeroMech_Hydraulic_Slam',
        'Combo_Finish_Heavy',
        'Slash_U2D',
      ];
    }
    return ['Titan_Unblockable_Sky_Cleave', 'Combo_Finish_Heavy', 'Slash_U2D'];
  }

  return null;
}

export const RIG_DEATH_COLLAPSE_BY_RIG = Object.freeze({
  RIG_A_KNIGHT: 'Death_Collapse_Knight',
  RIG_B_BRUTE: 'Death_Collapse_Brute',
  RIG_C_DUAL: 'Death_Collapse_Dual',
  RIG_D_GIANT: 'Death_Collapse_Giant',
  RIG_E_MECH: 'Death_Collapse_Mech',
});

export function resolveRigDeathCollapseCandidates(rigOrTitan) {
  const rigKey = String(
    typeof rigOrTitan === 'string'
      ? rigOrTitan
      : rigOrTitan?.rigClass || rigOrTitan?.rig || ''
  ).trim();
  const clipName = RIG_DEATH_COLLAPSE_BY_RIG[rigKey];
  if (clipName && ANIMATION_MANIFEST[clipName]) {
    return ANIMATION_MANIFEST[clipName].fallbacks;
  }
  return ANIMATION_MANIFEST.Death_Collapse.fallbacks;
}

export function resolveRigDeathShockwaveSchedule(rigOrTitan) {
  const rigKey = String(
    typeof rigOrTitan === 'string'
      ? rigOrTitan
      : rigOrTitan?.rigClass || rigOrTitan?.rig || ''
  ).trim();
  if (rigKey === 'RIG_D_GIANT') {
    return [
      {
        delaySec: 0.58,
        kind: 'GIANT_KNEE_DROP',
        rigClass: 'RIG_D_GIANT',
        radiusM: 1.65,
        punchStrength: 0.62,
        color: [0.95, 0.76, 0.42],
      },
      {
        delaySec: 1.18,
        kind: 'GIANT_FINAL_CRASH',
        rigClass: 'RIG_D_GIANT',
        radiusM: 2.50,
        punchStrength: 1.10,
        color: [1.0, 0.52, 0.24],
      },
    ];
  }
  if (rigKey === 'RIG_E_MECH') {
    return [
      {
        delaySec: 1.12,
        kind: 'MECH_REACTOR_CRASH',
        rigClass: 'RIG_E_MECH',
        radiusM: 2.35,
        punchStrength: 1.02,
        color: [0.35, 0.88, 1.0],
      },
    ];
  }
  return [];
}

export const BOSS_INTRO_TAUNT_BY_TITAN_ID = Object.freeze({
  titan_07: 'Intro_Taunt_Raidriar',
  titan_28: 'Intro_Taunt_ZeroMech',
  titan_25: 'Intro_Taunt_Gortoel',
  titan_21: 'Intro_Taunt_Kuero',
  titan_18: 'Intro_Taunt_Ealoseum',
});

/**
 * Resolves ordered boss entrance animation clip candidates for a given Titan ID or spec,
 * prioritizing the 5 bespoke Cycle 11 Deathless/Mech intros with graceful fallback to
 * `'Intro_Taunt'` and `'Idle_Combat'`.
 */
export function resolveBossIntroTauntCandidates(titanOrId) {
  const titanId = String(
    typeof titanOrId === 'string'
      ? titanOrId
      : titanOrId?.id || titanOrId?.titanId || ''
  ).trim();
  const bespokeClip = BOSS_INTRO_TAUNT_BY_TITAN_ID[titanId];
  if (bespokeClip && ANIMATION_MANIFEST[bespokeClip]) {
    return ANIMATION_MANIFEST[bespokeClip].fallbacks;
  }
  return ANIMATION_MANIFEST.Intro_Taunt.fallbacks;
}

/**
 * Resolves ordered clip candidates (`Hit_React_Left` / `Hit_React_Right` / `Hit_React_Heavy`)
 * from an incoming strike's 2D screen-space travel vector `(slashDirX, slashDirY)` and heaviness.
 *
 * - Heavy finishers, chops, unblockables, or vertical overhead cleaves (`slashDirY < -0.5 && |slashDirX| <= 0.25`)
 *   buckle the defender via `Hit_React_Heavy`.
 * - Strikes traveling toward `-X` (`slashDirX < -0.25`, e.g., `R -> L` / `UR -> DL` / `DR -> UL`)
 *   whip the defender via `Hit_React_Left`.
 * - Strikes traveling toward `+X` (`slashDirX > +0.25`, e.g., `L -> R` / `UL -> DR` / `DL -> UR`)
 *   whip the defender via `Hit_React_Right`.
 */
export function resolveDirectionalHitReactCandidates({
  slashDirX = 0,
  slashDirY = 0,
  isHeavy = false,
} = {}) {
  const dx = Number(slashDirX) || 0;
  const dy = Number(slashDirY) || 0;
  const isVerticalOverhead = Math.abs(dx) <= 0.25 && dy < -0.5;

  if (isHeavy || isVerticalOverhead) {
    if (dx < -0.25) {
      return ['Hit_React_Heavy', 'Hit_React_Left', 'Hit_React', 'Hit_React_Light'];
    }
    if (dx > 0.25) {
      return ['Hit_React_Heavy', 'Hit_React_Right', 'Hit_React', 'Hit_React_Light'];
    }
    return ['Hit_React_Heavy', 'Hit_React', 'Hit_React_Light'];
  }

  if (dx < -0.25) {
    return ['Hit_React_Left', 'Hit_React_Light', 'Hit_React'];
  }
  if (dx > 0.25) {
    return ['Hit_React_Right', 'Hit_React_Light', 'Hit_React'];
  }
  return ['Hit_React_Light', 'Hit_React'];
}

export const EXAGGERATED_CHOREOGRAPHY_PROFILES = Object.freeze({
  OCTANT_SLASH: Object.freeze({
    style: 'ELDEN_COIL_LOST_ARK_WHIP',
    durationSec: 1.02,
    coilPeakFrac: 0.167,
    chamberHoldEndFrac: 0.289,
    whipApexFrac: 0.436,
    overshootStartFrac: 0.534,
    poseHoldEndFrac: 0.672,
    targetTorsionDeg: 70,
    targetWhipContrast: 4.5,
  }),
  COMBO_HUGE: Object.freeze({
    style: 'ELDEN_COIL_LOST_ARK_WHIP',
    durationSec: 1.32,
    coilPeakFrac: 0.136,
    chamberHoldEndFrac: 0.239,
    whipApexFrac: 0.417,
    overshootStartFrac: 0.435,
    poseHoldEndFrac: 0.572,
    targetTorsionDeg: 74,
    targetWhipContrast: 4.8,
  }),
  COMBO_MEGA: Object.freeze({
    style: 'ELDEN_COIL_LOST_ARK_WHIP',
    durationSec: 1.46,
    coilPeakFrac: 0.116,
    chamberHoldEndFrac: 0.199,
    whipApexFrac: 0.55,
    overshootStartFrac: 0.562,
    poseHoldEndFrac: 0.699,
    targetTorsionDeg: 118,
    targetWhipContrast: 5.2,
  }),
  COMBO_ULTRA: Object.freeze({
    style: 'ELDEN_SKYBREAKER_CRATER_SLAM',
    durationSec: 1.62,
    coilPeakFrac: 0.148,
    chamberHoldEndFrac: 0.42,
    whipApexFrac: 0.704,
    overshootStartFrac: 0.715,
    poseHoldEndFrac: 0.824,
    targetTorsionDeg: 96,
    targetWhipContrast: 5.6,
  }),
  PARRY_RIPOSTE: Object.freeze({
    style: 'LOST_ARK_REVERSE_WHIP_RIPOSTE',
    durationSec: 0.96,
    coilPeakFrac: 0.188,
    chamberHoldEndFrac: 0.323,
    whipApexFrac: 0.52,
    overshootStartFrac: 0.594,
    poseHoldEndFrac: 0.74,
    targetTorsionDeg: 72,
    targetWhipContrast: 4.9,
  }),
  STAB_VIPER: Object.freeze({
    style: 'ELDEN_COIL_VIPER_IMPALE',
    durationSec: 1.38,
    coilPeakFrac: 0.127,
    chamberHoldEndFrac: 0.214,
    whipApexFrac: 0.45,
    overshootStartFrac: 0.543,
    poseHoldEndFrac: 0.641,
    targetTorsionDeg: 68,
    targetWhipContrast: 4.6,
  }),
  OCTANT_PARRY: Object.freeze({
    style: 'VISCERAL_STEEL_BRACE_PARRY',
    durationSec: 0.76,
    coilPeakFrac: 0.158,
    chamberHoldEndFrac: 0.195,
    whipApexFrac: 0.368,
    overshootStartFrac: 0.546,
    poseHoldEndFrac: 0.691,
    targetTorsionDeg: 58,
    targetWhipContrast: 3.8,
  }),
  ATHLETIC_DODGE: Object.freeze({
    style: 'LOW_SLUNG_EVADE_BURST',
    durationSec: 0.96,
    coilPeakFrac: 0.156,
    chamberHoldEndFrac: 0.21,
    whipApexFrac: 0.354,
    overshootStartFrac: 0.38,
    poseHoldEndFrac: 0.625,
    targetTorsionDeg: 44,
    targetWhipContrast: 3.4,
  }),
  KINETIC_WHIPLASH: Object.freeze({
    style: 'VISCERAL_IMPACT_WHIPLASH',
    durationSec: 0.78,
    coilPeakFrac: 0.06,
    chamberHoldEndFrac: 0.08,
    whipApexFrac: 0.26,
    overshootStartFrac: 0.29,
    poseHoldEndFrac: 0.45,
    targetTorsionDeg: 62,
    targetWhipContrast: 3.6,
  }),
  BOSS_SIGNATURE: Object.freeze({
    style: 'ELDEN_SKY_HANG_LOST_ARK_SLAM',
    durationSec: 1.68,
    coilPeakFrac: 0.16,
    chamberHoldEndFrac: 0.42,
    whipApexFrac: 0.642,
    overshootStartFrac: 0.66,
    poseHoldEndFrac: 0.79,
    targetTorsionDeg: 78,
    targetWhipContrast: 5.0,
  }),
});

export function resolveExaggeratedChoreographyProfile(clipName = '') {
  const n = String(clipName || '').trim();
  if (n.startsWith('Slash_')) return EXAGGERATED_CHOREOGRAPHY_PROFILES.OCTANT_SLASH;
  if (n === 'Combo_Finish_Huge') return EXAGGERATED_CHOREOGRAPHY_PROFILES.COMBO_HUGE;
  if (n === 'Combo_Finish_Mega') return EXAGGERATED_CHOREOGRAPHY_PROFILES.COMBO_MEGA;
  if (n === 'Combo_Finish_Ultra') return EXAGGERATED_CHOREOGRAPHY_PROFILES.COMBO_ULTRA;
  if (n === 'Parry_Counter_Slash') return EXAGGERATED_CHOREOGRAPHY_PROFILES.PARRY_RIPOSTE;
  if (n === 'Stab_Thrust') return EXAGGERATED_CHOREOGRAPHY_PROFILES.STAB_VIPER;
  if (n.startsWith('Parry_')) return EXAGGERATED_CHOREOGRAPHY_PROFILES.OCTANT_PARRY;
  if (n.startsWith('Dodge_')) return EXAGGERATED_CHOREOGRAPHY_PROFILES.ATHLETIC_DODGE;
  if (n.startsWith('Hit_React') || n === 'Dizzy_Stun_Open') {
    return EXAGGERATED_CHOREOGRAPHY_PROFILES.KINETIC_WHIPLASH;
  }
  if (
    n === 'Raidriar_Helio_Tempest' ||
    n === 'ZeroMech_Hydraulic_Slam' ||
    n === 'Archarin_Mirror_Fury' ||
    n === 'Titan_Shield_Bash_Kick' ||
    n === 'Titan_Unblockable_Sky_Cleave' ||
    n === 'Giant_Overhead_Smash' ||
    n === 'Giant_Pillar_Sweep' ||
    n === 'Super_Strike'
  ) {
    return EXAGGERATED_CHOREOGRAPHY_PROFILES.BOSS_SIGNATURE;
  }
  return EXAGGERATED_CHOREOGRAPHY_PROFILES.OCTANT_SLASH;
}
