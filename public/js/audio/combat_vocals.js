export const COMBAT_VOCAL_EVENTS = Object.freeze({
  TITAN_TAUNT: "TITAN_TAUNT",
  TITAN_ENGAGE: "TITAN_ENGAGE",
  TITAN_ATTACK: "TITAN_ATTACK",
  TITAN_HEAVY_ATTACK: "TITAN_HEAVY_ATTACK",
  TITAN_HIT: "TITAN_HIT",
  TITAN_STAGGER: "TITAN_STAGGER",
  SIRIS_ATTACK: "SIRIS_ATTACK",
  SIRIS_HEAVY_ATTACK: "SIRIS_HEAVY_ATTACK",
  SIRIS_FINISHER: "SIRIS_FINISHER",
  SIRIS_RIPOSTE: "SIRIS_RIPOSTE",
  SIRIS_DODGE: "SIRIS_DODGE",
  SIRIS_HIT: "SIRIS_HIT",
  SIRIS_STAGGER: "SIRIS_STAGGER",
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
  titanGruntSec: 1.05,
  sirisGruntSec: 0.92,
  sirisDodgeSec: 0.68,
  titanTauntSec: 7.50,
  hitAfterAttackGraceSec: 0.28,
});

const _mkVox = (id, category, archetype, baseGain, pitchVar, priority, defaultPan, transcript = null) =>
  Object.freeze({
    id,
    category,
    archetype,
    isTaunt: Boolean(transcript),
    ...(transcript ? { transcript } : {}),
    baseGain,
    pitchVar,
    priority,
    defaultPan,
  });

