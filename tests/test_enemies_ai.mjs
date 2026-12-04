import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALL_ELEMENTS,
  ARENA_MULTIPLAYER_TITANS,
  BLOODLINE_PALETTE_TIERS,
  BONE_INDICES,
  BONE_NAME_TO_INDEX,
  PROCEDURAL_TITAN_NAMES,
  RIG_CLASSES,
  STAB_SOCKETS,
  TITANS_BY_ID,
  TITANS_DB,
  computeBattleRewards,
  computeEnemyStats,
  computeRegularEnemyLevel,
  computeSurvivalWaveEnemy,
  generateTitanDisplayName,
  getSpawnPoolForNode,
  getTitanById,
  getTitansByRig,
} from '../public/js/data/enemies_db.js';

import {
  AI_STATES,
  ATTACK_CHAINS,
  BREAK_SPECS,
  DIR_VECTORS,
  EnemyAIController,
  PARRY_COS_THRESHOLD,
  RebirthChamberSequenceController,
  computeHumanFairWindupSec,
  isParryAngleValid,
} from '../public/js/combat/enemy_ai.js';
import {
  BONE_NAME_ALIASES,
  GLTFInstance,
  currentClipName,
  parseGLB,
} from '../public/js/engine/gltf_loader.js';
import { Mat4, Quat, Vec3 } from '../public/js/engine/math.js';
import { CAMERA_STATES, CameraChoreographer } from '../public/js/engine/camera_rails.js';
import {
  DIR_PARRY_CLIPS,
  computeTitanWindupClipTime,
  resolveParryClipCandidates,
  resolveTitanSwingAnimAndSpeed,
} from '../public/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

test('1. Complete 28-Titan Ebbsworn Bestiary, 5 Rigs, 24-Bone Contract & JSON Catalog Sync', () => {
  assert.equal(TITANS_DB.length, 28, 'Must contain all 28 canonical Ebbsworn Wreckers & Bosses');

  // Verify exact IDs titan_01 .. titan_28 and canonical spot-checks from #31
  for (let i = 1; i <= 28; i += 1) {
    const id = `titan_${String(i).padStart(2, '0')}`;
    const t = getTitanById(id);
    assert.equal(t.id, id);
    assert.equal(t.index, i);
    assert.equal(t.modelPath, `assets/models/characters/${id}.glb`);
    assert.ok(RIG_CLASSES[t.rigClass], `Valid rigClass on ${id}`);
  }

  assert.equal(TITANS_BY_ID.titan_07.name, 'The Keeper of the False Light');
  assert.equal(TITANS_BY_ID.titan_07.equipment.weaponId, 'wpn_43');
  assert.equal(TITANS_BY_ID.titan_08.name, 'Mistress Evenlode, the Cantor');
  assert.equal(TITANS_BY_ID.titan_08.equipment.weaponId, 'wpn_10');
  assert.equal(TITANS_BY_ID.titan_15.name, 'Ballast-Bearer');
  assert.equal(TITANS_BY_ID.titan_17.name, 'Brannoch Tole, the Shingle Reeve');
  assert.equal(TITANS_BY_ID.titan_18.name, 'The Briner');
  assert.equal(TITANS_BY_ID.titan_18.combatProfile.guaranteedDropItemId, 'wpn_44');
  assert.equal(TITANS_BY_ID.titan_19.name, 'Rigger');
  assert.equal(TITANS_BY_ID.titan_21.name, 'Isaude Pell, the Tallywife');
  assert.equal(TITANS_BY_ID.titan_21.combatProfile.guaranteedDropItemId, 'rng_17');
  assert.equal(TITANS_BY_ID.titan_25.name, 'Hob Capstan, the Windlass');
  assert.equal(TITANS_BY_ID.titan_25.combatProfile.guaranteedDropItemId, 'shd_25');
  assert.equal(TITANS_BY_ID.titan_28.name, 'Fathom Nine, the Bellman');
  assert.equal(TITANS_BY_ID.titan_28.equipment.weaponId, 'wpn_53');

  // Verify Rig counts: 8 + 10 + 3 + 4 + 3 = 28
  assert.equal(getTitansByRig('RIG_A_KNIGHT').length, 8);
  assert.equal(getTitansByRig('RIG_B_BRUTE').length, 10);
  assert.equal(getTitansByRig('RIG_C_DUAL').length, 3);
  assert.equal(getTitansByRig('RIG_D_GIANT').length, 4);
  assert.equal(getTitansByRig('RIG_E_MECH').length, 3);

  // Verify 24-bone contract (`0..23` with `5:Head`, `10:ShieldMount.L`, `15:WeaponMount.R`)
  assert.equal(Object.keys(BONE_INDICES).length, 24);
  assert.equal(BONE_INDICES[5], 'Head');
  assert.equal(BONE_INDICES[10], 'ShieldMount.L');
  assert.equal(BONE_INDICES[15], 'WeaponMount.R');
  assert.equal(BONE_NAME_TO_INDEX['ShieldMount.L'], 10);
  assert.equal(Object.keys(STAB_SOCKETS).length, 6);

  // Verify JSON catalog parity
  const jsonPath = path.join(WORKSPACE_ROOT, 'public/assets/data/enemies_catalog.json');
  const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  assert.equal(parsed.titans.length, 28);
  assert.equal(Object.keys(parsed.attackChains).length, 16);
  assert.equal(parsed.arenaMultiplayerTitans.length, 6);
  assert.deepEqual(parsed.boneIndices['15'], 'WeaponMount.R');
});

test('2. Procedural Skerrant Naming, Stack Node Spawn Pools, Scaling & 5-Modifier XP / 1-over-N Split', () => {
  // Story bosses keep exact names; regular Wreckers generate deterministic Skerrant titles
  assert.equal(generateTitanDisplayName('titan_07', { seed: 42 }), 'The Keeper of the False Light');
  assert.equal(generateTitanDisplayName('titan_18', { seed: 42 }), 'The Briner');
  const regName1 = generateTitanDisplayName('titan_01', { seed: 42, bloodline: 2, nodeId: 'NODE_02' });
  const regName2 = generateTitanDisplayName('titan_01', { seed: 42, bloodline: 2, nodeId: 'NODE_02' });
  assert.equal(regName1, regName2);
  assert.notEqual(regName1, 'Shingle-Picker');
  assert.ok(PROCEDURAL_TITAN_NAMES.personalNames.some((n) => regName1.split(' ').includes(n)), 'generated name carries a Skerrant given name');
  assert.match(regName1, /Shingle-Picker/, 'generated name keeps the role');
  assert.ok(
    PROCEDURAL_TITAN_NAMES.epithets.some((e) => regName1.endsWith(e)) ||
      PROCEDURAL_TITAN_NAMES.prefixes.some((pfx) => regName1.startsWith(`${pfx} `)),
    'generated name is either "<role> <name> of the <wreck>" or "<prefix> <role> <name>"'
  );

  // Node spawn pools
  const bl1Bridge = getSpawnPoolForNode('NODE_01', { bloodline: 1, ngPlusCycle: 0 });
  assert.equal(bl1Bridge.length, 1);
  assert.equal(bl1Bridge[0].id, 'titan_09');
  assert.equal(getSpawnPoolForNode('NODE_11')[0].id, 'titan_07');
  assert.equal(getSpawnPoolForNode('NODE_18').length, 2);

  // Level scaling: BL1, Negative BL, NG+
  assert.equal(computeRegularEnemyLevel({ bloodline: 1, encounterIndex: 1 }), 1);
  assert.ok(computeRegularEnemyLevel({ bloodline: -1, encounterIndex: 1 }) >= 50);
  assert.equal(computeRegularEnemyLevel({ bloodline: 1, encounterIndex: 1, ngPlusCycle: 1 }), 51);

  // Lv 1 Figurehead-Bearer benchmark (~361 HP, 29 Slash, 58 Chop vs 600 HP starter player)
  const lv1Hg = computeEnemyStats('titan_09', { level: 1, bloodline: 1 });
  assert.equal(lv1Hg.maxHp, 361);
  assert.equal(lv1Hg.slashDmg, 29);
  assert.equal(lv1Hg.chopDmg, 58);

  // Arena 6-tier playable Wrecker progression (`Figurehead-Bearer` +25 -> `the Keeper` +60)
  assert.equal(ARENA_MULTIPLAYER_TITANS.length, 6);
  assert.equal(ARENA_MULTIPLAYER_TITANS[0].titanId, 'titan_09');
  assert.equal(ARENA_MULTIPLAYER_TITANS[0].statAttackBonus, 25);
  assert.equal(ARENA_MULTIPLAYER_TITANS[5].titanId, 'titan_07');
  assert.equal(ARENA_MULTIPLAYER_TITANS[5].statAttackBonus, 60);
  assert.equal(ARENA_MULTIPLAYER_TITANS[5].maxChainDots, 6);

  // Post-Battle Victory XP: BaseBattleXP = 75 + 35*L + 5 modifiers + 1/N Mastery Split
  const rewards = computeBattleRewards({
    level: 10,
    battleDurationSec: 12, // full +30% speed
    overkillHits: 10,      // +20% finishing
    maxComboTierReached: 3,// +5% combo
    shieldRemainingRatio: 1.0, // +15% shield
    supersUsed: 2,         // +15% super cap
    magicsUsed: 2,         // +15% magic cap => total +100% bonus!
    equippedSlotsCount: 5,
    masteredSlotsCount: 3, // 3/5 mastered => 60% discarded in crimson red, 40% to Character XP!
    isBoss: true,
    rng: () => 0.5,
  });
  assert.equal(rewards.baseBattleXp, 75 + 35 * 10); // 425
  assert.equal(rewards.totalXp, 850);
  assert.equal(rewards.slotShareXp, 170);
  assert.equal(rewards.characterXpGained, 340); // 2 unmastered * 170
  assert.equal(rewards.discardedMasteredXp, 510); // 3 mastered * 170
  assert.equal(rewards.didDropGold, true);

  // Survival Mode milestone wave 5
  const wave1 = computeSurvivalWaveEnemy(1, 20, 7);
  const wave5 = computeSurvivalWaveEnemy(5, 20, 7);
  assert.equal(wave1.isMilestoneBossWave, false);
  assert.equal(wave5.isMilestoneBossWave, true);
  assert.equal(wave5.rewardMultiplier, 1.50);
  assert.ok(wave5.enemy.level > wave1.enemy.level);
});

test('3. All 16 Attack Chains, Parry Dot-Product Math, Rising-Scoop Dodges & Undodgeable Strikes', () => {
  const expectedIds = [
    'A1', 'A2', 'A3',
    'B1', 'B2', 'B3',
    'C1', 'C2',
    'D1', 'D2', 'D3',
    'E1', 'E2',
    'GK-1', 'GK-2', 'GK-3',
  ];
  assert.deepEqual(Object.keys(ATTACK_CHAINS), expectedIds);

  // Verify A1 (3), A2 (4), A3 (4), B1 (3), B2 (5), B3 (5), C1 (5), C2 (6), D1 (4), D2 (4), D3 (3), E1 (4), E2 (5), GK-1 (4), GK-2 (5), GK-3 (6)
  assert.equal(ATTACK_CHAINS.A1.strikes.length, 3);
  assert.equal(ATTACK_CHAINS.C2.strikes.length, 6);
  assert.equal(ATTACK_CHAINS['GK-3'].strikes.length, 6);

  // Verify Parry Vector Math (`|dot| >= cos(45°)`)
  const lrSwing = ATTACK_CHAINS.A3.strikes[0]; // L->R (`enemyVector2D = [+1, 0]`)
  assert.equal(isParryAngleValid(lrSwing, DIR_VECTORS.L, { strictOpposingOnly: true }), true);
  assert.equal(isParryAngleValid(lrSwing, DIR_VECTORS.R, { strictOpposingOnly: false }), true); // Authentic Ebbsworn colinear parry
  assert.equal(isParryAngleValid(lrSwing, DIR_VECTORS.R, { strictOpposingOnly: true }), false); // Disabled in strict mode
  assert.equal(isParryAngleValid(lrSwing, DIR_VECTORS.U), false); // Perpendicular 90° fails!

  // Verify Unparryable body strikes reject parry
  const kickSwing = ATTACK_CHAINS.A2.strikes[1];
  assert.equal(kickSwing.parryable, false);
  assert.equal(isParryAngleValid(kickSwing, DIR_VECTORS.L), false);

  // Verify Rising Diagonal Scoop Dodge Sides (`DL->UR` evaded by RIGHT; `DR->UL` evaded by LEFT)
  assert.deepEqual(ATTACK_CHAINS.C2.strikes[0].validDodges, ['RIGHT']); // DL->UR
  assert.deepEqual(ATTACK_CHAINS.A2.strikes[0].validDodges, ['LEFT']);  // DR->UL

  // Verify Chain D3 bare-handed tracking gut-punch & double-arm clap are UNDODGEABLE (`[]`) and must be Blocked
  assert.deepEqual(ATTACK_CHAINS.D3.strikes[0].validDodges, []);
  assert.equal(ATTACK_CHAINS.D3.strikes[0].blockBehavior, 'BLOCKABLE');
  assert.deepEqual(ATTACK_CHAINS.D3.strikes[1].validDodges, []);
  assert.equal(ATTACK_CHAINS.D3.strikes[2].blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE');
});

test('4. Stepback Whiff, Hit-1 Flurry Abort, Scratch! & 1st/2nd RIG_D_GIANT Weapon Disarms', () => {
  // the Cantor / Assassin A3 Stepback: slashing during retreat whiffs "Missed!", parrying Hit 1 aborts flurry!
  const assassinAi = new EnemyAIController('titan_02', { level: 25, seed: 10 });
  assassinAi.activeChain = ATTACK_CHAINS.A3;
  assassinAi.state = AI_STATES.STEPBACK_RETREAT;
  assassinAi.stateTimerSec = 0.30;

  const whiff = assassinAi.applyPlayerAttack({ rawPhysDmg: 50 });
  assert.equal(whiff.outcome, 'MISSED_STEPBACK');
  assert.equal(whiff.banner, 'Missed!');
  assert.equal(whiff.damageDealt, 0);

  // Advance out of stepback into Hit 1 windup (`L->R`) and parry Hit 1 -> aborts Hits 2-4 into Parry Break!!
  assassinAi.update(0.35);
  assert.equal(assassinAi.state, AI_STATES.WINDUP_TELEGRAPH);
  assert.equal(assassinAi.strikeIndex, 0);
  const abortParry = assassinAi.resolvePlayerParry(DIR_VECTORS.L, 0.10, { rng: () => 0.99 });
  assert.equal(abortParry.outcome, 'PARRY_BREAK');
  assert.equal(abortParry.banner, 'Parry Break!!');
  assert.equal(assassinAi.state, AI_STATES.DIZZY_BREAK);

  // Test Scratch! during first 45% of slow windup (`>=650ms`) without interrupting swing
  const knightAi = new EnemyAIController('titan_01', { level: 10, seed: 3 });
  knightAi.activeChain = ATTACK_CHAINS.A1;
  knightAi._beginStrikeWindup(2); // Hit 3 Delayed Overhead Chop (680ms, scratchable)
  const hpBefore = knightAi.hp;
  const scratchRes = knightAi.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'Fire', weaponElemDmg: 20 });
  assert.equal(scratchRes.outcome, 'SCRATCH_LANDED');
  assert.equal(scratchRes.banner, 'Scratch!');
  assert.equal(scratchRes.damageDealt, 40); // 0.20*100 phys + 1.0*20 Fire
  assert.equal(knightAi.hp, hpBefore - 40);
  assert.equal(knightAi.state, AI_STATES.WINDUP_TELEGRAPH, 'Scratch must NOT interrupt enemy windup');

  // Test Tide-Ox (`titan_22`) 1st & 2nd Weapon Disarm (`D1 -> D2 -> D3`), while the Windlass (`titan_25`) is undisarmable
  const trollAi = new EnemyAIController('titan_22', { level: 15, seed: 5 });
  assert.equal(trollAi.currentWeaponId, 'wpn_31'); // Brunt
  trollAi.activeChain = ATTACK_CHAINS.D1;
  trollAi._beginStrikeWindup(3); // Hit 4 Crater Slam (final hit)
  const disarm1 = trollAi.resolvePlayerParry(DIR_VECTORS.U, 0.12, { rng: () => 0.99 });
  assert.equal(disarm1.outcome, 'PARRY_BREAK');
  assert.equal(disarm1.giantDisarm.disarmStage, 1);
  assert.equal(trollAi.currentWeaponId, 'prop_tree_trunk');
  assert.deepEqual(trollAi.normalChains, ['D2']);

  // Recover and trigger 2nd Disarm via Super Move -> Bare-Handed Brawler (`D3`)!
  trollAi.update(3.1);
  const superDisarm2 = trollAi.activatePlayerSuper();
  assert.equal(superDisarm2.giantDisarm.disarmStage, 2);
  assert.equal(trollAi.currentWeaponId, 'bare_fists');
  assert.deepEqual(trollAi.normalChains, ['D3']);

  // the Windlass (`titan_25`) never disarms his skeleton-bound pillar
  const gortoelAi = new EnemyAIController('titan_25', { ngPlusCycle: 0, seed: 8 });
  const gSuper = gortoelAi.activatePlayerSuper();
  assert.equal(gSuper.giantDisarm, null);
  assert.equal(gortoelAi.currentWeaponId, 'prop_skeleton_pillar');
  // the Windlass takes 1.5x Fire damage
  const gFire = gortoelAi.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'Fire', weaponElemDmg: 100, isSuperSlash: true });
  assert.equal(gFire.elementalDamage, 150);
});

