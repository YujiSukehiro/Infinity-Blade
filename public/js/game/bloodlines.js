/**
 * Infinity Blade (2010, v1.0-v1.4) - Bloodline Loop, Negative Bloodlines, Boss Scaling,
 * Endings A/B/C, New Game+, Single-Player Survivor Arena, and 1v1 Multiplayer Match Flow.
 */

import {
  CASTLE_NODES,
  createSeededRng,
  generateBloodlinePickups,
  getAvailableOutgoingLinks,
  rollChestReward,
  tryActivateDungeonObelisk
} from '../data/castle_graph.js';
import {
  CUTSCENES,
  formatGenerationalCard,
  selectThroneConfrontationCutscene
} from '../data/dialogue_pangean.js';
import { evaluateAndUnlockAchievements } from './achievements.js';
import {
  DARK_MECH_ITEM_IDS,
  DARK_MECH_LOADOUT,
  STARTER_LOADOUT,
  STARTER_OWNED_ITEMS
} from './save_system.js';

/**
 * Canonical 6 Playable Multiplayer Arena Titan Tiers (04_enemies_and_bosses.md Sec 7.2)
 */
export const ARENA_PLAYABLE_TITANS = Object.freeze([
  { tier: 1, titanId: 'titan_09', name: 'Horned Guardian', rig: 'RIG_B_BRUTE', unlockGold: 0, attackBonus: 25, maxChainDots: 3, speedScalar: 1.00, chopElement: null },
  { tier: 2, titanId: 'titan_22', name: 'Feral Troll', rig: 'RIG_D_GIANT', unlockGold: 650, attackBonus: 35, maxChainDots: 3, speedScalar: 0.95, chopElement: 'unblockable_stomp' },
  { tier: 3, titanId: 'titan_26', name: 'Iron Golem', rig: 'RIG_E_MECH', unlockGold: 1350, attackBonus: 50, maxChainDots: 4, speedScalar: 1.00, chopElement: 'unblockable_ram' },
  { tier: 4, titanId: 'titan_02', name: 'Assassin', rig: 'RIG_A_KNIGHT', unlockGold: 2100, attackBonus: 40, maxChainDots: 4, speedScalar: 1.20, chopElement: 'shock_5' },
  { tier: 5, titanId: 'titan_04', name: 'Iron Guard', rig: 'RIG_A_KNIGHT', unlockGold: 3000, attackBonus: 50, maxChainDots: 5, speedScalar: 1.30, chopElement: 'shock_10' },
  { tier: 6, titanId: 'titan_07', name: 'The God King', rig: 'RIG_A_KNIGHT', unlockGold: 4200, attackBonus: 60, maxChainDots: 6, speedScalar: 1.40, chopElement: 'shock_15_flurry' }
]);

/**
 * Cycle 08 6-Titan Playable 1v1 Multiplayer Lobby Roster (`MP_PLAYABLE_TITANS`):
 * Keeps `titan_01` (*Hedge Knight*) first (`unlockGold: 0`) for 100% `[data-pick-titan="titan_01"]`
 * `HumanPlaytestBot` compatibility, followed by *Horned Guardian*, *Inferno Paladin*, *Brute*,
 * *The Dark Knight*, and *Iron Golem* — each spawning its authentic `.glb` + canonical `TITANS_DB` gear!
 */
export const MP_PLAYABLE_TITANS = Object.freeze([
  Object.freeze({
    tier: 1,
    titanId: 'titan_01',
    name: 'Hedge Knight',
    rig: 'RIG_A_KNIGHT',
    archetype: 'Knight',
    unlockGold: 0,
    attackBonus: 22,
    maxChainDots: 3,
    speedScalar: 1.00,
    chopElement: null,
    chopElemBonus: 0,
    unblockableFinisher: false,
  }),
  Object.freeze({
    tier: 2,
    titanId: 'titan_09',
    name: 'Horned Guardian',
    rig: 'RIG_B_BRUTE',
    archetype: 'Brute',
    unlockGold: 350,
    attackBonus: 28,
    maxChainDots: 3,
    speedScalar: 0.98,
    chopElement: null,
    chopElemBonus: 0,
    unblockableFinisher: true,
  }),
  Object.freeze({
    tier: 3,
    titanId: 'titan_11',
    name: 'Inferno Paladin',
    rig: 'RIG_B_BRUTE',
    archetype: 'Paladin',
    unlockGold: 750,
    attackBonus: 36,
    maxChainDots: 4,
    speedScalar: 1.04,
    chopElement: 'fire',
    chopElemBonus: 12,
    unblockableFinisher: false,
  }),
  Object.freeze({
    tier: 4,
    titanId: 'titan_14',
    name: 'Brute',
    rig: 'RIG_B_BRUTE',
    archetype: 'Berserker',
    unlockGold: 1250,
    attackBonus: 44,
    maxChainDots: 4,
    speedScalar: 1.02,
    chopElement: null,
    chopElemBonus: 0,
    unblockableFinisher: true,
  }),
  Object.freeze({
    tier: 5,
    titanId: 'titan_17',
    name: 'The Dark Knight',
    rig: 'RIG_A_KNIGHT',
    archetype: 'Deathless',
    unlockGold: 1850,
    attackBonus: 54,
    maxChainDots: 5,
    speedScalar: 1.24,
    chopElement: 'drain',
    chopElemBonus: 15,
    unblockableFinisher: false,
  }),
  Object.freeze({
    tier: 6,
    titanId: 'titan_26',
    name: 'Iron Golem',
    rig: 'RIG_E_MECH',
    archetype: 'Construct',
    unlockGold: 2600,
    attackBonus: 62,
    maxChainDots: 6,
    speedScalar: 1.10,
    chopElement: 'shock',
    chopElemBonus: 18,
    unblockableFinisher: true,
  }),
]);