export const COMBAT_VOCALS_CATALOG = Object.freeze({
  vox_taunt_raidriar_01: _mkVox("vox_taunt_raidriar_01", "taunt", "RAIDRIAR", 0.96, 0.015, 0.98, 0.10, "Kneel before the God King!"),
  vox_taunt_raidriar_02: _mkVox("vox_taunt_raidriar_02", "taunt", "RAIDRIAR", 0.96, 0.015, 0.98, 0.10, "Your bloodline ends here!"),
  vox_taunt_raidriar_03: _mkVox("vox_taunt_raidriar_03", "taunt", "RAIDRIAR", 0.95, 0.015, 0.98, 0.10, "Predictable, mortal!"),
  vox_taunt_raidriar_04: _mkVox("vox_taunt_raidriar_04", "taunt", "RAIDRIAR", 0.98, 0.015, 0.99, 0.10, "Face the Infinity Blade!"),
  vox_taunt_knight_01: _mkVox("vox_taunt_knight_01", "taunt", "DEATHLESS_KNIGHT", 0.94, 0.020, 0.96, 0.12, "Show me your steel!"),
  vox_taunt_knight_02: _mkVox("vox_taunt_knight_02", "taunt", "DEATHLESS_KNIGHT", 0.94, 0.020, 0.96, 0.12, "Is that all you carry, mortal?"),
  vox_taunt_knight_03: _mkVox("vox_taunt_knight_03", "taunt", "DEATHLESS_KNIGHT", 0.95, 0.020, 0.96, 0.12, "You cannot break the Deathless!"),
  vox_taunt_knight_04: _mkVox("vox_taunt_knight_04", "taunt", "DEATHLESS_KNIGHT", 0.95, 0.020, 0.96, 0.12, "Stand and fight!"),
  vox_taunt_brute_01: _mkVox("vox_taunt_brute_01", "taunt", "COLOSSUS_BRUTE", 0.96, 0.020, 0.96, 0.12, "I will crush your bones!"),
  vox_taunt_brute_02: _mkVox("vox_taunt_brute_02", "taunt", "COLOSSUS_BRUTE", 0.96, 0.020, 0.96, 0.12, "Bleed for the Citadel!"),

  vox_knight_atk_01: _mkVox("vox_knight_atk_01", "titan_attack", "DEATHLESS_KNIGHT", 0.87, 0.030, 0.88, 0.14),
  vox_knight_atk_02: _mkVox("vox_knight_atk_02", "titan_attack", "DEATHLESS_KNIGHT", 0.88, 0.030, 0.88, 0.14),
  vox_knight_atk_03: _mkVox("vox_knight_atk_03", "titan_attack", "DEATHLESS_KNIGHT", 0.90, 0.030, 0.90, 0.14),
  vox_raidriar_atk_01: _mkVox("vox_raidriar_atk_01", "titan_attack", "RAIDRIAR", 0.90, 0.025, 0.92, 0.12),
  vox_raidriar_atk_02: _mkVox("vox_raidriar_atk_02", "titan_attack", "RAIDRIAR", 0.92, 0.025, 0.92, 0.12),
  vox_raidriar_heavy_01: _mkVox("vox_raidriar_heavy_01", "titan_attack", "RAIDRIAR", 0.94, 0.025, 0.94, 0.12),
  vox_brute_atk_01: _mkVox("vox_brute_atk_01", "titan_attack", "COLOSSUS_BRUTE", 0.91, 0.030, 0.91, 0.14),
  vox_brute_atk_02: _mkVox("vox_brute_atk_02", "titan_attack", "COLOSSUS_BRUTE", 0.94, 0.030, 0.93, 0.14),
  vox_brute_hit_01: _mkVox("vox_brute_hit_01", "titan_hit", "COLOSSUS_BRUTE", 0.92, 0.030, 0.92, 0.14),
  vox_assassin_atk_01: _mkVox("vox_assassin_atk_01", "titan_attack", "FERAL_ASSASSIN", 0.89, 0.030, 0.90, 0.14),
  vox_assassin_atk_02: _mkVox("vox_assassin_atk_02", "titan_attack", "FERAL_ASSASSIN", 0.90, 0.030, 0.90, 0.14),
  vox_assassin_hit_01: _mkVox("vox_assassin_hit_01", "titan_hit", "FERAL_ASSASSIN", 0.90, 0.030, 0.91, 0.14),
  vox_assassin_hit_02: _mkVox("vox_assassin_hit_02", "titan_stagger", "FERAL_ASSASSIN", 0.92, 0.030, 0.93, 0.14),
  vox_monster_roar_01: _mkVox("vox_monster_roar_01", "titan_attack", "MONSTER", 0.92, 0.035, 0.92, 0.14),
  vox_monster_roar_02: _mkVox("vox_monster_roar_02", "titan_attack", "MONSTER", 0.94, 0.035, 0.93, 0.14),
  vox_monster_hit_01: _mkVox("vox_monster_hit_01", "titan_hit", "MONSTER", 0.92, 0.035, 0.91, 0.14),
  vox_monster_hit_02: _mkVox("vox_monster_hit_02", "titan_stagger", "MONSTER", 0.95, 0.030, 0.94, 0.14),
  vox_mech_atk_01: _mkVox("vox_mech_atk_01", "titan_attack", "EXO_MECH", 0.90, 0.025, 0.91, 0.14),
  vox_mech_hit_01: _mkVox("vox_mech_hit_01", "titan_hit", "EXO_MECH", 0.92, 0.025, 0.92, 0.14),
  vox_titan_hit_01: _mkVox("vox_titan_hit_01", "titan_hit", "DEATHLESS_KNIGHT", 0.87, 0.030, 0.89, 0.14),
  vox_titan_hit_02: _mkVox("vox_titan_hit_02", "titan_hit", "DEATHLESS_KNIGHT", 0.89, 0.030, 0.89, 0.14),
  vox_titan_hit_03: _mkVox("vox_titan_hit_03", "titan_hit", "RAIDRIAR", 0.90, 0.030, 0.90, 0.12),
  vox_titan_stagger_01: _mkVox("vox_titan_stagger_01", "titan_stagger", "DEATHLESS_KNIGHT", 0.94, 0.030, 0.94, 0.12),
  vox_knight_stagger_01: _mkVox("vox_knight_stagger_01", "titan_stagger", "DEATHLESS_KNIGHT", 0.93, 0.030, 0.94, 0.12),

  vox_siris_atk_01: _mkVox("vox_siris_atk_01", "siris_attack", "SIRIS", 0.83, 0.030, 0.87, -0.18),
  vox_siris_atk_02: _mkVox("vox_siris_atk_02", "siris_attack", "SIRIS", 0.85, 0.030, 0.88, -0.18),
  vox_siris_atk_03: _mkVox("vox_siris_atk_03", "siris_attack", "SIRIS", 0.84, 0.030, 0.88, -0.18),
  vox_siris_heavy_01: _mkVox("vox_siris_heavy_01", "siris_heavy", "SIRIS", 0.90, 0.025, 0.93, -0.16),
  vox_siris_riposte_01: _mkVox("vox_siris_riposte_01", "siris_riposte", "SIRIS", 0.91, 0.025, 0.94, -0.16),
  vox_siris_dodge_01: _mkVox("vox_siris_dodge_01", "siris_dodge", "SIRIS", 0.76, 0.030, 0.84, -0.20),
  vox_siris_dodge_02: _mkVox("vox_siris_dodge_02", "siris_dodge", "SIRIS", 0.76, 0.030, 0.84, -0.20),
  vox_siris_hit_01: _mkVox("vox_siris_hit_01", "siris_hit", "SIRIS", 0.88, 0.030, 0.91, -0.18),
  vox_siris_hit_02: _mkVox("vox_siris_hit_02", "siris_hit", "SIRIS", 0.90, 0.030, 0.92, -0.18),
  vox_siris_stagger_01: _mkVox("vox_siris_stagger_01", "siris_stagger", "SIRIS", 0.93, 0.025, 0.94, -0.16),
});

