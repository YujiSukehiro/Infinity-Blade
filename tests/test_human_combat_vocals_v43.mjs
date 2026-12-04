import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  ARCHETYPE_CUE_POOLS,
  COMBAT_VOCALS_CATALOG,
  COMBAT_VOCAL_COOLDOWNS,
  COMBAT_VOCAL_EVENTS,
  CombatVocalDirector,
  HERO_CUE_POOLS,
  FOE_VOCAL_ARCHETYPES,
  getCombatVocalPreloadCueIds,
  resolveAnimationVocalEvent,
  resolveFoeVocalArchetype,
} from "../public/js/audio/combat_vocals.js";
import { resolveCharacterVocalProfile } from "../public/js/audio/character_audio_profiles.js";
import { GAME_SFX_MANIFEST, WebAudioMixer } from "../public/js/audio/webaudio_mixer.js";
import { MEDIA_COUNTS } from './helpers/media_counts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const SFX_DIR = path.join(ROOT_DIR, "public/assets/audio/sfx");

test("1. All 44 human combat & animation vocal .m4a cues exist on disk with natural pitchVar <= 0.035", () => {
  const catalogIds = Object.keys(COMBAT_VOCALS_CATALOG);
  assert.equal(catalogIds.length, 44, "Expected 44 total vox_* cues (31 upgraded + 13 new animation vocals)");
  assert.equal(Object.keys(GAME_SFX_MANIFEST).length, MEDIA_COUNTS.sfx, "Expected 112 total SFX cues in GAME_SFX_MANIFEST");

  const requiredNewCues = [
    "vox_hero_atk_03",
    "vox_hero_heavy_01",
    "vox_hero_riposte_01",
    "vox_hero_dodge_01",
    "vox_hero_dodge_02",
    "vox_hero_stagger_01",
    "vox_keeper_heavy_01",
    "vox_knight_stagger_01",
    "vox_brute_atk_01",
    "vox_brute_atk_02",
    "vox_brute_hit_01",
    "vox_assassin_atk_02",
    "vox_assassin_hit_02",
  ];
  for (const cid of requiredNewCues) {
    assert.ok(COMBAT_VOCALS_CATALOG[cid], `Missing new vocal cue in catalog: ${cid}`);
  }

  for (const spec of Object.values(COMBAT_VOCALS_CATALOG)) {
    assert.ok(
      spec.pitchVar >= 0 && spec.pitchVar <= 0.035,
      `${spec.id} pitchVar=${spec.pitchVar} exceeds natural formant limit 0.035`
    );
    assert.ok(GAME_SFX_MANIFEST[spec.id], `${spec.id} missing from GAME_SFX_MANIFEST`);
    const absPath = path.join(SFX_DIR, `${spec.id}.m4a`);
    assert.ok(fs.existsSync(absPath), `Missing .m4a on disk: ${spec.id}.m4a`);
    assert.ok(fs.statSync(absPath).size >= 4000, `${spec.id}.m4a unexpectedly small`);
  }

  for (const [arch, pool] of Object.entries(ARCHETYPE_CUE_POOLS)) {
    assert.ok(
      pool.pitchBase >= 0.96 && pool.pitchBase <= 1.03,
      `Archetype ${arch} pitchBase=${pool.pitchBase} warps vocal formants outside [0.96, 1.03]`
    );
    for (const key of ["taunt", "attack", "heavyAttack", "hit", "stagger"]) {
      assert.ok(Array.isArray(pool[key]) && pool[key].length >= 2, `${arch}.${key} must have >= 2 round-robin takes`);
      for (const id of pool[key]) {
        assert.ok(COMBAT_VOCALS_CATALOG[id], `Unknown cue ${id} in ${arch}.${key}`);
      }
    }
  }
});

