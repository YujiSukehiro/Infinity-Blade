/**
 * Ebbsworn - Screenplay, Cutscene Manifest & Klatt Voice Specs
 * Odalie Renn and the drowned speak plainly; the wreckers of the Stack speak Skerrant with
 * English lower-third subtitles. Scenes render in real time with Renn's equipped gear.
 */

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
    reverbPreset: 'citadel_stone'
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
    reverbPreset: 'dungeon_soul_cell'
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
    reverbPreset: 'dungeon_soul_cell'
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
    reverbPreset: 'dungeon_soul_cell'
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
    reverbPreset: 'rebirth_lab'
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
    reverbPreset: 'rebirth_lab'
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
    reverbPreset: 'citadel_stone'
  }
});

/**
 * Vowel/Consonant -> 4-Formant Klatt Phoneme Target Compiler
 * Produces deterministic formant trajectories [F1, F2, F3, F4] + bandwidths + durationMs
 * so tools/audio_builders/build_pangean_voices.py can synthesize every Skerrant phrase directly!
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
  vo_01_mate_chart_shows_nothing: 'Pilot. The chart shows nothing on that bearing. Nothing at all.',
  vo_02_reeve_sea_collects: 'Wreck-taker. The sea collects its debt.',
  vo_19_tallywife_lot_213: 'Lot two-thirteen. One pilot, water-damaged. Do I hear an opening bid?',
  vo_20_windlass_ebb_flood: 'Ebb... flood... ebb...',
  vo_24_bellman_nine_bells: 'Nine bells.'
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
 * All 33 spoken voice lines across Scenes 1-8, including the four wrecker barks
 */