export const HEAVY_FOLEY_CUES = Object.freeze({
  shield_block_steel: Object.freeze({ pitchVar: 0.03, priority: 0.94, kind: "block", bus: "combat", sidechainDb: 0 }),
  shield_block_wood: Object.freeze({ pitchVar: 0.035, priority: 0.92, kind: "block", bus: "combat", sidechainDb: 0 }),
  footstep_stone: Object.freeze({ pitchVar: 0.035, priority: 0.72, kind: "footstep_stone", bus: "world", sidechainDb: 0 }),
  footstep_wood: Object.freeze({ pitchVar: 0.035, priority: 0.72, kind: "footstep_wood", bus: "world", sidechainDb: 0 }),
});

const MONSTER_TITAN_IDS = new Set(["titan_14", "titan_15", "titan_22", "titan_23", "titan_24", "titan_25"]);
const BRUTE_WARLORD_TITAN_IDS = new Set(["titan_10", "titan_11", "titan_12", "titan_13", "titan_16", "titan_18"]);
const ASSASSIN_TITAN_IDS = new Set(["titan_02", "titan_06", "titan_19", "titan_20", "titan_21"]);
const MECH_TITAN_IDS = new Set(["titan_09", "titan_26", "titan_27", "titan_28"]);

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

export const ARCHETYPE_CUE_POOLS = Object.freeze({
  [TITAN_VOCAL_ARCHETYPES.RAIDRIAR]: Object.freeze({
    taunt: ["vox_taunt_raidriar_01", "vox_taunt_raidriar_02", "vox_taunt_raidriar_03", "vox_taunt_raidriar_04"],
    attack: ["vox_raidriar_atk_01", "vox_raidriar_atk_02", "vox_knight_atk_02"],
    heavyAttack: ["vox_raidriar_heavy_01", "vox_raidriar_atk_02", "vox_raidriar_atk_01"],
    hit: ["vox_titan_hit_03", "vox_titan_hit_02", "vox_titan_hit_01"],
    stagger: ["vox_titan_stagger_01", "vox_knight_stagger_01", "vox_titan_hit_03"],
    pitchBase: 0.99,
  }),
  [TITAN_VOCAL_ARCHETYPES.DEATHLESS_KNIGHT]: Object.freeze({
    taunt: ["vox_taunt_knight_01", "vox_taunt_knight_02", "vox_taunt_knight_03", "vox_taunt_knight_04"],
    attack: ["vox_knight_atk_01", "vox_knight_atk_02", "vox_knight_atk_03"],
    heavyAttack: ["vox_knight_atk_03", "vox_raidriar_heavy_01", "vox_knight_atk_02"],
    hit: ["vox_titan_hit_01", "vox_titan_hit_02", "vox_titan_hit_03"],
    stagger: ["vox_titan_stagger_01", "vox_knight_stagger_01"],
    pitchBase: 1.00,
  }),
  [TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN]: Object.freeze({
    taunt: ["vox_taunt_knight_01", "vox_taunt_knight_02", "vox_assassin_atk_01"],
    attack: ["vox_assassin_atk_01", "vox_assassin_atk_02", "vox_knight_atk_01"],
    heavyAttack: ["vox_assassin_atk_02", "vox_assassin_atk_01"],
    hit: ["vox_assassin_hit_01", "vox_assassin_hit_02"],
    stagger: ["vox_assassin_hit_02", "vox_assassin_hit_01"],
    pitchBase: 1.02,
  }),
  [TITAN_VOCAL_ARCHETYPES.COLOSSUS_BRUTE]: Object.freeze({
    taunt: ["vox_taunt_brute_01", "vox_taunt_brute_02", "vox_taunt_knight_04"],
    attack: ["vox_brute_atk_01", "vox_brute_atk_02", "vox_knight_atk_03"],
    heavyAttack: ["vox_brute_atk_02", "vox_brute_atk_01", "vox_monster_roar_01"],
    hit: ["vox_brute_hit_01", "vox_titan_hit_02", "vox_monster_hit_01"],
    stagger: ["vox_titan_stagger_01", "vox_brute_hit_01", "vox_knight_stagger_01"],
    pitchBase: 0.98,
  }),
  [TITAN_VOCAL_ARCHETYPES.MONSTER]: Object.freeze({
    taunt: ["vox_monster_roar_02", "vox_monster_roar_01", "vox_taunt_brute_01"],
    attack: ["vox_monster_roar_01", "vox_monster_roar_02", "vox_brute_atk_02"],
    heavyAttack: ["vox_monster_roar_02", "vox_monster_roar_01"],
    hit: ["vox_monster_hit_01", "vox_monster_hit_02"],
    stagger: ["vox_monster_hit_02", "vox_monster_roar_02"],
    pitchBase: 0.97,
  }),
  [TITAN_VOCAL_ARCHETYPES.EXO_MECH]: Object.freeze({
    taunt: ["vox_mech_atk_01", "vox_monster_roar_02"],
    attack: ["vox_mech_atk_01", "vox_brute_atk_01"],
    heavyAttack: ["vox_mech_atk_01", "vox_monster_roar_02"],
    hit: ["vox_mech_hit_01", "vox_monster_hit_01"],
    stagger: ["vox_mech_hit_01", "vox_monster_hit_02"],
    pitchBase: 0.98,
  }),
});

