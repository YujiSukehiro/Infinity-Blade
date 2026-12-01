import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEG2RAD,
  Mat4,
  Quat,
  SpringDamper1D,
  SpringDamperVec3,
  Vec3,
  closestPointSegmentAABB,
  intersectRayAABB,
  intersectRaySphere,
  projectWorldToScreen,
  screenPointToWorldRay,
} from "../public/js/engine/math.js";
import {
  BONE_INDEX,
  GLTFInstance,
  STAB_SOCKET_BONES,
  closestPointSegmentAABB as gltfClosestPointSegmentAABB,
  intersectRayAABB as gltfIntersectRayAABB,
  parseGLB,
} from "../public/js/engine/gltf_loader.js";
import {
  MAX_SKIN_JOINTS,
  PBR_SKINNED_FS,
  PBR_SKINNED_VS,
  ZONE_PALETTES,
  paletteForNodeId,
} from "../public/js/engine/pbr_shaders.js";
import {
  SlashTrailAndParticleSystem,
  TRAIL_PALETTES,
  resolveTrailPaletteKey,
} from "../public/js/engine/vfx_trails.js";
import {
  CAMERA_STATES,
  CameraChoreographer,
} from "../public/js/engine/camera_rails.js";
import {
  THREE,
  SkeletonUtils,
  ZONE_SKY_PANORAMAS,
  buildCoinGemTexture,
  buildRadialGlowTexture,
  buildShockwaveRingTexture,
  buildStreakLanceTexture,
  buildThreeAssetFromGLBBuffer,
  evaluateLightningDoubleFlicker,
  parsedClipToThreeAnimationClip,
  resolveThreeMountObject,
  upgradeToPhysicalMaterial,
} from "../public/js/engine/renderer_pbr.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE = path.resolve(__dirname, "..");

/**
 * Helper: Builds a valid binary `.glb` v2.0 ArrayBuffer with 24 canonical joints,
 * inverseBindMatrices, skinned triangle mesh, and a keyframed `Slash_L2R` animation.
 */
function createSynthetic24BoneGLB() {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let byteOffset = 0;

  const appendBuffer = (typedArr, compType, accType, count, target = undefined) => {
    const raw = new Uint8Array(typedArr.buffer, typedArr.byteOffset, typedArr.byteLength);
    const pad = (4 - (raw.byteLength % 4)) % 4;
    const padded = new Uint8Array(raw.byteLength + pad);
    padded.set(raw);
    chunks.push(padded);

    const bvIdx = bufferViews.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    byteOffset += padded.byteLength;

    const accIdx = accessors.length;
    accessors.push({ bufferView: bvIdx, byteOffset: 0, componentType: compType, count, type: accType });
    return accIdx;
  };

  // 3 vertices forming a triangle weighted to WeaponMount.R (bone 15) & Chest (bone 3)
  const pos = new Float32Array([0, 0, 0, 0.2, 1.0, 0, -0.2, 1.0, 0]);
  const nrm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const uv = new Float32Array([0, 0, 1, 1, 0, 1]);
  const joints = new Uint8Array([
    15, 0, 0, 0,
    15, 3, 0, 0,
    3, 0, 0, 0,
  ]);
  const weights = new Float32Array([
    1, 0, 0, 0,
    0.5, 0.5, 0, 0,
    1, 0, 0, 0,
  ]);
  const idx = new Uint16Array([0, 1, 2]);

  const ibms = new Float32Array(24 * 16);
  for (let b = 0; b < 24; b++) {
    ibms[b * 16] = 1;
    ibms[b * 16 + 5] = 1;
    ibms[b * 16 + 10] = 1;
    ibms[b * 16 + 15] = 1;
  }

  const animTimes = new Float32Array([0.0, 0.5]);
  const q0 = Quat.create(0, 0, 0, 1);
  const q1 = Quat.setAxisAngle(Quat.create(), [0, 0, 1], Math.PI * 0.5);
  const animRots = new Float32Array([...q0, ...q1]);

  const accPos = appendBuffer(pos, 5126, "VEC3", 3, 34962);
  const accNrm = appendBuffer(nrm, 5126, "VEC3", 3, 34962);
  const accUv = appendBuffer(uv, 5126, "VEC2", 3, 34962);
  const accJnt = appendBuffer(joints, 5121, "VEC4", 3, 34962);
  const accWgt = appendBuffer(weights, 5126, "VEC4", 3, 34962);
  const accIdx = appendBuffer(idx, 5123, "SCALAR", 3, 34963);
  const accIbm = appendBuffer(ibms, 5126, "MAT4", 24);
  const accTime = appendBuffer(animTimes, 5126, "SCALAR", 2);
  const accRot = appendBuffer(animRots, 5126, "VEC4", 2);

  const boneNames = [
    "Root", "Hips", "Spine", "Chest", "Neck", "Head",
    "Clavicle.L", "UpperArm.L", "ForeArm.L", "Hand.L", "ShieldMount.L",
    "Clavicle.R", "UpperArm.R", "ForeArm.R", "Hand.R", "WeaponMount.R",
    "Thigh.L", "Shin.L", "Foot.L", "Toe.L",
    "Thigh.R", "Shin.R", "Foot.R", "Toe.R",
  ];

  // Simple chain 0 -> 1 -> ... -> 23 plus node 24 holding the skinned mesh
  const nodes = boneNames.map((name, i) => ({
    name,
    children: i < 23 ? [i + 1] : [],
    translation: [0, i === 0 ? 0 : 0.08, 0],
    rotation: [0, 0, 0, 1],
    scale: [1, 1, 1],
  }));
  nodes.push({ name: "KnightMesh", mesh: 0, skin: 0 });

  const gltfJson = {
    asset: { version: "2.0", generator: "test_engine" },
    scene: 0,
    scenes: [{ nodes: [0, 24] }],
    nodes,
    skins: [{
      name: "RIG_A_KNIGHT",
      joints: Array.from({ length: 24 }, (_, i) => i),
      inverseBindMatrices: accIbm,
    }],
    meshes: [{
      name: "ArmorBody",
      primitives: [{
        attributes: {
          POSITION: accPos,
          NORMAL: accNrm,
          TEXCOORD_0: accUv,
          JOINTS_0: accJnt,
          WEIGHTS_0: accWgt,
        },
        indices: accIdx,
        material: 0,
      }],
    }],
    materials: [{
      name: "SteelPlate",
      pbrMetallicRoughness: { baseColorFactor: [0.85, 0.88, 0.92, 1.0], metallicFactor: 0.95, roughnessFactor: 0.22 },
      emissiveFactor: [0.0, 0.85, 1.0],
    }],
    animations: [{
      name: "Slash_L2R",
      samplers: [{ input: accTime, output: accRot, interpolation: "LINEAR" }],
      channels: [{ sampler: 0, target: { node: 15, path: "rotation" } }],
    }],
    buffers: [{ byteLength: byteOffset }],
    bufferViews,
    accessors,
  };

  let jsonBytes = new TextEncoder().encode(JSON.stringify(gltfJson));
  const jsonPad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jsonPad > 0) {
    const paddedJson = new Uint8Array(jsonBytes.byteLength + jsonPad);
    paddedJson.set(jsonBytes);
    paddedJson.fill(0x20, jsonBytes.byteLength);
    jsonBytes = paddedJson;
  }

  const totalLength = 12 + 8 + jsonBytes.byteLength + 8 + byteOffset;
  const glb = new ArrayBuffer(totalLength);
  const dv = new DataView(glb);
  const u8 = new Uint8Array(glb);

  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, totalLength, true);

  dv.setUint32(12, jsonBytes.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  u8.set(jsonBytes, 20);

  const binHeaderOff = 20 + jsonBytes.byteLength;
  dv.setUint32(binHeaderOff, byteOffset, true);
  dv.setUint32(binHeaderOff + 4, 0x004e4942, true); // 'BIN\0'

  let writePtr = binHeaderOff + 8;
  for (const ch of chunks) {
    u8.set(ch, writePtr);
    writePtr += ch.byteLength;
  }
  return glb;
}

test("math.js: Mat4 invert, projection, unprojection & ray-sphere picking round-trip", () => {
  const eye = Vec3.create(-0.58, 1.42, -1.95);
  const center = Vec3.create(0, 1.40, 2.35);
  const view = Mat4.lookAt(Mat4.create(), eye, center, [0, 1, 0]);
  const proj = Mat4.perspective(Mat4.create(), 44 * DEG2RAD, 16 / 9, 0.1, 200.0);
  const vp = Mat4.multiply(Mat4.create(), proj, view);
  const invVp = Mat4.invert(Mat4.create(), vp);

  // Verify M * M^-1 == Identity
  const ident = Mat4.multiply(Mat4.create(), vp, invVp);
  assert.ok(Math.abs(ident[0] - 1) < 1e-4);
  assert.ok(Math.abs(ident[5] - 1) < 1e-4);
  assert.ok(Math.abs(ident[10] - 1) < 1e-4);
  assert.ok(Math.abs(ident[15] - 1) < 1e-4);

  // Project Titan sternum weak-point socket & pick back with ray-sphere
  const screen = projectWorldToScreen(center, vp, 960, 540);
  assert.equal(screen.visible, true);
  assert.ok(screen.x > 300 && screen.x < 750);
  assert.ok(screen.y > 150 && screen.y < 390);

  const ray = screenPointToWorldRay(screen.x, screen.y, 960, 540, invVp);
  const hitT = intersectRaySphere(ray.origin, ray.dir, center, 0.25);
  assert.ok(hitT > 0, "Screen ray must intersect projected weak-point sphere");
});

test("math.js: SpringDamper1D & Quat.slerp stability", () => {
  const s = new SpringDamper1D(44.0, 0.78, 14.0);
  s.target = 34.0;
  for (let i = 0; i < 60; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.value - 34.0) < 0.05, `Expected convergence to 34.0, got ${s.value}`);

  const sv = new SpringDamperVec3([0, 0, 0], 0.78, 14.0);
  sv.setTarget(1, 2, -3);
  for (let i = 0; i < 60; i++) sv.step(1 / 60);
  assert.ok(Vec3.distance(sv.out, [1, 2, -3]) < 0.05);

  const qA = Quat.create(0, 0, 0, 1);
  const qB = Quat.setAxisAngle(Quat.create(), [0, 1, 0], Math.PI * 0.5);
  // Negate qB to test shortest-arc antipodal handling
  const qBNeg = Quat.create(-qB[0], -qB[1], -qB[2], -qB[3]);
  const qMid = Quat.slerp(Quat.create(), qA, qBNeg, 0.5);
  const vRot = Vec3.transformQuat(Vec3.create(), [0, 0, 1], qMid);
  assert.ok(Math.abs(vRot[0] - Math.SQRT1_2) < 1e-3);
  assert.ok(Math.abs(vRot[2] - Math.SQRT1_2) < 1e-3);
});

test("gltf_loader.js: 24-bone binary GLB parse, animation slerp & Weapon/Shield/Helm socket attachment", () => {
  const glbBuf = createSynthetic24BoneGLB();
  const parsed = parseGLB(glbBuf);

  assert.equal(parsed.nodes.length, 25);
  assert.equal(parsed.skins.length, 1);
  assert.equal(parsed.skins[0].joints.length, 24);
  assert.equal(parsed.animations.length, 1);
  assert.equal(parsed.animations[0].name, "Slash_L2R");

  const knight = new GLTFInstance(parsed);
  knight.setTransform([1.0, 0.0, -0.5]);
  knight.updateMatrices();

  // Verify Stab weak-point sockets map to distinct world coordinates
  const headPos = knight.getSocketWorldPosition("head");
  const stomachPos = knight.getSocketWorldPosition("stomach");
  assert.ok(headPos[1] > stomachPos[1], "Head socket must be higher than stomach socket");
  assert.equal(BONE_INDEX.HEAD, 5);
  assert.equal(BONE_INDEX.SHIELD_MOUNT_L, 10);
  assert.equal(BONE_INDEX.WEAPON_MOUNT_R, 15);
  assert.deepEqual(STAB_SOCKET_BONES, {
    head: 5,
    chest: 3,
    left_shoulder: 6,
    right_rib: 12,
    stomach: 2,
    left_knee: 17,
  });

  // Attach modular weapon, shield, and helmet instances
  const sword = new GLTFInstance(parsed);
  const shield = new GLTFInstance(parsed);
  const helm = new GLTFInstance(parsed);
  knight.attachEquipment("weapon", sword);
  knight.attachEquipment("shield", shield);
  knight.attachEquipment("helmet", helm);

  const [base0, tip0] = knight.getWeaponBladeSegmentWorld(1.2);
  assert.ok(Math.abs(tip0[0] - base0[0]) < 1e-4, "Rest blade points straight up +Y");

  // Play Slash_L2R to t = 0.5s (rotates WeaponMount.R 90 deg around Z -> blade points along -X!)
  assert.equal(knight.playAnimation("Slash_L2R", { loop: false, speed: 1.0 }), true);
  knight.update(0.5);

  const [base1, tip1] = knight.getWeaponBladeSegmentWorld(1.2);
  assert.ok(Math.abs((tip1[0] - base1[0]) - (-1.2)) < 1e-3, `Expected rotated blade dx=-1.2, got ${tip1[0] - base1[0]}`);
  // Attached sword modelMatrix must have rotated in lockstep with WeaponMount.R
  assert.ok(Math.abs(sword.modelMatrix[4] - (-1.0)) < 1e-3);
});

test("pbr_shaders.js: Canonical IB1 Zone palettes & WebGL2 #version 300 es 128-joint shader contracts", () => {
  assert.equal(MAX_SKIN_JOINTS, 128);
  assert.ok(PBR_SKINNED_VS.startsWith("#version 300 es"));
  assert.ok(PBR_SKINNED_FS.startsWith("#version 300 es"));
  assert.ok(PBR_SKINNED_VS.includes("u_jointMatrices[128]"));
  assert.ok(PBR_SKINNED_FS.includes("sampler2DShadow u_shadowMap"));
  assert.ok(PBR_SKINNED_FS.includes("u_rimExponent"));

  assert.equal(paletteForNodeId("NODE_01").id, "ZONE_A");
  assert.equal(paletteForNodeId("NODE_07").id, "ZONE_B");
  assert.equal(paletteForNodeId("NODE_08").id, "ZONE_A"); // Upper Balcony 2 exterior
  assert.equal(paletteForNodeId("NODE_09").id, "ZONE_B");
  assert.equal(paletteForNodeId("NODE_11").id, "ZONE_C");
  assert.equal(paletteForNodeId("NODE_14B").id, "ZONE_B"); // Dungeon Stairs Up -> Great Hall
  assert.equal(paletteForNodeId("NODE_15").id, "ZONE_D_DUNGEON");
  assert.equal(paletteForNodeId("NODE_18").id, "ZONE_D_REBIRTH");
  for (const pal of Object.values(ZONE_PALETTES)) {
    assert.ok(pal.bloomThreshold >= 1.40, `Expected HDR-only bloomThreshold >= 1.40 on ${pal.id}`);
    assert.ok(pal.bloomIntensity <= 0.22, `Expected subtle bloomIntensity <= 0.22 on ${pal.id}`);
  }
});

test("vfx_trails.js: 120Hz Catmull-Rom sword trails (#FF5A1F default vs #00D8FF Infinity Blade) & particle physics", () => {
  // Verify canonical V2 white-hot core + IB1 physical red-orange (#FF5A1F) vs Infinity Blade cyan (#00D8FF) edges
  assert.ok(TRAIL_PALETTES.physical.core[0] > 0.95 && TRAIL_PALETTES.physical.core[2] > 0.85);
  assert.ok(TRAIL_PALETTES.physical.edge[0] > 0.95 && TRAIL_PALETTES.physical.edge[2] < 0.2);
  assert.ok(TRAIL_PALETTES.infinity.edge[0] < 0.05 && TRAIL_PALETTES.infinity.edge[2] > 0.95);
  assert.equal(resolveTrailPaletteKey("rainbow_hearts"), "rainbow");
  assert.equal(resolveTrailPaletteKey("infinity_blue"), "infinity");
  assert.equal(resolveTrailPaletteKey("Fire"), "fire");
  assert.equal(resolveTrailPaletteKey("Drain"), "drain");

  const vfx = new SlashTrailAndParticleSystem(null);
  vfx.pushBladeSample("siris", [0, 1.0, 0], [0, 2.2, 0], 0.00, "infinity");
  vfx.pushBladeSample("siris", [0.4, 1.0, 0], [0.9, 2.0, 0], 0.04, "infinity");
  vfx.pushBladeSample("siris", [0.8, 0.9, 0], [1.7, 1.4, 0], 0.08, "infinity");

  const subdiv = vfx.buildSubdividedRibbonPoints(vfx.trails.get("siris").samples, 18);
  assert.equal(subdiv.length, 19);
  assert.equal(subdiv[0].age, 1.0);
  assert.equal(subdiv[18].age, 0.0);

  vfx.spawnParrySparks([0, 1.4, 1.0], [0, 0.5, 1], 36);
  vfx.spawnBloodAndArmorHit([0, 1.4, 1.8], [1, 0, 0], 1.5);
  assert.ok(vfx.particles.length > 60);

  // Advance past 0.145s trail lifetime & particle decay
  vfx.update(0.25, 0.30);
  assert.equal(vfx.trails.has("siris"), false, "Expired slash ribbon samples must auto-prune");
});

