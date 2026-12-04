/**
 * Ebbsworn — Hardened 5-Slot Save System, Schema Migration,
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
export const CURRENT_SAVE_SCHEMA_VERSION = 3;
export const SAVE_STORAGE_PREFIX = 'ebbsworn_save_slot_';
export const GLOBAL_SETTINGS_KEY = 'ebbsworn_settings';
export const SAVE_EXPORT_FORMAT = 'EBBSWORN_SAVE_V3';

/**
 * Canonical 4-piece Bloodline 1 Starter Loadout (02_items_equipment_and_magic.md Sec 0 & 6.4):
 * - Weapon: wpn_01 (Ship's Cutlass, +4 Atk)
 * - Shield: shd_01 (Hatch Cover, +9 Shd)
 * - Helmet: hlm_01 (Watch Cap, +2 Health -> +120 HP, LifeDrop+)
 * - Armor:  arm_01 (Oilskin Rig, +6 Health -> +360 HP)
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
  weapon: 'wpn_10', // Keelson
  shield: 'shd_08', // Prime
  helmet: 'hlm_06', // Slate Bonnet
  armor: 'arm_04',  // Copper-Sheathed Rig
  ring: 'rng_02',   // Flare Hitch
});

/**
 * Secret Negative Bloodlines (-1 to -10) Loaned Dark Mech Set
 */
export const DARK_MECH_LOADOUT = Object.freeze({
  weapon: 'wpn_54', // Drowned Clapper
  shield: 'shd_29', // Drowned Porthole
  helmet: 'hlm_31', // Drowned Dome
  armor: 'arm_09',  // Drowned Fathom Dress
  ring: 'rng_23',   // Drowned Hitch
});

export const DARK_MECH_ITEM_IDS = Object.freeze(Object.values(DARK_MECH_LOADOUT));

export const VALID_COLORBLIND_MODES = Object.freeze([
  'NONE',
  'DEUTERANOPIA',
  'PROTANOPIA',
  'TRITANOPIA',
]);

export const DEFAULT_ACCESSIBILITY_SETTINGS = Object.freeze({
  colorblindMode: 'NONE',
  reducedMotionScale: 1.0,
  subtitleSize: 'NORMAL',
  coachingHintsEnabled: true,
  rumbleEnabled: true,
  stickDeadzone: 0.18,
  swipeSensitivity: 1.0,
});

export const DEFAULT_COACHING_COUNTS = Object.freeze({
  PARRY: 0,
  DODGE: 0,
  BLOCK: 0,
  SUPER: 0,
  MAGIC: 0,
  STAB: 0,
  CLASH: 0,
});

export const DANGEROUS_PROTO_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);
const DANGEROUS_KEY_SET = new Set(DANGEROUS_PROTO_KEYS);

export const DEFAULT_GLOBAL_SETTINGS = Object.freeze({
  musicVolume: 0.85,
  sfxVolume: 0.95,
  voiceVolume: 1.0,
  dodgeButtonScale: 1.0, // v1.2 Dodge Size Slider clamped to [0.75, 1.50]
  strictOpposingParryOnly: false,
  activeSlotIndex: 0,
  accessibility: DEFAULT_ACCESSIBILITY_SETTINGS,
});

const VALID_MODES = new Set(['Prologue', 'OriginalGame', 'NegativeBloodline', 'NewGamePlus']);

