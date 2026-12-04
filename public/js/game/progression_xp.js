/**
 * Ebbsworn — Character Stats, 1/N Item Mastery, XP, Store, Potions & NG+ Engine
 *
 * Implements 100% of canonical Ebbsworn mathematical formulas from:
 *   - 02_items_equipment_and_magic.md (Section 6)
 *   - 01_combat_and_controls.md (Sections 6.1–6.3 & 7.3)
 *   - 03_world_story_and_progression.md (Section 2.2 & Section 3)
 */

import {
  ALL_ITEMS,
  ITEMS_BY_ID,
  STARTER_LOADOUT_IDS,
  DARK_MECH_LOADOUT_IDS,
  getEffectiveItemSpec,
  isItemUnlockedInStore,
} from '../data/items_db.js';
import {
  computeSpellMultiplier,
  computeRingCooldownSec,
  getElementalMultiplier,
  getRingAvailableSpells,
} from '../data/spells_db.js';

export const BASE_INNATE_STATS = Object.freeze({
  health: 2,   // 2 * 60 = 120 innate HP (+8 starter gear = 10 * 60 = 600 HP at BL1 Lv 1)
  attack: 10,  // 10 innate + 4 Ship's Cutlass = 14 Attack at BL1 Lv 1
  shield: 10,  // 10 innate + 9 Hatch Cover = 19 Shield at BL1 Lv 1
  magic: 10,   // 10 innate + 0 (no starter ring) = 10 Magic at BL1 Lv 1
});

export const HP_PER_HEALTH_POINT = 60;
export const SKILL_POINTS_PER_LEVEL_UP = 2;
export const SKILL_POINTS_PER_ITEM_MASTERY = 1;
export const UNMASTERED_SELL_RATIO = 0.25;
export const MASTERED_SELL_RATIO = 0.50;
export const FIRST_RESTAT_GOLD_COST = 100_000;
export const DISCARDED_XP_COLOR_HEX = '#D92B20';

export const EQUIP_SLOTS = Object.freeze(['weapon', 'shield', 'helmet', 'armor', 'ring']);

export const ENCHANTMENT_MULTIPLIERS = Object.freeze({
  gold: Object.freeze([0.15, 0.30, 0.50, 0.75]),
  goldDrop: Object.freeze([0.10, 0.20, 0.30, 0.40]),
  lifeDrop: Object.freeze([0.08, 0.16, 0.24, 0.32]),
  itemDrop: Object.freeze([0.04, 0.08, 0.14, 0.25]),
  xp: Object.freeze([0.15, 0.30, 0.50, 0.75]),
  xpGain: Object.freeze([1.25, 1.50, 2.00, 2.50]),
});

export const MOVE_DAMAGE_MULTIPLIERS = Object.freeze({
  blocked_neutral: Object.freeze({ phys: 0.00, elem: 0.00 }),
  scratch: Object.freeze({ phys: 0.20, elem: 1.00 }),
  normal: Object.freeze({ phys: 1.00, elem: 1.00 }),
  huge: Object.freeze({ phys: 2.00, elem: 1.00 }),
  mega: Object.freeze({ phys: 2.50, elem: 1.00 }),
  ultra: Object.freeze({ phys: 3.00, elem: 1.00 }),
  stab: Object.freeze({ phys: 2.00, elem: 0.00 }), // Official Ebbsworn rule: 2x raw physical only
  overkill: Object.freeze({ phys: 1.00, elem: 1.00 }),
});

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function createItemProgressRecord(itemId) {
  return {
    itemId,
    owned: false,
    xp: 0,
    masteredCycle: -1, // Matches state.ngPlusCycle when mastered in the current cycle
    everMastered: false,
    masteryCount: 0,
  };
}

/**
 * Creates a canonical fresh Ebb 1, Level 1 player progression state.
 */
export function createFreshPlayerProgressionState(options = {}) {
  const date = options.date ?? new Date();
  const itemProgress = {};
  for (const item of ALL_ITEMS) {
    itemProgress[item.id] = createItemProgressRecord(item.id);
  }

  for (const slot of EQUIP_SLOTS) {
    const starterId = STARTER_LOADOUT_IDS[slot];
    if (starterId) {
      itemProgress[starterId].owned = true;
    }
  }

  const state = {
    level: 1,
    currentLevelXP: 0,
    totalLifetimeXP: 0,
    unspentSkillPoints: 0,
    allocatedStats: {
      health: 0,
      attack: 0,
      shield: 0,
      magic: 0,
    },
    gold: options.startingGold ?? 0,
    ngPlusCycle: 0,
    bloodline: 1,
    restatCount: 0,
    equipped: {
      weapon: STARTER_LOADOUT_IDS.weapon,
      shield: STARTER_LOADOUT_IDS.shield,
      helmet: STARTER_LOADOUT_IDS.helmet,
      armor: STARTER_LOADOUT_IDS.armor,
      ring: STARTER_LOADOUT_IDS.ring,
    },
    savedPositiveLoadout: null,
    loanedNegativeBloodlineSet: false,
    itemProgress,
    potions: {
      small: options.startingSmallPotions ?? 0,
      full: options.startingFullPotions ?? 0,
      carryCap: options.classicCarryCap ? 5 : 99,
    },
    unlockFlags: {
      defeatedGodKing: false,
      defeatedZeroMech: false,
      reachedNegativeBloodline10: false,
      slainKuero: false,
      slainGortoel: false,
      slainEaloseum: false,
    },
    currentHP: 600,
    currentShieldHP: 19,
  };

  const totals = computePlayerTotals(state, date);
  state.currentHP = totals.maxHP;
  state.currentShieldHP = totals.maxShieldHP;
  return state;
}

