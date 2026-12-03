/**
 * Infinity Blade (2010, v1.0–v1.4) — Cycle 10 3D Cutscene Stage Prop & Rule-of-Thirds OTS Director (`cutscene_director.js`)
 *
 * Manages:
 *   1. Rule-of-Thirds Over-The-Shoulder (OTS) Cinematography (`±0.56m..0.64m` lateral shoulder offset + `+0.14m..0.18m`
 *      elevation) guaranteeing 100% unobstructed sightlines (`>= 0.42m` ray clearance) to Raidriar, the Throne,
 *      and every 3D stage prop across all 18 canonical cutscenes (`SCENE_01_PROLOGUE_INTRO` .. `SCENE_08C_EARTH_MOON_HOLOGRAM`).
 *   2. Authentic 3D Cutscene Stage Props:
 *      - `SCENE_02` / `SCENE_04*` / `SCENE_05*`: Fallen / Pedestal *Infinity Blade* (`wpn_43.glb`) gleaming in the open
 *        sightline corridor between Siris and Raidriar.
 *      - `SCENE_06`: Throne Console *Infinity Blade* (`wpn_43.glb`) + Translucent Sapphire/Continent Holographic Globe
 *        with Latitude/Longitude Meridians & **8 Crimson-Gold Deathless Citadel Beacon Pins** (`BEACONS`).
 *      - `SCENE_07A` (*Obelisk Unlock*): Plunged *Infinity Blade* (`wpn_43.glb`) in `prop_obelisk.glb` + glowing cyan/gold
 *        activation beam column & radial floor veins in `NODE_14A`.
 *      - `SCENE_08C` (*Ending C — The True Awakening*): Iconic 2010 IB1 **Translucent Sapphire Ocean (`opacity: 0.24`) +
 *        Raised `#40F4FF` 3D Continents (Americas, Eurasia, Africa, Australia) + Glowing Meridian Wireframe Rings +
 *        Crescent Shattered Moon with Dark Crater Scar & 9 Orbiting Glowing Debris Shards** (`EARTH_MOON`,
 *        `"Look at what he guards..."`).
 */

import { CASTLE_NODES } from '../data/castle_graph.js';
import { CUTSCENES, TITAN_TAUNT_VOICE_IDS, VOICE_LINES } from '../data/dialogue_pangean.js';
import { Quat, Vec3 } from '../engine/math.js';
import {
  NATIVE_AUDIO_VIDEO_SCENES,
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
  configureVeoCinemaScene,
} from '../ui/cutscene_player.js';

export {
  VEO_CINEMA_BEAT_DURATIONS,
  VEO_CINEMA_SUBTITLES,
  VEO_CINEMA_VIDEO_DURATIONS,
  configureVeoCinemaScene,
};

export const ALL_18_CUTSCENE_IDS = Object.freeze([
  'SCENE_01_PROLOGUE_INTRO',
  'SCENE_01_EXECUTION',
  'SCENE_02_BLOODLINE_VOW',
  'SCENE_03_PLAYER_DEATH_MIDCASTLE',
  'SCENE_04A_THRONE_CONFRONTATION_FIRST',
  'SCENE_04B_THRONE_CONFRONTATION_REBORN',
  'SCENE_04C_THRONE_PLAYER_DEFEAT',
  'SCENE_05_JOIN_ME_DISARM_PROMPT',
  'SCENE_05A_ENDING_A_COMPLIANCE',
  'SCENE_05B_REFUSE_JOIN_PHASE_2',
  'SCENE_06_ENDING_B_USURPER',
  'SCENE_07A_OBELISK_ACTIVATE',
  'SCENE_07B_KUERO_INTRO',
  'SCENE_07C_GORTOEL_INTRO',
  'SCENE_07D_EALOSEUM',
  'SCENE_08A_ZEROMECH_INTRO',
  'SCENE_08B_ARCHARIN_REVEAL',
  'SCENE_08C_EARTH_MOON_HOLOGRAM',
]);

function eulerXYZToQuat(rx = 0, ry = 0, rz = 0) {
  const qx = Quat.setAxisAngle(Quat.create(), [1, 0, 0], rx);
  const qy = Quat.setAxisAngle(Quat.create(), [0, 1, 0], ry);
  const qz = Quat.setAxisAngle(Quat.create(), [0, 0, 1], rz);
  const tmp = Quat.multiply(Quat.create(), qy, qx);
  return Quat.multiply(Quat.create(), tmp, qz);
}

export function smoothstep01(t) {
  const u = Math.max(0, Math.min(1, Number(t) || 0));
  return u * u * (3.0 - 2.0 * u);
}

const SIRIS_SPEAKER_PROFILES = new Set(['SIRIS_DESCENDANT', 'PROLOGUE_ANCESTOR']);
export const TOTAL_CANONICAL_CUTSCENE_BEATS = 57;
export const MIN_VO_TAIL_MARGIN_SEC = 0.38;

export const RAIDRIAR_BLADE_SKYWARD_FALLBACKS = Object.freeze([
  'Raidriar_Blade_Skyward',
  'Intro_Taunt_Raidriar',
  'Magic_Cast_Rune',
]);

export const CUTSCENE_STORY_ACTING_CLIPS = Object.freeze([
  'Cutscene_March_Challenge',
  'Cutscene_Throne_Command',
  'Cutscene_Champion_Step_Down',
  'Cutscene_Kneel_Wounded',
  'Cutscene_Execute_Impale',
  'Cutscene_Impaled_Collapse',
  'Cutscene_Vow_Oath',
  'Cutscene_Disarmed_Stumble_Kneel',
  'Cutscene_Offer_Hand',
  'Cutscene_Kneel_Fealty',
  'Cutscene_Reclaim_Sword_Rise',
  'Cutscene_Plunge_Obelisk',
  'Cutscene_Break_Chains_Roar',
  'Cutscene_Pod_Awaken',
  'Cutscene_Awe_Hologram',
]);

export const CUTSCENE_LIGHTING_MOODS = Object.freeze({
  STORM_TEMPEST_CLIMAX: Object.freeze({
    id: 'STORM_TEMPEST_CLIMAX',
    keyTintRGB: Object.freeze([0.84, 0.91, 1.0]),
    baseAmbientBoost: 0.14,
    peakFlashSpike: 0.86,
  }),
  THRONE_COBALT_STORM: Object.freeze({
    id: 'THRONE_COBALT_STORM',
    keyTintRGB: Object.freeze([0.66, 0.78, 0.96]),
    baseAmbientBoost: 0.06,
    peakFlashSpike: 0.0,
  }),
  BEACON_CRIMSON_GOLD: Object.freeze({
    id: 'BEACON_CRIMSON_GOLD',
    keyTintRGB: Object.freeze([1.0, 0.68, 0.34]),
    baseAmbientBoost: 0.18,
    peakFlashSpike: 0.0,
  }),
  OBELISK_CYAN_SEAL: Object.freeze({
    id: 'OBELISK_CYAN_SEAL',
    keyTintRGB: Object.freeze([0.22, 0.92, 1.0]),
    baseAmbientBoost: 0.20,
    peakFlashSpike: 0.0,
  }),
  SOUL_CELL_EMERALD_CYAN: Object.freeze({
    id: 'SOUL_CELL_EMERALD_CYAN',
    keyTintRGB: Object.freeze([0.16, 0.96, 0.78]),
    baseAmbientBoost: 0.16,
    peakFlashSpike: 0.0,
  }),
  REBIRTH_STEEL_CRYO: Object.freeze({
    id: 'REBIRTH_STEEL_CRYO',
    keyTintRGB: Object.freeze([0.54, 0.82, 1.0]),
    baseAmbientBoost: 0.10,
    peakFlashSpike: 0.0,
  }),
  HOLOGRAPHIC_DAWN_SWELL: Object.freeze({
    id: 'HOLOGRAPHIC_DAWN_SWELL',
    keyTintRGB: Object.freeze([0.76, 0.92, 0.68]),
    dawnCyanRGB: Object.freeze([0.24, 0.90, 1.0]),
    dawnGoldRGB: Object.freeze([1.0, 0.86, 0.44]),
    baseAmbientBoost: 0.12,
    peakFlashSpike: 0.0,
  }),
});

/**
 * Evaluates a normalized `[0..1]` double-flicker distant storm-cloud lightning envelope (`durationSec ~ 0.46s`):
 * primary bolt leader peak (`u ~ 0.16`) + inter-stroke dip (`u ~ 0.34`) + secondary sheet-lightning pulse (`u ~ 0.54`).
 */
export function evaluateCutsceneStormFlashEnvelope(ageSec, durationSec = 0.46) {
  if (!(ageSec > 0) || !(durationSec > 0) || ageSec >= durationSec) return 0.0;
  const u = ageSec / durationSec;
  const edgeTaper = Math.sin(Math.PI * u);
  const stroke1 = Math.exp(-Math.pow((u - 0.16) / 0.085, 2.0));
  const stroke2 = 0.86 * Math.exp(-Math.pow((u - 0.54) / 0.135, 2.0));
  return Math.max(0.0, Math.min(1.0, (stroke1 + stroke2) * Math.min(1.0, edgeTaper * 2.4)));
}

/**
 * Compiles all beats of `sceneIdOrSpec` into a continuous real-time camera dolly, lateral drift,
 * `±2.2°` FOV breathing, speaker/listener beat-acting, `Raidriar_Blade_Skyward` challenge staging,
 * and `beatLightingMood` / `stormFlashTrigger` timeline (`57` total beats across `SCENE_01..08C`).
 */
