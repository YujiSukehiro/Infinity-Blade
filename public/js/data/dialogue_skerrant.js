/**
 * Ebbsworn - Screenplay, Cutscene Manifest & Klatt Voice Specs
 * Odalie Renn and the drowned speak plainly; the wreckers of the Stack speak Skerrant with
 * English lower-third subtitles. Scenes render in real time with Renn's equipped gear.
 */

import { MEDIA_REGISTRY, buildCutsceneSpecTable, getVoiceLineRows } from './media_registry.js';

export const VOICE_PROFILES = Object.freeze({
  HERO_PILOT: {
    id: 'HERO_PILOT',
    characterName: 'Odalie Renn, the Pilot',
    f0BaseHz: 122,
    f0RangeHz: [108, 142],
    speechRate: 1.0,
    breathiness: 0.08,
    helmResonanceHz: 1450,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'garrow_stone'
  },
  WREN_MATE: {
    id: 'WREN_MATE',
    characterName: 'Mate of the Patient Wren',
    f0BaseHz: 116,
    f0RangeHz: [102, 136],
    speechRate: 0.96,
    breathiness: 0.10,
    helmResonanceHz: 1380,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'throne_sanctuary'
  },
  KEEPER_VOICE: {
    id: 'KEEPER_VOICE',
    characterName: 'The Keeper of the False Light',
    f0BaseHz: 94,
    f0RangeHz: [82, 110],
    speechRate: 0.86,
    breathiness: 0.05,
    helmResonanceHz: 980,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'throne_sanctuary'
  },
  BRINER_VOICE: {
    id: 'BRINER_VOICE',
    characterName: 'The Briner',
    f0BaseHz: 74,
    f0RangeHz: [64, 88],
    speechRate: 0.84,
    breathiness: 0.06,
    helmResonanceHz: 860,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_throat_vault'
  },
  TALLYWIFE_VOICE: {
    id: 'TALLYWIFE_VOICE',
    characterName: 'Isaude Pell, the Tallywife',
    f0BaseHz: 104,
    f0RangeHz: [88, 128],
    speechRate: 1.00,
    breathiness: 0.14,
    helmResonanceHz: 1850,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_throat_vault'
  },
  WINDLASS_VOICE: {
    id: 'WINDLASS_VOICE',
    characterName: 'Hob Capstan, the Windlass',
    f0BaseHz: 58,
    f0RangeHz: [48, 72],
    speechRate: 0.82,
    breathiness: 0.12,
    helmResonanceHz: 620,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_throat_vault'
  },
  BELLMAN_VOICE: {
    id: 'BELLMAN_VOICE',
    characterName: 'Fathom Nine, the Bellman',
    f0BaseHz: 66,
    f0RangeHz: [55, 84],
    speechRate: 0.92,
    breathiness: 0.02,
    helmResonanceHz: 1120,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'root_vault_lab'
  },
  CANTOR_VOICE: {
    id: 'CANTOR_VOICE',
    characterName: 'Mistress Evenlode, the Cantor',
    f0BaseHz: 110,
    f0RangeHz: [96, 130],
    speechRate: 0.92,
    breathiness: 0.09,
    helmResonanceHz: 1320,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'root_vault_lab'
  },
  WRECKER_BARK: {
    id: 'WRECKER_BARK',
    characterName: 'Wrecker of the Stack',
    f0BaseHz: 86,
    f0RangeHz: [74, 102],
    speechRate: 0.92,
    breathiness: 0.10,
    helmResonanceHz: 1050,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'garrow_stone'
  }
});

/**
 * Vowel/Consonant -> 4-Formant Klatt Phoneme Target Compiler
 * Produces deterministic formant trajectories [F1, F2, F3, F4] + bandwidths + durationMs
 * so tools/audio_builders/build_skerrant_voices.py can synthesize every Skerrant phrase directly!
 */
const VOWEL_FORMANTS = Object.freeze({
  a: [730, 1090, 2440, 3400],
  e: [530, 1840, 2480, 3500],
  'é': [440, 2120, 2650, 3550],
  i: [290, 2290, 3010, 3600],
  o: [570, 840, 2410, 3350],
  u: [320, 870, 2240, 3300]
});

