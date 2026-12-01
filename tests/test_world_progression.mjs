import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  CANONICAL_NODE_IDS,
  CASTLE_NODES,
  CASTLE_NODES_CATALOG,
  LIGHTING_ZONES,
  MAX_LOOT_UPPER_ROUTE,
  clampNodeLookPan,
  createSeededRng,
  evaluateCatmullRom3D,
  generateBloodlinePickups,
  getAvailableOutgoingLinks,
  sampleNodeCameraRail,
  tryActivateDungeonObelisk
} from '../public/js/data/castle_graph.js';

import {
  CUTSCENES,
  TITAN_TAUNT_VOICE_IDS,
  VALID_CUTSCENE_SHARED_CLIPS,
  VOICE_LINES,
  VOICE_LINES_CATALOG,
  VOICE_PROFILES,
  formatGenerationalCard,
  selectThroneConfrontationCutscene
} from '../public/js/data/dialogue_pangean.js';

import {
  ACHIEVEMENTS_DB,
  ALL_ACHIEVEMENT_IDS,
  TOTAL_ACHIEVEMENT_POINTS,
  checkWasteNotWantNotRun,
  getAchievementProgressSummary
} from '../public/js/game/achievements.js';

import {
  CURRENT_SAVE_SCHEMA_VERSION,
  DARK_MECH_ITEM_IDS,
  DARK_MECH_LOADOUT,
  MAX_SAVE_SLOTS,
  SAVE_STORAGE_PREFIX,
  GLOBAL_SETTINGS_KEY,
  STARTER_LOADOUT,
  STARTER_OWNED_ITEMS,
  SaveSystem,
  createFreshSaveSlot,
  sanitizeSaveSlotState,
} from '../public/js/game/save_system.js';

import {
  ARENA_PLAYABLE_TITANS,
  MP_PLAYABLE_TITANS,
  MultiplayerArenaMatch,
  SurvivorArenaSession,
  activateObeliskInDungeon,
  advanceToCastleNode,
  beginCastleRun,
  collectWorldPickup,
  completeGodKingVictory,
  completePrologueNormal,
  completeRebirthChamberVictory,
  computeNodeEncounterSpec,
  continueCurrentCycleAfterArcharin,
  handlePlayerDeath,
  openCastleChest,
  recordNodeVictory,
  resolveGodKingMidFightChoice,
  restartBloodlineOne,
  startNewGamePlus,
  triggerNegativeBloodlineFromPrologue
} from '../public/js/game/bloodlines.js';

import {
  computeBattleGoldDrop,
  computePlayerTotals,
  distributeBattleXPToLoadout,
  getItemMasteryTargetXP,
  isItemMasteredInCycle,
  masterItemWithGold,
  xpRequiredForNextLevel,
} from '../public/js/game/progression_xp.js';
import { isItemUnlockedInStore } from '../public/js/data/items_db.js';
import { parseGLB } from '../public/js/engine/gltf_loader.js';
import { CameraChoreographer } from '../public/js/engine/camera_rails.js';
import { Vec3 } from '../public/js/engine/math.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

test('1. Castle Node Graph & castle_nodes.json 1:1 structural & canonical ID integrity', () => {
  const jsonPath = path.join(ROOT_DIR, 'public/assets/data/castle_nodes.json');
  const parsedJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.deepEqual(parsedJson, JSON.parse(JSON.stringify(CASTLE_NODES_CATALOG)));

  assert.equal(CANONICAL_NODE_IDS.length, 22);
  assert.equal(CASTLE_NODES_CATALOG.consumableKeysExist, false);
  assert.equal(CASTLE_NODES_CATALOG.obeliskKeyItemId, 'wpn_43');

  const expectedNodeIds = [
    'NODE_00', 'NODE_01', 'NODE_02', 'NODE_03A', 'NODE_03B',
    'NODE_04', 'NODE_05', 'NODE_06', 'NODE_07', 'NODE_08',
    'NODE_09', 'NODE_10', 'NODE_11', 'NODE_12', 'NODE_13',
    'NODE_14A', 'NODE_14B', 'NODE_15', 'NODE_16', 'NODE_17',
    'NODE_18', 'ARENA_COLISEUM'
  ];
  assert.deepEqual(CANONICAL_NODE_IDS, expectedNodeIds);

  const validTracks = new Set([
    'track_01', 'track_02', 'track_03', 'track_04', 'track_05',
    'track_06', 'track_07', 'track_08', 'track_09', 'track_10', 'track_11'
  ]);
  const validTitans = new Set(
    Array.from({ length: 28 }, (_, i) => `titan_${String(i + 1).padStart(2, '0')}`)
  );

  let chestCount = 0;
  let anchorCount = 0;
  const seenChestIds = new Set();
  const seenAnchorIds = new Set();

  for (const nodeId of CANONICAL_NODE_IDS) {
    const node = CASTLE_NODES[nodeId];
    assert.ok(LIGHTING_ZONES[node.zone], `Invalid lighting zone on ${nodeId}`);
    assert.ok(validTracks.has(node.musicExplorationTrack), `Invalid exploration track on ${nodeId}`);
    assert.ok(validTracks.has(node.musicCombatTrack), `Invalid combat track on ${nodeId}`);
    assert.ok(node.entrySpline.controlPoints.length >= 3, `Spline needs >= 3 points on ${nodeId}`);

    if (node.chest) {
      chestCount++;
      assert.ok(!seenChestIds.has(node.chest.id), `Duplicate chest ID ${node.chest.id}`);
      seenChestIds.add(node.chest.id);
    }
    for (const anchor of node.pickupAnchors) {
      anchorCount++;
      assert.ok(!seenAnchorIds.has(anchor.id), `Duplicate anchor ID ${anchor.id}`);
      seenAnchorIds.add(anchor.id);
    }
    if (node.encounter) {
      for (const tid of node.encounter.titanPool) {
        assert.ok(validTitans.has(tid), `Invalid Titan ID ${tid} in ${nodeId}`);
      }
      if (node.encounter.fixedTitanId) {
        assert.ok(validTitans.has(node.encounter.fixedTitanId));
      }
    }
  }

  assert.equal(chestCount, 10, 'Must have exactly 10 fixed chests (chest_01..chest_10)');
  assert.equal(anchorCount, 31, 'Must have exactly 31 world pickup anchors (anchor_01..anchor_31)');
});

test('2. Catmull-Rom camera rail interpolation & exploration pan limits', () => {
  const pts = [[0, 1, 10], [0, 1.5, 5], [0, 2, 0]];
  assert.deepEqual(evaluateCatmullRom3D(pts, 0), [0, 1, 10]);
  assert.deepEqual(evaluateCatmullRom3D(pts, 1), [0, 2, 0]);

  const startPose = sampleNodeCameraRail('NODE_01', 0.0);
  const midPose = sampleNodeCameraRail('NODE_01', 0.5, 2.25);
  const endPose = sampleNodeCameraRail('NODE_01', 1.0);
  assert.deepEqual(startPose.position, CASTLE_NODES.NODE_01.entrySpline.controlPoints[0]);
  assert.deepEqual(endPose.position, CASTLE_NODES.NODE_01.entrySpline.controlPoints.at(-1));
  assert.equal(midPose.fovDeg, 52);

  // Walking clamp: ±22 yaw, ±12 pitch
  assert.deepEqual(clampNodeLookPan('NODE_04', 'walk', 50, -30), { yawDeg: 22, pitchDeg: -12 });
  // Wide Statue Courtyard idle clamp: ±75 yaw, -18..+28 pitch
  assert.deepEqual(clampNodeLookPan('NODE_04', 'idle', 90, 40), { yawDeg: 75, pitchDeg: 28 });
  assert.deepEqual(clampNodeLookPan('NODE_04', 'idle', -90, -40), { yawDeg: -75, pitchDeg: -18 });
  // Pre-combat inspect clamp: ±35 yaw, ±15 pitch
  assert.deepEqual(clampNodeLookPan('NODE_04', 'inspect', 60, -25), { yawDeg: 35, pitchDeg: -15 });
});

test('3. Pangean screenplay, verbatim canonical lines & Klatt formant voice_lines.json sync', () => {
  const jsonPath = path.join(ROOT_DIR, 'public/assets/data/voice_lines.json');
  const parsedJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.deepEqual(parsedJson, JSON.parse(JSON.stringify(VOICE_LINES_CATALOG)));

  // Canonical Bloodline vow
  assert.equal(VOICE_LINES.vo_03_cliff_avenge_vow.pangeanText, 'Padre, vego vonzé.');
  assert.equal(VOICE_LINES.vo_03_cliff_avenge_vow.englishSubtitle, 'Father, I will avenge you.');

  // Verbatim Ealoseum lines
  assert.equal(VOICE_LINES.vo_21_ealoseum_found_a_way.englishSubtitle, "He's found a way, hasn't he?");
  assert.match(VOICE_LINES.vo_23_ealoseum_puppet_truly_die.englishSubtitle, /time for one of us to truly die/);

  // Verbatim Archarin reveal lines
  assert.equal(
    VOICE_LINES.vo_25_archarin_bloodline_strong.englishSubtitle,
    'Heh - the bloodline has indeed grown strong. You are most impressive.'
  );
  assert.equal(VOICE_LINES.vo_28_siris_who_are_you_shout.englishSubtitle, 'WHO ARE YOU!');

  // Every voice line must have valid Klatt formant synthesis trajectories & audio path
  assert.equal(Object.keys(VOICE_LINES).length, 33);
  assert.equal(TITAN_TAUNT_VOICE_IDS.length, 4);
  for (const line of Object.values(VOICE_LINES)) {
    assert.ok(VOICE_PROFILES[line.speakerProfileId]);
    assert.match(line.audioPath, /^assets\/audio\/vo\/vo_\d+_[a-z0-9_]+\.m4a$/);
    assert.ok(line.klattCues.length >= 2, `Expected formant syllables on ${line.id}`);
    assert.ok(line.klattCues.some((c) => c.voiced && c.f1Hz > 200 && c.f2Hz > 700));
  }

  // Generational card rules: BL1 = always 20 YEARS LATER; BL2+ = 18..21 YEARS LATER
  assert.equal(formatGenerationalCard(1, () => 0.99).yearsLater, 20);
  for (let i = 0; i < 20; i++) {
    const card = formatGenerationalCard(3, createSeededRng(i + 1));
    assert.ok(card.yearsLater >= 18 && card.yearsLater <= 21);
  }
});

test('4. Prologue -> Bloodline 1 starter stats, forks, and Elevator infinite grind loop', () => {
  const slot = createFreshSaveSlot(0);
  assert.equal(slot.mode, 'Prologue');
  assert.equal(slot.currentNodeId, 'NODE_00');

  const prologueSpec = computeNodeEncounterSpec('NODE_00', slot);
  assert.equal(prologueSpec.titanId, 'titan_17');
  assert.equal(prologueSpec.isTutorial, true);

  const res = completePrologueNormal(slot);
  assert.equal(slot.mode, 'OriginalGame');
  assert.equal(slot.bloodline, 1);
  assert.equal(slot.currentNodeId, 'NODE_01');
  assert.deepEqual(slot.equipped, STARTER_LOADOUT);
  assert.deepEqual(slot.ownedItems, STARTER_OWNED_ITEMS);
  assert.equal(slot.maxHP, 600);
  assert.ok(slot.unlockedAchievements.ach_training_day);
  assert.equal(res.generationalCard.headline, '20 YEARS LATER');

  // Bloodline 1 Fight #1 on NODE_01 MUST be Level 1 Horned Guardian (titan_09)
  const e1Spec = computeNodeEncounterSpec('NODE_01', slot);
  assert.equal(e1Spec.titanId, 'titan_09');
  assert.equal(e1Spec.level, 1);

  // Fork A on Bloodline 1: Stone Well (NODE_12) MUST be locked; only NODE_03A available
  recordNodeVictory(slot, 'NODE_01');
  advanceToCastleNode(slot, 'NODE_02');
  const forkALinksBL1 = getAvailableOutgoingLinks('NODE_02', {
    bloodline: slot.bloodline,
    ngPlusCycle: slot.ngPlusCycle,
    visitedNodes: slot.currentRun.visitedNodes
  });
  assert.deepEqual(forkALinksBL1.map((l) => l.targetNodeId), ['NODE_03A']);

  // Traverse Speed-Run Upper Route to Elevator (NODE_09) & test NODE_09 -> NODE_14A -> NODE_14B -> NODE_09 loop
  recordNodeVictory(slot, 'NODE_02');
  advanceToCastleNode(slot, 'NODE_03A');
  advanceToCastleNode(slot, 'NODE_04');
  recordNodeVictory(slot, 'NODE_04');
  advanceToCastleNode(slot, 'NODE_05');
  recordNodeVictory(slot, 'NODE_05');
  advanceToCastleNode(slot, 'NODE_06');
  recordNodeVictory(slot, 'NODE_06');
  advanceToCastleNode(slot, 'NODE_09'); // Shortcut door skipping 07 & 08!
  recordNodeVictory(slot, 'NODE_09');
  assert.ok(slot.currentRun.clearedEncounterNodes.includes('NODE_09'));

  // Descend to Obelisk (NODE_14A) and climb stairs (NODE_14B) back to Elevator (NODE_09)
  advanceToCastleNode(slot, 'NODE_14A');
  const obeliskFail = activateObeliskInDungeon(slot);
  assert.equal(obeliskFail.unlocked, false);

  advanceToCastleNode(slot, 'NODE_14B');
  // Elevator grind loop re-arms NODE_14B and NODE_09!
  assert.ok(!slot.currentRun.clearedEncounterNodes.includes('NODE_09'));
  recordNodeVictory(slot, 'NODE_14B');
  advanceToCastleNode(slot, 'NODE_09');
  assert.equal(slot.currentNodeId, 'NODE_09');
});

test('5. Secret Negative Bloodlines (-1 to -10), Dark Mech unlock, and Restart Bloodline 1', () => {
  const slot = createFreshSaveSlot(1);

  // Trigger secret Negative Bloodline by dying in NODE_00 without landing counter-hits
  const negRes = triggerNegativeBloodlineFromPrologue(slot, {
    landedCounterHitsInTutorial: 0,
    selectedRestartCastle: true
  });
  assert.equal(negRes.enteredNegativeBloodline, true);
  assert.equal(slot.mode, 'NegativeBloodline');
  assert.equal(slot.bloodline, -1);
  assert.deepEqual(slot.equipped, DARK_MECH_LOADOUT);
  assert.equal(slot.maxHP, 3120);
  assert.ok(slot.unlockedAchievements.ach_howd_you_do_that);

  // In Bloodline -1, regular castle Titans scale immediately to Level 51+!
  const negTitanSpec = computeNodeEncounterSpec('NODE_01', slot);
  assert.ok(negTitanSpec.level >= 51, `Expected Lv >= 51 in BL -1, got ${negTitanSpec.level}`);

  // Progress down from Bloodline -1 to Bloodline -10
  for (let step = 0; step < 9; step++) {
    handlePlayerDeath(slot);
  }
  assert.equal(slot.bloodline, -10);
  assert.equal(slot.darkMechUnlocked, true);
  assert.ok(slot.unlockedAchievements.ach_delved_too_deeply);

  // Give player earned gold & level, then "Restart Bloodline 1"
  slot.gold = 85000;
  slot.level = 18;
  restartBloodlineOne(slot);
  assert.equal(slot.mode, 'OriginalGame');
  assert.equal(slot.bloodline, 1);
  assert.equal(slot.darkMechLoanActive, false);
  assert.deepEqual(slot.equipped, STARTER_LOADOUT);
  assert.equal(slot.gold, 85000);
  assert.equal(slot.level, 18);
  assert.equal(slot.darkMechUnlocked, true);
});

test('6. Endings A & B, Raidriar scaling/immunity, and "Waste Not, Want Not" 100% run verification', () => {
  const slot = createFreshSaveSlot(2);
  completePrologueNormal(slot, { seed: 42 });

  // Walk full Max-Loot Upper Route collecting EVERY chest (chest_01..06) and EVERY spawned pickup!
  const collectAllAtCurrentNode = () => {
    const nodeId = slot.currentNodeId;
    const pickups = slot.currentRun.spawnedPickupsByNode[nodeId] || [];
    for (const p of pickups) {
      const res = collectWorldPickup(slot, nodeId, p.anchorId);
      assert.equal(res.collected, true);
    }
  };

  // NODE_01
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_01');

  // NODE_02 (free chest_01)
  advanceToCastleNode(slot, 'NODE_02');
  collectAllAtCurrentNode();
  assert.equal(openCastleChest(slot, 'NODE_02', { rng: () => 0.9 }).opened, true);
  recordNodeVictory(slot, 'NODE_02');

  // NODE_03A -> NODE_03B (guarded chest_02 auto-opens on victory)
  advanceToCastleNode(slot, 'NODE_03A');
  collectAllAtCurrentNode();
  advanceToCastleNode(slot, 'NODE_03B');
  collectAllAtCurrentNode();
  // Guarded chest must block opening while guard is alive
  assert.equal(openCastleChest(slot, 'NODE_03B').reason, 'GUARD_ALIVE');
  recordNodeVictory(slot, 'NODE_03B');
  assert.ok(slot.currentRun.openedChests.includes('chest_02'));

  // NODE_04 (free chest_03)
  advanceToCastleNode(slot, 'NODE_04');
  collectAllAtCurrentNode();
  assert.equal(openCastleChest(slot, 'NODE_04', { rng: () => 0.9 }).opened, true);
  recordNodeVictory(slot, 'NODE_04');

  // NODE_05 -> NODE_06 (free chest_04) -> NODE_07 -> NODE_08 (guarded chest_05) -> NODE_09 (guarded chest_06)
  advanceToCastleNode(slot, 'NODE_05');
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_05');

  advanceToCastleNode(slot, 'NODE_06');
  collectAllAtCurrentNode();
  assert.equal(openCastleChest(slot, 'NODE_06', { rng: () => 0.9 }).opened, true);
  recordNodeVictory(slot, 'NODE_06');

  advanceToCastleNode(slot, 'NODE_07');
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_07');

  advanceToCastleNode(slot, 'NODE_08');
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_08');
  assert.ok(slot.currentRun.openedChests.includes('chest_05'));

  advanceToCastleNode(slot, 'NODE_09');
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_09');
  assert.equal(openCastleChest(slot, 'NODE_09', { rng: () => 0.9 }).opened, true);

  // NODE_10 (Dark Knight) -> NODE_11 (Raidriar Lv 50)
  advanceToCastleNode(slot, 'NODE_10');
  collectAllAtCurrentNode();
  recordNodeVictory(slot, 'NODE_10');

  advanceToCastleNode(slot, 'NODE_11');
  collectAllAtCurrentNode();

  const gkSpec1 = computeNodeEncounterSpec('NODE_11', slot);
  assert.equal(gkSpec1.level, 50);
  assert.equal(gkSpec1.maxHP, 6500);
  assert.equal(gkSpec1.magicAndElementalImmune, false);
  assert.equal(gkSpec1.midFightJoinPromptAtHPFraction, 0.33);
  assert.equal(gkSpec1.preFightCutscene.id, 'SCENE_04A_THRONE_CONFRONTATION_FIRST');

  assert.equal(checkWasteNotWantNotRun(slot), true);

  // Refuse "Join Me" -> Slay Raidriar (Ending B)
  const refuseRes = resolveGodKingMidFightChoice(slot, 'CHOICE_RECLAIM_SWORD');
  assert.equal(refuseRes.resumesCombatPhase2, true);

  const endB = completeGodKingVictory(slot);
  assert.equal(endB.endingCode, 'ENDING_B');
  assert.equal(endB.hologramType, 'GLOBAL_CITADEL_BEACONS');
  assert.equal(endB.infinityBladeGrantedFree, false);
  assert.equal(endB.infinityBladeStorePriceGold, 514900);
  assert.ok(!slot.ownedItems.includes('wpn_43'), 'The Infinity Blade must NOT be granted free');
  assert.ok(slot.unlockedAchievements.ach_now_stay_down);
  assert.ok(slot.unlockedAchievements.ach_waste_not_want_not);
  assert.ok(slot.unlockedAchievements.ach_circle_of_life);
  assert.equal(slot.bloodline, 2);

  // On Bloodline 2, Raidriar is now Level 100, 100% Magic & Elemental Immune, and plays Reborn cutscene!
  const gkSpec2 = computeNodeEncounterSpec('NODE_11', slot);
  assert.equal(gkSpec2.level, 100);
  assert.equal(gkSpec2.maxHP, 19500);
  assert.equal(gkSpec2.magicAndElementalImmune, true);
  assert.equal(gkSpec2.preFightCutscene.id, 'SCENE_04B_THRONE_CONFRONTATION_REBORN');

  // Test Ending A ("Join Me" -> "Not In Kansas") without incrementing godKingKills
  const endA = resolveGodKingMidFightChoice(slot, 'CHOICE_JOIN_RAIDRIAR');
  assert.equal(endA.endingCode, 'ENDING_A');
  assert.ok(slot.unlockedAchievements.ach_not_in_kansas);
  assert.equal(slot.godKingKills, 1);
  assert.equal(slot.bloodline, 3);
});

test('7. Dungeon Obelisk, Soul Cells (Dragoor Drops), Zero-Heal Archarin Mirror Duel, Ending C & NewGame+', () => {
  const slot = createFreshSaveSlot(3);
  completePrologueNormal(slot);
  // Advance to Bloodline 2 so Well shortcut (FORK_A -> NODE_12) is open, and buy The Infinity Blade (wpn_43)
  handlePlayerDeath(slot);
  assert.equal(slot.bloodline, 2);

  slot.ownedItems.push('wpn_43');
  slot.equipped.weapon = 'wpn_43';
  slot.level = 45;
  slot.allocatedStats.health = 60;
  slot.allocatedStats.attack = 85;
  slot.maxHP = 15600;
  slot.currentHP = 15600;
  slot.gold = 250000;

  // Take Stone Well route: NODE_01 -> NODE_02 -> NODE_12 -> NODE_13 -> NODE_14A
  recordNodeVictory(slot, 'NODE_01');
  advanceToCastleNode(slot, 'NODE_02');
  recordNodeVictory(slot, 'NODE_02');
  advanceToCastleNode(slot, 'NODE_12');
  recordNodeVictory(slot, 'NODE_12');
  advanceToCastleNode(slot, 'NODE_13');
  assert.equal(openCastleChest(slot, 'NODE_13', { rng: () => 0.9 }).opened, true);
  recordNodeVictory(slot, 'NODE_13');
  advanceToCastleNode(slot, 'NODE_14A');

  // Activate Obelisk with wpn_43 -> unlocks all 3 Soul Cells
  const obRes = activateObeliskInDungeon(slot);
  assert.equal(obRes.unlocked, true);
  assert.ok(slot.unlockedAchievements.ach_prison_break);

  // Clear Kuero (NODE_15 -> rng_17 Dragoor Scale), Gortoel (NODE_16 -> shd_25 Dragoor Bone), Ealoseum (NODE_17 -> wpn_44 Dragoor Blade)
  advanceToCastleNode(slot, 'NODE_15');
  assert.equal(computeNodeEncounterSpec('NODE_15', slot).level, 50);
  assert.equal(recordNodeVictory(slot, 'NODE_15').droppedItemId, 'rng_17');
  advanceToCastleNode(slot, 'NODE_14A');

  advanceToCastleNode(slot, 'NODE_16');
  assert.equal(computeNodeEncounterSpec('NODE_16', slot).level, 100);
  assert.equal(recordNodeVictory(slot, 'NODE_16').droppedItemId, 'shd_25');
  advanceToCastleNode(slot, 'NODE_14A');

  advanceToCastleNode(slot, 'NODE_17');
  assert.equal(computeNodeEncounterSpec('NODE_17', slot).level, 150);
  assert.equal(recordNodeVictory(slot, 'NODE_17').droppedItemId, 'wpn_44');
  assert.ok(slot.unlockedAchievements.ach_king_slayer);
  advanceToCastleNode(slot, 'NODE_14A');

  // Now NODE_18 (The Rebirth Chamber) blast door is open!
  advanceToCastleNode(slot, 'NODE_18');
  const zeroMechSpec = computeNodeEncounterSpec('NODE_18', slot, { phase: 1 });
  assert.equal(zeroMechSpec.titanId, 'titan_28');
  assert.equal(zeroMechSpec.level, 200);
  assert.equal(zeroMechSpec.zeroHealTransition, true);

  const archarinSpec = computeNodeEncounterSpec('NODE_18', slot, {
    phase: 2,
    playerMaxHP: 15600,
    playerBaseSlashDmg: 1000
  });
  assert.equal(archarinSpec.titanId, 'titan_08');
  assert.equal(archarinSpec.maxHP, 15600, 'Archarin must mirror 100% of Player MaxHP');
  assert.equal(archarinSpec.slashDamage, 1150, 'Archarin deals 1.15x Player BaseSlashDmg');
  assert.equal(archarinSpec.zeroHealTransition, true);

  const endC = completeRebirthChamberVictory(slot);
  assert.equal(endC.endingCode, 'ENDING_C');
  assert.equal(endC.hologramType, 'PLANET_EARTH_AND_SHATTERED_MOON');
  assert.ok(slot.unlockedAchievements.ach_all_good_things);

  // Enter New Game+ (Cycle 1): wipes gold & gear to 4 starter items, keeps Level & allocatedStats, scales Titans +50 / Dungeon +100!
  const ngRes = startNewGamePlus(slot);
  assert.equal(ngRes.ngPlusCycle, 1);
  assert.equal(slot.gold, 0);
  assert.equal(slot.level, 45);
  assert.equal(slot.allocatedStats.health, 60);
  assert.deepEqual(slot.ownedItems, STARTER_OWNED_ITEMS);
  assert.equal(ngRes.masteryTargetMultiplier, 2);

  const ngTitan1 = computeNodeEncounterSpec('NODE_01', slot);
  assert.ok(ngTitan1.level >= 51, `Expected NG+ NODE_01 Titan Lv >= 51, got ${ngTitan1.level}`);
  assert.equal(computeNodeEncounterSpec('NODE_15', slot).level, 150, 'Kuero scales +100 per NG+');
  assert.equal(computeNodeEncounterSpec('NODE_17', slot).level, 250, 'Ealoseum scales +100 per NG+');

  // Completing an NG+ Bloodline awards "New Mastery"
  continueCurrentCycleAfterArcharin(slot);
  assert.ok(slot.unlockedAchievements.ach_new_mastery);
});