export function compileCutsceneBeatTimeline(sceneIdOrSpec) {
  const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
  const cs = CUTSCENES[canonicalId];
  if (!cs) throw new Error(`Unknown cutscene ID: ${canonicalId}`);
  const ots = CUTSCENE_OTS_CINEMATOGRAPHY[canonicalId] || {
    eye: [0.08, 1.52, 2.55],
    lookAt: [0.0, 1.32, -0.95],
    fov: 43,
  };

  let cursorSec = 0;
  const compiledBeats = cs.beats.map((beat, beatIndex) => {
    const vl = beat.voiceLineId ? VOICE_LINES[beat.voiceLineId] : null;
    const cueOffsetSec = typeof beat.cueOffsetSec === 'number' && Number.isFinite(beat.cueOffsetSec) ? Math.max(0, beat.cueOffsetSec) : 0.0;
    let durationSec = 2.0;
    if (beat.kind === 'dialogue' && vl) {
      // Guarantee >= 0.28s (>= 0.25s floor) breathing/reverb tail margin so zero Pangean VO lines clip mid-word!
      const rawBeatDur = typeof beat.durationSec === 'number' && Number.isFinite(beat.durationSec) ? beat.durationSec : 0;
      durationSec = Number(Math.max(rawBeatDur, cueOffsetSec + vl.durationSec + MIN_VO_TAIL_MARGIN_SEC).toFixed(4));
    } else if (typeof beat.durationSec === 'number' && Number.isFinite(beat.durationSec) && beat.durationSec > 0) {
      durationSec = beat.durationSec;
    } else if (beat.kind === 'diegetic_3d_choice') {
      durationSec = 1.8;
    } else if (beat.kind === 'roll_credits') {
      durationSec = 2.0;
    } else if (beat.kind === 'fade_black') {
      durationSec = 1.0;
    }

    const baseEye = beat.eyeFrom ? [...beat.eyeFrom] : [...ots.eye];
    const baseLook = beat.lookAt ? [...beat.lookAt] : [...ots.lookAt];
    const baseFovDeg = Number.isFinite(beat.fov) ? beat.fov : (ots.fov || 43);

    const fwd = Vec3.normalize(Vec3.create(), Vec3.sub(Vec3.create(), baseLook, baseEye));
    const right = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), fwd, [0, 1, 0]));

    // Deterministic cinema dolly push-in strictly in [0.18m .. 0.34m] + subtle lateral drift + ±2.2° FOV breath!
    const beatHash01 = ((beatIndex * 37 + canonicalId.length * 13) % 17) / 16;
    const dollyPushMeters = Number((0.18 + 0.16 * beatHash01).toFixed(3)); // [0.180m .. 0.340m]
    const lateralSign = beatIndex % 2 === 0 ? 1 : -1;
    const lateralDriftMeters = Number((lateralSign * (0.045 + 0.035 * beatHash01)).toFixed(3));
    const fovBreathAmplitudeDeg = 2.2;
    const fovBreathSign = beatIndex % 2 === 0 ? -1 : 1; // Breathes -2.2° -> +2.2° (tightening on push-in) or vice versa

    // Synthesize dolly end position guaranteeing genuine `0.18m..0.34m` forward cinema push-in on every beat
    const eyeEnd = [
      baseEye[0] + fwd[0] * dollyPushMeters + right[0] * (lateralDriftMeters * 0.5),
      baseEye[1] + fwd[1] * (dollyPushMeters * 0.35) + 0.02 * lateralSign,
      baseEye[2] + fwd[2] * dollyPushMeters + right[2] * (lateralDriftMeters * 0.5),
    ];

    // Resolve Speaker vs Listener acting hooks for every single beat
    let speakerActor = 'siris';
    if (vl) {
      speakerActor = SIRIS_SPEAKER_PROFILES.has(vl.speakerProfileId) ? 'siris' : 'titan';
    } else if (
      beat.actor === 'titan_07' ||
      String(beat.anim || '').startsWith('Raidriar_') ||
      String(beat.anim || '').startsWith('Kuero_') ||
      String(beat.anim || '').startsWith('Gortoel_') ||
      String(beat.anim || '').startsWith('ZeroMech_') ||
      String(beat.anim || '').startsWith('Archarin_')
    ) {
      speakerActor = 'titan';
    }

    let sirisClip = beat.sirisAnim || 'idle_marshal_stand';
    let titanClip = beat.titanAnim || 'idle_marshal_stand';
    let useRaidriarSkywardChallenge = false;

    // Cycle 14: Route Raidriar's iconic Throne challenge beats + expressive boss/story beats
    if (canonicalId === 'SCENE_01_PROLOGUE_INTRO' && (beatIndex === 0 || beatIndex === 2)) {
      speakerActor = 'titan';
      titanClip = 'Raidriar_Blade_Skyward';
      useRaidriarSkywardChallenge = true;
    } else if (canonicalId === 'SCENE_01_PROLOGUE_INTRO' && beatIndex === 1) {
      speakerActor = 'siris';
      titanClip = 'Raidriar_Blade_Skyward';
      useRaidriarSkywardChallenge = true;
    } else if (
      canonicalId === 'SCENE_04A_THRONE_CONFRONTATION_FIRST' &&
      (beat.voiceLineId === 'vo_08_raidriar_cycle' || beat.voiceLineId === 'vo_10_raidriar_kill_a_god')
    ) {
      speakerActor = 'titan';
      titanClip = 'Raidriar_Blade_Skyward';
      useRaidriarSkywardChallenge = true;
    } else if (canonicalId === 'SCENE_04B_THRONE_CONFRONTATION_REBORN' && beat.voiceLineId === 'vo_12_raidriar_death_cannot_hold') {
      speakerActor = 'titan';
      titanClip = 'Raidriar_Blade_Skyward';
      useRaidriarSkywardChallenge = true;
    } else if (beat.voiceLineId === 'vo_14_raidriar_join_me_offer') {
      speakerActor = 'titan';
      titanClip = 'talk_explain';
      sirisClip = 'Dizzy_Stun_Open';
    } else if (beat.voiceLineId === 'vo_16_siris_refuse_join') {
      speakerActor = 'siris';
      sirisClip = 'Equip_Weapon_Flourish';
      titanClip = 'Idle_Combat';
    } else if (beat.voiceLineId === 'vo_17_raidriar_then_die') {
      // "Then die like all the rest!" (`SCENE_05B_REFUSE_JOIN_PHASE_2` Beat 2)
      speakerActor = 'titan';
      titanClip = 'Raidriar_Blade_Skyward';
      sirisClip = 'Idle_Combat';
      useRaidriarSkywardChallenge = true;
    } else if (canonicalId === 'SCENE_07B_KUERO_INTRO' && beatIndex === 1) {
      speakerActor = 'titan';
      titanClip = 'Intro_Taunt_Kuero';
      sirisClip = 'Idle_Combat';
    } else if (canonicalId === 'SCENE_07C_GORTOEL_INTRO' && beatIndex === 1) {
      speakerActor = 'titan';
      titanClip = 'Intro_Taunt_Gortoel';
      sirisClip = 'Equip_Shield_Brace';
    } else if (canonicalId === 'SCENE_07D_EALOSEUM' && beatIndex === 2) {
      speakerActor = 'titan';
      titanClip = 'Intro_Taunt_Ealoseum';
      sirisClip = 'Draw_Unsheathe';
    } else if (canonicalId === 'SCENE_08A_ZEROMECH_INTRO' && beatIndex === 0) {
      speakerActor = 'titan';
      titanClip = 'Intro_Taunt_ZeroMech';
      sirisClip = 'Draw_Unsheathe';
    } else if (canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM' && beatIndex === cs.beats.length - 1) {
      speakerActor = 'siris';
      sirisClip = 'talk_explain'; // Gazing & gesturing toward Planet Earth & Shattered Moon ("Look at what he guards...")
      titanClip = 'Death_Collapse';
    } else if (beat.kind === 'diegetic_3d_choice') {
      speakerActor = 'titan';
      titanClip = 'Raidriar_Blade_Skyward';
      sirisClip = 'Dizzy_Stun_Open';
      useRaidriarSkywardChallenge = true;
    } else if (beat.kind === 'fade_black') {
      sirisClip = 'Death_Collapse';
      titanClip = 'idle_marshal_stand';
    } else if (beat.kind === 'roll_credits') {
      sirisClip = 'idle_marshal_stand';
      titanClip = canonicalId === 'SCENE_05A_ENDING_A_COMPLIANCE' ? 'idle_marshal_stand' : 'Death_Collapse';
    }

    const sirisClipFallbacks = Object.freeze(
      sirisClip === 'Idle_Combat' ? ['Idle_Combat'] : [sirisClip, 'Idle_Combat']
    );
    const titanClipFallbacks = useRaidriarSkywardChallenge
      ? RAIDRIAR_BLADE_SKYWARD_FALLBACKS
      : String(titanClip).startsWith('Intro_Taunt_')
        ? Object.freeze([titanClip, 'Intro_Taunt', 'Idle_Combat'])
        : Object.freeze(titanClip === 'Idle_Combat' ? ['Idle_Combat'] : [titanClip, 'Idle_Combat']);

    const speakerGestureClip = speakerActor === 'siris' ? sirisClip : titanClip;
    const listenerIdleClip = speakerActor === 'siris' ? titanClip : sirisClip;
    const speakerClipFallbacks = speakerActor === 'siris' ? sirisClipFallbacks : titanClipFallbacks;

    // Cycle 14: Beat-Synced Cutscene Lighting Moods & Storm Lightning Flash Triggers!
    let beatLightingMood = 'THRONE_COBALT_STORM';
    let stormFlashTrigger = false;
    let thematicCue = null;

    if (
      canonicalId === 'SCENE_07B_KUERO_INTRO' ||
      canonicalId === 'SCENE_07C_GORTOEL_INTRO' ||
      canonicalId === 'SCENE_07D_EALOSEUM'
    ) {
      beatLightingMood = 'SOUL_CELL_EMERALD_CYAN';
    } else if (canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM') {
      beatLightingMood = 'HOLOGRAPHIC_DAWN_SWELL';
      if (beatIndex === cs.beats.length - 1) thematicCue = 'LOOK_AT_WHAT_HE_GUARDS';
    } else if (canonicalId === 'SCENE_06_ENDING_B_USURPER') {
      beatLightingMood = 'BEACON_CRIMSON_GOLD';
    } else if (canonicalId === 'SCENE_07A_OBELISK_ACTIVATE') {
      beatLightingMood = 'OBELISK_CYAN_SEAL';
    } else if (canonicalId === 'SCENE_08A_ZEROMECH_INTRO' || canonicalId === 'SCENE_08B_ARCHARIN_REVEAL') {
      beatLightingMood = 'REBIRTH_STEEL_CRYO';
    } else if (beat.voiceLineId === 'vo_03_cliff_avenge_vow') {
      // "Father, I will avenge you."
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'FATHER_I_WILL_AVENGE_YOU';
    } else if (canonicalId === 'SCENE_04A_THRONE_CONFRONTATION_FIRST' && beat.voiceLineId === 'vo_08_raidriar_cycle') {
      // `gold_04` Throne Confrontation ("Your bloodline ends here" / "So, the cycle continues...")
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'YOUR_BLOODLINE_ENDS_HERE';
    } else if (canonicalId === 'SCENE_04A_THRONE_CONFRONTATION_FIRST' && beat.voiceLineId === 'vo_10_raidriar_kill_a_god') {
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'KILL_A_GOD_CHALLENGE';
    } else if (canonicalId === 'SCENE_04B_THRONE_CONFRONTATION_REBORN' && beat.voiceLineId === 'vo_12_raidriar_death_cannot_hold') {
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'DEATH_CANNOT_HOLD_ME';
    } else if (beat.voiceLineId === 'vo_17_raidriar_then_die') {
      // "Then die like all the rest!"
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'THEN_DIE_LIKE_ALL_THE_REST';
    } else if (canonicalId === 'SCENE_01_PROLOGUE_INTRO' && beatIndex === 0) {
      beatLightingMood = 'STORM_TEMPEST_CLIMAX';
      stormFlashTrigger = true;
      thematicCue = 'PROLOGUE_THRONE_CHALLENGE';
    }

    const startSec = cursorSec;
    const endSec = Number((cursorSec + durationSec).toFixed(4));
    cursorSec = endSec;

    return Object.freeze({
      sceneId: canonicalId,
      beatIndex,
      kind: beat.kind,
      voiceLineId: beat.voiceLineId || null,
      audioPath: vl?.audioPath || null,
      cueOffsetSec,
      voiceDurationSec: vl?.durationSec ?? null,
      voTailMarginSec: vl ? Number((durationSec - (cueOffsetSec + vl.durationSec)).toFixed(4)) : null,
      pangeanText: vl?.pangeanText || '',
      englishSubtitle: vl?.englishSubtitle || '',
      thematicCue,
      subtitle:
        canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM' && beatIndex === cs.beats.length - 1
          ? 'Look at what he guards...'
          : (vl?.englishSubtitle || vl?.pangeanText || ''),
      startSec,
      endSec,
      durationSec,
      eyeStart: Object.freeze(baseEye),
      eyeEnd: Object.freeze(eyeEnd),
      lookAt: Object.freeze(baseLook),
      rightAxis: Object.freeze([right[0], right[1], right[2]]),
      baseFovDeg,
      dollyPushMeters,
      lateralDriftMeters,
      fovBreathAmplitudeDeg,
      fovBreathSign,
      speakerActor,
      listenerActor: speakerActor === 'siris' ? 'titan' : 'siris',
      speakerGestureClip,
      listenerIdleClip,
      speakerClipFallbacks,
      sirisClip,
      titanClip,
      sirisClipFallbacks,
      titanClipFallbacks,
      beatLightingMood,
      stormFlashTrigger,
      stormFlashDurationSec: stormFlashTrigger ? 0.46 : 0.0,
      choices: beat.choices ? Object.freeze(beat.choices.map((c) => Object.freeze({ ...c }))) : null,
    });
  });

  return Object.freeze({
    sceneId: canonicalId,
    beatCount: compiledBeats.length,
    totalDurationSec: cursorSec,
    beats: Object.freeze(compiledBeats),
  });
}

/**
 * Canonical Continental Landmass Envelopes `(latDeg, lonDeg)` for the 3D Holographic Planet Earth
 * (`SCENE_08C` & `SCENE_06`), covering Americas, Greenland, Europe, Africa, Eurasia/India, and Australia.
 */
export const HOLOGRAM_CONTINENT_REGIONS = Object.freeze([
  Object.freeze({ id: 'NORTH_AMERICA', latCenter: 44, lonCenter: -48, latRadius: 21, lonRadius: 24 }),
  Object.freeze({ id: 'CENTRAL_AMERICA', latCenter: 19, lonCenter: -40, latRadius: 9, lonRadius: 9 }),
  Object.freeze({ id: 'SOUTH_AMERICA', latCenter: -16, lonCenter: -26, latRadius: 25, lonRadius: 14 }),
  Object.freeze({ id: 'GREENLAND', latCenter: 68, lonCenter: -18, latRadius: 9, lonRadius: 12 }),
  Object.freeze({ id: 'EUROPE', latCenter: 49, lonCenter: 14, latRadius: 12, lonRadius: 18 }),
  Object.freeze({ id: 'AFRICA_NORTH', latCenter: 18, lonCenter: 16, latRadius: 14, lonRadius: 20 }),
  Object.freeze({ id: 'AFRICA_SOUTH', latCenter: -12, lonCenter: 22, latRadius: 19, lonRadius: 12 }),
  Object.freeze({ id: 'EURASIA_MAIN', latCenter: 50, lonCenter: 68, latRadius: 18, lonRadius: 38 }),
  Object.freeze({ id: 'INDIA_ARABIA', latCenter: 22, lonCenter: 56, latRadius: 13, lonRadius: 18 }),
  Object.freeze({ id: 'EAST_ASIA_JAPAN', latCenter: 34, lonCenter: 108, latRadius: 16, lonRadius: 18 }),
  Object.freeze({ id: 'AUSTRALIA', latCenter: -25, lonCenter: 132, latRadius: 11, lonRadius: 16 }),
]);

/**
 * Canonical 8 Crimson-Gold Deathless Citadel Beacon Coordinates (`SCENE_06_ENDING_B_USURPER`).
 */
export const CITADEL_BEACON_PINS = Object.freeze([
  Object.freeze({ id: 'beacon_lantimor', label: 'Citadel of Lantimor', latDeg: 42, lonDeg: 12, colorHex: '#FF6A24' }),
  Object.freeze({ id: 'beacon_americas_n', label: 'Western Spire', latDeg: 40, lonDeg: -46, colorHex: '#FFD24C' }),
  Object.freeze({ id: 'beacon_americas_s', label: 'Andean Vault', latDeg: -15, lonDeg: -26, colorHex: '#FF6A24' }),
  Object.freeze({ id: 'beacon_africa', label: 'Sands of Ausar', latDeg: 16, lonDeg: 18, colorHex: '#FFD24C' }),
  Object.freeze({ id: 'beacon_south_africa', label: 'Southern Bastion', latDeg: -18, lonDeg: 23, colorHex: '#FF6A24' }),
  Object.freeze({ id: 'beacon_eurasia', label: 'Northern Keep', latDeg: 54, lonDeg: 58, colorHex: '#FFD24C' }),
  Object.freeze({ id: 'beacon_east_asia', label: 'Eastern Sanctuary', latDeg: 34, lonDeg: 104, colorHex: '#FF6A24' }),
  Object.freeze({ id: 'beacon_oceania', label: 'Outland Citadel', latDeg: -25, lonDeg: 132, colorHex: '#FFD24C' }),
]);

/**
 * Evaluates whether `(latDeg, lonDeg)` falls on a raised `#40F4FF` 3D continent landmass.
 */
export function isHologramContinentLatLon(latDeg, lonDeg) {
  const latR = (latDeg * Math.PI) / 180;
  const lonR = (lonDeg * Math.PI) / 180;
  const coastNoise =
    0.14 * Math.sin(latR * 7.0 + lonR * 5.0) +
    0.09 * Math.cos(latR * 13.0 - lonR * 11.0);

  for (const reg of HOLOGRAM_CONTINENT_REGIONS) {
    let dLon = lonDeg - reg.lonCenter;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    const dLat = latDeg - reg.latCenter;
    const normDist = Math.hypot(dLat / reg.latRadius, dLon / reg.lonRadius);
    if (normDist <= 1.0 + coastNoise) {
      return true;
    }
  }
  return false;
}

/**
 * Rule-of-Thirds Over-The-Shoulder (OTS) Camera & Blocking Table across all 18 canonical cutscenes.
 * Guarantees Siris sits cleanly in the left (`18%..33%`) or right (`67%..82%`) third while the opponent
 * Titan, Throne, and 3D Stage Props sit completely unobstructed in the opposite two-thirds!
 */