/**
 * Initializes a fresh Castle Traversal Run at NODE_01 for the given Bloodline.
 */
export function beginCastleRun(slot, {
  goldDropTier = 'none',
  lifeDropTier = 'none',
  goldPlusTier = 'none',
  seed = null
} = {}) {
  const effectiveSeed = seed !== null
    ? seed
    : ((slot.slotIndex + 1) * 7919 + (slot.ngPlusCycle * 104729) + (slot.bloodline + 50) * 131);

  const rng = createSeededRng(effectiveSeed);
  slot.currentNodeId = 'NODE_01';
  slot.currentHP = slot.maxHP;
  slot.currentRun = {
    runSeed: effectiveSeed,
    visitedNodes: ['NODE_01'],
    clearedEncounterNodes: [],
    openedChests: [],
    raidriarJoinPromptSeenThisRun: false,
    spawnedPickupsByNode: generateBloodlinePickups({
      bloodline: slot.bloodline,
      ngPlusCycle: slot.ngPlusCycle,
      goldDropTier,
      lifeDropTier,
      goldPlusTier,
      seed: effectiveSeed
    })
  };

  const genCard = formatGenerationalCard(slot.bloodline || 1, rng);
  return {
    nodeId: 'NODE_01',
    cutscene: CUTSCENES.SCENE_02_BLOODLINE_VOW,
    generationalCard: genCard,
    unlockedAchievements: evaluateAndUnlockAchievements(slot)
  };
}

/**
 * Normal Prologue completion (player lands counter-hits on Dark Knight -> Raidriar scripted impale -> Bloodline 1).
 */
export function completePrologueNormal(slot, worldEnchantments = {}) {
  slot.prologueCompleted = true;
  slot.mode = 'OriginalGame';
  slot.bloodline = 1;
  slot.equipped = { ...STARTER_LOADOUT };
  slot.ownedItems = [...new Set([...slot.ownedItems, ...STARTER_OWNED_ITEMS])];
  slot.maxHP = 600;
  slot.currentHP = 600;
  slot.gold = 0;

  const unlocked = evaluateAndUnlockAchievements(slot, { type: 'PROLOGUE_COMPLETED' });
  const runStart = beginCastleRun(slot, worldEnchantments);
  return {
    executionCutscene: CUTSCENES.SCENE_01_EXECUTION,
    nextBloodlineIntro: runStart.cutscene,
    generationalCard: runStart.generationalCard,
    unlockedAchievements: [...unlocked, ...runStart.unlockedAchievements]
  };
}

/**
 * Secret Negative Bloodline Easter Egg Trigger (03 Sec 3.2 & 04 Sec 6.1):
 * Must happen in NODE_00 Prologue when player dies to Dark Knight WITHOUT landing counter-hits
 * and selects "Restart the Castle" -> boots into Bloodline -1 wearing loaned Dark Mech set!
 */
export function triggerNegativeBloodlineFromPrologue(slot, {
  landedCounterHitsInTutorial = 0,
  selectedRestartCastle = true
} = {}) {
  if (slot.currentNodeId !== 'NODE_00' || landedCounterHitsInTutorial > 0 || !selectedRestartCastle) {
    return completePrologueNormal(slot);
  }

  slot.savedPositiveEquipped = { ...STARTER_LOADOUT };
  slot.mode = 'NegativeBloodline';
  slot.bloodline = -1;
  slot.darkMechLoanActive = true;
  slot.equipped = { ...DARK_MECH_LOADOUT };
  // Dark Omega XOS-7 grants +50 Health (+3000 HP) atop innate 2 (+120 HP) = 3,120 HP!
  slot.maxHP = 60 * (slot.innateStats.health + slot.allocatedStats.health + 50);
  slot.currentHP = slot.maxHP;

  const runStart = beginCastleRun(slot);
  const unlocked = evaluateAndUnlockAchievements(slot);
  return {
    enteredNegativeBloodline: true,
    bloodline: slot.bloodline,
    equippedLoadout: { ...slot.equipped },
    unlockedAchievements: [...runStart.unlockedAchievements, ...unlocked]
  };
}

/**
 * Options -> "Restart Bloodline 1"
 * Resets castle position and regular Titan scaling back to Bloodline 1 while keeping
 * 100% of Character Level, Skill Points, Gold, Owned/Mastered Equipment, and Raidriar kill count!
 */
export function restartBloodlineOne(slot, worldEnchantments = {}) {
  if (slot.darkMechLoanActive) {
    slot.darkMechLoanActive = false;
    // Strip loaned Dark Mech pieces unless the player actually purchased them after unlocking BL -10
    slot.equipped = { ...(slot.savedPositiveEquipped || STARTER_LOADOUT) };
  }
  slot.mode = slot.ngPlusCycle >= 1 ? 'NewGamePlus' : 'OriginalGame';
  slot.bloodline = 1;
  return beginCastleRun(slot, worldEnchantments);
}

/**
 * Exact Mathematical Enemy & Boss Level + Stat Scaling Calculator
 * Synced 1:1 across 03_world_story_and_progression.md Sec 3.3 & 04_enemies_and_bosses.md Sec 6.
 */
