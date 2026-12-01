/**
 * Infinity Blade (2010, v1.0–v1.4) — Castle Exploration Pickups, Wooden vs Ornate Skeleton-Key
 * Reliquary Chests & Branching Route Metadata Controller (`public/js/world/exploration_controller.js`)
 *
 * Responsibilities:
 *  1. Audits 100% of interactive pickups (31 Gold Bag / Health Potion / Key anchors + NODE_14A Obelisk),
 *     10 fixed chests (4 free Wooden + 6 Skeleton-Key Ornate Deathless Reliquaries), and 28 branching
 *     routes across all 22 Castle, Dungeon & Coliseum nodes (`NODE_00..NODE_18` + `ARENA_COLISEUM`).
 *  2. Enforces Wooden vs Ornate Chest mechanics:
 *     - `wooden` (`free_wooden`): opens freely (`0` keys required), awarding `gold`, `potion`, or `item`,
 *       and invoking `renderer?.animatePropOpen?.(propId, 'wooden')`.
 *     - `ornate` (`guarded_ornate`): enforces `keyCount >= 1` (`Skeleton Key`), consuming `1` key on unlock
 *       to award high-tier `gold` or `item` and invoking `renderer?.animatePropOpen?.(propId, 'ornate')`,
 *       or returning clean `'REQUIRES SKELETON KEY'` feedback when `keyCount === 0` WITHOUT consuming the chest!
 *  3. Enriches outgoing exploration branches via `getBranchRouteDescriptors(nodeId, saveSlot)` with
 *     destination room title, icon category (`'BOSS'` for `NODE_11`/`NODE_15..18`, `'OBELISK'` for `NODE_14A`,
 *     `'ELEVATOR'` for `NODE_09`, `'PATH'` otherwise), emblem glyph, unlock status, and lock hints
 *     (including *The Infinity Blade* seal requirement for `NODE_14A` / Soul Cells).
 */

import {
  CANONICAL_NODE_IDS,
  CASTLE_NODES,
  EXPLORATION_SWIPE_PAN_GAIN,
  POI_CATEGORIES,
  WORLD_ENCHANTMENT_BONUSES,
  buildGuidedPoiWalkPlan,
  computeExplorationPanDeltaFromSwipe,
  getAvailableOutgoingLinks,
  getNodeVantagePoints,
  getNodeVantageWaypoints,
  getSkeletonKeyCount,
  resolveEntryVantageSpec,
  rollChestReward,
  sampleNodeCameraRail,
} from '../data/castle_graph.js';
export {
  EXPLORATION_SWIPE_PAN_GAIN,
  POI_CATEGORIES,
  buildGuidedPoiWalkPlan,
  computeExplorationPanDeltaFromSwipe,
  getNodeVantageWaypoints,
  getSkeletonKeyCount,
  resolveEntryVantageSpec,
};
import {
  ALL_ITEMS,
  DARK_MECH_LOADOUT_IDS,
  HOLIDAY_HELM_VARIANTS,
  ITEMS_BY_ID,
  STARTER_LOADOUT_IDS,
  isItemUnlockedInStore,
  resolveHolidayHelm,
} from '../data/items_db.js';
import {
  ACHIEVEMENTS_DB,
  ALL_ACHIEVEMENT_IDS,
  TOTAL_ACHIEVEMENT_POINTS,
  getAchievementProgressSummary,
} from '../game/achievements.js';
import {
  activateObeliskInDungeon,
  advanceToCastleNode,
  recordNodeVictory,
} from '../game/bloodlines.js';
import { ALL_18_CUTSCENE_IDS } from '../game/cutscene_director.js';
import { computePlayerTotals } from '../game/progression_xp.js';

export const BRANCH_ICON_CATEGORIES = Object.freeze({
  BOSS: 'BOSS',
  OBELISK: 'OBELISK',
  ELEVATOR: 'ELEVATOR',
  PATH: 'PATH',
});

export const BRANCH_CATEGORY_EMBLEMS = Object.freeze({
  BOSS: '⚔️',
  OBELISK: '⛩️',
  ELEVATOR: '🛗',
  PATH: '◈',
});

export const LOCKED_ORNATE_CHEST_FEEDBACK = 'REQUIRES SKELETON KEY';

/**
 * Returns unified 3D Point-of-Interest (POI) descriptors for `nodeId` across all 4 POI categories:
 * `'VANTAGE'`, `'LOOT'`, `'ROUTE'`, and `'DUEL'`.
 */