export const CUTSCENE_OTS_CINEMATOGRAPHY = Object.freeze({
  SCENE_01_PROLOGUE_INTRO: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.06, 1.56, 2.68]),
    lookAt: Object.freeze([-0.06, 1.34, -0.95]),
    fov: 43,
    sirisPos: Object.freeze([-0.62, 0.0, 1.28]),
    titanPos: Object.freeze([0.36, 0.0, -1.55]),
  }),
  SCENE_01_EXECUTION: Object.freeze({
    otsSide: 'PROFILE_WIDE',
    eye: Object.freeze([1.48, 1.38, 1.18]),
    lookAt: Object.freeze([0.0, 1.18, -0.35]),
    fov: 40,
    sirisPos: Object.freeze([-0.10, 0.0, 0.42]),
    titanPos: Object.freeze([0.12, 0.0, -0.95]),
  }),
  SCENE_02_BLOODLINE_VOW: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.18, 1.38, 7.65]),
    lookAt: Object.freeze([0.22, 4.65, -14.5]),
    fov: 52,
    sirisPos: Object.freeze([-0.95, 0.0, 5.20]),
    titanPos: null,
  }),
  SCENE_03_PLAYER_DEATH_MIDCASTLE: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.12, 1.48, 2.25]),
    lookAt: Object.freeze([-0.04, 1.18, -0.75]),
    fov: 42,
    sirisPos: Object.freeze([-0.54, 0.0, 0.85]),
    titanPos: Object.freeze([0.34, 0.0, -1.05]),
  }),
  SCENE_04A_THRONE_CONFRONTATION_FIRST: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.08, 1.56, 2.68]),
    lookAt: Object.freeze([-0.04, 1.32, -0.95]),
    fov: 43,
    sirisPos: Object.freeze([-0.64, 0.0, 1.25]),
    titanPos: Object.freeze([0.40, 0.0, -1.55]),
  }),
  SCENE_04B_THRONE_CONFRONTATION_REBORN: Object.freeze({
    otsSide: 'RIGHT_THIRD',
    eye: Object.freeze([-0.08, 1.56, 2.62]),
    lookAt: Object.freeze([0.04, 1.32, -0.92]),
    fov: 43,
    sirisPos: Object.freeze([0.64, 0.0, 1.22]),
    titanPos: Object.freeze([-0.40, 0.0, -1.50]),
  }),
  SCENE_04C_THRONE_PLAYER_DEFEAT: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.10, 1.48, 2.32]),
    lookAt: Object.freeze([-0.02, 1.22, -0.85]),
    fov: 42,
    sirisPos: Object.freeze([-0.58, 0.0, 0.92]),
    titanPos: Object.freeze([0.38, 0.0, -1.25]),
  }),
  SCENE_05_JOIN_ME_DISARM_PROMPT: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.08, 1.56, 2.52]),
    lookAt: Object.freeze([0.02, 1.16, -0.78]),
    fov: 43,
    sirisPos: Object.freeze([-0.64, 0.0, 1.15]),
    titanPos: Object.freeze([0.42, 0.0, -1.35]),
  }),
  SCENE_05A_ENDING_A_COMPLIANCE: Object.freeze({
    otsSide: 'RIGHT_THIRD',
    eye: Object.freeze([-0.08, 1.54, 2.48]),
    lookAt: Object.freeze([0.02, 1.28, -0.85]),
    fov: 43,
    sirisPos: Object.freeze([0.62, 0.0, 1.12]),
    titanPos: Object.freeze([-0.38, 0.0, -1.32]),
  }),
  SCENE_05B_REFUSE_JOIN_PHASE_2: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.08, 1.52, 2.48]),
    lookAt: Object.freeze([0.0, 1.26, -0.82]),
    fov: 42,
    sirisPos: Object.freeze([-0.62, 0.0, 1.12]),
    titanPos: Object.freeze([0.40, 0.0, -1.32]),
  }),
  SCENE_06_ENDING_B_USURPER: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.12, 1.66, 2.82]),
    lookAt: Object.freeze([0.04, 1.62, -1.25]),
    fov: 45,
    sirisPos: Object.freeze([-0.68, 0.0, 1.15]),
    titanPos: Object.freeze([0.76, 0.0, -1.05]),
  }),
  SCENE_07A_OBELISK_ACTIVATE: Object.freeze({
    otsSide: 'RIGHT_THIRD',
    eye: Object.freeze([-0.12, 1.62, 1.45]),
    lookAt: Object.freeze([-0.04, 1.42, -1.50]),
    fov: 46,
    sirisPos: Object.freeze([0.64, 0.22, -0.15]),
    titanPos: null,
  }),
  SCENE_07B_KUERO_INTRO: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.06, 1.52, 2.38]),
    lookAt: Object.freeze([-0.02, 1.34, -0.95]),
    fov: 42,
    sirisPos: Object.freeze([-0.58, 0.0, 1.05]),
    titanPos: Object.freeze([0.34, 0.0, -1.30]),
  }),
  SCENE_07C_GORTOEL_INTRO: Object.freeze({
    otsSide: 'RIGHT_THIRD',
    eye: Object.freeze([-0.08, 1.26, 2.65]),
    lookAt: Object.freeze([0.04, 1.82, -1.55]),
    fov: 47,
    sirisPos: Object.freeze([0.64, 0.0, 1.18]),
    titanPos: Object.freeze([-0.34, 0.0, -1.68]),
  }),
  SCENE_07D_EALOSEUM: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.06, 1.52, 2.38]),
    lookAt: Object.freeze([-0.02, 1.40, -1.05]),
    fov: 42,
    sirisPos: Object.freeze([-0.58, 0.0, 1.05]),
    titanPos: Object.freeze([0.36, 0.0, -1.35]),
  }),
  SCENE_08A_ZEROMECH_INTRO: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.08, 1.32, 2.75]),
    lookAt: Object.freeze([-0.02, 1.95, -1.55]),
    fov: 48,
    sirisPos: Object.freeze([-0.66, 0.0, 1.22]),
    titanPos: Object.freeze([0.34, 0.0, -1.68]),
  }),
  SCENE_08B_ARCHARIN_REVEAL: Object.freeze({
    otsSide: 'RIGHT_THIRD',
    eye: Object.freeze([-0.06, 1.52, 2.42]),
    lookAt: Object.freeze([0.02, 1.38, -1.10]),
    fov: 42,
    sirisPos: Object.freeze([0.60, 0.0, 1.08]),
    titanPos: Object.freeze([-0.36, 0.0, -1.42]),
  }),
  SCENE_08C_EARTH_MOON_HOLOGRAM: Object.freeze({
    otsSide: 'LEFT_THIRD',
    eye: Object.freeze([0.14, 1.62, 2.78]),
    lookAt: Object.freeze([0.16, 1.72, -0.75]),
    fov: 47,
    sirisPos: Object.freeze([-0.82, 0.0, 0.78]),
    titanPos: Object.freeze([1.08, 0.0, -0.35]),
  }),
});

/**
 * Projects a 3D world point `[x, y, z]` into normalized `[0..1, 0..1]` viewport coordinates
 * and computes perpendicular 3D ray distance from `eye -> targetPoint` to `occluderCenter` in XZ/3D.
 */
export function evaluateSightlineAndProjection({
  eye,
  lookAt,
  fovDeg = 43,
  aspect = 16 / 9,
  worldPoint,
  sirisPos = null,
}) {
  const fwd = Vec3.normalize(Vec3.create(), Vec3.sub(Vec3.create(), lookAt, eye));
  const right = Vec3.normalize(Vec3.create(), Vec3.cross(Vec3.create(), fwd, [0, 1, 0]));
  const up = Vec3.cross(Vec3.create(), right, fwd);

  const rel = Vec3.sub(Vec3.create(), worldPoint, eye);
  const xc = Vec3.dot(rel, right);
  const yc = Vec3.dot(rel, up);
  const zc = Vec3.dot(rel, fwd);
  const fovScale = 1.0 / Math.tan(((fovDeg * 0.5) * Math.PI) / 180);
  const ndcX = zc > 0.05 ? (xc / zc) * (fovScale / aspect) : 0;
  const ndcY = zc > 0.05 ? (yc / zc) * fovScale : 0;

  let rayClearanceFromSirisM = Infinity;
  if (sirisPos) {
    const rayDirXZ = [worldPoint[0] - eye[0], worldPoint[2] - eye[2]];
    const rayLen = Math.hypot(rayDirXZ[0], rayDirXZ[1]) || 1.0;
    const toSirisXZ = [sirisPos[0] - eye[0], sirisPos[2] - eye[2]];
    const t = Math.max(0, Math.min(rayLen, (toSirisXZ[0] * rayDirXZ[0] + toSirisXZ[1] * rayDirXZ[1]) / rayLen));
    const closestX = eye[0] + (rayDirXZ[0] / rayLen) * t;
    const closestZ = eye[2] + (rayDirXZ[1] / rayLen) * t;
    rayClearanceFromSirisM = Math.hypot(sirisPos[0] - closestX, sirisPos[2] - closestZ);
  }

  return {
    visible: zc > 0.05,
    screenX: ndcX * 0.5 + 0.5,
    screenY: 0.5 - ndcY * 0.5,
    depthM: zc,
    rayClearanceFromSirisM,
  };
}

/**
 * Declarative 3D stage prop descriptors per iconic cutscene (`SCENE_02`, `SCENE_04*`, `SCENE_05*`, `SCENE_06`, `SCENE_07A`, `SCENE_08C`).
 */
export const CUTSCENE_STAGE_PROPS = Object.freeze({
  SCENE_02_BLOODLINE_VOW: Object.freeze([
    Object.freeze({
      propId: 'prop_scene02_vow_infinity_blade_pedestal',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.58, 0.96, 3.65]),
      rotationEuler: Object.freeze([Math.PI, 0.38, 0.08]),
      scale: 1.08,
      pedestalStoneRadius: 0.34,
      pedestalStoneHeight: 0.22,
      emissiveColor: Object.freeze([0.26, 0.86, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.82, 0.34]),
      description: 'Ancestral Infinity Blade gleaming beside open Gothic bridge balustrade facing Lantimor Belfry Spire',
    }),
  ]),

  SCENE_04A_THRONE_CONFRONTATION_FIRST: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04a_throne_pedestal_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.04, 0.96, -0.22]),
      rotationEuler: Object.freeze([Math.PI, 0.12, 0.0]),
      scale: 1.12,
      pedestalStoneRadius: 0.38,
      pedestalStoneHeight: 0.24,
      emissiveColor: Object.freeze([0.30, 0.90, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.84, 0.36]),
      description: 'Pedestal Infinity Blade gleaming unobstructed between Siris and Raidriar in the Throne Sanctuary',
    }),
  ]),

  SCENE_04B_THRONE_CONFRONTATION_REBORN: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04b_throne_pedestal_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([-0.04, 0.96, -0.22]),
      rotationEuler: Object.freeze([Math.PI, -0.24, 0.05]),
      scale: 1.10,
      pedestalStoneRadius: 0.38,
      pedestalStoneHeight: 0.24,
      emissiveColor: Object.freeze([0.30, 0.90, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.84, 0.36]),
      description: 'Infinity Blade gleaming unobstructed between Siris and Reborn Raidriar',
    }),
  ]),

  SCENE_04C_THRONE_PLAYER_DEFEAT: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04c_judgment_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.06, 0.92, -0.18]),
      rotationEuler: Object.freeze([Math.PI - 0.14, 0.32, 0.06]),
      scale: 1.08,
      pedestalStoneRadius: 0.34,
      pedestalStoneHeight: 0.18,
      emissiveColor: Object.freeze([0.28, 0.86, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.78, 0.30]),
      description: 'The Infinity Blade planted beside fallen Siris in the Throne Sanctuary',
    }),
  ]),

  SCENE_05_JOIN_ME_DISARM_PROMPT: Object.freeze([
    Object.freeze({
      propId: 'prop_scene05_fallen_infinity_blade',
      kind: 'FALLEN_INFINITY_BLADE',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.08, 0.11, 0.05]),
      rotationEuler: Object.freeze([Math.PI * 0.47, 0.58, 0.18]),
      scale: 1.12,
      emissiveColor: Object.freeze([0.34, 0.92, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.85, 0.36]),
      interactiveChoiceId: 'CHOICE_RECLAIM_SWORD',
      description: 'Fallen gleaming blade resting unobstructed on the sunlit flagstones between Siris and Raidriar',
    }),
  ]),

  SCENE_05A_ENDING_A_COMPLIANCE: Object.freeze([
    Object.freeze({
      propId: 'prop_scene05a_throne_oath_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([-0.04, 0.94, -0.22]),
      rotationEuler: Object.freeze([Math.PI, -0.30, 0.0]),
      scale: 1.10,
      pedestalStoneRadius: 0.36,
      pedestalStoneHeight: 0.24,
      emissiveColor: Object.freeze([0.26, 0.84, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.80, 0.32]),
      description: 'Pedestal Infinity Blade standing unobstructed before the Throne as Siris joins Raidriar',
    }),
  ]),

  SCENE_05B_REFUSE_JOIN_PHASE_2: Object.freeze([
    Object.freeze({
      propId: 'prop_scene05b_reclaimed_blade_glint',
      kind: 'FALLEN_INFINITY_BLADE',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.06, 0.11, 0.02]),
      rotationEuler: Object.freeze([Math.PI * 0.44, 0.42, 0.16]),
      scale: 1.10,
      emissiveColor: Object.freeze([0.38, 0.94, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.86, 0.38]),
      description: 'Fallen gleaming blade snatched from the Throne flagstones as Siris defies Raidriar',
    }),
  ]),

  SCENE_06_ENDING_B_USURPER: Object.freeze([
    Object.freeze({
      propId: 'prop_scene06_throne_console_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.08, 1.02, -1.25]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.12,
      pedestalStoneRadius: 0.42,
      pedestalStoneHeight: 0.30,
      emissiveColor: Object.freeze([0.28, 0.92, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.72, 0.24]),
      description: 'Infinity Blade slotted into the Throne Sanctuary holographic console',
    }),
    Object.freeze({
      propId: 'prop_scene06_citadel_beacons_hologram',
      kind: 'CITADEL_BEACONS_HOLOGRAM',
      modelPath: null,
      hologramMode: 'BEACONS',
      position: Object.freeze([0.08, 2.02, -1.25]),
      globeRadius: 0.62,
      oceanShellOpacity: 0.24,
      continentColorHex: '#40F4FF',
      continentElevationScale: 1.028,
      latitudeRingCount: 5,
      longitudeMeridianCount: 6,
      beaconCount: 8,
      beaconPins: CITADEL_BEACON_PINS,
      spinSpeedRadPerSec: 0.38,
      emissiveColor: Object.freeze([0.25, 0.96, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.42, 0.14]),
      description: 'Translucent Sapphire/Continent Holographic Globe with Meridians & 8 Crimson-Gold Citadel Beacon Pins',
    }),
  ]),

  SCENE_07A_OBELISK_ACTIVATE: Object.freeze([
    Object.freeze({
      propId: 'prop_scene07a_dungeon_obelisk',
      kind: 'OBELISK_PEDESTAL',
      modelPath: 'assets/models/props/prop_obelisk.glb',
      position: Object.freeze([0.0, 0.22, -1.50]),
      rotationEuler: Object.freeze([0.0, 0.0, 0.0]),
      scale: 1.0,
      emissiveColor: Object.freeze([0.20, 0.90, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.82, 0.34]),
      description: 'Ancient subterranean Obelisk monolith in NODE_14A',
    }),
    Object.freeze({
      propId: 'prop_scene07a_slotted_infinity_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.0, 1.48, -1.50]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.08,
      emissiveColor: Object.freeze([0.32, 0.96, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.86, 0.38]),
      description: 'The Infinity Blade plunged hilt-up into the Obelisk keyway',
    }),
    Object.freeze({
      propId: 'prop_scene07a_obelisk_activation_beam',
      kind: 'OBELISK_ACTIVATION_BEAM',
      modelPath: null,
      position: Object.freeze([0.0, 0.22, -1.50]),
      beamRadius: 0.22,
      outerHaloRadius: 0.54,
      beamHeight: 4.65,
      floorVeinCount: 3,
      emissiveColor: Object.freeze([0.20, 0.92, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.84, 0.34]),
      description: 'Glowing cyan/gold Infinity Blade slot activation column & 3 Soul Cell floor veins in NODE_14A',
    }),
  ]),

  SCENE_08C_EARTH_MOON_HOLOGRAM: Object.freeze([
    Object.freeze({
      propId: 'prop_scene08c_awakened_blade_pedestal',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.0, 0.92, -0.78]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.10,
      pedestalStoneRadius: 0.42,
      pedestalStoneHeight: 0.28,
      emissiveColor: Object.freeze([0.30, 0.95, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.86, 0.40]),
      description: 'Fully awakened Infinity Blade anchored in the Rebirth Console',
    }),
    Object.freeze({
      propId: 'prop_scene08c_earth_shattered_moon_hologram',
      kind: 'PLANETARY_EARTH_MOON_HOLOGRAM',
      modelPath: null,
      hologramMode: 'EARTH_MOON',
      position: Object.freeze([0.0, 1.92, -0.78]),
      originStart: Object.freeze([0.0, 1.28, -0.78]),
      originPeak: Object.freeze([0.0, 1.96, -0.78]),
      riseDurationSec: 2.4,
      earthRadius: 0.62,
      oceanShellOpacity: 0.24,
      oceanColorHex: '#0A2C5E',
      continentColorHex: '#40F4FF',
      continentElevationScale: 1.028,
      continentRegions: HOLOGRAM_CONTINENT_REGIONS,
      latitudeRingCount: 5,
      longitudeMeridianCount: 6,
      earthSpinRadPerSec: 0.44,
      moonOrbitRadius: 1.02,
      moonRadius: 0.24,
      moonCrescentCraterScar: Object.freeze({
        fractureNormal: Object.freeze([0.68, 0.42, 0.59]),
        craterDepthScale: 0.56,
        scarCoreHex: '#091326',
        scarRimHex: '#40F4FF',
      }),
      moonOrbitRadPerSec: 0.36,
      shatteredMoonShardCount: 9,
      emissiveColor: Object.freeze([0.25, 0.96, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.82, 0.32]),
      narrativeBeatCaption: 'Look at what he guards...',
      description:
        'Translucent Sapphire Ocean (0.24) + Raised #40F4FF 3D Continents + Meridian Wireframe Rings + Crescent Shattered Moon w/ Dark Crater Scar & 9 Debris Shards',
    }),
  ]),
});