/**
 * XP required to advance from Character Level L to L + 1:
 *   XPToNextLevel(L) = 500 + 250 * (L - 1) + 15 * (L - 1)^2
 */
export function xpRequiredForNextLevel(level) {
  const L = Math.max(1, Math.floor(level));
  const n = L - 1;
  return 500 + 250 * n + 15 * n * n;
}

/**
 * Total cumulative absorbed XP needed to reach targetLevel starting from Level 1 (0 XP).
 */
export function cumulativeXPForLevel(targetLevel) {
  const target = Math.max(1, Math.floor(targetLevel));
  let sum = 0;
  for (let l = 1; l < target; l += 1) {
    sum += xpRequiredForNextLevel(l);
  }
  return sum;
}

/**
 * Required Mastery XP for an item in New Game+ cycle C (C = 0 is Original Game):
 *   MasteryTargetXP(C) = BaseMasteryXP * (C + 1)
 */
export function getItemMasteryTargetXP(itemOrId, ngPlusCycle = 0) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) throw new Error(`Unknown Ebbsworn item: ${itemOrId}`);
  const cycle = Math.max(0, Math.floor(ngPlusCycle));
  return item.baseMasteryXP * (cycle + 1);
}

export function isItemMasteredInCycle(state, itemId) {
  const rec = state.itemProgress[itemId];
  if (!rec) return false;
  return rec.masteredCycle === state.ngPlusCycle;
}

/**
 * Store sellback value: 25% of base price unmastered, 50% once mastered (in current or prior cycle).
 */
export function getItemSellPrice(itemOrId, isMastered = false) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) throw new Error(`Unknown Ebbsworn item: ${itemOrId}`);
  return isMastered ? item.sellPriceMastered : item.sellPriceUnmastered;
}

/**
 * Computes complete effective player stats, combat pools, resistances, spells, and enchantments.
 */
export function computePlayerTotals(state, date = new Date()) {
  const gearStats = { health: 0, attack: 0, shield: 0, magic: 0 };
  const enchantments = {
    goldBonus: 0,
    goldDropBonus: 0,
    lifeDropBonus: 0,
    itemDropBonus: 0,
    xpGlobalMultiplier: 1.0,
    slotXpGainMultipliers: {
      weapon: 1.0,
      shield: 1.0,
      helmet: 1.0,
      armor: 1.0,
      ring: 1.0,
    },
  };

  const resolvedGear = {};
  let occupiedSlotCount = 0;

  for (const slot of EQUIP_SLOTS) {
    const itemId = state.equipped[slot];
    if (!itemId) {
      resolvedGear[slot] = null;
      continue;
    }
    occupiedSlotCount += 1;
    const spec = getEffectiveItemSpec(itemId, date);
    resolvedGear[slot] = spec;

    gearStats.health += spec.stats.health;
    gearStats.attack += spec.stats.attack;
    gearStats.shield += spec.stats.shield;
    gearStats.magic += spec.stats.magic;

    if (spec.enchantment) {
      const { type, tier } = spec.enchantment;
      const val = ENCHANTMENT_MULTIPLIERS[type][tier - 1];
      if (type === 'gold') enchantments.goldBonus += val;
      else if (type === 'goldDrop') enchantments.goldDropBonus += val;
      else if (type === 'lifeDrop') enchantments.lifeDropBonus += val;
      else if (type === 'itemDrop') enchantments.itemDropBonus += val;
      else if (type === 'xp') enchantments.xpGlobalMultiplier += val;
      else if (type === 'xpGain') enchantments.slotXpGainMultipliers[slot] = val;
    }
  }

  const totalStats = {
    health: BASE_INNATE_STATS.health + state.allocatedStats.health + gearStats.health,
    attack: BASE_INNATE_STATS.attack + state.allocatedStats.attack + gearStats.attack,
    shield: BASE_INNATE_STATS.shield + state.allocatedStats.shield + gearStats.shield,
    magic: BASE_INNATE_STATS.magic + state.allocatedStats.magic + gearStats.magic,
  };

  const maxHP = totalStats.health * HP_PER_HEALTH_POINT;
  const maxShieldHP = totalStats.shield;
  const rawPhysicalDamage = totalStats.attack;
  const weaponElement = resolvedGear.weapon?.element ?? null;
  const shieldResistances = resolvedGear.shield?.resistances ?? [];
  const activeSpells = resolvedGear.ring ? getRingAvailableSpells(resolvedGear.ring.id) : [];
  const ringBaseCooldownSec = resolvedGear.ring?.baseCooldownSec ?? null;
  const spellMultiplier = computeSpellMultiplier(totalStats.magic);
  const ringEffectiveCooldownSec = computeRingCooldownSec(ringBaseCooldownSec, totalStats.magic);

  return {
    level: state.level,
    occupiedSlotCount,
    innateStats: { ...BASE_INNATE_STATS },
    allocatedStats: { ...state.allocatedStats },
    gearStats,
    totalStats,
    maxHP,
    maxShieldHP,
    rawPhysicalDamage,
    weaponElement,
    shieldResistances,
    activeSpells,
    ringBaseCooldownSec,
    ringEffectiveCooldownSec,
    spellMultiplier,
    enchantments,
    resolvedGear,
  };
}