test("camera_rails.js: Cycle 39 932x430 tight over-the-right-shoulder standoff (53.5°/56° FOV), StorePortrait, TitanPvP, Parry hitstop & Magic 0.12x slow-mo", () => {
  const cam = new CameraChoreographer(932 / 430);
  cam.setCombatAnchors([0, 0, 1.16], [0, 0, -1.16], { rigClass: "RIG_A_KNIGHT", titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  assert.ok(Math.abs(cam.fovSpring.value - 53.5) < 1e-3);

  // Siris torso sits at far left edge (nx <= 0.14), pelvis/legs below frustum (ny > 1.0), Titan commands center stage [0.48..0.55]!
  const sirisScreen = cam.projectToViewport([0, 1.15, 1.16], 932, 430);
  const sirisPelvis = cam.projectToViewport([0, 0.96, 1.16], 932, 430);
  const titanScreen = cam.projectToViewport([0, 1.18, -1.16], 932, 430);
  const sirisNx = sirisScreen.x / 932;
  const titanNx = titanScreen.x / 932;
  assert.ok(sirisNx <= 0.14, `Expected Siris over-the-shoulder edge <= 0.14, got ${sirisNx}`);
  assert.ok(sirisPelvis.y / 430 > 1.0 && sirisPelvis.visible === false, "Siris hips/pelvis must stay below/outside the frustum");
  assert.ok(titanNx >= 0.48 && titanNx <= 0.56, `Expected Titan commanding center stage [0.48..0.56], got ${titanNx}`);

  // Giant rig auto-widens NeutralStandoff FOV to 56° and drops to low-angle upward tilt (eye.y=0.94 -> target.y=1.88)
  cam.setCombatAnchors([0, 0, 2.3], [0, 0, -2.9], { rigClass: "RIG_D_GIANT", titanScale: 2.05 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  assert.ok(Math.abs(cam.fovSpring.value - 56.0) < 1e-3);
  assert.ok(cam.eye[1] < 1.0 && cam.target[1] > 1.85, "Giant/Mech camera must tilt upward from low eye height");

  // Full-bleed StorePortrait anchors Siris in the upper-right 58% (nx ~ 0.68)
  cam.setCombatAnchors([0, 8.0, 0], [0, 8.0, 2.5]);
  cam.setState(CAMERA_STATES.STORE_PORTRAIT, { snap: true });
  const storeProj = cam.projectToViewport([0, 9.4, 0], 932, 430);
  const storeNx = storeProj.x / 932;
  const storeNy = storeProj.y / 430;
  assert.ok(storeNx > 0.60 && storeNx < 0.78, `Expected Store Siris on right 58%, got ${storeNx}`);
  assert.ok(storeNy > 0.05 && storeNy < 0.55, `Expected Store Siris torso/head in upper half, got ${storeNy}`);

  // Parry! triggers 50ms hitstop (worldTimeScale === 0), Parry Break!! triggers 90ms hitstop
  cam.setState(CAMERA_STATES.PARRY_BREAK);
  const step1 = cam.update(0.03);
  assert.equal(step1.hitstopActive, true);
  assert.equal(step1.worldTimeScale, 0.0);
  const step2 = cam.update(0.07);
  assert.equal(step2.hitstopActive, true);
  const step3 = cam.update(0.02);
  assert.equal(step3.hitstopActive, false);

  // MagicRuneCanvas runs world at 0.12x
  cam.setState(CAMERA_STATES.MAGIC_RUNE_CANVAS);
  assert.equal(cam.update(0.016).worldTimeScale, 0.12);

  // Exploration spline + ±35°/±20° free-look clamp
  cam.setExplorationSpline([[0, 1.7, -4], [0, 1.7, 0]], [[0, 1.5, 4], [0, 1.5, 8]]);
  cam.panExploration(90.0, -50.0);
  assert.equal(cam.panYawDeg, 35.0);
  assert.equal(cam.panPitchDeg, -20.0);
});

test("Three.js 0.187.0 integration: GLTFLoader, MeshPhysicalMaterial upgrades & AnimationMixer crossFadeTo", async () => {
  assert.equal(THREE.REVISION, "187");

  // Parse synthetic 24-bone GLB directly through Three.js GLTFLoader + upgradeToPhysicalMaterial
  const glbBuf = createSynthetic24BoneGLB();
  const threeAsset = await buildThreeAssetFromGLBBuffer(glbBuf, "", "assets/models/equipment/wpn_43.glb");
  assert.ok(threeAsset.scene.isObject3D);
  assert.equal(threeAsset.animations.length, 1);

  let foundPhysical = null;
  threeAsset.scene.traverse((obj) => {
    if (obj.isMesh && obj.material?.isMeshPhysicalMaterial) {
      foundPhysical = obj.material;
    }
  });
  assert.ok(foundPhysical, "Mesh material must be upgraded to THREE.MeshPhysicalMaterial");
  assert.ok(
    foundPhysical.clearcoat > 0.10 && foundPhysical.clearcoat <= 0.18,
    `Weapon blade must keep subtle clearcoat <= 0.18, got ${foundPhysical.clearcoat}`
  );
  assert.ok(foundPhysical.anisotropy > 0.3, "Metallic blade must activate anisotropy");

  const leatherMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "aged_leather", metalness: 0.06, roughness: 0.7 }),
    "leather_strap"
  );
  assert.ok(leatherMat.sheen > 0.4, "Low-metalness leather must activate cloth/leather sheen");

  // Verify SkeletonUtils.clone + THREE.AnimationMixer action playback
  const cloned = SkeletonUtils.clone(threeAsset.scene);
  const mixer = new THREE.AnimationMixer(cloned);
  const action = mixer.clipAction(threeAsset.animations[0]);
  action.play();
  mixer.update(0.25);
  assert.ok(action.isRunning());
});

test("V3 128-joint humanoid_ue5 dynamic sockets & bind-delta Kimodo shared-clip retargeting", () => {
  const sentinelPath = path.join(WORKSPACE, "build/forge_raw/characters/sentinel_prime/sentinel_prime.glb");
  const sharedClipPath = path.join(WORKSPACE, "build/forge_raw/shared_clips/attack_swing.glb");
  if (!fs.existsSync(sentinelPath) || !fs.existsSync(sharedClipPath)) return;

  const sentParsed = parseGLB(fs.readFileSync(sentinelPath));
  const clipParsed = parseGLB(fs.readFileSync(sharedClipPath));
  assert.ok(sentParsed.skins[0].joints.length >= 52 && sentParsed.skins[0].joints.length <= MAX_SKIN_JOINTS);

  const inst = new GLTFInstance(sentParsed);
  inst.bindSharedAnimations(clipParsed);

  // Dynamic humanoid_ue5 socket resolution across all 6 Stab sockets + weapon/shield/helm/chest
  const headPos = inst.getSocketWorldPosition("head");
  const chestPos = inst.getSocketWorldPosition("chest");
  const stomachPos = inst.getSocketWorldPosition("stomach");
  const kneePos = inst.getSocketWorldPosition("left_knee");
  assert.ok(headPos[1] > chestPos[1] && chestPos[1] > stomachPos[1] && stomachPos[1] > kneePos[1]);
  assert.ok(inst.resolveBoneNode("weapon") >= 0);
  assert.ok(inst.resolveBoneNode("shield") >= 0);
  assert.ok(inst.resolveBoneNode("Chest", 3) >= 0);

  // Bind-delta retargeting of `Slash_L2R` -> `attack_swing` onto sentinel_prime (`min_local_qdot = 0.0010`)
  assert.equal(inst.playAnimation("Slash_L2R", { loop: false, crossFade: 0 }), true);
  inst.update(0.25);
  for (let i = 0; i < inst.jointMatrices.length; i++) {
    assert.ok(Number.isFinite(inst.jointMatrices[i]), `Non-finite jointMatrix[${i}]`);
  }
  const threeClip = parsedClipToThreeAnimationClip(inst.activeAnim);
  assert.ok(threeClip && threeClip.tracks.length >= 50, "Retargeted clip must convert cleanly to THREE.AnimationClip");
});

test("V2 AI + Scan Texture pipeline verification: all 22 PBR sets & 3 Equirectangular Sky Panoramas (73 .webp) exist", () => {
  const manifestPath = path.join(WORKSPACE, "public", "assets", "textures", "textures_manifest.json");
  assert.equal(fs.existsSync(manifestPath), true, "textures_manifest.json must exist");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  const keys = Object.keys(manifest);
  assert.equal(keys.length, 22);
  for (const reqKey of [
    "env_bricks",
    "env_courtyard_stone",
    "mat_forged_steel",
    "mat_ornate_armor_trim",
    "mat_deathless_gold_platinum",
    "mat_royal_gold_filigree",
    "mat_aegis_infinity",
    "mat_iron_bull_gate",
  ]) {
    assert.ok(manifest[reqKey], `Missing required V2 texture set ${reqKey}`);
  }

  for (const key of keys) {
    const entry = manifest[key];
    for (const mapField of ["albedo", "normal", "orm"]) {
      const fullPath = path.join(WORKSPACE, "public", entry[mapField]);
      assert.equal(fs.existsSync(fullPath), true, `Missing ${fullPath}`);
      assert.ok(fs.statSync(fullPath).size > 200, `Empty texture ${fullPath}`);
    }
    if (entry.emissive) {
      const emPath = path.join(WORKSPACE, "public", entry.emissive);
      assert.equal(fs.existsSync(emPath), true, `Missing emissive ${emPath}`);
    }
  }

  // Verify 3 seamless 2048x1024 equirectangular zone panoramas
  const skyMetaPath = path.join(WORKSPACE, "public", "assets", "textures", "sky_panoramas.json");
  assert.equal(fs.existsSync(skyMetaPath), true, "sky_panoramas.json must exist");
  for (const panoRel of new Set(Object.values(ZONE_SKY_PANORAMAS))) {
    const fullPano = path.join(WORKSPACE, "public", panoRel);
    assert.equal(fs.existsSync(fullPano), true, `Missing skybox panorama ${fullPano}`);
    assert.ok(fs.statSync(fullPano).size > 15_000, `Skybox panorama unexpectedly small: ${fullPano}`);
  }
});

test("V4 Three.js Socket Mount Resolution (dot-stripped & dot-free), One-Shot Auto-Idle & 3D World Hurtbox/AABB", async () => {
  assert.equal(intersectRayAABB, gltfIntersectRayAABB);
  assert.equal(closestPointSegmentAABB, gltfClosestPointSegmentAABB);

  const sirisPath = path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_01.glb");
  const wpnPath = path.join(WORKSPACE, "public/assets/models/equipment/wpn_01.glb");
  const shdPath = path.join(WORKSPACE, "public/assets/models/equipment/shd_01.glb");
  const sharedPath = path.join(WORKSPACE, "public/assets/models/characters/forge_shared_clips.glb");

  const sirisBuf = fs.readFileSync(sirisPath);
  const wpnBuf = fs.readFileSync(wpnPath);
  const shdBuf = fs.readFileSync(shdPath);

  const sirisParsed = parseGLB(sirisBuf);
  const wpnParsed = parseGLB(wpnBuf);
  const shdParsed = parseGLB(shdBuf);

  const sirisInst = new GLTFInstance(sirisParsed);
  if (fs.existsSync(sharedPath)) {
    sirisInst.bindSharedAnimations(parseGLB(fs.readFileSync(sharedPath)));
  }
  const wpnInst = new GLTFInstance(wpnParsed);
  const shdInst = new GLTFInstance(shdParsed);
  const offInst = new GLTFInstance(wpnParsed);

  sirisInst.setTransform([0, 0, 1.15]);
  sirisInst.attachEquipment("weapon", wpnInst);
  sirisInst.attachEquipment("shield", shdInst);
  sirisInst.attachEquipment("offhand", offInst);
  sirisInst.updateMatrices();

  // Load real siris_arm_01.glb through Three.js GLTFLoader + SkeletonUtils.clone (which strips '.' from node names!)
  const sirisThreeAsset = await buildThreeAssetFromGLBBuffer(sirisBuf, "", "assets/models/equipment/siris_arm_01.glb");
  const clonedRoot = SkeletonUtils.clone(sirisThreeAsset.scene);
  const boneByName = new Map();
  clonedRoot.traverse((o) => {
    if (o.name) {
      boneByName.set(o.name, o);
      const stripped = o.name.replace(/\./g, "");
      if (stripped && !boneByName.has(stripped)) {
        boneByName.set(stripped, o);
      }
    }
  });

  const wpnTargetName = sirisParsed.nodes[sirisInst.attachments.get("weapon")?.nodeIdx]?.name;
  const shdTargetName = sirisParsed.nodes[sirisInst.attachments.get("shield")?.nodeIdx]?.name;
  const offTargetName = sirisParsed.nodes[sirisInst.attachments.get("offhand")?.nodeIdx]?.name;

  const threeWpnMount = resolveThreeMountObject(boneByName, "weapon", wpnTargetName);
  const threeShdMount = resolveThreeMountObject(boneByName, "shield", shdTargetName);
  const threeOffMount = resolveThreeMountObject(boneByName, "offhand", offTargetName);

  assert.ok(threeWpnMount, "Three.js weapon mount object must resolve");
  assert.ok(threeShdMount, "Three.js shield mount object must resolve");
  assert.ok(threeOffMount, "Three.js offhand mount object must resolve");
  assert.ok(
    threeWpnMount.name.includes("WeaponMount"),
    `Expected WeaponMountR/WeaponMount.R in Three.js, never raw hand_r (got '${threeWpnMount.name}')`
  );
  assert.ok(
    threeShdMount.name.includes("ShieldMount"),
    `Expected ShieldMountL/ShieldMount.L in Three.js, never raw lowerarm_l (got '${threeShdMount.name}')`
  );

  // Verify One-Shot Completion + Auto-Crossfade to desiredIdleClip (and Death_Collapse exclusion)
  sirisInst.desiredIdleClip = "Block_Idle";
  const resolvedBlockIdle = sirisInst._resolveAnimationClip("Block_Idle");
  assert.ok(resolvedBlockIdle, "Character must resolve Block_Idle or fallback idle clip");

  assert.equal(sirisInst.playAnimation("Slash_L2R", { loop: false, speed: 1.0, crossFade: 0 }), true);
  sirisInst.update(0.08);
  assert.equal(sirisInst.isPlayingOneShot(), true, "isPlayingOneShot() must be true during active non-looping slash");

  // Advance to end of clip, then tick once to trigger smooth auto-return to desiredIdleClip
  sirisInst.update(2.5);
  sirisInst.update(0.016);
  assert.equal(sirisInst.activeAnim.name, resolvedBlockIdle.name, "Completed one-shot must auto-return to desiredIdleClip");
  assert.equal(sirisInst.animLoop, true);

  const resolvedDeath = sirisInst._resolveAnimationClip("Death_Collapse");
  if (resolvedDeath && sirisInst.playAnimation("Death_Collapse", { loop: false, speed: 1.0, crossFade: 0 })) {
    sirisInst.update(0.10);
    assert.equal(sirisInst.isPlayingOneShot(), false, "Death_Collapse must not flag isPlayingOneShot() guard");
    sirisInst.update(5.0);
    sirisInst.update(0.016);
    assert.equal(sirisInst.activeAnim.name, resolvedDeath.name, "Death_Collapse must hold final collapsed pose");
  }

  // Verify live 3D Hurtbox AABB, static mesh AABB, intersectRayAABB & closestPointSegmentAABB
  sirisInst.playAnimation("Idle_Combat", { loop: true, crossFade: 0 });
  sirisInst.update(0.05);
  const hurtbox = sirisInst.computeWorldHurtboxBounds();
  assert.ok(hurtbox.max[1] - hurtbox.min[1] > 1.35, `Expected full humanoid hurtbox height > 1.35m, got ${hurtbox.max[1] - hurtbox.min[1]}`);
  assert.ok(Math.abs(hurtbox.center[2] - 1.15) < 0.45, `Expected hurtbox Z near 1.15, got ${hurtbox.center[2]}`);
  assert.ok(hurtbox.radius > 0.70);

  const wpnBox = wpnInst.computeWorldMeshAABB(0.08);
  assert.ok(wpnBox.max[1] > wpnBox.min[1], "Weapon world mesh AABB must have positive extent");

  // Ray cast straight at Siris chest hurtbox from Z = 4.0 -> -Z
  const tHit = intersectRayAABB([hurtbox.center[0], hurtbox.center[1], 4.0], [0, 0, -1], hurtbox.min, hurtbox.max, 0.02);
  assert.ok(tHit > 1.5 && tHit < 3.5, `Expected ray-AABB hit at ~2.5m, got ${tHit}`);
  const tMiss = intersectRayAABB([hurtbox.center[0] + 3.0, hurtbox.center[1], 4.0], [0, 0, -1], hurtbox.min, hurtbox.max, 0.0);
  assert.equal(tMiss, -1, "Offset ray must miss hurtbox AABB");

  // Sword blade segment sweeping right through Siris chest hurtbox -> clamped contact point === hurtbox.center
  const hitPt = closestPointSegmentAABB(
    [hurtbox.center[0] - 0.6, hurtbox.center[1], hurtbox.center[2]],
    [hurtbox.center[0] + 0.6, hurtbox.center[1], hurtbox.center[2]],
    hurtbox.min,
    hurtbox.max
  );
  assert.ok(Vec3.distance(hitPt, hurtbox.center) < 1e-4, `Expected contact point at hurtbox center, got ${hitPt}`);

  const missPt = closestPointSegmentAABB(
    [hurtbox.center[0] - 0.6, hurtbox.center[1], hurtbox.max[2] + 1.2],
    [hurtbox.center[0] + 0.6, hurtbox.center[1], hurtbox.max[2] + 1.2],
    hurtbox.min,
    hurtbox.max
  );
  assert.ok(Math.abs(missPt[2] - hurtbox.max[2]) < 1e-5, `Expected front-clamped contact Z=${hurtbox.max[2]}, got ${missPt[2]}`);
});

test("V5 Zero-Pop Smooth Socket Handoff (smoothTransferSec) & Live Animation/Socket Introspection API", async () => {
  const sirisPath = path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_01.glb");
  const wpnPath = path.join(WORKSPACE, "public/assets/models/equipment/wpn_43.glb");
  const shdPath = path.join(WORKSPACE, "public/assets/models/equipment/shd_25.glb");
  const hlmPath = path.join(WORKSPACE, "public/assets/models/equipment/hlm_18.glb");

  const sirisBuf = fs.readFileSync(sirisPath);
  const wpnBuf = fs.readFileSync(wpnPath);
  const shdBuf = fs.readFileSync(shdPath);
  const hlmBuf = fs.readFileSync(hlmPath);

  const [sirisThree, wpnThree, shdThree, hlmThree] = await Promise.all([
    buildThreeAssetFromGLBBuffer(sirisBuf, "", "assets/models/equipment/siris_arm_01.glb"),
    buildThreeAssetFromGLBBuffer(wpnBuf, "", "assets/models/equipment/wpn_43.glb"),
    buildThreeAssetFromGLBBuffer(shdBuf, "", "assets/models/equipment/shd_25.glb"),
    buildThreeAssetFromGLBBuffer(hlmBuf, "", "assets/models/equipment/hlm_18.glb"),
  ]);

  const sirisAsset = { parsed: parseGLB(sirisBuf), threeTemplate: sirisThree };
  const wpnAsset = { parsed: parseGLB(wpnBuf), threeTemplate: wpnThree };
  const shdAsset = { parsed: parseGLB(shdBuf), threeTemplate: shdThree };
  const hlmAsset = { parsed: parseGLB(hlmBuf), threeTemplate: hlmThree };

  // Test with a lightweight Three.js-wired harness via InfinityBladeRenderer-compatible hooks
  const siris = new GLTFInstance(sirisAsset);
  siris._assetRef = sirisAsset;
  const wpn = new GLTFInstance(wpnAsset);
  wpn._assetRef = wpnAsset;
  const shd = new GLTFInstance(shdAsset);
  shd._assetRef = shdAsset;
  const hlm = new GLTFInstance(hlmAsset);
  hlm._assetRef = hlmAsset;

  // Wire real Three.js SkeletonUtils clone + AnimationMixer + _onAttachEquipmentHook via minimal renderer mock
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");
  const proto = InfinityBladeRenderer.prototype;
  const fakeRenderer = {
    useThreePipeline: true,
    assetCache: new Map([
      ["siris", sirisAsset],
      ["wpn", wpnAsset],
      ["shd", shdAsset],
      ["hlm", hlmAsset],
    ]),
    _ensureThreeObjectForInstance: proto._ensureThreeObjectForInstance,
    _syncThreeAttachmentForInstance: proto._syncThreeAttachmentForInstance,
  };
  const rootObj = fakeRenderer._ensureThreeObjectForInstance(siris);
  assert.ok(rootObj.isObject3D);

  siris.setTransform([0, 0, 1.15]);
  const chestNodeIdx = siris.resolveBoneNode("ChestMount", BONE_INDEX.CHEST);

  // 1. Stow sword & shield on ChestMount (simulating Exploration back-stow with local offsets)
  Vec3.set(wpn.localTranslations[0], -0.14, 0.28, -0.18);
  Quat.setAxisAngle(wpn.localRotations[0], [0, 0, 1], -2.52);
  wpn.parsed.nodes[0]._animDirty = true;
  wpn.updateMatrices();

  Vec3.set(shd.localTranslations[0], 0.02, 0.12, -0.23);
  Quat.setAxisAngle(shd.localRotations[0], [0, 1, 0], Math.PI);
  shd.parsed.nodes[0]._animDirty = true;
  shd.updateMatrices();

  siris.attachEquipment("weapon", wpn, chestNodeIdx);
  siris.attachEquipment("shield", shd, chestNodeIdx);
  siris.attachEquipment("helmet", hlm);

  // Verify getAttachedSocketNames() reads actual Three.js parent node names!
  const stowedSockets = siris.getAttachedSocketNames();
  assert.equal(stowedSockets.weapon, "ChestMount");
  assert.equal(stowedSockets.shield, "ChestMount");
  assert.equal(stowedSockets.offhand, null);
  assert.ok(stowedSockets.helmet?.includes("Head"));

  // Verify V5 clip fallback resolution & getActiveAnimationState() with live THREE.AnimationMixer!
  siris.desiredIdleClip = "Idle_Store_Portrait";
  for (const v5Clip of [
    "Draw_Unsheathe",
    "Sheathe_Stow",
    "Equip_Weapon_Flourish",
    "Equip_Shield_Brace",
    "Equip_Armor_Flex",
    "Equip_Helm_Check",
    "Equip_Ring_Check",
    "Use_Potion_Drink",
  ]) {
    assert.ok(siris._resolveAnimationClip(v5Clip), `Must resolve V5 clip or fallback for ${v5Clip}`);
  }
  assert.equal(siris.playAnimation("Draw_Unsheathe", { loop: false, speed: 1.0, crossFade: 0 }), true);
  siris.update(0.10);
  siris._threeMixer.update(0.10);
  rootObj.updateMatrixWorld(true);
  for (const att of siris.attachments.values()) {
    fakeRenderer._syncThreeAttachmentForInstance(siris, rootObj, att);
  }

  const animTelemetry = siris.getActiveAnimationState();
  assert.equal(typeof animTelemetry.clipName, "string");
  assert.ok(animTelemetry.duration > 0);
  assert.ok(Math.abs(animTelemetry.time - 0.10) < 1e-4);
  assert.ok(animTelemetry.progress > 0 && animTelemetry.progress <= 1);
  assert.equal(animTelemetry.loop, false);
  assert.equal(animTelemetry.desiredIdleClip, "Idle_Store_Portrait");
  assert.equal(animTelemetry.threeClipName, animTelemetry.clipName);
  assert.ok(Math.abs(animTelemetry.threeTime - 0.10) < 1e-3);
  assert.equal(animTelemetry.threeRunning, true);

  // 2. Capture exact Three.js world position & blade tip BEFORE unsheathe handoff (`ChestMount -> WeaponMountR`)
  const preTransferPos = new THREE.Vector3();
  const preTransferQuat = new THREE.Quaternion();
  wpn._threeRoot.getWorldPosition(preTransferPos);
  wpn._threeRoot.getWorldQuaternion(preTransferQuat);
  const [, preTip] = siris.getWeaponBladeSegmentWorld(1.25);

  // Reset child local offsets (exactly as `_setKnightGearStowedOnBack(siris, false)` does) & trigger smoothTransferSec = 0.12!
  Vec3.copy(wpn.localTranslations[0], wpn.parsed.nodes[0].translation);
  Quat.copy(wpn.localRotations[0], wpn.parsed.nodes[0].rotation);
  wpn.updateMatrices();
  Vec3.copy(shd.localTranslations[0], shd.parsed.nodes[0].translation);
  Quat.copy(shd.localRotations[0], shd.parsed.nodes[0].rotation);
  shd.updateMatrices();

  siris.attachEquipment("weapon", wpn, null, { smoothTransferSec: 0.12 });
  siris.attachEquipment("shield", shd, null, { smoothTransferSec: 0.12 });

  // Socket parent names MUST immediately reflect WeaponMountR & ShieldMountL
  const drawnSockets = siris.getAttachedSocketNames();
  assert.equal(drawnSockets.weapon, "WeaponMountR");
  assert.equal(drawnSockets.shield, "ShieldMountL");

  // Frame 0 (`elapsed === 0`): 0.000mm teleport/pop despite reparenting to WeaponMountR!
  const t0Pos = new THREE.Vector3();
  const t0Quat = new THREE.Quaternion();
  wpn._threeRoot.getWorldPosition(t0Pos);
  wpn._threeRoot.getWorldQuaternion(t0Quat);
  const [, t0Tip] = siris.getWeaponBladeSegmentWorld(1.25);

  const jumpAtT0 = preTransferPos.distanceTo(t0Pos);
  const tipJumpAtT0 = Vec3.distance(preTip, t0Tip);
  assert.ok(jumpAtT0 < 1e-4, `Expected 0.000mm world pop at transfer start, got ${jumpAtT0}m`);
  assert.ok(tipJumpAtT0 < 1e-4, `Expected 0.000mm blade tip pop at transfer start, got ${tipJumpAtT0}m`);
  assert.ok(Math.abs(preTransferQuat.dot(t0Quat)) > 0.9999, "Expected 0.000deg quaternion pop at transfer start");

  // Step 10 frames at 60 Hz (`dt = 1/60s`) through the 0.12s transfer and assert < 12cm smooth per-frame continuity!
  let prevStepPos = t0Pos.clone();
  for (let step = 0; step < 10; step++) {
    const dt = 1 / 60;
    siris.update(dt);
    siris._threeMixer.update(dt);
    rootObj.updateMatrixWorld(true);
    for (const att of siris.attachments.values()) {
      fakeRenderer._syncThreeAttachmentForInstance(siris, rootObj, att);
    }
    const curPos = new THREE.Vector3();
    wpn._threeRoot.getWorldPosition(curPos);
    const frameDelta = prevStepPos.distanceTo(curPos);
    assert.ok(frameDelta < 0.12, `Expected smooth frame delta < 0.12m at step ${step}, got ${frameDelta}m`);
    prevStepPos.copy(curPos);
  }

  // After 0.167s (> 0.12s), transfer must have cleanly completed & locked 1:1 onto WeaponMountR!
  assert.equal(siris.attachments.get("weapon").transfer, null);
  const mountWorldPos = new THREE.Vector3();
  siris._threeBoneByName.get("WeaponMountR").getWorldPosition(mountWorldPos);
  assert.ok(prevStepPos.distanceTo(mountWorldPos) < 1e-4, "Completed transfer must converge 1:1 onto WeaponMountR");
});

test("V5.1 VFX Polish: Zero-border spark/lance DataTextures, 360deg camera-aligned Parry rotateZ & anti-bridge slash ribbons", async () => {
  // 1. Verify zero border alpha & bright center peak on both 64x64 procedural particle DataTextures
  for (const [label, tex] of [
    ["radialGlow", buildRadialGlowTexture(64)],
    ["streakLance", buildStreakLanceTexture(64)],
  ]) {
    const d = tex.image.data;
    assert.equal(d.length, 64 * 64 * 4);
    for (let i = 0; i < 64; i++) {
      assert.equal(d[(0 * 64 + i) * 4 + 3], 0, `${label} top border alpha must be 0`);
      assert.equal(d[(63 * 64 + i) * 4 + 3], 0, `${label} bottom border alpha must be 0`);
      assert.equal(d[(i * 64 + 0) * 4 + 3], 0, `${label} left border alpha must be 0`);
      assert.equal(d[(i * 64 + 63) * 4 + 3], 0, `${label} right border alpha must be 0`);
    }
    const centerAlpha = d[(32 * 64 + 32) * 4 + 3];
    assert.ok(centerAlpha > 200, `${label} center alpha must be bright, got ${centerAlpha}`);
  }

  // 2. Verify cross-swing gap/distance break in pushBladeSample & single-sample stale ribbon hiding
  const vfx = new SlashTrailAndParticleSystem(null);
  vfx.pushBladeSample("titan_sword", [0, 1.0, 0], [0, 2.1, 0], 1.00, "physical");
  vfx.pushBladeSample("titan_sword", [0.3, 1.0, 0], [0.5, 2.0, 0], 1.02, "physical");
  assert.equal(vfx.trails.get("titan_sword").samples.length, 2);

  // Separate swing 0.35s later (> 0.12s) or > 1.05m jump MUST reset trail instead of bridging!
  vfx.pushBladeSample("titan_sword", [-1.2, 1.0, 0], [-1.8, 2.0, 0], 1.40, "physical");
  assert.equal(vfx.trails.get("titan_sword").samples.length, 1, "Cross-swing sample must clear stale samples");

  // 3. Verify _syncThreeSlashRibbonsAndParticles hides single-sample stale meshes AND aligns 360deg Parry lances
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");
  const threeCamera = new THREE.PerspectiveCamera(47, 932 / 430, 0.1, 100);
  threeCamera.position.set(0.78, 1.28, 2.83);
  threeCamera.lookAt(-0.20, 1.20, -1.10);
  threeCamera.updateMatrixWorld();

  const vfxGroup = new THREE.Group();
  const radialTex = buildRadialGlowTexture(64);
  const lanceTex = buildStreakLanceTexture(64);
  const sparkGeom = new THREE.PlaneGeometry(1, 1);
  const sparkPool = Array.from({ length: 64 }, () => {
    const sm = new THREE.Mesh(
      sparkGeom,
      new THREE.MeshBasicMaterial({ map: lanceTex, alphaMap: lanceTex, transparent: true, depthWrite: false })
    );
    vfxGroup.add(sm);
    return sm;
  });

  // Pre-seed a visible ribbon mesh, then run sync when titan_sword has only 1 sample -> must hide!
  const fakeRibbonMesh = new THREE.Mesh(sparkGeom, new THREE.MeshBasicMaterial());
  fakeRibbonMesh.visible = true;
  const mockCtx = {
    vfx,
    threeCamera,
    vfxGroup,
    _ribbonMeshes: new Map([["titan_sword", fakeRibbonMesh]]),
    _radialGlowTex: radialTex,
    _streakLanceTex: lanceTex,
    _ribbonFeatherTex: radialTex,
    _sparkPool: sparkPool,
  };

  vfx.spawnParrySparks([0, 1.25, 0.1], [0, 0.3, 1], 24);
  InfinityBladeRenderer.prototype._syncThreeSlashRibbonsAndParticles.call(mockCtx);

  assert.equal(fakeRibbonMesh.visible, false, "Single-sample trail mesh must hide immediately instead of freezing midair");

  // Verify radial parry lance meshes span diverse screen angles (not all vertical [0,1,0]!) & obey width/length clamps
  const angles = [];
  for (let i = 0; i < 10; i++) {
    const sm = sparkPool[i];
    assert.equal(sm.visible, true);
    assert.ok(sm.scale.x >= 0.025 && sm.scale.x <= 0.055, `Expected crisp spark width [0.025..0.055], got ${sm.scale.x}`);
    assert.ok(sm.scale.y <= 0.48 + 1e-5, `Expected clamped lance length <= 0.48m, got ${sm.scale.y}`);
    const worldY = new THREE.Vector3(0, 1, 0).applyQuaternion(sm.quaternion);
    angles.push(Math.atan2(worldY.y, worldY.x));
  }
  const minAng = Math.min(...angles);
  const maxAng = Math.max(...angles);
  assert.ok(maxAng - minAng > 2.5, `Expected 360deg radial Parry spark spread > 2.5 rad, got ${maxAng - minAng}`);
});

test("V5.2 THREE.AnimationMixer crossFadeTo LoopOnce regression: faded-out clip never yanks active clip to idle", async () => {
  const sirisPath = path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_01.glb");
  const sirisBuf = fs.readFileSync(sirisPath);
  const sirisThree = await buildThreeAssetFromGLBBuffer(sirisBuf, "", "assets/models/equipment/siris_arm_01.glb");
  const sirisAsset = { parsed: parseGLB(sirisBuf), threeTemplate: sirisThree };

  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");
  const siris = new GLTFInstance(sirisAsset);
  siris._assetRef = sirisAsset;
  InfinityBladeRenderer.prototype._ensureThreeObjectForInstance.call(
    { useThreePipeline: true, assetCache: new Map([["siris", sirisAsset]]), _syncThreeAttachmentForInstance() {} },
    siris
  );

  siris.desiredIdleClip = "Idle_Store_Portrait";

  // Start Equip_Weapon_Flourish (1.05s LoopOnce) and advance to t = 0.75s (0.30s remaining)
  assert.equal(siris.playAnimation("Equip_Weapon_Flourish", { loop: false, speed: 1.0, crossFade: 0.12 }), true);
  for (let i = 0; i < 45; i++) {
    siris.update(1 / 60);
    siris._threeMixer.update(1 / 60);
  }
  assert.equal(siris.activeAnim.name, "Equip_Weapon_Flourish");

  // Crossfade to Equip_Shield_Brace (0.95s LoopOnce) while Equip_Weapon_Flourish has ~0.30s left!
  assert.equal(siris.playAnimation("Equip_Shield_Brace", { loop: false, speed: 1.0, crossFade: 0.12 }), true);

  // Advance 0.40s (24 frames @ 60Hz) — past when faded-out Equip_Weapon_Flourish hits its 1.05s end!
  for (let i = 0; i < 24; i++) {
    siris.update(1 / 60);
    siris._threeMixer.update(1 / 60);
  }

  // Active animation MUST still be Equip_Shield_Brace (~42% progress), NOT yanked to Idle_Store_Portrait!
  const midState = siris.getActiveAnimationState();
  assert.equal(
    midState.clipName,
    "Equip_Shield_Brace",
    `Faded-out LoopOnce clip must NOT yank active clip to idle (got ${midState.clipName})`
  );
  assert.equal(midState.threeClipName, "Equip_Shield_Brace");
  assert.equal(midState.threeRunning, true);

  // Let Equip_Shield_Brace finish its full 0.95s arc -> NOW it must smoothly auto-return to Idle_Store_Portrait!
  for (let i = 0; i < 40; i++) {
    siris.update(1 / 60);
    siris._threeMixer.update(1 / 60);
  }
  assert.equal(siris.getActiveAnimationState().clipName, "Idle_Store_Portrait");
});

test("Cycle 01 Phase 1B: 4096x2048 sky panoramas, wet-floor clearcoat, triggerImpactPunch & HUGE/MEGA/ULTRA camera tiers", () => {
  // 1. Verify 4096x2048 resolution metadata in sky_panoramas.json
  const skyMeta = JSON.parse(
    fs.readFileSync(path.join(WORKSPACE, "public/assets/textures/sky_panoramas.json"), "utf-8")
  );
  for (const key of ["sky_storm_cliffs", "sky_throne_golden", "sky_rebirth_cavern"]) {
    assert.deepEqual(skyMeta[key].resolution, [4096, 2048], `Expected 4096x2048 on ${key}`);
  }

  // 2. Verify wet courtyard stone & marble clearcoat upgrade in upgradeToPhysicalMaterial
  const floorMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "courtyard_stone", metalness: 0.04, roughness: 0.96 }),
    "assets/models/arenas/node_02_drawbridge_tree.glb"
  );
  assert.ok(floorMat.clearcoat >= 0.24, `Expected wet-stone clearcoat >= 0.24, got ${floorMat.clearcoat}`);
  assert.ok(floorMat.envMapIntensity >= 0.80);

  // 3. Verify triggerImpactPunch velocity impulse & escalating HUGE -> MEGA -> ULTRA finisher camera push-ins
  const cam = new CameraChoreographer(932 / 430);
  cam.setCombatAnchors([0, 0, 1.15], [0, 0, -1.10], { rigClass: "RIG_A_KNIGHT", titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  const fovBefore = cam.fovSpring.value;
  cam.triggerImpactPunch({ kind: "slash", slashVector: [1, -0.4], finisherTier: "MEGA", strength: 1.0 });
  cam.update(1 / 60);
  assert.ok(cam.fovSpring.value < fovBefore, "triggerImpactPunch must immediately kick FOV inward on frame 1");

  cam.setState(CAMERA_STATES.COMBO_EXECUTION, { comboHit: 3, isFinisher: true, finisherTier: "HUGE", snap: true });
  const fovHuge = cam.fovSpring.value;
  cam.setState(CAMERA_STATES.COMBO_EXECUTION, { comboHit: 4, isFinisher: true, finisherTier: "MEGA", snap: true });
  const fovMega = cam.fovSpring.value;
  cam.setState(CAMERA_STATES.COMBO_EXECUTION, { comboHit: 5, isFinisher: true, finisherTier: "ULTRA", slashVector: [1, 0], snap: true });
  const fovUltra = cam.fovSpring.value;
  assert.ok(fovUltra < fovMega && fovMega < fovHuge, `Expected escalating finisher zoom ULTRA(${fovUltra}) < MEGA(${fovMega}) < HUGE(${fovHuge})`);

  // 4. Verify smooth 3-beat SUPER_SEQUENCE orbital trajectory (no NaNs, 0.40x slow-mo during active cleave)
  cam.setState(CAMERA_STATES.SUPER_SEQUENCE, { snap: true });
  const stepCoil = cam.update(0.08);
  assert.equal(stepCoil.worldTimeScale, 1.0);
  let stepOrbit = null;
  for (let i = 0; i < 6; i++) stepOrbit = cam.update(0.08); // advances to 0.56s >= 0.45s
  assert.equal(stepOrbit.worldTimeScale, 0.40);
  assert.ok(Number.isFinite(cam.eye[0]) && Number.isFinite(cam.eye[1]) && Number.isFinite(cam.eye[2]));
});

