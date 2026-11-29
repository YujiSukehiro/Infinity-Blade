/**
 * Infinity Blade (2010, v1.0-v1.4) - Complete Pangean Screenplay, Cutscene Manifest & Klatt Voice Specs
 * Every character in IB1 speaks Pangean aloud with crisp English lower-third subtitles,
 * rendered in real time wearing Siris's currently equipped Sword, Shield, Helmet, and Armor.
 */

export const VOICE_PROFILES = Object.freeze({
  SIRIS_DESCENDANT: {
    id: 'SIRIS_DESCENDANT',
    characterName: 'Siris / The Sacrifice',
    f0BaseHz: 122,
    f0RangeHz: [108, 142],
    speechRate: 1.0,
    breathiness: 0.08,
    helmResonanceHz: 1450,
    helmResonanceGainDb: 3.5,
    ringModHz: 0,
    reverbPreset: 'citadel_stone'
  },
  PROLOGUE_ANCESTOR: {
    id: 'PROLOGUE_ANCESTOR',
    characterName: 'The First Sacrifice (20 Years Earlier)',
    f0BaseHz: 116,
    f0RangeHz: [102, 136],
    speechRate: 0.96,
    breathiness: 0.10,
    helmResonanceHz: 1380,
    helmResonanceGainDb: 4.0,
    ringModHz: 0,
    reverbPreset: 'throne_sanctuary'
  },
  RAIDRIAR_GOD_KING: {
    id: 'RAIDRIAR_GOD_KING',
    characterName: 'Raidriar, The God King',
    f0BaseHz: 94,
    f0RangeHz: [82, 110],
    speechRate: 0.86,
    breathiness: 0.05,
    helmResonanceHz: 980,
    helmResonanceGainDb: 5.5,
    ringModHz: 44,
    reverbPreset: 'throne_sanctuary'
  },
  EALOSEUM_KING: {
    id: 'EALOSEUM_KING',
    characterName: 'Ealoseum, Imprisoned Deathless King',
    f0BaseHz: 74,
    f0RangeHz: [64, 88],
    speechRate: 0.84,
    breathiness: 0.06,
    helmResonanceHz: 860,
    helmResonanceGainDb: 6.0,
    ringModHz: 37,
    reverbPreset: 'dungeon_soul_cell'
  },
  KUERO_KING: {
    id: 'KUERO_KING',
    characterName: 'Kuero, Silent Blade of Lantimor',
    f0BaseHz: 104,
    f0RangeHz: [88, 128],
    speechRate: 1.08,
    breathiness: 0.34,
    helmResonanceHz: 1850,
    helmResonanceGainDb: 2.5,
    ringModHz: 52,
    reverbPreset: 'dungeon_soul_cell'
  },
  GORTOEL_GIANT: {
    id: 'GORTOEL_GIANT',
    characterName: 'Gortoel, Feral Deathless Giant',
    f0BaseHz: 58,
    f0RangeHz: [48, 72],
    speechRate: 0.72,
    breathiness: 0.25,
    helmResonanceHz: 620,
    helmResonanceGainDb: 4.5,
    ringModHz: 29,
    reverbPreset: 'dungeon_soul_cell'
  },
  ZERO_MECH_SYNTH: {
    id: 'ZERO_MECH_SYNTH',
    characterName: 'Zero Mech Tactical Chassis',
    f0BaseHz: 66,
    f0RangeHz: [55, 84],
    speechRate: 0.90,
    breathiness: 0.02,
    helmResonanceHz: 1120,
    helmResonanceGainDb: 8.0,
    ringModHz: 88,
    reverbPreset: 'rebirth_lab'
  },
  ARCHARIN_BLOOD_SLAVE: {
    id: 'ARCHARIN_BLOOD_SLAVE',
    characterName: 'Archarin, The Blood Slave',
    f0BaseHz: 110,
    f0RangeHz: [96, 130],
    speechRate: 0.92,
    breathiness: 0.09,
    helmResonanceHz: 1320,
    helmResonanceGainDb: 4.2,
    ringModHz: 0,
    reverbPreset: 'rebirth_lab'
  },
  TITAN_KNIGHT_TAUNT: {
    id: 'TITAN_KNIGHT_TAUNT',
    characterName: 'Citadel Titan Sentinel',
    f0BaseHz: 86,
    f0RangeHz: [74, 102],
    speechRate: 0.92,
    breathiness: 0.14,
    helmResonanceHz: 1050,
    helmResonanceGainDb: 5.0,
    ringModHz: 32,
    reverbPreset: 'citadel_stone'
  }
});

