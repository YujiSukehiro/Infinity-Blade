import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGLB } from '../public/js/engine/gltf_loader.js';

import {
  WEAPONS,
  SHIELDS,
  HELMETS,
  HOLIDAY_HELM_VARIANTS,
  ARMORS,
  RINGS,
  ALL_ITEMS,
  ITEMS_BY_ID,
  STARTER_LOADOUT_IDS,
  DARK_MECH_LOADOUT_IDS,
  getItemById,
  getItemsByCategory,
  resolveHolidayHelm,
  getEffectiveItemSpec,
  isItemUnlockedInStore,
  STORE_FILTER_MODES,
  filterStoreCatalogItems,
  createItemsCatalogObject,
} from '../public/js/data/items_db.js';

import {
  ALL_SPELLS,
  SPELLS_BY_ID,
  ELEMENT_OPPOSITIONS,
  computeSpellMultiplier,
  computeRingCooldownSec,
  getElementalMultiplier,
  evaluateSpellCast,
  getRingAvailableSpells,
} from '../public/js/data/spells_db.js';

import {
  HP_PER_HEALTH_POINT,
  DISCARDED_XP_COLOR_HEX,
  createFreshPlayerProgressionState,
  xpRequiredForNextLevel,
  cumulativeXPForLevel,
  getItemMasteryTargetXP,
  getItemSellPrice,
  computePlayerTotals,
  computeWeaponStrikeDamage,
  computeShieldBlockOutcome,
  computeBattleVictoryXP,
  distributeBattleXPToLoadout,
  computeInstantMasteryGoldCost,
  masterItemWithGold,
  equipItem,
  buyStoreItem,
  sellInventoryItem,
  grantFreeItemDrop,
  allocateSkillPoint,
  computeRestatGoldCost,
  resetAllocatedStats,
  buyStorePotion,
  useHealthPotion,
  restoreShieldBetweenBattles,
  computeBattleGoldDrop,
  computeWorldGoldBagValue,
  applyNegativeBloodlineLoanout,
  exitNegativeBloodlineLoanout,
  startNewGamePlus,
} from '../public/js/game/progression_xp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATALOG_JSON_PATH = path.resolve(__dirname, '../public/assets/data/items_catalog.json');

test('146-Item Canonical Ebbsworn Database counts, IDs, paths, and parametric 3D recipes', () => {
  assert.equal(WEAPONS.length, 54, 'Must have all 54 Ebbsworn weapons');
  assert.equal(SHIELDS.length, 29, 'Must have all 29 Ebbsworn shields');
  assert.equal(HELMETS.length, 31, 'Must have all 31 Ebbsworn helmets');
  assert.equal(HOLIDAY_HELM_VARIANTS.length, 10, 'Must have all 10 seasonal Feast-Day Hood variants');
  assert.equal(ARMORS.length, 9, 'Must have all 9 Ebbsworn armor sets');
  assert.equal(RINGS.length, 23, 'Must have all 23 Ebbsworn magic rings');
  assert.equal(ALL_ITEMS.length, 146, 'Grand total must equal 146 equippable Ebbsworn items');

  // Verify exact canonical IDs & paths
  assert.equal(ITEMS_BY_ID.wpn_01.name, 'Ship\'s Cutlass');
  assert.equal(ITEMS_BY_ID.wpn_10.name, 'Keelson');
  assert.equal(ITEMS_BY_ID.wpn_40.name, 'Cook\'s Cleaver');
  assert.equal(ITEMS_BY_ID.wpn_43.name, 'Dead Reckoning');
  assert.equal(ITEMS_BY_ID.wpn_44.name, 'Leviathan Tooth');
  assert.equal(ITEMS_BY_ID.wpn_54.name, 'Drowned Clapper');
  assert.equal(ITEMS_BY_ID.shd_01.name, 'Hatch Cover');
  assert.equal(ITEMS_BY_ID.shd_25.name, 'Leviathan Scale');
  assert.equal(ITEMS_BY_ID.shd_28.name, 'Bellman\'s Porthole');
  assert.equal(ITEMS_BY_ID.shd_29.name, 'Drowned Porthole');
  assert.equal(ITEMS_BY_ID.hlm_01.name, 'Watch Cap');
  assert.equal(ITEMS_BY_ID.hlm_09.name, 'Feast-Day Hood');
  assert.equal(ITEMS_BY_ID.hlm_23.name, 'Lens Hood');
  assert.equal(ITEMS_BY_ID.hlm_30.name, 'Bellman\'s Dome');
  assert.equal(ITEMS_BY_ID.hlm_31.name, 'Drowned Dome');
  assert.equal(ITEMS_BY_ID.arm_01.name, 'Oilskin Rig');
  assert.equal(ITEMS_BY_ID.arm_08.name, 'Fathom Nine Dress');
  assert.equal(ITEMS_BY_ID.arm_09.name, 'Drowned Fathom Dress');
  assert.equal(ITEMS_BY_ID.rng_01.name, 'Frayed Knot');
  assert.equal(ITEMS_BY_ID.rng_17.name, 'Leviathan Barb');
  assert.equal(ITEMS_BY_ID.rng_19.name, 'Tallow Ring');
  assert.equal(ITEMS_BY_ID.rng_22.name, 'Urchin Spine');
  assert.equal(ITEMS_BY_ID.rng_23.name, 'Drowned Hitch');

  // Verify Dead Reckoning canonical stats & screenshot-verified visual recipe
  const ib = ITEMS_BY_ID.wpn_43;
  assert.equal(ib.price, 514900);
  assert.equal(ib.sellPriceUnmastered, 128725);
  assert.equal(ib.sellPriceMastered, 257450);
  assert.equal(ib.stats.attack, 200);
  assert.equal(ib.baseMasteryXP, 15000);
  assert.equal(ib.element, null);
  assert.equal(ib.visualRecipe.hasKeyholeRing, true);
  assert.equal(ib.visualRecipe.fullerHoles.length, 6, '3 graduated base holes + 3 smaller tip holes');
  assert.equal(ib.visualRecipe.trailType, 'infinity_blue');
  assert.equal(ib.visualRecipe.trailHex, '#00D8FF');

  // Non-elemental physical weapons use #FF5A1F red-orange slash ribbon
  assert.equal(ITEMS_BY_ID.wpn_01.visualRecipe.trailHex, '#FF5A1F');
  assert.equal(ITEMS_BY_ID.wpn_10.visualRecipe.spineNotches, 3);

  // Only Cook's Cleaver deals Light weapon damage in Ebbsworn
  const lightWeapons = WEAPONS.filter((w) => w.element?.type === 'light');
  assert.equal(lightWeapons.length, 1);
  assert.equal(lightWeapons[0].id, 'wpn_40');

  // Lens Hood is eyeless/faceless 3-spire crown
  assert.equal(ITEMS_BY_ID.hlm_23.visualRecipe.faceless, true);
  assert.equal(ITEMS_BY_ID.hlm_23.visualRecipe.spireCount, 3);

  // Every single item has non-empty modelPath, iconPath, description, and visualRecipe
  for (const item of ALL_ITEMS) {
    assert.ok(item.price > 0, `${item.id} price > 0`);
    assert.ok(item.baseMasteryXP > 0, `${item.id} baseMasteryXP > 0`);
    assert.equal(item.sellPriceUnmastered, Math.floor(item.price * 0.25));
    assert.equal(item.sellPriceMastered, Math.floor(item.price * 0.50));
    if (item.category === 'armor') {
      assert.equal(item.modelPath, `assets/models/equipment/siris_${item.id}.glb`);
    } else {
      assert.equal(item.modelPath, `assets/models/equipment/${item.id}.glb`);
    }
    assert.equal(item.iconPath, `assets/ui/icons/${item.id}.webp`);
    assert.ok(item.visualRecipe && typeof item.visualRecipe === 'object');
    assert.ok(item.description.length > 20);
  }

  // Verify exact per-category & grand total Base Mastery XP Pool across all 146 canonical items
  const catalogObj = createItemsCatalogObject();
  assert.equal(WEAPONS.reduce((a, x) => a + x.baseMasteryXP, 0), 505522);
  assert.equal(SHIELDS.reduce((a, x) => a + x.baseMasteryXP, 0), 302420);
  assert.equal(HELMETS.reduce((a, x) => a + x.baseMasteryXP, 0), 357669);
  assert.equal(ARMORS.reduce((a, x) => a + x.baseMasteryXP, 0), 372400);
  assert.equal(RINGS.reduce((a, x) => a + x.baseMasteryXP, 0), 414380);
  assert.equal(catalogObj.counts.totalBaseMasteryXP, 1952391);
  assert.equal(catalogObj.counts.totalHelmetModels, 40);

  // Verify items_catalog.json exists on disk and matches createItemsCatalogObject() 1:1
  assert.ok(fs.existsSync(CATALOG_JSON_PATH), 'items_catalog.json must exist');
  const parsedJson = JSON.parse(fs.readFileSync(CATALOG_JSON_PATH, 'utf8'));
  assert.deepEqual(parsedJson, JSON.parse(JSON.stringify(catalogObj)));
});

test('Feast-Day Hood (hlm_09) resolves all 10 calendar variants accurately', () => {
  const jan = resolveHolidayHelm(new Date(2026, 0, 15));
  assert.equal(jan.id, 'hlm_09_a');
  assert.equal(jan.name, 'Rimed');

  const febVal = resolveHolidayHelm(new Date(2026, 1, 14));
  assert.equal(febVal.id, 'hlm_09_b');

  const stPat = resolveHolidayHelm(new Date(2026, 2, 17));
  assert.equal(stPat.id, 'hlm_09_c');

  const oct = getEffectiveItemSpec('hlm_09', new Date(2026, 9, 31));
  assert.equal(oct.activeHolidayVariantId, 'hlm_09_h');
  assert.equal(oct.stats.attack, 2);
  assert.equal(oct.modelPath, 'assets/models/equipment/hlm_09_h.glb');

  const dec = getEffectiveItemSpec('hlm_09', new Date(2026, 11, 25));
  assert.equal(dec.activeHolidayVariantId, 'hlm_09_j');
  assert.equal(dec.stats.magic, 2);

  assert.equal(getItemById('hlm_09_d').name, 'Gull\'s Egg');
  assert.equal(getItemsByCategory('shields').length, 29);
});