test("Cycle 02: 3-point Store studio lighting, buoyant brazier embers & y=0.03m spawnGroundShockwave", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify buildShockwaveRingTexture(64) has zero border alpha, hollow center, and bright annular peak at r ~ 0.74
  const ringTex = buildShockwaveRingTexture(64);
  const rd = ringTex.image.data;
  assert.equal(rd.length, 64 * 64 * 4);
  for (let i = 0; i < 64; i++) {
    assert.equal(rd[(0 * 64 + i) * 4 + 3], 0, "shockwave top border alpha must be 0");
    assert.equal(rd[(63 * 64 + i) * 4 + 3], 0, "shockwave bottom border alpha must be 0");
    assert.equal(rd[(i * 64 + 0) * 4 + 3], 0, "shockwave left border alpha must be 0");
    assert.equal(rd[(i * 64 + 63) * 4 + 3], 0, "shockwave right border alpha must be 0");
  }
  const centerRingAlpha = rd[(32 * 64 + 32) * 4 + 3];
  const peakRingCol = Math.round(31.5 + 0.74 * 31.5); // ~55
  const peakRingAlpha = rd[(32 * 64 + peakRingCol) * 4 + 3];
  assert.ok(centerRingAlpha < 15, `Expected hollow shockwave ring center alpha < 15, got ${centerRingAlpha}`);
  assert.ok(peakRingAlpha > 190, `Expected bright annular shockwave peak > 190, got ${peakRingAlpha}`);

  // 2. Verify buoyant rising brazier/sconce embers around flickering zone pointLights
  const vfx = new SlashTrailAndParticleSystem(null);
  vfx.updateAmbientEmbers(0.35, ZONE_PALETTES.ZONE_A.pointLights);
  const embers = vfx.particles.filter((p) => p.isEmber && p.mode === 4);
  assert.ok(embers.length >= 4, `Expected >= 4 rising brazier embers spawned, got ${embers.length}`);
  const initialMeanY = embers.reduce((s, p) => s + p.y, 0) / embers.length;
  vfx.update(0.25, 0.25);
  const risenMeanY = embers.reduce((s, p) => s + p.y, 0) / embers.length;
  assert.ok(risenMeanY > initialMeanY + 0.12, `Expected embers to rise buoyantly (${initialMeanY} -> ${risenMeanY})`);

  // 3. Verify spawnGroundShockwave snaps chest-height contactPos [0.2, 1.25, -1.1] down onto y = 0.03m floor & syncs mesh pool
  vfx.particles.length = 0;
  vfx.spawnGroundShockwave([0.2, 1.25, -1.1], { radius: 2.2, color: "#00D8FF", count: 28, duration: 0.42 });
  assert.equal(vfx.shockwaves.length, 1);
  assert.ok(Math.abs(vfx.shockwaves[0].y - 0.03) < 1e-6, `Expected shockwave ring y=0.03m, got ${vfx.shockwaves[0].y}`);
  assert.equal(vfx.particles.length, 28);
  for (const p of vfx.particles) {
    assert.ok(p.y >= 0.03 && p.y <= 0.08, `Shockwave particles must hug arena floor y~0.03m, got ${p.y}`);
  }

  const threeCamera = new THREE.PerspectiveCamera(47, 932 / 430, 0.1, 100);
  threeCamera.position.set(0, 1.6, 3.0);
  threeCamera.lookAt(0, 0.8, -1.0);
  threeCamera.updateMatrixWorld();

  const vfxGroup = new THREE.Group();
  const radialTex = buildRadialGlowTexture(64);
  const lanceTex = buildStreakLanceTexture(64);
  const sparkGeom = new THREE.PlaneGeometry(1, 1);
  const sparkPool = Array.from({ length: 48 }, () => {
    const sm = new THREE.Mesh(
      sparkGeom,
      new THREE.MeshBasicMaterial({ map: lanceTex, transparent: true, depthWrite: false })
    );
    vfxGroup.add(sm);
    return sm;
  });
  const shockGeom = new THREE.PlaneGeometry(2, 2);
  shockGeom.rotateX(-Math.PI * 0.5);
  const shockPool = Array.from({ length: 6 }, () => {
    const rm = new THREE.Mesh(
      shockGeom,
      new THREE.MeshBasicMaterial({ map: ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
    );
    vfxGroup.add(rm);
    return rm;
  });

  vfx.update(0.10, 0.35);
  InfinityBladeRenderer.prototype._syncThreeSlashRibbonsAndParticles.call({
    vfx,
    threeCamera,
    vfxGroup,
    _ribbonMeshes: new Map(),
    _radialGlowTex: radialTex,
    _streakLanceTex: lanceTex,
    _ribbonFeatherTex: radialTex,
    _sparkPool: sparkPool,
    _shockwavePool: shockPool,
  });
  assert.equal(shockPool[0].visible, true, "Active ground shockwave ring mesh must be visible");
  assert.ok(Math.abs(shockPool[0].position.y - 0.03) < 1e-6);
  assert.ok(shockPool[0].scale.x > 0.8 && shockPool[0].scale.x <= 2.2);
  assert.equal(shockPool[1].visible, false);

  vfx.update(0.45, 0.80);
  assert.equal(vfx.shockwaves.length, 0, "Ground shockwave ring must expire cleanly after duration");

  // 4. Verify 3-point ZONE_STORE_STORM studio lighting activates front-left studioFillLight & cool rimDirLight
  const cam = new CameraChoreographer(932 / 430);
  cam.setCombatAnchors([0, 0, 1.15], [0, 0, -1.10]);
  cam.setState(CAMERA_STATES.STORE_PORTRAIT, { snap: true });
  cam.update(1 / 60);

  const sunLight = new THREE.DirectionalLight(0xffffff, 1);
  const rimDirLight = new THREE.DirectionalLight(0xffffff, 1);
  const studioFillLight = new THREE.DirectionalLight(0xffffff, 0);
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x000000, 0.85);
  const mockStoreRenderer = {
    camera: cam,
    threeCamera,
    threeScene: Object.assign(new THREE.Scene(), { fog: new THREE.FogExp2(0x10141c, 0.002) }),
    skyPanoramaCache: new Map(),
    fallbackEnvMap: null,
    _shadowHalfExtent: 4.8,
    shadowsEnabled: true,
    sunLight,
    rimDirLight,
    studioFillLight,
    hemiLight,
    threePointLights: Array.from({ length: 4 }, () => new THREE.PointLight()),
    _pointPosFlat: new Float32Array(12),
    _pointColFlat: new Float32Array(12),
    flashColor: Vec3.create(),
    flashPos: Vec3.create(),
    flashPointLight: new THREE.PointLight(),
    instances: new Set(),
    _footPosFlat: new Float32Array([0, -999, 0, 0, -999, 0]),
    contactShadowBlobs: [new THREE.Mesh(), new THREE.Mesh()],
    vfx: new SlashTrailAndParticleSystem(null),
    dizzyGroup: new THREE.Group(),
    dizzyStarMeshes: [],
    _syncThreeSlashRibbonsAndParticles() {},
    godRayGroup: new THREE.Group(),
    hologramMode: null,
    holoGroup: new THREE.Group(),
    bloomPass: { threshold: 1.0, strength: 0.1 },
    composer: { render() {} },
  };
  InfinityBladeRenderer.prototype._syncThreeSceneAndRender.call(
    mockStoreRenderer,
    ZONE_PALETTES.ZONE_STORE_STORM,
    1 / 60,
    false
  );
  assert.ok(studioFillLight.intensity >= 0.85, `Expected front-left studioFillLight >= 0.85 in Store, got ${studioFillLight.intensity}`);
  assert.ok(studioFillLight.position.x < cam.playerRoot[0] - 2.0, "studioFillLight must illuminate from front-left (-X)");
  assert.ok(rimDirLight.intensity >= 1.15, `Expected crisp Store rimDirLight >= 1.15, got ${rimDirLight.intensity}`);
  assert.ok(sunLight.intensity <= 1.70, "Store sunLight key must stay balanced <= 1.70 so gold/silver armors never clip");
});

test("Cycle 04: Storm-cloud double-flicker lightning (9-15s, +0.35 boost), spawnLootFountain & 1.35 stone normalScale", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify architectural stone normalScale = 1.35 across masonry bricks, dungeon rock, marble & courtyard stone
  for (const [matName, hint] of [
    ["courtyard_stone", "assets/models/arenas/node_02_drawbridge_tree.glb"],
    ["masonry_bricks", "assets/models/arenas/node_05_long_bridge.glb"],
    ["dark_dungeon_bricks", "assets/models/arenas/node_12_prison_well.glb"],
    ["vault_marble", "assets/models/arenas/node_11_throne_room.glb"],
  ]) {
    const upMat = upgradeToPhysicalMaterial(
      new THREE.MeshStandardMaterial({ name: matName, metalness: 0.05, roughness: 0.88 }),
      hint
    );
    assert.ok(
      Math.abs(upMat.normalScale.x - 1.35) < 1e-4 && Math.abs(upMat.normalScale.y - 1.35) < 1e-4,
      `Expected stone normalScale=(1.35, 1.35) on ${matName}, got (${upMat.normalScale.x}, ${upMat.normalScale.y})`
    );
  }

  // 2. Verify buildCoinGemTexture(64) zero border alpha + bright faceted center
  const coinTex = buildCoinGemTexture(64);
  const cd = coinTex.image.data;
  for (let i = 0; i < 64; i++) {
    assert.equal(cd[(0 * 64 + i) * 4 + 3], 0);
    assert.equal(cd[(63 * 64 + i) * 4 + 3], 0);
    assert.equal(cd[(i * 64 + 0) * 4 + 3], 0);
    assert.equal(cd[(i * 64 + 63) * 4 + 3], 0);
  }
  assert.ok(cd[(32 * 64 + 32) * 4 + 3] > 220, "Coin/Gem texture center alpha must be opaque");

  // 3. Verify distant storm-cloud double-flicker lightning envelope (two distinct peaks + dip, <= +0.35 rim/sky boost, 9-15s cooldown)
  assert.equal(evaluateLightningDoubleFlicker(0, 0.44), 0);
  assert.equal(evaluateLightningDoubleFlicker(0.44, 0.44), 0);
  const pPeak1 = evaluateLightningDoubleFlicker(0.44 * 0.16, 0.44);
  const pDip = evaluateLightningDoubleFlicker(0.44 * 0.34, 0.44);
  const pPeak2 = evaluateLightningDoubleFlicker(0.44 * 0.54, 0.44);
  assert.ok(pPeak1 > 0.70 && pPeak2 > 0.60 && pDip < Math.min(pPeak1, pPeak2) * 0.65, `Expected double-flicker peaks (${pPeak1}, ${pPeak2}) with inter-stroke dip (${pDip})`);

  const stormState = {
    _lightningCooldown: 0.05,
    _lightningAge: -1.0,
    _lightningDuration: 0.44,
    stormLightningPulse: 0.0,
  };
  assert.equal(InfinityBladeRenderer.prototype._stepStormLightning.call(stormState, 0.06, "ZONE_A") > 0, true);
  // Advance past strike completion -> cooldown must reset into [9.0, 15.0]s!
  InfinityBladeRenderer.prototype._stepStormLightning.call(stormState, 0.60, "ZONE_A");
  assert.equal(stormState.stormLightningPulse, 0.0);
  assert.ok(
    stormState._lightningCooldown >= 9.0 && stormState._lightningCooldown <= 15.0,
    `Expected storm lightning cooldown in [9..15]s, got ${stormState._lightningCooldown}`
  );
  // Non-storm zones (ZONE_D_DUNGEON / ZONE_C) must suppress storm lightning immediately
  InfinityBladeRenderer.prototype.triggerStormLightning.call(stormState, 0.44);
  assert.equal(InfinityBladeRenderer.prototype._stepStormLightning.call(stormState, 0.016, "ZONE_D_DUNGEON"), 0.0);

  // Verify peak stormLightningPulse=1.0 boosts rimDirLight by exact +0.35 without exceeding bloom whiteout
  const cam = new CameraChoreographer(932 / 430);
  cam.setCombatAnchors([0, 0, 1.15], [0, 0, -1.10]);
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  cam.update(1 / 60);
  const threeCamera = new THREE.PerspectiveCamera(47, 932 / 430, 0.1, 100);
  const rimDirLight = new THREE.DirectionalLight(0xffffff, 0.65);
  const studioFillLight = new THREE.DirectionalLight(0xffffff, 0.22);
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x000000, 0.85);
  const mockStormRenderer = {
    camera: cam,
    threeCamera,
    threeScene: Object.assign(new THREE.Scene(), { fog: new THREE.FogExp2(0x10141c, 0.008) }),
    skyPanoramaCache: new Map(),
    fallbackEnvMap: null,
    _shadowHalfExtent: 4.8,
    shadowsEnabled: true,
    sunLight: new THREE.DirectionalLight(0xffffff, 1.75),
    rimDirLight,
    studioFillLight,
    hemiLight,
    threePointLights: Array.from({ length: 4 }, () => new THREE.PointLight()),
    _pointPosFlat: new Float32Array(12),
    _pointColFlat: new Float32Array(12),
    flashColor: Vec3.create(),
    flashPos: Vec3.create(),
    flashPointLight: new THREE.PointLight(),
    instances: new Set(),
    _footPosFlat: new Float32Array([0, -999, 0, 0, -999, 0]),
    contactShadowBlobs: [new THREE.Mesh(), new THREE.Mesh()],
    vfx: new SlashTrailAndParticleSystem(null),
    dizzyGroup: new THREE.Group(),
    dizzyStarMeshes: [],
    _syncThreeSlashRibbonsAndParticles() {},
    godRayGroup: new THREE.Group(),
    hologramMode: null,
    holoGroup: new THREE.Group(),
    bloomPass: { threshold: 1.48, strength: 0.14 },
    composer: { render() {} },
    stormLightningPulse: 0.0,
  };
  InfinityBladeRenderer.prototype._syncThreeSceneAndRender.call(mockStormRenderer, ZONE_PALETTES.ZONE_A, 1 / 60, false);
  const baseRim = rimDirLight.intensity;
  const baseEnv = mockStormRenderer.threeScene.environmentIntensity;
  mockStormRenderer.stormLightningPulse = 1.0;
  InfinityBladeRenderer.prototype._syncThreeSceneAndRender.call(mockStormRenderer, ZONE_PALETTES.ZONE_A, 1 / 60, false);
  assert.ok(Math.abs(rimDirLight.intensity - (baseRim + 0.35)) < 1e-5, `Expected exact +0.35 rim boost (${baseRim} -> ${rimDirLight.intensity})`);
  assert.ok(mockStormRenderer.threeScene.environmentIntensity > baseEnv + 0.20, "Wet flagstone/steel IBL must reflect storm flash");

  // 4. Verify vfx.spawnLootFountain(pos, kind) across 'gold', 'chest', 'potion', 'key' & spinning coin bounce physics
  const vfx = new SlashTrailAndParticleSystem(null);
  for (const kind of ["gold", "chest", "potion", "key"]) {
    vfx.particles.length = 0;
    vfx.shockwaves.length = 0;
    vfx.spawnLootFountain([-2.2, 0.05, -4.8], kind);
    assert.ok(vfx.particles.length >= 20, `Expected >= 20 particles for spawnLootFountain(${kind}), got ${vfx.particles.length}`);
    assert.equal(vfx.shockwaves.length, 1, `Expected shimmer shockwave ring on spawnLootFountain(${kind})`);
    if (kind === "potion") {
      const greenMotes = vfx.particles.filter((p) => p.lootKind === "potion" && p.g > p.r * 2.0);
      assert.ok(greenMotes.length >= 18, "Potion fountain must spawn emerald healing motes");
    } else {
      const coins = vfx.particles.filter((p) => p.mode === 5 && p.gravity === -9.8 && p.bounce > 0);
      assert.ok(coins.length >= 14, `Expected -9.8g bouncing coins/gems for ${kind}, got ${coins.length}`);
    }
  }

  // Step chest fountain through ballistic arc & verify Three.js mode===5 spinning coin sync!
  vfx.particles.length = 0;
  vfx.spawnLootFountain([0, 0, -2.0], "chest");
  vfx.update(0.12, 0.12);
  const sparkGeom = new THREE.PlaneGeometry(1, 1);
  const sparkPool = Array.from({ length: 64 }, () =>
    new THREE.Mesh(sparkGeom, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }))
  );
  InfinityBladeRenderer.prototype._syncThreeSlashRibbonsAndParticles.call({
    vfx,
    threeCamera,
    vfxGroup: new THREE.Group(),
    _ribbonMeshes: new Map(),
    _radialGlowTex: buildRadialGlowTexture(64),
    _streakLanceTex: buildStreakLanceTexture(64),
    _ribbonFeatherTex: buildRadialGlowTexture(64),
    _coinGemTex: coinTex,
    _sparkPool: sparkPool,
  });
  const coinMeshIdx = vfx.particles.findIndex((p) => p.mode === 5);
  assert.ok(coinMeshIdx >= 0);
  assert.equal(sparkPool[coinMeshIdx].visible, true);
  assert.equal(sparkPool[coinMeshIdx].material.map, coinTex);
});

test("Cycle 05: 8-Element 3D spawnSpellCastEffect choreography & 20-flute broken column limestone drums (<45k tris)", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");
  const vfx = new SlashTrailAndParticleSystem(null);
  const sirisPos = [0, 0, 1.15];
  const titanPos = [0, 1.25, -1.10];

  // 1. Verify all 8 canonical IB1 spells produce distinct 3D constructs, particles & shockwaves
  const allSpells = ["fire", "ice", "shock", "poison", "light", "dark", "heal", "shield"];
  for (const sp of allSpells) {
    vfx.particles.length = 0;
    vfx.shockwaves.length = 0;
    vfx.spellConstructs.length = 0;
    vfx.spawnSpellCastEffect(sp, sirisPos, titanPos);

    assert.ok(vfx.particles.length >= 20, `Expected >= 20 particles for spell "${sp}", got ${vfx.particles.length}`);
    assert.ok(vfx.shockwaves.length >= 1, `Expected >= 1 shockwave/halo ring for spell "${sp}"`);

    if (sp === "shock") {
      const arcs = vfx.spellConstructs.filter((c) => c.kind === "lightning_arc");
      assert.equal(arcs.length, 3, "Shock spell must spawn 3 zig-zagging 3D arc-lightning bolts");
    } else if (sp === "light") {
      assert.ok(vfx.spellConstructs.some((c) => c.kind === "solar_pillar"), "Light spell must spawn vertical 3D solar pillar");
      assert.equal(vfx.shockwaves.length, 2, "Light spell must spawn both ground ring and elevated gold halo");
    } else if (sp === "dark") {
      assert.ok(vfx.spellConstructs.some((c) => c.kind === "void_sphere"), "Dark spell must spawn 3D void implosion sphere");
      const darkVoid0 = vfx.particles.filter((p) => p.spellId === "dark");
      const meanR0 = darkVoid0.reduce((s, p) => s + Math.hypot(p.x - titanPos[0], p.y - titanPos[1], p.z - titanPos[2]), 0) / darkVoid0.length;
      vfx.update(0.15, 0.15);
      const darkVoid1 = vfx.particles.filter((p) => p.spellId === "dark");
      const meanR1 = darkVoid1.reduce((s, p) => s + Math.hypot(p.x - titanPos[0], p.y - titanPos[1], p.z - titanPos[2]), 0) / darkVoid1.length;
      assert.ok(meanR1 < meanR0 - 0.35, `Dark void particles must implode inward toward target (${meanR0} -> ${meanR1})`);
    } else if (sp === "heal") {
      const s0 = vfx.particles.filter((p) => p.helixStrand === 0);
      const s1 = vfx.particles.filter((p) => p.helixStrand === 1);
      assert.ok(s0.length >= 12 && s1.length >= 12, "Heal spell must spawn intertwined emerald & gold double-helix strands");
      const yBefore = s0[0].y;
      const aBefore = s0[0].helixAngle;
      vfx.update(0.16, 0.16);
      assert.ok(s0[0].y > yBefore + 0.20 && s0[0].helixAngle > aBefore + 0.8, "Heal double-helix must spiral upward around Siris");
    } else if (sp === "shield") {
      assert.ok(vfx.spellConstructs.some((c) => c.kind === "hex_ward"), "Shield spell must spawn 3D hexagonal Aegis ward construct");
    } else if (sp === "ice") {
      const lances = vfx.particles.filter((p) => p.mode === 2);
      assert.ok(lances.length >= 16, "Ice spell must spawn >= 16 crystalline frost-shard lances");
    } else if (sp === "poison") {
      const miasma = vfx.particles.filter((p) => p.mode === 4 && p.size >= 0.11);
      assert.ok(miasma.length >= 20, "Poison spell must spawn billowing toxic emerald miasma clouds");
    }
  }

  // 2. Verify Three.js _syncThreeSlashRibbonsAndParticles updates 3D lightning_arc, solar_pillar & hex_ward meshes cleanly
  const threeCamera = new THREE.PerspectiveCamera(47, 932 / 430, 0.1, 100);
  threeCamera.position.set(0.8, 1.4, 2.8);
  threeCamera.lookAt(0, 1.2, -1.1);
  threeCamera.updateMatrixWorld();

  const arcGeom = new THREE.BufferGeometry();
  arcGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(10 * 3), 3));
  const arcLine = new THREE.Line(arcGeom, new THREE.LineBasicMaterial({ transparent: true }));
  const pillarMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 4.6, 12, 1, true), new THREE.MeshBasicMaterial({ transparent: true }));
  const wardMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 1.68, 6, 1, true), new THREE.MeshBasicMaterial({ wireframe: true, transparent: true }));
  const sphereMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 8), new THREE.MeshBasicMaterial({ wireframe: true, transparent: true }));

  vfx.particles.length = 0;
  vfx.spellConstructs.length = 0;
  vfx.spawnSpellCastEffect("shock", [0, 1.1, 1.15], [0, 1.25, -1.10]);
  vfx.spawnSpellCastEffect("light", [0, 1.1, 1.15], [0, 1.25, -1.10]);
  vfx.spawnSpellCastEffect("shield", [0, 0, 1.15], [0, 1.25, -1.10]);
  vfx.update(0.08, 0.08);

  InfinityBladeRenderer.prototype._syncThreeSlashRibbonsAndParticles.call({
    vfx,
    threeCamera,
    vfxGroup: new THREE.Group(),
    _ribbonMeshes: new Map(),
    _radialGlowTex: buildRadialGlowTexture(64),
    _streakLanceTex: buildStreakLanceTexture(64),
    _ribbonFeatherTex: buildRadialGlowTexture(64),
    _sparkPool: [],
    _spellArcPool: [arcLine],
    _spellPillarMesh: pillarMesh,
    _spellWardMesh: wardMesh,
    _spellSphereMesh: sphereMesh,
  });
  assert.equal(arcLine.visible, true, "3D Shock zig-zag lightning bolt Line must be visible");
  assert.equal(pillarMesh.visible, true, "3D Light solar pillar beam Mesh must be visible");
  assert.equal(wardMesh.visible, true, "3D Shield hexagonal Aegis ward Mesh must be visible");

  // 3. Verify NODE_11 Throne Room includes `fluted_ashlar_stone` 20-flute broken column drum and stays < 45k tris
  const n11Buf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/arenas/node_11_throne_room.glb"));
  const n11Parsed = parseGLB(n11Buf.buffer.slice(n11Buf.byteOffset, n11Buf.byteOffset + n11Buf.byteLength));
  const matNames = n11Parsed.materials.map((m) => m.name);
  assert.ok(matNames.includes("fluted_ashlar_stone"), `Expected fluted_ashlar_stone in NODE_11, got ${matNames.join(",")}`);
  let n11Tris = 0;
  for (const m of n11Parsed.meshes) {
    for (const pr of m.primitives) n11Tris += pr.indices.length / 3;
  }
  assert.ok(n11Tris < 45000, `Expected NODE_11 < 45,000 tris, got ${n11Tris}`);
});

test("Cycle 07: gold_02 Gothic lancet keep facades, weathered ashlar mortar & ground-contact moss/AO shader", async () => {
  const { upgradeToPhysicalMaterial } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify arena architectural stone upgrades receive `ibGroundMossAO` world-space ground-contact moss/dampness shader hook
  const stoneSrc = new THREE.MeshStandardMaterial({ name: "masonry_bricks", metalness: 0.04, roughness: 0.86 });
  const arenaMat = upgradeToPhysicalMaterial(stoneSrc, "assets/models/arenas/node_01_river_bridge.glb");
  assert.equal(arenaMat.userData.ibGroundMossAO, true, "Exterior/Citadel arena stone must enable ibGroundMossAO");
  assert.equal(typeof arenaMat.onBeforeCompile, "function");

  const mockShader = {
    vertexShader: "#include <common>\nvoid main() {\n#include <worldpos_vertex>\n}",
    fragmentShader: "#include <common>\nvoid main() {\n#include <map_fragment>\n#include <roughnessmap_fragment>\n}",
  };
  arenaMat.onBeforeCompile(mockShader);
  assert.ok(mockShader.vertexShader.includes("vIbWorldPos") && mockShader.fragmentShader.includes("ibMossTint"), "Ground-contact moss/AO shader injection must populate world pos & moss tint");

  // Sterile Rebirth Chamber (`node_18`) must skip ground moss weathering
  const rebirthMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "scifi_rebirth_white", metalness: 0.1, roughness: 0.35 }),
    "assets/models/arenas/node_18_rebirth_chamber.glb"
  );
  assert.notEqual(rebirthMat.userData.ibGroundMossAO, true, "Sterile Rebirth lab must skip castle moss weathering");
});

test("Cycle 08: Wet drawbridge timber bolts, woven banner linen normal threads, statue verdigris & <=28 atmospheric motes", async () => {
  const { upgradeToPhysicalMaterial, buildWovenLinenNormalTexture } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify woven linen normal texture has crisp non-flat warp/weft tangent normal variation
  const linenTex = buildWovenLinenNormalTexture(128);
  assert.equal(linenTex.image.width, 128);
  assert.equal(linenTex.wrapS, THREE.RepeatWrapping);
  let nonFlatNormals = 0;
  for (let i = 0; i < linenTex.image.data.length; i += 4) {
    if (Math.abs(linenTex.image.data[i] - 128) > 12 || Math.abs(linenTex.image.data[i + 1] - 128) > 12) {
      nonFlatNormals++;
    }
  }
  assert.ok(nonFlatNormals > 6000, `Expected crisp warp/weft normal threads in woven linen texture, got ${nonFlatNormals}`);

  // Verify banner & wet drawbridge plank physical material upgrades
  const bannerMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "crimson_banner", metalness: 0.04, roughness: 0.82 }),
    "assets/models/arenas/node_02_drawbridge_tree.glb"
  );
  assert.ok(bannerMat.normalMap, "Crimson banner must bind woven linen normalMap");
  assert.ok(bannerMat.sheen >= 0.60, "Woven linen banner must enable cloth sheen");

  const plankMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "planks_wood", metalness: 0.05, roughness: 0.78 }),
    "assets/models/arenas/node_02_drawbridge_tree.glb"
  );
  assert.ok(plankMat.clearcoat >= 0.20, "Wet drawbridge timber planks must enable rainwater clearcoat sheen");

  // 2. Verify NODE_04 Deathless Angel / Sovereign Statue carries `statue_verdigris_patina` & stays < 45k tris
  const n04Buf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/arenas/node_04_statue_courtyard.glb"));
  const n04Parsed = parseGLB(n04Buf.buffer.slice(n04Buf.byteOffset, n04Buf.byteOffset + n04Buf.byteLength));
  const n04Mats = n04Parsed.materials.map((m) => m.name);
  assert.ok(n04Mats.includes("statue_verdigris_patina"), `Expected statue_verdigris_patina in NODE_04, got ${n04Mats.join(",")}`);

  // 3. Verify `vfx.updateAtmosphericMotes(dt, zoneId)` caps strictly at <= 28 motes and distinguishes ZONE_C, ZONE_B & ZONE_D
  const vfx = new SlashTrailAndParticleSystem(null);

  vfx.updateAtmosphericMotes(4.5, "ZONE_STORE_STORM");
  assert.equal(vfx.particles.length, 0, "Store portrait must not spawn atmospheric motes");

  vfx.updateAtmosphericMotes(6.0, "ZONE_C");
  const cMotes = vfx.particles.filter((p) => p.isAtmosphericMote);
  assert.equal(cMotes.length, 28, "ZONE_C must cap active atmospheric motes strictly at 28");
  assert.equal(cMotes[0].moteKind, "sunbeam_pollen");
  assert.ok(cMotes[0].r > cMotes[0].b * 1.8, "ZONE_C sunbeam pollen motes must be warm golden");

  // Even with additional dt ticks, active motes must never exceed 28
  vfx.updateAtmosphericMotes(3.0, "ZONE_C");
  assert.ok(vfx.particles.filter((p) => p.isAtmosphericMote).length <= 28, "Atmospheric motes must never exceed 28");

  vfx.particles.length = 0;
  vfx.updateAtmosphericMotes(2.0, "ZONE_B_GREAT_HALL");
  const bMotes = vfx.particles.filter((p) => p.isAtmosphericMote);
  assert.ok(bMotes.length > 0 && bMotes.length <= 28);
  assert.equal(bMotes[0].moteKind, "hall_dust");
  assert.ok(bMotes[0].b > bMotes[0].r, "ZONE_B hall dust motes must be cool silver-blue");

  vfx.particles.length = 0;
  vfx.updateAtmosphericMotes(2.0, "ZONE_D_DUNGEON");
  const dMotes = vfx.particles.filter((p) => p.isAtmosphericMote);
  assert.ok(dMotes.length > 0 && dMotes.length <= 28);
  assert.equal(dMotes[0].moteKind, "dungeon_ash");
  assert.ok(dMotes[0].vy > 0, "ZONE_D dungeon ash flecks must drift upward on subterranean thermal currents");
});