export const VOICE_LINES = Object.freeze({
  // Scene 1: A Light Where No Light Should Be (deck of the Patient Wren) and Boarding
  vo_01_mate_chart_shows_nothing: createVoiceLine(
    'vo_01_mate_chart_shows_nothing',
    'WREN_MATE',
    'Pilot. The chart shows nothing on that bearing. Nothing at all.',
    '', // The mate at the rail; plain tongue, carried by the gale, no lower-third
    4.95
  ),
  vo_02_reeve_sea_collects: createVoiceLine(
    'vo_02_reeve_sea_collects',
    'WRECKER_BARK',
    'Brask grep. Esk harr korr.',
    '', // The Shingle Reeve over the rail, un-subtitled Skerrant as she goes under
    4.12
  ),

  // Scene 2: First Ebb (the Shingle at slack water)
  vo_03_renn_two_hundred_twelve: createVoiceLine(
    'vo_03_renn_two_hundred_twelve',
    'HERO_PILOT',
    'Two hundred and twelve. Start again.',
    'Two hundred and twelve. Start again.',
    4.3
  ),

  // Scene 3: Wrecker barks before a duel (Skerrant)
  vo_04_wrecker_bark_wreck_taker: createVoiceLine(
    'vo_04_wrecker_bark_wreck_taker',
    'WRECKER_BARK',
    'Brask grep! Ve, brask grep!',
    'Wreck-taker! Come on, wreck-taker!',
    4.18
  ),
  vo_05_wrecker_bark_flood_coming: createVoiceLine(
    'vo_05_wrecker_bark_flood_coming',
    'WRECKER_BARK',
    'Vask ve! Dreth thu harr.',
    'Flood\'s coming! The sea sinks you.',
    2.62
  ),
  vo_06_wrecker_bark_no_name: createVoiceLine(
    'vo_06_wrecker_bark_no_name',
    'WRECKER_BARK',
    'Na-nem, na-korr!',
    'No name, no debt!',
    2.76
  ),
  vo_07_wrecker_bark_come_drowned: createVoiceLine(
    'vo_07_wrecker_bark_come_drowned',
    'WRECKER_BARK',
    'Ve, drenn — esk sal, esk sket, dreth!',
    'Come, drowned one — give back the salt, give back the blade, and sink!',
    5.62
  ),

  // Scene 4A: The Lantern (first meeting with Sabeth Marl, keeperKills == 0)
  vo_08_keeper_youre_early: createVoiceLine(
    'vo_08_keeper_youre_early',
    'KEEPER_VOICE',
    'Ve, drenn. Thu tal hael? Ve thu na-thol. Harr esk korr na-ve.',
    'Come in, drowned one. Have you counted right? You\'re early. The sea usually takes longer to send the bill.',
    10.02
  ),
  vo_09_renn_steering_at_you: createVoiceLine(
    'vo_09_renn_steering_at_you',
    'HERO_PILOT',
    'I steered by you. Now I\'m steering at you.',
    'I steered by you. Now I\'m steering at you.',
    3.5
  ),
  vo_10_keeper_choose_where: createVoiceLine(
    'vo_10_keeper_choose_where',
    'KEEPER_VOICE',
    'Harr grep kesh-en. Mi tal skar. Orn lum!',
    'The sea was always going to have them. I only choose where. Eyes to the light!',
    6.18
  ),

  // Scene 4B: A Different Keeper (later ebbs, keeperKills >= 1)
  vo_11_renn_marl_is_dead: createVoiceLine(
    'vo_11_renn_marl_is_dead',
    'HERO_PILOT',
    'Marl is dead. I put her down myself.',
    'Marl is dead. I put her down myself.',
    4.19
  ),
  vo_12_keeper_light_isnt: createVoiceLine(
    'vo_12_keeper_light_isnt',
    'KEEPER_VOICE',
    'Marl dreth. Lum na-dreth. Thu sket lum? Na — thu sket varn. Varn ve, varn ve.',
    'Marl\'s dead. The Light isn\'t. What did you think you were killing? A keeper. There is always another keeper.',
    8.0
  ),

  // Scene 4C: Bleached (defeat at the top)
  vo_13_keeper_not_one_ship: createVoiceLine(
    'vo_13_keeper_not_one_ship',
    'KEEPER_VOICE',
    'Na-esk mi kesh. Dreth, drenn. Vask grep thu, thol esk thu.',
    'Not one ship I didn\'t weep for. Not one I\'d give back. Down you go — the ebb will hand you up again.',
    7.94
  ),

  // Scene 5: The Lens (the crown rolls free; TEND or BREAK) and Ending: Tend
  vo_14_keeper_want_trimming: createVoiceLine(
    'vo_14_keeper_want_trimming',
    'KEEPER_VOICE',
    'Lum korr varn. Varn dreth, varn ve. Grep lum — na-grep lum.',
    'It\'ll want trimming by morning. Somebody will. Tend it, or break it.',
    7.07
  ),
  vo_15_keeper_false_light_true_light: createVoiceLine(
    'vo_15_keeper_false_light_true_light',
    'KEEPER_VOICE',
    'Lum valm, lum hael, lum. Grep orn-dol. Kesh ve harr. Tal thu kesh-en, varn. Na-nem thu.',
    'False light, true light: light. Lift the crown. There — a ship is already altering course toward you. Count them as they come, Keeper. You won\'t need the names any more.',
    15.3
  ),
  vo_16_renn_its_warm: createVoiceLine(
    'vo_16_renn_its_warm',
    'HERO_PILOT',
    'It\'s warm. Of course it\'s warm.',
    'It\'s warm. Of course it\'s warm.',
    3.46
  ),
  vo_17_keeper_hands_off_light: createVoiceLine(
    'vo_17_keeper_hands_off_light',
    'KEEPER_VOICE',
    'Na-grep lum! Esk harr, drenn!',
    'Hands off the Light! Back to the sea, drowned one!',
    3.26
  ),

  // Scene 6: Ending: Break (the blade goes into the lens)
  vo_18_keeper_look_down: createVoiceLine(
    'vo_18_keeper_look_down',
    'KEEPER_VOICE',
    'Sket lum... lum na-dreth. Orn skar, drenn. Orn thol.',
    'Break the lens... the Light does not sink. Look down, drowned one. Look below.',
    6.49
  ),

  // Scene 7: The Throat (Tallywife, Windlass, and the Briner at the Brine Cistern)
  vo_19_tallywife_lot_213: createVoiceLine(
    'vo_19_tallywife_lot_213',
    'TALLYWIFE_VOICE',
    'Tal: drenn varn, harr sal. Korr?',
    '', // The Tallywife opens the bidding without looking up (no lower-third)
    2.76
  ),
  vo_20_windlass_ebb_flood: createVoiceLine(
    'vo_20_windlass_ebb_flood',
    'WINDLASS_VOICE',
    'Thol... vask... thol...',
    '', // Hob Capstan counting the winch, to himself
    3.09
  ),
  vo_21_briner_piece_of_it: createVoiceLine(
    'vo_21_briner_piece_of_it',
    'BRINER_VOICE',
    'Thu grep sket lum, na?',
    'You\'re carrying a piece of it, aren\'t you?',
    3.18
  ),
  vo_22_renn_what_is_kept: createVoiceLine(
    'vo_22_renn_what_is_kept',
    'HERO_PILOT',
    'What are you keeping down here?',
    'What are you keeping down here?',
    3.23
  ),
  vo_23_briner_kept_in_salt: createVoiceLine(
    'vo_23_briner_kept_in_salt',
    'BRINER_VOICE',
    'Sal grep drenn-en. Harr na-esk, mi na-esk. Sket lum orn thu — na-tal thu. Ve, drenn — dreth thu, dreth mi.',
    'What the Court can\'t sell, I keep in salt. The sea doesn\'t give back, and neither do I. That shard has seen you, and you can\'t count what it saw. Come on, then — one of us goes in the cask.',
    8.28
  ),

  // Scene 8: The Bell Chamber and the Root (Fathom Nine, then the Cantor)
  vo_24_bellman_nine_bells: createVoiceLine(
    'vo_24_bellman_nine_bells',
    'BELLMAN_VOICE',
    'Dol dol dol — dol dol dol — dol dol dol.',
    '', // Fathom Nine strikes nine in the dark; no words
    3.63
  ),
  vo_25_cantor_true_eye: createVoiceLine(
    'vo_25_cantor_true_eye',
    'CANTOR_VOICE',
    'Hael orn, varn. Thu ve skar-thol.',
    'A true eye, pilot. You held your course all the way down.',
    4.95
  ),
  vo_26_renn_what_is_it: createVoiceLine(
    'vo_26_renn_what_is_it',
    'HERO_PILOT',
    'That stalk. What is it?',
    'That stalk. What is it?',
    2.82
  ),
  vo_27_cantor_where_its_feeding: createVoiceLine(
    'vo_27_cantor_where_its_feeding',
    'CANTOR_VOICE',
    'Na-ve mi kesh-en. Mi tal skar: lum grep. Varn-en kesh skar orn.',
    'We don\'t lure ships. We only tell you where it\'s feeding. The Court built its house around the mouth.',
    6.01
  ),
  vo_28_renn_name_it: createVoiceLine(
    'vo_28_renn_name_it',
    'HERO_PILOT',
    'Give it a name.',
    'Give it a name.',
    1.57
  ),
  vo_29_cantor_sing_the_bearing: createVoiceLine(
    'vo_29_cantor_sing_the_bearing',
    'CANTOR_VOICE',
    'Na-nem lum. Lum orn, harr grep. Mi dol lum: mi tal, lum esk. Hael korr.',
    'It has no name. It is an eye, and the sea is its hand. I sing it the bearing it wants, and it gives the Reach slack water in return. An honest debt.',
    8.39
  ),
  vo_30_renn_answer_for_them: createVoiceLine(
    'vo_30_renn_answer_for_them',
    'HERO_PILOT',
    'Two hundred and twelve went down on your bearing. I answer for them.',
    'Two hundred and twelve went down on your bearing. I answer for them.',
    4.51
  ),
  vo_31_cantor_read_the_flags: createVoiceLine(
    'vo_31_cantor_read_the_flags',
    'CANTOR_VOICE',
    'Orn mi grep-en, varn. Hael... valm.',
    'Then read my flags, pilot. Some of them are true.',
    4.3
  ),
  vo_32_cantor_another_light: createVoiceLine(
    'vo_32_cantor_another_light',
    'CANTOR_VOICE',
    'Sket lum... skar-harr lum ve...',
    'Cut it, then... there is always another light, further up the coast...',
    4.01
  ),
  vo_33_renn_then_ill_walk: createVoiceLine(
    'vo_33_renn_then_ill_walk',
    'HERO_PILOT',
    'Then I\'ll walk.',
    'Then I\'ll walk.',
    2.45
  )
});