export function getNodeExplorationPOIs(
  nodeId,
  saveSlot = {},
  { activeVantageId = 'entry', isEncounterAlive = null } = {}
) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
  const clearedSet = new Set(saveSlot?.currentRun?.clearedEncounterNodes || []);
  const encounterAlive =
    isEncounterAlive !== null
      ? Boolean(isEncounterAlive)
      : Boolean(node.encounter && !clearedSet.has(nodeId));

  const pois = [];
  for (const vp of getNodeVantageWaypoints(nodeId, { activeVantageId })) {
    pois.push({
      id: vp.id,
      category: POI_CATEGORIES.VANTAGE,
      subKind: vp.isEntryReturn ? 'entry_vantage' : 'room_vantage',
      label: vp.label,
      worldAnchor: [...vp.worldAnchor],
      sirisPos: [...vp.sirisPos],
      cameraEye: [...vp.cameraEye],
      cameraLookAt: [...vp.cameraLookAt],
      isUnlocked: true,
    });
  }

  for (const pickup of getNodeInteractivePickups(nodeId, saveSlot)) {
    if (pickup.kind === 'chest' && pickup.chestCategory === 'ornate' && encounterAlive) {
      continue;
    }
    pois.push({
      id: pickup.id,
      category: POI_CATEGORIES.LOOT,
      subKind: pickup.kind,
      chestCategory: pickup.chestCategory || null,
      label: pickup.label,
      worldAnchor: [pickup.position[0], pickup.position[1] + 0.4, pickup.position[2]],
      position: [...pickup.position],
      canOpenNow: pickup.canOpenNow,
      lockHint: pickup.lockHint || null,
      isUnlocked: true,
    });
  }

  const routes = getBranchRouteDescriptors(nodeId, saveSlot, { onlyUnlocked: true }).filter(
    (rt) => !encounterAlive || rt.targetNodeId === 'NODE_03B'
  );
  for (const rt of routes) {
    pois.push({
      id: rt.targetNodeId,
      linkId: rt.linkId,
      category: POI_CATEGORIES.ROUTE,
      subKind: rt.iconCategory,
      label: rt.label,
      destinationTitle: rt.destinationTitle,
      worldAnchor: [...rt.worldAnchor],
      isUnlocked: rt.isUnlocked,
    });
  }

  if (encounterAlive && node.encounter) {
    const tPos = node.encounter.titanSpawnPos || [0, 0, -1.2];
    pois.push({
      id: node.encounter.fixedTitanId || node.encounter.fixedTitanIdBL1 || node.encounter.titanPool?.[0] || 'titan',
      category: POI_CATEGORIES.DUEL,
      subKind: node.encounter.isBoss ? 'boss_duel' : 'titan_duel',
      label: 'Challenge Titan',
      worldAnchor: [tPos[0], tPos[1] + 1.35, tPos[2]],
      titanSpawnPos: [...tPos],
      playerCombatPos: [...(node.encounter.playerCombatPos || [0, 0, 0.85])],
      isUnlocked: true,
    });
  }

  return pois;
}

const BOSS_DESTINATION_NODES = new Set([
  'NODE_11',
  'NODE_15',
  'NODE_16',
  'NODE_17',
  'NODE_18',
]);

/**
 * Classifies an outgoing route's destination node into canonical IB1 exploration medallion categories:
 * - `'BOSS'`: `NODE_11` (God King Throne) & `NODE_15..18` (Kuero, Gortoel, Ealoseum, Rebirth Chamber)
 * - `'OBELISK'`: `NODE_14A` (Dungeon Obelisk Chamber)
 * - `'ELEVATOR'`: `NODE_09` (The Atrium & Elevator Pit)
 * - `'PATH'`: all other Castle & Dungeon traversal nodes
 */
export function classifyBranchIconCategory(targetNodeId) {
  if (BOSS_DESTINATION_NODES.has(targetNodeId)) return BRANCH_ICON_CATEGORIES.BOSS;
  if (targetNodeId === 'NODE_14A') return BRANCH_ICON_CATEGORIES.OBELISK;
  if (targetNodeId === 'NODE_09') return BRANCH_ICON_CATEGORIES.ELEVATOR;
  return BRANCH_ICON_CATEGORIES.PATH;
}

/**
 * Normalizes canonical chest descriptors (`'free_wooden'` / `'wooden'` vs `'guarded_ornate'` / `'ornate'`).
 */
export function normalizeChestCategory(rawChestType) {
  const s = String(rawChestType || '').toLowerCase();
  if (s.includes('ornate')) return 'ornate';
  return 'wooden';
}

/**
 * Updates the player's Skeleton Key inventory count cleanly across canonical aliases.
 */
export function setSkeletonKeyCount(slot, nextCount) {
  if (!slot || typeof slot !== 'object') return 0;
  const clamped = Math.max(0, Math.min(999, Math.trunc(Number(nextCount) || 0)));
  slot.keyCount = clamped;
  if ('skeletonKeys' in slot) slot.skeletonKeys = clamped;
  if (typeof slot.keys === 'number') slot.keys = clamped;
  return clamped;
}

/**
 * Adds (or subtracts) Skeleton Keys on `slot`, clamping to `[0..999]`.
 */
export function addSkeletonKeys(slot, delta = 1) {
  const cur = getSkeletonKeyCount(slot);
  return setSkeletonKeyCount(slot, cur + (Math.trunc(Number(delta)) || 0));
}

function doesPlayerOwnInfinityBlade(slot) {
  if (!slot || typeof slot !== 'object') return false;
  if (Array.isArray(slot.ownedItems) && slot.ownedItems.includes('wpn_43')) return true;
  if (slot.itemProgress?.wpn_43?.owned) return true;
  if (slot.equipped?.weapon === 'wpn_43') return true;
  return false;
}

function ensureCurrentRunState(slot) {
  if (!slot.currentRun || typeof slot.currentRun !== 'object') {
    slot.currentRun = {
      runSeed: 101,
      visitedNodes: [slot.currentNodeId || 'NODE_01'],
      clearedEncounterNodes: [],
      openedChests: [],
      spawnedPickupsByNode: {},
    };
  }
  if (!Array.isArray(slot.currentRun.openedChests)) slot.currentRun.openedChests = [];
  if (!Array.isArray(slot.currentRun.visitedNodes)) slot.currentRun.visitedNodes = [];
  if (!Array.isArray(slot.currentRun.clearedEncounterNodes)) slot.currentRun.clearedEncounterNodes = [];
  if (!slot.currentRun.spawnedPickupsByNode || typeof slot.currentRun.spawnedPickupsByNode !== 'object') {
    slot.currentRun.spawnedPickupsByNode = {};
  }
  return slot.currentRun;
}

/**
 * Collects a spawned world pickup (`gold_bag`, `potion`, or `skeleton_key`) at `(nodeId, anchorId)`.
 */