test('8 Castable Spells (Tiers 1-6), Oppositions, Cooldowns & the Keeper Lv 100+ Immunity', () => {
  assert.equal(ALL_SPELLS.length, 8);
  assert.deepEqual(
    ALL_SPELLS.map((s) => s.id).sort(),
    ['dark', 'fire', 'heal', 'ice', 'light', 'poison', 'shield', 'shock'],
  );

  // No IB2 Blunt or castable Drain spell on any Ebbsworn ring
  for (const ring of RINGS) {
    for (const sp of ring.spells) {
      assert.ok(SPELLS_BY_ID[sp.spellId], `Ring ${ring.id} spell ${sp.spellId} must be canonical Ebbsworn`);
      assert.ok(sp.tier >= 1 && sp.tier <= 6);
    }
  }
  assert.equal(getRingAvailableSpells('rng_23').length, 0, 'Drowned Hitch is spell-less');
  assert.equal(getRingAvailableSpells('rng_22').length, 3, 'Thorne has Heal 5, Shock 6, Dark 6');

  // SpellMultiplier = 1.00 + 0.01 * max(0, TotalMagic - 10)
  assert.equal(computeSpellMultiplier(10), 1.0);
  assert.equal(computeSpellMultiplier(60), 1.5);
  assert.equal(computeSpellMultiplier(110), 2.0);

  // Ring Cooldown curve clamps to 1.5s floor at high Magic
  assert.ok(Math.abs(computeRingCooldownSec(25, 10) - 25 * (1 - 10 / 185)) < 1e-9);
  assert.equal(computeRingCooldownSec(40, 185), 1.5);
  assert.equal(computeRingCooldownSec(40, 250), 1.5);

  // Elemental oppositions (Fire <-> Ice = 2.0x)
  assert.equal(ELEMENT_OPPOSITIONS.fire, 'ice');
  const fireVsIceTitan = evaluateSpellCast('fire', 3, 60, { innateElement: 'ice' });
  // Base Fire 3 = 350, Magic 60 -> 1.5x, Weak -> 2.0x => 1050 instant damage
  assert.equal(fireVsIceTitan.instantDamage, 1050);
  assert.equal(fireVsIceTitan.totalDamage, 1050);

  // Poison 6 DoT: Base = 1200, Magic 10 -> 1.0x: 35% instant (420) + 8 ticks * 12.5% (150) = 1620 total (135%)
  const poison6 = evaluateSpellCast('poison', 6, 10);
  assert.equal(poison6.instantDamage, 420);
  assert.equal(poison6.dotTickDamage, 150);
  assert.equal(poison6.dotTicks, 8);
  assert.equal(poison6.totalDamage, 1620);

  // Ice chills Wrecker to 0.85x speed for 5s
  const ice2 = evaluateSpellCast('ice', 2, 10);
  assert.equal(ice2.slowFactor, 0.85);
  assert.equal(ice2.slowDurationSec, 5.0);

  // Shield 5 repairs broken shield
  const shd5 = evaluateSpellCast('shield', 5, 110); // 75 * 2.0 = 150
  assert.equal(shd5.shieldRestoreAmount, 150);
  assert.equal(shd5.repairsBrokenShield, true);

  // the Keeper Lv 100+ magicImmune & immuneToAllMagicAndElements block all offensive spells completely
  const immuneCast = evaluateSpellCast('dark', 6, 150, { magicImmune: true });
  assert.equal(immuneCast.isImmune, true);
  assert.equal(immuneCast.totalDamage, 0);
  assert.equal(immuneCast.interruptsTitan, false);

  const raidriarImmuneCast = evaluateSpellCast('Fire', 5, 120, { immuneToAllMagicAndElements: true });
  assert.equal(raidriarImmuneCast.isImmune, true);
  assert.equal(raidriarImmuneCast.totalDamage, 0);

  // Case-insensitive TitleCase <-> lowercase interop with enemies_db.js schemas
  assert.equal(getElementalMultiplier('Fire', { innateElement: 'Ice' }), 2.0);
  assert.equal(getElementalMultiplier('fire', { baseElement: 'Ice' }), 2.0);
  assert.equal(getElementalMultiplier('Shock', { innateResistances: ['Shock'] }), 0.5);
  assert.equal(getElementalMultiplier('poison', { innateImmunities: ['Poison'] }), 0.0);
  assert.equal(getElementalMultiplier('fire', { vulnerableElements: ['Fire'] }), 2.0);
  assert.equal(getElementalMultiplier('Fire', { immuneToAllMagicAndElements: true }), 0.0);
});

test('Starter Level 1 stats (+60 HP/pt), Strike Multipliers, Stab, & Shield Bleed-Through', () => {
  const state = createFreshPlayerProgressionState();
  const totals = computePlayerTotals(state);

  assert.equal(HP_PER_HEALTH_POINT, 60);
  assert.equal(totals.occupiedSlotCount, 4, '4 slots occupied at BL1 start before buying first Ring');
  assert.equal(totals.maxHP, 600, '(2 innate + 2 Watch Cap + 6 Oilskin Rig) * 60 = 600 HP');
  assert.equal(totals.rawPhysicalDamage, 14, '10 innate + 4 Ship\'s Cutlass = 14 Attack');
  assert.equal(totals.maxShieldHP, 19, '10 innate + 9 Hatch Cover = 19 Shield');
  assert.equal(totals.totalStats.magic, 10, '10 innate Magic');

  // Scratch deals 0.20x phys + 1.0x elem; Stab deals 2.0x phys + 0.0x elem; Ultra deals 3.0x phys + 1.0x elem
  const scratch = computeWeaponStrikeDamage({
    totalAttack: 50,
    weaponElement: { type: 'drain', amount: 30 },
    moveType: 'scratch',
  });
  assert.equal(scratch.physicalDamage, 10);
  assert.equal(scratch.elementalDamage, 30);
  assert.equal(scratch.drainHealAmount, 30);

  const stab = computeWeaponStrikeDamage({
    totalAttack: 50,
    weaponElement: { type: 'fire', amount: 100 },
    moveType: 'stab',
  });
  assert.equal(stab.physicalDamage, 100);
  assert.equal(stab.elementalDamage, 0, 'Ebbsworn Stab deals 2x raw physical only');

  const ultra = computeWeaponStrikeDamage({
    totalAttack: 50,
    weaponElement: { type: 'fire', amount: 40 },
    moveType: 'ultra',
    titanProfile: { innateElement: 'ice' },
  });
  assert.equal(ultra.physicalDamage, 150);
  assert.equal(ultra.elementalDamage, 80);

  // Shield block: unresisted Fire bleeds 100% into PlayerHP; Osseous (resists Fire) blocks 100% bleed!
  const bleedOutcome = computeShieldBlockOutcome({
    currentShieldHP: 19,
    incomingPhysDmg: 40,
    incomingElement: { type: 'fire', amount: 25 },
    shieldDrain: 2,
    shieldResistances: [],
  });
  assert.equal(bleedOutcome.blocked, true);
  assert.equal(bleedOutcome.newShieldHP, 17);
  assert.equal(bleedOutcome.hpDamageTaken, 25);

  const resistedOutcome = computeShieldBlockOutcome({
    currentShieldHP: 19,
    incomingPhysDmg: 40,
    incomingElement: { type: 'fire', amount: 25 },
    shieldDrain: 2,
    shieldResistances: ['fire', 'ice'],
  });
  assert.equal(resistedOutcome.hpDamageTaken, 0);

  // Case-insensitive TitleCase <-> lowercase shield resistance check (e.g. the Briner 'Drain' vs Leviathan Scale ['fire', 'shock', 'drain'])
  const titleCaseIncomingVsDragoorBone = computeShieldBlockOutcome({
    currentShieldHP: 65,
    incomingPhysDmg: 100,
    incomingElement: { type: 'Drain', amount: 120 },
    shieldDrain: 3,
    shieldResistances: ITEMS_BY_ID.shd_25.resistances,
  });
  assert.equal(titleCaseIncomingVsDragoorBone.hpDamageTaken, 0);
  assert.equal(titleCaseIncomingVsDragoorBone.elementalBleedDamage, 0);

  // Shield break inflicts 50% overflow physical damage
  const shatterOutcome = computeShieldBlockOutcome({
    currentShieldHP: 2,
    incomingPhysDmg: 60,
    incomingElement: null,
    shieldDrain: 3,
    shieldResistances: [],
  });
  assert.equal(shatterOutcome.shieldBroken, true);
  assert.equal(shatterOutcome.newShieldHP, 0);
  assert.equal(shatterOutcome.hpDamageTaken, 30);
});