export function computeNodeEncounterSpec(nodeId, slot, {
  playerMaxHP = 600,
  playerBaseSlashDmg = 14,
  phase = 1,
  rng = null
} = {}) {
  const node = CASTLE_NODES[nodeId];
  if (!node || !node.encounter) return null;

  const enc = node.encounter;
  const randomFn = rng || createSeededRng((slot.currentRun?.runSeed ?? 1) + enc.encounterIndex * 37);
  const C = Math.max(0, slot.ngPlusCycle ?? 0);
  const B = slot.bloodline ?? 1;
  const K = Math.max(0, slot.godKingKills ?? 0);

  // 1. Tutorial Prologue Dark Knight
  if (nodeId === 'NODE_00') {
    return {
      nodeId,
      titanId: 'titan_17',
      level: 20,
      maxHP: 900,
      slashDamage: 15,
      shieldDrain: 1,
      animRate: 1.0,
      isBoss: true,
      isTutorial: true,
      magicAndElementalImmune: false
    };
  }

  // 2. Raidriar, The God King (NODE_11): Level = 50 + 50*K + 50*C
  if (nodeId === 'NODE_11') {
    const effKillIdx = K + C + 1; // 1 on first kill, 2 on Lv 100, 3 on Lv 150...
    const level = 50 * effKillIdx;
    const exactHPByTier = { 1: 6500, 2: 19500, 3: 38000, 4: 62000 };
    const maxHP = exactHPByTier[effKillIdx] ?? Math.round(6500 * Math.pow(effKillIdx, 1.62));
    const slashDamage = Math.round(420 * Math.pow(effKillIdx, 1.30));
    const animRate = Math.min(1.60, 1.10 + 0.08 * effKillIdx);
    const showJoinPrompt = K === 0 && C === 0 && !slot.currentRun?.raidriarJoinPromptSeenThisRun;

    return {
      nodeId,
      titanId: 'titan_07',
      level,
      maxHP,
      slashDamage,
      chopDamage: slashDamage * 2,
      shieldDrain: 3,
      animRate,
      isBoss: true,
      magicAndElementalImmune: level >= 100,
      midFightJoinPromptAtHPFraction: showJoinPrompt ? 0.33 : null,
      preFightCutscene: selectThroneConfrontationCutscene({
        godKingKills: slot.godKingKillsTotal ?? K,
        equippedWeaponId: slot.equipped?.weapon
      })
    };
  }

  // 3. The Three Imprisoned Deathless Kings (NODE_15 Kuero, NODE_16 Gortoel, NODE_17 Ealoseum)
  if (nodeId === 'NODE_15' || nodeId === 'NODE_16' || nodeId === 'NODE_17') {
    const level = enc.baseLevelBL1 + 100 * C;
    const baseHPMap = { NODE_15: 7200, NODE_16: 24500, NODE_17: 42000 };
    const hpMult = 1 + 0.85 * C;
    return {
      nodeId,
      titanId: enc.fixedTitanId,
      soulCellKey: enc.soulCellKey,
      level,
      maxHP: Math.round(baseHPMap[nodeId] * hpMult),
      slashDamage: Math.round((18 + 5.2 * level)),
      shieldDrain: nodeId === 'NODE_15' ? 2 : 3,
      animRate: nodeId === 'NODE_15' ? 1.25 : (nodeId === 'NODE_17' ? 1.35 : 1.05),
      isBoss: true,
      guaranteedDropItemId: enc.guaranteedDropItemId,
      preFightCutscene: enc.preFightCutsceneId ? CUTSCENES[enc.preFightCutsceneId] : null,
      magicAndElementalImmune: false
    };
  }

  // 4. Rebirth Chamber (NODE_18): Phase 1 Zero Mech -> Phase 2 Zero-Heal Mirror-Stat Archarin
  if (nodeId === 'NODE_18') {
    if (phase === 2) {
      const level = 250 + 100 * C;
      return {
        nodeId,
        phase: 2,
        titanId: 'titan_08', // Archarin
        level,
        maxHP: Math.max(12000, Math.round(1.00 * playerMaxHP)),
        slashDamage: Math.max(950, Math.round(1.15 * playerBaseSlashDmg)),
        shieldDrain: 2,
        animRate: 1.38,
        isBoss: true,
        zeroHealTransition: true,
        darkElementRatio: 0.45,
        magicAndElementalImmune: false
      };
    }
    const level = 200 + 100 * C;
    return {
      nodeId,
      phase: 1,
      titanId: 'titan_28', // Zero Mech
      level,
      maxHP: Math.round(52000 * (1 + 0.80 * C)),
      slashDamage: Math.round(24 + 5.5 * level),
      shieldDrain: 3,
      animRate: 1.20,
      isBoss: true,
      nextPhaseOnDefeat: 2,
      zeroHealTransition: true,
      preFightCutscene: enc.preFightCutsceneId ? CUTSCENES[enc.preFightCutsceneId] : CUTSCENES.SCENE_08A_ZEROMECH_INTRO,
      magicAndElementalImmune: false
    };
  }

  // 5. Regular Castle Titans & NODE_10 Dark Knight Gatekeeper
  let level;
  if (B < 0) {
    // Negative Bloodlines (-1..-10): all Titans scale to Level 50+ immediately!
    level = 50 + 5 * (Math.abs(B) - 1) + enc.baseLevelBL1;
  } else {
    const jitter = (B === 1 && nodeId === 'NODE_01') ? 0 : Math.floor(randomFn() * 3);
    level = enc.baseLevelBL1 + 8 * (B - 1) + 50 * C + jitter;
  }

  let titanId = enc.fixedTitanId;
  if (!titanId && B === 1 && C === 0 && enc.fixedTitanIdBL1) {
    titanId = enc.fixedTitanIdBL1; // Horned Guardian fixed on Bloodline 1 Fight #1
  }
  if (!titanId) {
    const pool = enc.titanPool.filter((id) => id !== 'titan_16' || B >= 3 || C >= 1); // Rookbane appears BL3+
    titanId = pool[Math.floor(randomFn() * pool.length)] || enc.titanPool[0];
  }

  const isGiantOrGolem = ['titan_22', 'titan_23', 'titan_24', 'titan_26', 'titan_27'].includes(titanId);
  const hpArchetypeMult = nodeId === 'NODE_10' ? 1.45 : (isGiantOrGolem ? 1.35 : 1.0);
  const atkArchetypeMult = isGiantOrGolem ? 1.25 : 1.0;

  const maxHP = Math.round((110 + 48 * level + 0.65 * level * level) * hpArchetypeMult);
  const slashDamage = Math.round((12 + 4.2 * level + 0.04 * level * level) * atkArchetypeMult);
  const shieldDrain = Math.min(3, Math.max(1, (isGiantOrGolem ? 3 : 1) + Math.floor(Math.abs(B) / 4)));
  const animRate = Math.min(1.38, 1.00 + 0.38 * (Math.log(1 + level / 25) / Math.log(11)));

  return {
    nodeId,
    titanId,
    level,
    maxHP,
    slashDamage,
    shieldDrain,
    animRate: Number(animRate.toFixed(3)),
    isBoss: Boolean(enc.isBoss),
    magicAndElementalImmune: false
  };
}

