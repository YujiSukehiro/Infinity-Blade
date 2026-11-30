/**
 * V2 1:1 Footage-Matched Camera Choreography (`camera_rails.js`)
 * Matched directly against live 2010 UE3 gameplay frames:
 *  - `NeutralStandoff` (`step_177_shot_1`): Camera at Siris's right shoulder `(+0.78m right, +1.28m up, -1.52m back)`
 *    aiming slightly left across Titan `(-0.18m)` so Siris sits cleanly in the LOWER-LEFT (`nx ≈ 0.26..0.29`)
 *    in three-quarter right profile without EVER blocking center screen!
 *  - `Giant/Mech Low-Angle` (`step_201_shot_4`, `step_234_shot_1`): Drops low (`eye.y ≈ 0.88m -> look.y ≈ 1.95m`, `50°` FOV)
 *    looking up at towering Troll / Gortoel / Golem / Zero Mech!
 *  - `ExplorationRail` (`step_356_shot_1/2`): Supports 3rd-person over-the-shoulder framing behind Siris
 *    with stowed back-shield & sword visible in foreground!
 *  - `StorePortrait` / `CharacterTurntable` (`step_315_shot_2`): Full-bleed waist-up 3D portrait centered
 *    on the RIGHT 58% (`nx ≈ 0.67`) of the screen, 360° drag-rotatable!
 *  - `TitanPvpStandoff` (`?autostart=pvp`): Frames camera over-the-shoulder behind the playable TITAN!
 */

import {
  DEG2RAD,
  Mat4,
  SpringDamper1D,
  SpringDamperVec3,
  Vec3,
  clamp,
  lerp,
  projectWorldToScreen,
  screenPointToWorldRay,
} from "./math.js";

export const CAMERA_STATES = {
  EXPLORATION_RAIL: "ExplorationRail",
  ENGAGE_INTRO: "EngageIntro",
  NEUTRAL_STANDOFF: "NeutralStandoff",
  COMBAT_LOCK: "NeutralStandoff",
  DODGE_LEFT: "DodgeLeft",
  DODGE_RIGHT: "DodgeRight",
  BLOCK_IMPACT: "BlockImpact",
  PARRY_SUCCESS: "ParrySuccess",
  PARRY_BREAK: "ParryBreak",
  COMBO_EXECUTION: "ComboExecution",
  STAB_OPPORTUNITY: "StabOpportunity",
  SWORD_CLASH_QTE: "SwordClashQTE",
  SUPER_SEQUENCE: "SuperSequence",
  MAGIC_RUNE_CANVAS: "MagicRuneCanvas",
  FINISHING_BONUS: "FinishingBonusPhase",
  CHARACTER_TURNTABLE: "CharacterTurntable",
  STORE_PORTRAIT: "StorePortrait",
  TITAN_PVP_STANDOFF: "TitanPvpStandoff",
  CUTSCENE_SHOT: "CutsceneShot",
};

