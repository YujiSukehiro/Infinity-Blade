/**
 * Infinity Blade (2010, v1.0–v1.4) — Hardened 5-Slot Save System, Schema Migration,
 * Portable JSON Export/Import & Self-Healing Corruption Sanitizer (`save_system.js`)
 *
 * Supports browser `localStorage` out of the box with a deterministic in-memory Storage
 * fallback for Node.js (`node --test`) and iOS Safari Private Browsing, guaranteeing
 * corrupted/truncated `localStorage` payloads or NaN/Infinity/negative stats NEVER crash boot
 * or soft-lock any of the 5 save slots.
 */

import { CASTLE_NODES } from '../data/castle_graph.js';
import { ALL_ITEMS, ITEMS_BY_ID } from '../data/items_db.js';
import {
  EQUIP_SLOTS,
  computePlayerTotals,
  createFreshPlayerProgressionState,
} from './progression_xp.js';

export const MAX_SAVE_SLOTS = 5;
export const CURRENT_SAVE_SCHEMA_VERSION = 2;
export const SAVE_STORAGE_PREFIX = 'ib1_2010_save_slot_';
export const GLOBAL_SETTINGS_KEY = 'ib1_2010_global_settings';
export const SAVE_EXPORT_FORMAT = 'IB1_2010_SAVE_V2';

/**
 * Canonical 4-piece Bloodline 1 Starter Loadout (02_items_equipment_and_magic.md Sec 0 & 6.4):
 * - Weapon: wpn_01 (Steel Sword, +4 Atk)
 * - Shield: shd_01 (Wooden Shield, +9 Shd)
 * - Helmet: hlm_01 (Steel Helm, +2 Health -> +120 HP, LifeDrop+)
 * - Armor:  arm_01 (Leather Armor, +6 Health -> +360 HP)
 * - Ring:   null   (No ring equipped until first Ring purchased/looted)
 */
export const STARTER_LOADOUT = Object.freeze({
  weapon: 'wpn_01',
  shield: 'shd_01',
  helmet: 'hlm_01',
  armor: 'arm_01',
  ring: null,
});

export const STARTER_OWNED_ITEMS = Object.freeze([
  'wpn_01',
  'shd_01',
  'hlm_01',
  'arm_01',
]);

/**
 * Prologue Ancestor Preset (NODE_00 "20 Years Earlier")
 */
export const PROLOGUE_LOADOUT = Object.freeze({
  weapon: 'wpn_10', // Claymourn
  shield: 'shd_08', // Prime
  helmet: 'hlm_06', // Blue Steel
  armor: 'arm_04',  // Plate Armor
  ring: 'rng_02',   // Ring of Flames
});

/**
 * Secret Negative Bloodlines (-1 to -10) Loaned Dark Mech Set
 */
export const DARK_MECH_LOADOUT = Object.freeze({
  weapon: 'wpn_54', // Dark X-SC2
  shield: 'shd_29', // Dark Tempest
  helmet: 'hlm_31', // Dark Fusion
  armor: 'arm_09',  // Dark Omega XOS-7
  ring: 'rng_23',   // Dark Halo
});

export const DARK_MECH_ITEM_IDS = Object.freeze(Object.values(DARK_MECH_LOADOUT));

export const DEFAULT_GLOBAL_SETTINGS = Object.freeze({
  musicVolume: 0.85,
  sfxVolume: 0.95,
  voiceVolume: 1.0,
  dodgeButtonScale: 1.0, // v1.2 Dodge Size Slider clamped to [0.75, 1.50]
  strictOpposingParryOnly: false,
  activeSlotIndex: 0,
});

const VALID_MODES = new Set(['Prologue', 'OriginalGame', 'NegativeBloodline', 'NewGamePlus']);

function sanitizeFiniteInt(value, fallback = 0, min = 0, max = 999_999_999) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  const t = Math.trunc(n);
  return Math.max(min, Math.min(max, t));
}

