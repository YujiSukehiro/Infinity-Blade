/**
 * Ebbsworn — Complete 8-Spell Magic Database, Glyphs & Elemental Scaling
 *
 * Canonical Spell IDs (8):
 *   'fire', 'ice', 'shock', 'poison', 'light', 'dark', 'heal', 'shield' (Tiers 1..6)
 *
 * Strict Ebbsworn Rules:
 *   - Drain exists ONLY as a passive weapon attribute / shield resistance in Ebbsworn, never as a castable ring spell.
 *   - Blunt / Weaken does NOT exist in IB1 (introduced in IB2).
 *   - SpellMultiplier = 1.00 + 0.01 * max(0, TotalMagic - 10)
 *   - Ring Cooldown   = max(1.5s, BaseCooldownSec * (1 - TotalMagic / 185))
 */

import { ITEMS_BY_ID } from './items_db.js';

export const ELEMENT_OPPOSITIONS = Object.freeze({
  fire: 'ice',
  ice: 'fire',
  shock: 'poison',
  poison: 'shock',
  light: 'dark',
  dark: 'light',
});

export const SPELLS_BY_ID = Object.freeze({
  fire: Object.freeze({
    id: 'fire',
    name: 'Flare',
    category: 'offensive_burst',
    element: 'fire',
    opposingElement: 'ice',
    tierBaseValues: Object.freeze([120, 220, 350, 520, 750, 1050]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotDurationSec: 0,
    dotTickRatio: 0,
    totalDamageMultiplier: 1.0,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#FF4500',
    glyph: Object.freeze({
      ascii: 'O',
      strokes: [1],
      description: 'Closed continuous circle loop (CW or CCW).',
      canonicalTemplate: Object.freeze([
        [0.50, 0.10], [0.78, 0.22], [0.90, 0.50], [0.78, 0.78],
        [0.50, 0.90], [0.22, 0.78], [0.10, 0.50], [0.22, 0.22], [0.50, 0.10],
      ]),
      alternateTemplates: Object.freeze([]),
      recognizerRule: 'start_to_end_dist < 0.35 * bbox_diag && total_turning_deg >= 270 && total_turning_deg <= 450',
    }),
  }),

  ice: Object.freeze({
    id: 'ice',
    name: 'Rime',
    category: 'offensive_burst',
    element: 'ice',
    opposingElement: 'fire',
    tierBaseValues: Object.freeze([110, 200, 320, 480, 700, 980]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotDurationSec: 0,
    dotTickRatio: 0,
    totalDamageMultiplier: 1.0,
    slowFactor: 0.85,
    slowDurationSec: 5.0,
    interruptsTitan: true,
    vfxColorHex: '#40C4FF',
    glyph: Object.freeze({
      ascii: '┐ / |',
      strokes: [1],
      description: 'Official Ebbsworn Ring UI hooked corner ┐ (Right -> Down) OR straight vertical line | (Top -> Bottom).',
      canonicalTemplate: Object.freeze([
        [0.25, 0.15], [0.65, 0.15], [0.65, 0.55], [0.65, 0.90],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.50, 0.10], [0.50, 0.50], [0.50, 0.90]]),
      ]),
      recognizerRule: 'hooked_top_right_corner_90deg OR straight_vertical_line (width/height < 0.45)',
    }),
  }),

  shock: Object.freeze({
    id: 'shock',
    name: 'Corposant',
    category: 'offensive_dot',
    element: 'shock',
    opposingElement: 'poison',
    tierBaseValues: Object.freeze([130, 240, 380, 560, 800, 1120]),
    upfrontRatio: 0.50,
    dotTicks: 5,
    dotDurationSec: 5.0,
    dotTickRatio: 0.15,
    totalDamageMultiplier: 1.25,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#00E5FF',
    glyph: Object.freeze({
      ascii: '/_/',
      strokes: [1],
      description: '3-segment lightning bolt zig-zag (Down-Left -> Horizontal Right -> Down-Left, or Z-bolt).',
      canonicalTemplate: Object.freeze([
        [0.65, 0.10], [0.30, 0.50], [0.70, 0.50], [0.35, 0.90],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.25, 0.15], [0.75, 0.15], [0.25, 0.85], [0.75, 0.85]]),
      ]),
      recognizerRule: 'two_interior_acute_vertices (< 105 deg) with alternating diagonal/horizontal segments',
    }),
  }),

  poison: Object.freeze({
    id: 'poison',
    name: 'Verdigris',
    category: 'offensive_dot',
    element: 'poison',
    opposingElement: 'shock',
    tierBaseValues: Object.freeze([140, 260, 410, 600, 860, 1200]),
    upfrontRatio: 0.35,
    dotTicks: 8,
    dotDurationSec: 8.0,
    dotTickRatio: 0.125,
    totalDamageMultiplier: 1.35,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#76FF03',
    glyph: Object.freeze({
      ascii: 'X',
      strokes: [1, 2],
      description: 'Two intersecting diagonal strokes (X) OR continuous 1-stroke hourglass bowtie.',
      canonicalTemplate: Object.freeze([
        [0.20, 0.15], [0.80, 0.85], [0.20, 0.85], [0.80, 0.15],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.20, 0.15], [0.80, 0.85]]),
        Object.freeze([[0.80, 0.15], [0.20, 0.85]]),
      ]),
      recognizerRule: 'two_intersecting_diagonals (2-stroke X or 1-stroke hourglass)',
    }),
  }),

  light: Object.freeze({
    id: 'light',
    name: 'Beacon',
    category: 'offensive_dot',
    element: 'light',
    opposingElement: 'dark',
    tierBaseValues: Object.freeze([130, 240, 380, 560, 800, 1120]),
    upfrontRatio: 0.50,
    dotTicks: 5,
    dotDurationSec: 5.0,
    dotTickRatio: 0.15,
    totalDamageMultiplier: 1.25,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#FFF59D',
    glyph: Object.freeze({
      ascii: '/\\',
      strokes: [1, 2],
      description: 'Upward-pointing caret / rooftop triangle (Up-Right to apex -> Down-Right, optional base).',
      canonicalTemplate: Object.freeze([
        [0.18, 0.85], [0.50, 0.15], [0.82, 0.85],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.18, 0.85], [0.50, 0.15], [0.82, 0.85], [0.18, 0.85]]),
      ]),
      recognizerRule: 'single_top_apex_vertex (y_apex in top 20% of bbox, rising left leg + falling right leg)',
    }),
  }),

  dark: Object.freeze({
    id: 'dark',
    name: 'Fathom',
    category: 'offensive_burst',
    element: 'dark',
    opposingElement: 'light',
    tierBaseValues: Object.freeze([135, 250, 400, 580, 830, 1160]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotDurationSec: 0,
    dotTickRatio: 0,
    totalDamageMultiplier: 1.0,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#AA00FF',
    glyph: Object.freeze({
      ascii: '\\/',
      strokes: [1],
      description: 'Downward-pointing V chevron (Down-Right to valley vertex -> Up-Right).',
      canonicalTemplate: Object.freeze([
        [0.18, 0.15], [0.50, 0.85], [0.82, 0.15],
      ]),
      alternateTemplates: Object.freeze([]),
      recognizerRule: 'single_bottom_valley_vertex (y_valley in bottom 20% of bbox, falling left leg + rising right leg)',
    }),
  }),

  heal: Object.freeze({
    id: 'heal',
    name: 'Slack',
    category: 'defensive_heal',
    element: null,
    opposingElement: null,
    tierBaseValues: Object.freeze([150, 275, 425, 600, 850, 1150]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotDurationSec: 0,
    dotTickRatio: 0,
    totalDamageMultiplier: 1.0,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#69F0AE',
    glyph: Object.freeze({
      ascii: '|_|',
      strokes: [1, 3],
      description: 'Open-top U-cup / 3-sided bottom bracket (Down -> Right -> Up) or closed 4-sided square.',
      canonicalTemplate: Object.freeze([
        [0.22, 0.18], [0.22, 0.82], [0.78, 0.82], [0.78, 0.18],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.22, 0.18], [0.22, 0.82], [0.78, 0.82], [0.78, 0.18], [0.22, 0.18]]),
      ]),
      recognizerRule: 'two_bottom_90deg_corners && flat_bottom_segment && open_top (cleanly disambiguated from V Dark and /_/ Shock on Thorne ring)',
    }),
  }),

  shield: Object.freeze({
    id: 'shield',
    name: 'Lee',
    category: 'defensive_shield',
    element: null,
    opposingElement: null,
    tierBaseValues: Object.freeze([12, 22, 35, 50, 75, 105]),
    upfrontRatio: 1.0,
    dotTicks: 0,
    dotDurationSec: 0,
    dotTickRatio: 0,
    totalDamageMultiplier: 1.0,
    slowFactor: 1.0,
    slowDurationSec: 0,
    interruptsTitan: true,
    vfxColorHex: '#82B1FF',
    glyph: Object.freeze({
      ascii: '| | / ∩',
      strokes: [1, 2],
      description: 'Two parallel vertical strokes (| |) OR 1-stroke top-closed upside-down U arch (∩: Up -> Right -> Down).',
      canonicalTemplate: Object.freeze([
        [0.24, 0.84], [0.24, 0.18], [0.76, 0.18], [0.76, 0.84],
      ]),
      alternateTemplates: Object.freeze([
        Object.freeze([[0.28, 0.16], [0.28, 0.84]]),
        Object.freeze([[0.72, 0.16], [0.72, 0.84]]),
      ]),
      recognizerRule: 'two_parallel_vertical_strokes (dx > 24pt) OR one_stroke_top_closed_arch (two top 90deg corners, open bottom)',
    }),
  }),
});