test("2. CombatVocalDirector round-robin variety, dodge breath separation, riposte/finisher urgency & anti-spam cooldowns", () => {
  const dir = new CombatVocalDirector();

  // Renn 3-way attack round-robin never repeats back-to-back
  const atkPicks = [];
  for (let i = 0; i < 6; i++) {
    const res = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_ATTACK, { nowSec: i * 1.5 });
    assert.equal(res.skipped, false);
    if (atkPicks.length > 0) {
      assert.notEqual(res.cueId, atkPicks[atkPicks.length - 1], "Back-to-back Renn attack grunts must not repeat");
    }
    atkPicks.push(res.cueId);
  }
  assert.equal(new Set(atkPicks).size, 3, "Renn light attack pool must cycle across all 3 takes");

  // Sharp dodge breath has an independent cooldown from sword swing grunts
  const swingAt10 = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_ATTACK, { nowSec: 10.0 });
  const dodgeAt10_1 = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_DODGE, { nowSec: 10.15 });
  const dodgeSpam = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_DODGE, { nowSec: 10.35 });
  const dodgeAt11 = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_DODGE, { nowSec: 11.0 });
  assert.equal(swingAt10.skipped, false);
  assert.equal(dodgeAt10_1.skipped, false, "Dodge breath must not be blocked by recent attack grunt");
  assert.ok(HERO_CUE_POOLS.dodge.includes(dodgeAt10_1.cueId));
  assert.equal(dodgeSpam.skipped, true, "Rapid dodge spam within heroDodgeSec must be throttled");
  assert.equal(dodgeAt11.skipped, false);
  assert.notEqual(dodgeAt11.cueId, dodgeAt10_1.cueId, "Dodge breath must alternate round-robin takes");

  // Urgent Riposte / Finisher / Stagger cuts through standard 0.92s swing cooldown after >= 0.30s
  const lightBeforeRiposte = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_ATTACK, { nowSec: 20.0 });
  const riposteShout = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_RIPOSTE, { nowSec: 20.42 });
  const finisherCry = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_FINISHER, { nowSec: 21.0 });
  const staggerGasp = dir.selectCue(COMBAT_VOCAL_EVENTS.HERO_STAGGER, { nowSec: 21.5 });
  assert.equal(lightBeforeRiposte.skipped, false);
  assert.equal(riposteShout.skipped, false);
  assert.equal(riposteShout.cueId, "vox_hero_riposte_01");
  assert.equal(finisherCry.skipped, false);
  assert.ok(HERO_CUE_POOLS.finisher.includes(finisherCry.cueId));
  assert.equal(staggerGasp.skipped, false);
  assert.equal(staggerGasp.cueId, "vox_hero_stagger_01");

  // All 6 Wrecker archetypes resolve dedicated cues
  for (const [spec, expectedArch] of [
    [{ foeId: "foe_07" }, FOE_VOCAL_ARCHETYPES.KEEPER],
    [{ foeId: "foe_01" }, FOE_VOCAL_ARCHETYPES.LAMP_COURT_KNIGHT],
    [{ foeId: "foe_10" }, FOE_VOCAL_ARCHETYPES.COLOSSUS_BRUTE],
    [{ foeId: "foe_19" }, FOE_VOCAL_ARCHETYPES.FERAL_ASSASSIN],
    [{ foeId: "foe_22" }, FOE_VOCAL_ARCHETYPES.MONSTER],
    [{ foeId: "foe_28" }, FOE_VOCAL_ARCHETYPES.EXO_MECH],
  ]) {
    assert.equal(resolveFoeVocalArchetype(spec), expectedArch);
    const prof = resolveCharacterVocalProfile(spec);
    assert.equal(prof.archetype, expectedArch);
    assert.ok(prof.maxPitchVar <= 0.035);
    const preload = getCombatVocalPreloadCueIds(spec);
    assert.ok(preload.includes("vox_hero_dodge_01"));
    assert.ok(preload.includes("vox_hero_heavy_01"));
  }
});