function hasOwnKey(obj, key) {
  return Boolean(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

/* ------------------------------------------------------------------------------------------
 * One-time identity migration for saves written before the game became Ebbsworn (schema <= 2).
 *
 * `LEGACY_IDENTITY_TOKENS[i]` is a key or string value as an old save may contain it;
 * `CURRENT_IDENTITY_TOKENS[i]` is what the same thing is called today. The two lists are parallel
 * and must keep the same length and order. Entries that are equal are no-ops.
 * Lines tagged LEGACY-KEEP hold old names on purpose: do not rename them.
 * ---------------------------------------------------------------------------------------- */
export const LEGACY_SAVE_STORAGE_PREFIX = 'ib1_2010_save_slot_'; // LEGACY-KEEP
export const LEGACY_GLOBAL_SETTINGS_KEY = 'ib1_2010_global_settings'; // LEGACY-KEEP
export const LEGACY_CAREER_STATS_STORAGE_PREFIX = 'ib1_2010_career_stats_'; // LEGACY-KEEP
export const LEGACY_ACCESSIBILITY_STORAGE_KEY = 'ib1_2010_accessibility_options'; // LEGACY-KEEP
export const LEGACY_SAVE_EXPORT_FORMATS = Object.freeze(['IB1_2010_SAVE_V2']); // LEGACY-KEEP
export const CAREER_STATS_STORAGE_PREFIX = 'ebbsworn_career_';
export const ACCESSIBILITY_STORAGE_KEY = 'ebbsworn_accessibility';

const LEGACY_FOE_ID_PATTERN = /^titan_(\d\d)$/; // LEGACY-KEEP
const CURRENT_FOE_ID_PREFIX = 'titan_';

export const LEGACY_IDENTITY_TOKENS = Object.freeze([
  'bloodline', 'negativeBloodlineDepth', 'completedBloodlinesCount', 'ngPlusBloodlinesCompleted', // LEGACY-KEEP
  'bloodlineIndex', 'defeatedGodKing', 'defeatedZeroMech', 'reachedNegativeBloodline10', 'joinedGodKing', // LEGACY-KEEP
  'godKingKills', 'godKingKillsTotal', 'infinityBladeStoreUnlocked', 'obeliskUnlocked', 'soulCellsCleared', // LEGACY-KEEP
  'kuero', 'gortoel', 'ealoseum', 'dragoorDropsClaimed', 'darkMechUnlocked', 'darkMechLoanActive', // LEGACY-KEEP
  'darkMechLoadout', 'raidriarJoinPromptSeenThisRun', 'slainKuero', 'slainGortoel', 'slainEaloseum', // LEGACY-KEEP
  'loanedNegativeBloodlineSet', 'enteredNegativeBloodline', 'titanWins', 'selectedTitanId', // LEGACY-KEEP
  'selectedTitanTier', 'unlockedTitanIds', 'titansSlain', 'titanGold', 'titanId', 'NegativeBloodline', // LEGACY-KEEP
  'ENDING_A', 'ENDING_B', 'ENDING_C', 'ENDING_A_JOIN_RAIDRIAR', 'ENDING_B_GOD_KING_SLAIN', // LEGACY-KEEP
  'ENDING_C_ARCHARIN_SLAIN', 'OBELISK_ACTIVATED', 'NG_PLUS_BLOODLINE_COMPLETED', 'CHOICE_JOIN_RAIDRIAR', // LEGACY-KEEP
  'ARENA_COLISEUM', 'ach_training_day', 'ach_circle_of_life', 'ach_royal_bloodline', 'ach_howd_you_do_that', // LEGACY-KEEP
  'ach_delved_too_deeply', 'ach_not_in_kansas', 'ach_now_stay_down', 'ach_usurper', 'ach_waste_not_want_not', // LEGACY-KEEP
  'ach_prison_break', 'ach_king_slayer', 'ach_all_good_things', 'ach_new_mastery', 'ach_survivor', // LEGACY-KEEP
  'ach_titan_master', 'SCENE_01_PROLOGUE_INTRO', 'SCENE_01_EXECUTION', 'SCENE_02_BLOODLINE_VOW', // LEGACY-KEEP
  'SCENE_03_PLAYER_DEATH_MIDCASTLE', 'SCENE_04A_THRONE_CONFRONTATION_FIRST', // LEGACY-KEEP
  'SCENE_04B_THRONE_CONFRONTATION_REBORN', 'SCENE_04C_THRONE_PLAYER_DEFEAT', // LEGACY-KEEP
  'SCENE_05_JOIN_ME_DISARM_PROMPT', 'SCENE_05A_ENDING_A_COMPLIANCE', 'SCENE_05B_REFUSE_JOIN_PHASE_2', // LEGACY-KEEP
  'SCENE_06_ENDING_B_USURPER', 'SCENE_07A_OBELISK_ACTIVATE', 'SCENE_07B_KUERO_INTRO', // LEGACY-KEEP
  'SCENE_07C_GORTOEL_INTRO', 'SCENE_07D_EALOSEUM', 'SCENE_08A_ZEROMECH_INTRO', 'SCENE_08B_ARCHARIN_REVEAL', // LEGACY-KEEP
  'SCENE_08C_EARTH_MOON_HOLOGRAM', // LEGACY-KEEP
]);
export const CURRENT_IDENTITY_TOKENS = Object.freeze([
  'bloodline', 'negativeBloodlineDepth', 'completedBloodlinesCount', 'ngPlusBloodlinesCompleted',
  'bloodlineIndex', 'defeatedGodKing', 'defeatedZeroMech', 'reachedNegativeBloodline10', 'joinedGodKing',
  'godKingKills', 'godKingKillsTotal', 'infinityBladeStoreUnlocked', 'obeliskUnlocked', 'soulCellsCleared',
  'kuero', 'gortoel', 'ealoseum', 'dragoorDropsClaimed', 'darkMechUnlocked', 'darkMechLoanActive',
  'darkMechLoadout', 'raidriarJoinPromptSeenThisRun', 'slainKuero', 'slainGortoel', 'slainEaloseum',
  'loanedNegativeBloodlineSet', 'enteredNegativeBloodline', 'titanWins', 'selectedTitanId',
  'selectedTitanTier', 'unlockedTitanIds', 'titansSlain', 'titanGold', 'titanId', 'NegativeBloodline',
  'ENDING_A', 'ENDING_B', 'ENDING_C', 'ENDING_A_JOIN_RAIDRIAR', 'ENDING_B_GOD_KING_SLAIN',
  'ENDING_C_ARCHARIN_SLAIN', 'OBELISK_ACTIVATED', 'NG_PLUS_BLOODLINE_COMPLETED', 'CHOICE_JOIN_RAIDRIAR',
  'ARENA_COLISEUM', 'ach_first_ebb', 'ach_ebb_and_flood', 'ach_five_ebbs', 'ach_sounding_taken',
  'ach_below_the_waterline', 'ach_off_the_chart', 'ach_lamp_out', 'ach_lens_breaker', 'ach_nothing_overboard',
  'ach_tide_door', 'ach_officers_below', 'ach_all_hands_answered', 'ach_hand_of_every_trade', 'ach_dry_dock_standing',
  'ach_wreckers_bane', 'SCENE_01_PROLOGUE_INTRO', 'SCENE_01_EXECUTION', 'SCENE_02_BLOODLINE_VOW',
  'SCENE_03_PLAYER_DEATH_MIDCASTLE', 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
  'SCENE_04B_THRONE_CONFRONTATION_REBORN', 'SCENE_04C_THRONE_PLAYER_DEFEAT',
  'SCENE_05_JOIN_ME_DISARM_PROMPT', 'SCENE_05A_ENDING_A_COMPLIANCE', 'SCENE_05B_REFUSE_JOIN_PHASE_2',
  'SCENE_06_ENDING_B_USURPER', 'SCENE_07A_OBELISK_ACTIVATE', 'SCENE_07B_KUERO_INTRO',
  'SCENE_07C_GORTOEL_INTRO', 'SCENE_07D_EALOSEUM', 'SCENE_08A_ZEROMECH_INTRO', 'SCENE_08B_ARCHARIN_REVEAL',
  'SCENE_08C_EARTH_MOON_HOLOGRAM',
]);

let _legacyIdentityMap = null;
function legacyIdentityMap() {
  if (!_legacyIdentityMap) {
    _legacyIdentityMap = new Map();
    const n = Math.min(LEGACY_IDENTITY_TOKENS.length, CURRENT_IDENTITY_TOKENS.length);
    for (let i = 0; i < n; i++) {
      if (LEGACY_IDENTITY_TOKENS[i] !== CURRENT_IDENTITY_TOKENS[i]) {
        _legacyIdentityMap.set(LEGACY_IDENTITY_TOKENS[i], CURRENT_IDENTITY_TOKENS[i]);
      }
    }
  }
  return _legacyIdentityMap;
}

/** Maps one legacy key or string value to its current name (returns the input when unchanged). */
export function translateLegacyIdentityToken(token) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 96) return token;
  const m = LEGACY_FOE_ID_PATTERN.exec(token);
  if (m) return `${CURRENT_FOE_ID_PREFIX}${m[1]}`;
  const hit = legacyIdentityMap().get(token);
  return hit === undefined ? token : hit;
}

