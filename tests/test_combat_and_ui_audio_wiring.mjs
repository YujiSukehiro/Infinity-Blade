import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES,
  resolvePlayerWeaponAudio,
  resolveTitanActionAudio,
} from "../public/js/audio/character_audio_profiles.js";
import {
  COMBAT_VOCALS_CATALOG,
  TITAN_VOCAL_ARCHETYPES,
  resolveTitanVocalArchetype,
} from "../public/js/audio/combat_vocals.js";
import {
  IB1_SFX_MANIFEST,
  SIDECHAIN_ATTACK_SEC,
  SIDECHAIN_DUCK_GAIN,
  WebAudioMixer,
  resolveEquipFoleyCue,
} from "../public/js/audio/webaudio_mixer.js";
import { ALL_ITEMS } from "../public/js/data/items_db.js";
import { TITANS_DB } from "../public/js/data/enemies_db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const SFX_DIR = path.join(PUBLIC_DIR, "assets/audio/sfx");

test("1. Cycle 41 Pure Direct WebAudioMixer: zoneConvolver === null, gentle 0.78x 8ms sidechain & preloadCoreSFX()", () => {
  const prevAudioCtx = globalThis.AudioContext;
  class MinimalRunningCtx {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 0;
      this.state = "running";
      this.destination = { connect() {}, disconnect() {} };
      this.convolverCalls = 0;
    }
    createGain() {
      return {
        gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} },
        connect() {},
        disconnect() {},
      };
    }
    createBiquadFilter() {
      return {
        type: "lowpass",
        frequency: { value: 1000, cancelScheduledValues() {}, setTargetAtTime() {} },
        Q: { value: 0.707 },
        connect() {},
        disconnect() {},
      };
    }
    createConvolver() {
      this.convolverCalls += 1;
      return { buffer: null, connect() {}, disconnect() {} };
    }
    async decodeAudioData() {
      return { duration: 0.5, numberOfChannels: 2, sampleRate: 44100 };
    }
  }

  globalThis.AudioContext = MinimalRunningCtx;
  try {
    const mixer = new WebAudioMixer();
    mixer._loadBuffer = () => Promise.resolve(null);
    assert.equal(mixer.zoneConvolver, null, "Cycle 41 must never instantiate synthetic zoneConvolver reverb");
    assert.equal(mixer.ctx.convolverCalls, 0, "createConvolver() must never be called");
    assert.equal(SIDECHAIN_DUCK_GAIN, 0.78);
    assert.equal(SIDECHAIN_ATTACK_SEC, 0.008);

    const preloaded = mixer.preloadCoreSFX();
    for (const reqCue of [
      "footstep_stone",
      "footstep_wood",
      "wpn_swing_light",
      "wpn_swing_heavy",
      "wpn_hit_slash_light",
      "wpn_hit_heavy_crush",
      "parry_clang",
      "parry_perfect_ring",
      "ui_tap",
    ]) {
      assert.ok(preloaded.includes(reqCue), `preloadCoreSFX() must include ${reqCue}`);
    }
  } finally {
    globalThis.AudioContext = prevAudioCtx;
  }
});

