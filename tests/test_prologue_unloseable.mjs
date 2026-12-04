/**
 * The prologue duel (NODE_00, the Shingle Reeve) is unloseable by design: the
 * bible's cutscene 2 ends with the Reeve hooking Renn over the side whatever
 * the player does. A player who lands no counter hits must still reach the
 * scripted enrage -> disarm climax -> SCENE_01B_BOARDING, never the DEFEAT modal.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { EbbGame } from '../public/js/main.js';
import { CombatFSM, DUEL_STATES, FIXED_DT, PROLOGUE_SAFETY_SPEC } from '../public/js/combat/combat_fsm.js';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function makeFsm(prologueSafety, hp = 600) {
  const events = [];
  const fsm = new CombatFSM({
    rng: () => 0.5,
    prologueSafety,
    onEvent: (e) => events.push(e),
    playerSpec: { maxHP: 600, currentHP: hp, totalAttackStat: 40, totalShieldStat: 100 },
    foeSpec: { id: 'foe_17', level: 1, rig: 'RIG_A_KNIGHT', maxHP: 4000, slashDamage: 60 },
  });
  fsm.engageCombat(true);
  return { fsm, events };
}

test('spec: low-HP and time-limit triggers are sane', () => {
  assert.ok(PROLOGUE_SAFETY_SPEC.lowHPFraction > 0 && PROLOGUE_SAFETY_SPEC.lowHPFraction < 0.6);
  assert.ok(PROLOGUE_SAFETY_SPEC.timeLimitSec >= 20 && PROLOGUE_SAFETY_SPEC.timeLimitSec <= 90);
});

test('FSM: a lethal blow in the prologue starts the enrage at 1 HP instead of BATTLE_DEFEAT', () => {
  const { fsm, events } = makeFsm(true);
  fsm._applyFoeHitToPlayer(99999, 0, null, 'TEST');
  assert.equal(fsm.player.hp, 1);
  assert.notEqual(fsm.state, DUEL_STATES.PLAYER_DEFEAT);
  assert.equal(fsm.prologueEnrageActive, true);
  assert.ok(!events.some((e) => e.type === 'BATTLE_DEFEAT'));
  assert.ok(events.some((e) => e.type === 'PROLOGUE_SAFETY_TRIGGER' && e.reason === 'LETHAL_BLOW'));
  // A second lethal blow during the enrage goes straight to the disarm climax.
  fsm._applyFoeHitToPlayer(99999, 0, null, 'TEST');
  assert.equal(fsm.prologueDisarmTriggered, true);
  assert.ok(!events.some((e) => e.type === 'BATTLE_DEFEAT'));
});

test('FSM: outside the prologue a lethal blow is still a defeat (no loosening for real nodes)', () => {
  const { fsm, events } = makeFsm(false);
  fsm._applyFoeHitToPlayer(99999, 0, null, 'TEST');
  assert.equal(fsm.state, DUEL_STATES.PLAYER_DEFEAT);
  assert.ok(events.some((e) => e.type === 'BATTLE_DEFEAT'));
});

test('FSM: low HP starts the scripted enrage on the next step', () => {
  const { fsm, events } = makeFsm(true, Math.floor(600 * PROLOGUE_SAFETY_SPEC.lowHPFraction) - 1);
  fsm.step(FIXED_DT);
  assert.equal(fsm.prologueEnrageActive, true);
  assert.equal(events.find((e) => e.type === 'PROLOGUE_SAFETY_TRIGGER')?.reason, 'LOW_HP');
});

test('FSM: the time limit starts the scripted enrage even if nobody is hit', () => {
  const { fsm, events } = makeFsm(true);
  fsm.player.hp = fsm.player.maxHP;
  fsm.prologueFightElapsedSec = PROLOGUE_SAFETY_SPEC.timeLimitSec - FIXED_DT / 2;
  fsm.step(FIXED_DT);
  assert.equal(fsm.prologueEnrageActive, true);
  assert.equal(events.find((e) => e.type === 'PROLOGUE_SAFETY_TRIGGER')?.reason, 'TIME_LIMIT');
});

test('game: an idle player in NODE_00 never sees DEFEAT and reaches the boarding cutscene', async () => {
  const game = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.37 });
  await game.boot({ searchParams: '?autostart=prologue' });
  assert.equal(game.slot.currentNodeId, 'NODE_00');
  assert.ok(game.combatFSM, 'prologue duel should be running');
  assert.equal(game.combatFSM.prologueSafety, true);
  let defeats = 0;
  const origDefeat = game._handleBattleDefeat.bind(game);
  game._handleBattleDefeat = (e) => {
    defeats += 1;
    return origDefeat(e);
  };
  game._forcePlayablePrologueEnrage = true;
  let frames = 0;
  const maxFrames = Math.ceil((PROLOGUE_SAFETY_SPEC.timeLimitSec + 15) / FIXED_DT);
  while (game.phase === 'COMBAT' && frames < maxFrames) {
    game.stepFrame(FIXED_DT);
    frames += 1;
  }
  assert.equal(defeats, 0, 'the defeat path must never run in NODE_00');
  assert.notEqual(game.phase, 'COMBAT', `prologue still in combat after ${(frames * FIXED_DT).toFixed(1)} s`);
  assert.equal(game.slot.prologueCompleted, true);
  assert.ok(['LOW_HP', 'TIME_LIMIT', 'LETHAL_BLOW'].includes(game._lastPrologueSafetyReason));
  game.destroy();
});
