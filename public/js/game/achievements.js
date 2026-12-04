/**
 * Ebbsworn - Complete 15 Game Center Achievements System
 * Synced 1:1 with 03_world_story_and_progression.md Sec 3.7 & 00_MASTER_GAME_DESIGN_BIBLE.md Sec 4.3.
 */

import { MAX_LOOT_UPPER_ROUTE } from '../data/castle_graph.js';

export const ACHIEVEMENTS_DB = Object.freeze({
  ach_first_ebb: {
    id: 'ach_first_ebb',
    title: "First Ebb",
    points: 10,
    patch: 'v1.0',
    secret: false,
    description: "Finish the duel on the deck of the Patient Wren and learn to cut, parry, dodge and block."
  },
  ach_ebb_and_flood: {
    id: 'ach_ebb_and_flood',
    title: "Ebb and Flood",
    points: 10,
    patch: 'v1.0',
    secret: false,
    description: "Complete Ebb 1 and let the sea set you down on the Shingle again."
  },
  ach_five_ebbs: {
    id: 'ach_five_ebbs',
    title: "Five Ebbs",
    points: 20,
    patch: 'v1.0',
    secret: false,
    description: "Reach Ebb 5 on one muster roll."
  },
  ach_sounding_taken: {
    id: 'ach_sounding_taken',
    title: "Sounding Taken",
    points: 15,
    patch: 'v1.0',
    secret: true,
    description: "Fall to the Shingle Reeve on the deck of the Patient Wren, then go again: enter Spring Tide I."
  },
  ach_below_the_waterline: {
    id: 'ach_below_the_waterline',
    title: "Below the Waterline",
    points: 30,
    patch: 'v1.0',
    secret: true,
    description: "Reach Spring Tide X and keep the Drowned set."
  },
  ach_off_the_chart: {
    id: 'ach_off_the_chart',
    title: "Off the Chart",
    points: 25,
    patch: 'v1.0',
    secret: true,
    description: "Lift the lens-crown and tend the Light at the Lantern (Ending: Tend)."
  },
  ach_lamp_out: {
    id: 'ach_lamp_out',
    title: "Lamp Out",
    points: 50,
    patch: 'v1.0',
    secret: false,
    description: "Break the lens and defeat the Keeper of the False Light at the Lantern (Ending: Break)."
  },
  ach_lens_breaker: {
    id: 'ach_lens_breaker',
    title: "Lens-Breaker",
    points: 50,
    patch: 'v1.0',
    secret: false,
    description: "Defeat the Keeper of the False Light 5 times across your ebbs."
  },
  ach_nothing_overboard: {
    id: 'ach_nothing_overboard',
    title: "Nothing Overboard",
    points: 30,
    patch: 'v1.0',
    secret: false,
    description: "Collect 100% of chests, salvage bags and draughts in a single unbroken climb of the upper Stack."
  },
  ach_tide_door: {
    id: 'ach_tide_door',
    title: "Tide Door",
    points: 20,
    patch: 'v1.2',
    secret: false,
    description: "Fit Dead Reckoning to the Tide Door and open the three working rooms of the Throat."
  },
  ach_officers_below: {
    id: 'ach_officers_below',
    title: "The Officers Below",
    points: 40,
    patch: 'v1.2',
    secret: false,
    description: "Defeat all three officers at work below the Stack: the Tallywife, the Windlass and the Briner."
  },
  ach_all_hands_answered: {
    id: 'ach_all_hands_answered',
    title: "All Hands Answered",
    points: 75,
    patch: 'v1.2',
    secret: true,
    description: "Stop Fathom Nine and defeat the Cantor at the Root to cut the Light at its stalk (the true ending)."
  },
  ach_hand_of_every_trade: {
    id: 'ach_hand_of_every_trade',
    title: "Hand of Every Trade",
    points: 30,
    patch: 'v1.2',
    secret: false,
    description: "Complete an Ebb under the Next Moon."
  },
  ach_dry_dock_standing: {
    id: 'ach_dry_dock_standing',
    title: "Dry Dock Standing",
    points: 30,
    patch: 'v1.3',
    secret: false,
    description: "Survive 10 consecutive waves in Dry Dock Survivor mode."
  },
  ach_wreckers_bane: {
    id: 'ach_wreckers_bane',
    title: "Wrecker's Bane",
    points: 25,
    patch: 'v1.3',
    secret: false,
    description: "Win a full 4-round Dry Dock versus match."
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
    grant('ach_first_ebb');
  }
  if (slotState.bloodline >= 2 || (slotState.completedBloodlinesCount ?? 0) >= 1) {
    grant('ach_ebb_and_flood');
  }
  if (slotState.bloodline >= 5) {
    grant('ach_five_ebbs');
  }
  if (slotState.bloodline <= -1) {
    grant('ach_sounding_taken');
  }
  if (slotState.bloodline <= -10 || slotState.darkMechUnlocked || slotState.unlockFlags?.reachedNegativeBloodline10) {
    grant('ach_below_the_waterline');
  }
  if (event.type === 'ENDING_A_JOIN_RAIDRIAR' || slotState.joinedGodKing || slotState.unlockFlags?.joinedGodKing) {
    slotState.joinedGodKing = true;
    if (slotState.unlockFlags) slotState.unlockFlags.joinedGodKing = true;
    grant('ach_off_the_chart');
  }
  const totalGkKills = Math.max(slotState.godKingKillsTotal ?? 0, slotState.godKingKills ?? 0);
  if (event.type === 'ENDING_B_GOD_KING_SLAIN' || totalGkKills >= 1 || slotState.defeatedGodKing) {
    grant('ach_lamp_out');
  }
  if (totalGkKills >= 5) {
    grant('ach_lens_breaker');
  }
  if (event.type === 'ENDING_B_GOD_KING_SLAIN' && checkWasteNotWantNotRun(slotState)) {
    grant('ach_nothing_overboard');
  }
  if (event.type === 'OBELISK_ACTIVATED' || slotState.obeliskUnlocked) {
    grant('ach_tide_door');
  }
  const cells = slotState.soulCellsCleared || {};
  const flags = slotState.unlockFlags || {};
  if ((cells.kuero && cells.gortoel && cells.ealoseum) || (flags.slainKuero && flags.slainGortoel && flags.slainEaloseum)) {
    grant('ach_officers_below');
  }
  if (event.type === 'ENDING_C_ARCHARIN_SLAIN' || slotState.newGamePlusEligible || slotState.defeatedZeroMech) {
    grant('ach_all_hands_answered');
  }
  if (
    event.type === 'NG_PLUS_BLOODLINE_COMPLETED' ||
    ((slotState.ngPlusCycle ?? 0) >= 1 &&
      ((slotState.ngPlusBloodlinesCompleted ?? 0) >= 1 ||
        (slotState.bloodline ?? 1) >= 2 ||
        event.type === 'ENDING_C_ARCHARIN_SLAIN'))
  ) {
    grant('ach_hand_of_every_trade');
  }
  if ((event.survivorWaveCleared ?? 0) >= 10 || (slotState.bestSurvivorWave ?? 0) >= 10) {
    grant('ach_dry_dock_standing');
  }
  if (event.type === 'ARENA_PVP_MATCH_WON' || (slotState.multiplayerMatchesWon ?? 0) >= 1) {
    grant('ach_wreckers_bane');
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