/**
 * Vowel/Consonant -> 4-Formant Klatt Phoneme Target Compiler
 * Produces deterministic formant trajectories [F1, F2, F3, F4] + bandwidths + durationMs
 * so tools/audio_builders/build_pangean_voices.py can synthesize every Pangean phrase directly!
 */
const VOWEL_FORMANTS = Object.freeze({
  a: [730, 1090, 2440, 3400],
  e: [530, 1840, 2480, 3500],
  'é': [440, 2120, 2650, 3550],
  i: [290, 2290, 3010, 3600],
  o: [570, 840, 2410, 3350],
  u: [320, 870, 2240, 3300]
});

export function buildKlattSyllableCues(pangeanText, baseF0Hz = 110, speechRate = 1.0) {
  const cleaned = pangeanText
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

function createVoiceLine(id, speakerProfileId, pangeanText, englishSubtitle, durationSec) {
  const profile = VOICE_PROFILES[speakerProfileId];
  return Object.freeze({
    id,
    audioPath: `assets/audio/vo/${id}.m4a`,
    speakerProfileId,
    speakerName: profile.characterName,
    pangeanText,
    englishSubtitle,
    durationSec,
    klattCues: buildKlattSyllableCues(pangeanText, profile.f0BaseHz, profile.speechRate)
  });
}

/**
 * All 28 Canonical Spoken Pangean Voice Lines across Scenes 1-8 & Titan Pre-Battle Taunts
 */
export const VOICE_LINES = Object.freeze({
  // Scene 1: Opening Prologue ("The Sacrifice" - 20 Years Earlier)
  vo_01_prologue_challenge: createVoiceLine(
    'vo_01_prologue_challenge',
    'PROLOGUE_ANCESTOR',
    'Dei Rex! Tua tirania finire hodie!',
    '', // Original v1.0 opening challenge is un-subtitled atmospheric Pangean
    2.6
  ),
  vo_02_prologue_sacrifice_whisper: createVoiceLine(
    'vo_02_prologue_sacrifice_whisper',
    'RAIDRIAR_GOD_KING',
    'Sacra... nondum...',
    '', // Raidriar's cold whisper over the fallen ancestor before "20 Years Later"
    2.1
  ),

  // Scene 2: Iconic Generational Cliffside Vow ("Padre, vego vonzé")
  vo_03_cliff_avenge_vow: createVoiceLine(
    'vo_03_cliff_avenge_vow',
    'SIRIS_DESCENDANT',
    'Padre, vego vonzé.',
    'Father, I will avenge you.',
    2.4
  ),

  // Scene 3: Humanoid Castle Titan Pre-Fight Taunts
  vo_04_titan_taunt_lamb: createVoiceLine(
    'vo_04_titan_taunt_lamb',
    'TITAN_KNIGHT_TAUNT',
    'Alia viktima pro Domino!',
    'Another lamb for the Master!',
    2.2
  ),
  vo_05_titan_taunt_stones: createVoiceLine(
    'vo_05_titan_taunt_stones',
    'TITAN_KNIGHT_TAUNT',
    'Tua sanguis lavare haec petra.',
    'Your blood will stain these stones.',
    2.5
  ),
  vo_06_titan_taunt_mortal: createVoiceLine(
    'vo_06_titan_taunt_mortal',
    'TITAN_KNIGHT_TAUNT',
    'Nulla mortalis transire!',
    'No mortal passes here!',
    2.0
  ),
  vo_07_titan_taunt_die: createVoiceLine(
    'vo_07_titan_taunt_die',
    'TITAN_KNIGHT_TAUNT',
    'Veni, parvus eques — morire!',
    'Come then, little knight — die!',
    2.3
  ),

  // Scene 4A: Throne Room Confrontation (First God King Kill Run, K == 0)
  vo_08_raidriar_cycle: createVoiceLine(
    'vo_08_raidriar_cycle',
    'RAIDRIAR_GOD_KING',
    'Ita... circulus manet. Sanguis crevit, sed mortalis es.',
    'So, the cycle continues. Your bloodline has grown strong... yet you remain mortal.',
    4.4
  ),
  vo_09_siris_reign_ends: createVoiceLine(
    'vo_09_siris_reign_ends',
    'SIRIS_DESCENDANT',
    'Hodie tua vita finire, Dei Rex!',
    'Today your reign ends, God King!',
    2.4
  ),
  vo_10_raidriar_kill_a_god: createVoiceLine(
    'vo_10_raidriar_kill_a_god',
    'RAIDRIAR_GOD_KING',
    'Non est tibi occidere deum. Veni!',
    'It is not for one such as you to kill a god. Come!',
    3.2
  ),

  // Scene 4B: Throne Room Return Confrontation (Raidriar Reborn, K >= 1)
  vo_11_siris_how_killed_you: createVoiceLine(
    'vo_11_siris_how_killed_you',
    'SIRIS_DESCENDANT',
    'Quomodo?! Te occidi!',
    'How?! I killed you with my own hands!',
    2.3
  ),
  vo_12_raidriar_death_cannot_hold: createVoiceLine(
    'vo_12_raidriar_death_cannot_hold',
    'RAIDRIAR_GOD_KING',
    'Stulto mortalis. Ego sum Inmortis! Redde mihi Gladiam meam!',
    'Foolish mortal. Death cannot hold me! Now return what belongs to me!',
    4.3
  ),

  // Scene 4C: Player Defeated by Raidriar in Throne Room
  vo_13_raidriar_ancestors_end: createVoiceLine(
    'vo_13_raidriar_ancestors_end',
    'RAIDRIAR_GOD_KING',
    'Idem finis... sicut patres tui. Proxima generatio fortasse...',
    'The same end as your ancestors before you. Perhaps the next generation will prove worthy...',
    4.6
  ),

  // Scene 5: Mid-Fight "Join Me" Disarm Choice (<= 33% God King HP) & Ending A ("Not In Kansas")
  vo_14_raidriar_join_me_offer: createVoiceLine(
    'vo_14_raidriar_join_me_offer',
    'RAIDRIAR_GOD_KING',
    'Mane! Virtutem tuam probasti. Junge me — servi mihi!',
    'Wait! You have proven your worth. Join me — serve at my side!',
    3.8
  ),
  vo_15_raidriar_ending_a_champion: createVoiceLine(
    'vo_15_raidriar_ending_a_champion',
    'RAIDRIAR_GOD_KING',
    'Olim mortalis fui, sicut tu. Sed sunt hostes extra... multo pejores quam ego. Ad pugnandum eos, mihi opus est campione forti.',
    'I was once a mortal, much like you. But there are things out there... worse than me. To fight them, I need a strong champion by my side.',
    6.8
  ),
  vo_16_siris_refuse_join: createVoiceLine(
    'vo_16_siris_refuse_join',
    'SIRIS_DESCENDANT',
    'Numquam! Pro patre meo!',
    'Never! I will only see you dead!',
    2.2
  ),
  vo_17_raidriar_then_die: createVoiceLine(
    'vo_17_raidriar_then_die',
    'RAIDRIAR_GOD_KING',
    'Ergo morire sicut ceteri!',
    'Then die like all the rest!',
    2.3
  ),

  // Scene 6: Slaying the God King & Ending B ("Now Stay Down!")
  vo_18_raidriar_victor_spoils: createVoiceLine(
    'vo_18_raidriar_victor_spoils',
    'RAIDRIAR_GOD_KING',
    'Victori spolia... Nos iterum videbimus...',
    'To the victor go the spoils. We will meet again.',
    3.6
  ),

  // Scene 7: Dungeon Soul Cells (Kuero, Gortoel, and Verbatim Ealoseum Dialogue)
  vo_19_kuero_warcry: createVoiceLine(
    'vo_19_kuero_warcry',
    'KUERO_KING',
    'Libertas... per sanguinem!',
    '', // Kuero's rasping Pangean battle hiss (no conversational subtitle)
    1.9
  ),
  vo_20_gortoel_roar: createVoiceLine(
    'vo_20_gortoel_roar',
    'GORTOEL_GIANT',
    'Groaaargh mor-talis!',
    '', // Gortoel's feral giant roar
    2.1
  ),
  vo_21_ealoseum_found_a_way: createVoiceLine(
    'vo_21_ealoseum_found_a_way',
    'EALOSEUM_KING',
    'Ille viam invenit, nonne?',
    "He's found a way, hasn't he?",
    2.5
  ),
  vo_22_siris_who_imprisoned: createVoiceLine(
    'vo_22_siris_who_imprisoned',
    'SIRIS_DESCENDANT',
    'Quis es tu? Cur hic clausus es?',
    'Who are you? Why are you imprisoned here?',
    2.6
  ),
  vo_23_ealoseum_puppet_truly_die: createVoiceLine(
    'vo_23_ealoseum_puppet_truly_die',
    'EALOSEUM_KING',
    'Gladia quam tenes — scisne quid significet? Quid possit? Non... video te tantum pupam esse. Veni igitur — tempus est uni nostrum vere morire.',
    "The blade you hold - do you know what it means? What it's capable of? No - I see you are merely a puppet. Come then — it is time for one of us to truly die.",
    7.4
  ),

  // Scene 8: The Rebirth Chamber - Zero Mech & Verbatim Archarin Twist Monologue
  vo_24_zeromech_engage: createVoiceLine(
    'vo_24_zeromech_engage',
    'ZERO_MECH_SYNTH',
    'Systema Zero activum. Exterminare.',
    '', // Synthesized robotic servo activation tone
    2.2
  ),
  vo_25_archarin_bloodline_strong: createVoiceLine(
    'vo_25_archarin_bloodline_strong',
    'ARCHARIN_BLOOD_SLAVE',
    'Heh — sanguis vere fortis crevit. Admirabilis es.',
    'Heh - the bloodline has indeed grown strong. You are most impressive.',
    3.8
  ),
  vo_26_siris_wha_who: createVoiceLine(
    'vo_26_siris_wha_who',
    'SIRIS_DESCENDANT',
    'Quid... Quis es tu?',
    'Wha... Who are you?',
    1.8
  ),
  vo_27_archarin_our_kin_served: createVoiceLine(
    'vo_27_archarin_our_kin_served',
    'ARCHARIN_BLOOD_SLAVE',
    'Nostra stirps Domino bene servivit. Gladiam temperavimus, et potestatem ejus probavimus occidendo Inmortes hic clausos.',
    'Our kin have served the God King well. We have tempered the Blade, and proven its power by killing the Deathless imprisoned here.',
    6.4
  ),
  vo_28_siris_who_are_you_shout: createVoiceLine(
    'vo_28_siris_who_are_you_shout',
    'SIRIS_DESCENDANT',
    'QUIS ES TU!',
    'WHO ARE YOU!',
    1.5
  ),
  vo_29_archarin_chose_to_serve: createVoiceLine(
    'vo_29_archarin_chose_to_serve',
    'ARCHARIN_BLOOD_SLAVE',
    'Electus fui. Optio data est. Elegi servire — gustare inmortalitatem, aperire potestatem gladiae et reddere Domino nostro.',
    'I was... chosen. Offered a choice. I chose to serve - to taste immortality, to unlock the power of the sword and return it to our Master.',
    6.9
  ),
  vo_30_siris_god_king_dead: createVoiceLine(
    'vo_30_siris_god_king_dead',
    'SIRIS_DESCENDANT',
    'Dei Rex mortuus est — occisus hac ipsa gladia!',
    'The God King is dead - killed by this very blade!',
    2.9
  ),
  vo_31_archarin_blind_fool: createVoiceLine(
    'vo_31_archarin_blind_fool',
    'ARCHARIN_BLOOD_SLAVE',
    'Hmph. Stultus es, caecus veritati mundi circum te.',
    'Hmph. You are a fool, blind to the truth of the world around you.',
    3.9
  ),
  vo_32_archarin_master_avenge: createVoiceLine(
    'vo_32_archarin_master_avenge',
    'ARCHARIN_BLOOD_SLAVE',
    'Dominus meus... me vindicabit... Ille jam renatus est...',
    'My Master... will avenge me... He lives even now...',
    3.6
  ),
  vo_33_siris_ill_be_waiting: createVoiceLine(
    'vo_33_siris_ill_be_waiting',
    'SIRIS_DESCENDANT',
    'Dic illi... ego exspectabo.',
    "Tell him I'll be waiting.",
    2.3
  )
});

export const TITAN_TAUNT_VOICE_IDS = Object.freeze([
  'vo_04_titan_taunt_lamb',
  'vo_05_titan_taunt_stones',
  'vo_06_titan_taunt_mortal',
  'vo_07_titan_taunt_die'
]);

/**
 * Complete Real-Time In-Armor Cutscene Manifest (Scenes 1-8 + Variants)
 * Note: usesPlayerEquippedGear = true on all post-prologue scenes so cutscenes
 * always render Siris's exact active Sword, Shield, Helmet, and Armor in real time!
 */
export const CUTSCENES = Object.freeze({
  SCENE_01_PROLOGUE_INTRO: {
    id: 'SCENE_01_PROLOGUE_INTRO',
    nodeId: 'NODE_00',
    titleCard: 'THE DARK CITADEL',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false, // Uses Prologue Ancestor preset gear
    skippable: true,
    beats: [
      { kind: 'camera_crane', durationSec: 2.8, from: [0, 6.5, 13.0], to: [0, 1.8, 3.2], lookAt: [0, 2.2, -8.5] },
      { kind: 'dialogue', voiceLineId: 'vo_01_prologue_challenge', anim: 'Ancestor_PointSwordChallenge' },
      { kind: 'gesture', actor: 'titan_07', anim: 'Raidriar_TwoFingerBeckon', durationSec: 1.4 }
    ]
  },

  SCENE_01_EXECUTION: {
    id: 'SCENE_01_EXECUTION',
    nodeId: 'NODE_00',
    titleCard: null,
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false,
    skippable: true,
    beats: [
      { kind: 'action', anim: 'Ancestor_ChargeThrone_DisarmedByRaidriar', durationSec: 2.4 },
      { kind: 'action', anim: 'Raidriar_ImpaleWithInfinityBlade', vfx: 'ib_rings_flare_cyan', durationSec: 2.2 },
      { kind: 'dialogue', voiceLineId: 'vo_02_prologue_sacrifice_whisper', anim: 'Raidriar_WhisperAndRelease' },
      { kind: 'fade_black', durationSec: 1.0 }
    ]
  },

  SCENE_02_BLOODLINE_VOW: {
    id: 'SCENE_02_BLOODLINE_VOW',
    nodeId: 'NODE_01',
    titleCardTemplate: '{YEARS} YEARS LATER\nBLOODLINE {BLOODLINE}',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'camera_orbit', durationSec: 2.2, from: [-2.4, 1.4, 15.8], to: [-0.8, 1.65, 14.2], lookAt: [0, 1.6, 13.0] },
      { kind: 'action', anim: 'Siris_DonEquippedHelmetAndDrawSword', durationSec: 1.8 },
      { kind: 'dialogue', voiceLineId: 'vo_03_cliff_avenge_vow', anim: 'Siris_RaiseSwordToCitadel' }
    ]
  },

  SCENE_03_PLAYER_DEATH_MIDCASTLE: {
    id: 'SCENE_03_PLAYER_DEATH_MIDCASTLE',
    nodeId: null,
    titleCard: null,
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'action', anim: 'Siris_DropToKnees_TitanExecutionSilhouette', durationSec: 2.6 },
      { kind: 'fade_black', durationSec: 0.9 }
    ]
  },

  SCENE_04A_THRONE_CONFRONTATION_FIRST: {
    id: 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'dialogue', voiceLineId: 'vo_08_raidriar_cycle', anim: 'Raidriar_RiseFromThrone' },
      { kind: 'dialogue', voiceLineId: 'vo_09_siris_reign_ends', anim: 'Siris_GuardReady' },
      { kind: 'dialogue', voiceLineId: 'vo_10_raidriar_kill_a_god', anim: 'Raidriar_DescendStepsReadyBlade' }
    ]
  },

  SCENE_04B_THRONE_CONFRONTATION_REBORN: {
    id: 'SCENE_04B_THRONE_CONFRONTATION_REBORN',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'dialogue', voiceLineId: 'vo_11_siris_how_killed_you', anim: 'Siris_RecoilShocked' },
      { kind: 'dialogue', voiceLineId: 'vo_12_raidriar_death_cannot_hold', anim: 'Raidriar_ColdLaughReadyBlade' }
    ]
  },

  SCENE_04C_THRONE_PLAYER_DEFEAT: {
    id: 'SCENE_04C_THRONE_PLAYER_DEFEAT',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'action', anim: 'Raidriar_ImpaleSirisWithInfinityBlade', durationSec: 2.3 },
      { kind: 'dialogue', voiceLineId: 'vo_13_raidriar_ancestors_end', anim: 'Raidriar_StandOverFallenSiris' },
      { kind: 'fade_black', durationSec: 1.0 }
    ]
  },

  SCENE_05_JOIN_ME_DISARM_PROMPT: {
    id: 'SCENE_05_JOIN_ME_DISARM_PROMPT',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false, // Contains mandatory diegetic 3D tap choice!
    beats: [
      { kind: 'action', anim: 'Raidriar_ClashDisarmKnockSwordAcrossFloor', durationSec: 2.0 },
      { kind: 'dialogue', voiceLineId: 'vo_14_raidriar_join_me_offer', anim: 'Raidriar_ExtendLeftHand' },
      {
        kind: 'diegetic_3d_choice',
        choices: [
          { id: 'CHOICE_JOIN_RAIDRIAR', targetActor: 'titan_07', worldAnchor: [0.0, 1.55, -2.8], outcome: 'ENDING_A' },
          { id: 'CHOICE_RECLAIM_SWORD', targetActor: 'fallen_player_sword', worldAnchor: [0.65, 0.12, 0.45], outcome: 'REFUSE_PHASE_2' }
        ]
      }
    ]
  },

  SCENE_05A_ENDING_A_COMPLIANCE: {
    id: 'SCENE_05A_ENDING_A_COMPLIANCE',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_not_in_kansas',
    beats: [
      { kind: 'action', anim: 'Siris_WalkToThroneAndKneel', durationSec: 2.8 },
      { kind: 'dialogue', voiceLineId: 'vo_15_raidriar_ending_a_champion', anim: 'Raidriar_ShoulderClaspAndHologram' },
      { kind: 'roll_credits', endingCode: 'ENDING_A' }
    ]
  },

  SCENE_05B_REFUSE_JOIN_PHASE_2: {
    id: 'SCENE_05B_REFUSE_JOIN_PHASE_2',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false,
    beats: [
      { kind: 'action', anim: 'Siris_DiveRollAndSnatchSword', durationSec: 1.3 },
      { kind: 'dialogue', voiceLineId: 'vo_16_siris_refuse_join', anim: 'Siris_SnapShieldGuard' },
      { kind: 'dialogue', voiceLineId: 'vo_17_raidriar_then_die', anim: 'Raidriar_FuryEnrageRoar' }
    ]
  },

  SCENE_06_ENDING_B_USURPER: {
    id: 'SCENE_06_ENDING_B_USURPER',
    nodeId: 'NODE_11',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_now_stay_down',
    hologramType: 'GLOBAL_CITADEL_BEACONS', // Distinct from Ending C's Earth + Shattered Moon!
    beats: [
      { kind: 'action', anim: 'Siris_WrestInfinityBladeAndImpaleRaidriar', vfx: 'ib_qip_destabilize_burst', durationSec: 2.9 },
      { kind: 'dialogue', voiceLineId: 'vo_18_raidriar_victor_spoils', anim: 'Raidriar_CollapseOnDais' },
      { kind: 'action', anim: 'Siris_TouchThroneConsole_ProjectGlobalCitadelBeacons', durationSec: 4.5 },
      { kind: 'roll_credits', endingCode: 'ENDING_B' }
    ]
  },

  SCENE_07A_OBELISK_ACTIVATE: {
    id: 'SCENE_07A_OBELISK_ACTIVATE',
    nodeId: 'NODE_14A',
    titleCard: null,
    musicTrack: 'track_07',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_prison_break',
    beats: [
      { kind: 'action', anim: 'Siris_PlungeInfinityBladeIntoObelisk', vfx: 'obelisk_cyan_floor_veins', durationSec: 2.8 },
      { kind: 'action', anim: 'SoulCellDoors_UnsealAllThree', durationSec: 2.2 }
    ]
  },

  SCENE_07D_EALOSEUM: {
    id: 'SCENE_07D_EALOSEUM',
    nodeId: 'NODE_17',
    titleCard: null,
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'dialogue', voiceLineId: 'vo_21_ealoseum_found_a_way', anim: 'Ealoseum_InspectInfinityBlade' },
      { kind: 'dialogue', voiceLineId: 'vo_22_siris_who_imprisoned', anim: 'Siris_GuardReady' },
      { kind: 'dialogue', voiceLineId: 'vo_23_ealoseum_puppet_truly_die', anim: 'Ealoseum_DrawEnslaverAndVulcanis' }
    ]
  },

  SCENE_08B_ARCHARIN_REVEAL: {
    id: 'SCENE_08B_ARCHARIN_REVEAL',
    nodeId: 'NODE_18',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      { kind: 'action', anim: 'ZeroMech_CollapseCockpitOpen_ArcharinSlowClap', durationSec: 2.8 },
      { kind: 'dialogue', voiceLineId: 'vo_25_archarin_bloodline_strong', anim: 'Archarin_StepFromWreckage' },
      { kind: 'dialogue', voiceLineId: 'vo_26_siris_wha_who', anim: 'Siris_StepBackShocked' },
      { kind: 'dialogue', voiceLineId: 'vo_27_archarin_our_kin_served', anim: 'Archarin_GestureToClonePods' },
      { kind: 'dialogue', voiceLineId: 'vo_28_siris_who_are_you_shout', anim: 'Siris_GripBladeFurious' },
      { kind: 'dialogue', voiceLineId: 'vo_29_archarin_chose_to_serve', anim: 'Archarin_DrawClaymournAndTempest' },
      { kind: 'dialogue', voiceLineId: 'vo_30_siris_god_king_dead', anim: 'Siris_PointInfinityBlade' },
      { kind: 'dialogue', voiceLineId: 'vo_31_archarin_blind_fool', anim: 'Archarin_ReadyDarkGuard' }
    ]
  },

  SCENE_08C_EARTH_MOON_HOLOGRAM: {
    id: 'SCENE_08C_EARTH_MOON_HOLOGRAM',
    nodeId: 'NODE_18',
    titleCard: null,
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_all_good_things',
    hologramType: 'PLANET_EARTH_AND_SHATTERED_MOON',
    beats: [
      { kind: 'action', anim: 'Siris_ImpaleArcharin_AwakenInfinityBladeRings', vfx: 'ib_full_awakening_flare', durationSec: 2.6 },
      { kind: 'dialogue', voiceLineId: 'vo_32_archarin_master_avenge', anim: 'Archarin_CollapseCoughing' },
      { kind: 'dialogue', voiceLineId: 'vo_33_siris_ill_be_waiting', anim: 'Siris_WithdrawAwakenedBlade' },
      { kind: 'roll_credits', endingCode: 'ENDING_C' },
      { kind: 'action', anim: 'PostCredits_EmptyRaidriarPod_ActivateEarthShatteredMoonHologram', durationSec: 5.5 }
    ]
  }
});

