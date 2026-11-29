/**
 * Infinity Blade (2010, v1.0-v1.4) - Complete 15 Game Center Achievements System
 * Synced 1:1 with 03_world_story_and_progression.md Sec 3.7 & 00_MASTER_GAME_DESIGN_BIBLE.md Sec 4.3.
 */

import { MAX_LOOT_UPPER_ROUTE } from '../data/castle_graph.js';

export const ACHIEVEMENTS_DB = Object.freeze({
  ach_training_day: {
    id: 'ach_training_day',
    title: 'Training Day',
    points: 10,
    patch: 'v1.0',
    secret: false,
    description: 'Complete the Prologue combat tutorial lessons in the Throne Room.'
  },
  ach_circle_of_life: {
    id: 'ach_circle_of_life',
    title: 'Circle of Life',
    points: 10,
    patch: 'v1.0',
    secret: false,
    description: 'Complete Bloodline 1 and continue the generational quest.'
  },
  ach_royal_bloodline: {
    id: 'ach_royal_bloodline',
    title: 'Royal Bloodline',
    points: 20,
    patch: 'v1.0',
    secret: false,
    description: 'Reach Bloodline 5 in a campaign lineage.'
  },
  ach_howd_you_do_that: {
    id: 'ach_howd_you_do_that',
    title: "How'd You Do That?",
    points: 15,
    patch: 'v1.0',
    secret: true,
    description: 'Enter Bloodline -1 by falling to The Dark Knight in the Prologue tutorial and restarting the castle.'
  },
  ach_delved_too_deeply: {
    id: 'ach_delved_too_deeply',
    title: 'Delved Too Deeply',
    points: 30,
    patch: 'v1.0',
    secret: true,
    description: 'Reach Bloodline -10 and unlock the Dark Mech set.'
  },
  ach_not_in_kansas: {
    id: 'ach_not_in_kansas',
    title: 'Not In Kansas',
    points: 25,
    patch: 'v1.0',
    secret: true,
    description: "Accept the God King's offer to join him in the Throne Room (Ending A)."
  },
  ach_now_stay_down: {
    id: 'ach_now_stay_down',
    title: 'Now Stay Down!',
    points: 50,
    patch: 'v1.0',
    secret: false,
    description: 'Refuse the God King and defeat Raidriar in the Throne Room (Ending B).'
  },
  ach_usurper: {
    id: 'ach_usurper',
    title: 'Usurper',
    points: 50,
    patch: 'v1.0',
    secret: false,
    description: 'Defeat the God King 5 times across your lineage.'
  },
  ach_waste_not_want_not: {
    id: 'ach_waste_not_want_not',
    title: 'Waste Not, Want Not',
    points: 30,
    patch: 'v1.0',
    secret: false,
    description: 'Collect 100% of world chests, spawned gold bags, and potions in a single unbroken Upper Castle run.'
  },
  ach_prison_break: {
    id: 'ach_prison_break',
    title: 'Prison Break',
    points: 20,
    patch: 'v1.2',
    secret: false,
    description: 'Insert The Infinity Blade into the Dungeon Obelisk to unseal the three Soul Cells.'
  },
  ach_king_slayer: {
    id: 'ach_king_slayer',
    title: 'King Slayer',
    points: 40,
    patch: 'v1.2',
    secret: false,
    description: 'Permanently slay all three imprisoned Deathless Kings: Kuero, Gortoel, and Ealoseum.'
  },
  ach_all_good_things: {
    id: 'ach_all_good_things',
    title: 'All Good Things...',
    points: 75,
    patch: 'v1.2',
    secret: true,
    description: 'Destroy Zero Mech and defeat Archarin in the Rebirth Chamber to witness the True Ending (Ending C).'
  },
  ach_new_mastery: {
    id: 'ach_new_mastery',
    title: 'New Mastery',
    points: 30,
    patch: 'v1.2',
    secret: false,
    description: 'Complete a Bloodline inside New Game+.'
  },
  ach_survivor: {
    id: 'ach_survivor',
    title: 'Survivor',
    points: 30,
    patch: 'v1.3',
    secret: false,
    description: 'Survive 10 consecutive waves in Single-Player Survivor Arena mode.'
  },
  ach_titan_master: {
    id: 'ach_titan_master',
    title: 'Titan Master',
    points: 25,
    patch: 'v1.3',
    secret: false,
    description: 'Win a full 4-round Multiplayer Arena match.'
  }
});

export const ALL_ACHIEVEMENT_IDS = Object.freeze(Object.keys(ACHIEVEMENTS_DB));
export const TOTAL_ACHIEVEMENT_POINTS = ALL_ACHIEVEMENT_IDS.reduce(
  (sum, id) => sum + ACHIEVEMENTS_DB[id].points,
  0
);

const REQUIRED_UPPER_CHEST_IDS = Object.freeze([
  'chest_01',
  'chest_02',
  'chest_03',
  'chest_04',
  'chest_05',
  'chest_06'
]);

/**
 * Verifies the notorious "Waste Not, Want Not" single-run condition:
 * 1. Player visited EVERY node in MAX_LOOT_UPPER_ROUTE (NODE_01..NODE_11 including NODE_03B, NODE_06, NODE_07, NODE_08)
 *    without taking the Well shortcut.
 * 2. Player opened all 6 Upper Castle chests (chest_01..chest_06).
 * 3. Player collected 100% of world Gold Bags & Potions that spawned on those upper-route nodes during this run.
 * 4. Player defeated Raidriar on NODE_11 to complete the unbroken run.
 */