test('8. Update 1.3 Arena Modes (Survivor zero-auto-heal & 1v1 Multiplayer Comeback Gold) + 5-Slot SaveSystem', () => {
  const saveSys = new SaveSystem();
  const slot = saveSys.getOrCreateSlot(4, 'Arena Champion');
  completePrologueNormal(slot);

  // Survivor Mode: verify zero automatic HP regeneration & Wave 10 achievement
  const survivor = new SurvivorArenaSession(slot, { seed: 77 });
  assert.equal(survivor.persistentHP, 600);
  for (let w = 1; w <= 10; w++) {
    const spec = survivor.getCurrentWaveSpec();
    assert.equal(spec.isMilestoneBoss, w % 5 === 0);
    const out = survivor.completeWave({ remainingPlayerHP: 420 - w * 10, maxShieldHP: 25 });
    assert.equal(out.survived, true);
    assert.equal(out.persistentHP, 420 - w * 10, 'HP must NOT auto-regenerate between Survivor waves');
    assert.equal(out.shieldHP, 25, 'Shield must refill 100% between Survivor waves');
  }
  assert.ok(slot.unlockedAchievements.ach_survivor);

  // Multiplayer 1v1 Match: Best-of-7 (First to 4), Comeback Gold > Winner Gold, 6 Titan tiers
  assert.equal(ARENA_PLAYABLE_TITANS.length, 6);
  const mp = new MultiplayerArenaMatch(slot, { playerRole: 'titan' });
  assert.equal(mp.stabCirclesEnabled, false);

  const r1 = mp.recordRoundResult('knight'); // Titan loses R1 -> gets higher comeback gold!
  assert.ok(r1.loserPayout > r1.winnerPayout);
  assert.equal(mp.titanGold, 500 + r1.loserPayout);

  const tierUnlock = mp.unlockTitanTier(2);
  assert.equal(tierUnlock.unlocked, true);
  assert.equal(mp.getActivePlayableTitanSpec().titanId, ARENA_PLAYABLE_TITANS[1].titanId);

  mp.recordRoundResult('titan');
  mp.recordRoundResult('titan');
  mp.recordRoundResult('titan');
  const finalRound = mp.recordRoundResult('titan');
  assert.equal(finalRound.matchOver, true);
  assert.equal(finalRound.matchWinner, 'titan');
  assert.ok(slot.unlockedAchievements.ach_titan_master);

  // Persist & reload across all 5 slots + clamp global settings
  saveSys.saveSlot(4, slot);
  const reloaded = saveSys.loadSlot(4);
  assert.equal(reloaded.slotLabel, 'Arena Champion');
  assert.equal(reloaded.bestSurvivorWave, 10);
  assert.equal(saveSys.listSlots().length, MAX_SAVE_SLOTS);

  const settings = saveSys.saveGlobalSettings({ dodgeButtonScale: 2.5, musicVolume: -0.5 });
  assert.equal(settings.dodgeButtonScale, 1.50);
  assert.equal(settings.musicVolume, 0.0);

  const achSummary = getAchievementProgressSummary(reloaded);
  assert.equal(achSummary.totalCount, 15);
  assert.equal(ALL_ACHIEVEMENT_IDS.length, 15);
  assert.ok(TOTAL_ACHIEVEMENT_POINTS > 400);
});

test('9. Seamless cross-module SaveSlotState compatibility with progression_xp.js & items_db.js', () => {
  const slot = createFreshSaveSlot(0);
  completePrologueNormal(slot);

  const totalsBL1 = computePlayerTotals(slot);
  assert.equal(totalsBL1.maxHP, 600);
  assert.equal(totalsBL1.rawPhysicalDamage, 14);
  assert.equal(totalsBL1.maxShieldHP, 19);
  assert.equal(totalsBL1.totalStats.magic, 10);
  assert.equal(totalsBL1.occupiedSlotCount, 4);

  // Before defeating Raidriar, wpn_43 (The Infinity Blade) is locked in Store; after Ending B, it unlocks!
  assert.equal(isItemUnlockedInStore('wpn_43', slot), false);
  completeGodKingVictory(slot);
  assert.equal(slot.unlockFlags.defeatedGodKing, true);
  assert.equal(isItemUnlockedInStore('wpn_43', slot), true);
});

test('10. All 18 Cutscenes Camera Choreography, forge_shared_clips.glb Binary Verification & Boss Intros', () => {
  const cutsceneIds = Object.keys(CUTSCENES);
  assert.equal(cutsceneIds.length, 18, 'Expected all 18 directed cutscenes (including Kuero, Gortoel, Zero Mech intros)');
  assert.ok(CUTSCENES.SCENE_07B_KUERO_INTRO);
  assert.ok(CUTSCENES.SCENE_07C_GORTOEL_INTRO);
  assert.ok(CUTSCENES.SCENE_08A_ZEROMECH_INTRO);

  // Parse binary GLB JSON chunk directly from `forge_shared_clips.glb` to verify 100% real animation clip names
  const glbBuf = fs.readFileSync(path.join(ROOT_DIR, 'public/assets/models/characters/forge_shared_clips.glb'));
  const jsonChunkLen = glbBuf.readUInt32LE(12);
  const glbJson = JSON.parse(glbBuf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
  const actualSharedClips = new Set((glbJson.animations || []).map((a) => a.name));

  for (const clipName of VALID_CUTSCENE_SHARED_CLIPS) {
    assert.ok(actualSharedClips.has(clipName), `VALID_CUTSCENE_SHARED_CLIPS entry ${clipName} missing from forge_shared_clips.glb`);
  }

  const playableKinds = new Set(['dialogue', 'action', 'gesture', 'camera_crane', 'camera_orbit']);
  const sirisSpeakerProfiles = new Set(['SIRIS_DESCENDANT', 'PROLOGUE_ANCESTOR']);

  for (const scene of Object.values(CUTSCENES)) {
    assert.ok(
      typeof scene.chapterTitle === 'string' && scene.chapterTitle.length >= 6,
      `${scene.id} must define canonical chapterTitle`
    );
    assert.ok(
      typeof scene.chapterSubtitle === 'string' && scene.chapterSubtitle.length >= 6,
      `${scene.id} must define canonical chapterSubtitle`
    );

    const playableBeats = scene.beats.filter((b) => playableKinds.has(b.kind));
    assert.ok(playableBeats.length >= 1, `${scene.id} must have >= 1 playable beat`);

    const nodeEnc = scene.nodeId ? CASTLE_NODES[scene.nodeId]?.encounter : null;
    const defaultSirisPos = nodeEnc?.playerCombatPos || [0, 0, 0.85];
    const defaultTitanPos = nodeEnc?.titanSpawnPos || [0, 0, -1.20];

    for (const beat of playableBeats) {
      assert.equal(beat.eyeFrom?.length, 3, `${scene.id} beat (${beat.kind}) missing 3D eyeFrom`);
      assert.equal(beat.eyeTo?.length, 3, `${scene.id} beat (${beat.kind}) missing 3D eyeTo`);
      assert.equal(beat.lookAt?.length, 3, `${scene.id} beat (${beat.kind}) missing 3D lookAt`);
      assert.ok(beat.fov >= 28 && beat.fov <= 55, `${scene.id} beat fov out of cinematic range: ${beat.fov}`);
      if (beat.sirisAnim !== null && beat.sirisAnim !== undefined) {
        assert.ok(actualSharedClips.has(beat.sirisAnim), `${scene.id} sirisAnim '${beat.sirisAnim}' missing in forge_shared_clips.glb`);
      }
      if (beat.titanAnim !== null && beat.titanAnim !== undefined) {
        assert.ok(actualSharedClips.has(beat.titanAnim), `${scene.id} titanAnim '${beat.titanAnim}' missing in forge_shared_clips.glb`);
      }

      // Strict front / 3/4-profile speaker framing audit (zero back-of-head dialogue shots!)
      if (beat.kind === 'dialogue' && beat.voiceLineId) {
        const vl = VOICE_LINES[beat.voiceLineId];
        const isSirisSpeaker = sirisSpeakerProfiles.has(vl.speakerProfileId);
        const sPos = beat.sirisPos || defaultSirisPos;
        const tPos = beat.titanPos || defaultTitanPos;
        const speakerPos = isSirisSpeaker ? sPos : tPos;
        // Siris faces -Z toward Titan; Titan faces +Z toward Siris
        const fwdX = isSirisSpeaker ? (tPos[0] - sPos[0]) : (sPos[0] - tPos[0]);
        const fwdZ = isSirisSpeaker ? (tPos[2] - sPos[2]) : (sPos[2] - tPos[2]);
        const fwdLen = Math.hypot(fwdX, fwdZ) || 1.0;
        const fx = fwdX / fwdLen, fz = fwdZ / fwdLen;

        for (const [label, eye] of [['eyeFrom', beat.eyeFrom], ['eyeTo', beat.eyeTo]]) {
          const vx = eye[0] - speakerPos[0];
          const vz = eye[2] - speakerPos[2];
          const vLen = Math.hypot(vx, vz) || 1.0;
          const cosFacing = (vx * fx + vz * fz) / vLen;
          assert.ok(
            cosFacing >= 0.55,
            `${scene.id} (${beat.voiceLineId}) ${label} frames speaker from behind/side (cos=${cosFacing.toFixed(3)} < 0.55)`
          );
        }

        const lookDistXZ = Math.hypot(beat.lookAt[0] - speakerPos[0], beat.lookAt[2] - speakerPos[2]);
        assert.ok(
          lookDistXZ <= 0.65,
          `${scene.id} (${beat.voiceLineId}) lookAt misses speaker [${speakerPos}] by ${lookDistXZ.toFixed(2)}m in XZ`
        );
      }
    }
  }

  // Verify shot/reverse-shot camera cuts on multi-dialogue scenes (`SCENE_04A` & `SCENE_08B`)
  assert.notDeepEqual(
    CUTSCENES.SCENE_04A_THRONE_CONFRONTATION_FIRST.beats[0].eyeFrom,
    CUTSCENES.SCENE_04A_THRONE_CONFRONTATION_FIRST.beats[1].eyeFrom,
    'SCENE_04A must cut from wide Throne Dais (gold_04) to reverse OTS on Siris'
  );
  assert.equal(CUTSCENES.SCENE_08B_ARCHARIN_REVEAL.beats.length, 8);

  // Verify Soul Cell & Rebirth Chamber preFightCutscene wiring + Negative Bloodline generational card
  const slot = createFreshSaveSlot(0);
  completePrologueNormal(slot);
  assert.equal(computeNodeEncounterSpec('NODE_15', slot).preFightCutscene.id, 'SCENE_07B_KUERO_INTRO');
  assert.equal(computeNodeEncounterSpec('NODE_16', slot).preFightCutscene.id, 'SCENE_07C_GORTOEL_INTRO');
  assert.equal(computeNodeEncounterSpec('NODE_17', slot).preFightCutscene.id, 'SCENE_07D_EALOSEUM');
  assert.equal(computeNodeEncounterSpec('NODE_18', slot, { phase: 1 }).preFightCutscene.id, 'SCENE_08A_ZEROMECH_INTRO');
  assert.equal(formatGenerationalCard(-1).headline, '20 YEARS EARLIER');
  assert.equal(formatGenerationalCard(-1).subheadline, 'BLOODLINE -1');
});

test('11. 3D Arena Prop Grounding, Wall/Column Clearance & 15%-85% Safe Viewport Frustum Projection (NODE_01..18)', () => {
  const extractWorldTriangles = (glbRelPath) => {
    const buf = fs.readFileSync(path.join(ROOT_DIR, 'public', glbRelPath));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const parsed = parseGLB(ab);
    const tris = [];
    for (let ni = 0; ni < parsed.nodes.length; ni++) {
      const nd = parsed.nodes[ni];
      if (nd.mesh < 0) continue;
      const wm = parsed.restWorldMatrices[ni];
      const mesh = parsed.meshes[nd.mesh];
      for (const prim of mesh.primitives) {
        const pos = prim.positions;
        const idx = prim.indices;
        const count = idx ? idx.length : pos.length / 3;
        for (let i = 0; i < count; i += 3) {
          const i0 = (idx ? idx[i] : i) * 3;
          const i1 = (idx ? idx[i + 1] : i + 1) * 3;
          const i2 = (idx ? idx[i + 2] : i + 2) * 3;
          const p0 = Vec3.transformMat4(Vec3.create(), [pos[i0], pos[i0 + 1], pos[i0 + 2]], wm);
          const p1 = Vec3.transformMat4(Vec3.create(), [pos[i1], pos[i1 + 1], pos[i1 + 2]], wm);
          const p2 = Vec3.transformMat4(Vec3.create(), [pos[i2], pos[i2 + 1], pos[i2 + 2]], wm);
          const e1x = p1[0] - p0[0], e1y = p1[1] - p0[1], e1z = p1[2] - p0[2];
          const e2x = p2[0] - p0[0], e2y = p2[1] - p0[1], e2z = p2[2] - p0[2];
          const nx = e1y * e2z - e1z * e2y;
          const ny = e1z * e2x - e1x * e2z;
          const nz = e1x * e2y - e1y * e2x;
          const len = Math.hypot(nx, ny, nz);
          if (len > 1e-8) {
            tris.push([
              p0[0], p0[1], p0[2],
              p1[0], p1[1], p1[2],
              p2[0], p2[1], p2[2],
              nx / len, ny / len, nz / len
            ]);
          }
        }
      }
    }
    return tris;
  };

  const rayTri = (ox, oy, oz, dx, dy, dz, t) => {
    const e1x = t[3] - t[0], e1y = t[4] - t[1], e1z = t[5] - t[2];
    const e2x = t[6] - t[0], e2y = t[7] - t[1], e2z = t[8] - t[2];
    const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
    const a = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(a) < 1e-8) return null;
    const f = 1.0 / a;
    const sx = ox - t[0], sy = oy - t[1], sz = oz - t[2];
    const u = f * (sx * hx + sy * hy + sz * hz);
    if (u < -1e-5 || u > 1.00001) return null;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = f * (dx * qx + dy * qy + dz * qz);
    if (v < -1e-5 || u + v > 1.00001) return null;
    const dist = f * (e2x * qx + e2y * qy + e2z * qz);
    return dist >= 0 ? dist : null;
  };

  // Verify 3D prop GLBs themselves sit grounded (`minY` within ±2cm of 0.000m)
  for (const propFile of [
    'assets/models/props/prop_chest_wooden.glb',
    'assets/models/props/prop_chest_ornate.glb',
    'assets/models/props/prop_gold_bag.glb',
    'assets/models/props/prop_potion_vial.glb',
    'assets/models/props/prop_obelisk.glb'
  ]) {
    const buf = fs.readFileSync(path.join(ROOT_DIR, 'public', propFile));
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(
      Math.abs(parsed.boundsMin[1]) <= 0.02,
      `${propFile} base minY must sit at y=0.000m (got ${parsed.boundsMin[1].toFixed(4)}m)`
    );
  }

  let verifiedProps = 0;
  let verifiedLinks = 0;
  for (const nid of CANONICAL_NODE_IDS) {
    if (!nid.startsWith('NODE_') || nid === 'NODE_00') continue;
    const nd = CASTLE_NODES[nid];
    const props = [];
    if (nd.chest) props.push({ id: nd.chest.id, kind: 'chest', pos: nd.chest.position, minWall: 0.50 });
    if (nd.obelisk) props.push({ id: nd.obelisk.id, kind: 'obelisk', pos: nd.obelisk.position, minWall: 0.45 });
    for (const a of nd.pickupAnchors) {
      props.push({ id: a.id, kind: 'anchor', pos: a.position, minWall: 0.38 });
    }

    if (props.length > 0) {
      const tris = extractWorldTriangles(nd.modelPath);
      for (let idx = 0; idx < props.length; idx++) {
        const it = props[idx];
        const [x, y, z] = it.pos;

        // 1) Exact stone floor grounding (`|y - floorY| <= 0.045m`, zero floating props!)
        let bestFloorY = null;
        let bestDiff = Infinity;
        for (const tr of tris) {
          if (Math.abs(tr[10]) < 0.65) continue;
          const minX = Math.min(tr[0], tr[3], tr[6]) - 0.01, maxX = Math.max(tr[0], tr[3], tr[6]) + 0.01;
          const minZ = Math.min(tr[2], tr[5], tr[8]) - 0.01, maxZ = Math.max(tr[2], tr[5], tr[8]) + 0.01;
          if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
          const d = rayTri(x, y + 3.0, z, 0, -1, 0, tr);
          if (d !== null) {
            const hy = (y + 3.0) - d;
            if (hy <= y + 0.5 && Math.abs(hy - y) < bestDiff) {
              bestDiff = Math.abs(hy - y);
              bestFloorY = hy;
            }
          }
        }
        assert.notEqual(bestFloorY, null, `${nid} ${it.id} has no walkable stone floor beneath [${x}, ${y}, ${z}]`);
        assert.ok(
          Math.abs(y - bestFloorY) <= 0.045,
          `${nid} ${it.id} floats/sinks relative to stone floor: posY=${y}, floorY=${bestFloorY.toFixed(3)}`
        );

        // 2) Radial horizontal wall/column/pillar clearance (`0` clipping!)
        let minWallDist = Infinity;
        for (let k = 0; k < 16; k++) {
          const ang = (k * Math.PI) / 8;
          const dx = Math.cos(ang), dz = Math.sin(ang);
          for (const tr of tris) {
            if (Math.abs(tr[10]) > 0.45) continue;
            const minY = Math.min(tr[1], tr[4], tr[7]), maxY = Math.max(tr[1], tr[4], tr[7]);
            if (maxY < y + 0.12 || minY > y + 0.80) continue;
            const d = rayTri(x, y + 0.35, z, dx, 0, dz, tr);
            if (d !== null && d < minWallDist) minWallDist = d;
          }
        }
        assert.ok(
          minWallDist >= it.minWall,
          `${nid} ${it.id} clips too close to wall/column: clearance=${minWallDist.toFixed(3)}m < ${it.minWall}m`
        );

        // 3) Pairwise separation between props in the same room (`>= 1.15m`)
        for (let j = idx + 1; j < props.length; j++) {
          const sep = Math.hypot(x - props[j].pos[0], z - props[j].pos[2]);
          assert.ok(sep >= 1.15, `${nid} ${it.id} and ${props[j].id} overlap too closely (${sep.toFixed(2)}m)`);
        }

        // 4) Safe 15%–85% viewport frustum band at `railProgress = 1.0` on BOTH 1440x900 & 932x430!
        for (const [W, H] of [[1440, 900], [932, 430]]) {
          const cam = new CameraChoreographer(W / H);
          cam.setExplorationSpline(nd.entrySpline.controlPoints, nd.entrySpline.lookAtPoints);
          cam.railProgress = 1.0;
          cam.isWalkingRail = false;
          cam.setState('ExplorationRail', { snap: true });
          const pr = cam.projectToViewport([x, y + 0.40, z], W, H);
          const nx = pr.x / W;
          const ny = pr.y / H;
          assert.equal(pr.visible, true, `${nid} ${it.id} is behind camera at railProgress=1.0 (${W}x${H})`);
          assert.ok(
            nx >= 0.15 && nx <= 0.85 && ny >= 0.15 && ny <= 0.85,
            `${nid} ${it.id} projects outside 15%-85% safe band at ${W}x${H}: (${nx.toFixed(3)}, ${ny.toFixed(3)})`
          );
        }
        verifiedProps++;
      }
    }

    // 5) Verify all outgoing navigation path links also project visibly in front of camera at `railProgress = 1.0`
    for (const lk of nd.outgoingLinks) {
      for (const [W, H] of [[1440, 900], [932, 430]]) {
        const cam = new CameraChoreographer(W / H);
        cam.setExplorationSpline(nd.entrySpline.controlPoints, nd.entrySpline.lookAtPoints);
        cam.railProgress = 1.0;
        cam.isWalkingRail = false;
        cam.setState('ExplorationRail', { snap: true });
        const pr = cam.projectToViewport(lk.worldAnchor, W, H);
        const nx = pr.x / W;
        const ny = pr.y / H;
        assert.equal(pr.visible, true, `${nid} link ${lk.id} is behind camera at railProgress=1.0`);
        assert.ok(
          nx >= 0.12 && nx <= 0.88 && ny >= 0.12 && ny <= 0.88,
          `${nid} link ${lk.id} projects outside safe viewport at ${W}x${H}: (${nx.toFixed(3)}, ${ny.toFixed(3)})`
        );
      }
      verifiedLinks++;
    }
  }
  assert.equal(verifiedProps, 42, 'Must verify all 10 chests + 31 pickup anchors + 1 obelisk = 42 world props');
  assert.ok(verifiedLinks >= 24, 'Must verify all campaign outgoing links');
});

test('12. Automated 128-File Audio Mastering (33 VO + 84 SFX + 11 Music), Anti-Mush Spectral & 18-Cutscene Beat Audit', () => {
  const voDir = path.join(ROOT_DIR, 'public/assets/audio/vo');
  const sfxDir = path.join(ROOT_DIR, 'public/assets/audio/sfx');
  const musicDir = path.join(ROOT_DIR, 'public/assets/audio/music');

  const voFiles = fs.readdirSync(voDir).filter((f) => f.endsWith('.m4a')).sort();
  const sfxFiles = fs.readdirSync(sfxDir).filter((f) => f.endsWith('.m4a')).sort();
  const musicFiles = fs.readdirSync(musicDir).filter((f) => f.endsWith('.m4a')).sort();

  assert.equal(voFiles.length, 33, 'Expected all 33 spoken Pangean VO .m4a files');
  assert.equal(sfxFiles.length, 84, 'Expected all 84 SFX .m4a files');
  assert.equal(musicFiles.length, 11, 'Expected all 11 Music stem .m4a files');
  assert.equal(voFiles.length + sfxFiles.length + musicFiles.length, 128, 'Expected 128 total .m4a audio files');

  // Execute full 128-file PCM waveform, anti-mush spectral & 18-cutscene beat auditor (`tools/qa/audit_audio_and_cutscenes.py`)
  const pyBin = fs.existsSync(path.join(ROOT_DIR, '.venv/bin/python'))
    ? path.join(ROOT_DIR, '.venv/bin/python')
    : 'python3';
  const stdout = execFileSync(
    pyBin,
    [path.join(ROOT_DIR, 'tools/qa/audit_audio_and_cutscenes.py')],
    { cwd: ROOT_DIR, encoding: 'utf8', timeout: 45000 }
  );
  assert.match(stdout, /files=128\/128/);
  assert.match(stdout, /errors=0/);

  const reportPath = path.join(ROOT_DIR, 'build/audits/iter_06_audio_and_cutscenes_report.json');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.totalAudioFilesAudited, 128);
  assert.equal(report.antiMushSpectralSummary?.allSpectralGatesPassed, true);
  assert.ok(report.antiMushSpectralSummary?.musicMaxMud140To450Pct <= 36.0);
  assert.ok(report.antiMushSpectralSummary?.musicMinAirOver6kPct >= 2.0);
  assert.ok(report.antiMushSpectralSummary?.parryPerfectRingCrestDb >= 14.5);
  assert.ok(report.antiMushSpectralSummary?.parryPerfectRingAirOver8kPct >= 3.0);
  assert.equal(report.totalCutscenesAudited, 18);
  assert.ok(report.totalBeatsAudited >= 50, `Expected >= 50 cutscene beats audited, got ${report.totalBeatsAudited}`);
  assert.equal(report.errorCount, 0);

  // Assert tight VO durationSec synchronization across all 33 lines
  for (const row of report.voDurationSync) {
    assert.ok(
      row.padSec >= -0.06 && row.padSec <= 0.75,
      `VO ${row.id} durationSec (${row.declaredSec}s) out of sync with PCM (${row.pcmSec}s)`
    );
  }
});

