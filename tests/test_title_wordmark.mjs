/** Title screen: EBBSWORN wordmark drawn from text (no old-name logo image), bible palette, whole screen taps to start. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildEbbswornWordmarkSVG } from '../public/js/ui/title_screen.js';
import { TITLE_SHOT } from '../public/js/main.js';

test('wordmark is inline SVG text in the bible palette, not the old logo image', () => {
  const svg = buildEbbswornWordmarkSVG();
  assert.match(svg, /<svg[\s>]/);
  assert.match(svg, />EBBSWORN<\/text>/);
  assert.doesNotMatch(svg, /<image|\.png|INFINITY|BLADE/i);
  for (const hex of ['#14181A', '#4FA08B', '#E9E4D4', '#8FD3C8', '#F2C14E']) assert.ok(svg.includes(hex), hex);
  const src = fs.readFileSync(new URL('../public/js/ui/title_screen.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /title_logo\.png/);
  assert.match(src, /layout\.addEventListener\("click", startFromTap\)/);
});

test('title camera shot is a fixed framing with the hero off-centre', () => {
  assert.ok(Math.abs(TITLE_SHOT.heroPos[0] - TITLE_SHOT.eye[0]) > 0.8, 'hero sits on a third, not under the wordmark');
  assert.ok(TITLE_SHOT.eye[2] - TITLE_SHOT.heroPos[2] > 2.5, 'camera stands well back from the hero');
});

test('title hero projects clear of the centred wordmark on a landscape phone', () => {
  // The wordmark spans roughly the middle half of the screen (x 0.25..0.74 of 932 px at 932x430).
  const aspect = 932 / 430;
  const depth = TITLE_SHOT.eye[2] - TITLE_SHOT.heroPos[2];
  const halfW = Math.tan((TITLE_SHOT.fovDeg * Math.PI / 180) / 2) * depth * aspect;
  const ndcX = (TITLE_SHOT.heroPos[0] - TITLE_SHOT.eye[0]) / halfW;
  const screenX = 0.5 + ndcX / 2;
  assert.ok(screenX > 0.82 && screenX < 0.92, `hero centre at ${screenX.toFixed(2)} of the width, right of the wordmark`);
});