export const TITAN_TAUNT_VOICE_IDS = Object.freeze([
  'vo_04_wrecker_bark_wreck_taker',
  'vo_05_wrecker_bark_flood_coming',
  'vo_06_wrecker_bark_no_name',
  'vo_07_wrecker_bark_come_drowned'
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
 * always render Renn's exact active Sword, Shield, Helmet, and Armor in real time!
 */
export const CUTSCENES = Object.freeze({
  SCENE_01_FALSE_LIGHT: {
    id: 'SCENE_01_FALSE_LIGHT',
    nodeId: 'NODE_00',
    titleCard: 'GARROW STACK',
    chapterTitle: 'PROLOGUE • A LIGHT WHERE NO LIGHT SHOULD BE',
    chapterSubtitle: 'THE PATIENT WREN — NIGHT ON THE VENNAR REACH',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false, // Uses the prologue preset gear (the night of the wreck)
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
        voiceLineId: 'vo_01_mate_chart_shows_nothing',
        anim: 'Renn_GiveBearingAtWheel',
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
        anim: 'Reeve_GrapnelOverRail',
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

  SCENE_01B_BOARDING: {
    id: 'SCENE_01B_BOARDING',
    nodeId: 'NODE_00',
    titleCard: null,
    chapterTitle: 'BOARDING',
    chapterSubtitle: 'THE SHINGLE REEVE COMES OVER THE RAIL',
    musicTrack: 'track_01',
    usesPlayerEquippedGear: false,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Renn_ShovedAcrossTiltingDeck',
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
        anim: 'Reeve_HookPilotOverSide',
        vfx: 'hook_chain_spark',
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
        voiceLineId: 'vo_02_reeve_sea_collects',
        anim: 'Reeve_SpeakOverTheRail',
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

  SCENE_02_FIRST_EBB: {
    id: 'SCENE_02_FIRST_EBB',
    nodeId: 'NODE_01',
    titleCardTemplate: '{TIDES} TIDES UNDER\nEBB {EBB}',
    chapterTitle: 'FIRST EBB',
    chapterSubtitle: 'THE SHINGLE — SLACK WATER BELOW GARROW STACK',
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
        anim: 'Renn_ReadMusterRollAndStand',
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
        voiceLineId: 'vo_03_renn_two_hundred_twelve',
        anim: 'Renn_LookUpAtTheStack',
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

  SCENE_03_THE_FLOOD: {
    id: 'SCENE_03_THE_FLOOD',
    nodeId: null,
    titleCard: null,
    chapterTitle: 'THE FLOOD',
    chapterSubtitle: 'THE REACH RETURNS THE UNFINISHED',
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Renn_OvertakenByFloodOnStair',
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

  SCENE_04A_LANTERN_FIRST: {
    id: 'SCENE_04A_LANTERN_FIRST',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'THE LANTERN',
    chapterSubtitle: 'THE WATCH ROOM — SABETH MARL, KEEPER OF THE FALSE LIGHT',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_08_keeper_youre_early',
        anim: 'Keeper_TrimWickBackTurned',
        // Low-angle composition: Renn in the foreground-left, the Keeper at the lamp with her back turned.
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
        voiceLineId: 'vo_09_renn_steering_at_you',
        anim: 'Renn_GuardReady',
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
        voiceLineId: 'vo_10_keeper_choose_where',
        anim: 'Keeper_TakeUpSnufferUnhurried',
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

  SCENE_04B_LANTERN_NEW_KEEPER: {
    id: 'SCENE_04B_LANTERN_NEW_KEEPER',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'A DIFFERENT KEEPER',
    chapterSubtitle: 'THE LANTERN — THE MANTLE HAS PASSED',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_11_renn_marl_is_dead',
        anim: 'Renn_StopShortAtNewKeeper',
        eyeFrom: [0.76, 1.52, -0.95],
        eyeTo: [0.56, 1.48, -0.55],
        lookAt: [0.0, 1.48, 0.85],
        fov: 35,
        sirisAnim: 'Stepback_Retreat',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_12_keeper_light_isnt',
        anim: 'Keeper_TurnUnderLensCrown',
        eyeFrom: [-0.68, 1.18, 0.65],
        eyeTo: [-0.44, 1.26, 0.20],
        lookAt: [0.0, 1.54, -1.20],
        fov: 36,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'skill_sovereign_wrath'
      }
    ]
  },

  SCENE_04C_BLEACHED: {
    id: 'SCENE_04C_BLEACHED',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'BLEACHED',
    chapterSubtitle: 'SWEPT FROM THE LENS GALLERY',
    musicTrack: 'track_02',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Keeper_TurnBullseyeBleachPilot',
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
        voiceLineId: 'vo_13_keeper_not_one_ship',
        anim: 'Keeper_WatchPilotSweptFromGallery',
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

  SCENE_05_THE_LENS: {
    id: 'SCENE_05_THE_LENS',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'THE LENS',
    chapterSubtitle: 'THE LIGHT DIMS AND WAITS — TEND OR BREAK',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false, // Contains mandatory diegetic 3D tap choice!
    beats: [
      {
        kind: 'action',
        anim: 'Keeper_FallsLensCrownRollsFree',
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
        voiceLineId: 'vo_14_keeper_want_trimming',
        anim: 'Keeper_GestureToDimmedLight',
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
          { id: 'CHOICE_TEND_LIGHT', targetActor: 'titan_07', worldAnchor: [0.0, 1.55, -2.8], outcome: 'ENDING_TEND' },
          { id: 'CHOICE_BREAK_LENS', targetActor: 'fallen_player_sword', worldAnchor: [0.65, 0.12, 0.45], outcome: 'BREAK_PHASE_2' }
        ]
      }
    ]
  },

  SCENE_05A_ENDING_TEND: {
    id: 'SCENE_05A_ENDING_TEND',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'ENDING: TEND',
    chapterSubtitle: 'A SHIP ALTERS COURSE',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_off_the_chart',
    beats: [
      {
        kind: 'action',
        anim: 'Renn_LiftLensCrown',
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
        voiceLineId: 'vo_15_keeper_false_light_true_light',
        anim: 'Keeper_PointToShipAlteringCourse',
        eyeFrom: [-0.65, 1.42, 1.85],
        eyeTo: [-0.35, 2.05, 3.45],
        lookAt: [0.0, 1.48, -1.20],
        fov: 43,
        sirisAnim: 'talk_nod_listen',
        titanAnim: 'talk_explain'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_TEND' }
    ]
  },

  SCENE_05B_BREAK_PHASE_2: {
    id: 'SCENE_05B_BREAK_PHASE_2',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'BREAK THE LENS',
    chapterSubtitle: 'THE KEEPER DEFENDS THE LAMP',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: false,
    beats: [
      {
        kind: 'action',
        anim: 'Renn_TurnBladeOnTheLens',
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
        voiceLineId: 'vo_16_renn_its_warm',
        anim: 'Renn_HandOnWarmCrown',
        eyeFrom: [0.74, 1.48, -0.88],
        eyeTo: [0.54, 1.44, -0.48],
        lookAt: [0.0, 1.46, 0.85],
        fov: 36,
        sirisAnim: 'Equip_Weapon_Flourish',
        titanAnim: 'Idle_Combat'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_17_keeper_hands_off_light',
        anim: 'Keeper_RiseToDefendLamp',
        eyeFrom: [-0.58, 1.20, 0.62],
        eyeTo: [-0.38, 1.28, 0.18],
        lookAt: [0.0, 1.54, -1.20],
        fov: 34,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'GodKing_Infinity_Flurry'
      }
    ]
  },

  SCENE_06_ENDING_BREAK: {
    id: 'SCENE_06_ENDING_BREAK',
    nodeId: 'NODE_11',
    titleCard: null,
    chapterTitle: 'ENDING: BREAK',
    chapterSubtitle: 'DEAD RECKONING — LIGHT THROUGH THE FLOORBOARDS',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_lamp_out',
    hologramType: 'LIGHT_THROUGH_FLOORBOARDS', // Distinct from the Root ending's far coast light
    beats: [
      {
        kind: 'action',
        anim: 'Renn_DriveBladeIntoLens',
        vfx: 'lens_splinter_burst',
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
        voiceLineId: 'vo_18_keeper_look_down',
        anim: 'Keeper_SinkBesideLamp',
        eyeFrom: [-0.64, 1.18, 0.58],
        eyeTo: [-0.44, 1.12, 0.18],
        lookAt: [0.0, 1.18, -1.20],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'Death_Collapse'
      },
      {
        kind: 'action',
        anim: 'Renn_TakePrismShard_LightThroughFloorboards',
        durationSec: 4.5,
        eyeFrom: [0.0, 1.78, 2.25],
        eyeTo: [0.0, 3.05, 4.65],
        lookAt: [0.0, 1.85, -2.00],
        fov: 46,
        sirisAnim: 'skill_sovereign_wrath',
        titanAnim: 'Death_Collapse'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_BREAK' }
    ]
  },

  SCENE_07A_TIDE_DOOR: {
    id: 'SCENE_07A_TIDE_DOOR',
    nodeId: 'NODE_14A',
    titleCard: null,
    chapterTitle: 'THE TIDE DOOR',
    chapterSubtitle: 'THE THROAT — THE OFFICERS BELOW',
    musicTrack: 'track_07',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_tide_door',
    beats: [
      {
        kind: 'action',
        anim: 'Renn_FitShardToTideDoor',
        vfx: 'tide_door_weed_part',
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
        anim: 'TideDoor_GroanOpenToTheThroat',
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

  SCENE_07B_TALLYWIFE: {
    id: 'SCENE_07B_TALLYWIFE',
    nodeId: 'NODE_15',
    titleCard: null,
    chapterTitle: 'THE COUNTING VAULT',
    chapterSubtitle: 'ISAUDE PELL, THE TALLYWIFE',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Tallywife_LookUpFromLedger',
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
        voiceLineId: 'vo_19_tallywife_lot_213',
        anim: 'Tallywife_DrawTallyHooks',
        eyeFrom: [0.62, 1.42, 0.68],
        eyeTo: [0.42, 1.46, 0.22],
        lookAt: [0.0, 1.52, -1.20],
        fov: 35,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_07C_WINDLASS: {
    id: 'SCENE_07C_WINDLASS',
    nodeId: 'NODE_16',
    titleCard: null,
    chapterTitle: 'THE WINDLASS PIT',
    chapterSubtitle: 'HOB CAPSTAN, THE WINDLASS',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Windlass_LetGoTheWinch',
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
        voiceLineId: 'vo_20_windlass_ebb_flood',
        anim: 'Windlass_ShoulderCapstanBar',
        eyeFrom: [-0.78, 0.92, 0.95],
        eyeTo: [-0.52, 1.04, 0.42],
        lookAt: [0.0, 2.15, -1.65],
        fov: 44,
        sirisAnim: 'Equip_Shield_Brace',
        titanAnim: 'Giant_Bear_Grab'
      }
    ]
  },

  SCENE_07D_BRINER: {
    id: 'SCENE_07D_BRINER',
    nodeId: 'NODE_17',
    titleCard: null,
    chapterTitle: 'THE BRINE CISTERN',
    chapterSubtitle: 'THE BRINER',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'dialogue',
        voiceLineId: 'vo_21_briner_piece_of_it',
        anim: 'Briner_EyeTheShard',
        eyeFrom: [-0.92, 1.28, 1.45],
        eyeTo: [-0.66, 1.34, 0.85],
        lookAt: [0.0, 1.56, -1.37],
        fov: 39,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_22_renn_what_is_kept',
        anim: 'Renn_GuardReady',
        eyeFrom: [0.76, 1.50, -0.85],
        eyeTo: [0.56, 1.46, -0.42],
        lookAt: [0.0, 1.48, 0.98],
        fov: 36,
        sirisAnim: 'talk_emphatic',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_23_briner_kept_in_salt',
        anim: 'Briner_HeftBrineCask',
        eyeFrom: [-0.62, 1.22, 0.68],
        eyeTo: [-0.40, 1.30, 0.15],
        lookAt: [0.0, 1.58, -1.37],
        fov: 35,
        sirisAnim: 'Draw_Unsheathe',
        titanAnim: 'skill_sovereign_wrath'
      }
    ]
  },

  SCENE_08A_BELLMAN: {
    id: 'SCENE_08A_BELLMAN',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'THE BELL CHAMBER',
    chapterSubtitle: 'FATHOM NINE, THE BELLMAN',
    musicTrack: 'track_08',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Bellman_BellowsFillPortholeLights',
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
        voiceLineId: 'vo_24_bellman_nine_bells',
        anim: 'Bellman_StrikeNine',
        eyeFrom: [0.74, 1.18, 0.95],
        eyeTo: [0.48, 1.32, 0.35],
        lookAt: [0.0, 2.15, -1.65],
        fov: 40,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_08B_THE_ROOT: {
    id: 'SCENE_08B_THE_ROOT',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'THE ROOT',
    chapterSubtitle: 'MISTRESS EVENLODE, THE CANTOR',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    beats: [
      {
        kind: 'action',
        anim: 'Bellman_FallsSilent_CantorLowersFlags',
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
        voiceLineId: 'vo_25_cantor_true_eye',
        anim: 'Cantor_WadeFromBlackWater',
        eyeFrom: [-0.66, 1.38, 0.45],
        eyeTo: [-0.44, 1.44, -0.05],
        lookAt: [0.0, 1.50, -1.65],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_26_renn_what_is_it',
        anim: 'Renn_SeeTheStalk',
        eyeFrom: [0.76, 1.52, -0.75],
        eyeTo: [0.56, 1.48, -0.32],
        lookAt: [0.0, 1.48, 1.10],
        fov: 35,
        sirisAnim: 'Stepback_Retreat',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_27_cantor_where_its_feeding',
        anim: 'Cantor_GestureToGlowingStalk',
        // Wide lateral tracking shot sweeping across the glowing stalk while keeping the Cantor in 3/4-to-front frame
        eyeFrom: [-1.65, 1.72, 1.35],
        eyeTo: [1.65, 1.72, 1.35],
        lookAt: [0.0, 1.52, -1.65],
        fov: 44,
        sirisAnim: 'talk_nod_listen',
        titanAnim: 'talk_explain'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_28_renn_name_it',
        anim: 'Renn_GripShardLevel',
        eyeFrom: [0.54, 1.50, -0.45],
        eyeTo: [0.36, 1.48, -0.08],
        lookAt: [0.0, 1.50, 1.10],
        fov: 33,
        sirisAnim: 'talk_emphatic',
        titanAnim: 'idle_marshal_stand'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_29_cantor_sing_the_bearing',
        anim: 'Cantor_RaiseFlagSpearAndMirror',
        eyeFrom: [-0.68, 1.28, 0.55],
        eyeTo: [-0.42, 1.34, 0.05],
        lookAt: [0.0, 1.50, -1.65],
        fov: 36,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Dual_Cross_Scissor'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_30_renn_answer_for_them',
        anim: 'Renn_ShowMusterRoll',
        eyeFrom: [-0.72, 1.48, -0.78],
        eyeTo: [-0.50, 1.46, -0.32],
        lookAt: [0.0, 1.48, 1.10],
        fov: 35,
        sirisAnim: 'Equip_Weapon_Flourish',
        titanAnim: 'Idle_Combat'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_31_cantor_read_the_flags',
        anim: 'Cantor_SetFlagsToGuard',
        eyeFrom: [0.58, 1.26, 0.35],
        eyeTo: [0.38, 1.32, -0.12],
        lookAt: [0.0, 1.52, -1.65],
        fov: 34,
        sirisAnim: 'Idle_Combat',
        titanAnim: 'Intro_Taunt'
      }
    ]
  },

  SCENE_08C_DAWN_CAUSEWAY: {
    id: 'SCENE_08C_DAWN_CAUSEWAY',
    nodeId: 'NODE_18',
    titleCard: null,
    chapterTitle: 'ENDING: THE ROOT',
    chapterSubtitle: 'DAWN ON THE CAUSEWAY',
    musicTrack: 'track_11',
    usesPlayerEquippedGear: true,
    skippable: true,
    unlocksAchievementId: 'ach_all_hands_answered',
    hologramType: 'ANOTHER_LIGHT_UP_THE_COAST',
    beats: [
      {
        kind: 'action',
        anim: 'Renn_CutTheStalk_GlowSinks',
        vfx: 'stalk_glow_sink',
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
        voiceLineId: 'vo_32_cantor_another_light',
        anim: 'Cantor_SinkIntoBlackWater',
        eyeFrom: [-0.58, 1.14, 0.35],
        eyeTo: [-0.40, 1.06, -0.05],
        lookAt: [0.0, 1.08, -1.30],
        fov: 35,
        sirisAnim: 'idle_marshal_stand',
        titanAnim: 'Death_Collapse'
      },
      {
        kind: 'dialogue',
        voiceLineId: 'vo_33_renn_then_ill_walk',
        anim: 'Renn_SheatheAndTurnToDawn',
        eyeFrom: [0.66, 1.48, -0.88],
        eyeTo: [0.46, 1.46, -0.48],
        lookAt: [0.0, 1.48, 0.78],
        fov: 35,
        sirisAnim: 'Sheathe_Stow',
        titanAnim: 'Death_Collapse'
      },
      { kind: 'roll_credits', endingCode: 'ENDING_ROOT' },
      {
        kind: 'action',
        anim: 'PostCredits_DawnCauseway_AnotherLightUpTheCoast',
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
 * Computes the deterministic or seeded ebb title card:
 * - Ebb 1 ALWAYS shows "20 TIDES UNDER";
 * - Ebb >= 2 shows 18, 19, 20, or 21 TIDES UNDER;
 * - The first Spring Tide (-1) shows "SPRING TIDE RISING" ("SPRING TIDE 1").
 */
export function formatGenerationalCard(bloodline = 1, rng = Math.random) {
  if (bloodline < 0) {
    const years = bloodline === -1 ? 20 : 18 + Math.floor(rng() * 4);
    return {
      yearsLater: years,
      bloodline,
      headline: bloodline === -1 ? 'SPRING TIDE RISING' : `${years} TIDES UNDER`,
      subheadline: `SPRING TIDE ${Math.abs(bloodline)}`
    };
  }
  const years = bloodline === 1 ? 20 : 18 + Math.floor(rng() * 4);
  return {
    yearsLater: years,
    bloodline,
    headline: `${years} TIDES UNDER`,
    subheadline: `EBB ${bloodline}`
  };
}

/**
 * Selects the appropriate Lantern pre-fight cutscene based on whether the Keeper
 * has already been slain in the current save (K >= 1) or player wields wpn_43.
 */
export function selectThroneConfrontationCutscene({ godKingKills = 0, equippedWeaponId = 'wpn_01' } = {}) {
  if (godKingKills >= 1 || equippedWeaponId === 'wpn_43') {
    return CUTSCENES.SCENE_04B_LANTERN_NEW_KEEPER;
  }
  return CUTSCENES.SCENE_04A_LANTERN_FIRST;
}

export const VOICE_LINES_CATALOG = Object.freeze({
  schemaVersion: '1.1.0',
  defaultSpokenLanguage: 'en',
  language: 'English voiceover; Skerrant cant for the wreckers of the Stack',
  canonicalOath: {
    pangean: 'Two hundred and twelve. Start again.',
    english: 'Two hundred and twelve. Start again.',
    voiceLineId: 'vo_03_renn_two_hundred_twelve'
  },
  voiceProfiles: VOICE_PROFILES,
  voiceLines: VOICE_LINES,
  cutscenes: CUTSCENES
});