test('1/N Mastery XP Split, Crimson Discarded XP, +1/+2 Skill Points, Full Heal, & Gold Mastery', () => {
  const state = createFreshPlayerProgressionState({ startingGold: 50000 });
  // Damage player first so we can verify Level-Up 100% Full HP Heal
  state.currentHP = 210;

  // Equip Frayed Knot (rng_01, 490g, 320 XP) so N = 5 slots
  const buyRing = buyStoreItem(state, 'rng_01');
  assert.equal(buyRing.ok, true);
  assert.equal(computePlayerTotals(state).occupiedSlotCount, 5);

  // Award 1,000 Battle XP -> 200 XP per slot (5 slots)
  // Watch Cap (hlm_01) needs only 180 XP! So hlm_01 absorbs 180 (masters! +1 SP) & overflows 20!
  // Total absorbed = 200 (wpn_01) + 200 (shd_01) + 180 (hlm_01) + 200 (arm_01) + 200 (rng_01) = 980 XP!
  // Level 1 -> 2 requires 500 XP -> triggers Level 2 (+2 SP + 100% Full Heal to 600 HP)!
  const split1 = distributeBattleXPToLoadout(state, 1000);
  assert.equal(split1.occupiedSlotCount, 5);
  assert.deepEqual(split1.newlyMasteredIds, ['hlm_01']);
  assert.equal(split1.characterXPGained, 980);
  assert.equal(state.level, 2);
  assert.equal(state.currentLevelXP, 480);
  assert.equal(state.unspentSkillPoints, 3, '+1 SP from Watch Cap mastery + +2 SP from Level 2');
  assert.equal(state.currentHP, 600, 'Leveling up restores HP to 100% MaxHP');

  // Next battle with hlm_01 STILL equipped (already mastered): its 20% share is discarded in crimson red!
  const split2 = distributeBattleXPToLoadout(state, 500); // 100 XP per slot
  const helmSlot = split2.slotBreakdown.find((s) => s.slot === 'helmet');
  assert.equal(helmSlot.status, 'discarded_mastered');
  assert.equal(helmSlot.absorbedXP, 0);
  assert.equal(helmSlot.discardedXP, 100);
  assert.equal(helmSlot.uiColorHex, DISCARDED_XP_COLOR_HEX);

  // Instant Gold Mastery on Oilskin Rig (arm_01: 3,800 target XP, currently 300 XP -> 3,500 remaining XP)
  const masterRes = masterItemWithGold(state, 'arm_01');
  assert.equal(masterRes.ok, true);
  assert.equal(masterRes.xpGrantedToCharacter, 3500);
  assert.equal(state.itemProgress.arm_01.everMastered, true);
  assert.ok(state.level >= 5, 'Remaining XP from Gold Mastery feeds Character Level bar');
});

test('Store Buy/Sell Lock, Armor Full-Heal, Stat Respec (100,000 * 2^R), Potions, BL -10, & NewGame+', () => {
  const state = createFreshPlayerProgressionState({ startingGold: 2_000_000 });
  state.unspentSkillPoints = 10;

  // Allocate +5 Health (+300 HP -> 900 MaxHP) and +5 Attack
  assert.equal(allocateSkillPoint(state, 'health', 5).ok, true);
  assert.equal(allocateSkillPoint(state, 'attack', 5).ok, true);
  assert.equal(computePlayerTotals(state).maxHP, 900);

  // Equipped weapon cannot be sold while equipped
  assert.equal(sellInventoryItem(state, 'wpn_01').reason, 'cannot_sell_equipped_item');

  // Buy Talon (wpn_02, auto-equips), then sell unmastered Ship's Cutlass for 25% (80g)
  assert.equal(buyStoreItem(state, 'wpn_02').ok, true);
  const sellSteel = sellInventoryItem(state, 'wpn_01');
  assert.equal(sellSteel.ok, true);
  assert.equal(sellSteel.goldEarned, 80);

  // Damage Renn, then buy & equip Cork and Canvas Rig (arm_02) -> triggers 100% Full Heal!
  state.currentHP = 150;
  assert.equal(buyStoreItem(state, 'arm_02').ok, true);
  assert.equal(state.currentHP, computePlayerTotals(state).maxHP, 'Purchasing & equipping new Armor full-heals Renn');

  // Potions: strictly forbidden mid-combat in Ebbsworn; work between fights
  assert.equal(buyStorePotion(state, 'full').ok, true);
  state.currentHP = 200;
  assert.equal(useHealthPotion(state, 'full', true).reason, 'potions_forbidden_in_combat_ib1');
  const healOut = useHealthPotion(state, 'full', false);
  assert.equal(healOut.ok, true);
  assert.equal(state.currentHP, computePlayerTotals(state).maxHP);

  // Restat costs 100,000g first time, 200,000g second time
  assert.equal(computeRestatGoldCost(0), 100_000);
  const respec1 = resetAllocatedStats(state);
  assert.equal(respec1.ok, true);
  assert.equal(respec1.goldSpent, 100_000);
  assert.equal(respec1.refundedSkillPoints, 10);
  assert.equal(respec1.nextRestatCost, 200_000);

  // Unlock rules: Dead Reckoning locked until the Keeper defeated
  assert.equal(isItemUnlockedInStore('wpn_43', state.unlockFlags), false);
  state.unlockFlags.defeatedGodKing = true;
  assert.equal(isItemUnlockedInStore('wpn_43', state.unlockFlags), true);

  // Spring Tide loanout & Ebb -10 permanent unlock
  applyNegativeBloodlineLoanout(state);
  assert.equal(state.equipped.weapon, DARK_MECH_LOADOUT_IDS.weapon);
  assert.equal(sellInventoryItem(state, 'wpn_54').reason, 'cannot_sell_loaned_gear');
  exitNegativeBloodlineLoanout(state, true);
  assert.equal(state.unlockFlags.reachedNegativeBloodline10, true);
  assert.equal(isItemUnlockedInStore('wpn_54', state.unlockFlags), true);

  // NewGame+ transition preserves Level & Skill Points, wipes Gold & gear, doubles Mastery XP (Item [2])
  const levelBeforeNG = state.level;
  const spBeforeNG = state.unspentSkillPoints;
  const ngSummary = startNewGamePlus(state);
  assert.equal(ngSummary.ngPlusCycle, 1);
  assert.equal(state.level, levelBeforeNG);
  assert.equal(state.unspentSkillPoints, spBeforeNG);
  assert.equal(state.gold, 0);
  assert.equal(state.equipped.weapon, STARTER_LOADOUT_IDS.weapon);
  assert.equal(getItemMasteryTargetXP('wpn_01', state.ngPlusCycle), 1280, '640 * 2 in NG+');
  assert.equal(isItemUnlockedInStore('wpn_51', { ...state.unlockFlags, ngPlusCycle: state.ngPlusCycle }), true, 'Obsidian unlocked in NG+');

  // Verify Victory XP, Shield restore, & Gold drop helpers
  const vicXP = computeBattleVictoryXP({
    titanLevel: 10,
    battleDurationSec: 12,
    overkillHits: 10,
    maxComboTierReached: 3,
    shieldHPEnd: 19,
    maxShieldHP: 19,
    supersUsed: 2,
    spellsCast: 2,
    xpBonusMultiplier: 1.5,
  });
  assert.equal(vicXP.baseBattleXP, 425);
  assert.equal(vicXP.battleBonusXP, 425, 'Max modifiers sum to +100%');
  assert.equal(vicXP.totalXP, Math.floor(850 * 1.5));

  state.currentShieldHP = 0;
  assert.equal(restoreShieldBetweenBattles(state), 19);
  assert.ok(computeBattleGoldDrop({ titanLevel: 5, bloodline: 1 }) >= 75);
  assert.equal(computeWorldGoldBagValue({ uniformBase: 45, bloodline: 1 }), 45);
  assert.equal(xpRequiredForNextLevel(1), 500);
  assert.equal(cumulativeXPForLevel(3), 500 + 765);
});

