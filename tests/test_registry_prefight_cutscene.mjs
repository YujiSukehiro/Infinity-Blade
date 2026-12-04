/**
 * A registry cutscene with a PRE_FIGHT trigger (SCENE_02C_HER_BELL, Veo cut ingested by tools/google_import)
 * plays once before the NODE_08 fight starts, then the fight engages; it does not fire at other nodes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { EbbGame } from '../public/js/main.js';
import { findTriggeredCutsceneIds, MEDIA_REGISTRY } from '../public/js/data/media_registry.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

test('registry: SCENE_02C_HER_BELL is a PRE_FIGHT scene at NODE_08 with its video and master audio on disk', () => {
  assert.deepEqual(findTriggeredCutsceneIds('PRE_FIGHT', 'NODE_08'), ['SCENE_02C_HER_BELL']);
  assert.deepEqual(findTriggeredCutsceneIds('PRE_FIGHT', 'NODE_01'), []);
  const cs = MEDIA_REGISTRY.cutscenes.SCENE_02C_HER_BELL;
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, cs.video.file)), cs.video.file);
  assert.ok(fs.existsSync(path.join(PUBLIC_DIR, cs.video.masterAudio)), cs.video.masterAudio);
  const shotSum = cs.shots.reduce((s, x) => s + x.durationSec, 0);
  assert.ok(Math.abs(shotSum - cs.video.durationSec) < 0.05, 'shots add up to the built video');
});

test('game: engaging NODE_08 plays SCENE_02C_HER_BELL first, once, then the fight starts', async () => {
  const game = new EbbGame({ storageBackend: makeMemoryStorage(), rng: () => 0.41 });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  const played = [];
  const origPlay = game.playCutscene.bind(game);
  game.playCutscene = (spec, onComplete, ...rest) => {
    played.push({ id: spec?.id, onComplete, phaseBefore: game.phase, fsmBefore: game.combatFSM });
    return origPlay(spec, onComplete, ...rest);
  };
  await game.enterNode('NODE_08', { skipWalk: true });
  await game.engageCurrentEncounter();
  assert.equal(played[0]?.id, 'SCENE_02C_HER_BELL', `first scene at NODE_08: ${JSON.stringify(played.map((p) => p.id))}`);
  assert.notEqual(played[0].phaseBefore, 'COMBAT', 'the scene runs before the duel, not during it');
  // headless (no UI) the player completes at once; with UI the same onComplete runs on the last beat or on Skip.
  // Either way the encounter then starts without replaying the scene.
  for (let i = 0; i < 40 && game.phase !== 'COMBAT'; i += 1) {
    const last = played[played.length - 1];
    if (game.phase === 'CUTSCENE' && last) await last.onComplete();
    await new Promise((r) => setTimeout(r, 0));
  }
  assert.equal(played.filter((p) => p.id === 'SCENE_02C_HER_BELL').length, 1, 'the PRE_FIGHT scene plays once');
  assert.equal(game.phase, 'COMBAT');
  assert.equal(game.slot.currentNodeId, 'NODE_08');
  game.destroy();
});
