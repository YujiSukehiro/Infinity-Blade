/**
 * Ebbsworn — Complete 28-Foe & Boss Database
 * Exclusive Owner: @enemies-bosses
 * Pure ES2024 module (zero external dependencies; browser WebGL2 + Node test compatible).
 */

export const BONE_INDICES = Object.freeze({
  0: 'Root',
  1: 'Pelvis',
  2: 'Spine_01',
  3: 'Spine_02',
  4: 'Neck',
  5: 'Head',
  6: 'Clavicle.L',
  7: 'UpperArm.L',
  8: 'Forearm.L',
  9: 'Hand.L',
  10: 'ShieldMount.L',
  11: 'Clavicle.R',
  12: 'UpperArm.R',
  13: 'Forearm.R',
  14: 'Hand.R',
  15: 'WeaponMount.R',
  16: 'Thigh.L',
  17: 'Calf.L',
  18: 'Foot.L',
  19: 'Toe.L',
  20: 'Thigh.R',
  21: 'Calf.R',
  22: 'Foot.R',
  23: 'Toe.R',
});

export const BONE_NAME_TO_INDEX = Object.freeze(
  Object.fromEntries(Object.entries(BONE_INDICES).map(([idx, name]) => [name, Number(idx)]))
);

export const STAB_SOCKETS = Object.freeze({
  head: { boneIndex: 5, boneName: 'Head', localOffset: [0.0, 0.08, 0.14], radiusPt: 44 },
  chest: { boneIndex: 3, boneName: 'Spine_02', localOffset: [0.0, 0.12, 0.22], radiusPt: 44 },
  left_shoulder: { boneIndex: 6, boneName: 'Clavicle.L', localOffset: [0.16, 0.04, 0.12], radiusPt: 44 },
  right_rib: { boneIndex: 12, boneName: 'UpperArm.R', localOffset: [-0.14, -0.12, 0.16], radiusPt: 44 },
  stomach: { boneIndex: 2, boneName: 'Spine_01', localOffset: [0.0, 0.04, 0.20], radiusPt: 44 },
  left_knee: { boneIndex: 17, boneName: 'Calf.L', localOffset: [0.0, 0.22, 0.12], radiusPt: 44 },
});

export const RIG_CLASSES = Object.freeze({
  RIG_A_KNIGHT: {
    id: 'RIG_A_KNIGHT',
    name: 'Human-Sized Light Sword & Shield',
    scaleRange: [1.00, 1.08],
    baseHeightMeters: 1.83,
    pelvisHeightMeters: 0.96,
    shoulderWidthScalar: 1.00,
    torsoMassScalar: 1.00,
    headScalar: 1.00,
    hpMult: 1.00,
    atkMult: 1.00,
    weaponConfig: '1H_SWORD_AND_SHIELD',
    disarmable: false,
    maxDisarms: 0,
    defaultNormalChains: ['A1', 'A2'],
    defaultFuryChains: ['A3'],
    specialRigFlags: [],
  },
  RIG_B_BRUTE: {
    id: 'RIG_B_BRUTE',
    name: 'Large Armored Sword & Shield',
    scaleRange: [1.25, 1.40],
    baseHeightMeters: 2.38,
    pelvisHeightMeters: 1.22,
    shoulderWidthScalar: 1.38,
    torsoMassScalar: 1.35,
    headScalar: 1.05,
    hpMult: 1.25,
    atkMult: 1.15,
    weaponConfig: 'HEAVY_1H_AND_TOWER_SHIELD',
    disarmable: false,
    maxDisarms: 0,
    defaultNormalChains: ['B1', 'B2'],
    defaultFuryChains: ['B3'],
    specialRigFlags: ['OVERSIZED_PAULDRONS'],
  },
  RIG_C_DUAL: {
    id: 'RIG_C_DUAL',
    name: 'Dual-Wielding Acrobat / Blademaster',
    scaleRange: [1.05, 1.28],
    baseHeightMeters: 2.05,
    pelvisHeightMeters: 1.04,
    shoulderWidthScalar: 1.08,
    torsoMassScalar: 0.95,
    headScalar: 1.05,
    hpMult: 1.10,
    atkMult: 0.85,
    weaponConfig: 'DUAL_BLADES',
    disarmable: false,
    maxDisarms: 0,
    defaultNormalChains: ['C1'],
    defaultFuryChains: ['C2'],
    specialRigFlags: ['DUAL_WIELD_OFFHAND', 'HEAD_360_YAW_CAPABLE'],
  },
  RIG_D_GIANT: {
    id: 'RIG_D_GIANT',
    name: 'Towering Organic Giant (Club/Axe/Pillar)',
    scaleRange: [1.85, 2.20],
    baseHeightMeters: 3.75,
    pelvisHeightMeters: 1.88,
    shoulderWidthScalar: 1.85,
    torsoMassScalar: 1.90,
    headScalar: 0.85,
    hpMult: 1.50,
    atkMult: 1.40,
    weaponConfig: 'GIANT_1H_OR_2H_PILLAR',
    disarmable: true,
    maxDisarms: 2,
    defaultNormalChains: ['D1'],
    defaultFuryChains: ['D2'],
    disarmedStage1Chains: ['D2'],
    disarmedStage2Chains: ['D3'],
    specialRigFlags: ['DETACHABLE_PRIMARY_WEAPON', 'TWO_HAND_PILLAR_IK'],
  },
  RIG_E_MECH: {
    id: 'RIG_E_MECH',
    name: 'Mechanical Automaton & Exo-Mech',
    scaleRange: [1.80, 2.15],
    baseHeightMeters: 3.55,
    pelvisHeightMeters: 1.80,
    shoulderWidthScalar: 1.75,
    torsoMassScalar: 1.80,
    headScalar: 0.90,
    hpMult: 1.45,
    atkMult: 1.30,
    weaponConfig: 'MECH_WEAPON_AND_INTEGRATED_PLATE',
    disarmable: false,
    maxDisarms: 0,
    defaultNormalChains: ['E1'],
    defaultFuryChains: ['E2'],
    specialRigFlags: ['SPINE_360_TURRET_YAW', 'INTEGRATED_FOREARM_SHIELD', 'DYNAMO_ROTOR_CHILD'],
  },
});

export const EBB_PALETTE_TIERS = Object.freeze([
  {
    tier: 1,
    name: 'Washed Up',
    minEbb: 1,
    maxEbb: 1,
    primaryMetalHex: '#6E6A63',
    secondaryClothHex: '#5A3A2E',
    trimHex: '#8C7248',
    emissiveHex: '#000000',
    metallic: 0.68,
    roughness: 0.56,
    elementalAttackChance: 0.0,
    elementPool: ['Fire', 'Ice', 'Shock', 'Poison'],
    resistanceCount: 0,
    immunityCount: 0,
  },
  {
    tier: 2,
    name: 'Salted',
    minEbb: 2,
    maxEbb: 3,
    primaryMetalHex: '#8F969E',
    secondaryClothHex: '#8A1F1F',
    trimHex: '#B89752',
    emissiveHex: '#224466',
    metallic: 0.82,
    roughness: 0.38,
    elementalAttackChance: 0.50,
    elementPool: ['Fire', 'Ice', 'Shock', 'Poison', 'Drain'],
    resistanceCount: 1,
    immunityCount: 0,
  },
  {
    tier: 3,
    name: 'Glassed',
    minEbb: 4,
    maxEbb: 6,
    primaryMetalHex: '#3D434D',
    secondaryClothHex: '#1F3A68',
    trimHex: '#DFB657',
    emissiveHex: '#00A8E8',
    metallic: 0.90,
    roughness: 0.26,
    elementalAttackChance: 0.85,
    elementPool: ['Fire', 'Ice', 'Shock', 'Poison', 'Drain', 'Light', 'Dark'],
    resistanceCount: 1,
    immunityCount: 1,
  },
  {
    tier: 4,
    name: 'Lit',
    minEbb: 7,
    maxEbb: 9999,
    primaryMetalHex: '#1B1D24',
    secondaryClothHex: '#4A0E17',
    trimHex: '#E5C675',
    emissiveHex: '#00D8FF',
    metallic: 0.94,
    roughness: 0.20,
    elementalAttackChance: 1.00,
    elementPool: ['Fire', 'Ice', 'Shock', 'Poison', 'Drain', 'Light', 'Dark'],
    resistanceCount: 2,
    immunityCount: 2,
  },
]);

export const PROCEDURAL_FOE_NAMES = Object.freeze({
  // Skerrant given names (the wreckers' cant: short, hard, wet; stress on the first syllable).
  personalNames: [
    'Hesk', 'Dunnock', 'Aske', 'Vorrel', 'Thamm', 'Skaila', 'Orrin', 'Brask',
    'Lumme', 'Keddra', 'Varn', 'Tolme', 'Drell', 'Skerr', 'Harrow', 'Veth',
    'Lorrim', 'Tasket', 'Drummel', 'Skove', 'Thessa', 'Garrin', 'Olm', 'Vasket',
    'Reddick', 'Thol', 'Kessa', 'Durn', 'Skallo', 'Merrow', 'Halm', 'Vey',
  ],
  // Role prefixes: what the Stack has done to them.
  prefixes: [
    'Rust', 'Salt', 'Tar', 'Brine', 'Kelp', 'Tallow', 'Shingle',
    'Bilge', 'Barnacle', 'Chain', 'Fog', 'Wrack', 'Pitch', 'Verdigris',
  ],
  // Every wrecker is tied to a ship they stripped (the eight canon wrecks, twice over).
  epithets: [
    'of the Patient Wren', 'of the Maud Ellory', 'of the Brightwater', 'of the Constant Anne',
    'of the Halcyon Debt', 'of the Iron Margaret', 'of the Cormorant', 'of the Small Mercy',
    'off the Patient Wren', 'off the Maud Ellory', 'off the Brightwater', 'off the Constant Anne',
    'off the Halcyon Debt', 'off the Iron Margaret', 'off the Cormorant', 'off the Small Mercy',
  ],
});

export function normalizeElementKey(el) {
  return el ? String(el).trim().toLowerCase() : null;
}

export const ELEMENT_OPPOSITES = Object.freeze({
  Fire: 'Ice',
  Ice: 'Fire',
  Shock: 'Poison',
  Poison: 'Shock',
  Light: 'Dark',
  Dark: 'Light',
  fire: 'ice',
  ice: 'fire',
  shock: 'poison',
  poison: 'shock',
  light: 'dark',
  dark: 'light',
});