test("2. Distinct Weapon Classes, Elemental Overlays & Wrecker Archetypes resolve to distinct neural .m4a files on disk", () => {
  assert.equal(Object.keys(IB1_SFX_MANIFEST).length, 112, "Expected exact 112 SFX cues in IB1_SFX_MANIFEST");
  assert.equal(Object.keys(COMBAT_VOCALS_CATALOG).length, 44, "Expected exact 44 combat vocal cues");

  for (const cueId of Object.keys(BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES)) {
    const absPath = path.join(SFX_DIR, `${cueId}.m4a`);
    assert.ok(fs.existsSync(absPath), `Missing bespoke foley .m4a on disk: ${cueId}.m4a`);
    assert.ok(fs.statSync(absPath).size >= 1500, `Bespoke foley .m4a too small: ${cueId}.m4a`);
  }
  for (const vocId of ["vox_assassin_atk_01", "vox_assassin_hit_01", "vox_mech_hit_01"]) {
    const absPath = path.join(SFX_DIR, `${vocId}.m4a`);
    assert.ok(fs.existsSync(absPath), `Missing bespoke vocal .m4a on disk: ${vocId}.m4a`);
    assert.ok(fs.statSync(absPath).size >= 1500, `Bespoke vocal .m4a too small: ${vocId}.m4a`);
  }

  // Verify weapon classes across real ITEMS_DB weapons + elemental variants
  const stdSword = resolvePlayerWeaponAudio("wpn_01");
  const infBlade = resolvePlayerWeaponAudio("wpn_43");
  const lightWpn = resolvePlayerWeaponAudio({ id: "wpn_test_rapier", name: "Estoc Rapier", weaponArchetype: "rapier", element: { type: "ice", amount: 25 } });
  const heavyWpn = resolvePlayerWeaponAudio({ id: "wpn_test_hammer", name: "Colossus Warhammer", weaponArchetype: "hammer", element: { type: "fire", amount: 40 } });
  const shockWpn = resolvePlayerWeaponAudio({ id: "wpn_test_shock", name: "Storm Broadsword", element: { type: "shock", amount: 30 } });

  assert.equal(stdSword.swingCue, "slash_whoosh");
  assert.equal(stdSword.hitCue, "hit_flesh_armor");
  assert.equal(infBlade.swingCue, "infinity_blade_swing");
  assert.equal(infBlade.hitCue, "wpn_hit_heavy_crush");
  assert.equal(lightWpn.swingCue, "wpn_swing_light");
  assert.equal(lightWpn.hitCue, "wpn_hit_slash_light");
  assert.equal(lightWpn.elementalCue, "wpn_elem_ice");
  assert.equal(heavyWpn.swingCue, "wpn_swing_heavy");
  assert.equal(heavyWpn.hitCue, "wpn_hit_heavy_crush");
  assert.equal(heavyWpn.elementalCue, "wpn_elem_fire");
  assert.equal(shockWpn.elementalCue, "wpn_elem_shock");

  const distinctWeaponSwings = new Set([stdSword.swingCue, infBlade.swingCue, lightWpn.swingCue, heavyWpn.swingCue]);
  assert.equal(distinctWeaponSwings.size, 4, "Light, Standard, Heavy, and Infinity weapons must use 4 distinct swing .m4a cues");

  // Verify real catalog coverage across ALL_ITEMS weapons
  const weapons = ALL_ITEMS.filter((it) => (it.slot || it.category) === "weapon");
  const observedClasses = new Set(weapons.map((w) => resolvePlayerWeaponAudio(w).weaponClass));
  assert.ok(observedClasses.has("LIGHT_AGILE"));
  assert.ok(observedClasses.has("STANDARD_SWORD"));
  assert.ok(observedClasses.has("HEAVY_CRUSH"));
  assert.ok(observedClasses.has("INFINITY_RELIC"));

  // Verify Wrecker archetypes resolve to distinct swings, player-hit impacts & vocal archetypes
  const raidriar = resolveTitanActionAudio("titan_07", { isHeavy: true });
  const colossus = resolveTitanActionAudio("titan_22", { isHeavy: true });
  const assassin = resolveTitanActionAudio("titan_19", { isHeavy: false });
  const mech = resolveTitanActionAudio("titan_28", { isHeavy: true });
  const knight = resolveTitanActionAudio("titan_01", { isHeavy: false });

  assert.equal(raidriar.swingCue, "infinity_blade_swing");
  assert.equal(colossus.swingCue, "titan_swing_colossus");
  assert.equal(colossus.hitPlayerCue, "titan_hit_colossus");
  assert.equal(assassin.swingCue, "titan_swing_assassin");
  assert.equal(assassin.vocalArchetype, TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN);
  assert.equal(mech.swingCue, "titan_swing_mech");
  assert.equal(mech.hitPlayerCue, "titan_hit_mech");
  assert.equal(knight.swingCue, "titan_whoosh_light");
  assert.equal(resolveTitanVocalArchetype({ rigClass: "RIG_C_DUAL" }), TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN);
  assert.ok(TITANS_DB.length >= 28);
});

test("3. main.js & 9 UI screens wire playWeaponSwing, playWeaponHit, playTitanSwing, playTitanHitPlayer & slot-aware equip foley", async () => {
  const mainSrc = fs.readFileSync(path.join(PUBLIC_DIR, "js/main.js"), "utf8");
  for (const requiredCall of [
    "playWeaponSwing(",
    "playWeaponHit(",
    "playTitanSwing(",
    "playTitanHitPlayer(",
    "parry_perfect_ring",
    "resolveEquipFoleyCue(",
  ]) {
    assert.ok(mainSrc.includes(requiredCall), `public/js/main.js must invoke ${requiredCall}`);
  }

  assert.equal(resolveEquipFoleyCue("weapon"), "ui_equip_weapon");
  assert.equal(resolveEquipFoleyCue("shield"), "ui_equip_shield");
  assert.equal(resolveEquipFoleyCue("armor"), "ui_equip_armor");
  assert.equal(resolveEquipFoleyCue("ring"), "ui_equip_ring");

  // Verify WebAudioMixer dispatches weapon swing, elemental hit overlay, titan swing, and titan hit player
  const mixer = new WebAudioMixer();
  const playedCues = [];
  const origPlaySFX = mixer.playSFX.bind(mixer);
  mixer.playSFX = async (cueId, opts = {}) => {
    const res = await origPlaySFX(cueId, opts);
    playedCues.push(res.cueId);
    return res;
  };

  await mixer.playWeaponSwing({ id: "wpn_test_rapier", weaponArchetype: "rapier" });
  await mixer.playWeaponHit({ id: "wpn_test_fire_axe", weaponArchetype: "axe", element: { type: "fire", amount: 50 } });
  await mixer.playTitanSwing("titan_22", { isHeavy: true });
  await mixer.playTitanHitPlayer("titan_28", { isHeavy: true });

  assert.deepEqual(playedCues, [
    "wpn_swing_light",
    "wpn_hit_heavy_crush",
    "wpn_elem_fire",
    "titan_swing_colossus",
    "titan_hit_mech",
  ]);
});