export function collectExplorationPickup(slot, nodeId, anchorId, { renderer = null } = {}) {
  if (!slot || !CASTLE_NODES[nodeId]) {
    return { collected: false, reason: 'INVALID_NODE', pickup: null };
  }
  const run = ensureCurrentRunState(slot);
  const list = run.spawnedPickupsByNode[nodeId] || [];
  const pickup = list.find((p) => p.anchorId === anchorId || p.id === anchorId);
  if (!pickup) {
    return { collected: false, reason: 'PICKUP_NOT_FOUND', pickup: null };
  }
  if (pickup.collected) {
    return { collected: false, reason: 'ALREADY_COLLECTED', pickup };
  }

  pickup.collected = true;
  let fountainKind = 'gold';
  if (pickup.kind === 'gold_bag' || pickup.kind === 'gold') {
    const amt = Math.max(0, Math.round(Number(pickup.goldAmount) || 0));
    slot.gold = Math.max(0, (Number(slot.gold) || 0) + amt);
    fountainKind = 'gold';
  } else if (pickup.kind === 'potion') {
    if (!slot.potions || typeof slot.potions !== 'object') {
      slot.potions = { small: 0, full: 0, carryCap: 99 };
    }
    const cap = Math.max(5, Number(slot.potions.carryCap) || 99);
    slot.potions.full = Math.min(cap, (Number(slot.potions.full) || 0) + 1);
    fountainKind = 'potion';
  } else if (pickup.kind === 'skeleton_key' || pickup.kind === 'key') {
    const qty = Math.max(1, Math.trunc(Number(pickup.keyAmount) || 1));
    addSkeletonKeys(slot, qty);
    fountainKind = 'key';
  }

  if (Array.isArray(pickup.position)) {
    renderer?.vfx?.spawnLootFountain?.([...pickup.position], fountainKind);
  }

  return {
    collected: true,
    reason: null,
    nodeId,
    anchorId: pickup.anchorId || anchorId,
    kind: pickup.kind,
    pickup,
  };
}

function rollOrnateReliquaryReward({
  bloodline = 1,
  ngPlusCycle = 0,
  goldPlusTier = 'none',
  itemDropTier = 'none',
  unownedCandidateItemIds = [],
  rng = Math.random,
}) {
  const goldPlusBonus = WORLD_ENCHANTMENT_BONUSES.goldPlus[goldPlusTier] ?? 0;
  const itemDropBonus = WORLD_ENCHANTMENT_BONUSES.itemDrop[itemDropTier] ?? 0;
  const absBL = bloodline < 0 ? 7 + Math.abs(bloodline) : Math.max(1, bloodline);
  const effectiveBL = absBL + 10 * Math.max(0, ngPlusCycle);
  const baseBag = 55 * (1 + 0.38 * (effectiveBL - 1));

  const itemChance = Math.min(0.75, 0.28 + itemDropBonus);
  const roll = rng();
  if (roll < itemChance && unownedCandidateItemIds.length > 0) {
    const pickIdx = Math.min(
      unownedCandidateItemIds.length - 1,
      Math.floor(rng() * unownedCandidateItemIds.length)
    );
    return {
      rewardType: 'item',
      itemId: unownedCandidateItemIds[pickIdx],
      goldAmount: 0,
      potionsAdded: 0,
    };
  }

  const goldMult = 5.5 + rng() * 3.5; // 5.5x .. 9.0x high-tier Deathless reliquary gold!
  const goldAmount = Math.max(250, Math.round((baseBag * goldMult * (1 + goldPlusBonus)) / 5) * 5);
  return {
    rewardType: 'gold',
    itemId: null,
    goldAmount,
    potionsAdded: 0,
  };
}

function applyChestRewardToSlot(slot, reward) {
  if (reward.rewardType === 'gold') {
    slot.gold = Math.max(0, (Number(slot.gold) || 0) + reward.goldAmount);
  } else if (reward.rewardType === 'potion') {
    if (!slot.potions || typeof slot.potions !== 'object') {
      slot.potions = { small: 0, full: 0, carryCap: 99 };
    }
    const cap = Math.max(5, Number(slot.potions.carryCap) || 99);
    slot.potions.full = Math.min(cap, (Number(slot.potions.full) || 0) + reward.potionsAdded);
  } else if (reward.rewardType === 'item' && reward.itemId) {
    if (!Array.isArray(slot.ownedItems)) slot.ownedItems = [];
    if (!slot.ownedItems.includes(reward.itemId)) {
      slot.ownedItems.push(reward.itemId);
    }
    if (!slot.itemMastery || typeof slot.itemMastery !== 'object') slot.itemMastery = {};
    slot.itemMastery[reward.itemId] = slot.itemMastery[reward.itemId] || { xp: 0, masteredTier: 0 };
    if (slot.itemProgress && slot.itemProgress[reward.itemId]) {
      slot.itemProgress[reward.itemId].owned = true;
    }
  }
}

/**
 * Synchronizes bidirectional ownership between `slot.ownedItems[]` and `slot.itemProgress[id].owned`.
 */
export function syncSlotOwnedItemTables(slot) {
  if (!slot || typeof slot !== 'object') return [];
  if (!Array.isArray(slot.ownedItems)) slot.ownedItems = [];
  const union = new Set(slot.ownedItems.filter((id) => Boolean(ITEMS_BY_ID[id])));
  if (slot.itemProgress && typeof slot.itemProgress === 'object') {
    for (const [id, rec] of Object.entries(slot.itemProgress)) {
      if (rec?.owned && ITEMS_BY_ID[id]) union.add(id);
    }
    for (const id of union) {
      if (slot.itemProgress[id]) slot.itemProgress[id].owned = true;
    }
  }
  slot.ownedItems = [...union];
  return slot.ownedItems;
}

/**
 * Computes the legitimate unowned Chest item drop candidate pool for `wooden` (`<= 85k` scaled) vs `ornate` (`<= 350k` scaled),
 * strictly gated by `isItemUnlockedInStore(item, slot)` so boss-exclusive Dragoor items, locked `wpn_43`,
 * locked Negative Bloodline `-10` Dark Mech items, and locked `NG+` / `NG+^2` items never leak prematurely.
 */