export class CameraChoreographer {
  constructor(aspect = 16 / 9) {
    this.aspect = aspect;
    this.near = 0.12;
    this.far = 280.0;

    this.state = CAMERA_STATES.NEUTRAL_STANDOFF;
    this.stateTimer = 0;

    this.posSpring = new SpringDamperVec3([1.48, 1.18, -0.82], 0.78, 14.0);
    this.lookSpring = new SpringDamperVec3([-0.45, 1.10, -1.16], 0.78, 14.0);
    this.fovSpring = new SpringDamper1D(50.5, 0.78, 14.0);
    this.rollSpring = new SpringDamper1D(0.0, 0.78, 16.0);

    this.playerRoot = Vec3.create(0, 0, 1.16);
    this.playerForward = Vec3.create(0, 0, -1);
    this.playerRight = Vec3.create(1, 0, 0);
    this.titanRoot = Vec3.create(0, 0, -1.16);
    this.titanScale = 1.0;
    this.titanSternumHeight = 1.10;
    this.isGiantRig = false;
    this.isTitanPvp = false;
    this.titanWindupHint = { active: false, weight: 0.0, dirX: 0.0, dirY: 0.0, phase: "NONE" };

    // Exploration rail & optional 3rd-person Siris follow anchor
    this.railPoints = [];
    this.railLooks = [];
    this.railProgress = 0;
    this.isWalkingRail = false;
    this.walkTime = 0;
    this.panYawDeg = 0;
    this.panPitchDeg = 0;
    this.explorationThirdPerson = false;

    // Turntable & Cutscene state
    this.turntableYawDeg = 18.0;
    this.storeRightBias = null; // null = auto (right-58% when z===0 Store, milder on Title z===0.8)
    this.cutsceneEye = Vec3.create(0.45, 1.48, 0.65);
    this.cutsceneTarget = Vec3.create(0, 1.38, -1.6);
    this.cutsceneFov = 40.0;

    this.trauma = 0;
    this.shakeTime = 0;
    this.clashIntensity = 0;
    this.comboHitIndex = 0;
    this.finisherTier = null;
    this.slashVector = Vec3.create(1, 0, 0);
    this.focusSocketWorld = Vec3.create(0, 1.4, -1.8);
    this.hitstopRemaining = 0;
    this.slowMoTimer = 0;
    this.slowMoScale = 1.0;

    this.eye = Vec3.create();
    this.target = Vec3.create();
    this.up = Vec3.create(0, 1, 0);
    this.camRight = Vec3.create(1, 0, 0);
    this.camUp = Vec3.create(0, 1, 0);
    this.viewMatrix = Mat4.create();
    this.projMatrix = Mat4.create();
    this.viewProjMatrix = Mat4.create();
    this.invViewProjMatrix = Mat4.create();
    this.viewProjNoTransMatrix = Mat4.create();

    this._updateBasis();
    this._rebuildMatrices();
  }

  setViewportAspect(width, height) {
    this.aspect = Math.max(0.25, width / Math.max(1, height));
  }

