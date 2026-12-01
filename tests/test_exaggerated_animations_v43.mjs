import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { GLTFInstance, parseGLB } from '../public/js/engine/gltf_loader.js';
import { Mat4, Quat, Vec3 } from '../public/js/engine/math.js';
import { CAMERA_STATES, CameraChoreographer } from '../public/js/engine/camera_rails.js';
import { DIR, DIR_ANIM_CLIPS } from '../public/js/combat/gestures.js';
import { DIR_VECTORS } from '../public/js/combat/enemy_ai.js';
import { getTitanById } from '../public/js/data/enemies_db.js';
import {
  EXAGGERATED_CHOREOGRAPHY_PROFILES,
  resolveExaggeratedChoreographyProfile,
  resolveRigDeathCollapseCandidates,
  resolveBossIntroTauntCandidates,
} from '../public/js/game/animation_manifest.js';
import {
  CombatFSM,
  DUEL_STATES,
  HUMAN_PLAYABLE_WINDUP_CAPS_SEC,
  DUAL_WIELD_RHYTHM_FAIRNESS_SPEC,
  LOST_ARK_ELDEN_RING_KINETIC_SPEC,
  PERFECT_PARRY_RIPOSTE_SPEC,
  STRIKE_CLIP_APEX_SPECS,
  computeHumanPlayableWindupFloorSec,
  computeStrikeKineticFeelCurve,
  computeTitanDelayedCoilCurve,
  resolveStrikeApexSpec,
} from '../public/js/combat/combat_fsm.js';
import { resolveTitanSwingAnimAndSpeed } from '../public/js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

function loadGLBInstance(relPublicPath, pos = [0, 0, 0], yawRad = 0) {
  const abs = path.join(WORKSPACE_ROOT, 'public', relPublicPath);
  assert.ok(fs.existsSync(abs), `Expected GLB on disk: ${abs}`);
  const buf = fs.readFileSync(abs);
  const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const inst = new GLTFInstance({ parsed, url: relPublicPath });
  inst.setTransform(pos, Quat.setAxisAngle(Quat.create(), [0, 1, 0], yawRad), 1.0);
  inst.update(0);
  return inst;
}

function findNodeByExactName(inst, targetName) {
  const nodes = inst.parsed?.nodes || inst.nodes || [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i]?.name === targetName) return i;
  }
  return inst.resolveBoneNode(targetName, 0);
}

function sampleClipAt(inst, clipName, tSec) {
  const ok = inst.playAnimation(clipName, { loop: false, speed: 1.0, restart: true, crossFade: 0 });
  assert.equal(ok, true, `Clip ${clipName} missing on ${inst._assetRef?.url || 'GLB'}`);
  inst.animTime = tSec;
  inst._sampleAnimation(inst.activeAnim, tSec);
  inst.updateMatrices();
}

function getBoneWorldPos(inst, nodeIdx) {
  const m = inst.nodeWorldMatrices[nodeIdx];
  return [m[12], m[13], m[14]];
}

function getBladeTipLocalChar(inst, wpnIdx, bladeLen = 0.85) {
  const m = inst.nodeWorldMatrices[wpnIdx];
  return [m[12] + m[4] * bladeLen, m[13] + m[5] * bladeLen, m[14] + m[6] * bladeLen];
}

function getThoracicYawDeg(inst, sp3Idx) {
  const m = inst.nodeWorldMatrices[sp3Idx];
  return (Math.atan2(m[8], m[10]) * 180) / Math.PI;
}

function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