test("Cycle 09: Progressive 3D shield battle-damage (setShieldDamageRatio), 14+ shatter shards & clash grind sparks", async () => {
  const { InfinityBladeRenderer, buildShieldFractureEmissiveTexture } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify spiderweb hairline stress-fracture DataTexture
  const fracTex = buildShieldFractureEmissiveTexture(128);
  assert.equal(fracTex.image.width, 128);
  let brightCrackPx = 0;
  for (let i = 0; i < fracTex.image.data.length; i += 4) {
    if (fracTex.image.data[i] > 120) brightCrackPx++;
  }
  assert.ok(brightCrackPx > 400 && brightCrackPx < 9000, `Expected crisp spiderweb hairline cracks, got ${brightCrackPx} bright px`);

  // 2. Verify `vfx.spawnClashGrindSparks(worldMidpoint, clashBalance, dt)` showers tangential sparks & embers
  const vfx = new SlashTrailAndParticleSystem(null);
  vfx.spawnClashGrindSparks([0, 1.32, 0.05], 0.78, 0.032);
  const clashLances = vfx.particles.filter((p) => p.isClashSpark && p.mode === 2);
  const clashBallistic = vfx.particles.filter((p) => p.isClashSpark && p.mode === 0);
  const clashEmbers = vfx.particles.filter((p) => p.isClashEmber && p.mode === 4);
  assert.ok(clashLances.length >= 4, `Expected >= 4 tangential clash lance sparks, got ${clashLances.length}`);
  assert.ok(clashBallistic.length >= 4, `Expected >= 4 ballistic bouncing clash sparks, got ${clashBallistic.length}`);
  assert.ok(clashEmbers.length >= 2, `Expected >= 2 rising clash forge-embers, got ${clashEmbers.length}`);
  assert.ok(clashLances[0].b > 2.0, "Winning clashBalance (0.78) must shift grind sparks toward cyan-gold");

  // 3. Verify `renderer.setShieldDamageRatio(actorId, hpRatio)` across 1.0 -> 0.40 -> 0.15 -> 0.0 -> 1.0 repair!
  const sirisBuf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_01.glb"));
  const shdSteelBuf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/shd_01.glb"));
  const shdEnergyBuf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/shd_28.glb"));

  const sirisThree = await buildThreeAssetFromGLBBuffer(sirisBuf, "", "assets/models/equipment/siris_arm_01.glb");
  const shdSteelThree = await buildThreeAssetFromGLBBuffer(shdSteelBuf, "", "assets/models/equipment/shd_01.glb");
  const shdEnergyThree = await buildThreeAssetFromGLBBuffer(shdEnergyBuf, "", "assets/models/equipment/shd_28.glb");

  const sirisAsset = { parsed: parseGLB(sirisBuf), threeTemplate: sirisThree, url: "assets/models/equipment/siris_arm_01.glb" };
  const shdSteelAsset = { parsed: parseGLB(shdSteelBuf), threeTemplate: shdSteelThree, url: "assets/models/equipment/shd_01.glb" };
  const shdEnergyAsset = { parsed: parseGLB(shdEnergyBuf), threeTemplate: shdEnergyThree, url: "assets/models/equipment/shd_28.glb" };

  const siris = new GLTFInstance(sirisAsset);
  siris._assetRef = sirisAsset;
  siris.setTransform([0, 0, 1.15]);

  const shdSteel = new GLTFInstance(shdSteelAsset);
  shdSteel._assetRef = shdSteelAsset;

  const proto = InfinityBladeRenderer.prototype;
  const harness = {
    useThreePipeline: true,
    instances: new Set([siris]),
    assetCache: new Map([["siris", sirisAsset], ["shdSteel", shdSteelAsset], ["shdEnergy", shdEnergyAsset]]),
    vfx,
    elapsedTime: 0.35,
    flashPos: [0, 0, 0],
    flashColor: [0, 0, 0],
    _scratchShieldPos: [0, 0, 0],
    _shieldDamageState: new Map(),
    _ensureThreeObjectForInstance: proto._ensureThreeObjectForInstance,
    _syncThreeAttachmentForInstance: proto._syncThreeAttachmentForInstance,
    _resolveActorForShieldDamage: proto._resolveActorForShieldDamage,
    _applyShieldMaterialDamage: proto._applyShieldMaterialDamage,
    setShieldDamageRatio: proto.setShieldDamageRatio,
    _updateShieldBattleDamageVisuals: proto._updateShieldBattleDamageVisuals,
    triggerContactFlash: proto.triggerContactFlash,
  };

  harness._ensureThreeObjectForInstance(siris);
  siris.attachEquipment("shield", shdSteel);
  siris.updateMatrices();

  const getFirstShieldMat = (shdInst) => {
    let found = null;
    shdInst._threeRoot.traverse((o) => {
      if (!found && o.isMesh && o.material) found = Array.isArray(o.material) ? o.material[0] : o.material;
    });
    return found;
  };
  const origTemplateMat = (() => {
    let m = null;
    shdSteelThree.scene.traverse((o) => { if (!m && o.isMesh) m = o.material; });
    return m;
  })();
  const origRough = origTemplateMat.roughness;

  // Stage A: `< 0.50` -> hairline stress-fracture emissiveMap + battle-scuff roughness shift (without mutating cached template!)
  harness.setShieldDamageRatio("siris", 0.38);
  const dmgMat = getFirstShieldMat(shdSteel);
  assert.notEqual(dmgMat, origTemplateMat, "Shield mesh must clone material so cached template stays untouched");
  assert.equal(origTemplateMat.roughness, origRough, "Cached template material roughness must stay untouched");
  assert.ok(dmgMat.roughness > origRough + 0.05, `Expected battle-scuff roughness > ${origRough}, got ${dmgMat.roughness}`);
  assert.ok(dmgMat.emissiveMap, "Damaged shield (<0.50) must bind stress-fracture emissiveMap");
  assert.ok(dmgMat.emissive.r > 0.8 && dmgMat.emissive.g > 0.35, "Damaged forged shield must glow warm amber along hairline cracks");

  // Stage B: `< 0.25` -> critical amber/crimson fracture warning pulse
  harness.setShieldDamageRatio("siris", 0.14);
  assert.ok(dmgMat.emissive.r > 1.2 && dmgMat.emissive.r > dmgMat.emissive.g * 4.0, "Critical shield (<0.25) must pulse crimson-amber");
  assert.equal(shdSteel.shieldDamageState.critical, true);

  // Stage C: transition `> 0.0 -> 0.0` -> fires `vfx.spawnShieldShatterBurst(worldPos, false)` with >= 14 spinning 3D shards & bounce!
  vfx.particles.length = 0;
  vfx.shockwaves.length = 0;
  harness.setShieldDamageRatio("siris", 0.0);
  const steelShards = vfx.particles.filter((p) => p.isShieldShard && p.shardEnergy === false);
  assert.ok(steelShards.length >= 14, `Expected >= 14 spinning 3D splinter shards on shield shatter, got ${steelShards.length}`);
  assert.ok(steelShards[0].gravity < -8.0 && steelShards[0].bounce > 0.3, "3D shield shards must fall under gravity and bounce on floor");
  assert.equal(vfx.shockwaves.length, 1, "Shield shatter must emit radial ground shockwave");

  // Calling 0.0 again while already shattered must NOT double-fire shatter burst
  const countAfterFirstBreak = vfx.particles.length;
  harness.setShieldDamageRatio("siris", 0.0);
  assert.equal(vfx.particles.length, countAfterFirstBreak, "Repeated 0.0 calls must not re-fire shatter burst until repaired");

  // Stage D: Repair next fight (`hpRatio = 1.0`) -> cleanly restores pristine roughness, emissive & emissiveMap!
  harness.setShieldDamageRatio("siris", 1.0);
  assert.ok(Math.abs(dmgMat.roughness - origRough) < 1e-6, "Repaired shield must restore exact base roughness");
  assert.equal(dmgMat.emissiveMap, origTemplateMat.emissiveMap || null, "Repaired shield must clear temporary fracture emissiveMap");

  // Stage E: Verify Energy / Aegis shield (`shd_28.glb`) shatters with `isEnergy = true` cyan plasma shards!
  const shdEnergy = new GLTFInstance(shdEnergyAsset);
  shdEnergy._assetRef = shdEnergyAsset;
  siris.attachEquipment("shield", shdEnergy);
  siris.updateMatrices();
  vfx.particles.length = 0;
  harness.setShieldDamageRatio("siris", 0.30);
  harness.setShieldDamageRatio("siris", 0.0);
  const energyShards = vfx.particles.filter((p) => p.isShieldShard && p.shardEnergy === true);
  assert.ok(energyShards.length >= 14, `Expected >= 14 spinning Aegis energy shards for shd_28, got ${energyShards.length}`);
  assert.ok(energyShards[0].b > energyShards[0].r * 2.5, "Energy shield shards must glow bright Aegis cyan");
});

test("Cycle 10: Generational Bloodline Atmospheres (setBloodlineAtmosphere, >=0.28 shadow readability & Blood-Eclipse lightning)", async () => {
  const { InfinityBladeRenderer, computeBloodlineAtmosphereProfile } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify all 5 generational profiles & `(bl - 1) % 4` cycling + `>= 0.28` shadow/ambient readability floor!
  const pPrologue = computeBloodlineAtmosphereProfile(0, "ZONE_C_THRONE_PEAK");
  const pBL1 = computeBloodlineAtmosphereProfile(1, "ZONE_A_EXTERIOR");
  const pBL2 = computeBloodlineAtmosphereProfile(2, "ZONE_A_EXTERIOR");
  const pBL3 = computeBloodlineAtmosphereProfile(3, "ZONE_C_THRONE_PEAK");
  const pBL4 = computeBloodlineAtmosphereProfile(4, "ZONE_A_EXTERIOR");
  const pBL5 = computeBloodlineAtmosphereProfile(5, "ZONE_A_EXTERIOR");
  const pNeg1 = computeBloodlineAtmosphereProfile(-1, "ZONE_C_THRONE_PEAK");
  const pNeg10Dungeon = computeBloodlineAtmosphereProfile(-10, "ZONE_D_DUNGEON_SCIFI");

  assert.equal(pPrologue.presetId, "GOLDEN_STORM_BREAK");
  assert.equal(pBL1.presetId, "GOLDEN_STORM_BREAK");
  assert.equal(pBL2.presetId, "CRIMSON_DUSK");
  assert.equal(pBL2.sunHex, 0xffa860, "Bloodline 2 must use 0xffa860 Amber-Crimson Dusk key light");
  assert.ok(pBL2.sunColorRGB[0] > pBL2.sunColorRGB[2] * 2.0, "Bloodline 2 sun must be warm golden-crimson");

  assert.equal(pBL3.presetId, "SILVER_MOONLIGHT_TEMPEST");
  assert.ok(pBL3.sunColorRGB[2] > pBL3.sunColorRGB[0] * 1.4, "Bloodline 3 moonlight must be silver-blue");

  assert.equal(pBL4.presetId, "HIGH_GOLD_ZENITH");
  assert.equal(pBL5.presetId, "GOLDEN_STORM_BREAK", "Bloodline 5 must cycle `(5-1)%4 === 0` back to Golden Storm-Break");

  assert.equal(pNeg1.presetId, "BLOOD_ECLIPSE");
  assert.equal(pNeg1.heightenedEclipseLightning, true);
  assert.ok(pNeg1.lightningCooldownRange[1] < 8.0, "Blood-Eclipse must tighten distant lightning cadence");
  assert.ok(pNeg1.rimColorRGB[0] > pNeg1.rimColorRGB[1] * 2.5, "Blood-Eclipse must cast crimson eclipse rim light");

  for (const prof of [pPrologue, pBL1, pBL2, pBL3, pBL4, pBL5, pNeg1, pNeg10Dungeon]) {
    assert.ok(
      prof.ambientReadability >= 0.28,
      `Preset ${prof.presetId} (${prof.zoneId}) violated >=0.28 readability floor: ${prof.ambientReadability}`
    );
  }

  // 2. Verify `renderer.setBloodlineAtmosphere(bloodlineNum, zoneId)` updates Three.js lights, fog & heightened ZONE_C lightning!
  const proto = InfinityBladeRenderer.prototype;
  const mockRenderer = {
    useThreePipeline: true,
    activeZone: ZONE_PALETTES.ZONE_A,
    postFX: { bloomThreshold: 0.8, bloomIntensity: 0.4 },
    _bloodlineNum: 1,
    bloodlineAtmosphere: pBL1,
    _lightningCooldown: 14.0,
    _lightningAge: -1.0,
    _lightningDuration: 0.44,
    stormLightningPulse: 0.0,
    sunLight: new THREE.DirectionalLight(0xffffff, 1.0),
    hemiLight: new THREE.HemisphereLight(0xffffff, 0x000000, 1.0),
    rimDirLight: new THREE.DirectionalLight(0xffffff, 1.0),
    threeScene: { fog: new THREE.FogExp2(0x000000, 0.01) },
    setBloodlineAtmosphere: proto.setBloodlineAtmosphere,
    _stepStormLightning: proto._stepStormLightning,
  };

  const appliedEclipse = mockRenderer.setBloodlineAtmosphere(-3, "ZONE_C_THRONE_PEAK");
  assert.equal(appliedEclipse.presetId, "BLOOD_ECLIPSE");
  assert.equal(mockRenderer.activeZone.id, "ZONE_C");
  assert.ok(mockRenderer._lightningCooldown <= 7.6, "Blood-Eclipse must clamp lightning cooldown into heightened [4.2..7.6s] band");
  assert.ok(mockRenderer.sunLight.color.r > mockRenderer.sunLight.color.b * 2.0, "Three.js sunLight must shift to crimson eclipse");

  // Verify ZONE_C fires storm lightning during Blood-Eclipse!
  mockRenderer._lightningCooldown = 0.05;
  const pulse = mockRenderer._stepStormLightning(0.06, "ZONE_C");
  assert.ok(pulse > 0.0, "ZONE_C Throne Peak must trigger distant eclipse lightning when bloodline < 0");
});

test("Cycle 11: Citadel micro-relief PBR textures & 50-Room / 28-Titan / 9-Armor GPU zero-leak endurance gate (getResourceTelemetry)", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify exact 73 .webp texture count preserved & Citadel hero normal maps exist with non-empty byte sizes
  const texDir = path.join(WORKSPACE, "public/assets/textures");
  const webpFiles = fs.readdirSync(texDir).filter((f) => f.endsWith(".webp"));
  assert.equal(webpFiles.length, 73, `Expected exact 73 .webp texture count, got ${webpFiles.length}`);
  for (const heroTex of [
    "env_bricks_albedo.webp",
    "env_bricks_normal.webp",
    "env_bricks_orm.webp",
    "env_vault_plaster_albedo.webp",
    "env_vault_plaster_normal.webp",
    "env_vault_plaster_orm.webp",
    "mat_royal_gold_filigree_albedo.webp",
    "mat_royal_gold_filigree_normal.webp",
    "mat_royal_gold_filigree_orm.webp",
  ]) {
    const st = fs.statSync(path.join(texDir, heroTex));
    assert.ok(st.size > 12000, `Expected high-detail micro-relief texture ${heroTex} > 12KB, got ${st.size}B`);
  }

  // 2. Build real headless Three.js renderer and preload all 22 arenas, 28 Titans, 9 Siris Armors, gear & props
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true });
  const initialTel = renderer.getResourceTelemetry();
  assert.equal(initialTel.activeArenaMeshes, 0);
  assert.equal(initialTel.activeActorMeshes, 0);
  assert.equal(initialTel.clonedMaterials, 0);
  assert.equal(initialTel.disposedCount, 0);

  const arenasDir = path.join(WORKSPACE, "public/assets/models/arenas");
  const arenaFiles = fs.readdirSync(arenasDir).filter((f) => f.endsWith(".glb")).sort();
  assert.equal(arenaFiles.length, 22, `Expected 22 arena GLBs, got ${arenaFiles.length}`);

  const loadCached = async (relPath) => {
    const abs = path.join(WORKSPACE, "public", relPath);
    if (renderer.assetCache.has(relPath)) return renderer.assetCache.get(relPath);
    const buf = fs.readFileSync(abs);
    return renderer.loadGLBFromArrayBuffer(relPath, buf);
  };

  const titanRels = Array.from({ length: 28 }, (_, i) => `assets/models/characters/titan_${String(i + 1).padStart(2, "0")}.glb`);
  const armorRels = Array.from({ length: 9 }, (_, i) => `assets/models/equipment/siris_arm_${String(i + 1).padStart(2, "0")}.glb`);
  const weaponRels = [
    "assets/models/equipment/wpn_01.glb",
    "assets/models/equipment/wpn_09.glb",
    "assets/models/equipment/wpn_43.glb",
    "assets/models/equipment/wpn_giant_club.glb",
  ];
  const shieldRels = [
    "assets/models/equipment/shd_01.glb",
    "assets/models/equipment/shd_12.glb",
    "assets/models/equipment/shd_25.glb",
    "assets/models/equipment/shd_28.glb",
  ];
  const helmRels = [
    "assets/models/equipment/hlm_01.glb",
    "assets/models/equipment/hlm_23.glb",
    "assets/models/equipment/hlm_26.glb",
  ];
  const propRels = [
    "assets/models/props/prop_chest_wooden.glb",
    "assets/models/props/prop_chest_ornate.glb",
    "assets/models/props/prop_potion_vial.glb",
    "assets/models/props/prop_gold_bag.glb",
    "assets/models/props/prop_obelisk.glb",
  ];

  // Run 50 consecutive Room swaps cycling all 22 Arenas, all 28 Titans, all 9 Siris Armors, shield fractures & hot-swaps!
  let maxArenaMeshes = 0;
  let maxActorMeshes = 0;
  let maxClonedMatsInRoom = 0;
  let room10Snapshot = null;

  for (let roomIdx = 0; roomIdx < 50; roomIdx++) {
    renderer.clearScene();
    const afterClear = renderer.getResourceTelemetry();
    assert.equal(afterClear.activeArenaMeshes, 0, `Room ${roomIdx} clearScene must leave 0 activeArenaMeshes`);
    assert.equal(afterClear.activeActorMeshes, 0, `Room ${roomIdx} clearScene must leave 0 activeActorMeshes`);
    assert.equal(afterClear.clonedMaterials, 0, `Room ${roomIdx} clearScene must dispose all clonedMaterials`);

    const arenaRel = `assets/models/arenas/${arenaFiles[roomIdx % arenaFiles.length]}`;
    const titanRel = titanRels[roomIdx % titanRels.length];
    const armorRel = armorRels[roomIdx % armorRels.length];
    const wpnRel = weaponRels[roomIdx % weaponRels.length];
    const shdRelA = shieldRels[roomIdx % shieldRels.length];
    const shdRelB = shieldRels[(roomIdx + 1) % shieldRels.length];
    const hlmRel = helmRels[roomIdx % helmRels.length];
    const propRelA = propRels[roomIdx % propRels.length];
    const propRelB = propRels[(roomIdx + 2) % propRels.length];

    const [arenaAsset, titanAsset, armorAsset, wpnAsset, shdAssetA, shdAssetB, hlmAsset, propAssetA, propAssetB] =
      await Promise.all([
        loadCached(arenaRel),
        loadCached(titanRel),
        loadCached(armorRel),
        loadCached(wpnRel),
        loadCached(shdRelA),
        loadCached(shdRelB),
        loadCached(hlmRel),
        loadCached(propRelA),
        loadCached(propRelB),
      ]);

    const arenaInst = renderer.spawnInstance(arenaAsset);
    arenaInst.setTransform([0, 0, 0]);
    const propInstA = renderer.spawnInstance(propAssetA);
    propInstA.setTransform([-1.5, 0, 0.5]);
    const propInstB = renderer.spawnInstance(propAssetB);
    propInstB.setTransform([1.5, 0, 0.5]);

    const siris = renderer.spawnInstance(armorAsset);
    siris.setTransform([0, 0, 1.4]);
    siris.attachEquipment("weapon", new GLTFInstance(wpnAsset));
    siris.attachEquipment("shield", new GLTFInstance(shdAssetA));
    siris.attachEquipment("helmet", new GLTFInstance(hlmAsset));

    const titan = renderer.spawnInstance(titanAsset);
    titan.setTransform([0, 0, -1.8]);
    titan.attachEquipment("weapon", new GLTFInstance(wpnAsset));
    if (roomIdx % 3 === 0) {
      titan.attachEquipment("offhand", new GLTFInstance(wpnAsset));
    }

    // Trigger shield fracture (<0.50) to force per-instance material cloning (`ibShieldMatCloned`)
    renderer.setShieldDamageRatio("siris", 0.22);
    renderer.vfx.pushBladeSample(`slash_${roomIdx}`, [0, 1.0, 1.0], [0.4, 1.8, 0.8], roomIdx * 0.1, "physical");
    renderer.vfx.pushBladeSample(`slash_${roomIdx}`, [0.2, 1.1, 1.0], [0.7, 1.6, 0.7], roomIdx * 0.1 + 0.016, "physical");
    renderer.renderFrame(0.016);

    const midTel = renderer.getResourceTelemetry();
    assert.ok(midTel.activeArenaMeshes > 0, "Spawned arena + props must report > 0 activeArenaMeshes");
    assert.ok(midTel.activeActorMeshes >= 5, "Spawned Siris + Titan + gear must report >= 5 activeActorMeshes");
    assert.ok(midTel.clonedMaterials >= 1, "Fractured shield (<0.50) must track >= 1 clonedMaterial");

    maxArenaMeshes = Math.max(maxArenaMeshes, midTel.activeArenaMeshes);
    maxActorMeshes = Math.max(maxActorMeshes, midTel.activeActorMeshes);
    maxClonedMatsInRoom = Math.max(maxClonedMatsInRoom, midTel.clonedMaterials);

    // Hot-swap Siris shield in-room & loot a world prop -> must immediately dispose replaced shield's cloned material!
    const disposedBeforeSwap = midTel.disposedCount;
    siris.attachEquipment("shield", new GLTFInstance(shdAssetB));
    renderer.removeInstance(propInstA);
    renderer.renderFrame(0.016);

    const afterSwapTel = renderer.getResourceTelemetry();
    assert.equal(afterSwapTel.clonedMaterials, 0, "Hot-swapping damaged shield must immediately dispose its cloned materials");
    assert.ok(afterSwapTel.disposedCount > disposedBeforeSwap, "Hot-swapping damaged shield must increment disposedCount");

    // Re-damage new shield before leaving room to verify clearScene() also disposes cloned materials + skeletons!
    renderer.setShieldDamageRatio("siris", 0.18);
    assert.ok(renderer.getResourceTelemetry().clonedMaterials >= 1);

    if (roomIdx === 9) {
      room10Snapshot = renderer.getResourceTelemetry();
    }
  }

  // Final teardown after 50 rooms x 28 Titans x 9 Armors
  renderer.clearScene();
  const finalTel = renderer.getResourceTelemetry();
  assert.equal(finalTel.activeArenaMeshes, 0);
  assert.equal(finalTel.activeActorMeshes, 0);
  assert.equal(finalTel.clonedMaterials, 0);
  assert.equal(finalTel.activeRibbonMeshes, 0);
  assert.ok(finalTel.disposedCount >= 200, `Expected >= 200 disposed transient GPU resources across 50 rooms, got ${finalTel.disposedCount}`);
  assert.ok(maxArenaMeshes < 450, `Expected bounded single-room arena mesh count < 450, got ${maxArenaMeshes}`);
  assert.ok(maxActorMeshes < 120, `Expected bounded 2-actor mesh count < 120, got ${maxActorMeshes}`);
  assert.ok(maxClonedMatsInRoom <= 24, `Expected bounded per-room clonedMaterials <= 24, got ${maxClonedMatsInRoom}`);
  assert.ok(room10Snapshot && finalTel.disposedCount > room10Snapshot.disposedCount * 4, "disposedCount must advance steadily across all 50 rooms");

  // 3. Verify ZERO shared `.glb` cache template corruption across all cached assets!
  let checkedTemplateMeshes = 0;
  for (const [key, asset] of renderer.assetCache.entries()) {
    asset.threeTemplate.scene.traverse((obj) => {
      if (obj.isMesh) {
        checkedTemplateMeshes++;
        assert.equal(obj.geometry.userData?.ibSharedTemplate, true, `Cached template geometry in ${key} must keep ibSharedTemplate`);
        assert.notEqual(obj.geometry.userData?._ibDisposed, true, `Cached template geometry in ${key} must NEVER be disposed`);
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          assert.equal(m.userData?.ibSharedTemplate, true, `Cached template material in ${key} must keep ibSharedTemplate`);
          assert.notEqual(m.userData?._ibDisposed, true, `Cached template material in ${key} must NEVER be disposed`);
        }
      }
      if (obj.isSkinnedMesh && obj.skeleton) {
        assert.equal(obj.skeleton._ibSharedTemplate, true, `Cached template skeleton in ${key} must keep _ibSharedTemplate`);
      }
    });
  }
  assert.ok(checkedTemplateMeshes >= 65, `Expected >= 65 cached template meshes verified intact, got ${checkedTemplateMeshes}`);
  renderer.dispose();
});

