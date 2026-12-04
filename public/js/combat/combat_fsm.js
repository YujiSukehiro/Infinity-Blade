/**
 * Ebbsworn - 60 Hz Deterministic 1v1 Duel State Machine,
 * Damage/Elemental/XP Engine, Survival Mode Rules & v1.3 Human-Controlled Wrecker PvP.
 *
 * Pure ES2024 module with zero external dependencies. Synchronized 1:1 with:
 *   - `docs/ORIGINAL_GAME_BIBLE.md` (section 11, mechanics-to-fiction map)
 *   - `docs/CONTRACTS.md`
 */

import {
  DIR,
  DIR_NAMES,
  DIR_CODES,
  DIR_VECTORS,
  DIR_ANIM_CLIPS,
  oppositeDir,
  unitVectorForDir,
  normalize2D,
  dot2D,
  quantizeAngleToDir8,
  parseEnemyTrajectory,
  SlashInputBuffer,
  StabReticleManager,
  CombatInputController,
} from './gestures.js';
import { ComboTracker } from './combo_tracker.js';
import {
  RUNE_CONSTANTS,
  CANONICAL_SPELLS,
  MagicCastController,
} from './magic_runes.js';
import {
  BOSS_INTRO_TAUNT_BY_FOE_ID,
  resolveBossIntroTauntCandidates,
  PARRY_COUNTER_SLASH_CANDIDATES,
  FOE_SHIELD_BASH_KICK_CANDIDATES,
  FOE_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES,
  resolveFoeBigMoveCandidates,
  RIG_DEATH_COLLAPSE_BY_RIG,
  resolveRigDeathCollapseCandidates,
  resolveRigDeathShockwaveSchedule,
  EXAGGERATED_CHOREOGRAPHY_PROFILES,
  resolveExaggeratedChoreographyProfile,
} from '../game/animation_manifest.js';
import { ITEMS_BY_ID } from '../data/items_db.js';

export {
  BOSS_INTRO_TAUNT_BY_FOE_ID,
  resolveBossIntroTauntCandidates,
  PARRY_COUNTER_SLASH_CANDIDATES,
  FOE_SHIELD_BASH_KICK_CANDIDATES,
  FOE_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES,
  resolveFoeBigMoveCandidates,
  RIG_DEATH_COLLAPSE_BY_RIG,
  resolveRigDeathCollapseCandidates,
  resolveRigDeathShockwaveSchedule,
  EXAGGERATED_CHOREOGRAPHY_PROFILES,
  resolveExaggeratedChoreographyProfile,
};

export const PERFECT_PARRY_RIPOSTE_SPEC = Object.freeze({
  damageMultiplier: 1.35,
  hitstopSec: 0.10,
  counterWindowSec: 0.65,
  subAlertText: 'RIPOSTE! (1.35x)',
});

export const DODGE_COUNTER_FLANK_SPEC = Object.freeze({
  damageMultiplier: 1.20,
  subAlertText: 'DODGE COUNTER! (1.20x)',
});

export const STORE_ZOOM_MODES = Object.freeze({
  HERO: 'HERO',
  FULL_BODY: 'FULL_BODY',
});

export const SUB_BASS_IMPACT_TIERS = Object.freeze({
  ULTRA: 'ULTRA',
  RIPOSTE: 'RIPOSTE',
});

export function resolveSubBassImpactTier({
  isRiposte = false,
  isFinisher = false,
  tierRank = 0,
  inSuperFlurry = false,
} = {}) {
  if (isRiposte) return SUB_BASS_IMPACT_TIERS.RIPOSTE;
  if (!inSuperFlurry && isFinisher && Number(tierRank) >= 3) {
    return SUB_BASS_IMPACT_TIERS.ULTRA;
  }
  return null;
}

export const CANONICAL_SIX_ELEMENTS = Object.freeze([
  'FIRE',
  'ICE',
  'SHOCK',
  'POISON',
  'LIGHT',
  'DARK',
]);

export function normalizeCombatElementType(rawElement) {
  if (!rawElement) return null;
  const key = String(rawElement).trim().toUpperCase();
  if (!key) return null;
  if (key === 'VENOM') return 'POISON';
  if (CANONICAL_SIX_ELEMENTS.includes(key) || key === 'DRAIN') {
    return key;
  }
  return null;
}

export const FIXED_DT = 1 / 60;
const COS_45_DEG = Math.SQRT1_2; // 0.7071067811865476

/**
 * Cycle 11 Physiological Human-Playable Windup Floor Caps (`BL 1..50+` & `Survivor Wave 1..25+`):
 * Guarantees effective Wrecker windups NEVER compress below human visual-motor reaction thresholds:
 *   - Light / standard strikes: `>= 420ms` (`0.420s`)
 *   - Shield-break kicks / bashes / unparryable body strikes: `>= 520ms` (`0.520s`)
 *   - Unblockable heavies / slams / chops: `>= 620ms` (`0.620s`)
 */
export const HUMAN_PLAYABLE_WINDUP_CAPS_SEC = Object.freeze({
  LIGHT_MIN_SEC: 0.42,
  SHIELD_BREAK_KICK_MIN_SEC: 0.52,
  UNBLOCKABLE_HEAVY_MIN_SEC: 0.62,
});

export const GIANT_WEAPON_STAGES = Object.freeze({
  CLUB: 'CLUB',
  PILLAR: 'PILLAR',
  UNARMED: 'UNARMED',
});

export const GIANT_DISARM_EVENTS = Object.freeze({
  STAGE_1: 'GIANT_DISARM_STAGE_1',
  STAGE_2: 'GIANT_DISARM_STAGE_2',
});

export function getGiantWeaponStage(disarmStageOrFoe = 0) {
  if (disarmStageOrFoe && typeof disarmStageOrFoe === 'object') {
    if (disarmStageOrFoe.undisarmable || disarmStageOrFoe.id === 'foe_25') {
      return GIANT_WEAPON_STAGES.CLUB;
    }
    const st = Number(disarmStageOrFoe.disarmStage ?? 0);
    if (st >= 2) return GIANT_WEAPON_STAGES.UNARMED;
    if (st === 1) return GIANT_WEAPON_STAGES.PILLAR;
    return GIANT_WEAPON_STAGES.CLUB;
  }
  const st = Number(disarmStageOrFoe ?? 0);
  if (st >= 2) return GIANT_WEAPON_STAGES.UNARMED;
  if (st === 1) return GIANT_WEAPON_STAGES.PILLAR;
  return GIANT_WEAPON_STAGES.CLUB;
}

export const DUAL_WIELD_RHYTHM_FAIRNESS_SPEC = Object.freeze({
  INITIAL_WINDUP_MIN_SEC: 0.42,
  INTER_BLADE_MIN_SEC: 0.36,
  HUMAN_REACTION_LATENCY_SEC: 0.25,
});

export function buildDualWieldTwinCombo(clipName = 'Dual_Cross_Scissor', opts = {}) {
  const normClip = String(clipName || 'Dual_Cross_Scissor');
  const isWhirlwind = normClip === 'Dual_Whirlwind' || normClip === 'Jester_Owl_Spin_Flip';
  const rawLeadSec = Number(opts.initialWindupSec ?? 0.50);
  const rawFollowSec = Number(opts.interBladeSpacingSec ?? 0.42);
  return [
    {
      moveName: `${normClip} — Main-Hand Blade`,
      animClip: normClip,
      dualClipName: normClip,
      attackCategory: 'WEAPON_LIGHT',
      trajectory: isWhirlwind ? 'DL -> UR' : 'UL -> DR',
      windupDurationSec: rawLeadSec,
      validDodges: isWhirlwind ? ['RIGHT'] : ['LEFT'],
      blockBehavior: 'BLOCKABLE',
      shieldDrainPoints: 1,
      parryable: true,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: `${normClip} — Off-Hand Blade`,
      animClip: normClip,
      dualClipName: normClip,
      isTwinFollowup: true,
      offhandFollowup: true,
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'UR -> DL',
      windupDurationSec: rawFollowSec,
      validDodges: ['RIGHT'],
      blockBehavior: 'BLOCKABLE',
      shieldDrainPoints: 1,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ];
}

export function classifyFoeStrikeFloorTier(rawStrike = {}) {
  const cat = String(rawStrike?.attackCategory || 'WEAPON_LIGHT').toUpperCase();
  const unblockable = rawStrike?.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
  const parryable = rawStrike?.parryable !== false;
  const baseWindup = Number(
    rawStrike?.windupDurationSec ?? (rawStrike?.windupMs ? rawStrike.windupMs / 1000 : 0.55)
  );
  const isHeavyWeapon =
    cat === 'WEAPON_HEAVY' &&
    (unblockable ||
      baseWindup >= 0.64 ||
      Boolean(rawStrike?.isChop) ||
      Boolean(rawStrike?.isHeavySlam) ||
      Boolean(rawStrike?.isHeavyOvercommit) ||
      Boolean(rawStrike?.triggersBlockBreakOnFinal) ||
      Boolean(rawStrike?.triggersBreakOnDefense?.parry));

  if (
    isHeavyWeapon ||
    cat === 'GRAB_BITE' ||
    (unblockable && (Boolean(rawStrike?.isFinalChainPip) || (rawStrike?.damageMultiplier ?? 1) >= 1.35))
  ) {
    return 'UNBLOCKABLE_HEAVY';
  }

  if (
    !parryable ||
    unblockable ||
    cat === 'BODY_KICK_STOMP' ||
    cat === 'BODY_KICK' ||
    cat === 'FOOT_STOMP' ||
    cat === 'SHIELD_BASH' ||
    cat === 'BODY_PUNCH_SWEEP' ||
    cat === 'BODY_PUNCH'
  ) {
    return 'SHIELD_BREAK_KICK';
  }

  return 'LIGHT';
}

export function computeHumanPlayableWindupFloorSec(
  rawStrike = {},
  { isFirstStrike = false, isArenaPvp = false, rigClass = null } = {}
) {
  const tier = classifyFoeStrikeFloorTier(rawStrike);
  const cat = String(rawStrike?.attackCategory || 'WEAPON_LIGHT').toUpperCase();
  const parryable = rawStrike?.parryable !== false;
  const unblockable = rawStrike?.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
  const isTwinFollowup = Boolean(
    !isFirstStrike && (rawStrike?.isTwinFollowup || rawStrike?.offhandFollowup)
  );
  const baseWindup = Number(
    rawStrike?.windupDurationSec ?? (rawStrike?.windupMs ? rawStrike.windupMs / 1000 : 0.55)
  );

  if (isArenaPvp) {
    if (tier === 'UNBLOCKABLE_HEAVY' || (rigClass === 'RIG_D_GIANT' && unblockable)) {
      return HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC;
    }
    if (tier === 'SHIELD_BREAK_KICK') return HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC;
    return isTwinFollowup
      ? DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INTER_BLADE_MIN_SEC
      : HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC;
  }

  // Rapid `RIG_C_DUAL` twin-strike offhand follow-up (`Dual_Cross_Scissor` / `Dual_Whirlwind`):
  // enforces `>= 360ms` inter-blade rhythm spacing so `250ms`-latency humans never hit a frame-trap!
  if (isTwinFollowup && tier === 'LIGHT') {
    return Math.max(
      DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INTER_BLADE_MIN_SEC,
      Math.min(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC, baseWindup)
    );
  }

  const isHeavySlam =
    cat === 'WEAPON_HEAVY' &&
    (baseWindup >= 0.64 ||
      Boolean(rawStrike?.triggersBlockBreakOnFinal) ||
      Boolean(rawStrike?.triggersBreakOnDefense?.parry) ||
      Boolean(rawStrike?.isHeavyOvercommit) ||
      Boolean(rawStrike?.isHeavySlam));

  let floorSec = isFirstStrike ? 0.48 : 0.45;
  if (isHeavySlam) {
    floorSec = Math.max(floorSec, 0.82);
  } else if (!parryable || unblockable) {
    floorSec = Math.max(floorSec, 0.68);
  } else if (cat === 'WEAPON_HEAVY') {
    floorSec = Math.max(floorSec, 0.58);
  }

  const hardPhysioFloor =
    tier === 'UNBLOCKABLE_HEAVY' || (rigClass === 'RIG_D_GIANT' && unblockable)
      ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC
      : tier === 'SHIELD_BREAK_KICK'
        ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC
        : HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC;

  return Math.max(hardPhysioFloor, floorSec);
}

export const DUEL_STATES = Object.freeze({
  PRE_COMBAT_INSPECT: 'PRE_COMBAT_INSPECT',
  ENGAGE_INTRO: 'ENGAGE_INTRO',
  NEUTRAL_STANDOFF: 'NEUTRAL_STANDOFF',
  FOE_GUARD_DEFLECT: 'FOE_GUARD_DEFLECT',
  FOE_STEPBACK: 'FOE_STEPBACK',
  FOE_WINDUP: 'FOE_WINDUP',
  FOE_ACTIVE_SWING: 'FOE_ACTIVE_SWING',
  PLAYER_HIT_STAGGER: 'PLAYER_HIT_STAGGER',
  SWORD_CLASH_QTE: 'SWORD_CLASH_QTE',
  STAB_OPPORTUNITY: 'STAB_OPPORTUNITY',
  BREAK_STUN_WINDOW: 'BREAK_STUN_WINDOW',
  SUPER_SEQUENCE: 'SUPER_SEQUENCE',
  MAGIC_RUNE_CANVAS: 'MAGIC_RUNE_CANVAS',
  MAGIC_CAST_EFFECT: 'MAGIC_CAST_EFFECT',
  KEEPER_LENS_CHOICE: 'KEEPER_LENS_CHOICE',
  FINISHING_BONUS_PHASE: 'FINISHING_BONUS_PHASE',
  VICTORY_SUMMARY: 'VICTORY_SUMMARY',
  PLAYER_DEFEAT: 'PLAYER_DEFEAT',
});

export const ELEMENT_OPPOSITES = Object.freeze({
  fire: 'ice',
  ice: 'fire',
  shock: 'poison',
  poison: 'shock',
  light: 'dark',
  dark: 'light',
});

export const BREAK_SPECS = Object.freeze({
  BLOCK_BREAK: Object.freeze({ banner: 'Block Break!', durationSec: 1.35, fastBossSec: 1.15, maxHits: 3 }),
  DODGE_BREAK: Object.freeze({ banner: 'Dodge Break!!', durationSec: 1.85, heavySlamSec: 2.15, maxHits: 4, heavyMaxHits: 5 }),
  PARRY_BREAK: Object.freeze({ banner: 'Parry Break!!', durationSec: 2.35, heavyOvercommitSec: 2.95, maxHits: 5, heavyMaxHits: 7 }),
  STAB_BREAK: Object.freeze({ banner: 'Stab!', durationSec: 2.40, maxHits: 5 }),
  CLASH_BREAK: Object.freeze({ banner: null, durationSec: 2.65, maxHits: 6 }),
  SUPER_DIZZY: Object.freeze({ banner: null, durationSec: 2.50, maxHits: 5 }),
  MAGIC_STUN: Object.freeze({ banner: 'Shock Stun!', durationSec: 2.20, maxHits: 5 }),
});

export const ARENA_FOE_TIERS = Object.freeze([
  Object.freeze({ tier: 1, id: 'foe_09', name: 'Figurehead-Bearer', rig: 'RIG_B_BRUTE', attackBonus: 25, chopElement: null, chopElemBonus: 0, maxPips: 3, speedScalar: 1.00 }),
  Object.freeze({ tier: 2, id: 'foe_22', name: 'Tide-Ox', rig: 'RIG_D_GIANT', attackBonus: 35, chopElement: null, chopElemBonus: 0, unblockableFinisher: true, maxPips: 3, speedScalar: 0.95 }),
  Object.freeze({ tier: 3, id: 'foe_26', name: 'Lamp-Engine', rig: 'RIG_E_MECH', attackBonus: 50, chopElement: null, chopElemBonus: 0, unblockableRam: true, maxPips: 4, speedScalar: 1.00 }),
  Object.freeze({ tier: 4, id: 'foe_02', name: 'Assassin', rig: 'RIG_A_KNIGHT', attackBonus: 40, chopElement: 'shock', chopElemBonus: 5, maxPips: 4, speedScalar: 1.20 }),
  Object.freeze({ tier: 5, id: 'foe_04', name: 'Iron Guard', rig: 'RIG_A_KNIGHT', attackBonus: 50, chopElement: 'shock', chopElemBonus: 10, maxPips: 5, speedScalar: 1.30 }),
  Object.freeze({ tier: 6, id: 'foe_07', name: 'The Keeper', rig: 'RIG_A_KNIGHT', attackBonus: 60, chopElement: 'shock', chopElemBonus: 15, maxPips: 6, speedScalar: 1.40 }),
]);

/**
 * Resolve visual sword ribbon trail color & SFX profile per `05` Sec 4 & `00` Sec 4.2.
 */
export function resolveWeaponTrailAndFoley(weapon = {}) {
  const id = String(weapon.id || '').toLowerCase();
  const name = String(weapon.name || '').toLowerCase();

  if (id === 'wpn_43' || name === 'dead reckoning') {
    return { trailHex: '#00D8FF', trailMode: 'RELIC_BLUE', sfxProfile: 'RELIC' };
  }
  if (id === 'wpn_20' || name === 'lady finger') {
    return { trailHex: '#FF77CC', trailMode: 'RAINBOW_HEARTS', sfxProfile: 'LADY_FINGER' };
  }
  if (id === 'wpn_30' || name === 'balloon of war') {
    return { trailHex: '#FF77CC', trailMode: 'RAINBOW_HEARTS', sfxProfile: 'BALLOON_SQUEAK' };
  }
  if (id === 'wpn_35' || name === 'touch of death') {
    return { trailHex: '#FF5A1F', trailMode: 'PHYSICAL_ORANGE', sfxProfile: 'FINGER_SLAP' };
  }

  const elemTint = {
    fire: '#FF6B1A',
    ice: '#5CE6FF',
    shock: '#8C66FF',
    poison: '#42E66C',
    light: '#FFF099',
    dark: '#9922CC',
    drain: '#D91E48',
  };
  const elem = String(weapon.element || '').toLowerCase();
  return {
    trailHex: '#FF5A1F', // Default physical ribbon is fiery red-orange (#FF5A1F)
    elementOverlayHex: elemTint[elem] || null,
    trailMode: 'PHYSICAL_ORANGE',
    sfxProfile: weapon.sfxProfile || 'SWORD_STEEL',
  };
}

/**
 * Cycle 03 + Cycle 25 4-Tier Weapon-Weight Feel Differentiation across all 54 Ebbsworn Weapons:
 *   - `'LIGHT_AGILE'`    : nimble daggers/rapiers/sabers/katanas (`Fid and Needle`, `Talon`, `Ruin`, `Shiver`, `Silver`)
 *                          -> `30ms` (`0.030s`) strike hitstop (`42ms` finisher base), `0.85x` camera punch, `0.85x` sparks
 *   - `'BALANCED_SWORD'` : canonical arming/broadswords/longswords (`Ship's Cutlass`, `First Light`, `Articles Signed`)
 *                          -> `44ms` (`0.044s`) strike hitstop (`58ms` finisher base), `1.00x` camera punch, `1.00x` sparks
 *   - `'HEAVY_CLEAVER'`  : maces/axes/clubs/scythes/greatswords (`Brunt`, `Kraken`, `Forge`, `Wrecking Adze`, `Keelson`)
 *                          -> `64ms` (`0.064s`) strike hitstop (`78ms` finisher base), `1.22x` camera punch, `1.18x + 6` sparks
 *   - `'KEY_RELIC'` : mythic Lamp Court relics (`wpn_43` *Dead Reckoning*, `wpn_44` *Leviathan Tooth*, `wpn_52` *Shard*)
 *                          -> `58ms` (`0.058s`) resonant strike & finisher hitstop, `1.18x` camera punch, `1.25x + 10` spark flare
 */
export const WEAPON_WEIGHT_CLASSES = Object.freeze([
  'LIGHT_AGILE',
  'BALANCED_SWORD',
  'HEAVY_CLEAVER',
  'KEY_RELIC',
]);

const KEY_RELIC_IDS = new Set(['wpn_43', 'wpn_44', 'wpn_52']);

function resolveWeaponObject(weaponOrId) {
  if (!weaponOrId) return {};
  if (typeof weaponOrId === 'string') {
    const cleanId = weaponOrId.trim();
    return ITEMS_BY_ID[cleanId] || ITEMS_BY_ID[cleanId.toLowerCase()] || { id: cleanId };
  }
  if (typeof weaponOrId === 'object') {
    if (weaponOrId.id && !weaponOrId.visualRecipe && ITEMS_BY_ID[weaponOrId.id]) {
      return { ...ITEMS_BY_ID[weaponOrId.id], ...weaponOrId };
    }
    return weaponOrId;
  }
  return {};
}

export function resolveWeaponWeightClass(weaponOrId) {
  const weapon = resolveWeaponObject(weaponOrId);
  const id = String(weapon.id || '').toLowerCase();
  const name = String(weapon.name || '').toLowerCase();
  const rec = weapon.visualRecipe || {};
  const arch = String(rec.weaponArchetype || weapon.weaponArchetype || 'sword').toLowerCase();
  const profile = String(rec.bladeProfile || weapon.bladeProfile || '').toLowerCase();
  const aud = String(weapon.audioProfile || '').toLowerCase();
  const bladeLen = Number(rec.length ?? weapon.length ?? 0.98);
  const bladeWidth = Number(rec.width ?? weapon.width ?? 0.068);

  if (
    KEY_RELIC_IDS.has(id) ||
    name === 'dead reckoning' ||
    name === 'leviathan blade' ||
    name === 'shard' ||
    aud === 'relic_blade'
  ) {
    return 'KEY_RELIC';
  }

  if (id === 'wpn_30' || name === 'balloon of war' || aud === 'novelty_balloon') {
    return 'LIGHT_AGILE';
  }

  if (id === 'wpn_35' || name === 'touch of death' || aud === 'novelty_slap') {
    return 'HEAVY_CLEAVER';
  }

  const isHeavyClass =
    arch === 'axe' ||
    arch === 'mace' ||
    arch === 'club' ||
    arch === 'scythe' ||
    aud === 'axe_cleave' ||
    aud === 'blade_heavy' ||
    aud === 'mace_blunt' ||
    aud === 'electric_dynamo' ||
    bladeLen >= 1.15 ||
    bladeWidth >= 0.11;

  if (isHeavyClass) {
    return 'HEAVY_CLEAVER';
  }

  const isLightAgile =
    id === 'wpn_20' ||
    id === 'wpn_23' ||
    profile.includes('katana') ||
    profile.includes('rapier') ||
    profile.includes('estoc') ||
    profile.includes('needle') ||
    profile.includes('saber') ||
    profile.includes('scimitar') ||
    profile.includes('cutlass') ||
    profile.includes('serpentine') ||
    profile.includes('curved') ||
    profile.includes('hawkbill') ||
    profile.includes('wakizashi') ||
    profile.includes('broken') ||
    (bladeLen <= 0.91 && bladeWidth <= 0.075) ||
    bladeWidth <= 0.056;

  if (isLightAgile) {
    return 'LIGHT_AGILE';
  }

  return 'BALANCED_SWORD';
}

export function resolveWeaponWeightProfile(weaponOrId = {}) {
  const weapon = resolveWeaponObject(weaponOrId);
  const id = String(weapon.id || '').toLowerCase();
  const name = String(weapon.name || '').toLowerCase();
  const aud = String(weapon.audioProfile || '').toLowerCase();
  const weightTier = resolveWeaponWeightClass(weapon);

  if (weightTier === 'KEY_RELIC') {
    const isRelic =
      id === 'wpn_43' || name === 'dead reckoning' || aud === 'relic_blade';
    return Object.freeze({
      weightClass: 'MEDIUM',
      weightTier: 'KEY_RELIC',
      baseHitstopSec: 0.058,
      strikeHitstopSec: 0.058,
      ribbonSpanScale: 1.24,
      cameraImpulseScale: 1.18,
      sparkScale: 1.25,
      sparkFlareBonus: 10,
      sfxPitchScale: 1.04,
      clipSpeedScale: 1.02,
      specialFeedback: isRelic ? 'RELIC_AEGIS' : 'RELIC_RESONANCE',
    });
  }

  if (id === 'wpn_30' || name === 'balloon of war' || aud === 'novelty_balloon') {
    return Object.freeze({
      weightClass: 'LIGHT',
      weightTier: 'LIGHT_AGILE',
      baseHitstopSec: 0.042,
      strikeHitstopSec: 0.030,
      ribbonSpanScale: 0.92,
      cameraImpulseScale: 0.78,
      sparkScale: 0.85,
      sparkFlareBonus: 0,
      sfxPitchScale: 1.26,
      clipSpeedScale: 1.12,
      specialFeedback: 'BALLOON_BOUNCE',
    });
  }

  if (id === 'wpn_35' || name === 'touch of death' || aud === 'novelty_slap') {
    return Object.freeze({
      weightClass: 'HEAVY',
      weightTier: 'HEAVY_CLEAVER',
      baseHitstopSec: 0.078,
      strikeHitstopSec: 0.064,
      ribbonSpanScale: 1.18,
      cameraImpulseScale: 1.28,
      sparkScale: 1.18,
      sparkFlareBonus: 6,
      sfxPitchScale: 0.88,
      clipSpeedScale: 0.94,
      specialFeedback: 'FINGER_POKE',
    });
  }

  if (weightTier === 'HEAVY_CLEAVER') {
    return Object.freeze({
      weightClass: 'HEAVY',
      weightTier: 'HEAVY_CLEAVER',
      baseHitstopSec: 0.078,
      strikeHitstopSec: 0.064,
      ribbonSpanScale: 1.28,
      cameraImpulseScale: 1.22,
      sparkScale: 1.18,
      sparkFlareBonus: 6,
      sfxPitchScale: 0.84,
      clipSpeedScale: 0.92,
      specialFeedback: null,
    });
  }

  if (weightTier === 'LIGHT_AGILE') {
    return Object.freeze({
      weightClass: 'LIGHT',
      weightTier: 'LIGHT_AGILE',
      baseHitstopSec: 0.042,
      strikeHitstopSec: 0.030,
      ribbonSpanScale: 0.84,
      cameraImpulseScale: 0.85,
      sparkScale: 0.85,
      sparkFlareBonus: 0,
      sfxPitchScale: 1.14,
      clipSpeedScale: 1.08,
      specialFeedback: id === 'wpn_20' ? 'LADY_FINGER' : null,
    });
  }

  return Object.freeze({
    weightClass: 'MEDIUM',
    weightTier: 'BALANCED_SWORD',
    baseHitstopSec: 0.058,
    strikeHitstopSec: 0.044,
    ribbonSpanScale: 1.05,
    cameraImpulseScale: 1.00,
    sparkScale: 1.00,
    sparkFlareBonus: 0,
    sfxPitchScale: 1.00,
    clipSpeedScale: 1.00,
    specialFeedback: null,
  });
}

/**
 * Cycle 05 Forward-Kinematics 3D Blade-to-Hurtbox Apex Frame Sync Table:
 * Maps every player directional `Slash_*` clip, 3-tier `Combo_Finish_*`, `Stab_Thrust`, `Super_Strike`,
 * and Lamp Court Boss signature clip (`Keeper_Helio_Tempest`, `Bellman_Hydraulic_Slam`, `Cantor_Mirror_Fury`)
 * to its exact measured maximum forward 3D blade-extension fraction (`apexFrac = t_apex / clipDur`)
 * and pre-apex ribbon sweep lead fraction (`leadFrac`).
 */
export const STRIKE_CLIP_APEX_SPECS = Object.freeze({
  // 8-Way Player & Wrecker Directional Slashes (Elden Ring 0.289 chamber -> 0.436 whip apex -> 0.672 pose-hold)
  Slash_L2R: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_R2L: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_U2D: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_D2U: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_UL2DR: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_Diag_UL2DR: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_UR2DL: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_Diag_UR2DL: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_DL2UR: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_Diag_DL2UR: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_DR2UL: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),
  Slash_Diag_DR2UL: Object.freeze({ apexFrac: 0.436, leadFrac: 0.289, overshootHoldFrac: 0.672, hitstopScale: 0.52 }),

  // 3-Tier Combo Finishers, Perfect-Parry Riposte, Weak-Point Stab & Super Flurry Strike
  Combo_Finish_Huge: Object.freeze({ apexFrac: 0.350, leadFrac: 0.195, overshootHoldFrac: 0.572, hitstopScale: 1.00 }),
  Combo_Finish_Mega: Object.freeze({ apexFrac: 0.550, leadFrac: 0.380, overshootHoldFrac: 0.699, hitstopScale: 1.55 }),
  Combo_Finish_Ultra: Object.freeze({ apexFrac: 0.792, leadFrac: 0.600, overshootHoldFrac: 0.840, hitstopScale: 2.32 }),
  Combo_Finish_Heavy: Object.freeze({ apexFrac: 0.580, leadFrac: 0.400, overshootHoldFrac: 0.740, hitstopScale: 1.00 }),
  Parry_Counter_Slash: Object.freeze({ apexFrac: 0.520, leadFrac: 0.340, overshootHoldFrac: 0.740, hitstopScale: 1.72 }),
  Stab_Thrust: Object.freeze({ apexFrac: 0.450, leadFrac: 0.280, overshootHoldFrac: 0.641, hitstopScale: 1.12 }),
  Super_Strike: Object.freeze({ apexFrac: 0.167, altApexFrac: 0.850, leadFrac: 0.055, overshootHoldFrac: 0.890, hitstopScale: 0.72 }),
  Magic_Cast_Rune: Object.freeze({ apexFrac: 0.320, leadFrac: 0.140, overshootHoldFrac: 0.620, hitstopScale: 0.0 }),

  // Lamp Court Boss Signature Finisher Clips & Wrecker Attacks (`foe_01..28.glb`)
  Foe_Shield_Bash_Kick: Object.freeze({ apexFrac: 0.580, leadFrac: 0.406, overshootHoldFrac: 0.725, hitstopScale: 0.95 }),
  Foe_Unblockable_Sky_Cleave: Object.freeze({ apexFrac: 0.642, leadFrac: 0.420, overshootHoldFrac: 0.790, hitstopScale: 1.35 }),
  Keeper_Helio_Tempest: Object.freeze({ apexFrac: 0.655, leadFrac: 0.480, overshootHoldFrac: 0.785, hitstopScale: 1.25 }),
  Bellman_Hydraulic_Slam: Object.freeze({ apexFrac: 0.605, leadFrac: 0.440, overshootHoldFrac: 0.750, hitstopScale: 1.35 }),
  Cantor_Mirror_Fury: Object.freeze({ apexFrac: 0.680, leadFrac: 0.500, overshootHoldFrac: 0.815, hitstopScale: 1.20 }),
  Keeper_Lens_Flurry: Object.freeze({ apexFrac: 0.720, leadFrac: 0.560, overshootHoldFrac: 0.840, hitstopScale: 1.20 }),
  Giant_Overhead_Smash: Object.freeze({ apexFrac: 0.580, leadFrac: 0.400, overshootHoldFrac: 0.730, hitstopScale: 1.30 }),
  Giant_Pillar_Sweep: Object.freeze({ apexFrac: 0.560, leadFrac: 0.380, overshootHoldFrac: 0.720, hitstopScale: 1.20 }),
  Dual_Cross_Scissor: Object.freeze({ apexFrac: 0.540, leadFrac: 0.360, overshootHoldFrac: 0.680, hitstopScale: 1.05 }),
  Attack_Shield_Bash: Object.freeze({ apexFrac: 0.600, leadFrac: 0.420, overshootHoldFrac: 0.740, hitstopScale: 0.90 }),
  Attack_Kick_Roundhouse: Object.freeze({ apexFrac: 0.360, leadFrac: 0.200, overshootHoldFrac: 0.560, hitstopScale: 0.85 }),
  Attack_Punch_Backhand: Object.freeze({ apexFrac: 0.460, leadFrac: 0.300, overshootHoldFrac: 0.640, hitstopScale: 0.85 }),
});