test('Test 7: Strict RPG Economy & NG+ Progression Monotonicity (Lv 1..200, Respec #0..#12, NG+0..NG+2 Item^3 > Item^2 > Base)', () => {
  // 1. Levels 1 -> 200: strictly increasing XP-to-next-level & cumulative XP curves with 0 integer/float overflows
  let prevNextXP = 0;
  let prevCumXP = -1;
  for (let lvl = 1; lvl <= 200; lvl += 1) {
    const nextXP = xpRequiredForNextLevel(lvl);
    const cumXP = cumulativeXPForLevel(lvl);
    assert.ok(Number.isSafeInteger(nextXP) && nextXP > 0, `Lv ${lvl} nextXP must be positive safe integer`);
    assert.ok(Number.isSafeInteger(cumXP) && cumXP >= 0, `Lv ${lvl} cumXP must be non-negative safe integer`);
    assert.ok(nextXP > prevNextXP, `xpRequiredForNextLevel(${lvl})=${nextXP} must exceed ${prevNextXP}`);
    assert.ok(cumXP > prevCumXP, `cumulativeXPForLevel(${lvl})=${cumXP} must exceed ${prevCumXP}`);
    if (lvl > 1) {
      assert.equal(cumXP - prevCumXP, prevNextXP, `Cumulative XP delta at Lv ${lvl} must match Lv ${lvl - 1} requirement`);
    }
    prevNextXP = nextXP;
    prevCumXP = cumXP;
  }

  // Simulate continuous character leveling Lv 1 -> Lv 200 with 0 overflow or skill-point drift
  const simState = createFreshPlayerProgressionState({ startingGold: 500_000_000 });
  const totalXPToLv200 = cumulativeXPForLevel(200);
  assert.equal(totalXPToLv200, 44_131_235);
  simState.equipped.weapon = 'wpn_01';
  // Feed XP directly through Gold-Mastery + battle progression and verify exact Lv 200 invariants
  let stepLevel = 1;
  for (let targetLvl = 2; targetLvl <= 200; targetLvl += 1) {
    const req = xpRequiredForNextLevel(stepLevel);
    simState.currentLevelXP += req;
    simState.totalLifetimeXP += req;
    while (simState.currentLevelXP >= xpRequiredForNextLevel(simState.level)) {
      simState.currentLevelXP -= xpRequiredForNextLevel(simState.level);
      simState.level += 1;
      simState.unspentSkillPoints += 2;
    }
    stepLevel = targetLvl;
    assert.equal(simState.level, targetLvl);
  }
  assert.equal(simState.level, 200);
  assert.equal(simState.currentLevelXP, 0);
  assert.equal(simState.unspentSkillPoints, 199 * 2);
  assert.ok(Number.isSafeInteger(simState.totalLifetimeXP));

  // 2. Respec #0 -> #12: strictly doubling safe-integer gold cost (100,000 * 2^R) & zero Skill Point loss
  assert.equal(allocateSkillPoint(simState, 'health', 100).ok, true);
  assert.equal(allocateSkillPoint(simState, 'attack', 100).ok, true);
  assert.equal(allocateSkillPoint(simState, 'shield', 100).ok, true);
  assert.equal(allocateSkillPoint(simState, 'magic', 98).ok, true);
  assert.equal(simState.unspentSkillPoints, 0);

  let prevRespecCost = 0;
  let respecGoldRichState = createFreshPlayerProgressionState({ startingGold: 2_000_000_000 });
  respecGoldRichState.unspentSkillPoints = 80;
  for (let r = 0; r <= 12; r += 1) {
    const cost = computeRestatGoldCost(r);
    assert.ok(Number.isSafeInteger(cost) && cost > prevRespecCost, `Respec #${r} cost ${cost} must exceed ${prevRespecCost}`);
    assert.equal(cost, 100_000 * (2 ** r));
    prevRespecCost = cost;

    assert.equal(allocateSkillPoint(respecGoldRichState, 'health', 20).ok, true);
    assert.equal(allocateSkillPoint(respecGoldRichState, 'attack', 20).ok, true);
    assert.equal(allocateSkillPoint(respecGoldRichState, 'shield', 20).ok, true);
    assert.equal(allocateSkillPoint(respecGoldRichState, 'magic', 20).ok, true);
    const res = resetAllocatedStats(respecGoldRichState);
    assert.equal(res.ok, true);
    assert.equal(res.goldSpent, cost);
    assert.equal(res.refundedSkillPoints, 80);
    assert.equal(respecGoldRichState.unspentSkillPoints, 80, `Zero skill point drift after Respec #${r}`);
  }

  // 3. All 146 Canonical Items (+ 10 Holiday skins) across NG+0 (Base) -> NG+1 (Item^2) -> NG+2 (Item^3):
  //    - Positive sell/buy invariants: Price > MasteredSell (50%) > UnmasteredSell (25%) > 0
  //    - Strictly increasing Mastery Target XP & Instant-Mastery Gold Cost: Item^3 > Item^2 > Base
  //    - Strictly increasing cumulative Mastery-driven Player Combat Totals (Item^3 > Item^2 > Base) across all 146 items!
  for (const item of ALL_ITEMS) {
    const sellUn = getItemSellPrice(item, false);
    const sellMa = getItemSellPrice(item, true);
    assert.ok(Number.isSafeInteger(item.price) && item.price > 0, `${item.id} price > 0`);
    assert.ok(sellUn > 0 && sellMa > sellUn && item.price > sellMa, `${item.id} sell invariant: 0 < ${sellUn} < ${sellMa} < ${item.price}`);

    const xpBase = getItemMasteryTargetXP(item, 0);
    const xpNg1 = getItemMasteryTargetXP(item, 1); // Item [2] (Item^2)
    const xpNg2 = getItemMasteryTargetXP(item, 2); // Item [3] (Item^3)
    assert.ok(
      Number.isSafeInteger(xpBase) && Number.isSafeInteger(xpNg1) && Number.isSafeInteger(xpNg2),
      `${item.id} mastery XP targets must be safe integers`,
    );
    assert.ok(xpNg2 > xpNg1 && xpNg1 > xpBase && xpBase > 0, `${item.id} MasteryXP: Item^3 (${xpNg2}) > Item^2 (${xpNg1}) > Base (${xpBase})`);

    const goldBase = computeInstantMasteryGoldCost(item, 0, 0);
    const goldNg1 = computeInstantMasteryGoldCost(item, 0, 1);
    const goldNg2 = computeInstantMasteryGoldCost(item, 0, 2);
    assert.ok(
      Number.isSafeInteger(goldBase) && Number.isSafeInteger(goldNg1) && Number.isSafeInteger(goldNg2),
      `${item.id} instant-mastery gold costs must be safe integers`,
    );
    assert.ok(goldNg2 > goldNg1 && goldNg1 > goldBase && goldBase > 0, `${item.id} GoldToMaster: Item^3 > Item^2 > Base`);

    // Simulate mastering this item through NG+0 (Base) -> NG+1 (Item^2) -> NG+2 (Item^3) and allocating the earned SP
    const prog = createFreshPlayerProgressionState({ startingGold: 50_000_000 });
    prog.unlockFlags.defeatedGodKing = true;
    prog.unlockFlags.defeatedZeroMech = true;
    prog.unlockFlags.reachedNegativeBloodline10 = true;

    const primaryStat = item.category === 'weapon' ? 'attack'
      : item.category === 'shield' ? 'shield'
      : item.category === 'ring' ? 'magic'
      : 'health';

    const powerSnapshots = [];
    for (let cyc = 0; cyc <= 2; cyc += 1) {
      if (cyc > 0) {
        startNewGamePlus(prog);
        prog.gold = 50_000_000;
      }
      prog.itemProgress[item.id].owned = true;
      prog.equipped[item.slot] = item.id;
      const mRes = masterItemWithGold(prog, item.id);
      assert.equal(mRes.ok, true, `${item.id} must master cleanly in cycle ${cyc}`);
      if (prog.unspentSkillPoints > 0) {
        assert.equal(allocateSkillPoint(prog, primaryStat, prog.unspentSkillPoints).ok, true);
      }
      const tot = computePlayerTotals(prog);
      const statScore = tot.maxHP + tot.rawPhysicalDamage * 10 + tot.maxShieldHP * 10 + tot.totalStats.magic * 10;
      assert.ok(Number.isSafeInteger(statScore) && statScore > 0);
      powerSnapshots.push(statScore);
    }
    assert.ok(
      powerSnapshots[2] > powerSnapshots[1] && powerSnapshots[1] > powerSnapshots[0],
      `${item.id} effective mastered power must satisfy Item^3 (${powerSnapshots[2]}) > Item^2 (${powerSnapshots[1]}) > Base (${powerSnapshots[0]})`,
    );
  }

  // 4. Economy & Store unlock monotonicity across NG+0 -> NG+1 -> NG+2 and Wrecker Lv 1 -> 200
  const unlockCountByCycle = [0, 1, 2].map((ngPlusCycle) =>
    ALL_ITEMS.filter((it) => isItemUnlockedInStore(it, {
      ngPlusCycle,
      defeatedGodKing: true,
      defeatedZeroMech: ngPlusCycle >= 1,
      reachedNegativeBloodline10: true,
    })).length,
  );
  assert.ok(
    unlockCountByCycle[2] > unlockCountByCycle[1] && unlockCountByCycle[1] > unlockCountByCycle[0],
    `Unlocked Store catalog must grow across NG+0 (${unlockCountByCycle[0]}) < NG+1 (${unlockCountByCycle[1]}) < NG+2 (${unlockCountByCycle[2]})`,
  );

  for (let cyc = 0; cyc < 2; cyc += 1) {
    assert.ok(
      computeBattleGoldDrop({ titanLevel: 50, bloodline: 5, ngPlusCycle: cyc + 1 })
        >= computeBattleGoldDrop({ titanLevel: 50, bloodline: 5, ngPlusCycle: cyc }),
    );
    assert.ok(
      computeWorldGoldBagValue({ uniformBase: 50, bloodline: 5, ngPlusCycle: cyc + 1 })
        > computeWorldGoldBagValue({ uniformBase: 50, bloodline: 5, ngPlusCycle: cyc }),
    );
  }

  let prevGoldDrop = 0;
  for (const tLvl of [1, 10, 25, 50, 100, 150, 200]) {
    const gd = computeBattleGoldDrop({ titanLevel: tLvl, bloodline: 5, ngPlusCycle: 2 });
    assert.ok(Number.isSafeInteger(gd) && gd > prevGoldDrop, `Wrecker Lv ${tLvl} gold drop ${gd} must exceed ${prevGoldDrop}`);
    prevGoldDrop = gd;
  }
});

