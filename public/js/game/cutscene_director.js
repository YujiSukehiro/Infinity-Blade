/**
 * Infinity Blade (2010, v1.0–v1.4) — Cycle 09 3D Cutscene Stage Prop Director (`cutscene_director.js`)
 *
 * Manages authentic 3D stage props, holographic projections, volumetric activation columns,
 * and complete 18-scene storyboard metadata across `SCENE_01_PROLOGUE_INTRO` .. `SCENE_08C_EARTH_MOON_HOLOGRAM`:
 *   - `SCENE_02` / `SCENE_04*` / `SCENE_05*`: Fallen / Pedestal *Infinity Blade* (`wpn_43.glb`) gleaming in the stone floor
 *     between Siris and God King Raidriar.
 *   - `SCENE_06`: Throne Console *Infinity Blade* (`wpn_43.glb`) + Global Citadel Beacons Hologram (`BEACONS`).
 *   - `SCENE_07A` (*Obelisk Unlock*): Plunged *Infinity Blade* (`wpn_43.glb`) in `prop_obelisk.glb` + glowing cyan/gold
 *     activation beam column & radial floor veins in `NODE_14A`.
 *   - `SCENE_08C` (*Ending C — The True Awakening*): Iconic 2010 IB1 **3D Rotating Cyan/Gold Holographic Planet Earth
 *     & Shattered Moon Projection** rising above the Rebirth Chamber (`"Look at what he guards..."`).
 *
 * Supports:
 *   1. Native WebGL2 `InfinityBladeRenderer` & `HeadlessSceneRenderer` (`loadGLB`, `spawnInstance`, `removeInstance`,
 *      `hologramMode`, `hologramOrigin`, `vfx`).
 *   2. Optional Three.js Scene/Group helper hooks (`threeScene` + `threeLib`) with full geometry/material disposal.
 *   3. Pure headless unit-test operation (deterministic kinematic updates & zero-leak lifecycle).
 */

import { CASTLE_NODES } from '../data/castle_graph.js';
import { CUTSCENES, VOICE_LINES } from '../data/dialogue_pangean.js';
import { Quat, Vec3 } from '../engine/math.js';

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

/**
 * Declarative 3D stage prop descriptors per iconic cutscene (`SCENE_02`, `SCENE_04*`, `SCENE_05*`, `SCENE_06`, `SCENE_07A`, `SCENE_08C`).
 */