const PREFIX_ALIASES = Object.freeze({
  SCENE_01: 'SCENE_01_PROLOGUE_INTRO',
  SCENE_02: 'SCENE_02_BLOODLINE_VOW',
  SCENE_03: 'SCENE_03_PLAYER_DEATH_MIDCASTLE',
  SCENE_04: 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
  SCENE_04_THRONE_CONFRONTATION: 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
  SCENE_05: 'SCENE_05_JOIN_ME_DISARM_PROMPT',
  SCENE_05_JOIN_ME_CHOICE: 'SCENE_05_JOIN_ME_DISARM_PROMPT',
  SCENE_05B_REFUSE_JOIN: 'SCENE_05B_REFUSE_JOIN_PHASE_2',
  SCENE_06: 'SCENE_06_ENDING_B_USURPER',
  SCENE_07A: 'SCENE_07A_OBELISK_ACTIVATE',
  SCENE_07B: 'SCENE_07B_KUERO_INTRO',
  SCENE_07C: 'SCENE_07C_GORTOEL_INTRO',
  SCENE_07D: 'SCENE_07D_EALOSEUM',
  SCENE_08A: 'SCENE_08A_ZEROMECH_INTRO',
  SCENE_08B: 'SCENE_08B_ARCHARIN_REVEAL',
  SCENE_08C: 'SCENE_08C_EARTH_MOON_HOLOGRAM',
});

export function resolveCanonicalCutsceneId(sceneIdOrSpec) {
  const rawId = typeof sceneIdOrSpec === 'string' ? sceneIdOrSpec : sceneIdOrSpec?.id || '';
  if (CUTSCENES[rawId]) return rawId;
  if (PREFIX_ALIASES[rawId]) return PREFIX_ALIASES[rawId];
  if (rawId === 'SCENE_VOW') return 'SCENE_02_BLOODLINE_VOW';
  const matched = ALL_18_CUTSCENE_IDS.find((id) => id.startsWith(rawId));
  return matched || rawId;
}

export const CINEMA_VIDEO_BASE_DIR = 'assets/video/cutscenes';

export function resolveCinemaCutsceneVideoPath(sceneIdOrSpec) {
  const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
  if (!ALL_18_CUTSCENE_IDS.includes(canonicalId)) return null;
  return `${CINEMA_VIDEO_BASE_DIR}/${canonicalId}.mp4`;
}

export function compileCinemaVideoBeatSchedule(sceneIdOrSpec) {
  const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
  const cs = CUTSCENES[canonicalId];
  if (!cs) return null;
  const veoOverrides = Array.isArray(VEO_CINEMA_BEAT_DURATIONS[canonicalId])
    ? VEO_CINEMA_BEAT_DURATIONS[canonicalId]
    : null;
  const rawPlayableBeats = [];
  for (const rawBeat of cs.beats || []) {
    const kind = rawBeat.kind;
    let dur = 0;
    if (kind === 'dialogue' && rawBeat.voiceLineId && VOICE_LINES[rawBeat.voiceLineId]) {
      const cueOff = typeof rawBeat.cueOffsetSec === 'number' && Number.isFinite(rawBeat.cueOffsetSec) ? Math.max(0, rawBeat.cueOffsetSec) : 0;
      dur = veoOverrides
        ? Math.max(2.0, Number(VOICE_LINES[rawBeat.voiceLineId].durationSec) || 3.0)
        : Number((cueOff + (Number(VOICE_LINES[rawBeat.voiceLineId].durationSec) || 3.0) + MIN_VO_TAIL_MARGIN_SEC).toFixed(4));
    } else if (kind === 'diegetic_3d_choice' && Array.isArray(rawBeat.choices)) {
      dur = 1.8;
    } else if (kind === 'camera_crane' || kind === 'camera_orbit') {
      dur = Math.max(1.6, Number(rawBeat.durationSec) || 2.2);
    } else if (kind === 'gesture' && (Number(rawBeat.durationSec) || 0) > 0) {
      dur = Math.max(1.2, Number(rawBeat.durationSec));
    } else if (kind === 'action' && (Number(rawBeat.durationSec) || 0) > 0) {
      dur = Math.max(1.1, Number(rawBeat.durationSec));
    } else if (kind === 'fade_black') {
      dur = Math.max(0.5, Number(rawBeat.durationSec) || 1.0);
    } else {
      continue;
    }
    rawPlayableBeats.push({
      kind,
      anim: rawBeat.anim || null,
      voiceLineId: rawBeat.voiceLineId || null,
      dur,
    });
  }
  const targetCount = veoOverrides && veoOverrides.length > 0 ? veoOverrides.length : rawPlayableBeats.length;
  const isNativeMaster = NATIVE_AUDIO_VIDEO_SCENES.has(canonicalId);
  const veoSubs = Array.isArray(VEO_CINEMA_SUBTITLES[canonicalId]) ? VEO_CINEMA_SUBTITLES[canonicalId] : null;
  const beats = [];
  let cursor = 0;
  for (let i = 0; i < targetCount; i += 1) {
    const base = rawPlayableBeats[Math.min(i, Math.max(0, rawPlayableBeats.length - 1))] || {
      kind: 'action',
      anim: null,
      voiceLineId: null,
      dur: 2.0,
    };
    const dur = veoOverrides ? veoOverrides[i] : base.dur;
    const rawVoiceId = veoOverrides && veoOverrides.length !== rawPlayableBeats.length && i >= rawPlayableBeats.length
      ? null
      : base.voiceLineId;
    const voiceLineId = isNativeMaster ? null : rawVoiceId;
    const vSub = veoSubs && i < veoSubs.length ? (veoSubs[i] ?? { e: '' }) : null;
    const isEarthMoonReveal =
      canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM' &&
      base.anim === 'PostCredits_EmptyRaidriarPod_ActivateEarthShatteredMoonHologram';
    const subtitle = vSub
      ? (vSub.e ? (vSub.s ? `${vSub.s}: ${vSub.e}` : vSub.e) : '')
      : isEarthMoonReveal
        ? 'Look at what he guards...'
        : (rawVoiceId && VOICE_LINES[rawVoiceId] ? (VOICE_LINES[rawVoiceId].englishSubtitle || VOICE_LINES[rawVoiceId].pangeanText || '') : '');
    const startSec = Number(cursor.toFixed(4));
    const endSec = Number((cursor + dur).toFixed(4));
    cursor = endSec;
    beats.push(
      Object.freeze({
        beatIndex: i,
        kind: base.kind,
        voiceLineId,
        subtitle,
        startSec,
        endSec,
        durationSec: Number(dur.toFixed(4)),
      })
    );
  }
  const vidDur = VEO_CINEMA_VIDEO_DURATIONS[canonicalId] ?? Number((cursor + 0.85).toFixed(4));
  return Object.freeze({
    sceneId: canonicalId,
    videoPath: resolveCinemaCutsceneVideoPath(canonicalId),
    uiDurationSec: Number(cursor.toFixed(4)),
    videoDurationSec: vidDur,
    beatStartOffsetsSec: Object.freeze(beats.map((b) => b.startSec)),
    beats: Object.freeze(beats),
  });
}

export function getCutsceneStageProps(sceneIdOrSpec) {
  const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
  return CUTSCENE_STAGE_PROPS[canonicalId] || Object.freeze([]);
}

/**
 * Complete 18-scene storyboard manifest (`SCENE_01..08C`) pairing every canonical cutscene
 * with its Rule-of-Thirds OTS camera, 3D arena `.glb`, lighting zone, Siris/Titan panoply, and 3D stage props.
 */
