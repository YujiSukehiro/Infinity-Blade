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
