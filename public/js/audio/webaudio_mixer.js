import { deviceAssetStore } from "../engine/device_asset_store.js";
import {
ARCHETYPE_CUE_POOLS,
COMBAT_VOCALS_CATALOG,
COMBAT_VOCAL_COOLDOWNS,
COMBAT_VOCAL_EVENTS,
CombatVocalDirector,
HEAVY_FOLEY_CUES,
SIRIS_CUE_POOLS,
TITAN_VOCAL_ARCHETYPES,
getCombatVocalPreloadCueIds,
resolveAnimationVocalEvent,
resolveTitanVocalArchetype,
} from "./combat_vocals.js";
import {
BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES,
EXPRESSIVE_VOICE_PIPELINE_V45,
NEXTGEN_VOICE_PIPELINE_V44,
resolveCharacterVocalProfile,
resolvePlayerWeaponAudio,
resolveTitanActionAudio,
} from "./character_audio_profiles.js";
export {
ARCHETYPE_CUE_POOLS,
BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES,
COMBAT_VOCALS_CATALOG,
COMBAT_VOCAL_COOLDOWNS,
COMBAT_VOCAL_EVENTS,
CombatVocalDirector,
EXPRESSIVE_VOICE_PIPELINE_V45,
HEAVY_FOLEY_CUES,
NEXTGEN_VOICE_PIPELINE_V44,
SIRIS_CUE_POOLS,
TITAN_VOCAL_ARCHETYPES,
getCombatVocalPreloadCueIds,
resolveAnimationVocalEvent,
resolveCharacterVocalProfile,
resolvePlayerWeaponAudio,
resolveTitanActionAudio,
resolveTitanVocalArchetype,
};
export const IB1_MUSIC_TRACKS = Object.freeze({
track_01: { id: "track_01", title: "Father, I Will Avenge You", bpm: 72, loop: false, url: "assets/audio/music/track_01.m4a", baseHz: 73.42 },
track_02: { id: "track_02", title: "Bloodlines", bpm: 66, loop: true, url: "assets/audio/music/track_02.m4a", baseHz: 73.42 },
track_03: { id: "track_03", title: "Guardian of the Gate", bpm: 118, loop: true, url: "assets/audio/music/track_03.m4a", baseHz: 82.41 },
track_04: { id: "track_04", title: "Iron and Blood", bpm: 126, loop: true, url: "assets/audio/music/track_04.m4a", baseHz: 65.41 },
track_05: { id: "track_05", title: "Citadel", bpm: 60, loop: true, url: "assets/audio/music/track_05.m4a", baseHz: 110.0 },
track_06: { id: "track_06", title: "The Blade Master", bpm: 134, loop: true, url: "assets/audio/music/track_06.m4a", baseHz: 92.50 },
track_07: { id: "track_07", title: "Dungeon", bpm: 56, loop: true, url: "assets/audio/music/track_07.m4a", baseHz: 55.00 },
track_08: { id: "track_08", title: "The Deathless Kings", bpm: 122, loop: true, url: "assets/audio/music/track_08.m4a", baseHz: 73.42 },
track_09: { id: "track_09", title: "The Tower", bpm: 68, loop: true, url: "assets/audio/music/track_09.m4a", baseHz: 110.0 },
track_10: { id: "track_10", title: "Dark Knight", bpm: 128, loop: true, url: "assets/audio/music/track_10.m4a", baseHz: 98.00 },
track_11: { id: "track_11", title: "They'll Be Coming for You Now", bpm: 130, loop: true, url: "assets/audio/music/track_11.m4a", baseHz: 73.42 },
});
export const SIDECHAIN_DUCK_GAIN = 0.78;
export const SIDECHAIN_DUCK_DB = -2.2;
export const SIDECHAIN_ATTACK_SEC = 0.008;
export const SIDECHAIN_RELEASE_SEC = 0.140;
export const SIDECHAIN_DUCK_CUES = Object.freeze(
new Set([
"parry_perfect_ring",
"parry_break_chord",
"hit_ultra",
"shield_shatter",
])
);
export const IB1_SFX_MANIFEST = Object.freeze({
slash_whoosh: { pitchVar: 0.03, priority: 0.85, kind: "whoosh", bus: "combat", sidechainDb: 0 },
titan_whoosh_light: { pitchVar: 0.03, priority: 0.88, kind: "whoosh_light", bus: "combat", sidechainDb: 0 },
titan_whoosh_heavy: { pitchVar: 0.03, priority: 0.90, kind: "whoosh_heavy", bus: "combat", sidechainDb: 0 },
parry_clang: { pitchVar: 0.03, priority: 1.00, kind: "parry", bus: "combat", sidechainDb: 0 },
parry_perfect_ring: { pitchVar: 0.025, priority: 1.00, kind: "parry", bus: "combat", sidechainDb: -2.2 },
parry_break_chord: { pitchVar: 0.02, priority: 1.00, kind: "break_chord", bus: "combat", sidechainDb: -2.2 },
clash_lock_tick: { pitchVar: 0.03, priority: 1.00, kind: "clash", bus: "combat", sidechainDb: 0 },
shield_block_thud: { pitchVar: 0.03, priority: 0.92, kind: "block", bus: "combat", sidechainDb: 0 },
shield_shatter: { pitchVar: 0.00, priority: 1.00, kind: "shatter", bus: "combat", sidechainDb: -2.2 },
shield_raise: { pitchVar: 0.03, priority: 0.84, kind: "shield_raise", bus: "combat", sidechainDb: 0 },
shield_release: { pitchVar: 0.03, priority: 0.78, kind: "shield_release", bus: "combat", sidechainDb: 0 },
dodge_evade: { pitchVar: 0.03, priority: 0.85, kind: "dodge", bus: "combat", sidechainDb: 0 },
hit_flesh_armor: { pitchVar: 0.03, priority: 0.90, kind: "hit", bus: "combat", sidechainDb: 0 },
hit_huge: { pitchVar: 0.025, priority: 1.00, kind: "finisher_1", bus: "combat", sidechainDb: 0 },
hit_mega: { pitchVar: 0.025, priority: 1.00, kind: "finisher_2", bus: "combat", sidechainDb: 0 },
hit_ultra: { pitchVar: 0.02, priority: 1.00, kind: "finisher_3", bus: "combat", sidechainDb: -2.2 },
stab_pierce: { pitchVar: 0.03, priority: 0.98, kind: "stab", bus: "combat", sidechainDb: 0 },
super_ready: { pitchVar: 0.00, priority: 0.88, kind: "chime_high", bus: "combat", sidechainDb: 0 },
super_burst: { pitchVar: 0.00, priority: 1.00, kind: "super_burst", bus: "combat", sidechainDb: 0 },
magic_ready: { pitchVar: 0.00, priority: 0.86, kind: "chime_magic", bus: "combat", sidechainDb: 0 },
magic_canvas_hum: { pitchVar: 0.02, priority: 0.85, kind: "magic_hum", bus: "combat", sidechainDb: 0 },
magic_cast_fire: { pitchVar: 0.025, priority: 0.98, kind: "cast_fire", bus: "combat", sidechainDb: 0 },
magic_cast_ice: { pitchVar: 0.025, priority: 0.98, kind: "cast_ice", bus: "combat", sidechainDb: 0 },
magic_cast_shock: { pitchVar: 0.025, priority: 0.98, kind: "cast_shock", bus: "combat", sidechainDb: 0 },
magic_cast_poison: { pitchVar: 0.025, priority: 0.98, kind: "cast_poison", bus: "combat", sidechainDb: 0 },
magic_cast_light: { pitchVar: 0.025, priority: 0.98, kind: "cast_light", bus: "combat", sidechainDb: 0 },
magic_cast_dark: { pitchVar: 0.025, priority: 0.98, kind: "cast_dark", bus: "combat", sidechainDb: 0 },
magic_cast_heal: { pitchVar: 0.025, priority: 0.98, kind: "cast_heal", bus: "combat", sidechainDb: 0 },
magic_cast_shield: { pitchVar: 0.025, priority: 0.98, kind: "cast_shield", bus: "combat", sidechainDb: 0 },
magic_fizzle: { pitchVar: 0.00, priority: 0.75, kind: "fizzle", bus: "combat", sidechainDb: 0 },
infinity_blade_swing: { pitchVar: 0.03, priority: 0.90, kind: "ib_plasma", bus: "combat", sidechainDb: 0 },
balloon_of_war_squeak: { pitchVar: 0.03, priority: 0.88, kind: "balloon", bus: "combat", sidechainDb: 0 },
lady_finger_clack: { pitchVar: 0.03, priority: 0.88, kind: "bone_clack", bus: "combat", sidechainDb: 0 },
touch_of_death_chime: { pitchVar: 0.03, priority: 0.88, kind: "dark_whisper", bus: "combat", sidechainDb: 0 },
loot_gold: { pitchVar: 0.03, priority: 0.80, kind: "gold", bus: "world", sidechainDb: 0 },
loot_chest: { pitchVar: 0.02, priority: 0.85, kind: "chest", bus: "world", sidechainDb: 0 },
loot_potion: { pitchVar: 0.025, priority: 0.82, kind: "potion", bus: "world", sidechainDb: 0 },
ui_tap: { pitchVar: 0.025, priority: 0.82, kind: "ui_tap", bus: "ui", sidechainDb: 0 },
ui_back: { pitchVar: 0.025, priority: 0.82, kind: "ui_back", bus: "ui", sidechainDb: 0 },
ui_tab_switch: { pitchVar: 0.025, priority: 0.82, kind: "ui_tab", bus: "ui", sidechainDb: 0 },
ui_card_select: { pitchVar: 0.025, priority: 0.80, kind: "ui_card", bus: "ui", sidechainDb: 0 },
ui_modal_open: { pitchVar: 0.02, priority: 0.86, kind: "ui_modal_open", bus: "ui", sidechainDb: 0 },
ui_modal_close: { pitchVar: 0.02, priority: 0.85, kind: "ui_modal_close", bus: "ui", sidechainDb: 0 },
ui_purchase_gold: { pitchVar: 0.025, priority: 0.92, kind: "gold", bus: "ui", sidechainDb: 0 },
ui_equip: { pitchVar: 0.025, priority: 0.85, kind: "ui_equip", bus: "ui", sidechainDb: 0 },
ui_equip_weapon: { pitchVar: 0.025, priority: 0.90, kind: "ui_equip_weapon", bus: "ui", sidechainDb: 0 },
ui_equip_armor: { pitchVar: 0.025, priority: 0.89, kind: "ui_equip_armor", bus: "ui", sidechainDb: 0 },
ui_equip_shield: { pitchVar: 0.025, priority: 0.89, kind: "ui_equip_shield", bus: "ui", sidechainDb: 0 },
ui_equip_ring: { pitchVar: 0.025, priority: 0.89, kind: "ui_equip_ring", bus: "ui", sidechainDb: 0 },
ui_stat_upgrade: { pitchVar: 0.02, priority: 0.94, kind: "mastered", bus: "ui", sidechainDb: 0 },
ui_engage_duel: { pitchVar: 0.015, priority: 0.98, kind: "engage_duel", bus: "ui", sidechainDb: 0 },
ui_mastered: { pitchVar: 0.00, priority: 0.96, kind: "mastered", bus: "ui", sidechainDb: 0 },
...HEAVY_FOLEY_CUES,
...BESPOKE_WEAPON_AND_TITAN_FOLEY_CUES,
...Object.fromEntries(
Object.values(COMBAT_VOCALS_CATALOG).map((v) => [
v.id,
{
pitchVar: v.pitchVar,
priority: v.priority,
kind: v.isTaunt ? "combat_taunt" : "combat_grunt",
bus: "combat",
sidechainDb: 0,
},
])
),
});
export function resolveEquipFoleyCue(categoryOrItem = "weapon") {
const raw =
categoryOrItem && typeof categoryOrItem === "object"
? categoryOrItem.category || categoryOrItem.type || categoryOrItem.slot || ""
: categoryOrItem;
const key = String(raw || "").trim().toLowerCase();
if (key === "weapon" || key === "blade" || key === "sword") return "ui_equip_weapon";
if (key === "shield") return "ui_equip_shield";
if (key === "ring") return "ui_equip_ring";
if (key === "armor" || key === "helmet" || key === "helm") return "ui_equip_armor";
return "ui_equip";
}
export function resolveIB1MusicTrack({
screen = "EXPLORATION",
nodeId = "NODE_01",
titanId = null,
rigClass = null,
isMiniboss = false,
} = {}) {
if (screen === "TITLE" || screen === "BLOODLINE_CARD") return "track_02";
if (screen === "PROLOGUE_VOW") return "track_01";
if (screen === "CREDITS") return "track_11";
if (screen === "COMBAT" || screen === "ARENA_PVP") {
if (titanId === "titan_07" || titanId === "titan_08") return "track_11";
if (titanId === "titan_17" || nodeId === "NODE_00" || nodeId === "NODE_10") return "track_10";
if (
isMiniboss ||
rigClass === "RIG_D_GIANT" ||
rigClass === "RIG_E_MECH" ||
["titan_18", "titan_21", "titan_22", "titan_23", "titan_24", "titan_25", "titan_28"].includes(titanId)
) {
return "track_08";
}
if (rigClass === "RIG_C_DUAL" || ["titan_02", "titan_19", "titan_20"].includes(titanId) || screen === "ARENA_PVP") {
return "track_06";
}
if (nodeId === "NODE_01") return "track_03";
return "track_04";
}
if (nodeId === "NODE_10" || nodeId === "NODE_11") return "track_09";
if (nodeId && /^NODE_1[2-8]/.test(nodeId)) return "track_07";
return "track_05";
}
export const AMBIENCE_BASE_GAIN = 0.0631;
export const AMBIENCE_COMBAT_DUCK_GAIN = 0.6683;
const RR_PITCH_OFFSETS = [-0.85, 0.55, -0.30, 0.88];
export const FOOTSTEP_BASE_GAIN = 0.10;
export const VOICE_DUCK_GAIN = 0.3981;
export const VOICE_DUCK_ATTACK_SEC = 0.055;
export const VOICE_DUCK_RELEASE_SEC = 0.280;
export const SHIELD_FOLEY_PROFILES = Object.freeze({
WOOD: Object.freeze({
id: "WOOD",
primaryCue: "shield_block_thud",
secondaryCue: null,
bodyHz: 142,
formantHz: 285,
rattleFreqs: [1420, 2190],
description: "Deep oak plank thud + riveted iron-rim rattle",
}),
BONE: Object.freeze({
id: "BONE",
primaryCue: "lady_finger_clack",
secondaryCue: "shield_block_thud",
cavityFreqs: [515, 895],
crunchHz: 2450,
description: "Hollow ossified cranium/rib resonance + calcified crunch",
}),
STEEL: Object.freeze({
id: "STEEL",
primaryCue: "shield_block_thud",
secondaryCue: "parry_clang",
platePartials: [620, 1185, 1890, 2940],
description: "Forged anvil ring + metallic heater-plate transient",
}),
ENERGY: Object.freeze({
id: "ENERGY",
primaryCue: "magic_cast_shield",
secondaryCue: "shield_block_thud",
plasmaFreqs: [220.0, 330.4],
sweepStartHz: 3400,
sweepEndHz: 380,
description: "Harmonic Aegis plasma hum + electromagnetic dispersion sweep",
}),
});
export const FOOTSTEP_SURFACE_PROFILES = Object.freeze({
STONE: Object.freeze({
id: "STONE",
cueId: "footstep_stone",
lowpassHz: 2250,
heelStartHz: 148,
heelEndHz: 68,
gritBandHz: 920,
sabatonChinkFreqs: [440, 620],
echoTapsMs: [],
description: "Citadel flagstone heavy boot strike + low armored leather shift",
}),
WOOD: Object.freeze({
id: "WOOD",
cueId: "footstep_wood",
lowpassHz: 1680,
heelStartHz: 118,
heelEndHz: 56,
gritBandHz: 460,
creakStartHz: 260,
creakEndHz: 210,
echoTapsMs: [],
description: "Wet drawbridge oak-plank heavy thud + strained timber groan",
}),
DUNGEON: Object.freeze({
id: "DUNGEON",
cueId: "footstep_stone",
lowpassHz: 1850,
heelStartHz: 132,
heelEndHz: 54,
gritBandHz: 980,
sabatonChinkFreqs: [410, 580],
echoTapsMs: [
[68, 0.34],
[142, 0.16],
],
description: "Cavernous damp subterranean stone strike + vault slapback echo",
}),
});
export const IB1_AMBIENCE_ZONES = Object.freeze({
citadel_wind: {
id: "citadel_wind",
description: "Zone A/B — Exterior & Upper Citadel mountain wind",
baseGain: AMBIENCE_BASE_GAIN,
},
dungeon_braziers: {
id: "dungeon_braziers",
description: "Zone C — Subterranean crackling dungeon braziers & distant iron chains",
baseGain: AMBIENCE_BASE_GAIN,
},
astral_hall: {
id: "astral_hall",
description: "Zone D — Throne Sanctuary & Rebirth Chamber resonant astral hall drone",
baseGain: AMBIENCE_BASE_GAIN,
},
});
export function resolveIB1AmbienceZone({ zone = null, nodeId = null, trackId = null } = {}) {
if (zone && IB1_AMBIENCE_ZONES[zone]) return zone;
if (nodeId === "NODE_00" || nodeId === "NODE_11" || nodeId === "NODE_18") return "astral_hall";
if (nodeId && /^NODE_1[2-7]/.test(nodeId)) return "dungeon_braziers";
if (trackId === "track_11") return "astral_hall";
if (trackId === "track_07" || trackId === "track_08") return "dungeon_braziers";
return "citadel_wind";
}
export const CUTSCENE_MASTER_AUDIO_DIR = "assets/audio/cutscenes";
export const CUTSCENE_VIDEO_DIR = "assets/video/cutscenes";
// Phase A clock slave: the continuous scene master follows <video>.currentTime.
// |drift| <= holdSec: run at playbackSpeed. holdSec < |drift| <= maxDriftSec: trim rate in [trimMin..trimMax].
// |drift| > maxDriftSec for reanchorFrames frames (or seek / speed change): equal-power re-anchor crossfade.
export const SCENE_CLOCK_SYNC_SPEC = Object.freeze({
holdSec: 0.008,
maxDriftSec: 0.035,
trimGain: 1.65,
trimMin: 0.97,
trimMax: 1.03,
reanchorFrames: 2,
reanchorCrossfadeSec: 0.015,
pauseRampSec: 0.012,
endGuardSec: 0.02,
});
export class WebAudioMixer {
constructor(options = {}) {
this.basePath = options.basePath ?? "";
this.maxVoices = options.maxVoices ?? 24;
this.musicVolume = clamp01(options.musicVolume ?? 0.75);
this.sfxVolume = clamp01(options.sfxVolume ?? 0.90);
this.voVolume = clamp01(options.voVolume ?? 1.00);
this.ctx = null;
this.unlocked = false;
this.slowMoDucked = false;
this.inCombatMix = false;
this.voiceDuckingActive = false;
this.voiceDuckScalar = 1.0;
this.activeVoiceLineId = null;
this.lastVoiceDuckEvent = null;
this.lastSidechainDuck = null;
this.lastImpactSubBoom = null;
this._voiceDuckReleaseTimer = null;
this.currentTrackId = null;
this.currentAmbienceZone = null;
this.bufferCache = new Map();
this._loadingPromises = new Map();
this.failedUrls = new Set();
this.activeVoices = [];
this._cueRoundRobin = new Map();
this.musicState = null;
this._musicTransitionSeq = 0;
this._fadingMusicStates = new Set();
this.musicTelemetry = {
transitionsCompleted: 0,
seamlessContinuations: 0,
nodesCreated: 0,
nodesDisposed: 0,
};
this.ambienceState = null;
this._proceduralAmbBuffers = new Map();
this._foleyNoiseBuf = null;
this.zoneConvolver = null;
this.reverbSendGain = null;
this.musicMudFilter = null;
this.ambienceMudFilter = null;
this.lastShieldFoley = null;
this.lastFootstep = null;
this.lastCombatVocal = null;
this.lastWeaponAudio = null;
this.lastTitanAudio = null;
this._lastPerfectParryAtSec = -999;
this._lastFinisherCueAtSec = -999;
this._lastShieldShatterAtSec = -999;
this.combatVocalDirector = new CombatVocalDirector();
this.sceneMaster = null;
this._sceneMasterUrls = new Map();
this.sceneMasterTelemetry = {
loads: 0,
sourceBySceneId: {},
starts: 0,
pauses: 0,
trims: 0,
reanchors: 0,
lastAction: null,
lastDriftMs: 0,
maxAbsDriftMs: 0,
};
this._initContextIfBrowser();
}
_initContextIfBrowser() {
const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
if (!AudioCtx) return;
try {
this.ctx = new AudioCtx();
this.masterGain = this.ctx.createGain();
this.masterGain.gain.value = 1.0;
this.masterGain.connect(this.ctx.destination);
this.uiGain = this.ctx.createGain();
this.uiGain.gain.value = this.sfxVolume;
this.uiGain.connect(this.masterGain);
this.musicFilter = this.ctx.createBiquadFilter();
this.musicFilter.type = "lowpass";
this.musicFilter.frequency.value = 20000;
this.musicFilter.Q.value = 0.707;
this.sidechainDuckGain = this.ctx.createGain();
this.sidechainDuckGain.gain.value = 1.0;
this.musicGain = this.ctx.createGain();
this.musicGain.gain.value = this.musicVolume;
this.musicFilter.connect(this.sidechainDuckGain);
this.sidechainDuckGain.connect(this.musicGain);
this.musicGain.connect(this.masterGain);
this.sfxGain = this.ctx.createGain();
this.sfxGain.gain.value = this.sfxVolume;
this.sfxGain.connect(this.masterGain);
this.voGain = this.ctx.createGain();
this.voGain.gain.value = this.voVolume;
this.voGain.connect(this.masterGain);
this.combatVocalGain = this.ctx.createGain();
this.combatVocalGain.gain.value = this.voVolume;
this.combatVocalGain.connect(this.masterGain);
this.ambienceGain = this.ctx.createGain();
this.ambienceGain.gain.value = AMBIENCE_BASE_GAIN * (this.musicVolume > 0.01 ? 1.0 : 0.0);
this.ambienceGain.connect(this.masterGain);
this.cutsceneMasterGain = this.ctx.createGain();
this.cutsceneMasterGain.gain.value = this._computeCutsceneMasterVolume();
this.cutsceneMasterGain.connect(this.masterGain);
} catch {
this.ctx = null;
}
}
async unlockAudio() {
if (!this.ctx) {
this.unlocked = true;
return true;
}
if (this.ctx.state === "suspended" || this.ctx.state === "interrupted") {
try {
await this.ctx.resume();
if (!this._iosSilentPrimed && typeof this.ctx.createBuffer === "function") {
this._iosSilentPrimed = true;
const buf = this.ctx.createBuffer(1, 1, 22050);
const src = this.ctx.createBufferSource();
src.buffer = buf;
src.connect(this.masterGain || this.ctx.destination);
src.start(0);
}
} catch {
}
}
this.unlocked = this.ctx.state === "running";
if (this.unlocked) {
this.preloadCoreSFX();
}
return this.unlocked;
}
preloadCoreSFX() {
if (!this.ctx || this._coreFoleyPreloaded || typeof this.ctx.decodeAudioData !== "function") return [];
this._coreFoleyPreloaded = true;
const cues = [
"ui_tap",
"ui_back",
"ui_tab_switch",
"ui_card_select",
"ui_modal_open",
"ui_modal_close",
"ui_engage_duel",
"shield_raise",
"shield_release",
"parry_clang",
"parry_perfect_ring",
"slash_whoosh",
"wpn_swing_light",
"wpn_swing_heavy",
"wpn_hit_slash_light",
"wpn_hit_heavy_crush",
"dodge_evade",
"footstep_stone",
"footstep_wood",
"shield_block_steel",
"shield_block_wood",
"shield_block_thud",
"hit_flesh_armor",
];
for (const cue of cues) {
this._loadBuffer(`assets/audio/sfx/${cue}.m4a`);
}
return cues;
}
_computeBusScalars() {
const slowScalar = this.slowMoDucked ? 0.50 : 1.0;
const voScalar = this.voiceDuckingActive ? VOICE_DUCK_GAIN : 1.0;
const combatAmbScalar = this.inCombatMix ? AMBIENCE_COMBAT_DUCK_GAIN : 1.0;
const combinedDuck = slowScalar * voScalar;
const effectiveMusicGain = this.musicVolume * combinedDuck;
const effectiveAmbienceGain =
this.musicVolume > 0.01
? AMBIENCE_BASE_GAIN * (0.35 + 0.65 * this.musicVolume) * combinedDuck * combatAmbScalar
: 0.0;
return { slowScalar, voScalar, combatAmbScalar, combinedDuck, effectiveMusicGain, effectiveAmbienceGain };
}
setCombatMixState(inCombat, transitionSec = 0.16) {
this.inCombatMix = Boolean(inCombat);
const { effectiveAmbienceGain } = this._computeBusScalars();
if (this.ctx && this.ambienceGain?.gain) {
const now = this.ctx.currentTime ?? 0;
try {
this.ambienceGain.gain.cancelScheduledValues?.(now);
this.ambienceGain.gain.setTargetAtTime?.(effectiveAmbienceGain, now, Math.max(0.02, transitionSec * 0.4));
} catch {}
}
return {
inCombat: this.inCombatMix,
ambienceDuckDb: this.inCombatMix ? -3.5 : 0.0,
effectiveAmbienceGain,
};
}
triggerSidechainDuck(cueId = "parry_clang", sidechainDb = SIDECHAIN_DUCK_DB) {
const targetScalar =
sidechainDb === SIDECHAIN_DUCK_DB || !Number.isFinite(sidechainDb) || sidechainDb >= 0
? SIDECHAIN_DUCK_GAIN
: Math.max(0.25, Math.min(0.92, Math.pow(10, sidechainDb / 20)));
const now = this.ctx?.currentTime ?? 0;
if (this.ctx && this.sidechainDuckGain?.gain) {
try {
const g = this.sidechainDuckGain.gain;
g.cancelScheduledValues?.(now);
const startVal = Math.max(0.05, Math.min(1.0, Number(g.value ?? 1.0)));
g.setValueAtTime?.(startVal, now);
if (typeof g.linearRampToValueAtTime === "function") {
g.linearRampToValueAtTime(targetScalar, now + SIDECHAIN_ATTACK_SEC);
g.linearRampToValueAtTime(1.0, now + SIDECHAIN_ATTACK_SEC + SIDECHAIN_RELEASE_SEC);
} else {
g.setTargetAtTime?.(targetScalar, now, SIDECHAIN_ATTACK_SEC * 0.5);
const relTimer = setTimeout(() => {
if (this.ctx && this.sidechainDuckGain?.gain) {
this.sidechainDuckGain.gain.setTargetAtTime?.(1.0, this.ctx.currentTime ?? 0, SIDECHAIN_RELEASE_SEC * 0.35);
}
}, Math.ceil(SIDECHAIN_ATTACK_SEC * 1000) + 4);
relTimer?.unref?.();
}
} catch {}
}
const evt = {
cueId,
targetScalar: +targetScalar.toFixed(4),
gainDb: Number.isFinite(sidechainDb) && sidechainDb < 0 ? sidechainDb : SIDECHAIN_DUCK_DB,
attackSec: SIDECHAIN_ATTACK_SEC,
releaseSec: SIDECHAIN_RELEASE_SEC,
triggeredAt: now,
};
this.lastSidechainDuck = evt;
return evt;
}
setMusicVolume(vol) {
this.musicVolume = clamp01(vol);
if (this.ctx && this.musicGain) {
const { effectiveMusicGain, effectiveAmbienceGain } = this._computeBusScalars();
this.musicGain.gain.setTargetAtTime(effectiveMusicGain, this.ctx.currentTime, 0.04);
if (this.ambienceGain) {
this.ambienceGain.gain.setTargetAtTime(effectiveAmbienceGain, this.ctx.currentTime, 0.06);
}
}
this._refreshCutsceneMasterGain();
}
setVoiceVolume(vol) {
this.voVolume = clamp01(vol);
if (this.ctx) {
const now = this.ctx.currentTime ?? 0;
try {
this.voGain?.gain?.setTargetAtTime?.(this.voVolume, now, 0.03);
} catch {}
try {
this.combatVocalGain?.gain?.setTargetAtTime?.(this.voVolume, now, 0.03);
} catch {}
}
this._refreshCutsceneMasterGain();
}
_computeCutsceneMasterVolume() {
return clamp01(Math.max(this.voVolume, this.musicVolume * 0.5));
}
_refreshCutsceneMasterGain(rampSec = 0.04) {
if (!this.ctx || !this.cutsceneMasterGain?.gain) return;
try {
this.cutsceneMasterGain.gain.setTargetAtTime?.(this._computeCutsceneMasterVolume(), this.ctx.currentTime ?? 0, rampSec);
} catch {}
}
setSFXVolume(vol) {
this.sfxVolume = clamp01(vol);
if (this.ctx) {
if (this.sfxGain?.gain) {
this.sfxGain.gain.setTargetAtTime?.(this.sfxVolume, this.ctx.currentTime, 0.03);
}
if (this.uiGain?.gain) {
this.uiGain.gain.setTargetAtTime?.(this.sfxVolume, this.ctx.currentTime, 0.02);
}
}
}
setVoiceDuckingActive(isActive) {
const active = Boolean(isActive);
this.voiceDuckingActive = active;
this.voiceDuckScalar = active ? VOICE_DUCK_GAIN : 1.0;
const rampSec = active ? VOICE_DUCK_ATTACK_SEC : VOICE_DUCK_RELEASE_SEC;
const { effectiveMusicGain, effectiveAmbienceGain } = this._computeBusScalars();
if (this.ctx && this.musicGain) {
const now = this.ctx.currentTime;
try {
this.musicGain.gain.cancelScheduledValues?.(now);
this.musicGain.gain.setValueAtTime?.(this.musicGain.gain.value ?? effectiveMusicGain, now);
if (typeof this.musicGain.gain.linearRampToValueAtTime === "function") {
this.musicGain.gain.linearRampToValueAtTime(effectiveMusicGain, now + rampSec);
} else {
this.musicGain.gain.setTargetAtTime?.(effectiveMusicGain, now, rampSec * 0.35);
}
} catch {}
if (this.ambienceGain) {
try {
this.ambienceGain.gain.cancelScheduledValues?.(now);
this.ambienceGain.gain.setValueAtTime?.(this.ambienceGain.gain.value ?? effectiveAmbienceGain, now);
if (typeof this.ambienceGain.gain.linearRampToValueAtTime === "function") {
this.ambienceGain.gain.linearRampToValueAtTime(effectiveAmbienceGain, now + rampSec);
} else {
this.ambienceGain.gain.setTargetAtTime?.(effectiveAmbienceGain, now, rampSec * 0.35);
}
} catch {}
}
}
const evt = {
active,
targetGainScalar: this.voiceDuckScalar,
gainDb: active ? -8.0 : 0.0,
rampSec,
effectiveMusicGain,
effectiveAmbienceGain,
};
this.lastVoiceDuckEvent = evt;
return evt;
}
setSlowMoDucking(active, transitionSec = 0.12) {
this.slowMoDucked = Boolean(active);
if (!this.ctx || !this.musicFilter || !this.musicGain) return;
const now = this.ctx.currentTime;
const targetHz = this.slowMoDucked ? 650 : 20000;
const { effectiveMusicGain, effectiveAmbienceGain } = this._computeBusScalars();
this.musicFilter.frequency.cancelScheduledValues(now);
this.musicFilter.frequency.setTargetAtTime(targetHz, now, Math.max(0.02, transitionSec * 0.4));
this.musicGain.gain.cancelScheduledValues(now);
this.musicGain.gain.setTargetAtTime(effectiveMusicGain, now, Math.max(0.02, transitionSec * 0.4));
if (this.ambienceGain) {
this.ambienceGain.gain.cancelScheduledValues(now);
this.ambienceGain.gain.setTargetAtTime(effectiveAmbienceGain, now, Math.max(0.02, transitionSec * 0.4));
}
}
_resolveAssetUrl(relUrl) {
return this.basePath ? `${this.basePath.replace(/\/$/, "")}/${relUrl}` : relUrl;
}
async _loadBuffer(relUrl) {
const url = this._resolveAssetUrl(relUrl);
if (this.bufferCache.has(url)) return this.bufferCache.get(url);
if (this.failedUrls.has(url) || !this.ctx || typeof this.ctx.decodeAudioData !== "function") return null;
if (this._loadingPromises.has(url)) return this._loadingPromises.get(url);
const pending = (async () => {
try {
const arr = await deviceAssetStore.fetchArrayBuffer(url);
if (!arr || arr.byteLength === 0) {
this.failedUrls.add(url);
return null;
}
const buf = await this.ctx.decodeAudioData(arr.slice(0));
this.bufferCache.set(url, buf);
return buf;
} catch {
this.failedUrls.add(url);
return null;
} finally {
this._loadingPromises.delete(url);
}
})();
this._loadingPromises.set(url, pending);
return pending;
}
_disposeMusicStateImmediate(stateObj) {
if (!stateObj || stateObj._disposed) return;
stateObj._disposed = true;
if (stateObj.cleanupTimer) {
clearTimeout(stateObj.cleanupTimer);
stateObj.cleanupTimer = null;
}
this._fadingMusicStates.delete(stateObj);
for (const n of stateObj.nodes || []) {
try {
n.stop?.();
} catch {}
try {
n.disconnect?.();
} catch {}
this.musicTelemetry.nodesDisposed += 1;
}
try {
stateObj.gain?.disconnect?.();
} catch {}
}
getActiveMusicNodeCount() {
let count = 0;
if (this.musicState && !this.musicState._disposed) {
count += (this.musicState.nodes || []).length;
}
for (const st of this._fadingMusicStates) {
if (!st._disposed) count += (st.nodes || []).length;
}
return count;
}
async transitionMusicForState(stateSpec = {}) {
const screen = String(stateSpec.screen || stateSpec.phase || "EXPLORATION").toUpperCase();
const isStoreOverlay =
screen === "CHARACTER_STORE" || screen === "STORE" || screen === "INVENTORY" || screen === "STATS";
const explorationStems = new Set(["track_05", "track_07", "track_09"]);
if (screen === "COMBAT" || screen === "ARENA_PVP") {
this.setCombatMixState(true);
} else if (screen !== "VICTORY" && screen !== "DEFEAT") {
this.setCombatMixState(false);
}
if (isStoreOverlay && this.currentTrackId && explorationStems.has(this.currentTrackId)) {
this.musicTelemetry.seamlessContinuations += 1;
return { trackId: this.currentTrackId, seamless: true };
}
if ((screen === "VICTORY" || screen === "DEFEAT") && this.currentTrackId && !stateSpec.trackId) {
this.musicTelemetry.seamlessContinuations += 1;
return { trackId: this.currentTrackId, seamless: true };
}
const targetTrackId =
stateSpec.trackId ||
resolveIB1MusicTrack({
screen: isStoreOverlay ? "EXPLORATION" : screen,
nodeId: stateSpec.nodeId || "NODE_01",
titanId: stateSpec.titanId || null,
rigClass: stateSpec.rigClass || null,
isMiniboss: Boolean(stateSpec.isMiniboss),
});
if (this.currentTrackId === targetTrackId && (this.musicState || !this.ctx)) {
this.musicTelemetry.seamlessContinuations += 1;
return { trackId: targetTrackId, seamless: true };
}
const ok = await this.playMusic(targetTrackId, {
fadeSec: stateSpec.fadeSec ?? 0.65,
nodeId: stateSpec.nodeId || null,
zone: stateSpec.zone || null,
inCombat: screen === "COMBAT" || screen === "ARENA_PVP",
});
return { trackId: targetTrackId, seamless: false, ok };
}
async playMusic(trackId, { fadeSec = 0.80, nodeId = null, zone = null, inCombat = null } = {}) {
const spec = IB1_MUSIC_TRACKS[trackId];
if (!spec) return false;
const combatTracks = new Set(["track_03", "track_04", "track_06", "track_08", "track_10"]);
const resolvedCombat = inCombat !== null ? Boolean(inCombat) : combatTracks.has(trackId);
this.setCombatMixState(resolvedCombat, fadeSec);
this.setAmbienceZone(resolveIB1AmbienceZone({ zone, nodeId, trackId }), { fadeSec });
if (this.currentTrackId === trackId && ((this.musicState && !this.musicState._disposed) || !this.ctx)) {
this.musicTelemetry.seamlessContinuations += 1;
return true;
}
const seq = ++this._musicTransitionSeq;
this._retireCurrentMusicForCrossfade(fadeSec);
this.currentTrackId = trackId;
this.musicTelemetry.transitionsCompleted += 1;
if (!this.ctx) return true;
const buffer = await this._loadBuffer(spec.url);
if (seq !== this._musicTransitionSeq || this.currentTrackId !== trackId) {
return false;
}
const now = this.ctx.currentTime;
const trackGain = this.ctx.createGain();
trackGain.gain.setValueAtTime?.(0.0001, now);
trackGain.gain.linearRampToValueAtTime?.(1.0, now + Math.max(0.04, fadeSec));
trackGain.connect(this.musicFilter);
if (buffer) {
const src = this.ctx.createBufferSource();
src.buffer = buffer;
src.loop = spec.loop;
src.connect(trackGain);
src.start(now);
this.musicTelemetry.nodesCreated += 1;
const musicStateObj = { trackId, gain: trackGain, nodes: [src], _disposed: false, cleanupTimer: null };
this.musicState = musicStateObj;
if (!spec.loop) {
// One-shot stems (track_01) must not leave a dead "current" track behind, or a later
// playMusic(sameTrack) hits the seamless-continuation early return on an ended source.
src.onended = () => {
if (this.musicState !== musicStateObj) return;
this.musicState = null;
if (this.currentTrackId === trackId) this.currentTrackId = null;
this._disposeMusicStateImmediate(musicStateObj);
};
}
} else {
const osc1 = this.ctx.createOscillator();
const osc2 = this.ctx.createOscillator();
const droneFilter = this.ctx.createBiquadFilter();
osc1.type = "sawtooth";
osc2.type = "triangle";
osc1.frequency.value = spec.baseHz;
osc2.frequency.value = spec.baseHz * 1.498;
droneFilter.type = "lowpass";
droneFilter.frequency.value = spec.bpm >= 110 ? 340 : 210;
const subGain = this.ctx.createGain();
subGain.gain.value = 0.12;
osc1.connect(droneFilter);
osc2.connect(droneFilter);
droneFilter.connect(subGain);
subGain.connect(trackGain);
osc1.start(now);
osc2.start(now);
this.musicTelemetry.nodesCreated += 2;
this.musicState = { trackId, gain: trackGain, nodes: [osc1, osc2], _disposed: false, cleanupTimer: null };
}
return true;
}
_retireCurrentMusicForCrossfade(fadeSec = 0.50) {
for (const older of [...this._fadingMusicStates]) {
this._disposeMusicStateImmediate(older);
}
if (!this.musicState) return;
const prev = this.musicState;
this.musicState = null;
if (!this.ctx || fadeSec <= 0.01) {
this._disposeMusicStateImmediate(prev);
return;
}
const now = this.ctx.currentTime;
try {
prev.gain.gain.cancelScheduledValues?.(now);
prev.gain.gain.setValueAtTime?.(Math.max(0.0001, prev.gain.gain.value ?? 1.0), now);
prev.gain.gain.linearRampToValueAtTime?.(0.0001, now + Math.max(0.03, fadeSec));
} catch {}
this._fadingMusicStates.add(prev);
const timer = setTimeout(() => {
this._disposeMusicStateImmediate(prev);
}, Math.ceil(fadeSec * 1000) + 40);
timer?.unref?.();
prev.cleanupTimer = timer;
}
stopMusic(fadeSec = 0.50) {
this._musicTransitionSeq += 1;
this.currentTrackId = null;
if (fadeSec <= 0.01 || !this.ctx) {
for (const older of [...this._fadingMusicStates]) {
this._disposeMusicStateImmediate(older);
}
if (this.musicState) {
const prev = this.musicState;
this.musicState = null;
this._disposeMusicStateImmediate(prev);
}
return;
}
this._retireCurrentMusicForCrossfade(fadeSec);
}
async playSFX(cueId, opts = {}) {
let resolvedCue = cueId;
if (cueId === "slash_whoosh" || cueId === "hit_flesh_armor") {
if (opts.weaponId === "wpn_43") resolvedCue = "infinity_blade_swing";
else if (opts.weaponId === "wpn_30") resolvedCue = "balloon_of_war_squeak";
else if (opts.weaponId === "wpn_20") resolvedCue = "lady_finger_clack";
else if (opts.weaponId === "wpn_35") resolvedCue = "touch_of_death_chime";
}
const spec = IB1_SFX_MANIFEST[resolvedCue] || {
pitchVar: 0.03,
priority: 0.80,
kind: "ui_tap",
bus: String(resolvedCue).startsWith("ui_") ? "ui" : "combat",
sidechainDb: 0,
};
const bus = opts.bus || spec.bus || (String(resolvedCue).startsWith("ui_") ? "ui" : "combat");
const pan = Math.max(-0.85, Math.min(0.85, Number(opts.pan ?? 0)));
const vol = clamp01(opts.volume ?? 1.0);
const rrStep = (this._cueRoundRobin.get(resolvedCue) ?? 0) & 3;
this._cueRoundRobin.set(resolvedCue, (rrStep + 1) & 3);
const pSpan = Math.min(0.03, spec.pitchVar > 0 ? spec.pitchVar : (bus === "ui" ? 0.015 : 0.0));
const rrPitchDelta = pSpan * RR_PITCH_OFFSETS[rrStep] + pSpan * 0.12 * (Math.random() * 2 - 1);
const rate = Math.max(0.5, Math.min(2.0, (opts.pitchScale ?? 1.0) * (1.0 + rrPitchDelta)));
const sidechainDb = Number(spec.sidechainDb ?? (SIDECHAIN_DUCK_CUES.has(resolvedCue) ? SIDECHAIN_DUCK_DB : 0));
if (sidechainDb < 0 || SIDECHAIN_DUCK_CUES.has(resolvedCue)) {
this.triggerSidechainDuck(resolvedCue, sidechainDb < 0 ? sidechainDb : SIDECHAIN_DUCK_DB);
}
const nowWallSec = performance.now() * 0.001;
if (resolvedCue === "parry_perfect_ring") this._lastPerfectParryAtSec = nowWallSec;
else if (resolvedCue === "hit_huge" || resolvedCue === "hit_mega" || resolvedCue === "hit_ultra") {
this._lastFinisherCueAtSec = nowWallSec;
} else if (resolvedCue === "shield_shatter") {
this._lastShieldShatterAtSec = nowWallSec;
} else if (resolvedCue === "dodge_evade" && this.inCombatMix && !opts.suppressAutoVocal) {
this.playCombatVocal(COMBAT_VOCAL_EVENTS.SIRIS_DODGE);
}
if (!this.ctx) {
return { cueId: resolvedCue, bus, pan, rate, rrStep, synthesized: true };
}
this._pruneVoices();
const relUrl = `assets/audio/sfx/${resolvedCue}.m4a`;
const buf = await this._loadBuffer(relUrl);
const targetBus = bus === "ui" ? (this.uiGain || this.sfxGain) : this.sfxGain;
const outNode = this._makePanAndGain(pan, vol, targetBus);
if (buf) {
const src = this.ctx.createBufferSource();
src.buffer = buf;
src.playbackRate.value = rate;
src.connect(outNode.entry);
src.start(this.ctx.currentTime);
this._trackVoice(src, spec.priority, this.ctx.currentTime + buf.duration / rate);
return { cueId: resolvedCue, bus, pan, rate, rrStep, synthesized: false };
}
this._synthesizeSFX(spec.kind, outNode.entry, rate);
return { cueId: resolvedCue, bus, pan, rate, rrStep, synthesized: true };
}
async playWeaponSwing(weaponItem, opts = {}) {
const profile = resolvePlayerWeaponAudio(weaponItem);
const res = await this.playSFX(profile.swingCue, {
...opts,
weaponId: profile.weaponId || opts.weaponId,
});
this.lastWeaponAudio = { action: "swing", ...profile, cuePlayed: res.cueId };
return { ...res, profile };
}
async playWeaponHit(weaponItem, opts = {}) {
const profile = resolvePlayerWeaponAudio(weaponItem);
const primaryCue = opts.finisherCue || profile.hitCue;
const res = await this.playSFX(primaryCue, {
...opts,
weaponId: profile.weaponId || opts.weaponId,
});
if (profile.elementalCue && !opts.suppressElemental) {
this.playSFX(profile.elementalCue, {
pan: opts.pan ?? 0,
volume: clamp01((opts.volume ?? 1.0) * 0.78),
});
}
this.lastWeaponAudio = { action: "hit", ...profile, cuePlayed: res.cueId };
return { ...res, profile };
}
async playTitanSwing(titanSpec, opts = {}) {
const profile = resolveTitanActionAudio(titanSpec, { isHeavy: Boolean(opts.isHeavy) });
const res = await this.playSFX(profile.swingCue, {
...opts,
pan: opts.pan ?? 0.12,
});
this.lastTitanAudio = { action: "swing", ...profile, cuePlayed: res.cueId };
return { ...res, profile };
}
async playTitanHitPlayer(titanSpec, opts = {}) {
const profile = resolveTitanActionAudio(titanSpec, { isHeavy: Boolean(opts.isHeavy) });
const res = await this.playSFX(profile.hitPlayerCue, {
...opts,
pan: opts.pan ?? -0.08,
});
this.lastTitanAudio = { action: "hitPlayer", ...profile, cuePlayed: res.cueId };
return { ...res, profile };
}
async playMaterialShieldBlock(materialClass = "STEEL", isHeavy = false, opts = {}) {
const rawKey = String(materialClass || "STEEL").trim().toUpperCase();
const resolvedMat = SHIELD_FOLEY_PROFILES[rawKey] ? rawKey : "STEEL";
const profile = SHIELD_FOLEY_PROFILES[resolvedMat];
const heavy = Boolean(isHeavy);
const pan = Math.max(-0.85, Math.min(0.85, Number(opts.pan ?? 0)));
const baseVol = clamp01((opts.volume ?? 1.0) * (heavy ? 1.0 : 0.86));
const heavyPitch = heavy ? 0.86 : 1.0;
const layers = [profile.primaryCue];
if (profile.secondaryCue) layers.push(profile.secondaryCue);
const samplePromise = this.playSFX(profile.primaryCue, {
pan,
volume: baseVol * (resolvedMat === "ENERGY" ? 0.72 : 0.88),
pitchScale: (resolvedMat === "BONE" ? 0.86 : resolvedMat === "ENERGY" ? 1.18 : 0.96) * heavyPitch,
});
if (profile.secondaryCue) {
this.playSFX(profile.secondaryCue, {
pan,
volume: baseVol * (heavy ? 0.58 : 0.42),
pitchScale: (resolvedMat === "STEEL" ? 0.88 : 1.06) * heavyPitch,
});
}
const extraHeavyCue =
resolvedMat === "STEEL" ? "shield_block_steel" : resolvedMat === "WOOD" ? "shield_block_wood" : null;
if (extraHeavyCue && this.ctx && this.sfxGain && typeof this.ctx.decodeAudioData === "function") {
this._loadBuffer(`assets/audio/sfx/${extraHeavyCue}.m4a`).then((extraBuf) => {
if (!extraBuf || !this.ctx) return;
this._pruneVoices();
const outExtra = this._makePanAndGain(pan, baseVol * (heavy ? 0.88 : 0.74), this.sfxGain);
const src = this.ctx.createBufferSource();
const extraRate = Math.max(0.65, Math.min(1.35, (heavy ? 0.92 : 1.0) * (0.97 + Math.random() * 0.06)));
src.buffer = extraBuf;
src.playbackRate.value = extraRate;
src.connect(outExtra.entry);
src.start(this.ctx.currentTime);
this._trackVoice(src, 0.94, this.ctx.currentTime + extraBuf.duration / extraRate);
});
}
const primaryRes = await samplePromise;
if (primaryRes?.synthesized === true && this.ctx && this.sfxGain) {
this._synthesizeMaterialShieldLayer(resolvedMat, heavy, pan, baseVol);
}
const summary = {
materialClass: resolvedMat,
isHeavy: heavy,
primaryCue: profile.primaryCue,
secondaryCue: profile.secondaryCue,
layers,
pan,
volume: baseVol,
synthesized: Boolean(primaryRes?.synthesized),
};
this.lastShieldFoley = summary;
return summary;
}
async playShieldImpact(materialClass = "STEEL", isHeavy = false, opts = {}) {
return this.playMaterialShieldBlock(materialClass, isHeavy, opts);
}
playExplorationFootstep(surfaceType = "STONE", stepIndex = 0, opts = {}) {
const rawSurf = String(surfaceType || "STONE").trim().toUpperCase();
const resolvedSurface = FOOTSTEP_SURFACE_PROFILES[rawSurf] ? rawSurf : "STONE";
const profile = FOOTSTEP_SURFACE_PROFILES[resolvedSurface];
const idx = Math.max(0, Math.trunc(Number(stepIndex) || 0));
const isRightFoot = idx % 2 === 1;
const pan = Math.max(-0.85, Math.min(0.85, Number(opts.pan ?? (isRightFoot ? 0.14 : -0.14))));
const pitchScale = Math.max(0.7, Math.min(1.4, (isRightFoot ? 0.97 : 1.03) * Number(opts.pitchScale ?? 1.0)));
const gainLinear = FOOTSTEP_BASE_GAIN * clamp01(opts.volume ?? 1.0);
let synthesized = true;
if (this.ctx && this.sfxGain) {
const footCueId = profile.cueId || (resolvedSurface === "WOOD" ? "footstep_wood" : "footstep_stone");
const relUrl = `assets/audio/sfx/${footCueId}.m4a`;
const fullUrl = this._resolveAssetUrl(relUrl);
const cachedBuf = this.bufferCache.get(fullUrl) || null;
if (cachedBuf) {
synthesized = false;
this._pruneVoices();
const now = this.ctx.currentTime;
const out = this._makePanAndGain(pan, gainLinear * 1.45, this.sfxGain);
const spawnStepBuf = (t0, ampScale, rateScale = 1.0) => {
const src = this.ctx.createBufferSource();
const tapGain = this.ctx.createGain();
const r = Math.max(0.65, Math.min(1.45, pitchScale * rateScale));
src.buffer = cachedBuf;
src.playbackRate.value = r;
tapGain.gain.value = ampScale;
src.connect(tapGain);
tapGain.connect(out.entry);
src.start(t0);
this._trackVoice(src, 0.72, t0 + cachedBuf.duration / r);
};
spawnStepBuf(now, 1.0, 1.0);
for (const [delayMs, echoAmp] of profile.echoTapsMs || []) {
spawnStepBuf(now + delayMs / 1000.0, echoAmp, 0.94);
}
} else {
if (typeof this.ctx.decodeAudioData === "function" && !this.failedUrls.has(fullUrl)) {
this._loadBuffer(relUrl);
}
this._synthesizeExplorationFootstep(resolvedSurface, profile, pan, pitchScale, gainLinear);
}
}
const summary = {
surfaceType: resolvedSurface,
stepIndex: idx,
foot: isRightFoot ? "R" : "L",
pan,
pitchScale,
gainLinear,
gainDbfs: 20 * Math.log10(Math.max(gainLinear, 1e-6)),
synthesized,
};
this.lastFootstep = summary;
return summary;
}
resetCombatVocals() {
this.combatVocalDirector?.reset?.();
this.lastCombatVocal = null;
this._lastPerfectParryAtSec = -999;
this._lastFinisherCueAtSec = -999;
this._lastShieldShatterAtSec = -999;
}
preloadCombatVocals(titanSpec = {}) {
if (!this.ctx || typeof this.ctx.decodeAudioData !== "function") return [];
const cueIds = getCombatVocalPreloadCueIds(titanSpec);
for (const id of cueIds) {
this._loadBuffer(`assets/audio/sfx/${id}.m4a`);
}
return cueIds;
}
async playAnimationVocal(clipName, opts = {}) {
const evt = resolveAnimationVocalEvent(clipName, { isPlayer: opts.isPlayer !== false });
if (!evt) return { played: false, skipped: true, reason: "no_vocal_for_clip", clipName };
return this.playCombatVocal(evt, opts);
}
async playCombatVocal(eventType, opts = {}) {
let resolvedEvent = String(eventType || "").trim().toUpperCase();
const nowRefSec = Number.isFinite(opts.nowSec) ? Number(opts.nowSec) : performance.now() * 0.001;
if (!Number.isFinite(opts.nowSec)) {
if (resolvedEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK) {
if (nowRefSec - this._lastPerfectParryAtSec <= 0.45) resolvedEvent = COMBAT_VOCAL_EVENTS.SIRIS_RIPOSTE;
else if (nowRefSec - this._lastFinisherCueAtSec <= 0.30) resolvedEvent = COMBAT_VOCAL_EVENTS.SIRIS_FINISHER;
} else if (resolvedEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT && nowRefSec - this._lastShieldShatterAtSec <= 0.35) {
resolvedEvent = COMBAT_VOCAL_EVENTS.SIRIS_STAGGER;
}
}
const decision = this.combatVocalDirector.selectCue(resolvedEvent, {
...opts,
voiceLineActive: Boolean(this.activeVoiceLineId),
});
if (decision.skipped) {
const skippedSummary = { played: false, ...decision };
this.lastCombatVocal = skippedSummary;
return skippedSummary;
}
const { cueId, spec, pan, pitchScale, volume, isTaunt } = decision;
const clampedPitchVar = Math.min(0.035, Math.max(0, Number(spec?.pitchVar ?? 0.03)));
const jitter = 1.0 + (Math.random() * 2 - 1) * clampedPitchVar;
const rate = Math.max(0.92, Math.min(1.08, Number(pitchScale || 1.0) * jitter));
const effVol = clamp01(volume ?? 0.92);
if (!this.ctx) {
const headlessSummary = { played: false, synthesized: true, rate, ...decision };
this.lastCombatVocal = headlessSummary;
return headlessSummary;
}
this._pruneVoices();
const buf = await this._loadBuffer(`assets/audio/sfx/${cueId}.m4a`);
if (!buf || !this.ctx) {
const missingSummary = { played: false, synthesized: true, rate, ...decision };
this.lastCombatVocal = missingSummary;
return missingSummary;
}
const now = this.ctx.currentTime;
const destBus = this.combatVocalGain || this.voGain || this.sfxGain;
const outNode = this._makePanAndGain(
Math.max(-0.85, Math.min(0.85, Number(pan ?? 0))),
effVol,
destBus
);
const src = this.ctx.createBufferSource();
src.buffer = buf;
src.playbackRate.value = rate;
src.connect(outNode.entry);
if (isTaunt && this.musicGain && !this.voiceDuckingActive && !this.slowMoDucked) {
const { effectiveMusicGain } = this._computeBusScalars();
const dipDur = Math.min(3.0, buf.duration / rate);
try {
this.musicGain.gain.setTargetAtTime?.(effectiveMusicGain * 0.83, now, 0.045);
const restoreTimer = setTimeout(() => {
if (this.ctx && this.musicGain && !this.voiceDuckingActive) {
const cur = this._computeBusScalars();
this.musicGain.gain.setTargetAtTime?.(cur.effectiveMusicGain, this.ctx.currentTime, 0.09);
}
}, Math.max(120, Math.round(dipDur * 1000)));
restoreTimer?.unref?.();
} catch {}
}
src.start(now);
const durSec = buf.duration / rate;
if (isTaunt) {
this.combatVocalDirector.activeTauntUntilTime =
(Number.isFinite(opts.nowSec) ? Number(opts.nowSec) : performance.now() * 0.001) + durSec;
}
this._trackVoice(src, spec?.priority ?? 0.92, now + durSec);
const playedSummary = {
played: true,
synthesized: false,
rate,
durationSec: +durSec.toFixed(3),
...decision,
};
this.lastCombatVocal = playedSummary;
return playedSummary;
}
playImpactSubBoom(tier = "ULTRA", opts = {}) {
const normTier = String(tier || "ULTRA").trim().toUpperCase();
const isRiposte = normTier.includes("RIPOSTE");
const isUltra = normTier.includes("ULTRA") || normTier === "3";
const startHz = isRiposte ? 76 : isUltra ? 68 : 74;
const endHz = isRiposte ? 36 : isUltra ? 31 : 38;
const durationSec = isRiposte ? 0.28 : isUltra ? 0.38 : 0.24;
const peakGain = (isRiposte ? 0.34 : isUltra ? 0.42 : 0.28) * clamp01(opts.volume ?? 1.0);
if (this.ctx && this.sfxGain) {
try {
const now = this.ctx.currentTime;
const subOsc = this.ctx.createOscillator();
const punchOsc = this.ctx.createOscillator();
const lpf = this.ctx.createBiquadFilter();
const env = this.ctx.createGain();
subOsc.type = "sine";
subOsc.frequency.setValueAtTime(startHz, now);
subOsc.frequency.exponentialRampToValueAtTime(endHz, now + durationSec);
punchOsc.type = "triangle";
punchOsc.frequency.setValueAtTime(startHz * 1.5, now);
punchOsc.frequency.exponentialRampToValueAtTime(endHz * 1.25, now + durationSec * 0.7);
lpf.type = "lowpass";
lpf.frequency.value = 145;
lpf.Q.value = 0.9;
env.gain.setValueAtTime(0.0001, now);
env.gain.linearRampToValueAtTime(peakGain, now + 0.012);
env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
subOsc.connect(lpf);
punchOsc.connect(lpf);
lpf.connect(env);
env.connect(this.sfxGain);
subOsc.start(now);
punchOsc.start(now);
subOsc.stop(now + durationSec + 0.02);
punchOsc.stop(now + durationSec + 0.02);
} catch {}
}
const summary = { tier: normTier, startHz, endHz, durationSec, peakGain };
this.lastImpactSubBoom = summary;
return summary;
}
async playVoiceLine(lineId, { durationHintSec = 1.8, pitchScale = 1.0, onEnded = null } = {}) {
if (this._voiceDuckReleaseTimer) {
clearTimeout(this._voiceDuckReleaseTimer);
this._voiceDuckReleaseTimer = null;
}
if (this._activeVoiceSrc) {
try {
this._activeVoiceSrc.onended = null;
this._activeVoiceSrc.stop();
this._activeVoiceSrc.disconnect();
} catch {}
this._activeVoiceSrc = null;
}
this.activeVoiceLineId = lineId || null;
this.setVoiceDuckingActive(true);
const scheduleFallbackRelease = (sec) => {
if (this._voiceDuckReleaseTimer) clearTimeout(this._voiceDuckReleaseTimer);
const ms = Math.max(25, Math.round(Number(sec || 1.8) * 1000));
const timer = setTimeout(() => {
this._voiceDuckReleaseTimer = null;
if (this.activeVoiceLineId === lineId) {
this.activeVoiceLineId = null;
this.setVoiceDuckingActive(false);
}
if (onEnded) onEnded();
}, ms);
timer?.unref?.();
this._voiceDuckReleaseTimer = timer;
};
if (!this.ctx) {
scheduleFallbackRelease(durationHintSec);
return true;
}
const buf = await this._loadBuffer(`assets/audio/vo/${lineId}.m4a`);
if (this.activeVoiceLineId !== lineId) return false;
const now = this.ctx.currentTime;
if (buf) {
const src = this.ctx.createBufferSource();
src.buffer = buf;
src.playbackRate.value = Math.max(0.965, Math.min(1.035, Number(pitchScale || 1.0)));
src.connect(this.voGain);
this._activeVoiceSrc = src;
src.onended = () => {
if (this._activeVoiceSrc === src) {
this._activeVoiceSrc = null;
}
if (this.activeVoiceLineId === lineId) {
this.activeVoiceLineId = null;
this.setVoiceDuckingActive(false);
}
if (onEnded) onEnded();
};
src.start(now);
return true;
}
const osc = this.ctx.createOscillator();
const f1 = this.ctx.createBiquadFilter();
const env = this.ctx.createGain();
osc.type = "sawtooth";
osc.frequency.setValueAtTime(118 * pitchScale, now);
osc.frequency.linearRampToValueAtTime(96 * pitchScale, now + Math.min(1.2, durationHintSec));
f1.type = "bandpass";
f1.frequency.value = 620;
f1.Q.value = 4.5;
env.gain.setValueAtTime(0.001, now);
env.gain.linearRampToValueAtTime(0.16, now + 0.06);
env.gain.exponentialRampToValueAtTime(0.001, now + Math.min(1.2, durationHintSec));
osc.connect(f1);
f1.connect(env);
env.connect(this.voGain);
osc.start(now);
osc.stop(now + Math.min(1.25, durationHintSec + 0.05));
scheduleFallbackRelease(durationHintSec);
return false;
}
stopVoiceLine() {
if (this._voiceDuckReleaseTimer) {
clearTimeout(this._voiceDuckReleaseTimer);
this._voiceDuckReleaseTimer = null;
}
this.activeVoiceLineId = null;
if (this._activeVoiceSrc) {
try {
this._activeVoiceSrc.onended = null;
this._activeVoiceSrc.stop();
this._activeVoiceSrc.disconnect();
} catch {}
this._activeVoiceSrc = null;
}
if (this.voiceDuckingActive) {
this.setVoiceDuckingActive(false);
}
}
resolveSceneMasterUrls(sceneId) {
const id = String(sceneId || "").trim();
return {
primary: `${CUTSCENE_MASTER_AUDIO_DIR}/${id}.m4a`,
fallback: `${CUTSCENE_VIDEO_DIR}/${id}.mp4`,
};
}
getSceneMasterBuffer(sceneId) {
const url = this._sceneMasterUrls.get(String(sceneId || "").trim());
return url ? this.bufferCache.get(url) || null : null;
}
async loadSceneMasterBuffer(sceneId) {
const id = String(sceneId || "").trim();
if (!id || !this.ctx || typeof this.ctx.decodeAudioData !== "function") return null;
const cached = this.getSceneMasterBuffer(id);
if (cached) return cached;
const { primary, fallback } = this.resolveSceneMasterUrls(id);
let relUrl = primary;
let source = "m4a";
let buf = await this._loadBuffer(primary);
if (!buf) {
// Until Slice A1 stages assets/audio/cutscenes/*.m4a, decode the mixed AAC track of the cinema .mp4 itself.
relUrl = fallback;
source = "mp4";
buf = await this._loadBuffer(fallback);
}
if (!buf) {
this.sceneMasterTelemetry.sourceBySceneId[id] = "missing";
return null;
}
const resolvedUrl = this._resolveAssetUrl(relUrl);
this._sceneMasterUrls.set(id, resolvedUrl);
if (!this.bufferCache.has(resolvedUrl)) {
this.bufferCache.set(resolvedUrl, buf);
}
this.sceneMasterTelemetry.loads += 1;
this.sceneMasterTelemetry.sourceBySceneId[id] = source;
return buf;
}
prewarmSceneMaster(sceneId) {
return this.loadSceneMasterBuffer(sceneId).catch(() => null);
}
prewarmMusicTrack(trackId) {
const spec = IB1_MUSIC_TRACKS[trackId];
if (!spec || !this.ctx) return Promise.resolve(null);
return this._loadBuffer(spec.url).catch(() => null);
}
armSceneMaster(sceneId, { headFadeSec = SCENE_CLOCK_SYNC_SPEC.pauseRampSec } = {}) {
const id = String(sceneId || "").trim();
if (!this.ctx || !id) return false;
const buffer = this.getSceneMasterBuffer(id);
if (!buffer) return false;
const prev = this.sceneMaster;
if (prev?.voice) this._retireSceneMasterVoice(prev.voice, SCENE_CLOCK_SYNC_SPEC.reanchorCrossfadeSec, true);
this.sceneMaster = {
sceneId: id,
buffer,
voice: null,
anchorCtxSec: this.ctx.currentTime ?? 0,
anchorBufSec: 0,
rate: 1,
baseSpeed: 1,
headFadeSec: Math.max(SCENE_CLOCK_SYNC_SPEC.pauseRampSec, Number(headFadeSec) || 0),
everStarted: false,
overDriftFrames: 0,
};
return true;
}
startSceneMaster(sceneId, { offsetSec = 0, playbackRate = 1, fadeInSec = null } = {}) {
const id = String(sceneId || "").trim();
if (!this.ctx) return false;
if (this.sceneMaster?.sceneId !== id && !this.armSceneMaster(id)) return false;
const sm = this.sceneMaster;
if (!sm) return false;
if (sm.voice) this._retireSceneMasterVoice(sm.voice, SCENE_CLOCK_SYNC_SPEC.reanchorCrossfadeSec, true);
const fade = fadeInSec ?? (sm.everStarted ? SCENE_CLOCK_SYNC_SPEC.pauseRampSec : sm.headFadeSec);
this._startSceneMasterVoice(sm, offsetSec, playbackRate, fade, false);
this._recordSceneSync("STARTED", 0);
return true;
}
getSceneMasterPositionSec(nowCtxSec = this.ctx?.currentTime ?? 0) {
const sm = this.sceneMaster;
if (!sm || !sm.voice) return null;
return sm.anchorBufSec + (nowCtxSec - sm.anchorCtxSec) * sm.rate;
}
isSceneMasterPlaying(sceneId = null) {
const sm = this.sceneMaster;
return Boolean(sm && sm.voice && (!sceneId || sm.sceneId === sceneId));
}
syncSceneMasterToVideo(videoTimeSec, { sceneId = null, playbackSpeed = 1, isPlaying = true, forceReanchor = false } = {}) {
const sm = this.sceneMaster;
if (!this.ctx || !sm || (sceneId && sm.sceneId !== sceneId)) return { action: "NO_MASTER", driftMs: null, rate: null };
const spec = SCENE_CLOCK_SYNC_SPEC;
const now = this.ctx.currentTime ?? 0;
const speed = Math.max(0.25, Math.min(4, Number(playbackSpeed) || 1));
const vt = Math.max(0, Number(videoTimeSec) || 0);
if (!isPlaying) {
if (sm.voice) {
this._retireSceneMasterVoice(sm.voice, spec.pauseRampSec, false);
sm.voice = null;
sm.overDriftFrames = 0;
this.sceneMasterTelemetry.pauses += 1;
return this._recordSceneSync("PAUSED", null);
}
return this._recordSceneSync("IDLE", null);
}
if (vt >= sm.buffer.duration - spec.endGuardSec) {
return this._recordSceneSync("END", null);
}
if (!sm.voice) {
const resumed = sm.everStarted;
this._startSceneMasterVoice(sm, vt, speed, resumed ? spec.pauseRampSec : sm.headFadeSec, false);
return this._recordSceneSync(resumed ? "RESUMED" : "STARTED", 0);
}
const pos = sm.anchorBufSec + (now - sm.anchorCtxSec) * sm.rate;
const drift = pos - vt;
const absDrift = Math.abs(drift);
const speedChanged = Math.abs(sm.baseSpeed - speed) > 1e-6;
sm.overDriftFrames = absDrift > spec.maxDriftSec ? sm.overDriftFrames + 1 : 0;
if (forceReanchor || speedChanged || sm.overDriftFrames >= spec.reanchorFrames) {
const old = sm.voice;
this._retireSceneMasterVoice(old, spec.reanchorCrossfadeSec, true);
this._startSceneMasterVoice(sm, vt, speed, spec.reanchorCrossfadeSec, true);
sm.overDriftFrames = 0;
this.sceneMasterTelemetry.reanchors += 1;
return this._recordSceneSync("REANCHORED", drift);
}
if (absDrift > spec.holdSec && absDrift <= spec.maxDriftSec) {
const trim = Math.max(spec.trimMin, Math.min(spec.trimMax, 1 - spec.trimGain * drift));
this._setSceneMasterRate(sm, speed * trim, pos, now);
this.sceneMasterTelemetry.trims += 1;
return this._recordSceneSync("TRIM", drift);
}
if (absDrift <= spec.holdSec && Math.abs(sm.rate - speed) > 1e-6) {
this._setSceneMasterRate(sm, speed, pos, now);
}
return this._recordSceneSync(absDrift > spec.maxDriftSec ? "DRIFT_PENDING" : "HOLD", drift);
}
stopSceneMaster(fadeOutSec = 0.28, { release = false } = {}) {
const sm = this.sceneMaster;
if (!sm) return false;
this.sceneMaster = null;
if (sm.voice && this.ctx) {
this._retireSceneMasterVoice(sm.voice, Math.max(0.005, Number(fadeOutSec) || 0), true);
}
if (release) {
const url = this._sceneMasterUrls.get(sm.sceneId);
if (url) this.bufferCache.delete(url);
this._sceneMasterUrls.delete(sm.sceneId);
}
if (!this.activeVoiceLineId && this.voiceDuckingActive) {
this.setVoiceDuckingActive(false);
}
this._recordSceneSync("STOPPED", null);
return true;
}
_startSceneMasterVoice(sm, offsetSec, playbackSpeed, fadeInSec, equalPower = false) {
const now = this.ctx.currentTime ?? 0;
const rate = Math.max(0.25, Math.min(4, Number(playbackSpeed) || 1));
const maxOffset = Math.max(0, sm.buffer.duration - SCENE_CLOCK_SYNC_SPEC.endGuardSec);
const offset = Math.max(0, Math.min(maxOffset, Number(offsetSec) || 0));
const src = this.ctx.createBufferSource();
src.buffer = sm.buffer;
if (src.playbackRate && "value" in src.playbackRate) src.playbackRate.value = rate;
const gain = this.ctx.createGain();
src.connect(gain);
gain.connect(this.cutsceneMasterGain || this.masterGain || this.ctx.destination);
this._rampGainParam(gain.gain, 0, 1, now, Math.max(0.001, Number(fadeInSec) || 0.001), equalPower);
src.start(now, offset);
sm.voice = { src, gain, startedCtxSec: now, offsetSec: offset };
sm.anchorCtxSec = now;
sm.anchorBufSec = offset;
sm.rate = rate;
sm.baseSpeed = rate;
sm.everStarted = true;
this.sceneMasterTelemetry.starts += 1;
if (!this.voiceDuckingActive) this.setVoiceDuckingActive(true);
return sm.voice;
}
_retireSceneMasterVoice(voice, fadeSec, equalPower = false) {
if (!voice || !this.ctx) return;
const now = this.ctx.currentTime ?? 0;
const dur = Math.max(0.001, Number(fadeSec) || 0.001);
this._rampGainParam(voice.gain?.gain, 1, 0, now, dur, equalPower);
try {
voice.src.stop(now + dur + 0.005);
} catch {}
const timer = setTimeout(() => {
try {
voice.src.disconnect?.();
} catch {}
try {
voice.gain?.disconnect?.();
} catch {}
}, Math.ceil((dur + 0.05) * 1000));
timer?.unref?.();
}
_setSceneMasterRate(sm, rate, posSec, nowCtxSec) {
sm.anchorBufSec = posSec;
sm.anchorCtxSec = nowCtxSec;
sm.rate = rate;
const pr = sm.voice?.src?.playbackRate;
if (!pr) return;
try {
if (typeof pr.setValueAtTime === "function") {
pr.cancelScheduledValues?.(nowCtxSec);
pr.setValueAtTime(rate, nowCtxSec);
} else {
pr.value = rate;
}
} catch {}
}
_rampGainParam(param, fromVal, toVal, startSec, durSec, equalPower = false) {
if (!param) return;
const dur = Math.max(0.001, Number(durSec) || 0.001);
try {
param.cancelScheduledValues?.(startSec);
if (equalPower && typeof param.setValueCurveAtTime === "function") {
const n = 16;
const curve = new Float32Array(n);
const rising = toVal > fromVal;
for (let i = 0; i < n; i++) {
const u = i / (n - 1);
curve[i] = rising
? fromVal + (toVal - fromVal) * Math.sin(u * Math.PI * 0.5)
: toVal + (fromVal - toVal) * Math.cos(u * Math.PI * 0.5);
}
param.setValueCurveAtTime(curve, startSec, dur);
return;
}
param.setValueAtTime?.(Math.max(0.0001, fromVal), startSec);
param.linearRampToValueAtTime?.(Math.max(0, toVal), startSec + dur);
} catch {}
}
_recordSceneSync(action, driftSec) {
const tel = this.sceneMasterTelemetry;
tel.lastAction = action;
let driftMs = null;
if (Number.isFinite(driftSec)) {
driftMs = +(driftSec * 1000).toFixed(3);
tel.lastDriftMs = driftMs;
tel.maxAbsDriftMs = Math.max(tel.maxAbsDriftMs, Math.abs(driftMs));
}
return { action, driftMs, rate: this.sceneMaster?.rate ?? null };
}
setAmbienceZone(zoneId, { fadeSec = 0.90 } = {}) {
const resolved = IB1_AMBIENCE_ZONES[zoneId] ? zoneId : "citadel_wind";
if (this.currentAmbienceZone === resolved && this.ambienceState) return true;
this.stopAmbience(fadeSec * 0.65);
this.currentAmbienceZone = resolved;
if (!this.ctx || !this.ambienceGain) return true;
const now = this.ctx.currentTime ?? 0;
const layerGain = this.ctx.createGain();
layerGain.gain?.setValueAtTime?.(0.0001, now);
layerGain.gain?.linearRampToValueAtTime?.(1.0, now + Math.max(0.08, fadeSec));
layerGain.connect?.(this.ambienceGain);
const nodes = [];
const loopBuf = this._getOrBuildAmbienceBuffer(resolved);
if (loopBuf) {
const src = this.ctx.createBufferSource();
src.buffer = loopBuf;
src.loop = true;
if (resolved === "citadel_wind") {
const bp = this.ctx.createBiquadFilter();
bp.type = "bandpass";
bp.frequency.value = 320;
bp.Q.value = 1.45;
const lfo = this.ctx.createOscillator();
const lfoGain = this.ctx.createGain();
lfo.type = "sine";
lfo.frequency.value = 0.13;
lfoGain.gain.value = 95;
lfo.connect(lfoGain);
lfoGain.connect(bp.frequency);
src.connect(bp);
bp.connect(layerGain);
lfo.start(now);
src.start(now);
nodes.push(src, lfo, lfoGain, bp);
} else {
src.connect(layerGain);
src.start(now);
nodes.push(src);
}
}
if (resolved === "astral_hall") {
for (const [hz, amp] of [[146.83, 0.16], [220.0, 0.12], [293.88, 0.08]]) {
const osc = this.ctx.createOscillator();
const og = this.ctx.createGain();
osc.type = "sine";
osc.frequency.value = hz;
og.gain.value = amp;
osc.connect(og);
og.connect(layerGain);
osc.start(now);
nodes.push(osc, og);
}
}
this.ambienceState = { zoneId: resolved, gain: layerGain, nodes };
return true;
}
stopAmbience(fadeSec = 0.45) {
if (!this.ambienceState) {
this.currentAmbienceZone = null;
return;
}
const prev = this.ambienceState;
this.ambienceState = null;
this.currentAmbienceZone = null;
if (!this.ctx) return;
const now = this.ctx.currentTime;
try {
prev.gain.gain.cancelScheduledValues(now);
prev.gain.gain.setValueAtTime(Math.max(0.0001, prev.gain.gain.value), now);
prev.gain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.04, fadeSec));
setTimeout(() => {
for (const n of prev.nodes) {
try { n.stop?.(); n.disconnect?.(); } catch {}
}
try { prev.gain.disconnect(); } catch {}
}, Math.ceil(fadeSec * 1000) + 60);
} catch {}
}
_getOrBuildAmbienceBuffer(zoneId) {
if (!this.ctx || typeof this.ctx.createBuffer !== "function") return null;
if (this._proceduralAmbBuffers.has(zoneId)) return this._proceduralAmbBuffers.get(zoneId);
const sr = this.ctx.sampleRate || 44100;
const durSec = 5.0;
const len = Math.floor(sr * durSec);
const buf = this.ctx.createBuffer(2, len, sr);
let seed = zoneId === "dungeon_braziers" ? 2903 : (zoneId === "astral_hall" ? 7919 : 1301);
const nextRand = () => {
seed = (seed * 1664525 + 1013904223) >>> 0;
return (seed / 0xffffffff) * 2.0 - 1.0;
};
for (let ch = 0; ch < 2; ch++) {
const data = buf.getChannelData(ch);
let lp1 = 0;
let lp2 = 0;
for (let i = 0; i < len; i++) {
const w = nextRand();
lp1 += 0.042 * (w - lp1);
lp2 += 0.012 * (lp1 - lp2);
let sample = 0;
if (zoneId === "citadel_wind") {
const swell = 0.68 + 0.32 * Math.sin((2 * Math.PI * i) / len + ch * 1.1);
sample = (lp1 * 0.65 + lp2 * 0.85) * swell * 0.9;
} else if (zoneId === "dungeon_braziers") {
const hearth = lp2 * 1.24 + (lp1 - lp2) * 0.46;
const crackle = Math.abs(w) > 0.9968 ? lp1 * 0.45 : 0.0;
sample = hearth + crackle;
} else {
const breath = 0.72 + 0.28 * Math.cos((2 * Math.PI * i) / len + ch * 0.8);
sample = lp2 * 0.55 * breath;
}
data[i] = sample;
}
const xf = Math.min(2048, Math.floor(len * 0.05));
for (let k = 0; k < xf; k++) {
const a = k / xf;
data[k] = data[k] * a + data[len - xf + k] * (1.0 - a);
}
}
this._proceduralAmbBuffers.set(zoneId, buf);
return buf;
}
_makePanAndGain(pan, vol, destBus) {
const outTarget = destBus || this.sfxGain || this.masterGain;
const g = this.ctx.createGain();
g.gain.value = vol;
let entry = g;
if (typeof this.ctx.createStereoPanner === "function") {
const p = this.ctx.createStereoPanner();
p.pan.value = pan;
p.connect(g);
entry = p;
}
if (outTarget) g.connect(outTarget);
return { entry, gain: g };
}
_pruneVoices() {
if (!this.ctx) return;
const now = this.ctx.currentTime;
this.activeVoices = this.activeVoices.filter((v) => v.endTime > now);
while (this.activeVoices.length >= this.maxVoices) {
this.activeVoices.sort((a, b) => a.priority - b.priority || a.endTime - b.endTime);
const victim = this.activeVoices.shift();
try { victim.node.stop(); victim.node.disconnect(); } catch {}
}
}
_trackVoice(node, priority, endTime) {
this.activeVoices.push({ node, priority, endTime });
}
_synthesizeSFX(kind, dest, rate) {
if (!this.ctx || typeof this.ctx.createOscillator !== "function" || !dest) return;
const now = this.ctx.currentTime ?? 0;
if (kind === "parry" || kind === "break_chord" || kind === "clash") {
const freqs = kind === "break_chord" ? [293.66, 440, 1180, 1740, 2630] : [1180, 1740, 2630, 3880];
const dur = kind === "break_chord" ? 0.75 : 0.42;
for (const f of freqs) {
const osc = this.ctx.createOscillator();
const eg = this.ctx.createGain();
osc.type = f < 500 ? "sawtooth" : "sine";
if (osc.frequency) osc.frequency.value = f * rate;
eg.gain?.setValueAtTime?.(0.16, now);
eg.gain?.exponentialRampToValueAtTime?.(0.0008, now + dur);
osc.connect?.(eg);
eg.connect?.(dest);
osc.start?.(now);
osc.stop?.(now + dur + 0.02);
}
return;
}
if (kind === "balloon") {
const osc = this.ctx.createOscillator();
const eg = this.ctx.createGain();
osc.type = "sine";
osc.frequency?.setValueAtTime?.(860 * rate, now);
osc.frequency?.exponentialRampToValueAtTime?.(1480 * rate, now + 0.14);
eg.gain?.setValueAtTime?.(0.28, now);
eg.gain?.exponentialRampToValueAtTime?.(0.001, now + 0.18);
osc.connect?.(eg);
eg.connect?.(dest);
osc.start?.(now);
osc.stop?.(now + 0.20);
return;
}
const osc = this.ctx.createOscillator();
const eg = this.ctx.createGain();
const isChime = kind.startsWith("chime") || kind === "mastered" || kind === "gold" || kind.startsWith("cast_");
osc.type = isChime ? "triangle" : "sine";
const startHz = isChime ? 660 * rate : (kind.includes("heavy") || kind === "shatter" ? 95 : 260) * rate;
const endHz = isChime ? 990 * rate : 68 * rate;
const dur = kind === "mastered" || kind === "shatter" ? 0.55 : 0.22;
osc.frequency?.setValueAtTime?.(startHz, now);
osc.frequency?.exponentialRampToValueAtTime?.(Math.max(30, endHz), now + dur);
eg.gain?.setValueAtTime?.(0.24, now);
eg.gain?.exponentialRampToValueAtTime?.(0.001, now + dur);
osc.connect?.(eg);
eg.connect?.(dest);
osc.start?.(now);
osc.stop?.(now + dur + 0.02);
}
_getOrBuildFoleyNoiseBuffer() {
if (!this.ctx || typeof this.ctx.createBuffer !== "function") return null;
if (this._foleyNoiseBuf) return this._foleyNoiseBuf;
const sr = this.ctx.sampleRate || 44100;
const len = Math.floor(sr * 0.35);
const buf = this.ctx.createBuffer(1, len, sr);
const ch = buf.getChannelData(0);
let seed = 9187;
for (let i = 0; i < len; i++) {
seed = (seed * 1664525 + 1013904223) >>> 0;
ch[i] = (seed / 0xffffffff) * 2.0 - 1.0;
}
this._foleyNoiseBuf = buf;
return buf;
}
_synthesizeMaterialShieldLayer(materialClass, isHeavy, pan, baseVol) {
const now = this.ctx.currentTime;
const prof = SHIELD_FOLEY_PROFILES[materialClass] || SHIELD_FOLEY_PROFILES.STEEL;
const out = this._makePanAndGain(pan, baseVol * (isHeavy ? 0.52 : 0.38), this.sfxGain);
const hScale = isHeavy ? 0.86 : 1.0;
if (materialClass === "WOOD") {
const body = this.ctx.createOscillator();
const bodyFilter = this.ctx.createBiquadFilter();
const bodyGain = this.ctx.createGain();
body.type = "triangle";
body.frequency.setValueAtTime(prof.bodyHz * hScale, now);
body.frequency.exponentialRampToValueAtTime(58 * hScale, now + 0.16);
bodyFilter.type = "bandpass";
bodyFilter.frequency.value = prof.formantHz;
bodyFilter.Q.value = 2.6;
bodyGain.gain.setValueAtTime(0.48, now);
bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
body.connect(bodyFilter);
bodyFilter.connect(bodyGain);
bodyGain.connect(out.entry);
body.start(now);
body.stop(now + 0.20);
prof.rattleFreqs.forEach((hz, i) => {
const t0 = now + i * 0.022;
const osc = this.ctx.createOscillator();
const g = this.ctx.createGain();
osc.type = "sine";
osc.frequency.value = hz * hScale;
g.gain.setValueAtTime(0.16, t0);
g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.065);
osc.connect(g);
g.connect(out.entry);
osc.start(t0);
osc.stop(t0 + 0.075);
});
return;
}
if (materialClass === "BONE") {
for (const hz of prof.cavityFreqs) {
const osc = this.ctx.createOscillator();
const g = this.ctx.createGain();
osc.type = "triangle";
osc.frequency.setValueAtTime(hz * hScale, now);
osc.frequency.exponentialRampToValueAtTime(hz * 0.88 * hScale, now + 0.18);
g.gain.setValueAtTime(0.24, now);
g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
osc.connect(g);
g.connect(out.entry);
osc.start(now);
osc.stop(now + 0.21);
}
const nBuf = this._getOrBuildFoleyNoiseBuffer();
if (nBuf) {
const ns = this.ctx.createBufferSource();
const bp = this.ctx.createBiquadFilter();
const ng = this.ctx.createGain();
ns.buffer = nBuf;
bp.type = "bandpass";
bp.frequency.value = prof.crunchHz;
bp.Q.value = 3.2;
ng.gain.setValueAtTime(0.32, now);
ng.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
ns.connect(bp);
bp.connect(ng);
ng.connect(out.entry);
ns.start(now);
ns.stop(now + 0.065);
}
return;
}
if (materialClass === "ENERGY") {
for (const hz of prof.plasmaFreqs) {
const osc = this.ctx.createOscillator();
const g = this.ctx.createGain();
osc.type = "sawtooth";
osc.frequency.setValueAtTime(hz * 1.18, now);
osc.frequency.exponentialRampToValueAtTime(hz * hScale, now + 0.24);
g.gain.setValueAtTime(0.18, now);
g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
osc.connect(g);
g.connect(out.entry);
osc.start(now);
osc.stop(now + 0.28);
}
const sweep = this.ctx.createOscillator();
const sf = this.ctx.createBiquadFilter();
const sg = this.ctx.createGain();
sweep.type = "triangle";
sweep.frequency.setValueAtTime(prof.sweepStartHz, now);
sweep.frequency.exponentialRampToValueAtTime(prof.sweepEndHz, now + 0.22);
sf.type = "bandpass";
sf.frequency.setValueAtTime(prof.sweepStartHz, now);
sf.frequency.exponentialRampToValueAtTime(prof.sweepEndHz, now + 0.22);
sf.Q.value = 4.5;
sg.gain.setValueAtTime(0.28, now);
sg.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
sweep.connect(sf);
sf.connect(sg);
sg.connect(out.entry);
sweep.start(now);
sweep.stop(now + 0.25);
return;
}
const dur = isHeavy ? 0.34 : 0.24;
prof.platePartials.forEach((hz, idx) => {
const osc = this.ctx.createOscillator();
const g = this.ctx.createGain();
osc.type = idx === 0 ? "triangle" : "sine";
osc.frequency.value = hz * hScale;
g.gain.setValueAtTime(0.20 / (1 + idx * 0.45), now);
g.gain.exponentialRampToValueAtTime(0.0008, now + dur);
osc.connect(g);
g.connect(out.entry);
osc.start(now);
osc.stop(now + dur + 0.02);
});
}
_synthesizeExplorationFootstep(surfaceType, prof, pan, pitchScale, gainLinear) {
const now = this.ctx.currentTime;
const out = this._makePanAndGain(pan, gainLinear, this.sfxGain);
const nBuf = this._getOrBuildFoleyNoiseBuffer();
const triggerStepTap = (t0, amp) => {
const heel = this.ctx.createOscillator();
const hg = this.ctx.createGain();
heel.type = "sine";
heel.frequency.setValueAtTime(prof.heelStartHz * pitchScale, t0);
heel.frequency.exponentialRampToValueAtTime(prof.heelEndHz * pitchScale, t0 + 0.075);
hg.gain.setValueAtTime(0.68 * amp, t0);
hg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085);
heel.connect(hg);
hg.connect(out.entry);
heel.start(t0);
heel.stop(t0 + 0.095);
if (nBuf) {
const ns = this.ctx.createBufferSource();
const bp = this.ctx.createBiquadFilter();
const ng = this.ctx.createGain();
ns.buffer = nBuf;
bp.type = "bandpass";
bp.frequency.value = prof.gritBandHz * pitchScale;
bp.Q.value = surfaceType === "WOOD" ? 2.2 : 1.8;
ng.gain.setValueAtTime(0.42 * amp, t0);
ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.05);
ns.connect(bp);
bp.connect(ng);
ng.connect(out.entry);
ns.start(t0);
ns.stop(t0 + 0.06);
}
};
triggerStepTap(now, 1.0);
if (surfaceType === "WOOD" && prof.creakStartHz) {
const crk = this.ctx.createOscillator();
const cf = this.ctx.createBiquadFilter();
const cg = this.ctx.createGain();
crk.type = "sawtooth";
crk.frequency.setValueAtTime(prof.creakStartHz * pitchScale, now + 0.015);
crk.frequency.linearRampToValueAtTime(prof.creakEndHz * pitchScale, now + 0.11);
cf.type = "bandpass";
cf.frequency.value = 320 * pitchScale;
cf.Q.value = 6.5;
cg.gain.setValueAtTime(0.001, now + 0.012);
cg.gain.linearRampToValueAtTime(0.24, now + 0.035);
cg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
crk.connect(cf);
cf.connect(cg);
cg.connect(out.entry);
crk.start(now + 0.012);
crk.stop(now + 0.13);
}
if (prof.sabatonChinkFreqs?.length) {
prof.sabatonChinkFreqs.forEach((hz, i) => {
const tChink = now + 0.018 + i * 0.009;
const chink = this.ctx.createOscillator();
const cg = this.ctx.createGain();
chink.type = "triangle";
chink.frequency.value = hz * pitchScale;
cg.gain.setValueAtTime(0.018, tChink);
cg.gain.exponentialRampToValueAtTime(0.0005, tChink + 0.038);
chink.connect(cg);
cg.connect(out.entry);
chink.start(tChink);
chink.stop(tChink + 0.045);
});
}
for (const [delayMs, echoAmp] of prof.echoTapsMs || []) {
triggerStepTap(now + delayMs / 1000.0, echoAmp);
}
}
}
function clamp01(v) {
const n = Number(v);
if (Number.isNaN(n)) return 0;
return Math.max(0, Math.min(1, n));
}