export const LOST_ARK_ELDEN_RING_KINETIC_SPEC = Object.freeze({
  coilVelocityMult: 0.44,
  chamberHoldVelocityMult: 0.16,
  whipApexVelocityMult: 2.38,
  poseHoldVelocityMult: 0.20,
  settleVelocityMult: 0.84,
  riposteSlowMoSec: 0.14,
  riposteSlowMoScale: 0.38,
});

export function computeFoeDelayedCoilCurve(windupFrac01 = 0, floorTier = 'LIGHT') {
  const u = Math.max(0, Math.min(1, Number(windupFrac01) || 0));
  const isHeavy = floorTier === 'UNBLOCKABLE_HEAVY';
  const holdEnd = isHeavy ? 0.74 : floorTier === 'SHIELD_BREAK_KICK' ? 0.70 : 0.66;
  if (u < 0.34) {
    const k = u / 0.34;
    return Object.freeze({
      phase: 'COIL_GATHER',
      tension01: +(0.30 + 0.62 * k * (2 - k)).toFixed(4),
      playbackRateMult: +(0.82 - 0.34 * k).toFixed(4),
    });
  }
  if (u <= holdEnd) {
    const k = (u - 0.34) / Math.max(0.05, holdEnd - 0.34);
    return Object.freeze({
      phase: 'ELDEN_CHAMBER_HOLD',
      tension01: +(0.92 + 0.08 * Math.sin(k * Math.PI * 0.5)).toFixed(4),
      playbackRateMult: isHeavy ? 0.18 : 0.22,
    });
  }
  const k = (u - holdEnd) / Math.max(0.05, 1 - holdEnd);
  return Object.freeze({
    phase: 'WHIP_IGNITION',
    tension01: +(1.0 - 0.22 * k * k).toFixed(4),
    playbackRateMult: +(0.45 + (isHeavy ? 2.05 : 1.85) * k * k).toFixed(4),
  });
}

export function computeStrikeKineticFeelCurve(normFrac01 = 0, clipName = 'Slash_L2R') {
  const u = Math.max(0, Math.min(1, Number(normFrac01) || 0));
  const p = resolveExaggeratedChoreographyProfile(clipName);
  const s = LOST_ARK_ELDEN_RING_KINETIC_SPEC;
  let phase = 'GUARD_SETTLE';
  let velocityMult = s.settleVelocityMult;
  let overshootWeight01 = 0;

  if (u <= p.coilPeakFrac) {
    phase = 'COIL_GATHER';
    velocityMult = s.coilVelocityMult;
  } else if (u <= p.chamberHoldEndFrac) {
    phase = 'CHAMBER_HOLD';
    velocityMult = s.chamberHoldVelocityMult;
  } else if (u <= p.overshootStartFrac) {
    phase = 'LOST_ARK_WHIP';
    const mid = 0.5 * (p.chamberHoldEndFrac + p.overshootStartFrac);
    const half = Math.max(0.04, 0.5 * (p.overshootStartFrac - p.chamberHoldEndFrac));
    const bell = Math.max(0, 1 - Math.pow((u - mid) / half, 2));
    velocityMult = +(0.95 + (s.whipApexVelocityMult - 0.95) * bell).toFixed(4);
    overshootWeight01 = u >= p.whipApexFrac ? +((u - p.whipApexFrac) / Math.max(0.03, p.overshootStartFrac - p.whipApexFrac)).toFixed(4) : 0;
  } else if (u <= p.poseHoldEndFrac) {
    phase = 'HEROIC_POSE_HOLD';
    velocityMult = s.poseHoldVelocityMult;
    overshootWeight01 = 1;
  } else {
    const k = (u - p.poseHoldEndFrac) / Math.max(0.05, 1 - p.poseHoldEndFrac);
    overshootWeight01 = +(1 - k * k * (3 - 2 * k)).toFixed(4);
  }

  return Object.freeze({
    phase,
    velocityMult,
    overshootWeight01,
    whipToHoldContrast: +(s.whipApexVelocityMult / s.poseHoldVelocityMult).toFixed(3),
    profile: p,
  });
}

const DEFAULT_STRIKE_APEX_SPEC = Object.freeze({
  apexFrac: 0.420,
  leadFrac: 0.260,
  hitstopScale: 0.48,
});

export function resolveStrikeApexSpec(clipName) {
  if (!clipName) return DEFAULT_STRIKE_APEX_SPEC;
  if (STRIKE_CLIP_APEX_SPECS[clipName]) return STRIKE_CLIP_APEX_SPECS[clipName];
  const normalized = String(clipName).replace('_Diag_', '_');
  return STRIKE_CLIP_APEX_SPECS[normalized] || DEFAULT_STRIKE_APEX_SPEC;
}

/**
 * Cycle 07 Musical 5-Hit Combo Crescendo Tempo & Pitch Profile (`BREAK_STUN_WINDOW`):
 * Accelerates consecutive combo slashes (`1.00x -> 1.05x -> 1.10x -> 1.16x` before the weighty
 * `0.20x` slow-mo `ULTRA` slam!) and climbs `slash_whoosh` pitch `+4%` per consecutive hit (`+0%..+16%`).
 */
export const COMBO_CRESCENDO_SPEED_STEPS = Object.freeze([1.00, 1.05, 1.10, 1.16]);

export function computeComboCrescendoProfile(comboRes = {}, inSuperFlurry = false) {
  const hitNum = Math.max(1, Number(comboRes?.hitNumber) || 1);
  const isFinisher = Boolean(comboRes?.isFinisher);
  const stepIdx = Math.min(COMBO_CRESCENDO_SPEED_STEPS.length - 1, hitNum - 1);
  const animSpeedMult = inSuperFlurry || isFinisher ? 1.00 : COMBO_CRESCENDO_SPEED_STEPS[stepIdx];
  const pitchMult = +(1.00 + 0.04 * Math.min(5, hitNum - 1)).toFixed(4);
  return Object.freeze({
    hitNumber: hitNum,
    animSpeedMult,
    pitchMult,
  });
}

/**
 * Cycle 17 Progressive Combo Escalation (`24 -> 38 -> 54 -> 70` Sparks, Progressive Hitstop / Camera Punch & Sub-Callouts):
 * Escalates steel impact spark count, visual hitstop freeze, camera punch impulse, and HUD sub-callouts across both
 * combo build-up hits (`Hit 1 -> Hit 2 -> 3-Hit BIG -> 4-Hit HUGE`) and finisher tiers (`3-Hit BIG/HUGE -> 4-Hit MEGA -> 5-Hit ULTRA`).
 */
export const COMBO_ESCALATION_SPARK_COUNTS = Object.freeze([24, 38, 54, 70]);

export function computeComboEscalationProfile(
  comboRes = {},
  weightProfile = {},
  inSuperFlurry = false
) {
  const hitNum = Math.max(1, Number(comboRes?.hitNumber) || 1);
  const isFinisher = Boolean(comboRes?.isFinisher);
  const rank = isFinisher
    ? Number(
        comboRes?.tierRank ||
          (comboRes?.tier === 'ULTRA' ? 3 : comboRes?.tier === 'MEGA' ? 2 : 1)
      )
    : 0;
  const baseHs = Number(weightProfile?.baseHitstopSec ?? 0.058);
  const strikeHs = Number(weightProfile?.strikeHitstopSec ?? +(baseHs * 0.76).toFixed(3));
  const camScale = Number(weightProfile?.cameraImpulseScale ?? 1.0);
  const sparkScale = Number(weightProfile?.sparkScale ?? 1.0);
  const sparkFlareBonus = Number(weightProfile?.sparkFlareBonus ?? 0);

  let baseSparkCount;
  let hitstopSec;
  let basePunch;
  let tierLabel;
  let subCalloutText = null;
  let subCalloutTone = null;

  if (inSuperFlurry) {
    baseSparkCount = 36;
    hitstopSec = +(baseHs * 0.72).toFixed(3);
    basePunch = 0.24;
    tierLabel = 'SUPER';
  } else if (isFinisher) {
    if (rank >= 3) {
      baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[3]; // 70
      hitstopSec = +(baseHs * 2.32).toFixed(3);
      basePunch = 0.34 + 0.18 * 3; // 0.88
      tierLabel = 'ULTRA';
      subCalloutText = '5-HIT ULTRA COMBO! (3.0x)';
      subCalloutTone = 'gold';
    } else if (rank === 2) {
      baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[2]; // 54
      hitstopSec = +(baseHs * 1.55).toFixed(3);
      basePunch = 0.34 + 0.18 * 2; // 0.70
      tierLabel = 'MEGA';
      subCalloutText = '4-HIT MEGA COMBO! (2.5x)';
      subCalloutTone = 'cyan';
    } else {
      baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[1]; // 38
      hitstopSec = +baseHs.toFixed(3);
      basePunch = 0.34 + 0.18 * 1; // 0.52
      tierLabel = 'BIG';
      subCalloutText = '3-HIT BIG COMBO! (2.0x)';
      subCalloutTone = 'gold';
    }
  } else if (hitNum >= 4) {
    baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[2]; // 54
    hitstopSec = +(strikeHs * 1.36).toFixed(3);
    basePunch = 0.34;
    tierLabel = 'HUGE_BUILDUP';
    subCalloutText = '4-HIT HUGE COMBO!';
    subCalloutTone = 'cyan';
  } else if (hitNum === 3) {
    baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[1]; // 38
    hitstopSec = +(strikeHs * 1.23).toFixed(3);
    basePunch = 0.27;
    tierLabel = 'BIG_BUILDUP';
    subCalloutText = '3-HIT BIG COMBO!';
    subCalloutTone = 'gold';
  } else if (hitNum === 2) {
    baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[0]; // 24
    hitstopSec = +(strikeHs * 1.11).toFixed(3);
    basePunch = 0.21;
    tierLabel = 'CHAIN_2';
    subCalloutText = '2-HIT COMBO';
    subCalloutTone = 'silver';
  } else {
    baseSparkCount = COMBO_ESCALATION_SPARK_COUNTS[0]; // 24
    hitstopSec = +strikeHs.toFixed(3);
    basePunch = 0.16;
    tierLabel = 'SINGLE';
  }

  const sparkCount = Math.max(
    12,
    Math.round(baseSparkCount * sparkScale) + sparkFlareBonus
  );

  return Object.freeze({
    hitNumber: hitNum,
    isFinisher,
    tierRank: rank,
    tierLabel,
    weightTier: weightProfile?.weightTier || 'BALANCED_SWORD',
    sparkCount,
    sparkScale,
    sparkFlareBonus,
    hitstopSec,
    cameraPunchStrength: +(basePunch * camScale).toFixed(4),
    subCalloutText,
    subCalloutTone,
  });
}

/**
 * Cycle 17 3D Boss `<35%` Rage / Phase-2 Lamp Court Enrage Aura Resolver (`setBossEnrageAura`):
 *   - `foe_07` Phase 2 -> `'HELIO_AEGIS'`
 *   - `foe_28` `<50%` HP -> `'MECH_ARC'`
 *   - `foe_08` `<50%` HP -> `'VOID_VIOLET'`
 *   - Any Wrecker `<35%` HP -> `'RAGE_CRIMSON'`
 *   - Otherwise (or defeated / post-KO / victory / defeat) -> `{ intensity: 0.0, palette: null }`
 */
export const BOSS_ENRAGE_AURA_PALETTES = Object.freeze({
  HELIO_AEGIS: 'HELIO_AEGIS',
  MECH_ARC: 'MECH_ARC',
  VOID_VIOLET: 'VOID_VIOLET',
  RAGE_CRIMSON: 'RAGE_CRIMSON',
});

/**
 * Prologue (NODE_00) is unloseable by design: the Shingle Reeve's scripted
 * enrage -> disarm climax starts on whichever comes first: the player landing
 * the counter hits, hero HP falling to `lowHPFraction`, or `timeLimitSec` of
 * fighting. A blow that would kill the hero before then is clamped to 1 HP and
 * starts the climax instead of BATTLE_DEFEAT.
 */
export const PROLOGUE_SAFETY_SPEC = Object.freeze({
  lowHPFraction: 0.35,
  timeLimitSec: 45.0,
});

export const PROLOGUE_ENRAGE_OVERDRIVE_CHAIN = Object.freeze([
  Object.freeze({
    moveName: 'Enraged Crimson Forehand Cleave',
    animClip: 'Slash_UL2DR',
    attackCategory: 'WEAPON_LIGHT',
    trajectory: 'UL -> DR',
    windupDurationSec: 0.56,
    enrageAnimSpeed: 1.48,
    parryable: false,
    blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
    shattersShieldOnBlock: true,
    isPrologueEnrageStrike: true,
    enrageStrikeIndex: 1,
    damageMultiplier: 1.55,
    shieldDrainPoints: 99,
    validDodges: Object.freeze(['LEFT']),
    triggersBreakOnDefense: Object.freeze({ parry: false, dodge: false, block: false }),
  }),
  Object.freeze({
    moveName: 'Enraged Reverse Greatsword Sweep',
    animClip: 'Slash_R2L',
    attackCategory: 'WEAPON_LIGHT',
    trajectory: 'R -> L',
    windupDurationSec: 0.54,
    enrageAnimSpeed: 1.56,
    parryable: false,
    blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
    shattersShieldOnBlock: true,
    isPrologueEnrageStrike: true,
    enrageStrikeIndex: 2,
    damageMultiplier: 1.75,
    shieldDrainPoints: 99,
    validDodges: Object.freeze(['RIGHT']),
    triggersBreakOnDefense: Object.freeze({ parry: false, dodge: false, block: false }),
  }),
  Object.freeze({
    moveName: 'Unstoppable Snuffer Disarm Sweep',
    animClip: 'Combo_Finish_Heavy',
    attackCategory: 'WEAPON_HEAVY',
    trajectory: 'Up -> Down',
    windupDurationSec: 0.64,
    enrageAnimSpeed: 1.65,
    isChop: true,
    isFinalChainPip: true,
    parryable: false,
    blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
    shattersShieldOnBlock: true,
    isPrologueEnrageStrike: true,
    isUnstoppableDisarmCleave: true,
    enrageStrikeIndex: 3,
    damageMultiplier: 2.40,
    shieldDrainPoints: 99,
    validDodges: Object.freeze([]),
    triggersBreakOnDefense: Object.freeze({ parry: false, dodge: false, block: false }),
  }),
]);

export function resolveBossEnrageAuraState(foe = {}, fsmState = null) {
  if (
    !foe ||
    !Number.isFinite(foe.hp) ||
    !Number.isFinite(foe.maxHP) ||
    foe.hp <= 0 ||
    foe.maxHP <= 0 ||
    fsmState === DUEL_STATES.FINISHING_BONUS_PHASE ||
    fsmState === DUEL_STATES.VICTORY_SUMMARY ||
    fsmState === DUEL_STATES.PLAYER_DEFEAT
  ) {
    return Object.freeze({ intensity: 0.0, palette: null });
  }

  if (foe.prologueEnrageOverdrive) {
    return Object.freeze({
      intensity: 1.0,
      palette: BOSS_ENRAGE_AURA_PALETTES.RAGE_CRIMSON,
    });
  }

  const hpRatio = Math.max(0, Math.min(1, foe.hp / foe.maxHP));
  const foeId = String(foe.id || '').trim();

  if ((foeId === 'foe_07' || foe.isKeeper) && foe.keeperPhase2) {
    const t = 1.0 - Math.min(1.0, hpRatio / 0.35);
    return Object.freeze({
      intensity: +Math.min(1.0, Math.max(0.78, 0.78 + 0.22 * t)).toFixed(4),
      palette: BOSS_ENRAGE_AURA_PALETTES.HELIO_AEGIS,
    });
  }

  if (foeId === 'foe_28' && hpRatio < 0.50) {
    const t = (0.50 - hpRatio) / 0.50;
    return Object.freeze({
      intensity: +Math.min(1.0, Math.max(0.68, 0.68 + 0.32 * t)).toFixed(4),
      palette: BOSS_ENRAGE_AURA_PALETTES.MECH_ARC,
    });
  }

  if ((foeId === 'foe_08' || foe.isCantor) && hpRatio < 0.50) {
    const t = (0.50 - hpRatio) / 0.50;
    return Object.freeze({
      intensity: +Math.min(1.0, Math.max(0.68, 0.68 + 0.32 * t)).toFixed(4),
      palette: BOSS_ENRAGE_AURA_PALETTES.VOID_VIOLET,
    });
  }

  if (hpRatio < 0.35) {
    const t = (0.35 - hpRatio) / 0.35;
    return Object.freeze({
      intensity: +Math.min(1.0, Math.max(0.62, 0.62 + 0.38 * t)).toFixed(4),
      palette: BOSS_ENRAGE_AURA_PALETTES.RAGE_CRIMSON,
    });
  }

  return Object.freeze({ intensity: 0.0, palette: null });
}

/**
 * Cycle 10 Material-Aware Shield Impact Foley Classifier (`'WOOD' | 'BONE' | 'STEEL' | 'ENERGY'`):
 * Infers acoustic material class across all 29 canonical Ebbsworn shields (`shd_01..shd_29`) from ID,
 * name, tags, and `visualRecipe` (`reliefMotif` / `shieldShape` / `emissiveIntensity`).
 */
export function classifyShieldMaterial(shieldItem) {
  if (!shieldItem) return 'WOOD';
  const id = String(typeof shieldItem === 'string' ? shieldItem : shieldItem.id || '').toLowerCase();
  const name = String(typeof shieldItem === 'object' ? shieldItem.name || '' : '').toLowerCase();
  const tags = Array.isArray(shieldItem?.tags) ? shieldItem.tags.join(' ').toLowerCase() : '';
  const rec = typeof shieldItem === 'object' ? shieldItem.visualRecipe || {} : {};
  const motif = String(rec.reliefMotif || '').toLowerCase();
  const shape = String(rec.shieldShape || '').toLowerCase();
  const emissiveIntensity = Number(rec.emissiveIntensity ?? 0);
  const blob = `${id} ${name} ${tags} ${motif} ${shape}`;

  // 1. ENERGY (`shd_28` Tempest, `shd_29` Drowned Porthole, `shd_24` Basalt Hex, `shd_12` Sunstorm, `shd_09` Supreme)
  if (
    id === 'shd_28' ||
    id === 'shd_29' ||
    id === 'shd_24' ||
    id === 'shd_12' ||
    id === 'shd_09' ||
    emissiveIntensity >= 1.6 ||
    /tempest|energy|hologram|plasma|scifi|honeycomb_energy|tri_ward|sunstorm/.test(blob)
  ) {
    return 'ENERGY';
  }

  // 2. BONE (`shd_05` Osseous, `shd_25` Leviathan Scale, `shd_22` Terrapin, `shd_19` Gnash)
  if (
    id === 'shd_05' ||
    id === 'shd_25' ||
    id === 'shd_22' ||
    id === 'shd_19' ||
    /bone|osseous|leviathan|skull|ribcage|carapace|scute|fanged_maw|beast_jaws/.test(blob)
  ) {
    return 'BONE';
  }

  // 3. WOOD (`shd_01` Hatch Cover, `shd_15` Rudder Blade)
  if (
    id === 'shd_01' ||
    id === 'shd_15' ||
    /wooden|wood|oak_planks|plank|timber|nordic_round/.test(blob)
  ) {
    return 'WOOD';
  }

  // 4. Forged STEEL / Plate / Obsidian / Iron default
  return 'STEEL';
}

/**
 * Exact Ebbsworn Directional Dodge Matrix (`01` Sec 4.1 & `04` Sec 4.2).
 * - High-origin swings (`L -> R`, `UL -> DR`): Dodge LEFT (toward high origin)
 * - High-origin swings (`R -> L`, `UR -> DL`): Dodge RIGHT (toward high origin)
 * - Low rising scoops (`DL -> UR`, `L -> Center` stomp): Dodge RIGHT (away from low scoop)
 * - Low rising scoops (`DR -> UL`): Dodge LEFT (away from low scoop)
 * - Centered overheads/uppercuts/thrusts/bashes/stomps (`Up -> Down`, `Down -> Up`, `Center`): BOTH
 * - Tracking gut-punch / double-arm clap: NEITHER (`[]`, must Block!)
 */