/**
 * Advances the player along an available outgoing blue-circle path link.
 * Supports the canonical NODE_09 <-> NODE_14A -> NODE_14B -> NODE_09 Elevator Grind Loop!
 */
export function advanceToCastleNode(slot, targetNodeId) {
  const available = getAvailableOutgoingLinks(slot.currentNodeId, {
    bloodline: slot.bloodline,
    ngPlusCycle: slot.ngPlusCycle,
    visitedNodes: slot.currentRun.visitedNodes,
    obeliskUnlocked: slot.obeliskUnlocked,
    soulCellsCleared: slot.soulCellsCleared
  });

  const matchingLink = available.find((l) => l.targetNodeId === targetNodeId);
  if (!matchingLink) {
    throw new Error(`Cannot navigate from ${slot.currentNodeId} to ${targetNodeId} in current run state.`);
  }

  // If looping via Dungeon Stairwell (NODE_14B -> NODE_09), re-arm stairwell/elevator encounters for grinding!
  if (slot.currentNodeId === 'NODE_14A' && targetNodeId === 'NODE_14B') {
    slot.currentRun.clearedEncounterNodes = slot.currentRun.clearedEncounterNodes.filter(
      (id) => id !== 'NODE_14B' && id !== 'NODE_09'
    );
  }

  slot.currentNodeId = targetNodeId;
  if (!slot.currentRun.visitedNodes.includes(targetNodeId)) {
    slot.currentRun.visitedNodes.push(targetNodeId);
  }

  return {
    nodeId: targetNodeId,
    node: CASTLE_NODES[targetNodeId],
    linkUsed: matchingLink
  };
}

/**
 * Collects a spawned world pickup (Gold Bag or Health Potion) at the specified node anchor.
 */
export function collectWorldPickup(slot, nodeId, anchorId) {
  const list = slot.currentRun?.spawnedPickupsByNode?.[nodeId] || [];
  const pickup = list.find((p) => p.anchorId === anchorId);
  if (!pickup || pickup.collected) {
    return { collected: false, pickup: null };
  }
  pickup.collected = true;
  if (pickup.kind === 'gold_bag') {
    slot.gold += pickup.goldAmount;
  } else if (pickup.kind === 'potion') {
    slot.potions.full = Math.min(99, (slot.potions.full ?? 0) + 1);
  }
  return { collected: true, pickup };
}

/**
 * Opens a fixed castle chest (zero keys required in IB1!).
 * Guarded chests require the room's encounter to be cleared first.
 */
export function openCastleChest(slot, nodeId, {
  goldPlusTier = 'none',
  itemDropTier = 'none',
  unownedCandidateItemIds = [],
  rng = Math.random
} = {}) {
  const node = CASTLE_NODES[nodeId];
  if (!node || !node.chest) {
    return { opened: false, reason: 'NO_CHEST_AT_NODE' };
  }
  const chest = node.chest;
  if (slot.currentRun.openedChests.includes(chest.id)) {
    return { opened: false, reason: 'ALREADY_OPENED' };
  }
  if (
    chest.type === 'guarded_ornate' &&
    node.encounter &&
    !slot.currentRun.clearedEncounterNodes.includes(nodeId)
  ) {
    return { opened: false, reason: 'GUARD_ALIVE' };
  }

  const reward = rollChestReward({
    chestType: chest.type,
    bloodline: slot.bloodline,
    ngPlusCycle: slot.ngPlusCycle,
    goldPlusTier,
    itemDropTier,
    unownedCandidateItemIds,
    rng
  });

  slot.currentRun.openedChests.push(chest.id);
  if (reward.rewardType === 'gold') {
    slot.gold += reward.goldAmount;
  } else if (reward.rewardType === 'potion') {
    slot.potions.full = Math.min(99, (slot.potions.full ?? 0) + reward.potionsAdded);
  } else if (reward.rewardType === 'item' && reward.itemId) {
    if (!slot.ownedItems.includes(reward.itemId)) {
      slot.ownedItems.push(reward.itemId);
      slot.itemMastery[reward.itemId] = slot.itemMastery[reward.itemId] || { xp: 0, masteredTier: 0 };
    }
    if (slot.itemProgress && slot.itemProgress[reward.itemId]) {
      slot.itemProgress[reward.itemId].owned = true;
    }
  }

  return { opened: true, chestId: chest.id, reward };
}

