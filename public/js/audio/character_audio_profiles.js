import { ITEMS_BY_ID } from "../data/items_db.js";
import { FOES_DB } from "../data/enemies_db.js";
import {
  ARCHETYPE_CUE_POOLS,
  HERO_CUE_POOLS,
  FOE_VOCAL_ARCHETYPES,
  resolveFoeVocalArchetype,
} from "./combat_vocals.js";

const FOES_BY_ID = new Map((FOES_DB || []).map((t) => [String(t.id).toLowerCase(), t]));

export const BESPOKE_WEAPON_AND_FOE_FOLEY_CUES = Object.freeze({
  wpn_swing_light: Object.freeze({ pitchVar: 0.03, priority: 0.86, kind: "whoosh", bus: "combat", sidechainDb: 0 }),
  wpn_swing_heavy: Object.freeze({ pitchVar: 0.03, priority: 0.89, kind: "whoosh_heavy", bus: "combat", sidechainDb: 0 }),
  wpn_hit_slash_light: Object.freeze({ pitchVar: 0.03, priority: 0.90, kind: "hit", bus: "combat", sidechainDb: 0 }),
  wpn_hit_heavy_crush: Object.freeze({ pitchVar: 0.03, priority: 0.94, kind: "finisher_1", bus: "combat", sidechainDb: 0 }),
  wpn_elem_fire: Object.freeze({ pitchVar: 0.03, priority: 0.91, kind: "cast_fire", bus: "combat", sidechainDb: 0 }),
  wpn_elem_ice: Object.freeze({ pitchVar: 0.03, priority: 0.91, kind: "cast_ice", bus: "combat", sidechainDb: 0 }),
  wpn_elem_shock: Object.freeze({ pitchVar: 0.03, priority: 0.91, kind: "cast_shock", bus: "combat", sidechainDb: 0 }),
  titan_swing_colossus: Object.freeze({ pitchVar: 0.03, priority: 0.93, kind: "whoosh_heavy", bus: "combat", sidechainDb: 0 }),
  titan_hit_colossus: Object.freeze({ pitchVar: 0.025, priority: 0.96, kind: "finisher_2", bus: "combat", sidechainDb: 0 }),
  titan_swing_assassin: Object.freeze({ pitchVar: 0.03, priority: 0.89, kind: "whoosh_light", bus: "combat", sidechainDb: 0 }),
  titan_swing_mech: Object.freeze({ pitchVar: 0.025, priority: 0.92, kind: "whoosh_heavy", bus: "combat", sidechainDb: 0 }),
  titan_hit_mech: Object.freeze({ pitchVar: 0.025, priority: 0.95, kind: "finisher_2", bus: "combat", sidechainDb: 0 }),
});

const HEAVY_PROFILES = new Set(["blade_heavy", "axe_cleave", "mace_blunt", "electric_dynamo"]);
const HEAVY_ARCHETYPES = new Set(["axe", "mace", "club", "hammer", "scythe", "greatsword", "heavy", "cleaver"]);
const LIGHT_ARCHETYPES = new Set(["dagger", "rapier", "dual", "light", "estoc"]);

function _lookupWeaponObj(weaponItem) {
  if (!weaponItem) return null;
  if (typeof weaponItem === "string") {
    const id = weaponItem.trim();
    return ITEMS_BY_ID?.get?.(id) || ITEMS_BY_ID?.[id] || { id };
  }
  if (typeof weaponItem === "object") {
    const id = weaponItem.id || weaponItem.weaponId || null;
    const dbEntry = id ? (ITEMS_BY_ID?.get?.(id) || ITEMS_BY_ID?.[id] || null) : null;
    return dbEntry ? { ...dbEntry, ...weaponItem } : weaponItem;
  }
  return null;
}

function _resolveWeaponElementCue(item) {
  if (!item || typeof item !== "object") return null;
  let elemType = null;
  let elemAmt = 1;
  if (item.element && typeof item.element === "object") {
    elemType = item.element.type;
    elemAmt = Number(item.element.amount ?? 1);
  } else if (typeof item.element === "string") {
    elemType = item.element;
  } else if (item.elementType) {
    elemType = item.elementType;
  } else if (Number(item.fire || item.stats?.fire || 0) > 0) {
    elemType = "fire";
  } else if (Number(item.ice || item.stats?.ice || 0) > 0) {
    elemType = "ice";
  } else if (Number(item.shock || item.stats?.shock || 0) > 0) {
    elemType = "shock";
  }
  if (!elemType || !(elemAmt > 0)) return null;
  const norm = String(elemType).trim().toLowerCase();
  if (norm === "fire" || norm === "flame" || norm === "solar") return "wpn_elem_fire";
  if (norm === "ice" || norm === "frost" || norm === "cryo") return "wpn_elem_ice";
  if (norm === "shock" || norm === "lightning" || norm === "electric") return "wpn_elem_shock";
  return null;
}