export function resolveChestLootCandidateItemIds(slot, chestCategory = 'wooden') {
  const ownedSet = new Set(syncSlotOwnedItemTables(slot));
  const ngPlus = Math.max(0, Number(slot?.ngPlusCycle) || 0);
  const priceCap =
    chestCategory === 'ornate'
      ? Math.round(350_000 * (1 + ngPlus))
      : Math.round(85_000 * (1 + 0.5 * ngPlus));

  return ALL_ITEMS.filter((it) => {
    if (ownedSet.has(it.id)) return false;
    if (it.unlockRule?.type !== 'store' && it.unlockRule?.type !== 'default_starter') return false;
    if (!isItemUnlockedInStore(it, slot)) return false;
    return it.price > 0 && it.price <= priceCap;
  }).map((it) => it.id);
}

/**
 * Opens an exploration room chest at `nodeId`, enforcing Wooden (free) vs Ornate (`keyCount >= 1` Skeleton Key) rules
 * and triggering `renderer?.animatePropOpen?.(propId, chestCategory)` on unlock.
 */
export function openExplorationChest(
  slot,
  nodeId,
  {
    renderer = null,
    propId = null,
    goldPlusTier = 'none',
    itemDropTier = 'none',
    unownedCandidateItemIds = null,
    enforceGuardCleared = false,
    onFeedback = null,
    rng = Math.random,
  } = {}
) {
  const node = CASTLE_NODES[nodeId];
  if (!node || !node.chest) {
    return {
      opened: false,
      reason: 'NO_CHEST_AT_NODE',
      feedback: 'NO CHEST AT NODE',
      chestId: null,
      chestCategory: null,
      keyConsumed: 0,
      remainingKeys: getSkeletonKeyCount(slot),
      reward: null,
    };
  }

  const run = ensureCurrentRunState(slot);
  const chest = node.chest;
  const chestCategory = normalizeChestCategory(chest.type);
  const targetPropId = propId || chest.id;
  const resolvedCandidates = Array.isArray(unownedCandidateItemIds)
    ? unownedCandidateItemIds
    : resolveChestLootCandidateItemIds(slot, chestCategory);

  if (run.openedChests.includes(chest.id)) {
    return {
      opened: false,
      reason: 'ALREADY_OPENED',
      feedback: 'CHEST ALREADY OPENED',
      chestId: chest.id,
      chestCategory,
      keyConsumed: 0,
      remainingKeys: getSkeletonKeyCount(slot),
      reward: null,
    };
  }

  if (
    enforceGuardCleared &&
    chestCategory === 'ornate' &&
    node.encounter &&
    !run.clearedEncounterNodes.includes(nodeId)
  ) {
    const msg = 'DEFEAT GUARDIAN TITAN FIRST';
    onFeedback?.(msg, { chestId: chest.id, nodeId, chestCategory, reason: 'GUARD_ALIVE' });
    return {
      opened: false,
      reason: 'GUARD_ALIVE',
      feedback: msg,
      chestId: chest.id,
      chestCategory,
      keyConsumed: 0,
      remainingKeys: getSkeletonKeyCount(slot),
      reward: null,
    };
  }

  const keysBefore = getSkeletonKeyCount(slot);

  if (chestCategory === 'ornate') {
    if (keysBefore < 1) {
      onFeedback?.(LOCKED_ORNATE_CHEST_FEEDBACK, {
        chestId: chest.id,
        nodeId,
        chestCategory: 'ornate',
        reason: 'REQUIRES_SKELETON_KEY',
      });
      return {
        opened: false,
        reason: 'REQUIRES_SKELETON_KEY',
        feedback: LOCKED_ORNATE_CHEST_FEEDBACK,
        chestId: chest.id,
        chestCategory: 'ornate',
        keyConsumed: 0,
        remainingKeys: 0,
        reward: null,
      };
    }

    const remainingKeys = setSkeletonKeyCount(slot, keysBefore - 1);
    const reward = rollOrnateReliquaryReward({
      bloodline: slot.bloodline ?? 1,
      ngPlusCycle: slot.ngPlusCycle ?? 0,
      goldPlusTier,
      itemDropTier,
      unownedCandidateItemIds: resolvedCandidates,
      rng,
    });

    run.openedChests.push(chest.id);
    applyChestRewardToSlot(slot, reward);
    renderer?.animatePropOpen?.(targetPropId, 'ornate');
    if (Array.isArray(chest.position)) {
      renderer?.vfx?.spawnLootFountain?.([...chest.position], 'chest');
    }

    const msg = 'ORNATE RELIQUARY UNLOCKED';
    onFeedback?.(msg, { chestId: chest.id, nodeId, chestCategory: 'ornate', reward });
    return {
      opened: true,
      reason: null,
      feedback: msg,
      chestId: chest.id,
      chestCategory: 'ornate',
      keyConsumed: 1,
      remainingKeys,
      reward,
    };
  }

  // `wooden` (`free_wooden`) chest: opens freely (`0` keys required) with gold / potion / item roll!
  const reward = rollChestReward({
    chestType: 'free_wooden',
    bloodline: slot.bloodline ?? 1,
    ngPlusCycle: slot.ngPlusCycle ?? 0,
    goldPlusTier,
    itemDropTier,
    unownedCandidateItemIds: resolvedCandidates,
    rng,
  });

  run.openedChests.push(chest.id);
  applyChestRewardToSlot(slot, reward);
  renderer?.animatePropOpen?.(targetPropId, 'wooden');
  if (Array.isArray(chest.position)) {
    renderer?.vfx?.spawnLootFountain?.([...chest.position], 'chest');
  }

  const msg = 'WOODEN CHEST OPENED';
  onFeedback?.(msg, { chestId: chest.id, nodeId, chestCategory: 'wooden', reward });
  return {
    opened: true,
    reason: null,
    feedback: msg,
    chestId: chest.id,
    chestCategory: 'wooden',
    keyConsumed: 0,
    remainingKeys: keysBefore,
    reward,
  };
}

