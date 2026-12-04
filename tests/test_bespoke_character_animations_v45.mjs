import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseGLB, GLTFInstance } from '../public/js/engine/gltf_loader.js';
import {
  BESPOKE_TITAN_PROFILES,
  TITAN_ANIMATION_ARCHETYPES,
  TITANS_DB,
  computeEnemyStats,
} from '../public/js/data/enemies_db.js';
import {
  ATTACK_CHAINS,
  EnemyAIController,
  HUMAN_WINDUP_FLOORS_SEC,
  computeHumanFairWindupSec,
  resolveTitanBespokeMotionProfile,
} from '../public/js/combat/enemy_ai.js';
import { ARMORS } from '../public/js/data/items_db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(WORKSPACE_ROOT, 'public');

function loadParsedGLB(relPath) {
  const full = path.join(PUBLIC_DIR, relPath);
  assert.ok(fs.existsSync(full), `Missing GLB: ${relPath}`);
  const buf = fs.readFileSync(full);
  return parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), full);
}

function getWorldRot3(inst, idx) {
  const m = inst.nodeWorldMatrices[idx];
  const sx = Math.hypot(m[0], m[1], m[2]) || 1;
  const sy = Math.hypot(m[4], m[5], m[6]) || 1;
  const sz = Math.hypot(m[8], m[9], m[10]) || 1;
  return [
    m[0] / sx, m[4] / sy, m[8] / sz,
    m[1] / sx, m[5] / sy, m[9] / sz,
    m[2] / sx, m[6] / sy, m[10] / sz,
  ];
}

function getNodePos(inst, idx) {
  const m = inst.nodeWorldMatrices[idx];
  return [m[12], m[13], m[14]];
}