export const CUTSCENE_STAGE_PROPS = Object.freeze({
  SCENE_02_BLOODLINE_VOW: Object.freeze([
    Object.freeze({
      propId: 'prop_scene02_vow_infinity_blade_pedestal',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.24, 0.92, 0.92]),
      rotationEuler: Object.freeze([Math.PI, 0.38, 0.08]),
      scale: 1.05,
      pedestalStoneRadius: 0.34,
      pedestalStoneHeight: 0.22,
      emissiveColor: Object.freeze([0.26, 0.86, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.82, 0.34]),
      description: 'Ancestral Infinity Blade gleaming in weathered Lantimor stone pedestal during Bloodline Vow',
    }),
  ]),

  SCENE_04A_THRONE_CONFRONTATION_FIRST: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04a_throne_pedestal_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.0, 0.96, -1.05]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.12,
      pedestalStoneRadius: 0.40,
      pedestalStoneHeight: 0.26,
      emissiveColor: Object.freeze([0.30, 0.90, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.84, 0.36]),
      description: 'Pedestal Infinity Blade gleaming in the sunlit Throne Room floor between Siris and Raidriar',
    }),
  ]),

  SCENE_04B_THRONE_CONFRONTATION_REBORN: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04b_throne_pedestal_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.0, 0.96, -0.35]),
      rotationEuler: Object.freeze([Math.PI, -0.24, 0.05]),
      scale: 1.10,
      pedestalStoneRadius: 0.38,
      pedestalStoneHeight: 0.24,
      emissiveColor: Object.freeze([0.30, 0.90, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.84, 0.36]),
      description: 'Infinity Blade gleaming between Siris and Reborn Raidriar on the Throne Sanctuary floor',
    }),
  ]),

  SCENE_04C_THRONE_PLAYER_DEFEAT: Object.freeze([
    Object.freeze({
      propId: 'prop_scene04c_judgment_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.22, 0.92, -0.20]),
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
      position: Object.freeze([0.52, 0.09, 0.38]),
      rotationEuler: Object.freeze([Math.PI * 0.48, 0.64, 0.22]),
      scale: 1.10,
      emissiveColor: Object.freeze([0.34, 0.92, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.85, 0.36]),
      interactiveChoiceId: 'CHOICE_RECLAIM_SWORD',
      description: 'Fallen gleaming blade resting on the sunlit flagstones between disarmed Siris and Raidriar',
    }),
  ]),

  SCENE_05A_ENDING_A_COMPLIANCE: Object.freeze([
    Object.freeze({
      propId: 'prop_scene05a_throne_oath_blade',
      kind: 'INFINITY_BLADE_PEDESTAL',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.36, 0.94, -0.35]),
      rotationEuler: Object.freeze([Math.PI, -0.35, 0.0]),
      scale: 1.10,
      pedestalStoneRadius: 0.36,
      pedestalStoneHeight: 0.24,
      emissiveColor: Object.freeze([0.26, 0.84, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.80, 0.32]),
      description: 'Pedestal Infinity Blade standing before the Throne as Siris kneels to join Raidriar',
    }),
  ]),

  SCENE_05B_REFUSE_JOIN_PHASE_2: Object.freeze([
    Object.freeze({
      propId: 'prop_scene05b_reclaimed_blade_glint',
      kind: 'FALLEN_INFINITY_BLADE',
      modelPath: 'assets/models/equipment/wpn_43.glb',
      position: Object.freeze([0.32, 0.12, 0.28]),
      rotationEuler: Object.freeze([Math.PI * 0.44, 0.42, 0.16]),
      scale: 1.08,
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
      position: Object.freeze([0.0, 1.06, -1.55]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.12,
      pedestalStoneRadius: 0.42,
      pedestalStoneHeight: 0.34,
      emissiveColor: Object.freeze([0.28, 0.92, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.72, 0.24]),
      description: 'Infinity Blade slotted into the Throne Sanctuary holographic console',
    }),
    Object.freeze({
      propId: 'prop_scene06_citadel_beacons_hologram',
      kind: 'CITADEL_BEACONS_HOLOGRAM',
      modelPath: null,
      hologramMode: 'BEACONS',
      position: Object.freeze([0.0, 2.05, -1.55]),
      globeRadius: 0.82,
      beaconCount: 8,
      spinSpeedRadPerSec: 0.38,
      emissiveColor: Object.freeze([0.22, 0.82, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.58, 0.18]),
      description: 'Global Deathless Citadel Beacons holographic globe projected above Throne Console',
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
      beamRadius: 0.24,
      outerHaloRadius: 0.58,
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
      position: Object.freeze([0.0, 0.98, -1.85]),
      rotationEuler: Object.freeze([Math.PI, 0.0, 0.0]),
      scale: 1.10,
      pedestalStoneRadius: 0.44,
      pedestalStoneHeight: 0.30,
      emissiveColor: Object.freeze([0.30, 0.95, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.86, 0.40]),
      description: 'Fully awakened Infinity Blade (3 glowing QIP rings) anchored in the Rebirth Console',
    }),
    Object.freeze({
      propId: 'prop_scene08c_earth_shattered_moon_hologram',
      kind: 'PLANETARY_EARTH_MOON_HOLOGRAM',
      modelPath: null,
      hologramMode: 'EARTH_MOON',
      position: Object.freeze([0.0, 2.22, -1.85]),
      originStart: Object.freeze([0.0, 1.32, -1.85]),
      originPeak: Object.freeze([0.0, 2.28, -1.85]),
      riseDurationSec: 2.4,
      earthRadius: 0.88,
      earthSpinRadPerSec: 0.44,
      moonOrbitRadius: 1.62,
      moonRadius: 0.26,
      moonOrbitRadPerSec: 0.36,
      shatteredMoonShardCount: 9,
      emissiveColor: Object.freeze([0.22, 0.88, 1.0]),
      goldAccentColor: Object.freeze([1.0, 0.82, 0.32]),
      narrativeBeatCaption: 'Look at what he guards...',
      description: '3D Rotating Cyan/Gold Holographic Planet Earth & Shattered Moon Projection rising above NODE_18',
    }),
  ]),
});