test("Cycle 12: NODE_14A Pangean rune conduits, NODE_18 QIP cryo-stasis pods & ARENA_COLISEUM gladiator standards (<45k tris)", async () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "public/assets/data/castle_nodes.json"), "utf8"));
  const nodes = catalog.nodes;
  assert.equal(Object.keys(nodes).length, 22);

  const countParsedTris = (parsed) => {
    let tris = 0;
    for (const m of parsed.meshes || []) {
      for (const p of m.primitives || []) {
        const cnt = p.indices ? p.indices.length : (p.attributes?.POSITION?.count || 0);
        tris += Math.floor(cnt / 3);
      }
    }
    return tris;
  };

  for (const [nodeId, spec] of Object.entries(nodes)) {
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", spec.modelPath));
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const tris = countParsedTris(parsed);
    assert.ok(tris >= 25000 && tris < 45000, `${nodeId} (${spec.modelPath}) tris out of [25k, 45k) budget: ${tris}`);
    const mats = new Set((parsed.materials || []).map((m) => m.name));

    if (nodeId === "NODE_14A") {
      for (const req of ["aegis_cyan_glow", "brazier_ember", "royal_gold", "obsidian_matte"]) {
        assert.ok(mats.has(req), `NODE_14A must include Pangean rune & Soul-Cell conduit material '${req}'`);
      }
    } else if (nodeId === "NODE_18") {
      for (const req of ["bio_emerald_cyan_core", "cloning_vat_green", "scifi_silver_metal", "aegis_cyan_glow"]) {
        assert.ok(mats.has(req), `NODE_18 must include QIP cryo-stasis pod & conduit material '${req}'`);
      }
    } else if (nodeId === "ARENA_COLISEUM") {
      for (const req of ["coliseum_arena_sand", "crimson_banner", "royal_gold", "forged_iron"]) {
        assert.ok(mats.has(req), `ARENA_COLISEUM must include gladiator standard, spiked parapet & sand ring material '${req}'`);
      }
    }
  }
});

test("Cycle 13: 6-Element vfx.spawnElementalHitBurst (+ isResisted steel puff), dual-boot contact AO & Fresnel rim polish", async () => {
  const { upgradeToPhysicalMaterial, buildContactShadowTexture } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify Dual-Boot Grounded Contact Shadow DataTexture (zero border alpha + distinct left/right boot AO kernels)
  const contactTex = buildContactShadowTexture(128);
  assert.equal(contactTex.image.width, 128);
  const cd = contactTex.image.data;
  for (let i = 0; i < 128; i++) {
    assert.equal(cd[(0 * 128 + i) * 4 + 3], 0, "Contact shadow top border alpha must be 0");
    assert.equal(cd[(127 * 128 + i) * 4 + 3], 0, "Contact shadow bottom border alpha must be 0");
    assert.equal(cd[(i * 128 + 0) * 4 + 3], 0, "Contact shadow left border alpha must be 0");
    assert.equal(cd[(i * 128 + 127) * 4 + 3], 0, "Contact shadow right border alpha must be 0");
  }
  const leftBootAlpha = cd[(68 * 128 + 45) * 4 + 3];   // dx ~ -0.30, dy ~ +0.06
  const rightBootAlpha = cd[(60 * 128 + 83) * 4 + 3];  // dx ~ +0.30, dy ~ -0.06
  const midGapAlpha = cd[(64 * 128 + 64) * 4 + 3];     // center between boots
  assert.ok(leftBootAlpha > 195 && rightBootAlpha > 195, `Expected strong boot-sole AO > 195, got L=${leftBootAlpha}, R=${rightBootAlpha}`);
  assert.ok(leftBootAlpha > midGapAlpha, `Dual-boot sole kernel (${leftBootAlpha}) must be denser than inter-boot gap (${midGapAlpha})`);

  // 2. Verify grazing Fresnel silhouette rim polish on armored characters (and skipped on arenas)
  const knightArmorMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "mat_forged_steel", metalness: 0.90, roughness: 0.34 }),
    "assets/models/equipment/siris_arm_04.glb"
  );
  assert.equal(knightArmorMat.userData.ibFresnelRimPolish, true);
  assert.equal(knightArmorMat.clearcoat, 0.0, "Character armor must set clearcoat=0.0 to eliminate plastic whiteout glare");
  assert.ok(
    knightArmorMat.anisotropy >= 0.35 &&
      knightArmorMat.sheen >= 0.16 &&
      Math.abs(knightArmorMat.envMapIntensity - 0.78) < 1e-6,
    `Character armor PBR must enable anisotropy/sheen & clamped envMapIntensity=0.78, got cc=${knightArmorMat.clearcoat}, aniso=${knightArmorMat.anisotropy}, sheen=${knightArmorMat.sheen}, env=${knightArmorMat.envMapIntensity}`
  );

  // 3. Verify `vfx.spawnElementalHitBurst(worldPos, elementType, isResisted)` across all 6 canonical elements + resisted puff!
  const vfx = new SlashTrailAndParticleSystem(null);
  const expectedElements = ["FIRE", "ICE", "SHOCK", "POISON", "LIGHT", "DARK"];
  for (const elem of ["fire", "ice", "shock", "venom", "light", "dark"]) {
    vfx.particles.length = 0;
    vfx.spellConstructs.length = 0;
    const res = vfx.spawnElementalHitBurst([0, 1.28, -1.10], elem, false);
    assert.equal(res.isResisted, false);
    assert.ok(expectedElements.includes(res.elementType), `Unexpected normalized elementType ${res.elementType}`);
    assert.ok(res.spawnedCount >= 22, `Expected >= 22 elemental particles for ${elem}, got ${res.spawnedCount}`);
    assert.equal(vfx.particles.length, res.spawnedCount);
    assert.ok(vfx.particles.every((p) => p.isElementalHit && p.elementType === res.elementType && p.isResisted === false));
    if (res.elementType === "SHOCK") {
      assert.equal(vfx.spellConstructs.length, 1, "SHOCK hit burst must emit mini 3D zig-zag lightning_arc construct");
    }
    if (res.elementType === "ICE") {
      assert.ok(vfx.particles.some((p) => p.mode === 5), "ICE hit burst must emit spinning diamond frost shards");
    }
    if (res.elementType === "POISON") {
      assert.ok(vfx.particles[0].g > vfx.particles[0].r * 2.0, "POISON/VENOM hit burst must glow emerald-chartreuse");
    }
  }

  // Verify `isResisted === true` produces muted steel deflection puff (`0` bright elemental bloom or constructs!)
  vfx.particles.length = 0;
  vfx.spellConstructs.length = 0;
  vfx.shockwaves.length = 0;
  const resBlocked = vfx.spawnElementalHitBurst([0, 1.28, -1.10], "SHOCK", true);
  assert.equal(resBlocked.elementType, "SHOCK");
  assert.equal(resBlocked.isResisted, true);
  assert.equal(vfx.spellConstructs.length, 0, "Resisted elemental strike must NOT emit 3D lightning construct");
  assert.equal(vfx.shockwaves.length, 0, "Resisted elemental strike must NOT emit shockwave");
  assert.ok(vfx.particles.length >= 12 && vfx.particles.every((p) => p.isResistedPuff === true && p.r < 1.1 && p.g < 1.1 && p.b < 1.1));
});

test("Cycle 14: Distant Citadel spire skylines & misty mountains, NODE_03B 5-bay open Gothic colonnade (<45k tris) & <=0.11 clamped Fresnel rim", async () => {
  const { upgradeToPhysicalMaterial, MAX_FRESNEL_RIM_LINEAR } = await import("../public/js/engine/renderer_pbr.js");
  const { parseGLB } = await import("../public/js/engine/gltf_loader.js");

  // 1. Verify MAX_FRESNEL_RIM_LINEAR <= 0.11 & roughness-modulated shader clamp (`1.0 - roughnessFactor`, `min( vec3( 0.11 )`)
  assert.ok(MAX_FRESNEL_RIM_LINEAR <= 0.11, `Expected MAX_FRESNEL_RIM_LINEAR <= 0.11, got ${MAX_FRESNEL_RIM_LINEAR}`);
  const steelMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "mat_forged_steel", metalness: 0.88, roughness: 0.28 }),
    "assets/models/equipment/siris_arm_04.glb"
  );
  assert.equal(steelMat.userData.ibMaxFresnelRimLinear, 0.11);
  const mockShader = { fragmentShader: "void main() {\n#include <lights_fragment_end>\n}" };
  steelMat.onBeforeCompile(mockShader);
  assert.ok(mockShader.fragmentShader.includes("1.0 - roughnessFactor"), "Fresnel rim shader must modulate by (1.0 - roughnessFactor)");
  assert.ok(mockShader.fragmentShader.includes("min( vec3( 0.11 )"), "Fresnel rim shader must clamp additive contribution <= 0.11 linear");

  // 2. Verify all 7 exterior Citadel arenas include distant Cathedral spire & misty mountain materials within < 45k tris!
  const castleData = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "public/assets/data/castle_nodes.json"), "utf-8"));
  const spireNodes = ["NODE_01", "NODE_02", "NODE_03A", "NODE_03B", "NODE_04", "NODE_05", "NODE_08"];
  for (const nodeId of spireNodes) {
    const spec = castleData.nodes[nodeId];
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", spec.modelPath));
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    let tris = 0;
    for (const m of parsed.meshes || []) {
      for (const p of m.primitives || []) {
        tris += p.indices ? p.indices.length / 3 : p.vertexCount / 3;
      }
    }
    assert.ok(tris >= 25000 && tris < 45000, `${nodeId} tris out of [25k, 45k) budget: ${tris}`);
    const mats = new Set((parsed.materials || []).map((m) => m.name));
    for (const req of ["misty_distant_mountain", "distant_citadel_stone", "roof_slate"]) {
      assert.ok(mats.has(req), `${nodeId} must include distant Citadel spire & misty mountain material '${req}'`);
    }
    if (nodeId === "NODE_03B") {
      for (const req03b of ["vault_marble", "courtyard_stone", "brazier_ember"]) {
        assert.ok(mats.has(req03b), `NODE_03B open Gothic colonnade must include '${req03b}'`);
      }
    }
  }
});

test("Cycle 15: Open Gothic bridge parapet balustrades (NODE_01 & NODE_05 <45k tris) & renderer.animatePropOpen(propId, propType)", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");
  const { parseGLB } = await import("../public/js/engine/gltf_loader.js");

  // 1. Verify NODE_01 & NODE_05 include waist-high open Gothic bridge balustrades + distant spire & misty mountain materials (<45k tris)
  const castleData = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "public/assets/data/castle_nodes.json"), "utf-8"));
  for (const nodeId of ["NODE_01", "NODE_05"]) {
    const spec = castleData.nodes[nodeId];
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", spec.modelPath));
    const parsed = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    let tris = 0;
    for (const m of parsed.meshes || []) {
      for (const p of m.primitives || []) {
        tris += p.indices ? p.indices.length / 3 : p.vertexCount / 3;
      }
    }
    assert.ok(tris >= 25000 && tris < 45000, `${nodeId} tris out of [25k, 45k) ceiling: ${tris}`);
    const mats = new Set((parsed.materials || []).map((m) => m.name));
    for (const req of ["bridge_stone", "courtyard_stone", "misty_distant_mountain", "distant_citadel_stone", "roof_slate"]) {
      assert.ok(mats.has(req), `${nodeId} open bridge vista must include '${req}'`);
    }
  }

  // 2. Verify renderer.animatePropOpen(propInstanceId, propType) on both 'wooden' & 'ornate' 3D chests (instance + string ID)
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const loadPropAsset = async (relPath) => {
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", relPath));
    return renderer.loadGLBFromArrayBuffer(relPath, buf);
  };
  const [woodenChestAsset, ornateChestAsset] = await Promise.all([
    loadPropAsset("assets/models/props/prop_chest_wooden.glb"),
    loadPropAsset("assets/models/props/prop_chest_ornate.glb"),
  ]);

  const woodenInst = renderer.spawnInstance(woodenChestAsset);
  woodenInst.propId = "chest_01";
  woodenInst.setTransform([-4.6, 0.0, -1.8]);

  const resWood = renderer.animatePropOpen("chest_01", "wooden");
  assert.equal(resWood.animated, true);
  assert.equal(resWood.propType, "wooden");
  assert.equal(resWood.isOrnate, false);
  assert.equal(resWood.instanceMatched, true);
  assert.ok(resWood.lootParticlesSpawned >= 12, `Expected >= 12 chest loot particles on wooden chest open, got ${resWood.lootParticlesSpawned}`);

  // Step 36 frames (`0.60s`) and verify smooth hinge tilt & lift progression
  for (let f = 0; f < 36; f++) {
    renderer.renderFrame(1 / 60);
  }
  assert.equal(woodenInst.propOpenState.open, true);
  assert.equal(woodenInst.propOpenState.progress, 1.0);
  assert.ok(woodenInst.propOpenState.lidTiltRad < -0.20, `Expected settled open tilt < -0.20 rad, got ${woodenInst.propOpenState.lidTiltRad}`);
  assert.ok(woodenInst.position[1] > 0.015, `Expected settled reliquary lift > 0.015m, got ${woodenInst.position[1]}`);

  const ornateInst = renderer.spawnInstance(ornateChestAsset);
  ornateInst.propId = "chest_02";
  ornateInst.setTransform([-2.2, 0.054, -5.4]);
  const constructsBefore = renderer.vfx.spellConstructs.length;
  const resOrnate = renderer.animatePropOpen(ornateInst, "guarded_ornate");
  assert.equal(resOrnate.animated, true);
  assert.equal(resOrnate.propType, "ornate");
  assert.equal(resOrnate.isOrnate, true);
  assert.equal(resOrnate.instanceMatched, true);
  assert.ok(resOrnate.lootParticlesSpawned >= 12);
  assert.equal(renderer.vfx.spellConstructs.length, constructsBefore + 1, "Ornate reliquary chest must emit solar_pillar reliquary beam construct");

  renderer.clearScene();
  assert.equal(renderer.getResourceTelemetry().clonedMaterials, 0);
});

test("Cycle 16: Exterior rainwater puddle drop-ripples (vfx.updateRainwaterRipples <=10 at y=0.015m, ZONE_A only & zero GPU leaks)", async () => {
  const { InfinityBladeRenderer, buildRainwaterRippleTexture } = await import("../public/js/engine/renderer_pbr.js");
  const { MAX_RAINWATER_RIPPLES } = await import("../public/js/engine/vfx_trails.js");

  assert.equal(MAX_RAINWATER_RIPPLES, 10);

  // 1. Verify zero-border double-concentric capillary ring texture
  const rpTex = buildRainwaterRippleTexture(64);
  const d = rpTex.image.data;
  for (let i = 0; i < 64; i++) {
    assert.equal(d[(0 * 64 + i) * 4 + 3], 0, "Rain ripple top border alpha must be 0");
    assert.equal(d[(63 * 64 + i) * 4 + 3], 0, "Rain ripple bottom border alpha must be 0");
    assert.equal(d[(i * 64 + 0) * 4 + 3], 0, "Rain ripple left border alpha must be 0");
    assert.equal(d[(i * 64 + 63) * 4 + 3], 0, "Rain ripple right border alpha must be 0");
  }
  const outerCol = Math.round(31.5 + 0.80 * 31.5);
  assert.ok(d[(32 * 64 + outerCol) * 4 + 3] > 200, "Expected crisp outer capillary ring peak > 200");

  // 2. Verify ZONE_A spawning at y = 0.015m, hard cap <= 10, non-ZONE_A suppression, and clean expiration/teardown
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const vfx = renderer.vfx;

  // Non-exterior zones (`ZONE_B`, `ZONE_C`, `ZONE_D`, `ZONE_STORE_STORM`) must spawn 0 rainwater ripples
  for (const indoorZone of ["ZONE_B", "ZONE_C", "ZONE_D_DUNGEON", "ZONE_STORE_STORM"]) {
    assert.equal(vfx.updateRainwaterRipples(0.5, indoorZone), 0, `${indoorZone} must not spawn rainwater ripples`);
  }
  assert.equal(vfx.rainRipples.length, 0);

  // Step heavy dt bursts in ZONE_A (`NODE_02` exterior) -> must spawn ripples at y=0.015m and never exceed 10!
  renderer.setZoneByNode("NODE_02");
  for (let step = 0; step < 30; step++) {
    renderer.renderFrame(0.05);
    assert.ok(vfx.rainRipples.length <= 10, `Rainwater ripples exceeded <=10 cap: ${vfx.rainRipples.length}`);
  }
  assert.ok(vfx.rainRipples.length >= 4 && vfx.rainRipples.length <= 10, `Expected 4..10 active ripples in ZONE_A, got ${vfx.rainRipples.length}`);
  for (const rp of vfx.rainRipples) {
    assert.equal(rp.y, 0.015, `Rainwater ripple must lie at y=0.015m, got ${rp.y}`);
    assert.ok(rp.b > rp.r, "Rainwater ripple must have silver-cyan sky reflection tint");
  }

  // Switch to indoor Throne Room (`NODE_11` / `ZONE_C`) -> all ripples age out cleanly to 0 with 0 leaked cloned materials!
  renderer.setZoneByNode("NODE_11");
  for (let step = 0; step < 30; step++) {
    renderer.renderFrame(0.05);
  }
  assert.equal(vfx.rainRipples.length, 0, "All rainwater ripples must expire cleanly after leaving ZONE_A");
  renderer.clearScene();
  assert.equal(renderer.getResourceTelemetry().clonedMaterials, 0);
});

test("Cycle 17: 3D Boss Enrage Auras across all 4 palettes (RAGE_CRIMSON, HELIO_AEGIS, MECH_ARC, VOID_VIOLET), zero-leak reset & visual critic report", async () => {
  const { InfinityBladeRenderer, BOSS_ENRAGE_AURA_PALETTES } = await import("../public/js/engine/renderer_pbr.js");

  assert.deepEqual(
    Object.keys(BOSS_ENRAGE_AURA_PALETTES).sort(),
    ["HELIO_AEGIS", "MECH_ARC", "RAGE_CRIMSON", "VOID_VIOLET"]
  );

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const loadAsset = async (relPath) => {
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", relPath));
    return renderer.loadGLBFromArrayBuffer(relPath, buf);
  };
  const [sirisAsset, titanAsset] = await Promise.all([
    loadAsset("assets/models/equipment/siris_arm_01.glb"),
    loadAsset("assets/models/characters/titan_28.glb"),
  ]);

  const siris = renderer.spawnInstance(sirisAsset);
  siris.actorId = "siris";
  siris.setTransform([0, 0, 1.15]);

  const titan = renderer.spawnInstance(titanAsset);
  titan.actorId = "titan";
  titan.setTransform([0, 0, -1.35]);

  // 1. Exercise all 4 canonical Boss Enrage Aura palettes on 'titan'
  for (const palette of ["RAGE_CRIMSON", "HELIO_AEGIS", "MECH_ARC", "VOID_VIOLET"]) {
    renderer.vfx.particles.length = 0;
    renderer.vfx.spellConstructs.length = 0;
    const res = renderer.setBossEnrageAura("titan", 0.92, palette);
    assert.equal(res.active, true);
    assert.equal(res.palette, palette);
    assert.equal(res.actorMatched, true);

    for (let f = 0; f < 18; f++) {
      renderer.renderFrame(1 / 60);
    }
    const auraWisps = renderer.vfx.particles.filter((p) => p.isEnrageAura && p.auraPalette === palette);
    assert.ok(auraWisps.length >= 4 && auraWisps.length <= 24, `Expected 4..24 ${palette} enrage wisps, got ${auraWisps.length}`);
    assert.equal(titan.enrageAuraState.active, true);
    assert.equal(titan.enrageAuraState.palette, palette);

    if (palette === "MECH_ARC") {
      assert.ok(
        renderer.vfx.spellConstructs.some((c) => c.kind === "lightning_arc" && c.spellId === "mech_enrage_arc"),
        "MECH_ARC enrage aura must emit 3D chassis lightning_arc constructs"
      );
    }
  }

  // 2. Verify intensity === 0 cleanly resets enrage state & purges active aura wisps
  const offRes = renderer.setBossEnrageAura("titan", 0.0, "RAGE_CRIMSON");
  assert.equal(offRes.active, false);
  assert.equal(offRes.intensity, 0.0);
  assert.equal(titan.enrageAuraState.active, false);
  assert.equal(renderer.vfx.particles.filter((p) => p.isEnrageAura).length, 0);

  // 3. Re-enable enrage, then clearScene() -> must dispose 100% of cloned enrage materials (`0` GPU leaks!)
  renderer.setBossEnrageAura("titan", 1.0, "HELIO_AEGIS");
  renderer.renderFrame(1 / 60);
  assert.ok(renderer.getResourceTelemetry().clonedMaterials >= 1, "Active enrage pulse must clone per-actor materials without mutating shared templates");
  renderer.clearScene();
  const afterClear = renderer.getResourceTelemetry();
  assert.equal(afterClear.clonedMaterials, 0, "clearScene() must dispose all cloned enrage materials");
  assert.equal(afterClear.activeActorMeshes, 0);

  // 4. Verify `build/audits/iter_17_visual_critic_report.json` schema & `< 1.2%` highlight-clipping gate
  const criticPath = path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json");
  assert.ok(fs.existsSync(criticPath), "Expected iter_17_visual_critic_report.json to exist");
  const critic = JSON.parse(fs.readFileSync(criticPath, "utf-8"));
  assert.equal(critic.summary.sheetsAudited, 5);
  assert.equal(critic.summary.totalCellsAudited, 105);
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  assert.ok(critic.summary.maxSurfaceHighlightClipPct < 1.2);
  assert.ok(critic.topActionablePolishCandidatesCycles18To20.length >= 3);
});

test("Cycle 18: Store HERO/FULL_BODY zoom toggle (setStoreZoomMode), ZONE_D +10% midtone fill & Blind Visual Critic >= 83.5 mean / >= 80.0 Plate 03 gates", async () => {
  const {
    InfinityBladeRenderer,
    STORE_ZOOM_MODES,
    computeBloodlineAtmosphereProfile,
  } = await import("../public/js/engine/renderer_pbr.js");

  assert.equal(STORE_ZOOM_MODES.HERO, "HERO");
  assert.equal(STORE_ZOOM_MODES.FULL_BODY, "FULL_BODY");

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  renderer.setZoneByNode("STORE_PORTRAIT");
  renderer.camera.setState("STORE_PORTRAIT", { snap: true });

  // 1. Verify HERO waist-up vs FULL_BODY armor zoom modes
  const heroProf = renderer.setStoreZoomMode("HERO");
  assert.equal(heroProf.mode, "HERO");
  assert.equal(renderer.storeZoomMode, "HERO");
  renderer.renderFrame(1 / 60);
  const heroFov = renderer.threeCamera.fov;
  const heroZ = renderer.threeCamera.position.z;

  const fullProf = renderer.setStoreZoomMode("FULL_BODY");
  assert.equal(fullProf.mode, "FULL_BODY");
  assert.equal(renderer.storeZoomMode, "FULL_BODY");
  renderer.renderFrame(1 / 60);
  const fullFov = renderer.threeCamera.fov;
  const fullZ = renderer.threeCamera.position.z;

  assert.ok(heroFov < fullFov && heroZ < fullZ, `HERO zoom (${heroFov}deg, z=${heroZ}) must be tighter/closer than FULL_BODY (${fullFov}deg, z=${fullZ})`);

  // 2. Verify ZONE_D_DUNGEON +10% midtone vault fill lift preserves strong shadow readability
  const baseExteriorAtmo = computeBloodlineAtmosphereProfile(1, "ZONE_A");
  const dungeonAtmo = computeBloodlineAtmosphereProfile(1, "ZONE_D_DUNGEON");
  assert.ok(dungeonAtmo.ambientReadability >= 0.34, `Expected lifted ZONE_D_DUNGEON ambientReadability >= 0.34, got ${dungeonAtmo.ambientReadability}`);
  assert.ok(
    dungeonAtmo.studioFillIntensity >= baseExteriorAtmo.studioFillIntensity * 1.099,
    `Expected +10% lifted ZONE_D_DUNGEON studioFillIntensity (${dungeonAtmo.studioFillIntensity} vs ${baseExteriorAtmo.studioFillIntensity})`
  );

  // 3. Verify Cycle 18 Blind Visual Critic quantitative gates: overallMeanScore >= 83.5 & Plate 03 >= 80.0!
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));
  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 83.5,
    `Expected overallMeanQualityScore100 >= 83.5, got ${critic.summary.overallMeanQualityScore100}`
  );
  const plate03 = critic.goldVsLive4PlatesComparison.find((p) => p.plateIndex === 3);
  assert.ok(plate03, "Missing Plate 03 comparison entry");
  assert.ok(
    plate03.liveQualityScore100 >= 80.0,
    `Expected Plate 03 liveQualityScore100 >= 80.0, got ${plate03.liveQualityScore100}`
  );
  assert.ok(
    plate03.liveEdgeDensityPct >= 7.8,
    `Expected Plate 03 liveEdgeDensityPct >= 7.8%, got ${plate03.liveEdgeDensityPct}%`
  );
});

test("Cycle 19: Edge-to-edge 16:9 ZONE_STORE_STORM storm-cloud skybox & Blind Visual Critic >= 91.5 mean / >= 87.5 Plate 03 gates", async () => {
  const {
    InfinityBladeRenderer,
    buildStoreStormPanoramaTexture,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify seamless (`u = 0..1`) multi-octave Store Storm-Cloud DataTexture & widescreen cloud billow variance
  const stormTex = buildStoreStormPanoramaTexture(256, 128);
  assert.equal(stormTex.image.width, 256);
  assert.equal(stormTex.image.height, 128);
  const px = stormTex.image.data;

  let maxSeamDiff = 0;
  const horizonRow = 62;
  const leftWingVals = [];
  const rightWingVals = [];
  for (let y = 16; y < 112; y++) {
    const i0 = (y * 256 + 0) * 4;
    const iLast = (y * 256 + 255) * 4;
    maxSeamDiff = Math.max(maxSeamDiff, Math.abs(px[i0 + 2] - px[iLast + 2]));
  }
  for (let x = 16; x < 72; x++) leftWingVals.push(px[(horizonRow * 256 + x) * 4 + 2]);
  for (let x = 184; x < 240; x++) rightWingVals.push(px[(horizonRow * 256 + x) * 4 + 2]);
  const stdOf = (arr) => {
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((acc, v) => acc + (v - m) * (v - m), 0) / arr.length);
  };
  assert.ok(maxSeamDiff <= 10, `Expected seamless periodic wrap across u=0/1 on Store storm skybox, maxSeamDiff=${maxSeamDiff}`);
  assert.ok(stdOf(leftWingVals) >= 3.5, `Expected multi-octave cloud billow modulation on left sky wing, std=${stdOf(leftWingVals)}`);
  assert.ok(stdOf(rightWingVals) >= 3.5, `Expected multi-octave cloud billow modulation on right sky wing, std=${stdOf(rightWingVals)}`);

  // 2. Verify ZONE_STORE_STORM binds the dedicated multi-octave storm skybox immediately on frame 0
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  renderer.setZoneByNode("STORE_PORTRAIT");
  renderer.camera.setState("STORE_PORTRAIT", { snap: true });
  renderer.renderFrame(1 / 60);
  assert.equal(
    renderer.threeScene.background,
    renderer._storeStormBgTex,
    "ZONE_STORE_STORM must bind the dedicated widescreen multi-octave storm-cloud panorama texture"
  );
  assert.ok(
    renderer.threeScene.backgroundBlurriness <= 0.01,
    `Store storm-cloud skybox must keep crisp cloud-rim definition (blurriness <= 0.01, got ${renderer.threeScene.backgroundBlurriness})`
  );

  // 3. Verify Cycle 19 Blind Visual Critic gates: overallMeanQualityScore100 >= 91.5 & Plate 03 >= 87.5!
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));
  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 91.5,
    `Expected overallMeanQualityScore100 >= 91.5, got ${critic.summary.overallMeanQualityScore100}`
  );
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  const plate03 = critic.goldVsLive4PlatesComparison.find((p) => p.plateIndex === 3);
  assert.ok(plate03, "Missing Plate 03 comparison entry");
  assert.ok(
    plate03.liveQualityScore100 >= 87.5,
    `Expected Plate 03 liveQualityScore100 >= 87.5 with edge-to-edge 16:9 storm clouds, got ${plate03.liveQualityScore100}`
  );
});