export const ALL_SPELLS = Object.freeze(Object.values(SPELLS_BY_ID));

export function getSpellById(spellId) {
  if (!spellId) return null;
  return SPELLS_BY_ID[String(spellId).toLowerCase()] ?? null;
}

function normalizeElementKey(elem) {
  return typeof elem === 'string' && elem.length > 0 ? elem.trim().toLowerCase() : null;
}

function normalizeElementList(list) {
  if (!Array.isArray(list)) return [];
  return list.map(normalizeElementKey).filter(Boolean);
}

/**
 * Official Epic Games Manual rule:
 * Renn starts at BaseMagic = 10 (1.00x); every point above 10 adds +1% potency (uncapped).
 */
export function computeSpellMultiplier(totalMagicStat) {
  const magic = Math.max(0, Number(totalMagicStat) || 0);
  return 1.0 + 0.01 * Math.max(0, magic - 10);
}

/**
 * Real-time Ring recharge cooldown formula:
 * T_cooldown = max(1.5s, BaseCooldownSec * (1 - TotalMagic / 185))
 */
export function computeRingCooldownSec(baseCooldownSec, totalMagicStat) {
  if (baseCooldownSec == null || baseCooldownSec <= 0) return null;
  const magic = Math.max(0, Number(totalMagicStat) || 0);
  return Math.max(1.5, baseCooldownSec * (1.0 - magic / 185.0));
}

