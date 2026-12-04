/**
 * Exhaustive Unit & Integration Test Suite for IB1 (2010, v1.0-v1.4) Combat Engine
 * Run with: `node --test tests/test_combat.mjs`
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DIR,
  DIR_VECTORS,
  GESTURE_CONSTANTS,
  oppositeDir,
  quantizeAngleToDir8,
  computeCombatHudRegions,
  SlashInputBuffer,
  StabReticleManager,
  CombatInputController,
} from '../public/js/combat/gestures.js';

import {
  COMBO_PATTERNS,
  COMBO_TIERS,
  ComboTracker,
} from '../public/js/combat/combo_tracker.js';

import {
  CANONICAL_SPELLS,
  computeSpellPotencyMultiplier,
  computeRingCooldownSec,
  MagicRuneRecognizer,
  MagicCastController,
} from '../public/js/combat/magic_runes.js';

import {
  FIXED_DT,
  DUEL_STATES,
  resolveWeaponTrailAndFoley,
  resolveWeaponWeightProfile,
  resolveValidDodgesForSwing,
  isValidParryVector,
  computeTitanElementMultiplier,
  computeFlatShieldDrain,
  computeVictoryRewards,
  ArenaTitanController,
  CombatFSM,
} from '../public/js/combat/combat_fsm.js';

/* -------------------------------------------------------------------------- */
/* 1. Touch Input, 8-Way Quantization, Early-Fire, Buffer & Desktop Fallback  */
/* -------------------------------------------------------------------------- */

test('8-sector 45-degree directional quantization & modular opposite arithmetic', () => {
  assert.equal(quantizeAngleToDir8(100, 0), DIR.R);
  assert.equal(quantizeAngleToDir8(70, 70), DIR.UR);
  assert.equal(quantizeAngleToDir8(0, 100), DIR.U);
  assert.equal(quantizeAngleToDir8(-70, 70), DIR.UL);
  assert.equal(quantizeAngleToDir8(-100, 0), DIR.L);
  assert.equal(quantizeAngleToDir8(-70, -70), DIR.DL);
  assert.equal(quantizeAngleToDir8(0, -100), DIR.D);
  assert.equal(quantizeAngleToDir8(70, -70), DIR.DR);

  for (let d = 0; d < 8; d += 1) {
    assert.equal(oppositeDir(oppositeDir(d)), d);
  }
  assert.equal(oppositeDir(DIR.L), DIR.R);
  assert.equal(oppositeDir(DIR.U), DIR.D);
  assert.equal(oppositeDir(DIR.UL), DIR.DR);
  assert.equal(oppositeDir(DIR.UR), DIR.DL);
});

test('Mid-stroke early-fire swipe recognition, refractory lock, resting-thumb reset & HUD buttons', () => {
  const input = new CombatInputController({ viewportWidth: 480, viewportHeight: 320 });

  // 1) Mid-stroke early-fire (`D >= 64pt`, `V >= 320pt/s`) fires BEFORE pointerUp, once per touch ID!
  input.pointerDown(1, 200, 160, 0.00);
  input.pointerMove(1, 235, 160, 0.04); // 35pt < 64pt -> not yet
  assert.equal(input.drainIntents().length, 0);

  input.pointerMove(1, 272, 160, 0.08); // 72pt >= 64pt, V = 900pt/s -> EARLY FIRE!
  let intents = input.drainIntents();
  assert.equal(intents.length, 1);
  assert.equal(intents[0].type, 'SLASH_SWIPE');
  assert.equal(intents[0].dir, DIR.R);
  assert.equal(intents[0].earlyFired, true);

  // Further movement & lift on same touch ID must NOT fire a 2nd slash (refractory lock)
  input.pointerMove(1, 350, 160, 0.12);
  input.pointerUp(1, 350, 160, 0.14);
  assert.equal(input.drainIntents().length, 0);

  // 2) Resting-thumb reset (`> 280ms` stationary -> quick flick still registers cleanly!)
  input.pointerDown(2, 240, 160, 1.00);
  input.pointerMove(2, 242, 160, 1.35); // rested 350ms with < 42pt movement -> resets origin
  input.pointerMove(2, 165, 160, 1.43); // rapid 77pt left flick in 80ms -> fires Left!
  intents = input.drainIntents();
  assert.equal(intents.length, 1);
  assert.equal(intents[0].dir, DIR.L);
  input.pointerUp(2, 165, 160, 1.45);

  // 3) v1.2 Dodge Size Slider `[0.75, 1.50]` scales HUD hitboxes & triggers instant TouchDown Dodge
  input.setDodgeSizeScale(1.50);
  const hud = computeCombatHudRegions(480, 320, 1.50);
  assert.equal(hud.leftDodge.w, 108);
  input.pointerDown(3, hud.leftDodge.cx, hud.leftDodge.cy, 2.00);
  intents = input.drainIntents();
  assert.equal(intents[0].type, 'DODGE_START');
  assert.equal(intents[0].side, 'LEFT');
  input.pointerUp(3, hud.leftDodge.cx, hud.leftDodge.cy, 2.20);
  intents = input.drainIntents();
  assert.equal(intents[0].type, 'DODGE_END');

  // 4) Desktop keyboard fallback (WASD/Arrows/Space/Q/E/IJKL+UON.)
  input.keyDown('KeyJ', 3.0);
  input.keyUp('KeyJ', 3.05);
  input.keyDown('Space', 3.1);
  input.keyUp('Space', 3.2);
  input.keyDown('KeyQ', 3.3);
  input.keyUp('KeyQ', 3.35);
  intents = input.drainIntents();
  assert.equal(intents[0].type, 'SLASH_SWIPE');
  assert.equal(intents[0].dir, DIR.L);
  assert.equal(intents[1].type, 'BLOCK_START');
  assert.equal(intents[2].type, 'BLOCK_END');
  assert.equal(intents[3].type, 'SUPER_TAP');
});

test('1-Slot Late-Cancel SlashInputBuffer & Blue Stab Reticle Chains', () => {
  const buf = new SlashInputBuffer();
  assert.equal(buf.offerSwipe({ dir: DIR.L }), 'IMMEDIATE');
  buf.startSlash({ dir: DIR.L });

  // Spam swipe at 0.10s (< 0.18s) is ignored
  buf.update(0.10);
  assert.equal(buf.offerSwipe({ dir: DIR.R }), 'IGNORED_EARLY');
  assert.equal(buf.canDefensiveCancel(), false);

  // At 0.19s: inside [0.18s, 0.38s] buffer window (latest overwrites)
  buf.update(0.09);
  assert.equal(buf.offerSwipe({ dir: DIR.U }), 'BUFFERED');
  assert.equal(buf.offerSwipe({ dir: DIR.R }), 'BUFFERED');

  // At 0.205s: defensive cancel opens 4 frames before offensive cancel
  buf.update(0.015);
  assert.equal(buf.canDefensiveCancel(), true);
  assert.equal(buf.canOffensiveCancel(), false);

  // At 0.245s: buffered swipe dispatches cleanly!
  const ev = buf.update(0.04);
  assert.equal(ev.readyBufferedSwipe.dir, DIR.R);

  // Stab reticle 3-chain sequence
  const stabMgr = new StabReticleManager();
  stabMgr.spawnSequence([
    { socket: 'chest', x: 240, yUp: 180 },
    { socket: 'left_shoulder', x: 210, yUp: 210 },
    { socket: 'head', x: 240, yUp: 240 },
  ]);
  assert.equal(stabMgr.hitTest(240, 180, true), true);
  assert.equal(stabMgr.consumeHit().sequenceComplete, false);
  assert.equal(stabMgr.consumeHit().sequenceComplete, false);
  const third = stabMgr.consumeHit();
  assert.equal(third.sequenceComplete, true);
  assert.equal(third.stabsLandedInSequence, 3);
});

/* -------------------------------------------------------------------------- */
/* 2. All 30 Canonical Combo Patterns (HUGE_01..08, MEGA_01..08, ULTRA_01..14)*/
/* -------------------------------------------------------------------------- */

test('All 30 canonical HUGE, MEGA, and ULTRA combo patterns evaluate with zero prefix collision', () => {
  const allPatterns = Object.values(COMBO_PATTERNS);
  assert.equal(allPatterns.length, 30);

  for (const pat of allPatterns) {
    const tracker = new ComboTracker();
    let finalRes = null;
    for (let i = 0; i < pat.dirs.length; i += 1) {
      const res = tracker.registerHit(pat.dirs[i]);
      if (i < pat.dirs.length - 1) {
        assert.equal(
          res.isFinisher,
          false,
          `Pattern ${pat.id} prematurely finished on hit ${i + 1} as ${res.tier}!`
        );
        assert.equal(res.physMultiplier, 1.0);
      } else {
        finalRes = res;
      }
    }
    assert.equal(finalRes.isFinisher, true, `Pattern ${pat.id} failed to trigger finisher!`);
    assert.equal(finalRes.tier, pat.tier);
    assert.equal(finalRes.patternId, pat.id);
    if (pat.tier === 'HUGE') assert.equal(finalRes.physMultiplier, 2.0);
    if (pat.tier === 'MEGA') assert.equal(finalRes.physMultiplier, 2.5);
    if (pat.tier === 'ULTRA') assert.equal(finalRes.physMultiplier, 3.0);
  }

  // Verify repeating same direction 3x (`L, L, L`) never triggers a combo finisher
  const repeatTracker = new ComboTracker();
  assert.equal(repeatTracker.registerHit(DIR.L).isFinisher, false);
  assert.equal(repeatTracker.registerHit(DIR.L).isFinisher, false);
  assert.equal(repeatTracker.registerHit(DIR.L).isFinisher, false);

  // Verify 0.55s inter-hit timeout resets chain
  repeatTracker.update(0.60);
  assert.equal(repeatTracker.state, 'EMPTY');
  assert.equal(COMBO_TIERS.ULTRA, 3);
});

/* -------------------------------------------------------------------------- */
/* 3. All 8 Magic Runes (`Ice ┐/|`, `Shield ||/∩`, `Thorne` Disambiguation)   */
/* -------------------------------------------------------------------------- */

test('MagicRuneRecognizer matches all 8 Ebbsworn spells, alternate glyphs & disambiguates Thorne (#22)', () => {
  const rec = new MagicRuneRecognizer();

  const makeCircle = () => {
    const pts = [];
    for (let i = 0; i <= 24; i += 1) {
      const a = (i / 24) * Math.PI * 2;
      pts.push({ x: 240 + Math.cos(a) * 60, yUp: 160 + Math.sin(a) * 60 });
    }
    return [pts];
  };

  // 1) Fire `O`
  assert.equal(rec.recognize(makeCircle()).spellId, 'fire');

  // 2) Ice: BOTH straight vertical `|` AND official Ebbsworn Ring UI hooked corner `┐` (`Right -> Down`)
  const iceVert = [[{ x: 240, yUp: 240 }, { x: 242, yUp: 100 }]];
  const iceHook = [[{ x: 210, yUp: 230 }, { x: 255, yUp: 230 }, { x: 255, yUp: 100 }]];
  assert.equal(rec.recognize(iceVert).spellId, 'ice');
  assert.equal(rec.recognize(iceHook).spellId, 'ice');

  // 3) Shock `/_/` lightning zig-zag
  const shockBolt = [[
    { x: 270, yUp: 240 },
    { x: 200, yUp: 165 },
    { x: 275, yUp: 165 },
    { x: 205, yUp: 90 },
  ]];
  assert.equal(rec.recognize(shockBolt).spellId, 'shock');

  // 4) Poison `X` (2-stroke cross AND 1-stroke hourglass)
  const poisonCross = [
    [{ x: 190, yUp: 230 }, { x: 290, yUp: 110 }],
    [{ x: 290, yUp: 230 }, { x: 190, yUp: 110 }],
  ];
  const poisonHourglass = [[
    { x: 190, yUp: 230 },
    { x: 290, yUp: 110 },
    { x: 190, yUp: 110 },
    { x: 290, yUp: 230 },
    { x: 190, yUp: 230 },
  ]];
  assert.equal(rec.recognize(poisonCross).spellId, 'poison');
  assert.equal(rec.recognize(poisonHourglass).spellId, 'poison');

  // 5) Light `/\` upward caret
  const lightCaret = [[{ x: 190, yUp: 110 }, { x: 240, yUp: 230 }, { x: 290, yUp: 110 }]];
  assert.equal(rec.recognize(lightCaret).spellId, 'light');

  // 6) Dark `\/` sharp V-valley
  const darkV = [[{ x: 190, yUp: 230 }, { x: 240, yUp: 105 }, { x: 290, yUp: 230 }]];
  assert.equal(rec.recognize(darkV).spellId, 'dark');

  // 7) Shield: BOTH 2 parallel vertical strokes `| |` AND 1-stroke top-closed arch `∩`
  const shieldParallel = [
    [{ x: 205, yUp: 230 }, { x: 205, yUp: 105 }],
    [{ x: 275, yUp: 230 }, { x: 275, yUp: 105 }],
  ];
  const shieldArch = [[
    { x: 195, yUp: 105 },
    { x: 195, yUp: 225 },
    { x: 285, yUp: 225 },
    { x: 285, yUp: 105 },
  ]];
  assert.equal(rec.recognize(shieldParallel).spellId, 'shield');
  assert.equal(rec.recognize(shieldArch).spellId, 'shield');

  // 8) Historical `Thorne` (#22: `heal`, `shock`, `dark`) Disambiguation Test!
  //    Even a slightly rounded hurried `|_|` U-cup MUST classify as `heal` (never `shock` or `dark`)!
  const thorneSpells = ['heal', 'shock', 'dark'];
  const hurriedHealU = [[
    { x: 195, yUp: 225 },
    { x: 198, yUp: 125 },
    { x: 215, yUp: 110 },
    { x: 265, yUp: 110 },
    { x: 282, yUp: 125 },
    { x: 285, yUp: 225 },
  ]];
  assert.equal(rec.recognize(hurriedHealU, thorneSpells).spellId, 'heal');
  assert.equal(rec.recognize(darkV, thorneSpells).spellId, 'dark');
  assert.equal(rec.recognize(shockBolt, thorneSpells).spellId, 'shock');

  // 9) Equipped Ring Restriction & Non-Punitive Fizzle + Magic Stat Scaling
  const ctrl = new MagicCastController({
    equippedRing: {
      id: 'rng_01',
      name: 'Frayed Knot',
      baseCooldownSec: 25,
      spells: [{ id: 'ice', tier: 1 }],
    },
    totalMagicStat: 10,
  });
  assert.equal(ctrl.openCanvas(), true);
  // Draw Fire `O` while wearing Ice-only ring -> FIZZLE & 100% ring charge kept!
  const firePts = makeCircle()[0];
  ctrl.beginStroke(1, firePts[0].x, firePts[0].yUp);
  for (let i = 1; i < firePts.length - 1; i += 1) {
    ctrl.moveStroke(1, firePts[i].x, firePts[i].yUp);
  }
  const fizzleRes = ctrl.endStroke(1, firePts[firePts.length - 1].x, firePts[firePts.length - 1].yUp);
  assert.equal(fizzleRes.outcome, 'FIZZLE');
  assert.equal(ctrl.isReady(), true);

  // Magic potency & cooldown equations (`+1%` above 10; `1.5s` floor at `>= 180 Magic`)
  assert.equal(computeSpellPotencyMultiplier(10), 1.0);
  assert.equal(computeSpellPotencyMultiplier(60), 1.5);
  assert.equal(computeRingCooldownSec(36, 185), 1.5);
  assert.ok(CANONICAL_SPELLS.poison.tiers[6] === 1200);
});

/* -------------------------------------------------------------------------- */
/* 4. Defensive Triad: Directional Dodge, Shield Drain/Bleed/Break, Parry     */
/* -------------------------------------------------------------------------- */

test('Directional Dodge Matrix, Zero Stamina, Shield Bleed/Break/Repair & Parry Dot-Product', () => {
  // Directional dodge rules
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'L -> R' }), ['LEFT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'UL -> DR' }), ['LEFT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'R -> L' }), ['RIGHT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'UR -> DL' }), ['RIGHT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'DL -> UR' }), ['RIGHT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'DR -> UL' }), ['LEFT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'Up -> Down' }), ['LEFT', 'RIGHT']);
  assert.deepEqual(resolveValidDodgesForSwing({ trajectory: 'Center (Tracking Fist)' }), []);

  // Parry vector math: Opposing (`180°`) and Colinear (`0°`) pass in Ebbsworn mode; Perpendicular (`90°`) fails!
  const lrSwing = { attackCategory: 'WEAPON_LIGHT', trajectory: 'L -> R', parryable: true };
  assert.equal(isValidParryVector(DIR_VECTORS[DIR.L], lrSwing, false), true); // Opposing
  assert.equal(isValidParryVector(DIR_VECTORS[DIR.R], lrSwing, false), true); // Colinear "Freak" parry
  assert.equal(isValidParryVector(DIR_VECTORS[DIR.R], lrSwing, true), false); // Strict opposing rejects colinear
  assert.equal(isValidParryVector(DIR_VECTORS[DIR.U], lrSwing, false), false); // Perpendicular fails!
  assert.equal(
    isValidParryVector(DIR_VECTORS[DIR.L], { attackCategory: 'SHIELD_BASH', trajectory: 'Center' }),
    false
  );

  // Full FSM Shield Bleed -> Shield Break -> Shield Spell (`| |`) Repair test!
  const fsm = new CombatFSM({
    rng: () => 0.99, // suppress random Clash
    playerSpec: {
      maxHP: 600,
      totalAttackStat: 20,
      totalShieldStat: 3, // Low shield so 2 heavy blocks shatter it!
      shieldResistances: [], // No Fire resistance -> Fire bleeds 100%!
      totalMagicStat: 20,
      ring: { id: 'rng_06', name: 'Lee Hitch', baseCooldownSec: 30, spells: [{ id: 'shield', tier: 1 }] },
    },
    titanSpec: {
      id: 'titan_18',
      name: 'The Briner',
      level: 10,
      maxHP: 1000,
      slashDamage: 100,
      elementalType: 'fire',
      elementalDamage: 25,
      parriesRequiredToBreak: 2,
    },
  });
  fsm.engageCombat(true);

  // Launch a 2-hit Fire chain where each hit drains 2 Shield points
  fsm.startTitanChain([
    {
      moveName: 'Fire Slash 1',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.45,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
      shieldDrainPoints: 2,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Fire Slash 2',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.45,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
      shieldDrainPoints: 2,
      triggersBreakOnDefense: { parry: true, dodge: true, block: true },
    },
  ]);

  // Hold Block!
  fsm.handleIntent({ type: 'BLOCK_START' });
  while (fsm.chainIndex === 0 && fsm.state !== DUEL_STATES.PLAYER_HIT_STAGGER) {
    fsm.step(FIXED_DT);
  }
  // Hit 1 blocked: ShieldHP drops 3 -> 1 (`0` phys damage, `25` unresisted Fire bleeds into HP -> 575 HP!)
  assert.equal(fsm.player.shieldHP, 1);
  assert.equal(fsm.player.hp, 575);
  assert.equal(fsm.player.shieldBroken, false);

  // Keep holding Block into Hit 2 -> ShieldHP drops 1 -> 0 -> SHIELD BROKEN!
  while (fsm.state !== DUEL_STATES.PLAYER_HIT_STAGGER) {
    fsm.step(FIXED_DT);
  }
  assert.equal(fsm.player.shieldHP, 0);
  assert.equal(fsm.player.shieldBroken, true);

  // Advance out of stagger to Neutral, then cast Shield `| |` to repair broken shield mid-fight!
  while (fsm.state !== DUEL_STATES.NEUTRAL_STANDOFF) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'MAGIC_TAP' });
  assert.equal(fsm.state, DUEL_STATES.MAGIC_RUNE_CANVAS);
  assert.equal(fsm.worldTimeScale, 0.12);
  fsm.handleIntent({ type: 'RUNE_QUICK_KEY', slotIndex: 0 }); // Cast Shield 1
  assert.equal(fsm.player.shieldBroken, false);
  assert.equal(fsm.player.shieldHP, 3);
});

/* -------------------------------------------------------------------------- */
/* 5. Multi-Parry Chains, Giant 1st/2nd Disarm, Scratch, Clash & Super Move   */
/* -------------------------------------------------------------------------- */

test('Scratch chip hit, Multi-Parry chain, Giant 1st & 2nd Weapon Disarm, Clash QTE & Super Carryover', () => {
  const fsm = new CombatFSM({
    rng: () => 0.10, // Triggers Clash when clashChanceOnParry >= 0.25!
    playerSpec: {
      maxHP: 1200,
      totalAttackStat: 50,
      weapon: { id: 'wpn_43', name: 'Dead Reckoning', element: null, elementBonus: 0 },
      totalShieldStat: 30,
    },
    titanSpec: {
      id: 'titan_22',
      name: 'Tide-Ox',
      rig: 'RIG_D_GIANT',
      level: 15,
      maxHP: 5000,
      slashDamage: 80,
      parriesRequiredToBreak: 2,
    },
  });
  assert.equal(resolveWeaponTrailAndFoley(fsm.player.weapon).trailHex, '#00D8FF');

  fsm.engageCombat(true);
  fsm.startTitanChain([
    {
      moveName: 'Slow Club Swing 1',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.80, // >= 0.65s -> Scratchable!
      parryable: true,
      clashChanceOnParry: 0.0,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Giant Heavy Overhead',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.80,
      parryable: true,
      clashChanceOnParry: 0.0, // Test clean 2-parry break + 1st Disarm first
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);

  // 1) Land a `Scratch!` (`0.20x * 50 = 10` dmg) in first 45% of windup without interrupting swing!
  fsm.step(0.10);
  assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(fsm.metrics.scratches, 1);
  assert.equal(fsm.titan.hp, 4990);
  assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP); // Swing continues!

  // 2) Advance to active parry window of Swing 1 -> `Parry!` (1 of 2, chain continues!)
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(fsm.metrics.parries, 1);
  assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP); // Advanced to Swing 2!

  // Clear hitstop & advance to active parry window of Swing 2 -> `Parry Break!!` + 1st GIANT DISARM!
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.titan.disarmStage, 1); // Knocked 1H club flying -> draws Tree Trunk!

  // Clear hitstop, then execute a 5-Hit ULTRA HIT! (`L, R, U, D, L`) + frame-tight SUPER CARRYOVER!
  fsm.hitstopTimerSec = 0;
  fsm.superMeter = 100.0;
  for (const dir of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    fsm.slashBuffer.reset(); // fast-step test hits inside stun window
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir, vector: DIR_VECTORS[dir] });
  }
  assert.equal(fsm.comboTracker.combosCompleted.ULTRA, 1);

  // Activate Super immediately (`dt = 0s` after Ultra Finisher -> Carryover active + 2nd Giant Disarm at end!)
  fsm.handleIntent({ type: 'SUPER_TAP' });
  assert.equal(fsm.state, DUEL_STATES.SUPER_SEQUENCE);
  assert.equal(fsm.superCarryoverActive, true);

  // Advance 0.46s past shockwave burst into 1.80s slow-mo slash flurry
  fsm.step(0.46);
  assert.equal(fsm.superPhase, 'SLOW_MO_SLASHES');
  assert.equal(fsm.worldTimeScale, 0.40);
  const hpBeforeCarryoverHit = fsm.titan.hp;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(hpBeforeCarryoverHit - fsm.titan.hp, 150); // 3.0x * 50 Carryover on Hit 1!

  // Finish Super slow-mo -> enters Dizzy Stars + triggers 2nd Giant Disarm (`disarmStage == 2` Bare-Handed!)
  fsm.step(1.85);
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.titan.disarmStage, 2);

  // Test Sword Clash QTE Win (`TAP!` rapid tapping >= 1.0)
  fsm.clashCooldownSec = 0;
  fsm.startTitanChain([
    {
      moveName: 'Clash Trigger Chop',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.50,
      parryable: true,
      clashChanceOnParry: 1.0,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(fsm.state, DUEL_STATES.SWORD_CLASH_QTE);
  for (let i = 0; i < 8; i += 1) {
    fsm.handleIntent({ type: 'CLASH_TAP' });
  }
  assert.ok(
    fsm.state === DUEL_STATES.STAB_OPPORTUNITY || fsm.state === DUEL_STATES.BREAK_STUN_WINDOW
  );
});

/* -------------------------------------------------------------------------- */
/* 6. the Keeper Lv 100+ Immunity & 33% Choice, Finishing Bonus, 1/N XP & PvP   */
/* -------------------------------------------------------------------------- */

test('the Keeper 33% Throne Choice & Lv100+ Immunity, 1.75s Finishing Bonus, 1/N XP Split & Arena Wrecker PvP', () => {
  // 1) the Keeper Lv 100+ 100% Magic & Elemental Immunity
  assert.equal(
    computeTitanElementMultiplier('fire', { isRaidriar: true, level: 100 }),
    0.0
  );
  assert.equal(
    computeTitanElementMultiplier('fire', { isRaidriar: true, level: 50 }),
    1.0
  );

  // 2) the Keeper First-Kill `<= 33% HP` Throne Choice + `FINISHING BONUS!` Overkill -> Victory XP
  const bossFsm = new CombatFSM({
    playerSpec: {
      maxHP: 1800,
      totalAttackStat: 250,
      totalShieldStat: 40,
      equippedItems: [
        { slot: 'weapon', id: 'wpn_10', name: 'Keelson', masteryXP: 5000, masteryTargetXP: 5000 }, // MASTERED!
        { slot: 'shield', id: 'shd_08', name: 'Prime', masteryXP: 2000, masteryTargetXP: 2000 }, // MASTERED!
        { slot: 'helmet', id: 'hlm_05', name: 'Foghorn', masteryXP: 100, masteryTargetXP: 5000 },
        { slot: 'armor', id: 'arm_04', name: 'Copper-Sheathed Rig', masteryXP: 200, masteryTargetXP: 10000 },
        { slot: 'ring', id: 'rng_13', name: 'Fire-and-Rime Splice', masteryXP: 0, masteryTargetXP: 14200 },
      ],
    },
    titanSpec: {
      id: 'titan_07',
      name: 'the Keeper',
      isRaidriar: true,
      isFirstRaidriarKillRun: true,
      level: 50,
      maxHP: 600,
      slashDamage: 120,
    },
  });
  bossFsm.engageCombat(true);
  bossFsm._enterBreakWindow('PARRY_BREAK', 3.0, 6);
  // 2 hits of 250 dmg drops the Keeper 600 -> 100 HP (`<= 33%` of 600) -> triggers Diegetic Throne Choice!
  bossFsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  bossFsm.slashBuffer.reset();
  bossFsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(bossFsm.state, DUEL_STATES.KEEPER_LENS_CHOICE);

  // Tap Fallen Sword to refuse servitude & enter Phase 2!
  assert.equal(bossFsm.chooseBreakTheLens(), true);
  assert.equal(bossFsm.titan.raidriarPhase2, true);

  // Deal finishing blow -> enters `1.75s` `FINISHING BONUS!` at `0.35x` speed!
  bossFsm._enterBreakWindow('PARRY_BREAK', 3.0, 5);
  bossFsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(bossFsm.state, DUEL_STATES.FINISHING_BONUS_PHASE);
  assert.equal(bossFsm.worldTimeScale, 0.35);

  // Land 5 frantic overkill slashes (`0.16s` halved cooldown)
  for (let i = 0; i < 5; i += 1) {
    bossFsm.handleIntent({ type: 'SLASH_SWIPE', dir: i % 2 === 0 ? DIR.L : DIR.R });
    bossFsm.step(0.20);
  }
  assert.equal(bossFsm.metrics.overkillHits, 5);

  // Complete `1.75s` window -> `VICTORY_SUMMARY` with exact `1/5` (`20%`) Mastery XP split!
  bossFsm.step(1.0);
  assert.equal(bossFsm.state, DUEL_STATES.VICTORY_SUMMARY);
  const rewards = bossFsm.victoryRewards;
  assert.ok(rewards.totalXP > 0);
  // 2 of 5 items were already Mastered -> 2 slots discard red XP, 3 unmastered slots absorb `3 * floor(TotalXP/5)`!
  const expectedShare = Math.floor(rewards.totalXP / 5);
  assert.equal(rewards.characterXPGained, 3 * expectedShare);
  assert.equal(rewards.totalDiscardedRedXP, 2 * expectedShare);

  // 3) Bellman -> the Cantor Zero-Heal Mirror-Stat Transition & Survival Armor Full-Heal
  bossFsm.player.hp = 420;
  bossFsm.player.shieldHP = 11;
  bossFsm.initBattle(
    { maxHP: 1800, totalAttackStat: 250, totalShieldStat: 40 },
    { id: 'titan_08', name: 'Mistress Evenlode, the Cantor', isArcharin: true },
    { preserveAllState: true, autoEngage: true, skipIntro: true }
  );
  assert.equal(bossFsm.player.hp, 420); // Zero post-fight heal!
  assert.equal(bossFsm.player.shieldHP, 11); // Zero shield refill!
  assert.equal(bossFsm.titan.maxHP, 12000); // max(12000, playerMaxHP)

  bossFsm.applySurvivalArmorUpgrade(34, 2); // Equip Lampwright's Rig (+34 HP) -> Full Heal!
  assert.equal(bossFsm.player.hp, 60 * 36);

  // 4) Update 1.3 Human-Controlled Wrecker PvP Controller (`ArenaTitanController`)
  const pvpTitan = new ArenaTitanController(6, () => 0.5); // Tier 6: The God King (6 pips)
  assert.equal(pvpTitan.maxPips, 6);
  pvpTitan.setSlider(0.90); // Heavy Chop setting
  const chopSwing = pvpTitan.commandSwipeAttack(DIR.D);
  assert.equal(chopSwing.attackCategory, 'WEAPON_HEAVY');
  assert.equal(chopSwing.bonusElement, 'shock');
  assert.equal(chopSwing.shieldDrainPoints, 3);
  assert.equal(pvpTitan.remainingPips, 5);

  // Voluntary 0.85s pause resets Chain Pips back to 6; 4.0s idle triggers self-Dizzy!
  pvpTitan.update(0.90, { isTitanNeutral: true });
  assert.equal(pvpTitan.remainingPips, 6);
  const idleRes = pvpTitan.update(3.20, { isTitanNeutral: true });
  assert.equal(idleRes.selfDizzyTriggered, true);

  // Popping 3 damage skulls charges Fury Tier 1 and unlocks unparryable Fury Combo!
  for (let i = 0; i < 3; i += 1) {
    const sk = pvpTitan.spawnDamageSkull(480, 320);
    const pop = pvpTitan.tapSkull(sk.x, sk.yUp);
    assert.equal(pop.popped, true);
    assert.equal(pop.stunReductionSec, 0.12);
  }
  assert.equal(pvpTitan.furyTier, 1);
  const furyChain = pvpTitan.activateFuryChain();
  assert.equal(furyChain.length, 2);
  assert.equal(furyChain[0].parryable, false);

  assert.equal(computeFlatShieldDrain(3, 8, true), 2);
});

test('Direct interoperability with enemy_ai.js ATTACK_CHAINS (Stepback + Hit 1 abortsChainOnParry)', async () => {
  const { ATTACK_CHAINS } = await import('../public/js/combat/enemy_ai.js');
  const fsm = new CombatFSM({
    rng: () => 0.99,
    playerSpec: { maxHP: 600, totalAttackStat: 25, totalShieldStat: 19 },
    titanSpec: { id: 'titan_08', name: 'Mistress Evenlode, the Cantor', level: 150, maxHP: 12000, slashDamage: 950, parriesRequiredToBreak: 3 },
  });
  fsm.engageCombat(true);
  fsm.startTitanChain(ATTACK_CHAINS.A3);

  // Chain A3 begins with a 380ms Stepback retreat where player slashes whiff `"Missed!"`
  assert.equal(fsm.state, DUEL_STATES.TITAN_STEPBACK);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(fsm.eventLog.some((e) => e.banner === 'Missed!'), true);

  // Advance through stepback into Hit 1 active swing (`L->R` with `abortsChainOnParry: true`)
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  // Even though `parriesRequiredToBreak` is 3, Hit 1's `abortsChainOnParry` immediately aborts Hits 2-4 into Parry Break!!
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
});

/* -------------------------------------------------------------------------- */
/* 7. V4 Full-Arc Animation Events: Dodge/Block Start-End, Directional Parry, */
/*    Guard Deflect, Scratch, Whiff & Finishing Bonus Slash Payloads          */
/* -------------------------------------------------------------------------- */

test('V4 CombatFSM emits Dodge/Block lifecycle, Directional Parry clips & Guard-Deflect/Scratch/Bonus animClip payloads', () => {
  const events = [];
  const fsm = new CombatFSM({
    rng: () => 0.99,
    onEvent: (evt) => events.push(evt),
    playerSpec: { maxHP: 800, totalAttackStat: 40, totalShieldStat: 20 },
    titanSpec: {
      id: 'titan_09',
      name: 'Warden',
      level: 8,
      maxHP: 400,
      slashDamage: 50,
      parriesRequiredToBreak: 2,
    },
  });
  fsm.engageCombat(true);

  // 1) Guard-deflected swipe in NEUTRAL_STANDOFF carries `dir` + `animClip`!
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.DR, vector: DIR_VECTORS[DIR.DR] });
  const deflectEvt = events.find((e) => e.type === 'TITAN_GUARD_DEFLECTED');
  assert.ok(deflectEvt, 'TITAN_GUARD_DEFLECTED must fire on un-stunned slash');
  assert.equal(deflectEvt.dir, DIR.DR);
  assert.equal(deflectEvt.animClip, 'Slash_Diag_UL2DR');

  // 2) Shield Block hold & release emit `PLAYER_BLOCK_START` and `PLAYER_BLOCK_END`!
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'BLOCK_START' });
  assert.equal(events.some((e) => e.type === 'PLAYER_BLOCK_START'), true);
  fsm.handleIntent({ type: 'BLOCK_END' });
  assert.equal(events.some((e) => e.type === 'PLAYER_BLOCK_END' && e.reason === 'RELEASED'), true);

  // 3) Left Dodge emits `PLAYER_DODGE_START` (`Dodge_Left`) and `PLAYER_DODGE_END` on completion!
  fsm.stateTimerSec = 10.0;
  fsm.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
  fsm.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
  const dodgeStart = events.find((e) => e.type === 'PLAYER_DODGE_START');
  assert.ok(dodgeStart);
  assert.equal(dodgeStart.side, 'LEFT');
  assert.equal(dodgeStart.animClip, 'Dodge_Left');
  for (let i = 0; i < 40; i += 1) fsm.step(FIXED_DT);
  const dodgeEnd = events.find((e) => e.type === 'PLAYER_DODGE_END');
  assert.ok(dodgeEnd);
  assert.equal(dodgeEnd.side, 'LEFT');

  // 4) `Scratch!` and Directional `PLAYER_PARRY_SUCCESS` (`Parry_Left`, `Parry_Right`, `Parry_Deflect`)!
  fsm.startTitanChain([
    {
      moveName: 'Slow L2R',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.80,
      parryable: true,
      clashChanceOnParry: 0,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Overhead Chop',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.55,
      parryable: true,
      clashChanceOnParry: 0,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);
  fsm.step(0.10);
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  const scratchEvt = events.find((e) => e.type === 'BANNER_CALLOUT' && e.banner === 'Scratch!');
  assert.ok(scratchEvt);
  assert.equal(scratchEvt.animClip, 'Slash_R2L');

  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) fsm.step(FIXED_DT);
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  const parryLeftEvt = events.find((e) => e.type === 'PLAYER_PARRY_SUCCESS' && e.parryClip === 'Parry_Left');
  assert.ok(parryLeftEvt, 'Swiping Left (-X) to parry must select Parry_Left');

  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) fsm.step(FIXED_DT);
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  const parryCenterEvt = events.find((e) => e.type === 'PLAYER_PARRY_SUCCESS' && e.parryClip === 'Parry_Deflect');
  assert.ok(parryCenterEvt, 'Swiping Up (X=0) to parry must select Parry_Deflect');

  // 5) Kill Wrecker -> `FINISHING_BONUS_SLASH` carries `dir`, `animClip`, and positive `damage`!
  fsm.titan.hp = 10;
  fsm.hitstopTimerSec = 0;
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(fsm.state, DUEL_STATES.FINISHING_BONUS_PHASE);
  fsm.step(0.20);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.UR, vector: DIR_VECTORS[DIR.UR] });
  const bonusEvt = events.find((e) => e.type === 'FINISHING_BONUS_SLASH');
  assert.ok(bonusEvt);
  assert.equal(bonusEvt.dir, DIR.UR);
  assert.equal(bonusEvt.animClip, 'Slash_Diag_DL2UR');
  assert.ok(bonusEvt.damage > 0);

  // 6) V4.1 Generous Late-Windup Parry Lead Window (`<= 0.28s` before impact in `TITAN_WINDUP` parries!)
  //    + `PLAYER_WHIFF_SLASH` on early non-scratch windup swipes & wrong-angle late swipes!
  const v41Events = [];
  const v41Fsm = new CombatFSM({
    rng: () => 0.99,
    onEvent: (evt) => v41Events.push(evt),
    playerSpec: { maxHP: 800, totalAttackStat: 40, totalShieldStat: 20 },
    titanSpec: { id: 'titan_09', name: 'Warden', level: 8, maxHP: 400, slashDamage: 60, parriesRequiredToBreak: 1 },
  });
  v41Fsm.engageCombat(true);
  v41Fsm.startTitanChain([
    {
      moveName: 'Fast Unscratchable Horizontal',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.60,
      scratchable: false,
      parryable: true,
      clashChanceOnParry: 0,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);

  // Early unscratchable windup (`elapsed = 0.08s`, `remaining = 0.52s`) -> `PLAYER_WHIFF_SLASH` without taking damage!
  v41Fsm.step(0.08);
  assert.equal(v41Fsm.state, DUEL_STATES.TITAN_WINDUP);
  v41Fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.D, vector: DIR_VECTORS[DIR.D] });
  assert.equal(v41Fsm.player.hp, 800);
  assert.equal(v41Events.some((e) => e.type === 'PLAYER_WHIFF_SLASH' && e.animClip === 'Slash_U2D'), true);

  // Late windup (`elapsed = 0.34s`, `remaining = 0.26s` STILL in `TITAN_WINDUP`) + VALID opposing `DIR.L` -> PARRY!
  v41Fsm.step(0.26);
  assert.equal(v41Fsm.state, DUEL_STATES.TITAN_WINDUP);
  v41Fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(v41Fsm.metrics.parries, 1, 'Valid parry swipe at 0.26s remaining in TITAN_WINDUP must succeed!');
  assert.equal(v41Fsm.player.hp, 800);
  assert.equal(v41Fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
});

test('Cycle 01 Human-Speed Floors across all 16 ATTACK_CHAINS × 28 Wreckers, <=5.5 taps/s Clash, >=1.35s Stab & 3-Tier Finishers', async () => {
  const { ATTACK_CHAINS } = await import('../public/js/combat/enemy_ai.js');
  const { TITANS_DB } = await import('../public/js/data/enemies_db.js');

  // 1) Every single strike across all 16 chains × 28 Wreckers (including <35% HP Enrage + NG+ Ebb 10)
  //    MUST satisfy human choice-reaction floors (`>=450ms` mid-flurry / `>=480ms` lead / `>=680ms` unparryable / `>=820ms` heavy)!
  for (const titan of TITANS_DB) {
    for (const chain of Object.values(ATTACK_CHAINS)) {
      const fsm = new CombatFSM({
        bloodlineIndex: 10,
        playerSpec: { maxHP: 1000, totalAttackStat: 40, totalShieldStat: 20 },
        titanSpec: {
          id: titan.id,
          name: titan.name,
          rig: titan.rigClass,
          level: 200,
          maxHP: 1000,
          slashDamage: 100,
          speedScalar: titan.combatProfile?.baseSpeedScalar ?? 1.25,
          isRaidriar: titan.id === 'titan_07',
          parriesRequiredToBreak: 2,
        },
      });
      fsm.engageCombat(true);
      fsm.titan.hp = 200; // <= 35% HP Enraged!
      if (titan.id === 'titan_07') fsm.titan.raidriarPhase2 = true;

      fsm.startTitanChain(chain);
      if (fsm.state === DUEL_STATES.TITAN_STEPBACK) {
        while (fsm.state === DUEL_STATES.TITAN_STEPBACK) fsm.step(FIXED_DT);
      }

      for (let i = 0; i < chain.strikes.length; i += 1) {
        const sw = fsm.currentSwing;
        assert.ok(sw, `Missing swing ${i} in chain ${chain.id}`);
        const totalImpactSec = sw.windupPhaseSec + sw.activeWindowSec;
        assert.ok(
          totalImpactSec >= 0.48,
          `${titan.name} ${chain.id}[${i}] (${sw.name}) totalImpactSec=${totalImpactSec.toFixed(3)}s < 0.48s!`
        );
        if (!sw.parryable || sw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE') {
          assert.ok(
            sw.scaledWindupSec >= 0.68,
            `${titan.name} unparryable/unblockable ${chain.id}[${i}] scaledWindupSec=${sw.scaledWindupSec.toFixed(3)}s < 0.68s!`
          );
        }
        fsm._advanceChainOrNeutral();
      }
    }
  }

  // 2) Lv 200 Bellman Sword Clash MUST be winnable at comfortable human `5.2 taps/sec` (`<= 5.5 taps/sec`)!
  const clashFsm = new CombatFSM({
    rng: () => 0.01,
    playerSpec: { maxHP: 2000, totalAttackStat: 100, totalShieldStat: 30 },
    titanSpec: { id: 'titan_28', name: 'Fathom Nine, the Bellman', level: 200, maxHP: 50000, slashDamage: 500 },
  });
  clashFsm.engageCombat(true);
  clashFsm.startTitanChain([
    {
      moveName: 'Reactor Overhead',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.90,
      parryable: true,
      clashChanceOnParry: 1.0,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);
  while (clashFsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) clashFsm.step(FIXED_DT);
  clashFsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(clashFsm.state, DUEL_STATES.SWORD_CLASH_QTE);

  let tapAccum = 0.25; // Start with 250ms human reaction delay before 1st tap!
  let simElapsed = 0;
  while (clashFsm.state === DUEL_STATES.SWORD_CLASH_QTE && simElapsed < 3.6) {
    clashFsm.step(FIXED_DT);
    simElapsed += FIXED_DT;
    if (simElapsed >= tapAccum) {
      clashFsm.handleIntent({ type: 'CLASH_TAP' });
      tapAccum += 0.192; // 5.20 taps/sec (<= 5.5 taps/sec)
    }
  }
  assert.notEqual(clashFsm.state, DUEL_STATES.PLAYER_HIT_STAGGER, 'Human 5.2 taps/sec after 250ms RT must WIN Lv 200 Clash!');

  // 3) Stab reticle lifetime >= 1.35s & hitbox >= 52px, plus distinct HUGE / MEGA / ULTRA finisher specs!
  assert.ok(GESTURE_CONSTANTS.STAB_DEFAULT_LIFETIME_SEC >= 1.35);
  assert.ok(GESTURE_CONSTANTS.STAB_CHAIN_LIFETIME_SEC >= 1.35);
  assert.ok(GESTURE_CONSTANTS.STAB_HITBOX_RADIUS_PT >= 52);

  const finEvents = [];
  const finFsm = new CombatFSM({
    onEvent: (e) => {
      if (e.type === 'PLAYER_SLASH_HIT' && e.finisherSpec) finEvents.push(e.finisherSpec);
    },
    playerSpec: { maxHP: 1000, totalAttackStat: 20, totalShieldStat: 20 },
    titanSpec: { id: 'titan_01', name: 'Knight', level: 10, maxHP: 9999, slashDamage: 30 },
  });
  finFsm.engageCombat(true);
  for (const seq of [
    [DIR.L, DIR.R, DIR.L],                 // HUGE (3-hit)
    [DIR.L, DIR.L, DIR.R, DIR.R],          // MEGA (4-hit)
    [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L],   // ULTRA (5-hit)
  ]) {
    finFsm._enterBreakWindow('PARRY_BREAK', 4.0, 7);
    finFsm.hitstopTimerSec = 0;
    for (const d of seq) {
      finFsm.hitstopTimerSec = 0;
      finFsm.slashBuffer.reset();
      finFsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
    }
  }
  assert.equal(finEvents.length, 3);
  assert.deepEqual(
    finEvents.map((f) => f.finisherClip),
    ['Combo_Finish_Huge', 'Combo_Finish_Mega', 'Combo_Finish_Ultra']
  );
  assert.ok(finEvents[0].hitstopSec < finEvents[1].hitstopSec && finEvents[1].hitstopSec < finEvents[2].hitstopSec);
  assert.ok(finEvents[0].lungeTargetM < finEvents[1].lungeTargetM && finEvents[1].lungeTargetM < finEvents[2].lungeTargetM);
  assert.ok(finEvents[0].sparkCount < finEvents[1].sparkCount && finEvents[1].sparkCount < finEvents[2].sparkCount);
});

test('Cycle 03 Weapon-Weight Feel (42ms/58ms/78ms Hitstop, Ribbon Span, SFX Pitch), wpn_43/30/35 Feedback, titan_offhand & PvP Ribbons', async () => {
  const { ITEMS_BY_ID } = await import('../public/js/data/items_db.js');
  const { InfinityBladeGame } = await import('../public/js/main.js');

  // 1) Weapon-weight profiles across light curved/katana (`42ms`), standard sword (`58ms`), and heavy axe/cleaver (`78ms`)
  const talonWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_02); // Curved hawkbill 0.88m
  const steelWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_01); // Arming sword 0.94m
  const axeWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_03);   // Wrecking Adze
  const ibWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_43);    // Dead Reckoning
  const balloonWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_30); // Bladder Buoy
  const fingerWeight = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_35);  // Last Sounding

  assert.equal(talonWeight.weightClass, 'LIGHT');
  assert.equal(talonWeight.baseHitstopSec, 0.042);
  assert.equal(steelWeight.weightClass, 'MEDIUM');
  assert.equal(steelWeight.baseHitstopSec, 0.058);
  assert.equal(axeWeight.weightClass, 'HEAVY');
  assert.equal(axeWeight.baseHitstopSec, 0.078);

  assert.ok(talonWeight.ribbonSpanScale < steelWeight.ribbonSpanScale && steelWeight.ribbonSpanScale < axeWeight.ribbonSpanScale);
  assert.ok(talonWeight.cameraImpulseScale < steelWeight.cameraImpulseScale && steelWeight.cameraImpulseScale < axeWeight.cameraImpulseScale);
  assert.ok(talonWeight.sfxPitchScale > steelWeight.sfxPitchScale && steelWeight.sfxPitchScale > axeWeight.sfxPitchScale);

  assert.equal(ibWeight.specialFeedback, 'INFINITY_AEGIS');
  assert.equal(balloonWeight.specialFeedback, 'BALLOON_BOUNCE');
  assert.equal(fingerWeight.specialFeedback, 'FINGER_POKE');

  // Verify CombatFSM scales HUGE finisher hitstop directly to 42ms vs 58ms vs 78ms
  for (const [wpn, expectedHs] of [
    [ITEMS_BY_ID.wpn_02, 0.042],
    [ITEMS_BY_ID.wpn_01, 0.058],
    [ITEMS_BY_ID.wpn_03, 0.078],
  ]) {
    let hugeHs = 0;
    const fsm = new CombatFSM({
      onEvent: (e) => {
        if (e.type === 'PLAYER_SLASH_HIT' && e.finisherSpec) hugeHs = e.finisherSpec.hitstopSec;
      },
      playerSpec: { maxHP: 1000, totalAttackStat: 25, totalShieldStat: 20, weapon: wpn },
      titanSpec: { id: 'titan_01', name: 'Knight', level: 5, maxHP: 5000, slashDamage: 25 },
    });
    fsm.engageCombat(true);
    fsm._enterBreakWindow('PARRY_BREAK', 3.5, 5);
    for (const d of [DIR.L, DIR.R, DIR.L]) {
      fsm.hitstopTimerSec = 0;
      fsm.slashBuffer.reset();
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
    }
    assert.equal(hugeHs, expectedHs, `${wpn.name} HUGE finisher hitstop must be ${expectedHs}s`);
  }

  // 2) Dual-Blade `RIG_C_DUAL` (`the Tallywife` `titan_21`) emits BOTH `titan_sword` AND `titan_offhand` 120Hz ribbons!
  const dualGame = new InfinityBladeGame({ rng: () => 0.5 });
  await dualGame.boot({ searchParams: '?autostart=rebirth' });
  await dualGame.enterNode('NODE_15', { autoEngage: true, skipIntro: true });
  assert.equal(dualGame.combatFSM.titan.id, 'titan_21');
  assert.equal(dualGame.sceneActors.titan.attachments.has('offhand'), true);
  dualGame.combatFSM.startTitanChain([
    {
      name: 'Twin Scissor Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'UL -> DR',
      windupDurationSec: 0.54,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  dualGame.advanceTime(0.30); // Past 35% windup -> active dual blade swing!
  assert.equal(dualGame.renderer.vfx.trails.has('titan_sword'), true, 'the Tallywife must emit main-hand titan_sword ribbon');
  assert.equal(dualGame.renderer.vfx.trails.has('titan_offhand'), true, 'the Tallywife must emit off-hand titan_offhand ribbon');
  dualGame.destroy();

  // 3) Play-as-Titan `ARENA_PVP` (`speedPowerSlider >= 0.65`) emits `titan_sword` ribbon + `spawnGroundShockwave`!
  const pvpGame = new InfinityBladeGame({ rng: () => 0.5 });
  await pvpGame.boot({ searchParams: '?autostart=pvp' });
  let pvpShockwaves = 0;
  pvpGame.renderer.vfx.spawnGroundShockwave = () => {
    pvpShockwaves += 1;
  };
  pvpGame.arenaTitanCtrl.setSlider(0.75); // >= 0.65 heavy chop threshold!
  const pvpSwing = pvpGame.arenaTitanCtrl.commandSwipeAttack(DIR.D);
  assert.equal(pvpSwing.attackCategory, 'WEAPON_HEAVY');
  pvpGame.combatFSM.startTitanChain([pvpSwing]);
  pvpGame.stepFrame(FIXED_DT);
  assert.equal(pvpGame.renderer.vfx.trails.has('titan_sword'), true, 'Play-as-Titan PvP swipe must immediately emit titan_sword ribbon');
  assert.ok(pvpShockwaves >= 1, 'Play-as-Titan PvP swipe with speedPowerSlider >= 0.65 must emit ground shockwave');
  pvpGame.destroy();
});

test('Cycle 04 First-Class Mac Keyboard + Right-Mouse Controls, spawnLootFountain & Lamp Court Boss Signature Clips', async () => {
  const { InfinityBladeGame, resolveTitanSwingAnimAndSpeed } = await import('../public/js/main.js');
  const { getTitanById } = await import('../public/js/data/enemies_db.js');

  // 1) Mac Keyboard Bindings: A/Left Dodge, D/Right Dodge, S/Down/Shift Hold Block (with seamless Shift->A Dodge!),
  //    Space contextual Clash/Stab/Super/Block, Q/E Magic Rune Canvas, Escape Pause/Resume, and Right-Mouse Hold Block!
  const macInput = new CombatInputController({ viewportWidth: 960, viewportHeight: 540 });
  macInput.keyDown('ShiftLeft', 0.10);
  macInput.keyDown('KeyA', 0.15, true); // Pressing A while Shift is still held must Dodge Left (NEVER accidental slash!)
  macInput.keyUp('ShiftLeft', 0.20);
  macInput.keyUp('KeyA', 0.30);
  let seq = macInput.drainIntents().map((i) => `${i.type}${i.side ? ':' + i.side : ''}`);
  assert.deepEqual(seq, ['BLOCK_START', 'DODGE_START:LEFT', 'BLOCK_END', 'DODGE_END:LEFT']);

  // Contextual Spacebar: Super when `superReady`, Clash Tap in `CLASH_QTE`, Stab Tap when `stabActive`!
  macInput.superReady = true;
  macInput.keyDown('Space', 1.0);
  assert.equal(macInput.drainIntents()[0].type, 'SUPER_TAP');
  macInput.superReady = false;
  macInput.stabActive = true;
  macInput.keyDown('Space', 1.2);
  assert.equal(macInput.drainIntents()[0].type, 'STAB_KEY_TAP');
  macInput.stabActive = false;
  macInput.setMode('CLASH_QTE');
  macInput.keyDown('Space', 1.4);
  assert.equal(macInput.drainIntents()[0].type, 'CLASH_TAP');
  macInput.setMode('COMBAT');

  // Live Mac `Escape` Pause/Resume, `Q` Magic Rune fallback, & Right-Mouse (`button: 2`) Hold Block in `InfinityBladeGame`!
  const listeners = new Map();
  const winListeners = new Map();
  const mockCanvas = {
    clientWidth: 960,
    clientHeight: 540,
    width: 960,
    height: 540,
    ownerDocument: {
      defaultView: {
        addEventListener(t, fn) {
          if (!winListeners.has(t)) winListeners.set(t, new Set());
          winListeners.get(t).add(fn);
        },
        removeEventListener(t, fn) {
          winListeners.get(t)?.delete(fn);
        },
      },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
    getContext: () => null,
    addEventListener(t, fn) {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t).add(fn);
    },
    removeEventListener(t, fn) {
      listeners.get(t)?.delete(fn);
    },
  };
  const emitWinKey = (type, code, key = '') => {
    for (const fn of winListeners.get(type) || []) {
      fn({ code, key, repeat: false, target: { tagName: 'BODY' }, preventDefault() {} });
    }
  };
  const emitCanvasPtr = (type, init) => {
    for (const fn of listeners.get(type) || []) {
      fn({ clientX: 480, clientY: 270, cancelable: true, preventDefault() {}, ...init });
    }
  };

  const game = new InfinityBladeGame({ canvas: mockCanvas, rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat' });

  // Escape toggles `combatPaused` ON and OFF cleanly!
  assert.equal(game.combatPaused, false);
  emitWinKey('keydown', 'Escape', 'Escape');
  assert.equal(game.combatPaused, true, 'Escape must pause active combat');
  emitWinKey('keydown', 'Escape', 'Escape');
  assert.equal(game.combatPaused, false, 'Pressing Escape again must resume combat');

  // Right-Mouse (`button: 2`) holds Shield Block & releases cleanly!
  emitCanvasPtr('pointerdown', { button: 2, pointerId: 99 });
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.block.held, true, 'Right-click hold on Mac mouse must raise Shield Block');
  emitCanvasPtr('pointerup', { button: 2, pointerId: 99 });
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.block.held, false, 'Releasing right-click must lower Shield Block');

  // Pressing `Q` when Super < 100 opens `MAGIC_RUNE_CANVAS` (and `Escape` cancels it non-punitively!)
  assert.ok(game.combatFSM.superMeter < 100);
  emitWinKey('keydown', 'KeyQ', 'q');
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.state, DUEL_STATES.MAGIC_RUNE_CANVAS, 'Mac Q key must open Magic Rune Canvas when Super < 100');
  emitWinKey('keydown', 'Escape', 'Escape');
  assert.notEqual(game.combatFSM.state, DUEL_STATES.MAGIC_RUNE_CANVAS, 'Escape inside Magic Rune Canvas must cancel cleanly');

  // 2) `spawnLootFountain(pos, kind)` fires on Exploration Chest, Gold/Potion Pickup, & Tide Door!
  const fountains = [];
  game.renderer.vfx.spawnLootFountain = (pos, kind) => {
    fountains.push({ pos: [...pos], kind });
  };
  await game.enterNode('NODE_02', { skipWalk: true });
  game.handleCollectWorldLoot('chest_01', 'chest');
  assert.equal(fountains.some((f) => f.kind === 'chest'), true, 'Opening chest must trigger spawnLootFountain(..., "chest")');
  const firstPickup = game.slot.currentRun.spawnedPickupsByNode.NODE_02?.[0];
  if (firstPickup) {
    game.handleCollectWorldLoot(firstPickup.anchorId, firstPickup.kind === 'potion' ? 'potion' : 'gold');
    assert.ok(fountains.length >= 2, 'Collecting world pickup must trigger spawnLootFountain');
  }
  game.destroy();

  // 3) Lamp Court Boss Signature Clip Priority Mapping (`Raidriar_Helio_Tempest`, `ZeroMech_Hydraulic_Slam`, `Archarin_Mirror_Fury`)
  const heavyFinisher = {
    attackCategory: 'WEAPON_HEAVY',
    trajectory: 'Up -> Down',
    windupDurationSec: 0.92,
    isFinalChainPip: true,
    triggersBlockBreakOnFinal: true,
  };
  assert.equal(
    resolveTitanSwingAnimAndSpeed(heavyFinisher, getTitanById('titan_07'), null).candidates[0],
    'Raidriar_Helio_Tempest'
  );
  assert.equal(
    resolveTitanSwingAnimAndSpeed(heavyFinisher, getTitanById('titan_28'), null).candidates[0],
    'ZeroMech_Hydraulic_Slam'
  );
  assert.equal(
    resolveTitanSwingAnimAndSpeed(heavyFinisher, getTitanById('titan_08'), null).candidates[0],
    'Archarin_Mirror_Fury'
  );
});

test('Cycle 05 spawnSpellCastEffect on MAGIC_CAST_SUCCESS & 3D Blade-to-Hurtbox Apex Frame Sync across all 8 Slash_*, Stab_Thrust, Super_Strike & Boss Signatures', async () => {
  const { InfinityBladeGame, resolveTitanSwingAnimAndSpeed } = await import('../public/js/main.js');
  const { STRIKE_CLIP_APEX_SPECS, resolveStrikeApexSpec } = await import('../public/js/combat/combat_fsm.js');
  const { getTitanById } = await import('../public/js/data/enemies_db.js');
  const { DIR, DIR_ANIM_CLIPS, DIR_VECTORS } = await import('../public/js/combat/gestures.js');

  // 1) Verify canonical forward-kinematics `STRIKE_CLIP_APEX_SPECS` covers all 8 directional `Slash_*` clips,
  //    3-tier `Combo_Finish_Huge/Mega/Ultra`, `Stab_Thrust`, `Super_Strike`, and all 3 Lamp Court Boss Signatures!
  const requiredClips = [
    ...DIR_ANIM_CLIPS,
    'Combo_Finish_Huge',
    'Combo_Finish_Mega',
    'Combo_Finish_Ultra',
    'Stab_Thrust',
    'Super_Strike',
    'Raidriar_Helio_Tempest',
    'ZeroMech_Hydraulic_Slam',
    'Archarin_Mirror_Fury',
  ];
  for (const clipName of requiredClips) {
    const spec = resolveStrikeApexSpec(clipName);
    assert.ok(STRIKE_CLIP_APEX_SPECS[clipName], `STRIKE_CLIP_APEX_SPECS must explicitly define ${clipName}`);
    assert.ok(
      spec.apexFrac > 0.14 && spec.apexFrac < 0.88,
      `${clipName} apexFrac (${spec.apexFrac}) must lie within active forward-extension arc (<0.90 one-shot threshold)`
    );
    assert.ok(
      spec.leadFrac >= 0 && spec.leadFrac < spec.apexFrac,
      `${clipName} leadFrac (${spec.leadFrac}) must precede apexFrac (${spec.apexFrac}) for Catmull-Rom ribbon sweep`
    );
  }

  // 2) Verify `resolveTitanSwingAnimAndSpeed` tempo-syncs full-duration Lamp Court Boss Signature clips
  //    (`Raidriar_Helio_Tempest` 1.68s @ 0.655, `ZeroMech_Hydraulic_Slam` 1.82s @ 0.605, `Archarin_Mirror_Fury` 1.62s @ 0.680)
  //    so `clipDurationSec * apexFrac` aligns 1:1 with `scaledWindupSec + 0.5 * activeWindowSec`!
  const bossMockInst = {
    animations: [
      { name: 'Raidriar_Helio_Tempest', duration: 1.68 },
      { name: 'ZeroMech_Hydraulic_Slam', duration: 1.82 },
      { name: 'Archarin_Mirror_Fury', duration: 1.62 },
    ],
  };
  for (const [titanId, expectedClip, expectedApexFrac] of [
    ['titan_07', 'Raidriar_Helio_Tempest', 0.655],
    ['titan_28', 'ZeroMech_Hydraulic_Slam', 0.605],
    ['titan_08', 'Archarin_Mirror_Fury', 0.680],
  ]) {
    const sw = {
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      scaledWindupSec: 0.90,
      activeWindowSec: 0.10,
      isFinalChainPip: true,
    };
    const res = resolveTitanSwingAnimAndSpeed(sw, getTitanById(titanId), bossMockInst);
    assert.equal(res.matchedClipName, expectedClip);
    assert.equal(res.apexFrac, expectedApexFrac);
    const clipApexReachedAtSec = (res.clipDurationSec * res.apexFrac) / res.speed;
    assert.ok(
      Math.abs(clipApexReachedAtSec - 0.95) < 1e-4,
      `${expectedClip} must reach 100% blade extension at active impact (0.95s), got ${clipApexReachedAtSec}s`
    );
  }

  // 3) Verify live `InfinityBladeGame` 3D Blade-to-Hurtbox Apex Frame Sync across:
  //    - All 8 player directional `Slash_*` clips,
  //    - `Combo_Finish_Huge` / `Combo_Finish_Mega` / `Combo_Finish_Ultra`,
  //    - `Stab_Thrust` weak-point pierce,
  //    - `Super_Strike` slow-mo cleave,
  //    AND verify `MAGIC_CAST_SUCCESS` wires `vfx.spawnSpellCastEffect(spellId, sirisCastOrigin, titanChestPos)`
  //    across offensive & self-ward/heal spells (plus clean fallback to `spawnElementalBurst`)!
  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat' });
  const fsm = game.combatFSM;
  fsm.titan.maxHP = 99999;
  fsm.titan.hp = 99999;

  // Test all 8 directional `Slash_*` clips inside `BREAK_STUN_WINDOW`
  for (let dir = 0; dir < 8; dir += 1) {
    fsm._enterBreakWindow('PARRY_BREAK', 3.0, 8);
    fsm.comboTracker.resetChain();
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;
    game.hitstopTimerSec = 0;
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir, vector: DIR_VECTORS[dir] });

    const expectedClip = DIR_ANIM_CLIPS[dir];
    const expectedApex = resolveStrikeApexSpec(expectedClip).apexFrac;
    const siris = game.sceneActors.siris;
    assert.equal(siris.activeAnim?.name?.replace('_Diag_', '_'), expectedClip.replace('_Diag_', '_'));
    assert.ok(
      Math.abs(siris.animTime - siris.activeAnim.duration * expectedApex) < 1e-4,
      `${expectedClip} must pose Renn directly at blade-extension apex (${expectedApex}) on impact`
    );
    assert.ok(game.renderer.camera.hitstopRemaining > 0, `${expectedClip} must arm camera visual hitstop at apex`);
    assert.ok(
      (game.renderer.vfx.trails.get('player_sword')?.samples?.length ?? 0) >= 4,
      `${expectedClip} must pre-seed >=4 Catmull-Rom 3D ribbon sweep samples leading into blade apex`
    );
    const titanBox = game._getActorHurtboxAABB(game.sceneActors.titan, game.combatTitanAnchor, 1.0);
    const cp = game._lastStrikeApexSync.contactPos;
    assert.ok(
      cp[0] >= titanBox.min[0] - 1e-4 && cp[0] <= titanBox.max[0] + 1e-4 &&
      cp[1] >= titanBox.min[1] - 1e-4 && cp[1] <= titanBox.max[1] + 1e-4 &&
      cp[2] >= titanBox.min[2] - 1e-4 && cp[2] <= titanBox.max[2] + 1e-4,
      `${expectedClip} apex contactPos must clamp cleanly onto Wrecker 3D hurtbox AABB`
    );
  }

  // Test `Combo_Finish_Ultra` (`L, R, U, D, L` 5-hit chain) apex frame sync!
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  fsm.comboTracker.resetChain();
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Combo_Finish_Ultra');
  assert.ok(
    Math.abs(
      game.sceneActors.siris.animTime -
        game.sceneActors.siris.activeAnim.duration * STRIKE_CLIP_APEX_SPECS.Combo_Finish_Ultra.apexFrac
    ) < 1e-4,
    'Combo_Finish_Ultra must freeze at 0.792 maximum cleave apex during hitstop'
  );

  // Test `Stab_Thrust` apex frame sync (`0.450`)!
  fsm.stabManager.spawnSequence([{ socket: 'chest' }], 1.0);
  fsm._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
  fsm.handleIntent({ type: 'STAB_KEY_TAP' });
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Stab_Thrust');
  assert.ok(
    Math.abs(
      game.sceneActors.siris.animTime -
        game.sceneActors.siris.activeAnim.duration * STRIKE_CLIP_APEX_SPECS.Stab_Thrust.apexFrac
    ) < 1e-4,
    'Stab_Thrust must pose Renn at 0.450 maximum fencing pierce extension on Stab!'
  );

  // Test `Super_Strike` apex frame sync (`0.167` / `0.850`)!
  fsm.superMeter = 100;
  fsm.handleIntent({ type: 'SUPER_TAP' });
  fsm.superPhase = 'SLOW_MO_SLASHES';
  fsm.stateTimerSec = 1.80;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Super_Strike');
  assert.ok(
    Math.abs(
      game.sceneActors.siris.animTime -
        game.sceneActors.siris.activeAnim.duration * STRIKE_CLIP_APEX_SPECS.Super_Strike.apexFrac
    ) < 1e-4,
    'Super_Strike must pose Renn at 0.167 primary cleave apex during Super flurry'
  );

  // 4) Test `MAGIC_CAST_SUCCESS` -> `vfx.spawnSpellCastEffect(spellId, sirisCastOrigin, titanChestPos)` + fallback!
  const spellVfxCalls = [];
  game.renderer.vfx.spawnSpellCastEffect = (spellId, casterPos, targetPos) => {
    spellVfxCalls.push({ spellId, casterPos: [...casterPos], targetPos: [...targetPos] });
  };
  for (const spId of ['fire', 'ice', 'shock', 'poison', 'light', 'dark', 'heal', 'shield']) {
    fsm._emit('MAGIC_CAST_SUCCESS', {
      spellId: spId,
      tier: 2,
      upfrontDamage: spId === 'heal' || spId === 'shield' ? 0 : 120,
      healedHP: spId === 'heal' ? 180 : 0,
    });
  }
  assert.equal(spellVfxCalls.length, 8, 'All 8 canonical spells must route MAGIC_CAST_SUCCESS to vfx.spawnSpellCastEffect');
  assert.deepEqual(
    spellVfxCalls.map((c) => c.spellId),
    ['fire', 'ice', 'shock', 'poison', 'light', 'dark', 'heal', 'shield']
  );
  assert.ok(
    spellVfxCalls[0].casterPos[2] > spellVfxCalls[0].targetPos[2],
    'sirisCastOrigin (+Z) and titanChestPos (-Z) must pass 3D world-space caster -> Wrecker chest coordinates'
  );

  // Fallback check when `spawnSpellCastEffect` is absent: falls back cleanly to `spawnElementalBurst`!
  let burstFallbackCalled = false;
  delete game.renderer.vfx.spawnSpellCastEffect;
  game.renderer.vfx.spawnElementalBurst = (pos, elem) => {
    if (elem === 'shock' && Array.isArray(pos)) burstFallbackCalled = true;
  };
  fsm._emit('MAGIC_CAST_SUCCESS', { spellId: 'shock', tier: 1, upfrontDamage: 95 });
  assert.equal(burstFallbackCalled, true, 'Must fall back cleanly to spawnElementalBurst when spawnSpellCastEffect is absent');

  game.destroy();
});

test('Cycle 06 Physical Shield Block-Skid Knockback (-0.14m/-0.28m + 0.68m Boot-Dust Ring) & Wrong-Angle Parry Sub-Alert Coaching', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');

  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat' });
  const fsm = game.combatFSM;
  fsm.player.maxShieldHP = 40;
  fsm.player.shieldHP = 40;
  fsm.player.maxHP = 5000;
  fsm.player.hp = 5000;

  const shockwaves = [];
  game.renderer.vfx.spawnGroundShockwave = (pos, opts = {}) => {
    shockwaves.push({ pos: [...pos], opts });
  };
  const hudCallouts = [];
  game.ui = {
    destroy() {},
    combatHUD: {
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts = {}) {
        hudCallouts.push({ text, tone, opts });
      },
      update() {},
    },
  };

  const baseAnchorZ = game.combatPlayerAnchor[2];

  // 1) Light Wrecker blow blocked -> `SHIELD_BLOCKED` (`-0.14m` backward skid + `radius: 0.68` boot-dust shockwave!)
  fsm.handleIntent({ type: 'BLOCK_START' });
  game.advanceTime(0.06); // Complete 2-frame shield raise
  fsm.startTitanChain([
    {
      moveName: 'Light Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.48,
      shieldDrainPoints: 1,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  game.advanceTime(0.65);
  assert.ok(game._lastShieldBlockSkid, 'Blocking an intact Wrecker strike must record _lastShieldBlockSkid');
  assert.equal(game._lastShieldBlockSkid.isHeavy, false);
  assert.equal(game._lastShieldBlockSkid.knockbackSkidM, -0.14);
  assert.equal(game.playerLungeSpring.target, -0.14, 'Light block must set playerLungeSpring target to -0.14m');
  assert.ok(
    game.sceneActors.siris.position[2] > baseAnchorZ + 0.05,
    `Light block skid must push Renn backward (+Z away from Wrecker), got ${game.sceneActors.siris.position[2]} vs ${baseAnchorZ}`
  );
  assert.equal(
    shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 0.68) < 1e-6),
    true,
    'Shield block must emit subtle 0.68m boot-dust shockwave at Renn feet'
  );

  // 2) Heavy Wrecker chop blocked -> `SHIELD_BLOCKED` (`-0.28m` heavy backward skid + `radius: 0.68` boot-dust shockwave!)
  shockwaves.length = 0;
  game.advanceTime(0.30); // Let previous skid settle
  fsm.handleIntent({ type: 'BLOCK_START' });
  game.advanceTime(0.06);
  fsm.startTitanChain([
    {
      moveName: 'Heavy Overhead Cleave',
      attackCategory: 'WEAPON_HEAVY',
      isChop: true,
      trajectory: 'Up -> Down',
      windupDurationSec: 0.85,
      shieldDrainPoints: 3,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  game.advanceTime(1.02);
  assert.equal(game._lastShieldBlockSkid.isHeavy, true);
  assert.equal(game._lastShieldBlockSkid.knockbackSkidM, -0.28);
  assert.equal(game.playerLungeSpring.target, -0.28, 'Heavy block must set playerLungeSpring target to -0.28m');
  assert.equal(
    shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 0.68) < 1e-6),
    true,
    'Heavy shield block must also emit 0.68m boot-dust shockwave at Renn feet'
  );

  // 3) Wrong-Angle Parry Swipe (`DIR.U` vertical swipe against `L -> R` horizontal parryable swing) ->
  //    emits `PARRY_MISSED_ANGLE` & routes `"WRONG PARRY ANGLE!"` to `.ib-combat-sub-alert` (`opts.subAlert === true`)!
  hudCallouts.length = 0;
  fsm.handleIntent({ type: 'BLOCK_END' });
  fsm.startTitanChain([
    {
      moveName: 'Horizontal Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.50,
      parryable: true,
    },
  ]);
  // Advance into late-windup parryable window (`remainingToImpact <= 0.38s`) and swipe vertically (`DIR.U`)!
  game.advanceTime(0.18);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  const subAlertHit = hudCallouts.find((c) => c.text === 'WRONG PARRY ANGLE!' && c.opts?.subAlert === true);
  assert.ok(subAlertHit, 'Wrong-angle swipe in parryable window must show "WRONG PARRY ANGLE!" in non-colliding sub-alert lane');
  assert.ok(
    game._lastParryMissedAngle?.windowPhase === 'LATE_WINDUP' ||
      game._lastParryMissedAngle?.windowPhase === 'ACTIVE_SWING'
  );

  // Also test `ACTIVE_SWING` wrong-angle parry explicitly!
  hudCallouts.length = 0;
  game.advanceTime(0.45);
  fsm.startTitanChain([
    {
      moveName: 'Horizontal Slash 2',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.50,
      parryable: true,
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.D, vector: DIR_VECTORS[DIR.D] });
  assert.equal(game._lastParryMissedAngle?.windowPhase, 'ACTIVE_SWING');
  assert.equal(
    hudCallouts.some((c) => c.text === 'WRONG PARRY ANGLE!' && c.opts?.subAlert === true),
    true,
    'Wrong-angle swipe during TITAN_ACTIVE_SWING must also show "WRONG PARRY ANGLE!" sub-alert'
  );

  // Verify unparryable `SHIELD_BASH` does NOT falsely emit `WRONG PARRY ANGLE!`
  hudCallouts.length = 0;
  game.advanceTime(0.45);
  fsm.startTitanChain([
    {
      moveName: 'Shield Bash',
      attackCategory: 'SHIELD_BASH',
      trajectory: 'Center',
      windupDurationSec: 0.68,
      parryable: false,
    },
  ]);
  game.advanceTime(0.50);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(
    hudCallouts.some((c) => c.text === 'WRONG PARRY ANGLE!'),
    false,
    'Unparryable Shield Bash must NOT emit WRONG PARRY ANGLE! coaching alert'
  );

  game.destroy();
});

test('Cycle 07 Musical 5-Hit Combo Crescendo Tempo/Pitch & Dramatic Giant Weapon-Disarm Spectacle (2.1m Shockwave + Sparks + Sub-Alert)', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { computeComboCrescendoProfile, COMBO_CRESCENDO_SPEED_STEPS } = await import('../public/js/combat/combat_fsm.js');
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');

  // 1) Pure mathematical check of `computeComboCrescendoProfile`:
  //    Hits 1..4 in a 5-hit ULTRA chain step `1.00x -> 1.05x -> 1.10x -> 1.16x` and `+4%` pitch per hit (`1.00..1.16`)!
  assert.deepEqual(COMBO_CRESCENDO_SPEED_STEPS, [1.00, 1.05, 1.10, 1.16]);
  const c1 = computeComboCrescendoProfile({ hitNumber: 1, isFinisher: false });
  const c2 = computeComboCrescendoProfile({ hitNumber: 2, isFinisher: false });
  const c3 = computeComboCrescendoProfile({ hitNumber: 3, isFinisher: false });
  const c4 = computeComboCrescendoProfile({ hitNumber: 4, isFinisher: false });
  const c5 = computeComboCrescendoProfile({ hitNumber: 5, isFinisher: true, tier: 'ULTRA' });
  assert.equal(c1.animSpeedMult, 1.00);
  assert.equal(c2.animSpeedMult, 1.05);
  assert.equal(c3.animSpeedMult, 1.10);
  assert.equal(c4.animSpeedMult, 1.16);
  assert.equal(c5.animSpeedMult, 1.00);
  assert.deepEqual([c1.pitchMult, c2.pitchMult, c3.pitchMult, c4.pitchMult, c5.pitchMult], [1.00, 1.04, 1.08, 1.12, 1.16]);

  // 2) Live `InfinityBladeGame` 5-hit ULTRA chain (`L, R, U, D, L`) + Giant 1st & 2nd Weapon Disarm (`titan_24` Pillar -> Bare-Handed)!
  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat' });
  const fsm = game.combatFSM;
  fsm.titan.maxHP = 99999;
  fsm.titan.hp = 99999;

  const SWING_CUES = new Set(['slash_whoosh', 'wpn_swing_light', 'wpn_swing_heavy', 'infinity_blade_swing']);
  const whooshPitches = [];
  const origPlaySfx = game.audio.playSFX.bind(game.audio);
  game.audio.playSFX = (id, opts = {}) => {
    if (SWING_CUES.has(id) && typeof opts.pitchScale === 'number') {
      whooshPitches.push(opts.pitchScale);
    }
    return origPlaySfx(id, opts);
  };

  const recordedSpeeds = [];
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  fsm.comboTracker.resetChain();
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
    recordedSpeeds.push(game._lastComboCrescendo.effectiveClipSpeed);
  }
  assert.ok(
    recordedSpeeds[0] < recordedSpeeds[1] &&
      recordedSpeeds[1] < recordedSpeeds[2] &&
      recordedSpeeds[2] < recordedSpeeds[3],
    `Consecutive hits 1..4 must accelerate clip speed monotonically: ${recordedSpeeds.slice(0, 4).join(' -> ')}`
  );
  assert.equal(whooshPitches.length, 5);
  for (let i = 1; i < 5; i += 1) {
    assert.ok(
      whooshPitches[i] > whooshPitches[i - 1],
      `slash_whoosh pitchScale must climb +4% per hit in 5-hit chain: ${whooshPitches.join(' -> ')}`
    );
  }
  assert.equal(fsm.worldTimeScale, 0.20, '5th ULTRA finisher must drop into weighty 0.20x slow-mo slam');

  // 3) Giant 1st & 2nd Weapon Disarm Spectacle (`titan_24` Moss Golem -> Stage 1 Uprooted Pillar -> Stage 2 Bare-Handed)!
  fsm.titan.id = 'titan_24';
  fsm.titan.rig = 'RIG_D_GIANT';
  fsm.titan.undisarmable = false;
  fsm.titan.disarmStage = 0;

  const shockwaves = [];
  let sparksTriggered = 0;
  let shatterTriggered = 0;
  let cameraPunches = 0;
  const subAlerts = [];
  game.renderer.vfx.spawnGroundShockwave = (pos, opts = {}) => shockwaves.push({ pos: [...pos], opts });
  game.renderer.vfx.spawnParrySparks = () => { sparksTriggered += 1; };
  game.renderer.vfx.spawnShieldShatter = () => { shatterTriggered += 1; };
  game.renderer.camera.triggerImpactPunch = () => { cameraPunches += 1; };
  game.ui = {
    destroy() {},
    combatHUD: {
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts = {}) {
        if (opts?.subAlert) subAlerts.push({ text, tone });
      },
      update() {},
    },
  };

  // Trigger Stage 1 Disarm (`0 -> 1`: Uprooted Pillar!)
  fsm._enterBreakWindow('PARRY_BREAK', 2.95, 7);
  assert.equal(fsm.titan.disarmStage, 1);
  assert.equal(shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 2.1) < 1e-6), true, 'Stage 1 Giant disarm must emit 2.1m seismic shockwave');
  assert.ok(sparksTriggered >= 1 && shatterTriggered >= 1, 'Giant disarm must emit steel/splinter spark & shatter burst');
  assert.ok(cameraPunches >= 1, 'Giant disarm must trigger camera impact punch');
  assert.ok(
    subAlerts.some((a) => a.text.includes('WEAPON DISARMED!') && a.text.includes('UPROOTED PILLAR!')),
    `Stage 1 titan_24 disarm must emit UPROOTED PILLAR! sub-alert, got: ${JSON.stringify(subAlerts)}`
  );

  // Trigger Stage 2 Disarm (`1 -> 2`: Bare-Handed Rage!)
  shockwaves.length = 0;
  subAlerts.length = 0;
  fsm._enterBreakWindow('PARRY_BREAK', 2.95, 7);
  assert.equal(fsm.titan.disarmStage, 2);
  assert.equal(shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 2.1) < 1e-6), true, 'Stage 2 Giant disarm must emit 2.1m seismic shockwave');
  assert.ok(
    subAlerts.some((a) => a.text.includes('WEAPON DISARMED!') && a.text.includes('BARE-HANDED RAGE!')),
    `Stage 2 disarm must emit BARE-HANDED RAGE! sub-alert, got: ${JSON.stringify(subAlerts)}`
  );

  game.destroy();
});

test('Cycle 08 6-Titan Playable 1v1 PvP Roster (`MP_PLAYABLE_TITANS`) & Escalating T1/T2/T3 Fury Tier Specials (`[data-titan-special]` + `Space`)', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { MP_PLAYABLE_TITANS, MultiplayerArenaMatch } = await import('../public/js/game/bloodlines.js');
  const { createFreshSaveSlot } = await import('../public/js/game/save_system.js');

  // 1) Verify `MP_PLAYABLE_TITANS` has all 6 iconic Wreckers with `titan_01` (*Shingle-Picker*) first (`unlockGold: 0`)!
  assert.deepEqual(
    MP_PLAYABLE_TITANS.map((t) => t.titanId),
    ['titan_01', 'titan_09', 'titan_11', 'titan_14', 'titan_17', 'titan_26']
  );
  assert.equal(MP_PLAYABLE_TITANS[0].unlockGold, 0);

  const slot = createFreshSaveSlot(0);
  const mp = new MultiplayerArenaMatch(slot, { playerRole: 'titan' });
  mp.titanGold = 20000;
  for (const t of MP_PLAYABLE_TITANS) {
    const res = mp.selectPlayableTitan(t.titanId);
    assert.equal(res.unlocked, true, `Must unlock & select ${t.titanId} (${t.name})`);
    assert.equal(mp.getActivePlayableTitanSpec().titanId, t.titanId);
  }

  // 2) Verify spawning all 6 playable Wreckers in `InfinityBladeGame` (`ARENA_PVP`) attaches authentic `.glb` gear
  //    and exercises escalating `T1` (Unblockable Bash + Amber Shockwave), `T2` (`1.30x` Blazing Flurry),
  //    and `T3` (`2.2m` Crimson Cataclysm Slam + Heavy Camera Punch) via both `Space` key and `[data-titan-special]`!
  const winListeners = new Map();
  const mockCanvas = {
    clientWidth: 960,
    clientHeight: 540,
    width: 960,
    height: 540,
    ownerDocument: {
      defaultView: {
        addEventListener(t, fn) {
          if (!winListeners.has(t)) winListeners.set(t, new Set());
          winListeners.get(t).add(fn);
        },
        removeEventListener(t, fn) {
          winListeners.get(t)?.delete(fn);
        },
      },
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
    getContext: () => null,
    addEventListener() {},
    removeEventListener() {},
  };

  const game = new InfinityBladeGame({ canvas: mockCanvas, rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=pvp' });
  game.mpMatch.titanGold = 20000;

  for (const t of MP_PLAYABLE_TITANS) {
    game.mpMatch.selectPlayableTitan(t.titanId);
    await game._launchMultiplayerRound();
    assert.equal(game.combatFSM.titan.id, t.titanId);
    assert.equal(game.arenaTitanCtrl.maxPips, t.maxChainDots);
    assert.equal(game.sceneActors.titan.attachments.has('weapon'), true, `${t.titanId} must attach canonical weapon`);
  }

  const shockwaves = [];
  const punches = [];
  game.renderer.vfx.spawnGroundShockwave = (pos, opts = {}) => shockwaves.push({ pos: [...pos], opts });
  game.renderer.camera.triggerImpactPunch = (opts = {}) => punches.push(opts);

  // T1 Special via `triggerPlayableTitanFurySpecial` (`[data-titan-special]` / UI action): Unblockable Bash + 1.65m Amber Shockwave
  game.arenaTitanCtrl.furyPoints = 3;
  game.arenaTitanCtrl.furyTier = 1;
  const t1 = game.triggerPlayableTitanFurySpecial({ source: 'DOM_SPECIAL_BTN' });
  assert.equal(t1.tier, 1);
  assert.equal(t1.specialName, 'Unblockable Guard-Crush Bash');
  assert.equal(game.combatFSM.currentSwing.blockBehavior, 'GUARD_CRUSH_UNBLOCKABLE');
  assert.equal(shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 1.65) < 1e-6), true);

  // T2 Special: Blazing Fury Flurry (`1.30x` speed)
  shockwaves.length = 0;
  game.arenaTitanCtrl.furyPoints = 6;
  game.arenaTitanCtrl.furyTier = 2;
  const t2 = game.triggerPlayableTitanFurySpecial({ source: 'TITAN_SPECIAL' });
  assert.equal(t2.tier, 2);
  assert.equal(t2.speedMultiplier, 1.30);
  assert.equal(t2.swingCount, 3);
  assert.ok(game.sceneActors.titan.animSpeed >= 1.30, 'T2 Blazing Fury Flurry must accelerate Wrecker animSpeed to >=1.30x');

  // T3 Special via Mac `Space` key: Spring Tide Cataclysm Slam (`2.2m` Crimson Shockwave + `1.18` Heavy Camera Punch)!
  shockwaves.length = 0;
  punches.length = 0;
  game.arenaTitanCtrl.furyPoints = 9;
  game.arenaTitanCtrl.furyTier = 3;
  for (const fn of winListeners.get('keydown') || []) {
    fn({ code: 'Space', key: ' ', repeat: false, target: { tagName: 'BODY' }, preventDefault() {} });
  }
  assert.equal(game._lastTitanFurySpecial?.tier, 3);
  assert.equal(game._lastTitanFurySpecial?.specialName, 'Spring Tide Cataclysm Slam');
  assert.equal(shockwaves.some((s) => Math.abs((s.opts.radius ?? 0) - 2.2) < 1e-6), true, 'T3 Cataclysm Slam must emit 2.2m crimson shockwave');
  assert.ok(punches.some((p) => p.strength >= 1.15), 'T3 Cataclysm Slam must trigger heavy camera punch');

  game.destroy();
});

test('Cycle 09 Directional Hit-React Routing (`Hit_React_Left`/`Right`/`Heavy`), Physical `SWORD_CLASH_QTE` Tug-of-War (±0.18m + 14Hz + Sparks) & `setShieldDamageRatio`', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { ANIMATION_MANIFEST, resolveDirectionalHitReactCandidates } = await import(
    '../public/js/game/animation_manifest.js'
  );
  const { CombatFSM: ReExportedFSM } = await import('../public/js/game/combat_state_machine.js');
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');

  assert.equal(ReExportedFSM, CombatFSM, 'combat_state_machine.js must re-export canonical CombatFSM');
  assert.ok(ANIMATION_MANIFEST.Hit_React_Left && ANIMATION_MANIFEST.Hit_React_Right && ANIMATION_MANIFEST.Clash_Strain_Loop);
  assert.equal(resolveDirectionalHitReactCandidates({ slashDirX: -1, slashDirY: 0, isHeavy: false })[0], 'Hit_React_Left');
  assert.equal(resolveDirectionalHitReactCandidates({ slashDirX: 1, slashDirY: 0, isHeavy: false })[0], 'Hit_React_Right');
  assert.equal(resolveDirectionalHitReactCandidates({ slashDirX: 0, slashDirY: -1, isHeavy: false })[0], 'Hit_React_Heavy');
  assert.equal(resolveDirectionalHitReactCandidates({ slashDirX: 0.7, slashDirY: 0.7, isHeavy: true })[0], 'Hit_React_Heavy');

  const game = new InfinityBladeGame({ rng: () => 0.1 });
  await game.boot({ searchParams: '?autostart=combat' });
  const fsm = game.combatFSM;
  fsm.titan.maxHP = 99999;
  fsm.titan.hp = 99999;
  fsm.player.maxHP = 99999;
  fsm.player.hp = 99999;

  // 1) Directional Hit-React Routing on Wrecker (`DIR.L -> Hit_React_Left`, `DIR.R -> Hit_React_Right`, `DIR.D -> Hit_React_Heavy`)
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  fsm.comboTracker.resetChain();
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Hit_React_Left');

  fsm.slashBuffer.reset();
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Hit_React_Right');

  fsm.comboTracker.resetChain();
  fsm.slashBuffer.reset();
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.D, vector: DIR_VECTORS[DIR.D] });
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Hit_React_Heavy');

  // Directional Hit-React Routing on Renn (`R -> L` -> `Hit_React_Left`, `L -> R` -> `Hit_React_Right`, Heavy -> `Hit_React_Heavy`)
  fsm._enterNeutralStandoff(0.1);
  fsm.startTitanChain([{ moveName: 'Right-to-Left Cut', attackCategory: 'WEAPON_LIGHT', trajectory: 'R -> L', windupDurationSec: 0.48 }]);
  game.advanceTime(0.65);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Hit_React_Left');

  fsm._enterNeutralStandoff(0.1);
  fsm.startTitanChain([{ moveName: 'Left-to-Right Cut', attackCategory: 'WEAPON_LIGHT', trajectory: 'L -> R', windupDurationSec: 0.48 }]);
  game.advanceTime(0.65);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Hit_React_Right');

  fsm._enterNeutralStandoff(0.1);
  fsm.startTitanChain([{ moveName: 'Overhead Crush', attackCategory: 'WEAPON_HEAVY', isChop: true, trajectory: 'Up -> Down', windupDurationSec: 0.82 }]);
  game.advanceTime(1.00);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Hit_React_Heavy');

  // 2) Live Progressive Shield Battle-Damage Hook (`renderer.setShieldDamageRatio('siris', ratio)`)
  const shieldRatios = [];
  game.renderer.setShieldDamageRatio = (actorId, ratio) => {
    if (actorId === 'siris') shieldRatios.push(ratio);
  };
  fsm.player.maxShieldHP = 10;
  fsm.player.shieldHP = 4; // 0.40 (< 0.50 stress fracture threshold!)
  fsm.player.shieldBroken = false;
  game.stepFrame(FIXED_DT);
  assert.ok(Math.abs(shieldRatios.at(-1) - 0.40) < 1e-6, 'setShieldDamageRatio must track live 0.40 ratio');
  fsm.player.shieldHP = 2; // 0.20 (< 0.25 critical warning threshold!)
  game.stepFrame(FIXED_DT);
  assert.ok(Math.abs(shieldRatios.at(-1) - 0.20) < 1e-6, 'setShieldDamageRatio must track live 0.20 critical ratio');
  fsm.player.shieldHP = 0;
  fsm.player.shieldBroken = true;
  game.stepFrame(FIXED_DT);
  assert.equal(shieldRatios.at(-1), 0.0, 'setShieldDamageRatio must drop to 0.0 on Shield Break');

  // 3) Physical `SWORD_CLASH_QTE` Tug-of-War (`clashBalance` 0..1, ±0.18m Z shift, 14Hz tremor, `spawnClashGrindSparks` & `<= 5.2 taps/sec` win)!
  const grindCalls = [];
  game.renderer.vfx.spawnClashGrindSparks = (mid, bal, dt) => {
    grindCalls.push({ mid: [...mid], bal, dt });
  };
  fsm.clashCooldownSec = 0;
  fsm.startTitanChain([
    {
      moveName: 'Heavy Clash Trigger',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.82,
      parryable: true,
      clashChanceOnParry: 1.0,
    },
  ]);
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(fsm.state, DUEL_STATES.SWORD_CLASH_QTE);
  assert.equal(fsm.getSnapshot().clashBalance, 0.50);
  assert.equal(game.sceneActors.siris.activeAnim?.name, 'Clash_Strain_Loop');
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Clash_Strain_Loop');

  // Step a few frames at neutral 0.50, then tap at human 4.0 taps/sec (`250ms` interval <= 5.2 taps/sec) to drive Renn forward!
  game.advanceTime(0.10);
  const zAtNeutral = game.sceneActors.siris.position[2];
  assert.ok(grindCalls.length >= 4, 'SWORD_CLASH_QTE must continuously emit spawnClashGrindSparks at blade crosspoint');

  // Drive balance up toward 0.85+ (`playerForward` is `-Z`, so advancing Renn toward Wrecker decreases `siris.position[2]`!)
  fsm.handleIntent({ type: 'CLASH_TAP' });
  fsm.handleIntent({ type: 'CLASH_TAP' });
  fsm.handleIntent({ type: 'CLASH_TAP' });
  assert.ok(fsm.clashBalance > 0.80);
  game.advanceTime(0.18);
  assert.ok(
    game.sceneActors.siris.position[2] < zAtNeutral - 0.06,
    `Winning Clash Tug-of-War must physically drive Renn forward toward Titan (-Z): ${game.sceneActors.siris.position[2]} vs ${zAtNeutral}`
  );
  assert.ok(
    Math.abs(game._lastClashTugTelemetry?.clashTugShiftM ?? 0) <= 0.1801,
    'Clash Tug-of-War shift must be bounded within ±0.18m'
  );

  // Finish winning the Clash at human 250ms cadence (`4.0 taps/sec <= 5.2 taps/sec`)!
  let elapsed = 0;
  while (fsm.state === DUEL_STATES.SWORD_CLASH_QTE && elapsed < 3.5) {
    fsm.handleIntent({ type: 'CLASH_TAP' });
    game.advanceTime(0.25); // 4.0 taps/sec human cadence!
    elapsed += 0.25;
  }
  assert.ok(
    fsm.state === DUEL_STATES.STAB_OPPORTUNITY || fsm.state === DUEL_STATES.BREAK_STUN_WINDOW,
    `Human 4.0 taps/sec cadence must win SWORD_CLASH_QTE cleanly (ended in ${fsm.state})`
  );

  game.destroy();
});

test('Cycle 10 Ebb Atmospheres (`setBloodlineAtmosphere`), Material-Aware Shield Foley (`classifyShieldMaterial` -> `WOOD`/`BONE`/`STEEL`/`ENERGY`) & `0.52s` Exploration Rail Footsteps', async () => {
  const { InfinityBladeGame, classifyShieldMaterial, resolveExplorationSurfaceType } = await import(
    '../public/js/main.js'
  );
  const { ITEMS_BY_ID } = await import('../public/js/data/items_db.js');
  const { grantFreeItemDrop, equipItem } = await import('../public/js/game/progression_xp.js');

  // 1) `classifyShieldMaterial` across all 4 canonical Ebbsworn shield material families (`WOOD` / `BONE` / `STEEL` / `ENERGY`)
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_01), 'WOOD');   // Hatch Cover
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_05), 'BONE');   // Osseous
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_25), 'BONE');   // Leviathan Scale
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_02), 'STEEL');  // Iron Guard
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_14), 'STEEL');  // Bulkhead
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_28), 'ENERGY'); // Tempest
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_29), 'ENERGY'); // Drowned Porthole
  assert.equal(classifyShieldMaterial(ITEMS_BY_ID.shd_24), 'ENERGY'); // Basalt Hex

  // Surface classifier (`WOOD` on NODE_02 Drawbridge, `DUNGEON` in ZONE_D*, `STONE` elsewhere)
  assert.equal(resolveExplorationSurfaceType('NODE_02'), 'WOOD');
  assert.equal(resolveExplorationSurfaceType('NODE_14A'), 'DUNGEON');
  assert.equal(resolveExplorationSurfaceType('NODE_01'), 'STONE');
  assert.equal(resolveExplorationSurfaceType('NODE_11'), 'STONE');

  // 2) Live `renderer.setBloodlineAtmosphere(bloodline, zone)` across Prologue (`0`), `BL 1`, `BL 2`, and `BL -1`!
  const game = new InfinityBladeGame({ rng: () => 0.5 });
  const atmoCalls = [];
  game.renderer.setBloodlineAtmosphere = (bl, zone) => {
    atmoCalls.push({ bloodline: bl, zone });
  };
  const footsteps = [];
  game.audio.playExplorationFootstep = (surfaceType, stepIdx) => {
    footsteps.push({ surfaceType, stepIdx });
  };
  const shieldFoleyCalls = [];
  game.audio.playMaterialShieldBlock = (matClass, isHeavy) => {
    shieldFoleyCalls.push({ matClass, isHeavy });
  };

  await game.boot({ searchParams: '?autostart=prologue' });
  assert.equal(atmoCalls.at(-1)?.bloodline, 0, 'Prologue NODE_00 must request Ebb 0 atmosphere');
  assert.equal(atmoCalls.at(-1)?.zone, 'ZONE_C_THRONE_PEAK');

  game.slot.prologueCompleted = true;
  game.slot.bloodline = 1;
  await game.enterNode('NODE_01', { skipWalk: false });
  assert.deepEqual(atmoCalls.at(-1), { bloodline: 1, zone: 'ZONE_A_EXTERIOR' });

  // 3) Advance `2.15s` along `NODE_01` (`STONE`), `NODE_02` (`WOOD`), and `NODE_13` (`DUNGEON`) Exploration rails ->
  //    verify rhythmic `0.52s` footstep cadence (`floor(2.15 / 0.52) === 4` steps: `0, 1, 2, 3`)!
  footsteps.length = 0;
  game.advanceTime(2.15);
  assert.equal(footsteps.length, 4, `Expected 4 footsteps at ~0.52s cadence over 2.15s, got ${footsteps.length}`);
  assert.deepEqual(
    footsteps.map((f) => `${f.surfaceType}:${f.stepIdx}`),
    ['STONE:0', 'STONE:1', 'STONE:2', 'STONE:3']
  );

  footsteps.length = 0;
  game.slot.bloodline = 2;
  await game.enterNode('NODE_02', { skipWalk: false });
  assert.deepEqual(atmoCalls.at(-1), { bloodline: 2, zone: 'ZONE_A_EXTERIOR' });
  game.advanceTime(1.10);
  assert.equal(footsteps[0]?.surfaceType, 'WOOD', 'NODE_02 Drawbridge must play WOOD footsteps');
  assert.equal(footsteps.length, 2);

  footsteps.length = 0;
  game.slot.bloodline = -3; // Spring Tide Blood-Eclipse!
  await game.enterNode('NODE_13', { skipWalk: false });
  assert.deepEqual(atmoCalls.at(-1), { bloodline: -3, zone: 'ZONE_D_DUNGEON_SCIFI' });
  game.advanceTime(1.10);
  assert.equal(footsteps[0]?.surfaceType, 'DUNGEON', 'ZONE_D Throat must play DUNGEON footsteps');

  // 4) Verify `SHIELD_BLOCKED` routes equipped shields (`shd_01` WOOD -> `shd_25` BONE -> `shd_28` ENERGY -> `shd_14` STEEL)
  //    directly to `audio.playMaterialShieldBlock(matClass, isHeavy)`!
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.combatFSM.player.maxShieldHP = 80;
  game.combatFSM.player.shieldHP = 80;

  for (const [shdId, expectedClass, isHeavy] of [
    ['shd_01', 'WOOD', false],
    ['shd_25', 'BONE', true],
    ['shd_28', 'ENERGY', false],
    ['shd_14', 'STEEL', true],
  ]) {
    grantFreeItemDrop(game.slot, shdId);
    equipItem(game.slot, shdId);
    shieldFoleyCalls.length = 0;
    game.combatFSM.handleIntent({ type: 'BLOCK_START' });
    game.advanceTime(0.06);
    game.combatFSM.startTitanChain([
      {
        moveName: isHeavy ? 'Heavy Test Blow' : 'Light Test Blow',
        attackCategory: isHeavy ? 'WEAPON_HEAVY' : 'WEAPON_LIGHT',
        isChop: isHeavy,
        trajectory: 'Up -> Down',
        windupDurationSec: isHeavy ? 0.82 : 0.48,
        shieldDrainPoints: isHeavy ? 3 : 1,
        blockBehavior: 'BLOCKABLE',
      },
    ]);
    game.advanceTime(isHeavy ? 1.00 : 0.65);
    assert.deepEqual(
      shieldFoleyCalls.at(-1),
      { matClass: expectedClass, isHeavy },
      `${shdId} block must invoke playMaterialShieldBlock("${expectedClass}", ${isHeavy})`
    );
  }

  game.destroy();
});

test('Cycle 11a Bespoke Boss Entrance Routing (5 Bosses + Intro_Taunt Fallback) & Exhaustive 28 Wreckers × BL 1/10/50 + Survivor Wave 25 Human-Windup Floor Gate', async () => {
  const {
    InfinityBladeGame,
    BOSS_INTRO_TAUNT_BY_TITAN_ID,
    resolveBossIntroTauntCandidates,
    HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
    classifyTitanStrikeFloorTier,
  } = await import('../public/js/main.js');
  const { ATTACK_CHAINS } = await import('../public/js/combat/enemy_ai.js');
  const { TITANS_DB, computeEnemyStats } = await import('../public/js/data/enemies_db.js');

  // 1) Canonical 5 Bespoke Boss Entrance Routings + Graceful `Intro_Taunt` Fallback
  const expectedBossIntros = [
    ['titan_07', 'Intro_Taunt_Raidriar', 'NODE_11'],
    ['titan_28', 'Intro_Taunt_ZeroMech', 'NODE_18'],
    ['titan_25', 'Intro_Taunt_Gortoel', 'NODE_16'],
    ['titan_21', 'Intro_Taunt_Kuero', 'NODE_15'],
    ['titan_18', 'Intro_Taunt_Ealoseum', 'NODE_17'],
  ];
  assert.equal(Object.keys(BOSS_INTRO_TAUNT_BY_TITAN_ID).length, 5);
  assert.deepEqual(resolveBossIntroTauntCandidates('titan_09'), ['Intro_Taunt', 'Idle_Combat']);

  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat' });
  game.slot.obeliskUnlocked = true;
  game.slot.soulCellsCleared = { kuero: false, gortoel: false, ealoseum: false };

  for (const [titanId, expectedClip, nodeId] of expectedBossIntros) {
    assert.deepEqual(resolveBossIntroTauntCandidates(titanId), [
      expectedClip,
      'Intro_Taunt',
      'Idle_Combat',
    ]);
    await game.enterNode(nodeId, { autoEngage: true, skipIntro: true });
    assert.equal(game.combatFSM.titan.id, titanId);
    assert.equal(
      game.sceneActors.titan.activeAnim?.name,
      expectedClip,
      `Boss ${titanId} in ${nodeId} must play bespoke entrance clip ${expectedClip} on duel start`
    );
    assert.equal(game._lastBossIntroTaunt?.playedClip, expectedClip);
  }

  // Verify graceful fallback to `Intro_Taunt` when a boss GLB lacks the bespoke `Intro_Taunt_<Boss>` clip!
  game.slot.currentRun.clearedEncounterNodes = [];
  await game.enterNode('NODE_11', { autoEngage: false, skipWalk: true });
  game.sceneActors.titan.animMap?.delete('Intro_Taunt_Raidriar');
  if (game.currentEncounterSpec) game.currentEncounterSpec._cutscenePlayed = true;
  await game.engageCurrentEncounter({ skipIntro: false });
  assert.equal(
    game.sceneActors.titan.activeAnim?.name,
    'Intro_Taunt',
    'Missing bespoke boss intro clip must fall back cleanly to Intro_Taunt'
  );
  game.destroy();

  // 2) Exhaustive `28 Wreckers × BL 1 / BL 10 / BL 50 / BL -10` + `Survivor Wave 25` + `ArenaTitanController`
  //    Human-Playable Windup Floor Cap (`>= 420ms` light, `>= 520ms` shield-break kick, `>= 620ms` unblockable heavy)!
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC, 0.42);
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC, 0.52);
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC, 0.62);

  let checkedStrikeCount = 0;
  for (const titan of TITANS_DB) {
    for (const [bl, survWave, ngPlus] of [
      [1, 0, 0],
      [10, 0, 1],
      [50, 0, 3],
      [-10, 0, 0],
      [12, 25, 2],
    ]) {
      const stats = computeEnemyStats(titan, {
        bloodline: bl,
        godKingKills: bl >= 50 ? 10 : Math.max(0, Math.floor(Math.abs(bl) / 3)),
        ngPlusCycle: ngPlus,
        seed: 77,
      });
      for (const chain of Object.values(ATTACK_CHAINS)) {
        const fsm = new CombatFSM({
          mode: survWave > 0 ? 'SURVIVAL' : 'CAMPAIGN',
          bloodlineIndex: bl,
          survivorWave: survWave,
          playerSpec: { maxHP: 2000, totalAttackStat: 80, totalShieldStat: 30 },
          titanSpec: {
            id: titan.id,
            name: titan.name,
            rig: titan.rigClass,
            level: stats.level,
            maxHP: stats.maxHp,
            slashDamage: stats.slashDmg,
            speedScalar: stats.speedScalar,
            isRaidriar: titan.id === 'titan_07',
            parriesRequiredToBreak: stats.parriesRequired,
          },
        });
        fsm.engageCombat(true);
        // Stress worst-case speed stacking: <35% HP Enrage + the Keeper Phase 2!
        fsm.titan.hp = Math.max(1, Math.floor(fsm.titan.maxHP * 0.25));
        if (titan.id === 'titan_07') fsm.titan.raidriarPhase2 = true;

        fsm.startTitanChain(chain);
        while (fsm.state === DUEL_STATES.TITAN_STEPBACK) {
          fsm.step(FIXED_DT);
        }

        for (let i = 0; i < chain.strikes.length; i += 1) {
          const sw = fsm.currentSwing;
          assert.ok(sw, `Missing strike ${i} in ${chain.id} for ${titan.id} at BL=${bl} Wave=${survWave}`);
          assert.ok(Number.isFinite(sw.scaledWindupSec), 'scaledWindupSec must be finite');
          const tier = classifyTitanStrikeFloorTier(sw);
          const reqFloor =
            tier === 'UNBLOCKABLE_HEAVY'
              ? 0.62
              : tier === 'SHIELD_BREAK_KICK'
                ? 0.52
                : 0.42;
          assert.ok(
            sw.scaledWindupSec + 1e-9 >= reqFloor,
            `${titan.id} (BL=${bl}, Wave=${survWave}) ${chain.id}[${i}] (${sw.name}, tier=${tier}) windup=${sw.scaledWindupSec.toFixed(4)}s < ${reqFloor}s!`
          );
          checkedStrikeCount += 1;
          fsm._advanceChainOrNeutral();
        }
      }
    }
  }
  assert.ok(checkedStrikeCount >= 28 * 5 * 16 * 3, `Audited ${checkedStrikeCount} high-BL/Wave Wrecker strikes`);

  // Also verify ArenaPvP Play-as-Titan Tiers 1..6 at fastest slider (`0.0`), heavy (`1.0`), & Fury Tiers 1..3!
  for (let tierNum = 1; tierNum <= 6; tierNum += 1) {
    const pvpCtrl = new ArenaTitanController(tierNum, () => 0.5);
    for (const sliderVal of [0.0, 0.35, 0.70, 1.0]) {
      pvpCtrl.resetRound();
      pvpCtrl.setSlider(sliderVal);
      while (pvpCtrl.remainingPips > 0) {
        const sw = pvpCtrl.commandSwipeAttack(DIR.L);
        const tier = classifyTitanStrikeFloorTier(sw);
        const minReq = tier === 'UNBLOCKABLE_HEAVY' ? 0.62 : 0.42;
        assert.ok(
          sw.windupDurationSec + 1e-9 >= minReq,
          `Arena Tier ${tierNum} slider=${sliderVal} windup=${sw.windupDurationSec.toFixed(4)}s < ${minReq}s`
        );
      }
    }
    for (const furyPts of [3, 6, 9]) {
      pvpCtrl.resetRound();
      pvpCtrl.furyPoints = furyPts;
      pvpCtrl.furyTier = Math.floor(furyPts / 3);
      const furySwings = pvpCtrl.activateFuryChain();
      for (const fsw of furySwings) {
        const tier = classifyTitanStrikeFloorTier(fsw);
        const minReq = tier === 'UNBLOCKABLE_HEAVY' ? 0.62 : 0.52;
        assert.ok(
          fsw.windupDurationSec + 1e-9 >= minReq,
          `Arena Tier ${tierNum} Fury swing (${fsw.moveName}) windup=${fsw.windupDurationSec.toFixed(4)}s < ${minReq}s`
        );
      }
    }
  }
});

test('Cycle 11b 300-Step Deterministic Chaos/Monkey Input Fuzz Across Mid-Frame Combat State Transitions (0 NaN, 0 Deadlocks)', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const validStates = new Set(Object.values(DUEL_STATES));

  // Deterministic LCG PRNG (`0` external randomness)
  let seed = 0x1b2010c1;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const randInt = (n) => Math.floor(rand() * n);

  const game = new InfinityBladeGame({ rng: rand });
  await game.boot({ searchParams: '?autostart=throne' }); // the Keeper w/ Magic Ring & Infinity Kit!

  const makeChaosIntent = (fsm) => {
    const roll = randInt(14);
    const dir = randInt(8);
    switch (roll) {
      case 0:
        return { type: 'DODGE_START', side: rand() < 0.5 ? 'LEFT' : 'RIGHT' };
      case 1:
        return { type: 'DODGE_END', side: rand() < 0.5 ? 'LEFT' : 'RIGHT' };
      case 2:
        return { type: 'BLOCK_START' };
      case 3:
        return { type: 'BLOCK_END' };
      case 4:
      case 5:
        return { type: 'SLASH_SWIPE', dir, vector: DIR_VECTORS[dir] };
      case 6: {
        const ret = fsm.stabManager.activeReticle;
        return {
          type: 'STAB_TAP',
          x: ret ? ret.x : 480,
          yUp: ret ? ret.yUp : 270,
        };
      }
      case 7:
        return { type: 'STAB_KEY_TAP' };
      case 8:
        if (rand() < 0.35) fsm.superMeter = 100;
        return { type: 'SUPER_TAP' };
      case 9:
        if (rand() < 0.35) fsm.magicController.cooldownRemainingSec = 0;
        return { type: 'MAGIC_TAP' };
      case 10:
        return { type: 'RUNE_POINTER_DOWN', pointerId: 1, x: 420 + rand() * 80, yUp: 220 + rand() * 80 };
      case 11:
        return { type: 'RUNE_POINTER_MOVE', pointerId: 1, x: 440 + rand() * 90, yUp: 180 + rand() * 90 };
      case 12:
        return rand() < 0.5
          ? { type: 'RUNE_POINTER_UP', pointerId: 1, x: 480, yUp: 260 }
          : { type: 'RUNE_QUICK_KEY', slotIndex: randInt(3) };
      default:
        return { type: 'CLASH_TAP' };
    }
  };

  let lastState = game.combatFSM.state;
  let framesInSameState = 0;
  const visitedStates = new Set();

  // Execute 300 chaotic multi-intent simulation steps across mid-frame state transitions!
  for (let stepIdx = 0; stepIdx < 300; stepIdx += 1) {
    // Re-engage cleanly if a fight concluded so all 300 steps hammer active duel transitions
    if (
      !game.combatFSM ||
      game.phase !== 'COMBAT' ||
      game.combatFSM.state === DUEL_STATES.VICTORY_SUMMARY ||
      game.combatFSM.state === DUEL_STATES.PLAYER_DEFEAT
    ) {
      game.slot.currentHP = game.slot.maxHP;
      game.slot.currentRun.clearedEncounterNodes = [];
      await game.enterNode(stepIdx % 2 === 0 ? 'NODE_11' : 'NODE_18', {
        autoEngage: true,
        skipIntro: stepIdx % 3 === 0,
      });
      lastState = game.combatFSM.state;
      framesInSameState = 0;
    }

    const fsm = game.combatFSM;

    // Periodically force high-contention mid-frame transitions (Clash QTE, Stab Reticle, Super=100)
    if (stepIdx === 45 && fsm.state === DUEL_STATES.NEUTRAL_STANDOFF) {
      fsm.clashCooldownSec = 0;
      fsm.startTitanChain([
        {
          moveName: 'Chaos Clash Chop',
          attackCategory: 'WEAPON_HEAVY',
          trajectory: 'Up -> Down',
          windupDurationSec: 0.82,
          parryable: true,
          clashChanceOnParry: 1.0,
        },
      ]);
    } else if (stepIdx === 95 && fsm.state === DUEL_STATES.NEUTRAL_STANDOFF) {
      fsm.stabManager.spawnSequence([{ socket: 'chest' }, { socket: 'head' }], 1.0);
      fsm._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
    }

    // Fire 2..5 overlapping intents mid-frame BEFORE stepping, plus 1..2 intents right after!
    const burstBefore = 2 + randInt(4);
    for (let b = 0; b < burstBefore; b += 1) {
      if (fsm.state === DUEL_STATES.KEEPER_LENS_CHOICE && rand() < 0.4) {
        fsm.chooseBreakTheLens();
      } else {
        fsm.handleIntent(makeChaosIntent(fsm));
      }
    }

    game.stepFrame(FIXED_DT);

    if (game.combatFSM) {
      const burstAfter = 1 + randInt(2);
      for (let a = 0; a < burstAfter; a += 1) {
        game.combatFSM.handleIntent(makeChaosIntent(game.combatFSM));
      }

      const snap = game.combatFSM.getSnapshot();
      visitedStates.add(snap.state);

      // Strict Zero-NaN / Zero-Out-of-Bounds Invariant Gate
      assert.ok(validStates.has(snap.state), `Step ${stepIdx}: invalid FSM state "${snap.state}"`);
      assert.ok(
        Number.isFinite(snap.playerHP) && snap.playerHP >= 0 && snap.playerHP <= snap.maxPlayerHP,
        `Step ${stepIdx}: invalid playerHP=${snap.playerHP}/${snap.maxPlayerHP}`
      );
      assert.ok(
        Number.isFinite(snap.titanHP) && snap.titanHP >= 0 && snap.titanHP <= snap.maxTitanHP,
        `Step ${stepIdx}: invalid titanHP=${snap.titanHP}/${snap.maxTitanHP}`
      );
      assert.ok(
        Number.isFinite(snap.shieldHP) && snap.shieldHP >= 0 && snap.shieldHP <= snap.maxShieldHP,
        `Step ${stepIdx}: invalid shieldHP=${snap.shieldHP}/${snap.maxShieldHP}`
      );
      assert.ok(
        Number.isFinite(snap.superMeter) && snap.superMeter >= 0 && snap.superMeter <= 100.0001,
        `Step ${stepIdx}: invalid superMeter=${snap.superMeter}`
      );
      assert.ok(
        Number.isFinite(snap.stateTimerSec) &&
          Number.isFinite(snap.battleTimeSec) &&
          Number.isFinite(snap.worldTimeScale) &&
          snap.worldTimeScale > 0 &&
          snap.worldTimeScale <= 1.05,
        `Step ${stepIdx}: invalid timers stateTimer=${snap.stateTimerSec} worldTimeScale=${snap.worldTimeScale}`
      );
      for (const coord of game.sceneActors.siris?.position || []) {
        assert.ok(Number.isFinite(coord), `Step ${stepIdx}: NaN in Renn 3D position`);
      }
      for (const coord of game.sceneActors.titan?.position || []) {
        assert.ok(Number.isFinite(coord), `Step ${stepIdx}: NaN in Wrecker 3D position`);
      }

      // Strict Zero-Deadlock Gate (longest legal state is 8.0s the Keeper Choice = 480 frames; all others <= 240 frames)
      if (snap.state === lastState) {
        framesInSameState += 1;
      } else {
        lastState = snap.state;
        framesInSameState = 0;
      }
      const maxLegalFrames = snap.state === DUEL_STATES.KEEPER_LENS_CHOICE ? 490 : 255;
      assert.ok(
        framesInSameState <= maxLegalFrames,
        `Step ${stepIdx}: deadlock detected in state "${snap.state}" after ${framesInSameState} frames!`
      );
    }
  }

  assert.ok(
    visitedStates.size >= 6,
    `300-step Chaos Fuzz must exercise >= 6 distinct DUEL_STATES (exercised ${visitedStates.size}: ${[...visitedStates].join(', ')})`
  );

  game.destroy();
});

test('Cycle 12 Perfect-Parry `1.35x` `RIPOSTE!` Counter-Slash (`Parry_Counter_Slash` + `0.10s` Hitstop) & Rig-Timed Giant (`0.58s` + `1.18s`) / Mech (`1.12s`) Death Shockwaves', async () => {
  const {
    InfinityBladeGame,
    PERFECT_PARRY_RIPOSTE_SPEC,
    RIG_DEATH_COLLAPSE_BY_RIG,
    resolveRigDeathCollapseCandidates,
    resolveRigDeathShockwaveSchedule,
  } = await import('../public/js/main.js');
  const { ANIMATION_MANIFEST } = await import('../public/js/game/animation_manifest.js');

  // 1) Manifest registration & fallback chains for `Parry_Counter_Slash` + all 5 `Death_Collapse_*` rig cinematics
  assert.ok(ANIMATION_MANIFEST.Parry_Counter_Slash);
  assert.equal(Object.keys(RIG_DEATH_COLLAPSE_BY_RIG).length, 5);
  assert.deepEqual(resolveRigDeathCollapseCandidates('RIG_A_KNIGHT'), ['Death_Collapse_Knight', 'Death_Collapse']);
  assert.deepEqual(resolveRigDeathCollapseCandidates('RIG_B_BRUTE'), ['Death_Collapse_Brute', 'Death_Collapse']);
  assert.deepEqual(resolveRigDeathCollapseCandidates('RIG_C_DUAL'), ['Death_Collapse_Dual', 'Death_Collapse']);
  assert.deepEqual(resolveRigDeathCollapseCandidates('RIG_D_GIANT'), ['Death_Collapse_Giant', 'Death_Collapse']);
  assert.deepEqual(resolveRigDeathCollapseCandidates('RIG_E_MECH'), ['Death_Collapse_Mech', 'Death_Collapse']);
  assert.deepEqual(
    resolveRigDeathShockwaveSchedule('RIG_D_GIANT').map((s) => s.delaySec),
    [0.58, 1.18]
  );
  assert.deepEqual(
    resolveRigDeathShockwaveSchedule('RIG_E_MECH').map((s) => s.delaySec),
    [1.12]
  );
  assert.deepEqual(resolveRigDeathShockwaveSchedule('RIG_A_KNIGHT'), []);

  // 2) Perfect-Parry `1.35x` `RIPOSTE!` Counter-Slash Beat (`Parry_Counter_Slash` + fallback + `0.10s` hitstop + `RIPOSTE!` sub-alert)
  const subAlerts = [];
  const cameraPunches = [];
  const shockwaves = [];
  const game = new InfinityBladeGame({ rng: () => 0.99 }); // rng=0.99 skips random Clash/Stab so Parry Break enters cleanly
  await game.boot({ searchParams: '?autostart=combat' });
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts) {
        if (opts?.subAlert) subAlerts.push({ text, tone });
      },
    },
  };
  const origTriggerPunch = game.renderer.camera.triggerImpactPunch?.bind(game.renderer.camera);
  game.renderer.camera.triggerImpactPunch = (payload) => {
    cameraPunches.push(payload);
    origTriggerPunch?.(payload);
  };
  game.renderer.vfx.spawnGroundShockwave = (pos, spec) => {
    shockwaves.push({ pos: [...pos], ...spec });
  };

  const fsm = game.combatFSM;
  fsm.player.attackStat = 100;
  fsm.player.weapon = { id: 'wpn_01', name: 'Ship\'s Cutlass', element: null, elementBonus: 0 };
  fsm.titan.maxHP = 5000;
  fsm.titan.hp = 5000;
  fsm.titan.parriesRequiredToBreak = 1;

  // Trigger Perfect Parry in `TITAN_ACTIVE_SWING` -> arms `PARRY_COUNTER_WINDOW`
  fsm.startTitanChain([
    {
      moveName: 'Test Overhead Swing',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.70,
      parryable: true,
      clashChanceOnParry: 0.0,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
    },
  ]);
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.getSnapshot().parryCounterActive, true, 'Perfect Parry into Break must arm PARRY_COUNTER_WINDOW');

  // Clear initial 90ms Parry Break hitstop (`0.10s`), then fire immediate counter-slash!
  game.advanceTime(0.10);
  const hpBeforeRiposte = fsm.titan.hp;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });

  const dealtRiposte = hpBeforeRiposte - fsm.titan.hp;
  assert.equal(
    dealtRiposte,
    Math.floor(100 * PERFECT_PARRY_RIPOSTE_SPEC.damageMultiplier),
    `Riposte counter-slash must deal 1.35x damage (135 vs ${dealtRiposte})`
  );
  assert.equal(
    game.sceneActors.siris.activeAnim?.name,
    'Parry_Counter_Slash',
    'Riposte counter-slash must route Renn to Parry_Counter_Slash'
  );
  assert.ok(
    fsm.hitstopTimerSec >= 0.099 && game.renderer.camera.hitstopRemaining >= 0.099,
    `Riposte must trigger >= 0.10s impact hitstop (fsm=${fsm.hitstopTimerSec}, cam=${game.renderer.camera.hitstopRemaining})`
  );
  assert.equal(
    subAlerts.some((a) => a.text.includes('RIPOSTE!')),
    true,
    'Riposte counter-slash must emit RIPOSTE! sub-alert'
  );
  assert.equal(
    cameraPunches.some((p) => p.kind === 'PARRY_RIPOSTE'),
    true,
    'Riposte counter-slash must trigger PARRY_RIPOSTE camera punch'
  );

  // Subsequent 2nd hit in same stun window reverts to standard 1.0x combo damage (not double-riposte)
  game.advanceTime(0.12);
  fsm.slashBuffer.reset();
  const hpBeforeHit2 = fsm.titan.hp;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(hpBeforeHit2 - fsm.titan.hp, 100, '2nd hit after Riposte must deal normal 1.0x damage');

  // Verify graceful fallback to directional slash clip when `Parry_Counter_Slash` is absent from GLB!
  game.sceneActors.siris.animMap?.delete('Parry_Counter_Slash');
  fsm._enterBreakWindow('PARRY_BREAK', 2.35, 5, { armPerfectParryRiposte: true, parryDir: DIR.U });
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(
    game.sceneActors.siris.activeAnim?.name,
    'Slash_L2R',
    'Missing Parry_Counter_Slash clip must fall back gracefully to directional slash clip'
  );

  // 3) Rig-Timed Death Shockwaves + Heavy Camera Thud (`RIG_D_GIANT`: `0.58s` knee-drop + `1.18s` final crash; `RIG_E_MECH`: `1.12s` reactor crash)
  // 3a) `RIG_D_GIANT` (`titan_22` Tide-Ox)
  await game.spawnTitanActor('titan_22', [0, 0, -1.375], 0, [0, 0, 1.375]);
  game.currentEncounterSpec = {
    nodeId: 'NODE_01',
    titanId: 'titan_22',
    level: 15,
    maxHP: 500,
    slashDamage: 45,
    shieldDrain: 3,
    animRate: 1.0,
    isBoss: false,
  };
  await game.engageCurrentEncounter({ skipIntro: true });
  // Inject `Death_Collapse_Giant` onto headless actor to verify priority selection before fallback
  game.sceneActors.titan.animations.push({
    name: 'Death_Collapse_Giant',
    duration: 1.48,
    samplers: game.sceneActors.titan.animations[0].samplers,
    channels: game.sceneActors.titan.animations[0].channels,
  });
  game.sceneActors.titan.animMap.set('Death_Collapse_Giant', game.sceneActors.titan.animations.length - 1);

  shockwaves.length = 0;
  cameraPunches.length = 0;
  game._deathShockwavesFired.length = 0;

  game.combatFSM._enterBreakWindow('PARRY_BREAK', 2.5, 5);
  game.combatFSM.titan.hp = 10;
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(game.combatFSM.state, DUEL_STATES.FINISHING_BONUS_PHASE);
  // Advance exact 1.75s Finishing Bonus to trigger TITAN_DEFEATED / Death_Collapse_Giant (t = 0.00s of death)
  game.advanceTime(1.76);
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Death_Collapse_Giant');
  assert.equal(game._deathShockwavesFired.length, 0, 'No death shockwave before 0.58s');

  // Advance to t = 0.50s (< 0.58s): still 0 shockwaves
  game.advanceTime(0.50);
  assert.equal(game._deathShockwavesFired.length, 0);

  // Cross t = 0.58s (`0.12s` more -> `t = 0.62s`): `GIANT_KNEE_DROP` fires, `GIANT_FINAL_CRASH` still pending!
  game.advanceTime(0.12);
  assert.equal(game._deathShockwavesFired.length, 1);
  assert.equal(game._deathShockwavesFired[0].kind, 'GIANT_KNEE_DROP');
  assert.equal(game._deathShockwavesFired[0].delaySec, 0.58);
  assert.equal(cameraPunches.some((p) => p.kind === 'GIANT_KNEE_DROP'), true);

  // Cross t = 1.18s (`0.60s` more -> `t = 1.22s`): `GIANT_FINAL_CRASH` fires with heavy camera thud!
  game.advanceTime(0.60);
  assert.equal(game._deathShockwavesFired.length, 2);
  assert.equal(game._deathShockwavesFired[1].kind, 'GIANT_FINAL_CRASH');
  assert.equal(game._deathShockwavesFired[1].delaySec, 1.18);
  assert.ok(game._deathShockwavesFired[1].punchStrength >= 1.0);
  assert.equal(cameraPunches.some((p) => p.kind === 'GIANT_FINAL_CRASH'), true);

  // 3b) `RIG_E_MECH` (`titan_26` Lamp-Engine): single reactor shutdown crash at `1.12s`!
  await game.spawnTitanActor('titan_26', [0, 0, -1.375], 0, [0, 0, 1.375]);
  game.currentEncounterSpec = {
    nodeId: 'NODE_01',
    titanId: 'titan_26',
    level: 25,
    maxHP: 500,
    slashDamage: 60,
    shieldDrain: 3,
    animRate: 1.0,
    isBoss: false,
  };
  await game.engageCurrentEncounter({ skipIntro: true });
  shockwaves.length = 0;
  cameraPunches.length = 0;
  game._deathShockwavesFired.length = 0;

  game.combatFSM._enterBreakWindow('PARRY_BREAK', 2.5, 5);
  game.combatFSM.titan.hp = 10;
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  game.advanceTime(1.76); // Trigger TITAN_DEFEATED (falls back cleanly to `Death_Collapse` on headless instance)
  assert.equal(game.sceneActors.titan.activeAnim?.name, 'Death_Collapse');

  game.advanceTime(1.05); // < 1.12s
  assert.equal(game._deathShockwavesFired.length, 0, 'Mech reactor crash must not fire before 1.12s');

  game.advanceTime(0.12); // -> 1.17s (> 1.12s)
  assert.equal(game._deathShockwavesFired.length, 1);
  assert.equal(game._deathShockwavesFired[0].kind, 'MECH_REACTOR_CRASH');
  assert.equal(game._deathShockwavesFired[0].delaySec, 1.12);
  assert.equal(cameraPunches.some((p) => p.kind === 'MECH_REACTOR_CRASH'), true);

  game.destroy();
});

test('Cycle 13 6-Element On-Hit Feedback (`FIRE`/`ICE`/`SHOCK`/`POISON`/`LIGHT`/`DARK`), `RESISTED!` Sub-Alert & `DODGE_BREAK` `1.20x` Agile Flank Opener', async () => {
  const {
    InfinityBladeGame,
    CANONICAL_SIX_ELEMENTS,
    normalizeCombatElementType,
    DODGE_COUNTER_FLANK_SPEC,
  } = await import('../public/js/main.js');

  assert.deepEqual(CANONICAL_SIX_ELEMENTS, ['FIRE', 'ICE', 'SHOCK', 'POISON', 'LIGHT', 'DARK']);
  assert.equal(normalizeCombatElementType('venom'), 'POISON');
  assert.equal(normalizeCombatElementType('fire'), 'FIRE');

  const elemBursts = [];
  const subAlerts = [];
  const dmgFloatCalls = [];

  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber(amount, opts) {
        dmgFloatCalls.push({ amount, ...opts });
      },
      showCallout(text, tone, opts) {
        if (opts?.subAlert) subAlerts.push({ text, tone, ...opts });
      },
    },
  };
  game.renderer.vfx.spawnElementalHitBurst = (worldPos, elementType, isResisted) => {
    elemBursts.push({ worldPos: [...worldPos], elementType, isResisted: Boolean(isResisted) });
  };

  const fsm = game.combatFSM;
  fsm.player.attackStat = 100;
  fsm.titan.maxHP = 50000;
  fsm.titan.hp = 50000;

  // 1) Verify all 6 Canonical Elements (`FIRE`, `ICE`, `SHOCK`, `POISON`, `LIGHT`, `DARK`) on Neutral (`1.0x`),
  //    Weakness (`2.0x`), Resistance (`0.5x` -> `RESISTED!`), and Immunity (`0.0x` -> `RESISTED!`)!
  for (const elemUpper of CANONICAL_SIX_ELEMENTS) {
    const elemLower = elemUpper.toLowerCase();
    fsm.player.weapon = {
      id: 'wpn_elem_test',
      name: `${elemUpper} Blade`,
      element: elemLower,
      elementBonus: 40,
    };

    // (a) Neutral (`1.0x`: 100 phys + 40 elem = 140, `elementResisted = false`)
    fsm.titan.resistances = [];
    fsm.titan.immunities = [];
    fsm.titan.weaknesses = [];
    fsm.titan.innateElement = null;
    elemBursts.length = 0;
    subAlerts.length = 0;
    dmgFloatCalls.length = 0;

    fsm._enterBreakWindow('PARRY_BREAK', 2.5, 5);
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
    assert.equal(elemBursts.length, 1, `${elemUpper} hit must invoke spawnElementalHitBurst`);
    assert.equal(elemBursts[0].elementType, elemUpper);
    assert.equal(elemBursts[0].isResisted, false);
    assert.equal(dmgFloatCalls.at(-1)?.amount, 140);
    assert.equal(dmgFloatCalls.at(-1)?.elementType, elemUpper);
    assert.equal(dmgFloatCalls.at(-1)?.elementalDamage, 40);
    assert.equal(dmgFloatCalls.at(-1)?.elementResisted, false);
    assert.equal(subAlerts.some((a) => a.text === 'RESISTED!'), false);

    // (b) Resisted (`0.5x`: 100 phys + 20 elem = 120, `elementResisted = true`, emits `'RESISTED!'` sub-alert!)
    fsm.titan.resistances = [elemLower];
    elemBursts.length = 0;
    subAlerts.length = 0;
    dmgFloatCalls.length = 0;

    fsm._enterBreakWindow('PARRY_BREAK', 2.5, 5);
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
    assert.equal(elemBursts.length, 1);
    assert.equal(elemBursts[0].elementType, elemUpper);
    assert.equal(elemBursts[0].isResisted, true, `${elemUpper} resisted hit must pass isResisted=true`);
    assert.equal(dmgFloatCalls.at(-1)?.amount, 120);
    assert.equal(dmgFloatCalls.at(-1)?.elementalDamage, 20);
    assert.equal(dmgFloatCalls.at(-1)?.elementResisted, true);
    assert.equal(
      subAlerts.some((a) => a.text === 'RESISTED!'),
      true,
      `Resisted ${elemUpper} strike must emit 'RESISTED!' sub-alert`
    );
  }

  // (c) Full Immunity (`0.0x`: 100 phys + 0 elem = 100, `elementResisted = true` + `'RESISTED!'` sub-alert)
  fsm.player.weapon = { id: 'wpn_fire', name: 'Flame', element: 'fire', elementBonus: 50 };
  fsm.titan.resistances = [];
  fsm.titan.immunities = ['fire'];
  elemBursts.length = 0;
  subAlerts.length = 0;
  fsm._enterBreakWindow('PARRY_BREAK', 2.5, 5);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  assert.equal(elemBursts[0]?.elementType, 'FIRE');
  assert.equal(elemBursts[0]?.isResisted, true);
  assert.equal(subAlerts.some((a) => a.text === 'RESISTED!'), true);

  // 2) Clean Final-Swing Dodge -> `DODGE_BREAK` -> `1.20x` Agile Flank Opener (`DODGE COUNTER! (1.20x)`)!
  fsm.player.weapon = { id: 'wpn_01', name: 'Ship\'s Cutlass', element: null, elementBonus: 0 };
  fsm.titan.immunities = [];
  subAlerts.length = 0;

  fsm.startTitanChain([
    {
      moveName: 'Heavy Final Slam',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.72,
      validDodges: ['LEFT', 'RIGHT'],
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
      isFinalChainPip: true,
    },
  ]);
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  // Hold Dodge Left (`2` frames startup -> `ACTIVE` i-frames) before swing resolves!
  fsm.stateTimerSec = 0.08;
  fsm.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
  while (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Dodging final swing must enter DODGE_BREAK stun window');
  assert.equal(fsm.dodgeCounterWindow.active, true, 'DODGE_BREAK must arm 1.20x dodgeCounterWindow');

  // Execute 1st punish slash -> deals `1.20x` (`120` dmg) + emits `'DODGE COUNTER! (1.20x)'` sub-alert!
  const hpBeforeDodgeOpener = fsm.titan.hp;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(
    hpBeforeDodgeOpener - fsm.titan.hp,
    Math.floor(100 * DODGE_COUNTER_FLANK_SPEC.damageMultiplier),
    'First punish slash inside DODGE_BREAK must deal 1.20x Agile Flank damage (120)'
  );
  assert.equal(
    subAlerts.some((a) => a.text === 'DODGE COUNTER! (1.20x)' && a.tone === 'dodge-counter'),
    true,
    'DODGE_BREAK opener must emit DODGE COUNTER! (1.20x) sub-alert in dodge-counter tone'
  );

  // 2nd slash in same DODGE_BREAK window reverts cleanly to normal `1.0x` (`100` dmg)
  fsm.slashBuffer.reset();
  const hpBeforeDodgeHit2 = fsm.titan.hp;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(hpBeforeDodgeHit2 - fsm.titan.hp, 100, '2nd slash in DODGE_BREAK must deal normal 1.0x damage');

  game.destroy();
});

test('Cycle 14 All-8-Spells Noisy Human-Jitter (±22°, Uneven Speed, 0.44s Lift Pause >=98%) & Full Spellbook Combat Effects Gate', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');

  // Deterministic seeded PRNG (Mulberry32)
  let seed = 0x14c0de42;
  const nextRand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randSigned = () => nextRand() * 2 - 1; // [-1, +1]

  /**
   * Perturbs an ideal polyline stroke with realistic human hand tremor:
   *  - Uneven drawing velocity (`0.35x..2.35x` step lengths: slow near corners, fast mid-stroke)
   *  - `±22°` (`±0.384 rad`) per-subsegment angular jitter while guiding toward each target vertex
   *  - Global scale (`0.84x..1.20x`) and canvas translation jitter (`±18px`)
   */
  const MAX_JITTER_RAD = (22 * Math.PI) / 180;
  function synthesizeHumanNoisyStrokes(rawStrokes) {
    const scale = 0.84 + nextRand() * 0.36;
    const shiftX = randSigned() * 18;
    const shiftY = randSigned() * 18;

    return rawStrokes.map((waypoints) => {
      const scaledWps = waypoints.map(([x, yUp]) => ({
        x: 240 + (x - 240) * scale + shiftX,
        yUp: 165 + (yUp - 165) * scale + shiftY,
      }));
      const out = [{ ...scaledWps[0] }];
      for (let w = 1; w < scaledWps.length; w += 1) {
        const target = scaledWps[w];
        let curr = { ...out[out.length - 1] };
        const segTotal = Math.hypot(target.x - curr.x, target.yUp - curr.yUp);
        if (segTotal < 1e-3) continue;
        const baseStep = Math.max(6, segTotal / (6 + Math.floor(nextRand() * 5)));
        let safety = 0;
        while (safety < 48) {
          safety += 1;
          const remX = target.x - curr.x;
          const remY = target.yUp - curr.yUp;
          const remDist = Math.hypot(remX, remY);
          const speedFactor = 0.35 + nextRand() * 2.0; // uneven human velocity!
          const stepLen = baseStep * speedFactor;
          if (remDist <= Math.max(7, stepLen * 0.85)) {
            out.push({
              x: target.x + randSigned() * 2.2,
              yUp: target.yUp + randSigned() * 2.2,
            });
            break;
          }
          const idealAngle = Math.atan2(remY, remX);
          const jitteredAngle = idealAngle + randSigned() * MAX_JITTER_RAD; // ±22° angular jitter!
          curr = {
            x: curr.x + Math.cos(jitteredAngle) * stepLen,
            yUp: curr.yUp + Math.sin(jitteredAngle) * stepLen,
          };
          out.push(curr);
        }
      }
      return out;
    });
  }

  function buildCanonicalSpellWaypoints(spellId, trialIdx) {
    switch (spellId) {
      case 'fire': {
        const dirSign = trialIdx % 2 === 0 ? 1 : -1;
        const startA = nextRand() * Math.PI * 2;
        const totalSweep = Math.PI * (1.88 + nextRand() * 0.28); // 338°..389° under/over-closed human circle
        const rx = 54 + randSigned() * 8;
        const ry = 54 + randSigned() * 8;
        const wps = [];
        for (let i = 0; i <= 12; i += 1) {
          const a = startA + dirSign * (i / 12) * totalSweep;
          wps.push([240 + Math.cos(a) * rx, 165 + Math.sin(a) * ry]);
        }
        return [wps];
      }
      case 'ice':
        return trialIdx % 2 === 0
          ? [[[240, 235], [240, 95]]] // `|` straight vertical
          : [[[205, 232], [258, 232], [258, 95]]]; // `┐` official Ebbsworn hooked corner
      case 'shock':
        return trialIdx % 2 === 0
          ? [[[272, 238], [202, 166], [276, 166], [206, 92]]] // `/_/` lightning bolt
          : [[[195, 232], [285, 232], [195, 102], [285, 102]]]; // `Z` bolt
      case 'poison':
        return trialIdx % 3 === 0
          ? [[[190, 230], [290, 105], [190, 105], [290, 230], [192, 228]]] // 1-stroke hourglass
          : [[[190, 230], [290, 105]], [[290, 230], [190, 105]]]; // 2-stroke `X`
      case 'light':
        return trialIdx % 4 === 0
          ? [[[190, 105], [240, 232]], [[240, 232], [290, 105]]] // 2-stroke `/ \`
          : [[[190, 105], [240, 232], [290, 105]]]; // 1-stroke `/\`
      case 'dark':
        return [[[190, 232], [240, 102], [290, 232]]]; // `\/` sharp V-valley
      case 'heal':
        return trialIdx % 4 === 0
          ? [[[195, 230], [195, 105]], [[195, 105], [285, 105]], [[285, 105], [285, 230]]] // 3-stroke `| _ |`
          : [[[195, 230], [195, 108], [285, 108], [285, 230]]]; // 1-stroke `|_|` U-cup
      case 'shield':
        return trialIdx % 3 === 0
          ? [[[195, 105], [195, 228], [285, 228], [285, 105]]] // 1-stroke `∩` arch
          : [[[205, 232], [205, 102]], [[275, 232], [275, 102]]]; // 2-stroke `| |`
      default:
        return [];
    }
  }

  // 1) 480-Trial Noisy Human-Stroke Gate (`60` trials × `8` spells, `±22°` jitter, uneven speed, `0.44s` multi-stroke lift pause!)
  const ALL_EIGHT_SPELLS = ['fire', 'ice', 'shock', 'poison', 'light', 'dark', 'heal', 'shield'];
  const TRIALS_PER_SPELL = 60;
  let totalMatches = 0;
  let totalTrials = 0;

  // Test across real conflict rings (including Omni-8 Ring & Thorne #22 `heal`/`shock`/`dark` & `ice`/`shield`/`poison`)
  const ringPoolBySpell = {
    fire: ['fire', 'heal', 'light'],
    ice: ['ice', 'shield', 'poison'],
    shock: ['heal', 'shock', 'dark'], // Thorne (#22)
    poison: ['ice', 'shield', 'poison'],
    light: ['light', 'shield', 'fire'],
    dark: ['heal', 'shock', 'dark'], // Thorne (#22)
    heal: ['heal', 'shock', 'dark', 'ice'], // Thorne (#22) + Ice!
    shield: ['ice', 'shield', 'light'],
  };

  for (const spellId of ALL_EIGHT_SPELLS) {
    let spellHits = 0;
    const ringSpells = (ringPoolBySpell[spellId] || ALL_EIGHT_SPELLS).map((id) => ({ id, tier: 3 }));
    const ctrl = new MagicCastController({
      equippedRing: {
        id: `rng_test_${spellId}`,
        name: 'Noisy Benchmark Ring',
        baseCooldownSec: 20,
        spells: ringSpells,
      },
      totalMagicStat: 25,
    });

    for (let t = 0; t < TRIALS_PER_SPELL; t += 1) {
      totalTrials += 1;
      ctrl.resetForBattle();
      assert.equal(ctrl.openCanvas(), true);
      const noisyStrokes = synthesizeHumanNoisyStrokes(buildCanonicalSpellWaypoints(spellId, t));

      let castRes = null;
      for (let sIdx = 0; sIdx < noisyStrokes.length; sIdx += 1) {
        const pts = noisyStrokes[sIdx];
        ctrl.beginStroke(1, pts[0].x, pts[0].yUp);
        for (let pIdx = 1; pIdx < pts.length - 1; pIdx += 1) {
          ctrl.moveStroke(1, pts[pIdx].x, pts[pIdx].yUp);
          const midUpd = ctrl.update(0.006);
          if (midUpd) castRes = midUpd;
        }
        const endUpd = ctrl.endStroke(1, pts[pts.length - 1].x, pts[pts.length - 1].yUp);
        if (endUpd) {
          castRes = endUpd;
          break;
        }

        if (sIdx < noisyStrokes.length - 1) {
          // Explicit 0.44s real-time finger-lift pause between multi-stroke segments!
          let liftRemaining = 0.44;
          while (liftRemaining > 1e-6 && !castRes) {
            const dt = Math.min(FIXED_DT, liftRemaining);
            liftRemaining -= dt;
            const pauseUpd = ctrl.update(dt);
            if (pauseUpd) castRes = pauseUpd;
          }
        }
      }

      // If waiting on grace timer (e.g. single-stroke `Ice |` on an `ice + shield` ring), step past grace window
      let settleGuard = 0;
      while (!castRes && ctrl.canvasOpen && settleGuard < 90) {
        settleGuard += 1;
        castRes = ctrl.update(FIXED_DT);
      }

      if (castRes && castRes.outcome === 'CAST_SUCCESS' && castRes.spellId === spellId) {
        spellHits += 1;
        totalMatches += 1;
      }
    }

    const spellAccuracy = spellHits / TRIALS_PER_SPELL;
    assert.ok(
      spellAccuracy >= 0.98,
      `Spell '${spellId}' noisy ±22° + 0.44s lift accuracy must be >= 98%, got ${(spellAccuracy * 100).toFixed(1)}% (${spellHits}/${TRIALS_PER_SPELL})`
    );
  }

  const overallAccuracy = totalMatches / totalTrials;
  assert.ok(
    overallAccuracy >= 0.98,
    `Overall 8-spell noisy recognition accuracy must be >= 98%, got ${(overallAccuracy * 100).toFixed(2)}% (${totalMatches}/${totalTrials})`
  );

  // 2) End-to-End 8-Spell Mechanical Combat Effects + the Keeper Lv 100+ Deflection (`InfinityBladeGame` + `CombatFSM`)
  const callouts = [];
  const subAlerts = [];
  const shieldRatios = [];
  const dmgNumbers = [];

  const game = new InfinityBladeGame({ rng: () => 0.5 });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber(amount, opts) {
        dmgNumbers.push({ amount, ...opts });
      },
      showCallout(text, tone, opts) {
        if (opts?.subAlert) subAlerts.push({ text, tone });
        else callouts.push({ text, tone });
      },
    },
  };
  game.renderer.setShieldDamageRatio = (actorId, ratio) => {
    if (actorId === 'siris') shieldRatios.push(ratio);
  };

  const fsm = game.combatFSM;
  const equipTestRing = (spells, magicStat = 30) => {
    fsm.player.magicStat = magicStat; // 30 -> potencyMultiplier = 1.20x!
    fsm.player.ring = {
      id: 'rng_cycle14_omni',
      name: 'Cycle 14 Spellbook Ring',
      baseCooldownSec: 18,
      spells,
    };
    fsm.magicController.configureRing(fsm.player.ring, magicStat);
    fsm.input.magicEquipped = true;
  };

  const drawNoisySpellInCombat = (spellId, trialVariant = 1) => {
    fsm.magicController.cooldownRemainingSec = 0;
    if (fsm.state !== DUEL_STATES.NEUTRAL_STANDOFF) {
      fsm._enterNeutralStandoff(1.5);
    } else {
      fsm.stateTimerSec = 1.5;
    }
    fsm.handleIntent({ type: 'MAGIC_TAP' });
    assert.equal(fsm.state, DUEL_STATES.MAGIC_RUNE_CANVAS);
    const strokes = synthesizeHumanNoisyStrokes(buildCanonicalSpellWaypoints(spellId, trialVariant));
    for (let s = 0; s < strokes.length; s += 1) {
      const pts = strokes[s];
      fsm.handleIntent({ type: 'RUNE_POINTER_DOWN', pointerId: 1, x: pts[0].x, yUp: pts[0].yUp });
      for (let i = 1; i < pts.length - 1; i += 1) {
        fsm.handleIntent({ type: 'RUNE_POINTER_MOVE', pointerId: 1, x: pts[i].x, yUp: pts[i].yUp });
      }
      fsm.handleIntent({
        type: 'RUNE_POINTER_UP',
        pointerId: 1,
        x: pts[pts.length - 1].x,
        yUp: pts[pts.length - 1].yUp,
      });
      if (s < strokes.length - 1 && fsm.state === DUEL_STATES.MAGIC_RUNE_CANVAS) {
        // Real 0.44s multi-stroke lift pause inside live CombatFSM!
        game.advanceTime(0.44);
      }
    }
    let guard = 0;
    while (fsm.state === DUEL_STATES.MAGIC_RUNE_CANVAS && guard < 60) {
      guard += 1;
      game.stepFrame(FIXED_DT);
    }
  };

  fsm.titan.maxHP = 100000;
  fsm.titan.hp = 100000;
  fsm.titan.resistances = [];
  fsm.titan.immunities = [];
  fsm.titan.weaknesses = [];
  fsm.titan.innateElement = null;
  fsm.titan.isRaidriar = false;
  fsm.titan.immuneToAllElements = false;

  // (A) FIRE (Tier 4 = 520 * 1.20 = 624 instant elemental burst, 0 DoT)
  equipTestRing([{ id: 'fire', tier: 4 }], 30);
  let hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('fire', 0);
  assert.equal(hpBefore - fsm.titan.hp, 624, 'Fire Tier 4 @ 30 Magic must deal 624 instant burst damage');
  assert.equal(fsm.activeDots.length, 0);
  game.advanceTime(0.95);

  // (B) ICE (Tier 4 = 480 * 1.20 = 576 instant burst + 5.0s 0.85x Wrecker chill slow!)
  const unchilledSpeed = fsm._computeEffectiveTitanAnimSpeed();
  equipTestRing([{ id: 'ice', tier: 4 }], 30);
  hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('ice', 1); // `┐` hooked Ice!
  assert.equal(hpBefore - fsm.titan.hp, 576, 'Ice Tier 4 @ 30 Magic must deal 576 instant burst damage');
  assert.equal(fsm.getSnapshot().titanChilled, true, 'Ice must chill Wrecker');
  assert.ok(fsm.chillRemainingSec >= 4.9, 'Ice chill duration must start at 5.0s');
  assert.ok(
    Math.abs(fsm._computeEffectiveTitanAnimSpeed() - unchilledSpeed * 0.85) < 1e-6,
    'Ice chill must slow Wrecker effective speed by 0.85x'
  );
  game.advanceTime(0.95);

  // (C) SHOCK (Tier 4 = 560 * 1.20 = 672 -> 50% upfront 336 + Shock Stun! BREAK_STUN_WINDOW + 5 DoT ticks * 100 = 836 total!)
  fsm.activeDots = [];
  callouts.length = 0;
  equipTestRing([{ id: 'shock', tier: 4 }], 30);
  hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('shock', 0);
  assert.equal(hpBefore - fsm.titan.hp, 336, 'Shock Tier 4 upfront must deal 336 lightning damage');
  assert.equal(fsm.getSnapshot().titanShockStunned, true, 'Shock must immediately mark Wrecker shock-stunned');
  // Complete 0.90s cast animation -> must transition directly into BREAK_STUN_WINDOW (`MAGIC_STUN`, `Shock Stun!`)!
  game.advanceTime(0.92);
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Shock must stun Wrecker into BREAK_STUN_WINDOW');
  assert.equal(fsm.activeBreakKey, 'MAGIC_STUN');
  assert.equal(
    callouts.some((c) => c.text === 'Shock Stun!'),
    true,
    'Shock stun must emit Shock Stun! callout'
  );
  assert.equal(
    game.sceneActors.titan.activeAnim?.name,
    'Dizzy_Stun_Open',
    'Shock stun must play Dizzy_Stun_Open on Wrecker'
  );
  // Advance 5.2s (keeping Wrecker passive) so all 5 electric DoT ticks resolve (`5 * 100 = 500`)
  fsm.enemyChainProvider = () => [
    { moveName: 'Slow Test Windup', attackCategory: 'WEAPON_LIGHT', trajectory: 'L -> R', windupDurationSec: 5.0 },
  ];
  game.advanceTime(5.2);
  assert.equal(hpBefore - fsm.titan.hp, 336 + 5 * 100, 'Shock must resolve upfront 336 + 5 * 100 DoT ticks = 836 total');
  assert.equal(fsm.activeDots.length, 0);

  // (D) POISON (Tier 4 = 600 * 1.20 = 720 -> 35% upfront 252 + 8 acid DoT ticks * 90 = 972 total [135% efficiency]!)
  equipTestRing([{ id: 'poison', tier: 4 }], 30);
  hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('poison', 1); // 2-stroke `X` with 0.44s lift pause!
  assert.equal(hpBefore - fsm.titan.hp, 252, 'Poison Tier 4 upfront must deal 252 damage');
  assert.equal(fsm.activeDots.length, 1);
  assert.equal(fsm.activeDots[0].ticksRemaining, 8);
  game.advanceTime(8.5);
  assert.equal(hpBefore - fsm.titan.hp, 252 + 8 * 90, 'Poison must resolve 252 upfront + 8 * 90 DoT ticks = 972 total');
  assert.equal(fsm.activeDots.length, 0);

  // (E) LIGHT (Tier 5 = 800 * 1.20 * 2.0x vs Dark Wrecker = 1920 -> 960 upfront + 5 * 288 solar DoTs = 2400!)
  fsm.titan.innateElement = 'dark';
  equipTestRing([{ id: 'light', tier: 5 }], 30);
  hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('light', 1);
  assert.equal(hpBefore - fsm.titan.hp, 960, 'Light Tier 5 vs Dark Wrecker must deal 960 upfront damage');
  game.advanceTime(5.5);
  assert.equal(hpBefore - fsm.titan.hp, 960 + 5 * 288, 'Light Tier 5 vs Dark Wrecker must total 2400 solar damage');

  // (F) DARK (Tier 6 = 1160 * 1.20 * 2.0x vs Light Wrecker = 2784 pure 100% upfront void burst!)
  fsm.titan.innateElement = 'light';
  equipTestRing([{ id: 'dark', tier: 6 }], 30);
  hpBefore = fsm.titan.hp;
  drawNoisySpellInCombat('dark', 0);
  assert.equal(hpBefore - fsm.titan.hp, 2784, 'Dark Tier 6 vs Light Wrecker must deal 2784 instant void burst');
  assert.equal(fsm.activeDots.length, 0);
  fsm.titan.innateElement = null;
  game.advanceTime(0.95);

  // (G) HEAL (Tier 4 = 600 * 1.20 = 720 restore, strictly capped at `player.maxHP`!)
  fsm.player.maxHP = 1000;
  fsm.player.hp = 450; // 450 + 720 = 1170 -> must cap strictly at 1000!
  equipTestRing([{ id: 'heal', tier: 4 }], 30);
  drawNoisySpellInCombat('heal', 1); // `|_|` U-cup
  assert.equal(fsm.player.hp, 1000, 'Heal must restore HP and strictly cap at player.maxHP (1000)');
  game.advanceTime(0.95);

  // (H) SHIELD (Tier 4 = 50 * 1.20 = 60 Aegis restore; repairs shattered 0-HP shield & caps at `maxShieldHP`!)
  fsm.player.maxShieldHP = 45;
  fsm.player.shieldHP = 0;
  fsm.player.shieldBroken = true;
  shieldRatios.length = 0;
  equipTestRing([{ id: 'shield', tier: 4 }], 30);
  drawNoisySpellInCombat('shield', 1); // 2-stroke `| |` with 0.44s lift pause!
  assert.equal(fsm.player.shieldBroken, false, 'Shield spell must repair shattered shieldBroken state');
  assert.equal(fsm.player.shieldHP, 45, 'Shield spell must restore Aegis HP capped at maxShieldHP (45)');
  assert.equal(shieldRatios.at(-1), 1.0, 'Shield spell must restore visual shield battle-damage ratio to 1.0');
  game.advanceTime(0.95);

  // (I) RAIDRIAR LV 100+ MAGIC IMMUNITY DEFLECTION (`0` dmg, `0` DoTs, `0` chill, `0` Shock stun, `'IMMUNE!'` callout!)
  fsm.titan.isRaidriar = true;
  fsm.titan.level = 100;
  fsm.chillRemainingSec = 0;
  fsm.activeDots = [];
  equipTestRing(
    ALL_EIGHT_SPELLS.map((id) => ({ id, tier: 6 })),
    40
  );
  for (const offensiveSpell of ['fire', 'ice', 'shock', 'poison', 'light', 'dark']) {
    callouts.length = 0;
    subAlerts.length = 0;
    const raidriarHPBefore = fsm.titan.hp;
    drawNoisySpellInCombat(offensiveSpell, 1);
    assert.equal(fsm.titan.hp, raidriarHPBefore, `the Keeper Lv 100+ must take 0 damage from ${offensiveSpell}`);
    assert.equal(fsm.activeDots.length, 0, `the Keeper Lv 100+ must ignore DoTs from ${offensiveSpell}`);
    assert.equal(fsm.chillRemainingSec, 0, `the Keeper Lv 100+ must ignore chill from ${offensiveSpell}`);
    assert.equal(fsm.getSnapshot().titanShockStunned, false, `the Keeper Lv 100+ must ignore Shock stun`);
    assert.equal(
      callouts.some((c) => c.text === 'IMMUNE!') || subAlerts.some((s) => s.text === 'IMMUNE!'),
      true,
      `the Keeper Lv 100+ deflecting ${offensiveSpell} must emit IMMUNE!`
    );
    game.advanceTime(0.95);
    assert.notEqual(
      fsm.state,
      DUEL_STATES.BREAK_STUN_WINDOW,
      `the Keeper Lv 100+ must NEVER enter BREAK_STUN_WINDOW from ${offensiveSpell}`
    );
  }

  game.destroy();
});

test('Cycle 15 Titan_Shield_Bash_Kick & Titan_Unblockable_Sky_Cleave Routing (Graceful Fallbacks + BL 1..50 Floors) & SHIELD_BROKEN Zero-Lockout Survival Audit', async () => {
  const { InfinityBladeGame, resolveTitanSwingAnimAndSpeed } = await import('../public/js/main.js');
  const {
    ANIMATION_MANIFEST,
    TITAN_SHIELD_BASH_KICK_CANDIDATES,
    TITAN_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES,
    resolveTitanBigMoveCandidates,
  } = await import('../public/js/game/animation_manifest.js');
  const {
    HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
    STRIKE_CLIP_APEX_SPECS,
  } = await import('../public/js/combat/combat_fsm.js');
  const { getTitanById } = await import('../public/js/data/enemies_db.js');

  // 1) Manifest & Apex Spec Registration Check
  assert.equal(ANIMATION_MANIFEST.Titan_Shield_Bash_Kick?.durationSec, 1.38);
  assert.equal(ANIMATION_MANIFEST.Titan_Unblockable_Sky_Cleave?.durationSec, 1.62);
  assert.equal(TITAN_SHIELD_BASH_KICK_CANDIDATES[0], 'Titan_Shield_Bash_Kick');
  assert.equal(TITAN_UNBLOCKABLE_SKY_CLEAVE_CANDIDATES[0], 'Titan_Unblockable_Sky_Cleave');
  assert.equal(STRIKE_CLIP_APEX_SPECS.Titan_Shield_Bash_Kick?.apexFrac, 0.580);
  assert.equal(STRIKE_CLIP_APEX_SPECS.Titan_Unblockable_Sky_Cleave?.apexFrac, 0.642);

  // 2) Routing & Apex Frame Sync across all 5 Rig Families (with clips present AND graceful fallback when absent!)
  const mockWithBigMoves = {
    animations: [
      { name: 'Titan_Shield_Bash_Kick', duration: 1.38 },
      { name: 'Titan_Unblockable_Sky_Cleave', duration: 1.62 },
      { name: 'Attack_Shield_Bash', duration: 1.05 },
      { name: 'Attack_Kick_Roundhouse', duration: 1.00 },
      { name: 'Giant_Overhead_Smash', duration: 1.36 },
      { name: 'Dual_Cross_Scissor', duration: 1.18 },
      { name: 'ZeroMech_Hydraulic_Slam', duration: 1.40 },
      { name: 'Combo_Finish_Heavy', duration: 1.12 },
    ],
  };
  const mockFallbackOnly = {
    animations: mockWithBigMoves.animations.filter(
      (a) => a.name !== 'Titan_Shield_Bash_Kick' && a.name !== 'Titan_Unblockable_Sky_Cleave'
    ),
  };

  // (a) `SHIELD_BASH` and `BODY_KICK` / `BODY_KICK_STOMP` -> `Titan_Shield_Bash_Kick` -> graceful fallback
  for (const [cat, expectedFallback] of [
    ['SHIELD_BASH', 'Attack_Shield_Bash'],
    ['BODY_KICK', 'Attack_Kick_Roundhouse'],
    ['BODY_KICK_STOMP', 'Attack_Kick_Roundhouse'],
  ]) {
    const sw = {
      moveName: `Test ${cat}`,
      attackCategory: cat,
      trajectory: 'Center',
      parryable: false,
      scaledWindupSec: 0.68,
      activeWindowSec: 0.12,
    };
    const cands = resolveTitanBigMoveCandidates(sw, getTitanById('titan_09'));
    assert.equal(cands?.[0], 'Titan_Shield_Bash_Kick');
    const primaryRes = resolveTitanSwingAnimAndSpeed(sw, getTitanById('titan_09'), mockWithBigMoves);
    assert.equal(primaryRes.matchedClipName, 'Titan_Shield_Bash_Kick');
    assert.equal(primaryRes.apexFrac, 0.580);
    const fbRes = resolveTitanSwingAnimAndSpeed(sw, getTitanById('titan_09'), mockFallbackOnly);
    assert.equal(fbRes.matchedClipName, expectedFallback);
  }

  // (b) Climactic `GUARD_CRUSH_UNBLOCKABLE` Overhead Heavies across all 5 Rig families -> `Titan_Unblockable_Sky_Cleave` + rig fallback!
  for (const [titanId, expectedRigFallback] of [
    ['titan_01', 'Combo_Finish_Heavy'],   // RIG_A_KNIGHT
    ['titan_09', 'Combo_Finish_Heavy'],   // RIG_B_BRUTE
    ['titan_21', 'Dual_Cross_Scissor'],   // RIG_C_DUAL
    ['titan_22', 'Giant_Overhead_Smash'], // RIG_D_GIANT
    ['titan_26', 'ZeroMech_Hydraulic_Slam'], // RIG_E_MECH (Lamp-Engine)
  ]) {
    const sw = {
      moveName: 'Climactic Unblockable Sky Cleave',
      attackCategory: 'WEAPON_HEAVY',
      blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
      isChop: true,
      isFinalChainPip: true,
      trajectory: 'Up -> Down',
      scaledWindupSec: 0.85,
      activeWindowSec: 0.14,
    };
    const dbT = getTitanById(titanId);
    const primaryRes = resolveTitanSwingAnimAndSpeed(sw, dbT, mockWithBigMoves);
    assert.equal(
      primaryRes.matchedClipName,
      'Titan_Unblockable_Sky_Cleave',
      `${titanId} (${dbT.rigClass}) unblockable overhead finisher must route to Titan_Unblockable_Sky_Cleave`
    );
    assert.equal(primaryRes.apexFrac, 0.642);
    const fbRes = resolveTitanSwingAnimAndSpeed(sw, dbT, mockFallbackOnly);
    assert.equal(
      fbRes.matchedClipName,
      expectedRigFallback,
      `${titanId} (${dbT.rigClass}) must fall back gracefully to ${expectedRigFallback} when Sky_Cleave clip is absent`
    );
  }

  // 3) Physiological Human Windup Floors (`>= 520ms` kick/bash, `>= 620ms` unblockable heavy) across `BL 1`, `BL 25`, `BL 50` & `Wave 25`!
  for (const [bl, wave] of [[1, 0], [25, 0], [50, 0], [1, 25]]) {
    const floorFsm = new CombatFSM({
      bloodlineIndex: bl,
      survivorWave: wave,
      titanSpec: { id: 'titan_21', name: 'Isaude Pell, the Tallywife', rig: 'RIG_C_DUAL', level: 200, maxHP: 9000, speedScalar: 1.55 },
    });
    floorFsm.engageCombat(true);
    floorFsm.titan.hp = Math.floor(floorFsm.titan.maxHP * 0.25); // <35% rage speed-up active!

    floorFsm.startTitanChain([
      {
        moveName: 'Fast Kick',
        attackCategory: 'BODY_KICK_STOMP',
        parryable: false,
        trajectory: 'L -> R',
        windupDurationSec: 0.25, // intentionally sub-human raw input to test hard floor clamp!
      },
      {
        moveName: 'Fast Unblockable Sky Cleave',
        attackCategory: 'WEAPON_HEAVY',
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
        isChop: true,
        isFinalChainPip: true,
        trajectory: 'Up -> Down',
        windupDurationSec: 0.30, // intentionally sub-human raw input to test hard floor clamp!
      },
    ]);
    assert.ok(
      floorFsm.currentSwing.scaledWindupSec >= HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC - 1e-6,
      `BL ${bl} Wave ${wave} kick windup must respect >=520ms physiological floor, got ${floorFsm.currentSwing.scaledWindupSec}`
    );
    floorFsm._advanceChainOrNeutral();
    assert.ok(
      floorFsm.currentSwing.scaledWindupSec >= HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC - 1e-6,
      `BL ${bl} Wave ${wave} unblockable heavy windup must respect >=620ms physiological floor, got ${floorFsm.currentSwing.scaledWindupSec}`
    );
  }

  // 4) Live `InfinityBladeGame` `SHIELD_BROKEN` (`shieldHP === 0`) Forced-Dodge, Chain-Dodge, Mid-Combo Cancel & Parry Zero-Lockout Audit!
  const subAlerts = [];
  const game = new InfinityBladeGame({ rng: () => 0.99 }); // suppress random Clash so Parry Break is deterministic
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts) {
        if (opts?.subAlert) subAlerts.push({ text, tone });
      },
    },
  };

  const fsm = game.combatFSM;
  fsm.player.maxHP = 10000;
  fsm.player.hp = 10000;
  fsm.player.maxShieldHP = 2;
  fsm.player.shieldHP = 2;
  fsm.player.shieldBroken = false;
  fsm.titan.maxHP = 50000;
  fsm.titan.hp = 50000;
  fsm.titan.parriesRequiredToBreak = 1;

  // Step A: Block Hit 1 -> Shatters shield (`shieldHP === 0`, `shieldBroken === true`, `PLAYER_HIT_STAGGER` 0.35s)
  //         Buffer `DODGE_LEFT` DURING `PLAYER_HIT_STAGGER` -> must evade Hit 2 (`Titan_Shield_Bash_Kick`) with ZERO lockout!
  fsm.handleIntent({ type: 'BLOCK_START' });
  game.advanceTime(0.06);
  fsm.startTitanChain([
    {
      moveName: 'Shield-Shatter Opener',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'L -> R',
      windupDurationSec: 0.58,
      shieldDrainPoints: 4,
      blockBehavior: 'BLOCKABLE',
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Followup Spartan Shield-Bash Kick',
      attackCategory: 'SHIELD_BASH',
      parryable: false,
      trajectory: 'L -> R',
      validDodges: ['LEFT'],
      windupDurationSec: 0.56,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Opposite Sweep',
      attackCategory: 'BODY_KICK',
      parryable: false,
      trajectory: 'R -> L',
      validDodges: ['RIGHT'],
      windupDurationSec: 0.56,
      triggersBreakOnDefense: { parry: false, dodge: false, block: false },
    },
    {
      moveName: 'Parryable Blade Followup',
      attackCategory: 'WEAPON_LIGHT',
      parryable: true,
      trajectory: 'L -> R',
      windupDurationSec: 0.52,
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
      isFinalChainPip: true,
    },
  ]);

  while (fsm.state !== DUEL_STATES.PLAYER_HIT_STAGGER) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.player.shieldHP, 0);
  assert.equal(fsm.player.shieldBroken, true);
  assert.equal(fsm.block.held, false, 'Shattered shield must release block.held cleanly');

  // Press & hold `DODGE_LEFT` mid-stagger (`0.18s` before stagger ends)!
  game.advanceTime(0.15);
  assert.equal(fsm.state, DUEL_STATES.PLAYER_HIT_STAGGER);
  fsm.handleIntent({ type: 'DODGE_LEFT' });

  // Step out of `PLAYER_HIT_STAGGER` into Hit 2 (`SHIELD_BASH` -> `Titan_Shield_Bash_Kick`)
  while (fsm.state === DUEL_STATES.PLAYER_HIT_STAGGER) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP);
  assert.equal(
    game._lastTitanSwingRouting?.playedClip,
    'Titan_Shield_Bash_Kick',
    'Hit 2 SHIELD_BASH must play Titan_Shield_Bash_Kick'
  );
  assert.notEqual(
    fsm.dodge.phase,
    'NONE',
    'DODGE_LEFT buffered during Shield-Break stagger must fire immediately on frame 1 of Hit 2 windup'
  );
  assert.equal(fsm.dodge.side, 'LEFT');

  const hpAfterShatter = fsm.player.hp;
  const dodgesBeforeHit2 = fsm.metrics.dodges;
  while (fsm.chainIndex === 1) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.metrics.dodges, dodgesBeforeHit2 + 1, 'Buffered DODGE_LEFT must cleanly evade Hit 2');
  assert.equal(fsm.player.hp, hpAfterShatter, 'Renn must take 0 damage when evading Hit 2 with broken shield');

  // Step B: On Hit 3 (`BODY_KICK` `R -> L`, requires `RIGHT`), tap `BLOCK_START` (must emit `SHIELD BROKEN!` sub-alert
  //         with 0ms lockout) and immediately switch/chain into `DODGE_RIGHT`!
  subAlerts.length = 0;
  fsm.handleIntent({ type: 'BLOCK_START' });
  assert.equal(
    subAlerts.some((a) => a.text === 'SHIELD BROKEN!'),
    true,
    'Pressing Block with shattered shield must emit SHIELD BROKEN! sub-alert without locking controls'
  );
  fsm.handleIntent({ type: 'DODGE_RIGHT' });
  assert.equal(fsm.dodge.side, 'RIGHT', 'Renn must immediately switch/chain into DODGE_RIGHT with zero lockout');
  assert.equal(
    game._lastTitanSwingRouting?.playedClip,
    'Titan_Shield_Bash_Kick',
    'Hit 3 BODY_KICK must also play Titan_Shield_Bash_Kick'
  );
  while (fsm.chainIndex === 2) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.metrics.dodges, dodgesBeforeHit2 + 2, 'Chained DODGE_RIGHT must evade Hit 3');
  assert.equal(fsm.player.hp, hpAfterShatter);

  // Step C: On Hit 4 (`WEAPON_LIGHT` `L -> R`), release Dodge and execute a sword `PARRY` (`DIR.L`) while `shieldBroken === true`!
  fsm.handleIntent({ type: 'DODGE_END', side: 'RIGHT' });
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(
    fsm.state,
    DUEL_STATES.BREAK_STUN_WINDOW,
    'Sword PARRY must remain 100% responsive even when Renn shield is shattered (shieldHP === 0)'
  );
  assert.equal(fsm.parryCounterWindow.active, true);

  // Step D: Mid-Combo Defensive Cancel (`>= 0.200s` into slash) -> `DODGE_LEFT` against `Titan_Unblockable_Sky_Cleave`!
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(fsm.slashBuffer.isSwinging(), true);
  game.advanceTime(0.21); // Reach 0.200s DEFENSIVE_CANCEL_TIME_SEC window!
  fsm.handleIntent({ type: 'DODGE_LEFT' });
  assert.equal(fsm.slashBuffer.isSwinging(), false, 'Mid-combo Dodge at >=0.200s must cancel active slash cleanly');
  assert.equal(fsm.dodge.side, 'LEFT');
  fsm.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
  game.advanceTime(0.60);

  // Launch `Titan_Unblockable_Sky_Cleave` while `shieldBroken === true` and evade via `DODGE_RIGHT` -> `DODGE_BREAK`!
  fsm._enterNeutralStandoff(0.1);
  fsm.startTitanChain([
    {
      moveName: 'Execution Sky Cleave',
      attackCategory: 'WEAPON_HEAVY',
      blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
      isChop: true,
      isFinalChainPip: true,
      trajectory: 'Up -> Down',
      windupDurationSec: 0.72,
      triggersBreakOnDefense: { parry: false, dodge: true, block: false },
    },
  ]);
  assert.equal(
    game._lastTitanSwingRouting?.playedClip,
    'Titan_Unblockable_Sky_Cleave',
    'Climactic GUARD_CRUSH_UNBLOCKABLE chop must play Titan_Unblockable_Sky_Cleave'
  );
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  fsm.stateTimerSec = 0.08;
  fsm.handleIntent({ type: 'DODGE_RIGHT' });
  while (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Evading Titan_Unblockable_Sky_Cleave must open DODGE_BREAK');
  assert.equal(fsm.player.hp, hpAfterShatter, 'Renn must survive entire shattered-shield gauntlet with 0 damage taken');

  game.destroy();
});

test('Cycle 16 HumanPlaytestBot Rich Tactical Telemetry (`getSummary()` Mastery Counters & `impossibleWindupsObserved` Gate)', async () => {
  const { InfinityBladeGame } = await import('../public/js/main.js');
  const { HumanPlaytestBot } = await import('../public/js/qa/human_playtest_bot.js');

  const game = new InfinityBladeGame({ rng: () => 0.99 }); // deterministic (no random Clash override)
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });

  const bot = new HumanPlaytestBot(game, { mountHUD: false, humanLatencyMs: 250 });
  const fsm = game.combatFSM;
  fsm.player.maxHP = 10000;
  fsm.player.hp = 10000;
  fsm.titan.maxHP = 100000;
  fsm.titan.hp = 100000;
  fsm.titan.parriesRequiredToBreak = 1;
  fsm.player.ring = {
    id: 'rng_05',
    name: 'Four-Winds Knot',
    baseCooldownSec: 15,
    spells: [{ id: 'fire', tier: 2 }],
  };
  fsm.magicController.configureRing(fsm.player.ring, 20);
  fsm.input.magicEquipped = true;

  const stepWithTelemetry = (frames) => {
    for (let i = 0; i < frames; i += 1) {
      game.stepFrame(FIXED_DT);
      bot.auditPassiveFrame(FIXED_DT);
    }
  };

  // 1) Perfect Parry (`TITAN_ACTIVE_SWING`) -> `PARRY_BREAK` -> `1.35x` `RIPOSTE!` (`parriesLanded = 1`, `ripostesLanded = 1`)
  fsm.startTitanChain([
    {
      moveName: 'Compliant Light Cut',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.52,
      parryable: true,
      triggersBreakOnDefense: { parry: true, dodge: false, block: false },
      isFinalChainPip: true,
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
    stepWithTelemetry(1);
  }
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  stepWithTelemetry(2);
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  stepWithTelemetry(2);

  // 2) Final-Swing Dodge -> `DODGE_BREAK` -> `1.20x` `DODGE COUNTER!` (`dodgesSucceeded = 1`, `dodgeCountersLanded = 1`)
  fsm._enterNeutralStandoff(0.1);
  fsm.startTitanChain([
    {
      moveName: 'Compliant Heavy Chop',
      attackCategory: 'WEAPON_HEAVY',
      isChop: true,
      trajectory: 'Up -> Down',
      windupDurationSec: 0.85,
      validDodges: ['LEFT', 'RIGHT'],
      triggersBreakOnDefense: { parry: true, dodge: true, block: false },
      isFinalChainPip: true,
    },
  ]);
  while (fsm.state !== DUEL_STATES.TITAN_ACTIVE_SWING) {
    stepWithTelemetry(1);
  }
  fsm.stateTimerSec = 0.08;
  fsm.handleIntent({ type: 'DODGE_LEFT' });
  while (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    stepWithTelemetry(1);
  }
  fsm.handleIntent({ type: 'DODGE_END', side: 'LEFT' });
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
  stepWithTelemetry(2);

  // 3) Stab (`stabsLanded = 1`), Super (`supersCast = 1`), and Magic Spell (`spellsCast = 1`)
  fsm.stabManager.spawnSequence([{ socket: 'chest' }], 1.0);
  fsm._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
  fsm.handleIntent({ type: 'STAB_KEY_TAP' });
  stepWithTelemetry(2);

  fsm._enterNeutralStandoff(0.5);
  fsm.superMeter = 100;
  fsm.handleIntent({ type: 'SUPER_TAP' });
  stepWithTelemetry(160); // Complete Super burst + slow-mo window -> Dizzy

  fsm._enterNeutralStandoff(0.5);
  fsm.magicController.cooldownRemainingSec = 0;
  fsm.handleIntent({ type: 'MAGIC_TAP' });
  fsm.handleIntent({ type: 'RUNE_QUICK_KEY', slotIndex: 0 });
  stepWithTelemetry(60);

  const summary = bot.getSummary();
  assert.equal(summary.parriesLanded, 1);
  assert.equal(summary.ripostesLanded, 1);
  assert.equal(summary.dodgesSucceeded, 1);
  assert.equal(summary.dodgeCountersLanded, 1);
  assert.equal(summary.stabsLanded, 1);
  assert.equal(summary.supersCast, 1);
  assert.equal(summary.spellsCast, 1);
  assert.equal(summary.impossibleWindupsObserved, 0, 'Compliant >=420ms/620ms windups must record 0 impossibleWindupsObserved');
  assert.equal(summary.windupsAudited, 2);

  // 4) Verify `impossibleWindupsObserved` catches a synthetic malformed sub-floor windup (`0.25s < 0.42s`)!
  fsm._enterState(DUEL_STATES.TITAN_WINDUP, 0.25);
  fsm.currentSwing = {
    moveName: 'Synthetic Sub-Floor Glitch Strike',
    attackCategory: 'WEAPON_LIGHT',
    trajectory: 'L -> R',
    scaledWindupSec: 0.25,
  };
  bot.auditPassiveFrame(FIXED_DT);
  assert.equal(bot.getSummary().impossibleWindupsObserved, 1, 'Sub-420ms windup must increment impossibleWindupsObserved');

  game.destroy();
});

test('Cycle 17 Live Boss <35% Rage / Phase-2 3D Enrage Auras (`setBossEnrageAura`) & 5-Hit Combo Escalation (`24 -> 38 -> 54 -> 70` Sparks, Hitstop/Punch & Sub-Callouts)', async () => {
  const {
    InfinityBladeGame,
    COMBO_ESCALATION_SPARK_COUNTS,
    computeComboEscalationProfile,
    BOSS_ENRAGE_AURA_PALETTES,
    resolveBossEnrageAuraState,
  } = await import('../public/js/main.js');

  // 1) Pure mathematical verification of `resolveBossEnrageAuraState` & `COMBO_ESCALATION_SPARK_COUNTS`
  assert.deepEqual(COMBO_ESCALATION_SPARK_COUNTS, [24, 38, 54, 70]);
  assert.deepEqual(
    resolveBossEnrageAuraState({ id: 'titan_09', hp: 400, maxHP: 1000 }, DUEL_STATES.NEUTRAL_STANDOFF),
    { intensity: 0.0, palette: null }
  );
  assert.equal(
    resolveBossEnrageAuraState({ id: 'titan_09', hp: 300, maxHP: 1000 }, DUEL_STATES.NEUTRAL_STANDOFF).palette,
    BOSS_ENRAGE_AURA_PALETTES.RAGE_CRIMSON
  );
  assert.equal(
    resolveBossEnrageAuraState({ id: 'titan_07', isRaidriar: true, raidriarPhase2: true, hp: 320, maxHP: 1000 }, DUEL_STATES.NEUTRAL_STANDOFF).palette,
    BOSS_ENRAGE_AURA_PALETTES.HELIO_AEGIS
  );
  assert.equal(
    resolveBossEnrageAuraState({ id: 'titan_28', hp: 450, maxHP: 1000 }, DUEL_STATES.NEUTRAL_STANDOFF).palette,
    BOSS_ENRAGE_AURA_PALETTES.MECH_ARC
  );
  assert.equal(
    resolveBossEnrageAuraState({ id: 'titan_08', isArcharin: true, hp: 450, maxHP: 1000 }, DUEL_STATES.NEUTRAL_STANDOFF).palette,
    BOSS_ENRAGE_AURA_PALETTES.VOID_VIOLET
  );
  assert.equal(
    resolveBossEnrageAuraState({ id: 'titan_07', isRaidriar: true, raidriarPhase2: true, hp: 300, maxHP: 1000 }, DUEL_STATES.FINISHING_BONUS_PHASE).intensity,
    0.0
  );

  // 2) Live `InfinityBladeGame` wiring of `renderer.setBossEnrageAura('titan', intensity, auraPalette)` + clean resets!
  const auraCalls = [];
  const sparkCounts = [];
  const punchStrengths = [];
  const hitstops = [];
  const subAlerts = [];

  const game = new InfinityBladeGame({ rng: () => 0.99 });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });

  game.renderer.setBossEnrageAura = (actorId, intensity, palette) => {
    auraCalls.push({ actorId, intensity, palette });
  };
  const origSpawnSparks = game.renderer.vfx.spawnParrySparks.bind(game.renderer.vfx);
  game.renderer.vfx.spawnParrySparks = (pos, dir, count) => {
    sparkCounts.push(count);
    return origSpawnSparks(pos, dir, count);
  };
  const origPunch = game.renderer.camera.triggerImpactPunch.bind(game.renderer.camera);
  game.renderer.camera.triggerImpactPunch = (opts = {}) => {
    punchStrengths.push(opts.strength ?? opts.intensity ?? 0);
    return origPunch(opts);
  };
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts) {
        if (opts?.subAlert) subAlerts.push({ text, tone });
      },
    },
  };

  const fsm = game.combatFSM;
  fsm.titan.maxHP = 1000;

  // (a) Standard Wrecker >= 35% HP -> `0.0` -> drops `< 35%` HP -> `'RAGE_CRIMSON'`!
  fsm.titan.id = 'titan_09';
  fsm.titan.isRaidriar = false;
  fsm.titan.hp = 500;
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.intensity, 0.0);
  fsm.titan.hp = 250; // 25% < 35%
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.actorId, 'titan');
  assert.equal(auraCalls.at(-1)?.palette, 'RAGE_CRIMSON');
  assert.ok((auraCalls.at(-1)?.intensity ?? 0) > 0.62);

  // (b) `titan_28` Bellman `< 50%` HP -> `'MECH_ARC'`!
  fsm.titan.id = 'titan_28';
  fsm.titan.hp = 420; // 42% < 50%
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.palette, 'MECH_ARC');
  assert.ok((auraCalls.at(-1)?.intensity ?? 0) > 0.68);

  // (c) `titan_08` the Cantor `< 50%` HP -> `'VOID_VIOLET'`!
  fsm.titan.id = 'titan_08';
  fsm.titan.hp = 400; // 40% < 50%
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.palette, 'VOID_VIOLET');
  assert.ok((auraCalls.at(-1)?.intensity ?? 0) > 0.68);

  // (d) `titan_07` the Keeper Phase 2 -> `'HELIO_AEGIS'`!
  fsm.titan.id = 'titan_07';
  fsm.titan.isRaidriar = true;
  fsm.titan.raidriarPhase2 = true;
  fsm.titan.hp = 300;
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.palette, 'HELIO_AEGIS');
  assert.ok((auraCalls.at(-1)?.intensity ?? 0) >= 0.78);

  // (e) Clean reset to `0.0` on room transition (`enterNode`), defeat (`BATTLE_DEFEAT`), and victory (`TITAN_DEFEATED` / `BATTLE_VICTORY`)!
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  assert.equal(game._lastBossEnrageAura?.intensity, 0.0, 'Room transition must reset boss enrage aura to 0.0');

  game.combatFSM.titan.maxHP = 1000;
  game.combatFSM.titan.hp = 200; // Enraged (`RAGE_CRIMSON`)
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.palette, 'RAGE_CRIMSON');
  game.combatFSM._emit('BATTLE_DEFEAT', { counterHitsLanded: 0 });
  assert.equal(auraCalls.at(-1)?.intensity, 0.0, 'Player defeat must reset boss enrage aura to 0.0');
  assert.equal(auraCalls.at(-1)?.palette, null);

  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.combatFSM.titan.maxHP = 1000;
  game.combatFSM.titan.hp = 200;
  game.stepFrame(FIXED_DT);
  assert.equal(auraCalls.at(-1)?.palette, 'RAGE_CRIMSON');
  game.combatFSM._emit('TITAN_DEFEATED', { titanId: 'titan_09', rigClass: 'RIG_B_BRUTE' });
  assert.equal(auraCalls.at(-1)?.intensity, 0.0, 'Wrecker defeat / victory must reset boss enrage aura to 0.0');

  // 3) 5-Hit `ULTRA` Combo Escalation (`L -> R -> U -> D -> L`) & 3-Hit `BIG`/`HUGE` + 4-Hit `MEGA` Escalation!
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  // Re-install UI spy after enterNode
  game.ui.combatHUD.showCallout = (text, tone, opts) => {
    if (opts?.subAlert) subAlerts.push({ text, tone });
  };
  const cFsm = game.combatFSM;
  cFsm.titan.maxHP = 100000;
  cFsm.titan.hp = 100000;
  cFsm.player.weapon = { id: 'wpn_01', name: 'Ship\'s Cutlass', element: null, elementBonus: 0 };

  // Test 5-hit `ULTRA` chain (`L, R, U, D, L`): Hits `[1, 3, 4, 5]` must escalate sparks `24 -> 38 -> 54 -> 70`,
  // and `visualHitstopSec` + `punchStrength` must strictly escalate across all 5 hits `1 < 2 < 3 < 4 < 5`!
  cFsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  sparkCounts.length = 0;
  punchStrengths.length = 0;
  hitstops.length = 0;
  subAlerts.length = 0;
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    cFsm.hitstopTimerSec = 0;
    cFsm.slashBuffer.reset();
    cFsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
    hitstops.push(game._lastComboEscalation?.visualHitstopSec ?? 0);
  }
  assert.deepEqual(
    [sparkCounts[0], sparkCounts[2], sparkCounts[3], sparkCounts[4]],
    [24, 38, 54, 70],
    `Expected progressive spark bursts 24 -> 38 -> 54 -> 70 across Hits [1, 3, 4, 5], got ${JSON.stringify(sparkCounts)}`
  );
  for (let i = 1; i < 5; i += 1) {
    assert.ok(
      hitstops[i] > hitstops[i - 1],
      `Hit ${i + 1} hitstop (${hitstops[i]}) must exceed Hit ${i} (${hitstops[i - 1]})`
    );
    assert.ok(
      punchStrengths[i] > punchStrengths[i - 1],
      `Hit ${i + 1} camera punch (${punchStrengths[i]}) must exceed Hit ${i} (${punchStrengths[i - 1]})`
    );
  }
  assert.deepEqual(
    subAlerts.map((s) => s.text),
    ['2-HIT COMBO', '3-HIT BIG COMBO!', '4-HIT HUGE COMBO!', '5-HIT ULTRA COMBO! (3.0x)']
  );

  // Also verify 3-Hit `BIG` (`HUGE_01`: `L, R, L` -> `38` sparks, `'3-HIT BIG COMBO! (2.0x)'`) and
  // 4-Hit `MEGA` (`MEGA_01`: `L, L, R, R` -> `54` sparks, `'4-HIT MEGA COMBO! (2.5x)'`)!
  sparkCounts.length = 0;
  subAlerts.length = 0;
  cFsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.R, DIR.L]) {
    cFsm.hitstopTimerSec = 0;
    cFsm.slashBuffer.reset();
    cFsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(sparkCounts.at(-1), 38);
  assert.equal(subAlerts.at(-1)?.text, '3-HIT BIG COMBO! (2.0x)');

  sparkCounts.length = 0;
  subAlerts.length = 0;
  cFsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.L, DIR.R, DIR.R]) {
    cFsm.hitstopTimerSec = 0;
    cFsm.slashBuffer.reset();
    cFsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(sparkCounts.at(-1), 54);
  assert.equal(subAlerts.at(-1)?.text, '4-HIT MEGA COMBO! (2.5x)');
  assert.equal(computeComboEscalationProfile({ hitNumber: 5, isFinisher: true, tier: 'ULTRA', tierRank: 3 }).sparkCount, 70);

  game.destroy();
});

test('Cycle 18 Store Zoom Toggle ([data-store-zoom-toggle] + Turntable Double-Click: HERO <-> FULL_BODY) & Sub-Bass Impact Bloom on 5-Hit ULTRA / 1.35x RIPOSTE!', async () => {
  const {
    InfinityBladeGame,
    STORE_ZOOM_MODES,
    SUB_BASS_IMPACT_TIERS,
    resolveSubBassImpactTier,
  } = await import('../public/js/main.js');

  assert.equal(STORE_ZOOM_MODES.HERO, 'HERO');
  assert.equal(STORE_ZOOM_MODES.FULL_BODY, 'FULL_BODY');
  assert.equal(SUB_BASS_IMPACT_TIERS.ULTRA, 'ULTRA');
  assert.equal(SUB_BASS_IMPACT_TIERS.RIPOSTE, 'RIPOSTE');
  assert.equal(resolveSubBassImpactTier({ isRiposte: true }), 'RIPOSTE');
  assert.equal(resolveSubBassImpactTier({ isFinisher: true, tierRank: 3 }), 'ULTRA');
  assert.equal(resolveSubBassImpactTier({ isFinisher: true, tierRank: 2 }), null);
  assert.equal(resolveSubBassImpactTier({ isFinisher: true, tierRank: 3, inSuperFlurry: true }), null);

  // Minimal EventTarget DOM harness to verify BOTH `[data-store-zoom-toggle]` click (with bubbling to `uiRoot`!)
  // AND turntable stage / `canvas` double-click (`dblclick`)!
  function createMockDomEnv() {
    const makeEl = (tag = 'div', docRef = null) => {
      const listeners = new Map();
      const classSet = new Set();
      const attrs = new Map();
      let _innerHTML = '';
      const el = {
        tagName: String(tag).toUpperCase(),
        ownerDocument: docRef,
        parentNode: null,
        children: [],
        dataset: {},
        disabled: false,
        value: '',
        style: {
          setProperty(k, v) {
            this[k] = v;
          },
        },
        textContent: '',
        get firstChild() {
          return el.children[0] || null;
        },
        get innerHTML() {
          return _innerHTML;
        },
        set innerHTML(html) {
          _innerHTML = String(html || '');
          el.children = [];
          const re = /<([a-z0-9]+)\b([^>]*)>/gi;
          let m;
          while ((m = re.exec(_innerHTML)) !== null) {
            const rawAttrs = m[2] || '';
            const clsMatch = rawAttrs.match(/\bclass="([^"]*)"/i);
            const idMatch = rawAttrs.match(/\bid="([^"]*)"/i);
            const dataMatches = [...rawAttrs.matchAll(/\b(data-[a-z0-9-]+)(?:="([^"]*)")?/gi)];
            if (clsMatch || idMatch || dataMatches.length > 0) {
              const child = makeEl(m[1], docRef);
              if (clsMatch) child.className = clsMatch[1];
              if (idMatch) {
                child.id = idMatch[1];
                child.setAttribute('id', idMatch[1]);
              }
              for (const dm of dataMatches) {
                child.setAttribute(dm[1], dm[2] ?? '');
              }
              el.appendChild(child);
            }
          }
        },
        className: '',
        classList: {
          add: (...c) => {
            c.forEach((x) => x && classSet.add(x));
            el.className = [...classSet].join(' ');
          },
          remove: (...c) => {
            c.forEach((x) => classSet.delete(x));
            el.className = [...classSet].join(' ');
          },
          toggle: (c, force) => {
            const on = force !== undefined ? Boolean(force) : !classSet.has(c);
            if (on) classSet.add(c);
            else classSet.delete(c);
            el.className = [...classSet].join(' ');
            return on;
          },
          contains: (c) =>
            classSet.has(c) || String(el.className || '').split(/\s+/).includes(c),
        },
        setAttribute(k, v) {
          attrs.set(k, String(v));
        },
        getAttribute(k) {
          return attrs.has(k) ? attrs.get(k) : null;
        },
        hasAttribute(k) {
          return attrs.has(k);
        },
        appendChild(child) {
          if (child) {
            child.parentNode = el;
            el.children.push(child);
          }
          return child;
        },
        append(...kids) {
          for (const k of kids) el.appendChild(k);
        },
        replaceChildren(...kids) {
          el.children = [];
          for (const k of kids) el.appendChild(k);
        },
        remove() {
          if (el.parentNode) {
            const idx = el.parentNode.children.indexOf(el);
            if (idx >= 0) el.parentNode.children.splice(idx, 1);
            el.parentNode = null;
          }
        },
        addEventListener(type, fn) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type).push(fn);
        },
        removeEventListener(type, fn) {
          const arr = listeners.get(type);
          if (!arr) return;
          const idx = arr.indexOf(fn);
          if (idx >= 0) arr.splice(idx, 1);
        },
        dispatchBubbling(type, extra = {}) {
          let stopped = false;
          const evt = {
            type,
            target: el,
            clientX: 600,
            clientY: 220,
            cancelable: true,
            defaultPrevented: false,
            preventDefault() {
              this.defaultPrevented = true;
            },
            stopPropagation() {
              stopped = true;
            },
            ...extra,
          };
          let cur = el;
          while (cur && !stopped) {
            const fns = cur._listeners?.get(type);
            if (fns) {
              for (const fn of [...fns]) fn(evt);
            }
            cur = cur.parentNode;
          }
          return evt;
        },
        matchesSelector(sel) {
          const parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
          const curClasses = new Set([
            ...classSet,
            ...String(el.className || '').split(/\s+/).filter(Boolean),
          ]);
          return parts.some((p) => {
            if (p.startsWith('[') && p.endsWith(']')) {
              const body = p.slice(1, -1);
              const eq = body.indexOf('=');
              if (eq < 0) return attrs.has(body);
              const k = body.slice(0, eq).trim();
              const v = body.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
              return attrs.get(k) === v;
            }
            if (p.startsWith('.')) return curClasses.has(p.slice(1));
            return el.tagName === p.toUpperCase();
          });
        },
        closest(sel) {
          let cur = el;
          while (cur) {
            if (cur.matchesSelector?.(sel)) return cur;
            cur = cur.parentNode;
          }
          return null;
        },
        querySelector(sel) {
          for (const child of el.children) {
            if (child.matchesSelector?.(sel)) return child;
            const found = child.querySelector?.(sel);
            if (found) return found;
          }
          return null;
        },
        querySelectorAll(sel) {
          const out = [];
          const visit = (node) => {
            for (const child of node.children || []) {
              if (child.matchesSelector?.(sel)) out.push(child);
              visit(child);
            }
          };
          visit(el);
          return out;
        },
        getBoundingClientRect() {
          return { left: 0, top: 0, width: 960, height: 540 };
        },
        _listeners: listeners,
      };
      return el;
    };

    const doc = {
      documentElement: { style: { setProperty() {} } },
      defaultView: {
        innerWidth: 960,
        innerHeight: 540,
        addEventListener() {},
        removeEventListener() {},
      },
      createElement(tag) {
        return makeEl(tag, doc);
      },
    };
    const canvas = makeEl('canvas', doc);
    canvas.width = 960;
    canvas.height = 540;
    const uiRoot = makeEl('div', doc);
    return { doc, canvas, uiRoot };
  }

  const { canvas, uiRoot } = createMockDomEnv();
  const zoomCalls = [];
  const subBoomCalls = [];
  const game = new InfinityBladeGame({ canvas, uiRoot, rng: () => 0.5 });
  const origSetStoreZoom = game.renderer.setStoreZoomMode.bind(game.renderer);
  game.renderer.setStoreZoomMode = (mode) => {
    zoomCalls.push(mode);
    return origSetStoreZoom(mode);
  };
  const origSubBoom = game.audio.playImpactSubBoom.bind(game.audio);
  game.audio.playImpactSubBoom = (tier, opts) => {
    const res = origSubBoom(tier, opts);
    subBoomCalls.push({ tier, res });
    return res;
  };

  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  assert.equal(game.storeZoomMode, 'HERO', 'Store zoom must default to HERO (waist-up portrait)');

  // 1) Open Character Store -> `renderer.setStoreZoomMode('HERO')` synced & `[data-store-zoom-toggle]` rendered!
  await game.openCharacterStore();
  assert.equal(game.phase, 'STORE');
  assert.equal(zoomCalls.at(-1), 'HERO');
  const zoomBtn = uiRoot.querySelector('[data-store-zoom-toggle]');
  assert.ok(zoomBtn, 'CharacterStoreUI must render [data-store-zoom-toggle] inside uiRoot');
  assert.equal(zoomBtn.getAttribute('data-zoom-mode'), 'HERO');

  // 2) Clicking `[data-store-zoom-toggle]` bubbles through `uiRoot` and toggles strictly ONCE per click!
  zoomBtn.dispatchBubbling('click');
  await Promise.resolve();
  assert.equal(game.storeZoomMode, 'FULL_BODY', 'First click on [data-store-zoom-toggle] must switch HERO -> FULL_BODY (no double-toggle)');
  assert.equal(game.renderer.storeZoomMode, 'FULL_BODY');
  assert.equal(zoomBtn.getAttribute('data-zoom-mode'), 'FULL_BODY');

  zoomBtn.dispatchBubbling('click');
  await Promise.resolve();
  assert.equal(game.storeZoomMode, 'HERO', 'Second click on [data-store-zoom-toggle] must switch FULL_BODY -> HERO');
  assert.equal(game.renderer.storeZoomMode, 'HERO');
  assert.equal(zoomBtn.getAttribute('data-zoom-mode'), 'HERO');

  // 3) Double-clicking (`dblclick`) on the Store 3D Turntable stage (`.ib-inv-right-stage`) and `canvas` toggles `HERO <-> FULL_BODY`!
  const rightStage = uiRoot.querySelector('.ib-inv-right-stage');
  assert.ok(rightStage, 'Store right turntable stage must exist');
  rightStage.dispatchBubbling('dblclick');
  assert.equal(game.storeZoomMode, 'FULL_BODY', 'Stage dblclick in STORE must toggle HERO -> FULL_BODY');
  assert.equal(uiRoot.querySelector('[data-store-zoom-toggle]')?.getAttribute('data-zoom-mode'), 'FULL_BODY');

  canvas.dispatchBubbling('dblclick');
  assert.equal(game.storeZoomMode, 'HERO', 'Canvas dblclick in STORE must toggle FULL_BODY -> HERO');

  // Double-clicking inside `.ib-inv-left-rail` in STORE must NOT toggle zoom
  const leftRail = uiRoot.querySelector('.ib-inv-left-rail');
  assert.ok(leftRail);
  leftRail.dispatchBubbling('dblclick');
  assert.equal(game.storeZoomMode, 'HERO', 'Double-clicking left inventory carousel must not toggle Store zoom');

  // Double-clicking `canvas` during `COMBAT` must NOT toggle Store zoom
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  assert.equal(game.phase, 'COMBAT');
  canvas.dispatchBubbling('dblclick');
  assert.equal(game.storeZoomMode, 'HERO', 'Canvas dblclick during COMBAT must not mutate Store zoom');

  // 4) Sub-Bass Impact Bloom (`playImpactSubBoom`) on `1.35x RIPOSTE!` & `5-Hit ULTRA` Finishers!
  const fsm = game.combatFSM;
  fsm.titan.maxHP = 200000;
  fsm.titan.hp = 200000;
  fsm.titan.parriesRequiredToBreak = 1;

  // (a) Perfect Parry (`ACTIVE_SWING`) -> `1.35x RIPOSTE!` triggers `playImpactSubBoom('RIPOSTE')`!
  subBoomCalls.length = 0;
  fsm.startTitanChain([
    {
      moveName: 'Test Heavy Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.60,
      parryable: true,
      validDodges: ['LEFT'],
      blockBehavior: 'BLOCKABLE',
      isFinalChainPip: true,
    },
  ]);
  // Step right into `TITAN_ACTIVE_SWING` (`0.60s` windup) and opposing-parry (`DIR.L`)
  game.advanceTime(0.62);
  assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.parryCounterWindow.active, true);

  fsm.hitstopTimerSec = 0;
  fsm.slashBuffer.reset();
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
  assert.equal(subBoomCalls.length, 1, '1.35x RIPOSTE! strike must trigger playImpactSubBoom once');
  assert.equal(subBoomCalls[0].tier, 'RIPOSTE');
  assert.equal(game._lastImpactSubBoom?.tier, 'RIPOSTE');
  assert.equal(game._lastImpactSubBoom?.usedFallbackSfx, false);

  // (b) Normal slashes, `3-Hit BIG` (`L, R, L`), and `4-Hit MEGA` (`L, L, R, R`) do NOT trigger sub-boom!
  subBoomCalls.length = 0;
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.R, DIR.L]) {
    fsm.hitstopTimerSec = 0;
    fsm.slashBuffer.reset();
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.L, DIR.R, DIR.R]) {
    fsm.hitstopTimerSec = 0;
    fsm.slashBuffer.reset();
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(subBoomCalls.length, 0, '3-Hit BIG and 4-Hit MEGA must reserve sub-bass bloom for RIPOSTE & 5-Hit ULTRA');

  // (c) `5-Hit ULTRA` (`L, R, U, D, L`) triggers `playImpactSubBoom('ULTRA')` on the 5th finisher strike!
  subBoomCalls.length = 0;
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    fsm.hitstopTimerSec = 0;
    fsm.slashBuffer.reset();
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(subBoomCalls.length, 1, '5-Hit ULTRA finisher must trigger playImpactSubBoom once on Hit 5');
  assert.equal(subBoomCalls[0].tier, 'ULTRA');
  assert.equal(game._lastImpactSubBoom?.tier, 'ULTRA');

  // (d) Graceful low-end `playSFX` fallback when custom/mock audio object lacks `playImpactSubBoom`!
  const fallbackSfxCalls = [];
  game.audio = {
    unlockAudio() {},
    stopMusic() {},
    playSFX(id, opts) {
      fallbackSfxCalls.push({ id, opts });
    },
  };
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const d of [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L]) {
    fsm.hitstopTimerSec = 0;
    fsm.slashBuffer.reset();
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
  }
  assert.equal(game._lastImpactSubBoom?.tier, 'ULTRA');
  assert.equal(game._lastImpactSubBoom?.usedFallbackSfx, true);
  assert.equal(
    fallbackSfxCalls.some((c) => c.id === 'hit_ultra' && c.opts?.subBoomFallback === true),
    true,
    'Missing playImpactSubBoom must gracefully fall back to low-pitched hit_ultra SFX'
  );

  game.destroy();
});

test('Cycle 19 8-Octant Swipe Classification & Human-Angle (±22°) Opposing Parry Cone Matrix (PERFECT_PARRY + NORMAL_PARRY + 90°/180° WRONG PARRY ANGLE! Rejection)', async () => {
  const {
    InfinityBladeGame,
    CANONICAL_EIGHT_OCTANTS,
    PARRY_ANGLE_TOLERANCE_SPEC,
    classifySwipeVectorToOctant,
    resolveEnemySwingTrajectory,
    evaluateParryAngle,
  } = await import('../public/js/main.js');

  assert.equal(CANONICAL_EIGHT_OCTANTS.length, 8);
  assert.equal(PARRY_ANGLE_TOLERANCE_SPEC.humanThumbVarianceDeg, 22.0);
  assert.equal(PARRY_ANGLE_TOLERANCE_SPEC.octantHalfSectorDeg, 22.5);
  assert.equal(PARRY_ANGLE_TOLERANCE_SPEC.opposingConeHalfAngleDeg, 45.0);

  const degToVec = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return { x: Math.cos(rad), y: Math.sin(rad) };
  };

  // 1) Exhaustive 8-Octant Swipe Classification (`L2R`, `R2L`, `U2D`, `D2U`, `UL2DR`, `UR2DL`, `DL2UR`, `DR2UL`)
  //    across 11 human thumb-angle offsets per octant (`[-22.4°, -22°, -18°, -12°, -6°, 0°, +6°, +12°, +18°, +22°, +22.4°]`):
  //    Both pure `classifySwipeVectorToOctant` AND live `CombatInputController` touch drags (`pointerDown -> pointerMove`)
  //    AND 3D `.glb` clip selection on Renn must succeed `88 / 88 (100%)`!
  const humanOffsetsDeg = [-22.4, -22, -18, -12, -6, 0, 6, 12, 18, 22, 22.4];
  const touchInput = new CombatInputController({ viewportWidth: 960, viewportHeight: 540 });

  const game = new InfinityBladeGame({ rng: () => 0.99 }); // suppress random Clash QTE so every parry resolves deterministically
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });

  const subAlerts = [];
  const callouts = [];
  game.ui = {
    destroy() {},
    showScreen() {},
    showAchievementToast() {},
    combatHUD: {
      update() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout(text, tone, opts) {
        callouts.push({ text, tone, opts });
        if (opts?.subAlert) subAlerts.push({ text, tone, opts });
      },
    },
  };

  let octantTrials = 0;
  for (const oct of CANONICAL_EIGHT_OCTANTS) {
    // Verify compact slashCode (`L2R..DR2UL`) & arrow trajectory (`L -> R..UL -> DR`) parse identically!
    const parsedArrow = resolveEnemySwingTrajectory(oct.trajectory);
    const parsedCompact = resolveEnemySwingTrajectory(oct.slashCode);
    const parsedClip = resolveEnemySwingTrajectory(oct.animClip);
    assert.equal(parsedArrow.travelDir, oct.dir);
    assert.equal(parsedCompact.travelDir, oct.dir);
    assert.equal(parsedClip.travelDir, oct.dir);

    for (const deltaDeg of humanOffsetsDeg) {
      const testDeg = oct.centerAngleDeg + deltaDeg;
      const v = degToVec(testDeg);

      // (a) Direct classifier check (including scaled non-unit displacement `90pt * v`)
      const classified = classifySwipeVectorToOctant(v.x * 90, v.y * 90);
      assert.equal(classified.valid, true);
      assert.equal(
        classified.dir,
        oct.dir,
        `Swipe at ${oct.slashCode} (${oct.centerAngleDeg}° + ${deltaDeg}°) must quantize to ${oct.slashCode}`
      );
      assert.equal(classified.slashCode, oct.slashCode);
      assert.equal(classified.animClip, oct.animClip);
      assert.equal(classified.resolvedGlbClip, oct.resolvedGlbClip);

      // (b) Live `CombatInputController` touch gesture (`pointerDown` at center `(480, 270)` -> `pointerMove` `130px` along `v`)
      touchInput.drainIntents();
      const pid = 100 + octantTrials;
      touchInput.pointerDown(pid, 480, 270, 1.0);
      touchInput.pointerMove(pid, 480 + v.x * 130, 270 + v.y * 130, 1.04);
      touchInput.pointerUp(pid, 480 + v.x * 130, 270 + v.y * 130, 1.05);
      const intents = touchInput.drainIntents();
      assert.equal(intents.length, 1);
      assert.equal(intents[0].type, 'SLASH_SWIPE');
      assert.equal(intents[0].dir, oct.dir);

      // (c) Verify Renn plays the exact corresponding 8-way directional `.glb` slash clip in open stun window!
      const fsm = game.combatFSM;
      fsm.titan.maxHP = 500000;
      fsm.titan.hp = 500000;
      fsm._enterBreakWindow('PARRY_BREAK', 4.0, 8);
      fsm.comboTracker.resetChain();
      fsm.slashBuffer.reset();
      fsm.hitstopTimerSec = 0;
      fsm.handleIntent(intents[0]);
      assert.equal(
        game.sceneActors.siris.activeAnim?.name,
        oct.resolvedGlbClip,
        `Renn must play ${oct.resolvedGlbClip} for ${oct.slashCode} (${deltaDeg}° offset)`
      );

      octantTrials += 1;
    }
  }
  assert.equal(octantTrials, 88);

  // 2) Exhaustive 8-Octant × Multi-Angle Parry Matrix (`PERFECT_PARRY` in `ACTIVE_SWING` + `NORMAL_PARRY` in `LATE_WINDUP`):
  //    - Human opposing angles `[-22°, -15°, -8°, 0°, +8°, +15°, +22°]` MUST succeed `100%` (`0` false `'WRONG PARRY ANGLE!'` alerts)!
  //    - Perpendicular (`-90°`, `+90°`) & Same-Direction (`180°`, `+158°`, `-158°`) MUST reject `100%` with `'WRONG PARRY ANGLE!'`!
  const validParryOffsetsDeg = [-22, -15, -8, 0, 8, 15, 22];
  const rejectedParryOffsetsDeg = [
    { deltaDeg: -90, expectedReason: 'PERPENDICULAR_OR_OUTSIDE_CONE' },
    { deltaDeg: 90, expectedReason: 'PERPENDICULAR_OR_OUTSIDE_CONE' },
    { deltaDeg: 180, expectedReason: 'SAME_DIRECTION_WRONG_WAY' },
    { deltaDeg: 158, expectedReason: 'SAME_DIRECTION_WRONG_WAY' }, // 180° - 22°
    { deltaDeg: -158, expectedReason: 'SAME_DIRECTION_WRONG_WAY' }, // -180° + 22°
  ];

  const fsm = game.combatFSM;
  fsm.titan.parriesRequiredToBreak = 1;
  fsm.player.maxHP = 999999;
  fsm.player.hp = 999999;

  let perfectParryCount = 0;
  let normalParryCount = 0;
  let rejectedParryCount = 0;

  for (const enemyOct of CANONICAL_EIGHT_OCTANTS) {
    const oppOct = CANONICAL_EIGHT_OCTANTS[enemyOct.opposingDir];
    const oppCenterDeg = oppOct.centerAngleDeg;

    // Test both canonical trajectory formats (`'UL -> DR'` on even, `'UL2DR'` on odd trials)
    for (const deltaDeg of validParryOffsetsDeg) {
      const pVec = degToVec(oppCenterDeg + deltaDeg);
      const pDir = classifySwipeVectorToOctant(pVec.x, pVec.y).dir;
      assert.equal(pDir, oppOct.dir, `±22° around opposing ${oppOct.slashCode} must stay in ${oppOct.slashCode}`);

      // Pure math check (even with unnormalized vector `{ x: pVec.x * 64, y: pVec.y * 64 }`)
      const pureEval = evaluateParryAngle(
        { x: pVec.x * 64, y: pVec.y * 64 },
        { attackCategory: 'WEAPON_LIGHT', trajectory: enemyOct.slashCode, parryable: true }
      );
      assert.equal(pureEval.valid, true);
      assert.equal(pureEval.reason, 'VALID_OPPOSING_PARRY');
      assert.ok(Math.abs(pureEval.deviationFromOpposingDeg - Math.abs(deltaDeg)) < 0.05);

      // (a) `TITAN_ACTIVE_SWING` -> `PERFECT_PARRY` (`100%` success, `0` `'WRONG PARRY ANGLE!'`)
      subAlerts.length = 0;
      fsm.eventLog.length = 0;
      fsm.hitstopTimerSec = 0;
      fsm.slashBuffer.reset();
      fsm.startTitanChain([
        {
          moveName: `Enemy ${enemyOct.slashCode} Active`,
          attackCategory: 'WEAPON_LIGHT',
          trajectory: deltaDeg % 2 === 0 ? enemyOct.trajectory : enemyOct.slashCode,
          windupDurationSec: 0.56,
          parryable: true,
          isFinalChainPip: true,
        },
      ]);
      while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
        game.stepFrame(FIXED_DT);
      }
      assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: pDir, vector: pVec });

      assert.equal(
        fsm.state,
        DUEL_STATES.BREAK_STUN_WINDOW,
        `PERFECT_PARRY must succeed for enemy ${enemyOct.slashCode} with player ${oppOct.slashCode} (${deltaDeg}°)`
      );
      assert.equal(fsm.parryCounterWindow.active, true, 'PERFECT_PARRY must arm 1.35x RIPOSTE window');
      const perfEvt = fsm.eventLog.find((e) => e.type === 'PLAYER_PARRY_SUCCESS');
      assert.equal(perfEvt?.isPerfectParry, true);
      assert.equal(perfEvt?.parryQuality, 'PERFECT_PARRY');
      assert.equal(
        subAlerts.some((a) => a.text === 'WRONG PARRY ANGLE!'),
        false,
        `Zero false 'WRONG PARRY ANGLE!' alerts allowed within ±22° (${enemyOct.slashCode}, ${deltaDeg}°)`
      );
      perfectParryCount += 1;

      // (b) `TITAN_WINDUP` (`LATE_WINDUP`) -> `NORMAL_PARRY` (`100%` success, `0` `'WRONG PARRY ANGLE!'`)
      subAlerts.length = 0;
      fsm.eventLog.length = 0;
      fsm.hitstopTimerSec = 0;
      fsm.slashBuffer.reset();
      fsm.startTitanChain([
        {
          moveName: `Enemy ${enemyOct.slashCode} LateWindup`,
          attackCategory: 'WEAPON_LIGHT',
          trajectory: enemyOct.trajectory,
          windupDurationSec: 0.60,
          scratchable: false,
          parryable: true,
          isFinalChainPip: true,
        },
      ]);
      // Step to `0.30s` (`remainingToImpact = 0.30s <= 0.38s` late-windup parry window, still in `TITAN_WINDUP`!)
      game.advanceTime(0.30);
      assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP);
      fsm.handleIntent({ type: 'SLASH_SWIPE', dir: pDir, vector: pVec });

      assert.equal(
        fsm.state,
        DUEL_STATES.BREAK_STUN_WINDOW,
        `NORMAL_PARRY in LATE_WINDUP must succeed for enemy ${enemyOct.slashCode} (${deltaDeg}°)`
      );
      assert.equal(fsm.parryCounterWindow.active, false, 'NORMAL_PARRY in LATE_WINDUP must not arm Perfect-Parry Riposte');
      const normEvt = fsm.eventLog.find((e) => e.type === 'PLAYER_PARRY_SUCCESS');
      assert.equal(normEvt?.isPerfectParry, false);
      assert.equal(normEvt?.parryQuality, 'NORMAL_PARRY');
      assert.equal(subAlerts.some((a) => a.text === 'WRONG PARRY ANGLE!'), false);
      normalParryCount += 1;
    }

    // (c) Perpendicular (`±90°`) & Same-Direction (`180°` / `±158°` wrong way) MUST cleanly reject with `'WRONG PARRY ANGLE!'`
    //     in BOTH `ACTIVE_SWING` and `LATE_WINDUP`!
    for (const rej of rejectedParryOffsetsDeg) {
      const badVec = degToVec(oppCenterDeg + rej.deltaDeg);
      const badDir = classifySwipeVectorToOctant(badVec.x, badVec.y).dir;

      for (const phaseMode of ['ACTIVE_SWING', 'LATE_WINDUP']) {
        subAlerts.length = 0;
        fsm.eventLog.length = 0;
        fsm.hitstopTimerSec = 0;
        fsm.slashBuffer.reset();
        const parriesBefore = fsm.metrics.parries;
        const hpBefore = fsm.player.hp;

        fsm.startTitanChain([
          {
            moveName: `Enemy ${enemyOct.slashCode} Reject ${phaseMode}`,
            attackCategory: 'WEAPON_LIGHT',
            trajectory: enemyOct.trajectory,
            windupDurationSec: 0.56,
            scratchable: false,
            parryable: true,
            isFinalChainPip: true,
          },
        ]);

        if (phaseMode === 'ACTIVE_SWING') {
          while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
            game.stepFrame(FIXED_DT);
          }
          assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
        } else {
          // `0.30s` into `0.56s` windup (`windupPhaseSec = 0.32s`, `remainingToImpact = 0.26s <= 0.28s` late-windup window)
          game.advanceTime(0.30);
          assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP);
        }

        fsm.handleIntent({ type: 'SLASH_SWIPE', dir: badDir, vector: badVec });

        assert.equal(
          fsm.metrics.parries,
          parriesBefore,
          `Wrong angle (${rej.deltaDeg}° off opposing on ${enemyOct.slashCode} in ${phaseMode}) must NOT parry`
        );
        assert.ok(fsm.player.hp < hpBefore, 'Failed parry must allow enemy strike to connect');
        assert.equal(
          subAlerts.some((a) => a.text === 'WRONG PARRY ANGLE!'),
          true,
          `${rej.expectedReason} (${rej.deltaDeg}° on ${enemyOct.slashCode} in ${phaseMode}) must emit 'WRONG PARRY ANGLE!'`
        );
        assert.equal(game._lastParryMissedAngle?.windowPhase, phaseMode);
        assert.equal(game._lastParryMissedAngle?.reason, rej.expectedReason);
        assert.equal(game._lastParryMissedAngle?.idealOpposingDir, oppOct.dir);
        rejectedParryCount += 1;
      }
    }
  }

  assert.equal(perfectParryCount, 56, 'All 8 octants × 7 human angles (±22°) must succeed as PERFECT_PARRY');
  assert.equal(normalParryCount, 56, 'All 8 octants × 7 human angles (±22°) must succeed as NORMAL_PARRY');
  assert.equal(rejectedParryCount, 80, 'All 8 octants × 5 perpendicular/wrong-way angles × 2 phases must reject cleanly');

  game.destroy();
});

test('Cycle 20 Live RIG_D_GIANT 2-Stage Weapon-Disarm (CLUB -> PILLAR -> UNARMED + >=620ms Floors) & RIG_C_DUAL Twin-Strike Human Fairness (250ms Latency)', async () => {
  const {
    InfinityBladeGame,
    GIANT_WEAPON_STAGES,
    GIANT_DISARM_EVENTS,
    getGiantWeaponStage,
    DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,
    buildDualWieldTwinCombo,
  } = await import('../public/js/main.js');
  const { ATTACK_CHAINS } = await import('../public/js/combat/enemy_ai.js');

  assert.equal(GIANT_WEAPON_STAGES.CLUB, 'CLUB');
  assert.equal(GIANT_WEAPON_STAGES.PILLAR, 'PILLAR');
  assert.equal(GIANT_WEAPON_STAGES.UNARMED, 'UNARMED');
  assert.equal(GIANT_DISARM_EVENTS.STAGE_1, 'GIANT_DISARM_STAGE_1');
  assert.equal(GIANT_DISARM_EVENTS.STAGE_2, 'GIANT_DISARM_STAGE_2');
  assert.equal(getGiantWeaponStage(0), 'CLUB');
  assert.equal(getGiantWeaponStage(1), 'PILLAR');
  assert.equal(getGiantWeaponStage(2), 'UNARMED');
  assert.equal(getGiantWeaponStage({ id: 'titan_25', disarmStage: 2, undisarmable: true }), 'CLUB');
  assert.equal(DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INITIAL_WINDUP_MIN_SEC, 0.42);
  assert.equal(DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INTER_BLADE_MIN_SEC, 0.36);

  const rendererStageCalls = [];
  const game = new InfinityBladeGame({ rng: () => 0.99 });
  const origSetStage = game.renderer.setTitanWeaponStage.bind(game.renderer);
  game.renderer.setTitanWeaponStage = (st) => {
    rendererStageCalls.push(st);
    return origSetStage(st);
  };
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });

  // =========================================================================
  // 1) Live `RIG_D_GIANT` (`titan_24` Warden) 2-Stage Disarm: `CLUB -> PILLAR -> UNARMED`
  // =========================================================================
  rendererStageCalls.length = 0;
  game.currentEncounterSpec = {
    nodeId: 'NODE_04',
    titanId: 'titan_24',
    level: 25,
    maxHP: 3000,
    slashDamage: 85,
    shieldDrain: 3,
    animRate: 1.0,
    isBoss: false,
  };
  await game.spawnTitanActor('titan_24', [0, 0, -2.2], 0);
  await game.engageCurrentEncounter({ skipIntro: true });

  const fsm = game.combatFSM;
  fsm.player.attackStat = 250;
  assert.equal(fsm.getGiantWeaponStage(), 'CLUB');
  assert.equal(game.getGiantWeaponStage(), 'CLUB');
  assert.equal(rendererStageCalls.at(-1), 'CLUB');
  assert.equal(fsm._buildDefaultTitanChain().id, 'D1', 'Stage 0 CLUB must select D1 chain');

  // Drop Giant from 3000 -> 1950 HP (`65% <= 66%`) during a `DODGE_BREAK` stagger window ->
  // triggers `GIANT_DISARM_STAGE_1` (`'PILLAR'`) + `renderer.setTitanWeaponStage('PILLAR')`!
  fsm.titan.hp = 2100; // 70% HP before strike
  fsm._enterBreakWindow('DODGE_BREAK', 2.15, 5);
  assert.equal(fsm.getGiantWeaponStage(), 'CLUB', 'At 70% HP (>66%), DODGE_BREAK stays in CLUB');

  fsm.slashBuffer.reset();
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] }); // 2100 - 300 (1.2x Dodge Counter) = 1800 HP (60% <= 66%!)
  await new Promise((r) => setTimeout(r, 5));

  assert.equal(fsm.titan.disarmStage, 1);
  assert.equal(fsm.getGiantWeaponStage(), 'PILLAR');
  assert.equal(game.getGiantWeaponStage(), 'PILLAR');
  assert.equal(rendererStageCalls.at(-1), 'PILLAR');
  assert.equal(
    fsm.eventLog.some((e) => e.type === 'GIANT_DISARM_STAGE_1' && e.weaponStage === 'PILLAR'),
    true,
    'Crossing <=66% HP during stagger break must emit GIANT_DISARM_STAGE_1 (PILLAR)'
  );
  assert.ok(
    game.sceneActors.titan.attachments.get('weapon')?.instance?.parsed?.label?.includes('wpn_giant_pillar'),
    'Stage 1 PILLAR must attach wpn_giant_pillar.glb on titan_24'
  );
  assert.equal(fsm._buildDefaultTitanChain().id, 'D2', 'Stage 1 PILLAR must select D2 chain');

  // Now drop Giant across `<= 33%` HP (`<= 990 HP`) during next `DODGE_BREAK` ->
  // triggers `GIANT_DISARM_STAGE_2` (`'UNARMED'`) + `renderer.setTitanWeaponStage('UNARMED')`!
  fsm.titan.hp = 1100; // 36.7% HP
  fsm._enterBreakWindow('DODGE_BREAK', 2.15, 5);
  assert.equal(fsm.getGiantWeaponStage(), 'PILLAR');

  fsm.slashBuffer.reset();
  fsm.hitstopTimerSec = 0;
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] }); // 1100 - 300 = 800 HP (26.7% <= 33%!)
  await new Promise((r) => setTimeout(r, 5));

  assert.equal(fsm.titan.disarmStage, 2);
  assert.equal(fsm.getGiantWeaponStage(), 'UNARMED');
  assert.equal(game.getGiantWeaponStage(), 'UNARMED');
  assert.equal(rendererStageCalls.at(-1), 'UNARMED');
  assert.equal(
    fsm.eventLog.some((e) => e.type === 'GIANT_DISARM_STAGE_2' && e.weaponStage === 'UNARMED'),
    true,
    'Crossing <=33% HP during stagger break must emit GIANT_DISARM_STAGE_2 (UNARMED)'
  );
  assert.equal(game.sceneActors.titan.attachments.has('weapon'), false, 'Stage 2 UNARMED must detach 3D weapon');
  assert.equal(fsm._buildDefaultTitanChain().id, 'D3', 'Stage 2 UNARMED must select D3 chain');

  // Verify ALL unblockable heavy strikes across ALL 3 Giant stages (`CLUB`, `PILLAR`, `UNARMED` — both `ATTACK_CHAINS.D1..D3`
  // AND built-in dodge-only fallback slams) at Ebb 50 + Enraged (`<35%` HP) strictly respect `>= 620ms` windup floor!
  for (const useBuiltInChains of [false, true]) {
    for (const stageIdx of [0, 1, 2]) {
      const gFsm = new CombatFSM({
        rng: () => 0.5,
        bloodlineIndex: 50,
        survivorWave: 25,
        titanSpec: {
          id: 'titan_22',
          rig: 'RIG_D_GIANT',
          level: 150,
          maxHP: 10000,
          currentHP: 2000, // <35% enraged speed scalar!
          disarmStage: stageIdx,
          chains: useBuiltInChains ? null : [ATTACK_CHAINS.D1, ATTACK_CHAINS.D2, ATTACK_CHAINS.D3],
        },
      });
      gFsm.engageCombat(true);
      const picked = gFsm._buildDefaultTitanChain();
      gFsm.startTitanChain(picked);
      let guardCount = 0;
      while (
        gFsm.state === DUEL_STATES.TITAN_STEPBACK ||
        gFsm.state === DUEL_STATES.TITAN_WINDUP
      ) {
        if (gFsm.state === DUEL_STATES.TITAN_STEPBACK) {
          gFsm._advanceChainOrNeutral();
          continue;
        }
        const sw = gFsm.currentSwing;
        if (sw.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE') {
          assert.ok(
            sw.scaledWindupSec + 1e-9 >= 0.62,
            `Giant stage ${stageIdx} (${getGiantWeaponStage(stageIdx)}) unblockable strike "${sw.moveName || sw.name}" windup ${sw.scaledWindupSec}s < 0.62s!`
          );
          if (stageIdx === 2) {
            assert.equal(sw.parryable, false, 'UNARMED heavy slams must be dodge-only (unparryable)');
            assert.deepEqual(sw.validDodges, ['LEFT', 'RIGHT']);
          }
          guardCount += 1;
        }
        gFsm._advanceChainOrNeutral();
      }
      assert.ok(guardCount >= 1, `Giant stage ${stageIdx} must include >=1 audited unblockable heavy slam`);
    }
  }

  // Verify the Windlass (`titan_25`, `undisarmable: true`) never disarms even at `<= 20%` HP!
  const gortoelFsm = new CombatFSM({
    rng: () => 0.5,
    titanSpec: { id: 'titan_25', rig: 'RIG_D_GIANT', maxHP: 5000, currentHP: 900, undisarmable: true },
  });
  gortoelFsm.engageCombat(true);
  gortoelFsm._enterBreakWindow('PARRY_BREAK', 2.95, 7);
  assert.equal(gortoelFsm.titan.disarmStage, 0);
  assert.equal(gortoelFsm.getGiantWeaponStage(), 'CLUB');

  // =========================================================================
  // 2) `RIG_C_DUAL` Twin-Strike Human Fairness (`>= 420ms` initial, `>= 360ms` inter-blade, `250ms` human latency)
  // =========================================================================
  const dualCombosToAudit = [
    { label: 'Dual_Cross_Scissor', chain: buildDualWieldTwinCombo('Dual_Cross_Scissor') },
    { label: 'Dual_Whirlwind', chain: buildDualWieldTwinCombo('Dual_Whirlwind') },
    {
      label: 'Clamped_Sub200ms_FrameTrap',
      chain: buildDualWieldTwinCombo('Dual_Cross_Scissor', {
        initialWindupSec: 0.19,
        interBladeSpacingSec: 0.16,
      }),
    },
    { label: 'ATTACK_CHAINS.C1', chain: ATTACK_CHAINS.C1.strikes.slice(0, 2) },
    { label: 'ATTACK_CHAINS.C2', chain: ATTACK_CHAINS.C2.strikes.slice(0, 2) },
  ];

  const HUMAN_LATENCY_SEC = 0.25; // 250ms human reaction time

  for (const { label, chain } of dualCombosToAudit) {
    // (a) Simulate `250ms`-latency human PARRYING both twin strikes cleanly at Ebb 50!
    const dualParryFsm = new CombatFSM({
      rng: () => 0.99,
      bloodlineIndex: 50,
      survivorWave: 25,
      playerSpec: { maxHP: 1000 },
      titanSpec: {
        id: 'titan_21', // Kuero (`RIG_C_DUAL`)
        rig: 'RIG_C_DUAL',
        level: 120,
        maxHP: 8000,
        currentHP: 2000, // Enraged!
        parriesRequiredToBreak: 2,
      },
    });
    dualParryFsm.engageCombat(true);
    dualParryFsm.startTitanChain(chain);

    const strike1Windup = dualParryFsm.currentSwing.scaledWindupSec;
    assert.ok(
      strike1Windup + 1e-9 >= 0.42,
      `${label} initial windup (${strike1Windup.toFixed(4)}s) must be >= 0.42s`
    );

    // Human waits 250ms (`< strike1Windup`) to perceive Blade 1, then swipes exact opposing octant!
    let tElapsed = 0;
    while (tElapsed + 1e-9 < HUMAN_LATENCY_SEC) {
      dualParryFsm.step(FIXED_DT);
      tElapsed += FIXED_DT;
    }
    // Step into late-windup / active parry window if needed
    while (
      dualParryFsm.state === DUEL_STATES.TITAN_WINDUP &&
      dualParryFsm.currentSwing.scaledWindupSec - dualParryFsm.swingElapsedSec >
        dualParryFsm.currentSwing.lateWindupParryLeadSec - 0.02
    ) {
      dualParryFsm.step(FIXED_DT);
    }
    const opp1 = (ATTACK_CHAINS ? ((dualParryFsm.currentSwing.trajectory?.includes('DL') ? DIR.DL : DIR.UL)) : DIR.UL);
    const parsed1 = dualParryFsm.currentSwing;
    const oppDir1 =
      String(parsed1.trajectory).replace(/\s+/g, '').toUpperCase().startsWith('DL->UR')
        ? DIR.DL
        : DIR.UL;
    dualParryFsm.handleIntent({ type: 'SLASH_SWIPE', dir: oppDir1, vector: DIR_VECTORS[oppDir1] });
    assert.equal(dualParryFsm.metrics.parries, 1, `${label} Blade 1 parry must succeed at 250ms human latency`);
    assert.equal(dualParryFsm.player.hp, 1000);

    // Clear 50ms deflect hitstop -> now on Blade 2!
    dualParryFsm.step(0.06);
    const strike2Spacing = dualParryFsm.currentSwing.scaledWindupSec;
    assert.ok(
      strike2Spacing + 1e-9 >= 0.36,
      `${label} inter-blade spacing (${strike2Spacing.toFixed(4)}s) must be >= 0.36s`
    );

    // Human waits full `250ms` after Blade 2 starts, then parries Blade 2 (`UR -> DL` -> opposing `DIR.UR`)!
    let tElapsed2 = 0;
    while (tElapsed2 + 1e-9 < HUMAN_LATENCY_SEC) {
      dualParryFsm.step(FIXED_DT);
      tElapsed2 += FIXED_DT;
    }
    dualParryFsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.UR, vector: DIR_VECTORS[DIR.UR] });
    assert.equal(dualParryFsm.metrics.parries, 2, `${label} Blade 2 parry must succeed after 250ms human latency`);
    assert.equal(dualParryFsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
    assert.equal(dualParryFsm.player.hp, 1000, `${label} twin parry must take 0 HP damage`);

    // (b) Simulate `250ms`-latency human DODGING both twin strikes cleanly (`LEFT -> RIGHT` AND `RIGHT -> RIGHT`)!
    const dualDodgeFsm = new CombatFSM({
      rng: () => 0.99,
      bloodlineIndex: 50,
      survivorWave: 25,
      playerSpec: { maxHP: 1000 },
      titanSpec: {
        id: 'titan_19', // Rigger (`RIG_C_DUAL`)
        rig: 'RIG_C_DUAL',
        level: 120,
        maxHP: 8000,
        currentHP: 2000,
      },
    });
    dualDodgeFsm.engageCombat(true);
    dualDodgeFsm.startTitanChain(chain);

    const dodge1Side = dualDodgeFsm.currentSwing.validDodges[0];
    let d1Elapsed = 0;
    while (d1Elapsed + 1e-9 < HUMAN_LATENCY_SEC) {
      dualDodgeFsm.step(FIXED_DT);
      d1Elapsed += FIXED_DT;
    }
    dualDodgeFsm.handleIntent({ type: 'DODGE_START', side: dodge1Side });
    dualDodgeFsm.step(FIXED_DT);
    dualDodgeFsm.handleIntent({ type: 'DODGE_END', side: dodge1Side });

    // Advance until Blade 1 resolves into Blade 2 (`chainIndex === 1`)
    while (dualDodgeFsm.chainIndex === 0 && dualDodgeFsm.state !== DUEL_STATES.PLAYER_HIT_STAGGER) {
      dualDodgeFsm.step(FIXED_DT);
    }
    assert.equal(dualDodgeFsm.metrics.dodges, 1, `${label} Blade 1 dodge (${dodge1Side}) must succeed at 250ms latency`);
    assert.equal(dualDodgeFsm.player.hp, 1000);

    // Wait full `250ms` into Blade 2 windup, then dodge Blade 2 (`RIGHT`)!
    const dodge2Side = dualDodgeFsm.currentSwing.validDodges[0];
    let d2Elapsed = 0;
    while (d2Elapsed + 1e-9 < HUMAN_LATENCY_SEC) {
      dualDodgeFsm.step(FIXED_DT);
      d2Elapsed += FIXED_DT;
    }
    dualDodgeFsm.handleIntent({ type: 'DODGE_START', side: dodge2Side });
    dualDodgeFsm.step(FIXED_DT);
    dualDodgeFsm.handleIntent({ type: 'DODGE_END', side: dodge2Side });

    while (
      dualDodgeFsm.state === DUEL_STATES.TITAN_WINDUP ||
      dualDodgeFsm.state === DUEL_STATES.TITAN_ACTIVE_SWING
    ) {
      dualDodgeFsm.step(FIXED_DT);
    }
    assert.equal(dualDodgeFsm.metrics.dodges, 2, `${label} Blade 2 dodge (${dodge2Side}) must succeed at 250ms latency`);
    assert.equal(dualDodgeFsm.player.hp, 1000, `${label} twin dodge must take 0 HP damage (0 frame-traps)`);
  }

  game.destroy();
});

test('Cycle 21 Full HTML5 Standard Gamepad Duel (8-Way Right-Stick Slashes, Opposing PERFECT_PARRY, LB Block, D-Pad/LS Dodge, A Stab/Clash, RB/Y Super, X/RT Magic, Start Store/Pause & Dual-Rumble Haptics)', async () => {
  const {
    InfinityBladeGame,
    GAMEPAD_STICK_THRESHOLDS,
    GAMEPAD_BUTTONS,
    HAPTIC_RUMBLE_PRESETS,
  } = await import('../public/js/main.js');

  assert.equal(GAMEPAD_STICK_THRESHOLDS.FLICK_MAG_MIN, 0.62);
  assert.equal(GAMEPAD_STICK_THRESHOLDS.FLICK_RESET_MAX, 0.32);
  assert.equal(GAMEPAD_BUTTONS.A_CROSS, 0);
  assert.equal(GAMEPAD_BUTTONS.X_SQUARE, 2);
  assert.equal(GAMEPAD_BUTTONS.Y_TRIANGLE, 3);
  assert.equal(GAMEPAD_BUTTONS.LB_L1, 4);
  assert.equal(GAMEPAD_BUTTONS.RB_R1, 5);
  assert.equal(GAMEPAD_BUTTONS.LT_L2, 6);
  assert.equal(GAMEPAD_BUTTONS.RT_R2, 7);
  assert.equal(GAMEPAD_BUTTONS.START_OPTIONS, 9);
  assert.equal(GAMEPAD_BUTTONS.DPAD_LEFT, 14);
  assert.equal(GAMEPAD_BUTTONS.DPAD_RIGHT, 15);
  assert.deepEqual(
    Object.keys(HAPTIC_RUMBLE_PRESETS).sort(),
    ['COMBO_FINISHER', 'PERFECT_PARRY', 'SHIELD_BLOCK', 'SHIELD_SHATTERED', 'SUPER_STRIKE', 'SWORD_CLASH']
  );

  // Build synthetic W3C `"standard"` Gamepad with live `vibrationActuator.playEffect('dual-rumble', ...)` spy!
  const actuatorCalls = [];
  const padState = {
    index: 0,
    id: 'DualSense Wireless Controller (STANDARD GAMEPAD)',
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: {
      playEffect(type, params) {
        actuatorCalls.push({ type, ...params });
        return Promise.resolve('complete');
      },
    },
  };
  const setButton = (idx, pressed, value = pressed ? 1 : 0) => {
    padState.buttons[idx] = { pressed, value };
  };
  const resetPadNeutral = () => {
    padState.axes = [0, 0, 0, 0];
    for (let i = 0; i < padState.buttons.length; i += 1) {
      padState.buttons[i] = { pressed: false, value: 0 };
    }
  };

  const inputModesObserved = [];
  const game = new InfinityBladeGame({
    gamepadProvider: () => [padState],
    rng: () => 0.99,
  });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });
  game.ui = {
    destroy() {},
    emit(action, payload) {
      if (action === 'CLOSE_CHARACTER_HUB') {
        game.enterNode(game.slot.currentNodeId || 'NODE_01', { skipWalk: true });
      }
      if (action === 'CUTSCENE_COMPLETE') {
        const cb = game.postCutsceneCallback;
        game.postCutsceneCallback = null;
        cb?.();
      }
      void payload;
    },
    showScreen() {},
    showAchievementToast() {},
    setInputMode(mode) {
      inputModesObserved.push(mode);
    },
    combatHUD: {
      pauseModalOpen: false,
      update() {},
      _syncDOM() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout() {},
    },
    characterStoreUI: {
      state: {},
      update() {},
    },
  };

  const fsm = game.combatFSM;
  fsm.titan.maxHP = 500000;
  fsm.titan.hp = 500000;
  fsm.titan.parriesRequiredToBreak = 1;
  fsm.player.maxHP = 5000;
  fsm.player.hp = 5000;

  // 1) All 8 Right-Stick (`axes[2], axes[3]`) Directional Slashes (`mag >= 0.62` -> hysteresis `< 0.32`)
  //    + `COMBO_FINISHER` dual-rumble haptic pulse!
  //    Remember W3C Gamepad `axes[3]` is `-1 = Up`, `+1 = Down`!
  const eightStickDirs = [
    { rsX: 0.90, rsY: 0.00, expectedDir: DIR.R },   // Right (`Slash_L2R`)
    { rsX: 0.72, rsY: -0.72, expectedDir: DIR.UR }, // Up-Right (`Slash_DL2UR`)
    { rsX: 0.00, rsY: -0.90, expectedDir: DIR.U },  // Up (`Slash_D2U`)
    { rsX: -0.72, rsY: -0.72, expectedDir: DIR.UL },// Up-Left (`Slash_DR2UL`)
    { rsX: -0.90, rsY: 0.00, expectedDir: DIR.L },  // Left (`Slash_R2L`)
    { rsX: -0.72, rsY: 0.72, expectedDir: DIR.DL }, // Down-Left (`Slash_UR2DL`)
    { rsX: 0.00, rsY: 0.90, expectedDir: DIR.D },   // Down (`Slash_U2D`)
    { rsX: 0.72, rsY: 0.72, expectedDir: DIR.DR },  // Down-Right (`Slash_UL2DR`)
  ];

  for (const spec of eightStickDirs) {
    fsm._enterBreakWindow('PARRY_BREAK', 4.0, 8);
    fsm.comboTracker.resetChain();
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;

    // Sub-threshold tilt (`0.45 < 0.62`) must NOT fire a slash
    padState.axes[2] = spec.rsX * 0.45;
    padState.axes[3] = spec.rsY * 0.45;
    game.stepFrame(FIXED_DT);
    assert.equal(fsm.breakHitsLanded, 0, 'Right-stick magnitude < 0.62 must not misfire slash');

    // Flick `>= 0.62` fires exact octant slash & switches UI to `'GAMEPAD'`!
    padState.axes[2] = spec.rsX;
    padState.axes[3] = spec.rsY;
    game.stepFrame(FIXED_DT);
    assert.equal(fsm.breakHitsLanded, 1, `Right-stick flick (${spec.rsX}, ${spec.rsY}) must land slash`);
    assert.equal(fsm.comboTracker.history[0], spec.expectedDir);
    assert.equal(inputModesObserved.includes('GAMEPAD'), true);

    // Holding stick at `0.85` (`>= 0.32`) must NOT double-fire before returning inside hysteresis `< 0.32`!
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;
    game.stepFrame(FIXED_DT);
    assert.equal(fsm.breakHitsLanded, 1, 'Right-stick hysteresis (< 0.32) must block held-stick repeat spam');

    // Return inside `< 0.32` to re-arm
    padState.axes[2] = 0.10;
    padState.axes[3] = 0.10;
    game.stepFrame(FIXED_DT);
  }
  resetPadNeutral();

  // Execute a 3-Hit `HUGE` Finisher (`L -> R -> L`) via Right Stick -> triggers `COMBO_FINISHER` dual-rumble!
  actuatorCalls.length = 0;
  fsm._enterBreakWindow('PARRY_BREAK', 5.0, 8);
  for (const rsX of [-0.92, 0.92, -0.92]) {
    fsm.slashBuffer.reset();
    fsm.hitstopTimerSec = 0;
    padState.axes[2] = rsX;
    padState.axes[3] = 0;
    game.stepFrame(FIXED_DT);
    padState.axes[2] = 0;
    game.stepFrame(FIXED_DT);
  }
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'COMBO_FINISHER'),
    true,
    'Right-stick combo finisher must trigger COMBO_FINISHER dual-rumble'
  );
  assert.equal(actuatorCalls.some((c) => c.type === 'dual-rumble'), true);

  // 2) Opposing Right-Stick `PERFECT_PARRY` -> `PERFECT_PARRY` dual-rumble!
  actuatorCalls.length = 0;
  game.gamepad.rumbleHistory.length = 0;
  fsm.startTitanChain([
    {
      moveName: 'Wrecker L->R Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.56,
      parryable: true,
      isFinalChainPip: true,
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
  padState.axes[2] = -0.95; // Opposing Left flick!
  padState.axes[3] = 0;
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.stepFrame(FIXED_DT);

  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.parryCounterWindow.active, true);
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'PERFECT_PARRY'),
    true,
    'Opposing right-stick Perfect Parry must trigger PERFECT_PARRY dual-rumble'
  );

  // 3) `LB` (`buttons[4]`) Shield Block (`SHIELD_BLOCK` rumble) & Shield Shatter (`SHIELD_SHATTERED` rumble)!
  game.gamepad.rumbleHistory.length = 0;
  fsm.player.shieldBroken = false;
  fsm.player.maxShieldHP = 10;
  fsm.player.shieldHP = 10;
  setButton(GAMEPAD_BUTTONS.LB_L1, true);
  game.stepFrame(FIXED_DT);
  game.advanceTime(0.06);
  assert.equal(fsm.block.held, true);

  fsm.startTitanChain([
    {
      moveName: 'Blockable Cleave',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.62,
      shieldDrainPoints: 2,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'SHIELD_BLOCK'),
    true,
    'LB block impact must trigger SHIELD_BLOCK dual-rumble'
  );

  // Drain remaining shield on next heavy block -> `SHIELD_SHATTERED` rumble!
  fsm.player.shieldHP = 1;
  fsm.startTitanChain([
    {
      moveName: 'Shield Breaker Cleave',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.62,
      shieldDrainPoints: 4,
      blockBehavior: 'BLOCKABLE',
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.player.shieldBroken, true);
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'SHIELD_SHATTERED'),
    true,
    'Shield break must trigger SHIELD_SHATTERED dual-rumble'
  );
  resetPadNeutral();
  game.advanceTime(0.40);

  // 4) D-Pad Left (`buttons[14]`) & Left-Stick Right (`axes[0] = +0.85`) Dodges!
  const dodgesBefore = fsm.metrics.dodges;
  fsm.startTitanChain([
    {
      moveName: 'Horizontal Sweep L->R',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.56,
      validDodges: ['LEFT'],
      parryable: true,
    },
  ]);
  game.advanceTime(0.30);
  setButton(GAMEPAD_BUTTONS.DPAD_LEFT, true);
  game.stepFrame(FIXED_DT);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.metrics.dodges, dodgesBefore + 1, 'D-Pad Left must evade L->R swing');
  resetPadNeutral();
  game.advanceTime(0.25);

  fsm.startTitanChain([
    {
      moveName: 'Horizontal Sweep R->L',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.56,
      validDodges: ['RIGHT'],
      parryable: true,
    },
  ]);
  game.advanceTime(0.30);
  padState.axes[0] = 0.85; // Left Stick Right!
  game.stepFrame(FIXED_DT);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.metrics.dodges, dodgesBefore + 2, 'Left-Stick X (+0.85) must evade R->L swing');
  resetPadNeutral();
  game.advanceTime(0.25);

  // 5) `A` / Cross (`buttons[0]`) Stab QTE & Sword Clash QTE (`SWORD_CLASH` rumble)!
  const stabsBefore = fsm.metrics.stabs;
  fsm.stabManager.spawnSequence([{ socket: 'chest' }], 1.0);
  fsm._enterState(DUEL_STATES.STAB_OPPORTUNITY, 1.50);
  setButton(GAMEPAD_BUTTONS.A_CROSS, true);
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.stepFrame(FIXED_DT);
  assert.equal(fsm.metrics.stabs, stabsBefore + 1, 'Gamepad A/Cross button must land active Stab reticle');

  game.gamepad.rumbleHistory.length = 0;
  fsm.clash.meter = 0.50;
  fsm.clash.balance = 0.50;
  fsm.clash.pushDecayRate = 0.10;
  fsm._enterState(DUEL_STATES.SWORD_CLASH_QTE, 3.60);
  for (let tap = 0; tap < 6 && fsm.state === DUEL_STATES.SWORD_CLASH_QTE; tap += 1) {
    setButton(GAMEPAD_BUTTONS.A_CROSS, true);
    game.stepFrame(FIXED_DT);
    setButton(GAMEPAD_BUTTONS.A_CROSS, false);
    game.stepFrame(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW, 'Rapid Gamepad A/Cross taps must win Sword Clash QTE');
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'SWORD_CLASH'),
    true,
    'Sword Clash QTE must trigger SWORD_CLASH dual-rumble'
  );

  // 6) `X` / Square (`buttons[2]`) Primary Magic Spell Cast & `RB` (`buttons[5]`) Super Activation (`SUPER_STRIKE` rumble)!
  const magicsBefore = fsm.metrics.magicsUsed;
  fsm.magicController.cooldownRemainingSec = 0;
  fsm._enterNeutralStandoff(1.0);
  setButton(GAMEPAD_BUTTONS.X_SQUARE, true);
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.advanceTime(0.60);
  assert.equal(fsm.metrics.magicsUsed, magicsBefore + 1, 'Gamepad X/Square must cast equipped Ring primary spell');

  game.gamepad.rumbleHistory.length = 0;
  fsm._enterNeutralStandoff(1.0);
  fsm.superMeter = 100.0;
  setButton(GAMEPAD_BUTTONS.RB_R1, true);
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.stepFrame(FIXED_DT);
  assert.equal(fsm.state, DUEL_STATES.SUPER_SEQUENCE, 'Gamepad RB must activate Super when superMeter === 100');
  assert.equal(
    game.gamepad.rumbleHistory.some((r) => r.preset === 'SUPER_STRIKE'),
    true,
    'Super activation must trigger SUPER_STRIKE dual-rumble'
  );

  // 7) `Start` / Options (`buttons[9]`): Toggles Pause in `COMBAT` AND opens/closes Store in `EXPLORATION`!
  assert.equal(game.combatPaused, false);
  setButton(GAMEPAD_BUTTONS.START_OPTIONS, true);
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatPaused, true, 'Start button in COMBAT must pause game');

  setButton(GAMEPAD_BUTTONS.START_OPTIONS, true);
  game.stepFrame(FIXED_DT);
  resetPadNeutral();
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatPaused, false, 'Second Start press in COMBAT must unpause game');

  // Verify safe no-op fallback when `vibrationActuator` is absent!
  padState.vibrationActuator = null;
  const fallbackRumble = game.gamepad.triggerRumble('PERFECT_PARRY');
  assert.equal(fallbackRumble.preset, 'PERFECT_PARRY');
  assert.equal(fallbackRumble.actuatorInvoked, false);

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* Test 32: Cycle 22 Live Elemental Weapon-Trail Sync (`setWeaponTrailElement`)*/
/* -------------------------------------------------------------------------- */

test('Cycle 22 Live Elemental Weapon-Trail Sync (setWeaponTrailElement on Weapon Equip, Store Preview, Duel Start & Unequip/Clear)', async () => {
  const {
    InfinityBladeGame,
    HeadlessSceneRenderer,
    resolveWeaponTrailElement,
  } = await import('../public/js/main.js');
  const { grantFreeItemDrop } = await import('../public/js/game/progression_xp.js');

  // 1) Unit-verify `resolveWeaponTrailElement` across all 6 canonical elements + Drain + Physical + Null
  assert.equal(resolveWeaponTrailElement('wpn_04'), 'FIRE');   // First Light (Fire)
  assert.equal(resolveWeaponTrailElement('wpn_05'), 'ICE');    // Wormwood (Ice)
  assert.equal(resolveWeaponTrailElement('wpn_07'), 'SHOCK');  // Gale Warning (Shock)
  assert.equal(resolveWeaponTrailElement('wpn_08'), 'POISON'); // Slither (Poison)
  assert.equal(resolveWeaponTrailElement('wpn_40'), 'LIGHT');  // Cook's Cleaver (Light)
  assert.equal(resolveWeaponTrailElement('wpn_36'), 'DARK');   // Forge (Dark)
  assert.equal(resolveWeaponTrailElement('wpn_06'), 'DARK');   // Gemini (Drain -> Dark)
  assert.equal(resolveWeaponTrailElement('wpn_01'), null);     // Ship's Cutlass (Physical -> null)
  assert.equal(resolveWeaponTrailElement(null), null);

  // 2) Live `InfinityBladeGame` -> `renderer.setWeaponTrailElement(...)` sync on Equip, Store Preview, Duel Start & Clear
  const renderer = new HeadlessSceneRenderer(960, 540);
  const trailCalls = [];
  const origSetTrail = renderer.setWeaponTrailElement.bind(renderer);
  renderer.setWeaponTrailElement = (elem) => {
    const applied = origSetTrail(elem);
    trailCalls.push({ raw: elem ?? null, applied });
    return applied;
  };

  const game = new InfinityBladeGame({
    renderer,
    rng: () => 0.42,
  });

  await game.boot({ searchParams: '?autostart=store&fresh=1' });
  assert.equal(renderer.getWeaponTrailElement(), 'DEFAULT', 'Starter wpn_01 must use DEFAULT forged steel-cyan trail');

  const sixElementBlades = [
    { id: 'wpn_04', expected: 'FIRE' },
    { id: 'wpn_05', expected: 'ICE' },
    { id: 'wpn_07', expected: 'SHOCK' },
    { id: 'wpn_08', expected: 'POISON' },
    { id: 'wpn_40', expected: 'LIGHT' },
    { id: 'wpn_36', expected: 'DARK' },
  ];

  for (const spec of sixElementBlades) {
    grantFreeItemDrop(game.slot, spec.id);
    const res = equipItemOnGame(game, spec.id);
    assert.equal(res, spec.expected);
    assert.equal(renderer.getWeaponTrailElement(), spec.expected, `Equipping ${spec.id} must sync ${spec.expected} trail`);
  }

  function equipItemOnGame(g, itemId) {
    g.slot.equipped.weapon = itemId;
    return g.syncEquippedWeaponTrail();
  }

  // Starting a live duel (`engageCurrentEncounter` with `wpn_07` Shock equipped) resets on clearScene then applies `SHOCK`!
  equipItemOnGame(game, 'wpn_07');
  trailCalls.length = 0;
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  assert.equal(renderer.getWeaponTrailElement(), 'SHOCK', 'Duel start with wpn_07 must set SHOCK weapon trail');
  assert.equal(trailCalls.some((c) => c.raw === null && c.applied === 'DEFAULT'), true, 'Scene clear must reset weapon trail first');
  assert.equal(trailCalls[trailCalls.length - 1].applied, 'SHOCK');

  // Prologue (`NODE_00`) uses `PROLOGUE_LOADOUT` (`wpn_10` Keelson physical -> `DEFAULT`)!
  await game.enterNode('NODE_00', { autoEngage: true, skipIntro: true });
  assert.equal(renderer.getWeaponTrailElement(), 'DEFAULT', 'Prologue physical Keelson must reset trail to DEFAULT');

  // Re-equip elemental blade, then unequip (`null`) and `destroy()` -> resets cleanly to `DEFAULT`!
  equipItemOnGame(game, 'wpn_40');
  assert.equal(renderer.getWeaponTrailElement(), 'LIGHT');

  game.slot.equipped.weapon = null;
  assert.equal(game.syncEquippedWeaponTrail(), 'DEFAULT', 'Unequipping weapon must reset trail to DEFAULT');
  assert.equal(renderer.getWeaponTrailElement(), 'DEFAULT');

  equipItemOnGame(game, 'wpn_04');
  assert.equal(renderer.getWeaponTrailElement(), 'FIRE');
  game.destroy();
  assert.equal(renderer.getWeaponTrailElement(), 'DEFAULT', 'destroy() must reset weapon trail element to DEFAULT');
});

/* -------------------------------------------------------------------------- */
/* Test 33: Cycle 23 Input Comfort Controls & Accessibility Propagation       */
/* -------------------------------------------------------------------------- */

test('Cycle 23 Customizable Input Comfort Controls (Gamepad Deadzone, Rumble Mute, Swipe Sensitivity 0.75x..1.50x) & Reduced-Motion Accessibility Propagation', async () => {
  const {
    InfinityBladeGame,
    HeadlessSceneRenderer,
    clampSwipeSensitivity,
  } = await import('../public/js/main.js');
  const { GamepadController } = await import('../public/js/input/gamepad_controller.js');
  const { CombatInputController, DIR } = await import('../public/js/combat/gestures.js');
  const { DUEL_STATES, FIXED_DT } = await import('../public/js/combat/combat_fsm.js');

  // 1) `GamepadController.setDeadzone({ stickDeadzone, flickThreshold, rumbleEnabled })`
  const actuatorCalls = [];
  const padState = {
    id: 'Xbox Wireless Controller (STANDARD GAMEPAD)',
    index: 0,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: {
      type: 'dual-rumble',
      playEffect(type, params) {
        actuatorCalls.push({ type, params: { ...params } });
        return Promise.resolve('complete');
      },
    },
  };

  const gp = new GamepadController({
    gamepadProvider: () => [padState],
  });

  // High deadzone + firm flick threshold (`stickDeadzone: 0.36, flickThreshold: 0.74`)
  const firmCfg = gp.setDeadzone({ stickDeadzone: 0.36, flickThreshold: 0.74 });
  assert.equal(firmCfg.stickDeadzone, 0.36);
  assert.equal(firmCfg.flickThreshold, 0.74);
  assert.equal(firmCfg.rumbleEnabled, true);

  // Stick drift `0.35 <= 0.36` on both Left Stick & Right Stick must produce 0 actions
  padState.axes = [-0.35, 0, 0.35, 0];
  assert.equal(gp.poll(FIXED_DT).length, 0, 'Stick drift <= stickDeadzone (0.36) must be suppressed');

  // Tilt `0.68` (>= default 0.62, but < custom 0.74 flickThreshold) must NOT fire a slash
  padState.axes = [0, 0, 0.68, 0];
  assert.equal(gp.poll(FIXED_DT).length, 0, 'Right-stick tilt < custom flickThreshold (0.74) must not fire');

  // Deliberate `0.80 >= 0.74` flick fires `DIR.R` slash!
  padState.axes = [0, 0, 0.80, 0];
  const firedFirm = gp.poll(FIXED_DT);
  assert.equal(firedFirm.length, 1);
  assert.equal(firedFirm[0].type, 'SLASH_SWIPE');
  assert.equal(firedFirm[0].dir, DIR.R);

  // Return to neutral & lower thresholds (`stickDeadzone: 0.10, flickThreshold: 0.44`) -> light `0.48` flick fires!
  padState.axes = [0, 0, 0, 0];
  gp.poll(FIXED_DT);
  const lightCfg = gp.setDeadzone({ stickDeadzone: 0.10, flickThreshold: 0.44 });
  assert.equal(lightCfg.stickDeadzone, 0.10);
  assert.equal(lightCfg.flickThreshold, 0.44);
  padState.axes = [0, 0, 0, -0.48];
  const firedLight = gp.poll(FIXED_DT);
  assert.equal(firedLight.length, 1);
  assert.equal(firedLight[0].dir, DIR.U);

  // Boundary clamping check (`0.05 .. 0.45` deadzone, `flickThreshold >= stickDeadzone + 0.08`)
  const clampedCfg = gp.setDeadzone({ stickDeadzone: 0.99, flickThreshold: 0.20 });
  assert.equal(clampedCfg.stickDeadzone, 0.45);
  assert.ok(clampedCfg.flickThreshold >= clampedCfg.stickDeadzone + 0.08);

  // 2) Haptic Rumble Toggle (`rumbleEnabled: false` mutes actuator; `true` restores it)
  gp.rumbleHistory.length = 0;
  actuatorCalls.length = 0;
  gp.setDeadzone({ rumbleEnabled: false });
  const mutedRes = gp.triggerRumble('PERFECT_PARRY');
  assert.equal(mutedRes.muted, true);
  assert.equal(mutedRes.actuatorInvoked, false);
  assert.equal(actuatorCalls.length, 0, 'rumbleEnabled: false must mute vibrationActuator.playEffect');
  assert.equal(gp.rumbleHistory.length, 0);

  gp.setDeadzone({ rumbleEnabled: true });
  const liveRes = gp.triggerRumble('PERFECT_PARRY');
  assert.equal(liveRes.actuatorInvoked, true);
  assert.equal(actuatorCalls.length, 1);
  assert.equal(gp.rumbleHistory.length, 1);
  gp.destroy();

  // 3) `CombatInputController.setSwipeSensitivity(multiplier)` (`0.75x .. 1.50x`)
  assert.equal(clampSwipeSensitivity(0.25), 0.75);
  assert.equal(clampSwipeSensitivity(2.40), 1.50);
  assert.equal(clampSwipeSensitivity(1.25), 1.25);

  const inputCtrl = new CombatInputController({ viewportWidth: 480, viewportHeight: 320 });
  assert.equal(inputCtrl.getSwipeSensitivity(), 1.0);
  assert.equal(inputCtrl.getSwipeThresholds().minSwipePx, 42);

  // At default `1.00x` (`minSwipePx = 42px`), a `32px` flick must NOT fire a slash
  inputCtrl.pointerDown(1, 240, 160, 1.00);
  inputCtrl.pointerMove(1, 272, 160, 1.05);
  inputCtrl.pointerUp(1, 272, 160, 1.06);
  assert.equal(inputCtrl.drainIntents().length, 0, '32px swipe at 1.00x sensitivity must not fire (< 42px)');

  // At high `1.50x` sensitivity (`minSwipePx = 28px`), the exact same `32px` flick FIRES cleanly!
  assert.equal(inputCtrl.setSwipeSensitivity(1.50), 1.50);
  assert.equal(inputCtrl.getSwipeThresholds().minSwipePx, 28);
  inputCtrl.pointerDown(2, 240, 160, 2.00);
  inputCtrl.pointerMove(2, 272, 160, 2.05);
  inputCtrl.pointerUp(2, 272, 160, 2.06);
  const sensHighIntents = inputCtrl.drainIntents();
  assert.equal(sensHighIntents.length, 1, '32px swipe at 1.50x sensitivity must fire (>= 28px)');
  assert.equal(sensHighIntents[0].type, 'SLASH_SWIPE');
  assert.equal(sensHighIntents[0].dir, DIR.R);

  // At low `0.75x` sensitivity (`minSwipePx = 56px`), a `48px` flick is suppressed while a `64px` flick fires!
  assert.equal(inputCtrl.setSwipeSensitivity(0.75), 0.75);
  assert.equal(inputCtrl.getSwipeThresholds().minSwipePx, 56);
  inputCtrl.pointerDown(3, 240, 160, 3.00);
  inputCtrl.pointerMove(3, 288, 160, 3.06);
  inputCtrl.pointerUp(3, 288, 160, 3.07);
  assert.equal(inputCtrl.drainIntents().length, 0, '48px swipe at 0.75x sensitivity must be suppressed (< 56px)');

  inputCtrl.pointerDown(4, 240, 160, 4.00);
  inputCtrl.pointerMove(4, 304, 160, 4.06);
  inputCtrl.pointerUp(4, 304, 160, 4.07);
  assert.equal(inputCtrl.drainIntents().length, 1, '64px swipe at 0.75x sensitivity must fire (>= 56px)');

  // 4) End-to-End `InfinityBladeGame` Accessibility & Input Comfort Propagation (`reducedMotionScale` 1.0 -> 0.5 -> 0.0)
  const renderer = new HeadlessSceneRenderer(960, 540);
  const rmCalls = [];
  const origSetRm = renderer.setReducedMotionScale.bind(renderer);
  renderer.setReducedMotionScale = (s) => {
    const out = origSetRm(s);
    rmCalls.push(out);
    return out;
  };

  padState.axes = [0, 0, 0, 0];
  actuatorCalls.length = 0;
  const game = new InfinityBladeGame({
    renderer,
    gamepadProvider: () => [padState],
    rng: () => 0.42,
  });
  await game.boot({ searchParams: '?autostart=combat&fresh=1' });

  // Propagate `reducedMotionScale = 0.5`, `stickDeadzone = 0.32`, `flickThreshold = 0.70`, `rumbleEnabled = false`, `swipeSensitivity = 1.35`
  const appliedMid = game.setAccessibilityAndInputOptions({
    colorblindMode: 'DEUTERANOPIA',
    reducedMotionScale: 0.5,
    subtitleSize: 'LARGE',
    stickDeadzone: 0.32,
    flickThreshold: 0.70,
    rumbleEnabled: false,
    swipeSensitivity: 1.35,
  });
  assert.equal(appliedMid.reducedMotionScale, 0.5);
  assert.equal(renderer.getReducedMotionScale(), 0.5);
  assert.equal(game.gamepad.stickDeadzone, 0.32);
  assert.equal(game.gamepad.flickThreshold, 0.70);
  assert.equal(game.gamepad.rumbleEnabled, false);
  assert.equal(game.combatInput.getSwipeSensitivity(), 1.35);

  // Verify live combat `PERFECT_PARRY` respects `rumbleEnabled = false` (`0` actuator calls!)
  game.combatFSM.titan.parriesRequiredToBreak = 1;
  game.combatFSM.startTitanChain([
    {
      moveName: 'Comfort Audit Slash',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.56,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  padState.axes = [0, 0, -0.92, 0];
  game.stepFrame(FIXED_DT);
  padState.axes = [0, 0, 0, 0];
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(actuatorCalls.length, 0, 'Muted rumbleEnabled in game options must suppress live combat rumble');

  // Re-enabling `rumbleEnabled = true` immediately restores live combat rumble on the next parry
  game.setAccessibilityAndInputOptions({ rumbleEnabled: true });
  game.combatFSM.startTitanChain([
    {
      moveName: 'Comfort Audit Slash Restore',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.56,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  padState.axes = [0, 0, 0.92, 0];
  game.stepFrame(FIXED_DT);
  padState.axes = [0, 0, 0, 0];
  game.stepFrame(FIXED_DT);
  assert.equal(game.combatFSM.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.ok(actuatorCalls.length >= 1, 'Re-enabling rumbleEnabled must restore live combat dual-rumble');

  // Zero-motion `reducedMotionScale = 0.0` propagation
  const appliedZero = game.setAccessibilityAndInputOptions({ reducedMotionScale: 0.0 });
  assert.equal(appliedZero.reducedMotionScale, 0.0);
  assert.equal(renderer.getReducedMotionScale(), 0.0);
  assert.ok(rmCalls.includes(0.5) && rmCalls.includes(0.0));

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* Test 34: Cycle 24 Post-Duel Combat Craft Telemetry, S+..C Ranks & +15% Gold */
/* -------------------------------------------------------------------------- */

test('Cycle 24 Post-Duel Combat Craft Telemetry & Rank Evaluator (S+ Flawless / S / A / B / C + +15% Flawless Bonus Gold & Live Victory Wiring)', async () => {
  const {
    COMBAT_GRADE_TIERS,
    computeDuelPerformanceReport,
    CombatFSM,
    DUEL_STATES,
    FIXED_DT,
  } = await import('../public/js/combat/combat_fsm.js');
  const { DIR } = await import('../public/js/combat/gestures.js');
  const {
    InfinityBladeGame,
    HeadlessSceneRenderer,
  } = await import('../public/js/main.js');
  const {
    completePrologueNormal,
  } = await import('../public/js/game/bloodlines.js');
  const {
    computeBattleGoldDrop,
    computeBattleVictoryXP,
    computePlayerTotals,
  } = await import('../public/js/game/progression_xp.js');

  // 1) Canonical Grade Tiers & `computeDuelPerformanceReport` unit matrix (`S+` Flawless, `S+` Mastery, `S`, `A`, `B`, `C`)
  assert.deepEqual(COMBAT_GRADE_TIERS, ['S+', 'S', 'A', 'B', 'C']);
  assert.equal(Object.isFrozen(COMBAT_GRADE_TIERS), true);

  const sPlusFlawless = computeDuelPerformanceReport({
    perfectParries: 3,
    normalParries: 1,
    dodgeBreaks: 2,
    shieldBlocks: 1,
    stabsLanded: 1,
    clashWins: 1,
    magicCasts: 1,
    maxComboChain: 5,
    damageTaken: 0,
    duelDurationSec: 18.456,
    baseGold: 200,
  });
  assert.equal(sPlusFlawless.grade, 'S+');
  assert.equal(sPlusFlawless.gradeLabel, 'S+ FLAWLESS');
  assert.equal(sPlusFlawless.flawlessVictory, true);
  assert.equal(sPlusFlawless.perfectParries, 3);
  assert.equal(sPlusFlawless.normalParries, 1);
  assert.equal(sPlusFlawless.parries, 4);
  assert.equal(sPlusFlawless.dodgeBreaks, 2);
  assert.equal(sPlusFlawless.shieldBlocks, 1);
  assert.equal(sPlusFlawless.stabsLanded, 1);
  assert.equal(sPlusFlawless.clashWins, 1);
  assert.equal(sPlusFlawless.magicCasts, 1);
  assert.equal(sPlusFlawless.maxComboChain, 5);
  assert.equal(sPlusFlawless.damageTaken, 0);
  assert.equal(sPlusFlawless.duelDurationSec, 18.46);
  assert.equal(sPlusFlawless.flawlessBonusGold, 30);
  assert.equal(sPlusFlawless.totalGoldWithBonus, 230);

  // `S+` Mastery (`masteryBreaks >= 3 && hitsTaken <= 1`, non-flawless -> `flawlessBonusGold === 0`)
  const sPlusMastery = computeDuelPerformanceReport({
    perfectParries: 2,
    dodgeBreaks: 1,
    hitsTaken: 1,
    damageTaken: 28,
    maxPlayerHP: 240,
    duelDurationSec: 22.1,
    baseGold: 200,
  });
  assert.equal(sPlusMastery.grade, 'S+');
  assert.equal(sPlusMastery.gradeLabel, 'S+ RANK');
  assert.equal(sPlusMastery.flawlessVictory, false);
  assert.ok(sPlusMastery.masteryBreaks >= 3);
  assert.equal(sPlusMastery.flawlessBonusGold, 0);

  // `S` Rank (`hitsTaken <= 2`, strong parries / 4-hit combo, light damage)
  const sRank = computeDuelPerformanceReport({
    perfectParries: 1,
    normalParries: 1,
    maxComboChain: 4,
    hitsTaken: 2,
    damageTaken: 48,
    maxPlayerHP: 240,
    duelDurationSec: 25.0,
    baseGold: 200,
  });
  assert.equal(sRank.grade, 'S');
  assert.equal(sRank.gradeLabel, 'S RANK');
  assert.equal(sRank.flawlessVictory, false);
  assert.equal(sRank.flawlessBonusGold, 0);

  // `A` Rank (`hitsTaken <= 3`, solid defensive/combo craft, moderate damage)
  const aRank = computeDuelPerformanceReport({
    normalParries: 1,
    shieldBlocks: 2,
    maxComboChain: 3,
    hitsTaken: 3,
    damageTaken: 96,
    maxPlayerHP: 240,
    duelDurationSec: 31.5,
    baseGold: 200,
  });
  assert.equal(aRank.grade, 'A');
  assert.equal(aRank.gradeLabel, 'A RANK');
  assert.equal(aRank.flawlessBonusGold, 0);

  // `B` Rank (`hitsTaken <= 5`, survival duel)
  const bRank = computeDuelPerformanceReport({
    shieldBlocks: 2,
    maxComboChain: 2,
    hitsTaken: 4,
    damageTaken: 150,
    maxPlayerHP: 240,
    duelDurationSec: 38.0,
    baseGold: 200,
  });
  assert.equal(bRank.grade, 'B');
  assert.equal(bRank.gradeLabel, 'B RANK');
  assert.equal(bRank.flawlessBonusGold, 0);

  // `C` Rank (attrition win with heavy damage / 6+ hits taken)
  const cRank = computeDuelPerformanceReport({
    hitsTaken: 6,
    damageTaken: 215,
    maxPlayerHP: 240,
    duelDurationSec: 46.2,
    baseGold: 200,
  });
  assert.equal(cRank.grade, 'C');
  assert.equal(cRank.gradeLabel, 'C RANK');
  assert.equal(cRank.flawlessBonusGold, 0);

  // 2) Live `CombatFSM` per-duel telemetry tracking (Perfect/Normal Parries, Dodge Break, Block, Stab, Clash Win, Magic, 5-Hit Ultra)
  const fsm = new CombatFSM({
    autoEngage: true,
    skipIntro: true,
    rng: () => 0.99, // deterministic (suppresses random Clash unless forced)
    playerSpec: {
      maxHP: 500,
      currentHP: 500,
      totalAttackStat: 20,
      shieldHP: 20,
      maxShieldHP: 20,
      totalMagicStat: 5,
      ring: { id: 'rng_01', spells: [{ spellId: 'fire', tier: 1 }] },
    },
    titanSpec: {
      id: 'titan_01',
      name: 'Craft Audit Knight',
      level: 5,
      maxHP: 900,
      slashDamage: 30,
      parriesRequiredToBreak: 1,
    },
  });

  // (a) Perfect Parry (`ACTIVE_SWING`) + 5-Hit ULTRA Combo (`L -> R -> U -> D -> L`)
  fsm.startTitanChain([
    {
      moveName: 'Audit Slash 1',
      attackCategory: 'WEAPON_HEAVY',
      clashChanceOnParry: 0,
      trajectory: 'L -> R',
      windupDurationSec: 0.62,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) fsm.step(FIXED_DT);
  assert.equal(fsm.state, DUEL_STATES.TITAN_ACTIVE_SWING);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.metrics.perfectParries, 1);

  const ultraSeq = [DIR.L, DIR.R, DIR.U, DIR.D, DIR.L];
  for (const d of ultraSeq) {
    while (fsm.hitstopTimerSec > 0 || !fsm.slashBuffer.canOffensiveCancel()) {
      fsm.step(FIXED_DT);
    }
    fsm.handleIntent({ type: 'SLASH_SWIPE', dir: d });
    fsm.step(FIXED_DT);
  }
  assert.equal(fsm.metrics.maxComboChain, 5);

  // (b) Normal Parry (`LATE_WINDUP`)
  while (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) fsm.step(FIXED_DT);
  fsm.startTitanChain([
    {
      moveName: 'Audit Slash Late Windup',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.60,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  // Advance into late-windup parry zone (`stateTimerSec <= 0.08s`) while remaining in `TITAN_WINDUP`
  while (fsm.state === DUEL_STATES.TITAN_WINDUP && fsm.stateTimerSec > 0.08) {
    fsm.step(FIXED_DT);
  }
  assert.equal(fsm.state, DUEL_STATES.TITAN_WINDUP);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  assert.equal(fsm.metrics.normalParries, 1);

  // (c) Dodge Break + Stab Reticle (`spawnsStabOnDodgeWhiff`)
  while (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) fsm.step(FIXED_DT);
  fsm.startTitanChain([
    {
      moveName: 'Audit Overhead Slam',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'Up -> Down',
      windupDurationSec: 0.62,
      parryable: false,
      isFinalChainPip: true,
      triggersBreakOnDefense: { dodge: true },
      spawnsStabOnDodgeWhiff: 'chest',
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) fsm.step(FIXED_DT);
  fsm.handleIntent({ type: 'DODGE_START', side: 'LEFT' });
  while (fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) fsm.step(FIXED_DT);
  assert.equal(fsm.state, DUEL_STATES.STAB_OPPORTUNITY);
  assert.equal(fsm.metrics.dodgeBreaks, 1);
  const reticle = fsm.stabManager.activeReticle;
  fsm.handleIntent({ type: 'STAB_TAP', x: reticle.x, yUp: reticle.yUp });
  assert.equal(fsm.metrics.stabsLanded, 1);
  fsm.handleIntent({ type: 'DODGE_END', side: 'LEFT' });

  // (d) Shield Block + Magic Cast + Clash Win
  while (fsm.state === DUEL_STATES.BREAK_STUN_WINDOW) fsm.step(FIXED_DT);
  fsm.startTitanChain([
    {
      moveName: 'Audit Blockable Strike',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.55,
      parryable: true,
      blockBehavior: 'BLOCKABLE',
      shieldDrainPoints: 1,
      isFinalChainPip: true,
    },
  ]);
  fsm.handleIntent({ type: 'BLOCK_START' });
  while (fsm.state === DUEL_STATES.TITAN_WINDUP || fsm.state === DUEL_STATES.TITAN_ACTIVE_SWING) {
    fsm.step(FIXED_DT);
  }
  fsm.handleIntent({ type: 'BLOCK_END' });
  assert.equal(fsm.metrics.shieldBlocks, 1);

  // Magic Cast (`castPrimaryMagicSpell(0)`)
  const magicRes = fsm.castPrimaryMagicSpell(0);
  assert.equal(magicRes?.outcome, 'CAST_SUCCESS');
  assert.equal(fsm.metrics.magicCasts, 1);
  while (fsm.state === DUEL_STATES.MAGIC_CAST_EFFECT) fsm.step(FIXED_DT);

  // Forced Sword Clash QTE Win (`clashChanceOnParry: 1.0`)
  fsm.rng = () => 0.0;
  fsm.clashCooldownSec = 0;
  fsm.startTitanChain([
    {
      moveName: 'Audit Heavy Clash Cleave',
      attackCategory: 'WEAPON_HEAVY',
      trajectory: 'L -> R',
      windupDurationSec: 0.62,
      parryable: true,
      clashChanceOnParry: 1.0,
      isFinalChainPip: true,
    },
  ]);
  while (fsm.state === DUEL_STATES.TITAN_WINDUP) fsm.step(FIXED_DT);
  fsm.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  assert.equal(fsm.state, DUEL_STATES.SWORD_CLASH_QTE);
  for (let t = 0; t < 8 && fsm.state === DUEL_STATES.SWORD_CLASH_QTE; t += 1) {
    fsm.handleIntent({ type: 'CLASH_TAP' });
  }
  assert.equal(fsm.metrics.clashWins, 1);

  const liveFsmReport = fsm.getDuelPerformanceReport({ baseGold: 400 });
  assert.equal(liveFsmReport.grade, 'S+');
  assert.equal(liveFsmReport.flawlessVictory, true);
  assert.equal(liveFsmReport.perfectParries, 2); // 1 parry break + 1 clash-initiating active parry
  assert.equal(liveFsmReport.normalParries, 1);
  assert.equal(liveFsmReport.dodgeBreaks, 1);
  assert.equal(liveFsmReport.shieldBlocks, 1);
  assert.equal(liveFsmReport.stabsLanded, 1);
  assert.equal(liveFsmReport.clashWins, 1);
  assert.equal(liveFsmReport.magicCasts, 1);
  assert.equal(liveFsmReport.maxComboChain, 5);
  assert.equal(liveFsmReport.damageTaken, 0);
  assert.equal(liveFsmReport.flawlessBonusGold, 60);
  assert.ok(liveFsmReport.duelDurationSec > 0);

  // 3) Live `InfinityBladeGame` Flawless Victory (`+15%` Flawless Bonus Gold + `duelReport` to `VICTORY` UI + untouched 1/N XP)
  const shownScreens = [];
  const memStore = new Map();
  const storage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };
  const game = new InfinityBladeGame({
    renderer: new HeadlessSceneRenderer(960, 540),
    storageBackend: storage,
  });
  const noopProxy = new Proxy({}, { get: () => () => {} });
  game.ui = {
    combatHUD: noopProxy,
    explorationHUD: noopProxy,
    showScreen: (screen, payload) => shownScreens.push({ screen, payload }),
    showAchievementToast() {},
    setDodgeButtonScale() {},
    setInputMode() {},
  };

  completePrologueNormal(game.slot, {});
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  const goldBeforeFlawless = game.slot.gold;
  const expectedBaseGold = computeBattleGoldDrop({
    titanLevel: game.currentEncounterSpec.level,
    overkillHits: 0,
    bloodline: game.slot.bloodline,
    ngPlusCycle: game.slot.ngPlusCycle,
    goldPlusBonus: computePlayerTotals(game.slot).enchantments.goldBonus,
  });
  const expectedFlawlessBonus = Math.round(expectedBaseGold * 0.15);
  assert.ok(expectedFlawlessBonus > 0);

  // Parry and defeat `NODE_01` Wrecker cleanly with `0` damage taken!
  game.combatFSM.titan.parriesRequiredToBreak = 1;
  game.combatFSM.titan.hp = 10;
  game.combatFSM.startTitanChain([
    {
      moveName: 'Flawless Finale Strike',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.52,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R });
  for (let i = 0; i < 200 && game.phase === 'COMBAT'; i += 1) {
    game.stepFrame(FIXED_DT);
  }
  while (game.phase === 'VICTORY_SHEATHE') {
    game.stepFrame(FIXED_DT);
  }
  await new Promise((r) => setTimeout(r, 10));

  const lastReport = game.getLastDuelPerformanceReport();
  assert.ok(lastReport, 'game.getLastDuelPerformanceReport() must return finalized duelReport');
  assert.equal(lastReport.grade, 'S+');
  assert.equal(lastReport.gradeLabel, 'S+ FLAWLESS');
  assert.equal(lastReport.flawlessVictory, true);
  assert.equal(lastReport.baseGold, expectedBaseGold);
  assert.equal(lastReport.flawlessBonusGold, expectedFlawlessBonus);
  assert.equal(
    game.slot.gold - goldBeforeFlawless,
    expectedBaseGold + expectedFlawlessBonus,
    'Flawless Victory must award exact baseGold + Math.round(baseGold * 0.15) to slot.gold'
  );

  const victoryModalCall = shownScreens.find((s) => s.screen === 'VICTORY');
  assert.ok(victoryModalCall, 'VICTORY modal must be shown');
  assert.equal(victoryModalCall.payload.duelReport.grade, 'S+');
  assert.equal(victoryModalCall.payload.duelReport.flawlessVictory, true);
  assert.equal(victoryModalCall.payload.duelReport.flawlessBonusGold, expectedFlawlessBonus);
  assert.equal(victoryModalCall.payload.goldEarned, expectedBaseGold + expectedFlawlessBonus);

  // Verify canonical 1/N XP calculation was 100% untouched by Flawless Bonus Gold
  const canonicalXp = computeBattleVictoryXP({
    titanLevel: game.currentEncounterSpec.level,
    battleDurationSec: game.combatFSM.battleTimeSec,
    overkillHits: 0,
    maxComboTierReached: game.combatFSM.comboTracker.maxComboTierReached,
    shieldHPEnd: game.combatFSM.player.shieldHP,
    maxShieldHP: game.combatFSM.player.maxShieldHP,
    supersUsed: 0,
    spellsCast: 0,
    xpBonusMultiplier: 1.0,
  });
  assert.equal(victoryModalCall.payload.totalXp, canonicalXp.totalXP);

  // 4) Non-flawless duel awards `0` flawlessBonusGold and grades below `S+ FLAWLESS`
  shownScreens.length = 0;
  await game.enterNode('NODE_02', { autoEngage: true, skipIntro: true });
  const goldBeforeDamaged = game.slot.gold;
  const expectedNode2BaseGold = computeBattleGoldDrop({
    titanLevel: game.currentEncounterSpec.level,
    overkillHits: 0,
    bloodline: game.slot.bloodline,
    ngPlusCycle: game.slot.ngPlusCycle,
    goldPlusBonus: computePlayerTotals(game.slot).enchantments.goldBonus,
  });

  // Let Wrecker land 2 unblocked hits first, then parry & defeat
  for (let h = 0; h < 2; h += 1) {
    game.combatFSM.startTitanChain([
      {
        moveName: `Hit ${h + 1}`,
        attackCategory: 'WEAPON_LIGHT',
        trajectory: 'L -> R',
        windupDurationSec: 0.45,
        parryable: true,
        isFinalChainPip: true,
      },
    ]);
    while (
      game.combatFSM.state === DUEL_STATES.TITAN_WINDUP ||
      game.combatFSM.state === DUEL_STATES.TITAN_ACTIVE_SWING ||
      game.combatFSM.state === DUEL_STATES.PLAYER_HIT_STAGGER
    ) {
      game.stepFrame(FIXED_DT);
    }
  }
  assert.ok(game.combatFSM.metrics.damageTaken > 0);
  game.combatFSM.titan.parriesRequiredToBreak = 1;
  game.combatFSM.titan.hp = 10;
  game.combatFSM.startTitanChain([
    {
      moveName: 'Damaged Finale Strike',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'R -> L',
      windupDurationSec: 0.52,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R });
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  for (let i = 0; i < 200 && game.phase === 'COMBAT'; i += 1) {
    game.stepFrame(FIXED_DT);
  }
  while (game.phase === 'VICTORY_SHEATHE') {
    game.stepFrame(FIXED_DT);
  }
  await new Promise((r) => setTimeout(r, 10));

  const damagedReport = game.getLastDuelPerformanceReport();
  assert.equal(damagedReport.flawlessVictory, false);
  assert.equal(damagedReport.flawlessBonusGold, 0);
  assert.equal(
    game.slot.gold - goldBeforeDamaged,
    expectedNode2BaseGold,
    'Non-flawless duel must award exact baseGold with 0 flawlessBonusGold'
  );

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* Test 35: Cycle 25 4-Tier Weapon-Weight Feel & Cumulative CareerStats        */
/* -------------------------------------------------------------------------- */

test('Cycle 25 4-Tier Weapon-Weight Feel (LIGHT_AGILE < BALANCED_SWORD < HEAVY_CLEAVER + INFINITY_RELIC) & Cumulative CareerStats Persistence', async () => {
  const {
    WEAPON_WEIGHT_CLASSES,
    resolveWeaponWeightClass,
    resolveWeaponWeightProfile,
    computeComboEscalationProfile,
    CombatFSM,
    DUEL_STATES,
    FIXED_DT,
    HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
  } = await import('../public/js/combat/combat_fsm.js');
  const { ALL_ITEMS, ITEMS_BY_ID } = await import('../public/js/data/items_db.js');
  const { DIR } = await import('../public/js/combat/gestures.js');
  const { InfinityBladeGame, HeadlessSceneRenderer } = await import('../public/js/main.js');
  const { completePrologueNormal } = await import('../public/js/game/bloodlines.js');

  // 1) All 54 Ebbsworn weapons classify cleanly into the 4 canonical `WEAPON_WEIGHT_CLASSES`
  assert.deepEqual(WEAPON_WEIGHT_CLASSES, [
    'LIGHT_AGILE',
    'BALANCED_SWORD',
    'HEAVY_CLEAVER',
    'INFINITY_RELIC',
  ]);
  assert.equal(Object.isFrozen(WEAPON_WEIGHT_CLASSES), true);

  const allWeapons = ALL_ITEMS.filter((it) => it.slot === 'weapon');
  assert.equal(allWeapons.length, 54);
  const countsByTier = new Map(WEAPON_WEIGHT_CLASSES.map((c) => [c, 0]));
  for (const wpn of allWeapons) {
    const clsFromObj = resolveWeaponWeightClass(wpn);
    const clsFromId = resolveWeaponWeightClass(wpn.id);
    assert.equal(clsFromObj, clsFromId, `String ID and object must classify ${wpn.id} identically`);
    assert.equal(WEAPON_WEIGHT_CLASSES.includes(clsFromObj), true);
    countsByTier.set(clsFromObj, (countsByTier.get(clsFromObj) || 0) + 1);
  }
  for (const cls of WEAPON_WEIGHT_CLASSES) {
    assert.ok((countsByTier.get(cls) || 0) >= 3, `${cls} must cover at least 3 weapons`);
  }

  // Canonical exemplar checks from `#347` Section 2
  assert.equal(resolveWeaponWeightClass('wpn_20'), 'LIGHT_AGILE');   // Fid and Needle
  assert.equal(resolveWeaponWeightClass('wpn_02'), 'LIGHT_AGILE');   // Talon
  assert.equal(resolveWeaponWeightClass('wpn_23'), 'LIGHT_AGILE');   // Ruin
  assert.equal(resolveWeaponWeightClass('wpn_01'), 'BALANCED_SWORD'); // Ship's Cutlass
  assert.equal(resolveWeaponWeightClass('wpn_04'), 'BALANCED_SWORD'); // First Light
  assert.equal(resolveWeaponWeightClass('wpn_31'), 'HEAVY_CLEAVER'); // Brunt
  assert.equal(resolveWeaponWeightClass('wpn_28'), 'HEAVY_CLEAVER'); // Kraken
  assert.equal(resolveWeaponWeightClass('wpn_36'), 'HEAVY_CLEAVER'); // Forge
  assert.equal(resolveWeaponWeightClass('wpn_43'), 'INFINITY_RELIC'); // Dead Reckoning
  assert.equal(resolveWeaponWeightClass('wpn_44'), 'INFINITY_RELIC'); // Leviathan Tooth
  assert.equal(resolveWeaponWeightClass('wpn_52'), 'INFINITY_RELIC'); // Shard

  // 2) Strict monotonic `LIGHT_AGILE < BALANCED_SWORD < HEAVY_CLEAVER` hitstop, camera punch, & sparks + `INFINITY_RELIC` flare
  const lightProf = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_20);    // Fid and Needle
  const balancedProf = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_01); // Ship's Cutlass
  const heavyProf = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_31);    // Brunt
  const relicProf = resolveWeaponWeightProfile(ITEMS_BY_ID.wpn_43);    // Dead Reckoning

  assert.equal(lightProf.strikeHitstopSec, 0.030);
  assert.equal(balancedProf.strikeHitstopSec, 0.044);
  assert.equal(heavyProf.strikeHitstopSec, 0.064);
  assert.equal(relicProf.strikeHitstopSec, 0.058);

  assert.ok(
    lightProf.strikeHitstopSec < balancedProf.strikeHitstopSec &&
      balancedProf.strikeHitstopSec < heavyProf.strikeHitstopSec
  );
  assert.ok(
    lightProf.baseHitstopSec < balancedProf.baseHitstopSec &&
      balancedProf.baseHitstopSec < heavyProf.baseHitstopSec
  );
  assert.ok(
    lightProf.cameraImpulseScale < balancedProf.cameraImpulseScale &&
      balancedProf.cameraImpulseScale < heavyProf.cameraImpulseScale
  );
  assert.equal(lightProf.cameraImpulseScale, 0.85);
  assert.equal(balancedProf.cameraImpulseScale, 1.00);
  assert.equal(relicProf.cameraImpulseScale, 1.18);
  assert.equal(heavyProf.cameraImpulseScale, 1.22);

  for (const comboSample of [
    { hitNumber: 1, isFinisher: false },
    { hitNumber: 3, isFinisher: true, tier: 'HUGE', tierRank: 1 },
    { hitNumber: 5, isFinisher: true, tier: 'ULTRA', tierRank: 3 },
  ]) {
    const eLight = computeComboEscalationProfile(comboSample, lightProf, false);
    const eBal = computeComboEscalationProfile(comboSample, balancedProf, false);
    const eHeavy = computeComboEscalationProfile(comboSample, heavyProf, false);
    const eRelic = computeComboEscalationProfile(comboSample, relicProf, false);

    assert.ok(eLight.hitstopSec < eBal.hitstopSec && eBal.hitstopSec < eHeavy.hitstopSec);
    assert.ok(
      eLight.cameraPunchStrength < eBal.cameraPunchStrength &&
        eBal.cameraPunchStrength < eHeavy.cameraPunchStrength
    );
    assert.ok(eLight.sparkCount < eBal.sparkCount && eBal.sparkCount < eHeavy.sparkCount);
    assert.ok(
      eRelic.sparkCount > eHeavy.sparkCount,
      'INFINITY_RELIC must emit extra resonant spark flare above standard heavy blades'
    );
  }

  // Verify 100% of enemy Wrecker windups stay strictly >= 420 / 520 / 620ms across all 4 player weapon tiers!
  for (const wpn of [ITEMS_BY_ID.wpn_20, ITEMS_BY_ID.wpn_01, ITEMS_BY_ID.wpn_31, ITEMS_BY_ID.wpn_43]) {
    const fsm = new CombatFSM({
      autoEngage: true,
      skipIntro: true,
      playerSpec: { weapon: wpn },
      titanSpec: { id: 'titan_07', level: 100, speedScalar: 1.35 },
    });
    for (const strike of [
      { attackCategory: 'WEAPON_LIGHT', trajectory: 'L -> R', windupDurationSec: 0.20, parryable: true },
      { attackCategory: 'SHIELD_BASH', trajectory: 'Center', windupDurationSec: 0.20, parryable: false },
      {
        attackCategory: 'WEAPON_HEAVY',
        trajectory: 'Up -> Down',
        windupDurationSec: 0.20,
        parryable: false,
        blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE',
      },
    ]) {
      fsm.startTitanChain([strike]);
      const expectedFloor =
        strike.blockBehavior === 'GUARD_CRUSH_UNBLOCKABLE'
          ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC
          : strike.attackCategory === 'SHIELD_BASH'
            ? HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC
            : HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC;
      assert.ok(fsm.currentSwing.scaledWindupSec >= expectedFloor - 1e-6);
    }
  }

  // 3) Live `InfinityBladeGame` cumulative `careerStats` persistence & Character `STATS` UI payload
  const memStore = new Map();
  const storage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };

  let lastStoreUpdatePayload = null;
  const noopProxy = new Proxy({}, { get: () => () => {} });
  const game = new InfinityBladeGame({
    renderer: new HeadlessSceneRenderer(960, 540),
    storageBackend: storage,
  });
  game.ui = {
    combatHUD: noopProxy,
    explorationHUD: noopProxy,
    characterStoreUI: {
      update: (payload) => {
        lastStoreUpdatePayload = payload;
      },
      show() {},
      hide() {},
    },
    showScreen() {},
    showAchievementToast() {},
    setDodgeButtonScale() {},
    setInputMode() {},
    on: (action, handler) => {
      game._testUiHandler = handler;
    },
  };
  game._bindUIActions();

  completePrologueNormal(game.slot, {});

  // Duel 1 (`NODE_01`): Flawless Victory with a 3-Hit HUGE Combo (`L -> R -> L`)
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  game.combatFSM.titan.parriesRequiredToBreak = 1;
  game.combatFSM.titan.hp = 600;
  game.combatFSM.startTitanChain([
    {
      moveName: 'Career Audit Slash',
      attackCategory: 'WEAPON_HEAVY',
      clashChanceOnParry: 0,
      trajectory: 'L -> R',
      windupDurationSec: 0.62,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  assert.equal(game.combatFSM.state, DUEL_STATES.BREAK_STUN_WINDOW);
  for (const d of [DIR.L, DIR.R, DIR.L]) {
    while (game.combatFSM.hitstopTimerSec > 0 || !game.combatFSM.slashBuffer.canOffensiveCancel()) {
      game.stepFrame(FIXED_DT);
    }
    game.combatFSM.titan.hp = d === DIR.L && game.combatFSM.comboTracker.history.length === 2 ? 1 : 500;
    game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d });
    game.stepFrame(FIXED_DT);
  }
  for (let i = 0; i < 200 && game.phase === 'COMBAT'; i += 1) {
    game.stepFrame(FIXED_DT);
  }
  while (game.phase === 'VICTORY_SHEATHE') {
    game.stepFrame(FIXED_DT);
  }
  await new Promise((r) => setTimeout(r, 10));

  let cs = game.getCareerStats();
  assert.equal(cs.titansSlain, 1);
  assert.equal(cs.flawlessVictories, 1);
  assert.equal(cs.highestComboChain, 3);

  // Trigger Ending: Tend (`LENS_CHOICE_TEND`), Ending: Break (`NODE_11`), and Ending: The Root (`NODE_18` Phase 2)
  await game.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
  game.combatFSM._enterState(DUEL_STATES.KEEPER_LENS_CHOICE, 8.0);
  await game._testUiHandler('LENS_CHOICE_TEND', {});
  assert.deepEqual(game.getCareerStats().endingsUnlocked, ['ENDING_TEND']);

  game.slot.currentNodeId = 'NODE_11';
  await game.continueAfterVictoryModal();
  assert.deepEqual(game.getCareerStats().endingsUnlocked, ['ENDING_TEND', 'ENDING_BREAK']);

  game.slot.currentNodeId = 'NODE_18';
  game.rebirthPhase = 2;
  await game.continueAfterVictoryModal();
  assert.deepEqual(game.getCareerStats().endingsUnlocked, ['ENDING_TEND', 'ENDING_BREAK', 'ENDING_ROOT']);

  // Survivor Mode Wave 1 Victory -> increments `titansSlain` (`2`) & `survivorBestWave` (`1`)
  await game.startSurvivorMode();
  game.combatFSM.titan.parriesRequiredToBreak = 1;
  game.combatFSM.titan.hp = 5;
  game.combatFSM.startTitanChain([
    {
      moveName: 'Survivor Wave 1 Strike',
      attackCategory: 'WEAPON_LIGHT',
      trajectory: 'L -> R',
      windupDurationSec: 0.50,
      parryable: true,
      isFinalChainPip: true,
      triggersBreakOnDefense: { parry: true },
    },
  ]);
  while (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP) {
    game.stepFrame(FIXED_DT);
  }
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L });
  game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R });
  for (let i = 0; i < 200 && game.combatFSM.state !== DUEL_STATES.VICTORY_SUMMARY; i += 1) {
    game.stepFrame(FIXED_DT);
  }
  await new Promise((r) => setTimeout(r, 10));

  cs = game.getCareerStats();
  assert.equal(cs.titansSlain, 2);
  assert.equal(cs.flawlessVictories, 2);
  assert.equal(cs.highestComboChain, 3);
  assert.equal(cs.survivorBestWave, 1);
  assert.deepEqual(cs.endingsUnlocked, ['ENDING_TEND', 'ENDING_BREAK', 'ENDING_ROOT']);

  // Verify `openCharacterStore()` passes `careerStats` into Character `STATS` UI payload!
  await game.openCharacterStore({ category: 'weapon' });
  assert.ok(lastStoreUpdatePayload?.careerStats, 'Character Store UI payload must include careerStats');
  assert.equal(lastStoreUpdatePayload.careerStats.titansSlain, 2);
  assert.equal(lastStoreUpdatePayload.careerStats.flawlessVictories, 2);
  assert.equal(lastStoreUpdatePayload.careerStats.highestComboChain, 3);
  assert.equal(lastStoreUpdatePayload.careerStats.survivorBestWave, 1);
  assert.equal(lastStoreUpdatePayload.careerStats.totalItems, 146);
  assert.equal(lastStoreUpdatePayload.careerStats.totalAchievements, 15);
  assert.deepEqual(lastStoreUpdatePayload.careerStats.endingsUnlocked, [
    'ENDING_TEND',
    'ENDING_BREAK',
    'ENDING_ROOT',
  ]);
  game.destroy();

  // Cold reboot on the same `storageBackend` preserves cumulative `careerStats` 100%!
  const rebootedGame = new InfinityBladeGame({
    renderer: new HeadlessSceneRenderer(960, 540),
    storageBackend: storage,
  });
  const rebootCs = rebootedGame.getCareerStats();
  assert.equal(rebootCs.titansSlain, 2);
  assert.equal(rebootCs.flawlessVictories, 2);
  assert.equal(rebootCs.highestComboChain, 3);
  assert.equal(rebootCs.survivorBestWave, 1);
  assert.deepEqual(rebootCs.endingsUnlocked, ['ENDING_TEND', 'ENDING_BREAK', 'ENDING_ROOT']);
  rebootedGame.destroy();
});

/* -------------------------------------------------------------------------- */
/* Test 36: Cycle 26 6-Titan 1v1 Arena PvP Deep Balance, T1<T2<T3 & Comeback   */
/* -------------------------------------------------------------------------- */

test('Cycle 26 Update 1.3 Play-as-Titan 6-Titan 1v1 Arena PvP Deep Balance, T1 < T2 < T3 Fury Escalation, Guard/Evade, AI Knight Parry/Dodge/Magic & Comeback Stipend Gold', async () => {
  const {
    InfinityBladeGame,
    HeadlessSceneRenderer,
    ARENA_MULTIPLAYER_TITANS,
    MP_PLAYABLE_TITANS,
  } = await import('../public/js/main.js');
  const { DUEL_STATES, FIXED_DT } = await import('../public/js/combat/combat_fsm.js');
  const { DIR } = await import('../public/js/combat/gestures.js');

  assert.equal(ARENA_MULTIPLAYER_TITANS, MP_PLAYABLE_TITANS);
  assert.equal(ARENA_MULTIPLAYER_TITANS.length, 6);

  // Deterministic RNG sequence exercising AI Renn Parry (<0.38), Dodge (<0.72), Block (>=0.72), & Magic (<0.35)
  const rngPool = [0.18, 0.55, 0.85, 0.22, 0.48, 0.12, 0.62, 0.90];
  let rngIdx = 0;
  const detRng = () => {
    const val = rngPool[rngIdx % rngPool.length];
    rngIdx += 1;
    return val;
  };

  const memStore = new Map();
  const storage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };

  const game = new InfinityBladeGame({
    renderer: new HeadlessSceneRenderer(960, 540),
    storageBackend: storage,
    rng: detRng,
  });
  const noopProxy = new Proxy({}, { get: () => () => {} });
  game.ui = {
    titleScreen: noopProxy,
    combatHUD: noopProxy,
    explorationHUD: noopProxy,
    arenaHUD: noopProxy,
    characterStoreUI: noopProxy,
    showScreen() {},
    showAchievementToast() {},
    setDodgeButtonScale() {},
    setInputMode() {},
  };

  await game.startMultiplayerMode();
  game.mpMatch.titanGold = 50_000;

  let cumulativeAiParries = 0;
  let cumulativeAiDodges = 0;
  let cumulativeAiBlocks = 0;
  let cumulativeAiMagicCasts = 0;
  let cumulativeGuardDeflects = 0;

  // 1) Live 1v1 Play-as-Titan duel across ALL 6 / 6 playable Arena Wreckers!
  for (let idx = 0; idx < ARENA_MULTIPLAYER_TITANS.length; idx += 1) {
    const titanSpec = ARENA_MULTIPLAYER_TITANS[idx];
    // Reset match wins mid-loop if needed so we can test all 6 Wreckers live in active rounds
    if (game.mpMatch.matchWinner) {
      await game.startMultiplayerMode();
      game.mpMatch.titanGold = 50_000;
    }

    const sel = game.mpMatch.selectPlayableTitan(titanSpec.titanId);
    assert.equal(sel.unlocked, true, `Must unlock playable Wrecker ${titanSpec.titanId}`);
    await game._launchMultiplayerRound();

    assert.equal(game.phase, 'ARENA_PVP');
    assert.equal(game.combatFSM.mode, 'ARENA_PVP');
    assert.equal(game.combatFSM.titan.id, titanSpec.titanId);
    assert.equal(game.arenaTitanCtrl.maxPips, titanSpec.maxChainDots);
    assert.equal(
      game.combatFSM.magicController.hasCastableSpells(),
      true,
      'Opposing AI Renn Knight must carry a castable Magic Ring in 1v1 PvP'
    );

    // (a) Playable Wrecker Guard Brace (`TITAN_GUARD_DEFLECT`) -> AI Renn probe deflects for 0 damage!
    const titanHpBeforeGuard = game.combatFSM.titan.hp;
    const guardAct = game.commandPlayableTitanDefense('GUARD');
    assert.equal(guardAct?.kind, 'GUARD');
    assert.equal(game.combatFSM.state, DUEL_STATES.TITAN_GUARD_DEFLECT);
    game.aiKnightCooldownSec = 0;
    game.stepFrame(FIXED_DT);
    assert.equal(game.combatFSM.titan.hp, titanHpBeforeGuard, 'Playable Wrecker Guard must deflect AI probe with 0 damage');
    while (game.combatFSM.state === DUEL_STATES.TITAN_GUARD_DEFLECT) {
      game.stepFrame(FIXED_DT);
    }

    // (b) Playable Wrecker Stepback Evade (`TITAN_STEPBACK`) -> steps back -0.42m & restores full chain pips!
    const evadeAct = game.commandPlayableTitanDefense('EVADE', 'LEFT');
    assert.equal(evadeAct?.kind, 'EVADE');
    assert.equal(game.combatFSM.state, DUEL_STATES.TITAN_STEPBACK);
    while (game.combatFSM.state === DUEL_STATES.TITAN_STEPBACK) {
      game.stepFrame(FIXED_DT);
    }
    assert.equal(game.combatFSM.state, DUEL_STATES.NEUTRAL_STANDOFF);
    assert.equal(game.arenaTitanCtrl.remainingPips, titanSpec.maxChainDots);

    // (c) Opposing AI Renn Magic Cast in `NEUTRAL_STANDOFF` when ready!
    game.aiKnightMagicCooldownSec = 0;
    game.aiKnightCooldownSec = 0;
    rngIdx = 3; // 0.22 < 0.35 -> casts primary spell!
    game.stepFrame(FIXED_DT);
    while (
      game.combatFSM &&
      (game.combatFSM.state === DUEL_STATES.MAGIC_CAST_EFFECT ||
        game.combatFSM.state === DUEL_STATES.BREAK_STUN_WINDOW)
    ) {
      game.stepFrame(FIXED_DT);
    }

    // (d) Player-Controlled Wrecker Light Slash (`slider = 0.15`) vs Heavy Chop (`slider = 0.85`)
    game.arenaTitanCtrl.resetRound();
    game.arenaTitanCtrl.setSlider(0.15);
    const lightSw = game.commandPlayableTitanSlash(DIR.R);
    assert.equal(lightSw?.attackCategory, 'WEAPON_LIGHT');
    assert.equal(lightSw?.isChop, false);
    while (game.combatFSM && game.combatFSM.state !== DUEL_STATES.NEUTRAL_STANDOFF) {
      game.stepFrame(FIXED_DT);
    }

    game.arenaTitanCtrl.resetRound();
    game.arenaTitanCtrl.setSlider(0.85);
    const heavySw = game.commandPlayableTitanSlash(DIR.D);
    assert.equal(heavySw?.attackCategory, 'WEAPON_HEAVY');
    assert.equal(heavySw?.isChop, true);
    assert.ok(
      heavySw.damageMultiplier > lightSw.damageMultiplier,
      `${titanSpec.titanId} heavy chop multiplier must exceed light slash multiplier`
    );
    while (game.combatFSM && game.combatFSM.state !== DUEL_STATES.NEUTRAL_STANDOFF) {
      game.stepFrame(FIXED_DT);
    }

    // (e) Escalating `T1 < T2 < T3` Fury Tier Specials: verify both raw potential AND live Renn HP damage escalation!
    const furySummaries = [];
    const liveFuryDamages = [];
    for (const tier of [1, 2, 3]) {
      game.combatFSM._enterState(DUEL_STATES.NEUTRAL_STANDOFF, 4.0);
      game.combatFSM.player.maxHP = 50_000;
      game.combatFSM.player.hp = 50_000;
      game.combatFSM.player.shieldHP = 0;
      game.combatFSM.player.shieldBroken = true;

      game.arenaTitanCtrl.furyPoints = tier * 3;
      game.arenaTitanCtrl.furyTier = tier;
      const specSummary = game.triggerPlayableTitanFurySpecial({ source: `AUDIT_T${tier}` });
      assert.equal(specSummary?.tier, tier);
      furySummaries.push(specSummary);

      // Hold AI Renn still so all swings of T1 / T2 / T3 connect cleanly for exact damage measurement
      const hpBeforeFury = game.combatFSM.player.hp;
      while (
        game.combatFSM &&
        (game.combatFSM.state === DUEL_STATES.TITAN_WINDUP ||
          game.combatFSM.state === DUEL_STATES.TITAN_ACTIVE_SWING ||
          game.combatFSM.state === DUEL_STATES.PLAYER_HIT_STAGGER)
      ) {
        game.aiKnightCooldownSec = 99;
        game.stepFrame(FIXED_DT);
      }
      const dealt = hpBeforeFury - game.combatFSM.player.hp;
      assert.ok(dealt > 0, `${titanSpec.titanId} T${tier} Fury Special must deal positive live damage`);
      liveFuryDamages.push(dealt);
    }

    assert.ok(
      furySummaries[0].estimatedRawDamage < furySummaries[1].estimatedRawDamage &&
        furySummaries[1].estimatedRawDamage < furySummaries[2].estimatedRawDamage,
      `${titanSpec.titanId} estimated Fury damage must escalate strictly T1 < T2 < T3 (${furySummaries.map((s) => s.estimatedRawDamage).join(' < ')})`
    );
    assert.ok(
      liveFuryDamages[0] < liveFuryDamages[1] && liveFuryDamages[1] < liveFuryDamages[2],
      `${titanSpec.titanId} live Fury damage dealt must escalate strictly T1 < T2 < T3 (${liveFuryDamages.join(' < ')})`
    );

    const aiTel = game.getArenaAiTelemetry();
    cumulativeAiParries += aiTel.parriesAttempted;
    cumulativeAiDodges += aiTel.dodgesAttempted;
    cumulativeAiBlocks += aiTel.blocksAttempted;
    cumulativeAiMagicCasts += aiTel.magicCasts;
    cumulativeGuardDeflects += aiTel.guardProbesDeflected;

    // Finish round cleanly: Round 0 = Defeat (Comeback Gold check!), Rounds 1..5 = Wrecker Victory!
    const slotGoldBeforeRound = game.slot.gold;
    const titanArenaGoldBefore = game.mpMatch.titanGold;
    const knightArenaGoldBefore = game.mpMatch.knightGold;
    if (idx === 0) {
      // Simulate Wrecker defeat -> verify BOTH intra-match Comeback Gold AND campaign Comeback Stipend Gold!
      game.combatFSM.titan.hp = 1;
      game.combatFSM._applyDamageToTitan(999, { source: 'SLASH' });
      while (game.combatFSM && game.combatFSM.state === DUEL_STATES.FINISHING_BONUS_PHASE) {
        game.stepFrame(FIXED_DT);
      }
      await new Promise((r) => setTimeout(r, 10));
      const roundOut = game.getLastArenaPvpRoundResult();
      assert.equal(roundOut.winnerRole, 'knight');
      assert.equal(roundOut.playerWonRound, false);
      assert.equal(roundOut.comebackGoldApplied, true);
      assert.ok(
        game.mpMatch.titanGold - titanArenaGoldBefore >
          (game.mpMatch.knightGold - knightArenaGoldBefore) * 1.24,
        'Defeated Wrecker must receive ~25% higher intra-match Comeback Gold'
      );
      assert.ok(
        game.slot.gold - slotGoldBeforeRound >= 120,
        'Defeated Wrecker must still earn positive campaign Comeback Stipend Gold'
      );
    } else {
      // Simulate Wrecker victory!
      game.aiKnightCooldownSec = 99;
      game.combatFSM._applyTitanHitToPlayer(999_999, 0, null, 'PVP_TITAN_FINISHER');
      await new Promise((r) => setTimeout(r, 10));
      const roundOut = game.getLastArenaPvpRoundResult();
      assert.equal(roundOut.winnerRole, 'titan');
      assert.equal(roundOut.playerWonRound, true);
      assert.ok(game.slot.gold > slotGoldBeforeRound);
    }
  }

  // Verify AI Renn actively exercised Parry, Dodge/Block, Guard-Probe, and Magic across the 6-Titan gauntlet
  assert.ok(cumulativeAiParries + cumulativeAiDodges + cumulativeAiBlocks >= 4);
  assert.ok(cumulativeAiMagicCasts >= 4, 'AI Renn must cast Magic spells during neutral PvP openings');
  assert.ok(cumulativeGuardDeflects >= 6, 'All 6 Wreckers must verify 0-damage Guard Deflect');

  // Verify 4 Wrecker round wins unlocked `ach_wreckers_bane`!
  assert.ok(game.slot.unlockedAchievements.ach_wreckers_bane);
  assert.ok(game.slot.multiplayerMatchesWon >= 1);

  game.destroy();
});

/* -------------------------------------------------------------------------- */
/* Test 37: Cycle 27 1,000-Step Multi-Device Adversarial Boundary Chaos Fuzz   */
/* -------------------------------------------------------------------------- */

test('Cycle 27 1,000-Step Seeded Multi-Device Adversarial / Boundary-Frame Chaos Fuzz Gate (Touch + Keyboard + Gamepad + Store/Slot/Respec/Potion + dt=0.0001s Interrupts)', async () => {
  const { InfinityBladeGame, HeadlessSceneRenderer } = await import('../public/js/main.js');
  const { DUEL_STATES, FIXED_DT, GIANT_DISARM_EVENTS } = await import(
    '../public/js/combat/combat_fsm.js'
  );
  const { DIR, DIR_VECTORS } = await import('../public/js/combat/gestures.js');
  const { completePrologueNormal } = await import('../public/js/game/bloodlines.js');
  const { grantFreeItemDrop, equipItem } = await import('../public/js/game/progression_xp.js');

  const validDuelStates = new Set(Object.values(DUEL_STATES));
  const validGamePhases = new Set([
    'TITLE',
    'CUTSCENE',
    'EXPLORATION',
    'COMBAT',
    'VICTORY_SHEATHE',
    'STORE',
    'MODAL',
    'ARENA_PVP',
  ]);

  // Deterministic LCG PRNG (`0` external randomness)
  let seed = 0x27adbeef;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const randInt = (n) => Math.floor(rand() * n);

  // Mock DOM `<canvas>` + `window` event bus for genuine Touch pointer + Keyboard + Wheel fuzzing
  const canvasListeners = new Map();
  const winListeners = new Map();
  const addListener = (map, type, fn) => {
    if (!map.has(type)) map.set(type, new Set());
    map.get(type).add(fn);
  };
  const removeListener = (map, type, fn) => map.get(type)?.delete(fn);
  const fireListeners = (map, type, evt) => {
    for (const fn of map.get(type) || []) {
      fn(evt);
    }
  };

  const mockWin = {
    addEventListener: (t, fn) => addListener(winListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(winListeners, t, fn),
  };
  const mockCanvas = {
    clientWidth: 960,
    clientHeight: 540,
    width: 960,
    height: 540,
    ownerDocument: { defaultView: mockWin },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }),
    getContext: () => null,
    setPointerCapture() {},
    releasePointerCapture() {},
    addEventListener: (t, fn) => addListener(canvasListeners, t, fn),
    removeEventListener: (t, fn) => removeListener(canvasListeners, t, fn),
  };

  // Synthetic W3C Standard Gamepad state
  const padState = {
    id: 'Adversarial Fuzz Controller (STANDARD GAMEPAD)',
    index: 0,
    connected: true,
    mapping: 'standard',
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    vibrationActuator: {
      type: 'dual-rumble',
      playEffect: () => Promise.resolve('complete'),
    },
  };
  const resetPad = () => {
    padState.axes = [0, 0, 0, 0];
    for (let i = 0; i < padState.buttons.length; i += 1) {
      padState.buttons[i] = { pressed: false, value: 0 };
    }
  };

  const memStore = new Map();
  const storage = {
    getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
    setItem: (k, v) => memStore.set(k, String(v)),
    removeItem: (k) => memStore.delete(k),
  };

  const observedInputModes = new Set();
  const observedBoundaryGates = new Set();
  let uiWildcardHandler = null;
  const noopProxy = new Proxy({}, { get: () => () => {} });

  const game = new InfinityBladeGame({
    canvas: mockCanvas,
    renderer: new HeadlessSceneRenderer(960, 540),
    storageBackend: storage,
    gamepadProvider: () => [padState],
    rng: rand,
  });
  game.ui = {
    activeScreen: 'COMBAT',
    titleScreen: noopProxy,
    cutscenePlayer: noopProxy,
    explorationHUD: noopProxy,
    combatHUD: {
      pauseModalOpen: false,
      update() {},
      _syncDOM() {},
      flashShieldImpact() {},
      showDamageNumber() {},
      showCallout() {},
      hide() {},
    },
    characterStoreUI: {
      state: {},
      viewMode: 'STORE',
      activeCategory: 'weapon',
      selectedItemId: 'wpn_02',
      update() {},
      show() {},
      hide() {},
    },
    modals: noopProxy,
    arenaHUD: noopProxy,
    on: (evtName, fn) => {
      if (evtName === '*') uiWildcardHandler = fn;
    },
    emit: (action, payload = {}) => uiWildcardHandler?.(action, payload),
    showScreen(scr) {
      this.activeScreen = scr;
    },
    showAchievementToast() {},
    setDodgeButtonScale() {},
    setInputMode(m) {
      observedInputModes.add(m);
    },
    destroy() {},
  };
  game._bindUIActions();

  // Seed all 5 save slots with valid post-prologue gear + ring + gold + potions + skill points
  for (let sIdx = 0; sIdx < 5; sIdx += 1) {
    const slot = game.saveSystem.getOrCreateSlot(sIdx);
    completePrologueNormal(slot, {});
    grantFreeItemDrop(slot, 'rng_05');
    grantFreeItemDrop(slot, 'wpn_02');
    grantFreeItemDrop(slot, 'wpn_43');
    equipItem(slot, 'rng_05');
    slot.gold = 250_000;
    slot.unspentSkillPoints = 8;
    slot.potions = { small: 2, full: 3 };
    slot.isFirstRaidriarKillRun = true;
    game.saveSystem.saveSlot(sIdx, slot);
  }
  game.activeSlotIndex = 0;
  game.slot = game.saveSystem.getOrCreateSlot(0);
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });

  const assertFiniteNonNegativeInvariants = (stepIdx) => {
    assert.equal(
      validGamePhases.has(game.phase),
      true,
      `Step ${stepIdx}: invalid game.phase="${game.phase}"`
    );
    const s = game.slot;
    assert.ok(s && typeof s === 'object', `Step ${stepIdx}: missing game.slot`);
    assert.ok(Number.isFinite(s.gold) && s.gold >= 0, `Step ${stepIdx}: invalid gold=${s.gold}`);
    assert.ok(
      Number.isFinite(s.level) && s.level >= 1,
      `Step ${stepIdx}: invalid level=${s.level}`
    );
    assert.ok(
      Number.isFinite(s.currentHP) && s.currentHP >= 0 && Number.isFinite(s.maxHP) && s.maxHP > 0,
      `Step ${stepIdx}: invalid slot HP=${s.currentHP}/${s.maxHP}`
    );
    assert.ok(
      Number.isFinite(s.unspentSkillPoints) && s.unspentSkillPoints >= 0,
      `Step ${stepIdx}: invalid skillPoints=${s.unspentSkillPoints}`
    );
    const pSmall = Number(s.potions?.small ?? 0);
    const pFull = Number(s.potions?.full ?? 0);
    assert.ok(
      Number.isFinite(pSmall) && pSmall >= 0 && Number.isFinite(pFull) && pFull >= 0,
      `Step ${stepIdx}: negative or NaN potions small=${pSmall}, full=${pFull}`
    );
    for (const k of ['health', 'attack', 'shield', 'magic']) {
      const v = Number(s.allocatedStats?.[k] ?? 0);
      assert.ok(Number.isFinite(v) && v >= 0, `Step ${stepIdx}: invalid allocatedStats.${k}=${v}`);
    }

    if (game.combatFSM) {
      const snap = game.combatFSM.getSnapshot();
      assert.equal(
        validDuelStates.has(snap.state),
        true,
        `Step ${stepIdx}: invalid CombatFSM state="${snap.state}"`
      );
      assert.ok(
        Number.isFinite(snap.stateTimerSec) && snap.stateTimerSec >= -1e-6,
        `Step ${stepIdx}: invalid stateTimerSec=${snap.stateTimerSec} in state ${snap.state}`
      );
      assert.ok(
        Number.isFinite(snap.battleTimeSec) && snap.battleTimeSec >= 0,
        `Step ${stepIdx}: invalid battleTimeSec=${snap.battleTimeSec}`
      );
      assert.ok(
        Number.isFinite(snap.hitstopTimerSec) && snap.hitstopTimerSec >= 0,
        `Step ${stepIdx}: invalid hitstopTimerSec=${snap.hitstopTimerSec}`
      );
      assert.ok(
        Number.isFinite(snap.playerHP) && snap.playerHP >= 0 && snap.playerHP <= snap.maxPlayerHP,
        `Step ${stepIdx}: invalid playerHP=${snap.playerHP}/${snap.maxPlayerHP}`
      );
      assert.ok(
        Number.isFinite(snap.titanHP) && snap.titanHP >= 0 && snap.titanHP <= snap.maxTitanHP,
        `Step ${stepIdx}: invalid titanHP=${snap.titanHP}/${snap.maxTitanHP}`
      );
      assert.ok(
        Number.isFinite(snap.shieldHP) && snap.shieldHP >= 0 && snap.shieldHP <= snap.maxShieldHP,
        `Step ${stepIdx}: invalid shieldHP=${snap.shieldHP}/${snap.maxShieldHP}`
      );
      assert.ok(
        Number.isFinite(snap.superMeter) && snap.superMeter >= 0 && snap.superMeter <= 100.0001,
        `Step ${stepIdx}: invalid superMeter=${snap.superMeter}`
      );
    }
  };

  let pointerSeq = 1;
  const fireTouchSwipeBurst = () => {
    const pid = pointerSeq++;
    const x0 = 260 + rand() * 440;
    const y0 = 140 + rand() * 240;
    const ang = rand() * Math.PI * 2;
    const dist = 70 + rand() * 140;
    const x1 = x0 + Math.cos(ang) * dist;
    const y1 = y0 + Math.sin(ang) * dist;
    const baseTime = 1000 + pid * 30;
    fireListeners(canvasListeners, 'pointerdown', {
      pointerId: pid,
      pointerType: 'touch',
      button: 0,
      clientX: x0,
      clientY: y0,
      timeStamp: baseTime,
      preventDefault() {},
    });
    fireListeners(canvasListeners, 'pointermove', {
      pointerId: pid,
      pointerType: 'touch',
      clientX: (x0 + x1) * 0.5,
      clientY: (y0 + y1) * 0.5,
      timeStamp: baseTime + 8,
      preventDefault() {},
    });
    fireListeners(canvasListeners, 'pointerup', {
      pointerId: pid,
      pointerType: 'touch',
      button: 0,
      clientX: x1,
      clientY: y1,
      timeStamp: baseTime + 18,
      preventDefault() {},
    });
  };

  const keyPool = [
    { code: 'ArrowLeft', key: 'ArrowLeft' },
    { code: 'ArrowRight', key: 'ArrowRight' },
    { code: 'ArrowUp', key: 'ArrowUp' },
    { code: 'ArrowDown', key: 'ArrowDown' },
    { code: 'KeyA', key: 'a' },
    { code: 'KeyD', key: 'd' },
    { code: 'KeyS', key: 's' },
    { code: 'Space', key: ' ' },
    { code: 'KeyQ', key: 'q' },
    { code: 'KeyE', key: 'e' },
    { code: 'Escape', key: 'Escape' },
  ];
  const fireKeyboardBurst = () => {
    const k = keyPool[randInt(keyPool.length)];
    fireListeners(winListeners, 'keydown', {
      ...k,
      repeat: false,
      target: { tagName: 'BODY' },
      preventDefault() {},
    });
    if (rand() < 0.75) {
      fireListeners(winListeners, 'keyup', {
        ...k,
        target: { tagName: 'BODY' },
        preventDefault() {},
      });
    }
  };

  const fireGamepadBurst = () => {
    resetPad();
    const gpRoll = randInt(8);
    if (gpRoll <= 2) {
      const ang = (randInt(8) * Math.PI) / 4;
      padState.axes[2] = Math.cos(ang) * 0.92;
      padState.axes[3] = Math.sin(ang) * 0.92;
    } else if (gpRoll === 3) {
      padState.buttons[4] = { pressed: true, value: 1 }; // LB Block
    } else if (gpRoll === 4) {
      padState.buttons[14 + randInt(2)] = { pressed: true, value: 1 }; // D-Pad Left/Right Dodge
    } else if (gpRoll === 5) {
      padState.buttons[0] = { pressed: true, value: 1 }; // A Stab/Clash/Confirm
    } else if (gpRoll === 6) {
      padState.buttons[5] = { pressed: true, value: 1 }; // RB Super
    } else {
      padState.buttons[2] = { pressed: true, value: 1 }; // X Magic
    }
  };

  const fireAdversarialUiToggle = async () => {
    if (!uiWildcardHandler) return;
    const roll = randInt(12);
    switch (roll) {
      case 0:
        await uiWildcardHandler('PAUSE_COMBAT', {});
        break;
      case 1:
        await uiWildcardHandler('RESUME_COMBAT', {});
        break;
      case 2:
        await uiWildcardHandler('ALLOCATE_STAT_POINT', {
          stat: ['health', 'attack', 'shield', 'magic'][randInt(4)],
        });
        break;
      case 3:
        game.slot.gold = Math.max(game.slot.gold, 300_000);
        await uiWildcardHandler('RESPEC_STATS', {});
        break;
      case 4:
        await uiWildcardHandler('BUY_POTION', {});
        break;
      case 5:
        await uiWildcardHandler('USE_POTION_OUT_OF_COMBAT', {});
        break;
      case 6:
        await uiWildcardHandler('TRIGGER_SUPER', {});
        break;
      case 7:
        await uiWildcardHandler('OPEN_MAGIC_CANVAS', {});
        break;
      case 8:
        await uiWildcardHandler('SUBMIT_MAGIC_RUNE_STROKES', {
          strokes: [
            [
              { x: 400, y: 420 },
              { x: 480, y: 200 },
              { x: 560, y: 420 },
            ],
          ],
        });
        break;
      case 9:
        await uiWildcardHandler('OPEN_CHARACTER_HUB', {});
        break;
      case 10:
        await uiWildcardHandler('CLOSE_CHARACTER_HUB', {});
        break;
      default:
        await uiWildcardHandler('SWITCH_SAVE_SLOT', { slot: 1 + randInt(5) });
        break;
    }
  };

  // Run 1,000 seeded multi-device adversarial chaos & dt=0.0001s boundary-frame steps!
  for (let stepIdx = 0; stepIdx < 1000; stepIdx += 1) {
    // Re-enter active combat periodically when a fight ended or slot switch parked at Title/Store
    if (
      stepIdx % 25 === 0 ||
      ((game.phase === 'TITLE' || game.phase === 'MODAL' || !game.combatFSM) && rand() < 0.55)
    ) {
      game.combatPaused = false;
      if (!game.slot.prologueCompleted) {
        completePrologueNormal(game.slot, {});
      }
      game.slot.currentHP = Math.max(100, game.slot.maxHP);
      game.slot.gold = Math.max(game.slot.gold, 150_000);
      game.slot.currentRun.clearedEncounterNodes = [];
      const targetNodes = ['NODE_01', 'NODE_05', 'NODE_11', 'NODE_16', 'NODE_18'];
      const pickNode = targetNodes[stepIdx % targetNodes.length];
      await game.enterNode(pickNode, { autoEngage: true, skipIntro: true });
    }

    // Force deterministic `dt = 0.0001s` boundary-frame interrupts on all 5 critical state transitions!
    let stepDt = rand() < 0.22 ? 0.0001 : FIXED_DT;

    if (stepIdx === 120 || stepIdx === 520) {
      // Boundary Gate 1: `STAB_OPPORTUNITY` at `remaining = 0.00005s` with `dt = 0.0001s`
      await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
      game.combatFSM.stabManager.spawnSequence([{ socket: 'chest' }, { socket: 'head' }], 1.0);
      game.combatFSM._enterState(DUEL_STATES.STAB_OPPORTUNITY, 0.00005);
      if (game.combatFSM.stabManager.activeReticle) {
        game.combatFSM.stabManager.activeReticle.elapsedSec =
          game.combatFSM.stabManager.activeReticle.lifetimeSec - 0.00005;
      }
      stepDt = 0.0001;
      observedBoundaryGates.add('STAB_OPPORTUNITY');
    } else if (stepIdx === 240 || stepIdx === 640) {
      // Boundary Gate 2: `SWORD_CLASH_QTE` right at `3.59995s / 3.60s` timeout boundary (`dt = 0.0001s`)
      await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
      game.combatFSM.clash.meter = stepIdx === 240 ? 0.52 : 0.00001;
      game.combatFSM.clash.balance = game.combatFSM.clash.meter;
      game.combatFSM.clash.timerSec = 3.59995;
      game.combatFSM.clash.pushDecayRate = 0.30;
      game.combatFSM._enterState(DUEL_STATES.SWORD_CLASH_QTE, 0.00005);
      stepDt = 0.0001;
      observedBoundaryGates.add('SWORD_CLASH_QTE');
    } else if (stepIdx === 360 || stepIdx === 380) {
      // Boundary Gate 3: `GIANT_DISARM_STAGE_1` (`<= 66%` HP) & `GIANT_DISARM_STAGE_2` (`<= 33%` HP) + `dt = 0.0001s`
      await game.enterNode('NODE_05', { autoEngage: true, skipIntro: true });
      game.combatFSM.titan.rig = 'RIG_D_GIANT';
      game.combatFSM.titan.id = 'titan_24';
      game.combatFSM.titan.undisarmable = false;
      game.combatFSM.titan.disarmStage = stepIdx === 360 ? 0 : 1;
      game.combatFSM.titan.maxHP = 1000;
      game.combatFSM.titan.hp = stepIdx === 360 ? 661 : 331;
      game.combatFSM.onEvent = ((orig) => (evt) => {
        if (evt.type === GIANT_DISARM_EVENTS.STAGE_1) observedBoundaryGates.add('GIANT_DISARM_STAGE_1');
        if (evt.type === GIANT_DISARM_EVENTS.STAGE_2) observedBoundaryGates.add('GIANT_DISARM_STAGE_2');
        return orig?.(evt);
      })(game.combatFSM.onEvent);
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 0.00005, 4);
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.L, vector: DIR_VECTORS[DIR.L] });
      stepDt = 0.0001;
    } else if (stepIdx === 480 || stepIdx === 780) {
      // Boundary Gate 4: `MID_FIGHT_DISARM_CHOICE` (`KEEPER_LENS_CHOICE` on `NODE_11` at `0.00005s` boundary)
      await game.enterNode('NODE_11', { autoEngage: true, skipIntro: true });
      game.combatFSM.titan.isRaidriar = true;
      game.combatFSM.titan.isFirstRaidriarKillRun = true;
      game.combatFSM.titan.raidriarChoiceTriggered = false;
      game.combatFSM.titan.maxHP = 1000;
      game.combatFSM.titan.hp = 335;
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 1.5, 4);
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.R, vector: DIR_VECTORS[DIR.R] });
      if (game.combatFSM.state === DUEL_STATES.KEEPER_LENS_CHOICE) {
        observedBoundaryGates.add('MID_FIGHT_DISARM_CHOICE');
        game.combatFSM.stateTimerSec = 0.00005;
      }
      stepDt = 0.0001;
    } else if (stepIdx === 600 || stepIdx === 900) {
      // Boundary Gate 5: `BATTLE_VICTORY` (`FINISHING_BONUS_PHASE` `0.00005s` -> `_finalizeVictory()` on `dt = 0.0001s`)
      await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
      game.combatFSM.titan.hp = 1;
      game.combatFSM._enterBreakWindow('PARRY_BREAK', 1.5, 4);
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: DIR.U, vector: DIR_VECTORS[DIR.U] });
      if (game.combatFSM.state === DUEL_STATES.FINISHING_BONUS_PHASE) {
        game.combatFSM.stateTimerSec = 0.00005;
        observedBoundaryGates.add('BATTLE_VICTORY');
      }
      stepDt = 0.0001;
    }

    // Simultaneous multi-device adversarial burst BEFORE `stepFrame`!
    fireTouchSwipeBurst();
    fireKeyboardBurst();
    fireGamepadBurst();

    if (game.combatFSM && rand() < 0.65) {
      const extraIntents = 1 + randInt(3);
      for (let b = 0; b < extraIntents; b += 1) {
        if (!game.combatFSM) break;
        const d = randInt(8);
        const intentPool = [
          { type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] },
          { type: 'DODGE_START', side: rand() < 0.5 ? 'LEFT' : 'RIGHT' },
          { type: 'DODGE_END', side: rand() < 0.5 ? 'LEFT' : 'RIGHT' },
          { type: 'BLOCK_START' },
          { type: 'BLOCK_END' },
          { type: 'SUPER_TAP' },
          { type: 'MAGIC_TAP' },
          { type: 'STAB_KEY_TAP' },
          { type: 'CLASH_TAP' },
        ];
        if (rand() < 0.25) game.combatFSM.superMeter = 100;
        if (rand() < 0.25 && game.combatFSM.magicController) {
          game.combatFSM.magicController.cooldownRemainingSec = 0;
        }
        game.combatFSM.handleIntent(intentPool[randInt(intentPool.length)]);
      }
    }

    if (rand() < 0.22) {
      await fireAdversarialUiToggle();
    }

    game.stepFrame(stepDt);
    resetPad();

    // Post-frame adversarial late interrupt on boundary steps
    if (stepDt === 0.0001 && game.combatFSM) {
      const d = randInt(8);
      game.combatFSM.handleIntent({ type: 'SLASH_SWIPE', dir: d, vector: DIR_VECTORS[d] });
      game.stepFrame(0.0001);
    }

    assertFiniteNonNegativeInvariants(stepIdx);
  }

  // Verify all 3 device classes & all 6 critical boundary-frame interrupt gates executed!
  assert.equal(observedInputModes.has('TOUCH'), true, 'Touch bursts must register live TOUCH input mode');
  assert.equal(observedInputModes.has('KEYBOARD'), true, 'Keyboard bursts must register live KEYBOARD input mode');
  assert.equal(observedInputModes.has('GAMEPAD'), true, 'Gamepad bursts must register live GAMEPAD input mode');
  for (const gate of [
    'STAB_OPPORTUNITY',
    'SWORD_CLASH_QTE',
    'GIANT_DISARM_STAGE_1',
    'GIANT_DISARM_STAGE_2',
    'MID_FIGHT_DISARM_CHOICE',
    'BATTLE_VICTORY',
  ]) {
    assert.equal(observedBoundaryGates.has(gate), true, `Must exercise boundary-frame interrupt gate ${gate}`);
  }

  // Cleanly recover at step 1,000 into an active valid playable game phase & verify live responsiveness!
  game.combatPaused = false;
  resetPad();
  if (!game.slot.prologueCompleted) {
    completePrologueNormal(game.slot, {});
  }
  game.slot.currentHP = game.slot.maxHP;
  game.slot.currentRun.clearedEncounterNodes = [];
  await game.enterNode('NODE_01', { autoEngage: true, skipIntro: true });
  for (let f = 0; f < 10; f += 1) {
    game.stepFrame(FIXED_DT);
  }
  assert.equal(game.phase, 'COMBAT');
  assert.ok(game.combatFSM);
  assertFiniteNonNegativeInvariants(1000);

  game.destroy();
});














