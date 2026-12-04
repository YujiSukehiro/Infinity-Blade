/**
 * Ebbsworn — Complete 146-Item Canonical Database & 3D Parametric Recipes
 *
 * Canonical ID Contract:
 *   - Weapons (54):  wpn_01 .. wpn_54  (wpn_10 = Keelson, wpn_43 = Dead Reckoning, wpn_44 = Leviathan Tooth)
 *   - Shields (29):  shd_01 .. shd_29  (shd_25 = Leviathan Scale, shd_28 = Tempest, shd_29 = Drowned Porthole)
 *   - Helmets (31):  hlm_01 .. hlm_31  (+ 10 dynamic calendar skins hlm_09_a .. hlm_09_j on Feast-Day Hood)
 *   - Armors  (9):   arm_01 .. arm_09  (models at assets/models/equipment/hero_<id>.glb)
 *   - Rings   (23):  rng_01 .. rng_23  (rng_17 = Leviathan Barb, rng_22 = Thorne, rng_23 = Drowned Hitch)
 *
 * Strict Ebbsworn Rules:
 *   - 100% Sword-and-Shield player stance across all 54 weapons (no Dual/Heavy stances).
 *   - Zero gem slots; deterministic hardcoded stats, elements, resistances, and passive enchantments.
 *   - Sell prices: floor(0.25 * price) unmastered, floor(0.50 * price) mastered.
 */

const ENCHANTMENT_LABELS = {
  gold: ['Gold+', 'Gold++', 'Gold+++', 'Gold++++'],
  goldDrop: ['GoldDrop+', 'GoldDrop++', 'GoldDrop+++', 'GoldDrop++++'],
  lifeDrop: ['LifeDrop+', 'LifeDrop++', 'LifeDrop+++', 'LifeDrop++++'],
  itemDrop: ['ItemDrop+', 'ItemDrop++', 'ItemDrop+++', 'ItemDrop++++'],
  xp: ['XP+', 'XP++', 'XP+++', 'XP++++'],
  xpGain: ['XPGain+', 'XPGain++', 'XPGain+++', 'XPGain++++'],
};

function makeEnchantment(spec) {
  if (!spec) return null;
  const [type, tier] = spec;
  return {
    type,
    tier,
    label: ENCHANTMENT_LABELS[type][tier - 1],
  };
}

function makeUnlock(rule) {
  if (!rule || rule === 'starter') {
    return {
      type: rule === 'starter' ? 'default_starter' : 'store',
      purchasableInStore: true,
      minNgPlus: 0,
      bossId: null,
      requiresSpringTide10: false,
      description: rule === 'starter'
        ? 'Equipped by default at Ebb 1 start; also purchasable in Store if sold.'
        : 'Available in the standard Store.',
    };
  }
  return {
    type: rule.type,
    purchasableInStore: rule.purchasableInStore ?? true,
    minNgPlus: rule.minNgPlus ?? 0,
    bossId: rule.bossId ?? null,
    requiresSpringTide10: Boolean(rule.requiresSpringTide10),
    description: rule.description,
  };
}

const ELEMENT_TRAIL_HEX = {
  fire: '#FF4500',
  ice: '#5CE1E6',
  shock: '#29B6F6',
  poison: '#66FF33',
  light: '#FFF3B0',
  dark: '#8E24AA',
  drain: '#D81B60',
};

function buildWeaponEntry([
  idx, name, patch, price, attack, elemSpec, extraStats, enchSpec, baseMasteryXP, unlockSpec, audioProfile, recipe, description,
]) {
  const id = `wpn_${String(idx).padStart(2, '0')}`;
  const element = elemSpec ? { type: elemSpec[0], amount: elemSpec[1] } : null;
  const stats = {
    health: extraStats?.health ?? 0,
    attack,
    shield: extraStats?.shield ?? 0,
    magic: extraStats?.magic ?? 0,
  };
  const defaultTrailType = recipe.trailType ?? (element ? `element_${element.type}` : 'physical');
  const defaultTrailHex = recipe.trailHex ?? (element ? ELEMENT_TRAIL_HEX[element.type] : '#FF5A1F');

  return {
    id,
    index: idx,
    category: 'weapon',
    slot: 'weapon',
    stance: 'sword_and_shield',
    name,
    patch,
    price,
    sellPriceUnmastered: Math.floor(price * 0.25),
    sellPriceMastered: Math.floor(price * 0.50),
    baseMasteryXP,
    starter: unlockSpec === 'starter',
    unlockRule: makeUnlock(unlockSpec),
    stats,
    element,
    enchantment: makeEnchantment(enchSpec),
    audioProfile,
    modelPath: `assets/models/equipment/${id}.glb`,
    iconPath: `assets/ui/icons/${id}.webp`,
    description,
    visualRecipe: {
      weaponArchetype: recipe.weaponArchetype ?? 'sword',
      bladeProfile: recipe.bladeProfile ?? 'straight_double_edge',
      length: recipe.length ?? 0.96,
      width: recipe.width ?? 0.065,
      thickness: recipe.thickness ?? 0.014,
      curvature: recipe.curvature ?? 0.0,
      serrationCount: recipe.serrationCount ?? 0,
      spineNotches: recipe.spineNotches ?? 0,
      fullerDepth: recipe.fullerDepth ?? 0.004,
      fullerHoles: recipe.fullerHoles ?? [],
      splitCore: Boolean(recipe.splitCore),
      hasKeyholeRing: Boolean(recipe.hasKeyholeRing),
      hasSpinningDynamo: Boolean(recipe.hasSpinningDynamo),
      guardStyle: recipe.guardStyle ?? 'cross_straight',
      guardWidth: recipe.guardWidth ?? 0.22,
      gripStyle: recipe.gripStyle ?? 'leather_cord',
      pommelStyle: recipe.pommelStyle ?? 'wheel',
      metalPalette: {
        primaryHex: recipe.primaryHex ?? '#A8B0B8',
        secondaryHex: recipe.secondaryHex ?? '#5C646D',
        trimHex: recipe.trimHex ?? '#8C734B',
        gripHex: recipe.gripHex ?? '#3D2B1F',
        metallic: recipe.metallic ?? 0.88,
        roughness: recipe.roughness ?? 0.30,
      },
      emissiveHex: recipe.emissiveHex ?? (element ? ELEMENT_TRAIL_HEX[element.type] : '#000000'),
      emissiveIntensity: recipe.emissiveIntensity ?? (element ? 1.35 : 0.0),
      trailType: defaultTrailType,
      trailHex: defaultTrailHex,
      particleEffect: recipe.particleEffect ?? (element ? element.type : 'none'),
      // model-only geometry overrides (tools/mesh_builders/build_weapons.py), when the mesh differs from the class fields
      ...(recipe.meshShape ? { meshShape: { ...recipe.meshShape } } : {}),
    },
  };
}

