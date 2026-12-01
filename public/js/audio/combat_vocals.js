export const COMBAT_VOCAL_EVENTS = Object.freeze({
TITAN_TAUNT: "TITAN_TAUNT",
TITAN_ENGAGE: "TITAN_ENGAGE",
TITAN_ATTACK: "TITAN_ATTACK",
TITAN_HEAVY_ATTACK: "TITAN_HEAVY_ATTACK",
TITAN_HIT: "TITAN_HIT",
TITAN_STAGGER: "TITAN_STAGGER",
SIRIS_ATTACK: "SIRIS_ATTACK",
SIRIS_HEAVY_ATTACK: "SIRIS_HEAVY_ATTACK",
SIRIS_HIT: "SIRIS_HIT",
});
export const TITAN_VOCAL_ARCHETYPES = Object.freeze({
RAIDRIAR: "RAIDRIAR",
DEATHLESS_KNIGHT: "DEATHLESS_KNIGHT",
COLOSSUS_BRUTE: "COLOSSUS_BRUTE",
FERAL_ASSASSIN: "FERAL_ASSASSIN",
EXO_MECH: "EXO_MECH",
MONSTER: "MONSTER",
GOD_KING: "RAIDRIAR",
KNIGHT: "DEATHLESS_KNIGHT",
BRUTE: "COLOSSUS_BRUTE",
MECH: "EXO_MECH",
});
export const COMBAT_VOCAL_COOLDOWNS = Object.freeze({
titanGruntSec: 1.15,
sirisGruntSec: 1.10,
titanTauntSec: 7.50,
hitAfterAttackGraceSec: 0.28,
});
export const COMBAT_VOCALS_CATALOG = Object.freeze({
vox_taunt_raidriar_01: Object.freeze({
id: "vox_taunt_raidriar_01",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: true,
transcript: "Kneel before the God King!",
baseGain: 0.96,
pitchVar: 0.015,
priority: 0.98,
defaultPan: 0.10,
}),
vox_taunt_raidriar_02: Object.freeze({
id: "vox_taunt_raidriar_02",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: true,
transcript: "Your bloodline ends here!",
baseGain: 0.96,
pitchVar: 0.015,
priority: 0.98,
defaultPan: 0.10,
}),
vox_taunt_raidriar_03: Object.freeze({
id: "vox_taunt_raidriar_03",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: true,
transcript: "Predictable, mortal!",
baseGain: 0.95,
pitchVar: 0.015,
priority: 0.98,
defaultPan: 0.10,
}),
vox_taunt_raidriar_04: Object.freeze({
id: "vox_taunt_raidriar_04",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: true,
transcript: "Face the Infinity Blade!",
baseGain: 0.98,
pitchVar: 0.015,
priority: 0.99,
defaultPan: 0.10,
}),
vox_taunt_knight_01: Object.freeze({
id: "vox_taunt_knight_01",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: true,
transcript: "Show me your steel!",
baseGain: 0.94,
pitchVar: 0.02,
priority: 0.96,
defaultPan: 0.12,
}),
vox_taunt_knight_02: Object.freeze({
id: "vox_taunt_knight_02",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: true,
transcript: "Is that all you carry, mortal?",
baseGain: 0.94,
pitchVar: 0.02,
priority: 0.96,
defaultPan: 0.12,
}),
vox_taunt_knight_03: Object.freeze({
id: "vox_taunt_knight_03",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: true,
transcript: "You cannot break the Deathless!",
baseGain: 0.95,
pitchVar: 0.02,
priority: 0.96,
defaultPan: 0.12,
}),
vox_taunt_knight_04: Object.freeze({
id: "vox_taunt_knight_04",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: true,
transcript: "Stand and fight!",
baseGain: 0.95,
pitchVar: 0.02,
priority: 0.96,
defaultPan: 0.12,
}),
vox_taunt_brute_01: Object.freeze({
id: "vox_taunt_brute_01",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.BRUTE,
isTaunt: true,
transcript: "I will crush your bones!",
baseGain: 0.96,
pitchVar: 0.025,
priority: 0.96,
defaultPan: 0.12,
}),
vox_taunt_brute_02: Object.freeze({
id: "vox_taunt_brute_02",
category: "taunt",
archetype: TITAN_VOCAL_ARCHETYPES.BRUTE,
isTaunt: true,
transcript: "Bleed for the Citadel!",
baseGain: 0.96,
pitchVar: 0.025,
priority: 0.96,
defaultPan: 0.12,
}),
vox_knight_atk_01: Object.freeze({
id: "vox_knight_atk_01",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.86,
pitchVar: 0.05,
priority: 0.88,
defaultPan: 0.14,
}),
vox_knight_atk_02: Object.freeze({
id: "vox_knight_atk_02",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.88,
pitchVar: 0.05,
priority: 0.88,
defaultPan: 0.14,
}),
vox_knight_atk_03: Object.freeze({
id: "vox_knight_atk_03",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.05,
priority: 0.90,
defaultPan: 0.14,
}),
vox_raidriar_atk_01: Object.freeze({
id: "vox_raidriar_atk_01",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.04,
priority: 0.92,
defaultPan: 0.12,
}),
vox_raidriar_atk_02: Object.freeze({
id: "vox_raidriar_atk_02",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: false,
baseGain: 0.92,
pitchVar: 0.04,
priority: 0.92,
defaultPan: 0.12,
}),
vox_monster_roar_01: Object.freeze({
id: "vox_monster_roar_01",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.MONSTER,
isTaunt: false,
baseGain: 0.92,
pitchVar: 0.06,
priority: 0.92,
defaultPan: 0.14,
}),
vox_monster_roar_02: Object.freeze({
id: "vox_monster_roar_02",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.MONSTER,
isTaunt: false,
baseGain: 0.94,
pitchVar: 0.06,
priority: 0.93,
defaultPan: 0.14,
}),
vox_mech_atk_01: Object.freeze({
id: "vox_mech_atk_01",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.MECH,
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.04,
priority: 0.91,
defaultPan: 0.14,
}),
vox_titan_hit_01: Object.freeze({
id: "vox_titan_hit_01",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.86,
pitchVar: 0.06,
priority: 0.89,
defaultPan: 0.14,
}),
vox_titan_hit_02: Object.freeze({
id: "vox_titan_hit_02",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.88,
pitchVar: 0.06,
priority: 0.89,
defaultPan: 0.14,
}),
vox_titan_hit_03: Object.freeze({
id: "vox_titan_hit_03",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.GOD_KING,
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.05,
priority: 0.90,
defaultPan: 0.12,
}),
vox_titan_stagger_01: Object.freeze({
id: "vox_titan_stagger_01",
category: "titan_stagger",
archetype: TITAN_VOCAL_ARCHETYPES.KNIGHT,
isTaunt: false,
baseGain: 0.94,
pitchVar: 0.04,
priority: 0.94,
defaultPan: 0.12,
}),
vox_monster_hit_01: Object.freeze({
id: "vox_monster_hit_01",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.MONSTER,
isTaunt: false,
baseGain: 0.92,
pitchVar: 0.06,
priority: 0.91,
defaultPan: 0.14,
}),
vox_monster_hit_02: Object.freeze({
id: "vox_monster_hit_02",
category: "titan_stagger",
archetype: TITAN_VOCAL_ARCHETYPES.MONSTER,
isTaunt: false,
baseGain: 0.95,
pitchVar: 0.05,
priority: 0.94,
defaultPan: 0.14,
}),
vox_siris_atk_01: Object.freeze({
id: "vox_siris_atk_01",
category: "siris_attack",
archetype: "SIRIS",
isTaunt: false,
baseGain: 0.82,
pitchVar: 0.05,
priority: 0.87,
defaultPan: -0.18,
}),
vox_siris_atk_02: Object.freeze({
id: "vox_siris_atk_02",
category: "siris_attack",
archetype: "SIRIS",
isTaunt: false,
baseGain: 0.85,
pitchVar: 0.05,
priority: 0.88,
defaultPan: -0.18,
}),
vox_siris_hit_01: Object.freeze({
id: "vox_siris_hit_01",
category: "siris_hit",
archetype: "SIRIS",
isTaunt: false,
baseGain: 0.88,
pitchVar: 0.05,
priority: 0.91,
defaultPan: -0.18,
}),
vox_siris_hit_02: Object.freeze({
id: "vox_siris_hit_02",
category: "siris_hit",
archetype: "SIRIS",
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.05,
priority: 0.92,
defaultPan: -0.18,
}),
vox_assassin_atk_01: Object.freeze({
id: "vox_assassin_atk_01",
category: "titan_attack",
archetype: TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN,
isTaunt: false,
baseGain: 0.89,
pitchVar: 0.03,
priority: 0.90,
defaultPan: 0.14,
}),
vox_assassin_hit_01: Object.freeze({
id: "vox_assassin_hit_01",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN,
isTaunt: false,
baseGain: 0.90,
pitchVar: 0.03,
priority: 0.91,
defaultPan: 0.14,
}),
vox_mech_hit_01: Object.freeze({
id: "vox_mech_hit_01",
category: "titan_hit",
archetype: TITAN_VOCAL_ARCHETYPES.EXO_MECH,
isTaunt: false,
baseGain: 0.92,
pitchVar: 0.03,
priority: 0.92,
defaultPan: 0.14,
}),
});
export const HEAVY_FOLEY_CUES = Object.freeze({
shield_block_steel: Object.freeze({ pitchVar: 0.05, priority: 0.94, kind: "block", bus: "combat", sidechainDb: 0 }),
shield_block_wood: Object.freeze({ pitchVar: 0.06, priority: 0.92, kind: "block", bus: "combat", sidechainDb: 0 }),
footstep_stone: Object.freeze({ pitchVar: 0.06, priority: 0.72, kind: "footstep_stone", bus: "world", sidechainDb: 0 }),
footstep_wood: Object.freeze({ pitchVar: 0.06, priority: 0.72, kind: "footstep_wood", bus: "world", sidechainDb: 0 }),
});
const MONSTER_TITAN_IDS = new Set([
"titan_14",
"titan_15",
"titan_22",
"titan_23",
"titan_24",
"titan_25",
]);
const BRUTE_WARLORD_TITAN_IDS = new Set([
"titan_10",
"titan_11",
"titan_12",
"titan_13",
"titan_16",
"titan_18",
]);
const ASSASSIN_TITAN_IDS = new Set([
"titan_02",
"titan_06",
"titan_19",
"titan_20",
"titan_21",
]);
const MECH_TITAN_IDS = new Set([
"titan_09",
"titan_26",
"titan_27",
"titan_28",
]);
export function resolveTitanVocalArchetype({ titanId = null, rigClass = null, name = null, archetype = null } = {}) {
if (archetype && TITAN_VOCAL_ARCHETYPES[String(archetype).toUpperCase()]) {
return TITAN_VOCAL_ARCHETYPES[String(archetype).toUpperCase()];
}
const tid = String(titanId || "").trim().toLowerCase();
const rig = String(rigClass || "").trim().toUpperCase();
const nm = String(name || "").trim().toLowerCase();
if (tid === "titan_07" || nm.includes("raidriar") || nm.includes("god king")) return TITAN_VOCAL_ARCHETYPES.RAIDRIAR;
if (MECH_TITAN_IDS.has(tid) || rig === "RIG_E_MECH" || /\b(mech|golem|automaton)\b/.test(nm)) return TITAN_VOCAL_ARCHETYPES.EXO_MECH;
if (ASSASSIN_TITAN_IDS.has(tid) || rig === "RIG_C_DUAL" || /(kuero|lizardman|sorok|archer|queen|assassin|jester|rogue)/.test(nm)) {
return TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN;
}
if (MONSTER_TITAN_IDS.has(tid) || rig === "RIG_D_GIANT") return TITAN_VOCAL_ARCHETYPES.MONSTER;
if (BRUTE_WARLORD_TITAN_IDS.has(tid) || rig === "RIG_B_BRUTE" || /(brute|colossus|gortoel)/.test(nm)) return TITAN_VOCAL_ARCHETYPES.COLOSSUS_BRUTE;
return TITAN_VOCAL_ARCHETYPES.DEATHLESS_KNIGHT;
}
const ARCHETYPE_CUE_POOLS = Object.freeze({
[TITAN_VOCAL_ARCHETYPES.RAIDRIAR]: Object.freeze({
taunt: ["vox_taunt_raidriar_01", "vox_taunt_raidriar_02", "vox_taunt_raidriar_03", "vox_taunt_raidriar_04"],
attack: ["vox_raidriar_atk_01", "vox_raidriar_atk_02", "vox_knight_atk_03"],
heavyAttack: ["vox_raidriar_atk_02", "vox_raidriar_atk_01"],
hit: ["vox_titan_hit_03", "vox_titan_hit_02"],
stagger: ["vox_titan_stagger_01", "vox_titan_hit_03"],
pitchBase: 0.98,
}),
[TITAN_VOCAL_ARCHETYPES.DEATHLESS_KNIGHT]: Object.freeze({
taunt: ["vox_taunt_knight_01", "vox_taunt_knight_02", "vox_taunt_knight_03", "vox_taunt_knight_04"],
attack: ["vox_knight_atk_01", "vox_knight_atk_02", "vox_knight_atk_03"],
heavyAttack: ["vox_knight_atk_03", "vox_knight_atk_02"],
hit: ["vox_titan_hit_01", "vox_titan_hit_02", "vox_titan_hit_03"],
stagger: ["vox_titan_stagger_01", "vox_titan_hit_02"],
pitchBase: 1.0,
}),
[TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN]: Object.freeze({
taunt: ["vox_taunt_knight_01", "vox_taunt_knight_02", "vox_assassin_atk_01"],
attack: ["vox_assassin_atk_01", "vox_knight_atk_01", "vox_knight_atk_02"],
heavyAttack: ["vox_assassin_atk_01", "vox_knight_atk_03"],
hit: ["vox_assassin_hit_01", "vox_titan_hit_01"],
stagger: ["vox_assassin_hit_01", "vox_titan_stagger_01"],
pitchBase: 1.03,
}),
[TITAN_VOCAL_ARCHETYPES.COLOSSUS_BRUTE]: Object.freeze({
taunt: ["vox_taunt_brute_01", "vox_taunt_brute_02", "vox_taunt_knight_04"],
attack: ["vox_knight_atk_03", "vox_monster_roar_01", "vox_knight_atk_02"],
heavyAttack: ["vox_monster_roar_01", "vox_monster_roar_02"],
hit: ["vox_titan_hit_02", "vox_monster_hit_01", "vox_titan_hit_03"],
stagger: ["vox_titan_stagger_01", "vox_monster_hit_02"],
pitchBase: 0.92,
}),
[TITAN_VOCAL_ARCHETYPES.MONSTER]: Object.freeze({
taunt: ["vox_monster_roar_02", "vox_monster_roar_01", "vox_taunt_brute_01"],
attack: ["vox_monster_roar_01", "vox_monster_roar_02"],
heavyAttack: ["vox_monster_roar_02", "vox_monster_roar_01"],
hit: ["vox_monster_hit_01", "vox_monster_hit_02"],
stagger: ["vox_monster_hit_02", "vox_monster_roar_02"],
pitchBase: 0.88,
}),
[TITAN_VOCAL_ARCHETYPES.EXO_MECH]: Object.freeze({
taunt: ["vox_mech_atk_01", "vox_monster_roar_02"],
attack: ["vox_mech_atk_01", "vox_monster_roar_01"],
heavyAttack: ["vox_mech_atk_01", "vox_monster_roar_02"],
hit: ["vox_mech_hit_01", "vox_monster_hit_01"],
stagger: ["vox_mech_hit_01", "vox_monster_hit_02"],
pitchBase: 0.86,
}),
});
const SIRIS_CUE_POOLS = Object.freeze({
attack: ["vox_siris_atk_01", "vox_siris_atk_02"],
heavyAttack: ["vox_siris_atk_02", "vox_siris_atk_01"],
hit: ["vox_siris_hit_01", "vox_siris_hit_02"],
});
export function getCombatVocalPreloadCueIds(titanSpec = {}) {
const arch = resolveTitanVocalArchetype(titanSpec);
const pool = ARCHETYPE_CUE_POOLS[arch] || ARCHETYPE_CUE_POOLS.KNIGHT;
const set = new Set([
...pool.taunt,
...pool.attack,
...pool.heavyAttack,
...pool.hit,
...pool.stagger,
...SIRIS_CUE_POOLS.attack,
...SIRIS_CUE_POOLS.hit,
]);
return [...set];
}
export class CombatVocalDirector {
constructor(cooldowns = {}) {
this.titanGruntCooldownSec = Number(cooldowns.titanGruntSec ?? COMBAT_VOCAL_COOLDOWNS.titanGruntSec);
this.sirisGruntCooldownSec = Number(cooldowns.sirisGruntSec ?? COMBAT_VOCAL_COOLDOWNS.sirisGruntSec);
this.titanTauntCooldownSec = Number(cooldowns.titanTauntSec ?? COMBAT_VOCAL_COOLDOWNS.titanTauntSec);
this.reset();
}
reset() {
this.lastTitanGruntTime = -999;
this.lastSirisGruntTime = -999;
this.lastTitanTauntTime = -999;
this.activeTauntUntilTime = -999;
this._cursors = new Map();
this._lastPickedByPool = new Map();
}
_pickNextFromPool(poolKey, list) {
if (!Array.isArray(list) || list.length === 0) return null;
if (list.length === 1) return list[0];
const cur = this._cursors.get(poolKey) ?? 0;
let pick = list[cur % list.length];
const prev = this._lastPickedByPool.get(poolKey);
if (pick === prev) {
pick = list[(cur + 1) % list.length];
this._cursors.set(poolKey, cur + 2);
} else {
this._cursors.set(poolKey, cur + 1);
}
this._lastPickedByPool.set(poolKey, pick);
return pick;
}
selectCue(eventType, opts = {}) {
const nowSec = Number.isFinite(opts.nowSec) ? Number(opts.nowSec) : performance.now() * 0.001;
const normEvent = String(eventType || "").trim().toUpperCase();
const forceTaunt = Boolean(opts.forceTaunt);
const bypassCooldown = Boolean(opts.bypassCooldown);
const voiceLineActive = Boolean(opts.voiceLineActive);
if (
normEvent === COMBAT_VOCAL_EVENTS.SIRIS_ATTACK ||
normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK ||
normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT
) {
const isHit = normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT;
const minGap = isHit ? this.sirisGruntCooldownSec * 0.65 : this.sirisGruntCooldownSec;
if (!bypassCooldown && nowSec - this.lastSirisGruntTime < minGap) {
return { skipped: true, reason: "siris_grunt_cooldown", eventType: normEvent };
}
const poolName =
normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT
? "hit"
: normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK
? "heavyAttack"
: "attack";
const cueId = this._pickNextFromPool(`SIRIS:${poolName}`, SIRIS_CUE_POOLS[poolName]);
const spec = COMBAT_VOCALS_CATALOG[cueId];
this.lastSirisGruntTime = nowSec;
return {
skipped: false,
cueId,
spec,
eventType: normEvent,
archetype: "SIRIS",
isTaunt: false,
pan: Number.isFinite(opts.pan) ? Number(opts.pan) : spec.defaultPan,
pitchScale: Number(opts.pitchScale ?? (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK ? 0.96 : 1.0)),
volume: Number(opts.volume ?? spec.baseGain),
};
}
const arch = resolveTitanVocalArchetype(opts);
const archPool = ARCHETYPE_CUE_POOLS[arch] || ARCHETYPE_CUE_POOLS.KNIGHT;
const wantsTaunt =
normEvent === COMBAT_VOCAL_EVENTS.TITAN_TAUNT ||
normEvent === COMBAT_VOCAL_EVENTS.TITAN_ENGAGE ||
forceTaunt;
if (wantsTaunt) {
if (voiceLineActive) {
return { skipped: true, reason: "cutscene_vo_active", eventType: normEvent, archetype: arch };
}
if (!bypassCooldown && !forceTaunt && nowSec - this.lastTitanTauntTime < this.titanTauntCooldownSec) {
return { skipped: true, reason: "titan_taunt_cooldown", eventType: normEvent, archetype: arch };
}
if (nowSec < this.activeTauntUntilTime && !forceTaunt) {
return { skipped: true, reason: "taunt_already_playing", eventType: normEvent, archetype: arch };
}
const tid = String(opts.titanId || "").toLowerCase();
const pureBeast = tid === "titan_09" || tid === "titan_15" || tid === "titan_22";
const tauntList = pureBeast
? archPool.taunt.filter((id) => !COMBAT_VOCALS_CATALOG[id]?.isTaunt)
: archPool.taunt;
const cueId = this._pickNextFromPool(`${arch}:taunt:${pureBeast ? "beast" : "full"}`, tauntList);
const spec = COMBAT_VOCALS_CATALOG[cueId];
this.lastTitanTauntTime = nowSec;
this.lastTitanGruntTime = nowSec;
this.activeTauntUntilTime = nowSec + (spec?.isTaunt ? 2.15 : 1.05);
return {
skipped: false,
cueId,
spec,
eventType: normEvent,
archetype: arch,
isTaunt: Boolean(spec?.isTaunt),
transcript: spec?.transcript || null,
pan: Number.isFinite(opts.pan) ? Number(opts.pan) : spec.defaultPan,
pitchScale: Number(opts.pitchScale ?? (spec?.isTaunt ? 1.0 : archPool.pitchBase)),
volume: Number(opts.volume ?? spec.baseGain),
};
}
const isStagger = normEvent === COMBAT_VOCAL_EVENTS.TITAN_STAGGER;
const isHit = normEvent === COMBAT_VOCAL_EVENTS.TITAN_HIT || isStagger;
if (!isStagger && nowSec < this.activeTauntUntilTime - 0.25) {
return { skipped: true, reason: "taunt_speaking_priority", eventType: normEvent, archetype: arch };
}
const minGap = isStagger
? 0.35
: isHit
? this.titanGruntCooldownSec * 0.65
: this.titanGruntCooldownSec;
if (!bypassCooldown && nowSec - this.lastTitanGruntTime < minGap) {
return { skipped: true, reason: "titan_grunt_cooldown", eventType: normEvent, archetype: arch };
}
let poolField = "attack";
if (isStagger) poolField = "stagger";
else if (isHit) poolField = "hit";
else if (normEvent === COMBAT_VOCAL_EVENTS.TITAN_HEAVY_ATTACK) poolField = "heavyAttack";
const cueId = this._pickNextFromPool(`${arch}:${poolField}`, archPool[poolField]);
const spec = COMBAT_VOCALS_CATALOG[cueId];
this.lastTitanGruntTime = nowSec;
return {
skipped: false,
cueId,
spec,
eventType: normEvent,
archetype: arch,
isTaunt: false,
transcript: null,
pan: Number.isFinite(opts.pan) ? Number(opts.pan) : spec.defaultPan,
pitchScale: Number(opts.pitchScale ?? archPool.pitchBase),
volume: Number(opts.volume ?? spec.baseGain),
};
}
}