test('5. Prologue Shingle Reeve, the Keeper Lv 50 vs Lv 100+ Immunity & 33% HP Disarm Choice', () => {
  // Prologue Shingle Reeve triggers the Keeper execution cutscene on 2nd landed hit
  const prologueDk = new EnemyAIController('titan_17', { isPrologueTutorial: true, seed: 1 });
  assert.equal(prologueDk.stats.slashDmg, 15);
  prologueDk.update(0.7); // Enter Neutral Guard (0.45s opening window)
  const hit1 = prologueDk.applyPlayerAttack({ rawPhysDmg: 20 });
  assert.equal(hit1.outcome, 'HIT_LANDED');
  const hit2 = prologueDk.applyPlayerAttack({ rawPhysDmg: 20 });
  assert.equal(hit2.outcome, 'PROLOGUE_RAIDRIAR_INTERVENTION');
  assert.equal(hit2.triggersCutscene, 'SCENE_01_SACRIFICE_EXECUTION');

  // the Keeper Level 50 (First Kill): takes Magic/Elemental damage & triggers 33% HP TEND Disarm Choice
  const gk50 = new EnemyAIController('titan_07', { godKingKills: 0, ngPlusCycle: 0, seed: 2 });
  assert.equal(gk50.stats.level, 50);
  assert.equal(gk50.stats.maxHp, 6500);
  assert.equal(gk50.stats.immuneToAllMagicAndElements, false);

  const magic50 = gk50.applyPlayerMagic({ spellElement: 'Fire', spellDamage: 500 });
  assert.equal(magic50.outcome, 'MAGIC_HIT_STUN');
  assert.equal(magic50.damageDealt, 500);

  // Drop the Keeper below 33% HP (<= 2145 HP) -> triggers MID_FIGHT_DISARM_CHOICE
  const pushToChoice = gk50.applyPlayerAttack({ rawPhysDmg: 4000 });
  assert.equal(pushToChoice.outcome, 'RAIDRIAR_MID_FIGHT_DISARM');
  assert.equal(gk50.state, AI_STATES.MID_FIGHT_DISARM_CHOICE);

  // Player taps Fallen Sword -> enters Phase 2 Enraged Fury!
  const reclaim = gk50.chooseBreakLens();
  assert.equal(reclaim.accepted, true);
  assert.equal(reclaim.phase, 2);
  assert.equal(gk50.raidriarPhase, 2);

  // the Keeper Level 100 (Post-1st Kill): 100% IMMUNE to ALL Magic & Elemental Damage!
  const gk100 = new EnemyAIController('titan_07', { godKingKills: 1, ngPlusCycle: 0, seed: 2 });
  assert.equal(gk100.stats.level, 100);
  assert.equal(gk100.stats.maxHp, 19500);
  assert.equal(gk100.stats.immuneToAllMagicAndElements, true);

  const magic100 = gk100.applyPlayerMagic({ spellElement: 'Shock', spellDamage: 900 });
  assert.equal(magic100.outcome, 'MAGIC_IMMUNE');
  assert.equal(magic100.banner, 'IMMUNE!');
  assert.equal(magic100.damageDealt, 0);

  gk100.activatePlayerSuper();
  const elemHit100 = gk100.applyPlayerAttack({ rawPhysDmg: 300, weaponElement: 'Fire', weaponElemDmg: 200, isSuperSlash: true });
  assert.equal(elemHit100.physicalDamage, 300);
  assert.equal(elemHit100.elementalDamage, 0);
  assert.equal(elemHit100.elementBanner, 'IMMUNE!');
});

test('6. the Briner Dual Fire+Drain Shield-Bleed & NODE_18 Bellman -> the Cantor Zero-Heal Mirror Duel', () => {
  // the Briner (`titan_18`, Lv 150, +100/NG+) bleeds Fire+Drain through unresisted shields & heals himself!
  const ealoseum = new EnemyAIController('titan_18', { ngPlusCycle: 0, seed: 9 });
  assert.equal(ealoseum.stats.level, 150);
  assert.equal(ealoseum.stats.maxHp, 42000);
  ealoseum.hp = 30000; // wounded so we can verify LifeDrain self-heal
  ealoseum.activeChain = ATTACK_CHAINS.B2;
  ealoseum._beginStrikeWindup(0);

  // Block WITHOUT Fire or Drain resistance -> bleeds elemental damage & heals the Briner!
  const unresistedBlock = ealoseum.resolvePlayerBlock({
    playerShieldHp: 50,
    shieldResistances: ['Ice'],
    bloodlineIndex: 4,
  });
  assert.equal(unresistedBlock.outcome, 'BLOCKED_CONTINUE');
  assert.equal(unresistedBlock.physicalDamage, 0);
  assert.ok(unresistedBlock.elementalBleedDamage > 0, 'Unresisted Fire+Drain must bleed through shield');
  assert.ok(unresistedBlock.enemyHealed > 0, 'Unresisted Drain must heal the Briner');
  assert.equal(ealoseum.hp, 30000 + unresistedBlock.enemyHealed);
  assert.equal(ealoseum.ealoseumDetectedShieldTurtle, true);

  // Block WITH Leviathan Scale (`Fire`, `Shock`, `Drain` resistances) -> 0 bleed, 0 heal!
  const dragoorBlock = ealoseum.resolvePlayerBlock({
    playerShieldHp: 50,
    shieldResistances: ['Fire', 'Shock', 'Drain'],
    bloodlineIndex: 4,
  });
  assert.equal(dragoorBlock.elementalBleedDamage, 0);
  assert.equal(dragoorBlock.enemyHealed, 0);

  // NG+1 the Briner scales +100 levels -> Lv 250
  const ealoseumNg1 = computeEnemyStats('titan_18', { ngPlusCycle: 1 });
  assert.equal(ealoseumNg1.level, 250);

  // NODE_18 Root: Bellman (Lv 200, 52,000 HP) -> Zero-Heal Transition -> the Cantor Mirror Duel
  const rebirth = new RebirthChamberSequenceController({
    ngPlusCycle: 0,
    playerState: {
      hp: 15600,
      maxHp: 15600,
      shieldHp: 80,
      maxShieldHp: 80,
      baseSlashDmg: 1000,
      level: 85,
      superMeter: 100,
      ringCooldownSec: 0,
    },
    seed: 12,
  });

  assert.equal(rebirth.stage, 'ZERO_MECH');
  assert.equal(rebirth.activeController.stats.level, 200);
  assert.equal(rebirth.activeController.stats.maxHp, 52000);

  // Defeat Bellman while player drops to 4,120 HP and 12 Shield HP
  rebirth.activeController.activatePlayerSuper();
  const killMech = rebirth.activeController.applyPlayerAttack({ rawPhysDmg: 60000, isSuperSlash: true });
  assert.equal(killMech.outcome, 'BOSS_CINEMATIC_KO');
  assert.equal(rebirth.activeController.state, AI_STATES.DEFEATED);

  const transition = rebirth.transitionAfterZeroMechVictory({
    hp: 4120,
    shieldHp: 12,
    superMeter: 100,
    ringCooldownSec: 6.5,
  });

  assert.equal(transition.stage, 'ARCHARIN');
  assert.equal(transition.healedPlayerHp, 0);
  assert.equal(transition.refilledShieldHp, 0);
  assert.equal(transition.potionsAllowed, false);
  assert.equal(transition.preservedPlayerState.hp, 4120);
  assert.equal(transition.preservedPlayerState.shieldHp, 12);
  assert.equal(transition.archarinStats.maxHp, 15600, 'the Cantor must mirror 100% of Player MaxHP');
  assert.equal(transition.archarinStats.slashDmg, 1150, 'the Cantor slash = 1.15x Player BaseSlashDmg');
  assert.deepEqual(transition.archarinStats.attackElements, ['Dark']);
});

test('7. Low-HP <35% Rage Speed-Up, Ballast-Bearer <40% Rage, Dodge/Block Breaks & Post-KO Finishing Bonus', () => {
  // Ballast-Bearer (`titan_15`) enters Rage at <=40% HP (earlier than standard 35%)
  const marrow = new EnemyAIController('titan_15', { level: 20, bloodline: 3, seed: 4 });
  const baseSpeed = marrow.getEffectiveSpeedScalar();
  assert.equal(marrow.isEnraged, false);

  // Drop Ballast-Bearer to 39% HP -> triggers Rage (`1.15x` speed boost)
  marrow.activatePlayerSuper();
  const dropDmg = Math.ceil(marrow.maxHp * 0.61);
  marrow.applyPlayerAttack({ rawPhysDmg: dropDmg, isSuperSlash: true });
  assert.equal(marrow.isEnraged, true);
  assert.ok(marrow.getEffectiveSpeedScalar() > baseSpeed);

  // Dodge Break on final strike of Chain A1 -> 2.15s heavy slam whiff opening (5 hits)
  const knight = new EnemyAIController('titan_01', { level: 10, seed: 6 });
  knight.activeChain = ATTACK_CHAINS.A1;
  knight._beginStrikeWindup(2); // Final hit (Overhead Chop)
  const dodgeBreak = knight.resolvePlayerDodge('LEFT');
  assert.equal(dodgeBreak.outcome, 'DODGE_BREAK');
  assert.equal(dodgeBreak.breakDurationSec, 2.15);
  assert.equal(dodgeBreak.maxBreakHits, 5);

  // Deplete regular Wrecker HP -> enters 1.75s FINISHING_BONUS state allowing rapid overkill hits
  const killHit = knight.applyPlayerAttack({ rawPhysDmg: 99999 });
  assert.equal(killHit.outcome, 'ENTER_FINISHING_BONUS');
  assert.equal(knight.state, AI_STATES.FINISHING_BONUS);
  const overkill1 = knight.applyPlayerAttack({ rawPhysDmg: 50 });
  assert.equal(overkill1.outcome, 'FINISHING_OVERKILL_HIT');
  assert.equal(overkill1.finishingHitsLanded, 1);
  knight.update(1.80);
  assert.equal(knight.state, AI_STATES.DEFEATED);
});

test('8. Case-Insensitive Lowercase <-> TitleCase Element Interop (`items_db` / `spells_db` / `combat_fsm`)', () => {
  // Lowercase 'fire' weaponElement against the Windlass (`titan_25`) triggers 1.5x Fire vulnerability
  const gortoel = new EnemyAIController('titan_25', { ngPlusCycle: 0, seed: 11 });
  gortoel.activatePlayerSuper();
  const lcFire = gortoel.applyPlayerAttack({
    rawPhysDmg: 100,
    weaponElement: 'fire',
    weaponElemDmg: 100,
    isSuperSlash: true,
  });
  assert.equal(lcFire.elementalDamage, 150, "Lowercase 'fire' must match the Windlass's 1.5x Fire weakness");

  // Lowercase shieldResistances `['fire', 'shock', 'drain']` from `items_db.js` blocks the Briner bleed & heal
  const ealoseum = new EnemyAIController('titan_18', { ngPlusCycle: 0, seed: 11 });
  ealoseum.hp = 30000;
  ealoseum.activeChain = ATTACK_CHAINS.B2;
  ealoseum._beginStrikeWindup(0);
  const lcShieldBlock = ealoseum.resolvePlayerBlock({
    playerShieldHp: 65,
    shieldResistances: ['fire', 'shock', 'drain'],
    bloodlineIndex: 4,
  });
  assert.equal(lcShieldBlock.elementalBleedDamage, 0);
  assert.equal(lcShieldBlock.enemyHealed, 0);
  assert.equal(ealoseum.ealoseumDetectedShieldTurtle, false);

  // Lowercase 'ice' spell against the Tallywife (`titan_21`, Ice immune) -> IMMUNE!; lowercase 'fire' -> 2.0x!
  const kuero = new EnemyAIController('titan_21', { ngPlusCycle: 0, seed: 11 });
  const lcIceSpell = kuero.applyPlayerMagic({ spellElement: 'ice', spellDamage: 200 });
  assert.equal(lcIceSpell.outcome, 'MAGIC_IMMUNE');
  const lcFireSpell = kuero.applyPlayerMagic({ spellElement: 'fire', spellDamage: 200 });
  assert.equal(lcFireSpell.outcome, 'MAGIC_HIT_STUN');
  assert.equal(lcFireSpell.damageDealt, 400);

  // Lowercase 'ice' spell applies 8.0s slow & lowercase 'drain' weapon heals player
  const troll = new EnemyAIController('titan_22', { level: 20, seed: 11 });
  const slowRes = troll.applyPlayerMagic({ spellElement: 'ice', spellDamage: 100 });
  assert.equal(slowRes.iceSlowApplied, true);
  assert.equal(troll.iceSlowRemainingSec, 8.0);
  const drainHit = troll.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'drain', weaponElemDmg: 45 });
  assert.equal(drainHit.playerDrainHealed, 45);
});