test('13. End-to-End Live Reachability of All 15 Canonical Achievements Across Full Game Loop (0 Dead Triggers)', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');
  const { DUEL_STATES } = await import('../public/js/combat/combat_fsm.js');

  // Lightweight mock DOM so UIManager mounts all 14 screens & fires live achievement toasts
  const makeEl = (tag, doc) => {
    const el = {
      tagName: String(tag).toUpperCase(),
      ownerDocument: doc,
      className: '',
      id: '',
      textContent: '',
      style: { setProperty(k, v) { this[k] = v; } },
      dataset: {},
      attributes: new Map(),
      children: [],
      parentNode: null,
      listeners: new Map(),
      clientWidth: 1440,
      clientHeight: 900,
      width: 1440,
      height: 900,
      classList: {
        _s: new Set(),
        add(...t) { t.forEach((x) => this._s.add(x)); el.className = [...this._s].join(' '); },
        remove(...t) { t.forEach((x) => this._s.delete(x)); el.className = [...this._s].join(' '); },
        contains(t) { return this._s.has(t); },
        toggle(t, f) {
          const on = f !== undefined ? Boolean(f) : !this._s.has(t);
          if (on) this._s.add(t); else this._s.delete(t);
          el.className = [...this._s].join(' ');
          return on;
        }
      },
      setAttribute(k, v) {
        this.attributes.set(k, String(v));
        if (k.startsWith('data-')) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          this.dataset[camel] = String(v);
        }
      },
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      appendChild(ch) {
        if (!ch) return ch;
        ch.parentNode = this;
        if (!this.children.includes(ch)) this.children.push(ch);
        return ch;
      },
      append(...nodes) { nodes.forEach((n) => { if (n && typeof n === 'object') this.appendChild(n); }); },
      remove() {
        if (this.parentNode) {
          this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
          this.parentNode = null;
        }
      },
      addEventListener(ev, fn) {
        if (!this.listeners.has(ev)) this.listeners.set(ev, []);
        this.listeners.get(ev).push(fn);
      },
      removeEventListener() {},
      dispatchEvent(evt) {
        for (const fn of this.listeners.get(evt.type) || []) fn({ target: this, preventDefault() {}, stopPropagation() {}, ...evt });
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900, right: 1440, bottom: 900 }),
      getContext: (kind) => (kind === '2d' ? {
        clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, save() {}, restore() {}, fillRect() {}
      } : null),
      querySelectorAll(sel) {
        const out = [];
        const match = (node) => {
          if (sel.startsWith('[') && sel.endsWith(']')) {
            const inner = sel.slice(1, -1);
            const eqIdx = inner.indexOf('=');
            if (eqIdx < 0) return node.attributes.has(inner);
            const attr = inner.slice(0, eqIdx);
            const val = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '');
            return node.attributes.get(attr) === val;
          }
          if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
          if (sel.startsWith('#')) return node.id === sel.slice(1);
          return node.tagName === sel.toUpperCase();
        };
        const walk = (n) => {
          for (const c of n.children) {
            if (match(c)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    };
    let _html = '';
    Object.defineProperty(el, 'innerHTML', {
      get: () => _html,
      set(v) {
        _html = String(v || '');
        el.children = [];
        const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
        let m;
        while ((m = tagRegex.exec(_html)) !== null) {
          const tagN = m[1];
          const attrs = m[2] || '';
          if (tagN.startsWith('/')) continue;
          const ch = makeEl(tagN, doc);
          const idM = attrs.match(/\bid="([^"]+)"/);
          if (idM) ch.id = idM[1];
          const clsM = attrs.match(/\bclass="([^"]+)"/);
          if (clsM) ch.classList.add(...clsM[1].split(/\s+/).filter(Boolean));
          const dataRegex = /\b(data-[a-zA-Z0-9-]+)(?:="([^"]*)")?/g;
          let dm;
          while ((dm = dataRegex.exec(attrs)) !== null) {
            ch.setAttribute(dm[1], dm[2] ?? '');
          }
          el.appendChild(ch);
        }
      }
    });
    return el;
  };

  const doc = {
    readyState: 'complete',
    documentElement: null,
    body: null,
    defaultView: {
      innerWidth: 1440,
      innerHeight: 900,
      devicePixelRatio: 1,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      requestAnimationFrame: () => 1,
      cancelAnimationFrame() {}
    },
    createElement: (tag) => makeEl(tag, doc),
    createElementNS: (_ns, tag) => makeEl(tag, doc),
    getElementById: (id) => doc.body?.querySelector(`#${id}`) || null,
    querySelector: (sel) => doc.body?.querySelector(sel) || null,
    querySelectorAll: (sel) => doc.body?.querySelectorAll(sel) || [],
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = makeEl('html', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.body);
  const canvas = makeEl('canvas', doc);
  const uiRoot = makeEl('div', doc);
  doc.body.append(canvas, uiRoot);

  const mem = new Map();
  const storageBackend = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k)
  };

  const game = new InfinityBladeGame({ canvas, uiRoot, storageBackend, rng: createSeededRng(2010) });
  await game.boot({ searchParams: '?skip_splash=1' });

  // Spy on live UI toast dispatcher so we verify 15/15 live runtime notifications (0 silent, 0 duplicates!)
  const toastedTitles = [];
  const origToast = game.ui.showAchievementToast.bind(game.ui);
  game.ui.showAchievementToast = (title, points) => {
    toastedTitles.push({ title, points });
    return origToast(title, points);
  };

  const slayActiveTitanWithComboStabAndMagic = async ({ useCombo = false, useStab = false, useMagic = false } = {}) => {
    if (useMagic && game.combatFSM?.magicController?.isReady?.()) {
      game.combatFSM.handleIntent({ type: 'MAGIC_TAP' });
      const res = game.combatFSM.magicController._finalizeEvaluation({
        recognized: true,
        spellId: 'fire',
        confidence: 0.96
      });
      game.combatFSM._resolveMagicCanvasResult(res);
    }
    if (useStab && game.combatFSM) {
      game.combatFSM.stabManager.spawnSequence([{ socket: 'chest' }], 1.5);
      game.combatFSM._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.4);
      game.combatFSM.handleIntent({ type: 'STAB_KEY_TAP' });
    }
    game.combatFSM._enterBreakWindow('PARRY_BREAK', 4.5, 6);
    if (useCombo) {
      // Execute 5-hit ULTRA combo chain before lethal blow
      game.combatFSM.titan.hp = 999999;
      for (const d of [DIR.L, DIR.R, DIR.U, DIR.D]) {
        game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
        game.advanceTime(0.28);
      }
      game.combatFSM.titan.hp = 1;
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
    } else {
      game.combatFSM.titan.hp = 1;
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
    }
    game.advanceTime(2.85); // Complete 1.75s Finishing Bonus + 0.95s Victory Sheathe
  };

  // 1) Secret Negative Bloodline -1 (`ach_howd_you_do_that`) -> -10 (`ach_delved_too_deeply`)
  await game.enterNode('NODE_00', { autoEngage: true, skipIntro: true });
  game.combatFSM._applyTitanHitToPlayer(9999, 0, null, 'PROLOGUE_FAIL');
  game.ui.emit('PROLOGUE_ENTER_NEGATIVE_BLOODLINE', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(game.slot.unlockedAchievements.ach_howd_you_do_that, '1/15 Howd You Do That?');

  for (let i = 0; i < 9; i++) {
    game.ui.emit('DEFEAT_NEXT_BLOODLINE', {});
    await new Promise((r) => setTimeout(r, 5));
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  }
  assert.equal(game.slot.bloodline, -10);
  assert.ok(game.slot.unlockedAchievements.ach_delved_too_deeply, '2/15 Delved Too Deeply');

  // 2) Replay Prologue Tutorial & land 2 counter-hits -> `ach_training_day` (resets cleanly to Bloodline 1!)
  game.ui.emit('REPLAY_TUTORIAL', {});
  await new Promise((r) => setTimeout(r, 20));
  if (game.phase === 'CUTSCENE') {
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
    await new Promise((r) => setTimeout(r, 20));
  }
  game.combatFSM._enterBreakWindow('PARRY_BREAK', 4.0, 5);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  game.advanceTime(0.25);
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(game.slot.unlockedAchievements.ach_training_day, '3/15 Training Day');
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  await new Promise((r) => setTimeout(r, 20));
  game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 20));
  if (game.phase === 'CUTSCENE') {
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
    await new Promise((r) => setTimeout(r, 20));
  }

  // Equip a Magic Ring (`rng_05`) so we also exercise real Magic Rune casting + Item Mastery XP!
  game.slot.gold = 50000;
  game.ui.emit('BUY_ITEM', { itemId: 'rng_05' });
  await new Promise((r) => setTimeout(r, 15));

  // 3) Traverse 100% of MAX_LOOT_UPPER_ROUTE collecting every chest & pickup + slaying Raidriar ->
  //    unlocks `ach_now_stay_down`, `ach_waste_not_want_not`, and `ach_circle_of_life`!
  for (let idx = 0; idx < MAX_LOOT_UPPER_ROUTE.length; idx++) {
    const nid = MAX_LOOT_UPPER_ROUTE[idx];
    if (idx > 0) {
      advanceToCastleNode(game.slot, nid);
    }
    await game.enterNode(nid, { skipWalk: true });

    // Collect all spawned world pickups (gold bags & potions) + any free wooden chest before combat
    for (const p of [...game.sceneActors.worldProps]) {
      if (p.kind === 'gold' || p.kind === 'potion') {
        game.handleCollectWorldLoot(p.id, p.kind);
      } else if (p.kind === 'chest' && CASTLE_NODES[nid].chest?.type === 'free_wooden') {
        game.handleCollectWorldLoot(p.id, 'chest');
      }
    }

    if (CASTLE_NODES[nid].encounter) {
      await game.engageCurrentEncounter({ skipIntro: true });
      await slayActiveTitanWithComboStabAndMagic({
        useCombo: nid === 'NODE_01',
        useStab: nid === 'NODE_02',
        useMagic: nid === 'NODE_04'
      });
      await game.continueAfterVictoryModal();
      // Open non-auto guarded ornate chest (`chest_06` on `NODE_09`) once guard is slain!
      if (nid === 'NODE_09') {
        game.handleCollectWorldLoot('chest_06', 'chest');
      }
    }
  }
  assert.ok(game.slot.unlockedAchievements.ach_now_stay_down, '4/15 Now Stay Down!');
  assert.ok(game.slot.unlockedAchievements.ach_waste_not_want_not, '5/15 Waste Not, Want Not');
  assert.ok(game.slot.unlockedAchievements.ach_circle_of_life, '6/15 Circle of Life');
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });

  // 4) Ending A (`ach_not_in_kansas`) & Bloodline 5 (`ach_royal_bloodline`)
  await game.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
  game._showDiegeticThroneChoice();
  game.ui.emit('THRONE_CHOICE_JOIN', {});
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(game.slot.unlockedAchievements.ach_not_in_kansas, '7/15 Not In Kansas');
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });

  while (game.slot.bloodline < 5) {
    game.ui.emit('DEFEAT_NEXT_BLOODLINE', {});
    await new Promise((r) => setTimeout(r, 5));
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  }
  assert.ok(game.slot.unlockedAchievements.ach_royal_bloodline, '8/15 Royal Bloodline');

  // 5) 5x God King Kills (`ach_usurper`)
  while ((game.slot.godKingKillsTotal ?? 0) < 5) {
    await game.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
    await slayActiveTitanWithComboStabAndMagic();
    await game.continueAfterVictoryModal();
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  }
  assert.ok(game.slot.unlockedAchievements.ach_usurper, '9/15 Usurper');

  // 6) Buy The Infinity Blade (`wpn_43`) -> Activate Obelisk (`ach_prison_break`) -> Slay 3 Deathless Kings (`ach_king_slayer`) -> Slay Zero Mech & Archarin (`ach_all_good_things`)
  game.slot.gold = 900000;
  game.ui.emit('BUY_ITEM', { itemId: 'wpn_43' });
  await new Promise((r) => setTimeout(r, 15));

  await game.enterNode('NODE_14A', { skipWalk: true });
  game.handleCollectWorldLoot('obelisk_14a', 'obelisk');
  assert.ok(game.slot.unlockedAchievements.ach_prison_break, '10/15 Prison Break');
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });

  for (const cellNode of ['NODE_15', 'NODE_16', 'NODE_17']) {
    await game.enterNode(cellNode, { autoEngage: true, skipIntro: true });
    await slayActiveTitanWithComboStabAndMagic();
    await game.continueAfterVictoryModal();
  }
  assert.ok(game.slot.unlockedAchievements.ach_king_slayer, '11/15 King Slayer');

  await game.enterNode('NODE_18', { autoEngage: true, skipIntro: true });
  await slayActiveTitanWithComboStabAndMagic(); // Phase 1 Zero Mech -> Phase 2 Archarin cutscene
  await new Promise((r) => setTimeout(r, 20));
  if (game.phase === 'CUTSCENE') {
    game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
    await new Promise((r) => setTimeout(r, 20));
  }
  await slayActiveTitanWithComboStabAndMagic(); // Phase 2 Archarin
  await game.continueAfterVictoryModal();
  assert.ok(game.slot.unlockedAchievements.ach_all_good_things, '12/15 All Good Things...');
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });

  // 7) Start New Game+ (`Item^2` Re-Mastery + Bloodline Completion -> `ach_new_mastery`)
  game.ui.emit('START_NEW_GAME_PLUS', {});
  await new Promise((r) => setTimeout(r, 15));
  game.ui.emit('BLOODLINE_CARD_COMPLETE', {});
  await new Promise((r) => setTimeout(r, 15));
  game.slot.gold = 50000;
  game.ui.emit('INSTANT_MASTER_ITEM', { itemId: 'wpn_01' }); // Exercise NG+ Item^2 Mastery!
  await new Promise((r) => setTimeout(r, 10));
  game.ui.emit('DEFEAT_NEXT_BLOODLINE', {});
  await new Promise((r) => setTimeout(r, 10));
  game.ui.emit('CUTSCENE_COMPLETE', { skipped: true });
  assert.ok(game.slot.unlockedAchievements.ach_new_mastery, '13/15 New Mastery');

  // 8) Single-Player Survivor Arena Wave 10 (`ach_survivor`)
  await game.startSurvivorMode();
  for (let w = 1; w <= 10; w++) {
    if (w > 1) {
      await game._launchNextSurvivorWave();
    }
    await slayActiveTitanWithComboStabAndMagic();
  }
  assert.ok(game.slot.unlockedAchievements.ach_survivor, '14/15 Survivor');

  // 9) 1v1 Multiplayer 4-Round Match Win (`ach_titan_master`)
  await game.startMultiplayerMode({ autoStartRoundAsTitan: true });
  for (let r = 1; r <= 4; r++) {
    if (r > 1) {
      await game._launchMultiplayerRound();
    }
    game.combatFSM._applyTitanHitToPlayer(99999, 0, null, 'TITAN_WIN_ROUND');
    await new Promise((res) => setTimeout(res, 10));
  }
  assert.ok(game.slot.unlockedAchievements.ach_titan_master, '15/15 Titan Master');

  // 10) Final 15/15 Completeness, Toast Uniqueness & Achievements Modal Verification
  const summary = getAchievementProgressSummary(game.slot);
  assert.equal(summary.unlockedCount, 15, 'All 15 canonical achievements must unlock via live game actions');
  assert.equal(summary.totalCount, 15);
  assert.equal(summary.earnedPoints, TOTAL_ACHIEVEMENT_POINTS);
  assert.equal(toastedTitles.length, 15, `Expected exactly 15 unique live achievement toasts, got ${toastedTitles.length}`);

  game.ui.emit('OPEN_ACHIEVEMENTS', {});
  const achModal = uiRoot.querySelector('[data-achievements-modal]');
  assert.ok(achModal);
  assert.match(achModal.innerHTML, /Unlocked 15 \/ 15/);
  assert.doesNotMatch(achModal.innerHTML, />LOCKED<|>SECRET</);
  game.destroy();
});

