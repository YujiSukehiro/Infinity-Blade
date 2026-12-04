/**
 * Ebbsworn - Ebb Loop, Spring Tides, Boss Scaling,
 * Endings A/B/C, New Game+, Single-Player Survivor Arena, and 1v1 Multiplayer Match Flow.
 */

import {
  CASTLE_NODES,
  createSeededRng,
  generateEbbPickups,
  getAvailableOutgoingLinks,
  rollChestReward,
  tryActivateDungeonTideDoor
} from '../data/castle_graph.js';
import {
  CUTSCENES,
  formatGenerationalCard,
  selectThroneConfrontationCutscene
} from '../data/dialogue_skerrant.js';
import { evaluateAndUnlockAchievements } from './achievements.js';
import {
  DROWNED_BELLMAN_ITEM_IDS,
  DROWNED_BELLMAN_LOADOUT,
  STARTER_LOADOUT,
  STARTER_OWNED_ITEMS
} from './save_system.js';

/**
 * Canonical 6 Playable Multiplayer Arena Wrecker Tiers (04_enemies_and_bosses.md Sec 7.2)
 */
export const ARENA_PLAYABLE_FOES = Object.freeze([
  { tier: 1, foeId: 'foe_09', name: 'Figurehead-Bearer', rig: 'RIG_B_BRUTE', unlockGold: 0, attackBonus: 25, maxChainDots: 3, speedScalar: 1.00, chopElement: null },
  { tier: 2, foeId: 'foe_22', name: 'Tide-Ox', rig: 'RIG_D_GIANT', unlockGold: 650, attackBonus: 35, maxChainDots: 3, speedScalar: 0.95, chopElement: 'unblockable_stomp' },
  { tier: 3, foeId: 'foe_26', name: 'Lamp-Engine', rig: 'RIG_E_MECH', unlockGold: 1350, attackBonus: 50, maxChainDots: 4, speedScalar: 1.00, chopElement: 'unblockable_ram' },
  { tier: 4, foeId: 'foe_02', name: 'Assassin', rig: 'RIG_A_KNIGHT', unlockGold: 2100, attackBonus: 40, maxChainDots: 4, speedScalar: 1.20, chopElement: 'shock_5' },
  { tier: 5, foeId: 'foe_04', name: 'Iron Guard', rig: 'RIG_A_KNIGHT', unlockGold: 3000, attackBonus: 50, maxChainDots: 5, speedScalar: 1.30, chopElement: 'shock_10' },
  { tier: 6, foeId: 'foe_07', name: 'The Keeper', rig: 'RIG_A_KNIGHT', unlockGold: 4200, attackBonus: 60, maxChainDots: 6, speedScalar: 1.40, chopElement: 'shock_15_flurry' }
]);

/**
 * Cycle 08 6-Foe Playable 1v1 Multiplayer Lobby Roster (`MP_PLAYABLE_FOES`):
 * Keeps `foe_01` (*Shingle-Picker*) first (`unlockGold: 0`) for 100% `[data-pick-foe="foe_01"]`
 * `HumanPlaytestBot` compatibility, followed by *Figurehead-Bearer*, *Flare Brute*, *Brute*,
 * *the Shingle Reeve*, and *Lamp-Engine* — each spawning its authentic `.glb` + canonical `FOES_DB` gear!
 */