/**
 * Resolves elemental multiplier M_elem against a Wrecker's elemental profile (100% case-insensitive):
 *   - 0.00x if Wrecker is magicImmune / allElementImmune / immuneToAllMagicAndElements (e.g. the Keeper Lv 100+) or immune to element
 *   - 0.50x if Wrecker resists element (resistances / innateResistances)
 *   - 2.00x if Wrecker is weak to element (weaknesses / vulnerableElements) OR Wrecker's innateElement / baseElement opposes incoming element
 *   - 1.00x neutral
 */
export function getElementalMultiplier(element, titanProfile = null) {
  const elem = normalizeElementKey(element);
  const profile = titanProfile?.combatProfile
    ? { ...titanProfile.combatProfile, ...titanProfile }
    : titanProfile;
  if (!elem || !profile) return 1.0;

  if (
    profile.allElementImmune ||
    profile.magicImmuneAll ||
    profile.immuneToAllMagicAndElements
  ) {
    return 0.0;
  }
  const immunities = [
    ...normalizeElementList(profile.immunities),
    ...normalizeElementList(profile.innateImmunities),
  ];
  if (immunities.includes(elem) || immunities.includes('all')) {
    return 0.0;
  }

  const resistances = [
    ...normalizeElementList(profile.resistances),
    ...normalizeElementList(profile.innateResistances),
  ];
  if (resistances.includes(elem)) {
    return 0.5;
  }

  const weaknesses = [
    ...normalizeElementList(profile.weaknesses),
    ...normalizeElementList(profile.vulnerableElements),
  ];
  const titanInnate = normalizeElementKey(profile.innateElement ?? profile.baseElement);
  const opposing = ELEMENT_OPPOSITIONS[elem];
  if (
    weaknesses.includes(elem) ||
    (opposing && titanInnate === opposing)
  ) {
    return 2.0;
  }

  return 1.0;
}

/**
 * Evaluates a cast of spellId at tier (1..6) with totalMagicStat against optional titanProfile.
 */
