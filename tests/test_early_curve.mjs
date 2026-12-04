/**
 * Early-climb difficulty: the Ebb-1 tuning in castle_graph (`encounter.firstEbbTuning`, every climb node up to the
 * first boss) must give an average player (skill 0.55 in tools/qa/sim_early_curve.mjs) a gentle curve over the
 * first six fights (~1.0, 0.9, 0.85, 0.75, 0.65, 0.6), never below 0.45 before the first boss, and a winnable
 * first boss with the character a player has by then (earlier fights won, XP / gold from the game's own victory
 * code, skill points and store upgrades spent); it must not touch later ebbs or the boss levels.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { CASTLE_NODES } from '../public/js/data/castle_graph.js';
import { computeNodeEncounterSpec } from '../public/js/game/ebbs.js';
import { simulateFight, simulateNode, climbNodes, expectedSlotBefore } from '../tools/qa/sim_early_curve.mjs';

const slot = (ebb = 1, extra = {}) => ({ ebb, ngPlusCycle: 0, keeperKills: 0, currentRun: { runSeed: 5 }, equipped: {}, ...extra });

const CLIMB = ['NODE_01', 'NODE_02', 'NODE_03B', 'NODE_04', 'NODE_05', 'NODE_06', 'NODE_07', 'NODE_08', 'NODE_09', 'NODE_14B', 'NODE_10'];

test('climb nodes: Ebb-1 encounter nodes from NODE_01 up to the first boss', () => {
  const c = climbNodes();
  assert.deepEqual(c.map((n) => n.id), CLIMB);
  assert.deepEqual(c.filter((n) => n.isBoss).map((n) => n.id), ['NODE_10']);
});

test('firstEbbTuning is data on every climb encounter and only applies to Ebb 1', () => {
  for (const id of CLIMB) {
    const t = CASTLE_NODES[id].encounter.firstEbbTuning;
    assert.ok(t, `${id} has firstEbbTuning`);
    for (const k of ['hpScale', 'damageScale', 'animRateScale']) assert.ok(t[k] > 0.3 && t[k] <= 1, `${id}.${k}`);
    const e1 = computeNodeEncounterSpec(id, slot(1));
    const e2 = computeNodeEncounterSpec(id, slot(2));
    assert.equal(e1.firstEbbTuned, true);
    assert.equal(e2.firstEbbTuned, false);
  }
  // NODE_01 Ebb 1 stays the level-1 Figurehead-Bearer, just softer than the raw formula
  const n1 = computeNodeEncounterSpec('NODE_01', slot(1));
  assert.equal(n1.foeId, 'foe_09');
  assert.equal(n1.level, 1);
  assert.ok(n1.slashDamage < 16 && n1.maxHP < 159);
  // the giant is held back from the Figurehead Yard on Ebb 1
  for (let s = 1; s < 40; s += 1) assert.notEqual(computeNodeEncounterSpec('NODE_04', slot(1, { currentRun: { runSeed: s } })).foeId, 'foe_22');
});

test('bosses keep their levels (they are not early-climb foes)', () => {
  assert.equal(computeNodeEncounterSpec('NODE_11', slot(1)).level, 50);
  assert.equal(computeNodeEncounterSpec('NODE_18', slot(1)).level, 200);
  // the first boss is softened in HP / damage on Ebb 1 only; its level (and so its XP / gold) is the raw one
  const b1 = computeNodeEncounterSpec('NODE_10', slot(1));
  const b2 = computeNodeEncounterSpec('NODE_10', slot(2));
  assert.ok(b1.level >= 12 && b1.level <= 14 && b1.isBoss);
  assert.ok(b2.level >= 20, 'Ebb 2 boss is the raw formula');
});

test('average-skill win rates over the climb follow the curve (24 seeded runs per node, expected character)', async () => {
  const bands = {
    NODE_01: [0.95, 1], NODE_02: [0.8, 1], NODE_03B: [0.75, 1], NODE_04: [0.6, 0.95], NODE_05: [0.5, 0.85], NODE_06: [0.45, 0.8],
    NODE_07: [0.45, 0.85], NODE_08: [0.45, 0.85], NODE_09: [0.45, 0.85], NODE_14B: [0.45, 0.85],
    NODE_10: [0.25, 0.75], // first boss: harder, still winnable
  };
  const rates = {};
  for (const id of CLIMB) {
    const r = await simulateNode(id, { skill: 0.55, runs: 24 });
    rates[id] = r.winRate;
  }
  for (const [id, [lo, hi]] of Object.entries(bands)) assert.ok(rates[id] >= lo && rates[id] <= hi, `${id} win rate ${rates[id]} outside [${lo}, ${hi}]: ${JSON.stringify(rates)}`);
  const mean = (ids) => ids.reduce((a, id) => a + rates[id], 0) / ids.length;
  assert.ok(mean(['NODE_01', 'NODE_02', 'NODE_03B']) > mean(['NODE_04', 'NODE_05', 'NODE_06']), `the first three fights are easier than the next three: ${JSON.stringify(rates)}`);
  assert.ok(rates.NODE_10 <= Math.min(...['NODE_07', 'NODE_08', 'NODE_09', 'NODE_14B'].map((id) => rates[id])) + 0.1, 'the boss is not easier than the fights before it');
});

test('the expected character grows along the climb (levels from wins, skill points and store gear)', async () => {
  const exp = await expectedSlotBefore('NODE_10', { skill: 0.55 });
  assert.equal(exp.log.length, CLIMB.length - 1, 'every climb fight before the boss is won on the way');
  const last = exp.log.at(-1);
  assert.ok(last.level >= 3, `level ${last.level} by the boss`);
  assert.ok(last.maxHP > 600 && last.attack > 14, `stats grew: ${JSON.stringify(last)}`);
  assert.ok(exp.log.some((e) => e.bought.length > 0), 'something was bought in the store');
});

test('an average player (50% correct answers) wins NODE_01 on Ebb 1', async () => {
  const runs = [];
  for (let seed = 1; seed <= 8; seed += 1) runs.push(await simulateFight('NODE_01', { skill: 0.5, seed }));
  const wins = runs.filter((r) => r.won && !r.lost).length;
  assert.ok(wins >= 7, `won ${wins}/8: ${JSON.stringify(runs.map((r) => [r.won, r.sec, r.hpLeftFrac]))}`);
});