export function resolveValidDodgesForSwing(swingSpec = {}) {
  if (Array.isArray(swingSpec.validDodges)) {
    return swingSpec.validDodges;
  }
  const parsed = resolveEnemySwingTrajectory(
    swingSpec.trajectory ?? swingSpec.swingTravelDir ?? 'Up -> Down'
  );
  if (parsed.isTrackingAllSides) {
    return [];
  }
  if (parsed.isLowScoopOriginLeft) {
    return ['RIGHT'];
  }
  if (parsed.isLowScoopOriginRight) {
    return ['LEFT'];
  }
  if (parsed.isCentered || parsed.travelDir === DIR.D || parsed.travelDir === DIR.U) {
    return ['LEFT', 'RIGHT'];
  }
  switch (parsed.travelDir) {
    case DIR.R: // L -> R
    case DIR.DR: // UL -> DR
      return ['LEFT'];
    case DIR.L: // R -> L
    case DIR.DL: // UR -> DL
      return ['RIGHT'];
    case DIR.UR: // DL -> UR (low-left scoop rising high-right)
      return ['RIGHT'];
    case DIR.UL: // DR -> UL (low-right scoop rising high-left)
      return ['LEFT'];
    default:
      return ['LEFT', 'RIGHT'];
  }
}

/**
 * Cycle 19 Canonical 8-Octant Directional Sword-Slash & Opposing Parry Matrix (`0°..315°` in `45°` steps).
 */
export const CANONICAL_EIGHT_OCTANTS = Object.freeze([
  Object.freeze({
    dir: DIR.R,
    dirCode: 'R',
    slashCode: 'L2R',
    trajectory: 'L -> R',
    animClip: DIR_ANIM_CLIPS[DIR.R],
    resolvedGlbClip: 'Slash_L2R',
    centerAngleDeg: 0,
    unitVector: DIR_VECTORS[DIR.R],
    opposingDir: DIR.L,
    opposingSlashCode: 'R2L',
  }),
  Object.freeze({
    dir: DIR.UR,
    dirCode: 'UR',
    slashCode: 'DL2UR',
    trajectory: 'DL -> UR',
    animClip: DIR_ANIM_CLIPS[DIR.UR],
    resolvedGlbClip: 'Slash_DL2UR',
    centerAngleDeg: 45,
    unitVector: DIR_VECTORS[DIR.UR],
    opposingDir: DIR.DL,
    opposingSlashCode: 'UR2DL',
  }),
  Object.freeze({
    dir: DIR.U,
    dirCode: 'U',
    slashCode: 'D2U',
    trajectory: 'Down -> Up',
    animClip: DIR_ANIM_CLIPS[DIR.U],
    resolvedGlbClip: 'Slash_D2U',
    centerAngleDeg: 90,
    unitVector: DIR_VECTORS[DIR.U],
    opposingDir: DIR.D,
    opposingSlashCode: 'U2D',
  }),
  Object.freeze({
    dir: DIR.UL,
    dirCode: 'UL',
    slashCode: 'DR2UL',
    trajectory: 'DR -> UL',
    animClip: DIR_ANIM_CLIPS[DIR.UL],
    resolvedGlbClip: 'Slash_DR2UL',
    centerAngleDeg: 135,
    unitVector: DIR_VECTORS[DIR.UL],
    opposingDir: DIR.DR,
    opposingSlashCode: 'UL2DR',
  }),
  Object.freeze({
    dir: DIR.L,
    dirCode: 'L',
    slashCode: 'R2L',
    trajectory: 'R -> L',
    animClip: DIR_ANIM_CLIPS[DIR.L],
    resolvedGlbClip: 'Slash_R2L',
    centerAngleDeg: 180,
    unitVector: DIR_VECTORS[DIR.L],
    opposingDir: DIR.R,
    opposingSlashCode: 'L2R',
  }),
  Object.freeze({
    dir: DIR.DL,
    dirCode: 'DL',
    slashCode: 'UR2DL',
    trajectory: 'UR -> DL',
    animClip: DIR_ANIM_CLIPS[DIR.DL],
    resolvedGlbClip: 'Slash_UR2DL',
    centerAngleDeg: -135,
    unitVector: DIR_VECTORS[DIR.DL],
    opposingDir: DIR.UR,
    opposingSlashCode: 'DL2UR',
  }),
  Object.freeze({
    dir: DIR.D,
    dirCode: 'D',
    slashCode: 'U2D',
    trajectory: 'Up -> Down',
    animClip: DIR_ANIM_CLIPS[DIR.D],
    resolvedGlbClip: 'Slash_U2D',
    centerAngleDeg: -90,
    unitVector: DIR_VECTORS[DIR.D],
    opposingDir: DIR.U,
    opposingSlashCode: 'D2U',
  }),
  Object.freeze({
    dir: DIR.DR,
    dirCode: 'DR',
    slashCode: 'UL2DR',
    trajectory: 'UL -> DR',
    animClip: DIR_ANIM_CLIPS[DIR.DR],
    resolvedGlbClip: 'Slash_UL2DR',
    centerAngleDeg: -45,
    unitVector: DIR_VECTORS[DIR.DR],
    opposingDir: DIR.UL,
    opposingSlashCode: 'DR2UL',
  }),
]);

export const PARRY_ANGLE_TOLERANCE_SPEC = Object.freeze({
  humanThumbVarianceDeg: 22.0,
  octantHalfSectorDeg: 22.5,
  opposingConeHalfAngleDeg: 45.0,
  minOpposingDot: -COS_45_DEG,
});

const COMPACT_SLASH_CODE_TO_DIR = Object.freeze({
  L2R: DIR.R,
  DL2UR: DIR.UR,
  D2U: DIR.U,
  DR2UL: DIR.UL,
  R2L: DIR.L,
  UR2DL: DIR.DL,
  U2D: DIR.D,
  UL2DR: DIR.DR,
});

/**
 * Classifies any continuous 2D logical swipe `(dx, dyUp)` (`+X` Right, `+Y` Up) into one of
 * the 8 canonical octants (`±22.5°` half-sectors cleanly covering `±22°` human thumb variance).
 */
export function classifySwipeVectorToOctant(dx, dyUp) {
  const norm = normalize2D(dx, dyUp);
  if (norm.length < 1e-8) {
    return {
      valid: false,
      dir: null,
      dirCode: null,
      dirName: null,
      slashCode: null,
      animClip: null,
      resolvedGlbClip: null,
      vector: { x: 0, y: 0 },
      snappedVector: null,
      angleDeg: 0,
    };
  }
  const dir = quantizeAngleToDir8(norm.x, norm.y);
  const spec = CANONICAL_EIGHT_OCTANTS[dir];
  const angleDeg = +((Math.atan2(norm.y, norm.x) * 180) / Math.PI).toFixed(4);
  return {
    valid: true,
    dir,
    dirCode: DIR_CODES[dir],
    dirName: DIR_NAMES[dir],
    slashCode: spec.slashCode,
    animClip: spec.animClip,
    resolvedGlbClip: spec.resolvedGlbClip,
    vector: { x: norm.x, y: norm.y },
    snappedVector: spec.unitVector,
    angleDeg,
  };
}

/**
 * Resolves enemy swing trajectory from arrow strings (`'L -> R'`, `'UL -> DR'`), compact slash
 * codes (`'L2R'`, `'UL2DR'`, `'Slash_Diag_UL2DR'`), numeric `DIR` (`0..7`), or swing objects.
 */
export function resolveEnemySwingTrajectory(swingOrTrajectory) {
  const rawInput =
    swingOrTrajectory && typeof swingOrTrajectory === 'object'
      ? (swingOrTrajectory.trajectory ?? swingOrTrajectory.swingTravelDir ?? DIR.D)
      : swingOrTrajectory;

  if (typeof rawInput === 'string') {
    const cleaned = rawInput
      .trim()
      .toUpperCase()
      .replace(/^SLASH_DIAG_/, '')
      .replace(/^SLASH_/, '')
      .replace(/\s+/g, '');
    if (cleaned in COMPACT_SLASH_CODE_TO_DIR) {
      const travelDir = COMPACT_SLASH_CODE_TO_DIR[cleaned];
      return {
        travelDir,
        originDir: oppositeDir(travelDir),
        vector: unitVectorForDir(travelDir),
        isCentered: travelDir === DIR.U || travelDir === DIR.D,
        isTrackingAllSides: false,
      };
    }
  }
  return parseEnemyTrajectory(rawInput);
}

/**
 * Exact Ebbsworn Parry Vector & Human-Angle (`±22°` inside `±45°` cone) Evaluator (`01` Sec 4.3):
 * - Canonical Opposing Parry (`strictOpposingOnly = true` default):
 *     `dot(norm(U_player), norm(U_enemy)) <= -cos(45°)` (`<= 45°` off exact opposing counter-vector).
 *     Guarantees `100%` success across all `±22°` human thumb-angle variance on all 8 octants while
 *     cleanly rejecting BOTH perpendicular (`90°`) AND same-direction (`180°` wrong-way) swipes!
 * - Optional Legacy Colinear Mode (`strictOpposingOnly = false`): `abs(dot) >= cos(45°)`.
 * - Special Center Impale Thrust (`Chain B2 Hit 5`, `GK-2 Hit 5`): `DIR.L` or `DIR.R` side-swat deflects!
 */
export function isSwingParryable(swingSpec = {}) {
  if (!swingSpec || swingSpec.parryable === false) return false;
  const cat = String(swingSpec.attackCategory || 'WEAPON_LIGHT').toUpperCase();
  if (
    cat === 'SHIELD_BASH' ||
    cat === 'BODY_KICK_STOMP' ||
    cat === 'BODY_PUNCH_SWEEP' ||
    cat === 'GRAB_BITE' ||
    cat === 'FOOT_STOMP' ||
    cat === 'BODY_KICK' ||
    cat === 'BODY_PUNCH'
  ) {
    return false;
  }
  const parsed = resolveEnemySwingTrajectory(swingSpec);
  return Boolean(parsed.isCenterThrust || parsed.travelDir !== null);
}

export function evaluateParryAngle(
  playerSwipeVec,
  swingSpec = {},
  { strictOpposingOnly = true } = {}
) {
  const parryable = isSwingParryable(swingSpec);
  if (
    !playerSwipeVec ||
    !Number.isFinite(playerSwipeVec.x) ||
    !Number.isFinite(playerSwipeVec.y)
  ) {
    return {
      valid: false,
      parryable,
      dot: 0,
      deviationFromOpposingDeg: 180,
      enemyTravelDir: null,
      idealOpposingDir: null,
      reason: 'ZERO_VECTOR',
    };
  }

  const normP = normalize2D(playerSwipeVec.x, playerSwipeVec.y);
  if (normP.length < 1e-8) {
    return {
      valid: false,
      parryable,
      dot: 0,
      deviationFromOpposingDeg: 180,
      enemyTravelDir: null,
      idealOpposingDir: null,
      reason: 'ZERO_VECTOR',
    };
  }

  if (!parryable) {
    return {
      valid: false,
      parryable: false,
      dot: 0,
      deviationFromOpposingDeg: 180,
      enemyTravelDir: null,
      idealOpposingDir: null,
      reason: 'UNPARRYABLE_SWING',
    };
  }

  const parsed = resolveEnemySwingTrajectory(swingSpec);
  if (parsed.isCenterThrust) {
    const absX = Math.abs(normP.x);
    const valid = absX >= COS_45_DEG - 1e-6;
    const devDeg = +((Math.acos(Math.max(-1, Math.min(1, absX))) * 180) / Math.PI).toFixed(4);
    return {
      valid,
      parryable: true,
      dot: -absX,
      deviationFromOpposingDeg: devDeg,
      enemyTravelDir: null,
      idealOpposingDir: normP.x >= 0 ? DIR.R : DIR.L,
      reason: valid ? 'VALID_CENTER_SIDE_PARRY' : 'PERPENDICULAR_OR_OUTSIDE_CONE',
    };
  }

  if (parsed.travelDir === null) {
    return {
      valid: false,
      parryable: false,
      dot: 0,
      deviationFromOpposingDeg: 180,
      enemyTravelDir: null,
      idealOpposingDir: null,
      reason: 'UNPARRYABLE_SWING',
    };
  }

  const normE = normalize2D(parsed.vector.x, parsed.vector.y);
  const d = Math.max(-1, Math.min(1, dot2D(normP, normE)));
  const deviationFromOpposingDeg = +(
    (Math.acos(Math.max(-1, Math.min(1, -d))) * 180) /
    Math.PI
  ).toFixed(4);
  const idealOpposingDir = oppositeDir(parsed.travelDir);

  if (d <= -COS_45_DEG + 1e-6) {
    return {
      valid: true,
      parryable: true,
      dot: +d.toFixed(6),
      deviationFromOpposingDeg,
      enemyTravelDir: parsed.travelDir,
      idealOpposingDir,
      reason: 'VALID_OPPOSING_PARRY',
    };
  }

  if (!strictOpposingOnly && d >= COS_45_DEG - 1e-6) {
    return {
      valid: true,
      parryable: true,
      dot: +d.toFixed(6),
      deviationFromOpposingDeg,
      enemyTravelDir: parsed.travelDir,
      idealOpposingDir,
      reason: 'VALID_COLINEAR_PARRY',
    };
  }

  return {
    valid: false,
    parryable: true,
    dot: +d.toFixed(6),
    deviationFromOpposingDeg,
    enemyTravelDir: parsed.travelDir,
    idealOpposingDir,
    reason: d >= COS_45_DEG - 1e-6 ? 'SAME_DIRECTION_WRONG_WAY' : 'PERPENDICULAR_OR_OUTSIDE_CONE',
  };
}

export function isValidParryVector(playerSwipeVec, swingSpec = {}, strictOpposingOnly = true) {
  return evaluateParryAngle(playerSwipeVec, swingSpec, { strictOpposingOnly }).valid;
}

/**
 * Compute Elemental Affinity Multiplier `M_elem` (`2.0x` Weak, `1.0x` Neutral, `0.5x` Resist, `0.0x` Immune).
 */
export function computeFoeElementMultiplier(element, foe = {}) {
  if (!element) return 0.0;
  const elem = String(element).toLowerCase();

  // the Keeper Lv 100+ is 100% IMMUNE to ALL Magic & Elemental damage!
  if (foe.immuneToAllElements || (foe.isKeeper && (foe.level ?? 50) >= 100)) {
    return 0.0;
  }
  // Construct immunity: Lamp-Engine / Buoy-Walker / Bellman immune to Poison & Drain (and Bellman to Ice/Shock)
  const immunities = (foe.immunities || []).map((e) => String(e).toLowerCase());
  if (immunities.includes(elem) || immunities.includes('all')) {
    return 0.0;
  }

  const weaknesses = (foe.weaknesses || []).map((e) => String(e).toLowerCase());
  if (weaknesses.includes(elem)) {
    // Allow explicit override (e.g. the Windlass 1.5x or standard 2.0x)
    if (foe.weaknessMultipliers && typeof foe.weaknessMultipliers[elem] === 'number') {
      return foe.weaknessMultipliers[elem];
    }
    return 2.0;
  }

  const resistances = (foe.resistances || []).map((e) => String(e).toLowerCase());
  if (resistances.includes(elem)) {
    return 0.5;
  }

  // Automatic opposing innate element rule (`Fire <-> Ice`, `Shock <-> Poison`, `Light <-> Dark`)
  const foeInnate = String(foe.innateElement || '').toLowerCase();
  if (foeInnate && ELEMENT_OPPOSITES[elem] === foeInnate) {
    return 2.0;
  }
  if (foeInnate && foeInnate === elem) {
    return 0.5;
  }

  return 1.0;
}

/**
 * Compute flat integer Shield Points drained on a successful block (`01` Sec 4.2).
 */
export function computeFlatShieldDrain(
  baseSwingShieldDrain = 1,
  ebbIndex = 1,
  hasBluntShieldMod = false
) {
  const effectiveBL = Math.max(1, Math.abs(ebbIndex));
  const raw = baseSwingShieldDrain + Math.floor(effectiveBL / 4);
  const divisor = hasBluntShieldMod ? 2 : 1;
  return Math.max(1, Math.floor(raw / divisor));
}

/**
 * Compute Ebbsworn Post-Battle Victory XP & Canonical `1/N` Equipped-Slot Mastery Split (`01` Sec 7.3 & `02` Sec 6.1).
 */
export function computeVictoryRewards({
  foeLevel = 1,
  battleDurationSec = 20,
  overkillHits = 0,
  maxComboTierReached = 0, // 0=None, 1=Huge, 2=Mega, 3=Ultra
  shieldHPEnd = 19,
  maxShieldHP = 19,
  supersUsed = 0,
  magicsUsed = 0,
  xpGearMultiplier = 1.0, // XP+ = 1.15/1.25, XP++ = 1.30/1.50
  goldPlusBonus = 0.0,
  equippedItems = [], // Array of 4 (no Ring) or 5 items: { slot, id, name, masteryXP, masteryTargetXP, xpGainMultiplier }
}) {
  const L = Math.max(1, foeLevel);
  const baseBattleXP = 75 + 35 * L;

  const bSpeed =
    0.30 * Math.max(0, Math.min(1, 1.0 - (battleDurationSec - 15.0) / 75.0));
  const bFinish =
    0.02 * Math.min(10, Math.max(0, overkillHits)) +
    0.05 * Math.max(0, Math.min(1, maxComboTierReached / 3));
  const bShield =
    maxShieldHP > 0 ? 0.15 * Math.max(0, Math.min(1, shieldHPEnd / maxShieldHP)) : 0;
  const bSuper = Math.min(0.15, 0.10 * Math.max(0, supersUsed));
  const bMagic = Math.min(0.15, 0.075 * Math.max(0, magicsUsed));

  const battleBonusXP = Math.floor(
    baseBattleXP * (bSpeed + bFinish + bShield + bSuper + bMagic)
  );
  const totalXP = Math.floor((baseBattleXP + battleBonusXP) * xpGearMultiplier);

  // Canonical Ebbsworn 1/N Slot Split (N = 4 without Ring, N = 5 with Ring)
  const activeSlots = equippedItems.filter(Boolean);
  const N = Math.max(1, activeSlots.length || 5);
  const baseSlotShare = Math.floor(totalXP / N);

  let characterXPGained = 0;
  let totalDiscardedRedXP = 0;
  let newlyMasteredSkillPoints = 0;

  const slotBreakdowns = activeSlots.map((item) => {
    const itemGainMult = item.xpGainMultiplier ?? 1.0;
    const slotShareXP = Math.floor(baseSlotShare * itemGainMult);
    const prevXP = item.masteryXP ?? 0;
    const targetXP = item.masteryTargetXP ?? 1000;
    const wasAlreadyMastered = prevXP >= targetXP;

    if (wasAlreadyMastered) {
      totalDiscardedRedXP += slotShareXP;
      return {
        slot: item.slot,
        id: item.id,
        name: item.name,
        slotShareXP,
        absorbedXP: 0,
        discardedRedXP: slotShareXP,
        newMasteryXP: targetXP,
        masteryTargetXP: targetXP,
        wasAlreadyMastered: true,
        justMastered: false,
      };
    }

    const remaining = Math.max(0, targetXP - prevXP);
    const absorbedXP = Math.min(slotShareXP, remaining);
    const discardedOverflow = Math.max(0, slotShareXP - absorbedXP);
    const newMasteryXP = prevXP + absorbedXP;
    const justMastered = newMasteryXP >= targetXP;

    characterXPGained += absorbedXP;
    if (justMastered) {
      newlyMasteredSkillPoints += 1;
    }

    return {
      slot: item.slot,
      id: item.id,
      name: item.name,
      slotShareXP,
      absorbedXP,
      discardedRedXP: discardedOverflow,
      newMasteryXP,
      masteryTargetXP: targetXP,
      wasAlreadyMastered: false,
      justMastered,
    };
  });

  const overkillGold = overkillHits * (5 + Math.floor(L * 0.8));
  const battleGoldDrop = Math.floor(
    (40 + 28 * L + 8 * Math.pow(L, 1.35) + overkillGold) * (1 + goldPlusBonus)
  );

  return {
    baseBattleXP,
    modifiers: {
      killSpeed: bSpeed,
      finishingBonus: bFinish,
      shieldRemaining: bShield,
      superUsed: bSuper,
      magicUsed: bMagic,
    },
    battleBonusXP,
    totalXP,
    occupiedSlotsCount: N,
    baseSlotShareXP: baseSlotShare,
    characterXPGained,
    totalDiscardedRedXP,
    newlyMasteredSkillPoints,
    slotBreakdowns,
    overkillGold,
    battleGoldDrop,
  };
}

/**
 * Cycle 24 Post-Duel Combat Craft Telemetry & Rank Evaluator (`S+ / S / A / B / C` + `+15%` Flawless Bonus Gold).
 * Keeps canonical 1/N XP splits 100% untouched while evaluating combat mastery and awarding
 * `flawlessBonusGold = Math.round(baseGold * 0.15)` on `flawlessVictory` (`damageTaken === 0`).
 */
export const COMBAT_GRADE_TIERS = Object.freeze(['S+', 'S', 'A', 'B', 'C']);

export function computeDuelPerformanceReport(metrics = {}) {
  const src = metrics && typeof metrics === 'object' ? metrics : {};
  const toNonNegInt = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : fallback;
  };

  const perfectParries = toNonNegInt(src.perfectParries, 0);
  const normalParries = toNonNegInt(src.normalParries, 0);
  const totalParries = Math.max(
    perfectParries + normalParries,
    toNonNegInt(src.parries, 0)
  );
  const parryBreaks = toNonNegInt(src.parryBreaks, 0);
  const dodgeBreaks = toNonNegInt(src.dodgeBreaks, 0);
  const totalDodges = Math.max(dodgeBreaks, toNonNegInt(src.dodges, 0));
  const shieldBlocks = toNonNegInt(src.shieldBlocks ?? src.blocks, 0);
  const stabsLanded = toNonNegInt(src.stabsLanded ?? src.stabs, 0);
  const clashWins = toNonNegInt(src.clashWins, 0);
  const magicCasts = toNonNegInt(src.magicCasts ?? src.magicsUsed, 0);
  const supersUsed = toNonNegInt(src.supersUsed, 0);
  const maxComboChain = toNonNegInt(src.maxComboChain, 0);

  const rawDamageTaken = Number(src.damageTaken ?? src.damageTakenHP ?? 0);
  const damageTaken = Number.isFinite(rawDamageTaken)
    ? Math.max(0, Math.round(rawDamageTaken))
    : 0;
  const flawlessVictory = damageTaken === 0;

  const maxPlayerHP = Math.max(
    1,
    Number.isFinite(Number(src.maxPlayerHP)) && Number(src.maxPlayerHP) > 0
      ? Number(src.maxPlayerHP)
      : 240
  );
  const hitsTaken =
    src.hitsTaken !== undefined && Number.isFinite(Number(src.hitsTaken))
      ? Math.max(0, Math.trunc(Number(src.hitsTaken)))
      : flawlessVictory
        ? 0
        : Math.max(1, Math.ceil(damageTaken / Math.max(1, maxPlayerHP * 0.25)));

  const masteryBreaks =
    src.masteryBreaks !== undefined && Number.isFinite(Number(src.masteryBreaks))
      ? Math.max(0, Math.trunc(Number(src.masteryBreaks)))
      : Math.max(parryBreaks, perfectParries) + dodgeBreaks + clashWins + stabsLanded;

  const rawDuration = Number(src.duelDurationSec ?? src.battleTimeSec ?? 0);
  const duelDurationSec = Number.isFinite(rawDuration)
    ? +Math.max(0, rawDuration).toFixed(2)
    : 0;

  const rawBaseGold = Number(src.baseGold ?? src.goldEarned ?? 0);
  const baseGold = Number.isFinite(rawBaseGold) ? Math.max(0, Math.round(rawBaseGold)) : 0;
  const flawlessBonusGold = flawlessVictory ? Math.round(baseGold * 0.15) : 0;

  const damageRatio = damageTaken / maxPlayerHP;
  const defensiveActions =
    totalParries + totalDodges + shieldBlocks + clashWins + stabsLanded;

  const baseSurvivalScore = Math.max(
    0,
    72 - hitsTaken * 10 - Math.round(Math.min(1.5, damageRatio) * 32)
  );
  const comboCraftBonus =
    maxComboChain >= 5
      ? 15
      : maxComboChain === 4
        ? 10
        : maxComboChain === 3
          ? 6
          : maxComboChain * 2;
  const masteryCraftBonus =
    perfectParries * 12 +
    normalParries * 7 +
    dodgeBreaks * 10 +
    Math.max(0, totalDodges - dodgeBreaks) * 4 +
    shieldBlocks * 4 +
    stabsLanded * 9 +
    clashWins * 11 +
    magicCasts * 5 +
    comboCraftBonus;
  const score = flawlessVictory
    ? 100
    : Math.max(0, Math.min(99, baseSurvivalScore + masteryCraftBonus));

  let grade = 'C';
  if (flawlessVictory || (masteryBreaks >= 3 && hitsTaken <= 1)) {
    grade = 'S+';
  } else if (
    (hitsTaken <= 2 &&
      damageRatio <= 0.35 &&
      (masteryBreaks >= 2 || totalParries >= 2 || maxComboChain >= 4)) ||
    (score >= 84 && hitsTaken <= 2)
  ) {
    grade = 'S';
  } else if (
    (hitsTaken <= 3 &&
      damageRatio <= 0.60 &&
      (defensiveActions >= 1 || maxComboChain >= 3)) ||
    (score >= 68 && hitsTaken <= 4)
  ) {
    grade = 'A';
  } else if ((hitsTaken <= 5 && damageRatio <= 0.85) || score >= 45) {
    grade = 'B';
  } else {
    grade = 'C';
  }

  const gradeLabel =
    grade === 'S+' && flawlessVictory ? 'S+ FLAWLESS' : `${grade} RANK`;

  return Object.freeze({
    grade,
    gradeLabel,
    score,
    flawlessVictory,
    perfectParries,
    normalParries,
    parries: totalParries,
    parryBreaks,
    dodgeBreaks,
    dodges: totalDodges,
    shieldBlocks,
    stabsLanded,
    clashWins,
    magicCasts,
    supersUsed,
    maxComboChain,
    masteryBreaks,
    hitsTaken,
    damageTaken,
    duelDurationSec,
    baseGold,
    flawlessBonusGold,
    totalGoldWithBonus: baseGold + flawlessBonusGold,
  });
}