/**
 * Physical + Elemental Player Sword Strike Damage Formula (01_combat_and_controls.md Sec 6.2).
 */
export function computeWeaponStrikeDamage({
  totalAttack,
  weaponElement = null,
  moveType = 'normal',
  titanProfile = null,
}) {
  const mults = MOVE_DAMAGE_MULTIPLIERS[moveType];
  if (!mults) {
    throw new Error(`Unknown Ebbsworn strike moveType: ${moveType}`);
  }
  if (moveType === 'blocked_neutral') {
    return {
      physicalDamage: 0,
      elementalDamage: 0,
      totalDamage: 0,
      drainHealAmount: 0,
      elementalMultiplier: 1.0,
      isElementImmune: false,
    };
  }

  const physicalDamage = Math.max(1, Math.floor(totalAttack * mults.phys));
  let elementalDamage = 0;
  let drainHealAmount = 0;
  let elementalMultiplier = 1.0;
  let isElementImmune = false;

  if (weaponElement && mults.elem > 0) {
    const normElemType = typeof weaponElement.type === 'string'
      ? weaponElement.type.trim().toLowerCase()
      : null;
    elementalMultiplier = getElementalMultiplier(normElemType, titanProfile);
    isElementImmune = elementalMultiplier === 0.0;
    elementalDamage = Math.floor(weaponElement.amount * elementalMultiplier * mults.elem);
    if (normElemType === 'drain' && elementalDamage > 0) {
      drainHealAmount = elementalDamage;
    }
  }

  return {
    physicalDamage,
    elementalDamage,
    totalDamage: physicalDamage + elementalDamage,
    drainHealAmount,
    elementalMultiplier,
    isElementImmune,
  };
}

/**
 * Shield Block & Elemental Bleed-Through Resolution (01_combat_and_controls.md Sec 3.2 & 02 Sec 2).
 * Normalizes element & shieldResistances case-insensitively ('Fire' <-> 'fire').
 */
export function computeShieldBlockOutcome({
  currentShieldHP,
  incomingPhysDmg,
  incomingElement = null, // { type, amount } or null
  shieldDrain = 1,
  shieldResistances = [],
  unblockable = false,
}) {
  const incomingTypeLower = typeof incomingElement?.type === 'string'
    ? incomingElement.type.trim().toLowerCase()
    : null;
  const normalizedShieldResists = Array.isArray(shieldResistances)
    ? shieldResistances
      .filter((r) => typeof r === 'string')
      .map((r) => r.trim().toLowerCase())
    : [];
  const resistsElem = Boolean(
    incomingTypeLower && normalizedShieldResists.includes(incomingTypeLower),
  );

  if (unblockable || currentShieldHP <= 0) {
    const passiveElemFactor = resistsElem ? 0.5 : 1.0;
    const elemTaken = incomingElement ? Math.floor(incomingElement.amount * passiveElemFactor) : 0;
    return {
      blocked: false,
      shieldBroken: currentShieldHP <= 0,
      newShieldHP: Math.max(0, currentShieldHP),
      hpDamageTaken: Math.max(0, Math.floor(incomingPhysDmg)) + elemTaken,
      elementalBleedDamage: elemTaken,
      overflowPhysicalDamage: Math.max(0, Math.floor(incomingPhysDmg)),
    };
  }

  const rawNextShield = currentShieldHP - Math.max(1, Math.floor(shieldDrain));
  const shieldBroken = rawNextShield <= 0;
  const newShieldHP = Math.max(0, rawNextShield);

  // Unresisted elemental damage bleeds 100% through shield block; resisted bleeds 0%!
  const elementalBleedDamage = incomingElement && !resistsElem
    ? Math.floor(incomingElement.amount)
    : 0;

  // On Shield Broken!, 50% overflow physical damage hits PlayerHP
  const overflowPhysicalDamage = shieldBroken ? Math.floor(incomingPhysDmg * 0.50) : 0;

  return {
    blocked: !shieldBroken,
    shieldBroken,
    newShieldHP,
    hpDamageTaken: overflowPhysicalDamage + elementalBleedDamage,
    elementalBleedDamage,
    overflowPhysicalDamage,
  };
}

