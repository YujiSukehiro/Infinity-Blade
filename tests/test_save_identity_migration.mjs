/**
 * Ebbsworn — one-time migration of saves written before the game was renamed.
 *
 * Lines tagged LEGACY-KEEP deliberately hold the old storage keys, field names and ids so that
 * this suite keeps proving that an old install still loads. Do not rename them.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SaveSystem,
  CURRENT_SAVE_SCHEMA_VERSION,
  SAVE_STORAGE_PREFIX,
  GLOBAL_SETTINGS_KEY,
  CAREER_STATS_STORAGE_PREFIX,
  ACCESSIBILITY_STORAGE_KEY,
  LEGACY_IDENTITY_TOKENS,
  CURRENT_IDENTITY_TOKENS,
  migrateLegacyStorageKeys,
  migrateLegacyIdentityTokens,
  translateLegacyIdentityToken,
} from '../public/js/game/save_system.js';

const OLD_SLOT_KEY = 'ib1_2010_save_slot_1'; // LEGACY-KEEP
const OLD_SETTINGS_KEY = 'ib1_2010_global_settings'; // LEGACY-KEEP
const OLD_CAREER_KEY = 'ib1_2010_career_stats_1'; // LEGACY-KEEP
const OLD_ACCESSIBILITY_KEY = 'ib1_2010_accessibility_options'; // LEGACY-KEEP
const OLD_FOE_ID = 'titan_07'; // LEGACY-KEEP
const OLD_SLOT_JSON = '{"schemaVersion":2,"slotIndex":1,"slotLabel":"My bloodline","mode":"OriginalGame","prologueCompleted":true,"bloodline":4,"completedBloodlinesCount":3,"defeatedGodKing":true,"godKingKills":3,"godKingKillsTotal":5,"infinityBladeStoreUnlocked":true,"obeliskUnlocked":true,"soulCellsCleared":{"kuero":true,"gortoel":false,"ealoseum":true},"gold":4321,"currentNodeId":"NODE_05","unlockFlags":{"defeatedGodKing":true,"defeatedZeroMech":false,"reachedNegativeBloodline10":false,"slainKuero":true,"slainGortoel":false,"slainEaloseum":true}}'; // LEGACY-KEEP
const OLD_CAREER_JSON = '{"titansSlain":7,"endingsUnlocked":["ENDING_B"]}'; // LEGACY-KEEP

function makeBackend() {
  const map = new Map();
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => void map.set(String(k), String(v)),
    removeItem: (k) => void map.delete(k),
  };
}

test('1. Legacy and current identity token lists stay parallel', () => {
  assert.equal(LEGACY_IDENTITY_TOKENS.length, CURRENT_IDENTITY_TOKENS.length);
  assert.ok(LEGACY_IDENTITY_TOKENS.length >= 60);
  assert.equal(new Set(LEGACY_IDENTITY_TOKENS).size, LEGACY_IDENTITY_TOKENS.length, 'legacy tokens must be unique');
  assert.equal(new Set(CURRENT_IDENTITY_TOKENS).size, CURRENT_IDENTITY_TOKENS.length, 'current tokens must not collide');
  for (let i = 0; i < LEGACY_IDENTITY_TOKENS.length; i++) {
    assert.equal(translateLegacyIdentityToken(LEGACY_IDENTITY_TOKENS[i]), CURRENT_IDENTITY_TOKENS[i]);
  }
  assert.equal(translateLegacyIdentityToken(OLD_FOE_ID), 'titan_07');
  assert.equal(translateLegacyIdentityToken('NODE_05'), 'NODE_05');
  assert.equal(translateLegacyIdentityToken('wpn_43'), 'wpn_43');
});

test('2. Old localStorage keys are moved to the new keys once, without clobbering newer data', () => {
  const backend = makeBackend();
  backend.setItem(OLD_SLOT_KEY, OLD_SLOT_JSON);
  backend.setItem(OLD_SETTINGS_KEY, '{"musicVolume":0.25}');
  backend.setItem(OLD_CAREER_KEY, OLD_CAREER_JSON);
  backend.setItem(OLD_ACCESSIBILITY_KEY, '{"subtitleSize":"LARGE"}');
  // A newer accessibility record already exists: it must win over the old one.
  backend.setItem(ACCESSIBILITY_STORAGE_KEY, '{"subtitleSize":"STANDARD"}');

  const moved = migrateLegacyStorageKeys(backend);
  assert.equal(moved, 3);
  assert.equal(backend.getItem(OLD_SLOT_KEY), null);
  assert.equal(backend.getItem(OLD_SETTINGS_KEY), null);
  assert.equal(backend.getItem(OLD_CAREER_KEY), null);
  assert.equal(backend.getItem(OLD_ACCESSIBILITY_KEY), null);
  assert.equal(backend.getItem(`${SAVE_STORAGE_PREFIX}1`), OLD_SLOT_JSON);
  assert.equal(backend.getItem(GLOBAL_SETTINGS_KEY), '{"musicVolume":0.25}');
  assert.equal(backend.getItem(`${CAREER_STATS_STORAGE_PREFIX}1`), OLD_CAREER_JSON);
  assert.equal(backend.getItem(ACCESSIBILITY_STORAGE_KEY), '{"subtitleSize":"STANDARD"}');
  assert.equal(migrateLegacyStorageKeys(backend), 0, 'second call is a no-op');
});

test('3. A schema-2 save from before the rename loads through SaveSystem with its progress intact', () => {
  const backend = makeBackend();
  backend.setItem(OLD_SLOT_KEY, OLD_SLOT_JSON);
  const saves = new SaveSystem(backend);
  const slot = saves.loadSlot(1);
  assert.ok(slot, 'old slot must load from the migrated key');
  assert.equal(slot.schemaVersion, CURRENT_SAVE_SCHEMA_VERSION);
  assert.equal(slot.slotLabel, 'My bloodline', 'player-typed label is never rewritten'); // LEGACY-KEEP
  assert.equal(slot.mode, 'OriginalGame');
  assert.equal(slot.bloodline, 4);
  assert.equal(slot.completedBloodlinesCount, 3);
  assert.equal(slot.defeatedGodKing, true);
  assert.equal(slot.godKingKills, 3);
  assert.equal(slot.godKingKillsTotal, 5);
  assert.equal(slot.infinityBladeStoreUnlocked, true);
  assert.equal(slot.obeliskUnlocked, true);
  assert.deepEqual(slot.soulCellsCleared, { kuero: true, gortoel: false, ealoseum: true });
  assert.equal(slot.unlockFlags.slainKuero, true);
  assert.equal(slot.unlockFlags.slainEaloseum, true);
  assert.equal(slot.gold, 4321);
  assert.equal(slot.currentNodeId, 'NODE_05');
  // Re-saved under the new key at the new schema; the old key is gone.
  assert.equal(backend.getItem(OLD_SLOT_KEY), null);
  assert.equal(JSON.parse(backend.getItem(`${SAVE_STORAGE_PREFIX}1`)).schemaVersion, CURRENT_SAVE_SCHEMA_VERSION);
});

test('4. Legacy career stats and exported backups translate value-by-value', () => {
  const career = migrateLegacyIdentityTokens(JSON.parse(OLD_CAREER_JSON));
  assert.equal(career.titansSlain, 7);
  assert.deepEqual(career.endingsUnlocked, ['ENDING_BREAK']);

  const saves = new SaveSystem(makeBackend());
  const imported = saves.importSlotJSON(2, JSON.stringify({ format: 'IB1_2010_SAVE_V2', slot: JSON.parse(OLD_SLOT_JSON) })); // LEGACY-KEEP
  assert.equal(imported.ok, true);
  assert.equal(imported.slot.bloodline, 4);
  assert.equal(imported.slot.godKingKills, 3);
  assert.equal(imported.slot.obeliskUnlocked, true);
});