test('9. Cycle 20 RIG_C_DUAL Twin-Hit Timing & RIG_D_GIANT 3-Stage (CLUB -> PILLAR -> UNARMED) AI Attack Tables', () => {
  // 1. RIG_C_DUAL (`titan_19` Rigger, `titan_20` Flenser, `titan_21` the Tallywife) Twin-Blade & C1/C2 Timing Audit
  const dualTitans = getTitansByRig('RIG_C_DUAL');
  assert.deepEqual(dualTitans.map((t) => t.id), ['titan_19', 'titan_20', 'titan_21']);
  for (const dt of dualTitans) {
    assert.ok(dt.equipment.weaponId, `${dt.id} must have primary weaponId`);
    assert.ok(dt.equipment.offhandWeaponId, `${dt.id} must have twin offhandWeaponId`);
    assert.equal(dt.equipment.shieldId, null, `${dt.id} must not carry a shield`);
    assert.deepEqual(dt.combatProfile.normalChains, ['C1']);
    assert.deepEqual(dt.combatProfile.furyChains, ['C2']);
  }

  // Verify C1 Scissor Flurry (5 strikes: opposing diagonal twin-hit pair + horizontal pair + Twin X-Scissor Chop)
  const c1 = ATTACK_CHAINS.C1;
  assert.equal(c1.rigClass, 'RIG_C_DUAL');
  assert.equal(c1.strikes.length, 5);
  assert.equal(c1.strikes[0].trajectory, 'UL->DR');
  assert.equal(c1.strikes[1].trajectory, 'UR->DL');
  assert.equal(c1.strikes[2].trajectory, 'L->R');
  assert.equal(c1.strikes[3].trajectory, 'R->L');
  assert.equal(c1.strikes[4].trajectory, 'Up->Down');
  assert.equal(c1.strikes[4].isChop, true);
  assert.equal(c1.strikes[4].spawnsStabSocket, 'chest');

  // Verify C2 Jester's Owl-Spin & Acrobatics (420ms stepback + 180-deg head spin + 6 strikes w/ human-playable windups)
  const c2 = ATTACK_CHAINS.C2;
  assert.equal(c2.rigClass, 'RIG_C_DUAL');
  assert.equal(c2.isFuryStepback, true);
  assert.ok(c2.stepbackMs >= 400);
  assert.equal(c2.headSpinYawDeg, 180);
  assert.equal(c2.strikes.length, 6);
  assert.equal(c2.strikes[0].trajectory, 'DL->UR');
  assert.equal(c2.strikes[1].trajectory, 'UR->DL');
  assert.equal(c2.strikes[2].parryable, false); // Spinning Sweep Kick
  assert.equal(c2.strikes[4].parryable, false); // Handspring Flip Kick
  assert.equal(c2.strikes[4].blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE');
  assert.equal(c2.strikes[5].spawnsStabSocket, 'head');

  // Physiological human-playable windup floors across all 11 C1+C2 strikes (light >= 420ms, kick >= 520ms, heavy >= 620ms)
  for (const ch of [c1, c2]) {
    for (const s of ch.strikes) {
      if (s.attackCategory === 'WEAPON_HEAVY') {
        assert.ok(s.windupMs >= 620, `${ch.id}#${s.hitIndex} heavy windup ${s.windupMs}ms < 620ms`);
      } else if (!s.parryable) {
        assert.ok(s.windupMs >= 520, `${ch.id}#${s.hitIndex} unparryable kick windup ${s.windupMs}ms < 520ms`);
      } else {
        assert.ok(s.windupMs >= 420, `${ch.id}#${s.hitIndex} twin-blade light windup ${s.windupMs}ms < 420ms`);
      }
    }
  }

  // Live C1 twin-hit parry sequence on the Tallywife (`titan_21`, `parriesRequiredBase = 3`)
  const kueroDual = new EnemyAIController('titan_21', { ngPlusCycle: 0, seed: 20 });
  kueroDual.activeChain = ATTACK_CHAINS.C1;
  kueroDual._beginStrikeWindup(0); // Hit 1 UL->DR (opposing parry UL = [-0.707, +0.707])
  const p1 = kueroDual.resolvePlayerParry(DIR_VECTORS.UL, 0.12, { rng: () => 0.99 });
  assert.equal(p1.outcome, 'PARRY_CONTINUE');
  assert.equal(kueroDual.strikeIndex, 1, 'Must advance immediately into Off-Hand Follow Slash Hit 2');
  const p2 = kueroDual.resolvePlayerParry(DIR_VECTORS.UR, 0.12, { rng: () => 0.99 });
  assert.equal(p2.outcome, 'PARRY_CONTINUE');
  assert.equal(kueroDual.strikeIndex, 2);
  const p3 = kueroDual.resolvePlayerParry(DIR_VECTORS.L, 0.12, { rng: () => 0.99 });
  assert.equal(p3.outcome, 'PARRY_BREAK');
  assert.equal(kueroDual.state, AI_STATES.DIZZY_BREAK);

  // 2. RIG_D_GIANT 3-Stage (`Stage 0 CLUB/AXE D1 -> Stage 1 PILLAR/TRUNK D2 -> Stage 2 UNARMED D3`) AI Tables & Disarm
  assert.equal(RIG_CLASSES.RIG_D_GIANT.disarmable, true);
  assert.equal(RIG_CLASSES.RIG_D_GIANT.maxDisarms, 2);
  assert.deepEqual(RIG_CLASSES.RIG_D_GIANT.defaultNormalChains, ['D1']);
  assert.deepEqual(RIG_CLASSES.RIG_D_GIANT.disarmedStage1Chains, ['D2']);
  assert.deepEqual(RIG_CLASSES.RIG_D_GIANT.disarmedStage2Chains, ['D3']);

  assert.equal(ATTACK_CHAINS.D1.disarmStage, 0);
  assert.equal(ATTACK_CHAINS.D2.disarmStage, 1);
  assert.equal(ATTACK_CHAINS.D3.disarmStage, 2);
  assert.equal(ATTACK_CHAINS.D1.strikes.length, 4);
  assert.equal(ATTACK_CHAINS.D2.strikes.length, 4);
  assert.equal(ATTACK_CHAINS.D3.strikes.length, 3);
  for (const gch of [ATTACK_CHAINS.D1, ATTACK_CHAINS.D2, ATTACK_CHAINS.D3]) {
    for (const s of gch.strikes) {
      assert.ok(s.windupMs >= 620, `${gch.id}#${s.hitIndex} giant strike windup ${s.windupMs}ms < 620ms`);
    }
  }

  // Verify full 3-stage progression across all 3 disarmable Giants (`titan_22`, `titan_23`, `titan_24`)
  const expectedStages = [
    ['titan_22', 'wpn_31', 'prop_tree_trunk', 'bare_fists'],
    ['titan_23', 'wpn_05', 'prop_stone_pillar', 'bare_fists'],
    ['titan_24', 'wpn_36', 'prop_stone_pillar', 'bare_fists'],
  ];
  for (const [gid, wStage0, wStage1, wStage2] of expectedStages) {
    const gai = new EnemyAIController(gid, { level: 25, seed: 20 });
    assert.equal(gai.disarmCount, 0);
    assert.equal(gai.currentWeaponId, wStage0);
    assert.deepEqual(gai.normalChains, ['D1']);

    const d1 = gai.activatePlayerSuper();
    assert.equal(d1.giantDisarm.disarmStage, 1);
    assert.equal(gai.disarmCount, 1);
    assert.equal(gai.currentWeaponId, wStage1);
    assert.deepEqual(gai.normalChains, ['D2']);

    gai.update(3.2);
    const d2 = gai.activatePlayerSuper();
    assert.equal(d2.giantDisarm.disarmStage, 2);
    assert.equal(gai.disarmCount, 2);
    assert.equal(gai.currentWeaponId, wStage2);
    assert.deepEqual(gai.normalChains, ['D3']);

    // Stage 2 bare-fists cannot disarm a 3rd time
    gai.update(3.2);
    const d3 = gai.activatePlayerSuper();
    assert.equal(d3.giantDisarm, null);
    assert.equal(gai.disarmCount, 2);
    assert.equal(gai.currentWeaponId, wStage2);
  }

  // Verify the Windlass (`titan_25`) permanently locks into Stage 1 Skeleton Pillar (`D2`, undisarmable)
  const gortoel = new EnemyAIController('titan_25', { ngPlusCycle: 0, seed: 20 });
  assert.equal(gortoel.currentWeaponId, 'prop_skeleton_pillar');
  assert.deepEqual(gortoel.normalChains, ['D2']);
  assert.equal(gortoel.activatePlayerSuper().giantDisarm, null);
});

test('10. Cycle 21 RIG_E_MECH (E1/E2 Chains, >=620ms Heavy Laser/Leap Floors, <50% HP Overdrive & Elemental Matrix)', () => {
  // 1. RIG_E_MECH Bestiary & Rig Contract (`titan_26` Lamp-Engine, `titan_27` Buoy-Walker, `titan_28` Bellman)
  const mechTitans = getTitansByRig('RIG_E_MECH');
  assert.deepEqual(mechTitans.map((t) => t.id), ['titan_26', 'titan_27', 'titan_28']);
  assert.equal(RIG_CLASSES.RIG_E_MECH.disarmable, false);
  assert.equal(RIG_CLASSES.RIG_E_MECH.maxDisarms, 0);
  assert.ok(RIG_CLASSES.RIG_E_MECH.specialRigFlags.includes('SPINE_360_TURRET_YAW'));
  assert.ok(RIG_CLASSES.RIG_E_MECH.specialRigFlags.includes('INTEGRATED_FOREARM_SHIELD'));

  // 2. E1 (`Dynamo Overload Sequence`, 4 strikes) & E2 (`Bellman Double-Tempo`, 5 strikes) >= 620ms Windup Floors
  const e1 = ATTACK_CHAINS.E1;
  const e2 = ATTACK_CHAINS.E2;
  assert.equal(e1.rigClass, 'RIG_E_MECH');
  assert.equal(e1.strikes.length, 4);
  assert.equal(e1.strikes[1].blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE'); // Integrated Forearm Plate Ram
  assert.equal(e1.strikes[3].blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE'); // Tesla Ground-Discharge Slam
  assert.equal(e1.strikes[3].spawnsStabSocket, 'chest');

  assert.equal(e2.rigClass, 'RIG_E_MECH');
  assert.equal(e2.isFuryStepback, true);
  assert.equal(e2.stepbackMs, 400);
  assert.equal(e2.turretSpinYawDeg, 360);
  assert.equal(e2.strikes.length, 5);
  assert.equal(e2.strikes[2].blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE'); // X-Shield Inertial Slam
  assert.equal(e2.strikes[4].triggersBlockBreakOnFinal, true); // Reactor Overhead Execution
  assert.equal(e2.strikes[4].spawnsStabSocket, 'head');

  for (const mch of [e1, e2]) {
    mch.strikes.forEach((s, idx) => {
      assert.ok(s.windupMs >= 620, `${mch.id}#${s.hitIndex} raw windup ${s.windupMs}ms < 620ms`);
      // Even at Ebb 50 + Overdrive (1.55x cap), heavy/unblockable laser & leap slams retain >= 620ms (0.68s..0.82s)
      if (s.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE' || s.windupMs >= 640) {
        const fairSec = computeHumanFairWindupSec(s, 1.55, idx === 0);
        assert.ok(fairSec >= 0.62, `${mch.id}#${s.hitIndex} compressed windup ${fairSec.toFixed(3)}s < 0.620s`);
      }
    });
  }

  // 3. Bellman (`titan_28`) `<50%` HP (`lowHpRageThreshold === 0.50`) Servo Overdrive Transition
  const zeroMech = new EnemyAIController('titan_28', { ngPlusCycle: 0, bloodline: 5, seed: 21 });
  assert.equal(zeroMech.lowHpRageThreshold, 0.50);
  assert.equal(zeroMech.isEnraged, false);
  assert.equal(zeroMech.isMechOverdrive, false);
  const baseSpeed = zeroMech.getEffectiveSpeedScalar();

  // At 51% HP (26,520 / 52,000), Bellman is NOT yet in Servo Overdrive
  zeroMech.activatePlayerSuper();
  zeroMech.applyPlayerAttack({ rawPhysDmg: Math.floor(zeroMech.maxHp * 0.49), isSuperSlash: true });
  assert.equal(zeroMech.isEnraged, false);
  assert.equal(zeroMech.isMechOverdrive, false);

  // Dropping below 50% HP (< 26,000) activates `<50%` HP Servo Overdrive (`1.15x` speed + 75% `E2` overdrive chain selection)
  zeroMech.applyPlayerAttack({ rawPhysDmg: 1200, isSuperSlash: true });
  assert.ok(zeroMech.hp / zeroMech.maxHp <= 0.50);
  assert.equal(zeroMech.isEnraged, true);
  assert.equal(zeroMech.isMechOverdrive, true);
  assert.ok(zeroMech.getEffectiveSpeedScalar() > baseSpeed);
  assert.equal(zeroMech.activatePlayerSuper().giantDisarm, null, 'Bellman must never disarm');

  let e2Selected = 0;
  for (let i = 0; i < 40; i += 1) {
    if (zeroMech.selectNextChain().id === 'E2') e2Selected += 1;
  }
  assert.ok(e2Selected >= 24, `Overdrive Bellman must favor E2 (>=60% observed, got ${e2Selected}/40)`);

  // 4. Elemental Weaknesses & Immunities across Bellman (`titan_28`) & Golems (`titan_26`, `titan_27`)
  // Bellman: Immune to Poison, Ice, Shock; 0.5x Resistant to Fire; 2.0x Vulnerable to Light & Dark!
  for (const immElem of ['Poison', 'Ice', 'Shock']) {
    const mRes = zeroMech.applyPlayerMagic({ spellElement: immElem, spellDamage: 500 });
    assert.equal(mRes.outcome, 'MAGIC_IMMUNE', `Bellman must be immune to ${immElem} magic`);
    const wRes = zeroMech.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: immElem, weaponElemDmg: 200, isSuperSlash: true });
    assert.equal(wRes.elementalDamage, 0, `Bellman must take 0 ${immElem} weapon damage`);
  }
  const fireRes = zeroMech.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'Fire', weaponElemDmg: 200, isSuperSlash: true });
  assert.equal(fireRes.elementalDamage, 100, 'Bellman must resist Fire by 0.5x');

  for (const vulnElem of ['Light', 'Dark']) {
    const vAtk = zeroMech.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: vulnElem, weaponElemDmg: 200, isSuperSlash: true });
    assert.equal(vAtk.elementalDamage, 400, `Bellman must take 2.0x ${vulnElem} weapon damage`);
  }

  // Lamp-Engine (`titan_26`) & Buoy-Walker (`titan_27`): Immune to Poison & Drain; Shock innate resistance
  for (const golemId of ['titan_26', 'titan_27']) {
    const golem = new EnemyAIController(golemId, { level: 30, seed: 21 });
    assert.equal(golem.applyPlayerMagic({ spellElement: 'Poison', spellDamage: 300 }).outcome, 'MAGIC_IMMUNE');
    const drainAtk = golem.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'Drain', weaponElemDmg: 150 });
    assert.equal(drainAtk.elementalDamage, 0);
    assert.equal(drainAtk.playerDrainHealed, 0);
    const shockAtk = golem.applyPlayerAttack({ rawPhysDmg: 100, weaponElement: 'Shock', weaponElemDmg: 200 });
    assert.equal(shockAtk.elementalDamage, 100, `${golemId} must halve Shock damage (0.5x resistance)`);
  }
});