/**
 * Post-Battle Victory XP Formula with Ebbsworn's 5 Canonical Performance Modifiers (01 Sec 7.3).
 */
export function computeBattleVictoryXP({
  titanLevel,
  battleDurationSec = 30,
  overkillHits = 0,
  maxComboTierReached = 0, // 0 none, 1 Huge (3-hit), 2 Mega (4-hit), 3 Ultra (5-hit)
  shieldHPEnd = 0,
  maxShieldHP = 1,
  supersUsed = 0,
  spellsCast = 0,
  xpBonusMultiplier = 1.0,
}) {
  const lvl = Math.max(1, Math.floor(titanLevel));
  const baseBattleXP = 75 + 35 * lvl;

  const bSpeed = 0.30 * clamp(1.0 - (battleDurationSec - 15.0) / 75.0, 0.0, 1.0);
  const bFinish = 0.02 * Math.min(10, Math.max(0, overkillHits))
    + 0.05 * clamp(maxComboTierReached / 3.0, 0.0, 1.0);
  const bShield = maxShieldHP > 0
    ? 0.15 * clamp(shieldHPEnd / maxShieldHP, 0.0, 1.0)
    : 0.0;
  const bSuper = Math.min(0.15, 0.10 * Math.max(0, supersUsed));
  const bMagic = Math.min(0.15, 0.075 * Math.max(0, spellsCast));

  const totalModifierFraction = bSpeed + bFinish + bShield + bSuper + bMagic;
  const battleBonusXP = Math.floor(baseBattleXP * totalModifierFraction);
  const totalXP = Math.floor((baseBattleXP + battleBonusXP) * Math.max(1.0, xpBonusMultiplier));

  return {
    baseBattleXP,
    battleBonusXP,
    totalXP,
    modifiers: {
      speed: bSpeed,
      finishing: bFinish,
      shieldRemaining: bShield,
      superUsed: bSuper,
      magicUsed: bMagic,
      xpGearMultiplier: Math.max(1.0, xpBonusMultiplier),
    },
  };
}

/**
 * Applies absorbed Mastery XP to Renn's Character Level bar, handling single or multi-level jumps
 * (+2 Skill Points per level and 100% Full HP Restore upon leveling up).
 */
export function applyCharacterXPGain(state, absorbedXP, date = new Date()) {
  const gain = Math.max(0, Math.floor(absorbedXP));
  state.currentLevelXP += gain;
  state.totalLifetimeXP += gain;

  let levelsGained = 0;
  let skillPointsFromLevels = 0;

  while (state.currentLevelXP >= xpRequiredForNextLevel(state.level)) {
    state.currentLevelXP -= xpRequiredForNextLevel(state.level);
    state.level += 1;
    levelsGained += 1;
    state.unspentSkillPoints += SKILL_POINTS_PER_LEVEL_UP;
    skillPointsFromLevels += SKILL_POINTS_PER_LEVEL_UP;
  }

  const totals = computePlayerTotals(state, date);
  if (levelsGained > 0) {
    state.currentHP = totals.maxHP;
  }

  return {
    characterXPGained: gain,
    levelsGained,
    newLevel: state.level,
    skillPointsFromLevels,
    fullHealTriggered: levelsGained > 0,
    maxHP: totals.maxHP,
  };
}

/**
 * Distributes TotalXP evenly (1/N) across all occupied equipment slots (N = 4 without Ring, N = 5 with Ring).
 * Already-mastered slots discard their 1/N share in crimson red (#D92B20), contributing 0 XP to Character Level.
 */
