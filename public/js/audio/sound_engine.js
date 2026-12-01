/**
 * Infinity Blade (2010, v1.0–v1.4) — Canonical Sound Engine Module (`sound_engine.js`)
 * Re-exports `WebAudioMixer` (and `SoundEngine` alias) plus all music, ambience, material-aware
 * shield block foley (`WOOD` | `BONE` | `STEEL` | `ENERGY`), `-20 dBFS` exploration rail
 * footsteps (`STONE` | `WOOD` | `DUNGEON`), and Cycle 39 combat vocals/grunts/taunts.
 */

export {
  WebAudioMixer,
  WebAudioMixer as SoundEngine,
  IB1_MUSIC_TRACKS,
  IB1_SFX_MANIFEST,
  IB1_AMBIENCE_ZONES,
  AMBIENCE_BASE_GAIN,
  AMBIENCE_COMBAT_DUCK_GAIN,
  FOOTSTEP_BASE_GAIN,
  VOICE_DUCK_GAIN,
  VOICE_DUCK_ATTACK_SEC,
  VOICE_DUCK_RELEASE_SEC,
  SIDECHAIN_DUCK_GAIN,
  SIDECHAIN_DUCK_DB,
  SIDECHAIN_ATTACK_SEC,
  SIDECHAIN_RELEASE_SEC,
  SIDECHAIN_DUCK_CUES,
  SHIELD_FOLEY_PROFILES,
  FOOTSTEP_SURFACE_PROFILES,
  COMBAT_VOCALS_CATALOG,
  COMBAT_VOCAL_COOLDOWNS,
  COMBAT_VOCAL_EVENTS,
  CombatVocalDirector,
  HEAVY_FOLEY_CUES,
  BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES,
  TITAN_VOCAL_ARCHETYPES,
  getCombatVocalPreloadCueIds,
  resolveTitanVocalArchetype,
  resolvePlayerWeaponAudio,
  resolveTitanActionAudio,
  resolveEquipFoleyCue,
  resolveIB1MusicTrack,
  resolveIB1AmbienceZone,
} from "./webaudio_mixer.js";