export function checkWasteNotWantNotRun(slotState) {
  if (!slotState || !slotState.currentRun) return false;
  const run = slotState.currentRun;
  const visited = new Set(run.visitedNodes || []);

  // Must not have jumped down the Well into NODE_12 on this run
  if (visited.has('NODE_12')) return false;

  for (const reqNode of MAX_LOOT_UPPER_ROUTE) {
    if (!visited.has(reqNode)) return false;
  }

  const openedChests = new Set(run.openedChests || []);
  for (const chestId of REQUIRED_UPPER_CHEST_IDS) {
    if (!openedChests.has(chestId)) return false;
  }

  const pickupsByNode = run.spawnedPickupsByNode || {};
  for (const nodeId of MAX_LOOT_UPPER_ROUTE) {
    const list = pickupsByNode[nodeId] || [];
    for (const pickup of list) {
      if (!pickup.collected) return false;
    }
  }

  return true;
}

/**
 * Evaluates and unlocks any newly satisfied achievements on a SaveSlotState,
 * returning the array of newly unlocked achievement metadata objects.
 */
export function evaluateAndUnlockAchievements(slotState, event = {}, timestampIso = new Date().toISOString()) {
  if (!slotState.unlockedAchievements) {
    slotState.unlockedAchievements = {};
  }
  const newlyUnlocked = [];

  const grant = (achId) => {
    if (!ACHIEVEMENTS_DB[achId]) return;
    if (!slotState.unlockedAchievements[achId]) {
      slotState.unlockedAchievements[achId] = {
        unlockedAt: timestampIso,
        points: ACHIEVEMENTS_DB[achId].points
      };
      newlyUnlocked.push(ACHIEVEMENTS_DB[achId]);
    }
  };

  if (event.type === 'PROLOGUE_COMPLETED' || slotState.prologueCompleted) {
    grant('ach_training_day');
  }
  if (slotState.bloodline >= 2 || (slotState.completedBloodlinesCount ?? 0) >= 1) {
    grant('ach_circle_of_life');
  }
  if (slotState.bloodline >= 5) {
    grant('ach_royal_bloodline');
  }
  if (slotState.bloodline <= -1) {
    grant('ach_howd_you_do_that');
  }
  if (slotState.bloodline <= -10 || slotState.darkMechUnlocked || slotState.unlockFlags?.reachedNegativeBloodline10) {
    grant('ach_delved_too_deeply');
  }
  if (event.type === 'ENDING_A_JOIN_RAIDRIAR' || slotState.joinedGodKing || slotState.unlockFlags?.joinedGodKing) {
    slotState.joinedGodKing = true;
    if (slotState.unlockFlags) slotState.unlockFlags.joinedGodKing = true;
    grant('ach_not_in_kansas');
  }
  const totalGkKills = Math.max(slotState.godKingKillsTotal ?? 0, slotState.godKingKills ?? 0);
  if (event.type === 'ENDING_B_GOD_KING_SLAIN' || totalGkKills >= 1 || slotState.defeatedGodKing) {
    grant('ach_now_stay_down');
  }
  if (totalGkKills >= 5) {
    grant('ach_usurper');
  }
  if (event.type === 'ENDING_B_GOD_KING_SLAIN' && checkWasteNotWantNotRun(slotState)) {
    grant('ach_waste_not_want_not');
  }
  if (event.type === 'OBELISK_ACTIVATED' || slotState.obeliskUnlocked) {
    grant('ach_prison_break');
  }
  const cells = slotState.soulCellsCleared || {};
  const flags = slotState.unlockFlags || {};
  if ((cells.kuero && cells.gortoel && cells.ealoseum) || (flags.slainKuero && flags.slainGortoel && flags.slainEaloseum)) {
    grant('ach_king_slayer');
  }
  if (event.type === 'ENDING_C_ARCHARIN_SLAIN' || slotState.newGamePlusEligible || slotState.defeatedZeroMech) {
    grant('ach_all_good_things');
  }
  if (
    event.type === 'NG_PLUS_BLOODLINE_COMPLETED' ||
    ((slotState.ngPlusCycle ?? 0) >= 1 &&
      ((slotState.ngPlusBloodlinesCompleted ?? 0) >= 1 ||
        (slotState.bloodline ?? 1) >= 2 ||
        event.type === 'ENDING_C_ARCHARIN_SLAIN'))
  ) {
    grant('ach_new_mastery');
  }
  if ((event.survivorWaveCleared ?? 0) >= 10 || (slotState.bestSurvivorWave ?? 0) >= 10) {
    grant('ach_survivor');
  }
  if (event.type === 'ARENA_PVP_MATCH_WON' || (slotState.multiplayerMatchesWon ?? 0) >= 1) {
    grant('ach_titan_master');
  }

  return newlyUnlocked;
}

export function getAchievementProgressSummary(slotState) {
  const unlockedMap = slotState?.unlockedAchievements || {};
  const unlockedIds = ALL_ACHIEVEMENT_IDS.filter((id) => Boolean(unlockedMap[id]));
  const earnedPoints = unlockedIds.reduce((sum, id) => sum + ACHIEVEMENTS_DB[id].points, 0);

  return {
    unlockedCount: unlockedIds.length,
    totalCount: ALL_ACHIEVEMENT_IDS.length,
    earnedPoints,
    totalPoints: TOTAL_ACHIEVEMENT_POINTS,
    unlockedIds,
    entries: ALL_ACHIEVEMENT_IDS.map((id) => ({
      ...ACHIEVEMENTS_DB[id],
      unlocked: Boolean(unlockedMap[id]),
      unlockedAt: unlockedMap[id]?.unlockedAt ?? null
    }))
  };
}