/**
 * Update 1.3 the Dry Dock Human-Controlled Wrecker PvP Controller.
 * Implements:
 *   - 8-directional swipe-to-attack + 1-slot next-swing buffer
 *   - Left vertical Attack Speed / Power Slider `[0.0 Fast/Light .. 1.0 Slow/Heavy Chop]`
 *   - Attack Chain Pips (`3..6` pips; `0.85s` voluntary pause resets chain before break!)
 *   - `4.0s` Idle Exhaustion Timer -> forces Wrecker self-Dizzy if turtling
 *   - Damage-popping Fury Skulls when Knight hits stunned Wrecker (`-0.12s` stun shave + Fury Tier 1..3)
 */
export class ArenaFoeController {
  constructor(foeTierNumber = 1, rng = Math.random) {
    this.rng = rng;
    this.selectTier(foeTierNumber);
  }

  selectTier(foeTierNumber = 1) {
    const idx = Math.max(0, Math.min(ARENA_FOE_TIERS.length - 1, foeTierNumber - 1));
    this.tierSpec = ARENA_FOE_TIERS[idx];
    this.resetRound();
  }

  resetRound() {
    this.speedPowerSlider = 0.35; // 0.0 = Fast/Light, 1.0 = Slow/Heavy Chop
    this.maxPips = this.tierSpec.maxPips;
    this.remainingPips = this.maxPips;
    this.timeSinceLastSwingSec = 0;
    this.idleExhaustionRemainingSec = 4.0;
    this.furyPoints = 0; // 3 skulls = Tier 1, 6 = Tier 2, 9 = Tier 3
    this.furyTier = 0;
    this.activeSkulls = [];
    this.bufferedCommand = null;
    this._skullSeq = 0;
  }

  setSlider(value01) {
    this.speedPowerSlider = Math.max(0, Math.min(1, Number(value01) || 0));
  }

  /**
   * Spawn a glowing Fury Skull on the Wrecker's body when the Knight lands a hit during stun.
   */
  spawnDamageSkull(viewportWidth = 480, viewportHeight = 320) {
    this._skullSeq += 1;
    const skull = {
      id: `skull_${this._skullSeq}`,
      x: viewportWidth * (0.30 + 0.40 * this.rng()),
      yUp: viewportHeight * (0.28 + 0.44 * this.rng()),
      radiusPt: 30,
      remainingSec: 0.55,
    };
    this.activeSkulls.push(skull);
    return skull;
  }

  /**
   * Human Wrecker taps screen at (x, yUp) during stun to pop a Fury Skull.
   */
  tapSkull(x, yUp) {
    for (let i = this.activeSkulls.length - 1; i >= 0; i -= 1) {
      const sk = this.activeSkulls[i];
      if (Math.hypot(x - sk.x, yUp - sk.yUp) <= sk.radiusPt) {
        this.activeSkulls.splice(i, 1);
        this.furyPoints = Math.min(9, this.furyPoints + 1);
        this.furyTier = Math.floor(this.furyPoints / 3);
        return {
          popped: true,
          stunReductionSec: 0.12,
          furyPoints: this.furyPoints,
          furyTier: this.furyTier,
        };
      }
    }
    return { popped: false, stunReductionSec: 0, furyPoints: this.furyPoints, furyTier: this.furyTier };
  }

  /**
   * Build a `FoeSwingSpec` from a human Wrecker's 8-directional swipe + current Slider setting.
   */
  commandSwipeAttack(dir8) {
    if (this.remainingPips <= 0) return null;
    const dir = dir8 & 7;
    const s = this.speedPowerSlider; // 0 = Fast/Light, 1 = Slow/Heavy Chop

    // Interpolate speed (1.25x fast -> 0.75x heavy) and damage (0.65x -> 1.50x)
    const sliderAnimSpeed = 1.25 - 0.50 * s;
    const effectiveSpeed = Math.max(0.35, sliderAnimSpeed * (this.tierSpec.speedScalar || 1.0));
    const dmgMultiplier = 0.65 + 0.85 * s;
    const isHeavyChop = s >= 0.65;
    const shieldDrain = s < 0.35 ? 1 : s < 0.65 ? 2 : 3;

    this.remainingPips -= 1;
    this.timeSinceLastSwingSec = 0;
    this.idleExhaustionRemainingSec = 4.0;
    const isFinalPip = this.remainingPips === 0;
    const blockBehavior =
      isFinalPip && isHeavyChop && this.tierSpec.unblockableFinisher
        ? 'GUARD_CRUSH_UNBLOCKABLE'
        : 'BLOCKABLE';
    const rawWindupSec = 0.50 / effectiveSpeed;
    const pvpFloorSec = computeHumanPlayableWindupFloorSec(
      {
        attackCategory: isHeavyChop ? 'WEAPON_HEAVY' : 'WEAPON_LIGHT',
        isChop: isHeavyChop,
        parryable: true,
        blockBehavior,
        isFinalChainPip: isFinalPip,
        damageMultiplier: dmgMultiplier,
      },
      { isFirstStrike: false, isArenaPvp: true }
    );
    const baseWindupSec = Math.max(pvpFloorSec, rawWindupSec);

    return {
      moveName: isHeavyChop ? 'Wrecker Heavy Chop' : 'Wrecker Arena Slash',
      attackCategory: isHeavyChop ? 'WEAPON_HEAVY' : 'WEAPON_LIGHT',
      isChop: isHeavyChop,
      isArenaPvpSwipe: true,
      speedPowerSlider: s,
      swingTravelDir: dir,
      windupDurationSec: baseWindupSec,
      scratchable: baseWindupSec >= 0.65,
      parryable: true,
      clashChanceOnParry: isHeavyChop ? 0.25 : 0.0,
      blockBehavior,
      shieldDrainPoints: shieldDrain,
      validDodges: resolveValidDodgesForSwing({ swingTravelDir: dir }),
      damageMultiplier: dmgMultiplier,
      bonusElement: isHeavyChop ? this.tierSpec.chopElement : null,
      bonusElementDamage: isHeavyChop ? this.tierSpec.chopElemBonus : 0,
      triggersBreakOnDefense: {
        parry: isFinalPip,
        dodge: isFinalPip,
        block: isFinalPip && isHeavyChop,
      },
      isFinalChainPip: isFinalPip,
    };
  }

  /**
   * Consume 1 Chain Pip & accumulated Fury Tier (`1..3`) to launch an unparryable Fury Combo!
   */
  activateFuryChain() {
    if (this.furyTier <= 0 || this.remainingPips <= 0) return null;
    const tier = this.furyTier;
    const hitCount = tier === 1 ? 2 : tier === 2 ? 3 : 4;
    this.furyPoints = 0;
    this.furyTier = 0;
    this.remainingPips -= 1;
    this.timeSinceLastSwingSec = 0;
    this.idleExhaustionRemainingSec = 4.0;

    const swings = [];
    const tierSpd = Math.max(0.35, this.tierSpec.speedScalar || 1.0);
    for (let i = 0; i < hitCount; i += 1) {
      const isLast = i === hitCount - 1;
      const attackCategory = i % 2 === 0 ? 'SHIELD_BASH' : 'BODY_KICK_STOMP';
      const blockBehavior = i % 2 === 0 || isLast ? 'GUARD_CRUSH_UNBLOCKABLE' : 'BLOCKABLE';
      const damageMultiplier = isLast ? 1.45 : 0.95;
      const furyFloorSec = computeHumanPlayableWindupFloorSec(
        {
          attackCategory,
          parryable: false,
          blockBehavior,
          isFinalChainPip: isLast,
          damageMultiplier,
        },
        { isFirstStrike: i === 0, isArenaPvp: true }
      );
      const windupDurationSec = Math.max(furyFloorSec, (isLast ? 0.66 : 0.54) / tierSpd);
      swings.push({
        moveName: isLast ? 'Wrecker Fury Finisher Slam' : `Wrecker Fury Kick/Bash ${i + 1}`,
        attackCategory,
        trajectory: isLast ? 'Up -> Down' : i % 2 === 0 ? 'Center' : 'L -> R',
        windupDurationSec,
        scratchable: false,
        parryable: false,
        clashChanceOnParry: 0,
        blockBehavior,
        shieldDrainPoints: 2,
        validDodges: i % 2 === 0 || isLast ? ['LEFT', 'RIGHT'] : ['LEFT'],
        damageMultiplier,
        bonusElement: this.tierSpec.chopElement,
        bonusElementDamage: this.tierSpec.chopElemBonus,
        triggersBreakOnDefense: {
          parry: false,
          dodge: isLast,
          block: false,
        },
        isFinalChainPip: isLast,
      });
    }
    return swings;
  }

  /**
   * Update Wrecker timers while in neutral/between-swings (`isFoeNeutral`) or stunned (`isFoeStunned`).
   */
  update(dt, { isFoeNeutral = false } = {}) {
    // Tick active Fury Skulls
    for (let i = this.activeSkulls.length - 1; i >= 0; i -= 1) {
      this.activeSkulls[i].remainingSec -= dt;
      if (this.activeSkulls[i].remainingSec <= 0) {
        this.activeSkulls.splice(i, 1);
      }
    }

    if (isFoeNeutral) {
      this.timeSinceLastSwingSec += dt;
      // Pausing 0.85s mid-chain voluntarily resets Chain Pips before exhausting the final pip!
      if (this.remainingPips < this.maxPips && this.timeSinceLastSwingSec >= 0.85) {
        this.remainingPips = this.maxPips;
      }

      this.idleExhaustionRemainingSec -= dt;
      if (this.idleExhaustionRemainingSec <= 0) {
        this.idleExhaustionRemainingSec = 4.0;
        this.remainingPips = this.maxPips;
        return { selfDizzyTriggered: true };
      }
    }
    return { selfDizzyTriggered: false };
  }
}

/**
 * Master 60 Hz Deterministic Ebbsworn Combat Duel Engine (`CombatFSM`).
 */
export class CombatFSM {
  constructor(options = {}) {
    this.rng = options.rng ?? Math.random;
    this.strictOpposingParryOnly =
      options.allowColinearParry === true
        ? false
        : (options.strictOpposingParryOnly ?? true);
    this.mode = options.mode ?? 'CAMPAIGN'; // 'CAMPAIGN' | 'SURVIVAL' | 'ARENA_PVP'
    this.ebbIndex = options.ebbIndex ?? 1;
    this.survivorWave = Math.max(0, Number(options.survivorWave) || 0);
    this.onEvent = options.onEvent ?? null;
    this.enemyChainProvider = options.enemyChainProvider ?? null;

    this.comboTracker = new ComboTracker();
    this.slashBuffer = new SlashInputBuffer();
    this.stabManager = new StabReticleManager();
    this.magicController = new MagicCastController({
      spellsDb: options.spellsDb ?? CANONICAL_SPELLS,
    });
    this.input =
      options.inputController ??
      new CombatInputController({
        stabTestCallback: (x, yUp, bullseyeOnly) =>
          this.stabManager.hitTest(x, yUp, bullseyeOnly),
      });

    this.superMeter = options.initialSuperMeter ?? 0; // Persists across battles in a Ebb!
    this.prologueSafety = Boolean(options.prologueSafety);
    this.initBattle(options.playerSpec, options.foeSpec, { autoEngage: false });
  }

  /** Prologue only: start the scripted enrage (or the disarm if already enraged). */
  _prologueRescue(reason) {
    if (!this.prologueSafety || this.prologueDisarmTriggered) return false;
    if (this.prologueEnrageActive) return this._triggerPrologueDisarmClimax(reason);
    this.player.hp = Math.max(1, this.player.hp);
    this.prologueRescueReason = reason;
    this._emit('PROLOGUE_SAFETY_TRIGGER', { reason, playerHP: this.player.hp });
    // The host (main.js) normally answers PROLOGUE_SAFETY_TRIGGER by calling
    // enterPrologueEnrageOverdrive() with its own VFX; enter it here if it did not.
    if (!this.prologueEnrageActive) this.enterPrologueEnrageOverdrive();
    return true;
  }

  /** BATTLE_DEFEAT, except in the prologue where a lethal blow starts the climax. */
  _emitDefeatOrRescue() {
    if (this.prologueSafety && !this.prologueDisarmTriggered) {
      this.player.hp = 1;
      this._prologueRescue('LETHAL_BLOW');
      return;
    }
    this._emit('BATTLE_DEFEAT', { counterHitsLanded: this.metrics.counterHitsLanded });
    this._enterState(DUEL_STATES.PLAYER_DEFEAT, 0);
  }

  _emit(type, detail = {}) {
    const evt = { type, state: this.state, battleTimeSec: this.battleTimeSec, ...detail };
    this.eventLog.push(evt);
    if (this.eventLog.length > 512) {
      this.eventLog.shift();
    }
    if (typeof this.onEvent === 'function') {
      this.onEvent(evt);
    }
    return evt;
  }

  /**
   * Initialize or transition to a new battle.
   * Supports:
   *   - Standard Campaign (`ShieldHP` resets 100%, `SuperMeter` persists)
   *   - Survival Mode (`PlayerHP` persists unless Armor upgraded, `ShieldHP` resets 100%)
   *   - Bellman -> the Cantor (`preserveAllState: true` = zero heal, zero shield refill!)
   */
  initBattle(playerSpec = {}, foeSpec = {}, opts = {}) {
    const baseHealth = playerSpec.baseHealth ?? 2;
    const gearHealth = playerSpec.gearHealth ?? 8;
    const allocatedHealth = playerSpec.allocatedHealth ?? 0;
    const totalHealthPts = playerSpec.totalHealthStat ?? baseHealth + allocatedHealth + gearHealth;
    const computedMaxHP = playerSpec.maxHP ?? 60 * totalHealthPts;

    const totalAttack =
      playerSpec.totalAttackStat ??
      (playerSpec.baseAttack ?? 10) +
        (playerSpec.allocatedAttack ?? 0) +
        (playerSpec.weaponAttackBonus ?? 4);

    const totalShield =
      playerSpec.totalShieldStat ??
      (playerSpec.baseShield ?? 10) +
        (playerSpec.allocatedShield ?? 0) +
        (playerSpec.shieldBonus ?? 9);

    const totalMagic =
      playerSpec.totalMagicStat ??
      (playerSpec.baseMagic ?? 10) +
        (playerSpec.allocatedMagic ?? 0) +
        (playerSpec.ringMagicBonus ?? 0);

    const preserveHP = Boolean(opts.preservePlayerHP || opts.preserveAllState);
    const preserveShield = Boolean(opts.preserveAllState);

    this.player = {
      maxHP: computedMaxHP,
      hp:
        preserveHP && this.player
          ? Math.max(1, Math.min(computedMaxHP, this.player.hp))
          : Math.min(computedMaxHP, playerSpec.currentHP ?? computedMaxHP),
      attackStat: totalAttack,
      weaponPhysBonus: 0, // Already folded into totalAttack unless passed separately
      weapon: playerSpec.weapon ?? { id: 'wpn_01', name: 'Ship\'s Cutlass', element: null, elementBonus: 0 },
      maxShieldHP: totalShield,
      shieldHP:
        preserveShield && this.player
          ? Math.min(totalShield, this.player.shieldHP)
          : totalShield,
      shieldBroken:
        preserveShield && this.player ? Boolean(this.player.shieldBroken) : false,
      shieldResistances: (playerSpec.shieldResistances || []).map((e) => String(e).toLowerCase()),
      shieldMaterialClass: classifyShieldMaterial(playerSpec.shield ?? playerSpec.shieldId ?? 'shd_01'),
      hasBluntShieldMod: Boolean(playerSpec.hasBluntShieldMod),
      magicStat: totalMagic,
      ring: playerSpec.ring ?? null,
      superChargeMultiplier: playerSpec.superChargeMultiplier ?? 1.0,
      xpGearMultiplier: playerSpec.xpGearMultiplier ?? 1.0,
      goldPlusBonus: playerSpec.goldPlusBonus ?? 0.0,
      equippedItems: playerSpec.equippedItems ?? [],
      trailProfile: resolveWeaponTrailAndFoley(playerSpec.weapon),
      weightProfile: resolveWeaponWeightProfile(playerSpec.weapon),
    };

    // the Cantor mirror-stat support (`04` Sec 6.6)
    const isCantor = Boolean(foeSpec.isCantor || foeSpec.id === 'foe_08');
    const foeMaxHP = isCantor
      ? Math.max(12000, this.player.maxHP)
      : foeSpec.maxHP ?? 360;
    const foeSlashDmg = isCantor
      ? Math.max(950, Math.round(1.15 * this.player.attackStat))
      : foeSpec.slashDamage ?? 35;

    this.foe = {
      id: foeSpec.id ?? 'foe_09',
      name: foeSpec.name ?? 'Figurehead-Bearer',
      level: foeSpec.level ?? 1,
      rig: foeSpec.rig ?? 'RIG_B_BRUTE',
      maxHP: foeMaxHP,
      hp: foeSpec.currentHP ?? foeMaxHP,
      slashDamage: foeSlashDmg,
      elementalType: foeSpec.elementalType ? String(foeSpec.elementalType).toLowerCase() : null,
      elementalDamage: foeSpec.elementalDamage ?? (isCantor ? Math.round(foeSlashDmg * 0.45) : 0),
      innateElement: foeSpec.innateElement ? String(foeSpec.innateElement).toLowerCase() : null,
      immunities: foeSpec.immunities ?? [],
      resistances: foeSpec.resistances ?? [],
      weaknesses: foeSpec.weaknesses ?? [],
      weaknessMultipliers: foeSpec.weaknessMultipliers ?? null,
      isKeeper: Boolean(foeSpec.isKeeper || foeSpec.id === 'foe_07'),
      isFirstKeeperKillRun: Boolean(foeSpec.isFirstKeeperKillRun),
      keeperChoiceTriggered: false,
      keeperPhase2: false,
      immuneToAllElements: Boolean(foeSpec.immuneToAllElements),
      isFastBoss: Boolean(foeSpec.isFastBoss || foeSpec.rig === 'RIG_C_DUAL'),
      parriesRequiredToBreak: foeSpec.parriesRequiredToBreak ?? 1,
      disarmStage: foeSpec.disarmStage ?? 0, // For RIG_D_GIANT: 0=CLUB, 1=PILLAR, 2=UNARMED
      undisarmable: Boolean(foeSpec.undisarmable || foeSpec.id === 'foe_25'), // the Windlass
      hpGatedDisarmOnly: Boolean(foeSpec.hpGatedDisarmOnly),
      weaponStage: getGiantWeaponStage({
        id: foeSpec.id ?? 'foe_09',
        disarmStage: foeSpec.disarmStage ?? 0,
        undisarmable: Boolean(foeSpec.undisarmable || foeSpec.id === 'foe_25'),
      }),
      speedScalar: foeSpec.speedScalar ?? 1.0,
      minHP: foeSpec.minHP ?? 0,
      prologueEnrageOverdrive: false,
      chains: foeSpec.chains ?? null,
      introTauntCandidates: resolveBossIntroTauntCandidates(foeSpec.id ?? 'foe_09'),
    };
    this.prologueEnrageActive = false;
    this.prologueEnrageElapsedSec = 0;
    this.prologueEnrageSwingsResolved = 0;
    this.prologueDisarmTriggered = false;
    this.prologueFightElapsedSec = 0;
    this.prologueRescueReason = null;
    this.forcePlayablePrologueEnrage = Boolean(opts.forcePlayablePrologueEnrage);

    this.magicController.configureRing(this.player.ring, this.player.magicStat);
    if (opts.preserveAllState && opts.previousMagicCooldownSec !== undefined) {
      this.magicController.cooldownRemainingSec = opts.previousMagicCooldownSec;
    }
    this.input.magicEquipped = this.magicController.hasCastableSpells();

    this.comboTracker.resetBattleStats();
    this.slashBuffer.reset();
    this.stabManager.reset();

    // Live per-battle state & timers
    this.eventLog = [];
    this.battleTimeSec = 0;
    this.worldTimeScale = 1.0;
    this.microSlowMoTimerSec = 0;
    this.hitstopTimerSec = 0;
    this.clashCooldownSec = 0;

    // Dodge & Block state (Zero Dodge Stamina in Ebbsworn!)
    this.dodge = {
      phase: 'NONE', // 'NONE' | 'STARTUP' | 'ACTIVE' | 'RECOVERY'
      side: null, // 'LEFT' | 'RIGHT'
      held: false,
      timerSec: 0,
    };
    this.queuedDodge = null;
    this.block = {
      held: false,
      startupTimerSec: 0,
      releaseTimerSec: 0,
    };

    // Active Wrecker chain & swing state
    this.activeChain = [];
    this.chainIndex = 0;
    this.currentSwing = null;
    this.swingElapsedSec = 0;
    this.scratchedCurrentSwing = false;
    this.parriesLandedInChain = 0;

    // Break / Clash / Super / Finishing / Status state
    this.stateTimerSec = 0;
    this.breakMaxHits = 0;
    this.breakHitsLanded = 0;
    this.lastUltraFinisherTimeSec = -999;
    this.superCarryoverActive = false;
    this.superPhase = 'NONE';
    this.parryCounterWindow = {
      active: false,
      remainingSec: 0,
      parryDir: null,
      windowPhase: null,
    };
    this.dodgeCounterWindow = {
      active: false,
      remainingSec: 0,
      dodgeSide: null,
    };

    this.clash = {
      meter: 0.50,
      balance: 0.50,
      timerSec: 0,
      pushDecayRate: 0.32,
      tapsThisSecond: 0,
      tapWindowAccumSec: 0,
    };

    this.activeDots = []; // { spellId, element, dmgPerTick, ticksRemaining, tickTimerSec }
    this.chillRemainingSec = 0;
    this._pendingMagicStun = null;
    this.activeBreakKey = null;

    // Battle XP & Telemetry counters
    this.metrics = {
      parries: 0,
      perfectParries: 0,
      normalParries: 0,
      parryBreaks: 0,
      dodges: 0,
      dodgeBreaks: 0,
      blocks: 0,
      shieldBlocks: 0,
      blockBreaks: 0,
      scratches: 0,
      stabs: 0,
      stabsLanded: 0,
      clashWins: 0,
      clashLosses: 0,
      supersUsed: 0,
      magicsUsed: 0,
      magicCasts: 0,
      maxComboChain: 0,
      overkillHits: 0,
      finishingCooldownSec: 0,
      damageTakenHP: 0,
      damageTaken: 0,
      hitsTaken: 0,
      counterHitsLanded: 0,
    };

    this.victoryRewards = null;
    this.duelPerformanceReport = null;
    this.endingTriggered = null;

    this.arenaFoeController =
      this.mode === 'ARENA_PVP'
        ? opts.arenaFoeController ?? new ArenaFoeController(opts.arenaFoeTier ?? 1, this.rng)
        : null;

    if (opts.autoEngage) {
      this.engageCombat(Boolean(opts.skipIntro));
    } else {
      this._enterState(DUEL_STATES.PRE_COMBAT_INSPECT, 0);
    }
  }

  /**
   * Survival Mode between-round Armor Upgrade Full-Heal rule (`01` Sec 8.1):
   * Purchasing & equipping a new Armor suit replenishes PlayerHP to 100%!
   */
  applySurvivalArmorUpgrade(newGearHealthBonus, basePlusAllocHealth = 2) {
    const newMaxHP = 60 * (basePlusAllocHealth + newGearHealthBonus);
    this.player.maxHP = newMaxHP;
    this.player.hp = newMaxHP;
    this._emit('SURVIVAL_ARMOR_FULL_HEAL', { maxHP: newMaxHP });
  }

  engageCombat(skipIntro = false) {
    const introCandidates =
      this.foe.introTauntCandidates || resolveBossIntroTauntCandidates(this.foe.id);
    const hasBespokeBossIntro = Boolean(BOSS_INTRO_TAUNT_BY_FOE_ID[this.foe.id]);
    if (!skipIntro || hasBespokeBossIntro) {
      this._emit('BOSS_INTRO_TAUNT', {
        foeId: this.foe.id,
        candidates: introCandidates,
        primaryClip: introCandidates[0] || 'Intro_Taunt',
        hasBespokeBossIntro,
      });
    }
    if (skipIntro) {
      this._enterNeutralStandoff(0.45);
    } else {
      this._enterState(DUEL_STATES.ENGAGE_INTRO, 0.80);
    }
  }