/**
 * Taps the NODE_14A Dungeon Obelisk to insert The Infinity Blade (wpn_43).
 */
export function activateObeliskInDungeon(slot) {
  const result = tryActivateDungeonObelisk(slot.ownedItems);
  if (!result.unlocked) return { ...result, unlockedAchievements: [] };

  slot.obeliskUnlocked = true;
  const unlockedAchievements = evaluateAndUnlockAchievements(slot, { type: 'OBELISK_ACTIVATED' });
  return {
    ...result,
    cutscene: CUTSCENES.SCENE_07A_OBELISK_ACTIVATE,
    unlockedAchievements
  };
}

/**
 * Marks a regular castle or Soul Cell encounter defeated and applies guaranteed boss drops.
 */
export function recordNodeVictory(slot, nodeId) {
  if (!slot.currentRun.clearedEncounterNodes.includes(nodeId)) {
    slot.currentRun.clearedEncounterNodes.push(nodeId);
  }
  const node = CASTLE_NODES[nodeId];
  let droppedItemId = null;

  // Guarded auto-open chests on Balcony 1 & Balcony 2
  let autoChestResult = null;
  if (node?.chest?.autoOpenOnVictory && !slot.currentRun.openedChests.includes(node.chest.id)) {
    const rng = createSeededRng((slot.currentRun.runSeed ?? 1) + node.chest.chestNumber * 911);
    autoChestResult = openCastleChest(slot, nodeId, { rng });
  }

  // Soul Cell Deathless Kings (NODE_15 Kuero, NODE_16 Gortoel, NODE_17 Ealoseum)
  if (node?.encounter?.soulCellKey) {
    const key = node.encounter.soulCellKey;
    slot.soulCellsCleared[key] = true;
    if (slot.unlockFlags) {
      if (key === 'kuero') slot.unlockFlags.slainKuero = true;
      if (key === 'gortoel') slot.unlockFlags.slainGortoel = true;
      if (key === 'ealoseum') slot.unlockFlags.slainEaloseum = true;
    }
    const dropId = node.encounter.guaranteedDropItemId;
    if (dropId && !slot.dragoorDropsClaimed[key]) {
      slot.dragoorDropsClaimed[key] = true;
      if (!slot.ownedItems.includes(dropId)) {
        slot.ownedItems.push(dropId);
        slot.itemMastery[dropId] = slot.itemMastery[dropId] || { xp: 0, masteredTier: 0 };
      }
      if (slot.itemProgress && slot.itemProgress[dropId]) {
        slot.itemProgress[dropId].owned = true;
      }
      droppedItemId = dropId;
    }
  }

  const unlockedAchievements = evaluateAndUnlockAchievements(slot);
  return {
    nodeId,
    droppedItemId,
    autoChestResult,
    unlockedAchievements
  };
}

/**
 * Advances the Bloodline counter after Death or Ending A/B, preserving 100% of gear, XP, level, and gold.
 */
function advanceNextBloodlineGeneration(slot, worldEnchantments = {}) {
  slot.completedBloodlinesCount = (slot.completedBloodlinesCount ?? 0) + 1;
  if (slot.ngPlusCycle >= 1) {
    slot.ngPlusBloodlinesCompleted = (slot.ngPlusBloodlinesCompleted ?? 0) + 1;
  }

  if (slot.mode === 'NegativeBloodline' || slot.bloodline < 0) {
    slot.bloodline -= 1;
    if (slot.bloodline <= -10 && !slot.darkMechUnlocked) {
      slot.darkMechUnlocked = true;
      slot.reachedNegativeBloodline10 = true;
      if (slot.unlockFlags) slot.unlockFlags.reachedNegativeBloodline10 = true;
    }
  } else {
    slot.bloodline += 1;
  }

  slot.superMeter = 0.0;
  const runStart = beginCastleRun(slot, worldEnchantments);
  const ngAch = slot.ngPlusCycle >= 1
    ? evaluateAndUnlockAchievements(slot, { type: 'NG_PLUS_BLOODLINE_COMPLETED' })
    : [];

  return {
    newBloodline: slot.bloodline,
    generationalCard: runStart.generationalCard,
    introCutscene: runStart.cutscene,
    unlockedAchievements: [...runStart.unlockedAchievements, ...ngAch]
  };
}

/**
 * Handles player death in any castle fight or boss fight (outside NODE_00 Prologue).
 */
export function handlePlayerDeath(slot, worldEnchantments = {}) {
  const deathCutscene = slot.currentNodeId === 'NODE_11'
    ? CUTSCENES.SCENE_04C_THRONE_PLAYER_DEFEAT
    : CUTSCENES.SCENE_03_PLAYER_DEATH_MIDCASTLE;

  const transition = advanceNextBloodlineGeneration(slot, worldEnchantments);
  return {
    deathCutscene,
    ...transition
  };
}