function sanitizeFiniteFloat(value, fallback = 0, min = 0, max = 1e9) {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

class MemoryStorageBackend {
  constructor() {
    this.map = new Map();
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(String(key), String(value));
  }
  removeItem(key) {
    this.map.delete(String(key));
  }
  clear() {
    this.map.clear();
  }
}

export function resolveStorageBackend(customBackend = null) {
  if (customBackend) return customBackend;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const testKey = '__ib1_storage_probe__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return window.localStorage;
    }
  } catch {
    // Fall back cleanly if browser localStorage is absent or quota-restricted
  }
  if (!resolveStorageBackend._fallbackInstance) {
    resolveStorageBackend._fallbackInstance = new MemoryStorageBackend();
  }
  return resolveStorageBackend._fallbackInstance;
}

/**
 * Creates a brand-new canonical SaveSlotState starting at the NODE_00 Prologue ("20 Years Earlier").
 */
export function createFreshSaveSlot(slotIndex = 0, slotLabel = null) {
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_SAVE_SLOTS) {
    throw new RangeError(`slotIndex must be in 0..${MAX_SAVE_SLOTS - 1}, got ${slotIndex}`);
  }
  const nowIso = new Date().toISOString();
  const baseProg = createFreshPlayerProgressionState({ startingFullPotions: 1 });

  return {
    ...baseProg,
    schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
    slotIndex,
    slotLabel: slotLabel || `Lineage ${slotIndex + 1}`,
    createdAt: nowIso,
    updatedAt: nowIso,

    // Progression & Cycle Mode: 'Prologue' | 'OriginalGame' | 'NegativeBloodline' | 'NewGamePlus'
    mode: 'Prologue',
    prologueCompleted: false,
    ngPlusCycle: 0,
    newGamePlusEligible: false,
    bloodline: 0, // 0 during NODE_00 Prologue; becomes 1 on normal completion or -1 on secret loss
    completedBloodlinesCount: 0,
    ngPlusBloodlinesCompleted: 0,

    // Boss & Dungeon Unlock State (synced with both progression_xp.js unlockFlags and items_db.js top-level flags)
    defeatedGodKing: false,
    defeatedZeroMech: false,
    reachedNegativeBloodline10: false,
    joinedGodKing: false,
    godKingKills: 0,      // Kills in current OG/NG+ cycle (drives Raidriar Lv = 50 + 50*K + 50*C)
    godKingKillsTotal: 0, // Lifetime kills across all cycles (drives "Usurper" 5x achievement)
    infinityBladeStoreUnlocked: false,
    obeliskUnlocked: false,
    soulCellsCleared: {
      kuero: false,
      gortoel: false,
      ealoseum: false,
    },
    dragoorDropsClaimed: {
      kuero: false,
      gortoel: false,
      ealoseum: false,
    },
    darkMechUnlocked: false,
    darkMechLoanActive: false,

    // Character Stats & Economy (Synced 1:1 with progression_xp.js)
    characterXP: 0,
    statRespecCount: 0,
    innateStats: {
      health: 2,
      attack: 10,
      shield: 10,
      magic: 10,
    },
    maxHP: 600,
    superMeter: 0.0, // Persists across fights within a Bloodline!

    // Inventory & Per-Item Mastery State (Prologue starts wearing Ancestor preset)
    equipped: { ...PROLOGUE_LOADOUT },
    savedPositiveEquipped: { ...STARTER_LOADOUT },
    ownedItems: [...STARTER_OWNED_ITEMS],
    masteredItems: [],
    itemMastery: {
      wpn_01: { xp: 0, masteredTier: 0 },
      shd_01: { xp: 0, masteredTier: 0 },
      hlm_01: { xp: 0, masteredTier: 0 },
      arm_01: { xp: 0, masteredTier: 0 },
    },

    // Active Castle Traversal Run State
    currentNodeId: 'NODE_00',
    currentRun: {
      runSeed: 1001 + slotIndex * 97,
      visitedNodes: ['NODE_00'],
      clearedEncounterNodes: [],
      openedChests: [],
      spawnedPickupsByNode: {},
      raidriarJoinPromptSeenThisRun: false,
    },

    // Update 1.3 Arena Records & Achievements
    bestSurvivorWave: 0,
    bestSurvivorGold: 0,
    multiplayerMatchesWon: 0,
    unlockedAchievements: {},
  };
}