export const CUTSCENE_STORYBOARD_SPECS = Object.freeze(
  ALL_18_CUTSCENE_IDS.map((sceneId, index) => {
    const cs = CUTSCENES[sceneId];
    const effectiveNodeId = cs.nodeId || 'NODE_02';
    const node = CASTLE_NODES[effectiveNodeId];
    const stageProps = getCutsceneStageProps(sceneId);
    const otsSpec = CUTSCENE_OTS_CINEMATOGRAPHY[sceneId];

    const playableBeats = cs.beats.filter((b) => b.eyeFrom && b.lookAt);
    let keyBeat = playableBeats[0] || cs.beats[0];
    if (sceneId === 'SCENE_01_EXECUTION') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_02_BLOODLINE_VOW') keyBeat = playableBeats[2] || keyBeat;
    else if (sceneId === 'SCENE_04C_THRONE_PLAYER_DEFEAT') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_05_JOIN_ME_DISARM_PROMPT') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_05A_ENDING_A_COMPLIANCE') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_05B_REFUSE_JOIN_PHASE_2') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_06_ENDING_B_USURPER') keyBeat = playableBeats[2] || keyBeat;
    else if (sceneId === 'SCENE_07A_OBELISK_ACTIVATE') keyBeat = playableBeats[0] || keyBeat;
    else if (sceneId === 'SCENE_07B_KUERO_INTRO') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_07C_GORTOEL_INTRO') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_07D_EALOSEUM') keyBeat = playableBeats[2] || keyBeat;
    else if (sceneId === 'SCENE_08A_ZEROMECH_INTRO') keyBeat = playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_08B_ARCHARIN_REVEAL') keyBeat = playableBeats[5] || playableBeats[1] || keyBeat;
    else if (sceneId === 'SCENE_08C_EARTH_MOON_HOLOGRAM') keyBeat = playableBeats[playableBeats.length - 1] || keyBeat;

    const dialogueBeat =
      cs.beats.find((b) => b.voiceLineId && VOICE_LINES[b.voiceLineId]?.englishSubtitle) ||
      cs.beats.find((b) => b.voiceLineId);
    const vl =
      (keyBeat?.voiceLineId && VOICE_LINES[keyBeat.voiceLineId]) ||
      (dialogueBeat?.voiceLineId && VOICE_LINES[dialogueBeat.voiceLineId]) ||
      null;

    let subtitleLine = vl?.englishSubtitle || '';
    const pangeanLine = vl?.pangeanText || '';
    if (sceneId === 'SCENE_08C_EARTH_MOON_HOLOGRAM') {
      subtitleLine = 'Look at what he guards... — "Tell him I\'ll be waiting."';
    } else if (!subtitleLine && pangeanLine) {
      subtitleLine = pangeanLine;
    } else if (!subtitleLine) {
      subtitleLine = cs.chapterSubtitle;
    }

    let sirisGear = {
      armorModel: 'assets/models/equipment/siris_arm_01.glb',
      helmModel: 'assets/models/equipment/hlm_01.glb',
      weaponModel: 'assets/models/equipment/wpn_01.glb',
      shieldModel: 'assets/models/equipment/shd_01.glb',
    };
    if (!cs.usesPlayerEquippedGear) {
      sirisGear = {
        armorModel: 'assets/models/equipment/siris_arm_05.glb',
        helmModel: 'assets/models/equipment/hlm_22.glb',
        weaponModel: 'assets/models/equipment/wpn_22.glb',
        shieldModel: 'assets/models/equipment/shd_18.glb',
      };
    } else if (sceneId.startsWith('SCENE_04') || sceneId.startsWith('SCENE_05') || sceneId.startsWith('SCENE_06')) {
      sirisGear = {
        armorModel: 'assets/models/equipment/siris_arm_04.glb',
        helmModel: 'assets/models/equipment/hlm_18.glb',
        weaponModel:
          sceneId === 'SCENE_06_ENDING_B_USURPER'
            ? 'assets/models/equipment/wpn_43.glb'
            : 'assets/models/equipment/wpn_10.glb',
        shieldModel: 'assets/models/equipment/shd_09.glb',
      };
    } else if (sceneId.startsWith('SCENE_07') || sceneId.startsWith('SCENE_08')) {
      sirisGear = {
        armorModel: 'assets/models/equipment/siris_arm_06.glb',
        helmModel: 'assets/models/equipment/hlm_23.glb',
        weaponModel: 'assets/models/equipment/wpn_43.glb',
        shieldModel: 'assets/models/equipment/shd_25.glb',
      };
    }

    let titanActor = null;
    if (
      sceneId === 'SCENE_01_PROLOGUE_INTRO' ||
      sceneId === 'SCENE_01_EXECUTION' ||
      sceneId.startsWith('SCENE_04') ||
      sceneId.startsWith('SCENE_05') ||
      sceneId === 'SCENE_06_ENDING_B_USURPER'
    ) {
      titanActor = {
        titanId: 'titan_07',
        bodyModel: 'assets/models/characters/titan_07.glb',
        weaponModel: 'assets/models/equipment/wpn_43.glb',
        shieldModel: 'assets/models/equipment/shd_12.glb',
        offhandModel: null,
        scale: 1.08,
      };
    } else if (sceneId === 'SCENE_03_PLAYER_DEATH_MIDCASTLE') {
      titanActor = {
        titanId: 'titan_15',
        bodyModel: 'assets/models/characters/titan_15.glb',
        weaponModel: 'assets/models/equipment/wpn_15.glb',
        shieldModel: 'assets/models/equipment/shd_05.glb',
        offhandModel: null,
        scale: 1.28,
      };
    } else if (sceneId === 'SCENE_07B_KUERO_INTRO') {
      titanActor = {
        titanId: 'titan_21',
        bodyModel: 'assets/models/characters/titan_21.glb',
        weaponModel: 'assets/models/equipment/wpn_36.glb',
        shieldModel: null,
        offhandModel: 'assets/models/equipment/wpn_36.glb',
        scale: 1.06,
      };
    } else if (sceneId === 'SCENE_07C_GORTOEL_INTRO') {
      titanActor = {
        titanId: 'titan_25',
        bodyModel: 'assets/models/characters/titan_25.glb',
        weaponModel: 'assets/models/equipment/wpn_48.glb',
        shieldModel: null,
        offhandModel: null,
        scale: 1.0,
      };
    } else if (sceneId === 'SCENE_07D_EALOSEUM') {
      titanActor = {
        titanId: 'titan_18',
        bodyModel: 'assets/models/characters/titan_18.glb',
        weaponModel: 'assets/models/equipment/wpn_44.glb',
        shieldModel: null,
        offhandModel: 'assets/models/equipment/wpn_39.glb',
        scale: 1.0,
      };
    } else if (sceneId === 'SCENE_08A_ZEROMECH_INTRO') {
      titanActor = {
        titanId: 'titan_28',
        bodyModel: 'assets/models/characters/titan_28.glb',
        weaponModel: 'assets/models/equipment/wpn_53.glb',
        shieldModel: 'assets/models/equipment/shd_28.glb',
        offhandModel: null,
        scale: 1.0,
      };
    } else if (sceneId === 'SCENE_08B_ARCHARIN_REVEAL' || sceneId === 'SCENE_08C_EARTH_MOON_HOLOGRAM') {
      titanActor = {
        titanId: 'titan_08',
        bodyModel: 'assets/models/characters/titan_08.glb',
        weaponModel: 'assets/models/equipment/wpn_41.glb',
        shieldModel: null,
        offhandModel: 'assets/models/equipment/wpn_42.glb',
        scale: 1.0,
      };
    }

    return Object.freeze({
      storyboardIndex: index + 1,
      sceneId,
      videoPath: `${CINEMA_VIDEO_BASE_DIR}/${sceneId}.mp4`,
      nodeId: effectiveNodeId,
      arenaModelPath: node.modelPath,
      lightingZoneId: node.lightingZoneId,
      chapterTitle: cs.chapterTitle,
      chapterSubtitle: cs.chapterSubtitle,
      pangeanLine,
      subtitleLine,
      keyframeBeat: keyBeat,
      otsCamera: otsSpec,
      sirisGear: Object.freeze(sirisGear),
      titanActor: titanActor ? Object.freeze(titanActor) : null,
      stageProps,
    });
  })
);

/**
 * Builds deterministic shattered-Moon debris shard offsets streaming out of the lunar crater scar.
 */
export function computeShatteredMoonShardPositions(moonCenter, orbitPhaseRad = 0, shardCount = 9) {
  const shards = [];
  for (let i = 0; i < shardCount; i += 1) {
    const u = (i / Math.max(1, shardCount)) * Math.PI * 2 + orbitPhaseRad * 1.35;
    const radial = 0.22 + (i % 3) * 0.11;
    const scarStream = 0.14 + (i / Math.max(1, shardCount)) * 0.28;
    shards.push([
      moonCenter[0] + scarStream + Math.cos(u) * radial * 0.85,
      moonCenter[1] + 0.08 + ((i % 4) - 1.5) * 0.075,
      moonCenter[2] + 0.08 + Math.sin(u) * radial * 0.75,
    ]);
  }
  return shards;
}

/**
 * Optional Three.js helper builder (`threeLib` + `threeScene` when attached):
 * Constructs clean, disposable `THREE.Group` representations with:
 *   - Translucent Sapphire Ocean (`opacity: 0.24`)
 *   - Raised `#40F4FF` 3D Continent Landmass Patches
 *   - Latitude / Longitude Wireframe Meridian Rings
 *   - Crescent Shattered Moon w/ Dark Crater Scar + 9 Orbiting Debris Shards (`EARTH_MOON`)
 *   - 8 Crimson-Gold Deathless Citadel Beacon Pins (`BEACONS`)
 */
export function buildThreeStagePropObject(threeLib, propSpec) {
  if (!threeLib || typeof threeLib.Group !== 'function') return null;
  const root = new threeLib.Group();
  root.name = propSpec.propId;
  root.userData = { propId: propSpec.propId, kind: propSpec.kind };
  if (Array.isArray(propSpec.position) && root.position?.set) {
    root.position.set(propSpec.position[0], propSpec.position[1], propSpec.position[2]);
  }

  const addMesh = (geom, colorArr, opacity = 0.85, wireframe = false, name = '') => {
    if (!geom || typeof threeLib.Mesh !== 'function') return null;
    const MatCtor = threeLib.MeshBasicMaterial || threeLib.MeshStandardMaterial;
    const mat = MatCtor
      ? new MatCtor({
          color:
            typeof threeLib.Color === 'function'
              ? new threeLib.Color(colorArr[0], colorArr[1], colorArr[2])
              : 0x40f4ff,
          transparent: opacity < 1.0,
          opacity,
          wireframe,
        })
      : { dispose() {} };
    const mesh = new threeLib.Mesh(geom, mat);
    if (name) mesh.name = name;
    root.add(mesh);
    return mesh;
  };

  if (propSpec.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM' || propSpec.kind === 'CITADEL_BEACONS_HOLOGRAM') {
    const rEarth = propSpec.earthRadius || propSpec.globeRadius || 0.62;
    const oceanOpacity = propSpec.oceanShellOpacity ?? 0.24;

    if (typeof threeLib.SphereGeometry === 'function') {
      // 1) Deep-Sapphire Translucent Ocean Shell (`opacity: 0.24`)
      addMesh(
        new threeLib.SphereGeometry(rEarth, 28, 20),
        [0.04, 0.18, 0.38],
        oceanOpacity,
        false,
        'holo_translucent_ocean_shell'
      );
      // 2) Raised `#40F4FF` 3D Continent Landmass Shell (`1.028 * rEarth`)
      addMesh(
        new threeLib.SphereGeometry(rEarth * (propSpec.continentElevationScale || 1.028), 24, 16),
        [0.25, 0.96, 1.0],
        0.86,
        false,
        'holo_raised_continents_shell'
      );
    }

    if (typeof threeLib.TorusGeometry === 'function') {
      // 3) Glowing Latitude & Longitude Meridian Wireframe Rings
      const latAnglesDeg = [-55, -27, 0, 27, 55];
      for (let li = 0; li < latAnglesDeg.length; li += 1) {
        const latR = (latAnglesDeg[li] * Math.PI) / 180;
        const ringR = Math.cos(latR) * rEarth * 1.015;
        const m = addMesh(
          new threeLib.TorusGeometry(ringR, 0.006, 6, 40),
          [0.25, 0.96, 1.0],
          0.62,
          false,
          `holo_latitude_ring_${li}`
        );
        if (m) m.position?.set?.(0, Math.sin(latR) * rEarth * 1.015, 0);
      }
      for (let mi = 0; mi < (propSpec.longitudeMeridianCount || 6); mi += 1) {
        addMesh(
          new threeLib.TorusGeometry(rEarth * 1.016, 0.0055, 6, 40),
          [0.25, 0.96, 1.0],
          0.48,
          false,
          `holo_meridian_ring_${mi}`
        );
      }
      // Outer Golden Astrolabe Ring
      addMesh(
        new threeLib.TorusGeometry(rEarth * 1.30, 0.014, 8, 48),
        propSpec.goldAccentColor || [1.0, 0.82, 0.32],
        0.84,
        false,
        'holo_orbital_gold_ring'
      );
    }

    if (propSpec.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM' && typeof threeLib.SphereGeometry === 'function') {
      // 4) Crescent Shattered Moon + Dark Crater Scar + 9 Debris Shards
      const moonR = propSpec.moonRadius || 0.24;
      const orbitR = propSpec.moonOrbitRadius || 1.02;
      const moonMesh = addMesh(
        new threeLib.SphereGeometry(moonR, 18, 14),
        [0.52, 0.92, 1.0],
        0.88,
        false,
        'holo_crescent_shattered_moon'
      );
      if (moonMesh) moonMesh.position?.set?.(orbitR, 0.26, 0.10);

      const craterScar = addMesh(
        new threeLib.SphereGeometry(moonR * 0.56, 10, 8),
        [0.04, 0.08, 0.16],
        0.95,
        false,
        'holo_moon_dark_crater_scar'
      );
      if (craterScar) craterScar.position?.set?.(orbitR + moonR * 0.52, 0.26 + moonR * 0.32, 0.10 + moonR * 0.36);

      const shardOffsets = computeShatteredMoonShardPositions([orbitR, 0.26, 0.10], 0, propSpec.shatteredMoonShardCount || 9);
      shardOffsets.forEach((sp, idx) => {
        const sh = addMesh(
          new threeLib.SphereGeometry(0.032 + (idx % 3) * 0.012, 6, 5),
          idx % 2 === 0 ? [0.25, 0.96, 1.0] : [1.0, 0.80, 0.28],
          0.92,
          false,
          `holo_moon_debris_shard_${idx}`
        );
        if (sh) sh.position?.set?.(sp[0], sp[1], sp[2]);
      });
    } else if (propSpec.kind === 'CITADEL_BEACONS_HOLOGRAM' && typeof threeLib.CylinderGeometry === 'function') {
      // 5) 8 Crimson-Gold Deathless Citadel Beacon Pins
      for (const pin of CITADEL_BEACON_PINS) {
        const latR = (pin.latDeg * Math.PI) / 180;
        const lonR = (pin.lonDeg * Math.PI) / 180;
        const px = Math.cos(latR) * Math.sin(lonR) * rEarth * 1.08;
        const py = Math.sin(latR) * rEarth * 1.08;
        const pz = Math.cos(latR) * Math.cos(lonR) * rEarth * 1.08;
        const pinMesh = addMesh(
          new threeLib.CylinderGeometry(0.014, 0.004, 0.14, 8),
          [1.0, 0.42, 0.14],
          0.95,
          false,
          pin.id
        );
        if (pinMesh) pinMesh.position?.set?.(px, py, pz);
      }
    }
  } else if (propSpec.kind === 'OBELISK_ACTIVATION_BEAM') {
    if (typeof threeLib.CylinderGeometry === 'function') {
      const r = propSpec.beamRadius || 0.22;
      const h = propSpec.beamHeight || 4.65;
      const beamMesh = addMesh(
        new threeLib.CylinderGeometry(r * 0.72, r, h, 20, 1, true),
        propSpec.emissiveColor || [0.20, 0.92, 1.0],
        0.62,
        false,
        'obelisk_cyan_beam_column'
      );
      if (beamMesh) beamMesh.position?.set?.(0, h * 0.5, 0);
    }
  } else if (propSpec.kind === 'INFINITY_BLADE_PEDESTAL' || propSpec.kind === 'FALLEN_INFINITY_BLADE') {
    if (typeof threeLib.CylinderGeometry === 'function') {
      addMesh(
        new threeLib.CylinderGeometry(0.035, 0.02, 1.18, 8),
        propSpec.emissiveColor || [0.30, 0.90, 1.0],
        0.92,
        false,
        'infinity_blade_stage_proxy'
      );
    }
  }

  return root;
}

/**
 * Exhaustive 33/33 Canonical Pangean Voiceover Catalog, Beat Duration Sync & Subtitle Auditor.
 */