export function distributeBattleXPToLoadout(state, totalBattleXP, date = new Date()) {
  const totals = computePlayerTotals(state, date);
  const occupiedSlots = EQUIP_SLOTS.filter((slot) => Boolean(state.equipped[slot]));
  const N = occupiedSlots.length;
  const totalXP = Math.max(0, Math.floor(totalBattleXP));

  if (N === 0 || totalXP === 0) {
    return {
      totalBattleXP: totalXP,
      occupiedSlotCount: N,
      characterXPGained: 0,
      totalDiscardedXP: 0,
      newlyMasteredIds: [],
      skillPointsFromMastery: 0,
      levelUpSummary: applyCharacterXPGain(state, 0, date),
      slotBreakdown: [],
    };
  }

  let characterXPGained = 0;
  let totalDiscardedXP = 0;
  const newlyMasteredIds = [];
  const slotBreakdown = [];

  for (const slot of occupiedSlots) {
    const itemId = state.equipped[slot];
    const rec = state.itemProgress[itemId];
    const targetXP = getItemMasteryTargetXP(itemId, state.ngPlusCycle);
    const slotMult = totals.enchantments.slotXpGainMultipliers[slot] ?? 1.0;
    const slotShareXP = Math.floor((totalXP / N) * slotMult);

    if (rec.masteredCycle === state.ngPlusCycle) {
      totalDiscardedXP += slotShareXP;
      slotBreakdown.push({
        slot,
        itemId,
        slotShareXP,
        absorbedXP: 0,
        discardedXP: slotShareXP,
        status: 'discarded_mastered',
        uiColorHex: DISCARDED_XP_COLOR_HEX,
        newlyMastered: false,
        xpAfter: rec.xp,
        targetXP,
      });
      continue;
    }

    const remainingXP = Math.max(0, targetXP - rec.xp);
    const absorbedXP = Math.min(slotShareXP, remainingXP);
    const overflowDiscarded = slotShareXP - absorbedXP;

    rec.xp += absorbedXP;
    characterXPGained += absorbedXP;
    totalDiscardedXP += overflowDiscarded;

    let newlyMastered = false;
    if (rec.xp >= targetXP) {
      rec.xp = targetXP;
      rec.masteredCycle = state.ngPlusCycle;
      rec.everMastered = true;
      rec.masteryCount += 1;
      state.unspentSkillPoints += SKILL_POINTS_PER_ITEM_MASTERY;
      newlyMastered = true;
      newlyMasteredIds.push(itemId);
    }

    slotBreakdown.push({
      slot,
      itemId,
      slotShareXP,
      absorbedXP,
      discardedXP: overflowDiscarded,
      status: newlyMastered ? 'newly_mastered' : 'progressing',
      uiColorHex: newlyMastered ? '#FFD54F' : '#1B6BFF',
      newlyMastered,
      xpAfter: rec.xp,
      targetXP,
    });
  }

  const levelUpSummary = applyCharacterXPGain(state, characterXPGained, date);

  return {
    totalBattleXP: totalXP,
    occupiedSlotCount: N,
    characterXPGained,
    totalDiscardedXP,
    newlyMasteredIds,
    skillPointsFromMastery: newlyMasteredIds.length * SKILL_POINTS_PER_ITEM_MASTERY,
    levelUpSummary,
    slotBreakdown,
  };
}

/**
 * Gold cost to master an unmastered item early (proportional to remaining XP & item value):
 *   GoldToMaster = ceil((TargetXP - CurrentXP) * max(2.5, (0.50 * ItemPrice) / BaseMasteryXP))
 */
export function computeInstantMasteryGoldCost(itemOrId, currentItemXP = 0, ngPlusCycle = 0) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) throw new Error(`Unknown Ebbsworn item: ${itemOrId}`);
  const targetXP = getItemMasteryTargetXP(item, ngPlusCycle);
  const remainingXP = Math.max(0, targetXP - Math.max(0, currentItemXP));
  if (remainingXP === 0) return 0;

  const goldPerXP = Math.max(2.5, (0.50 * item.price) / item.baseMasteryXP);
  return Math.ceil(remainingXP * goldPerXP);
}

/**
 * Spends Gold to master an owned item immediately, awarding +1 Skill Point AND feeding 100%
 * of remaining unearned XP directly into Renn's Character Level bar.
 */
export function masterItemWithGold(state, itemId, date = new Date()) {
  const item = ITEMS_BY_ID[itemId];
  if (!item) throw new Error(`Unknown Ebbsworn item: ${itemId}`);
  const rec = state.itemProgress[itemId];
  if (!rec?.owned) {
    return { ok: false, reason: 'item_not_owned' };
  }
  if (rec.masteredCycle === state.ngPlusCycle) {
    return { ok: false, reason: 'already_mastered' };
  }

  const targetXP = getItemMasteryTargetXP(item, state.ngPlusCycle);
  const remainingXP = Math.max(0, targetXP - rec.xp);
  const goldCost = computeInstantMasteryGoldCost(item, rec.xp, state.ngPlusCycle);

  if (state.gold < goldCost) {
    return { ok: false, reason: 'insufficient_gold', goldCost };
  }

  state.gold -= goldCost;
  rec.xp = targetXP;
  rec.masteredCycle = state.ngPlusCycle;
  rec.everMastered = true;
  rec.masteryCount += 1;
  state.unspentSkillPoints += SKILL_POINTS_PER_ITEM_MASTERY;

  const levelUpSummary = applyCharacterXPGain(state, remainingXP, date);
  return {
    ok: true,
    itemId,
    goldSpent: goldCost,
    xpGrantedToCharacter: remainingXP,
    skillPointsFromMastery: SKILL_POINTS_PER_ITEM_MASTERY,
    levelUpSummary,
  };
}