test('11. Cycle 22 All-16-Attack-Chains (`A1..GK-3`) x All-28-Titans Zero-Fallback `.glb` Strike-Clip Coverage Audit', () => {
  function readGlbAnimations(glbAbsPath) {
    const buf = fs.readFileSync(glbAbsPath);
    assert.equal(buf.readUInt32LE(0), 0x46546c67, `${glbAbsPath} must have glTF magic header`);
    const jsonChunkLen = buf.readUInt32LE(12);
    const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
    const names = new Set((gltfJson.animations || []).map((a) => currentClipName(a.name)));
    return {
      names,
      animArray: [...names].map((name) => ({ name, duration: 1.25 })),
    };
  }

  const allChainIds = Object.keys(ATTACK_CHAINS);
  assert.equal(allChainIds.length, 16, 'Must audit all 16 canonical Ebbsworn attack chains (A1..GK-3)');
  const coveredChains = new Set();
  let auditedStrikePairs = 0;

  for (const titan of TITANS_DB) {
    const glbPath = path.join(WORKSPACE_ROOT, 'public', titan.modelPath);
    assert.ok(fs.existsSync(glbPath), `Missing Wrecker GLB: ${glbPath}`);
    const { names: glbAnimSet, animArray } = readGlbAnimations(glbPath);

    // Every Wrecker GLB must also carry core combat state clips (`Idle_Combat`, `Intro_Taunt`, `Dizzy_Stun_Open`, `Death_Collapse`)
    for (const coreClip of ['Idle_Combat', 'Intro_Taunt', 'Dizzy_Stun_Open', 'Death_Collapse', 'Clash_Strain_Loop']) {
      assert.ok(glbAnimSet.has(coreClip), `${titan.id}.glb missing core combat clip ${coreClip}`);
    }

    // Collect every chain this Wrecker can execute across Phase 1, Phase 2 / Fury, and Giant Disarm Stages 0..2
    const assignedChains = new Set([
      ...titan.combatProfile.normalChains,
      ...titan.combatProfile.furyChains,
      ...(titan.combatProfile.disarmable ? ['D1', 'D2', 'D3'] : []),
      ...(titan.id === 'titan_07' ? ['GK-1', 'GK-2', 'GK-3'] : []),
    ]);
    assert.ok(assignedChains.size >= 1, `${titan.id} must have >= 1 assigned attack chain`);

    for (const chainId of assignedChains) {
      const chain = ATTACK_CHAINS[chainId];
      assert.ok(chain, `Unknown chain ${chainId} on ${titan.id}`);
      coveredChains.add(chainId);

      // Stepback chains must also have `Stepback_Retreat` inside the Wrecker GLB
      if (chain.isFuryStepback) {
        assert.ok(glbAnimSet.has('Stepback_Retreat'), `${titan.id}.glb missing Stepback_Retreat for ${chainId}`);
      }

      chain.strikes.forEach((strike, idx) => {
        auditedStrikePairs += 1;
        const strikeWithFinalFlag =
          idx === chain.strikes.length - 1 ? { ...strike, isFinalChainPip: true } : strike;

        if (strike.animClip) {
          assert.ok(
            glbAnimSet.has(strike.animClip),
            `${titan.id}.glb missing explicit strike.animClip "${strike.animClip}" (${chainId}#${strike.hitIndex})`
          );
        }

        const resolved = resolveTitanSwingAnimAndSpeed(strikeWithFinalFlag, titan, {
          animations: animArray,
        });
        const primaryCandidate = resolved.candidates[0];
        assert.ok(primaryCandidate, `${titan.id} ${chainId}#${strike.hitIndex} produced empty primary candidate`);
        assert.ok(
          glbAnimSet.has(primaryCandidate),
          `${titan.id}.glb missing primary strike clip "${primaryCandidate}" for ${chainId}#${strike.hitIndex} (${strike.name})`
        );
        assert.equal(
          resolved.matchedClipName,
          primaryCandidate,
          `${titan.id} ${chainId}#${strike.hitIndex} fell back from "${primaryCandidate}" to "${resolved.matchedClipName}"`
        );
      });
    }
  }

  // Every single one of the 16 canonical chains (`A1..GK-3`) must be covered across the 28-Titan roster!
  assert.deepEqual([...coveredChains].sort(), [...allChainIds].sort());
  assert.ok(auditedStrikePairs >= 300, `Expected >= 300 strike x Wrecker pairings, audited ${auditedStrikePairs}`);
});

test('12. Cycle 23 Zero-Regression Lock: 2,680-Animation Physics Gate & 9x6=54 Extreme-Pose Armor Deformation (<=1.85x)', () => {
  // 1. Verify full 2,680-Animation Biomechanical Physics & Grounded Foot Gate (`iter_08_150_clips_physics_report.json`)
  const physJsonPath = path.join(WORKSPACE_ROOT, 'build/audits/iter_08_150_clips_physics_report.json');
  assert.ok(fs.existsSync(physJsonPath), `Missing physics report: ${physJsonPath}`);
  const physRep = JSON.parse(fs.readFileSync(physJsonPath, 'utf8'));

  assert.equal(physRep.characterGlbCount, 37, 'Must audit all 37 character GLBs (9 Renn armors + 28 Wreckers)');
  assert.ok(physRep.sharedClipCount >= 176, `Expected >= 176 shared clips, got ${physRep.sharedClipCount}`);
  assert.ok(
    physRep.totalAnimationsAudited >= 2680,
    `Expected >= 2,680 total animations audited, got ${physRep.totalAnimationsAudited}`
  );
  assert.equal(physRep.failureCount, 0);
  assert.deepEqual(physRep.failures, []);
  assert.ok(physRep.globalWorstFootY >= -0.025, `Foot floor violation: ${physRep.globalWorstFootY}m < -0.025m`);
  assert.ok(physRep.globalWorstLoopSeamQ < 0.001, `Loop seam violation: ${physRep.globalWorstLoopSeamQ}`);
  assert.ok(physRep.globalWorstOmegaRadS <= 32.0, `Omega velocity violation: ${physRep.globalWorstOmegaRadS} rad/s`);
  assert.ok(physRep.globalMinHeavyTorqueDeg >= 16.0, `Heavy spine torque violation: ${physRep.globalMinHeavyTorqueDeg} deg`);

  // 2. Verify All 9 x 6 = 54 Extreme-Pose Two-Tone Renn Armor Deformation Invariants (`<= 1.85x`)
  const deformJsonPath = path.join(WORKSPACE_ROOT, 'build/audits/iter_08_9armors_extreme_poses_report.json');
  assert.ok(fs.existsSync(deformJsonPath), `Missing extreme-pose deformation report: ${deformJsonPath}`);
  const deformRep = JSON.parse(fs.readFileSync(deformJsonPath, 'utf8'));

  assert.equal(deformRep.cellsAudited, 54);
  assert.equal(deformRep.armorsAudited, 9);
  assert.equal(deformRep.posesAudited.length, 6);
  assert.equal(deformRep.octantSlashChecks, 72);
  assert.equal(deformRep.cells.length, 54);

  const sm = deformRep.summaryMetrics;
  assert.equal(sm.nanMatrixCount, 0);
  assert.equal(sm.spikeFailureCount, 0);
  assert.equal(sm.bladeTorsoFailureCount, 0);
  assert.ok(
    sm.maxMacroEdgeStretchRatio <= 1.85,
    `maxMacroEdgeStretchRatio ${sm.maxMacroEdgeStretchRatio}x exceeds 1.85x ceiling`
  );
  assert.ok(
    sm.maxP99AllEdgeStretchRatio <= 1.85,
    `maxP99AllEdgeStretchRatio ${sm.maxP99AllEdgeStretchRatio}x exceeds 1.85x ceiling`
  );
  assert.ok(
    sm.maxOctantSlashMacroStretchRatio <= 1.85,
    `maxOctantSlashMacroStretchRatio ${sm.maxOctantSlashMacroStretchRatio}x exceeds 1.85x ceiling`
  );
  assert.ok(sm.minBladeTorsoDistMeters > 0.160, `minBladeTorsoDistMeters ${sm.minBladeTorsoDistMeters}m <= 0.160m`);
  assert.ok(
    sm.minOctantSlashBladeTorsoMeters > 0.160,
    `minOctantSlashBladeTorsoMeters ${sm.minOctantSlashBladeTorsoMeters}m <= 0.160m`
  );

  for (const cell of deformRep.cells) {
    assert.equal(cell.hasNaN, false, `${cell.armorId}@${cell.pose} has NaN`);
    assert.equal(cell.spikeTriangles, 0, `${cell.armorId}@${cell.pose} has spike triangles`);
    assert.ok(
      cell.maxMacroEdgeStretchRatio <= 1.85,
      `${cell.armorId}@${cell.pose} macro stretch ${cell.maxMacroEdgeStretchRatio}x > 1.85x`
    );
    assert.ok(
      cell.minBladeTorsoDistMeters > 0.160,
      `${cell.armorId}@${cell.pose} blade-torso ${cell.minBladeTorsoDistMeters}m <= 0.160m`
    );
  }

  const sheetPngPath = path.join(WORKSPACE_ROOT, 'build/previews/iter08_9armors_extreme_poses.png');
  assert.ok(fs.existsSync(sheetPngPath), `Missing rendered 9x6 sheet: ${sheetPngPath}`);
  assert.ok(fs.statSync(sheetPngPath).size > 200000, 'Rendered 9x6 sheet PNG must be non-trivial');
});

test('13. Cycle 24 Renn 12-Signature-Actions Across All 9 Armors (`siris_arm_01..09.glb`) Grounded & Socket Invariants', () => {
  const REQUIRED_12_SIGNATURE_CLIPS = [
    'Draw_Unsheathe',
    'Sheathe_Stow',
    'Equip_Weapon_Flourish',
    'Equip_Shield_Brace',
    'Equip_Armor_Flex',
    'Equip_Helm_Check',
    'Use_Potion_Drink',
    'Magic_Cast_Rune',
    'Stab_Thrust',
    'Parry_Counter_Slash',
    'Combo_Finish_Ultra',
    'Super_Strike',
  ];
  const REQUIRED_SOCKETS = ['WeaponMountR', 'ShieldMountL', 'OffhandMountL', 'HeadMount', 'ChestMount'];

  function inspectGlbClipsAndSockets(glbAbsPath) {
    const buf = fs.readFileSync(glbAbsPath);
    assert.equal(buf.readUInt32LE(0), 0x46546c67, `${glbAbsPath} must be valid binary glTF`);
    const jsonLen = buf.readUInt32LE(12);
    const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    const binStart = 20 + jsonLen + 8;

    const nodeNames = new Set((gltf.nodes || []).map((n) => n.name).filter(Boolean));
    const animInfo = new Map();
    for (const anim of gltf.animations || []) {
      let maxTime = 0;
      let sampleCount = 0;
      for (const smp of anim.samplers || []) {
        const accIn = gltf.accessors[smp.input];
        const bvIn = gltf.bufferViews[accIn.bufferView];
        const byteOff = binStart + (bvIn.byteOffset || 0) + (accIn.byteOffset || 0);
        const times = new Float32Array(
          buf.buffer,
          buf.byteOffset + byteOff,
          accIn.count
        );
        sampleCount = Math.max(sampleCount, times.length);
        for (let k = 0; k < times.length; k += 1) {
          assert.ok(Number.isFinite(times[k]), `${glbAbsPath}::${anim.name} non-finite timestamp`);
          if (times[k] > maxTime) maxTime = times[k];
        }
        const accOut = gltf.accessors[smp.output];
        const bvOut = gltf.bufferViews[accOut.bufferView];
        const compCount = accOut.type === 'VEC4' ? 4 : accOut.type === 'VEC3' ? 3 : 1;
        const outOff = binStart + (bvOut.byteOffset || 0) + (accOut.byteOffset || 0);
        const vals = new Float32Array(
          buf.buffer,
          buf.byteOffset + outOff,
          accOut.count * compCount
        );
        for (let k = 0; k < vals.length; k += 1) {
          assert.ok(Number.isFinite(vals[k]), `${glbAbsPath}::${anim.name} non-finite keyframe value`);
        }
      }
      animInfo.set(currentClipName(anim.name), { durationSec: maxTime, sampleCount });
    }
    return { nodeNames, animInfo };
  }

  // 1. Verify binary `.glb` sockets, 12 signature clips, 30fps sampling & finite tracks across all 9 armors + shared bank
  const sharedGlb = path.join(WORKSPACE_ROOT, 'public/assets/models/characters/forge_shared_clips.glb');
  const sharedParsed = inspectGlbClipsAndSockets(sharedGlb);
  for (const sigClip of REQUIRED_12_SIGNATURE_CLIPS) {
    assert.ok(sharedParsed.animInfo.has(sigClip), `forge_shared_clips.glb missing ${sigClip}`);
  }

  for (let i = 1; i <= 9; i += 1) {
    const aid = `siris_arm_${String(i).padStart(2, '0')}.glb`;
    const armPath = path.join(WORKSPACE_ROOT, 'public/assets/models/equipment', aid);
    assert.ok(fs.existsSync(armPath), `Missing ${armPath}`);
    const { nodeNames, animInfo } = inspectGlbClipsAndSockets(armPath);

    for (const sock of REQUIRED_SOCKETS) {
      assert.ok(nodeNames.has(sock), `${aid} missing anatomical socket ${sock}`);
      assert.ok(!sock.includes('.'), `${aid} socket ${sock} must be dot-free`);
    }

    for (const sigClip of REQUIRED_12_SIGNATURE_CLIPS) {
      const meta = animInfo.get(sigClip);
      assert.ok(meta, `${aid} missing signature clip ${sigClip}`);
      assert.ok(meta.durationSec >= 0.85 && meta.durationSec <= 2.30, `${aid}::${sigClip} invalid duration ${meta.durationSec}s`);
      assert.ok(meta.sampleCount >= 24, `${aid}::${sigClip} must have >=24 keyframes, got ${meta.sampleCount}`);
    }
  }

  // 2. Verify forward-kinematics grounded & socket precision report (`iter_24_siris_12_signature_actions_report.json`)
  const rep24Path = path.join(WORKSPACE_ROOT, 'build/audits/iter_24_siris_12_signature_actions_report.json');
  assert.ok(fs.existsSync(rep24Path), `Missing Cycle 24 audit report: ${rep24Path}`);
  const rep24 = JSON.parse(fs.readFileSync(rep24Path, 'utf8'));

  assert.equal(rep24.armorsAudited, 9);
  assert.equal(rep24.totalPairsAudited, 108);
  assert.equal(rep24.failureCount, 0);
  assert.ok(rep24.maxDrawTransferErrCm < 1.0, `Draw scabbard transfer ${rep24.maxDrawTransferErrCm}cm >= 1.0cm`);
  assert.ok(rep24.maxStowTransferErrCm < 1.0, `Stow scabbard transfer ${rep24.maxStowTransferErrCm}cm >= 1.0cm`);
  assert.ok(rep24.minStabSplitMeters >= 0.55, `Stab lunge split ${rep24.minStabSplitMeters}m < 0.55m`);
  assert.ok(rep24.minRiposteSweepDeg >= 232.0, `Parry riposte sweep ${rep24.minRiposteSweepDeg} deg < 232 deg`);
  assert.ok(rep24.minUltraApexLiftMeters >= 0.22, `Ultra skybreaker lift ${rep24.minUltraApexLiftMeters}m < 0.22m`);
  assert.ok(rep24.minSuperSpinSweepDeg >= 360.0, `Super spin sweep ${rep24.minSuperSpinSweepDeg} deg < 360 deg`);
  assert.ok(rep24.minFootYMeters >= -0.025, `Subterranean foot ${rep24.minFootYMeters}m < -0.025m`);

  const sheet24Path = path.join(WORKSPACE_ROOT, 'build/previews/iter24_siris_12_signature_actions_sheet.png');
  assert.ok(fs.existsSync(sheet24Path), `Missing Cycle 24 sheet: ${sheet24Path}`);
  assert.ok(fs.statSync(sheet24Path).size > 200000, 'Cycle 24 4x3 sheet PNG must be non-trivial');
});

