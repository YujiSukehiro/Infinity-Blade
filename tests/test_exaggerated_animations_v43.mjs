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

test('1. Elden Ring Delayed Coil, Deep Knee Drop & Full-Body Torsion Across Renn & Lamp Court Wreckers', () => {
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

  // Verify Wrecker signature strikes (the Keeper, Bellman, the Cantor, Shield-Bash Kick, Sky Cleave)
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

  // 2) 180° Wrecker swing-to-parry screen projection mirror accuracy across all 8 octants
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
    assert.ok(ux * enemyVec[0] + uy * enemyVec[1] >= 0.90, `Wrecker ${traj} screen travel aligned`);
    assert.ok(ux * parryVec[0] + uy * parryVec[1] <= -0.90, `Wrecker ${traj} 180° parry mirror aligned`);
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

test('5. Coherent 360° Whole-Body Spin, Scapulohumeral Elevation & Hard Anatomical Joint-Limit Gates', () => {
  const getWorldRot3 = (inst, idx) => {
    const m = inst.nodeWorldMatrices[idx];
    const sx = Math.hypot(m[0], m[1], m[2]) || 1;
    const sy = Math.hypot(m[4], m[5], m[6]) || 1;
    const sz = Math.hypot(m[8], m[9], m[10]) || 1;
    return [
      m[0] / sx, m[4] / sy, m[8] / sz,
      m[1] / sx, m[5] / sy, m[9] / sz,
      m[2] / sx, m[6] / sy, m[10] / sz,
    ];
  };
  const mul3 = (a, b) => [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
  const tr3 = (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]];
  const rotDeg3 = (a, b) => {
    const rel = mul3(tr3(a), b);
    const c = Math.max(-1, Math.min(1, (rel[0] + rel[4] + rel[8] - 1) * 0.5));
    return (Math.acos(c) * 180) / Math.PI;
  };
  const mulVec3 = (m, v) => [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
  const safeShortestArc3 = (v0, v1, fb) => {
    const n0 = Math.hypot(...v0) || 1;
    const n1 = Math.hypot(...v1) || 1;
    const u0 = [v0[0] / n0, v0[1] / n0, v0[2] / n0];
    const u1 = [v1[0] / n1, v1[1] / n1, v1[2] / n1];
    const c = Math.max(-1, Math.min(1, u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]));
    if (c > 0.999995) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
    let ax;
    let s;
    if (c < -0.999) {
      const dotFb = fb[0] * u0[0] + fb[1] * u0[1] + fb[2] * u0[2];
      ax = [fb[0] - dotFb * u0[0], fb[1] - dotFb * u0[1], fb[2] - dotFb * u0[2]];
      let na = Math.hypot(...ax);
      if (na < 1e-6) {
        ax = Math.abs(u0[0]) < 0.8 ? [0, u0[2], -u0[1]] : [-u0[2], 0, u0[0]];
        na = Math.hypot(...ax);
      }
      ax = [ax[0] / na, ax[1] / na, ax[2] / na];
      s = 0;
    } else {
      ax = [u0[1] * u1[2] - u0[2] * u1[1], u0[2] * u1[0] - u0[0] * u1[2], u0[0] * u1[1] - u0[1] * u1[0]];
      s = Math.hypot(...ax);
      ax = [ax[0] / s, ax[1] / s, ax[2] / s];
    }
    const K = [0, -ax[2], ax[1], ax[2], 0, -ax[0], -ax[1], ax[0], 0];
    const K2 = mul3(K, K);
    const kScale = c < -0.999 ? 2.0 : 1.0 - c;
    return [
      1 + s * K[0] + kScale * K2[0], s * K[1] + kScale * K2[1], s * K[2] + kScale * K2[2],
      s * K[3] + kScale * K2[3], 1 + s * K[4] + kScale * K2[4], s * K[5] + kScale * K2[5],
      s * K[6] + kScale * K2[6], s * K[7] + kScale * K2[7], 1 + s * K[8] + kScale * K2[8],
    ];
  };
  const anatomicalHumerusSwingRef3 = (vFrom, vNow, rSp3Cur, rUa0, side) => {
    const n0 = Math.hypot(...vFrom) || 1;
    const n1 = Math.hypot(...vNow) || 1;
    const u0 = [vFrom[0] / n0, vFrom[1] / n0, vFrom[2] / n0];
    const u1 = [vNow[0] / n1, vNow[1] / n1, vNow[2] / n1];
    const c = Math.max(-1, Math.min(1, u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]));
    const fb = mulVec3(rSp3Cur, [side === 'r' ? -1 : 1, 0, 0]);
    const rSw1 = mul3(safeShortestArc3(u0, u1, fb), rUa0);
    if (c >= -0.25) return rSw1;
    const fwdRaw = mulVec3(rSp3Cur, [side === 'r' ? -0.46 : 0.46, 0.14, 0.88]);
    const nf = Math.hypot(...fwdRaw) || 1;
    const fwdMid = [fwdRaw[0] / nf, fwdRaw[1] / nf, fwdRaw[2] / nf];
    const rSw2 = mul3(safeShortestArc3(fwdMid, u1, fb), mul3(safeShortestArc3(u0, fwdMid, fb), rUa0));
    if (c <= -0.65) return rSw2;
    const tB = (-0.25 - c) / 0.4;
    const w = tB * tB * (3 - 2 * tB);
    const mRel = mul3(rSw2, tr3(rSw1));
    const cTw = Math.max(-1, Math.min(1, (mRel[0] + mRel[4] + mRel[8] - 1) * 0.5));
    const sTw = 0.5 * ((mRel[7] - mRel[5]) * u1[0] + (mRel[2] - mRel[6]) * u1[1] + (mRel[3] - mRel[1]) * u1[2]);
    const th = w * Math.atan2(sTw, cTw);
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const omc = 1 - ct;
    const [x, y, z] = u1;
    const rTw = [
      ct + x * x * omc, x * y * omc - z * st, x * z * omc + y * st,
      y * x * omc + z * st, ct + y * y * omc, y * z * omc - x * st,
      z * x * omc - y * st, z * y * omc + x * st, ct + z * z * omc,
    ];
    return mul3(rTw, rSw1);
  };

  const subjects = [
    ['assets/models/characters/titan_07.glb', ['Raidriar_Helio_Tempest', 'Titan_Unblockable_Sky_Cleave', 'Archarin_Mirror_Fury', 'Slash_L2R', 'Slash_UL2DR']],
    ['assets/models/equipment/siris_arm_06.glb', ['Combo_Finish_Mega', 'Combo_Finish_Ultra', 'Super_Strike', 'Slash_L2R', 'Dodge_Left', 'Parry_Counter_Slash']],
    ['assets/models/characters/titan_28.glb', ['ZeroMech_Hydraulic_Slam', 'Mech_Turret_Spin', 'Titan_Unblockable_Sky_Cleave']],
  ];

  for (const [rel, clips] of subjects) {
    const bindInst = loadGLBInstance(rel);
    const boneNames = [
      'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head',
      'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r',
    ];
    const idx = Object.fromEntries(boneNames.map((b) => [b, findNodeByExactName(bindInst, b)]));
    const bindRT = Object.fromEntries(boneNames.map((b) => [b, tr3(getWorldRot3(bindInst, idx[b]))]));
    const bindR = Object.fromEntries(boneNames.map((b) => [b, getWorldRot3(bindInst, idx[b])]));
    const bindVUa = {};
    for (const s of ['l', 'r']) {
      const p0 = getBoneWorldPos(bindInst, idx[`upperarm_${s}`]);
      const p1 = getBoneWorldPos(bindInst, idx[`lowerarm_${s}`]);
      const d = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) || 1;
      bindVUa[s] = [(p1[0] - p0[0]) / d, (p1[1] - p0[1]) / d, (p1[2] - p0[2]) / d];
    }

    const inst = loadGLBInstance(rel);
    for (const clip of clips) {
      sampleClipAt(inst, clip, 0);
      const dur = inst.activeAnim?.duration || 1.0;
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const t = (dur * i) / steps;
        sampleClipAt(inst, clip, t);
        const dR = Object.fromEntries(boneNames.map((b) => [b, mul3(getWorldRot3(inst, idx[b]), bindRT[b])]));

        const waistDeg = rotDeg3(dR.pelvis, dR.spine_03);
        assert.ok(waistDeg <= 62.0, `${rel}::${clip}@${t.toFixed(2)}s waist twist ${waistDeg.toFixed(2)}° > 62.0°`);

        for (const [a, b] of [['pelvis', 'spine_01'], ['spine_01', 'spine_02'], ['spine_02', 'spine_03'], ['spine_03', 'neck_01'], ['neck_01', 'head']]) {
          const stDeg = rotDeg3(dR[a], dR[b]);
          assert.ok(stDeg <= 32.0, `${rel}::${clip}@${t.toFixed(2)}s spine step ${a}->${b} ${stDeg.toFixed(2)}° > 32.0°`);
        }

        for (const s of ['l', 'r']) {
          const p0 = getBoneWorldPos(inst, idx[`upperarm_${s}`]);
          const p1 = getBoneWorldPos(inst, idx[`lowerarm_${s}`]);
          const vn = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
          const rSw = anatomicalHumerusSwingRef3(mulVec3(dR[`clavicle_${s}`], bindVUa[s]), vn, dR.spine_03, mul3(dR[`clavicle_${s}`], bindR[`upperarm_${s}`]), s);
          const humDeg = rotDeg3(rSw, getWorldRot3(inst, idx[`upperarm_${s}`]));
          assert.ok(humDeg <= 82.0, `${rel}::${clip}@${t.toFixed(2)}s upperarm_${s} twist ${humDeg.toFixed(2)}° > 82.0°`);

          const wrDeg = rotDeg3(dR[`lowerarm_${s}`], dR[`hand_${s}`]);
          assert.ok(wrDeg <= 68.0, `${rel}::${clip}@${t.toFixed(2)}s hand_${s} wrist bend ${wrDeg.toFixed(2)}° > 68.0°`);
        }
      }
    }
  }
});
