/**
 * Infinity Blade (2010, v1.0-v1.4) - Complete Dark Citadel (Temple of Lantimor) World Graph
 * Owns all 19 canonical campaign nodes (NODE_00..NODE_18) + ARENA_COLISEUM (v1.3),
 * Catmull-Rom camera rail evaluation, pan/look angular clamping, 4 branching forks,
 * 10 fixed chests (free wooden + guarded ornate, zero IB2 keys), 31 RNG pickup anchors,
 * and the NODE_14A Infinity Blade Obelisk -> Soul Cells -> Rebirth Chamber sequence.
 */

export const LIGHTING_ZONES = Object.freeze({
  ZONE_A_EXTERIOR: {
    id: 'ZONE_A_EXTERIOR',
    name: 'Sun-Bleached Coastal Limestone Exterior',
    sunDir: [0.58, 0.64, -0.50],
    sunColor: [1.35, 1.16, 0.88],
    shadowSkyColor: [0.24, 0.36, 0.48],
    rimColor: [1.0, 0.88, 0.68],
    rimStrength: 0.72,
    rimExponent: 3.0,
    fogColor: [0.74, 0.79, 0.84],
    fogDensity: 0.0065,
    godRays: true
  },
  ZONE_B_GREAT_HALL: {
    id: 'ZONE_B_GREAT_HALL',
    name: 'Vaulted Gothic Interior & Torch-Lit Stone',
    sunDir: [0.32, 0.78, -0.54],
    sunColor: [1.05, 0.86, 0.62],
    shadowSkyColor: [0.14, 0.24, 0.32],
    rimColor: [0.58, 0.82, 0.96],
    rimStrength: 0.80,
    rimExponent: 3.0,
    fogColor: [0.16, 0.22, 0.28],
    fogDensity: 0.014,
    godRays: true
  },
  ZONE_C_THRONE_PEAK: {
    id: 'ZONE_C_THRONE_PEAK',
    name: 'Shattered Apex Sanctuary & Stormy Sky',
    sunDir: [0.18, 0.84, -0.51],
    sunColor: [1.42, 1.38, 1.32],
    shadowSkyColor: [0.26, 0.34, 0.46],
    rimColor: [0.85, 0.94, 1.0],
    rimStrength: 0.92,
    rimExponent: 2.8,
    fogColor: [0.68, 0.74, 0.82],
    fogDensity: 0.005,
    godRays: true
  },
  ZONE_D_DUNGEON_SCIFI: {
    id: 'ZONE_D_DUNGEON_SCIFI',
    name: 'Subterranean QIP Prison & Sterile Rebirth Lab',
    sunDir: [0.0, 0.95, -0.31],
    sunColor: [0.78, 0.96, 1.18],
    shadowSkyColor: [0.08, 0.16, 0.24],
    rimColor: [0.0, 0.85, 1.0],
    rimStrength: 1.05,
    rimExponent: 2.6,
    fogColor: [0.05, 0.11, 0.16],
    fogDensity: 0.018,
    godRays: false
  }
});

/**
 * Enchantment lookup tables synced 1:1 with 02_items_equipment_and_magic.md Sec 6.5
 */
export const WORLD_ENCHANTMENT_BONUSES = Object.freeze({
  goldPlus: { none: 0.0, '+': 0.15, '++': 0.30, '+++': 0.50 },
  goldDrop: { none: 0.0, '+': 0.10, '++': 0.20 },
  lifeDrop: { none: 0.0, '+': 0.08, '++': 0.16 },
  itemDrop: { none: 0.0, '+': 0.04, '++': 0.08, '+++': 0.14, '++++': 0.25 }
});

/**
 * Complete 20-Node World Graph (19 Dark Citadel Campaign Nodes + ARENA_COLISEUM)
 * Total fixed chests = 10 (chest_01..chest_10)
 * Total RNG world pickup anchors = 31 (anchor_01..anchor_31)
 */