const PREFIX_ALIASES = Object.freeze({
  SCENE_01: 'SCENE_01_PROLOGUE_INTRO',
  SCENE_02: 'SCENE_02_BLOODLINE_VOW',
  SCENE_03: 'SCENE_03_PLAYER_DEATH_MIDCASTLE',
  SCENE_04: 'SCENE_04A_THRONE_CONFRONTATION_FIRST',
  SCENE_05: 'SCENE_05_JOIN_ME_DISARM_PROMPT',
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
  const matched = ALL_18_CUTSCENE_IDS.find((id) => id.startsWith(rawId));
  return matched || rawId;
}

export function getCutsceneStageProps(sceneIdOrSpec) {
  const canonicalId = resolveCanonicalCutsceneId(sceneIdOrSpec);
  return CUTSCENE_STAGE_PROPS[canonicalId] || Object.freeze([]);
}

/**
 * Complete 18-scene storyboard manifest (`SCENE_01..08C`) pairing every canonical cutscene
 * with its 3D arena `.glb`, lighting zone, representative Siris/Titan panoply, keyframe beat,
 * spoken Pangean/English caption, and 3D stage props.
 */
export const CUTSCENE_STORYBOARD_SPECS = Object.freeze(
  ALL_18_CUTSCENE_IDS.map((sceneId, index) => {
    const cs = CUTSCENES[sceneId];
    const effectiveNodeId = cs.nodeId || 'NODE_02';
    const node = CASTLE_NODES[effectiveNodeId];
    const stageProps = getCutsceneStageProps(sceneId);

    // Pick the most iconic visual beat (preferring hologram/obelisk/disarm climax or spoken dialogue beat)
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

    // Resolve subtitle / Pangean ribbon text for the storyboard frame
    const dialogueBeat = cs.beats.find((b) => b.voiceLineId && VOICE_LINES[b.voiceLineId]?.englishSubtitle) ||
      cs.beats.find((b) => b.voiceLineId);
    const vl = (keyBeat?.voiceLineId && VOICE_LINES[keyBeat.voiceLineId]) ||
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

    // Canonical Siris armor progression across Act I -> Act II -> Act III Awakening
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
        weaponModel: sceneId === 'SCENE_06_ENDING_B_USURPER'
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

    // Canonical opponent Titan per scene
    let titanActor = null;
    if (sceneId === 'SCENE_01_PROLOGUE_INTRO' || sceneId === 'SCENE_01_EXECUTION' ||
        sceneId.startsWith('SCENE_04') || sceneId.startsWith('SCENE_05') || sceneId === 'SCENE_06_ENDING_B_USURPER') {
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
        scale: 1.82,
      };
    } else if (sceneId === 'SCENE_07D_EALOSEUM') {
      titanActor = {
        titanId: 'titan_18',
        bodyModel: 'assets/models/characters/titan_18.glb',
        weaponModel: 'assets/models/equipment/wpn_44.glb',
        shieldModel: null,
        offhandModel: 'assets/models/equipment/wpn_39.glb',
        scale: 1.12,
      };
    } else if (sceneId === 'SCENE_08A_ZEROMECH_INTRO') {
      titanActor = {
        titanId: 'titan_28',
        bodyModel: 'assets/models/characters/titan_28.glb',
        weaponModel: 'assets/models/equipment/wpn_53.glb',
        shieldModel: 'assets/models/equipment/shd_28.glb',
        offhandModel: null,
        scale: 2.10,
      };
    } else if (sceneId === 'SCENE_08B_ARCHARIN_REVEAL' || sceneId === 'SCENE_08C_EARTH_MOON_HOLOGRAM') {
      titanActor = {
        titanId: 'titan_08',
        bodyModel: 'assets/models/characters/titan_08.glb',
        weaponModel: 'assets/models/equipment/wpn_41.glb',
        shieldModel: null,
        offhandModel: 'assets/models/equipment/wpn_42.glb',
        scale: 1.05,
      };
    }

    return Object.freeze({
      storyboardIndex: index + 1,
      sceneId,
      nodeId: effectiveNodeId,
      arenaModelPath: node.modelPath,
      lightingZoneId: node.lightingZoneId,
      chapterTitle: cs.chapterTitle,
      chapterSubtitle: cs.chapterSubtitle,
      pangeanLine,
      subtitleLine,
      keyframeBeat: keyBeat,
      sirisGear: Object.freeze(sirisGear),
      titanActor: titanActor ? Object.freeze(titanActor) : null,
      stageProps,
    });
  })
);

/**
 * Builds deterministic shattered-Moon debris shard offsets around the primary fractured Moon center.
 */
export function computeShatteredMoonShardPositions(moonCenter, orbitPhaseRad = 0, shardCount = 9) {
  const shards = [];
  for (let i = 0; i < shardCount; i += 1) {
    const u = (i / Math.max(1, shardCount)) * Math.PI * 2 + orbitPhaseRad * 1.35;
    const spread = 0.24 + (i % 3) * 0.11;
    const yOff = ((i % 4) - 1.5) * 0.085;
    // Fan shards outward along the shattered hemisphere away from Earth
    const dirX = Math.cos(u) * spread + 0.16;
    const dirZ = Math.sin(u) * spread + 0.10;
    shards.push([
      moonCenter[0] + dirX,
      moonCenter[1] + yOff,
      moonCenter[2] + dirZ,
    ]);
  }
  return shards;
}