/**
 * Upgrades legacy v0/v1 save payloads to `CURRENT_SAVE_SCHEMA_VERSION` (v2).
 */
export function migrateSaveSlotSchema(rawCandidate, slotIndex = 0) {
  if (!isPlainObject(rawCandidate)) return rawCandidate;
  const migrated = { ...rawCandidate };
  const prevVersion = Number(migrated.schemaVersion ?? 0);
  if (!Number.isFinite(prevVersion) || prevVersion < CURRENT_SAVE_SCHEMA_VERSION) {
    if (migrated.currentLevelXP === undefined && Number.isFinite(Number(migrated.characterXP))) {
      migrated.currentLevelXP = Math.max(0, Math.trunc(Number(migrated.characterXP)));
    }
    if (!isPlainObject(migrated.unlockFlags)) {
      migrated.unlockFlags = {
        defeatedGodKing: Boolean(migrated.defeatedGodKing),
        defeatedZeroMech: Boolean(migrated.defeatedZeroMech),
        reachedNegativeBloodline10: Boolean(migrated.reachedNegativeBloodline10),
        slainKuero: Boolean(migrated.soulCellsCleared?.kuero),
        slainGortoel: Boolean(migrated.soulCellsCleared?.gortoel),
        slainEaloseum: Boolean(migrated.soulCellsCleared?.ealoseum),
      };
    }
    migrated.schemaVersion = CURRENT_SAVE_SCHEMA_VERSION;
  }
  migrated.slotIndex = slotIndex;
  return migrated;
}

/**
 * Self-Healing Save Slot Sanitizer:
 * Repairs any `NaN`, `Infinity`, negative stats/gold/XP, invalid node IDs, broken equipment references,
 * or missing progression tables so corrupted `localStorage` or edited JSON never crashes boot or soft-locks a slot.
 */