  _updateBasis() {
    const dx = this.titanRoot[0] - this.playerRoot[0];
    const dz = this.titanRoot[2] - this.playerRoot[2];
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      this.playerForward[0] = dx / len;
      this.playerForward[1] = 0;
      this.playerForward[2] = dz / len;
    } else {
      Vec3.set(this.playerForward, 0, 0, -1);
    }
    Vec3.cross(this.playerRight, this.playerForward, [0, 1, 0]);
    Vec3.normalize(this.playerRight, this.playerRight);
  }

  setCombatAnchors(playerPos, titanPos, { rigClass = "RIG_A_KNIGHT", titanScale = 1.0, isTitanPvp = false } = {}) {
    Vec3.copy(this.playerRoot, playerPos);
    Vec3.copy(this.titanRoot, titanPos);
    this.titanScale = titanScale || 1.0;
    this.isGiantRig = rigClass === "RIG_D_GIANT" || rigClass === "RIG_E_MECH" || this.titanScale >= 1.7;
    this.titanSternumHeight = this.isGiantRig ? 1.88 : clamp(1.10 * this.titanScale, 1.10, 1.56);
    this.isTitanPvp = Boolean(isTitanPvp);
    this._updateBasis();
  }

  setPvpPerspective(isTitanPlayer) {
    this.isTitanPvp = Boolean(isTitanPlayer);
  }

  setTitanWindupHint(hint = null) {
    if (!hint || !hint.active) {
      this.titanWindupHint.active = false;
      this.titanWindupHint.weight = 0.0;
      this.titanWindupHint.dirX = 0.0;
      this.titanWindupHint.dirY = 0.0;
      this.titanWindupHint.phase = "NONE";
      return this.titanWindupHint;
    }
    this.titanWindupHint.active = true;
    this.titanWindupHint.weight = clamp(Number(hint.weight ?? 1.0), 0.0, 1.0);
    this.titanWindupHint.dirX = clamp(Number(hint.dirX ?? 0.0), -1.0, 1.0);
    this.titanWindupHint.dirY = clamp(Number(hint.dirY ?? 0.0), -1.0, 1.0);
    this.titanWindupHint.phase = String(hint.phase || "WINDUP");
    return this.titanWindupHint;
  }

  getTitanWindupHint() {
    return { ...this.titanWindupHint };
  }

  _playerRelativeToWorld(rightM, upM, forwardOrBackM, out = Vec3.create()) {
    out[0] = this.playerRoot[0] + this.playerRight[0] * rightM + this.playerForward[0] * forwardOrBackM;
    out[1] = this.playerRoot[1] + upM;
    out[2] = this.playerRoot[2] + this.playerRight[2] * rightM + this.playerForward[2] * forwardOrBackM;
    return out;
  }

  _titanRelativeToWorld(rightM, upM, forwardOrBackM, out = Vec3.create()) {
    // Titan faces -playerForward (`titanForward = -playerForward`, `titanRight = -playerRight`)
    const tfx = -this.playerForward[0], tfz = -this.playerForward[2];
    const trx = -this.playerRight[0], trz = -this.playerRight[2];
    out[0] = this.titanRoot[0] + trx * rightM + tfx * forwardOrBackM;
    out[1] = this.titanRoot[1] + upM;
    out[2] = this.titanRoot[2] + trz * rightM + tfz * forwardOrBackM;
    return out;
  }

  setExplorationSpline(eyePoints, lookPoints) {
    this.railPoints = eyePoints.map((p) => Vec3.create(p[0], p[1], p[2]));
    this.railLooks = lookPoints.map((p) => Vec3.create(p[0], p[1], p[2]));
    this.railProgress = 0;
    this.panYawDeg = 0;
    this.panPitchDeg = 0;
    this.setState(CAMERA_STATES.EXPLORATION_RAIL, { snap: true });
  }

  panExploration(deltaYawDeg, deltaPitchDeg) {
    this.panYawDeg = clamp(this.panYawDeg + deltaYawDeg, -35.0, 35.0);
    this.panPitchDeg = clamp(this.panPitchDeg + deltaPitchDeg, -20.0, 20.0);
  }

  setState(newState, opts = {}) {
    this.state = newState;
    this.stateTimer = 0;

    if (opts.focusPoint) Vec3.copy(this.focusSocketWorld, opts.focusPoint);
    if (opts.comboHit != null) this.comboHitIndex = opts.comboHit;
    if (opts.storeRightBias !== undefined) this.storeRightBias = opts.storeRightBias;
    if (opts.finisherTier !== undefined) this.finisherTier = opts.finisherTier;
    else if (newState !== CAMERA_STATES.COMBO_EXECUTION) this.finisherTier = null;
    if (opts.slashVector) {
      this.slashVector[0] = opts.slashVector[0] ?? 0;
      this.slashVector[1] = opts.slashVector[1] ?? 0;
      this.slashVector[2] = 0;
    }

    if (newState === CAMERA_STATES.BLOCK_IMPACT) {
      const drain = opts.shieldDrain ?? 1;
      if (opts.shieldBroken) {
        this.rollSpring.impulse(-140.0);
        this.rollSpring.target = -8.0;
        this.fovSpring.impulse(38.0);
        this.addTrauma(0.55);
      } else {
        this.fovSpring.impulse(16.0 * drain);
        this.addTrauma(0.18 * drain);
      }
    } else if (newState === CAMERA_STATES.PARRY_SUCCESS) {
      this.hitstopRemaining = Math.max(this.hitstopRemaining, 0.050);
      this.fovSpring.impulse(-54.0);
      this.rollSpring.impulse((this.slashVector[0] >= 0 ? 1 : -1) * 38.0);
      this.addTrauma(0.26);
    } else if (newState === CAMERA_STATES.PARRY_BREAK) {
      this.hitstopRemaining = Math.max(this.hitstopRemaining, 0.090);
      this.fovSpring.impulse(-94.0);
      this.rollSpring.impulse((this.slashVector[0] >= 0 ? 1 : -1) * 54.0);
      this.addTrauma(0.42);
    } else if (newState === CAMERA_STATES.COMBO_EXECUTION) {
      const tier = String(opts.finisherTier || "").toUpperCase();
      if (opts.isFinisher) {
        if (tier === "ULTRA" || (!tier && this.comboHitIndex >= 5)) {
          this.slowMoTimer = 0.25;
          this.slowMoScale = 0.22;
          this.fovSpring.impulse(-92.0);
          this.rollSpring.impulse((this.slashVector[0] >= 0 ? 1 : -1) * 58.0);
          this.addTrauma(0.56);
        } else if (tier === "MEGA" || (!tier && this.comboHitIndex === 4)) {
          this.slowMoTimer = 0.21;
          this.slowMoScale = 0.26;
          this.fovSpring.impulse(-74.0);
          this.rollSpring.impulse((this.slashVector[0] >= 0 ? 1 : -1) * 42.0);
          this.addTrauma(0.48);
        } else {
          this.slowMoTimer = 0.18;
          this.slowMoScale = 0.30;
          this.fovSpring.impulse(-58.0);
          this.addTrauma(0.42);
        }
      } else {
        this.fovSpring.impulse(-22.0 - clamp(this.comboHitIndex, 1, 5) * 4.0);
        this.addTrauma(0.14);
      }
    } else if (newState === CAMERA_STATES.SUPER_SEQUENCE || newState === CAMERA_STATES.NEUTRAL_STANDOFF || newState === CAMERA_STATES.EXPLORATION_RAIL) {
      this.slowMoTimer = 0;
      this.slowMoScale = 1.0;
    } else if (newState === CAMERA_STATES.MAGIC_RUNE_CANVAS) {
      this.slowMoScale = 0.12;
    } else if (newState === CAMERA_STATES.FINISHING_BONUS) {
      this.slowMoScale = 0.35;
    }

    if (opts.snap) {
      const desired = this._computeStateDesired();
      this.posSpring.snap(desired.eye[0], desired.eye[1], desired.eye[2]);
      this.lookSpring.snap(desired.look[0], desired.look[1], desired.look[2]);
      this.fovSpring.snap(desired.fov);
      this.rollSpring.snap(desired.roll);
      Vec3.copy(this.eye, desired.eye);
      Vec3.copy(this.target, desired.look);
      const rollRad = desired.roll * DEG2RAD;
      Vec3.set(this.up, Math.sin(rollRad), Math.cos(rollRad), 0);
      this._rebuildMatrices(desired.fov);
    }
  }

  addTrauma(amount) {
    this.trauma = clamp(this.trauma + amount, 0, 1.0);
  }

  /**
   * Delivers an immediate spring-velocity camera punch aligned with a slash, parry, stab, or finisher
   * without altering resting state anchors.
   */
  triggerImpactPunch({ kind = "slash", slashVector = null, finisherTier = null, strength = 1.0 } = {}) {
    const s = clamp(strength, 0.1, 2.5);
    const sx = slashVector ? (slashVector[0] ?? 0) : 0;
    const sy = slashVector ? (slashVector[1] ?? 0) : 0;
    if (slashVector) {
      this.slashVector[0] = sx;
      this.slashVector[1] = sy;
    }
    if (finisherTier) this.finisherTier = finisherTier;

    const tierUpper = String(finisherTier || "").toUpperCase();
    const kindLower = String(kind || "").toLowerCase();
    const tierMul = tierUpper === "ULTRA" ? 1.65 : tierUpper === "MEGA" ? 1.35 : tierUpper === "HUGE" ? 1.15 : 1.0;
    const k = s * tierMul;

    this.fovSpring.impulse(-42.0 * k);
    this.lookSpring.impulse(
      this.playerRight[0] * sx * 0.92 * k,
      sy * 0.58 * k,
      this.playerRight[2] * sx * 0.92 * k
    );
    if (
      kindLower.includes("finish") ||
      kindLower.includes("parry") ||
      kindLower.includes("riposte") ||
      kindLower.includes("dodge") ||
      tierUpper
    ) {
      this.rollSpring.impulse((sx >= 0 ? 1 : -1) * 44.0 * k);
    }
    this.addTrauma(0.18 * k);
  }

  _evalCatmullSpline(pts, u, out) {
    if (pts.length === 0) return Vec3.set(out, 0, 1.5, 3.2);
    if (pts.length === 1) return Vec3.copy(out, pts[0]);
    const scaled = clamp(u, 0, 1) * (pts.length - 1);
    const i1 = Math.min(pts.length - 2, Math.floor(scaled));
    const t = scaled - i1;
    const i0 = Math.max(0, i1 - 1);
    const i2 = Math.min(pts.length - 1, i1 + 1);
    const i3 = Math.min(pts.length - 1, i1 + 2);
    return Vec3.catmullRom(out, pts[i0], pts[i1], pts[i2], pts[i3], t);
  }

  /**
   * Computes current 3rd-person exploration Siris ground anchor `[x, y, z]` just ahead-left of camera
   * so `main.js` can place Siris in foreground (`step_356_shot_1` & `step_356_shot_2`)!
   */
  getExplorationSirisTransform(outPos = Vec3.create()) {
    const dx = this.target[0] - this.eye[0];
    const dz = this.target[2] - this.eye[2];
    const hl = Math.hypot(dx, dz) || 1.0;
    const fx = dx / hl, fz = dz / hl;
    // Right vector in XZ: (fz_neg? cross([fx,0,fz], [0,1,0]) = [-fz, 0, fx])
    const rx = -fz, rz = fx;
    outPos[0] = this.eye[0] + fx * 1.38 - rx * 0.48;
    outPos[1] = Math.max(0.0, this.eye[1] - 1.34);
    outPos[2] = this.eye[2] + fz * 1.38 - rz * 0.48;
    const yaw = Math.atan2(fx, fz);
    return { position: outPos, yaw };
  }

  _computeStateDesired() {
    const standoffDist =
      Math.hypot(this.titanRoot[0] - this.playerRoot[0], this.titanRoot[2] - this.playerRoot[2]) || 2.32;
    const distScale = clamp(standoffDist / 2.32, 0.85, 1.65);
    const baseFov = this.isGiantRig ? 54.0 : 50.5;
    const eyeYBase = this.isGiantRig ? 0.92 : 1.18;
    const backBase = this.isGiantRig ? -1.42 : -0.82 * distScale;
    const actionBack = Math.min(backBase, -1.42);
    const rightBase = this.isGiantRig ? 1.52 : 1.48;
    const lookBiasLeft = this.isGiantRig ? -0.40 : -0.45;

    const sternum = Vec3.create(
      this.titanRoot[0] + this.playerRight[0] * lookBiasLeft,
      this.titanRoot[1] + this.titanSternumHeight,
      this.titanRoot[2] + this.playerRight[2] * lookBiasLeft
    );

    const eye = Vec3.create();
    const look = Vec3.copy(Vec3.create(), sternum);
    let fov = baseFov;
    let roll = 0.0;
    let allowWindupTracking = false;

    if (
      (this.isTitanPvp && (this.state === CAMERA_STATES.NEUTRAL_STANDOFF || this.state === CAMERA_STATES.ENGAGE_INTRO)) ||
      this.state === CAMERA_STATES.TITAN_PVP_STANDOFF
    ) {
      const sc = clamp(this.titanScale, 1.15, 2.25);
      fov = 54.0;
      this._titanRelativeToWorld(1.18 * sc, 1.72 * sc, -2.95 * sc, eye);
      look[0] = this.playerRoot[0];
      look[1] = Math.max(this.playerRoot[1] + 1.45, this.titanRoot[1] + 1.15 * sc);
      look[2] = this.playerRoot[2];
      return { eye, look, fov, roll };
    }

    switch (this.state) {
      case CAMERA_STATES.EXPLORATION_RAIL: {
        fov = 50.0;
        this._evalCatmullSpline(this.railPoints, this.railProgress, eye);
        this._evalCatmullSpline(this.railLooks, this.railProgress, look);
        if (this.isWalkingRail) {
          eye[1] += Math.abs(Math.sin(this.walkTime * Math.PI * 1.9)) * 0.025;
          eye[0] += Math.sin(this.walkTime * Math.PI * 0.95) * 0.012;
        }
        if (Math.abs(this.panYawDeg) > 0.01 || Math.abs(this.panPitchDeg) > 0.01) {
          const dir = Vec3.sub(Vec3.create(), look, eye);
          const dist = Math.max(0.5, Vec3.length(dir));
          const baseYaw = Math.atan2(dir[0], dir[2]);
          const basePitch = Math.asin(clamp(dir[1] / dist, -0.98, 0.98));
          const y = baseYaw - this.panYawDeg * DEG2RAD;
          const p = clamp(basePitch + this.panPitchDeg * DEG2RAD, -1.2, 1.2);
          look[0] = eye[0] + Math.cos(p) * Math.sin(y) * dist;
          look[1] = eye[1] + Math.sin(p) * dist;
          look[2] = eye[2] + Math.cos(p) * Math.cos(y) * dist;
        }
        break;
      }

      case CAMERA_STATES.ENGAGE_INTRO: {
        const t = clamp(this.stateTimer / 1.10, 0, 1);
        fov = lerp(53.5, baseFov, t);
        this._playerRelativeToWorld(rightBase, lerp(1.42, eyeYBase, t), lerp(-2.15, backBase, t), eye);
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.NEUTRAL_STANDOFF: {
        fov = baseFov;
        this._playerRelativeToWorld(rightBase, eyeYBase, backBase, eye);
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.DODGE_LEFT: {
        fov = baseFov + 3.0;
        this._playerRelativeToWorld(rightBase - 0.62, eyeYBase - 0.16, backBase - 0.12, eye);
        roll = -5.5;
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.DODGE_RIGHT: {
        fov = baseFov + 3.0;
        this._playerRelativeToWorld(rightBase + 0.56, eyeYBase - 0.16, backBase - 0.12, eye);
        roll = 5.5;
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.BLOCK_IMPACT: {
        fov = baseFov - 2.0;
        this._playerRelativeToWorld(rightBase, eyeYBase - 0.03, backBase - 0.14, eye);
        roll = this.stateTimer < 0.28 ? this.rollSpring.target : 0.0;
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.PARRY_SUCCESS: {
        fov = baseFov - 3.5;
        this._playerRelativeToWorld(rightBase * 0.88, eyeYBase - 0.04, backBase + 0.08, eye);
        allowWindupTracking = true;
        break;
      }

      case CAMERA_STATES.PARRY_BREAK: {
        fov = this.isGiantRig ? 46.0 : 40.5;
        this._playerRelativeToWorld(rightBase * 0.78, eyeYBase, actionBack + 0.28, eye);
        break;
      }

      case CAMERA_STATES.COMBO_EXECUTION: {
        const hitStep = clamp(this.comboHitIndex, 1, 5);
        const tierUpper = String(this.finisherTier || "").toUpperCase();
        const isUltra = tierUpper === "ULTRA" || hitStep >= 5;
        const isMega = tierUpper === "MEGA" || hitStep === 4;
        fov = isUltra ? 35.0 : isMega ? 36.5 : lerp(44.0, 38.0, (hitStep - 1) / 4);
        const slashBias = clamp(this.slashVector[0] * 0.08, -0.10, 0.10);
        const orbitLat = (isUltra ? -0.24 : (hitStep % 2 === 0 ? 0.11 : -0.11)) + slashBias;
        const eyeDrop = isUltra ? -0.10 : isMega ? -0.04 : 0.04;
        const forwardPush = (isUltra ? 0.46 : isMega ? 0.38 : 0.08 * hitStep);
        this._playerRelativeToWorld(rightBase * 0.68 + orbitLat, eyeYBase + eyeDrop, actionBack + forwardPush, eye);
        if (isUltra) {
          roll = this.slashVector[0] >= 0 ? 4.8 : -4.8;
          look[1] += 0.10;
        } else if (isMega) {
          roll = this.slashVector[0] >= 0 ? 3.0 : -3.0;
        }
        break;
      }

      case CAMERA_STATES.STAB_OPPORTUNITY: {
        fov = 35.0;
        this._playerRelativeToWorld(rightBase * 0.50, eyeYBase, actionBack + 0.68, eye);
        Vec3.copy(look, this.focusSocketWorld);
        break;
      }

      case CAMERA_STATES.SWORD_CLASH_QTE: {
        fov = 36.5;
        this._playerRelativeToWorld(1.08, 1.22, -1.28, eye);
        Vec3.lerp(look, this.playerRoot, this.titanRoot, 0.48);
        look[1] += 1.22;
        break;
      }

      case CAMERA_STATES.SUPER_SEQUENCE: {
        if (this.stateTimer < 0.45) {
          const u1 = clamp(this.stateTimer / 0.45, 0, 1);
          fov = lerp(52.0, 55.5, u1);
          this._playerRelativeToWorld(rightBase + 0.12 * u1, eyeYBase - 0.12 * u1, actionBack - 0.48 * u1, eye);
          roll = -2.2 * u1;
        } else if (this.stateTimer < 1.55) {
          const u2 = clamp((this.stateTimer - 0.45) / 1.10, 0, 1);
          const s2 = u2 * u2 * (3.0 - 2.0 * u2);
          fov = lerp(55.5, 39.5, s2);
          const orbitRight = lerp(rightBase + 0.12, rightBase * 0.52, s2) + Math.sin(s2 * Math.PI) * 0.34;
          const orbitUp = lerp(eyeYBase - 0.12, eyeYBase + 0.06, s2);
          const orbitBack = lerp(actionBack - 0.48, actionBack + 0.28, s2);
          this._playerRelativeToWorld(orbitRight, orbitUp, orbitBack, eye);
          roll = lerp(-2.2, 3.5, s2);
        } else {
          const u3 = clamp((this.stateTimer - 1.55) / 0.70, 0, 1);
          fov = lerp(35.5, 39.5, u3);
          this._playerRelativeToWorld(rightBase * 0.58, eyeYBase - 0.04, actionBack + 0.42 - 0.12 * u3, eye);
          roll = lerp(4.5, 0.0, u3);
        }
        break;
      }

      case CAMERA_STATES.MAGIC_RUNE_CANVAS: {
        fov = 44.0;
        this._playerRelativeToWorld(rightBase * 0.65, eyeYBase + 0.06, actionBack + 0.15, eye);
        break;
      }

      case CAMERA_STATES.FINISHING_BONUS: {
        fov = 38.5;
        this._playerRelativeToWorld(rightBase * 0.58, eyeYBase - 0.02, actionBack + 0.35, eye);
        break;
      }

      case CAMERA_STATES.STORE_PORTRAIT: {
        // 932x430 Full-bleed 3D Inventory/Store portrait (`step_315_shot_2`):
        // Keeps tall helmet crests ~28px cleanly below the top OPTIONS pill with full headroom!
        fov = 38.0;
        eye[0] = this.playerRoot[0];
        eye[1] = this.playerRoot[1] + 1.24;
        eye[2] = this.playerRoot[2] + 2.68;
        Vec3.set(look, this.playerRoot[0] - 0.55, this.playerRoot[1] + 1.16, this.playerRoot[2]);
        break;
      }

      case CAMERA_STATES.CHARACTER_TURNTABLE: {
        // Orbiting 360° showcase turntable (Title Screen & standalone character orbit at 932x430)
        const isStore = this.storeRightBias !== null ? this.storeRightBias : Math.abs(this.playerRoot[2]) < 0.15;
        fov = isStore ? 38.0 : 40.0;
        const dist = isStore ? 2.68 : 2.62;
        const eyeY = isStore ? 1.24 : 1.22;
        const lookY = isStore ? 1.16 : 1.12;
        const rad = this.turntableYawDeg * DEG2RAD;

        const dirX = Math.sin(rad);
        const dirZ = Math.cos(rad);
        eye[0] = this.playerRoot[0] + dirX * dist;
        eye[1] = this.playerRoot[1] + eyeY;
        eye[2] = this.playerRoot[2] + dirZ * dist;

        const camRightX = dirZ;
        const camRightZ = -dirX;
        const leftShift = isStore ? -0.55 : 0.0;
        Vec3.set(
          look,
          this.playerRoot[0] + camRightX * leftShift,
          this.playerRoot[1] + lookY,
          this.playerRoot[2] + camRightZ * leftShift
        );
        break;
      }

      case CAMERA_STATES.CUTSCENE_SHOT: {
        fov = this.cutsceneFov;
        Vec3.copy(eye, this.cutsceneEye);
        Vec3.copy(look, this.cutsceneTarget);
        break;
      }

      default: {
        this._playerRelativeToWorld(rightBase, eyeYBase, backBase, eye);
        allowWindupTracking = true;
        break;
      }
    }

    if (allowWindupTracking && this.titanWindupHint?.active && this.titanWindupHint.weight > 0.001) {
      const hw = clamp(this.titanWindupHint.weight, 0.0, 1.0);
      const latBias = clamp(this.titanWindupHint.dirX, -1.0, 1.0) * 0.20 * hw;
      const overBias =
        clamp(
          Math.max(0.0, this.titanWindupHint.dirY) * 0.14 + (1.0 - Math.abs(this.titanWindupHint.dirY)) * 0.04,
          0.0,
          0.14
        ) * hw;
      look[0] += this.playerRight[0] * latBias;
      look[1] += overBias;
      look[2] += this.playerRight[2] * latBias;
      fov += 2.6 * hw;
    }

    return { eye, look, fov, roll };
  }

  update(rawDt) {
    const dt = Math.min(Math.max(rawDt, 0.0), 0.1);

    if (this.hitstopRemaining > 0) {
      this.hitstopRemaining = Math.max(0, this.hitstopRemaining - dt);
      return { worldTimeScale: 0.0, hitstopActive: true };
    }

    let timeScale = 1.0;
    if (this.state === CAMERA_STATES.MAGIC_RUNE_CANVAS) {
      timeScale = 0.12;
    } else if (this.state === CAMERA_STATES.FINISHING_BONUS) {
      timeScale = 0.35;
    } else if (this.state === CAMERA_STATES.SUPER_SEQUENCE && this.stateTimer >= 0.45 && this.stateTimer < 2.25) {
      timeScale = 0.40;
    } else if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - dt);
      timeScale = this.slowMoScale;
    }

    this.stateTimer += dt;
    if (this.isWalkingRail) this.walkTime += dt;
    this.shakeTime += dt;
    this.trauma = Math.max(0, this.trauma - dt * 2.8);
    if (this.state === CAMERA_STATES.BLOCK_IMPACT && this.stateTimer >= 0.28) {
      this.rollSpring.target = 0.0;
    }

    const desired = this._computeStateDesired();
    this.posSpring.setTarget(desired.eye[0], desired.eye[1], desired.eye[2]);
    this.lookSpring.setTarget(desired.look[0], desired.look[1], desired.look[2]);
    this.fovSpring.target = desired.fov;
    this.rollSpring.target = desired.roll;

    const p = this.posSpring.step(dt);
    const l = this.lookSpring.step(dt);
    const fovDeg = this.fovSpring.step(dt);
    const rollDeg = this.rollSpring.step(dt);

    Vec3.copy(this.eye, p);
    Vec3.copy(this.target, l);

    if (this.trauma > 0.001) {
      const amp = this.trauma * this.trauma * 0.085;
      this.eye[0] += Math.sin(this.shakeTime * 57.0) * amp;
      this.eye[1] += Math.cos(this.shakeTime * 71.0) * amp;
    }
    if (this.state === CAMERA_STATES.SWORD_CLASH_QTE) {
      const amp = 0.008 * (0.6 + this.clashIntensity);
      this.eye[0] += Math.sin(this.shakeTime * Math.PI * 2 * 28.0) * amp;
      this.eye[1] += Math.cos(this.shakeTime * Math.PI * 2 * 31.0) * amp;
    }

    const rollRad = rollDeg * DEG2RAD;
    Vec3.set(this.up, Math.sin(rollRad), Math.cos(rollRad), 0);

    this._rebuildMatrices(fovDeg);
    return { worldTimeScale: timeScale, hitstopActive: false };
  }

  _rebuildMatrices(fovDeg = this.fovSpring.value) {
    Mat4.lookAt(this.viewMatrix, this.eye, this.target, this.up);
    Vec3.set(this.camRight, this.viewMatrix[0], this.viewMatrix[4], this.viewMatrix[8]);
    Vec3.set(this.camUp, this.viewMatrix[1], this.viewMatrix[5], this.viewMatrix[9]);

    Mat4.perspective(this.projMatrix, clamp(fovDeg, 22, 85) * DEG2RAD, this.aspect, this.near, this.far);
    Mat4.multiply(this.viewProjMatrix, this.projMatrix, this.viewMatrix);
    Mat4.invert(this.invViewProjMatrix, this.viewProjMatrix);

    const viewNoTrans = Mat4.copy(Mat4.create(), this.viewMatrix);
    viewNoTrans[12] = 0; viewNoTrans[13] = 0; viewNoTrans[14] = 0;
    Mat4.multiply(this.viewProjNoTransMatrix, this.projMatrix, viewNoTrans);
  }

  projectToViewport(worldPos, viewportW, viewportH) {
    return projectWorldToScreen(worldPos, this.viewProjMatrix, viewportW, viewportH);
  }

  pickRay(screenX, screenY, viewportW, viewportH) {
    return screenPointToWorldRay(screenX, screenY, viewportW, viewportH, this.invViewProjMatrix);
  }
}