export function auditAll33VoiceLinesCatalog(voiceLinesJson = null) {
  const voiceIds = Object.keys(VOICE_LINES);
  const cutsceneBeatMap = new Map();

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const tl = compileCutsceneBeatTimeline(sceneId);
    for (const beat of tl.beats) {
      if (!beat.voiceLineId) continue;
      const vl = VOICE_LINES[beat.voiceLineId];
      if (!vl) {
        throw new Error(`Cutscene ${sceneId} beat ${beat.beatIndex} references unknown voiceLineId ${beat.voiceLineId}`);
      }
      if (beat.kind === 'dialogue' && beat.durationSec + 1e-6 < (beat.cueOffsetSec || 0) + vl.durationSec + 0.25) {
        throw new Error(
          `Insufficient VO tail margin on ${sceneId} beat ${beat.beatIndex} (${beat.voiceLineId}): ${beat.durationSec}s < ${(beat.cueOffsetSec || 0) + vl.durationSec + 0.25}s`
        );
      }
      cutsceneBeatMap.set(beat.voiceLineId, {
        sceneId,
        beatIndex: beat.beatIndex,
        cueOffsetSec: beat.cueOffsetSec || 0,
        voDurationSec: vl.durationSec,
        durationSec: beat.durationSec,
        tailMarginSec: Number((beat.durationSec - ((beat.cueOffsetSec || 0) + vl.durationSec)).toFixed(4)),
        remainingSceneMarginSec: Number((tl.totalDurationSec - (beat.startSec + (beat.cueOffsetSec || 0) + vl.durationSec)).toFixed(4)),
        subtitle: beat.subtitle,
      });
    }
  }

  const tauntSet = new Set(TITAN_TAUNT_VOICE_IDS);
  const unmappedIds = [];
  const entries = voiceIds.map((id) => {
    const vl = VOICE_LINES[id];
    const jsonEntry = voiceLinesJson?.voiceLines?.[id] || null;
    if (voiceLinesJson && !jsonEntry) {
      throw new Error(`voice_lines.json missing canonical voice line ${id}`);
    }
    const inCutscene = cutsceneBeatMap.has(id);
    const isCombatTaunt = tauntSet.has(id);
    if (!inCutscene && !isCombatTaunt) unmappedIds.push(id);

    const displaySubtitle = vl.englishSubtitle || vl.pangeanText || '';
    return Object.freeze({
      id,
      audioPath: vl.audioPath,
      speakerProfileId: vl.speakerProfileId,
      durationSec: vl.durationSec,
      pangeanText: vl.pangeanText,
      englishSubtitle: vl.englishSubtitle,
      displaySubtitle,
      klattCueCount: Array.isArray(vl.klattCues) ? vl.klattCues.length : 0,
      usageKind: inCutscene ? 'CUTSCENE_BEAT' : isCombatTaunt ? 'COMBAT_TAUNT' : 'UNMAPPED',
      cutsceneRef: cutsceneBeatMap.get(id) || null,
    });
  });

  return {
    totalVoiceLines: entries.length,
    cutsceneVoicedBeats: cutsceneBeatMap.size,
    combatTauntVoiceLines: tauntSet.size,
    unmappedCount: unmappedIds.length,
    unmappedIds,
    entries,
  };
}

export class CutsceneDirector {
  constructor({
    renderer = null,
    audio = null,
    assetLoader = null,
    threeScene = null,
    threeLib = null,
    actors = null,
    onBeatActing = null,
    onLightingUpdate = null,
  } = {}) {
    this.renderer = renderer;
    this.audio = audio;
    this.assetLoader = assetLoader;
    this.threeScene = threeScene;
    this.threeLib = threeLib;
    this.actors = actors || { siris: null, titan: null };
    this.onBeatActing = onBeatActing;
    this.onLightingUpdate = onLightingUpdate;

    this.activeSceneId = null;
    this.elapsedSec = 0;
    this.activeTimeline = null;
    this.activeBeatIndex = -1;
    this.activeCameraShot = null;
    this.activeActingState = null;
    this.beatLightingMood = null;
    this.stormFlashTrigger = false;
    this.activeLightingState = null;
    this._stormFlashAgeSec = -1;
    this._stormFlashDurationSec = 0.46;
    this.stormFlashCount = 0;
    this.stormFlashLog = [];
    this.voiceDuckingActive = false;
    this.activeVoiceLineId = null;
    this.voicePlaybackLog = [];
    this.voiceDuckingTransitions = [];
    this.beatTransitionLog = [];
    this.selectedChoiceOutcome = null;
    this.activeProps = [];
    this.activeNativeInstances = [];
    this.activeThreeObjects = [];
    this.activeHologramState = null;
    this.activeBeamState = null;
    this.totalMountedCount = 0;
    this.totalDisposedCount = 0;
    this._mountToken = 0;
    this._attachedGame = null;
  }

  _isNativeSceneMasterOwningAudio(sceneId = this.activeSceneId) {
    const g = this._attachedGame;
    if (!g?.ui?.cutscenePlayer) return false;
    if (g.ui.cutscenePlayer.isNativeVideoAudioActive?.()) return true;
    return Boolean(sceneId && NATIVE_AUDIO_VIDEO_SCENES.has(sceneId) && !g.audio?.isMuted && !g.audio?.muted);
  }

  _setVoiceDucking(isActive, reason = 'BEAT', voiceLineId = null) {
    const next = Boolean(isActive);
    if (this.voiceDuckingActive === next && reason !== 'FORCE_RELEASE') return;
    this.voiceDuckingActive = next;
    if (!this._isNativeSceneMasterOwningAudio()) {
      this.audio?.setVoiceDuckingActive?.(next);
    }
    this.voiceDuckingTransitions.push({
      active: next,
      reason,
      voiceLineId,
      sceneId: this.activeSceneId,
      beatIndex: this.activeBeatIndex,
      timestampSec: Number(this.elapsedSec.toFixed(4)),
    });
  }

  /**
   * Plays one of the 4 canonical pre-combat Titan Pangean taunts (`vo_04..vo_07`) with `-8 dB` sidechain ducking,
   * returning a deterministic release handle (`release()`).
   */
  playCombatTauntVoiceLine(voiceLineId) {
    const vl = VOICE_LINES[voiceLineId];
    if (!vl) return { ok: false, voiceLineId: null, durationSec: 0, release: () => {} };
    this.activeVoiceLineId = voiceLineId;
    this._setVoiceDucking(true, 'COMBAT_TAUNT_START', voiceLineId);
    this.audio?.playVoiceLine?.(voiceLineId);
    this.voicePlaybackLog.push({
      sceneId: 'COMBAT_TAUNT',
      beatIndex: -1,
      voiceLineId,
      durationSec: vl.durationSec,
      pangeanText: vl.pangeanText,
      englishSubtitle: vl.englishSubtitle,
      subtitle: vl.englishSubtitle || vl.pangeanText,
      startedAtSec: Number(this.elapsedSec.toFixed(4)),
    });
    return {
      ok: true,
      voiceLineId,
      durationSec: vl.durationSec,
      tailMarginSec: MIN_VO_TAIL_MARGIN_SEC,
      windowDurationSec: Number((vl.durationSec + MIN_VO_TAIL_MARGIN_SEC).toFixed(4)),
      release: () => {
        if (this.activeVoiceLineId === voiceLineId) {
          this.activeVoiceLineId = null;
        }
        this._setVoiceDucking(false, 'COMBAT_TAUNT_END', voiceLineId);
      },
    };
  }

  getSceneProps(sceneIdOrSpec) {
    return getCutsceneStageProps(sceneIdOrSpec);
  }

  _triggerActorClip(actorInst, primaryClip, fallbackChainOrClip = 'Idle_Combat') {
    if (!actorInst) return;
    const rawFallbacks = Array.isArray(fallbackChainOrClip)
      ? fallbackChainOrClip
      : fallbackChainOrClip
        ? [fallbackChainOrClip]
        : [];
    const candidates = [];
    for (const c of [primaryClip, ...rawFallbacks, 'Idle_Combat']) {
      if (c && !candidates.includes(c)) candidates.push(c);
    }

    let resolvedClip = primaryClip;
    if (typeof actorInst.playAnimation === 'function') {
      for (const candidate of candidates) {
        const ok = actorInst.playAnimation(candidate, { loop: true, crossFade: 0.12 });
        if (ok) {
          resolvedClip = candidate;
          break;
        }
      }
    }
    actorInst.lastDirectedClip = primaryClip;
    actorInst.lastResolvedClip = resolvedClip;
    actorInst.lastFallbackChain = candidates;
  }

  _enterBeat(beatSpec) {
    if (!beatSpec || this.activeBeatIndex === beatSpec.beatIndex) return;
    this.activeBeatIndex = beatSpec.beatIndex;
    this.beatLightingMood = beatSpec.beatLightingMood || 'THRONE_COBALT_STORM';
    this.stormFlashTrigger = Boolean(beatSpec.stormFlashTrigger);

    if (this.stormFlashTrigger) {
      this._stormFlashDurationSec = beatSpec.stormFlashDurationSec || 0.46;
      this._stormFlashAgeSec = 0.001;
      this.stormFlashCount += 1;
      const flashEvt = {
        sceneId: this.activeSceneId,
        beatIndex: beatSpec.beatIndex,
        voiceLineId: beatSpec.voiceLineId,
        thematicCue: beatSpec.thematicCue || null,
        subtitle: beatSpec.subtitle,
        triggeredAtSec: Number(this.elapsedSec.toFixed(4)),
        durationSec: this._stormFlashDurationSec,
      };
      this.stormFlashLog.push(flashEvt);
      this.renderer?.triggerStormLightning?.(this._stormFlashDurationSec);
    }

    // Cycle 18: Engage `-8 dB` sidechain music/ambience ducking + Pangean VO playback on voiced beats,
    // and cleanly release ducking when transitioning onto unvoiced beats!
    if (beatSpec.voiceLineId) {
      this.activeVoiceLineId = beatSpec.voiceLineId;
      this._setVoiceDucking(true, 'BEAT_ENTER', beatSpec.voiceLineId);
      if (!this._isNativeSceneMasterOwningAudio()) {
        this.audio?.playVoiceLine?.(beatSpec.voiceLineId);
      }
      this.voicePlaybackLog.push({
        sceneId: this.activeSceneId,
        beatIndex: beatSpec.beatIndex,
        voiceLineId: beatSpec.voiceLineId,
        durationSec: beatSpec.durationSec,
        pangeanText: beatSpec.pangeanText || '',
        englishSubtitle: beatSpec.englishSubtitle || '',
        subtitle: beatSpec.subtitle,
        startedAtSec: Number(this.elapsedSec.toFixed(4)),
      });
    } else if (this.voiceDuckingActive || this.activeVoiceLineId) {
      const prevVo = this.activeVoiceLineId;
      this.activeVoiceLineId = null;
      this._setVoiceDucking(false, 'BEAT_END_UNVOICED', prevVo);
    }

    const evt = {
      sceneId: this.activeSceneId,
      beatIndex: beatSpec.beatIndex,
      kind: beatSpec.kind,
      voiceLineId: beatSpec.voiceLineId,
      voiceDuckingActive: this.voiceDuckingActive,
      thematicCue: beatSpec.thematicCue || null,
      subtitle: beatSpec.subtitle,
      speakerActor: beatSpec.speakerActor,
      listenerActor: beatSpec.listenerActor,
      speakerGestureClip: beatSpec.speakerGestureClip,
      listenerIdleClip: beatSpec.listenerIdleClip,
      speakerClipFallbacks: beatSpec.speakerClipFallbacks,
      sirisClip: beatSpec.sirisClip,
      titanClip: beatSpec.titanClip,
      sirisClipFallbacks: beatSpec.sirisClipFallbacks,
      titanClipFallbacks: beatSpec.titanClipFallbacks,
      beatLightingMood: this.beatLightingMood,
      stormFlashTrigger: this.stormFlashTrigger,
      timestampSec: Number(this.elapsedSec.toFixed(4)),
    };
    this.activeActingState = evt;
    this.beatTransitionLog.push(evt);

    this._triggerActorClip(this.actors?.siris, beatSpec.sirisClip, beatSpec.sirisClipFallbacks);
    this._triggerActorClip(this.actors?.titan, beatSpec.titanClip, beatSpec.titanClipFallbacks);
    if (typeof this.onBeatActing === 'function') {
      this.onBeatActing(evt);
    }
  }

  _evaluateBeatLighting(beatSpec, localBeatProgress01, stepSec = 0) {
    const moodId = beatSpec?.beatLightingMood || 'THRONE_COBALT_STORM';
    const moodSpec = CUTSCENE_LIGHTING_MOODS[moodId] || CUTSCENE_LIGHTING_MOODS.THRONE_COBALT_STORM;

    if (this._stormFlashAgeSec >= 0) {
      this._stormFlashAgeSec += stepSec;
      if (this._stormFlashAgeSec >= this._stormFlashDurationSec) {
        this._stormFlashAgeSec = -1;
      }
    }

    const stormFlashIntensity =
      this._stormFlashAgeSec >= 0
        ? evaluateCutsceneStormFlashEnvelope(this._stormFlashAgeSec, this._stormFlashDurationSec)
        : 0.0;
    const illuminationSpikeMultiplier = Number((1.0 + stormFlashIntensity * 0.86).toFixed(4));

    let soulCellGlowPulse = 0.0;
    let dawnSwellProgress01 = 0.0;
    let keyTintRGB = [...moodSpec.keyTintRGB];
    let ambientBoost = moodSpec.baseAmbientBoost + stormFlashIntensity * 0.54;

    if (moodId === 'SOUL_CELL_EMERALD_CYAN') {
      // Eerie emerald-cyan QIP Soul-Cell containment breath + unseal roar surge (`SCENE_07B..07D`)
      const osc = 0.5 + 0.5 * Math.sin(this.elapsedSec * 4.8 + beatSpec.beatIndex * 1.15);
      const roarSurge = beatSpec.beatIndex >= 1 ? 0.16 * Math.sin(Math.PI * smoothstep01(localBeatProgress01)) : 0.0;
      soulCellGlowPulse = Math.max(0.0, Math.min(1.0, 0.32 + 0.56 * osc + roarSurge));
      keyTintRGB = [
        Number((0.12 + 0.08 * soulCellGlowPulse).toFixed(4)),
        Number((0.88 + 0.12 * soulCellGlowPulse).toFixed(4)),
        Number((0.72 + 0.18 * soulCellGlowPulse).toFixed(4)),
      ];
      ambientBoost = Number((moodSpec.baseAmbientBoost + 0.22 * soulCellGlowPulse).toFixed(4));
    } else if (moodId === 'HOLOGRAPHIC_DAWN_SWELL') {
      // Rising golden-cyan holographic dawn swell across `SCENE_08C` ("Look at what he guards...")
      const totalDur = Math.max(0.001, this.activeTimeline?.totalDurationSec || 1.0);
      dawnSwellProgress01 = smoothstep01(this.elapsedSec / totalDur);
      const c0 = moodSpec.dawnCyanRGB;
      const c1 = moodSpec.dawnGoldRGB;
      keyTintRGB = [
        Number((c0[0] + (c1[0] - c0[0]) * dawnSwellProgress01).toFixed(4)),
        Number((c0[1] + (c1[1] - c0[1]) * dawnSwellProgress01).toFixed(4)),
        Number((c0[2] + (c1[2] - c0[2]) * dawnSwellProgress01).toFixed(4)),
      ];
      ambientBoost = Number((moodSpec.baseAmbientBoost + 0.36 * dawnSwellProgress01).toFixed(4));
    } else if (stormFlashIntensity > 0) {
      keyTintRGB = [
        Number(Math.min(1.0, moodSpec.keyTintRGB[0] + stormFlashIntensity * 0.16).toFixed(4)),
        Number(Math.min(1.0, moodSpec.keyTintRGB[1] + stormFlashIntensity * 0.09).toFixed(4)),
        1.0,
      ];
      ambientBoost = Number(ambientBoost.toFixed(4));
    } else {
      ambientBoost = Number(ambientBoost.toFixed(4));
    }

    this.beatLightingMood = moodId;
    this.stormFlashTrigger = Boolean(beatSpec?.stormFlashTrigger);
    this.activeLightingState = {
      beatIndex: beatSpec ? beatSpec.beatIndex : -1,
      beatLightingMood: moodId,
      stormFlashTrigger: this.stormFlashTrigger,
      stormFlashIntensity: Number(stormFlashIntensity.toFixed(4)),
      illuminationSpikeMultiplier,
      soulCellGlowPulse: Number(soulCellGlowPulse.toFixed(4)),
      dawnSwellProgress01: Number(dawnSwellProgress01.toFixed(4)),
      keyTintRGB,
      ambientBoost,
    };

    if (this.renderer) {
      this.renderer.cutsceneLightingState = this.activeLightingState;
    }
    if (typeof this.onLightingUpdate === 'function') {
      this.onLightingUpdate(this.activeLightingState);
    }
  }