test("Cycle 20: NODE_03B wet flagstone sunset puddle reflections, setTitanWeaponStage & All 4 Gold Plates >= 89.4 / >= 96.0 critic gates", async () => {
  const {
    InfinityBladeRenderer,
    TITAN_WEAPON_STAGES,
    upgradeToPhysicalMaterial,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify world-space wet flagstone rainwater puddle reflection shader on arena stone materials
  const stoneMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "courtyard_stone", metalness: 0.04, roughness: 0.82 }),
    "assets/models/arenas/node_03b_balcony_1.glb"
  );
  assert.equal(stoneMat.userData.ibWetFlagstonePuddles, true, "Arena stone must enable wet flagstone puddle specular reflections");

  // 2. Verify NODE_03B right-arch golden-hour directional sun orientation & setTitanWeaponStage (CLUB -> PILLAR -> UNARMED)
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  renderer.setZoneByNode("NODE_03B");
  assert.equal(renderer._activeNodeId, "NODE_03B");
  renderer.renderFrame(1 / 60);
  assert.ok(
    renderer.sunLight.position.x > 0 && renderer.sunLight.position.z < 0,
    `NODE_03B sunLight (${renderer.sunLight.position.toArray()}) must shine through the +X/-Z right colonnade arches`
  );

  assert.equal(TITAN_WEAPON_STAGES.CLUB, "CLUB");
  assert.equal(TITAN_WEAPON_STAGES.PILLAR, "PILLAR");
  assert.equal(TITAN_WEAPON_STAGES.UNARMED, "UNARMED");
  const mockWpnInst = { visible: true, scale: [1, 1, 1], _threeRoot: new THREE.Group() };
  const mockTitan = {
    visible: true,
    parsed: { skins: [{}] },
    _assetRef: { url: "assets/models/characters/titan_23.glb" },
    attachments: new Map([["weapon", { instance: mockWpnInst }]]),
    _slotThreeRoots: new Map([["weapon", mockWpnInst._threeRoot]]),
  };
  renderer.instances.add(mockTitan);
  assert.equal(renderer.setTitanWeaponStage("PILLAR"), "PILLAR");
  assert.equal(mockWpnInst.visible, true);
  assert.ok(Math.abs(mockWpnInst.scale[0] - 1.14) < 1e-5, "PILLAR stage must apply 1.14x heavy stone-pillar heft scale");
  assert.equal(renderer.setTitanWeaponStage("UNARMED"), "UNARMED");
  assert.equal(mockWpnInst.visible, false, "UNARMED stage must hide disarmed Giant weapon");
  assert.equal(mockWpnInst._threeRoot.visible, false);
  assert.equal(renderer.setTitanWeaponStage("CLUB"), "CLUB");
  assert.equal(mockWpnInst.visible, true);

  // 3. Verify Cycle 20 Blind Visual Critic gates: Plate 02 >= 90.0, ALL 4 Live Plates >= 89.4, overallMeanQualityScore100 >= 96.0!
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));
  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 96.0,
    `Expected overallMeanQualityScore100 >= 96.0, got ${critic.summary.overallMeanQualityScore100}`
  );
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  assert.ok(critic.summary.maxSurfaceHighlightClipPct <= 1.2);
  assert.equal(critic.goldVsLive4PlatesComparison.length, 4);

  for (const p of critic.goldVsLive4PlatesComparison) {
    assert.ok(
      p.liveQualityScore100 >= 89.4,
      `Expected Plate 0${p.plateIndex} (${p.liveCell}) liveQualityScore100 >= 89.4, got ${p.liveQualityScore100}`
    );
  }
  const plate02 = critic.goldVsLive4PlatesComparison.find((p) => p.plateIndex === 2);
  assert.ok(
    plate02.liveQualityScore100 >= 90.0,
    `Expected Plate 02 (NODE_03B Citadel Colonnade) liveQualityScore100 >= 90.0, got ${plate02.liveQualityScore100}`
  );
});

test("Cycle 21: Damascus steel (#5E646E) vs antiqued bronze (#B88D4C) Plate 03 (>= 95.5 / >= 96.8 critic) & 10,000-frame O(1) renderer endurance soak", async () => {
  const {
    InfinityBladeRenderer,
    BOSS_ENRAGE_AURA_PALETTES,
    upgradeToPhysicalMaterial,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify Damascus gunmetal-steel (`#5E646E`) vs antiqued-bronze (`#B88D4C`) two-tone upgrade on `siris_arm_04` & `hlm_26`
  const arm04Mat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "ashen_knight_forge_pbr", metalness: 1.0, roughness: 1.0 }),
    "assets/models/equipment/siris_arm_04.glb"
  );
  assert.equal(arm04Mat.userData.ibDamascusTwoTone, true, "siris_arm_04 must enable Damascus steel vs antiqued bronze two-tone shader");

  const hlmShellMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "hlm_26_Shell", color: 0xecf0f2, metalness: 0.88, roughness: 0.14 }),
    "assets/models/equipment/hlm_26.glb"
  );
  assert.ok(
    hlmShellMat.color.b > hlmShellMat.color.r && hlmShellMat.color.r < 0.25,
    `hlm_26_Shell must grade to cool Damascus gunmetal steel (#5E646E), got RGB=(${hlmShellMat.color.r.toFixed(3)}, ${hlmShellMat.color.g.toFixed(3)}, ${hlmShellMat.color.b.toFixed(3)})`
  );

  const hlmTrimMat = upgradeToPhysicalMaterial(
    new THREE.MeshStandardMaterial({ name: "hlm_26_Trim", color: 0xffd700, metalness: 0.92, roughness: 0.20 }),
    "assets/models/equipment/hlm_26.glb"
  );
  assert.ok(
    hlmTrimMat.color.r > hlmTrimMat.color.g && hlmTrimMat.color.g > hlmTrimMat.color.b && hlmTrimMat.color.r < 0.65,
    `hlm_26_Trim must grade to warm antiqued bronze-gold (#B88D4C), got RGB=(${hlmTrimMat.color.r.toFixed(3)}, ${hlmTrimMat.color.g.toFixed(3)}, ${hlmTrimMat.color.b.toFixed(3)})`
  );

  // 2. 10,000-Frame Continuous 60Hz Renderer Endurance Soak (cycling rooms, armors, particles, ripples, elemental bursts & boss enrage auras)
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const loadCached = async (relPath) => {
    if (renderer.assetCache.has(relPath)) return renderer.assetCache.get(relPath);
    return renderer.loadGLBFromArrayBuffer(relPath, fs.readFileSync(path.join(WORKSPACE, "public", relPath)));
  };

  const [arenaA, arenaC, arm01, arm04, titan07, wpn43, shd04, hlm26] = await Promise.all([
    loadCached("assets/models/arenas/node_03b_balcony_1.glb"),
    loadCached("assets/models/arenas/node_11_throne_room.glb"),
    loadCached("assets/models/equipment/siris_arm_01.glb"),
    loadCached("assets/models/equipment/siris_arm_04.glb"),
    loadCached("assets/models/characters/titan_07.glb"),
    loadCached("assets/models/equipment/wpn_43.glb"),
    loadCached("assets/models/equipment/shd_04.glb"),
    loadCached("assets/models/equipment/hlm_26.glb"),
  ]);

  const nodeCycle = ["NODE_03B", "NODE_11", "NODE_15", "STORE_PORTRAIT"];
  const elemCycle = ["fire", "ice", "shock", "poison", "light", "dark"];
  const auraKeys = Object.keys(BOSS_ENRAGE_AURA_PALETTES);

  const spawnDuelRoom = (swapIdx) => {
    renderer.clearScene();
    const nodeId = nodeCycle[swapIdx % nodeCycle.length];
    renderer.setZoneByNode(nodeId);
    renderer.camera.setState(nodeId === "STORE_PORTRAIT" ? "STORE_PORTRAIT" : "NEUTRAL_STANDOFF", { snap: true });
    const arenaInst = renderer.spawnInstance(swapIdx % 2 === 0 ? arenaA : arenaC);
    arenaInst.setTransform([0, 0, 0]);

    const siris = renderer.spawnInstance(swapIdx % 2 === 0 ? arm04 : arm01);
    siris.setTransform([0, 0, 1.15]);
    siris.attachEquipment("weapon", new GLTFInstance(wpn43));
    siris.attachEquipment("shield", new GLTFInstance(shd04));
    siris.attachEquipment("helmet", new GLTFInstance(hlm26));
    siris.playAnimation("Idle_Combat", { loop: true, crossFade: 0 });

    const titan = renderer.spawnInstance(titan07);
    titan.setTransform([0, 0, -1.15]);
    titan.attachEquipment("weapon", new GLTFInstance(wpn43));
    titan.playAnimation("Idle_Combat", { loop: true, crossFade: 0 });
  };

  spawnDuelRoom(0);
  let snap1000 = null;
  let snap5000 = null;
  let maxParticlesObserved = 0;
  let maxRipplesObserved = 0;
  let maxRibbonMeshesObserved = 0;
  let maxClonedMatsObserved = 0;

  for (let frame = 1; frame <= 10_000; frame++) {
    if (frame % 500 === 0 && frame < 10_000) {
      spawnDuelRoom(Math.floor(frame / 500));
    }
    if (frame % 45 < 4) {
      const t = frame * 0.016;
      const slashIdx = Math.floor(frame / 45);
      renderer.vfx.pushBladeSample(
        `trail_${slashIdx % 6}`,
        [Math.cos(t) * 0.4, 1.1, 0.8],
        [Math.cos(t) * 1.1, 1.5, 0.4],
        renderer.elapsedTime,
        slashIdx % 2 === 0 ? "infinity" : "physical"
      );
      if (frame % 45 === 0) {
        renderer.vfx.spawnParrySparks([0, 1.25, 0], [0, 0.4, 0.9], 18);
      }
    }
    if (frame % 90 === 0) {
      const elem = elemCycle[(frame / 90) % elemCycle.length];
      renderer.vfx.spawnElementalHitBurst([0, 1.3, -0.9], elem, 1.2, frame % 180 === 0);
      renderer.vfx.spawnGroundShockwave([0, 0.03, -0.5], [0.4, 0.85, 1.0], 1.8);
    }
    if (frame % 120 === 0) {
      const auraPal = auraKeys[(frame / 120) % auraKeys.length];
      renderer.setBossEnrageAura("titan", frame % 240 === 0 ? 0.0 : 0.95, auraPal);
      renderer.setShieldDamageRatio("player", (frame % 360) / 360);
    }

    renderer.renderFrame(1 / 60);

    maxParticlesObserved = Math.max(maxParticlesObserved, renderer.vfx.particles.length);
    maxRipplesObserved = Math.max(maxRipplesObserved, renderer.vfx.rainRipples.length);
    maxRibbonMeshesObserved = Math.max(maxRibbonMeshesObserved, renderer._ribbonMeshes.size);

    if (frame === 1_000) snap1000 = renderer.getResourceTelemetry();
    if (frame === 5_000) snap5000 = renderer.getResourceTelemetry();
    if (frame % 1_000 === 0) {
      const tel = renderer.getResourceTelemetry();
      maxClonedMatsObserved = Math.max(maxClonedMatsObserved, tel.clonedMaterials);
    }
  }

  const snap10000 = renderer.getResourceTelemetry();
  assert.ok(maxParticlesObserved > 0 && maxParticlesObserved <= 560, `Particles must stay O(1) bounded <= 560, got ${maxParticlesObserved}`);
  assert.ok(maxRipplesObserved > 0 && maxRipplesObserved <= 10, `Rainwater ripples must stay O(1) bounded <= 10, got ${maxRipplesObserved}`);
  assert.ok(maxRibbonMeshesObserved > 0 && maxRibbonMeshesObserved <= 8, `Ribbon meshes must stay O(1) bounded <= 8, got ${maxRibbonMeshesObserved}`);
  assert.ok(maxClonedMatsObserved <= 24, `Cloned materials must stay O(1) bounded <= 24, got ${maxClonedMatsObserved}`);
  assert.ok(
    Math.abs(snap10000.activeArenaMeshes - snap1000.activeArenaMeshes) <= 6 &&
      Math.abs(snap10000.activeActorMeshes - snap1000.activeActorMeshes) <= 6 &&
      Math.abs(snap5000.activeActorMeshes - snap1000.activeActorMeshes) <= 6,
    `Active mesh counts must stay O(1) flat across 10,000 frames: f1000=${JSON.stringify(snap1000)}, f10000=${JSON.stringify(snap10000)}`
  );

  renderer.clearScene();
  const afterSoakClear = renderer.getResourceTelemetry();
  assert.equal(afterSoakClear.activeArenaMeshes, 0, "Post-10k-soak clearScene must leave 0 activeArenaMeshes");
  assert.equal(afterSoakClear.activeActorMeshes, 0, "Post-10k-soak clearScene must leave 0 activeActorMeshes");
  assert.equal(afterSoakClear.clonedMaterials, 0, "Post-10k-soak clearScene must dispose 100% of clonedMaterials");

  // 3. Verify Blind Visual Critic gates: All 4 Plates >= 94.0, overallMeanQualityScore100 >= 96.5!
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));
  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 96.5,
    `Expected overallMeanQualityScore100 >= 96.5, got ${critic.summary.overallMeanQualityScore100}`
  );
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  assert.ok(critic.summary.maxSurfaceHighlightClipPct <= 1.2);
  for (const p of critic.goldVsLive4PlatesComparison) {
    assert.ok(
      p.liveQualityScore100 >= 94.0,
      `Expected Plate 0${p.plateIndex} liveQualityScore100 >= 94.0, got ${p.liveQualityScore100}`
    );
  }
  const plate03 = critic.goldVsLive4PlatesComparison.find((p) => p.plateIndex === 3);
  assert.ok(
    plate03.liveQualityScore100 >= 94.0,
    `Expected Plate 03 (dark forged steel vs antiqued bronze) liveQualityScore100 >= 94.0, got ${plate03.liveQualityScore100}`
  );
});

test("Cycle 22: 6-Element Sword-Slash Ribbon Tinting (setWeaponTrailElement) & dark forged steel Plate 03/04 visual realism gates", async () => {
  const {
    InfinityBladeRenderer,
    WEAPON_TRAIL_ELEMENT_PALETTES,
    resolveWeaponTrailElementPalette,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify all 6 canonical elemental weapon-trail palettes + DEFAULT forged steel-cyan
  for (const el of ["Fire", "Ice", "Shock", "Poison", "Light", "Dark"]) {
    const palTitle = WEAPON_TRAIL_ELEMENT_PALETTES[el];
    const palUpper = WEAPON_TRAIL_ELEMENT_PALETTES[el.toUpperCase()];
    assert.ok(palTitle && palUpper && palTitle.id === el.toUpperCase(), `Missing WEAPON_TRAIL_ELEMENT_PALETTES.${el}`);
    assert.equal(resolveWeaponTrailElementPalette(el).id, el.toUpperCase());
  }
  assert.equal(resolveWeaponTrailElementPalette(null).id, "DEFAULT");
  assert.equal(resolveWeaponTrailElementPalette("none").id, "DEFAULT");

  // 2. Verify live ribbon tinting, smooth width/alpha taper, enemy-trail isolation & zero GPU leaks across all 6 elements
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  assert.equal(renderer.getWeaponTrailElement(), "DEFAULT");

  const sampledEdgeColors = {};
  for (const el of ["FIRE", "ICE", "SHOCK", "POISON", "LIGHT", "DARK", "DEFAULT"]) {
    const ret = renderer.setWeaponTrailElement(el === "DEFAULT" ? null : el);
    assert.equal(ret, el);
    assert.equal(renderer.getWeaponTrailElement(), el);

    renderer.vfx.trails.clear();
    for (let s = 0; s < 5; s++) {
      const t = renderer.elapsedTime + 0.25 - (4 - s) * 0.042;
      renderer.vfx.pushBladeSample("player_sword", [s * 0.12, 1.0, 0.8], [s * 0.12, 1.8, 0.5], t, "physical");
      renderer.vfx.pushBladeSample("titan_sword", [-s * 0.12, 1.1, -0.8], [-s * 0.12, 1.9, -0.5], t, "physical");
    }
    renderer.elapsedTime += 0.25;
    renderer.renderFrame(1 / 60);

    const playerMesh = renderer._ribbonMeshes.get("player_sword");
    const titanMesh = renderer._ribbonMeshes.get("titan_sword");
    assert.ok(playerMesh && playerMesh.visible, `Player slash ribbon must be visible for element ${el}`);
    assert.ok(titanMesh && titanMesh.visible, `Titan slash ribbon must stay visible for element ${el}`);

    const colAttr = playerMesh.geometry.attributes.position && playerMesh.geometry.attributes.color;
    const posAttr = playerMesh.geometry.attributes.position;
    // Head sample (end of pts) vs older tail sample (index 2): verify width taper narrows toward tail!
    const stride = 3;
    const nPts = posAttr.count / stride;
    const widthAt = (idx) =>
      Math.hypot(
        posAttr.getX(idx * stride) - posAttr.getX(idx * stride + 2),
        posAttr.getY(idx * stride) - posAttr.getY(idx * stride + 2),
        posAttr.getZ(idx * stride) - posAttr.getZ(idx * stride + 2)
      );
    assert.ok(
      widthAt(2) < widthAt(nPts - 2),
      `Expected smooth tail width taper on ${el} ribbon: tailWidth=${widthAt(2)} vs headWidth=${widthAt(nPts - 2)}`
    );

    const headIdx = (nPts - 2) * stride;
    sampledEdgeColors[el] = [colAttr.getX(headIdx), colAttr.getY(headIdx), colAttr.getZ(headIdx)];
  }

  // Fire edge must be red-dominant (`R > B * 3`), Ice/Shock blue-dominant (`B > R * 1.5`), Poison green-dominant (`G > R * 1.8`)
  assert.ok(sampledEdgeColors.FIRE[0] > sampledEdgeColors.FIRE[2] * 3.0, `FIRE trail must be red-orange dominant: ${sampledEdgeColors.FIRE}`);
  assert.ok(sampledEdgeColors.ICE[2] > sampledEdgeColors.ICE[0] * 1.8, `ICE trail must be cyan-blue dominant: ${sampledEdgeColors.ICE}`);
  assert.ok(sampledEdgeColors.POISON[1] > sampledEdgeColors.POISON[0] * 1.8, `POISON trail must be venom-green dominant: ${sampledEdgeColors.POISON}`);
  assert.ok(sampledEdgeColors.DARK[2] > sampledEdgeColors.DARK[1] * 3.0, `DARK trail must be void-violet dominant: ${sampledEdgeColors.DARK}`);
  assert.ok(renderer._ribbonMeshes.size <= 8, "Elemental ribbon cycling must allocate 0 extra GPU meshes beyond pool");

  // 3. Verify Cycle 22 honest visual realism telemetry (Plate 03 dark forged steel meanLum <= 0.20, Plate 04 dark storm meanLum <= 0.325)
  const platesReport = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_13_gold_vs_live_4plates_report.json"), "utf-8"));
  assert.ok(platesReport.plates[2].meanLum <= 0.20, `Plate 03 meanLum (${platesReport.plates[2].meanLum}) must stay dark forged steel <= 0.20`);
  assert.ok(platesReport.plates[3].meanLum <= 0.325, `Plate 04 meanLum (${platesReport.plates[3].meanLum}) must preserve dark storm drama <= 0.325`);
});

test("Cycle 23: CAMERA_MOTION_SCALES, setReducedMotionScale (1.0 / 0.5 / 0.0 + prefers-reduced-motion) & Remastered 22-Arenas / 18-Cutscenes >= 96.7 critic gate", async () => {
  const {
    InfinityBladeRenderer,
    CAMERA_MOTION_SCALES,
    resolveSystemReducedMotionScale,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify exported canonical CAMERA_MOTION_SCALES = [1.0, 0.5, 0.0]
  assert.deepEqual(Array.from(CAMERA_MOTION_SCALES), [1.0, 0.5, 0.0]);

  // 2. Verify OS `prefers-reduced-motion: reduce` auto-defaults to 0.0 when unset, and restores cleanly
  const prevMatchMedia = globalThis.matchMedia;
  try {
    globalThis.matchMedia = (q) => ({ matches: String(q).includes("prefers-reduced-motion: reduce") });
    assert.equal(resolveSystemReducedMotionScale(), 0.0);
    const osReducedRenderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
    assert.equal(osReducedRenderer.getReducedMotionScale(), 0.0, "prefers-reduced-motion: reduce must default scale to 0.0");

    globalThis.matchMedia = () => ({ matches: false });
    assert.equal(resolveSystemReducedMotionScale(), 1.0);
    assert.equal(osReducedRenderer.getReducedMotionScale(), 1.0, "Unset reduced-motion must follow live OS media query");

    // Explicit override locks user preference even if OS query reports reduce
    globalThis.matchMedia = () => ({ matches: true });
    assert.equal(osReducedRenderer.setReducedMotionScale(0.5), 0.5);
    assert.equal(osReducedRenderer.getReducedMotionScale(), 0.5);
    // Resetting with null restores OS auto-detection
    assert.equal(osReducedRenderer.setReducedMotionScale(null), 0.0);
  } finally {
    globalThis.matchMedia = prevMatchMedia;
  }

  // 3. Verify camera impact punch (FOV kick + look/roll/trauma shake), lightning flash, and contact flash scale cleanly across 1.0, 0.5, 0.0
  const measureMotionAtScale = (scale) => {
    const r = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
    r.setZoneByNode("NODE_01");
    r.camera.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
    r.renderFrame(1 / 60);
    const restFov = r.camera.fovSpring.value;
    const restEyeX = r.camera.eye[0];
    const restEyeY = r.camera.eye[1];

    assert.equal(r.setReducedMotionScale(scale), scale);
    r.camera.triggerImpactPunch({ kind: "finisher", slashVector: [1, 0.5], finisherTier: "ULTRA", strength: 1.4 });
    r.triggerStormLightning(0.44);
    r.triggerContactFlash([0, 1.3, 0.5], 4.5, 3.2, 1.4);
    const flashPeak = Math.max(r.flashColor[0], r.flashColor[1], r.flashColor[2]);

    r.renderFrame(1 / 60);
    const pulse = r.stormLightningPulse;
    const fovKick = Math.abs(r.camera.fovSpring.value - restFov);
    const eyeDisp = Math.hypot(r.camera.eye[0] - restEyeX, r.camera.eye[1] - restEyeY);
    const trauma = r.camera.trauma;
    return { fovKick, eyeDisp, trauma, pulse, flashPeak };
  };

  const m100 = measureMotionAtScale(1.0);
  const m050 = measureMotionAtScale(0.5);
  const m000 = measureMotionAtScale(0.0);

  // Full motion (1.0) produces strong FOV punch, camera shake, storm lightning & contact flash
  assert.ok(m100.fovKick > 0.25, `Expected full-motion fovKick > 0.25, got ${m100.fovKick}`);
  assert.ok(m100.trauma > 0.15, `Expected full-motion trauma > 0.15, got ${m100.trauma}`);
  assert.ok(m100.pulse > 0.03, `Expected full-motion stormLightningPulse > 0.03, got ${m100.pulse}`);
  assert.ok(m100.flashPeak > 4.0, `Expected full-motion flashPeak > 4.0, got ${m100.flashPeak}`);
  // Half motion (0.5) scales FOV kick, trauma, lightning pulse & contact flash by ~50%
  assert.ok(Math.abs(m050.fovKick - m100.fovKick * 0.5) < 0.02, `Expected 50% FOV kick: 0.5=${m050.fovKick}, 1.0=${m100.fovKick}`);
  assert.ok(Math.abs(m050.pulse - m100.pulse * 0.5) < 1e-4, `Expected 50% lightning pulse: 0.5=${m050.pulse}, 1.0=${m100.pulse}`);
  assert.ok(Math.abs(m050.flashPeak - m100.flashPeak * 0.5) < 1e-4, `Expected 50% contact flash: 0.5=${m050.flashPeak}, 1.0=${m100.flashPeak}`);
  assert.ok(m050.trauma < m100.trauma * 0.65, `Expected scaled trauma at 0.5: ${m050.trauma} vs ${m100.trauma}`);
  // Zero motion (0.0) eliminates 100% of camera shake, hit-punch FOV kick, lightning flashes & contact flashes!
  assert.ok(m000.fovKick < 1e-6, `Expected 0 FOV kick at scale 0.0, got ${m000.fovKick}`);
  assert.ok(m000.eyeDisp < 1e-6, `Expected 0 eye shake displacement at scale 0.0, got ${m000.eyeDisp}`);
  assert.equal(m000.trauma, 0);
  assert.equal(m000.pulse, 0);
  assert.equal(m000.flashPeak, 0);

  // 4. Verify Blind Perceptual Critic overallMeanQualityScore100 >= 96.7 / 100 across all 5 sheets (remastered 22-arenas & 18-cutscenes)
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));
  assert.equal(critic.cycle, 23);
  assert.ok(
    critic.summary.overallMeanQualityScore100 >= 96.7,
    `Expected Cycle 23 overallMeanQualityScore100 >= 96.7, got ${critic.summary.overallMeanQualityScore100}`
  );
  assert.equal(critic.summary.allCellsPassHighlightClipGate, true);
  assert.ok(critic.summary.maxSurfaceHighlightClipPct <= 1.2);
});