export const CASTLE_NODES = Object.freeze({
  NODE_00: {
    id: 'NODE_00',
    name: 'Throne Room (Prologue — 20 Years Earlier)',
    zone: 'ZONE_C_THRONE_PEAK',
    modelPath: 'assets/models/arenas/node_00_prologue_throne.glb',
    musicExplorationTrack: 'track_01',
    musicCombatTrack: 'track_10',
    arenaGeometryRecipe: {
      archetype: 'circular_sanctuary_dais',
      radiusM: 14.0,
      heightM: 22.0,
      features: ['shattered_gothic_ribs', 'rose_window_ruins', 'monolithic_throne', 'lancet_storm_sky']
    },
    entrySpline: {
      durationSec: 4.2,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.65, 14.0], [0, 1.68, 9.5], [0, 1.70, 5.2], [0, 1.70, 2.2]],
      lookAtPoints: [[0, 2.4, -9.0], [0, 2.2, -8.5], [0, 2.0, -7.5], [0, 1.95, -6.0]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 45,
      idlePitchDownDeg: -15,
      idlePitchUpDeg: 24,
      inspectYawDeg: 30,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 0,
      isTutorial: true,
      isBoss: true,
      fixedTitanId: 'titan_17', // The Dark Knight (Tutorial)
      titanPool: ['titan_17'],
      baseLevelBL1: 20,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20],
      scriptedFollowupCutscene: 'SCENE_01_EXECUTION'
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: [
      {
        id: 'link_00_to_01',
        targetNodeId: 'NODE_01',
        label: '20 Years Later',
        forkId: null,
        worldAnchor: [0, 1.5, -6.0],
        condition: 'prologue_completed'
      }
    ]
  },

  NODE_01: {
    id: 'NODE_01',
    name: 'The River & Cobblestone Bridge',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_01_river_bridge.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_03',
    arenaGeometryRecipe: {
      archetype: 'coastal_arch_bridge',
      widthM: 6.5,
      lengthM: 26.0,
      features: ['rushing_creek', 'mossy_parapets', 'cliffside_cairn', 'distant_curtain_wall']
    },
    entrySpline: {
      durationSec: 4.5,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[-1.8, 1.60, 15.0], [-0.8, 1.68, 10.2], [0.0, 1.72, 5.8], [0.0, 1.72, 2.4]],
      lookAtPoints: [[0.4, 2.2, 4.0], [0.2, 2.0, 0.0], [0.0, 1.9, -2.5], [0.0, 1.85, -3.2]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 1,
      isTutorial: false,
      isBoss: false,
      fixedTitanIdBL1: 'titan_09', // Horned Guardian fixed on Bloodline 1 Fight #1
      fixedTitanId: null,
      titanPool: ['titan_09', 'titan_01', 'titan_06'],
      baseLevelBL1: 1,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_01', position: [-1.55, 0.054, -3.8], baseProb: 0.45, panHint: 'Left bridge flagstones ahead of Siris' },
      { id: 'anchor_02', position: [1.55, 0.295, -4.4], baseProb: 0.45, panHint: 'Right arched bridge cobblestones' }
    ],
    outgoingLinks: [
      {
        id: 'link_01_to_02',
        targetNodeId: 'NODE_02',
        label: 'Advance to Outer Gate',
        forkId: null,
        worldAnchor: [0, 1.4, -7.5],
        condition: 'auto_after_victory'
      }
    ]
  },

  NODE_02: {
    id: 'NODE_02',
    name: 'Outer Gate & Castle Drawbridge',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_02_drawbridge_tree.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'drawbridge_gatehouse_courtyard_edge',
      widthM: 14.0,
      lengthM: 24.0,
      features: ['heavy_chain_drawbridge', 'portcullis_gatehouse', 'gnarled_hanging_tree', 'suspended_iron_cages', 'stone_well']
    },
    entrySpline: {
      durationSec: 5.0,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 13.5], [0, 1.72, 8.8], [0, 1.72, 4.6], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 2.8, -4.0], [1.2, 2.5, -3.5], [0.2, 1.9, -3.0], [0, 1.85, -2.5]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 75,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 2,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_01', 'titan_14', 'titan_19', 'titan_16'],
      baseLevelBL1: 2,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: {
      id: 'chest_01',
      chestNumber: 1,
      type: 'free_wooden',
      position: [-2.6, 0.235, -4.8],
      panHint: 'Left gatehouse flagstones before the drawbridge arch',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_03', position: [2.4, 0.03, -5.8], baseProb: 0.30, panHint: 'Right courtyard flagstones beneath Hanging Tree' },
      { id: 'anchor_04', position: [-1.5, 0.14, -6.2], baseProb: 0.45, panHint: 'Left gatehouse approach slab' },
      { id: 'anchor_05', position: [1.4, 0.14, -4.2], baseProb: 0.45, panHint: 'Right drawbridge landing stone' }
    ],
    outgoingLinks: [
      {
        id: 'link_02_to_03A',
        targetNodeId: 'NODE_03A',
        label: 'Enter Main Courtyard',
        forkId: 'FORK_A',
        worldAnchor: [0.0, 1.6, -8.0],
        condition: 'always'
      },
      {
        id: 'link_02_to_12',
        targetNodeId: 'NODE_12',
        label: 'Jump Down Stone Well',
        forkId: 'FORK_A',
        worldAnchor: [2.4, 0.9, -4.6],
        condition: 'bloodline_gte_2'
      }
    ]
  },

  NODE_03A: {
    id: 'NODE_03A',
    name: 'Courtyard Entry Archway',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_03a_courtyard_arch.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'vaulted_arcade_threshold',
      widthM: 12.0,
      lengthM: 16.0,
      features: ['shaded_gate_tunnel', 'romanesque_side_archway', 'courtyard_vista_framing']
    },
    entrySpline: {
      durationSec: 3.6,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 9.5], [0, 1.72, 5.5], [0, 1.72, 2.5]],
      lookAtPoints: [[0, 1.9, -4.0], [0.5, 1.85, -5.0], [0, 1.85, -6.5]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 65,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 26,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: null, // Pre-engagement decision hub overlooking NODE_04 & NODE_03B
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_06', position: [2.2, 0.051, -5.4], baseProb: 0.45, panHint: 'Right side archway flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_03A_to_03B',
        targetNodeId: 'NODE_03B',
        label: 'Explore Courtyard Balcony',
        forkId: 'COURTYARD_DETOUR',
        worldAnchor: [2.6, 1.5, -5.2],
        condition: 'balcony1_not_visited_this_run'
      },
      {
        id: 'link_03A_to_04',
        targetNodeId: 'NODE_04',
        label: 'Challenge Courtyard Titan',
        forkId: 'COURTYARD_DETOUR',
        worldAnchor: [0.0, 1.5, -7.0],
        condition: 'always'
      }
    ]
  },

  NODE_03B: {
    id: 'NODE_03B',
    name: 'Courtyard Balcony 1',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_03b_balcony_1.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_06',
    arenaGeometryRecipe: {
      archetype: 'cliffside_stone_loggia',
      widthM: 8.0,
      lengthM: 12.0,
      features: ['crumbling_balustrade', 'ivy_columns', 'river_gorge_drop_vista']
    },
    entrySpline: {
      durationSec: 3.8,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[-3.5, 1.72, 6.5], [-1.2, 1.72, 4.0], [0, 1.72, 1.9]],
      lookAtPoints: [[0, 1.9, -1.5], [0, 1.85, -2.5], [0, 1.8, -3.0]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 3,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_02', 'titan_03', 'titan_01'],
      baseLevelBL1: 3,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: {
      id: 'chest_02',
      chestNumber: 2,
      type: 'guarded_ornate',
      position: [-2.2, 0.054, -5.4],
      panHint: 'Left loggia flagstones behind the Balcony 1 Chest Guard',
      autoOpenOnVictory: true
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_07', position: [2.2, 0.061, -5.4], baseProb: 0.45, panHint: 'Right balustrade flagstones' },
      { id: 'anchor_08', position: [1.35, 0.038, -3.8], baseProb: 0.30, panHint: 'Inner right column flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_03B_to_04',
        targetNodeId: 'NODE_04',
        label: 'Return to Statue Courtyard',
        forkId: null,
        worldAnchor: [-1.8, 1.5, -5.2],
        condition: 'auto_after_victory'
      }
    ]
  },

  NODE_04: {
    id: 'NODE_04',
    name: 'Statue Courtyard',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_04_statue_courtyard.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'cloister_statue_square',
      widthM: 18.0,
      lengthM: 20.0,
      features: ['sovereign_colossus_statue', 'weathered_colonnades', 'cracked_flagstones', 'overgrown_shrubs']
    },
    entrySpline: {
      durationSec: 4.0,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 9.0], [0, 1.72, 5.2], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 3.2, -3.5], [0, 2.2, -3.0], [0, 1.85, -2.4]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 75,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 4,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_10', 'titan_11', 'titan_05', 'titan_22'],
      baseLevelBL1: 3,
      playerCombatPos: [0, 0, 0.98],
      titanSpawnPos: [0, 0, -1.37]
    },
    chest: {
      id: 'chest_03',
      chestNumber: 3,
      type: 'free_wooden',
      position: [2.3, 0.038, -4.8],
      panHint: 'Right colonnade flagstones beside the courtyard statue',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_09', position: [-2.3, 0.041, -5.2], baseProb: 0.45, panHint: 'Left flagstones beside central sovereign statue' },
      { id: 'anchor_10', position: [1.5, 0.039, -6.2], baseProb: 0.30, panHint: 'Rear right cloister flagstones' },
      { id: 'anchor_11', position: [-1.35, -0.01, -4.0], baseProb: 0.45, panHint: 'Foreground left courtyard paving' }
    ],
    outgoingLinks: [
      {
        id: 'link_04_to_05',
        targetNodeId: 'NODE_05',
        label: 'Cross The Long Bridge',
        forkId: null,
        worldAnchor: [-1.2, 1.5, -8.5],
        condition: 'always'
      }
    ]
  },

  NODE_05: {
    id: 'NODE_05',
    name: 'The Long Bridge',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_05_long_bridge.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_06',
    arenaGeometryRecipe: {
      archetype: 'abyss_viaduct_span',
      widthM: 7.2,
      lengthM: 32.0,
      features: ['flying_buttresses', 'gargoyle_plinths', 'whipping_banners', 'chasm_waterfalls']
    },
    entrySpline: {
      durationSec: 5.4,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 16.0], [0, 1.72, 10.5], [0, 1.72, 5.5], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 2.6, 2.0], [-0.8, 2.2, -1.0], [0, 1.95, -2.2], [0, 1.85, -2.5]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 5,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_20', 'titan_15', 'titan_11', 'titan_13'],
      baseLevelBL1: 4,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_12', position: [-1.55, 0.029, -4.2], baseProb: 0.30, panHint: 'Left viaduct bridge flagstones' },
      { id: 'anchor_13', position: [1.35, -0.01, -6.4], baseProb: 0.45, panHint: 'Far right bridge paving before gate' },
      { id: 'anchor_14', position: [1.65, 0.04, -4.4], baseProb: 0.30, panHint: 'Mid-right viaduct bridge slab' }
    ],
    outgoingLinks: [
      {
        id: 'link_05_to_06',
        targetNodeId: 'NODE_06',
        label: 'Enter Massive Central Gate',
        forkId: 'FORK_B',
        worldAnchor: [2.2, 1.8, -8.5],
        condition: 'always'
      },
      {
        id: 'link_05_to_07',
        targetNodeId: 'NODE_07',
        label: 'Ascend Side Stairway',
        forkId: 'FORK_B',
        worldAnchor: [-3.8, 2.2, -7.2],
        condition: 'always'
      }
    ]
  },

  NODE_06: {
    id: 'NODE_06',
    name: 'Central Gate / Lower Hall',
    zone: 'ZONE_B_GREAT_HALL',
    modelPath: 'assets/models/arenas/node_06_lower_hall.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'rib_vaulted_great_hall',
      widthM: 16.0,
      lengthM: 22.0,
      heightM: 14.0,
      features: ['bronze_studded_doors', 'rib_vault_pillars', 'teal_light_shafts', 'shattered_braziers']
    },
    entrySpline: {
      durationSec: 4.4,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 11.0], [0, 1.72, 6.5], [0, 1.72, 2.4]],
      lookAtPoints: [[0, 2.8, -2.0], [0, 2.4, -2.5], [0, 2.2, -2.8]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 75,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 6,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_22', 'titan_24', 'titan_26'],
      baseLevelBL1: 5,
      playerCombatPos: [0, 0, 1.10],
      titanSpawnPos: [0, 0, -1.65]
    },
    chest: {
      id: 'chest_04',
      chestNumber: 4,
      type: 'free_wooden',
      position: [-2.6, 0.047, -5.8],
      panHint: 'Left rib-vault hall flagstones beyond the Hall Giant',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_15', position: [2.6, 0.039, -6.0], baseProb: 0.45, panHint: 'Right vaulted aisle flagstones' },
      { id: 'anchor_16', position: [-1.35, 0.062, -6.4], baseProb: 0.45, panHint: 'Rear left torch-lit stone slab' }
    ],
    outgoingLinks: [
      {
        id: 'link_06_to_07',
        targetNodeId: 'NODE_07',
        label: 'Climb Grand Stairway',
        forkId: 'FORK_C',
        worldAnchor: [-4.2, 2.4, -7.4],
        condition: 'always'
      },
      {
        id: 'link_06_to_09',
        targetNodeId: 'NODE_09',
        label: 'Inner Hall Door (Shortcut to Elevator)',
        forkId: 'FORK_C',
        worldAnchor: [1.8, 1.6, -8.8],
        condition: 'always'
      }
    ]
  },

  NODE_07: {
    id: 'NODE_07',
    name: 'Central Stairway',
    zone: 'ZONE_B_GREAT_HALL',
    modelPath: 'assets/models/arenas/node_07_central_stairway.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'ascending_gothic_stair_gallery',
      widthM: 8.5,
      lengthM: 20.0,
      features: ['spiraling_stone_steps', 'open_lancet_cloud_cutouts', 'warm_rim_shafts']
    },
    entrySpline: {
      durationSec: 4.6,
      bobFreqHz: 1.9,
      bobAmpY: 0.028,
      controlPoints: [[-1.5, 0.2, 10.0], [-0.6, 1.0, 6.2], [0.0, 1.72, 2.0]],
      lookAtPoints: [[0.4, 2.6, 1.0], [0.2, 2.2, -1.5], [0, 1.9, -2.3]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 60,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 7,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_09', 'titan_04', 'titan_15'],
      baseLevelBL1: 6,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_17', position: [1.8, 0.86, -6.4], baseProb: 0.45, panHint: 'Upper right stair landing flagstones' },
      { id: 'anchor_18', position: [-1.8, 0.86, -6.4], baseProb: 0.30, panHint: 'Upper left stair landing flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_07_to_08',
        targetNodeId: 'NODE_08',
        label: 'Step onto Upper Balcony',
        forkId: null,
        worldAnchor: [2.2, 2.2, -6.8],
        condition: 'always'
      }
    ]
  },

  NODE_08: {
    id: 'NODE_08',
    name: 'Central Balcony (Balcony 2)',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/node_08_balcony_2.glb',
    musicExplorationTrack: 'track_05',
    musicCombatTrack: 'track_06',
    arenaGeometryRecipe: {
      archetype: 'high_tower_battlement_terrace',
      widthM: 11.0,
      lengthM: 14.0,
      features: ['semicircular_parapet', 'cloud_sea_horizon', 'iron_braziers', 'ornate_upper_keep_portal']
    },
    entrySpline: {
      durationSec: 3.9,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[-2.8, 1.72, 7.5], [-0.9, 1.72, 4.4], [0, 1.72, 2.0]],
      lookAtPoints: [[0.5, 2.1, -1.5], [0.2, 1.95, -2.2], [0, 1.85, -2.4]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 60,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 8,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_12', 'titan_10', 'titan_04', 'titan_23', 'titan_16'],
      baseLevelBL1: 7,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: {
      id: 'chest_05',
      chestNumber: 5,
      type: 'guarded_ornate',
      position: [-2.3, 0.02, -5.0],
      panHint: 'Left battlement terrace flagstones guarded by Enemy 8',
      autoOpenOnVictory: true
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_19', position: [2.3, 0.02, -5.0], baseProb: 0.45, panHint: 'Right battlement terrace flagstones' },
      { id: 'anchor_20', position: [-1.3, 0.039, -6.0], baseProb: 0.45, panHint: 'Left of upper keep portal threshold' }
    ],
    outgoingLinks: [
      {
        id: 'link_08_to_09',
        targetNodeId: 'NODE_09',
        label: 'Enter The Atrium & Elevator',
        forkId: null,
        worldAnchor: [0.6, 1.8, -7.2],
        condition: 'always'
      }
    ]
  },

  NODE_09: {
    id: 'NODE_09',
    name: 'The Atrium & Elevator Pit',
    zone: 'ZONE_B_GREAT_HALL',
    modelPath: 'assets/models/arenas/node_09_atrium_elevator.glb',
    musicExplorationTrack: 'track_09',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'cylindrical_tower_lift_shaft',
      radiusM: 10.5,
      heightM: 28.0,
      features: ['octagonal_chain_elevator', 'counterweight_gears', 'downward_dungeon_stair_mouth']
    },
    entrySpline: {
      durationSec: 4.5,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 10.2], [0, 1.72, 6.0], [0, 1.72, 2.4]],
      lookAtPoints: [[0, 2.8, -2.0], [0, 2.4, -2.5], [0, 2.2, -2.8]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 65,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 9,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_26', 'titan_27', 'titan_24', 'titan_22'],
      baseLevelBL1: 8,
      playerCombatPos: [0, 0, 1.10],
      titanSpawnPos: [0, 0, -1.65]
    },
    chest: {
      id: 'chest_06',
      chestNumber: 6,
      type: 'guarded_ornate',
      position: [2.7, 0.02, -6.0],
      panHint: 'Right atrium stone ring beyond the Elevator Pit',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_21', position: [-2.7, 0.02, -6.0], baseProb: 0.45, panHint: 'Left counterweight stone ring' },
      { id: 'anchor_22', position: [1.5, 0.034, -6.8], baseProb: 0.30, panHint: 'Rear atrium flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_09_to_10',
        targetNodeId: 'NODE_10',
        label: 'Ride Elevator to Throne Room',
        forkId: 'FORK_D',
        worldAnchor: [0.0, 1.1, -3.2],
        condition: 'always'
      },
      {
        id: 'link_09_to_14A',
        targetNodeId: 'NODE_14A',
        label: 'Descend Stairwell to Dungeon',
        forkId: 'FORK_D',
        worldAnchor: [-2.8, 1.1, -7.2],
        condition: 'always'
      }
    ]
  },

  NODE_10: {
    id: 'NODE_10',
    name: 'Throne Room Antechamber',
    zone: 'ZONE_C_THRONE_PEAK',
    modelPath: 'assets/models/arenas/node_10_throne_antechamber.glb',
    musicExplorationTrack: 'track_09',
    musicCombatTrack: 'track_10',
    arenaGeometryRecipe: {
      archetype: 'royal_marble_processional_gallery',
      widthM: 12.0,
      lengthM: 24.0,
      features: ['white_marble_floor', 'monolithic_knight_statues', 'crimson_gold_raidriar_banners', 'grand_dais_steps']
    },
    entrySpline: {
      durationSec: 5.2,
      bobFreqHz: 1.9,
      bobAmpY: 0.022,
      controlPoints: [[0, -2.5, 13.0], [0, 1.72, 11.5], [0, 1.72, 6.2], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 2.5, 0.0], [0, 2.3, -2.0], [0, 2.1, -2.5], [0, 2.0, -2.5]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 10,
      isTutorial: false,
      isBoss: true,
      fixedTitanId: 'titan_17', // The Dark Knight (Gatekeeper Boss)
      titanPool: ['titan_17'],
      baseLevelBL1: 12,
      playerCombatPos: [0, 0, 0.98],
      titanSpawnPos: [0, 0, -1.37]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_23', position: [-2.0, -0.01, -6.6], baseProb: 0.30, panHint: 'Left processional marble flagstones before dais' },
      { id: 'anchor_24', position: [1.8, -0.01, -6.6], baseProb: 0.45, panHint: 'Right processional marble flagstones before dais' }
    ],
    outgoingLinks: [
      {
        id: 'link_10_to_11',
        targetNodeId: 'NODE_11',
        label: 'Confront The God King',
        forkId: null,
        worldAnchor: [0, 2.2, -9.0],
        condition: 'auto_after_victory'
      }
    ]
  },

  NODE_11: {
    id: 'NODE_11',
    name: "The God King's Throne Room",
    zone: 'ZONE_C_THRONE_PEAK',
    modelPath: 'assets/models/arenas/node_11_throne_room.glb',
    musicExplorationTrack: 'track_09',
    musicCombatTrack: 'track_11',
    arenaGeometryRecipe: {
      archetype: 'circular_sanctuary_dais',
      radiusM: 14.0,
      heightM: 22.0,
      features: [
        'shattered_gothic_ribs',
        'rose_window_ruins',
        'monolithic_throne',
        'throne_hologram_console',
        'global_citadel_beacons_hologram'
      ]
    },
    entrySpline: {
      durationSec: 4.8,
      bobFreqHz: 1.9,
      bobAmpY: 0.020,
      controlPoints: [[0, 0.8, 12.0], [0, 1.72, 8.0], [0, 1.72, 4.5], [0, 1.72, 1.9]],
      lookAtPoints: [[0, 2.8, -8.5], [0, 2.5, -7.0], [0, 2.1, -4.0], [0, 1.95, -2.3]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 11,
      isTutorial: false,
      isBoss: true,
      fixedTitanId: 'titan_07', // Raidriar, The God King
      titanPool: ['titan_07'],
      baseLevelBL1: 50,
      midFightChoiceThresholdHP: 0.33,
      diegeticChoices: {
        joinGodKing: { id: 'CHOICE_JOIN_RAIDRIAR', worldAnchor: [0.0, 1.55, -2.8], label: 'Join the God King' },
        reclaimSword: { id: 'CHOICE_RECLAIM_SWORD', worldAnchor: [0.65, 0.12, 0.45], label: 'Reclaim Sword & Fight' }
      },
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_25', position: [2.3, 0.038, -5.0], baseProb: 0.30, panHint: 'Right sanctuary flagstones before the God King Throne steps' }
    ],
    outgoingLinks: []
  },

  NODE_12: {
    id: 'NODE_12',
    name: 'The Prison / Well Landing',
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_12_prison_well.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'subterranean_well_cellblock',
      widthM: 11.0,
      lengthM: 18.0,
      features: ['overhead_well_shaft_light', 'iron_barred_cells', 'hanging_shackles', 'wet_cistern_stones']
    },
    entrySpline: {
      durationSec: 4.2,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 4.5, 9.5], [0, 1.72, 8.2], [0, 1.72, 4.8], [0, 1.72, 2.2]],
      lookAtPoints: [[0, 1.5, 4.0], [0, 1.9, 0.0], [0, 2.2, -2.2], [0, 2.2, -2.8]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 60,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 12,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_26', 'titan_23', 'titan_24'],
      baseLevelBL1: 6,
      playerCombatPos: [0, 0, 1.10],
      titanSpawnPos: [0, 0, -1.65]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_26', position: [-1.9, -0.01, -6.4], baseProb: 0.45, panHint: 'Left wet cistern flagstones' },
      { id: 'anchor_27', position: [1.8, -0.01, -6.4], baseProb: 0.45, panHint: 'Right wet cistern flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_12_to_13',
        targetNodeId: 'NODE_13',
        label: 'Advance into Dungeon Corridor',
        forkId: null,
        worldAnchor: [0, 1.5, -7.5],
        condition: 'auto_after_victory'
      }
    ]
  },

  NODE_13: {
    id: 'NODE_13',
    name: 'Dungeon Corridor',
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_13_dungeon_corridor.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_06',
    arenaGeometryRecipe: {
      archetype: 'catacomb_vault_hallway',
      widthM: 8.0,
      lengthM: 22.0,
      features: ['skull_niches', 'floor_iron_grates', 'amber_wall_sconces', 'deathless_relief_archway']
    },
    entrySpline: {
      durationSec: 4.3,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 11.0], [0, 1.72, 6.4], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 1.85, 1.0], [0.4, 1.85, -1.5], [0, 1.85, -2.2]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 65,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 26,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 13,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_19', 'titan_20'],
      baseLevelBL1: 8,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: {
      id: 'chest_07',
      chestNumber: 7,
      type: 'free_wooden',
      position: [2.1, 0.053, -5.6],
      panHint: 'Right catacomb corridor flagstones',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_28', position: [-2.1, 0.044, -5.6], baseProb: 0.45, panHint: 'Left catacomb corridor flagstones' },
      { id: 'anchor_29', position: [1.35, 0.054, -4.2], baseProb: 0.30, panHint: 'Mid-right iron grate flagstones' }
    ],
    outgoingLinks: [
      {
        id: 'link_13_to_14A',
        targetNodeId: 'NODE_14A',
        label: 'Enter Dungeon Obelisk Chamber',
        forkId: null,
        worldAnchor: [0, 1.6, -8.0],
        condition: 'always'
      }
    ]
  },

  NODE_14A: {
    id: 'NODE_14A',
    name: 'Dungeon Obelisk Chamber',
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_14a_obelisk_rotunda.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_08',
    arenaGeometryRecipe: {
      archetype: 'hybrid_stone_scifi_rotunda_hub',
      radiusM: 12.5,
      heightM: 16.0,
      features: [
        'central_infinity_blade_obelisk',
        'cyan_floor_conduits',
        'left_soul_cell_door',
        'center_soul_cell_door',
        'right_soul_cell_door',
        'rebirth_chamber_blast_door',
        'upward_elevator_staircase'
      ]
    },
    entrySpline: {
      durationSec: 4.0,
      bobFreqHz: 1.9,
      bobAmpY: 0.025,
      controlPoints: [[0, 1.72, 10.0], [0, 1.72, 6.2], [0, 1.72, 3.2]],
      lookAtPoints: [[0, 1.4, -1.5], [0, 1.35, -1.5], [0, 1.3, -1.5]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 75,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: null, // Non-combat subterranean hub room
    chest: null,
    obelisk: {
      id: 'obelisk_infinity_blade',
      requiredItemId: 'wpn_43', // The Infinity Blade (514,900g Store weapon)
      position: [0.0, 0.22, -1.5],
      lockedInspectionText: 'An ancient stone pedestal carved with a recess shaped like The Infinity Blade.',
      unlockCutsceneId: 'SCENE_07A_OBELISK_ACTIVATE',
      unlocksNodes: ['NODE_15', 'NODE_16', 'NODE_17']
    },
    pickupAnchors: [
      { id: 'anchor_30', position: [2.0, 0.02, -3.6], baseProb: 0.30, panHint: 'Right rotunda conduit floor slab' }
    ],
    outgoingLinks: [
      {
        id: 'link_14A_to_14B',
        targetNodeId: 'NODE_14B',
        label: 'Climb Stairs to Atrium Elevator',
        forkId: 'DUNGEON_HUB',
        worldAnchor: [-3.2, 1.8, -5.8],
        condition: 'always'
      },
      {
        id: 'link_14A_to_15',
        targetNodeId: 'NODE_15',
        label: "Enter Kuero's Soul Cell (Center)",
        forkId: 'DUNGEON_HUB',
        worldAnchor: [0.0, 1.8, -9.5],
        condition: 'obelisk_unlocked_and_kuero_alive'
      },
      {
        id: 'link_14A_to_16',
        targetNodeId: 'NODE_16',
        label: "Enter Gortoel's Soul Cell (Right)",
        forkId: 'DUNGEON_HUB',
        worldAnchor: [3.4, 1.8, -6.5],
        condition: 'obelisk_unlocked_and_gortoel_alive'
      },
      {
        id: 'link_14A_to_17',
        targetNodeId: 'NODE_17',
        label: "Enter Ealoseum's Soul Cell (Left)",
        forkId: 'DUNGEON_HUB',
        worldAnchor: [-1.8, 1.8, -7.5],
        condition: 'obelisk_unlocked_and_ealoseum_alive'
      },
      {
        id: 'link_14A_to_18',
        targetNodeId: 'NODE_18',
        label: 'Enter The Rebirth Chamber',
        forkId: 'DUNGEON_HUB',
        worldAnchor: [0.0, 2.2, -11.0],
        condition: 'all_soul_cells_cleared'
      }
    ]
  },

  NODE_14B: {
    id: 'NODE_14B',
    name: 'Dungeon Ascent Stairwell',
    zone: 'ZONE_B_GREAT_HALL',
    modelPath: 'assets/models/arenas/node_14b_dungeon_stairs.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'claustrophobic_stone_stairwell',
      widthM: 6.5,
      lengthM: 18.0,
      features: ['steep_worn_steps', 'iron_wall_torches', 'low_vault_arches']
    },
    entrySpline: {
      durationSec: 3.8,
      bobFreqHz: 1.9,
      bobAmpY: 0.028,
      controlPoints: [[0, -0.5, 9.0], [0, 0.8, 5.2], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 2.2, 1.0], [0, 2.0, -1.5], [0, 1.9, -2.2]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 50,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 26,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 14,
      isTutorial: false,
      isBoss: false,
      fixedTitanId: null,
      titanPool: ['titan_23', 'titan_13', 'titan_05'],
      baseLevelBL1: 9,
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [
      { id: 'anchor_31', position: [1.6, 0.84, -6.2], baseProb: 0.45, panHint: 'Upper stairwell landing stone' }
    ],
    outgoingLinks: [
      {
        id: 'link_14B_to_09',
        targetNodeId: 'NODE_09',
        label: 'Emerge into Atrium Elevator Pit',
        forkId: null,
        worldAnchor: [0, 2.4, -7.0],
        condition: 'auto_after_victory'
      }
    ]
  },

  NODE_15: {
    id: 'NODE_15',
    name: "Kuero's Soul Cell (Center)",
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_15_soul_cell_kuero.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_08',
    arenaGeometryRecipe: {
      archetype: 'qip_containment_cylinder',
      radiusM: 9.0,
      heightM: 14.0,
      features: ['cyan_qip_suppression_conduits', 'obsidian_metallic_ribs', 'frost_shadow_mist']
    },
    entrySpline: {
      durationSec: 3.8,
      bobFreqHz: 1.9,
      bobAmpY: 0.024,
      controlPoints: [[0, 1.72, 8.5], [0, 1.72, 5.0], [0, 1.72, 1.9]],
      lookAtPoints: [[0, 2.2, -2.0], [0, 1.95, -2.2], [0, 1.85, -2.2]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 15,
      isTutorial: false,
      isBoss: true,
      soulCellKey: 'kuero',
      fixedTitanId: 'titan_21', // Kuero
      titanPool: ['titan_21'],
      baseLevelBL1: 50,
      preFightCutsceneId: 'SCENE_07B_KUERO_INTRO',
      guaranteedDropItemId: 'rng_17', // Dragoor Scale (Magic Ring)
      playerCombatPos: [0, 0, 0.85],
      titanSpawnPos: [0, 0, -1.20]
    },
    chest: {
      id: 'chest_08',
      chestNumber: 8,
      type: 'guarded_ornate',
      position: [2.3, 0.041, -4.8],
      panHint: 'Soul Cell reward chest unlocked upon defeating Kuero',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: [
      {
        id: 'link_15_to_14A',
        targetNodeId: 'NODE_14A',
        label: 'Return to Obelisk Chamber',
        forkId: null,
        worldAnchor: [0, 1.5, -6.5],
        condition: 'always'
      }
    ]
  },

  NODE_16: {
    id: 'NODE_16',
    name: "Gortoel's Soul Cell (Right)",
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_16_soul_cell_gortoel.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_08',
    arenaGeometryRecipe: {
      archetype: 'giant_qip_containment_vault',
      radiusM: 12.0,
      heightM: 18.0,
      features: ['snapped_titan_chains', 'scorched_qip_emitters', 'cracked_megalith_slabs']
    },
    entrySpline: {
      durationSec: 4.0,
      bobFreqHz: 1.9,
      bobAmpY: 0.024,
      controlPoints: [[0, 1.72, 9.8], [0, 1.72, 5.8], [0, 1.72, 2.3]],
      lookAtPoints: [[0, 3.0, -2.5], [0, 2.5, -2.8], [0, 2.05, -2.9]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 16,
      isTutorial: false,
      isBoss: true,
      soulCellKey: 'gortoel',
      fixedTitanId: 'titan_25', // Gortoel
      titanPool: ['titan_25'],
      baseLevelBL1: 100,
      preFightCutsceneId: 'SCENE_07C_GORTOEL_INTRO',
      guaranteedDropItemId: 'shd_25', // Dragoor Bone (Shield)
      playerCombatPos: [0, 0, 1.10],
      titanSpawnPos: [0, 0, -1.65]
    },
    chest: {
      id: 'chest_09',
      chestNumber: 9,
      type: 'guarded_ornate',
      position: [-2.6, 0.02, -6.0],
      panHint: 'Soul Cell reward chest unlocked upon defeating Gortoel',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: [
      {
        id: 'link_16_to_14A',
        targetNodeId: 'NODE_14A',
        label: 'Return to Obelisk Chamber',
        forkId: null,
        worldAnchor: [0, 1.6, -6.8],
        condition: 'always'
      }
    ]
  },

  NODE_17: {
    id: 'NODE_17',
    name: "Ealoseum's Soul Cell (Left)",
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_17_soul_cell_ealoseum.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_08',
    arenaGeometryRecipe: {
      archetype: 'golden_obsidian_qip_sanctum',
      radiusM: 10.5,
      heightM: 16.0,
      features: ['golden_obsidian_pillars', 'violet_cyan_containment_arcs', 'imperial_soul_seal']
    },
    entrySpline: {
      durationSec: 4.1,
      bobFreqHz: 1.9,
      bobAmpY: 0.024,
      controlPoints: [[0, 1.72, 9.2], [0, 1.72, 5.4], [0, 1.72, 2.0]],
      lookAtPoints: [[0, 2.4, -2.4], [0, 2.2, -2.4], [0, 2.1, -2.4]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 55,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 17,
      isTutorial: false,
      isBoss: true,
      soulCellKey: 'ealoseum',
      fixedTitanId: 'titan_18', // Ealoseum
      titanPool: ['titan_18'],
      baseLevelBL1: 150,
      preFightCutsceneId: 'SCENE_07D_EALOSEUM',
      guaranteedDropItemId: 'wpn_44', // Dragoor Blade (Sword)
      playerCombatPos: [0, 0, 0.98],
      titanSpawnPos: [0, 0, -1.37]
    },
    chest: {
      id: 'chest_10',
      chestNumber: 10,
      type: 'guarded_ornate',
      position: [2.2, 0.03, -5.4],
      panHint: 'Soul Cell reward chest unlocked upon defeating Ealoseum',
      autoOpenOnVictory: false
    },
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: [
      {
        id: 'link_17_to_14A',
        targetNodeId: 'NODE_14A',
        label: 'Return to Obelisk Chamber',
        forkId: null,
        worldAnchor: [0, 1.5, -6.5],
        condition: 'always'
      }
    ]
  },

  NODE_18: {
    id: 'NODE_18',
    name: 'The Rebirth Chamber',
    zone: 'ZONE_D_DUNGEON_SCIFI',
    modelPath: 'assets/models/arenas/node_18_rebirth_chamber.glb',
    musicExplorationTrack: 'track_07',
    musicCombatTrack: 'track_08', // Switches to track_11 on Archarin Phase 2!
    musicPhase2Track: 'track_11',
    arenaGeometryRecipe: {
      archetype: 'scifi_deathless_cloning_bay',
      widthM: 18.0,
      lengthM: 28.0,
      heightM: 14.0,
      features: [
        'white_titanium_lab_bulkheads',
        'glowing_clone_stasis_pods',
        'open_empty_raidriar_pod',
        'central_planetary_holo_emitter',
        'earth_and_shattered_moon_hologram'
      ]
    },
    entrySpline: {
      durationSec: 5.2,
      bobFreqHz: 1.9,
      bobAmpY: 0.022,
      controlPoints: [[0, 1.72, 13.0], [0, 1.72, 8.4], [0, 1.72, 4.8], [0, 1.72, 2.3]],
      lookAtPoints: [[0, 2.8, -3.5], [-1.5, 2.5, -3.2], [0, 2.6, -3.0], [0, 2.5, -2.9]]
    },
    panLimits: {
      walkYawDeg: 22,
      walkPitchDeg: 12,
      idleYawDeg: 60,
      idlePitchDownDeg: -18,
      idlePitchUpDeg: 28,
      inspectYawDeg: 35,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 18,
      isTutorial: false,
      isBoss: true,
      fixedTitanId: 'titan_28', // Phase 1: Zero Mech (Lv 200+)
      phase2TitanId: 'titan_08', // Phase 2: Archarin (Mirrored Player Stats, Zero Heal!)
      zeroHealTransition: true,
      preFightCutsceneId: 'SCENE_08A_ZEROMECH_INTRO',
      phase2CutsceneId: 'SCENE_08B_ARCHARIN_REVEAL',
      victoryCutsceneId: 'SCENE_08C_EARTH_MOON_HOLOGRAM',
      titanPool: ['titan_28'],
      baseLevelBL1: 200,
      playerCombatPos: [0, 0, 1.10],
      titanSpawnPos: [0, 0, -1.65]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: []
  },

  ARENA_COLISEUM: {
    id: 'ARENA_COLISEUM',
    name: 'The Arena Coliseum (v1.3 Survivor & 1v1 PvP)',
    zone: 'ZONE_A_EXTERIOR',
    modelPath: 'assets/models/arenas/arena_coliseum.glb',
    musicExplorationTrack: 'track_02',
    musicCombatTrack: 'track_04',
    arenaGeometryRecipe: {
      archetype: 'circular_gladiator_coliseum',
      radiusM: 13.0,
      heightM: 16.0,
      features: ['sand_and_flagstone_ring', 'tiered_stone_arches', 'iron_portcullis_gates', 'braziers']
    },
    entrySpline: {
      durationSec: 2.0,
      bobFreqHz: 1.9,
      bobAmpY: 0.020,
      controlPoints: [[0, 1.72, 5.0], [0, 1.72, 3.2], [0, 1.72, 1.9]],
      lookAtPoints: [[0, 1.9, -2.2], [0, 1.9, -2.2], [0, 1.9, -2.2]]
    },
    panLimits: {
      walkYawDeg: 15,
      walkPitchDeg: 10,
      idleYawDeg: 40,
      idlePitchDownDeg: -12,
      idlePitchUpDeg: 20,
      inspectYawDeg: 30,
      inspectPitchDeg: 15
    },
    encounter: {
      encounterIndex: 99,
      isTutorial: false,
      isBoss: false,
      isArenaMode: true,
      fixedTitanId: null,
      titanPool: [
        'titan_01', 'titan_06', 'titan_09', 'titan_14',
        'titan_02', 'titan_03', 'titan_04', 'titan_05',
        'titan_10', 'titan_11', 'titan_12', 'titan_13',
        'titan_15', 'titan_16', 'titan_19', 'titan_20',
        'titan_22', 'titan_23', 'titan_24', 'titan_26', 'titan_27'
      ],
      milestoneBossPool: ['titan_10', 'titan_26', 'titan_19', 'titan_17', 'titan_21', 'titan_25', 'titan_18', 'titan_07'],
      baseLevelBL1: 1,
      playerCombatPos: [0, 0, 0.98],
      titanSpawnPos: [0, 0, -1.37]
    },
    chest: null,
    obelisk: null,
    pickupAnchors: [],
    outgoingLinks: []
  }
});

export const CANONICAL_NODE_IDS = Object.freeze(Object.keys(CASTLE_NODES));

/**
 * Exact Max-Loot Upper Castle Route required for "Waste Not, Want Not" achievement:
 * 11 encounters + 6 upper chests (chest_01..chest_06) + 100% spawned upper gold/potions.
 */
export const MAX_LOOT_UPPER_ROUTE = Object.freeze([
  'NODE_01',
  'NODE_02',
  'NODE_03A',
  'NODE_03B',
  'NODE_04',
  'NODE_05',
  'NODE_06',
  'NODE_07',
  'NODE_08',
  'NODE_09',
  'NODE_10',
  'NODE_11'
]);

/**
 * Deterministic PRNG (Mulberry32) so Bloodline pickup spawns and loot rolls
 * are 100% reproducible in tests and across save reloads.
 */
export function createSeededRng(seed = 1) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Catmull-Rom 3D spline evaluator for smooth camera-rail interpolation (t in [0, 1]).
 */
export function evaluateCatmullRom3D(points, tRaw) {
  if (!Array.isArray(points) || points.length === 0) return [0, 0, 0];
  if (points.length === 1 || tRaw <= 0) return [...points[0]];
  if (tRaw >= 1) return [...points[points.length - 1]];
  const t = Math.max(0, Math.min(1, tRaw));
  const segCount = points.length - 1;
  const scaled = t * segCount;
  const segIdx = Math.min(segCount - 1, Math.floor(scaled));
  const u = scaled - segIdx;
  const u2 = u * u;
  const u3 = u2 * u;

  const p0 = points[Math.max(0, segIdx - 1)];
  const p1 = points[segIdx];
  const p2 = points[Math.min(points.length - 1, segIdx + 1)];
  const p3 = points[Math.min(points.length - 1, segIdx + 2)];

  const out = [0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const v0 = p0[axis];
    const v1 = p1[axis];
    const v2 = p2[axis];
    const v3 = p3[axis];
    out[axis] = 0.5 * (
      (2 * v1) +
      (-v0 + v2) * u +
      (2 * v0 - 5 * v1 + 4 * v2 - v3) * u2 +
      (-v0 + 3 * v1 - 3 * v2 + v3) * u3
    );
  }
  return out;
}

/**
 * Evaluates full camera rail pose (position + subtle armor-step head-bob + lookAt)
 * at normalized progress t in [0, 1].
 */
export function sampleNodeCameraRail(nodeId, tNormalized, elapsedSec = null) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
  const spline = node.entrySpline;
  const clampedT = Math.max(0, Math.min(1, tNormalized));
  const pos = evaluateCatmullRom3D(spline.controlPoints, clampedT);
  const lookAt = evaluateCatmullRom3D(spline.lookAtPoints, clampedT);
  const time = elapsedSec !== null ? elapsedSec : clampedT * spline.durationSec;

  // Fade head-bob cleanly to exact 0 at endpoints so arrival at tripod anchor is rock-steady
  const envelope = (clampedT <= 0 || clampedT >= 1) ? 0 : Math.sin(Math.PI * clampedT);
  const bobY = spline.bobAmpY * Math.sin(2 * Math.PI * spline.bobFreqHz * time) * envelope;
  const bobX = 0.012 * Math.cos(Math.PI * spline.bobFreqHz * time) * envelope;

  return {
    position: [pos[0] + bobX, pos[1] + bobY, pos[2]],
    lookAt,
    fovDeg: 52
  };
}

/**
 * Clamps touch-drag camera pan offsets according to current exploration sub-state:
 * 'walk' | 'idle' | 'inspect'
 */
export function clampNodeLookPan(nodeId, mode, yawDeg, pitchDeg) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);
  const lim = node.panLimits;

  if (mode === 'walk') {
    return {
      yawDeg: Math.max(-lim.walkYawDeg, Math.min(lim.walkYawDeg, yawDeg)),
      pitchDeg: Math.max(-lim.walkPitchDeg, Math.min(lim.walkPitchDeg, pitchDeg))
    };
  }
  if (mode === 'inspect') {
    return {
      yawDeg: Math.max(-lim.inspectYawDeg, Math.min(lim.inspectYawDeg, yawDeg)),
      pitchDeg: Math.max(-lim.inspectPitchDeg, Math.min(lim.inspectPitchDeg, pitchDeg))
    };
  }
  return {
    yawDeg: Math.max(-lim.idleYawDeg, Math.min(lim.idleYawDeg, yawDeg)),
    pitchDeg: Math.max(lim.idlePitchDownDeg, Math.min(lim.idlePitchUpDeg, pitchDeg))
  };
}

/**
 * Evaluates which outgoing blue navigation circles are currently active at a node
 * given the active campaign run state.
 */
export function getAvailableOutgoingLinks(nodeId, runState = {}) {
  const node = CASTLE_NODES[nodeId];
  if (!node) throw new Error(`Unknown castle node: ${nodeId}`);

  const bloodline = runState.bloodline ?? 1;
  const visitedNodes = new Set(runState.visitedNodes ?? []);
  const obeliskUnlocked = Boolean(runState.obeliskUnlocked);
  const soulCells = runState.soulCellsCleared ?? { kuero: false, gortoel: false, ealoseum: false };

  return node.outgoingLinks.filter((link) => {
    switch (link.condition) {
      case 'always':
      case 'auto_after_victory':
      case 'prologue_completed':
        return true;
      case 'bloodline_gte_2':
        // Stone Well fork opens on Bloodline 2+ AND in Negative Bloodlines (-1..-10) or NG+ (ngPlusCycle >= 1)
        return bloodline >= 2 || bloodline < 0 || (runState.ngPlusCycle ?? 0) >= 1;
      case 'balcony1_not_visited_this_run':
        return !visitedNodes.has('NODE_03B');
      case 'obelisk_unlocked_and_kuero_alive':
        return obeliskUnlocked && !soulCells.kuero;
      case 'obelisk_unlocked_and_gortoel_alive':
        return obeliskUnlocked && !soulCells.gortoel;
      case 'obelisk_unlocked_and_ealoseum_alive':
        return obeliskUnlocked && !soulCells.ealoseum;
      case 'all_soul_cells_cleared':
        return obeliskUnlocked && soulCells.kuero && soulCells.gortoel && soulCells.ealoseum;
      default:
        return false;
    }
  });
}

/**
 * Rolls all 31 world Gold Bag & Health Potion spawn anchors at the start of a Bloodline
 * per Spec 03 Sec 2.2 & Spec 02 Sec 6.5.
 */
export function generateBloodlinePickups({
  bloodline = 1,
  ngPlusCycle = 0,
  goldDropTier = 'none',
  lifeDropTier = 'none',
  goldPlusTier = 'none',
  seed = 101
} = {}) {
  const rng = createSeededRng(seed);
  const goldDropBonus = WORLD_ENCHANTMENT_BONUSES.goldDrop[goldDropTier] ?? 0;
  const lifeDropBonus = WORLD_ENCHANTMENT_BONUSES.lifeDrop[lifeDropTier] ?? 0;
  const goldPlusBonus = WORLD_ENCHANTMENT_BONUSES.goldPlus[goldPlusTier] ?? 0;

  const absBL = bloodline < 0 ? 7 + Math.abs(bloodline) : Math.max(1, bloodline);
  const effectiveBL = absBL + 10 * Math.max(0, ngPlusCycle);

  const spawnedByNode = {};
  for (const nodeId of CANONICAL_NODE_IDS) {
    const node = CASTLE_NODES[nodeId];
    spawnedByNode[nodeId] = [];
    for (const anchor of node.pickupAnchors) {
      const pSpawn = Math.min(0.95, anchor.baseProb + goldDropBonus);
      if (rng() <= pSpawn) {
        const pPotion = Math.min(0.65, 0.20 + lifeDropBonus);
        const isPotion = rng() < pPotion;
        if (isPotion) {
          spawnedByNode[nodeId].push({
            anchorId: anchor.id,
            nodeId,
            kind: 'potion',
            healFraction: 1.0,
            position: [...anchor.position],
            panHint: anchor.panHint,
            collected: false
          });
        } else {
          const baseRoll = 25 + rng() * 40;
          const isLargePile = rng() < 0.10;
          const pileMult = isLargePile ? 2.5 : 1.0;
          const rawGold = baseRoll * pileMult * (1 + 0.35 * (effectiveBL - 1)) * (1 + goldPlusBonus);
          const goldAmount = Math.max(25, Math.round(rawGold / 5) * 5);
          spawnedByNode[nodeId].push({
            anchorId: anchor.id,
            nodeId,
            kind: 'gold_bag',
            isLargePile,
            goldAmount,
            position: [...anchor.position],
            panHint: anchor.panHint,
            collected: false
          });
        }
      }
    }
  }
  return spawnedByNode;
}

/**
 * Opens any of the 10 canonical IB1 world chests (zero consumable keys required!).
 */
export function rollChestReward({
  chestType = 'free_wooden',
  bloodline = 1,
  ngPlusCycle = 0,
  goldPlusTier = 'none',
  itemDropTier = 'none',
  unownedCandidateItemIds = [],
  rng = Math.random
} = {}) {
  const goldPlusBonus = WORLD_ENCHANTMENT_BONUSES.goldPlus[goldPlusTier] ?? 0;
  const itemDropBonus = WORLD_ENCHANTMENT_BONUSES.itemDrop[itemDropTier] ?? 0;
  const absBL = bloodline < 0 ? 7 + Math.abs(bloodline) : Math.max(1, bloodline);
  const effectiveBL = absBL + 10 * Math.max(0, ngPlusCycle);
  const baseBag = 45 * (1 + 0.35 * (effectiveBL - 1));

  const isOrnate = chestType === 'guarded_ornate';
  const itemChance = (isOrnate ? 0.18 : 0.08) + itemDropBonus;
  const potionChance = isOrnate ? 0.22 : 0.20;

  const roll = rng();
  if (roll < itemChance && unownedCandidateItemIds.length > 0) {
    const pickIdx = Math.min(
      unownedCandidateItemIds.length - 1,
      Math.floor(rng() * unownedCandidateItemIds.length)
    );
    return {
      rewardType: 'item',
      itemId: unownedCandidateItemIds[pickIdx],
      goldAmount: 0,
      potionsAdded: 0
    };
  }
  if (roll < itemChance + potionChance) {
    return {
      rewardType: 'potion',
      itemId: null,
      goldAmount: 0,
      potionsAdded: isOrnate ? 2 : 1
    };
  }

  const multMin = isOrnate ? 5.0 : 3.0;
  const multSpan = isOrnate ? 3.0 : 2.0;
  const goldMult = multMin + rng() * multSpan;
  const goldAmount = Math.max(100, Math.round((baseBag * goldMult * (1 + goldPlusBonus)) / 5) * 5);
  return {
    rewardType: 'gold',
    itemId: null,
    goldAmount,
    potionsAdded: 0
  };
}

/**
 * Activates the NODE_14A Dungeon Obelisk if and only if the player owns wpn_43 (The Infinity Blade).
 */
export function tryActivateDungeonObelisk(ownedItemIds = []) {
  const ownsInfinityBlade = ownedItemIds.includes('wpn_43');
  if (!ownsInfinityBlade) {
    return {
      unlocked: false,
      cutsceneId: null,
      message: CASTLE_NODES.NODE_14A.obelisk.lockedInspectionText,
      unlockedNodeIds: []
    };
  }
  return {
    unlocked: true,
    cutsceneId: 'SCENE_07A_OBELISK_ACTIVATE',
    message: 'The Infinity Blade descends into the stone recess, unsealing the three Soul Cells.',
    unlockedNodeIds: ['NODE_15', 'NODE_16', 'NODE_17']
  };
}

/**
 * Evaluates a continuous 4-point Catmull-Rom transition rail across an outgoing castle graph edge
 * (`sourceNodeId -> targetNodeId`, `tNormalized` in `[0, 1]`), smoothly bridging the source room's
 * tripod arrival pose through `link.worldAnchor` into the destination room's entry spline!
 */
export function evaluateEdgeTransitionRail(sourceNodeId, targetNodeId, tNormalized) {
  const src = CASTLE_NODES[sourceNodeId];
  const dst = CASTLE_NODES[targetNodeId];
  if (!src || !dst) {
    throw new Error(`Invalid castle edge ${sourceNodeId} -> ${targetNodeId}`);
  }
  const link = src.outgoingLinks.find((l) => l.targetNodeId === targetNodeId);
  if (!link) {
    throw new Error(`No outgoing link from ${sourceNodeId} to ${targetNodeId}`);
  }

  const u = Math.max(0, Math.min(1, Number(tNormalized) || 0));
  const srcEnd = sampleNodeCameraRail(sourceNodeId, 1.0);
  const dstStart = sampleNodeCameraRail(targetNodeId, 0.0);
  const anchor = link.worldAnchor || [0, 1.4, -6.0];

  // Construct level-horizon intermediate bridge waypoints preventing vertical pitch gimbal spikes
  const midEyeA = [
    srcEnd.position[0] + (anchor[0] - srcEnd.position[0]) * 0.45,
    srcEnd.position[1] * 0.65 + (anchor[1] + 0.22) * 0.35,
    srcEnd.position[2] + (anchor[2] - srcEnd.position[2]) * 0.45,
  ];
  const midEyeB = [
    dstStart.position[0] * 0.65 + anchor[0] * 0.35,
    dstStart.position[1] * 0.70 + (anchor[1] + 0.22) * 0.30,
    dstStart.position[2] + 2.2,
  ];
  const midLookA = [anchor[0], anchor[1] + 0.15, anchor[2] - 3.5];
  const midLookB = [
    dstStart.lookAt[0] * 0.7 + anchor[0] * 0.3,
    dstStart.lookAt[1] * 0.7 + (anchor[1] + 0.15) * 0.3,
    dstStart.lookAt[2],
  ];

  const position = evaluateCatmullRom3D([srcEnd.position, midEyeA, midEyeB, dstStart.position], u);
  const lookAt = evaluateCatmullRom3D([srcEnd.lookAt, midLookA, midLookB, dstStart.lookAt], u);
  return {
    sourceNodeId,
    targetNodeId,
    linkId: link.id,
    t: u,
    position,
    lookAt,
    fovDeg: 52,
  };
}

/**
 * Cycle 20 Exhaustive 22-Node Catmull-Rom Camera-Rail & 28-Edge `60 Hz` Continuity Auditor:
 * Verifies `0` NaN/Infinity transforms, `|dot(camForward, worldUp)| < 0.96` (`0` gimbal flips),
 * smooth frame-to-frame velocity/heading continuity, and clamped pan gimbal safety across `castle_nodes.json`.
 */
export function auditAll22CastleRailsAndEdges60Hz(castleNodesJson = null, { fps = 60 } = {}) {
  const allNodeIds = Object.keys(CASTLE_NODES);
  let totalFrames = 0;
  let nanCount = 0;
  let gimbalFlipCount = 0;
  let maxAbsDotWorldUp = 0;
  let maxPannedAbsDotWorldUp = 0;
  let minConsecutiveForwardDot = 1.0;
  let auditedEdges = 0;

  const evalForward = (pos, look) => {
    for (const v of [...pos, ...look]) {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        nanCount += 1;
        return null;
      }
    }
    const dx = look[0] - pos[0];
    const dy = look[1] - pos[1];
    const dz = look[2] - pos[2];
    const len = Math.hypot(dx, dy, dz);
    if (!(len > 0.15) || !Number.isFinite(len)) {
      nanCount += 1;
      return null;
    }
    const fwd = [dx / len, dy / len, dz / len];
    const absUp = Math.abs(fwd[1]);
    if (absUp > maxAbsDotWorldUp) maxAbsDotWorldUp = absUp;
    if (absUp >= 0.96) gimbalFlipCount += 1;
    return fwd;
  };

  for (const nodeId of allNodeIds) {
    const node = CASTLE_NODES[nodeId];
    if (castleNodesJson?.nodes?.[nodeId]) {
      const jn = castleNodesJson.nodes[nodeId];
      if ((jn.outgoingLinks || []).length !== node.outgoingLinks.length) {
        throw new Error(`Outgoing link count mismatch with castle_nodes.json on ${nodeId}`);
      }
    }

    const durSec = Math.max(1.0, node.entrySpline?.durationSec || 3.5);
    const steps = Math.max(60, Math.ceil(durSec * fps));
    let prevFwd = null;

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const sample = sampleNodeCameraRail(nodeId, t, t * durSec);
      totalFrames += 1;
      const fwd = evalForward(sample.position, sample.lookAt);
      if (fwd && prevFwd) {
        const d = prevFwd[0] * fwd[0] + prevFwd[1] * fwd[1] + prevFwd[2] * fwd[2];
        if (d < minConsecutiveForwardDot) minConsecutiveForwardDot = d;
      }
      prevFwd = fwd;
    }

    // Verify pan-limit extremes ('walk', 'idle', 'inspect') never push pitched forward vector into gimbal lock!
    const endSample = sampleNodeCameraRail(nodeId, 1.0);
    const baseFwd = evalForward(endSample.position, endSample.lookAt);
    if (baseFwd) {
      const basePitchRad = Math.asin(Math.max(-1, Math.min(1, baseFwd[1])));
      for (const mode of ['walk', 'idle', 'inspect']) {
        for (const rawPitch of [-89, 89]) {
          const clamped = clampNodeLookPan(nodeId, mode, 180, rawPitch);
          const totalPitchRad = basePitchRad + (clamped.pitchDeg * Math.PI) / 180;
          const pannedAbsDotUp = Math.abs(Math.sin(totalPitchRad));
          if (pannedAbsDotUp > maxPannedAbsDotWorldUp) maxPannedAbsDotWorldUp = pannedAbsDotUp;
          if (pannedAbsDotUp >= 0.96) gimbalFlipCount += 1;
        }
      }
    }

    // Step every outgoing edge transition rail at 60 Hz (`t = 0.00..1.00`, 2.0s transition = 120 steps)
    for (const link of node.outgoingLinks) {
      auditedEdges += 1;
      let prevEdgeFwd = null;
      const edgeSteps = Math.max(60, Math.ceil(2.0 * fps));
      for (let s = 0; s <= edgeSteps; s += 1) {
        const u = s / edgeSteps;
        const edgeSample = evaluateEdgeTransitionRail(nodeId, link.targetNodeId, u);
        totalFrames += 1;
        const efwd = evalForward(edgeSample.position, edgeSample.lookAt);
        if (efwd && prevEdgeFwd) {
          const d = prevEdgeFwd[0] * efwd[0] + prevEdgeFwd[1] * efwd[1] + prevEdgeFwd[2] * efwd[2];
          if (d < minConsecutiveForwardDot) minConsecutiveForwardDot = d;
        }
        prevEdgeFwd = efwd;
      }
    }
  }

  return {
    nodesStepped: allNodeIds.length,
    edgesStepped: auditedEdges,
    totalFramesStepped: totalFrames,
    nanCount,
    gimbalFlipCount,
    maxAbsDotWorldUp: Number(maxAbsDotWorldUp.toFixed(4)),
    maxPannedAbsDotWorldUp: Number(maxPannedAbsDotWorldUp.toFixed(4)),
    minConsecutiveForwardDot: Number(minConsecutiveForwardDot.toFixed(4)),
  };
}

export const CASTLE_NODES_CATALOG = Object.freeze({
  schemaVersion: '1.0.0',
  gameTitle: 'Infinity Blade (2010, v1.0-v1.4)',
  citadelName: 'The Dark Citadel (Temple of Lantimor)',
  totalCanonicalRooms: 19,
  totalCampaignSubNodes: 21,
  totalArenaNodes: 1,
  totalGraphNodes: 22,
  totalFixedChests: 10,
  totalPickupAnchors: 31,
  consumableKeysExist: false,
  obeliskKeyItemId: 'wpn_43',
  lightingZones: LIGHTING_ZONES,
  maxLootUpperRoute: MAX_LOOT_UPPER_ROUTE,
  nodes: CASTLE_NODES
});