/**
 * Equips an owned item into its canonical slot.
 * Per Ebbsworn Campaign/Survival rule: equipping a different Armor suit restores PlayerHP to 100% MaxHP
 * when fullHealOnArmorChange is true (default true on newly purchased armor).
 */
export function equipItem(state, itemId, options = {}) {
  const item = ITEMS_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  const rec = state.itemProgress[itemId];
  if (!rec?.owned) return { ok: false, reason: 'item_not_owned' };

  const date = options.date ?? new Date();
  const prevItemId = state.equipped[item.slot];
  state.equipped[item.slot] = itemId;

  const totals = computePlayerTotals(state, date);
  if (item.slot === 'armor' && options.fullHealOnArmorChange && prevItemId !== itemId) {
    state.currentHP = totals.maxHP;
  } else {
    state.currentHP = Math.min(state.currentHP, totals.maxHP);
  }
  state.currentShieldHP = Math.min(state.currentShieldHP, totals.maxShieldHP);

  return { ok: true, slot: item.slot, itemId, previousItemId: prevItemId, totals };
}

/**
 * Purchases an unlocked item from the Store.
 * Equipping a newly purchased Armor suit triggers Ebbsworn's 100% Full HP Heal rule!
 */
export function buyStoreItem(state, itemId, options = {}) {
  const item = ITEMS_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  const rec = state.itemProgress[itemId];
  if (rec.owned) return { ok: false, reason: 'already_owned' };

  const unlockState = {
    ngPlusCycle: state.ngPlusCycle,
    ...state.unlockFlags,
  };
  if (!isItemUnlockedInStore(item, unlockState)) {
    return { ok: false, reason: 'item_locked' };
  }
  if (state.gold < item.price) {
    return { ok: false, reason: 'insufficient_gold', requiredGold: item.price };
  }

  state.gold -= item.price;
  rec.owned = true;

  const autoEquip = options.autoEquip ?? true;
  if (autoEquip) {
    equipItem(state, itemId, {
      date: options.date,
      fullHealOnArmorChange: item.slot === 'armor',
    });
  }

  return { ok: true, itemId, goldSpent: item.price, goldRemaining: state.gold };
}

/**
 * Sells an owned item back to the Store (25% unmastered, 50% mastered).
 * Enforces Equipped Item Lock: cannot sell currently equipped Weapon, Shield, Helmet, or Armor.
 */
export function sellInventoryItem(state, itemId, date = new Date()) {
  const item = ITEMS_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  const rec = state.itemProgress[itemId];
  if (!rec?.owned) return { ok: false, reason: 'item_not_owned' };

  if (state.loanedNegativeBloodlineSet && Object.values(DARK_MECH_LOADOUT_IDS).includes(itemId)) {
    return { ok: false, reason: 'cannot_sell_loaned_gear' };
  }

  if (state.equipped[item.slot] === itemId) {
    if (item.slot !== 'ring') {
      return { ok: false, reason: 'cannot_sell_equipped_item' };
    }
    state.equipped.ring = null;
  }

  const sellValue = getItemSellPrice(item, rec.everMastered);
  rec.owned = false;
  state.gold += sellValue;

  const totals = computePlayerTotals(state, date);
  state.currentHP = Math.min(state.currentHP, totals.maxHP);
  state.currentShieldHP = Math.min(state.currentShieldHP, totals.maxShieldHP);

  return { ok: true, itemId, goldEarned: sellValue, wasMastered: rec.everMastered };
}

/**
 * Grants a free item drop (e.g. Leviathan Barb / Bone / Blade or random Chest equipment).
 * If already owned, converts into 25% sell-price Gold payout.
 */
export function grantFreeItemDrop(state, itemId) {
  const item = ITEMS_BY_ID[itemId];
  if (!item) return { ok: false, reason: 'unknown_item' };
  const rec = state.itemProgress[itemId];
  if (rec.owned) {
    const duplicateGold = item.sellPriceUnmastered;
    state.gold += duplicateGold;
    return { ok: true, itemId, duplicateConvertedToGold: duplicateGold, newlyOwned: false };
  }
  rec.owned = true;
  return { ok: true, itemId, duplicateConvertedToGold: 0, newlyOwned: true };
}

/**
 * Allocates unspent Skill Points into one of the 4 Core Stats ('health', 'attack', 'shield', 'magic').
 */