test("Cycle 24: Diegetic 3D Back Scabbard Throat/Baldric Bracket on ChestMount across EXPLORATION -> Draw_Unsheathe -> COMBAT -> Sheathe_Stow -> clearScene()", async () => {
  const {
    InfinityBladeRenderer,
    BACK_SCABBARD_STOW_OFFSET,
    BACK_SCABBARD_STOW_ANGLE_RAD,
  } = await import("../public/js/engine/renderer_pbr.js");
  const { GLTFInstance } = await import("../public/js/engine/gltf_loader.js");

  assert.deepEqual(Array.from(BACK_SCABBARD_STOW_OFFSET), [-0.14, 0.28, -0.225]);
  assert.equal(BACK_SCABBARD_STOW_ANGLE_RAD, -2.52);

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  await renderer.loadGLBFromArrayBuffer(
    "assets/models/characters/forge_shared_clips.glb",
    fs.readFileSync(path.join(WORKSPACE, "public/assets/models/characters/forge_shared_clips.glb"))
  );
  renderer.sharedClipsParsed = renderer.assetCache.get("assets/models/characters/forge_shared_clips.glb").parsed;

  const [arm04, wpn43, shd04, hlm26] = await Promise.all([
    renderer.loadGLBFromArrayBuffer(
      "assets/models/equipment/siris_arm_04.glb",
      fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_04.glb"))
    ),
    renderer.loadGLBFromArrayBuffer(
      "assets/models/equipment/wpn_43.glb",
      fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/wpn_43.glb"))
    ),
    renderer.loadGLBFromArrayBuffer(
      "assets/models/equipment/shd_04.glb",
      fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/shd_04.glb"))
    ),
    renderer.loadGLBFromArrayBuffer(
      "assets/models/equipment/hlm_26.glb",
      fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/hlm_26.glb"))
    ),
  ]);

  const siris = renderer.spawnInstance(arm04);
  siris.actorId = "player";
  siris.setTransform([0, 0, 1.4]);
  const wpnInst = new GLTFInstance(wpn43);
  const origRootT = new Float32Array(wpnInst.localTranslations[0]);
  const origRootR = new Float32Array(wpnInst.localRotations[0]);
  siris.attachEquipment("weapon", wpnInst);
  siris.attachEquipment("shield", new GLTFInstance(shd04));
  siris.attachEquipment("helmet", new GLTFInstance(hlm26));

  const chestNodeIdx =
    siris.nodeNameMap?.get("ChestMount") ??
    siris.nodeNameMap?.get("Chest") ??
    siris.resolveBoneNode("ChestMount", 3);

  const setWeaponStowedOnBack = (stowed, smoothTransferSec = 0) => {
    if (stowed) {
      Vec3.set(wpnInst.localTranslations[0], -0.14, 0.28, -0.232);
      Quat.setAxisAngle(wpnInst.localRotations[0], [0, 0, 1], -2.52);
    } else {
      Vec3.copy(wpnInst.localTranslations[0], origRootT);
      Quat.copy(wpnInst.localRotations[0], origRootR);
    }
    wpnInst.parsed.nodes[0]._animDirty = true;
    wpnInst.updateMatrices();
    siris.attachEquipment("weapon", wpnInst, stowed ? chestNodeIdx : null, { smoothTransferSec });
  };

  // Phase 1: EXPLORATION — Sword stowed on ChestMount inside the 3D Back Scabbard Throat/Baldric Bracket
  setWeaponStowedOnBack(true, 0);
  siris.playAnimation("Walk_Exploration", { loop: true, restart: true });
  renderer.renderFrame(1 / 60);

  const telExplore = renderer.getBackScabbardTelemetry("player");
  assert.equal(telExplore.actorMatched, true);
  assert.equal(telExplore.mounted, true);
  assert.equal(telExplore.visible, true);
  assert.ok(
    telExplore.triangleCount > 0 && telExplore.triangleCount <= 180,
    `Expected scabbard bracket <= 180 tris, got ${telExplore.triangleCount}`
  );
  assert.equal(telExplore.weaponState, "STOWED_IN_SCABBARD");
  assert.equal(telExplore.isWeaponStowedOnBack, true);
  assert.equal(telExplore.isEmptyScabbardOnBack, false);
  assert.equal(telExplore.attachedWeaponCount, 1);
  assert.equal(telExplore.duplicateWeaponMeshes, 0, "Must have 0 duplicate weapon meshes while stowed");
  assert.ok(
    telExplore.bladeAlignmentDot > 0.998,
    `Stowed blade must align collinearly with -2.52 rad scabbard throat, got dot=${telExplore.bladeAlignmentDot}`
  );
  assert.ok(
    telExplore.throatToBladePassThroughDistMeters < 0.025,
    `Stowed blade must pass directly inside bronze scabbard throat (<2.5cm), got ${telExplore.throatToBladePassThroughDistMeters}m`
  );

  // Phase 2: Draw_Unsheathe smooth socket handoff -> Phase 3: COMBAT (drawn in WeaponMountR, empty scabbard remains on back!)
  siris.playAnimation("Draw_Unsheathe", { loop: false, restart: true });
  setWeaponStowedOnBack(false, 0.12);
  renderer.renderFrame(0.04);
  const telDrawMid = renderer.getBackScabbardTelemetry("player");
  assert.equal(telDrawMid.mounted, true);
  assert.equal(telDrawMid.weaponState, "TRANSFERRING");
  assert.equal(telDrawMid.attachedWeaponCount, 1);
  assert.equal(telDrawMid.duplicateWeaponMeshes, 0, "Must have 0 duplicate weapon meshes during Draw_Unsheathe");

  renderer.renderFrame(0.12);
  siris.playAnimation("Idle_Combat", { loop: true, restart: true });
  renderer.renderFrame(1 / 60);
  const telCombat = renderer.getBackScabbardTelemetry("player");
  assert.equal(telCombat.mounted, true);
  assert.equal(telCombat.visible, false, "Scabbard must hide cleanly during active COMBAT when sword is drawn in hand");
  assert.equal(telCombat.weaponState, "DRAWN_IN_HAND");
  assert.equal(telCombat.isWeaponStowedOnBack, false);
  assert.equal(telCombat.isEmptyScabbardOnBack, false, "No empty scabbard cylinder should protrude from Siris's back during COMBAT");
  assert.equal(telCombat.attachedWeaponCount, 1);
  assert.equal(telCombat.duplicateWeaponMeshes, 0, "Must have 0 duplicate weapon meshes in COMBAT");

  // Phase 4: Sheathe_Stow smooth return to ChestMount -> back inside bronze scabbard throat!
  siris.playAnimation("Sheathe_Stow", { loop: false, restart: true });
  setWeaponStowedOnBack(true, 0.12);
  renderer.renderFrame(0.16);
  const telSheathed = renderer.getBackScabbardTelemetry("player");
  assert.equal(telSheathed.mounted, true);
  assert.equal(telSheathed.weaponState, "STOWED_IN_SCABBARD");
  assert.equal(telSheathed.isWeaponStowedOnBack, true);
  assert.equal(telSheathed.isEmptyScabbardOnBack, false);
  assert.equal(telSheathed.attachedWeaponCount, 1);
  assert.equal(telSheathed.duplicateWeaponMeshes, 0);
  assert.ok(telSheathed.bladeAlignmentDot > 0.998);
  assert.ok(telSheathed.throatToBladePassThroughDistMeters < 0.025);

  // Phase 5: clearScene() — zero leaked meshes, zero leaked cloned materials!
  renderer.clearScene();
  const telCleared = renderer.getBackScabbardTelemetry("player");
  assert.equal(telCleared.actorMatched, false);
  assert.equal(telCleared.mounted, false);
  const resCleared = renderer.getResourceTelemetry();
  assert.equal(resCleared.activeActorMeshes, 0, "clearScene() must leave 0 activeActorMeshes");
  assert.equal(resCleared.activeArenaMeshes, 0, "clearScene() must leave 0 activeArenaMeshes");
  assert.equal(resCleared.clonedMaterials, 0, "clearScene() must leave 0 clonedMaterials");
});

test("Cycle 25: Organic Castle Torch/Brazier Micro-Flicker (±6% intensity, ±1.2cm sway, 0.0 motionless lock) & AdaptiveQualityGovernor hysteresis", async () => {
  const {
    InfinityBladeRenderer,
    ADAPTIVE_DPR_TIERS,
    AdaptiveQualityGovernor,
    evaluateTorchBrazierFlicker,
  } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify exported ADAPTIVE_DPR_TIERS
  assert.deepEqual(Array.from(ADAPTIVE_DPR_TIERS), [1.0, 1.25, 1.5, 2.0]);
  assert.ok(typeof AdaptiveQualityGovernor === "function" && typeof evaluateTorchBrazierFlicker === "function");

  // 2. Verify organic multi-harmonic torch/brazier micro-warmth (±6% intensity & <=1.2cm sway) across ZONE_A / ZONE_B / ZONE_C / ZONE_D
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  renderer.camera.setState("NEUTRAL_STANDOFF", { snap: true });

  const sampleZoneTorches = (nodeId, motionScale) => {
    renderer.setZoneByNode(nodeId);
    renderer.setReducedMotionScale(motionScale);
    const baseLight0 = renderer.activeZone.pointLights[0];
    const baseLight1 = renderer.activeZone.pointLights[1];
    let minRatio = Infinity;
    let maxRatio = -Infinity;
    let maxSwayM = 0.0;
    let sawDesyncBetweenSconces = false;

    for (let f = 0; f < 120; f++) {
      renderer.renderFrame(1 / 60);
      const dx0 = renderer._pointPosFlat[0] - Math.fround(baseLight0.pos[0]);
      const dy0 = renderer._pointPosFlat[1] - Math.fround(baseLight0.pos[1]);
      const dz0 = renderer._pointPosFlat[2] - Math.fround(baseLight0.pos[2]);
      const sway0 = Math.hypot(dx0, dy0, dz0);
      maxSwayM = Math.max(maxSwayM, sway0);

      const ratio0 = renderer._pointColFlat[0] / Math.fround(baseLight0.color[0]);
      minRatio = Math.min(minRatio, ratio0);
      maxRatio = Math.max(maxRatio, ratio0);

      if (baseLight1) {
        const ratio1 = renderer._pointColFlat[3] / Math.fround(baseLight1.color[0]);
        if (Math.abs(ratio0 - ratio1) > 0.005) sawDesyncBetweenSconces = true;
      }
    }
    return { minRatio, maxRatio, spanRatio: maxRatio - minRatio, maxSwayM, sawDesyncBetweenSconces };
  };

  for (const nodeId of ["NODE_01", "NODE_06", "NODE_11", "NODE_13"]) {
    const full = sampleZoneTorches(nodeId, 1.0);
    assert.ok(full.minRatio >= 0.9399 && full.maxRatio <= 1.0601, `${nodeId} intensity must stay within ±6%: [${full.minRatio}, ${full.maxRatio}]`);
    assert.ok(full.spanRatio > 0.04, `${nodeId} torch must exhibit organic multi-harmonic intensity modulation (>4% span), got ${full.spanRatio}`);
    assert.ok(full.maxSwayM > 0.004 && full.maxSwayM <= 0.01201, `${nodeId} torch position sway must stay within (0.4cm, 1.2cm], got ${full.maxSwayM}m`);
    assert.equal(full.sawDesyncBetweenSconces, true, `${nodeId} paired sconces must flicker out-of-phase organically`);

    const half = sampleZoneTorches(nodeId, 0.5);
    assert.ok(half.minRatio >= 0.9699 && half.maxRatio <= 1.0301, `${nodeId} 0.5 motion scale intensity must stay within ±3%`);
    assert.ok(half.maxSwayM > 0.002 && half.maxSwayM <= 0.00601, `${nodeId} 0.5 motion scale sway must stay <= 0.6cm, got ${half.maxSwayM}m`);

    const zero = sampleZoneTorches(nodeId, 0.0);
    assert.equal(zero.maxSwayM, 0.0, `${nodeId} reducedMotionScale=0.0 must lock torch position 100% motionless`);
    assert.ok(Math.abs(zero.minRatio - 1.0) < 1e-6 && Math.abs(zero.maxRatio - 1.0) < 1e-6, `${nodeId} reducedMotionScale=0.0 must lock torch intensity 100% steady`);
  }

  // 3. Verify AdaptiveQualityGovernor step-down (>=45 heavy >22ms), step-up (>=90 fast <13ms), <=18ms hold & 0 oscillation thrashing
  const initQ = renderer.getAdaptiveQualityTelemetry();
  assert.equal(initQ.currentDpr, 2.0);
  assert.equal(initQ.tierIndex, 3);

  // Holds crisp 2.0 DPR when frameMs <= 18ms (>= 55 fps)
  for (let i = 0; i < 180; i++) renderer.stepAdaptiveQuality(16.4);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 2.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().stepDownCount, 0);

  // 44 heavy frames (>22ms) interrupted by 1 steady frame (16.0ms) + 44 heavy frames -> MUST NOT step down prematurely!
  for (let i = 0; i < 44; i++) renderer.stepAdaptiveQuality(25.5);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 2.0);
  renderer.stepAdaptiveQuality(16.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().consecutiveHeavyFrames, 0);
  for (let i = 0; i < 44; i++) renderer.stepAdaptiveQuality(25.5);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 2.0, "Must not step down before 45 consecutive heavy frames");

  // 45th consecutive heavy frame -> steps down ONE tier (2.0 -> 1.5)
  const down1 = renderer.stepAdaptiveQuality(25.5);
  assert.equal(down1.currentDpr, 1.5);
  assert.equal(down1.stepDownCount, 1);
  assert.equal(down1.consecutiveHeavyFrames, 0);

  // Step down remaining tiers (1.5 -> 1.25 -> 1.0) and verify hard 1.0 floor
  for (let i = 0; i < 45; i++) renderer.stepAdaptiveQuality(26.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 1.25);
  for (let i = 0; i < 45; i++) renderer.stepAdaptiveQuality(26.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 1.0);
  for (let i = 0; i < 90; i++) renderer.stepAdaptiveQuality(30.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 1.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().stepDownCount, 3);

  // Jittery / deadband frames (11ms, 15.5ms, 24ms, 12ms...) -> 0 oscillation thrashing!
  const beforeJitter = renderer.getAdaptiveQualityTelemetry();
  for (let i = 0; i < 240; i++) {
    const ms = i % 4 === 0 ? 11.2 : i % 4 === 1 ? 15.8 : i % 4 === 2 ? 24.5 : 12.1;
    renderer.stepAdaptiveQuality(ms);
  }
  const afterJitter = renderer.getAdaptiveQualityTelemetry();
  assert.equal(afterJitter.currentDpr, 1.0);
  assert.equal(afterJitter.stepDownCount, beforeJitter.stepDownCount);
  assert.equal(afterJitter.stepUpCount, beforeJitter.stepUpCount);

  // Reset fast counter with 1 nominal frame, then verify 89 fast frames (<13ms) hold 1.0, and 90th steps up 1.0 -> 1.25!
  renderer.stepAdaptiveQuality(15.0);
  for (let i = 0; i < 89; i++) renderer.stepAdaptiveQuality(11.4);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 1.0, "Must not step up before 90 consecutive fast frames");
  const up1 = renderer.stepAdaptiveQuality(11.4);
  assert.equal(up1.currentDpr, 1.25);
  assert.equal(up1.stepUpCount, 1);

  // Step smoothly back up to 1.5 (+90) and 2.0 (+90), capping cleanly at maxDpr (2.0)
  for (let i = 0; i < 90; i++) renderer.stepAdaptiveQuality(10.8);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 1.5);
  for (let i = 0; i < 90; i++) renderer.stepAdaptiveQuality(10.8);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 2.0);
  for (let i = 0; i < 120; i++) renderer.stepAdaptiveQuality(9.5);
  assert.equal(renderer.getAdaptiveQualityTelemetry().currentDpr, 2.0);
  assert.equal(renderer.getAdaptiveQualityTelemetry().stepUpCount, 3);
});

test("Cycle 26: Generational Bloodline 4-Atmospheres 2x2 Showcase Sheet (pairwiseLabDistance >= 14.0, <= 1.2% clip) & setBloodlineAtmosphere parity", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify live renderer.setBloodlineAtmosphere across BL 1 (Golden Storm), BL 2 (Crimson Dusk), BL 3+ (Silver Moonlight) & BL -1..-10 (Blood-Eclipse)
  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  const p1 = renderer.setBloodlineAtmosphere(1, "ZONE_A");
  const p2 = renderer.setBloodlineAtmosphere(2, "ZONE_A");
  const p3 = renderer.setBloodlineAtmosphere(3, "ZONE_A");
  const pNeg1 = renderer.setBloodlineAtmosphere(-1, "ZONE_A");
  const pNeg10 = renderer.setBloodlineAtmosphere(-10, "ZONE_A");

  assert.equal(p1.presetId, "GOLDEN_STORM_BREAK");
  assert.equal(p2.presetId, "CRIMSON_DUSK");
  assert.equal(p3.presetId, "SILVER_MOONLIGHT_TEMPEST");
  assert.equal(pNeg1.presetId, "BLOOD_ECLIPSE");
  assert.equal(pNeg10.presetId, "BLOOD_ECLIPSE");
  assert.equal(pNeg1.heightenedEclipseLightning, true);
  assert.equal(pNeg10.heightenedEclipseLightning, true);
  for (const prof of [p1, p2, p3, pNeg1, pNeg10]) {
    assert.ok(prof.ambientReadability >= 0.28, `Expected ambientReadability >= 0.28 on ${prof.presetId}, got ${prof.ambientReadability}`);
  }
  // Verify distinct sun chromaticity across Golden, Crimson, Silver & Blood-Eclipse presets
  assert.ok(p2.sunColorRGB[0] / p2.sunColorRGB[2] > p1.sunColorRGB[0] / p1.sunColorRGB[2] * 1.4, "Crimson Dusk must shift sun warmer/redder than Golden Storm");
  assert.ok(p3.sunColorRGB[2] > p3.sunColorRGB[0] * 1.25, "Silver Moonlight must shift key light cobalt-silver (B > R)");
  assert.ok(pNeg1.rimColorRGB[0] > pNeg1.rimColorRGB[1] * 2.0, "Blood-Eclipse must project crimson corona rim light");

  // 2. Verify Cycle 26 2x2 PBR Showcase Sheet report (`iter_26_bloodline_4atmospheres_report.json` & `iter26_bloodline_4atmospheres_sheet.png`)
  const reportPath = path.join(WORKSPACE, "build/audits/iter_26_bloodline_4atmospheres_report.json");
  const previewPath = path.join(WORKSPACE, "build/previews/iter26_bloodline_4atmospheres_sheet.png");
  assert.ok(fs.existsSync(reportPath), "Missing iter_26_bloodline_4atmospheres_report.json");
  assert.ok(fs.existsSync(previewPath) && fs.statSync(previewPath).size > 400_000, "iter26_bloodline_4atmospheres_sheet.png must exist and be >400KB");

  const rep = JSON.parse(fs.readFileSync(reportPath, "utf-8"));
  assert.equal(rep.cycle, 26);
  assert.equal(rep.grid, "2x2");
  assert.equal(rep.summary.cellsRendered, 4);
  assert.equal(rep.summary.pairsEvaluated, 6);
  assert.equal(rep.summary.allGatesPassed, true);
  assert.ok(
    rep.summary.minPairwiseLabDistance >= 14.0,
    `Expected all 6 pairwise CIELAB distances >= 14.0, got min=${rep.summary.minPairwiseLabDistance}`
  );
  for (const pair of rep.pairwiseLabDistances) {
    assert.ok(pair.labDistance >= 14.0, `Pair ${pair.pair} CIELAB distance (${pair.labDistance}) fell below 14.0`);
  }
  assert.ok(
    rep.summary.maxSurfaceHighlightClipPct <= 1.2,
    `Expected maxSurfaceHighlightClipPct <= 1.2%, got ${rep.summary.maxSurfaceHighlightClipPct}%`
  );
  assert.ok(rep.summary.minAmbientReadability >= 0.28);
});

test("Cycle 27: Master 3x2 (3840x1620 UHD) 6-Pillar 12-Hour Quality Benchmark Showcase & cross-pillar telemetry lock", async () => {
  const pngPath = path.join(WORKSPACE, "build/previews/iter27_12h_6pillar_master_showcase.png");
  const jsonPath = path.join(WORKSPACE, "build/audits/iter_27_12h_6pillar_showcase_report.json");

  assert.ok(fs.existsSync(pngPath), "Missing iter27_12h_6pillar_master_showcase.png");
  assert.ok(fs.existsSync(jsonPath), "Missing iter_27_12h_6pillar_showcase_report.json");
  assert.ok(fs.statSync(pngPath).size > 1_200_000, "UHD 3840x1620 6-Pillar Master Showcase PNG must be >1.2MB");

  // Verify PNG binary header exact 3840 x 1620 UHD resolution
  const pngHeader = fs.readFileSync(pngPath).subarray(0, 24);
  assert.equal(pngHeader.readUInt32BE(16), 3840, "PNG IHDR width must equal 3840");
  assert.equal(pngHeader.readUInt32BE(20), 1620, "PNG IHDR height must equal 1620");

  const rep = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
  assert.equal(rep.cycle, 27);
  assert.equal(rep.grid, "3x2");
  assert.deepEqual(rep.sheetResolution, [3840, 1620]);
  assert.equal(rep.summary.allPillarsVerified, true);
  assert.equal(rep.summary.pillarsCount, 6);
  assert.equal(rep.pillars.length, 6);
  assert.ok(rep.summary.overallBlindCriticScore100 >= 97.1);
  assert.ok(rep.summary.maxSurfaceHighlightClipPct <= 1.2);
  assert.ok(rep.summary.clipsAudited >= 2680);
  assert.ok(rep.summary.maxArmorStretchRatio <= 1.85);
  assert.ok(rep.summary.minBloodlinePairwiseLabDistance >= 14.0);
  assert.equal(rep.summary.modularPairingsAudited, 1116);
  assert.equal(rep.summary.shopIconsAudited, 156);
  assert.equal(rep.summary.cutscenesVerified, 18);
  assert.equal(rep.summary.voiceLinesVerified, 33);

  for (const p of rep.pillars) {
    assert.deepEqual(p.cellSize, [1280, 752]);
    assert.ok(p.meanSrgbLum >= 0.12 && p.meanSrgbLum <= 0.72, `Pillar ${p.pillarId} meanSrgbLum out of range: ${p.meanSrgbLum}`);
    assert.ok(p.laplacianSharpness > 8.0, `Pillar ${p.pillarId} laplacianSharpness too soft: ${p.laplacianSharpness}`);
  }
});

test("Cycle 28: Expanded 11-Sheet / 285-Cell Blind Perceptual Quality Critic Audit (0 corrupt cells, extendedMean >= 94.0, <= 1.2% clip)", async () => {
  const critic = JSON.parse(fs.readFileSync(path.join(WORKSPACE, "build/audits/iter_17_visual_critic_report.json"), "utf-8"));

  // Preserve 100% backwards-compatibility on core 5-sheet summary
  assert.equal(critic.summary.sheetsAudited, 5);
  assert.equal(critic.summary.totalCellsAudited, 105);
  assert.ok(critic.summary.overallMeanQualityScore100 >= 97.1);

  // Verify Cycle 28 extendedShowcaseAudit across all 11 master sheets (285 total cells)
  const ext = critic.extendedShowcaseAudit;
  assert.ok(ext && typeof ext === "object", "Missing extendedShowcaseAudit in iter_17_visual_critic_report.json");
  assert.equal(ext.cycle, 28);
  assert.equal(ext.sheetsAudited, 11);
  assert.equal(ext.coreSheetsAudited, 5);
  assert.equal(ext.additionalShowcaseSheetsAudited, 6);
  assert.equal(ext.totalCellsAudited, 285);
  assert.equal(ext.livePbrCellsAudited, 281);
  assert.equal(ext.additionalCellsAudited, 180);
  assert.equal(ext.emptyOrBlackOrCorruptCells, 0);
  assert.equal(ext.allCellsValidNonEmpty, true);
  assert.equal(ext.allCellsPassHighlightClipGate, true);
  assert.ok(ext.maxSurfaceHighlightClipPct <= 1.2, `Expected maxSurfaceHighlightClipPct <= 1.2%, got ${ext.maxSurfaceHighlightClipPct}%`);
  assert.ok(ext.extendedMeanQualityScore100 >= 94.0, `Expected extendedMeanQualityScore100 >= 94.0, got ${ext.extendedMeanQualityScore100}`);

  const expectedCounts = {
    gold_vs_live_4plates: 8,
    all_18_cutscenes: 18,
    all_22_arenas: 24,
    all_28_titans: 28,
    siris_9armors_turntable: 27,
    all_41_helms_equipped: 42,
    all_54_wpns_29_shields_equipped: 84,
    all_23_rings_and_8_spells: 32,
    siris_12_signature_actions: 12,
    bloodline_4_atmospheres: 4,
    master_6_pillar_showcase: 6,
  };
  assert.equal(Object.keys(ext.all11SheetSummaries).length, 11);
  for (const [key, count] of Object.entries(expectedCounts)) {
    const s = ext.all11SheetSummaries[key];
    assert.ok(s, `Missing sheet summary for ${key}`);
    assert.equal(s.cellCount, count, `Expected ${count} cells in ${key}, got ${s.cellCount}`);
    assert.ok(fs.existsSync(path.join(WORKSPACE, "build/previews", s.file)), `Missing preview PNG ${s.file}`);
  }
});