const RAW_WEAPONS = [
  [1, 'Ship\'s Cutlass', 'v1.0', 320, 4, null, null, null, 640, 'starter', 'blade_standard',
    // meshShape: the model is a short curved ship's cutlass with a knuckle bow, sized to Odalie Renn's animated weapon (grip
    // to tip ~0.75 m, her body's asset.extras.weapons segment); the combat feel / audio class still reads the fields
    // above (a balanced sword), so the starter weapon plays as before
    { bladeProfile: 'arming_fuller', length: 0.94, width: 0.058, guardStyle: 'downturned_iron', primaryHex: '#B4BCC4', secondaryHex: '#6E7680', trimHex: '#596068', roughness: 0.32,
      meshShape: { bladeProfile: 'ship_cutlass', length: 0.64, width: 0.054, curvature: 0.22, guardStyle: 'hooked_knuckle' } },
    'Issue cutlass from the arms chest of the Patient Wren. Short, plain, and still sharp after the reef.'],
  [2, 'Boathook', 'v1.0', 450, 5, null, null, null, 820, null, 'blade_standard',
    { bladeProfile: 'curved_hawkbill', length: 0.88, width: 0.064, curvature: 0.22, guardStyle: 'hooked_knuckle', primaryHex: '#7A8086', secondaryHex: '#3D4247', trimHex: '#9C7A3C', roughness: 0.42 },
    'A beachcomber\'s boathook with the hook ground to an edge. Pulls as well as it cuts.'],
  [3, 'Wrecking Adze', 'v1.0', 570, 4, null, null, ['xpGain', 1], 665, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'bearded_crescent_axe', length: 0.82, width: 0.21, guardStyle: 'axe_collar_runes', primaryHex: '#CD7F32', secondaryHex: '#8B5A2B', trimHex: '#E0A96D', gripHex: '#4A2F1D', emissiveHex: '#FFB74D', emissiveIntensity: 0.35 },
    'A shipwright\'s adze, turned to breaking hulls instead of shaping them.'],
  [4, 'First Light', 'v1.0', 910, 4, ['fire', 1], null, null, 720, null, 'blade_standard',
    { bladeProfile: 'leaf_taper_broadsword', length: 0.98, width: 0.068, guardStyle: 'sunray_swept', primaryHex: '#D8C89E', secondaryHex: '#A67C38', trimHex: '#FFD54F', emissiveHex: '#FF6D00', emissiveIntensity: 1.4 },
    'A lamp-trimmer\'s blade that still holds a little warmth. Carries a first touch of Flare.'],
  [5, 'Shipworm', 'v1.0', 1340, 6, ['ice', 1], null, null, 750, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'jagged_frost_cleaver', length: 0.90, width: 0.24, serrationCount: 5, guardStyle: 'spiked_fluke', primaryHex: '#A5D8E6', secondaryHex: '#5C8294', trimHex: '#E0F7FA', roughness: 0.24, emissiveHex: '#80DEEA', emissiveIntensity: 1.5 },
    'Bored through like old planking and rimed along every hole. Carries Rime.'],
  [6, 'Port and Starboard', 'v1.0', 1950, 6, ['drain', 1], null, null, 800, null, 'blade_standard',
    { bladeProfile: 'twin_parallel_fork', length: 0.96, width: 0.076, splitCore: true, guardStyle: 'horned_crimson', primaryHex: '#585864', secondaryHex: '#2B2530', trimHex: '#880E4F', emissiveHex: '#E91E63', emissiveIntensity: 1.2 },
    'Two blades on one grip, one for each side of the ship. Takes a little back with every cut.'],
  [7, 'Gale Warning', 'v1.0', 2400, 5, ['shock', 4], null, null, 900, null, 'blade_standard',
    { bladeProfile: 'stepped_lightning', length: 1.00, width: 0.066, serrationCount: 4, guardStyle: 'forked_storm_crest', primaryHex: '#90CAF9', secondaryHex: '#1E3A5F', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 1.8 },
    'Storm-signal iron carried by the Corposant Brute. Mast-fire crawls along its edge.'],
  [8, 'Conger', 'v1.0', 2850, 7, ['poison', 3], null, null, 800, null, 'blade_standard',
    { bladeProfile: 'flamberge_serpentine', length: 0.95, width: 0.056, curvature: 0.08, serrationCount: 7, guardStyle: 'coiled_fangs', primaryHex: '#8FA382', secondaryHex: '#3B4D36', trimHex: '#689F38', emissiveHex: '#76FF03', emissiveIntensity: 1.4 },
    'A long, wavy eeling knife gone green at the edge. Carries Verdigris.'],
  [9, 'Articles Signed', 'v1.0', 3600, 10, null, null, ['xpGain', 1], 1000, null, 'blade_standard',
    { bladeProfile: 'squared_ricasso_longsword', length: 1.02, width: 0.068, guardStyle: 'notched_cruciform', primaryHex: '#9EA7B0', secondaryHex: '#4B525A', trimHex: '#7D848C', gripHex: '#7B1FA2', roughness: 0.28 },
    'The Shingle-Picker\'s working blade. Every wrecker signs the articles; this is the pen.'],
  [10, 'Keelson', 'v1.0', 4000, 12, null, null, null, 1800, null, 'blade_heavy',
    { bladeProfile: 'notched_broadsword', length: 1.08, width: 0.088, thickness: 0.018, spineNotches: 3, guardStyle: 'heavy_cruciform', guardWidth: 0.27, primaryHex: '#C4CCD4', secondaryHex: '#373D44', trimHex: '#8D959E', roughness: 0.26 },
    'A length of keel timber shod in iron. Heavy enough to stave a boat.'],
  [11, 'Ripsaw Strake', 'v1.0', 5400, 8, ['poison', 4], null, ['xpGain', 2], 1500, null, 'blade_heavy',
    { bladeProfile: 'serrated_butcher_cleaver', length: 0.92, width: 0.095, serrationCount: 9, guardStyle: 'industrial_knuckle', primaryHex: '#545B52', secondaryHex: '#2A2E29', trimHex: '#558B2F', roughness: 0.48, emissiveHex: '#64DD17', emissiveIntensity: 1.2 },
    'A plank-saw with half its teeth and all of its rot. The Stevedores favour it.'],
  [12, 'Flare Iron', 'v1.0', 5500, 11, ['fire', 2], null, null, 1900, null, 'blade_standard',
    { bladeProfile: 'molten_saber', length: 0.98, width: 0.066, curvature: 0.12, guardStyle: 'swept_flame_wings', primaryHex: '#4A4E59', secondaryHex: '#26282E', trimHex: '#CD7F32', emissiveHex: '#FF5722', emissiveIntensity: 1.7 },
    'A signal-flare bracket hammered into a sabre. Burns red-lead.'],
  [13, 'Reckoner', 'v1.0', 6600, 12, null, { health: 5, shield: 4, magic: 2 }, null, 2000, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'flanged_gothic_mace', length: 0.86, width: 0.16, serrationCount: 8, guardStyle: 'collar_ring', primaryHex: '#4F545C', secondaryHex: '#282B30', trimHex: '#7A7F87', roughness: 0.40 },
    'A counting-house weight on a haft. What it strikes is entered as paid.'],
  [14, 'Maul of the Maud Ellory', 'v1.0', 7500, 10, ['shock', 4], null, null, 2200, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'block_capacitor_mace', length: 0.88, width: 0.18, guardStyle: 'electrum_collar', primaryHex: '#D4AF37', secondaryHex: '#6D5824', trimHex: '#90CAF9', emissiveHex: '#00E5FF', emissiveIntensity: 1.6 },
    'The bell-buoy clapper off the Maud Ellory, still ringing with corposant.'],
  [15, 'Whalerib', 'v1.1', 8200, 15, null, null, null, 2400, null, 'blade_standard',
    { bladeProfile: 'organic_spine_rib', length: 1.00, width: 0.075, curvature: 0.10, serrationCount: 11, guardStyle: 'vertebra_horns', primaryHex: '#EAE3D2', secondaryHex: '#9C8B72', trimHex: '#6E1E1E', metallic: 0.15, roughness: 0.58 },
    'The Ballast-Bearer\'s blade: a single whale rib scraped to an edge.'],
  [16, 'Rip Current', 'v1.0', 9600, 13, ['drain', 5], null, null, 2900, null, 'blade_standard',
    { bladeProfile: 'shark_gill_cutlass', length: 0.96, width: 0.072, curvature: 0.18, serrationCount: 6, guardStyle: 'wave_shell', primaryHex: '#2C5E8A', secondaryHex: '#18344E', trimHex: '#CFD8DC', emissiveHex: '#EC407A', emissiveIntensity: 1.45 },
    'A cutlass with a raked back-edge that drags as it leaves. It takes more than it gives.'],
  [17, 'Night Watch', 'v1.0', 11400, 14, ['ice', 2], null, null, 2200, null, 'blade_standard',
    { bladeProfile: 'serrated_glacier_broadsword', length: 1.02, width: 0.074, serrationCount: 6, guardStyle: 'bat_wing_frost', primaryHex: '#E1F5FE', secondaryHex: '#1A237E', trimHex: '#80DEEA', emissiveHex: '#4DD0E1', emissiveIntensity: 1.55 },
    'The Rime Brute\'s blade, cold as the middle watch. Frost follows the cut.'],
  [18, 'Marlinspike', 'v1.0', 11420, 12, ['fire', 3], null, null, 2600, null, 'blade_standard',
    { bladeProfile: 'predator_jaw_serrated', length: 1.00, width: 0.072, curvature: 0.10, serrationCount: 8, guardStyle: 'split_fang_jaw', primaryHex: '#3E2723', secondaryHex: '#B71C1C', trimHex: '#FF8F00', emissiveHex: '#FFAB00', emissiveIntensity: 1.8 },
    'The Flare Brute\'s spike, forged long and kept hot.'],
  [19, 'Urchin', 'v1.0', 13000, 3, ['drain', 30], null, null, 7777, null, 'blade_standard',
    { bladeProfile: 'briar_rapier', length: 1.04, width: 0.046, serrationCount: 14, guardStyle: 'interlocking_thorns', primaryHex: '#3A2E39', secondaryHex: '#1E1620', trimHex: '#880E4F', emissiveHex: '#F50057', emissiveIntensity: 2.1 },
    'A thin dark blade grown over with spines. Whatever it pricks, it keeps.'],
  [20, 'Fid and Needle', 'v1.2', 14900, 18, ['drain', 2], null, null, 4200, null, 'blade_standard',
    { bladeProfile: 'needle_estoc', length: 1.05, width: 0.036, guardStyle: 'swept_basket_filigree', primaryHex: '#ECEFF1', secondaryHex: '#B0BEC5', trimHex: '#F48FB1', roughness: 0.18, trailType: 'rainbow_hearts', trailHex: '#FF80AB', particleEffect: 'hearts_rainbow' },
    'A sailmaker\'s fid ground to a point. Small holes, patiently made.'],
  [21, 'Corposant Rod', 'v1.1', 15800, 15, ['shock', 4], null, null, 3800, null, 'blade_standard',
    { bladeProfile: 'zigzag_thunderbolt', length: 0.98, width: 0.062, serrationCount: 4, guardStyle: 'copper_coil', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#D87A3B', emissiveHex: '#00E5FF', emissiveIntensity: 1.75 },
    'A lightning rod pulled from a masthead and carried by the Lantern-Jacks.'],
  [22, 'Grapnel', 'v1.0', 17500, 20, null, null, null, 4400, null, 'blade_heavy',
    { bladeProfile: 'heavy_war_cleaver', length: 1.02, width: 0.086, guardStyle: 'triple_beast_talon', primaryHex: '#52575D', secondaryHex: '#2B2E33', trimHex: '#787E85', roughness: 0.42 },
    'The Figurehead-Bearer\'s boarding iron. Three flukes, one purpose.'],
  [23, 'Lee Shore', 'v1.0', 19360, 1, null, null, ['xpGain', 3], 9900, null, 'blade_standard',
    { bladeProfile: 'fractured_relic_broken', length: 0.78, width: 0.068, spineNotches: 6, guardStyle: 'corroded_cross', primaryHex: '#6D5849', secondaryHex: '#4A382B', trimHex: '#8C6239', metallic: 0.55, roughness: 0.72 },
    'A relic blade eaten by a century of salt. It knows where ships end.'],
  [24, 'False Bearing', 'v1.1', 21540, 22, null, null, null, 3900, null, 'blade_standard',
    { bladeProfile: 'asymmetric_backspur_saber', length: 0.99, width: 0.066, curvature: 0.16, spineNotches: 2, guardStyle: 'offset_duelist', primaryHex: '#D6DCE2', secondaryHex: '#59636E', trimHex: '#795548', gripHex: '#5D4037', roughness: 0.20 },
    'A Pressed Hand\'s sabre, bent a few degrees off true so it never lands where it points.'],
  [25, 'Wick-Trimmer', 'v1.0', 24200, 14, ['poison', 4], null, null, 3600, null, 'blade_standard',
    { bladeProfile: 'faceted_prism_longsword', length: 1.00, width: 0.064, guardStyle: 'tarnished_silver_crown', primaryHex: '#A5D6A7', secondaryHex: '#2E7D32', trimHex: '#B0BEC5', metallic: 0.65, roughness: 0.14, emissiveHex: '#69F0AE', emissiveIntensity: 1.5 },
    'Lamp-room shears taken apart and carried long. The Verdigris Brute\'s green edge.'],
  [26, 'Brightwater Steel', 'v1.0', 29200, 24, null, null, null, 3600, null, 'blade_standard',
    { bladeProfile: 'scimitar_s_curve', length: 0.97, width: 0.062, curvature: 0.20, fullerHoles: [0.014, 0.012, 0.010], guardStyle: 'swept_finger_loop', primaryHex: '#E6DEC8', secondaryHex: '#9E947A', trimHex: '#C5B358', roughness: 0.18 },
    'Paired officer\'s steel off the Brightwater, worn by the Riggers. True swords are rare here.'],
  [27, 'Cross-Staff', 'v1.0', 32100, 26, null, null, null, 3000, null, 'blade_standard',
    { bladeProfile: 'split_rail_hex_nodes', length: 1.03, width: 0.072, splitCore: true, guardStyle: 'architectural_hex', primaryHex: '#CFD8DC', secondaryHex: '#37474F', trimHex: '#80DEEA', emissiveHex: '#E0F7FA', emissiveIntensity: 0.85 },
    'A navigator\'s cross-staff with both vanes sharpened. It measures the distance exactly.'],
  [28, 'Deepline', 'v1.0', 36600, 18, ['shock', 8], null, null, 3600, null, 'electric_dynamo',
    { weaponArchetype: 'club', bladeProfile: 'dynamo_cage_bludgeon', length: 0.94, width: 0.20, hasSpinningDynamo: true, guardStyle: 'industrial_flange', primaryHex: '#454B52', secondaryHex: '#B87333', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 2.2 },
    'The Lamp-Engine\'s sounding weight on its chain, humming with corposant.'],
  [29, 'Slow Match', 'v1.1', 40000, 20, ['fire', 8], null, null, 5600, null, 'blade_heavy',
    { bladeProfile: 'volcanic_slag_fissure', length: 1.02, width: 0.078, serrationCount: 7, guardStyle: 'horned_magma', primaryHex: '#2D2424', secondaryHex: '#5C2A1E', trimHex: '#FF6F00', roughness: 0.52, emissiveHex: '#FF3D00', emissiveIntensity: 2.1 },
    'A length of gunner\'s slow match cast in iron. It never quite goes out.'],
  [30, 'Bladder Buoy', 'v1.3', 45000, 2, ['drain', 40], null, null, 4000, null, 'novelty_balloon',
    { weaponArchetype: 'novelty', bladeProfile: 'twisted_balloon_sword', length: 0.95, width: 0.082, guardStyle: 'balloon_loops', pommelStyle: 'balloon_knot', primaryHex: '#FF1744', secondaryHex: '#F50057', trimHex: '#FF4081', gripHex: '#D50000', metallic: 0.05, roughness: 0.12, trailType: 'rainbow_hearts', trailHex: '#FF4081', particleEffect: 'hearts_rainbow' },
    'A red net-float on a stick. It squeaks. It should not hurt this much.'],
  [31, 'Capstan Bar', 'v1.0', 45200, 30, null, null, null, 3400, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'salvaged_cogwheel_axe', length: 0.96, width: 0.26, serrationCount: 10, guardStyle: 'bolted_boiler_plate', primaryHex: '#6E655F', secondaryHex: '#3E3733', trimHex: '#8D6E63', roughness: 0.55 },
    'A capstan bar the length of a mast stub, as the Tide-Ox carries it.'],
  [32, 'Long Watch', 'v1.0', 61500, 25, ['drain', 15], null, null, 5800, null, 'blade_heavy',
    { bladeProfile: 'obsidian_blood_channel', length: 1.08, width: 0.080, splitCore: true, fullerHoles: [0.020, 0.018, 0.016], guardStyle: 'swept_bat_horns', primaryHex: '#221F2B', secondaryHex: '#121017', trimHex: '#6A1B9A', roughness: 0.24, emissiveHex: '#D500F9', emissiveIntensity: 1.85 },
    'The Shingle Reeve\'s own blade. It has stood every watch since the first wreck.'],
  [33, 'Rime Edge', 'v1.1', 74300, 24, ['ice', 10], null, null, 6400, null, 'blade_heavy',
    { bladeProfile: 'arctic_ice_monolith', length: 1.06, width: 0.086, serrationCount: 5, guardStyle: 'glacier_shards', primaryHex: '#B3E5FC', secondaryHex: '#0288D1', trimHex: '#E1F5FE', metallic: 0.35, roughness: 0.16, emissiveHex: '#40C4FF', emissiveIntensity: 1.9 },
    'A slab of sea ice that will not melt, bound to a grip with frozen rope.'],
  [34, 'Flensing Pair', 'v1.0', 92400, 28, ['shock', 10], null, null, 5400, null, 'blade_standard',
    { bladeProfile: 'sleek_circuit_alloy', length: 1.04, width: 0.064, guardStyle: 'forked_energy_prongs', primaryHex: '#B0C4DE', secondaryHex: '#2C3E50', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.95 },
    'Twin whaler\'s blades. They open a hull or a coat with the same stroke, and spark where they cross.'],
  [35, 'Last Sounding', 'v1.2', 100500, 10, null, null, null, 14200, null, 'novelty_slap',
    { weaponArchetype: 'novelty', bladeProfile: 'severed_god_finger', length: 0.92, width: 0.13, guardStyle: 'gilded_cuff_collar', primaryHex: '#9E9E9E', secondaryHex: '#757575', trimHex: '#D4AF37', metallic: 0.08, roughness: 0.68 },
    'A sounding-lead on a stiffened line. The last depth anyone called aboard the Wren.'],
  [36, 'Rivet Hammer', 'v1.0', 122050, 34, ['dark', 6], null, null, 6900, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'spiked_furnace_cage', length: 0.96, width: 0.22, serrationCount: 12, guardStyle: 'cast_iron_ring', primaryHex: '#2C262D', secondaryHex: '#1A161B', trimHex: '#5E35B1', roughness: 0.46, emissiveHex: '#7C4DFF', emissiveIntensity: 1.65 },
    'The Hatchwarden\'s hammer, black from the forge and darker in use.'],
  [37, 'Gaff of the Cormorant', 'v1.1', 158000, 32, ['poison', 12], null, null, 8800, null, 'blade_standard',
    { bladeProfile: 'corroded_plague_scimitar', length: 0.99, width: 0.068, curvature: 0.19, spineNotches: 4, guardStyle: 'pitted_bronze_crescent', primaryHex: '#6D7258', secondaryHex: '#3B3E2F', trimHex: '#8BC34A', roughness: 0.48, emissiveHex: '#76FF03', emissiveIntensity: 1.9 },
    'A fishing gaff off the Cormorant, green to the socket.'],
  [38, 'Fog Answer', 'v1.3', 199990, 40, null, null, null, 8200, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'spiked_driftwood_club', length: 0.95, width: 0.16, serrationCount: 10, guardStyle: 'iron_band_wrap', primaryHex: '#6D5C4D', secondaryHex: '#3E332A', trimHex: '#90A4AE', metallic: 0.25, roughness: 0.62, emissiveHex: '#81D4FA', emissiveIntensity: 0.65 },
    'A driftwood club bound in iron. When a horn sounds in fog, this is what answers.'],
  [39, 'Anchor Fluke', 'v1.3', 205000, 40, ['poison', 6], null, null, 8350, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'mandible_molar_cleaver', length: 0.94, width: 0.17, curvature: 0.14, serrationCount: 8, guardStyle: 'bone_hinge', primaryHex: '#D7CCC8', secondaryHex: '#4E342E', trimHex: '#558B2F', metallic: 0.30, roughness: 0.54, emissiveHex: '#76FF03', emissiveIntensity: 1.35 },
    'One fluke of a broken anchor on a short haft, crusted with something that festers.'],
  [40, 'Cook\'s Cleaver', 'v1.2', 265000, 42, ['light', 8], null, null, 9800, null, 'blade_standard',
    { bladeProfile: 'radiant_solar_edge', length: 1.02, width: 0.066, guardStyle: 'noble_white_gold', primaryHex: '#FFFDF7', secondaryHex: '#E6C675', trimHex: '#FFD54F', roughness: 0.14, emissiveHex: '#FFF59D', emissiveIntensity: 2.3 },
    'The galley cleaver of the Patient Wren. The only blade on the Stack that carries Beacon.'],
  [41, 'Hoarfrost Tiller', 'v1.3', 365000, 12, ['ice', 48], null, null, 7400, null, 'blade_standard',
    { bladeProfile: 'cryocrystal_needle', length: 1.04, width: 0.048, guardStyle: 'frost_snowflake_crown', primaryHex: '#E0F7FA', secondaryHex: '#00ACC1', trimHex: '#B2EBF2', metallic: 0.30, roughness: 0.10, emissiveHex: '#18FFFF', emissiveIntensity: 2.4 },
    'A tiller bar frozen white from end to end. It steers straight into Rime.'],
  [42, 'Skipping Stone', 'v1.4', 400000, 80, null, { health: 10, shield: 12, magic: 20 }, null, 7500, null, 'blade_heavy',
    { bladeProfile: 'faceted_angular_alloy', length: 1.03, width: 0.076, guardStyle: 'counterweight_angled', primaryHex: '#CFD8DC', secondaryHex: '#607D8B', trimHex: '#FFD54F', roughness: 0.20 },
    'A flat basalt blade, balanced for everything and best at nothing.'],
  [43, 'Dead Reckoning', 'v1.0', 514900, 200, null, null, null, 15000,
    { type: 'boss_kill_store', bossId: 'foe_07', purchasableInStore: true, description: 'Unlocked for purchase in the Store (514,900 Gold) after defeating The Keeper of the False Light; opens the NODE_14A Tide Door.' },
    'relic_blade',
    {
      bladeProfile: 'relic_split_taper',
      length: 1.14,
      width: 0.092,
      thickness: 0.016,
      splitCore: true,
      hasKeyholeRing: true,
      fullerHoles: [0.028, 0.022, 0.017, 0.011, 0.009, 0.007],
      guardStyle: 'four_point_keyhole',
      guardWidth: 0.25,
      gripStyle: 'rhombus_cutout_wrap',
      pommelStyle: 'circuit_ring',
      primaryHex: '#D8E0E8',
      secondaryHex: '#7A5C43',
      trimHex: '#9FA8DA',
      gripHex: '#262930',
      metallic: 0.94,
      roughness: 0.16,
      emissiveHex: '#00D8FF',
      emissiveIntensity: 1.65,
      trailType: 'relic_blue',
      trailHex: '#00D8FF',
      particleEffect: 'quantum_sparks',
    },
    'A prism splintered from the great lens and bound to a grip. It fits the Tide Door, and it cuts what the Light has touched.'],
  [44, 'Leviathan Tooth', 'v1.2', 620000, 160, ['fire', 100], null, null, 27500,
    { type: 'boss_drop_free', bossId: 'foe_18', purchasableInStore: false, description: 'Guaranteed free drop upon defeating the Briner in the Brine Cistern (NODE_17).' },
    'blade_heavy',
    { bladeProfile: 'draconic_scalloped_wing', length: 1.10, width: 0.088, curvature: 0.09, serrationCount: 7, guardStyle: 'dragon_wings', primaryHex: '#2B2121', secondaryHex: '#8E2424', trimHex: '#D4AF37', roughness: 0.26, emissiveHex: '#FF3D00', emissiveIntensity: 2.5 },
    'Left in the Brine Cistern by the Briner. A tooth as long as an arm, and warm.'],
  [45, 'Quicksilver', 'v1.4', 645000, 170, ['dark', 100], null, null, 14800, null, 'blade_standard',
    { bladeProfile: 'folded_katana', length: 1.06, width: 0.044, curvature: 0.15, guardStyle: 'circular_tsuba', gripStyle: 'silk_tsuka_ito', primaryHex: '#F5F7FA', secondaryHex: '#90A4AE', trimHex: '#263238', gripHex: '#1A1A1A', roughness: 0.10, emissiveHex: '#AA00FF', emissiveIntensity: 2.1 },
    'The Tallywife\'s own tally hook, bright as a coin. It falls where the dark is.'],
  [46, 'Verdigris Sickle', 'v1.4', 945000, 140, ['poison', 160], null, null, 6500, null, 'axe_cleave',
    { weaponArchetype: 'scythe', bladeProfile: 'mantis_reaper_sickle', length: 1.02, width: 0.22, curvature: 0.36, serrationCount: 5, guardStyle: 'chitin_carapace', primaryHex: '#6D6846', secondaryHex: '#333924', trimHex: '#7CB342', roughness: 0.36, emissiveHex: '#76FF03', emissiveIntensity: 2.3 },
    'Hooked copper sickles the Flensers carry in pairs, rotted green and sharper for it.'],
  [47, 'Press-Gang Hook', 'v1.2', 991000, 100, ['drain', 120], null, null, 12500, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'horned_ram_skull_cleaver', length: 1.00, width: 0.20, serrationCount: 6, guardStyle: 'gold_horn_crown', primaryHex: '#3B2F2F', secondaryHex: '#1F1717', trimHex: '#D4AF37', roughness: 0.32, emissiveHex: '#F50057', emissiveIntensity: 2.2 },
    'The Briner\'s cask hook. It has dragged more people than barrels.'],
  [48, 'Halcyon Debt', 'v1.4', 1004250, 170, ['ice', 230], null, null, 10900, null, 'blade_heavy',
    { bladeProfile: 'arctic_rune_greatsword', length: 1.08, width: 0.082, guardStyle: 'ice_crown_horns', primaryHex: '#E3F2FD', secondaryHex: '#1565C0', trimHex: '#80D8FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 2.45 },
    'The great blade off the Halcyon Debt, rimed to the hilt. The debt was never calm.'],
  [49, 'Driftwood Knee', 'v1.4', 1245000, 190, ['fire', 190], null, null, 12500, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'knotted_ember_root_club', length: 0.98, width: 0.21, serrationCount: 9, guardStyle: 'bark_knot', primaryHex: '#2B211E', secondaryHex: '#4E342E', trimHex: '#FF6D00', metallic: 0.12, roughness: 0.70, emissiveHex: '#FF3D00', emissiveIntensity: 2.5 },
    'A ship\'s knee of driftwood that has been burning slowly for years.'],
  [50, 'Iron Margaret', 'v1.3', 1250400, 190, null, { health: 20, shield: 30, magic: 16 }, null, 12500, null, 'blade_heavy',
    { bladeProfile: 'power_sword_symmetrical', length: 1.09, width: 0.086, guardStyle: 'stepped_twin_forks', guardWidth: 0.26, primaryHex: '#ECEFF1', secondaryHex: '#90A4AE', trimHex: '#FFD54F', roughness: 0.15 },
    'Broad plain steel off the Iron Margaret. No element, no tricks, a great deal of iron.'],
  [51, 'Basalt Splinter', 'v1.2', 1338000, 180, ['shock', 170], null, null, 45000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering the Next Moon after defeating the Bellman & the Cantor.' },
    'blade_heavy',
    { bladeProfile: 'hooked_volcanic_glass', length: 1.07, width: 0.084, serrationCount: 8, guardStyle: 'jagged_obsidian_hooks', primaryHex: '#141419', secondaryHex: '#2B1B3D', trimHex: '#7C4DFF', metallic: 0.45, roughness: 0.08, emissiveHex: '#00E5FF', emissiveIntensity: 2.35 },
    'A six-sided splinter of the Stack itself, alive with corposant.'],
  [52, 'Lens Sliver', 'v1.2', 1845000, 190, ['shock', 200], null, null, 7100,
    { type: 'ng_plus_2', minNgPlus: 2, purchasableInStore: true, description: 'Unlocked in Store upon reaching NewGame++ (Cycle 2).' },
    'blade_standard',
    { bladeProfile: 'crystal_illuminatus_splinter', length: 1.06, width: 0.070, serrationCount: 5, guardStyle: 'minimal_emitter_collar', primaryHex: '#B2EBF2', secondaryHex: '#7E57C2', trimHex: '#ECEFF1', metallic: 0.35, roughness: 0.08, emissiveHex: '#00E5FF', emissiveIntensity: 2.6 },
    'A sliver of lamp glass from the lantern room. Light goes in one side and lightning comes out the other.'],
  [53, 'Bellman\'s Clapper', 'v1.2', 2490000, 195, ['drain', 250], null, null, 65100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering the Next Moon after defeating the Bellman.' },
    'blade_heavy',
    { bladeProfile: 'scifi_ceramic_panel', length: 1.12, width: 0.088, splitCore: true, guardStyle: 'angular_mech_handguard', primaryHex: '#F5F7FA', secondaryHex: '#546E7A', trimHex: '#00E5FF', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.5 },
    'Fathom Nine\'s bell clapper. Every stroke takes something away.'],
  [54, 'Drowned Clapper', 'v1.2', 2495000, 199, ['dark', 301], null, null, 100000,
    { type: 'spring_tide_10', requiresSpringTide10: true, purchasableInStore: true, description: 'Loaned during Spring Tides (-1 to -10); permanently unlocked in Store after reaching Spring Tide -10.' },
    'blade_heavy',
    { bladeProfile: 'scifi_ceramic_panel', length: 1.12, width: 0.088, splitCore: true, guardStyle: 'angular_mech_handguard', primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.20, emissiveHex: '#AA00FF', emissiveIntensity: 2.8 },
    'The same clapper after a season on the seabed, crusted and faintly lit. Nothing on the Stack hits harder.'],
];