export const SIRIS_CUE_POOLS = Object.freeze({
  attack: ["vox_siris_atk_01", "vox_siris_atk_02", "vox_siris_atk_03"],
  heavyAttack: ["vox_siris_heavy_01", "vox_siris_riposte_01", "vox_siris_atk_02"],
  finisher: ["vox_siris_heavy_01", "vox_siris_riposte_01"],
  riposte: ["vox_siris_riposte_01", "vox_siris_heavy_01"],
  dodge: ["vox_siris_dodge_01", "vox_siris_dodge_02"],
  hit: ["vox_siris_hit_01", "vox_siris_hit_02"],
  stagger: ["vox_siris_stagger_01", "vox_siris_hit_02"],
});

export function resolveAnimationVocalEvent(clipName, { isPlayer = true } = {}) {
  const raw = String(clipName || "").trim();
  if (!raw) return null;
  if (/^Dodge_/i.test(raw)) return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_DODGE : null;
  if (/^Combo_Finish_|Finisher|Stab/i.test(raw)) {
    return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_FINISHER : COMBAT_VOCAL_EVENTS.TITAN_HEAVY_ATTACK;
  }
  if (/Riposte/i.test(raw)) return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_RIPOSTE : COMBAT_VOCAL_EVENTS.TITAN_STAGGER;
  if (/Dizzy_Stun|Parry_Staggered|Hit_React_Heavy|Guard_Crush/i.test(raw)) {
    return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_STAGGER : COMBAT_VOCAL_EVENTS.TITAN_STAGGER;
  }
  if (/^Hit_React/i.test(raw)) return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_HIT : COMBAT_VOCAL_EVENTS.TITAN_HIT;
  if (/Helio_Tempest|Hydraulic_Slam|Mirror_Fury|Sky_Cleave|Shield_Bash|Heavy/i.test(raw)) {
    return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK : COMBAT_VOCAL_EVENTS.TITAN_HEAVY_ATTACK;
  }
  if (/^Slash_/i.test(raw)) return isPlayer ? COMBAT_VOCAL_EVENTS.SIRIS_ATTACK : COMBAT_VOCAL_EVENTS.TITAN_ATTACK;
  if (/^Intro_Taunt/i.test(raw)) return isPlayer ? null : COMBAT_VOCAL_EVENTS.TITAN_TAUNT;
  return null;
}

export function getCombatVocalPreloadCueIds(titanSpec = {}) {
  const arch = resolveTitanVocalArchetype(titanSpec);
  const pool = ARCHETYPE_CUE_POOLS[arch] || ARCHETYPE_CUE_POOLS.DEATHLESS_KNIGHT;
  return [
    ...new Set([
      ...pool.taunt,
      ...pool.attack,
      ...pool.heavyAttack,
      ...pool.hit,
      ...pool.stagger,
      ...SIRIS_CUE_POOLS.attack,
      ...SIRIS_CUE_POOLS.heavyAttack,
      ...SIRIS_CUE_POOLS.dodge,
      ...SIRIS_CUE_POOLS.hit,
      ...SIRIS_CUE_POOLS.stagger,
    ]),
  ];
}