export function sanitizeSaveSlotState(candidate, slotIndex = 0) {
  const safeIdx = sanitizeFiniteInt(slotIndex, 0, 0, MAX_SAVE_SLOTS - 1);
  const template = createFreshSaveSlot(safeIdx);
  const issues = [];

  if (!isPlainObject(candidate)) {
    return {
      slot: template,
      healed: true,
      issues: ['NON_OBJECT_SAVE_ROOT'],
    };
  }

  const migrated = migrateSaveSlotSchema(candidate, safeIdx);
  const out = { ...template, ...migrated };
  out.slotIndex = safeIdx;
  out.schemaVersion = CURRENT_SAVE_SCHEMA_VERSION;
  out.slotLabel =
    typeof migrated.slotLabel === 'string' && migrated.slotLabel.trim().length > 0
      ? migrated.slotLabel.trim().slice(0, 48)
      : template.slotLabel;

  // 1) Mode, Prologue & Cycle counters
  out.prologueCompleted = Boolean(migrated.prologueCompleted);
  out.ngPlusCycle = sanitizeFiniteInt(migrated.ngPlusCycle, 0, 0, 9999);
  if (migrated.ngPlusCycle !== undefined && out.ngPlusCycle !== migrated.ngPlusCycle) {
    issues.push('NG_PLUS_CYCLE_CLAMPED');
  }

  if (VALID_MODES.has(migrated.mode)) {
    out.mode = migrated.mode;
  } else {
    out.mode = out.ngPlusCycle > 0 ? 'NewGamePlus' : out.prologueCompleted ? 'OriginalGame' : 'Prologue';
    issues.push('INVALID_MODE_REPAIRED');
  }

  // 2) Bloodline index validation
  const rawBL = Number(migrated.bloodline);
  if (!Number.isFinite(rawBL)) {
    out.bloodline = out.prologueCompleted ? 1 : 0;
    issues.push('BLOODLINE_NAN_REPAIRED');
  } else if (!out.prologueCompleted && out.mode === 'Prologue') {
    out.bloodline = 0;
  } else if (out.mode === 'NegativeBloodline' || rawBL < 0) {
    out.bloodline = Math.max(-10, Math.min(-1, Math.trunc(rawBL)));
    if (out.bloodline !== rawBL) issues.push('NEGATIVE_BLOODLINE_CLAMPED');
  } else {
    out.bloodline = Math.max(1, Math.min(999_999, Math.trunc(rawBL)));
    if (out.bloodline !== rawBL) issues.push('POSITIVE_BLOODLINE_CLAMPED');
  }

  // 3) Economy, Level, XP & Skill Points (strictly finite & non-negative!)
  const checkEconomyField = (field, fallback, min, max) => {
    const raw = migrated[field];
    const clean = sanitizeFiniteInt(raw, fallback, min, max);
    if (raw !== undefined && (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max || !Number.isInteger(raw))) {
      issues.push(`${field.toUpperCase()}_SANITIZED`);
    }
    out[field] = clean;
  };

  checkEconomyField('level', 1, 1, 99_999);
  checkEconomyField('gold', 0, 0, 999_999_999);
  checkEconomyField('currentLevelXP', 0, 0, 999_999_999);
  checkEconomyField('totalLifetimeXP', out.currentLevelXP, 0, 1_999_999_999);
  checkEconomyField('characterXP', out.currentLevelXP, 0, 1_999_999_999);
  checkEconomyField('unspentSkillPoints', 0, 0, 99_999);
  checkEconomyField('restatCount', 0, 0, 99_999);
  checkEconomyField('statRespecCount', out.restatCount, 0, 99_999);
  checkEconomyField('godKingKills', 0, 0, 99_999);
  checkEconomyField('godKingKillsTotal', out.godKingKills, 0, 999_999);
  checkEconomyField('completedBloodlinesCount', 0, 0, 999_999);
  checkEconomyField('ngPlusBloodlinesCompleted', 0, 0, 999_999);
  checkEconomyField('bestSurvivorWave', 0, 0, 99_999);
  checkEconomyField('bestSurvivorGold', 0, 0, 999_999_999);
  checkEconomyField('multiplayerMatchesWon', 0, 0, 99_999);

  // 4) Innate & Allocated Stats
  out.innateStats = { health: 2, attack: 10, shield: 10, magic: 10 };
  const rawAlloc = isPlainObject(migrated.allocatedStats) ? migrated.allocatedStats : {};
  if (!isPlainObject(migrated.allocatedStats)) issues.push('ALLOCATED_STATS_REBUILT');
  out.allocatedStats = {
    health: sanitizeFiniteInt(rawAlloc.health, 0, 0, 99_999),
    attack: sanitizeFiniteInt(rawAlloc.attack, 0, 0, 99_999),
    shield: sanitizeFiniteInt(rawAlloc.shield, 0, 0, 99_999),
    magic: sanitizeFiniteInt(rawAlloc.magic, 0, 0, 99_999),
  };
  for (const stKey of ['health', 'attack', 'shield', 'magic']) {
    const rv = rawAlloc[stKey];
    if (rv !== undefined && (typeof rv !== 'number' || !Number.isFinite(rv) || rv < 0 || !Number.isInteger(rv))) {
      issues.push(`ALLOC_${stKey.toUpperCase()}_SANITIZED`);
    }
  }

  // 5) Equipped Loadout (verify each item exists in ITEMS_BY_ID and matches the equipment slot!)
  const fallbackLoadout =
    !out.prologueCompleted && out.mode === 'Prologue'
      ? PROLOGUE_LOADOUT
      : out.darkMechLoanActive
        ? DARK_MECH_LOADOUT
        : STARTER_LOADOUT;

  const rawEq = isPlainObject(migrated.equipped) ? migrated.equipped : {};
  if (!isPlainObject(migrated.equipped)) issues.push('EQUIPPED_OBJECT_REBUILT');
  out.equipped = { ...fallbackLoadout };

  for (const slotKey of EQUIP_SLOTS) {
    const candId = rawEq[slotKey];
    if (slotKey === 'ring' && (candId === null || candId === undefined || candId === '')) {
      out.equipped.ring = null;
      continue;
    }
    const spec = typeof candId === 'string' ? ITEMS_BY_ID[candId] : null;
    const specSlot = spec?.slot || spec?.category || null;
    if (spec && specSlot === slotKey) {
      out.equipped[slotKey] = candId;
    } else {
      out.equipped[slotKey] = fallbackLoadout[slotKey];
      issues.push(`EQUIPPED_${slotKey.toUpperCase()}_REPAIRED`);
    }
  }

  // 6) Owned Items, Item Progress & Per-Cycle Mastery Records
  const validOwnedSet = new Set(STARTER_OWNED_ITEMS);
  if (Array.isArray(migrated.ownedItems)) {
    for (const id of migrated.ownedItems) {
      if (typeof id === 'string' && ITEMS_BY_ID[id]) validOwnedSet.add(id);
    }
  }
  for (const eqId of Object.values(out.equipped)) {
    if (eqId && ITEMS_BY_ID[eqId]) validOwnedSet.add(eqId);
  }

  const rawProg = isPlainObject(migrated.itemProgress) ? migrated.itemProgress : {};
  if (!isPlainObject(migrated.itemProgress)) issues.push('ITEM_PROGRESS_REBUILT');
  const cleanProg = {};
  for (const item of ALL_ITEMS) {
    const prev = isPlainObject(rawProg[item.id]) ? rawProg[item.id] : null;
    const xp = prev ? sanitizeFiniteInt(prev.xp, 0, 0, 999_999_999) : 0;
    const masteredCycle = prev ? sanitizeFiniteInt(prev.masteredCycle, -1, -1, out.ngPlusCycle) : -1;
    const masteryCount = prev ? sanitizeFiniteInt(prev.masteryCount, masteredCycle >= 0 ? 1 : 0, 0, 9999) : 0;
    const owned = Boolean(prev?.owned) || validOwnedSet.has(item.id);
    if (owned) validOwnedSet.add(item.id);
    cleanProg[item.id] = {
      itemId: item.id,
      owned,
      xp,
      masteredCycle,
      everMastered: Boolean(prev?.everMastered) || masteredCycle >= 0 || masteryCount > 0,
      masteryCount,
    };
  }
  out.itemProgress = cleanProg;
  out.ownedItems = [...validOwnedSet];

  const rawItemMastery = isPlainObject(migrated.itemMastery) ? migrated.itemMastery : {};
  const cleanItemMastery = {};
  for (const id of out.ownedItems) {
    const pm = isPlainObject(rawItemMastery[id]) ? rawItemMastery[id] : null;
    cleanItemMastery[id] = {
      xp: pm ? sanitizeFiniteInt(pm.xp, cleanProg[id]?.xp ?? 0, 0, 999_999_999) : (cleanProg[id]?.xp ?? 0),
      masteredTier: pm ? sanitizeFiniteInt(pm.masteredTier, cleanProg[id]?.masteryCount ?? 0, 0, 9999) : (cleanProg[id]?.masteryCount ?? 0),
    };
  }
  out.itemMastery = cleanItemMastery;

  // 7) Potions, Unlock Flags, Soul Cells & Achievements
  const rawPot = isPlainObject(migrated.potions) ? migrated.potions : {};
  out.potions = {
    small: sanitizeFiniteInt(rawPot.small, 0, 0, 999),
    full: sanitizeFiniteInt(rawPot.full, template.potions.full, 0, 999),
    carryCap: sanitizeFiniteInt(rawPot.carryCap, 99, 5, 999),
  };

  const rawCells = isPlainObject(migrated.soulCellsCleared) ? migrated.soulCellsCleared : {};
  out.soulCellsCleared = {
    kuero: Boolean(rawCells.kuero),
    gortoel: Boolean(rawCells.gortoel),
    ealoseum: Boolean(rawCells.ealoseum),
  };

  const rawDrops = isPlainObject(migrated.dragoorDropsClaimed) ? migrated.dragoorDropsClaimed : {};
  out.dragoorDropsClaimed = {
    kuero: Boolean(rawDrops.kuero),
    gortoel: Boolean(rawDrops.gortoel),
    ealoseum: Boolean(rawDrops.ealoseum),
  };

  const rawUF = isPlainObject(migrated.unlockFlags) ? migrated.unlockFlags : {};
  out.defeatedGodKing = Boolean(migrated.defeatedGodKing || rawUF.defeatedGodKing || out.godKingKillsTotal > 0);
  out.infinityBladeStoreUnlocked = Boolean(migrated.infinityBladeStoreUnlocked || out.defeatedGodKing);
  out.defeatedZeroMech = Boolean(migrated.defeatedZeroMech || rawUF.defeatedZeroMech);
  out.newGamePlusEligible = Boolean(migrated.newGamePlusEligible || out.defeatedZeroMech);
  out.reachedNegativeBloodline10 = Boolean(migrated.reachedNegativeBloodline10 || rawUF.reachedNegativeBloodline10);
  out.darkMechUnlocked = Boolean(migrated.darkMechUnlocked || out.reachedNegativeBloodline10);
  out.obeliskUnlocked = Boolean(migrated.obeliskUnlocked);
  out.joinedGodKing = Boolean(migrated.joinedGodKing);

  out.unlockFlags = {
    defeatedGodKing: out.defeatedGodKing,
    defeatedZeroMech: out.defeatedZeroMech,
    reachedNegativeBloodline10: out.reachedNegativeBloodline10,
    slainKuero: Boolean(rawUF.slainKuero || out.soulCellsCleared.kuero),
    slainGortoel: Boolean(rawUF.slainGortoel || out.soulCellsCleared.gortoel),
    slainEaloseum: Boolean(rawUF.slainEaloseum || out.soulCellsCleared.ealoseum),
  };

  out.unlockedAchievements = isPlainObject(migrated.unlockedAchievements)
    ? { ...migrated.unlockedAchievements }
    : {};

  // 8) Active Castle Node & Current Run Self-Healing
  const defaultNode = out.prologueCompleted ? 'NODE_01' : 'NODE_00';
  if (typeof migrated.currentNodeId === 'string' && CASTLE_NODES[migrated.currentNodeId]) {
    out.currentNodeId = migrated.currentNodeId;
  } else {
    out.currentNodeId = defaultNode;
    issues.push('CURRENT_NODE_REPAIRED');
  }

  const rawRun = isPlainObject(migrated.currentRun) ? migrated.currentRun : null;
  if (!rawRun) issues.push('CURRENT_RUN_REBUILT');
  out.currentRun = {
    runSeed: sanitizeFiniteInt(rawRun?.runSeed, 1001 + safeIdx * 97, 1, 2_147_483_647),
    visitedNodes: Array.isArray(rawRun?.visitedNodes)
      ? rawRun.visitedNodes.filter((n) => typeof n === 'string' && CASTLE_NODES[n])
      : [out.currentNodeId],
    clearedEncounterNodes: Array.isArray(rawRun?.clearedEncounterNodes)
      ? rawRun.clearedEncounterNodes.filter((n) => typeof n === 'string' && CASTLE_NODES[n])
      : [],
    openedChests: Array.isArray(rawRun?.openedChests)
      ? rawRun.openedChests.filter((c) => typeof c === 'string')
      : [],
    spawnedPickupsByNode: isPlainObject(rawRun?.spawnedPickupsByNode) ? rawRun.spawnedPickupsByNode : {},
    raidriarJoinPromptSeenThisRun: Boolean(rawRun?.raidriarJoinPromptSeenThisRun),
  };
  if (out.currentRun.visitedNodes.length === 0) {
    out.currentRun.visitedNodes = [out.currentNodeId];
  }

  // 9) Recompute canonical MaxHP / Shield & clamp currentHP >= 1 so no slot ever boots dead or NaN!
  const totals = computePlayerTotals(out);
  out.maxHP = totals.maxHP;
  const rawHP = Number(migrated.currentHP);
  if (!Number.isFinite(rawHP) || rawHP <= 0) {
    out.currentHP = totals.maxHP;
    if (migrated.currentHP !== undefined) issues.push('CURRENT_HP_HEALED');
  } else {
    out.currentHP = Math.min(totals.maxHP, Math.max(1, Math.round(rawHP)));
  }

  out.currentShieldHP = sanitizeFiniteInt(migrated.currentShieldHP, totals.maxShieldHP, 0, totals.maxShieldHP);
  out.superMeter = sanitizeFiniteFloat(migrated.superMeter, 0, 0, 100);

  return {
    slot: out,
    healed: issues.length > 0 || Number(candidate.schemaVersion ?? 0) !== CURRENT_SAVE_SCHEMA_VERSION,
    issues,
  };
}