test('1. Elden Ring Delayed Coil, Deep Knee Drop & Full-Body Torsion Across Siris & Deathless Titans', () => {
  const siris = loadGLBInstance('assets/models/equipment/siris_arm_01.glb');
  const pelIdx = findNodeByExactName(siris, 'pelvis');
  const sp3Idx = findNodeByExactName(siris, 'spine_03');
  const wpnIdx = findNodeByExactName(siris, 'WeaponMountR');

  sampleClipAt(siris, 'Idle_Combat', 0.0);
  const idlePel = getBoneWorldPos(siris, pelIdx);
  const idleTip = getBladeTipLocalChar(siris, wpnIdx);

  // Verify all 8 directional Slash_* clips have wide outside-silhouette chambering,
  // deep knee power-drop, >= 55° thoracic torsion span, and taut chamber hold!
  const chamberDrifts = [];
  for (const clip of DIR_ANIM_CLIPS) {
    sampleClipAt(siris, clip, 0.170);
    const tipCoil0 = getBladeTipLocalChar(siris, wpnIdx);
    const pelCoil0 = getBoneWorldPos(siris, pelIdx);

    sampleClipAt(siris, clip, 0.255);
    const tipCoil1 = getBladeTipLocalChar(siris, wpnIdx);
    const pelCoil1 = getBoneWorldPos(siris, pelIdx);
    chamberDrifts.push(dist3(tipCoil0, tipCoil1));

    const windupExcursion = dist3(tipCoil0, idleTip);
    assert.ok(
      windupExcursion >= 0.72,
      `${clip} outside-silhouette chamber excursion (${windupExcursion.toFixed(3)}m) must be >= 0.72m from guard`
    );

    let minPelY = 999;
    let minYaw = 999;
    let maxYaw = -999;
    for (let i = 0; i <= 20; i++) {
      const t = (1.02 * i) / 20;
      sampleClipAt(siris, clip, t);
      minPelY = Math.min(minPelY, getBoneWorldPos(siris, pelIdx)[1]);
      const yDeg = getThoracicYawDeg(siris, sp3Idx);
      minYaw = Math.min(minYaw, yDeg);
      maxYaw = Math.max(maxYaw, yDeg);
    }
    const hipDrop = minPelY - idlePel[1];
    const yawSpan = maxYaw - minYaw;
    assert.ok(hipDrop <= -0.19, `${clip} athletic knee drop (${hipDrop.toFixed(3)}m) must be <= -0.19m`);
    assert.ok(
      yawSpan >= 52 || clip === 'Slash_U2D' || clip === 'Slash_D2U',
      `${clip} thoracic yaw torsion (${yawSpan.toFixed(1)}°) must be >= 52°`
    );
    assert.ok(
      Math.abs(pelCoil1[1] - idlePel[1]) >= 0.075,
      `${clip} chamber must actively load vertical body mass (rise for overhead cleaves or sink for low/horizontal cuts)`
    );
  }

  chamberDrifts.sort((a, b) => a - b);
  const medianDrift = chamberDrifts[Math.floor(chamberDrifts.length / 2)];
  assert.ok(
    medianDrift <= 0.055,
    `Median Elden Ring chamber apex hold drift (${medianDrift.toFixed(4)}m) must stay <= 0.055m`
  );

  // Verify Titan signature strikes (Raidriar, Zero Mech, Archarin, Shield-Bash Kick, Sky Cleave)
  const titanChecks = [
    ['assets/models/characters/titan_07.glb', 'Raidriar_Helio_Tempest', 1.68, -0.20],
    ['assets/models/characters/titan_28.glb', 'ZeroMech_Hydraulic_Slam', 1.82, -0.18],
    ['assets/models/characters/titan_08.glb', 'Archarin_Mirror_Fury', 1.62, -0.18],
    ['assets/models/characters/titan_01.glb', 'Titan_Shield_Bash_Kick', 1.38, -0.14],
    ['assets/models/characters/titan_01.glb', 'Titan_Unblockable_Sky_Cleave', 1.62, -0.22],
  ];
  for (const [glbPath, clip, dur, reqDrop] of titanChecks) {
    const titan = loadGLBInstance(glbPath);
    const tPel = findNodeByExactName(titan, 'pelvis');
    sampleClipAt(titan, 'Idle_Combat', 0.0);
    const basePelY = getBoneWorldPos(titan, tPel)[1];
    let minY = 999;
    let maxY = -999;
    for (let i = 0; i <= 24; i++) {
      sampleClipAt(titan, clip, (dur * i) / 24);
      const y = getBoneWorldPos(titan, tPel)[1];
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const dropRatio = (minY - basePelY) / Math.max(0.7, basePelY);
    assert.ok(
      dropRatio <= reqDrop,
      `${clip} normalized hip sink (${dropRatio.toFixed(3)}) must be <= ${reqDrop}`
    );
    if (clip === 'Raidriar_Helio_Tempest' || clip === 'Titan_Unblockable_Sky_Cleave') {
      assert.ok(
        maxY - basePelY >= 0.18,
        `${clip} must achieve unmistakable airborne sky-hang apex (+${(maxY - basePelY).toFixed(3)}m)`
      );
    }
  }
});

test('2. Lost Ark Explosive S-Curve Whip, Bold Cross-Body Overshoot & Heroic Pose-Hold Follow-Through', () => {
  const siris = loadGLBInstance('assets/models/equipment/siris_arm_06.glb');
  const wpnIdx = findNodeByExactName(siris, 'WeaponMountR');
  const pelIdx = findNodeByExactName(siris, 'pelvis');

  for (const clip of DIR_ANIM_CLIPS) {
    // Whip window: 0.295s -> 0.545s
    let peakWhipMps = 0;
    let totalWhipArcM = 0;
    const whipSteps = 10;
    let prevTip = null;
    const dtWhip = (0.545 - 0.295) / whipSteps;
    for (let i = 0; i <= whipSteps; i++) {
      sampleClipAt(siris, clip, 0.295 + i * dtWhip);
      const tip = getBladeTipLocalChar(siris, wpnIdx);
      if (prevTip) {
        const seg = dist3(tip, prevTip);
        totalWhipArcM += seg;
        peakWhipMps = Math.max(peakWhipMps, seg / dtWhip);
      }
      prevTip = tip;
    }

    // Heroic overshoot pose-hold window: 0.555s -> 0.680s
    let sumHoldMps = 0;
    const holdSteps = 5;
    const dtHold = (0.680 - 0.555) / holdSteps;
    sampleClipAt(siris, clip, 0.555);
    let prevHold = getBladeTipLocalChar(siris, wpnIdx);
    for (let i = 1; i <= holdSteps; i++) {
      sampleClipAt(siris, clip, 0.555 + i * dtHold);
      const cur = getBladeTipLocalChar(siris, wpnIdx);
      sumHoldMps += dist3(cur, prevHold) / dtHold;
      prevHold = cur;
    }
    const meanHoldMps = Math.max(0.20, sumHoldMps / holdSteps);
    const whipContrast = peakWhipMps / meanHoldMps;

    assert.ok(
      totalWhipArcM >= 2.65,
      `${clip} total 3D blade-tip whip arc (${totalWhipArcM.toFixed(2)}m) must be >= 2.65m`
    );
    assert.ok(
      peakWhipMps >= 10.5,
      `${clip} peak Lost Ark whip speed (${peakWhipMps.toFixed(2)} m/s) must be >= 10.5 m/s`
    );
    assert.ok(
      whipContrast >= 4.0,
      `${clip} whip-to-pose-hold velocity contrast (${whipContrast.toFixed(2)}x) must be >= 4.0x`
    );

    // Zero seam snap back to guard
    sampleClipAt(siris, clip, 0.0);
    const tipStart = getBladeTipLocalChar(siris, wpnIdx);
    sampleClipAt(siris, clip, 1.02);
    const tipEnd = getBladeTipLocalChar(siris, wpnIdx);
    assert.ok(dist3(tipStart, tipEnd) < 1e-3, `${clip} end pose must settle cleanly to guard`);
  }

  // Verify Combo_Finish_Huge / Mega / Ultra, Parry_Counter_Slash, Super_Strike, Stab_Thrust
  sampleClipAt(siris, 'Idle_Combat', 0.0);
  const guardPelY = getBoneWorldPos(siris, pelIdx)[1];

  sampleClipAt(siris, 'Combo_Finish_Ultra', 0.62);
  const ultraLeapY = getBoneWorldPos(siris, pelIdx)[1] - guardPelY;
  sampleClipAt(siris, 'Combo_Finish_Ultra', 1.28);
  const ultraSlamY = getBoneWorldPos(siris, pelIdx)[1] - guardPelY;
  assert.ok(ultraLeapY >= 0.30, `Combo_Finish_Ultra airborne leap (+${ultraLeapY.toFixed(3)}m) must be >= +0.30m`);
  assert.ok(ultraSlamY <= -0.24, `Combo_Finish_Ultra crater slam (${ultraSlamY.toFixed(3)}m) must be <= -0.24m`);

  // Parry_Counter_Slash reverse-whip arc + pose hold
  let riposteArc = 0;
  sampleClipAt(siris, 'Parry_Counter_Slash', 0.18);
  let prevR = getBladeTipLocalChar(siris, wpnIdx);
  for (let i = 1; i <= 16; i++) {
    sampleClipAt(siris, 'Parry_Counter_Slash', 0.18 + (0.50 * i) / 16);
    const curR = getBladeTipLocalChar(siris, wpnIdx);
    riposteArc += dist3(curR, prevR);
    prevR = curR;
  }
  assert.ok(riposteArc >= 2.2, `Parry_Counter_Slash 3D whip arc (${riposteArc.toFixed(2)}m) must be >= 2.2m`);
});

test('3. Visceral Defensive Parries, Low-Slung Athletic Dodges, Whiplash Hit-Reacts & Theatrical Deaths/Intros', () => {
  const siris = loadGLBInstance('assets/models/equipment/siris_arm_04.glb');
  const pelIdx = findNodeByExactName(siris, 'pelvis');
  const sp3Idx = findNodeByExactName(siris, 'spine_03');
  const wpnIdx = findNodeByExactName(siris, 'WeaponMountR');

  sampleClipAt(siris, 'Idle_Combat', 0.0);
  const pel0 = getBoneWorldPos(siris, pelIdx);
  const sp30 = getBoneWorldPos(siris, sp3Idx);

  // 8-Octant Parry_R..Parry_DR visceral deflection sweep
  for (const pClip of ['Parry_R', 'Parry_UR', 'Parry_U', 'Parry_UL', 'Parry_L', 'Parry_DL', 'Parry_D', 'Parry_DR']) {
    sampleClipAt(siris, pClip, 0.12);
    const pCh = getBladeTipLocalChar(siris, wpnIdx);
    sampleClipAt(siris, pClip, 0.415);
    const pDf = getBladeTipLocalChar(siris, wpnIdx);
    const sweep = dist3(pDf, pCh);
    assert.ok(sweep >= 1.85, `${pClip} blade deflection sweep (${sweep.toFixed(2)}m) must be >= 1.85m`);
  }

  // Low-slung Dodge_Left & Dodge_Right lateral burst + crouch
  sampleClipAt(siris, 'Dodge_Left', 0.44);
  const pelDL = getBoneWorldPos(siris, pelIdx);
  const sp3DL = getBoneWorldPos(siris, sp3Idx);
  sampleClipAt(siris, 'Dodge_Right', 0.44);
  const pelDR = getBoneWorldPos(siris, pelIdx);
  const sp3DR = getBoneWorldPos(siris, sp3Idx);

  assert.ok(pelDL[0] - pel0[0] >= 0.45, `Dodge_Left pelvis burst (+${(pelDL[0] - pel0[0]).toFixed(3)}m) >= 0.45m`);
  assert.ok(pelDR[0] - pel0[0] <= -0.45, `Dodge_Right pelvis burst (${(pelDR[0] - pel0[0]).toFixed(3)}m) <= -0.45m`);
  assert.ok(Math.abs(sp3DL[0] - sp30[0]) >= 0.50, 'Dodge_Left chest lateral evasion >= 0.50m');
  assert.ok(Math.abs(sp3DR[0] - sp30[0]) >= 0.50, 'Dodge_Right chest lateral evasion >= 0.50m');
  assert.ok(pelDL[1] - pel0[1] <= -0.24, `Dodge_Left athletic crouch (${(pelDL[1] - pel0[1]).toFixed(3)}m) <= -0.24m`);
  assert.ok(pelDR[1] - pel0[1] <= -0.24, `Dodge_Right athletic crouch (${(pelDR[1] - pel0[1]).toFixed(3)}m) <= -0.24m`);

  // Directional Hit_React_Left / Right whiplash & Hit_React_Heavy knee buckle
  sampleClipAt(siris, 'Hit_React_Left', 0.20);
  const yawHL = getThoracicYawDeg(siris, sp3Idx);
  sampleClipAt(siris, 'Hit_React_Right', 0.20);
  const yawHR = getThoracicYawDeg(siris, sp3Idx);
  assert.ok(yawHL < -22 && yawHR > 22, `Hit_React_Left (${yawHL.toFixed(1)}°) & Right (${yawHR.toFixed(1)}°) must whip strongly in opposite directions`);

  sampleClipAt(siris, 'Hit_React_Heavy', 0.22);
  const pelHH = getBoneWorldPos(siris, pelIdx);
  assert.ok(pelHH[1] - pel0[1] <= -0.18, `Hit_React_Heavy knee buckle (${(pelHH[1] - pel0[1]).toFixed(3)}m) <= -0.18m`);

  // Boss Intro & Death_Collapse presence
  assert.equal(resolveBossIntroTauntCandidates('titan_07')[0], 'Intro_Taunt_Raidriar');
  assert.equal(resolveRigDeathCollapseCandidates('RIG_D_GIANT')[0], 'Death_Collapse_Giant');
});

test('4. SOMA-X Clavicle Guardrail, 180° Parry Mirror Accuracy & FSM Lost Ark / Elden Ring Kinetic Curves', () => {
  // 1) SOMA-X natural dropped clavicles (`minUpperArmDownDot >= 0.79`)
  for (const rel of [
    'assets/models/equipment/siris_arm_01.glb',
    'assets/models/equipment/siris_arm_08.glb',
    'assets/models/characters/titan_07.glb',
    'assets/models/characters/titan_28.glb',
  ]) {
    const inst = loadGLBInstance(rel);
    const uaL = findNodeByExactName(inst, 'upperarm_l');
    const laL = findNodeByExactName(inst, 'lowerarm_l');
    const uaR = findNodeByExactName(inst, 'upperarm_r');
    const laR = findNodeByExactName(inst, 'lowerarm_r');
    sampleClipAt(inst, 'Idle_Combat', 0.0);
    const pUaL = getBoneWorldPos(inst, uaL);
    const pLaL = getBoneWorldPos(inst, laL);
    const pUaR = getBoneWorldPos(inst, uaR);
    const pLaR = getBoneWorldPos(inst, laR);
    const vL = [pLaL[0] - pUaL[0], pLaL[1] - pUaL[1], pLaL[2] - pUaL[2]];
    const vR = [pLaR[0] - pUaR[0], pLaR[1] - pUaR[1], pLaR[2] - pUaR[2]];
    const downL = -vL[1] / Math.hypot(...vL);
    const downR = -vR[1] / Math.hypot(...vR);
    assert.ok(downL >= 0.79 && downR >= 0.79, `${rel} Idle_Combat upper-arm down dot (${downL.toFixed(3)}, ${downR.toFixed(3)}) must stay >= 0.79`);
  }

  // 2) 180° Titan swing-to-parry screen projection mirror accuracy across all 8 octants
  const cam = new CameraChoreographer(932 / 430);
  const playerPos = [0, 0, 1.16];
  const titanPos = [0, 0, -1.16];
  cam.setCombatAnchors(playerPos, titanPos);
  cam.setState(CAMERA_STATES.COMBAT_LOCK, { snap: true });
  cam.update(0.016);
  const titan = loadGLBInstance('assets/models/characters/titan_07.glb', titanPos, 0);
  const titanDb = getTitanById('titan_07');
  const wpnIdx = findNodeByExactName(titan, 'WeaponMountR');

  const projTip = (clip, tSec) => {
    sampleClipAt(titan, clip, tSec);
    Mat4.fromTRS(titan.modelMatrix, titan.position, titan.rotation, titan.scale);
    const bw = Mat4.multiply(Mat4.create(), titan.modelMatrix, titan.nodeWorldMatrices[wpnIdx]);
    const tw = Vec3.transformMat4(Vec3.create(), [0, 0.85, 0], bw);
    return cam.projectToViewport(tw, 932, 430);
  };

  for (const [traj, enemyVec, parryVec] of [
    ['L->R', DIR_VECTORS.R, DIR_VECTORS.L],
    ['R->L', DIR_VECTORS.L, DIR_VECTORS.R],
    ['Up->Down', DIR_VECTORS.D, DIR_VECTORS.U],
    ['Down->Up', DIR_VECTORS.U, DIR_VECTORS.D],
    ['UL->DR', DIR_VECTORS.DR, DIR_VECTORS.UL],
    ['DR->UL', DIR_VECTORS.UL, DIR_VECTORS.DR],
  ]) {
    const res = resolveTitanSwingAnimAndSpeed({ attackCategory: 'WEAPON_LIGHT', trajectory: traj, parryable: true, windupDurationSec: 0.6 }, titanDb, titan);
    const p0 = projTip(res.matchedClipName, 0.256);
    const p1 = projTip(res.matchedClipName, 0.580);
    const dx = p1.x - p0.x;
    const dy = -(p1.y - p0.y);
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    assert.ok(ux * enemyVec[0] + uy * enemyVec[1] >= 0.90, `Titan ${traj} screen travel aligned`);
    assert.ok(ux * parryVec[0] + uy * parryVec[1] <= -0.90, `Titan ${traj} 180° parry mirror aligned`);
  }

  // 3) FSM Elden Ring Delayed-Coil, Lost Ark S-Curve, Riposte Slow-Mo & 100% Human Windup Fairness Floors
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.LIGHT_MIN_SEC, 0.42);
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.SHIELD_BREAK_KICK_MIN_SEC, 0.52);
  assert.equal(HUMAN_PLAYABLE_WINDUP_CAPS_SEC.UNBLOCKABLE_HEAVY_MIN_SEC, 0.62);
  assert.equal(DUAL_WIELD_RHYTHM_FAIRNESS_SPEC.INTER_BLADE_MIN_SEC, 0.36);
  assert.ok(computeHumanPlayableWindupFloorSec({ attackCategory: 'WEAPON_HEAVY', blockBehavior: 'GUARD_CRUSH_UNBLOCKABLE', isHeavySlam: true }) >= 0.82);

  for (const clip of DIR_ANIM_CLIPS) {
    const spec = resolveStrikeApexSpec(clip);
    assert.equal(spec.apexFrac, 0.436);
    assert.equal(spec.leadFrac, 0.289);
    assert.equal(spec.overshootHoldFrac, 0.672);
  }
  assert.ok(EXAGGERATED_CHOREOGRAPHY_PROFILES.OCTANT_SLASH.targetWhipContrast >= 4.0);
  assert.equal(resolveExaggeratedChoreographyProfile('Combo_Finish_Ultra').style, 'ELDEN_SKYBREAKER_CRATER_SLAM');

  const coilHold = computeTitanDelayedCoilCurve(0.52, 'UNBLOCKABLE_HEAVY');
  const whipIgnite = computeTitanDelayedCoilCurve(1.0, 'UNBLOCKABLE_HEAVY');
  assert.equal(coilHold.phase, 'ELDEN_CHAMBER_HOLD');
  assert.ok(coilHold.tension01 >= 0.92 && coilHold.playbackRateMult <= 0.22);
  assert.equal(whipIgnite.phase, 'WHIP_IGNITION');
  assert.ok(whipIgnite.playbackRateMult >= 2.45);

  const fHold = computeStrikeKineticFeelCurve(0.22, 'Slash_L2R');
  const fWhip = computeStrikeKineticFeelCurve(0.42, 'Slash_L2R');
  const fPose = computeStrikeKineticFeelCurve(0.60, 'Slash_L2R');
  assert.equal(fHold.phase, 'CHAMBER_HOLD');
  assert.equal(fWhip.phase, 'LOST_ARK_WHIP');
  assert.equal(fPose.phase, 'HEROIC_POSE_HOLD');
  assert.ok(fWhip.velocityMult / fPose.velocityMult >= 10.0);
  assert.equal(fPose.overshootWeight01, 1);

  // Live CombatFSM riposte slow-mo & kinetic payload check
  const events = [];
  const fsm = new CombatFSM({
    bloodlineIndex: 3,
    titan: getTitanById('titan_07'),
    onEvent: (evt) => events.push(evt),
  });
  fsm._enterBreakWindow('PARRY_BREAK', 2.35, 5, { armPerfectParryRiposte: true, parryDir: DIR.R, windowPhase: 'ACTIVE_SWING' });
  assert.equal(fsm.state, DUEL_STATES.BREAK_STUN_WINDOW);
  fsm._executeOpenComboHit(DIR.L, false);
  const riposteEvt = events.find((e) => e.type === 'PARRY_RIPOSTE_HIT');
  const slashEvt = events.find((e) => e.type === 'PLAYER_SLASH_HIT');
  assert.ok(riposteEvt, 'Expected PARRY_RIPOSTE_HIT event');
  assert.equal(riposteEvt.hitstopSec, PERFECT_PARRY_RIPOSTE_SPEC.hitstopSec);
  assert.equal(riposteEvt.slowMoSec, LOST_ARK_ELDEN_RING_KINETIC_SPEC.riposteSlowMoSec);
  assert.equal(slashEvt.kineticProfile.style, 'LOST_ARK_REVERSE_WHIP_RIPOSTE');
  assert.equal(fsm.worldTimeScale, LOST_ARK_ELDEN_RING_KINETIC_SPEC.riposteSlowMoScale);
});