function mul3(a, b) {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function tr3(a) {
  return [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
}

function rotDeg3(a, b) {
  const r = mul3(tr3(a), b);
  const tr = Math.max(-1, Math.min(1, (r[0] + r[4] + r[8] - 1) * 0.5));
  return (Math.acos(tr) * 180) / Math.PI;
}

const UNIVERSAL_REQUIRED_CLIPS = [
  'Idle_Combat', 'Idle_Exploration', 'Idle_Store_Portrait', 'Walk_Exploration',
  'idle_marshal_stand', 'idle_relaxed', 'talk_explain', 'talk_emphatic', 'talk_nod_listen', 'skill_sovereign_wrath',
  'Intro_Taunt',
  'Slash_L2R', 'Slash_R2L', 'Slash_U2D', 'Slash_D2U',
  'Slash_UL2DR', 'Slash_Diag_UL2DR', 'Slash_UR2DL', 'Slash_Diag_UR2DL',
  'Slash_DL2UR', 'Slash_Diag_DL2UR', 'Slash_DR2UL', 'Slash_Diag_DR2UL',
  'Combo_Finish_Heavy', 'Combo_Finish_Huge', 'Combo_Finish_Mega', 'Combo_Finish_Ultra',
  'Super_Strike', 'Stab_Thrust', 'Attack_Stab',
  'Dodge_Left', 'Dodge_Right', 'Dodge_Stepback', 'Stepback_Retreat',
  'Block_Idle', 'Block_Impact', 'Block_Impact_Light', 'Shield_Break_Stagger',
  'Parry_Deflect', 'Parry_Left', 'Parry_Right',
  'Parry_Counter_Slash', 'Parry_Staggered_Open',
  'Dizzy_Stun_Open', 'Blade_Clash_Loop', 'Clash_Strain_Loop', 'Magic_Cast_Rune',
  'Hit_React', 'Hit_React_Light', 'Hit_React_Left', 'Hit_React_Right', 'Hit_React_Heavy',
  'Attack_Shield_Bash', 'Attack_Kick_Roundhouse', 'Attack_Punch_Backhand',
  'Equip_Weapon_Flourish', 'Death_Collapse',
];

const SIRIS_PLAYER_CLIPS = [
  'Super_Activation',
  'Parry_R', 'Parry_UR', 'Parry_U', 'Parry_UL', 'Parry_L', 'Parry_DL', 'Parry_D', 'Parry_DR',
  'Draw_Unsheathe', 'Sheathe_Stow',
  'Equip_Shield_Brace', 'Equip_Armor_Flex', 'Equip_Helm_Check', 'Equip_Ring_Check',
  'Use_Potion_Drink',
];

const SIRIS_STORY_CUTSCENE_CLIPS = [
  'Cutscene_March_Challenge',
  'Cutscene_Kneel_Wounded',
  'Cutscene_Execute_Impale',
  'Cutscene_Impaled_Collapse',
  'Cutscene_Vow_Oath',
  'Cutscene_Disarmed_Stumble_Kneel',
  'Cutscene_Kneel_Fealty',
  'Cutscene_Reclaim_Sword_Rise',
  'Cutscene_Plunge_Obelisk',
  'Cutscene_Awe_Hologram',
];

const TITAN_STORY_CUTSCENE_MAP = {
  titan_07: [
    'Cutscene_Throne_Command', 'Cutscene_Champion_Step_Down', 'Cutscene_Kneel_Wounded',
    'Cutscene_Execute_Impale', 'Cutscene_Impaled_Collapse', 'Cutscene_Offer_Hand',
    'Raidriar_Helio_Tempest', 'Raidriar_Blade_Skyward', 'GodKing_Infinity_Flurry', 'Intro_Taunt_Raidriar',
  ],
  titan_08: ['Cutscene_Pod_Awaken', 'Cutscene_Kneel_Wounded', 'Cutscene_Impaled_Collapse', 'Archarin_Mirror_Fury'],
  titan_17: ['Cutscene_Champion_Step_Down', 'Cutscene_Impaled_Collapse'],
  titan_18: ['Cutscene_Throne_Command', 'Cutscene_Champion_Step_Down', 'Cutscene_Offer_Hand', 'Intro_Taunt_Ealoseum'],
  titan_21: ['Cutscene_Break_Chains_Roar', 'Intro_Taunt_Kuero'],
  titan_25: ['Cutscene_Break_Chains_Roar', 'Intro_Taunt_Gortoel'],
  titan_28: ['Cutscene_Champion_Step_Down', 'Cutscene_Break_Chains_Roar', 'Intro_Taunt_ZeroMech'],
};

const DUAL_CLIPS = [
  'Dual_Cross_Scissor', 'Dual_Whirlwind', 'Dual_Flurry_L2R', 'Dual_Flurry_R2L', 'Jester_Owl_Spin_Flip',
];

test('1. All 37 character GLBs embed 100% of combat, weapon-class & cutscene clips natively (sharedRetargetFallbackCount === 0)', () => {
  const sharedParsed = loadParsedGLB('assets/models/characters/forge_shared_clips.glb');
  assert.ok(sharedParsed.animations.length >= 165, 'Shared bank embeds >=165 clips including all 15 v46 Cutscene_* clips');

  // 1A. All 9 Renn armors (including Dual-Wield & all 10 Siris/Ausar Cutscene Acting clips)
  for (const arm of ARMORS) {
    const parsed = loadParsedGLB(arm.modelPath);
    const inst = new GLTFInstance(parsed);
    inst.bindSharedAnimations(sharedParsed);

    const needed = [...UNIVERSAL_REQUIRED_CLIPS, ...SIRIS_PLAYER_CLIPS, ...SIRIS_STORY_CUTSCENE_CLIPS, ...DUAL_CLIPS, 'Death_Collapse_Knight'];
    for (const clipName of needed) {
      assert.ok(
        inst.nativeClipNames.has(clipName),
        `${arm.id} (${arm.modelPath}) must natively embed ${clipName}`
      );
      const ok = inst.playAnimation(clipName, { loop: false, crossFade: 0 });
      assert.equal(ok, true, `${arm.id} failed to play ${clipName}`);
      const tel = inst.getAnimationSourceTelemetry();
      assert.equal(tel.activeClipIsNative, true, `${arm.id}::${clipName} fell back to shared retargeting!`);
      assert.equal(tel.sharedRetargetFallbackCount, 0, `${arm.id} had shared fallback on ${clipName}`);
    }
    assert.equal(inst.nativeClipNames.has('Mech_Turret_Spin'), false, `${arm.id} must not bloat with Mech_Turret_Spin`);
    assert.equal(inst.nativeClipNames.has('Giant_Pillar_Sweep'), false, `${arm.id} must not bloat with Giant_Pillar_Sweep`);
  }

  // 1B. All 28 Wreckers (including rig-specific Giant/Dual/Mech & Boss Intro/Signature/Story-Acting clips, zero cross-rig bloat!)
  for (const titan of TITANS_DB) {
    const parsed = loadParsedGLB(titan.modelPath);
    const inst = new GLTFInstance(parsed);
    inst.bindSharedAnimations(sharedParsed);

    const needed = [...UNIVERSAL_REQUIRED_CLIPS, 'Titan_Shield_Bash_Kick', 'Titan_Unblockable_Sky_Cleave'];
    if (titan.rigClass === 'RIG_C_DUAL' || titan.id === 'titan_02' || titan.id === 'titan_08' || titan.id === 'titan_15') {
      needed.push(...DUAL_CLIPS);
    } else {
      assert.equal(inst.nativeClipNames.has('Dual_Whirlwind'), false, `${titan.id} (${titan.rigClass}) must prune unused Dual_Whirlwind`);
    }
    if (titan.rigClass === 'RIG_D_GIANT') {
      needed.push('Giant_Foot_Stomp', 'Giant_Pillar_Sweep', 'Giant_Overhead_Smash', 'Giant_Bear_Grab', 'Giant_Weapon_Drop_1', 'Giant_Weapon_Drop_2');
    } else {
      assert.equal(inst.nativeClipNames.has('Giant_Pillar_Sweep'), false, `${titan.id} (${titan.rigClass}) must prune unused Giant_Pillar_Sweep`);
    }
    if (titan.rigClass === 'RIG_E_MECH') {
      needed.push('Mech_Turret_Spin', 'Mech_Laser_Cannon', 'Mech_Jet_Leap_Slam', 'ZeroMech_Hydraulic_Slam');
    } else {
      assert.equal(inst.nativeClipNames.has('Mech_Turret_Spin'), false, `${titan.id} (${titan.rigClass}) must prune unused Mech_Turret_Spin`);
    }
    if (titan.bespokeMotionProfile?.signatureFinisherClip) {
      needed.push(titan.bespokeMotionProfile.signatureFinisherClip);
    }
    if (TITAN_STORY_CUTSCENE_MAP[titan.id]) {
      needed.push(...TITAN_STORY_CUTSCENE_MAP[titan.id]);
    }

    for (const clipName of needed) {
      assert.ok(
        inst.nativeClipNames.has(clipName),
        `${titan.id} (${titan.name}) must natively embed ${clipName}`
      );
      const ok = inst.playAnimation(clipName, { loop: false, crossFade: 0 });
      assert.equal(ok, true, `${titan.id} failed to play ${clipName}`);
      inst.update(0.08);
      const tel = inst.getAnimationSourceTelemetry();
      assert.equal(tel.activeClipIsNative, true, `${titan.id}::${clipName} was not native!`);
      assert.equal(tel.sharedRetargetFallbackCount, 0, `${titan.id} fell back to shared clips: ${tel.sharedFallbackClips.join(',')}`);
    }
  }
});

test('2. 8 Distinct Wrecker Martial Archetypes & Pairwise Non-Identical Per-Character Stances and Strikes', () => {
  assert.equal(Object.keys(TITAN_ANIMATION_ARCHETYPES).length, 8);
  assert.equal(Object.keys(BESPOKE_TITAN_PROFILES).length, 28);

  const seenArchetypes = new Set();
  const seenStanceStyles = new Set();
  for (const t of TITANS_DB) {
    assert.ok(t.animationArchetype && TITAN_ANIMATION_ARCHETYPES[t.animationArchetype], `${t.id} missing valid animationArchetype`);
    assert.ok(t.bespokeMotionProfile, `${t.id} missing bespokeMotionProfile`);
    seenArchetypes.add(t.animationArchetype);
    seenStanceStyles.add(t.bespokeMotionProfile.stanceStyle);

    const stats = computeEnemyStats(t.id, { bloodline: 2, seed: 7 });
    assert.equal(stats.animationArchetype, t.animationArchetype);
    const ai = new EnemyAIController(t.id, { bloodline: 2, seed: 7 });
    assert.deepEqual(ai.getBespokeMotionProfile(), resolveTitanBespokeMotionProfile(t.id));
  }
  assert.equal(seenArchetypes.size, 8, 'All 8 martial archetypes must be represented across TITANS_DB');
  assert.equal(seenStanceStyles.size, 28, 'Every one of the 28 Wreckers must have its own unique stanceStyle');

  // Measure actual GLB posed silhouettes on Idle_Combat, Walk_Exploration, and Combo_Finish_Heavy
  const metricsById = {};
  for (const t of TITANS_DB) {
    const parsed = loadParsedGLB(t.modelPath);
    const bindInst = new GLTFInstance(parsed);
    bindInst.update(0);
    const pelIdx = bindInst.nodeNameMap.get('pelvis');
    const hdIdx = bindInst.nodeNameMap.get('head');
    const sp3Idx = bindInst.nodeNameMap.get('spine_03');
    const flIdx = bindInst.nodeNameMap.get('foot_l');
    const frIdx = bindInst.nodeNameMap.get('foot_r');
    const wpnIdx = bindInst.resolveBoneNode('WeaponMountR', 15);
    const bindPelY = getNodePos(bindInst, pelIdx)[1];

    const inst = new GLTFInstance(parsed);
    inst.playAnimation('Idle_Combat', { loop: true, crossFade: 0 });
    inst.update(0);
    const pPel = getNodePos(inst, pelIdx);
    const pHd = getNodePos(inst, hdIdx);
    const pSp3 = getNodePos(inst, sp3Idx);
    const pFl = getNodePos(inst, flIdx);
    const pFr = getNodePos(inst, frIdx);
    const pWpn = getNodePos(inst, wpnIdx);

    const spineLeanDeg = (Math.atan2(pHd[2] - pPel[2], Math.max(0.1, pHd[1] - pPel[1])) * 180) / Math.PI;
    const normPelDrop = (pPel[1] - bindPelY) / Math.max(0.4, bindPelY);
    const normAnkleSpan = Math.hypot(pFl[0] - pFr[0], pFl[2] - pFr[2]) / Math.max(0.4, bindPelY);
    const wpnRelSp3Norm = [
      (pWpn[0] - pSp3[0]) / Math.max(0.4, bindPelY),
      (pWpn[1] - pSp3[1]) / Math.max(0.4, bindPelY),
      (pWpn[2] - pSp3[2]) / Math.max(0.4, bindPelY),
    ];

    inst.playAnimation('Combo_Finish_Heavy', { loop: false, crossFade: 0 });
    inst.animTime = 0.58;
    inst._sampleAnimation(inst.activeAnim, 0.58);
    inst.updateMatrices();
    const pWpnHeavy = getNodePos(inst, wpnIdx).map((v, k) => (v - pPel[k]) / Math.max(0.4, bindPelY));

    metricsById[t.id] = { spineLeanDeg, normPelDrop, normAnkleSpan, wpnRelSp3Norm, pWpnHeavy };
  }

  // Verify strong biomechanical contrast across archetypes:
  // Primal Monsters (titan_22, 23, 25) & Predatory Stalkers (02, 15, 19, 20) lean significantly further forward
  // and crouch deeper than Long-Reach Lamp Duelists (07, 08, 17, 18)!
  const meanOf = (ids, fn) => ids.reduce((s, id) => s + fn(metricsById[id]), 0) / ids.length;
  const sovereignIds = ['titan_07', 'titan_08', 'titan_17', 'titan_18'];
  const monsterIds = ['titan_22', 'titan_23', 'titan_25'];
  const stalkerIds = ['titan_02', 'titan_15', 'titan_19', 'titan_20'];

  const sovLean = meanOf(sovereignIds, (m) => m.spineLeanDeg);
  const monLean = meanOf(monsterIds, (m) => m.spineLeanDeg);
  const stkLean = meanOf(stalkerIds, (m) => m.spineLeanDeg);
  assert.ok(monLean - sovLean >= 14.0, `Primal Monsters (${monLean.toFixed(1)}°) must hunch >=14° further forward than Sovereign Duelists (${sovLean.toFixed(1)}°)`);
  assert.ok(stkLean - sovLean >= 12.0, `Predatory Stalkers (${stkLean.toFixed(1)}°) must lean >=12° further forward than Sovereign Duelists (${sovLean.toFixed(1)}°)`);

  const sovDrop = meanOf(sovereignIds, (m) => m.normPelDrop);
  const stkDrop = meanOf(stalkerIds, (m) => m.normPelDrop);
  assert.ok(stkDrop <= sovDrop - 0.06, `Predatory Stalkers (${stkDrop.toFixed(3)}) must crouch significantly deeper than Sovereign Duelists (${sovDrop.toFixed(3)})`);

  // Verify same-slug Wreckers that previously shared byte-identical animations are now genuinely distinct!
  const sameSlugPairs = [
    ['titan_01', 'titan_04'], // ashen_knight: Bastion vs Silent Blademaster
    ['titan_01', 'titan_03'], // ashen_knight: Heater Phalanx vs Gilded Vanguard
    ['titan_07', 'titan_12'], // armored_paladin: Keeper Sovereign vs Glacial Blademaster
    ['titan_10', 'titan_11'], // armored_paladin: Cerulean Phalanx vs Crimson Reaver
    ['titan_06', 'titan_21'], // bandit_scout: Skirmisher Rogue vs the Tallywife Blademaster
    ['titan_08', 'titan_17'], // hollow_warden: the Cantor vs Shingle Reeve
    ['titan_15', 'titan_25'], // thornfolk_warchief: Ballast-Bearer Stalker vs the Windlass Behemoth
    ['titan_18', 'titan_23'], // the_foreman: the Briner Sovereign vs Executioner Monster
    ['titan_09', 'titan_28'], // sentinel_prime: Horned Brute vs Bellman
    ['titan_26', 'titan_27'], // stone_sentinel: Lamp-Engine vs Buoy-Walker
  ];
  for (const [idA, idB] of sameSlugPairs) {
    const a = metricsById[idA];
    const b = metricsById[idB];
    const diffScore =
      Math.abs(a.spineLeanDeg - b.spineLeanDeg) * 0.05 +
      Math.abs(a.normPelDrop - b.normPelDrop) * 4.0 +
      Math.abs(a.normAnkleSpan - b.normAnkleSpan) * 2.5 +
      Math.hypot(
        a.wpnRelSp3Norm[0] - b.wpnRelSp3Norm[0],
        a.wpnRelSp3Norm[1] - b.wpnRelSp3Norm[1],
        a.wpnRelSp3Norm[2] - b.wpnRelSp3Norm[2]
      ) * 3.0 +
      Math.hypot(
        a.pWpnHeavy[0] - b.pWpnHeavy[0],
        a.pWpnHeavy[1] - b.pWpnHeavy[1],
        a.pWpnHeavy[2] - b.pWpnHeavy[2]
      );
    assert.ok(diffScore >= 0.08, `Same-slug Wreckers ${idA} and ${idB} animations are too similar (diffScore=${diffScore.toFixed(4)})`);
  }
});

test('3. Grounded Brute/Monster/Construct/Mecha Wreckers have ZERO 360° ballerina spins & Bellman locks thoracic chassis', () => {
  const groundedTitans = TITANS_DB.filter((t) => !t.bespokeMotionProfile.allowSpin360);
  assert.ok(groundedTitans.length >= 14, `Expected >=14 grounded non-spinning Wreckers, got ${groundedTitans.length}`);

  const checkedClips = ['Slash_L2R', 'Combo_Finish_Heavy', 'Combo_Finish_Huge', 'Combo_Finish_Mega', 'Super_Strike'];
  for (const titan of groundedTitans) {
    const parsed = loadParsedGLB(titan.modelPath);
    const inst = new GLTFInstance(parsed);
    const pelIdx = inst.nodeNameMap.get('pelvis');

    for (const clipName of checkedClips) {
      assert.equal(inst.playAnimation(clipName, { loop: false, crossFade: 0 }), true);
      const dur = inst.activeAnim.duration;
      const steps = 28;
      let prevYaw = null;
      let unwrappedYaw = 0;
      let minYaw = 0;
      let maxYaw = 0;
      for (let k = 0; k <= steps; k += 1) {
        const tSec = (dur * k) / steps;
        inst.animTime = tSec;
        inst._sampleAnimation(inst.activeAnim, tSec);
        inst.updateMatrices();
        const r = getWorldRot3(inst, pelIdx);
        // Forward +Z axis projected in XZ plane gives world pelvis heading
        const yaw = (Math.atan2(r[2], r[8]) * 180) / Math.PI;
        if (prevYaw !== null) {
          let d = yaw - prevYaw;
          while (d > 180) d -= 360;
          while (d < -180) d += 360;
          unwrappedYaw += d;
        }
        prevYaw = yaw;
        if (unwrappedYaw < minYaw) minYaw = unwrappedYaw;
        if (unwrappedYaw > maxYaw) maxYaw = unwrappedYaw;
      }
      const yawSpan = maxYaw - minYaw;
      assert.ok(
        yawSpan < 145.0,
        `Grounded Wrecker ${titan.id} (${titan.animationArchetype}) spun ${yawSpan.toFixed(1)}° (>=145°) during ${clipName}!`
      );
    }
  }

  // Verify Bellman (`titan_28`) rigid hydraulic thoracic chassis lock (`spine_01 <-> spine_02` delta <= 3.5°)
  const zmParsed = loadParsedGLB('assets/models/characters/titan_28.glb');
  const zmBind = new GLTFInstance(zmParsed);
  zmBind.update(0);
  const sp1Idx = zmBind.nodeNameMap.get('spine_01');
  const sp2Idx = zmBind.nodeNameMap.get('spine_02');
  const sp1BindRT = tr3(getWorldRot3(zmBind, sp1Idx));
  const sp2BindRT = tr3(getWorldRot3(zmBind, sp2Idx));

  const zmInst = new GLTFInstance(zmParsed);
  for (const clip of ['Idle_Combat', 'Walk_Exploration', 'Slash_L2R', 'Combo_Finish_Mega', 'ZeroMech_Hydraulic_Slam', 'Mech_Turret_Spin']) {
    assert.equal(zmInst.playAnimation(clip, { loop: false, crossFade: 0 }), true);
    const dur = zmInst.activeAnim.duration;
    for (let k = 0; k <= 20; k += 1) {
      const tSec = (dur * k) / 20;
      zmInst.animTime = tSec;
      zmInst._sampleAnimation(zmInst.activeAnim, tSec);
      zmInst.updateMatrices();
      const dR1 = mul3(getWorldRot3(zmInst, sp1Idx), sp1BindRT);
      const dR2 = mul3(getWorldRot3(zmInst, sp2Idx), sp2BindRT);
      const flexDeg = rotDeg3(dR1, dR2);
      assert.ok(
        flexDeg <= 3.5,
        `Bellman titan_28::${clip}@${tSec.toFixed(2)}s organic spine_01->spine_02 flex ${flexDeg.toFixed(2)}° > 3.5°!`
      );
    }
  }
});

test('4. Human Reaction Fairness Windup Floors (>=420/520/620ms), Cold-Boot JS Closure (<2.000 MiB) & Compact GLB Budget', () => {
  assert.ok(HUMAN_WINDUP_FLOORS_SEC.CHAIN_LIGHT >= 0.42);
  assert.ok(HUMAN_WINDUP_FLOORS_SEC.LEAD_LIGHT >= 0.48);
  assert.ok(HUMAN_WINDUP_FLOORS_SEC.MEDIUM_HEAVY_SWING >= 0.58);
  assert.ok(HUMAN_WINDUP_FLOORS_SEC.UNPARRYABLE_OR_GUARD_CRUSH >= 0.68);
  assert.ok(HUMAN_WINDUP_FLOORS_SEC.HEAVY_SLAM >= 0.82);

  for (const chain of Object.values(ATTACK_CHAINS)) {
    chain.strikes.forEach((s, idx) => {
      const fairSec = computeHumanFairWindupSec(s, 1.55, idx === 0);
      assert.ok(fairSec >= 0.42 - 1e-6, `${chain.id}#${s.hitIndex} windup ${fairSec}s < 0.42s`);
    });
  }

  // Cold-boot static closure < 2.000 MiB (2,097,152 B)
  const coldBootSet = new Set(['index.html', 'manifest.webmanifest', 'sw.js', 'css/style.css']);
  const queue = ['js/main.js'];
  while (queue.length > 0) {
    const cur = queue.shift();
    if (coldBootSet.has(cur) || cur.startsWith('vendor/')) continue;
    const fp = path.join(PUBLIC_DIR, cur);
    if (!fs.existsSync(fp)) continue;
    coldBootSet.add(cur);
    const src = fs.readFileSync(fp, 'utf8');
    for (const m of src.matchAll(/(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.\.?\/[^'"]+\.js)['"]/g)) {
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(cur), m[1]));
      if (!coldBootSet.has(dep) && !dep.startsWith('vendor/')) queue.push(dep);
    }
  }
  let totalColdBytes = 0;
  for (const rel of coldBootSet) {
    const fp = path.join(PUBLIC_DIR, rel);
    if (fs.existsSync(fp)) totalColdBytes += fs.statSync(fp).size;
  }
  assert.ok(
    totalColdBytes < 2 * 1024 * 1024,
    `Cold-boot app shell (${totalColdBytes} B) must stay strictly < 2,097,152 B (2.000 MiB)`
  );

  // Compact v46 Character GLB byte-size gate (pruned cross-rig bloat + lossless keyframe decimation <= 3.35 MiB per GLB!)
  let totalCharBytes = 0;
  for (const arm of ARMORS) {
    const st = fs.statSync(path.join(PUBLIC_DIR, arm.modelPath));
    totalCharBytes += st.size;
    assert.ok(st.size < 3.35 * 1024 * 1024, `${arm.id} GLB (${(st.size / 1048576).toFixed(2)} MiB) exceeds 3.35 MiB v46 compact budget`);
  }
  for (const t of TITANS_DB) {
    const st = fs.statSync(path.join(PUBLIC_DIR, t.modelPath));
    totalCharBytes += st.size;
    assert.ok(st.size < 3.35 * 1024 * 1024, `${t.id} GLB (${(st.size / 1048576).toFixed(2)} MiB) exceeds 3.35 MiB v46 compact budget`);
  }
  assert.ok(totalCharBytes < 112 * 1024 * 1024, `Total 37 character GLBs (${(totalCharBytes / 1048576).toFixed(2)} MiB) must stay < 112 MiB`);
});

test('5. v46 Expressive Physical Story-Acting Cutscene Clips (15 clips) exhibit genuine hip/knee/spine/arm/gaze choreography', () => {
  const sampleAt = (inst, clipName, tSec) => {
    assert.equal(inst.playAnimation(clipName, { loop: false, crossFade: 0 }), true, `Missing clip ${clipName}`);
    inst.animTime = tSec;
    inst._sampleAnimation(inst.activeAnim, tSec);
    inst.updateMatrices();
  };

  // 5A. Renn / Renn Story-Acting Clips (`siris_arm_01` & `siris_arm_05`)
  const siris = new GLTFInstance(loadParsedGLB('assets/models/equipment/siris_arm_01.glb'));
  siris.update(0);
  const sPel = siris.nodeNameMap.get('pelvis');
  const sHd = siris.nodeNameMap.get('head');
  const sHl = siris.nodeNameMap.get('hand_l');
  const sHr = siris.nodeNameMap.get('hand_r');
  const sWpn = siris.resolveBoneNode('WeaponMountR', 15);
  const bindPelYS = getNodePos(siris, sPel)[1];

  // Cutscene_March_Challenge: strides forward >= 0.55m & points sword upward
  sampleAt(siris, 'Cutscene_March_Challenge', 0.0);
  const mcZ0 = getNodePos(siris, sPel)[2];
  sampleAt(siris, 'Cutscene_March_Challenge', 1.64);
  const mcZ1 = getNodePos(siris, sPel)[2];
  const mcWpnM = siris.nodeWorldMatrices[sWpn];
  assert.ok(mcZ1 - mcZ0 >= 0.55, `Cutscene_March_Challenge forward march (${(mcZ1 - mcZ0).toFixed(3)}m) < 0.55m`);
  assert.ok(mcWpnM[5] >= 0.45 && mcWpnM[6] >= 0.70, `Cutscene_March_Challenge sword must point forward-upward (+Y=[${mcWpnM[4].toFixed(2)},${mcWpnM[5].toFixed(2)},${mcWpnM[6].toFixed(2)}])`);

  // Cutscene_Kneel_Wounded: pelvis drops -0.49m..-0.41m cleanly + upward gaze >= +15°
  sampleAt(siris, 'Cutscene_Kneel_Wounded', 1.48);
  const kwDrop = getNodePos(siris, sPel)[1] - bindPelYS;
  const kwHdR = getWorldRot3(siris, sHd);
  const kwGazeDeg = (Math.asin(Math.max(-1, Math.min(1, kwHdR[5]))) * 180) / Math.PI;
  assert.ok(kwDrop <= -0.41 && kwDrop >= -0.49, `Cutscene_Kneel_Wounded pelvis drop (${kwDrop.toFixed(3)}m) must be in [-0.49, -0.41]m`);
  assert.ok(kwGazeDeg >= 15.0, `Cutscene_Kneel_Wounded upward gaze (${kwGazeDeg.toFixed(1)}°) < 15.0°`);

  // Cutscene_Vow_Oath: starts kneeling, rises >= 0.38m holding sword vertically before visor
  sampleAt(siris, 'Cutscene_Vow_Oath', 0.0);
  const voY0 = getNodePos(siris, sPel)[1];
  sampleAt(siris, 'Cutscene_Vow_Oath', 1.82);
  const voY1 = getNodePos(siris, sPel)[1];
  assert.ok(voY1 - voY0 >= 0.38, `Cutscene_Vow_Oath kneeling-to-standing rise (${(voY1 - voY0).toFixed(3)}m) < 0.38m`);
  assert.ok(siris.nodeWorldMatrices[sWpn][5] >= 0.90, 'Cutscene_Vow_Oath sword must be held vertically before visor');

  // Cutscene_Disarmed_Stumble_Kneel & Cutscene_Kneel_Fealty & Cutscene_Reclaim_Sword_Rise
  sampleAt(siris, 'Cutscene_Disarmed_Stumble_Kneel', 0.0);
  const dsZ0 = getNodePos(siris, sPel)[2];
  sampleAt(siris, 'Cutscene_Disarmed_Stumble_Kneel', 1.86);
  const dsZ1 = getNodePos(siris, sPel)[2];
  assert.ok(dsZ1 - dsZ0 <= -0.40, `Cutscene_Disarmed_Stumble_Kneel backward recoil (${(dsZ1 - dsZ0).toFixed(3)}m) > -0.40m`);

  sampleAt(siris, 'Cutscene_Kneel_Fealty', 2.40);
  const kfHdR = getWorldRot3(siris, sHd);
  const kfGazeDeg = (Math.asin(Math.max(-1, Math.min(1, kfHdR[5]))) * 180) / Math.PI;
  assert.ok(kfGazeDeg <= -25.0, `Cutscene_Kneel_Fealty head bow (${kfGazeDeg.toFixed(1)}°) must bow <= -25°`);

  sampleAt(siris, 'Cutscene_Reclaim_Sword_Rise', 0.58);
  const rsHandY = getNodePos(siris, sHr)[1];
  sampleAt(siris, 'Cutscene_Reclaim_Sword_Rise', 1.68);
  const rsRiseY = getNodePos(siris, sPel)[1];
  assert.ok(rsHandY <= 0.45, `Cutscene_Reclaim_Sword_Rise floor reach hand_r.y (${rsHandY.toFixed(3)}m) > 0.45m`);
  assert.ok(rsRiseY >= bindPelYS - 0.05, 'Cutscene_Reclaim_Sword_Rise must surge back to full standing height');

  // Cutscene_Plunge_Obelisk & Cutscene_Awe_Hologram
  sampleAt(siris, 'Cutscene_Plunge_Obelisk', 1.36);
  const poApexY = getNodePos(siris, sWpn)[1];
  assert.ok(siris.nodeWorldMatrices[sWpn][5] <= -0.85, 'Cutscene_Plunge_Obelisk blade must point vertically tip-down');
  sampleAt(siris, 'Cutscene_Plunge_Obelisk', 1.82);
  const poLowY = getNodePos(siris, sWpn)[1];
  assert.ok(poApexY - poLowY >= 0.65, `Cutscene_Plunge_Obelisk vertical plunge (${(poApexY - poLowY).toFixed(3)}m) < 0.65m`);

  sampleAt(siris, 'Cutscene_Awe_Hologram', 2.18);
  const ahHdR = getWorldRot3(siris, sHd);
  const ahGazeDeg = (Math.asin(Math.max(-1, Math.min(1, ahHdR[5]))) * 180) / Math.PI;
  assert.ok(ahGazeDeg >= 18.0 && ahGazeDeg <= 25.5, `Cutscene_Awe_Hologram gaze elevation (${ahGazeDeg.toFixed(2)}°) must be in [18°, 25.5°]`);

  // 5B. the Keeper (`titan_07`), Shingle Reeve (`titan_17`), the Cantor (`titan_08`), the Windlass (`titan_25`)
  const raidriar = new GLTFInstance(loadParsedGLB('assets/models/characters/titan_07.glb'));
  raidriar.update(0);
  const rPel = raidriar.nodeNameMap.get('pelvis');
  const rHl = raidriar.nodeNameMap.get('hand_l');
  const rWpn = raidriar.resolveBoneNode('WeaponMountR', 15);

  sampleAt(raidriar, 'Cutscene_Throne_Command', 1.42);
  assert.ok(getNodePos(raidriar, rHl)[2] - getNodePos(raidriar, rPel)[2] >= 0.40, 'Cutscene_Throne_Command must sweep left hand forward');

  sampleAt(raidriar, 'Cutscene_Offer_Hand', 1.50);
  assert.ok(getNodePos(raidriar, rHl)[2] - getNodePos(raidriar, rPel)[2] >= 0.45, 'Cutscene_Offer_Hand must extend open left hand forward');

  sampleAt(raidriar, 'Cutscene_Execute_Impale', 1.18);
  const eiApexY = getNodePos(raidriar, rWpn)[1];
  sampleAt(raidriar, 'Cutscene_Execute_Impale', 1.54);
  const eiLowY = getNodePos(raidriar, rWpn)[1];
  assert.ok(eiApexY - eiLowY >= 0.68, `Cutscene_Execute_Impale downward impale (${(eiApexY - eiLowY).toFixed(3)}m) < 0.68m`);

  sampleAt(raidriar, 'Cutscene_Impaled_Collapse', 2.50);
  assert.ok(getNodePos(raidriar, rPel)[1] <= 0.36, 'Cutscene_Impaled_Collapse must slump down onto the flagstones');

  const darkKnight = new GLTFInstance(loadParsedGLB('assets/models/characters/titan_17.glb'));
  sampleAt(darkKnight, 'Cutscene_Champion_Step_Down', 0.0);
  const dkZ0 = getNodePos(darkKnight, darkKnight.nodeNameMap.get('pelvis'))[2];
  sampleAt(darkKnight, 'Cutscene_Champion_Step_Down', 1.34);
  const dkZ1 = getNodePos(darkKnight, darkKnight.nodeNameMap.get('pelvis'))[2];
  assert.ok(dkZ1 - dkZ0 >= 0.50, `Cutscene_Champion_Step_Down forward step (${(dkZ1 - dkZ0).toFixed(3)}m) < 0.50m`);

  const gortoel = new GLTFInstance(loadParsedGLB('assets/models/characters/titan_25.glb'));
  const gHl = gortoel.nodeNameMap.get('hand_l');
  const gHr = gortoel.nodeNameMap.get('hand_r');
  sampleAt(gortoel, 'Cutscene_Break_Chains_Roar', 0.0);
  const span0 = Math.abs(getNodePos(gortoel, gHl)[0] - getNodePos(gortoel, gHr)[0]);
  sampleAt(gortoel, 'Cutscene_Break_Chains_Roar', 1.18);
  const span1 = Math.abs(getNodePos(gortoel, gHl)[0] - getNodePos(gortoel, gHr)[0]);
  assert.ok(span1 - span0 >= 1.40, `the Windlass Cutscene_Break_Chains_Roar chain-snap wingspan delta (${(span1 - span0).toFixed(2)}m) < 1.40m`);

  const archarin = new GLTFInstance(loadParsedGLB('assets/models/characters/titan_08.glb'));
  sampleAt(archarin, 'Cutscene_Pod_Awaken', 0.0);
  const paZ0 = getNodePos(archarin, archarin.nodeNameMap.get('pelvis'))[2];
  sampleAt(archarin, 'Cutscene_Pod_Awaken', 1.66);
  const paZ1 = getNodePos(archarin, archarin.nodeNameMap.get('pelvis'))[2];
  assert.ok(paZ1 - paZ0 >= 0.42, `the Cantor Cutscene_Pod_Awaken step forward (${(paZ1 - paZ0).toFixed(3)}m) < 0.42m`);
});