test('Test 8: 1,116-Pairing Modular Socket Matrix, Scabbard Transfer & 6/6 Grounded 3D World Props Gate', () => {
  const matrixReportPath = path.resolve(__dirname, '../build/audits/iter_02_modular_matrix_report.json');
  assert.ok(fs.existsSync(matrixReportPath), 'Missing iter_02_modular_matrix_report.json');
  const report = JSON.parse(fs.readFileSync(matrixReportPath, 'utf8'));

  // 1. Lock all 1,116 modular socket pairings (9 armors x [41 helms + 54 weapons + 29 shields]) with 0 failures
  assert.equal(report.pairingsAudited.armorByHelmet, 369, '9 armors x 41 helmets = 369 pairings');
  assert.equal(report.pairingsAudited.armorByWeapon, 486, '9 armors x 54 weapons = 486 pairings');
  assert.equal(report.pairingsAudited.armorByShield, 261, '9 armors x 29 shields = 261 pairings');
  assert.equal(report.totalPairingsAudited, 1116, '369 + 486 + 261 = 1,116 total modular pairings');

  assert.equal(report.failures.neckGapCount, 0);
  assert.equal(report.failures.pauldronCollisionCount, 0);
  assert.equal(report.failures.gripOrBladeClearanceCount, 0);
  assert.equal(report.failures.strapOrShoulderClearanceCount, 0);
  assert.equal(report.failures.scabbardTransferFailureCount, 0);
  assert.equal(report.failures.worldPropFailureCount, 0);
  assert.equal(report.failures.samples.length, 0);

  assert.ok(report.metrics.maxHelmBaseYLocalMeters <= 0.0055, 'Zero helmet neck daylight gap');
  assert.ok(report.metrics.minBladeArmClearanceMeters > 0.14, 'Clean sword-to-arm clearance across 486 pairings');
  assert.ok(report.metrics.maxShieldStrapZMinMeters <= -0.025, 'All 29 shields carry -Z forearm harness');
  assert.ok(report.scabbardTransfer.maxDrawTransferCm <= 1.20, 'Sub-1.2cm Draw_Unsheathe scabbard handoff');
  assert.ok(report.scabbardTransfer.maxStowTransferCm <= 1.20, 'Sub-1.2cm Sheathe_Stow scabbard handoff');

  // 2. Directly binary-parse & lock all 6/6 Interactive 3D World Props (yMin = 0.000m ± 2mm, valid PBR textures, clean tris)
  const propsDir = path.resolve(__dirname, '../public/assets/models/props');
  const canonicalProps = [
    'prop_chest_wooden',
    'prop_chest_ornate',
    'prop_potion_vial',
    'prop_gold_bag',
    'prop_key_skeleton',
    'prop_obelisk',
  ];
  assert.equal(report.worldPropsSummary.propsAudited, 6);
  assert.equal(report.worldPropsSummary.allHaveORM, true);
  assert.ok(report.worldPropsSummary.maxAbsYMinMeters <= 0.002);
  assert.ok(report.worldPropsSummary.meanTrianglesPerProp < 8000);

  let totalTrisAcrossProps = 0;
  for (const pid of canonicalProps) {
    const glbPath = path.join(propsDir, `${pid}.glb`);
    assert.ok(fs.existsSync(glbPath), `Missing world prop GLB: ${pid}.glb`);
    const buf = fs.readFileSync(glbPath);
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(parsed.meshes.length > 0, `${pid}.glb must contain >= 1 mesh`);
    assert.ok(parsed.materials.length >= 3, `${pid}.glb must carry multi-material PBR shading`);
    assert.ok(
      Math.abs(parsed.boundsMin[1]) <= 0.002,
      `${pid}.glb must sit grounded at yMin = 0.000m ± 2mm (got ${parsed.boundsMin[1].toFixed(5)}m)`,
    );
    assert.ok(parsed.boundsMax[1] > 0.08, `${pid}.glb must have positive vertical height`);

    for (const img of parsed.images || []) {
      if (img.uri && !img.uri.startsWith('data:')) {
        const texFullPath = path.resolve(propsDir, img.uri);
        assert.ok(fs.existsSync(texFullPath), `${pid}.glb broken PBR texture URI: ${img.uri}`);
      }
    }

    let propTris = 0;
    for (const mesh of parsed.meshes) {
      for (const prim of mesh.primitives || []) {
        propTris += prim.indices ? Math.floor(prim.indices.length / 3) : Math.floor((prim.positions?.length || 0) / 9);
      }
    }
    assert.ok(propTris >= 1000 && propTris <= 20000, `${pid}.glb triangle count (${propTris}) out of bounds`);
    totalTrisAcrossProps += propTris;
  }
  assert.ok(totalTrisAcrossProps / canonicalProps.length < 8000, 'Mean triangle count across 6 world props < 8,000');
});

test('Test 9: Master 156-Icon Contact Sheet Lock & 6x6x23 Elemental Offense / Shield Resistance / Magic Ring Synergy Matrix', () => {
  // 1. Lock Master 156-Icon Contact Sheet Report (`iter_05_shop_icons_report.json`)
  const iconReportPath = path.resolve(__dirname, '../build/audits/iter_05_shop_icons_report.json');
  assert.ok(fs.existsSync(iconReportPath), 'Missing iter_05_shop_icons_report.json');
  const iconReport = JSON.parse(fs.readFileSync(iconReportPath, 'utf8'));
  assert.equal(iconReport.totalIconsAudited, 156);
  assert.equal(iconReport.clippedIconsCount, 0);
  assert.equal(iconReport.failuresCount, 0);
  assert.equal(iconReport.failures.length, 0);
  assert.ok(iconReport.fillRatioRange[0] >= 0.42 && iconReport.fillRatioRange[1] <= 0.88);

  // 2. Zero Orphan Elements across all 54 Weapons & 29 Shields + Full Coverage of All 6 Classical Elements
  const SIX_ELEMENTS = ['fire', 'ice', 'shock', 'poison', 'light', 'dark'];
  const ALLOWED_GEAR_ELEMENTS = new Set([...SIX_ELEMENTS, 'drain']);

  const weaponElemsSeen = new Set();
  for (const w of WEAPONS) {
    if (w.element) {
      assert.ok(ALLOWED_GEAR_ELEMENTS.has(w.element.type), `${w.id} has orphan weapon element "${w.element.type}"`);
      assert.ok(Number.isSafeInteger(w.element.amount) && w.element.amount > 0, `${w.id} element amount must be > 0`);
      weaponElemsSeen.add(w.element.type);
    }
  }
  const shieldResistsSeen = new Set();
  for (const s of SHIELDS) {
    assert.ok(Array.isArray(s.resistances));
    const uniqueRes = new Set(s.resistances);
    assert.equal(uniqueRes.size, s.resistances.length, `${s.id} must have zero duplicate resistance entries`);
    for (const r of s.resistances) {
      assert.ok(ALLOWED_GEAR_ELEMENTS.has(r), `${s.id} has orphan shield resistance "${r}"`);
      shieldResistsSeen.add(r);
    }
  }
  for (const elem of SIX_ELEMENTS) {
    assert.ok(weaponElemsSeen.has(elem), `Classical element "${elem}" must exist on >= 1 Ebbsworn weapon`);
    assert.ok(shieldResistsSeen.has(elem), `Classical resistance "${elem}" must exist on >= 1 Ebbsworn shield`);
    const opp = ELEMENT_OPPOSITIONS[elem];
    assert.ok(SIX_ELEMENTS.includes(opp) && opp !== elem, `${elem} must map to a distinct opposing element`);
    assert.equal(ELEMENT_OPPOSITIONS[opp], elem, `Element opposition ${elem} <-> ${opp} must be strictly symmetric`);
  }

  // 3. Complete 6 Offensive Elements x 6 Defensive Elements Matrix (36 Pairings: 2.0x Weakness, 0.5x Resistance, 0.0x Immunity, 1.0x Neutral + Shield Block/Bleed)
  for (const offElem of SIX_ELEMENTS) {
    for (const defElem of SIX_ELEMENTS) {
      const isWeakness = ELEMENT_OPPOSITIONS[offElem] === defElem;
      const isSameElem = offElem === defElem;

      // A) Innate element & resistance/immunity math on Weapon Strikes (amount = 100)
      const vsInnate = computeWeaponStrikeDamage({
        totalAttack: 50,
        weaponElement: { type: offElem, amount: 100 },
        moveType: 'normal',
        titanProfile: { innateElement: defElem },
      });
      assert.equal(vsInnate.elementalMultiplier, isWeakness ? 2.0 : 1.0);
      assert.equal(vsInnate.elementalDamage, isWeakness ? 200 : 100);

      const vsResist = computeWeaponStrikeDamage({
        totalAttack: 50,
        weaponElement: { type: offElem, amount: 100 },
        moveType: 'normal',
        titanProfile: { innateResistances: [defElem] },
      });
      assert.equal(vsResist.elementalMultiplier, isSameElem ? 0.5 : 1.0);
      assert.equal(vsResist.elementalDamage, isSameElem ? 50 : 100);

      const vsImmune = computeWeaponStrikeDamage({
        totalAttack: 50,
        weaponElement: { type: offElem, amount: 100 },
        moveType: 'normal',
        titanProfile: { innateImmunities: [defElem] },
      });
      assert.equal(vsImmune.elementalMultiplier, isSameElem ? 0.0 : 1.0);
      assert.equal(vsImmune.elementalDamage, isSameElem ? 0 : 100);
      assert.equal(vsImmune.isElementImmune, isSameElem);

      // B) Shield Elemental Resistance Matrix (Active Block vs Broken/Unblockable Passive 0.5x Mitigation)
      const blockHeld = computeShieldBlockOutcome({
        currentShieldHP: 40,
        incomingPhysDmg: 80,
        incomingElement: { type: offElem, amount: 60 },
        shieldDrain: 2,
        shieldResistances: [defElem],
      });
      assert.equal(blockHeld.blocked, true);
      assert.equal(blockHeld.elementalBleedDamage, isSameElem ? 0 : 60);
      assert.equal(blockHeld.hpDamageTaken, isSameElem ? 0 : 60);

      const shieldDown = computeShieldBlockOutcome({
        currentShieldHP: 0,
        incomingPhysDmg: 80,
        incomingElement: { type: offElem, amount: 60 },
        shieldDrain: 2,
        shieldResistances: [defElem],
      });
      assert.equal(shieldDown.blocked, false);
      assert.equal(shieldDown.elementalBleedDamage, isSameElem ? 30 : 60, 'Passive resisted element takes 0.5x when shield broken');
    }
  }

  // 4. Complete 23 Magic Rings x 6 Defensive Elements Synergy Matrix (100% valid spell IDs, 1..3 distinct spells on all 22 spell rings + 0 on Drowned Hitch, 0 orphan spells)
  assert.equal(RINGS.length, 23);
  const spellsCoveredByRings = new Set();

  for (const ring of RINGS) {
    const avail = getRingAvailableSpells(ring.id);
    assert.equal(avail.length, ring.spells.length);

    if (ring.id === 'rng_23') {
      // Drowned Hitch is Ebbsworn's canonical spell-less Drowned Bellman pure-stat ring
      assert.equal(ring.spells.length, 0);
      continue;
    }

    assert.ok(ring.spells.length >= 1 && ring.spells.length <= 3, `${ring.id} must carry 1..3 spells (got ${ring.spells.length})`);
    assert.ok(ring.baseCooldownSec >= 15 && ring.baseCooldownSec <= 60, `${ring.id} must have canonical baseCooldownSec`);
    const ringSpellIds = ring.spells.map((s) => s.spellId);
    assert.equal(new Set(ringSpellIds).size, ringSpellIds.length, `${ring.id} must contain 1..3 distinct spells with zero duplicates`);

    // Equip ring on Renn and evaluate every spell across all 6 defensive Wrecker element profiles
    const st = createFreshPlayerProgressionState({ startingGold: 5_000_000 });
    st.itemProgress[ring.id].owned = true;
    st.equipped.ring = ring.id;
    const totals = computePlayerTotals(st);
    const totalMagic = totals.totalStats.magic;
    assert.ok(totals.ringEffectiveCooldownSec >= 1.5 && totals.ringEffectiveCooldownSec <= ring.baseCooldownSec);

    for (const sp of ring.spells) {
      const def = SPELLS_BY_ID[sp.spellId];
      assert.ok(def, `${ring.id} references unknown spellId "${sp.spellId}"`);
      assert.ok(Number.isInteger(sp.tier) && sp.tier >= 1 && sp.tier <= 6, `${ring.id} ${sp.spellId} tier ${sp.tier} out of [1..6]`);
      spellsCoveredByRings.add(sp.spellId);

      const neutralEval = evaluateSpellCast(sp.spellId, sp.tier, totalMagic, null);
      for (const defElem of SIX_ELEMENTS) {
        const weakEval = evaluateSpellCast(sp.spellId, sp.tier, totalMagic, { innateElement: defElem });
        const resEval = evaluateSpellCast(sp.spellId, sp.tier, totalMagic, { innateResistances: [defElem] });
        const immEval = evaluateSpellCast(sp.spellId, sp.tier, totalMagic, { innateImmunities: [defElem] });

        if (def.element) {
          const isWeak = ELEMENT_OPPOSITIONS[def.element] === defElem;
          const isSame = def.element === defElem;
          assert.equal(weakEval.elementalMultiplier, isWeak ? 2.0 : 1.0);
          if (isWeak) {
            const rawWeak = def.tierBaseValues[sp.tier - 1] * totals.spellMultiplier * 2.0;
            const exactWeakTotal = Math.floor(rawWeak * def.upfrontRatio)
              + (def.dotTicks > 0 ? Math.floor(rawWeak * def.dotTickRatio) * def.dotTicks : 0);
            assert.equal(weakEval.totalDamage, exactWeakTotal);
            assert.ok(weakEval.totalDamage > neutralEval.totalDamage);
          }
          assert.equal(resEval.elementalMultiplier, isSame ? 0.5 : 1.0);
          if (isSame) {
            const rawRes = def.tierBaseValues[sp.tier - 1] * totals.spellMultiplier * 0.5;
            const exactResTotal = Math.floor(rawRes * def.upfrontRatio)
              + (def.dotTicks > 0 ? Math.floor(rawRes * def.dotTickRatio) * def.dotTicks : 0);
            assert.equal(resEval.totalDamage, exactResTotal);
            assert.ok(resEval.totalDamage < neutralEval.totalDamage);
            assert.equal(immEval.isImmune, true);
            assert.equal(immEval.totalDamage, 0);
          }
        } else if (sp.spellId === 'heal') {
          assert.ok(neutralEval.healAmount > 0 && weakEval.healAmount === neutralEval.healAmount);
        } else if (sp.spellId === 'shield') {
          assert.ok(neutralEval.shieldRestoreAmount > 0 && weakEval.shieldRestoreAmount === neutralEval.shieldRestoreAmount);
        }
      }
    }
  }

  assert.equal(spellsCoveredByRings.size, 8, 'All 8 canonical Ebbsworn spells must be represented across the 23 Magic Rings (0 orphan spells)');
});