/**
 * Deep-copies a parsed legacy save, renaming every legacy key and every legacy string value.
 * Free-text fields the player typed (`slotLabel`) are left alone. If both the legacy and the
 * current key are present on one object, the current key wins.
 */
export function migrateLegacyIdentityTokens(value, depth = 0) {
  if (depth > 14) return value;
  if (typeof value === 'string') return translateLegacyIdentityToken(value);
  if (Array.isArray(value)) return value.map((v) => migrateLegacyIdentityTokens(v, depth + 1));
  if (!isPlainObject(value)) return value;
  const out = {};
  for (const key of Object.keys(value)) {
    if (DANGEROUS_KEY_SET.has(key)) continue;
    const nextKey = translateLegacyIdentityToken(key);
    if (nextKey !== key && Object.prototype.hasOwnProperty.call(value, nextKey)) continue;
    out[nextKey] = key === 'slotLabel' ? value[key] : migrateLegacyIdentityTokens(value[key], depth + 1);
  }
  return out;
}

const _storageKeysMigrated = typeof WeakSet === 'function' ? new WeakSet() : null;
/**
 * One-time localStorage key migration: copies each pre-Ebbsworn key to its new name (unless the
 * new key already holds data) and removes the old key. Safe to call repeatedly.
 */
export function migrateLegacyStorageKeys(backend) {
  if (!backend || typeof backend.getItem !== 'function' || typeof backend.setItem !== 'function') return 0;
  if (_storageKeysMigrated && typeof backend === 'object') {
    if (_storageKeysMigrated.has(backend)) return 0;
    _storageKeysMigrated.add(backend);
  }
  const pairs = [
    [LEGACY_GLOBAL_SETTINGS_KEY, GLOBAL_SETTINGS_KEY],
    [LEGACY_ACCESSIBILITY_STORAGE_KEY, ACCESSIBILITY_STORAGE_KEY],
  ];
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    pairs.push([`${LEGACY_SAVE_STORAGE_PREFIX}${i}`, `${SAVE_STORAGE_PREFIX}${i}`]);
    pairs.push([`${LEGACY_CAREER_STATS_STORAGE_PREFIX}${i}`, `${CAREER_STATS_STORAGE_PREFIX}${i}`]);
  }
  let moved = 0;
  for (const [oldKey, newKey] of pairs) {
    try {
      const oldVal = backend.getItem(oldKey);
      if (oldVal === null || oldVal === undefined) continue;
      const newVal = backend.getItem(newKey);
      if (newVal === null || newVal === undefined) {
        backend.setItem(newKey, oldVal);
        moved += 1;
      }
      if (typeof backend.removeItem === 'function') backend.removeItem(oldKey);
    } catch {
      // Quota or privacy-mode failure: leave the old key in place and try again next boot.
    }
  }
  return moved;
}