export function evaluateSpellCast(spellId, tier, totalMagicStat, titanProfile = null) {
  const normalizedSpellId = normalizeElementKey(spellId);
  const spell = normalizedSpellId ? SPELLS_BY_ID[normalizedSpellId] : null;
  if (!spell) {
    throw new Error(`Unknown Ebbsworn spellId: ${spellId}`);
  }
  if (!Number.isInteger(tier) || tier < 1 || tier > 6) {
    throw new Error(`Invalid Ebbsworn spell tier ${tier} for ${spellId} (expected integer 1..6)`);
  }

  const baseValue = spell.tierBaseValues[tier - 1];
  const spellMultiplier = computeSpellMultiplier(totalMagicStat);

  if (spell.id === 'heal') {
    const healAmount = Math.floor(baseValue * spellMultiplier);
    return {
      spellId: spell.id,
      tier,
      category: spell.category,
      baseValue,
      spellMultiplier,
      elementalMultiplier: 1.0,
      isImmune: false,
      instantDamage: 0,
      dotTickDamage: 0,
      dotTicks: 0,
      dotDurationSec: 0,
      totalDamage: 0,
      healAmount,
      shieldRestoreAmount: 0,
      repairsBrokenShield: false,
      slowFactor: 1.0,
      slowDurationSec: 0,
      interruptsTitan: true,
    };
  }

  if (spell.id === 'shield') {
    const shieldRestoreAmount = Math.floor(baseValue * spellMultiplier);
    return {
      spellId: spell.id,
      tier,
      category: spell.category,
      baseValue,
      spellMultiplier,
      elementalMultiplier: 1.0,
      isImmune: false,
      instantDamage: 0,
      dotTickDamage: 0,
      dotTicks: 0,
      dotDurationSec: 0,
      totalDamage: 0,
      healAmount: 0,
      shieldRestoreAmount,
      repairsBrokenShield: true,
      slowFactor: 1.0,
      slowDurationSec: 0,
      interruptsTitan: true,
    };
  }

  // Offensive spell (Burst or DoT)
  const resolvedProfile = titanProfile?.combatProfile
    ? { ...titanProfile.combatProfile, ...titanProfile }
    : titanProfile;
  if (resolvedProfile?.magicImmune || resolvedProfile?.immuneToAllMagicAndElements) {
    return {
      spellId: spell.id,
      tier,
      category: spell.category,
      baseValue,
      spellMultiplier,
      elementalMultiplier: 0.0,
      isImmune: true,
      instantDamage: 0,
      dotTickDamage: 0,
      dotTicks: 0,
      dotDurationSec: 0,
      totalDamage: 0,
      healAmount: 0,
      shieldRestoreAmount: 0,
      repairsBrokenShield: false,
      slowFactor: 1.0,
      slowDurationSec: 0,
      interruptsTitan: false,
    };
  }

  const elementalMultiplier = getElementalMultiplier(spell.element, titanProfile);
  const isImmune = elementalMultiplier === 0.0;
  const scaledRaw = baseValue * spellMultiplier * elementalMultiplier;

  const instantDamage = isImmune ? 0 : Math.floor(scaledRaw * spell.upfrontRatio);
  const dotTickDamage = (isImmune || spell.dotTicks === 0)
    ? 0
    : Math.floor(scaledRaw * spell.dotTickRatio);
  const totalDamage = instantDamage + dotTickDamage * spell.dotTicks;

  return {
    spellId: spell.id,
    tier,
    category: spell.category,
    element: spell.element,
    baseValue,
    spellMultiplier,
    elementalMultiplier,
    isImmune,
    instantDamage,
    dotTickDamage,
    dotTicks: isImmune ? 0 : spell.dotTicks,
    dotDurationSec: isImmune ? 0 : spell.dotDurationSec,
    totalDamage,
    healAmount: 0,
    shieldRestoreAmount: 0,
    repairsBrokenShield: false,
    slowFactor: isImmune ? 1.0 : spell.slowFactor,
    slowDurationSec: isImmune ? 0 : spell.slowDurationSec,
    interruptsTitan: !isImmune,
  };
}

/**
 * Returns full spell descriptors enabled by a given Magic Ring ID (empty array if unequipped or Drowned Hitch).
 */
export function getRingAvailableSpells(ringId) {
  if (!ringId) return [];
  const ring = ITEMS_BY_ID[ringId];
  if (!ring || ring.category !== 'ring') return [];
  return ring.spells.map(({ spellId, tier }) => ({
    spellId,
    tier,
    spell: SPELLS_BY_ID[spellId],
  }));
}