export function sanitizeGlobalSettings(candidate) {
  if (!isPlainObject(candidate)) {
    return { ...DEFAULT_GLOBAL_SETTINGS };
  }
  return {
    musicVolume: sanitizeFiniteFloat(candidate.musicVolume, DEFAULT_GLOBAL_SETTINGS.musicVolume, 0.0, 1.0),
    sfxVolume: sanitizeFiniteFloat(candidate.sfxVolume, DEFAULT_GLOBAL_SETTINGS.sfxVolume, 0.0, 1.0),
    voiceVolume: sanitizeFiniteFloat(candidate.voiceVolume, DEFAULT_GLOBAL_SETTINGS.voiceVolume, 0.0, 1.0),
    dodgeButtonScale: sanitizeFiniteFloat(candidate.dodgeButtonScale, DEFAULT_GLOBAL_SETTINGS.dodgeButtonScale, 0.75, 1.50),
    strictOpposingParryOnly: Boolean(candidate.strictOpposingParryOnly),
    activeSlotIndex: sanitizeFiniteInt(candidate.activeSlotIndex, 0, 0, MAX_SAVE_SLOTS - 1),
  };
}

export class SaveSystem {
  constructor(storageBackend = null) {
    this.storage = resolveStorageBackend(storageBackend);
    this.recoveryLog = [];
  }

