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
    helmResonanceGainDb: 0,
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
    helmResonanceGainDb: 0,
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
    helmResonanceGainDb: 0,
    ringModHz: 0,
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
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_soul_cell'
  },
  KUERO_KING: {
    id: 'KUERO_KING',
    characterName: 'Kuero, Silent Blade of Lantimor',
    f0BaseHz: 104,
    f0RangeHz: [88, 128],
    speechRate: 1.00,
    breathiness: 0.14,
    helmResonanceHz: 1850,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_soul_cell'
  },
  GORTOEL_GIANT: {
    id: 'GORTOEL_GIANT',
    characterName: 'Gortoel, Feral Deathless Giant',
    f0BaseHz: 58,
    f0RangeHz: [48, 72],
    speechRate: 0.82,
    breathiness: 0.12,
    helmResonanceHz: 620,
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'dungeon_soul_cell'
  },
  ZERO_MECH_SYNTH: {
    id: 'ZERO_MECH_SYNTH',
    characterName: 'Zero Mech Tactical Chassis',
    f0BaseHz: 66,
    f0RangeHz: [55, 84],
    speechRate: 0.92,
    breathiness: 0.02,
    helmResonanceHz: 1120,
    helmResonanceGainDb: 0,
    ringModHz: 0,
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
    helmResonanceGainDb: 0,
    ringModHz: 0,
    reverbPreset: 'rebirth_lab'
  },
  TITAN_KNIGHT_TAUNT: {
    id: 'TITAN_KNIGHT_TAUNT',
    characterName: 'Citadel Titan Sentinel',
    f0BaseHz: 86,
    f0RangeHz: [74, 102],
    speechRate: 0.92,
    breathiness: 0.10,
    helmResonanceHz: 1050,
    helmResonanceGainDb: 0,
    ringModHz: 0,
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

const ATMOSPHERIC_ENGLISH_SCRIPT = Object.freeze({
  vo_01_prologue_challenge: 'God King! Your tyranny ends today!',
  vo_02_prologue_sacrifice_whisper: 'A worthy sacrifice... not yet.',
  vo_19_kuero_warcry: 'Freedom... bought in blood!',
  vo_20_gortoel_roar: 'Crush the mortal!',
  vo_24_zeromech_engage: 'Zero Mech protocol active. Eliminate target.'
});

function createVoiceLine(id, speakerProfileId, pangeanText, englishSubtitle, durationSec) {
  const profile = VOICE_PROFILES[speakerProfileId];
  const english = (englishSubtitle && englishSubtitle.trim()) || ATMOSPHERIC_ENGLISH_SCRIPT[id] || pangeanText;
  return Object.freeze({
    id,
    audioPath: `assets/audio/vo/${id}.m4a`,
    speakerProfileId,
    speakerName: profile.characterName,
    english,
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
    4.95
  ),
  vo_02_prologue_sacrifice_whisper: createVoiceLine(
    'vo_02_prologue_sacrifice_whisper',
    'RAIDRIAR_GOD_KING',
    'Sacra... nondum...',
    '', // Raidriar's cold whisper over the fallen ancestor before "20 Years Later"
    4.12
  ),

  // Scene 2: Iconic Generational Cliffside Vow ("Padre, vego vonzé")
  vo_03_cliff_avenge_vow: createVoiceLine(
    'vo_03_cliff_avenge_vow',
    'SIRIS_DESCENDANT',
    'Padre, vego vonzé.',
    'Father, I will avenge you.',
    4.3
  ),

  // Scene 3: Humanoid Castle Titan Pre-Fight Taunts
  vo_04_titan_taunt_lamb: createVoiceLine(
    'vo_04_titan_taunt_lamb',
    'TITAN_KNIGHT_TAUNT',
    'Alia viktima pro Domino!',
    'Another lamb for the Master!',
    4.18
  ),
  vo_05_titan_taunt_stones: createVoiceLine(
    'vo_05_titan_taunt_stones',
    'TITAN_KNIGHT_TAUNT',
    'Tua sanguis lavare haec petra.',
    'Your blood will stain these stones.',
    2.62
  ),
  vo_06_titan_taunt_mortal: createVoiceLine(
    'vo_06_titan_taunt_mortal',
    'TITAN_KNIGHT_TAUNT',
    'Nulla mortalis transire!',
    'No mortal passes here!',
    2.76
  ),
  vo_07_titan_taunt_die: createVoiceLine(
    'vo_07_titan_taunt_die',
    'TITAN_KNIGHT_TAUNT',
    'Veni, parvus eques — morire!',
    'Come then, little knight — die!',
    5.62
  ),

  // Scene 4A: Throne Room Confrontation (First God King Kill Run, K == 0)
  vo_08_raidriar_cycle: createVoiceLine(
    'vo_08_raidriar_cycle',
    'RAIDRIAR_GOD_KING',
    'Ita... circulus manet. Sanguis crevit, sed mortalis es.',
    'So, the cycle continues. Your bloodline has grown strong... yet you remain mortal.',
    10.02
  ),
  vo_09_siris_reign_ends: createVoiceLine(
    'vo_09_siris_reign_ends',
    'SIRIS_DESCENDANT',
    'Hodie tua vita finire, Dei Rex!',
    'Today your reign ends, God King!',
    3.5
  ),
  vo_10_raidriar_kill_a_god: createVoiceLine(
    'vo_10_raidriar_kill_a_god',
    'RAIDRIAR_GOD_KING',
    'Non est tibi occidere deum. Veni!',
    'It is not for one such as you to kill a god. Come!',
    6.18
  ),

  // Scene 4B: Throne Room Return Confrontation (Raidriar Reborn, K >= 1)
  vo_11_siris_how_killed_you: createVoiceLine(
    'vo_11_siris_how_killed_you',
    'SIRIS_DESCENDANT',
    'Quomodo?! Te occidi!',
    'How?! I killed you with my own hands!',
    4.19
  ),
  vo_12_raidriar_death_cannot_hold: createVoiceLine(
    'vo_12_raidriar_death_cannot_hold',
    'RAIDRIAR_GOD_KING',
    'Stulto mortalis. Ego sum Inmortis! Redde mihi Gladiam meam!',
    'Foolish mortal. Death cannot hold me! Now return what belongs to me!',
    8.0
  ),

  // Scene 4C: Player Defeated by Raidriar in Throne Room
  vo_13_raidriar_ancestors_end: createVoiceLine(
    'vo_13_raidriar_ancestors_end',
    'RAIDRIAR_GOD_KING',
    'Idem finis... sicut patres tui. Proxima generatio fortasse...',
    'The same end as your ancestors before you. Perhaps the next generation will prove worthy...',
    7.94
  ),

  // Scene 5: Mid-Fight "Join Me" Disarm Choice (<= 33% God King HP) & Ending A ("Not In Kansas")
  vo_14_raidriar_join_me_offer: createVoiceLine(
    'vo_14_raidriar_join_me_offer',
    'RAIDRIAR_GOD_KING',
    'Mane! Virtutem tuam probasti. Junge me — servi mihi!',
    'Wait! You have proven your worth. Join me — serve at my side!',
    7.07
  ),
  vo_15_raidriar_ending_a_champion: createVoiceLine(
    'vo_15_raidriar_ending_a_champion',
    'RAIDRIAR_GOD_KING',
    'Olim mortalis fui, sicut tu. Sed sunt hostes extra... multo pejores quam ego. Ad pugnandum eos, mihi opus est campione forti.',
    'I was once a mortal, much like you. But there are things out there... worse than me. To fight them, I need a strong champion by my side.',
    15.3
  ),
  vo_16_siris_refuse_join: createVoiceLine(
    'vo_16_siris_refuse_join',
    'SIRIS_DESCENDANT',
    'Numquam! Pro patre meo!',
    'Never! I will only see you dead!',
    3.46
  ),
  vo_17_raidriar_then_die: createVoiceLine(
    'vo_17_raidriar_then_die',
    'RAIDRIAR_GOD_KING',
    'Ergo morire sicut ceteri!',
    'Then die like all the rest!',
    3.26
  ),

  // Scene 6: Slaying the God King & Ending B ("Now Stay Down!")
  vo_18_raidriar_victor_spoils: createVoiceLine(
    'vo_18_raidriar_victor_spoils',
    'RAIDRIAR_GOD_KING',
    'Victori spolia... Nos iterum videbimus...',
    'To the victor go the spoils. We will meet again.',
    6.49
  ),

  // Scene 7: Dungeon Soul Cells (Kuero, Gortoel, and Verbatim Ealoseum Dialogue)
  vo_19_kuero_warcry: createVoiceLine(
    'vo_19_kuero_warcry',
    'KUERO_KING',
    'Libertas... per sanguinem!',
    '', // Kuero's rasping Pangean battle hiss (no conversational subtitle)
    2.76
  ),
  vo_20_gortoel_roar: createVoiceLine(
    'vo_20_gortoel_roar',
    'GORTOEL_GIANT',
    'Groaaargh mor-talis!',
    '', // Gortoel's feral giant roar
    3.09
  ),
  vo_21_ealoseum_found_a_way: createVoiceLine(
    'vo_21_ealoseum_found_a_way',
    'EALOSEUM_KING',
    'Ille viam invenit, nonne?',
    "He's found a way, hasn't he?",
    3.18
  ),
  vo_22_siris_who_imprisoned: createVoiceLine(
    'vo_22_siris_who_imprisoned',
    'SIRIS_DESCENDANT',
    'Quis es tu? Cur hic clausus es?',
    'Who are you? Why are you imprisoned here?',
    3.23
  ),
  vo_23_ealoseum_puppet_truly_die: createVoiceLine(
    'vo_23_ealoseum_puppet_truly_die',
    'EALOSEUM_KING',
    'Gladia quam tenes — scisne quid significet? Quid possit? Non... video te tantum pupam esse. Veni igitur — tempus est uni nostrum vere morire.',
    "The blade you hold - do you know what it means? What it's capable of? No - I see you are merely a puppet. Come then — it is time for one of us to truly die.",
    8.28
  ),

  // Scene 8: The Rebirth Chamber - Zero Mech & Verbatim Archarin Twist Monologue
  vo_24_zeromech_engage: createVoiceLine(
    'vo_24_zeromech_engage',
    'ZERO_MECH_SYNTH',
    'Systema Zero activum. Exterminare.',
    '', // Synthesized robotic servo activation tone
    3.63
  ),
  vo_25_archarin_bloodline_strong: createVoiceLine(
    'vo_25_archarin_bloodline_strong',
    'ARCHARIN_BLOOD_SLAVE',
    'Heh — sanguis vere fortis crevit. Admirabilis es.',
    'Heh - the bloodline has indeed grown strong. You are most impressive.',
    4.95
  ),
  vo_26_siris_wha_who: createVoiceLine(
    'vo_26_siris_wha_who',
    'SIRIS_DESCENDANT',
    'Quid... Quis es tu?',
    'Wha... Who are you?',
    2.82
  ),
  vo_27_archarin_our_kin_served: createVoiceLine(
    'vo_27_archarin_our_kin_served',
    'ARCHARIN_BLOOD_SLAVE',
    'Nostra stirps Domino bene servivit. Gladiam temperavimus, et potestatem ejus probavimus occidendo Inmortes hic clausos.',
    'Our kin have served the God King well. We have tempered the Blade, and proven its power by killing the Deathless imprisoned here.',
    6.01
  ),
  vo_28_siris_who_are_you_shout: createVoiceLine(
    'vo_28_siris_who_are_you_shout',
    'SIRIS_DESCENDANT',
    'QUIS ES TU!',
    'WHO ARE YOU!',
    1.57
  ),
  vo_29_archarin_chose_to_serve: createVoiceLine(
    'vo_29_archarin_chose_to_serve',
    'ARCHARIN_BLOOD_SLAVE',
    'Electus fui. Optio data est. Elegi servire — gustare inmortalitatem, aperire potestatem gladiae et reddere Domino nostro.',
    'I was... chosen. Offered a choice. I chose to serve - to taste immortality, to unlock the power of the sword and return it to our Master.',
    8.39
  ),
  vo_30_siris_god_king_dead: createVoiceLine(
    'vo_30_siris_god_king_dead',
    'SIRIS_DESCENDANT',
    'Dei Rex mortuus est — occisus hac ipsa gladia!',
    'The God King is dead - killed by this very blade!',
    4.51
  ),
  vo_31_archarin_blind_fool: createVoiceLine(
    'vo_31_archarin_blind_fool',
    'ARCHARIN_BLOOD_SLAVE',
    'Hmph. Stultus es, caecus veritati mundi circum te.',
    'Hmph. You are a fool, blind to the truth of the world around you.',
    4.3
  ),
  vo_32_archarin_master_avenge: createVoiceLine(
    'vo_32_archarin_master_avenge',
    'ARCHARIN_BLOOD_SLAVE',
    'Dominus meus... me vindicabit... Ille jam renatus est...',
    'My Master... will avenge me... He lives even now...',
    4.01
  ),
  vo_33_siris_ill_be_waiting: createVoiceLine(
    'vo_33_siris_ill_be_waiting',
    'SIRIS_DESCENDANT',
    'Dic illi... ego exspectabo.',
    "Tell him I'll be waiting.",
    2.45
  )
});

export const TITAN_TAUNT_VOICE_IDS = Object.freeze([
  'vo_04_titan_taunt_lamb',
  'vo_05_titan_taunt_stones',
  'vo_06_titan_taunt_mortal',
  'vo_07_titan_taunt_die'
]);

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
  'GodKing_Infinity_Flurry',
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
 * Complete Real-Time In-Armor Cutscene Manifest (18 Directed Scenes across Nodes 00..18)
 * Every playable beat specifies shot/reverse-shot 3D camera rails (`eyeFrom`, `eyeTo`, `lookAt`, `fov`)
 * and verified `forge_shared_clips.glb` animations (`sirisAnim`, `titanAnim`).
 * Note: usesPlayerEquippedGear = true on all post-prologue scenes so cutscenes
 * always render Siris's exact active Sword, Shield, Helmet, and Armor in real time!
 */
export const CUTSCENES = Object.freeze({
  SCENE_01_PROLOGUE_INTRO: {
    id: 'SCENE_01_PROLOGUE_INTRO',
    nodeId: 'NODE_00',
    titleCard: 'THE DARK CITADEL',
    chapterTitle: 'PROLOGUE • THE SACRIFICE',
    chapterSubtitle: 'TWENTY YEARS EARLIER — SANCTUARY OF THE GOD KING',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false, // Uses Prologue Ancestor preset gear
    skippable: true,
    beats: [
      {
        kind: 'camera_crane',
        durationSec: 1.6,
        from: [0.0, 5.4, 11.2],
        to: [-1.15, 1.20, 3.35],
        eyeFrom: [0.0, 5.4, 11.2],
        eyeTo: [-1.15, 1.20, 3.35],
        lookAt: [0.0, 1.85, -3.20],
        fov: 42,
        sirisPos: [-0.45, 0.0, 1.80],
        titanPos: [0.0, 0.95, -4.85],
        sirisAnim: 'Walk_Exploration',
        titanAnim: 'skill_sovereign_wrath'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_01_prologue_challenge',
        anim: 'Ancestor_PointSwordChallenge',
        eyeFrom: [0.86, 1.54, -0.35],
        eyeTo: [0.68, 1.50, 0.15],
        lookAt: [-0.25, 1.48, 1.80],
        fov: 36,
        sirisPos: [-0.25, 0.0, 1.80],
        titanPos: [0.0, 0.95, -4.85],
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'gesture',
        actor: 'titan_07',
        anim: 'Raidriar_TwoFingerBeckon',
        durationSec: 1.2,
        eyeFrom: [-0.62, 1.24, -0.15],
        eyeTo: [-0.42, 1.30, -0.55],
        lookAt: [0.0, 1.56, -2.20],
        fov: 35,
        sirisPos: [0.0, 0.0, 1.80],
        titanPos: [0.0, 0.0, -2.20],
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_01_EXECUTION: {
    id: 'SCENE_01_EXECUTION',
    nodeId: 'NODE_00',
    titleCard: null,
    chapterTitle: 'THE FALL OF AUSAR',
    chapterSubtitle: 'TEMPERING OF THE INFINITY BLADE',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Ancestor_ChargeThrone_DisarmedByRaidriar',
        durationSec: 1.2,
        eyeFrom: [-1.45, 1.28, 1.65],
        eyeTo: [-1.05, 1.18, 1.05],
        lookAt: [0.0, 1.25, -0.20],
        fov: 40,
        sirisAnim: 'Shield_Break_Stagger',
        titanAnim: 'Attack_Shield_Bash'
      },
      {
        kind: 'action',
        anim: 'Raidriar_ImpaleWithInfinityBlade',
        vfx: 'ib_rings_flare_cyan',
        durationSec: 1.2,
        eyeFrom: [1.18, 1.22, 0.65],
        eyeTo: [0.82, 1.28, 0.35],
        lookAt: [0.0, 1.28, -0.35],
        fov: 36,
        sirisAnim: 'Dizzy_Stun_Open',
        titanAnim: 'Stab_Thrust'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_02_prologue_sacrifice_whisper',
        anim: 'Raidriar_WhisperAndRelease',
        eyeFrom: [0.68, 1.38, 0.75],
        eyeTo: [0.48, 1.42, 0.35],
        lookAt: [0.0, 1.46, -1.20],
        fov: 34,
        sirisAnim: 'Death_Collapse',
        titanAnim: 'talk_explain'
      },
      { kind: 'fade_black', durationSec: 1.0 }
    ]
  },

  SCENE_02_BLOODLINE_VOW: {
    id: 'SCENE_02_BLOODLINE_VOW',
    nodeId: 'NODE_01',
    titleCardTemplate: '{YEARS} YEARS LATER\nBLOODLINE {BLOODLINE}',
    chapterTitle: 'THE BLOODLINE AWAKENS',
    chapterSubtitle: 'OUTER APPROACH — TEMPLE OF LANTIMOR',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'camera_orbit',
        durationSec: 1.7,
        from: [-1.85, 1.38, -0.45],
        to: [-1.15, 1.48, 0.15],
        eyeFrom: [-1.85, 1.38, -0.45],
        eyeTo: [-1.15, 1.48, 0.15],
        lookAt: [0.0, 1.48, 1.80],
        fov: 42,
        sirisPos: [0.0, 0.0, 1.80],
        sirisAnim: 'Idle_Exploration',
        titanAnim: null
      },
      {
        kind: 'action',
        anim: 'Siris_DonEquippedHelmetAndDrawSword',
        durationSec: 1.4,
        eyeFrom: [0.82, 1.52, -0.25],
        eyeTo: [0.62, 1.48, 0.22],
        lookAt: [0.0, 1.50, 1.80],
        fov: 36,
        sirisPos: [0.0, 0.0, 1.80],
        sirisAnim: 'Equip_Helm_Check',
        titanAnim: null
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_03_cliff_avenge_vow',
        anim: 'Siris_RaiseSwordToCitadel',
        eyeFrom: [-0.88, 1.18, -0.35],
        eyeTo: [-0.62, 1.24, 0.15],
        lookAt: [0.0, 1.54, 1.80],
        fov: 40,
        sirisPos: [0.0, 0.0, 1.80],
        sirisAnim: 'skill_sovereign_wrath',
        titanAnim: null
      }
    ]
  },

  SCENE_03_PLAYER_DEATH_MIDCASTLE: {
    id: 'SCENE_03_PLAYER_DEATH_MIDCASTLE',
    nodeId: null,
    titleCard: null,
    chapterTitle: 'A BLOODLINE BROKEN',
    chapterSubtitle: 'THE DARK CITADEL CLAIMS ANOTHER',
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Siris_DropToKnees_TitanExecutionSilhouette',
        durationSec: 2.6,
        eyeFrom: [1.38, 1.06, -0.45],
        eyeTo: [1.65, 1.18, 0.15],
        lookAt: [0.0, 0.96, 0.65],
        fov: 38,
        sirisAnim: 'Death_Collapse',
        titanAnim: 'Combo_Finish_Heavy'
      },
      { kind: 'fade_black', durationSec: 0.9 }
    ]
  },

  SCENE_04A_THRONE_CONFRONTATION_FIRST: {
    id: 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'THE THRONE OF THE GOD KING',
    chapterSubtitle: 'APEX SANCTUARY — RAIDRIAR, LORD OF LANTIMOR',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_08_raidriar_cycle',
        anim: 'Raidriar_RiseFromThrone',
        // Exact `gold_04_cutscene_throne_and_ui.jpg` low-angle composition:
        // foreground-left Siris silhouette looking up at Raidriar raising The Infinity Blade under the Throne Arch!
        eyeFrom: [-1.18, 1.16, 3.35],
        eyeTo: [-0.88, 1.24, 2.75],
        lookAt: [0.0, 1.82, -4.60],
        fov: 42,
        sirisPos: [-0.45, 0.0, 1.80],
        titanPos: [0.0, 0.95, -4.85],
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'skill_sovereign_wrath'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_09_siris_reign_ends',
        anim: 'Siris_GuardReady',
        eyeFrom: [0.82, 1.52, -0.45],
        eyeTo: [0.62, 1.48, 0.05],
        lookAt: [-0.15, 1.48, 1.80],
        fov: 36,
        sirisPos: [-0.15, 0.0, 1.80],
        titanPos: [0.0, 0.45, -3.20],
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_10_raidriar_kill_a_god',
        anim: 'Raidriar_DescendStepsReadyBlade',
        eyeFrom: [-0.62, 1.22, 0.65],
        eyeTo: [-0.42, 1.28, 0.25],
        lookAt: [0.0, 1.52, -1.20],
        fov: 35,
        sirisPos: [0.0, 0.0, 0.85],
        titanPos: [0.0, 0.0, -1.20],
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Equip_Weapon_Flourish'
      }
    ]
  },

  SCENE_04B_THRONE_CONFRONTATION_REBORN: {
    id: 'SCENE_04B_THRONE_CONFRONTATION_REBORN',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'THE DEATHLESS SOVEREIGN',
    chapterSubtitle: 'APEX SANCTUARY — RAIDRIAR REBORN',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_11_siris_how_killed_you',
        anim: 'Siris_RecoilShocked',
        eyeFrom: [0.76, 1.52, -0.95],
        eyeTo: [0.56, 1.48, -0.55],
        lookAt: [0.0, 1.48, 0.85],
        fov: 35,
        sirisAnim: 'Stepback_Retreat',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_12_raidriar_death_cannot_hold',
        anim: 'Raidriar_ColdLaughReadyBlade',
        eyeFrom: [-0.68, 1.18, 0.65],
        eyeTo: [-0.44, 1.26, 0.20],
        lookAt: [0.0, 1.54, -1.20],
        fov: 36,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'skill_sovereign_wrath'
      }
    ]
  },

  SCENE_04C_THRONE_PLAYER_DEFEAT: {
    id: 'SCENE_04C_THRONE_PLAYER_DEFEAT',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'THE CYCLE ENDURES',
    chapterSubtitle: 'JUDGMENT OF THE GOD KING',
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Raidriar_ImpaleSirisWithInfinityBlade',
        durationSec: 2.3,
        eyeFrom: [1.55, 1.26, 0.35],
        eyeTo: [1.10, 1.18, 0.55],
        lookAt: [0.0, 1.18, 0.15],
        fov: 38,
        sirisAnim: 'Shield_Break_Stagger',
        titanAnim: 'Stab_Thrust'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_13_raidriar_ancestors_end',
        anim: 'Raidriar_StandOverFallenSiris',
        eyeFrom: [-0.62, 1.12, 0.75],
        eyeTo: [-0.42, 1.18, 0.35],
        lookAt: [0.0, 1.48, -1.20],
        fov: 35,
        sirisAnim: 'Death_Collapse',
        titanAnim: 'talk_explain'
      },
      { kind: 'fade_black', durationSec: 1.0 }
    ]
  },

  SCENE_05_JOIN_ME_DISARM_PROMPT: {
    id: 'SCENE_05_JOIN_ME_DISARM_PROMPT',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: "THE SOVEREIGN'S GAMBIT",
    chapterSubtitle: 'A CHOICE OF KNEELING OR VENGEANCE',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false, // Contains mandatory diegetic 3D tap choice!
    beats: [
      {
        kind: 'action',
        anim: 'Raidriar_ClashDisarmKnockSwordAcrossFloor',
        durationSec: 2.0,
        eyeFrom: [1.45, 1.34, 0.62],
        eyeTo: [1.08, 1.26, 1.05],
        lookAt: [0.0, 1.22, -0.15],
        fov: 40,
        sirisAnim: 'Shield_Break_Stagger',
        titanAnim: 'Attack_Shield_Bash'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_14_raidriar_join_me_offer',
        anim: 'Raidriar_ExtendLeftHand',
        eyeFrom: [-0.82, 1.38, 1.65],
        eyeTo: [-0.62, 1.34, 1.15],
        lookAt: [0.0, 1.42, -1.20],
        fov: 40,
        sirisAnim: 'Dizzy_Stun_Open',
        titanAnim: 'talk_explain'
      },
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
    chapterTitle: 'ENDING A • CHAMPION OF THE THRONE',
    chapterSubtitle: 'SERVANT OF THE DEATHLESS',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_not_in_kansas',
    beats: [
      {
        kind: 'action',
        anim: 'Siris_WalkToThroneAndKneel',
        durationSec: 2.8,
        eyeFrom: [0.88, 1.36, -0.65],
        eyeTo: [0.66, 1.28, -0.25],
        lookAt: [0.0, 1.32, 0.85],
        fov: 39,
        sirisAnim: 'Sheathe_Stow',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_15_raidriar_ending_a_champion',
        anim: 'Raidriar_ShoulderClaspAndHologram',
        eyeFrom: [-0.65, 1.42, 1.85],
        eyeTo: [-0.35, 2.05, 3.45],
        lookAt: [0.0, 1.48, -1.20],
        fov: 43,
        sirisAnim: 'talk_nod_listen',
        titanAnim: 'talk_explain'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_A' }
    ]
  },

  SCENE_05B_REFUSE_JOIN_PHASE_2: {
    id: 'SCENE_05B_REFUSE_JOIN_PHASE_2',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'DEFIANCE OF THE SACRIFICE',
    chapterSubtitle: 'WRATH OF THE GOD KING',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false,
    beats: [
      {
        kind: 'action',
        anim: 'Siris_DiveRollAndSnatchSword',
        durationSec: 1.3,
        eyeFrom: [-1.05, 0.96, -0.65],
        eyeTo: [-0.65, 1.26, -0.25],
        lookAt: [0.0, 1.18, 0.85],
        fov: 40,
        sirisAnim: 'Dodge_Left',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_16_siris_refuse_join',
        anim: 'Siris_SnapShieldGuard',
        eyeFrom: [0.74, 1.48, -0.88],
        eyeTo: [0.54, 1.44, -0.48],
        lookAt: [0.0, 1.46, 0.85],
        fov: 36,
        sirisAnim: 'Equip_Weapon_Flourish',
        titanAnim: 'Idle_Combat'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_17_raidriar_then_die',
        anim: 'Raidriar_FuryEnrageRoar',
        eyeFrom: [-0.58, 1.20, 0.62],
        eyeTo: [-0.38, 1.28, 0.18],
        lookAt: [0.0, 1.54, -1.20],
        fov: 34,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'GodKing_Infinity_Flurry'
      }
    ]
  },

  SCENE_06_ENDING_B_USURPER: {
    id: 'SCENE_06_ENDING_B_USURPER',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'ENDING B • THE USURPER',
    chapterSubtitle: 'GLOBAL CITADEL BEACONS AWAKENED',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_now_stay_down',
    hologramType: 'GLOBAL_CITADEL_BEACONS', // Distinct from Ending C's Earth + Shattered Moon!
    beats: [
      {
        kind: 'action',
        anim: 'Siris_WrestInfinityBladeAndImpaleRaidriar',
        vfx: 'ib_qip_destabilize_burst',
        durationSec: 2.9,
        eyeFrom: [1.35, 1.28, 0.35],
        eyeTo: [0.85, 1.34, 0.05],
        lookAt: [0.0, 1.26, -0.85],
        fov: 38,
        sirisAnim: 'Stab_Thrust',
        titanAnim: 'Hit_React'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_18_raidriar_victor_spoils',
        anim: 'Raidriar_CollapseOnDais',
        eyeFrom: [-0.64, 1.18, 0.58],
        eyeTo: [-0.44, 1.12, 0.18],
        lookAt: [0.0, 1.18, -1.20],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'Death_Collapse'
      },
      {
        kind: 'action',
        anim: 'Siris_TouchThroneConsole_ProjectGlobalCitadelBeacons',
        durationSec: 4.5,
        eyeFrom: [0.0, 1.78, 2.25],
        eyeTo: [0.0, 3.05, 4.65],
        lookAt: [0.0, 1.85, -2.00],
        fov: 46,
        sirisAnim: 'skill_sovereign_wrath',
        titanAnim: 'Death_Collapse'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_B' }
    ]
  },

  SCENE_07A_OBELISK_ACTIVATE: {
    id: 'SCENE_07A_OBELISK_ACTIVATE',
    nodeId: 'NODE_14A',
    titleCard: null,
    chapterTitle: 'THE SUBTERRANEAN SEAL',
    chapterSubtitle: 'DUNGEON OF LANTIMOR — THE DEATHLESS KINGS',
    musicTrack: 'track_07',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_prison_break',
    beats: [
      {
        kind: 'action',
        anim: 'Siris_PlungeInfinityBladeIntoObelisk',
        vfx: 'obelisk_cyan_floor_veins',
        durationSec: 2.8,
        eyeFrom: [1.25, 1.28, -0.35],
        eyeTo: [0.85, 1.36, 0.15],
        lookAt: [0.0, 1.25, -1.50],
        fov: 40,
        sirisAnim: 'Stab_Thrust',
        titanAnim: null
      },
      {
        kind: 'action',
        anim: 'SoulCellDoors_UnsealAllThree',
        durationSec: 2.2,
        eyeFrom: [0.0, 1.85, 2.85],
        eyeTo: [0.0, 2.55, 4.65],
        lookAt: [0.0, 1.45, -3.50],
        fov: 46,
        sirisAnim: 'Magic_Cast_Rune',
        titanAnim: null
      }
    ]
  },

  SCENE_07B_KUERO_INTRO: {
    id: 'SCENE_07B_KUERO_INTRO',
    nodeId: 'NODE_15',
    titleCard: null,
    chapterTitle: 'SOUL CELL I • KUERO',
    chapterSubtitle: 'SILENT BLADE OF LANTIMOR',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Kuero_QipSealShatter',
        durationSec: 1.4,
        eyeFrom: [-1.05, 1.32, 1.85],
        eyeTo: [-0.68, 1.40, 1.05],
        lookAt: [0.0, 1.48, -1.20],
        fov: 40,
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_19_kuero_warcry',
        anim: 'Kuero_TwinBladeHiss',
        eyeFrom: [0.62, 1.42, 0.68],
        eyeTo: [0.42, 1.46, 0.22],
        lookAt: [0.0, 1.52, -1.20],
        fov: 35,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_07C_GORTOEL_INTRO: {
    id: 'SCENE_07C_GORTOEL_INTRO',
    nodeId: 'NODE_16',
    titleCard: null,
    chapterTitle: 'SOUL CELL II • GORTOEL',
    chapterSubtitle: 'THE FERAL DEATHLESS COLOSSUS',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Gortoel_SnapContainmentChains',
        durationSec: 1.5,
        eyeFrom: [1.05, 0.84, 2.25],
        eyeTo: [0.75, 0.96, 1.35],
        lookAt: [0.0, 2.05, -1.65],
        fov: 45,
        sirisAnim: 'Block_Idle',
        titanAnim: 'Giant_Foot_Stomp'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_20_gortoel_roar',
        anim: 'Gortoel_FeralColossusRoar',
        eyeFrom: [-0.78, 0.92, 0.95],
        eyeTo: [-0.52, 1.04, 0.42],
        lookAt: [0.0, 2.15, -1.65],
        fov: 44,
        sirisAnim: 'Equip_Shield_Brace',
        titanAnim: 'Giant_Bear_Grab'
      }
    ]
  },

  SCENE_07D_EALOSEUM: {
    id: 'SCENE_07D_EALOSEUM',
    nodeId: 'NODE_17',
    titleCard: null,
    chapterTitle: 'SOUL CELL III • EALOSEUM',
    chapterSubtitle: 'ANCIENT MONARCH OF THE QIP PRISON',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_21_ealoseum_found_a_way',
        anim: 'Ealoseum_InspectInfinityBlade',
        eyeFrom: [-0.92, 1.28, 1.45],
        eyeTo: [-0.66, 1.34, 0.85],
        lookAt: [0.0, 1.56, -1.37],
        fov: 39,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_22_siris_who_imprisoned',
        anim: 'Siris_GuardReady',
        eyeFrom: [0.76, 1.50, -0.85],
        eyeTo: [0.56, 1.46, -0.42],
        lookAt: [0.0, 1.48, 0.98],
        fov: 36,
        sirisAnim: 'talk_emphatic',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_23_ealoseum_puppet_truly_die',
        anim: 'Ealoseum_DrawEnslaverAndVulcanis',
        eyeFrom: [-0.62, 1.22, 0.68],
        eyeTo: [-0.40, 1.30, 0.15],
        lookAt: [0.0, 1.58, -1.37],
        fov: 35,
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'skill_sovereign_wrath'
      }
    ]
  },

  SCENE_08A_ZEROMECH_INTRO: {
    id: 'SCENE_08A_ZEROMECH_INTRO',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'THE REBIRTH CHAMBER',
    chapterSubtitle: 'GUARDIAN CHASSIS — SYSTEMA ZERO',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'ZeroMech_HydraulicChassisBoot',
        durationSec: 1.5,
        eyeFrom: [-1.35, 0.96, 2.45],
        eyeTo: [-0.82, 1.26, 1.35],
        lookAt: [0.0, 2.10, -1.65],
        fov: 44,
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'Mech_Turret_Spin'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_24_zeromech_engage',
        anim: 'ZeroMech_TargetLockWeaponsHot',
        eyeFrom: [0.74, 1.18, 0.95],
        eyeTo: [0.48, 1.32, 0.35],
        lookAt: [0.0, 2.15, -1.65],
        fov: 40,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_08B_ARCHARIN_REVEAL: {
    id: 'SCENE_08B_ARCHARIN_REVEAL',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'BLOOD OF THE ANCESTOR',
    chapterSubtitle: 'ARCHARIN — THE CHOSEN SACRIFICE',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'ZeroMech_CollapseCockpitOpen_ArcharinSlowClap',
        durationSec: 2.8,
        eyeFrom: [-1.22, 1.24, 1.85],
        eyeTo: [-0.82, 1.34, 1.05],
        lookAt: [0.0, 1.50, -1.65],
        fov: 41,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'idle_relaxed'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_25_archarin_bloodline_strong',
        anim: 'Archarin_StepFromWreckage',
        eyeFrom: [-0.66, 1.38, 0.45],
        eyeTo: [-0.44, 1.44, -0.05],
        lookAt: [0.0, 1.50, -1.65],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_26_siris_wha_who',
        anim: 'Siris_StepBackShocked',
        eyeFrom: [0.76, 1.52, -0.75],
        eyeTo: [0.56, 1.48, -0.32],
        lookAt: [0.0, 1.48, 1.10],
        fov: 35,
        sirisAnim: 'Stepback_Retreat',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_27_archarin_our_kin_served',
        anim: 'Archarin_GestureToClonePods',
        // Wide lateral tracking shot sweeping across the glowing Deathless cloning pods while keeping Archarin in 3/4-to-front frame!
        eyeFrom: [-1.65, 1.72, 1.35],
        eyeTo: [1.65, 1.72, 1.35],
        lookAt: [0.0, 1.52, -1.65],
        fov: 44,
        sirisAnim: 'talk_nod_listen',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_28_siris_who_are_you_shout',
        anim: 'Siris_GripBladeFurious',
        eyeFrom: [0.54, 1.50, -0.45],
        eyeTo: [0.36, 1.48, -0.08],
        lookAt: [0.0, 1.50, 1.10],
        fov: 33,
        sirisAnim: 'talk_emphatic',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_29_archarin_chose_to_serve',
        anim: 'Archarin_DrawClaymournAndTempest',
        eyeFrom: [-0.68, 1.28, 0.55],
        eyeTo: [-0.42, 1.34, 0.05],
        lookAt: [0.0, 1.50, -1.65],
        fov: 36,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Dual_Cross_Scissor'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_30_siris_god_king_dead',
        anim: 'Siris_PointInfinityBlade',
        eyeFrom: [-0.72, 1.48, -0.78],
        eyeTo: [-0.50, 1.46, -0.32],
        lookAt: [0.0, 1.48, 1.10],
        fov: 35,
        sirisAnim: 'Equip_Weapon_Flourish',
        titanAnim: 'Idle_Combat'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_31_archarin_blind_fool',
        anim: 'Archarin_ReadyDarkGuard',
        eyeFrom: [0.58, 1.26, 0.35],
        eyeTo: [0.38, 1.32, -0.12],
        lookAt: [0.0, 1.52, -1.65],
        fov: 34,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_08C_EARTH_MOON_HOLOGRAM: {
    id: 'SCENE_08C_EARTH_MOON_HOLOGRAM',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'ENDING C • AWAKENING',
    chapterSubtitle: 'PLANET EARTH & THE SHATTERED MOON',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_all_good_things',
    hologramType: 'PLANET_EARTH_AND_SHATTERED_MOON',
    beats: [
      {
        kind: 'action',
        anim: 'Siris_ImpaleArcharin_AwakenInfinityBladeRings',
        vfx: 'ib_full_awakening_flare',
        durationSec: 2.6,
        eyeFrom: [1.32, 1.28, 0.25],
        eyeTo: [0.82, 1.34, -0.15],
        lookAt: [0.0, 1.25, -1.15],
        fov: 38,
        sirisAnim: 'Stab_Thrust',
        titanAnim: 'Hit_React'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_32_archarin_master_avenge',
        anim: 'Archarin_CollapseCoughing',
        eyeFrom: [-0.58, 1.14, 0.35],
        eyeTo: [-0.40, 1.06, -0.05],
        lookAt: [0.0, 1.08, -1.30],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'Death_Collapse'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_33_siris_ill_be_waiting',
        anim: 'Siris_WithdrawAwakenedBlade',
        eyeFrom: [0.66, 1.48, -0.88],
        eyeTo: [0.46, 1.46, -0.48],
        lookAt: [0.0, 1.48, 0.78],
        fov: 35,
        sirisAnim: 'Sheathe_Stow',
        titanAnim: 'Death_Collapse'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_C' },
      {
        kind: 'action',
        anim: 'PostCredits_EmptyRaidriarPod_ActivateEarthShatteredMoonHologram',
        durationSec: 5.5,
        eyeFrom: [0.0, 1.62, 1.85],
        eyeTo: [0.0, 2.95, 4.85],
        lookAt: [0.0, 1.95, -2.50],
        fov: 46,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'Death_Collapse'
      }
    ]
  }
});

/**
 * Computes deterministic or seeded generational years-skipped title card:
 * - Bloodline 1 ALWAYS shows "20 YEARS LATER";
 * - Bloodline >= 2 shows 18, 19, 20, or 21 YEARS LATER;
 * - Secret Negative Bloodline -1 shows "20 YEARS EARLIER" ("BLOODLINE -1").
 */
export function formatGenerationalCard(bloodline = 1, rng = Math.random) {
  if (bloodline < 0) {
    const years = bloodline === -1 ? 20 : 18 + Math.floor(rng() * 4);
    return {
      yearsLater: years,
      bloodline,
      headline: bloodline === -1 ? '20 YEARS EARLIER' : `${years} YEARS LATER`,
      subheadline: `BLOODLINE ${bloodline}`
    };
  }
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
  schemaVersion: '1.1.0',
  defaultSpokenLanguage: 'en',
  language: 'English (Dramatic Campaign Voiceover with Canonical Pangean Lore)',
  canonicalOath: {
    pangean: 'Padre, vego vonzé.',
    english: 'Father, I will avenge you.',
    voiceLineId: 'vo_03_cliff_avenge_vow'
  },
  voiceProfiles: VOICE_PROFILES,
  voiceLines: VOICE_LINES,
  cutscenes: CUTSCENES
});
