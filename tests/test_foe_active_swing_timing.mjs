import test from 'node:test';
import assert from 'node:assert/strict';

import { computeFoeActiveSwingSpeed, computeFoeWindupClipTime, resolveFoeStrikeApexTime } from '../public/js/main.js';

// The foe's strike clip is held by the wind-up (computeFoeWindupClipTime ends at 0.88 x apex) and must reach the apex the
// contact seeks to (resolveFoeStrikeApexTime) when the active window closes. Measured in WebKit before this: re-timed
// 2.4-4.4 s cast clips overshot the apex by 0.13-0.28 s of clip time at the old fixed speed (1.38) and snapped back.

const ACTIVE_WINDOW_SEC = 0.27; // combat_fsm: parryLead (0.24) + 0.03

for (const [name, dur] of [['Slash_UR2DL', 2.37], ['Slash_L2R', 2.63], ['Combo_Finish_Heavy', 2.37], ['Slash_R2L', 3.87],
  ['Giant_Overhead_Smash', 5.30], ['Giant_Overhead_Smash', 5.03], ['Slash_U2D', 0.95]]) {
  test(`${name} ${dur}s: the active-swing speed lands the clip on its apex at contact (no snap)`, () => {
    const apex = resolveFoeStrikeApexTime(name, dur);
    const t0 = computeFoeWindupClipTime(1.0, dur, 0.270, apex / dur);
    assert.ok(t0 < apex, 'the wind-up ends before the apex');
    const speed = computeFoeActiveSwingSpeed(t0, apex, ACTIVE_WINDOW_SEC);
    const atContact = t0 + speed * ACTIVE_WINDOW_SEC;
    assert.ok(Math.abs(atContact - apex) < 0.01, `clip at contact ${atContact.toFixed(3)} vs apex ${apex.toFixed(3)}`);
    assert.ok(speed >= 0.15 && speed <= 2.2);
  });
}

test('the apex time matches the contact seek (Slash_L2R override, short legacy clips at 0.60)', () => {
  assert.ok(Math.abs(resolveFoeStrikeApexTime('Slash_L2R', 2.0) - 0.9) < 1e-9);
  assert.ok(Math.abs(resolveFoeStrikeApexTime('Giant_Overhead_Smash', 5.0) - 2.9) < 1e-9);
  assert.ok(Math.abs(resolveFoeStrikeApexTime('Slash_R2L', 0.6) - 0.36) < 1e-9);
});

test('clamped: past the apex it creeps, a very late start does not fling the clip', () => {
  assert.equal(computeFoeActiveSwingSpeed(2.0, 1.9, 0.27), 0.15);
  assert.equal(computeFoeActiveSwingSpeed(0.0, 3.0, 0.27), 2.2);
  assert.equal(computeFoeActiveSwingSpeed(1.0, 1.2, 0), 2.2); // window already closed: no divide by zero
  assert.equal(computeFoeActiveSwingSpeed(NaN, 1.2, 0.27), 1.0);
});