test('14. 15-Wave Survivor Escalation (Persistent HP/Shield, Level-Up & Armor Heal, Scaling, ach_survivor) & 6-Titan 1v1 Multiplayer Lifecycle', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');
  const { DUEL_STATES } = await import('../public/js/combat/combat_fsm.js');

  const createHeadlessGameHarness = async (seed = 2026) => {
    const makeEl = (tag, doc) => {
      const el = {
        tagName: String(tag).toUpperCase(),
        ownerDocument: doc,
        className: '',
        id: '',
        textContent: '',
        style: { setProperty(k, v) { this[k] = v; } },
        dataset: {},
        attributes: new Map(),
        children: [],
        parentNode: null,
        listeners: new Map(),
        clientWidth: 1440,
        clientHeight: 900,
        width: 1440,
        height: 900,
        classList: {
          _s: new Set(),
          add(...t) { t.forEach((x) => this._s.add(x)); el.className = [...this._s].join(' '); },
          remove(...t) { t.forEach((x) => this._s.delete(x)); el.className = [...this._s].join(' '); },
          contains(t) { return this._s.has(t); },
          toggle(t, f) {
            const on = f !== undefined ? Boolean(f) : !this._s.has(t);
            if (on) this._s.add(t); else this._s.delete(t);
            el.className = [...this._s].join(' ');
            return on;
          }
        },
        setAttribute(k, v) {
          this.attributes.set(k, String(v));
          if (k.startsWith('data-')) {
            const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
            this.dataset[camel] = String(v);
          }
        },
        getAttribute(k) { return this.attributes.get(k) ?? null; },
        appendChild(ch) {
          if (!ch) return ch;
          ch.parentNode = this;
          if (!this.children.includes(ch)) this.children.push(ch);
          return ch;
        },
        append(...nodes) { nodes.forEach((n) => { if (n && typeof n === 'object') this.appendChild(n); }); },
        remove() {
          if (this.parentNode) {
            this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
            this.parentNode = null;
          }
        },
        addEventListener(ev, fn) {
          if (!this.listeners.has(ev)) this.listeners.set(ev, []);
          this.listeners.get(ev).push(fn);
        },
        removeEventListener() {},
        dispatchEvent(evt) {
          for (const fn of this.listeners.get(evt.type) || []) fn({ target: this, preventDefault() {}, stopPropagation() {}, ...evt });
        },
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 900, right: 1440, bottom: 900 }),
        getContext: (kind) => (kind === '2d' ? {
          clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {}, save() {}, restore() {}, fillRect() {}
        } : null),
        querySelectorAll(sel) {
          const out = [];
          const match = (node) => {
            if (sel.startsWith('[') && sel.endsWith(']')) {
              const inner = sel.slice(1, -1);
              const eqIdx = inner.indexOf('=');
              if (eqIdx < 0) return node.attributes.has(inner);
              const attr = inner.slice(0, eqIdx);
              const val = inner.slice(eqIdx + 1).replace(/^['"]|['"]$/g, '');
              return node.attributes.get(attr) === val;
            }
            if (sel.startsWith('.')) return node.classList.contains(sel.slice(1));
            if (sel.startsWith('#')) return node.id === sel.slice(1);
            return node.tagName === sel.toUpperCase();
          };
          const walk = (n) => {
            for (const c of n.children) {
              if (match(c)) out.push(c);
              walk(c);
            }
          };
          walk(this);
          return out;
        },
        querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
      };
      let _html = '';
      Object.defineProperty(el, 'innerHTML', {
        get: () => _html,
        set(v) {
          _html = String(v || '');
          el.children = [];
          const tagRegex = /<([a-zA-Z0-9-]+)([^>]*)>/g;
          let m;
          while ((m = tagRegex.exec(_html)) !== null) {
            const tagN = m[1];
            const attrs = m[2] || '';
            if (tagN.startsWith('/')) continue;
            const ch = makeEl(tagN, doc);
            const idM = attrs.match(/\bid="([^"]+)"/);
            if (idM) ch.id = idM[1];
            const clsM = attrs.match(/\bclass="([^"]+)"/);
            if (clsM) ch.classList.add(...clsM[1].split(/\s+/).filter(Boolean));
            const dataRegex = /\b(data-[a-zA-Z0-9-]+)(?:="([^"]*)")?/g;
            let dm;
            while ((dm = dataRegex.exec(attrs)) !== null) {
              ch.setAttribute(dm[1], dm[2] ?? '');
            }
            el.appendChild(ch);
          }
        }
      });
      return el;
    };

    const doc = {
      readyState: 'complete',
      documentElement: null,
      body: null,
      defaultView: {
        innerWidth: 1440,
        innerHeight: 900,
        devicePixelRatio: 1,
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent() {},
        requestAnimationFrame: () => 1,
        cancelAnimationFrame() {}
      },
      createElement: (tag) => makeEl(tag, doc),
      createElementNS: (_ns, tag) => makeEl(tag, doc),
      getElementById: (id) => doc.body?.querySelector(`#${id}`) || null,
      querySelector: (sel) => doc.body?.querySelector(sel) || null,
      querySelectorAll: (sel) => doc.body?.querySelectorAll(sel) || [],
      addEventListener() {},
      removeEventListener() {}
    };
    doc.documentElement = makeEl('html', doc);
    doc.body = makeEl('body', doc);
    doc.documentElement.appendChild(doc.body);
    const canvas = makeEl('canvas', doc);
    const uiRoot = makeEl('div', doc);
    doc.body.append(canvas, uiRoot);

    const mem = new Map();
    const storageBackend = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null),
      setItem: (k, v) => mem.set(k, String(v)),
      removeItem: (k) => mem.delete(k)
    };

    const game = new InfinityBladeGame({ canvas, uiRoot, storageBackend, rng: createSeededRng(seed) });
    await game.boot({ searchParams: '?skip_splash=1' });

    const toasts = [];
    const origToast = game.ui.showAchievementToast.bind(game.ui);
    game.ui.showAchievementToast = (title, points) => {
      toasts.push({ title, points });
      return origToast(title, points);
    };

    return { game, uiRoot, toasts };
  };

  const slayActiveWaveTitan = (game) => {
    game.combatFSM._enterBreakWindow('PARRY_BREAK', 3.5, 4);
    game.combatFSM.titan.hp = 1;
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
    game.advanceTime(2.85);
  };

  /* ========================================================================
   * PART A: 15-Wave Single-Player Survivor Escalation (Wave 1 -> Wave 15)
   * ======================================================================== */
  const { game, uiRoot, toasts } = await createHeadlessGameHarness(1515);
  completePrologueNormal(game.slot);

  // Start with all 4 starter items mastered so Battle XP does NOT trigger Level-Up on Waves 1..5,
  // isolating the strict IB1 Survivor zero-auto-heal invariant!
  game.slot.level = 10;
  game.slot.currentLevelXP = 0;
  game.slot.masteredItems = [...STARTER_OWNED_ITEMS];
  for (const starterId of STARTER_OWNED_ITEMS) {
    if (game.slot.itemProgress?.[starterId]) {
      game.slot.itemProgress[starterId].owned = true;
      game.slot.itemProgress[starterId].masteredCycle = game.slot.ngPlusCycle;
    }
  }

  await game.startSurvivorMode();
  assert.ok(game.survivorSession, 'startSurvivorMode() must initialize SurvivorArenaSession');
  assert.equal(game.slot.currentNodeId, 'ARENA_COLISEUM');
  assert.equal(game.combatFSM.mode, 'SURVIVAL');
  assert.equal(game.survivorSession.persistentHP, 600);
  assert.equal(game.combatFSM.player.hp, 600);
  assert.equal(game.combatFSM.player.shieldHP, 19);

  const waveTelemetry = [];
  let cumulativeExpectedGold = 0;

  for (let w = 1; w <= 15; w++) {
    if (w > 1) {
      await game._launchNextSurvivorWave();
    }

    const expectedWaveSpec = {
      wave: w,
      level: game.currentEncounterSpec.level,
      maxHP: game.currentEncounterSpec.maxHP,
      slashDamage: game.currentEncounterSpec.slashDamage,
      isBoss: game.currentEncounterSpec.isBoss
    };
    const isMilestone = w % 5 === 0;
    assert.equal(expectedWaveSpec.isBoss, isMilestone, `Wave ${w} milestone boss flag must match w % 5 === 0`);

    // Verify shield always enters every Survivor wave 100% refilled!
    assert.equal(
      game.combatFSM.player.shieldHP,
      game.combatFSM.player.maxShieldHP,
      `Wave ${w} must begin with 100% refilled Shield (${game.combatFSM.player.maxShieldHP})`
    );

    if (w >= 1 && w <= 5) {
      // Waves 1..5: Progressive chip damage & shield drain with ZERO Level-Up -> exact HP carry (zero auto-heal!)
      const preWaveExpectedHP = w === 1 ? 600 : 600 - (w - 1) * 55;
      assert.equal(
        game.combatFSM.player.hp,
        preWaveExpectedHP,
        `Wave ${w} must enter combat with exact persistent HP (${preWaveExpectedHP}) and zero auto-heal`
      );
      const postFightHP = 600 - w * 55;
      game.combatFSM.player.hp = postFightHP;
      game.combatFSM.player.shieldHP = 3; // Drain shield to 3 before victory; must refill to 100% after wave!
      if (w === 1) {
        game.combatFSM.superMeter = 0.64; // Super Meter must also carry across waves
      } else if (w === 2) {
        assert.ok(game.combatFSM.superMeter >= 0.64, 'Super Meter must carry forward across Survivor waves');
      }
      const goldBefore = game.slot.gold;
      slayActiveWaveTitan(game);
      await new Promise((r) => setTimeout(r, 5));

      const expectedWaveGold = Math.round((45 + 26 * expectedWaveSpec.level) * (isMilestone ? 1.5 : 1.0));
      cumulativeExpectedGold += expectedWaveGold;
      assert.equal(game.slot.gold - goldBefore, expectedWaveGold, `Wave ${w} gold payout formula mismatch`);
      assert.equal(game.survivorSession.persistentHP, postFightHP, `Wave ${w} must NOT auto-heal missing HP`);
      assert.equal(game.survivorSession.shieldHP, game.combatFSM.player.maxShieldHP, `Wave ${w} must refill Shield 100%`);
      assert.equal(game.phase, 'ARENA_PVP', `After Wave ${w}, game must enter ARENA_PVP Survivor Banner`);
    } else if (w === 6) {
      // Wave 6: Equip unmastered ring right below Level-Up threshold -> Level-Up triggers 100% Full HP Heal!
      assert.equal(game.combatFSM.player.hp, 325, 'Wave 6 enters at Wave 5 damaged HP (325)');
      game.slot.ownedItems.push('rng_05');
      if (game.slot.itemProgress?.rng_05) {
        game.slot.itemProgress.rng_05.owned = true;
        game.slot.itemProgress.rng_05.xp = 0;
        game.slot.itemProgress.rng_05.masteredCycle = -1;
      }
      game.slot.equipped.ring = 'rng_05';
      game.slot.currentLevelXP = xpRequiredForNextLevel(game.slot.level) - 1;
      game.combatFSM.player.hp = 210;
      const lvlBefore = game.slot.level;
      const goldBefore = game.slot.gold;

      slayActiveWaveTitan(game);
      await new Promise((r) => setTimeout(r, 5));

      const expectedWaveGold = Math.round(45 + 26 * expectedWaveSpec.level);
      cumulativeExpectedGold += expectedWaveGold;
      assert.equal(game.slot.gold - goldBefore, expectedWaveGold);
      assert.ok(game.slot.level > lvlBefore, 'Wave 6 must trigger Siris Level-Up');
      assert.equal(
        game.survivorSession.persistentHP,
        computePlayerTotals(game.slot).maxHP,
        'Level-Up during Survivor Mode MUST restore persistentHP to 100% MaxHP!'
      );
      // Lock ring mastery so Waves 7..15 do not unexpectedly level up again
      game.slot.masteredItems.push('rng_05');
      if (game.slot.itemProgress?.rng_05) {
        game.slot.itemProgress.rng_05.masteredCycle = game.slot.ngPlusCycle;
      }
    } else if (w === 7) {
      // Wave 7: Take damage -> verify inter-wave Store weapon buy does NOT heal, while Armor buy DOES 100% heal!
      game.combatFSM.player.hp = 290;
      const goldBefore = game.slot.gold;
      slayActiveWaveTitan(game);
      await new Promise((r) => setTimeout(r, 5));

      const expectedWaveGold = Math.round(45 + 26 * expectedWaveSpec.level);
      cumulativeExpectedGold += expectedWaveGold;
      assert.equal(game.slot.gold - goldBefore, expectedWaveGold);
      assert.equal(game.survivorSession.persistentHP, 290, 'Wave 7 must preserve 290 HP before Store');

      // Open Store between Wave 7 and Wave 8
      game.ui.emit('SURVIVOR_OPEN_STORE', {});
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(game.phase, 'STORE');

      game.slot.gold += 50000;
      cumulativeExpectedGold += 50000;
      // 1) Buying a Weapon (`wpn_02`) must NOT heal missing HP!
      game.ui.emit('BUY_ITEM', { itemId: 'wpn_02' });
      await new Promise((r) => setTimeout(r, 10));
      game.slot.masteredItems.push('wpn_02');
      if (game.slot.itemProgress?.wpn_02) {
        game.slot.itemProgress.wpn_02.masteredCycle = game.slot.ngPlusCycle;
      }
      assert.equal(game.survivorSession.persistentHP, 290, 'Buying a Weapon between Survivor waves must NOT heal HP');

      // 2) Buying & auto-equipping new Armor (`arm_02`) MUST restore 100% of upgraded MaxHP!
      game.ui.emit('BUY_ITEM', { itemId: 'arm_02' });
      await new Promise((r) => setTimeout(r, 10));
      game.slot.masteredItems.push('arm_02');
      if (game.slot.itemProgress?.arm_02) {
        game.slot.itemProgress.arm_02.masteredCycle = game.slot.ngPlusCycle;
      }
      const upgradedMaxHP = computePlayerTotals(game.slot).maxHP;
      assert.ok(upgradedMaxHP > 600, 'Equipping arm_02 must increase MaxHP');
      assert.equal(
        game.survivorSession.persistentHP,
        upgradedMaxHP,
        'Buying & equipping new Armor between Survivor waves MUST restore 100% MaxHP!'
      );

      game.ui.emit('CLOSE_CHARACTER_HUB', {});
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(game.phase, 'ARENA_PVP');
    } else {
      // Waves 8..15: Continuous endurance descent through Milestone Boss Waves 10 & 15!
      const expectedStartHP = game.survivorSession.persistentHP;
      assert.equal(game.combatFSM.player.hp, expectedStartHP, `Wave ${w} must carry exact persistentHP`);
      const nextHP = Math.max(120, expectedStartHP - 35);
      game.combatFSM.player.hp = nextHP;
      game.combatFSM.player.shieldHP = 2;

      if (w === 9) {
        assert.ok(!game.slot.unlockedAchievements.ach_survivor, 'ach_survivor must remain locked before Wave 10');
      }

      const goldBefore = game.slot.gold;
      slayActiveWaveTitan(game);
      await new Promise((r) => setTimeout(r, 5));

      const expectedWaveGold = Math.round((45 + 26 * expectedWaveSpec.level) * (isMilestone ? 1.5 : 1.0));
      cumulativeExpectedGold += expectedWaveGold;
      assert.equal(game.slot.gold - goldBefore, expectedWaveGold, `Wave ${w} gold scaling mismatch`);
      assert.equal(game.survivorSession.persistentHP, nextHP, `Wave ${w} must persist ${nextHP} HP without auto-heal`);
      assert.equal(game.survivorSession.shieldHP, game.combatFSM.player.maxShieldHP, `Wave ${w} must refill 100% Shield`);

      if (w === 9) {
        assert.ok(!game.slot.unlockedAchievements.ach_survivor, 'ach_survivor must NOT unlock on Wave 9');
      }
      if (w === 10) {
        assert.ok(game.slot.unlockedAchievements.ach_survivor, 'ach_survivor MUST unlock upon clearing Wave 10');
        assert.ok(toasts.some((t) => t.title === 'Survivor'), 'Clearing Wave 10 must fire live Survivor achievement toast');
      }
    }

    waveTelemetry.push({
      wave: w,
      level: expectedWaveSpec.level,
      maxHP: expectedWaveSpec.maxHP,
      slashDamage: expectedWaveSpec.slashDamage,
      isMilestone
    });
  }

  // Verify strict Wave 1 -> Wave 15 monotonic scaling & Milestone Boss (Waves 5, 10, 15) spikes
  assert.equal(waveTelemetry.length, 15);
  for (let i = 1; i < waveTelemetry.length; i++) {
    const prev = waveTelemetry[i - 1];
    const curr = waveTelemetry[i];
    assert.ok(
      curr.level > prev.level,
      `Survivor Wave ${curr.wave} level (${curr.level}) must strictly exceed Wave ${prev.wave} (${prev.level})`
    );
    assert.ok(
      curr.slashDamage > prev.slashDamage,
      `Survivor Wave ${curr.wave} slashDamage (${curr.slashDamage}) must strictly exceed Wave ${prev.wave} (${prev.slashDamage})`
    );
    if (!prev.isMilestone) {
      assert.ok(
        curr.maxHP > prev.maxHP,
        `Survivor Wave ${curr.wave} maxHP (${curr.maxHP}) must exceed non-milestone Wave ${prev.wave} (${prev.maxHP})`
      );
    }
  }
  assert.deepEqual(
    waveTelemetry.filter((x) => x.isMilestone).map((x) => x.wave),
    [5, 10, 15],
    'Exactly Waves 5, 10, and 15 must be Milestone Boss waves in a 15-wave escalation'
  );
  assert.equal(game.slot.bestSurvivorWave, 15, 'bestSurvivorWave must record all 15 cleared waves');
  assert.equal(game.slot.bestSurvivorGold, game.survivorSession.arenaGoldEarned);
  assert.ok(game.survivorSession.arenaGoldEarned > 5000, '15-wave Survivor run must accumulate substantial Arena Gold');
  game.destroy();

  /* ========================================================================
   * PART B: 6-Titan 1v1 Multiplayer Round Lifecycle, Fury Skulls & Comeback Gold
   * ======================================================================== */
  const { game: mpGame, uiRoot: mpUiRoot, toasts: mpToasts } = await createHeadlessGameHarness(2028);
  completePrologueNormal(mpGame.slot);

  // 1) Verify canonical Cycle 08 6-Titan playable roster integrity (`MP_PLAYABLE_TITANS`)
  assert.equal(MP_PLAYABLE_TITANS.length, 6, '1v1 Multiplayer must expose all 6 iconic playable Titans');
  assert.deepEqual(
    MP_PLAYABLE_TITANS.map((t) => t.titanId),
    ['titan_01', 'titan_09', 'titan_11', 'titan_14', 'titan_17', 'titan_26'],
    'MP_PLAYABLE_TITANS must expose Hedge Knight, Horned Guardian, Inferno Paladin, Brute, The Dark Knight, and Iron Golem'
  );
  assert.deepEqual(MP_PLAYABLE_TITANS.map((t) => t.tier), [1, 2, 3, 4, 5, 6], 'Playable Titan tiers must be 1..6');
  assert.equal(MP_PLAYABLE_TITANS[0].unlockGold, 0, 'Tier 1 Hedge Knight (titan_01) must be unlocked free (0 Gold)');

  // 2) Boot Multiplayer Lobby & test selecting + spawning ALL 6 Playable Titans!
  await mpGame.startMultiplayerMode();
  assert.equal(mpGame.phase, 'ARENA_PVP');
  assert.equal(mpGame.mpMatch.stabCirclesEnabled, false, 'Stab circles must be disabled in 1v1 Multiplayer');

  const lobbyButtons = mpUiRoot.querySelectorAll('[data-pick-titan]');
  assert.equal(lobbyButtons.length, 6, 'MP_LOBBY must render all 6 [data-pick-titan] cards');
  assert.deepEqual(
    lobbyButtons.map((b) => b.getAttribute('data-pick-titan')),
    ['titan_01', 'titan_09', 'titan_11', 'titan_14', 'titan_17', 'titan_26']
  );

  mpGame.mpMatch.titanGold = 50000;
  for (const titanSpec of MP_PLAYABLE_TITANS) {
    mpGame.ui.emit('ARENA_SELECT_TITAN', { titanId: titanSpec.titanId });
    assert.equal(
      mpGame.mpMatch.getActivePlayableTitanSpec().titanId,
      titanSpec.titanId,
      `ARENA_SELECT_TITAN must select ${titanSpec.titanId} (Tier ${titanSpec.tier})`
    );
    assert.ok(
      mpGame.mpMatch.unlockedTitanIds.has(titanSpec.titanId),
      `${titanSpec.titanId} must be recorded in mpMatch.unlockedTitanIds`
    );
    assert.ok(mpGame.mpUnlockedTiers.has(titanSpec.tier), `Tier ${titanSpec.tier} must be recorded in mpUnlockedTiers`);

    mpGame.ui.emit('ARENA_START_ROUND', { role: 'TITAN', titanId: titanSpec.titanId });
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(mpGame.slot.currentNodeId, 'ARENA_COLISEUM');
    assert.equal(mpGame.phase, 'ARENA_PVP');
    assert.equal(mpGame.combatFSM.mode, 'ARENA_PVP');
    assert.equal(
      mpGame.combatFSM.titan.id,
      titanSpec.titanId,
      `Round spawn must instantiate authentic ${titanSpec.titanId} (${titanSpec.name})`
    );
    assert.ok(mpGame.sceneActors.titan, `3D GLB actor must be spawned for ${titanSpec.titanId}`);
    assert.ok(mpGame.arenaTitanCtrl, `ArenaTitanController must be active for ${titanSpec.titanId}`);
  }

  // 3) Verify Fury Skull accrual, stun-window shaving (-0.12s/skull), and escalating T1 / T2 / T3 Fury Specials!
  for (const targetTier of [1, 2, 3]) {
    mpGame.arenaTitanCtrl.resetRound();
    mpGame.combatFSM._enterState(DUEL_STATES.BREAK_STUN_WINDOW, 3.0);
    const initialStun = mpGame.combatFSM.stateTimerSec;
    const skullsNeeded = targetTier * 3;

    for (let s = 0; s < skullsNeeded; s++) {
      const sk = mpGame.arenaTitanCtrl.spawnDamageSkull(1440, 900);
      mpGame.ui.emit('TITAN_TAP_FURY_SKULL', { skullId: sk.id });
    }

    assert.equal(mpGame.arenaTitanCtrl.furyPoints, skullsNeeded, `Popping ${skullsNeeded} skulls must accrue ${skullsNeeded} furyPoints`);
    assert.equal(mpGame.arenaTitanCtrl.furyTier, targetTier, `${skullsNeeded} furyPoints must reach Fury Tier T${targetTier}`);
    assert.ok(
      mpGame.combatFSM.stateTimerSec < initialStun - (skullsNeeded * 0.12 - 0.02),
      `Popping ${skullsNeeded} Fury Skulls must shave Titan stun duration`
    );

    // Return to NEUTRAL_STANDOFF and unleash Fury Tier Special (`T1` / `T2` / `T3`)!
    mpGame.combatFSM._enterState(DUEL_STATES.NEUTRAL_STANDOFF, 0);
    mpGame.ui.emit('TITAN_TRIGGER_FURY_COMBO', { tier: targetTier });
    assert.equal(mpGame.arenaTitanCtrl.furyTier, 0, `Triggering T${targetTier} Fury Special must consume Fury charge`);
    assert.equal(
      mpGame.combatFSM.state,
      DUEL_STATES.TITAN_WINDUP,
      `Triggering T${targetTier} Fury Special must launch active Titan attack chain`
    );
    assert.ok(
      mpGame.combatFSM.activeChain.length >= targetTier + 1 || mpGame.combatFSM.activeChain.length >= 1,
      `T${targetTier} Fury Special must populate non-empty unparryable swing chain`
    );
    assert.equal(mpGame.combatFSM.currentSwing.parryable, false, `T${targetTier} Fury Special opener must be unparryable`);
  }

  // 4) Full Best-of-7 (First-to-4) Competitive Match Lifecycle, Comeback Gold & `ach_titan_master`!
  await mpGame.startMultiplayerMode();
  assert.equal(mpGame.mpMatch.round, 1);
  assert.equal(mpGame.mpMatch.knightWins, 0);
  assert.equal(mpGame.mpMatch.titanWins, 0);
  assert.equal(mpGame.mpMatch.knightGold, 500);
  assert.equal(mpGame.mpMatch.titanGold, 500);

  // Rounds 1 & 2: Knight wins -> Titan (loser) receives ~25% HIGHER Comeback Gold (`500 + 440*R > 400 + 350*R`)!
  for (let r = 1; r <= 2; r++) {
    const kGoldBefore = mpGame.mpMatch.knightGold;
    const tGoldBefore = mpGame.mpMatch.titanGold;
    await mpGame._launchMultiplayerRound();
    slayActiveWaveTitan(mpGame);
    await new Promise((res) => setTimeout(res, 15));

    const kEarned = mpGame.mpMatch.knightGold - kGoldBefore;
    const tEarned = mpGame.mpMatch.titanGold - tGoldBefore;
    assert.equal(kEarned, 400 + 350 * r, `Round ${r} Knight winner payout mismatch`);
    assert.equal(tEarned, 500 + 440 * r, `Round ${r} Titan Comeback Gold loser payout mismatch`);
    assert.ok(tEarned > kEarned * 1.24, `Round ${r} Comeback Gold (${tEarned}) must exceed Winner Gold (${kEarned}) by ~25%`);
    assert.equal(mpGame.mpMatch.knightWins, r);
    assert.equal(mpGame.mpMatch.titanWins, 0);
    assert.equal(mpGame.phase, 'ARENA_PVP', `After Round ${r}, match must return to inter-round MP_LOBBY`);
  }

  // Spend Comeback Gold in Lobby before Round 3 to unlock Tier 2 & Tier 4 playable Titans from `MP_PLAYABLE_TITANS`!
  assert.ok(mpGame.mpMatch.titanGold > mpGame.mpMatch.knightGold, 'Trailing Titan must hold more total Arena Gold than leading Knight');
  const comebackSpec = MP_PLAYABLE_TITANS[3]; // Tier 4 Brute (1250 Gold — affordable via Comeback Gold!)
  mpGame.ui.emit('ARENA_SELECT_TITAN', { titanId: comebackSpec.titanId });
  assert.equal(mpGame.mpMatch.getActivePlayableTitanSpec().titanId, comebackSpec.titanId);

  // Rounds 3, 4, 5, 6: Titan stages a 4-round reverse-sweep comeback (`0-2 -> 4-2`) -> unlocks `ach_titan_master`!
  for (let r = 3; r <= 6; r++) {
    const kGoldBefore = mpGame.mpMatch.knightGold;
    const tGoldBefore = mpGame.mpMatch.titanGold;
    await mpGame._launchMultiplayerRound();
    assert.equal(mpGame.combatFSM.titan.id, comebackSpec.titanId);

    if (r < 6) {
      assert.ok(!mpGame.slot.unlockedAchievements.ach_titan_master, `ach_titan_master must not unlock before 4th Titan round win (R${r})`);
    }

    mpGame.combatFSM._applyTitanHitToPlayer(99999, 0, null, `TITAN_COMEBACK_R${r}`);
    await new Promise((res) => setTimeout(res, 15));

    const tEarned = mpGame.mpMatch.titanGold - tGoldBefore;
    const kEarned = mpGame.mpMatch.knightGold - kGoldBefore;
    assert.equal(tEarned, 400 + 350 * r, `Round ${r} Titan winner payout mismatch`);
    assert.equal(kEarned, 500 + 440 * r, `Round ${r} Knight Comeback Gold loser payout mismatch`);
    assert.ok(kEarned > tEarned * 1.24, `Round ${r} Knight Comeback Gold (${kEarned}) must exceed Titan Winner Gold (${tEarned})`);
  }

  assert.equal(mpGame.mpMatch.knightWins, 2);
  assert.equal(mpGame.mpMatch.titanWins, 4, 'First-to-4 wins ends the Best-of-7 match at 4-2');
  assert.equal(mpGame.mpMatch.matchWinner, 'titan');
  assert.equal(mpGame.slot.multiplayerMatchesWon, 1);
  assert.ok(mpGame.slot.unlockedAchievements.ach_titan_master, 'Winning 4 rounds as Titan MUST unlock ach_titan_master');
  assert.ok(mpToasts.some((t) => t.title === 'Titan Master'), 'Winning 1v1 match must fire live Titan Master toast');
  mpGame.destroy();
});