export function buildKlattSyllableCues(cantText, baseF0Hz = 110, speechRate = 1.0) {
  const cleaned = cantText
    .toLowerCase()
    .replace(/[^a-záéíóú\s-]/g, '')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  const cues = [];
  const totalWords = Math.max(1, words.length);

  words.forEach((word, wIdx) => {
    // Split into rough CV chunks around vowels
    const chunks = word.match(/[^aeioué]*[aeioué]+[^aeioué]*/g) || [word];
    chunks.forEach((chunk, cIdx) => {
      const vowelMatch = chunk.match(/[aeioué]/);
      const vChar = vowelMatch ? vowelMatch[0] : 'a';
      const formants = VOWEL_FORMANTS[vChar] || VOWEL_FORMANTS.a;
      const hasSibilant = /[szxch]/.test(chunk);
      const hasPlosive = /^[ptkbdgq]/.test(chunk);
      const isStressed = cIdx === 0 || chunk.includes('é');
      const declension = 1.04 - 0.12 * (wIdx / totalWords);
      const f0Hz = Math.round(baseF0Hz * declension * (isStressed ? 1.06 : 0.97));
      const durMs = Math.round(((isStressed ? 205 : 155) / speechRate));

      cues.push({
        token: chunk,
        durationMs: durMs,
        f0Hz,
        f1Hz: formants[0],
        f2Hz: formants[1],
        f3Hz: formants[2],
        f4Hz: formants[3],
        voiced: true,
        plosiveBurstMs: hasPlosive ? 18 : 0,
        fricativeMix: hasSibilant ? 0.32 : 0.04
      });
    });
    if (wIdx < words.length - 1) {
      cues.push({
        token: '_',
        durationMs: Math.round(65 / speechRate),
        f0Hz: baseF0Hz,
        f1Hz: 500,
        f2Hz: 1500,
        f3Hz: 2500,
        f4Hz: 3400,
        voiced: false,
        plosiveBurstMs: 0,
        fricativeMix: 0.0
      });
    }
  });
  return cues;
}

// Plain-English reading of lines that play without a lower-third (registry: `atmosphericEnglishScript`).
const ATMOSPHERIC_ENGLISH_SCRIPT = Object.freeze({ ...(MEDIA_REGISTRY.atmosphericEnglishScript || {}) });

// Speaker used for a registry voice line whose `speakerProfileId` is not one of VOICE_PROFILES.
const FALLBACK_VOICE_PROFILE = Object.freeze({ characterName: '', f0BaseHz: 110, speechRate: 1.0 });

function createVoiceLine(id, speakerProfileId, cantText, englishSubtitle, durationSec, row = null) {
  const profile = VOICE_PROFILES[speakerProfileId] || {
    ...FALLBACK_VOICE_PROFILE,
    characterName: String(row?.speakerName || speakerProfileId || ''),
  };
  const english = (englishSubtitle && englishSubtitle.trim()) || ATMOSPHERIC_ENGLISH_SCRIPT[id] || cantText;
  return Object.freeze({
    id,
    audioPath: row?.file || `assets/audio/vo/${id}.m4a`,
    speakerProfileId,
    speakerName: profile.characterName,
    english,
    cantText,
    englishSubtitle,
    durationSec,
    klattCues: buildKlattSyllableCues(cantText, profile.f0BaseHz, profile.speechRate)
  });
}


/**
 * Every spoken voice line (scenes 1-8 and the wrecker barks), built from `voiceLines` in
 * `assets/data/media_registry.json`. Each row there is `{ id, speakerProfileId, cantText, englishSubtitle,
 * durationSec, file }`; an empty `englishSubtitle` means the line plays without a lower-third.
 */
export const VOICE_LINES = Object.freeze(
  Object.fromEntries(
    getVoiceLineRows().map((row) => [
      row.id,
      createVoiceLine(row.id, row.speakerProfileId, row.cantText, row.englishSubtitle ?? '', row.durationSec, row),
    ])
  )
);

export const FOE_TAUNT_VOICE_IDS = Object.freeze([...(MEDIA_REGISTRY.foeTauntVoiceIds || [])]);