export function allocateSkillPoint(state, statName, points = 1, date = new Date()) {
  if (!Object.hasOwn(BASE_INNATE_STATS, statName)) {
    return { ok: false, reason: 'invalid_stat' };
  }
  const pts = Math.floor(points);
  if (pts <= 0 || state.unspentSkillPoints < pts) {
    return { ok: false, reason: 'insufficient_skill_points' };
  }

  state.unspentSkillPoints -= pts;
  state.allocatedStats[statName] += pts;

  const totals = computePlayerTotals(state, date);
  if (statName === 'health') {
    state.currentHP = Math.min(totals.maxHP, state.currentHP + pts * HP_PER_HEALTH_POINT);
  }
  if (statName === 'shield') {
    state.currentShieldHP = Math.min(totals.maxShieldHP, state.currentShieldHP + pts);
  }

  return { ok: true, statName, pointsAllocated: pts, totals };
}

/**
 * Stat Redistribution (Restat) Gold Cost:
 *   RestatGoldCost(R) = 100,000 * 2^R
 */
export function computeRestatGoldCost(restatCount = 0) {
  const r = Math.max(0, Math.floor(restatCount));
  return FIRST_RESTAT_GOLD_COST * (2 ** r);
}

/**
 * Resets all allocated Skill Points back into unspentSkillPoints for 100,000 * 2^R Gold.
 */
export function resetAllocatedStats(state, date = new Date()) {
  const totalAllocated = Object.values(state.allocatedStats).reduce((a, b) => a + b, 0);
  if (totalAllocated === 0) {
    return { ok: false, reason: 'nothing_allocated' };
  }

  const cost = computeRestatGoldCost(state.restatCount);
  if (state.gold < cost) {
    return { ok: false, reason: 'insufficient_gold', goldCost: cost };
  }

  state.gold -= cost;
  state.restatCount += 1;
  state.unspentSkillPoints += totalAllocated;
  state.allocatedStats = { health: 0, attack: 0, shield: 0, magic: 0 };

  const totals = computePlayerTotals(state, date);
  state.currentHP = Math.min(state.currentHP, totals.maxHP);
  state.currentShieldHP = Math.min(state.currentShieldHP, totals.maxShieldHP);

  return { ok: true, goldSpent: cost, refundedSkillPoints: totalAllocated, nextRestatCost: computeRestatGoldCost(state.restatCount) };
}

/**
 * Store Potion Pricing: 150g (Small = 50% MaxHP) / 500g (Full = 100% MaxHP), scaling +25% per NG+ cycle.
 */
export function getStorePotionPrice(potionType = 'full', ngPlusCycle = 0) {
  const base = potionType === 'small' ? 150 : 500;
  return Math.round(base * (1.25 ** Math.max(0, ngPlusCycle)));
}

export function buyStorePotion(state, potionType = 'full') {
  if (potionType !== 'small' && potionType !== 'full') {
    return { ok: false, reason: 'invalid_potion_type' };
  }
  const totalCarried = state.potions.small + state.potions.full;
  if (totalCarried >= state.potions.carryCap) {
    return { ok: false, reason: 'potion_inventory_full' };
  }
  const price = getStorePotionPrice(potionType, state.ngPlusCycle);
  if (state.gold < price) {
    return { ok: false, reason: 'insufficient_gold', requiredGold: price };
  }
  state.gold -= price;
  state.potions[potionType] += 1;
  return { ok: true, potionType, goldSpent: price, potions: { ...state.potions } };
}

/**
 * Consumes a Health Potion strictly OUT OF COMBAT (Ebbsworn has zero mid-battle potion button).
 */
export function useHealthPotion(state, potionType = 'full', inCombat = false, date = new Date()) {
  if (inCombat) {
    return { ok: false, reason: 'potions_forbidden_in_combat_ib1' };
  }
  if (potionType !== 'small' && potionType !== 'full') {
    return { ok: false, reason: 'invalid_potion_type' };
  }
  if (state.potions[potionType] <= 0) {
    return { ok: false, reason: 'no_potions_available' };
  }
  const totals = computePlayerTotals(state, date);
  if (state.currentHP >= totals.maxHP) {
    return { ok: false, reason: 'already_at_full_hp' };
  }

  state.potions[potionType] -= 1;
  const restoreAmount = potionType === 'full'
    ? totals.maxHP
    : Math.ceil(totals.maxHP * 0.50);
  const prevHP = state.currentHP;
  state.currentHP = Math.min(totals.maxHP, state.currentHP + restoreAmount);

  return {
    ok: true,
    potionType,
    hpRestored: state.currentHP - prevHP,
    currentHP: state.currentHP,
    maxHP: totals.maxHP,
  };
}

/**
 * Between-battles automatic free 100% Shield HP restoration (skipped only on Bellman -> the Cantor transition).
 */