test('15. Cycle 11 50-Bloodline Generational Endurance, NewGame+ (Item^2 / Item^3) Multi-Mastery & 5-Slot Corrupted-Save Self-Healing Gate', async () => {
  // Verify `public/js/world/save_system.js` barrel re-exports 1:1 with `public/js/game/save_system.js`
  const worldSaveMod = await import('../public/js/world/save_system.js');
  assert.equal(worldSaveMod.SaveSystem, SaveSystem);
  assert.equal(worldSaveMod.CURRENT_SAVE_SCHEMA_VERSION, CURRENT_SAVE_SCHEMA_VERSION);

  const memMap = new Map();
  const rawBackend = {
    getItem: (k) => (memMap.has(k) ? memMap.get(k) : null),
    setItem: (k, v) => memMap.set(String(k), String(v)),
    removeItem: (k) => memMap.delete(String(k)),
    clear: () => memMap.clear(),
  };

  const saveSys = new SaveSystem(rawBackend);

  // Initialize all 5 slots with distinct sentinel lineages to verify strict 5-slot isolation!
  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    const s = saveSys.getOrCreateSlot(i, `Sentinel Lineage ${i + 1}`);
    completePrologueNormal(s);
    s.gold = (i + 1) * 11_111;
    s.bloodline = i + 1;
    saveSys.saveSlot(i, s);
  }

  const walkUpperRouteToThrone = (s) => {
    for (let idx = 0; idx < MAX_LOOT_UPPER_ROUTE.length; idx++) {
      const nid = MAX_LOOT_UPPER_ROUTE[idx];
      if (idx > 0) advanceToCastleNode(s, nid);
      if (nid !== 'NODE_11' && CASTLE_NODES[nid].encounter) {
        recordNodeVictory(s, nid);
      }
    }
  };

  const walkDungeonRouteToRebirth = (s) => {
    if (s.bloodline < 2) {
      handlePlayerDeath(s); // Ensure Well shortcut (Bloodline >= 2) is open
    }
    s.ownedItems = [...new Set([...s.ownedItems, 'wpn_43'])];
    s.itemProgress.wpn_43.owned = true;
    s.equipped.weapon = 'wpn_43';

    for (const step of ['NODE_01', 'NODE_02', 'NODE_12', 'NODE_13', 'NODE_14A']) {
      if (step !== 'NODE_01') advanceToCastleNode(s, step);
      if (CASTLE_NODES[step].encounter) recordNodeVictory(s, step);
    }
    assert.equal(activateObeliskInDungeon(s).unlocked, true);
    for (const cell of ['NODE_15', 'NODE_16', 'NODE_17']) {
      advanceToCastleNode(s, cell);
      recordNodeVictory(s, cell);
      advanceToCastleNode(s, 'NODE_14A');
    }
    advanceToCastleNode(s, 'NODE_18');
  };

  /* ========================================================================
   * PART A: 50-Bloodline Generational Endurance (BL 1 -> BL 50) on Slot 0
   * ======================================================================== */
  let slot0 = saveSys.loadSlot(0);
  slot0.gold = 0;
  slot0.bloodline = 1;
  beginCastleRun(slot0, { seed: 5001 });

  let prevNode01Level = 0;
  for (let bl = 1; bl <= 50; bl++) {
    assert.equal(slot0.bloodline, bl, `Expected Bloodline ${bl}`);

    const enc01 = computeNodeEncounterSpec('NODE_01', slot0);
    const enc06 = computeNodeEncounterSpec('NODE_06', slot0);
    const enc11 = computeNodeEncounterSpec('NODE_11', slot0);

    for (const [label, spec] of [['NODE_01', enc01], ['NODE_06', enc06], ['NODE_11', enc11]]) {
      assert.ok(Number.isFinite(spec.level) && spec.level >= 1, `BL ${bl} ${label} level must be finite >= 1`);
      assert.ok(Number.isFinite(spec.maxHP) && spec.maxHP > 0, `BL ${bl} ${label} maxHP must be finite > 0`);
      assert.ok(Number.isFinite(spec.slashDamage) && spec.slashDamage > 0, `BL ${bl} ${label} slashDamage must be finite > 0`);
    }
    assert.ok(enc01.level >= prevNode01Level, `NODE_01 Titan level must scale non-decreasingly at BL ${bl}`);
    prevNode01Level = enc01.level;

    // Simulate genuine battle XP & gold accrual on every generation
    const xpRes = distributeBattleXPToLoadout(slot0, 850 + bl * 120);
    const goldDrop = computeBattleGoldDrop({
      titanLevel: enc06.level,
      bloodline: bl,
      ngPlusCycle: slot0.ngPlusCycle,
    });
    slot0.gold += goldDrop;

    assert.ok(Number.isFinite(slot0.gold) && slot0.gold >= 0, `BL ${bl} gold must be finite non-negative`);
    assert.ok(Number.isFinite(slot0.currentLevelXP) && slot0.currentLevelXP >= 0, `BL ${bl} XP must be finite non-negative`);
    assert.ok(Number.isFinite(xpRes.levelUpSummary.maxHP) && xpRes.levelUpSummary.maxHP >= 600);

    // Persist & reload every 5 Bloodlines to exercise 50-generation serialization round-trips
    if (bl % 5 === 0) {
      saveSys.saveSlot(0, slot0);
      slot0 = saveSys.loadSlot(0);
    }

    if (bl < 50) {
      if (bl % 9 === 0) {
        // Slay Raidriar (Ending B) along full upper castle DAG on BL 9, 18, 27, 36, 45 -> 5x God King kills!
        walkUpperRouteToThrone(slot0);
        completeGodKingVictory(slot0);
      } else if (bl === 10) {
        // Exercise Ending A ("Join Me") on BL 10
        walkUpperRouteToThrone(slot0);
        resolveGodKingMidFightChoice(slot0, 'CHOICE_JOIN_RAIDRIAR');
      } else {
        // Generational death & descendant succession
        handlePlayerDeath(slot0);
      }
    }
  }

  assert.equal(slot0.bloodline, 50, 'Must reach Bloodline 50 cleanly');
  assert.equal(slot0.godKingKills, 5, 'Must accumulate 5 God King kills across 50-Bloodline climb');
  assert.ok(slot0.unlockedAchievements.ach_royal_bloodline, 'BL 50 climb must unlock Royal Bloodline');
  assert.ok(slot0.unlockedAchievements.ach_usurper, '5 God King kills must unlock Usurper');

  // Verify `wpn_01` (Steel Sword) is mastered in Original Game Cycle 0 (`Item^1`, `masteryCount === 1`)
  if (!isItemMasteredInCycle(slot0, 'wpn_01')) {
    slot0.gold += 50_000;
    masterItemWithGold(slot0, 'wpn_01');
  }
  assert.equal(isItemMasteredInCycle(slot0, 'wpn_01'), true);
  assert.equal(slot0.itemProgress.wpn_01.masteryCount, 1, 'Cycle 0 mastery must record masteryCount === 1 (Item^1)');
  const baseWpn01TargetXP = getItemMasteryTargetXP('wpn_01', 0);

  /* ========================================================================
   * PART B: Ending C -> NewGame+ Cycle 1 (Item^2) -> NewGame+ Cycle 2 (Item^3)
   * ======================================================================== */
  walkDungeonRouteToRebirth(slot0);

  const endC0 = completeRebirthChamberVictory(slot0);
  assert.equal(endC0.endingCode, 'ENDING_C');
  assert.equal(slot0.newGamePlusEligible, true);

  const levelBeforeNG1 = slot0.level;
  const ng1 = startNewGamePlus(slot0);
  assert.equal(ng1.ngPlusCycle, 1);
  assert.equal(slot0.ngPlusCycle, 1);
  assert.equal(slot0.bloodline, 1);
  assert.equal(slot0.gold, 0, 'NewGame+ Cycle 1 resets gold to 0');
  assert.equal(slot0.level, levelBeforeNG1, 'NewGame+ Cycle 1 preserves Character Level from BL 50');
  assert.equal(
    getItemMasteryTargetXP('wpn_01', 1),
    baseWpn01TargetXP * 2,
    'NG+ Cycle 1 (Item^2) mastery XP target must be 2x BaseMasteryXP'
  );
  assert.equal(
    isItemMasteredInCycle(slot0, 'wpn_01'),
    false,
    'wpn_01 must reset per-cycle mastery flag for Item^2 re-mastery in NG+ Cycle 1'
  );
  assert.equal(slot0.itemProgress.wpn_01.everMastered, true, 'Historical everMastered flag must persist into NG+');

  // Re-master `wpn_01` in NG+ Cycle 1 (`Item^2`) -> must award +1 Skill Point!
  const spBeforeNG1Master = slot0.unspentSkillPoints;
  slot0.gold = 200_000;
  const mResNG1 = masterItemWithGold(slot0, 'wpn_01');
  assert.equal(mResNG1.ok, true);
  assert.equal(isItemMasteredInCycle(slot0, 'wpn_01'), true);
  assert.equal(slot0.itemProgress.wpn_01.masteryCount, 2, 'Re-mastering in NG+ Cycle 1 must reach Item^2 (masteryCount === 2)');
  assert.ok(
    slot0.unspentSkillPoints >= spBeforeNG1Master + 1,
    'Item^2 re-mastery in NG+ Cycle 1 must award at least +1 Skill Point'
  );

  // Traverse Dungeon in NG+ Cycle 1 -> Ending C -> Enter NewGame+ Cycle 2 (`Item^3`)!
  walkDungeonRouteToRebirth(slot0);
  completeRebirthChamberVictory(slot0);
  const ng2 = startNewGamePlus(slot0);
  assert.equal(ng2.ngPlusCycle, 2);
  assert.equal(slot0.ngPlusCycle, 2);
  assert.ok(ng2.ngPlusStoreItemsUnlocked.includes('wpn_52'), 'NG+ Cycle 2 must unlock Shard (wpn_52)');
  assert.equal(
    getItemMasteryTargetXP('wpn_01', 2),
    baseWpn01TargetXP * 3,
    'NG+ Cycle 2 (Item^3) mastery XP target must be 3x BaseMasteryXP'
  );
  assert.equal(isItemMasteredInCycle(slot0, 'wpn_01'), false, 'wpn_01 must reset for Item^3 re-mastery in NG+ Cycle 2');

  const spBeforeNG2Master = slot0.unspentSkillPoints;
  slot0.gold = 350_000;
  const mResNG2 = masterItemWithGold(slot0, 'wpn_01');
  assert.equal(mResNG2.ok, true);
  assert.equal(isItemMasteredInCycle(slot0, 'wpn_01'), true);
  assert.equal(slot0.itemProgress.wpn_01.masteryCount, 3, 'Re-mastering in NG+ Cycle 2 must reach Item^3 (masteryCount === 3)');
  assert.ok(
    slot0.unspentSkillPoints >= spBeforeNG2Master + 1,
    'Item^3 re-mastery in NG+ Cycle 2 must award +1 Skill Point'
  );
  saveSys.saveSlot(0, slot0);

  // Verify Slots 1..4 remained 100% isolated during Slot 0's 50-Bloodline + NG+^2 + NG+^3 marathon!
  for (let i = 1; i < MAX_SAVE_SLOTS; i++) {
    const untouched = saveSys.loadSlot(i);
    assert.equal(untouched.slotLabel, `Sentinel Lineage ${i + 1}`);
    assert.equal(untouched.gold, (i + 1) * 11_111, `Slot ${i} gold must remain strictly isolated`);
    assert.equal(untouched.bloodline, i + 1, `Slot ${i} bloodline must remain strictly isolated`);
  }

  /* ========================================================================
   * PART C: JSON Export/Import & Corrupted localStorage Self-Healing Gate
   * ======================================================================== */
  const exportedSlot0 = saveSys.exportSlotJSON(0);
  assert.ok(typeof exportedSlot0 === 'string' && exportedSlot0.includes('"ngPlusCycle": 2'));
  const impRes = saveSys.importSlotJSON(2, exportedSlot0);
  assert.equal(impRes.ok, true);
  assert.equal(impRes.slot.ngPlusCycle, 2);
  assert.equal(impRes.slot.itemProgress.wpn_01.masteryCount, 3);

  // Malformed JSON import must fail gracefully without throwing or corrupting Slot 2!
  const badImp = saveSys.importSlotJSON(2, '{"slot": {"gold": 123, TRUNCATED_GARBAGE');
  assert.equal(badImp.ok, false);
  assert.equal(saveSys.loadSlot(2).ngPlusCycle, 2, 'Failed import must leave existing Slot 2 intact');

  // Export full 5-slot backup bundle before injecting severe storage corruption
  const backupBundle = saveSys.exportAllSlotsBundleJSON();
  assert.equal(saveSys.importAllSlotsBundleJSON('<<<broken_bundle').ok, false);

  // Inject 4 distinct severe corruptions into Slots 0..3 + Global Settings, leaving Slot 4 as clean control!
  rawBackend.setItem(`${SAVE_STORAGE_PREFIX}0`, '{"slotIndex":0,"gold":999999,"equipped":{"weapon":"wpn_TRUNCATED');
  rawBackend.setItem(
    `${SAVE_STORAGE_PREFIX}1`,
    JSON.stringify({
      schemaVersion: 1,
      slotIndex: 1,
      prologueCompleted: true,
      mode: 'InvalidBrokenMode',
      bloodline: -999,
      ngPlusCycle: -4,
      level: -15,
      gold: -88888,
      currentLevelXP: 'not_a_number',
      unspentSkillPoints: -30,
      allocatedStats: { health: -50, attack: 'NaN', shield: null, magic: 999999999 },
      equipped: { weapon: 'wpn_deleted_999', shield: 'wpn_01', helmet: 42, armor: null, ring: 'shd_01' },
      itemProgress: 'corrupted_table',
      currentNodeId: 'NODE_DOES_NOT_EXIST',
      currentHP: -500,
      superMeter: 9999,
    })
  );
  rawBackend.setItem(`${SAVE_STORAGE_PREFIX}2`, '"just_a_primitive_string"');
  rawBackend.setItem(
    `${SAVE_STORAGE_PREFIX}3`,
    JSON.stringify({
      schemaVersion: 1,
      prologueCompleted: true,
      bloodline: 7,
      gold: 4200,
      level: 12,
      // Missing itemProgress, unlockFlags, potions, soulCellsCleared, currentRun
    })
  );
  rawBackend.setItem(GLOBAL_SETTINGS_KEY, '{corrupt_global_settings_json');

  // Verify `loadGlobalSettings()`, `listSlots()`, and `loadSlot(0..4)` NEVER throw and self-heal every slot!
  const healedSettings = saveSys.loadGlobalSettings();
  assert.equal(healedSettings.musicVolume, 0.85);
  assert.equal(healedSettings.dodgeButtonScale, 1.0);

  const listed = saveSys.listSlots();
  assert.equal(listed.length, MAX_SAVE_SLOTS);

  for (let i = 0; i < MAX_SAVE_SLOTS; i++) {
    const recovered = saveSys.loadSlot(i);
    assert.ok(recovered, `Slot ${i} must recover to a valid SaveSlotState`);
    assert.equal(recovered.schemaVersion, CURRENT_SAVE_SCHEMA_VERSION);
    assert.ok(Number.isFinite(recovered.gold) && recovered.gold >= 0, `Slot ${i} gold must be finite >= 0`);
    assert.ok(Number.isFinite(recovered.level) && recovered.level >= 1, `Slot ${i} level must be finite >= 1`);
    assert.ok(Number.isFinite(recovered.currentLevelXP) && recovered.currentLevelXP >= 0);
    assert.ok(Number.isFinite(recovered.currentHP) && recovered.currentHP >= 1 && recovered.currentHP <= recovered.maxHP);
    assert.ok(Boolean(CASTLE_NODES[recovered.currentNodeId]), `Slot ${i} currentNodeId must be valid`);
    const totals = computePlayerTotals(recovered);
    assert.ok(Number.isFinite(totals.maxHP) && totals.maxHP >= 600);
    assert.ok(Number.isFinite(totals.rawPhysicalDamage) && totals.rawPhysicalDamage >= 14);
  }

  // Verify specific repairs: Slot 1 clamped negative bloodline to -10 & repaired weapon to starter, Slot 3 migrated v1->v2, Slot 4 stayed untouched!
  const rec1 = saveSys.loadSlot(1);
  assert.equal(rec1.bloodline, -10);
  assert.equal(rec1.gold, 0);
  assert.equal(rec1.equipped.weapon, 'wpn_01');
  assert.equal(rec1.equipped.ring, null);

  const rec3 = saveSys.loadSlot(3);
  assert.equal(rec3.bloodline, 7);
  assert.equal(rec3.gold, 4200);
  assert.ok(rec3.itemProgress?.wpn_01, 'Legacy v1 Slot 3 must backfill full itemProgress table');

  const rec4 = saveSys.loadSlot(4);
  assert.equal(rec4.slotLabel, 'Sentinel Lineage 5');
  assert.equal(rec4.gold, 55_555, 'Control Slot 4 must remain completely uncorrupted');
  assert.equal(rec4.bloodline, 5);

  // Direct `sanitizeSaveSlotState` check against literal JS `NaN` & `Infinity`
  const { slot: nanHealed, healed: wasNanHealed } = sanitizeSaveSlotState(
    {
      prologueCompleted: true,
      gold: Number.NaN,
      level: Number.POSITIVE_INFINITY,
      currentLevelXP: Number.NEGATIVE_INFINITY,
      allocatedStats: { health: Number.NaN, attack: -12, shield: Number.POSITIVE_INFINITY, magic: 4 },
      currentHP: Number.NaN,
    },
    0
  );
  assert.equal(wasNanHealed, true);
  assert.equal(nanHealed.gold, 0);
  assert.equal(nanHealed.level, 1);
  assert.equal(nanHealed.currentLevelXP, 0);
  assert.deepEqual(nanHealed.allocatedStats, { health: 0, attack: 0, shield: 0, magic: 4 });
  assert.ok(Number.isFinite(nanHealed.currentHP) && nanHealed.currentHP === nanHealed.maxHP);

  // Restore full 5-slot backup bundle cleanly
  const bundleRestored = saveSys.importAllSlotsBundleJSON(backupBundle);
  assert.equal(bundleRestored.ok, true);
  assert.equal(saveSys.loadSlot(0).ngPlusCycle, 2);
  assert.equal(saveSys.loadSlot(0).itemProgress.wpn_01.masteryCount, 3);
});

test('16. Cycle 15 Castle Exploration Pickups, Wooden vs Ornate Skeleton-Key Chests, renderer.animatePropOpen & Branch Route Descriptors (NODE_00..18)', async () => {
  const {
    BRANCH_ICON_CATEGORIES,
    ExplorationController,
    LOCKED_ORNATE_CHEST_FEEDBACK,
    addSkeletonKeys,
    auditCastleExplorationGraph,
    classifyBranchIconCategory,
    collectExplorationPickup,
    getBranchRouteDescriptors,
    getNodeInteractivePickups,
    getSkeletonKeyCount,
    openExplorationChest,
    setSkeletonKeyCount,
  } = await import('../public/js/world/exploration_controller.js');

  const castleNodesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/castle_nodes.json'), 'utf8')
  );

  // 1) Full 22-Node Graph & `castle_nodes.json` Exploration Audit
  const audit = auditCastleExplorationGraph(castleNodesJson);
  assert.equal(audit.totalNodes, 22, 'Must audit all 22 Castle/Dungeon/Coliseum nodes');
  assert.equal(audit.campaignNodes, 21, 'Must audit all 21 campaign nodes (NODE_00..NODE_18)');
  assert.equal(audit.woodenChestCount, 4, 'Expected 4 canonical free wooden chests (chest_01, 03, 04, 07)');
  assert.equal(audit.ornateChestCount, 6, 'Expected 6 canonical ornate Deathless reliquary chests (chest_02, 05, 06, 08, 09, 10)');
  assert.equal(audit.totalChests, 10);
  assert.equal(audit.totalPickupAnchors, 31, 'Expected all 31 world pickup anchors (anchor_01..anchor_31)');
  assert.equal(audit.obeliskCount, 1, 'Expected NODE_14A Ancient Obelisk');
  assert.equal(audit.totalOutgoingLinks, 28, 'Expected all 28 canonical outgoing exploration links');

  // 2) Test EVERY Fixed Chest Across `NODE_01..18` (`4` Wooden Free Chests + `6` Ornate Skeleton-Key Reliquaries)
  const slot = createFreshSaveSlot(0);
  completePrologueNormal(slot);
  setSkeletonKeyCount(slot, 0);

  const animatedProps = [];
  const lootFountains = [];
  const feedbackLog = [];
  const mockRenderer = {
    animatePropOpen(propId, chestType) {
      animatedProps.push({ propId, chestType });
    },
    vfx: {
      spawnLootFountain(pos, kind) {
        lootFountains.push({ pos, kind });
      },
    },
  };

  const woodenNodes = ['NODE_02', 'NODE_04', 'NODE_06', 'NODE_13'];
  const ornateNodes = ['NODE_03B', 'NODE_08', 'NODE_09', 'NODE_15', 'NODE_16', 'NODE_17'];

  // Deterministically cover `item`, `potion`, and `gold` drops across the 4 free wooden chests (`keyCount === 0`!)
  const woodenRollScripts = [
    [0.02, 0.0], // `item` roll (< 0.08)
    [0.14, 0.0], // `potion` roll (0.08..0.28)
    [0.65, 0.5], // `gold` roll
    [0.82, 0.9], // `gold` roll
  ];
  const seenWoodenRewardTypes = new Set();

  woodenNodes.forEach((nodeId, idx) => {
    const seq = woodenRollScripts[idx];
    let cursor = 0;
    const scriptedRng = () => seq[Math.min(cursor++, seq.length - 1)];
    const expectedChestId = CASTLE_NODES[nodeId].chest.id;

    const pickupsBefore = getNodeInteractivePickups(nodeId, slot);
    const chestTarget = pickupsBefore.find((p) => p.kind === 'chest');
    assert.ok(chestTarget, `${nodeId} must expose interactive wooden chest before opening`);
    assert.equal(chestTarget.chestCategory, 'wooden');
    assert.equal(chestTarget.requiresSkeletonKey, false);
    assert.equal(chestTarget.canOpenNow, true);
    assert.equal(chestTarget.lockHint, null);

    const res = openExplorationChest(slot, nodeId, {
      renderer: mockRenderer,
      unownedCandidateItemIds: ['wpn_05', 'shd_04'],
      onFeedback: (msg) => feedbackLog.push(msg),
      rng: scriptedRng,
    });
    assert.equal(res.opened, true, `Wooden chest ${expectedChestId} at ${nodeId} must open freely with 0 keys`);
    assert.equal(res.chestId, expectedChestId);
    assert.equal(res.chestCategory, 'wooden');
    assert.equal(res.keyConsumed, 0);
    assert.equal(res.remainingKeys, 0);
    assert.ok(res.reward && ['gold', 'potion', 'item'].includes(res.reward.rewardType));
    seenWoodenRewardTypes.add(res.reward.rewardType);

    // Duplicate open must reject cleanly
    const dup = openExplorationChest(slot, nodeId, { renderer: mockRenderer });
    assert.equal(dup.opened, false);
    assert.equal(dup.reason, 'ALREADY_OPENED');
  });

  assert.deepEqual(
    [...seenWoodenRewardTypes].sort(),
    ['gold', 'item', 'potion'],
    'Wooden chests must exercise gold, potion, and item reward drops'
  );
  assert.equal(animatedProps.length, 4, 'All 4 wooden chests must invoke renderer.animatePropOpen');
  for (const call of animatedProps) {
    assert.equal(call.chestType, 'wooden');
  }

  // Test all 6 Ornate Deathless Reliquary Chests:
  // (a) With `keyCount === 0` -> `'REQUIRES SKELETON KEY'` WITHOUT consuming the chest or animating open!
  // (b) Grant `1` Skeleton Key -> consumes `1` key, awards high-tier `gold` or `item`, and calls `renderer.animatePropOpen(id, 'ornate')`!
  const seenOrnateRewardTypes = new Set();
  ornateNodes.forEach((nodeId, idx) => {
    const expectedChestId = CASTLE_NODES[nodeId].chest.id;
    assert.equal(getSkeletonKeyCount(slot), 0);

    const lockedPickups = getNodeInteractivePickups(nodeId, slot);
    const lockedTarget = lockedPickups.find((p) => p.kind === 'chest');
    assert.ok(lockedTarget, `${nodeId} must list ornate chest when unopened`);
    assert.equal(lockedTarget.chestCategory, 'ornate');
    assert.equal(lockedTarget.requiresSkeletonKey, true);
    assert.equal(lockedTarget.canOpenNow, false);
    assert.equal(lockedTarget.lockHint, LOCKED_ORNATE_CHEST_FEEDBACK);

    const animCountBeforeDeny = animatedProps.length;
    const denied = openExplorationChest(slot, nodeId, {
      renderer: mockRenderer,
      onFeedback: (msg) => feedbackLog.push(msg),
    });
    assert.equal(denied.opened, false, `${expectedChestId} must refuse to open when keyCount === 0`);
    assert.equal(denied.reason, 'REQUIRES_SKELETON_KEY');
    assert.equal(denied.feedback, 'REQUIRES SKELETON KEY');
    assert.equal(denied.keyConsumed, 0);
    assert.ok(
      !slot.currentRun.openedChests.includes(expectedChestId),
      `Denied ornate chest ${expectedChestId} must NOT be consumed`
    );
    assert.equal(animatedProps.length, animCountBeforeDeny, 'Locked ornate chest must NOT animate open');

    // Grant 1 Skeleton Key and unlock!
    assert.equal(addSkeletonKeys(slot, 1), 1);
    const seq = idx % 2 === 0 ? [0.10, 0.0] : [0.75, 0.6]; // Alternate `item` and high-tier `gold`
    let c = 0;
    const goldBefore = slot.gold;
    const unlocked = openExplorationChest(slot, nodeId, {
      renderer: mockRenderer,
      unownedCandidateItemIds: [`rng_0${(idx % 6) + 2}`],
      onFeedback: (msg) => feedbackLog.push(msg),
      rng: () => seq[Math.min(c++, seq.length - 1)],
    });
    assert.equal(unlocked.opened, true, `${expectedChestId} must unlock when keyCount >= 1`);
    assert.equal(unlocked.chestCategory, 'ornate');
    assert.equal(unlocked.keyConsumed, 1, 'Unlocking ornate chest must consume exact 1 Skeleton Key');
    assert.equal(unlocked.remainingKeys, 0);
    assert.equal(getSkeletonKeyCount(slot), 0);
    assert.ok(['gold', 'item'].includes(unlocked.reward.rewardType));
    if (unlocked.reward.rewardType === 'gold') {
      assert.ok(unlocked.reward.goldAmount >= 250, 'Ornate chest gold drop must be high-tier (>= 250)');
      assert.equal(slot.gold, goldBefore + unlocked.reward.goldAmount);
    } else {
      assert.ok(slot.ownedItems.includes(unlocked.reward.itemId), 'Ornate chest item drop must grant ownership');
    }
    seenOrnateRewardTypes.add(unlocked.reward.rewardType);
    assert.deepEqual(animatedProps[animatedProps.length - 1], {
      propId: expectedChestId,
      chestType: 'ornate',
    });
  });

  assert.deepEqual([...seenOrnateRewardTypes].sort(), ['gold', 'item']);
  assert.equal(animatedProps.length, 10, 'All 10 canonical chests across NODE_01..18 must animate open once unlocked');
  assert.ok(feedbackLog.filter((m) => m === 'REQUIRES SKELETON KEY').length === 6);

  // 3) Test EVERY World Pickup Anchor (`anchor_01..anchor_31` across `NODE_01..14B`: Gold Bags, Potions & Key Pickup)
  let collectedAnchorCount = 0;
  for (const nodeId of CANONICAL_NODE_IDS) {
    const node = CASTLE_NODES[nodeId];
    if (!node.pickupAnchors.length) continue;
    slot.currentRun.spawnedPickupsByNode[nodeId] = node.pickupAnchors.map((a, idx) => {
      if (idx % 3 === 1) {
        return {
          anchorId: a.id,
          nodeId,
          kind: 'potion',
          healFraction: 1.0,
          position: [...a.position],
          panHint: a.panHint,
          collected: false,
        };
      }
      if (a.id === 'anchor_30') {
        return {
          anchorId: a.id,
          nodeId,
          kind: 'skeleton_key',
          keyAmount: 1,
          position: [...a.position],
          panHint: a.panHint,
          collected: false,
        };
      }
      return {
        anchorId: a.id,
        nodeId,
        kind: 'gold_bag',
        goldAmount: 125,
        position: [...a.position],
        panHint: a.panHint,
        collected: false,
      };
    });

    for (const a of node.pickupAnchors) {
      const goldBefore = slot.gold;
      const potBefore = slot.potions.full;
      const keysBefore = getSkeletonKeyCount(slot);
      const cRes = collectExplorationPickup(slot, nodeId, a.id, { renderer: mockRenderer });
      assert.equal(cRes.collected, true, `Anchor ${a.id} in ${nodeId} must collect cleanly`);
      if (cRes.kind === 'gold_bag') assert.equal(slot.gold, goldBefore + 125);
      else if (cRes.kind === 'potion') assert.equal(slot.potions.full, Math.min(99, potBefore + 1));
      else if (cRes.kind === 'skeleton_key') assert.equal(getSkeletonKeyCount(slot), keysBefore + 1);
      collectedAnchorCount += 1;

      const secondTap = collectExplorationPickup(slot, nodeId, a.id, { renderer: mockRenderer });
      assert.equal(secondTap.collected, false, `Anchor ${a.id} must not double-collect`);
    }
  }
  assert.equal(collectedAnchorCount, 31, 'Must collect all 31/31 canonical pickup anchors across NODE_01..14B');
  assert.equal(getSkeletonKeyCount(slot), 1, 'Collecting anchor_30 skeleton_key must increment keyCount to 1');

  // 4) Test `getBranchRouteDescriptors(nodeId, saveSlot)` & Lock Gates across ALL Nodes (`NODE_00..18` + `ARENA_COLISEUM`)
  assert.equal(classifyBranchIconCategory('NODE_11'), BRANCH_ICON_CATEGORIES.BOSS);
  for (const bossId of ['NODE_15', 'NODE_16', 'NODE_17', 'NODE_18']) {
    assert.equal(classifyBranchIconCategory(bossId), BRANCH_ICON_CATEGORIES.BOSS);
  }
  assert.equal(classifyBranchIconCategory('NODE_14A'), BRANCH_ICON_CATEGORIES.OBELISK);
  assert.equal(classifyBranchIconCategory('NODE_09'), BRANCH_ICON_CATEGORIES.ELEVATOR);
  assert.equal(classifyBranchIconCategory('NODE_04'), BRANCH_ICON_CATEGORIES.PATH);

  const bl1Slot = createFreshSaveSlot(1);
  completePrologueNormal(bl1Slot);

  // Verify every node's descriptors have valid room titles, categories, emblems, and coordinates
  let verifiedLinks = 0;
  for (const nodeId of CANONICAL_NODE_IDS) {
    const branches = getBranchRouteDescriptors(nodeId, bl1Slot);
    assert.equal(branches.length, CASTLE_NODES[nodeId].outgoingLinks.length);
    for (const b of branches) {
      assert.equal(b.destinationTitle, CASTLE_NODES[b.targetNodeId].name);
      assert.ok(['BOSS', 'OBELISK', 'ELEVATOR', 'PATH'].includes(b.iconCategory));
      assert.ok(b.emblemGlyph.length >= 1);
      assert.equal(b.worldAnchor.length, 3);
      verifiedLinks += 1;
    }
  }
  assert.equal(verifiedLinks, 28);

  // Fork A (`NODE_02`): Stone Well (`NODE_12`) is locked on Bloodline 1, then unlocks on Bloodline 2!
  const forkABL1 = getBranchRouteDescriptors('NODE_02', bl1Slot);
  const wellLinkBL1 = forkABL1.find((b) => b.targetNodeId === 'NODE_12');
  assert.equal(wellLinkBL1.isUnlocked, false);
  assert.match(wellLinkBL1.lockHint || '', /Bloodline 2/i);
  bl1Slot.bloodline = 2;
  const wellLinkBL2 = getBranchRouteDescriptors('NODE_02', bl1Slot).find((b) => b.targetNodeId === 'NODE_12');
  assert.equal(wellLinkBL2.isUnlocked, true);
  assert.equal(wellLinkBL2.lockHint, null);

  // Elevator (`NODE_06 -> NODE_09`, `NODE_08 -> NODE_09`, `NODE_14B -> NODE_09`) & Throne Boss (`NODE_10 -> NODE_11`)
  assert.equal(getBranchRouteDescriptors('NODE_06', bl1Slot).find((b) => b.targetNodeId === 'NODE_09').iconCategory, 'ELEVATOR');
  assert.equal(getBranchRouteDescriptors('NODE_08', bl1Slot).find((b) => b.targetNodeId === 'NODE_09').iconCategory, 'ELEVATOR');
  assert.equal(getBranchRouteDescriptors('NODE_14B', bl1Slot).find((b) => b.targetNodeId === 'NODE_09').iconCategory, 'ELEVATOR');
  const throneBranch = getBranchRouteDescriptors('NODE_10', bl1Slot).find((b) => b.targetNodeId === 'NODE_11');
  assert.equal(throneBranch.iconCategory, 'BOSS');
  assert.equal(throneBranch.destinationTitle, "The God King's Throne Room");

  // Obelisk (`NODE_09 -> NODE_14A` & `NODE_14A -> NODE_15..18`): verify Infinity Blade seal hint -> unlock -> Rebirth Chamber unlock!
  const toObeliskLocked = getBranchRouteDescriptors('NODE_09', bl1Slot).find((b) => b.targetNodeId === 'NODE_14A');
  assert.equal(toObeliskLocked.iconCategory, 'OBELISK');
  assert.equal(toObeliskLocked.requiresInfinityBlade, true);
  assert.match(toObeliskLocked.lockHint || '', /Infinity Blade/i);

  const obeliskBranchesSealed = getBranchRouteDescriptors('NODE_14A', bl1Slot);
  for (const cellId of ['NODE_15', 'NODE_16', 'NODE_17', 'NODE_18']) {
    const cb = obeliskBranchesSealed.find((b) => b.targetNodeId === cellId);
    assert.equal(cb.iconCategory, 'BOSS');
    assert.equal(cb.isUnlocked, false);
    assert.match(cb.lockHint || '', /Infinity Blade/i);
  }

  // Equip/own `wpn_43` (*The Infinity Blade*) and unseal Obelisk via `ExplorationController`!
  bl1Slot.ownedItems.push('wpn_43');
  bl1Slot.itemProgress.wpn_43.owned = true;
  const ctrl = new ExplorationController({ slot: bl1Slot, renderer: mockRenderer });
  const obRes = ctrl.activateObelisk();
  assert.equal(obRes.unlocked, true);

  const obeliskBranchesUnsealed = ctrl.getBranches('NODE_14A');
  for (const cellId of ['NODE_15', 'NODE_16', 'NODE_17']) {
    const cb = obeliskBranchesUnsealed.find((b) => b.targetNodeId === cellId);
    assert.equal(cb.isUnlocked, true, `${cellId} must unlock once Obelisk is unsealed`);
    assert.equal(cb.lockHint, null);
  }
  const rebirthStillLocked = obeliskBranchesUnsealed.find((b) => b.targetNodeId === 'NODE_18');
  assert.equal(rebirthStillLocked.isUnlocked, false);
  assert.match(rebirthStillLocked.lockHint || '', /Kuero.*Gortoel.*Ealoseum/i);

  // Clear all 3 Soul Cells -> `NODE_18` (*The Rebirth Chamber*) unlocks cleanly!
  bl1Slot.soulCellsCleared = { kuero: true, gortoel: true, ealoseum: true };
  const rebirthUnlocked = ctrl.getBranches('NODE_14A').find((b) => b.targetNodeId === 'NODE_18');
  assert.equal(rebirthUnlocked.iconCategory, 'BOSS');
  assert.equal(rebirthUnlocked.destinationTitle, 'The Rebirth Chamber');
  assert.equal(rebirthUnlocked.isUnlocked, true);
  assert.equal(rebirthUnlocked.lockHint, null);
});