test('14. Cycle 25 Remastered 9x3=27 Two-Tone Renn Armor Panoply Turntable (`0 / 35 / 180 deg`) Verification Lock', () => {
  const repPath = path.join(WORKSPACE_ROOT, 'build/audits/iter_09_siris_9armors_turntable_report.json');
  assert.ok(fs.existsSync(repPath), `Missing turntable report: ${repPath}`);
  const rep = JSON.parse(fs.readFileSync(repPath, 'utf8'));

  assert.equal(rep.setsAudited, 9);
  assert.equal(rep.cellsRendered, 27);
  assert.deepEqual(rep.turntableAnglesDeg, [0, 35, 180]);
  assert.equal(rep.neckOccipitalGapCount, 0, 'Must have 0 neck/occipital gaps across all 9 panoply sets');
  assert.equal(rep.omegaTabardDarkSlitPixels, 0, 'siris_arm_08 Omega Armor must have 0 dark groin-tabard slit pixels');
  assert.ok(
    rep.minOmegaTabardCenterLum >= 85.0,
    `siris_arm_08 center tabard luminance ${rep.minOmegaTabardCenterLum} < 85.0`
  );
  assert.ok(rep.minTwoToneLumContrast >= 0.14, `minTwoToneLumContrast ${rep.minTwoToneLumContrast} < 0.14`);
  assert.ok(rep.minEffPbrSpan >= 0.30, `minEffPbrSpan ${rep.minEffPbrSpan} < 0.30`);
  assert.deepEqual(rep.failures, []);
  assert.equal(rep.panoplies.length, 9);

  rep.panoplies.forEach((p, idx) => {
    const expectedArmId = `arm_${String(idx + 1).padStart(2, '0')}`;
    assert.equal(p.armorId, expectedArmId);
    assert.ok(p.rearNapeVertexCount > 0, `${p.armorId} (${p.loadout.helmet}) missing rear occipital nape coverage`);
    assert.ok(p.helmBaseYLocalMeters <= 0.0055, `${p.armorId} helm base yMin ${p.helmBaseYLocalMeters}m > 0.0055m`);
    assert.ok(p.shieldStrapZMinMeters <= -0.025, `${p.armorId} (${p.loadout.shield}) missing -Z straps`);
    assert.ok(p.bladeElevationDeg >= 35.0 && p.bladeElevationDeg <= 50.0, `${p.armorId} invalid blade elevation`);
    assert.ok(p.bladeHeadClearanceMeters >= 0.22, `${p.armorId} blade-head clearance < 0.22m`);
    assert.ok(p.twoToneLumContrast >= 0.14, `${p.armorId} two-tone contrast ${p.twoToneLumContrast} < 0.14`);
    assert.ok(p.effPbrSpan >= 0.30, `${p.armorId} PBR dynamic range ${p.effPbrSpan} < 0.30`);
  });

  for (const relPng of [
    'build/previews/iter17_siris_9armors_turntable.png',
    'build/previews/iter09_siris_9armors_turntable.png',
  ]) {
    const absPng = path.join(WORKSPACE_ROOT, relPng);
    assert.ok(fs.existsSync(absPng), `Missing turntable PNG: ${absPng}`);
    assert.ok(fs.statSync(absPng).size > 300000, `Turntable PNG ${relPng} must be non-trivial`);
  }
});

test('15. Cycle 26 Remastered 7x4=28 Equipped Wreckers Roster (`iter06_all_28_titans_roster.png`) & Blind Critic >= 97.1 / 100 Lock', () => {
  const rosterRepPath = path.join(WORKSPACE_ROOT, 'build/audits/iter_26_all_28_titans_roster_report.json');
  assert.ok(fs.existsSync(rosterRepPath), `Missing Cycle 26 28-Titan roster report: ${rosterRepPath}`);
  const rosterRep = JSON.parse(fs.readFileSync(rosterRepPath, 'utf8'));

  assert.equal(rosterRep.titansRendered, 28);
  assert.equal(rosterRep.gridCols, 7);
  assert.equal(rosterRep.gridRows, 4);
  assert.deepEqual(rosterRep.sheetResolution, [2688, 1536]);
  assert.equal(rosterRep.ssaa, 2);
  assert.deepEqual(rosterRep.failures, []);
  assert.ok(rosterRep.minFootYMeters >= -0.025, `Subterranean Wrecker foot yMin=${rosterRep.minFootYMeters}m < -0.025m`);
  assert.ok(rosterRep.minPbrTextureCount >= 3, `Every Wrecker must embed >=3 PBR textures, min=${rosterRep.minPbrTextureCount}`);
  assert.equal(rosterRep.weaponEquippedCount, 28, 'All 28 Wreckers must equip primary weapons/pillars');
  assert.equal(rosterRep.dualWieldEquippedCount, 3, 'All 3 RIG_C_DUAL Titans (#19, #20, #21) must equip offhand blades');
  assert.equal(rosterRep.titans.length, 28);

  // Verify 1:1 canonical equipment parity with `TITANS_DB` across all 28 cells
  rosterRep.titans.forEach((rec, idx) => {
    const dbTitan = TITANS_DB[idx];
    assert.equal(rec.id, dbTitan.id);
    assert.equal(rec.rigClass, dbTitan.rigClass);
    assert.equal(rec.weaponId, dbTitan.equipment.weaponId);
    assert.ok(rec.triangles.body >= 4000, `${rec.id} body triangles ${rec.triangles.body} < 4000`);
    assert.ok(rec.triangles.weapon > 0, `${rec.id} weapon ${rec.weaponId} must attach >0 triangles`);
    if (dbTitan.rigClass === 'RIG_C_DUAL') {
      assert.equal(rec.offhandWeaponId, dbTitan.equipment.offhandWeaponId);
      assert.ok(rec.triangles.offhand > 0, `${rec.id} offhand blade must attach >0 triangles`);
    }
    if (dbTitan.equipment.shieldId && dbTitan.equipment.shieldId.startsWith('shd_')) {
      assert.equal(rec.shieldId, dbTitan.equipment.shieldId);
      assert.ok(rec.triangles.shield > 0, `${rec.id} shield ${rec.shieldId} must attach >0 triangles`);
    }
  });

  // Verify rendered 7x4 master PNG & Blind Visual Quality Critic (`>= 97.1 / 100`, `maxClip <= 1.2%`)
  const rosterPng = path.join(WORKSPACE_ROOT, 'build/previews/iter06_all_28_titans_roster.png');
  assert.ok(fs.existsSync(rosterPng), `Missing 28-Titan roster PNG: ${rosterPng}`);
  assert.ok(fs.statSync(rosterPng).size > 400000, 'iter06_all_28_titans_roster.png must be non-trivial');

  const criticPath = path.join(WORKSPACE_ROOT, 'build/audits/iter_17_visual_critic_report.json');
  assert.ok(fs.existsSync(criticPath), `Missing visual critic report: ${criticPath}`);
  const critic = JSON.parse(fs.readFileSync(criticPath, 'utf8'));

  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 97.1,
    `Expected overallMeanQualityScore100 >= 97.1, got ${critic.summary.overallMeanQualityScore100}`
  );
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  assert.ok(
    critic.summary.maxSurfaceHighlightClipPct <= 1.2,
    `Expected maxSurfaceHighlightClipPct <= 1.2%, got ${critic.summary.maxSurfaceHighlightClipPct}%`
  );

  const titansSheet = critic.sheets.all_28_titans;
  assert.ok(titansSheet, 'Missing sheets.all_28_titans in iter_17_visual_critic_report.json');
  assert.equal(titansSheet.cellCount, 28);
  assert.deepEqual(titansSheet.resolution, [2688, 1536]);
  assert.ok(titansSheet.maxSurfaceHighlightClipPct <= 1.2);
  assert.ok(titansSheet.meanQualityScore100 >= 96.5, `Expected all_28_titans mean >= 96.5, got ${titansSheet.meanQualityScore100}`);
  for (const c of titansSheet.cells) {
    assert.ok(c.surfaceHighlightClipPct <= 1.2, `${c.cellId} highlight clip ${c.surfaceHighlightClipPct}% > 1.2%`);
    assert.ok(c.qualityScore100 >= 90.0, `${c.cellId} qualityScore100 ${c.qualityScore100} < 90.0`);
  }
});

test('16. Cycle 27 Exhaustive >2,000-Strike (28 Wreckers x 16 Chains x BL 1..50 x Survivor Wave 1..25 x Enrage) Human-Fairness & Stat-Sanity Proof', () => {
  const HUMAN_CHOICE_LATENCY_MS = 250.0;
  const MIN_HUMAN_EXECUTION_WINDOW_MS = 170.0; // 420ms - 250ms = 170ms physical swipe/tap budget
  const FLOOR_LIGHT_MS = 420.0;
  const FLOOR_KICK_BASH_MS = 520.0;
  const FLOOR_UNBLOCKABLE_HEAVY_MS = 620.0;
  const EPS = 1e-6;

  function collectReachableChainIds(titan) {
    const chainSet = new Set([
      ...(titan.combatProfile.normalChains || []),
      ...(titan.combatProfile.furyChains || []),
    ]);
    // Disarmable RIG_D_GIANT Wreckers (#22, #23, #24) also unlock Stage-1 D2 & Stage-2 D3 mid-duel
    if (titan.combatProfile.disarmable) {
      chainSet.add('D2');
      chainSet.add('D3');
    }
    return [...chainSet];
  }

  function assertStrikeHumanFairness(ai, chain, strikeIdx, contextLabel) {
    ai.activeChain = chain;
    ai._beginStrikeWindup(strikeIdx);
    const strike = chain.strikes[strikeIdx];
    const windupSec = ai.currentStrikeTotalWindupSec;
    const windupMs = windupSec * 1000.0;

    assert.ok(
      Number.isFinite(windupMs) && windupMs > 0,
      `${contextLabel}: non-finite windupMs=${windupMs}`
    );

    // Exact parity between controller windup and pure computeHumanFairWindupSec
    const pureSec = computeHumanFairWindupSec(strike, ai.getEffectiveSpeedScalar(), strikeIdx === 0);
    assert.ok(
      Math.abs(windupSec - pureSec) < 1e-9,
      `${contextLabel}: controller windup ${windupSec}s !== computeHumanFairWindupSec ${pureSec}s`
    );

    // 1. Universal light-strike floor (>= 420ms) & physical execution window (>= 170ms after 250ms visual-choice latency)
    assert.ok(
      windupMs + EPS >= FLOOR_LIGHT_MS,
      `${contextLabel} (${strike.name}): windup ${windupMs.toFixed(2)}ms violated ${FLOOR_LIGHT_MS}ms light reaction floor`
    );
    const executionWindowMs = windupMs - HUMAN_CHOICE_LATENCY_MS;
    assert.ok(
      executionWindowMs + EPS >= MIN_HUMAN_EXECUTION_WINDOW_MS,
      `${contextLabel} (${strike.name}): execution window ${executionWindowMs.toFixed(2)}ms < ${MIN_HUMAN_EXECUTION_WINDOW_MS}ms`
    );

    // 2. Kick / Punch / Shield-Bash / Unparryable body-attack floor (>= 520ms)
    const isKickOrBashOrBody =
      strike.attackCategory === 'BODY_KICK_STOMP' ||
      strike.attackCategory === 'BODY_PUNCH_SWEEP' ||
      strike.attackCategory === 'SHIELD_BASH' ||
      strike.attackCategory === 'GRAB_BITE' ||
      !strike.parryable;
    if (isKickOrBashOrBody) {
      assert.ok(
        windupMs + EPS >= FLOOR_KICK_BASH_MS,
        `${contextLabel} (${strike.name}): body/kick/bash windup ${windupMs.toFixed(2)}ms < ${FLOOR_KICK_BASH_MS}ms`
      );
    }

    // 3. Unblockable guard-crush / heavy slam finisher floor (>= 620ms)
    const isUnblockableOrHeavySlam =
      strike.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE' ||
      (strike.attackCategory === 'WEAPON_HEAVY' && (strike.triggersBlockBreakOnFinal || strike.windupMs >= 640));
    if (isUnblockableOrHeavySlam) {
      assert.ok(
        windupMs + EPS >= FLOOR_UNBLOCKABLE_HEAVY_MS,
        `${contextLabel} (${strike.name}): unblockable/heavy windup ${windupMs.toFixed(2)}ms < ${FLOOR_UNBLOCKABLE_HEAVY_MS}ms`
      );
    }

    // 4. Every strike must admit at least one deterministic human defense (Parry, Dodge, or Shield Block)
    const hasParry = Boolean(strike.parryable && strike.canonicalParryDir);
    const hasDodge = Array.isArray(strike.validDodges) && strike.validDodges.length > 0;
    const hasBlock = strike.blockBehavior === 'BLOCKABLE';
    assert.ok(
      hasParry || hasDodge || hasBlock,
      `${contextLabel} (${strike.name}): unwinnable strike with 0 valid player defenses`
    );

    return windupMs;
  }

  let totalStrikeEvaluations = 0;
  let globalMinLightWindupMs = Infinity;
  let globalMinKickBashWindupMs = Infinity;
  let globalMinUnblockableWindupMs = Infinity;
  let globalMinExecutionWindowMs = Infinity;
  const chainsCovered = new Set();

  const updateTrackers = (strike, windupMs) => {
    totalStrikeEvaluations += 1;
    globalMinLightWindupMs = Math.min(globalMinLightWindupMs, windupMs);
    globalMinExecutionWindowMs = Math.min(globalMinExecutionWindowMs, windupMs - HUMAN_CHOICE_LATENCY_MS);
    if (!strike.parryable || strike.attackCategory !== 'WEAPON_LIGHT') {
      if (
        strike.attackCategory === 'BODY_KICK_STOMP' ||
        strike.attackCategory === 'BODY_PUNCH_SWEEP' ||
        strike.attackCategory === 'SHIELD_BASH' ||
        strike.attackCategory === 'GRAB_BITE' ||
        !strike.parryable
      ) {
        globalMinKickBashWindupMs = Math.min(globalMinKickBashWindupMs, windupMs);
      }
    }
    if (strike.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE') {
      globalMinUnblockableWindupMs = Math.min(globalMinUnblockableWindupMs, windupMs);
    }
  };

  // Part A: All 28 Wreckers x All Reachable Chains (16/16 chains covered) x BL [1, 10, 25, 50, -1, -10] x [Normal, Enraged/Overdrive/Phase-2]
  const bloodlinesToAudit = [1, 10, 25, 50, -1, -10];
  for (const titan of TITANS_DB) {
    const chainIds = collectReachableChainIds(titan);
    assert.ok(chainIds.length >= 1, `${titan.id} must have >=1 reachable attack chain`);

    for (const bl of bloodlinesToAudit) {
      for (const enragedMode of [false, true]) {
        const ai = new EnemyAIController(titan.id, {
          bloodline: bl,
          encounterIndex: 6,
          ngPlusCycle: bl === 50 ? 5 : 0,
          godKingKills: titan.id === 'titan_07' && enragedMode ? 3 : 0,
          playerStats: titan.id === 'titan_08' ? { level: 250, maxHp: 64000, baseSlashDmg: 4200 } : null,
          seed: 100 + titan.index,
        });

        if (enragedMode) {
          ai.hp = Math.max(1, Math.floor(ai.maxHp * 0.18));
          ai.isEnraged = true;
          if (titan.id === 'titan_07') {
            ai.raidriarPhase = 2;
          }
          if (titan.id === 'titan_28') {
            assert.equal(ai.isMechOverdrive, true, 'titan_28 must activate isMechOverdrive when enraged');
          }
        }

        const speedScalar = ai.getEffectiveSpeedScalar();
        assert.ok(Number.isFinite(speedScalar) && speedScalar > 0 && speedScalar <= 1.55 + EPS);

        for (const cid of chainIds) {
          const chain = ATTACK_CHAINS[cid];
          assert.ok(chain, `Unknown chain ${cid} on ${titan.id}`);
          chainsCovered.add(cid);
          for (let sIdx = 0; sIdx < chain.strikes.length; sIdx += 1) {
            const wMs = assertStrikeHumanFairness(
              ai,
              chain,
              sIdx,
              `${titan.id}[BL=${bl},enraged=${enragedMode}]::${cid}#${sIdx + 1}`
            );
            updateTrackers(chain.strikes[sIdx], wMs);
          }
        }
      }
    }
  }

  assert.equal(chainsCovered.size, 16, 'All 16 canonical ATTACK_CHAINS (A1..GK-3) must be evaluated');

  // Part B: Survivor Arena Waves 1..25 across Player Levels [1, 25, 80] x [Normal, Enraged]
  for (const playerLevel of [1, 25, 80]) {
    let prevWaveLevel = 0;
    for (let wave = 1; wave <= 25; wave += 1) {
      const waveSpec = computeSurvivalWaveEnemy(wave, playerLevel, 77);
      assert.equal(waveSpec.waveNumber, wave);
      assert.equal(waveSpec.isMilestoneBossWave, wave % 5 === 0);
      assert.ok(Number.isFinite(waveSpec.enemy.level) && waveSpec.enemy.level >= prevWaveLevel);
      prevWaveLevel = waveSpec.enemy.level;
      assert.ok(Number.isFinite(waveSpec.enemy.maxHp) && waveSpec.enemy.maxHp > 0);
      assert.ok(Number.isFinite(waveSpec.enemy.slashDmg) && waveSpec.enemy.slashDmg > 0);
      assert.ok(Number.isFinite(waveSpec.enemy.chopDmg) && waveSpec.enemy.chopDmg >= waveSpec.enemy.slashDmg);

      const titan = getTitanById(waveSpec.enemy.titanId);
      const chainIds = collectReachableChainIds(titan);
      for (const enragedMode of [false, true]) {
        const waveAi = new EnemyAIController(titan.id, {
          precomputedStats: waveSpec.enemy,
          bloodline: Math.max(1, Math.ceil(wave / 3)),
          seed: wave + playerLevel,
        });
        if (enragedMode) {
          waveAi.hp = Math.max(1, Math.floor(waveAi.maxHp * 0.20));
          waveAi.isEnraged = true;
        }
        for (const cid of chainIds) {
          const chain = ATTACK_CHAINS[cid];
          for (let sIdx = 0; sIdx < chain.strikes.length; sIdx += 1) {
            const wMs = assertStrikeHumanFairness(
              waveAi,
              chain,
              sIdx,
              `Survivor[pLv=${playerLevel},W=${wave},${titan.id},enraged=${enragedMode}]::${cid}#${sIdx + 1}`
            );
            updateTrackers(chain.strikes[sIdx], wMs);
          }
        }
      }
    }
  }

  assert.ok(
    totalStrikeEvaluations >= 2000,
    `Expected > 2,000 strike evaluations, ran ${totalStrikeEvaluations}`
  );
  assert.ok(globalMinLightWindupMs >= FLOOR_LIGHT_MS);
  assert.ok(globalMinKickBashWindupMs >= FLOOR_KICK_BASH_MS);
  assert.ok(globalMinUnblockableWindupMs >= FLOOR_UNBLOCKABLE_HEAVY_MS);
  assert.ok(globalMinExecutionWindowMs >= MIN_HUMAN_EXECUTION_WINDOW_MS);

  // Part C: Exhaustive 28 Wreckers x BL [1, 10, 25, 50, -1, -10] x NG+ [0..5] Stat & Reward Finite/Positive Matrix
  let statProfilesVerified = 0;
  for (const titan of TITANS_DB) {
    for (let ng = 0; ng <= 5; ng += 1) {
      let prevPosBlHp = 0;
      for (const bl of [1, 10, 25, 50, -1, -10]) {
        const stats = computeEnemyStats(titan.id, {
          bloodline: bl,
          encounterIndex: 5,
          ngPlusCycle: ng,
          godKingKills: ng,
          playerStats: { level: 50 + ng * 60 + Math.abs(bl) * 3, maxHp: 8000 + ng * 9000, baseSlashDmg: 550 + ng * 650 },
          seed: 31 + ng * 7,
        });
        statProfilesVerified += 1;

        for (const key of ['level', 'maxHp', 'slashDmg', 'chopDmg', 'elementalPortion', 'speedScalar', 'parriesRequired', 'scale']) {
          assert.ok(
            typeof stats[key] === 'number' && Number.isFinite(stats[key]),
            `${titan.id}[BL=${bl},NG+${ng}].${key} is non-finite: ${stats[key]}`
          );
        }
        assert.ok(stats.level >= 1, `${titan.id} level < 1`);
        assert.ok(stats.maxHp >= 100, `${titan.id} maxHp < 100`);
        assert.ok(stats.slashDmg >= 10, `${titan.id} slashDmg < 10`);
        assert.ok(stats.chopDmg >= stats.slashDmg, `${titan.id} chopDmg < slashDmg`);
        assert.ok(stats.elementalPortion >= 0, `${titan.id} negative elementalPortion`);
        assert.ok(stats.speedScalar >= 0.5 && stats.speedScalar <= 2.0, `${titan.id} invalid speedScalar ${stats.speedScalar}`);
        assert.ok(stats.parriesRequired >= 1 && stats.parriesRequired <= 6, `${titan.id} invalid parriesRequired`);

        if (bl > 0 && !titan.isBoss) {
          assert.ok(
            stats.maxHp >= prevPosBlHp,
            `${titan.id}[NG+${ng}] non-monotonic HP from previous BL to BL=${bl}: ${stats.maxHp} < ${prevPosBlHp}`
          );
          prevPosBlHp = stats.maxHp;
        }

        const rw = computeBattleRewards({
          level: stats.level,
          battleDurationSec: 18,
          overkillHits: 6,
          maxComboTierReached: 3,
          shieldRemainingRatio: 0.8,
          supersUsed: 1,
          magicsUsed: 1,
          equippedSlotsCount: 5,
          masteredSlotsCount: 2,
          isBoss: Boolean(stats.isBoss),
          rng: () => 0.42,
        });
        for (const rk of ['baseBattleXp', 'battleBonusXp', 'totalXp', 'slotShareXp', 'characterXpGained', 'discardedMasteredXp', 'goldDropped']) {
          assert.ok(Number.isFinite(rw[rk]) && rw[rk] >= 0, `Reward ${rk} invalid on ${titan.id}[BL=${bl},NG+${ng}]`);
        }
      }
    }
  }
  assert.equal(statProfilesVerified, 28 * 6 * 6); // 1,008 stat & reward profiles
});