export const MP_PLAYABLE_FOES = Object.freeze([
  Object.freeze({
    tier: 1,
    foeId: 'foe_01',
    name: 'Shingle-Picker',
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
    foeId: 'foe_09',
    name: 'Figurehead-Bearer',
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
    foeId: 'foe_11',
    name: 'Flare Brute',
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
    foeId: 'foe_14',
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
    foeId: 'foe_17',
    name: 'Brannoch Tole, the Shingle Reeve',
    rig: 'RIG_A_KNIGHT',
    archetype: 'Lamp Court',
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
    foeId: 'foe_26',
    name: 'Lamp-Engine',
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
 * Initializes a fresh Stack Traversal Run at NODE_01 for the given Ebb.
 */
export function beginCastleRun(slot, {
  goldDropTier = 'none',
  lifeDropTier = 'none',
  goldPlusTier = 'none',
  seed = null
} = {}) {
  const effectiveSeed = seed !== null
    ? seed
    : ((slot.slotIndex + 1) * 7919 + (slot.ngPlusCycle * 104729) + (slot.ebb + 50) * 131);

  const rng = createSeededRng(effectiveSeed);
  slot.currentNodeId = 'NODE_01';
  slot.currentHP = slot.maxHP;
  slot.currentRun = {
    runSeed: effectiveSeed,
    visitedNodes: ['NODE_01'],
    clearedEncounterNodes: [],
    openedChests: [],
    lensChoiceSeenThisRun: false,
    spawnedPickupsByNode: generateEbbPickups({
      ebb: slot.ebb,
      ngPlusCycle: slot.ngPlusCycle,
      goldDropTier,
      lifeDropTier,
      goldPlusTier,
      seed: effectiveSeed
    })
  };

  const genCard = formatGenerationalCard(slot.ebb || 1, rng);
  return {
    nodeId: 'NODE_01',
    cutscene: CUTSCENES.SCENE_02_FIRST_EBB,
    generationalCard: genCard,
    unlockedAchievements: evaluateAndUnlockAchievements(slot)
  };
}

/**
 * Normal Prologue completion (player lands counter-hits on Shingle Reeve -> the Keeper scripted impale -> Ebb 1).
 */
export function completePrologueNormal(slot, worldEnchantments = {}) {
  slot.prologueCompleted = true;
  slot.mode = 'OriginalGame';
  slot.ebb = 1;
  slot.equipped = { ...STARTER_LOADOUT };
  slot.ownedItems = [...new Set([...slot.ownedItems, ...STARTER_OWNED_ITEMS])];
  slot.maxHP = 600;
  slot.currentHP = 600;
  slot.gold = 0;

  const unlocked = evaluateAndUnlockAchievements(slot, { type: 'PROLOGUE_COMPLETED' });
  const runStart = beginCastleRun(slot, worldEnchantments);
  return {
    executionCutscene: CUTSCENES.SCENE_01B_BOARDING,
    nextEbbIntro: runStart.cutscene,
    generationalCard: runStart.generationalCard,
    unlockedAchievements: [...unlocked, ...runStart.unlockedAchievements]
  };
}

/**
 * Secret Spring Tide Easter Egg Trigger (03 Sec 3.2 & 04 Sec 6.1):
 * Must happen in NODE_00 Prologue when player dies to Shingle Reeve WITHOUT landing counter-hits
 * and selects "Restart the Climb" -> boots into Ebb -1 wearing loaned Drowned Bellman set!
 */
export function triggerSpringTideFromPrologue(slot, {
  landedCounterHitsInTutorial = 0,
  selectedRestartCastle = true
} = {}) {
  if (slot.currentNodeId !== 'NODE_00' || landedCounterHitsInTutorial > 0 || !selectedRestartCastle) {
    return completePrologueNormal(slot);
  }

  slot.savedPositiveEquipped = { ...STARTER_LOADOUT };
  slot.mode = 'SpringTide';
  slot.ebb = -1;
  slot.drownedBellmanLoanActive = true;
  slot.equipped = { ...DROWNED_BELLMAN_LOADOUT };
  // Drowned Fathom Dress grants +50 Health (+3000 HP) atop innate 2 (+120 HP) = 3,120 HP!
  slot.maxHP = 60 * (slot.innateStats.health + slot.allocatedStats.health + 50);
  slot.currentHP = slot.maxHP;

  const runStart = beginCastleRun(slot);
  const unlocked = evaluateAndUnlockAchievements(slot);
  return {
    enteredSpringTide: true,
    ebb: slot.ebb,
    equippedLoadout: { ...slot.equipped },
    unlockedAchievements: [...runStart.unlockedAchievements, ...unlocked]
  };
}

/**
 * Options -> "Restart at Ebb 1"
 * Resets castle position and regular Wrecker scaling back to Ebb 1 while keeping
 * 100% of Character Level, Skill Points, Gold, Owned/Mastered Equipment, and the Keeper kill count!
 */
export function restartEbbOne(slot, worldEnchantments = {}) {
  if (slot.drownedBellmanLoanActive) {
    slot.drownedBellmanLoanActive = false;
    // Strip loaned Drowned Bellman pieces unless the player actually purchased them after unlocking BL -10
    slot.equipped = { ...(slot.savedPositiveEquipped || STARTER_LOADOUT) };
  }
  slot.mode = slot.ngPlusCycle >= 1 ? 'NewGamePlus' : 'OriginalGame';
  slot.ebb = 1;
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
  const B = slot.ebb ?? 1;
  const K = Math.max(0, slot.keeperKills ?? 0);

  // 1. Tutorial Prologue Shingle Reeve
  if (nodeId === 'NODE_00') {
    return {
      nodeId,
      foeId: 'foe_17',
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

  // 2. The Keeper of the False Light (NODE_11): Level = 50 + 50*K + 50*C
  if (nodeId === 'NODE_11') {
    const effKillIdx = K + C + 1; // 1 on first kill, 2 on Lv 100, 3 on Lv 150...
    const level = 50 * effKillIdx;
    const exactHPByTier = { 1: 6500, 2: 19500, 3: 38000, 4: 62000 };
    const maxHP = exactHPByTier[effKillIdx] ?? Math.round(6500 * Math.pow(effKillIdx, 1.62));
    const slashDamage = Math.round(420 * Math.pow(effKillIdx, 1.30));
    const animRate = Math.min(1.60, 1.10 + 0.08 * effKillIdx);
    const showLensPrompt = K === 0 && C === 0 && !slot.currentRun?.lensChoiceSeenThisRun;

    return {
      nodeId,
      foeId: 'foe_07',
      level,
      maxHP,
      slashDamage,
      chopDamage: slashDamage * 2,
      shieldDrain: 3,
      animRate,
      isBoss: true,
      magicAndElementalImmune: level >= 100,
      midFightLensChoiceAtHPFraction: showLensPrompt ? 0.33 : null,
      preFightCutscene: selectThroneConfrontationCutscene({
        keeperKills: slot.keeperKillsTotal ?? K,
        equippedWeaponId: slot.equipped?.weapon
      })
    };
  }

  // 3. The Three Imprisoned Lamp Court Kings (NODE_15 the Tallywife, NODE_16 the Windlass, NODE_17 the Briner)
  if (nodeId === 'NODE_15' || nodeId === 'NODE_16' || nodeId === 'NODE_17') {
    const level = enc.baseLevelBL1 + 100 * C;
    const baseHPMap = { NODE_15: 7200, NODE_16: 24500, NODE_17: 42000 };
    const hpMult = 1 + 0.85 * C;
    return {
      nodeId,
      foeId: enc.fixedFoeId,
      throatVaultKey: enc.throatVaultKey,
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

  // 4. Root (NODE_18): Phase 1 Bellman -> Phase 2 Zero-Heal Mirror-Stat the Cantor
  if (nodeId === 'NODE_18') {
    if (phase === 2) {
      const level = 250 + 100 * C;
      return {
        nodeId,
        phase: 2,
        foeId: 'foe_08', // the Cantor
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
      foeId: 'foe_28', // Bellman
      level,
      maxHP: Math.round(52000 * (1 + 0.80 * C)),
      slashDamage: Math.round(24 + 5.5 * level),
      shieldDrain: 3,
      animRate: 1.20,
      isBoss: true,
      nextPhaseOnDefeat: 2,
      zeroHealTransition: true,
      preFightCutscene: enc.preFightCutsceneId ? CUTSCENES[enc.preFightCutsceneId] : CUTSCENES.SCENE_08A_BELLMAN,
      magicAndElementalImmune: false
    };
  }

  // 5. Regular Stack Wreckers & NODE_10 Shingle Reeve Gatekeeper
  let level;
  if (B < 0) {
    // Spring Tides (-1..-10): all Wreckers scale to Level 50+ immediately!
    level = 50 + 5 * (Math.abs(B) - 1) + enc.baseLevelBL1;
  } else {
    const jitter = (B === 1 && nodeId === 'NODE_01') ? 0 : Math.floor(randomFn() * 3);
    level = enc.baseLevelBL1 + 8 * (B - 1) + 50 * C + jitter;
  }

  let foeId = enc.fixedFoeId;
  if (!foeId && B === 1 && C === 0 && enc.fixedFoeIdBL1) {
    foeId = enc.fixedFoeIdBL1; // Figurehead-Bearer fixed on Ebb 1 Fight #1
  }
  // Early-climb onboarding (data: castle_graph `encounter.firstEbbTuning`, Ebb 1 / no Next Moon only).
  const tuning = B === 1 && C === 0 && K === 0 ? enc.firstEbbTuning || null : null;
  if (!foeId) {
    const excluded = new Set(tuning?.excludeFoeIds || []);
    let pool = enc.foePool.filter((id) => id !== 'foe_16' || B >= 3 || C >= 1); // Hatchwarden appears BL3+
    if (pool.some((id) => !excluded.has(id))) pool = pool.filter((id) => !excluded.has(id));
    foeId = pool[Math.floor(randomFn() * pool.length)] || enc.foePool[0];
  }

  const isGiantOrGolem = ['foe_22', 'foe_23', 'foe_24', 'foe_26', 'foe_27'].includes(foeId);
  const hpArchetypeMult = nodeId === 'NODE_10' ? 1.45 : (isGiantOrGolem ? 1.35 : 1.0);
  const atkArchetypeMult = isGiantOrGolem ? 1.25 : 1.0;

  const maxHP = Math.round((110 + 48 * level + 0.65 * level * level) * hpArchetypeMult);
  const slashDamage = Math.round((12 + 4.2 * level + 0.04 * level * level) * atkArchetypeMult);
  const shieldDrain = Math.min(3, Math.max(1, (isGiantOrGolem ? 3 : 1) + Math.floor(Math.abs(B) / 4)));
  const animRate = Math.min(1.38, 1.00 + 0.38 * (Math.log(1 + level / 25) / Math.log(11)));

  const hpScale = tuning?.hpScale ?? 1;
  const damageScale = tuning?.damageScale ?? 1;
  const animRateScale = tuning?.animRateScale ?? 1;

  return {
    nodeId,
    foeId,
    level,
    maxHP: Math.max(1, Math.round(maxHP * hpScale)),
    slashDamage: Math.max(1, Math.round(slashDamage * damageScale)),
    shieldDrain,
    animRate: Number((animRate * animRateScale).toFixed(3)),
    isBoss: Boolean(enc.isBoss),
    firstEbbTuned: Boolean(tuning),
    magicAndElementalImmune: false
  };
}

/**
 * Advances the player along an available outgoing blue-circle path link.
 * Supports the canonical NODE_09 <-> NODE_14A -> NODE_14B -> NODE_09 Elevator Grind Loop!
 */
export function advanceToCastleNode(slot, targetNodeId) {
  const available = getAvailableOutgoingLinks(slot.currentNodeId, {
    ebb: slot.ebb,
    ngPlusCycle: slot.ngPlusCycle,
    visitedNodes: slot.currentRun.visitedNodes,
    tideDoorOpen: slot.tideDoorOpen,
    throatBossesCleared: slot.throatBossesCleared
  });

  const matchingLink = available.find((l) => l.targetNodeId === targetNodeId);
  if (!matchingLink) {
    throw new Error(`Cannot navigate from ${slot.currentNodeId} to ${targetNodeId} in current run state.`);
  }

  // If looping via Throat Stairwell (NODE_14B -> NODE_09), re-arm stairwell/elevator encounters for grinding!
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
 * Opens a fixed castle chest (zero keys required in Ebbsworn!).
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
    ebb: slot.ebb,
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
 * Taps the NODE_14A Throat Tide Door to insert Dead Reckoning (wpn_43).
 */
export function activateTideDoorInDungeon(slot) {
  const result = tryActivateDungeonTideDoor(slot.ownedItems);
  if (!result.unlocked) return { ...result, unlockedAchievements: [] };

  slot.tideDoorOpen = true;
  const unlockedAchievements = evaluateAndUnlockAchievements(slot, { type: 'TIDE_DOOR_ACTIVATED' });
  return {
    ...result,
    cutscene: CUTSCENES.SCENE_07A_TIDE_DOOR,
    unlockedAchievements
  };
}

/**
 * Marks a regular castle or Throat vault encounter defeated and applies guaranteed boss drops.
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

  // Throat vault Lamp Court Kings (NODE_15 the Tallywife, NODE_16 the Windlass, NODE_17 the Briner)
  if (node?.encounter?.throatVaultKey) {
    const key = node.encounter.throatVaultKey;
    slot.throatBossesCleared[key] = true;
    if (slot.unlockFlags) {
      if (key === 'tallywife') slot.unlockFlags.slainTallywife = true;
      if (key === 'windlass') slot.unlockFlags.slainWindlass = true;
      if (key === 'briner') slot.unlockFlags.slainBriner = true;
    }
    const dropId = node.encounter.guaranteedDropItemId;
    if (dropId && !slot.leviathanDropsClaimed[key]) {
      slot.leviathanDropsClaimed[key] = true;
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
 * Advances the Ebb counter after Death or Ending: Tend / Ending: Break, preserving 100% of gear, XP, level, and gold.
 */
function advanceNextEbbGeneration(slot, worldEnchantments = {}) {
  slot.completedEbbsCount = (slot.completedEbbsCount ?? 0) + 1;
  if (slot.ngPlusCycle >= 1) {
    slot.ngPlusEbbsCompleted = (slot.ngPlusEbbsCompleted ?? 0) + 1;
  }

  if (slot.mode === 'SpringTide' || slot.ebb < 0) {
    slot.ebb -= 1;
    if (slot.ebb <= -10 && !slot.drownedBellmanUnlocked) {
      slot.drownedBellmanUnlocked = true;
      slot.reachedSpringTide10 = true;
      if (slot.unlockFlags) slot.unlockFlags.reachedSpringTide10 = true;
    }
  } else {
    slot.ebb += 1;
  }

  slot.superMeter = 0.0;
  const runStart = beginCastleRun(slot, worldEnchantments);
  const ngAch = slot.ngPlusCycle >= 1
    ? evaluateAndUnlockAchievements(slot, { type: 'NG_PLUS_EBB_COMPLETED' })
    : [];

  return {
    newEbb: slot.ebb,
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
    ? CUTSCENES.SCENE_04C_BLEACHED
    : CUTSCENES.SCENE_03_THE_FLOOD;

  const transition = advanceNextEbbGeneration(slot, worldEnchantments);
  return {
    deathCutscene,
    ...transition
  };
}

/**
 * Resolves the NODE_11 <= 33% HP Diegetic 3D Tap Choice:
 * - 'CHOICE_TEND_LIGHT' -> Ending: Tend ("Off the Chart", restarts next Ebb without incrementing K)
 * - 'CHOICE_BREAK_LENS' -> Refusal cutscene & Phase 2 Keeper Fury
 */
export function resolveKeeperMidFightChoice(slot, choiceId, worldEnchantments = {}) {
  slot.currentRun.lensChoiceSeenThisRun = true;

  if (choiceId === 'CHOICE_TEND_LIGHT') {
    const endAch = evaluateAndUnlockAchievements(slot, { type: 'ENDING_TEND_CROWN_LIFTED' });
    const nextGen = advanceNextEbbGeneration(slot, worldEnchantments);
    return {
      endingCode: 'ENDING_TEND',
      cutscene: CUTSCENES.SCENE_05A_ENDING_TEND,
      resumesCombatPhase2: false,
      newEbb: nextGen.newEbb,
      unlockedAchievements: [...endAch, ...nextGen.unlockedAchievements]
    };
  }

  return {
    endingCode: null,
    cutscene: CUTSCENES.SCENE_05B_BREAK_PHASE_2,
    resumesCombatPhase2: true,
    unlockedAchievements: []
  };
}

/**
 * Completes Ending: Break (Slaying the Keeper in NODE_11):
 * - Unlocks wpn_43 (Dead Reckoning) for Store purchase at 514,900 Gold (NOT dropped free into inventory!)
 * - Checks "Waste Not, Want Not" BEFORE resetting currentRun
 * - Increments keeperKills (+50 the Keeper Level next run) and advances to Ebb B + 1
 */
export function completeKeeperVictory(slot, worldEnchantments = {}) {
  if (!slot.currentRun.clearedEncounterNodes.includes('NODE_11')) {
    slot.currentRun.clearedEncounterNodes.push('NODE_11');
  }
  slot.keeperKills = (slot.keeperKills ?? 0) + 1;
  slot.keeperKillsTotal = (slot.keeperKillsTotal ?? 0) + 1;
  slot.relicStoreUnlocked = true;
  slot.defeatedKeeper = true;
  if (slot.unlockFlags) slot.unlockFlags.defeatedKeeper = true;

  const victoryAch = evaluateAndUnlockAchievements(slot, { type: 'ENDING_BREAK_LENS_BROKEN' });
  const nextGen = advanceNextEbbGeneration(slot, worldEnchantments);

  return {
    endingCode: 'ENDING_BREAK',
    cutscene: CUTSCENES.SCENE_06_ENDING_BREAK,
    hologramType: 'LIGHT_THROUGH_FLOORBOARDS',
    relicGrantedFree: false,
    relicStorePriceGold: 514900,
    nextKeeperLevel: 50 + 50 * slot.keeperKills + 50 * (slot.ngPlusCycle ?? 0),
    newEbb: nextGen.newEbb,
    unlockedAchievements: [...victoryAch, ...nextGen.unlockedAchievements]
  };
}

/**
 * Completes Ending: The Root (Destroying Bellman + Defeating the Cantor back-to-back in NODE_18):
 * Unlocks "All Good Things...", projects Planet far coast light hologram,
 * and enables choosing between Continuing Current Cycle OR Starting New Game+!
 */
export function completeRootVaultVictory(slot) {
  if (!slot.currentRun.clearedEncounterNodes.includes('NODE_18')) {
    slot.currentRun.clearedEncounterNodes.push('NODE_18');
  }
  slot.newGamePlusEligible = true;
  slot.defeatedBellman = true;
  if (slot.unlockFlags) slot.unlockFlags.defeatedBellman = true;
  const unlockedAchievements = evaluateAndUnlockAchievements(slot, { type: 'ENDING_ROOT_STALK_CUT' });

  return {
    endingCode: 'ENDING_ROOT',
    cutscene: CUTSCENES.SCENE_08C_DAWN_CAUSEWAY,
    hologramType: 'ANOTHER_LIGHT_UP_THE_COAST',
    choices: ['CONTINUE_CURRENT_CYCLE', 'START_NEW_GAME_PLUS'],
    unlockedAchievements
  };
}

/**
 * Post-Ending: The Root Option 1: Continue Current Game Cycle (keep all items, gold, and Leviathan gear).
 */
export function continueCurrentCycleAfterCantor(slot, worldEnchantments = {}) {
  return advanceNextEbbGeneration(slot, worldEnchantments);
}

/**
 * Post-Ending: The Root Option 2: Start New Game+ (Cycle C -> C + 1)
 * - Wipes Gold -> 0 and Inventory -> 4-piece Starter Loadout (Ship's Cutlass, Hatch Cover, Watch Cap, Oilskin Rig)
 * - Preserves 100% of Character Level, Allocated & Unspent Skill Points, and Drowned Bellman Store Unlock
 * - Resets statRespecCount -> 0 and Throat vaults for the new cycle, allowing every item to be re-mastered (Item^(C+1))!
 */
export function startNewGamePlus(slot) {
  if (!slot.newGamePlusEligible) {
    throw new Error('Next Moon requires defeating the Bellman and the Cantor in NODE_18 first.');
  }

  slot.ngPlusCycle = (slot.ngPlusCycle ?? 0) + 1;
  slot.mode = 'NewGamePlus';
  slot.ebb = 1;
  slot.keeperKills = 0;
  slot.gold = 0;
  slot.potions = { small: 0, full: 1, carryCap: slot.potions?.carryCap ?? 99 };
  slot.statRespecCount = 0;
  slot.restatCount = 0;
  slot.drownedBellmanLoanActive = false;
  slot.loanedSpringTideSet = false;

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

  // Re-seal Throat Tide Door & Throat vaults for the new NG+ cycle
  slot.tideDoorOpen = false;
  slot.throatBossesCleared = { tallywife: false, windlass: false, briner: false };
  slot.leviathanDropsClaimed = { tallywife: false, windlass: false, briner: false };

  // Recompute MaxHP with starter gear (+8 Health from Watch Cap +2 & Oilskin Rig +6) + preserved allocatedStats!
  slot.maxHP = 60 * (slot.innateStats.health + slot.allocatedStats.health + 8);
  slot.currentHP = slot.maxHP;

  const runStart = beginCastleRun(slot);
  return {
    ngPlusCycle: slot.ngPlusCycle,
    ebb: slot.ebb,
    gold: slot.gold,
    ownedItems: [...slot.ownedItems],
    masteryTargetMultiplier: slot.ngPlusCycle + 1,
    baselineCastleFoeFloorLevel: 50 * slot.ngPlusCycle + 1,
    drownedBellmanStoreAvailable: Boolean(slot.drownedBellmanUnlocked),
    ngPlusStoreItemsUnlocked: ['wpn_51', 'wpn_53', 'shd_28', 'hlm_30', 'arm_08', 'rng_21', 'rng_22'].concat(
      slot.ngPlusCycle >= 2 ? ['wpn_52'] : [],
      slot.drownedBellmanUnlocked ? DROWNED_BELLMAN_ITEM_IDS : []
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
    const dry_dock = CASTLE_NODES.ARENA_DRY_DOCK.encounter;
    const pool = isMilestoneBoss ? dry_dock.milestoneBossPool : dry_dock.foePool;
    const foeId = pool[Math.floor(this.rng() * pool.length)];

    return {
      wave: W,
      foeId,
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

    // Crucial Ebbsworn Survivor Rule: HP persists EXACTLY without auto-regen; Shield refills 100%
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
 * Update 1.3 ("The Arena") - 1v1 Knight vs. Wrecker Multiplayer Match Controller
 * Best-of-7 (First to 4 Round Wins), 15s Upgrade Shop, and Comeback Gold Balancing Formula!
 */
export class MultiplayerArenaMatch {
  constructor(slot, { playerRole = 'knight' } = {}) {
    this.slot = slot;
    this.playerRole = playerRole; // 'knight' | 'foe'
    this.round = 1;
    this.knightWins = 0;
    this.foeWins = 0;
    this.knightGold = 500;
    this.foeGold = 500;
    this.selectedFoeTier = 1;
    this.selectedFoeId = MP_PLAYABLE_FOES[0].foeId; // 'foe_01' (Shingle-Picker)
    this.unlockedFoeIds = new Set([MP_PLAYABLE_FOES[0].foeId]);
    this._activeFoeSpec = MP_PLAYABLE_FOES[0];
    this.shopDurationSec = 15;
    this.stabCirclesEnabled = false; // Disabled in Ebbsworn Multiplayer for fairness
    this.matchWinner = null;
  }

  getPlayableFoes() {
    return MP_PLAYABLE_FOES;
  }

  getActivePlayableFoeSpec() {
    return (
      this._activeFoeSpec ||
      MP_PLAYABLE_FOES.find((t) => t.foeId === this.selectedFoeId) ||
      ARENA_PLAYABLE_FOES.find((t) => t.tier === this.selectedFoeTier) ||
      MP_PLAYABLE_FOES[0]
    );
  }

  selectPlayableFoe(foeId) {
    const target =
      MP_PLAYABLE_FOES.find((t) => t.foeId === foeId) ||
      ARENA_PLAYABLE_FOES.find((t) => t.foeId === foeId);
    if (!target) {
      return { unlocked: false, selected: false, reason: 'UNKNOWN_FOE' };
    }
    if (this.unlockedFoeIds.has(target.foeId) || target.unlockGold === 0) {
      this.unlockedFoeIds.add(target.foeId);
      this.selectedFoeId = target.foeId;
      this.selectedFoeTier = target.tier;
      this._activeFoeSpec = target;
      return { unlocked: true, selected: true, foeSpec: target, remainingFoeGold: this.foeGold };
    }
    if (this.foeGold < target.unlockGold) {
      return { unlocked: false, selected: false, reason: 'INSUFFICIENT_GOLD' };
    }
    this.foeGold -= target.unlockGold;
    this.unlockedFoeIds.add(target.foeId);
    this.selectedFoeId = target.foeId;
    this.selectedFoeTier = target.tier;
    this._activeFoeSpec = target;
    return { unlocked: true, selected: true, foeSpec: target, remainingFoeGold: this.foeGold };
  }

  unlockFoeTier(tierNumber) {
    const target = ARENA_PLAYABLE_FOES.find((t) => t.tier === tierNumber);
    if (!target) throw new Error(`Unknown playable Wrecker tier: ${tierNumber}`);
    if (this.foeGold < target.unlockGold) {
      return { unlocked: false, reason: 'INSUFFICIENT_GOLD' };
    }
    this.foeGold -= target.unlockGold;
    this.selectedFoeTier = tierNumber;
    this.selectedFoeId = target.foeId;
    this.unlockedFoeIds.add(target.foeId);
    this._activeFoeSpec = target;
    return { unlocked: true, foeSpec: target, remainingFoeGold: this.foeGold };
  }

  /**
   * Resolves Round R ('knight' or 'foe' win):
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
      this.foeGold += loserPayout;
    } else {
      this.foeWins += 1;
      this.foeGold += winnerPayout;
      this.knightGold += loserPayout;
    }

    let unlockedAchievements = [];
    if (this.knightWins >= 4 || this.foeWins >= 4) {
      this.matchWinner = this.knightWins >= 4 ? 'knight' : 'foe';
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
      foeWins: this.foeWins,
      matchOver: Boolean(this.matchWinner),
      matchWinner: this.matchWinner,
      nextRound: this.matchWinner ? null : this.round,
      unlockedAchievements
    };
  }
}