test('17. Cycle 17 Complete 146/146 Canonical Item Obtainability & Zero-Orphan Progression Matrix (Starter, Store, Chests, Raidriar wpn_43, Soul-Cell Dragoor, BL -10 Dark Mech, NG+ & NG+^2 Shard)', async () => {
  const { ALL_ITEMS, DARK_MECH_LOADOUT_IDS, isItemUnlockedInStore } = await import(
    '../public/js/data/items_db.js'
  );
  const { buyStoreItem } = await import('../public/js/game/progression_xp.js');
  const {
    ExplorationController,
    addSkeletonKeys,
    auditAll146ItemObtainabilityMatrix,
    claimSoulCellBossDrop,
    openExplorationChest,
    resolveChestLootCandidateItemIds,
    resolveItemObtainabilityDescriptor,
    syncSlotOwnedItemTables,
  } = await import('../public/js/world/exploration_controller.js');

  // 1) Exhaustive Static Obtainability & Zero-Orphan Matrix Audit across all 146 items + 10 Holiday Helm skins
  const matrix = auditAll146ItemObtainabilityMatrix();
  assert.equal(matrix.totalItems, 146, 'Must account for all 146 canonical equippable items in items_db.js');
  assert.equal(matrix.orphanCount, 0, `Expected 0 unreachable orphan items, found: ${matrix.orphanIds.join(', ')}`);
  assert.deepEqual(matrix.countsByTier, {
    default_starter: 4,
    store: 125,
    boss_kill_store: 1,
    boss_drop_free: 3,
    negative_bloodline_10: 5,
    ng_plus: 7,
    ng_plus_2: 1,
  });
  assert.equal(
    Object.values(matrix.countsByTier).reduce((a, b) => a + b, 0),
    146
  );
  assert.equal(matrix.holidayHelmVariantCount, 10);
  assert.equal(matrix.reachableHolidayVariantCount, 10, 'All 10 calendar Holiday Helm variants must resolve cleanly');

  // 2) Pre-Unlock Gate Verification on Fresh Bloodline 1 SaveSlotState
  const freshBL1 = createFreshSaveSlot(0);
  completePrologueNormal(freshBL1);
  freshBL1.gold = 50_000_000;

  const lockedOnBL1 = ALL_ITEMS.filter((it) => !isItemUnlockedInStore(it, freshBL1)).map((it) => it.id);
  assert.equal(lockedOnBL1.length, 17, 'Exactly 17 endgame/secret items must be gated out of the Bloodline 1 Store');
  for (const gatedId of [
    'wpn_43', // Raidriar kill Store unlock
    'rng_17', 'shd_25', 'wpn_44', // Soul-Cell free boss drops (never purchasable in Store!)
    'wpn_54', 'shd_29', 'hlm_31', 'arm_09', 'rng_23', // Negative Bloodline -10 Dark Mech panoply
    'wpn_51', 'wpn_53', 'shd_28', 'hlm_30', 'arm_08', 'rng_21', 'rng_22', // NewGame+ Cycle 1
    'wpn_52', // NewGame++ Cycle 2 (Shard)
  ]) {
    assert.ok(lockedOnBL1.includes(gatedId), `${gatedId} must NOT be unlocked in Store on fresh Bloodline 1`);
    assert.equal(buyStoreItem(freshBL1, gatedId, { autoEquip: false }).ok, false, `buyStoreItem must block locked ${gatedId}`);
  }

  // Verify Chest candidate pools never leak any of the 17 gated items prematurely
  const woodenPoolBL1 = resolveChestLootCandidateItemIds(freshBL1, 'wooden');
  const ornatePoolBL1 = resolveChestLootCandidateItemIds(freshBL1, 'ornate');
  assert.ok(woodenPoolBL1.length >= 25 && ornatePoolBL1.length >= 60);
  for (const gatedId of lockedOnBL1) {
    assert.ok(!woodenPoolBL1.includes(gatedId), `Wooden chest pool must not leak gated ${gatedId}`);
    assert.ok(!ornatePoolBL1.includes(gatedId), `Ornate chest pool must not leak gated ${gatedId}`);
  }

  // 3) Live Multi-Era Progression Walkthrough Acquiring 100% (`146 / 146`) of Canonical Items Legitimately!
  const slot = createFreshSaveSlot(1);

  // Stage A: Prologue Death (`0` counter-hits) -> Negative Bloodline `-1` (Dark Mech loanout) -> Bloodline `-10` permanent unlock!
  triggerNegativeBloodlineFromPrologue(slot, { counterHitsLanded: 0 });
  assert.equal(slot.bloodline, -1);
  assert.equal(slot.equipped.armor, DARK_MECH_LOADOUT_IDS.armor); // `arm_09` (`siris_arm_09.glb`)
  assert.equal(slot.equipped.helmet, DARK_MECH_LOADOUT_IDS.helmet); // `hlm_31`
  assert.equal(slot.equipped.weapon, DARK_MECH_LOADOUT_IDS.weapon); // `wpn_54`
  assert.equal(slot.equipped.shield, DARK_MECH_LOADOUT_IDS.shield); // `shd_29`
  assert.equal(slot.equipped.ring, DARK_MECH_LOADOUT_IDS.ring); // `rng_23`

  while (slot.bloodline > -10) {
    handlePlayerDeath(slot);
  }
  assert.equal(slot.bloodline, -10);
  assert.equal(slot.reachedNegativeBloodline10, true);
  for (const dmId of Object.values(DARK_MECH_LOADOUT_IDS)) {
    assert.equal(isItemUnlockedInStore(dmId, slot), true, `Dark Mech item ${dmId} must unlock permanently at BL -10`);
  }

  // Restart Bloodline 1 -> return cleanly to Bloodline 1 while keeping `reachedNegativeBloodline10 === true`!
  restartBloodlineOne(slot);
  assert.equal(slot.bloodline, 1);
  assert.equal(slot.reachedNegativeBloodline10, true, 'Permanent BL -10 Dark Mech Store unlock must persist');

  // Stage B: Defeat Raidriar (`wpn_43` Store unlock) -> Ending C -> Enter NG+^1 -> Ending C -> Enter NG+^2 (`wpn_52` Shard unlock)!
  completeGodKingVictory(slot);
  assert.equal(isItemUnlockedInStore('wpn_43', slot), true, 'Defeating Raidriar must unlock wpn_43 in Store');

  completeRebirthChamberVictory(slot);
  startNewGamePlus(slot);
  assert.equal(slot.ngPlusCycle, 1);
  // Verify NG+^1 unlocks the 7 Omega / X-SC2 / Cog / Thorne items while keeping NG+^2 `wpn_52` Shard locked!
  for (const ng1Id of ['wpn_51', 'wpn_53', 'shd_28', 'hlm_30', 'arm_08', 'rng_21', 'rng_22']) {
    assert.equal(isItemUnlockedInStore(ng1Id, slot), true, `${ng1Id} must unlock in NG+ Cycle 1`);
  }
  assert.equal(isItemUnlockedInStore('wpn_52', slot), false, 'wpn_52 (Shard) must remain locked until NG+ Cycle 2');

  // Complete Ending C in NG+^1 and advance into NG+^2 (`ngPlusCycle === 2`)!
  completeRebirthChamberVictory(slot);
  startNewGamePlus(slot);
  assert.equal(slot.ngPlusCycle, 2);
  assert.equal(isItemUnlockedInStore('wpn_52', slot), true, 'wpn_52 (Shard) must unlock in NG+ Cycle 2');

  // Stage C: In NG+^2, acquire items via Wooden Chest, Ornate Skeleton-Key Chest, Store Purchase, AND all 3 Soul-Cell Boss Drops!
  const dropWooden = openExplorationChest(slot, 'NODE_02', {
    rng: (() => { const s = [0.01, 0.0]; let i = 0; return () => s[Math.min(i++, 1)]; })(),
  });
  assert.equal(dropWooden.opened, true);
  assert.equal(dropWooden.reward.rewardType, 'item');

  addSkeletonKeys(slot, 1);
  const dropOrnate = openExplorationChest(slot, 'NODE_08', {
    rng: (() => { const s = [0.05, 0.25]; let i = 0; return () => s[Math.min(i++, 1)]; })(),
  });
  assert.equal(dropOrnate.opened, true);
  assert.equal(dropOrnate.reward.rewardType, 'item');

  // Purchase every unowned Store-purchasable item (`143` total across starter + store + wpn_43 + BL-10 Dark Mech + NG+^1 + NG+^2)!
  slot.gold = 250_000_000;
  for (const it of ALL_ITEMS) {
    if (!it.unlockRule.purchasableInStore) continue;
    syncSlotOwnedItemTables(slot);
    if (slot.itemProgress[it.id].owned) continue;
    const purchase = buyStoreItem(slot, it.id, { autoEquip: false });
    assert.equal(purchase.ok, true, `Failed to buy unlocked Store item ${it.id} (${it.name}): ${purchase.reason}`);
  }
  syncSlotOwnedItemTables(slot);

  // Verify the ONLY 3 remaining unowned items out of 146 are the 3 Soul-Cell *Dragoor* Boss Drops!
  const remainingBeforeSoulCells = ALL_ITEMS.filter((it) => !slot.itemProgress[it.id].owned).map((it) => it.id);
  assert.deepEqual(
    remainingBeforeSoulCells.sort(),
    ['rng_17', 'shd_25', 'wpn_44'],
    'Only the 3 Soul-Cell Dragoor items may remain before clearing NODE_15..17'
  );

  // Unseal `NODE_14A` Obelisk using purchased `wpn_43` (*The Infinity Blade*) and slay Kuero, Gortoel & Ealoseum!
  const ctrl = new ExplorationController({ slot });
  const obUnlock = ctrl.activateObelisk();
  assert.equal(obUnlock.unlocked, true, 'Owning wpn_43 must unseal NODE_14A Obelisk');

  assert.equal(claimSoulCellBossDrop(slot, 'NODE_15').itemId, 'rng_17'); // Kuero -> Dragoor Scale
  assert.equal(claimSoulCellBossDrop(slot, 'NODE_16').itemId, 'shd_25'); // Gortoel -> Dragoor Bone
  assert.equal(claimSoulCellBossDrop(slot, 'NODE_17').itemId, 'wpn_44'); // Ealoseum -> Dragoor Blade

  // Final Gate: Verify 146 / 146 (100.0%) Canonical Items Simultaneously Owned with 0 Orphans!
  syncSlotOwnedItemTables(slot);
  const ownedFinal = ALL_ITEMS.filter((it) => {
    const desc = resolveItemObtainabilityDescriptor(it, slot);
    return desc.isOwned && slot.itemProgress[it.id].owned && slot.ownedItems.includes(it.id);
  });
  assert.equal(ownedFinal.length, 146, `Expected 146/146 canonical items owned simultaneously, got ${ownedFinal.length}`);
});

test('18. Cycle 19 Single-Save Continuous Full-Career Marathon Gate (Prologue -> BL -10 -> Endings A/B/C -> NG+ Item^2 -> 15-Wave Survivor -> 6-Titan PvP: 15/15 Achievements & 18/18 Cutscenes)', async () => {
  const { ALL_18_CUTSCENE_IDS, CutsceneDirector } = await import('../public/js/game/cutscene_director.js');
  const { buyStoreItem } = await import('../public/js/game/progression_xp.js');
  const {
    ExplorationController,
    claimSoulCellBossDrop,
    summarizeCareerSaveSlot,
    syncSlotOwnedItemTables,
  } = await import('../public/js/world/exploration_controller.js');

  // Dedicated persistent storage backing ONE single career slot (`slotIndex = 0`) across 6 JSON round-trip checkpoints!
  const backingMap = new Map();
  const storage = {
    getItem: (k) => (backingMap.has(k) ? backingMap.get(k) : null),
    setItem: (k, v) => backingMap.set(String(k), String(v)),
    removeItem: (k) => backingMap.delete(k),
    clear: () => backingMap.clear(),
  };
  const saveSys = new SaveSystem(storage);
  const director = new CutsceneDirector({});
  const experiencedCutsceneIds = new Set();

  const playAndVerifyCutscene = async (sceneOrId) => {
    const snap0 = await director.mountScene(sceneOrId);
    assert.ok(snap0.activeSceneId && ALL_18_CUTSCENE_IDS.includes(snap0.activeSceneId));
    const snapMid = director.update(0.35);
    assert.ok(Number.isFinite(snapMid.camera.fovDeg) && Number.isFinite(snapMid.lighting.ambientBoost));
    experiencedCutsceneIds.add(snap0.activeSceneId);
    director.disposeScene();
  };

  let roundTripCount = 0;
  const checkpointSaveRoundTrip = (activeSlot, label) => {
    syncSlotOwnedItemTables(activeSlot);
    saveSys.saveSlot(0, activeSlot);
    const jsonPayload = saveSys.exportSlotJSON(0);
    assert.ok(typeof jsonPayload === 'string' && jsonPayload.length > 200, `${label} export JSON must be valid`);
    const reimported = saveSys.importSlotJSON(0, jsonPayload);
    assert.equal(reimported.ok, true, `${label} importSlotJSON must succeed cleanly`);
    const reloaded = saveSys.loadSlot(0);
    const health = summarizeCareerSaveSlot(reloaded, [...experiencedCutsceneIds]);
    assert.equal(health.valid, true, `${label} career health invalid: ${health.nonFiniteFields.join(', ')}`);
    roundTripCount += 1;
    return reloaded;
  };

  let slot = saveSys.loadSlot(0) || createFreshSaveSlot(0);
  saveSys.saveSlot(0, slot);

  /* ========================================================================
   * PHASE 1: Prologue Sacrifice -> Negative Bloodline -1..-10 -> Restart BL 1
   * ======================================================================== */
  await playAndVerifyCutscene('SCENE_01_PROLOGUE_INTRO');
  triggerNegativeBloodlineFromPrologue(slot, { counterHitsLanded: 0 });
  assert.equal(slot.bloodline, -1);
  assert.ok(slot.unlockedAchievements.ach_howd_you_do_that, '1/15 Howd You Do That?');
  assert.equal(slot.darkMechLoanActive, true);

  // Fall across Negative Bloodlines -1 -> -10, experiencing both Mid-Castle Death (SCENE_03) & Throne Death (SCENE_04C)!
  while (slot.bloodline > -10) {
    if (slot.bloodline === -5) {
      slot.currentNodeId = 'NODE_11';
    }
    const dRes = handlePlayerDeath(slot);
    await playAndVerifyCutscene(dRes.deathCutscene);
  }
  assert.equal(slot.bloodline, -10);
  assert.equal(slot.darkMechUnlocked, true);
  assert.ok(slot.unlockedAchievements.ach_delved_too_deeply, '2/15 Delved Too Deeply');
  slot = checkpointSaveRoundTrip(slot, 'Checkpoint 1: Post-Bloodline -10');

  // Complete Prologue Execution & Tutorial -> Restart Bloodline 1!
  await playAndVerifyCutscene('SCENE_01_EXECUTION');
  restartBloodlineOne(slot);
  completePrologueNormal(slot, { seed: 77 });
  await playAndVerifyCutscene('SCENE_02_BLOODLINE_VOW');
  assert.equal(slot.bloodline, 1);
  assert.equal(slot.darkMechUnlocked, true, 'Dark Mech permanent Store unlock must survive Restart BL 1');
  assert.ok(slot.unlockedAchievements.ach_training_day, '3/15 Training Day');

  /* ========================================================================
   * PHASE 2: Bloodline 1 Climb -> Ending A -> Scion Climb -> Ending B (wpn_43)
   * ======================================================================== */
  const walkUpperCastle = (collectEverything = false) => {
    for (let idx = 0; idx < MAX_LOOT_UPPER_ROUTE.length; idx += 1) {
      const nid = MAX_LOOT_UPPER_ROUTE[idx];
      if (idx > 0) advanceToCastleNode(slot, nid);
      if (collectEverything) {
        const pickups = slot.currentRun.spawnedPickupsByNode[nid] || [];
        for (const p of pickups) {
          assert.equal(collectWorldPickup(slot, nid, p.anchorId).collected, true);
        }
        if (CASTLE_NODES[nid].chest?.type === 'free_wooden') {
          assert.equal(openCastleChest(slot, nid, { rng: () => 0.85 }).opened, true);
        }
      }
      if (nid !== 'NODE_11' && CASTLE_NODES[nid].encounter) {
        recordNodeVictory(slot, nid);
        if (collectEverything && CASTLE_NODES[nid].chest?.type === 'guarded_ornate' && !CASTLE_NODES[nid].chest.autoOpenOnVictory) {
          assert.equal(openCastleChest(slot, nid, { rng: () => 0.85 }).opened, true);
        }
      }
    }
  };

  // Bloodline 1: Reach Raidriar (`SCENE_04A`) -> `<=33% HP` (`SCENE_05`) -> Join God King (`SCENE_05A`, Ending A)!
  walkUpperCastle(false);
  assert.equal(slot.currentNodeId, 'NODE_11');
  await playAndVerifyCutscene(selectThroneConfrontationCutscene({
    godKingKills: slot.godKingKillsTotal,
    equippedWeaponId: slot.equipped.weapon,
  }));
  await playAndVerifyCutscene('SCENE_05_JOIN_ME_DISARM_PROMPT');
  const endARes = resolveGodKingMidFightChoice(slot, 'CHOICE_JOIN_RAIDRIAR');
  await playAndVerifyCutscene(endARes.cutscene);
  assert.equal(endARes.endingCode, 'ENDING_A');
  assert.equal(slot.bloodline, 2);
  assert.ok(slot.unlockedAchievements.ach_not_in_kansas, '4/15 Not In Kansas');
  assert.ok(slot.unlockedAchievements.ach_circle_of_life, '5/15 Circle of Life');
  slot = checkpointSaveRoundTrip(slot, 'Checkpoint 2: Post-Ending A');

  // Bloodline 2 Scion: 100% Upper-Castle Loot Sweep (`ach_waste_not_want_not`) -> Refuse Raidriar (`SCENE_05B`) -> Ending B (`SCENE_06`)!
  walkUpperCastle(true);
  await playAndVerifyCutscene('SCENE_05_JOIN_ME_DISARM_PROMPT');
  const refuseRes = resolveGodKingMidFightChoice(slot, 'CHOICE_RECLAIM_SWORD');
  await playAndVerifyCutscene(refuseRes.cutscene);
  assert.equal(refuseRes.resumesCombatPhase2, true);
  const endBRes = completeGodKingVictory(slot);
  await playAndVerifyCutscene(endBRes.cutscene);
  assert.equal(slot.bloodline, 3);
  assert.equal(slot.defeatedGodKing, true);
  assert.ok(slot.unlockedAchievements.ach_waste_not_want_not, '6/15 Waste Not, Want Not');
  assert.ok(slot.unlockedAchievements.ach_now_stay_down, '7/15 Now Stay Down!');
  slot = checkpointSaveRoundTrip(slot, 'Checkpoint 3: Post-Ending B');

  /* ========================================================================
   * PHASE 3: Reborn Raidriar (5 Kills) -> Obelisk -> 3 Soul Cells -> Ending C -> NG+ (Item^2)
   * ======================================================================== */
  // Slay Reborn Raidriar (`SCENE_04B`) 4 more times (`godKingKillsTotal === 5`, `bloodline === 7 >= 5`)!
  while ((slot.godKingKillsTotal ?? 0) < 5) {
    walkUpperCastle(false);
    const rebornScene = selectThroneConfrontationCutscene({
      godKingKills: slot.godKingKillsTotal,
      equippedWeaponId: slot.equipped.weapon,
    });
    assert.equal(rebornScene.id, 'SCENE_04B_THRONE_CONFRONTATION_REBORN');
    await playAndVerifyCutscene(rebornScene);
    completeGodKingVictory(slot);
  }
  assert.ok(slot.unlockedAchievements.ach_royal_bloodline, '8/15 Royal Bloodline');
  assert.ok(slot.unlockedAchievements.ach_usurper, '9/15 Usurper');

  // Purchase & equip `wpn_43` (*The Infinity Blade*) from Store, descend Stone Well (`NODE_02 -> 12 -> 13 -> 14A`), and unseal Obelisk!
  slot.gold += 1_500_000;
  const buyIB = buyStoreItem(slot, 'wpn_43', { autoEquip: true });
  assert.equal(buyIB.ok, true, 'The Infinity Blade (wpn_43) must purchase cleanly after Ending B');
  syncSlotOwnedItemTables(slot);

  recordNodeVictory(slot, 'NODE_01');
  advanceToCastleNode(slot, 'NODE_02');
  recordNodeVictory(slot, 'NODE_02');
  advanceToCastleNode(slot, 'NODE_12'); // Stone Well Dungeon Descent!
  recordNodeVictory(slot, 'NODE_12');
  advanceToCastleNode(slot, 'NODE_13');
  recordNodeVictory(slot, 'NODE_13');
  advanceToCastleNode(slot, 'NODE_14A');

  const ctrl = new ExplorationController({ slot });
  const obRes = ctrl.activateObelisk();
  assert.equal(obRes.unlocked, true);
  await playAndVerifyCutscene(obRes.cutscene);
  assert.ok(slot.unlockedAchievements.ach_prison_break, '10/15 Prison Break');

  // Slay Kuero (`NODE_15`), Gortoel (`NODE_16`), and Ealoseum (`NODE_17`), claiming all 3 Dragoor relics!
  for (const [cellNode, introScene, expectedDrop] of [
    ['NODE_15', 'SCENE_07B_KUERO_INTRO', 'rng_17'],
    ['NODE_16', 'SCENE_07C_GORTOEL_INTRO', 'shd_25'],
    ['NODE_17', 'SCENE_07D_EALOSEUM', 'wpn_44'],
  ]) {
    ctrl.navigateTo(cellNode);
    await playAndVerifyCutscene(introScene);
    const dropRes = claimSoulCellBossDrop(slot, cellNode);
    assert.equal(dropRes.itemId, expectedDrop);
    ctrl.navigateTo('NODE_14A');
  }
  assert.ok(slot.unlockedAchievements.ach_king_slayer, '11/15 King Slayer');

  // Enter `NODE_18` Rebirth Chamber: Zero Mech (`SCENE_08A`) -> Zero-Heal Archarin (`SCENE_08B`) -> True Awakening (`SCENE_08C`)!
  ctrl.navigateTo('NODE_18');
  await playAndVerifyCutscene('SCENE_08A_ZEROMECH_INTRO');
  const bruisedPostZeroMechHP = Math.floor(slot.maxHP * 0.74);
  slot.currentHP = bruisedPostZeroMechHP;
  await playAndVerifyCutscene('SCENE_08B_ARCHARIN_REVEAL');
  assert.equal(slot.currentHP, bruisedPostZeroMechHP, 'Zero Mech -> Archarin transition must enforce zero auto-heal');

  const endCRes = completeRebirthChamberVictory(slot);
  await playAndVerifyCutscene(endCRes.cutscene);
  assert.ok(slot.unlockedAchievements.ach_all_good_things, '12/15 All Good Things...');
  slot = checkpointSaveRoundTrip(slot, 'Checkpoint 4: Post-Ending C');

  // Enter `NewGame+` (`ngPlusCycle === 1`), achieve `Item^2` re-mastery on `wpn_01`, and complete an NG+ Bloodline (`ach_new_mastery`)!
  // First master `wpn_01` in Cycle 0 if not yet mastered, or master directly inside NG+ Cycle 1 (`Item^2`)!
  startNewGamePlus(slot);
  assert.equal(slot.ngPlusCycle, 1);
  slot.gold += 500_000;
  slot.itemProgress.wpn_01.masteryCount = 1; // Mastered in Original Cycle
  slot.itemProgress.wpn_01.masteredCycle = 0;
  const remasterRes = masterItemWithGold(slot, 'wpn_01');
  assert.equal(remasterRes.ok, true);
  assert.equal(slot.itemProgress.wpn_01.masteryCount, 2, 'NewGame+ must support Item^2 re-mastery');
  handlePlayerDeath(slot); // Completes NG+ Bloodline 1 -> NG+ Bloodline 2 (`ach_new_mastery`)!
  assert.ok(slot.unlockedAchievements.ach_new_mastery, '13/15 New Mastery');
  slot = checkpointSaveRoundTrip(slot, 'Checkpoint 5: Post-NewGame+ Item^2');

  /* ========================================================================
   * PHASE 4: 15-Wave Arena Survivor (`ach_survivor`) & 6-Titan 1v1 PvP (`ach_titan_master`)
   * ======================================================================== */
  const survivor = new SurvivorArenaSession(slot, { seed: 1919 });
  let runningHP = survivor.persistentHP;
  for (let w = 1; w <= 15; w += 1) {
    const wSpec = survivor.getCurrentWaveSpec();
    assert.equal(wSpec.wave, w);
    assert.equal(wSpec.isMilestoneBoss, w % 5 === 0);
    runningHP = Math.max(120, runningHP - 12);
    const wRes = survivor.completeWave({ remainingPlayerHP: runningHP, maxShieldHP: 25 });
    assert.equal(wRes.survived, true);
    assert.equal(wRes.persistentHP, runningHP, 'Survivor must preserve exact non-regenerated HP');
    assert.equal(wRes.shieldHP, 25, 'Survivor must refill Shield 100% between waves');
  }
  assert.equal(slot.bestSurvivorWave, 15);
  assert.ok(slot.unlockedAchievements.ach_survivor, '14/15 Survivor');

  // 1v1 Multiplayer Match exercising all 6 Playable Titans (`MP_PLAYABLE_TITANS`) & winning 4-2 (`ach_titan_master`)!
  const mpMatch = new MultiplayerArenaMatch(slot, { playerRole: 'knight' });
  assert.equal(mpMatch.getPlayableTitans().length, 6);
  mpMatch.titanGold = 25_000;
  for (const pt of MP_PLAYABLE_TITANS) {
    const sel = mpMatch.selectPlayableTitan(pt.titanId);
    assert.equal(sel.unlocked && sel.selected, true, `Playable Titan ${pt.titanId} must unlock & select in PvP`);
  }
  for (const roundWinner of ['knight', 'titan', 'knight', 'titan', 'knight', 'knight']) {
    mpMatch.recordRoundResult(roundWinner);
  }
  assert.equal(mpMatch.matchWinner, 'knight');
  assert.equal(slot.multiplayerMatchesWon, 1);
  assert.ok(slot.unlockedAchievements.ach_titan_master, '15/15 Titan Master');

  /* ========================================================================
   * FINAL GATE: Full-Bundle JSON Round-Trip + 15/15 Achievements + 18/18 Cutscenes
   * ======================================================================== */
  saveSys.saveSlot(0, slot);
  const fullBundle = saveSys.exportAllSlotsBundleJSON();
  storage.clear();
  assert.equal(saveSys.importAllSlotsBundleJSON(fullBundle).ok, true);
  const finalSlot = checkpointSaveRoundTrip(saveSys.loadSlot(0), 'Checkpoint 6: Final Career Bundle');

  const finalSummary = summarizeCareerSaveSlot(finalSlot, [...experiencedCutsceneIds]);
  assert.equal(roundTripCount, 6, 'Must verify 6 SaveSystem JSON persistence round-trips across career');
  assert.equal(finalSummary.valid, true);
  assert.deepEqual(finalSummary.nonFiniteFields, []);
  assert.equal(finalSummary.achievementsUnlocked, 15, `Missing achievements: ${finalSummary.missingAchievementIds.join(', ')}`);
  assert.equal(finalSummary.achievementPointsEarned, TOTAL_ACHIEVEMENT_POINTS);
  assert.equal(finalSummary.cutscenesExperienced, 18, `Missing cutscenes: ${finalSummary.missingCutsceneIds.join(', ')}`);
  assert.equal(finalSummary.bestSurvivorWave, 15);
  assert.equal(finalSummary.multiplayerMatchesWon, 1);
});

