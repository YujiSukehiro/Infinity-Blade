/**
 * Infinity Blade (Cycle 39) — Combat Vocals, Grunts, Roars & Mid-Duel Spoken Taunts
 * (`public/js/audio/combat_vocals.js`)
 *
 * Canonical catalog, Titan archetype resolver (covering all 28 Titans & 5 `RIG_CLASSES`),
 * and anti-spam `CombatVocalDirector` for:
 *   1. Mid-Duel Spoken Titan Chats / Taunts (`10` dramatic English lines cloned from cached
 *      human voice actors via `Chatterbox-8bit`, `0` ring-mod):
 *        - `GOD_KING` (`titan_07` Raidriar): 4 imperious lines
 *        - `KNIGHT` (`RIG_A_KNIGHT`, `RIG_C_DUAL`, `titan_08` Archarin, `titan_17` Dark Knight, `titan_21` Kuero): 4 Deathless challenges
 *        - `BRUTE` (`RIG_B_BRUTE`, `RIG_D_GIANT`, `titan_18` Ealoseum, `titan_25` Gortoel): 2 brutal warlord threats
 *   2. Titan Attack Exertion Grunts & Monster/Mech Roars (`8` cues)
 *   3. Titan Pain, Hit, Stagger & Guard-Break Groans (`6` cues)
 *   4. Siris Effort & Pain Grunts (`4` cues)
 *
 * Anti-spam pacing guarantees visceral combat energy without vocal clutter:
 *   - Titan grunts/roars cooldown: `>= 1.15s`
 *   - Siris effort/hit grunts cooldown: `>= 1.10s`
 *   - Mid-duel spoken Titan taunts cooldown: `>= 7.50s` (never overlaps active cutscene VO or another taunt)
 *   - Dedicated `combatVocalGain` bus: short grunts NEVER duck combat music down to 30%!
 */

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
  GOD_KING: "GOD_KING",
  KNIGHT: "KNIGHT",
  BRUTE: "BRUTE",
  MONSTER: "MONSTER",
  MECH: "MECH",
});

export const COMBAT_VOCAL_COOLDOWNS = Object.freeze({
  titanGruntSec: 1.15,
  sirisGruntSec: 1.10,
  titanTauntSec: 7.50,
  hitAfterAttackGraceSec: 0.28,
});

/**
 * 28 Dedicated Combat Vocal `.m4a` Cues (`public/assets/audio/sfx/vox_*.m4a`):
 *   - 10 Spoken Mid-Duel Titan Taunts (`isTaunt: true`)
 *   - 8 Titan Attack Grunts & Monster/Mech Roars
 *   - 6 Titan Hit / Stagger / Break Groans
 *   - 4 Siris Effort & Pain Grunts
 */
export const COMBAT_VOCALS_CATALOG = Object.freeze({
  // --- 1. Raidriar / God King Spoken Mid-Duel Taunts (4) ---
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

  // --- 2. Deathless Knights / Blademasters Spoken Mid-Duel Taunts (4) ---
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

  // --- 3. Brute / Warlord / Giant Spoken Mid-Duel Taunts (2) ---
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

  // --- 4. Titan Attack Exertion Grunts & Monster/Mech Roars (8) ---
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

  // --- 5. Titan Pain / Hit / Stagger / Break Groans (6) ---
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

  // --- 6. Siris Effort & Pain Grunts (4) ---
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
});

/**
 * 4 New Dedicated Heavy Shield & Exploration Footstep `.m4a` Foley Cues
 * (`public/assets/audio/sfx/{shield_block_steel,shield_block_wood,footstep_stone,footstep_wood}.m4a`)
 */
export const HEAVY_FOLEY_CUES = Object.freeze({
  shield_block_steel: Object.freeze({ pitchVar: 0.05, priority: 0.94, kind: "block" }),
  shield_block_wood: Object.freeze({ pitchVar: 0.06, priority: 0.92, kind: "block" }),
  footstep_stone: Object.freeze({ pitchVar: 0.06, priority: 0.72, kind: "footstep_stone" }),
  footstep_wood: Object.freeze({ pitchVar: 0.06, priority: 0.72, kind: "footstep_wood" }),
});

const MONSTER_TITAN_IDS = new Set([
  "titan_09", // Horned Guardian
  "titan_14", // Brute
  "titan_15", // Marrow Fiend
  "titan_22", // Feral Troll
  "titan_23", // Executioner
  "titan_24", // Warden
  "titan_25", // Gortoel
]);

const BRUTE_WARLORD_TITAN_IDS = new Set([
  "titan_10",
  "titan_11",
  "titan_12",
  "titan_13",
  "titan_16",
  "titan_18", // Ealoseum
]);

const MECH_TITAN_IDS = new Set([
  "titan_26", // Iron Golem
  "titan_27", // Plated Golem
  "titan_28", // Zero Mech
]);

/**
 * Maps any of the 28 `enemies_db.js` Titans (or explicit `archetype` / `rigClass`)
 * to one of the 5 canonical `TITAN_VOCAL_ARCHETYPES`.
 */