test('17. Cycle 28 Exhaustive 28/28 Bestiary Reachability, Binary .glb STAB_SOCKETS Joint Parity & Deterministic Zero-Boss-Leak Spawn Audit', () => {
  const ALL_CASTLE_NODES = [
    'NODE_00', 'NODE_01', 'NODE_02', 'NODE_03A', 'NODE_03B',
    'NODE_04', 'NODE_05', 'NODE_06', 'NODE_07', 'NODE_08',
    'NODE_09', 'NODE_10', 'NODE_11', 'NODE_12', 'NODE_13',
    'NODE_14A', 'NODE_14B', 'NODE_15', 'NODE_16', 'NODE_17', 'NODE_18',
  ];
  const REGULAR_COMBAT_NODES = [
    'NODE_01', 'NODE_02', 'NODE_03B', 'NODE_04', 'NODE_05',
    'NODE_06', 'NODE_07', 'NODE_08', 'NODE_09', 'NODE_12',
    'NODE_13', 'NODE_14B',
  ];
  const HUB_NON_COMBAT_NODES = ['NODE_03A', 'NODE_14A'];
  const BOSS_DEDICATED_NODES = {
    NODE_00: ['titan_17'],
    NODE_10: ['titan_17'],
    NODE_11: ['titan_07'],
    NODE_15: ['titan_21'],
    NODE_16: ['titan_25'],
    NODE_17: ['titan_18'],
    NODE_18: ['titan_28', 'titan_08'],
  };

  // Part A: Prove 28/28 Bestiary Reachability (0 dead/unreachable Wreckers) + Zero Boss Leaks into Regular Courtyard Nodes
  const campaignReachedIds = new Set();
  const negBloodlineReachedIds = new Set();
  const survivorReachedIds = new Set();
  const pvpPlayableIds = new Set(ARENA_MULTIPLAYER_TITANS.map((entry) => entry.titanId));

  // Verify hub nodes never spawn enemies across any Ebb / NG+
  for (const hubNode of HUB_NON_COMBAT_NODES) {
    for (const bl of [1, 3, 10, -1, -10]) {
      assert.deepEqual(
        getSpawnPoolForNode(hubNode, { bloodline: bl, ngPlusCycle: 0 }),
        [],
        `Hub node ${hubNode} must never spawn Wreckers`
      );
    }
  }

  // Verify dedicated boss rooms spawn their exact canonical bosses
  for (const [bossNode, expectedIds] of Object.entries(BOSS_DEDICATED_NODES)) {
    for (const bl of [1, 5, -5]) {
      const pool = getSpawnPoolForNode(bossNode, { bloodline: bl, ngPlusCycle: 0 });
      assert.deepEqual(
        pool.map((t) => t.id),
        expectedIds,
        `${bossNode} @ BL=${bl} must spawn exact boss sequence ${expectedIds.join(' -> ')}`
      );
      pool.forEach((t) => {
        campaignReachedIds.add(t.id);
        if (bl < 0) negBloodlineReachedIds.add(t.id);
      });
    }
  }

  // Verify regular courtyard/bridge/tower/dungeon-hall nodes: non-empty, 100% deterministic, and ZERO boss leaks!
  for (const regNode of REGULAR_COMBAT_NODES) {
    for (const ng of [0, 1, 3]) {
      for (const bl of [1, 2, 5, 15, -1, -10]) {
        const poolA = getSpawnPoolForNode(regNode, { bloodline: bl, ngPlusCycle: ng });
        const poolB = getSpawnPoolForNode(regNode, { bloodline: bl, ngPlusCycle: ng });
        assert.ok(poolA.length >= 1, `Regular combat node ${regNode} [BL=${bl},NG+${ng}] must have >=1 Wrecker`);
        assert.deepEqual(
          poolA.map((t) => t.id),
          poolB.map((t) => t.id),
          `getSpawnPoolForNode(${regNode}) must be 100% deterministic`
        );

        for (const t of poolA) {
          assert.equal(
            t.isBoss,
            false,
            `BOSS LEAK: Story/Dungeon Boss ${t.id} (${t.name}) leaked into regular node ${regNode} [BL=${bl},NG+${ng}]!`
          );
          if (!(regNode === 'NODE_01' && bl === 1 && ng === 0)) {
            assert.ok(
              t.spawnNodes.includes(regNode),
              `${t.id} spawned in ${regNode} without listing ${regNode} in spawnNodes`
            );
          }
          campaignReachedIds.add(t.id);
          if (bl < 0) negBloodlineReachedIds.add(t.id);
        }

        // BL1 NG+0 Bridge Fight #1 lock + level progression determinism
        if (regNode === 'NODE_01' && bl === 1 && ng === 0) {
          assert.deepEqual(poolA.map((t) => t.id), ['titan_09']);
        }
        if (bl === 1 && ng === 0) {
          const fullPool = getSpawnPoolForNode(regNode, { bloodline: 2, ngPlusCycle: 0 });
          if (fullPool.some((x) => x.patch === 'v1.0')) {
            for (const t of poolA) {
              assert.equal(t.patch, 'v1.0', `BL1 NG+0 node ${regNode} must prefer v1.0 base Wreckers, got ${t.id} (${t.patch})`);
            }
          }
        }
      }
    }

    // Verify deterministic level progression across Ebbs & NG+ on seeded node spawns
    const poolBl2 = getSpawnPoolForNode(regNode, { bloodline: 2, ngPlusCycle: 0 });
    const sampleTitan = poolBl2[0];
    const s1 = computeEnemyStats(sampleTitan.id, { bloodline: 1, encounterIndex: 2, ngPlusCycle: 0, seed: 42 });
    const s1Repeat = computeEnemyStats(sampleTitan.id, { bloodline: 1, encounterIndex: 2, ngPlusCycle: 0, seed: 42 });
    const s2 = computeEnemyStats(sampleTitan.id, { bloodline: 2, encounterIndex: 2, ngPlusCycle: 0, seed: 42 });
    const s5 = computeEnemyStats(sampleTitan.id, { bloodline: 5, encounterIndex: 2, ngPlusCycle: 0, seed: 42 });
    const sNeg = computeEnemyStats(sampleTitan.id, { bloodline: -1, encounterIndex: 2, ngPlusCycle: 0, seed: 42 });
    const sNg1 = computeEnemyStats(sampleTitan.id, { bloodline: 2, encounterIndex: 2, ngPlusCycle: 1, seed: 42 });
    assert.deepEqual(s1, s1Repeat, `Seeded computeEnemyStats must be 100% deterministic on ${sampleTitan.id}`);
    assert.ok(s1.level <= s2.level && s2.level < s5.level && s5.level < sNeg.level, `${regNode} level progression violated`);
    assert.ok(s2.level < sNg1.level, `${regNode} NG+1 level must exceed NG+0`);
  }

  // Sweep Arena Survivor Waves 1..50 across seeds to record Survivor reachability
  for (let seed = 1; seed <= 12; seed += 1) {
    for (let wave = 1; wave <= 30; wave += 1) {
      const ws = computeSurvivalWaveEnemy(wave, 25, seed);
      survivorReachedIds.add(ws.enemy.titanId);
    }
  }

  const allReachedUnion = new Set([
    ...campaignReachedIds,
    ...negBloodlineReachedIds,
    ...survivorReachedIds,
    ...pvpPlayableIds,
  ]);
  assert.equal(campaignReachedIds.size, 28, `All 28/28 Wreckers must be reachable via Campaign Stack Nodes, got ${campaignReachedIds.size}`);
  assert.equal(allReachedUnion.size, 28, 'Union of Campaign, Negative BL, Survivor & PvP must cover all 28/28 Wreckers');
  assert.equal(pvpPlayableIds.size, 6, 'All 6 Arena PvP Play-as-Titan archetypes must map to distinct canonical Wreckers');
  for (const t of TITANS_DB) {
    assert.ok(campaignReachedIds.has(t.id), `Unreachable/dead bestiary entry: ${t.id} (${t.name})`);
  }

  // Part B: Verify Every STAB_SOCKETS Target Joint & ATTACK_CHAINS.spawnsStabSocket Exists & Resolves Across All 28 Binary .glb Files
  const stabSocketEntries = Object.entries(STAB_SOCKETS);
  assert.equal(stabSocketEntries.length, 6);

  // Every spawnsStabSocket in all 16 ATTACK_CHAINS must reference a valid STAB_SOCKETS key
  const chainReferencedSockets = new Set();
  for (const chain of Object.values(ATTACK_CHAINS)) {
    for (const strike of chain.strikes) {
      if (strike.spawnsStabSocket != null) {
        assert.ok(
          STAB_SOCKETS[strike.spawnsStabSocket],
          `Chain ${chain.id} strike "${strike.name}" references unknown stab socket "${strike.spawnsStabSocket}"`
        );
        chainReferencedSockets.add(strike.spawnsStabSocket);
      }
    }
  }
  assert.equal(chainReferencedSockets.size, 6, 'All 6 STAB_SOCKETS must be actively spawned across the 16 ATTACK_CHAINS');

  const REQUIRED_EQUIP_MOUNTS = ['WeaponMountR', 'OffhandMountL', 'ShieldMountL', 'HeadMount', 'ChestMount'];
  let totalStabPairingsVerified = 0;

  for (const titan of TITANS_DB) {
    const glbPath = path.join(WORKSPACE_ROOT, 'public', titan.modelPath);
    assert.ok(fs.existsSync(glbPath), `Missing Wrecker GLB: ${glbPath}`);
    const fileBuf = fs.readFileSync(glbPath);
    assert.equal(fileBuf.readUInt32LE(0), 0x46546c67, `${titan.id}.glb invalid glTF magic`);

    // 1. Raw binary .glb JSON node-name parity check
    const jsonChunkLen = fileBuf.readUInt32LE(12);
    const rawGltf = JSON.parse(fileBuf.subarray(20, 20 + jsonChunkLen).toString('utf8'));
    const rawNodeNames = new Set((rawGltf.nodes || []).map((n) => n.name).filter(Boolean));

    for (const mountName of REQUIRED_EQUIP_MOUNTS) {
      assert.ok(rawNodeNames.has(mountName), `${titan.id}.glb (${titan.rigClass}) missing mount node ${mountName}`);
    }

    // 2. Live GLTFInstance bone-resolution & 3D anatomical world-position ordering check across all 5 rig classes
    const ab = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);
    const parsed = parseGLB(ab, titan.modelPath);
    const bindInst = new GLTFInstance(parsed);
    bindInst.update(0);
    const bindPos = {};
    for (const [socketKey] of stabSocketEntries) {
      bindPos[socketKey] = Array.from(bindInst.getSocketWorldPosition(socketKey));
    }
    const headChestDist3D = Math.hypot(
      bindPos.head[0] - bindPos.chest[0],
      bindPos.head[1] - bindPos.chest[1],
      bindPos.head[2] - bindPos.chest[2]
    );
    // Bind-pose strict vertical anatomical hierarchy across all 5 rig classes (Cycle 29 de-kyphosis lock):
    assert.ok(
      bindPos.head[1] > bindPos.chest[1] &&
        bindPos.chest[1] > bindPos.stomach[1] &&
        bindPos.stomach[1] > bindPos.left_knee[1] &&
        headChestDist3D > 0.08,
      `${titan.id} (${titan.rigClass}) bind-pose joint hierarchy violated: ${JSON.stringify(bindPos)}`
    );

    const inst = new GLTFInstance(parsed);
    inst.playAnimation('Idle_Combat', { loop: true, crossFade: 0 });
    inst.update(0.25);

    const worldBySocket = {};
    for (const [socketKey, spec] of stabSocketEntries) {
      const aliasCandidates = BONE_NAME_ALIASES[socketKey] || [spec.boneName];
      const matchedNamedNode = aliasCandidates.find((cand) => rawNodeNames.has(cand));
      assert.ok(
        matchedNamedNode,
        `${titan.id}.glb (${titan.rigClass}) missing named bone for STAB_SOCKETS.${socketKey} (aliases: ${aliasCandidates.join(', ')})`
      );

      const resolvedNodeIdx = inst.resolveBoneNode(socketKey, spec.boneIndex);
      const resolvedNodeName = parsed.nodes[resolvedNodeIdx]?.name;
      assert.ok(
        resolvedNodeIdx >= 0 &&
          resolvedNodeIdx < parsed.nodes.length &&
          resolvedNodeName &&
          resolvedNodeName !== 'root' &&
          resolvedNodeName !== 'Root' &&
          resolvedNodeName !== 'Armature',
        `${titan.id}::${socketKey} failed to resolve non-root joint node (got ${resolvedNodeIdx}:${resolvedNodeName})`
      );

      const posByKey = Array.from(inst.getSocketWorldPosition(socketKey, spec.localOffset));
      const posByIdx = Array.from(inst.getSocketWorldPosition(spec.boneIndex, spec.localOffset));
      for (const c of [...posByKey, ...posByIdx]) {
        assert.ok(Number.isFinite(c), `${titan.id}::${socketKey} returned non-finite 3D world coordinate`);
      }
      const keyIdxDist = Math.hypot(
        posByKey[0] - posByIdx[0],
        posByKey[1] - posByIdx[1],
        posByKey[2] - posByIdx[2]
      );
      assert.ok(
        keyIdxDist < 1e-5,
        `${titan.id}::${socketKey} mismatch between socketKey and boneIndex (${spec.boneIndex}) lookup: dist=${keyIdxDist}`
      );
      assert.ok(
        posByKey[1] > 0.15,
        `${titan.id}::${socketKey} stab reticle world Y=${posByKey[1].toFixed(3)}m must sit above floor (> 0.15m)`
      );

      worldBySocket[socketKey] = posByKey;
      totalStabPairingsVerified += 1;
    }

    // Animated Idle_Combat torso/limb separation invariant across all 5 rig classes:
    assert.ok(
      worldBySocket.head[1] > worldBySocket.left_knee[1] &&
        worldBySocket.chest[1] > worldBySocket.left_knee[1] &&
        worldBySocket.stomach[1] > worldBySocket.left_knee[1],
      `${titan.id} (${titan.rigClass}): upper-body stab sockets must stay above left_knee in Idle_Combat`
    );
    assert.ok(
      Math.hypot(
        worldBySocket.left_shoulder[0] - worldBySocket.right_rib[0],
        worldBySocket.left_shoulder[1] - worldBySocket.right_rib[1],
        worldBySocket.left_shoulder[2] - worldBySocket.right_rib[2]
      ) > 0.12,
      `${titan.id} (${titan.rigClass}): left_shoulder and right_rib sockets collapsed onto same point`
    );
  }

  assert.equal(totalStabPairingsVerified, 28 * 6); // 168 Wrecker x StabSocket 3D joint pairings
  assert.equal(ALL_CASTLE_NODES.length, 21);
});