/**
 * Verified canonical clip names present in `public/assets/models/characters/forge_shared_clips.glb`
 * used for real-time 3D cutscene acting, weapon draws, throne staging, and boss reveals.
 */
export const VALID_CUTSCENE_SHARED_CLIPS = Object.freeze([
  'Walk_Exploration',
  'Idle_Combat',
  'Idle_Exploration',
  'idle_marshal_stand',
  'idle_relaxed',
  'Draw_Unsheathe',
  'Sheathe_Stow',
  'Equip_Weapon_Flourish',
  'Equip_Shield_Brace',
  'Equip_Helm_Check',
  'Intro_Taunt',
  'talk_emphatic',
  'talk_explain',
  'talk_nod_listen',
  'skill_sovereign_wrath',
  'Magic_Cast_Rune',
  'Keeper_Lens_Flurry',
  'Stepback_Retreat',
  'Dodge_Left',
  'Block_Idle',
  'Shield_Break_Stagger',
  'Dizzy_Stun_Open',
  'Stab_Thrust',
  'Combo_Finish_Heavy',
  'Attack_Shield_Bash',
  'Hit_React',
  'Death_Collapse',
  'Dual_Cross_Scissor',
  'Giant_Foot_Stomp',
  'Giant_Bear_Grab',
  'Mech_Turret_Spin'
]);

/**
 * Cutscene manifest. Every scene (beats with shot/reverse-shot camera rails `eyeFrom`, `eyeTo`, `lookAt`, `fov`
 * and `forge_shared_clips.glb` animations `heroAnim`, `foeAnim`) lives in `assets/data/media_registry.json`
 * under `cutscenes.<id>.spec`; this table is built from it at load, directed story scenes first.
 * `usesPlayerEquippedGear = true` on the post-prologue scenes makes them render Renn's active gear in real time.
 */
export const CUTSCENES = Object.freeze(buildCutsceneSpecTable());

/**
 * Computes the deterministic or seeded ebb title card:
 * - Ebb 1 ALWAYS shows "20 TIDES UNDER";
 * - Ebb >= 2 shows 18, 19, 20, or 21 TIDES UNDER;
 * - The first Spring Tide (-1) shows "SPRING TIDE RISING" ("SPRING TIDE 1").
 */
export function formatGenerationalCard(ebb = 1, rng = Math.random) {
  if (ebb < 0) {
    const years = ebb === -1 ? 20 : 18 + Math.floor(rng() * 4);
    return {
      yearsLater: years,
      ebb,
      headline: ebb === -1 ? 'SPRING TIDE RISING' : `${years} TIDES UNDER`,
      subheadline: `SPRING TIDE ${Math.abs(ebb)}`
    };
  }
  const years = ebb === 1 ? 20 : 18 + Math.floor(rng() * 4);
  return {
    yearsLater: years,
    ebb,
    headline: `${years} TIDES UNDER`,
    subheadline: `EBB ${ebb}`
  };
}

/**
 * Selects the appropriate Lantern pre-fight cutscene based on whether the Keeper
 * has already been slain in the current save (K >= 1) or player wields wpn_43.
 */
export function selectThroneConfrontationCutscene({ keeperKills = 0, equippedWeaponId = 'wpn_01' } = {}) {
  if (keeperKills >= 1 || equippedWeaponId === 'wpn_43') {
    return CUTSCENES.SCENE_04B_LANTERN_NEW_KEEPER;
  }
  return CUTSCENES.SCENE_04A_LANTERN_FIRST;
}

export const VOICE_LINES_CATALOG = Object.freeze({
  schemaVersion: '1.1.0',
  defaultSpokenLanguage: 'en',
  language: 'English voiceover; Skerrant cant for the wreckers of the Stack',
  canonicalOath: {
    skerrant: 'Two hundred and twelve. Start again.',
    english: 'Two hundred and twelve. Start again.',
    voiceLineId: 'vo_03_renn_two_hundred_twelve'
  },
  voiceProfiles: VOICE_PROFILES,
  voiceLines: VOICE_LINES,
  cutscenes: CUTSCENES
});
