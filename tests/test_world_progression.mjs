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
  DARK_MECH_ITEM_IDS,
  DARK_MECH_LOADOUT,
  MAX_SAVE_SLOTS,
  STARTER_LOADOUT,
  STARTER_OWNED_ITEMS,
  SaveSystem,
  createFreshSaveSlot
} from '../public/js/game/save_system.js';

import {
  ARENA_PLAYABLE_TITANS,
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

import { computePlayerTotals } from '../public/js/game/progression_xp.js';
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

  const tierUnlock = mp.unlockTitanTier(2); // Unlock Feral Troll
  assert.equal(tierUnlock.unlocked, true);
  assert.equal(mp.getActivePlayableTitanSpec().titanId, 'titan_22');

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

test('12. Automated 81-File Audio Mastering (33 VO + 37 SFX + 11 Music) & 18-Cutscene Beat Integrity Audit', () => {
  const voDir = path.join(ROOT_DIR, 'public/assets/audio/vo');
  const sfxDir = path.join(ROOT_DIR, 'public/assets/audio/sfx');
  const musicDir = path.join(ROOT_DIR, 'public/assets/audio/music');

  const voFiles = fs.readdirSync(voDir).filter((f) => f.endsWith('.m4a')).sort();
  const sfxFiles = fs.readdirSync(sfxDir).filter((f) => f.endsWith('.m4a')).sort();
  const musicFiles = fs.readdirSync(musicDir).filter((f) => f.endsWith('.m4a')).sort();

  assert.equal(voFiles.length, 33, 'Expected all 33 spoken Pangean VO .m4a files');
  assert.equal(sfxFiles.length, 37, 'Expected all 37 SFX .m4a files');
  assert.equal(musicFiles.length, 11, 'Expected all 11 Music stem .m4a files');
  assert.equal(voFiles.length + sfxFiles.length + musicFiles.length, 81, 'Expected 81 total .m4a audio files');

  // Execute full 81-file PCM waveform & 18-cutscene beat auditor (`tools/qa/audit_audio_and_cutscenes.py`)
  const pyBin = fs.existsSync(path.join(ROOT_DIR, '.venv/bin/python'))
    ? path.join(ROOT_DIR, '.venv/bin/python')
    : 'python3';
  const stdout = execFileSync(
    pyBin,
    [path.join(ROOT_DIR, 'tools/qa/audit_audio_and_cutscenes.py')],
    { cwd: ROOT_DIR, encoding: 'utf8', timeout: 30000 }
  );
  assert.match(stdout, /files=81\/81/);
  assert.match(stdout, /errors=0/);

  const reportPath = path.join(ROOT_DIR, 'build/audits/iter_06_audio_and_cutscenes_report.json');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.totalAudioFilesAudited, 81);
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

