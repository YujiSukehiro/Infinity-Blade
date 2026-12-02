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
  'Super_Strike', 'Super_Activation', 'Stab_Thrust', 'Attack_Stab',
  'Dodge_Left', 'Dodge_Right', 'Dodge_Stepback', 'Stepback_Retreat',
  'Block_Idle', 'Block_Impact', 'Block_Impact_Light', 'Shield_Break_Stagger',
  'Parry_Deflect', 'Parry_Left', 'Parry_Right',
  'Parry_R', 'Parry_UR', 'Parry_U', 'Parry_UL', 'Parry_L', 'Parry_DL', 'Parry_D', 'Parry_DR',
  'Parry_Counter_Slash', 'Parry_Staggered_Open',
  'Dizzy_Stun_Open', 'Blade_Clash_Loop', 'Clash_Strain_Loop', 'Magic_Cast_Rune',
  'Hit_React', 'Hit_React_Light', 'Hit_React_Left', 'Hit_React_Right', 'Hit_React_Heavy',
  'Attack_Shield_Bash', 'Attack_Kick_Roundhouse', 'Attack_Punch_Backhand',
  'Draw_Unsheathe', 'Sheathe_Stow',
  'Equip_Weapon_Flourish', 'Equip_Shield_Brace', 'Equip_Armor_Flex', 'Equip_Helm_Check', 'Equip_Ring_Check',
  'Use_Potion_Drink', 'Death_Collapse',
];

const DUAL_CLIPS = [
  'Dual_Cross_Scissor', 'Dual_Whirlwind', 'Dual_Flurry_L2R', 'Dual_Flurry_R2L', 'Jester_Owl_Spin_Flip',
];

test('1. All 37 character GLBs embed 100% of combat, weapon-class & cutscene clips natively (sharedRetargetFallbackCount === 0)', () => {
  const sharedParsed = loadParsedGLB('assets/models/characters/forge_shared_clips.glb');
  assert.ok(sharedParsed.animations.length >= 150, 'Legacy shared bank stays intact on disk');

  // 1A. All 9 Siris armors (including Dual-Wield & Cutscene Acting clips)
  for (const arm of ARMORS) {
    const parsed = loadParsedGLB(arm.modelPath);
    const inst = new GLTFInstance(parsed);
    inst.bindSharedAnimations(sharedParsed);

    const needed = [...UNIVERSAL_REQUIRED_CLIPS, ...DUAL_CLIPS, 'Death_Collapse_Knight'];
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
  }

  // 1B. All 28 Titans (including rig-specific Giant/Dual/Mech & Boss Intro/Signature clips)
  for (const titan of TITANS_DB) {
    const parsed = loadParsedGLB(titan.modelPath);
    const inst = new GLTFInstance(parsed);
    inst.bindSharedAnimations(sharedParsed);

    const needed = [...UNIVERSAL_REQUIRED_CLIPS, 'Titan_Shield_Bash_Kick', 'Titan_Unblockable_Sky_Cleave'];
    if (titan.rigClass === 'RIG_C_DUAL' || titan.id === 'titan_02' || titan.id === 'titan_15') {
      needed.push(...DUAL_CLIPS);
    }
    if (titan.rigClass === 'RIG_D_GIANT' || titan.id === 'titan_25') {
      needed.push('Giant_Foot_Stomp', 'Giant_Pillar_Sweep', 'Giant_Overhead_Smash', 'Giant_Bear_Grab', 'Giant_Weapon_Drop_1', 'Giant_Weapon_Drop_2');
    }
    if (titan.rigClass === 'RIG_E_MECH') {
      needed.push('Mech_Turret_Spin', 'Mech_Laser_Cannon', 'Mech_Jet_Leap_Slam');
    }
    if (titan.bespokeMotionProfile?.signatureFinisherClip) {
      needed.push(titan.bespokeMotionProfile.signatureFinisherClip);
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

test('2. 8 Distinct Titan Martial Archetypes & Pairwise Non-Identical Per-Character Stances and Strikes', () => {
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
  assert.equal(seenStanceStyles.size, 28, 'Every one of the 28 Titans must have its own unique stanceStyle');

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
  // and crouch deeper than Regal Sovereign Duelists (07, 08, 17, 18)!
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

  // Verify same-slug Titans that previously shared byte-identical animations are now genuinely distinct!
  const sameSlugPairs = [
    ['titan_01', 'titan_04'], // ashen_knight: Bastion vs Silent Blademaster
    ['titan_01', 'titan_03'], // ashen_knight: Heater Phalanx vs Gilded Vanguard
    ['titan_07', 'titan_12'], // armored_paladin: God King Sovereign vs Glacial Blademaster
    ['titan_10', 'titan_11'], // armored_paladin: Cerulean Phalanx vs Crimson Reaver
    ['titan_06', 'titan_21'], // bandit_scout: Skirmisher Rogue vs Kuero Blademaster
    ['titan_08', 'titan_17'], // hollow_warden: Archarin vs Dark Knight
    ['titan_15', 'titan_25'], // thornfolk_warchief: Marrow Fiend Stalker vs Gortoel Behemoth
    ['titan_18', 'titan_23'], // the_foreman: Ealoseum Sovereign vs Executioner Monster
    ['titan_09', 'titan_28'], // sentinel_prime: Horned Brute vs Zero Mech
    ['titan_26', 'titan_27'], // stone_sentinel: Iron Golem vs Plated Golem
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
    assert.ok(diffScore >= 0.08, `Same-slug Titans ${idA} and ${idB} animations are too similar (diffScore=${diffScore.toFixed(4)})`);
  }
});

test('3. Grounded Brute/Monster/Construct/Mecha Titans have ZERO 360° ballerina spins & Zero Mech locks thoracic chassis', () => {
  const groundedTitans = TITANS_DB.filter((t) => !t.bespokeMotionProfile.allowSpin360);
  assert.ok(groundedTitans.length >= 14, `Expected >=14 grounded non-spinning Titans, got ${groundedTitans.length}`);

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
        `Grounded Titan ${titan.id} (${titan.animationArchetype}) spun ${yawSpan.toFixed(1)}° (>=145°) during ${clipName}!`
      );
    }
  }

  // Verify Zero Mech (`titan_28`) rigid hydraulic thoracic chassis lock (`spine_01 <-> spine_02` delta <= 3.5°)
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
        `Zero Mech titan_28::${clip}@${tSec.toFixed(2)}s organic spine_01->spine_02 flex ${flexDeg.toFixed(2)}° > 3.5°!`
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

  // Character GLB byte-size sanity (compact embedded tracks, well within <= 135 MB active duel VRAM)
  for (const t of TITANS_DB) {
    const st = fs.statSync(path.join(PUBLIC_DIR, t.modelPath));
    assert.ok(st.size < 8.5 * 1024 * 1024, `${t.id} GLB (${(st.size / 1048576).toFixed(2)} MiB) exceeds 8.5 MiB budget`);
  }
});