  _evaluateBeatCamera(beatSpec, localBeatProgress01) {
    const s = smoothstep01(localBeatProgress01);
    const arc = Math.sin(s * Math.PI);
    const eye = [
      beatSpec.eyeStart[0] + (beatSpec.eyeEnd[0] - beatSpec.eyeStart[0]) * s + beatSpec.rightAxis[0] * (beatSpec.lateralDriftMeters * 0.5 * arc),
      beatSpec.eyeStart[1] + (beatSpec.eyeEnd[1] - beatSpec.eyeStart[1]) * s + 0.015 * arc,
      beatSpec.eyeStart[2] + (beatSpec.eyeEnd[2] - beatSpec.eyeStart[2]) * s + beatSpec.rightAxis[2] * (beatSpec.lateralDriftMeters * 0.5 * arc),
    ];
    const lookAt = [
      beatSpec.lookAt[0] + beatSpec.rightAxis[0] * (beatSpec.lateralDriftMeters * 0.2 * arc),
      beatSpec.lookAt[1] + 0.018 * arc,
      beatSpec.lookAt[2] + beatSpec.rightAxis[2] * (beatSpec.lateralDriftMeters * 0.2 * arc),
    ];
    const fovOffsetDeg = beatSpec.fovBreathSign * beatSpec.fovBreathAmplitudeDeg * (2.0 * s - 1.0);
    const fovDeg = Math.max(26.0, Math.min(56.0, beatSpec.baseFovDeg + fovOffsetDeg));

    const dollyTraveledMeters = Math.hypot(
      eye[0] - beatSpec.eyeStart[0],
      eye[1] - beatSpec.eyeStart[1],
      eye[2] - beatSpec.eyeStart[2]
    );

    this.activeCameraShot = {
      beatIndex: beatSpec.beatIndex,
      beatProgress01: localBeatProgress01,
      smoothProgress01: s,
      eye,
      lookAt,
      fovDeg,
      fovOffsetDeg,
      dollyPushMeters: beatSpec.dollyPushMeters,
      dollyTraveledMeters,
    };

    if (this.renderer?.camera) {
      if (this.renderer.camera.cutsceneEye) Vec3.copy(this.renderer.camera.cutsceneEye, eye);
      if (this.renderer.camera.cutsceneTarget) Vec3.copy(this.renderer.camera.cutsceneTarget, lookAt);
      this.renderer.camera.cutsceneFov = fovDeg;
    }
  }

  /**
   * Resolves an interactive `diegetic_3d_choice` beat (e.g. `SCENE_05` `'CHOICE_JOIN_RAIDRIAR'` or `'CHOICE_RECLAIM_SWORD'`).
   */
  resolveChoice(choiceId) {
    const beat = this.activeTimeline?.beats?.[this.activeBeatIndex] || null;
    const matched = beat?.choices?.find((c) => c.id === choiceId) || null;
    if (!matched) {
      return { ok: false, outcome: null, followUpSceneId: null };
    }
    this.selectedChoiceOutcome = matched.outcome;
    const followUpSceneId =
      matched.outcome === 'ENDING_A'
        ? 'SCENE_05A_ENDING_A_COMPLIANCE'
        : 'SCENE_05B_REFUSE_JOIN_PHASE_2';
    return {
      ok: true,
      choiceId: matched.id,
      outcome: matched.outcome,
      followUpSceneId,
    };
  }

  /**
   * Spawns authentic 3D cutscene stage props for `sceneIdOrSpec`, disposing any prior cutscene's props first.
   */
  async mountScene(sceneIdOrSpec, { preserveHologram = false } = {}) {
    this.disposeScene({ keepEndingHologram: preserveHologram });

    const token = ++this._mountToken;
    const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
    const descriptors = getCutsceneStageProps(canonicalId);

    this.activeSceneId = canonicalId;
    this.activeVideoPath = resolveCinemaCutsceneVideoPath(canonicalId);
    this.elapsedSec = 0;
    this.activeTimeline = compileCutsceneBeatTimeline(canonicalId);
    this.activeBeatIndex = -1;
    this.beatLightingMood = null;
    this.stormFlashTrigger = false;
    this.activeLightingState = null;
    this._stormFlashAgeSec = -1;
    this.stormFlashCount = 0;
    this.stormFlashLog = [];
    this.selectedChoiceOutcome = null;
    this.beatTransitionLog = [];
    this.activeProps = descriptors.map((d) => ({
      ...d,
      position: [...d.position],
      currentPosition: [...d.position],
      pulseIntensity: 1.0,
    }));

    if (this.activeTimeline.beats.length > 0) {
      const b0 = this.activeTimeline.beats[0];
      this._enterBeat(b0);
      this._evaluateBeatCamera(b0, 0.0);
      this._evaluateBeatLighting(b0, 0.0, 0.0);
    }

    for (const prop of this.activeProps) {
      // 1) Native WebGL2 / Headless GLTFInstance spawning (`wpn_43.glb`, `prop_obelisk.glb`)
      if (prop.modelPath && this.renderer && typeof this.renderer.spawnInstance === 'function') {
        let asset = null;
        const loader =
          this.assetLoader ||
          (typeof this.renderer.loadGLB === 'function' ? (p) => this.renderer.loadGLB(p) : null);
        if (typeof loader === 'function') {
          try {
            asset = await loader(prop.modelPath);
          } catch (_) {
            asset = null;
          }
        }
        if (token !== this._mountToken) return this.getSnapshot();
        if (asset) {
          const inst = this.renderer.spawnInstance(asset);
          const rot = prop.rotationEuler
            ? eulerXYZToQuat(prop.rotationEuler[0], prop.rotationEuler[1], prop.rotationEuler[2])
            : Quat.create();
          inst.setTransform(prop.position, rot, prop.scale ?? 1.0);
          inst.cutscenePropId = prop.propId;
          this.activeNativeInstances.push(inst);
          this.totalMountedCount += 1;
        }
      }

      // 2) Translucent Continent Planet Earth + Shattered Moon (`SCENE_08C`) or Citadel Beacons (`SCENE_06`)
      if (prop.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM') {
        const startOrigin = prop.originStart ? [...prop.originStart] : [...prop.position];
        const moonCenter = [
          startOrigin[0] + prop.moonOrbitRadius,
          startOrigin[1] + 0.26,
          startOrigin[2] + 0.10,
        ];
        this.activeHologramState = {
          propId: prop.propId,
          mode: 'EARTH_MOON',
          narrativeBeatCaption: prop.narrativeBeatCaption,
          oceanShellOpacity: prop.oceanShellOpacity,
          continentColorHex: prop.continentColorHex,
          continentRegionCount: prop.continentRegions.length,
          latitudeRingCount: prop.latitudeRingCount,
          longitudeMeridianCount: prop.longitudeMeridianCount,
          hasCrescentCraterScar: Boolean(prop.moonCrescentCraterScar),
          origin: startOrigin,
          originStart: [...startOrigin],
          originPeak: prop.originPeak ? [...prop.originPeak] : [...prop.position],
          riseDurationSec: prop.riseDurationSec || 2.4,
          riseProgress01: 0.0,
          earthRadius: prop.earthRadius,
          earthYawRad: 0.0,
          earthSpinRadPerSec: prop.earthSpinRadPerSec || 0.44,
          moonOrbitRadius: prop.moonOrbitRadius || 1.02,
          moonOrbitRad: 0.0,
          moonOrbitRadPerSec: prop.moonOrbitRadPerSec || 0.36,
          moonCenter,
          shatteredMoonShards: computeShatteredMoonShardPositions(
            moonCenter,
            0.0,
            prop.shatteredMoonShardCount || 9
          ),
        };
        if (this.renderer) {
          this.renderer.hologramMode = 'EARTH_MOON';
          if (this.renderer.hologramOrigin) {
            Vec3.copy(this.renderer.hologramOrigin, startOrigin);
          }
          this.renderer.vfx?.spawnElementalBurst?.(startOrigin, 'ice', 28);
        }
        this.totalMountedCount += 1;
      } else if (prop.kind === 'CITADEL_BEACONS_HOLOGRAM') {
        const origin = [...prop.position];
        this.activeHologramState = {
          propId: prop.propId,
          mode: 'BEACONS',
          oceanShellOpacity: prop.oceanShellOpacity,
          continentColorHex: prop.continentColorHex,
          latitudeRingCount: prop.latitudeRingCount,
          longitudeMeridianCount: prop.longitudeMeridianCount,
          origin,
          originStart: [...origin],
          originPeak: [...origin],
          riseDurationSec: 1.2,
          riseProgress01: 1.0,
          earthYawRad: 0.0,
          earthSpinRadPerSec: prop.spinSpeedRadPerSec || 0.38,
          beaconCount: prop.beaconCount || 8,
        };
        if (this.renderer) {
          this.renderer.hologramMode = 'BEACONS';
          if (this.renderer.hologramOrigin) {
            Vec3.copy(this.renderer.hologramOrigin, origin);
          }
        }
        this.totalMountedCount += 1;
      } else if (prop.kind === 'OBELISK_ACTIVATION_BEAM') {
        this.activeBeamState = {
          propId: prop.propId,
          position: [...prop.position],
          beamRadius: prop.beamRadius,
          beamHeight: prop.beamHeight,
          floorVeinCount: prop.floorVeinCount,
          intensity: 1.0,
        };
        if (this.renderer?.vfx) {
          this.renderer.vfx.spawnElementalBurst?.([prop.position[0], prop.position[1] + 1.25, prop.position[2]], 'ice', 36);
          this.renderer.vfx.spawnGroundShockwave?.([prop.position[0], 0.03, prop.position[2]], {
            maxRadius: 2.25,
            color: [0.22, 0.92, 1.0],
          });
        }
        this.totalMountedCount += 1;
      }

      // 3) Optional Three.js helper hooks (`threeScene` + `threeLib` when attached)
      if (this.threeScene && this.threeLib && typeof this.threeScene.add === 'function') {
        const obj = buildThreeStagePropObject(this.threeLib, prop);
        if (obj) {
          this.threeScene.add(obj);
          this.activeThreeObjects.push(obj);
        }
      }
    }

    return this.getSnapshot();
  }

  /**
   * Advances per-beat smoothstep camera dolly/FOV breathing, speaker/listener beat-acting hooks,
   * and 3D stage prop animations (rising Earth/Shattered Moon hologram, orbital rotation, Obelisk beam pulse).
   */
  update(dt) {
    const step = Math.max(0, Number(dt) || 0);
    if (!this.activeSceneId || step === 0) return this.getSnapshot();
    this.elapsedSec += step;

    // 1) Advance active beat timeline, speaker/listener acting hooks & smoothstep camera dolly/FOV!
    if (this.activeTimeline && this.activeTimeline.beats.length > 0) {
      const beats = this.activeTimeline.beats;
      let targetBeat = beats[beats.length - 1];
      for (let i = 0; i < beats.length; i += 1) {
        if (this.elapsedSec < beats[i].endSec || i === beats.length - 1) {
          targetBeat = beats[i];
          break;
        }
      }
      this._enterBeat(targetBeat);
      const localProgress01 = Math.max(
        0.0,
        Math.min(1.0, (this.elapsedSec - targetBeat.startSec) / Math.max(0.001, targetBeat.durationSec))
      );
      this._evaluateBeatCamera(targetBeat, localProgress01);
      this._evaluateBeatLighting(targetBeat, localProgress01, step);

      if (this.elapsedSec >= this.activeTimeline.totalDurationSec && (this.voiceDuckingActive || this.activeVoiceLineId)) {
        const finishedVo = this.activeVoiceLineId;
        this.activeVoiceLineId = null;
        this._setVoiceDucking(false, 'TIMELINE_COMPLETE', finishedVo);
      }
    }

    if (this.activeHologramState) {
      const h = this.activeHologramState;
      const dur = Math.max(0.001, h.riseDurationSec || 2.0);
      const rawT = Math.min(1.0, this.elapsedSec / dur);
      const smoothT = rawT * rawT * (3.0 - 2.0 * rawT);
      h.riseProgress01 = smoothT;
      h.origin = [
        h.originStart[0] + (h.originPeak[0] - h.originStart[0]) * smoothT,
        h.originStart[1] + (h.originPeak[1] - h.originStart[1]) * smoothT,
        h.originStart[2] + (h.originPeak[2] - h.originStart[2]) * smoothT,
      ];
      h.earthYawRad += (h.earthSpinRadPerSec || 0.44) * step;

      if (h.mode === 'EARTH_MOON') {
        h.moonOrbitRad += (h.moonOrbitRadPerSec || 0.36) * step;
        const r = h.moonOrbitRadius || 1.02;
        h.moonCenter = [
          h.origin[0] + Math.cos(h.moonOrbitRad) * r,
          h.origin[1] + 0.22 * Math.sin(h.moonOrbitRad * 0.85) + 0.20,
          h.origin[2] + Math.sin(h.moonOrbitRad) * r,
        ];
        h.shatteredMoonShards = computeShatteredMoonShardPositions(
          h.moonCenter,
          h.moonOrbitRad,
          h.shatteredMoonShards?.length || 9
        );
      }

      if (this.renderer?.hologramOrigin) {
        Vec3.copy(this.renderer.hologramOrigin, h.origin);
      }
    }

    if (this.activeBeamState) {
      this.activeBeamState.intensity = 0.85 + 0.25 * Math.sin(this.elapsedSec * 5.2);
    }

    for (const p of this.activeProps) {
      p.pulseIntensity = 0.88 + 0.18 * Math.sin(this.elapsedSec * 3.6);
      if (p.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM' && this.activeHologramState) {
        p.currentPosition = [...this.activeHologramState.origin];
      }
    }

    for (const obj of this.activeThreeObjects) {
      const kind = obj.userData?.kind;
      if (kind === 'PLANETARY_EARTH_MOON_HOLOGRAM' && this.activeHologramState) {
        obj.position?.set?.(
          this.activeHologramState.origin[0],
          this.activeHologramState.origin[1],
          this.activeHologramState.origin[2]
        );
        if (obj.rotation) obj.rotation.y = this.activeHologramState.earthYawRad;
      } else if (kind === 'CITADEL_BEACONS_HOLOGRAM' && this.activeHologramState) {
        if (obj.rotation) obj.rotation.y = this.activeHologramState.earthYawRad;
      }
    }

    return this.getSnapshot();
  }