/**
 * Returns structured descriptors for every interactive pickup (Chest, Obelisk, and Spawned Gold/Potion/Key) at `nodeId`.
 */
export function getNodeInteractivePickups(nodeId, saveSlot = {}) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);

  const openedChests = new Set(saveSlot?.currentRun?.openedChests || []);
  const keyCount = getSkeletonKeyCount(saveSlot);
  const ownsIB = doesPlayerOwnInfinityBlade(saveSlot);
  const obeliskUnlocked = Boolean(saveSlot?.obeliskUnlocked);
  const out = [];

  if (node.chest && !openedChests.has(node.chest.id)) {
    const chestCategory = normalizeChestCategory(node.chest.type);
    const requiresSkeletonKey = chestCategory === 'ornate';
    out.push({
      id: node.chest.id,
      kind: 'chest',
      chestCategory,
      label: requiresSkeletonKey ? 'ORNATE CHEST' : 'WOODEN CHEST',
      position: [...node.chest.position],
      panHint: node.chest.panHint || '',
      requiresSkeletonKey,
      canOpenNow: !requiresSkeletonKey || keyCount >= 1,
      lockHint: requiresSkeletonKey && keyCount < 1 ? LOCKED_ORNATE_CHEST_FEEDBACK : null,
    });
  }

  if (node.obelisk && !obeliskUnlocked) {
    out.push({
      id: node.obelisk.id || 'obelisk_14a',
      kind: 'obelisk',
      chestCategory: null,
      label: ownsIB ? 'INSERT THE INFINITY BLADE' : 'ANCIENT OBELISK SLOT',
      position: [...node.obelisk.position],
      panHint: 'Center of Dungeon Obelisk Chamber',
      requiresSkeletonKey: false,
      requiresInfinityBlade: true,
      canOpenNow: ownsIB,
      lockHint: ownsIB ? null : 'Requires The Infinity Blade (wpn_43) to unseal the Ancient Obelisk',
    });
  }

  const spawned = saveSlot?.currentRun?.spawnedPickupsByNode?.[nodeId] || [];
  for (const p of spawned) {
    if (p.collected) continue;
    out.push({
      id: p.anchorId || p.id,
      kind: p.kind,
      chestCategory: null,
      label:
        p.kind === 'potion'
          ? 'HEALTH VIAL'
          : p.kind === 'skeleton_key' || p.kind === 'key'
            ? 'SKELETON KEY'
            : 'GOLD BAG',
      position: [...p.position],
      panHint: p.panHint || '',
      goldAmount: p.goldAmount ?? 0,
      requiresSkeletonKey: false,
      canOpenNow: true,
      lockHint: null,
    });
  }

  return out;
}

/**
 * Enriches each outgoing exploration branch of `nodeId` with:
 * - `destinationTitle` (`roomTitle`)
 * - `iconCategory`: `'BOSS'` (`NODE_11`/`NODE_15..18`), `'OBELISK'` (`NODE_14A`), `'ELEVATOR'` (`NODE_09`), `'PATH'` otherwise
 * - `emblemGlyph`: `'⚔️'` | `'⛩️'` | `'🛗'` | `'◈'`
 * - `isUnlocked` & `lockHint` (e.g., *The Infinity Blade* required for Obelisk seal, Bloodline 2+ for Stone Well, 3 Soul Cells for Rebirth Chamber)
 */
export function getBranchRouteDescriptors(nodeId, saveSlot = {}, { onlyUnlocked = false } = {}) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);

  const runState = {
    bloodline: saveSlot?.bloodline ?? 1,
    ngPlusCycle: saveSlot?.ngPlusCycle ?? 0,
    visitedNodes: saveSlot?.currentRun?.visitedNodes ?? saveSlot?.visitedNodes ?? [],
    obeliskUnlocked: Boolean(saveSlot?.obeliskUnlocked),
    soulCellsCleared: saveSlot?.soulCellsCleared ?? { kuero: false, gortoel: false, ealoseum: false },
  };
  const unlockedSet = new Set(
    getAvailableOutgoingLinks(nodeId, runState).map((l) => l.id)
  );
  const clearedEncounters = new Set(saveSlot?.currentRun?.clearedEncounterNodes || []);
  const visitedSet = new Set(runState.visitedNodes);
  const ownsIB = doesPlayerOwnInfinityBlade(saveSlot);
  const cells = runState.soulCellsCleared;

  const descriptors = node.outgoingLinks.map((link) => {
    const targetNode = CASTLE_NODES[link.targetNodeId];
    const iconCategory = classifyBranchIconCategory(link.targetNodeId);
    const emblemGlyph = BRANCH_CATEGORY_EMBLEMS[iconCategory] || BRANCH_CATEGORY_EMBLEMS.PATH;
    const isUnlocked = unlockedSet.has(link.id);

    let isCleared = clearedEncounters.has(link.targetNodeId);
    if (link.targetNodeId === 'NODE_15' && cells.kuero) isCleared = true;
    if (link.targetNodeId === 'NODE_16' && cells.gortoel) isCleared = true;
    if (link.targetNodeId === 'NODE_17' && cells.ealoseum) isCleared = true;

    let lockHint = null;
    let requiresInfinityBlade = false;

    if (link.targetNodeId === 'NODE_14A') {
      if (!runState.obeliskUnlocked) {
        requiresInfinityBlade = true;
        lockHint = ownsIB
          ? 'Insert The Infinity Blade at the Obelisk Pedestal to unseal Soul Cells'
          : 'Infinity Blade required to unseal the Obelisk seal';
      }
    } else if (
      link.condition === 'obelisk_unlocked_and_kuero_alive' ||
      link.condition === 'obelisk_unlocked_and_gortoel_alive' ||
      link.condition === 'obelisk_unlocked_and_ealoseum_alive'
    ) {
      if (!runState.obeliskUnlocked) {
        requiresInfinityBlade = true;
        lockHint = 'Locked — Infinity Blade required for Obelisk seal';
      } else if (isCleared) {
        lockHint = 'Soul Cell Deathless King already slain';
      }
    } else if (link.condition === 'all_soul_cells_cleared') {
      if (!runState.obeliskUnlocked) {
        requiresInfinityBlade = true;
        lockHint = 'Locked — Infinity Blade required for Obelisk seal & all 3 Soul Cells';
      } else if (!(cells.kuero && cells.gortoel && cells.ealoseum)) {
        lockHint = 'Locked — Defeat Kuero, Gortoel, and Ealoseum in the 3 Soul Cells';
      }
    } else if (link.condition === 'bloodline_gte_2' && !isUnlocked) {
      lockHint = 'Locked on Bloodline 1 — Unlocks on Bloodline 2+ (Stone Well Dungeon route)';
    } else if (link.condition === 'balcony1_not_visited_this_run' && visitedSet.has('NODE_03B')) {
      lockHint = 'Courtyard Balcony 1 already visited this Bloodline';
    }

    return Object.freeze({
      linkId: link.id,
      sourceNodeId: node.id,
      targetNodeId: link.targetNodeId,
      label: link.label,
      destinationTitle: targetNode ? targetNode.name : link.targetNodeId,
      roomTitle: targetNode ? targetNode.name : link.targetNodeId,
      destinationZone: targetNode ? targetNode.zone : null,
      iconCategory,
      emblemGlyph,
      forkId: link.forkId || null,
      condition: link.condition,
      worldAnchor: Object.freeze([...(link.worldAnchor || [0, 1.4, -6.0])]),
      isUnlocked,
      isCleared,
      requiresInfinityBlade,
      lockHint,
    });
  });

  return onlyUnlocked ? descriptors.filter((d) => d.isUnlocked) : descriptors;
}