/**
 * Resolves the NODE_11 <= 33% HP Diegetic 3D Tap Choice:
 * - 'CHOICE_JOIN_RAIDRIAR' -> Ending A ("Not In Kansas", restarts next Bloodline without incrementing K)
 * - 'CHOICE_RECLAIM_SWORD' -> Refusal cutscene & Phase 2 God King Fury
 */
export function resolveGodKingMidFightChoice(slot, choiceId, worldEnchantments = {}) {
  slot.currentRun.raidriarJoinPromptSeenThisRun = true;

  if (choiceId === 'CHOICE_JOIN_RAIDRIAR') {
    const endAch = evaluateAndUnlockAchievements(slot, { type: 'ENDING_A_JOIN_RAIDRIAR' });
    const nextGen = advanceNextBloodlineGeneration(slot, worldEnchantments);
    return {
      endingCode: 'ENDING_A',
      cutscene: CUTSCENES.SCENE_05A_ENDING_A_COMPLIANCE,
      resumesCombatPhase2: false,
      newBloodline: nextGen.newBloodline,
      unlockedAchievements: [...endAch, ...nextGen.unlockedAchievements]
    };
  }

  return {
    endingCode: null,
    cutscene: CUTSCENES.SCENE_05B_REFUSE_JOIN_PHASE_2,
    resumesCombatPhase2: true,
    unlockedAchievements: []
  };
}

/**
 * Completes Ending B (Slaying Raidriar in NODE_11):
 * - Unlocks wpn_43 (The Infinity Blade) for Store purchase at 514,900 Gold (NOT dropped free into inventory!)
 * - Checks "Waste Not, Want Not" BEFORE resetting currentRun
 * - Increments godKingKills (+50 Raidriar Level next run) and advances to Bloodline B + 1
 */
export function completeGodKingVictory(slot, worldEnchantments = {}) {
  if (!slot.currentRun.clearedEncounterNodes.includes('NODE_11')) {
    slot.currentRun.clearedEncounterNodes.push('NODE_11');
  }
  slot.godKingKills = (slot.godKingKills ?? 0) + 1;
  slot.godKingKillsTotal = (slot.godKingKillsTotal ?? 0) + 1;
  slot.infinityBladeStoreUnlocked = true;
  slot.defeatedGodKing = true;
  if (slot.unlockFlags) slot.unlockFlags.defeatedGodKing = true;

  const victoryAch = evaluateAndUnlockAchievements(slot, { type: 'ENDING_B_GOD_KING_SLAIN' });
  const nextGen = advanceNextBloodlineGeneration(slot, worldEnchantments);

  return {
    endingCode: 'ENDING_B',
    cutscene: CUTSCENES.SCENE_06_ENDING_B_USURPER,
    hologramType: 'GLOBAL_CITADEL_BEACONS',
    infinityBladeGrantedFree: false,
    infinityBladeStorePriceGold: 514900,
    nextGodKingLevel: 50 + 50 * slot.godKingKills + 50 * (slot.ngPlusCycle ?? 0),
    newBloodline: nextGen.newBloodline,
    unlockedAchievements: [...victoryAch, ...nextGen.unlockedAchievements]
  };
}

/**
 * Completes Ending C (Destroying Zero Mech + Defeating Archarin back-to-back in NODE_18):
 * Unlocks "All Good Things...", projects Planet Earth + Shattered Moon hologram,
 * and enables choosing between Continuing Current Cycle OR Starting New Game+!
 */
export function completeRebirthChamberVictory(slot) {
  if (!slot.currentRun.clearedEncounterNodes.includes('NODE_18')) {
    slot.currentRun.clearedEncounterNodes.push('NODE_18');
  }
  slot.newGamePlusEligible = true;
  slot.defeatedZeroMech = true;
  if (slot.unlockFlags) slot.unlockFlags.defeatedZeroMech = true;
  const unlockedAchievements = evaluateAndUnlockAchievements(slot, { type: 'ENDING_C_ARCHARIN_SLAIN' });

  return {
    endingCode: 'ENDING_C',
    cutscene: CUTSCENES.SCENE_08C_EARTH_MOON_HOLOGRAM,
    hologramType: 'PLANET_EARTH_AND_SHATTERED_MOON',
    choices: ['CONTINUE_CURRENT_CYCLE', 'START_NEW_GAME_PLUS'],
    unlockedAchievements
  };
}

/**
 * Post-Ending C Option 1: Continue Current Game Cycle (keep all items, gold, and Dragoor gear).
 */
export function continueCurrentCycleAfterArcharin(slot, worldEnchantments = {}) {
  return advanceNextBloodlineGeneration(slot, worldEnchantments);
}

/**
 * Post-Ending C Option 2: Start New Game+ (Cycle C -> C + 1)
 * - Wipes Gold -> 0 and Inventory -> 4-piece Starter Loadout (Steel Sword, Wooden Shield, Steel Helm, Leather Armor)
 * - Preserves 100% of Character Level, Allocated & Unspent Skill Points, and Dark Mech Store Unlock
 * - Resets statRespecCount -> 0 and Soul Cells for the new cycle, allowing every item to be re-mastered (Item^(C+1))!
 */