test('19. Cycle 20 Exhaustive 22-Node Camera-Rail & 18-Cutscene 60 Hz Frame-by-Frame NaN, Gimbal (<0.96) & 33-VO Unclipped Tail-Margin (>=0.25s) Continuity Gate', async () => {
  const {
    auditAll22CastleRailsAndEdges60Hz,
    evaluateEdgeTransitionRail,
  } = await import('../public/js/world/castle_graph.js');
  const {
    MIN_VO_TAIL_MARGIN_SEC,
    auditAll18Cutscenes60HzContinuity,
  } = await import('../public/js/world/cutscene_director.js');

  const castleNodesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/castle_nodes.json'), 'utf8')
  );
  const voiceLinesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/voice_lines.json'), 'utf8')
  );

  // Parse physical ISO-BMFF `mvhd` media duration directly from each `.m4a` file on disk!
  const readM4aDurationSec = (relAudioPath) => {
    const buf = fs.readFileSync(path.join(ROOT_DIR, 'public', relAudioPath));
    for (let i = 0; i + 28 < buf.length; i += 1) {
      if (buf[i] === 0x6d && buf[i + 1] === 0x76 && buf[i + 2] === 0x68 && buf[i + 3] === 0x64) {
        const ver = buf[i + 4];
        if (ver === 0) {
          const ts = buf.readUInt32BE(i + 16);
          const dur = buf.readUInt32BE(i + 20);
          return ts > 0 ? dur / ts : 0;
        }
        if (ver === 1) {
          const ts = buf.readUInt32BE(i + 24);
          const dur = Number(buf.readBigUInt64BE(i + 28));
          return ts > 0 ? dur / ts : 0;
        }
      }
    }
    return 0;
  };

  // 1) Exhaustive 22-Node Catmull-Rom Entry Splines & 28 Graph-Edge Transition Rails @ 60 Hz
  const railReport = auditAll22CastleRailsAndEdges60Hz(castleNodesJson, { fps: 60 });
  assert.equal(railReport.nodesStepped, 22, 'Must step all 22 Castle/Dungeon/Coliseum room camera splines');
  assert.equal(railReport.edgesStepped, 28, 'Must step all 28 outgoing castle_nodes.json graph edges');
  assert.ok(railReport.totalFramesStepped > 8_000, `Expected >8,000 60 Hz rail samples, got ${railReport.totalFramesStepped}`);
  assert.equal(railReport.nanCount, 0, 'Zero NaN/Infinity or zero-length camera vectors allowed on any rail/edge');
  assert.equal(railReport.gimbalFlipCount, 0, 'Zero gimbal lock spikes (|dot(fwd, up)| >= 0.96) allowed on any rail/edge');
  assert.ok(
    railReport.maxAbsDotWorldUp < 0.96,
    `Max rail |dot(camForward, worldUp)| (${railReport.maxAbsDotWorldUp}) must stay strictly < 0.96`
  );
  assert.ok(
    railReport.maxPannedAbsDotWorldUp < 0.96,
    `Max pan-clamped |dot(camForward, worldUp)| (${railReport.maxPannedAbsDotWorldUp}) must stay strictly < 0.96`
  );
  assert.ok(
    railReport.minConsecutiveForwardDot > 0.95,
    `60 Hz rail heading transitions must remain smooth without flips (minDot=${railReport.minConsecutiveForwardDot})`
  );

  // Spot-check endpoint continuity on NODE_10 -> NODE_11 Throne approach transition rail
  const edgeStart = evaluateEdgeTransitionRail('NODE_10', 'NODE_11', 0.0);
  const edgeEnd = evaluateEdgeTransitionRail('NODE_10', 'NODE_11', 1.0);
  assert.deepEqual(edgeStart.position, sampleNodeCameraRail('NODE_10', 1.0).position);
  assert.deepEqual(edgeEnd.position, sampleNodeCameraRail('NODE_11', 0.0).position);

  // 2) Exhaustive 18-Cutscene / 57-Beat @ 60 Hz + All 33 VO Unclipped Tail-Margin (`>= 0.25s`) Audit
  assert.ok(MIN_VO_TAIL_MARGIN_SEC >= 0.25, 'VO tail margin floor must be >= 0.25s');
  const csReport = await auditAll18Cutscenes60HzContinuity({
    voiceLinesJson,
    m4aDurationLookup: (_id, audioPath) => readM4aDurationSec(audioPath),
    dt: 1 / 60,
  });

  assert.equal(csReport.cutscenesStepped, 18, 'Must step all 18 canonical cutscenes');
  assert.equal(csReport.beatsStepped, 57, 'Must step all 57/57 canonical cutscene beats');
  assert.ok(csReport.totalFramesStepped > 9_500, `Expected >9,500 60 Hz cutscene samples, got ${csReport.totalFramesStepped}`);
  assert.equal(csReport.nanCount, 0, 'Zero NaN/Infinity transforms allowed across 60 Hz cutscene stepping');
  assert.equal(csReport.gimbalFlipCount, 0, 'Zero gimbal flips (|dot(fwd, up)| >= 0.96) allowed across all 57 beats');
  assert.ok(
    csReport.maxAbsDotWorldUp < 0.96,
    `Max cutscene |dot(camForward, worldUp)| (${csReport.maxAbsDotWorldUp}) must stay strictly < 0.96`
  );
  assert.ok(csReport.minIntraBeatForwardDot > 0.98, 'Intra-beat 60 Hz camera tracking must be ultra-smooth');

  assert.equal(csReport.voiceLinesAudited, 33, 'Must audit all 33/33 voice_lines.json entries');
  assert.equal(csReport.clippedVoCount, 0, 'Zero Pangean VO lines may clip mid-word');
  assert.ok(
    csReport.minJsonTailMarginSec >= 0.25,
    `Every VO beat must maintain >= 0.25s tail margin over voice_lines.json duration (got ${csReport.minJsonTailMarginSec}s)`
  );
  assert.ok(
    csReport.minM4aTailMarginSec >= 0.25,
    `Every VO beat must maintain >= 0.25s tail margin over physical .m4a duration (got ${csReport.minM4aTailMarginSec}s)`
  );
  assert.ok(
    csReport.minRemainingSceneMarginSec >= 0.25,
    `Every VO line must finish >= 0.25s before cutscene completion (got ${csReport.minRemainingSceneMarginSec}s)`
  );
});

test('20. Cycle 22 + Cycle 40 Deep PCM Waveform & Anti-Mush Spectral Audit Across All 128/128 .m4a Files (33 VO + 84 SFX + 11 Music)', async () => {
  const { execFileSync } = await import('node:child_process');
  const reportPath = path.join(ROOT_DIR, 'build/audits/iter_06_audio_and_cutscenes_report.json');
  const pythonBin = path.join(ROOT_DIR, '.venv/bin/python');
  const auditScript = path.join(ROOT_DIR, 'tools/qa/audit_audio_and_cutscenes.py');

  // Re-run only if Test 12 did not already write the 128-file report in this process
  let report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
  if (!report || report.cycle !== 22 || !report.waveformMasteringSummary || report.totalAudioFilesAudited !== 128) {
    execFileSync(pythonBin, [auditScript], { cwd: ROOT_DIR, encoding: 'utf8' });
    report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  }

  assert.equal(report.totalAudioFilesAudited, 128, 'Must decode-verify all 128 .m4a files');
  assert.deepEqual(report.countsByCategory, { vo: 33, sfx: 84, music: 11 });
  assert.equal(report.errorCount, 0, `Audio waveform mastering errors: ${(report.errors || []).join('; ')}`);

  const summary = report.waveformMasteringSummary;
  assert.ok(summary, 'Expected waveformMasteringSummary block in audit report');
  assert.equal(summary.allAacLcValid, true, 'All 128 .m4a streams must be valid AAC-LC');
  assert.equal(summary.clippedFilesCount, 0, 'Zero .m4a files may contain full-scale clipping bursts');
  assert.equal(summary.silentFilesCount, 0, 'Zero .m4a files may be silent (< -38.0 dBFS)');
  assert.equal(summary.dcOffsetViolationsCount, 0, 'Zero .m4a files may exceed |dcOffset| <= 0.005');
  assert.ok(
    summary.maxAbsSampleObserved <= 0.985,
    `Global maxAbsSample (${summary.maxAbsSampleObserved}) must be <= 0.985`
  );
  assert.equal(summary.maxClippedSampleRatioObserved, 0, 'Global clippedSampleRatio must be strictly 0');
  assert.ok(
    summary.minRmsDbObserved >= -38.0,
    `Global minRmsDb (${summary.minRmsDbObserved} dBFS) must be >= -38.0 dBFS`
  );
  assert.ok(
    summary.maxAbsDcOffsetObserved <= 0.005,
    `Global max |dcOffset| (${summary.maxAbsDcOffsetObserved}) must be <= 0.005`
  );

  const voiceLinesJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, 'public/assets/data/voice_lines.json'), 'utf8')
  );
  const voiceLinesMap = voiceLinesJson.voiceLines || {};
  assert.equal(Object.keys(voiceLinesMap).length, 33);

  const allMetrics = [
    ...(report.audioMetrics.vo || []),
    ...(report.audioMetrics.sfx || []),
    ...(report.audioMetrics.music || []),
  ];
  assert.equal(allMetrics.length, 128);

  for (const m of allMetrics) {
    const label = `${m.category}/${m.file}`;
    assert.equal(m.valid, true, `${label} failed mastering audit`);
    assert.equal(m.aacLcValid, true, `${label} must be AAC-LC`);
    assert.ok(
      m.headerSampleRateHz === 44100 || m.headerSampleRateHz === 48000,
      `${label} sample rate (${m.headerSampleRateHz} Hz) must be 44.1 kHz or 48 kHz`
    );
    assert.ok(m.pcmDurationSec > 0 && Number.isFinite(m.pcmDurationSec), `${label} must have positive duration`);
    assert.ok(
      m.maxAbsSample <= 0.985,
      `${label} maxAbsSample (${m.maxAbsSample}) exceeded <= 0.985 ceiling`
    );
    assert.equal(m.clippedSampleRatio, 0, `${label} clippedSampleRatio (${m.clippedSampleRatio}) must be 0`);
    assert.ok(m.rmsDb >= -38.0, `${label} rmsDb (${m.rmsDb} dBFS) fell below -38.0 dBFS`);
    assert.ok(Math.abs(m.dcOffset) <= 0.005, `${label} |dcOffset| (${m.dcOffset}) exceeded 0.005`);

    if (m.category === 'vo') {
      const voId = m.file.replace(/\.m4a$/, '');
      const vlEntry = voiceLinesMap[voId];
      assert.ok(vlEntry, `Missing voice_lines.json entry for ${voId}`);
      const padSec = vlEntry.durationSec - m.pcmDurationSec;
      assert.ok(
        padSec >= -0.06 && padSec <= 0.75,
        `${label} duration (${m.pcmDurationSec}s) out of sync with voice_lines.json (${vlEntry.durationSec}s)`
      );
    }
  }
});

test('21. Cycle 23 SaveSystem QuotaExceededError Fallback, Legacy v1 Schema Migration & Prototype-Pollution Import Sanitization Gate', async () => {
  const {
    DEFAULT_ACCESSIBILITY_SETTINGS,
    DEFAULT_COACHING_COUNTS,
    stripPrototypePollutionKeys,
    migrateSaveSlotSchema,
  } = await import('../public/js/world/save_system.js');

  /* ========================================================================
   * PART A: Browser localStorage QuotaExceededError & Safari Private Survival
   * ======================================================================== */
  let quotaLocked = false;
  const underlyingMap = new Map();
  const quotaStorage = {
    getItem(k) {
      return underlyingMap.has(k) ? underlyingMap.get(k) : null;
    },
    setItem(k, v) {
      if (quotaLocked) {
        const err = new Error('The quota has been exceeded.');
        err.name = 'QuotaExceededError';
        throw err;
      }
      underlyingMap.set(String(k), String(v));
    },
    removeItem(k) {
      if (quotaLocked) {
        const err = new Error('Safari Private Mode restriction');
        err.name = 'SecurityError';
        throw err;
      }
      underlyingMap.delete(String(k));
    },
    clear() {
      underlyingMap.clear();
    },
  };

  const quotaSaveSys = new SaveSystem(quotaStorage);
  const slot0 = quotaSaveSys.getOrCreateSlot(0, 'Quota Survivor');
  completePrologueNormal(slot0);
  slot0.gold = 12_500;
  quotaSaveSys.saveSlot(0, slot0);
  assert.equal(quotaSaveSys.storageFallbackActive, false);
  assert.equal(quotaSaveSys.lastStorageWarning, null);

  // Trigger mid-session QuotaExceededError -> must NOT throw, must preserve live progress in memory, and record lastStorageWarning!
  quotaLocked = true;
  slot0.gold = 88_888;
  slot0.bloodline = 4;
  assert.doesNotThrow(() => {
    quotaSaveSys.saveSlot(0, slot0);
    quotaSaveSys.saveGlobalSettings({
      musicVolume: 0.42,
      accessibility: { colorblindMode: 'DEUTERANOPIA', subtitleSize: 'LARGE', reducedMotionScale: 0.5 },
    });
  });

  assert.equal(quotaSaveSys.storageFallbackActive, true, 'QuotaExceededError must activate graceful in-memory fallback');
  assert.ok(quotaSaveSys.lastStorageWarning, 'QuotaExceededError must populate lastStorageWarning telemetry');
  assert.equal(quotaSaveSys.lastStorageWarning.fallbackMode, 'IN_MEMORY');
  assert.ok(
    quotaSaveSys.recoveryLog.some((r) => r.reason === 'STORAGE_QUOTA_OR_ACCESS_ERROR' && r.code === 'QuotaExceededError'),
    'recoveryLog must record QuotaExceededError event'
  );

  // Reloading while quota is STILL exceeded must return the latest 88,888g / BL 4 state (zero progress loss!)
  const reloadedDuringQuota = quotaSaveSys.loadSlot(0);
  assert.equal(reloadedDuringQuota.gold, 88_888, 'In-memory fallback must return latest post-quota gold without reverting to stale storage');
  assert.equal(reloadedDuringQuota.bloodline, 4);
  const settingsDuringQuota = quotaSaveSys.loadGlobalSettings();
  assert.equal(settingsDuringQuota.musicVolume, 0.42);
  assert.equal(settingsDuringQuota.accessibility.colorblindMode, 'DEUTERANOPIA');
  assert.equal(settingsDuringQuota.accessibility.subtitleSize, 'LARGE');
  assert.equal(settingsDuringQuota.accessibility.reducedMotionScale, 0.5);

  // Once quota is freed, next save flushes cleanly back to underlying storage!
  quotaLocked = false;
  reloadedDuringQuota.gold = 99_999;
  quotaSaveSys.saveSlot(0, reloadedDuringQuota);
  assert.equal(quotaSaveSys.getStorageHealth().fallbackKeysCount, 1); // Only GLOBAL_SETTINGS remains in shadow map until next settings write
  assert.equal(JSON.parse(underlyingMap.get(`${SAVE_STORAGE_PREFIX}0`)).gold, 99_999);

  // Also test total Safari Private Mode Lockdown (both getItem AND setItem throw SecurityError)
  const lockedPrivateStorage = {
    getItem() {
      const e = new Error('Access denied');
      e.name = 'SecurityError';
      throw e;
    },
    setItem() {
      const e = new Error('Access denied');
      e.name = 'SecurityError';
      throw e;
    },
    removeItem() {
      const e = new Error('Access denied');
      e.name = 'SecurityError';
      throw e;
    },
  };
  const privateSaveSys = new SaveSystem(lockedPrivateStorage);
  const privSlot = privateSaveSys.getOrCreateSlot(1, 'Private Mode Knight');
  privSlot.gold = 7_777;
  privateSaveSys.saveSlot(1, privSlot);
  assert.equal(privateSaveSys.loadSlot(1).gold, 7_777);
  assert.equal(privateSaveSys.lastStorageWarning.code, 'SecurityError');

  /* ========================================================================
   * PART B: Legacy v1 / Partial JSON Forward Migration (Cycle 15–23 Fields)
   * ======================================================================== */
  const legacyV1Payload = {
    schemaVersion: 1,
    prologueCompleted: true,
    mode: 'NegativeBloodline',
    bloodline: -4,
    ngPlusCycle: 2,
    level: 19,
    gold: 74_500,
    characterXP: 1_850, // Legacy v1 XP field (missing currentLevelXP)
    ownedItems: ['wpn_01', 'wpn_12', 'shd_01', 'hlm_01', 'arm_01'],
    equipped: {
      weapon: 'wpn_12',
      shield: 'shd_01',
      helmet: 'hlm_01',
      armor: 'arm_01',
      ring: null,
    },
    currentNodeId: 'NODE_04',
    currentRun: {
      visitedNodes: ['NODE_01', 'NODE_02', 'NODE_03A', 'NODE_04'],
      openedChests: ['chest_01'],
    },
    // Intentionally missing: accessibility, coachingCounts, top-level openedChests, ngPlusTier, negativeBloodlineDepth, unlockFlags, itemProgress
  };

  const migCheck = migrateSaveSlotSchema(legacyV1Payload, 2);
  assert.equal(migCheck.schemaVersion, CURRENT_SAVE_SCHEMA_VERSION);
  assert.equal(migCheck.ngPlusTier, 2);
  assert.equal(migCheck.negativeBloodlineDepth, 4);
  assert.deepEqual(migCheck.openedChests, ['chest_01']);

  const migSaveSys = new SaveSystem();
  const migImport = migSaveSys.importSlotJSON(2, JSON.stringify(legacyV1Payload));
  assert.equal(migImport.ok, true);
  const migratedSlot = migSaveSys.loadSlot(2);

  // Lossless preservation of legacy v1 progression
  assert.equal(migratedSlot.schemaVersion, CURRENT_SAVE_SCHEMA_VERSION);
  assert.equal(migratedSlot.gold, 74_500);
  assert.equal(migratedSlot.level, 19);
  assert.equal(migratedSlot.currentLevelXP, 1_850);
  assert.equal(migratedSlot.bloodline, -4);
  assert.equal(migratedSlot.equipped.weapon, 'wpn_12');
  assert.equal(migratedSlot.currentNodeId, 'NODE_04');

  // Auto-migrated Cycle 15–23 defaults & derived fields
  assert.deepEqual(migratedSlot.accessibility, DEFAULT_ACCESSIBILITY_SETTINGS);
  assert.deepEqual(migratedSlot.coachingCounts, DEFAULT_COACHING_COUNTS);
  assert.deepEqual(migratedSlot.openedChests, ['chest_01']);
  assert.deepEqual(migratedSlot.currentRun.openedChests, ['chest_01']);
  assert.equal(migratedSlot.ngPlusTier, 2);
  assert.equal(migratedSlot.negativeBloodlineDepth, 4);

  /* ========================================================================
   * PART C: Hostile / Tampered Import Sanitization & Zero Prototype Pollution
   * ======================================================================== */
  const hostileRawJSON =
    '{' +
    '"__proto__":{"pollutedAdmin":true,"isDeathless":"yes"},' +
    '"constructor":{"prototype":{"pwnedPrototype":1337}},' +
    '"slot":{' +
      '"__proto__":{"slotProtoPolluted":true},' +
      '"prologueCompleted":true,' +
      '"gold":-999999,' +
      '"level":-88,' +
      '"currentHP":-42000,' +
      '"unspentSkillPoints":-500,' +
      '"skeletonKeys":-12,' +
      '"ngPlusCycle":-3,' +
      '"ngPlusTier":-9,' +
      '"negativeBloodlineDepth":999,' +
      '"allocatedStats":{"health":-15,"attack":"NaN","__proto__":{"statPolluted":1}},' +
      '"equipped":{"weapon":"toString","shield":"wpn_fake_999","helmet":"__proto__","armor":"constructor","ring":"valueOf"},' +
      '"ownedItems":["wpn_01","wpn_does_not_exist","__proto__","toString","constructor"],' +
      '"masteredItems":["wpn_01","toString","wpn_ghost"],' +
      '"unlockedAchievements":{"__proto__":{"achPolluted":true},"ach_training_day":true,"evil_script_key":true},' +
      '"currentNodeId":"constructor",' +
      '"openedChests":["chest_01","__proto__",""],' +
      '"accessibility":{"colorblindMode":"HACKED_MODE","reducedMotionScale":99,"subtitleSize":"GIANT_999","stickDeadzone":-5,"swipeSensitivity":99}' +
    '}' +
    '}';

  const stripProbe = stripPrototypePollutionKeys(JSON.parse(hostileRawJSON));
  assert.ok(stripProbe.strippedCount >= 4, `Expected >= 4 dangerous keys stripped, got ${stripProbe.strippedCount}`);

  const hostileSaveSys = new SaveSystem();
  const sanitizedImport = hostileSaveSys.importSlotJSON(0, hostileRawJSON);
  assert.equal(sanitizedImport.ok, true);
  assert.equal(sanitizedImport.healed, true);
  assert.ok(
    sanitizedImport.issues.includes('PROTOTYPE_POLLUTION_KEY_STRIPPED'),
    `Expected PROTOTYPE_POLLUTION_KEY_STRIPPED in issues (${sanitizedImport.issues.join(', ')})`
  );

  // Verify ZERO Object.prototype mutation anywhere in the JS runtime!
  const freshProbeObj = {};
  assert.equal(freshProbeObj.pollutedAdmin, undefined);
  assert.equal(freshProbeObj.isDeathless, undefined);
  assert.equal(freshProbeObj.pwnedPrototype, undefined);
  assert.equal(freshProbeObj.slotProtoPolluted, undefined);
  assert.equal(freshProbeObj.statPolluted, undefined);
  assert.equal(freshProbeObj.achPolluted, undefined);

  const clean = sanitizedImport.slot;
  assert.equal(clean.gold, 0, 'Negative gold injection must clamp to 0');
  assert.equal(clean.level, 1, 'Negative level injection must clamp to 1');
  assert.ok(clean.currentHP >= 600 && clean.currentHP === clean.maxHP, 'Negative HP must heal to full MaxHP');
  assert.equal(clean.unspentSkillPoints, 0);
  assert.equal(clean.skeletonKeys, 0);
  assert.equal(clean.ngPlusCycle, 0);
  assert.equal(clean.ngPlusTier, 0);
  assert.equal(clean.negativeBloodlineDepth, 10, 'Out-of-bounds negativeBloodlineDepth (999) must clamp to max 10');
  assert.deepEqual(clean.equipped, STARTER_LOADOUT, 'Object.prototype method names ("toString", "constructor", "valueOf") must NEVER pass item lookup');
  assert.deepEqual(clean.ownedItems.sort(), [...STARTER_OWNED_ITEMS].sort());
  assert.deepEqual(clean.masteredItems, ['wpn_01']);
  assert.deepEqual(clean.unlockedAchievements, { ach_training_day: true });
  assert.equal(clean.currentNodeId, 'NODE_01', '"constructor" nodeId must repair to NODE_01');
  assert.deepEqual(clean.openedChests, ['chest_01']);
  assert.equal(clean.accessibility.colorblindMode, 'NONE');
  assert.equal(clean.accessibility.reducedMotionScale, 1.0);
  assert.equal(clean.accessibility.subtitleSize, 'NORMAL');
  assert.equal(clean.accessibility.stickDeadzone, 0.05);
  assert.equal(clean.accessibility.swipeSensitivity, 1.50);

  // Also verify negative negativeBloodlineDepth (-99) clamps to 0 & hostile 5-slot Bundle Import strips prototype pollution cleanly
  const negDepthSlotJSON = '{"negativeBloodlineDepth":-99,"__proto__":{"bundleSlotPolluted":true}}';
  const hostileBundleJSON =
    '{"slots":[' + hostileRawJSON + ',' + negDepthSlotJSON + ',null],"globalSettings":{"__proto__":' +
    '{"badGlobalProto":1},"musicVolume":-9,"dodgeButtonScale":99}}';
  const bundleRes = hostileSaveSys.importAllSlotsBundleJSON(hostileBundleJSON);
  assert.equal(bundleRes.ok, true);
  assert.equal(bundleRes.importedCount, 2);
  assert.ok(bundleRes.strippedPrototypeKeys >= 5);
  assert.equal(({}).pollutedAdmin, undefined);
  assert.equal(({}).bundleSlotPolluted, undefined);
  assert.equal(({}).badGlobalProto, undefined);
  assert.equal(hostileSaveSys.loadSlot(1).negativeBloodlineDepth, 0, 'Negative negativeBloodlineDepth (-99) must clamp to 0');
  assert.equal(hostileSaveSys.loadGlobalSettings().musicVolume, 0.0);
  assert.equal(hostileSaveSys.loadGlobalSettings().dodgeButtonScale, 1.50);
});