/**
 * Programmatic 22-node structural audit verifying `CASTLE_NODES` (+ optional `castle_nodes.json` payload)
 * across every chest, pickup anchor, Obelisk, and outgoing route descriptor.
 */
export function auditCastleExplorationGraph(castleNodesJson = null) {
  const nodeIds = Object.keys(CASTLE_NODES);
  const woodenChestIds = [];
  const ornateChestIds = [];
  const pickupAnchorIds = [];
  const branchSummary = [];
  let obeliskCount = 0;
  let vantagePointCount = 0;

  for (const id of nodeIds) {
    const n = CASTLE_NODES[id];
    if (castleNodesJson?.nodes?.[id]) {
      const jn = castleNodesJson.nodes[id];
      if (jn.name !== n.name) {
        throw new Error(`Node name mismatch on ${id}: ${jn.name} !== ${n.name}`);
      }
    }
    vantagePointCount += (n.vantagePoints || []).length;
    if (n.chest) {
      const cat = normalizeChestCategory(n.chest.type);
      if (cat === 'ornate') ornateChestIds.push(n.chest.id);
      else woodenChestIds.push(n.chest.id);
    }
    if (n.obelisk) obeliskCount += 1;
    for (const a of n.pickupAnchors || []) {
      pickupAnchorIds.push(a.id);
    }
    const branches = getBranchRouteDescriptors(id, { bloodline: 1, obeliskUnlocked: false });
    for (const b of branches) {
      branchSummary.push({
        sourceNodeId: id,
        targetNodeId: b.targetNodeId,
        iconCategory: b.iconCategory,
        destinationTitle: b.destinationTitle,
      });
    }
  }

  return {
    totalNodes: nodeIds.length,
    campaignNodes: CANONICAL_NODE_IDS.filter((id) => id !== 'ARENA_COLISEUM').length,
    woodenChestCount: woodenChestIds.length,
    ornateChestCount: ornateChestIds.length,
    totalChests: woodenChestIds.length + ornateChestIds.length,
    woodenChestIds,
    ornateChestIds,
    totalPickupAnchors: pickupAnchorIds.length,
    pickupAnchorIds,
    obeliskCount,
    vantagePointCount,
    totalOutgoingLinks: branchSummary.length,
    branches: branchSummary,
  };
}

const SOUL_CELL_DROP_BY_BOSS_ID = Object.freeze({
  titan_21: Object.freeze({ nodeId: 'NODE_15', soulCellKey: 'kuero', itemId: 'rng_17', bossName: 'Kuero' }),
  titan_25: Object.freeze({ nodeId: 'NODE_16', soulCellKey: 'gortoel', itemId: 'shd_25', bossName: 'Gortoel' }),
  titan_18: Object.freeze({ nodeId: 'NODE_17', soulCellKey: 'ealoseum', itemId: 'wpn_44', bossName: 'Ealoseum' }),
});

/**
 * Resolves the canonical obtainability path(s) and live unlock status for any of the 146 canonical items in `ALL_ITEMS`.
 */