export const ALL_ELEMENTS = Object.freeze(['Fire', 'Ice', 'Shock', 'Poison', 'Light', 'Dark', 'Drain']);

export const FOE_ANIMATION_ARCHETYPES = Object.freeze({
  SOVEREIGN_DUELIST: Object.freeze({
    id: 'SOVEREIGN_DUELIST',
    name: 'Long-Reach Lamp Duelist',
    allowSpin360: true,
    servoChassisLock: false,
    gaitStyle: 'aristocratic_measured_stride',
  }),
  SILENT_BLADEMASTER: Object.freeze({
    id: 'SILENT_BLADEMASTER',
    name: 'Silent Coiled Blademaster',
    allowSpin360: true,
    servoChassisLock: false,
    gaitStyle: 'suriashi_gliding_step',
  }),
  PREDATORY_STALKER: Object.freeze({
    id: 'PREDATORY_STALKER',
    name: 'Crouched Predatory Stalker',
    allowSpin360: true,
    servoChassisLock: false,
    gaitStyle: 'low_prowling_stalk',
  }),
  BASTION_EXECUTIONER: Object.freeze({
    id: 'BASTION_EXECUTIONER',
    name: 'Armored Bastion & Executioner',
    allowSpin360: true,
    servoChassisLock: false,
    gaitStyle: 'grounded_plate_march',
  }),
  HULKING_BRUTE_JAILER: Object.freeze({
    id: 'HULKING_BRUTE_JAILER',
    name: 'Hulking Brute & Jailer',
    allowSpin360: false,
    servoChassisLock: false,
    gaitStyle: 'lumbering_brawler_stomp',
  }),
  PRIMAL_MONSTER: Object.freeze({
    id: 'PRIMAL_MONSTER',
    name: 'Hunched Primal Monster',
    allowSpin360: false,
    servoChassisLock: false,
    gaitStyle: 'simian_knuckle_prowl',
  }),
  MONOLITHIC_CONSTRUCT: Object.freeze({
    id: 'MONOLITHIC_CONSTRUCT',
    name: 'Monolithic Stone/Iron Construct',
    allowSpin360: false,
    servoChassisLock: false,
    gaitStyle: 'ponderous_piston_tread',
  }),
  CYBERNETIC_MECHA: Object.freeze({
    id: 'CYBERNETIC_MECHA',
    name: 'Hydraulic Cybernetic Mecha',
    allowSpin360: false,
    servoChassisLock: true,
    gaitStyle: 'quantized_servo_actuation',
  }),
});

function mkProf(archetype, stanceStyle, posturePitchDeg, stanceYawDeg, stanceWidthScalar, crouchDepthMeters, signatureFinisherClip, allowSpinOverride = null) {
  const arch = FOE_ANIMATION_ARCHETYPES[archetype];
  return Object.freeze({
    archetype,
    stanceStyle,
    gaitStyle: arch.gaitStyle,
    allowSpin360: allowSpinOverride == null ? arch.allowSpin360 : Boolean(allowSpinOverride),
    servoChassisLock: arch.servoChassisLock,
    posturePitchDeg,
    stanceYawDeg,
    stanceWidthScalar,
    crouchDepthMeters,
    signatureFinisherClip,
  });
}

export const BESPOKE_FOE_PROFILES = Object.freeze({
  foe_01: mkProf('BASTION_EXECUTIONER', 'phalanx_heater_guard', 4.5, -26, 1.04, 0.062, 'Combo_Finish_Heavy'),
  foe_02: mkProf('PREDATORY_STALKER', 'viper_low_ambush', 13.5, -34, 1.18, 0.135, 'Dual_Cross_Scissor'),
  foe_03: mkProf('BASTION_EXECUTIONER', 'gilded_vanguard_cleaver', 3.0, -20, 1.10, 0.052, 'Combo_Finish_Huge'),
  foe_04: mkProf('SILENT_BLADEMASTER', 'chudan_centerline_poise', 2.2, -32, 1.08, 0.078, 'Combo_Finish_Mega'),
  foe_05: mkProf('BASTION_EXECUTIONER', 'garrow_watch_wall', 5.5, -24, 1.08, 0.068, 'Foe_Shield_Bash_Kick', false),
  foe_06: mkProf('BASTION_EXECUTIONER', 'skirmisher_loose_brawler', 8.5, -30, 1.14, 0.095, 'Combo_Finish_Heavy'),
  foe_07: mkProf('SOVEREIGN_DUELIST', 'keeper_regal_high_point', -2.5, -22, 0.98, 0.032, 'Keeper_Helio_Tempest'),
  foe_08: mkProf('SOVEREIGN_DUELIST', 'scion_mirror_fencer', -1.0, -25, 1.02, 0.044, 'Cantor_Mirror_Fury'),
  foe_09: mkProf('HULKING_BRUTE_JAILER', 'horned_ram_bulwark', 9.5, -16, 1.26, 0.088, 'Foe_Unblockable_Sky_Cleave', false),
  foe_10: mkProf('BASTION_EXECUTIONER', 'cerulean_tower_phalanx', 4.0, -22, 1.12, 0.064, 'Foe_Shield_Bash_Kick', false),
  foe_11: mkProf('BASTION_EXECUTIONER', 'crimson_reaver_wrath', 7.2, -18, 1.16, 0.076, 'Foe_Unblockable_Sky_Cleave', false),
  foe_12: mkProf('SILENT_BLADEMASTER', 'glacial_zanshin_ward', 1.5, -29, 1.05, 0.066, 'Combo_Finish_Huge'),
  foe_13: mkProf('BASTION_EXECUTIONER', 'verdant_oak_bastion', 5.8, -21, 1.15, 0.074, 'Foe_Shield_Bash_Kick', false),
  foe_14: mkProf('HULKING_BRUTE_JAILER', 'pit_brawler_haymaker', 12.0, -14, 1.30, 0.108, 'Combo_Finish_Heavy', false),
  foe_15: mkProf('PREDATORY_STALKER', 'ossuary_feral_hunch', 16.5, -28, 1.24, 0.148, 'Dual_Flurry_L2R'),
  foe_16: mkProf('BASTION_EXECUTIONER', 'necrotic_headsman_heft', 8.0, -15, 1.18, 0.082, 'Foe_Unblockable_Sky_Cleave', false),
  foe_17: mkProf('SOVEREIGN_DUELIST', 'obsidian_dread_sentinel', -1.5, -19, 1.06, 0.038, 'Foe_Unblockable_Sky_Cleave'),
  foe_18: mkProf('SOVEREIGN_DUELIST', 'lamp_court_imperial_command', -3.0, -21, 1.04, 0.035, 'Foe_Unblockable_Sky_Cleave'),
  foe_19: mkProf('PREDATORY_STALKER', 'acrobatic_jester_cocked', 14.5, -36, 1.22, 0.142, 'Jester_Owl_Spin_Flip'),
  foe_20: mkProf('PREDATORY_STALKER', 'reptilian_coiled_raptor', 17.5, -31, 1.26, 0.155, 'Dual_Cross_Scissor'),
  foe_21: mkProf('SILENT_BLADEMASTER', 'tallywife_iaijutsu_coil', 3.5, -35, 1.14, 0.092, 'Dual_Cross_Scissor'),
  foe_22: mkProf('PRIMAL_MONSTER', 'feral_troll_ape_hunch', 18.5, -12, 1.34, 0.145, 'Giant_Overhead_Smash', false),
  foe_23: mkProf('PRIMAL_MONSTER', 'colossal_butcher_slouch', 15.5, -14, 1.30, 0.128, 'Giant_Pillar_Sweep', false),
  foe_24: mkProf('HULKING_BRUTE_JAILER', 'chained_jailer_drag', 11.5, -15, 1.28, 0.112, 'Giant_Overhead_Smash', false),
  foe_25: mkProf('PRIMAL_MONSTER', 'windlass_abyssal_behemoth', 19.5, -11, 1.36, 0.152, 'Giant_Overhead_Smash', false),
  foe_26: mkProf('MONOLITHIC_CONSTRUCT', 'iron_monolith_sentinel', 4.5, -10, 1.28, 0.058, 'Mech_Jet_Leap_Slam', false),
  foe_27: mkProf('MONOLITHIC_CONSTRUCT', 'gilded_colossus_anvil', 3.2, -9, 1.30, 0.052, 'Mech_Jet_Leap_Slam', false),
  foe_28: mkProf('CYBERNETIC_MECHA', 'bellman_servo_turret', 2.0, -8, 1.26, 0.048, 'Bellman_Hydraulic_Slam', false),
});

/**
 * Complete 28-entry Canonical Ebbsworn Bestiary (`foe_01` .. `foe_28`)
 */
