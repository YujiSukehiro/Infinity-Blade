/**
 * Infinity Blade (2010, v1.0-v1.4) - 5-Slot Save System & Global Settings Persistence
 * Supports browser localStorage out of the box with a deterministic in-memory Storage
 * fallback for Node.js (`node --test`) and iOS Safari Private Browsing.
 */

import { createFreshPlayerProgressionState } from './progression_xp.js';

export const MAX_SAVE_SLOTS = 5;
export const SAVE_STORAGE_PREFIX = 'ib1_2010_save_slot_';
export const GLOBAL_SETTINGS_KEY = 'ib1_2010_global_settings';

/**
 * Canonical 4-piece Bloodline 1 Starter Loadout (02_items_equipment_and_magic.md Sec 0 & 6.4):
 * - Weapon: wpn_01 (Steel Sword, +4 Atk)
 * - Shield: shd_01 (Wooden Shield, +9 Shd)
 * - Helmet: hlm_01 (Steel Helm, +2 Health -> +120 HP, LifeDrop+)
 * - Armor:  arm_01 (Leather Armor, +6 Health -> +360 HP)
 * - Ring:   null   (No ring equipped until first Ring purchased/looted)
 * Combined with innate stats (Health 2, Attack 10, Shield 10, Magic 10):
 * Total Health = 10 -> 600 MaxHP, Attack = 14, Shield = 19, Magic = 10.
 */
export const STARTER_LOADOUT = Object.freeze({
  weapon: 'wpn_01',
  shield: 'shd_01',
  helmet: 'hlm_01',
  armor: 'arm_01',
  ring: null
});

export const STARTER_OWNED_ITEMS = Object.freeze([
  'wpn_01',
  'shd_01',
  'hlm_01',
  'arm_01'
]);

/**
 * Prologue Ancestor Preset (NODE_00 "20 Years Earlier")
 */
export const PROLOGUE_LOADOUT = Object.freeze({
  weapon: 'wpn_10', // Claymourn
  shield: 'shd_08', // Prime
  helmet: 'hlm_06', // Blue Steel
  armor: 'arm_04',  // Plate Armor
  ring: 'rng_02'    // Ring of Flames
});

/**
 * Secret Negative Bloodlines (-1 to -10) Loaned Dark Mech Set
 */
export const DARK_MECH_LOADOUT = Object.freeze({
  weapon: 'wpn_54', // Dark X-SC2
  shield: 'shd_29', // Dark Tempest
  helmet: 'hlm_31', // Dark Fusion
  armor: 'arm_09',  // Dark Omega XOS-7
  ring: 'rng_23'    // Dark Halo
});

export const DARK_MECH_ITEM_IDS = Object.freeze(Object.values(DARK_MECH_LOADOUT));

export const DEFAULT_GLOBAL_SETTINGS = Object.freeze({
  musicVolume: 0.85,
  sfxVolume: 0.95,
  voiceVolume: 1.0,
  dodgeButtonScale: 1.0, // v1.2 Dodge Size Slider clamped to [0.75, 1.50]
  strictOpposingParryOnly: false,
  activeSlotIndex: 0
});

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
  if (slotIndex < 0 || slotIndex >= MAX_SAVE_SLOTS) {
    throw new RangeError(`slotIndex must be in 0..${MAX_SAVE_SLOTS - 1}, got ${slotIndex}`);
  }
  const nowIso = new Date().toISOString();
  const baseProg = createFreshPlayerProgressionState({ startingFullPotions: 1 });

  return {
    ...baseProg,
    schemaVersion: 1,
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
    godKingKills: 0,          // Kills in current OG/NG+ cycle (drives Raidriar Lv = 50 + 50*K + 50*C)
    godKingKillsTotal: 0,     // Lifetime kills across all cycles (drives "Usurper" 5x achievement)
    infinityBladeStoreUnlocked: false,
    obeliskUnlocked: false,
    soulCellsCleared: {
      kuero: false,
      gortoel: false,
      ealoseum: false
    },
    dragoorDropsClaimed: {
      kuero: false,
      gortoel: false,
      ealoseum: false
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
      magic: 10
    },
    maxHP: 600,
    superMeter: 0.0, // Persists across fights within a Bloodline!

    // Inventory & Per-Item Mastery State (Prologue starts wearing Ancestor preset)
    equipped: { ...PROLOGUE_LOADOUT },
    savedPositiveEquipped: { ...STARTER_LOADOUT },
    ownedItems: [...STARTER_OWNED_ITEMS],
    itemMastery: {
      wpn_01: { xp: 0, masteredTier: 0 },
      shd_01: { xp: 0, masteredTier: 0 },
      hlm_01: { xp: 0, masteredTier: 0 },
      arm_01: { xp: 0, masteredTier: 0 }
    },

    // Active Castle Traversal Run State
    currentNodeId: 'NODE_00',
    currentRun: {
      runSeed: 1001 + slotIndex * 97,
      visitedNodes: ['NODE_00'],
      clearedEncounterNodes: [],
      openedChests: [],
      spawnedPickupsByNode: {},
      raidriarJoinPromptSeenThisRun: false
    },

    // Update 1.3 Arena Records & Achievements
    bestSurvivorWave: 0,
    bestSurvivorGold: 0,
    multiplayerMatchesWon: 0,
    unlockedAchievements: {}
  };
}

export class SaveSystem {
  constructor(storageBackend = null) {
    this.storage = resolveStorageBackend(storageBackend);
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
      return {
        ...DEFAULT_GLOBAL_SETTINGS,
        ...parsed,
        dodgeButtonScale: Math.max(0.75, Math.min(1.50, Number(parsed.dodgeButtonScale ?? 1.0)))
      };
    } catch {
      return { ...DEFAULT_GLOBAL_SETTINGS };
    }
  }

  saveGlobalSettings(partialSettings = {}) {
    const merged = {
      ...this.loadGlobalSettings(),
      ...partialSettings
    };
    merged.musicVolume = Math.max(0, Math.min(1, Number(merged.musicVolume)));
    merged.sfxVolume = Math.max(0, Math.min(1, Number(merged.sfxVolume)));
    merged.voiceVolume = Math.max(0, Math.min(1, Number(merged.voiceVolume)));
    merged.dodgeButtonScale = Math.max(0.75, Math.min(1.50, Number(merged.dodgeButtonScale)));
    merged.activeSlotIndex = Math.max(0, Math.min(MAX_SAVE_SLOTS - 1, Math.trunc(merged.activeSlotIndex)));
    this.storage.setItem(GLOBAL_SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  }

  saveSlot(slotIndex, slotState) {
    const key = this._slotKey(slotIndex);
    const copy = structuredClone(slotState);
    copy.slotIndex = slotIndex;
    copy.updatedAt = new Date().toISOString();
    this.storage.setItem(key, JSON.stringify(copy));
    return copy;
  }

  loadSlot(slotIndex) {
    const key = this._slotKey(slotIndex);
    const raw = this.storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed;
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

  listSlots() {
    const summaries = [];
    for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
      const slot = this.loadSlot(i);
      if (!slot) {
        summaries.push({
          slotIndex: i,
          exists: false,
          slotLabel: `Empty Slot ${i + 1}`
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
          updatedAt: slot.updatedAt
        });
      }
    }
    return summaries;
  }
}