export function resolveItemObtainabilityDescriptor(itemOrId, slot = null) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) return null;
  const rule = item.unlockRule || {};
  const type = rule.type || 'UNKNOWN';

  let primaryPath = null;
  let secondaryPaths = [];
  let sourceNodeId = null;
  let requiredMilestone = null;

  if (type === 'default_starter') {
    primaryPath = 'STARTER_LOADOUT';
    secondaryPaths = ['STORE_PURCHASE', 'WOODEN_CHEST_DROP', 'ORNATE_CHEST_DROP'];
    sourceNodeId = 'NODE_01';
    requiredMilestone = 'Bloodline 1 Start (equipped automatically; re-purchasable in Store)';
  } else if (type === 'store') {
    primaryPath = 'STORE_PURCHASE';
    secondaryPaths = [];
    if (item.price <= 85_000) secondaryPaths.push('WOODEN_CHEST_DROP');
    if (item.price <= 350_000) secondaryPaths.push('ORNATE_CHEST_DROP');
    requiredMilestone = 'Bloodline 1+ Standard Store';
  } else if (type === 'boss_kill_store') {
    primaryPath = 'GOD_KING_BOSS_STORE_UNLOCK';
    sourceNodeId = 'NODE_11';
    requiredMilestone = 'Defeat God King Raidriar (titan_07) in NODE_11 -> Store (514,900 Gold)';
  } else if (type === 'boss_drop_free') {
    const cellMeta = SOUL_CELL_DROP_BY_BOSS_ID[rule.bossId] || null;
    primaryPath = 'SOUL_CELL_BOSS_FREE_DROP';
    sourceNodeId = cellMeta?.nodeId || null;
    requiredMilestone = cellMeta
      ? `Unseal NODE_14A Obelisk with wpn_43 -> Defeat ${cellMeta.bossName} (${rule.bossId}) in ${cellMeta.nodeId}`
      : 'Soul Cell Boss Drop';
  } else if (type === 'negative_bloodline_10') {
    primaryPath = 'NEGATIVE_BLOODLINE_10_STORE_UNLOCK';
    secondaryPaths = ['NEGATIVE_BLOODLINE_LOANOUT'];
    sourceNodeId = 'NODE_00';
    requiredMilestone = 'Prologue Death -> Negative Bloodlines -1..-10 (loaned -1..-10; permanently in Store at BL -10)';
  } else if (type === 'ng_plus') {
    primaryPath = 'NEW_GAME_PLUS_1_STORE_UNLOCK';
    sourceNodeId = 'NODE_18';
    requiredMilestone = 'Defeat Zero Mech & Archarin in NODE_18 (Ending C) -> Enter NewGame+ (ngPlusCycle >= 1)';
  } else if (type === 'ng_plus_2') {
    primaryPath = 'NEW_GAME_PLUS_2_STORE_UNLOCK';
    sourceNodeId = 'NODE_18';
    requiredMilestone = 'Complete NewGame+ Ending C -> Enter NewGame++ (ngPlusCycle >= 2)';
  }

  const isOrphan = !primaryPath;
  const isOwned = slot
    ? Boolean(slot.itemProgress?.[item.id]?.owned || (slot.ownedItems || []).includes(item.id))
    : false;
  const isStoreUnlocked = slot ? isItemUnlockedInStore(item, slot) : Boolean(rule.purchasableInStore && type === 'store');

  return Object.freeze({
    itemId: item.id,
    name: item.name,
    category: item.category,
    price: item.price,
    unlockRuleType: type,
    purchasableInStore: Boolean(rule.purchasableInStore),
    primaryPath,
    secondaryPaths: Object.freeze(secondaryPaths),
    sourceNodeId,
    bossId: rule.bossId || null,
    minNgPlus: rule.minNgPlus ?? 0,
    requiresNegativeBloodline10: Boolean(rule.requiresNegativeBloodline10),
    requiredMilestone,
    isOrphan,
    isOwned,
    isStoreUnlocked,
  });
}

/**
 * Exhaustive 146/146 Canonical Item Obtainability & Zero-Orphan Auditor (+ 10 Holiday Helm Variants).
 */
export function auditAll146ItemObtainabilityMatrix() {
  const descriptors = ALL_ITEMS.map((it) => resolveItemObtainabilityDescriptor(it));
  const orphans = descriptors.filter((d) => d.isOrphan);

  const countsByTier = {
    default_starter: 0,
    store: 0,
    boss_kill_store: 0,
    boss_drop_free: 0,
    negative_bloodline_10: 0,
    ng_plus: 0,
    ng_plus_2: 0,
  };
  for (const d of descriptors) {
    countsByTier[d.unlockRuleType] = (countsByTier[d.unlockRuleType] || 0) + 1;
  }

  // Verify all 10 calendar Holiday Helm variants (`hlm_09_v01..v10`) resolve deterministically across the calendar year
  const resolvedHolidaySkinIds = new Set();
  for (const variant of HOLIDAY_HELM_VARIANTS) {
    const probeDate = new Date(2026, variant.startMonth - 1, variant.startDay, 12, 0, 0);
    const resolved = resolveHolidayHelm(probeDate);
    if (resolved?.id) resolvedHolidaySkinIds.add(resolved.id);
  }

  const darkMechSetIds = Object.values(DARK_MECH_LOADOUT_IDS);
  const starterSetIds = Object.values(STARTER_LOADOUT_IDS).filter(Boolean);

  return {
    totalItems: descriptors.length,
    orphanCount: orphans.length,
    orphanIds: orphans.map((o) => o.itemId),
    countsByTier,
    starterSetIds,
    darkMechSetIds,
    holidayHelmVariantCount: HOLIDAY_HELM_VARIANTS.length,
    reachableHolidayVariantCount: resolvedHolidaySkinIds.size,
    descriptors,
  };
}

/**
 * Claims the guaranteed Soul-Cell *Dragoor* drop (`rng_17`, `shd_25`, or `wpn_44`) upon defeating Kuero, Gortoel, or Ealoseum.
 */
export function claimSoulCellBossDrop(slot, nodeId) {
  if (!['NODE_15', 'NODE_16', 'NODE_17'].includes(nodeId)) {
    return { claimed: false, reason: 'NOT_A_SOUL_CELL_NODE', itemId: null };
  }
  const victoryRes = recordNodeVictory(slot, nodeId);
  syncSlotOwnedItemTables(slot);
  return {
    claimed: Boolean(victoryRes.droppedItemId),
    nodeId,
    itemId: victoryRes.droppedItemId,
    unlockedAchievements: victoryRes.unlockedAchievements,
  };
}