/**
 * Recursively strips `__proto__`, `constructor`, and `prototype` own-properties from untrusted
 * parsed JSON payloads or objects, writing properties via `Object.defineProperty` so prototype
 * setters on `Object.prototype` can NEVER fire.
 */
export function stripPrototypePollutionKeys(value, maxDepth = 14) {
  let strippedCount = 0;
  const strippedPaths = [];

  const visit = (node, depth, pathPrefix) => {
    if (depth > maxDepth || node === null || typeof node !== 'object') {
      return node;
    }
    if (Array.isArray(node)) {
      return node.map((item, idx) => visit(item, depth + 1, `${pathPrefix}[${idx}]`));
    }
    const cleanObj = {};
    for (const key of Object.getOwnPropertyNames(node)) {
      if (DANGEROUS_KEY_SET.has(key)) {
        strippedCount += 1;
        strippedPaths.push(pathPrefix ? `${pathPrefix}.${key}` : key);
        continue;
      }
      const desc = Object.getOwnPropertyDescriptor(node, key);
      if (!desc || !desc.enumerable) continue;
      const safeVal = visit(desc.value, depth + 1, pathPrefix ? `${pathPrefix}.${key}` : key);
      Object.defineProperty(cleanObj, key, {
        value: safeVal,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
    return cleanObj;
  };

  const cleaned = visit(value, 0, '');
  return { cleaned, strippedCount, strippedPaths };
}

export function sanitizeAccessibilitySettings(candidate) {
  const src = isPlainObject(candidate) ? candidate : {};
  const rawCb = typeof src.colorblindMode === 'string' ? src.colorblindMode.trim().toUpperCase() : 'NONE';
  const colorblindMode = VALID_COLORBLIND_MODES.includes(rawCb) ? rawCb : 'NONE';
  const rawSub = typeof src.subtitleSize === 'string' ? src.subtitleSize.trim().toUpperCase() : 'NORMAL';
  const subtitleSize = rawSub === 'LARGE' ? 'LARGE' : 'NORMAL';
  return {
    colorblindMode,
    reducedMotionScale: sanitizeFiniteFloat(
      src.reducedMotionScale,
      DEFAULT_ACCESSIBILITY_SETTINGS.reducedMotionScale,
      0.0,
      1.0
    ),
    subtitleSize,
    coachingHintsEnabled:
      src.coachingHintsEnabled === undefined ? true : Boolean(src.coachingHintsEnabled),
    rumbleEnabled: src.rumbleEnabled === undefined ? true : Boolean(src.rumbleEnabled),
    stickDeadzone: sanitizeFiniteFloat(
      src.stickDeadzone,
      DEFAULT_ACCESSIBILITY_SETTINGS.stickDeadzone,
      0.05,
      0.45
    ),
    swipeSensitivity: sanitizeFiniteFloat(
      src.swipeSensitivity,
      DEFAULT_ACCESSIBILITY_SETTINGS.swipeSensitivity,
      0.75,
      1.50
    ),
  };
}

export function sanitizeCoachingCounts(candidate) {
  const src = isPlainObject(candidate) ? candidate : {};
  const out = {};
  for (const skillKey of Object.keys(DEFAULT_COACHING_COUNTS)) {
    out[skillKey] = hasOwnKey(src, skillKey)
      ? sanitizeFiniteInt(src[skillKey], 0, 0, 999_999)
      : 0;
  }
  return out;
}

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
      const testKey = '__ebbsworn_storage_probe__';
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
    ngPlusTier: 0,
    newGamePlusEligible: false,
    bloodline: 0, // 0 during NODE_00 Prologue; becomes 1 on normal completion or -1 on secret loss
    negativeBloodlineDepth: 0,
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
    openedChests: [],
    skeletonKeys: baseProg.skeletonKeys ?? 0,
    coachingCounts: { ...DEFAULT_COACHING_COUNTS },
    accessibility: { ...DEFAULT_ACCESSIBILITY_SETTINGS },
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
 * Upgrades legacy v0/v1/v2/partial save payloads to `CURRENT_SAVE_SCHEMA_VERSION` (v3),
 * backfilling Cycle 15–23 fields (`accessibility`, `coachingCounts`, `openedChests`,
 * `ngPlusTier`, `negativeBloodlineDepth`) with lossless defaults.
 */
export function migrateSaveSlotSchema(rawCandidate, slotIndex = 0) {
  if (!isPlainObject(rawCandidate)) return rawCandidate;
  const { cleaned: strippedLegacy } = stripPrototypePollutionKeys(rawCandidate);
  const prevVersion = Number(strippedLegacy.schemaVersion ?? 0);
  // Saves from before schema 3 may still use pre-Ebbsworn field names and ids: rename them first.
  const migrated =
    !Number.isFinite(prevVersion) || prevVersion < 3
      ? migrateLegacyIdentityTokens(strippedLegacy)
      : strippedLegacy;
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

  // Forward-migrate Cycle 15–23 fields even on partial v1/v2 payloads
  if (migrated.ngPlusCycle === undefined && migrated.ngPlusTier !== undefined) {
    migrated.ngPlusCycle = sanitizeFiniteInt(migrated.ngPlusTier, 0, 0, 9999);
  }
  if (migrated.ngPlusTier === undefined) {
    migrated.ngPlusTier = sanitizeFiniteInt(migrated.ngPlusCycle, 0, 0, 9999);
  }
  if (migrated.negativeBloodlineDepth === undefined) {
    const rawBl = Number(migrated.bloodline);
    migrated.negativeBloodlineDepth = migrated.reachedNegativeBloodline10
      ? 10
      : Number.isFinite(rawBl) && rawBl < 0
        ? Math.min(10, Math.abs(Math.trunc(rawBl)))
        : 0;
  }
  if (!isPlainObject(migrated.accessibility)) {
    migrated.accessibility = { ...DEFAULT_ACCESSIBILITY_SETTINGS };
  } else {
    migrated.accessibility = sanitizeAccessibilitySettings(migrated.accessibility);
  }
  if (!isPlainObject(migrated.coachingCounts)) {
    migrated.coachingCounts = { ...DEFAULT_COACHING_COUNTS };
  } else {
    migrated.coachingCounts = sanitizeCoachingCounts(migrated.coachingCounts);
  }
  const mergedChests = new Set();
  if (Array.isArray(migrated.openedChests)) {
    for (const c of migrated.openedChests) {
      if (typeof c === 'string' && c.length > 0 && c.length <= 64 && !DANGEROUS_KEY_SET.has(c)) {
        mergedChests.add(c);
      }
    }
  }
  if (Array.isArray(migrated.currentRun?.openedChests)) {
    for (const c of migrated.currentRun.openedChests) {
      if (typeof c === 'string' && c.length > 0 && c.length <= 64 && !DANGEROUS_KEY_SET.has(c)) {
        mergedChests.add(c);
      }
    }
  }
  migrated.openedChests = [...mergedChests];
  if (isPlainObject(migrated.currentRun) && !Array.isArray(migrated.currentRun.openedChests)) {
    migrated.currentRun = { ...migrated.currentRun, openedChests: [...mergedChests] };
  }

  migrated.slotIndex = slotIndex;
  return migrated;
}

/**
 * Self-Healing Save Slot Sanitizer:
 * Repairs any `NaN`, `Infinity`, negative stats/gold/XP, prototype-pollution keys, invalid node IDs,
 * broken equipment references, or missing progression tables so corrupted `localStorage` or edited JSON
 * never crashes boot, pollutes `Object.prototype`, or soft-locks a slot.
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

  const { cleaned: strippedCandidate, strippedCount } = stripPrototypePollutionKeys(candidate);
  if (strippedCount > 0) {
    issues.push('PROTOTYPE_POLLUTION_KEY_STRIPPED');
  }

  const migrated = migrateSaveSlotSchema(strippedCandidate, safeIdx);
  const out = { ...template, ...migrated };
  out.slotIndex = safeIdx;
  out.schemaVersion = CURRENT_SAVE_SCHEMA_VERSION;
  out.slotLabel =
    typeof migrated.slotLabel === 'string' && migrated.slotLabel.trim().length > 0
      ? migrated.slotLabel.trim().slice(0, 48)
      : template.slotLabel;

  // 1) Mode, Prologue & Cycle counters (`ngPlusCycle` & `ngPlusTier`)
  out.prologueCompleted = Boolean(migrated.prologueCompleted);
  out.ngPlusCycle = sanitizeFiniteInt(migrated.ngPlusCycle, 0, 0, 9999);
  if (strippedCandidate.ngPlusCycle !== undefined && out.ngPlusCycle !== strippedCandidate.ngPlusCycle) {
    issues.push('NG_PLUS_CYCLE_CLAMPED');
  }
  const rawNgTier = strippedCandidate.ngPlusTier;
  out.ngPlusTier = sanitizeFiniteInt(rawNgTier ?? out.ngPlusCycle, out.ngPlusCycle, 0, 9999);
  if (
    rawNgTier !== undefined &&
    (typeof rawNgTier !== 'number' || !Number.isFinite(rawNgTier) || rawNgTier < 0 || rawNgTier > 9999 || !Number.isInteger(rawNgTier))
  ) {
    issues.push('NG_PLUS_TIER_SANITIZED');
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
    const candId = hasOwnKey(rawEq, slotKey) ? rawEq[slotKey] : undefined;
    if (slotKey === 'ring' && (candId === null || candId === undefined || candId === '')) {
      out.equipped.ring = null;
      continue;
    }
    const spec = hasOwnKey(ITEMS_BY_ID, candId) ? ITEMS_BY_ID[candId] : null;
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
      if (hasOwnKey(ITEMS_BY_ID, id)) {
        validOwnedSet.add(id);
      } else {
        issues.push('UNKNOWN_OWNED_ITEM_STRIPPED');
      }
    }
  }
  for (const eqId of Object.values(out.equipped)) {
    if (hasOwnKey(ITEMS_BY_ID, eqId)) validOwnedSet.add(eqId);
  }

  const rawProg = isPlainObject(migrated.itemProgress) ? migrated.itemProgress : {};
  if (!isPlainObject(strippedCandidate.itemProgress) && strippedCandidate.itemProgress !== undefined) {
    issues.push('ITEM_PROGRESS_REBUILT');
  } else if (!isPlainObject(migrated.itemProgress)) {
    issues.push('ITEM_PROGRESS_REBUILT');
  }
  const cleanProg = {};
  for (const item of ALL_ITEMS) {
    const prev = hasOwnKey(rawProg, item.id) && isPlainObject(rawProg[item.id]) ? rawProg[item.id] : null;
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
  out.masteredItems = Array.isArray(migrated.masteredItems)
    ? [...new Set(migrated.masteredItems.filter((id) => hasOwnKey(ITEMS_BY_ID, id)))]
    : [];

  const rawItemMastery = isPlainObject(migrated.itemMastery) ? migrated.itemMastery : {};
  const cleanItemMastery = {};
  for (const id of out.ownedItems) {
    const pm = hasOwnKey(rawItemMastery, id) && isPlainObject(rawItemMastery[id]) ? rawItemMastery[id] : null;
    cleanItemMastery[id] = {
      xp: pm ? sanitizeFiniteInt(pm.xp, cleanProg[id]?.xp ?? 0, 0, 999_999_999) : (cleanProg[id]?.xp ?? 0),
      masteredTier: pm ? sanitizeFiniteInt(pm.masteredTier, cleanProg[id]?.masteryCount ?? 0, 0, 9999) : (cleanProg[id]?.masteryCount ?? 0),
    };
  }
  out.itemMastery = cleanItemMastery;

  // 7) Potions, Skeleton Keys, Unlock Flags, Soul Cells, Accessibility, Coaching & Achievements
  const rawPot = isPlainObject(migrated.potions) ? migrated.potions : {};
  out.potions = {
    small: sanitizeFiniteInt(rawPot.small, 0, 0, 999),
    full: sanitizeFiniteInt(rawPot.full, template.potions.full, 0, 999),
    carryCap: sanitizeFiniteInt(rawPot.carryCap, 99, 5, 999),
  };
  out.skeletonKeys = sanitizeFiniteInt(strippedCandidate.skeletonKeys, template.skeletonKeys ?? 0, 0, 9999);
  if (
    strippedCandidate.skeletonKeys !== undefined &&
    (typeof strippedCandidate.skeletonKeys !== 'number' || !Number.isFinite(strippedCandidate.skeletonKeys) || strippedCandidate.skeletonKeys < 0)
  ) {
    issues.push('SKELETON_KEYS_SANITIZED');
  }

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

  const derivedNegDepth = out.reachedNegativeBloodline10
    ? 10
    : out.bloodline < 0
      ? Math.min(10, Math.abs(out.bloodline))
      : 0;
  const rawNegDepth = strippedCandidate.negativeBloodlineDepth;
  out.negativeBloodlineDepth = Math.max(
    derivedNegDepth,
    sanitizeFiniteInt(rawNegDepth ?? derivedNegDepth, derivedNegDepth, 0, 10)
  );
  if (
    rawNegDepth !== undefined &&
    (typeof rawNegDepth !== 'number' || !Number.isFinite(rawNegDepth) || rawNegDepth < 0 || rawNegDepth > 10 || !Number.isInteger(rawNegDepth))
  ) {
    issues.push('NEGATIVE_BLOODLINE_DEPTH_CLAMPED');
  }

  out.accessibility = sanitizeAccessibilitySettings(migrated.accessibility);
  out.coachingCounts = sanitizeCoachingCounts(migrated.coachingCounts);

  const cleanAchievements = {};
  if (isPlainObject(migrated.unlockedAchievements)) {
    for (const [achKey, achVal] of Object.entries(migrated.unlockedAchievements)) {
      if (!DANGEROUS_KEY_SET.has(achKey) && /^ach_[a-z0-9_]{1,60}$/.test(achKey) && Boolean(achVal)) {
        cleanAchievements[achKey] = typeof achVal === 'string' ? achVal.slice(0, 64) : true;
      }
    }
  }
  out.unlockedAchievements = cleanAchievements;

  // 8) Active Castle Node & Current Run Self-Healing
  const defaultNode = out.prologueCompleted ? 'NODE_01' : 'NODE_00';
  if (hasOwnKey(CASTLE_NODES, migrated.currentNodeId)) {
    out.currentNodeId = migrated.currentNodeId;
  } else {
    out.currentNodeId = defaultNode;
    issues.push('CURRENT_NODE_REPAIRED');
  }

  const rawRun = isPlainObject(strippedCandidate.currentRun) ? migrated.currentRun : null;
  if (!rawRun) issues.push('CURRENT_RUN_REBUILT');
  const cleanChestsSet = new Set();
  for (const list of [migrated.openedChests, rawRun?.openedChests]) {
    if (Array.isArray(list)) {
      for (const c of list) {
        if (typeof c === 'string' && c.length > 0 && c.length <= 64 && !DANGEROUS_KEY_SET.has(c)) {
          cleanChestsSet.add(c);
        }
      }
    }
  }
  const cleanOpenedChests = [...cleanChestsSet];
  out.openedChests = cleanOpenedChests;
  out.currentRun = {
    runSeed: sanitizeFiniteInt(rawRun?.runSeed, 1001 + safeIdx * 97, 1, 2_147_483_647),
    visitedNodes: Array.isArray(rawRun?.visitedNodes)
      ? rawRun.visitedNodes.filter((n) => hasOwnKey(CASTLE_NODES, n))
      : [out.currentNodeId],
    clearedEncounterNodes: Array.isArray(rawRun?.clearedEncounterNodes)
      ? rawRun.clearedEncounterNodes.filter((n) => hasOwnKey(CASTLE_NODES, n))
      : [],
    openedChests: [...cleanOpenedChests],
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
    return {
      ...DEFAULT_GLOBAL_SETTINGS,
      accessibility: { ...DEFAULT_ACCESSIBILITY_SETTINGS },
    };
  }
  const { cleaned } = stripPrototypePollutionKeys(candidate);
  return {
    musicVolume: sanitizeFiniteFloat(cleaned.musicVolume, DEFAULT_GLOBAL_SETTINGS.musicVolume, 0.0, 1.0),
    sfxVolume: sanitizeFiniteFloat(cleaned.sfxVolume, DEFAULT_GLOBAL_SETTINGS.sfxVolume, 0.0, 1.0),
    voiceVolume: sanitizeFiniteFloat(cleaned.voiceVolume, DEFAULT_GLOBAL_SETTINGS.voiceVolume, 0.0, 1.0),
    dodgeButtonScale: sanitizeFiniteFloat(cleaned.dodgeButtonScale, DEFAULT_GLOBAL_SETTINGS.dodgeButtonScale, 0.75, 1.50),
    strictOpposingParryOnly: Boolean(cleaned.strictOpposingParryOnly),
    activeSlotIndex: sanitizeFiniteInt(cleaned.activeSlotIndex, 0, 0, MAX_SAVE_SLOTS - 1),
    accessibility: sanitizeAccessibilitySettings(cleaned.accessibility),
  };
}

export class SaveSystem {
  constructor(storageBackend = null) {
    this.storage = resolveStorageBackend(storageBackend);
    migrateLegacyStorageKeys(this.storage);
    this.fallbackMemoryMap = new Map();
    this.storageFallbackActive = false;
    this.lastStorageWarning = null;
    this.recoveryLog = [];
  }

  _recordStorageWarning(err, key, scope) {
    const code = err?.name || err?.code || 'QuotaExceededError';
    const message = String(err?.message || err || 'Storage unavailable');
    this.storageFallbackActive = true;
    this.lastStorageWarning = {
      code,
      message,
      key: String(key),
      scope,
      fallbackMode: 'IN_MEMORY',
      timestamp: new Date().toISOString(),
    };
    this.recoveryLog.push({
      scope,
      reason: 'STORAGE_QUOTA_OR_ACCESS_ERROR',
      code,
      key: String(key),
    });
  }

  _safeGetItem(key, scope = 'STORAGE_READ') {
    const strKey = String(key);
    if (this.fallbackMemoryMap.has(strKey)) {
      return this.fallbackMemoryMap.get(strKey);
    }
    try {
      return this.storage.getItem(strKey);
    } catch (err) {
      this._recordStorageWarning(err, strKey, scope);
      return null;
    }
  }

  _safeSetItem(key, value, scope = 'STORAGE_WRITE') {
    const strKey = String(key);
    const strVal = String(value);
    try {
      this.storage.setItem(strKey, strVal);
      // Primary storage succeeded: remove shadow fallback entry so external storage.clear() stays authoritative
      this.fallbackMemoryMap.delete(strKey);
      return true;
    } catch (err) {
      this.fallbackMemoryMap.set(strKey, strVal);
      this._recordStorageWarning(err, strKey, scope);
      return false;
    }
  }

  _safeRemoveItem(key, scope = 'STORAGE_DELETE') {
    const strKey = String(key);
    this.fallbackMemoryMap.delete(strKey);
    try {
      this.storage.removeItem(strKey);
    } catch (err) {
      this._recordStorageWarning(err, strKey, scope);
    }
  }

  getStorageHealth() {
    return {
      storageFallbackActive: this.storageFallbackActive,
      fallbackKeysCount: this.fallbackMemoryMap.size,
      lastStorageWarning: this.lastStorageWarning,
    };
  }

  _slotKey(slotIndex) {
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MAX_SAVE_SLOTS) {
      throw new RangeError(`Invalid save slot index: ${slotIndex} (expected 0..${MAX_SAVE_SLOTS - 1})`);
    }
    return `${SAVE_STORAGE_PREFIX}${slotIndex}`;
  }

  loadGlobalSettings() {
    const raw = this._safeGetItem(GLOBAL_SETTINGS_KEY, 'GLOBAL_SETTINGS');
    if (!raw) return sanitizeGlobalSettings(null);
    try {
      const parsed = JSON.parse(raw);
      return sanitizeGlobalSettings(parsed);
    } catch {
      const defaults = sanitizeGlobalSettings(null);
      this._safeSetItem(GLOBAL_SETTINGS_KEY, JSON.stringify(defaults), 'GLOBAL_SETTINGS');
      this.recoveryLog.push({ scope: 'GLOBAL_SETTINGS', reason: 'MALFORMED_SETTINGS_JSON' });
      return defaults;
    }
  }

  saveGlobalSettings(partialSettings = {}) {
    const merged = sanitizeGlobalSettings({
      ...this.loadGlobalSettings(),
      ...(isPlainObject(partialSettings) ? partialSettings : {}),
    });
    this._safeSetItem(GLOBAL_SETTINGS_KEY, JSON.stringify(merged), 'GLOBAL_SETTINGS');
    return merged;
  }

  saveSlot(slotIndex, slotState) {
    const key = this._slotKey(slotIndex);
    const { slot: sanitized } = sanitizeSaveSlotState(slotState, slotIndex);
    const copy = structuredClone(sanitized);
    copy.slotIndex = slotIndex;
    copy.updatedAt = new Date().toISOString();
    this._safeSetItem(key, JSON.stringify(copy), `SLOT_${slotIndex}`);
    return copy;
  }

  loadSlot(slotIndex) {
    const key = this._slotKey(slotIndex);
    const raw = this._safeGetItem(key, `SLOT_${slotIndex}`);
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
      this._safeSetItem(key, JSON.stringify(healedFresh), `SLOT_${slotIndex}`);
      this.recoveryLog.push({
        scope: `SLOT_${slotIndex}`,
        reason: corruptJson ? 'MALFORMED_OR_TRUNCATED_JSON' : 'NON_OBJECT_JSON_PAYLOAD',
      });
      return healedFresh;
    }

    const { slot, healed, issues } = sanitizeSaveSlotState(parsed, slotIndex);
    if (healed) {
      this._safeSetItem(key, JSON.stringify(slot), `SLOT_${slotIndex}`);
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
    this._safeRemoveItem(key, `SLOT_${slotIndex}`);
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

    const { cleaned: safePayload, strippedCount: rootProtoStripped } = stripPrototypePollutionKeys(payload);
    const candidateSlot = isPlainObject(safePayload.slot) ? safePayload.slot : payload;
    const { slot: cleanSlot, healed, issues } = sanitizeSaveSlotState(candidateSlot, targetSlotIndex);
    if (rootProtoStripped > 0 && !issues.includes('PROTOTYPE_POLLUTION_KEY_STRIPPED')) {
      issues.push('PROTOTYPE_POLLUTION_KEY_STRIPPED');
    }
    const saved = this.saveSlot(targetSlotIndex, cleanSlot);
    return {
      ok: true,
      healed: healed || rootProtoStripped > 0,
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

    const { cleaned: safeBundle, strippedCount } = stripPrototypePollutionKeys(parsed);
    if (isPlainObject(safeBundle.globalSettings)) {
      this.saveGlobalSettings(safeBundle.globalSettings);
    }

    let importedCount = 0;
    for (let i = 0; i < Math.min(MAX_SAVE_SLOTS, safeBundle.slots.length); i++) {
      const entry = safeBundle.slots[i];
      if (entry === null || entry === undefined) {
        this.deleteSlot(i);
      } else {
        const slotPayload = isPlainObject(entry) && isPlainObject(entry.slot) ? entry.slot : entry;
        const { slot: cleanSlot } = sanitizeSaveSlotState(slotPayload, i);
        this.saveSlot(i, cleanSlot);
        importedCount += 1;
      }
    }
    return { ok: true, importedCount, strippedPrototypeKeys: strippedCount };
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