export function resolvePlayerWeaponAudio(weaponItem = null) {
  const item = _lookupWeaponObj(weaponItem);
  const id = String(item?.id || "").trim().toLowerCase();
  const name = String(item?.name || "").toLowerCase();
  const audioProfile = String(item?.audioProfile || "").toLowerCase();
  const arch = String(item?.visualRecipe?.weaponArchetype || item?.weaponArchetype || "").toLowerCase();
  const bladeProf = String(item?.visualRecipe?.bladeProfile || item?.bladeProfile || "").toLowerCase();
  const width = Number(item?.visualRecipe?.width ?? 0);
  const elementalCue = _resolveWeaponElementCue(item);

  if (id === "wpn_43" || audioProfile === "infinity_blade") {
    return {
      weaponId: id || "wpn_43",
      weaponClass: "INFINITY_RELIC",
      swingCue: "infinity_blade_swing",
      hitCue: "wpn_hit_heavy_crush",
      elementalCue,
      parryCue: "parry_perfect_ring",
    };
  }
  if (id === "wpn_30" || audioProfile === "novelty_balloon") {
    return {
      weaponId: id || "wpn_30",
      weaponClass: "NOVELTY_BALLOON",
      swingCue: "balloon_of_war_squeak",
      hitCue: "balloon_of_war_squeak",
      elementalCue,
      parryCue: "parry_clang",
    };
  }
  if (id === "wpn_20") {
    return {
      weaponId: "wpn_20",
      weaponClass: "LIGHT_AGILE",
      swingCue: "lady_finger_clack",
      hitCue: "lady_finger_clack",
      elementalCue,
      parryCue: "parry_clang",
    };
  }
  if (id === "wpn_35" || audioProfile === "novelty_slap") {
    return {
      weaponId: id || "wpn_35",
      weaponClass: "NOVELTY_SLAP",
      swingCue: "touch_of_death_chime",
      hitCue: "touch_of_death_chime",
      elementalCue,
      parryCue: "parry_clang",
    };
  }

  const combinedText = `${arch} ${bladeProf}`;
  const isHeavy =
    HEAVY_PROFILES.has(audioProfile) ||
    HEAVY_ARCHETYPES.has(arch) ||
    /\b(heavy|axe|cleaver|mace|hammer|club|scythe|greatsword|claymourn|monolith|bludgeon)\b/.test(combinedText) ||
    width >= 0.08;

  if (isHeavy) {
    return {
      weaponId: id || null,
      weaponClass: "HEAVY_CRUSH",
      swingCue: "wpn_swing_heavy",
      hitCue: "wpn_hit_heavy_crush",
      elementalCue,
      parryCue: "parry_clang",
    };
  }

  const isLight =
    LIGHT_ARCHETYPES.has(arch) ||
    /(rapier|estoc|dagger|dual|katana|flamberge|serpentine|scimitar|needle|hawkbill|slither|talon|thorneblade|shiver|ellorium)/.test(
      combinedText
    ) ||
    (width > 0 && width <= 0.056);

  if (isLight) {
    return {
      weaponId: id || null,
      weaponClass: "LIGHT_AGILE",
      swingCue: "wpn_swing_light",
      hitCue: "wpn_hit_slash_light",
      elementalCue,
      parryCue: "parry_clang",
    };
  }

  return {
    weaponId: id || null,
    weaponClass: "STANDARD_SWORD",
    swingCue: "slash_whoosh",
    hitCue: "hit_flesh_armor",
    elementalCue,
    parryCue: "parry_clang",
  };
}