  _enterState(nextState, durationSec = 0) {
    const prev = this.state;
    const safeDur = Number.isFinite(durationSec) && durationSec >= 0 ? durationSec : 0;

    // Cleanly tear down transient state invariants when exiting modal/QTE sub-states
    if (prev === DUEL_STATES.MAGIC_RUNE_CANVAS && nextState !== DUEL_STATES.MAGIC_RUNE_CANVAS) {
      if (this.magicController.canvasOpen) {
        this.magicController.canvasOpen = false;
        this.magicController.activeStrokeByPointer.clear();
        this.magicController.multiStrokeGraceTimerSec = null;
      }
    }
    if (prev === DUEL_STATES.STAB_OPPORTUNITY && nextState !== DUEL_STATES.STAB_OPPORTUNITY) {
      this.stabManager.reset();
    }
    if (prev === DUEL_STATES.SUPER_SEQUENCE && nextState !== DUEL_STATES.SUPER_SEQUENCE) {
      this.superPhase = 'NONE';
    }
    if (prev === DUEL_STATES.BREAK_STUN_WINDOW && nextState !== DUEL_STATES.BREAK_STUN_WINDOW) {
      this.activeBreakKey = null;
      if (this.parryCounterWindow) {
        this.parryCounterWindow.active = false;
        this.parryCounterWindow.remainingSec = 0;
      }
      if (this.dodgeCounterWindow) {
        this.dodgeCounterWindow.active = false;
        this.dodgeCounterWindow.remainingSec = 0;
      }
    }

    if (
      nextState === DUEL_STATES.FOE_WINDUP ||
      nextState === DUEL_STATES.PLAYER_HIT_STAGGER
    ) {
      // Ensure no lingering combo slash lockout ever blocks defensive Dodge/Parry on incoming strikes!
      this.slashBuffer.reset();
    }

    this.state = nextState;
    this.stateTimerSec = safeDur;

    if (nextState === DUEL_STATES.SWORD_CLASH_QTE) {
      this.input.setMode('CLASH_QTE');
      this.worldTimeScale = 1.0;
    } else if (nextState === DUEL_STATES.MAGIC_RUNE_CANVAS) {
      this.input.setMode('MAGIC_RUNE');
      this.worldTimeScale = RUNE_CONSTANTS.SLOW_MO_TIME_SCALE;
    } else if (nextState === DUEL_STATES.FINISHING_BONUS_PHASE) {
      this.input.setMode('COMBAT');
      this.worldTimeScale = 0.35;
    } else if (nextState !== DUEL_STATES.SUPER_SEQUENCE) {
      this.input.setMode('COMBAT');
      if (this.microSlowMoTimerSec <= 0) {
        this.worldTimeScale = 1.0;
      }
    }

    this._emit('STATE_CHANGED', { from: prev, to: nextState, durationSec: safeDur });
  }

  _enterNeutralStandoff(decisionDelaySec = null) {
    if (this.prologueDisarmTriggered) {
      return;
    }
    const isEnraged = this.prologueEnrageActive || this.foe.hp <= 0.35 * this.foe.maxHP;
    const defaultDelay = this.prologueEnrageActive
      ? 0.14
      : isEnraged
        ? 0.25
        : 0.35 + 0.55 * this.rng();
    this.activeChain = [];
    this.chainIndex = 0;
    this.currentSwing = null;
    this.parriesLandedInChain = 0;
    this.slashBuffer.reset();
    this._enterState(DUEL_STATES.NEUTRAL_STANDOFF, decisionDelaySec ?? defaultDelay);
  }

  enterPrologueEnrageOverdrive() {
    if (this.prologueEnrageActive) return false;
    this.prologueEnrageActive = true;
    this.prologueEnrageElapsedSec = 0;
    this.prologueEnrageSwingsResolved = 0;
    this.prologueDisarmTriggered = false;
    this.foe.prologueEnrageOverdrive = true;
    this.foe.minHP = 1;
    this.foe.hp = Math.max(1, this.foe.hp);
    this.foe.speedScalar = Math.max(1.52, (this.foe.speedScalar || 1.0) * 1.48);
    this.slashBuffer.reset();
    this.comboTracker.resetChain();
    this.hitstopTimerSec = 0;
    this.microSlowMoTimerSec = 0;
    this.worldTimeScale = 1.0;
    this._clearDodge('PROLOGUE_ENRAGE');
    this._emit('PROLOGUE_REEVE_ENRAGE', {
      foeId: this.foe.id,
      foeHP: this.foe.hp,
      banner: 'THE REEVE IS ROUSED — UNSTOPPABLE FURY!',
    });
    this.startFoeChain(PROLOGUE_ENRAGE_OVERDRIVE_CHAIN);
    return true;
  }

  _triggerPrologueDisarmClimax(reason = 'UNSTOPPABLE_DISARM_CLEAVE') {
    if (this.prologueDisarmTriggered) return false;
    this.prologueDisarmTriggered = true;
    this.player.hp = 1;
    if (this.player.shieldHP > 0 || !this.player.shieldBroken) {
      this.player.shieldHP = 0;
      this.player.shieldBroken = true;
      if (this.block.held) {
        this.block.held = false;
        this._emit('PLAYER_BLOCK_END', { reason: 'SHIELD_BROKEN' });
      }
    }
    this.slashBuffer.reset();
    this._clearDodge('PROLOGUE_DISARM');
    this.activeChain = [];
    this.currentSwing = null;
    this.hitstopTimerSec = 0.35;
    this._enterState(DUEL_STATES.PLAYER_HIT_STAGGER, 0.85);
    this._emit('PROLOGUE_DISARM_CLIMAX', {
      reason,
      playerHP: 1,
      foeHP: this.foe.hp,
      enrageSwings: this.prologueEnrageSwingsResolved,
      enrageDurationSec: +this.prologueEnrageElapsedSec.toFixed(3),
      hitstopSec: 0.35,
      callout: 'DISARMED!',
    });
    return true;
  }

  _addSuper(amountBase) {
    if (amountBase <= 0 || !Number.isFinite(amountBase)) return;
    const prev = this.superMeter;
    const scaled = amountBase * (this.player.superChargeMultiplier ?? 1.0);
    this.superMeter = Math.min(100.0, Math.max(0, this.superMeter + scaled));
    if (prev < 100.0 && this.superMeter >= 100.0) {
      this._emit('BANNER_CALLOUT', { banner: 'SUPER READY!' });
    }
  }

  _computeEffectiveFoeAnimSpeed() {
    const rawBL = Number.isFinite(this.ebbIndex) ? Math.abs(this.ebbIndex) : 1;
    const waveEqBL = this.survivorWave > 0 ? Math.ceil(this.survivorWave / 2) : 1;
    const bl = Math.max(1, rawBL, waveEqBL);
    const blScalar = Math.min(1.42, 1.0 + 0.035 * (bl - 1));
    const rageScalar = this.foe.hp <= 0.35 * this.foe.maxHP ? 1.15 : 1.0;
    const phase2Scalar = this.foe.keeperPhase2 ? 1.20 : 1.0;
    const baseSpeed =
      Number.isFinite(this.foe.speedScalar) && this.foe.speedScalar > 0
        ? this.foe.speedScalar
        : 1.0;
    const rawPreChill = Math.min(1.60, baseSpeed * blScalar * rageScalar * phase2Scalar);
    const compressedPreChill =
      rawPreChill <= 1.12 ? rawPreChill : 1.12 + Math.min(0.26, (rawPreChill - 1.12) * 0.55);
    const chillScalar = this.chillRemainingSec > 0 ? 0.85 : 1.0;
    return Math.max(0.35, compressedPreChill * chillScalar);
  }

  getGiantWeaponStage() {
    return getGiantWeaponStage(this.foe);
  }

  _triggerGiantDisarmTransition(targetStage, triggerSource = 'PARRY_BREAK') {
    if (
      !this.foe ||
      this.foe.rig !== 'RIG_D_GIANT' ||
      this.foe.undisarmable ||
      targetStage <= this.foe.disarmStage ||
      targetStage > 2
    ) {
      return null;
    }
    const prevDisarmStage = this.foe.disarmStage;
    this.foe.disarmStage = targetStage;
    const weaponStage = this.getGiantWeaponStage();
    this.foe.weaponStage = weaponStage;
    const backupWeaponKind =
      targetStage === 1
        ? (this.foe.id === 'foe_24' ? 'UPROOTED_PILLAR' : 'UPROOTED_TRUNK')
        : 'BARE_HANDS';
    const stageEvent =
      targetStage === 1 ? GIANT_DISARM_EVENTS.STAGE_1 : GIANT_DISARM_EVENTS.STAGE_2;
    const disarmPayload = {
      foeId: this.foe.id,
      prevDisarmStage,
      newDisarmStage: targetStage,
      weaponStage,
      stageEvent,
      triggerSource,
      backupWeaponKind,
      shockwaveRadiusM: 2.1,
      emittedStageCompanion: true,
    };
    this._emit('GIANT_WEAPON_DISARMED', disarmPayload);
    this._emit('GIANT_DISARM_STAGE', disarmPayload);
    this._emit(stageEvent, disarmPayload);
    return disarmPayload;
  }

  _buildDefaultFoeChain() {
    if (this.prologueEnrageActive) {
      return PROLOGUE_ENRAGE_OVERDRIVE_CHAIN;
    }
    if (typeof this.enemyChainProvider === 'function') {
      const custom = this.enemyChainProvider(this.foe, this);
      if (Array.isArray(custom) && custom.length > 0) return custom;
    }
    if (Array.isArray(this.foe.chains) && this.foe.chains.length > 0) {
      if (this.foe.rig === 'RIG_D_GIANT') {
        const effectiveStage = this.foe.undisarmable
          ? 0
          : Math.min(2, Math.max(0, this.foe.disarmStage || 0));
        const stageChains = this.foe.chains.filter(
          (c) => typeof c?.disarmStage === 'number' && c.disarmStage === effectiveStage
        );
        if (stageChains.length > 0) {
          const idx = Math.floor(this.rng() * stageChains.length) % stageChains.length;
          return stageChains[idx];
        }
      } else {
        const idx = Math.floor(this.rng() * this.foe.chains.length) % this.foe.chains.length;
        return this.foe.chains[idx];
      }
    }

    // Built-in canonical fallback chains per Rig Class (including Giant Disarm stages D1 -> D2 -> D3)
    if (this.foe.rig === 'RIG_D_GIANT') {
      if (this.foe.disarmStage >= 2 && !this.foe.undisarmable) {
        // Stage 2 (`UNARMED`): Bare-Handed Dodge-Only Heavy Slams (`>= 620ms` windup floors!)
        return [
          {
            moveName: 'Unarmed Earth-Shaking Foot Stomp',
            animClip: 'Giant_Foot_Stomp',
            attackCategory: 'FOOT_STOMP',
            trajectory: 'Center',
            windupDurationSec: 0.78,
            parryable: false,
            blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
            shieldDrainPoints: 3,
            validDodges: ['LEFT', 'RIGHT'],
            isHeavySlam: true,
            triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          },
          {
            moveName: 'Two-Handed Bear-Grab Slam',
            animClip: 'Giant_Bear_Grab',
            attackCategory: 'GRAB_BITE',
            trajectory: 'Center',
            windupDurationSec: 0.94,
            parryable: false,
            blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
            shieldDrainPoints: 3,
            validDodges: ['LEFT', 'RIGHT'],
            isHeavySlam: true,
            isFinalChainPip: true,
            triggersBreakOnDefense: { parry: false, dodge: true, block: false },
          },
        ];
      }
      if (this.foe.disarmStage === 1 && !this.foe.undisarmable) {
        // Stage 1 (`PILLAR`): Stone Pillar / Tree-Trunk Bash and Slam
        return [
          { isStepback: true, windupDurationSec: 0.50, moveName: 'Lumbering Stepback' },
          {
            moveName: 'Battering-Ram Sweep R->L',
            animClip: 'Giant_Pillar_Sweep',
            attackCategory: 'WEAPON_HEAVY',
            trajectory: 'R -> L',
            windupDurationSec: 0.78,
            parryable: true,
            blockBehavior: 'BLOCKABLE',
            shieldDrainPoints: 3,
            triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          },
          {
            moveName: 'Reverse Trunk Sweep L->R',
            animClip: 'Giant_Pillar_Sweep',
            attackCategory: 'WEAPON_HEAVY',
            trajectory: 'L -> R',
            windupDurationSec: 0.76,
            parryable: true,
            blockBehavior: 'BLOCKABLE',
            shieldDrainPoints: 3,
            triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          },
          {
            moveName: 'Pillar Caber Slam',
            animClip: 'Giant_Overhead_Smash',
            attackCategory: 'WEAPON_HEAVY',
            trajectory: 'Up -> Down',
            windupDurationSec: 0.96,
            parryable: true,
            isChop: true,
            isHeavyOvercommit: true,
            isFinalChainPip: true,
            blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
            shieldDrainPoints: 3,
            triggersBreakOnDefense: { parry: true, dodge: true, block: false },
          },
        ];
      }
      // Stage 0 (`CLUB`): 1H Club/Axe Rampage (`>= 620ms` unblockable heavy floors!)
      return [
        {
          moveName: 'Earth-Shaking Foot Stomp',
          animClip: 'Giant_Foot_Stomp',
          attackCategory: 'FOOT_STOMP',
          trajectory: 'L -> Center',
          windupDurationSec: 0.76,
          parryable: false,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['RIGHT'],
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
        },
        {
          moveName: 'Wide Club Golf-Swing',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'DL -> UR',
          windupDurationSec: 0.78,
          parryable: true,
          isChop: true,
          blockBehavior: 'BLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['RIGHT'],
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
        },
        {
          moveName: 'Two-Handed Overhead Crater Slam',
          animClip: 'Giant_Overhead_Smash',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'Up -> Down',
          windupDurationSec: 0.96,
          parryable: true,
          isChop: true,
          isHeavyOvercommit: true,
          isFinalChainPip: true,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['LEFT', 'RIGHT'],
          triggersBreakOnDefense: { parry: true, dodge: true, block: false },
        },
      ];
    }

    // Standard 3-hit Knight/Brute Cross-Combo (`UL->DR`, `R->L`, `Up->Down`)
    return [
      {
        moveName: 'Forehand Diagonal Cut',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'UL -> DR',
        windupDurationSec: 0.52,
        parryable: true,
        blockBehavior: 'BLOCKABLE',
        shieldDrainPoints: 1,
        triggersBreakOnDefense: { parry: false, dodge: false, block: false },
      },
      {
        moveName: 'Backhand Horizontal Return',
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'R -> L',
        windupDurationSec: 0.44,
        parryable: true,
        blockBehavior: 'BLOCKABLE',
        shieldDrainPoints: 1,
        triggersBreakOnDefense: { parry: false, dodge: false, block: false },
      },
      {
        moveName: 'Delayed Overhead Chop',
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up -> Down',
        windupDurationSec: 0.70,
        parryable: true,
        clashChanceOnParry: 0.25,
        damageMultiplier: 1.5,
        blockBehavior: 'BLOCKABLE',
        shieldDrainPoints: 3,
        triggersBreakOnDefense: { parry: true, dodge: true, block: true },
      },
    ];
  }

  /**
   * Explicitly launch a specific Wrecker chain (accepts either a raw Array of swings
   * OR an `ATTACK_CHAINS` object `{ isFuryStepback, stepbackMs, strikes }` from `enemy_ai.js`).
   */
  startFoeChain(chainInput) {
    let swingsArray = null;
    if (Array.isArray(chainInput)) {
      swingsArray = chainInput.slice();
    } else if (chainInput && Array.isArray(chainInput.strikes)) {
      swingsArray = [];
      if (chainInput.isFuryStepback && (chainInput.stepbackMs ?? 0) > 0) {
        swingsArray.push({
          isStepback: true,
          moveName: `${chainInput.name || chainInput.id} Stepback`,
          windupDurationSec: chainInput.stepbackMs / 1000,
        });
      }
      swingsArray.push(...chainInput.strikes);
    }
    if (!swingsArray || swingsArray.length === 0) return;
    this.activeChain = swingsArray;
    this.chainIndex = 0;
    this.parriesLandedInChain = 0;
    this._loadCurrentChainSwing();
  }

  _loadCurrentChainSwing() {
    if (this.chainIndex >= this.activeChain.length) {
      this._enterNeutralStandoff();
      return;
    }

    const raw = this.activeChain[this.chainIndex];
    const animSpeed = this._computeEffectiveFoeAnimSpeed();

    if (raw.isStepback) {
      const dur = (raw.windupDurationSec ?? 0.40) / animSpeed;
      this.currentSwing = raw;
      this.swingElapsedSec = 0;
      this._enterState(DUEL_STATES.FOE_STEPBACK, dur);
      return;
    }

    const baseWindup =
      Number.isFinite(raw.windupDurationSec) && raw.windupDurationSec > 0
        ? raw.windupDurationSec
        : raw.windupMs
          ? raw.windupMs / 1000
          : 0.55;
    const rawScaledWindup = baseWindup / animSpeed;

    // Enforce Cycle 11 Physiological Human-Playable Windup Floor Cap (`>= 420ms` light,
    // `>= 520ms` shield-break kick/bash, `>= 620ms` unblockable heavy) + Campaign fairness floors!
    const isFirstStrike =
      this.chainIndex === 0 || (this.chainIndex === 1 && Boolean(this.activeChain[0]?.isStepback));
    let minWindupFloor = computeHumanPlayableWindupFloorSec(raw, {
      isFirstStrike,
      isArenaPvp: Boolean(raw.isArenaPvpSwipe),
      rigClass: this.foe.rig,
    });
    if (this.foe.rig === 'RIG_C_DUAL') {
      minWindupFloor = Math.max(
        minWindupFloor,
        isFirstStrike
          ? DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INITIAL_WINDUP_MIN_SEC
          : DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INTER_BLADE_MIN_SEC
      );
    }
    if (
      this.foe.rig === 'RIG_D_GIANT' &&
      raw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE'
    ) {
      minWindupFloor = Math.max(
        minWindupFloor,
        HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC
      );
    }
    const floorTier = classifyFoeStrikeFloorTier(raw);

    const scaledWindup = Math.max(minWindupFloor, rawScaledWindup);
    const parryLead = (this.foe.isFastBoss ? 0.20 : 0.24) / Math.max(1.0, animSpeed * 0.85);
    const lateWindupParryLeadSec = Math.max(0.38, Math.min(0.48, scaledWindup * 0.52));
    const activeWindowWidth = parryLead + 0.03;
    const windupBeforeParry = Math.max(0.05, scaledWindup - parryLead);

    this.currentSwing = {
      ...raw,
      floorTier,
      minWindupFloorSec: minWindupFloor,
      scaledWindupSec: scaledWindup,
      interBladeSpacingSec: isFirstStrike ? null : scaledWindup,
      windupPhaseSec: windupBeforeParry,
      parryLeadSec: parryLead,
      lateWindupParryLeadSec,
      activeWindowSec: activeWindowWidth,
      scratchable: raw.scratchable ?? baseWindup >= 0.65,
      validDodges: resolveValidDodgesForSwing(raw),
    };
    this.swingElapsedSec = 0;
    this.scratchedCurrentSwing = false;
    this._enterState(DUEL_STATES.FOE_WINDUP, windupBeforeParry);
  }