test('18. Cycle 29 Upright Spine Monotonicity & Sagittal De-Kyphosis Lock Across All 37 Character GLBs', () => {
  const SPINE_CHAIN = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'];
  const UPRIGHT_CLIPS = ['Idle_Exploration', 'Idle_Store_Portrait', 'Walk_Exploration'];
  const COMBAT_CLIPS = ['Idle_Combat', 'Block_Idle'];

  const glbEntries = [];
  for (let i = 1; i <= 9; i += 1) {
    const id = `siris_arm_${String(i).padStart(2, '0')}`;
    glbEntries.push({
      id,
      absPath: path.join(WORKSPACE_ROOT, 'public/assets/models/equipment', `${id}.glb`),
    });
  }
  for (let i = 1; i <= 28; i += 1) {
    const id = `titan_${String(i).padStart(2, '0')}`;
    glbEntries.push({
      id,
      absPath: path.join(WORKSPACE_ROOT, 'public/assets/models/characters', `${id}.glb`),
    });
  }
  assert.equal(glbEntries.length, 37);

  function readNodeWorldPos(inst, nodeIdx) {
    const m = inst.nodeWorldMatrices[nodeIdx];
    return [m[12], m[13], m[14]];
  }

  function computeSagittalKyphosisBow(inst, chainNodeIdxs) {
    const p0 = readNodeWorldPos(inst, chainNodeIdxs[0]);
    const p1 = readNodeWorldPos(inst, chainNodeIdxs[chainNodeIdxs.length - 1]);
    const cy = p1[1] - p0[1];
    const cz = p1[2] - p0[2];
    const clen = Math.hypot(cy, cz);
    if (clen < 1e-6) return 0;
    const uy = cy / clen;
    const uz = cz / clen;
    let maxPerp = 0;
    for (let k = 1; k < chainNodeIdxs.length - 1; k += 1) {
      const pm = readNodeWorldPos(inst, chainNodeIdxs[k]);
      const vy = pm[1] - p0[1];
      const vz = pm[2] - p0[2];
      const dot = vy * uy + vz * uz;
      const py = vy - dot * uy;
      const pz = vz - dot * uz;
      maxPerp = Math.max(maxPerp, Math.hypot(py, pz));
    }
    return maxPerp;
  }

  let auditedCount = 0;
  for (const { id, absPath } of glbEntries) {
    assert.ok(fs.existsSync(absPath), `Missing character GLB: ${absPath}`);
    const buf = fs.readFileSync(absPath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    const parsed = parseGLB(ab, absPath);

    const nameToIdx = new Map();
    parsed.nodes.forEach((nd, idx) => {
      if (nd?.name) nameToIdx.set(nd.name, idx);
    });
    const chainIdxs = SPINE_CHAIN.map((bn) => {
      assert.ok(nameToIdx.has(bn), `${id}.glb missing spine joint ${bn}`);
      return nameToIdx.get(bn);
    });

    // 1. Bind-pose strict vertical monotonicity (`pelvis.y < spine_01.y < spine_02.y < spine_03.y < neck_01.y < head.y`)
    const bindInst = new GLTFInstance(parsed);
    bindInst.update(0);
    const bindYs = chainIdxs.map((ni) => readNodeWorldPos(bindInst, ni)[1]);
    const hScale = Math.max(0.5, bindYs[0] / 0.92);

    for (let k = 0; k < SPINE_CHAIN.length - 1; k += 1) {
      assert.ok(
        bindYs[k + 1] > bindYs[k],
        `${id}: bind-pose ${SPINE_CHAIN[k + 1]}.y (${bindYs[k + 1].toFixed(4)}m) <= ${SPINE_CHAIN[k]}.y (${bindYs[k].toFixed(4)}m)`
      );
    }
    assert.ok(
      bindYs[4] - bindYs[3] >= 0.05 * hScale - 1e-5,
      `${id}: neck_01.y - spine_03.y (${(bindYs[4] - bindYs[3]).toFixed(4)}m) < ${(0.05 * hScale).toFixed(4)}m`
    );
    assert.ok(
      bindYs[5] - bindYs[4] >= 0.06 * hScale - 1e-5,
      `${id}: head.y - neck_01.y (${(bindYs[5] - bindYs[4]).toFixed(4)}m) < ${(0.06 * hScale).toFixed(4)}m`
    );

    // 2. Animated sagittal kyphosis bow lock across Exploration, Store, Walk, Combat & Block loops
    for (const clipName of [...UPRIGHT_CLIPS, ...COMBAT_CLIPS]) {
      const inst = new GLTFInstance(parsed);
      const ok = inst.playAnimation(clipName, { loop: true, crossFade: 0 });
      assert.equal(ok, true, `${id}.glb missing clip ${clipName}`);
      const budget = UPRIGHT_CLIPS.includes(clipName) ? 0.030 * hScale : 0.038 * hScale;

      for (const dtStep of [0.0, 0.45, 0.45]) {
        inst.update(dtStep);
        const bow = computeSagittalKyphosisBow(inst, chainIdxs);
        assert.ok(
          bow <= budget + 1e-5,
          `${id}::${clipName} sagittal kyphosis bow ${bow.toFixed(4)}m exceeds ${budget.toFixed(4)}m`
        );
      }
    }

    auditedCount += 1;
  }

  assert.equal(auditedCount, 37);

  // 3. Verify Cycle 29 quantitative report & 90 deg lateral plumb-line proof sheet
  const rep29Path = path.join(WORKSPACE_ROOT, 'build/audits/iter_29_upright_spine_posture_report.json');
  assert.ok(fs.existsSync(rep29Path), `Missing Cycle 29 spine posture report: ${rep29Path}`);
  const rep29 = JSON.parse(fs.readFileSync(rep29Path, 'utf8'));
  assert.equal(rep29.charactersAudited, 37);
  assert.equal(rep29.monotonicBindPassCount, 37);
  assert.equal(rep29.failureCount, 0);
  assert.ok(rep29.maxExploreWalkBowRatio <= 0.030);
  assert.ok(rep29.maxCombatBlockBowRatio <= 0.038);
  assert.ok(rep29.minNeckStepRatio >= 0.050);
  assert.ok(rep29.minHeadStepRatio >= 0.060);

  const sheet29Path = path.join(WORKSPACE_ROOT, 'build/previews/iter29_upright_spine_side_profile_sheet.png');
  assert.ok(fs.existsSync(sheet29Path), `Missing Cycle 29 side-profile sheet: ${sheet29Path}`);
  assert.ok(fs.statSync(sheet29Path).size > 200000, 'Cycle 29 4x3 side-profile sheet PNG must be non-trivial');
});

test('19. Cycle 36 Screen-Space 8-Octant Wrecker-Swing-to-Parry 3D Camera Projection Alignment, 8-Octant Renn Parry & Forge V2 Weight Tuning', () => {
  const cam = new CameraChoreographer(932 / 430);
  const playerPos = [0, 0, 1.16];
  const titanPos = [0, 0, -1.16];
  cam.setCombatAnchors(playerPos, titanPos);
  cam.setState(CAMERA_STATES.COMBAT_LOCK, { snap: true });
  cam.update(0.016);

  const loadActor = (relPath, pos, faceTarget) => {
    const abs = path.join(WORKSPACE_ROOT, 'public', relPath);
    const buf = fs.readFileSync(abs);
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const inst = new GLTFInstance({ parsed, url: relPath });
    const yaw = Math.atan2(faceTarget[0] - pos[0], faceTarget[2] - pos[2]);
    inst.setTransform(pos, Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw), 1.0);
    inst.update(0);
    return inst;
  };

  const sampleProjectedBladeScreenVec = (inst, clipName, tStartSec, tEndSec) => {
    const wpnIdx = inst.resolveBoneNode('WeaponMountR', 15);
    const evalTipScreen = (tSec) => {
      const ok = inst.playAnimation(clipName, { loop: false, speed: 1.0, restart: true, crossFade: 0 });
      assert.equal(ok, true, `Missing clip ${clipName} on ${inst._assetRef?.url || 'actor'}`);
      inst.animTime = tSec;
      inst._sampleAnimation(inst.activeAnim, tSec);
      inst.updateMatrices();
      Mat4.fromTRS(inst.modelMatrix, inst.position, inst.rotation, inst.scale);
      const localBoneWorld = Mat4.create();
      Mat4.multiply(localBoneWorld, inst.modelMatrix, inst.nodeWorldMatrices[wpnIdx]);
      const tipWorld = Vec3.transformMat4(Vec3.create(), [0, 0.85, 0], localBoneWorld);
      return cam.projectToViewport(tipWorld, 932, 430);
    };
    const p0 = evalTipScreen(tStartSec);
    const p1 = evalTipScreen(tEndSec);
    const dx = p1.x - p0.x;
    const dy = -(p1.y - p0.y); // viewport +Y is down; combat screen +Y is UP!
    const len = Math.hypot(dx, dy);
    assert.ok(len > 12.0, `${clipName} projected blade-tip sweep too short (${len.toFixed(2)}px)`);
    return [dx / len, dy / len];
  };

  // 1) Verify all 8 screen-space trajectories on a 180°-facing Wrecker project into the EXACT matching 2D screen octant!
  const titan01Inst = loadActor('assets/models/characters/titan_01.glb', titanPos, playerPos);
  const titan01Db = getTitanById('titan_01');
  const eightTrajectories = [
    ['L->R', DIR_VECTORS.R, DIR_VECTORS.L, 'Slash_R2L'],
    ['DL->UR', DIR_VECTORS.UR, DIR_VECTORS.DL, 'Slash_DR2UL'],
    ['Down->Up', DIR_VECTORS.U, DIR_VECTORS.D, 'Slash_D2U'],
    ['DR->UL', DIR_VECTORS.UL, DIR_VECTORS.DR, 'Slash_DL2UR'],
    ['R->L', DIR_VECTORS.L, DIR_VECTORS.R, 'Slash_L2R'],
    ['UR->DL', DIR_VECTORS.DL, DIR_VECTORS.UR, 'Slash_UL2DR'],
    ['Up->Down', DIR_VECTORS.D, DIR_VECTORS.U, 'Slash_U2D'],
    ['UL->DR', DIR_VECTORS.DR, DIR_VECTORS.UL, 'Slash_UR2DL'],
  ];

  for (const [traj, expectedEnemyVec, expectedParryVec, expectedClip] of eightTrajectories) {
    const sw = {
      attackCategory: traj === 'Up->Down' ? 'WEAPON_LIGHT' : 'WEAPON_HEAVY',
      trajectory: traj,
      parryable: true,
      isChop: traj !== 'Up->Down',
      isFinalChainPip: traj !== 'Up->Down', // Non-D heavies/finishers must NEVER override to vertical overhead!
      windupDurationSec: 0.65,
    };
    const res = resolveTitanSwingAnimAndSpeed(sw, titan01Db, titan01Inst);
    assert.equal(
      res.matchedClipName,
      expectedClip,
      `Trajectory ${traj} on 180°-facing Wrecker must play ${expectedClip}, got ${res.matchedClipName}`
    );
    const projVec = sampleProjectedBladeScreenVec(titan01Inst, res.matchedClipName, 0.256, 0.580);
    const dotTravel = projVec[0] * expectedEnemyVec[0] + projVec[1] * expectedEnemyVec[1];
    const dotParry = projVec[0] * expectedParryVec[0] + projVec[1] * expectedParryVec[1];
    assert.ok(
      dotTravel >= 0.88,
      `Wrecker ${traj} (${res.matchedClipName}) 2D screen travel [${projVec[0].toFixed(3)}, ${projVec[1].toFixed(3)}] misaligned with [${expectedEnemyVec[0].toFixed(3)}, ${expectedEnemyVec[1].toFixed(3)}] (dot=${dotTravel.toFixed(3)})`
    );
    assert.ok(
      dotParry <= -0.88,
      `Wrecker ${traj} (${res.matchedClipName}) must oppose canonical parry vector (dot=${dotParry.toFixed(3)})`
    );
  }

  // Also verify GUARD_CRUSH_UNBLOCKABLE overhead heavy still routes to Foe_Unblockable_Sky_Cleave!
  const skyCleaveRes = resolveTitanSwingAnimAndSpeed(
    {
      attackCategory: 'WEAPON_HEAVY',
      blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
      trajectory: 'Up->Down',
      isChop: true,
      isFinalChainPip: true,
      windupDurationSec: 0.85,
    },
    titan01Db,
    titan01Inst
  );
  assert.equal(skyCleaveRes.matchedClipName, 'Foe_Unblockable_Sky_Cleave');

  // 2) Verify 100% of horizontal/diagonal/rising parryable strikes across ALL 16 ATTACK_CHAINS match screen-octant travel!
  const rigSampleTitans = {
    RIG_A_KNIGHT: [getTitanById('titan_01'), titan01Inst],
    RIG_B_BRUTE: [getTitanById('titan_09'), loadActor('assets/models/characters/titan_09.glb', titanPos, playerPos)],
    RIG_C_DUAL: [getTitanById('titan_21'), loadActor('assets/models/characters/titan_21.glb', titanPos, playerPos)],
    RIG_D_GIANT: [getTitanById('titan_22'), loadActor('assets/models/characters/titan_22.glb', titanPos, playerPos)],
    RIG_E_MECH: [getTitanById('titan_26'), loadActor('assets/models/characters/titan_26.glb', titanPos, playerPos)],
  };

  let verifiedChainStrikes = 0;
  for (const chain of Object.values(ATTACK_CHAINS)) {
    const [dbT, instT] = rigSampleTitans[chain.rigClass] || rigSampleTitans.RIG_A_KNIGHT;
    chain.strikes.forEach((strike, idx) => {
      if (!strike.parryable || strike.swingTravelDir === 'CENTER' || strike.swingTravelDir === 'D') return;
      const isFinal = idx === chain.strikes.length - 1;
      const strikeWithFlag = isFinal ? { ...strike, isFinalChainPip: true } : strike;
      const res = resolveTitanSwingAnimAndSpeed(strikeWithFlag, dbT, instT);
      assert.ok(
        res.matchedClipName.startsWith('Slash_'),
        `${chain.id}#${strike.hitIndex} (${strike.trajectory}) must use directional Slash_*, got ${res.matchedClipName}`
      );
      const projVec = sampleProjectedBladeScreenVec(instT, res.matchedClipName, 0.256, 0.580);
      const dot = projVec[0] * strike.enemyVector2D[0] + projVec[1] * strike.enemyVector2D[1];
      assert.ok(
        dot >= PARRY_COS_THRESHOLD,
        `${chain.id}#${strike.hitIndex} (${strike.trajectory} -> ${res.matchedClipName}) screen dot=${dot.toFixed(3)} < ${PARRY_COS_THRESHOLD.toFixed(3)}`
      );
      verifiedChainStrikes += 1;
    });
  }
  assert.ok(verifiedChainStrikes >= 30, `Expected >= 30 directional parryable chain strikes, verified ${verifiedChainStrikes}`);

  // 3) Verify all 8 Renn directional Parry clips (`Parry_R`..`Parry_DR`) sweep along the player's exact 2D swipe octant!
  const sirisInst = loadActor('assets/models/equipment/siris_arm_01.glb', playerPos, titanPos);
  const octantCodes = ['R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];
  for (let dir = 0; dir < 8; dir += 1) {
    const cands = resolveParryClipCandidates({ dir });
    assert.equal(cands[0], DIR_PARRY_CLIPS[dir]);
    const parryVec2D = DIR_VECTORS[octantCodes[dir]];
    const projSiris = sampleProjectedBladeScreenVec(sirisInst, cands[0], 0.110, 0.415);
    const dotSiris = projSiris[0] * parryVec2D[0] + projSiris[1] * parryVec2D[1];
    assert.ok(
      dotSiris >= 0.80,
      `Renn ${cands[0]} (dir=${octantCodes[dir]}) projected 2D sweep [${projSiris[0].toFixed(3)}, ${projSiris[1].toFixed(3)}] misaligned (dot=${dotSiris.toFixed(3)})`
    );
  }

  // 4) Verify Forge V2 Weight-Tuning Benchmark report (`forge_v2_weight_tuning_report.json`)
  const forgeV2RepPath = path.join(WORKSPACE_ROOT, 'build/audits/forge_v2_weight_tuning_report.json');
  assert.ok(fs.existsSync(forgeV2RepPath), `Missing Forge V2 benchmark report: ${forgeV2RepPath}`);
  const forgeV2Rep = JSON.parse(fs.readFileSync(forgeV2RepPath, 'utf8'));
  assert.equal(forgeV2Rep.allGatesPassed, true);
  assert.equal(forgeV2Rep.motionWeightTuning.kimodoPriors.cacheHit, true);
  assert.ok(forgeV2Rep.motionWeightTuning.abComparison.B_kimodo_tuned.slash8OctantWorstCosine >= 0.90);
  assert.ok(forgeV2Rep.motionWeightTuning.abComparison.B_kimodo_tuned.parry8OctantWorstCosine >= 0.85);
});

test('20. Cycle 37 Chamber-Preserving Windup Pacing (<=1.38x Speed Cap) & Forged-Steel Helmet PBR Realism (hlm_01..31)', () => {
  const titan01Path = path.join(WORKSPACE_ROOT, 'public/assets/models/characters/titan_01.glb');
  const tBuf = fs.readFileSync(titan01Path);
  const tParsed = parseGLB(tBuf.buffer.slice(tBuf.byteOffset, tBuf.byteOffset + tBuf.byteLength));
  const tInst = new GLTFInstance({ parsed: tParsed, url: 'assets/models/characters/titan_01.glb' });
  const tDb = getTitanById('titan_01');

  // 1) Fast windup must NEVER exceed 1.38x speed or skip the chamber anticipation pose
  const fastSwing = {
    attackCategory: 'WEAPON_LIGHT',
    trajectory: 'R->L',
    parryable: true,
    scaledWindupSec: 0.24,
    windupDurationSec: 0.24,
  };
  const routed = resolveTitanSwingAnimAndSpeed(fastSwing, tDb, tInst);
  assert.ok(routed.speed <= 1.38, `Expected windup speed <= 1.38, got ${routed.speed}`);
  assert.equal(routed.chamberFrac, 0.270);

  const tEarly = computeTitanWindupClipTime(0.32, 0.95, 0.270, 0.450);
  const tMidHold = computeTitanWindupClipTime(0.55, 0.95, 0.270, 0.450);
  const tLateHold = computeTitanWindupClipTime(0.74, 0.95, 0.270, 0.450);
  const tLaunch = computeTitanWindupClipTime(1.0, 0.95, 0.270, 0.450);
  assert.ok(tEarly >= 0.22 && tEarly <= 0.26, `Expected chamber entry near 0.24s, got ${tEarly.toFixed(3)}s`);
  assert.ok(tMidHold > tEarly && tLateHold > tMidHold && tLateHold <= 0.29, `Expected deliberate chamber hold across u=[0.32..0.74], got ${tLateHold.toFixed(3)}s`);
  assert.ok(tLaunch > tLateHold && tLaunch <= 0.42, `Expected accelerating launch out of chamber, got ${tLaunch.toFixed(3)}s`);

  // 2) Verify hlm_01..31 forged-steel PBR textures & hlm_01 dark weathered gunmetal + aged-bronze palette
  const readGlbJson = (absFile) => {
    const raw = fs.readFileSync(absFile);
    const jsonLen = raw.readUInt32LE(12);
    return JSON.parse(raw.subarray(20, 20 + jsonLen).toString('utf8'));
  };

  const h01Json = readGlbJson(path.join(WORKSPACE_ROOT, 'public/assets/models/equipment/hlm_01.glb'));
  assert.ok(Array.isArray(h01Json.images) && h01Json.images.length >= 3, 'hlm_01.glb must embed hammered forged-steel Albedo, Normal & ORM WebP maps');
  for (const img of h01Json.images) {
    assert.equal(img.mimeType, 'image/webp');
    assert.equal(typeof img.bufferView, 'number');
  }

  const unifiedNeuralMat = h01Json.materials.find((m) => String(m.name || '').endsWith('_neural_pbr'));
  if (unifiedNeuralMat) {
    assert.ok(
      unifiedNeuralMat.pbrMetallicRoughness?.baseColorTexture &&
        unifiedNeuralMat.pbrMetallicRoughness?.metallicRoughnessTexture &&
        unifiedNeuralMat.normalTexture &&
        unifiedNeuralMat.occlusionTexture,
      'v47 neural-baked hlm_01 must wire baseColor, metallicRoughness, normal, and occlusion WebP maps'
    );
  } else {
    const shellMat = h01Json.materials.find((m) => m.name === 'hlm_01_Shell');
    const trimMat = h01Json.materials.find((m) => m.name === 'hlm_01_Trim');
    const visorMat = h01Json.materials.find((m) => m.name === 'hlm_01_DarkVisor');
    assert.ok(shellMat && trimMat && visorMat, 'Expected Shell, Trim, and DarkVisor materials on hlm_01');

    const [sr, sg, sb] = shellMat.pbrMetallicRoughness.baseColorFactor;
    const shellLum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
    assert.ok(shellLum >= 0.20 && shellLum <= 0.30, `hlm_01 shell must be dark weathered gunmetal (~0.24), got lum=${shellLum.toFixed(3)}`);
    assert.ok(shellMat.pbrMetallicRoughness.baseColorTexture && shellMat.pbrMetallicRoughness.metallicRoughnessTexture && shellMat.normalTexture);

    const [tr, tg, tb] = trimMat.pbrMetallicRoughness.baseColorFactor;
    assert.ok(tr > tg && tg > tb && tr >= 0.55, `hlm_01 trim must be warm aged bronze, got [${tr}, ${tg}, ${tb}]`);

    const [vr, vg, vb] = visorMat.pbrMetallicRoughness.baseColorFactor;
    assert.ok(vr < 0.03 && vg < 0.03 && vb < 0.03, 'hlm_01 visor cavity AO must be deep pitch-black');
  }

  for (let i = 1; i <= 31; i += 1) {
    const hid = `hlm_${String(i).padStart(2, '0')}`;
    const p = path.join(WORKSPACE_ROOT, `public/assets/models/equipment/${hid}.glb`);
    assert.ok(fs.existsSync(p), `Missing ${hid}.glb`);
    const gltf = readGlbJson(p);
    const isNeuralBaked = gltf.materials?.some((m) => String(m.name || '').endsWith('_neural_pbr'));
    assert.ok(
      isNeuralBaked ? gltf.meshes?.[0]?.primitives?.length >= 1 : gltf.meshes?.[0]?.primitives?.length >= 3,
      `${hid}.glb must have valid baked or multi-material primitives`
    );
  }
});

test('21. Cycle 39 Tight Over-The-Right-Shoulder Combat Framing (Renn Edge <=0.14, Hips Below Frustum, Wrecker Center [0.48..0.55] & >8% Clearance)', () => {
  const cam = new CameraChoreographer(932 / 430);
  const playerPos = [0, 0, 1.16];
  const titanPos = [0, 0, -1.16];
  cam.setCombatAnchors(playerPos, titanPos, { rigClass: 'RIG_A_KNIGHT', titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });

  const loadCombatActor = (relPath, pos, faceTarget) => {
    const abs = path.join(WORKSPACE_ROOT, 'public', relPath);
    const buf = fs.readFileSync(abs);
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const inst = new GLTFInstance({ parsed, url: relPath });
    const yaw = Math.atan2(faceTarget[0] - pos[0], faceTarget[2] - pos[2]);
    inst.setTransform(pos, Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw), 1.0);
    inst.playAnimation('Idle_Combat', { loop: true, crossFade: 0 });
    inst.update(0);
    return inst;
  };

  const siris = loadCombatActor('assets/models/equipment/siris_arm_01.glb', playerPos, titanPos);
  const titan = loadCombatActor('assets/models/characters/titan_01.glb', titanPos, playerPos);

  const sTorso = cam.projectToViewport([playerPos[0], 1.15, playerPos[2]], 932, 430);
  const sPelvis = cam.projectToViewport([playerPos[0], 0.96, playerPos[2]], 932, 430);
  const tTorso = cam.projectToViewport([titanPos[0], 1.18, titanPos[2]], 932, 430);
  const tCrown = cam.projectToViewport([titanPos[0], 1.92, titanPos[2]], 932, 430);
  const tBoots = cam.projectToViewport([titanPos[0], 0.0, titanPos[2]], 932, 430);

  const sNx = sTorso.x / 932;
  const tNx = tTorso.x / 932;
  const crownNy = tCrown.y / 430;
  const bootsNy = tBoots.y / 430;
  assert.ok(sNx <= 0.14, `Renn must sit at far left over-the-shoulder edge <= 0.14, got ${sNx.toFixed(3)}`);
  assert.ok(sPelvis.y / 430 > 1.0 && sPelvis.visible === false, `Renn pelvis/hips/legs must stay 100% below frustum, got ny=${(sPelvis.y / 430).toFixed(3)}`);
  assert.ok(tNx >= 0.48 && tNx <= 0.55, `Wrecker must command center stage [0.48..0.55], got ${tNx.toFixed(3)}`);
  assert.ok(crownNy >= 0.14 && crownNy <= 0.28, `Wrecker crown must sit in [0.14..0.28], got ${crownNy.toFixed(3)}`);
  assert.ok(bootsNy >= 0.84 && bootsNy <= 0.92, `Wrecker boots must sit grounded in [0.84..0.92], got ${bootsNy.toFixed(3)}`);

  const projectBodySpanX = (inst) => {
    let minX = 9;
    let maxX = -9;
    for (let i = 0; i < inst.nodeWorldMatrices.length; i += 1) {
      const nm = inst.parsed.nodes[i]?.name || '';
      if (!nm || nm === 'Root' || nm.includes('Mount')) continue;
      const m = Mat4.multiply(Mat4.create(), inst.modelMatrix, inst.nodeWorldMatrices[i]);
      const p = cam.projectToViewport([m[12], m[13], m[14]], 932, 430);
      minX = Math.min(minX, p.x / 932);
      maxX = Math.max(maxX, p.x / 932);
    }
    return { minX, maxX };
  };

  const sSpan = projectBodySpanX(siris);
  const tSpan = projectBodySpanX(titan);
  assert.ok(
    sSpan.maxX < tSpan.minX - 0.08,
    `Renn silhouette maxX (${sSpan.maxX.toFixed(3)}) must stay < Wrecker minX - 0.08 (${(tSpan.minX - 0.08).toFixed(3)})`
  );
});