export function resolveFoeActionAudio(foeSpec = null, { isHeavy = false } = {}) {
  let resolved = foeSpec;
  if (typeof foeSpec === "string") {
    const tid = foeSpec.trim().toLowerCase();
    resolved = FOES_BY_ID.get(tid) || { id: tid };
  } else if (foeSpec && typeof foeSpec === "object") {
    const tid = String(foeSpec.id || foeSpec.foeId || "").trim().toLowerCase();
    const dbT = tid ? FOES_BY_ID.get(tid) : null;
    resolved = dbT ? { ...dbT, ...foeSpec } : foeSpec;
  } else {
    resolved = {};
  }

  const tid = String(resolved.id || resolved.foeId || "").trim().toLowerCase();
  const rig = String(resolved.rigClass || "").trim().toUpperCase();
  const name = String(resolved.name || resolved.archetype || "").toLowerCase();
  const vocalArchetype = resolveFoeVocalArchetype({
    foeId: tid,
    rigClass: rig,
    name,
    archetype: resolved.vocalArchetype || null,
  });

  if (tid === "titan_07" || vocalArchetype === FOE_VOCAL_ARCHETYPES.KEEPER) {
    return {
      foeId: tid || "titan_07",
      swingCue: isHeavy ? "infinity_blade_swing" : "titan_whoosh_heavy",
      hitPlayerCue: "wpn_hit_heavy_crush",
      footstepPitch: 0.94,
      vocalArchetype: FOE_VOCAL_ARCHETYPES.KEEPER,
    };
  }

  if (
    rig === "RIG_E_MECH" ||
    tid === "titan_28" ||
    tid === "titan_26" ||
    tid === "titan_27" ||
    tid === "titan_09" ||
    vocalArchetype === FOE_VOCAL_ARCHETYPES.EXO_MECH ||
    /\b(mech|golem|automaton|zero|lamp-engine|buoy-walker|bellman)\b/.test(name)
  ) {
    return {
      foeId: tid || null,
      swingCue: "titan_swing_mech",
      hitPlayerCue: "titan_hit_mech",
      footstepPitch: 0.76,
      vocalArchetype: FOE_VOCAL_ARCHETYPES.EXO_MECH,
    };
  }

  if (
    rig === "RIG_D_GIANT" ||
    tid === "titan_22" ||
    tid === "titan_23" ||
    tid === "titan_24" ||
    tid === "titan_25" ||
    tid === "titan_14" ||
    /\b(colossus|windlass|foreman|stone_sentinel|giant|troll|executioner|warden|tide-ox|mastbreaker|dredger)\b/.test(name)
  ) {
    return {
      foeId: tid || null,
      swingCue: "titan_swing_colossus",
      hitPlayerCue: "titan_hit_colossus",
      footstepPitch: 0.72,
      vocalArchetype,
    };
  }

  if (
    rig === "RIG_C_DUAL" ||
    tid === "titan_02" ||
    tid === "titan_06" ||
    tid === "titan_19" ||
    tid === "titan_20" ||
    tid === "titan_21" ||
    vocalArchetype === FOE_VOCAL_ARCHETYPES.FERAL_ASSASSIN ||
    /(assassin|tallywife|lizardman|sorok|raider_queen|queen|archer|jester|rogue|gaffman|pressed hand|rigger|flenser)/.test(name)
  ) {
    return {
      foeId: tid || null,
      swingCue: "titan_swing_assassin",
      hitPlayerCue: "wpn_hit_slash_light",
      footstepPitch: 1.14,
      vocalArchetype: FOE_VOCAL_ARCHETYPES.FERAL_ASSASSIN,
    };
  }

  const heavyKnight = Boolean(isHeavy || rig === "RIG_B_BRUTE");
  return {
    foeId: tid || null,
    swingCue: heavyKnight ? "titan_whoosh_heavy" : "titan_whoosh_light",
    hitPlayerCue: heavyKnight ? "wpn_hit_heavy_crush" : "hit_flesh_armor",
    footstepPitch: rig === "RIG_B_BRUTE" ? 0.88 : 1.0,
    vocalArchetype,
  };
}

export const NEXTGEN_VOICE_PIPELINE_V44 = Object.freeze({
  version: "v44",
  supportedEngines: Object.freeze(["chatterbox", "qwen3_tts", "csm", "kokoro"]),
  gruntEngine: "tangoflux-v44-lora",
  roleCount: 9,
  voxCueCount: 44,
  voCueCount: 33,
});

export const EXPRESSIVE_VOICE_PIPELINE_V45 = Object.freeze({
  version: "v45",
  prosodyWeights: "kokoro_v45_expressive_weights.safetensors",
  llmConditioningWeights: "nextgen_sota_conditioning_weights.safetensors",
  emotionModes: 7,
  roleCount: 9,
  voCueCount: 33,
  spokenTauntCount: 10,
  maxPitchVar: 0.035,
});

export function resolveCharacterVocalProfile(actorSpec = null) {
  if (!actorSpec || actorSpec === "HERO" || actorSpec?.isPlayer) {
    return {
      archetype: "HERO",
      pitchBase: 1.0,
      maxPitchVar: 0.030,
      pools: HERO_CUE_POOLS,
    };
  }
  const vocalArchetype = resolveFoeVocalArchetype(
    typeof actorSpec === "string" ? { foeId: actorSpec } : actorSpec
  );
  const pool = ARCHETYPE_CUE_POOLS[vocalArchetype] || ARCHETYPE_CUE_POOLS.LAMP_COURT_KNIGHT;
  return {
    archetype: vocalArchetype,
    pitchBase: pool.pitchBase,
    maxPitchVar: 0.035,
    pools: pool,
  };
}