/**
 * Computes deterministic or seeded generational years-skipped title card:
 * Bloodline 1 ALWAYS shows "20 YEARS LATER"; Bloodline >= 2 shows 18, 19, 20, or 21 YEARS LATER.
 */
export function formatGenerationalCard(bloodline = 1, rng = Math.random) {
  const years = bloodline === 1 ? 20 : 18 + Math.floor(rng() * 4);
  return {
    yearsLater: years,
    bloodline,
    headline: `${years} YEARS LATER`,
    subheadline: `BLOODLINE ${bloodline}`
  };
}

/**
 * Selects the appropriate Throne Room pre-fight cutscene based on whether Raidriar
 * has already been slain in the current save (K >= 1) or player wields wpn_43.
 */
export function selectThroneConfrontationCutscene({ godKingKills = 0, equippedWeaponId = 'wpn_01' } = {}) {
  if (godKingKills >= 1 || equippedWeaponId === 'wpn_43') {
    return CUTSCENES.SCENE_04B_THRONE_CONFRONTATION_REBORN;
  }
  return CUTSCENES.SCENE_04A_THRONE_CONFRONTATION_FIRST;
}

export const VOICE_LINES_CATALOG = Object.freeze({
  schemaVersion: '1.0.0',
  language: 'Pangean (Chair Entertainment 2010 Romance-Latin Phonetic Conlang)',
  canonicalOath: {
    pangean: 'Padre, vego vonzé.',
    english: 'Father, I will avenge you.',
    voiceLineId: 'vo_03_cliff_avenge_vow'
  },
  voiceProfiles: VOICE_PROFILES,
  voiceLines: VOICE_LINES,
  cutscenes: CUTSCENES
});