  _advanceChainOrNeutral() {
    this.chainIndex += 1;
    if (this.chainIndex < this.activeChain.length) {
      this._loadCurrentChainSwing();
    } else {
      this._enterNeutralStandoff();
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Damage, Break, Disarm & Death Resolution                                 */
  /* ------------------------------------------------------------------------ */

  _calculatePlayerSlashDamage(physMultiplier, elemMultiplier) {
    const baseAtk = this.player.attackStat + (this.player.weaponPhysBonus ?? 0);
    const physHitDmg = Math.max(1, Math.floor(baseAtk * physMultiplier));

    let elemHitDmg = 0;
    let wasImmune = false;
    let elementResisted = false;
    let elementMultiplier = 1.0;
    const wpn = this.player.weapon || {};
    const wpnElem = wpn.element ? String(wpn.element).toLowerCase() : null;
    const elementType = normalizeCombatElementType(wpnElem);
    const wpnElemBonus = Number(wpn.elementBonus ?? 0);

    if (wpnElem && wpnElemBonus > 0 && elemMultiplier > 0) {
      const mElem = computeFoeElementMultiplier(wpnElem, this.foe);
      elementMultiplier = mElem;
      if (mElem === 0) {
        wasImmune = true;
        elementResisted = true;
      } else {
        if (mElem < 1.0) {
          elementResisted = true;
        }
        elemHitDmg = Math.floor(wpnElemBonus * mElem * elemMultiplier);
      }
    }

    return {
      physHitDmg,
      elemHitDmg,
      elementalDamage: elemHitDmg,
      totalHitDmg: physHitDmg + elemHitDmg,
      weaponElement: wpnElem,
      elementType,
      elementMultiplier,
      elementResisted,
      wasImmune,
    };
  }

  _applyDamageToFoe(totalDmg, { weaponElement = null, elemHitDmg = 0, wasImmune = false, source = 'SLASH' } = {}) {
    if (wasImmune) {
      this._emit('BANNER_CALLOUT', { banner: 'IMMUNE!', source });
    }

    const minFoeHP = Math.max(0, Number(this.foe.minHP) || 0);
    const actualDealt = Math.max(0, Math.min(Math.max(0, this.foe.hp - minFoeHP), totalDmg));
    this.foe.hp = Math.max(minFoeHP, this.foe.hp - totalDmg);
    this.metrics.counterHitsLanded += 1;

    // Weapon `Drain` passive life-steal (`100%` of actual Drain elem damage dealt heals Renn!)
    if (weaponElement === 'drain' && elemHitDmg > 0 && actualDealt > 0) {
      const drainHeal = Math.min(elemHitDmg, actualDealt);
      this.player.hp = Math.min(this.player.maxHP, this.player.hp + drainHeal);
      this._emit('PLAYER_DRAIN_HEAL', { amount: drainHeal, playerHP: this.player.hp });
    }

    // Arena PvP: spawn floating Fury Skulls on Wrecker screen when Knight hits stunned Wrecker!
    if (this.arenaFoeController && source === 'SLASH') {
      this.arenaFoeController.spawnDamageSkull(
        this.input.viewportWidth,
        this.input.viewportHeight
      );
    }

    // Check the Keeper <= 33% HP Mid-Fight Disarm Choice (`04` Sec 6.3 & `03` Sec 4.2)
    if (
      this.foe.isKeeper &&
      !this.foe.keeperPhase2 &&
      this.foe.hp > 0 &&
      this.foe.hp <= 0.33 * this.foe.maxHP
    ) {
      if (this.foe.isFirstKeeperKillRun && !this.foe.keeperChoiceTriggered) {
        this.foe.keeperChoiceTriggered = true;
        this.slashBuffer.reset();
        this._enterState(DUEL_STATES.KEEPER_LENS_CHOICE, 8.0);
        return { killed: false, keeperChoice: true };
      }
      this.foe.keeperPhase2 = true;
      this._emit('KEEPER_PHASE_2_ENRAGE', { foeHP: this.foe.hp });
    }

    // Check Giant (`RIG_D_GIANT`) `<= 66%` (`PILLAR`) & `<= 33%` (`UNARMED`) HP Stagger-Break Disarm Thresholds!
    if (
      this.foe.rig === 'RIG_D_GIANT' &&
      !this.foe.undisarmable &&
      this.foe.hp > 0 &&
      this.foe.disarmStage < 2 &&
      (this.state === DUEL_STATES.BREAK_STUN_WINDOW ||
        this.state === DUEL_STATES.STAB_OPPORTUNITY ||
        this.state === DUEL_STATES.SUPER_SEQUENCE ||
        source === 'MAGIC')
    ) {
      const hpFrac = this.foe.hp / Math.max(1, this.foe.maxHP);
      if (this.foe.disarmStage === 0 && hpFrac <= 0.66) {
        this._triggerGiantDisarmTransition(1, 'HP_66_STAGGER_BREAK');
      } else if (this.foe.disarmStage === 1 && hpFrac <= 0.33) {
        this._triggerGiantDisarmTransition(2, 'HP_33_STAGGER_BREAK');
      }
    }

    if (this.foe.hp <= 0) {
      this._enterFinishingBonusPhase();
      return { killed: true };
    }
    return { killed: false };
  }

  /**
   * Diegetic 3D Throne Choice (`<= 33%` the Keeper HP on First Kill Run):
   * - `chooseTendLight()` -> Ending: Tend ("Off the Chart")
   * - `chooseBreakTheLens()` -> Enraged Phase 2 duel!
   */
  chooseTendLight() {
    if (this.state !== DUEL_STATES.KEEPER_LENS_CHOICE) return false;
    this.endingTriggered = 'ENDING_TEND_LIGHT_KEPT';
    this._emit('ENDING_TRIGGERED', { ending: this.endingTriggered });
    this._enterState(DUEL_STATES.VICTORY_SUMMARY, 0);
    return true;
  }

  chooseBreakTheLens() {
    if (this.state !== DUEL_STATES.KEEPER_LENS_CHOICE) return false;
    this.foe.keeperPhase2 = true;
    this._emit('LENS_BREAK_CHOSEN', {});
    this._enterNeutralStandoff(0.35);
    return true;
  }

  armPerfectParryWindow(
    durationSec = PERFECT_PARRY_RIPOSTE_SPEC.counterWindowSec,
    parryDir = 0,
    windowPhase = 'ACTIVE_SWING'
  ) {
    const safeDur = Math.max(0.05, Number(durationSec) || PERFECT_PARRY_RIPOSTE_SPEC.counterWindowSec);
    this.parryCounterWindow = {
      active: true,
      remainingSec: safeDur,
      parryDir: parryDir & 7,
      windowPhase,
    };
    this._emit('PERFECT_PARRY', {
      dir: parryDir & 7,
      windowPhase,
      counterWindowSec: safeDur,
      riposteMultiplier: PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier,
    });
    return this.parryCounterWindow;
  }

  _enterBreakWindow(breakKey, customDurationSec = null, customMaxHits = null, opts = {}) {
    if (this.prologueEnrageActive) {
      return;
    }
    const spec = BREAK_SPECS[breakKey] || BREAK_SPECS.PARRY_BREAK;
    const dur = customDurationSec ?? spec.durationSec;
    const maxHits = customMaxHits ?? spec.maxHits;

    this.slashBuffer.reset();
    this.comboTracker.resetChain();
    this.breakMaxHits = maxHits;
    this.breakHitsLanded = 0;
    this.activeBreakKey = breakKey;

    if (breakKey === 'PARRY_BREAK' && opts?.armPerfectParryRiposte) {
      this.armPerfectParryWindow(
        Math.min(dur, PERFECT_PARRY_RIPOSTE_SPEC.counterWindowSec),
        opts.parryDir ?? 0,
        opts.windowPhase ?? 'ACTIVE_SWING'
      );
    } else if (this.parryCounterWindow) {
      this.parryCounterWindow.active = false;
      this.parryCounterWindow.remainingSec = 0;
    }

    if (breakKey === 'DODGE_BREAK' && !opts?.skipDodgeCounter) {
      this.dodgeCounterWindow = {
        active: true,
        remainingSec: dur,
        dodgeSide: opts?.dodgeSide || this.dodge.side || 'LEFT',
      };
    } else if (this.dodgeCounterWindow) {
      this.dodgeCounterWindow.active = false;
      this.dodgeCounterWindow.remainingSec = 0;
    }

    if (spec.banner) {
      this._emit('BANNER_CALLOUT', { banner: spec.banner, breakKey });
    }

    // Giant 1st (`CLUB -> PILLAR`) & 2nd (`PILLAR -> UNARMED`) Weapon Disarm (`RIG_D_GIANT` except the Windlass `undisarmable`)
    if (
      this.foe.rig === 'RIG_D_GIANT' &&
      !this.foe.undisarmable &&
      this.foe.disarmStage < 2
    ) {
      const hpFrac = this.foe.hp / Math.max(1, this.foe.maxHP);
      if (breakKey === 'PARRY_BREAK' || breakKey === 'SUPER_DIZZY') {
        if (this.foe.hpGatedDisarmOnly) {
          if (this.foe.disarmStage === 0 && hpFrac <= 0.66) {
            this._triggerGiantDisarmTransition(1, breakKey);
          } else if (this.foe.disarmStage === 1 && hpFrac <= 0.33) {
            this._triggerGiantDisarmTransition(2, breakKey);
          }
        } else {
          this._triggerGiantDisarmTransition(this.foe.disarmStage + 1, breakKey);
        }
      } else if (this.foe.disarmStage === 0 && hpFrac <= 0.66) {
        this._triggerGiantDisarmTransition(1, `HP_66_${breakKey}`);
      } else if (this.foe.disarmStage === 1 && hpFrac <= 0.33) {
        this._triggerGiantDisarmTransition(2, `HP_33_${breakKey}`);
      }
    }

    this._enterState(DUEL_STATES.BREAK_STUN_WINDOW, dur);
  }

  _enterFinishingBonusPhase() {
    this.foe.hp = 0;
    this.hitstopTimerSec = 0;
    this.metrics.finishingCooldownSec = 0;
    this._emit('BANNER_CALLOUT', { banner: 'FINISHING BONUS!' });
    this._enterState(DUEL_STATES.FINISHING_BONUS_PHASE, 1.75);
  }

  getDuelPerformanceReport(overrides = {}) {
    const ov = overrides && typeof overrides === 'object' ? overrides : {};
    const defaultBaseGold =
      ov.baseGold ?? ov.goldEarned ?? this.victoryRewards?.battleGoldDrop ?? 0;
    return computeDuelPerformanceReport({
      perfectParries: this.metrics.perfectParries,
      normalParries: this.metrics.normalParries,
      parries: this.metrics.parries,
      parryBreaks: this.metrics.parryBreaks,
      dodgeBreaks: this.metrics.dodgeBreaks,
      dodges: this.metrics.dodges,
      shieldBlocks: this.metrics.shieldBlocks,
      stabsLanded: this.metrics.stabsLanded,
      clashWins: this.metrics.clashWins,
      magicCasts: this.metrics.magicCasts,
      supersUsed: this.metrics.supersUsed,
      maxComboChain: this.metrics.maxComboChain,
      damageTaken: this.metrics.damageTaken,
      hitsTaken: this.metrics.hitsTaken,
      maxPlayerHP: this.player.maxHP,
      duelDurationSec: this.battleTimeSec,
      baseGold: defaultBaseGold,
      ...ov,
    });
  }

  _finalizeVictory() {
    this.worldTimeScale = 1.0;
    this.victoryRewards = computeVictoryRewards({
      foeLevel: this.foe.level,
      battleDurationSec: this.battleTimeSec,
      overkillHits: this.metrics.overkillHits,
      maxComboTierReached: this.comboTracker.maxComboTierReached,
      shieldHPEnd: this.player.shieldHP,
      maxShieldHP: this.player.maxShieldHP,
      supersUsed: this.metrics.supersUsed,
      magicsUsed: this.metrics.magicsUsed,
      xpGearMultiplier: this.player.xpGearMultiplier,
      goldPlusBonus: this.player.goldPlusBonus,
      equippedItems: this.player.equippedItems,
    });
    this.duelPerformanceReport = this.getDuelPerformanceReport({
      baseGold: this.victoryRewards.battleGoldDrop,
    });
    const deathClipCandidates = resolveRigDeathCollapseCandidates(this.foe.rig);
    const shockwaveSchedule = resolveRigDeathShockwaveSchedule(this.foe.rig);
    this._emit('FOE_DEFEATED', {
      foeId: this.foe.id,
      rigClass: this.foe.rig,
      deathClipCandidates,
      shockwaveSchedule,
    });
    this._emit('BATTLE_VICTORY', {
      rewards: this.victoryRewards,
      duelReport: this.duelPerformanceReport,
      deathClipCandidates,
      shockwaveSchedule,
    });
    this._enterState(DUEL_STATES.VICTORY_SUMMARY, 0);
  }

  _applyFoeHitToPlayer(physDmg, elemDmg, elemType, reason) {
    let finalElemDmg = elemDmg;
    // Shield passive elemental resistance reduces unblocked elemental damage by 50% (`00` Sec 4.2)
    if (
      elemType &&
      finalElemDmg > 0 &&
      this.player.shieldResistances.includes(String(elemType).toLowerCase())
    ) {
      finalElemDmg = Math.floor(finalElemDmg * 0.5);
    }

    const rawTotalDmg = Math.max(1, Math.floor(physDmg) + Math.floor(finalElemDmg));
    const sw = this.currentSwing;
    const wouldDisarmInPrologue =
      this.prologueEnrageActive &&
      (this.player.hp - rawTotalDmg <= 1 ||
        Boolean(sw?.isUnstoppableDisarmCleave) ||
        this.prologueEnrageSwingsResolved >= 3);
    const totalDmg = wouldDisarmInPrologue
      ? Math.max(1, this.player.hp - 1)
      : rawTotalDmg;
    this.player.hp = wouldDisarmInPrologue
      ? 1
      : Math.max(0, this.player.hp - totalDmg);
    this.metrics.damageTakenHP += totalDmg;
    this.metrics.damageTaken += totalDmg;
    this.metrics.hitsTaken += 1;

    // Taking direct HP damage charges Super (`+35% * (DmgTaken / MaxHP)`)
    this._addSuper(35.0 * (totalDmg / Math.max(1, this.player.maxHP)));

    // Enemy LifeDrain (Shingle Reeve `50%`, the Briner / Bellman `100%` of Drain portion)
    if (String(elemType).toLowerCase() === 'drain' && finalElemDmg > 0 && this.foe.hp > 0) {
      const drainScale = this.foe.id === 'foe_17' ? 0.5 : 1.0;
      const healAmt = Math.floor(finalElemDmg * drainScale);
      this.foe.hp = Math.min(this.foe.maxHP, this.foe.hp + healAmt);
      this._emit('FOE_DRAIN_HEAL', { amount: healAmt, foeHP: this.foe.hp });
    }

    // Cancel any active player slash or dodge
    this.slashBuffer.reset();
    this.dodge.phase = 'NONE';
    this.dodge.held = false;

    let incomingDirX = 0;
    let incomingDirY = -1;
    if (sw) {
      const parsed = resolveEnemySwingTrajectory(sw);
      if (parsed?.vector) {
        incomingDirX = parsed.vector.x ?? 0;
        incomingDirY = parsed.vector.y ?? -1;
      }
    }
    const isHeavy = Boolean(
      wouldDisarmInPrologue ||
        reason === 'CLASH_LOSS' ||
        reason === 'UNBLOCKABLE_GUARD_CRUSH' ||
        sw?.isChop ||
        sw?.isHeavySlam ||
        sw?.isHeavyOvercommit ||
        sw?.attackCategory === 'WEAPON_HEAVY' ||
        sw?.attackCategory === 'GRAB_BITE' ||
        sw?.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE'
    );

    this._emit('PLAYER_HIT', {
      physDmg: Math.floor(physDmg),
      elemDmg: Math.floor(finalElemDmg),
      totalDmg,
      reason,
      playerHP: this.player.hp,
      incomingDirX,
      incomingDirY,
      isHeavy,
    });

    if (wouldDisarmInPrologue) {
      this._triggerPrologueDisarmClimax(
        sw?.isUnstoppableDisarmCleave ? 'UNSTOPPABLE_DISARM_CLEAVE' : 'LETHAL_ENRAGE_BLOW'
      );
      return;
    }

    if (this.player.hp <= 0) {
      this._emitDefeatOrRescue();
      return;
    }

    this._enterState(DUEL_STATES.PLAYER_HIT_STAGGER, 0.32);
  }

  _resolveSwingImpact() {
    const swing = this.currentSwing;
    if (!swing) {
      this._advanceChainOrNeutral();
      return;
    }

    if (this.prologueEnrageActive && swing.isPrologueEnrageStrike) {
      this.prologueEnrageSwingsResolved += 1;
    }

    const dmgMult = swing.damageMultiplier ?? (swing.isChop ? 2.0 : 1.0);
    const rawPhys = this.foe.slashDamage * dmgMult;
    const elemType = swing.bonusElement ?? this.foe.elementalType;
    const rawElem = (this.foe.elementalDamage ?? 0) + (swing.bonusElementDamage ?? 0);
    const isFinalInChain =
      Boolean(swing.isFinalChainPip) || this.chainIndex >= this.activeChain.length - 1;

    // 1. Check Active Left/Right Dodge (`i-frames` during ACTIVE phase!)
    if (this.dodge.phase === 'ACTIVE' && this.dodge.side) {
      if (swing.validDodges.includes(this.dodge.side)) {
        this.metrics.dodges += 1;
        this._addSuper(4.0);

        const triggersBreak =
          swing.triggersBreakOnDefense?.dodge ?? isFinalInChain;

        // Optional post-whiff Blue Stab Circle (`spawnsStabOnDodgeWhiff` / `spawnsStabSocket` in Campaign/Survival, disabled in Arena PvP!)
        const stabSocket = swing.spawnsStabOnDodgeWhiff ?? (triggersBreak ? swing.spawnsStabSocket : null);
        if (stabSocket && this.mode !== 'ARENA_PVP') {
          this.metrics.dodgeBreaks += 1;
          this._emit('BANNER_CALLOUT', { banner: 'Dodge!' });
          this.stabManager.spawnSequence(
            [{ socket: stabSocket }],
            this.input.hud.uiScale
          );
          this._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
          return;
        }

        if (triggersBreak) {
          this.metrics.dodgeBreaks += 1;
          const isHeavy = Boolean(swing.isHeavySlam || swing.isChop || swing.attackCategory === 'WEAPON_HEAVY');
          this._enterBreakWindow(
            'DODGE_BREAK',
            isHeavy ? BREAK_SPECS.DODGE_BREAK.heavySlamSec : BREAK_SPECS.DODGE_BREAK.durationSec,
            isHeavy ? BREAK_SPECS.DODGE_BREAK.heavyMaxHits : BREAK_SPECS.DODGE_BREAK.maxHits
          );
          return;
        }

        this._emit('BANNER_CALLOUT', { banner: 'Dodge!' });
        this._advanceChainOrNeutral();
        return;
      }

      // Wrong dodge direction or undodgeable tracking punch -> Clipped!
      this._applyFoeHitToPlayer(rawPhys, rawElem, elemType, 'DODGE_CLIPPED');
      return;
    }

    // 2. Check Active Center Shield Block
    const isBlockingReady =
      this.block.held &&
      !this.player.shieldBroken &&
      this.player.shieldHP > 0 &&
      this.block.startupTimerSec <= 0;

    if (isBlockingReady) {
      if (swing.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE') {
        // Unblockable attack crushes guard, deals 100% full damage, and deducts 2 ShieldHP (or shatters outright in Prologue Enrage)!
        const drainPts = swing.shattersShieldOnBlock ? this.player.shieldHP : 2;
        this.player.shieldHP = Math.max(0, this.player.shieldHP - Math.max(2, drainPts));
        if (this.player.shieldHP === 0) {
          this.player.shieldBroken = true;
          if (this.block.held) {
            this.block.held = false;
            this._emit('PLAYER_BLOCK_END', { reason: 'SHIELD_BROKEN' });
          }
          this._emit('BANNER_CALLOUT', { banner: 'Shield Broken!' });
        }
        this._applyFoeHitToPlayer(rawPhys, rawElem, elemType, 'UNBLOCKABLE_GUARD_CRUSH');
        return;
      }

      const shieldDrain = computeFlatShieldDrain(
        swing.shieldDrainPoints ?? swing.baseSwingShieldDrain ?? 1,
        this.ebbIndex,
        this.player.hasBluntShieldMod
      );
      const shieldBefore = this.player.shieldHP;
      const shieldAfter = Math.max(0, shieldBefore - shieldDrain);
      this.player.shieldHP = shieldAfter;

      // Elemental Chip Bleed-Through (`100%` bleed if Shield lacks resistance to `elemType`!)
      const resistsElem =
        elemType && this.player.shieldResistances.includes(String(elemType).toLowerCase());
      const elemBleed = elemType && rawElem > 0 && !resistsElem ? Math.floor(rawElem) : 0;

      if (shieldAfter <= 0) {
        // Shield Shatter Event (`Shield Broken!`)
        this.player.shieldBroken = true;
        if (this.block.held) {
          this.block.held = false;
          this._emit('PLAYER_BLOCK_END', { reason: 'SHIELD_BROKEN' });
        }
        this._emit('BANNER_CALLOUT', { banner: 'Shield Broken!' });

        const overflowRatio = Math.max(0, shieldDrain - shieldBefore) / Math.max(1, shieldDrain);
        const overflowPhys = Math.floor(0.50 * overflowRatio * rawPhys);
        const totalBreakBleed = overflowPhys + elemBleed;
        this.metrics.hitsTaken += 1;

        if (totalBreakBleed > 0) {
          this.player.hp = Math.max(0, this.player.hp - totalBreakBleed);
          this.metrics.damageTakenHP += totalBreakBleed;
          this.metrics.damageTaken += totalBreakBleed;
          this._addSuper(35.0 * (totalBreakBleed / Math.max(1, this.player.maxHP)));
          if (String(elemType).toLowerCase() === 'drain' && elemBleed > 0) {
            this.foe.hp = Math.min(this.foe.maxHP, this.foe.hp + elemBleed);
          }
          if (this.player.hp <= 0) {
            this._emitDefeatOrRescue();
            return;
          }
        }
        this._enterState(DUEL_STATES.PLAYER_HIT_STAGGER, 0.35);
        return;
      }

      // Intact Block! Apply any unresisted elemental bleed directly to PlayerHP
      this.metrics.blocks += 1;
      this.metrics.shieldBlocks += 1;
      this._addSuper(2.5);

      if (elemBleed > 0) {
        this.player.hp = Math.max(0, this.player.hp - elemBleed);
        this.metrics.damageTakenHP += elemBleed;
        this.metrics.damageTaken += elemBleed;
        if (String(elemType).toLowerCase() === 'drain') {
          const drainScale = this.foe.id === 'foe_17' ? 0.5 : 1.0;
          this.foe.hp = Math.min(this.foe.maxHP, this.foe.hp + Math.floor(elemBleed * drainScale));
        }
        this._emit('ELEMENTAL_SHIELD_BLEED', {
          element: elemType,
          bleedDamage: elemBleed,
          playerHP: this.player.hp,
        });
        if (this.player.hp <= 0) {
          this._emitDefeatOrRescue();
          return;
        }
      }

      const triggersBlockBreak =
        swing.triggersBreakOnDefense?.block ??
        (isFinalInChain && Boolean(swing.triggersBlockBreakOnFinal));

      const isHeavyBlock = Boolean(
        swing.isChop ||
          swing.isHeavySlam ||
          swing.isHeavyOvercommit ||
          swing.attackCategory === 'WEAPON_HEAVY' ||
          (swing.shieldDrainPoints ?? 1) >= 2
      );
      const knockbackSkidM = isHeavyBlock ? -0.28 : -0.14;
      this._emit('SHIELD_BLOCKED', {
        isHeavy: isHeavyBlock,
        knockbackSkidM,
        shieldDrain,
        shieldHP: this.player.shieldHP,
        maxShieldHP: this.player.maxShieldHP,
        shieldMaterialClass: this.player.shieldMaterialClass || 'STEEL',
        elemBleed,
        triggersBlockBreak,
      });

      if (triggersBlockBreak) {
        this.metrics.blockBreaks += 1;
        this._enterBreakWindow(
          'BLOCK_BREAK',
          this.foe.isFastBoss
            ? BREAK_SPECS.BLOCK_BREAK.fastBossSec
            : BREAK_SPECS.BLOCK_BREAK.durationSec,
          BREAK_SPECS.BLOCK_BREAK.maxHits
        );
        return;
      }

      this._emit('BANNER_CALLOUT', {
        banner: 'Blocked!',
        shieldHP: this.player.shieldHP,
        fromShieldBlocked: true,
      });
      this._advanceChainOrNeutral();
      return;
    }

    // 3. Unprotected or in dodge recovery -> Direct Hit!
    this._applyFoeHitToPlayer(rawPhys, rawElem, elemType, 'UNPROTECTED');
  }

  /* ------------------------------------------------------------------------ */
  /* Player Intent Handlers                                                   */
  /* ------------------------------------------------------------------------ */

  handleIntent(intent) {
    if (!intent) return;

    if (
      this.state === DUEL_STATES.VICTORY_SUMMARY ||
      this.state === DUEL_STATES.PLAYER_DEFEAT
    ) {
      return;
    }

    switch (intent.type) {
      case 'DODGE_START':
        this._onDodgeStart(intent.side || intent.direction);
        break;
      case 'DODGE_LEFT':
        this._onDodgeStart('LEFT');
        break;
      case 'DODGE_RIGHT':
        this._onDodgeStart('RIGHT');
        break;
      case 'DODGE_END': {
        const endSide = String(intent.side || intent.direction || '').toUpperCase();
        if (this.queuedDodge && (!endSide || this.queuedDodge.side === endSide)) {
          this.queuedDodge.held = false;
        }
        if (!endSide || this.dodge.side === endSide) {
          this.dodge.held = false;
          if (this.dodge.phase === 'ACTIVE' && this.dodge.timerSec > 0.42) {
            // End extended hold cleanly into recovery
            this.dodge.phase = 'RECOVERY';
            this.dodge.timerSec = 0.13;
          }
        }
        break;
      }
      case 'BLOCK_START':
        this._onBlockStart();
        break;
      case 'BLOCK_END':
        if (this.block.held) {
          this.block.held = false;
          this.block.releaseTimerSec = 0.067;
          this._emit('PLAYER_BLOCK_END', { reason: 'RELEASED' });
        }
        break;
      case 'SUPER_TAP':
        this._tryActivateSuper();
        break;
      case 'MAGIC_TAP':
        this._tryOpenMagicCanvas();
        break;
      case 'RUNE_POINTER_DOWN':
        if (this.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          this.magicController.beginStroke(
            intent.pointerId ?? 1,
            Number.isFinite(intent.x) ? intent.x : 0,
            Number.isFinite(intent.yUp) ? intent.yUp : 0
          );
        }
        break;
      case 'RUNE_POINTER_MOVE':
        if (this.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          this.magicController.moveStroke(
            intent.pointerId ?? 1,
            Number.isFinite(intent.x) ? intent.x : 0,
            Number.isFinite(intent.yUp) ? intent.yUp : 0
          );
        }
        break;
      case 'RUNE_POINTER_UP': {
        if (this.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          const res = this.magicController.endStroke(
            intent.pointerId ?? 1,
            Number.isFinite(intent.x) ? intent.x : 0,
            Number.isFinite(intent.yUp) ? intent.yUp : 0
          );
          if (res) this._resolveMagicCanvasResult(res);
        }
        break;
      }
      case 'RUNE_QUICK_KEY': {
        if (this.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          const slotIdx = Math.max(0, Math.trunc(Number(intent.slotIndex) || 0));
          const res = this.magicController.quickCastSlot(slotIdx);
          if (res) this._resolveMagicCanvasResult(res);
        }
        break;
      }
      case 'CLASH_TAP':
        this._onClashTap();
        break;
      case 'STAB_TAP':
      case 'STAB_KEY_TAP':
        this._onStabTap(intent);
        break;
      case 'SLASH_SWIPE':
        this._onSlashSwipe(intent);
        break;
      default:
        break;
    }
  }

  _clearDodge(reason = 'COMPLETE') {
    if (this.dodge.phase !== 'NONE') {
      const prevSide = this.dodge.side;
      this.dodge.phase = 'NONE';
      this.dodge.side = null;
      this.dodge.held = false;
      this.dodge.timerSec = 0;
      this._emit('PLAYER_DODGE_END', { side: prevSide, direction: prevSide, reason });
    }
  }

  _onDodgeStart(side) {
    const normSide = String(side || '').toUpperCase() === 'LEFT' ? 'LEFT' : 'RIGHT';
    if (this.state === DUEL_STATES.PLAYER_HIT_STAGGER) {
      // Buffer forced-dodge pressed during hit/shield-break stagger so Renn evades on frame 1 of recovery!
      this.queuedDodge = {
        side: normSide,
        held: true,
        tapBuffered: this.stateTimerSec <= 0.28,
      };
      return;
    }
    if (
      this.state === DUEL_STATES.SWORD_CLASH_QTE ||
      this.state === DUEL_STATES.MAGIC_RUNE_CANVAS ||
      this.state === DUEL_STATES.MAGIC_CAST_EFFECT ||
      this.state === DUEL_STATES.SUPER_SEQUENCE ||
      this.state === DUEL_STATES.KEEPER_LENS_CHOICE ||
      this.state === DUEL_STATES.FINISHING_BONUS_PHASE
    ) {
      return;
    }
    if (!this.slashBuffer.cancelForDefense()) {
      return;
    }
    if (this.dodge.phase !== 'NONE') {
      // If already ACTIVE on the exact same side, seamlessly extend/refresh ACTIVE evade
      // without dropping i-frames into a 2-frame STARTUP gap or cutting off the Dodge clip!
      if (this.dodge.phase === 'ACTIVE' && this.dodge.side === normSide) {
        this.dodge.held = true;
        this.dodge.timerSec = 0;
        return;
      }
      // Allow zero-lockout chain-dodging out of RECOVERY or switching sides (`LEFT <-> RIGHT`) mid-chain!
      const canChainFromRecovery = this.dodge.phase === 'RECOVERY';
      const canSwitchActiveSide =
        this.dodge.phase === 'ACTIVE' &&
        this.dodge.side !== normSide &&
        this.dodge.timerSec >= 0.10;
      if (!canChainFromRecovery && !canSwitchActiveSide) {
        return;
      }
      this._clearDodge('CHAIN_DODGE');
    }
    if (this.block.held) {
      this.block.held = false;
      this._emit('PLAYER_BLOCK_END', { reason: 'DODGE_CANCEL' });
    }
    this.queuedDodge = null;
    this.dodge.side = normSide;
    this.dodge.held = true;
    this.dodge.phase = 'STARTUP';
    this.dodge.timerSec = 2 * FIXED_DT; // 2 frames (33.3ms) startup!
    const clip = normSide === 'LEFT' ? 'Dodge_Left' : 'Dodge_Right';
    this._emit('PLAYER_DODGE_START', {
      side: normSide,
      direction: normSide,
      animClip: clip,
      clip,
    });
  }

  _onBlockStart() {
    if (this.player.shieldBroken || this.player.shieldHP <= 0) {
      this._emit('SHIELD_UNAVAILABLE_CLICK', {});
      return;
    }
    if (
      this.state === DUEL_STATES.SWORD_CLASH_QTE ||
      this.state === DUEL_STATES.MAGIC_RUNE_CANVAS ||
      this.state === DUEL_STATES.MAGIC_CAST_EFFECT ||
      this.state === DUEL_STATES.SUPER_SEQUENCE ||
      this.state === DUEL_STATES.PLAYER_HIT_STAGGER ||
      this.state === DUEL_STATES.KEEPER_LENS_CHOICE ||
      this.state === DUEL_STATES.FINISHING_BONUS_PHASE
    ) {
      return;
    }
    if (!this.slashBuffer.cancelForDefense()) {
      return;
    }
    this._clearDodge('BLOCK_CANCEL');
    const wasHeld = this.block.held;
    this.block.held = true;
    this.block.startupTimerSec = 2 * FIXED_DT; // 2 frames (33.3ms) raise!
    if (!wasHeld) {
      this._emit('PLAYER_BLOCK_START', { animClip: 'Block_Idle' });
    }
  }

  activateSuper() {
    return this._tryActivateSuper();
  }

  /**
   * Cycle 21: Casts the equipped Ring's primary (or specified slot) spell in one press
   * (used by Gamepad `X` / Square `buttons[2]` and `RT` `buttons[7]`).
   */
  castPrimaryMagicSpell(slotIndex = 0) {
    const idx = Math.max(0, Math.trunc(Number(slotIndex) || 0));
    if (this.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
      const res = this.magicController.quickCastSlot(idx);
      if (res) this._resolveMagicCanvasResult(res);
      return res;
    }
    if (!this._tryOpenMagicCanvas()) {
      return null;
    }
    const res = this.magicController.quickCastSlot(idx);
    if (res) {
      this._resolveMagicCanvasResult(res);
    }
    return res;
  }

  _tryActivateSuper() {
    if (this.superMeter < 100.0 || this.player.hp <= 0) return false;
    if (
      this.state === DUEL_STATES.SWORD_CLASH_QTE ||
      this.state === DUEL_STATES.SUPER_SEQUENCE ||
      this.state === DUEL_STATES.PLAYER_HIT_STAGGER ||
      this.state === DUEL_STATES.KEEPER_LENS_CHOICE ||
      this.state === DUEL_STATES.FINISHING_BONUS_PHASE ||
      this.state === DUEL_STATES.PRE_COMBAT_INSPECT ||
      this.state === DUEL_STATES.VICTORY_SUMMARY ||
      this.state === DUEL_STATES.PLAYER_DEFEAT
    ) {
      return false;
    }

    // Authentic Ebbsworn Super Carryover check (`±0.08s` of an Ultra Hit finisher!)
    this.superCarryoverActive =
      Math.abs(this.battleTimeSec - this.lastUltraFinisherTimeSec) <= 0.085;

    this.superMeter = 0;
    this.hitstopTimerSec = 0;
    this.microSlowMoTimerSec = 0;
    this.metrics.supersUsed += 1;
    this.slashBuffer.reset();
    this.comboTracker.resetChain();
    this.currentSwing = null;
    this.activeChain = [];

    this.superPhase = 'SHOCKWAVE_BURST';
    this.worldTimeScale = 1.0;
    this._emit('SUPER_ACTIVATED', { carryover: this.superCarryoverActive });
    this._enterState(DUEL_STATES.SUPER_SEQUENCE, 0.45);
    return true;
  }

  _tryOpenMagicCanvas() {
    if (!this.magicController.isReady()) return false;
    if (
      this.state === DUEL_STATES.PRE_COMBAT_INSPECT ||
      this.state === DUEL_STATES.SWORD_CLASH_QTE ||
      this.state === DUEL_STATES.STAB_OPPORTUNITY ||
      this.state === DUEL_STATES.SUPER_SEQUENCE ||
      this.state === DUEL_STATES.MAGIC_RUNE_CANVAS ||
      this.state === DUEL_STATES.MAGIC_CAST_EFFECT ||
      this.state === DUEL_STATES.KEEPER_LENS_CHOICE ||
      this.state === DUEL_STATES.FINISHING_BONUS_PHASE ||
      this.state === DUEL_STATES.VICTORY_SUMMARY ||
      this.state === DUEL_STATES.PLAYER_DEFEAT
    ) {
      return false;
    }
    this._preMagicState = {
      state: this.state === DUEL_STATES.ENGAGE_INTRO ? DUEL_STATES.NEUTRAL_STANDOFF : this.state,
      stateTimerSec: this.state === DUEL_STATES.ENGAGE_INTRO ? 0.35 : this.stateTimerSec,
    };
    if (this.magicController.openCanvas()) {
      this._enterState(DUEL_STATES.MAGIC_RUNE_CANVAS, RUNE_CONSTANTS.DRAW_TIMEOUT_REAL_SEC);
      return true;
    }
    return false;
  }

  _resolveMagicCanvasResult(res) {
    if (res.outcome !== 'CAST_SUCCESS') {
      // Non-punitive fizzle: restore previous combat state & keep 100% ring charge!
      this._emit('MAGIC_FIZZLE', {
        drawnUnownedSpell: res.drawnUnownedSpell ?? null,
      });
      if (this._preMagicState) {
        this._enterState(this._preMagicState.state, this._preMagicState.stateTimerSec);
      } else {
        this._enterNeutralStandoff(0.25);
      }
      return;
    }

    this.metrics.magicsUsed += 1;
    this.metrics.magicCasts += 1;
    const def = res.spellDef;

    // Interrupt Wrecker swing & resolve spell effect!
    this.currentSwing = null;
    this.activeChain = [];
    this.slashBuffer.reset();
    this._pendingMagicStun = null;

    if (res.spellId === 'heal') {
      const prevHP = this.player.hp;
      this.player.hp = Math.min(this.player.maxHP, this.player.hp + res.scaledMagnitude);
      const actualHealedHP = Math.max(0, this.player.hp - prevHP);
      const healPayload = {
        spellId: 'heal',
        element: def.element || 'heal',
        tier: res.tier,
        healedHP: res.scaledMagnitude,
        actualHealedHP,
        playerHP: this.player.hp,
        maxPlayerHP: this.player.maxHP,
        emittedSuccessCompanion: true,
      };
      this._emit('MAGIC_CAST', healPayload);
      this._emit('MAGIC_CAST_SUCCESS', healPayload);
      this._enterState(DUEL_STATES.MAGIC_CAST_EFFECT, RUNE_CONSTANTS.CAST_ANIMATION_SEC);
      return;
    }

    if (res.spellId === 'shield') {
      const prevShieldHP = this.player.shieldHP;
      const wasBroken = Boolean(this.player.shieldBroken);
      this.player.shieldHP = Math.min(
        this.player.maxShieldHP,
        this.player.shieldHP + res.scaledMagnitude
      );
      if (this.player.shieldHP > 0) {
        this.player.shieldBroken = false; // Repairs broken 0 shield!
      }
      const shieldPayload = {
        spellId: 'shield',
        element: def.element || 'shield',
        tier: res.tier,
        restoredShield: res.scaledMagnitude,
        actualRestoredShield: Math.max(0, this.player.shieldHP - prevShieldHP),
        repairedFromBroken: wasBroken && !this.player.shieldBroken,
        shieldHP: this.player.shieldHP,
        maxShieldHP: this.player.maxShieldHP,
        emittedSuccessCompanion: true,
      };
      this._emit('MAGIC_CAST', shieldPayload);
      this._emit('MAGIC_CAST_SUCCESS', shieldPayload);
      this._enterState(DUEL_STATES.MAGIC_CAST_EFFECT, RUNE_CONSTANTS.CAST_ANIMATION_SEC);
      return;
    }

    // Offensive Elemental Spell (`fire`, `ice`, `shock`, `poison`, `light`, `dark`)
    const spellElement = def.element || res.spellId;
    const mElem = computeFoeElementMultiplier(spellElement, this.foe);
    if (mElem === 0) {
      this._emit('BANNER_CALLOUT', { banner: 'IMMUNE!', source: 'MAGIC', spellId: res.spellId });
      const immunePayload = {
        spellId: res.spellId,
        element: spellElement,
        tier: res.tier,
        upfrontDamage: 0,
        elementMultiplier: 0,
        wasImmune: true,
        shockStunTriggered: false,
        chillAppliedSec: 0,
        dotTicksQueued: 0,
        emittedSuccessCompanion: true,
      };
      this._emit('MAGIC_CAST', immunePayload);
      this._emit('MAGIC_CAST_SUCCESS', immunePayload);
      this._enterState(DUEL_STATES.MAGIC_CAST_EFFECT, RUNE_CONSTANTS.CAST_ANIMATION_SEC);
      return;
    }

    const totalBaseScaled = res.baseMagnitude * res.potencyMultiplier * mElem;
    const upfrontRatio = Number(def.upfrontRatio ?? 1.0);
    const upfrontDmg = Math.floor(totalBaseScaled * upfrontRatio + 1e-9);
    const chillDurSec = Number(def.chillDurationSec ?? def.slowDurationSec ?? 0);
    const dotTicks = Number(def.dotTicks ?? 0);
    const dotRatioPerTick = Number(def.dotRatioPerTick ?? def.dotTickRatio ?? 0);
    const stunDurationSec = Number(
      def.stunDurationSec ?? (res.spellId === 'shock' ? BREAK_SPECS.MAGIC_STUN.durationSec : 0)
    );
    const stunMaxHits = Number(
      def.stunMaxHits ?? BREAK_SPECS.MAGIC_STUN.maxHits
    );

    if (chillDurSec > 0) {
      this.chillRemainingSec = Math.max(this.chillRemainingSec, chillDurSec);
    }

    if (dotTicks > 0 && dotRatioPerTick > 0) {
      const dmgPerTick = Math.max(1, Math.floor(totalBaseScaled * dotRatioPerTick + 1e-9));
      this.activeDots.push({
        spellId: res.spellId,
        element: spellElement,
        dmgPerTick,
        ticksRemaining: dotTicks,
        tickTimerSec: 1.0,
      });
    }

    if (stunDurationSec > 0) {
      this._pendingMagicStun = {
        durationSec: stunDurationSec,
        maxHits: stunMaxHits,
        spellId: res.spellId,
      };
    }

    const castPayload = {
      spellId: res.spellId,
      element: spellElement,
      tier: res.tier,
      upfrontDamage: upfrontDmg,
      elementMultiplier: mElem,
      wasImmune: false,
      chillAppliedSec: chillDurSec,
      dotTicksQueued: dotTicks > 0 && dotRatioPerTick > 0 ? dotTicks : 0,
      shockStunTriggered: stunDurationSec > 0,
      stunDurationSec,
      emittedSuccessCompanion: true,
    };
    this._emit('MAGIC_CAST', castPayload);
    this._emit('MAGIC_CAST_SUCCESS', castPayload);

    const killCheck = this._applyDamageToFoe(upfrontDmg, { source: 'MAGIC' });
    if (killCheck.killed || killCheck.keeperChoice) {
      this._pendingMagicStun = null;
    } else {
      this._enterState(DUEL_STATES.MAGIC_CAST_EFFECT, RUNE_CONSTANTS.CAST_ANIMATION_SEC);
    }
  }

  get clashBalance() {
    return this.state === DUEL_STATES.SWORD_CLASH_QTE ? this.clash.meter : 0.50;
  }

  _onClashTap() {
    if (this.state !== DUEL_STATES.SWORD_CLASH_QTE) return;
    if (this.clash.tapsThisSecond >= 14) return; // Hardware touch-bounce cap: 14 taps/sec
    this.clash.tapsThisSecond += 1;
    this.clash.meter = Math.min(1.0, this.clash.meter + 0.118);
    this.clash.balance = this.clash.meter;
    this._emit('CLASH_TUG_TAP', {
      clashBalance: this.clash.meter,
      tapsThisSecond: this.clash.tapsThisSecond,
    });
    if (this.clash.meter >= 1.0) {
      this._resolveClashWin();
    }
  }

  _resolveClashWin() {
    this.clashCooldownSec = 18.0;
    this.metrics.clashWins += 1;
    // Arena PvP grants 100% instant Super on Clash Win; Campaign grants +25%
    this._addSuper(this.mode === 'ARENA_PVP' ? 100.0 : 25.0);
    this._emit('SWORD_CLASH_WIN', { superMeter: this.superMeter });

    // In Campaign/Survival, 50% chance to spawn 1-3 chained Blue Stab Circles!
    if (this.mode !== 'ARENA_PVP' && this.rng() < 0.50) {
      const sockets = ['chest', 'left_shoulder', 'head'];
      const count = 1 + (Math.floor(this.rng() * 3) % 3);
      const specs = sockets.slice(0, count).map((socket) => ({ socket }));
      this.stabManager.spawnSequence(specs, this.input.hud.uiScale);
      this._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.35 * count);
      return;
    }

    this._enterBreakWindow(
      'CLASH_BREAK',
      BREAK_SPECS.CLASH_BREAK.durationSec,
      BREAK_SPECS.CLASH_BREAK.maxHits
    );
  }

  _resolveClashLoss() {
    this.clashCooldownSec = 18.0;
    this.metrics.clashLosses += 1;
    const rawPhys = 1.25 * this.foe.slashDamage;
    const rawElem = this.foe.elementalDamage ?? 0;
    this._emit('SWORD_CLASH_LOSS', {});
    this._applyFoeHitToPlayer(rawPhys, rawElem, this.foe.elementalType, 'CLASH_LOSS');
  }

  _onStabTap(intent) {
    if (this.state !== DUEL_STATES.STAB_OPPORTUNITY || !this.stabManager.isActive()) return;
    if (
      intent.type === 'STAB_TAP' &&
      (!Number.isFinite(intent.x) ||
        !Number.isFinite(intent.yUp) ||
        !this.stabManager.hitTest(intent.x, intent.yUp, false))
    ) {
      return;
    }

    const hitInfo = this.stabManager.consumeHit();
    if (!hitInfo) return;

    this.metrics.stabs += 1;
    this.metrics.stabsLanded += 1;
    this._addSuper(8.0);
    this._emit('BANNER_CALLOUT', { banner: 'Stab!', socket: hitInfo.socket });

    // Official Ebbsworn Stab rule: 2.0x Raw Physical ONLY (`0.0x` weapon elemental)
    const dmg = this._calculatePlayerSlashDamage(2.0, 0.0);
    const killCheck = this._applyDamageToFoe(dmg.physHitDmg, { source: 'STAB' });
    if (killCheck.killed || killCheck.keeperChoice) return;

    if (hitInfo.sequenceComplete) {
      this._enterBreakWindow(
        'STAB_BREAK',
        BREAK_SPECS.STAB_BREAK.durationSec,
        BREAK_SPECS.STAB_BREAK.maxHits
      );
    } else {
      // Refresh window for next chained Stab reticle
      this.stateTimerSec = this.stabManager.activeReticle.lifetimeSec;
    }
  }

  _onSlashSwipe(intent) {
    const dir = intent.dir & 7;
    const swipeVec = intent.vector || unitVectorForDir(dir);

    // 1. Post-KO `FINISHING BONUS!` frantic slashes (`0.16s` halved cooldown!)
    if (this.state === DUEL_STATES.FINISHING_BONUS_PHASE) {
      if (this.metrics.finishingCooldownSec <= 0) {
        this.metrics.overkillHits += 1;
        this.metrics.finishingCooldownSec = 0.16;
        const dmg = this._calculatePlayerSlashDamage(1.25, 1.0);
        this._emit('FINISHING_BONUS_SLASH', {
          dir,
          animClip: DIR_ANIM_CLIPS[dir],
          overkillHits: this.metrics.overkillHits,
          damage: dmg.totalHitDmg,
          weaponElement: dmg.weaponElement,
        });
      }
      return;
    }

    // 2. Active Enemy Swing -> PARRY CHECK (`PERFECT_PARRY` window)!
    if (this.state === DUEL_STATES.FOE_ACTIVE_SWING && this.currentSwing) {
      const parryEval = evaluateParryAngle(swipeVec, this.currentSwing, {
        strictOpposingOnly: this.strictOpposingParryOnly,
      });
      if (parryEval.valid) {
        this._handleValidParry(dir, 'ACTIVE_SWING', swipeVec);
        return;
      }
      if (parryEval.parryable) {
        this._emit('PARRY_MISSED_ANGLE', {
          dir,
          animClip: DIR_ANIM_CLIPS[dir],
          trajectory: this.currentSwing.trajectory ?? this.currentSwing.swingTravelDir ?? null,
          windowPhase: 'ACTIVE_SWING',
          dot: parryEval.dot,
          deviationFromOpposingDeg: parryEval.deviationFromOpposingDeg,
          idealOpposingDir: parryEval.idealOpposingDir,
          reason: parryEval.reason,
        });
      }
      // Wrong parry angle or unparryable body strike -> Renn swings & blow lands!
      this._emit('PLAYER_WHIFF_SLASH', {
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
        reason: 'FAILED_PARRY',
      });
      this._resolveSwingImpact();
      return;
    }

    // 3. Wrecker Wind-Up -> `Scratch!` chip, Generous Late-Windup Parry Lead Window (`NORMAL_PARRY`), or Whiff!
    if (this.state === DUEL_STATES.FOE_WINDUP && this.currentSwing) {
      const totalWindup = this.currentSwing.scaledWindupSec;
      const elapsedInSwing = this.swingElapsedSec;
      const remainingToImpact = totalWindup - elapsedInSwing;
      const inFirst45Pct = elapsedInSwing <= 0.45 * totalWindup;

      if (this.currentSwing.scratchable && inFirst45Pct && !this.scratchedCurrentSwing) {
        this.scratchedCurrentSwing = true;
        this.metrics.scratches += 1;
        this._addSuper(2.5);
        const dmg = this._calculatePlayerSlashDamage(0.20, 1.0);
        this._emit('BANNER_CALLOUT', {
          banner: 'Scratch!',
          damage: dmg.totalHitDmg,
          weaponElement: dmg.weaponElement,
          dir,
          animClip: DIR_ANIM_CLIPS[dir],
        });
        this._applyDamageToFoe(dmg.totalHitDmg, {
          weaponElement: dmg.weaponElement,
          elemHitDmg: dmg.elemHitDmg,
          wasImmune: dmg.wasImmune,
          source: 'SCRATCH',
        });
        return;
      }

      // Authentic Ebbsworn proportional late-windup parry lead window (`max(0.38s, min(0.48s, 0.52 * windup))`):
      // swiping within the opposing parry cone parries cleanly (`NORMAL_PARRY`) instead of taking damage!
      const lateParryLead = this.currentSwing.lateWindupParryLeadSec ?? 0.38;
      if (remainingToImpact <= lateParryLead) {
        const parryEval = evaluateParryAngle(swipeVec, this.currentSwing, {
          strictOpposingOnly: this.strictOpposingParryOnly,
        });
        if (parryEval.valid) {
          this._handleValidParry(dir, 'LATE_WINDUP', swipeVec);
          return;
        }
        if (parryEval.parryable) {
          this._emit('PARRY_MISSED_ANGLE', {
            dir,
            animClip: DIR_ANIM_CLIPS[dir],
            trajectory: this.currentSwing.trajectory ?? this.currentSwing.swingTravelDir ?? null,
            windowPhase: 'LATE_WINDUP',
            dot: parryEval.dot,
            deviationFromOpposingDeg: parryEval.deviationFromOpposingDeg,
            idealOpposingDir: parryEval.idealOpposingDir,
            reason: parryEval.reason,
          });
        }
      }

      // Wrong-direction or unparryable swipe in the final `0.28s` leaves Renn open when the blow lands!
      if (remainingToImpact <= 0.28) {
        this._emit('PLAYER_WHIFF_SLASH', {
          dir,
          animClip: DIR_ANIM_CLIPS[dir],
          reason: 'WRONG_LATE_PARRY',
        });
        this._clearDodge('PREMATURE_SLASH');
        if (this.block.held) {
          this.block.held = false;
          this._emit('PLAYER_BLOCK_END', { reason: 'PREMATURE_SLASH' });
        }
        this._resolveSwingImpact();
        return;
      }

      // Mid-windup non-scratch swipe: always play responsive sword swing + whoosh!
      this._emit('PLAYER_WHIFF_SLASH', {
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
        reason: 'EARLY_WINDUP_WHIFF',
      });
      return;
    }

    // 4. Wrecker Stepback Retreat -> `"Missed!"`
    if (this.state === DUEL_STATES.FOE_STEPBACK) {
      this._emit('BANNER_CALLOUT', {
        banner: 'Missed!',
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
      });
      return;
    }

    // 5. Neutral Guarded Wrecker -> Deflected (`0` damage) + immediate `0.15s` counter-chain!
    if (this.state === DUEL_STATES.NEUTRAL_STANDOFF) {
      this._emit('FOE_GUARD_DEFLECTED', {
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
        damage: 0,
      });
      this._enterState(DUEL_STATES.FOE_GUARD_DEFLECT, 0.15);
      return;
    }

    if (this.state === DUEL_STATES.FOE_GUARD_DEFLECT) {
      this._emit('FOE_GUARD_DEFLECTED', {
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
        damage: 0,
      });
      return;
    }

    // 6. Open Window (`BREAK_STUN_WINDOW` or `SUPER_SEQUENCE` Slow-Mo Slash Flurry)!
    const inSuperFlurry =
      this.state === DUEL_STATES.SUPER_SEQUENCE && this.superPhase === 'SLOW_MO_SLASHES';

    if (this.state === DUEL_STATES.BREAK_STUN_WINDOW || inSuperFlurry) {
      // During Super slow-mo flurry, slashes fire faster without standard 0.38s lockout
      if (inSuperFlurry) {
        this._executeOpenComboHit(dir, true);
        return;
      }

      const offerStatus = this.slashBuffer.offerSwipe({ dir, swipeVec });
      if (offerStatus === 'IMMEDIATE') {
        this.slashBuffer.startSlash({ dir, swipeVec });
        this._executeOpenComboHit(dir, false);
      }
      return;
    }

    // 7. Fallback (`ENGAGE_INTRO`, `STAB_OPPORTUNITY` missed tap-swipe, recovery, etc.):
    //    ensure 100% of player swipes outside stagger/QTE/rune-canvas produce a visible swing!
    if (
      this.state !== DUEL_STATES.PLAYER_HIT_STAGGER &&
      this.state !== DUEL_STATES.SWORD_CLASH_QTE &&
      this.state !== DUEL_STATES.MAGIC_RUNE_CANVAS
    ) {
      this._emit('PLAYER_WHIFF_SLASH', {
        dir,
        animClip: DIR_ANIM_CLIPS[dir],
        reason: this.state,
      });
    }
  }

  _handleValidParry(dir, windowPhase = 'ACTIVE_SWING', rawSwipeVec = null) {
    const swing = this.currentSwing;
    this.metrics.parries += 1;
    const isPerfectParry = windowPhase === 'ACTIVE_SWING';
    if (isPerfectParry) {
      this.metrics.perfectParries += 1;
    } else {
      this.metrics.normalParries += 1;
    }
    this.parriesLandedInChain += 1;
    this.slashBuffer.reset();
    this._clearDodge('PARRY_CANCEL');

    const swipeVec =
      rawSwipeVec && Number.isFinite(rawSwipeVec.x) && Number.isFinite(rawSwipeVec.y)
        ? normalize2D(rawSwipeVec.x, rawSwipeVec.y)
        : unitVectorForDir(dir);
    const swipeX = swipeVec.x ?? 0;
    const parryClip =
      swipeX < -0.25 ? 'Parry_Left' : swipeX > 0.25 ? 'Parry_Right' : 'Parry_Deflect';
    const parryQuality = isPerfectParry ? 'PERFECT_PARRY' : 'NORMAL_PARRY';

    // Check Sword Clash QTE trigger (`WEAPON_HEAVY` + `clashCooldown == 0`)
    const clashProb = swing.clashChanceOnParry ?? (swing.attackCategory === 'WEAPON_HEAVY' ? 0.25 : 0);
    if (clashProb > 0 && this.clashCooldownSec <= 0 && this.rng() < clashProb) {
      this.clash.meter = 0.50;
      this.clash.balance = 0.50;
      this.clash.timerSec = 0;
      this.clash.tapsThisSecond = 0;
      this.clash.tapWindowAccumSec = 0;
      // Human-calibrated Clash pushback (`3.40–4.92 taps/sec` across Lv 1–200, strictly `<= 5.5 taps/sec`)
      this.clash.pushDecayRate = Math.max(
        0.20,
        Math.min(0.38, 0.20 + 0.0009 * this.foe.level)
      );
      this._enterState(DUEL_STATES.SWORD_CLASH_QTE, 3.60);
      return;
    }

    this._addSuper(10.0);

    const isFinalInChain =
      Boolean(swing.isFinalChainPip) || this.chainIndex >= this.activeChain.length - 1;
    const explicitInterrupt =
      Boolean(swing.abortsChainOnParry) || Boolean(swing.triggersBreakOnDefense?.parry);
    const metParryQuota = this.parriesLandedInChain >= this.foe.parriesRequiredToBreak;

    if (explicitInterrupt || (isFinalInChain && metParryQuota) || (metParryQuota && isFinalInChain)) {
      this.metrics.parryBreaks += 1;
      this.hitstopTimerSec = 0.090; // 90ms dramatic Parry Break hitstop
      const isHeavyOvercommit = Boolean(
        swing.isHeavyOvercommit ||
        swing.attackCategory === 'WEAPON_HEAVY' ||
        this.foe.rig === 'RIG_D_GIANT'
      );

      this._emit('PLAYER_PARRY_SUCCESS', {
        dir,
        swipeX,
        parryClip,
        isBreak: true,
        isPerfectParry,
        parryQuality,
        windowPhase,
      });

      // In Campaign/Survival, 35% chance to expose a Blue Stab Reticle (`1.50s` human window) on Parry Break
      if (swing.spawnsStabOnParryBreak && this.mode !== 'ARENA_PVP') {
        this._emit('BANNER_CALLOUT', { banner: 'Parry Break!!', dir, swipeX, parryClip });
        this.stabManager.spawnSequence(
          [{ socket: swing.spawnsStabOnParryBreak }],
          this.input.hud.uiScale
        );
        this._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
        return;
      }

      this._enterBreakWindow(
        'PARRY_BREAK',
        isHeavyOvercommit
          ? BREAK_SPECS.PARRY_BREAK.heavyOvercommitSec
          : BREAK_SPECS.PARRY_BREAK.durationSec,
        isHeavyOvercommit
          ? BREAK_SPECS.PARRY_BREAK.heavyMaxHits
          : BREAK_SPECS.PARRY_BREAK.maxHits,
        { armPerfectParryRiposte: isPerfectParry, parryDir: dir, windowPhase }
      );
      return;
    }

    if (metParryQuota && this.activeChain.length === 1) {
      this.metrics.parryBreaks += 1;
      this.hitstopTimerSec = 0.090;
      this._emit('PLAYER_PARRY_SUCCESS', {
        dir,
        swipeX,
        parryClip,
        isBreak: true,
        isPerfectParry,
        parryQuality,
        windowPhase,
      });
      this._enterBreakWindow('PARRY_BREAK', null, null, {
        armPerfectParryRiposte: isPerfectParry,
        parryDir: dir,
        windowPhase,
      });
      return;
    }

    // Multi-parry chain continues (`Parry!` sparks + clang, Wrecker swings strike k+1!)
    this.hitstopTimerSec = 0.050; // 50ms crisp deflect hitstop
    this._emit('PLAYER_PARRY_SUCCESS', {
      dir,
      swipeX,
      parryClip,
      isBreak: false,
      isPerfectParry,
      parryQuality,
      windowPhase,
    });
    this._emit('BANNER_CALLOUT', {
      banner: 'Parry!',
      dir,
      swipeX,
      parryClip,
      parriesLandedInChain: this.parriesLandedInChain,
      parriesRequired: this.foe.parriesRequiredToBreak,
    });
    this._advanceChainOrNeutral();
  }

  _executeOpenComboHit(dir, inSuperFlurry = false) {
    const comboRes = this.comboTracker.registerHit(dir);
    if ((comboRes.hitNumber ?? 0) > this.metrics.maxComboChain) {
      this.metrics.maxComboChain = comboRes.hitNumber;
    }
    let physMult = comboRes.physMultiplier;

    const isRiposte = Boolean(
      !inSuperFlurry &&
        this.state === DUEL_STATES.BREAK_STUN_WINDOW &&
        this.breakHitsLanded === 0 &&
        this.parryCounterWindow?.active &&
        this.parryCounterWindow.remainingSec > 0
    );
    if (isRiposte) {
      this.parryCounterWindow.active = false;
      this.parryCounterWindow.remainingSec = 0;
      physMult = +(physMult * PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier).toFixed(6);
    }

    const isDodgeCounter = Boolean(
      !inSuperFlurry &&
        !isRiposte &&
        this.state === DUEL_STATES.BREAK_STUN_WINDOW &&
        this.breakHitsLanded === 0 &&
        this.dodgeCounterWindow?.active &&
        this.dodgeCounterWindow.remainingSec > 0
    );
    const dodgeSide = isDodgeCounter ? this.dodgeCounterWindow.dodgeSide : null;
    if (isDodgeCounter) {
      this.dodgeCounterWindow.active = false;
      this.dodgeCounterWindow.remainingSec = 0;
      physMult = +(physMult * DODGE_COUNTER_FLANK_SPEC.damageMultiplier).toFixed(6);
    }

    // Super Carryover bonus on 1st hit of Super Flurry if activated right on Ultra Finisher!
    if (inSuperFlurry && this.superCarryoverActive) {
      physMult = Math.max(physMult, 3.0);
      this.superCarryoverActive = false;
    }

    if (!inSuperFlurry) {
      this._addSuper(comboRes.superGain);
    }

    const weightProfile =
      this.player.weightProfile || resolveWeaponWeightProfile(this.player.weapon);
    const baseHs = weightProfile.baseHitstopSec ?? 0.058;
    const escalation = computeComboEscalationProfile(comboRes, weightProfile, inSuperFlurry);

    let finisherSpec = null;
    if (comboRes.isFinisher) {
      const rank = comboRes.tierRank || (comboRes.tier === 'ULTRA' ? 3 : comboRes.tier === 'MEGA' ? 2 : 1);
      finisherSpec =
        rank >= 3
            ? {
                tier: comboRes.tier || 'ULTRA',
                tierRank: 3,
                hitstopSec: +(baseHs * 2.32).toFixed(3),
                slowMoSec: 0.34,
                slowMoScale: 0.20,
                lungeTargetM: 0.52,
                lungeHoldSec: 0.42,
                sparkCount: escalation.sparkCount,
                finisherClip: 'Combo_Finish_Ultra',
              }
            : rank === 2
              ? {
                  tier: 'MEGA',
                  tierRank: 2,
                  hitstopSec: +(baseHs * 1.55).toFixed(3),
                  slowMoSec: 0.24,
                  slowMoScale: 0.32,
                  lungeTargetM: 0.43,
                  lungeHoldSec: 0.34,
                  sparkCount: escalation.sparkCount,
                  finisherClip: 'Combo_Finish_Mega',
                }
              : {
                  tier: 'HUGE',
                  tierRank: 1,
                  hitstopSec: baseHs, // 0.042s (light katana) | 0.058s (sword) | 0.078s (heavy axe/cleaver)
                  slowMoSec: 0.15,
                  slowMoScale: 0.45,
                  lungeTargetM: 0.36,
                  lungeHoldSec: 0.28,
                  sparkCount: escalation.sparkCount,
                  finisherClip: 'Combo_Finish_Huge',
                };

      this._emit('BANNER_CALLOUT', {
        banner: comboRes.banner,
        patternId: comboRes.patternId,
        tier: comboRes.tier,
        tierRank: finisherSpec.tierRank,
      });
      if (comboRes.tier === 'ULTRA') {
        this.lastUltraFinisherTimeSec = this.battleTimeSec;
      }
      if (!inSuperFlurry) {
        this.hitstopTimerSec = finisherSpec.hitstopSec;
        this.worldTimeScale = finisherSpec.slowMoScale;
        this.microSlowMoTimerSec = finisherSpec.slowMoSec;
      }
    }

    if (isRiposte) {
      this.hitstopTimerSec = Math.max(
        this.hitstopTimerSec,
        PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec
      );
    }

    const dmg = this._calculatePlayerSlashDamage(physMult, comboRes.elemMultiplier);
    const riposteCandidates = isRiposte
      ? ['Parry_Counter_Slash', DIR_ANIM_CLIPS[dir], 'Slash_UL2DR', 'Slash_L2R']
      : null;
    const primaryClipName = inSuperFlurry
      ? 'Super_Strike'
      : isRiposte
        ? 'Parry_Counter_Slash'
        : finisherSpec?.finisherClip || DIR_ANIM_CLIPS[dir];
    const apexSpec = resolveStrikeApexSpec(primaryClipName);
    const kineticProfile = resolveExaggeratedChoreographyProfile(primaryClipName);
    const kineticApexFeel = computeStrikeKineticFeelCurve(apexSpec.apexFrac, primaryClipName);
    const crescendo = computeComboCrescendoProfile(comboRes, inSuperFlurry);

    if (isRiposte && !comboRes.isFinisher && !inSuperFlurry) {
      this.worldTimeScale = LOST_ARK_ELDEN_RING_KINETIC_SPEC.riposteSlowMoScale;
      this.microSlowMoTimerSec = Math.max(
        this.microSlowMoTimerSec || 0,
        LOST_ARK_ELDEN_RING_KINETIC_SPEC.riposteSlowMoSec
      );
    }

    if (isRiposte) {
      this._emit('PARRY_RIPOSTE_HIT', {
        dir,
        dirName: DIR_NAMES[dir],
        primaryClipName: 'Parry_Counter_Slash',
        candidates: riposteCandidates,
        fallbackClip: DIR_ANIM_CLIPS[dir],
        riposteMultiplier: PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier,
        hitstopSec: PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec,
        slowMoSec: LOST_ARK_ELDEN_RING_KINETIC_SPEC.riposteSlowMoSec,
        kineticProfile,
        subAlertText: PERFECT_PARRY_RIPOSTE_SPEC.subAlertText,
        damage: dmg,
      });
    }

    if (isDodgeCounter) {
      this._emit('DODGE_COUNTER_HIT', {
        dir,
        dirName: DIR_NAMES[dir],
        dodgeSide,
        flankMultiplier: DODGE_COUNTER_FLANK_SPEC.damageMultiplier,
        subAlertText: DODGE_COUNTER_FLANK_SPEC.subAlertText,
        damage: dmg,
      });
    }

    if (dmg.elementResisted && dmg.elementType) {
      this._emit('ELEMENT_RESISTED', {
        elementType: dmg.elementType,
        elementalDamage: dmg.elementalDamage,
        elementMultiplier: dmg.elementMultiplier,
        wasImmune: dmg.wasImmune,
        source: 'SLASH',
      });
    }

    const subBassBloomTier = resolveSubBassImpactTier({
      isRiposte,
      isFinisher: Boolean(comboRes.isFinisher),
      tierRank: finisherSpec?.tierRank ?? comboRes.tierRank ?? 0,
      inSuperFlurry,
    });

    this._emit('PLAYER_SLASH_HIT', {
      dir,
      dirName: DIR_NAMES[dir],
      animClip: DIR_ANIM_CLIPS[dir],
      primaryClipName,
      apexSpec,
      kineticProfile,
      kineticApexFeel,
      crescendo,
      escalation,
      subBassBloomTier,
      inSuperFlurry,
      isRiposte,
      riposteMultiplier: isRiposte ? PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier : 1.0,
      riposteHitstopSec: isRiposte ? PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec : 0,
      riposteCandidates,
      isDodgeCounter,
      dodgeCounterMultiplier: isDodgeCounter ? DODGE_COUNTER_FLANK_SPEC.damageMultiplier : 1.0,
      dodgeSide,
      elementType: dmg.elementType,
      elementalDamage: dmg.elementalDamage,
      elementResisted: dmg.elementResisted,
      elementMultiplier: dmg.elementMultiplier,
      finisherSpec,
      weightProfile,
      combo: comboRes,
      damage: dmg,
      trail: this.player.trailProfile,
    });

    const killCheck = this._applyDamageToFoe(dmg.totalHitDmg, {
      weaponElement: dmg.weaponElement,
      elemHitDmg: dmg.elemHitDmg,
      wasImmune: dmg.wasImmune,
      source: 'SLASH',
    });
    if (killCheck.killed || killCheck.keeperChoice) return;

    if (!inSuperFlurry && this.state === DUEL_STATES.BREAK_STUN_WINDOW) {
      this.breakHitsLanded += 1;
      if (this.breakHitsLanded >= this.breakMaxHits) {
        this.slashBuffer.reset();
        this._enterNeutralStandoff();
      }
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Main 60 Hz Simulation Step (`step(dtRealSec)`)                           */
  /* ------------------------------------------------------------------------ */

  step(dtRealSec = FIXED_DT) {
    if (!Number.isFinite(dtRealSec) || dtRealSec < 0) {
      dtRealSec = FIXED_DT;
    }
    // Drain any queued input controller intents first
    const intents = this.input.drainIntents();
    for (const intent of intents) {
      this.handleIntent(intent);
    }

    if (
      this.state === DUEL_STATES.PRE_COMBAT_INSPECT ||
      this.state === DUEL_STATES.VICTORY_SUMMARY ||
      this.state === DUEL_STATES.PLAYER_DEFEAT
    ) {
      return this.getSnapshot();
    }

    const rawInputDt = dtRealSec;

    if (this.prologueDisarmTriggered) {
      if (this.hitstopTimerSec > 0) {
        this.hitstopTimerSec = Math.max(0, this.hitstopTimerSec - dtRealSec);
      }
      return this.getSnapshot();
    }

    if (this.prologueSafety && !this.prologueEnrageActive && !this.prologueDisarmTriggered) {
      this.prologueFightElapsedSec += rawInputDt;
      if (this.player.hp <= PROLOGUE_SAFETY_SPEC.lowHPFraction * this.player.maxHP) {
        this._prologueRescue('LOW_HP');
      } else if (this.prologueFightElapsedSec >= PROLOGUE_SAFETY_SPEC.timeLimitSec) {
        this._prologueRescue('TIME_LIMIT');
      }
    }

    if (this.prologueEnrageActive && !this.prologueDisarmTriggered) {
      this.prologueEnrageElapsedSec += rawInputDt;
      if (this.prologueEnrageElapsedSec >= 5.0) {
        this._triggerPrologueDisarmClimax('ENRAGE_DURATION_CAP');
        return this.getSnapshot();
      }
    }

    // Hitstop freeze (`50ms` Parry / `90ms` Parry Break / `100ms` Riposte / `55/90/135ms` HUGE/MEGA/ULTRA finishers)
    // Note: advance `slashBuffer` on real-time input clock so hitstop never drops follow-up combo swipes!
    if (this.hitstopTimerSec > 0) {
      const consumed = Math.min(dtRealSec, this.hitstopTimerSec);
      this.hitstopTimerSec = Math.max(0, this.hitstopTimerSec - consumed);
      dtRealSec -= consumed;
      if (dtRealSec <= 1e-6) {
        const hsBufEvents = this.slashBuffer.update(rawInputDt);
        if (
          hsBufEvents.readyBufferedSwipe &&
          this.state === DUEL_STATES.BREAK_STUN_WINDOW &&
          this.hitstopTimerSec <= 1e-6
        ) {
          this.slashBuffer.startSlash(hsBufEvents.readyBufferedSwipe);
          this._executeOpenComboHit(hsBufEvents.readyBufferedSwipe.dir, false);
        }
        return this.getSnapshot();
      }
    }

    // Update Magic Ring real-time cooldown / Rune Canvas timer (uses real-time seconds!)
    const magicUpdateRes = this.magicController.update(dtRealSec);
    if (magicUpdateRes) {
      this._resolveMagicCanvasResult(magicUpdateRes);
    }

    // Micro slow-mo decay on combo finishers
    if (this.microSlowMoTimerSec > 0) {
      this.microSlowMoTimerSec = Math.max(0, this.microSlowMoTimerSec - dtRealSec);
      if (this.microSlowMoTimerSec === 0 && this.state === DUEL_STATES.BREAK_STUN_WINDOW) {
        this.worldTimeScale = 1.0;
      }
    }

    const dtWorld = dtRealSec * this.worldTimeScale;
    this.battleTimeSec += dtRealSec;

    if (this.clashCooldownSec > 0) {
      this.clashCooldownSec = Math.max(0, this.clashCooldownSec - dtRealSec);
    }
    if (this.chillRemainingSec > 0) {
      this.chillRemainingSec = Math.max(0, this.chillRemainingSec - dtWorld);
    }

    // Tick active Elemental DoTs (`Shock`, `Poison`, `Light`)
    for (let i = this.activeDots.length - 1; i >= 0; i -= 1) {
      const dot = this.activeDots[i];
      dot.tickTimerSec -= dtWorld;
      if (dot.tickTimerSec <= 0 && this.foe.hp > 0 && this.state !== DUEL_STATES.FINISHING_BONUS_PHASE) {
        dot.tickTimerSec += 1.0;
        dot.ticksRemaining -= 1;
        this._emit('DOT_TICK', {
          spellId: dot.spellId,
          element: dot.element,
          damage: dot.dmgPerTick,
        });
        const killCheck = this._applyDamageToFoe(dot.dmgPerTick, { source: 'DOT' });
        if (killCheck.killed) return this.getSnapshot();
        if (dot.ticksRemaining <= 0) {
          this.activeDots.splice(i, 1);
        }
      }
    }

    // Tick Dodge State (`STARTUP -> ACTIVE (0.42s tap / 0.85s hold) -> RECOVERY (0.13s-0.15s)`)
    if (this.dodge.phase !== 'NONE') {
      if (this.dodge.phase === 'STARTUP') {
        this.dodge.timerSec -= dtRealSec;
        if (this.dodge.timerSec <= 0) {
          this.dodge.phase = 'ACTIVE';
          this.dodge.timerSec = 0;
        }
      } else if (this.dodge.phase === 'ACTIVE') {
        this.dodge.timerSec += dtRealSec;
        const maxActive = this.dodge.held ? 0.85 : 0.42;
        if (this.dodge.timerSec >= maxActive) {
          this.dodge.phase = 'RECOVERY';
          this.dodge.timerSec = this.dodge.held ? 0.15 : 0.13;
          this.dodge.held = false;
        }
      } else if (this.dodge.phase === 'RECOVERY') {
        this.dodge.timerSec -= dtRealSec;
        if (this.dodge.timerSec <= 0) {
          this._clearDodge('RECOVERY_COMPLETE');
        }
      }
    }

    // Tick Shield Block startup/release
    if (this.block.startupTimerSec > 0) {
      this.block.startupTimerSec = Math.max(0, this.block.startupTimerSec - dtRealSec);
    }
    if (this.block.releaseTimerSec > 0) {
      this.block.releaseTimerSec = Math.max(0, this.block.releaseTimerSec - dtRealSec);
    }

    // Tick 1-Slot Slash Buffer & Combo inter-hit timeout (using real-time input clock `rawInputDt`)
    const bufEvents = this.slashBuffer.update(rawInputDt);
    if (
      bufEvents.readyBufferedSwipe &&
      this.state === DUEL_STATES.BREAK_STUN_WINDOW
    ) {
      this.slashBuffer.startSlash(bufEvents.readyBufferedSwipe);
      this._executeOpenComboHit(bufEvents.readyBufferedSwipe.dir, false);
      if (this.state !== DUEL_STATES.BREAK_STUN_WINDOW) {
        return this.getSnapshot();
      }
    }

    if (this.state === DUEL_STATES.BREAK_STUN_WINDOW) {
      this.comboTracker.update(dtRealSec);
    }

    // Update Arena PvP Wrecker Controller if active
    if (this.arenaFoeController) {
      const pvpRes = this.arenaFoeController.update(dtRealSec, {
        isFoeNeutral: this.state === DUEL_STATES.NEUTRAL_STANDOFF,
      });
      if (pvpRes.selfDizzyTriggered && this.state === DUEL_STATES.NEUTRAL_STANDOFF) {
        this._emit('FOE_IDLE_SELF_DIZZY', {});
        this._enterBreakWindow('DODGE_BREAK', 2.0, 4, { skipDodgeCounter: true });
        return this.getSnapshot();
      }
    }

    // State-specific timer & transition progression
    switch (this.state) {
      case DUEL_STATES.ENGAGE_INTRO: {
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          this._enterNeutralStandoff(0.45);
        }
        break;
      }

      case DUEL_STATES.NEUTRAL_STANDOFF: {
        if (this.mode === 'ARENA_PVP') {
          // Human Wrecker drives swings; wait for commandSwipeAttack / self-dizzy
          break;
        }
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          this.startFoeChain(this._buildDefaultFoeChain());
        }
        break;
      }

      case DUEL_STATES.FOE_GUARD_DEFLECT: {
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          if (this.mode === 'ARENA_PVP') {
            this._enterNeutralStandoff(4.0);
          } else {
            this.startFoeChain(this._buildDefaultFoeChain());
          }
        }
        break;
      }

      case DUEL_STATES.FOE_STEPBACK: {
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          this._advanceChainOrNeutral();
        }
        break;
      }

      case DUEL_STATES.FOE_WINDUP: {
        this.swingElapsedSec += dtWorld;
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          if (this.currentSwing) {
            this._enterState(
              DUEL_STATES.FOE_ACTIVE_SWING,
              this.currentSwing.activeWindowSec
            );
          } else {
            this._enterNeutralStandoff(0.35);
          }
        }
        break;
      }

