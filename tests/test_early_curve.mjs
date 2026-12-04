/**
 * Early-climb difficulty: the Ebb-1 onboarding tuning in castle_graph
 * (`encounter.firstEbbTuning`) must let an average player (answers ~half the
 * swings correctly) win NODE_01, and must not touch later ebbs or the bosses.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { CASTLE_NODES } from '../public/js/data/castle_graph.js';
import { computeNodeEncounterSpec } from '../public/js/game/ebbs.js';
import { simulateFight } from '../tools/qa/sim_early_curve.mjs';

const slot = (ebb = 1, extra = {}) => ({ ebb, ngPlusCycle: 0, keeperKills: 0, currentRun: { runSeed: 5 }, equipped: {}, ...extra });

test('firstEbbTuning is data on NODE_01..NODE_04 encounters and only softens Ebb 1', () => {
  for (const id of ['NODE_01', 'NODE_02', 'NODE_03B', 'NODE_04']) {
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
});

test('an average player (50% correct answers) wins NODE_01 on Ebb 1', async () => {
  const runs = [];
  for (let seed = 1; seed <= 8; seed += 1) runs.push(await simulateFight('NODE_01', { skill: 0.5, seed }));
  const wins = runs.filter((r) => r.won && !r.lost).length;
  assert.ok(wins >= 7, `won ${wins}/8: ${JSON.stringify(runs.map((r) => [r.won, r.sec, r.hpLeftFrac]))}`);
});
