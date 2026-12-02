/**
 * Infinity Blade v46 — 18-Scene Physical Storytelling & Camera Choreography Manifest
 * (`tools/forge_cinema/cinema_choreography.js`)
 *
 * Drives the Apple Metal + Three.js 0.187.0 PBR Cinema Studio Renderer (`cinema_studio.html`)
 * at 1920x1080 -> 1280x720 (1.5x SSAA) @ 30 fps.
 */

export const LIGHTING_PRESETS = {
  THRONE_STORM: {
    panorama: "/assets/textures/sky_storm_cliffs.webp",
    bgColor: 0x16243b,
    bgIntensity: 1.55,
    exposure: 1.14,
    envIntensity: 0.96,
    sunPos: [7.5, 13.5, 9.0],
    sunTarget: [0.0, 1.2, -2.5],
    sunColor: 0xffeed6,
    sunIntensity: 2.65,
    rimPos: [-6.5, 8.5, -11.5],
    rimTarget: [0.0, 1.4, -1.0],
    rimColor: 0x8ec4ff,
    rimIntensity: 1.85,
    fillPos: [-4.5, 4.2, 6.5],
    fillColor: 0xdce8ff,
    fillIntensity: 1.05,
    hemiSky: 0x85a8d6,
    hemiGround: 0x282422,
    hemiIntensity: 1.22,
    fogColor: 0x16243a,
    fogDensity: 0.0085,
    bloomStrength: 0.12,
    bloomRadius: 0.30,
    bloomThreshold: 1.48,
    particleMode: "STORM_EMBERS",
    godRayColor: 0x9ec6ff,
    godRayOpacity: 0.11,
    godRayOrigin: [2.8, 11.5, -6.5],
    pointLights: [
      { pos: [-2.85, 2.35, -2.90], color: 0xff9436, intensity: 4.8, distance: 9.0, flicker: true },
      { pos: [2.85, 2.35, -2.90], color: 0xff9436, intensity: 4.8, distance: 9.0, flicker: true },
      { pos: [-2.65, 2.25, 1.45], color: 0xff9c42, intensity: 3.8, distance: 8.0, flicker: true },
      { pos: [0.0, 2.65, 0.40], color: 0xc8deff, intensity: 2.8, distance: 8.5, flicker: false },
      { pos: [0.0, 3.35, -7.40], color: 0x9ad0ff, intensity: 4.4, distance: 10.0, flicker: false },
    ],
  },

  THRONE_GOLDEN: {
    panorama: "/assets/textures/sky_throne_golden.webp",
    bgColor: 0x241e28,
    bgIntensity: 1.55,
    exposure: 1.14,
    envIntensity: 0.98,
    sunPos: [-7.0, 13.0, 8.5],
    sunTarget: [0.0, 1.2, -1.8],
    sunColor: 0xffe4b5,
    sunIntensity: 2.75,
    rimPos: [6.0, 8.0, -10.5],
    rimTarget: [0.0, 1.4, -1.0],
    rimColor: 0xffd28a,
    rimIntensity: 1.65,
    fillPos: [5.0, 4.0, 6.5],
    fillColor: 0xffebd0,
    fillIntensity: 0.98,
    hemiSky: 0xb29e88,
    hemiGround: 0x2b231e,
    hemiIntensity: 1.18,
    fogColor: 0x251e28,
    fogDensity: 0.0078,
    bloomStrength: 0.12,
    bloomRadius: 0.30,
    bloomThreshold: 1.48,
    particleMode: "GOLDEN_EMBERS",
    godRayColor: 0xffd28a,
    godRayOpacity: 0.12,
    godRayOrigin: [-2.8, 11.5, -6.2],
    pointLights: [
      { pos: [-2.85, 2.35, -2.90], color: 0xff9d3b, intensity: 4.8, distance: 9.0, flicker: true },
      { pos: [2.85, 2.35, -2.90], color: 0xff9d3b, intensity: 4.8, distance: 9.0, flicker: true },
      { pos: [0.0, 2.55, 0.35], color: 0xffe6c4, intensity: 2.6, distance: 8.5, flicker: false },
      { pos: [0.0, 2.95, -6.80], color: 0xffd480, intensity: 4.0, distance: 9.5, flicker: false },
    ],
  },

  RIVER_BRIDGE_SUN: {
    panorama: "/assets/textures/sky_storm_cliffs.webp",
    bgColor: 0x1d2b3d,
    bgIntensity: 1.50,
    exposure: 1.12,
    envIntensity: 0.92,
    sunPos: [-9.5, 11.5, 9.5],
    sunTarget: [0.0, 1.2, 1.5],
    sunColor: 0xffe4b5,
    sunIntensity: 2.85,
    rimPos: [7.5, 7.5, -10.0],
    rimTarget: [0.0, 1.3, 2.0],
    rimColor: 0x8ec5ff,
    rimIntensity: 1.35,
    fillPos: [5.5, 4.5, 7.5],
    fillColor: 0xdceaff,
    fillIntensity: 0.82,
    hemiSky: 0x84a5cc,
    hemiGround: 0x26221d,
    hemiIntensity: 1.05,
    fogColor: 0x243347,
    fogDensity: 0.0075,
    bloomStrength: 0.12,
    bloomRadius: 0.30,
    bloomThreshold: 1.46,
    particleMode: "GOLDEN_EMBERS",
    godRayColor: 0xffe0a6,
    godRayOpacity: 0.12,
    godRayOrigin: [-4.5, 11.0, -3.5],
    pointLights: [
      { pos: [-2.25, 2.35, 2.20], color: 0xff9a3c, intensity: 4.5, distance: 8.5, flicker: true },
      { pos: [2.25, 2.35, 2.20], color: 0xff9a3c, intensity: 4.5, distance: 8.5, flicker: true },
      { pos: [0.65, 2.15, 1.85], color: 0xffe4b8, intensity: 4.8, distance: 8.5, flicker: false },
      { pos: [-2.25, 2.45, -4.50], color: 0xff9a3c, intensity: 3.8, distance: 7.5, flicker: true },
    ],
  },

  COURTYARD_STORM: {
    panorama: "/assets/textures/sky_storm_cliffs.webp",
    bgColor: 0x131d2b,
    bgIntensity: 1.50,
    exposure: 1.10,
    envIntensity: 0.88,
    sunPos: [7.0, 11.5, 7.5],
    sunTarget: [0.0, 1.0, 0.0],
    sunColor: 0xdce8ff,
    sunIntensity: 2.45,
    rimPos: [-6.0, 7.5, -8.5],
    rimTarget: [0.0, 1.2, 0.0],
    rimColor: 0x7cb8ff,
    rimIntensity: 1.45,
    fillPos: [-4.5, 3.8, 5.5],
    fillColor: 0xffcfa0,
    fillIntensity: 0.76,
    hemiSky: 0x6d89ad,
    hemiGround: 0x1b1918,
    hemiIntensity: 1.02,
    fogColor: 0x152030,
    fogDensity: 0.0105,
    bloomStrength: 0.12,
    bloomRadius: 0.32,
    bloomThreshold: 1.44,
    particleMode: "STORM_EMBERS",
    godRayColor: 0x9ec4ff,
    godRayOpacity: 0.09,
    godRayOrigin: [3.2, 10.5, -4.5],
    pointLights: [
      { pos: [-2.6, 2.3, -2.5], color: 0xff9234, intensity: 4.5, distance: 8.0, flicker: true },
      { pos: [2.6, 2.3, -2.5], color: 0xff9234, intensity: 4.5, distance: 8.0, flicker: true },
      { pos: [0.42, 0.65, 0.95], color: 0x9ad4ff, intensity: 2.6, distance: 3.8, flicker: false },
    ],
  },

  OBELISK_CYAN: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x07121e,
    bgIntensity: 1.50,
    exposure: 1.12,
    envIntensity: 0.86,
    sunPos: [5.5, 12.0, 6.5],
    sunTarget: [0.0, 1.2, -1.5],
    sunColor: 0xcceeff,
    sunIntensity: 2.30,
    rimPos: [-5.5, 7.5, -7.5],
    rimTarget: [0.0, 1.3, -1.2],
    rimColor: 0x38dcff,
    rimIntensity: 1.50,
    fillPos: [4.5, 3.5, 5.0],
    fillColor: 0xffd29c,
    fillIntensity: 0.74,
    hemiSky: 0x4f84a8,
    hemiGround: 0x121820,
    hemiIntensity: 0.98,
    fogColor: 0x081523,
    fogDensity: 0.0115,
    bloomStrength: 0.14,
    bloomRadius: 0.34,
    bloomThreshold: 1.40,
    particleMode: "CYAN_QIP",
    godRayColor: 0x3ce2ff,
    godRayOpacity: 0.14,
    godRayOrigin: [0.0, 10.5, -1.5],
    pointLights: [
      { pos: [0.0, 2.15, -1.50], color: 0x38e8ff, intensity: 6.5, distance: 9.5, flicker: false },
      { pos: [-3.1, 2.25, -1.80], color: 0xff9838, intensity: 4.2, distance: 7.5, flicker: true },
      { pos: [3.1, 2.25, -1.80], color: 0xff9838, intensity: 4.2, distance: 7.5, flicker: true },
    ],
  },

  SOUL_CELL_QIP: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x163840,
    bgIntensity: 2.15,
    exposure: 1.48,
    envIntensity: 1.42,
    sunPos: [5.5, 11.5, 7.5],
    sunTarget: [0.0, 1.5, -1.4],
    sunColor: 0xf2fffc,
    sunIntensity: 4.35,
    rimPos: [-5.5, 7.5, -7.5],
    rimTarget: [0.0, 1.5, -1.4],
    rimColor: 0x58ffe6,
    rimIntensity: 2.85,
    fillPos: [-4.0, 3.8, 5.5],
    fillColor: 0xffe8c8,
    fillIntensity: 2.25,
    hemiSky: 0x94ece4,
    hemiGround: 0x38464c,
    hemiIntensity: 2.35,
    fogColor: 0x163840,
    fogDensity: 0.0065,
    bloomStrength: 0.12,
    bloomRadius: 0.30,
    bloomThreshold: 1.52,
    particleMode: "EMERALD_QIP",
    godRayColor: 0x48ffe0,
    godRayOpacity: 0.18,
    godRayOrigin: [0.0, 10.5, -2.0],
    pointLights: [
      { pos: [-2.8, 2.45, -2.30], color: 0x42ffe0, intensity: 8.8, distance: 12.0, flicker: false },
      { pos: [2.8, 2.45, -2.30], color: 0x42ffe0, intensity: 8.8, distance: 12.0, flicker: false },
      { pos: [0.0, 2.25, -2.45], color: 0x52ffe8, intensity: 9.8, distance: 12.0, flicker: false },
      { pos: [0.35, 1.65, -0.45], color: 0xd8fff6, intensity: 8.5, distance: 11.0, flicker: false },
      { pos: [-2.4, 2.15, 1.35], color: 0xffae52, intensity: 6.5, distance: 10.5, flicker: true },
      { pos: [2.4, 2.15, 1.35], color: 0xffae52, intensity: 6.5, distance: 10.5, flicker: true },
    ],
  },

  SOUL_EALOSEUM_GOLD: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x181a2b,
    bgIntensity: 1.65,
    exposure: 1.22,
    envIntensity: 1.08,
    sunPos: [6.0, 11.5, 7.5],
    sunTarget: [0.0, 1.5, -1.4],
    sunColor: 0xffe8bd,
    sunIntensity: 3.25,
    rimPos: [-5.5, 7.5, -7.5],
    rimTarget: [0.0, 1.5, -1.4],
    rimColor: 0x5ce0ff,
    rimIntensity: 1.85,
    fillPos: [-4.5, 3.8, 5.5],
    fillColor: 0xe2eeff,
    fillIntensity: 1.30,
    hemiSky: 0x92a4cc,
    hemiGround: 0x28221e,
    hemiIntensity: 1.45,
    fogColor: 0x151b2e,
    fogDensity: 0.0085,
    bloomStrength: 0.12,
    bloomRadius: 0.32,
    bloomThreshold: 1.48,
    particleMode: "GOLDEN_EMBERS",
    godRayColor: 0xffd27d,
    godRayOpacity: 0.13,
    godRayOrigin: [0.0, 10.5, -2.8],
    pointLights: [
      { pos: [-2.8, 2.45, -2.40], color: 0xffaa44, intensity: 5.4, distance: 9.5, flicker: true },
      { pos: [2.8, 2.45, -2.40], color: 0xffaa44, intensity: 5.4, distance: 9.5, flicker: true },
      { pos: [0.35, 2.55, 0.25], color: 0xffedd2, intensity: 5.0, distance: 9.5, flicker: false },
      { pos: [0.0, 2.80, -3.20], color: 0x48e0ff, intensity: 4.8, distance: 9.0, flicker: false },
    ],
  },

  REBIRTH_MECH_ALERT: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x120b14,
    bgIntensity: 1.50,
    exposure: 1.12,
    envIntensity: 0.90,
    sunPos: [5.5, 12.0, 7.5],
    sunTarget: [0.0, 1.8, -1.6],
    sunColor: 0xe6f0ff,
    sunIntensity: 2.40,
    rimPos: [-6.0, 8.0, -8.0],
    rimTarget: [0.0, 1.8, -1.6],
    rimColor: 0xff4638,
    rimIntensity: 1.55,
    fillPos: [-4.5, 4.0, 6.0],
    fillColor: 0x8cc8ff,
    fillIntensity: 0.80,
    hemiSky: 0x6d84a6,
    hemiGround: 0x1e1418,
    hemiIntensity: 1.02,
    fogColor: 0x130d18,
    fogDensity: 0.0095,
    bloomStrength: 0.14,
    bloomRadius: 0.34,
    bloomThreshold: 1.42,
    particleMode: "CRYO_MIST",
    godRayColor: 0xff5242,
    godRayOpacity: 0.11,
    godRayOrigin: [0.0, 11.0, -2.5],
    pointLights: [
      { pos: [-3.3, 2.6, -2.5], color: 0xff3b2f, intensity: 5.4, distance: 9.5, flicker: true },
      { pos: [3.3, 2.6, -2.5], color: 0xff3b2f, intensity: 5.4, distance: 9.5, flicker: true },
      { pos: [0.0, 3.6, 0.8], color: 0x7ad4ff, intensity: 4.2, distance: 9.5, flicker: false },
    ],
  },

  REBIRTH_CRYO: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x091422,
    bgIntensity: 1.50,
    exposure: 1.10,
    envIntensity: 0.90,
    sunPos: [5.5, 12.0, 7.5],
    sunTarget: [0.0, 1.5, -1.5],
    sunColor: 0xe8f4ff,
    sunIntensity: 2.40,
    rimPos: [-5.5, 7.5, -8.5],
    rimTarget: [0.0, 1.5, -1.5],
    rimColor: 0x48dcff,
    rimIntensity: 1.45,
    fillPos: [-4.5, 3.8, 5.5],
    fillColor: 0xffdfb8,
    fillIntensity: 0.76,
    hemiSky: 0x6b92b8,
    hemiGround: 0x141b24,
    hemiIntensity: 1.00,
    fogColor: 0x0a1726,
    fogDensity: 0.0095,
    bloomStrength: 0.13,
    bloomRadius: 0.34,
    bloomThreshold: 1.44,
    particleMode: "CRYO_MIST",
    godRayColor: 0x5ce4ff,
    godRayOpacity: 0.11,
    godRayOrigin: [0.0, 11.0, -3.2],
    pointLights: [
      { pos: [-3.4, 2.3, -2.6], color: 0x34e8d8, intensity: 4.8, distance: 9.0, flicker: false },
      { pos: [3.4, 2.3, -2.6], color: 0x34e8d8, intensity: 4.8, distance: 9.0, flicker: false },
      { pos: [0.0, 2.4, -3.5], color: 0x4ae8ff, intensity: 5.2, distance: 8.5, flicker: false },
      { pos: [0.0, 3.2, 1.2], color: 0xdbeeff, intensity: 3.4, distance: 8.5, flicker: false },
    ],
  },

  REBIRTH_AWAKENING: {
    panorama: "/assets/textures/sky_rebirth_cavern.webp",
    bgColor: 0x081320,
    bgIntensity: 1.50,
    exposure: 1.10,
    envIntensity: 0.90,
    sunPos: [5.0, 12.0, 7.0],
    sunTarget: [0.0, 1.6, -1.2],
    sunColor: 0xfff0d4,
    sunIntensity: 2.35,
    rimPos: [-5.5, 7.5, -7.5],
    rimTarget: [0.0, 1.6, -1.2],
    rimColor: 0x4ce6ff,
    rimIntensity: 1.42,
    fillPos: [4.5, 3.6, 5.5],
    fillColor: 0xcce8ff,
    fillIntensity: 0.74,
    hemiSky: 0x6a95bd,
    hemiGround: 0x131b24,
    hemiIntensity: 1.00,
    fogColor: 0x091625,
    fogDensity: 0.0090,
    bloomStrength: 0.10,
    bloomRadius: 0.30,
    bloomThreshold: 1.55,
    particleMode: "CYAN_QIP",
    godRayColor: 0x58e8ff,
    godRayOpacity: 0.12,
    godRayOrigin: [0.0, 10.5, -1.4],
    pointLights: [
      { pos: [0.0, 2.05, -1.45], color: 0x40f4ff, intensity: 5.2, distance: 9.5, flicker: false },
      { pos: [-3.4, 2.3, -2.6], color: 0x34e8d8, intensity: 4.2, distance: 8.5, flicker: false },
      { pos: [3.4, 2.3, -2.6], color: 0x34e8d8, intensity: 4.2, distance: 8.5, flicker: false },
    ],
  },
};