export const FOES_DB = Object.freeze([
  // ==================== CLASS A: RIG_A_KNIGHT (8) ====================
  {
    id: 'foe_01',
    index: 1,
    name: 'Shingle-Picker',
    patch: 'v1.0',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.00,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_01.glb',
    castModelPath: 'assets/models/characters/cast/shingle_picker.glb',
    equipment: {
      weaponId: 'wpn_09',
      altWeaponIds: ['wpn_01', 'wpn_04'],
      offhandWeaponId: null,
      shieldId: 'shd_10',
      altShieldIds: ['shd_01', 'shd_02'],
      helmetId: 'hlm_03',
      armorId: 'arm_03',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'knight_surcoat_plate',
      primaryHex: '#565B64',
      secondaryHex: '#941E1E',
      trimHex: '#2B2D33',
      emissiveHex: '#000000',
      skinHex: '#222222',
      metallic: 0.80,
      roughness: 0.42,
      trailHex: '#FF5A1F',
      specialFeatures: ['blackened_plated_crown', 'crimson_surcoat_over_iron'],
    },
    spawnNodes: ['NODE_01', 'NODE_02', 'NODE_03B', 'NODE_07'],
    combatProfile: {
      baseElement: null,
      innateResistances: [],
      innateImmunities: [],
      vulnerableElements: [],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.00,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 1,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'knight_raspy_mid',
    },
  },
  {
    id: 'foe_02',
    index: 2,
    name: 'Gaffman',
    patch: 'v1.0',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.00,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_02.glb',
    castModelPath: 'assets/models/characters/cast/gaffman.glb',
    equipment: {
      weaponId: 'wpn_08',
      altWeaponIds: ['wpn_09', 'wpn_02'],
      offhandWeaponId: null,
      shieldId: 'shd_09',
      altShieldIds: ['shd_10'],
      helmetId: 'hlm_24',
      armorId: 'arm_01',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'sleek_rogue_brigandine',
      primaryHex: '#2E3138',
      secondaryHex: '#4E3B2B',
      trimHex: '#8E6F3E',
      emissiveHex: '#FF4500',
      skinHex: '#222222',
      metallic: 0.65,
      roughness: 0.44,
      trailHex: '#52D017',
      specialFeatures: ['fiery_visor_slit', 'crouched_fencing_posture'],
    },
    spawnNodes: ['NODE_03B', 'NODE_07', 'NODE_08'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: ['Poison'],
      innateImmunities: [],
      vulnerableElements: ['Shock'],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.15,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'assassin_hiss_high',
    },
  },
  {
    id: 'foe_03',
    index: 3,
    name: 'Prize-Master',
    patch: 'v1.2',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.02,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_03.glb',
    castModelPath: 'assets/models/characters/cast/prize_master.glb',
    equipment: {
      weaponId: 'wpn_05',
      altWeaponIds: ['wpn_37'],
      offhandWeaponId: null,
      shieldId: 'shd_16',
      altShieldIds: ['shd_17'],
      helmetId: 'hlm_02',
      armorId: 'arm_02',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'cavalry_bronze_cuirass',
      primaryHex: '#A67B44',
      secondaryHex: '#3C5238',
      trimHex: '#D8B268',
      emissiveHex: '#48D1CC',
      skinHex: '#2A2522',
      metallic: 0.86,
      roughness: 0.34,
      trailHex: '#66E0FF',
      specialFeatures: ['crested_cavalry_sallet', 'tiered_shoulder_lames'],
    },
    spawnNodes: ['NODE_03B', 'NODE_04', 'NODE_09'],
    combatProfile: {
      baseElement: 'Ice',
      innateResistances: ['Fire', 'Shock'],
      innateImmunities: [],
      vulnerableElements: [],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.06,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'knight_baritone',
    },
  },
  {
    id: 'foe_04',
    index: 4,
    name: 'Chainwarden',
    patch: 'v1.2',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.04,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_04.glb',
    castModelPath: 'assets/models/characters/cast/chainwarden.glb',
    equipment: {
      weaponId: 'wpn_52',
      altWeaponIds: ['wpn_27'],
      offhandWeaponId: null,
      shieldId: 'shd_23',
      altShieldIds: ['shd_02'],
      helmetId: 'hlm_24',
      armorId: 'arm_07',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'stealth_night_plate',
      primaryHex: '#1C2230',
      secondaryHex: '#10131A',
      trimHex: '#8CA4C0',
      emissiveHex: '#00E5FF',
      skinHex: '#181A20',
      metallic: 0.90,
      roughness: 0.25,
      trailHex: '#00E5FF',
      specialFeatures: ['cyan_seam_conduits', 'razor_overlapping_lames'],
    },
    spawnNodes: ['NODE_07', 'NODE_08', 'NODE_14B'],
    combatProfile: {
      baseElement: 'Shock',
      innateResistances: ['Fire', 'Light', 'Dark'],
      innateImmunities: [],
      vulnerableElements: ['Poison'],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.22,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'lamp_court_guard_filtered',
    },
  },
  {
    id: 'foe_05',
    index: 5,
    name: 'Lantern-Jack',
    patch: 'v1.2',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.02,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_05.glb',
    castModelPath: 'assets/models/characters/cast/lantern_jack.glb',
    equipment: {
      weaponId: 'wpn_21',
      altWeaponIds: ['wpn_09'],
      offhandWeaponId: null,
      shieldId: 'shd_15',
      altShieldIds: ['shd_06'],
      helmetId: 'hlm_22',
      armorId: 'arm_01',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'studded_leather_kabuto',
      primaryHex: '#4E3829',
      secondaryHex: '#2B2623',
      trimHex: '#A69F94',
      emissiveHex: '#38B6FF',
      skinHex: '#2C2520',
      metallic: 0.62,
      roughness: 0.48,
      trailHex: '#38B6FF',
      specialFeatures: ['oroku_crescent_horns', 'brigandine_skirt'],
    },
    spawnNodes: ['NODE_04', 'NODE_05', 'NODE_14B'],
    combatProfile: {
      baseElement: 'Shock',
      innateResistances: ['Ice', 'Shock'],
      innateImmunities: [],
      vulnerableElements: ['Poison'],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.08,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'knight_baritone',
    },
  },
  {
    id: 'foe_06',
    index: 6,
    name: 'Pressed Hand',
    patch: 'v1.2',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.00,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_06.glb',
    castModelPath: 'assets/models/characters/cast/pressed_hand.glb',
    equipment: {
      weaponId: 'wpn_24',
      altWeaponIds: ['wpn_25'],
      offhandWeaponId: null,
      shieldId: 'shd_07',
      altShieldIds: ['shd_02'],
      helmetId: 'hlm_19',
      armorId: 'arm_01',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'weathered_leather_centurion',
      primaryHex: '#4A3628',
      secondaryHex: '#3B3E42',
      trimHex: '#B89A5A',
      emissiveHex: '#59C938',
      skinHex: '#2C2520',
      metallic: 0.64,
      roughness: 0.46,
      trailHex: '#FF5A1F',
      specialFeatures: ['trajan_bladed_mohawk_crest', 'asymmetrical_pauldron'],
    },
    spawnNodes: ['NODE_01', 'NODE_04', 'NODE_12'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: ['Poison'],
      innateImmunities: [],
      vulnerableElements: ['Shock'],
      normalChains: ['A1', 'A2'],
      furyChains: ['A3'],
      speedScalar: 1.05,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'knight_raspy_mid',
    },
  },
  {
    id: 'foe_07',
    index: 7,
    name: 'The Keeper of the False Light',
    patch: 'v1.0',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.08,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_07.glb',
    castModelPath: 'assets/models/characters/cast/the_keeper.glb',
    equipment: {
      weaponId: 'wpn_43',
      altWeaponIds: ['wpn_34'],
      offhandWeaponId: null,
      shieldId: 'shd_12',
      altShieldIds: [],
      helmetId: 'hlm_23',
      armorId: 'arm_06',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'helio_lamp_court_sovereign',
      primaryHex: '#D8D4C8',
      secondaryHex: '#E6CFA0',
      trimHex: '#22262E',
      emissiveHex: '#00D8FF',
      skinHex: '#181A20',
      metallic: 0.94,
      roughness: 0.18,
      trailHex: '#00D8FF',
      specialFeatures: [
        'eyeless_3_spire_helio_crown',
        'chevron_fluted_helio_plate',
        'relic_blade_blue_slash_arc',
      ],
    },
    spawnNodes: ['NODE_00', 'NODE_11'],
    combatProfile: {
      baseElement: 'Light',
      secondaryElement: 'Fire',
      innateResistances: ['Shock', 'Poison'],
      innateImmunities: [],
      immuneToAllMagicAndElementsAtLevel: 100,
      vulnerableElements: [],
      normalChains: ['GK-1', 'GK-2'],
      furyChains: ['GK-3'],
      speedScalar: 1.18,
      lowHpRageThreshold: 0.33,
      midFightDisarmThreshold: 0.33,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      unlocksStoreItemId: 'wpn_43',
      voiceProfile: 'keeper_regal_skerrant',
    },
  },
  {
    id: 'foe_08',
    index: 8,
    name: 'Mistress Evenlode, the Cantor',
    patch: 'v1.2',
    rigClass: 'RIG_A_KNIGHT',
    scale: 1.00,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_08.glb',
    castModelPath: 'assets/models/characters/cast/mistress_evenlode.glb',
    equipment: {
      weaponId: 'wpn_10',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_28',
      altShieldIds: ['shd_08'],
      helmetId: 'hlm_06',
      armorId: 'arm_04',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'ancestral_gothic_plate',
      primaryHex: '#7A8EA8',
      secondaryHex: '#232B38',
      trimHex: '#C4C9D4',
      emissiveHex: '#7B2CBF',
      skinHex: '#D2B49C',
      metallic: 0.88,
      roughness: 0.28,
      trailHex: '#8A2BE2',
      specialFeatures: ['blue_steel_hawk_armet', 'claymourn_notched_blade', 'dark_aura_wisps'],
    },
    spawnNodes: ['NODE_18'],
    combatProfile: {
      baseElement: 'Dark',
      elementalDamageRatio: 0.45,
      innateResistances: ['Shock', 'Light', 'Drain'],
      innateImmunities: [],
      vulnerableElements: ['Light'],
      normalChains: ['A2', 'A1'],
      furyChains: ['A3'],
      speedScalar: 1.38,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      mirrorsPlayerStats: true,
      minMirrorHp: 12000,
      minMirrorSlashDmg: 950,
      guaranteedDropItemId: null,
      voiceProfile: 'cantor_mocking_skerrant',
    },
  },

  // ==================== CLASS B: RIG_B_BRUTE (10) ====================
  {
    id: 'foe_09',
    index: 9,
    name: 'Figurehead-Bearer',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.30,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_09.glb',
    equipment: {
      weaponId: 'wpn_22',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_03',
      altShieldIds: [],
      helmetId: 'hlm_05',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'fur_chainmail_brute',
      primaryHex: '#5A534C',
      secondaryHex: '#4A3728',
      trimHex: '#8A6F48',
      emissiveHex: '#000000',
      skinHex: '#8E7B6D',
      metallic: 0.72,
      roughness: 0.52,
      trailHex: '#FF5A1F',
      specialFeatures: ['wide_bull_horns', 'fur_shoulder_pelt', 'rusted_pauldron_chains'],
    },
    spawnNodes: ['NODE_01', 'NODE_07'],
    combatProfile: {
      baseElement: null,
      innateResistances: [],
      innateImmunities: [],
      vulnerableElements: [],
      normalChains: ['B1', 'B2'],
      furyChains: ['B3'],
      speedScalar: 0.96,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'brute_roar_deep',
    },
  },
  {
    id: 'foe_10',
    index: 10,
    name: 'Corposant Brute',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.32,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_10.glb',
    castModelPath: 'assets/models/characters/cast/signal_brute.glb',
    equipment: {
      weaponId: 'wpn_07',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_06',
      altShieldIds: [],
      helmetId: 'hlm_08',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'paladin_royal_heavy_plate',
      primaryHex: '#254E8A',
      secondaryHex: '#AFC0D8',
      trimHex: '#D4AF37',
      emissiveHex: '#00C8FF',
      skinHex: '#1E2430',
      metallic: 0.90,
      roughness: 0.28,
      trailHex: '#00C8FF',
      specialFeatures: ['enclosed_paladin_greathelm', 'electric_arc_particles', 'electronic_laugh'],
    },
    spawnNodes: ['NODE_04', 'NODE_08'],
    combatProfile: {
      baseElement: 'Shock',
      innateResistances: ['Shock'],
      innateImmunities: ['Shock'],
      vulnerableElements: ['Poison'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.04,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'paladin_electronic_vocoder',
    },
  },
  {
    id: 'foe_11',
    index: 11,
    name: 'Flare Brute',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.32,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_11.glb',
    castModelPath: 'assets/models/characters/cast/signal_brute.glb',
    equipment: {
      weaponId: 'wpn_18',
      altWeaponIds: ['wpn_29'],
      offhandWeaponId: null,
      shieldId: 'shd_06',
      altShieldIds: [],
      helmetId: 'hlm_08',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'paladin_royal_heavy_plate',
      primaryHex: '#7A1C14',
      secondaryHex: '#2C2220',
      trimHex: '#E07A22',
      emissiveHex: '#FF5500',
      skinHex: '#221410',
      metallic: 0.86,
      roughness: 0.34,
      trailHex: '#FF5500',
      specialFeatures: ['enclosed_paladin_greathelm', 'molten_fissure_plate', 'ember_sparks'],
    },
    spawnNodes: ['NODE_04', 'NODE_05'],
    combatProfile: {
      baseElement: 'Fire',
      innateResistances: ['Fire'],
      innateImmunities: ['Fire'],
      vulnerableElements: ['Ice'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.04,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'paladin_furnace_growl',
    },
  },
  {
    id: 'foe_12',
    index: 12,
    name: 'Rime Brute',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.32,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_12.glb',
    castModelPath: 'assets/models/characters/cast/signal_brute.glb',
    equipment: {
      weaponId: 'wpn_17',
      altWeaponIds: ['wpn_33'],
      offhandWeaponId: null,
      shieldId: 'shd_06',
      altShieldIds: ['shd_13'],
      helmetId: 'hlm_08',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'paladin_royal_heavy_plate',
      primaryHex: '#A6D8E8',
      secondaryHex: '#E8F6FA',
      trimHex: '#5C8EA8',
      emissiveHex: '#80F0FF',
      skinHex: '#1C2D36',
      metallic: 0.85,
      roughness: 0.24,
      trailHex: '#80F0FF',
      specialFeatures: ['enclosed_paladin_greathelm', 'rime_frost_crust', 'cold_mist_breath'],
    },
    spawnNodes: ['NODE_08', 'NODE_09'],
    combatProfile: {
      baseElement: 'Ice',
      innateResistances: ['Ice'],
      innateImmunities: ['Ice'],
      vulnerableElements: ['Fire'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.02,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'paladin_echo_chill',
    },
  },
  {
    id: 'foe_13',
    index: 13,
    name: 'Verdigris Brute',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.32,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_13.glb',
    castModelPath: 'assets/models/characters/cast/signal_brute.glb',
    equipment: {
      weaponId: 'wpn_25',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_06',
      altShieldIds: ['shd_19'],
      helmetId: 'hlm_08',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'paladin_royal_heavy_plate',
      primaryHex: '#3B4236',
      secondaryHex: '#4E5B31',
      trimHex: '#7A8C45',
      emissiveHex: '#66FF22',
      skinHex: '#1E241B',
      metallic: 0.78,
      roughness: 0.42,
      trailHex: '#66FF22',
      specialFeatures: ['enclosed_paladin_greathelm', 'acid_patina_plate', 'toxin_drip'],
    },
    spawnNodes: ['NODE_05', 'NODE_14B'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: ['Poison'],
      innateImmunities: ['Poison'],
      vulnerableElements: ['Shock'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.03,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'paladin_gurgle_low',
    },
  },
  {
    id: 'foe_14',
    index: 14,
    name: 'Stevedore',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.35,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_14.glb',
    castModelPath: 'assets/models/characters/cast/stevedore.glb',
    equipment: {
      weaponId: 'wpn_11',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_02',
      altShieldIds: [],
      helmetId: 'hlm_15',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'bare_chested_scarred_brute',
      primaryHex: '#52565C',
      secondaryHex: '#403126',
      trimHex: '#786D5F',
      emissiveHex: '#4EC928',
      skinHex: '#9C9690',
      metallic: 0.55,
      roughness: 0.62,
      trailHex: '#52D017',
      specialFeatures: ['bare_chest_twin_x_scars', 'odins_wisdom_winged_helm', 'heavy_iron_kilt'],
    },
    spawnNodes: ['NODE_02', 'NODE_09', 'NODE_12'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: [],
      innateImmunities: [],
      vulnerableElements: ['Shock'],
      normalChains: ['B1', 'B2'],
      furyChains: ['B3'],
      speedScalar: 1.00,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'brute_roar_deep',
    },
  },
  {
    id: 'foe_15',
    index: 15,
    name: 'Ballast-Bearer',
    patch: 'v1.1',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.34,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_15.glb',
    castModelPath: 'assets/models/characters/cast/ballast_bearer.glb',
    equipment: {
      weaponId: 'wpn_15',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_05',
      altShieldIds: [],
      helmetId: 'hlm_14',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'bone_lashed_necrotic_plate',
      primaryHex: '#DFD6C2',
      secondaryHex: '#5C1919',
      trimHex: '#3A322D',
      emissiveHex: '#C9184A',
      skinHex: '#2B2121',
      metallic: 0.32,
      roughness: 0.64,
      trailHex: '#C9184A',
      specialFeatures: ['horned_bleached_skull_helm', 'ribcage_bone_armor', 'banshee_enrage_shriek'],
    },
    spawnNodes: ['NODE_05', 'NODE_07'],
    combatProfile: {
      baseElement: 'Drain',
      innateResistances: ['Fire', 'Ice'],
      innateImmunities: [],
      vulnerableElements: ['Light'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.12,
      lowHpRageThreshold: 0.40,
      parriesRequiredBase: 2,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'marrow_fiend_banshee',
    },
  },
  {
    id: 'foe_16',
    index: 16,
    name: 'Hatchwarden',
    patch: 'v1.4',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.36,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_16.glb',
    equipment: {
      weaponId: 'wpn_37',
      altWeaponIds: ['wpn_42'],
      offhandWeaponId: null,
      shieldId: 'shd_19',
      altShieldIds: ['shd_03'],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'savage_berserker_fur_chains',
      primaryHex: '#48392E',
      secondaryHex: '#691D1D',
      trimHex: '#9E7B46',
      emissiveHex: '#B81D24',
      skinHex: '#7D6859',
      metallic: 0.64,
      roughness: 0.54,
      trailHex: '#C9184A',
      specialFeatures: ['decapitated_horse_head_helm', 'bloodied_iron_chains', 'bronze_trophies'],
    },
    spawnNodes: ['NODE_02'],
    combatProfile: {
      baseElement: 'Drain',
      innateResistances: ['Poison'],
      innateImmunities: [],
      vulnerableElements: [],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.16,
      lowHpRageThreshold: 0.38,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'berserker_snarl_deep',
    },
  },
  {
    id: 'foe_17',
    index: 17,
    name: 'Brannoch Tole, the Shingle Reeve',
    patch: 'v1.0',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.38,
    isBoss: true,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_17.glb',
    castModelPath: 'assets/models/characters/cast/brannoch_tole.glb',
    equipment: {
      weaponId: 'wpn_32',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_04',
      altShieldIds: [],
      helmetId: 'hlm_11',
      armorId: 'arm_07',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'towering_obsidian_champion',
      primaryHex: '#15161B',
      secondaryHex: '#28152E',
      trimHex: '#4F5461',
      emissiveHex: '#B5179E',
      skinHex: '#0F0F12',
      metallic: 0.92,
      roughness: 0.22,
      trailHex: '#B5179E',
      specialFeatures: ['towering_horned_dark_helm', 'crimson_violet_soul_visor', 'obsidian_aegis_plate'],
    },
    spawnNodes: ['NODE_00', 'NODE_10'],
    combatProfile: {
      baseElement: 'Drain',
      drainHealRatio: 0.50,
      innateResistances: ['Dark', 'Drain'],
      innateImmunities: [],
      vulnerableElements: ['Light'],
      normalChains: ['B1', 'B2'],
      furyChains: ['B3'],
      speedScalar: 1.10,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'reeve_hollow_bass',
    },
  },
  {
    id: 'foe_18',
    index: 18,
    name: 'The Briner',
    patch: 'v1.2',
    rigClass: 'RIG_B_BRUTE',
    scale: 1.40,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_18.glb',
    equipment: {
      weaponId: 'wpn_47',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'shd_27',
      altShieldIds: [],
      helmetId: 'hlm_29',
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'golden_lamp_court_warlord_plate',
      primaryHex: '#D4A843',
      secondaryHex: '#4A2416',
      trimHex: '#FFF0B8',
      emissiveHex: '#FF4800',
      skinHex: '#1F1410',
      metallic: 0.95,
      roughness: 0.19,
      trailHex: '#FF4800',
      specialFeatures: ['golden_lamp_court_war_crown', 'goat_skull_enslaver_mace', 'molten_vulcanis_shield'],
    },
    spawnNodes: ['NODE_17'],
    combatProfile: {
      baseElement: 'Fire',
      secondaryElement: 'Drain',
      drainHealRatio: 0.50,
      innateResistances: ['Shock', 'Light', 'Dark'],
      innateImmunities: ['Fire', 'Shock'],
      vulnerableElements: ['Ice'],
      normalChains: ['B2', 'B1'],
      furyChains: ['B3'],
      speedScalar: 1.35,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 4,
      disarmable: false,
      baseBossLevel: 150,
      baseBossHp: 42000,
      ngPlusLevelStep: 100,
      guaranteedDropItemId: 'wpn_44',
      voiceProfile: 'briner_booming_skerrant',
    },
  },

  // ==================== CLASS C: RIG_C_DUAL (3) ====================
  {
    id: 'foe_19',
    index: 19,
    name: 'Rigger',
    patch: 'v1.2',
    rigClass: 'RIG_C_DUAL',
    scale: 1.22,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_19.glb',
    castModelPath: 'assets/models/characters/cast/rigger.glb',
    equipment: {
      weaponId: 'wpn_26',
      altWeaponIds: ['wpn_05'],
      offhandWeaponId: 'wpn_26',
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'carved_wood_harlequin_lamellar',
      primaryHex: '#8C6239',
      secondaryHex: '#A62626',
      trimHex: '#D9B36C',
      emissiveHex: '#FF2A00',
      skinHex: '#D8CCB8',
      metallic: 0.35,
      roughness: 0.58,
      trailHex: '#52D017',
      specialFeatures: ['two_faced_jester_mask_360', 'owl_head_spin', 'harlequin_motley_lamellar'],
    },
    spawnNodes: ['NODE_02', 'NODE_09', 'NODE_13'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: ['Shock'],
      innateImmunities: [],
      vulnerableElements: ['Fire'],
      normalChains: ['C1'],
      furyChains: ['C2'],
      speedScalar: 1.18,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'wood_jester_manic_giggle',
    },
  },
  {
    id: 'foe_20',
    index: 20,
    name: 'Flenser',
    patch: 'v1.2',
    rigClass: 'RIG_C_DUAL',
    scale: 1.26,
    isBoss: false,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_20.glb',
    equipment: {
      weaponId: 'wpn_46',
      altWeaponIds: [],
      offhandWeaponId: 'wpn_46',
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'chitinous_carapace_blademaster',
      primaryHex: '#4A4333',
      secondaryHex: '#2E4A29',
      trimHex: '#9C8A54',
      emissiveHex: '#68FF00',
      skinHex: '#22281E',
      metallic: 0.68,
      roughness: 0.40,
      trailHex: '#68FF00',
      specialFeatures: ['insectoid_mandible_visor', 'segmented_chitin_carapace', 'twin_poison_scythes'],
    },
    spawnNodes: ['NODE_05', 'NODE_13'],
    combatProfile: {
      baseElement: 'Poison',
      innateResistances: ['Poison'],
      innateImmunities: ['Poison'],
      vulnerableElements: ['Shock'],
      normalChains: ['C1'],
      furyChains: ['C2'],
      speedScalar: 1.20,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'sorok_chitter_rasp',
    },
  },
  {
    id: 'foe_21',
    index: 21,
    name: 'Isaude Pell, the Tallywife',
    patch: 'v1.2',
    rigClass: 'RIG_C_DUAL',
    scale: 1.12,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_21.glb',
    castModelPath: 'assets/models/characters/cast/isaude_pell.glb',
    equipment: {
      weaponId: 'wpn_05',
      altWeaponIds: ['wpn_45'],
      offhandWeaponId: 'wpn_45',
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'hooded_lamp_court_shinobi',
      primaryHex: '#242028',
      secondaryHex: '#6E141E',
      trimHex: '#B8B8C8',
      emissiveHex: '#70E8FF',
      skinHex: '#1B1920',
      metallic: 0.72,
      roughness: 0.36,
      trailHex: '#70E8FF',
      specialFeatures: ['tattered_crimson_shadow_hood', 'twin_wormwood_silver_katanas'],
    },
    spawnNodes: ['NODE_15'],
    combatProfile: {
      baseElement: 'Ice',
      innateResistances: ['Ice', 'Poison'],
      innateImmunities: ['Ice'],
      vulnerableElements: ['Fire'],
      normalChains: ['C1'],
      furyChains: ['C2'],
      speedScalar: 1.25,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      baseBossLevel: 50,
      baseBossHp: 7200,
      ngPlusLevelStep: 100,
      guaranteedDropItemId: 'rng_17',
      voiceProfile: 'tallywife_whisper_skerrant',
    },
  },

  // ==================== CLASS D: RIG_D_GIANT (4) ====================
  {
    id: 'foe_22',
    index: 22,
    name: 'Tide-Ox',
    patch: 'v1.0',
    rigClass: 'RIG_D_GIANT',
    scale: 2.05,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_22.glb',
    castModelPath: 'assets/models/characters/cast/hulk.glb',
    equipment: {
      weaponId: 'wpn_31',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: ['prop_tree_trunk', 'bare_fists'],
    },
    visualRecipe: {
      bodyArchetype: 'hulking_kavre_troll',
      primaryHex: '#5E6354',
      secondaryHex: '#4A3B2C',
      trimHex: '#524B44',
      emissiveHex: '#000000',
      skinHex: '#6B705E',
      metallic: 0.25,
      roughness: 0.78,
      trailHex: '#FF5A1F',
      specialFeatures: ['blinding_kavre_iron_mask', 'iron_wrist_shackles', 'disarmable_tree_trunk'],
    },
    spawnNodes: ['NODE_04', 'NODE_06', 'NODE_09'],
    combatProfile: {
      baseElement: null,
      innateResistances: [],
      innateImmunities: [],
      vulnerableElements: ['Fire'],
      normalChains: ['D1'],
      furyChains: ['D2'],
      speedScalar: 0.95,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: true,
      maxDisarms: 2,
      guaranteedDropItemId: null,
      voiceProfile: 'troll_bellow_subbass',
    },
  },
  {
    id: 'foe_23',
    index: 23,
    name: 'Mastbreaker',
    patch: 'v1.0',
    rigClass: 'RIG_D_GIANT',
    scale: 2.00,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_23.glb',
    castModelPath: 'assets/models/characters/cast/hulk.glb',
    equipment: {
      weaponId: 'wpn_05',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: null,
      altShieldIds: [],
      helmetId: 'hlm_04',
      armorId: null,
      disarmBackupWeapons: ['prop_stone_pillar', 'bare_fists'],
    },
    visualRecipe: {
      bodyArchetype: 'decaying_giant_executioner',
      primaryHex: '#5C5F66',
      secondaryHex: '#443227',
      trimHex: '#6E1919',
      emissiveHex: '#66E0FF',
      skinHex: '#9EA39A',
      metallic: 0.45,
      roughness: 0.66,
      trailHex: '#66E0FF',
      specialFeatures: [
        'oversized_gray_raulum_helm',
        'tattered_butcher_apron',
        'blood_stained_boot_soles',
        'disarmable_stone_pillar',
      ],
    },
    spawnNodes: ['NODE_08', 'NODE_12', 'NODE_14B'],
    combatProfile: {
      baseElement: 'Ice',
      innateResistances: ['Ice'],
      innateImmunities: [],
      vulnerableElements: ['Fire'],
      normalChains: ['D1'],
      furyChains: ['D2'],
      speedScalar: 0.98,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: true,
      maxDisarms: 2,
      guaranteedDropItemId: null,
      voiceProfile: 'giant_groan_deep',
    },
  },
  {
    id: 'foe_24',
    index: 24,
    name: 'Dredger',
    patch: 'v1.2',
    rigClass: 'RIG_D_GIANT',
    scale: 2.10,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_24.glb',
    castModelPath: 'assets/models/characters/cast/hulk.glb',
    equipment: {
      weaponId: 'wpn_36',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: ['prop_stone_pillar', 'bare_fists'],
    },
    visualRecipe: {
      bodyArchetype: 'stitched_chainmail_giant',
      primaryHex: '#4E4A46',
      secondaryHex: '#6B5548',
      trimHex: '#3A3532',
      emissiveHex: '#FF5500',
      skinHex: '#8C7D70',
      metallic: 0.58,
      roughness: 0.60,
      trailHex: '#FF5500',
      specialFeatures: ['spiked_iron_cage_helm', 'stitched_frankenstein_flesh', 'tattered_chainmail'],
    },
    spawnNodes: ['NODE_06', 'NODE_09', 'NODE_12'],
    combatProfile: {
      baseElement: 'Fire',
      secondaryElement: 'Dark',
      innateResistances: ['Fire', 'Dark'],
      innateImmunities: [],
      vulnerableElements: ['Ice', 'Light'],
      normalChains: ['D1'],
      furyChains: ['D2'],
      speedScalar: 1.00,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: true,
      maxDisarms: 2,
      guaranteedDropItemId: null,
      voiceProfile: 'troll_bellow_subbass',
    },
  },
  {
    id: 'foe_25',
    index: 25,
    name: 'Hob Capstan, the Windlass',
    patch: 'v1.2',
    rigClass: 'RIG_D_GIANT',
    scale: 2.20,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_25.glb',
    castModelPath: 'assets/models/characters/cast/hob_capstan.glb',
    equipment: {
      weaponId: 'prop_skeleton_pillar',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: null,
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'behemoth_lamp_court_king',
      primaryHex: '#59483B',
      secondaryHex: '#D8CEBE',
      trimHex: '#3B322C',
      emissiveHex: '#FF8800',
      skinHex: '#6E5A4B',
      metallic: 0.36,
      roughness: 0.72,
      trailHex: '#FF5A1F',
      specialFeatures: ['horned_bone_iron_crown', 'skeleton_bound_stone_pillar', 'heavy_prison_chains'],
    },
    spawnNodes: ['NODE_16'],
    combatProfile: {
      baseElement: null,
      innateResistances: ['Shock', 'Drain'],
      innateImmunities: [],
      vulnerableElements: ['Fire'],
      fireVulnerabilityMultiplier: 1.50,
      normalChains: ['D2'],
      furyChains: ['D2'],
      speedScalar: 1.08,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      maxDisarms: 0,
      baseBossLevel: 100,
      baseBossHp: 24500,
      ngPlusLevelStep: 100,
      guaranteedDropItemId: 'shd_25',
      voiceProfile: 'windlass_earthshaking_roar',
    },
  },

  // ==================== CLASS E: RIG_E_MECH (3) ====================
  {
    id: 'foe_26',
    index: 26,
    name: 'Lamp-Engine',
    patch: 'v1.0',
    rigClass: 'RIG_E_MECH',
    scale: 1.90,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_26.glb',
    castModelPath: 'assets/models/characters/cast/lamp_engine.glb',
    equipment: {
      weaponId: 'wpn_28',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'integrated_wrought_iron_plate',
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'wrought_iron_clockwork_automaton',
      primaryHex: '#383B40',
      secondaryHex: '#8C6D3F',
      trimHex: '#595E66',
      emissiveHex: '#00C8FF',
      skinHex: '#22252A',
      metallic: 0.92,
      roughness: 0.34,
      trailHex: '#00C8FF',
      specialFeatures: [
        'riveted_furnace_ocular_head',
        'exposed_spinning_brass_gears',
        'spinning_kraken_dynamo',
        'integrated_left_iron_plate',
      ],
    },
    spawnNodes: ['NODE_06', 'NODE_09', 'NODE_12'],
    combatProfile: {
      baseElement: 'Shock',
      innateResistances: ['Shock', 'Ice'],
      innateImmunities: ['Poison', 'Drain'],
      vulnerableElements: [],
      normalChains: ['E1'],
      furyChains: ['E1'],
      speedScalar: 1.00,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'golem_hydraulic_servo',
    },
  },
  {
    id: 'foe_27',
    index: 27,
    name: 'Buoy-Walker',
    patch: 'v1.0',
    rigClass: 'RIG_E_MECH',
    scale: 1.95,
    isBoss: false,
    isMiniBoss: true,
    modelPath: 'assets/models/characters/foe_27.glb',
    equipment: {
      weaponId: 'wpn_14',
      altWeaponIds: [],
      offhandWeaponId: null,
      shieldId: 'integrated_electrum_plate',
      altShieldIds: [],
      helmetId: null,
      armorId: null,
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'gilded_electrum_clockwork_automaton',
      primaryHex: '#D8B458',
      secondaryHex: '#4E545C',
      trimHex: '#FFF2C2',
      emissiveHex: '#00E5FF',
      skinHex: '#2A2D32',
      metallic: 0.96,
      roughness: 0.18,
      trailHex: '#00E5FF',
      specialFeatures: [
        'golden_electrum_sentinel_crest',
        'gleaming_sanctum_armor_plates',
        'integrated_electrum_shield_plate',
      ],
    },
    spawnNodes: ['NODE_09'],
    combatProfile: {
      baseElement: 'Shock',
      innateResistances: ['Fire', 'Ice', 'Shock'],
      innateImmunities: ['Poison', 'Drain'],
      vulnerableElements: [],
      normalChains: ['E1'],
      furyChains: ['E1'],
      speedScalar: 1.06,
      lowHpRageThreshold: 0.35,
      parriesRequiredBase: 3,
      disarmable: false,
      guaranteedDropItemId: null,
      voiceProfile: 'golem_hydraulic_servo',
    },
  },
  {
    id: 'foe_28',
    index: 28,
    name: 'Fathom Nine, the Bellman',
    patch: 'v1.2',
    rigClass: 'RIG_E_MECH',
    scale: 2.15,
    isBoss: true,
    isMiniBoss: false,
    modelPath: 'assets/models/characters/foe_28.glb',
    castModelPath: 'assets/models/characters/cast/fathom_nine.glb',
    equipment: {
      weaponId: 'wpn_53',
      altWeaponIds: ['wpn_54'],
      offhandWeaponId: null,
      shieldId: 'shd_28',
      altShieldIds: ['shd_29'],
      helmetId: 'hlm_30',
      armorId: 'arm_08',
      disarmBackupWeapons: [],
    },
    visualRecipe: {
      bodyArchetype: 'scifi_ceramic_exo_mech',
      primaryHex: '#E8ECEF',
      secondaryHex: '#252930',
      trimHex: '#8C96A4',
      emissiveHex: '#00F0FF',
      skinHex: '#181B20',
      metallic: 0.88,
      roughness: 0.20,
      trailHex: '#FF1E56',
      specialFeatures: [
        'aerodynamic_cockpit_sensor_dome',
        'waist_turret_360_servo',
        'shoulder_steam_thrusters',
        'x_sc2_ceramic_drain_blade',
      ],
    },
    spawnNodes: ['NODE_18'],
    combatProfile: {
      baseElement: 'Drain',
      drainHealRatio: 0.35,
      innateResistances: ['Fire'],
      innateImmunities: ['Poison', 'Ice', 'Shock'],
      vulnerableElements: ['Light', 'Dark'],
      normalChains: ['E1', 'E2'],
      furyChains: ['E2'],
      speedScalar: 1.20,
      lowHpRageThreshold: 0.50,
      parriesRequiredBase: 4,
      disarmable: false,
      baseBossLevel: 200,
      baseBossHp: 52000,
      ngPlusLevelStep: 100,
      zeroPostFightHealIntoId: 'foe_08',
      guaranteedDropItemId: null,
      unlocksStoreItemIds: ['wpn_51', 'wpn_53', 'shd_28', 'hlm_30', 'arm_08', 'rng_21', 'rng_22'],
      voiceProfile: 'bellman_synthesized_pa',
    },
  },
].map((t) => Object.freeze({
  ...t,
  animationArchetype: BESPOKE_FOE_PROFILES[t.id].archetype,
  bespokeMotionProfile: BESPOKE_FOE_PROFILES[t.id],
})));

export const FOES_BY_ID = Object.freeze(
  Object.fromEntries(FOES_DB.map((t) => [t.id, t]))
);

/**
 * Update 1.3 Asynchronous / Pass-and-Play Arena Multiplayer Playable Wrecker Chart (6 Tiers)
 */
export const ARENA_MULTIPLAYER_FOES = Object.freeze([
  {
    tier: 1,
    foeId: 'foe_09',
    name: 'Figurehead-Bearer',
    rigClass: 'RIG_B_BRUTE',
    unlockCostGold: 0,
    statAttackBonus: 25,
    chopElement: null,
    chopElementBonus: 0,
    maxChainDots: 3,
    chainBonus: 2,
    speedBonus: 1,
    speedScalar: 1.00,
    specialPerk: 'Shield Bash Guard-Crush',
  },
  {
    tier: 2,
    foeId: 'foe_22',
    name: 'Tide-Ox',
    rigClass: 'RIG_D_GIANT',
    unlockCostGold: 5000,
    statAttackBonus: 35,
    chopElement: null,
    chopElementBonus: 0,
    maxChainDots: 3,
    chainBonus: 2,
    speedBonus: 1,
    speedScalar: 0.95,
    specialPerk: 'Unblockable Stomp Finisher',
  },
  {
    tier: 3,
    foeId: 'foe_26',
    name: 'Lamp-Engine',
    rigClass: 'RIG_E_MECH',
    unlockCostGold: 15000,
    statAttackBonus: 50,
    chopElement: 'Shock',
    chopElementBonus: 0,
    maxChainDots: 4,
    chainBonus: 3,
    speedBonus: 1,
    speedScalar: 1.00,
    specialPerk: 'Unblockable Forearm Ram',
  },
  {
    tier: 4,
    foeId: 'foe_02',
    name: 'Gaffman',
    rigClass: 'RIG_A_KNIGHT',
    unlockCostGold: 35000,
    statAttackBonus: 40,
    chopElement: 'Shock',
    chopElementBonus: 5,
    maxChainDots: 4,
    chainBonus: 3,
    speedBonus: 3,
    speedScalar: 1.20,
    specialPerk: 'Shock (+5) & Fast Stepback',
  },
  {
    tier: 5,
    foeId: 'foe_04',
    name: 'Chainwarden',
    rigClass: 'RIG_A_KNIGHT',
    unlockCostGold: 75000,
    statAttackBonus: 50,
    chopElement: 'Shock',
    chopElementBonus: 10,
    maxChainDots: 5,
    chainBonus: 4,
    speedBonus: 4,
    speedScalar: 1.30,
    specialPerk: 'Shock (+10) & 5-Dot Chain',
  },
  {
    tier: 6,
    foeId: 'foe_07',
    name: 'The Keeper',
    rigClass: 'RIG_A_KNIGHT',
    unlockCostGold: 150000,
    statAttackBonus: 60,
    chopElement: 'Shock',
    chopElementBonus: 15,
    maxChainDots: 6,
    chainBonus: 5,
    speedBonus: 5,
    speedScalar: 1.40,
    specialPerk: 'Shock (+15) & Lens Flurry',
  },
]);

/**
 * Deterministic 32-bit Mulberry32 PRNG for reproducible Wrecker names, elements & drops
 */
export function createSeededRng(seed = 1) {
  let state = (Number(seed) || 1) >>> 0;
  return function nextRandom() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStringSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function getFoeById(foeId) {
  const foe = FOES_BY_ID[foeId];
  if (!foe) {
    throw new Error(`Unknown Ebbsworn Wrecker ID: "${foeId}"`);
  }
  return foe;
}

export function getFoesByRig(rigClass) {
  return FOES_DB.filter((t) => t.rigClass === rigClass);
}

export function getPaletteTierForEbb(ebb = 1, ngPlusCycle = 0) {
  if (ebb < 0 || ngPlusCycle > 0) {
    return EBB_PALETTE_TIERS[3];
  }
  for (const tier of EBB_PALETTE_TIERS) {
    if (ebb >= tier.minEbb && ebb <= tier.maxEbb) {
      return tier;
    }
  }
  return EBB_PALETTE_TIERS[3];
}

/**
 * Generates authentic Ebbsworn Pre-Combat Inspection display name & title.
 * Story bosses always keep their exact canonical names.
 */
export function generateFoeDisplayName(foeOrId, { seed = 1, ebb = 1, nodeId = 'NODE_01' } = {}) {
  const foe = typeof foeOrId === 'string' ? getFoeById(foeOrId) : foeOrId;
  if (foe.isBoss) {
    return foe.name;
  }
  // Ebb 1 Bridge Fight #1 canonically introduces "Figurehead-Bearer" or Skerrant name
  const combinedSeed = hashStringSeed(`${foe.id}:${ebb}:${nodeId}:${seed}`);
  const rng = createSeededRng(combinedSeed);
  const { personalNames, prefixes, epithets } = PROCEDURAL_FOE_NAMES;
  const personal = personalNames[Math.floor(rng() * personalNames.length)];
  if (rng() < 0.65) {
    const epithet = epithets[Math.floor(rng() * epithets.length)];
    return `${foe.name} ${personal} ${epithet}`;
  }
  const prefix = prefixes[Math.floor(rng() * prefixes.length)];
  return `${prefix} ${foe.name} ${personal}`;
}

/**
 * Returns the canonical Ebbsworn enemy spawn pool for a given Garrow Stack node.
 */
export function getSpawnPoolForNode(nodeId, { ebb = 1, ngPlusCycle = 0 } = {}) {
  if (nodeId === 'NODE_00') return [FOES_BY_ID.foe_17];
  if (nodeId === 'NODE_01' && ebb === 1 && ngPlusCycle === 0) {
    return [FOES_BY_ID.foe_09]; // Fixed Level 1 Figurehead-Bearer on BL1 Bridge
  }
  if (nodeId === 'NODE_10') return [FOES_BY_ID.foe_17]; // Pre-Throne Shingle Reeve
  if (nodeId === 'NODE_11') return [FOES_BY_ID.foe_07]; // The Keeper of the False Light
  if (nodeId === 'NODE_15') return [FOES_BY_ID.foe_21]; // the Tallywife
  if (nodeId === 'NODE_16') return [FOES_BY_ID.foe_25]; // the Windlass
  if (nodeId === 'NODE_17') return [FOES_BY_ID.foe_18]; // the Briner
  if (nodeId === 'NODE_18') return [FOES_BY_ID.foe_28, FOES_BY_ID.foe_08]; // Bellman -> the Cantor
  if (nodeId === 'NODE_03A' || nodeId === 'NODE_14A') return []; // Hub inspection nodes

  const matching = FOES_DB.filter(
    (t) => !t.isBoss && t.spawnNodes.includes(nodeId)
  );
  // Ballast-Bearer & Hatchwarden & Dual-Wielders unlock cleanly from BL2+ (while still available in full roster)
  if (ebb === 1 && ngPlusCycle === 0) {
    const bl1Pool = matching.filter((t) => t.patch === 'v1.0');
    if (bl1Pool.length > 0) return bl1Pool;
  }
  return matching;
}

/**
 * Computes canonical regular enemy level per Stack Node, Ebb, Keeper Kills & NG+ cycle.
 */
export function computeRegularEnemyLevel({
  ebb = 1,
  encounterIndex = 1,
  keeperKills = 0,
  ngPlusCycle = 0,
  rng = null,
} = {}) {
  const n = Math.max(1, Math.min(10, encounterIndex));
  const keeperCap = 50 + 50 * Math.max(0, keeperKills) + 50 * Math.max(0, ngPlusCycle);

  // Spring Tides (-1 .. -10): All Wreckers scale starting at Level 50+
  if (ebb < 0) {
    const negDepth = Math.abs(ebb);
    return Math.round(50 + 5 * (negDepth - 1) + 3 * (n - 1));
  }

  // New Game+ Cycles (G >= 1): Base regular enemies start at Level 50*G + 1 (e.g. Lv 51 in NG+1)
  if (ngPlusCycle >= 1) {
    const effectiveBl = Math.max(1, ebb);
    return Math.round(50 * ngPlusCycle + 1 + 4.5 * (n - 1) + 5 * (effectiveBl - 1));
  }

  // Fresh Ebb 1 (KeeperKills == 0, NG+ == 0)
  if (ebb === 1 && keeperKills === 0) {
    if (n === 1) return 1; // Fight #1 on Cobblestone Bridge is fixed Level 1
    const jitter = rng ? (rng() < 0.5 ? 0 : 1) : 0;
    return Math.round(1 + 1.6 * (n - 1)) + jitter;
  }

  // Subsequent Ebbs (B >= 2, NG+ == 0)
  const rawLevel = Math.round(5 * (ebb - 1) + 2.2 * n);
  return Math.max(2, Math.min(keeperCap - 5, rawLevel));
}

/**
 * Computes complete combat stats, elemental profile, speed scalar, and rewards metadata
 * for any of the 28 Ebbsworn Wreckers or Bosses.
 */
export function computeEnemyStats(foeOrId, {
  level = null,
  ebb = 1,
  encounterIndex = 1,
  keeperKills = 0,
  ngPlusCycle = 0,
  isPrologueTutorial = false,
  playerStats = null,
  seed = 1,
} = {}) {
  const foe = typeof foeOrId === 'string' ? getFoeById(foeOrId) : foeOrId;
  const rig = RIG_CLASSES[foe.rigClass];
  const rng = createSeededRng(hashStringSeed(`${foe.id}:${ebb}:${encounterIndex}:${ngPlusCycle}:${seed}`));
  const paletteTier = getPaletteTierForEbb(ebb, ngPlusCycle);

  // 1. Prologue Shingle Reeve Tutorial Override (`NODE_00`)
  if (foe.id === 'foe_17' && isPrologueTutorial) {
    return {
      foeId: foe.id,
      name: foe.name,
      displayName: foe.name,
      rigClass: foe.rigClass,
      scale: foe.scale,
      isBoss: true,
      isPrologueTutorial: true,
      level: 20,
      maxHp: 2200,
      slashDmg: 15,
      chopDmg: 30,
      elementalPortion: 0,
      attackElements: [],
      resistances: [],
      immunities: [],
      vulnerableElements: [],
      immuneToAllMagicAndElements: false,
      speedScalar: 0.90,
      parriesRequired: 1,
      disarmable: false,
      maxDisarms: 0,
      animationArchetype: foe.animationArchetype,
      bespokeMotionProfile: foe.bespokeMotionProfile,
      paletteTier,
    };
  }

  // 2. The Keeper of the False Light (`foe_07`) Milestone Scaling
  if (foe.id === 'foe_07') {
    const killMilestone = Math.max(1, (keeperKills || 0) + 1 + (ngPlusCycle || 0));
    const gkLevel = level ?? (50 * killMilestone);
    const k = gkLevel / 50;
    const exactHpTable = { 50: 6500, 100: 19500, 150: 38000, 200: 62000 };
    const exactSlashTable = { 50: 420, 100: 980, 150: 1680, 200: 2550 };
    const maxHp = exactHpTable[gkLevel] ?? Math.round(6500 * Math.pow(k, 1.62));
    const slashDmg = exactSlashTable[gkLevel] ?? Math.round(420 * Math.pow(k, 1.30));
    const speedTable = { 50: 1.18, 100: 1.30, 150: 1.40, 200: 1.48 };
    const speedScalar = speedTable[gkLevel] ?? Math.min(1.60, 1.15 + 0.08 * k);
    const immuneAll = gkLevel >= 100;

    return {
      foeId: foe.id,
      name: foe.name,
      displayName: foe.name,
      rigClass: foe.rigClass,
      scale: foe.scale,
      isBoss: true,
      isPrologueTutorial: false,
      level: gkLevel,
      maxHp,
      slashDmg,
      chopDmg: slashDmg * 2,
      elementalPortion: Math.round(0.35 * slashDmg),
      attackElements: ['Light', 'Fire'],
      resistances: immuneAll ? [...ALL_ELEMENTS] : [...foe.combatProfile.innateResistances],
      immunities: immuneAll ? [...ALL_ELEMENTS] : [],
      vulnerableElements: [],
      immuneToAllMagicAndElements: immuneAll,
      midFightDisarmThreshold: killMilestone === 1 && !immuneAll ? 0.33 : 0.33,
      offersLensChoiceAtDisarm: killMilestone === 1 && !immuneAll,
      speedScalar,
      parriesRequired: gkLevel >= 150 ? 4 : 3,
      disarmable: false,
      maxDisarms: 0,
      animationArchetype: foe.animationArchetype,
      bespokeMotionProfile: foe.bespokeMotionProfile,
      paletteTier: EBB_PALETTE_TIERS[3],
    };
  }

  // 3. the Cantor (`foe_08`) Dynamic 1:1 Player Mirror-Stat Formula
  if (foe.id === 'foe_08') {
    const pMaxHp = playerStats?.maxHp ?? 12000;
    const pSlash = playerStats?.baseSlashDmg ?? 850;
    const pLevel = playerStats?.level ?? 150;
    const archLevel = level ?? Math.max(150 + 100 * Math.max(0, ngPlusCycle), pLevel);
    const maxHp = Math.max(12000, Math.round(1.00 * pMaxHp));
    const slashDmg = Math.max(950, Math.round(1.15 * pSlash));
    const elemPortion = Math.round(0.45 * slashDmg); // 45% Dark damage

    return {
      foeId: foe.id,
      name: foe.name,
      displayName: foe.name,
      rigClass: foe.rigClass,
      scale: foe.scale,
      isBoss: true,
      isPrologueTutorial: false,
      mirrorsPlayerStats: true,
      level: archLevel,
      maxHp,
      slashDmg,
      chopDmg: slashDmg * 2,
      elementalPortion: elemPortion,
      attackElements: ['Dark'],
      resistances: [...foe.combatProfile.innateResistances],
      immunities: [],
      vulnerableElements: ['Light'],
      immuneToAllMagicAndElements: false,
      speedScalar: foe.combatProfile.speedScalar,
      parriesRequired: 3,
      disarmable: false,
      maxDisarms: 0,
      animationArchetype: foe.animationArchetype,
      bespokeMotionProfile: foe.bespokeMotionProfile,
      paletteTier: EBB_PALETTE_TIERS[3],
    };
  }

  // 4. Throat Throat officers & Bellman (`foe_21`, `foe_25`, `foe_18`, `foe_28`)
  if (foe.combatProfile.baseBossLevel) {
    const ngStep = (foe.combatProfile.ngPlusLevelStep || 100) * Math.max(0, ngPlusCycle);
    const bossLv = level ?? (foe.combatProfile.baseBossLevel + ngStep);
    const lvRatio = bossLv / foe.combatProfile.baseBossLevel;
    const maxHp = Math.round(foe.combatProfile.baseBossHp * Math.pow(lvRatio, 1.45));
    const slashDmg = Math.round(
      rig.atkMult * (18 + 7.5 * bossLv + 0.08 * bossLv * bossLv)
    );
    const attackElements = [];
    if (foe.combatProfile.baseElement) attackElements.push(foe.combatProfile.baseElement);
    if (foe.combatProfile.secondaryElement) attackElements.push(foe.combatProfile.secondaryElement);

    return {
      foeId: foe.id,
      name: foe.name,
      displayName: foe.name,
      rigClass: foe.rigClass,
      scale: foe.scale,
      isBoss: true,
      isPrologueTutorial: false,
      level: bossLv,
      maxHp,
      slashDmg,
      chopDmg: slashDmg * 2,
      elementalPortion: attackElements.length > 0 ? Math.round(0.35 * slashDmg) : 0,
      attackElements,
      drainHealRatio: foe.combatProfile.drainHealRatio ?? (attackElements.includes('Drain') ? 0.50 : 0),
      resistances: [...foe.combatProfile.innateResistances],
      immunities: [...foe.combatProfile.innateImmunities],
      vulnerableElements: [...foe.combatProfile.vulnerableElements],
      fireVulnerabilityMultiplier: foe.combatProfile.fireVulnerabilityMultiplier ?? null,
      immuneToAllMagicAndElements: false,
      speedScalar: foe.combatProfile.speedScalar,
      parriesRequired: foe.combatProfile.parriesRequiredBase,
      disarmable: false,
      maxDisarms: 0,
      guaranteedDropItemId: foe.combatProfile.guaranteedDropItemId ?? null,
      animationArchetype: foe.animationArchetype,
      bespokeMotionProfile: foe.bespokeMotionProfile,
      paletteTier: EBB_PALETTE_TIERS[3],
    };
  }

  // 5. Standard Regular Wreckers, Mini-Bosses & Gatekeeper Shingle Reeve (`foe_17`)
  let resolvedLevel = level;
  if (resolvedLevel == null) {
    if (foe.id === 'foe_17') {
      const keeperCap = 50 + 50 * Math.max(0, keeperKills) + 50 * Math.max(0, ngPlusCycle);
      resolvedLevel = ebb === 1 && keeperKills === 0 && ngPlusCycle === 0
        ? 12
        : Math.min(keeperCap - 5, 5 * Math.max(0, ebb - 1) + 18 + 50 * Math.max(0, ngPlusCycle));
    } else {
      resolvedLevel = computeRegularEnemyLevel({
        ebb,
        encounterIndex,
        keeperKills,
        ngPlusCycle,
        rng,
      });
      if (foe.isMiniBoss && resolvedLevel > 1) {
        resolvedLevel += 2;
      }
    }
  }

  const bossStatBoost = foe.id === 'foe_17' ? 1.15 : 1.00;
  const maxHp = Math.round(
    bossStatBoost * rig.hpMult * (220 + 68 * resolvedLevel + 0.85 * resolvedLevel * resolvedLevel)
  );
  const slashDmg = Math.round(
    bossStatBoost * rig.atkMult * (18 + 7.5 * resolvedLevel + 0.08 * resolvedLevel * resolvedLevel)
  );

  // Elemental Attack & Resistance / Immunity Scaling by Ebb Tier
  const attackElements = [];
  if (foe.combatProfile.baseElement) {
    attackElements.push(foe.combatProfile.baseElement);
  } else if (rng() < paletteTier.elementalAttackChance) {
    const rolled = paletteTier.elementPool[Math.floor(rng() * paletteTier.elementPool.length)];
    attackElements.push(rolled);
  }
  if (foe.combatProfile.secondaryElement && !attackElements.includes(foe.combatProfile.secondaryElement)) {
    attackElements.push(foe.combatProfile.secondaryElement);
  }

  const immunities = [...foe.combatProfile.innateImmunities];
  const resistances = [...foe.combatProfile.innateResistances];
  const candidateDefPool = ALL_ELEMENTS.filter(
    (el) => !foe.combatProfile.vulnerableElements.includes(el)
  );

  while (immunities.length < paletteTier.immunityCount && candidateDefPool.length > 0) {
    const pick = candidateDefPool[Math.floor(rng() * candidateDefPool.length)];
    if (!immunities.includes(pick)) immunities.push(pick);
    else break;
  }
  while (resistances.length < paletteTier.resistanceCount && candidateDefPool.length > 0) {
    const pick = candidateDefPool[Math.floor(rng() * candidateDefPool.length)];
    if (!resistances.includes(pick) && !immunities.includes(pick)) resistances.push(pick);
    else break;
  }

  // Parries required scales with level & rig class
  let parriesRequired = foe.combatProfile.parriesRequiredBase;
  if (foe.rigClass === 'RIG_A_KNIGHT') {
    if (resolvedLevel <= 5 && ebb === 1) parriesRequired = 1;
    else if (resolvedLevel < 50) parriesRequired = 2;
    else parriesRequired = 3;
  } else if (foe.rigClass === 'RIG_B_BRUTE') {
    parriesRequired = resolvedLevel <= 20 ? Math.max(2, parriesRequired) : 3;
  }

  return {
    foeId: foe.id,
    name: foe.name,
    displayName: generateFoeDisplayName(foe, { seed, ebb, nodeId: `ENC_${encounterIndex}` }),
    rigClass: foe.rigClass,
    scale: foe.scale,
    isBoss: foe.isBoss,
    isMiniBoss: foe.isMiniBoss,
    isPrologueTutorial: false,
    level: resolvedLevel,
    maxHp,
    slashDmg,
    chopDmg: slashDmg * 2,
    elementalPortion: attackElements.length > 0 ? Math.round(0.35 * slashDmg) : 0,
    attackElements,
    drainHealRatio: foe.combatProfile.drainHealRatio ?? (attackElements.includes('Drain') ? 0.50 : 0),
    resistances,
    immunities,
    vulnerableElements: [...foe.combatProfile.vulnerableElements],
    immuneToAllMagicAndElements: false,
    speedScalar: foe.combatProfile.speedScalar,
    parriesRequired,
    disarmable: Boolean(foe.combatProfile.disarmable),
    maxDisarms: foe.combatProfile.maxDisarms ?? (foe.combatProfile.disarmable ? 2 : 0),
    animationArchetype: foe.animationArchetype,
    bespokeMotionProfile: foe.bespokeMotionProfile,
    paletteTier,
  };
}

/**
 * Computes canonical Ebbsworn Post-Battle Victory XP (Base + 5 Performance Modifiers + 1/N Slot Split)
 * and Gold Drop rewards. Synced 1:1 with `01_combat_and_controls.md` Section 7.3.
 */
export function computeBattleRewards({
  level = 1,
  battleDurationSec = 30,
  overkillHits = 0,
  maxComboTierReached = 0,
  shieldRemainingRatio = 1.0,
  supersUsed = 0,
  magicsUsed = 0,
  xpGearMult = 1.0,
  goldPlusCount = 0,
  goldDropPlusCount = 0,
  equippedSlotsCount = 4,
  masteredSlotsCount = 0,
  isBoss = false,
  rewardMultiplier = 1.0,
  rng = Math.random,
} = {}) {
  const baseBattleXp = 75 + 35 * Math.max(1, level);

  const bSpeed = 0.30 * Math.max(0, Math.min(1, 1.0 - (battleDurationSec - 15.0) / 75.0));
  const bFinish = 0.02 * Math.min(10, Math.max(0, overkillHits))
    + 0.05 * Math.max(0, Math.min(1, maxComboTierReached / 3));
  const bShield = 0.15 * Math.max(0, Math.min(1, shieldRemainingRatio));
  const bSuper = Math.min(0.15, 0.10 * Math.max(0, supersUsed));
  const bMagic = Math.min(0.15, 0.075 * Math.max(0, magicsUsed));

  const battleBonusXp = Math.floor(baseBattleXp * (bSpeed + bFinish + bShield + bSuper + bMagic));
  const totalXp = Math.floor((baseBattleXp + battleBonusXp) * xpGearMult * rewardMultiplier);

  const nSlots = Math.max(1, equippedSlotsCount);
  const mSlots = Math.max(0, Math.min(nSlots, masteredSlotsCount));
  const slotShareXp = Math.floor(totalXp / nSlots);
  const characterXpGained = slotShareXp * (nSlots - mSlots);
  const discardedMasteredXp = slotShareXp * mSlots;

  const dropChance = isBoss ? 1.0 : Math.min(1.0, 0.35 + 0.15 * Math.max(0, goldDropPlusCount));
  const didDropGold = isBoss || rng() < dropChance;
  const goldDropped = didDropGold
    ? Math.round(
        (95 + 38 * level + rng() * (25 * level))
        * (1 + 0.15 * Math.max(0, goldPlusCount))
        * rewardMultiplier
      )
    : 0;

  return {
    baseBattleXp,
    modifiers: {
      killSpeed: bSpeed,
      finishingBonus: bFinish,
      shieldRemaining: bShield,
      superUsed: bSuper,
      magicUsed: bMagic,
    },
    battleBonusXp,
    totalXp,
    equippedSlotsCount: nSlots,
    masteredSlotsCount: mSlots,
    slotShareXp,
    characterXpGained,
    discardedMasteredXp,
    didDropGold,
    goldDropped,
  };
}

/**
 * Update 1.3 Single-Player Survival Mode Wave Spawner (`Arena -> Survival`)
 */
export function computeSurvivalWaveEnemy(waveNumber = 1, playerLevel = 10, seed = 1) {
  const w = Math.max(1, Math.floor(waveNumber));
  const rng = createSeededRng(hashStringSeed(`survival:${w}:${playerLevel}:${seed}`));
  const startLevel = Math.max(1, Math.round(0.5 * playerLevel));

  let waveLevel = startLevel;
  for (let i = 2; i <= w; i += 1) {
    waveLevel += 3 + Math.floor(i / 5);
  }

  const isMilestoneBossWave = w % 5 === 0;
  const earlyPool = ['foe_01', 'foe_06', 'foe_09', 'foe_14', 'foe_02', 'foe_03', 'foe_05'];
  const milestonePool = [
    'foe_10', 'foe_11', 'foe_12', 'foe_13',
    'foe_15', 'foe_16', 'foe_19', 'foe_20',
    'foe_22', 'foe_23', 'foe_24', 'foe_26', 'foe_27',
    'foe_17', 'foe_21', 'foe_25', 'foe_18',
  ];

  const pool = isMilestoneBossWave ? milestonePool : earlyPool;
  const pickedId = pool[Math.floor(rng() * pool.length)];
  const stats = computeEnemyStats(pickedId, {
    level: waveLevel,
    ebb: Math.max(1, Math.ceil(w / 3)),
    seed: w + seed,
  });

  return {
    waveNumber: w,
    isMilestoneBossWave,
    rewardMultiplier: isMilestoneBossWave ? 1.50 : 1.00,
    enemy: stats,
  };
}