/**
 * Optional Three.js helper builder (`threeLib` + `threeScene` when attached):
 * Constructs clean, disposable `THREE.Group` representations for pedestal blades,
 * Obelisk activation columns, and the rotating Earth + Shattered Moon hologram.
 */
export function buildThreeStagePropObject(threeLib, propSpec) {
  if (!threeLib || typeof threeLib.Group !== 'function') return null;
  const root = new threeLib.Group();
  root.name = propSpec.propId;
  root.userData = { propId: propSpec.propId, kind: propSpec.kind };
  if (Array.isArray(propSpec.position) && root.position?.set) {
    root.position.set(propSpec.position[0], propSpec.position[1], propSpec.position[2]);
  }

  const addMesh = (geom, colorArr, opacity = 0.85, wireframe = false) => {
    if (!geom || typeof threeLib.Mesh !== 'function') return null;
    const MatCtor = threeLib.MeshBasicMaterial || threeLib.MeshStandardMaterial;
    const mat = MatCtor
      ? new MatCtor({
          color: typeof threeLib.Color === 'function'
            ? new threeLib.Color(colorArr[0], colorArr[1], colorArr[2])
            : 0x38e0ff,
          transparent: opacity < 1.0,
          opacity,
          wireframe,
        })
      : { dispose() {} };
    const mesh = new threeLib.Mesh(geom, mat);
    root.add(mesh);
    return mesh;
  };

  if (propSpec.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM') {
    if (typeof threeLib.SphereGeometry === 'function') {
      const earthMesh = addMesh(
        new threeLib.SphereGeometry(propSpec.earthRadius || 0.88, 24, 16),
        propSpec.emissiveColor || [0.22, 0.88, 1.0],
        0.55,
        true
      );
      if (earthMesh) earthMesh.name = 'holo_planet_earth';

      const moonMesh = addMesh(
        new threeLib.SphereGeometry(propSpec.moonRadius || 0.26, 16, 12),
        [0.58, 0.92, 1.0],
        0.72,
        false
      );
      if (moonMesh) {
        moonMesh.name = 'holo_shattered_moon';
        moonMesh.position?.set?.(propSpec.moonOrbitRadius || 1.62, 0.18, 0);
      }
    }
    if (typeof threeLib.TorusGeometry === 'function') {
      const ringMesh = addMesh(
        new threeLib.TorusGeometry((propSpec.earthRadius || 0.88) * 1.32, 0.018, 8, 48),
        propSpec.goldAccentColor || [1.0, 0.82, 0.32],
        0.82,
        false
      );
      if (ringMesh) ringMesh.name = 'holo_orbital_gold_ring';
    }
  } else if (propSpec.kind === 'OBELISK_ACTIVATION_BEAM') {
    if (typeof threeLib.CylinderGeometry === 'function') {
      const r = propSpec.beamRadius || 0.24;
      const h = propSpec.beamHeight || 4.65;
      const beamMesh = addMesh(
        new threeLib.CylinderGeometry(r * 0.72, r, h, 20, 1, true),
        propSpec.emissiveColor || [0.20, 0.92, 1.0],
        0.62,
        false
      );
      if (beamMesh) {
        beamMesh.name = 'obelisk_cyan_beam_column';
        beamMesh.position?.set?.(0, h * 0.5, 0);
      }
    }
  } else if (propSpec.kind === 'INFINITY_BLADE_PEDESTAL' || propSpec.kind === 'FALLEN_INFINITY_BLADE') {
    if (typeof threeLib.CylinderGeometry === 'function') {
      const bladeProxy = addMesh(
        new threeLib.CylinderGeometry(0.035, 0.02, 1.18, 8),
        propSpec.emissiveColor || [0.30, 0.90, 1.0],
        0.92,
        false
      );
      if (bladeProxy) bladeProxy.name = 'infinity_blade_stage_proxy';
    }
  } else if (propSpec.kind === 'CITADEL_BEACONS_HOLOGRAM') {
    if (typeof threeLib.SphereGeometry === 'function') {
      const globe = addMesh(
        new threeLib.SphereGeometry(propSpec.globeRadius || 0.82, 20, 14),
        propSpec.emissiveColor || [0.22, 0.82, 1.0],
        0.48,
        true
      );
      if (globe) globe.name = 'holo_citadel_beacons_globe';
    }
  }

  return root;
}