test("Cycle 29: Runtime Bind-Delta Retargeting Guard & getActorSpinePostureTelemetry upright spine lock across Siris + titan_07 + titan_09", async () => {
  const {
    InfinityBladeRenderer,
    CANONICAL_SPINE_CHAIN,
    parsedClipToThreeAnimationClip,
    ensureThreeClipSpineRestGuard,
    SHARED_CHARACTER_CLIPS_URL,
  } = await import("../public/js/engine/renderer_pbr.js");
  const { parseGLB } = await import("../public/js/engine/gltf_loader.js");
  const { Quat } = await import("../public/js/engine/math.js");

  assert.deepEqual(
    CANONICAL_SPINE_CHAIN,
    ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head"],
    "CANONICAL_SPINE_CHAIN must list the 6 anatomical spine/neck/head joints in vertical order"
  );

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });

  const sharedBuf = fs.readFileSync(path.join(WORKSPACE, "public", SHARED_CHARACTER_CLIPS_URL)).buffer;
  await renderer.loadGLBFromArrayBuffer(SHARED_CHARACTER_CLIPS_URL, sharedBuf);
  assert.ok(renderer.sharedClipsParsed?.animations?.length >= 150, "Expected >= 150 clips in forge_shared_clips.glb");

  // 1. Prove Runtime Bind-Delta Retargeting Guard intercepts un-retargeted shared clips & omitted spine tracks!
  const arm04Buf = fs.readFileSync(path.join(WORKSPACE, "public/assets/models/equipment/siris_arm_04.glb")).buffer;
  const baselineParsed = parseGLB(arm04Buf);
  const perturbedParsed = parseGLB(arm04Buf);
  delete perturbedParsed.restWorldRotations;
  const sp2Node = perturbedParsed.nodes.find((n) => n.name === "spine_02");
  const sp3Node = perturbedParsed.nodes.find((n) => n.name === "spine_03");
  assert.ok(sp2Node && sp3Node, "Expected spine_02 and spine_03 on siris_arm_04");
  const half22 = ((22.0 * Math.PI) / 180.0) * 0.5;
  const qPlus22X = new Float32Array([Math.sin(half22), 0, 0, Math.cos(half22)]);
  const qMinus22X = new Float32Array([-Math.sin(half22), 0, 0, Math.cos(half22)]);
  Quat.multiply(sp2Node.rotation, sp2Node.rotation, qPlus22X);
  Quat.multiply(sp3Node.rotation, qMinus22X, sp3Node.rotation);

  const rawSharedIdle = renderer.sharedClipsParsed.animations.find((a) => a.name === "Idle_Exploration");
  assert.ok(rawSharedIdle, "Missing Idle_Exploration in forge_shared_clips.glb");

  const unguardedClip = parsedClipToThreeAnimationClip(rawSharedIdle);
  const baselineGuardedClip = parsedClipToThreeAnimationClip(rawSharedIdle, {
    targetParsed: baselineParsed,
    sharedClipsParsed: renderer.sharedClipsParsed,
  });
  const guardedClip = parsedClipToThreeAnimationClip(rawSharedIdle, {
    targetParsed: perturbedParsed,
    sharedClipsParsed: renderer.sharedClipsParsed,
  });
  assert.equal(baselineGuardedClip.userData.ibRetargetedByGuard, true);
  assert.equal(guardedClip.userData.ibRetargetedByGuard, true, "Guard must intercept raw un-retargeted shared clip");

  const unguardedSp2 = unguardedClip.tracks.find((t) => t.name === "spine_02.quaternion").values.subarray(0, 4);
  const baseGuardedSp2 = baselineGuardedClip.tracks.find((t) => t.name === "spine_02.quaternion").values.subarray(0, 4);
  const guardedSp2 = guardedClip.tracks.find((t) => t.name === "spine_02.quaternion").values.subarray(0, 4);
  const dotPerturbComp = Math.abs(
    baseGuardedSp2[0] * guardedSp2[0] +
      baseGuardedSp2[1] * guardedSp2[1] +
      baseGuardedSp2[2] * guardedSp2[2] +
      baseGuardedSp2[3] * guardedSp2[3]
  );
  const perturbCompDeg = 2.0 * Math.acos(Math.min(1.0, dotPerturbComp)) * (180.0 / Math.PI);
  assert.ok(
    perturbCompDeg > 21.0 && perturbCompDeg < 23.0,
    `Expected exact ~22.0 deg rest-pose delta compensation on spine_02, got ${perturbCompDeg.toFixed(2)} deg`
  );
  const dotVsRaw = Math.abs(
    unguardedSp2[0] * guardedSp2[0] +
      unguardedSp2[1] * guardedSp2[1] +
      unguardedSp2[2] * guardedSp2[2] +
      unguardedSp2[3] * guardedSp2[3]
  );
  const rawDiffDeg = 2.0 * Math.acos(Math.min(1.0, dotVsRaw)) * (180.0 / Math.PI);
  assert.ok(rawDiffDeg > 18.0, `Expected unguarded raw quaternion to diverge > 18 deg, got ${rawDiffDeg.toFixed(2)} deg`);

  // Verify omitted spine/neck tracks are populated from target bind rest quaternion
  const partialParsedClip = {
    name: "Partial_Arm_Only",
    duration: 0.5,
    samplers: [{ input: new Float32Array([0, 0.5]), output: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]), interpolation: "LINEAR" }],
    channels: [{ samplerIndex: 0, targetNode: 0, targetNodeName: "upperarm_r", path: "rotation" }],
  };
  const partialGuarded = ensureThreeClipSpineRestGuard(
    parsedClipToThreeAnimationClip(partialParsedClip),
    null,
    perturbedParsed
  );
  assert.equal(partialGuarded.userData.ibSpineRestTracksAdded, 6, "Expected all 6 omitted spine/neck/head rest tracks restored");

  // 2. Verify live `renderer.getActorSpinePostureTelemetry` upright spine lock across Siris + titan_07 + titan_09 + repaired Titans!
  const sirisChecks = [
    "assets/models/equipment/siris_arm_01.glb",
    "assets/models/equipment/siris_arm_04.glb",
    "assets/models/equipment/siris_arm_09.glb",
  ];
  const clipsToVerify = ["Idle_Exploration", "Walk_Exploration", "Idle_Store_Portrait", "Idle_Combat"];

  for (const relUrl of sirisChecks) {
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", relUrl)).buffer;
    const asset = await renderer.loadGLBFromArrayBuffer(relUrl, buf);
    const inst = renderer.spawnInstance(asset);
    inst.actorId = "player";
    // Place Siris in combat duel yaw (180 deg around Y facing -Z) to verify yaw-invariance of sagittal posture math!
    inst.setTransform([0, 0, 1.85], [0, 1, 0, 0], 1.0);

    for (const clipName of clipsToVerify) {
      const ok = inst.playAnimation(clipName, { loop: true, crossFade: 0 });
      assert.equal(ok, true, `Expected ${clipName} playable on ${relUrl}`);
      const tel = renderer.getActorSpinePostureTelemetry("player");
      assert.equal(tel.actorMatched, true);
      assert.equal(tel.jointsFound, 6, `${relUrl} [${clipName}] missing spine joints`);
      assert.equal(
        tel.isStrictlyYMonotonic,
        true,
        `${relUrl} [${clipName}] failed Y-monotonicity: ${JSON.stringify(tel.yPositions)}`
      );
      assert.ok(
        tel.sagittalKyphosisBowMeters <= tel.maxAllowedKyphosisBowMeters,
        `${relUrl} [${clipName}] hunched kyphosis bow=${tel.sagittalKyphosisBowMeters}m > max=${tel.maxAllowedKyphosisBowMeters}m`
      );
      assert.equal(
        tel.isHeroicUpright,
        true,
        `${relUrl} [${clipName}] failed isHeroicUpright: ${JSON.stringify(tel)}`
      );
    }
    renderer.removeInstance(inst);
  }

  // Verify `titan_07` (Raidriar), `titan_09` (Horned Guardian), and the other repaired ForgeV2 Titans (`14, 21, 26, 27`)!
  const titanChecks = [
    "assets/models/characters/titan_07.glb",
    "assets/models/characters/titan_09.glb",
    "assets/models/characters/titan_14.glb",
    "assets/models/characters/titan_21.glb",
    "assets/models/characters/titan_26.glb",
    "assets/models/characters/titan_27.glb",
  ];

  for (const relUrl of titanChecks) {
    const buf = fs.readFileSync(path.join(WORKSPACE, "public", relUrl)).buffer;
    const asset = await renderer.loadGLBFromArrayBuffer(relUrl, buf);
    const titanInst = renderer.spawnInstance(asset);
    titanInst.actorId = "titan";
    titanInst.setTransform([0, 0, -1.85], [0, 0, 0, 1], 1.0);

    for (const clipName of ["Idle_Combat", "Idle_Exploration"]) {
      const ok = titanInst.playAnimation(clipName, { loop: true, crossFade: 0 });
      assert.equal(ok, true, `Expected ${clipName} playable on ${relUrl}`);
      const tel = renderer.getActorSpinePostureTelemetry("titan");
      assert.equal(tel.actorMatched, true);
      assert.equal(tel.jointsFound, 6, `${relUrl} [${clipName}] missing spine joints`);
      assert.equal(
        tel.isStrictlyYMonotonic,
        true,
        `${relUrl} [${clipName}] dislocated neck/head Y-order: ${JSON.stringify(tel.yPositions)}`
      );
      assert.ok(
        tel.neckAboveChestMeters >= 0.035 * tel.heightScale,
        `${relUrl} [${clipName}] neck_01 too low above spine_03 (${tel.neckAboveChestMeters}m)`
      );
      assert.ok(
        tel.headAboveNeckMeters >= 0.035 * tel.heightScale,
        `${relUrl} [${clipName}] head too low above neck_01 (${tel.headAboveNeckMeters}m)`
      );
      assert.ok(
        tel.sagittalKyphosisBowMeters <= tel.maxAllowedKyphosisBowMeters,
        `${relUrl} [${clipName}] hunched kyphosis bow=${tel.sagittalKyphosisBowMeters}m > max=${tel.maxAllowedKyphosisBowMeters}m`
      );
      assert.equal(
        tel.isHeroicUpright,
        true,
        `${relUrl} [${clipName}] failed isHeroicUpright: ${JSON.stringify(tel)}`
      );
    }

    // 3. Negative detector sanity check on the final Titan instance: synthetic severe dorsal hunch MUST trip `isHeroicUpright === false`!
    if (relUrl.endsWith("titan_09.glb")) {
      const sp2Bone = titanInst._threeBoneByName.get("spine_02");
      const neckBone = titanInst._threeBoneByName.get("neck_01");
      sp2Bone.position.z -= 0.14;
      neckBone.position.z -= 0.16;
      titanInst._threeWorldSynced = true;
      const hunchedTel = renderer.getActorSpinePostureTelemetry("titan");
      assert.equal(hunchedTel.isHeroicUpright, false, "Detector must flag synthetic -15cm dorsal hunch as non-upright");
      assert.ok(hunchedTel.sagittalKyphosisBowMeters > hunchedTel.maxAllowedKyphosisBowMeters);
    }

    renderer.removeInstance(titanInst);
  }

  const resTel = renderer.getResourceTelemetry();
  assert.equal(resTel.activeInstances, 0, "Expected 0 leaked instances after spine posture audit");
  renderer.dispose();
});

test("Cycle 38: Dynamic setTitanWindupHint camera tracking, 3-band HDR weapon ribbons, 48-72 gravity-bouncing sparks (restitution 0.45) & 3D clash shockwave rings", async () => {
  const { InfinityBladeRenderer } = await import("../public/js/engine/renderer_pbr.js");

  // 1. Verify dynamic windup camera tracking (+2.6 deg FOV breath, +-0.20m lateral & +0.14m overhead look bias)
  const cam = new CameraChoreographer(932 / 430);
  cam.setCombatAnchors([0, 0, 1.16], [0, 0, -1.16], { rigClass: "RIG_A_KNIGHT", titanScale: 1.0 });
  cam.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  const baseFov = cam.fovSpring.value;
  const baseLookX = cam.target[0];
  const baseLookY = cam.target[1];

  cam.setTitanWindupHint({ active: true, weight: 1.0, dirX: 1.0, dirY: 1.0, phase: "WINDUP" });
  for (let f = 0; f < 45; f += 1) cam.update(1 / 60);
  assert.ok(Math.abs((cam.fovSpring.value - baseFov) - 2.6) < 0.08, `Expected +2.6 deg windup FOV breath, got ${cam.fovSpring.value - baseFov}`);
  assert.ok(Math.abs((cam.target[0] - baseLookX) - 0.20) < 0.02, `Expected +0.20m lateral look tracking, got ${cam.target[0] - baseLookX}`);
  assert.ok(Math.abs((cam.target[1] - baseLookY) - 0.14) < 0.02, `Expected +0.14m overhead look tracking, got ${cam.target[1] - baseLookY}`);

  cam.setTitanWindupHint(null);
  for (let f = 0; f < 45; f += 1) cam.update(1 / 60);
  assert.ok(Math.abs(cam.fovSpring.value - baseFov) < 0.08);

  // 2. Verify 48-72 gravity-bouncing hot-forged sparks (-9.8 m/s^2, restitution 0.45 off y=0) + 3D clash shockwave ring!
  const vfx = new SlashTrailAndParticleSystem(null);
  vfx.spawnParrySparks([0, 0.42, -0.5], [0, -0.6, 0.8], 60, { clashRing: true, ringRadius: 1.55, accent: "cyan" });
  const hotSparks = vfx.particles.filter((p) => p.isHotForgedSpark);
  assert.equal(hotSparks.length, 60, "Expected 60 hot-forged bouncing sparks");
  assert.ok(hotSparks.every((p) => p.gravity === -9.8 && p.bounce === 0.45));
  assert.equal(vfx.shockwaves.length, 1);
  assert.equal(vfx.shockwaves[0].clashPlane, true, "Clash shockwave must spawn in 3D clashPlane at sword crosspoint");
  assert.ok(Math.abs(vfx.shockwaves[0].y - 0.42) < 1e-6);

  for (let s = 0; s < 32; s += 1) vfx.update(1 / 60, s / 60);
  const bouncedCount = hotSparks.filter((p) => (p.bounceCount || 0) >= 1).length;
  assert.ok(bouncedCount >= 8, `Expected hot-forged sparks to fall under -9.8g and bounce off y=0 stone floor (bounced=${bouncedCount})`);

  // 3. Verify 3-row Dual-Band HDR Ribbon geometry (19 * 3 = 57 vertices) & trailing blade motes
  vfx.particles.length = 0;
  vfx.pushBladeSample("player_sword", [0, 1.0, 0.8], [0, 2.0, 0.8], 1.00, "fire");
  vfx.pushBladeSample("player_sword", [0.3, 1.0, 0.7], [0.6, 1.9, 0.7], 1.02, "fire");
  vfx.pushBladeSample("player_sword", [0.7, 0.9, 0.6], [1.3, 1.5, 0.6], 1.04, "fire");
  assert.ok(vfx.particles.some((p) => p.isRibbonMote === true), "Fast blade sweep must shed trailing elemental/spark motes");

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  renderer.vfx.pushBladeSample("player_sword", [0, 1.0, 0.8], [0, 2.0, 0.8], 0.00, "fire");
  renderer.vfx.pushBladeSample("player_sword", [0.4, 1.0, 0.7], [0.9, 1.8, 0.7], 0.02, "fire");
  renderer.renderFrame(1 / 60);
  const ribMesh = renderer._ribbonMeshes.get("player_sword");
  assert.ok(ribMesh && ribMesh.visible);
  assert.equal(ribMesh.geometry.attributes.position.count, 57, "Dual-band HDR ribbon must allocate 3 rows x 19 subdivisions = 57 vertices");
  renderer.dispose();
});

test("Cycle 39: AgXToneMapping (0.90), soft-knee sun compression, clamped irradiance/bloom, crescent plasma blade-wakes & 3D/HUD directional parry arc", async () => {
  const { InfinityBladeRenderer, softKneeCompressSrgbBytes } = await import("../public/js/engine/renderer_pbr.js");
  const { resolveParryTelegraphDescriptor } = await import("../public/js/ui/combat_hud.js");

  // 1. Verify AgXToneMapping (exposure 0.90) & soft-knee panorama sun-disc compression (>0.92 luma -> <=249)
  const sampleBytes = new Uint8Array([255, 255, 255, 255, 120, 140, 160, 255]);
  softKneeCompressSrgbBytes(sampleBytes, 0.92);
  assert.ok(
    sampleBytes[0] <= 249 && sampleBytes[1] <= 249 && sampleBytes[2] <= 249,
    `Bright sun pixels must soft-knee roll off below pure white (<=249), got [${sampleBytes[0]}, ${sampleBytes[1]}, ${sampleBytes[2]}]`
  );
  assert.equal(sampleBytes[4], 120, "Midtone sky pixels below 0.92 luma knee must remain untouched");

  const renderer = new InfinityBladeRenderer(null, { headlessThree: true, width: 932, height: 430 });
  assert.equal(renderer.toneMapping, THREE.AgXToneMapping, "Renderer must use THREE.AgXToneMapping");
  assert.ok(Math.abs(renderer.toneMappingExposure - 0.90) < 1e-6, "AgX exposure must default to 0.90");
  assert.ok(renderer.postFX.bloomThreshold >= 1.65 && renderer.postFX.bloomIntensity <= 0.11);

  // 2. Verify clamped combat irradiance & flashPointLight <= 1.10
  renderer.setZoneByNode("NODE_01");
  renderer.setBloodlineAtmosphere(1);
  renderer.camera.setState(CAMERA_STATES.NEUTRAL_STANDOFF, { snap: true });
  renderer.triggerContactFlash([0, 1.3, -0.8], 4.5, 4.5, 4.5);
  renderer.renderFrame(1 / 60);
  assert.ok(renderer.sunLight.intensity >= 1.08 && renderer.sunLight.intensity <= 1.28);
  assert.ok(renderer.studioFillLight.intensity >= 0.26 && renderer.studioFillLight.intensity <= 0.36);
  assert.ok(renderer.rimDirLight.intensity >= 0.62 && renderer.rimDirLight.intensity <= 0.76);
  assert.ok(
    renderer.rimDirLight.color.r <= 1.0 && renderer.rimDirLight.color.g <= 1.0 && renderer.rimDirLight.color.b <= 1.0,
    "Gameplay rim light RGB must never exceed 1.0"
  );
  assert.ok(renderer.flashPointLight.intensity <= 1.10, `Expected flashPointLight <= 1.10, got ${renderer.flashPointLight.intensity}`);

  // 3. Verify 3D curved incoming strike-plane arc + arrowhead (Ice-Cyan #38E8FF, Amber #FF9E2C, Crimson #FF2A3C)
  renderer.setTitanBladeGlint(true, {
    base: [0.15, 1.35, -1.05],
    tip: [-0.45, 1.35, -0.95],
    swingDir: [-1, 0],
    parryDir: [1, 0],
    windupU: 0.75,
    kind: "SILVER_PARRYABLE",
    phase: "WINDUP",
  });
  renderer.renderFrame(1 / 60);
  const bgState = renderer.getTitanBladeGlintState();
  assert.deepEqual(bgState.swingDir, [-1, 0]);
  assert.deepEqual(bgState.parryDir, [1, 0]);
  assert.ok(Math.abs(bgState.windupU - 0.75) < 1e-6);
  assert.ok(renderer._bladeGlintMeshes.arcMesh?.visible && renderer._bladeGlintMeshes.arrowMesh?.visible);
  assert.ok(renderer._bladeGlintMeshes.arcMesh.material.opacity <= 0.72);
  assert.ok(Math.abs(renderer._bladeGlintMeshes.arcMesh.material.color.r - 0.22) < 0.02);

  // 4. Verify HUD Diegetic Directional Parry Guide descriptor across Parryable / Block-Only / Unblockable
  const dParry = resolveParryTelegraphDescriptor({
    active: true,
    swingDirX: -0.7071,
    swingDirY: -0.7071,
    windupU: 0.6,
    kind: "SILVER_PARRYABLE",
    phase: "WINDUP",
  });
  assert.equal(dParry.active, true);
  assert.equal(dParry.colorHex, "#38E8FF");
  assert.equal(dParry.parryLabel, "SWIPE ↗");

  const dAmber = resolveParryTelegraphDescriptor({ active: true, swingDirX: 0, swingDirY: -1, kind: "AMBER_UNPARRYABLE" });
  assert.equal(dAmber.colorHex, "#FF9E2C");
  assert.equal(dAmber.parryLabel, "BLOCK / DODGE");

  const dCrimson = resolveParryTelegraphDescriptor({ active: true, swingDirX: 0, swingDirY: -1, kind: "CRIMSON_UNBLOCKABLE" });
  assert.equal(dCrimson.colorHex, "#FF2A3C");
  assert.equal(dCrimson.parryLabel, "DODGE! ◀ ▶");

  // 5. Verify razor crescent plasma blade-wake (opacity <= 0.58, hot leading edge <= 12% of ribbon width)
  renderer.vfx.pushBladeSample("player_sword", [0, 1.0, 0.8], [0, 2.0, 0.8], 0.00, "physical");
  renderer.vfx.pushBladeSample("player_sword", [0.4, 1.0, 0.7], [0.9, 1.8, 0.7], 0.02, "physical");
  renderer.renderFrame(1 / 60);
  const rib = renderer._ribbonMeshes.get("player_sword");
  assert.ok(rib.material.opacity <= 0.58, `Crescent blade-wake opacity must be <= 0.58, got ${rib.material.opacity}`);
  const pAttr = rib.geometry.attributes.position;
  const bx = pAttr.getX(27), by = pAttr.getY(27), bz = pAttr.getZ(27);
  const cx = pAttr.getX(28), cy = pAttr.getY(28), cz = pAttr.getZ(28);
  const tx = pAttr.getX(29), ty = pAttr.getY(29), tz = pAttr.getZ(29);
  const totalW = Math.hypot(bx - tx, by - ty, bz - tz);
  const edgeW = Math.hypot(cx - tx, cy - ty, cz - tz);
  assert.ok(edgeW / totalW <= 0.12, `Leading plasma edge must be <= 12% of ribbon width, got ${(edgeW / totalW).toFixed(4)}`);

  renderer.dispose();
});

test("Cycle 41 Studio-Transparent Direct WebAudioMixer (zoneConvolver == null, -2.2dB gentle sidechain) & 99-Cue Bespoke Weapon/Titan Audio Profiles", async () => {
  const {
    AMBIENCE_COMBAT_DUCK_GAIN,
    COMBAT_VOCALS_CATALOG,
    IB1_SFX_MANIFEST,
    SIDECHAIN_ATTACK_SEC,
    SIDECHAIN_DUCK_GAIN,
    SIDECHAIN_RELEASE_SEC,
    TITAN_VOCAL_ARCHETYPES,
    WebAudioMixer,
    resolveEquipFoleyCue,
    resolvePlayerWeaponAudio,
    resolveTitanActionAudio,
    resolveTitanVocalArchetype,
  } = await import("../public/js/audio/sound_engine.js");

  // 1) Verify exact 112 SFX manifest cues & 44 combat vocals including FERAL_ASSASSIN + EXO_MECH
  assert.equal(Object.keys(IB1_SFX_MANIFEST).length, 112, "Expected 112 canonical SFX manifest entries");
  assert.equal(Object.keys(COMBAT_VOCALS_CATALOG).length, 44, "Expected 44 combat vocal entries");
  assert.equal(resolveTitanVocalArchetype({ titanId: "titan_21", rigClass: "RIG_C_DUAL" }), TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN);
  assert.equal(resolveTitanVocalArchetype({ name: "Shadow Assassin" }), TITAN_VOCAL_ARCHETYPES.FERAL_ASSASSIN);
  assert.equal(resolveTitanVocalArchetype({ titanId: "titan_28", rigClass: "RIG_E_MECH" }), TITAN_VOCAL_ARCHETYPES.EXO_MECH);
  assert.equal(resolveTitanVocalArchetype({ titanId: "titan_07" }), TITAN_VOCAL_ARCHETYPES.RAIDRIAR);

  // 2) Verify bespoke weapon-class & elemental resolvers + Titan archetype action resolvers
  assert.equal(resolvePlayerWeaponAudio("wpn_43").swingCue, "infinity_blade_swing");
  assert.equal(resolvePlayerWeaponAudio("wpn_30").swingCue, "balloon_of_war_squeak");
  assert.equal(resolvePlayerWeaponAudio("wpn_20").swingCue, "lady_finger_clack");
  assert.equal(resolvePlayerWeaponAudio("wpn_35").swingCue, "touch_of_death_chime");
  const lightWpn = resolvePlayerWeaponAudio("wpn_19"); // Thorneblade rapier
  assert.equal(lightWpn.swingCue, "wpn_swing_light");
  assert.equal(lightWpn.hitCue, "wpn_hit_slash_light");
  const heavyWpn = resolvePlayerWeaponAudio("wpn_10"); // Claymourn heavy broadsword
  assert.equal(heavyWpn.swingCue, "wpn_swing_heavy");
  assert.equal(heavyWpn.hitCue, "wpn_hit_heavy_crush");
  const stdWpn = resolvePlayerWeaponAudio("wpn_01"); // Steel Sword
  assert.equal(stdWpn.swingCue, "slash_whoosh");
  assert.equal(stdWpn.hitCue, "hit_flesh_armor");
  assert.equal(resolvePlayerWeaponAudio("wpn_04").elementalCue, "wpn_elem_fire");
  assert.equal(resolvePlayerWeaponAudio("wpn_17").elementalCue, "wpn_elem_ice");
  assert.equal(resolvePlayerWeaponAudio("wpn_07").elementalCue, "wpn_elem_shock");

  assert.equal(resolveTitanActionAudio("titan_07", { isHeavy: true }).swingCue, "infinity_blade_swing");
  assert.equal(resolveTitanActionAudio("titan_07", { isHeavy: false }).swingCue, "titan_whoosh_heavy");
  assert.equal(resolveTitanActionAudio("titan_25").swingCue, "titan_swing_colossus");
  assert.equal(resolveTitanActionAudio("titan_25").hitPlayerCue, "titan_hit_colossus");
  assert.equal(resolveTitanActionAudio("titan_21").swingCue, "titan_swing_assassin");
  assert.equal(resolveTitanActionAudio("titan_28").swingCue, "titan_swing_mech");
  assert.equal(resolveTitanActionAudio("titan_09").hitPlayerCue, "titan_hit_mech");
  assert.equal(resolveTitanActionAudio("titan_01", { isHeavy: false }).swingCue, "titan_whoosh_light");

  const makeParam = (initVal = 1.0) => {
    const events = [];
    return {
      value: initVal,
      events,
      cancelScheduledValues(t) { events.push(["cancel", t]); },
      setValueAtTime(v, t) { this.value = v; events.push(["set", v, t]); },
      linearRampToValueAtTime(v, t) { this.value = v; events.push(["linRamp", v, t]); },
      setTargetAtTime(v, t, tc) { this.value = v; events.push(["target", v, t, tc]); },
    };
  };
  const makeNode = (kind, extra = {}) => {
    const connections = [];
    return {
      kind,
      connections,
      connect(dest) { connections.push(dest); return dest; },
      disconnect() {},
      ...extra,
    };
  };

  const prevAudioCtx = globalThis.AudioContext;
  class MockCleanAudioContext {
    constructor() {
      this.sampleRate = 44100;
      this.currentTime = 2.5;
      this.state = "running";
      this.destination = makeNode("destination");
    }
    createGain() { return makeNode("gain", { gain: makeParam(1.0) }); }
    createBiquadFilter() {
      return makeNode("biquad", {
        type: "lowpass",
        frequency: makeParam(1000),
        Q: makeParam(0.707),
        gain: makeParam(0),
      });
    }
    createConvolver() { throw new Error("zoneConvolver must never be created!"); }
    createStereoPanner() { return makeNode("panner", { pan: makeParam(0) }); }
    createBuffer(channels, length, sr) {
      const chData = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        numberOfChannels: channels,
        length,
        sampleRate: sr,
        duration: length / sr,
        getChannelData(c) { return chData[c]; },
      };
    }
    createBufferSource() {
      return makeNode("bufferSource", {
        buffer: null,
        loop: false,
        playbackRate: makeParam(1.0),
        start() {},
        stop() {},
      });
    }
    createOscillator() {
      return makeNode("oscillator", {
        type: "sine",
        frequency: makeParam(220),
        start() {},
        stop() {},
      });
    }
    async resume() { this.state = "running"; }
  }

  globalThis.AudioContext = MockCleanAudioContext;
  try {
    const mixer = new WebAudioMixer({ musicVolume: 0.8, sfxVolume: 0.9, voVolume: 1.0 });

    // 3) Zero fake bathroom reverb & 100% clean direct routing to masterGain!
    assert.equal(mixer.zoneConvolver, null, "zoneConvolver fake reverb must be null");
    assert.equal(mixer.reverbSendGain, null, "reverbSendGain must be null");
    assert.equal(mixer.musicMudFilter, null, "musicMudFilter must be null");
    assert.equal(mixer.ambienceMudFilter, null, "ambienceMudFilter must be null");
    assert.deepEqual(mixer.uiGain.connections, [mixer.masterGain]);
    assert.deepEqual(mixer.sfxGain.connections, [mixer.masterGain]);
    assert.deepEqual(mixer.voGain.connections, [mixer.masterGain]);
    assert.deepEqual(mixer.combatVocalGain.connections, [mixer.masterGain]);
    assert.deepEqual(mixer.musicFilter.connections, [mixer.sidechainDuckGain]);
    assert.deepEqual(mixer.sidechainDuckGain.connections, [mixer.musicGain]);
    assert.deepEqual(mixer.musicGain.connections, [mixer.masterGain]);

    // 4) Gentle -2.2 dB (0.78x, 8ms attack / 140ms release) musical micro-pocket ONLY on climax cues
    const fakeBuf = mixer.ctx.createBuffer(2, 4410, 44100);
    for (const c of ["parry_clang", "parry_perfect_ring", "hit_ultra", "ui_equip_weapon", "wpn_swing_heavy", "wpn_hit_heavy_crush", "wpn_elem_fire", "titan_swing_colossus"]) {
      mixer.bufferCache.set(`assets/audio/sfx/${c}.m4a`, fakeBuf);
    }

    await mixer.playSFX("parry_clang");
    assert.equal(mixer.lastSidechainDuck, null, "Normal parry_clang must not pump music");

    const pprRes = await mixer.playSFX("parry_perfect_ring");
    assert.equal(pprRes.synthesized, false);
    assert.equal(pprRes.bus, "combat");
    assert.equal(mixer.lastSidechainDuck?.cueId, "parry_perfect_ring");
    assert.equal(mixer.lastSidechainDuck?.targetScalar, SIDECHAIN_DUCK_GAIN);
    assert.equal(SIDECHAIN_DUCK_GAIN, 0.78);
    assert.equal(SIDECHAIN_ATTACK_SEC, 0.008);
    assert.equal(SIDECHAIN_RELEASE_SEC, 0.140);
    const duckEvents = mixer.sidechainDuckGain.gain.events;
    assert.ok(duckEvents.some(([op, v, t]) => op === "linRamp" && Math.abs(v - 0.78) < 1e-6 && Math.abs(t - 2.508) < 1e-6));

    // 5) Convenience weapon & Titan playback helpers + subtle <=3% pitch round-robin without shelf filter coloration
    const swRes = await mixer.playWeaponSwing("wpn_44"); // Dragoor Blade (heavy + fire)
    assert.equal(swRes.cueId, "wpn_swing_heavy");
    const hitRes = await mixer.playWeaponHit("wpn_44");
    assert.equal(hitRes.cueId, "wpn_hit_heavy_crush");
    assert.equal(hitRes.profile.elementalCue, "wpn_elem_fire");
    const titRes = await mixer.playTitanSwing("titan_25");
    assert.equal(titRes.cueId, "titan_swing_colossus");

    const expMix = mixer.setCombatMixState(false);
    const cmbMix = mixer.setCombatMixState(true);
    assert.ok(Math.abs(cmbMix.effectiveAmbienceGain / expMix.effectiveAmbienceGain - AMBIENCE_COMBAT_DUCK_GAIN) < 1e-4);

    assert.equal(resolveEquipFoleyCue("weapon"), "ui_equip_weapon");
    assert.equal(resolveEquipFoleyCue("shield"), "ui_equip_shield");
    assert.equal(resolveEquipFoleyCue("armor"), "ui_equip_armor");
    assert.equal(resolveEquipFoleyCue("ring"), "ui_equip_ring");

    const rrSteps = [];
    const rates = [];
    for (let i = 0; i < 4; i++) {
      const r = await mixer.playSFX("ui_equip_weapon");
      assert.equal(r.bus, "ui");
      assert.equal(r.shelfTiltDb, undefined, "Must not apply highshelf filter coloration");
      assert.ok(Math.abs(r.rate - 1.0) <= 0.031, `Pitch variation must stay within +-3%, got ${r.rate}`);
      rrSteps.push(r.rrStep);
      rates.push(r.rate);
    }
    assert.deepEqual(rrSteps, [0, 1, 2, 3]);
    assert.ok(new Set(rates.map((x) => x.toFixed(4))).size >= 3);
  } finally {
    globalThis.AudioContext = prevAudioCtx;
  }
});
