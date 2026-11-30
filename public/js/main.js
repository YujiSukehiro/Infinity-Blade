
import { Vec3, Quat, SpringDamper1D, clamp, lerp, intersectRaySphere } from './engine/math.js';
import { GLTFInstance, uploadParsedGLB } from './engine/gltf_loader.js';
import { CAMERA_STATES, CameraChoreographer } from './engine/camera_rails.js';
import { InfinityBladeRenderer } from './engine/renderer_pbr.js';
import { deviceAssetStore } from './engine/device_asset_store.js';

import { UIManager, UI_SCREENS } from './ui/ui_manager.js';
import { WebAudioMixer, resolveIB1MusicTrack } from './audio/webaudio_mixer.js';

import {
  ALL_ITEMS,
  ITEMS_BY_ID,
  getEffectiveItemSpec,
  isItemUnlockedInStore,
} from './data/items_db.js';
import { getRingAvailableSpells } from './data/spells_db.js';
import { getTitanById, STAB_SOCKETS } from './data/enemies_db.js';
import { ATTACK_CHAINS } from './combat/enemy_ai.js';
import { CASTLE_NODES, getAvailableOutgoingLinks } from './data/castle_graph.js';
import { CUTSCENES, VOICE_LINES, formatGenerationalCard } from './data/dialogue_pangean.js';

import {
  ALL_ACHIEVEMENT_IDS,
  ACHIEVEMENTS_DB,
  evaluateAndUnlockAchievements,
} from './game/achievements.js';
import {
  SaveSystem,
  STARTER_LOADOUT,
  PROLOGUE_LOADOUT,
} from './game/save_system.js';
import {
  beginCastleRun,
  completePrologueNormal,
  triggerNegativeBloodlineFromPrologue,
  restartBloodlineOne,
  computeNodeEncounterSpec,
  advanceToCastleNode,
  collectWorldPickup,
  openCastleChest,
  activateObeliskInDungeon,
  recordNodeVictory,
  handlePlayerDeath,
  resolveGodKingMidFightChoice,
  completeGodKingVictory,
  completeRebirthChamberVictory,
  continueCurrentCycleAfterArcharin,
  startNewGamePlus as startBloodlineNewGamePlus,
  SurvivorArenaSession,
  MultiplayerArenaMatch,
  ARENA_PLAYABLE_TITANS,
  MP_PLAYABLE_TITANS,
} from './game/bloodlines.js';
import {
  ANIMATION_MANIFEST,
  CLASH_STRAIN_CLIP_CANDIDATES,
  PARRY_COUNTER_SLASH_CANDIDATES,
  TITAN_SHIELD_BASH_KICK_CANDIDATES,
  TITAN_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES,
  resolveTitanBigMoveCandidates,
  RIG_DEATH_COLLAPSE_BY_RIG,
  resolveRigDeathCollapseCandidates,
  resolveRigDeathShockwaveSchedule,
  BOSS_INTRO_TAUNT_BY_TITAN_ID,
  resolveBossIntroTauntCandidates,
  resolveDirectionalHitReactCandidates,
} from './game/animation_manifest.js';
import {
  EQUIP_SLOTS,
  computePlayerTotals,
  xpRequiredForNextLevel,
  getItemMasteryTargetXP,
  isItemMasteredInCycle,
  computeBattleVictoryXP,
  distributeBattleXPToLoadout,
  masterItemWithGold,
  equipItem,
  buyStoreItem,
  sellInventoryItem,
  grantFreeItemDrop,
  allocateSkillPoint,
  resetAllocatedStats,
  useHealthPotion,
  restoreShieldBetweenBattles,
  computeBattleGoldDrop,
} from './game/progression_xp.js';

import {
  DIR,
  DIR_VECTORS,
  DIR_ANIM_CLIPS,
  CombatInputController,
  clampSwipeSensitivity,
} from './combat/gestures.js';
import {
  GamepadController,
  GAMEPAD_STICK_THRESHOLDS,
  GAMEPAD_BUTTONS,
  HAPTIC_RUMBLE_PRESETS,
} from './input/gamepad_controller.js';
import { MagicRuneRecognizer } from './combat/magic_runes.js';
import {
  FIXED_DT,
  DUEL_STATES,
  CombatFSM,
  ArenaTitanController,
  WEAPON_WEIGHT_CLASSES,
  resolveWeaponWeightClass,
  resolveWeaponWeightProfile,
  STRIKE_CLIP_APEX_SPECS,
  resolveStrikeApexSpec,
  computeComboCrescendoProfile,
  COMBO_ESCALATION_SPARK_COUNTS,
  computeComboEscalationProfile,
  BOSS_ENRAGE_AURA_PALETTES,
  resolveBossEnrageAuraState,
  classifyShieldMaterial,
  HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
  GIANT_WEAPON_STAGES,
  GIANT_DISARM_EVENTS,
  getGiantWeaponStage,
  DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,
  buildDualWieldTwinCombo,
  classifyTitanStrikeFloorTier,
  computeHumanPlayableWindupFloorSec,
  PERFECT_PARRY_RIPOSTE_SPEC,
  DODGE_COUNTER_FLANK_SPEC,
  STORE_ZOOM_MODES,
  SUB_BASS_IMPACT_TIERS,
  resolveSubBassImpactTier,
  CANONICAL_EIGHT_OCTANTS,
  PARRY_ANGLE_TOLERANCE_SPEC,
  classifySwipeVectorToOctant,
  resolveEnemySwingTrajectory,
  evaluateParryAngle,
  CANONICAL_SIX_ELEMENTS,
  normalizeCombatElementType,
  COMBAT_GRADE_TIERS,
  computeDuelPerformanceReport,
} from './combat/combat_fsm.js';

export {
  BOSS_INTRO_TAUNT_BY_TITAN_ID,
  resolveBossIntroTauntCandidates,
  PARRY_COUNTER_SLASH_CANDIDATES,
  RIG_DEATH_COLLAPSE_BY_RIG,
  resolveRigDeathCollapseCandidates,
  resolveRigDeathShockwaveSchedule,
  PERFECT_PARRY_RIPOSTE_SPEC,
  DODGE_COUNTER_FLANK_SPEC,
  STORE_ZOOM_MODES,
  SUB_BASS_IMPACT_TIERS,
  resolveSubBassImpactTier,
  CANONICAL_EIGHT_OCTANTS,
  PARRY_ANGLE_TOLERANCE_SPEC,
  classifySwipeVectorToOctant,
  resolveEnemySwingTrajectory,
  evaluateParryAngle,
  CANONICAL_SIX_ELEMENTS,
  normalizeCombatElementType,
  COMBAT_GRADE_TIERS,
  computeDuelPerformanceReport,
  WEAPON_WEIGHT_CLASSES,
  resolveWeaponWeightClass,
  resolveWeaponWeightProfile,
  MP_PLAYABLE_TITANS,
  MultiplayerArenaMatch,
  HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
  GIANT_WEAPON_STAGES,
  GIANT_DISARM_EVENTS,
  getGiantWeaponStage,
  DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,
  buildDualWieldTwinCombo,
  classifyTitanStrikeFloorTier,
  computeHumanPlayableWindupFloorSec,
  GamepadController,
  GAMEPAD_STICK_THRESHOLDS,
  GAMEPAD_BUTTONS,
  HAPTIC_RUMBLE_PRESETS,
  COMBO_ESCALATION_SPARK_COUNTS,
  computeComboEscalationProfile,
  BOSS_ENRAGE_AURA_PALETTES,
  resolveBossEnrageAuraState,
};

const CANONICAL_24_BONES = Object.freeze([
  { name: 'Root', parent: -1, t: [0, 0, 0] },
  { name: 'Hips', parent: 0, t: [0, 0.96, 0] },
  { name: 'Spine', parent: 1, t: [0, 0.18, 0] },
  { name: 'Chest', parent: 2, t: [0, 0.24, 0] },
  { name: 'Neck', parent: 3, t: [0, 0.22, 0] },
  { name: 'Head', parent: 4, t: [0, 0.14, 0] },
  { name: 'Clavicle.L', parent: 3, t: [0.14, 0.16, 0] },
  { name: 'UpperArm.L', parent: 6, t: [0.12, -0.04, 0] },
  { name: 'ForeArm.L', parent: 7, t: [0, -0.28, 0] },
  { name: 'Hand.L', parent: 8, t: [0, -0.25, 0] },
  { name: 'ShieldMount.L', parent: 8, t: [0.05, -0.14, 0.06] },
  { name: 'Clavicle.R', parent: 3, t: [-0.14, 0.16, 0] },
  { name: 'UpperArm.R', parent: 11, t: [-0.12, -0.04, 0] },
  { name: 'ForeArm.R', parent: 12, t: [0, -0.28, 0] },
  { name: 'Hand.R', parent: 13, t: [0, -0.25, 0] },
  { name: 'WeaponMount.R', parent: 14, t: [0, -0.04, 0.04] },
  { name: 'Thigh.L', parent: 1, t: [0.12, -0.06, 0] },
  { name: 'Shin.L', parent: 16, t: [0, -0.44, 0] },
  { name: 'Foot.L', parent: 17, t: [0, -0.42, 0] },
  { name: 'Toe.L', parent: 18, t: [0, -0.04, 0.12] },
  { name: 'Thigh.R', parent: 1, t: [-0.12, -0.06, 0] },
  { name: 'Shin.R', parent: 20, t: [0, -0.44, 0] },
  { name: 'Foot.R', parent: 21, t: [0, -0.42, 0] },
  { name: 'Toe.R', parent: 22, t: [0, -0.04, 0.12] },
]);

export function createProceduralFallbackParsedGLB(label = 'fallback') {
  const nodes = CANONICAL_24_BONES.map((b, index) => ({
    index,
    name: b.name,
    parent: b.parent,
    children: [],
    mesh: index === 0 ? 0 : null,
    skin: index === 0 ? 0 : null,
    translation: new Float32Array(b.t),
    rotation: new Float32Array([0, 0, 0, 1]),
    scale: new Float32Array([1, 1, 1]),
    matrix: null,
  }));
  for (const nd of nodes) {
    if (nd.parent >= 0) nodes[nd.parent].children.push(nd.index);
  }

  const positions = new Float32Array([
    -0.25, 0.0, -0.2, 0.25, 0.0, -0.2, 0.25, 1.8, -0.2, -0.25, 1.8, -0.2,
    -0.25, 0.0, 0.2, 0.25, 0.0, 0.2, 0.25, 1.8, 0.2, -0.25, 1.8, 0.2,
  ]);
  const normals = new Float32Array([
    0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1,
    0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1,
  ]);
  const tangents = new Float32Array([
    1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1,
    1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1,
  ]);
  const uvs = new Float32Array([
    0, 0, 1, 0, 1, 1, 0, 1,
    0, 0, 1, 0, 1, 1, 0, 1,
  ]);
  const joints = new Uint8Array(8 * 4);
  const weights = new Float32Array(8 * 4);
  for (let i = 0; i < 8; i += 1) {
    joints[i * 4] = 1;
    weights[i * 4] = 1.0;
  }
  const indices = new Uint16Array([
    0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6,
    0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5,
  ]);

  const ibms = new Float32Array(24 * 16);
  for (let i = 0; i < 24; i += 1) {
    ibms[i * 16] = 1;
    ibms[i * 16 + 5] = 1;
    ibms[i * 16 + 10] = 1;
    ibms[i * 16 + 15] = 1;
  }

  const clipDurations = {
    Idle_Combat: 1.20,
    Idle_Exploration: 1.20,
    Idle_Store_Portrait: 1.20,
    Draw_Unsheathe: 0.95,
    Sheathe_Stow: 0.95,
    Equip_Weapon_Flourish: 1.05,
    Equip_Shield_Brace: 0.95,
    Equip_Armor_Flex: 1.05,
    Equip_Helm_Check: 0.90,
    Equip_Ring_Check: 0.95,
    Use_Potion_Drink: 1.30,
    Combo_Finish_Huge: 1.25,
    Combo_Finish_Mega: 1.38,
    Combo_Finish_Ultra: 1.55,
    Super_Strike: 1.85,
    Raidriar_Helio_Tempest: 1.68,
    ZeroMech_Hydraulic_Slam: 1.82,
    Archarin_Mirror_Fury: 1.62,
    Giant_Overhead_Smash: 1.58,
    Hit_React_Left: 0.62,
    Hit_React_Right: 0.62,
    Hit_React_Heavy: 0.84,
    Hit_React_Light: 0.54,
    Clash_Strain_Loop: 0.90,
    Parry_Counter_Slash: 0.96,
    Intro_Taunt_Raidriar: 1.52,
    Intro_Taunt_ZeroMech: 1.56,
    Intro_Taunt_Gortoel: 1.50,
    Intro_Taunt_Kuero: 1.46,
    Intro_Taunt_Ealoseum: 1.50,
    Titan_Shield_Bash_Kick: 1.38,
    Titan_Unblockable_Sky_Cleave: 1.62,
    Giant_Pillar_Sweep: 1.54,
    Giant_Foot_Stomp: 1.36,
    Giant_Bear_Grab: 1.58,
    Dual_Cross_Scissor: 1.18,
    Dual_Whirlwind: 1.24,
    Jester_Owl_Spin_Flip: 1.28,
  };
  const clipNames = [
    'Idle_Combat', 'Idle_Exploration', 'Idle_Store_Portrait',
    'Intro_Taunt', 'Intro_Taunt_Raidriar', 'Intro_Taunt_ZeroMech',
    'Intro_Taunt_Gortoel', 'Intro_Taunt_Kuero', 'Intro_Taunt_Ealoseum',
    'Walk_Exploration',
    'Draw_Unsheathe', 'Sheathe_Stow',
    'Equip_Weapon_Flourish', 'Equip_Shield_Brace', 'Equip_Armor_Flex',
    'Equip_Helm_Check', 'Equip_Ring_Check', 'Use_Potion_Drink',
    'Slash_L2R', 'Slash_R2L', 'Slash_U2D', 'Slash_D2U',
    'Slash_UL2DR', 'Slash_UR2DL', 'Slash_DL2UR', 'Slash_DR2UL',
    'Combo_Finish_Heavy', 'Combo_Finish_Huge', 'Combo_Finish_Mega', 'Combo_Finish_Ultra',
    'Parry_Counter_Slash', 'Super_Strike', 'Stab_Thrust', 'Dodge_Left', 'Dodge_Right',
    'Block_Idle', 'Block_Impact', 'Block_Impact_Light', 'Shield_Break_Stagger',
    'Parry_Deflect', 'Parry_Left', 'Parry_Right',
    'Parry_R', 'Parry_UR', 'Parry_U', 'Parry_UL', 'Parry_L', 'Parry_DL', 'Parry_D', 'Parry_DR',
    'Stepback_Retreat',
    'Titan_Shield_Bash_Kick', 'Titan_Unblockable_Sky_Cleave',
    'Attack_Shield_Bash', 'Attack_Kick_Roundhouse', 'Attack_Punch_Backhand',
    'Giant_Foot_Stomp', 'Giant_Pillar_Sweep', 'Giant_Overhead_Smash', 'Giant_Bear_Grab',
    'Dual_Cross_Scissor', 'Dual_Whirlwind', 'Jester_Owl_Spin_Flip', 'GodKing_Infinity_Flurry',
    'Raidriar_Helio_Tempest', 'ZeroMech_Hydraulic_Slam', 'Archarin_Mirror_Fury',
    'Dizzy_Stun_Open', 'Blade_Clash_Loop', 'Clash_Strain_Loop', 'Super_Activation',
    'Magic_Cast_Rune', 'Hit_React', 'Hit_React_Light', 'Hit_React_Left', 'Hit_React_Right', 'Hit_React_Heavy', 'Death_Collapse',
  ];
  const animations = clipNames.map((name) => {
    const dur = clipDurations[name] || 0.60;
    return {
      name,
      duration: dur,
      samplers: [
        {
          input: new Float32Array([0, dur * 0.5, dur]),
          output: new Float32Array([0, 0, 0, 1, 0, 0.12, 0, 0.9927, 0, 0, 0, 1]),
          interpolation: 'LINEAR',
        },
      ],
      channels: [{ samplerIndex: 0, targetNode: 3, path: 'rotation' }],
    };
  });

  return {
    label,
    nodes,
    meshes: [
      {
        name: label,
        primitives: [
          {
            positions,
            normals,
            tangents,
            uvs,
            joints,
            weights,
            indices,
            vertexCount: 8,
            indexCount: indices.length,
            materialIndex: 0,
          },
        ],
      },
    ],
    materials: [
      {
        name: 'default_steel',
        baseColorFactor: new Float32Array([0.76, 0.78, 0.82, 1.0]),
        metallicFactor: 0.88,
        roughnessFactor: 0.32,
        emissiveFactor: new Float32Array([0, 0, 0]),
        baseColorTex: null,
        ormTex: null,
        normalTex: null,
        emissiveTex: null,
        doubleSided: true,
      },
    ],
    images: [],
    skins: [
      {
        name: 'Armature',
        joints: Array.from({ length: 24 }, (_, i) => i),
        inverseBindMatrices: ibms,
      },
    ],
    animations,
    boundsMin: new Float32Array([-0.25, 0, -0.2]),
    boundsMax: new Float32Array([0.25, 1.8, 0.2]),
  };
}

export class HeadlessSceneRenderer {
  constructor(width = 960, height = 540) {
    this.width = width;
    this.height = height;
    this.camera = new CameraChoreographer(width / height);
    this.instances = new Set();
    this.assetCache = new Map();
    this.activeZoneNode = 'NODE_01';
    this.hologramMode = null;
    this.hologramOrigin = Vec3.create(0, 1.85, 0);
    this.elapsedTime = 0;
    this.vfx = {
      trails: new Map(),
      particles: [],
      pushBladeSample: (key, base, tip, t, paletteKey) => {
        const prev = this.vfx.trails.get(key);
        const samples = prev?.samples ? prev.samples : [];
        samples.push({ base: [...base], tip: [...tip], time: t });
        this.vfx.trails.set(key, { base: [...base], tip: [...tip], t, paletteKey, samples });
      },
      clearTrail: (key) => {
        if (key) this.vfx.trails.delete(key);
        else this.vfx.trails.clear();
      },
      spawnParrySparks: () => {},
      spawnBloodAndArmorHit: () => {},
      spawnShieldShatter: () => {},
      spawnElementalBurst: () => {},
      spawnElementalHitBurst: () => {},
      spawnSpellCastEffect: () => {},
      spawnGroundShockwave: () => {},
      spawnLootFountain: () => {},
      spawnClashGrindSparks: () => {},
    };
  }

  setShieldDamageRatio() {}
  setTitanWeaponStage(stage = 'CLUB') {
    const norm = String(stage || 'CLUB').trim().toUpperCase();
    this.titanWeaponStage = norm;
    return norm;
  }
  setWeaponTrailElement(element = null) {
    const norm = resolveWeaponTrailElement(element) || 'DEFAULT';
    this._weaponTrailElement = norm;
    return norm;
  }
  getWeaponTrailElement() {
    return this._weaponTrailElement || 'DEFAULT';
  }
  setReducedMotionScale(scale = undefined) {
    let norm = 1.0;
    if (scale === undefined || scale === null) {
      const prefersReduce = Boolean(
        globalThis.window?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
      );
      norm = prefersReduce ? 0.0 : 1.0;
    } else if (Number.isFinite(Number(scale))) {
      norm = Math.max(0.0, Math.min(1.0, Number(scale)));
    }
    this._reducedMotionScale = norm;
    this.camera?.setReducedMotionScale?.(norm);
    return norm;
  }
  getReducedMotionScale() {
    return this._reducedMotionScale ?? 1.0;
  }
  setStoreZoomMode(mode = 'HERO') {
    const norm = String(mode || 'HERO').trim().toUpperCase().startsWith('FULL')
      ? 'FULL_BODY'
      : 'HERO';
    this.storeZoomMode = norm;
    this.camera?.setStoreZoomMode?.(norm);
    return norm;
  }
  setBloodlineAtmosphere() {}
  resizeToDisplaySize() {}
  setZoneByNode(nodeId) { this.activeZoneNode = nodeId; }
  setZonePalette() {}
  triggerContactFlash() {}

  async loadGLBAsset(url) {
    if (this.assetCache.has(url)) return this.assetCache.get(url);
    const parsed = createProceduralFallbackParsedGLB(url);
    const asset = { parsed, gpuMeshes: null, url };
    this.assetCache.set(url, asset);
    return asset;
  }

  spawnInstance(uploadedAsset) {
    const inst = new GLTFInstance(uploadedAsset);
    this.instances.add(inst);
    return inst;
  }

  removeInstance(inst) {
    this.instances.delete(inst);
  }

  clearScene() {
    this.instances.clear();
    this.vfx.trails.clear();
    this.hologramMode = null;
    this._weaponTrailElement = 'DEFAULT';
  }

  renderFrame(rawDt) {
    const camStep = this.camera.update(rawDt);
    const scaledDt = rawDt * camStep.worldTimeScale;
    this.elapsedTime += scaledDt;
    if (!camStep.hitstopActive) {
      for (const inst of this.instances) {
        inst.update(scaledDt);
      }
    }
    return camStep;
  }
}

export function compileCutsceneForUI(cutsceneSpec, templateVars = {}) {
  if (!cutsceneSpec) return null;
  if (Array.isArray(cutsceneSpec.lines)) return cutsceneSpec;

  const yearsStr = templateVars.headline
    ? String(templateVars.headline)
    : `${String(templateVars.yearsLater ?? 20)} YEARS LATER`;
  const rawTitle = cutsceneSpec.titleCard
    || (cutsceneSpec.titleCardTemplate
      ? cutsceneSpec.titleCardTemplate
          .replace('{YEARS} YEARS LATER', yearsStr)
          .replace('{YEARS}', String(templateVars.yearsLater ?? 20))
          .replace('{BLOODLINE}', String(templateVars.bloodline ?? 1))
      : '');

  const attachBeatChoreo = (obj, beat) => ({
    ...obj,
    eyeFrom: beat.eyeFrom || beat.from || null,
    eyeTo: beat.eyeTo || beat.to || null,
    lookAt: beat.lookAt || null,
    fov: beat.fov || null,
    sirisAnim: beat.sirisAnim || null,
    titanAnim: beat.titanAnim || null,
    sirisPos: beat.sirisPos || null,
    titanPos: beat.titanPos || null,
    vfx: beat.vfx || null,
  });

  const lines = [];
  for (const beat of cutsceneSpec.beats || []) {
    if (beat.kind === 'dialogue' && beat.voiceLineId && VOICE_LINES[beat.voiceLineId]) {
      const vl = VOICE_LINES[beat.voiceLineId];
      lines.push(
        attachBeatChoreo(
          {
            voiceId: vl.id,
            speaker: vl.speakerName,
            pangean: vl.pangeanText,
            english: vl.englishSubtitle,
            durationSec: Math.max(2.0, vl.durationSec ?? 3.0),
            anim: beat.anim || null,
          },
          beat
        )
      );
    } else if (beat.kind === 'camera_crane' || beat.kind === 'camera_orbit') {
      lines.push(
        attachBeatChoreo(
          {
            voiceId: null,
            speaker: '',
            pangean: '',
            english: rawTitle.replace(/\n/g, ' — '),
            durationSec: Math.max(1.6, beat.durationSec ?? 2.2),
          },
          beat
        )
      );
    } else if (beat.kind === 'gesture' && (beat.durationSec ?? 0) > 0) {
      lines.push(
        attachBeatChoreo(
          {
            voiceId: null,
            speaker: '',
            pangean: '',
            english: lines.length > 0 ? lines[lines.length - 1].english : rawTitle,
            durationSec: Math.max(1.2, beat.durationSec),
            actor: beat.actor || null,
            anim: beat.anim || null,
          },
          beat
        )
      );
    } else if (beat.kind === 'action' && (beat.durationSec ?? 0) > 0) {
      lines.push(
        attachBeatChoreo(
          {
            voiceId: null,
            speaker: '',
            pangean: '',
            english: rawTitle.replace(/\n/g, ' — '),
            durationSec: Math.min(2.8, Math.max(1.1, beat.durationSec)),
            anim: beat.anim || null,
          },
          beat
        )
      );
    }
  }

  if (lines.length === 0) {
    lines.push({
      voiceId: null,
      speaker: '',
      pangean: '',
      english: rawTitle || '',
      durationSec: 1.8,
    });
  }

  return {
    id: cutsceneSpec.id,
    title: rawTitle || cutsceneSpec.id,
    musicTrack: cutsceneSpec.musicTrack || null,
    lines,
  };
}

export const ARENA_MULTIPLAYER_TITANS = MP_PLAYABLE_TITANS;

export const CAREER_STATS_STORAGE_PREFIX = 'ib1_2010_career_stats_';

export function normalizeCareerStats(raw = null, slot = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const toNonNegInt = (v, fb = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : fb;
  };

  const titansSlain = toNonNegInt(src.titansSlain ?? src.enemiesDefeated, 0);
  const flawlessVictories = Math.max(
    toNonNegInt(src.flawlessVictories, 0),
    toNonNegInt(src.flawlessDuels, 0)
  );
  const highestComboChain = toNonNegInt(src.highestComboChain ?? src.maxComboChain, 0);
  const survivorBestWave = Math.max(
    toNonNegInt(src.survivorBestWave ?? src.bestSurvivorWave, 0),
    toNonNegInt(slot?.bestSurvivorWave, 0)
  );

  const endingSet = new Set();
  const rawEndings = src.endingsUnlocked ?? [];
  if (Array.isArray(rawEndings) || rawEndings instanceof Set) {
    for (const entry of rawEndings) {
      const up = String(entry || '').trim().toUpperCase();
      if (up === 'A' || up === 'ENDING_A') endingSet.add('ENDING_A');
      else if (up === 'B' || up === 'ENDING_B') endingSet.add('ENDING_B');
      else if (up === 'C' || up === 'ENDING_C') endingSet.add('ENDING_C');
    }
  }
  if (slot?.joinedGodKing) endingSet.add('ENDING_A');
  if (slot?.defeatedGodKing || (slot?.godKingKillsTotal ?? 0) > 0) endingSet.add('ENDING_B');
  if (
    slot?.defeatedZeroMech ||
    slot?.newGamePlusEligible ||
    (slot?.ngPlusCycle ?? 0) > 0
  ) {
    endingSet.add('ENDING_C');
  }
  const endingsUnlocked = ['ENDING_A', 'ENDING_B', 'ENDING_C'].filter((e) => endingSet.has(e));

  let itemsMastered = toNonNegInt(src.itemsMastered, 0);
  if (slot?.itemProgress && typeof slot.itemProgress === 'object') {
    let masteredCnt = 0;
    for (const item of ALL_ITEMS) {
      const rec = slot.itemProgress[item.id];
      if (
        rec &&
        (rec.everMastered ||
          (rec.masteryCount ?? 0) > 0 ||
          (rec.masteredCycle ?? -1) >= 0)
      ) {
        masteredCnt += 1;
      }
    }
    itemsMastered = Math.max(itemsMastered, masteredCnt);
  }
  const totalItems = ALL_ITEMS.length;
  itemsMastered = Math.min(totalItems, itemsMastered);

  let achievementsUnlocked = toNonNegInt(src.achievementsUnlocked, 0);
  if (slot?.unlockedAchievements && typeof slot.unlockedAchievements === 'object') {
    const achCnt = ALL_ACHIEVEMENT_IDS.filter((id) => Boolean(slot.unlockedAchievements[id])).length;
    achievementsUnlocked = Math.max(achievementsUnlocked, achCnt);
  }
  const totalAchievements = ALL_ACHIEVEMENT_IDS.length;
  achievementsUnlocked = Math.min(totalAchievements, achievementsUnlocked);

  return {
    titansSlain,
    flawlessVictories,
    flawlessDuels: flawlessVictories,
    highestComboChain,
    endingsUnlocked,
    survivorBestWave,
    itemsMastered,
    totalItems,
    achievementsUnlocked,
    totalAchievements,
  };
}

export function syncSaveSlotState(slot) {
  if (!slot.itemProgress) slot.itemProgress = {};
  if (!Array.isArray(slot.ownedItems)) slot.ownedItems = [];
  if (!slot.itemMastery) slot.itemMastery = {};
  if (!slot.unlockFlags) {
    slot.unlockFlags = {
      defeatedGodKing: false,
      defeatedZeroMech: false,
      reachedNegativeBloodline10: false,
      slainKuero: false,
      slainGortoel: false,
      slainEaloseum: false,
    };
  }

  for (const item of ALL_ITEMS) {
    if (!slot.itemProgress[item.id]) {
      slot.itemProgress[item.id] = {
        itemId: item.id,
        owned: false,
        xp: 0,
        masteredCycle: -1,
        everMastered: false,
        masteryCount: 0,
      };
    }
  }

  for (const id of slot.ownedItems) {
    if (slot.itemProgress[id]) slot.itemProgress[id].owned = true;
  }
  for (const eqSlot of EQUIP_SLOTS) {
    const eqId = slot.equipped?.[eqSlot];
    if (eqId && slot.itemProgress[eqId]) {
      slot.itemProgress[eqId].owned = true;
    }
  }

  const rebuiltOwned = [];
  for (const [id, rec] of Object.entries(slot.itemProgress)) {
    if (rec.owned) rebuiltOwned.push(id);
    const mLegacy = slot.itemMastery[id];
    if (mLegacy && mLegacy.xp > rec.xp) {
      rec.xp = mLegacy.xp;
    }
    slot.itemMastery[id] = {
      xp: rec.xp,
      masteredTier: rec.masteryCount || (rec.masteredCycle >= 0 ? rec.masteredCycle + 1 : 0),
    };
  }
  slot.ownedItems = rebuiltOwned;

  slot.defeatedGodKing = Boolean(slot.defeatedGodKing || slot.unlockFlags.defeatedGodKing || slot.godKingKillsTotal > 0);
  slot.unlockFlags.defeatedGodKing = slot.defeatedGodKing;

  slot.defeatedZeroMech = Boolean(slot.defeatedZeroMech || slot.unlockFlags.defeatedZeroMech || slot.newGamePlusEligible);
  slot.unlockFlags.defeatedZeroMech = slot.defeatedZeroMech;

  slot.reachedNegativeBloodline10 = Boolean(
    slot.reachedNegativeBloodline10 ||
    slot.darkMechUnlocked ||
    slot.unlockFlags.reachedNegativeBloodline10 ||
    slot.bloodline <= -10
  );
  slot.darkMechUnlocked = slot.reachedNegativeBloodline10;
  slot.unlockFlags.reachedNegativeBloodline10 = slot.reachedNegativeBloodline10;

  if (slot.soulCellsCleared) {
    if (slot.soulCellsCleared.kuero) slot.unlockFlags.slainKuero = true;
    if (slot.soulCellsCleared.gortoel) slot.unlockFlags.slainGortoel = true;
    if (slot.soulCellsCleared.ealoseum) slot.unlockFlags.slainEaloseum = true;
  }

  slot.loanedNegativeBloodlineSet = Boolean(slot.darkMechLoanActive);
  slot.restatCount = Math.max(slot.restatCount ?? 0, slot.statRespecCount ?? 0);
  slot.statRespecCount = slot.restatCount;

  const totals = computePlayerTotals(slot);
  slot.maxHP = totals.maxHP;
  if (typeof slot.currentHP !== 'number' || Number.isNaN(slot.currentHP)) {
    slot.currentHP = totals.maxHP;
  } else {
    slot.currentHP = Math.max(0, Math.min(totals.maxHP, slot.currentHP));
  }
  slot.characterXP = slot.currentLevelXP ?? slot.characterXP ?? 0;
  slot.currentLevelXP = slot.characterXP;

  return totals;
}

function playBestClip(inst, candidates, opts = { loop: true, speed: 1.0, restart: true }) {
  if (!inst) return false;
  for (const name of candidates) {
    if (!name) continue;
    if (inst.playAnimation(name, opts)) return true;
    const alt = name.replace('_Diag_', '_');
    if (alt !== name && inst.playAnimation(alt, opts)) return true;
  }
  return inst.playAnimation(0, opts);
}

function isActorPlayingOneShot(inst) {
  if (!inst) return false;
  if (typeof inst.isPlayingOneShot === 'function') {
    return Boolean(inst.isPlayingOneShot());
  }
  return Boolean(
    !inst.animLoop &&
    inst.activeAnim &&
    inst.animTime < inst.activeAnim.duration * 0.90 &&
    !inst.activeAnim.name.startsWith('Death_Collapse')
  );
}

export function intersectRayAABB(rayOrigin, rayDir, boxMin, boxMax) {
  let tmin = 0.0;
  let tmax = Infinity;
  for (let i = 0; i < 3; i += 1) {
    const o = rayOrigin[i];
    const d = rayDir[i];
    const bMin = boxMin[i];
    const bMax = boxMax[i];
    if (Math.abs(d) < 1e-8) {
      if (o < bMin || o > bMax) return -1;
    } else {
      let t1 = (bMin - o) / d;
      let t2 = (bMax - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
  }
  return tmin >= 0 ? tmin : tmax >= 0 ? 0 : -1;
}

function clampBladeSegmentToHurtbox(segA, segB, boxMin, boxMax, out = Vec3.create()) {
  let bestDistSq = Infinity;
  let bestX = (boxMin[0] + boxMax[0]) * 0.5;
  let bestY = (boxMin[1] + boxMax[1]) * 0.5;
  let bestZ = (boxMin[2] + boxMax[2]) * 0.5;

  for (let s = 0; s <= 6; s += 1) {
    const t = s / 6;
    const px = segA[0] + (segB[0] - segA[0]) * t;
    const py = segA[1] + (segB[1] - segA[1]) * t;
    const pz = segA[2] + (segB[2] - segA[2]) * t;
    const cx = clamp(px, boxMin[0], boxMax[0]);
    const cy = clamp(py, boxMin[1], boxMax[1]);
    const cz = clamp(pz, boxMin[2], boxMax[2]);
    const dSq = (px - cx) ** 2 + (py - cy) ** 2 + (pz - cz) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestY = cy;
      bestZ = cz;
    }
  }
  return Vec3.set(out, bestX, bestY, bestZ);
}

export function resolveCombatStandoffPositions(nodeId, rigClass = 'RIG_A_KNIGHT') {
  const enc = CASTLE_NODES[nodeId]?.encounter;
  const pRaw = enc?.playerCombatPos || [0, 0, 0.85];
  const tRaw = enc?.titanSpawnPos || [0, 0, -1.20];
  const midX = (pRaw[0] + tRaw[0]) * 0.5;
  const midY = (pRaw[1] + tRaw[1]) * 0.5;
  const midZ = (pRaw[2] + tRaw[2]) * 0.5;

  let separation = 2.05;
  if (rigClass === 'RIG_D_GIANT' || rigClass === 'RIG_E_MECH') {
    separation = 2.75;
  } else if (rigClass === 'RIG_B_BRUTE') {
    separation = 2.35;
  }

  const signZ = pRaw[2] >= tRaw[2] ? 1.0 : -1.0;
  return {
    playerPos: [midX, midY, midZ + signZ * (separation * 0.5)],
    titanPos: [midX, midY, midZ - signZ * (separation * 0.5)],
    separation,
  };
}

const DIR_NUM_TO_TRAVEL_KEY = ['R', 'UR', 'U', 'UL', 'L', 'DL', 'D', 'DR'];

function extractSwingTravelKey(swing) {
  if (!swing) return 'L';
  if (typeof swing.incomingDir === 'string') return swing.incomingDir.toUpperCase();
  if (typeof swing.swingTravelDir === 'number') {
    return DIR_NUM_TO_TRAVEL_KEY[swing.swingTravelDir & 7] || 'L';
  }
  const parsed = resolveEnemySwingTrajectory(swing);
  if (parsed?.travelDir !== null && parsed?.travelDir !== undefined) {
    return DIR_NUM_TO_TRAVEL_KEY[parsed.travelDir & 7] || 'D';
  }
  if (typeof swing.swingTravelDir === 'string') {
    return swing.swingTravelDir.toUpperCase();
  }
  const traj = String(swing.trajectory || '').replace(/\s+/g, '');
  const arrowIdx = traj.indexOf('->');
  if (arrowIdx >= 0) {
    const rhs = traj.slice(arrowIdx + 2).toUpperCase();
    if (rhs === 'DOWN') return 'D';
    if (rhs === 'UP') return 'U';
    return rhs;
  }
  return 'D';
}

const TITAN_MIRRORED_DUAL_CLIPS = Object.freeze({
  Dual_Flurry_L2R: 'Dual_Flurry_R2L',
  Dual_Flurry_R2L: 'Dual_Flurry_L2R',
});

export const DIR_PARRY_CLIPS = Object.freeze([
  'Parry_R',
  'Parry_UR',
  'Parry_U',
  'Parry_UL',
  'Parry_L',
  'Parry_DL',
  'Parry_D',
  'Parry_DR',
]);

export function resolveTitanSwingAnimAndSpeed(swing, dbTitan, titanInst) {
  if (!swing) {
    return { candidates: ['Slash_R2L', 'Slash_L2R', 'Intro_Taunt'], speed: 1.0 };
  }
  const cat = String(swing.attackCategory || 'WEAPON_LIGHT').toUpperCase();
  const rig = dbTitan?.rigClass || dbTitan?.rig || 'RIG_A_KNIGHT';
  const travel = extractSwingTravelKey(swing);
  const isVerticalOverheadOrCenter = travel === 'D' || travel === 'CENTER';
  const candidates = [];

  const rawCustom = swing.animClip || swing.dualClipName || null;
  if (rawCustom) {
    const mirroredCustom = swing.dualClipName
      ? TITAN_MIRRORED_DUAL_CLIPS[rawCustom] || rawCustom
      : rawCustom;
    candidates.push(mirroredCustom);
  }

  const allowBigMove =
    (cat !== 'WEAPON_LIGHT' && cat !== 'WEAPON_HEAVY') || isVerticalOverheadOrCenter;
  const bigMoveCandidates = allowBigMove ? resolveTitanBigMoveCandidates(swing, dbTitan) : null;
  if (bigMoveCandidates) {
    candidates.push(...bigMoveCandidates);
  } else if (cat === 'SHIELD_BASH') {
    candidates.push('Attack_Shield_Bash', 'Titan_Shield_Bash_Kick', 'Block_Impact', 'Slash_U2D');
  } else if (cat === 'FOOT_STOMP') {
    candidates.push('Giant_Foot_Stomp', 'Titan_Shield_Bash_Kick', 'Attack_Kick_Roundhouse', 'Slash_U2D');
  } else if (cat === 'GRAB_BITE') {
    candidates.push('Giant_Bear_Grab', 'Attack_Punch_Backhand', 'Combo_Finish_Heavy', 'Slash_U2D');
  } else if (cat === 'BODY_PUNCH' || cat === 'BODY_PUNCH_SWEEP') {
    candidates.push('Attack_Punch_Backhand', 'Combo_Finish_Heavy', travel === 'L' ? 'Slash_L2R' : 'Slash_R2L');
  } else {
    const isFinisher =
      isVerticalOverheadOrCenter &&
      Boolean(
        swing.isFinalChainPip ||
        swing.triggersBlockBreakOnFinal ||
        swing.triggersBreakOnDefense?.parry ||
        swing.isHeavyOvercommit ||
        cat === 'WEAPON_HEAVY'
      );
    if (isFinisher) {
      if (dbTitan?.id === 'titan_07') {
        candidates.push('Raidriar_Helio_Tempest', 'GodKing_Infinity_Flurry', 'Combo_Finish_Heavy');
      } else if (dbTitan?.id === 'titan_28' || rig === 'RIG_E_MECH') {
        candidates.push('ZeroMech_Hydraulic_Slam', 'Combo_Finish_Heavy', 'Slash_U2D');
      } else if (dbTitan?.id === 'titan_08') {
        candidates.push('Archarin_Mirror_Fury', 'Combo_Finish_Ultra', 'Combo_Finish_Heavy');
      } else if (rig === 'RIG_D_GIANT') {
        candidates.push('Giant_Overhead_Smash', 'Giant_Pillar_Sweep', 'Combo_Finish_Heavy');
      } else if (rig === 'RIG_C_DUAL') {
        candidates.push('Dual_Cross_Scissor', 'Dual_Whirlwind', 'Combo_Finish_Heavy');
      } else {
        candidates.push('Combo_Finish_Heavy');
      }
    } else if (rig === 'RIG_C_DUAL' && swing.isTwinFollowup && isVerticalOverheadOrCenter) {
      candidates.push('Dual_Cross_Scissor', 'Dual_Whirlwind');
    }

    switch (travel) {
      case 'R':
        if (rig === 'RIG_C_DUAL') candidates.push('Slash_R2L', 'Dual_Flurry_R2L', 'Slash_DR2UL');
        else candidates.push('Slash_R2L', 'Slash_DR2UL');
        break;
      case 'L':
        if (rig === 'RIG_C_DUAL') candidates.push('Slash_L2R', 'Dual_Flurry_L2R', 'Slash_DL2UR');
        else candidates.push('Slash_L2R', 'Slash_DL2UR');
        break;
      case 'D':
      case 'CENTER':
        candidates.push('Slash_U2D', 'Combo_Finish_Heavy');
        break;
      case 'U':
        candidates.push('Slash_D2U', 'Slash_DR2UL');
        break;
      case 'DR':
        candidates.push('Slash_UR2DL', 'Slash_Diag_UR2DL', 'Slash_R2L');
        break;
      case 'DL':
        candidates.push('Slash_UL2DR', 'Slash_Diag_UL2DR', 'Slash_L2R');
        break;
      case 'UR':
        candidates.push('Slash_DR2UL', 'Slash_Diag_DR2UL', 'Slash_D2U');
        break;
      case 'UL':
        candidates.push('Slash_DL2UR', 'Slash_Diag_DL2UR', 'Slash_L2R');
        break;
      default:
        candidates.push('Slash_R2L', 'Slash_L2R');
        break;
    }
  }
  candidates.push('Slash_R2L', 'Slash_L2R', 'Intro_Taunt');

  let clipDur = 0.95;
  let matchedClipName = candidates[0] || 'Slash_R2L';
  const animPool = titanInst?.animations || titanInst?.parsed?.animations || null;
  if (Array.isArray(animPool)) {
    for (const cName of candidates) {
      const found = animPool.find(
        (a) => a.name === cName || a.name === cName.replace('_Diag_', '_')
      );
      if (found && found.duration > 0.1) {
        clipDur = found.duration;
        matchedClipName = found.name;
        break;
      }
    }
  }
  const apexSpec = resolveStrikeApexSpec(matchedClipName);
  const rawApexFrac =
    matchedClipName === 'Slash_L2R' && clipDur > 0.90 ? 0.450 : apexSpec.apexFrac;
  const apexFrac = clipDur > 0.80 ? rawApexFrac : 0.60;
  const windupSec = Math.max(0.22, swing.scaledWindupSec ?? swing.windupDurationSec ?? 0.55);
  const activeHalfLeadSec = clipDur > 0.80 ? Math.min(0.05, (swing.activeWindowSec ?? 0.0) * 0.5) : 0.0;
  const impactTargetSec = windupSec + activeHalfLeadSec;
  const speed = clamp((clipDur * apexFrac) / impactTargetSec, 0.35, 2.25);
  return { candidates, speed, matchedClipName, apexFrac, clipDurationSec: clipDur };
}

export function resolveParryClipCandidates(evt) {
  const dirIdx = Number.isInteger(evt?.dir) ? (evt.dir & 7) : null;
  const primaryOctant = dirIdx !== null ? DIR_PARRY_CLIPS[dirIdx] : null;
  const sx = Number(evt?.swipeX ?? (dirIdx !== null ? DIR_VECTORS[dirIdx]?.x : 0) ?? 0);
  const fallbackSlash = dirIdx !== null ? DIR_ANIM_CLIPS[dirIdx] : 'Slash_L2R';
  const legacyParry = sx < -0.25 ? 'Parry_Left' : sx > 0.25 ? 'Parry_Right' : 'Parry_Deflect';
  return primaryOctant
    ? [primaryOctant, legacyParry, 'Parry_Deflect', fallbackSlash]
    : [legacyParry, 'Parry_Deflect', fallbackSlash];
}

function enchantmentTierSymbol(tierNum = 0) {
  if (tierNum <= 0) return 'none';
  return '+'.repeat(Math.min(4, tierNum));
}

export function resolveWeaponTrailElement(weaponOrId = null) {
  if (!weaponOrId) return null;
  let rawElem = null;
  if (typeof weaponOrId === 'string') {
    const trimmed = weaponOrId.trim();
    if (!trimmed) return null;
    const itemSpec = getEffectiveItemSpec(trimmed) || ITEMS_BY_ID[trimmed] || null;
    if (itemSpec) {
      rawElem = typeof itemSpec.element === 'string' ? itemSpec.element : itemSpec.element?.type || null;
    } else {
      rawElem = trimmed;
    }
  } else if (typeof weaponOrId === 'object') {
    rawElem =
      typeof weaponOrId.element === 'string'
        ? weaponOrId.element
        : weaponOrId.element?.type || null;
  }
  if (!rawElem) return null;
  const upper = String(rawElem).trim().toUpperCase();
  if (upper === 'VENOM') return 'POISON';
  if (upper === 'DRAIN') return 'DARK';
  if (
    upper === 'FIRE' ||
    upper === 'ICE' ||
    upper === 'SHOCK' ||
    upper === 'POISON' ||
    upper === 'LIGHT' ||
    upper === 'DARK'
  ) {
    return upper;
  }
  return null;
}

function resolveTrailPaletteKey(weaponSpec) {
  if (!weaponSpec) return 'physical';
  if (weaponSpec.id === 'wpn_43') return 'infinity';
  if (weaponSpec.id === 'wpn_20' || weaponSpec.id === 'wpn_30') return 'rainbow';
  const elemType = weaponSpec.element?.type ? String(weaponSpec.element.type).toLowerCase() : null;
  if (elemType && ['fire', 'ice', 'shock', 'poison', 'light', 'dark', 'drain'].includes(elemType)) {
    return elemType;
  }
  return 'physical';
}

function computeScaledRibbonSegment(base, tip, spanScale = 1.0) {
  const s = clamp(spanScale, 0.72, 1.36);
  const outBase = Vec3.create(
    tip[0] + (base[0] - tip[0]) * s,
    tip[1] + (base[1] - tip[1]) * s,
    tip[2] + (base[2] - tip[2]) * s
  );
  return [outBase, tip];
}

function getActorOffhandBladeSegmentWorld(actor, bladeLength = 1.05) {
  const outBase = Vec3.create();
  const outTip = Vec3.create();
  const offAtt = actor?.attachments?.get?.('offhand');
  if (offAtt && offAtt.hasWorldPose && offAtt.worldMatrix) {
    Vec3.transformMat4(outBase, [0, 0.04, 0], offAtt.worldMatrix);
    Vec3.transformMat4(outTip, [0, 0.04 + bladeLength, 0], offAtt.worldMatrix);
    return [outBase, outTip];
  }
  if (typeof actor?.resolveBoneNode === 'function' && typeof actor?._resolveLiveNodeWorldMatrix === 'function') {
    const offNode = actor.resolveBoneNode('OffhandMountL', 10);
    const mat = actor._resolveLiveNodeWorldMatrix(offNode, actor._scratchMat);
    Vec3.transformMat4(outBase, [0, 0.04, 0], mat);
    Vec3.transformMat4(outTip, [0, 0.04 + bladeLength, 0], mat);
    return [outBase, outTip];
  }
  const p = actor?.position || [0, 0, 0];
  Vec3.set(outBase, p[0] - 0.35, p[1] + 1.15, p[2] + 0.25);
  Vec3.set(outTip, p[0] - 0.35, p[1] + 1.15 + bladeLength, p[2] + 0.25);
  return [outBase, outTip];
}

export function resolveExplorationSurfaceType(nodeId, zoneId = null) {
  if (nodeId === 'NODE_02') {
    return 'WOOD';
  }
  const resolvedZone = String(zoneId || CASTLE_NODES[nodeId]?.zone || '');
  if (resolvedZone.startsWith('ZONE_D')) {
    return 'DUNGEON';
  }
  return 'STONE';
}

function computeYawFacing(fromPos, faceTarget) {
  if (!fromPos || !faceTarget) return 0;
  const dx = faceTarget[0] - fromPos[0];
  const dz = faceTarget[2] - fromPos[2];
  if (Math.hypot(dx, dz) < 1e-5) return 0;
  return Math.atan2(dx, dz);
}

export class InfinityBladeGame {
  constructor({
    canvas = null,
    uiRoot = null,
    storageBackend = null,
    renderer = null,
    audio = null,
    gamepadProvider = null,
    rng = Math.random,
  } = {}) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.rng = rng;

    this.saveSystem = new SaveSystem(storageBackend);
    this.settings = this.saveSystem.loadGlobalSettings();
    this.activeSlotIndex = this.settings.activeSlotIndex ?? 0;
    this.slot = this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
    syncSaveSlotState(this.slot);
    this._loadCareerStatsForSlot(this.activeSlotIndex, this.slot);

    this.audio = audio || new WebAudioMixer({
      musicVolume: this.settings.musicVolume,
      sfxVolume: this.settings.sfxVolume,
      voVolume: this.settings.voiceVolume,
    });

    if (renderer) {
      this.renderer = renderer;
    } else if (canvas && typeof canvas.getContext === 'function') {
      try {
        this.renderer = new InfinityBladeRenderer(canvas, { maxDpr: 2.0 });
      } catch {
        this.renderer = new HeadlessSceneRenderer(canvas.width || 960, canvas.height || 540);
      }
    } else {
      this.renderer = new HeadlessSceneRenderer(960, 540);
    }

    this.ui = uiRoot
      ? new UIManager({ root: uiRoot, audio: this.audio, saveSystem: this.saveSystem })
      : null;

    this.runeRecognizer = new MagicRuneRecognizer();
    this.combatInput = new CombatInputController({
      viewportWidth: this._viewportWidth(),
      viewportHeight: this._viewportHeight(),
      dodgeSizeScale: this.settings.dodgeButtonScale,
      swipeSensitivity: this.settings.swipeSensitivity ?? 1.0,
    });
    this.activeInputMode = 'TOUCH';
    this._lastWeaponTrailElement = 'DEFAULT';
    this._gamepadExtraPrevBtns = new Map();
    this._gamepadTitleMenuIndex = 0;
    this._gamepadExplorePathIndex = 0;
    this.gamepad = new GamepadController({
      gamepadProvider,
      stickDeadzone: this.settings.stickDeadzone,
      flickThreshold: this.settings.flickThreshold,
      rumbleEnabled: this.settings.rumbleEnabled ?? true,
      onAction: (act) => this._handleGamepadAction(act),
    });

    this._syncingUiAccessibility = false;
    const uiInitialAcc = this.ui?.getAccessibilityOptions?.() || null;
    const prefersReduceMotion = Boolean(
      (uiRoot?.ownerDocument?.defaultView || globalThis.window)?.matchMedia?.(
        '(prefers-reduced-motion: reduce)'
      )?.matches
    );
    this.accessibilityAndInput = {
      colorblindMode: String(
        this.settings.colorblindMode || uiInitialAcc?.colorblindMode || 'NONE'
      ).toUpperCase(),
      reducedMotionScale:
        this.settings.reducedMotionScale !== undefined
          ? Math.max(0.0, Math.min(1.0, Number(this.settings.reducedMotionScale)))
          : uiInitialAcc?.reducedMotionScale !== undefined
            ? Math.max(0.0, Math.min(1.0, Number(uiInitialAcc.reducedMotionScale)))
            : prefersReduceMotion
              ? 0.0
              : 1.0,
      subtitleSize: String(
        this.settings.subtitleSize || uiInitialAcc?.subtitleSize || 'STANDARD'
      ).toUpperCase(),
      stickDeadzone: this.gamepad.stickDeadzone,
      flickThreshold: this.gamepad.flickThreshold,
      rumbleEnabled: this.gamepad.rumbleEnabled,
      swipeSensitivity: this.combatInput.getSwipeSensitivity(),
    };
    this.renderer?.setReducedMotionScale?.(this.accessibilityAndInput.reducedMotionScale);

    if (this.ui) {
      this.ui.setDodgeButtonScale(this.settings.dodgeButtonScale);
      if (typeof this.ui.setAccessibilityOptions === 'function') {
        const origSetUiAcc = this.ui.setAccessibilityOptions.bind(this.ui);
        this.ui.setAccessibilityOptions = (opts = {}, meta = {}) => {
          const prevFlag = this._syncingUiAccessibility;
          this._syncingUiAccessibility = true;
          try {
            const res = origSetUiAcc(opts, meta);
            if (!prevFlag && opts && typeof opts === 'object') {
              this.setAccessibilityAndInputOptions(opts, { fromUI: true });
            }
            return res;
          } finally {
            this._syncingUiAccessibility = prevFlag;
          }
        };
      }
      this._bindUIActions();
      this.setAccessibilityAndInputOptions(this.accessibilityAndInput, { persist: false });
    }

    this.sceneActors = {
      arena: null,
      siris: null,
      titan: null,
      worldProps: [], // [{ id, kind, position, radius, instance }]
    };

    this.phase = 'TITLE'; // 'TITLE' | 'CUTSCENE' | 'EXPLORATION' | 'COMBAT' | 'STORE' | 'MODAL' | 'ARENA_PVP'
    this.combatPaused = false;
    this.combatFSM = null;
    this.currentEncounterSpec = null;
    this.rebirthPhase = 1; // 1 = Zero Mech, 2 = Archarin
    this.postCutsceneCallback = null;
    this.activeCutsceneCompiled = null;
    this.cutsceneElapsedSec = 0;
    this._pendingBloodlineVow = null;
    this.returnScreenAfterStore = UI_SCREENS.EXPLORATION;
    this.storePortraitYawDeg = -22.0; // Heroic 3/4 right-58% Inventory/Store portrait yaw
    this.storeZoomMode = STORE_ZOOM_MODES.HERO; // Default waist/mid-thigh-up portrait framing (`HERO` <-> `FULL_BODY`)
    this._storeZoomHandledByUiActionStamp = false;
    this._lastStoreZoomChange = null;
    this._lastImpactSubBoom = null;

    this.survivorSession = null;
    this.mpMatch = null;
    this.mpUnlockedTiers = new Set([1]);
    this.mpLobbyCountdownSec = 0;
    this.arenaTitanCtrl = null;
    this.aiKnightCooldownSec = 0.65;
    this.aiKnightMagicCooldownSec = 1.25;
    this._arenaAiTelemetry = {
      parriesAttempted: 0,
      dodgesAttempted: 0,
      blocksAttempted: 0,
      magicCasts: 0,
      comboHitsAttempted: 0,
      guardProbesDeflected: 0,
    };
    this._lastPlayableTitanAction = null;
    this._lastArenaPvpRoundResult = null;

    this.combatPlayerAnchor = Vec3.create(0, 0, 1.025);
    this.combatTitanAnchor = Vec3.create(0, 0, -1.025);
    this.playerLateralSpring = new SpringDamper1D(0, 0.80, 18.0);
    this.playerLungeSpring = new SpringDamper1D(0, 0.82, 20.0);
    this.playerLungeHoldSec = 0;
    this.playerLungePeakM = 0.32;
    this.playerBlockSkidHoldSec = 0;
    this.playerBlockSkidTargetM = -0.14;
    this.hitstopTimerSec = 0;
    this._lastTelegraphGlint = null;
    this._lastStrikeApexSync = null;
    this._lastSpellCastVfx = null;
    this._lastShieldBlockSkid = null;
    this._lastParryMissedAngle = null;
    this._lastComboCrescendo = null;
    this._lastGiantDisarmSpectacle = null;
    this._lastTitanFurySpecial = null;
    this._lastDirectionalHitReact = null;
    this._lastShieldDamageRatio = 1.0;
    this._lastClashTugTelemetry = null;
    this._lastBloodlineAtmosphere = null;
    this._lastBossIntroTaunt = null;
    this._lastParryRiposte = null;
    this._lastDodgeCounter = null;
    this._lastElementalHitFeedback = null;
    this._lastTitanDeathCollapse = null;
    this._pendingDeathShockwaves = [];
    this._deathShockwavesFired = [];
    this._exploreFootstepAccumSec = 0;
    this._exploreFootstepIndex = 0;
    this._lastExplorationFootstep = null;
    this._groundShockwavesTriggered = 0;
    this._pvpTitanTrailRemainSec = 0;
    this.titanLungeSpring = new SpringDamper1D(0, 0.80, 16.0);

    this._pendingGearTransfer = null; // { mode: 'UNSHEATHE' | 'SHEATHE', remainSec: number }
    this._storeTrailRemainSec = 0;
    this._pendingVictoryModal = null; // { remainSec: number, screenData: object }
    this._lastDuelPerformanceReport = null;
    this._transitionLock = false;
    this._enterNodeSeq = 0;
    this._loadingIndicatorTimer = null;
    this._prewarmedPrologueTitan = null;
    this._mobileTelemetry = {
      frameCount: 0,
      accumSec: 0,
      frameMsRing: [],
      emptySceneFrames: 0,
      lastAssetLoadMs: 0,
      errors: [],
      enabled: typeof globalThis.window !== 'undefined' && typeof globalThis.fetch === 'function',
    };
    this.playtestBot = null;

    this._bootSearchParams = null;
    this._portraitGuardActive = false;
    this._orientationResizeTimer = null;
    this._unbindOrientationListeners = null;
    this._sceneContextRestores = 0;
    this._contextRestoreInFlight = null;
    this._unbindContextRestored =
      this.renderer?.onContextRestored?.(() => this._handleWebGLContextRestored()) || null;

    this._unbindCanvasInput = null;
    this._rafId = null;
    this._lastFrameMs = null;

    this._bindOrientationListeners();
    this._syncOrientationAndResize({ immediate: true });

    if (canvas && typeof canvas.addEventListener === 'function') {
      this._bindViewportAnd3DPicking(canvas);
    }
  }

  _resolveActiveWindow() {
    return (
      this.canvas?.ownerDocument?.defaultView ||
      this.uiRoot?.ownerDocument?.defaultView ||
      globalThis.window ||
      null
    );
  }

  _isPortraitAllowed() {
    if (
      this._bootSearchParams instanceof URLSearchParams &&
      this._bootSearchParams.get('allow_portrait') === '1'
    ) {
      return true;
    }
    const win = this._resolveActiveWindow();
    const rawSearch = win?.location?.search || globalThis.location?.search || '';
    if (!rawSearch) return false;
    try {
      return new URLSearchParams(String(rawSearch)).get('allow_portrait') === '1';
    } catch {
      return String(rawSearch).includes('allow_portrait=1');
    }
  }

  _isMobilePortraitViewport() {
    if (this._isPortraitAllowed()) return false;
    if (typeof globalThis.window === 'undefined') return false;
    const win = this._resolveActiveWindow();
    if (!win) return false;
    const w = Number(win.innerWidth) || this._viewportWidth();
    const h = Number(win.innerHeight) || this._viewportHeight();
    if (!(w > 0 && h > 0) || h <= w) return false;
    const maxTouch = Number(
      win.navigator?.maxTouchPoints ?? globalThis.navigator?.maxTouchPoints ?? 0
    );
    const isMobile =
      Boolean(this.renderer?.isMobileFastPath) ||
      (maxTouch > 0 && Math.min(w, h) <= 950);
    return isMobile;
  }

  _syncOrientationAndResize({ immediate = false } = {}) {
    const wasPortrait = Boolean(this._portraitGuardActive);
    const allowPortrait = this._isPortraitAllowed();
    const isPortrait = this._isMobilePortraitViewport();
    this._portraitGuardActive = isPortrait;
    this.ui?.setPortraitGuardActive?.(isPortrait, { allowPortrait });
    this.renderer?.setPortraitPaused?.(isPortrait);

    if (this._orientationResizeTimer) {
      clearTimeout(this._orientationResizeTimer);
      this._orientationResizeTimer = null;
    }

    if (isPortrait) {
      return { isPortrait: true, debounced: false };
    }

    const applyLandscapeResize = () => {
      this._orientationResizeTimer = null;
      if (this._isMobilePortraitViewport()) return;
      this.renderer?.resizeToDisplaySize?.({ immediate: true });
      this.combatInput?.setViewport?.(this._viewportWidth(), this._viewportHeight());
      if (
        typeof globalThis.window !== 'undefined' &&
        (this.renderer?.instances?.size || 0) > 0 &&
        !this.renderer?._isContextLost
      ) {
        this.renderer?.renderFrame?.(0);
      }
    };

    if (immediate || typeof globalThis.window === 'undefined') {
      applyLandscapeResize();
      return { isPortrait: false, debounced: false };
    }

    if (
      wasPortrait &&
      typeof globalThis.window !== 'undefined' &&
      (this.renderer?.instances?.size || 0) > 0 &&
      !this.renderer?._isContextLost
    ) {
      this.renderer?.renderFrame?.(0);
    }

    this._orientationResizeTimer = setTimeout(applyLandscapeResize, 120);
    this._orientationResizeTimer?.unref?.();
    return { isPortrait: false, debounced: true };
  }

  _bindOrientationListeners() {
    if (this._unbindOrientationListeners) {
      this._unbindOrientationListeners();
      this._unbindOrientationListeners = null;
    }
    const win = this._resolveActiveWindow();
    if (!win || typeof win.addEventListener !== 'function') return;
    const onResizeOrRotate = () => {
      this._syncOrientationAndResize({ immediate: false });
    };
    win.addEventListener('resize', onResizeOrRotate);
    win.addEventListener('orientationchange', onResizeOrRotate);
    this._unbindOrientationListeners = () => {
      win.removeEventListener?.('resize', onResizeOrRotate);
      win.removeEventListener?.('orientationchange', onResizeOrRotate);
    };
  }

  getContextRecoveryPromise() {
    return (
      this._contextRestoreInFlight ||
      this.renderer?.getContextRecoveryPromise?.() ||
      Promise.resolve()
    );
  }

  async _handleWebGLContextRestored() {
    const prevInFlight = this._contextRestoreInFlight;
    const runRestore = async () => {
      if (prevInFlight) {
        try {
          await prevInFlight;
        } catch {
        }
      }
      this._sceneContextRestores = (this._sceneContextRestores || 0) + 1;

      const savedPhase = this.phase;
      const prevArenaUrl = this.sceneActors?.arena?.url || null;
      const prevStoreLoadout = this.sceneActors?.siris?._spawnedEquippedIds
        ? { ...this.sceneActors.siris._spawnedEquippedIds }
        : null;
      const prevSirisPos = this.sceneActors?.siris?.position
        ? [...this.sceneActors.siris.position]
        : null;
      const prevTitanPos = this.sceneActors?.titan?.position
        ? [...this.sceneActors.titan.position]
        : null;
      const hadTitanBeforeLoss = Boolean(this.sceneActors?.titan);
      const prevTitanUrl = String(this.sceneActors?.titan?.url || '');
      const prevTitanMatch = prevTitanUrl.match(/(titan_\d+)\.glb/i);
      const prevSceneTitanId = prevTitanMatch ? prevTitanMatch[1].toLowerCase() : null;

      this._prewarmedPrologueTitan = null;
      this.sceneActors = {
        arena: null,
        siris: null,
        titan: null,
        worldProps: [],
      };
      this.renderer?.clearScene?.();

      if (savedPhase === 'TITLE') {
        const titleNode = CASTLE_NODES.NODE_01;
        await this._prefetchUrlsParallel([
          titleNode.modelPath,
          ...this._collectKnightLoadoutPaths(null),
        ]);
        this.renderer?.setZoneByNode?.('NODE_01');
        this._syncBloodlineAtmosphere('NODE_01');

        const arenaAsset = await this._safeLoadGLB(titleNode.modelPath);
        this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
        await this.spawnEquippedKnight([0, 0, 0.8], null, [0, 0, 1.8]);
        if (this.sceneActors.siris) {
          this.sceneActors.siris.visible = true;
        }
        this.renderer.camera.setCombatAnchors([0, 0, 0.8], [0, 0, -2.5]);
        this.renderer.camera.setState(CAMERA_STATES.CHARACTER_TURNTABLE, { snap: true });
        this.renderer.camera.update(0.001);
      } else if (savedPhase === 'STORE') {
        const storeNodeId = this.slot?.currentNodeId || 'NODE_01';
        const storeNode = CASTLE_NODES[storeNodeId] || CASTLE_NODES.NODE_01;
        const previewOrSlotLoadout =
          prevStoreLoadout || this.slot?.equipped || STARTER_LOADOUT;

        await this._prefetchUrlsParallel([
          storeNode.modelPath,
          ...this._collectKnightLoadoutPaths(previewOrSlotLoadout),
        ]);
        this.renderer?.setZoneByNode?.(storeNode.id);
        this._syncBloodlineAtmosphere(storeNode.id);

        const arenaAsset = await this._safeLoadGLB(storeNode.modelPath);
        this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);

        const useDedicatedStoreState = Boolean(CAMERA_STATES.STORE_PORTRAIT);
        const portraitPos = useDedicatedStoreState ? [0, 8.0, 0] : [0, 0, 0];
        await this.spawnEquippedKnight(
          portraitPos,
          previewOrSlotLoadout,
          [portraitPos[0], portraitPos[1], portraitPos[2] + 2.0]
        );
        const siris = this.sceneActors.siris;
        if (siris) {
          siris.visible = true;
          siris._inStorePortraitStage = true;
          siris.desiredIdleClip = 'Idle_Store_Portrait';
          this._setKnightGearStowedOnBack(siris, false, { smoothTransferSec: 0 });
          const yawRad = (this.storePortraitYawDeg * Math.PI) / 180;
          const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yawRad);
          siris.setTransform(portraitPos, rot, 1.0);
          playBestClip(siris, ['Idle_Store_Portrait', 'Idle_Exploration', 'Idle_Combat'], {
            loop: true,
            speed: 0.75,
            restart: true,
          });
        }
        this.renderer?.setZonePalette?.('ZONE_STORE_STORM');
        this.renderer?.setStoreZoomMode?.(this.storeZoomMode);
        this.renderer.camera.setCombatAnchors(
          portraitPos,
          [portraitPos[0], portraitPos[1], portraitPos[2] + 2.5]
        );
        if (useDedicatedStoreState) {
          this.renderer.camera.setState(CAMERA_STATES.STORE_PORTRAIT, { snap: true });
        }
        this.renderer.camera.update(0.001);
      } else {
        const isArenaMode =
          savedPhase === 'ARENA_PVP' ||
          Boolean(this.survivorSession) ||
          Boolean(this.mpMatch);
        const matchedPrevNode = prevArenaUrl
          ? Object.values(CASTLE_NODES).find((n) => n.modelPath === prevArenaUrl)
          : null;
        const targetNodeId = isArenaMode
          ? 'ARENA_COLISEUM'
          : (savedPhase === 'CUTSCENE' && matchedPrevNode?.id) ||
            this.slot?.currentNodeId ||
            'NODE_01';
        const node = CASTLE_NODES[targetNodeId] || CASTLE_NODES.NODE_01;
        const arenaModelPath =
          savedPhase === 'CUTSCENE' && prevArenaUrl ? prevArenaUrl : node.modelPath;
        const isPrologue = node.id === 'NODE_00' && !this.slot?.prologueCompleted;
        const knightLoadout = isPrologue
          ? PROLOGUE_LOADOUT
          : (this.slot?.equipped || STARTER_LOADOUT);

        const activeTitanId =
          savedPhase === 'EXPLORATION'
            ? (this.currentEncounterSpec?.titanId || null)
            : savedPhase === 'COMBAT' || savedPhase === 'ARENA_PVP'
              ? (this.combatFSM?.titan?.id ||
                  this.currentEncounterSpec?.titanId ||
                  prevSceneTitanId ||
                  null)
              : hadTitanBeforeLoss
                ? (prevSceneTitanId ||
                    this.combatFSM?.titan?.id ||
                    this.currentEncounterSpec?.titanId ||
                    null)
                : null;

        const prefetchUrls = [
          arenaModelPath,
          ...this._collectKnightLoadoutPaths(knightLoadout),
        ];
        if (activeTitanId) {
          prefetchUrls.push(...this._collectTitanLoadoutPaths(activeTitanId));
        }
        if (savedPhase === 'EXPLORATION') {
          if (node.chest && !(this.slot.currentRun?.openedChests || []).includes(node.chest.id)) {
            prefetchUrls.push(
              node.chest.type === 'guarded_ornate'
                ? 'assets/models/props/prop_chest_ornate.glb'
                : 'assets/models/props/prop_chest_wooden.glb'
            );
          }
          if (node.id === 'NODE_14A' && !this.slot.obeliskUnlocked) {
            prefetchUrls.push('assets/models/props/prop_obelisk.glb');
          }
          const pickups = this.slot.currentRun?.spawnedPickupsByNode?.[node.id] || [];
          for (const p of pickups) {
            if (p.collected) continue;
            prefetchUrls.push(
              p.kind === 'potion'
                ? 'assets/models/props/prop_potion_vial.glb'
                : 'assets/models/props/prop_gold_bag.glb'
            );
          }
        }
        await this._prefetchUrlsParallel(prefetchUrls);

        this.renderer?.setZoneByNode?.(node.id);
        this._syncBloodlineAtmosphere(node.id);

        const arenaAsset = await this._safeLoadGLB(arenaModelPath);
        this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);

        if (savedPhase === 'EXPLORATION') {
          const playerPos = node.encounter?.playerCombatPos || [0, 0, 1.8];
          const titanPos = node.encounter?.titanSpawnPos || [0, 0, -2.2];
          await this.spawnEquippedKnight(playerPos, knightLoadout, titanPos);
          if (activeTitanId) {
            await this.spawnTitanActor(activeTitanId, titanPos, 0, playerPos);
          }
          await this._spawnNodeWorldProps(node);
          this._updateExplorationKnightPose();
          this._syncExplorationHUD();
        } else if ((savedPhase === 'COMBAT' || savedPhase === 'ARENA_PVP') && this.combatFSM) {
          const cam = this.renderer.camera;
          const pFwd = cam?.playerForward || [0, 0, -1];
          const pRight = cam?.playerRight || [1, 0, 0];
          const latOffset = this.playerLateralSpring?.value || 0;
          const pLunge = this.playerLungeSpring?.value || 0;
          const tLunge = this.titanLungeSpring?.value || 0;
          const spWorld = [
            this.combatPlayerAnchor[0] + pRight[0] * latOffset + pFwd[0] * pLunge,
            this.combatPlayerAnchor[1],
            this.combatPlayerAnchor[2] + pRight[2] * latOffset + pFwd[2] * pLunge,
          ];
          const tpWorld = [
            this.combatTitanAnchor[0] - pFwd[0] * tLunge,
            this.combatTitanAnchor[1],
            this.combatTitanAnchor[2] - pFwd[2] * tLunge,
          ];

          await this.spawnEquippedKnight(spWorld, knightLoadout, this.combatTitanAnchor);
          if (this.sceneActors.siris) {
            this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
          }
          if (activeTitanId) {
            const disarmStage = this.combatFSM.titan?.disarmStage ?? 0;
            await this.spawnTitanActor(
              activeTitanId,
              tpWorld,
              disarmStage,
              this.combatPlayerAnchor
            );
          }

          const fsmState = this.combatFSM.state;
          if (fsmState === DUEL_STATES.SWORD_CLASH_QTE) {
            playBestClip(this.sceneActors.siris, CLASH_STRAIN_CLIP_CANDIDATES, {
              loop: true,
              restart: true,
            });
            playBestClip(this.sceneActors.titan, CLASH_STRAIN_CLIP_CANDIDATES, {
              loop: true,
              restart: true,
            });
          } else if (
            fsmState === DUEL_STATES.BREAK_STUN_WINDOW ||
            fsmState === DUEL_STATES.STAB_OPPORTUNITY
          ) {
            if (this.sceneActors.titan) {
              this.sceneActors.titan.desiredIdleClip = 'Dizzy_Stun_Open';
              playBestClip(this.sceneActors.titan, ['Dizzy_Stun_Open', 'Parry_Staggered_Open'], {
                loop: true,
                restart: true,
              });
            }
          } else if (this.combatFSM.block?.held && this.sceneActors.siris) {
            this.sceneActors.siris.desiredIdleClip = 'Block_Idle';
            playBestClip(this.sceneActors.siris, ['Block_Idle', 'Idle_Combat'], {
              loop: true,
              restart: true,
            });
          }

          const liveShieldRatio =
            this.combatFSM.player.shieldBroken || this.combatFSM.player.maxShieldHP <= 0
              ? 0.0
              : clamp(
                  this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP,
                  0.0,
                  1.0
                );
          this._lastShieldDamageRatio = liveShieldRatio;
          this.renderer?.setShieldDamageRatio?.('siris', liveShieldRatio);
          this._syncBossEnrageAura();
          this._syncWeaponTrailElement(knightLoadout?.weapon || null);

          if (savedPhase === 'COMBAT') {
            this._syncCombatHUD();
          } else if (this.mpMatch?.playerRole === 'titan') {
            this._syncArenaTitanHUD();
          }
        } else {
          const defaultPlayerPos = node.encounter?.playerCombatPos || [0, 0, 1.8];
          const defaultTitanPos = node.encounter?.titanSpawnPos || [0, 0, -2.2];
          const pPos = prevSirisPos || defaultPlayerPos;
          const tPos = prevTitanPos || defaultTitanPos;
          await this.spawnEquippedKnight(pPos, knightLoadout, tPos);
          if (this.sceneActors.siris) {
            this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
          }
          if (activeTitanId) {
            await this.spawnTitanActor(activeTitanId, tPos, 0, pPos);
          }
          if (savedPhase === 'CUTSCENE' && this.activeCutsceneCompiled?.lines?.length) {
            const lines = this.activeCutsceneCompiled.lines;
            const beatIdx = Math.max(
              0,
              Math.min(
                lines.length - 1,
                this._activeCutsceneBeatIndex >= 0 ? this._activeCutsceneBeatIndex : 0
              )
            );
            const beat = lines[beatIdx];
            if (beat) {
              this._applyCutsceneBeat(beatIdx, beat);
            }
          }
        }
      }

      this.phase = savedPhase;
      this._finalizeSceneLoadAndWarmGPU();
      this.renderer?.renderFrame?.(1 / 60);
      return true;
    };

    const hasRendererRecoveryPromise =
      typeof this.renderer?.getContextRecoveryPromise === 'function';
    const stagePromise = runRestore();
    if (!hasRendererRecoveryPromise) {
      const directFlight = stagePromise.finally(() => {
        if (this._contextRestoreInFlight === directFlight) {
          this._contextRestoreInFlight = null;
        }
        this._lastFrameMs = null;
      });
      this._contextRestoreInFlight = directFlight;
      return directFlight;
    }

    const fullFlight = (async () => {
      try {
        await stagePromise;
        await Promise.resolve();
        const rProm = this.renderer?.getContextRecoveryPromise?.();
        if (rProm && rProm !== fullFlight) {
          await rProm;
        }
      } finally {
        if (this._contextRestoreInFlight === fullFlight) {
          this._contextRestoreInFlight = null;
        }
        this._lastFrameMs = null;
      }
    })();
    this._contextRestoreInFlight = fullFlight;
    return stagePromise;
  }

  _viewportWidth() {
    return this.canvas?.clientWidth || this.canvas?.width || this.renderer.width || 960;
  }

  _viewportHeight() {
    return this.canvas?.clientHeight || this.canvas?.height || this.renderer.height || 540;
  }

  _careerStorageKey(slotIndex = this.activeSlotIndex) {
    return `${CAREER_STATS_STORAGE_PREFIX}${slotIndex}`;
  }

  _loadCareerStatsForSlot(slotIndex = this.activeSlotIndex, slot = this.slot) {
    let persisted = null;
    try {
      const key = this._careerStorageKey(slotIndex);
      const raw =
        typeof this.saveSystem?._safeGetItem === 'function'
          ? this.saveSystem._safeGetItem(key, `CAREER_${slotIndex}`)
          : this.saveSystem?.storage?.getItem?.(key);
      if (raw) {
        persisted = JSON.parse(raw);
      }
    } catch {}
    const cur = slot?.careerStats && typeof slot.careerStats === 'object' ? slot.careerStats : {};
    const mergedRaw = {
      titansSlain: Math.max(Number(persisted?.titansSlain || 0), Number(cur.titansSlain || 0)),
      flawlessVictories: Math.max(
        Number(persisted?.flawlessVictories ?? persisted?.flawlessDuels ?? 0),
        Number(cur.flawlessVictories ?? cur.flawlessDuels ?? 0)
      ),
      highestComboChain: Math.max(
        Number(persisted?.highestComboChain || 0),
        Number(cur.highestComboChain || 0)
      ),
      survivorBestWave: Math.max(
        Number(persisted?.survivorBestWave || 0),
        Number(cur.survivorBestWave || 0),
        Number(slot?.bestSurvivorWave || 0)
      ),
      endingsUnlocked: [
        ...(Array.isArray(persisted?.endingsUnlocked) ? persisted.endingsUnlocked : []),
        ...(Array.isArray(cur.endingsUnlocked) ? cur.endingsUnlocked : []),
      ],
    };
    const normalized = normalizeCareerStats(mergedRaw, slot);
    if (slot && typeof slot === 'object') {
      slot.careerStats = normalized;
    }
    return normalized;
  }

  _saveCareerStatsForSlot(slotIndex = this.activeSlotIndex, slot = this.slot) {
    const normalized = normalizeCareerStats(slot?.careerStats, slot);
    if (slot && typeof slot === 'object') {
      slot.careerStats = normalized;
    }
    try {
      const key = this._careerStorageKey(slotIndex);
      const serialized = JSON.stringify(normalized);
      if (typeof this.saveSystem?._safeSetItem === 'function') {
        this.saveSystem._safeSetItem(key, serialized, `CAREER_${slotIndex}`);
      } else {
        this.saveSystem?.storage?.setItem?.(key, serialized);
      }
    } catch {}
    return normalized;
  }

  getCareerStats() {
    return this._loadCareerStatsForSlot(this.activeSlotIndex, this.slot);
  }

  _recordDuelCareerVictory(duelReport = null) {
    const cs = this._loadCareerStatsForSlot(this.activeSlotIndex, this.slot);
    cs.titansSlain += 1;
    if (duelReport?.flawlessVictory) {
      cs.flawlessVictories += 1;
      cs.flawlessDuels = cs.flawlessVictories;
    }
    const maxChain = Math.max(
      Number(duelReport?.maxComboChain || 0),
      Number(this.combatFSM?.metrics?.maxComboChain || 0)
    );
    if (maxChain > cs.highestComboChain) {
      cs.highestComboChain = maxChain;
    }
    if ((this.slot?.bestSurvivorWave ?? 0) > cs.survivorBestWave) {
      cs.survivorBestWave = this.slot.bestSurvivorWave;
    }
    this.slot.careerStats = normalizeCareerStats(cs, this.slot);
    return this.slot.careerStats;
  }

  _recordEndingUnlocked(endingCode) {
    const cs = this._loadCareerStatsForSlot(this.activeSlotIndex, this.slot);
    const up = String(endingCode || '').trim().toUpperCase();
    const normCode =
      up === 'A' || up === 'ENDING_A'
        ? 'ENDING_A'
        : up === 'B' || up === 'ENDING_B'
          ? 'ENDING_B'
          : up === 'C' || up === 'ENDING_C'
            ? 'ENDING_C'
            : null;
    if (normCode && !cs.endingsUnlocked.includes(normCode)) {
      cs.endingsUnlocked = [...cs.endingsUnlocked, normCode];
    }
    this.slot.careerStats = normalizeCareerStats(cs, this.slot);
    return this.slot.careerStats;
  }

  _persist() {
    syncSaveSlotState(this.slot);
    this._saveCareerStatsForSlot(this.activeSlotIndex, this.slot);
    this.saveSystem.saveSlot(this.activeSlotIndex, this.slot);
  }

  _notifyAchievements(newlyUnlocked = []) {
    if (!this.ui || !Array.isArray(newlyUnlocked)) return;
    for (const ach of newlyUnlocked) {
      this.ui.showAchievementToast(ach.title, ach.points);
    }
  }

  _getWorldEnchantmentTiers() {
    const totals = syncSaveSlotState(this.slot);
    const helmEnch = totals.resolvedGear.helmet?.enchantment;
    return {
      goldDropTier: helmEnch?.type === 'goldDrop' ? enchantmentTierSymbol(helmEnch.tier) : 'none',
      lifeDropTier: helmEnch?.type === 'lifeDrop' ? enchantmentTierSymbol(helmEnch.tier) : 'none',
      goldPlusTier: helmEnch?.type === 'gold' ? enchantmentTierSymbol(helmEnch.tier) : 'none',
      itemDropTier: helmEnch?.type === 'itemDrop' ? enchantmentTierSymbol(helmEnch.tier) : 'none',
    };
  }

  async _safeLoadGLB(path) {
    try {
      return await this.renderer.loadGLBAsset(path);
    } catch {
      const fallbackParsed = createProceduralFallbackParsedGLB(path);
      if (this.renderer.gl && this.renderer.fallbackTextures) {
        const uploaded = await uploadParsedGLB(
          this.renderer.gl,
          fallbackParsed,
          this.renderer.fallbackTextures
        );
        this.renderer.assetCache.set(path, uploaded);
        return uploaded;
      }
      const headlessAsset = { parsed: fallbackParsed, gpuMeshes: null, url: path };
      this.renderer.assetCache.set(path, headlessAsset);
      return headlessAsset;
    }
  }

  async spawnEquippedKnight(position = [0, 0, 1.8], equippedOverride = null, faceTarget = null) {
    if (this.sceneActors.siris) {
      this.renderer.removeInstance(this.sceneActors.siris);
      this.sceneActors.siris = null;
    }

    const eq = equippedOverride || this.slot.equipped || STARTER_LOADOUT;
    const armSpec = getEffectiveItemSpec(eq.armor || 'arm_01');
    const wpnSpec = eq.weapon ? getEffectiveItemSpec(eq.weapon) : null;
    const shdSpec = getEffectiveItemSpec(eq.shield || 'shd_01');
    const hlmSpec = getEffectiveItemSpec(eq.helmet || 'hlm_01');
    this._syncWeaponTrailElement(wpnSpec);

    const [armAsset, wpnAsset, shdAsset, hlmAsset] = await Promise.all([
      this._safeLoadGLB(armSpec?.modelPath || `assets/models/equipment/siris_${eq.armor || 'arm_01'}.glb`),
      this._safeLoadGLB(wpnSpec?.modelPath || `assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`),
      this._safeLoadGLB(shdSpec?.modelPath || `assets/models/equipment/${eq.shield || 'shd_01'}.glb`),
      this._safeLoadGLB(hlmSpec?.modelPath || `assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`),
    ]);

    const siris = this.renderer.spawnInstance(armAsset);
    const resolvedTarget =
      faceTarget ||
      (this.phase === 'TITLE' || this.phase === 'STORE'
        ? [position[0], position[1], position[2] + 1.0]
        : [0, 0, -2.2]);
    const yaw = computeYawFacing(position, resolvedTarget);
    const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw);
    siris.setTransform(position, rot, 1.0);
    siris.visible = true;

    const wpnInst = new GLTFInstance(wpnAsset);
    const shdInst = new GLTFInstance(shdAsset);
    const hlmInst = new GLTFInstance(hlmAsset);
    this._cacheOrigRootPose(wpnInst);
    this._cacheOrigRootPose(shdInst);

    siris.attachEquipment('weapon', wpnInst);
    siris.attachEquipment('shield', shdInst);
    siris.attachEquipment('helmet', hlmInst);
    siris._gearStowedOnBack = false;
    siris._inStorePortraitStage = false;
    siris._spawnedEquippedIds = {
      armor: eq.armor || 'arm_01',
      weapon: eq.weapon || 'wpn_01',
      shield: eq.shield || 'shd_01',
      helmet: eq.helmet || 'hlm_01',
      ring: eq.ring || null,
    };

    if (this.phase === 'EXPLORATION') {
      siris.desiredIdleClip = 'Idle_Exploration';
      this._setKnightGearStowedOnBack(siris, true);
      playBestClip(siris, ['Idle_Exploration', 'Idle_Combat']);
    } else {
      siris.desiredIdleClip = 'Idle_Combat';
      playBestClip(siris, ['Idle_Combat']);
    }

    this.sceneActors.siris = siris;
    return siris;
  }

  _cacheOrigRootPose(inst) {
    if (!inst || inst._origRootPoses) return;
    inst._origRootPoses = inst.parsed.nodes.map((nd) => ({
      t: new Float32Array(nd.translation),
      r: new Float32Array(nd.rotation),
    }));
  }

  _setKnightGearStowedOnBack(siris, stowed, { smoothTransferSec = 0 } = {}) {
    if (!siris) return;
    const wpnAtt = siris.attachments.get('weapon');
    const shdAtt = siris.attachments.get('shield');
    const chestNodeIdx =
      siris.nodeNameMap?.get('ChestMount') ??
      siris.nodeNameMap?.get('Chest') ??
      siris.nodeNameMap?.get('spine_03') ??
      siris.nodeNameMap?.get('spine_02') ??
      siris.resolveBoneNode('ChestMount', 3);

    if (wpnAtt?.instance) {
      const wInst = wpnAtt.instance;
      this._cacheOrigRootPose(wInst);
      for (let i = 0; i < wInst.parsed.nodes.length; i += 1) {
        const nd = wInst.parsed.nodes[i];
        const orig = wInst._origRootPoses[i];
        if (nd.parent < 0 && stowed) {
          Vec3.set(wInst.localTranslations[i], -0.14, 0.28, -0.232);
          Quat.setAxisAngle(wInst.localRotations[i], [0, 0, 1], -2.52);
          nd._animDirty = true;
        } else if (orig) {
          Vec3.copy(wInst.localTranslations[i], orig.t);
          Quat.copy(wInst.localRotations[i], orig.r);
          nd._animDirty = true;
        }
      }
      wInst.updateMatrices();
      siris.attachEquipment('weapon', wInst, stowed ? chestNodeIdx : null, { smoothTransferSec });
    }

    if (shdAtt?.instance) {
      const sInst = shdAtt.instance;
      this._cacheOrigRootPose(sInst);
      const rotY180 = Quat.setAxisAngle(Quat.create(), [0, 1, 0], Math.PI);
      const tiltBack = Quat.setAxisAngle(Quat.create(), [1, 0, 0], -0.10);
      const backShieldRot = Quat.multiply(Quat.create(), rotY180, tiltBack);

      for (let i = 0; i < sInst.parsed.nodes.length; i += 1) {
        const nd = sInst.parsed.nodes[i];
        const orig = sInst._origRootPoses[i];
        if (nd.parent < 0 && stowed) {
          Vec3.set(sInst.localTranslations[i], 0.02, 0.12, -0.272);
          Quat.copy(sInst.localRotations[i], backShieldRot);
          nd._animDirty = true;
        } else if (orig) {
          Vec3.copy(sInst.localTranslations[i], orig.t);
          Quat.copy(sInst.localRotations[i], orig.r);
          nd._animDirty = true;
        }
      }
      sInst.updateMatrices();
      siris.attachEquipment('shield', sInst, stowed ? chestNodeIdx : null, { smoothTransferSec });
    }

    siris._gearStowedOnBack = Boolean(stowed);
    siris.updateMatrices();
  }

  _flushPendingGearTransfer({ immediate = false } = {}) {
    if (!this._pendingGearTransfer) return;
    const { mode } = this._pendingGearTransfer;
    this._pendingGearTransfer = null;
    const siris = this.sceneActors.siris;
    if (!siris) return;
    const transferSec = immediate ? 0 : 0.16;
    if (mode === 'UNSHEATHE') {
      this._setKnightGearStowedOnBack(siris, false, { smoothTransferSec: transferSec });
      this.renderer?.vfx?.clearTrail?.('player_sword');
      this.audio.playSFX('ui_equip');
      this.audio.playSFX('slash_whoosh', { weaponId: this.slot.equipped?.weapon || 'wpn_01' });
      this._storeTrailRemainSec = Math.max(this._storeTrailRemainSec, 0.38);
      this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.22);
    } else if (mode === 'SHEATHE') {
      this._setKnightGearStowedOnBack(siris, true, { smoothTransferSec: transferSec });
      this.audio.playSFX('ui_equip');
    }
  }

  _flushPendingVictoryModal() {
    if (!this._pendingVictoryModal) return;
    const { screenData } = this._pendingVictoryModal;
    this._pendingVictoryModal = null;
    this.phase = 'MODAL';
    if (this.ui) {
      this.ui.showScreen(UI_SCREENS.VICTORY, screenData);
    }
  }

  _updateExplorationKnightPose() {
    const siris = this.sceneActors.siris;
    if (!siris || this.phase !== 'EXPLORATION') return;
    siris.visible = true;
    if (!siris._gearStowedOnBack) {
      this._setKnightGearStowedOnBack(siris, true);
    }

    const cam = this.renderer.camera;
    const node = CASTLE_NODES[this.slot.currentNodeId] || CASTLE_NODES.NODE_01;
    const titanPos = node.encounter?.titanSpawnPos || [0, 0, -2.2];

    let baseEye = [0, 1.70, 2.2];
    let baseLook = titanPos;
    if (cam.railPoints?.length > 0 && typeof cam._evalCatmullSpline === 'function') {
      baseEye = cam._evalCatmullSpline(cam.railPoints, cam.railProgress, Vec3.create());
      if (cam.railLooks?.length > 0) {
        baseLook = cam._evalCatmullSpline(cam.railLooks, cam.railProgress, Vec3.create());
      }
    }

    const fwdX = baseLook[0] - baseEye[0];
    const fwdZ = baseLook[2] - baseEye[2];
    const fwdLen = Math.hypot(fwdX, fwdZ) || 1.0;
    const nx = fwdX / fwdLen;
    const nz = fwdZ / fwdLen;
    const rx = -nz;
    const rz = nx;
    const sirisPos = [
      baseEye[0] + nx * 1.65 - rx * 0.46,
      0.0,
      baseEye[2] + nz * 1.65 - rz * 0.46,
    ];
    const faceTarget = this.currentEncounterSpec ? titanPos : [baseLook[0], 0, baseLook[2]];
    const yaw = computeYawFacing(sirisPos, faceTarget);
    const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw);
    siris.setTransform(sirisPos, rot, 1.0);

    playBestClip(
      siris,
      cam.isWalkingRail
        ? ['Walk_Exploration', 'Idle_Exploration', 'Idle_Combat']
        : ['Idle_Exploration', 'Idle_Combat'],
      { loop: true, speed: 1.0, restart: false }
    );
  }

  async _spawnAdditionalTitanInstance(titanId, position = [0, 0, -2.2], disarmStage = 0, faceTarget = [0, 0, 1.8]) {
    const dbTitan = getTitanById(titanId) || getTitanById('titan_09');
    const modelPath = dbTitan?.modelPath || `assets/models/characters/${titanId}.glb`;
    const titanAsset = await this._safeLoadGLB(modelPath);
    const titanInst = this.renderer.spawnInstance(titanAsset);

    const yaw = computeYawFacing(position, faceTarget);
    const rotFacePlayer = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw);
    titanInst.setTransform(position, rotFacePlayer, 1.0);

    await this._syncTitanWeaponAttachment(titanInst, dbTitan, disarmStage);
    playBestClip(titanInst, ['Idle_Combat']);
    return titanInst;
  }

  async spawnTitanActor(titanId, position = [0, 0, -2.2], disarmStage = 0, faceTarget = [0, 0, 1.8]) {
    if (this.sceneActors.titan) {
      this.renderer.removeInstance(this.sceneActors.titan);
      this.sceneActors.titan = null;
    }
    const titanInst = await this._spawnAdditionalTitanInstance(titanId, position, disarmStage, faceTarget);
    this.sceneActors.titan = titanInst;
    return titanInst;
  }

  _syncWeaponTrailElement(weaponOrId = null) {
    const elem = resolveWeaponTrailElement(weaponOrId);
    const applied = this.renderer?.setWeaponTrailElement?.(elem);
    this._lastWeaponTrailElement = applied || elem || 'DEFAULT';
    return this._lastWeaponTrailElement;
  }

  syncEquippedWeaponTrail(weaponIdOverride = undefined) {
    const target =
      weaponIdOverride !== undefined ? weaponIdOverride : (this.slot?.equipped?.weapon || null);
    return this._syncWeaponTrailElement(target);
  }

  setAccessibilityAndInputOptions(patch = {}, { fromUI = false, persist = true } = {}) {
    if (!patch || typeof patch !== 'object') {
      return this.getAccessibilityAndInputOptions();
    }

    if (patch.colorblindMode !== undefined) {
      this.accessibilityAndInput.colorblindMode = String(patch.colorblindMode || 'NONE')
        .trim()
        .toUpperCase();
    }
    if (patch.subtitleSize !== undefined) {
      this.accessibilityAndInput.subtitleSize =
        String(patch.subtitleSize || 'STANDARD').trim().toUpperCase() === 'LARGE'
          ? 'LARGE'
          : 'STANDARD';
    }
    if (patch.reducedMotionScale !== undefined && Number.isFinite(Number(patch.reducedMotionScale))) {
      const clampedRm = Math.max(0.0, Math.min(1.0, Number(patch.reducedMotionScale)));
      const appliedRm = this.renderer?.setReducedMotionScale?.(clampedRm);
      this.accessibilityAndInput.reducedMotionScale =
        typeof appliedRm === 'number' && Number.isFinite(appliedRm) ? appliedRm : clampedRm;
    }

    const hasGamepadPatch =
      patch.stickDeadzone !== undefined ||
      patch.flickThreshold !== undefined ||
      patch.rumbleEnabled !== undefined;
    if (hasGamepadPatch && this.gamepad) {
      const dzCfg = this.gamepad.setDeadzone({
        stickDeadzone: patch.stickDeadzone,
        flickThreshold: patch.flickThreshold,
        rumbleEnabled: patch.rumbleEnabled,
      });
      this.accessibilityAndInput.stickDeadzone = dzCfg.stickDeadzone;
      this.accessibilityAndInput.flickThreshold = dzCfg.flickThreshold;
      this.accessibilityAndInput.rumbleEnabled = dzCfg.rumbleEnabled;
    }

    if (patch.swipeSensitivity !== undefined && this.combatInput) {
      const appliedSens = this.combatInput.setSwipeSensitivity(patch.swipeSensitivity);
      this.accessibilityAndInput.swipeSensitivity = appliedSens;
    }

    if (!fromUI && !this._syncingUiAccessibility && typeof this.ui?.setAccessibilityOptions === 'function') {
      this._syncingUiAccessibility = true;
      try {
        this.ui.setAccessibilityOptions({
          colorblindMode: this.accessibilityAndInput.colorblindMode,
          reducedMotionScale: this.accessibilityAndInput.reducedMotionScale,
          subtitleSize: this.accessibilityAndInput.subtitleSize,
        });
      } finally {
        this._syncingUiAccessibility = false;
      }
    }

    if (persist && this.saveSystem?.saveGlobalSettings) {
      this.settings = {
        ...this.saveSystem.saveGlobalSettings({
          ...this.settings,
          ...this.accessibilityAndInput,
        }),
        ...this.accessibilityAndInput,
      };
    } else {
      this.settings = {
        ...this.settings,
        ...this.accessibilityAndInput,
      };
    }

    return this.getAccessibilityAndInputOptions();
  }

  setAccessibilityOptions(patch = {}) {
    return this.setAccessibilityAndInputOptions(patch);
  }

  setInputComfortOptions(patch = {}) {
    return this.setAccessibilityAndInputOptions(patch);
  }

  getAccessibilityAndInputOptions() {
    return {
      ...this.accessibilityAndInput,
      reducedMotionScale:
        this.renderer?.getReducedMotionScale?.() ?? this.accessibilityAndInput.reducedMotionScale,
      stickDeadzone: this.gamepad?.stickDeadzone ?? this.accessibilityAndInput.stickDeadzone,
      flickThreshold: this.gamepad?.flickThreshold ?? this.accessibilityAndInput.flickThreshold,
      rumbleEnabled: this.gamepad?.rumbleEnabled ?? this.accessibilityAndInput.rumbleEnabled,
      swipeSensitivity:
        this.combatInput?.getSwipeSensitivity?.() ?? this.accessibilityAndInput.swipeSensitivity,
    };
  }

  getGiantWeaponStage() {
    if (this.combatFSM) return this.combatFSM.getGiantWeaponStage();
    return this._lastGiantWeaponStage || GIANT_WEAPON_STAGES.CLUB;
  }

  getLastDuelPerformanceReport() {
    if (this._lastDuelPerformanceReport) {
      return this._lastDuelPerformanceReport;
    }
    if (this.combatFSM && typeof this.combatFSM.getDuelPerformanceReport === 'function') {
      return this.combatFSM.getDuelPerformanceReport();
    }
    return null;
  }

  async _syncTitanWeaponAttachment(titanInst, dbTitan, disarmStage = 0) {
    if (!titanInst || !dbTitan) return;

    if (dbTitan.rigClass === 'RIG_D_GIANT' && dbTitan.id !== 'titan_25') {
      const weaponStage = getGiantWeaponStage(disarmStage);
      this._lastGiantWeaponStage = weaponStage;
      this.renderer?.setTitanWeaponStage?.(weaponStage);
      if (disarmStage === 0) {
        const wpnId = dbTitan.equipment?.weaponId || 'wpn_giant_club';
        const wpnPath = ITEMS_BY_ID[wpnId]?.modelPath || `assets/models/equipment/${wpnId}.glb`;
        const wpnAsset = await this._safeLoadGLB(wpnPath);
        titanInst.attachEquipment('weapon', new GLTFInstance(wpnAsset));
      } else if (disarmStage === 1) {
        const stage1Prop = dbTitan.id === 'titan_24' ? 'wpn_giant_pillar' : 'wpn_giant_trunk';
        const trunkAsset = await this._safeLoadGLB(`assets/models/equipment/${stage1Prop}.glb`);
        titanInst.attachEquipment('weapon', new GLTFInstance(trunkAsset));
      } else {
        titanInst.attachEquipment('weapon', null);
      }
      return;
    }
    if (dbTitan.rigClass === 'RIG_D_GIANT' && dbTitan.id === 'titan_25') {
      this._lastGiantWeaponStage = GIANT_WEAPON_STAGES.CLUB;
      this.renderer?.setTitanWeaponStage?.(GIANT_WEAPON_STAGES.CLUB);
    }

    if (dbTitan.rigClass === 'RIG_C_DUAL') {
      const mainWpnId = dbTitan.equipment?.weaponId || 'wpn_05';
      const offWpnId = dbTitan.equipment?.offhandWeaponId || mainWpnId;
      const mainPath = ITEMS_BY_ID[mainWpnId]?.modelPath || `assets/models/equipment/${mainWpnId}.glb`;
      const offPath = ITEMS_BY_ID[offWpnId]?.modelPath || `assets/models/equipment/${offWpnId}.glb`;
      const [mainAsset, offAsset] = await Promise.all([
        this._safeLoadGLB(mainPath),
        this._safeLoadGLB(offPath),
      ]);
      titanInst.attachEquipment('weapon', new GLTFInstance(mainAsset));
      titanInst.attachEquipment('offhand', new GLTFInstance(offAsset));
      return;
    }

    const wpnId = dbTitan.equipment?.weaponId;
    if (wpnId && ITEMS_BY_ID[wpnId]) {
      const wpnAsset = await this._safeLoadGLB(ITEMS_BY_ID[wpnId].modelPath);
      titanInst.attachEquipment('weapon', new GLTFInstance(wpnAsset));
    }
    const shdId = dbTitan.equipment?.shieldId;
    if (shdId && ITEMS_BY_ID[shdId]) {
      const shdAsset = await this._safeLoadGLB(ITEMS_BY_ID[shdId].modelPath);
      titanInst.attachEquipment('shield', new GLTFInstance(shdAsset));
    }
  }

  async boot({ searchParams = null } = {}) {
    const params = searchParams instanceof URLSearchParams
      ? searchParams
      : new URLSearchParams(
          typeof searchParams === 'string'
            ? searchParams
            : (globalThis.location?.search || '')
        );
    this._bootSearchParams = params;
    this._syncOrientationAndResize({ immediate: true });

    const autostart = (params.get('autostart') || '').toLowerCase();
    const skipSplash = params.get('skip_splash') === '1' || Boolean(autostart);
    const botParamEarly = (params.get('bot') || '').toLowerCase();
    const isAutomatedRun =
      Boolean(botParamEarly) ||
      params.get('zeta') === '1' ||
      params.get('playtest_bot') === '1' ||
      params.get('human_latency') !== null ||
      params.get('skip_install') === '1';

    const packStatus = await deviceAssetStore.init();
    if (params.get('install') === '1') {
      await this.installGameOnDevice({ showOverlay: true });
    } else if (
      this.renderer?.isMobileFastPath &&
      packStatus.supported &&
      !packStatus.isFullyInstalled &&
      !isAutomatedRun &&
      !autostart
    ) {
      await this.installGameOnDevice({ showOverlay: true, allowContinueInBackground: true });
    }

    if (params.get('fresh') === '1') {
      this.slot = this.saveSystem.saveSlot(this.activeSlotIndex, this._freshPrologueSlot());
      this.slot.careerStats = normalizeCareerStats({}, this.slot);
      this._saveCareerStatsForSlot(this.activeSlotIndex, this.slot);
    }

    if (!autostart) {
      await this.enterTitleScreen({ skipSplash });
    } else if (autostart === 'prologue') {
      this.slot = this.saveSystem.saveSlot(this.activeSlotIndex, this._freshPrologueSlot());
      this.slot.careerStats = normalizeCareerStats({}, this.slot);
      this._saveCareerStatsForSlot(this.activeSlotIndex, this.slot);
      await this.enterNode('NODE_00', { autoEngage: true, skipIntro: true });
    } else if (autostart === 'combat') {
      if (!this.slot.prologueCompleted) {
        completePrologueNormal(this.slot, this._getWorldEnchantmentTiers());
      }
      if (!this.slot.equipped?.ring) {
        grantFreeItemDrop(this.slot, 'rng_05'); // Ring of Elements (Fire 1, Ice 1, Shock 1)
        equipItem(this.slot, 'rng_05');
      }
      this._persist();
      await this.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
    } else if (autostart === 'throne') {
      this._grantDebugEndgameKit({ withInfinityBlade: false });
      this.slot.currentNodeId = 'NODE_11';
      await this.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
    } else if (autostart === 'rebirth') {
      this._grantDebugEndgameKit({ withInfinityBlade: true });
      this.slot.obeliskUnlocked = true;
      this.slot.soulCellsCleared = { kuero: true, gortoel: true, ealoseum: true };
      this.slot.currentNodeId = 'NODE_18';
      await this.enterNode('NODE_18', { autoEngage: true, skipIntro: true });
    } else if (autostart === 'store') {
      if (!this.slot.prologueCompleted) {
        completePrologueNormal(this.slot, this._getWorldEnchantmentTiers());
      }
      this.slot.gold = Math.max(this.slot.gold, 600_000);
      this.slot.defeatedGodKing = true;
      this.slot.infinityBladeStoreUnlocked = true;
      this.slot.unlockFlags.defeatedGodKing = true;
      this._persist();
      await this.enterNode('NODE_01', { autoEngage: false, skipWalk: true });
      await this.openCharacterStore();
    } else if (autostart === 'survivor') {
      await this.startSurvivorMode();
    } else if (autostart === 'pvp') {
      await this.startMultiplayerMode({ autoStartRoundAsTitan: true });
    } else {
      await this.enterTitleScreen({ skipSplash });
    }

    if (typeof globalThis.window !== 'undefined') {
      globalThis.window.__IB_GAME__ = this;
    }

    const rawHumanLatency = params.get('human_latency');
    const parsedHumanLatencyMs =
      rawHumanLatency !== null && rawHumanLatency !== ''
        ? Math.max(0, Number(rawHumanLatency) || 0)
        : 0;
    const botParam = (params.get('bot') || '').toLowerCase();
    const zetaMode =
      botParam === 'zeta' || botParam === 'moss-zeta' || params.get('zeta') === '1';
    const botMode =
      !zetaMode &&
      (botParam === 'human' ||
        params.get('playtest_bot') === '1' ||
        rawHumanLatency !== null);
    if (zetaMode) {
      const { MossZetaRealtimeHarness } = await import('./qa/moss_zeta_realtime_harness.js');
      this.zetaHarness = new MossZetaRealtimeHarness(this, {
        actionWindowMs: 200,
        perceptualDelayMs: rawHumanLatency !== null ? Math.max(250, parsedHumanLatencyMs) : 250,
      });
      this.zetaHarness.start();
    } else if (botMode) {
      const rawInputParam = String(
        params.get('input') || params.get('bot_input') || ''
      ).toUpperCase();
      const inputProfile = rawInputParam === 'GAMEPAD' ? 'GAMEPAD' : 'TOUCH';
      const { HumanPlaytestBot } = await import('./qa/human_playtest_bot.js');
      this.playtestBot = new HumanPlaytestBot(this, {
        mountHUD: true,
        humanLatencyMs: parsedHumanLatencyMs,
        inputProfile,
      });
      this.playtestBot.start();
    } else {
      this.ui?.updateZetaRealtimeOverlay?.(null);
      this.ui?.updateZetaOverlay?.(null);
    }

    this.startLoop();
    return this;
  }

  _freshPrologueSlot() {
    this.saveSystem.deleteSlot(this.activeSlotIndex);
    if (typeof this.saveSystem?._safeRemoveItem === 'function') {
      this.saveSystem._safeRemoveItem(
        this._careerStorageKey(this.activeSlotIndex),
        `CAREER_${this.activeSlotIndex}`
      );
    } else {
      this.saveSystem?.storage?.removeItem?.(this._careerStorageKey(this.activeSlotIndex));
    }
    const s = this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
    syncSaveSlotState(s);
    s.careerStats = normalizeCareerStats({}, s);
    return s;
  }

  _grantDebugEndgameKit({ withInfinityBlade = false } = {}) {
    if (!this.slot.prologueCompleted) {
      completePrologueNormal(this.slot, this._getWorldEnchantmentTiers());
    }
    const items = ['wpn_10', 'shd_14', 'hlm_18', 'arm_06', 'rng_13'];
    if (withInfinityBlade) items.push('wpn_43', 'shd_25', 'rng_17', 'wpn_44');
    for (const id of items) {
      grantFreeItemDrop(this.slot, id);
    }
    equipItem(this.slot, withInfinityBlade ? 'wpn_43' : 'wpn_10');
    equipItem(this.slot, withInfinityBlade ? 'shd_25' : 'shd_14');
    equipItem(this.slot, 'hlm_18');
    equipItem(this.slot, 'arm_06', { fullHealOnArmorChange: true });
    equipItem(this.slot, 'rng_13');
    this.slot.allocatedStats.health = Math.max(this.slot.allocatedStats.health, 25);
    this.slot.allocatedStats.attack = Math.max(this.slot.allocatedStats.attack, 35);
    const totals = syncSaveSlotState(this.slot);
    this.slot.currentHP = totals.maxHP;
    this._persist();
  }

  _syncBloodlineAtmosphere(nodeId = null) {
    const targetNodeId = nodeId || this.slot?.currentNodeId || 'NODE_01';
    const node = CASTLE_NODES[targetNodeId] || CASTLE_NODES.NODE_01;
    const zoneId = node?.zone || 'ZONE_A_EXTERIOR';
    const isPrologue = targetNodeId === 'NODE_00' && !this.slot?.prologueCompleted;
    const effectiveBloodline = isPrologue ? 0 : (this.slot?.bloodline ?? 1);
    this._lastBloodlineAtmosphere = {
      bloodline: effectiveBloodline,
      zone: zoneId,
      nodeId: targetNodeId,
    };
    this.renderer?.setBloodlineAtmosphere?.(effectiveBloodline, zoneId);
    return this._lastBloodlineAtmosphere;
  }

  _collectKnightLoadoutPaths(equippedOverride = null) {
    const eq = equippedOverride || this.slot?.equipped || STARTER_LOADOUT;
    const armSpec = getEffectiveItemSpec(eq.armor || 'arm_01');
    const wpnSpec = eq.weapon ? getEffectiveItemSpec(eq.weapon) : null;
    const shdSpec = getEffectiveItemSpec(eq.shield || 'shd_01');
    const hlmSpec = getEffectiveItemSpec(eq.helmet || 'hlm_01');
    return [
      armSpec?.modelPath || `assets/models/equipment/siris_${eq.armor || 'arm_01'}.glb`,
      wpnSpec?.modelPath || `assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`,
      shdSpec?.modelPath || `assets/models/equipment/${eq.shield || 'shd_01'}.glb`,
      hlmSpec?.modelPath || `assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`,
    ];
  }

  _collectTitanLoadoutPaths(titanId) {
    if (!titanId) return [];
    const dbTitan = getTitanById(titanId) || getTitanById('titan_09');
    const urls = [dbTitan?.modelPath || `assets/models/characters/${titanId}.glb`];
    const eq = dbTitan?.equipment || {};
    for (const itemId of [eq.weaponId, eq.offhandWeaponId, eq.shieldId]) {
      if (!itemId) continue;
      const spec = getEffectiveItemSpec(itemId) || ITEMS_BY_ID[itemId];
      if (spec?.modelPath) urls.push(spec.modelPath);
    }
    return urls;
  }

  _resolveZoneSkyPanoramaUri(nodeId = 'NODE_01') {
    const zone = String(CASTLE_NODES[nodeId]?.zone || 'ZONE_A');
    if (zone.startsWith('ZONE_C')) return 'assets/textures/sky_throne_golden.webp';
    if (zone.startsWith('ZONE_D')) return 'assets/textures/sky_rebirth_cavern.webp';
    return 'assets/textures/sky_storm_cliffs.webp';
  }

  _nextLoadingTip() {
    const tips = [
      'Swipe directly opposite a Titan weapon swing to trigger a Parry Break.',
      'Drag horizontally across any room to scan for Gold Bags, Potions, and Chests.',
      'Master every equipped Weapon, Shield, Helm, Armor, and Ring to earn Stat Points.',
      'Hold Shield to absorb unparryable punches, or Dodge perpendicular to red Guard Crushes.',
    ];
    this._loadingTipIdx = ((this._loadingTipIdx ?? -1) + 1) % tips.length;
    return tips[this._loadingTipIdx];
  }

  _driveLoadingScreen(visible, { title = 'THE CITADEL', subtitle = '', progressPct = 0, tip = null } = {}) {
    const immediate = Boolean(
      typeof globalThis.window === 'undefined' ||
      this.playtestBot ||
      this.zetaHarness ||
      this.renderer?.headlessThree
    );
    if (!visible) {
      this._activeLoadingTip = null;
      this.ui?.setLoadingScreen?.({ visible: false, title, subtitle, progressPct: 100, immediate });
      return;
    }
    if (!this._activeLoadingTip) {
      this._activeLoadingTip = tip || this._nextLoadingTip();
    }
    this.ui?.setLoadingScreen?.({
      visible: true,
      title,
      subtitle,
      progressPct,
      tip: tip || this._activeLoadingTip,
      immediate,
    });
  }

  _setTransitionLoadingPill(visible, label = 'LOADING CITADEL...', { immediate = false } = {}) {
    const doc = this.uiRoot?.ownerDocument || globalThis.document;
    if (!doc || !this.uiRoot || typeof doc.createElement !== 'function') return;
    let el = this.uiRoot.querySelector?.('[data-ib-loading-pill]');
    if (!visible) {
      if (this._loadingIndicatorTimer) {
        clearTimeout(this._loadingIndicatorTimer);
        this._loadingIndicatorTimer = null;
      }
      if (el) el.style.display = 'none';
      return;
    }
    const showNow = () => {
      if (!this.uiRoot) return;
      let pill = this.uiRoot.querySelector?.('[data-ib-loading-pill]');
      if (!pill) {
        pill = doc.createElement('div');
        pill.setAttribute('data-ib-loading-pill', 'true');
        pill.style.cssText =
          'position:fixed;right:18px;bottom:16px;z-index:9999;pointer-events:none;' +
          'padding:6px 12px;border-radius:999px;background:rgba(6,10,18,0.86);' +
          'border:1px solid rgba(234,193,90,0.65);color:#ffe28c;font-weight:800;' +
          'font-size:11px;letter-spacing:0.08em;box-shadow:0 4px 16px rgba(0,0,0,0.55);';
        this.uiRoot.appendChild(pill);
      }
      pill.textContent = label;
      pill.style.display = 'block';
    };
    if (this._loadingIndicatorTimer) {
      clearTimeout(this._loadingIndicatorTimer);
      this._loadingIndicatorTimer = null;
    }
    if (immediate || (el && el.style?.display === 'block')) {
      showNow();
      return;
    }
    this._loadingIndicatorTimer = setTimeout(() => {
      this._loadingIndicatorTimer = null;
      showNow();
    }, 160);
    this._loadingIndicatorTimer?.unref?.();
  }

  async _yieldBrowserPaintFrame() {
    if (
      typeof globalThis.window === 'undefined' ||
      !this.renderer?.useThreePipeline ||
      this.renderer?.headlessThree ||
      this.playtestBot ||
      this.zetaHarness
    ) {
      return;
    }
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      const timer = setTimeout(finish, 20);
      timer?.unref?.();
      if (typeof globalThis.requestAnimationFrame === 'function') {
        globalThis.requestAnimationFrame(() => {
          clearTimeout(timer);
          finish();
        });
      } else {
        clearTimeout(timer);
        finish();
      }
    });
  }

  _finalizeSceneLoadAndWarmGPU() {
    this.renderer?.evictUnusedAssets?.();
    this.renderer?.warmSceneGPU?.();
    this._lastFrameMs = null;
  }

  async _finalizeSceneLoadAndWarmGPUAsync(opts = {}) {
    this.renderer?.evictUnusedAssets?.();
    if (
      typeof globalThis.window !== 'undefined' &&
      typeof this.renderer?.warmSceneGPUAsync === 'function'
    ) {
      await this.renderer.warmSceneGPUAsync(opts);
    } else {
      this.renderer?.warmSceneGPU?.();
    }
    this._lastFrameMs = null;
  }

  async installGameOnDevice({
    concurrency = 4,
    showOverlay = true,
    allowContinueInBackground = false,
    onProgress = null,
  } = {}) {
    const doc = this.uiRoot?.ownerDocument || globalThis.document;
    let overlay = null;
    let barFill = null;
    let pctLabel = null;
    let subLabel = null;
    let bgBadge = null;
    let continueEarlyResolve = null;

    const ensureBgBadge = () => {
      if (bgBadge || !doc || !this.uiRoot || typeof doc.createElement !== 'function') return bgBadge;
      bgBadge = doc.createElement('div');
      bgBadge.setAttribute('data-ib-bg-install-pill', 'true');
      bgBadge.style.cssText =
        'position:fixed;left:16px;bottom:14px;z-index:9998;pointer-events:none;' +
        'padding:6px 12px;border-radius:999px;background:rgba(6,10,18,0.88);' +
        'border:1px solid rgba(94,231,255,0.6);color:#d9f7ff;font-weight:800;' +
        'font-size:11px;letter-spacing:0.06em;box-shadow:0 4px 14px rgba(0,0,0,0.6);';
      this.uiRoot.appendChild(bgBadge);
      return bgBadge;
    };

    if (showOverlay && doc && this.uiRoot && typeof doc.createElement === 'function') {
      overlay = doc.createElement('div');
      overlay.setAttribute('data-ib-device-installer', 'true');
      overlay.style.cssText =
        'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;' +
        'background:radial-gradient(circle at 50% 38%, rgba(18,28,46,0.96), rgba(4,6,11,0.99));' +
        'padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#f5ebd2;';

      const card = doc.createElement('div');
      card.style.cssText =
        'width:min(520px,92vw);padding:24px 26px;border-radius:16px;' +
        'background:linear-gradient(180deg, rgba(14,20,34,0.96), rgba(7,10,18,0.98));' +
        'border:1.5px solid rgba(238,196,98,0.68);box-shadow:0 18px 50px rgba(0,0,0,0.82);text-align:center;';

      const title = doc.createElement('div');
      title.style.cssText =
        'font-size:15px;font-weight:900;letter-spacing:0.14em;color:#ffe28c;margin-bottom:8px;';
      title.textContent = 'INSTALLING INFINITY BLADE TO DEVICE';

      subLabel = doc.createElement('div');
      subLabel.style.cssText = 'font-size:12px;color:#b9c7dc;margin-bottom:16px;line-height:1.45;';
      subLabel.textContent =
        'Streaming gzip-compressed 3D Citadel, Titans, Armors & Pangean VO onto local device flash so gameplay runs 100% on-device...';

      const track = doc.createElement('div');
      track.style.cssText =
        'width:100%;height:12px;border-radius:999px;background:rgba(255,255,255,0.09);' +
        'border:1px solid rgba(238,196,98,0.35);overflow:hidden;margin-bottom:10px;';
      barFill = doc.createElement('div');
      barFill.style.cssText =
        'width:0%;height:100%;border-radius:999px;transition:width 80ms linear;' +
        'background:linear-gradient(90deg,#d6a442,#ffe28c 55%,#5ee7ff);';
      track.appendChild(barFill);

      pctLabel = doc.createElement('div');
      pctLabel.style.cssText = 'font-size:12px;font-weight:800;letter-spacing:0.05em;color:#e8f2ff;';
      pctLabel.textContent = 'Connecting to asset stream...';

      card.append(title, subLabel, track, pctLabel);

      if (allowContinueInBackground) {
        const skipBtn = doc.createElement('button');
        skipBtn.type = 'button';
        skipBtn.textContent = 'PLAY NOW (FINISH INSTALL IN CORNER)';
        skipBtn.style.cssText =
          'margin-top:14px;padding:8px 16px;border-radius:999px;cursor:pointer;' +
          'background:rgba(255,255,255,0.07);border:1px solid rgba(238,196,98,0.45);' +
          'color:#ffe28c;font-size:11px;font-weight:800;letter-spacing:0.08em;';
        skipBtn.addEventListener('click', () => {
          overlay?.remove?.();
          overlay = null;
          ensureBgBadge();
          continueEarlyResolve?.();
        });
        card.appendChild(skipBtn);
      }

      overlay.appendChild(card);
      this.uiRoot.appendChild(overlay);
    }

    const installPromise = deviceAssetStore.installFullPack({
      concurrency,
      onProgress: (p) => {
        const curMb = ((p.installedBytes || 0) / (1024 * 1024)).toFixed(1);
        const totMb = ((p.totalBytes || 0) / (1024 * 1024)).toFixed(1);
        const speedStr = p.mbPerSec > 0 ? ` • ${p.mbPerSec} MB/s` : '';
        if (barFill) barFill.style.width = `${p.percent || 0}%`;
        if (pctLabel) {
          pctLabel.textContent =
            p.phase === 'COMPLETE'
              ? `INSTALLED ON DEVICE ✓ (${totMb} MB • ${p.totalFiles} files)`
              : `${curMb} / ${totMb} MB • ${p.percent}%${speedStr} (${p.installedFiles} / ${p.totalFiles} files)`;
        }
        if (!overlay && bgBadge) {
          if (p.phase === 'COMPLETE') {
            bgBadge.textContent = `✓ 100% INSTALLED ON DEVICE (${totMb} MB)`;
            setTimeout(() => bgBadge?.remove?.(), 3500);
          } else {
            bgBadge.textContent = `⬇ ON-DEVICE INSTALL: ${p.percent}%${speedStr}`;
          }
        }
        onProgress?.(p);
      },
    });

    try {
      if (allowContinueInBackground) {
        const earlyPromise = new Promise((resolve) => {
          continueEarlyResolve = resolve;
        });
        await Promise.race([installPromise, earlyPromise]);
      } else {
        await installPromise;
      }
    } catch (err) {
      if (subLabel) {
        subLabel.textContent = `Continuing with hybrid cache (${String(err?.message || err)})`;
      }
    } finally {
      if (overlay) {
        overlay.remove?.();
      }
    }

    return deviceAssetStore.getStatus();
  }

  async _prefetchUrlsParallel(urls, { managePill = true } = {}) {
    const unique = [...new Set((urls || []).filter(Boolean))];
    if (unique.length === 0) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (managePill) this._setTransitionLoadingPill(true);
    try {
      await Promise.all(unique.map((u) => this._safeLoadGLB(u)));
    } finally {
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (this._mobileTelemetry) {
        this._mobileTelemetry.lastAssetLoadMs = +elapsed.toFixed(1);
      }
      if (managePill) this._setTransitionLoadingPill(false);
    }
  }

  async enterTitleScreen({ skipSplash = false } = {}) {
    const navSeq = ++this._enterNodeSeq;
    this._transitionLock = true;
    this._driveLoadingScreen(true, {
      title: 'INFINITY BLADE',
      subtitle: 'PREPARING CITADEL RAMPARTS',
      progressPct: 0,
    });
    try {
      this._closeAchievementsModal();
      this._gamepadTitleMenuIndex = 0;

      await this._prefetchUrlsParallel([
        CASTLE_NODES.NODE_01.modelPath,
        ...this._collectKnightLoadoutPaths(null),
      ]);
      if (this._enterNodeSeq !== navSeq) return;
      this._driveLoadingScreen(true, {
        title: 'INFINITY BLADE',
        subtitle: 'STAGING KNIGHT ARMOR & ARENA',
        progressPct: 45,
      });

      this.phase = 'TITLE';
      this.combatFSM = null;
      this._prewarmedPrologueTitan = null;
      this._syncWeaponTrailElement(null);
      this.renderer.clearScene();
      this.renderer.setZoneByNode('NODE_01');
      this._syncBloodlineAtmosphere('NODE_01');

      const arenaAsset = await this._safeLoadGLB(CASTLE_NODES.NODE_01.modelPath);
      this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
      await this.spawnEquippedKnight([0, 0, 0.8], null, [0, 0, 1.8]);
      if (this.sceneActors.siris) this.sceneActors.siris.visible = true;

      this.renderer.camera.setCombatAnchors([0, 0, 0.8], [0, 0, -2.5]);
      this.renderer.camera.turntableYawDeg = 24;
      this.renderer.camera.setState(CAMERA_STATES.CHARACTER_TURNTABLE, { snap: true });
      this.renderer.camera.update(0.001);
      this._driveLoadingScreen(true, {
        title: 'INFINITY BLADE',
        subtitle: 'COMPILING PBR SHADERS',
        progressPct: 85,
      });
      await this._finalizeSceneLoadAndWarmGPUAsync();
      this._driveLoadingScreen(false, { progressPct: 100 });

      const unlockedCount = Object.keys(this.slot.unlockedAchievements || {}).length;
      if (this.ui) {
        this.ui.titleScreen.update({
          activeSlot: this.activeSlotIndex + 1,
          bloodline: this.slot.bloodline || 1,
          level: this.slot.level || 1,
          ngPlusCycle: this.slot.ngPlusCycle || 0,
          hasSave: Boolean(this.slot.prologueCompleted),
          unlockedAchievementCount: unlockedCount,
          totalAchievements: ALL_ACHIEVEMENT_IDS.length,
        });
        this.ui.showScreen(UI_SCREENS.TITLE, { skipSplash });
      }
    } finally {
      if (this._enterNodeSeq === navSeq) {
        this._transitionLock = false;
        this._driveLoadingScreen(false, { progressPct: 100 });
      }
    }
  }

  _applyCutsceneBeat(beatIdx, beat) {
    this._activeCutsceneBeatIndex = beatIdx;
    if (!beat) return;

    const siris = this.sceneActors.siris;
    const titan = this.sceneActors.titan;
    const isLoopClip = (name) =>
      Boolean(name) &&
      (name.startsWith('Idle_') ||
        name.startsWith('idle_') ||
        name === 'Walk_Exploration' ||
        name === 'Block_Idle' ||
        name === 'Dizzy_Stun_Open' ||
        name.startsWith('talk_'));

    if (siris && beat.sirisPos) {
      const opp = beat.titanPos || titan?.position || [0, 0, -2.2];
      const yaw = Math.atan2(opp[0] - beat.sirisPos[0], opp[2] - beat.sirisPos[2]);
      const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw);
      siris.setTransform(beat.sirisPos, rot, 1.0);
    }
    if (titan && beat.titanPos) {
      const opp = beat.sirisPos || siris?.position || [0, 0, 1.8];
      const yaw = Math.atan2(opp[0] - beat.titanPos[0], opp[2] - beat.titanPos[2]);
      const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yaw);
      titan.setTransform(beat.titanPos, rot, 1.0);
    }

    if (siris && beat.sirisAnim) {
      const loop = isLoopClip(beat.sirisAnim);
      siris.desiredIdleClip = loop ? beat.sirisAnim : 'Idle_Combat';
      playBestClip(siris, [beat.sirisAnim, 'Idle_Combat'], {
        loop,
        speed: 1.0,
        restart: true,
        crossFade: 0.12,
      });
    }
    if (titan && beat.titanAnim) {
      const loop = isLoopClip(beat.titanAnim);
      titan.desiredIdleClip = loop ? beat.titanAnim : 'Idle_Combat';
      playBestClip(titan, [beat.titanAnim, 'Idle_Combat'], {
        loop,
        speed: 1.0,
        restart: true,
        crossFade: 0.12,
      });
    }

    if (beat.vfx) {
      const fxAnchor = titan ? [titan.position[0], titan.position[1] + 1.35, titan.position[2]] : [0, 1.35, -1.2];
      this.renderer?.vfx?.spawnElementalBurst?.(fxAnchor, 'ice', 32);
    }

    if (beat.eyeFrom) {
      Vec3.copy(this.renderer.camera.cutsceneEye, beat.eyeFrom);
    }
    if (beat.lookAt) {
      Vec3.copy(this.renderer.camera.cutsceneTarget, beat.lookAt);
    }
    if (beat.fov) {
      this.renderer.camera.cutsceneFov = beat.fov;
    }
    if (beat.eyeFrom || beat.lookAt || beat.fov) {
      this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT, { snap: true });
    }
  }

  _restorePreCutsceneActorTransforms() {
    const siris = this.sceneActors.siris;
    const titan = this.sceneActors.titan;
    if (siris && this._preCutsceneSirisPose) {
      siris.setTransform(this._preCutsceneSirisPose.pos, this._preCutsceneSirisPose.rot, 1.0);
    }
    if (titan && this._preCutsceneTitanPose) {
      titan.setTransform(this._preCutsceneTitanPose.pos, this._preCutsceneTitanPose.rot, 1.0);
    }
    this._preCutsceneSirisPose = null;
    this._preCutsceneTitanPose = null;
  }

  playCutscene(cutsceneSpec, onComplete, cameraShot = null) {
    this._closeAchievementsModal();
    this.phase = 'CUTSCENE';
    if (this.sceneActors.siris) {
      this.sceneActors.siris.visible = true;
      this._setKnightGearStowedOnBack(this.sceneActors.siris, false);
      this._preCutsceneSirisPose = {
        pos: [...this.sceneActors.siris.position],
        rot: [...this.sceneActors.siris.rotation],
      };
    } else {
      this._preCutsceneSirisPose = null;
    }
    if (this.sceneActors.titan) {
      this._preCutsceneTitanPose = {
        pos: [...this.sceneActors.titan.position],
        rot: [...this.sceneActors.titan.rotation],
      };
    } else {
      this._preCutsceneTitanPose = null;
    }

    this.postCutsceneCallback = onComplete || null;
    const genCard = formatGenerationalCard(this.slot.bloodline || 1, this.rng);
    const compiled = compileCutsceneForUI(cutsceneSpec, {
      yearsLater: genCard.yearsLater,
      bloodline: this.slot.bloodline || 1,
      headline: genCard.headline,
    });
    this.activeCutsceneCompiled = compiled;
    this.cutsceneElapsedSec = 0;
    this._activeCutsceneBeatIndex = -1;

    const firstBeat = compiled?.lines?.[0] || null;
    if (firstBeat && (firstBeat.eyeFrom || firstBeat.sirisAnim || firstBeat.titanAnim)) {
      this._applyCutsceneBeat(0, firstBeat);
    } else if (cameraShot) {
      if (cameraShot.eye) Vec3.copy(this.renderer.camera.cutsceneEye, cameraShot.eye);
      if (cameraShot.target) Vec3.copy(this.renderer.camera.cutsceneTarget, cameraShot.target);
      if (cameraShot.fov) this.renderer.camera.cutsceneFov = cameraShot.fov;
      this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT, { snap: true });
    } else {
      this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT, { snap: false });
    }
    this.renderer.camera.update(0.001);

    if (compiled?.musicTrack) {
      this.audio.playMusic(compiled.musicTrack);
    }

    if (this.ui) {
      this.ui.showScreen(UI_SCREENS.CUTSCENE, {
        scene: compiled,
        autoMusic: !compiled?.musicTrack,
      });
    } else if (this.postCutsceneCallback) {
      this._restorePreCutsceneActorTransforms();
      const cb = this.postCutsceneCallback;
      this.postCutsceneCallback = null;
      cb();
    }
  }

  async enterNode(nodeId, { autoEngage = false, skipWalk = false, skipIntro = false, phase = 1 } = {}) {
    const navSeq = ++this._enterNodeSeq;
    this._transitionLock = true;
    const nodePreview = CASTLE_NODES[nodeId] || CASTLE_NODES.NODE_01;
    const pillLabel = autoEngage ? 'PREPARING DUEL...' : 'LOADING CITADEL...';
    const loadTitle = `${String(nodePreview.name || 'THE CITADEL').toUpperCase()} — ${autoEngage ? 'PREPARING DUEL' : 'ENTERING CHAMBER'}`;
    this._setTransitionLoadingPill(true, pillLabel, { immediate: true });
    this._driveLoadingScreen(true, {
      title: loadTitle,
      subtitle: 'STREAMING CHAMBER & TITAN ASSETS',
      progressPct: 0,
    });
    try {
      await this._yieldBrowserPaintFrame();
      if (this._enterNodeSeq !== navSeq) return;

      const node = CASTLE_NODES[nodeId] || CASTLE_NODES.NODE_01;
      this.slot.currentNodeId = node.id;
      this.rebirthPhase = phase;
      this._gamepadExplorePathIndex = 0;
      this._explorePanPauseRemainingSec = 0;
      syncSaveSlotState(this.slot);

      const isCleared = (this.slot.currentRun?.clearedEncounterNodes || []).includes(node.id);
      const totals = computePlayerTotals(this.slot);
      const nextEncounterSpec = (!isCleared && node.encounter)
        ? computeNodeEncounterSpec(node.id, this.slot, {
            playerMaxHP: totals.maxHP,
            playerBaseSlashDmg: totals.rawPhysicalDamage,
            phase,
          })
        : null;
      const willPlayPrologueIntro = Boolean(
        autoEngage &&
        !skipIntro &&
        node.id === 'NODE_00' &&
        nextEncounterSpec &&
        !nextEncounterSpec._prologueIntroPlayed
      );

      const prefetchUrls = [
        node.modelPath,
        ...this._collectKnightLoadoutPaths(node.id === 'NODE_00' ? PROLOGUE_LOADOUT : null),
      ];
      if (willPlayPrologueIntro) {
        prefetchUrls.push(...this._collectTitanLoadoutPaths('titan_07'));
      }
      if (nextEncounterSpec) {
        prefetchUrls.push(...this._collectTitanLoadoutPaths(nextEncounterSpec.titanId));
      }
      if (node.chest && !(this.slot.currentRun?.openedChests || []).includes(node.chest.id)) {
        prefetchUrls.push(
          node.chest.type === 'guarded_ornate'
            ? 'assets/models/props/prop_chest_ornate.glb'
            : 'assets/models/props/prop_chest_wooden.glb'
        );
      }
      if (node.id === 'NODE_14A' && !this.slot.obeliskUnlocked) {
        prefetchUrls.push('assets/models/props/prop_obelisk.glb');
      }
      const pickups = this.slot.currentRun?.spawnedPickupsByNode?.[node.id] || [];
      for (const p of pickups) {
        if (p.collected) continue;
        prefetchUrls.push(
          p.kind === 'potion'
            ? 'assets/models/props/prop_potion_vial.glb'
            : 'assets/models/props/prop_gold_bag.glb'
        );
      }

      const skyPanoTask = this.renderer?._ensureZonePanoramaLoaded?.(
        this._resolveZoneSkyPanoramaUri(node.id)
      );
      await Promise.all([
        this._prefetchUrlsParallel(prefetchUrls, { managePill: false }),
        skyPanoTask
          ? Promise.race([
              Promise.resolve(skyPanoTask).catch(() => null),
              new Promise((r) => {
                const t = setTimeout(r, 350);
                t?.unref?.();
              }),
            ])
          : null,
      ]);
      if (this._enterNodeSeq !== navSeq) return;
      this._driveLoadingScreen(true, {
        title: loadTitle,
        subtitle: 'ASSEMBLING 3D ACTORS & EQUIPMENT',
        progressPct: 45,
      });

      this._prewarmedPrologueTitan = null;
      this._syncWeaponTrailElement(null);
      this.renderer.clearScene();
      this._applyBossEnrageAura(0.0, null);
      this.renderer.setZoneByNode(node.id);
      this._syncBloodlineAtmosphere(node.id);
      this._exploreFootstepAccumSec = 0;
      this._exploreFootstepIndex = 0;
      this.sceneActors.worldProps = [];

      const arenaAsset = await this._safeLoadGLB(node.modelPath);
      this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);

      const playerPos = node.encounter?.playerCombatPos || [0, 0, 1.8];
      const titanPos = node.encounter?.titanSpawnPos || [0, 0, -2.2];
      this.currentEncounterSpec = nextEncounterSpec;

      if (willPlayPrologueIntro) {
        const introSirisPos = [-0.30, 0, 0.40];
        const introRaidriarPos = [0.30, 0, -0.75];
        await this.spawnEquippedKnight(introSirisPos, PROLOGUE_LOADOUT, introRaidriarPos);
        if (this.sceneActors.siris) {
          this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
        }
        await this.spawnTitanActor('titan_07', introRaidriarPos, 0, introSirisPos);
        const prewarmedDarkKnight = await this._spawnAdditionalTitanInstance(
          nextEncounterSpec.titanId,
          titanPos,
          0,
          playerPos
        );
        prewarmedDarkKnight.visible = false;
        if (prewarmedDarkKnight._threeRoot) {
          prewarmedDarkKnight._threeRoot.visible = false;
        }
        this._prewarmedPrologueTitan = prewarmedDarkKnight;
        await this._spawnNodeWorldProps(node);
      } else {
        await this.spawnEquippedKnight(
          playerPos,
          node.id === 'NODE_00' ? PROLOGUE_LOADOUT : null,
          titanPos
        );
        if (this.currentEncounterSpec) {
          await this.spawnTitanActor(this.currentEncounterSpec.titanId, titanPos, 0, playerPos);
        }
        await this._spawnNodeWorldProps(node);
      }

      const spline = node.entrySpline;
      if (spline?.controlPoints?.length) {
        this.renderer.camera.setExplorationSpline(spline.controlPoints, spline.lookAtPoints);
        this.renderer.camera.railProgress = skipWalk ? 1.0 : 0.0;
        this.renderer.camera.isWalkingRail = !skipWalk;
        if (skipWalk) {
          this.renderer.camera.setState(CAMERA_STATES.EXPLORATION_RAIL, { snap: true });
        }
        this.exploreSplineDurationSec = Math.max(0.5, spline.durationSec || 3.5);
      }

      if (autoEngage && this.currentEncounterSpec) {
        this._driveLoadingScreen(true, {
          title: loadTitle,
          subtitle: 'COMPILING COMBAT SHADERS',
          progressPct: 85,
        });
        const hiddenWarmList = this._prewarmedPrologueTitan ? [this._prewarmedPrologueTitan] : [];
        await this._finalizeSceneLoadAndWarmGPUAsync({ includeHiddenActors: hiddenWarmList });
        if (this._enterNodeSeq !== navSeq) return;
        this._driveLoadingScreen(false, { progressPct: 100 });
        await this.engageCurrentEncounter({ skipIntro });
        return;
      }

      this.phase = 'EXPLORATION';
      this._updateExplorationKnightPose();
      this._driveLoadingScreen(true, {
        title: loadTitle,
        subtitle: 'WARMING CHAMBER SHADERS',
        progressPct: 85,
      });
      await this._finalizeSceneLoadAndWarmGPUAsync();
      this._driveLoadingScreen(false, { progressPct: 100 });
      this._syncExplorationHUD();
      if (this.ui) {
        this.ui.showScreen(UI_SCREENS.EXPLORATION, { nodeId: node.id });
      }
    } finally {
      if (this._enterNodeSeq === navSeq) {
        this._transitionLock = false;
        this._setTransitionLoadingPill(false);
        this._driveLoadingScreen(false, { progressPct: 100 });
      }
    }
  }

  async _spawnNodeWorldProps(node) {
    this.sceneActors.worldProps = [];

    if (node.chest && !(this.slot.currentRun?.openedChests || []).includes(node.chest.id)) {
      const chestPath = node.chest.type === 'guarded_ornate'
        ? 'assets/models/props/prop_chest_ornate.glb'
        : 'assets/models/props/prop_chest_wooden.glb';
      const asset = await this._safeLoadGLB(chestPath);
      const inst = this.renderer.spawnInstance(asset);
      inst.setTransform(node.chest.position);
      this.sceneActors.worldProps.push({
        id: node.chest.id,
        kind: 'chest',
        label: node.chest.type === 'guarded_ornate' ? 'ORNATE CHEST' : 'WOODEN CHEST',
        position: node.chest.position,
        radius: 0.95,
        instance: inst,
      });
    }

    if (node.id === 'NODE_14A' && !this.slot.obeliskUnlocked) {
      const obPos = node.obelisk?.position || [0, 0.8, -1.5];
      const asset = await this._safeLoadGLB('assets/models/props/prop_obelisk.glb');
      const inst = this.renderer.spawnInstance(asset);
      inst.setTransform(obPos);
      this.sceneActors.worldProps.push({
        id: 'obelisk_14a',
        kind: 'obelisk',
        label: 'ANCIENT OBELISK',
        position: obPos,
        radius: 1.15,
        instance: inst,
      });
    }

    const pickups = this.slot.currentRun?.spawnedPickupsByNode?.[node.id] || [];
    for (const p of pickups) {
      if (p.collected) continue;
      const propPath = p.kind === 'potion'
        ? 'assets/models/props/prop_potion_vial.glb'
        : 'assets/models/props/prop_gold_bag.glb';
      const asset = await this._safeLoadGLB(propPath);
      const inst = this.renderer.spawnInstance(asset);
      inst.setTransform(p.position);
      this.sceneActors.worldProps.push({
        id: p.anchorId,
        kind: p.kind === 'potion' ? 'potion' : 'gold',
        label: p.kind === 'potion' ? 'HEALTH VIAL' : `GOLD (+${p.goldAmount}G)`,
        position: p.position,
        radius: 0.75,
        instance: inst,
      });
    }
  }

  panExplorationCamera(deltaYawDeg = 0, deltaPitchDeg = 0) {
    const node = CASTLE_NODES[this.slot.currentNodeId] || CASTLE_NODES.NODE_01;
    const isWalking = Boolean(this.renderer.camera.isWalkingRail);
    if (isWalking && (Math.abs(deltaYawDeg) > 0.01 || Math.abs(deltaPitchDeg) > 0.01)) {
      this._explorePanPauseRemainingSec = 0.35;
    }
    const rawMaxYaw = isWalking
      ? (node.panLimits?.walkYawDeg ?? 65)
      : (node.panLimits?.idleYawDeg ?? 65);
    const maxYaw = Math.max(65, rawMaxYaw);
    const minPitch = Math.min(
      -22,
      isWalking ? -(node.panLimits?.walkPitchDeg ?? 22) : (node.panLimits?.idlePitchDownDeg ?? -22)
    );
    const maxPitch = Math.max(
      24,
      isWalking ? (node.panLimits?.walkPitchDeg ?? 24) : (node.panLimits?.idlePitchUpDeg ?? 24)
    );
    const cam = this.renderer.camera;
    cam.panYawDeg = Math.max(-maxYaw, Math.min(maxYaw, cam.panYawDeg + deltaYawDeg));
    cam.panPitchDeg = Math.max(minPitch, Math.min(maxPitch, cam.panPitchDeg + deltaPitchDeg));
    this._syncExplorationHUD();
  }

  tryPickWorldProp3D(screenX, screenY, viewportW = this._viewportWidth(), viewportH = this._viewportHeight()) {
    if (this.phase !== 'EXPLORATION') return null;
    const { origin, dir } = this.renderer.camera.pickRay(screenX, screenY, viewportW, viewportH);
    const pad = 0.18;

    let bestHit = null;
    let bestT = Infinity;
    for (const prop of this.sceneActors.worldProps) {
      let boxMin;
      let boxMax;
      const liveBounds = prop.instance?.computeWorldMeshAABB?.();
      if (liveBounds?.min && liveBounds?.max) {
        boxMin = [liveBounds.min[0] - pad, liveBounds.min[1] - pad, liveBounds.min[2] - pad];
        boxMax = [liveBounds.max[0] + pad, liveBounds.max[1] + pad, liveBounds.max[2] + pad];
      } else {
        const r = (prop.radius || 0.75) + pad;
        const h = prop.kind === 'obelisk' ? 2.1 : prop.kind === 'chest' ? 1.05 : 0.75;
        boxMin = [prop.position[0] - r, prop.position[1] - pad, prop.position[2] - r];
        boxMax = [prop.position[0] + r, prop.position[1] + h + pad, prop.position[2] + r];
      }
      const t = intersectRayAABB(origin, dir, boxMin, boxMax);
      if (t >= 0 && t < bestT) {
        bestT = t;
        bestHit = prop;
      }
    }
    if (bestHit) {
      return this.handleCollectWorldLoot(bestHit.id, bestHit.kind);
    }
    return null;
  }

  handleCollectWorldLoot(lootId, kind) {
    const nodeId = this.slot.currentNodeId;
    const ench = this._getWorldEnchantmentTiers();
    const propObj = this.sceneActors.worldProps.find((p) => p.id === lootId);
    const propPos = propObj?.position ? [...propObj.position] : [0, 0.25, -2.0];

    if (kind === 'chest') {
      const unownedCandidates = ALL_ITEMS
        .filter((it) => !this.slot.itemProgress[it.id]?.owned && it.price > 0 && it.price <= 85000)
        .map((it) => it.id);
      const res = openCastleChest(this.slot, nodeId, {
        goldPlusTier: ench.goldPlusTier,
        itemDropTier: ench.itemDropTier,
        unownedCandidateItemIds: unownedCandidates,
        rng: this.rng,
      });
      if (res.opened) {
        this.renderer?.vfx?.spawnLootFountain?.(propPos, 'chest');
        this._removeWorldProp(lootId);
        this._persist();
        this._syncExplorationHUD();
      }
      return res;
    }

    if (kind === 'obelisk') {
      const res = activateObeliskInDungeon(this.slot);
      if (res.unlocked) {
        this.renderer?.vfx?.spawnLootFountain?.([propPos[0], propPos[1] + 0.85, propPos[2]], 'key');
        this._removeWorldProp(lootId);
        this._notifyAchievements(res.unlockedAchievements);
        this._persist();
        if (res.cutscene) {
          this.playCutscene(res.cutscene, () => {
            this.phase = 'EXPLORATION';
            this._updateExplorationKnightPose();
            this._syncExplorationHUD();
            this.ui?.showScreen(UI_SCREENS.EXPLORATION, { nodeId });
          });
        } else {
          this._syncExplorationHUD();
        }
      }
      return res;
    }

    const res = collectWorldPickup(this.slot, nodeId, lootId);
    if (res.collected) {
      const fountainKind =
        kind === 'potion' ? 'potion' : kind === 'key' ? 'key' : 'gold';
      this.renderer?.vfx?.spawnLootFountain?.(propPos, fountainKind);
      this._removeWorldProp(lootId);
      this._persist();
      this._syncExplorationHUD();
    }
    return res;
  }

  _removeWorldProp(propId) {
    const idx = this.sceneActors.worldProps.findIndex((p) => p.id === propId);
    if (idx >= 0) {
      const [removed] = this.sceneActors.worldProps.splice(idx, 1);
      if (removed.instance) this.renderer.removeInstance(removed.instance);
    }
  }

  _syncExplorationHUD() {
    if (!this.ui) return;
    const node = CASTLE_NODES[this.slot.currentNodeId] || CASTLE_NODES.NODE_01;
    const W = this._viewportWidth();
    const H = this._viewportHeight();
    const isEncounterAlive = Boolean(this.currentEncounterSpec);

    const projectNorm = (pos, fallbackX = 0.5, fallbackY = 0.5) => {
      const pr = this.renderer.camera.projectToViewport(pos, W, H);
      const isInFront = Number.isFinite(pr.ndcZ) ? (pr.ndcZ >= -1.0 && pr.ndcZ <= 1.0) : Boolean(pr.visible);
      if (!isInFront) return { x: fallbackX, y: fallbackY, visible: false, inFront: false };
      return {
        x: Math.max(0.08, Math.min(0.92, pr.x / Math.max(1, W))),
        y: Math.max(0.12, Math.min(0.88, pr.y / Math.max(1, H))),
        visible: Boolean(pr.visible),
        inFront: true,
      };
    };

    const availLinks = getAvailableOutgoingLinks(node.id, {
      bloodline: this.slot.bloodline,
      ngPlusCycle: this.slot.ngPlusCycle,
      visitedNodes: this.slot.currentRun?.visitedNodes,
      obeliskUnlocked: this.slot.obeliskUnlocked,
      soulCellsCleared: this.slot.soulCellsCleared,
    }).filter((lk) => !isEncounterAlive || lk.targetNodeId === 'NODE_03B');

    const pathTargets = availLinks.map((lk, idx) => {
      const p = projectNorm(lk.worldAnchor || [0, 1.4, -6], 0.35 + idx * 0.3, 0.52);
      return {
        id: lk.targetNodeId,
        label: lk.label,
        screenX: p.x,
        screenY: p.y,
        inFront: p.inFront,
      };
    });

    const lootTargets = this.sceneActors.worldProps
      .filter((prop) => {
        if (prop.kind === 'chest' && node.chest?.type === 'guarded_ornate' && isEncounterAlive) {
          return false;
        }
        return true;
      })
      .map((prop, idx) => {
        const p = projectNorm(
          [prop.position[0], prop.position[1] + 0.4, prop.position[2]],
          0.22 + idx * 0.18,
          0.74
        );
        return {
          id: prop.id,
          kind: prop.kind,
          label: prop.label,
          screenX: p.x,
          screenY: p.y,
          inFront: p.inFront,
        };
      });

    let titanPreview = null;
    if (this.currentEncounterSpec) {
      const dbTitan = getTitanById(this.currentEncounterSpec.titanId) || getTitanById('titan_09');
      const tSpawn = node.encounter?.titanSpawnPos || [0, 0, -2.2];
      const tp = projectNorm([tSpawn[0], tSpawn[1] + 1.35, tSpawn[2]], 0.50, 0.48);
      titanPreview = {
        id: this.currentEncounterSpec.titanId,
        name: dbTitan?.name || 'Titan',
        level: Math.max(1, Number(this.currentEncounterSpec.level) || 1),
        hp: this.currentEncounterSpec.maxHP,
        attackElement: dbTitan?.combatProfile?.innateElements?.[0] || 'Physical',
        resistances: dbTitan?.combatProfile?.innateResistances || [],
        immunities: this.currentEncounterSpec.magicAndElementalImmune
          ? ['ALL MAGIC & ELEMENTS']
          : (dbTitan?.combatProfile?.innateImmunities || []),
        screenX: tp.x,
        screenY: tp.y,
        inFront: tp.inFront,
      };
    }

    const totalPotions = (this.slot.potions?.full || 0) + (this.slot.potions?.small || 0);
    const cam = this.renderer?.camera;
    const hudWalkingRail = Boolean(
      cam?.isWalkingRail && (this._rafId !== null || (cam.railProgress > 0 && cam.railProgress < 1.0))
    );
    this.ui.explorationHUD.update({
      nodeId: node.id,
      nodeName: node.name,
      gold: this.slot.gold,
      level: this.slot.level,
      unspentStatPoints: this.slot.unspentSkillPoints,
      potions: totalPotions,
      ownsInfinityBlade: Boolean(this.slot.itemProgress?.wpn_43?.owned),
      isWalkingRail: hudWalkingRail,
      pathTargets,
      lootTargets,
      titanPreview,
    });
  }

  async engageCurrentEncounter({ skipIntro = false, preserveAllState = false } = {}) {
    if (!this.currentEncounterSpec) return null;
    const nodeId = this.slot.currentNodeId;
    const encSpec = this.currentEncounterSpec;

    if (!skipIntro && nodeId === 'NODE_00' && !encSpec._prologueIntroPlayed) {
      encSpec._prologueIntroPlayed = true;
      const introSirisPos = [-0.30, 0, 0.40];
      const introRaidriarPos = [0.30, 0, -0.75];

      if (!this._prewarmedPrologueTitan) {
        this._driveLoadingScreen(true, {
          title: 'THRONE OF THE GOD KING — PREPARING DUEL',
          subtitle: 'STAGING PROLOGUE ENCOUNTER',
          progressPct: 45,
        });
        try {
          if (this.sceneActors.titan) {
            const existingDarkKnight = this.sceneActors.titan;
            existingDarkKnight.visible = false;
            if (existingDarkKnight._threeRoot) {
              existingDarkKnight._threeRoot.visible = false;
            }
            this._prewarmedPrologueTitan = existingDarkKnight;
            this.sceneActors.titan = null;
          }
          if (this.sceneActors.siris) {
            this.sceneActors.siris.visible = true;
            this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
            const sYaw = computeYawFacing(introSirisPos, introRaidriarPos);
            this.sceneActors.siris.setTransform(
              introSirisPos,
              Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw),
              1.0
            );
          } else {
            await this.spawnEquippedKnight(introSirisPos, PROLOGUE_LOADOUT, introRaidriarPos);
          }
          await this.spawnTitanActor('titan_07', introRaidriarPos, 0, introSirisPos);
          this._driveLoadingScreen(true, {
            title: 'THRONE OF THE GOD KING — PREPARING DUEL',
            subtitle: 'COMPILING COMBAT SHADERS',
            progressPct: 85,
          });
          const hiddenWarm = this._prewarmedPrologueTitan ? [this._prewarmedPrologueTitan] : [];
          await this._finalizeSceneLoadAndWarmGPUAsync({ includeHiddenActors: hiddenWarm });
        } finally {
          this._driveLoadingScreen(false, { progressPct: 100 });
        }
      }

      playBestClip(this.sceneActors.siris, ['Intro_Taunt', 'Idle_Combat'], { loop: false });
      playBestClip(this.sceneActors.titan, resolveBossIntroTauntCandidates('titan_07'), { loop: true });

      this.playCutscene(
        CUTSCENES.SCENE_01_PROLOGUE_INTRO,
        async () => {
          const pPos = CASTLE_NODES.NODE_00.encounter.playerCombatPos;
          const tPos = CASTLE_NODES.NODE_00.encounter.titanSpawnPos;
          const oldRaidriar = this.sceneActors.titan;
          const prewarmedDarkKnight = this._prewarmedPrologueTitan;
          this._prewarmedPrologueTitan = null;

          if (oldRaidriar && oldRaidriar !== prewarmedDarkKnight) {
            this.renderer.removeInstance(oldRaidriar);
            this.sceneActors.titan = null;
          }

          if (this.sceneActors.siris) {
            this.sceneActors.siris.visible = true;
            this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
            const sYaw = computeYawFacing(pPos, tPos);
            this.sceneActors.siris.setTransform(
              pPos,
              Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw),
              1.0
            );
          } else {
            await this.spawnEquippedKnight(pPos, PROLOGUE_LOADOUT, tPos);
          }

          if (prewarmedDarkKnight && this.renderer?.instances?.has?.(prewarmedDarkKnight)) {
            this.sceneActors.titan = prewarmedDarkKnight;
            prewarmedDarkKnight.visible = true;
            if (prewarmedDarkKnight._threeRoot) {
              prewarmedDarkKnight._threeRoot.visible = true;
            }
            const tYaw = computeYawFacing(tPos, pPos);
            prewarmedDarkKnight.setTransform(
              tPos,
              Quat.setAxisAngle(Quat.create(), [0, 1, 0], tYaw),
              1.0
            );
            playBestClip(prewarmedDarkKnight, ['Idle_Combat']);
          } else {
            await this.spawnTitanActor('titan_17', tPos, 0, pPos);
          }

          this.renderer?.evictUnusedAssets?.();
          await this.engageCurrentEncounter({ skipIntro: true, preserveAllState });
        },
        {
          eye: [0.22, 1.50, 1.58],
          target: [0.0, 1.46, -0.32],
          fov: 36.0,
        }
      );
      return null;
    }
    if (!skipIntro && encSpec.preFightCutscene && !encSpec._cutscenePlayed) {
      encSpec._cutscenePlayed = true;
      this.playCutscene(encSpec.preFightCutscene, () => {
        this.engageCurrentEncounter({ skipIntro: true, preserveAllState });
      });
      return null;
    }
    if (!skipIntro && nodeId === 'NODE_17' && !encSpec._cutscenePlayed) {
      encSpec._cutscenePlayed = true;
      this.playCutscene(CUTSCENES.SCENE_07D_EALOSEUM, () => {
        this.engageCurrentEncounter({ skipIntro: true, preserveAllState });
      });
      return null;
    }

    const isPrologue = nodeId === 'NODE_00';
    const equippedMap = isPrologue ? PROLOGUE_LOADOUT : this.slot.equipped;
    const tempStateForTotals = isPrologue
      ? { ...this.slot, equipped: { ...PROLOGUE_LOADOUT } }
      : this.slot;
    const totals = computePlayerTotals(tempStateForTotals);

    if (!preserveAllState) {
      restoreShieldBetweenBattles(this.slot);
    }

    const wpnSpec = totals.resolvedGear.weapon || ITEMS_BY_ID.wpn_01;
    this._syncWeaponTrailElement(equippedMap?.weapon ? wpnSpec : null);
    const ringSpec =
      totals.resolvedGear.ring ||
      (this.mpMatch && this.mpMatch.playerRole === 'titan' ? ITEMS_BY_ID.rng_05 : null);
    const normalizedRingSpells = Array.isArray(ringSpec?.spells)
      ? ringSpec.spells
          .map((s) => {
            const id = String(s.spellId || s.spell || s.id || '').toLowerCase();
            return id ? { id, tier: Number(s.tier ?? s.level ?? 1) } : null;
          })
          .filter(Boolean)
      : [];
    const ringControllerSpec = ringSpec && normalizedRingSpells.length > 0
      ? {
          id: ringSpec.id,
          name: ringSpec.name,
          baseCooldownSec: ringSpec.baseCooldownSec,
          spells: normalizedRingSpells,
        }
      : null;

    const dbTitan = getTitanById(encSpec.titanId) || getTitanById('titan_09');
    const rigClass = dbTitan?.rigClass || 'RIG_A_KNIGHT';
    const rawChainIds = [
      ...(dbTitan?.combatProfile?.normalChains || ['A1']),
      ...(dbTitan?.combatProfile?.furyChains || []),
      ...(rigClass === 'RIG_D_GIANT' && encSpec.titanId !== 'titan_25' ? ['D1', 'D2', 'D3'] : []),
    ];
    const chainIds = [...new Set(rawChainIds)];
    const resolvedChains = chainIds
      .map((cid) => ATTACK_CHAINS[cid])
      .filter(Boolean);

    const elemType = encSpec.darkElementRatio
      ? 'dark'
      : (dbTitan?.combatProfile?.innateElements?.[0] || null);
    const elemDmg = encSpec.darkElementRatio
      ? Math.round(encSpec.slashDamage * encSpec.darkElementRatio)
      : Math.round(encSpec.slashDamage * 0.30 * (elemType ? 1 : 0));

    const standoff = resolveCombatStandoffPositions(nodeId, rigClass);
    const playerCombatPos = standoff.playerPos;
    const titanSpawnPos = standoff.titanPos;
    Vec3.copy(this.combatPlayerAnchor, playerCombatPos);
    Vec3.copy(this.combatTitanAnchor, titanSpawnPos);
    this.playerLateralSpring.snap(0);
    this.playerLungeSpring.snap(0);
    this.playerLungeHoldSec = 0;
    this.titanLungeSpring.snap(0);

    this._pendingVictoryModal = null;
    if (this._pendingGearTransfer?.mode === 'SHEATHE') {
      this._flushPendingGearTransfer({ immediate: true });
    }
    const wasGearStowedOnEngage = Boolean(this.sceneActors.siris?._gearStowedOnBack);
    const isTitanRole = Boolean(this.mpMatch && this.mpMatch.playerRole === 'titan');
    const shouldPlayUnsheathe = !skipIntro && wasGearStowedOnEngage && !isTitanRole;

    if (this.sceneActors.siris) {
      this.sceneActors.siris.visible = true;
      this.sceneActors.siris._inStorePortraitStage = false;
      this.sceneActors.siris.desiredIdleClip = 'Idle_Combat';
      if (!shouldPlayUnsheathe) {
        this._pendingGearTransfer = null;
        this._setKnightGearStowedOnBack(this.sceneActors.siris, false, { smoothTransferSec: 0 });
      }
      const sirisYaw = computeYawFacing(playerCombatPos, titanSpawnPos);
      const sirisRot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], sirisYaw);
      this.sceneActors.siris.setTransform(playerCombatPos, sirisRot, 1.0);
    }
    if (this.sceneActors.titan) {
      this.sceneActors.titan.visible = true;
      this.sceneActors.titan.desiredIdleClip = 'Idle_Combat';
      const titanYaw = computeYawFacing(titanSpawnPos, playerCombatPos);
      const titanRot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], titanYaw);
      this.sceneActors.titan.setTransform(titanSpawnPos, titanRot, 1.0);
    }

    this.renderer.camera.setCombatAnchors(playerCombatPos, titanSpawnPos, {
      rigClass,
      titanScale: isTitanRole ? (dbTitan?.scale || 1.35) : (dbTitan?.scale ?? 1.0),
      isTitanPvp: isTitanRole,
    });

    const prevFSM = this.combatFSM;
    this._lastDuelPerformanceReport = null;
    this.combatFSM = new CombatFSM({
      rng: this.rng,
      strictOpposingParryOnly: this.settings.allowColinearParry === true ? false : true,
      mode: this.survivorSession ? 'SURVIVAL' : (this.mpMatch ? 'ARENA_PVP' : 'CAMPAIGN'),
      bloodlineIndex: this.slot.bloodline || 1,
      survivorWave: this.survivorSession?.wave ?? 0,
      initialSuperMeter: isPrologue ? 0 : (this.slot.superMeter ?? 0),
      inputController: this.combatInput,
      onEvent: (evt) => this._onCombatEvent(evt, dbTitan),
      playerSpec: {
        maxHP: isPrologue ? 600 : totals.maxHP,
        currentHP: preserveAllState && prevFSM
          ? prevFSM.player.hp
          : (isPrologue ? 600 : (this.survivorSession ? this.survivorSession.persistentHP : this.slot.currentHP)),
        totalAttackStat: totals.rawPhysicalDamage,
        weapon: {
          id: wpnSpec.id,
          name: wpnSpec.name,
          element: wpnSpec.element?.type || null,
          elementBonus: wpnSpec.element?.amount || 0,
          audioProfile: wpnSpec.audioProfile,
          visualRecipe: wpnSpec.visualRecipe,
        },
        totalShieldStat: totals.maxShieldHP,
        shieldResistances: totals.shieldResistances,
        hasBluntShieldMod: totals.resolvedGear.shield?.id === 'shd_02',
        totalMagicStat: totals.totalStats.magic,
        ring: ringControllerSpec,
        xpGearMultiplier: totals.enchantments.xpGlobalMultiplier,
        goldPlusBonus: totals.enchantments.goldBonus,
        equippedItems: EQUIP_SLOTS
          .filter((sl) => Boolean(equippedMap[sl]))
          .map((sl) => {
            const id = equippedMap[sl];
            const rec = this.slot.itemProgress[id] || { xp: 0, masteredCycle: -1 };
            const targetXP = getItemMasteryTargetXP(id, this.slot.ngPlusCycle);
            return {
              slot: sl,
              id,
              name: ITEMS_BY_ID[id]?.name || id,
              masteryXP: isItemMasteredInCycle(this.slot, id) ? targetXP : rec.xp,
              masteryTargetXP: targetXP,
              xpGainMultiplier: totals.enchantments.slotXpGainMultipliers[sl] ?? 1.0,
            };
          }),
      },
      titanSpec: {
        id: encSpec.titanId,
        name: dbTitan?.name || 'Titan',
        level: encSpec.level,
        rig: rigClass,
        maxHP: encSpec.maxHP,
        slashDamage: encSpec.slashDamage,
        elementalType: elemType,
        elementalDamage: elemDmg,
        immunities: dbTitan?.combatProfile?.innateImmunities || [],
        resistances: dbTitan?.combatProfile?.innateResistances || [],
        weaknesses: dbTitan?.combatProfile?.vulnerableElements || [],
        weaknessMultipliers: encSpec.titanId === 'titan_25' ? { fire: 1.5 } : null,
        isRaidriar: encSpec.titanId === 'titan_07',
        isFirstRaidriarKillRun: Boolean(encSpec.midFightJoinPromptAtHPFraction),
        immuneToAllElements: Boolean(encSpec.magicAndElementalImmune),
        isArcharin: encSpec.titanId === 'titan_08',
        parriesRequiredToBreak: dbTitan?.combatProfile?.baseParriesToBreak ?? 2,
        undisarmable: encSpec.titanId === 'titan_25',
        speedScalar: encSpec.animRate ?? 1.0,
        chains: resolvedChains.length > 0 ? resolvedChains : null,
      },
    });

    if (preserveAllState && prevFSM) {
      this.combatFSM.player.hp = prevFSM.player.hp;
      this.combatFSM.player.shieldHP = prevFSM.player.shieldHP;
      this.combatFSM.player.shieldBroken = prevFSM.player.shieldBroken;
      this.combatFSM.magicController.cooldownRemainingSec =
        prevFSM.magicController.cooldownRemainingSec;
    }

    this.combatInput.drainIntents();
    this.combatInput.stabTestCallback = (x, yUp, bullseyeOnly) =>
      this.combatFSM?.stabManager.hitTest(x, yUp, bullseyeOnly) ?? false;

    this.combatPaused = false;
    this.combatFSM.engageCombat(skipIntro);
    if (this.sceneActors.siris) {
      if (shouldPlayUnsheathe) {
        this.sceneActors.siris.desiredIdleClip = 'Idle_Combat';
        playBestClip(this.sceneActors.siris, ['Draw_Unsheathe', 'Intro_Taunt', 'Idle_Combat'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.08,
        });
        this._pendingGearTransfer = { mode: 'UNSHEATHE', remainSec: 0.34 };
      } else {
        playBestClip(this.sceneActors.siris, ['Idle_Combat'], {
          loop: true,
          speed: 1.0,
          restart: false,
        });
      }
    }
    if (this.sceneActors.titan) {
      const introCandidates = resolveBossIntroTauntCandidates(encSpec.titanId);
      const hasBespokeBossIntro = Boolean(BOSS_INTRO_TAUNT_BY_TITAN_ID[encSpec.titanId]);
      if (!skipIntro || hasBespokeBossIntro) {
        this.sceneActors.titan.desiredIdleClip = 'Idle_Combat';
        playBestClip(this.sceneActors.titan, introCandidates, {
          loop: false,
          speed: 1.0,
          restart: true,
        });
        this._lastBossIntroTaunt = {
          titanId: encSpec.titanId,
          candidates: [...introCandidates],
          playedClip: this.sceneActors.titan.activeAnim?.name || null,
          hasBespokeBossIntro,
        };
      } else {
        playBestClip(this.sceneActors.titan, ['Idle_Combat'], {
          loop: true,
          speed: 1.0,
          restart: false,
        });
      }
    }
    this.renderer.camera.setState(
      isTitanRole
        ? (CAMERA_STATES.TITAN_PVP_STANDOFF || CAMERA_STATES.NEUTRAL_STANDOFF)
        : (skipIntro ? CAMERA_STATES.NEUTRAL_STANDOFF : CAMERA_STATES.ENGAGE_INTRO),
      { snap: skipIntro || isTitanRole }
    );
    this.renderer.camera.update(0.001);

    if (this.mpMatch && this.mpMatch.playerRole === 'titan') {
      this.phase = 'ARENA_PVP';
      const activePvpSpec = this.mpMatch.getActivePlayableTitanSpec();
      this.arenaTitanCtrl = new ArenaTitanController(activePvpSpec?.tier || this.mpMatch.selectedTitanTier, this.rng);
      if (activePvpSpec) {
        this.arenaTitanCtrl.tierSpec = Object.freeze({
          tier: activePvpSpec.tier ?? 1,
          id: activePvpSpec.titanId || encSpec.titanId,
          name: activePvpSpec.name || dbTitan?.name || 'Titan',
          rig: dbTitan?.rigClass || activePvpSpec.rig || 'RIG_A_KNIGHT',
          attackBonus: activePvpSpec.attackBonus ?? 25,
          chopElement: activePvpSpec.chopElement || null,
          chopElemBonus: activePvpSpec.chopElemBonus || 0,
          unblockableFinisher: Boolean(activePvpSpec.unblockableFinisher),
          maxPips: activePvpSpec.maxChainDots || 3,
          speedScalar: activePvpSpec.speedScalar || 1.0,
        });
        this.arenaTitanCtrl.resetRound();
      }
      this.combatFSM.mode = 'ARENA_PVP';
      this.combatFSM.arenaTitanController = this.arenaTitanCtrl;
      this.ui?.showScreen(UI_SCREENS.ARENA_PVP, {
        subMode: 'TITAN_COMBAT',
        titanId: encSpec.titanId,
      });
      this._syncArenaTitanHUD();
    } else {
      this.phase = 'COMBAT';
      this._syncCombatHUD();
      this.ui?.showScreen(UI_SCREENS.COMBAT, {
        nodeId,
        titanId: encSpec.titanId,
        rigClass,
      });
    }

    const initShieldRatio =
      this.combatFSM.player.shieldBroken || this.combatFSM.player.maxShieldHP <= 0
        ? 0.0
        : clamp(this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP, 0.0, 1.0);
    this._lastShieldDamageRatio = initShieldRatio;
    this.renderer?.setShieldDamageRatio?.('siris', initShieldRatio);

    return this.combatFSM;
  }

  _getActorHurtboxAABB(actor, fallbackPos, scaleHint = 1.0) {
    const live = actor?.computeWorldHurtboxBounds?.();
    if (live?.min && live?.max) {
      return live;
    }
    const pos = actor?.position || fallbackPos || [0, 0, 0];
    const hw = 0.36 * scaleHint;
    const h = 1.82 * scaleHint;
    return {
      min: [pos[0] - hw, pos[1] + 0.12, pos[2] - hw],
      max: [pos[0] + hw, pos[1] + h, pos[2] + hw],
      center: [pos[0], pos[1] + h * 0.52, pos[2]],
      radius: hw * 1.4,
    };
  }

  _compute3DContactPoint(mode = 'player_to_titan', dbTitan = null) {
    const siris = this.sceneActors.siris;
    const titan = this.sceneActors.titan;
    if (mode === 'titan_to_player' && titan) {
      const defBox = this._getActorHurtboxAABB(siris, this.combatPlayerAnchor, 1.0);
      const [bBase, bTip] = titan.getWeaponBladeSegmentWorld(1.35);
      return clampBladeSegmentToHurtbox(bBase, bTip, defBox.min, defBox.max);
    }
    if (siris) {
      const wpnSpec = ITEMS_BY_ID[this.slot.equipped?.weapon || 'wpn_01'];
      const bladeLen = wpnSpec?.visualRecipe?.length ?? 1.15;
      const [bBase, bTip] = siris.getWeaponBladeSegmentWorld(bladeLen);
      const tid = dbTitan?.id || this.combatFSM?.titan?.id || this.currentEncounterSpec?.titanId || null;
      const tScale = dbTitan?.scale ?? (tid ? getTitanById(tid)?.scale : 1.0) ?? 1.0;
      const defBox = this._getActorHurtboxAABB(titan, this.combatTitanAnchor, tScale);
      return clampBladeSegmentToHurtbox(bBase, bTip, defBox.min, defBox.max);
    }
    const mid = Vec3.lerp(
      Vec3.create(),
      this.renderer.camera.playerRoot,
      this.renderer.camera.titanRoot,
      0.55
    );
    mid[1] += 1.25;
    return mid;
  }

  _seekActorClipTime(inst, targetTimeSec) {
    if (!inst || !inst.activeAnim) return 0;
    const dur = Math.max(0.05, inst.activeAnim.duration || 0.60);
    const t = clamp(targetTimeSec, 0.0, Math.max(0.0, dur - 0.02));
    inst.animTime = t;
    inst._blendDuration = 0;
    inst._blendFromTranslations = null;
    inst._blendFromRotations = null;
    inst._oneShotCompletedPendingIdle = false;
    inst._sampleAnimation?.(inst.activeAnim, t);
    inst.updateMatrices?.();

    if (inst._threeActiveAction) {
      inst._threeActiveAction.time = t;
      inst._threeMixer?.update?.(0);
      if (inst._threeRoot) {
        inst._threeRoot.position.set(inst.position[0], inst.position[1], inst.position[2]);
        inst._threeRoot.quaternion.set(inst.rotation[0], inst.rotation[1], inst.rotation[2], inst.rotation[3]);
        inst._threeRoot.scale.set(inst.scale[0], inst.scale[1], inst.scale[2]);
        inst._threeRoot.updateMatrixWorld?.(true);
        if (typeof this.renderer?._syncThreeAttachmentForInstance === 'function') {
          for (const att of inst.attachments.values()) {
            this.renderer._syncThreeAttachmentForInstance(inst, inst._threeRoot, att);
          }
        }
      }
    }
    return t;
  }

  _syncPlayerStrikeApexAndContact({
    clips,
    speed = 1.20,
    lungeTargetM = 0.32,
    lungeHoldSec = 0.26,
    visualHitstopSec = 0.028,
    wpnSpec = null,
    wpnWeight = null,
    dbTitan = null,
    useAltApex = false,
  } = {}) {
    const siris = this.sceneActors.siris;
    this.playerBlockSkidHoldSec = 0;
    this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, lungeHoldSec);
    this.playerLungePeakM = lungeTargetM;
    this.playerLungeSpring.target = lungeTargetM;
    this.playerLungeSpring.value = Math.max(this.playerLungeSpring.value, lungeTargetM * 0.88);

    const cam = this.renderer?.camera;
    if (siris && cam) {
      const pFwd = cam.playerForward || [0, 0, -1];
      const pRight = cam.playerRight || [1, 0, 0];
      const latOffset = this.playerLateralSpring?.value || 0;
      const pLunge = this.playerLungeSpring.value;
      const sp = [
        this.combatPlayerAnchor[0] + pRight[0] * latOffset + pFwd[0] * pLunge,
        this.combatPlayerAnchor[1],
        this.combatPlayerAnchor[2] + pRight[2] * latOffset + pFwd[2] * pLunge,
      ];
      const sYaw = computeYawFacing(this.combatPlayerAnchor, this.combatTitanAnchor);
      siris.setTransform(sp, Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw), 1.0);
    }

    playBestClip(siris, clips, { loop: false, speed, restart: true, crossFade: 0.04 });

    let apexFrac = 0.40;
    let animTimeSec = 0;
    let bladeTipWorld = null;
    if (siris?.activeAnim) {
      const spec = resolveStrikeApexSpec(siris.activeAnim.name);
      apexFrac = useAltApex && spec.altApexFrac ? spec.altApexFrac : spec.apexFrac;
      const leadFrac = clamp(
        useAltApex && spec.altApexFrac ? spec.altApexFrac - 0.14 : spec.leadFrac,
        0.0,
        Math.max(0.0, apexFrac - 0.04)
      );
      const dur = Math.max(0.10, siris.activeAnim.duration || 0.60);
      const bladeLen = wpnSpec?.visualRecipe?.length ?? 1.15;
      const spanScale = wpnWeight?.ribbonSpanScale ?? 1.05;
      const paletteKey = resolveTrailPaletteKey(wpnSpec);
      const nowSec = this.renderer?.elapsedTime ?? 0;

      const sweepSamples = 4;
      for (let s = 0; s <= sweepSamples; s += 1) {
        const u = s / sweepSamples;
        const frac = leadFrac + (apexFrac - leadFrac) * u;
        animTimeSec = this._seekActorClipTime(siris, dur * frac);
        const [rawBase, rawTip] = siris.getWeaponBladeSegmentWorld(bladeLen);
        if (s === sweepSamples) {
          bladeTipWorld = [rawTip[0], rawTip[1], rawTip[2]];
        }
        if (this.renderer?.vfx?.pushBladeSample) {
          const [scaledBase, scaledTip] = computeScaledRibbonSegment(rawBase, rawTip, spanScale);
          const sampleTime = nowSec - (1.0 - u) * 0.075;
          this.renderer.vfx.pushBladeSample('player_sword', scaledBase, scaledTip, sampleTime, paletteKey);
        }
      }
    }

    if (visualHitstopSec > 0) {
      this.hitstopTimerSec = Math.max(this.hitstopTimerSec, visualHitstopSec);
      if (this.renderer?.camera) {
        this.renderer.camera.hitstopRemaining = Math.max(
          this.renderer.camera.hitstopRemaining || 0,
          visualHitstopSec
        );
      }
    }

    const apexContactPos = this._compute3DContactPoint('player_to_titan', dbTitan);
    this._lastStrikeApexSync = {
      actor: 'siris',
      clipName: siris?.activeAnim?.name || null,
      apexFrac,
      animTimeSec,
      lungeM: this.playerLungeSpring.value,
      bladeTipWorld,
      contactPos: [apexContactPos[0], apexContactPos[1], apexContactPos[2]],
      hitstopSec: visualHitstopSec,
    };
    return apexContactPos;
  }

  _syncTitanStrikeApexAndContact(dbTitan = null, visualHitstopSec = 0) {
    const titan = this.sceneActors.titan;
    const cam = this.renderer?.camera;
    if (titan && cam) {
      this.titanLungeSpring.target = Math.max(this.titanLungeSpring.target, 0.30);
      this.titanLungeSpring.value = Math.max(this.titanLungeSpring.value, 0.28);
      const pFwd = cam.playerForward || [0, 0, -1];
      const tp = [
        this.combatTitanAnchor[0] - pFwd[0] * this.titanLungeSpring.value,
        this.combatTitanAnchor[1],
        this.combatTitanAnchor[2] - pFwd[2] * this.titanLungeSpring.value,
      ];
      const tYaw = computeYawFacing(this.combatTitanAnchor, this.combatPlayerAnchor);
      titan.setTransform(tp, Quat.setAxisAngle(Quat.create(), [0, 1, 0], tYaw), 1.0);
    }
    if (titan?.activeAnim && !titan.animLoop) {
      const spec = resolveStrikeApexSpec(titan.activeAnim.name);
      const dur = Math.max(0.10, titan.activeAnim.duration || 0.60);
      const rawApex =
        titan.activeAnim.name === 'Slash_L2R' && dur > 0.90 ? 0.450 : spec.apexFrac;
      const apexFrac = dur > 0.80 ? rawApex : 0.60;
      this._seekActorClipTime(titan, dur * apexFrac);
    }
    if (visualHitstopSec > 0 && this.renderer?.camera) {
      this.hitstopTimerSec = Math.max(this.hitstopTimerSec, visualHitstopSec);
      this.renderer.camera.hitstopRemaining = Math.max(
        this.renderer.camera.hitstopRemaining || 0,
        visualHitstopSec
      );
    }
    return this._compute3DContactPoint('titan_to_player', dbTitan);
  }

  _applyBossEnrageAura(intensity = 0.0, palette = null) {
    const safeIntensity = Number.isFinite(intensity) && intensity > 0 ? +intensity.toFixed(4) : 0.0;
    const safePalette = safeIntensity > 0 ? palette : null;
    this._lastBossEnrageAura = {
      actorId: 'titan',
      intensity: safeIntensity,
      palette: safePalette,
    };
    this.renderer?.setBossEnrageAura?.('titan', safeIntensity, safePalette);
  }

  _syncBossEnrageAura() {
    if (!this.combatFSM || !this.sceneActors?.titan) {
      this._applyBossEnrageAura(0.0, null);
      return;
    }
    const { intensity, palette } = resolveBossEnrageAuraState(
      this.combatFSM.titan,
      this.combatFSM.state
    );
    this._applyBossEnrageAura(intensity, palette);
  }

  _onCombatEvent(evt, dbTitan) {
    const siris = this.sceneActors.siris;
    const titan = this.sceneActors.titan;
    const wpnId = this.slot.equipped?.weapon || 'wpn_01';
    const isTitanStrikeEvt =
      evt.type === 'PLAYER_HIT' ||
      (evt.type === 'BANNER_CALLOUT' &&
        (String(evt.banner || '').includes('Blocked') ||
          String(evt.banner || '').includes('Shield Broken')));
    const contactPos = this._compute3DContactPoint(
      isTitanStrikeEvt ? 'titan_to_player' : 'player_to_titan',
      dbTitan
    );

    if (
      this._pendingGearTransfer?.mode === 'UNSHEATHE' &&
      (evt.type === 'PLAYER_DODGE_START' ||
        evt.type === 'PLAYER_BLOCK_START' ||
        evt.type === 'PLAYER_PARRY_SUCCESS' ||
        evt.type === 'TITAN_GUARD_DEFLECTED' ||
        evt.type === 'PLAYER_WHIFF_SLASH' ||
        evt.type === 'PLAYER_SLASH_HIT' ||
        evt.type === 'PLAYER_HIT' ||
        (evt.type === 'STATE_CHANGED' &&
          (evt.to === DUEL_STATES.MAGIC_RUNE_CANVAS ||
            evt.to === DUEL_STATES.SUPER_SEQUENCE ||
            evt.to === DUEL_STATES.SWORD_CLASH_QTE)))
    ) {
      this._flushPendingGearTransfer({ immediate: false });
    }

    switch (evt.type) {
      case 'BOSS_INTRO_TAUNT': {
        if (titan) {
          const introCands =
            evt.candidates || resolveBossIntroTauntCandidates(evt.titanId || dbTitan?.id);
          titan.desiredIdleClip = 'Idle_Combat';
          playBestClip(titan, introCands, { loop: false, speed: 1.0, restart: true });
          this._lastBossIntroTaunt = {
            titanId: evt.titanId || dbTitan?.id || null,
            candidates: [...introCands],
            playedClip: titan.activeAnim?.name || null,
            hasBespokeBossIntro: Boolean(evt.hasBespokeBossIntro),
          };
        }
        break;
      }

      case 'STATE_CHANGED': {
        if (evt.to === DUEL_STATES.TITAN_WINDUP && this.combatFSM?.currentSwing) {
          this.renderer?.vfx?.clearTrail?.('titan_sword');
          this.renderer?.vfx?.clearTrail?.('titan_offhand');
          const sw = this.combatFSM.currentSwing;
          if (sw.isArenaPvpSwipe || (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan')) {
            this._pvpTitanTrailRemainSec = Math.max(
              this._pvpTitanTrailRemainSec,
              (sw.scaledWindupSec || 0.50) + 0.28
            );
            const sliderVal = sw.speedPowerSlider ?? this.arenaTitanCtrl?.speedPowerSlider ?? 0;
            if (sliderVal >= 0.65) {
              const tAnchor = titan?.position || this.combatTitanAnchor || [0, 0, -1.5];
              const pvpSlamGround = [tAnchor[0], (tAnchor[1] ?? 0) + 0.03, tAnchor[2] + 0.65];
              this._groundShockwavesTriggered += 1;
              this.renderer?.vfx?.spawnGroundShockwave?.(pvpSlamGround, {
                radius: 1.95,
                color: [1.0, 0.56, 0.22],
                count: 36,
              });
            }
          }
          const { candidates, speed, matchedClipName } = resolveTitanSwingAnimAndSpeed(
            sw,
            dbTitan,
            titan
          );
          playBestClip(titan, candidates, { loop: false, speed, restart: true });
          this._lastTitanSwingRouting = {
            swingName: sw.moveName || sw.name || 'Strike',
            attackCategory: sw.attackCategory || 'WEAPON_LIGHT',
            blockBehavior: sw.blockBehavior || 'BLOCKABLE',
            candidates: [...candidates],
            matchedClipName,
            playedClip: titan?.activeAnim?.name || null,
            speed,
          };
          this.audio.playSFX(
            sw.attackCategory === 'WEAPON_HEAVY'
              ? 'titan_whoosh_heavy'
              : 'titan_whoosh_light'
          );

          const isUnblockable = sw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE';
          const isUnparryable = sw.parryable === false || isUnblockable;
          if (isUnparryable) {
            const isKick = String(sw.attackCategory || '').includes('KICK');
            const tPos = titan?.position || this.combatTitanAnchor || [0, 0, -1.05];
            const glintPos = [tPos[0], tPos[1] + (isKick ? 0.58 : 1.34), tPos[2] + 0.36];
            this.renderer?.vfx?.spawnElementalBurst?.(glintPos, isUnblockable ? 'drain' : 'fire');
            this.renderer?.triggerContactFlash?.(glintPos);
            this._lastTelegraphGlint = {
              kind: isUnblockable ? 'CRIMSON_UNBLOCKABLE' : 'AMBER_UNPARRYABLE',
              pos: glintPos,
              swingName: sw.name || sw.moveName || 'Strike',
            };
          } else {
            const [, bladeTip] = titan?.getWeaponBladeSegmentWorld?.(1.30) || [contactPos, contactPos];
            const glintPos = bladeTip || contactPos;
            this.renderer?.vfx?.spawnParrySparks?.(glintPos, [0, 0.65, 0.75], 12);
            this._lastTelegraphGlint = {
              kind: 'SILVER_PARRYABLE',
              pos: glintPos,
              swingName: sw.name || sw.moveName || 'Strike',
            };
          }
        } else if (evt.to === DUEL_STATES.TITAN_STEPBACK) {
          playBestClip(titan, ['Stepback_Retreat', 'Dodge_Left', 'Idle_Combat'], {
            loop: false,
            speed: 1.15,
            restart: true,
          });
        } else if (evt.to === DUEL_STATES.BREAK_STUN_WINDOW) {
          if (titan) titan.desiredIdleClip = 'Dizzy_Stun_Open';
          playBestClip(titan, ['Dizzy_Stun_Open', 'Parry_Staggered_Open'], { loop: true, speed: 1.0, restart: true });
          this.renderer.camera.setState(CAMERA_STATES.PARRY_BREAK);
        } else if (evt.to === DUEL_STATES.SWORD_CLASH_QTE) {
          playBestClip(siris, CLASH_STRAIN_CLIP_CANDIDATES, { loop: true, restart: true });
          playBestClip(titan, CLASH_STRAIN_CLIP_CANDIDATES, { loop: true, restart: true });
          this.renderer.camera.setState(CAMERA_STATES.SWORD_CLASH_QTE);
          this.audio.playSFX('clash_lock_tick');
        } else if (evt.to === DUEL_STATES.STAB_OPPORTUNITY) {
          this.renderer.camera.setState(CAMERA_STATES.STAB_OPPORTUNITY, { focusPoint: contactPos });
        } else if (evt.to === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          this.renderer.camera.setState(CAMERA_STATES.MAGIC_RUNE_CANVAS);
          this.audio.setSlowMoDucking(true);
          this._syncCombatHUD();
        } else if (evt.from === DUEL_STATES.MAGIC_RUNE_CANVAS) {
          this.audio.setSlowMoDucking(false);
          this._syncCombatHUD();
        } else if (evt.to === DUEL_STATES.FINISHING_BONUS_PHASE) {
          this.renderer.camera.setState(CAMERA_STATES.FINISHING_BONUS);
        } else if (evt.to === DUEL_STATES.NEUTRAL_STANDOFF) {
          const desiredSirisIdle = this.combatFSM?.block?.held ? 'Block_Idle' : 'Idle_Combat';
          if (siris) siris.desiredIdleClip = desiredSirisIdle;
          if (titan) titan.desiredIdleClip = 'Idle_Combat';
          if (!isActorPlayingOneShot(siris)) {
            playBestClip(siris, [desiredSirisIdle, 'Idle_Combat'], { loop: true, speed: 1.0, restart: false });
          }
          if (!isActorPlayingOneShot(titan)) {
            playBestClip(titan, ['Idle_Combat'], { loop: true, speed: 1.0, restart: false });
          }
          const isTitanPvpNow = Boolean(this.mpMatch && this.mpMatch.playerRole === 'titan');
          this.renderer.camera.setState(
            isTitanPvpNow
              ? (CAMERA_STATES.TITAN_PVP_STANDOFF || CAMERA_STATES.NEUTRAL_STANDOFF)
              : CAMERA_STATES.NEUTRAL_STANDOFF
          );
        } else if (evt.to === DUEL_STATES.RAIDRIAR_THRONE_CHOICE) {
          this._showDiegeticThroneChoice();
        }
        break;
      }

      case 'PLAYER_DODGE_START': {
        const isLeft = evt.side === 'LEFT';
        this.playerLateralSpring.target = isLeft ? -0.46 : 0.46;
        this.renderer.camera.setState(isLeft ? CAMERA_STATES.DODGE_LEFT : CAMERA_STATES.DODGE_RIGHT);
        playBestClip(siris, [isLeft ? 'Dodge_Left' : 'Dodge_Right'], {
          loop: false,
          speed: 1.15,
          restart: true,
        });
        break;
      }

      case 'PLAYER_DODGE_END': {
        this.playerLateralSpring.target = 0.0;
        break;
      }

      case 'PLAYER_BLOCK_START': {
        if (siris) siris.desiredIdleClip = 'Block_Idle';
        playBestClip(siris, ['Block_Idle'], {
          loop: true,
          speed: 1.0,
          restart: true,
          crossFade: 0.08,
        });
        break;
      }

      case 'PLAYER_BLOCK_END': {
        if (siris) siris.desiredIdleClip = 'Idle_Combat';
        if (!isActorPlayingOneShot(siris)) {
          playBestClip(siris, ['Idle_Combat'], {
            loop: true,
            speed: 1.0,
            restart: false,
            crossFade: 0.12,
          });
        }
        break;
      }

      case 'SHIELD_BLOCKED': {
        const isHeavy = Boolean(evt.isHeavy);
        const skidM = evt.knockbackSkidM ?? (isHeavy ? -0.28 : -0.14);
        const blockContact = this._syncTitanStrikeApexAndContact(dbTitan, isHeavy ? 0.052 : 0.036);

        this.playerLungeHoldSec = 0;
        this.playerBlockSkidHoldSec = isHeavy ? 0.24 : 0.16;
        this.playerBlockSkidTargetM = skidM;
        this.playerLungeSpring.target = skidM;
        this.playerLungeSpring.value = Math.min(this.playerLungeSpring.value, skidM * 0.65);
        this.playerLungeSpring.vel -= isHeavy ? 2.6 : 1.5;

        const cam = this.renderer?.camera;
        if (siris && cam) {
          const pFwd = cam.playerForward || [0, 0, -1];
          const pRight = cam.playerRight || [1, 0, 0];
          const latOffset = this.playerLateralSpring?.value || 0;
          const pSkid = this.playerLungeSpring.value;
          const sp = [
            this.combatPlayerAnchor[0] + pRight[0] * latOffset + pFwd[0] * pSkid,
            this.combatPlayerAnchor[1],
            this.combatPlayerAnchor[2] + pRight[2] * latOffset + pFwd[2] * pSkid,
          ];
          const sYaw = computeYawFacing(this.combatPlayerAnchor, this.combatTitanAnchor);
          siris.setTransform(sp, Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw), 1.0);
        }

        const footAnchor = siris?.position || this.combatPlayerAnchor || [0, 0, 1.025];
        const bootDustPos = [footAnchor[0], (footAnchor[1] ?? 0) + 0.03, footAnchor[2]];
        this._groundShockwavesTriggered += 1;
        this.renderer?.vfx?.spawnGroundShockwave?.(bootDustPos, {
          radius: 0.68,
          color: [0.84, 0.79, 0.72],
          count: isHeavy ? 18 : 12,
          duration: 0.30,
        });

        const eqShieldId =
          (this.slot.currentNodeId === 'NODE_00' && !this.slot.prologueCompleted
            ? PROLOGUE_LOADOUT.shield
            : this.slot.equipped?.shield) || 'shd_01';
        const shieldMatClass = classifyShieldMaterial(ITEMS_BY_ID[eqShieldId] || eqShieldId);

        this._lastShieldBlockSkid = {
          isHeavy,
          knockbackSkidM: skidM,
          springTarget: this.playerLungeSpring.target,
          springValue: this.playerLungeSpring.value,
          bootDustRadius: 0.68,
          bootDustPos,
          shieldMaterialClass: shieldMatClass,
        };

        if (typeof this.audio?.playMaterialShieldBlock === 'function') {
          this.audio.playMaterialShieldBlock(shieldMatClass, isHeavy);
        } else {
          this.audio.playSFX('shield_block_thud');
        }
        this.ui?.combatHUD.flashShieldImpact();
        playBestClip(siris, ['Block_Impact'], { loop: false, restart: true });
        this.renderer.vfx.spawnParrySparks(blockContact, [0, 0.5, 0.85], isHeavy ? 28 : 20);
        const blockShieldRatio =
          (evt.maxShieldHP ?? 1) > 0
            ? clamp((evt.shieldHP ?? 0) / Math.max(1, evt.maxShieldHP ?? 1), 0.0, 1.0)
            : 0.0;
        this._lastShieldDamageRatio = blockShieldRatio;
        this.renderer?.setShieldDamageRatio?.('siris', blockShieldRatio);
        this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT, {
          shieldDrain: evt.shieldDrain ?? 1,
          shieldBroken: false,
        });
        this.gamepad?.triggerRumble?.('SHIELD_BLOCK', isHeavy ? 1.15 : 1.0);
        break;
      }

      case 'STATE_CHANGED': {
        if (evt.to === DUEL_STATES.SWORD_CLASH_QTE) {
          this.gamepad?.triggerRumble?.('SWORD_CLASH', 1.0);
        }
        break;
      }

      case 'PERFECT_PARRY': {
        this._perfectParryRumbleBattleTime = evt.battleTimeSec ?? -1;
        this.gamepad?.triggerRumble?.('PERFECT_PARRY', 1.0);
        break;
      }

      case 'CLASH_TUG_TAP': {
        this.audio?.playSFX?.('clash_lock_tick');
        this.gamepad?.triggerRumble?.('SWORD_CLASH', 0.85);
        break;
      }

      case 'SHIELD_UNAVAILABLE_CLICK': {
        this._lastShieldUnavailableClick = { battleTimeSec: evt.battleTimeSec ?? 0 };
        this.ui?.combatHUD?.showCallout?.('SHIELD BROKEN!', 'crimson', { subAlert: true });
        break;
      }

      case 'PARRY_MISSED_ANGLE': {
        this._lastParryMissedAngle = {
          dir: evt.dir,
          trajectory: evt.trajectory ?? null,
          windowPhase: evt.windowPhase ?? null,
          dot: evt.dot ?? null,
          deviationFromOpposingDeg: evt.deviationFromOpposingDeg ?? null,
          idealOpposingDir: evt.idealOpposingDir ?? null,
          reason: evt.reason ?? null,
        };
        this.ui?.combatHUD?.showCallout?.('WRONG PARRY ANGLE!', 'gold', { subAlert: true });
        break;
      }

      case 'PLAYER_PARRY_SUCCESS': {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.20);
        if (
          evt.isPerfectParry &&
          this._perfectParryRumbleBattleTime !== (evt.battleTimeSec ?? -2)
        ) {
          this._perfectParryRumbleBattleTime = evt.battleTimeSec ?? -1;
          this.gamepad?.triggerRumble?.('PERFECT_PARRY', 1.0);
        }
        playBestClip(siris, resolveParryClipCandidates(evt), {
          loop: false,
          speed: 1.20,
          restart: true,
        });
        break;
      }

      case 'TITAN_GUARD_DEFLECTED': {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.24);
        const wpnSpecDef = ITEMS_BY_ID[wpnId];
        const wpnWeightDef = resolveWeaponWeightProfile(wpnSpecDef);
        const deflectClip = evt.animClip || DIR_ANIM_CLIPS[evt.dir & 7] || 'Slash_L2R';
        playBestClip(siris, [deflectClip, 'Slash_L2R'], {
          loop: false,
          speed: 1.35 * wpnWeightDef.clipSpeedScale,
          restart: true,
        });
        playBestClip(titan, ['Block_Impact_Light', 'Block_Impact', 'Parry_Deflect'], {
          loop: false,
          speed: 1.15,
          restart: true,
        });
        this.audio.playSFX('parry_clang', { pitchScale: wpnWeightDef.sfxPitchScale, weaponId: wpnId });
        this.renderer.vfx.spawnParrySparks(contactPos, [0, 1, 0], 26);
        if (wpnWeightDef.specialFeedback === 'INFINITY_AEGIS') {
          this.renderer.vfx.spawnElementalBurst(contactPos, 'infinity');
        }
        this.renderer.triggerContactFlash(contactPos);
        this.ui?.combatHUD.showCallout('Deflected!', 'silver');
        break;
      }

      case 'PLAYER_WHIFF_SLASH': {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.20);
        const wpnWeightWhiff = resolveWeaponWeightProfile(ITEMS_BY_ID[wpnId]);
        const pan = (DIR_VECTORS[(evt.dir ?? 0) & 7]?.x || 0) * 0.55;
        const whiffClip = evt.animClip || DIR_ANIM_CLIPS[(evt.dir ?? 0) & 7] || 'Slash_L2R';
        this.audio.playSFX('slash_whoosh', {
          pan,
          weaponId: wpnId,
          pitchScale: wpnWeightWhiff.sfxPitchScale,
        });
        playBestClip(siris, [whiffClip, 'Slash_L2R'], {
          loop: false,
          speed: 1.32 * wpnWeightWhiff.clipSpeedScale,
          restart: true,
        });
        break;
      }

      case 'FINISHING_BONUS_SLASH': {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.24);
        const pan = (DIR_VECTORS[evt.dir]?.x || 0) * 0.65;
        const finClip = evt.animClip || DIR_ANIM_CLIPS[evt.dir & 7] || 'Slash_L2R';
        this.audio.playSFX('slash_whoosh', { pan, weaponId: wpnId });
        this.audio.playSFX('hit_flesh_armor', { pan, weaponId: wpnId });
        playBestClip(siris, [finClip, 'Slash_L2R'], {
          loop: false,
          speed: 1.50,
          restart: true,
        });
        playBestClip(titan, ['Hit_React', 'Hit_React_Light'], {
          loop: false,
          speed: 1.25,
          restart: true,
        });
        this.renderer.vfx.spawnBloodAndArmorHit(contactPos, [pan, 0.2, -1], 2);
        if (evt.damage) {
          this.ui?.combatHUD.showDamageNumber(evt.damage, { element: evt.weaponElement });
        }
        break;
      }

      case 'BANNER_CALLOUT': {
        const b = evt.banner || '';
        const wpnWeightBanner = resolveWeaponWeightProfile(ITEMS_BY_ID[wpnId]);
        let tone = 'gold';
        if (b.includes('Parry!')) {
          tone = wpnWeightBanner.specialFeedback === 'INFINITY_AEGIS' ? 'cyan' : 'silver';
          this.audio.playSFX('parry_clang', {
            pitchScale: wpnWeightBanner.sfxPitchScale,
            weaponId: wpnId,
          });
          playBestClip(siris, resolveParryClipCandidates(evt), { loop: false, speed: 1.20, restart: true });
          this.renderer.vfx.spawnParrySparks(
            contactPos,
            [0, 1, 0],
            wpnWeightBanner.specialFeedback === 'INFINITY_AEGIS' ? 46 : 36
          );
          if (wpnWeightBanner.specialFeedback === 'INFINITY_AEGIS') {
            this.renderer.vfx.spawnElementalBurst(contactPos, 'infinity');
          }
          this.renderer.triggerContactFlash(contactPos);
          this.renderer.camera.setState(CAMERA_STATES.PARRY_SUCCESS);
          this.renderer?.camera?.triggerImpactPunch?.({
            kind: 'PARRY_SUCCESS',
            slashVector: [evt.swipeX || 0, 0],
            dirX: evt.swipeX || 0,
            strength: 0.45 * wpnWeightBanner.cameraImpulseScale,
            intensity: 0.45 * wpnWeightBanner.cameraImpulseScale,
          });
        } else if (b.includes('Parry Break')) {
          tone = 'gold';
          this.audio.playSFX('parry_break_chord', {
            pitchScale: wpnWeightBanner.sfxPitchScale,
            weaponId: wpnId,
          });
          this.renderer.vfx.spawnParrySparks(
            contactPos,
            [0, 1, 0],
            wpnWeightBanner.specialFeedback === 'INFINITY_AEGIS' ? 58 : 45
          );
          if (wpnWeightBanner.specialFeedback === 'INFINITY_AEGIS') {
            this.renderer.vfx.spawnElementalBurst(contactPos, 'infinity');
          }
          this.renderer.triggerContactFlash(contactPos);
          this.renderer.camera.setState(CAMERA_STATES.PARRY_BREAK);
          this.renderer?.camera?.triggerImpactPunch?.({
            kind: 'PARRY_BREAK',
            slashVector: [evt.swipeX || 0, 0],
            dirX: evt.swipeX || 0,
            strength: 0.85 * wpnWeightBanner.cameraImpulseScale,
            intensity: 0.85 * wpnWeightBanner.cameraImpulseScale,
          });
        } else if (b.includes('Dodge')) {
          tone = 'cyan';
          this.audio.playSFX('dodge_evade');
          const curSw = this.combatFSM?.currentSwing;
          if (
            curSw &&
            (curSw.isChop ||
              curSw.attackCategory === 'WEAPON_HEAVY' ||
              curSw.attackCategory === 'GRAB_BITE' ||
              curSw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE')
          ) {
            const slamGround = [contactPos[0], (siris?.position?.[1] ?? 0) + 0.03, contactPos[2]];
            this._groundShockwavesTriggered += 1;
            this.renderer?.vfx?.spawnGroundShockwave?.(slamGround, {
              radius: 1.85,
              color: [1.0, 0.58, 0.24],
              count: 34,
            });
          }
        } else if (b.includes('Blocked')) {
          tone = 'silver';
          if (!evt.fromShieldBlocked) {
            const blockContact = this._syncTitanStrikeApexAndContact(dbTitan, 0.036);
            this.audio.playSFX('shield_block_thud');
            this.ui?.combatHUD.flashShieldImpact();
            playBestClip(siris, ['Block_Impact'], { loop: false, restart: true });
            this.renderer.vfx.spawnParrySparks(blockContact, [0, 0.5, 0.85], 20);
            this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT, { shieldDrain: 1, shieldBroken: false });
          }
        } else if (b.includes('Shield Broken')) {
          tone = 'crimson';
          const breakContact = this._syncTitanStrikeApexAndContact(dbTitan, 0.075);
          this._lastShieldDamageRatio = 0.0;
          this.renderer?.setShieldDamageRatio?.('siris', 0.0);
          this.audio.playSFX('shield_shatter');
          playBestClip(siris, ['Shield_Break_Stagger'], { loop: false, restart: true });
          this.renderer.vfx.spawnShieldShatter(breakContact);
          this.renderer.camera.setState(CAMERA_STATES.BLOCK_IMPACT, { shieldBroken: true });
          this.gamepad?.triggerRumble?.('SHIELD_SHATTERED', 1.0);
        } else if (b === 'Scratch!') {
          tone = 'silver';
          this.renderer?.vfx?.clearTrail?.('player_sword');
          const scrClip = evt.animClip || DIR_ANIM_CLIPS[(evt.dir ?? 0) & 7] || 'Slash_L2R';
          const scrSpec = ITEMS_BY_ID[wpnId];
          const scrContact = this._syncPlayerStrikeApexAndContact({
            clips: [scrClip, 'Slash_L2R'],
            speed: 1.35 * wpnWeightBanner.clipSpeedScale,
            lungeTargetM: 0.28,
            lungeHoldSec: 0.22,
            visualHitstopSec: 0.022,
            wpnSpec: scrSpec,
            wpnWeight: wpnWeightBanner,
            dbTitan,
          });
          this.audio.playSFX('slash_whoosh', { weaponId: wpnId });
          this.audio.playSFX('hit_flesh_armor', { weaponId: wpnId });
          this.renderer.vfx.spawnParrySparks(scrContact, [0, 1, 0], 18);
          if (evt.damage) {
            this.ui?.combatHUD.showDamageNumber(evt.damage, { element: evt.weaponElement });
          }
        } else if (b === 'Missed!') {
          tone = 'silver';
          this.playerLungeHoldSec = Math.max(this.playerLungeHoldSec, 0.20);
          const missClip = evt.animClip || DIR_ANIM_CLIPS[(evt.dir ?? 0) & 7] || 'Slash_L2R';
          this.audio.playSFX('slash_whoosh', { weaponId: wpnId });
          playBestClip(siris, [missClip, 'Slash_L2R'], { loop: false, speed: 1.30, restart: true });
        } else if (b === 'HUGE HIT!') {
          this.audio.playSFX('hit_huge');
        } else if (b === 'MEGA HIT!') {
          this.audio.playSFX('hit_mega');
        } else if (b === 'ULTRA HIT!') {
          this.audio.playSFX('hit_ultra');
        } else if (b === 'Stab!') {
          tone = 'cyan';
          this.renderer?.vfx?.clearTrail?.('player_sword');
          const stabWpnSpec = ITEMS_BY_ID[wpnId];
          const stabHitstop = +((wpnWeightBanner.baseHitstopSec ?? 0.058) * 1.12).toFixed(3);
          const stabContact = this._syncPlayerStrikeApexAndContact({
            clips: ['Stab_Thrust'],
            speed: 1.15 * wpnWeightBanner.clipSpeedScale,
            lungeTargetM: 0.38,
            lungeHoldSec: 0.30,
            visualHitstopSec: stabHitstop,
            wpnSpec: stabWpnSpec,
            wpnWeight: wpnWeightBanner,
            dbTitan,
          });
          this.audio.playSFX('stab_pierce');
          this.renderer.vfx.spawnParrySparks(stabContact, [0, 0.35, 0.92], 34);
          this.renderer.vfx.spawnBloodAndArmorHit(stabContact, [0, 0.2, -1], 2);
          this.renderer.triggerContactFlash(stabContact);
        } else if (b === 'SUPER READY!') {
          tone = 'cyan';
          this.audio.playSFX('super_ready');
        } else if (b === 'Shock Stun!') {
          tone = 'cyan';
          this.audio.playSFX('parry_break_chord', {
            pitchScale: 1.12 * (wpnWeightBanner.sfxPitchScale ?? 1.0),
            weaponId: wpnId,
          });
        } else if (b === 'IMMUNE!') {
          tone = 'crimson';
        }
        this.ui?.combatHUD.showCallout(b, tone);
        break;
      }

      case 'PLAYER_SLASH_HIT': {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        const finSpec = evt.finisherSpec || null;
        const wpnSpecHit = ITEMS_BY_ID[wpnId];
        const wpnWeight = evt.weightProfile || resolveWeaponWeightProfile(wpnSpecHit);
        const isFinisher = Boolean(evt.combo?.isFinisher);
        const isRiposte = Boolean(evt.isRiposte);
        const isDodgeCounter = Boolean(evt.isDodgeCounter);
        const tierRank = finSpec?.tierRank || evt.combo?.tierRank || 1;
        const lungeTargetM = finSpec
          ? finSpec.lungeTargetM
          : isRiposte
            ? 0.42
            : isDodgeCounter
              ? 0.38
              : (evt.inSuperFlurry ? 0.38 : 0.32);
        const lungeHoldSec = finSpec ? finSpec.lungeHoldSec : isRiposte ? 0.32 : 0.26;
        const escalation =
          evt.escalation ||
          computeComboEscalationProfile(evt.combo, wpnWeight, evt.inSuperFlurry);
        const rawVisualHitstopSec = finSpec && !evt.inSuperFlurry
          ? finSpec.hitstopSec
          : escalation.hitstopSec;
        const visualHitstopSec = isRiposte
          ? Math.max(rawVisualHitstopSec, evt.riposteHitstopSec || PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec)
          : rawVisualHitstopSec;

        const slashDirX = DIR_VECTORS[evt.dir]?.x || 0;
        const pan = slashDirX * 0.65;
        const crescendo = evt.crescendo || computeComboCrescendoProfile(evt.combo, evt.inSuperFlurry);
        const effectivePitchScale = +(
          (wpnWeight.sfxPitchScale ?? 1.0) * (crescendo.pitchMult ?? 1.0)
        ).toFixed(4);
        this.audio.playSFX('slash_whoosh', {
          pan,
          weaponId: wpnId,
          pitchScale: effectivePitchScale,
        });
        this.audio.playSFX('hit_flesh_armor', {
          pan,
          weaponId: wpnId,
          pitchScale: effectivePitchScale,
        });

        const sirisClips = evt.inSuperFlurry
          ? ['Super_Strike', evt.animClip, 'Combo_Finish_Heavy']
          : isRiposte
            ? (evt.riposteCandidates || ['Parry_Counter_Slash', evt.animClip, 'Slash_UL2DR', 'Slash_L2R'])
            : isFinisher
              ? [finSpec?.finisherClip, 'Combo_Finish_Heavy', evt.animClip].filter(Boolean)
              : [evt.animClip];
        const baseClipSpd = evt.inSuperFlurry
          ? 1.30
          : isRiposte
            ? 1.15
            : isFinisher
              ? (tierRank >= 3 ? 1.02 : tierRank === 2 ? 1.12 : 1.20)
              : 1.25;
        const sirisClipSpeed =
          baseClipSpd * (wpnWeight.clipSpeedScale ?? 1.0) * (crescendo.animSpeedMult ?? 1.0);
        this._lastComboCrescendo = {
          hitNumber: crescendo.hitNumber,
          animSpeedMult: crescendo.animSpeedMult,
          pitchMult: crescendo.pitchMult,
          effectiveClipSpeed: sirisClipSpeed,
          effectivePitchScale,
          isFinisher,
        };

        const apexContactPos = this._syncPlayerStrikeApexAndContact({
          clips: sirisClips,
          speed: sirisClipSpeed,
          lungeTargetM,
          lungeHoldSec,
          visualHitstopSec,
          wpnSpec: wpnSpecHit,
          wpnWeight,
          dbTitan,
          useAltApex: Boolean(evt.inSuperFlurry && (evt.combo?.hitNumber ?? 1) % 2 === 0),
        });

        if (isRiposte) {
          this.ui?.combatHUD?.showCallout?.(
            PERFECT_PARRY_RIPOSTE_SPEC.subAlertText,
            'riposte',
            { subAlert: true }
          );
          this.audio.playSFX('parry_break_chord', {
            pitchScale: 1.08 * (wpnWeight.sfxPitchScale ?? 1.0),
            weaponId: wpnId,
          });
          this.renderer.vfx.spawnParrySparks(apexContactPos, [pan, 0.45, 0.85], 48);
          this.renderer.triggerContactFlash(apexContactPos);
          const riposteStrength = 0.72 * (wpnWeight.cameraImpulseScale ?? 1.0);
          this.renderer?.camera?.triggerImpactPunch?.({
            kind: 'PARRY_RIPOSTE',
            slashVector: [slashDirX, DIR_VECTORS[evt.dir]?.y || 0],
            dirX: slashDirX,
            strength: riposteStrength,
            intensity: riposteStrength,
          });
          this._lastParryRiposte = {
            dir: evt.dir,
            playedClip: siris?.activeAnim?.name || null,
            riposteMultiplier: evt.riposteMultiplier || PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier,
            hitstopSec: visualHitstopSec,
            totalDamage: evt.damage.totalHitDmg,
            subAlertText: PERFECT_PARRY_RIPOSTE_SPEC.subAlertText,
          };
        } else if (isDodgeCounter) {
          this.ui?.combatHUD?.showCallout?.(
            DODGE_COUNTER_FLANK_SPEC.subAlertText,
            'dodge-counter',
            { subAlert: true }
          );
          this.renderer.vfx.spawnParrySparks(apexContactPos, [pan, 0.40, 0.80], 34);
          const dodgeCounterStrength = 0.52 * (wpnWeight.cameraImpulseScale ?? 1.0);
          this.renderer?.camera?.triggerImpactPunch?.({
            kind: 'DODGE_COUNTER',
            slashVector: [slashDirX, DIR_VECTORS[evt.dir]?.y || 0],
            dirX: slashDirX,
            strength: dodgeCounterStrength,
            intensity: dodgeCounterStrength,
          });
          this._lastDodgeCounter = {
            dir: evt.dir,
            dodgeSide: evt.dodgeSide || null,
            flankMultiplier: evt.dodgeCounterMultiplier || DODGE_COUNTER_FLANK_SPEC.damageMultiplier,
            totalDamage: evt.damage.totalHitDmg,
            subAlertText: DODGE_COUNTER_FLANK_SPEC.subAlertText,
          };
        }

        const hitElementType = evt.elementType || normalizeCombatElementType(evt.damage?.weaponElement);
        const hitElementalDamage = evt.elementalDamage ?? evt.damage?.elemHitDmg ?? 0;
        const hitElementResisted = Boolean(evt.elementResisted ?? evt.damage?.elementResisted);
        if (hitElementType) {
          this.renderer?.vfx?.spawnElementalHitBurst?.(
            apexContactPos,
            hitElementType,
            hitElementResisted
          );
          if (hitElementResisted) {
            this.ui?.combatHUD?.showCallout?.('RESISTED!', 'silver', {
              subAlert: true,
              elementType: hitElementType,
              elementResisted: true,
            });
          }
          this._lastElementalHitFeedback = {
            elementType: hitElementType,
            elementalDamage: hitElementalDamage,
            elementResisted: hitElementResisted,
            hitWorldPos: [apexContactPos[0], apexContactPos[1], apexContactPos[2]],
          };
        }

        const slashVecForRecoil = DIR_VECTORS[evt.dir] || { x: 0, y: 0 };
        const isHeavyTitanRecoil = Boolean(
          (isFinisher && tierRank >= 2) ||
            evt.inSuperFlurry ||
            wpnWeight.weightClass === 'HEAVY'
        );
        const titanRecoilCandidates = resolveDirectionalHitReactCandidates({
          slashDirX: slashVecForRecoil.x ?? 0,
          slashDirY: slashVecForRecoil.y ?? 0,
          isHeavy: isHeavyTitanRecoil,
        });
        playBestClip(titan, titanRecoilCandidates, {
          loop: false,
          speed: isHeavyTitanRecoil ? (tierRank >= 3 ? 0.86 : 0.94) : 1.0,
          restart: true,
        });
        if (this.titanLungeSpring) {
          this.titanLungeSpring.vel -=
            (isHeavyTitanRecoil ? (tierRank >= 3 ? 2.4 : 1.4) : 0.45) * wpnWeight.cameraImpulseScale;
        }
        this._lastDirectionalHitReact = {
          defender: 'titan',
          candidates: titanRecoilCandidates,
          playedClip: titan?.activeAnim?.name || null,
          slashDirX: slashVecForRecoil.x ?? 0,
          slashDirY: slashVecForRecoil.y ?? 0,
          isHeavy: isHeavyTitanRecoil,
        };

        this.renderer.vfx.spawnBloodAndArmorHit(apexContactPos, [pan, 0.2, -1], tierRank);

        if (wpnWeight.specialFeedback === 'INFINITY_AEGIS') {
          this.renderer.vfx.spawnElementalBurst(apexContactPos, 'infinity');
        } else if (wpnWeight.specialFeedback === 'BALLOON_BOUNCE') {
          this.renderer.vfx.spawnElementalBurst(apexContactPos, 'rainbow');
          if (this.titanLungeSpring) this.titanLungeSpring.vel -= 0.85;
          if (isFinisher) this.ui?.combatHUD.showCallout('SQUEAK!', 'cyan');
        } else if (wpnWeight.specialFeedback === 'FINGER_POKE') {
          this.renderer.vfx.spawnElementalBurst(apexContactPos, 'drain');
          const pokeGround = [apexContactPos[0], (titan?.position?.[1] ?? 0) + 0.03, apexContactPos[2]];
          this._groundShockwavesTriggered += 1;
          this.renderer?.vfx?.spawnGroundShockwave?.(pokeGround, {
            radius: isFinisher ? 1.80 : 1.15,
            color: [1.0, 0.55, 0.35],
            count: isFinisher ? 34 : 18,
          });
        }

        if (finSpec) {
          this.gamepad?.triggerRumble?.(
            'COMBO_FINISHER',
            tierRank >= 3 ? 1.15 : tierRank === 2 ? 1.0 : 0.85
          );
          this.renderer.vfx.spawnParrySparks(
            apexContactPos,
            [pan, 0.35, 0.85],
            finSpec.sparkCount ?? escalation.sparkCount
          );
          this.renderer.triggerContactFlash(apexContactPos);
          if (tierRank >= 3) {
            this.renderer.vfx.spawnElementalBurst(apexContactPos, evt.damage.weaponElement || 'infinity');
          }
          if (tierRank >= 2) {
            const groundPos = [apexContactPos[0], (titan?.position?.[1] ?? 0) + 0.03, apexContactPos[2]];
            this._groundShockwavesTriggered += 1;
            this.renderer?.vfx?.spawnGroundShockwave?.(groundPos, {
              radius: tierRank >= 3 ? 2.15 : 1.45,
              color: tierRank >= 3 ? [1.0, 0.86, 0.42] : [0.55, 0.90, 1.0],
              count: tierRank >= 3 ? 44 : 28,
            });
          }
        } else if (evt.inSuperFlurry) {
          this.gamepad?.triggerRumble?.('SUPER_STRIKE', 1.0);
          this.renderer.vfx.spawnParrySparks(apexContactPos, [pan, 0.35, 0.85], 36);
          this.renderer.triggerContactFlash(apexContactPos);
          const superGround = [apexContactPos[0], (titan?.position?.[1] ?? 0) + 0.03, apexContactPos[2]];
          this._groundShockwavesTriggered += 1;
          this.renderer?.vfx?.spawnGroundShockwave?.(superGround, {
            radius: 1.65,
            color: [0.35, 0.92, 1.0],
            count: 32,
          });
        } else if (!isRiposte && !isDodgeCounter) {
          this.renderer.vfx.spawnParrySparks(
            apexContactPos,
            [pan, 0.35, 0.85],
            escalation.sparkCount
          );
        }

        const subBoomTier =
          evt.subBassBloomTier ||
          resolveSubBassImpactTier({
            isRiposte,
            isFinisher,
            tierRank,
            inSuperFlurry: Boolean(evt.inSuperFlurry),
          });
        if (subBoomTier) {
          this._triggerImpactSubBoom(subBoomTier, wpnId);
        }

        if (
          escalation.subCalloutText &&
          !isRiposte &&
          !isDodgeCounter &&
          !hitElementResisted &&
          !evt.inSuperFlurry
        ) {
          this.ui?.combatHUD?.showCallout?.(
            escalation.subCalloutText,
            escalation.subCalloutTone || 'gold',
            { subAlert: true }
          );
        }

        const slashVec = DIR_VECTORS[evt.dir] || { x: 0, y: 0 };
        const punchStrength = escalation.cameraPunchStrength;
        this._lastComboEscalation = {
          ...escalation,
          visualHitstopSec,
          punchStrength,
        };
        this.renderer.camera.setState(CAMERA_STATES.COMBO_EXECUTION, {
          comboHit: evt.combo?.hitNumber || 1,
          isFinisher,
          tierRank,
          finisherTier: finSpec?.tier || evt.combo?.tier || null,
          comboTier: finSpec?.tier || evt.combo?.tier || null,
          slashVector: [slashVec.x || 0, slashVec.y || 0],
          dirX: slashDirX,
        });
        this.renderer?.camera?.triggerImpactPunch?.({
          kind: isFinisher ? 'FINISHER' : 'SLASH',
          finisherTier: isFinisher ? (finSpec?.tier || 'HUGE') : null,
          tierRank,
          slashVector: [slashVec.x || 0, slashVec.y || 0],
          dirX: slashDirX,
          strength: punchStrength,
          intensity: punchStrength,
        });
        this.ui?.combatHUD.showDamageNumber(evt.damage.totalHitDmg, {
          element: evt.damage.weaponElement,
          elementType: hitElementType,
          elementalDamage: hitElementalDamage,
          physDamage: evt.damage.physHitDmg,
          physicalDamage: evt.damage.physHitDmg,
          elementResisted: hitElementResisted,
        });

        if (
          this.slot.currentNodeId === 'NODE_00' &&
          (this.combatFSM?.metrics.counterHitsLanded ?? 0) + 1 >= 2
        ) {
          this._handlePrologueCounterComplete();
        }
        break;
      }

      case 'PLAYER_HIT': {
        this.audio.playSFX('hit_flesh_armor');
        const hitSw = this.combatFSM?.currentSwing;
        const isHeavyTitanImpact = Boolean(
          evt.isHeavy ||
            (hitSw &&
              (hitSw.isChop ||
                hitSw.attackCategory === 'WEAPON_HEAVY' ||
                hitSw.attackCategory === 'GRAB_BITE' ||
                hitSw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE'))
        );
        const titanHitContact = this._syncTitanStrikeApexAndContact(
          dbTitan,
          isHeavyTitanImpact ? 0.058 : 0.032
        );
        const sirisRecoilCandidates = resolveDirectionalHitReactCandidates({
          slashDirX: evt.incomingDirX ?? 0,
          slashDirY: evt.incomingDirY ?? -1,
          isHeavy: isHeavyTitanImpact,
        });
        playBestClip(siris, sirisRecoilCandidates, { loop: false, restart: true });
        this._lastDirectionalHitReact = {
          defender: 'siris',
          candidates: sirisRecoilCandidates,
          playedClip: siris?.activeAnim?.name || null,
          slashDirX: evt.incomingDirX ?? 0,
          slashDirY: evt.incomingDirY ?? -1,
          isHeavy: isHeavyTitanImpact,
        };
        this.renderer.vfx.spawnBloodAndArmorHit(titanHitContact, [0, 0.2, 1], isHeavyTitanImpact ? 2 : 1);
        if (isHeavyTitanImpact) {
          this.renderer.triggerContactFlash(titanHitContact);
          const slamGround = [titanHitContact[0], (siris?.position?.[1] ?? 0) + 0.03, titanHitContact[2]];
          this._groundShockwavesTriggered += 1;
          this.renderer?.vfx?.spawnGroundShockwave?.(slamGround, {
            radius: 1.90,
            color: [1.0, 0.45, 0.20],
            count: 38,
          });
        }
        this.ui?.combatHUD.showDamageNumber(evt.totalDmg, { nx: 0.24, ny: 0.30 });
        break;
      }

      case 'SUPER_ACTIVATED': {
        this.audio.playSFX('super_burst');
        playBestClip(siris, ['Super_Activation'], { loop: false });
        const burstGround = [
          siris?.position?.[0] ?? 0,
          (siris?.position?.[1] ?? 0) + 0.03,
          siris?.position?.[2] ?? 0,
        ];
        this._groundShockwavesTriggered += 1;
        this.renderer?.vfx?.spawnGroundShockwave?.(burstGround, {
          radius: 2.30,
          color: [0.40, 0.94, 1.0],
          count: 48,
        });
        this.renderer.camera.setState(CAMERA_STATES.SUPER_SEQUENCE);
        this.gamepad?.triggerRumble?.('SUPER_STRIKE', 1.0);
        break;
      }

      case 'MAGIC_CAST_SUCCESS':
      case 'MAGIC_CAST': {
        if (evt.type === 'MAGIC_CAST' && evt.emittedSuccessCompanion) {
          break;
        }
        const spellId = String(evt.spellId || 'fire').toLowerCase();
        const isSelfSpell = spellId === 'heal' || spellId === 'shield';
        const cue = `magic_cast_${spellId}`;
        this.audio.playSFX(cue);
        playBestClip(siris, ['Magic_Cast_Rune'], { loop: false, restart: true });
        if (siris?.activeAnim) {
          const castApex = resolveStrikeApexSpec('Magic_Cast_Rune');
          this._seekActorClipTime(siris, (siris.activeAnim.duration || 0.95) * castApex.apexFrac);
        }

        const pFwd = this.renderer?.camera?.playerForward || [0, 0, -1];
        const sPos = siris?.position || this.combatPlayerAnchor || [0, 0, 1.025];
        const sirisCastOrigin = [
          sPos[0] + pFwd[0] * (isSelfSpell ? 0.0 : 0.24),
          (sPos[1] ?? 0) + 1.15,
          sPos[2] + pFwd[2] * (isSelfSpell ? 0.0 : 0.24),
        ];

        const tid = dbTitan?.id || this.combatFSM?.titan?.id || this.currentEncounterSpec?.titanId || null;
        const tScale = dbTitan?.scale ?? (tid ? getTitanById(tid)?.scale : 1.0) ?? 1.0;
        const tPos = titan?.position || this.combatTitanAnchor || [0, 0, -1.025];
        let titanChestPos = [tPos[0], (tPos[1] ?? 0) + 1.28 * tScale, tPos[2]];
        if (typeof titan?.getSocketWorldPosition === 'function') {
          const chestPt = titan.getSocketWorldPosition(
            'chest',
            STAB_SOCKETS.chest?.localOffset || [0, 0.05, 0.16]
          );
          if (chestPt) {
            titanChestPos = [chestPt[0], chestPt[1], chestPt[2]];
          }
        }

        if (typeof this.renderer?.vfx?.spawnSpellCastEffect === 'function') {
          this.renderer.vfx.spawnSpellCastEffect(spellId, sirisCastOrigin, titanChestPos);
        } else {
          this.renderer?.vfx?.spawnElementalBurst?.(
            isSelfSpell ? sirisCastOrigin : titanChestPos,
            spellId
          );
        }
        this.renderer?.triggerContactFlash?.(isSelfSpell ? sirisCastOrigin : titanChestPos);
        this._lastSpellCastVfx = {
          spellId,
          sirisCastOrigin,
          titanChestPos,
          wasImmune: Boolean(evt.wasImmune),
          shockStunTriggered: Boolean(evt.shockStunTriggered),
        };

        if (evt.wasImmune) {
          this.audio.playSFX('parry_clang', { weaponId: wpnId });
          if (titan) {
            playBestClip(titan, ['Block_Impact_Light', 'Block_Impact', 'Parry_Deflect'], {
              loop: false,
              restart: true,
            });
          }
          const immuneElem = normalizeCombatElementType(evt.element || spellId);
          if (immuneElem) {
            this.renderer?.vfx?.spawnElementalHitBurst?.(titanChestPos, immuneElem, true);
          }
          this.ui?.combatHUD?.showCallout?.('IMMUNE!', 'silver', { subAlert: true });
        } else if (!isSelfSpell && titan) {
          if (evt.shockStunTriggered) {
            titan.desiredIdleClip = 'Dizzy_Stun_Open';
            playBestClip(titan, ['Dizzy_Stun_Open', 'Hit_React'], { loop: true, restart: true });
          } else {
            playBestClip(titan, ['Hit_React', 'Hit_React_Light'], { loop: false, restart: true });
          }
        }
        if (spellId === 'shield') {
          const maxShd = Math.max(1, evt.maxShieldHP ?? this.combatFSM?.player?.maxShieldHP ?? 1);
          const curShd = evt.shieldHP ?? this.combatFSM?.player?.shieldHP ?? 0;
          const shdRatio = clamp(curShd / maxShd, 0.0, 1.0);
          this._lastShieldDamageRatio = shdRatio;
          this.renderer?.setShieldDamageRatio?.('siris', shdRatio);
          if ((evt.actualRestoredShield ?? evt.restoredShield ?? 0) > 0) {
            this.ui?.combatHUD.showDamageNumber(evt.actualRestoredShield ?? evt.restoredShield, {
              nx: 0.22,
              ny: 0.28,
              element: 'shield',
            });
          }
        } else if (spellId === 'heal' && evt.healedHP) {
          this.ui?.combatHUD.showDamageNumber(evt.actualHealedHP || evt.healedHP, {
            nx: 0.22,
            ny: 0.24,
            element: 'heal',
          });
        } else if (evt.upfrontDamage) {
          this.ui?.combatHUD.showDamageNumber(evt.upfrontDamage, {
            element: spellId,
            elementType: normalizeCombatElementType(evt.element || spellId),
            elementalDamage: evt.upfrontDamage,
          });
        }
        break;
      }

      case 'DOT_TICK': {
        const dotElem = normalizeCombatElementType(evt.element || evt.spellId);
        if (dotElem) {
          this.renderer?.vfx?.spawnElementalHitBurst?.(contactPos, dotElem, false);
        }
        if (evt.damage) {
          this.ui?.combatHUD?.showDamageNumber?.(evt.damage, {
            element: evt.element || evt.spellId,
            elementType: dotElem,
            elementalDamage: evt.damage,
          });
        }
        break;
      }

      case 'MAGIC_FIZZLE': {
        this.audio.playSFX('magic_fizzle');
        this.ui?.combatHUD.showCallout('FIZZLE', 'silver');
        break;
      }

      case 'GIANT_DISARM_STAGE_1':
      case 'GIANT_DISARM_STAGE_2': {
        if (evt.emittedStageCompanion) break;
        const fallbackStage = evt.type === 'GIANT_DISARM_STAGE_1' ? 1 : 2;
        const wStage = evt.weaponStage || getGiantWeaponStage(fallbackStage);
        this._lastGiantWeaponStage = wStage;
        this.renderer?.setTitanWeaponStage?.(wStage);
        this._syncTitanWeaponAttachment(this.sceneActors.titan, dbTitan, fallbackStage);
        break;
      }

      case 'GIANT_DISARM_STAGE':
      case 'GIANT_WEAPON_DISARMED': {
        if (evt.type === 'GIANT_WEAPON_DISARMED' && evt.emittedStageCompanion) {
          break;
        }
        const stage = evt.newDisarmStage ?? 1;
        const weaponStage = evt.weaponStage || getGiantWeaponStage(stage);
        this._lastGiantWeaponStage = weaponStage;
        this.renderer?.setTitanWeaponStage?.(weaponStage);
        const resolvedTitanId = dbTitan?.id || evt.titanId || this.combatFSM?.titan?.id || '';
        const isPillarGiant = resolvedTitanId === 'titan_24' || evt.backupWeaponKind === 'UPROOTED_PILLAR';
        const disarmSubText =
          stage === 1
            ? (isPillarGiant ? 'WEAPON DISARMED! • UPROOTED PILLAR!' : 'WEAPON DISARMED!')
            : 'WEAPON DISARMED! • BARE-HANDED RAGE!';

        this.ui?.combatHUD?.showCallout?.(disarmSubText, 'gold', { subAlert: true });

        const gPos = titan?.position || this.combatTitanAnchor || [0, 0, -1.375];
        const disarmGround = [gPos[0], (gPos[1] ?? 0) + 0.03, gPos[2]];
        const sparkOrigin = [gPos[0], (gPos[1] ?? 0) + 1.45, gPos[2] + 0.35];
        this._groundShockwavesTriggered += 1;
        this.renderer?.vfx?.spawnGroundShockwave?.(disarmGround, {
          radius: 2.1,
          color: stage === 1 ? [1.0, 0.78, 0.36] : [1.0, 0.44, 0.22],
          count: 46,
          duration: 0.48,
        });
        this.renderer?.vfx?.spawnParrySparks?.(sparkOrigin, [0, 0.75, 0.65], stage === 1 ? 52 : 64);
        this.renderer?.vfx?.spawnShieldShatter?.(sparkOrigin);
        this.renderer?.triggerContactFlash?.(sparkOrigin, 4.8, 3.4, 1.5);
        this.audio.playSFX('shield_shatter');
        const punchStrength = stage === 1 ? 0.92 : 1.08;
        this.renderer?.camera?.triggerImpactPunch?.({
          kind: 'GIANT_DISARM',
          dirX: stage === 1 ? -0.6 : 0.6,
          slashVector: [stage === 1 ? -0.6 : 0.6, 0.35],
          strength: punchStrength,
          intensity: punchStrength,
        });

        this._lastGiantDisarmSpectacle = {
          titanId: resolvedTitanId,
          stage,
          subAlertText: disarmSubText,
          shockwaveRadius: 2.1,
          punchStrength,
        };

        this._syncTitanWeaponAttachment(this.sceneActors.titan, dbTitan, stage);
        break;
      }

      case 'RAIDRIAR_PHASE_2_ENRAGE':
      case 'RAIDRIAR_SWORD_RECLAIMED': {
        this._syncBossEnrageAura();
        break;
      }

      case 'TITAN_DEFEATED': {
        this._applyBossEnrageAura(0.0, null);
        const rigClass = evt.rigClass || dbTitan?.rigClass || this.combatFSM?.titan?.rig || 'RIG_A_KNIGHT';
        const deathCandidates = evt.deathClipCandidates || resolveRigDeathCollapseCandidates(rigClass);
        const schedule = evt.shockwaveSchedule || resolveRigDeathShockwaveSchedule(rigClass);
        this.renderer?.camera?.setState?.(CAMERA_STATES.NEUTRAL_STANDOFF);
        playBestClip(titan, deathCandidates, { loop: false, speed: 1.0, restart: true });

        const anchorPos = titan?.position ? [...titan.position] : [...this.combatTitanAnchor];
        this._pendingDeathShockwaves = schedule.map((beat) => ({
          ...beat,
          remainSec: beat.delaySec,
          anchorPos,
          titanId: evt.titanId || dbTitan?.id || this.combatFSM?.titan?.id || null,
          arenaRef: this.sceneActors.arena,
        }));
        this._lastTitanDeathCollapse = {
          titanId: evt.titanId || dbTitan?.id || null,
          rigClass,
          candidates: [...deathCandidates],
          playedClip: titan?.activeAnim?.name || null,
          scheduledBeats: schedule.map((b) => ({ delaySec: b.delaySec, kind: b.kind })),
        };
        break;
      }

      case 'BATTLE_VICTORY': {
        this._applyBossEnrageAura(0.0, null);
        this._flushPendingGearTransfer({ immediate: true });
        if (!this._lastTitanDeathCollapse || this._lastTitanDeathCollapse.titanId !== (dbTitan?.id || this.combatFSM?.titan?.id || null)) {
          const rigClass = dbTitan?.rigClass || this.combatFSM?.titan?.rig || 'RIG_A_KNIGHT';
          const deathCandidates = evt.deathClipCandidates || resolveRigDeathCollapseCandidates(rigClass);
          this.renderer?.camera?.setState?.(CAMERA_STATES.NEUTRAL_STANDOFF);
          playBestClip(titan, deathCandidates, { loop: false, speed: 1.0, restart: true });
        }
        const isCampaignExplorationVictory =
          !this.mpMatch &&
          !this.survivorSession &&
          !(this.slot.currentNodeId === 'NODE_18' && this.rebirthPhase === 1);
        if (isCampaignExplorationVictory && siris) {
          siris.desiredIdleClip = 'Idle_Exploration';
          playBestClip(siris, ['Sheathe_Stow', 'Intro_Taunt', 'Idle_Exploration'], {
            loop: false,
            speed: 1.0,
            restart: true,
            crossFade: 0.10,
          });
          this._pendingGearTransfer = { mode: 'SHEATHE', remainSec: 0.55 };
        }
        this._handleBattleVictory(evt.rewards);
        break;
      }

      case 'BATTLE_DEFEAT': {
        this._applyBossEnrageAura(0.0, null);
        playBestClip(siris, ['Death_Collapse'], { loop: false });
        this._handleBattleDefeat(evt);
        break;
      }

      default:
        break;
    }
  }

  _handlePrologueCounterComplete() {
    this.combatFSM = null;
    const res = completePrologueNormal(this.slot, this._getWorldEnchantmentTiers());
    this._notifyAchievements(res.unlockedAchievements);
    this._persist();

    if (this.ui) {
      const execSirisPos = [-0.26, 0, 0.25];
      const execRaidPos = [0.26, 0, -0.45];
      const sirisTask = this.sceneActors.siris
        ? Promise.resolve().then(() => {
            const sYaw = computeYawFacing(execSirisPos, execRaidPos);
            this.sceneActors.siris.setTransform(
              execSirisPos,
              Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw),
              1.0
            );
          })
        : this.spawnEquippedKnight(execSirisPos, PROLOGUE_LOADOUT, execRaidPos);
      Promise.all([
        sirisTask,
        this.spawnTitanActor('titan_07', execRaidPos, 0, execSirisPos),
      ]).then(() => {
        if (this.phase === 'CUTSCENE') {
          playBestClip(this.sceneActors.siris, ['Hit_React', 'Death_Collapse'], { loop: false });
          playBestClip(this.sceneActors.titan, ['Slash_U2D', 'Intro_Taunt'], { loop: false });
        }
      });
    }

    this.playCutscene(
      res.executionCutscene,
      () => {
        if (this.ui) {
          this._pendingBloodlineVow = res.nextBloodlineIntro || CUTSCENES.SCENE_02_BLOODLINE_VOW;
          this.phase = 'MODAL';
          this.ui.showScreen(UI_SCREENS.BLOODLINE_CARD, {
            yearsLater: res.generationalCard.yearsLater,
            bloodline: 1,
            note: 'Padre, vego vonzé — Father, I will avenge you!',
          });
          this._bloodlineVowStagePromise = (async () => {
            await this._prefetchUrlsParallel([
              CASTLE_NODES.NODE_01.modelPath,
              ...this._collectKnightLoadoutPaths(STARTER_LOADOUT),
            ]);
            if (this.phase === 'MODAL' || this.phase === 'CUTSCENE') {
              this.renderer.clearScene();
              this.renderer.setZoneByNode('NODE_01');
              this._syncBloodlineAtmosphere('NODE_01');
              const arenaAsset = await this._safeLoadGLB(CASTLE_NODES.NODE_01.modelPath);
              this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
              await this.spawnEquippedKnight([0, 0, 1.8], STARTER_LOADOUT, [0, 0, -2.5]);
              await this._finalizeSceneLoadAndWarmGPUAsync();
            }
          })();
        } else {
          return this.enterNode('NODE_01');
        }
      },
      {
        eye: [0.10, 1.48, 1.35],
        target: [0.0, 1.45, -0.10],
        fov: 34.0,
      }
    );
  }

  _showDiegeticThroneChoice() {
    this.phase = 'MODAL';
    const W = this._viewportWidth();
    const H = this._viewportHeight();
    const raidPos = this.renderer.camera.projectToViewport([0, 1.5, -2.0], W, H);
    const swordPos = this.renderer.camera.projectToViewport([-0.4, 0.15, 0.8], W, H);

    this.ui?.showScreen(UI_SCREENS.THRONE_CHOICE, {
      raidriarScreenX: raidPos.visible ? raidPos.x / W : 0.52,
      raidriarScreenY: raidPos.visible ? raidPos.y / H : 0.36,
      swordScreenX: swordPos.visible ? swordPos.x / W : 0.38,
      swordScreenY: swordPos.visible ? swordPos.y / H : 0.76,
    });
  }

  async _handleBattleVictory(fsmRewards) {
    const nodeId = this.slot.currentNodeId;
    this.slot.superMeter = this.combatFSM?.superMeter ?? 0;

    if (this.mpMatch) {
      this._lastDuelPerformanceReport =
        this.combatFSM?.getDuelPerformanceReport?.({ baseGold: 0 }) ?? null;
      const roundRes = this._resolveMultiplayerRoundOutcome('knight');
      await this._enterMultiplayerLobbyAfterRound(roundRes);
      return;
    }

    if (this.survivorSession) {
      const remHP = Math.max(1, this.combatFSM?.player.hp ?? this.slot.currentHP);
      const waveRes = this.survivorSession.completeWave({
        remainingPlayerHP: remHP,
        maxShieldHP: this.combatFSM?.player.maxShieldHP ?? 19,
      });
      this._lastDuelPerformanceReport =
        this.combatFSM?.getDuelPerformanceReport?.({ baseGold: waveRes.goldEarned ?? 0 }) ?? null;
      this.slot.currentHP = waveRes.persistentHP;
      const dist = distributeBattleXPToLoadout(this.slot, fsmRewards.totalXP);
      if (dist.levelUpSummary.fullHealTriggered) {
        this.survivorSession.persistentHP = dist.levelUpSummary.maxHP;
      }
      const survCs = this._recordDuelCareerVictory(this._lastDuelPerformanceReport);
      survCs.survivorBestWave = Math.max(
        survCs.survivorBestWave,
        waveRes.clearedWave ?? 0,
        this.slot.bestSurvivorWave ?? 0
      );
      this.slot.careerStats = normalizeCareerStats(survCs, this.slot);
      this._notifyAchievements(waveRes.unlockedAchievements);
      this._persist();

      this.phase = 'ARENA_PVP';
      this.ui?.showScreen(UI_SCREENS.ARENA_PVP, {
        subMode: 'SURVIVOR_BANNER',
        waveNumber: waveRes.clearedWave,
        knightHP: this.survivorSession.persistentHP,
        knightMaxHP: this.survivorSession.maxHP,
      });
      return;
    }

    if (nodeId === 'NODE_18' && this.rebirthPhase === 1) {
      const postZeroHP = Math.max(1, this.combatFSM?.player.hp ?? this.slot.currentHP);
      const zeroDuelReport =
        this.combatFSM?.getDuelPerformanceReport?.({ baseGold: fsmRewards.battleGoldDrop }) ?? null;
      this._lastDuelPerformanceReport = zeroDuelReport;
      distributeBattleXPToLoadout(this.slot, fsmRewards.totalXP);
      this.slot.gold += fsmRewards.battleGoldDrop + (zeroDuelReport?.flawlessBonusGold ?? 0);
      this.slot.currentHP = postZeroHP;
      this._recordDuelCareerVictory(zeroDuelReport);
      this._persist();

      this.rebirthPhase = 2;
      const totals = computePlayerTotals(this.slot);
      this.currentEncounterSpec = computeNodeEncounterSpec('NODE_18', this.slot, {
        playerMaxHP: totals.maxHP,
        playerBaseSlashDmg: totals.rawPhysicalDamage,
        phase: 2,
      });
      await this.spawnTitanActor(
        'titan_08',
        CASTLE_NODES.NODE_18.encounter.titanSpawnPos,
        0,
        CASTLE_NODES.NODE_18.encounter.playerCombatPos
      );

      this.playCutscene(CUTSCENES.SCENE_08B_ARCHARIN_REVEAL, () => {
        this.engageCurrentEncounter({ skipIntro: true, preserveAllState: true });
      });
      return;
    }

    this.slot.currentHP = Math.max(1, this.combatFSM?.player.hp ?? this.slot.currentHP);
    const xpCalc = computeBattleVictoryXP({
      titanLevel: this.currentEncounterSpec?.level ?? 1,
      battleDurationSec: this.combatFSM?.battleTimeSec ?? 20,
      overkillHits: this.combatFSM?.metrics.overkillHits ?? 0,
      maxComboTierReached: this.combatFSM?.comboTracker.maxComboTierReached ?? 0,
      shieldHPEnd: this.combatFSM?.player.shieldHP ?? 19,
      maxShieldHP: this.combatFSM?.player.maxShieldHP ?? 19,
      supersUsed: this.combatFSM?.metrics.supersUsed ?? 0,
      spellsCast: this.combatFSM?.metrics.magicsUsed ?? 0,
      xpBonusMultiplier: fsmRewards.xpGearMultiplier ?? 1.0,
    });
    const dist = distributeBattleXPToLoadout(this.slot, xpCalc.totalXP);
    const baseGoldEarned = computeBattleGoldDrop({
      titanLevel: this.currentEncounterSpec?.level ?? 1,
      overkillHits: this.combatFSM?.metrics.overkillHits ?? 0,
      bloodline: this.slot.bloodline,
      ngPlusCycle: this.slot.ngPlusCycle,
      goldPlusBonus: computePlayerTotals(this.slot).enchantments.goldBonus,
    });
    const duelReport = this.combatFSM
      ? this.combatFSM.getDuelPerformanceReport({ baseGold: baseGoldEarned })
      : computeDuelPerformanceReport({ baseGold: baseGoldEarned });
    const flawlessBonusGold = duelReport.flawlessBonusGold ?? 0;
    const goldEarned = baseGoldEarned + flawlessBonusGold;
    this._lastDuelPerformanceReport = duelReport;
    this.slot.gold += goldEarned;

    const nodeVictoryInfo = recordNodeVictory(this.slot, nodeId);
    if (nodeVictoryInfo.droppedItemId) {
      grantFreeItemDrop(this.slot, nodeVictoryInfo.droppedItemId);
    }
    this._recordDuelCareerVictory(duelReport);
    this._notifyAchievements(nodeVictoryInfo.unlockedAchievements);
    this._persist();

    const slotResults = dist.slotBreakdown.map((sb) => ({
      slot: sb.slot,
      itemName: ITEMS_BY_ID[sb.itemId]?.name || sb.itemId,
      xpGained: sb.absorbedXP,
      wastedXp: sb.discardedXP,
      pct: Math.round((sb.xpAfter / Math.max(1, sb.targetXP)) * 100),
      wasAlreadyMastered: sb.status === 'discarded_mastered',
      justMastered: sb.newlyMastered,
    }));

    const screenData = {
      baseXp: xpCalc.baseBattleXP,
      totalXp: xpCalc.totalXP,
      characterXpGained: dist.characterXPGained,
      baseGoldEarned,
      flawlessBonusGold,
      goldEarned,
      duelReport,
      modifiers: {
        speed: xpCalc.modifiers.speed,
        finishing: xpCalc.modifiers.finishing,
        shield: xpCalc.modifiers.shieldRemaining,
        super: xpCalc.modifiers.superUsed,
        magic: xpCalc.modifiers.magicUsed,
      },
      slotResults,
      newlyMasteredIds: dist.newlyMasteredIds,
      leveledUp: dist.levelUpSummary.levelsGained > 0,
      unspentStatPoints: this.slot.unspentSkillPoints,
    };

    if (this.ui && this._pendingGearTransfer?.mode === 'SHEATHE') {
      this.phase = 'VICTORY_SHEATHE';
      this._pendingVictoryModal = { remainSec: 0.95, screenData };
    } else {
      this.phase = 'MODAL';
      if (this.ui) {
        this.ui.showScreen(UI_SCREENS.VICTORY, screenData);
      }
    }
  }

  _handleBattleDefeat(defeatEvt = {}) {
    const nodeId = this.slot.currentNodeId;

    if (this.mpMatch) {
      const roundRes = this._resolveMultiplayerRoundOutcome('titan');
      this._enterMultiplayerLobbyAfterRound(roundRes);
      return;
    }

    if (this.survivorSession) {
      this.survivorSession.completeWave({ remainingPlayerHP: 0 });
      this.survivorSession = null;
      this.slot.currentHP = this.slot.maxHP;
      this._persist();
      this.phase = 'MODAL';
      this.ui?.showScreen(UI_SCREENS.DEFEAT, { isPrologueTutorial: false, isGodKing: false });
      return;
    }

    this._lastPrologueCounterHits = defeatEvt.counterHitsLanded ?? 0;
    this.phase = 'MODAL';
    this.ui?.showScreen(UI_SCREENS.DEFEAT, {
      isPrologueTutorial: nodeId === 'NODE_00',
      isGodKing: nodeId === 'NODE_11',
    });
  }

  async continueAfterVictoryModal() {
    this._pendingVictoryModal = null;
    this._flushPendingGearTransfer({ immediate: true });
    const nodeId = this.slot.currentNodeId;
    this.currentEncounterSpec = null;
    if (this.sceneActors.titan) {
      this.renderer.removeInstance(this.sceneActors.titan);
      this.sceneActors.titan = null;
    }

    if (nodeId === 'NODE_11') {
      const endB = completeGodKingVictory(this.slot, this._getWorldEnchantmentTiers());
      this._recordEndingUnlocked('ENDING_B');
      this._notifyAchievements(endB.unlockedAchievements);
      this._persist();
      this.renderer.hologramMode = 'BEACONS';
      this.playCutscene(endB.cutscene, () => {
        this.phase = 'MODAL';
        this.ui?.showScreen(UI_SCREENS.CREDITS, {
          endingId: 'ENDING_B',
          subtitle: 'THE GOD KING HAS FALLEN — THE INFINITY BLADE AWAITS IN THE STORE',
        });
      });
      return;
    }

    if (nodeId === 'NODE_18' && this.rebirthPhase === 2) {
      const endC = completeRebirthChamberVictory(this.slot);
      this._recordEndingUnlocked('ENDING_C');
      this._notifyAchievements(endC.unlockedAchievements);
      this._persist();
      this.renderer.hologramMode = 'EARTH_MOON';
      this.playCutscene(endC.cutscene, () => {
        this.phase = 'MODAL';
        this.ui?.showScreen(UI_SCREENS.CREDITS, {
          endingId: 'ENDING_C',
          subtitle: 'ALL GOOD THINGS... — PLANET EARTH & SHATTERED MOON TELEMETRY',
        });
      });
      return;
    }

    this.phase = 'EXPLORATION';
    this.renderer.camera.setState(CAMERA_STATES.EXPLORATION_RAIL);
    this._updateExplorationKnightPose();
    this._syncExplorationHUD();
    this.ui?.showScreen(UI_SCREENS.EXPLORATION, { nodeId });
  }

  async _applyStorePortraitFraming(equippedOverride = null, { changedSlot = null } = {}) {
    this._pendingGearTransfer = null;
    const useDedicatedStoreState = Boolean(CAMERA_STATES.STORE_PORTRAIT);
    const portraitPos = useDedicatedStoreState ? [0, 8.0, 0] : [0.33, 8.0, 0];
    const eq = equippedOverride || this.slot.equipped || STARTER_LOADOUT;
    this._syncWeaponTrailElement(eq?.weapon || null);
    const existingSiris = this.sceneActors.siris;
    const prevEq = existingSiris?._spawnedEquippedIds || null;

    let detectedSlot = changedSlot;
    if (!detectedSlot && prevEq && existingSiris?._inStorePortraitStage) {
      if ((eq.armor || 'arm_01') !== (prevEq.armor || 'arm_01')) detectedSlot = 'armor';
      else if ((eq.weapon || 'wpn_01') !== (prevEq.weapon || 'wpn_01')) detectedSlot = 'weapon';
      else if ((eq.shield || 'shd_01') !== (prevEq.shield || 'shd_01')) detectedSlot = 'shield';
      else if ((eq.helmet || 'hlm_01') !== (prevEq.helmet || 'hlm_01')) detectedSlot = 'helmet';
      else if ((eq.ring || null) !== (prevEq.ring || null)) detectedSlot = 'ring';
    }

    const canUpdateInPlace =
      Boolean(existingSiris && existingSiris._inStorePortraitStage && prevEq) &&
      (eq.armor || 'arm_01') === (prevEq.armor || 'arm_01');

    if (canUpdateInPlace) {
      existingSiris.visible = true;
      existingSiris.desiredIdleClip = 'Idle_Store_Portrait';
      if (existingSiris._gearStowedOnBack) {
        this._setKnightGearStowedOnBack(existingSiris, false, { smoothTransferSec: 0 });
      }
      const swapTasks = [];
      if ((eq.weapon || 'wpn_01') !== (prevEq.weapon || 'wpn_01')) {
        const wpnSpec = getEffectiveItemSpec(eq.weapon || 'wpn_01');
        swapTasks.push(
          this._safeLoadGLB(wpnSpec?.modelPath || `assets/models/equipment/${eq.weapon || 'wpn_01'}.glb`).then(
            (wpnAsset) => {
              const wInst = new GLTFInstance(wpnAsset);
              this._cacheOrigRootPose(wInst);
              existingSiris.attachEquipment('weapon', wInst);
            }
          )
        );
      }
      if ((eq.shield || 'shd_01') !== (prevEq.shield || 'shd_01')) {
        const shdSpec = getEffectiveItemSpec(eq.shield || 'shd_01');
        swapTasks.push(
          this._safeLoadGLB(shdSpec?.modelPath || `assets/models/equipment/${eq.shield || 'shd_01'}.glb`).then(
            (shdAsset) => {
              const sInst = new GLTFInstance(shdAsset);
              this._cacheOrigRootPose(sInst);
              existingSiris.attachEquipment('shield', sInst);
            }
          )
        );
      }
      if ((eq.helmet || 'hlm_01') !== (prevEq.helmet || 'hlm_01')) {
        const hlmSpec = getEffectiveItemSpec(eq.helmet || 'hlm_01');
        swapTasks.push(
          this._safeLoadGLB(hlmSpec?.modelPath || `assets/models/equipment/${eq.helmet || 'hlm_01'}.glb`).then(
            (hlmAsset) => {
              const hInst = new GLTFInstance(hlmAsset);
              existingSiris.attachEquipment('helmet', hInst);
            }
          )
        );
      }
      if (swapTasks.length > 0) {
        await Promise.all(swapTasks);
      }
      existingSiris._spawnedEquippedIds = {
        armor: eq.armor || 'arm_01',
        weapon: eq.weapon || 'wpn_01',
        shield: eq.shield || 'shd_01',
        helmet: eq.helmet || 'hlm_01',
        ring: eq.ring || null,
      };
      const yawRad = (this.storePortraitYawDeg * Math.PI) / 180;
      const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yawRad);
      existingSiris.setTransform(portraitPos, rot, 1.0);
      existingSiris.updateMatrices();
    } else {
      await this.spawnEquippedKnight(portraitPos, eq, [portraitPos[0], 8.0, 1.5]);
      const siris = this.sceneActors.siris;
      if (siris) {
        siris.visible = true;
        siris._inStorePortraitStage = true;
        siris.desiredIdleClip = 'Idle_Store_Portrait';
        this._setKnightGearStowedOnBack(siris, false, { smoothTransferSec: 0 });
        const yawRad = (this.storePortraitYawDeg * Math.PI) / 180;
        const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], yawRad);
        siris.setTransform(portraitPos, rot, 1.0);
      }
    }

    const siris = this.sceneActors.siris;
    if (siris) {
      siris.desiredIdleClip = 'Idle_Store_Portrait';
      if (detectedSlot === 'weapon') {
        this.renderer?.vfx?.clearTrail?.('player_sword');
        playBestClip(siris, ['Equip_Weapon_Flourish', 'Slash_D2U', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
        this._storeTrailRemainSec = Math.max(this._storeTrailRemainSec, 0.45);
        this.audio.playSFX('slash_whoosh', { weaponId: eq.weapon || 'wpn_01' });
      } else if (detectedSlot === 'shield') {
        playBestClip(siris, ['Equip_Shield_Brace', 'Block_Idle', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
        this.audio.playSFX('shield_block_thud');
      } else if (detectedSlot === 'armor') {
        playBestClip(siris, ['Equip_Armor_Flex', 'Intro_Taunt', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
        this.audio.playSFX('ui_equip');
      } else if (detectedSlot === 'helmet') {
        playBestClip(siris, ['Equip_Helm_Check', 'Intro_Taunt', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
      } else if (detectedSlot === 'ring') {
        playBestClip(siris, ['Equip_Ring_Check', 'Magic_Cast_Rune', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
        const ringElem = ITEMS_BY_ID[eq.ring]?.spells?.[0]?.spellId || 'fire';
        this.renderer.vfx.spawnElementalBurst(
          [siris.position[0] - 0.18, siris.position[1] + 1.25, siris.position[2] + 0.25],
          ringElem,
          22
        );
        this.audio.playSFX('magic_canvas_hum');
      } else if (detectedSlot === 'potion') {
        playBestClip(siris, ['Use_Potion_Drink', 'Equip_Ring_Check', 'Idle_Store_Portrait'], {
          loop: false,
          speed: 1.0,
          restart: true,
          crossFade: 0.10,
        });
        this.renderer.vfx.spawnElementalBurst(
          [siris.position[0], siris.position[1] + 1.35, siris.position[2] + 0.15],
          'heal',
          20
        );
      } else if (!canUpdateInPlace) {
        playBestClip(siris, ['Idle_Store_Portrait', 'Idle_Exploration', 'Idle_Combat'], {
          loop: true,
          speed: 0.75,
          restart: false,
        });
      }
    }

    this.renderer?.setStoreZoomMode?.(this.storeZoomMode);
    this.renderer.camera.setCombatAnchors(portraitPos, [portraitPos[0], 8.0, 2.5]);
    if (useDedicatedStoreState) {
      this.renderer.camera.setState(CAMERA_STATES.STORE_PORTRAIT, { snap: !canUpdateInPlace });
    } else {
      Vec3.set(this.renderer.camera.cutsceneEye, -0.03, 9.37, 1.52);
      Vec3.set(this.renderer.camera.cutsceneTarget, -0.03, 9.34, 0.0);
      this.renderer.camera.cutsceneFov = 36.0;
      this.renderer.camera.setState(CAMERA_STATES.CUTSCENE_SHOT, { snap: !canUpdateInPlace });
    }
    this.renderer.camera.update(0.001);
  }

  setStoreZoomMode(mode = STORE_ZOOM_MODES.HERO, { source = 'API', playSfx = false, syncUI = true } = {}) {
    const raw = String(mode || STORE_ZOOM_MODES.HERO).trim().toUpperCase();
    const nextMode = raw === 'FULL_BODY' || raw === 'FULL'
      ? STORE_ZOOM_MODES.FULL_BODY
      : STORE_ZOOM_MODES.HERO;
    this.storeZoomMode = nextMode;
    this.renderer?.setStoreZoomMode?.(nextMode);
    if (this.phase === 'STORE') {
      this.renderer?.camera?.update?.(0.001);
    }
    if (playSfx) {
      this.audio?.playSFX?.('ui_tap');
    }
    if (this.ui?.characterStoreUI?.state) {
      this.ui.characterStoreUI.state.storeZoomMode = nextMode;
    }
    if (syncUI) {
      if (this.ui?.characterStoreUI && this.phase === 'STORE') {
        this.ui.characterStoreUI.update({ storeZoomMode: nextMode });
      } else if (this.uiRoot && typeof this.uiRoot.querySelectorAll === 'function') {
        const isFull = nextMode === STORE_ZOOM_MODES.FULL_BODY;
        const btns = this.uiRoot.querySelectorAll('[data-store-zoom-toggle]');
        for (const btn of btns) {
          btn.classList?.toggle?.('is-full-body', isFull);
          btn.setAttribute?.('data-zoom-mode', nextMode);
          btn.textContent = isFull ? '🧍 FULL ARMOR' : '🔍 WAIST-UP';
        }
      }
    }
    this._lastStoreZoomChange = { mode: nextMode, source };
    return nextMode;
  }

  toggleStoreZoomMode({ explicitMode = null, source = 'TOGGLE', playSfx = true, syncUI = true } = {}) {
    const targetMode = explicitMode
      ? explicitMode
      : this.storeZoomMode === STORE_ZOOM_MODES.FULL_BODY
        ? STORE_ZOOM_MODES.HERO
        : STORE_ZOOM_MODES.FULL_BODY;
    return this.setStoreZoomMode(targetMode, { source, playSfx, syncUI });
  }

  _triggerImpactSubBoom(tier, weaponId = null) {
    const normTier = String(tier || SUB_BASS_IMPACT_TIERS.ULTRA).trim().toUpperCase().includes('RIPOSTE')
      ? SUB_BASS_IMPACT_TIERS.RIPOSTE
      : SUB_BASS_IMPACT_TIERS.ULTRA;
    let mixerSummary = null;
    let usedFallbackSfx = false;
    if (typeof this.audio?.playImpactSubBoom === 'function') {
      mixerSummary = this.audio.playImpactSubBoom(normTier, { weaponId }) || null;
    } else {
      usedFallbackSfx = true;
      this.audio?.playSFX?.(normTier === SUB_BASS_IMPACT_TIERS.ULTRA ? 'hit_ultra' : 'parry_break_chord', {
        pitchScale: normTier === SUB_BASS_IMPACT_TIERS.ULTRA ? 0.68 : 0.76,
        weaponId,
        subBoomFallback: true,
      });
    }
    const record = {
      tier: normTier,
      weaponId,
      usedFallbackSfx,
      mixerSummary,
      battleTimeSec: this.combatFSM?.battleTimeSec ?? 0,
    };
    this._lastImpactSubBoom = record;
    return record;
  }

  async openCharacterStore({ category = 'weapon', openOptions = false, returnScreen = UI_SCREENS.EXPLORATION } = {}) {
    this._closeAchievementsModal();
    this.returnScreenAfterStore = returnScreen;
    this.phase = 'STORE';
    this._driveLoadingScreen(true, {
      title: 'ARMORY & CHARACTER HUB',
      subtitle: 'PREPARING KNIGHT TURNTABLE',
      progressPct: 45,
    });
    try {
      await this._applyStorePortraitFraming(null);
      this._driveLoadingScreen(true, {
        title: 'ARMORY & CHARACTER HUB',
        subtitle: 'READY',
        progressPct: 85,
      });
    } finally {
      this._driveLoadingScreen(false, { progressPct: 100 });
    }

    this._syncCharacterStoreUI();
    this.ui?.showScreen(UI_SCREENS.CHARACTER_STORE, { category, openOptions });
  }

  _closeAchievementsModal() {
    if (!this.uiRoot || typeof this.uiRoot.querySelector !== 'function') return;
    const existing = this.uiRoot.querySelector('[data-achievements-modal]');
    if (existing) existing.remove();
  }

  openAchievementsModal() {
    if (!this.uiRoot || !this.uiRoot.ownerDocument) return null;
    this._closeAchievementsModal();

    const doc = this.uiRoot.ownerDocument;
    const unlockedMap = this.slot.unlockedAchievements || {};
    const allList = ALL_ACHIEVEMENT_IDS.map((id) => ACHIEVEMENTS_DB[id]).filter(Boolean);
    const unlockedCount = allList.filter((a) => Boolean(unlockedMap[a.id])).length;
    const totalPoints = allList.reduce((acc, a) => acc + (a.points || 0), 0);
    const earnedPoints = allList.reduce(
      (acc, a) => acc + (unlockedMap[a.id] ? (a.points || 0) : 0),
      0
    );

    const backdrop = doc.createElement('div');
    backdrop.className = 'ib-modal-backdrop ib-interactive';
    backdrop.setAttribute('data-achievements-modal', '1');
    backdrop.style.cssText = 'position:absolute;inset:0;z-index:950;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(4,8,14,0.82);pointer-events:auto;';

    const rowsHtml = allList
      .map((ach) => {
        const isUnlocked = Boolean(unlockedMap[ach.id]);
        const borderCol = isUnlocked ? 'rgba(238,196,98,0.65)' : 'rgba(115,130,145,0.32)';
        const titleCol = isUnlocked ? 'var(--ib-gold-bright)' : 'var(--ib-text-silver)';
        const badgeText = isUnlocked ? 'UNLOCKED' : (ach.secret ? 'SECRET' : 'LOCKED');
        const badgeCol = isUnlocked ? '#4ed16e' : '#8d9aa8';
        return `
          <div data-ach-id="${ach.id}" style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 12px;border-radius:8px;background:rgba(10,16,24,0.92);border:1px solid ${borderCol};">
            <div style="text-align:left;">
              <div style="font-family:var(--ib-font-display);font-size:0.88rem;color:${titleCol};">
                ${isUnlocked ? '🏆 ' : ''}${ach.title} <span style="font-size:0.7rem;opacity:0.7;">(${ach.patch})</span>
              </div>
              <div style="font-size:0.76rem;color:var(--ib-text-silver);margin-top:3px;">
                ${ach.description}
              </div>
            </div>
            <div style="text-align:right;white-space:nowrap;">
              <div style="font-family:var(--ib-font-num);font-weight:800;font-size:0.86rem;color:var(--ib-gold-bright);">${ach.points} G</div>
              <div style="font-size:0.66rem;font-weight:800;letter-spacing:0.06em;color:${badgeCol};">${badgeText}</div>
            </div>
          </div>
        `;
      })
      .join('');

    backdrop.innerHTML = `
      <div class="ib-panel ib-panel-gold ib-modal-card" style="width:min(640px,92vw);max-height:84vh;display:flex;flex-direction:column;gap:12px;padding:18px 20px;">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid rgba(238,196,98,0.38);padding-bottom:8px;">
          <div>
            <div style="font-family:var(--ib-font-display);font-size:1.15rem;color:var(--ib-gold-bright);letter-spacing:0.08em;">
              GAME CENTER ACHIEVEMENTS
            </div>
            <div style="font-size:0.76rem;color:var(--ib-text-silver);">
              Unlocked ${unlockedCount} / ${allList.length} • ${earnedPoints} / ${totalPoints} G
            </div>
          </div>
          <button class="ib-btn ib-btn-gold" data-ach-close>CLOSE</button>
        </div>
        <div style="display:grid;gap:8px;overflow-y:auto;max-height:58vh;padding-right:4px;">
          ${rowsHtml}
        </div>
      </div>
    `;

    const closeBtn = backdrop.querySelector('[data-ach-close]');
    closeBtn?.addEventListener('click', () => {
      this.audio?.playSFX?.('ui_tap');
      this._closeAchievementsModal();
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        this.audio?.playSFX?.('ui_tap');
        this._closeAchievementsModal();
      }
    });

    this.uiRoot.appendChild(backdrop);
    return backdrop;
  }

  _syncCharacterStoreUI() {
    if (!this.ui) return;
    const totals = syncSaveSlotState(this.slot);
    const unlockCtx = {
      ngPlusCycle: this.slot.ngPlusCycle,
      ...this.slot.unlockFlags,
    };

    const catalog = ALL_ITEMS.map((it) => ({
      ...getEffectiveItemSpec(it.id),
      category: it.slot,
      locked: !this.slot.itemProgress[it.id]?.owned && !isItemUnlockedInStore(it, unlockCtx),
    }));

    const masteryById = {};
    for (const it of ALL_ITEMS) {
      const rec = this.slot.itemProgress[it.id] || { xp: 0, masteryCount: 0, masteredCycle: -1 };
      const targetXp = getItemMasteryTargetXP(it, this.slot.ngPlusCycle);
      masteryById[it.id] = {
        xp: rec.masteredCycle === this.slot.ngPlusCycle ? targetXp : rec.xp,
        targetXp,
        masteredLevel: rec.masteredCycle === this.slot.ngPlusCycle ? (this.slot.ngPlusCycle + 1) : 0,
      };
    }

    const slotsSummary = this.saveSystem.listSlots().map((s) => ({
      slot: s.slotIndex + 1,
      label: s.exists
        ? `Slot ${s.slotIndex + 1} — BL ${s.bloodline} • LVL ${s.level} (${s.gold.toLocaleString()}G)`
        : `Slot ${s.slotIndex + 1} — Empty`,
    }));

    const careerStats = this.getCareerStats();

    this.ui.characterStoreUI.update({
      bloodline: this.slot.bloodline || 1,
      ngPlusCycle: this.slot.ngPlusCycle || 0,
      level: this.slot.level,
      xpCurrent: this.slot.currentLevelXP,
      xpNextLevel: xpRequiredForNextLevel(this.slot.level),
      gold: this.slot.gold,
      potions: (this.slot.potions?.full || 0) + (this.slot.potions?.small || 0),
      playerHP: this.survivorSession ? this.survivorSession.persistentHP : this.slot.currentHP,
      playerMaxHP: totals.maxHP,
      unspentStatPoints: this.slot.unspentSkillPoints,
      restatCount: this.slot.restatCount || 0,
      stats: totals.allocatedStats,
      totalStats: totals.totalStats,
      equipped: { ...this.slot.equipped },
      ownedIds: [...this.slot.ownedItems],
      masteryById,
      catalog,
      careerStats,
      activeSlot: this.activeSlotIndex + 1,
      saveSlotsSummary: slotsSummary,
      musicVolume: this.settings.musicVolume,
      sfxVolume: this.settings.sfxVolume,
      dodgeScale: this.settings.dodgeButtonScale,
      storeZoomMode: this.storeZoomMode,
      turntablePassthrough: true,
    });
  }

  async startSurvivorMode() {
    this.mpMatch = null;
    syncSaveSlotState(this.slot);
    this.survivorSession = new SurvivorArenaSession(this.slot, { seed: Date.now() & 0xffff });
    await this._launchNextSurvivorWave();
  }

  async _launchNextSurvivorWave() {
    if (!this.survivorSession) return;
    const navSeq = ++this._enterNodeSeq;
    this._transitionLock = true;
    try {
      const waveSpec = this.survivorSession.getCurrentWaveSpec();
      await this._prefetchUrlsParallel([
        CASTLE_NODES.ARENA_COLISEUM.modelPath,
        ...this._collectKnightLoadoutPaths(null),
        ...this._collectTitanLoadoutPaths(waveSpec.titanId),
      ]);
      if (this._enterNodeSeq !== navSeq || !this.survivorSession) return;

      this.slot.currentNodeId = 'ARENA_COLISEUM';
      this._syncWeaponTrailElement(null);
      this.renderer.clearScene();
      this.renderer.setZoneByNode('ARENA_COLISEUM');
      this._syncBloodlineAtmosphere('ARENA_COLISEUM');

      const arenaAsset = await this._safeLoadGLB(CASTLE_NODES.ARENA_COLISEUM.modelPath);
      this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
      await this.spawnEquippedKnight([0, 0, 1.8], null, [0, 0, -2.2]);
      await this.spawnTitanActor(waveSpec.titanId, [0, 0, -2.2], 0, [0, 0, 1.8]);
      this.renderer.evictUnusedAssets?.();

    const survivorWaveRate = Math.min(
      1.36,
      +(1.04 + 0.014 * Math.max(0, (waveSpec.wave ?? 1) - 1)).toFixed(3)
    );
    this.currentEncounterSpec = {
      nodeId: 'ARENA_COLISEUM',
      titanId: waveSpec.titanId,
      level: waveSpec.level,
      maxHP: waveSpec.maxHP,
      slashDamage: waveSpec.slashDamage,
      shieldDrain: 2,
      animRate: survivorWaveRate,
      isBoss: waveSpec.isMilestoneBoss,
      magicAndElementalImmune: false,
    };

      await this.engageCurrentEncounter({ skipIntro: true });
    } finally {
      if (this._enterNodeSeq === navSeq) {
        this._transitionLock = false;
      }
    }
  }

  async startMultiplayerMode({ autoStartRoundAsTitan = false } = {}) {
    this.survivorSession = null;
    syncSaveSlotState(this.slot);
    this.mpMatch = new MultiplayerArenaMatch(this.slot, { playerRole: 'titan' });
    this.mpUnlockedTiers = new Set([1]);
    this.mpLobbyCountdownSec = 0;

    if (autoStartRoundAsTitan) {
      await this._launchMultiplayerRound();
      return;
    }

    this.mpLobbyCountdownSec = 15.0;
    this.phase = 'ARENA_PVP';
    this._syncMultiplayerLobbyHUD();
  }

  async _enterMultiplayerLobbyAfterRound(roundRes) {
    this.combatFSM = null;
    this.arenaTitanCtrl = null;
    if (!this.mpMatch || roundRes?.matchOver) {
      this.mpLobbyCountdownSec = 0;
      await this.enterTitleScreen({ skipSplash: true });
      return;
    }
    this.mpLobbyCountdownSec = 15.0;
    this.phase = 'ARENA_PVP';
    this._syncMultiplayerLobbyHUD();
  }

  _syncMultiplayerLobbyHUD() {
    if (!this.ui || !this.mpMatch) return;
    const activeSpec = this.mpMatch.getActivePlayableTitanSpec();
    const roleUpper = this.mpMatch.playerRole === 'knight' ? 'KNIGHT' : 'TITAN';
    const arenaGold = this.mpMatch.playerRole === 'knight'
      ? this.mpMatch.knightGold
      : this.mpMatch.titanGold;

    this.ui.showScreen(UI_SCREENS.ARENA_PVP, {
      subMode: 'MP_LOBBY',
      roundNumber: this.mpMatch.round,
      playerRole: roleUpper,
      knightWins: this.mpMatch.knightWins,
      titanWins: this.mpMatch.titanWins,
      lobbyCountdownSec: Math.max(0, Math.ceil(this.mpLobbyCountdownSec || 15)),
      arenaGold,
      playableTitans: MP_PLAYABLE_TITANS.map((t) => {
        const isUnlocked = this.mpMatch.unlockedTitanIds.has(t.titanId) || t.unlockGold === 0;
        return {
          id: t.titanId,
          titanId: t.titanId,
          tier: t.tier,
          rig: t.rig,
          archetype: t.archetype,
          shortName: t.name,
          name: `${t.name} (Tier ${t.tier})`,
          cost: isUnlocked ? 0 : t.unlockGold,
          unlocked: isUnlocked,
        };
      }),
      selectedTitanId: activeSpec.titanId,
    });
  }

  _resolveMultiplayerRoundOutcome(winnerRole) {
    if (!this.mpMatch) return null;
    const playerRole = this.mpMatch.playerRole === 'knight' ? 'knight' : 'titan';
    const roundRes = this.mpMatch.recordRoundResult(winnerRole);
    const R = Math.max(1, Number(roundRes.roundResolved || this.mpMatch.round || 1));
    const playerWonRound = roundRes.winnerRole === playerRole;
    const playerArenaGoldEarned = playerWonRound
      ? Number(roundRes.winnerPayout || 0)
      : Number(roundRes.loserPayout || 0);

    const roundStipend = playerWonRound ? 120 + 40 * R : 90 + 30 * R;
    const matchBonus = roundRes.matchOver
      ? roundRes.matchWinner === playerRole
        ? 400
        : 200
      : 0;
    const campaignStipendGold = roundStipend + matchBonus;
    this.slot.gold = Math.max(0, (this.slot.gold ?? 0) + campaignStipendGold);

    const enriched = Object.freeze({
      ...roundRes,
      playerRole,
      playerWonRound,
      playerArenaGoldEarned,
      comebackGoldApplied: !playerWonRound,
      campaignStipendGold,
    });
    this._lastArenaPvpRoundResult = enriched;
    this._notifyAchievements(roundRes.unlockedAchievements || []);
    this._persist();
    return enriched;
  }

  getLastArenaPvpRoundResult() {
    return this._lastArenaPvpRoundResult;
  }

  getArenaAiTelemetry() {
    return { ...this._arenaAiTelemetry };
  }

  commandPlayableTitanSlash(dir8) {
    if (
      this.phase !== 'ARENA_PVP' ||
      this.mpMatch?.playerRole !== 'titan' ||
      !this.arenaTitanCtrl ||
      !this.combatFSM
    ) {
      return null;
    }
    if (
      this.combatFSM.state !== DUEL_STATES.NEUTRAL_STANDOFF &&
      this.combatFSM.state !== DUEL_STATES.TITAN_GUARD_DEFLECT
    ) {
      return null;
    }
    const sw = this.arenaTitanCtrl.commandSwipeAttack(dir8);
    if (!sw) return null;
    this.combatFSM.startTitanChain([sw]);
    this._lastPlayableTitanAction = {
      kind: sw.isChop ? 'HEAVY_CHOP' : 'LIGHT_SLASH',
      dir: dir8 & 7,
      speedPowerSlider: this.arenaTitanCtrl.speedPowerSlider,
      damageMultiplier: sw.damageMultiplier,
      blockBehavior: sw.blockBehavior,
      swing: sw,
    };
    this._syncArenaTitanHUD();
    return sw;
  }

  commandPlayableTitanDefense(kind = 'GUARD', side = 'BACK') {
    if (
      this.phase !== 'ARENA_PVP' ||
      this.mpMatch?.playerRole !== 'titan' ||
      !this.arenaTitanCtrl ||
      !this.combatFSM
    ) {
      return null;
    }
    if (
      this.combatFSM.state !== DUEL_STATES.NEUTRAL_STANDOFF &&
      this.combatFSM.state !== DUEL_STATES.TITAN_GUARD_DEFLECT
    ) {
      return null;
    }
    const normKind = String(kind || 'GUARD').trim().toUpperCase();
    this.arenaTitanCtrl.remainingPips = this.arenaTitanCtrl.maxPips;
    this.arenaTitanCtrl.timeSinceLastSwingSec = 0;
    this.arenaTitanCtrl.idleExhaustionRemainingSec = 4.0;

    if (normKind === 'EVADE' || normKind === 'DODGE' || normKind === 'STEPBACK') {
      const durationSec = 0.42;
      this.combatFSM.activeChain = [];
      this.combatFSM.chainIndex = 0;
      this.combatFSM.currentSwing = null;
      this.combatFSM._enterState(DUEL_STATES.TITAN_STEPBACK, durationSec);
      if (this.sceneActors.titan) {
        playBestClip(this.sceneActors.titan, ['Dodge_Stepback', 'Stepback', 'Idle_Combat'], {
          loop: false,
          speed: 1.05,
          restart: true,
        });
      }
      const action = {
        kind: 'EVADE',
        side: String(side || 'BACK').toUpperCase(),
        durationSec,
      };
      this._lastPlayableTitanAction = action;
      this._syncArenaTitanHUD();
      return action;
    }

    const durationSec = 0.55;
    this.combatFSM.activeChain = [];
    this.combatFSM.chainIndex = 0;
    this.combatFSM.currentSwing = null;
    this.combatFSM._enterState(DUEL_STATES.TITAN_GUARD_DEFLECT, durationSec);
    if (this.sceneActors.titan) {
      playBestClip(this.sceneActors.titan, ['Block_Idle', 'Parry_Deflect', 'Idle_Combat'], {
        loop: false,
        speed: 1.0,
        restart: true,
      });
    }
    const action = {
      kind: 'GUARD',
      side: 'CENTER',
      durationSec,
    };
    this._lastPlayableTitanAction = action;
    this._syncArenaTitanHUD();
    return action;
  }

  triggerPlayableTitanFurySpecial({ source = 'BUTTON' } = {}) {
    if (!this.arenaTitanCtrl || !this.combatFSM) return null;
    const tier = Math.max(0, Math.min(3, this.arenaTitanCtrl.furyTier ?? 0));
    if (tier < 1) return null;

    if (this.arenaTitanCtrl.remainingPips <= 0) {
      this.arenaTitanCtrl.remainingPips = 1;
    }
    const baseSwings = this.arenaTitanCtrl.activateFuryChain();
    if (!baseSwings || baseSwings.length === 0) return null;
    this.combatInput.superReady = false;

    const tierSpec = this.arenaTitanCtrl.tierSpec || {};
    const speedScalar = tierSpec.speedScalar || 1.0;
    const elem = tierSpec.chopElement || null;
    const elemBonus = tierSpec.chopElemBonus || 0;
    const titanActor = this.sceneActors.titan;
    const tPos = titanActor?.position || this.combatTitanAnchor || [0, 0, -1.2];
    const tGround = [tPos[0], (tPos[1] ?? 0) + 0.03, tPos[2]];
    const tSparkPos = [tPos[0], (tPos[1] ?? 0) + 1.35, tPos[2] + 0.35];

    let specialName = 'Fury Guard-Crush Bash';
    let shockwaveRadius = 1.65;
    let shockwaveColor = [1.0, 0.68, 0.18]; // Amber
    let shockwaveCount = 34;
    let speedMultiplier = 1.0;
    let punchStrength = 0.65;
    let swings = baseSwings;

    if (tier === 1) {
      specialName = 'Unblockable Guard-Crush Bash';
      shockwaveRadius = 1.65;
      shockwaveColor = [1.0, 0.68, 0.18];
      shockwaveCount = 34;
      speedMultiplier = 1.05;
      punchStrength = 0.66;
      swings = [
        {
          moveName: 'Fury T1 Unblockable Guard-Crush Bash',
          attackCategory: 'SHIELD_BASH',
          trajectory: 'Center',
          windupDurationSec: 0.68 / speedScalar,
          scratchable: false,
          parryable: false,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['LEFT', 'RIGHT'],
          damageMultiplier: 1.35,
          bonusElement: elem,
          bonusElementDamage: elemBonus,
          triggersBreakOnDefense: { parry: false, dodge: true, block: false },
          isFinalChainPip: true,
        },
      ];
    } else if (tier === 2) {
      specialName = 'Blazing Fury Flurry';
      shockwaveRadius = 1.85;
      shockwaveColor = [1.0, 0.48, 0.16];
      shockwaveCount = 42;
      speedMultiplier = 1.30;
      punchStrength = 0.86;
      swings = [
        {
          moveName: 'Blazing Fury Slash 1',
          attackCategory: 'WEAPON_LIGHT',
          trajectory: 'L -> R',
          windupDurationSec: 0.56 / (speedScalar * 1.30),
          furySpeedMult: 1.30,
          scratchable: false,
          parryable: false,
          blockBehavior: 'BLOCKABLE',
          shieldDrainPoints: 2,
          validDodges: ['LEFT'],
          damageMultiplier: 1.20,
          bonusElement: elem,
          bonusElementDamage: elemBonus,
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          isFinalChainPip: false,
        },
        {
          moveName: 'Blazing Fury Slash 2',
          attackCategory: 'WEAPON_LIGHT',
          trajectory: 'R -> L',
          windupDurationSec: 0.54 / (speedScalar * 1.30),
          furySpeedMult: 1.30,
          scratchable: false,
          parryable: false,
          blockBehavior: 'BLOCKABLE',
          shieldDrainPoints: 2,
          validDodges: ['RIGHT'],
          damageMultiplier: 1.30,
          bonusElement: elem,
          bonusElementDamage: elemBonus,
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          isFinalChainPip: false,
        },
        {
          moveName: 'Blazing Fury Finisher',
          attackCategory: 'WEAPON_HEAVY',
          isChop: true,
          trajectory: 'UL -> DR',
          windupDurationSec: 0.68 / (speedScalar * 1.30),
          furySpeedMult: 1.30,
          scratchable: false,
          parryable: false,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['LEFT'],
          damageMultiplier: 1.55,
          bonusElement: elem,
          bonusElementDamage: elemBonus,
          triggersBreakOnDefense: { parry: false, dodge: true, block: false },
          isFinalChainPip: true,
        },
      ];
    } else {
      specialName = 'Deathless Cataclysm Slam';
      shockwaveRadius = 2.2;
      shockwaveColor = [1.0, 0.14, 0.22];
      shockwaveCount = 54;
      speedMultiplier = 1.22;
      punchStrength = 1.18;
      swings = [
        {
          moveName: 'Deathless Cataclysm Cleave 1',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'R -> L',
          windupDurationSec: 0.54 / speedScalar,
          scratchable: false,
          parryable: false,
          blockBehavior: 'BLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['RIGHT'],
          damageMultiplier: 1.35,
          bonusElement: elem || 'drain',
          bonusElementDamage: Math.max(15, elemBonus),
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          isFinalChainPip: false,
        },
        {
          moveName: 'Deathless Cataclysm Bash 2',
          attackCategory: 'SHIELD_BASH',
          trajectory: 'Center',
          windupDurationSec: 0.64 / speedScalar,
          scratchable: false,
          parryable: false,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 3,
          validDodges: ['LEFT', 'RIGHT'],
          damageMultiplier: 1.45,
          bonusElement: elem || 'drain',
          bonusElementDamage: Math.max(15, elemBonus),
          triggersBreakOnDefense: { parry: false, dodge: false, block: false },
          isFinalChainPip: false,
        },
        {
          moveName: 'Deathless Cataclysm Overhead Slam',
          attackCategory: 'WEAPON_HEAVY',
          isChop: true,
          isHeavyOvercommit: true,
          trajectory: 'Up -> Down',
          windupDurationSec: 0.82 / speedScalar,
          scratchable: false,
          parryable: false,
          blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
          shieldDrainPoints: 4,
          validDodges: ['LEFT', 'RIGHT'],
          damageMultiplier: 1.85,
          bonusElement: elem || 'drain',
          bonusElementDamage: Math.max(22, elemBonus),
          triggersBreakOnDefense: { parry: false, dodge: true, block: false },
          isFinalChainPip: true,
        },
      ];
    }

    this._pvpTitanTrailRemainSec = Math.max(this._pvpTitanTrailRemainSec, 1.45);
    this._groundShockwavesTriggered += 1;
    this.renderer?.vfx?.spawnGroundShockwave?.(tGround, {
      radius: shockwaveRadius,
      color: shockwaveColor,
      count: shockwaveCount,
      duration: tier >= 3 ? 0.52 : 0.40,
    });
    this.renderer?.vfx?.spawnParrySparks?.(tSparkPos, [0, 0.65, 0.75], tier * 20);
    if (tier >= 3) {
      this.renderer?.vfx?.spawnElementalBurst?.(tSparkPos, 'drain');
      this.renderer?.triggerContactFlash?.(tSparkPos, 4.8, 1.1, 1.4);
    }
    this.audio?.playSFX?.('super_burst');
    this.renderer?.camera?.triggerImpactPunch?.({
      kind: `TITAN_FURY_T${tier}`,
      dirX: 0,
      slashVector: [0, -1],
      strength: punchStrength,
      intensity: punchStrength,
    });

    this.combatFSM.startTitanChain(swings);
    if (tier === 2 && titanActor) {
      titanActor.animSpeed = Math.max(titanActor.animSpeed || 1.0, 1.30);
    }

    const baseSlashDmg = Number(this.combatFSM.titan?.slashDamage || 65);
    const totalDamageMultiplier = +swings
      .reduce((acc, sw) => acc + Number(sw.damageMultiplier || 1.0), 0)
      .toFixed(4);
    const totalElemBonus = swings.reduce(
      (acc, sw) => acc + Number(sw.bonusElementDamage || 0),
      0
    );
    const estimatedRawDamage = Math.round(baseSlashDmg * totalDamageMultiplier + totalElemBonus);

    const summary = {
      tier,
      source,
      specialName,
      titanId: tierSpec.id || this.combatFSM.titan?.id || null,
      swingCount: swings.length,
      totalDamageMultiplier,
      estimatedRawDamage,
      shockwaveRadius,
      speedMultiplier,
      punchStrength,
    };
    this._lastTitanFurySpecial = summary;
    this._syncArenaTitanHUD();
    return summary;
  }

  async _launchMultiplayerRound() {
    if (!this.mpMatch) return;
    this._transitionLock = true;
    try {
      this.mpLobbyCountdownSec = 0;
      const titanTierSpec = this.mpMatch.getActivePlayableTitanSpec();
      await this._prefetchUrlsParallel([
        CASTLE_NODES.ARENA_COLISEUM.modelPath,
        ...this._collectKnightLoadoutPaths(null),
        ...this._collectTitanLoadoutPaths(titanTierSpec.titanId),
      ]);

      this.slot.currentNodeId = 'ARENA_COLISEUM';
      this.combatFSM = null;
      this.arenaTitanCtrl = null;
      this.sceneActors.arena = null;
      this.sceneActors.siris = null;
      this.sceneActors.titan = null;
      this._syncWeaponTrailElement(null);
      this.renderer.clearScene();
      this.renderer.setZoneByNode('ARENA_COLISEUM');
      this._syncBloodlineAtmosphere('ARENA_COLISEUM');

      const arenaAsset = await this._safeLoadGLB(CASTLE_NODES.ARENA_COLISEUM.modelPath);
      this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
      const titanSpec = getTitanById(titanTierSpec.titanId) || getTitanById('titan_01');
      const rigClass = titanSpec?.rigClass || titanTierSpec.rig || 'RIG_A_KNIGHT';
      const standoff = resolveCombatStandoffPositions('ARENA_COLISEUM', rigClass);
      await this.spawnEquippedKnight(standoff.playerPos, null, standoff.titanPos);
      await this.spawnTitanActor(titanTierSpec.titanId, standoff.titanPos, 0, standoff.playerPos);
      this.renderer.evictUnusedAssets?.();

      const isTitanRole = this.mpMatch.playerRole === 'titan';
      this.renderer.camera.setCombatAnchors(standoff.playerPos, standoff.titanPos, {
        rigClass,
        titanScale: titanSpec?.scale || 1.0,
        isTitanPvp: isTitanRole,
      });

      this.currentEncounterSpec = {
        nodeId: 'ARENA_COLISEUM',
        titanId: titanTierSpec.titanId,
        level: 12 + this.mpMatch.round * 6,
        maxHP: 1400 + titanTierSpec.tier * 350,
        slashDamage: 45 + titanTierSpec.attackBonus,
        elementalType: titanTierSpec.chopElement || null,
        elementalDamage: titanTierSpec.chopElemBonus || 0,
        shieldDrain: 2,
        animRate: titanTierSpec.speedScalar,
        isBoss: true,
        magicAndElementalImmune: false,
      };
      this.aiKnightCooldownSec = 0.55;
      this.aiKnightMagicCooldownSec = 1.15;
      this._arenaAiTelemetry = {
        parriesAttempted: 0,
        dodgesAttempted: 0,
        blocksAttempted: 0,
        magicCasts: 0,
        comboHitsAttempted: 0,
        guardProbesDeflected: 0,
      };
      this._lastPlayableTitanAction = null;
      await this.engageCurrentEncounter({ skipIntro: true });
    } finally {
      this._transitionLock = false;
    }
  }

  _bindUIActions() {
    this.ui.on('*', async (action, payload) => {
      switch (action) {
        case 'CYCLE_SAVE_SLOT': {
          this.activeSlotIndex = (this.activeSlotIndex + 1) % 5;
          this.settings = this.saveSystem.saveGlobalSettings({ activeSlotIndex: this.activeSlotIndex });
          this.slot = this.saveSystem.getOrCreateSlot(this.activeSlotIndex);
          syncSaveSlotState(this.slot);
          await this.enterTitleScreen({ skipSplash: true });
          break;
        }

        case 'START_CAMPAIGN': {
          if (this._transitionLock) break;
          this.survivorSession = null;
          this.mpMatch = null;
          if (!this.slot.prologueCompleted) {
            await this.enterNode('NODE_00', { autoEngage: true });
          } else {
            await this.enterNode(this.slot.currentNodeId || 'NODE_01');
          }
          break;
        }

        case 'START_SURVIVOR':
          if (this._transitionLock) break;
          await this.startSurvivorMode();
          break;

        case 'START_MULTIPLAYER':
          if (this._transitionLock) break;
          await this.startMultiplayerMode();
          break;

        case 'OPEN_ACHIEVEMENTS':
          this.openAchievementsModal();
          break;

        case 'CUTSCENE_COMPLETE': {
          this._restorePreCutsceneActorTransforms();
          const cb = this.postCutsceneCallback;
          this.postCutsceneCallback = null;
          if (cb) await cb();
          break;
        }

        case 'CREDITS_COMPLETE': {
          const endingId = payload.endingId;
          if (endingId === 'ENDING_A') {
            this.renderer.hologramMode = null;
            this.phase = 'MODAL';
            const genCard = formatGenerationalCard(this.slot.bloodline || 1, this.rng);
            this.ui.showScreen(UI_SCREENS.BLOODLINE_CARD, {
              yearsLater: genCard.yearsLater,
              bloodline: this.slot.bloodline,
              headline: genCard.headline,
              note: 'A new descendant rises against the Throne.',
            });
          } else {
            const canNgPlus = endingId === 'ENDING_C' && Boolean(this.slot.newGamePlusEligible);
            this.phase = 'MODAL';
            this.ui.showScreen(UI_SCREENS.HOLOGRAM_CONSOLE, {
              endingId,
              canStartNgPlus: canNgPlus,
              consoleScreenX: 0.50,
              consoleScreenY: 0.58,
            });
          }
          break;
        }

        case 'HOLOGRAM_PROCEED_NEXT_BLOODLINE': {
          this.renderer.hologramMode = null;
          if (payload.endingId === 'ENDING_C') {
            continueCurrentCycleAfterArcharin(this.slot, this._getWorldEnchantmentTiers());
            this._persist();
          }
          this.phase = 'MODAL';
          const genCard = formatGenerationalCard(this.slot.bloodline || 1, this.rng);
          this.ui.showScreen(UI_SCREENS.BLOODLINE_CARD, {
            yearsLater: genCard.yearsLater,
            bloodline: this.slot.bloodline,
            headline: genCard.headline,
          });
          break;
        }

        case 'START_NEW_GAME_PLUS': {
          this.renderer.hologramMode = null;
          startBloodlineNewGamePlus(this.slot);
          for (const it of ALL_ITEMS) {
            const rec = this.slot.itemProgress[it.id];
            rec.owned = Boolean(it.starter);
            rec.xp = 0;
          }
          syncSaveSlotState(this.slot);
          this._persist();
          this.phase = 'MODAL';
          this.ui.showScreen(UI_SCREENS.BLOODLINE_CARD, {
            yearsLater: 20,
            bloodline: 1,
            note: `NewGame+${this.slot.ngPlusCycle}: Level & Stats Kept — Re-Master Gear (Item^${this.slot.ngPlusCycle + 1})!`,
          });
          break;
        }

        case 'BLOODLINE_CARD_COMPLETE': {
          if (this._transitionLock) break;
          if (this._pendingBloodlineVow) {
            const vowScene = this._pendingBloodlineVow;
            this._pendingBloodlineVow = null;
            this._transitionLock = true;
            this._setTransitionLoadingPill(true);
            try {
              if (this._bloodlineVowStagePromise) {
                await this._bloodlineVowStagePromise;
                this._bloodlineVowStagePromise = null;
              } else if (!this.sceneActors.arena || !this.sceneActors.siris) {
                await this._prefetchUrlsParallel([
                  CASTLE_NODES.NODE_01.modelPath,
                  ...this._collectKnightLoadoutPaths(STARTER_LOADOUT),
                ]);
                this.renderer.clearScene();
                this.renderer.setZoneByNode('NODE_01');
                this._syncBloodlineAtmosphere('NODE_01');
                const arenaAsset = await this._safeLoadGLB(CASTLE_NODES.NODE_01.modelPath);
                this.sceneActors.arena = this.renderer.spawnInstance(arenaAsset);
                await this.spawnEquippedKnight([0, 0, 1.8], STARTER_LOADOUT, [0, 0, -2.5]);
                this.renderer.evictUnusedAssets?.();
              }
            } finally {
              this._transitionLock = false;
              this._setTransitionLoadingPill(false);
            }
            this.playCutscene(
              vowScene,
              async () => {
                await this.enterNode('NODE_01');
              },
              {
                eye: [-0.85, 1.55, 3.65],
                target: [0.0, 1.42, 1.80],
                fov: 40.0,
              }
            );
          } else {
            await this.enterNode('NODE_01');
          }
          break;
        }

        case 'PAN_EXPLORATION_CAMERA': {
          this.panExplorationCamera(payload.deltaYawDeg || 0, payload.deltaPitchDeg || 0);
          break;
        }

        case 'SELECT_PATH_NODE': {
          if (
            this._transitionLock ||
            !payload?.targetNodeId ||
            payload.targetNodeId === this.slot?.currentNodeId
          ) {
            break;
          }
          advanceToCastleNode(this.slot, payload.targetNodeId);
          this._persist();
          await this.enterNode(payload.targetNodeId);
          break;
        }

        case 'COLLECT_WORLD_LOOT': {
          this.handleCollectWorldLoot(payload.lootId, payload.kind);
          break;
        }

        case 'ENGAGE_TITAN': {
          await this.engageCurrentEncounter();
          break;
        }

        case 'OPEN_CHARACTER_HUB': {
          await this.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
          break;
        }

        case 'CLOSE_CHARACTER_HUB': {
          if (this.returnScreenAfterStore === UI_SCREENS.ARENA_PVP && this.survivorSession) {
            this.phase = 'ARENA_PVP';
            this.ui.showScreen(UI_SCREENS.ARENA_PVP, {
              subMode: 'SURVIVOR_BANNER',
              waveNumber: Math.max(1, this.survivorSession.wave - 1),
              knightHP: this.survivorSession.persistentHP,
              knightMaxHP: this.survivorSession.maxHP,
            });
          } else {
            await this.enterNode(this.slot.currentNodeId || 'NODE_01', { skipWalk: true });
          }
          break;
        }

        case 'ROTATE_KNIGHT_TURNTABLE': {
          const deltaDeg = (payload.deltaRad || 0) * (180 / Math.PI);
          this.storePortraitYawDeg += deltaDeg;
          this.renderer.camera.turntableYawDeg += deltaDeg;
          if (this.phase === 'STORE' && this.sceneActors.siris) {
            const pos = this.sceneActors.siris.position;
            const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], (this.storePortraitYawDeg * Math.PI) / 180);
            this.sceneActors.siris.setTransform(pos, rot, 1.0);
          }
          break;
        }

        case 'TOGGLE_STORE_ZOOM':
        case 'SET_STORE_ZOOM':
        case 'STORE_ZOOM_TOGGLE': {
          this._storeZoomHandledByUiActionStamp = true;
          Promise.resolve().then(() => {
            this._storeZoomHandledByUiActionStamp = false;
          });
          const explicit = payload?.mode || payload?.storeZoomMode || null;
          if (explicit) {
            this.setStoreZoomMode(explicit, { source: action, playSfx: false, syncUI: false });
          } else {
            this.toggleStoreZoomMode({ source: action, playSfx: false, syncUI: false });
          }
          break;
        }

        case 'PREVIEW_STORE_ITEM': {
          const item = ITEMS_BY_ID[payload.itemId];
          if (item) {
            const slotKey = item.slot || item.category || payload.category || 'weapon';
            const previewEq = { ...this.slot.equipped, [slotKey]: item.id };
            await this._applyStorePortraitFraming(previewEq, { changedSlot: slotKey });
          }
          break;
        }

        case 'BUY_ITEM': {
          syncSaveSlotState(this.slot);
          const itemSpec = ITEMS_BY_ID[payload.itemId];
          const slotKey = itemSpec?.slot || itemSpec?.category || null;
          const res = buyStoreItem(this.slot, payload.itemId, { autoEquip: true });
          if (res.ok) {
            const isArmor = slotKey === 'armor';
            if (this.survivorSession) {
              const tot = computePlayerTotals(this.slot);
              this.survivorSession.applyMaxHPUpgradeDelta(tot.maxHP, isArmor);
            }
            this.syncEquippedWeaponTrail();
            this._persist();
            await this._applyStorePortraitFraming(null, { changedSlot: slotKey });
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'SELL_ITEM': {
          syncSaveSlotState(this.slot);
          const res = sellInventoryItem(this.slot, payload.itemId);
          if (res.ok) {
            this.syncEquippedWeaponTrail();
            this._persist();
            await this._applyStorePortraitFraming(null);
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'EQUIP_ITEM': {
          syncSaveSlotState(this.slot);
          const itemSpec = ITEMS_BY_ID[payload.itemId];
          const slotKey = itemSpec?.slot || itemSpec?.category || payload.category || null;
          const res = equipItem(this.slot, payload.itemId, { fullHealOnArmorChange: false });
          if (res.ok) {
            this.syncEquippedWeaponTrail();
            this._persist();
            if (this.phase === 'STORE') {
              await this._applyStorePortraitFraming(null, { changedSlot: slotKey });
              this._syncCharacterStoreUI();
            }
          }
          break;
        }

        case 'INSTANT_MASTER_ITEM': {
          syncSaveSlotState(this.slot);
          const res = masterItemWithGold(this.slot, payload.itemId);
          if (res.ok) {
            if (this.survivorSession && res.levelUpSummary.fullHealTriggered) {
              this.survivorSession.persistentHP = res.levelUpSummary.maxHP;
            }
            this._persist();
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'ALLOCATE_STAT_POINT': {
          syncSaveSlotState(this.slot);
          const res = allocateSkillPoint(this.slot, payload.stat, 1);
          if (res.ok) {
            if (this.survivorSession && payload.stat === 'health') {
              this.survivorSession.applyMaxHPUpgradeDelta(res.totals.maxHP, false);
            }
            this._persist();
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'RESPEC_STATS': {
          syncSaveSlotState(this.slot);
          const res = resetAllocatedStats(this.slot);
          if (res.ok) {
            this._persist();
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'USE_POTION_OUT_OF_COMBAT': {
          syncSaveSlotState(this.slot);
          const pType = (this.slot.potions?.full || 0) > 0 ? 'full' : 'small';
          const res = useHealthPotion(this.slot, pType, false);
          if (res.ok) {
            if (this.survivorSession) {
              this.survivorSession.persistentHP = this.slot.currentHP;
            }
            this._persist();
            if (this.phase === 'STORE') {
              await this._applyStorePortraitFraming(null, { changedSlot: 'potion' });
            }
            this._syncCharacterStoreUI();
          }
          break;
        }

        case 'DODGE_LEFT_DOWN':
          if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
            this.commandPlayableTitanDefense('EVADE', 'LEFT');
          } else {
            this.combatFSM?.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
          }
          break;
        case 'DODGE_LEFT_UP':
          if (!(this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan')) {
            this.combatFSM?.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
          }
          break;
        case 'DODGE_RIGHT_DOWN':
          if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
            this.commandPlayableTitanDefense('EVADE', 'RIGHT');
          } else {
            this.combatFSM?.handleIntent({ type: 'DODGE_START', side: 'RIGHT' });
          }
          break;
        case 'DODGE_RIGHT_UP':
          if (!(this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan')) {
            this.combatFSM?.handleIntent({ type: 'DODGE_END', side: 'RIGHT' });
          }
          break;
        case 'BLOCK_DOWN':
          if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
            this.commandPlayableTitanDefense('GUARD', 'CENTER');
          } else {
            this.combatFSM?.handleIntent({ type: 'BLOCK_START' });
          }
          break;
        case 'BLOCK_UP':
          if (!(this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan')) {
            this.combatFSM?.handleIntent({ type: 'BLOCK_END' });
          }
          break;
        case 'TRIGGER_SUPER':
          if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
            this.triggerPlayableTitanFurySpecial({ source: 'HUD_SUPER_BTN' });
          } else {
            this.combatFSM?.handleIntent({ type: 'SUPER_TAP' });
          }
          break;
        case 'TITAN_GUARD':
          this.commandPlayableTitanDefense('GUARD', 'CENTER');
          break;
        case 'TITAN_EVADE':
          this.commandPlayableTitanDefense('EVADE', payload?.side || 'BACK');
          break;
        case 'OPEN_MAGIC_CANVAS':
          this.combatFSM?.handleIntent({ type: 'MAGIC_TAP' });
          this._syncCombatHUD();
          break;
        case 'SUBMIT_MAGIC_RUNE_STROKES': {
          if (!this.combatFSM) break;
          const convertedStrokes = (payload.strokes || []).map((st) =>
            st.map((p) => ({ x: p.x, yUp: 640 - p.y }))
          );
          const allowed = this.combatFSM.magicController.getAllowedSpellIds();
          const evalRes = this.runeRecognizer.recognize(convertedStrokes, allowed);
          const castRes = this.combatFSM.magicController._finalizeEvaluation(evalRes);
          this.combatFSM._resolveMagicCanvasResult(castRes);
          this._syncCombatHUD();
          break;
        }
        case 'TAP_STAB_RETICLE':
          this.combatFSM?.handleIntent({ type: 'STAB_KEY_TAP' });
          break;
        case 'TAP_SWORD_CLASH':
          this.combatFSM?.handleIntent({ type: 'CLASH_TAP' });
          break;
        case 'PAUSE_COMBAT':
          this.combatPaused = true;
          break;
        case 'RESUME_COMBAT':
          this.combatPaused = false;
          break;
        case 'RETURN_TO_TITLE':
          this.combatPaused = false;
          await this.enterTitleScreen({ skipSplash: true });
          break;

        case 'THRONE_CHOICE_JOIN': {
          this.combatFSM?.chooseRaidriarJoin();
          const joinRes = resolveGodKingMidFightChoice(
            this.slot,
            'CHOICE_JOIN_RAIDRIAR',
            this._getWorldEnchantmentTiers()
          );
          this._recordEndingUnlocked('ENDING_A');
          this._notifyAchievements(joinRes.unlockedAchievements);
          this._persist();
          this.playCutscene(joinRes.cutscene, () => {
            this.phase = 'MODAL';
            this.ui.showScreen(UI_SCREENS.CREDITS, {
              endingId: 'ENDING_A',
              subtitle: 'NOT IN KANSAS — SERVANT OF THE GOD KING',
            });
          });
          break;
        }

        case 'THRONE_CHOICE_FIGHT': {
          const refRes = resolveGodKingMidFightChoice(
            this.slot,
            'CHOICE_RECLAIM_SWORD',
            this._getWorldEnchantmentTiers()
          );
          this.playCutscene(refRes.cutscene, () => {
            this.combatFSM?.chooseReclaimFallenSword();
            this.phase = 'COMBAT';
            this.ui.showScreen(UI_SCREENS.COMBAT, {
              nodeId: 'NODE_11',
              titanId: 'titan_07',
            });
          });
          break;
        }

        case 'VICTORY_OPEN_STATS':
          await this.continueAfterVictoryModal();
          if (this.phase === 'EXPLORATION') {
            await this.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
          }
          break;

        case 'VICTORY_CONTINUE':
          await this.continueAfterVictoryModal();
          break;

        case 'DEFEAT_RESTART_BATTLE':
          if (this.slot.currentNodeId === 'NODE_00') {
            await this.enterNode('NODE_00', { autoEngage: true, skipIntro: true });
          } else {
            this.slot.currentHP = this.slot.maxHP;
            await this.engageCurrentEncounter({ skipIntro: true });
          }
          break;

        case 'PROLOGUE_ENTER_NEGATIVE_BLOODLINE': {
          const negRes = triggerNegativeBloodlineFromPrologue(this.slot, {
            landedCounterHitsInTutorial: this._lastPrologueCounterHits || 0,
            selectedRestartCastle: true,
          });
          syncSaveSlotState(this.slot);
          this._notifyAchievements(negRes.unlockedAchievements);
          this._persist();
          await this.enterNode('NODE_01');
          break;
        }

        case 'DEFEAT_NEXT_BLOODLINE': {
          const deathRes = handlePlayerDeath(this.slot, this._getWorldEnchantmentTiers());
          syncSaveSlotState(this.slot);
          this._notifyAchievements(deathRes.unlockedAchievements);
          this._persist();
          this.playCutscene(deathRes.deathCutscene, () => {
            this.phase = 'MODAL';
            this.ui.showScreen(UI_SCREENS.BLOODLINE_CARD, {
              yearsLater: deathRes.generationalCard.yearsLater,
              bloodline: deathRes.newBloodline,
            });
          });
          break;
        }

        case 'SET_MUSIC_VOLUME':
          this.settings = this.saveSystem.saveGlobalSettings({ musicVolume: payload.value });
          this.audio.setMusicVolume(payload.value);
          break;
        case 'SET_SFX_VOLUME':
          this.settings = this.saveSystem.saveGlobalSettings({ sfxVolume: payload.value });
          this.audio.setSFXVolume(payload.value);
          break;
        case 'SET_DODGE_BUTTON_SCALE':
          this.settings = this.saveSystem.saveGlobalSettings({ dodgeButtonScale: payload.value });
          this.combatInput.setDodgeSizeScale(payload.value);
          this.ui.setDodgeButtonScale(payload.value);
          break;
        case 'ACCESSIBILITY_CHANGED':
        case 'ACCESSIBILITY_OPTIONS_CHANGED':
        case 'SET_ACCESSIBILITY_OPTIONS':
        case 'INPUT_COMFORT_CHANGED':
        case 'SET_INPUT_COMFORT':
          if (!this._syncingUiAccessibility) {
            this.setAccessibilityAndInputOptions(payload || {}, {
              fromUI:
                action === 'ACCESSIBILITY_CHANGED' ||
                action === 'ACCESSIBILITY_OPTIONS_CHANGED' ||
                action === 'SET_ACCESSIBILITY_OPTIONS',
            });
          }
          break;
        case 'SET_REDUCED_MOTION':
        case 'SET_REDUCED_MOTION_SCALE':
          this.setAccessibilityAndInputOptions({
            reducedMotionScale: payload?.reducedMotionScale ?? payload?.scale ?? payload?.value,
          });
          break;
        case 'SET_COLORBLIND_MODE':
          this.setAccessibilityAndInputOptions({
            colorblindMode: payload?.colorblindMode ?? payload?.mode ?? payload?.value,
          });
          break;
        case 'SET_SUBTITLE_SIZE':
          this.setAccessibilityAndInputOptions({
            subtitleSize: payload?.subtitleSize ?? payload?.size ?? payload?.value,
          });
          break;
        case 'SET_SWIPE_SENSITIVITY':
          this.setAccessibilityAndInputOptions({
            swipeSensitivity: payload?.swipeSensitivity ?? payload?.multiplier ?? payload?.value,
          });
          break;
        case 'SET_GAMEPAD_DEADZONE':
        case 'SET_STICK_DEADZONE':
          this.setAccessibilityAndInputOptions({
            stickDeadzone: payload?.stickDeadzone ?? payload?.deadzone ?? payload?.value,
            flickThreshold: payload?.flickThreshold,
            rumbleEnabled: payload?.rumbleEnabled,
          });
          break;
        case 'SET_GAMEPAD_FLICK_THRESHOLD':
          this.setAccessibilityAndInputOptions({
            flickThreshold: payload?.flickThreshold ?? payload?.value,
          });
          break;
        case 'SET_RUMBLE_ENABLED':
        case 'SET_HAPTIC_RUMBLE':
          this.setAccessibilityAndInputOptions({
            rumbleEnabled: payload?.rumbleEnabled ?? payload?.enabled ?? payload?.value,
          });
          break;
        case 'SWITCH_SAVE_SLOT': {
          const newIdx = Math.max(0, Math.min(4, (payload.slot || 1) - 1));
          this.activeSlotIndex = newIdx;
          this.settings = this.saveSystem.saveGlobalSettings({ activeSlotIndex: newIdx });
          this.slot = this.saveSystem.getOrCreateSlot(newIdx);
          syncSaveSlotState(this.slot);
          this._loadCareerStatsForSlot(newIdx, this.slot);
          await this.enterTitleScreen({ skipSplash: true });
          break;
        }
        case 'RESTART_BLOODLINE_ONE':
          restartBloodlineOne(this.slot, this._getWorldEnchantmentTiers());
          syncSaveSlotState(this.slot);
          this._persist();
          await this.enterNode('NODE_01');
          break;
        case 'REPLAY_TUTORIAL':
          await this.enterNode('NODE_00', { autoEngage: true });
          break;
        case 'OPEN_CREDITS':
          this.phase = 'MODAL';
          this.ui.showScreen(UI_SCREENS.CREDITS, { endingId: 'CREDITS_VIEW' });
          break;

        case 'SURVIVOR_OPEN_STORE':
          await this.openCharacterStore({ returnScreen: UI_SCREENS.ARENA_PVP });
          break;
        case 'SURVIVOR_NEXT_WAVE':
          await this._launchNextSurvivorWave();
          break;
        case 'ARENA_SELECT_TITAN': {
          if (this.mpMatch) {
            const selRes = this.mpMatch.selectPlayableTitan(payload.titanId);
            if (selRes.unlocked && selRes.titanSpec) {
              this.mpUnlockedTiers.add(selRes.titanSpec.tier);
              const legacySpec = ARENA_PLAYABLE_TITANS.find((t) => t.titanId === payload.titanId);
              if (legacySpec) {
                this.mpUnlockedTiers.add(legacySpec.tier);
              }
            }
            this._syncMultiplayerLobbyHUD();
          }
          break;
        }
        case 'ARENA_SWITCH_ROLE': {
          if (this.mpMatch) {
            this.mpMatch.playerRole = String(payload.role || 'TITAN').toLowerCase();
            this._syncMultiplayerLobbyHUD();
          }
          break;
        }
        case 'ARENA_START_ROUND':
          await this._launchMultiplayerRound();
          break;
        case 'TITAN_SET_SPEED_POWER':
          this.arenaTitanCtrl?.setSlider(payload.value);
          break;
        case 'TITAN_SPECIAL':
        case 'TITAN_ACTIVATE_SPECIAL':
        case 'TITAN_TRIGGER_FURY_COMBO': {
          this.triggerPlayableTitanFurySpecial({ source: action });
          break;
        }
        case 'TITAN_TAP_FURY_SKULL': {
          if (this.arenaTitanCtrl && this.combatFSM) {
            const sk = this.arenaTitanCtrl.activeSkulls.find((s) => s.id === payload.skullId);
            if (sk) {
              const pop = this.arenaTitanCtrl.tapSkull(sk.x, sk.yUp);
              this.combatInput.superReady = (this.arenaTitanCtrl.furyTier ?? 0) >= 1;
              if (pop.popped && this.combatFSM.state === DUEL_STATES.BREAK_STUN_WINDOW) {
                this.combatFSM.stateTimerSec = Math.max(0.1, this.combatFSM.stateTimerSec - pop.stunReductionSec);
              }
            }
          }
          break;
        }
        default:
          break;
      }
    });
  }

  _bindViewportAnd3DPicking(canvas) {
    const doc = canvas.ownerDocument || globalThis.document;
    const win = doc?.defaultView || globalThis.window;

    const rawUnbindCanvasInput = this.combatInput.attachDOMListeners(canvas, win);
    const onLiveKeyDown = (e) => {
      if (e?.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      this.audio?.unlockAudio?.();
      this._setLiveInputMode('KEYBOARD');
    };
    const onCapturePointerOrTouch = (e) => {
      this.audio?.unlockAudio?.();
      if (e?.pointerType === 'touch' || e?.type === 'touchstart') {
        this._setLiveInputMode('TOUCH');
      }
    };
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('keydown', onLiveKeyDown);
      win.addEventListener('pointerdown', onCapturePointerOrTouch, { capture: true, passive: true });
      win.addEventListener('touchstart', onCapturePointerOrTouch, { capture: true, passive: true });
    }
    this._unbindCanvasInput = () => {
      rawUnbindCanvasInput?.();
      if (win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('keydown', onLiveKeyDown);
        win.removeEventListener('pointerdown', onCapturePointerOrTouch, { capture: true });
        win.removeEventListener('touchstart', onCapturePointerOrTouch, { capture: true });
      }
    };

    this.combatInput.onIntent = (intent) => {
      if (!intent) return;
      if (intent.fromKeyboard || intent.fromKey || intent.fromRightMouse) {
        this._setLiveInputMode('KEYBOARD');
      }

      if (intent.type === 'PAUSE_TAP') {
        if (this.uiRoot?.querySelector?.('[data-achievements-modal]')) {
          this._closeAchievementsModal();
          return;
        }
        if (this.phase === 'STORE') {
          this.ui?.emit?.('CLOSE_CHARACTER_HUB', {});
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM) {
          if (this.combatFSM.state === DUEL_STATES.MAGIC_RUNE_CANVAS && !this.combatPaused) {
            this.combatFSM._resolveMagicCanvasResult({ outcome: 'FIZZLE' });
            this._syncCombatHUD();
            return;
          }
          this.combatPaused = !this.combatPaused;
          this.audio?.playSFX?.('ui_tap');
          if (this.ui?.combatHUD) {
            this.ui.combatHUD.pauseModalOpen = this.combatPaused;
            this.ui.combatHUD._syncDOM?.();
          }
        }
        return;
      }

      if (
        intent.type === 'SUPER_TAP' &&
        intent.fallbackMagicTap &&
        this.phase === 'COMBAT' &&
        this.combatFSM &&
        this.combatFSM.superMeter < 100 &&
        this.combatFSM.magicController?.isReady?.()
      ) {
        intent.type = 'MAGIC_TAP';
      }

      if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan' && this.arenaTitanCtrl) {
        if (
          intent.type === 'SUPER_TAP' ||
          (intent.type === 'BLOCK_START' && this.combatInput.heldKeys?.has?.('Space'))
        ) {
          this.triggerPlayableTitanFurySpecial({ source: 'SPACE_KEY' });
          return;
        }
        if (intent.type === 'SLASH_SWIPE') {
          this.commandPlayableTitanSlash(intent.dir);
          return;
        }
        if (intent.type === 'BLOCK_START') {
          this.commandPlayableTitanDefense('GUARD', 'CENTER');
          return;
        }
        if (intent.type === 'DODGE_START') {
          this.commandPlayableTitanDefense('EVADE', intent.side || 'BACK');
          return;
        }
        if (intent.type === 'BLOCK_END' || intent.type === 'DODGE_END') {
          return;
        }
      }
    };

    const onWheel = (e) => {
      if (this.phase === 'EXPLORATION') {
        if (e.cancelable) e.preventDefault();
        this.panExplorationCamera(-(e.deltaX || 0) * 0.14, -(e.deltaY || 0) * 0.10);
      } else if (this.phase === 'STORE') {
        if (e.target?.closest?.('.ib-inv-carousel, .ib-modal-card')) return;
        const dx = Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0) ? e.deltaX : e.deltaY;
        if (Math.abs(dx) > 0.2) {
          if (e.cancelable) e.preventDefault();
          this.storePortraitYawDeg += dx * 0.25;
          this.renderer.camera.turntableYawDeg += dx * 0.25;
          if (this.sceneActors.siris) {
            const pos = this.sceneActors.siris.position;
            const rot = Quat.setAxisAngle(
              Quat.create(),
              [0, 1, 0],
              (this.storePortraitYawDeg * Math.PI) / 180
            );
            this.sceneActors.siris.setTransform(pos, rot, 1.0);
          }
        }
      }
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    if (this.uiRoot && typeof this.uiRoot.addEventListener === 'function') {
      this.uiRoot.addEventListener('wheel', onWheel, { passive: false });
    }

    let storeDragX = null;
    canvas.addEventListener('pointerdown', (e) => {
      this.audio.unlockAudio();
      if (e?.pointerType === 'touch') {
        this._setLiveInputMode('TOUCH');
      } else if (e?.pointerType === 'mouse') {
        this._setLiveInputMode('KEYBOARD');
      }
      if (this.phase === 'EXPLORATION') {
        const rect = canvas.getBoundingClientRect();
        this.tryPickWorldProp3D(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
      } else if (this.phase === 'STORE') {
        storeDragX = e.clientX;
      }
    });
    canvas.addEventListener('pointermove', (e) => {
      if (this.phase === 'STORE' && storeDragX !== null) {
        const dx = e.clientX - storeDragX;
        storeDragX = e.clientX;
        this.storePortraitYawDeg += dx * 0.65;
        this.renderer.camera.turntableYawDeg += dx * 0.65;
        if (this.sceneActors.siris) {
          const pos = this.sceneActors.siris.position;
          const rot = Quat.setAxisAngle(Quat.create(), [0, 1, 0], (this.storePortraitYawDeg * Math.PI) / 180);
          this.sceneActors.siris.setTransform(pos, rot, 1.0);
        }
      }
    });
    const endStoreDrag = () => { storeDragX = null; };
    canvas.addEventListener('pointerup', endStoreDrag);
    canvas.addEventListener('pointercancel', endStoreDrag);
    canvas.addEventListener('dblclick', (e) => {
      if (this.phase !== 'STORE') return;
      if (e?._ibStoreZoomHandled) return;
      if (e) e._ibStoreZoomHandled = true;
      this.toggleStoreZoomMode({ source: 'CANVAS_DBLCLICK', playSfx: true, syncUI: true });
    });

    if (this.uiRoot && typeof this.uiRoot.addEventListener === 'function') {
      let downPt = null;
      this.uiRoot.addEventListener('pointerdown', (e) => {
        this.audio.unlockAudio();
        if (this.phase === 'ARENA_PVP' && e.target?.closest?.('[data-titan-special]')) {
          this.triggerPlayableTitanFurySpecial({ source: 'DOM_SPECIAL_BTN' });
          return;
        }
        if (this.phase === 'EXPLORATION') {
          downPt = { x: e.clientX, y: e.clientY, target: e.target };
        } else {
          downPt = null;
        }
      });
      this.uiRoot.addEventListener('pointerup', (e) => {
        if (!downPt || this.phase !== 'EXPLORATION') return;
        const dist = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
        const tag = String(downPt.target?.tagName || '').toUpperCase();
        const isButtonOrBadge =
          tag === 'BUTTON' || Boolean(downPt.target?.closest?.('button, .ib-world-node'));
        downPt = null;
        if (dist < 12 && !isButtonOrBadge) {
          const rect = canvas.getBoundingClientRect();
          this.tryPickWorldProp3D(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
        }
      });
      this.uiRoot.addEventListener('click', (e) => {
        if (this.phase === 'STORE' && e.target?.closest?.('[data-store-zoom-toggle]')) {
          if (this._storeZoomHandledByUiActionStamp || e?._ibStoreZoomHandled) {
            this._storeZoomHandledByUiActionStamp = false;
            return;
          }
          if (e) e._ibStoreZoomHandled = true;
          this.toggleStoreZoomMode({ source: 'DOM_ZOOM_TOGGLE', playSfx: true, syncUI: true });
          return;
        }
        if (this.phase === 'ARENA_PVP' && e.target?.closest?.('[data-titan-special]')) {
          this.triggerPlayableTitanFurySpecial({ source: 'DOM_SPECIAL_CLICK' });
          return;
        }
        if (this.phase !== 'COMBAT' || !this.combatFSM) return;
        const magicTarget = e.target?.closest?.('[data-magic-btn], .ib-radial-magic');
        if (magicTarget && this.combatFSM.magicController.isReady()) {
          this.audio.playSFX('magic_canvas_hum');
          this.combatFSM.handleIntent({ type: 'MAGIC_TAP' });
          this._syncCombatHUD();
          return;
        }
        const superTarget = e.target?.closest?.('[data-super-btn], .ib-radial-super');
        if (superTarget && this.combatFSM.superMeter >= 100) {
          this.audio.playSFX('super_burst');
          this.combatFSM.handleIntent({ type: 'SUPER_TAP' });
          this._syncCombatHUD();
        }
      });
      this.uiRoot.addEventListener('dblclick', (e) => {
        if (this.phase !== 'STORE') return;
        if (
          e.target?.closest?.(
            '.ib-inv-left-rail, .ib-store-detail-card, .ib-modal-card, .ib-modal-backdrop, button, input, select, a, [data-store-zoom-toggle]'
          )
        ) {
          return;
        }
        if (e?._ibStoreZoomHandled) return;
        if (e) e._ibStoreZoomHandled = true;
        this.toggleStoreZoomMode({ source: 'STAGE_DBLCLICK', playSfx: true, syncUI: true });
      });
    }

    if (!this._unbindOrientationListeners) {
      this._bindOrientationListeners();
    }
  }

  advanceTime(durationSec, stepDt = FIXED_DT) {
    let remaining = Math.max(0, Number(durationSec) || 0);
    const chunk = Math.min(0.05, Math.max(0.001, stepDt));
    let lastCam = null;
    while (remaining > 1e-6) {
      const dt = Math.min(chunk, remaining);
      lastCam = this.stepFrame(dt);
      remaining -= dt;
    }
    return lastCam;
  }

  _setLiveInputMode(mode) {
    const norm =
      mode === 'GAMEPAD'
        ? 'GAMEPAD'
        : mode === 'KEYBOARD'
          ? 'KEYBOARD'
          : 'TOUCH';
    if (this.activeInputMode === norm && this.ui?.getInputMode?.() === norm) {
      return norm;
    }
    this.activeInputMode = norm;
    this.ui?.setInputMode?.(norm);
    return norm;
  }

  _isVisibleGamepadDOM(el) {
    if (!el || el.disabled) return false;
    let cur = el;
    while (cur && cur !== this.uiRoot) {
      if (cur.classList?.contains?.('is-hidden') || cur.style?.display === 'none') {
        return false;
      }
      cur = cur.parentElement || cur.parentNode || null;
    }
    return true;
  }

  _queryVisibleGamepadAll(selector) {
    if (!this.uiRoot || typeof this.uiRoot.querySelectorAll !== 'function') return [];
    return [...this.uiRoot.querySelectorAll(selector)].filter((el) => this._isVisibleGamepadDOM(el));
  }

  _queryVisibleGamepad(selector) {
    return this._queryVisibleGamepadAll(selector)[0] || null;
  }

  _findVisibleGamepadButtonByText(substr) {
    const needle = String(substr || '').toUpperCase();
    for (const btn of this._queryVisibleGamepadAll('button, .ib-tap-start-prompt, .ib-world-node')) {
      const txt = String(btn.textContent || btn.innerHTML || '').replace(/<[^>]+>/g, ' ').toUpperCase();
      if (txt.includes(needle)) return btn;
    }
    return null;
  }

  _activateGamepadDOMTarget(el) {
    if (!el || el.disabled) return false;
    const win = el.ownerDocument?.defaultView || globalThis.window;
    const PtrCtor = win?.PointerEvent || win?.Event || globalThis.PointerEvent || globalThis.Event;
    if (typeof PtrCtor === 'function' && typeof el.dispatchEvent === 'function') {
      try {
        el.dispatchEvent(new PtrCtor('pointerdown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new PtrCtor('pointerup', { bubbles: true, cancelable: true }));
      } catch {
      }
    }
    if (typeof el.click === 'function') {
      el.click();
    } else if (typeof PtrCtor === 'function' && typeof el.dispatchEvent === 'function') {
      el.dispatchEvent(new PtrCtor('click', { bubbles: true, cancelable: true }));
    }
    return true;
  }

  _cycleStoreTabByDelta(delta = 1) {
    const orderedLabels = ['Blades', 'Shields', 'Helms', 'Armor', 'Rings'];
    const orderedSlots = ['weapon', 'shield', 'helmet', 'armor', 'ring'];
    const curCat = this.ui?.characterStoreUI?.activeCategory || 'weapon';
    const curIdx = Math.max(0, orderedSlots.indexOf(curCat));
    const nextIdx = (curIdx + delta + orderedSlots.length) % orderedSlots.length;
    const btn = this._findVisibleGamepadButtonByText(orderedLabels[nextIdx]);
    if (btn) {
      this._activateGamepadDOMTarget(btn);
      return orderedSlots[nextIdx];
    }
    if (this.ui?.characterStoreUI) {
      this.ui.characterStoreUI.show({ category: orderedSlots[nextIdx], viewMode: 'STORE' });
      return orderedSlots[nextIdx];
    }
    return null;
  }

  _pollGamepadExtras(dt) {
    const pad = this.gamepad?.getActiveGamepad?.();
    if (!pad) {
      this._gamepadExtraPrevBtns.clear();
      return;
    }

    const axes = pad.axes || [];
    const buttons = pad.buttons || [];
    const readPressed = (idx) => {
      const b = buttons[idx];
      if (!b) return false;
      if (typeof b === 'boolean') return b;
      if (typeof b === 'number') return b >= 0.50;
      return Boolean(b.pressed) || (typeof b.value === 'number' && b.value >= 0.50);
    };
    const consumeEdge = (idx) => {
      const now = readPressed(idx);
      const prev = Boolean(this._gamepadExtraPrevBtns.get(idx));
      this._gamepadExtraPrevBtns.set(idx, now);
      return now && !prev;
    };

    const rsX = Number.isFinite(axes[2]) ? axes[2] : 0;
    const rsY = Number.isFinite(axes[3]) ? axes[3] : 0;
    if (this.phase === 'EXPLORATION' && (Math.abs(rsX) >= 0.22 || Math.abs(rsY) >= 0.22)) {
      this._setLiveInputMode('GAMEPAD');
      this.panExplorationCamera(rsX * 140 * dt, -rsY * 75 * dt);
    } else if (this.phase === 'STORE' && Math.abs(rsX) >= 0.22) {
      this._setLiveInputMode('GAMEPAD');
      const deltaDeg = rsX * 165 * dt;
      this.storePortraitYawDeg += deltaDeg;
      this.renderer.camera.turntableYawDeg += deltaDeg;
      if (this.sceneActors.siris) {
        const pos = this.sceneActors.siris.position;
        const rot = Quat.setAxisAngle(
          Quat.create(),
          [0, 1, 0],
          (this.storePortraitYawDeg * Math.PI) / 180
        );
        this.sceneActors.siris.setTransform(pos, rot, 1.0);
      }
    }

    const bEdge = consumeEdge(GAMEPAD_BUTTONS.B_CIRCLE);
    const backEdge = consumeEdge(GAMEPAD_BUTTONS.BACK_SELECT);
    const upEdge = consumeEdge(GAMEPAD_BUTTONS.DPAD_UP);
    const downEdge = consumeEdge(GAMEPAD_BUTTONS.DPAD_DOWN);
    const leftEdge = consumeEdge(GAMEPAD_BUTTONS.DPAD_LEFT);
    const rightEdge = consumeEdge(GAMEPAD_BUTTONS.DPAD_RIGHT);

    if (bEdge) {
      this._setLiveInputMode('GAMEPAD');
      const achModal = this.uiRoot?.querySelector?.('[data-achievements-modal]');
      if (achModal) {
        const closeBtn = achModal.querySelector('[data-ach-close]');
        if (closeBtn) closeBtn.click();
        else this._closeAchievementsModal();
        return;
      }
      if (this.combatPaused) {
        const exitBtn = this._queryVisibleGamepad('[data-title]');
        if (exitBtn) exitBtn.click();
        else this.ui?.emit?.('RETURN_TO_TITLE', {});
        return;
      }
      if (this.phase === 'STORE') {
        const closeOpt = this._queryVisibleGamepad('[data-close-opt]');
        if (closeOpt) closeOpt.click();
        else {
          const retBtn = this._findVisibleGamepadButtonByText('< RETURN');
          if (retBtn) retBtn.click();
          else this.ui?.emit?.('CLOSE_CHARACTER_HUB', {});
        }
        return;
      }
      if (this.ui?.activeScreen === UI_SCREENS.THRONE_CHOICE) {
        this.ui.emit('THRONE_CHOICE_JOIN', {});
        return;
      }
    }

    if (backEdge) {
      this._setLiveInputMode('GAMEPAD');
      if (this.phase === 'TITLE') {
        if (this.uiRoot?.querySelector?.('[data-achievements-modal]')) {
          this._closeAchievementsModal();
        } else {
          this.openAchievementsModal();
        }
        return;
      }
      if (this.phase === 'EXPLORATION') {
        const inspBtn = this._queryVisibleGamepad('.ib-inspect-btn');
        if (inspBtn) inspBtn.click();
        return;
      }
      if (this.combatPaused) {
        const exitBtn = this._queryVisibleGamepad('[data-title]');
        if (exitBtn) exitBtn.click();
        else this.ui?.emit?.('RETURN_TO_TITLE', {});
        return;
      }
    }

    const inUnpausedKnightDuel =
      (this.phase === 'COMBAT' || (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole !== 'titan')) &&
      this.combatFSM &&
      !this.combatPaused;
    if (inUnpausedKnightDuel) return;

    if (upEdge || downEdge || leftEdge || rightEdge) {
      this._setLiveInputMode('GAMEPAD');
      const delta = upEdge || leftEdge ? -1 : 1;

      if (this.phase === 'TITLE' && !this.uiRoot?.querySelector?.('[data-achievements-modal]')) {
        const menuBtns = ['SOLO CAMPAIGN', 'SURVIVOR ARENA', 'MULTIPLAYER 1V1', 'ACHIEVEMENTS']
          .map((lbl) => this._findVisibleGamepadButtonByText(lbl))
          .filter(Boolean);
        if (menuBtns.length > 0) {
          this._gamepadTitleMenuIndex =
            (this._gamepadTitleMenuIndex + delta + menuBtns.length) % menuBtns.length;
        }
      } else if (this.phase === 'EXPLORATION' && (leftEdge || rightEdge)) {
        const pathBadges = this._queryVisibleGamepadAll('.ib-world-node').filter((n) =>
          Boolean(n.querySelector?.('.ib-blue-path-ring'))
        );
        if (pathBadges.length > 0) {
          this._gamepadExplorePathIndex =
            (this._gamepadExplorePathIndex + delta + pathBadges.length) % pathBadges.length;
        }
      } else if (this.phase === 'STORE' && (leftEdge || rightEdge)) {
        const cards = this._queryVisibleGamepadAll('.ib-carousel-card');
        if (cards.length > 0) {
          const selId = this.ui?.characterStoreUI?.selectedItemId || null;
          let curIdx = cards.findIndex(
            (c) =>
              (selId && (c.dataset?.itemId === selId || c.getAttribute?.('data-item-id') === selId)) ||
              c.classList?.contains?.('is-selected')
          );
          if (curIdx < 0) curIdx = 0;
          const nextIdx = (curIdx + delta + cards.length) % cards.length;
          cards[nextIdx]?.click?.();
        }
      } else if (this.phase === 'ARENA_PVP') {
        const subMode = this.ui?.arenaHUD?.state?.subMode;
        if (subMode === 'MP_LOBBY' && (leftEdge || rightEdge)) {
          const picks = this._queryVisibleGamepadAll('[data-pick-titan]');
          if (picks.length > 0) {
            const curTitanId = this.mpMatch?.getActivePlayableTitanSpec?.()?.titanId;
            let idx = picks.findIndex(
              (b) => (b.dataset?.pickTitan || b.getAttribute?.('data-pick-titan')) === curTitanId
            );
            if (idx < 0) idx = 0;
            const nextPick = picks[(idx + delta + picks.length) % picks.length];
            nextPick?.click?.();
          }
        } else if (this.mpMatch?.playerRole === 'titan' && (upEdge || downEdge)) {
          const slider = this._queryVisibleGamepad('[data-titan-slider]');
          const curVal = Number(this.arenaTitanCtrl?.speedPowerSlider ?? 0.5);
          const nextVal = Math.max(0, Math.min(1, +(curVal + (upEdge ? 0.30 : -0.30)).toFixed(2)));
          if (slider) {
            slider.value = String(nextVal);
            const EventCtor = slider.ownerDocument?.defaultView?.Event || globalThis.Event;
            if (typeof EventCtor === 'function') {
              slider.dispatchEvent?.(new EventCtor('input', { bubbles: true }));
              slider.dispatchEvent?.(new EventCtor('change', { bubbles: true }));
            } else {
              this.arenaTitanCtrl?.setSlider?.(nextVal);
            }
          } else {
            this.arenaTitanCtrl?.setSlider?.(nextVal);
          }
        }
      }
    }
  }

  _handleGamepadAction(act) {
    if (!act) return;
    this.audio?.unlockAudio?.();
    this._setLiveInputMode('GAMEPAD');

    const activeScreen = this.ui?.activeScreen || null;

    switch (act.type) {
      case 'SLASH_SWIPE': {
        if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan' && this.arenaTitanCtrl) {
          this.commandPlayableTitanSlash(act.dir);
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          this.combatFSM.handleIntent(act);
        }
        break;
      }

      case 'BLOCK_START': {
        if (this.phase === 'STORE' && act.source === 'GAMEPAD_LB') {
          this._cycleStoreTabByDelta(-1);
          return;
        }
        if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan' && this.arenaTitanCtrl) {
          this.commandPlayableTitanDefense('GUARD', 'CENTER');
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          this.combatFSM.handleIntent(act);
        }
        break;
      }

      case 'BLOCK_END':
      case 'DODGE_START':
      case 'DODGE_END': {
        if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan' && this.arenaTitanCtrl) {
          if (act.type === 'DODGE_START') {
            this.commandPlayableTitanDefense('EVADE', act.side || 'BACK');
          }
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          this.combatFSM.handleIntent(act);
        }
        break;
      }

      case 'PRIMARY_CONFIRM': {
        const achModal = this.uiRoot?.querySelector?.('[data-achievements-modal]');
        if (achModal) {
          const closeBtn = achModal.querySelector('[data-ach-close]');
          if (closeBtn) closeBtn.click();
          else this._closeAchievementsModal();
          return;
        }
        if (this.combatPaused) {
          const resumeBtn = this._queryVisibleGamepad('[data-resume]');
          if (resumeBtn) resumeBtn.click();
          else {
            this.combatPaused = false;
            if (this.ui?.combatHUD) {
              this.ui.combatHUD.pauseModalOpen = false;
              this.ui.combatHUD._syncDOM?.();
            }
          }
          return;
        }
        if (activeScreen === UI_SCREENS.CUTSCENE || this.phase === 'CUTSCENE') {
          const skipBtn = this._queryVisibleGamepad('.ib-cutscene-ff-btn');
          if (skipBtn) this._activateGamepadDOMTarget(skipBtn);
          else this.ui?.emit?.('CUTSCENE_COMPLETE', {});
          return;
        }
        if (
          activeScreen === UI_SCREENS.THRONE_CHOICE ||
          (this.phase === 'COMBAT' && this.combatFSM?.state === DUEL_STATES.RAIDRIAR_THRONE_CHOICE)
        ) {
          const swordBtn = this._findVisibleGamepadButtonByText('RECLAIM SWORD');
          if (swordBtn) this._activateGamepadDOMTarget(swordBtn);
          else this.ui?.emit?.('THRONE_CHOICE_FIGHT', {});
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
            const skullEl = this._queryVisibleGamepad('.ib-fury-skull-pop');
            if (skullEl) {
              skullEl.click();
              return;
            }
          }
          if (this.combatFSM.state === DUEL_STATES.SWORD_CLASH_QTE) {
            this.combatFSM.handleIntent({ type: 'CLASH_TAP' });
            this._syncCombatHUD();
            return;
          }
          if (this.combatFSM.state === DUEL_STATES.STAB_OPPORTUNITY) {
            this.combatFSM.handleIntent({ type: 'STAB_KEY_TAP' });
            this._syncCombatHUD();
            return;
          }
        }
        if (activeScreen === UI_SCREENS.CUTSCENE || this.phase === 'CUTSCENE') {
          const skipBtn = this._queryVisibleGamepad('.ib-cutscene-ff-btn');
          if (skipBtn) skipBtn.click();
          else this.ui?.emit?.('CUTSCENE_COMPLETE', {});
        } else if (activeScreen === UI_SCREENS.BLOODLINE_CARD) {
          const beginBtn = this._queryVisibleGamepad('[data-begin-bl]');
          if (beginBtn) beginBtn.click();
          else this.ui?.emit?.('BLOODLINE_CARD_COMPLETE', {});
        } else if (activeScreen === UI_SCREENS.VICTORY) {
          const contBtn = this._queryVisibleGamepad('[data-continue]');
          if (contBtn) contBtn.click();
          else this.ui?.emit?.('VICTORY_CONTINUE', {});
        } else if (activeScreen === UI_SCREENS.DEFEAT) {
          const retryBtn =
            this._findVisibleGamepadButtonByText('RESTART BATTLE') ||
            this._findVisibleGamepadButtonByText('SAVE & NEXT BLOODLINE');
          if (retryBtn) retryBtn.click();
          else this.ui?.emit?.('DEFEAT_RESTART_BATTLE', {});
        } else if (activeScreen === UI_SCREENS.CREDITS) {
          const credBtn =
            this._findVisibleGamepadButtonByText('CONTINUE') ||
            this._findVisibleGamepadButtonByText('PROCEED');
          if (credBtn) credBtn.click();
          else this.ui?.emit?.('CREDITS_COMPLETE', { endingId: 'ENDING_B' });
        } else if (activeScreen === UI_SCREENS.HOLOGRAM_CONSOLE) {
          const holoNode = this._queryVisibleGamepad('.ib-world-node');
          if (holoNode) holoNode.click();
          else this.ui?.emit?.('HOLOGRAM_PROCEED_NEXT_BLOODLINE', { endingId: 'ENDING_B' });
        } else if (activeScreen === UI_SCREENS.ARENA_PVP) {
          const subMode = this.ui?.arenaHUD?.state?.subMode;
          if (subMode === 'SURVIVOR_BANNER') {
            const nextWaveBtn = this._queryVisibleGamepad('[data-surv-next]');
            if (nextWaveBtn) nextWaveBtn.click();
            else this.ui?.emit?.('SURVIVOR_NEXT_WAVE', {});
          } else if (subMode === 'MP_LOBBY') {
            const startBtn = this._queryVisibleGamepad('[data-start-round]');
            if (startBtn) startBtn.click();
            else this.ui?.emit?.('ARENA_START_ROUND', {});
          }
        } else if (this.phase === 'STORE') {
          if (this.ui?.characterStoreUI?.viewMode === 'STATS') {
            const plusBtn = this._queryVisibleGamepadAll('button').find(
              (b) => String(b.textContent || '').trim() === '+'
            );
            if (plusBtn) plusBtn.click();
          } else {
            const orb = this._queryVisibleGamepad('.ib-action-orb-lg');
            if (orb && String(orb.textContent || '').trim() !== '✓') {
              orb.click();
            }
          }
        } else if (this.phase === 'TITLE') {
          const splash = this._queryVisibleGamepad('.ib-splash-overlay');
          if (splash) {
            this._activateGamepadDOMTarget(splash);
            return;
          }
          const tapStart = this._queryVisibleGamepad('.ib-tap-start-prompt');
          if (tapStart) {
            this._activateGamepadDOMTarget(tapStart);
            return;
          }
          const menuBtns = ['SOLO CAMPAIGN', 'SURVIVOR ARENA', 'MULTIPLAYER 1V1', 'ACHIEVEMENTS']
            .map((lbl) =>
              lbl === 'SOLO CAMPAIGN'
                ? this._findVisibleGamepadButtonByText('SOLO CAMPAIGN') ||
                  this._findVisibleGamepadButtonByText('CONTINUE BLOODLINE')
                : this._findVisibleGamepadButtonByText(lbl)
            )
            .filter(Boolean);
          const pick = menuBtns[this._gamepadTitleMenuIndex % Math.max(1, menuBtns.length)] || menuBtns[0];
          if (pick) this._activateGamepadDOMTarget(pick);
          else this.ui?.emit?.('START_CAMPAIGN', {});
        } else if (this.phase === 'EXPLORATION') {
          const engageOrb = this._queryVisibleGamepad('.ib-engage-reticle');
          if (engageOrb) {
            this._activateGamepadDOMTarget(engageOrb.parentElement || engageOrb.parentNode || engageOrb);
          } else if (this.currentEncounterSpec) {
            this.engageCurrentEncounter();
          } else {
            const pathBadges = this._queryVisibleGamepadAll('.ib-world-node').filter((n) =>
              Boolean(n.querySelector?.('.ib-blue-path-ring'))
            );
            if (pathBadges.length > 0) {
              const targetBadge = pathBadges[this._gamepadExplorePathIndex % pathBadges.length];
              this._activateGamepadDOMTarget(targetBadge);
            } else {
              const links = getAvailableOutgoingLinks(this.slot.currentNodeId, {
                obeliskUnlocked: Boolean(this.slot.obeliskUnlocked),
                ownsInfinityBlade: Boolean(this.slot.itemProgress?.wpn_43?.owned),
              });
              if (links[0]?.targetNodeId) {
                this.enterNode(links[0].targetNodeId);
              }
            }
          }
        }
        break;
      }

      case 'ACTIVATE_SUPER': {
        if (this.phase === 'STORE') {
          if (act.source === 'GAMEPAD_RB') {
            this._cycleStoreTabByDelta(1);
          } else {
            const potBtn =
              this._findVisibleGamepadButtonByText('POTION X') ||
              this._findVisibleGamepadButtonByText('USE POTION');
            if (potBtn) potBtn.click();
          }
          return;
        }
        if (this.phase === 'EXPLORATION') {
          const inspBtn = this._queryVisibleGamepad('.ib-inspect-btn');
          if (inspBtn) inspBtn.click();
          return;
        }
        if (this.phase === 'TITLE') {
          const achBtn = this._findVisibleGamepadButtonByText('ACHIEVEMENTS');
          if (achBtn) achBtn.click();
          else this.openAchievementsModal();
          return;
        }
        if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
          this.triggerPlayableTitanFurySpecial({ source: act.source || 'GAMEPAD_SUPER' });
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          if (this.combatFSM.activateSuper()) {
            this._syncCombatHUD();
          }
        }
        break;
      }

      case 'CAST_PRIMARY_MAGIC': {
        if (this.phase === 'EXPLORATION') {
          const curNode = CASTLE_NODES[this.slot.currentNodeId] || null;
          const isEncounterAlive = Boolean(this.currentEncounterSpec);
          const props = this.sceneActors.worldProps || [];
          const W = this._viewportWidth();
          const H = this._viewportHeight();
          for (const p of props) {
            if (p.kind === 'chest' && curNode?.chest?.type === 'guarded_ornate' && isEncounterAlive) {
              continue;
            }
            const proj = this.renderer.camera.projectToViewport(
              [p.position[0], p.position[1] + 0.35, p.position[2]],
              W,
              H
            );
            if (proj.visible) {
              const pickRes = this.tryPickWorldProp3D(proj.x, proj.y, W, H);
              if (pickRes?.opened || pickRes?.collected || pickRes?.unlocked) {
                return;
              }
            }
          }
          const lootBadge = this._queryVisibleGamepad('.ib-loot-target:not(.is-locked-chest)');
          if (lootBadge) {
            this._activateGamepadDOMTarget(lootBadge.parentElement || lootBadge.parentNode || lootBadge);
          }
          return;
        }
        if (this.phase === 'STORE') {
          const toggleViewBtn =
            this.ui?.characterStoreUI?.viewMode === 'STATS'
              ? this._findVisibleGamepadButtonByText('STORE') ||
                this._findVisibleGamepadButtonByText('INVENTORY') ||
                this._findVisibleGamepadButtonByText('Blades')
              : this._findVisibleGamepadButtonByText('STATS') ||
                this._findVisibleGamepadButtonByText('CHARACTER');
          if (toggleViewBtn) toggleViewBtn.click();
          return;
        }
        if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
          if (this.combatFSM.castPrimaryMagicSpell(0)) {
            this._syncCombatHUD();
          }
        }
        break;
      }

      case 'TOGGLE_PAUSE_OR_STORE': {
        if (this.phase === 'STORE') {
          if (this.ui) {
            this.ui.emit('CLOSE_CHARACTER_HUB', {});
          } else {
            this.enterNode(this.slot.currentNodeId || 'NODE_01', { skipWalk: true });
          }
        } else if (this.phase === 'EXPLORATION') {
          this.openCharacterStore({ returnScreen: UI_SCREENS.EXPLORATION });
        } else if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM) {
          this.combatPaused = !this.combatPaused;
          this.audio?.playSFX?.('ui_tap');
          if (this.ui?.combatHUD) {
            this.ui.combatHUD.pauseModalOpen = this.combatPaused;
            this.ui.combatHUD._syncDOM?.();
          }
        }
        break;
      }

      default:
        break;
    }
  }

  stepFrame(rawDt = FIXED_DT) {
    const dt = Math.min(0.05, Math.max(0.0, rawDt));

    if (
      (this._portraitGuardActive && typeof globalThis.window !== 'undefined') ||
      this.renderer?._isContextLost ||
      this.renderer?.gl?.isContextLost?.() ||
      this._contextRestoreInFlight
    ) {
      this._lastFrameMs = null;
      return this.renderer?.camera?.update?.(0) || null;
    }

    this.gamepad?.poll(dt);
    this._pollGamepadExtras(dt);

    if (this._pendingGearTransfer) {
      this._pendingGearTransfer.remainSec -= dt;
      if (this._pendingGearTransfer.remainSec <= 0) {
        this._flushPendingGearTransfer({ immediate: false });
      }
    }

    if (this._pendingDeathShockwaves.length > 0) {
      if (this.phase === 'CUTSCENE' || this.phase === 'TITLE') {
        this._pendingDeathShockwaves.length = 0;
      } else {
        for (let i = 0; i < this._pendingDeathShockwaves.length; i += 1) {
          const beat = this._pendingDeathShockwaves[i];
          if (beat.arenaRef && this.sceneActors.arena !== beat.arenaRef) {
            beat._done = true;
            continue;
          }
          beat.remainSec -= dt;
          if (beat.remainSec <= 1e-6 && !beat._done) {
            beat._done = true;
            const livePos = this.sceneActors.titan?.position || beat.anchorPos || [0, 0, -1.375];
            const groundPos = [livePos[0], (livePos[1] ?? 0) + 0.03, livePos[2]];
            this._groundShockwavesTriggered += 1;
            this.renderer?.vfx?.spawnGroundShockwave?.(groundPos, {
              radius: beat.radiusM,
              color: beat.color || [1.0, 0.58, 0.28],
              count: beat.punchStrength >= 0.95 ? 52 : 32,
              duration: beat.punchStrength >= 0.95 ? 0.50 : 0.40,
            });
            if (beat.kind === 'MECH_REACTOR_CRASH') {
              this.renderer?.vfx?.spawnParrySparks?.(
                [livePos[0], (livePos[1] ?? 0) + 0.85, livePos[2]],
                [0, 0.85, 0.5],
                44
              );
              this.renderer?.triggerContactFlash?.(groundPos);
              this.audio?.playSFX?.('shield_shatter', { pitchScale: 0.74 });
            } else if (beat.kind === 'GIANT_FINAL_CRASH') {
              this.renderer?.triggerContactFlash?.(groundPos);
              this.audio?.playSFX?.('titan_whoosh_heavy', { pitchScale: 0.68 });
            } else {
              this.audio?.playSFX?.('shield_block_thud', { pitchScale: 0.76 });
            }
            this.renderer?.camera?.triggerImpactPunch?.({
              kind: beat.kind,
              dirX: 0,
              slashVector: [0, -1],
              strength: beat.punchStrength,
              intensity: beat.punchStrength,
            });
            this._deathShockwavesFired.push({
              kind: beat.kind,
              rigClass: beat.rigClass,
              titanId: beat.titanId,
              delaySec: beat.delaySec,
              radiusM: beat.radiusM,
              punchStrength: beat.punchStrength,
              groundPos,
              elapsedTime: this.renderer?.elapsedTime ?? 0,
            });
          }
        }
        this._pendingDeathShockwaves = this._pendingDeathShockwaves.filter((b) => !b._done);
      }
    }

    if (this._pendingVictoryModal) {
      this._pendingVictoryModal.remainSec -= dt;
      if (this._pendingVictoryModal.remainSec <= 0) {
        this._flushPendingVictoryModal();
      }
    }

    if (this._storeTrailRemainSec > 0) {
      this._storeTrailRemainSec = Math.max(0, this._storeTrailRemainSec - dt);
      if (this.sceneActors.siris && this.phase !== 'COMBAT' && this.phase !== 'ARENA_PVP') {
        const eqWpnId =
          this.sceneActors.siris._spawnedEquippedIds?.weapon ||
          this.slot.equipped?.weapon ||
          'wpn_01';
        const wpnSpec = ITEMS_BY_ID[eqWpnId];
        const bladeLen = wpnSpec?.visualRecipe?.length ?? 1.15;
        const [base, tip] = this.sceneActors.siris.getWeaponBladeSegmentWorld(bladeLen);
        this.renderer.vfx.pushBladeSample(
          'player_sword',
          base,
          tip,
          this.renderer.elapsedTime,
          resolveTrailPaletteKey(wpnSpec)
        );
      }
    }

    if (
      this.phase !== 'COMBAT' &&
      this.phase !== 'ARENA_PVP' &&
      (this._lastBossEnrageAura?.intensity ?? 0) > 0
    ) {
      this._applyBossEnrageAura(0.0, null);
    }

    if (this.phase === 'TITLE') {
      this.renderer.camera.turntableYawDeg += dt * 10.0;
    } else if (this.phase === 'CUTSCENE') {
      this.cutsceneElapsedSec += dt;
      const lines = this.activeCutsceneCompiled?.lines || [];
      let acc = 0;
      for (let i = 0; i < lines.length; i += 1) {
        const beat = lines[i];
        const dur = Math.max(0.4, beat.durationSec || 2.0);
        if (this.cutsceneElapsedSec <= acc + dur) {
          if (this._activeCutsceneBeatIndex !== i) {
            this._applyCutsceneBeat(i, beat);
          }
          const alpha = Math.max(0, Math.min(1, (this.cutsceneElapsedSec - acc) / dur));
          if (beat.eyeFrom && beat.eyeTo) {
            Vec3.lerp(this.renderer.camera.cutsceneEye, beat.eyeFrom, beat.eyeTo, alpha);
          }
          if (beat.lookAt) {
            Vec3.copy(this.renderer.camera.cutsceneTarget, beat.lookAt);
          }
          if (beat.fov) {
            this.renderer.camera.cutsceneFov = beat.fov;
          }
          break;
        }
        acc += dur;
      }
    } else if (this.phase === 'EXPLORATION') {
      if (this.renderer.camera.isWalkingRail) {
        if ((this._explorePanPauseRemainingSec || 0) > 0) {
          this._explorePanPauseRemainingSec = Math.max(0, this._explorePanPauseRemainingSec - dt);
        } else {
          const prevProgress = this.renderer.camera.railProgress;
          this.renderer.camera.railProgress = Math.min(
            1.0,
            prevProgress + dt / Math.max(0.5, this.exploreSplineDurationSec || 3.5)
          );
          if (this.renderer.camera.railProgress > prevProgress && dt > 0) {
            this._exploreFootstepAccumSec += dt;
            const FOOTSTEP_CADENCE_SEC = 0.52;
            while (this._exploreFootstepAccumSec >= FOOTSTEP_CADENCE_SEC) {
              this._exploreFootstepAccumSec -= FOOTSTEP_CADENCE_SEC;
              const curNodeId = this.slot?.currentNodeId || 'NODE_01';
              const surfaceType = resolveExplorationSurfaceType(
                curNodeId,
                CASTLE_NODES[curNodeId]?.zone
              );
              const stepIdx = this._exploreFootstepIndex;
              this._exploreFootstepIndex += 1;
              this._lastExplorationFootstep = {
                surfaceType,
                stepIdx,
                nodeId: curNodeId,
              };
              this.audio?.playExplorationFootstep?.(surfaceType, stepIdx);
            }
          }
          if (this.renderer.camera.railProgress >= 1.0) {
            this.renderer.camera.isWalkingRail = false;
            this._exploreFootstepAccumSec = 0;
          }
        }
        this._updateExplorationKnightPose();
        this._syncExplorationHUD();
      } else {
        this._updateExplorationKnightPose();
      }
    } else if (this.phase === 'ARENA_PVP' && !this.combatFSM && this.mpMatch && this.mpLobbyCountdownSec > 0) {
      const prevCeil = Math.ceil(this.mpLobbyCountdownSec);
      this.mpLobbyCountdownSec = Math.max(0, this.mpLobbyCountdownSec - dt);
      const nextCeil = Math.ceil(this.mpLobbyCountdownSec);
      if (this.mpLobbyCountdownSec <= 0) {
        this._launchMultiplayerRound();
      } else if (nextCeil !== prevCeil) {
        this._syncMultiplayerLobbyHUD();
      }
    } else if ((this.phase === 'COMBAT' || this.phase === 'ARENA_PVP') && this.combatFSM && !this.combatPaused) {
      if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
        this.combatInput.drainIntents();
        this._stepArenaAIKnight(dt);
      }

      const isTitanPvpRole = this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan';
      this.combatInput.superReady = isTitanPvpRole
        ? (this.arenaTitanCtrl?.furyTier ?? 0) >= 1
        : this.combatFSM.superMeter >= 100;
      this.combatInput.stabActive = this.combatFSM.state === DUEL_STATES.STAB_OPPORTUNITY;
      this.combatInput.magicEquipped = Boolean(
        this.combatFSM.magicController?.hasCastableSpells?.()
      );

      this.combatFSM.step(dt);
      if (!this.combatFSM) {
        const camStep = this.renderer.renderFrame(dt);
        this.playtestBot?.onFrame?.(dt, camStep);
        this.zetaHarness?.onRealtimeFrame?.(dt, camStep);
        return camStep;
      }

      if (this.hitstopTimerSec > 0) {
        this.hitstopTimerSec = Math.max(0, this.hitstopTimerSec - dt);
      }
      if (this.playerLungeHoldSec > 0) {
        this.playerLungeHoldSec = Math.max(0, this.playerLungeHoldSec - dt);
        if (this.playerLungeHoldSec === 0) {
          this.playerLungePeakM = 0.32;
        }
      }
      if (this.playerBlockSkidHoldSec > 0) {
        this.playerBlockSkidHoldSec = Math.max(0, this.playerBlockSkidHoldSec - dt);
      }
      const fsmState = this.combatFSM.state;
      const isClashQte = fsmState === DUEL_STATES.SWORD_CLASH_QTE;
      const clashBalance = isClashQte
        ? clamp(this.combatFSM.clash?.meter ?? 0.50, 0.0, 1.0)
        : 0.50;
      const clashTugShiftM = isClashQte ? (clashBalance - 0.50) * 2.0 * 0.18 : 0.0;
      const clashTremorM = isClashQte
        ? Math.sin((this.combatFSM.clash?.timerSec ?? this.renderer.elapsedTime) * Math.PI * 2.0 * 14.0) * 0.016
        : 0.0;

      const sirisLungeTarget =
        isClashQte
          ? 0.36 + clashTugShiftM
          : this.playerLungeHoldSec > 0
            ? this.playerLungePeakM
            : this.playerBlockSkidHoldSec > 0
              ? this.playerBlockSkidTargetM
              : (this.combatFSM.slashBuffer.isSwinging() || fsmState === DUEL_STATES.SUPER_SEQUENCE)
                ? 0.32
                : 0.0;
      this.playerLungeSpring.target = sirisLungeTarget;

      let titanLungeTarget = 0.0;
      if (isClashQte) {
        titanLungeTarget = 0.36 - clashTugShiftM;
      } else if (fsmState === DUEL_STATES.TITAN_STEPBACK) {
        titanLungeTarget = -0.42;
      } else if (
        fsmState === DUEL_STATES.TITAN_ACTIVE_SWING ||
        (fsmState === DUEL_STATES.TITAN_WINDUP &&
          this.combatFSM.currentSwing &&
          this.combatFSM.swingElapsedSec >= 0.45 * (this.combatFSM.currentSwing.scaledWindupSec || 0.55))
      ) {
        titanLungeTarget = 0.30;
      }
      this.titanLungeSpring.target = titanLungeTarget;

      const latOffset = this.playerLateralSpring.step(dt);
      const pLunge = this.playerLungeSpring.step(dt) + clashTremorM;
      const tLunge = this.titanLungeSpring.step(dt) - clashTremorM;

      const cam = this.renderer.camera;
      const pFwd = cam.playerForward;
      const pRight = cam.playerRight;
      let spWorld = null;
      let tpWorld = null;
      if (this.sceneActors.siris) {
        spWorld = [
          this.combatPlayerAnchor[0] + pRight[0] * latOffset + pFwd[0] * pLunge,
          this.combatPlayerAnchor[1],
          this.combatPlayerAnchor[2] + pRight[2] * latOffset + pFwd[2] * pLunge,
        ];
        const sYaw = computeYawFacing(this.combatPlayerAnchor, this.combatTitanAnchor);
        this.sceneActors.siris.setTransform(spWorld, Quat.setAxisAngle(Quat.create(), [0, 1, 0], sYaw), 1.0);
      }
      if (this.sceneActors.titan) {
        tpWorld = [
          this.combatTitanAnchor[0] - pFwd[0] * tLunge,
          this.combatTitanAnchor[1],
          this.combatTitanAnchor[2] - pFwd[2] * tLunge,
        ];
        const tYaw = computeYawFacing(this.combatTitanAnchor, this.combatPlayerAnchor);
        this.sceneActors.titan.setTransform(tpWorld, Quat.setAxisAngle(Quat.create(), [0, 1, 0], tYaw), 1.0);
      }

      const liveShieldRatio =
        this.combatFSM.player.shieldBroken || this.combatFSM.player.maxShieldHP <= 0
          ? 0.0
          : clamp(this.combatFSM.player.shieldHP / this.combatFSM.player.maxShieldHP, 0.0, 1.0);
      this._lastShieldDamageRatio = liveShieldRatio;
      this.renderer?.setShieldDamageRatio?.('siris', liveShieldRatio);
      this._syncBossEnrageAura();

      if (isClashQte) {
        const sRef = spWorld || this.combatPlayerAnchor;
        const tRef = tpWorld || this.combatTitanAnchor;
        const clashMidpoint = [
          (sRef[0] + tRef[0]) * 0.5,
          Math.max(sRef[1], tRef[1]) + 1.28,
          (sRef[2] + tRef[2]) * 0.5 + clashTremorM * 0.5,
        ];
        this.renderer?.vfx?.spawnClashGrindSparks?.(clashMidpoint, clashBalance, dt);
        this._lastClashTugTelemetry = {
          clashBalance,
          clashTugShiftM,
          clashTremorM,
          clashMidpoint,
          sirisZ: spWorld ? spWorld[2] : null,
          titanZ: tpWorld ? tpWorld[2] : null,
        };
      }

      const sirisAnimName = this.sceneActors.siris?.activeAnim?.name || '';
      const sirisSwingingVisual =
        this.combatFSM.slashBuffer.isSwinging() ||
        this.playerLungeHoldSec > 0 ||
        this._storeTrailRemainSec > 0 ||
        (isActorPlayingOneShot(this.sceneActors.siris) &&
          (sirisAnimName.startsWith('Slash_') ||
            sirisAnimName.startsWith('Parry_') ||
            sirisAnimName.startsWith('Combo_Finish_') ||
            sirisAnimName === 'Draw_Unsheathe' ||
            sirisAnimName === 'Stab_Thrust' ||
            sirisAnimName === 'Super_Strike' ||
            sirisAnimName === 'Super_Activation'));
      if (this.sceneActors.siris && sirisSwingingVisual) {
        const wpnSpec = ITEMS_BY_ID[this.slot.equipped?.weapon || 'wpn_01'];
        const wpnWeight = resolveWeaponWeightProfile(wpnSpec);
        const bladeLen = wpnSpec?.visualRecipe?.length ?? 1.15;
        const [rawBase, rawTip] = this.sceneActors.siris.getWeaponBladeSegmentWorld(bladeLen);
        const [scaledBase, scaledTip] = computeScaledRibbonSegment(
          rawBase,
          rawTip,
          wpnWeight.ribbonSpanScale
        );
        this.renderer.vfx.pushBladeSample(
          'player_sword',
          scaledBase,
          scaledTip,
          this.renderer.elapsedTime,
          resolveTrailPaletteKey(wpnSpec)
        );
      }

      if (this._pvpTitanTrailRemainSec > 0) {
        this._pvpTitanTrailRemainSec = Math.max(0, this._pvpTitanTrailRemainSec - dt);
      }
      const isTitanPvpSwinging =
        this.phase === 'ARENA_PVP' &&
        this.mpMatch?.playerRole === 'titan' &&
        (fsmState === DUEL_STATES.TITAN_WINDUP ||
          fsmState === DUEL_STATES.TITAN_ACTIVE_SWING ||
          this._pvpTitanTrailRemainSec > 0);
      const titanSwingingVisual =
        this.sceneActors.titan &&
        this.sceneActors.titan.attachments.has('weapon') &&
        (isTitanPvpSwinging ||
          fsmState === DUEL_STATES.TITAN_ACTIVE_SWING ||
          (fsmState === DUEL_STATES.TITAN_WINDUP &&
            this.combatFSM.currentSwing &&
            this.combatFSM.swingElapsedSec >= 0.35 * (this.combatFSM.currentSwing.scaledWindupSec || 0.55)));
      if (titanSwingingVisual) {
        const titanElem = this.combatFSM.titan.elementalType;
        const titanPalette =
          this.combatFSM.titan.id === 'titan_07'
            ? 'infinity'
            : titanElem && ['fire', 'ice', 'shock', 'poison', 'light', 'dark', 'drain'].includes(titanElem)
              ? titanElem
              : 'physical';
        const [tBase, tTip] = this.sceneActors.titan.getWeaponBladeSegmentWorld(1.30);
        this.renderer.vfx.pushBladeSample(
          'titan_sword',
          tBase,
          tTip,
          this.renderer.elapsedTime,
          titanPalette
        );

        if (this.sceneActors.titan.attachments.has('offhand')) {
          const dbTitanActive = getTitanById(this.combatFSM.titan.id);
          const offWpnId = dbTitanActive?.equipment?.offhandWeaponId || dbTitanActive?.equipment?.weaponId;
          const offWpnSpec = offWpnId ? ITEMS_BY_ID[offWpnId] : null;
          const offLen = offWpnSpec?.visualRecipe?.length ?? 1.05;
          const offPalette = offWpnSpec ? resolveTrailPaletteKey(offWpnSpec) : titanPalette;
          const [offBase, offTip] = getActorOffhandBladeSegmentWorld(this.sceneActors.titan, offLen);
          this.renderer.vfx.pushBladeSample(
            'titan_offhand',
            offBase,
            offTip,
            this.renderer.elapsedTime,
            offPalette
          );
        }
      }

      this._projectActiveStabReticle();

      if (this.phase === 'COMBAT') {
        this._syncCombatHUD();
      } else if (this.phase === 'ARENA_PVP' && this.mpMatch?.playerRole === 'titan') {
        this._syncArenaTitanHUD();
      }
    }

    const camStep = this.renderer.renderFrame(dt);
    this._stepMobileTelemetry(dt);
    this.playtestBot?.onFrame?.(dt, camStep);
    this.zetaHarness?.onRealtimeFrame?.(dt, camStep);
    return camStep;
  }

  getMobileDiagnosticsSnapshot() {
    const mt = this._mobileTelemetry || {};
    const ring = Array.isArray(mt.frameMsRing) ? mt.frameMsRing : [];
    const sorted = ring.length > 0 ? [...ring].sort((a, b) => a - b) : [16.6];
    const meanMs = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
    const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    const maxMs = sorted[sorted.length - 1];
    const resTel = this.renderer?.getResourceTelemetry?.() || {};
    const vramBk = resTel.vramBreakdown || this.renderer?.getVramByteBreakdown?.() || null;
    return {
      ts: Date.now(),
      phase: this.phase,
      nodeId: this.slot?.currentNodeId || null,
      bloodline: this.slot?.bloodline || 1,
      fps: +(1000 / Math.max(1, meanMs)).toFixed(1),
      p95FrameMs: +p95Ms.toFixed(2),
      maxFrameMs: +maxMs.toFixed(2),
      emptySceneFrames: mt.emptySceneFrames || 0,
      lastAssetLoadMs: mt.lastAssetLoadMs || 0,
      isMobileFastPath: Boolean(resTel.isMobileFastPath),
      portraitGuardActive: Boolean(this._portraitGuardActive),
      cachedAssets: resTel.cachedAssets ?? 0,
      evictedAssetCount: resTel.evictedAssetCount ?? 0,
      webglTextures: resTel.webglTextures ?? 0,
      webglGeometries: resTel.webglGeometries ?? 0,
      webglPrograms: resTel.webglPrograms ?? 0,
      pooledUniqueTextures: resTel.pooledUniqueTextures ?? vramBk?.pooledUniqueTextures ?? 0,
      cpuImageBitmapBytes: resTel.cpuImageBitmapBytes ?? vramBk?.cpuImageBitmapBytes ?? 0,
      vramBytes: resTel.vramBytes ?? vramBk?.totalBytes ?? 0,
      vramMB: resTel.vramMB ?? vramBk?.totalMB ?? 0,
      shaderWarmCount: this.renderer?._shaderWarmCount || 0,
      contextLostCount: resTel.contextLostCount ?? 0,
      contextRestoredCount: resTel.contextRestoredCount ?? (this._sceneContextRestores || 0),
      onDevicePack: deviceAssetStore.getStatus(),
      viewport: {
        w: this._viewportWidth?.() || 0,
        h: this._viewportHeight?.() || 0,
        dpr: globalThis.window?.devicePixelRatio || 1,
      },
      userAgent: globalThis.navigator?.userAgent || 'headless',
      errors: (mt.errors || []).slice(-5),
    };
  }

  _stepMobileTelemetry(dt) {
    const mt = this._mobileTelemetry;
    if (!mt) return;
    mt.frameCount = (mt.frameCount || 0) + 1;
    const frameMs = Math.max(0.1, (Number(dt) || 0.016) * 1000);
    mt.frameMsRing.push(frameMs);
    if (mt.frameMsRing.length > 120) mt.frameMsRing.shift();

    if (
      (this.phase === 'TITLE' ||
        this.phase === 'CUTSCENE' ||
        this.phase === 'EXPLORATION' ||
        this.phase === 'COMBAT' ||
        this.phase === 'ARENA_PVP') &&
      (this.renderer?.instances?.size || 0) === 0
    ) {
      mt.emptySceneFrames = (mt.emptySceneFrames || 0) + 1;
    }

    if (!mt.enabled || this.playtestBot || globalThis.navigator?.onLine === false) return;
    const proto = String(globalThis.location?.protocol || '');
    if (proto !== 'http:' && proto !== 'https:') return;

    mt.accumSec = (mt.accumSec || 0) + (Number(dt) || 0.016);
    if (mt.accumSec < 2.5) return;
    mt.accumSec = 0;

    try {
      const payload = JSON.stringify(this.getMobileDiagnosticsSnapshot());
      if (typeof globalThis.fetch === 'function') {
        globalThis.fetch('/__ib_telemetry', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        }).catch(() => {
          mt.enabled = false;
        });
      }
    } catch {
      mt.enabled = false;
    }
  }

  _stepArenaAIKnight(dt) {
    if (!this.combatFSM) return;
    this.aiKnightCooldownSec -= dt;
    this.aiKnightMagicCooldownSec = Math.max(0, (this.aiKnightMagicCooldownSec ?? 0) - dt);
    if (this.aiKnightCooldownSec > 0) return;

    const fsm = this.combatFSM;

    if (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING && fsm.currentSwing) {
      this.aiKnightCooldownSec = 0.28;
      const sw = fsm.currentSwing;
      const roll = this.rng();
      if (sw.parryable && roll < 0.38) {
        const parsedSw = resolveEnemySwingTrajectory(sw);
        const aiParryDir =
          parsedSw?.travelDir !== null && parsedSw?.travelDir !== undefined
            ? ((parsedSw.travelDir + 4) & 7)
            : DIR.L;
        this._arenaAiTelemetry.parriesAttempted += 1;
        fsm.handleIntent({
          type: 'SLASH_SWIPE',
          dir: aiParryDir,
          vector: DIR_VECTORS[aiParryDir],
        });
      } else if (sw.validDodges.length > 0 && roll < 0.72) {
        this._arenaAiTelemetry.dodgesAttempted += 1;
        fsm.handleIntent({ type: 'DODGE_START', side: sw.validDodges[0] });
      } else if (sw.blockBehavior === 'BLOCKABLE' && !fsm.player.shieldBroken && fsm.player.shieldHP > 0) {
        this._arenaAiTelemetry.blocksAttempted += 1;
        fsm.handleIntent({ type: 'BLOCK_START' });
      }
      return;
    }

    if (fsm.block?.held) {
      fsm.handleIntent({ type: 'BLOCK_END' });
    }
    if (fsm.dodge?.held) {
      fsm.handleIntent({ type: 'DODGE_END', side: fsm.dodge.side || 'LEFT' });
    }

    if (fsm.state === DUEL_STATES.SWORD_CLASH_QTE) {
      this.aiKnightCooldownSec = 0.24;
      fsm.handleIntent({ type: 'CLASH_TAP' });
      return;
    }

    if (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) {
      if (fsm.hitstopTimerSec > 0 || !fsm.slashBuffer.canOffensiveCancel()) {
        this.aiKnightCooldownSec = 0.04;
        return;
      }
      this.aiKnightCooldownSec = 0.25;
      const dirs = [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L];
      const pick = dirs[fsm.breakHitsLanded % dirs.length];
      this._arenaAiTelemetry.comboHitsAttempted += 1;
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: pick, vector: DIR_VECTORS[pick] });
      return;
    }

    if (fsm.state === DUEL_STATES.TITAN_GUARD_DEFLECT) {
      this.aiKnightCooldownSec = 0.42;
      this._arenaAiTelemetry.guardProbesDeflected += 1;
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
      return;
    }

    if (fsm.state === DUEL_STATES.NEUTRAL_STANDOFF) {
      if (
        this.aiKnightMagicCooldownSec <= 0 &&
        fsm.magicController?.isReady?.() &&
        this.rng() < 0.35
      ) {
        const castRes = fsm.castPrimaryMagicSpell(0);
        if (castRes?.outcome === 'CAST_SUCCESS') {
          this._arenaAiTelemetry.magicCasts += 1;
          this.aiKnightMagicCooldownSec = 6.5;
          this.aiKnightCooldownSec = 0.55;
        }
      }
    }
  }

  _projectActiveStabReticle() {
    if (!this.combatFSM || !this.sceneActors.titan) return null;
    const snap = this.combatFSM.getSnapshot();
    if (!snap.stabReticle) return null;
    const W = this._viewportWidth();
    const H = this._viewportHeight();
    const sockSpec = STAB_SOCKETS[snap.stabReticle.socket] || STAB_SOCKETS.chest;
    const worldPt = this.sceneActors.titan.getSocketWorldPosition(
      snap.stabReticle.socket,
      sockSpec.localOffset
    );
    const toCam = Vec3.sub(Vec3.create(), this.renderer.camera.eye, worldPt);
    if (Vec3.length(toCam) > 1e-4) {
      Vec3.normalize(toCam, toCam);
      Vec3.scaleAndAdd(worldPt, worldPt, toCam, 0.14);
    }
    const proj = this.renderer.camera.projectToViewport(worldPt, W, H);
    const sx = proj.visible ? proj.x / Math.max(1, W) : 0.52;
    const sy = proj.visible ? proj.y / Math.max(1, H) : 0.46;
    this.combatFSM.stabManager.updateSocketPosition(sx * W, (1.0 - sy) * H);
    if (this.combatFSM.stabManager.activeReticle) {
      this.combatFSM.stabManager.activeReticle.hitboxRadius = Math.max(
        52,
        this.combatFSM.stabManager.activeReticle.hitboxRadius
      );
    }
    return {
      id: snap.stabReticle.socket,
      screenX: sx,
      screenY: sy,
      remainingPct: 1.0 - snap.stabReticle.progress,
    };
  }

  _syncCombatHUD() {
    if (!this.ui || !this.combatFSM) return;
    const snap = this.combatFSM.getSnapshot();
    const stabHud = this._projectActiveStabReticle();

    this.ui.combatHUD.update({
      playerHP: snap.playerHP,
      playerMaxHP: snap.maxPlayerHP,
      titanName: snap.titanName.toUpperCase(),
      titanLevel: snap.titanLevel,
      titanHP: snap.titanHP,
      titanMaxHP: snap.maxTitanHP,
      titanAttackElement: this.combatFSM.titan.elementalType,
      titanResistances: this.combatFSM.titan.resistances,
      titanImmunities: this.combatFSM.titan.immuneToAllElements
        ? ['ALL']
        : this.combatFSM.titan.immunities,
      shieldHP: snap.shieldHP,
      maxShieldHP: snap.maxShieldHP,
      shieldRatio: snap.shieldRatio,
      isBlocking: snap.blocking,
      shieldBroken: snap.shieldBroken,
      superPct: snap.superMeter,
      hasMagicRing: this.combatFSM.magicController.hasCastableSpells(),
      magicPct: snap.magicProgress * 100,
      equippedRingSpells: this.combatFSM.magicController.getEquippedRingSpells(),
      stabReticle: stabHud,
      clashMeter: snap.clashMeter,
      clashBalance: snap.clashBalance,
      runeCanvasActive: snap.magicCanvasOpen,
    });
  }

  _syncArenaTitanHUD() {
    if (!this.ui || !this.combatFSM || !this.arenaTitanCtrl) return;
    const W = this._viewportWidth();
    const H = this._viewportHeight();
    const remSec = this.arenaTitanCtrl.idleExhaustionRemainingSec;
    this.ui.arenaHUD.update({
      subMode: 'TITAN_COMBAT',
      knightWins: this.mpMatch?.knightWins ?? 0,
      titanWins: this.mpMatch?.titanWins ?? 0,
      knightHP: this.combatFSM.player.hp,
      knightMaxHP: this.combatFSM.player.maxHP,
      titanHP: this.combatFSM.titan.hp,
      titanMaxHP: this.combatFSM.titan.maxHP,
      speedPowerSlider: this.arenaTitanCtrl.speedPowerSlider,
      chainPipsRemaining: this.arenaTitanCtrl.remainingPips,
      chainPipsMax: this.arenaTitanCtrl.maxPips,
      idleTimerRemainingSec: remSec,
      idleTimerMaxSec: 4.0,
      furyTier: this.arenaTitanCtrl.furyTier,
      furyChargePct: Math.min(100, (this.arenaTitanCtrl.furyPoints / 3) * 100),
      activeFurySkulls: this.arenaTitanCtrl.activeSkulls.map((sk) => ({
        id: sk.id,
        screenX: sk.x / Math.max(1, W),
        screenY: 1.0 - sk.yUp / Math.max(1, H),
      })),
    });

    const arenaEl = this.ui.arenaHUD?.el;
    if (arenaEl && Array.isArray(arenaEl.children) && arenaEl.children[1]) {
      const idleWrap = arenaEl.children[1];
      const isUrgent = remSec <= 1.5;
      if (idleWrap.style && !idleWrap.hasAttribute?.('data-v2-styled')) {
        idleWrap.style.background = 'rgba(6, 10, 18, 0.92)';
        idleWrap.style.padding = '6px 10px';
        idleWrap.style.borderRadius = '8px';
        idleWrap.style.border = isUrgent
          ? '2px solid #ff3b3b'
          : '1.5px solid rgba(0, 216, 255, 0.85)';
        idleWrap.style.boxShadow = '0 4px 14px rgba(0, 0, 0, 0.75)';
        const children = idleWrap.children || [];
        const labelEl = children[1];
        if (labelEl?.style) {
          labelEl.style.color = isUrgent ? '#ffdede' : '#ffffff';
          labelEl.style.fontWeight = '900';
          labelEl.style.fontSize = '0.78rem';
          labelEl.style.letterSpacing = '0.05em';
          labelEl.style.textShadow = '0 1px 4px #000000';
        }
      }
    }
  }

  startLoop() {
    if (this._rafId !== null || typeof globalThis.requestAnimationFrame !== 'function') return;
    const tick = (nowMs) => {
      if (this._rafId === null) return;
      if (this._lastFrameMs === null) this._lastFrameMs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this._lastFrameMs) * 0.001));
      this._lastFrameMs = nowMs;
      try {
        this.stepFrame(dt);
      } catch (err) {
        console.error('[IB Loop Error]', err);
        this.playtestBot?._recordAnomaly?.('LOOP_EXCEPTION', String(err?.message || err));
      } finally {
        if (this._rafId !== null) {
          this._rafId = globalThis.requestAnimationFrame(tick);
        }
      }
    };
    this._rafId = globalThis.requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this._rafId !== null && typeof globalThis.cancelAnimationFrame === 'function') {
      globalThis.cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._lastFrameMs = null;
  }

  destroy() {
    this.stopLoop();
    this.playtestBot?.destroy?.();
    this.zetaHarness?.destroy?.();
    if (this._orientationResizeTimer) {
      clearTimeout(this._orientationResizeTimer);
      this._orientationResizeTimer = null;
    }
    if (this._unbindOrientationListeners) {
      this._unbindOrientationListeners();
      this._unbindOrientationListeners = null;
    }
    if (this._unbindContextRestored) {
      this._unbindContextRestored();
      this._unbindContextRestored = null;
    }
    if (this._unbindCanvasInput) this._unbindCanvasInput();
    this._syncWeaponTrailElement(null);
    this.gamepad?.destroy?.();
    this.ui?.destroy?.();
    this.audio?.stopMusic(0.05);
  }
}

export async function bootInfinityBladeBrowser(doc = globalThis.document) {
  if (!doc || !doc.body) return null;

  let canvas =
    doc.querySelector('#gl-canvas, #ib-canvas, #game-canvas, canvas');
  if (!canvas) {
    canvas = doc.createElement('canvas');
    canvas.id = 'gl-canvas';
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;display:block;touch-action:none;';
    doc.body.appendChild(canvas);
  }

  let uiRoot =
    doc.querySelector('#ui-root, #ib-ui-root, #app');
  if (!uiRoot) {
    uiRoot = doc.createElement('div');
    uiRoot.id = 'ui-root';
    doc.body.appendChild(uiRoot);
  }

  const game = new InfinityBladeGame({ canvas, uiRoot });
  await game.boot();
  return game;
}

if (typeof globalThis.window !== 'undefined' && typeof globalThis.document !== 'undefined') {
  if (globalThis.document.readyState === 'loading') {
    globalThis.document.addEventListener('DOMContentLoaded', () => {
      bootInfinityBladeBrowser();
    });
  } else {
    bootInfinityBladeBrowser();
  }
}

export {
  resolveIB1MusicTrack,
  ACHIEVEMENTS_DB,
  classifyShieldMaterial,
  clampSwipeSensitivity,
};