export function startNewGamePlus(slot) {
  if (!slot.newGamePlusEligible) {
    throw new Error('New Game+ requires defeating Zero Mech and Archarin in NODE_18 first.');
  }

  slot.ngPlusCycle = (slot.ngPlusCycle ?? 0) + 1;
  slot.mode = 'NewGamePlus';
  slot.bloodline = 1;
  slot.godKingKills = 0;
  slot.gold = 0;
  slot.potions = { small: 0, full: 1, carryCap: slot.potions?.carryCap ?? 99 };
  slot.statRespecCount = 0;
  slot.restatCount = 0;
  slot.darkMechLoanActive = false;
  slot.loanedNegativeBloodlineSet = false;

  // Reset inventory to 4-piece starter loadout while keeping historical mastery tiers for Item^(C+1) re-mastery
  slot.equipped = { ...STARTER_LOADOUT };
  slot.ownedItems = [...STARTER_OWNED_ITEMS];
  for (const itemId of Object.keys(slot.itemMastery)) {
    slot.itemMastery[itemId].xp = 0;
  }
  if (slot.itemProgress) {
    for (const [itemId, rec] of Object.entries(slot.itemProgress)) {
      rec.owned = STARTER_OWNED_ITEMS.includes(itemId);
      rec.xp = 0;
    }
  }

  // Re-seal Dungeon Obelisk & Soul Cells for the new NG+ cycle
  slot.obeliskUnlocked = false;
  slot.soulCellsCleared = { kuero: false, gortoel: false, ealoseum: false };
  slot.dragoorDropsClaimed = { kuero: false, gortoel: false, ealoseum: false };

  // Recompute MaxHP with starter gear (+8 Health from Steel Helm +2 & Leather Armor +6) + preserved allocatedStats!
  slot.maxHP = 60 * (slot.innateStats.health + slot.allocatedStats.health + 8);
  slot.currentHP = slot.maxHP;

  const runStart = beginCastleRun(slot);
  return {
    ngPlusCycle: slot.ngPlusCycle,
    bloodline: slot.bloodline,
    gold: slot.gold,
    ownedItems: [...slot.ownedItems],
    masteryTargetMultiplier: slot.ngPlusCycle + 1,
    baselineCastleTitanFloorLevel: 50 * slot.ngPlusCycle + 1,
    darkMechStoreAvailable: Boolean(slot.darkMechUnlocked),
    ngPlusStoreItemsUnlocked: ['wpn_51', 'wpn_53', 'shd_28', 'hlm_30', 'arm_08', 'rng_21', 'rng_22'].concat(
      slot.ngPlusCycle >= 2 ? ['wpn_52'] : [],
      slot.darkMechUnlocked ? DARK_MECH_ITEM_IDS : []
    ),
    generationalCard: runStart.generationalCard
  };
}

/**
 * Update 1.3 ("The Arena") - Single-Player Endless Survivor Mode Controller
 * Core Rule: Shield refills 100% between waves, but Player HP NEVER auto-regenerates!
 */
export class SurvivorArenaSession {
  constructor(slot, { seed = 2026 } = {}) {
    this.slot = slot;
    this.rng = createSeededRng(seed);
    this.wave = 1;
    this.persistentHP = slot.maxHP;
    this.maxHP = slot.maxHP;
    this.shieldHP = 19;
    this.arenaGoldEarned = 0;
    this.isGameOver = false;
  }

  getCurrentWaveSpec() {
    const W = this.wave;
    const baseStart = Math.max(1, Math.round(0.5 * (this.slot.level ?? 1)));
    let bonusSteps = 0;
    for (let k = 1; k < W; k++) {
      bonusSteps += Math.floor(k / 5);
    }
    const level = baseStart + 3 * (W - 1) + bonusSteps;
    const isMilestoneBoss = W % 5 === 0;
    const coliseum = CASTLE_NODES.ARENA_COLISEUM.encounter;
    const pool = isMilestoneBoss ? coliseum.milestoneBossPool : coliseum.titanPool;
    const titanId = pool[Math.floor(this.rng() * pool.length)];

    return {
      wave: W,
      titanId,
      level,
      isMilestoneBoss,
      maxHP: Math.round((120 + 50 * level + 0.65 * level * level) * (isMilestoneBoss ? 1.35 : 1.0)),
      slashDamage: Math.round(12 + 4.2 * level + 0.04 * level * level),
      rewardMultiplier: isMilestoneBoss ? 1.5 : 1.0
    };
  }

  completeWave({ remainingPlayerHP, maxShieldHP = 19 }) {
    if (remainingPlayerHP <= 0) {
      this.persistentHP = 0;
      this.isGameOver = true;
      return { survived: false, wavesCleared: this.wave - 1 };
    }

    const spec = this.getCurrentWaveSpec();
    const goldEarned = Math.round((45 + 26 * spec.level) * spec.rewardMultiplier);
    this.arenaGoldEarned += goldEarned;
    this.slot.gold += goldEarned;

    // Crucial IB1 Survivor Rule: HP persists EXACTLY without auto-regen; Shield refills 100%
    this.persistentHP = Math.min(this.maxHP, remainingPlayerHP);
    this.shieldHP = maxShieldHP;

    const clearedWave = this.wave;
    this.slot.bestSurvivorWave = Math.max(this.slot.bestSurvivorWave ?? 0, clearedWave);
    this.slot.bestSurvivorGold = Math.max(this.slot.bestSurvivorGold ?? 0, this.arenaGoldEarned);

    const unlockedAchievements = evaluateAndUnlockAchievements(this.slot, {
      survivorWaveCleared: clearedWave
    });

    this.wave += 1;
    return {
      survived: true,
      clearedWave,
      nextWave: this.wave,
      persistentHP: this.persistentHP,
      shieldHP: this.shieldHP,
      goldEarned,
      unlockedAchievements
    };
  }