      case DUEL_STATES.FOE_ACTIVE_SWING: {
        this.swingElapsedSec += dtWorld;
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          this._resolveSwingImpact();
        }
        break;
      }

      case DUEL_STATES.PLAYER_HIT_STAGGER: {
        this.stateTimerSec -= dtWorld;
        if (this.stateTimerSec <= 0) {
          this._advanceChainOrNeutral();
          if (this.queuedDodge && (this.queuedDodge.held || this.queuedDodge.tapBuffered)) {
            const q = this.queuedDodge;
            this.queuedDodge = null;
            this._onDodgeStart(q.side);
            if (this.dodge.phase !== 'NONE') {
              this.dodge.held = Boolean(q.held);
            }
          } else {
            this.queuedDodge = null;
          }
        }
        break;
      }

      case DUEL_STATES.SWORD_CLASH_QTE: {
        this.clash.timerSec += dtRealSec;
        this.clash.tapWindowAccumSec += dtRealSec;
        if (this.clash.tapWindowAccumSec >= 1.0) {
          this.clash.tapWindowAccumSec -= 1.0;
          this.clash.tapsThisSecond = 0;
        }
        this.clash.meter -= this.clash.pushDecayRate * dtRealSec;
        this.clash.balance = Math.max(0, Math.min(1, this.clash.meter));
        if (this.clash.meter <= 0) {
          this.clash.meter = 0;
          this.clash.balance = 0;
          this._resolveClashLoss();
        } else if (this.clash.timerSec >= 3.60) {
          if (this.clash.meter >= 0.50) {
            this._resolveClashWin();
          } else {
            this._resolveClashLoss();
          }
        }
        break;
      }

      case DUEL_STATES.STAB_OPPORTUNITY: {
        const stabUpd = this.stabManager.update(dtRealSec);
        if (stabUpd.expired || !this.stabManager.isActive()) {
          this.stabManager.reset();
          this._enterNeutralStandoff(0.35);
        } else if (this.stabManager.activeReticle) {
          const r = this.stabManager.activeReticle;
          const rem = Number.isFinite(r.remainingSec)
            ? r.remainingSec
            : (r.lifetimeSec ?? 1.50) - (r.elapsedSec ?? 0);
          this.stateTimerSec = Math.max(0, Number.isFinite(rem) ? rem : 0);
        }
        break;
      }

      case DUEL_STATES.MAGIC_RUNE_CANVAS: {
        if (!this.magicController.canvasOpen) {
          this._enterNeutralStandoff(0.30);
        }
        break;
      }

      case DUEL_STATES.BREAK_STUN_WINDOW: {
        // Use real-time seconds so finisher micro-slow-mo doesn't artificially alter hit budget
        this.stateTimerSec -= dtRealSec;
        if (this.parryCounterWindow?.active) {
          this.parryCounterWindow.remainingSec = Math.max(
            0,
            this.parryCounterWindow.remainingSec - dtRealSec
          );
          if (this.parryCounterWindow.remainingSec <= 0) {
            this.parryCounterWindow.active = false;
          }
        }
        if (this.dodgeCounterWindow?.active) {
          this.dodgeCounterWindow.remainingSec = Math.max(
            0,
            this.dodgeCounterWindow.remainingSec - dtRealSec
          );
          if (this.dodgeCounterWindow.remainingSec <= 0) {
            this.dodgeCounterWindow.active = false;
          }
        }
        if (this.stateTimerSec <= 0) {
          this.slashBuffer.reset();
          this.comboTracker.resetChain();
          this._enterNeutralStandoff();
        }
        break;
      }

      case DUEL_STATES.SUPER_SEQUENCE: {
        // Super sequence uses real-time durations (`0.45s` burst -> `1.80s` @ `0.40x` slow-mo slashes -> `2.50s` Dizzy)
        this.stateTimerSec -= dtRealSec;
        if (this.stateTimerSec <= 0) {
          if (this.superPhase === 'SHOCKWAVE_BURST') {
            this.superPhase = 'SLOW_MO_SLASHES';
            this.worldTimeScale = 0.40;
            this.comboTracker.resetChain();
            this.stateTimerSec = 1.80;
            this._emit('SUPER_SLOW_MO_SLASH_WINDOW', { durationRealSec: 1.80 });
          } else {
            this.superPhase = 'NONE';
            this.worldTimeScale = 1.0;
            this._emit('SUPER_DIZZY_STARS', { durationSec: 2.50 });
            this._enterBreakWindow(
              'SUPER_DIZZY',
              BREAK_SPECS.SUPER_DIZZY.durationSec,
              BREAK_SPECS.SUPER_DIZZY.maxHits
            );
          }
        }
        break;
      }

      case DUEL_STATES.MAGIC_CAST_EFFECT: {
        this.stateTimerSec -= dtRealSec;
        if (this.stateTimerSec <= 0) {
          if (this._pendingMagicStun && this.foe.hp > 0) {
            const pendingStun = this._pendingMagicStun;
            this._pendingMagicStun = null;
            this._enterBreakWindow(
              'MAGIC_STUN',
              pendingStun.durationSec,
              pendingStun.maxHits
            );
          } else {
            this._enterNeutralStandoff(0.40);
          }
        }
        break;
      }

      case DUEL_STATES.KEEPER_LENS_CHOICE: {
        this.stateTimerSec -= dtRealSec;
        if (this.stateTimerSec <= 0) {
          // Default to reclaiming sword if 8s timer expires without tapping the Keeper
          this.chooseBreakTheLens();
        }
        break;
      }

      case DUEL_STATES.FINISHING_BONUS_PHASE: {
        if (this.metrics.finishingCooldownSec > 0) {
          this.metrics.finishingCooldownSec = Math.max(
            0,
            this.metrics.finishingCooldownSec - dtRealSec
          );
        }
        this.stateTimerSec -= dtRealSec;
        if (this.stateTimerSec <= 0) {
          this._finalizeVictory();
        }
        break;
      }

      default:
        break;
    }

    return this.getSnapshot();
  }

  /**
   * Read-only snapshot consumed by WebGL2 Renderer, Camera Rails, Audio Mixer, and UI HUD.
   */
  getSnapshot() {
    return {
      state: this.state,
      stateTimerSec: this.stateTimerSec,
      battleTimeSec: this.battleTimeSec,
      worldTimeScale: this.worldTimeScale,
      hitstopTimerSec: this.hitstopTimerSec,
      playerHP: this.player.hp,
      maxPlayerHP: this.player.maxHP,
      playerHPBarHex: '#1B6BFF', // Canonical Ebbsworn electric cobalt-blue Player HP bar
      shieldHP: this.player.shieldHP,
      maxShieldHP: this.player.maxShieldHP,
      shieldRatio:
        this.player.shieldBroken || this.player.maxShieldHP <= 0
          ? 0
          : Math.max(0, Math.min(1, this.player.shieldHP / this.player.maxShieldHP)),
      shieldBroken: this.player.shieldBroken,
      superMeter: this.superMeter,
      superReady: this.superMeter >= 100.0,
      magicReady: this.magicController.isReady(),
      magicProgress: this.magicController.getMeterProgress(),
      magicCanvasOpen: this.magicController.canvasOpen,
      magicStrokes: this.magicController.strokes,
      foeHP: this.foe.hp,
      maxFoeHP: this.foe.maxHP,
      foeHPBarHex: '#D92B20', // Canonical Ebbsworn crimson-red Enemy HP bar
      foeName: this.foe.name,
      foeLevel: this.foe.level,
      giantWeaponStage: this.getGiantWeaponStage(),
      foeChilled: this.chillRemainingSec > 0,
      foeShockStunned: Boolean(
        this._pendingMagicStun ||
          (this.state === DUEL_STATES.BREAK_STUN_WINDOW && this.activeBreakKey === 'MAGIC_STUN')
      ),
      activeBreakKey: this.activeBreakKey,
      bossEnrageAura: resolveBossEnrageAuraState(this.foe, this.state),
      dodge: { ...this.dodge },
      blocking: this.block.held && !this.player.shieldBroken,
      stabReticle: this.stabManager.getVisualState(),
      clashMeter: this.state === DUEL_STATES.SWORD_CLASH_QTE ? this.clash.meter : null,
      clashBalance: this.state === DUEL_STATES.SWORD_CLASH_QTE ? this.clash.meter : null,
      parryCounterActive: Boolean(
        this.parryCounterWindow?.active && this.parryCounterWindow.remainingSec > 0
      ),
      parryCounterRemainingSec: this.parryCounterWindow?.remainingSec ?? 0,
      metrics: { ...this.metrics },
      victoryRewards: this.victoryRewards,
      duelReport: this.duelPerformanceReport,
      endingTriggered: this.endingTriggered,
    };
  }
}