export function restoreShieldBetweenBattles(state, date = new Date()) {
  const totals = computePlayerTotals(state, date);
  state.currentShieldHP = totals.maxShieldHP;
  return state.currentShieldHP;
}

/**
 * Post-Battle Wrecker Gold Drop & World Gold Bag Formulas (02 Sec 6.6 & 03 Sec 2.2).
 */
export function computeBattleGoldDrop({
  titanLevel,
  overkillHits = 0,
  bloodline = 1,
  ngPlusCycle = 0,
  goldPlusBonus = 0,
}) {
  const lvl = Math.max(1, titanLevel);
  const bEff = Math.max(1, Math.abs(bloodline)) + 10 * Math.max(0, ngPlusCycle);
  const overkillGold = Math.min(12, Math.max(0, overkillHits)) * Math.min(25, 4 + Math.floor(bEff * 2));
  const raw = 40 + 28 * lvl + 8 * (lvl ** 1.35) + overkillGold;
  return Math.floor(raw * (1.0 + Math.max(0, goldPlusBonus)));
}

export function computeWorldGoldBagValue({
  uniformBase = 45, // Uniform(25, 65)
  isLargePile = false,
  bloodline = 1,
  ngPlusCycle = 0,
  goldPlusBonus = 0,
}) {
  const bEff = Math.max(1, Math.abs(bloodline)) + 10 * Math.max(0, ngPlusCycle);
  const pileMult = isLargePile ? 2.5 : 1.0;
  const raw = clamp(uniformBase, 25, 65)
    * pileMult
    * (1.0 + 0.35 * (bEff - 1))
    * (1.0 + Math.max(0, goldPlusBonus));
  return Math.max(5, Math.round(raw / 5) * 5);
}

/**
 * Spring Tides (-1 to -10) Drowned Bellman Loanout & Unlock Helpers.
 */
export function applyNegativeBloodlineLoanout(state, date = new Date()) {
  if (!state.loanedNegativeBloodlineSet) {
    state.savedPositiveLoadout = { ...state.equipped };
    state.loanedNegativeBloodlineSet = true;
  }
  for (const [slot, itemId] of Object.entries(DARK_MECH_LOADOUT_IDS)) {
    state.itemProgress[itemId].owned = true;
    state.equipped[slot] = itemId;
  }
  const totals = computePlayerTotals(state, date);
  state.currentHP = totals.maxHP;
  state.currentShieldHP = totals.maxShieldHP;
  return totals;
}

export function exitNegativeBloodlineLoanout(state, reachedMinus10 = false, date = new Date()) {
  if (reachedMinus10) {
    state.unlockFlags.reachedNegativeBloodline10 = true;
  }
  if (state.loanedNegativeBloodlineSet) {
    for (const itemId of Object.values(DARK_MECH_LOADOUT_IDS)) {
      // Loaned pieces are un-loaned unless purchased permanently later in the Store
      state.itemProgress[itemId].owned = false;
    }
    state.equipped = state.savedPositiveLoadout
      ? { ...state.savedPositiveLoadout }
      : { ...STARTER_LOADOUT_IDS };
    state.savedPositiveLoadout = null;
    state.loanedNegativeBloodlineSet = false;
  }
  state.bloodline = 1;
  const totals = computePlayerTotals(state, date);
  state.currentHP = totals.maxHP;
  state.currentShieldHP = totals.maxShieldHP;
  return totals;
}

/**
 * Initiates New Game+ (Cycle C -> C + 1) after defeating Bellman & the Cantor:
 *   - Wipes Gold -> 0 and resets owned/equipped gear to 4-piece Starter Loadout.
 *   - Preserves Character Level, currentLevelXP, Allocated Skill Points, unspentSkillPoints, & unlockFlags.
 *   - Resets per-cycle item XP to 0 so all 146 items can be re-mastered at BaseMasteryXP * (C + 1) for +1 SP each!
 */
export function startNewGamePlus(state, date = new Date()) {
  state.unlockFlags.defeatedZeroMech = true;
  state.ngPlusCycle += 1;
  state.bloodline = 1;
  state.gold = 0;
  state.restatCount = 0;
  state.loanedNegativeBloodlineSet = false;
  state.savedPositiveLoadout = null;
  state.potions.small = 0;
  state.potions.full = 0;

  for (const item of ALL_ITEMS) {
    const rec = state.itemProgress[item.id];
    rec.owned = Boolean(item.starter);
    rec.xp = 0;
    // Note: rec.everMastered & rec.masteryCount persist across NG+!
  }

  state.equipped = { ...STARTER_LOADOUT_IDS };
  const totals = computePlayerTotals(state, date);
  state.currentHP = totals.maxHP;
  state.currentShieldHP = totals.maxShieldHP;

  return {
    ngPlusCycle: state.ngPlusCycle,
    preservedLevel: state.level,
    totals,
  };
}