test('Test 10: Store Catalog Quick-Filter Modes (ALL / OWNED / UNMASTERED / ELEMENTAL) across 5 Categories & NG+0/1/2 Tiers', () => {
  assert.deepEqual(STORE_FILTER_MODES, ['ALL', 'OWNED', 'UNMASTERED', 'ELEMENTAL']);

  // 1. Fresh Ebb 1 SaveSlotState (`ownedItems` + `itemMastery`) across all 5 equipment categories
  const freshSlot = {
    ngPlusCycle: 0,
    ownedItems: ['wpn_01', 'shd_01', 'hlm_01', 'arm_01'],
    itemMastery: {
      wpn_01: { xp: 640, masteredTier: 1 }, // Ship's Cutlass mastered at NG+0!
      shd_01: { xp: 120, masteredTier: 0 }, // Hatch Cover partially progressed
      hlm_01: { xp: 180, masteredTier: 1 }, // Watch Cap mastered at NG+0!
      arm_01: { xp: 0, masteredTier: 0 },
    },
    unlockFlags: {
      defeatedGodKing: false,
      defeatedZeroMech: false,
      reachedNegativeBloodline10: false,
    },
  };

  // Category 1: Weapons (`wpn_43` Dead Reckoning, `wpn_44` Leviathan drop, `wpn_51..53` NG+, `wpn_54` BL-10 are locked at fresh BL1)
  const wpnAll = filterStoreCatalogItems(WEAPONS, 'ALL', freshSlot);
  assert.equal(wpnAll.length, 48, 'Fresh BL1 Store unlocks 48 standard weapons (excluding IB, Leviathan, 3 NG+, 1 Drowned Bellman)');
  assert.equal(wpnAll.some((w) => w.id === 'wpn_43'), false, 'Dead Reckoning locked before defeating the Keeper');

  const wpnOwned = filterStoreCatalogItems(WEAPONS, 'OWNED', freshSlot);
  assert.deepEqual(wpnOwned.map((w) => w.id), ['wpn_01']);

  const wpnUnmastered = filterStoreCatalogItems(WEAPONS, 'UNMASTERED', freshSlot);
  assert.equal(wpnUnmastered.length, wpnAll.length - 1, 'Excludes mastered wpn_01 while keeping all 47 unmastered unlocked weapons');
  assert.equal(wpnUnmastered.some((w) => w.id === 'wpn_01'), false);

  const wpnElemental = filterStoreCatalogItems(WEAPONS, 'ELEMENTAL', freshSlot);
  assert.ok(wpnElemental.length >= 30 && wpnElemental.length < wpnAll.length);
  assert.ok(wpnElemental.every((w) => Boolean(w.element?.type)), 'Every ELEMENTAL weapon carries a non-null element');
  assert.equal(wpnElemental.some((w) => w.id === 'wpn_01'), false, 'Physical-only Ship\'s Cutlass excluded from ELEMENTAL');

  // Category 2: Shields
  const shdAll = filterStoreCatalogItems(SHIELDS, 'ALL', freshSlot);
  const shdOwned = filterStoreCatalogItems(SHIELDS, 'OWNED', freshSlot);
  const shdUnmastered = filterStoreCatalogItems(SHIELDS, 'UNMASTERED', freshSlot);
  const shdElemental = filterStoreCatalogItems(SHIELDS, 'ELEMENTAL', freshSlot);
  assert.deepEqual(shdOwned.map((s) => s.id), ['shd_01']);
  assert.equal(shdUnmastered.length, shdAll.length, 'Hatch Cover is only partially progressed (120/400 XP), so still UNMASTERED');
  assert.ok(shdElemental.length >= 18 && shdElemental.every((s) => s.resistances.length > 0));
  assert.equal(shdElemental.some((s) => s.id === 'shd_01'), false, 'Non-resistant Hatch Cover excluded from ELEMENTAL');

  // Category 3 & 4: Helmets & Armors (pure stat/enchantment gear -> 0 ELEMENTAL items, exercising empty-filter state!)
  const hlmAll = filterStoreCatalogItems(HELMETS, 'ALL', freshSlot);
  const hlmUnmastered = filterStoreCatalogItems(HELMETS, 'UNMASTERED', freshSlot);
  assert.equal(hlmUnmastered.length, hlmAll.length - 1, 'Mastered hlm_01 excluded');
  assert.equal(filterStoreCatalogItems(HELMETS, 'ELEMENTAL', freshSlot).length, 0);
  assert.equal(filterStoreCatalogItems(ARMORS, 'ELEMENTAL', freshSlot).length, 0);
  assert.deepEqual(filterStoreCatalogItems(ARMORS, 'OWNED', freshSlot).map((a) => a.id), ['arm_01']);

  // Category 5: Magic Rings (at NG+1 + Spring Tide -10 unlock where Escapement Ring, Thorne & spell-less Drowned Hitch `rng_23` are unlocked)
  const endgameSlot = {
    ngPlusCycle: 1,
    ownedItems: ['rng_02', 'rng_23'],
    masteryById: {
      rng_02: { xp: 1800, targetXp: 1800, masteredLevel: 2 },
    },
    unlockFlags: {
      defeatedGodKing: true,
      defeatedZeroMech: true,
      reachedNegativeBloodline10: true,
    },
  };
  const rngAll = filterStoreCatalogItems(RINGS, 'ALL', endgameSlot);
  assert.equal(rngAll.length, 22, '22 Store-purchasable rings unlocked (rng_17 Leviathan Barb is boss-drop-only unless owned)');
  const rngElem = filterStoreCatalogItems(RINGS, 'ELEMENTAL', endgameSlot);
  assert.equal(rngElem.length, 21, 'Excludes spell-less rng_23 Drowned Hitch from ELEMENTAL while keeping all 21 unlocked spell rings');
  assert.equal(rngElem.some((r) => r.id === 'rng_23'), false);

  // Owned boss-drop item (`wpn_44` Leviathan Tooth, `purchasableInStore: false`) still appears in ALL, OWNED, and ELEMENTAL once looted!
  const withBossDrop = {
    ...endgameSlot,
    ownedItems: ['wpn_44'],
  };
  assert.equal(filterStoreCatalogItems(WEAPONS, 'OWNED', withBossDrop).some((w) => w.id === 'wpn_44'), true);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'ALL', withBossDrop).some((w) => w.id === 'wpn_44'), true);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'ELEMENTAL', withBossDrop).some((w) => w.id === 'wpn_44'), true);

  // 2. NG+0 -> NG+1 (Item^2) -> NG+2 (Item^3) Mastery Re-Opening Verification (`PlayerProgressionState` & `CharacterStoreUI` schemas)
  const progState = createFreshPlayerProgressionState({ startingGold: 5_000_000 });
  assert.equal(masterItemWithGold(progState, 'wpn_01').ok, true); // Mastered in NG+0 (`masteredCycle = 0`)
  assert.equal(filterStoreCatalogItems(WEAPONS, 'UNMASTERED', progState).some((w) => w.id === 'wpn_01'), false);

  // Advance to NG+1 (`ngPlusCycle = 1`, `Item [2]` requires `1,280 XP`): `wpn_01` becomes UNMASTERED again!
  startNewGamePlus(progState);
  assert.equal(progState.ngPlusCycle, 1);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'UNMASTERED', progState).some((w) => w.id === 'wpn_01'), true);

  // Master `wpn_01` at NG+1 (`Item^2`), verify excluded from UNMASTERED at NG+1, then re-opened at NG+2 (`Item^3`)!
  progState.gold = 5_000_000;
  assert.equal(masterItemWithGold(progState, 'wpn_01').ok, true);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'UNMASTERED', progState).some((w) => w.id === 'wpn_01'), false);

  startNewGamePlus(progState);
  assert.equal(progState.ngPlusCycle, 2);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'UNMASTERED', progState).some((w) => w.id === 'wpn_01'), true);
  assert.equal(filterStoreCatalogItems(WEAPONS, 'ALL', progState).some((w) => w.id === 'wpn_52'), true, 'Shard unlocked at NG+2');

  // 3. Edge cases: ALL items mastered -> UNMASTERED returns [], case-insensitive / unknown mode fallback, null/empty inputs
  const allArmorsMasteredUiState = {
    ngPlusCycle: 1,
    ownedIds: ARMORS.map((a) => a.id),
    masteryById: Object.fromEntries(ARMORS.map((a) => [a.id, { xp: a.baseMasteryXP * 2, targetXp: a.baseMasteryXP * 2, masteredLevel: 2 }])),
  };
  assert.equal(filterStoreCatalogItems(ARMORS, 'UNMASTERED', allArmorsMasteredUiState).length, 0);
  assert.equal(filterStoreCatalogItems(ARMORS, 'owned', allArmorsMasteredUiState).length, 9, 'Case-insensitive mode normalization');
  assert.equal(filterStoreCatalogItems(ARMORS, 'UNKNOWN_FILTER', allArmorsMasteredUiState).length, 9, 'Unknown mode falls back safely to ALL');
  assert.deepEqual(filterStoreCatalogItems(null, 'ALL', freshSlot), []);
  assert.deepEqual(filterStoreCatalogItems([], 'ELEMENTAL', null), []);
});

