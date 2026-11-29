import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
  for (const scene of Object.values(CUTSCENES)) {
    const playableBeats = scene.beats.filter((b) => playableKinds.has(b.kind));
    assert.ok(playableBeats.length >= 1, `${scene.id} must have >= 1 playable beat`);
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

