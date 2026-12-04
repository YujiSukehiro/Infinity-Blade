// Clip fallback order (docs/CHARACTER_PIPELINE_CONTRACT.md section 6.1).
// New-contract rigs (asset.extras.skinFixups): embedded exact name -> shared clip library exact name -> family stand-in.
// Shipped rigs (no skinFixups) keep their order: embedded exact -> embedded family stand-in -> loader alias chain / library.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGLB, GLTFInstance } from '../public/js/engine/gltf_loader.js';
import { playBestClip } from '../public/js/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHAR = path.join(ROOT, 'public/assets/models/characters');
const FIX = Object.freeze({ version: 1, upperarm_twist: 'counter', upperarm_twist_frac: 0.5, lowerarm_twist: 'with_wrist', lowerarm_twist_frac: 0.75, blend: 'linear' });
const read = (f) => { const b = fs.readFileSync(f); return parseGLB(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };
const SHARED = read(path.join(CHAR, 'forge_shared_clips.glb'));

/** foe_01 cut down to a few embedded clips, like a v5 animated file; optionally declared as a new-contract rig. */
function rig({ keep = ['Idle_Combat', 'Slash_U2D', 'Slash_R2L', 'Hit_React', 'Death_Collapse'], skinFixups = null } = {}) {
  const parsed = read(path.join(CHAR, 'foe_01.glb'));
  parsed.animations = parsed.animations.filter((a) => keep.includes(a.name));
  parsed.skinFixups = skinFixups;
  const inst = new GLTFInstance(parsed);
  inst.bindSharedAnimations(SHARED);            // the renderer binds the library to skinFixups rigs even with embedded clips
  return inst;
}
const play = (inst, names) => { assert.equal(playBestClip(inst, names, { loop: false, speed: 1, restart: true }), true); return inst.activeAnim; };

test('1. shipped rig (no skinFixups): a missing slash direction plays the embedded same-family stand-in, as today', () => {
  const inst = rig();
  assert.equal(inst.parsed.skinFixups, null);
  assert.equal(play(inst, ['Slash_DR2UL']).name, 'Slash_U2D');
  assert.equal(play(inst, ['Slash_D2U']).name, 'Slash_U2D');
  assert.equal(play(inst, ['Dizzy_Stun_Open']).name, 'Hit_React');
  assert.equal(inst.sharedRetargetFallbackCount, 0, 'nothing was taken from the shared library');
  assert.equal(play(inst, ['Slash_R2L']).name, 'Slash_R2L');
});

test('2. new-contract rig: exact name from the shared library before any family stand-in', () => {
  const inst = rig({ skinFixups: { ...FIX } });
  const a = play(inst, ['Slash_DR2UL']);
  assert.equal(a.name, 'Slash_DR2UL');
  assert.equal(a._isSharedRetarget, true);
  assert.ok(a._twistChannelsDriven > 0, 'the retargeted clip carries driven arm twist channels');
  // a second, different direction is answered with its own clip, not with the first one fetched
  assert.equal(play(inst, ['Slash_D2U']).name, 'Slash_D2U');
  assert.equal(play(inst, ['Slash_Diag_UL2DR']).name, 'Slash_Diag_UL2DR', 'the exact requested name (the library carries both spellings)');
  assert.equal(play(inst, ['Dizzy_Stun_Open']).name, 'Dizzy_Stun_Open');
  // candidate order: the first requested name the library has wins over later ones
  assert.equal(play(inst, ['Parry_UR', 'Parry_Deflect']).name, 'Parry_UR');
});

test('3. new-contract rig: embedded clips still come first, and family stand-ins remain the last resort', () => {
  const inst = rig({ skinFixups: { ...FIX } });
  const own = play(inst, ['Slash_U2D']);
  assert.equal(own.name, 'Slash_U2D');
  assert.notEqual(own._isSharedRetarget, true, 'the embedded Slash_U2D, not the library one');
  // an embedded later candidate beats a library earlier candidate (the character's own clip is preferred)
  assert.equal(play(inst, ['Slash_DR2UL', 'Slash_R2L']).name, 'Slash_R2L');
  // a name nobody has: family stand-in from the model's clips
  assert.equal(play(inst, ['Slash_Nonexistent_Variant']).name, 'Slash_U2D');
  assert.equal(inst.resolveContractClipName(['Slash_Nonexistent_Variant']), null);
});

test('4. new-contract rig with no library bound behaves like before for missing names', () => {
  const parsed = read(path.join(CHAR, 'foe_01.glb'));
  parsed.animations = parsed.animations.filter((a) => ['Idle_Combat', 'Slash_U2D', 'Hit_React'].includes(a.name));
  parsed.skinFixups = { ...FIX };
  const inst = new GLTFInstance(parsed);
  assert.equal(inst.resolveContractClipName(['Slash_DR2UL']), null);
  assert.equal(play(inst, ['Slash_DR2UL']).name, 'Slash_U2D');
});