export const WEAPONS = Object.freeze(RAW_WEAPONS.map(buildWeaponEntry));

function buildShieldEntry([
  idx, name, patch, price, shieldStat, attackStat, resistances, enchSpec, baseMasteryXP, unlockSpec, recipe, description,
]) {
  const id = `shd_${String(idx).padStart(2, '0')}`;
  return {
    id,
    index: idx,
    category: 'shield',
    slot: 'shield',
    name,
    patch,
    price,
    sellPriceUnmastered: Math.floor(price * 0.25),
    sellPriceMastered: Math.floor(price * 0.50),
    baseMasteryXP,
    starter: unlockSpec === 'starter',
    unlockRule: makeUnlock(unlockSpec),
    stats: {
      health: 0,
      attack: attackStat ?? 0,
      shield: shieldStat,
      magic: 0,
    },
    resistances: Object.freeze([...resistances]),
    enchantment: makeEnchantment(enchSpec),
    modelPath: `assets/models/equipment/${id}.glb`,
    iconPath: `assets/ui/icons/${id}.webp`,
    description,
    visualRecipe: {
      shieldShape: recipe.shieldShape ?? 'kite',
      width: recipe.width ?? 0.58,
      height: recipe.height ?? 0.78,
      curvature: recipe.curvature ?? 0.16,
      rimThickness: recipe.rimThickness ?? 0.028,
      bossStyle: recipe.bossStyle ?? 'domed_iron',
      reliefMotif: recipe.reliefMotif ?? 'plain',
      spikeCount: recipe.spikeCount ?? 0,
      cutoutCount: recipe.cutoutCount ?? 0,
      metalPalette: {
        primaryHex: recipe.primaryHex ?? '#8D949C',
        secondaryHex: recipe.secondaryHex ?? '#4B5158',
        trimHex: recipe.trimHex ?? '#B08D57',
        metallic: recipe.metallic ?? 0.85,
        roughness: recipe.roughness ?? 0.34,
      },
      emissiveHex: recipe.emissiveHex ?? '#000000',
      emissiveIntensity: recipe.emissiveIntensity ?? 0.0,
    },
  };
}