const AUSAR_GEAR = {
  id: "ausar",
  body: "/assets/models/equipment/siris_arm_05.glb",
  helm: "/assets/models/equipment/hlm_22.glb",
  wpn: "/assets/models/equipment/wpn_22.glb",
  shd: "/assets/models/equipment/shd_18.glb",
};

const SIRIS_STARTER = {
  id: "siris",
  body: "/assets/models/equipment/siris_arm_01.glb",
  helm: "/assets/models/equipment/hlm_01.glb",
  wpn: "/assets/models/equipment/wpn_01.glb",
  shd: "/assets/models/equipment/shd_01.glb",
};

const SIRIS_MIDCASTLE = {
  id: "siris",
  body: "/assets/models/equipment/siris_arm_03.glb",
  helm: "/assets/models/equipment/hlm_06.glb",
  wpn: "/assets/models/equipment/wpn_06.glb",
  shd: "/assets/models/equipment/shd_04.glb",
};

const SIRIS_THRONE = {
  id: "siris",
  body: "/assets/models/equipment/siris_arm_04.glb",
  helm: "/assets/models/equipment/hlm_18.glb",
  wpn: "/assets/models/equipment/wpn_10.glb",
  shd: "/assets/models/equipment/shd_09.glb",
};

const SIRIS_REBORN = {
  id: "siris",
  body: "/assets/models/equipment/siris_arm_05.glb",
  helm: "/assets/models/equipment/hlm_22.glb",
  wpn: "/assets/models/equipment/wpn_43.glb",
  shd: "/assets/models/equipment/shd_18.glb",
};

const SIRIS_AEGIS = {
  id: "siris",
  body: "/assets/models/equipment/siris_arm_06.glb",
  helm: "/assets/models/equipment/hlm_23.glb",
  wpn: "/assets/models/equipment/wpn_43.glb",
  shd: "/assets/models/equipment/shd_25.glb",
};

const RAIDRIAR_ACTOR = {
  id: "raidriar",
  body: "/assets/models/characters/titan_07.glb",
  wpn: "/assets/models/equipment/wpn_43.glb",
  shd: "/assets/models/equipment/shd_12.glb",
  infinityGlow: true,
};

const DARK_KNIGHT_ACTOR = {
  id: "dark_knight",
  body: "/assets/models/characters/titan_17.glb",
  wpn: "/assets/models/equipment/wpn_32.glb",
  shd: "/assets/models/equipment/shd_04.glb",
};