  _slotKey(slotIndex) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_SAVE_SLOTS) {
      throw new RangeError(`Invalid save slot index: ${slotIndex} (expected 0..${MAX_SAVE_SLOTS - 1})`);
    }
    return `${SAVE_STORAGE_PREFIX}${slotIndex}`;
  }

  loadGlobalSettings() {
    const raw = this.storage.getItem(GLOBAL_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_GLOBAL_SETTINGS };
    try {
      const parsed = JSON.parse(raw);
      return sanitizeGlobalSettings(parsed);
    } catch {
      const defaults = { ...DEFAULT_GLOBAL_SETTINGS };
      this.storage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(defaults));
      this.recoveryLog.push({ scope: 'GLOBAL_SETTINGS', reason: 'MALFORMED_SETTINGS_JSON' });
      return defaults;
    }
  }

  saveGlobalSettings(partialSettings = {}) {
    const merged = sanitizeGlobalSettings({
      ...this.loadGlobalSettings(),
      ...(isPlainObject(partialSettings) ? partialSettings : {}),
    });
    this.storage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  }

  saveSlot(slotIndex, slotState) {
    const key = this._slotKey(slotIndex);
    const { slot: sanitized } = sanitizeSaveSlotState(slotState, slotIndex);
    const copy = structuredClone(sanitized);
    copy.slotIndex = slotIndex;
    copy.updatedAt = new Date().toISOString();
    this.storage.setItem(key, JSON.stringify(copy));
    return copy;
  }

  loadSlot(slotIndex) {
    const key = this._slotKey(slotIndex);
    const raw = this.storage.getItem(key);
    if (raw === null || raw === undefined) return null;

    let parsed = null;
    let corruptJson = false;
    try {
      parsed = JSON.parse(raw);
    } catch {
      corruptJson = true;
    }

    if (corruptJson || !isPlainObject(parsed)) {
      const healedFresh = createFreshSaveSlot(slotIndex);
      this.storage.setItem(key, JSON.stringify(healedFresh));
      this.recoveryLog.push({
        scope: `SLOT_${slotIndex}`,
        reason: corruptJson ? 'MALFORMED_OR_TRUNCATED_JSON' : 'NON_OBJECT_JSON_PAYLOAD',
      });
      return healedFresh;
    }

    const { slot, healed, issues } = sanitizeSaveSlotState(parsed, slotIndex);
    if (healed) {
      this.storage.setItem(key, JSON.stringify(slot));
      if (issues.length > 0) {
        this.recoveryLog.push({
          scope: `SLOT_${slotIndex}`,
          reason: 'SANITIZED_CORRUPT_FIELDS',
          issues,
        });
      }
    }
    return slot;
  }

  getOrCreateSlot(slotIndex, slotLabel = null) {
    const existing = this.loadSlot(slotIndex);
    if (existing) return existing;
    const fresh = createFreshSaveSlot(slotIndex, slotLabel);
    return this.saveSlot(slotIndex, fresh);
  }

  deleteSlot(slotIndex) {
    const key = this._slotKey(slotIndex);
    this.storage.removeItem(key);
  }

  /**
   * Exports a portable versioned JSON string for a single save slot.
   */
  exportSlotJSON(slotIndex) {
    const slot = this.loadSlot(slotIndex);
    if (!slot) return null;
    return JSON.stringify(
      {
        format: SAVE_EXPORT_FORMAT,
        schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        slotIndex,
        slot,
      },
      null,
      2
    );
  }

  /**
   * Safely imports a single-slot JSON string or object into `targetSlotIndex` (never throws on malformed input).
   */
  importSlotJSON(targetSlotIndex, jsonStringOrObject) {
    this._slotKey(targetSlotIndex); // Validate slot index range
    let payload = jsonStringOrObject;
    if (typeof jsonStringOrObject === 'string') {
      try {
        payload = JSON.parse(jsonStringOrObject);
      } catch {
        return { ok: false, error: 'MALFORMED_IMPORT_JSON', slot: null };
      }
    }
    if (!isPlainObject(payload)) {
      return { ok: false, error: 'INVALID_IMPORT_ROOT', slot: null };
    }

    const candidateSlot = isPlainObject(payload.slot) ? payload.slot : payload;
    const { slot: cleanSlot, healed, issues } = sanitizeSaveSlotState(candidateSlot, targetSlotIndex);
    const saved = this.saveSlot(targetSlotIndex, cleanSlot);
    return {
      ok: true,
      healed,
      issues,
      slot: saved,
    };
  }

  /**
   * Exports all 5 slots + global settings as a single backup bundle JSON string.
   */
  exportAllSlotsBundleJSON() {
    const slots = [];
    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      slots.push(this.loadSlot(i));
    }
    return JSON.stringify(
      {
        format: SAVE_EXPORT_FORMAT,
        bundle: true,
        schemaVersion: CURRENT_SAVE_SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        globalSettings: this.loadGlobalSettings(),
        slots,
      },
      null,
      2
    );
  }

  /**
   * Safely imports a 5-slot backup bundle JSON string or object without throwing on corrupt entries.
   */
  importAllSlotsBundleJSON(bundleStringOrObject) {
    let parsed = bundleStringOrObject;
    if (typeof bundleStringOrObject === 'string') {
      try {
        parsed = JSON.parse(bundleStringOrObject);
      } catch {
        return { ok: false, error: 'MALFORMED_BUNDLE_JSON', importedCount: 0 };
      }
    }
    if (!isPlainObject(parsed) || !Array.isArray(parsed.slots)) {
      return { ok: false, error: 'INVALID_BUNDLE_STRUCTURE', importedCount: 0 };
    }

    if (isPlainObject(parsed.globalSettings)) {
      this.saveGlobalSettings(parsed.globalSettings);
    }

    let importedCount = 0;
    for (let i = 0; i < Math.min(MAX_SAVE_SLOTS, parsed.slots.length); i++) {
      const entry = parsed.slots[i];
      if (entry === null || entry === undefined) {
        this.deleteSlot(i);
      } else {
        const { slot: cleanSlot } = sanitizeSaveSlotState(entry, i);
        this.saveSlot(i, cleanSlot);
        importedCount += 1;
      }
    }
    return { ok: true, importedCount };
  }

  listSlots() {
    const summaries = [];
    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      const slot = this.loadSlot(i);
      if (!slot) {
        summaries.push({
          slotIndex: i,
          exists: false,
          slotLabel: `Empty Slot ${i + 1}`,
        });
      } else {
        summaries.push({
          slotIndex: i,
          exists: true,
          slotLabel: slot.slotLabel,
          mode: slot.mode,
          bloodline: slot.bloodline,
          ngPlusCycle: slot.ngPlusCycle,
          level: slot.level,
          gold: slot.gold,
          currentNodeId: slot.currentNodeId,
          updatedAt: slot.updatedAt,
        });
      }
    }
    return summaries;
  }
}