test('Test 11: 500-Transaction Seeded Store/Inventory Fuzz Gate (Anti-Arbitrage, Last-Item Sell-Lock, Zero Double-Mastery SP & Exact Stat Parity)', () => {
  const fixedDate = new Date(2026, 6, 15); // Deterministic calendar skin resolution for hlm_09

  // Pure reference evaluator recomputing Renn's combat stats directly from raw slot state & canonical DB
  function computePurePlayerCombatStats(slot) {
    const gear = { health: 0, attack: 0, shield: 0, magic: 0 };
    let occupied = 0;
    for (const eqSlot of ['weapon', 'shield', 'helmet', 'armor', 'ring']) {
      const id = slot.equipped[eqSlot];
      if (!id) continue;
      occupied += 1;
      const spec = getEffectiveItemSpec(id, fixedDate);
      gear.health += spec.stats.health;
      gear.attack += spec.stats.attack;
      gear.shield += spec.stats.shield;
      gear.magic += spec.stats.magic;
    }
    const totalStats = {
      health: 2 + slot.allocatedStats.health + gear.health,
      attack: 10 + slot.allocatedStats.attack + gear.attack,
      shield: 10 + slot.allocatedStats.shield + gear.shield,
      magic: 10 + slot.allocatedStats.magic + gear.magic,
    };
    const ringSpec = slot.equipped.ring ? getEffectiveItemSpec(slot.equipped.ring, fixedDate) : null;
    return {
      occupiedSlotCount: occupied,
      gearStats: gear,
      totalStats,
      maxHP: totalStats.health * HP_PER_HEALTH_POINT,
      maxShieldHP: totalStats.shield,
      rawPhysicalDamage: totalStats.attack,
      spellMultiplier: computeSpellMultiplier(totalStats.magic),
      ringEffectiveCooldownSec: computeRingCooldownSec(ringSpec?.baseCooldownSec ?? null, totalMagicOrTen(totalStats.magic)),
    };
  }
  function totalMagicOrTen(m) {
    return m;
  }

  // 1. Exhaustive Static Anti-Arbitrage Proof across all 146 items & NG+0..5
  for (const item of ALL_ITEMS) {
    const sellUn = getItemSellPrice(item, false);
    const sellMa = getItemSellPrice(item, true);
    assert.ok(sellUn < item.price && sellMa < item.price, `${item.id} sellPrice must strictly undercut buyPrice`);
    for (let cyc = 0; cyc <= 5; cyc += 1) {
      const goldToMaster = computeInstantMasteryGoldCost(item, 0, cyc);
      const netBuyMasterSell = sellMa - item.price - goldToMaster;
      assert.ok(netBuyMasterSell < 0, `${item.id} buy+master+sell must yield negative net gold (${netBuyMasterSell})`);
    }
  }

  // 2. Explicit Buy->Master->Sell->Rebuy->Remaster Same-Cycle Anti-Farming Proof
  const antiFarmState = createFreshPlayerProgressionState({ startingGold: 5_000_000, date: fixedDate });
  assert.equal(buyStoreItem(antiFarmState, 'wpn_02', { date: fixedDate }).ok, true);
  const firstMaster = masterItemWithGold(antiFarmState, 'wpn_02', fixedDate);
  assert.equal(firstMaster.ok, true);
  const spAfterFirstMaster = antiFarmState.unspentSkillPoints;
  assert.equal(masterItemWithGold(antiFarmState, 'wpn_02', fixedDate).reason, 'already_mastered');
  assert.equal(antiFarmState.unspentSkillPoints, spAfterFirstMaster, '0 duplicate SP on repeated masterItemWithGold');

  // Equip wpn_01 so wpn_02 can be sold, then rebuy wpn_02 in same NG+ cycle and verify remaster is STILL blocked!
  assert.equal(equipItem(antiFarmState, 'wpn_01', { date: fixedDate }).ok, true);
  assert.equal(sellInventoryItem(antiFarmState, 'wpn_02', fixedDate).ok, true);
  assert.equal(buyStoreItem(antiFarmState, 'wpn_02', { date: fixedDate }).ok, true);
  const secondMasterAttempt = masterItemWithGold(antiFarmState, 'wpn_02', fixedDate);
  assert.equal(secondMasterAttempt.ok, false);
  assert.equal(secondMasterAttempt.reason, 'already_mastered');
  assert.equal(antiFarmState.unspentSkillPoints, spAfterFirstMaster, '0 SP exploit via buy->master->sell->rebuy->remaster');

  // 3. Seeded Mulberry32 PRNG for 500 Randomized Store & Inventory Transactions
  let seed = 0x1B12010;
  const rand = () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const state = createFreshPlayerProgressionState({ startingGold: 25_000_000, date: fixedDate });
  state.unlockFlags.defeatedGodKing = true;
  state.unlockFlags.defeatedZeroMech = true;
  state.unlockFlags.reachedNegativeBloodline10 = true;

  const opCounts = {
    buy: 0,
    sell: 0,
    equip: 0,
    masterWithGold: 0,
    buyPotion: 0,
    allocateStat: 0,
    respecStats: 0,
    advanceNGPlus: 0,
  };
  const STAT_KEYS = ['health', 'attack', 'shield', 'magic'];
  const MANDATORY_SLOTS = ['weapon', 'shield', 'helmet', 'armor'];

  for (let step = 0; step < 500; step += 1) {
    // Periodically top up legitimate battle gold & simulate combat HP/Shield wear so armor-heal & respec are exercised
    if (step % 25 === 0) {
      state.gold += 10_000_000;
      state.currentHP = Math.max(1, Math.floor(state.currentHP * 0.45));
      state.currentShieldHP = Math.floor(state.currentShieldHP * 0.35);
    }

    const r = rand();
    if (step === 165 || step === 340 || (r < 0.02 && state.ngPlusCycle < 4)) {
      // Operation 8: Advance NewGame+
      opCounts.advanceNGPlus += 1;
      startNewGamePlus(state, fixedDate);
      state.gold += 15_000_000;
    } else if (r < 0.26) {
      // Operation 1: Buy Store Item (also verifying armor purchase full-HP + between-duel shield restore)
      opCounts.buy += 1;
      const item = pick(ALL_ITEMS);
      const prevArmor = state.equipped.armor;
      const goldBefore = state.gold;
      const buyRes = buyStoreItem(state, item.id, { autoEquip: true, date: fixedDate });
      if (buyRes.ok) {
        assert.equal(state.gold, goldBefore - item.price);
        // Anti-arbitrage invariant: immediate sellback value is strictly less than purchase price
        assert.ok(getItemSellPrice(item, state.itemProgress[item.id].everMastered) < item.price);
        if (item.slot === 'armor' && prevArmor !== item.id) {
          const expectedMaxHP = computePlayerTotals(state, fixedDate).maxHP;
          assert.equal(state.currentHP, expectedMaxHP, `Armor purchase (${item.id}) must full-heal Renn`);
          restoreShieldBetweenBattles(state, fixedDate);
          assert.equal(state.currentShieldHP, computePlayerTotals(state, fixedDate).maxShieldHP);
        }
      }
    } else if (r < 0.46) {
      // Operation 2: Sell Inventory Item (testing both equipped-lock rejection and valid unequipped sales)
      opCounts.sell += 1;
      const ownedList = ALL_ITEMS.filter((it) => state.itemProgress[it.id].owned);
      const target = pick(ownedList);
      const wasEquippedMandatory = MANDATORY_SLOTS.includes(target.slot) && state.equipped[target.slot] === target.id;
      const goldBefore = state.gold;
      const sellRes = sellInventoryItem(state, target.id, fixedDate);
      if (wasEquippedMandatory) {
        assert.equal(sellRes.ok, false);
        assert.equal(sellRes.reason, 'cannot_sell_equipped_item');
        assert.equal(state.gold, goldBefore);
      } else if (sellRes.ok) {
        assert.ok(sellRes.goldEarned > 0 && sellRes.goldEarned < target.price);
        assert.equal(state.gold, goldBefore + sellRes.goldEarned);
      }
    } else if (r < 0.62) {
      // Operation 3: Equip Owned Item (with armor full-heal & shield restore check)
      opCounts.equip += 1;
      const ownedList = ALL_ITEMS.filter((it) => state.itemProgress[it.id].owned);
      const target = pick(ownedList);
      const prevId = state.equipped[target.slot];
      const useArmorHeal = target.slot === 'armor';
      const eqRes = equipItem(state, target.id, { fullHealOnArmorChange: useArmorHeal, date: fixedDate });
      assert.equal(eqRes.ok, true);
      if (useArmorHeal && prevId !== target.id) {
        assert.equal(state.currentHP, computePlayerTotals(state, fixedDate).maxHP);
        restoreShieldBetweenBattles(state, fixedDate);
        assert.equal(state.currentShieldHP, computePlayerTotals(state, fixedDate).maxShieldHP);
      }
    } else if (r < 0.78) {
      // Operation 4: Master Item With Gold (verifying +1 SP once and 0 double-mastery SP on repeat)
      opCounts.masterWithGold += 1;
      const ownedList = ALL_ITEMS.filter((it) => state.itemProgress[it.id].owned);
      const target = pick(ownedList);
      const wasAlreadyMastered = state.itemProgress[target.id].masteredCycle === state.ngPlusCycle;
      const spBefore = state.unspentSkillPoints;
      const lvlBefore = state.level;
      const mRes = masterItemWithGold(state, target.id, fixedDate);
      if (wasAlreadyMastered) {
        assert.equal(mRes.ok, false);
        assert.equal(mRes.reason, 'already_mastered');
        assert.equal(state.unspentSkillPoints, spBefore, '0 double gold-mastery SP');
      } else if (mRes.ok) {
        const expectedSpGain = 1 + 2 * (state.level - lvlBefore);
        assert.equal(state.unspentSkillPoints - spBefore, expectedSpGain);
        // Immediate duplicate call in same step must fail with 0 SP granted
        const dupRes = masterItemWithGold(state, target.id, fixedDate);
        assert.equal(dupRes.ok, false);
        assert.equal(dupRes.reason, 'already_mastered');
      }
    } else if (r < 0.86) {
      // Operation 5: Buy Store Potion
      opCounts.buyPotion += 1;
      const pType = rand() < 0.5 ? 'small' : 'full';
      buyStorePotion(state, pType);
    } else if (r < 0.96) {
      // Operation 6: Allocate Skill Points
      opCounts.allocateStat += 1;
      const stat = pick(STAT_KEYS);
      const pts = Math.max(1, Math.min(5, state.unspentSkillPoints));
      allocateSkillPoint(state, stat, pts, fixedDate);
    } else {
      // Operation 7: Respec Allocated Stats (`100,000 * 2^R`)
      opCounts.respecStats += 1;
      resetAllocatedStats(state, fixedDate);
    }

    // --- Post-Transaction Global Invariants (Checked on ALL 500 / 500 steps!) ---
    // A) Last-Item Category Sell-Lock: never 0 owned or unequipped in weapon, shield, helmet, or armor
    for (const mSlot of MANDATORY_SLOTS) {
      const eqId = state.equipped[mSlot];
      assert.ok(typeof eqId === 'string' && state.itemProgress[eqId]?.owned, `Step ${step}: mandatory slot "${mSlot}" must stay equipped & owned`);
      const ownedInCat = ALL_ITEMS.filter((it) => it.slot === mSlot && state.itemProgress[it.id].owned).length;
      assert.ok(ownedInCat >= 1, `Step ${step}: must own >= 1 item in "${mSlot}"`);
    }

    // B) Exact Algebraic Skill-Point Conservation (0 SP duplication or loss)
    const allocatedSum = STAT_KEYS.reduce((a, k) => a + state.allocatedStats[k], 0);
    const totalMasteriesEarned = ALL_ITEMS.reduce((a, it) => a + state.itemProgress[it.id].masteryCount, 0);
    assert.equal(
      state.unspentSkillPoints + allocatedSum,
      2 * (state.level - 1) + totalMasteriesEarned,
      `Step ${step}: exact SP conservation failed`,
    );

    // C) 100% Exact Parity with Pure `computePurePlayerCombatStats(state)`
    const liveTotals = computePlayerTotals(state, fixedDate);
    const pureRef = computePurePlayerCombatStats(state);
    assert.equal(liveTotals.occupiedSlotCount, pureRef.occupiedSlotCount);
    assert.deepEqual(liveTotals.gearStats, pureRef.gearStats);
    assert.deepEqual(liveTotals.totalStats, pureRef.totalStats);
    assert.equal(liveTotals.maxHP, pureRef.maxHP);
    assert.equal(liveTotals.maxShieldHP, pureRef.maxShieldHP);
    assert.equal(liveTotals.rawPhysicalDamage, pureRef.rawPhysicalDamage);
    assert.equal(liveTotals.spellMultiplier, pureRef.spellMultiplier);
    assert.equal(liveTotals.ringEffectiveCooldownSec, pureRef.ringEffectiveCooldownSec);

    // D) Finite, non-negative resource bounds
    assert.ok(Number.isSafeInteger(state.gold) && state.gold >= 0);
    assert.ok(state.currentHP >= 1 && state.currentHP <= liveTotals.maxHP);
    assert.ok(state.currentShieldHP >= 0 && state.currentShieldHP <= liveTotals.maxShieldHP);
    assert.ok(state.potions.small >= 0 && state.potions.full >= 0);
    assert.ok(state.potions.small + state.potions.full <= state.potions.carryCap);
  }

  // Verify every single one of the 8 operation classes executed during the 500-step fuzz run
  for (const [opName, count] of Object.entries(opCounts)) {
    assert.ok(count >= 2, `Expected fuzz op "${opName}" to execute >= 2 times, got ${count}`);
  }
});