const RAW_SHIELDS = [
  [1, 'Hatch Cover', 'v1.0', 60, 9, 0, [], null, 600, 'starter',
    { shieldShape: 'round_targe', width: 0.62, height: 0.62, reliefMotif: 'oak_planks', primaryHex: '#7A5230', secondaryHex: '#5C3D22', trimHex: '#5E656B', metallic: 0.20, roughness: 0.68 },
    'A hatch cover off the Patient Wren with a rope grip. It kept the sea out once.'],
  [2, 'Scuttle Plate', 'v1.0', 200, 10, 0, [], null, 1420, null,
    { shieldShape: 'heater', width: 0.58, height: 0.74, reliefMotif: 'crossed_iron_bars', primaryHex: '#6E757C', secondaryHex: '#42474D', trimHex: '#8C949C', roughness: 0.44 },
    'A battered iron scuttle plate, as the Chainwardens carry.'],
  [3, 'Barrel Head', 'v1.0', 960, 8, 0, [], ['xpGain', 1], 2000, null,
    { shieldShape: 'notched_buckler', width: 0.60, height: 0.60, spikeCount: 8, reliefMotif: 'gear_teeth_runes', primaryHex: '#4A4E54', secondaryHex: '#2B2E33', trimHex: '#A67C38', roughness: 0.46 },
    'The Figurehead-Bearer\'s buckler: a cask head banded in iron.'],
  [4, 'Lee Board', 'v1.0', 1720, 14, 0, [], null, 2000, null,
    { shieldShape: 'sleek_kite', width: 0.56, height: 0.84, reliefMotif: 'faceted_obsidian', primaryHex: '#22242A', secondaryHex: '#121318', trimHex: '#68707A', roughness: 0.18 },
    'A tarred lee board cut down to arm size. The Shingle Reeve carries its twin.'],
  [5, 'Scapula', 'v1.1', 4920, 12, 0, ['fire', 'ice'], null, 2200, null,
    { shieldShape: 'ribcage_oval', width: 0.62, height: 0.80, spikeCount: 6, reliefMotif: 'horned_skull_ribs', primaryHex: '#E5DEC9', secondaryHex: '#4E3B31', trimHex: '#9C8A70', metallic: 0.15, roughness: 0.58 },
    'The Ballast-Bearer\'s shield: a whale\'s shoulder blade on a rope strap.'],
  [6, 'Storm Shutter', 'v1.0', 7940, 16, 0, ['shock'], null, 2600, null,
    { shieldShape: 'tower_kite', width: 0.64, height: 0.88, reliefMotif: 'norse_thunder_cross', primaryHex: '#3B5998', secondaryHex: '#90A4AE', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 0.6 },
    'A lantern-room storm shutter carried by the Signal Brutes. Turns weather and signals alike.'],
  [7, 'Deadlight', 'v1.2', 9700, 15, 0, ['poison'], null, 3000, null,
    { shieldShape: 'heraldic_heater', width: 0.58, height: 0.76, reliefMotif: 'central_spine_ridge', primaryHex: '#78827A', secondaryHex: '#464F48', trimHex: '#8C8853', roughness: 0.34 },
    'A Pressed Hand\'s shield: an iron deadlight from a cabin window, still hinged.'],
  [8, 'Binnacle Lid', 'v1.0', 11900, 22, 0, [], null, 3100, null,
    { shieldShape: 'teardrop_lames', width: 0.58, height: 0.86, reliefMotif: 'interlocking_lames', primaryHex: '#9EA7B0', secondaryHex: '#5D4037', trimHex: '#C0C8D0', roughness: 0.28 },
    'A brass binnacle cover pieced out with copper scraps. The compass under it is long gone.'],
  [9, 'Harbour Seal', 'v1.0', 14600, 18, 0, ['ice', 'shock', 'poison'], null, 3200, null,
    { shieldShape: 'hexagonal_tactical', width: 0.60, height: 0.78, reliefMotif: 'tri_ward_nodes', primaryHex: '#B0BEC5', secondaryHex: '#455A64', trimHex: '#80DEEA', emissiveHex: '#4DD0E1', emissiveIntensity: 0.9 },
    'A harbourmaster\'s great seal plate. Turns three signals.'],
  [10, 'Reflector Dish', 'v1.0', 16500, 20, 0, ['fire', 'ice'], null, 4200, null,
    { shieldShape: 'fluted_kite', width: 0.58, height: 0.82, reliefMotif: 'silver_filigree', primaryHex: '#ECEFF1', secondaryHex: '#B0BEC5', trimHex: '#CFD8DC', roughness: 0.12 },
    'A polished lamp reflector on a strap. The Cantor wears one behind her head.'],
  [11, 'Port Lamp', 'v1.0', 23500, 21, 0, ['fire', 'ice', 'shock'], null, 4400, null,
    { shieldShape: 'royal_teardrop', width: 0.58, height: 0.84, reliefMotif: 'faceted_ruby_core', primaryHex: '#B71C1C', secondaryHex: '#880E4F', trimHex: '#FFD54F', metallic: 0.70, roughness: 0.14, emissiveHex: '#FF1744', emissiveIntensity: 0.85 },
    'The red glass of a port running lamp in a brass frame.'],
  [12, 'Heliograph', 'v1.0', 31200, 25, 0, ['shock', 'poison'], null, 6200, null,
    { shieldShape: 'pointed_oval_sunburst', width: 0.60, height: 0.90, cutoutCount: 6, reliefMotif: 'radiating_sunburst', primaryHex: '#E6D2A2', secondaryHex: '#CFD8DC', trimHex: '#D4AF37', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.1 },
    'The Keeper\'s hand lens in its brass shutter frame. It answers light with light.'],
  [13, 'Ice Fender', 'v1.0', 43000, 28, 0, ['ice'], null, 5600, null,
    { shieldShape: 'jagged_glacier_slab', width: 0.64, height: 0.84, spikeCount: 5, reliefMotif: 'glacial_ice', primaryHex: '#B3E5FC', secondaryHex: '#0288D1', trimHex: '#CFD8DC', metallic: 0.35, roughness: 0.14, emissiveHex: '#40C4FF', emissiveIntensity: 1.2 },
    'A slab of unmelting ice hung in rope like a ship\'s fender.'],
  [14, 'Bulkhead', 'v1.0', 60100, 50, 0, [], ['xpGain', 1], 9400, null,
    { shieldShape: 'tower_scutum', width: 0.72, height: 0.98, curvature: 0.24, reliefMotif: 'petrified_stone_grain', primaryHex: '#7D746D', secondaryHex: '#4E4844', trimHex: '#54595E', metallic: 0.30, roughness: 0.62 },
    'A section of bulkhead, door-sized and door-thick.'],
  [15, 'Rudder Blade', 'v1.2', 71500, 32, 0, ['ice', 'shock'], null, 6360, null,
    { shieldShape: 'nordic_round_kite', width: 0.64, height: 0.76, reliefMotif: 'norse_knotwork', primaryHex: '#5D4037', secondaryHex: '#90A4AE', trimHex: '#B0BEC5', metallic: 0.55, roughness: 0.38 },
    'Half a rudder in oak and iron, carried by the Lantern-Jacks.'],
  [16, 'Sternboard of the Constant Anne', 'v1.2', 82000, 36, 0, ['fire', 'shock'], ['xpGain', 3], 12000, null,
    { shieldShape: 'winged_crest', width: 0.60, height: 0.84, reliefMotif: 'swept_wings_conduit', primaryHex: '#CD9B5A', secondaryHex: '#B0BEC5', trimHex: '#FFD54F', emissiveHex: '#FFB300', emissiveIntensity: 1.0 },
    'The name-board off the stern of the Constant Anne. Her letters still show.'],
  [17, 'Figurehead\'s Face', 'v1.2', 104300, 40, 0, ['fire', 'dark'], null, 9200, null,
    { shieldShape: 'coffin_pavise', width: 0.58, height: 0.88, spikeCount: 10, reliefMotif: 'iron_maiden_visage', primaryHex: '#373740', secondaryHex: '#1C1C22', trimHex: '#8E8E99', roughness: 0.32 },
    'The face of a figurehead, split from the rest and blackened with tar.'],
  [18, 'Ensign Board', 'v1.2', 145200, 44, 0, ['fire', 'ice', 'poison'], null, 9100, null,
    { shieldShape: 'round_convex_disc', width: 0.66, height: 0.66, curvature: 0.22, bossStyle: 'embossed_star', reliefMotif: 'concentric_rings', primaryHex: '#B71C1C', secondaryHex: '#ECEFF1', trimHex: '#1565C0', roughness: 0.20 },
    'A round signal board, its painted rings weathered to rust.'],
  [19, 'Sharkjaw', 'v1.2', 172800, 50, 0, ['poison'], null, 11200, null,
    { shieldShape: 'fanged_maw', width: 0.64, height: 0.80, spikeCount: 12, reliefMotif: 'beast_jaws', primaryHex: '#3E453B', secondaryHex: '#1E241C', trimHex: '#9CCC65', emissiveHex: '#76FF03', emissiveIntensity: 1.15 },
    'A shark\'s jaw wired open across an iron plate.'],
  [20, 'Split Keel', 'v1.2', 198400, 48, 0, ['fire', 'ice', 'dark'], null, 9940, null,
    { shieldShape: 'bifurcated_twin_prong', width: 0.64, height: 0.90, cutoutCount: 2, reliefMotif: 'demon_hoof_split', primaryHex: '#4A1C1C', secondaryHex: '#1B181F', trimHex: '#8D6E63', emissiveHex: '#FF5252', emissiveIntensity: 0.8 },
    'Two lengths of a broken keel, charred and bolted side by side.'],
  [21, 'Great Wheel', 'v1.2', 242000, 52, 0, ['shock', 'poison', 'dark'], null, 10000, null,
    { shieldShape: 'imperial_pavise', width: 0.68, height: 0.92, reliefMotif: 'eagle_laurels', primaryHex: '#8D6E3F', secondaryHex: '#42464D', trimHex: '#D4AF37', roughness: 0.28 },
    'A ship\'s wheel filled in with bronze plate. It steers nothing now.'],
  [22, 'Turtleback', 'v1.2', 450000, 60, 0, [], null, 14800, null,
    { shieldShape: 'domed_carapace', width: 0.70, height: 0.82, curvature: 0.32, reliefMotif: 'hex_tortoise_scutes', primaryHex: '#556B2F', secondaryHex: '#333D29', trimHex: '#8D7B58', metallic: 0.45, roughness: 0.42 },
    'A sea-turtle shell, old and very hard.'],
  [23, 'Relit Lamp', 'v1.2', 502000, 54, 0, ['fire', 'light', 'dark'], null, 20350, null,
    { shieldShape: 'phoenix_wings', width: 0.66, height: 0.90, reliefMotif: 'rising_phoenix_crest', primaryHex: '#ECEFF1', secondaryHex: '#37474F', trimHex: '#FFD54F', roughness: 0.16, emissiveHex: '#FFE082', emissiveIntensity: 1.0 },
    'An Iron Guard signal plate, shaped like a flame that has caught again.'],
  [24, 'Basalt Hex', 'v1.3', 556400, 60, 0, ['light'], null, 26450, null,
    { shieldShape: 'hexagon_matrix', width: 0.66, height: 0.78, reliefMotif: 'honeycomb_energy_cells', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#FFF59D', roughness: 0.18, emissiveHex: '#FFF59D', emissiveIntensity: 1.3 },
    'One six-sided column cap from the Stack, faced with lamp glass.'],
  [25, 'Leviathan Scale', 'v1.2', 610000, 65, 0, ['fire', 'shock', 'drain'], null, 21500,
    { type: 'boss_drop_free', bossId: 'foe_25', purchasableInStore: false, description: 'Guaranteed free drop upon defeating the Windlass in the Windlass Pit (NODE_16).' },
    { shieldShape: 'dragon_skull_crest', width: 0.68, height: 0.90, spikeCount: 8, reliefMotif: 'horned_dragon_cranium', primaryHex: '#3E2723', secondaryHex: '#D7CCC8', trimHex: '#FF6F00', metallic: 0.35, roughness: 0.45, emissiveHex: '#FF3D00', emissiveIntensity: 1.2 },
    'Left in the Windlass Pit by Hob Capstan. A single scale, broad as a door.'],
  [26, 'Boiler Door', 'v1.3', 750000, 70, 20, [], null, 36000, null,
    { shieldShape: 'smelter_slab', width: 0.68, height: 0.88, spikeCount: 6, reliefMotif: 'furnace_grate_vents', primaryHex: '#3E3A39', secondaryHex: '#211E1E', trimHex: '#FF6D00', roughness: 0.50, emissiveHex: '#FF5722', emissiveIntensity: 1.4 },
    'A boiler door, the grate still glowing.'],
  [27, 'Furnace Grate', 'v1.2', 760750, 72, 0, ['shock', 'light', 'dark'], null, 30500, null,
    { shieldShape: 'volcanic_kite', width: 0.66, height: 0.92, reliefMotif: 'magma_fissure_gold', primaryHex: '#D4AF37', secondaryHex: '#211D1D', trimHex: '#FFAB00', roughness: 0.22, emissiveHex: '#FF6D00', emissiveIntensity: 1.5 },
    'The Briner\'s own grate: black iron with fire behind it.'],
  [28, 'Bellman\'s Porthole', 'v1.2', 1420600, 80, 0, ['shock', 'light', 'drain'], null, 10100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering the Next Moon after defeating the Bellman.' },
    { shieldShape: 'scifi_riot_panel', width: 0.68, height: 0.94, cutoutCount: 4, reliefMotif: 'reactive_armor_chevrons', primaryHex: '#F5F7FA', secondaryHex: '#546E7A', trimHex: '#00E5FF', roughness: 0.18, emissiveHex: '#00E5FF', emissiveIntensity: 1.7 },
    'The third porthole of Fathom Nine\'s helmet. The strongest shield on the Stack.'],
  [29, 'Drowned Porthole', 'v1.2', 1450600, 25, 25, [], null, 25000,
    { type: 'spring_tide_10', requiresSpringTide10: true, purchasableInStore: true, description: 'Loaned during Spring Tides (-1 to -10); permanently unlocked in Store after reaching Spring Tide -10.' },
    { shieldShape: 'scifi_riot_panel', width: 0.68, height: 0.94, cutoutCount: 4, reliefMotif: 'reactive_armor_chevrons', primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.20, emissiveHex: '#FF1744', emissiveIntensity: 1.9 },
    'The same porthole after a season on the seabed, crusted and faintly lit.'],
];

export const SHIELDS = Object.freeze(RAW_SHIELDS.map(buildShieldEntry));

export const HOLIDAY_HELM_VARIANTS = Object.freeze([
  { id: 'hlm_09_a', code: '09-A', name: 'Rimed', season: 'Winter', startMonth: 1, startDay: 1, endMonth: 1, endDay: 31, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'icicle_crown', primaryHex: '#B3E5FC', secondaryHex: '#E1F5FE', emissiveHex: '#80D8FF', modelPath: 'assets/models/equipment/hlm_09_a.glb', iconPath: 'assets/ui/icons/hlm_09_a.webp', description: 'A steel cap rimed over and hung with icicles, for the dead of winter.' },
  { id: 'hlm_09_b', code: '09-B', name: 'Sweetheart Knot', season: "Valentine's Day", startMonth: 2, startDay: 1, endMonth: 2, endDay: 21, stats: { health: 0, attack: 0, shield: 0, magic: 2 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'cherub_wings_heart', primaryHex: '#F48FB1', secondaryHex: '#FFD54F', emissiveHex: '#FF4081', modelPath: 'assets/models/equipment/hlm_09_b.glb', iconPath: 'assets/ui/icons/hlm_09_b.webp', description: 'A rose-and-gold hood tied with a true-lover\'s knot.' },
  { id: 'hlm_09_c', code: '09-C', name: 'Greenweed', season: "St. Patrick's Day", startMonth: 2, startDay: 22, endMonth: 3, endDay: 22, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'shamrock_tophat', primaryHex: '#2E7D32', secondaryHex: '#FFD54F', emissiveHex: '#69F0AE', modelPath: 'assets/models/equipment/hlm_09_c.glb', iconPath: 'assets/ui/icons/hlm_09_c.webp', description: 'A green hood crested with sea-clover and a brass buckle.' },
  { id: 'hlm_09_d', code: '09-D', name: 'Gull\'s Egg', season: 'Easter', startMonth: 3, startDay: 23, endMonth: 4, endDay: 30, stats: { health: 0, attack: 0, shield: 2, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'bunny_ears', primaryHex: '#F8BBD0', secondaryHex: '#B2EBF2', emissiveHex: '#FFF59D', modelPath: 'assets/models/equipment/hlm_09_d.glb', iconPath: 'assets/ui/icons/hlm_09_d.webp', description: 'A speckled egg-dome hood with two tall white feathers.' },
  { id: 'hlm_09_e', code: '09-E', name: 'Spring Tide', season: 'Spring', startMonth: 5, startDay: 1, endMonth: 6, endDay: 14, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'blooming_vines', primaryHex: '#66BB6A', secondaryHex: '#F48FB1', emissiveHex: '#B9F6CA', modelPath: 'assets/models/equipment/hlm_09_e.glb', iconPath: 'assets/ui/icons/hlm_09_e.webp', description: 'A hood plated in new leaves and thrift blossom.' },
  { id: 'hlm_09_f', code: '09-F', name: 'Midsummer Glare', season: 'Summer', startMonth: 6, startDay: 15, endMonth: 8, endDay: 31, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'solar_spikes', primaryHex: '#FFB300', secondaryHex: '#E65100', emissiveHex: '#FFD54F', modelPath: 'assets/models/equipment/hlm_09_f.glb', iconPath: 'assets/ui/icons/hlm_09_f.webp', description: 'A bronze hood ringed with sun rays, for the longest day.' },
  { id: 'hlm_09_g', code: '09-G', name: 'Tarpaulin', season: 'Football Season', startMonth: 9, startDay: 1, endMonth: 9, endDay: 30, stats: { health: 0, attack: 0, shield: 2, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'gridiron_stripes', primaryHex: '#6D4C41', secondaryHex: '#B0BEC5', emissiveHex: '#000000', modelPath: 'assets/models/equipment/hlm_09_g.glb', iconPath: 'assets/ui/icons/hlm_09_g.webp', description: 'A stitched tarpaulin hood with a steel face-guard, for the autumn games.' },
  { id: 'hlm_09_h', code: '09-H', name: 'Corpse-Candle', season: 'Halloween', startMonth: 10, startDay: 1, endMonth: 10, endDay: 31, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'pumpkin_stem', primaryHex: '#EF6C00', secondaryHex: '#2E7D32', emissiveHex: '#FFEA00', modelPath: 'assets/models/equipment/hlm_09_h.glb', iconPath: 'assets/ui/icons/hlm_09_h.webp', description: 'A carved gourd hood with a candle burning behind the eyes.' },
  { id: 'hlm_09_i', code: '09-I', name: 'Harvest Catch', season: 'Thanksgiving', startMonth: 11, startDay: 1, endMonth: 11, endDay: 30, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'turkey_plumage', primaryHex: '#8D6E63', secondaryHex: '#D84315', emissiveHex: '#FFB74D', modelPath: 'assets/models/equipment/hlm_09_i.glb', iconPath: 'assets/ui/icons/hlm_09_i.webp', description: 'A buckled hat with a crest of autumn feathers, for the harvest landing.' },
  { id: 'hlm_09_j', code: '09-J', name: 'Yule Lantern', season: 'Christmas', startMonth: 12, startDay: 1, endMonth: 12, endDay: 31, stats: { health: 0, attack: 0, shield: 0, magic: 2 }, enchantment: makeEnchantment(['itemDrop', 2]), helmCrest: 'santa_pom_hat', primaryHex: '#C62828', secondaryHex: '#FAFAFA', emissiveHex: '#FFCDD2', modelPath: 'assets/models/equipment/hlm_09_j.glb', iconPath: 'assets/ui/icons/hlm_09_j.webp', description: 'A red wool cap trimmed white over a steel visor, for the Yule lamp-lighting.' },
]);

function buildHelmetEntry([
  idx, name, patch, price, statSpec, enchSpec, baseMasteryXP, unlockSpec, recipe, description,
]) {
  const id = `hlm_${String(idx).padStart(2, '0')}`;
  return {
    id,
    index: idx,
    category: 'helmet',
    slot: 'helmet',
    name,
    patch,
    price,
    sellPriceUnmastered: Math.floor(price * 0.25),
    sellPriceMastered: Math.floor(price * 0.50),
    baseMasteryXP,
    starter: unlockSpec === 'starter',
    unlockRule: makeUnlock(unlockSpec),
    stats: {
      health: statSpec?.health ?? 0,
      attack: statSpec?.attack ?? 0,
      shield: statSpec?.shield ?? 0,
      magic: statSpec?.magic ?? 0,
    },
    enchantment: makeEnchantment(enchSpec),
    isDynamicHolidayHelm: idx === 9,
    holidayVariants: idx === 9 ? HOLIDAY_HELM_VARIANTS : null,
    modelPath: `assets/models/equipment/${id}.glb`,
    iconPath: `assets/ui/icons/${id}.webp`,
    description,
    visualRecipe: {
      helmArchetype: recipe.helmArchetype ?? 'close_helm',
      visorStyle: recipe.visorStyle ?? 't_slit',
      helmCrest: recipe.helmCrest ?? 'none',
      spireCount: recipe.spireCount ?? 0,
      hornStyle: recipe.hornStyle ?? 'none',
      wingScale: recipe.wingScale ?? 0.0,
      faceless: Boolean(recipe.faceless),
      metalPalette: {
        primaryHex: recipe.primaryHex ?? '#9EA7B0',
        secondaryHex: recipe.secondaryHex ?? '#545D66',
        trimHex: recipe.trimHex ?? '#A68958',
        metallic: recipe.metallic ?? 0.88,
        roughness: recipe.roughness ?? 0.28,
      },
      emissiveHex: recipe.emissiveHex ?? '#000000',
      emissiveIntensity: recipe.emissiveIntensity ?? 0.0,
    },
  };
}

const RAW_HELMETS = [
  [1, 'Watch Cap', 'v1.0', 210, { health: 2 }, ['lifeDrop', 1], 180, 'starter',
    { helmArchetype: 'close_helm', visorStyle: 'hinged_t_slit', primaryHex: '#AEB6BF', secondaryHex: '#5D656E', roughness: 0.30 },
    'A knitted watch cap from the Wren\'s slop chest, lined with a steel bowl.'],
  [2, 'Brass Sou\'wester', 'v1.0', 360, { attack: 1 }, ['gold', 1], 920, null,
    { helmArchetype: 'barbute', visorStyle: 'y_slot', helmCrest: 'sagittal_ridge', primaryHex: '#D4AF37', secondaryHex: '#997A15', trimHex: '#FFE082', roughness: 0.18 },
    'A sou\'wester beaten out of brass sheet. Sheds rain and blades.'],
  [3, 'Riveted Hood', 'v1.0', 420, { shield: 4 }, ['itemDrop', 1], 1200, null,
    { helmArchetype: 'crowned_sallet', visorStyle: 'narrow_slits', spireCount: 5, helmCrest: 'brow_crown_tines', primaryHex: '#3B3F45', secondaryHex: '#22252A', trimHex: '#7A828A', roughness: 0.34 },
    'A Shingle-Picker\'s riveted iron hood, with a row of nail heads along the crown.'],
  [4, 'Binnacle Hood', 'v1.0', 900, { health: 1, shield: 2 }, ['xpGain', 1], 2800, null,
    { helmArchetype: 'executioner_cage', visorStyle: 'iron_grate', hornStyle: 'cheek_spikes', primaryHex: '#595E63', secondaryHex: '#2E3136', roughness: 0.44 },
    'A compass housing worn over the head, with slits cut to see by.'],
  [5, 'Foghorn', 'v1.0', 1350, null, ['goldDrop', 1], 1500, null,
    { helmArchetype: 'horned_skull', visorStyle: 'skull_sockets', hornStyle: 'wide_bull_horns', primaryHex: '#8A929A', secondaryHex: '#464B50', trimHex: '#C4BBA8', roughness: 0.36 },
    'The Figurehead-Bearer\'s hood: a brass foghorn worn mouth-forward.'],
  [6, 'Slate Bonnet', 'v1.0', 1500, { health: 2 }, ['gold', 1], 2600, null,
    { helmArchetype: 'armet', visorStyle: 'hawk_beak', primaryHex: '#4A6FA5', secondaryHex: '#283E5E', trimHex: '#CFD8DC', roughness: 0.22 },
    'The Cantor\'s rain bonnet in blued steel, peaked like a gull\'s beak.'],
  [7, 'Lamp Cage', 'v1.0', 1800, { health: 3 }, ['lifeDrop', 1], 1200, null,
    { helmArchetype: 'winged_war_helm', visorStyle: 'open_jaw_nasal', helmCrest: 'feathered_wings', wingScale: 1.0, primaryHex: '#CD9B4A', secondaryHex: '#8D5B24', trimHex: '#FFD54F', roughness: 0.24 },
    'An iron lantern cage for a helmet, with the wings of its bracket left on.'],
  [8, 'Bollard', 'v1.0', 2700, { health: 4 }, ['xp', 1], 3600, null,
    { helmArchetype: 'crusader_greathelm', visorStyle: 'cross_slits', primaryHex: '#7D858D', secondaryHex: '#474D54', trimHex: '#C5A059', roughness: 0.32 },
    'A mooring bollard, hollowed out. Nothing shifts it.'],
  [9, 'Feast-Day Hood', 'v1.1', 3000, { magic: 2 }, ['itemDrop', 2], 1000, null,
    { helmArchetype: 'holiday_dynamic', visorStyle: 'festive_knight', helmCrest: 'santa_pom_hat', primaryHex: '#C62828', secondaryHex: '#FAFAFA', trimHex: '#FFD54F', roughness: 0.35 },
    'A hood that changes with the coastal feast days: ten forms across the year, each with its own small blessing.'],
  [10, 'Gilded Figurehead', 'v1.0', 4500, { attack: 2 }, ['gold', 2], 3600, null,
    { helmArchetype: 'royal_mask', visorStyle: 'sculpted_face', helmCrest: 'sun_filigree', primaryHex: '#FFD700', secondaryHex: '#C59B27', trimHex: '#FFF59D', roughness: 0.14 },
    'A figurehead\'s gilded face worn as a mask. Her expression does not change.'],
  [11, 'Tarred Cowl', 'v1.0', 4550, { shield: 4 }, ['itemDrop', 2], 3600, null,
    { helmArchetype: 'obsidian_crown', visorStyle: 'glowing_shadow_slits', spireCount: 2, hornStyle: 'tall_demon_spires', primaryHex: '#18181E', secondaryHex: '#0D0D12', trimHex: '#4A148C', roughness: 0.22, emissiveHex: '#9C27B0', emissiveIntensity: 1.2 },
    'The Shingle Reeve\'s cowl of tarred rope, with two marlinspikes thrust up through it.'],
  [12, 'Cutwater', 'v1.0', 4620, null, ['goldDrop', 2], 3600, null,
    { helmArchetype: 'murmillo_gladiator', visorStyle: 'twin_perf_grille', helmCrest: 'high_dorsal_box', primaryHex: '#B8860B', secondaryHex: '#5D4037', trimHex: '#D4AF37', roughness: 0.30 },
    'A bow plate bent round the head, sharp at the brow.'],
  [13, 'Crew Mask', 'v1.0', 10500, { shield: 6 }, ['gold', 3], 5360, null,
    { helmArchetype: 'centurion_plate', visorStyle: 'cheekguard_t', helmCrest: 'transverse_centurion', primaryHex: '#606870', secondaryHex: '#373D42', trimHex: '#D4AF37', roughness: 0.26 },
    'The plain plate mask every boarding crew is issued. Salvage sticks to whoever wears it.'],
  [14, 'Deadeye', 'v1.0', 11800, { health: 6 }, ['lifeDrop', 2], 3600, null,
    { helmArchetype: 'skull_visage', visorStyle: 'hollow_orbits', helmCrest: 'cranium_rivets', primaryHex: '#6E7378', secondaryHex: '#2B2E30', trimHex: '#9EA4AA', roughness: 0.42 },
    'A helmet carved like a rigging deadeye: three holes and a grin.'],
  [15, 'Lookout\'s Eye', 'v1.0', 14350, null, ['itemDrop', 2], 4200, null,
    { helmArchetype: 'norse_spectacle', visorStyle: 'spectacle_runes', wingScale: 0.65, helmCrest: 'valkyrie_wings', primaryHex: '#4F565E', secondaryHex: '#2D3238', trimHex: '#B0BEC5', roughness: 0.34 },
    'The Stevedores\' spectacle helm, ringed round the eyes like a spyglass.'],
  [16, 'Knot Crown', 'v1.1', 19500, { magic: 6 }, ['itemDrop', 3], 5040, null,
    { helmArchetype: 'arcane_circlet', visorStyle: 'open_circlet_cheeks', spireCount: 3, primaryHex: '#B0BEC5', secondaryHex: '#1E3A5F', trimHex: '#FFD54F', emissiveHex: '#00E5FF', emissiveIntensity: 1.5 },
    'A circlet of tied wind-knots in steel wire. Good for the lamp-trimmer\'s eye.'],
  [17, 'Eel Hood', 'v1.0', 23000, null, ['lifeDrop', 2], 4300, null,
    { helmArchetype: 'cobra_armet', visorStyle: 'fang_slit', helmCrest: 'cobra_hood_scales', primaryHex: '#4E6E4E', secondaryHex: '#2B3D2B', trimHex: '#A67C38', roughness: 0.26 },
    'Overlapping eel-skin scales in green and bronze.'],
  [18, 'Basalt Cap', 'v1.0', 28200, { health: 6, attack: 4 }, ['xp', 2], 9999, null,
    { helmArchetype: 'dreadnought_close', visorStyle: 'angled_slit', primaryHex: '#3B5959', secondaryHex: '#203333', trimHex: '#80CBC4', roughness: 0.24 },
    'A cap cut from Stack basalt, grey-green and very heavy.'],
  [19, 'Harbourmaster\'s Brim', 'v1.1', 37900, { attack: 4, shield: 4 }, ['gold', 2], 5800, null,
    { helmArchetype: 'praetorian_crest', visorStyle: 'imperial_slit', helmCrest: 'bladed_mohawk_sweep', primaryHex: '#CFD8DC', secondaryHex: '#546E7A', trimHex: '#FFD54F', roughness: 0.20 },
    'A Pressed Hand\'s prize: a harbourmaster\'s steel brim with a tall crest.'],
  [20, 'Kelp Veil', 'v1.1', 62100, { attack: 9 }, ['xp', 3], 6400, null,
    { helmArchetype: 'tactical_angular', visorStyle: 'v_visor_glow', primaryHex: '#546E7A', secondaryHex: '#263238', trimHex: '#CFD8DC', emissiveHex: '#40C4FF', emissiveIntensity: 1.1 },
    'A narrow-slit helm hung with dried kelp. Whoever wears it learns quickly.'],
  [21, 'Mutineer\'s Scarf', 'v1.2', 98100, { attack: 8, shield: 6 }, ['xpGain', 1], 7500, null,
    { helmArchetype: 'duelist_mask', visorStyle: 'fencing_mesh', helmCrest: 'asymmetric_side_fin', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#D4AF37', roughness: 0.22 },
    'A half-mask and scarf in silvered mail, worn on one side only.'],
  [22, 'Crab Shell', 'v1.1', 124900, { health: 8, magic: 4 }, ['lifeDrop', 2], 7800, null,
    { helmArchetype: 'samurai_kabuto', visorStyle: 'oni_mempo', hornStyle: 'crescent_kuwagata', primaryHex: '#37474F', secondaryHex: '#7B1FA2', trimHex: '#D4AF37', roughness: 0.24 },
    'A Lantern-Jack\'s helm built up from crab carapace, with flared neck plates.'],
  [23, 'Lens Hood', 'v1.0', 148100, { attack: 10, shield: 8 }, ['gold', 2], 8500, null,
    { helmArchetype: 'keeper_crown', visorStyle: 'faceless_v_fluted', helmCrest: 'triple_crown_spires', spireCount: 3, faceless: true, primaryHex: '#E6D5AC', secondaryHex: '#212429', trimHex: '#FFF3D1', metallic: 0.92, roughness: 0.16 },
    'The Keeper\'s lens-crown: a ring of prism segments that throws moving bars of light.'],
  [24, 'Dark Lantern', 'v1.2', 152350, { attack: 12 }, ['lifeDrop', 2], 12000, null,
    { helmArchetype: 'stealth_cowl', visorStyle: 'obsidian_seam', primaryHex: '#1C222B', secondaryHex: '#0F1318', trimHex: '#4FC3F7', roughness: 0.28, emissiveHex: '#00E5FF', emissiveIntensity: 0.95 },
    'An Iron Guard hood in matt black, built like a shuttered lantern.'],
  [25, 'Urchin Crown', 'v1.2', 192400, null, ['xpGain', 3], 18250, null,
    { helmArchetype: 'demon_coronet', visorStyle: 'ember_slits', spireCount: 6, hornStyle: 'ring_of_demon_horns', primaryHex: '#3E1C1C', secondaryHex: '#1A0D0D', trimHex: '#B71C1C', emissiveHex: '#FF3D00', emissiveIntensity: 1.5 },
    'A dark coronet ringed with six upright spines.'],
  [26, 'Keeper\'s Circlet', 'v1.2', 475800, { health: 10, magic: 10 }, ['gold', 2], 21300, null,
    { helmArchetype: 'sovereign_greathelm', visorStyle: 'royal_cross', spireCount: 4, helmCrest: 'fleur_de_lis_crown', primaryHex: '#ECEFF1', secondaryHex: '#90A4AE', trimHex: '#FFD700', roughness: 0.14 },
    'A white steel helm with a brass lamp-ring set round the brow.'],
  [27, 'Bosun\'s Cap', 'v1.3', 495200, { shield: 16 }, ['goldDrop', 2], 22320, null,
    { helmArchetype: 'aero_speed_helm', visorStyle: 'horizontal_optic_strip', helmCrest: 'swept_aero_fins', primaryHex: '#B0BEC5', secondaryHex: '#37474F', trimHex: '#00E5FF', emissiveHex: '#00E5FF', emissiveIntensity: 1.3 },
    'A close cap swept back to a point. The bosun was always first up the rigging.'],
  [28, 'Capstan Head', 'v1.3', 620000, { attack: 20 }, ['gold', 3], 32000, null,
    { helmArchetype: 'juggernaut_dreadnought', visorStyle: 'armored_bunker_slit', hornStyle: 'jaw_tusks', primaryHex: '#606770', secondaryHex: '#2F343A', trimHex: '#D4AF37', roughness: 0.30 },
    'A capstan drum-head worn whole, bar sockets and all.'],
  [29, 'Prize-Master\'s Hat', 'v1.3', 675000, { health: 16, shield: 8 }, ['xp', 3], 28500, null,
    { helmArchetype: 'warlord_hussar', visorStyle: 'fierce_t_visor', hornStyle: 'swept_cheek_wings', wingScale: 1.15, primaryHex: '#454D57', secondaryHex: '#23282E', trimHex: '#FFD54F', roughness: 0.22 },
    'A Prize-Master\'s tricorn of tarred canvas over steel, wide at the cheek.'],
  [30, 'Bellman\'s Dome', 'v1.2', 980750, { health: 6, shield: 15 }, ['itemDrop', 4], 54000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ (pairs with Fathom Nine Dress).' },
    { helmArchetype: 'scifi_exo_helm', visorStyle: 'sealed_hud_optics', faceless: true, primaryHex: '#F5F7FA', secondaryHex: '#455A64', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.85 },
    'Fathom Nine\'s riveted copper helmet: three portholes, one lit.'],
  [31, 'Drowned Dome', 'v1.2', 1075000, { attack: 25 }, ['lifeDrop', 2], 75000,
    { type: 'spring_tide_10', requiresSpringTide10: true, purchasableInStore: true, description: 'Loaned during Spring Tides (-1 to -10); permanently unlocked in Store after reaching Spring Tide -10.' },
    { helmArchetype: 'scifi_exo_helm', visorStyle: 'sealed_hud_optics', faceless: true, primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.1 },
    'The same dome after a season on the seabed, crusted and faintly lit.'],
];

export const HELMETS = Object.freeze(RAW_HELMETS.map(buildHelmetEntry));

function buildArmorEntry([
  idx, name, patch, price, healthStat, attackStat, enchSpec, baseMasteryXP, unlockSpec, recipe, description,
]) {
  const id = `arm_${String(idx).padStart(2, '0')}`;
  return {
    id,
    index: idx,
    category: 'armor',
    slot: 'armor',
    name,
    patch,
    price,
    sellPriceUnmastered: Math.floor(price * 0.25),
    sellPriceMastered: Math.floor(price * 0.50),
    baseMasteryXP,
    starter: unlockSpec === 'starter',
    unlockRule: makeUnlock(unlockSpec),
    stats: {
      health: healthStat,
      attack: attackStat ?? 0,
      shield: 0,
      magic: 0,
    },
    equivalentHPBonus: healthStat * 60,
    enchantment: makeEnchantment(enchSpec),
    modelPath: `assets/models/equipment/hero_${id}.glb`,
    iconPath: `assets/ui/icons/${id}.webp`,
    description,
    visualRecipe: {
      armorArchetype: recipe.armorArchetype ?? 'plate_harness',
      plateDensity: recipe.plateDensity ?? 0.75,
      pauldronStyle: recipe.pauldronStyle ?? 'layered_knight',
      chestMotif: recipe.chestMotif ?? 'fluted_cuirass',
      clothTabard: Boolean(recipe.clothTabard),
      metalPalette: {
        primaryHex: recipe.primaryHex ?? '#9EA7B0',
        secondaryHex: recipe.secondaryHex ?? '#545D66',
        trimHex: recipe.trimHex ?? '#A68958',
        clothHex: recipe.clothHex ?? '#5D4037',
        metallic: recipe.metallic ?? 0.85,
        roughness: recipe.roughness ?? 0.30,
      },
      emissiveHex: recipe.emissiveHex ?? '#000000',
      emissiveIntensity: recipe.emissiveIntensity ?? 0.0,
    },
  };
}

const RAW_ARMORS = [
  [1, 'Oilskin Rig', 'v1.0', 1900, 6, 0, null, 3800, 'starter',
    { armorArchetype: 'brigandine_leather', plateDensity: 0.35, pauldronStyle: 'asymmetric_iron_stud', chestMotif: 'crossed_straps', clothTabard: true, primaryHex: '#6D4C41', secondaryHex: '#4E342E', trimHex: '#787E85', clothHex: '#4A3B32', metallic: 0.25, roughness: 0.65 },
    'A knee-length tar-black oilskin over a cork vest. What a pilot wears.'],
  [2, 'Cork and Canvas Rig', 'v1.0', 6400, 10, 0, null, 7200, null,
    { armorArchetype: 'classical_bronze', plateDensity: 0.55, pauldronStyle: 'segmented_gladiator', chestMotif: 'sculpted_bronze_cuirass', clothTabard: true, primaryHex: '#CD7F32', secondaryHex: '#8B5A2B', trimHex: '#E0A96D', clothHex: '#556B2F', metallic: 0.82, roughness: 0.32 },
    'Layered canvas with cork blocks laced across the chest and shoulders.'],
  [3, 'Chain-Locker Rig', 'v1.0', 20750, 15, 0, ['xpGain', 1], 10000, null,
    { armorArchetype: 'heavy_iron_plate', plateDensity: 0.72, pauldronStyle: 'riveted_spaulders', chestMotif: 'central_ridge_iron', clothTabard: true, primaryHex: '#686F76', secondaryHex: '#3C4146', trimHex: '#8C949C', clothHex: '#6E2626', roughness: 0.40 },
    'Lengths of anchor chain laced over oilskin. Heavy, plain, and dependable.'],
  [4, 'Copper-Sheathed Rig', 'v1.0', 40850, 21, 0, null, 13400, null,
    { armorArchetype: 'gothic_full_plate', plateDensity: 0.88, pauldronStyle: 'winged_haute_piece', chestMotif: 'fluted_gothic', clothTabard: true, primaryHex: '#CFD8DC', secondaryHex: '#78909C', trimHex: '#D4AF37', clothHex: '#1E3A5F', roughness: 0.20 },
    'Hull copper cut into plates and laced on in rows, as the Cantor wears beneath her flags.'],
  [5, 'Basalt-Scale Rig', 'v1.0', 96000, 28, 0, null, 16000, null,
    { armorArchetype: 'dreadnought_adamant', plateDensity: 0.94, pauldronStyle: 'spiked_fortress', chestMotif: 'angular_facets', clothTabard: false, primaryHex: '#3B5959', secondaryHex: '#203333', trimHex: '#B89B5E', roughness: 0.24 },
    'Scales of Stack basalt on a rope harness, grey-green and immovable.'],
  [6, 'Lampwright\'s Rig', 'v1.0', 204000, 34, 0, null, 18000, null,
    { armorArchetype: 'lamp_court_helio', plateDensity: 0.92, pauldronStyle: 'swept_solar_collar', chestMotif: 'chevron_ribbed_gold', clothTabard: false, primaryHex: '#E6D5AC', secondaryHex: '#212429', trimHex: '#FFF3D1', metallic: 0.92, roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 0.55 },
    'The Keeper\'s burn-gold oilskin mantle, scorched at the hem, over asbestos-white cloth.'],
  [7, 'Dark-Lantern Rig', 'v1.2', 740000, 52, 0, null, 58000, null,
    { armorArchetype: 'stealth_lamp_court', plateDensity: 0.90, pauldronStyle: 'razor_shadow_wings', chestMotif: 'overlapping_obsidian_lames', clothTabard: false, primaryHex: '#1C222B', secondaryHex: '#0F1318', trimHex: '#4FC3F7', roughness: 0.22, emissiveHex: '#00E5FF', emissiveIntensity: 0.9 },
    'An Iron Guard rig in matt black, with a blue shuttered glow at the seams.'],
  [8, 'Fathom Nine Dress', 'v1.2', 1250600, 60, 0, ['xpGain', 3], 96000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering the Next Moon after defeating the Bellman.' },
    { armorArchetype: 'scifi_exoskeleton', plateDensity: 0.96, pauldronStyle: 'hydraulic_mech_servos', chestMotif: 'reactor_ceramic_rig', clothTabard: false, primaryHex: '#F5F7FA', secondaryHex: '#455A64', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.85 },
    'The clockwork diving dress itself: riveted copper, lead soles, bellows on the back. Nothing protects better.'],
  [9, 'Drowned Fathom Dress', 'v1.2', 1350600, 50, 50, ['xpGain', 3], 150000,
    { type: 'spring_tide_10', requiresSpringTide10: true, purchasableInStore: true, description: 'Loaned during Spring Tides (-1 to -10); permanently unlocked in Store after reaching Spring Tide -10.' },
    { armorArchetype: 'scifi_exoskeleton', plateDensity: 0.96, pauldronStyle: 'hydraulic_mech_servos', chestMotif: 'reactor_ceramic_rig', clothTabard: false, primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.1 },
    'The same dress after a season on the seabed. It hits back.'],
];

export const ARMORS = Object.freeze(RAW_ARMORS.map(buildArmorEntry));

function buildRingEntry([
  idx, name, patch, price, magicStat, extraStats, spellsSpec, baseCooldownSec, baseMasteryXP, unlockSpec, recipe, description,
]) {
  const id = `rng_${String(idx).padStart(2, '0')}`;
  const spells = Object.freeze(spellsSpec.map(([spellId, tier]) => Object.freeze({ spellId, tier })));
  return {
    id,
    index: idx,
    category: 'ring',
    slot: 'ring',
    name,
    patch,
    price,
    sellPriceUnmastered: Math.floor(price * 0.25),
    sellPriceMastered: Math.floor(price * 0.50),
    baseMasteryXP,
    starter: false,
    unlockRule: makeUnlock(unlockSpec),
    stats: {
      health: extraStats?.health ?? 0,
      attack: extraStats?.attack ?? 0,
      shield: extraStats?.shield ?? 0,
      magic: magicStat,
    },
    spells,
    baseCooldownSec,
    enchantment: null,
    modelPath: `assets/models/equipment/${id}.glb`,
    iconPath: `assets/ui/icons/${id}.webp`,
    description,
    visualRecipe: {
      bandProfile: recipe.bandProfile ?? 'signet_band',
      bezelStyle: recipe.bezelStyle ?? 'single_cabochon',
      gemShape: recipe.gemShape ?? 'oval',
      gemCount: recipe.gemCount ?? (spells.length || 1),
      metalPalette: {
        primaryHex: recipe.primaryHex ?? '#9EA7B0',
        secondaryHex: recipe.secondaryHex ?? '#455A64',
        gemHex: recipe.gemHex ?? '#00E5FF',
        metallic: recipe.metallic ?? 0.90,
        roughness: recipe.roughness ?? 0.22,
      },
      emissiveHex: recipe.emissiveHex ?? recipe.gemHex ?? '#00E5FF',
      emissiveIntensity: recipe.emissiveIntensity ?? 1.4,
    },
  };
}

const RAW_RINGS = [
  [1, 'Frayed Knot', 'v1.0', 490, 1, null, [['ice', 1]], 25, 320, null,
    { bandProfile: 'fractured_iron', bezelStyle: 'cracked_split', primaryHex: '#8E969E', gemHex: '#80DEEA' },
    'A grey, fraying wind-knot with one weak pull of Slack left in it.'],
  [2, 'Flare Hitch', 'v1.0', 520, 3, null, [['fire', 1]], 25, 940, null,
    { bandProfile: 'flame_sculpted_gold', bezelStyle: 'claw_prong', primaryHex: '#CD7F32', gemHex: '#FF3D00' },
    'A red-lead hitch that ties off a first Flare.'],
  [3, 'Corposant Bend', 'v1.0', 540, 3, null, [['shock', 1]], 25, 940, null,
    { bandProfile: 'smooth_conduit_cylinder', bezelStyle: 'recessed_circuit', primaryHex: '#607D8B', gemHex: '#00E5FF' },
    'A smooth bend that carries a thread of mast-fire.'],
  [4, 'Rust Shackle', 'v1.0', 590, 4, null, [['heal', 1]], 28, 940, null,
    { bandProfile: 'pitted_rusted_band', bezelStyle: 'flush_stone', primaryHex: '#8D6E48', roughness: 0.58, gemHex: '#B9F6CA' },
    'A pitted iron shackle. It still closes wounds.'],
  [5, 'Four-Winds Knot', 'v1.0', 2440, 6, null, [['fire', 1], ['ice', 1], ['shock', 1]], 28, 900, null,
    { bandProfile: 'tri_bezel_silver', bezelStyle: 'triple_gem', gemCount: 3, primaryHex: '#CFD8DC', gemHex: '#40C4FF' },
    'Three winds tied in one cheap knot, with room for a fourth.'],
  [6, 'Lee Hitch', 'v1.0', 4810, 2, null, [['heal', 2], ['shield', 1]], 30, 1700, null,
    { bandProfile: 'floating_halo_arc', bezelStyle: 'halo_crown', primaryHex: '#ECEFF1', gemHex: '#82B1FF' },
    'A bright hitch that raises a Lee when pulled tight.'],
  [7, 'Verdigris Loop', 'v1.0', 5990, 3, null, [['poison', 2], ['fire', 1], ['shield', 1]], 30, 1600, null,
    { bandProfile: 'coiled_serpent', bezelStyle: 'fang_clutch', gemCount: 3, primaryHex: '#4E5851', gemHex: '#76FF03' },
    'A copper loop gone green, tied round something that seeps.'],
  [8, 'Rime Bend', 'v1.0', 6400, 4, null, [['ice', 2], ['heal', 1], ['shield', 1]], 30, 1900, null,
    { bandProfile: 'carved_glacier_crystal', bezelStyle: 'frost_filigree', primaryHex: '#B3E5FC', metallic: 0.45, roughness: 0.14, gemHex: '#18FFFF' },
    'A bend of rope frozen stiff and frosted white.'],
  [9, 'Grating Knot', 'v1.0', 10500, 6, null, [['light', 2], ['shield', 2]], 32, 2100, null,
    { bandProfile: 'lattice_cage', bezelStyle: 'crisscross_grille', primaryHex: '#78909C', gemHex: '#FFF59D' },
    'A lattice knot over a hard white core of Beacon.'],
  [10, 'Lightning-Rod Splice', 'v1.0', 14500, 13, null, [['heal', 2], ['fire', 2], ['poison', 2]], 32, 6140, null,
    { bandProfile: 'copper_trace_band', bezelStyle: 'tri_prism', gemCount: 3, primaryHex: '#B87333', secondaryHex: '#37474F', gemHex: '#FF9100' },
    'Copper wire spliced into the rope. It finds the mast-fire quickly.'],
  [11, 'Thunderhead Bight', 'v1.2', 29200, 8, null, [['shock', 3], ['shield', 2]], 34, 6500, null,
    { bandProfile: 'twin_lightning_bolts', bezelStyle: 'high_voltage_core', primaryHex: '#FFD54F', gemHex: '#00E5FF' },
    'Two opposed bights round a blue core. The air around it smells of storms.'],
  [12, 'Calm Loop', 'v1.2', 38800, 16, null, [['heal', 3], ['shield', 2]], 35, 8350, null,
    { bandProfile: 'vine_filigree_gold', bezelStyle: 'vitality_pearl', primaryHex: '#D4AF37', gemHex: '#69F0AE' },
    'A soft loop of plaited line that stills the tide gauge.'],
  [13, 'Fire-and-Rime Splice', 'v1.0', 75300, 30, null, [['heal', 3], ['fire', 3], ['ice', 3]], 36, 14200, null,
    { bandProfile: 'split_duality', bezelStyle: 'twin_element_halves', gemCount: 2, primaryHex: '#CFD8DC', secondaryHex: '#B71C1C', gemHex: '#FF5252' },
    'Half frosted silver, half scorched black, spliced in the middle.'],
  [14, 'Sea-Glass Band', 'v1.2', 189000, 1, null, [['poison', 4]], 36, 9350, null,
    { bandProfile: 'seamless_jade_torus', bezelStyle: 'monolithic_jade', primaryHex: '#2E7D32', metallic: 0.15, roughness: 0.12, gemHex: '#76FF03' },
    'A band of green sea-glass worn smooth, breathing Verdigris.'],
  [15, 'Black-Ice Loop', 'v1.2', 239500, 16, null, [['ice', 4], ['heal', 3]], 38, 11800, null,
    { bandProfile: 'cryo_vent_chrome', bezelStyle: 'crystalline_emitter', primaryHex: '#ECEFF1', gemHex: '#00E5FF' },
    'A loop that sheds freezing vapour and never thaws.'],
  [16, 'Nameless Knot', 'v1.0', 350000, 6, null, [['dark', 4], ['poison', 4], ['fire', 4]], 38, 18350, null,
    { bandProfile: 'spectral_obsidian', bezelStyle: 'void_eye', gemCount: 3, primaryHex: '#1A1624', gemHex: '#AA00FF' },
    'A black knot nobody admits to having tied.'],
  [17, 'Leviathan Barb', 'v1.2', 405000, 16, null, [['heal', 4], ['fire', 4]], 38, 24350,
    { type: 'boss_drop_free', bossId: 'foe_21', purchasableInStore: false, description: 'Guaranteed free drop upon defeating the Tallywife in the Counting Vault (NODE_15).' },
    { bandProfile: 'armored_dragon_scale', bezelStyle: 'ember_scale_crest', primaryHex: '#4E1A1A', secondaryHex: '#D4AF37', gemHex: '#FF3D00' },
    'Left in the Counting Vault by the Tallywife. A barb from something entered in no ledger.'],
  [18, 'Monkey\'s Fist', 'v1.2', 640000, 20, null, [['heal', 5]], 40, 25200, null,
    { bandProfile: 'archaic_heavy_gold', bezelStyle: 'square_sanctuary', gemShape: 'square', primaryHex: '#D4AF37', secondaryHex: '#CFD8DC', gemHex: '#69F0AE' },
    'A heavy monkey\'s fist with a core of Slack strong enough to matter.'],
  [19, 'Tallow Ring', 'v1.0', 752000, 40, null, [['fire', 6], ['poison', 6], ['heal', 4]], 42, 24000, null,
    { bandProfile: 'halo_of_flames', bezelStyle: 'solar_core', gemCount: 3, primaryHex: '#FF8F00', secondaryHex: '#211A1A', gemHex: '#FF1744', emissiveIntensity: 2.2 },
    'A ring of lamp tallow that never melts. The strongest knot for the lamp-trimmer\'s eye.'],
  [20, 'Beacon Hitch', 'v1.0', 809200, 4, null, [['fire', 5], ['ice', 5], ['shield', 5]], 42, 57350, null,
    { bandProfile: 'arcane_pyramid_band', bezelStyle: 'all_seeing_triangle', gemShape: 'triangle', primaryHex: '#E6D2A2', secondaryHex: '#90A4AE', gemHex: '#E0F7FA', emissiveIntensity: 2.0 },
    'A three-cornered hitch with an eye in the middle. It watches the Light for you.'],
  [21, 'Escapement Ring', 'v1.2', 1200000, 2, null, [['light', 5]], 40, 54100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'foe_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+.' },
    { bandProfile: 'industrial_gear_teeth', bezelStyle: 'cogwheel_core', primaryHex: '#546E7A', secondaryHex: '#CFD8DC', gemHex: '#FFF59D', emissiveIntensity: 2.3 },
    'A gear ring from a lens-turning clockwork, still ticking with Beacon.'],
  [22, 'Urchin Spine', 'v1.4', 1454000, 1, null, [['heal', 5], ['shock', 6], ['dark', 6]], 45, 68350,
    { type: 'ng_plus', minNgPlus: 1, purchasableInStore: true, description: 'Unlocked in Store in NewGame+.' },
    { bandProfile: 'razor_spiked_iron', bezelStyle: 'thorn_cluster', gemCount: 3, primaryHex: '#2D2936', secondaryHex: '#6A1B9A', gemHex: '#D500F9', emissiveIntensity: 2.4 },
    'A spiked iron ring crackling with Slack, Corposant and Fathom.'],
  [23, 'Drowned Hitch', 'v1.2', 1500000, 0, { attack: 50, shield: 5 }, [], null, 75000,
    { type: 'spring_tide_10', requiresSpringTide10: true, purchasableInStore: true, description: 'Loaned during Spring Tides (-1 to -10); permanently unlocked in Store after reaching Spring Tide -10.' },
    { bandProfile: 'stealth_carbon_mech', bezelStyle: 'crimson_power_cells', gemCount: 0, primaryHex: '#181A1F', secondaryHex: '#2C2F38', gemHex: '#FF1744', emissiveHex: '#FF1744', emissiveIntensity: 1.9 },
    'The Bellman\'s hitch after a season on the seabed. No signals; it lends the bosun\'s arm instead.'],
];

export const RINGS = Object.freeze(RAW_RINGS.map(buildRingEntry));

export const ALL_ITEMS = Object.freeze([
  ...WEAPONS,
  ...SHIELDS,
  ...HELMETS,
  ...ARMORS,
  ...RINGS,
]);

export const ITEMS_BY_ID = Object.freeze(
  Object.fromEntries(ALL_ITEMS.map((item) => [item.id, item])),
);

export const STARTER_LOADOUT_IDS = Object.freeze({
  weapon: 'wpn_01',
  shield: 'shd_01',
  helmet: 'hlm_01',
  armor: 'arm_01',
  ring: null,
});

export const DROWNED_BELLMAN_LOADOUT_IDS = Object.freeze({
  weapon: 'wpn_54',
  shield: 'shd_29',
  helmet: 'hlm_31',
  armor: 'arm_09',
  ring: 'rng_23',
});

export function getItemById(id) {
  if (!id) return null;
  if (ITEMS_BY_ID[id]) return ITEMS_BY_ID[id];
  const holidaySkin = HOLIDAY_HELM_VARIANTS.find((v) => v.id === id);
  return holidaySkin ?? null;
}

export function getItemsByCategory(category) {
  switch (category) {
    case 'weapon':
    case 'weapons':
      return WEAPONS;
    case 'shield':
    case 'shields':
      return SHIELDS;
    case 'helmet':
    case 'helmets':
      return HELMETS;
    case 'armor':
    case 'armors':
      return ARMORS;
    case 'ring':
    case 'rings':
      return RINGS;
    default:
      throw new Error(`Unknown Ebbsworn item category: ${category}`);
  }
}

/**
 * Resolves the active Feast-Day Hood (hlm_09) variant for a given calendar Date (local month/day).
 */
export function resolveHolidayHelm(date = new Date()) {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const mmdd = month * 100 + day;

  for (const v of HOLIDAY_HELM_VARIANTS) {
    const start = v.startMonth * 100 + v.startDay;
    const end = v.endMonth * 100 + v.endDay;
    if (mmdd >= start && mmdd <= end) {
      return v;
    }
  }
  return HOLIDAY_HELM_VARIANTS[9]; // Yule Lantern fallback
}

/**
 * Returns effective stats, enchantment, modelPath, and iconPath for any item ID,
 * dynamically applying the active calendar skin if id === 'hlm_09'.
 */
export function getEffectiveItemSpec(itemOrId, date = new Date()) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) return null;
  if (item.id !== 'hlm_09') return item;

  const skin = resolveHolidayHelm(date);
  return {
    ...item,
    activeHolidayVariantId: skin.id,
    activeHolidayName: `${item.name} (${skin.name})`,
    stats: { ...skin.stats },
    enchantment: skin.enchantment,
    modelPath: skin.modelPath,
    iconPath: skin.iconPath,
  };
}

/**
 * Checks whether an item is currently available for purchase in the Store.
 * Accepts both flat `unlockState` objects and full `SaveSlotState` / `PlayerProgressionState` objects (`unlockFlags`).
 */
export function isItemUnlockedInStore(itemOrId, unlockState = {}) {
  const item = typeof itemOrId === 'string' ? ITEMS_BY_ID[itemOrId] : itemOrId;
  if (!item) return false;
  const rule = item.unlockRule;
  if (!rule.purchasableInStore) return false;

  const uf = unlockState?.unlockFlags || {};
  const ngPlus = unlockState?.ngPlusCycle ?? 0;
  if (ngPlus < (rule.minNgPlus ?? 0)) return false;

  if (rule.type === 'boss_kill_store' && rule.bossId === 'foe_07') {
    return Boolean(
      unlockState?.defeatedKeeper ||
        uf.defeatedKeeper ||
        unlockState?.relicStoreUnlocked ||
        (unlockState?.keeperKillsTotal ?? 0) > 0 ||
        (unlockState?.keeperKills ?? 0) > 0
    );
  }
  if (rule.requiresSpringTide10) {
    return Boolean(
      unlockState?.reachedSpringTide10 ||
        uf.reachedSpringTide10 ||
        unlockState?.drownedBellmanUnlocked ||
        (typeof unlockState?.ebb === 'number' && unlockState.ebb <= -10)
    );
  }
  if (rule.bossId === 'foe_28' && !unlockState?.defeatedBellman && !uf.defeatedBellman && ngPlus < 1) {
    return false;
  }
  return true;
}

export const STORE_FILTER_MODES = Object.freeze(['ALL', 'OWNED', 'UNMASTERED', 'ELEMENTAL']);

/**
 * Filters a Store / Inventory item list according to one of the 4 canonical quick-filter modes:
 *   - `'ALL'`:        all unlocked (or currently owned) items in the given list
 *   - `'OWNED'`:      only items currently owned by the player (`ownedItems` / `ownedIds` / `itemProgress`)
 *   - `'UNMASTERED'`: owned or unlocked items that have NOT yet reached 100% Mastery at the active NG+ tier
 *   - `'ELEMENTAL'`:  owned or unlocked items carrying an offensive `element`, defensive `resistances`, or ring `spells`
 *
 * Seamlessly accepts `SaveSlotState` (`ownedItems`, `itemMastery`), `PlayerProgressionState` (`itemProgress`),
 * and `CharacterStoreUI` state (`ownedIds`, `masteryById`).
 */
export function filterStoreCatalogItems(items, filterMode = 'ALL', slotState = {}) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const rawMode = typeof filterMode === 'string' ? filterMode.trim().toUpperCase() : 'ALL';
  const mode = STORE_FILTER_MODES.includes(rawMode) ? rawMode : 'ALL';
  const st = slotState && typeof slotState === 'object' ? slotState : {};

  const ngPlusCycle = Math.max(
    0,
    Math.trunc(Number(st.ngPlusCycle ?? st.ngPlusTier ?? 0) || 0),
  );
  const activeMasteryTier = ngPlusCycle + 1;

  const ownedSet = new Set();
  for (const listCandidate of [st.ownedItems, st.ownedIds]) {
    if (Array.isArray(listCandidate) || listCandidate instanceof Set) {
      for (const id of listCandidate) {
        if (typeof id === 'string') ownedSet.add(id);
      }
    }
  }
  if (st.itemProgress && typeof st.itemProgress === 'object') {
    for (const [id, rec] of Object.entries(st.itemProgress)) {
      if (rec?.owned) ownedSet.add(id);
    }
  }

  const legacyMasteredSet = Array.isArray(st.masteredItems)
    ? new Set(st.masteredItems)
    : null;

  const out = [];
  for (const rawEntry of items) {
    const item = typeof rawEntry === 'string' ? ITEMS_BY_ID[rawEntry] : rawEntry;
    if (!item || typeof item !== 'object') continue;
    const id = item.id;
    const canonical = (id && Object.hasOwn(ITEMS_BY_ID, id)) ? ITEMS_BY_ID[id] : null;

    const isOwned = Boolean(item.owned) || (typeof id === 'string' && ownedSet.has(id));
    let isUnlocked = true;
    if (item.unlocked !== undefined || item.isUnlocked !== undefined) {
      isUnlocked = Boolean(item.unlocked ?? item.isUnlocked);
    } else if (item.locked === true) {
      isUnlocked = false;
    } else if (canonical?.unlockRule) {
      isUnlocked = isItemUnlockedInStore(canonical, st);
    }

    if (mode === 'OWNED') {
      if (isOwned) out.push(item);
      continue;
    }

    if (!isOwned && !isUnlocked) continue;

    if (mode === 'ALL') {
      out.push(item);
      continue;
    }

    if (mode === 'ELEMENTAL') {
      const src = canonical ?? item;
      const hasElem = Boolean(
        (typeof item.element === 'string' && item.element.length > 0)
        || item.element?.type
        || src.element?.type,
      );
      const resArr = item.resistances ?? src.resistances;
      const hasRes = Boolean(
        (Array.isArray(resArr) && resArr.length > 0)
        || (typeof item.resistance === 'string' && item.resistance.length > 0),
      );
      const spArr = item.spells ?? src.spells;
      const hasSpells = Array.isArray(spArr) && spArr.length > 0;
      if (hasElem || hasRes || hasSpells) {
        out.push(item);
      }
      continue;
    }

    if (mode === 'UNMASTERED') {
      const baseMasteryXP = Number(
        item.baseMasteryXP ?? item.masteryXp ?? canonical?.baseMasteryXP ?? 1000,
      );
      const cycleTargetXP = baseMasteryXP * activeMasteryTier;
      let isMastered = Boolean(item.mastered || item.isMastered);

      const mRec = (id && st.masteryById && Object.hasOwn(st.masteryById, id))
        ? st.masteryById[id]
        : (id && st.itemMastery && Object.hasOwn(st.itemMastery, id))
          ? st.itemMastery[id]
          : null;
      if (!isMastered && mRec && typeof mRec === 'object') {
        const tierReached = Number(mRec.masteredLevel ?? mRec.masteredTier ?? 0) || 0;
        const targetForCheck = Number(mRec.targetXp ?? cycleTargetXP);
        if (tierReached >= activeMasteryTier || (targetForCheck > 0 && Number(mRec.xp || 0) >= targetForCheck)) {
          isMastered = true;
        }
      }

      const pRec = (id && st.itemProgress && Object.hasOwn(st.itemProgress, id))
        ? st.itemProgress[id]
        : null;
      if (!isMastered && pRec && typeof pRec === 'object') {
        if (pRec.masteredCycle === ngPlusCycle || (cycleTargetXP > 0 && Number(pRec.xp || 0) >= cycleTargetXP)) {
          isMastered = true;
        }
      }

      if (!isMastered && ngPlusCycle === 0 && !mRec && !pRec && id && legacyMasteredSet?.has(id)) {
        isMastered = true;
      }

      if (!isMastered) {
        out.push(item);
      }
    }
  }

  return out;
}

export function createItemsCatalogObject() {
  const totalBaseMasteryXP = ALL_ITEMS.reduce((acc, item) => acc + item.baseMasteryXP, 0);
  return {
    schemaVersion: '1.0.0',
    game: 'Ebbsworn',
    counts: {
      weapons: WEAPONS.length,
      shields: SHIELDS.length,
      helmets: HELMETS.length,
      holidayHelmSkins: HOLIDAY_HELM_VARIANTS.length,
      totalHelmetModels: HELMETS.length - 1 + HOLIDAY_HELM_VARIANTS.length,
      armors: ARMORS.length,
      rings: RINGS.length,
      totalEquippableItems: ALL_ITEMS.length,
      totalBaseMasteryXP,
    },
    starterLoadout: STARTER_LOADOUT_IDS,
    drownedBellmanLoadout: DROWNED_BELLMAN_LOADOUT_IDS,
    weapons: WEAPONS,
    shields: SHIELDS,
    helmets: HELMETS,
    holidayHelmVariants: HOLIDAY_HELM_VARIANTS,
    armors: ARMORS,
    rings: RINGS,
  };
}