  /**
   * Cleanly disposes all spawned 3D stage props, native GLTFInstances, and Three.js geometries/materials.
   */
  disposeScene({ keepEndingHologram = false } = {}) {
    this._mountToken += 1;

    for (const inst of this.activeNativeInstances) {
      this.renderer?.removeInstance?.(inst);
      this.totalDisposedCount += 1;
    }
    this.activeNativeInstances = [];

    for (const obj of this.activeThreeObjects) {
      this.threeScene?.remove?.(obj);
      const stack = [obj];
      while (stack.length > 0) {
        const cur = stack.pop();
        cur?.geometry?.dispose?.();
        if (Array.isArray(cur?.material)) {
          cur.material.forEach((m) => m?.dispose?.());
        } else {
          cur?.material?.dispose?.();
        }
        if (Array.isArray(cur?.children)) {
          stack.push(...cur.children);
        }
      }
    }
    this.activeThreeObjects = [];

    if (this.activeHologramState) {
      this.totalDisposedCount += 1;
      if (this.renderer && !keepEndingHologram) {
        this.renderer.hologramMode = null;
      }
    }
    if (this.activeBeamState) {
      this.totalDisposedCount += 1;
    }

    if (this.voiceDuckingActive || this.activeVoiceLineId) {
      const prevVo = this.activeVoiceLineId;
      this.activeVoiceLineId = null;
      if (!this._isNativeSceneMasterOwningAudio()) {
        this.audio?.stopVoiceLine?.();
      }
      this._setVoiceDucking(false, 'DISPOSE_SCENE', prevVo);
    }

    if (this.renderer && 'cutsceneLightingState' in this.renderer) {
      this.renderer.cutsceneLightingState = null;
    }

    this.activeSceneId = null;
    this.activeVideoPath = null;
    this.elapsedSec = 0;
    this.activeTimeline = null;
    this.activeBeatIndex = -1;
    this.activeCameraShot = null;
    this.activeActingState = null;
    this.beatLightingMood = null;
    this.stormFlashTrigger = false;
    this.activeLightingState = null;
    this._stormFlashAgeSec = -1;
    this.selectedChoiceOutcome = null;
    this.activeProps = [];
    this.activeHologramState = null;
    this.activeBeamState = null;
  }

  seekToBeat(beatIndex) {
    if (!this.activeTimeline || !Array.isArray(this.activeTimeline.beats)) return this.getSnapshot();
    const clampedIdx = Math.max(0, Math.min(this.activeTimeline.beats.length - 1, Number(beatIndex) || 0));
    const targetBeat = this.activeTimeline.beats[clampedIdx];
    if (targetBeat) {
      this.elapsedSec = targetBeat.startSec;
      this._enterBeat(targetBeat);
      this._evaluateBeatCamera(targetBeat, 0.0);
      this._evaluateBeatLighting(targetBeat, 0.0, 0.0);
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    return {
      activeSceneId: this.activeSceneId,
      activeVideoPath: this.activeVideoPath || null,
      elapsedSec: this.elapsedSec,
      beatIndex: this.activeBeatIndex,
      beatCount: this.activeTimeline ? this.activeTimeline.beatCount : 0,
      totalDurationSec: this.activeTimeline ? this.activeTimeline.totalDurationSec : 0,
      isTimelineComplete: this.activeTimeline ? this.elapsedSec >= this.activeTimeline.totalDurationSec : false,
      beatLightingMood: this.beatLightingMood,
      stormFlashTrigger: this.stormFlashTrigger,
      stormFlashCount: this.stormFlashCount,
      voiceDuckingActive: this.voiceDuckingActive,
      activeVoiceLineId: this.activeVoiceLineId,
      voicePlaybackCount: this.voicePlaybackLog.length,
      lighting: this.activeLightingState
        ? {
            ...this.activeLightingState,
            keyTintRGB: [...this.activeLightingState.keyTintRGB],
          }
        : null,
      camera: this.activeCameraShot
        ? {
            ...this.activeCameraShot,
            eye: [...this.activeCameraShot.eye],
            lookAt: [...this.activeCameraShot.lookAt],
          }
        : null,
      acting: this.activeActingState ? { ...this.activeActingState } : null,
      beatTransitionCount: this.beatTransitionLog.length,
      selectedChoiceOutcome: this.selectedChoiceOutcome,
      activePropCount: this.activeProps.length,
      nativeInstanceCount: this.activeNativeInstances.length,
      threeObjectCount: this.activeThreeObjects.length,
      props: this.activeProps.map((p) => ({
        propId: p.propId,
        kind: p.kind,
        modelPath: p.modelPath,
        position: [...p.currentPosition],
        pulseIntensity: p.pulseIntensity,
      })),
      hologram: this.activeHologramState
        ? {
            ...this.activeHologramState,
            origin: [...this.activeHologramState.origin],
            moonCenter: this.activeHologramState.moonCenter ? [...this.activeHologramState.moonCenter] : null,
            shatteredMoonShards: this.activeHologramState.shatteredMoonShards
              ? this.activeHologramState.shatteredMoonShards.map((s) => [...s])
              : null,
          }
        : null,
      beam: this.activeBeamState ? { ...this.activeBeamState, position: [...this.activeBeamState.position] } : null,
      totalMountedCount: this.totalMountedCount,
      totalDisposedCount: this.totalDisposedCount,
    };
  }

  static attachToGame(game, opts = {}) {
    if (!game) throw new Error('CutsceneDirector.attachToGame requires a game instance');
    if (game.cutsceneDirector instanceof CutsceneDirector) return game.cutsceneDirector;

    const director = new CutsceneDirector({
      renderer: game.renderer,
      audio: opts.audio !== undefined ? opts.audio : (game.audio || null),
      assetLoader: typeof game._safeLoadGLB === 'function' ? (p) => game._safeLoadGLB(p) : null,
      threeScene: opts.threeScene || null,
      threeLib: opts.threeLib || null,
      actors: game.sceneActors || null,
      onBeatActing: opts.onBeatActing || null,
    });
    director._attachedGame = game;
    game.cutsceneDirector = director;

    const origPlayCutscene = game.playCutscene.bind(game);
    game.playCutscene = function wrappedPlayCutscene(cutsceneSpec, onComplete, cameraShot = null) {
      const canonicalId = resolveCanonicalCutsceneId(cutsceneSpec);
      const keepHoloAfter =
        canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM' || canonicalId === 'SCENE_06_ENDING_B_USURPER';
      director.actors = game.sceneActors || director.actors;
      director.mountScene(canonicalId);
      const wrappedComplete = async (...args) => {
        director.disposeScene({ keepEndingHologram: keepHoloAfter });
        if (typeof onComplete === 'function') {
          return onComplete(...args);
        }
        return undefined;
      };
      return origPlayCutscene(cutsceneSpec, wrappedComplete, cameraShot);
    };

    const origStepFrame = game.stepFrame.bind(game);
    game.stepFrame = function wrappedStepFrame(rawDt) {
      const res = origStepFrame(rawDt);
      if (game.phase === 'CUTSCENE') {
        director.update(Math.min(0.1, Math.max(0, Number(rawDt) || 0)));
      }
      return res;
    };

    if (typeof game.ui?.on === 'function') {
      game.ui.on('CUTSCENE_BEAT_ADVANCE', (payload) => {
        if (game.phase === 'CUTSCENE' && payload && Number.isFinite(payload.beatIndex)) {
          director.seekToBeat(payload.beatIndex);
        }
      });
    }

    return director;
  }
}

/**
 * Cycle 20 Exhaustive 18-Cutscene / 57-Beat `60 Hz` Frame-by-Frame NaN, Gimbal (`|dot(fwd, up)| < 0.96`),
 * and All-33-VO Unclipped Tail-Margin (`>= 0.25s`) Continuity Auditor.
 */
export async function auditAll18Cutscenes60HzContinuity({
  voiceLinesJson = null,
  m4aDurationLookup = null,
  dt = 1 / 60,
} = {}) {
  const director = new CutsceneDirector({});
  let totalFrames = 0;
  let nanCount = 0;
  let gimbalFlipCount = 0;
  let maxAbsDotWorldUp = 0;
  let minIntraBeatForwardDot = 1.0;
  const visitedBeats = new Set();

  const inspectCameraSample = (sceneId, cam, prevForwardByBeat) => {
    if (!cam) {
      nanCount += 1;
      return;
    }
    const scalars = [...cam.eye, ...cam.lookAt, cam.fovDeg, cam.dollyTraveledMeters];
    for (const v of scalars) {
      if (typeof v !== 'number' || !Number.isFinite(v)) nanCount += 1;
    }
    const dx = cam.lookAt[0] - cam.eye[0];
    const dy = cam.lookAt[1] - cam.eye[1];
    const dz = cam.lookAt[2] - cam.eye[2];
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 0.05) || !Number.isFinite(len)) {
      nanCount += 1;
      return;
    }
    const fx = dx / len;
    const fy = dy / len;
    const fz = dz / len;
    const absDotUp = Math.abs(fy);
    if (absDotUp > maxAbsDotWorldUp) maxAbsDotWorldUp = absDotUp;
    if (absDotUp >= 0.96) gimbalFlipCount += 1;

    const prevF = prevForwardByBeat.get(cam.beatIndex);
    if (prevF) {
      const fDot = prevF[0] * fx + prevF[1] * fy + prevF[2] * fz;
      if (fDot < minIntraBeatForwardDot) minIntraBeatForwardDot = fDot;
    }
    prevForwardByBeat.set(cam.beatIndex, [fx, fy, fz]);
    visitedBeats.add(`${sceneId}#${cam.beatIndex}`);
  };

  for (const sceneId of ALL_18_CUTSCENE_IDS) {
    const prevForwardByBeat = new Map();
    let snap = await director.mountScene(sceneId);
    totalFrames += 1;
    inspectCameraSample(sceneId, snap.camera, prevForwardByBeat);

    while (!snap.isTimelineComplete) {
      snap = director.update(dt);
      totalFrames += 1;
      inspectCameraSample(sceneId, snap.camera, prevForwardByBeat);
      for (const v of [snap.lighting?.ambientBoost, ...(snap.lighting?.keyTintRGB || [])]) {
        if (typeof v !== 'number' || !Number.isFinite(v)) nanCount += 1;
      }
    }
    director.disposeScene();
  }

  // Audit all 33/33 voice_lines.json entries for >= 0.25s unclipped tail margin!
  const voCatalog = auditAll33VoiceLinesCatalog(voiceLinesJson);
  let clippedVoCount = 0;
  let minJsonTailMarginSec = Infinity;
  let minM4aTailMarginSec = Infinity;
  let minRemainingSceneMarginSec = Infinity;

  for (const entry of voCatalog.entries) {
    let windowSec = 0;
    let cueOffsetSec = 0;
    let remainingSceneMargin = Infinity;

    if (entry.usageKind === 'CUTSCENE_BEAT' && entry.cutsceneRef) {
      windowSec = entry.cutsceneRef.durationSec;
      cueOffsetSec = entry.cutsceneRef.cueOffsetSec || 0;
      remainingSceneMargin = entry.cutsceneRef.remainingSceneMarginSec;
      if (remainingSceneMargin < minRemainingSceneMarginSec) {
        minRemainingSceneMarginSec = remainingSceneMargin;
      }
    } else if (entry.usageKind === 'COMBAT_TAUNT') {
      const h = director.playCombatTauntVoiceLine(entry.id);
      windowSec = h.windowDurationSec;
      h.release();
    }

    const jsonTail = Number((windowSec - (cueOffsetSec + entry.durationSec)).toFixed(4));
    if (jsonTail < minJsonTailMarginSec) minJsonTailMarginSec = jsonTail;
    if (jsonTail + 1e-6 < 0.25 || remainingSceneMargin + 1e-6 < 0.25) {
      clippedVoCount += 1;
    }

    if (typeof m4aDurationLookup === 'function') {
      const m4aSec = Number(m4aDurationLookup(entry.id, entry.audioPath));
      if (Number.isFinite(m4aSec) && m4aSec > 0) {
        const m4aTail = Number((windowSec - (cueOffsetSec + m4aSec)).toFixed(4));
        if (m4aTail < minM4aTailMarginSec) minM4aTailMarginSec = m4aTail;
        if (m4aTail + 1e-6 < 0.25) clippedVoCount += 1;
      }
    }
  }

  return {
    cutscenesStepped: ALL_18_CUTSCENE_IDS.length,
    beatsStepped: visitedBeats.size,
    totalFramesStepped: totalFrames,
    nanCount,
    gimbalFlipCount,
    maxAbsDotWorldUp: Number(maxAbsDotWorldUp.toFixed(4)),
    minIntraBeatForwardDot: Number(minIntraBeatForwardDot.toFixed(4)),
    voiceLinesAudited: voCatalog.totalVoiceLines,
    clippedVoCount,
    minJsonTailMarginSec: Number(minJsonTailMarginSec.toFixed(4)),
    minM4aTailMarginSec: Number.isFinite(minM4aTailMarginSec) ? Number(minM4aTailMarginSec.toFixed(4)) : null,
    minRemainingSceneMarginSec: Number(minRemainingSceneMarginSec.toFixed(4)),
  };
}