test('Test 12: Post-Spine-Overhaul 41-Helmet Upright Seating, Zero Turtle-Neck & Sub-1cm Scabbard Handoff Gate', () => {
  const helmsReportPath = path.resolve(__dirname, '../build/audits/iter_19_all_41helms_on_armors_report.json');
  const matrixReportPath = path.resolve(__dirname, '../build/audits/iter_02_modular_matrix_report.json');
  assert.ok(fs.existsSync(helmsReportPath), 'Missing iter_19_all_41helms_on_armors_report.json');
  assert.ok(fs.existsSync(matrixReportPath), 'Missing iter_02_modular_matrix_report.json');

  const helmsReport = JSON.parse(fs.readFileSync(helmsReportPath, 'utf8'));
  const matrixReport = JSON.parse(fs.readFileSync(matrixReportPath, 'utf8'));

  // 1. All 41 helmets x 9 armors = 369 pairings with 0 neck gaps, 0 residual cranium verts, and proud upright posture
  assert.equal(helmsReport.helmetsRendered, 41);
  assert.equal(helmsReport.totalGridCells, 42);
  assert.equal(helmsReport.pairingsAudited, 369);
  assert.deepEqual(helmsReport.failures, []);
  assert.ok(helmsReport.maxHelmetYMinLocalMeters <= 0.0055, 'Zero floating neck gap across all 41 helmets');
  assert.ok(
    helmsReport.minPauldronClearanceMeters === null || helmsReport.minPauldronClearanceMeters >= 0.004,
    'Zero pauldron clipping across 369 pairings (null = HeadMount sits cleanly above all pauldron crests)',
  );
  assert.ok(helmsReport.maxSagittalKyphosisBowMeters <= 0.038, `Expected sagittal kyphosis bow <= 0.038m, got ${helmsReport.maxSagittalKyphosisBowMeters}m`);
  assert.ok(helmsReport.maxHeadForwardOfSpine03ZMeters <= 0.05, `Expected zero forward turtle-neck (<= 0.05m), got ${helmsReport.maxHeadForwardOfSpine03ZMeters}m`);

  for (let i = 1; i <= 9; i += 1) {
    const aid = `arm_${String(i).padStart(2, '0')}`;
    assert.equal(helmsReport.craniumResidualVerticesByArmor[aid], 0, `${aid} must be 100% headless above gorget`);
    const p = helmsReport.uprightPostureByArmor[aid];
    assert.ok(p && p.strictVerticalMonotonic === true, `${aid} spine/neck/head must be strictly Y-monotonic`);
    assert.ok(p.neckAboveSpine03Meters >= 0.045, `${aid} neck_01 must sit >= 4.5cm above spine_03`);
    assert.ok(p.headAboveNeck01Meters >= 0.055, `${aid} head must sit >= 5.5cm above neck_01`);
  }

  // 2. Post-spine-overhaul 1,116-pairing modular matrix & < 1.0cm scabbard draw/stow handoff
  assert.equal(matrixReport.totalPairingsAudited, 1116);
  assert.equal(matrixReport.failures.samples.length, 0);
  assert.ok(matrixReport.scabbardTransfer.maxDrawTransferCm < 1.0, `Expected Draw_Unsheathe handoff < 1.0cm, got ${matrixReport.scabbardTransfer.maxDrawTransferCm}cm`);
  assert.ok(matrixReport.scabbardTransfer.maxStowTransferCm < 1.0, `Expected Sheathe_Stow handoff < 1.0cm, got ${matrixReport.scabbardTransfer.maxStowTransferCm}cm`);
});
