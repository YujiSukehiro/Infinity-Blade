/**
 * Ebbsworn — Complete 146-Item Canonical Database & 3D Parametric Recipes
 *
 * Canonical ID Contract:
 *   - Weapons (54):  wpn_01 .. wpn_54  (wpn_10 = Keelson, wpn_43 = Dead Reckoning, wpn_44 = Leviathan Tooth)
 *   - Shields (29):  shd_01 .. shd_29  (shd_25 = Leviathan Scale, shd_28 = Tempest, shd_29 = Drowned Porthole)
 *   - Helmets (31):  hlm_01 .. hlm_31  (+ 10 dynamic calendar skins hlm_09_a .. hlm_09_j on Feast-Day Hood)
 *   - Armors  (9):   arm_01 .. arm_09  (models at assets/models/equipment/siris_<id>.glb)
 *   - Rings   (23):  rng_01 .. rng_23  (rng_17 = Leviathan Barb, rng_22 = Thorne, rng_23 = Drowned Hitch)
 *
 * Strict IB1 Rules:
 *   - 100% Sword-and-Shield player stance across all 54 weapons (zero IB2 Dual/Heavy stances).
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
      requiresNegativeBloodline10: false,
      description: rule === 'starter'
        ? 'Equipped by default at Bloodline 1 start; also purchasable in Store if sold.'
        : 'Available in the standard Store.',
    };
  }
  return {
    type: rule.type,
    purchasableInStore: rule.purchasableInStore ?? true,
    minNgPlus: rule.minNgPlus ?? 0,
    bossId: rule.bossId ?? null,
    requiresNegativeBloodline10: Boolean(rule.requiresNegativeBloodline10),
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
    },
  };
}

const RAW_WEAPONS = [
  [1, 'Ship\'s Cutlass', 'v1.0', 320, 4, null, null, null, 640, 'starter', 'blade_standard',
    { bladeProfile: 'arming_fuller', length: 0.94, width: 0.058, guardStyle: 'downturned_iron', primaryHex: '#B4BCC4', secondaryHex: '#6E7680', trimHex: '#596068', roughness: 0.32 },
    'Straight double-edged medieval arming sword forged in Torn; brushed medium-grey tempered steel blade with central fuller, downturned iron crossguard, brown leather grip, and iron wheel pommel.'],
  [2, 'Boathook', 'v1.0', 450, 5, null, null, null, 820, null, 'blade_standard',
    { bladeProfile: 'curved_hawkbill', length: 0.88, width: 0.064, curvature: 0.22, guardStyle: 'hooked_knuckle', primaryHex: '#7A8086', secondaryHex: '#3D4247', trimHex: '#9C7A3C', roughness: 0.42 },
    'Crude forward-curving falchion with a wickedly hooked hawk-bill tip; dark hammered wrought iron with bright bevels and asymmetrical hooked brass knuckle-guard.'],
  [3, 'Wrecking Adze', 'v1.0', 570, 4, null, null, ['xpGain', 1], 665, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'bearded_crescent_axe', length: 0.82, width: 0.21, guardStyle: 'axe_collar_runes', primaryHex: '#CD7F32', secondaryHex: '#8B5A2B', trimHex: '#E0A96D', gripHex: '#4A2F1D', emissiveHex: '#FFB74D', emissiveIntensity: 0.35 },
    'Single-handed bearded battle axe cast from burnished reddish-gold bronze; crescent blade deeply etched with arcane runes on a dark oak haft.'],
  [4, 'First Light', 'v1.0', 910, 4, ['fire', 1], null, null, 720, null, 'blade_standard',
    { bladeProfile: 'leaf_taper_broadsword', length: 0.98, width: 0.068, guardStyle: 'sunray_swept', primaryHex: '#D8C89E', secondaryHex: '#A67C38', trimHex: '#FFD54F', emissiveHex: '#FF6D00', emissiveIntensity: 1.4 },
    'Elegant broadsword with a leaf-tapered gilded steel blade, sweeping sun-ray brass crossguard, and warm amber-orange fiery fuller vein.'],
  [5, 'Shipworm', 'v1.0', 1340, 6, ['ice', 1], null, null, 750, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'jagged_frost_cleaver', length: 0.90, width: 0.24, serrationCount: 5, guardStyle: 'spiked_fluke', primaryHex: '#A5D8E6', secondaryHex: '#5C8294', trimHex: '#E0F7FA', roughness: 0.24, emissiveHex: '#80DEEA', emissiveIntensity: 1.5 },
    'Brutal jagged frost-cleaver axe wielded at giant scale by the Executioner; pale rime-frosted blue-grey steel head crusted with ice crystals.'],
  [6, 'Port and Starboard', 'v1.0', 1950, 6, ['drain', 1], null, null, 800, null, 'blade_standard',
    { bladeProfile: 'twin_parallel_fork', length: 0.96, width: 0.076, splitCore: true, guardStyle: 'horned_crimson', primaryHex: '#585864', secondaryHex: '#2B2530', trimHex: '#880E4F', emissiveHex: '#E91E63', emissiveIntensity: 1.2 },
    'Cursed twin-pronged tuning-fork broadsword featuring two parallel dark-steel blades separated by a central soul-draining void.'],
  [7, 'Gale Warning', 'v1.0', 2400, 5, ['shock', 4], null, null, 900, null, 'blade_standard',
    { bladeProfile: 'stepped_lightning', length: 1.00, width: 0.066, serrationCount: 4, guardStyle: 'forked_storm_crest', primaryHex: '#90CAF9', secondaryHex: '#1E3A5F', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 1.8 },
    'Signature blade of the Corposant Brute; angular lightning-stepped cobalt-and-silver steel blade crackling with electric-blue arcs.'],
  [8, 'Conger', 'v1.0', 2850, 7, ['poison', 3], null, null, 800, null, 'blade_standard',
    { bladeProfile: 'flamberge_serpentine', length: 0.95, width: 0.056, curvature: 0.08, serrationCount: 7, guardStyle: 'coiled_fangs', primaryHex: '#8FA382', secondaryHex: '#3B4D36', trimHex: '#689F38', emissiveHex: '#76FF03', emissiveIntensity: 1.4 },
    'Agile flamberge kris sword wielded by the Assassin; sinusoidal wave-edged steel blade tinted venomous olive-green with twin coiled-fang quillons.'],
  [9, 'Articles Signed', 'v1.0', 3600, 10, null, null, ['xpGain', 1], 1000, null, 'blade_standard',
    { bladeProfile: 'squared_ricasso_longsword', length: 1.02, width: 0.068, guardStyle: 'notched_cruciform', primaryHex: '#9EA7B0', secondaryHex: '#4B525A', trimHex: '#7D848C', gripHex: '#7B1FA2', roughness: 0.28 },
    'Utilitarian knightly longsword wielded by the Shingle-Picker; wide gunmetal-steel blade with squared ricasso and notched straight crossguard.'],
  [10, 'Keelson', 'v1.0', 4000, 12, null, null, null, 1800, null, 'blade_heavy',
    { bladeProfile: 'notched_broadsword', length: 1.08, width: 0.088, thickness: 0.018, spineNotches: 3, guardStyle: 'heavy_cruciform', guardWidth: 0.27, primaryHex: '#C4CCD4', secondaryHex: '#373D44', trimHex: '#8D959E', roughness: 0.26 },
    'Iconic franchise logo silhouette sword (also wielded by Archarin); massive heavy broadsword with rectangular spine notches, dark gunmetal core, and bright silver bevels.'],
  [11, 'Ripsaw Strake', 'v1.0', 5400, 8, ['poison', 4], null, ['xpGain', 2], 1500, null, 'blade_heavy',
    { bladeProfile: 'serrated_butcher_cleaver', length: 0.92, width: 0.095, serrationCount: 9, guardStyle: 'industrial_knuckle', primaryHex: '#545B52', secondaryHex: '#2A2E29', trimHex: '#558B2F', roughness: 0.48, emissiveHex: '#64DD17', emissiveIntensity: 1.2 },
    'Savage butcher machete cleaver wielded by the Brute; thick blackened iron blade lined with deep triangular rip-saw spine teeth and green venom stain.'],
  [12, 'Flare Iron', 'v1.0', 5500, 11, ['fire', 2], null, null, 1900, null, 'blade_standard',
    { bladeProfile: 'molten_saber', length: 0.98, width: 0.066, curvature: 0.12, guardStyle: 'swept_flame_wings', primaryHex: '#4A4E59', secondaryHex: '#26282E', trimHex: '#CD7F32', emissiveHex: '#FF5722', emissiveIntensity: 1.7 },
    'Aggressive flame-bladed saber with swept bronze wing-quillons and a glowing molten-orange core channel bordered by heat-blued steel.'],
  [13, 'Reckoner', 'v1.0', 6600, 12, null, { health: 5, shield: 4, magic: 2 }, null, 2000, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'flanged_gothic_mace', length: 0.86, width: 0.16, serrationCount: 8, guardStyle: 'collar_ring', primaryHex: '#4F545C', secondaryHex: '#282B30', trimHex: '#7A7F87', roughness: 0.40 },
    'Heavy gothic flanged war-mace of subterranean Noc design; octagonal dark-iron striking head crowned with reinforced steel ribs and top spike.'],
  [14, 'Maul of the Maud Ellory', 'v1.0', 7500, 10, ['shock', 4], null, null, 2200, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'block_capacitor_mace', length: 0.88, width: 0.18, guardStyle: 'electrum_collar', primaryHex: '#D4AF37', secondaryHex: '#6D5824', trimHex: '#90CAF9', emissiveHex: '#00E5FF', emissiveIntensity: 1.6 },
    'Ornate heavy shock-mace wielded by the Buoy-Walker; chunky rectangular electrum-and-brass head inlaid with glowing cyan capacitor strips.'],
  [15, 'Whalerib', 'v1.1', 8200, 15, null, null, null, 2400, null, 'blade_standard',
    { bladeProfile: 'organic_spine_rib', length: 1.00, width: 0.075, curvature: 0.10, serrationCount: 11, guardStyle: 'vertebra_horns', primaryHex: '#EAE3D2', secondaryHex: '#9C8B72', trimHex: '#6E1E1E', metallic: 0.15, roughness: 0.58 },
    'Signature organic bone-sword of the Ballast-Bearer; carved from a fused titan spine and sharpened ivory rib-blade stained with dried crimson.'],
  [16, 'Rip Current', 'v1.0', 9600, 13, ['drain', 5], null, null, 2900, null, 'blade_standard',
    { bladeProfile: 'shark_gill_cutlass', length: 0.96, width: 0.072, curvature: 0.18, serrationCount: 6, guardStyle: 'wave_shell', primaryHex: '#2C5E8A', secondaryHex: '#18344E', trimHex: '#CFD8DC', emissiveHex: '#EC407A', emissiveIntensity: 1.45 },
    'Sweeping aquatic cutlass with backwards-raked shark-gill spine barbs in deep sea-blue Damascus steel and crimson Drain trail.'],
  [17, 'Night Watch', 'v1.0', 11400, 14, ['ice', 2], null, null, 2200, null, 'blade_standard',
    { bladeProfile: 'serrated_glacier_broadsword', length: 1.02, width: 0.074, serrationCount: 6, guardStyle: 'bat_wing_frost', primaryHex: '#E1F5FE', secondaryHex: '#1A237E', trimHex: '#80DEEA', emissiveHex: '#4DD0E1', emissiveIntensity: 1.55 },
    'Demonic frost broadsword wielded by the Rime Brute; angular bat-wing crossguard and dark obsidian fuller encased in glacier-white serrated edges.'],
  [18, 'Marlinspike', 'v1.0', 11420, 12, ['fire', 3], null, null, 2600, null, 'blade_standard',
    { bladeProfile: 'predator_jaw_serrated', length: 1.00, width: 0.072, curvature: 0.10, serrationCount: 8, guardStyle: 'split_fang_jaw', primaryHex: '#3E2723', secondaryHex: '#B71C1C', trimHex: '#FF8F00', emissiveHex: '#FFAB00', emissiveIntensity: 1.8 },
    'Signature sword of the Flare Brute; split predator-jaw guard clamping a serrated crimson-and-charcoal blade with lava-yellow teeth.'],
  [19, 'Urchin', 'v1.0', 13000, 3, ['drain', 30], null, null, 7777, null, 'blade_standard',
    { bladeProfile: 'briar_rapier', length: 1.04, width: 0.046, serrationCount: 14, guardStyle: 'interlocking_thorns', primaryHex: '#3A2E39', secondaryHex: '#1E1620', trimHex: '#880E4F', emissiveHex: '#F50057', emissiveIntensity: 2.1 },
    'Cursed vampire briar-sword; slender dark-iron blade overgrown with vicious metallic rose-thorns pulsing with intense +30 LifeDrain mist.'],
  [20, 'Fid and Needle', 'v1.2', 14900, 18, ['drain', 2], null, null, 4200, null, 'blade_standard',
    { bladeProfile: 'needle_estoc', length: 1.05, width: 0.036, guardStyle: 'swept_basket_filigree', primaryHex: '#ECEFF1', secondaryHex: '#B0BEC5', trimHex: '#F48FB1', roughness: 0.18, trailType: 'rainbow_hearts', trailHex: '#FF80AB', particleEffect: 'hearts_rainbow' },
    'Slender needle-tapered aristocratic dueling estoc with swept-hilt silver basket guard; spawns rainbow slash ribbons and pink/red heart stab VFX.'],
  [21, 'Corposant Rod', 'v1.1', 15800, 15, ['shock', 4], null, null, 3800, null, 'blade_standard',
    { bladeProfile: 'zigzag_thunderbolt', length: 0.98, width: 0.062, serrationCount: 4, guardStyle: 'copper_coil', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#D87A3B', emissiveHex: '#00E5FF', emissiveIntensity: 1.75 },
    'Angular industrial lightning-sword wielded by the Lantern-Jack; stepped zig-zag silver-steel silhouette with copper coil collar.'],
  [22, 'Grapnel', 'v1.0', 17500, 20, null, null, null, 4400, null, 'blade_heavy',
    { bladeProfile: 'heavy_war_cleaver', length: 1.02, width: 0.086, guardStyle: 'triple_beast_talon', primaryHex: '#52575D', secondaryHex: '#2B2E33', trimHex: '#787E85', roughness: 0.42 },
    'Brutal heavy war-blade of the Figurehead-Bearer; thick cast-iron cleaver blade with three forward-hooking beast talons wrapping the ricasso.'],
  [23, 'Lee Shore', 'v1.0', 19360, 1, null, null, ['xpGain', 3], 9900, null, 'blade_standard',
    { bladeProfile: 'fractured_relic_broken', length: 0.78, width: 0.068, spineNotches: 6, guardStyle: 'corroded_cross', primaryHex: '#6D5849', secondaryHex: '#4A382B', trimHex: '#8C6239', metallic: 0.55, roughness: 0.72 },
    'Fractured, rust-eaten ancient relic broadsword missing chunks of its blade; trades raw Attack (+1) for massive XPGain+++ mastery speed.'],
  [24, 'False Bearing', 'v1.1', 21540, 22, null, null, null, 3900, null, 'blade_standard',
    { bladeProfile: 'asymmetric_backspur_saber', length: 0.99, width: 0.066, curvature: 0.16, spineNotches: 2, guardStyle: 'offset_duelist', primaryHex: '#D6DCE2', secondaryHex: '#59636E', trimHex: '#795548', gripHex: '#5D4037', roughness: 0.20 },
    'Deceptive asymmetrical saber wielded by the Pressed Hand; mirror-polished curved edge opposed by a wickedly hooked back-cutting spine spur.'],
  [25, 'Wick-Trimmer', 'v1.0', 24200, 14, ['poison', 4], null, null, 3600, null, 'blade_standard',
    { bladeProfile: 'faceted_prism_longsword', length: 1.00, width: 0.064, guardStyle: 'tarnished_silver_crown', primaryHex: '#A5D6A7', secondaryHex: '#2E7D32', trimHex: '#B0BEC5', metallic: 0.65, roughness: 0.14, emissiveHex: '#69F0AE', emissiveIntensity: 1.5 },
    'Translucent emerald-tinted crystalline prism longsword wielded by the Verdigris Brute; refracts toxic green-gold light.'],
  [26, 'Brightwater Steel', 'v1.0', 29200, 24, null, null, null, 3600, null, 'blade_standard',
    { bladeProfile: 'scimitar_s_curve', length: 0.97, width: 0.062, curvature: 0.20, fullerHoles: [0.014, 0.012, 0.010], guardStyle: 'swept_finger_loop', primaryHex: '#E6DEC8', secondaryHex: '#9E947A', trimHex: '#C5B358', roughness: 0.18 },
    'Exotic Deathless alloy scimitar twin-wielded by the Rigger; fluid S-curved champagne-silver blade with integrated finger-loop guard.'],
  [27, 'Cross-Staff', 'v1.0', 32100, 26, null, null, null, 3000, null, 'blade_standard',
    { bladeProfile: 'split_rail_hex_nodes', length: 1.03, width: 0.072, splitCore: true, guardStyle: 'architectural_hex', primaryHex: '#CFD8DC', secondaryHex: '#37474F', trimHex: '#80DEEA', emissiveHex: '#E0F7FA', emissiveIntensity: 0.85 },
    'High-tech geometric broadsword with split parallel titanium blade rails bridged by glowing cyan-white hexagonal energy nodes.'],
  [28, 'Deepline', 'v1.0', 36600, 18, ['shock', 8], null, null, 3600, null, 'electric_dynamo',
    { weaponArchetype: 'club', bladeProfile: 'dynamo_cage_bludgeon', length: 0.94, width: 0.20, hasSpinningDynamo: true, guardStyle: 'industrial_flange', primaryHex: '#454B52', secondaryHex: '#B87333', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 2.2 },
    'Heavy electro-mechanical club wielded by the Lamp-Engine; houses an exposed spinning copper rotary dynamo core arcing high-voltage lightning.'],
  [29, 'Slow Match', 'v1.1', 40000, 20, ['fire', 8], null, null, 5600, null, 'blade_heavy',
    { bladeProfile: 'volcanic_slag_fissure', length: 1.02, width: 0.078, serrationCount: 7, guardStyle: 'horned_magma', primaryHex: '#2D2424', secondaryHex: '#5C2A1E', trimHex: '#FF6F00', roughness: 0.52, emissiveHex: '#FF3D00', emissiveIntensity: 2.1 },
    'Jagged sword forged of frozen hellfire; dark volcanic-slag crust split open by incandescent orange-white magma fissures.'],
  [30, 'Bladder Buoy', 'v1.3', 45000, 2, ['drain', 40], null, null, 4000, null, 'novelty_balloon',
    { weaponArchetype: 'novelty', bladeProfile: 'twisted_balloon_sword', length: 0.95, width: 0.082, guardStyle: 'balloon_loops', pommelStyle: 'balloon_knot', primaryHex: '#FF1744', secondaryHex: '#F50057', trimHex: '#FF4081', gripHex: '#D50000', metallic: 0.05, roughness: 0.12, trailType: 'rainbow_hearts', trailHex: '#FF4081', particleEffect: 'hearts_rainbow' },
    'Twisted glossy red party-balloon sword crafted by an evil clown (+40 Drain); emits squeaky rubber balloon SFX, rainbow slash trails, and heart stabs.'],
  [31, 'Capstan Bar', 'v1.0', 45200, 30, null, null, null, 3400, null, 'axe_cleave',
    { weaponArchetype: 'axe', bladeProfile: 'salvaged_cogwheel_axe', length: 0.96, width: 0.26, serrationCount: 10, guardStyle: 'bolted_boiler_plate', primaryHex: '#6E655F', secondaryHex: '#3E3733', trimHex: '#8D6E63', roughness: 0.55 },
    'Colossal salvaged-machinery battle axe wielded by the Tide-Ox; forged from heavy rusted cogwheel teeth and bolted boiler plates.'],
  [32, 'Long Watch', 'v1.0', 61500, 25, ['drain', 15], null, null, 5800, null, 'blade_heavy',
    { bladeProfile: 'obsidian_blood_channel', length: 1.08, width: 0.080, splitCore: true, fullerHoles: [0.020, 0.018, 0.016], guardStyle: 'swept_bat_horns', primaryHex: '#221F2B', secondaryHex: '#121017', trimHex: '#6A1B9A', roughness: 0.24, emissiveHex: '#D500F9', emissiveIntensity: 1.85 },
    'Signature soul-stealing greatsword of The Dark Knight; towering matte-obsidian gothic blade with hollow blood-channels and violet-crimson Drain aura.'],
  [33, 'Rime Edge', 'v1.1', 74300, 24, ['ice', 10], null, null, 6400, null, 'blade_heavy',
    { bladeProfile: 'arctic_ice_monolith', length: 1.06, width: 0.086, serrationCount: 5, guardStyle: 'glacier_shards', primaryHex: '#B3E5FC', secondaryHex: '#0288D1', trimHex: '#E1F5FE', metallic: 0.35, roughness: 0.16, emissiveHex: '#40C4FF', emissiveIntensity: 1.9 },
    'Heavy northern glacier greatsword; jagged monolith of translucent deep-arctic blue ice fused around a silver-steel spine.'],
  [34, 'Flensing Pair', 'v1.0', 92400, 28, ['shock', 10], null, null, 5400, null, 'blade_standard',
    { bladeProfile: 'sleek_circuit_alloy', length: 1.04, width: 0.064, guardStyle: 'forked_energy_prongs', primaryHex: '#B0C4DE', secondaryHex: '#2C3E50', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.95 },
    'Shimmering Deathless alloy blade carried by Raidriar in the 2010 trailer; iridescent chrome-blue steel etched with glowing cyan circuit traces.'],
  [35, 'Last Sounding', 'v1.2', 100500, 10, null, null, null, 14200, null, 'novelty_slap',
    { weaponArchetype: 'novelty', bladeProfile: 'severed_god_finger', length: 0.92, width: 0.13, guardStyle: 'gilded_cuff_collar', primaryHex: '#9E9E9E', secondaryHex: '#757575', trimHex: '#D4AF37', metallic: 0.08, roughness: 0.68 },
    'Giant severed grey-skinned pointing index finger of a god-like being mounted on a gilded cuff hilt; plays comical cartoon slap SFX on impact.'],
  [36, 'Rivet Hammer', 'v1.0', 122050, 34, ['dark', 6], null, null, 6900, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'spiked_furnace_cage', length: 0.96, width: 0.22, serrationCount: 12, guardStyle: 'cast_iron_ring', primaryHex: '#2C262D', secondaryHex: '#1A161B', trimHex: '#5E35B1', roughness: 0.46, emissiveHex: '#7C4DFF', emissiveIntensity: 1.65 },
    'Massive spiked furnace-club wielded by the Warden; blackened cast-iron cage mace with glowing dark-purple interior grates and pyramidal spikes.'],
  [37, 'Gaff of the Cormorant', 'v1.1', 158000, 32, ['poison', 12], null, null, 8800, null, 'blade_standard',
    { bladeProfile: 'corroded_plague_scimitar', length: 0.99, width: 0.068, curvature: 0.19, spineNotches: 4, guardStyle: 'pitted_bronze_crescent', primaryHex: '#6D7258', secondaryHex: '#3B3E2F', trimHex: '#8BC34A', roughness: 0.48, emissiveHex: '#76FF03', emissiveIntensity: 1.9 },
    'Corroded saber recovered from ruined Trataan; pitted bronze-and-gunmetal scimitar weeping glowing chartreuse-green plague vapor.'],
  [38, 'Fog Answer', 'v1.3', 199990, 40, null, null, null, 8200, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'spiked_driftwood_club', length: 0.95, width: 0.16, serrationCount: 10, guardStyle: 'iron_band_wrap', primaryHex: '#6D5C4D', secondaryHex: '#3E332A', trimHex: '#90A4AE', metallic: 0.25, roughness: 0.62, emissiveHex: '#81D4FA', emissiveIntensity: 0.65 },
    'Spiked island-driftwood war club bound in iron bands, carved with glowing pale-blue spiral acoustic runes and shark-tooth metallic spikes.'],
  [39, 'Anchor Fluke', 'v1.3', 205000, 40, ['poison', 6], null, null, 8350, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'mandible_molar_cleaver', length: 0.94, width: 0.17, curvature: 0.14, serrationCount: 8, guardStyle: 'bone_hinge', primaryHex: '#D7CCC8', secondaryHex: '#4E342E', trimHex: '#558B2F', metallic: 0.30, roughness: 0.54, emissiveHex: '#76FF03', emissiveIntensity: 1.35 },
    'Brutal mandible-shaped bone-and-iron cleaver mace lined with jagged metallic molars coated in venomous green slime.'],
  [40, 'Cook\'s Cleaver', 'v1.2', 265000, 42, ['light', 8], null, null, 9800, null, 'blade_standard',
    { bladeProfile: 'radiant_solar_edge', length: 1.02, width: 0.066, guardStyle: 'noble_white_gold', primaryHex: '#FFFDF7', secondaryHex: '#E6C675', trimHex: '#FFD54F', roughness: 0.14, emissiveHex: '#FFF59D', emissiveIntensity: 2.3 },
    'Noble warrior broadsword and the ONLY Light-element weapon in IB1; polished platinum-and-gold hilt projecting a blinding white-gold Light energy blade.'],
  [41, 'Hoarfrost Tiller', 'v1.3', 365000, 12, ['ice', 48], null, null, 7400, null, 'blade_standard',
    { bladeProfile: 'cryocrystal_needle', length: 1.04, width: 0.048, guardStyle: 'frost_snowflake_crown', primaryHex: '#E0F7FA', secondaryHex: '#00ACC1', trimHex: '#B2EBF2', metallic: 0.30, roughness: 0.10, emissiveHex: '#18FFFF', emissiveIntensity: 2.4 },
    'Pure elemental cryocrystal longsword; needle-sharp shard of glowing cyan-white permafrost ice dealing massive +48 Ice damage.'],
  [42, 'Skipping Stone', 'v1.4', 400000, 80, null, { health: 10, shield: 12, magic: 20 }, null, 7500, null, 'blade_heavy',
    { bladeProfile: 'faceted_angular_alloy', length: 1.03, width: 0.076, guardStyle: 'counterweight_angled', primaryHex: '#CFD8DC', secondaryHex: '#607D8B', trimHex: '#FFD54F', roughness: 0.20 },
    'Multi-stat faceted titanium-silver geometric broadsword with polished gold trim and balanced defensive counterweights (+80 Atk, +10 HP, +12 Shd, +20 Mag).'],
  [43, 'Dead Reckoning', 'v1.0', 514900, 200, null, null, null, 15000,
    { type: 'boss_kill_store', bossId: 'titan_07', purchasableInStore: true, description: 'Unlocked for purchase in the Store (514,900 Gold) after defeating The Keeper of the False Light; unlocks the NODE_14A Dungeon Obelisk.' },
    'infinity_blade',
    {
      bladeProfile: 'infinity_split_taper',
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
      trailType: 'infinity_blue',
      trailHex: '#00D8FF',
      particleEffect: 'quantum_sparks',
    },
    'Flagship QIP-killing Deathless greatsword: circular hollow keyhole hilt ring with four tapered outer points, bronzed circuitry inner channel pierced by 3 graduated base fuller holes + 3 smaller tip holes, and unique electric cyan-blue (#00D8FF) slash hit-arc.'],
  [44, 'Leviathan Tooth', 'v1.2', 620000, 160, ['fire', 100], null, null, 27500,
    { type: 'boss_drop_free', bossId: 'titan_18', purchasableInStore: false, description: 'Guaranteed free drop upon defeating Deathless King Ealoseum in Soul Cell Left (NODE_17).' },
    'blade_heavy',
    { bladeProfile: 'draconic_scalloped_wing', length: 1.10, width: 0.088, curvature: 0.09, serrationCount: 7, guardStyle: 'dragon_wings', primaryHex: '#2B2121', secondaryHex: '#8E2424', trimHex: '#D4AF37', roughness: 0.26, emissiveHex: '#FF3D00', emissiveIntensity: 2.5 },
    'Legendary Dragon-Slayer sword dropped by Deathless King Ealoseum; dark-obsidian draconic blade with scalloped dragon-wing guard and +100 Fire aura.'],
  [45, 'Quicksilver', 'v1.4', 645000, 170, ['dark', 100], null, null, 14800, null, 'blade_standard',
    { bladeProfile: 'folded_katana', length: 1.06, width: 0.044, curvature: 0.15, guardStyle: 'circular_tsuba', gripStyle: 'silk_tsuka_ito', primaryHex: '#F5F7FA', secondaryHex: '#90A4AE', trimHex: '#263238', gripHex: '#1A1A1A', roughness: 0.10, emissiveHex: '#AA00FF', emissiveIntensity: 2.1 },
    'Personal folded-steel katana of Deathless King Kuero; mirror-silver single-edged curved blade with circular iron tsuba and shadowy +100 Dark trail.'],
  [46, 'Verdigris Sickle', 'v1.4', 945000, 140, ['poison', 160], null, null, 6500, null, 'axe_cleave',
    { weaponArchetype: 'scythe', bladeProfile: 'mantis_reaper_sickle', length: 1.02, width: 0.22, curvature: 0.36, serrationCount: 5, guardStyle: 'chitin_carapace', primaryHex: '#6D6846', secondaryHex: '#333924', trimHex: '#7CB342', roughness: 0.36, emissiveHex: '#76FF03', emissiveIntensity: 2.3 },
    'Wicked mantis-like hooked war-sickle twin-wielded by Flenser; tarnished bronze-and-chitin reaper blade dripping +160 Poison mist.'],
  [47, 'Press-Gang Hook', 'v1.2', 991000, 100, ['drain', 120], null, null, 12500, null, 'mace_blunt',
    { weaponArchetype: 'mace', bladeProfile: 'horned_ram_skull_cleaver', length: 1.00, width: 0.20, serrationCount: 6, guardStyle: 'gold_horn_crown', primaryHex: '#3B2F2F', secondaryHex: '#1F1717', trimHex: '#D4AF37', roughness: 0.32, emissiveHex: '#F50057', emissiveIntensity: 2.2 },
    'Oppressive heavy war-mace cleaver wielded by Ealoseum; blackened-bronze horned ram skull head trimmed in gold and wreathed in +120 Drain energy.'],
  [48, 'Halcyon Debt', 'v1.4', 1004250, 170, ['ice', 230], null, null, 10900, null, 'blade_heavy',
    { bladeProfile: 'arctic_rune_greatsword', length: 1.08, width: 0.082, guardStyle: 'ice_crown_horns', primaryHex: '#E3F2FD', secondaryHex: '#1565C0', trimHex: '#80D8FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 2.45 },
    'Regal arctic rune-greatsword inlaid with glowing sapphire frost runes, horned ice-crown crossguard, and +230 Ice blizzard trail.'],
  [49, 'Driftwood Knee', 'v1.4', 1245000, 190, ['fire', 190], null, null, 12500, null, 'mace_blunt',
    { weaponArchetype: 'club', bladeProfile: 'knotted_ember_root_club', length: 0.98, width: 0.21, serrationCount: 9, guardStyle: 'bark_knot', primaryHex: '#2B211E', secondaryHex: '#4E342E', trimHex: '#FF6D00', metallic: 0.12, roughness: 0.70, emissiveHex: '#FF3D00', emissiveIntensity: 2.5 },
    'Twisted wooden war-club cut from the Wretched Tree of Kataal; charred black-bark roots knotted around a burning +190 Fire molten heartwood core.'],
  [50, 'Iron Margaret', 'v1.3', 1250400, 190, null, { health: 20, shield: 30, magic: 16 }, null, 12500, null, 'blade_heavy',
    { bladeProfile: 'power_sword_symmetrical', length: 1.09, width: 0.086, guardStyle: 'stepped_twin_forks', guardWidth: 0.26, primaryHex: '#ECEFF1', secondaryHex: '#90A4AE', trimHex: '#FFD54F', roughness: 0.15 },
    'Heroic barbarian-prince broadsword (Power Sword homage); wide mirror-silver symmetrical blade with stepped twin-forked guard (+190 Atk, +20 HP, +30 Shd, +16 Mag).'],
  [51, 'Basalt Splinter', 'v1.2', 1338000, 180, ['shock', 170], null, null, 45000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ after defeating Zero Mech & Archarin.' },
    'blade_heavy',
    { bladeProfile: 'hooked_volcanic_glass', length: 1.07, width: 0.084, serrationCount: 8, guardStyle: 'jagged_obsidian_hooks', primaryHex: '#141419', secondaryHex: '#2B1B3D', trimHex: '#7C4DFF', metallic: 0.45, roughness: 0.08, emissiveHex: '#00E5FF', emissiveIntensity: 2.35 },
    'Jagged hooked volcanic-glass sword infused with dark magic; glossy jet-black conchoidal obsidian pulsing with +170 Shock lightning arcs.'],
  [52, 'Lens Sliver', 'v1.2', 1845000, 190, ['shock', 200], null, null, 7100,
    { type: 'ng_plus_2', minNgPlus: 2, purchasableInStore: true, description: 'Unlocked in Store upon reaching NewGame++ (Cycle 2).' },
    'blade_standard',
    { bladeProfile: 'crystal_illuminatus_splinter', length: 1.06, width: 0.070, serrationCount: 5, guardStyle: 'minimal_emitter_collar', primaryHex: '#B2EBF2', secondaryHex: '#7E57C2', trimHex: '#ECEFF1', metallic: 0.35, roughness: 0.08, emissiveHex: '#00E5FF', emissiveIntensity: 2.6 },
    'Pure jagged fragment of the Crystal of Beacon Hitch (also wielded by Iron Guard); translucent cyan-violet quartz crystal crackling with +200 Shock.'],
  [53, 'Bellman\'s Clapper', 'v1.2', 2490000, 195, ['drain', 250], null, null, 65100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ after defeating Zero Mech.' },
    'blade_heavy',
    { bladeProfile: 'scifi_ceramic_panel', length: 1.12, width: 0.088, splitCore: true, guardStyle: 'angular_mech_handguard', primaryHex: '#F5F7FA', secondaryHex: '#546E7A', trimHex: '#00E5FF', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.5 },
    'Molecularly-sharp futuristic white ceramic blade wielded by the Zero Mech; geometric tactical paneling with cyan telemetry and +250 Drain laser-edge.'],
  [54, 'Drowned Clapper', 'v1.2', 2495000, 199, ['dark', 301], null, null, 100000,
    { type: 'negative_bloodline_10', requiresNegativeBloodline10: true, purchasableInStore: true, description: 'Loaned in Negative Bloodlines (-1 to -10); permanently unlocked in Store after reaching Bloodline -10.' },
    'blade_heavy',
    { bladeProfile: 'scifi_ceramic_panel', length: 1.12, width: 0.088, splitCore: true, guardStyle: 'angular_mech_handguard', primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.20, emissiveHex: '#AA00FF', emissiveIntensity: 2.8 },
    'Ultimate highest-DPS weapon in IB1 (+199 Attack, +301 Dark): stealth-black carbon-ceramic Dark Mech blade with crimson/violet circuit seams.'],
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
    'Classic round medieval oak-plank targe forged in Torn, bound by a riveted iron rim and central domed iron boss.'],
  [2, 'Scuttle Plate', 'v1.0', 200, 10, 0, [], null, 1420, null,
    { shieldShape: 'heater', width: 0.58, height: 0.74, reliefMotif: 'crossed_iron_bars', primaryHex: '#6E757C', secondaryHex: '#42474D', trimHex: '#8C949C', roughness: 0.44 },
    'Heavy heater-shaped battered wrought-iron shield carried by the Brute, reinforced with crossed riveted steel bars.'],
  [3, 'Barrel Head', 'v1.0', 960, 8, 0, [], ['xpGain', 1], 2000, null,
    { shieldShape: 'notched_buckler', width: 0.60, height: 0.60, spikeCount: 8, reliefMotif: 'gear_teeth_runes', primaryHex: '#4A4E54', secondaryHex: '#2B2E33', trimHex: '#A67C38', roughness: 0.46 },
    'Brutalist notched dark cast-iron buckler carried by the Figurehead-Bearer with bolted outer teeth and bronze rune studs.'],
  [4, 'Lee Board', 'v1.0', 1720, 14, 0, [], null, 2000, null,
    { shieldShape: 'sleek_kite', width: 0.56, height: 0.84, reliefMotif: 'faceted_obsidian', primaryHex: '#22242A', secondaryHex: '#121318', trimHex: '#68707A', roughness: 0.18 },
    'Sleek, lightweight faceted jet-black obsidian kite shield framed in gunmetal trim, carried by The Dark Knight.'],
  [5, 'Scapula', 'v1.1', 4920, 12, 0, ['fire', 'ice'], null, 2200, null,
    { shieldShape: 'ribcage_oval', width: 0.62, height: 0.80, spikeCount: 6, reliefMotif: 'horned_skull_ribs', primaryHex: '#E5DEC9', secondaryHex: '#4E3B31', trimHex: '#9C8A70', metallic: 0.15, roughness: 0.58 },
    'Macabre skeletal shield carried by the Ballast-Bearer; bleached-ivory ribcage arches radiating around a horned monster skull.'],
  [6, 'Storm Shutter', 'v1.0', 7940, 16, 0, ['shock'], null, 2600, null,
    { shieldShape: 'tower_kite', width: 0.64, height: 0.88, reliefMotif: 'norse_thunder_cross', primaryHex: '#3B5998', secondaryHex: '#90A4AE', trimHex: '#D4AF37', emissiveHex: '#00E5FF', emissiveIntensity: 0.6 },
    'Iconic chamfered tower-kite shield of the elemental Paladins embossed with a thunder-cross relief and copper-gold grounding rim.'],
  [7, 'Deadlight', 'v1.2', 9700, 15, 0, ['poison'], null, 3000, null,
    { shieldShape: 'heraldic_heater', width: 0.58, height: 0.76, reliefMotif: 'central_spine_ridge', primaryHex: '#78827A', secondaryHex: '#464F48', trimHex: '#8C8853', roughness: 0.34 },
    'Angular heraldic pewter-steel heater shield of the Pressed Hand with raised vertical ridge and acid-resistant olive-bronze trim.'],
  [8, 'Binnacle Lid', 'v1.0', 11900, 22, 0, [], null, 3100, null,
    { shieldShape: 'teardrop_lames', width: 0.58, height: 0.86, reliefMotif: 'interlocking_lames', primaryHex: '#9EA7B0', secondaryHex: '#5D4037', trimHex: '#C0C8D0', roughness: 0.28 },
    'Masterwork composite teardrop shield assembled from dozens of overlapping articulated steel and cured-leather lames.'],
  [9, 'Harbour Seal', 'v1.0', 14600, 18, 0, ['ice', 'shock', 'poison'], null, 3200, null,
    { shieldShape: 'hexagonal_tactical', width: 0.60, height: 0.78, reliefMotif: 'tri_ward_nodes', primaryHex: '#B0BEC5', secondaryHex: '#455A64', trimHex: '#80DEEA', emissiveHex: '#4DD0E1', emissiveIntensity: 0.9 },
    'Premier early 3-element tactical hexagonal brushed-titanium shield inlaid with three glowing status-warding rune nodes.'],
  [10, 'Reflector Dish', 'v1.0', 16500, 20, 0, ['fire', 'ice'], null, 4200, null,
    { shieldShape: 'fluted_kite', width: 0.58, height: 0.82, reliefMotif: 'silver_filigree', primaryHex: '#ECEFF1', secondaryHex: '#B0BEC5', trimHex: '#CFD8DC', roughness: 0.12 },
    'Mirror-polished fluted chrome-silver kite shield carried by the Shingle-Picker with ornate thermal-deflecting filigree.'],
  [11, 'Port Lamp', 'v1.0', 23500, 21, 0, ['fire', 'ice', 'shock'], null, 4400, null,
    { shieldShape: 'royal_teardrop', width: 0.58, height: 0.84, reliefMotif: 'faceted_ruby_core', primaryHex: '#B71C1C', secondaryHex: '#880E4F', trimHex: '#FFD54F', metallic: 0.70, roughness: 0.14, emissiveHex: '#FF1744', emissiveIntensity: 0.85 },
    'Regal gold-filigreed teardrop frame housing a large translucent faceted crimson-ruby centerpiece plate.'],
  [12, 'Heliograph', 'v1.0', 31200, 25, 0, ['shock', 'poison'], null, 6200, null,
    { shieldShape: 'pointed_oval_sunburst', width: 0.60, height: 0.90, cutoutCount: 6, reliefMotif: 'radiating_sunburst', primaryHex: '#E6D2A2', secondaryHex: '#CFD8DC', trimHex: '#D4AF37', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.1 },
    'High-tech champagne-gold and platinum Deathless shield carried by The Keeper of the False Light, featuring sunburst cutouts and cyan core.'],
  [13, 'Ice Fender', 'v1.0', 43000, 28, 0, ['ice'], null, 5600, null,
    { shieldShape: 'jagged_glacier_slab', width: 0.64, height: 0.84, spikeCount: 5, reliefMotif: 'glacial_ice', primaryHex: '#B3E5FC', secondaryHex: '#0288D1', trimHex: '#CFD8DC', metallic: 0.35, roughness: 0.14, emissiveHex: '#40C4FF', emissiveIntensity: 1.2 },
    'Thick jagged slab of unmelting arctic glacier ice bound in frost-silver iron clamps, shedding cold mist.'],
  [14, 'Bulkhead', 'v1.0', 60100, 50, 0, [], ['xpGain', 1], 9400, null,
    { shieldShape: 'tower_scutum', width: 0.72, height: 0.98, curvature: 0.24, reliefMotif: 'petrified_stone_grain', primaryHex: '#7D746D', secondaryHex: '#4E4844', trimHex: '#54595E', metallic: 0.30, roughness: 0.62 },
    'Massive rectangular tower barrier carved from ancient grey-brown petrified Stone Forest wood with heavy iron corner brackets (+50 Shield).'],
  [15, 'Rudder Blade', 'v1.2', 71500, 32, 0, ['ice', 'shock'], null, 6360, null,
    { shieldShape: 'nordic_round_kite', width: 0.64, height: 0.76, reliefMotif: 'norse_knotwork', primaryHex: '#5D4037', secondaryHex: '#90A4AE', trimHex: '#B0BEC5', metallic: 0.55, roughness: 0.38 },
    'Rugged Nordic ironwood-and-steel shield carried by the Lantern-Jack, reinforced with interlocking knotwork bands.'],
  [16, 'Sternboard of the Constant Anne', 'v1.2', 82000, 36, 0, ['fire', 'shock'], ['xpGain', 3], 12000, null,
    { shieldShape: 'winged_crest', width: 0.60, height: 0.84, reliefMotif: 'swept_wings_conduit', primaryHex: '#CD9B5A', secondaryHex: '#B0BEC5', trimHex: '#FFD54F', emissiveHex: '#FFB300', emissiveIntensity: 1.0 },
    'Streamlined swept-wing bronze-and-silver shield carried by the Cavalier with glowing amber XPGain+++ conduits.'],
  [17, 'Figurehead\'s Face', 'v1.2', 104300, 40, 0, ['fire', 'dark'], null, 9200, null,
    { shieldShape: 'coffin_pavise', width: 0.58, height: 0.88, spikeCount: 10, reliefMotif: 'iron_maiden_visage', primaryHex: '#373740', secondaryHex: '#1C1C22', trimHex: '#8E8E99', roughness: 0.32 },
    'Gothic coffin-shaped blackened iron shield sculpted with a serene metallic maiden face framed by perimeter spikes.'],
  [18, 'Ensign Board', 'v1.2', 145200, 44, 0, ['fire', 'ice', 'poison'], null, 9100, null,
    { shieldShape: 'round_convex_disc', width: 0.66, height: 0.66, curvature: 0.22, bossStyle: 'embossed_star', reliefMotif: 'concentric_rings', primaryHex: '#B71C1C', secondaryHex: '#ECEFF1', trimHex: '#1565C0', roughness: 0.20 },
    'Circular convex alloy buckler with concentric weathered crimson, silver-white, and cobalt-blue brushed rings around a central star boss.'],
  [19, 'Sharkjaw', 'v1.2', 172800, 50, 0, ['poison'], null, 11200, null,
    { shieldShape: 'fanged_maw', width: 0.64, height: 0.80, spikeCount: 12, reliefMotif: 'beast_jaws', primaryHex: '#3E453B', secondaryHex: '#1E241C', trimHex: '#9CCC65', emissiveHex: '#76FF03', emissiveIntensity: 1.15 },
    'Savage maw-shield with split dark-metal plates lined inward with jagged beast fangs over a glowing toxic-green recess.'],
  [20, 'Split Keel', 'v1.2', 198400, 48, 0, ['fire', 'ice', 'dark'], null, 9940, null,
    { shieldShape: 'bifurcated_twin_prong', width: 0.64, height: 0.90, cutoutCount: 2, reliefMotif: 'demon_hoof_split', primaryHex: '#4A1C1C', secondaryHex: '#1B181F', trimHex: '#8D6E63', emissiveHex: '#FF5252', emissiveIntensity: 0.8 },
    'Deeply bifurcated twin-prong demon-hoof tower shield in charred crimson and obsidian plates bridged by dark iron.'],
  [21, 'Great Wheel', 'v1.2', 242000, 52, 0, ['shock', 'poison', 'dark'], null, 10000, null,
    { shieldShape: 'imperial_pavise', width: 0.68, height: 0.92, reliefMotif: 'eagle_laurels', primaryHex: '#8D6E3F', secondaryHex: '#42464D', trimHex: '#D4AF37', roughness: 0.28 },
    'Imperial gladiator heavy convex pavise in bronze and gunmetal embossed with eagle-wing laurels.'],
  [22, 'Turtleback', 'v1.2', 450000, 60, 0, [], null, 14800, null,
    { shieldShape: 'domed_carapace', width: 0.70, height: 0.82, curvature: 0.32, reliefMotif: 'hex_tortoise_scutes', primaryHex: '#556B2F', secondaryHex: '#333D29', trimHex: '#8D7B58', metallic: 0.45, roughness: 0.42 },
    'Heavy domed reptoid-carapace shield tiled with organic hexagonal olive-bronze tortoise scutes (+60 pure physical Shield).'],
  [23, 'Relit Lamp', 'v1.2', 502000, 54, 0, ['fire', 'light', 'dark'], null, 20350, null,
    { shieldShape: 'phoenix_wings', width: 0.66, height: 0.90, reliefMotif: 'rising_phoenix_crest', primaryHex: '#ECEFF1', secondaryHex: '#37474F', trimHex: '#FFD54F', roughness: 0.16, emissiveHex: '#FFE082', emissiveIntensity: 1.0 },
    'Ceremonial rising-phoenix wing shield of the Iron Guard legions in gilded platinum and dark steel; wards Fire, Light, and Dark.'],
  [24, 'Basalt Hex', 'v1.3', 556400, 60, 0, ['light'], null, 26450, null,
    { shieldShape: 'hexagon_matrix', width: 0.66, height: 0.78, reliefMotif: 'honeycomb_energy_cells', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#FFF59D', roughness: 0.18, emissiveHex: '#FFF59D', emissiveIntensity: 1.3 },
    'Futuristic 6-sided titanium shield tiled with refractive hexagonal white-gold Light-warding energy cells.'],
  [25, 'Leviathan Scale', 'v1.2', 610000, 65, 0, ['fire', 'shock', 'drain'], null, 21500,
    { type: 'boss_drop_free', bossId: 'titan_25', purchasableInStore: false, description: 'Guaranteed free drop upon defeating Deathless King Gortoel in Soul Cell Right (NODE_16).' },
    { shieldShape: 'dragon_skull_crest', width: 0.68, height: 0.90, spikeCount: 8, reliefMotif: 'horned_dragon_cranium', primaryHex: '#3E2723', secondaryHex: '#D7CCC8', trimHex: '#FF6F00', metallic: 0.35, roughness: 0.45, emissiveHex: '#FF3D00', emissiveIntensity: 1.2 },
    'Trophy dragon skull-plate shield dropped by Deathless King Gortoel; wards Fire, Shock, and lethal endgame LifeDrain.'],
  [26, 'Boiler Door', 'v1.3', 750000, 70, 20, [], null, 36000, null,
    { shieldShape: 'smelter_slab', width: 0.68, height: 0.88, spikeCount: 6, reliefMotif: 'furnace_grate_vents', primaryHex: '#3E3A39', secondaryHex: '#211E1E', trimHex: '#FF6D00', roughness: 0.50, emissiveHex: '#FF5722', emissiveIntensity: 1.4 },
    'Heavy industrial smelter-door slab with glowing furnace vents and spiked bashing edges (+70 Shield and +20 Attack).'],
  [27, 'Furnace Grate', 'v1.2', 760750, 72, 0, ['shock', 'light', 'dark'], null, 30500, null,
    { shieldShape: 'volcanic_kite', width: 0.66, height: 0.92, reliefMotif: 'magma_fissure_gold', primaryHex: '#D4AF37', secondaryHex: '#211D1D', trimHex: '#FFAB00', roughness: 0.22, emissiveHex: '#FF6D00', emissiveIntensity: 1.5 },
    'Signature resplendent molten-gold and volcanic-obsidian shield of Deathless King Ealoseum; wards Shock, Light, and Dark.'],
  [28, 'Bellman\'s Porthole', 'v1.2', 1420600, 80, 0, ['shock', 'light', 'drain'], null, 10100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ after defeating Zero Mech.' },
    { shieldShape: 'scifi_riot_panel', width: 0.68, height: 0.94, cutoutCount: 4, reliefMotif: 'reactive_armor_chevrons', primaryHex: '#F5F7FA', secondaryHex: '#546E7A', trimHex: '#00E5FF', roughness: 0.18, emissiveHex: '#00E5FF', emissiveIntensity: 1.7 },
    'Highest Shield stat (+80) in IB1: futuristic white-ceramic Omega/Zero Mech riot shield warding Shock, Light, and Drain.'],
  [29, 'Drowned Porthole', 'v1.2', 1450600, 25, 25, [], null, 25000,
    { type: 'negative_bloodline_10', requiresNegativeBloodline10: true, purchasableInStore: true, description: 'Loaned in Negative Bloodlines (-1 to -10); permanently unlocked in Store after reaching Bloodline -10.' },
    { shieldShape: 'scifi_riot_panel', width: 0.68, height: 0.94, cutoutCount: 4, reliefMotif: 'reactive_armor_chevrons', primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.20, emissiveHex: '#FF1744', emissiveIntensity: 1.9 },
    'Stealth-black carbon-ceramic Dark Mech shield with crimson LED trim (+25 Shield and +25 Attack).'],
];

export const SHIELDS = Object.freeze(RAW_SHIELDS.map(buildShieldEntry));

export const HOLIDAY_HELM_VARIANTS = Object.freeze([
  { id: 'hlm_09_a', code: '09-A', name: 'Rimed', season: 'Winter', startMonth: 1, startDay: 1, endMonth: 1, endDay: 31, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'icicle_crown', primaryHex: '#B3E5FC', secondaryHex: '#E1F5FE', emissiveHex: '#80D8FF', modelPath: 'assets/models/equipment/hlm_09_a.glb', iconPath: 'assets/ui/icons/hlm_09_a.webp', description: 'Rime-crusted steel cap crowned with translucent icicles.' },
  { id: 'hlm_09_b', code: '09-B', name: 'Sweetheart Knot', season: "Valentine's Day", startMonth: 2, startDay: 1, endMonth: 2, endDay: 21, stats: { health: 0, attack: 0, shield: 0, magic: 2 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'cherub_wings_heart', primaryHex: '#F48FB1', secondaryHex: '#FFD54F', emissiveHex: '#FF4081', modelPath: 'assets/models/equipment/hlm_09_b.glb', iconPath: 'assets/ui/icons/hlm_09_b.webp', description: 'Glossy rose-pink and gold cherub-winged helm with heart visor.' },
  { id: 'hlm_09_c', code: '09-C', name: 'Greenweed', season: "St. Patrick's Day", startMonth: 2, startDay: 22, endMonth: 3, endDay: 22, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'shamrock_tophat', primaryHex: '#2E7D32', secondaryHex: '#FFD54F', emissiveHex: '#69F0AE', modelPath: 'assets/models/equipment/hlm_09_c.glb', iconPath: 'assets/ui/icons/hlm_09_c.webp', description: 'Emerald-green shamrock-crested knightly top-hat helm with gold buckle.' },
  { id: 'hlm_09_d', code: '09-D', name: 'Gull\'s Egg', season: 'Easter', startMonth: 3, startDay: 23, endMonth: 4, endDay: 30, stats: { health: 0, attack: 0, shield: 2, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'bunny_ears', primaryHex: '#F8BBD0', secondaryHex: '#B2EBF2', emissiveHex: '#FFF59D', modelPath: 'assets/models/equipment/hlm_09_d.glb', iconPath: 'assets/ui/icons/hlm_09_d.webp', description: 'Pastel Easter-egg dome helm topped with tall white bunny ears.' },
  { id: 'hlm_09_e', code: '09-E', name: 'Spring Tide', season: 'Spring', startMonth: 5, startDay: 1, endMonth: 6, endDay: 14, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'blooming_vines', primaryHex: '#66BB6A', secondaryHex: '#F48FB1', emissiveHex: '#B9F6CA', modelPath: 'assets/models/equipment/hlm_09_e.glb', iconPath: 'assets/ui/icons/hlm_09_e.webp', description: 'Verdant leaf-plated sylvan helm sprouting spring blossoms.' },
  { id: 'hlm_09_f', code: '09-F', name: 'Midsummer Glare', season: 'Summer', startMonth: 6, startDay: 15, endMonth: 8, endDay: 31, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'solar_spikes', primaryHex: '#FFB300', secondaryHex: '#E65100', emissiveHex: '#FFD54F', modelPath: 'assets/models/equipment/hlm_09_f.glb', iconPath: 'assets/ui/icons/hlm_09_f.webp', description: 'Blazing bronze-and-gold solar helm ringed by radiating sunbeams.' },
  { id: 'hlm_09_g', code: '09-G', name: 'Tarpaulin', season: 'Football Season', startMonth: 9, startDay: 1, endMonth: 9, endDay: 30, stats: { health: 0, attack: 0, shield: 2, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'gridiron_stripes', primaryHex: '#6D4C41', secondaryHex: '#B0BEC5', emissiveHex: '#000000', modelPath: 'assets/models/equipment/hlm_09_g.glb', iconPath: 'assets/ui/icons/hlm_09_g.webp', description: 'Stitched brown-leather gridiron football helmet with steel knight facemask.' },
  { id: 'hlm_09_h', code: '09-H', name: 'Corpse-Candle', season: 'Halloween', startMonth: 10, startDay: 1, endMonth: 10, endDay: 31, stats: { health: 0, attack: 2, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'pumpkin_stem', primaryHex: '#EF6C00', secondaryHex: '#2E7D32', emissiveHex: '#FFEA00', modelPath: 'assets/models/equipment/hlm_09_h.glb', iconPath: 'assets/ui/icons/hlm_09_h.webp', description: 'Carved orange Jack-o-lantern pumpkin war-helm with glowing fiery eyes.' },
  { id: 'hlm_09_i', code: '09-I', name: 'Harvest Catch', season: 'Thanksgiving', startMonth: 11, startDay: 1, endMonth: 11, endDay: 30, stats: { health: 2, attack: 0, shield: 0, magic: 0 }, enchantment: makeEnchantment(['gold', 1]), helmCrest: 'turkey_plumage', primaryHex: '#8D6E63', secondaryHex: '#D84315', emissiveHex: '#FFB74D', modelPath: 'assets/models/equipment/hlm_09_i.glb', iconPath: 'assets/ui/icons/hlm_09_i.webp', description: 'Pilgrim buckle-hat and bronze autumn turkey-feather crest helm.' },
  { id: 'hlm_09_j', code: '09-J', name: 'Yule Lantern', season: 'Christmas', startMonth: 12, startDay: 1, endMonth: 12, endDay: 31, stats: { health: 0, attack: 0, shield: 0, magic: 2 }, enchantment: makeEnchantment(['itemDrop', 2]), helmCrest: 'santa_pom_hat', primaryHex: '#C62828', secondaryHex: '#FAFAFA', emissiveHex: '#FFCDD2', modelPath: 'assets/models/equipment/hlm_09_j.glb', iconPath: 'assets/ui/icons/hlm_09_j.webp', description: 'Festive crimson-velvet and white-fur Santa hat over a polished steel knight visor.' },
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
    'Classic medieval close-helm forged in Torn with hinged T-slit visor, riveted brow band, and flared neck gorget.'],
  [2, 'Brass Sou\'wester', 'v1.0', 360, { attack: 1 }, ['gold', 1], 920, null,
    { helmArchetype: 'barbute', visorStyle: 'y_slot', helmCrest: 'sagittal_ridge', primaryHex: '#D4AF37', secondaryHex: '#997A15', trimHex: '#FFE082', roughness: 0.18 },
    'Polished burnished-gold barbute helm with fierce Y-shaped ocular cutout and raised sagittal crest.'],
  [3, 'Riveted Hood', 'v1.0', 420, { shield: 4 }, ['itemDrop', 1], 1200, null,
    { helmArchetype: 'crowned_sallet', visorStyle: 'narrow_slits', spireCount: 5, helmCrest: 'brow_crown_tines', primaryHex: '#3B3F45', secondaryHex: '#22252A', trimHex: '#7A828A', roughness: 0.34 },
    'Blackened iron face-mask helmet worn by Hedge Knights, topped by jagged vertical crown-tines.'],
  [4, 'Binnacle Hood', 'v1.0', 900, { health: 1, shield: 2 }, ['xpGain', 1], 2800, null,
    { helmArchetype: 'executioner_cage', visorStyle: 'iron_grate', hornStyle: 'cheek_spikes', primaryHex: '#595E63', secondaryHex: '#2E3136', roughness: 0.44 },
    'Grim riveted dark-grey executioner hood-helm with menacing swept cheek-spikes.'],
  [5, 'Foghorn', 'v1.0', 1350, null, ['goldDrop', 1], 1500, null,
    { helmArchetype: 'horned_skull', visorStyle: 'skull_sockets', hornStyle: 'wide_bull_horns', primaryHex: '#8A929A', secondaryHex: '#464B50', trimHex: '#C4BBA8', roughness: 0.36 },
    'Iconic helm of the Figurehead-Bearer; skull-like faceplate flanked by two wide outward-sweeping ridged bull horns.'],
  [6, 'Slate Bonnet', 'v1.0', 1500, { health: 2 }, ['gold', 1], 2600, null,
    { helmArchetype: 'armet', visorStyle: 'hawk_beak', primaryHex: '#4A6FA5', secondaryHex: '#283E5E', trimHex: '#CFD8DC', roughness: 0.22 },
    'Worn by Archarin; sleek blued-steel knightly armet with angular hawk-beak visor and silver trim.'],
  [7, 'Lamp Cage', 'v1.0', 1800, { health: 3 }, ['lifeDrop', 1], 1200, null,
    { helmArchetype: 'winged_war_helm', visorStyle: 'open_jaw_nasal', helmCrest: 'feathered_wings', wingScale: 1.0, primaryHex: '#CD9B4A', secondaryHex: '#8D5B24', trimHex: '#FFD54F', roughness: 0.24 },
    'Heroic bronze-and-gold winged war-helm sporting dramatic upward-sweeping feathered temple wings.'],
  [8, 'Bollard', 'v1.0', 2700, { health: 4 }, ['xp', 1], 3600, null,
    { helmArchetype: 'crusader_greathelm', visorStyle: 'cross_slits', primaryHex: '#7D858D', secondaryHex: '#474D54', trimHex: '#C5A059', roughness: 0.32 },
    'Heavy cylindrical crusader greathelm in thick riveted grey steel with brass cross-reinforcement.'],
  [9, 'Feast-Day Hood', 'v1.1', 3000, { magic: 2 }, ['itemDrop', 2], 1000, null,
    { helmArchetype: 'holiday_dynamic', visorStyle: 'festive_knight', helmCrest: 'santa_pom_hat', primaryHex: '#C62828', secondaryHex: '#FAFAFA', trimHex: '#FFD54F', roughness: 0.35 },
    'Magical calendar novelty helmet that dynamically transforms across 10 seasonal holiday models and +2 stat bonuses based on device date.'],
  [10, 'Gilded Figurehead', 'v1.0', 4500, { attack: 2 }, ['gold', 2], 3600, null,
    { helmArchetype: 'royal_mask', visorStyle: 'sculpted_face', helmCrest: 'sun_filigree', primaryHex: '#FFD700', secondaryHex: '#C59B27', trimHex: '#FFF59D', roughness: 0.14 },
    'Opulent solid-gold mask-helm sculpted with stern classical facial features and radiant brow filigree.'],
  [11, 'Tarred Cowl', 'v1.0', 4550, { shield: 4 }, ['itemDrop', 2], 3600, null,
    { helmArchetype: 'obsidian_crown', visorStyle: 'glowing_shadow_slits', spireCount: 2, hornStyle: 'tall_demon_spires', primaryHex: '#18181E', secondaryHex: '#0D0D12', trimHex: '#4A148C', roughness: 0.22, emissiveHex: '#9C27B0', emissiveIntensity: 1.2 },
    'Towering horned matte-black obsidian war-crown of The Dark Knight with twin tall demon-spire horns.'],
  [12, 'Cutwater', 'v1.0', 4620, null, ['goldDrop', 2], 3600, null,
    { helmArchetype: 'murmillo_gladiator', visorStyle: 'twin_perf_grille', helmCrest: 'high_dorsal_box', primaryHex: '#B8860B', secondaryHex: '#5D4037', trimHex: '#D4AF37', roughness: 0.30 },
    'Classic Roman murmillo gladiator helm with broad flanged bronze brim, high dorsal crest, and perforated twin-grille visor.'],
  [13, 'Crew Mask', 'v1.0', 10500, { shield: 6 }, ['gold', 3], 5360, null,
    { helmArchetype: 'centurion_plate', visorStyle: 'cheekguard_t', helmCrest: 'transverse_centurion', primaryHex: '#606870', secondaryHex: '#373D42', trimHex: '#D4AF37', roughness: 0.26 },
    'Elite military centurion plate-helm with transverse metallic crest; prized early Gold+++ farming helmet.'],
  [14, 'Deadeye', 'v1.0', 11800, { health: 6 }, ['lifeDrop', 2], 3600, null,
    { helmArchetype: 'skull_visage', visorStyle: 'hollow_orbits', helmCrest: 'cranium_rivets', primaryHex: '#6E7378', secondaryHex: '#2B2E30', trimHex: '#9EA4AA', roughness: 0.42 },
    'Grim necromantic helmet forged directly into the likeness of a grinning cast-iron skull.'],
  [15, 'Lookout\'s Eye', 'v1.0', 14350, null, ['itemDrop', 2], 4200, null,
    { helmArchetype: 'norse_spectacle', visorStyle: 'spectacle_runes', wingScale: 0.65, helmCrest: 'valkyrie_wings', primaryHex: '#4F565E', secondaryHex: '#2D3238', trimHex: '#B0BEC5', roughness: 0.34 },
    'Worn by the Brute; ancient Norse dark-iron spectacle helm engraved with knotwork runes and temple wings.'],
  [16, 'Knot Crown', 'v1.1', 19500, { magic: 6 }, ['itemDrop', 3], 5040, null,
    { helmArchetype: 'arcane_circlet', visorStyle: 'open_circlet_cheeks', spireCount: 3, primaryHex: '#B0BEC5', secondaryHex: '#1E3A5F', trimHex: '#FFD54F', emissiveHex: '#00E5FF', emissiveIntensity: 1.5 },
    'Arcane steel-and-electrum circlet helm inlaid with glowing sapphire mana conduits (+6 Magic, ItemDrop+++).'],
  [17, 'Eel Hood', 'v1.0', 23000, null, ['lifeDrop', 2], 4300, null,
    { helmArchetype: 'cobra_armet', visorStyle: 'fang_slit', helmCrest: 'cobra_hood_scales', primaryHex: '#4E6E4E', secondaryHex: '#2B3D2B', trimHex: '#A67C38', roughness: 0.26 },
    'Reptilian armet plated in overlapping emerald-and-bronze serpent scales with a flared cobra-hood neck guard.'],
  [18, 'Basalt Cap', 'v1.0', 28200, { health: 6, attack: 4 }, ['xp', 2], 9999, null,
    { helmArchetype: 'dreadnought_close', visorStyle: 'angled_slit', primaryHex: '#3B5959', secondaryHex: '#203333', trimHex: '#80CBC4', roughness: 0.24 },
    'Ultra-dense dark teal-grey adamantine close-helm with sharp faceted cheek-plates matching Basalt-Scale Rig.'],
  [19, 'Harbourmaster\'s Brim', 'v1.1', 37900, { attack: 4, shield: 4 }, ['gold', 2], 5800, null,
    { helmArchetype: 'praetorian_crest', visorStyle: 'imperial_slit', helmCrest: 'bladed_mohawk_sweep', primaryHex: '#CFD8DC', secondaryHex: '#546E7A', trimHex: '#FFD54F', roughness: 0.20 },
    'Worn by the Pressed Hand; imperial Roman praetorian helm in polished steel and gold with tall bladed mohawk crest.'],
  [20, 'Kelp Veil', 'v1.1', 62100, { attack: 9 }, ['xp', 3], 6400, null,
    { helmArchetype: 'tactical_angular', visorStyle: 'v_visor_glow', primaryHex: '#546E7A', secondaryHex: '#263238', trimHex: '#CFD8DC', emissiveHex: '#40C4FF', emissiveIntensity: 1.1 },
    'Aggressive angular Deathless tactical helm with recessed V-slit visor (+9 Attack, XP+++).'],
  [21, 'Mutineer\'s Scarf', 'v1.2', 98100, { attack: 8, shield: 6 }, ['xpGain', 1], 7500, null,
    { helmArchetype: 'duelist_mask', visorStyle: 'fencing_mesh', helmCrest: 'asymmetric_side_fin', primaryHex: '#CFD8DC', secondaryHex: '#455A64', trimHex: '#D4AF37', roughness: 0.22 },
    'Flamboyant duelist mask-helm with asymmetric baroque silver scrollwork and fencing eye-mesh.'],
  [22, 'Crab Shell', 'v1.1', 124900, { health: 8, magic: 4 }, ['lifeDrop', 2], 7800, null,
    { helmArchetype: 'samurai_kabuto', visorStyle: 'oni_mempo', hornStyle: 'crescent_kuwagata', primaryHex: '#37474F', secondaryHex: '#7B1FA2', trimHex: '#D4AF37', roughness: 0.24 },
    'Feudal samurai kabuto helmet worn by Lantern-Jack with flared shikoro neck-lames, mempo mask, and crescent brow horns.'],
  [23, 'Lens Hood', 'v1.0', 148100, { attack: 10, shield: 8 }, ['gold', 2], 8500, null,
    { helmArchetype: 'god_king_crown', visorStyle: 'faceless_v_fluted', helmCrest: 'triple_crown_spires', spireCount: 3, faceless: true, primaryHex: '#E6D5AC', secondaryHex: '#212429', trimHex: '#FFF3D1', metallic: 0.92, roughness: 0.16 },
    'Iconic crown-helm of The Keeper of the False Light: pale champagne-gold cranium rising seamlessly into three sharp crown spires over a completely blank faceless fluted mask and black carbon-mesh neck.'],
  [24, 'Dark Lantern', 'v1.2', 152350, { attack: 12 }, ['lifeDrop', 2], 12000, null,
    { helmArchetype: 'stealth_cowl', visorStyle: 'obsidian_seam', primaryHex: '#1C222B', secondaryHex: '#0F1318', trimHex: '#4FC3F7', roughness: 0.28, emissiveHex: '#00E5FF', emissiveIntensity: 0.95 },
    'Worn by the Iron Guard; stealth hood-helm of fine matte-black chainmail mesh and obsidian-blue visor plates.'],
  [25, 'Urchin Crown', 'v1.2', 192400, null, ['xpGain', 3], 18250, null,
    { helmArchetype: 'demon_coronet', visorStyle: 'ember_slits', spireCount: 6, hornStyle: 'ring_of_demon_horns', primaryHex: '#3E1C1C', secondaryHex: '#1A0D0D', trimHex: '#B71C1C', emissiveHex: '#FF3D00', emissiveIntensity: 1.5 },
    'Sinister blackened-crimson coronet helm ringed with six upward-curving demon horns (XPGain+++).'],
  [26, 'Keeper\'s Circlet', 'v1.2', 475800, { health: 10, magic: 10 }, ['gold', 2], 21300, null,
    { helmArchetype: 'sovereign_greathelm', visorStyle: 'royal_cross', spireCount: 4, helmCrest: 'fleur_de_lis_crown', primaryHex: '#ECEFF1', secondaryHex: '#90A4AE', trimHex: '#FFD700', roughness: 0.14 },
    'Majestic sovereign white-steel greathelm richly inlaid with raised gold fleur-de-lis filigree and integrated crown.'],
  [27, 'Bosun\'s Cap', 'v1.3', 495200, { shield: 16 }, ['goldDrop', 2], 22320, null,
    { helmArchetype: 'aero_speed_helm', visorStyle: 'horizontal_optic_strip', helmCrest: 'swept_aero_fins', primaryHex: '#B0BEC5', secondaryHex: '#37474F', trimHex: '#00E5FF', emissiveHex: '#00E5FF', emissiveIntensity: 1.3 },
    'Compact aerodynamic futuristic speed-helm with swept back-fins and glowing cyan visor strip.'],
  [28, 'Capstan Head', 'v1.3', 620000, { attack: 20 }, ['gold', 3], 32000, null,
    { helmArchetype: 'juggernaut_dreadnought', visorStyle: 'armored_bunker_slit', hornStyle: 'jaw_tusks', primaryHex: '#606770', secondaryHex: '#2F343A', trimHex: '#D4AF37', roughness: 0.30 },
    'Oversized heavily fortified juggernaut war-helm with layered dreadnought brow-plates and tusked jaw-guard (+20 Attack, Gold+++).'],
  [29, 'Prize-Master\'s Hat', 'v1.3', 675000, { health: 16, shield: 8 }, ['xp', 3], 28500, null,
    { helmArchetype: 'warlord_hussar', visorStyle: 'fierce_t_visor', hornStyle: 'swept_cheek_wings', wingScale: 1.15, primaryHex: '#454D57', secondaryHex: '#23282E', trimHex: '#FFD54F', roughness: 0.22 },
    'Dominant warlord helm featuring wide swept cheek-wings, dark Damascus steel plating, and gold victory laurels.'],
  [30, 'Bellman\'s Dome', 'v1.2', 980750, { health: 6, shield: 15 }, ['itemDrop', 4], 54000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ (pairs with Fathom Nine Dress).' },
    { helmArchetype: 'scifi_exo_helm', visorStyle: 'sealed_hud_optics', faceless: true, primaryHex: '#F5F7FA', secondaryHex: '#455A64', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.85 },
    'Futuristic powered-armor helmet of the Omega XOS-7 set; white-and-gunmetal sealed sci-fi combat visor with cyan HUD optics (ItemDrop++++).'],
  [31, 'Drowned Dome', 'v1.2', 1075000, { attack: 25 }, ['lifeDrop', 2], 75000,
    { type: 'negative_bloodline_10', requiresNegativeBloodline10: true, purchasableInStore: true, description: 'Loaned in Negative Bloodlines (-1 to -10); permanently unlocked in Store after reaching Bloodline -10.' },
    { helmArchetype: 'scifi_exo_helm', visorStyle: 'sealed_hud_optics', faceless: true, primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.1 },
    'Stealth-black carbon-composite variant of Bellman\'s Dome from the Dark Mech set with crimson visor optics (+25 Attack).'],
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
    modelPath: `assets/models/equipment/siris_${id}.glb`,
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
    'Rugged wasteland brigandine of stitched dark-brown boiled leather, cross-chest straps, asymmetrical studded iron pauldron, and tattered tabard (+360 HP).'],
  [2, 'Cork and Canvas Rig', 'v1.0', 6400, 10, 0, null, 7200, null,
    { armorArchetype: 'classical_bronze', plateDensity: 0.55, pauldronStyle: 'segmented_gladiator', chestMotif: 'sculpted_bronze_cuirass', clothTabard: true, primaryHex: '#CD7F32', secondaryHex: '#8B5A2B', trimHex: '#E0A96D', clothHex: '#556B2F', metallic: 0.82, roughness: 0.32 },
    'Burnished reddish-gold bronze cuirass over olive-tan gambeson with tiered Gladiator shoulder lames (+600 HP).'],
  [3, 'Chain-Locker Rig', 'v1.0', 20750, 15, 0, ['xpGain', 1], 10000, null,
    { armorArchetype: 'heavy_iron_plate', plateDensity: 0.72, pauldronStyle: 'riveted_spaulders', chestMotif: 'central_ridge_iron', clothTabard: true, primaryHex: '#686F76', secondaryHex: '#3C4146', trimHex: '#8C949C', clothHex: '#6E2626', roughness: 0.40 },
    'Heavy utilitarian hammered dark-grey iron breastplate with riveted spaulders, chainmail voiders, and burgundy waist-skirt (+900 HP, XPGain+).'],
  [4, 'Copper-Sheathed Rig', 'v1.0', 40850, 21, 0, null, 13400, null,
    { armorArchetype: 'gothic_full_plate', plateDensity: 0.88, pauldronStyle: 'winged_haute_piece', chestMotif: 'fluted_gothic', clothTabard: true, primaryHex: '#CFD8DC', secondaryHex: '#78909C', trimHex: '#D4AF37', clothHex: '#1E3A5F', roughness: 0.20 },
    'Iconic high-medieval Gothic fluted silver-steel full plate worn by The Sacrifice in the Prologue and by Archarin (+1,260 HP).'],
  [5, 'Basalt-Scale Rig', 'v1.0', 96000, 28, 0, null, 16000, null,
    { armorArchetype: 'dreadnought_adamant', plateDensity: 0.94, pauldronStyle: 'spiked_fortress', chestMotif: 'angular_facets', clothTabard: false, primaryHex: '#3B5959', secondaryHex: '#203333', trimHex: '#B89B5E', roughness: 0.24 },
    'Heavy dreadnought harness forged from dark greenish-teal adamantine alloy with sharp geometric chest plates and spiked pauldrons (+1,680 HP).'],
  [6, 'Lampwright\'s Rig', 'v1.0', 204000, 34, 0, null, 18000, null,
    { armorArchetype: 'deathless_helio', plateDensity: 0.92, pauldronStyle: 'swept_solar_collar', chestMotif: 'chevron_ribbed_gold', clothTabard: false, primaryHex: '#E6D5AC', secondaryHex: '#212429', trimHex: '#FFF3D1', metallic: 0.92, roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 0.55 },
    'Signature regal Deathless plate of The Keeper of the False Light; pale champagne-gold chevron cuirass over carbon-weave undersuit (+2,040 HP).'],
  [7, 'Dark-Lantern Rig', 'v1.2', 740000, 52, 0, null, 58000, null,
    { armorArchetype: 'stealth_deathless', plateDensity: 0.90, pauldronStyle: 'razor_shadow_wings', chestMotif: 'overlapping_obsidian_lames', clothTabard: false, primaryHex: '#1C222B', secondaryHex: '#0F1318', trimHex: '#4FC3F7', roughness: 0.22, emissiveHex: '#00E5FF', emissiveIntensity: 0.9 },
    'Worn by the elite Iron Guard; matte obsidian-black and midnight-blue stealth Deathless plate with glowing ice-blue seam accents (+3,120 HP).'],
  [8, 'Fathom Nine Dress', 'v1.2', 1250600, 60, 0, ['xpGain', 3], 96000,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+ after defeating Zero Mech.' },
    { armorArchetype: 'scifi_exoskeleton', plateDensity: 0.96, pauldronStyle: 'hydraulic_mech_servos', chestMotif: 'reactor_ceramic_rig', clothTabard: false, primaryHex: '#F5F7FA', secondaryHex: '#455A64', trimHex: '#00E5FF', roughness: 0.16, emissiveHex: '#00E5FF', emissiveIntensity: 1.85 },
    'Highest Health armor in IB1 (+60 Health = +3,600 HP, XPGain+++): futuristic white-and-gunmetal powered combat exoskeleton with cyan reactor lines.'],
  [9, 'Drowned Fathom Dress', 'v1.2', 1350600, 50, 50, ['xpGain', 3], 150000,
    { type: 'negative_bloodline_10', requiresNegativeBloodline10: true, purchasableInStore: true, description: 'Loaned in Negative Bloodlines (-1 to -10); permanently unlocked in Store after reaching Bloodline -10.' },
    { armorArchetype: 'scifi_exoskeleton', plateDensity: 0.96, pauldronStyle: 'hydraulic_mech_servos', chestMotif: 'reactor_ceramic_rig', clothTabard: false, primaryHex: '#181A1F', secondaryHex: '#2C2F38', trimHex: '#FF1744', roughness: 0.18, emissiveHex: '#FF1744', emissiveIntensity: 2.1 },
    'Spec-ops stealth-black carbon-composite Dark Mech exo-armor with crimson reactor seams; ONLY armor in IB1 granting +50 Attack alongside +50 Health (+3,000 HP).'],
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
    'Cracked weathered grey-iron signet band pulsing with a faint pale-cyan Ice 1 spark inside the fracture.'],
  [2, 'Flare Hitch', 'v1.0', 520, 3, null, [['fire', 1]], 25, 940, null,
    { bandProfile: 'flame_sculpted_gold', bezelStyle: 'claw_prong', primaryHex: '#CD7F32', gemHex: '#FF3D00' },
    'Flame-sculpted bronze-gold band set with a smoldering cabochon fire-opal granting Fire 1.'],
  [3, 'Corposant Bend', 'v1.0', 540, 3, null, [['shock', 1]], 25, 940, null,
    { bandProfile: 'smooth_conduit_cylinder', bezelStyle: 'recessed_circuit', primaryHex: '#607D8B', gemHex: '#00E5FF' },
    'Smooth brushed conduit band etched with glowing electric-blue circuit rings granting Shock 1.'],
  [4, 'Rust Shackle', 'v1.0', 590, 4, null, [['heal', 1]], 28, 940, null,
    { bandProfile: 'pitted_rusted_band', bezelStyle: 'flush_stone', primaryHex: '#8D6E48', roughness: 0.58, gemHex: '#B9F6CA' },
    'Pitted rust-corroded ancient band from Dakmar granting Heal 1.'],
  [5, 'Four-Winds Knot', 'v1.0', 2440, 6, null, [['fire', 1], ['ice', 1], ['shock', 1]], 28, 900, null,
    { bandProfile: 'tri_bezel_silver', bezelStyle: 'triple_gem', gemCount: 3, primaryHex: '#CFD8DC', gemHex: '#40C4FF' },
    'Cheapest multi-spell ring in IB1; ornate tri-bezel silver band set with ruby, glacier, and electric-cyan gems.'],
  [6, 'Lee Hitch', 'v1.0', 4810, 2, null, [['heal', 2], ['shield', 1]], 30, 1700, null,
    { bandProfile: 'floating_halo_arc', bezelStyle: 'halo_crown', primaryHex: '#ECEFF1', gemHex: '#82B1FF' },
    'Polished platinum band crowned by a raised luminous silver-blue defensive halo arc.'],
  [7, 'Verdigris Loop', 'v1.0', 5990, 3, null, [['poison', 2], ['fire', 1], ['shield', 1]], 30, 1600, null,
    { bandProfile: 'coiled_serpent', bezelStyle: 'fang_clutch', gemCount: 3, primaryHex: '#4E5851', gemHex: '#76FF03' },
    'Coiled tarnished-gunmetal serpent ring clutching a glowing toxic-emerald stone.'],
  [8, 'Rime Bend', 'v1.0', 6400, 4, null, [['ice', 2], ['heal', 1], ['shield', 1]], 30, 1900, null,
    { bandProfile: 'carved_glacier_crystal', bezelStyle: 'frost_filigree', primaryHex: '#B3E5FC', metallic: 0.45, roughness: 0.14, gemHex: '#18FFFF' },
    'Thick ring carved directly from translucent arctic-blue glacier crystal rimmed in frosted silver.'],
  [9, 'Grating Knot', 'v1.0', 10500, 6, null, [['light', 2], ['shield', 2]], 32, 2100, null,
    { bandProfile: 'lattice_cage', bezelStyle: 'crisscross_grille', primaryHex: '#78909C', gemHex: '#FFF59D' },
    'Heavy steel signet ring featuring a crisscrossed iron lattice cage over a luminous white-gold Light core.'],
  [10, 'Lightning-Rod Splice', 'v1.0', 14500, 13, null, [['heal', 2], ['fire', 2], ['poison', 2]], 32, 6140, null,
    { bandProfile: 'copper_trace_band', bezelStyle: 'tri_prism', gemCount: 3, primaryHex: '#B87333', secondaryHex: '#37474F', gemHex: '#FF9100' },
    'High-tech bronze-and-titanium band traced with glowing circuit channels feeding a tri-color prism.'],
  [11, 'Thunderhead Bight', 'v1.2', 29200, 8, null, [['shock', 3], ['shield', 2]], 34, 6500, null,
    { bandProfile: 'twin_lightning_bolts', bezelStyle: 'high_voltage_core', primaryHex: '#FFD54F', gemHex: '#00E5FF' },
    'Grand electrum-gold band sculpted as twin opposing lightning bolts around a sapphire core.'],
  [12, 'Calm Loop', 'v1.2', 38800, 16, null, [['heal', 3], ['shield', 2]], 35, 8350, null,
    { bandProfile: 'vine_filigree_gold', bezelStyle: 'vitality_pearl', primaryHex: '#D4AF37', gemHex: '#69F0AE' },
    'Intertwined golden vine-and-leaf filigree band set with a warm glowing emerald-white vitality pearl.'],
  [13, 'Fire-and-Rime Splice', 'v1.0', 75300, 30, null, [['heal', 3], ['fire', 3], ['ice', 3]], 36, 14200, null,
    { bandProfile: 'split_duality', bezelStyle: 'twin_element_halves', gemCount: 2, primaryHex: '#CFD8DC', secondaryHex: '#B71C1C', gemHex: '#FF5252' },
    'Iconic split-duality ring: frosted silver & sapphire on one half, blackened gold & molten ruby on the other (+30 Magic).'],
  [14, 'Sea-Glass Band', 'v1.2', 189000, 1, null, [['poison', 4]], 36, 9350, null,
    { bandProfile: 'seamless_jade_torus', bezelStyle: 'monolithic_jade', primaryHex: '#2E7D32', metallic: 0.15, roughness: 0.12, gemHex: '#76FF03' },
    'Seamless mirror-smooth ring carved from imperial green jade pulsing with Poison 4 mist.'],
  [15, 'Black-Ice Loop', 'v1.2', 239500, 16, null, [['ice', 4], ['heal', 3]], 38, 11800, null,
    { bandProfile: 'cryo_vent_chrome', bezelStyle: 'crystalline_emitter', primaryHex: '#ECEFF1', gemHex: '#00E5FF' },
    'Futuristic brushed-chrome Deathless cryo-emitter band shedding freezing blue vapor.'],
  [16, 'Nameless Knot', 'v1.0', 350000, 6, null, [['dark', 4], ['poison', 4], ['fire', 4]], 38, 18350, null,
    { bandProfile: 'spectral_obsidian', bezelStyle: 'void_eye', gemCount: 3, primaryHex: '#1A1624', gemHex: '#AA00FF' },
    'Void-black obsidian band engraved with spectral reliefs rimmed in violet shadow fire.'],
  [17, 'Leviathan Barb', 'v1.2', 405000, 16, null, [['heal', 4], ['fire', 4]], 38, 24350,
    { type: 'boss_drop_free', bossId: 'titan_21', purchasableInStore: false, description: 'Guaranteed free drop upon defeating Deathless King Kuero in Soul Cell Center (NODE_15).' },
    { bandProfile: 'armored_dragon_scale', bezelStyle: 'ember_scale_crest', primaryHex: '#4E1A1A', secondaryHex: '#D4AF37', gemHex: '#FF3D00' },
    'Trophy ring dropped by Deathless King Kuero; fashioned from an iridescent crimson-and-black dragon scale.'],
  [18, 'Monkey\'s Fist', 'v1.2', 640000, 20, null, [['heal', 5]], 40, 25200, null,
    { bandProfile: 'archaic_heavy_gold', bezelStyle: 'square_sanctuary', gemShape: 'square', primaryHex: '#D4AF37', secondaryHex: '#CFD8DC', gemHex: '#69F0AE' },
    'Heavy square-bezel gold-and-platinum relic ring housing a radiant Heal 5 sanctuary crystal.'],
  [19, 'Tallow Ring', 'v1.0', 752000, 40, null, [['fire', 6], ['poison', 6], ['heal', 4]], 42, 24000, null,
    { bandProfile: 'halo_of_flames', bezelStyle: 'solar_core', gemCount: 3, primaryHex: '#FF8F00', secondaryHex: '#211A1A', gemHex: '#FF1744', emissiveIntensity: 2.2 },
    'Highest +Magic stat (+40) in IB1; blazing gold-and-obsidian band wreathed in sculpted flames with Tier 6 Fire & Poison.'],
  [20, 'Beacon Hitch', 'v1.0', 809200, 4, null, [['fire', 5], ['ice', 5], ['shield', 5]], 42, 57350, null,
    { bandProfile: 'arcane_pyramid_band', bezelStyle: 'all_seeing_triangle', gemShape: 'triangle', primaryHex: '#E6D2A2', secondaryHex: '#90A4AE', gemHex: '#E0F7FA', emissiveIntensity: 2.0 },
    'Mystical triangular all-seeing-eye ring of an ancient shadow cult granting Tier 5 Fire, Ice, and Shield.'],
  [21, 'Escapement Ring', 'v1.2', 1200000, 2, null, [['light', 5]], 40, 54100,
    { type: 'ng_plus', minNgPlus: 1, bossId: 'titan_28', purchasableInStore: true, description: 'Unlocked in Store upon entering NewGame+.' },
    { bandProfile: 'industrial_gear_teeth', bezelStyle: 'cogwheel_core', primaryHex: '#546E7A', secondaryHex: '#CFD8DC', gemHex: '#FFF59D', emissiveIntensity: 2.3 },
    'Precision gunmetal gear-tooth ring taken from an ancient Deathless machine core, glowing with Light 5 energy.'],
  [22, 'Urchin Spine', 'v1.4', 1454000, 1, null, [['heal', 5], ['shock', 6], ['dark', 6]], 45, 68350,
    { type: 'ng_plus', minNgPlus: 1, purchasableInStore: true, description: 'Unlocked in Store in NewGame+.' },
    { bandProfile: 'razor_spiked_iron', bezelStyle: 'thorn_cluster', gemCount: 3, primaryHex: '#2D2936', secondaryHex: '#6A1B9A', gemHex: '#D500F9', emissiveIntensity: 2.4 },
    'Spiked outlaw-warlord iron ring crackling with Heal 5, Shock 6, and Dark 6 arcane power.'],
  [23, 'Drowned Hitch', 'v1.2', 1500000, 0, { attack: 50, shield: 5 }, [], null, 75000,
    { type: 'negative_bloodline_10', requiresNegativeBloodline10: true, purchasableInStore: true, description: 'Loaned in Negative Bloodlines (-1 to -10); permanently unlocked in Store after reaching Bloodline -10.' },
    { bandProfile: 'stealth_carbon_mech', bezelStyle: 'crimson_power_cells', gemCount: 0, primaryHex: '#181A1F', secondaryHex: '#2C2F38', gemHex: '#FF1744', emissiveHex: '#FF1744', emissiveIntensity: 1.9 },
    'Secret Dark Mech tactical ring: grants +50 Attack and +5 Shield instead of active magic spells.'],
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

export const DARK_MECH_LOADOUT_IDS = Object.freeze({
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
      throw new Error(`Unknown IB1 item category: ${category}`);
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

  if (rule.type === 'boss_kill_store' && rule.bossId === 'titan_07') {
    return Boolean(
      unlockState?.defeatedGodKing ||
        uf.defeatedGodKing ||
        unlockState?.infinityBladeStoreUnlocked ||
        (unlockState?.godKingKillsTotal ?? 0) > 0 ||
        (unlockState?.godKingKills ?? 0) > 0
    );
  }
  if (rule.requiresNegativeBloodline10) {
    return Boolean(
      unlockState?.reachedNegativeBloodline10 ||
        uf.reachedNegativeBloodline10 ||
        unlockState?.darkMechUnlocked ||
        (typeof unlockState?.bloodline === 'number' && unlockState.bloodline <= -10)
    );
  }
  if (rule.bossId === 'titan_28' && !unlockState?.defeatedZeroMech && !uf.defeatedZeroMech && ngPlus < 1) {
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
    darkMechLoadout: DARK_MECH_LOADOUT_IDS,
    weapons: WEAPONS,
    shields: SHIELDS,
    helmets: HELMETS,
    holidayHelmVariants: HOLIDAY_HELM_VARIANTS,
    armors: ARMORS,
    rings: RINGS,
  };
}