/**
 * Audits full-career consistency, numeric finiteness (`0` NaN/Infinity), achievement completion (`15/15`),
 * and cutscene coverage (`18/18`) on a single player `SaveSlotState`.
 */
export function summarizeCareerSaveSlot(slot, experiencedCutsceneIds = []) {
  if (!slot || typeof slot !== 'object') {
    throw new Error('summarizeCareerSaveSlot requires a valid SaveSlotState object');
  }
  syncSlotOwnedItemTables(slot);
  const totals = computePlayerTotals(slot);
  const achSummary = getAchievementProgressSummary(slot);

  const nonFiniteFields = [];
  const checkScalar = (label, val, minVal = -Infinity) => {
    if (typeof val !== 'number' || !Number.isFinite(val) || val < minVal) {
      nonFiniteFields.push(`${label}=${String(val)}`);
    }
  };
  checkScalar('gold', slot.gold, 0);
  checkScalar('level', slot.level, 1);
  checkScalar('bloodline', slot.bloodline, -10);
  checkScalar('ngPlusCycle', slot.ngPlusCycle, 0);
  checkScalar('currentHP', slot.currentHP, 1);
  checkScalar('maxHP', totals.maxHP, 600);
  checkScalar('rawPhysicalDamage', totals.rawPhysicalDamage, 14);
  checkScalar('maxShieldHP', totals.maxShieldHP, 10);
  checkScalar('bestSurvivorWave', slot.bestSurvivorWave ?? 0, 0);
  checkScalar('multiplayerMatchesWon', slot.multiplayerMatchesWon ?? 0, 0);

  for (const statKey of ['health', 'attack', 'shield', 'magic']) {
    checkScalar(`allocatedStats.${statKey}`, slot.allocatedStats?.[statKey] ?? 0, 0);
  }

  const seenSet = new Set(experiencedCutsceneIds);
  const missingCutsceneIds = ALL_18_CUTSCENE_IDS.filter((id) => !seenSet.has(id));
  const missingAchievementIds = ALL_ACHIEVEMENT_IDS.filter((id) => !slot.unlockedAchievements?.[id]);

  return {
    valid: nonFiniteFields.length === 0 && Boolean(CASTLE_NODES[slot.currentNodeId]),
    nonFiniteFields,
    bloodline: slot.bloodline,
    ngPlusCycle: slot.ngPlusCycle,
    level: slot.level,
    gold: slot.gold,
    ownedItemCount: slot.ownedItems.length,
    achievementsUnlocked: achSummary.unlockedCount,
    achievementsTotal: ALL_ACHIEVEMENT_IDS.length,
    achievementPointsEarned: achSummary.earnedPoints,
    achievementPointsTotal: TOTAL_ACHIEVEMENT_POINTS,
    missingAchievementIds,
    cutscenesExperienced: ALL_18_CUTSCENE_IDS.length - missingCutsceneIds.length,
    cutscenesTotal: ALL_18_CUTSCENE_IDS.length,
    missingCutsceneIds,
    bestSurvivorWave: slot.bestSurvivorWave ?? 0,
    multiplayerMatchesWon: slot.multiplayerMatchesWon ?? 0,
    playerTotals: totals,
    achievementsDbCount: Object.keys(ACHIEVEMENTS_DB).length,
  };
}

/**
 * Stateful Exploration Controller binding a `SaveSlotState` and optional 3D `renderer` / UI feedback hook.
 */
export class ExplorationController {
  constructor({ slot, renderer = null, onFeedback = null, rng = Math.random } = {}) {
    this.slot = slot;
    this.renderer = renderer;
    this.onFeedback = onFeedback;
    this.rng = rng;
    this.lastFeedback = null;
  }

  _emitFeedback(msg, meta = {}) {
    this.lastFeedback = { message: msg, ...meta };
    this.onFeedback?.(msg, meta);
  }

  getBranches(nodeId = this.slot?.currentNodeId, options = {}) {
    return getBranchRouteDescriptors(nodeId, this.slot, options);
  }

  getPickups(nodeId = this.slot?.currentNodeId) {
    return getNodeInteractivePickups(nodeId, this.slot);
  }

  getVantageWaypoints(nodeId = this.slot?.currentNodeId, options = {}) {
    return getNodeVantageWaypoints(nodeId, options);
  }

  getExplorationPOIs(nodeId = this.slot?.currentNodeId, options = {}) {
    return getNodeExplorationPOIs(nodeId, this.slot, options);
  }

  openChest(nodeId = this.slot?.currentNodeId, opts = {}) {
    return openExplorationChest(this.slot, nodeId, {
      renderer: this.renderer,
      rng: this.rng,
      ...opts,
      onFeedback: (msg, meta) => {
        this._emitFeedback(msg, meta);
        opts.onFeedback?.(msg, meta);
      },
    });
  }

  collectPickup(anchorId, nodeId = this.slot?.currentNodeId) {
    return collectExplorationPickup(this.slot, nodeId, anchorId, { renderer: this.renderer });
  }

  activateObelisk() {
    syncSlotOwnedItemTables(this.slot);
    const res = activateObeliskInDungeon(this.slot);
    if (res.unlocked) {
      this.renderer?.animatePropOpen?.('obelisk_14a', 'obelisk');
      this._emitFeedback('ANCIENT OBELISK UNSEALED', { unlockedNodeIds: res.unlockedNodeIds });
    } else {
      this._emitFeedback(res.message, { reason: 'REQUIRES_INFINITY_BLADE' });
    }
    return res;
  }

  navigateTo(targetNodeId) {
    return advanceToCastleNode(this.slot, targetNodeId);
  }
}