export const SCENE_CHOREOGRAPHY = {
  // =========================================================================
  // 1. SCENE_01_PROLOGUE_INTRO — Ausar Challenges Raidriar; Raidriar Orders Dark Knight Forward!
  // =========================================================================
  SCENE_01_PROLOGUE_INTRO: {
    arena: "/assets/models/arenas/node_00_prologue_throne.glb",
    lighting: "THRONE_STORM",
    tailHoldSec: 1.65,
    actors: [AUSAR_GEAR, RAIDRIAR_ACTOR, DARK_KNIGHT_ACTOR],
    props: [],
    beats: [
      {
        // Beat 0: Wide Crane Down the Throne Hall — Ausar walks forward toward Raidriar high on Throne Dais & Dark Knight on steps
        camera: {
          eyeFrom: [1.15, 2.25, 5.55],
          eyeTo: [0.85, 1.72, 3.65],
          lookFrom: [-0.08, 1.45, -2.00],
          lookTo: [-0.08, 1.62, -3.50],
          fovFrom: 49,
          fovTo: 44,
        },
        vfxEvents: [{ atU: 0.18, kind: "LIGHTNING_FLASH", strength: 0.95 }],
        actors: {
          ausar: {
            posFrom: [0.0, 0.03, 3.25],
            posTo: [-0.20, 0.03, 1.35],
            snapFloor: true,
            faceTarget: [0.0, 1.36, -7.65],
            clips: ["Walk_Exploration", "Cutscene_March_Challenge", "Idle_Combat"],
            clipMode: "loop",
            clipSpeed: 1.05,
          },
          raidriar: {
            posFrom: [0.0, 1.36, -7.65],
            posTo: [0.0, 1.36, -7.65],
            snapFloor: true,
            faceTarget: [-0.20, 0.03, 1.35],
            clips: ["Cutscene_Throne_Command", "Raidriar_Blade_Skyward", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.0, 0.45],
          },
          dark_knight: {
            posFrom: [-1.18, 0.355, -5.75],
            posTo: [-1.18, 0.355, -5.75],
            snapFloor: true,
            faceTarget: [-0.20, 0.03, 1.35],
            clips: ["Idle_Combat", "idle_marshal_stand"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 1: Hero 3/4 Low-Angle Shot on Ausar — Halts & Points Sword Upward at Raidriar ("Dei Rex! Tua tirania finire hodie!")
        camera: {
          eyeFrom: [1.28, 1.24, 0.18],
          eyeTo: [1.02, 1.36, 0.52],
          lookFrom: [-0.18, 1.34, 1.45],
          lookTo: [-0.18, 1.42, 1.35],
          fovFrom: 39,
          fovTo: 36,
        },
        actors: {
          ausar: {
            posFrom: [-0.18, 0.03, 1.45],
            posTo: [-0.15, 0.03, 1.28],
            snapFloor: true,
            faceTarget: [0.0, 1.36, -7.65],
            clips: ["Cutscene_March_Challenge", "Draw_Unsheathe", "Equip_Weapon_Flourish"],
            clipMode: "progress_range",
            uRange: [0.22, 0.96],
            isSpeaking: true,
          },
          raidriar: {
            posFrom: [0.0, 1.36, -7.65],
            posTo: [0.0, 1.36, -7.65],
            snapFloor: true,
            faceTarget: [-0.15, 0.03, 1.28],
            clips: ["Cutscene_Throne_Command", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.35, 0.55],
          },
          dark_knight: {
            posFrom: [-1.18, 0.355, -5.75],
            posTo: [-1.12, 0.355, -5.65],
            snapFloor: true,
            faceTarget: [-0.15, 0.03, 1.28],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 2: Raidriar Waves Dismissively From Throne Dais -> The Dark Knight Marches Down Into Center Ring!
        camera: {
          eyeFrom: [1.22, 1.68, 2.55],
          eyeTo: [0.88, 1.48, 2.15],
          lookFrom: [-0.28, 1.75, -5.20],
          lookTo: [-0.04, 1.45, -1.45],
          fovFrom: 45,
          fovTo: 41,
        },
        vfxEvents: [
          { atU: 0.12, kind: "LIGHTNING_FLASH", strength: 0.85 },
          { atU: 0.78, kind: "SHOCKWAVE", pos: [0.0, 0.05, -1.35], color: 0x8ab8ff, radius: 1.5 },
        ],
        actors: {
          ausar: {
            posFrom: [-0.15, 0.03, 1.28],
            posTo: [-0.42, 0.03, 1.25],
            snapFloor: true,
            faceTarget: [0.0, 0.03, -1.35],
            clips: ["Idle_Combat", "Equip_Shield_Brace"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [0.0, 1.36, -7.65],
            posTo: [0.0, 1.36, -7.65],
            snapFloor: true,
            faceTarget: [-0.30, 0.03, 1.25],
            clips: ["Cutscene_Throne_Command", "Intro_Taunt_Raidriar", "talk_explain"],
            clipMode: "progress_range",
            uRange: [0.35, 1.0],
          },
          dark_knight: {
            posFrom: [-1.12, 0.355, -5.65],
            posTo: [0.05, 0.03, -1.35],
            snapFloor: true,
            faceTarget: [-0.42, 0.03, 1.25],
            clips: ["Cutscene_Champion_Step_Down", "Intro_Taunt", "Equip_Weapon_Flourish"],
            clipMode: "progress_range",
            uRange: [0.0, 1.0],
          },
        },
      },
    ],
  },

  // =========================================================================
  // 2. SCENE_01_EXECUTION — Defeated Dark Knight, Kneeling Ausar, Raidriar Impales w/ Infinity Blade
  // =========================================================================
  SCENE_01_EXECUTION: {
    arena: "/assets/models/arenas/node_00_prologue_throne.glb",
    lighting: "THRONE_STORM",
    tailHoldSec: 1.65,
    actors: [
      { ...AUSAR_GEAR, wpn: null },
      RAIDRIAR_ACTOR,
      { ...DARK_KNIGHT_ACTOR, wpn: null },
    ],
    props: [
      {
        id: "fallen_ausar_sword",
        kind: "STATIC_GLB",
        url: "/assets/models/equipment/wpn_22.glb",
        pos: [0.56, 0.055, 0.58],
        euler: [Math.PI * 0.48, 0.62, 0.14],
        scale: 1.05,
      },
      {
        id: "fallen_dk_sword",
        kind: "STATIC_GLB",
        url: "/assets/models/equipment/wpn_32.glb",
        pos: [-1.52, 0.055, -1.55],
        euler: [Math.PI * 0.48, -0.45, 0.12],
        scale: 1.08,
      },
    ],
    beats: [
      {
        // Beat 0: Dark Knight lies defeated; exhausted Ausar kneels as Raidriar strides down from the Throne Dais
        camera: {
          eyeFrom: [-1.52, 1.32, 2.25],
          eyeTo: [-1.08, 1.18, 1.65],
          lookFrom: [-0.25, 1.22, -1.85],
          lookTo: [0.0, 1.15, -0.65],
          fovFrom: 45,
          fovTo: 41,
        },
        actors: {
          dark_knight: {
            posFrom: [-2.05, 0.03, -1.85],
            posTo: [-2.05, 0.03, -1.85],
            snapFloor: true,
            faceTarget: [0.0, 0.03, 1.5],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.95, 0.99],
          },
          ausar: {
            posFrom: [-0.06, 0.03, 0.42],
            posTo: [-0.06, 0.03, 0.42],
            snapFloor: true,
            faceTarget: [0.05, 0.03, -0.85],
            clips: ["Cutscene_Kneel_Wounded", "Dizzy_Stun_Open", "Shield_Break_Stagger"],
            clipMode: "progress_range",
            uRange: [0.0, 0.65],
          },
          raidriar: {
            posFrom: [0.05, 0.68, -6.10],
            posTo: [0.06, 0.03, -0.78],
            snapFloor: true,
            faceTarget: [-0.06, 0.03, 0.42],
            clips: ["Walk_Exploration", "idle_marshal_stand"],
            clipMode: "loop",
            clipSpeed: 1.12,
          },
        },
      },
      {
        // Beat 1: Low-Angle Two-Shot — Raidriar towers over kneeling Ausar & raises The Infinity Blade high in two hands!
        camera: {
          eyeFrom: [1.48, 0.88, 0.62],
          eyeTo: [1.22, 1.02, 0.42],
          lookFrom: [0.0, 1.18, -0.18],
          lookTo: [0.02, 1.26, -0.22],
          fovFrom: 41,
          fovTo: 38,
        },
        vfxEvents: [{ atU: 0.35, kind: "QIP_BURST", pos: [0.06, 1.95, -0.65], color: 0x38e8ff, count: 28 }],
        actors: {
          dark_knight: {
            posFrom: [-2.05, 0.03, -1.85],
            posTo: [-2.05, 0.03, -1.85],
            snapFloor: true,
            faceTarget: [0.0, 0.03, 1.5],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          ausar: {
            posFrom: [-0.06, 0.03, 0.42],
            posTo: [-0.06, 0.03, 0.42],
            snapFloor: true,
            faceTarget: [0.06, 0.03, -0.65],
            clips: ["Cutscene_Kneel_Wounded", "Dizzy_Stun_Open"],
            clipMode: "progress_range",
            uRange: [0.55, 0.95],
          },
          raidriar: {
            posFrom: [0.06, 0.03, -0.78],
            posTo: [0.04, 0.03, -0.56],
            snapFloor: true,
            faceTarget: [-0.06, 0.03, 0.42],
            clips: ["Cutscene_Execute_Impale", "Stab_Thrust", "Combo_Finish_Heavy"],
            clipMode: "progress_range",
            uRange: [0.0, 0.46],
          },
        },
      },
      {
        // Beat 2: Raidriar drives The Infinity Blade down with cyan QIP rune burst -> Ausar collapses ("Sacra... nondum...")
        camera: {
          eyeFrom: [1.18, 1.04, 0.88],
          eyeTo: [0.92, 1.24, 1.28],
          lookFrom: [0.0, 0.98, -0.15],
          lookTo: [0.0, 0.92, -0.25],
          fovFrom: 39,
          fovTo: 37,
          shakeAtU: 0.16,
          shakeAmp: 0.045,
        },
        vfxEvents: [
          { atU: 0.15, kind: "QIP_BURST", pos: [-0.02, 0.92, 0.22], color: 0x38f2ff, count: 64 },
          { atU: 0.16, kind: "SHOCKWAVE", pos: [-0.02, 0.05, 0.22], color: 0x38f2ff, radius: 2.1 },
          { atU: 0.18, kind: "LIGHTNING_FLASH", strength: 0.90 },
        ],
        actors: {
          dark_knight: {
            posFrom: [-2.05, 0.03, -1.85],
            posTo: [-2.05, 0.03, -1.85],
            snapFloor: true,
            faceTarget: [0.0, 0.03, 1.5],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          ausar: {
            posFrom: [-0.06, 0.03, 0.42],
            posTo: [-0.06, 0.03, 0.48],
            snapFloor: true,
            faceTarget: [0.04, 0.03, -0.56],
            clips: ["Cutscene_Impaled_Collapse", "Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.05, 0.98],
          },
          raidriar: {
            posFrom: [0.04, 0.03, -0.56],
            posTo: [0.06, 0.03, -0.68],
            snapFloor: true,
            faceTarget: [-0.06, 0.03, 0.48],
            clips: ["Cutscene_Execute_Impale", "Stab_Thrust", "talk_explain"],
            clipMode: "progress_range",
            uRange: [0.46, 1.0],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 3. SCENE_02_BLOODLINE_VOW — 20 Years Later: Siris Kneels on Bridge, Rises in Visor-Oath & Marches Forward!
  // =========================================================================
  SCENE_02_BLOODLINE_VOW: {
    arena: "/assets/models/arenas/node_01_river_bridge.glb",
    lighting: "RIVER_BRIDGE_SUN",
    tailHoldSec: 1.65,
    actors: [SIRIS_STARTER],
    props: [],
    beats: [
      {
        // Beat 0: Sweeping crane down framing Dark Citadel towers AND Siris kneeling on the sunlit cobblestone bridge
        camera: {
          eyeFrom: [1.35, 1.98, 5.05],
          eyeTo: [1.05, 1.28, 4.25],
          lookFrom: [0.0, 1.68, -1.20],
          lookTo: [-0.05, 1.14, 2.65],
          fovFrom: 48,
          fovTo: 42,
        },
        actors: {
          siris: {
            posFrom: [0.0, 0.368, 2.95],
            posTo: [0.0, 0.368, 2.95],
            snapFloor: true,
            faceTarget: [0.0, 0.368, -6.0],
            clips: ["Cutscene_Vow_Oath", "Cutscene_Kneel_Wounded", "Idle_Exploration"],
            clipMode: "progress_range",
            uRange: [0.0, 0.28],
          },
        },
      },
      {
        // Beat 1: Hero front-3/4 shot from sword side — Siris rises steadily lifting his father's sword hilt to his visor
        camera: {
          eyeFrom: [-1.18, 1.32, 0.95],
          eyeTo: [-0.96, 1.46, 1.22],
          lookFrom: [0.0, 1.16, 2.95],
          lookTo: [0.0, 1.34, 2.95],
          fovFrom: 43,
          fovTo: 40,
        },
        actors: {
          siris: {
            posFrom: [0.0, 0.368, 2.95],
            posTo: [0.0, 0.368, 2.95],
            snapFloor: true,
            faceTarget: [-0.25, 0.368, 0.0],
            clips: ["Cutscene_Vow_Oath", "Equip_Helm_Check", "skill_sovereign_wrath"],
            clipMode: "progress_range",
            uRange: [0.28, 0.76],
          },
        },
      },
      {
        // Beat 2: Low-angle OTS framing Siris & towering Dark Citadel ("Padre, vego vonzé" -> marches forward toward Outer Gate!)
        camera: {
          eyeFrom: [0.72, 1.32, 4.45],
          eyeTo: [0.54, 1.42, 3.25],
          lookFrom: [-0.08, 2.15, -8.50],
          lookTo: [-0.04, 2.25, -9.20],
          fovFrom: 46,
          fovTo: 43,
        },
        vfxEvents: [{ atU: 0.16, kind: "LIGHTNING_FLASH", strength: 0.85 }],
        actors: {
          siris: {
            posFrom: [-0.22, 0.368, 2.95],
            posTo: [-0.18, 0.08, 0.95],
            snapFloor: true,
            faceTarget: [0.0, 0.0, -8.5],
            clips: ["Walk_Exploration", "Cutscene_March_Challenge"],
            clipMode: "loop",
            clipSpeed: 1.02,
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 4. SCENE_03_PLAYER_DEATH_MIDCASTLE — Siris Collapses, Victorious Titan Looms, Push In on Fallen Heirloom Sword
  // =========================================================================
  SCENE_03_PLAYER_DEATH_MIDCASTLE: {
    arena: "/assets/models/arenas/node_02_drawbridge_tree.glb",
    lighting: "COURTYARD_STORM",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_MIDCASTLE, wpn: null },
      {
        id: "titan",
        body: "/assets/models/characters/titan_15.glb",
        wpn: "/assets/models/equipment/wpn_15.glb",
        shd: "/assets/models/equipment/shd_05.glb",
      },
    ],
    props: [
      {
        id: "fallen_heirloom_sword",
        kind: "SPIN_FALL_GLB",
        url: "/assets/models/equipment/wpn_06.glb",
        startPos: [-0.12, 1.05, 0.72],
        endPos: [0.42, 0.045, 0.98],
        endEuler: [Math.PI * 0.48, 0.72, 0.15],
        fallDurationSec: 0.95,
        scale: 1.08,
      },
    ],
    beats: [
      {
        camera: {
          eyeFrom: [1.45, 1.24, 2.25],
          eyeTo: [0.92, 0.62, 1.72],
          lookFrom: [-0.05, 1.12, -0.15],
          lookTo: [0.16, 0.45, 0.55],
          fovFrom: 43,
          fovTo: 38,
          shakeAtU: 0.28,
          shakeAmp: 0.035,
        },
        vfxEvents: [{ atU: 0.34, kind: "SPARK_BURST", pos: [0.42, 0.08, 0.98], color: 0xffd27d, count: 22 }],
        actors: {
          siris: {
            posFrom: [-0.36, 0.0, 0.78],
            posTo: [-0.36, 0.0, 0.85],
            snapFloor: true,
            faceTarget: [0.24, 0.14, -1.05],
            clips: ["Cutscene_Impaled_Collapse", "Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.05, 0.98],
          },
          titan: {
            posFrom: [0.24, 0.14, -1.18],
            posTo: [0.20, 0.14, -0.92],
            snapFloor: true,
            faceTarget: [-0.36, 0.0, 0.85],
            clips: ["Combo_Finish_Heavy", "Intro_Taunt", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.42, 1.0],
          },
        },
      },
    ],
  },

  // =========================================================================
  // 5. SCENE_04A_THRONE_CONFRONTATION_FIRST — Raidriar Descends Throne Steps, Siris Challenges, Duelists Lock Guard
  // =========================================================================
  SCENE_04A_THRONE_CONFRONTATION_FIRST: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_STORM",
    tailHoldSec: 1.65,
    actors: [SIRIS_THRONE, RAIDRIAR_ACTOR],
    props: [],
    beats: [
      {
        // Beat 0: Raidriar descends the Throne Dais steps holding The Infinity Blade aloft as lightning flashes
        camera: {
          eyeFrom: [-1.12, 1.24, 3.25],
          eyeTo: [-0.82, 1.38, 2.35],
          lookFrom: [0.0, 1.98, -5.20],
          lookTo: [0.0, 1.55, -2.40],
          fovFrom: 45,
          fovTo: 41,
        },
        vfxEvents: [{ atU: 0.14, kind: "LIGHTNING_FLASH", strength: 0.95 }],
        actors: {
          siris: {
            posFrom: [-0.46, 0.03, 1.68],
            posTo: [-0.42, 0.03, 1.45],
            snapFloor: true,
            faceTarget: [0.0, 0.35, -3.5],
            clips: ["idle_marshal_stand", "Idle_Combat"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [0.0, 1.02, -7.10],
            posTo: [0.05, 0.03, -2.35],
            snapFloor: true,
            faceTarget: [-0.42, 0.03, 1.45],
            clips: ["Walk_Exploration", "Cutscene_Throne_Command"],
            clipMode: "loop",
            clipSpeed: 1.02,
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 1: Siris marches forward & points his blade in challenge ("Today your reign ends, God King!")
        camera: {
          eyeFrom: [1.05, 1.32, 0.05],
          eyeTo: [0.82, 1.40, 0.42],
          lookFrom: [-0.36, 1.36, 1.42],
          lookTo: [-0.26, 1.40, 1.15],
          fovFrom: 38,
          fovTo: 36,
        },
        actors: {
          siris: {
            posFrom: [-0.42, 0.03, 1.45],
            posTo: [-0.26, 0.03, 1.12],
            snapFloor: true,
            faceTarget: [0.05, 0.03, -2.10],
            clips: ["Cutscene_March_Challenge", "Draw_Unsheathe"],
            clipMode: "progress_range",
            uRange: [0.15, 0.98],
            isSpeaking: true,
          },
          raidriar: {
            posFrom: [0.05, 0.03, -2.35],
            posTo: [0.08, 0.03, -1.85],
            snapFloor: true,
            faceTarget: [-0.26, 0.03, 1.12],
            clips: ["Cutscene_Throne_Command", "idle_marshal_stand"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 2: Raidriar raises The Infinity Blade skyward ("It is not for one such as you to kill a god. Come!") -> Combat Guard
        camera: {
          eyeFrom: [1.28, 1.28, 2.05],
          eyeTo: [0.95, 1.36, 1.62],
          lookFrom: [0.0, 1.42, -1.25],
          lookTo: [0.04, 1.46, -1.15],
          fovFrom: 42,
          fovTo: 39,
        },
        vfxEvents: [
          { atU: 0.22, kind: "LIGHTNING_FLASH", strength: 0.92 },
          { atU: 0.28, kind: "QIP_BURST", pos: [0.12, 1.85, -1.35], color: 0x38f2ff, count: 32 },
        ],
        actors: {
          siris: {
            posFrom: [-0.26, 0.03, 1.12],
            posTo: [-0.32, 0.03, 1.05],
            snapFloor: true,
            faceTarget: [0.12, 0.03, -1.35],
            clips: ["Idle_Combat", "Equip_Shield_Brace"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [0.08, 0.03, -1.85],
            posTo: [0.12, 0.03, -1.35],
            snapFloor: true,
            faceTarget: [-0.32, 0.03, 1.05],
            clips: ["Raidriar_Blade_Skyward", "Equip_Weapon_Flourish", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.05, 0.96],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 6. SCENE_04B_THRONE_CONFRONTATION_REBORN — Reborn Descendant & Reborn Raidriar
  // =========================================================================
  SCENE_04B_THRONE_CONFRONTATION_REBORN: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_GOLDEN",
    tailHoldSec: 1.65,
    actors: [SIRIS_REBORN, RAIDRIAR_ACTOR],
    props: [],
    beats: [
      {
        // Beat 0: Reborn descendant strides into Throne Room & recoils seeing Raidriar alive ("How?! I killed you with my own hands!")
        camera: {
          eyeFrom: [-0.95, 1.38, -0.35],
          eyeTo: [-0.72, 1.44, 0.12],
          lookFrom: [0.28, 1.38, 1.55],
          lookTo: [0.24, 1.40, 1.18],
          fovFrom: 39,
          fovTo: 36,
        },
        actors: {
          siris: {
            posFrom: [0.32, 0.03, 2.05],
            posTo: [0.24, 0.03, 1.18],
            snapFloor: true,
            faceTarget: [-0.15, 0.35, -3.8],
            clips: ["Cutscene_March_Challenge", "Stepback_Retreat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
            isSpeaking: true,
          },
          raidriar: {
            posFrom: [-0.12, 0.68, -6.20],
            posTo: [-0.12, 0.35, -5.60],
            snapFloor: true,
            faceTarget: [0.24, 0.03, 1.18],
            clips: ["Cutscene_Throne_Command", "idle_marshal_stand"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 1: Raidriar descends & salutes with glowing blade ("Foolish mortal. Death cannot hold me!")
        camera: {
          eyeFrom: [-1.15, 1.32, 2.15],
          eyeTo: [-0.82, 1.38, 1.65],
          lookFrom: [-0.08, 1.52, -2.60],
          lookTo: [-0.10, 1.48, -1.35],
          fovFrom: 43,
          fovTo: 39,
        },
        vfxEvents: [{ atU: 0.25, kind: "LIGHTNING_FLASH", strength: 0.85 }],
        actors: {
          siris: {
            posFrom: [0.24, 0.03, 1.18],
            posTo: [0.32, 0.03, 1.12],
            snapFloor: true,
            faceTarget: [-0.12, 0.03, -1.42],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [-0.12, 0.35, -5.60],
            posTo: [-0.12, 0.03, -1.42],
            snapFloor: true,
            faceTarget: [0.32, 0.03, 1.12],
            clips: ["Raidriar_Blade_Skyward", "Cutscene_Throne_Command", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.95],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 7. SCENE_04C_THRONE_PLAYER_DEFEAT — Kneeling Wounded Siris Struck Down by Raidriar
  // =========================================================================
  SCENE_04C_THRONE_PLAYER_DEFEAT: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_STORM",
    tailHoldSec: 1.65,
    actors: [{ ...SIRIS_THRONE, wpn: null }, RAIDRIAR_ACTOR],
    props: [
      {
        id: "fallen_siris_throne_sword",
        kind: "STATIC_GLB",
        url: "/assets/models/equipment/wpn_10.glb",
        pos: [0.54, 0.055, 0.62],
        euler: [Math.PI * 0.48, 0.45, 0.14],
        scale: 1.06,
      },
    ],
    beats: [
      {
        // Beat 0: Kneeling wounded Siris is struck down by Raidriar at the foot of the dais
        camera: {
          eyeFrom: [1.45, 0.96, 0.68],
          eyeTo: [1.15, 1.08, 0.45],
          lookFrom: [0.0, 1.18, -0.15],
          lookTo: [0.0, 1.02, -0.10],
          fovFrom: 41,
          fovTo: 38,
          shakeAtU: 0.56,
          shakeAmp: 0.04,
        },
        vfxEvents: [
          { atU: 0.55, kind: "QIP_BURST", pos: [-0.08, 0.95, 0.25], color: 0x38f2ff, count: 48 },
          { atU: 0.56, kind: "SHOCKWAVE", pos: [-0.08, 0.05, 0.25], color: 0x38f2ff, radius: 1.8 },
        ],
        actors: {
          siris: {
            posFrom: [-0.10, 0.03, 0.42],
            posTo: [-0.10, 0.03, 0.45],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -0.58],
            clips: ["Cutscene_Kneel_Wounded", "Dizzy_Stun_Open"],
            clipMode: "progress_range",
            uRange: [0.15, 0.95],
          },
          raidriar: {
            posFrom: [0.08, 0.03, -0.68],
            posTo: [0.06, 0.03, -0.54],
            snapFloor: true,
            faceTarget: [-0.10, 0.03, 0.42],
            clips: ["Cutscene_Execute_Impale", "Stab_Thrust"],
            clipMode: "progress_range",
            uRange: [0.05, 0.92],
          },
        },
      },
      {
        // Beat 1: Siris collapses onto flagstones while Raidriar towers over him ("The same end as your ancestors...")
        camera: {
          eyeFrom: [-0.88, 0.98, 1.35],
          eyeTo: [-0.62, 1.24, 0.95],
          lookFrom: [0.0, 1.15, -0.35],
          lookTo: [0.06, 1.48, -0.75],
          fovFrom: 40,
          fovTo: 37,
        },
        actors: {
          siris: {
            posFrom: [-0.10, 0.03, 0.45],
            posTo: [-0.10, 0.03, 0.48],
            snapFloor: true,
            faceTarget: [0.06, 0.03, -0.75],
            clips: ["Cutscene_Impaled_Collapse", "Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.18, 0.99],
          },
          raidriar: {
            posFrom: [0.06, 0.03, -0.54],
            posTo: [0.08, 0.03, -0.78],
            snapFloor: true,
            faceTarget: [-0.10, 0.03, 0.48],
            clips: ["Cutscene_Throne_Command", "talk_explain", "idle_marshal_stand"],
            clipMode: "loop",
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 8. SCENE_05_JOIN_ME_DISARM_PROMPT — Clash Sparks -> Spinning Sword Lands on Floor -> Raidriar Extends Hand!
  // =========================================================================
  SCENE_05_JOIN_ME_DISARM_PROMPT: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_GOLDEN",
    tailHoldSec: 1.85,
    actors: [{ ...SIRIS_THRONE, wpn: null }, RAIDRIAR_ACTOR],
    props: [
      {
        id: "disarmed_choice_sword",
        kind: "SPIN_FALL_GLB",
        url: "/assets/models/equipment/wpn_22.glb",
        startPos: [-0.05, 1.32, -0.08],
        endPos: [0.46, 0.065, -0.18],
        endEuler: [Math.PI * 0.48, 0.56, 0.16],
        fallDurationSec: 1.15,
        scale: 1.16,
        glintLight: true,
      },
    ],
    beats: [
      {
        // Beat 0: Blade clash sparks -> Siris stumbles back disarmed onto one knee while his sword spins & clatters onto the stones!
        camera: {
          eyeFrom: [1.38, 1.24, 1.55],
          eyeTo: [0.85, 1.18, 1.95],
          lookFrom: [0.0, 1.22, -0.15],
          lookTo: [0.12, 0.78, -0.08],
          fovFrom: 44,
          fovTo: 42,
          shakeAtU: 0.08,
          shakeAmp: 0.042,
        },
        vfxEvents: [
          { atU: 0.05, kind: "SPARK_BURST", pos: [-0.04, 1.34, -0.12], color: 0xffe082, count: 56 },
          { atU: 0.58, kind: "SPARK_BURST", pos: [0.46, 0.09, -0.18], color: 0xffd56b, count: 24 },
        ],
        actors: {
          siris: {
            posFrom: [-0.20, 0.03, 0.32],
            posTo: [-0.56, 0.03, 1.06],
            snapFloor: true,
            faceTarget: [0.22, 0.03, -1.18],
            clips: ["Cutscene_Disarmed_Stumble_Kneel", "Dizzy_Stun_Open", "Shield_Break_Stagger"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
          },
          raidriar: {
            posFrom: [0.14, 0.03, -0.82],
            posTo: [0.22, 0.03, -1.18],
            snapFloor: true,
            faceTarget: [-0.56, 0.03, 1.06],
            clips: ["Attack_Shield_Bash", "Slash_L2R", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.35, 1.0],
          },
        },
      },
      {
        // Beat 1 + Hold: Raidriar extends open left hand ("Join me!") — framing kneeling Siris, Raidriar's extended hand, AND gleaming fallen sword!
        camera: {
          eyeFrom: [-0.22, 1.48, 2.68],
          eyeTo: [-0.14, 1.42, 2.48],
          lookFrom: [0.14, 0.88, -0.52],
          lookTo: [0.16, 0.86, -0.55],
          fovFrom: 45,
          fovTo: 44,
        },
        actors: {
          siris: {
            posFrom: [-0.56, 0.03, 1.06],
            posTo: [-0.56, 0.03, 1.06],
            snapFloor: true,
            faceTarget: [0.22, 0.03, -1.18],
            clips: ["Cutscene_Disarmed_Stumble_Kneel", "Cutscene_Kneel_Wounded", "Dizzy_Stun_Open"],
            clipMode: "progress_range",
            uRange: [0.72, 0.98],
          },
          raidriar: {
            posFrom: [0.22, 0.03, -1.18],
            posTo: [0.20, 0.03, -1.12],
            snapFloor: true,
            faceTarget: [-0.56, 0.03, 1.06],
            clips: ["Cutscene_Offer_Hand", "talk_explain", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
            shieldVisible: false,
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 9. SCENE_05A_ENDING_A_COMPLIANCE — Siris Kneels in Fealty Before Raidriar & Is Knighted!
  // =========================================================================
  SCENE_05A_ENDING_A_COMPLIANCE: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_GOLDEN",
    tailHoldSec: 1.65,
    actors: [{ ...SIRIS_THRONE, wpn: null }, RAIDRIAR_ACTOR],
    props: [
      {
        id: "abandoned_siris_sword",
        kind: "STATIC_GLB",
        url: "/assets/models/equipment/wpn_22.glb",
        pos: [0.68, 0.06, 0.85],
        euler: [Math.PI * 0.48, 0.56, 0.16],
        scale: 1.08,
      },
    ],
    beats: [
      {
        // Beat 0: Siris walks forward toward Raidriar & sinks onto one knee with head bowed deeply in fealty!
        camera: {
          eyeFrom: [1.32, 1.24, 1.15],
          eyeTo: [1.05, 1.08, 0.65],
          lookFrom: [0.0, 1.18, -0.35],
          lookTo: [0.0, 1.04, -0.75],
          fovFrom: 42,
          fovTo: 39,
        },
        actors: {
          siris: {
            posFrom: [-0.32, 0.03, 0.85],
            posTo: [-0.04, 0.03, -0.25],
            snapFloor: true,
            faceTarget: [0.04, 0.03, -1.25],
            clips: ["Cutscene_Kneel_Fealty", "talk_nod_listen", "Sheathe_Stow"],
            clipMode: "progress_range",
            uRange: [0.0, 0.88],
          },
          raidriar: {
            posFrom: [0.04, 0.03, -1.35],
            posTo: [0.04, 0.03, -1.18],
            snapFloor: true,
            faceTarget: [-0.04, 0.03, -0.25],
            clips: ["Cutscene_Throne_Command", "idle_marshal_stand"],
            clipMode: "loop",
            shieldVisible: false,
          },
        },
      },
      {
        // Beat 1: Raidriar knights kneeling Siris with The Infinity Blade before the golden-lit Throne!
        camera: {
          eyeFrom: [-1.18, 1.18, 0.95],
          eyeTo: [-0.55, 1.92, 2.85],
          lookFrom: [0.0, 1.22, -0.85],
          lookTo: [0.0, 1.48, -1.65],
          fovFrom: 41,
          fovTo: 45,
        },
        actors: {
          siris: {
            posFrom: [-0.04, 0.03, -0.25],
            posTo: [-0.04, 0.03, -0.25],
            snapFloor: true,
            faceTarget: [0.04, 0.03, -1.12],
            clips: ["Cutscene_Kneel_Fealty", "talk_nod_listen"],
            clipMode: "progress_range",
            uRange: [0.75, 0.98],
          },
          raidriar: {
            posFrom: [0.04, 0.03, -1.18],
            posTo: [0.04, 0.03, -1.08],
            snapFloor: true,
            faceTarget: [-0.04, 0.03, -0.25],
            clips: ["Cutscene_Offer_Hand", "Raidriar_Blade_Skyward", "talk_explain"],
            clipMode: "progress_range",
            uRange: [0.15, 0.95],
            shieldVisible: false,
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 10. SCENE_05B_REFUSE_JOIN_PHASE_2 — Siris Snatches Up Fallen Sword & Raidriar Erupts in Helio Fury!
  // =========================================================================
  SCENE_05B_REFUSE_JOIN_PHASE_2: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_STORM",
    tailHoldSec: 1.65,
    actors: [{ ...SIRIS_THRONE, wpn: "/assets/models/equipment/wpn_22.glb" }, RAIDRIAR_ACTOR],
    props: [
      {
        id: "reclaim_floor_sword",
        kind: "STATIC_GLB",
        url: "/assets/models/equipment/wpn_22.glb",
        pos: [0.28, 0.055, 0.22],
        euler: [Math.PI * 0.48, 0.48, 0.16],
        scale: 1.12,
        hideAfterSceneSec: 0.56,
      },
    ],
    beats: [
      {
        // Beat 0: Siris lunges down, snatches up his fallen sword off the flagstones & surges upright!
        camera: {
          eyeFrom: [1.18, 0.78, 1.48],
          eyeTo: [0.95, 1.16, 1.25],
          lookFrom: [0.18, 0.58, 0.25],
          lookTo: [0.18, 1.15, 0.42],
          fovFrom: 43,
          fovTo: 40,
        },
        vfxEvents: [{ atU: 0.30, kind: "SPARK_BURST", pos: [0.28, 0.14, 0.22], color: 0xffe48c, count: 34 }],
        actors: {
          siris: {
            posFrom: [0.14, 0.03, 0.74],
            posTo: [0.18, 0.03, 0.52],
            snapFloor: true,
            faceTarget: [0.15, 0.03, -1.25],
            clips: ["Cutscene_Reclaim_Sword_Rise", "Dodge_Left", "Equip_Weapon_Flourish"],
            clipMode: "progress_range",
            uRange: [0.0, 0.85],
            weaponVisibleAfterU: 0.28,
          },
          raidriar: {
            posFrom: [0.18, 0.03, -1.22],
            posTo: [0.15, 0.03, -1.32],
            snapFloor: true,
            faceTarget: [0.18, 0.03, 0.52],
            clips: ["Cutscene_Offer_Hand", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.65, 1.0],
            shieldVisible: false,
          },
        },
      },
      {
        // Beat 1: Hero shot on Siris sweeping reclaimed blade into combat guard ("Never! I will only see you dead!")
        camera: {
          eyeFrom: [0.88, 1.34, -0.38],
          eyeTo: [0.70, 1.40, -0.05],
          lookFrom: [0.20, 1.34, 0.52],
          lookTo: [0.16, 1.38, 0.58],
          fovFrom: 38,
          fovTo: 36,
        },
        actors: {
          siris: {
            posFrom: [0.22, 0.03, 0.48],
            posTo: [0.16, 0.03, 0.68],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.35],
            clips: ["Equip_Weapon_Flourish", "Cutscene_March_Challenge", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.15, 0.96],
            isSpeaking: true,
          },
          raidriar: {
            posFrom: [0.15, 0.03, -1.32],
            posTo: [0.08, 0.03, -1.38],
            snapFloor: true,
            faceTarget: [0.16, 0.03, 0.68],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 2: Raidriar erupts in golden Helio fury & storm lightning ("Then die like all the rest!")
        camera: {
          eyeFrom: [-0.68, 1.24, 0.12],
          eyeTo: [-0.46, 1.32, -0.15],
          lookFrom: [0.08, 1.48, -1.35],
          lookTo: [0.08, 1.54, -1.32],
          fovFrom: 40,
          fovTo: 37,
          shakeAtU: 0.22,
          shakeAmp: 0.038,
        },
        vfxEvents: [
          { atU: 0.16, kind: "LIGHTNING_FLASH", strength: 0.60 },
          { atU: 0.22, kind: "QIP_BURST", pos: [0.08, 1.45, -1.38], color: 0xffb838, count: 44 },
          { atU: 0.24, kind: "SHOCKWAVE", pos: [0.08, 0.05, -1.38], color: 0xffb838, radius: 2.2 },
        ],
        actors: {
          siris: {
            posFrom: [0.22, 0.03, 0.92],
            posTo: [0.26, 0.03, 1.05],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.38],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [0.08, 0.03, -1.38],
            posTo: [0.08, 0.03, -1.32],
            snapFloor: true,
            faceTarget: [0.22, 0.03, 0.92],
            clips: ["Raidriar_Blade_Skyward", "GodKing_Infinity_Flurry", "Intro_Taunt_Raidriar"],
            clipMode: "progress_range",
            uRange: [0.0, 0.96],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 11. SCENE_06_ENDING_B_USURPER — Siris Strikes Down Raidriar & Awakens 8-Beacon Continent Globe!
  // =========================================================================
  SCENE_06_ENDING_B_USURPER: {
    arena: "/assets/models/arenas/node_11_throne_room.glb",
    lighting: "THRONE_GOLDEN",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_THRONE, wpn: "/assets/models/equipment/wpn_43.glb", infinityGlow: true },
      { ...RAIDRIAR_ACTOR, wpn: null, infinityGlow: false },
    ],
    props: [
      {
        id: "throne_console_pedestal",
        kind: "CONSOLE_PEDESTAL",
        pos: [0.0, 0.03, -1.65],
        bladeAppearAtSec: 6.35,
      },
      {
        id: "citadel_beacons_globe",
        kind: "BEACONS_HOLOGRAM_3D",
        pos: [0.0, 2.08, -1.65],
        radius: 0.72,
        appearAtSec: 6.30,
      },
    ],
    beats: [
      {
        // Beat 0 (2.80s): Defeated Raidriar kneels wounded; Siris seizes The Infinity Blade & strikes him down!
        camera: {
          eyeFrom: [1.58, 1.06, 0.92],
          eyeTo: [1.25, 1.18, 0.58],
          lookFrom: [0.32, 1.18, -0.10],
          lookTo: [0.38, 1.05, -0.22],
          fovFrom: 41,
          fovTo: 38,
          shakeAtU: 0.56,
          shakeAmp: 0.045,
        },
        vfxEvents: [
          { atU: 0.55, kind: "QIP_BURST", pos: [0.42, 0.98, -0.22], color: 0x38f2ff, count: 58 },
          { atU: 0.56, kind: "SHOCKWAVE", pos: [0.42, 0.05, -0.22], color: 0xffaa38, radius: 2.0 },
        ],
        actors: {
          siris: {
            posFrom: [0.22, 0.03, 0.52],
            posTo: [0.26, 0.03, 0.42],
            snapFloor: true,
            faceTarget: [0.48, 0.03, -0.35],
            clips: ["Cutscene_Execute_Impale", "Stab_Thrust"],
            clipMode: "progress_range",
            uRange: [0.05, 0.92],
          },
          raidriar: {
            posFrom: [0.48, 0.03, -0.35],
            posTo: [0.52, 0.03, -0.40],
            snapFloor: true,
            faceTarget: [0.26, 0.03, 0.42],
            clips: ["Cutscene_Kneel_Wounded", "Dizzy_Stun_Open"],
            clipMode: "progress_range",
            uRange: [0.15, 0.95],
          },
        },
      },
      {
        // Beat 1 (3.45s): Raidriar collapses ("To the victor go the spoils. We will meet again.") as Siris steps toward Throne Console
        camera: {
          eyeFrom: [-0.88, 1.08, 0.95],
          eyeTo: [-0.68, 1.24, 0.55],
          lookFrom: [0.38, 0.95, -0.52],
          lookTo: [0.12, 1.15, -1.15],
          fovFrom: 40,
          fovTo: 38,
        },
        actors: {
          siris: {
            posFrom: [0.20, 0.03, 0.35],
            posTo: [-0.52, 0.03, -0.82],
            snapFloor: true,
            faceTarget: [0.0, 0.03, -1.65],
            clips: ["Walk_Exploration", "idle_marshal_stand"],
            clipMode: "loop",
          },
          raidriar: {
            posFrom: [0.85, 0.03, -0.58],
            posTo: [0.96, 0.03, -0.65],
            snapFloor: true,
            faceTarget: [-0.25, 0.03, 0.25],
            clips: ["Cutscene_Impaled_Collapse", "Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.15, 0.99],
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 2 (2.80s + 1.65s hold): Siris activates Throne Console -> Giant 3D Sapphire Continent Globe w/ 8 Crimson Citadel Beacons!
        camera: {
          eyeFrom: [0.12, 1.52, 2.08],
          eyeTo: [0.16, 1.78, 2.78],
          lookFrom: [0.0, 1.68, -1.65],
          lookTo: [0.0, 1.88, -1.65],
          fovFrom: 44,
          fovTo: 46,
        },
        vfxEvents: [{ atU: 0.08, kind: "QIP_BURST", pos: [0.0, 1.45, -1.65], color: 0x40f4ff, count: 44 }],
        actors: {
          siris: {
            posFrom: [-0.68, 0.03, -0.85],
            posTo: [-0.74, 0.03, -0.68],
            snapFloor: true,
            faceTarget: [0.0, 1.85, -1.65],
            clips: ["Cutscene_Awe_Hologram", "Cutscene_Plunge_Obelisk", "skill_sovereign_wrath"],
            clipMode: "progress_range",
            uRange: [0.15, 0.95],
            weaponVisible: false,
          },
          raidriar: {
            posFrom: [1.05, 0.03, -0.68],
            posTo: [1.05, 0.03, -0.68],
            snapFloor: true,
            faceTarget: [-0.25, 0.03, 0.25],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.97, 0.99],
          },
        },
      },
    ],
  },

  // =========================================================================
  // 12. SCENE_07A_OBELISK_ACTIVATE — Siris Plunges The Infinity Blade Into Obelisk, Igniting Beam & Floor Conduits!
  // =========================================================================
  SCENE_07A_OBELISK_ACTIVATE: {
    arena: "/assets/models/arenas/node_14a_obelisk_rotunda.glb",
    lighting: "OBELISK_CYAN",
    tailHoldSec: 1.65,
    actors: [{ ...SIRIS_AEGIS, infinityGlow: true }],
    props: [
      {
        id: "dungeon_obelisk_rig",
        kind: "OBELISK_RIG_3D",
        pos: [0.0, 0.22, -1.50],
        activateAtSec: 1.55,
      },
    ],
    beats: [
      {
        // Beat 0 (2.80s): Siris approaches Obelisk, raises The Infinity Blade tip-down overhead & plunges it into the keyway!
        camera: {
          eyeFrom: [1.45, 1.34, 0.55],
          eyeTo: [1.12, 1.48, 0.05],
          lookFrom: [0.05, 1.25, -1.35],
          lookTo: [0.0, 1.38, -1.50],
          fovFrom: 44,
          fovTo: 41,
          shakeAtU: 0.56,
          shakeAmp: 0.045,
        },
        vfxEvents: [
          { atU: 0.56, kind: "QIP_BURST", pos: [0.0, 1.42, -1.50], color: 0x38f2ff, count: 68 },
          { atU: 0.57, kind: "SHOCKWAVE", pos: [0.0, 0.24, -1.50], color: 0x38f2ff, radius: 2.6 },
        ],
        actors: {
          siris: {
            posFrom: [0.0, 0.22, -0.58],
            posTo: [0.0, 0.22, -0.88],
            snapFloor: true,
            faceTarget: [0.0, 0.22, -1.50],
            clips: ["Cutscene_Plunge_Obelisk", "Stab_Thrust", "Magic_Cast_Rune"],
            clipMode: "progress_range",
            uRange: [0.0, 0.96],
            weaponHideAfterU: 0.56,
          },
        },
      },
      {
        // Beat 1 (2.20s + 1.65s hold): Towering cyan energy beam & 3 radial floor veins surge outward to unseal the Soul Cells!
        camera: {
          eyeFrom: [-0.88, 1.78, 2.25],
          eyeTo: [-0.25, 2.48, 3.65],
          lookFrom: [0.0, 1.55, -1.50],
          lookTo: [0.0, 1.85, -1.85],
          fovFrom: 46,
          fovTo: 49,
        },
        actors: {
          siris: {
            posFrom: [0.48, 0.22, -0.75],
            posTo: [0.68, 0.22, -0.25],
            snapFloor: true,
            faceTarget: [0.0, 1.65, -1.50],
            clips: ["Cutscene_Awe_Hologram", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.15, 0.92],
            weaponVisible: false,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 13. SCENE_07B_KUERO_INTRO — Kuero Shatters QIP Seal & Draws Twin Blades!
  // =========================================================================
  SCENE_07B_KUERO_INTRO: {
    arena: "/assets/models/arenas/node_15_soul_cell_kuero.glb",
    lighting: "SOUL_CELL_QIP",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "kuero",
        body: "/assets/models/characters/titan_21.glb",
        wpn: "/assets/models/equipment/wpn_05.glb",
        off: "/assets/models/equipment/wpn_45.glb",
      },
    ],
    props: [],
    beats: [
      {
        // Beat 0 (1.40s): Kuero surges from shadow shattering emerald-cyan QIP containment seal
        camera: {
          eyeFrom: [-1.05, 1.34, 2.05],
          eyeTo: [-0.72, 1.40, 1.45],
          lookFrom: [0.0, 1.38, -1.85],
          lookTo: [0.08, 1.42, -1.35],
          fovFrom: 43,
          fovTo: 40,
        },
        vfxEvents: [
          { atU: 0.35, kind: "QIP_BURST", pos: [0.08, 1.35, -1.65], color: 0x2ef2d0, count: 48 },
          { atU: 0.36, kind: "SHOCKWAVE", pos: [0.08, 0.05, -1.65], color: 0x2ef2d0, radius: 2.0 },
        ],
        actors: {
          siris: {
            posFrom: [-0.52, 0.03, 1.15],
            posTo: [-0.48, 0.03, 1.05],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.35],
            clips: ["Draw_Unsheathe", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.95],
          },
          kuero: {
            posFrom: [0.08, 0.03, -2.05],
            posTo: [0.12, 0.03, -1.35],
            snapFloor: true,
            faceTarget: [-0.48, 0.03, 1.05],
            clips: ["Cutscene_Break_Chains_Roar", "Intro_Taunt_Kuero", "Intro_Taunt"],
            clipMode: "progress_range",
            uRange: [0.0, 0.95],
          },
        },
      },
      {
        // Beat 1 (2.30s + 1.65s hold): Kuero crosses twin katanas ("Libertas... per sanguinem!")
        camera: {
          eyeFrom: [0.85, 1.36, 0.55],
          eyeTo: [0.64, 1.42, 0.25],
          lookFrom: [0.08, 1.42, -1.32],
          lookTo: [0.08, 1.46, -1.22],
          fovFrom: 43,
          fovTo: 40,
        },
        actors: {
          siris: {
            posFrom: [-0.58, 0.03, 1.32],
            posTo: [-0.62, 0.03, 1.38],
            snapFloor: true,
            faceTarget: [0.10, 0.03, -1.25],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
          kuero: {
            posFrom: [0.12, 0.03, -1.35],
            posTo: [0.10, 0.03, -1.22],
            snapFloor: true,
            faceTarget: [-0.48, 0.03, 1.05],
            clips: ["Dual_Cross_Scissor", "Intro_Taunt_Kuero", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.10, 0.95],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 14. SCENE_07C_GORTOEL_INTRO — Colossal Gortoel Snaps Glowing QIP Shackle Chains & Slams the Floor!
  // =========================================================================
  SCENE_07C_GORTOEL_INTRO: {
    arena: "/assets/models/arenas/node_16_soul_cell_gortoel.glb",
    lighting: "SOUL_CELL_QIP",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "gortoel",
        body: "/assets/models/characters/titan_25.glb",
      },
    ],
    props: [
      {
        id: "gortoel_shackle_chains",
        kind: "QIP_CHAINS_RIG",
        pos: [0.0, 2.25, -1.95],
        snapAtSec: 0.72,
      },
    ],
    beats: [
      {
        // Beat 0 (1.50s): Gortoel wrenches arms apart snapping glowing cyan QIP shackle chains!
        camera: {
          eyeFrom: [1.28, 1.08, 3.25],
          eyeTo: [1.02, 1.18, 2.75],
          lookFrom: [0.0, 2.35, -1.95],
          lookTo: [0.0, 2.40, -1.80],
          fovFrom: 49,
          fovTo: 47,
          shakeAtU: 0.50,
          shakeAmp: 0.05,
        },
        vfxEvents: [
          { atU: 0.48, kind: "QIP_BURST", pos: [-0.85, 2.35, -1.85], color: 0x38f2ff, count: 44 },
          { atU: 0.48, kind: "QIP_BURST", pos: [0.85, 2.35, -1.85], color: 0x38f2ff, count: 44 },
        ],
        actors: {
          siris: {
            posFrom: [0.68, 0.03, 1.55],
            posTo: [0.64, 0.03, 1.48],
            snapFloor: true,
            faceTarget: [0.0, 0.03, -1.85],
            clips: ["Block_Idle", "Equip_Shield_Brace"],
            clipMode: "loop",
          },
          gortoel: {
            posFrom: [0.0, 0.03, -1.95],
            posTo: [0.0, 0.03, -1.80],
            snapFloor: true,
            faceTarget: [0.64, 0.03, 1.48],
            clips: ["Cutscene_Break_Chains_Roar", "Intro_Taunt_Gortoel", "Giant_Bear_Grab"],
            clipMode: "progress_range",
            uRange: [0.0, 0.96],
          },
        },
      },
      {
        // Beat 1 (1.93s + 1.65s hold): Gortoel slams/stomps the stone floor & roars while Siris braces his Aegis shield!
        camera: {
          eyeFrom: [-0.95, 1.12, 2.65],
          eyeTo: [-0.72, 1.22, 2.25],
          lookFrom: [0.05, 2.28, -1.65],
          lookTo: [0.05, 2.32, -1.60],
          fovFrom: 48,
          fovTo: 46,
          shakeAtU: 0.42,
          shakeAmp: 0.055,
        },
        vfxEvents: [
          { atU: 0.42, kind: "SHOCKWAVE", pos: [0.0, 0.06, -1.55], color: 0xff9436, radius: 2.8 },
          { atU: 0.42, kind: "SPARK_BURST", pos: [0.0, 0.15, -1.55], color: 0xffa84c, count: 48 },
        ],
        actors: {
          siris: {
            posFrom: [0.64, 0.03, 1.48],
            posTo: [0.62, 0.03, 1.42],
            snapFloor: true,
            faceTarget: [0.0, 0.03, -1.60],
            clips: ["Equip_Shield_Brace", "Block_Idle"],
            clipMode: "progress_range",
            uRange: [0.1, 0.95],
          },
          gortoel: {
            posFrom: [0.0, 0.03, -1.80],
            posTo: [0.0, 0.03, -1.60],
            snapFloor: true,
            faceTarget: [0.62, 0.03, 1.42],
            clips: ["Giant_Foot_Stomp", "Intro_Taunt_Gortoel", "Cutscene_Break_Chains_Roar"],
            clipMode: "progress_range",
            uRange: [0.12, 0.96],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 15. SCENE_07D_EALOSEUM — Ealoseum Steps From Golden Seal Recognizing Ausar; Siris Recoils!
  // =========================================================================
  SCENE_07D_EALOSEUM: {
    arena: "/assets/models/arenas/node_17_soul_cell_ealoseum.glb",
    lighting: "SOUL_EALOSEUM_GOLD",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "ealoseum",
        body: "/assets/models/characters/titan_18.glb",
        wpn: "/assets/models/equipment/wpn_47.glb",
        shd: "/assets/models/equipment/shd_27.glb",
      },
    ],
    props: [],
    beats: [
      {
        // Beat 0 (2.55s): Ealoseum steps forward from golden obsidian seal inspecting The Infinity Blade ("He's found a way, hasn't he?")
        camera: {
          eyeFrom: [-1.08, 1.32, 2.15],
          eyeTo: [-0.78, 1.38, 1.55],
          lookFrom: [0.0, 1.72, -2.25],
          lookTo: [0.06, 1.68, -1.55],
          fovFrom: 43,
          fovTo: 40,
        },
        actors: {
          siris: {
            posFrom: [-0.46, 0.03, 1.15],
            posTo: [-0.44, 0.03, 1.12],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.55],
            clips: ["idle_marshal_stand", "Idle_Combat"],
            clipMode: "loop",
          },
          ealoseum: {
            posFrom: [0.08, 0.03, -2.35],
            posTo: [0.08, 0.03, -1.58],
            snapFloor: true,
            faceTarget: [-0.44, 0.03, 1.12],
            clips: ["Cutscene_Champion_Step_Down", "Walk_Exploration", "talk_explain"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 1 (2.71s): Reverse shot — Siris steps back startled ("Who are you? Why are you imprisoned here?")
        camera: {
          eyeFrom: [0.88, 1.42, -0.35],
          eyeTo: [0.68, 1.46, 0.05],
          lookFrom: [-0.44, 1.38, 1.12],
          lookTo: [-0.48, 1.40, 1.24],
          fovFrom: 38,
          fovTo: 36,
        },
        actors: {
          siris: {
            posFrom: [-0.44, 0.03, 1.12],
            posTo: [-0.50, 0.03, 1.26],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.58],
            clips: ["Stepback_Retreat", "talk_emphatic"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
            isSpeaking: true,
          },
          ealoseum: {
            posFrom: [0.08, 0.03, -1.58],
            posTo: [0.08, 0.03, -1.52],
            snapFloor: true,
            faceTarget: [-0.50, 0.03, 1.26],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 2 (8.28s + 1.65s hold): Ealoseum recognizes Siris as Ausar's puppet & raises his Deathless blade!
        camera: {
          eyeFrom: [-1.25, 1.52, 2.75],
          eyeTo: [-0.92, 1.62, 2.15],
          lookFrom: [0.02, 1.82, -1.45],
          lookTo: [0.05, 1.92, -1.38],
          fovFrom: 45,
          fovTo: 42,
        },
        vfxEvents: [{ atU: 0.62, kind: "QIP_BURST", pos: [0.12, 1.85, -1.38], color: 0xffc852, count: 40 }],
        actors: {
          siris: {
            posFrom: [-0.50, 0.03, 1.26],
            posTo: [-0.46, 0.03, 1.12],
            snapFloor: true,
            faceTarget: [0.08, 0.03, -1.38],
            clips: ["Draw_Unsheathe", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.1, 0.98],
          },
          ealoseum: {
            posFrom: [0.08, 0.03, -1.52],
            posTo: [0.08, 0.03, -1.38],
            snapFloor: true,
            faceTarget: [-0.46, 0.03, 1.12],
            clips: ["Intro_Taunt_Ealoseum", "skill_sovereign_wrath", "Intro_Taunt"],
            clipMode: "progress_range",
            uRange: [0.0, 0.98],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 16. SCENE_08A_ZEROMECH_INTRO — Zero Mech Powers Up in Crimson Security Lights!
  // =========================================================================
  SCENE_08A_ZEROMECH_INTRO: {
    arena: "/assets/models/arenas/node_18_rebirth_chamber.glb",
    lighting: "REBIRTH_MECH_ALERT",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "zeromech",
        body: "/assets/models/characters/titan_28.glb",
        wpn: "/assets/models/equipment/wpn_53.glb",
        shd: "/assets/models/equipment/shd_28.glb",
      },
    ],
    props: [],
    beats: [
      {
        // Beat 0 (1.50s): Crimson security lights pulse as Zero Mech boots & rotates turret chassis
        camera: {
          eyeFrom: [-1.35, 1.12, 3.05],
          eyeTo: [-0.95, 1.26, 2.45],
          lookFrom: [0.0, 2.15, -2.15],
          lookTo: [0.0, 2.18, -1.85],
          fovFrom: 48,
          fovTo: 45,
        },
        vfxEvents: [{ atU: 0.25, kind: "QIP_BURST", pos: [0.0, 2.05, -2.05], color: 0xff4236, count: 42 }],
        actors: {
          siris: {
            posFrom: [-0.66, 0.06, 1.45],
            posTo: [-0.62, 0.06, 1.38],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.85],
            clips: ["Draw_Unsheathe", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.95],
          },
          zeromech: {
            posFrom: [0.0, 0.06, -2.18],
            posTo: [0.0, 0.06, -1.85],
            snapFloor: true,
            faceTarget: [-0.62, 0.06, 1.38],
            clips: ["Cutscene_Break_Chains_Roar", "Mech_Turret_Spin", "Intro_Taunt_ZeroMech"],
            clipMode: "progress_range",
            uRange: [0.0, 0.88],
          },
        },
      },
      {
        // Beat 1 (3.63s + 1.65s hold): Zero Mech executes Hydraulic Step-Down Slam & locks target ("Systema Zero activum. Exterminare.")
        camera: {
          eyeFrom: [1.18, 1.18, 2.75],
          eyeTo: [0.88, 1.32, 2.25],
          lookFrom: [0.0, 2.12, -1.75],
          lookTo: [0.0, 2.15, -1.65],
          fovFrom: 47,
          fovTo: 45,
          shakeAtU: 0.52,
          shakeAmp: 0.05,
        },
        vfxEvents: [
          { atU: 0.52, kind: "SHOCKWAVE", pos: [0.0, 0.08, -1.55], color: 0xff4236, radius: 2.6 },
          { atU: 0.52, kind: "SPARK_BURST", pos: [0.0, 0.20, -1.55], color: 0xff6e48, count: 52 },
        ],
        actors: {
          siris: {
            posFrom: [-0.62, 0.06, 1.38],
            posTo: [-0.58, 0.06, 1.32],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.65],
            clips: ["Equip_Shield_Brace", "Idle_Combat"],
            clipMode: "loop",
          },
          zeromech: {
            posFrom: [0.0, 0.06, -1.85],
            posTo: [0.0, 0.06, -1.65],
            snapFloor: true,
            faceTarget: [-0.58, 0.06, 1.32],
            clips: ["Cutscene_Champion_Step_Down", "Combo_Finish_Heavy", "Intro_Taunt_ZeroMech"],
            clipMode: "progress_range",
            uRange: [0.05, 0.98],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 17. SCENE_08B_ARCHARIN_REVEAL — Archarin Awakens From Cryo-Stasis Pod & Reveals the Cloning Vault!
  // =========================================================================
  SCENE_08B_ARCHARIN_REVEAL: {
    arena: "/assets/models/arenas/node_18_rebirth_chamber.glb",
    lighting: "REBIRTH_CRYO",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "archarin",
        body: "/assets/models/characters/titan_08.glb",
        wpn: "/assets/models/equipment/wpn_10.glb",
        shd: "/assets/models/equipment/shd_28.glb",
      },
      {
        id: "zeromech_wreck",
        body: "/assets/models/characters/titan_28.glb",
      },
    ],
    props: [
      {
        id: "open_cryo_stasis_pod",
        kind: "CRYO_POD_3D",
        pos: [0.0, 0.06, -3.55],
      },
    ],
    beats: [
      {
        // Beat 0 (2.80s): Collapsed Zero Mech on right deck -> Archarin steps out of glowing open cryo-stasis pod!
        camera: {
          eyeFrom: [1.35, 1.36, 1.65],
          eyeTo: [0.85, 1.38, 0.95],
          lookFrom: [0.65, 1.42, -2.85],
          lookTo: [0.0, 1.42, -2.35],
          fovFrom: 44,
          fovTo: 40,
        },
        vfxEvents: [{ atU: 0.12, kind: "QIP_BURST", pos: [0.0, 1.25, -3.25], color: 0x4ae8ff, count: 38 }],
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.97, 0.99],
          },
          siris: {
            posFrom: [-0.38, 0.06, 1.25],
            posTo: [-0.35, 0.06, 1.18],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -2.4],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.0, 0.06, -3.15],
            posTo: [0.0, 0.06, -2.05],
            snapFloor: true,
            faceTarget: [-0.35, 0.06, 1.18],
            clips: ["Cutscene_Pod_Awaken", "Walk_Exploration", "idle_relaxed"],
            clipMode: "progress_range",
            uRange: [0.0, 0.85],
            weaponVisible: false,
          },
        },
      },
      {
        // Beat 1 (4.95s): Archarin inspects reborn hands & addresses Siris ("Heh - the bloodline has indeed grown strong...")
        camera: {
          eyeFrom: [-0.78, 1.36, 0.25],
          eyeTo: [-0.54, 1.42, -0.22],
          lookFrom: [0.0, 1.46, -1.95],
          lookTo: [0.0, 1.48, -1.62],
          fovFrom: 38,
          fovTo: 35,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.35, 0.06, 1.18],
            posTo: [-0.32, 0.06, 1.15],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.62],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.0, 0.06, -2.05],
            posTo: [0.0, 0.06, -1.62],
            snapFloor: true,
            faceTarget: [-0.32, 0.06, 1.15],
            clips: ["Cutscene_Pod_Awaken", "talk_explain"],
            clipMode: "progress_range",
            uRange: [0.35, 1.0],
            weaponVisible: false,
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 2 (1.85s): Siris steps back in shock ("Wha... Who are you?")
        camera: {
          eyeFrom: [0.84, 1.44, -0.45],
          eyeTo: [0.64, 1.46, -0.10],
          lookFrom: [-0.32, 1.40, 1.15],
          lookTo: [-0.38, 1.42, 1.28],
          fovFrom: 37,
          fovTo: 35,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.32, 0.06, 1.15],
            posTo: [-0.38, 0.06, 1.28],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.62],
            clips: ["Stepback_Retreat", "talk_emphatic"],
            clipMode: "progress_range",
            uRange: [0.0, 0.90],
            isSpeaking: true,
          },
          archarin: {
            posFrom: [0.0, 0.06, -1.62],
            posTo: [0.0, 0.06, -1.58],
            snapFloor: true,
            faceTarget: [-0.38, 0.06, 1.28],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
            weaponVisible: false,
          },
        },
      },
      {
        // Beat 3 (7.38s): Wide lateral tracking shot sweeping across the glowing Deathless cloning pods!
        camera: {
          eyeFrom: [-1.85, 1.72, 1.85],
          eyeTo: [1.65, 1.72, 1.85],
          lookFrom: [-0.25, 1.55, -2.45],
          lookTo: [0.15, 1.55, -2.45],
          fovFrom: 46,
          fovTo: 45,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.45, 0.06, 1.25],
            posTo: [-0.45, 0.06, 1.25],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.58],
            clips: ["talk_nod_listen", "idle_marshal_stand"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.0, 0.06, -1.58],
            posTo: [0.04, 0.06, -1.52],
            snapFloor: true,
            faceTarget: [-0.45, 0.06, 1.25],
            clips: ["talk_explain", "Cutscene_Offer_Hand"],
            clipMode: "loop",
            weaponVisible: false,
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 4 (1.70s): Tight push-in on Siris ("WHO ARE YOU!")
        camera: {
          eyeFrom: [0.68, 1.44, 0.02],
          eyeTo: [0.52, 1.46, 0.28],
          lookFrom: [-0.42, 1.42, 1.22],
          lookTo: [-0.38, 1.44, 1.15],
          fovFrom: 35,
          fovTo: 33,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.45, 0.06, 1.25],
            posTo: [-0.36, 0.06, 1.12],
            snapFloor: true,
            faceTarget: [0.04, 0.06, -1.52],
            clips: ["talk_emphatic", "Cutscene_March_Challenge"],
            clipMode: "progress_range",
            uRange: [0.15, 0.92],
            isSpeaking: true,
          },
          archarin: {
            posFrom: [0.04, 0.06, -1.52],
            posTo: [0.04, 0.06, -1.52],
            snapFloor: true,
            faceTarget: [-0.36, 0.06, 1.12],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
            weaponVisible: false,
          },
        },
      },
      {
        // Beat 5 (8.39s): Archarin draws his dark Deathless blade & confesses ("I was... chosen. Offered a choice. I chose to serve...")
        camera: {
          eyeFrom: [-0.88, 1.32, 0.85],
          eyeTo: [-0.56, 1.38, 0.18],
          lookFrom: [0.04, 1.44, -1.52],
          lookTo: [0.08, 1.48, -1.38],
          fovFrom: 39,
          fovTo: 35,
        },
        vfxEvents: [{ atU: 0.18, kind: "SPARK_BURST", pos: [0.18, 1.28, -1.38], color: 0x4ae8ff, count: 24 }],
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.36, 0.06, 1.12],
            posTo: [-0.36, 0.06, 1.12],
            snapFloor: true,
            faceTarget: [0.08, 0.06, -1.38],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.04, 0.06, -1.52],
            posTo: [0.08, 0.06, -1.38],
            snapFloor: true,
            faceTarget: [-0.36, 0.06, 1.12],
            clips: ["Equip_Weapon_Flourish", "talk_explain", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.98],
            weaponVisibleAfterU: 0.12,
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 6 (3.61s): Siris points The Infinity Blade ("The God King is dead - killed by this very blade!")
        camera: {
          eyeFrom: [0.86, 1.38, -0.35],
          eyeTo: [0.66, 1.42, 0.05],
          lookFrom: [-0.36, 1.38, 1.12],
          lookTo: [-0.28, 1.42, 0.98],
          fovFrom: 38,
          fovTo: 35,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.36, 0.06, 1.12],
            posTo: [-0.28, 0.06, 0.98],
            snapFloor: true,
            faceTarget: [0.08, 0.06, -1.38],
            clips: ["Cutscene_March_Challenge", "Equip_Weapon_Flourish"],
            clipMode: "progress_range",
            uRange: [0.22, 0.96],
            isSpeaking: true,
          },
          archarin: {
            posFrom: [0.08, 0.06, -1.38],
            posTo: [0.08, 0.06, -1.38],
            snapFloor: true,
            faceTarget: [-0.28, 0.06, 0.98],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
        },
      },
      {
        // Beat 7 (4.30s + 1.65s hold): Duelists' standoff ("Hmph. You are a fool, blind to the truth of the world around you.")
        camera: {
          eyeFrom: [-0.92, 1.36, 2.05],
          eyeTo: [-0.66, 1.34, 1.65],
          lookFrom: [-0.02, 1.40, -1.15],
          lookTo: [0.04, 1.44, -1.25],
          fovFrom: 42,
          fovTo: 39,
        },
        actors: {
          zeromech_wreck: {
            posFrom: [2.35, 0.06, -2.55],
            posTo: [2.35, 0.06, -2.55],
            snapFloor: true,
            faceTarget: [0.0, 0.06, 1.0],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
          siris: {
            posFrom: [-0.38, 0.06, 1.02],
            posTo: [-0.38, 0.06, 1.02],
            snapFloor: true,
            faceTarget: [0.12, 0.06, -1.32],
            clips: ["Idle_Combat"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.08, 0.06, -1.38],
            posTo: [0.12, 0.06, -1.30],
            snapFloor: true,
            faceTarget: [-0.38, 0.06, 1.02],
            clips: ["Intro_Taunt", "Archarin_Mirror_Fury", "Idle_Combat"],
            clipMode: "progress_range",
            uRange: [0.0, 0.95],
            isSpeaking: true,
          },
        },
      },
    ],
  },

  // =========================================================================
  // 18. SCENE_08C_EARTH_MOON_HOLOGRAM — Archarin Defeated & Siris Gazes in Awe at Planet Earth & Shattered Moon!
  // =========================================================================
  SCENE_08C_EARTH_MOON_HOLOGRAM: {
    arena: "/assets/models/arenas/node_18_rebirth_chamber.glb",
    lighting: "REBIRTH_AWAKENING",
    tailHoldSec: 1.65,
    actors: [
      { ...SIRIS_AEGIS, infinityGlow: true },
      {
        id: "archarin",
        body: "/assets/models/characters/titan_08.glb",
      },
    ],
    props: [
      {
        id: "rebirth_holo_console",
        kind: "CONSOLE_PEDESTAL",
        pos: [0.0, 0.06, -1.45],
        bladeAppearAtSec: 8.95,
      },
      {
        id: "earth_shattered_moon_hologram",
        kind: "EARTH_MOON_HOLOGRAM_3D",
        pos: [0.0, 2.02, -1.45],
        radius: 0.68,
        appearAtSec: 8.90,
      },
    ],
    beats: [
      {
        // Beat 0 (2.60s): Siris impales kneeling Archarin, awakening all glowing rings of The Infinity Blade!
        camera: {
          eyeFrom: [1.58, 1.08, 0.88],
          eyeTo: [1.24, 1.22, 0.52],
          lookFrom: [0.34, 1.18, -0.15],
          lookTo: [0.40, 1.08, -0.25],
          fovFrom: 41,
          fovTo: 38,
          shakeAtU: 0.54,
          shakeAmp: 0.042,
        },
        vfxEvents: [
          { atU: 0.54, kind: "QIP_BURST", pos: [0.42, 1.02, -0.22], color: 0x40f4ff, count: 64 },
          { atU: 0.55, kind: "SHOCKWAVE", pos: [0.42, 0.08, -0.22], color: 0x40f4ff, radius: 2.2 },
        ],
        actors: {
          siris: {
            posFrom: [0.22, 0.06, 0.52],
            posTo: [0.26, 0.06, 0.42],
            snapFloor: true,
            faceTarget: [0.48, 0.06, -0.35],
            clips: ["Cutscene_Execute_Impale", "Stab_Thrust"],
            clipMode: "progress_range",
            uRange: [0.05, 0.92],
          },
          archarin: {
            posFrom: [0.48, 0.06, -0.35],
            posTo: [0.52, 0.06, -0.40],
            snapFloor: true,
            faceTarget: [0.26, 0.06, 0.42],
            clips: ["Cutscene_Kneel_Wounded", "Dizzy_Stun_Open"],
            clipMode: "progress_range",
            uRange: [0.15, 0.95],
          },
        },
      },
      {
        // Beat 1 (4.01s): Archarin collapses ("My Master... will avenge me... He lives even now...")
        camera: {
          eyeFrom: [-0.88, 1.12, 0.92],
          eyeTo: [-0.62, 1.22, 0.52],
          lookFrom: [0.42, 0.95, -0.52],
          lookTo: [0.25, 1.08, -0.95],
          fovFrom: 40,
          fovTo: 38,
        },
        actors: {
          siris: {
            posFrom: [0.20, 0.06, 0.35],
            posTo: [-0.28, 0.06, 0.15],
            snapFloor: true,
            faceTarget: [0.98, 0.06, -0.62],
            clips: ["idle_marshal_stand"],
            clipMode: "loop",
          },
          archarin: {
            posFrom: [0.90, 0.06, -0.58],
            posTo: [0.98, 0.06, -0.62],
            snapFloor: true,
            faceTarget: [-0.28, 0.06, 0.15],
            clips: ["Cutscene_Impaled_Collapse", "Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.12, 0.99],
            isSpeaking: true,
          },
        },
      },
      {
        // Beat 2 (2.36s): Siris steps toward the central emitter ("Tell him I'll be waiting.")
        camera: {
          eyeFrom: [0.82, 1.42, -0.65],
          eyeTo: [0.62, 1.44, -0.35],
          lookFrom: [-0.32, 1.38, 0.15],
          lookTo: [-0.52, 1.40, -0.05],
          fovFrom: 38,
          fovTo: 36,
        },
        actors: {
          siris: {
            posFrom: [-0.28, 0.06, 0.15],
            posTo: [-0.62, 0.06, -0.15],
            snapFloor: true,
            faceTarget: [0.0, 0.06, -1.45],
            clips: ["Sheathe_Stow", "Walk_Exploration"],
            clipMode: "progress_range",
            uRange: [0.0, 0.92],
            isSpeaking: true,
          },
          archarin: {
            posFrom: [1.18, 0.06, -0.68],
            posTo: [1.18, 0.06, -0.68],
            snapFloor: true,
            faceTarget: [-0.45, 0.06, 0.15],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
        },
      },
      {
        // Beat 3 (2.80s + 1.65s hold): Siris gazes upward in awe at the glowing 3D Planet Earth Continents & Crescent Shattered Moon!
        camera: {
          eyeFrom: [0.18, 1.52, 2.02],
          eyeTo: [0.12, 1.72, 2.65],
          lookFrom: [0.0, 1.78, -1.45],
          lookTo: [0.12, 1.98, -1.42],
          fovFrom: 45,
          fovTo: 48,
        },
        vfxEvents: [{ atU: 0.05, kind: "QIP_BURST", pos: [0.0, 1.42, -1.45], color: 0x40f4ff, count: 48 }],
        actors: {
          siris: {
            posFrom: [-0.78, 0.06, 0.05],
            posTo: [-0.82, 0.06, 0.12],
            snapFloor: true,
            faceTarget: [0.0, 2.02, -1.45],
            clips: ["Cutscene_Awe_Hologram", "talk_explain", "idle_marshal_stand"],
            clipMode: "progress_range",
            uRange: [0.05, 0.96],
            weaponVisible: false,
          },
          archarin: {
            posFrom: [1.28, 0.06, -0.68],
            posTo: [1.28, 0.06, -0.68],
            snapFloor: true,
            faceTarget: [-0.45, 0.06, 0.15],
            clips: ["Death_Collapse"],
            clipMode: "progress_range",
            uRange: [0.98, 0.99],
          },
        },
      },
    ],
  },
};