export class CutsceneDirector {
  constructor({ renderer = null, assetLoader = null, threeScene = null, threeLib = null } = {}) {
    this.renderer = renderer;
    this.assetLoader = assetLoader;
    this.threeScene = threeScene;
    this.threeLib = threeLib;

    this.activeSceneId = null;
    this.elapsedSec = 0;
    this.activeProps = [];
    this.activeNativeInstances = [];
    this.activeThreeObjects = [];
    this.activeHologramState = null;
    this.activeBeamState = null;
    this.totalMountedCount = 0;
    this.totalDisposedCount = 0;
    this._mountToken = 0;
  }

  getSceneProps(sceneIdOrSpec) {
    return getCutsceneStageProps(sceneIdOrSpec);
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
    this.elapsedSec = 0;
    this.activeProps = descriptors.map((d) => ({
      ...d,
      position: [...d.position],
      currentPosition: [...d.position],
      pulseIntensity: 1.0,
    }));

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

      // 2) Holographic Earth + Shattered Moon (`SCENE_08C`) or Citadel Beacons (`SCENE_06`)
      if (prop.kind === 'PLANETARY_EARTH_MOON_HOLOGRAM') {
        const startOrigin = prop.originStart ? [...prop.originStart] : [...prop.position];
        const moonCenter = [
          startOrigin[0] + prop.moonOrbitRadius,
          startOrigin[1] + 0.16,
          startOrigin[2],
        ];
        this.activeHologramState = {
          propId: prop.propId,
          mode: 'EARTH_MOON',
          narrativeBeatCaption: prop.narrativeBeatCaption,
          origin: startOrigin,
          originStart: [...startOrigin],
          originPeak: prop.originPeak ? [...prop.originPeak] : [...prop.position],
          riseDurationSec: prop.riseDurationSec || 2.4,
          riseProgress01: 0.0,
          earthRadius: prop.earthRadius,
          earthYawRad: 0.0,
          earthSpinRadPerSec: prop.earthSpinRadPerSec || 0.44,
          moonOrbitRadius: prop.moonOrbitRadius || 1.62,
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
   * Advances stage prop animations (rising Earth/Shattered Moon hologram, orbital rotation, Obelisk beam pulse).
   */
  update(dt) {
    const step = Math.max(0, Number(dt) || 0);
    if (!this.activeSceneId || step === 0) return this.getSnapshot();
    this.elapsedSec += step;

    if (this.activeHologramState) {
      const h = this.activeHologramState;
      const dur = Math.max(0.001, h.riseDurationSec || 2.0);
      const rawT = Math.min(1.0, this.elapsedSec / dur);
      // Smoothstep rise curve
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
        const r = h.moonOrbitRadius || 1.62;
        h.moonCenter = [
          h.origin[0] + Math.cos(h.moonOrbitRad) * r,
          h.origin[1] + 0.24 * Math.sin(h.moonOrbitRad * 0.85) + 0.14,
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

    this.activeSceneId = null;
    this.elapsedSec = 0;
    this.activeProps = [];
    this.activeHologramState = null;
    this.activeBeamState = null;
  }

  getSnapshot() {
    return {
      activeSceneId: this.activeSceneId,
      elapsedSec: this.elapsedSec,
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

  /**
   * Non-invasively binds a `CutsceneDirector` onto an `InfinityBladeGame` instance so
   * `playCutscene`, `stepFrame`, and cutscene completion automatically spawn, animate, and dispose 3D stage props.
   */
  static attachToGame(game, opts = {}) {
    if (!game) throw new Error('CutsceneDirector.attachToGame requires a game instance');
    if (game.cutsceneDirector instanceof CutsceneDirector) return game.cutsceneDirector;

    const director = new CutsceneDirector({
      renderer: game.renderer,
      assetLoader: typeof game._safeLoadGLB === 'function' ? (p) => game._safeLoadGLB(p) : null,
      threeScene: opts.threeScene || null,
      threeLib: opts.threeLib || null,
    });
    game.cutsceneDirector = director;

    const origPlayCutscene = game.playCutscene.bind(game);
    game.playCutscene = function wrappedPlayCutscene(cutsceneSpec, onComplete, cameraShot = null) {
      const canonicalId = resolveCanonicalCutsceneId(cutsceneSpec);
      const keepHoloAfter =
        canonicalId === 'SCENE_08C_EARTH_MOON_HOLOGRAM' || canonicalId === 'SCENE_06_ENDING_B_USURPER';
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

    return director;
  }
}