  applyMaxHPUpgradeDelta(newMaxHP, fullHealFromArmorPurchase = false) {
    const delta = Math.max(0, newMaxHP - this.maxHP);
    this.maxHP = newMaxHP;
    if (fullHealFromArmorPurchase) {
      this.persistentHP = newMaxHP;
    } else {
      this.persistentHP = Math.min(newMaxHP, this.persistentHP + delta);
    }
    return this.persistentHP;
  }
}

/**
 * Update 1.3 ("The Arena") - 1v1 Knight vs. Titan Multiplayer Match Controller
 * Best-of-7 (First to 4 Round Wins), 15s Upgrade Shop, and Comeback Gold Balancing Formula!
 */
export class MultiplayerArenaMatch {
  constructor(slot, { playerRole = 'knight' } = {}) {
    this.slot = slot;
    this.playerRole = playerRole; // 'knight' | 'titan'
    this.round = 1;
    this.knightWins = 0;
    this.titanWins = 0;
    this.knightGold = 500;
    this.titanGold = 500;
    this.selectedTitanTier = 1;
    this.selectedTitanId = MP_PLAYABLE_TITANS[0].titanId; // 'titan_01' (Hedge Knight)
    this.unlockedTitanIds = new Set([MP_PLAYABLE_TITANS[0].titanId]);
    this._activeTitanSpec = MP_PLAYABLE_TITANS[0];
    this.shopDurationSec = 15;
    this.stabCirclesEnabled = false; // Disabled in IB1 Multiplayer for fairness
    this.matchWinner = null;
  }

  getPlayableTitans() {
    return MP_PLAYABLE_TITANS;
  }

  getActivePlayableTitanSpec() {
    return (
      this._activeTitanSpec ||
      MP_PLAYABLE_TITANS.find((t) => t.titanId === this.selectedTitanId) ||
      ARENA_PLAYABLE_TITANS.find((t) => t.tier === this.selectedTitanTier) ||
      MP_PLAYABLE_TITANS[0]
    );
  }

  selectPlayableTitan(titanId) {
    const target =
      MP_PLAYABLE_TITANS.find((t) => t.titanId === titanId) ||
      ARENA_PLAYABLE_TITANS.find((t) => t.titanId === titanId);
    if (!target) {
      return { unlocked: false, selected: false, reason: 'UNKNOWN_TITAN' };
    }
    if (this.unlockedTitanIds.has(target.titanId) || target.unlockGold === 0) {
      this.unlockedTitanIds.add(target.titanId);
      this.selectedTitanId = target.titanId;
      this.selectedTitanTier = target.tier;
      this._activeTitanSpec = target;
      return { unlocked: true, selected: true, titanSpec: target, remainingTitanGold: this.titanGold };
    }
    if (this.titanGold < target.unlockGold) {
      return { unlocked: false, selected: false, reason: 'INSUFFICIENT_GOLD' };
    }
    this.titanGold -= target.unlockGold;
    this.unlockedTitanIds.add(target.titanId);
    this.selectedTitanId = target.titanId;
    this.selectedTitanTier = target.tier;
    this._activeTitanSpec = target;
    return { unlocked: true, selected: true, titanSpec: target, remainingTitanGold: this.titanGold };
  }

  unlockTitanTier(tierNumber) {
    const target = ARENA_PLAYABLE_TITANS.find((t) => t.tier === tierNumber);
    if (!target) throw new Error(`Unknown playable Titan tier: ${tierNumber}`);
    if (this.titanGold < target.unlockGold) {
      return { unlocked: false, reason: 'INSUFFICIENT_GOLD' };
    }
    this.titanGold -= target.unlockGold;
    this.selectedTitanTier = tierNumber;
    this.selectedTitanId = target.titanId;
    this.unlockedTitanIds.add(target.titanId);
    this._activeTitanSpec = target;
    return { unlocked: true, titanSpec: target, remainingTitanGold: this.titanGold };
  }

  /**
   * Resolves Round R ('knight' or 'titan' win):
   * Comeback Mechanic: Round LOSER receives ~25% MORE Gold than Round WINNER!
   */
  recordRoundResult(winnerRole) {
    if (this.matchWinner) {
      return { matchOver: true, matchWinner: this.matchWinner };
    }
    const R = this.round;
    const winnerPayout = 400 + 350 * R;
    const loserPayout = 500 + 440 * R;

    if (winnerRole === 'knight') {
      this.knightWins += 1;
      this.knightGold += winnerPayout;
      this.titanGold += loserPayout;
    } else {
      this.titanWins += 1;
      this.titanGold += winnerPayout;
      this.knightGold += loserPayout;
    }

    let unlockedAchievements = [];
    if (this.knightWins >= 4 || this.titanWins >= 4) {
      this.matchWinner = this.knightWins >= 4 ? 'knight' : 'titan';
      if (this.matchWinner === this.playerRole && this.slot) {
        this.slot.multiplayerMatchesWon = (this.slot.multiplayerMatchesWon ?? 0) + 1;
        unlockedAchievements = evaluateAndUnlockAchievements(this.slot, {
          type: 'ARENA_PVP_MATCH_WON'
        });
      }
    } else {
      this.round += 1;
    }

    return {
      roundResolved: R,
      winnerRole,
      winnerPayout,
      loserPayout,
      knightWins: this.knightWins,
      titanWins: this.titanWins,
      matchOver: Boolean(this.matchWinner),
      matchWinner: this.matchWinner,
      nextRound: this.matchWinner ? null : this.round,
      unlockedAchievements
    };
  }
}