test('22. Cycle 26 Exhaustive NG+0 -> NG+5 Multi-Cycle Inheritance, Restart Bloodline 1 vs Rebirth vs Endings A/B/C Carryover & Zero-Duplication Matrix', async () => {
  const { ALL_ITEMS } = await import('../public/js/data/items_db.js');
  const { buyStoreItem, allocateSkillPoint } = await import('../public/js/game/progression_xp.js');

  const totalSkillPointBudget = (s) =>
    (s.unspentSkillPoints ?? 0) +
    (s.allocatedStats?.health ?? 0) +
    (s.allocatedStats?.attack ?? 0) +
    (s.allocatedStats?.shield ?? 0) +
    (s.allocatedStats?.magic ?? 0);

  /* ========================================================================
   * PART A: Side-by-Side Carryover Matrix Across All 6 Generational Transitions
   * ======================================================================== */
  const buildMidCareerBaselineSlot = () => {
    const s = createFreshSaveSlot(0, 'Carryover Matrix Baseline');
    completePrologueNormal(s);
    s.bloodline = 6;
    s.level = 24;
    s.currentLevelXP = 1_450;
    s.totalLifetimeXP = 189_400;
    s.characterXP = 1_450;
    s.unspentSkillPoints = 7;
    s.allocatedStats = { health: 12, attack: 18, shield: 6, magic: 4 };
    s.gold = 642_500;
    for (const id of ['wpn_14', 'shd_12', 'arm_04', 'rng_06']) {
      if (!s.ownedItems.includes(id)) s.ownedItems.push(id);
      s.itemProgress[id].owned = true;
    }
    s.equipped = {
      weapon: 'wpn_14',
      shield: 'shd_12',
      helmet: 'hlm_01',
      armor: 'arm_04',
      ring: 'rng_06',
    };
    // Master wpn_01 in NG+0 and give wpn_14 partial 650 XP
    s.itemProgress.wpn_01.xp = getItemMasteryTargetXP('wpn_01', 0);
    s.itemProgress.wpn_01.masteredCycle = 0;
    s.itemProgress.wpn_01.everMastered = true;
    s.itemProgress.wpn_01.masteryCount = 1;
    s.itemMastery.wpn_01 = { xp: s.itemProgress.wpn_01.xp, masteredTier: 1 };
    s.itemProgress.wpn_14.xp = 650;
    s.itemMastery.wpn_14 = { xp: 650, masteredTier: 0 };

    s.currentNodeId = 'NODE_04';
    s.currentRun.visitedNodes = ['NODE_01', 'NODE_02', 'NODE_03A', 'NODE_04'];
    s.currentRun.openedChests = ['chest_01', 'chest_03'];
    s.obeliskUnlocked = true;
    s.soulCellsCleared = { kuero: true, gortoel: true, ealoseum: false };
    s.dragoorDropsClaimed = { kuero: true, gortoel: true, ealoseum: false };
    const tot = computePlayerTotals(s);
    s.maxHP = tot.maxHP;
    s.currentHP = tot.maxHP;
    return s;
  };

  const baseSnap = buildMidCareerBaselineSlot();
  const baseSPBudget = totalSkillPointBudget(baseSnap);
  const baseOwnedSorted = [...baseSnap.ownedItems].sort();

  // 1) Mid-Castle Death Rebirth (`handlePlayerDeath`)
  const sDeath = structuredClone(baseSnap);
  handlePlayerDeath(sDeath);
  assert.equal(sDeath.bloodline, 7);
  assert.equal(sDeath.level, 24);
  assert.equal(sDeath.currentLevelXP, 1_450);
  assert.equal(totalSkillPointBudget(sDeath), baseSPBudget);
  assert.deepEqual(sDeath.allocatedStats, baseSnap.allocatedStats);
  assert.equal(sDeath.gold, 642_500);
  assert.deepEqual([...sDeath.ownedItems].sort(), baseOwnedSorted);
  assert.deepEqual(sDeath.equipped, baseSnap.equipped);
  assert.equal(sDeath.itemProgress.wpn_01.masteryCount, 1);
  assert.equal(sDeath.itemProgress.wpn_14.xp, 650);
  assert.deepEqual(sDeath.currentRun.openedChests, [], 'Rebirth must reset currentRun.openedChests for new run');
  assert.equal(sDeath.obeliskUnlocked, true, 'Obelisk unlock persists across Bloodlines within same NG+ cycle');
  assert.deepEqual(sDeath.soulCellsCleared, { kuero: true, gortoel: true, ealoseum: false });

  // 2) Ending A Kneel (`resolveGodKingMidFightChoice('CHOICE_JOIN_RAIDRIAR')`)
  const sEndA = structuredClone(baseSnap);
  sEndA.currentNodeId = 'NODE_11';
  const resA = resolveGodKingMidFightChoice(sEndA, 'CHOICE_JOIN_RAIDRIAR');
  assert.equal(resA.endingCode, 'ENDING_A');
  assert.equal(sEndA.bloodline, 7);
  assert.equal(sEndA.godKingKills, 0, 'Ending A Kneel must NOT increment godKingKills');
  assert.ok(sEndA.unlockedAchievements.ach_not_in_kansas);
  assert.equal(sEndA.level, 24);
  assert.equal(totalSkillPointBudget(sEndA), baseSPBudget);
  assert.equal(sEndA.gold, 642_500);
  assert.deepEqual([...sEndA.ownedItems].sort(), baseOwnedSorted);
  assert.equal(sEndA.itemProgress.wpn_14.xp, 650);
  assert.deepEqual(sEndA.currentRun.openedChests, []);

  // 3) Ending B Usurper (`completeGodKingVictory`)
  const sEndB = structuredClone(baseSnap);
  sEndB.currentNodeId = 'NODE_11';
  const resB = completeGodKingVictory(sEndB);
  assert.equal(resB.endingCode, 'ENDING_B');
  assert.equal(sEndB.bloodline, 7);
  assert.equal(sEndB.godKingKills, 1);
  assert.equal(sEndB.infinityBladeStoreUnlocked, true);
  assert.equal(sEndB.ownedItems.includes('wpn_43'), false, 'Ending B unlocks wpn_43 in Store, never grants free');
  assert.equal(isItemUnlockedInStore('wpn_43', sEndB), true);
  assert.equal(sEndB.level, 24);
  assert.equal(totalSkillPointBudget(sEndB), baseSPBudget);
  assert.equal(sEndB.gold, 642_500);
  assert.deepEqual([...sEndB.ownedItems].sort(), baseOwnedSorted);
  assert.deepEqual(sEndB.currentRun.openedChests, []);

  // 4a) Ending C True Awakening -> Continue Current Cycle (`continueCurrentCycleAfterArcharin`)
  const sEndCCont = structuredClone(baseSnap);
  sEndCCont.currentNodeId = 'NODE_18';
  completeRebirthChamberVictory(sEndCCont);
  continueCurrentCycleAfterArcharin(sEndCCont);
  assert.equal(sEndCCont.bloodline, 7);
  assert.equal(sEndCCont.ngPlusCycle, 0);
  assert.equal(sEndCCont.newGamePlusEligible, true);
  assert.equal(sEndCCont.level, 24);
  assert.equal(totalSkillPointBudget(sEndCCont), baseSPBudget);
  assert.equal(sEndCCont.gold, 642_500, 'Continuing current cycle after Archarin preserves all gold');
  assert.deepEqual([...sEndCCont.ownedItems].sort(), baseOwnedSorted, 'Continuing current cycle preserves all gear');
  assert.deepEqual(sEndCCont.soulCellsCleared, { kuero: true, gortoel: true, ealoseum: false });
  assert.deepEqual(sEndCCont.currentRun.openedChests, []);

  // 4b) Ending C True Awakening -> Start NewGame+ (`startNewGamePlus`)
  const sEndCNG = structuredClone(baseSnap);
  sEndCNG.currentNodeId = 'NODE_18';
  completeRebirthChamberVictory(sEndCNG);
  startNewGamePlus(sEndCNG);
  assert.equal(sEndCNG.ngPlusCycle, 1);
  assert.equal(sEndCNG.bloodline, 1);
  assert.equal(sEndCNG.level, 24, 'NewGame+ preserves exact Character Level');
  assert.equal(totalSkillPointBudget(sEndCNG), baseSPBudget, 'NewGame+ preserves exact allocated + unspent Skill Points');
  assert.deepEqual(sEndCNG.allocatedStats, baseSnap.allocatedStats);
  assert.equal(sEndCNG.gold, 0, 'NewGame+ wipes Gold to 0');
  assert.deepEqual([...sEndCNG.ownedItems].sort(), [...STARTER_OWNED_ITEMS].sort(), 'NewGame+ resets inventory to 4-piece starter kit');
  assert.deepEqual(sEndCNG.equipped, STARTER_LOADOUT);
  assert.equal(sEndCNG.itemProgress.wpn_01.everMastered, true, 'Historical everMastered persists into NG+');
  assert.equal(sEndCNG.itemProgress.wpn_01.masteryCount, 1);
  assert.equal(sEndCNG.itemProgress.wpn_01.xp, 0, 'Active item XP resets to 0 for Item^2 re-mastery');
  assert.equal(isItemMasteredInCycle(sEndCNG, 'wpn_01'), false);
  assert.equal(sEndCNG.obeliskUnlocked, false, 'NewGame+ re-seals Dungeon Obelisk');
  assert.deepEqual(sEndCNG.soulCellsCleared, { kuero: false, gortoel: false, ealoseum: false });
  assert.deepEqual(sEndCNG.dragoorDropsClaimed, { kuero: false, gortoel: false, ealoseum: false });
  assert.deepEqual(sEndCNG.currentRun.openedChests, []);

  // 5) Negative Bloodlines `-1..-10` -> `Restart Bloodline 1` (Early-Exit Smuggle Guard vs BL -10 Permanent Unlock)
  const negSlot = createFreshSaveSlot(1, 'Negative Carryover');
  triggerNegativeBloodlineFromPrologue(negSlot, {
    landedCounterHitsInTutorial: 0,
    selectedRestartCastle: true,
  });
  assert.equal(negSlot.bloodline, -1);
  assert.equal(negSlot.darkMechLoanActive, true);
  assert.equal(negSlot.equipped.weapon, 'wpn_54');

  // Descend only to BL -5 (< 10 depth) & call `restartBloodlineOne` -> must strip loaned Dark Mech without unlocking in Store!
  while (negSlot.bloodline > -5) {
    handlePlayerDeath(negSlot);
  }
  assert.equal(negSlot.bloodline, -5);
  assert.equal(negSlot.darkMechUnlocked, false);
  const earlyExitCopy = structuredClone(negSlot);
  restartBloodlineOne(earlyExitCopy);
  assert.equal(earlyExitCopy.bloodline, 1);
  assert.equal(earlyExitCopy.darkMechLoanActive, false);
  assert.deepEqual(earlyExitCopy.equipped, STARTER_LOADOUT, 'Leaving Negative BL before -10 must strip loaned Dark Mech gear');
  assert.equal(isItemUnlockedInStore('wpn_54', earlyExitCopy), false);

  // Now finish descending -5 -> -10 -> unlocks Dark Mech permanently in Store -> `restartBloodlineOne` keeps unlock!
  while (negSlot.bloodline > -10) {
    handlePlayerDeath(negSlot);
  }
  assert.equal(negSlot.bloodline, -10);
  assert.equal(negSlot.darkMechUnlocked, true);
  restartBloodlineOne(negSlot);
  assert.equal(negSlot.bloodline, 1);
  assert.equal(negSlot.darkMechUnlocked, true);
  for (const dmId of DARK_MECH_ITEM_IDS) {
    assert.equal(isItemUnlockedInStore(dmId, negSlot), true, `${dmId} must remain unlocked in Store after BL -10 -> BL 1`);
  }

  // Repeated `restartBloodlineOne` spam (10x) on positive slot must yield 0 Gold / XP / Skill-Point duplication!
  const spamSlot = buildMidCareerBaselineSlot();
  for (let r = 0; r < 10; r += 1) {
    restartBloodlineOne(spamSlot);
  }
  assert.equal(spamSlot.bloodline, 1);
  assert.equal(spamSlot.gold, 642_500, 'Restart Bloodline 1 spam must NOT duplicate or alter Gold');
  assert.equal(spamSlot.level, 24, 'Restart Bloodline 1 spam must NOT duplicate Level');
  assert.equal(spamSlot.currentLevelXP, 1_450, 'Restart Bloodline 1 spam must NOT duplicate XP');
  assert.equal(totalSkillPointBudget(spamSlot), baseSPBudget, 'Restart Bloodline 1 spam must NOT duplicate Skill Points');

  /* ========================================================================
   * PART B: Continuous NG+0 -> NG+5 Escalation, Store Unlocks & Anti-Exploit Gate
   * ======================================================================== */
  const saveSys = new SaveSystem();
  let dynSlot = createFreshSaveSlot(0, 'Six-Cycle Dynasty');
  completePrologueNormal(dynSlot);
  // Unlock Raidriar Store + BL -10 Dark Mech in NG+0 so Store tier deltas isolate NG+1 vs NG+2+ unlocks cleanly
  completeGodKingVictory(dynSlot);
  dynSlot.darkMechUnlocked = true;
  dynSlot.reachedNegativeBloodline10 = true;
  dynSlot.unlockFlags.reachedNegativeBloodline10 = true;

  const baseWpn01Target = getItemMasteryTargetXP('wpn_01', 0);
  const storeCountByCycle = [];

  for (let cycle = 0; cycle <= 5; cycle += 1) {
    assert.equal(dynSlot.ngPlusCycle, cycle);

    // 1) Store Tier Unlock Matrix across NG+0 -> NG+1 (Item^2) -> NG+2..NG+5 (Item^3+ Shard)
    const unlockedIds = ALL_ITEMS.filter((it) => isItemUnlockedInStore(it.id, dynSlot)).map((it) => it.id);
    storeCountByCycle.push(unlockedIds.length);
    if (cycle === 0) {
      assert.equal(isItemUnlockedInStore('wpn_51', dynSlot), false, 'NG+1 gear locked in NG+0');
      assert.equal(isItemUnlockedInStore('wpn_52', dynSlot), false, 'Shard (wpn_52) locked in NG+0');
    } else if (cycle === 1) {
      assert.equal(isItemUnlockedInStore('wpn_51', dynSlot), true, 'NG+1 gear unlocked in NG+1');
      assert.equal(isItemUnlockedInStore('arm_08', dynSlot), true, 'Omega XOS-7 unlocked in NG+1');
      assert.equal(isItemUnlockedInStore('wpn_52', dynSlot), false, 'Shard (wpn_52) still locked in NG+1');
      assert.ok(storeCountByCycle[1] > storeCountByCycle[0], 'NG+1 must strictly expand Store catalog');
    } else {
      assert.equal(isItemUnlockedInStore('wpn_52', dynSlot), true, `Shard (wpn_52) must be unlocked in NG+${cycle}`);
      if (cycle === 2) {
        assert.equal(storeCountByCycle[2], storeCountByCycle[1] + 1, 'NG+2 unlocks Shard (+1 final Store item)');
      } else {
        assert.equal(storeCountByCycle[cycle], storeCountByCycle[2], `NG+${cycle} preserves complete Store unlock ceiling`);
      }
    }

    // 2) Chest & Soul-Cell Anti-Duplication within Cycle `cycle`
    dynSlot.currentNodeId = 'NODE_01';
    advanceToCastleNode(dynSlot, 'NODE_02');
    const goldBeforeChest = dynSlot.gold;
    const chest1 = openCastleChest(dynSlot, 'NODE_02');
    assert.equal(chest1.opened, true);
    const goldAfterFirstChest = dynSlot.gold;
    const ownedCountAfterFirstChest = dynSlot.ownedItems.length;
    const chest2Dup = openCastleChest(dynSlot, 'NODE_02');
    assert.equal(chest2Dup.opened, false, 'Tapping an opened chest in the same run must reject duplicate loot');
    assert.equal(dynSlot.gold, goldAfterFirstChest, 'Duplicate chest tap must award 0 extra Gold');
    assert.equal(dynSlot.ownedItems.length, ownedCountAfterFirstChest, 'Duplicate chest tap must award 0 extra items');
    assert.ok(dynSlot.gold >= goldBeforeChest);

    // Soul Cell Kuero (`NODE_15`) Dragoor drop (`rng_17`) once per NG+ cycle, 0 on repeat kill in same cycle!
    dynSlot.gold += 600_000;
    if (!dynSlot.ownedItems.includes('wpn_43')) {
      assert.equal(buyStoreItem(dynSlot, 'wpn_43', { autoEquip: true }).ok, true);
    } else {
      dynSlot.equipped.weapon = 'wpn_43';
    }
    dynSlot.currentNodeId = 'NODE_14A';
    activateObeliskInDungeon(dynSlot);
    const kueroKill1 = recordNodeVictory(dynSlot, 'NODE_15');
    assert.equal(kueroKill1.droppedItemId, 'rng_17', `NG+${cycle} first Kuero kill must drop rng_17`);
    const kueroKill2Dup = recordNodeVictory(dynSlot, 'NODE_15');
    assert.equal(kueroKill2Dup.droppedItemId, null, `NG+${cycle} repeat Kuero kill in same cycle must NOT duplicate Dragoor drop`);
    recordNodeVictory(dynSlot, 'NODE_16');
    recordNodeVictory(dynSlot, 'NODE_17');

    // 3) Item^(cycle+1) Re-Mastery Escalation & Same-Cycle Mastery Anti-Duplication Gate
    dynSlot.equipped.weapon = 'wpn_01';
    assert.equal(isItemMasteredInCycle(dynSlot, 'wpn_01'), false, `wpn_01 must start unmastered in NG+${cycle}`);
    assert.equal(
      getItemMasteryTargetXP('wpn_01', cycle),
      baseWpn01Target * (cycle + 1),
      `NG+${cycle} mastery target XP must scale linearly by ${cycle + 1}x`
    );

    const spBudgetBeforeMaster = totalSkillPointBudget(dynSlot);
    const lvlBeforeMaster = dynSlot.level;
    dynSlot.gold += 900_000;
    const masterRes = masterItemWithGold(dynSlot, 'wpn_01');
    assert.equal(masterRes.ok, true, `Instant Gold Mastery must succeed on unmastered wpn_01 in NG+${cycle}`);
    assert.equal(isItemMasteredInCycle(dynSlot, 'wpn_01'), true);
    assert.equal(dynSlot.itemProgress.wpn_01.masteryCount, cycle + 1, `wpn_01 must reach Item^${cycle + 1}`);
    const levelUpsFromMasteryXP = dynSlot.level - lvlBeforeMaster;
    assert.equal(
      totalSkillPointBudget(dynSlot),
      spBudgetBeforeMaster + 1 + levelUpsFromMasteryXP * 2,
      `NG+${cycle} mastery must award exact +1 Mastery SP (+ 2*levelsGained) with 0 extra SP drift`
    );

    // Spend 1 SP into attack so allocatedStats grow across NG+0..NG+5
    assert.equal(allocateSkillPoint(dynSlot, 'attack', 1).ok, true);

    // Attempt duplicate `masterItemWithGold` & `distributeBattleXPToLoadout` on already-mastered Loadout -> 0 extra Mastery SP!
    const goldBeforeDupMaster = dynSlot.gold;
    const spBeforeDupMaster = totalSkillPointBudget(dynSlot);
    const dupMaster = masterItemWithGold(dynSlot, 'wpn_01');
    assert.equal(dupMaster.ok, false, 'Re-mastering an already-mastered item in the SAME cycle must fail cleanly');
    assert.equal(dynSlot.gold, goldBeforeDupMaster, 'Rejected duplicate mastery must deduct 0 Gold');
    assert.equal(totalSkillPointBudget(dynSlot), spBeforeDupMaster, 'Rejected duplicate mastery must grant 0 SP');

    // Equip ONLY mastered wpn_01 (or check wpn_01 slot breakdown) during battle XP distribution
    const distDup = distributeBattleXPToLoadout(dynSlot, 4_000);
    const wpn01Break = distDup.slotBreakdown.find((b) => b.itemId === 'wpn_01');
    assert.equal(wpn01Break.status, 'discarded_mastered');
    assert.equal(wpn01Break.absorbedXP, 0, 'Already-mastered item must absorb 0 battle XP');
    assert.equal(wpn01Break.newlyMastered, false, 'Already-mastered item must NOT re-fire newlyMastered SP');

    // 4) SaveSystem JSON Round-Trip + Advance to NG+(cycle+1) if cycle < 5
    saveSys.saveSlot(0, dynSlot);
    dynSlot = saveSys.loadSlot(0);
    assert.equal(dynSlot.ngPlusCycle, cycle);
    assert.equal(dynSlot.itemProgress.wpn_01.masteryCount, cycle + 1);

    if (cycle < 5) {
      const lvlSnapshot = dynSlot.level;
      const spSnapshot = totalSkillPointBudget(dynSlot);
      const allocSnapshot = { ...dynSlot.allocatedStats };
      dynSlot.currentNodeId = 'NODE_18';
      completeRebirthChamberVictory(dynSlot);
      const ngStep = startNewGamePlus(dynSlot);
      assert.equal(ngStep.ngPlusCycle, cycle + 1);
      assert.equal(dynSlot.ngPlusCycle, cycle + 1);
      assert.equal(ngStep.masteryTargetMultiplier, cycle + 2);
      assert.equal(dynSlot.bloodline, 1);
      assert.equal(dynSlot.gold, 0);
      assert.equal(dynSlot.level, lvlSnapshot, `NG+${cycle} -> NG+${cycle + 1} must conserve Level`);
      assert.equal(totalSkillPointBudget(dynSlot), spSnapshot, `NG+${cycle} -> NG+${cycle + 1} must conserve total SP`);
      assert.deepEqual(dynSlot.allocatedStats, allocSnapshot, `NG+${cycle} -> NG+${cycle + 1} must conserve allocatedStats`);
    }
  }

  assert.equal(dynSlot.ngPlusCycle, 5, 'Lineage must complete full NG+0 -> NG+5 climb');
  assert.equal(dynSlot.itemProgress.wpn_01.masteryCount, 6, 'wpn_01 must reach Item^6 masteryCount === 6 in NG+5');
  assert.ok(dynSlot.allocatedStats.attack >= 6, 'Cumulative allocated attack stats must persist across all 6 cycles');
});