const SIRIS_EVENTS_SET = new Set([
  COMBAT_VOCAL_EVENTS.SIRIS_ATTACK,
  COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK,
  COMBAT_VOCAL_EVENTS.SIRIS_FINISHER,
  COMBAT_VOCAL_EVENTS.SIRIS_RIPOSTE,
  COMBAT_VOCAL_EVENTS.SIRIS_DODGE,
  COMBAT_VOCAL_EVENTS.SIRIS_HIT,
  COMBAT_VOCAL_EVENTS.SIRIS_STAGGER,
]);

export class CombatVocalDirector {
  constructor(cooldowns = {}) {
    this.titanGruntCooldownSec = Number(cooldowns.titanGruntSec ?? COMBAT_VOCAL_COOLDOWNS.titanGruntSec);
    this.sirisGruntCooldownSec = Number(cooldowns.sirisGruntSec ?? COMBAT_VOCAL_COOLDOWNS.sirisGruntSec);
    this.sirisDodgeCooldownSec = Number(cooldowns.sirisDodgeSec ?? COMBAT_VOCAL_COOLDOWNS.sirisDodgeSec);
    this.titanTauntCooldownSec = Number(cooldowns.titanTauntSec ?? COMBAT_VOCAL_COOLDOWNS.titanTauntSec);
    this.reset();
  }

  reset() {
    this.lastTitanGruntTime = -999;
    this.lastSirisGruntTime = -999;
    this.lastSirisDodgeTime = -999;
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

    if (SIRIS_EVENTS_SET.has(normEvent)) {
      if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_DODGE) {
        if (!bypassCooldown && nowSec - this.lastSirisDodgeTime < this.sirisDodgeCooldownSec) {
          return { skipped: true, reason: "siris_dodge_cooldown", eventType: normEvent };
        }
        const cueId = this._pickNextFromPool("SIRIS:dodge", SIRIS_CUE_POOLS.dodge);
        const spec = COMBAT_VOCALS_CATALOG[cueId];
        this.lastSirisDodgeTime = nowSec;
        return {
          skipped: false,
          cueId,
          spec,
          eventType: normEvent,
          archetype: "SIRIS",
          isTaunt: false,
          pan: Number.isFinite(opts.pan) ? Number(opts.pan) : spec.defaultPan,
          pitchScale: Number(opts.pitchScale ?? 1.0),
          volume: Number(opts.volume ?? spec.baseGain),
        };
      }

      const isUrgent =
        normEvent === COMBAT_VOCAL_EVENTS.SIRIS_RIPOSTE ||
        normEvent === COMBAT_VOCAL_EVENTS.SIRIS_FINISHER ||
        normEvent === COMBAT_VOCAL_EVENTS.SIRIS_STAGGER;
      const isHit = normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT || normEvent === COMBAT_VOCAL_EVENTS.SIRIS_STAGGER;
      const minGap = isUrgent ? 0.30 : isHit ? this.sirisGruntCooldownSec * 0.60 : this.sirisGruntCooldownSec;
      if (!bypassCooldown && nowSec - this.lastSirisGruntTime < minGap) {
        return { skipped: true, reason: "siris_grunt_cooldown", eventType: normEvent };
      }

      let poolName = "attack";
      if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_STAGGER) poolName = "stagger";
      else if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HIT) poolName = "hit";
      else if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_RIPOSTE) poolName = "riposte";
      else if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_FINISHER) poolName = "finisher";
      else if (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK) poolName = "heavyAttack";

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
        pitchScale: Number(opts.pitchScale ?? (normEvent === COMBAT_VOCAL_EVENTS.SIRIS_HEAVY_ATTACK ? 0.98 : 1.0)),
        volume: Number(opts.volume ?? spec.baseGain),
      };
    }

    const arch = resolveTitanVocalArchetype(opts);
    const archPool = ARCHETYPE_CUE_POOLS[arch] || ARCHETYPE_CUE_POOLS.DEATHLESS_KNIGHT;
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
    const minGap = isStagger ? 0.35 : isHit ? this.titanGruntCooldownSec * 0.65 : this.titanGruntCooldownSec;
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