test("3. Animation clip mapping & WebAudioMixer live combat dodge/riposte/finisher/stagger vocal promotion", async () => {
  assert.equal(resolveAnimationVocalEvent("Dodge_Left", { isPlayer: true }), COMBAT_VOCAL_EVENTS.HERO_DODGE);
  assert.equal(resolveAnimationVocalEvent("Combo_Finish_Ultra", { isPlayer: true }), COMBAT_VOCAL_EVENTS.HERO_FINISHER);
  assert.equal(resolveAnimationVocalEvent("Slash_UL2DR", { isPlayer: true }), COMBAT_VOCAL_EVENTS.HERO_ATTACK);
  assert.equal(resolveAnimationVocalEvent("Slash_R2L", { isPlayer: false }), COMBAT_VOCAL_EVENTS.FOE_ATTACK);
  assert.equal(resolveAnimationVocalEvent("Keeper_Helio_Tempest", { isPlayer: false }), COMBAT_VOCAL_EVENTS.FOE_HEAVY_ATTACK);
  assert.equal(resolveAnimationVocalEvent("Dizzy_Stun_Open", { isPlayer: false }), COMBAT_VOCAL_EVENTS.FOE_STAGGER);
  assert.equal(resolveAnimationVocalEvent("Hit_React_Heavy", { isPlayer: true }), COMBAT_VOCAL_EVENTS.HERO_STAGGER);

  const mixer = new WebAudioMixer();
  mixer.setCombatMixState(true);

  // 1) Dodge SFX in combat automatically triggers sharp dodge breath vocal
  await mixer.playSFX("dodge_evade");
  assert.equal(mixer.lastCombatVocal?.eventType, COMBAT_VOCAL_EVENTS.HERO_DODGE);
  assert.ok(HERO_CUE_POOLS.dodge.includes(mixer.lastCombatVocal?.cueId));
  assert.ok(mixer.lastCombatVocal.rate >= 0.92 && mixer.lastCombatVocal.rate <= 1.08);

  // 2) Perfect parry ring followed by HERO_HEAVY_ATTACK promotes to HERO_RIPOSTE
  mixer.resetCombatVocals();
  await mixer.playSFX("parry_perfect_ring");
  const ripRes = await mixer.playCombatVocal(COMBAT_VOCAL_EVENTS.HERO_HEAVY_ATTACK);
  assert.equal(ripRes.eventType, COMBAT_VOCAL_EVENTS.HERO_RIPOSTE);
  assert.equal(ripRes.cueId, "vox_hero_riposte_01");

  // 3) Finisher hit banner followed by HERO_HEAVY_ATTACK promotes to HERO_FINISHER
  mixer.resetCombatVocals();
  await mixer.playSFX("hit_ultra");
  const finRes = await mixer.playCombatVocal(COMBAT_VOCAL_EVENTS.HERO_HEAVY_ATTACK);
  assert.equal(finRes.eventType, COMBAT_VOCAL_EVENTS.HERO_FINISHER);
  assert.ok(HERO_CUE_POOLS.finisher.includes(finRes.cueId));

  // 4) Direct playAnimationVocal helper works for both Renn and Wreckers
  mixer.resetCombatVocals();
  const animRes = await mixer.playAnimationVocal("Keeper_Helio_Tempest", {
    isPlayer: false,
    foeId: "foe_07",
  });
  assert.equal(animRes.eventType, COMBAT_VOCAL_EVENTS.FOE_HEAVY_ATTACK);
  assert.equal(animRes.archetype, FOE_VOCAL_ARCHETYPES.KEEPER);
  assert.equal(animRes.cueId, "vox_keeper_heavy_01");
});

test("4. Forge source code enforces zero synthetic oscillators, zero tanh, and pure linear peak normalization", () => {
  const forgeSrc = fs.readFileSync(
    path.join(ROOT_DIR, "tools/forge_audio/forge_c42_human_combat_vocals.py"),
    "utf8"
  );
  assert.ok(!forgeSrc.includes("np.sin("), "Must contain zero np.sin synthetic oscillators");
  assert.ok(!forgeSrc.includes("np.tanh("), "Must contain zero np.tanh distortion exciters");
  assert.ok(forgeSrc.includes("encode_pure_peak_normalized_m4a"), "Must use pure linear peak normalization");

  const dryOut = execFileSync("python3", [path.join(ROOT_DIR, "tools/forge_audio/forge_c42_human_combat_vocals.py"), "--dry-run"], {
    cwd: ROOT_DIR,
    encoding: "utf8",
  });
  assert.match(dryOut, /44 unique vox_\* cues validated/);
});