export function resolveTitanVocalArchetype({ titanId = null, rigClass = null, archetype = null } = {}) {
  if (archetype && TITAN_VOCAL_ARCHETYPES[String(archetype).toUpperCase()]) {
    return TITAN_VOCAL_ARCHETYPES[String(archetype).toUpperCase()];
  }
  const tid = String(titanId || "").trim().toLowerCase();
  const rig = String(rigClass || "").trim().toUpperCase();

  if (tid === "titan_07") return TITAN_VOCAL_ARCHETYPES.GOD_KING;
  if (MECH_TITAN_IDS.has(tid) || rig === "RIG_E_MECH") return TITAN_VOCAL_ARCHETYPES.MECH;
  if (MONSTER_TITAN_IDS.has(tid) || rig === "RIG_D_GIANT") return TITAN_VOCAL_ARCHETYPES.MONSTER;
  if (BRUTE_WARLORD_TITAN_IDS.has(tid) || rig === "RIG_B_BRUTE") return TITAN_VOCAL_ARCHETYPES.BRUTE;
  return TITAN_VOCAL_ARCHETYPES.KNIGHT;
}

const ARCHETYPE_CUE_POOLS = Object.freeze({
  [TITAN_VOCAL_ARCHETYPES.GOD_KING]: Object.freeze({
    taunt: ["vox_taunt_raidriar_01", "vox_taunt_raidriar_02", "vox_taunt_raidriar_03", "vox_taunt_raidriar_04"],
    attack: ["vox_raidriar_atk_01", "vox_raidriar_atk_02", "vox_knight_atk_03"],
    heavyAttack: ["vox_raidriar_atk_02", "vox_raidriar_atk_01"],
    hit: ["vox_titan_hit_03", "vox_titan_hit_02"],
    stagger: ["vox_titan_stagger_01", "vox_titan_hit_03"],
    pitchBase: 0.98,
  }),
  [TITAN_VOCAL_ARCHETYPES.KNIGHT]: Object.freeze({
    taunt: ["vox_taunt_knight_01", "vox_taunt_knight_02", "vox_taunt_knight_03", "vox_taunt_knight_04"],
    attack: ["vox_knight_atk_01", "vox_knight_atk_02", "vox_knight_atk_03"],
    heavyAttack: ["vox_knight_atk_03", "vox_knight_atk_02"],
    hit: ["vox_titan_hit_01", "vox_titan_hit_02", "vox_titan_hit_03"],
    stagger: ["vox_titan_stagger_01", "vox_titan_hit_02"],
    pitchBase: 1.0,
  }),
  [TITAN_VOCAL_ARCHETYPES.BRUTE]: Object.freeze({
    taunt: ["vox_taunt_brute_01", "vox_taunt_brute_02", "vox_taunt_knight_04"],
    attack: ["vox_knight_atk_03", "vox_monster_roar_01", "vox_knight_atk_02"],
    heavyAttack: ["vox_monster_roar_01", "vox_monster_roar_02"],
    hit: ["vox_titan_hit_02", "vox_monster_hit_01", "vox_titan_hit_03"],
    stagger: ["vox_titan_stagger_01", "vox_monster_hit_02"],
    pitchBase: 0.92,
  }),
  [TITAN_VOCAL_ARCHETYPES.MONSTER]: Object.freeze({
    // Non-verbal feral monsters/trolls roar fiercely on taunt triggers; Gortoel/Wardens also mix brute taunts when forced
    taunt: ["vox_monster_roar_02", "vox_monster_roar_01", "vox_taunt_brute_01"],
    attack: ["vox_monster_roar_01", "vox_monster_roar_02"],
    heavyAttack: ["vox_monster_roar_02", "vox_monster_roar_01"],
    hit: ["vox_monster_hit_01", "vox_monster_hit_02"],
    stagger: ["vox_monster_hit_02", "vox_monster_roar_02"],
    pitchBase: 0.88,
  }),
  [TITAN_VOCAL_ARCHETYPES.MECH]: Object.freeze({
    taunt: ["vox_mech_atk_01", "vox_monster_roar_02"],
    attack: ["vox_mech_atk_01", "vox_monster_roar_01"],
    heavyAttack: ["vox_mech_atk_01", "vox_monster_roar_02"],
    hit: ["vox_monster_hit_01", "vox_titan_hit_03"],
    stagger: ["vox_monster_hit_02", "vox_mech_atk_01"],
    pitchBase: 0.86,
  }),
});

const SIRIS_CUE_POOLS = Object.freeze({
  attack: ["vox_siris_atk_01", "vox_siris_atk_02"],
  heavyAttack: ["vox_siris_atk_02", "vox_siris_atk_01"],
  hit: ["vox_siris_hit_01", "vox_siris_hit_02"],
});

/**
 * Returns the list of combat vocal `.m4a` cue IDs relevant for preloading at duel start.
 */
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

/**
 * Stateful anti-spam & non-repeating round-robin selector for combat grunts, roars, and mid-duel taunts.
 */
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

  /**
   * Selects a combat vocal cue or returns `{ skipped: true, reason }` if suppressed by anti-spam rules.
   */
  selectCue(eventType, opts = {}) {
    const nowSec = Number.isFinite(opts.nowSec) ? Number(opts.nowSec) : performance.now() * 0.001;
    const normEvent = String(eventType || "").trim().toUpperCase();
    const forceTaunt = Boolean(opts.forceTaunt);
    const bypassCooldown = Boolean(opts.bypassCooldown);
    const voiceLineActive = Boolean(opts.voiceLineActive);

    // Siris Player Grunts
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

    // Titan Vocals (Taunts, Attacks, Hits, Staggers)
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
      // For feral monsters on non-spoken taunts, filter out spoken English if titanId is a pure beast (`titan_09`, `titan_15`, `titan_22`)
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

    // Suppress grunts while a spoken mid-duel taunt is actively being spoken unless Titan gets staggered/hit hard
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
