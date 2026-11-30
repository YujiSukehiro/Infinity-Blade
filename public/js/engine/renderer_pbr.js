
import * as THREE from "../../vendor/three/build/three.module.js";
import { GLTFLoader } from "../../vendor/three/examples/jsm/loaders/GLTFLoader.js";
import { EffectComposer } from "../../vendor/three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "../../vendor/three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "../../vendor/three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "../../vendor/three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { SMAAPass } from "../../vendor/three/examples/jsm/postprocessing/SMAAPass.js";
import { OutputPass } from "../../vendor/three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "../../vendor/three/examples/jsm/environments/RoomEnvironment.js";
import * as SkeletonUtils from "../../vendor/three/examples/jsm/utils/SkeletonUtils.js";

import { Mat4, Vec3, clamp } from "./math.js";
import { deviceAssetStore } from "./device_asset_store.js";
import {
  BONE_INDEX,
  BONE_NAME_ALIASES,
  GLTFInstance,
  parseGLB,
  retargetSharedClipToParsed,
  uploadParsedGLB,
} from "./gltf_loader.js";
import {
  GODRAY_FS,
  GODRAY_VS,
  HOLOGRAM_FS,
  HOLOGRAM_VS,
  MAX_POINT_LIGHTS,
  PBR_SKINNED_FS,
  PBR_SKINNED_VS,
  SHADOW_DEPTH_FS,
  SHADOW_DEPTH_VS,
  SKYBOX_FS,
  SKYBOX_VS,
  ZONE_PALETTES,
  paletteForNodeId,
} from "./pbr_shaders.js";
import { PostFXPipeline } from "./post_fx.js";
import {
  SlashTrailAndParticleSystem,
  TRAIL_PALETTES,
  BOSS_ENRAGE_AURA_PALETTES,
  resolveBossEnrageAuraPalette,
} from "./vfx_trails.js";
import { CAMERA_STATES, CameraChoreographer } from "./camera_rails.js";

export { THREE, GLTFLoader, SkeletonUtils };

export const SHARED_CHARACTER_CLIPS_URL = "assets/models/characters/forge_shared_clips.glb";

const _tmpDesiredPos = new THREE.Vector3();
const _tmpDesiredQuat = new THREE.Quaternion();
const _tmpUnitScale = new THREE.Vector3(1, 1, 1);
const _tmpDesiredMat = new THREE.Matrix4();
const _tmpTargetWorldMat = new THREE.Matrix4();
const _tmpToPos = new THREE.Vector3();
const _tmpToQuat = new THREE.Quaternion();
const _tmpToScale = new THREE.Vector3(1, 1, 1);
const _tmpFromPos = new THREE.Vector3();
const _tmpFromQuat = new THREE.Quaternion();
const _tmpBlendPos = new THREE.Vector3();
const _tmpBlendQuat = new THREE.Quaternion();
const _tmpBlendWorldMat = new THREE.Matrix4();
const _tmpInvParentMat = new THREE.Matrix4();
const _tmpLocalMat = new THREE.Matrix4();
const _sparkLocalX = new THREE.Vector3();
const _sparkLocalY = new THREE.Vector3();
const _sparkStreakDir = new THREE.Vector3();

function _smoothFalloff(val, inner, outer) {
  if (val >= outer) return 0.0;
  if (val <= inner) return 1.0;
  const t = (outer - val) / Math.max(1e-6, outer - inner);
  return t * t * (3.0 - 2.0 * t);
}

function _makeRgbaDataTex(data, w, h, wrap = THREE.ClampToEdgeWrapping) {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildRadialGlowTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2.0 - 1.0;
    const isBorderY = y === 0 || y === size - 1;
    for (let x = 0; x < size; x++) {
      if (isBorderY || x === 0 || x === size - 1) continue;
      const idx = (y * size + x) * 4;
      const r = Math.hypot(((x + 0.5) / size) * 2.0 - 1.0, v);
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(clamp(Math.exp(-r * r * 5.5) * _smoothFalloff(r, 0.85, 1.0), 0.0, 1.0) * 255);
    }
  }
  return _makeRgbaDataTex(data, size, size);
}

export function buildStreakLanceTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2.0 - 1.0;
    const isBorderY = y === 0 || y === size - 1;
    for (let x = 0; x < size; x++) {
      if (isBorderY || x === 0 || x === size - 1) continue;
      const idx = (y * size + x) * 4;
      const au = Math.abs(((x + 0.5) / size) * 2.0 - 1.0);
      const av = Math.abs(v);
      const alpha = Math.exp(-au * 6.0) * _smoothFalloff(au, 0.85, 1.0) * Math.pow(Math.max(0.0, 1.0 - av), 1.4) * _smoothFalloff(av, 0.90, 1.0);
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(clamp(alpha, 0.0, 1.0) * 255);
    }
  }
  return _makeRgbaDataTex(data, size, size);
}

function buildRibbonFeatherTexture(width = 128, height = 64) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v01 = (y + 0.5) / height;
    const tailFade = y === height - 1 ? 0.0 : Math.pow(Math.max(0.0, 1.0 - v01), 1.18) * _smoothFalloff(v01, 0.86, 1.0);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const u01 = (x + 0.5) / width;
      const hiltFade = x === 0 ? 0.0 : _smoothFalloff(1.0 - u01, 0.76, 1.0);
      const tipCap = x === width - 1 ? 0.0 : _smoothFalloff(u01, 0.95, 1.0);
      const outerArc = Math.exp(-Math.pow((u01 - 0.80) / 0.16, 2.0));
      const innerFilament = 0.58 * Math.exp(-Math.pow((u01 - 0.40) / 0.075, 2.0));
      const profile = Math.min(1.0, (0.34 + 0.72 * outerArc + innerFilament) * (0.86 + 0.14 * Math.sin(u01 * Math.PI * 26.0)));
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(clamp(tailFade * hiltFade * tipCap * profile, 0.0, 1.0) * 255);
    }
  }
  return _makeRgbaDataTex(data, width, height);
}

export function buildShockwaveRingTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2.0 - 1.0;
    const isBorderY = y === 0 || y === size - 1;
    for (let x = 0; x < size; x++) {
      if (isBorderY || x === 0 || x === size - 1) continue;
      const idx = (y * size + x) * 4;
      const r = Math.hypot(((x + 0.5) / size) * 2.0 - 1.0, v);
      const ring = Math.exp(-Math.pow((r - 0.74) / 0.14, 2.0)) * _smoothFalloff(r, 0.88, 1.0) + 0.04 * _smoothFalloff(r, 0.0, 0.78);
      data[idx] = data[idx + 1] = data[idx + 2] = 255;
      data[idx + 3] = Math.round(clamp(ring, 0.0, 1.0) * 255);
    }
  }
  return _makeRgbaDataTex(data, size, size);
}

export function buildCoinGemTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2.0 - 1.0;
    const isBorderY = y === 0 || y === size - 1;
    for (let x = 0; x < size; x++) {
      if (isBorderY || x === 0 || x === size - 1) continue;
      const idx = (y * size + x) * 4;
      const u = ((x + 0.5) / size) * 2.0 - 1.0;
      const au = Math.abs(u), av = Math.abs(v);
      const octR = Math.max(au, av, (au + av) * 0.7071);
      const body = _smoothFalloff(octR, 0.74, 0.90);
      const rimSpec = 0.38 * Math.exp(-Math.pow((octR - 0.66) / 0.085, 2.0));
      const glint = 0.35 * Math.exp(-Math.pow((u + 0.24) / 0.26, 2.0) - Math.pow((v + 0.24) / 0.26, 2.0));
      const c8 = Math.round(clamp(0.72 + rimSpec + glint, 0.0, 1.0) * 255);
      data[idx] = data[idx + 1] = data[idx + 2] = c8;
      data[idx + 3] = Math.round(body * 255);
    }
  }
  return _makeRgbaDataTex(data, size, size);
}

let _sharedWovenLinenNormalTex = null;
let _sharedShieldFractureTex = null;

export function buildShieldFractureEmissiveTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const rayAngles = [-2.68, -1.82, -0.94, -0.18, 0.64, 1.48, 2.36];
  for (let y = 0; y < size; y++) {
    const v = ((y + 0.5) / size) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 2.0 - 1.0;
      const r = Math.hypot(u, v);
      const th = Math.atan2(v, u);
      let crack = 0.0;

      for (let i = 0; i < rayAngles.length; i++) {
        const jag = 0.09 * Math.sin(r * 19.0 + i * 2.1) + 0.045 * Math.cos(r * 37.0 - i * 1.4);
        let dAng = Math.abs(Math.atan2(Math.sin(th - (rayAngles[i] + jag)), Math.cos(th - (rayAngles[i] + jag))));
        const arcDist = dAng * Math.max(0.14, r);
        const vein = Math.exp(-Math.pow(arcDist / 0.022, 2.0)) * _smoothFalloff(r, 0.65, 1.15);
        crack = Math.max(crack, vein);
      }
      for (const ringR of [0.36, 0.68]) {
        const wobble = 0.04 * Math.sin(th * 5.0 + ringR * 9.0);
        const ringCrack = 0.78 * Math.exp(-Math.pow((r - (ringR + wobble)) / 0.020, 2.0));
        crack = Math.max(crack, ringCrack);
      }

      const c8 = Math.round(clamp(crack, 0.0, 1.0) * 255);
      const idx = (y * size + x) * 4;
      data[idx] = c8;
      data[idx + 1] = c8;
      data[idx + 2] = c8;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildWovenLinenNormalTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  const threads = 16; // 16 warp x 16 weft threads per tile -> crisp over/under weave
  const freq = (threads * Math.PI * 2.0) / size;
  const hAt = (px, py) => {
    const x = ((px % size) + size) % size;
    const y = ((py % size) + size) % size;
    const uSin = Math.sin(x * freq);
    const vSin = Math.sin(y * freq);
    const warp = Math.abs(Math.cos(x * freq * 0.5));
    const weft = Math.abs(Math.cos(y * freq * 0.5));
    const overUnder = uSin * vSin >= 0 ? 1.0 : -1.0;
    const warpCrown = (0.62 + 0.22 * overUnder) * Math.pow(Math.max(0, Math.cos((x * threads * Math.PI) / size)), 0.7);
    const weftCrown = (0.62 - 0.22 * overUnder) * Math.pow(Math.max(0, Math.cos((y * threads * Math.PI) / size)), 0.7);
    const slub = 0.12 * Math.sin(x * 0.21 + y * 0.07) + 0.10 * Math.cos(y * 0.27 - x * 0.05);
    return Math.max(warpCrown, weftCrown) + 0.08 * (warp + weft) + slub;
  };
  const strength = 2.65;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function evaluateLightningDoubleFlicker(ageSec, durationSec = 0.44) {
  if (!(ageSec > 0) || !(durationSec > 0) || ageSec >= durationSec) return 0.0;
  const u = ageSec / durationSec;
  const edgeTaper = Math.sin(Math.PI * u);
  const stroke1 = Math.exp(-Math.pow((u - 0.16) / 0.085, 2.0));
  const stroke2 = 0.86 * Math.exp(-Math.pow((u - 0.54) / 0.135, 2.0));
  return clamp((stroke1 + stroke2) * Math.min(1.0, edgeTaper * 2.4), 0.0, 1.0);
}

export const CANONICAL_SPINE_CHAIN = Object.freeze([
  "pelvis",
  "spine_01",
  "spine_02",
  "spine_03",
  "neck_01",
  "head",
]);

export function ensureThreeClipSpineRestGuard(threeClip, boneByName = null, targetParsed = null) {
  if (!threeClip || !Array.isArray(threeClip.tracks)) return threeClip;
  if (!boneByName && !targetParsed) return threeClip;

  const trackedQuatBones = new Set();
  for (const trk of threeClip.tracks) {
    const nm = String(trk?.name || "");
    if (nm.endsWith(".quaternion")) {
      const bonePart = nm.slice(0, -".quaternion".length);
      trackedQuatBones.add(bonePart);
      trackedQuatBones.add(bonePart.replace(/\./g, ""));
    }
  }

  const missingTracks = [];
  const dur = Math.max(1e-3, Number(threeClip.duration) || 0.0333);
  const times = new Float32Array([0, dur]);

  for (const jointName of CANONICAL_SPINE_CHAIN) {
    const boneObj = boneByName ? resolveThreeMountObject(boneByName, jointName, jointName) : null;
    let parsedNode = null;
    if (!boneObj && targetParsed && Array.isArray(targetParsed.nodes)) {
      parsedNode = targetParsed.nodes.find(
        (n) => n.name === jointName || n.name?.replace(/\./g, "") === jointName
      );
    }
    const trackNodeName = boneObj?.name || parsedNode?.name || null;
    if (!trackNodeName) continue;
    if (
      trackedQuatBones.has(trackNodeName) ||
      trackedQuatBones.has(trackNodeName.replace(/\./g, "")) ||
      trackedQuatBones.has(jointName)
    ) {
      continue;
    }

    let rx = 0, ry = 0, rz = 0, rw = 1;
    if (boneObj?.userData?.ibBindRestQuat) {
      const q = boneObj.userData.ibBindRestQuat;
      rx = q.x; ry = q.y; rz = q.z; rw = q.w;
    } else if (boneObj?.quaternion) {
      rx = boneObj.quaternion.x;
      ry = boneObj.quaternion.y;
      rz = boneObj.quaternion.z;
      rw = boneObj.quaternion.w;
    } else if (parsedNode?.rotation) {
      rx = parsedNode.rotation[0];
      ry = parsedNode.rotation[1];
      rz = parsedNode.rotation[2];
      rw = parsedNode.rotation[3];
    }
    missingTracks.push(
      new THREE.QuaternionKeyframeTrack(
        `${trackNodeName}.quaternion`,
        times,
        new Float32Array([rx, ry, rz, rw, rx, ry, rz, rw])
      )
    );
  }

  if (missingTracks.length === 0) return threeClip;
  const guarded = new THREE.AnimationClip(threeClip.name, threeClip.duration, [
    ...threeClip.tracks,
    ...missingTracks,
  ]);
  guarded.userData = {
    ...threeClip.userData,
    ibSpineRestTracksAdded: (threeClip.userData?.ibSpineRestTracksAdded || 0) + missingTracks.length,
  };
  return guarded;
}

export function parsedClipToThreeAnimationClip(parsedAnim, options = null) {
  if (!parsedAnim || !Array.isArray(parsedAnim.channels)) return null;

  const targetParsed = options?.targetParsed || null;
  const sharedClipsParsed = options?.sharedClipsParsed || null;
  const boneByName = options?.boneByName || null;

  let effectiveAnim = parsedAnim;
  let retargetedByGuard = false;

  if (targetParsed && sharedClipsParsed && Array.isArray(sharedClipsParsed.animations)) {
    const isEmbeddedOnTarget =
      Array.isArray(targetParsed.animations) && targetParsed.animations.includes(parsedAnim);
    const alreadyRetargetedForTarget = parsedAnim._ibRetargetedForParsed === targetParsed;
    const isCachedRetargetForTarget =
      targetParsed._sharedRetargetCache instanceof Map &&
      Array.from(targetParsed._sharedRetargetCache.values()).includes(parsedAnim);

    if (!isEmbeddedOnTarget && !alreadyRetargetedForTarget && !isCachedRetargetForTarget) {
      const rawSrc =
        (Array.isArray(parsedAnim.channels) && parsedAnim.channels.length > 0
          ? parsedAnim
          : sharedClipsParsed.animations.find((a) => a.name === parsedAnim.name)) || parsedAnim;
      const ret = retargetSharedClipToParsed(rawSrc, sharedClipsParsed, targetParsed);
      if (ret) {
        ret._ibRetargetedForParsed = targetParsed;
        effectiveAnim = ret;
        retargetedByGuard = true;
      }
    }
  }

  const tracks = [];
  for (const ch of effectiveAnim.channels) {
    if (!ch.targetNodeName) continue;
    const samp = effectiveAnim.samplers[ch.samplerIndex];
    if (!samp || !samp.input || !samp.output || samp.input.length === 0) continue;

    const resolvedBone = boneByName
      ? resolveThreeMountObject(boneByName, ch.targetNodeName, ch.targetNodeName)
      : null;
    const nodeName = resolvedBone?.name || ch.targetNodeName;

    const stride = ch.path === "rotation" ? 4 : 3;
    const nKeys = samp.input.length;
    let outVals = samp.output;
    if (samp.interpolation === "CUBICSPLINE" && outVals.length === nKeys * stride * 3) {
      const unpacked = new Float32Array(nKeys * stride);
      for (let k = 0; k < nKeys; k++) {
        const srcOff = (k * 3 + 1) * stride;
        for (let c = 0; c < stride; c++) unpacked[k * stride + c] = outVals[srcOff + c];
      }
      outVals = unpacked;
    }

    const interpMode =
      samp.interpolation === "STEP" ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;

    if (ch.path === "rotation") {
      tracks.push(
        new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, samp.input, outVals, interpMode)
      );
    } else if (ch.path === "translation") {
      tracks.push(
        new THREE.VectorKeyframeTrack(`${nodeName}.position`, samp.input, outVals, interpMode)
      );
    } else if (ch.path === "scale") {
      tracks.push(
        new THREE.VectorKeyframeTrack(`${nodeName}.scale`, samp.input, outVals, interpMode)
      );
    }
  }
  if (tracks.length === 0) return null;
  let clip = new THREE.AnimationClip(effectiveAnim.name, effectiveAnim.duration, tracks);
  clip.userData = {
    ibRetargetedByGuard: retargetedByGuard,
    ibSpineRestTracksAdded: 0,
  };
  if (boneByName || targetParsed) {
    clip = ensureThreeClipSpineRestGuard(clip, boneByName, targetParsed);
  }
  return clip;
}

export function resolveThreeMountObject(boneByName, slotOrKey, targetBoneName = null) {
  if (!boneByName) return null;
  const tryLookup = (name) => {
    if (!name) return null;
    if (boneByName.has(name)) return boneByName.get(name);
    const sanitized = String(name).replace(/\./g, "");
    if (sanitized && boneByName.has(sanitized)) return boneByName.get(sanitized);
    return null;
  };

  const direct = tryLookup(targetBoneName);
  if (direct) return direct;

  for (const key of [targetBoneName, targetBoneName?.replace(/\./g, ""), slotOrKey]) {
    if (!key) continue;
    const cands = BONE_NAME_ALIASES[key];
    if (cands) {
      for (const c of cands) {
        const hit = tryLookup(c);
        if (hit) return hit;
      }
    }
  }
  return tryLookup(slotOrKey);
}

export const ZONE_SKY_PANORAMAS = {
  ZONE_A: "assets/textures/sky_storm_cliffs.webp",
  ZONE_B: "assets/textures/sky_storm_cliffs.webp",
  ZONE_STORE_STORM: "assets/textures/sky_storm_cliffs.webp",
  ZONE_C: "assets/textures/sky_throne_golden.webp",
  ZONE_C_HOLOGRAM: "assets/textures/sky_throne_golden.webp",
  ZONE_D_DUNGEON: "assets/textures/sky_rebirth_cavern.webp",
  ZONE_D_REBIRTH: "assets/textures/sky_rebirth_cavern.webp",
};

const BLOODLINE_ATMOSPHERE_PRESETS = {
  GOLDEN_STORM_BREAK: { presetId: "GOLDEN_STORM_BREAK", label: "Golden Storm-Break", sunHex: 0xfff0d4, sunScale: [1.0, 1.0, 1.0], sunIntensity: 1.75, azimuthShiftRad: 0.0, elevScale: 1.0, hemiSkyScale: [1.0, 1.0, 1.0], hemiSkyMin: [0.24, 0.28, 0.34], hemiGroundRGB: [0.09, 0.09, 0.11], studioFillRGB: [0.74, 0.84, 0.98], studioFillIntensity: 0.26, rimScale: [1.0, 1.0, 1.0], rimIntensity: 0.68, fogScale: [1.0, 1.0, 1.0], fogDensityScale: 1.0, envIntensityScale: 1.0, bgIntensityScale: 1.0, lightningCooldownRange: [9.0, 15.0], heightenedEclipseLightning: false },
  CRIMSON_DUSK: { presetId: "CRIMSON_DUSK", label: "Amber-Crimson Dusk", sunHex: 0xffa860, sunScale: [1.18, 0.68, 0.40], sunIntensity: 1.82, azimuthShiftRad: 0.52, elevScale: 0.64, hemiSkyScale: [0.96, 0.76, 1.20], hemiSkyMin: [0.25, 0.22, 0.36], hemiGroundRGB: [0.12, 0.09, 0.11], studioFillRGB: [0.86, 0.74, 0.94], studioFillIntensity: 0.28, rimScale: [1.25, 0.76, 0.58], rimIntensity: 0.80, fogScale: [1.16, 0.78, 0.74], fogDensityScale: 1.06, envIntensityScale: 0.96, bgIntensityScale: 0.92, lightningCooldownRange: [9.0, 15.0], heightenedEclipseLightning: false },
  SILVER_MOONLIGHT_TEMPEST: { presetId: "SILVER_MOONLIGHT_TEMPEST", label: "Silver-Blue Moonlight Tempest", sunHex: 0xb8d8ff, sunScale: [0.72, 0.88, 1.25], sunIntensity: 1.64, azimuthShiftRad: -0.46, elevScale: 0.92, hemiSkyScale: [0.86, 1.02, 1.34], hemiSkyMin: [0.22, 0.29, 0.40], hemiGroundRGB: [0.08, 0.10, 0.14], studioFillRGB: [0.70, 0.86, 1.0], studioFillIntensity: 0.30, rimScale: [0.80, 1.08, 1.34], rimIntensity: 0.90, fogScale: [0.78, 0.92, 1.18], fogDensityScale: 1.04, envIntensityScale: 0.95, bgIntensityScale: 0.85, lightningCooldownRange: [7.0, 12.0], heightenedEclipseLightning: false },
  HIGH_GOLD_ZENITH: { presetId: "HIGH_GOLD_ZENITH", label: "High-Gold Zenith Break", sunHex: 0xfff6dc, sunScale: [1.10, 1.04, 0.85], sunIntensity: 1.88, azimuthShiftRad: 0.24, elevScale: 1.26, hemiSkyScale: [1.08, 1.06, 0.96], hemiSkyMin: [0.28, 0.29, 0.30], hemiGroundRGB: [0.11, 0.10, 0.09], studioFillRGB: [0.90, 0.90, 0.96], studioFillIntensity: 0.28, rimScale: [1.10, 1.04, 0.88], rimIntensity: 0.74, fogScale: [1.06, 1.02, 0.90], fogDensityScale: 0.92, envIntensityScale: 1.06, bgIntensityScale: 1.05, lightningCooldownRange: [10.0, 16.0], heightenedEclipseLightning: false },
  BLOOD_ECLIPSE: { presetId: "BLOOD_ECLIPSE", label: "Dark Deathless Blood-Eclipse", sunHex: 0xff4838, sunScale: [1.32, 0.48, 0.42], sunIntensity: 1.62, azimuthShiftRad: -0.38, elevScale: 0.76, hemiSkyScale: [0.78, 0.80, 1.12], hemiSkyMin: [0.27, 0.29, 0.42], hemiGroundRGB: [0.12, 0.09, 0.13], studioFillRGB: [0.70, 0.76, 0.96], studioFillIntensity: 0.38, rimScale: [1.44, 0.42, 0.48], rimIntensity: 0.98, fogScale: [0.86, 0.48, 0.56], fogDensityScale: 1.10, envIntensityScale: 0.94, bgIntensityScale: 0.78, lightningCooldownRange: [4.2, 7.6], heightenedEclipseLightning: true },
};

function _resolveCanonicalZoneObject(zoneIdOrObj, fallbackZone = ZONE_PALETTES.ZONE_A) {
  if (zoneIdOrObj && typeof zoneIdOrObj === "object" && zoneIdOrObj.sunDir) {
    return zoneIdOrObj;
  }
  const raw = String(zoneIdOrObj || "").toUpperCase();
  if (ZONE_PALETTES[raw]) return ZONE_PALETTES[raw];
  if (raw.includes("STORE")) return ZONE_PALETTES.ZONE_STORE_STORM;
  if (raw.includes("REBIRTH")) return ZONE_PALETTES.ZONE_D_REBIRTH;
  if (raw.includes("ZONE_D") || raw.includes("DUNGEON")) return ZONE_PALETTES.ZONE_D_DUNGEON;
  if (raw.includes("ZONE_C") || raw.includes("THRONE")) return ZONE_PALETTES.ZONE_C;
  if (raw.includes("ZONE_B") || raw.includes("HALL")) return ZONE_PALETTES.ZONE_B;
  if (raw.includes("ZONE_A") || raw.includes("EXTERIOR")) return ZONE_PALETTES.ZONE_A;
  return fallbackZone || ZONE_PALETTES.ZONE_A;
}

export function computeBloodlineAtmosphereProfile(bloodlineNum = 1, zoneId = "ZONE_A") {
  const bl = Number.isFinite(Number(bloodlineNum)) ? Math.trunc(Number(bloodlineNum)) : 1;
  const baseZone = _resolveCanonicalZoneObject(zoneId, ZONE_PALETTES.ZONE_A);

  let preset;
  if (bl < 0) {
    preset = BLOODLINE_ATMOSPHERE_PRESETS.BLOOD_ECLIPSE;
  } else if (bl <= 1) {
    preset = BLOODLINE_ATMOSPHERE_PRESETS.GOLDEN_STORM_BREAK;
  } else {
    const cycleIdx = ((bl - 1) % 4 + 4) % 4;
    preset =
      cycleIdx === 0
        ? BLOODLINE_ATMOSPHERE_PRESETS.GOLDEN_STORM_BREAK
        : cycleIdx === 1
          ? BLOODLINE_ATMOSPHERE_PRESETS.CRIMSON_DUSK
          : cycleIdx === 2
            ? BLOODLINE_ATMOSPHERE_PRESETS.SILVER_MOONLIGHT_TEMPEST
            : BLOODLINE_ATMOSPHERE_PRESETS.HIGH_GOLD_ZENITH;
  }

  const rawSd = Vec3.normalize(Vec3.create(), baseZone.sunDir);
  const ca = Math.cos(preset.azimuthShiftRad);
  const sa = Math.sin(preset.azimuthShiftRad);
  const rx = rawSd[0] * ca - rawSd[2] * sa;
  const rz = rawSd[0] * sa + rawSd[2] * ca;
  const ry = clamp(rawSd[1] * preset.elevScale, 0.24, 0.96);
  const sunDir = Vec3.normalize(Vec3.create(), [rx, ry, rz]);

  const sunColorRGB = [
    clamp((baseZone.sunColor[0] / 2.5) * preset.sunScale[0], 0.08, 1.25),
    clamp((baseZone.sunColor[1] / 2.5) * preset.sunScale[1], 0.08, 1.25),
    clamp((baseZone.sunColor[2] / 2.5) * preset.sunScale[2], 0.08, 1.25),
  ];

  let hemiSkyRGB = [
    Math.max(preset.hemiSkyMin[0], baseZone.shadowSkyColor[0] * 1.20 * preset.hemiSkyScale[0]),
    Math.max(preset.hemiSkyMin[1], baseZone.shadowSkyColor[1] * 1.20 * preset.hemiSkyScale[1]),
    Math.max(preset.hemiSkyMin[2], baseZone.shadowSkyColor[2] * 1.20 * preset.hemiSkyScale[2]),
  ];

  let studioFillIntensity = preset.studioFillIntensity;
  if (baseZone.id === "ZONE_D_DUNGEON") {
    hemiSkyRGB = [
      hemiSkyRGB[0] * 1.10 + 0.014,
      hemiSkyRGB[1] * 1.10 + 0.022,
      hemiSkyRGB[2] * 1.10 + 0.030,
    ];
    studioFillIntensity = preset.studioFillIntensity * 1.10;
  }

  const calcReadability = (sky, fillInt) =>
    0.2126 * sky[0] + 0.7152 * sky[1] + 0.0722 * sky[2] + fillInt * 0.42;
  let ambientReadability = calcReadability(hemiSkyRGB, studioFillIntensity);
  if (ambientReadability < 0.30) {
    const lift = (0.30 - ambientReadability) + 0.015;
    hemiSkyRGB = [hemiSkyRGB[0] + lift, hemiSkyRGB[1] + lift, hemiSkyRGB[2] + lift];
    ambientReadability = calcReadability(hemiSkyRGB, studioFillIntensity);
  }

  const rimColorRGB = [
    clamp(baseZone.rimColor[0] * preset.rimScale[0], 0.05, 1.25),
    clamp(baseZone.rimColor[1] * preset.rimScale[1], 0.05, 1.25),
    clamp(baseZone.rimColor[2] * preset.rimScale[2], 0.05, 1.25),
  ];

  const fogColorRGB = [
    clamp(baseZone.fogColor[0] * preset.fogScale[0], 0.02, 0.95),
    clamp(baseZone.fogColor[1] * preset.fogScale[1], 0.02, 0.95),
    clamp(baseZone.fogColor[2] * preset.fogScale[2], 0.02, 0.95),
  ];

  return {
    bloodlineNum: bl,
    zoneId: baseZone.id,
    presetId: preset.presetId,
    label: preset.label,
    sunHex: preset.sunHex,
    sunDir: [sunDir[0], sunDir[1], sunDir[2]],
    sunColorRGB,
    sunIntensity: preset.sunIntensity,
    hemiSkyRGB,
    hemiGroundRGB: [...preset.hemiGroundRGB],
    studioFillRGB: [...preset.studioFillRGB],
    studioFillIntensity,
    rimColorRGB,
    rimIntensity: preset.rimIntensity,
    fogColorRGB,
    fogDensity: baseZone.fogDensity * 0.85 * preset.fogDensityScale,
    envIntensityScale: preset.envIntensityScale,
    bgIntensityScale: preset.bgIntensityScale,
    lightningCooldownRange: [...preset.lightningCooldownRange],
    heightenedEclipseLightning: preset.heightenedEclipseLightning,
    ambientReadability,
  };
}

export function detectMobileGPUFastPath(options = {}) {
  if (typeof options.mobileFastPath === "boolean") {
    return options.mobileFastPath;
  }
  try {
    const search = globalThis.location?.search || "";
    if (search) {
      const sp = new URLSearchParams(search);
      const q = String(sp.get("quality") || "").toLowerCase();
      if (q === "desktop" || q === "ultra") return false;
      if (q === "mobile" || sp.get("mobile") === "1") return true;
    }
    const nav = globalThis.navigator;
    if (nav) {
      const ua = String(nav.userAgent || "");
      if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua)) return true;
      if (nav.platform === "MacIntel" && Number(nav.maxTouchPoints || 0) > 1) return true;
    }
  } catch {
  }
  return false;
}

export function upgradeToPhysicalMaterial(srcMat, assetHint = "", { mobileFastPath = false } = {}) {
  if (!srcMat) return new THREE.MeshPhysicalMaterial({ color: 0x9aa2ad, metalness: 0.85, roughness: 0.3 });
  if (srcMat.isMeshPhysicalMaterial && srcMat.userData?.ibUpgraded) return srcMat;

  const nameLower = `${srcMat.name || ""} ${assetHint || ""}`.toLowerCase();
  const metal = srcMat.metalness ?? 0.5;
  const rough = srcMat.roughness ?? 0.5;

  const isDeathlessOrScifi =
    nameLower.includes("gold") ||
    nameLower.includes("aegis") ||
    nameLower.includes("infinity") ||
    nameLower.includes("scifi") ||
    nameLower.includes("obsidian") ||
    nameLower.includes("wpn_43") ||
    nameLower.includes("arm_06") ||
    nameLower.includes("titan_07") ||
    nameLower.includes("titan_08") ||
    nameLower.includes("titan_28");

  const isForgedBladeOrSteel =
    metal >= 0.6 &&
    (nameLower.includes("wpn_") ||
      nameLower.includes("steel") ||
      nameLower.includes("damascene") ||
      nameLower.includes("iron") ||
      nameLower.includes("plate") ||
      nameLower.includes("siris") ||
      nameLower.includes("hlm_") ||
      nameLower.includes("shd_"));

  const isClothOrLeather =
    metal < 0.28 &&
    (nameLower.includes("leather") ||
      nameLower.includes("cloth") ||
      nameLower.includes("banner") ||
      nameLower.includes("burlap") ||
      nameLower.includes("wood") ||
      nameLower.includes("bark"));

  const isWetTimberPlank =
    metal < 0.38 &&
    (nameLower.includes("planks_wood") || nameLower.includes("env_planks") || nameLower.includes("drawbridge"));

  const isWovenBanner =
    metal < 0.28 &&
    (nameLower.includes("banner") || nameLower.includes("burlap"));

  const isWetStoneOrMarbleFloor =
    metal < 0.35 &&
    (nameLower.includes("courtyard_stone") ||
      nameLower.includes("bridge_stone") ||
      nameLower.includes("vault_marble") ||
      nameLower.includes("scifi_rebirth_white"));

  const isArchitecturalStone =
    metal < 0.38 &&
    (isWetStoneOrMarbleFloor ||
      nameLower.includes("stone") ||
      nameLower.includes("brick") ||
      nameLower.includes("masonry") ||
      nameLower.includes("marble") ||
      nameLower.includes("rock") ||
      nameLower.includes("cliff") ||
      nameLower.includes("ruin") ||
      nameLower.includes("slate") ||
      nameLower.includes("plaster") ||
      nameLower.includes("arenas/"));

  const isRebirthStage =
    nameLower.includes("node_18") ||
    nameLower.includes("rebirth") ||
    nameLower.includes("stage_18") ||
    nameLower.includes("vat");

  const hasEmissive = Boolean(
    srcMat.emissiveMap ||
      (srcMat.emissive && srcMat.emissive.r + srcMat.emissive.g + srcMat.emissive.b > 0.01)
  );

  const ormMap = srcMat.aoMap || srcMat.metalnessMap || srcMat.roughnessMap || null;
  if (isWovenBanner && !srcMat.userData?.ibEmbeddedWeaveNormal) {
    if (!_sharedWovenLinenNormalTex) {
      _sharedWovenLinenNormalTex = buildWovenLinenNormalTexture(128);
    }
  }
  const effectiveNormalMap = isWovenBanner && _sharedWovenLinenNormalTex ? _sharedWovenLinenNormalTex : (srcMat.normalMap || null);
  const stoneNormalScale = isWovenBanner ? 1.55 : isArchitecturalStone ? 1.35 : 1.22;

  const phys = new THREE.MeshPhysicalMaterial({
    name: srcMat.name || "ib_physical",
    color: srcMat.color ? srcMat.color.clone() : new THREE.Color(1, 1, 1),
    map: srcMat.map || null,
    normalMap: effectiveNormalMap,
    normalScale: new THREE.Vector2(stoneNormalScale, stoneNormalScale),
    roughnessMap: srcMat.roughnessMap || null,
    metalnessMap: srcMat.metalnessMap || null,
    aoMap: ormMap,
    aoMapIntensity: ormMap ? 0.94 : 0.0,
    emissive: srcMat.emissive ? srcMat.emissive.clone() : new THREE.Color(0, 0, 0),
    emissiveMap: srcMat.emissiveMap || null,
    emissiveIntensity: hasEmissive ? (isRebirthStage ? 0.75 : 1.05) : 1.0,
    metalness: metal,
    roughness: clamp(rough, 0.055, 1.0),
    side: srcMat.side ?? THREE.FrontSide,
    transparent: Boolean(srcMat.transparent),
    opacity: srcMat.opacity ?? 1.0,
    alphaTest: srcMat.alphaTest || 0.0,
    envMapIntensity: isWetStoneOrMarbleFloor ? 0.84 : isWetTimberPlank ? 0.78 : isDeathlessOrScifi ? 0.82 : isForgedBladeOrSteel ? 0.75 : 0.62,
    anisotropy: isForgedBladeOrSteel ? 0.65 : isDeathlessOrScifi ? 0.38 : 0.0,
    anisotropyRotation: 0.35,
    clearcoat: isDeathlessOrScifi ? 0.62 : isWetStoneOrMarbleFloor ? 0.26 : isWetTimberPlank ? 0.24 : isForgedBladeOrSteel ? 0.18 : 0.0,
    clearcoatRoughness: isWetStoneOrMarbleFloor ? 0.14 : isWetTimberPlank ? 0.16 : isDeathlessOrScifi ? 0.16 : 0.28,
    sheen: isWovenBanner ? 0.65 : isClothOrLeather ? 0.48 : 0.0,
    sheenRoughness: isWovenBanner ? 0.58 : isClothOrLeather ? 0.68 : 1.0,
    sheenColor: isWovenBanner ? new THREE.Color(0.45, 0.18, 0.18) : isClothOrLeather ? new THREE.Color(0.32, 0.25, 0.19) : new THREE.Color(0, 0, 0),
  });

  const maxAniso = mobileFastPath ? 4 : 8;
  for (const tex of [phys.map, phys.normalMap, phys.roughnessMap, phys.metalnessMap, phys.aoMap, phys.emissiveMap]) {
    if (tex) {
      tex.anisotropy = maxAniso;
    }
  }

  if (isArchitecturalStone && nameLower.includes("arenas/") && !isRebirthStage && !hasEmissive) {
    phys.customProgramCacheKey = () => "ib_arena_stone_ground_moss_puddle_v2";
    phys.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vIbWorldPos;\nvarying vec3 vIbWorldNormal;"
        )
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvIbWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvIbWorldNormal = normalize(mat3(modelMatrix) * objectNormal);"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vIbWorldPos;\nvarying vec3 vIbWorldNormal;"
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
          float ibPuddleMask = 0.0;
          {
            float ibWallMask = 1.0 - smoothstep(0.38, 0.72, abs(vIbWorldNormal.y));
            if (ibWallMask > 0.001 && vIbWorldPos.y >= -0.35 && vIbWorldPos.y <= 1.65) {
              float ibStreak = 0.5 + 0.5 * sin(vIbWorldPos.x * 3.7 + vIbWorldPos.z * 3.1) * cos(vIbWorldPos.x * 7.3 - vIbWorldPos.z * 5.9);
              float ibTopH = 1.18 + 0.34 * ibStreak;
              float ibDamp = (1.0 - smoothstep(0.0, ibTopH, max(0.0, vIbWorldPos.y))) * ibWallMask;
              vec3 ibMossTint = mix(vec3(0.46, 0.53, 0.40), vec3(0.62, 0.60, 0.54), ibStreak);
              diffuseColor.rgb *= mix(vec3(1.0), ibMossTint, ibDamp * 0.62);
            }
            if (vIbWorldNormal.y > 0.84 && vIbWorldPos.y >= -0.15 && vIbWorldPos.y <= 0.35) {
              float ibPw1 = sin(vIbWorldPos.x * 1.75 + vIbWorldPos.z * 1.15) * cos(vIbWorldPos.x * 1.28 - vIbWorldPos.z * 1.62);
              float ibPw2 = 0.52 * sin(vIbWorldPos.x * 3.40 - vIbWorldPos.z * 2.75 + 0.8);
              ibPuddleMask = smoothstep(0.22, 0.68, 0.50 + 0.42 * (ibPw1 + ibPw2));
              diffuseColor.rgb *= mix(1.0, 0.60, ibPuddleMask);
            }
          }`
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          {
            float ibWallMaskR = 1.0 - smoothstep(0.38, 0.72, abs(vIbWorldNormal.y));
            if (ibWallMaskR > 0.001 && vIbWorldPos.y >= -0.35 && vIbWorldPos.y <= 1.45) {
              float ibWetBase = (1.0 - smoothstep(0.0, 1.25, max(0.0, vIbWorldPos.y))) * ibWallMaskR;
              roughnessFactor = max(0.18, roughnessFactor * (1.0 - 0.24 * ibWetBase));
            }
            if (ibPuddleMask > 0.001) {
              roughnessFactor = mix(roughnessFactor, 0.055, ibPuddleMask * 0.88);
            }
          }`
        )
        .replace(
          "#include <lights_fragment_end>",
          `#include <lights_fragment_end>
          if (ibPuddleMask > 0.001) {
            vec3 ibPuddleView = normalize( vViewPosition );
            float ibPuddleFres = pow( 1.0 - clamp( abs( dot( normalize( normal ), ibPuddleView ) ), 0.0, 1.0 ), 2.6 );
            reflectedLight.indirectSpecular += min( vec3( 0.105 ), vec3( 0.105, 0.078, 0.042 ) * ( 0.28 + 0.72 * ibPuddleFres ) * ibPuddleMask );
          }`
        );
    };
    phys.userData.ibGroundMossAO = true;
    phys.userData.ibWetFlagstonePuddles = true;
  } else if (!nameLower.includes("arenas/") && (isForgedBladeOrSteel || isDeathlessOrScifi)) {
    const isDamascusBronzeSet =
      nameLower.includes("ashen_knight") ||
      nameLower.includes("siris_arm_04") ||
      nameLower.includes("hlm_26");
    if (nameLower.includes("hlm_26_shell")) {
      phys.color.setHex(0x464e5a);
      phys.roughness = 0.25;
      phys.metalness = 0.90;
      phys.anisotropy = 0.72;
    } else if (nameLower.includes("hlm_26_trim")) {
      phys.color.setHex(0xb88d4c);
      phys.roughness = 0.25;
      phys.metalness = 0.92;
    }
    phys.sheen = Math.min(0.18, Math.max(phys.sheen || 0.0, 0.14));
    phys.sheenRoughness = 0.36;
    phys.sheenColor = new THREE.Color(0.14, 0.18, 0.24);
    const applyDamascusShader = isDamascusBronzeSet && !nameLower.includes("hlm_26_trim");
    phys.customProgramCacheKey = () =>
      applyDamascusShader ? "ib_actor_damascus_fresnel_v3" : "ib_actor_fresnel_rim_v2";
    phys.onBeforeCompile = (shader) => {
      if (applyDamascusShader && typeof shader.vertexShader === "string") {
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vIbDamascusPos;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvIbDamascusPos = vec3(transformed);");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying vec3 vIbDamascusPos;")
          .replace(
            "#include <map_fragment>",
            `#include <map_fragment>
            {
              float ibWarmRatio = diffuseColor.r / max(diffuseColor.b, 0.004);
              float ibEdgeBand = smoothstep(0.11, 0.24, diffuseColor.r) * (1.0 - smoothstep(0.30, 0.42, diffuseColor.r));
              float ibBronzeMask = smoothstep(1.36, 1.68, ibWarmRatio) * ibEdgeBand;
              // Cycle 22: Subtle <= 6% organic brushed forged-steel micro-grain (0 periodic zebra stripes!)
              float ibG1 = sin(vIbDamascusPos.x * 97.0 + vIbDamascusPos.y * 149.0 + vIbDamascusPos.z * 73.0);
              float ibG2 = cos(vIbDamascusPos.y * 211.0 - vIbDamascusPos.x * 131.0 + vIbDamascusPos.z * 89.0);
              float ibMicroGrain = 0.97 + 0.06 * (0.5 + 0.25 * (ibG1 + ibG2));
              float ibLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
              vec3 ibSteelCol = vec3(0.092, 0.106, 0.132) * (0.42 + 2.85 * clamp(ibLum, 0.015, 0.32)) * ibMicroGrain;
              vec3 ibBronzeCol = vec3(0.465, 0.268, 0.074) * (0.72 + 1.85 * clamp(ibLum, 0.05, 0.42));
              diffuseColor.rgb = mix(ibSteelCol, ibBronzeCol, ibBronzeMask);
            }`
          );
      }
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
        {
          vec3 ibViewDir = normalize( vViewPosition );
          float ibSmooth = clamp( 1.0 - roughnessFactor, 0.0, 1.0 );
          float ibRim = pow( 1.0 - clamp( abs( dot( normalize( normal ), ibViewDir ) ), 0.0, 1.0 ), 3.8 ) * ( 0.25 + 0.75 * ibSmooth );
          reflectedLight.indirectSpecular += min( vec3( 0.11 ), vec3( 0.068, 0.088, 0.11 ) * ibRim );
        }`
      );
    };
    phys.userData.ibFresnelRimPolish = true;
    phys.userData.ibMaxFresnelRimLinear = 0.11;
    if (isDamascusBronzeSet) {
      phys.userData.ibDamascusTwoTone = true;
    }
  }

  phys.userData.ibUpgraded = true;
  return phys;
}

export { BOSS_ENRAGE_AURA_PALETTES, resolveBossEnrageAuraPalette };
export const MAX_FRESNEL_RIM_LINEAR = 0.11;
export const STORE_ZOOM_MODES = {
  HERO: "HERO",
  FULL_BODY: "FULL_BODY",
};
export const TITAN_WEAPON_STAGES = {
  CLUB: "CLUB",
  PILLAR: "PILLAR",
  UNARMED: "UNARMED",
};

export const CAMERA_MOTION_SCALES = Object.freeze([1.0, 0.5, 0.0]);
export const BACK_SCABBARD_STOW_OFFSET = Object.freeze([-0.14, 0.28, -0.225]);
export const BACK_SCABBARD_STOW_ANGLE_RAD = -2.52;
export const ADAPTIVE_DPR_TIERS = Object.freeze([1.0, 1.25, 1.5, 2.0]);
export const MAX_MOBILE_RENDER_PIXELS = 1_250_000;

export function evaluateTorchBrazierFlicker(timeSec = 0, lightIndex = 0, motionScale = 1.0) {
  const ms = clamp(Number.isFinite(motionScale) ? motionScale : 1.0, 0.0, 1.0);
  if (ms <= 1e-4) {
    return {
      rScale: 1.0,
      gScale: 1.0,
      bScale: 1.0,
      intensityScale: 1.0,
      dx: 0.0,
      dy: 0.0,
      dz: 0.0,
    };
  }
  const phase = lightIndex * 2.3999632;
  const w1 = Math.sin(timeSec * 6.7 + phase);
  const w2 = Math.sin(timeSec * 13.9 - phase * 1.37);
  const w3 = Math.cos(timeSec * 23.3 + phase * 0.73);
  const wave = clamp(0.52 * w1 + 0.31 * w2 + 0.17 * w3, -1.0, 1.0);
  const deltaInt = 0.06 * wave * ms;

  const rawSx = Math.sin(timeSec * 5.3 + phase) * 0.65 + Math.cos(timeSec * 11.7 - phase) * 0.35;
  const rawSy = Math.sin(timeSec * 8.9 + phase * 1.3) * 0.70 + Math.sin(timeSec * 16.1 + phase) * 0.30;
  const rawSz = Math.cos(timeSec * 6.1 - phase * 0.8) * 0.65 + Math.sin(timeSec * 12.9 + phase) * 0.35;
  const vx = rawSx * 0.66;
  const vy = rawSy * 0.50;
  const vz = rawSz * 0.50;
  const vLen = Math.hypot(vx, vy, vz);
  const norm = vLen > 1.0 ? 1.0 / vLen : 1.0;
  const maxSwayMeters = 0.012 * ms;

  return {
    rScale: 1.0 + deltaInt,
    gScale: 1.0 + deltaInt * 0.88,
    bScale: 1.0 + deltaInt * 0.66,
    intensityScale: 1.0 + deltaInt,
    dx: vx * norm * maxSwayMeters,
    dy: vy * norm * maxSwayMeters,
    dz: vz * norm * maxSwayMeters,
  };
}

export class AdaptiveQualityGovernor {
  constructor(maxDpr = 2.0) {
    this.tiers = ADAPTIVE_DPR_TIERS;
    this.maxDpr = Math.max(ADAPTIVE_DPR_TIERS[0], Number.isFinite(maxDpr) ? maxDpr : 2.0);
    let maxIdx = 0;
    for (let i = 0; i < ADAPTIVE_DPR_TIERS.length; i++) {
      if (ADAPTIVE_DPR_TIERS[i] <= this.maxDpr + 1e-6) maxIdx = i;
    }
    this.maxTierIndex = maxIdx;
    this.tierIndex = maxIdx;
    this.consecutiveHeavyFrames = 0;
    this.consecutiveFastFrames = 0;
    this.stepDownCount = 0;
    this.stepUpCount = 0;
    this.totalFramesSampled = 0;
    this.lastFrameMs = 16.67;
    this.emaFrameMs = null;
  }

  get currentDpr() {
    return ADAPTIVE_DPR_TIERS[this.tierIndex];
  }

  reset() {
    this.tierIndex = this.maxTierIndex;
    this.consecutiveHeavyFrames = 0;
    this.consecutiveFastFrames = 0;
    this.stepDownCount = 0;
    this.stepUpCount = 0;
    this.totalFramesSampled = 0;
    this.lastFrameMs = 16.67;
    this.emaFrameMs = null;
    return this.getTelemetry();
  }

  step(frameMs) {
    const ms = Number(frameMs);
    if (!Number.isFinite(ms) || ms <= 0) {
      return { changed: false, direction: "NONE", ...this.getTelemetry() };
    }
    this.totalFramesSampled += 1;
    this.lastFrameMs = ms;
    this.emaFrameMs = this.emaFrameMs == null ? ms : this.emaFrameMs * 0.9 + ms * 0.1;

    let changed = false;
    let direction = "NONE";

    if (ms > 22.0) {
      this.consecutiveHeavyFrames += 1;
      this.consecutiveFastFrames = 0;
      if (this.consecutiveHeavyFrames >= 45 && this.tierIndex > 0) {
        this.tierIndex -= 1;
        this.stepDownCount += 1;
        this.consecutiveHeavyFrames = 0;
        changed = true;
        direction = "DOWN";
      }
    } else if (ms < 13.0) {
      this.consecutiveFastFrames += 1;
      this.consecutiveHeavyFrames = 0;
      if (this.consecutiveFastFrames >= 90 && this.tierIndex < this.maxTierIndex) {
        this.tierIndex += 1;
        this.stepUpCount += 1;
        this.consecutiveFastFrames = 0;
        changed = true;
        direction = "UP";
      }
    } else {
      this.consecutiveHeavyFrames = 0;
      this.consecutiveFastFrames = 0;
    }

    return { changed, direction, ...this.getTelemetry() };
  }

  getTelemetry(devicePixelRatio = null) {
    const curDpr = this.currentDpr;
    const rawDeviceDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : this.maxDpr;
    const ema = this.emaFrameMs ?? this.lastFrameMs;
    return {
      currentDpr: curDpr,
      effectiveDpr: Math.min(rawDeviceDpr, this.maxDpr, curDpr),
      tierIndex: this.tierIndex,
      maxTierIndex: this.maxTierIndex,
      tiers: [...ADAPTIVE_DPR_TIERS],
      consecutiveHeavyFrames: this.consecutiveHeavyFrames,
      consecutiveFastFrames: this.consecutiveFastFrames,
      stepDownCount: this.stepDownCount,
      stepUpCount: this.stepUpCount,
      totalFramesSampled: this.totalFramesSampled,
      lastFrameMs: this.lastFrameMs,
      emaFrameMs: Number(ema.toFixed(3)),
      estimatedFps: Number((1000.0 / Math.max(1.0, ema)).toFixed(2)),
    };
  }
}

let _sharedBackScabbardTemplates = null;
function getSharedBackScabbardTemplates() {
  if (_sharedBackScabbardTemplates) return _sharedBackScabbardTemplates;

  const sleeveGeom = new THREE.CylinderGeometry(0.041, 0.033, 0.28, 10, 1, true);
  sleeveGeom.userData = { ibSharedTemplate: true, ibScabbardTemplate: true };

  const throatGeom = new THREE.TorusGeometry(0.045, 0.009, 4, 8);
  throatGeom.rotateX(Math.PI * 0.5);
  throatGeom.userData = { ibSharedTemplate: true, ibScabbardTemplate: true };

  const baldricGeom = new THREE.TorusGeometry(0.182, 0.012, 3, 10);
  baldricGeom.userData = { ibSharedTemplate: true, ibScabbardTemplate: true };

  const countTris = (g) => (g.index ? g.index.count / 3 : g.attributes.position.count / 3);
  const totalTriangles = countTris(sleeveGeom) + countTris(throatGeom) + countTris(baldricGeom);

  const leatherMat = new THREE.MeshPhysicalMaterial({
    name: "ib_scabbard_oiled_leather",
    color: new THREE.Color(0x261d17),
    roughness: 0.64,
    metalness: 0.08,
    sheen: 0.42,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0.28, 0.20, 0.15),
    side: THREE.DoubleSide,
  });
  leatherMat.userData = { ibSharedTemplate: true, ibScabbardTemplate: true };

  const bronzeMat = new THREE.MeshPhysicalMaterial({
    name: "ib_scabbard_antiqued_bronze",
    color: new THREE.Color(0xb88d4c),
    roughness: 0.26,
    metalness: 0.90,
    clearcoat: 0.22,
    clearcoatRoughness: 0.24,
  });
  bronzeMat.userData = { ibSharedTemplate: true, ibScabbardTemplate: true };

  _sharedBackScabbardTemplates = {
    sleeveGeom,
    throatGeom,
    baldricGeom,
    leatherMat,
    bronzeMat,
    totalTriangles,
  };
  return _sharedBackScabbardTemplates;
}

export function resolveSystemReducedMotionScale() {
  try {
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      return 0.0;
    }
  } catch {
  }
  return 1.0;
}

const _BASE_WEAPON_TRAIL_PALETTES = {
  DEFAULT: { id: "DEFAULT", label: "Forged Steel-Cyan", paletteKey: "physical", core: [0.94, 0.98, 1.0], edge: [0.42, 0.80, 1.0], widthScale: 1.0, opacity: 0.88 },
  FIRE: { id: "FIRE", label: "Fire", paletteKey: "fire", core: [1.0, 0.96, 0.78], edge: [1.0, 0.38, 0.08], widthScale: 1.08, opacity: 0.94 },
  ICE: { id: "ICE", label: "Ice", paletteKey: "ice", core: [0.94, 0.99, 1.0], edge: [0.36, 0.88, 1.0], widthScale: 0.96, opacity: 0.92 },
  SHOCK: { id: "SHOCK", label: "Shock", paletteKey: "shock", core: [0.92, 0.97, 1.0], edge: [0.38, 0.64, 1.0], widthScale: 0.92, opacity: 0.95 },
  POISON: { id: "POISON", label: "Poison", paletteKey: "poison", core: [0.90, 1.0, 0.76], edge: [0.38, 0.92, 0.18], widthScale: 1.04, opacity: 0.90 },
  LIGHT: { id: "LIGHT", label: "Light", paletteKey: "light", core: [1.0, 1.0, 0.94], edge: [1.0, 0.88, 0.44], widthScale: 1.10, opacity: 0.96 },
  DARK: { id: "DARK", label: "Dark", paletteKey: "dark", core: [0.92, 0.48, 0.88], edge: [0.36, 0.08, 0.54], widthScale: 1.06, opacity: 0.92 },
};

export const WEAPON_TRAIL_ELEMENT_PALETTES = Object.freeze({
  ..._BASE_WEAPON_TRAIL_PALETTES,
  Default: _BASE_WEAPON_TRAIL_PALETTES.DEFAULT,
  Fire: _BASE_WEAPON_TRAIL_PALETTES.FIRE,
  Ice: _BASE_WEAPON_TRAIL_PALETTES.ICE,
  Shock: _BASE_WEAPON_TRAIL_PALETTES.SHOCK,
  Poison: _BASE_WEAPON_TRAIL_PALETTES.POISON,
  Light: _BASE_WEAPON_TRAIL_PALETTES.LIGHT,
  Dark: _BASE_WEAPON_TRAIL_PALETTES.DARK,
});

export function resolveWeaponTrailElementPalette(element) {
  if (!element) return _BASE_WEAPON_TRAIL_PALETTES.DEFAULT;
  const k = String(element).trim().toUpperCase();
  if (!k || k === "NONE" || k === "DEFAULT" || k === "PHYSICAL" || k === "STEEL" || k === "CYAN") {
    return _BASE_WEAPON_TRAIL_PALETTES.DEFAULT;
  }
  if (_BASE_WEAPON_TRAIL_PALETTES[k]) return _BASE_WEAPON_TRAIL_PALETTES[k];
  if (k.includes("FIRE") || k.includes("FLAME")) return _BASE_WEAPON_TRAIL_PALETTES.FIRE;
  if (k.includes("ICE") || k.includes("FROST") || k.includes("COLD")) return _BASE_WEAPON_TRAIL_PALETTES.ICE;
  if (k.includes("SHOCK") || k.includes("ELECTR") || k.includes("LIGHTNING")) return _BASE_WEAPON_TRAIL_PALETTES.SHOCK;
  if (k.includes("POISON") || k.includes("VENOM") || k.includes("TOXIN") || k.includes("ACID")) return _BASE_WEAPON_TRAIL_PALETTES.POISON;
  if (k.includes("LIGHT") || k.includes("SOLAR") || k.includes("SPECTRUM") || k.includes("HOLY")) return _BASE_WEAPON_TRAIL_PALETTES.LIGHT;
  if (k.includes("DARK") || k.includes("VOID") || k.includes("SHADOW") || k.includes("DRAIN")) return _BASE_WEAPON_TRAIL_PALETTES.DARK;
  return _BASE_WEAPON_TRAIL_PALETTES.DEFAULT;
}

export function buildStoreStormPanoramaTexture(width = 512, height = 256) {
  const data = new Uint8Array(width * height * 4);
  const tau = Math.PI * 2.0;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height; // 0 = zenith, 0.5 = horizon, 1 = nadir
    const poleFade = Math.sin(Math.PI * clamp(v, 0.001, 0.999));
    const horizonBand = Math.exp(-Math.pow((v - 0.48) / 0.30, 2.0));
    const upperSky = clamp((0.56 - v) * 2.2, 0.0, 1.0);
    for (let x = 0; x < width; x++) {
      const u = x / width; // periodic [0, 1) -> exact integer harmonics wrap seamlessly!
      const phi = u * tau;
      const warpU = 0.14 * Math.sin(2.0 * phi + v * 5.2) + 0.07 * Math.cos(5.0 * phi - v * 9.4);
      const warpV = 0.05 * Math.cos(3.0 * phi + v * 6.8) + 0.03 * Math.sin(7.0 * phi - v * 11.2);
      const pw = phi + warpU;
      const vw = v + warpV;

      const o1 = Math.sin(2.0 * pw + vw * 6.5 + 0.4) * Math.cos(3.0 * pw - vw * 5.0);
      const o2 = 0.56 * Math.sin(5.0 * pw - vw * 12.0 + 1.3) * Math.cos(4.0 * pw + vw * 10.5);
      const o3 = 0.34 * Math.sin(11.0 * pw + vw * 21.0 + 2.1) * Math.cos(9.0 * pw - vw * 18.0);
      const o4 = 0.20 * Math.sin(23.0 * pw - vw * 37.0 + 0.8) * Math.cos(19.0 * pw + vw * 31.0);
      const o5 = 0.11 * Math.sin(43.0 * pw + vw * 61.0 + 1.7) * Math.cos(37.0 * pw - vw * 53.0);

      const billow = clamp(0.52 + 0.36 * (o1 + o2 + o3 + o4 + o5), 0.0, 1.0);
      const ridge = 1.0 - Math.abs(2.0 * billow - 1.0);
      const silverRim = Math.pow(clamp(billow * 0.68 + ridge * 0.52, 0.0, 1.0), 2.3) * (0.45 + 0.55 * upperSky);

      const heroGlow = 0.72 + 0.28 * Math.cos(phi - Math.PI);
      const cloudVis = poleFade * (0.42 + 0.58 * horizonBand) * heroGlow;

      const rLin = 0.008 + cloudVis * (0.045 * billow + 0.16 * silverRim);
      const gLin = 0.013 + cloudVis * (0.068 * billow + 0.21 * silverRim);
      const bLin = 0.022 + cloudVis * (0.105 * billow + 0.28 * silverRim);

      const idx = (y * width + x) * 4;
      data[idx] = Math.round(clamp(Math.pow(clamp(rLin, 0.0, 1.0), 1.0 / 2.2), 0.0, 1.0) * 255);
      data[idx + 1] = Math.round(clamp(Math.pow(clamp(gLin, 0.0, 1.0), 1.0 / 2.2), 0.0, 1.0) * 255);
      data[idx + 2] = Math.round(clamp(Math.pow(clamp(bLin, 0.0, 1.0), 1.0 / 2.2), 0.0, 1.0) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildRainwaterRippleTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      if (r >= 0.96) {
        data[idx + 3] = 0;
        continue;
      }
      const outerRing = Math.exp(-Math.pow((r - 0.80) / 0.065, 2));
      const innerRing = 0.62 * Math.exp(-Math.pow((r - 0.48) / 0.055, 2));
      const edgeMask = r > 0.86 ? Math.max(0.0, 1.0 - (r - 0.86) / 0.10) : 1.0;
      const v = clamp((outerRing + innerRing) * edgeMask, 0.0, 1.0);
      data[idx] = Math.round(205 + 50 * outerRing);
      data[idx + 1] = Math.round(236 + 19 * outerRing);
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(v * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const _GLTF_SAMPLER_FILTERS = {
  9728: THREE.NearestFilter,
  9729: THREE.LinearFilter,
  9984: THREE.NearestMipmapNearestFilter,
  9985: THREE.LinearMipmapNearestFilter,
  9986: THREE.NearestMipmapLinearFilter,
  9987: THREE.LinearMipmapLinearFilter,
};

const _GLTF_SAMPLER_WRAPPINGS = {
  33071: THREE.ClampToEdgeWrapping,
  33648: THREE.MirroredRepeatWrapping,
  10497: THREE.RepeatWrapping,
};

function _fnv1a64Hex(u8) {
  let lo = 0x84222325 >>> 0;
  let hi = 0xcbf29ce4 >>> 0;
  for (let i = 0; i < u8.length; i++) {
    lo = (lo ^ u8[i]) >>> 0;
    const pLo = lo * 0x1b3; // <= 0xffffffff * 435 < 2^41 (100% exact in IEEE-754 double)
    const carry = Math.floor(pLo / 4294967296) >>> 0;
    hi = (Math.imul(hi, 0x1b3) + ((lo << 8) >>> 0) + carry) >>> 0;
    lo = pLo >>> 0;
  }
  return hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0");
}

function _parseImageByteDimensions(u8) {
  if (!u8 || u8.length < 24) return null;
  if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    return { width: dv.getUint32(16, false), height: dv.getUint32(20, false) };
  }
  if (
    u8.length >= 30 &&
    u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
    u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50
  ) {
    const c0 = u8[12], c1 = u8[13], c2 = u8[14], c3 = u8[15];
    if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x20) {
      const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    }
    if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x4c) {
      const b0 = u8[21], b1 = u8[22], b2 = u8[23], b3 = u8[24];
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      };
    }
    if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x58) {
      return {
        width: 1 + (u8[24] | (u8[25] << 8) | (u8[26] << 16)),
        height: 1 + (u8[27] | (u8[28] << 8) | (u8[29] << 16)),
      };
    }
  }
  if (u8[0] === 0xff && u8[1] === 0xd8) {
    let off = 2;
    while (off + 9 < u8.length) {
      if (u8[off] !== 0xff) { off++; continue; }
      const marker = u8[off + 1];
      if (marker === 0xc0 || marker === 0xc2) {
        return {
          height: (u8[off + 5] << 8) | u8[off + 6],
          width: (u8[off + 7] << 8) | u8[off + 8],
        };
      }
      if (marker === 0xd8 || marker === 0xd9) { off += 2; continue; }
      const segLen = (u8[off + 2] << 8) | u8[off + 3];
      if (segLen < 2) break;
      off += 2 + segLen;
    }
  }
  return null;
}

function _resolveCanonicalAssetPath(rawUri, baseUrl = "", assetHint = "") {
  if (!rawUri || typeof rawUri !== "string") return "";
  const trimmed = rawUri.trim();
  if (!trimmed || trimmed.startsWith("blob:") || trimmed.startsWith("data:") || trimmed.startsWith("procedural:")) {
    return trimmed;
  }
  const cleanPart = trimmed.split("?")[0].split("#")[0];
  const stripped = cleanPart.replace(/^(\.\/)+/, "").replace(/^\/+/, "");
  if (stripped.startsWith("assets/")) return stripped;

  let dirBase = String(baseUrl || "").replace(/^(\.\/)+/, "").replace(/^\/+/, "");
  if (!dirBase && assetHint) {
    const cleanHint = String(assetHint).replace(/^(\.\/)+/, "").replace(/^\/+/, "");
    const slash = cleanHint.lastIndexOf("/");
    if (slash >= 0) dirBase = cleanHint.slice(0, slash + 1);
  }
  if (dirBase && !dirBase.endsWith("/")) dirBase += "/";

  try {
    const resolved = new URL(cleanPart, `http://127.0.0.1/${dirBase}`).pathname.replace(/^\/+/, "");
    const assetsIdx = resolved.indexOf("assets/");
    if (assetsIdx >= 0) return resolved.slice(assetsIdx);
    if (resolved.startsWith("textures/") || resolved.startsWith("models/") || resolved.startsWith("ui/") || resolved.startsWith("audio/")) {
      return `assets/${resolved}`;
    }
    return resolved;
  } catch {
    return stripped;
  }
}

export function attachImmediateBitmapCloseOnUpload(tex) {
  if (!tex) return tex;
  const initData = tex.source?.data || tex.image || null;
  const initW = Number(initData?.width) || Number(tex.userData?.ibDimensions?.width) || 0;
  const initH = Number(initData?.height) || Number(tex.userData?.ibDimensions?.height) || 0;
  const hasClose = Boolean(initData && typeof initData.close === "function");

  tex.userData = {
    ...tex.userData,
    ibDimensions: { width: initW, height: initH },
    ibBackedByImageBitmap: hasClose,
    ibBitmapClosed: !hasClose,
  };

  if (!hasClose) return tex;

  const prevOnUpdate = tex.onUpdate;
  tex.onUpdate = (t) => {
    if (typeof prevOnUpdate === "function") prevOnUpdate(t);
    const data = t?.source?.data;
    if (data && typeof data.close === "function") {
      const w = Number(data.width) || Number(t.userData?.ibDimensions?.width) || initW;
      const h = Number(data.height) || Number(t.userData?.ibDimensions?.height) || initH;
      try {
        data.close();
      } catch {
      }
      t.userData = {
        ...t.userData,
        ibDimensions: { width: w, height: h },
        ibBackedByImageBitmap: true,
        ibBitmapClosed: true,
      };
      t.source.data = { width: w, height: h, _ibClosedBitmap: true };
    }
  };
  return tex;
}

function _closeAndDisposeTexture(tex) {
  if (!tex) return;
  const data = tex.source?.data;
  if (data && typeof data.close === "function") {
    const w = Number(data.width) || Number(tex.userData?.ibDimensions?.width) || 0;
    const h = Number(data.height) || Number(tex.userData?.ibDimensions?.height) || 0;
    try {
      data.close();
    } catch {}
    tex.userData = {
      ...tex.userData,
      ibDimensions: { width: w, height: h },
      ibBitmapClosed: true,
    };
    if (tex.source) {
      tex.source.data = { width: w, height: h, _ibClosedBitmap: true };
    }
  }
  tex.dispose?.();
}

export class PBRTexturePool {
  constructor({ mobileFastPath = false, maxUnreferenced = null } = {}) {
    this.mobileFastPath = Boolean(mobileFastPath);
    this.maxUnreferenced =
      typeof maxUnreferenced === "number" ? Math.max(0, maxUnreferenced) : this.mobileFastPath ? 0 : 16;
    this.entries = new Map();
    this._tick = 0;
    this.disposedTexturesCount = 0;
  }

  has(key) {
    return this.entries.has(key);
  }

  getEntry(key) {
    return this.entries.get(key) || null;
  }

  acquire(key, factoryFn, { incrementRef = true } = {}) {
    let entry = this.entries.get(key);
    if (entry) {
      entry.lastUsedAt = ++this._tick;
      if (incrementRef) entry.refCount += 1;
      if (entry.tex) return Promise.resolve(entry.tex);
      if (entry.promise) return entry.promise;
    } else {
      entry = {
        key,
        tex: null,
        promise: null,
        refCount: incrementRef ? 1 : 0,
        lastUsedAt: ++this._tick,
      };
      this.entries.set(key, entry);
    }

    const p = Promise.resolve()
      .then(() => factoryFn())
      .then((tex) => {
        if (this.entries.get(key) !== entry) {
          if (tex) _closeAndDisposeTexture(tex);
          return null;
        }
        if (!tex) {
          this.entries.delete(key);
          return null;
        }
        tex.userData = { ...tex.userData, ibPooledKey: key };
        entry.tex = tex;
        entry.promise = null;
        if (entry.refCount <= 0) {
          this._pruneUnreferenced();
        }
        return entry.tex || tex;
      })
      .catch(() => {
        if (this.entries.get(key) === entry) {
          this.entries.delete(key);
        }
        return null;
      });

    entry.promise = p;
    return p;
  }

  release(key) {
    const entry = this.entries.get(key);
    if (!entry) return false;
    entry.refCount = Math.max(0, (entry.refCount || 0) - 1);
    if (entry.refCount <= 0) {
      this._pruneUnreferenced();
    }
    return !this.entries.has(key);
  }

  releaseMany(keysIterable) {
    if (!keysIterable) return 0;
    for (const key of keysIterable) {
      const entry = this.entries.get(key);
      if (entry) {
        entry.refCount = Math.max(0, (entry.refCount || 0) - 1);
      }
    }
    return this._pruneUnreferenced();
  }

  _pruneUnreferenced() {
    const unref = [];
    for (const entry of this.entries.values()) {
      if (entry.refCount <= 0 && !entry.promise) {
        unref.push(entry);
      }
    }
    if (unref.length <= this.maxUnreferenced) return 0;
    unref.sort((a, b) => (a.lastUsedAt || 0) - (b.lastUsedAt || 0));
    let pruned = 0;
    while (unref.length > this.maxUnreferenced) {
      const victim = unref.shift();
      this.entries.delete(victim.key);
      if (victim.tex) {
        _closeAndDisposeTexture(victim.tex);
        this.disposedTexturesCount += 1;
        pruned += 1;
      }
    }
    return pruned;
  }

  clear({ disposeTextures = true } = {}) {
    for (const entry of this.entries.values()) {
      if (entry.tex) {
        if (disposeTextures) {
          _closeAndDisposeTexture(entry.tex);
          this.disposedTexturesCount += 1;
        } else {
          const data = entry.tex.source?.data;
          if (data && typeof data.close === "function") {
            try { data.close(); } catch {}
            entry.tex.userData = { ...entry.tex.userData, ibBitmapClosed: true };
          }
        }
      }
    }
    this.entries.clear();
  }

  getStats() {
    let uniqueTextures = 0;
    let totalRefs = 0;
    let unreferencedCount = 0;
    for (const entry of this.entries.values()) {
      if (entry.tex) uniqueTextures += 1;
      totalRefs += Math.max(0, entry.refCount || 0);
      if (entry.refCount <= 0) unreferencedCount += 1;
    }
    return {
      uniqueTextures,
      totalRefs,
      unreferencedCount,
      disposedTexturesCount: this.disposedTexturesCount,
    };
  }
}

let _defaultDesktopTexturePool = null;
let _defaultMobileTexturePool = null;
function _getFallbackModuleTexturePool(mobileFastPath = false) {
  if (mobileFastPath) {
    if (!_defaultMobileTexturePool) {
      _defaultMobileTexturePool = new PBRTexturePool({ mobileFastPath: true, maxUnreferenced: 0 });
    }
    return _defaultMobileTexturePool;
  }
  if (!_defaultDesktopTexturePool) {
    _defaultDesktopTexturePool = new PBRTexturePool({ mobileFastPath: false, maxUnreferenced: 16 });
  }
  return _defaultDesktopTexturePool;
}

function _classifyGLTFTextureRole(json, textureIndex, normPath = "") {
  let isSRGB = false;
  let isBaseColor = false;
  let isEmissive = false;
  let isNormal = false;
  let isORM = false;

  for (const m of json?.materials || []) {
    const pbr = m?.pbrMetallicRoughness;
    if (pbr?.baseColorTexture?.index === textureIndex) {
      isBaseColor = true;
      isSRGB = true;
    }
    if (pbr?.metallicRoughnessTexture?.index === textureIndex) {
      isORM = true;
    }
    if (m?.occlusionTexture?.index === textureIndex) {
      isORM = true;
    }
    if (m?.normalTexture?.index === textureIndex || m?.extensions?.KHR_materials_clearcoat?.clearcoatNormalTexture?.index === textureIndex) {
      isNormal = true;
    }
    if (
      m?.emissiveTexture?.index === textureIndex ||
      m?.extensions?.KHR_materials_sheen?.sheenColorTexture?.index === textureIndex ||
      m?.extensions?.KHR_materials_specular?.specularColorTexture?.index === textureIndex
    ) {
      isEmissive = true;
      isSRGB = true;
    }
  }

  const pLower = String(normPath || "").toLowerCase();
  if (pLower.includes("_orm.")) isORM = true;
  if (pLower.includes("_normal.")) isNormal = true;
  if (pLower.includes("_albedo.")) {
    isBaseColor = true;
    isSRGB = true;
  }
  if (pLower.includes("_emissive.")) {
    isEmissive = true;
    isSRGB = true;
  }

  return { isSRGB, isBaseColor, isEmissive, isNormal, isORM };
}

function _resolveMobileNyquistResizeTarget({ mobileFastPath, isEmbedded, assetHint, normPath, role, srcDims }) {
  if (!mobileFastPath || typeof globalThis.createImageBitmap !== "function") {
    return null;
  }
  const hintLower = String(assetHint || "").toLowerCase();
  const isHeroCharOrArmor =
    isEmbedded && (hintLower.includes("siris_arm_") || hintLower.includes("titan_"));

  if (isHeroCharOrArmor && role.isBaseColor && !role.isORM && !role.isNormal) {
    return null;
  }

  const srcMax = srcDims ? Math.max(srcDims.width || 0, srcDims.height || 0) : 0;

  if (role.isORM && !role.isBaseColor && !role.isNormal && !role.isEmissive) {
    if (srcMax > 0 && srcMax <= 256) return null;
    return { width: 256, height: 256 };
  }

  const uriLower = String(normPath || "").toLowerCase();
  if (
    role.isNormal ||
    role.isBaseColor ||
    role.isEmissive ||
    isEmbedded ||
    uriLower.includes("_albedo") ||
    uriLower.includes("_normal") ||
    uriLower.includes("_emissive")
  ) {
    if (srcMax > 0 && srcMax <= 512) return null;
    return { width: 512, height: 512 };
  }

  return null;
}

async function _decodeBytesToThreeTexture(u8, {
  mimeType = "image/webp",
  name = "",
  isSRGB = false,
  magFilter = THREE.LinearFilter,
  minFilter = THREE.LinearMipmapLinearFilter,
  wrapS = THREE.RepeatWrapping,
  wrapT = THREE.RepeatWrapping,
  resizeTarget = null,
} = {}) {
  const srcDims = _parseImageByteDimensions(u8);

  if (typeof globalThis.createImageBitmap === "function") {
    const blob = new Blob([u8], { type: mimeType || "image/webp" });
    const opts = {
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    };
    if (resizeTarget && resizeTarget.width > 0 && resizeTarget.height > 0) {
      opts.resizeWidth = resizeTarget.width;
      opts.resizeHeight = resizeTarget.height;
      opts.resizeQuality = "high";
    }
    let bitmap = null;
    try {
      bitmap = await globalThis.createImageBitmap(blob, opts);
    } catch {
      bitmap = await globalThis.createImageBitmap(blob);
    }
    if (!bitmap) return null;
    const tex = new THREE.Texture(bitmap);
    tex.name = name || "";
    tex.flipY = false;
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.magFilter = magFilter;
    tex.minFilter = minFilter;
    tex.wrapS = wrapS;
    tex.wrapT = wrapT;
    tex.generateMipmaps =
      minFilter !== THREE.NearestFilter && minFilter !== THREE.LinearFilter;
    tex.needsUpdate = true;
    attachImmediateBitmapCloseOnUpload(tex);
    return tex;
  }

  if (typeof globalThis.document !== "undefined" && typeof Blob !== "undefined" && typeof URL?.createObjectURL === "function") {
    const tempUrl = URL.createObjectURL(new Blob([u8], { type: mimeType || "image/webp" }));
    try {
      const texLoader = new THREE.TextureLoader();
      const tex = await new Promise((resolve, reject) => {
        texLoader.load(tempUrl, resolve, undefined, reject);
      });
      tex.name = name || "";
      tex.flipY = false;
      tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.magFilter = magFilter;
      tex.minFilter = minFilter;
      tex.wrapS = wrapS;
      tex.wrapT = wrapT;
      tex.generateMipmaps =
        minFilter !== THREE.NearestFilter && minFilter !== THREE.LinearFilter;
      tex.userData = {
        ...tex.userData,
        ibDimensions: {
          width: Number(tex.image?.width) || srcDims?.width || 0,
          height: Number(tex.image?.height) || srcDims?.height || 0,
        },
        ibBackedByImageBitmap: false,
        ibBitmapClosed: true,
      };
      return tex;
    } catch {
      return null;
    } finally {
      try {
        URL.revokeObjectURL(tempUrl);
      } catch {}
    }
  }

  return null;
}

export async function buildThreeAssetFromGLBBuffer(
  arrayBuffer,
  baseUrl = "",
  assetHint = "",
  { mobileFastPath = false, texturePool = null } = {}
) {
  const rawBuffer = ArrayBuffer.isView(arrayBuffer)
    ? arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength)
    : arrayBuffer;
  const hadSelf = typeof globalThis.self !== "undefined";
  if (!hadSelf) globalThis.self = globalThis;
  const activePool = texturePool || _getFallbackModuleTexturePool(mobileFastPath);
  const pooledTextureKeys = new Set();
  const canDecodeImages =
    typeof globalThis.createImageBitmap === "function" || typeof globalThis.document !== "undefined";

  try {
    const normBase = String(baseUrl || "").replace(/^(\.\/)+/, "").replace(/^\/+/, "");
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((rawUri) => {
      if (!rawUri || typeof rawUri !== "string") return rawUri;
      if (rawUri.startsWith("blob:") || rawUri.startsWith("data:")) return rawUri;
      const cleanRel = _resolveCanonicalAssetPath(rawUri, normBase, assetHint);
      if (cleanRel) {
        const resolved = deviceAssetStore.resolveAssetUrlSync(cleanRel);
        if (resolved) return resolved;
      }
      return deviceAssetStore.resolveAssetUrlSync(rawUri);
    });

    const loader = new GLTFLoader(manager);
    const poolPluginCallback = (parser) => ({
      name: "IB_PBR_TEXTURE_POOL",
      async loadTexture(textureIndex) {
        if (!canDecodeImages) return null;
        const json = parser.json || {};
        const textureDef = json.textures?.[textureIndex];
        if (!textureDef) return null;
        const sourceIdx =
          textureDef.source ?? textureDef.extensions?.EXT_texture_webp?.source;
        const sourceDef = sourceIdx != null ? json.images?.[sourceIdx] : null;
        if (!sourceDef) return null;

        const samplers = json.samplers || [];
        const sampler = textureDef.sampler != null ? samplers[textureDef.sampler] || {} : {};
        const magFilter = _GLTF_SAMPLER_FILTERS[sampler.magFilter] || THREE.LinearFilter;
        const minFilter = _GLTF_SAMPLER_FILTERS[sampler.minFilter] || THREE.LinearMipmapLinearFilter;
        const wrapS = _GLTF_SAMPLER_WRAPPINGS[sampler.wrapS] || THREE.RepeatWrapping;
        const wrapT = _GLTF_SAMPLER_WRAPPINGS[sampler.wrapT] || THREE.RepeatWrapping;

        const isEmbedded = sourceDef.bufferView != null;
        const normPath = !isEmbedded && sourceDef.uri
          ? _resolveCanonicalAssetPath(sourceDef.uri, normBase, assetHint)
          : "";
        const role = _classifyGLTFTextureRole(json, textureIndex, normPath || sourceDef.name || "");
        const csTag = role.isSRGB ? "srgb" : "lin";
        const samplerSig = `${magFilter},${minFilter},${wrapS},${wrapT},${csTag}`;

        let poolKey = "";
        let embeddedBytes = null;
        if (isEmbedded) {
          const bv = await parser.getDependency("bufferView", sourceDef.bufferView);
          embeddedBytes = bv instanceof Uint8Array ? bv : new Uint8Array(bv);
          const hashHex = _fnv1a64Hex(embeddedBytes);
          poolKey = `emb:${embeddedBytes.byteLength}:${hashHex}|s:${samplerSig}`;
        } else if (normPath) {
          poolKey = `uri:${normPath}|s:${samplerSig}`;
        } else {
          return null;
        }

        const isFirstRefInAsset = !pooledTextureKeys.has(poolKey);
        if (isFirstRefInAsset) pooledTextureKeys.add(poolKey);

        const tex = await activePool.acquire(
          poolKey,
          async () => {
            let u8 = embeddedBytes;
            if (!u8) {
              const ab = await deviceAssetStore.fetchArrayBuffer(normPath);
              if (!ab || ab.byteLength === 0) return null;
              u8 = ab instanceof Uint8Array ? ab : new Uint8Array(ab);
            }
            const srcDims = _parseImageByteDimensions(u8);
            const resizeTarget = _resolveMobileNyquistResizeTarget({
              mobileFastPath,
              isEmbedded,
              assetHint,
              normPath,
              role,
              srcDims,
            });
            return _decodeBytesToThreeTexture(u8, {
              mimeType: sourceDef.mimeType || (normPath.endsWith(".png") ? "image/png" : "image/webp"),
              name: textureDef.name || sourceDef.name || normPath || poolKey,
              isSRGB: role.isSRGB,
              magFilter,
              minFilter,
              wrapS,
              wrapT,
              resizeTarget,
            });
          },
          { incrementRef: isFirstRefInAsset }
        );

        if (!tex) {
          if (isFirstRefInAsset) pooledTextureKeys.delete(poolKey);
          return null;
        }
        parser.associations.set(tex, { textures: textureIndex });
        return tex;
      },
    });
    loader.register(poolPluginCallback);
    if (Array.isArray(loader.pluginCallbacks) && loader.pluginCallbacks.length > 1) {
      const idx = loader.pluginCallbacks.indexOf(poolPluginCallback);
      if (idx > 0) {
        loader.pluginCallbacks.splice(idx, 1);
        loader.pluginCallbacks.unshift(poolPluginCallback);
      }
    }

    const gltf = await loader.parseAsync(rawBuffer, baseUrl);
    const isArena = assetHint.includes("/arenas/");
    gltf.scene.traverse((obj) => {
      if (obj.isSkinnedMesh && obj.skeleton) {
        obj.skeleton._ibSharedTemplate = true;
      }
      if (obj.isMesh) {
        if (obj.geometry) {
          if (obj.geometry.attributes.uv && !obj.geometry.attributes.uv1) {
            obj.geometry.setAttribute("uv1", obj.geometry.attributes.uv);
          }
          obj.geometry.userData = { ...obj.geometry.userData, ibSharedTemplate: true };
        }
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => {
            const up = upgradeToPhysicalMaterial(m, assetHint, { mobileFastPath });
            up.userData = { ...up.userData, ibSharedTemplate: true };
            if (m && m !== up) m.dispose?.();
            return up;
          });
        } else {
          const origMat = obj.material;
          const up = upgradeToPhysicalMaterial(origMat, assetHint, { mobileFastPath });
          up.userData = { ...up.userData, ibSharedTemplate: true };
          obj.material = up;
          if (origMat && origMat !== up) origMat.dispose?.();
        }
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = isArena;
      }
    });
    return {
      scene: gltf.scene,
      animations: gltf.animations || [],
      pooledTextureKeys,
    };
  } finally {
    if (!hadSelf) delete globalThis.self;
  }
}

export function buildContactShadowTexture(size = 128) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const isBorderY = y === 0 || y === size - 1;
    const dy = ((y + 0.5) / size) * 2.0 - 1.0;
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      if (isBorderY || x === 0 || x === size - 1) {
        data[p] = 0; data[p + 1] = 0; data[p + 2] = 0; data[p + 3] = 0;
        continue;
      }
      const dx = ((x + 0.5) / size) * 2.0 - 1.0;
      const r = Math.hypot(dx * 0.94, dy * 1.08);
      const borderFade = _smoothFalloff(Math.hypot(dx, dy), 0.84, 1.0);
      const stancePenumbra = Math.pow(Math.max(0.0, 1.0 - Math.min(1.0, r)), 2.2) * 0.52;

      const dLeft = Math.hypot((dx + 0.30) / 0.21, (dy - 0.06) / 0.30);
      const dRight = Math.hypot((dx - 0.30) / 0.21, (dy + 0.06) / 0.30);
      const bootAO = 0.78 * (Math.exp(-dLeft * dLeft * 2.35) + Math.exp(-dRight * dRight * 2.35));

      const a = clamp((stancePenumbra + bootAO * (1.0 - 0.35 * stancePenumbra)) * borderFade, 0.0, 0.90);
      data[p] = 3;
      data[p + 1] = 5;
      data[p + 2] = 9;
      data[p + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function buildFivePointStarGeometry(outerR = 0.085, innerR = 0.036, thickness = 0.018) {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i / 10) * Math.PI * 2 - Math.PI * 0.5;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geom = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geom.center();
  return geom;
}

function compileAndLink(gl, vsSrc, fsSrc, label) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
    throw new Error(`[${label}] VS error: ${gl.getShaderInfoLog(vs)}`);
  }
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
    throw new Error(`[${label}] FS error: ${gl.getShaderInfoLog(fs)}`);
  }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`[${label}] Link error: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function createSolidTexture(gl, rgba, srgb = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return tex;
}

function buildZoneCubemap(gl, palette) {
  const size = 64;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
  const sun = Vec3.normalize(Vec3.create(), palette.sunDir);
  const data = new Uint8Array(size * size * 4);
  const faceDir = (face, u, v, out) => {
    switch (face) {
      case 0: return Vec3.normalize(out, [1, -v, -u]);
      case 1: return Vec3.normalize(out, [-1, -v, u]);
      case 2: return Vec3.normalize(out, [u, 1, v]);
      case 3: return Vec3.normalize(out, [u, -1, -v]);
      case 4: return Vec3.normalize(out, [u, -v, 1]);
      default: return Vec3.normalize(out, [-u, -v, -1]);
    }
  };
  const d = Vec3.create();
  for (let face = 0; face < 6; face++) {
    let p = 0;
    for (let y = 0; y < size; y++) {
      const v = ((y + 0.5) / size) * 2.0 - 1.0;
      for (let x = 0; x < size; x++) {
        const u = ((x + 0.5) / size) * 2.0 - 1.0;
        faceDir(face, u, v, d);
        const upFactor = clamp(d[1], 0, 1);
        let r = palette.skyHorizon[0] + (palette.skyZenith[0] - palette.skyHorizon[0]) * Math.pow(upFactor, 0.58);
        let g = palette.skyHorizon[1] + (palette.skyZenith[1] - palette.skyHorizon[1]) * Math.pow(upFactor, 0.58);
        let b = palette.skyHorizon[2] + (palette.skyZenith[2] - palette.skyHorizon[2]) * Math.pow(upFactor, 0.58);
        const sunSpec = Math.pow(Math.max(0, Vec3.dot(d, sun)), 14.0) * 0.62;
        r += palette.sunColor[0] * 0.28 * sunSpec;
        g += palette.sunColor[1] * 0.28 * sunSpec;
        b += palette.sunColor[2] * 0.28 * sunSpec;
        data[p++] = clamp(Math.round((r / (1 + r * 0.38)) * 255), 0, 255);
        data[p++] = clamp(Math.round((g / (1 + g * 0.38)) * 255), 0, 255);
        data[p++] = clamp(Math.round((b / (1 + b * 0.38)) * 255), 0, 255);
        data[p++] = 255;
      }
    }
    gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function buildSphereVAO(gl, radius = 1.0, latSegs = 20, lonSegs = 30) {
  const pos = [], nrm = [], uv = [], idx = [];
  for (let y = 0; y <= latSegs; y++) {
    const v = y / latSegs;
    const phi = v * Math.PI;
    for (let x = 0; x <= lonSegs; x++) {
      const u = x / lonSegs;
      const theta = u * Math.PI * 2;
      const nx = -Math.cos(theta) * Math.sin(phi);
      const ny = Math.cos(phi);
      const nz = Math.sin(theta) * Math.sin(phi);
      pos.push(nx * radius, ny * radius, nz * radius);
      nrm.push(nx, ny, nz);
      uv.push(u, v);
    }
  }
  for (let y = 0; y < latSegs; y++) {
    for (let x = 0; x < lonSegs; x++) {
      const a = y * (lonSegs + 1) + x;
      const b = a + lonSegs + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const bind = (loc, arr, sz) => {
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0);
  };
  bind(0, pos, 3);
  bind(1, nrm, 3);
  bind(3, uv, 2);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return { vao, count: idx.length };
}

function buildCubeVAO(gl) {
  const v = new Float32Array([
    -1,-1,-1, 1,-1,-1, 1, 1,-1, -1,-1,-1, 1, 1,-1, -1, 1,-1,
    -1,-1, 1, 1, 1, 1, 1,-1, 1, -1,-1, 1, -1, 1, 1, 1, 1, 1,
    -1, 1, 1, -1, 1,-1, -1,-1,-1, -1, 1, 1, -1,-1,-1, -1,-1, 1,
     1, 1, 1, 1,-1,-1, 1, 1,-1, 1,-1,-1, 1, 1, 1, 1,-1, 1,
    -1,-1,-1, 1,-1,-1, 1,-1, 1, -1,-1,-1, 1,-1, 1, -1,-1, 1,
    -1, 1,-1, 1, 1, 1, 1, 1,-1, -1, 1,-1, -1, 1, 1, 1, 1, 1,
  ]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const b = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, count: 36 };
}

function buildGodRayQuadVAO(gl) {
  const pos = new Float32Array([-0.8, 0, 0, 0.8, 0, 0, 1.4, 9.0, 0, -0.8, 0, 0, 1.4, 9.0, 0, -1.4, 9.0, 0]);
  const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const bp = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bp);
  gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  const bu = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, bu);
  gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return { vao, count: 6 };
}

function _clampMobileRenderDimensions(rawW, rawH) {
  let w = Math.max(2, Math.round(rawW) & ~1);
  let h = Math.max(2, Math.round(rawH) & ~1);
  if (w * h > MAX_MOBILE_RENDER_PIXELS) {
    const s = Math.sqrt(MAX_MOBILE_RENDER_PIXELS / (w * h));
    w = Math.max(2, Math.floor(w * s) & ~1);
    h = Math.max(2, Math.floor(h * s) & ~1);
    while (w * h > MAX_MOBILE_RENDER_PIXELS && (w > 2 || h > 2)) {
      if (w >= h && w > 2) w -= 2;
      else if (h > 2) h -= 2;
      else break;
    }
  }
  return [w, h];
}

function _stripUnusedParsedCPUBuffers(parsed) {
  if (!parsed || typeof parsed !== "object") return parsed;
  if (Array.isArray(parsed.images)) {
    parsed.images = parsed.images.map((im) => ({
      mimeType: im?.mimeType || "image/webp",
      bytes: null,
      uri: im?.uri ?? null,
    }));
  }
  if (Array.isArray(parsed.meshes)) {
    for (const mesh of parsed.meshes) {
      for (const prim of mesh?.primitives || []) {
        prim.positions = null;
        prim.normals = null;
        prim.tangents = null;
        prim.uvs = null;
        prim.joints = null;
        prim.weights = null;
        prim.indices = null;
      }
    }
  }
  const compactFloatSlice = (ta) => {
    if (ta instanceof Float32Array && ta.buffer && ta.buffer.byteLength > ta.byteLength + 1024) {
      return new Float32Array(ta);
    }
    return ta;
  };
  if (Array.isArray(parsed.skins)) {
    for (const sk of parsed.skins) {
      if (sk?.inverseBindMatrices) {
        sk.inverseBindMatrices = compactFloatSlice(sk.inverseBindMatrices);
      }
    }
  }
  if (Array.isArray(parsed.animations)) {
    for (const anim of parsed.animations) {
      for (const samp of anim?.samplers || []) {
        if (samp?.input) samp.input = compactFloatSlice(samp.input);
        if (samp?.output) samp.output = compactFloatSlice(samp.output);
      }
    }
  }
  return parsed;
}

export class InfinityBladeRenderer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.isMobileFastPath = detectMobileGPUFastPath(options);
    this._activePointLightCount = this.isMobileFastPath ? Math.min(2, MAX_POINT_LIGHTS) : MAX_POINT_LIGHTS;
    this.allowPortraitRender = Boolean(options.allowPortraitRender);
    this.enableGTAO = options.enableGTAO !== false;
    this.isPortraitPaused = false;
    this._resizeDebounceTimer = null;
    this.maxDpr = options.maxDpr || 2.0;
    this._adaptiveQualityGovernor = new AdaptiveQualityGovernor(this.maxDpr);
    this.camera = new CameraChoreographer(16 / 9);
    this._reducedMotionExplicit = false;
    this._reducedMotionScale = resolveSystemReducedMotionScale();
    this._bindCameraReducedMotionHooks();

    this._contextLostCount = 0;
    this._contextRestoredCount = 0;
    this._isContextLost = false;
    this._contextRestoredListeners = new Set();
    this._contextRecoveryPromise = null;
    this._assetUseTick = 0;
    this._evictedAssetCount = 0;
    this._lastAppliedW = 0;
    this._lastAppliedH = 0;
    this._lastAppliedAspect = 0;
    this.texturePool = new PBRTexturePool({ mobileFastPath: this.isMobileFastPath });

    this._onCanvasContextLost = (e) => {
      e?.preventDefault?.();
      this._isContextLost = true;
      this._contextLostCount += 1;
      if (this._resizeDebounceTimer != null) {
        clearTimeout(this._resizeDebounceTimer);
        this._resizeDebounceTimer = null;
      }
    };
    this._onCanvasContextRestored = () => {
      this._handleCanvasContextRestored();
    };

    if (canvas && typeof canvas.addEventListener === "function") {
      canvas.addEventListener("webglcontextlost", this._onCanvasContextLost, false);
    }

    this.headlessThree = Boolean(options.headlessThree);
    const gl = this.headlessThree
      ? null
      : canvas.getContext("webgl2", {
          alpha: false,
          antialias: false,
          depth: true,
          stencil: false,
          powerPreference: "high-performance",
          preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
        });
    if (!gl && !this.headlessThree) {
      throw new Error("WebGL2 is required to run Infinity Blade");
    }
    this.gl = gl;

    this.useThreePipeline = Boolean(
      this.headlessThree ||
      options.forceThree ||
      (gl && typeof gl.getShaderPrecisionFormat === "function" && typeof gl.getActiveUniform === "function")
    );

    this.instances = new Set();
    this.assetCache = new Map();
    this._clonedMaterials = new Set();
    this._disposedCount = 0;
    this.sharedClipsParsed = null;
    this._sharedClipsPromise = null;
    this.activeZone = ZONE_PALETTES.ZONE_A;
    this.shadowsEnabled = true;
    this.hologramMode = null;
    this.hologramOrigin = Vec3.create(0, 1.85, 0);
    this.dizzyTargetInstance = null;

    this.flashPos = Vec3.create(0, 1.4, 1.2);
    this.flashColor = Vec3.create(0, 0, 0);
    this._pointPosFlat = new Float32Array(MAX_POINT_LIGHTS * 3);
    this._pointColFlat = new Float32Array(MAX_POINT_LIGHTS * 3);
    this._footPosFlat = new Float32Array([0, -999, 0, 0, -999, 0]);
    this._scratchModel = Mat4.create();
    this._scratchHead = Vec3.create();
    this._scratchShieldPos = Vec3.create();
    this._shieldDamageState = new Map();
    this._bloodlineNum = 1;
    this.bloodlineAtmosphere = computeBloodlineAtmosphereProfile(1, this.activeZone);
    this.elapsedTime = 0;

    this._lightningCooldown = 9.0 + Math.random() * 6.0;
    this._lightningAge = -1.0;
    this._lightningDuration = 0.44;
    this.stormLightningPulse = 0.0;

    if (this.headlessThree) {
      this._initHeadlessThreePipeline();
    } else if (this.useThreePipeline) {
      this._initThreePipeline(canvas, gl, options);
    } else {
      this._initMockFallbackPipeline(canvas, gl);
    }

    if (canvas && typeof canvas.addEventListener === "function") {
      canvas.addEventListener("webglcontextrestored", this._onCanvasContextRestored, false);
    }

    this._resizeObserver = null;
    if (typeof globalThis.ResizeObserver === "function" && canvas && typeof canvas === "object") {
      try {
        this._resizeObserver = new globalThis.ResizeObserver(() =>
          this.resizeToDisplaySize({ _fromObserver: true })
        );
        this._resizeObserver.observe(canvas);
      } catch {
        this._resizeObserver = null;
      }
    }

    if (canvas) {
      this.resizeToDisplaySize({ immediate: true });
    }
  }

  _initHeadlessThreePipeline() {
    this.vfx = new SlashTrailAndParticleSystem(null);
    this.threeRenderer = null;
    this.pmremGenerator = null;
    this.composer = null;
    this.gtaoPass = null;
    this.bloomPass = null;
    this.smaaPass = null;
    this.outputPass = null;
    this.fallbackEnvMap = null;
    this.skyPanoramaCache = new Map();
    this._storeStormBgTex = buildStoreStormPanoramaTexture(512, 256);
    this.skyPanoramaCache.set("procedural://store_storm_clouds", {
      bgTex: this._storeStormBgTex,
      envTex: this._storeStormBgTex,
    });

    this.threeScene = new THREE.Scene();
    this.threeScene.fog = new THREE.FogExp2(0x4c5a68, 0.0085);
    this.threeCamera = new THREE.PerspectiveCamera(47, 16 / 9, 0.12, 280.0);

    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 1.75);
    this._shadowHalfExtent = 4.8;
    this.threeScene.add(this.sunLight);
    this.threeScene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x789cc2, 0x1e2228, 0.85);
    this.threeScene.add(this.hemiLight);

    this.rimDirLight = new THREE.DirectionalLight(0xaad4ff, 0.65);
    this.threeScene.add(this.rimDirLight);
    this.threeScene.add(this.rimDirLight.target);

    this.studioFillLight = new THREE.DirectionalLight(0xc2dcff, 0.0);
    this.threeScene.add(this.studioFillLight);
    this.threeScene.add(this.studioFillLight.target);

    const activePlCount = this._activePointLightCount ?? MAX_POINT_LIGHTS;
    this.threePointLights = Array.from({ length: MAX_POINT_LIGHTS }, (_, idx) => {
      const pl = new THREE.PointLight(0xffaa55, 0.0, 14.0, 1.8);
      pl.visible = idx < activePlCount;
      this.threeScene.add(pl);
      return pl;
    });
    this.flashPointLight = new THREE.PointLight(0xffcc88, 0.0, 7.5, 2.0);
    this.flashPointLight.visible = true;
    this.threeScene.add(this.flashPointLight);

    const contactGeom = new THREE.PlaneGeometry(1.18, 1.18);
    const contactMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    this.contactShadowBlobs = [0, 1].map(() => {
      const m = new THREE.Mesh(contactGeom, contactMat);
      m.visible = false;
      this.threeScene.add(m);
      return m;
    });

    this.dizzyGroup = new THREE.Group();
    this.dizzyGroup.visible = false;
    this.dizzyStarMeshes = [];
    this.threeScene.add(this.dizzyGroup);

    this.vfxGroup = new THREE.Group();
    this.threeScene.add(this.vfxGroup);
    this._ribbonMeshes = new Map();
    this._radialGlowTex = buildRadialGlowTexture(64);
    this._streakLanceTex = buildStreakLanceTexture(64);
    this._ribbonFeatherTex = buildRibbonFeatherTexture(128, 64);
    this._shockwaveRingTex = buildShockwaveRingTexture(64);
    this._coinGemTex = buildCoinGemTexture(64);
    this._sparkPool = [];
    this._shockwavePool = [];
    this._rainRipplePool = [];
    this._spellArcPool = [];
    this._spellPillarMesh = null;
    this._spellWardMesh = null;
    this._spellWardInnerMat = null;
    this._spellSphereMesh = null;

    this._initThreeHologramsAndGodRays();
    this.postFX = {
      bloomThreshold: 1.48,
      bloomIntensity: 0.14,
      magicSlowMo: 0,
      resize: () => {},
      update: () => {},
    };
  }

  _initThreePipeline(canvas, gl, options) {
    this.vfx = new SlashTrailAndParticleSystem(null);

    this.threeRenderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      powerPreference: "high-performance",
      antialias: false,
      stencil: false,
      depth: true,
      preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
    });
    this.threeRenderer.outputColorSpace = THREE.SRGBColorSpace;
    this.threeRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.threeRenderer.toneMappingExposure = 0.96;
    this.threeRenderer.shadowMap.enabled = true;
    this.threeRenderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.threeScene = new THREE.Scene();
    this.threeScene.fog = new THREE.FogExp2(0x4c5a68, 0.0085);
    this.threeCamera = new THREE.PerspectiveCamera(47, 16 / 9, 0.12, 280.0);

    this.pmremGenerator = new THREE.PMREMGenerator(this.threeRenderer);
    this.pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this._fallbackEnvRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.fallbackEnvMap = this._fallbackEnvRT.texture;
    this.pmremGenerator._sourceTarget?.dispose?.();
    this.pmremGenerator._sourceTarget = null;
    roomEnv.dispose();
    this.threeScene.environment = this.fallbackEnvMap;
    this.threeScene.environmentIntensity = 0.68;
    this.threeScene.background = new THREE.Color(0x182638);

    this.skyPanoramaCache = new Map(); // uri -> { bgTex, envTex, envRT }
    this._skyPanoramaPending = new Set();
    this._skyPanoramaPromises = new Map();
    this._storeStormBgTex = buildStoreStormPanoramaTexture(512, 256);
    const storeEnvRT = this.pmremGenerator.fromEquirectangular(this._storeStormBgTex);
    this.pmremGenerator._sourceTarget?.dispose?.();
    this.pmremGenerator._sourceTarget = null;
    this.skyPanoramaCache.set("procedural://store_storm_clouds", {
      bgTex: this._storeStormBgTex,
      envTex: storeEnvRT.texture,
      envRT: storeEnvRT,
    });
    if (this.isMobileFastPath) {
      this._ensureZonePanoramaLoaded(ZONE_SKY_PANORAMAS.ZONE_A);
    } else {
      this._preloadZonePanoramas();
    }

    const shadowRes = 2048;
    this.sunLight = new THREE.DirectionalLight(0xfff0d4, 1.75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.camera.near = 1.0;
    this.sunLight.shadow.camera.far = 36.0;
    this.sunLight.shadow.camera.left = -4.8;
    this.sunLight.shadow.camera.right = 4.8;
    this.sunLight.shadow.camera.top = 4.8;
    this.sunLight.shadow.camera.bottom = -4.8;
    this.sunLight.shadow.bias = -0.00024;
    this.sunLight.shadow.normalBias = 0.009;
    this.sunLight.shadow.radius = 2.0;
    this._shadowHalfExtent = 4.8;
    this.threeScene.add(this.sunLight);
    this.threeScene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x789cc2, 0x1e2228, 0.85);
    this.threeScene.add(this.hemiLight);

    this.rimDirLight = new THREE.DirectionalLight(0xaad4ff, 0.65);
    this.rimDirLight.castShadow = false;
    this.threeScene.add(this.rimDirLight);
    this.threeScene.add(this.rimDirLight.target);

    this.studioFillLight = new THREE.DirectionalLight(0xc2dcff, 0.0);
    this.studioFillLight.castShadow = false;
    this.threeScene.add(this.studioFillLight);
    this.threeScene.add(this.studioFillLight.target);

    const activePlCount = this._activePointLightCount ?? MAX_POINT_LIGHTS;
    this.threePointLights = Array.from({ length: MAX_POINT_LIGHTS }, (_, idx) => {
      const pl = new THREE.PointLight(0xffaa55, 0.0, 14.0, 1.8);
      pl.castShadow = false;
      pl.visible = idx < activePlCount;
      this.threeScene.add(pl);
      return pl;
    });
    this.flashPointLight = new THREE.PointLight(0xffcc88, 0.0, 7.5, 2.0);
    this.flashPointLight.castShadow = false;
    this.flashPointLight.visible = true;
    this.threeScene.add(this.flashPointLight);

    this._initThreeScenePoolsAndVFX();
    this._initThreeHologramsAndGodRays();

    const rawInitW = Math.max(2, (canvas.width || 960) & ~1);
    const rawInitH = Math.max(2, (canvas.height || 540) & ~1);
    const [initW, initH] = this.isMobileFastPath
      ? _clampMobileRenderDimensions(
          rawInitH > rawInitW && !this.allowPortraitRender ? 960 : rawInitW,
          rawInitH > rawInitW && !this.allowPortraitRender ? 540 : rawInitH
        )
      : [rawInitW, rawInitH];
    this._buildPostProcessingPipeline(initW, initH);

    this.postFX = {
      bloomThreshold: 1.48,
      bloomIntensity: 0.14,
      magicSlowMo: 0,
      resize: () => {},
      update: () => {},
    };
  }

  _initThreeScenePoolsAndVFX() {
    const contactShadowTex = buildContactShadowTexture();
    this._contactShadowTex = contactShadowTex;
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const contactGeom = new THREE.PlaneGeometry(1.18, 1.18);
    contactGeom.rotateX(-Math.PI * 0.5);
    this.contactShadowBlobs = [0, 1].map(() => {
      const m = new THREE.Mesh(contactGeom, contactMat);
      m.visible = false;
      m.renderOrder = 2;
      this.threeScene.add(m);
      return m;
    });

    this.dizzyGroup = new THREE.Group();
    this.dizzyGroup.visible = false;
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffd24c,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.014, 8, 36), haloMat);
    haloMesh.rotation.x = Math.PI * 0.5 - 0.24;
    this.dizzyGroup.add(haloMesh);
    const starGeom = buildFivePointStarGeometry(0.085, 0.036, 0.016);
    const starMat = new THREE.MeshBasicMaterial({
      color: 0xffe875,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dizzyStarMeshes = Array.from({ length: 5 }, () => {
      const sm = new THREE.Mesh(starGeom, starMat);
      this.dizzyGroup.add(sm);
      return sm;
    });
    this.threeScene.add(this.dizzyGroup);

    this.vfxGroup = new THREE.Group();
    this.threeScene.add(this.vfxGroup);
    this._ribbonMeshes = new Map();
    this._radialGlowTex = buildRadialGlowTexture(64);
    this._streakLanceTex = buildStreakLanceTexture(64);
    this._ribbonFeatherTex = buildRibbonFeatherTexture(128, 64);
    this._shockwaveRingTex = buildShockwaveRingTexture(64);
    this._coinGemTex = buildCoinGemTexture(64);
    this._sparkPool = [];
    const sparkGeom = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 240; i++) {
      const sm = new THREE.Mesh(
        sparkGeom,
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: this._streakLanceTex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      sm.visible = false;
      sm.renderOrder = 22;
      this.vfxGroup.add(sm);
      this._sparkPool.push(sm);
    }

    const shockGeom = new THREE.PlaneGeometry(2, 2);
    shockGeom.rotateX(-Math.PI * 0.5);
    this._shockwavePool = Array.from({ length: 6 }, () => {
      const rm = new THREE.Mesh(
        shockGeom,
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: this._shockwaveRingTex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      rm.visible = false;
      rm.renderOrder = 19;
      this.vfxGroup.add(rm);
      return rm;
    });

    this._rainRippleTex = buildRainwaterRippleTexture(64);
    this._rainRipplePool = Array.from({ length: 10 }, () => {
      const rpMesh = new THREE.Mesh(
        shockGeom,
        new THREE.MeshBasicMaterial({
          color: 0xc2ecff,
          map: this._rainRippleTex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      rpMesh.visible = false;
      rpMesh.renderOrder = 18;
      this.vfxGroup.add(rpMesh);
      return rpMesh;
    });

    this._spellArcPool = Array.from({ length: 4 }, () => {
      const arcGeom = new THREE.BufferGeometry();
      arcGeom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(10 * 3), 3));
      const ln = new THREE.Line(
        arcGeom,
        new THREE.LineBasicMaterial({
          color: 0x9eeeff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ln.frustumCulled = false;
      ln.visible = false;
      ln.renderOrder = 23;
      this.vfxGroup.add(ln);
      return ln;
    });

    this._spellPillarMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.68, 4.6, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe88a,
        map: this._ribbonFeatherTex,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this._spellPillarMesh.visible = false;
    this._spellPillarMesh.renderOrder = 21;
    this.vfxGroup.add(this._spellPillarMesh);

    const wardHexGeom = new THREE.CylinderGeometry(0.68, 0.68, 1.68, 6, 2, true);
    this._spellWardMesh = new THREE.Mesh(
      wardHexGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        wireframe: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this._spellWardInnerMat = new THREE.MeshBasicMaterial({
      color: 0x1ac8ff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this._spellWardMesh.add(new THREE.Mesh(wardHexGeom, this._spellWardInnerMat));
    this._spellWardMesh.visible = false;
    this._spellWardMesh.renderOrder = 21;
    this.vfxGroup.add(this._spellWardMesh);

    this._spellSphereMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xb84dff,
        wireframe: true,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this._spellSphereMesh.visible = false;
    this._spellSphereMesh.renderOrder = 21;
    this.vfxGroup.add(this._spellSphereMesh);
  }

  _disposePostProcessingPipeline() {
    if (this.bloomPass) {
      this.bloomPass.dispose?.();
      this.bloomPass = null;
    }
    if (this.gtaoPass) {
      this.gtaoPass.dispose?.();
      this.gtaoPass = null;
    }
    if (this.smaaPass) {
      this.smaaPass.dispose?.();
      this.smaaPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose?.();
      this.outputPass = null;
    }
    this.renderPass = null;
    if (this.composer) {
      this.composer.dispose?.();
      this.composer = null;
    }
  }

  _buildPostProcessingPipeline(initW, initH) {
    this._disposePostProcessingPipeline();
    if (!this.threeRenderer || !this.threeScene || !this.threeCamera) return;

    if (this.isMobileFastPath) {
      const tinyWriteTarget = new THREE.WebGLRenderTarget(2, 2, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        samples: 0,
      });
      tinyWriteTarget.texture.name = "EffectComposer.rt1_tiny_unused";
      this.composer = new EffectComposer(this.threeRenderer, tinyWriteTarget);
      this.composer.renderTarget2?.dispose?.();
      const mainReadTarget = new THREE.WebGLRenderTarget(initW, initH, {
        type: THREE.HalfFloatType,
        depthBuffer: true,
        samples: 0,
      });
      mainReadTarget.texture.name = "EffectComposer.rt2_hdr";
      this.composer.renderTarget2 = mainReadTarget;
      this.composer.readBuffer = mainReadTarget;
      this.composer.writeBuffer = tinyWriteTarget;
      this.composer.swapBuffers = () => {};
      this.composer._width = initW;
      this.composer._height = initH;
      this.composer._pixelRatio = 1;

      this.renderPass = new RenderPass(this.threeScene, this.threeCamera);
      this.composer.addPass(this.renderPass);
      this.gtaoPass = null;
      const bloomW = Math.max(2, initW >> 1);
      const bloomH = Math.max(2, initH >> 1);
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(bloomW, bloomH), 0.14, 0.28, 1.48);
      this.composer.passes.push(this.bloomPass);
      this.bloomPass.setSize(bloomW, bloomH);
      this.smaaPass = null;
      this.outputPass = new OutputPass();
      this.outputPass.needsSwap = false;
      this.composer.addPass(this.outputPass);
    } else {
      this.composer = new EffectComposer(this.threeRenderer);
      this.composer.setSize(initW, initH);
      this.renderPass = new RenderPass(this.threeScene, this.threeCamera);
      this.composer.addPass(this.renderPass);

      this.gtaoPass = null;
      if (this.enableGTAO) {
        try {
          this.gtaoPass = new GTAOPass(this.threeScene, this.threeCamera, initW, initH);
          this.gtaoPass.output = GTAOPass.OUTPUT.Default;
          this.gtaoPass.blendIntensity = 0.76;
          this.gtaoPass.updateGtaoMaterial({
            radius: 0.42,
            distanceExponent: 1.6,
            thickness: 0.85,
            scale: 1.0,
            samples: 16,
          });
          this.composer.addPass(this.gtaoPass);
        } catch {
          this.gtaoPass = null;
        }
      }

      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.14, 0.28, 1.48);
      this.composer.addPass(this.bloomPass);

      this.smaaPass = new SMAAPass(initW, initH);
      this.composer.addPass(this.smaaPass);

      this.outputPass = new OutputPass();
      this.composer.addPass(this.outputPass);
    }
  }

  _ensureZonePanoramaLoaded(uri) {
    if (!uri || uri.startsWith("procedural://") || typeof globalThis.document === "undefined") {
      return Promise.resolve(null);
    }
    if (this.skyPanoramaCache?.has(uri)) {
      return Promise.resolve(this.skyPanoramaCache.get(uri));
    }
    if (!this._skyPanoramaPending) this._skyPanoramaPending = new Set();
    if (!this._skyPanoramaPromises) this._skyPanoramaPromises = new Map();
    if (this._skyPanoramaPromises.has(uri)) {
      return this._skyPanoramaPromises.get(uri);
    }
    this._skyPanoramaPending.add(uri);

    const finalizePanorama = (tex, tempBlobUrl = null) => {
      this._skyPanoramaPending.delete(uri);
      this._skyPanoramaPromises.delete(uri);
      if (tempBlobUrl) {
        try {
          URL.revokeObjectURL(tempBlobUrl);
        } catch {}
      }
      if (!tex || !this.pmremGenerator || this._isContextLost) {
        if (tex) _closeAndDisposeTexture(tex);
        return null;
      }
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      if (this.isMobileFastPath) {
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
      } else {
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 8;
      }
      attachImmediateBitmapCloseOnUpload(tex);

      if (this.isMobileFastPath && this.skyPanoramaCache) {
        for (const [oldUri, oldEntry] of [...this.skyPanoramaCache.entries()]) {
          if (!oldUri.startsWith("procedural://") && oldUri !== uri) {
            _closeAndDisposeTexture(oldEntry.bgTex);
            if (oldEntry.envRT) oldEntry.envRT.dispose?.();
            else oldEntry.envTex?.dispose?.();
            this.skyPanoramaCache.delete(oldUri);
          }
        }
      }

      const envRT = this.pmremGenerator.fromEquirectangular(tex);
      if (!tex.userData?.ibBitmapClosed && this.threeRenderer?.initTexture) {
        try {
          this.threeRenderer.initTexture(tex);
        } catch {}
      }
      this.pmremGenerator._sourceTarget?.dispose?.();
      this.pmremGenerator._sourceTarget = null;

      const entry = { bgTex: tex, envTex: envRT.texture, envRT };
      this.skyPanoramaCache.set(uri, entry);
      return entry;
    };

    const loadViaTextureLoader = (srcUrl, tempBlobUrl = null) =>
      new Promise((resolve) => {
        const texLoader = new THREE.TextureLoader();
        texLoader.load(
          srcUrl,
          (tex) => {
            if (tex && !tex.userData?.ibDimensions) {
              tex.userData = {
                ...tex.userData,
                ibDimensions: {
                  width: Number(tex.image?.width) || 0,
                  height: Number(tex.image?.height) || 0,
                },
                ibBackedByImageBitmap: false,
                ibBitmapClosed: true,
              };
            }
            resolve(finalizePanorama(tex, tempBlobUrl));
          },
          undefined,
          () => {
            if (tempBlobUrl) {
              try {
                URL.revokeObjectURL(tempBlobUrl);
              } catch {}
            }
            this._skyPanoramaPending?.delete(uri);
            this._skyPanoramaPromises?.delete(uri);
            resolve(null);
          }
        );
      });

    const p = deviceAssetStore
      .fetchArrayBuffer(uri)
      .then(async (ab) => {
        if (!ab || ab.byteLength === 0) {
          this._skyPanoramaPending?.delete(uri);
          this._skyPanoramaPromises?.delete(uri);
          return null;
        }
        if (typeof globalThis.createImageBitmap === "function" && typeof Blob !== "undefined") {
          const blob = new Blob([ab], { type: "image/webp" });
          const baseOpts = this.isMobileFastPath
            ? {
                resizeWidth: 2048,
                resizeHeight: 1024,
                resizeQuality: "high",
                imageOrientation: "flipY",
                premultiplyAlpha: "none",
                colorSpaceConversion: "none",
              }
            : {
                imageOrientation: "flipY",
                premultiplyAlpha: "none",
                colorSpaceConversion: "none",
              };
          let bitmap = null;
          try {
            bitmap = await globalThis.createImageBitmap(blob, baseOpts);
          } catch {
            try {
              const fallbackOpts = this.isMobileFastPath
                ? { resizeWidth: 2048, resizeHeight: 1024, resizeQuality: "high" }
                : undefined;
              bitmap = await globalThis.createImageBitmap(blob, fallbackOpts);
            } catch {
              bitmap = await globalThis.createImageBitmap(blob);
            }
          }
          if (bitmap) {
            const tex = new THREE.Texture(bitmap);
            tex.name = uri;
            tex.flipY = false;
            tex.needsUpdate = true;
            return finalizePanorama(tex, null);
          }
        }
        if (typeof Blob !== "undefined" && typeof URL?.createObjectURL === "function") {
          const tempUrl = URL.createObjectURL(new Blob([ab], { type: "image/webp" }));
          return loadViaTextureLoader(tempUrl, tempUrl);
        }
        return loadViaTextureLoader(uri, null);
      })
      .catch(() => {
        this._skyPanoramaPending?.delete(uri);
        this._skyPanoramaPromises?.delete(uri);
        return null;
      });

    this._skyPanoramaPromises.set(uri, p);
    return p;
  }

  _preloadZonePanoramas() {
    if (typeof globalThis.document === "undefined") return;
    const uniqueUris = new Set(Object.values(ZONE_SKY_PANORAMAS));
    for (const uri of uniqueUris) {
      this._ensureZonePanoramaLoaded(uri);
    }
  }

  _initThreeHologramsAndGodRays() {
    this.holoGroup = new THREE.Group();
    this.holoGroup.visible = false;
    const globeMat = new THREE.MeshBasicMaterial({
      color: 0x38c8ff,
      wireframe: true,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x1668a8,
      transparent: true,
      opacity: 0.20,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.holoEarth = new THREE.Mesh(new THREE.SphereGeometry(1.15, 28, 20), globeMat);
    this.holoEarth.add(new THREE.Mesh(new THREE.SphereGeometry(1.11, 20, 14), innerMat));
    this.holoGroup.add(this.holoEarth);

    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xff8c2e,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beaconGeom = new THREE.SphereGeometry(0.065, 10, 8);
    this.holoBeacons = Array.from({ length: 8 }, () => {
      const m = new THREE.Mesh(beaconGeom, beaconMat);
      this.holoGroup.add(m);
      return m;
    });

    const moonMat = new THREE.MeshBasicMaterial({
      color: 0x8ce5ff,
      wireframe: true,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.holoMoon = new THREE.Mesh(new THREE.SphereGeometry(0.30, 16, 12), moonMat);
    this.holoGroup.add(this.holoMoon);
    this.holoShards = Array.from({ length: 6 }, () => {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), moonMat);
      this.holoGroup.add(s);
      return s;
    });
    this.threeScene.add(this.holoGroup);

    this.godRayGroup = new THREE.Group();
    this.godRayGroup.visible = false;
    this.threeScene.add(this.godRayGroup);
  }

  _initMockFallbackPipeline(canvas, gl) {
    this.fallbackTextures = {
      white: createSolidTexture(gl, [255, 255, 255, 255], true),
      black: createSolidTexture(gl, [0, 0, 0, 255], true),
      orm: createSolidTexture(gl, [255, 110, 230, 255], false),
      normal: createSolidTexture(gl, [128, 128, 255, 255], false),
    };
    this.progShadow = compileAndLink(gl, SHADOW_DEPTH_VS, SHADOW_DEPTH_FS, "Shadow");
    this.progPBR = compileAndLink(gl, PBR_SKINNED_VS, PBR_SKINNED_FS, "PBR");
    this.progSkybox = compileAndLink(gl, SKYBOX_VS, SKYBOX_FS, "Skybox");
    this.progHolo = compileAndLink(gl, HOLOGRAM_VS, HOLOGRAM_FS, "Hologram");
    this.progGodRay = compileAndLink(gl, GODRAY_VS, GODRAY_FS, "GodRay");
    this._cacheUniformLocations();
    this._initShadowMap(2048);

    this.cubemaps = new Map();
    for (const [key, pal] of Object.entries(ZONE_PALETTES)) {
      this.cubemaps.set(key, buildZoneCubemap(gl, pal));
    }
    this.skyCube = buildCubeVAO(gl);
    this.holoSphere = buildSphereVAO(gl, 1.0, 20, 30);
    this.godRayQuad = buildGodRayQuadVAO(gl);
    this.postFX = new PostFXPipeline(gl, canvas.width || 960, canvas.height || 540);
    this.vfx = new SlashTrailAndParticleSystem(gl);

    this.lightViewMatrix = Mat4.create();
    this.lightProjMatrix = Mat4.create();
    this.lightViewProjMatrix = Mat4.create();
  }

  dispose() {
    this.clearScene();
    if (this._resizeDebounceTimer != null) {
      clearTimeout(this._resizeDebounceTimer);
      this._resizeDebounceTimer = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this.canvas && typeof this.canvas.removeEventListener === "function") {
      if (this._onCanvasContextLost) {
        this.canvas.removeEventListener("webglcontextlost", this._onCanvasContextLost, false);
      }
      if (this._onCanvasContextRestored) {
        this.canvas.removeEventListener("webglcontextrestored", this._onCanvasContextRestored, false);
      }
    }
    this._contextRestoredListeners?.clear?.();
    if (this.useThreePipeline) {
      this._radialGlowTex?.dispose();
      this._streakLanceTex?.dispose();
      this._ribbonFeatherTex?.dispose();
      this._shockwaveRingTex?.dispose();
      this._coinGemTex?.dispose();
      this._rainRippleTex?.dispose();
      this._contactShadowTex?.dispose();
      this._fallbackEnvRT?.dispose?.();
      this.fallbackEnvMap?.dispose?.();
      for (const entry of this.skyPanoramaCache?.values?.() || []) {
        _closeAndDisposeTexture(entry.bgTex);
        if (entry.envRT) entry.envRT.dispose?.();
        else entry.envTex?.dispose?.();
      }
      this.skyPanoramaCache?.clear?.();
      this.texturePool?.clear?.({ disposeTextures: true });
      this.pmremGenerator?.dispose();
      this._disposePostProcessingPipeline?.();
      this.threeRenderer?.dispose();
    }
  }

  _cacheUniformLocations() {
    const gl = this.gl;
    const locs = (prog, names) => {
      const out = {};
      for (const n of names) out[n] = gl.getUniformLocation(prog, n);
      return out;
    };
    this.uShadow = locs(this.progShadow, ["u_lightViewProj", "u_model", "u_isSkinned", "u_jointMatrices[0]"]);
    this.uPBR = locs(this.progPBR, [
      "u_viewProj", "u_lightViewProj", "u_model", "u_isSkinned", "u_jointMatrices[0]",
      "u_albedoMap", "u_normalMap", "u_ormMap", "u_emissiveMap", "u_envCubemap", "u_shadowMap",
      "u_baseColorFactor", "u_metalRoughFactor", "u_emissiveFactor", "u_uvScale",
      "u_camPos", "u_sunDir", "u_sunColor", "u_shadowSkyColor", "u_rimColor",
      "u_rimStrength", "u_rimExponent", "u_fogColor", "u_fogDensity", "u_shadowsEnabled",
      "u_flashPos", "u_flashColor", "u_statusTint",
      "u_pointLightPos[0]", "u_pointLightColor[0]", "u_actorFootPos[0]",
    ]);
  }

  _initShadowMap(size) {
    const gl = this.gl;
    this.shadowSize = size;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setPortraitPaused(paused) {
    const next = Boolean(paused);
    const prev = Boolean(this.isPortraitPaused);
    this.isPortraitPaused = next;
    if (next && this._resizeDebounceTimer != null) {
      clearTimeout(this._resizeDebounceTimer);
      this._resizeDebounceTimer = null;
    } else if (prev && !next && this.canvas) {
      this.resizeToDisplaySize({ immediate: true });
    }
    return this.isPortraitPaused;
  }

  onContextRestored(cb) {
    if (typeof cb !== "function") return () => {};
    if (!this._contextRestoredListeners) this._contextRestoredListeners = new Set();
    this._contextRestoredListeners.add(cb);
    return () => {
      this._contextRestoredListeners?.delete(cb);
    };
  }

  getContextRecoveryPromise() {
    return this._contextRecoveryPromise || Promise.resolve();
  }

  _handleCanvasContextRestored() {
    this._isContextLost = false;
    this._contextRestoredCount = (this._contextRestoredCount || 0) + 1;

    const recovery = (async () => {
      try {
        if (this.useThreePipeline && !this.headlessThree) {
          this._rebuildThreePipelineOnContextRestore();
        }
        for (const cb of [...(this._contextRestoredListeners || [])]) {
          try {
            await cb();
          } catch {
          }
        }
        if (this.useThreePipeline && !this.headlessThree && this._skyPanoramaPromises?.size > 0) {
          const activePano = ZONE_SKY_PANORAMAS[this.activeZone?.id] || ZONE_SKY_PANORAMAS.ZONE_A;
          const panoPromise = this._skyPanoramaPromises.get(activePano);
          if (panoPromise) {
            await Promise.race([panoPromise, new Promise((r) => setTimeout(r, 500))]);
          }
        }
        if (this.useThreePipeline && !this.headlessThree && !this._isContextLost) {
          await this.warmSceneGPUAsync({ timeoutMs: 700 });
        }
      } catch {
      }
    })();

    this._contextRecoveryPromise = recovery;
    return recovery;
  }

  _detachPreLossSceneWithoutDispose() {
    for (const inst of [...this.instances]) {
      if (!inst) continue;
      if (inst._threeMixer) {
        try {
          inst._threeMixer.stopAllAction();
          if (inst._threeRoot) inst._threeMixer.uncacheRoot(inst._threeRoot);
        } catch {}
        inst._threeMixer = null;
      }
      inst._threeActions?.clear?.();
      inst._threeActiveAction = null;
      inst._onPlayAnimationHook = null;
      inst._onAttachEquipmentHook = null;

      if (inst._slotThreeRoots) {
        for (const childRoot of inst._slotThreeRoots.values()) {
          childRoot?.parent?.remove(childRoot);
        }
        inst._slotThreeRoots.clear();
      }
      if (inst._prevAttachedRoots) {
        for (const oldRoot of inst._prevAttachedRoots) {
          oldRoot?.parent?.remove(oldRoot);
        }
        inst._prevAttachedRoots.clear();
      }
      if (inst.attachments) {
        for (const att of inst.attachments.values()) {
          if (att?.instance) {
            att.instance._threeRoot?.parent?.remove(att.instance._threeRoot);
            att.instance._threeRoot = null;
            att.instance._assetRef = null;
          }
        }
      }
      if (inst._backScabbardGroup) {
        inst._backScabbardGroup.parent?.remove(inst._backScabbardGroup);
        inst._backScabbardGroup = null;
      }
      inst._backScabbardMeta = null;
      if (inst._threeRoot) {
        inst._threeRoot.parent?.remove(inst._threeRoot);
        inst._threeRoot = null;
      }
      inst._assetRef = null;
    }

    if (this._ribbonMeshes) {
      for (const rm of this._ribbonMeshes.values()) {
        this.vfxGroup?.remove(rm);
      }
      this._ribbonMeshes.clear();
    }
    this._clonedMaterials?.clear?.();
    this.instances.clear();
    if (this.vfx) {
      this.vfx.trails?.clear?.();
      if (this.vfx.particles) this.vfx.particles.length = 0;
      if (this.vfx.shockwaves) this.vfx.shockwaves.length = 0;
      if (this.vfx.rainRipples) this.vfx.rainRipples.length = 0;
      if (this.vfx.spellConstructs) this.vfx.spellConstructs.length = 0;
      this.vfx.setDizzyStars?.(null, false);
    }
    this._shieldDamageState?.clear?.();
    this._bossEnrageAuras?.clear?.();
    this._activePropOpenAnims?.clear?.();
    this.dizzyTargetInstance = null;
    this.hologramMode = null;

    for (const blob of this.contactShadowBlobs || []) {
      if (blob) this.threeScene?.remove(blob);
    }
    if (this.dizzyGroup) this.threeScene?.remove(this.dizzyGroup);
    if (this.vfxGroup) this.threeScene?.remove(this.vfxGroup);
    if (this.holoGroup) this.threeScene?.remove(this.holoGroup);
    if (this.godRayGroup) this.threeScene?.remove(this.godRayGroup);
  }

  _rebuildThreePipelineOnContextRestore() {
    if (!this.threeRenderer || !this.threeScene || !this.threeCamera) return;
    if (this._resizeDebounceTimer != null) {
      clearTimeout(this._resizeDebounceTimer);
      this._resizeDebounceTimer = null;
    }

    this._detachPreLossSceneWithoutDispose();
    this.texturePool?.clear?.({ disposeTextures: false });
    for (const asset of this.assetCache.values()) {
      if (asset?.threeTemplate) {
        asset.threeTemplate.scene = null;
        asset.threeTemplate.animations = [];
      }
    }
    this.assetCache.clear();
    _sharedBackScabbardTemplates = null;
    _sharedWovenLinenNormalTex = null;
    _sharedShieldFractureTex = null;

    this._fallbackEnvRT = null;
    this.fallbackEnvMap = null;
    this.pmremGenerator = null;
    this._storeStormBgTex = null;
    this.skyPanoramaCache?.clear?.();
    this._skyPanoramaPending?.clear?.();
    this._skyPanoramaPromises?.clear?.();
    this.threeScene.background = new THREE.Color(0x182638);
    this.threeScene.environment = null;

    this.composer = null;
    this.bloomPass = null;
    this.gtaoPass = null;
    this.smaaPass = null;
    this.outputPass = null;
    this.renderPass = null;

    this._initThreeScenePoolsAndVFX();
    this._initThreeHologramsAndGodRays();

    this.pmremGenerator = new THREE.PMREMGenerator(this.threeRenderer);
    this.pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this._fallbackEnvRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.fallbackEnvMap = this._fallbackEnvRT.texture;
    this.pmremGenerator._sourceTarget?.dispose?.();
    this.pmremGenerator._sourceTarget = null;
    roomEnv.dispose();
    this.threeScene.environment = this.fallbackEnvMap;

    this._storeStormBgTex = buildStoreStormPanoramaTexture(512, 256);
    const storeEnvRT = this.pmremGenerator.fromEquirectangular(this._storeStormBgTex);
    this.pmremGenerator._sourceTarget?.dispose?.();
    this.pmremGenerator._sourceTarget = null;
    this.skyPanoramaCache.set("procedural://store_storm_clouds", {
      bgTex: this._storeStormBgTex,
      envTex: storeEnvRT.texture,
      envRT: storeEnvRT,
    });

    const activePanoUri = ZONE_SKY_PANORAMAS[this.activeZone?.id] || ZONE_SKY_PANORAMAS.ZONE_A;
    if (this.isMobileFastPath) {
      if (activePanoUri && !activePanoUri.startsWith("procedural://")) {
        this._ensureZonePanoramaLoaded(activePanoUri);
      }
    } else {
      this._preloadZonePanoramas();
    }

    if (this.sunLight?.shadow) {
      this.sunLight.shadow.map = null;
      this.sunLight.shadow.needsUpdate = true;
    }
    if (this.threeRenderer.shadowMap) {
      this.threeRenderer.shadowMap.needsUpdate = true;
    }

    const curW = Math.max(2, (this._lastAppliedW || this.canvas?.width || 960) & ~1);
    const curH = Math.max(2, (this._lastAppliedH || this.canvas?.height || 540) & ~1);
    this.threeRenderer.setPixelRatio(1);
    this.threeRenderer.setSize(curW, curH, false);
    this._buildPostProcessingPipeline(curW, curH);
  }

  resizeToDisplaySize(options = {}) {
    if (!this.canvas) return;
    const immediate = Boolean(options?.immediate);
    const fromObserver = Boolean(options?._fromObserver);

    if (fromObserver && !immediate && this.isMobileFastPath && this._lastAppliedW > 0 && typeof setTimeout === "function") {
      if (this._resizeDebounceTimer != null) {
        clearTimeout(this._resizeDebounceTimer);
      }
      this._resizeDebounceTimer = setTimeout(() => {
        this._resizeDebounceTimer = null;
        this.resizeToDisplaySize({ immediate: true });
      }, 120);
      return;
    }
    if (this._resizeDebounceTimer != null) {
      clearTimeout(this._resizeDebounceTimer);
      this._resizeDebounceTimer = null;
    }

    const adaptiveCap = this._adaptiveQualityGovernor ? this._adaptiveQualityGovernor.currentDpr : this.maxDpr;
    const dpr = Math.min(globalThis.window?.devicePixelRatio || 1, this.maxDpr, adaptiveCap);
    const rect = typeof this.canvas.getBoundingClientRect === "function" ? this.canvas.getBoundingClientRect() : null;
    const cssW = (rect && rect.width > 0 ? rect.width : 0) || this.canvas.clientWidth || this.canvas.width || 960;
    const cssH = (rect && rect.height > 0 ? rect.height : 0) || this.canvas.clientHeight || this.canvas.height || 540;

    let allowPortrait = Boolean(this.allowPortraitRender || options?.allowPortraitRender);
    if (!allowPortrait) {
      try {
        const sp = new URLSearchParams(globalThis.location?.search || "");
        if (sp.get("allow_portrait") === "1") allowPortrait = true;
      } catch {}
    }

    if (this.isMobileFastPath && (this.isPortraitPaused || (cssH > cssW && !allowPortrait))) {
      return;
    }

    let w = Math.max(2, Math.round(cssW * dpr) & ~1);
    let h = Math.max(2, Math.round(cssH * dpr) & ~1);
    if (this.isMobileFastPath && w * h > MAX_MOBILE_RENDER_PIXELS) {
      [w, h] = _clampMobileRenderDimensions(w, h);
    }

    this.camera.setViewportAspect(cssW, cssH);

    if (
      this._lastAppliedW === w &&
      this._lastAppliedH === h &&
      Math.abs((this._lastAppliedAspect || 0) - this.camera.aspect) < 1e-4
    ) {
      return;
    }
    const sizeChanged = this._lastAppliedW !== w || this._lastAppliedH !== h;
    this._lastAppliedW = w;
    this._lastAppliedH = h;
    this._lastAppliedAspect = this.camera.aspect;

    if (this.useThreePipeline) {
      if (this.headlessThree) {
        this.threeCamera.aspect = this.camera.aspect;
        this.threeCamera.updateProjectionMatrix();
        return;
      }

      if (sizeChanged) {
        if (this.isMobileFastPath) {
          this.composer?.renderTarget2?.dispose?.();
        } else {
          this.composer?.readBuffer?.dispose?.();
          this.composer?.writeBuffer?.dispose?.();
        }
        if (this.bloomPass) {
          this.bloomPass.renderTargetBright?.dispose?.();
          for (const rt of this.bloomPass.renderTargetsHorizontal || []) rt?.dispose?.();
          for (const rt of this.bloomPass.renderTargetsVertical || []) rt?.dispose?.();
        }
      }

      this.threeRenderer.setPixelRatio(1);
      this.threeRenderer.setSize(w, h, false);
      this.threeCamera.aspect = this.camera.aspect;
      this.threeCamera.updateProjectionMatrix();

      if (this.isMobileFastPath) {
        if (this.composer) {
          this.composer._width = w;
          this.composer._height = h;
          this.composer._pixelRatio = 1;
          this.composer.readBuffer = this.composer.renderTarget2;
          this.composer.writeBuffer = this.composer.renderTarget1;
          this.composer.readBuffer?.setSize(w, h);
          if (this.composer.writeBuffer && (this.composer.writeBuffer.width !== 2 || this.composer.writeBuffer.height !== 2)) {
            this.composer.writeBuffer.dispose?.();
            this.composer.writeBuffer.setSize(2, 2);
          }
          for (const pass of this.composer.passes || []) {
            if (pass !== this.bloomPass) pass.setSize?.(w, h);
          }
        }
        if (this.bloomPass) {
          const bloomW = Math.max(2, w >> 1);
          const bloomH = Math.max(2, h >> 1);
          this.bloomPass.resolution.set(bloomW, bloomH);
          this.bloomPass.setSize(bloomW, bloomH);
        }
      } else {
        if (this.composer) this.composer.setSize(w, h);
        if (this.gtaoPass) this.gtaoPass.setSize(w, h);
        if (this.bloomPass) this.bloomPass.resolution.set(w, h);
        if (this.smaaPass) this.smaaPass.setSize(w, h);
      }
    } else {
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      this.postFX.resize(w, h);
    }
  }

  setZoneByNode(nodeId) {
    this._activeNodeId = String(nodeId || "").trim().toUpperCase();
    this.activeZone = paletteForNodeId(nodeId);
    this.postFX.bloomThreshold = this.activeZone.bloomThreshold;
    this.postFX.bloomIntensity = this.activeZone.bloomIntensity;
    this.bloodlineAtmosphere = computeBloodlineAtmosphereProfile(this._bloodlineNum, this.activeZone);
  }

  setZonePalette(paletteKey) {
    if (ZONE_PALETTES[paletteKey]) {
      this.activeZone = ZONE_PALETTES[paletteKey];
      this.postFX.bloomThreshold = this.activeZone.bloomThreshold;
      this.postFX.bloomIntensity = this.activeZone.bloomIntensity;
      this.bloodlineAtmosphere = computeBloodlineAtmosphereProfile(this._bloodlineNum, this.activeZone);
      if (this.isMobileFastPath && paletteKey === "ZONE_STORE_STORM") {
        if (!this._isContextLost && this.skyPanoramaCache) {
          for (const [oldUri, oldEntry] of [...this.skyPanoramaCache.entries()]) {
            if (!oldUri.startsWith("procedural://")) {
              _closeAndDisposeTexture(oldEntry.bgTex);
              if (oldEntry.envRT) oldEntry.envRT.dispose?.();
              else oldEntry.envTex?.dispose?.();
              this.skyPanoramaCache.delete(oldUri);
            }
          }
        }
        this.evictUnusedAssets();
      }
    }
  }

  setBloodlineAtmosphere(bloodlineNum = 1, zoneId = null) {
    this._bloodlineNum = Number.isFinite(Number(bloodlineNum)) ? Math.trunc(Number(bloodlineNum)) : 1;
    if (zoneId) {
      this.activeZone = _resolveCanonicalZoneObject(zoneId, this.activeZone);
      if (this.postFX) {
        this.postFX.bloomThreshold = this.activeZone.bloomThreshold;
        this.postFX.bloomIntensity = this.activeZone.bloomIntensity;
      }
    }
    const profile = computeBloodlineAtmosphereProfile(this._bloodlineNum, this.activeZone);
    this.bloodlineAtmosphere = profile;

    const [minCd, maxCd] = profile.lightningCooldownRange;
    if (this._lightningCooldown > maxCd) {
      this._lightningCooldown = minCd + Math.random() * (maxCd - minCd);
    }

    if (this.useThreePipeline && this.sunLight && this.hemiLight && this.rimDirLight && this.threeScene?.fog) {
      this.sunLight.color.setRGB(profile.sunColorRGB[0], profile.sunColorRGB[1], profile.sunColorRGB[2]);
      this.sunLight.intensity = profile.sunIntensity;
      this.hemiLight.color.setRGB(profile.hemiSkyRGB[0], profile.hemiSkyRGB[1], profile.hemiSkyRGB[2]);
      this.hemiLight.groundColor.setRGB(profile.hemiGroundRGB[0], profile.hemiGroundRGB[1], profile.hemiGroundRGB[2]);
      this.rimDirLight.color.setRGB(profile.rimColorRGB[0], profile.rimColorRGB[1], profile.rimColorRGB[2]);
      this.rimDirLight.intensity = profile.rimIntensity;
      this.threeScene.fog.color.setRGB(profile.fogColorRGB[0], profile.fogColorRGB[1], profile.fogColorRGB[2]);
      this.threeScene.fog.density = profile.fogDensity;
    }
    return profile;
  }

  setDizzyStarsTarget(instOrNull) {
    this.dizzyTargetInstance = instOrNull || null;
  }

  async ensureSharedClipsLoaded(url = SHARED_CHARACTER_CLIPS_URL) {
    if (this.sharedClipsParsed) return this.sharedClipsParsed;
    if (this._sharedClipsPromise) return this._sharedClipsPromise;
    this._sharedClipsPromise = (async () => {
      try {
        const ab = await deviceAssetStore.fetchArrayBuffer(url);
        if (!ab || ab.byteLength === 0) return null;
        this.sharedClipsParsed = parseGLB(ab, "");
        for (const inst of this.instances) {
          if (inst.parsed.skins.length > 0) {
            inst.bindSharedAnimations(this.sharedClipsParsed);
          }
        }
        return this.sharedClipsParsed;
      } catch {
        return null;
      }
    })();
    return this._sharedClipsPromise;
  }

  async loadGLBAsset(url) {
    if (this.assetCache.has(url)) {
      const hit = this.assetCache.get(url);
      hit._lastUsedAt = ++this._assetUseTick;
      return hit;
    }

    const slashIdx = url.lastIndexOf("/");
    const baseUrl = slashIdx >= 0 ? url.slice(0, slashIdx + 1) : "";
    const arrayBuf = await deviceAssetStore.fetchArrayBuffer(url);
    const parsed = parseGLB(arrayBuf, baseUrl);

    if (parsed.skins.length > 0 && url !== SHARED_CHARACTER_CLIPS_URL) {
      await this.ensureSharedClipsLoaded();
    }

    if (this.useThreePipeline) {
      const threeTemplate = await buildThreeAssetFromGLBBuffer(arrayBuf, baseUrl, url, {
        mobileFastPath: this.isMobileFastPath,
        texturePool: this.texturePool,
      });
      if (!this.headlessThree) {
        _stripUnusedParsedCPUBuffers(parsed);
      }
      const asset = { parsed, gpuMeshes: null, threeTemplate, url, _lastUsedAt: ++this._assetUseTick };
      this.assetCache.set(url, asset);
      return asset;
    }

    const uploaded = await uploadParsedGLB(this.gl, parsed, this.fallbackTextures);
    uploaded._lastUsedAt = ++this._assetUseTick;
    this.assetCache.set(url, uploaded);
    return uploaded;
  }

  _withTemporaryActorVisibility(includeHiddenActors) {
    const saved = [];
    if (Array.isArray(includeHiddenActors)) {
      for (const item of includeHiddenActors) {
        if (!item) continue;
        const inst = item.parsed ? item : item.instance?.parsed ? item.instance : null;
        if (inst) {
          saved.push({ inst, prevVisible: inst.visible, obj: null });
          inst.visible = true;
        } else if (item.isObject3D) {
          saved.push({ inst: null, prevVisible: item.visible, obj: item });
          item.visible = true;
        }
      }
    }
    return () => {
      for (const s of saved) {
        if (s.inst) {
          s.inst.visible = s.prevVisible;
          if (!s.prevVisible && s.inst._threeRoot) s.inst._threeRoot.visible = false;
        } else if (s.obj) {
          s.obj.visible = s.prevVisible;
        }
      }
    };
  }

  _prepareSceneForShaderWarm() {
    this.camera.update(0);
    const effectiveZone = this._updatePointLightsAndContacts();
    this._updateShieldBattleDamageVisuals();
    this._updateBossEnrageAuraVisuals(0);
    this._syncThreeSceneAndRender(effectiveZone, 0, false, { skipRender: true });
    if (typeof this.threeRenderer?.initTexture === "function") {
      for (const entry of this.texturePool?.entries?.values?.() || []) {
        if (entry?.tex && entry.tex.userData?.ibBitmapClosed === false) {
          this.threeRenderer.initTexture(entry.tex);
        }
      }
      for (const skyEntry of this.skyPanoramaCache?.values?.() || []) {
        if (skyEntry?.bgTex && skyEntry.bgTex.userData?.ibBitmapClosed === false) {
          this.threeRenderer.initTexture(skyEntry.bgTex);
        }
      }
    }
    this.threeScene.updateMatrixWorld(true);
  }

  warmSceneGPU(options = {}) {
    if (!this.useThreePipeline || !this.threeRenderer || this._isContextLost || this.headlessThree) {
      return { warmed: false, compiledPrograms: 0 };
    }
    if (this.isMobileFastPath) {
      this.evictUnusedAssets();
    }
    const progsBefore = Array.isArray(this.threeRenderer.info?.programs)
      ? this.threeRenderer.info.programs.length
      : 0;
    const restoreVis = this._withTemporaryActorVisibility(options?.includeHiddenActors);
    try {
      this._prepareSceneForShaderWarm();
      this.threeRenderer.compile(this.threeScene, this.threeCamera);
    } catch {
    } finally {
      restoreVis();
    }
    if (!this._isContextLost) {
      try {
        this.renderFrame(0);
        this._shaderWarmCount = (this._shaderWarmCount || 0) + 1;
      } catch {}
    }
    const progsAfter = Array.isArray(this.threeRenderer.info?.programs)
      ? this.threeRenderer.info.programs.length
      : 0;
    return {
      warmed: true,
      compiledPrograms: Math.max(0, progsAfter - progsBefore),
      totalPrograms: progsAfter,
    };
  }

  async warmSceneGPUAsync(options = {}) {
    if (!this.useThreePipeline || !this.threeRenderer || this._isContextLost || this.headlessThree) {
      return { warmed: false, async: true, compiledPrograms: 0 };
    }
    if (this.isMobileFastPath) {
      this.evictUnusedAssets();
    }
    const progsBefore = Array.isArray(this.threeRenderer.info?.programs)
      ? this.threeRenderer.info.programs.length
      : 0;
    const timeoutMs = Number.isFinite(options?.timeoutMs) ? Math.max(50, options.timeoutMs) : 4000;
    const restoreVis = this._withTemporaryActorVisibility(options?.includeHiddenActors);
    try {
      this._prepareSceneForShaderWarm();
      if (typeof this.threeRenderer.compileAsync === "function") {
        let timerId = null;
        try {
          await Promise.race([
            this.threeRenderer.compileAsync(this.threeScene, this.threeCamera),
            new Promise((resolve) => {
              timerId = setTimeout(resolve, timeoutMs);
            }),
          ]);
        } finally {
          if (timerId != null) clearTimeout(timerId);
        }
      } else {
        this.threeRenderer.compile?.(this.threeScene, this.threeCamera);
      }
    } catch {
    } finally {
      restoreVis();
    }
    if (!this._isContextLost) {
      try {
        this.renderFrame(0);
        this._shaderWarmCount = (this._shaderWarmCount || 0) + 1;
      } catch {}
    }
    const progsAfter = Array.isArray(this.threeRenderer.info?.programs)
      ? this.threeRenderer.info.programs.length
      : 0;
    return {
      warmed: true,
      async: true,
      compiledPrograms: Math.max(0, progsAfter - progsBefore),
      totalPrograms: progsAfter,
    };
  }

  setSharedClipsParsed(sharedParsed) {
    if (!sharedParsed || !Array.isArray(sharedParsed.animations)) return null;
    this.sharedClipsParsed = sharedParsed;
    for (const inst of this.instances) {
      if (inst.parsed.skins.length > 0) {
        inst.bindSharedAnimations(this.sharedClipsParsed);
      }
    }
    return this.sharedClipsParsed;
  }

  async loadGLBFromArrayBuffer(key, arrayBuffer) {
    const parsed = parseGLB(arrayBuffer);
    if (String(key || "").includes("forge_shared_clips")) {
      this.setSharedClipsParsed(parsed);
    }
    if (this.useThreePipeline) {
      const threeTemplate = await buildThreeAssetFromGLBBuffer(arrayBuffer, "", key || "", {
        mobileFastPath: this.isMobileFastPath,
        texturePool: this.texturePool,
      });
      const asset = { parsed, gpuMeshes: null, threeTemplate, url: key || "" };
      if (key) this.assetCache.set(key, asset);
      return asset;
    }
    const uploaded = await uploadParsedGLB(this.gl, parsed, this.fallbackTextures);
    if (key) this.assetCache.set(key, uploaded);
    return uploaded;
  }

  _ensureThreeObjectForInstance(inst) {
    if (!this.useThreePipeline || !inst || inst._threeRoot) return inst?._threeRoot || null;

    const tpl = inst._assetRef?.threeTemplate;
    let rootObj;
    let mixer = null;
    const actions = new Map();

    if (tpl && tpl.scene) {
      rootObj = SkeletonUtils.clone(tpl.scene);
    } else {
      rootObj = new THREE.Group();
    }

    const boneByName = new Map();
    rootObj.traverse((o) => {
      if (o.position && o.quaternion && o.scale) {
        o.userData = {
          ...o.userData,
          ibBindRestPos: o.position.clone(),
          ibBindRestQuat: o.quaternion.clone(),
          ibBindRestScale: o.scale.clone(),
        };
      }
      if (o.name) {
        boneByName.set(o.name, o);
        const noDots = o.name.replace(/\./g, "");
        if (noDots && !boneByName.has(noDots)) {
          boneByName.set(noDots, o);
        }
      }
    });

    const guardTelemetry = {
      sharedClipsMaterialized: 0,
      unretargetedIntercepts: 0,
      omittedSpineTracksRestored: 0,
    };

    if (tpl && tpl.scene && (tpl.animations?.length > 0 || inst.parsed.skins.length > 0)) {
      mixer = new THREE.AnimationMixer(rootObj);
      for (const rawClip of tpl.animations || []) {
        const guardedClip = ensureThreeClipSpineRestGuard(rawClip, boneByName, inst.parsed);
        if (guardedClip !== rawClip) {
          guardTelemetry.omittedSpineTracksRestored += guardedClip.userData?.ibSpineRestTracksAdded || 0;
        }
        actions.set(guardedClip.name, mixer.clipAction(guardedClip));
      }
    }

    inst._threeRoot = rootObj;
    inst._threeMixer = mixer;
    inst._threeActions = actions;
    inst._threeActiveAction = null;
    inst._threeBoneByName = boneByName;
    inst._threeWorldSynced = false;
    inst._retargetGuardTelemetry = guardTelemetry;

    if (mixer) {
      mixer.addEventListener("finished", (evt) => {
        if (!evt?.action || evt.action !== inst._threeActiveAction) return;
        const finishedName = evt.action.getClip?.()?.name || "";
        if (finishedName.includes("Death") || finishedName.includes("death")) return;
        const idleTarget = inst.desiredIdleClip || "Idle_Combat";
        if (idleTarget && idleTarget !== finishedName) {
          inst.playAnimation(idleTarget, { loop: true, speed: 1.0, restart: true, crossFade: 0.14 });
        }
      });
    }

    const triggerThreeClip = (clipName, { loop = true, speed = 1.0, restart = true, crossFade = 0.12 } = {}) => {
      if (!mixer) return;
      if (!inst._sharedClipsSource && this.sharedClipsParsed && inst.parsed.skins.length > 0) {
        inst.bindSharedAnimations(this.sharedClipsParsed);
      }
      if (!actions.has(clipName)) {
        const candAnim =
          inst.activeAnim && inst.activeAnim.name === clipName
            ? inst.activeAnim
            : inst._resolveAnimationClip(clipName);
        if (candAnim) {
          const dynThreeClip = parsedClipToThreeAnimationClip(candAnim, {
            targetParsed: inst.parsed,
            sharedClipsParsed: inst._sharedClipsSource || this.sharedClipsParsed,
            boneByName,
          });
          if (dynThreeClip) {
            guardTelemetry.sharedClipsMaterialized += 1;
            if (dynThreeClip.userData?.ibRetargetedByGuard) {
              guardTelemetry.unretargetedIntercepts += 1;
            }
            guardTelemetry.omittedSpineTracksRestored += dynThreeClip.userData?.ibSpineRestTracksAdded || 0;
            actions.set(clipName, mixer.clipAction(dynThreeClip));
          }
        }
      }
      if (!actions.has(clipName)) return;
      const nextAct = actions.get(clipName);
      const prevAct = inst._threeActiveAction;

      for (const a of actions.values()) {
        if (a !== prevAct && a !== nextAct) {
          a.stop();
        }
      }

      nextAct.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      nextAct.clampWhenFinished = !loop;
      nextAct.enabled = true;
      nextAct.setEffectiveTimeScale(1);
      nextAct.timeScale = speed;

      if (prevAct === nextAct) {
        if (restart) {
          nextAct.setEffectiveWeight(1);
          nextAct.reset().play();
          if (crossFade <= 0) {
            mixer.update(0);
            rootObj.updateMatrixWorld(true);
          }
        }
        return;
      }
      nextAct.setEffectiveWeight(1);
      nextAct.reset().play();
      if (prevAct && crossFade > 0) {
        prevAct.crossFadeTo(nextAct, crossFade, false);
      } else {
        if (prevAct) prevAct.stop();
        mixer.update(0);
        rootObj.updateMatrixWorld(true);
      }
      inst._threeActiveAction = nextAct;
    };

    inst._onPlayAnimationHook = triggerThreeClip;
    inst._slotThreeRoots = new Map();
    inst._onAttachEquipmentHook = (slot, entry) => {
      const prevSlotRoot = inst._slotThreeRoots.get(slot);
      if (!entry || !entry.instance) {
        if (prevSlotRoot) {
          prevSlotRoot.parent?.remove(prevSlotRoot);
          this._disposeThreeSubtree?.(prevSlotRoot);
          inst._slotThreeRoots.delete(slot);
          inst._prevAttachedRoots?.delete(prevSlotRoot);
        }
        if (this.isMobileFastPath && !this._isContextLost) {
          this.evictUnusedAssets();
        }
        return;
      }
      if (prevSlotRoot && prevSlotRoot !== entry.instance._threeRoot) {
        prevSlotRoot.parent?.remove(prevSlotRoot);
        this._disposeThreeSubtree?.(prevSlotRoot);
        inst._prevAttachedRoots?.delete(prevSlotRoot);
        if (slot === "shield" && this._shieldDamageState) {
          for (const [k, dmgEntry] of this._shieldDamageState.entries()) {
            if (this._resolveActorForShieldDamage?.(dmgEntry.actorId) === inst) {
              this._shieldDamageState.delete(k);
            }
          }
        }
      }
      rootObj.position.set(inst.position[0], inst.position[1], inst.position[2]);
      rootObj.quaternion.set(inst.rotation[0], inst.rotation[1], inst.rotation[2], inst.rotation[3]);
      rootObj.scale.set(inst.scale[0], inst.scale[1], inst.scale[2]);
      rootObj.updateMatrixWorld(true);
      const childRoot = this._syncThreeAttachmentForInstance(inst, rootObj, entry);
      if (childRoot) {
        inst._slotThreeRoots.set(slot, childRoot);
        if (!inst._prevAttachedRoots) inst._prevAttachedRoots = new Set();
        inst._prevAttachedRoots.add(childRoot);
      }
      inst._threeWorldSynced = true;
      if (this.isMobileFastPath && prevSlotRoot && !this._isContextLost) {
        this.evictUnusedAssets();
      }
    };
    if (inst.activeAnim) {
      triggerThreeClip(inst.activeAnim.name, {
        loop: inst.animLoop,
        speed: inst.animSpeed,
        restart: true,
        crossFade: 0,
      });
    }
    return rootObj;
  }

  _syncThreeAttachmentForInstance(inst, rootObj, att) {
    const { slot, boneNodeIndex, instance: childInst, transfer } = att;
    if (!childInst) return null;
    if (!childInst._assetRef) {
      for (const cached of this.assetCache.values()) {
        if (cached.parsed === childInst.parsed) {
          childInst._assetRef = cached;
          break;
        }
      }
    }
    const childRoot = this._ensureThreeObjectForInstance(childInst);
    if (!childRoot) return null;
    childRoot.visible = childInst.visible;

    const targetBoneName = inst.parsed.nodes[boneNodeIndex]?.name || null;
    const targetBoneObj = resolveThreeMountObject(inst._threeBoneByName, slot, targetBoneName) || rootObj;
    if (childRoot.parent !== targetBoneObj) {
      targetBoneObj.add(childRoot);
    }

    _tmpDesiredPos.set(0, 0, 0);
    _tmpDesiredQuat.set(0, 0, 0, 1);
    if (childInst.localTranslations.length > 0 && childInst.parsed.nodes[0]) {
      const restT = childInst.parsed.nodes[0].translation;
      const restR = childInst.parsed.nodes[0].rotation;
      const lt = childInst.localTranslations[0];
      const lr = childInst.localRotations[0];
      const isModified =
        Math.abs(lt[0] - restT[0]) > 1e-4 ||
        Math.abs(lt[1] - restT[1]) > 1e-4 ||
        Math.abs(lt[2] - restT[2]) > 1e-4 ||
        Math.abs(lr[0] - restR[0]) > 1e-4 ||
        Math.abs(lr[1] - restR[1]) > 1e-4 ||
        Math.abs(lr[2] - restR[2]) > 1e-4 ||
        Math.abs(lr[3] - restR[3]) > 1e-4;
      if (isModified) {
        _tmpDesiredPos.set(lt[0] - restT[0], lt[1] - restT[1], lt[2] - restT[2]);
        _tmpDesiredQuat.set(lr[0], lr[1], lr[2], lr[3]);
      }
    }

    if (transfer && transfer.duration > 0) {
      const alpha = clamp(transfer.elapsed / transfer.duration, 0.0, 1.0);
      _tmpDesiredMat.compose(_tmpDesiredPos, _tmpDesiredQuat, _tmpUnitScale);
      _tmpTargetWorldMat.multiplyMatrices(targetBoneObj.matrixWorld, _tmpDesiredMat);
      _tmpTargetWorldMat.decompose(_tmpToPos, _tmpToQuat, _tmpToScale);

      _tmpFromPos.set(transfer.fromWorldPos[0], transfer.fromWorldPos[1], transfer.fromWorldPos[2]);
      _tmpFromQuat.set(
        transfer.fromWorldQuat[0],
        transfer.fromWorldQuat[1],
        transfer.fromWorldQuat[2],
        transfer.fromWorldQuat[3]
      );
      _tmpBlendPos.lerpVectors(_tmpFromPos, _tmpToPos, alpha);
      _tmpBlendQuat.slerpQuaternions(_tmpFromQuat, _tmpToQuat, alpha);

      _tmpBlendWorldMat.compose(_tmpBlendPos, _tmpBlendQuat, _tmpToScale);
      _tmpInvParentMat.copy(targetBoneObj.matrixWorld).invert();
      _tmpLocalMat.multiplyMatrices(_tmpInvParentMat, _tmpBlendWorldMat);
      _tmpLocalMat.decompose(childRoot.position, childRoot.quaternion, childRoot.scale);
    } else {
      childRoot.position.copy(_tmpDesiredPos);
      childRoot.quaternion.copy(_tmpDesiredQuat);
      childRoot.scale.set(1, 1, 1);
    }

    childRoot.updateMatrixWorld(true);
    att.worldMatrix.set(childRoot.matrixWorld.elements);
    Mat4.getTranslation(att.worldPos, att.worldMatrix);
    Mat4.getRotation(att.worldQuat, att.worldMatrix);
    att.hasWorldPose = true;

    const deltaMat = inst._computeChildDeltaMatrix(childInst);
    Mat4.invert(inst._scratchInvDelta, deltaMat);
    Mat4.multiply(childInst.modelMatrix, att.worldMatrix, inst._scratchInvDelta);

    return childRoot;
  }

  spawnInstance(uploadedAsset) {
    const inst = new GLTFInstance(uploadedAsset);
    inst._assetRef = uploadedAsset;
    if (this.sharedClipsParsed && inst.parsed.skins.length > 0) {
      inst.bindSharedAnimations(this.sharedClipsParsed);
    }
    this.instances.add(inst);
    if (this.useThreePipeline) {
      const rootObj = this._ensureThreeObjectForInstance(inst);
      if (rootObj) this.threeScene.add(rootObj);
    }
    return inst;
  }

  _disposeThreeSubtree(rootObj) {
    if (!rootObj || rootObj._ibDisposed || typeof rootObj.traverse !== "function") return;
    rootObj._ibDisposed = true;
    rootObj.traverse((obj) => {
      obj._ibDisposed = true;
      if (obj.isSkinnedMesh && obj.skeleton && !obj.skeleton._ibSharedTemplate && !obj.skeleton._ibDisposed) {
        obj.skeleton._ibDisposed = true;
        obj.skeleton.dispose?.();
        this._disposedCount = (this._disposedCount || 0) + 1;
      }
      if (!obj.isMesh) return;
      const geom = obj.geometry;
      if (geom && !geom.userData?.ibSharedTemplate && !geom.userData?._ibDisposed) {
        geom.userData = { ...geom.userData, _ibDisposed: true };
        geom.dispose?.();
        this._disposedCount = (this._disposedCount || 0) + 1;
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const mat of mats) {
        if (mat && !mat.userData?.ibSharedTemplate && !mat.userData?._ibDisposed) {
          mat.userData = { ...mat.userData, _ibDisposed: true };
          mat.dispose?.();
          this._clonedMaterials?.delete(mat);
          this._disposedCount = (this._disposedCount || 0) + 1;
        }
      }
    });
  }

  _disposeInstanceResources(inst) {
    if (!inst) return;
    if (this.useThreePipeline) {
      if (inst._threeMixer) {
        try {
          inst._threeMixer.stopAllAction();
          if (inst._threeRoot) inst._threeMixer.uncacheRoot(inst._threeRoot);
        } catch {
        }
        inst._threeMixer = null;
      }
      inst._threeActions?.clear?.();
      inst._threeActiveAction = null;
      inst._onPlayAnimationHook = null;
      inst._onAttachEquipmentHook = null;

      if (inst._slotThreeRoots) {
        for (const childRoot of inst._slotThreeRoots.values()) {
          childRoot?.parent?.remove(childRoot);
          this._disposeThreeSubtree(childRoot);
        }
        inst._slotThreeRoots.clear();
      }
      if (inst._prevAttachedRoots) {
        for (const oldRoot of inst._prevAttachedRoots) {
          oldRoot?.parent?.remove(oldRoot);
          this._disposeThreeSubtree(oldRoot);
        }
        inst._prevAttachedRoots.clear();
      }
      if (inst.attachments) {
        for (const att of inst.attachments.values()) {
          if (att?.instance?._threeRoot) {
            att.instance._threeRoot.parent?.remove(att.instance._threeRoot);
            this._disposeThreeSubtree(att.instance._threeRoot);
            att.instance._threeRoot = null;
          }
        }
      }
      if (inst._backScabbardGroup) {
        inst._backScabbardGroup.parent?.remove(inst._backScabbardGroup);
        this._disposeThreeSubtree(inst._backScabbardGroup);
        inst._backScabbardGroup = null;
      }
      inst._backScabbardMeta = null;
      if (inst._threeRoot) {
        inst._threeRoot.parent?.remove(inst._threeRoot);
        this._disposeThreeSubtree(inst._threeRoot);
        inst._threeRoot = null;
      }
    }
    this._shieldDamageState?.delete(inst);
  }

  getVramByteBreakdown() {
    const drawW = this.gl?.drawingBufferWidth || this._lastAppliedW || this.canvas?.width || 0;
    const drawH = this.gl?.drawingBufferHeight || this._lastAppliedH || this.canvas?.height || 0;
    const maxRenderPixels = this.isMobileFastPath ? MAX_MOBILE_RENDER_PIXELS : drawW * drawH;

    let fboBytes = 0;
    let textureBytes = 0;
    let geometryBytes = 0;
    let cpuImageBitmapBytes = 0;

    const calcRenderTargetBytes = (rt) => {
      if (!rt || !(rt.width > 0) || !(rt.height > 0)) return 0;
      const texCount = Array.isArray(rt.textures) && rt.textures.length > 0 ? rt.textures.length : 1;
      const texType = rt.texture?.type;
      const bpp = texType === THREE.FloatType ? 16 : texType === THREE.HalfFloatType ? 8 : 4;
      const msaaFactor = (rt.samples || 0) > 0 ? rt.samples + 1 : 1;
      const colorB = rt.width * rt.height * bpp * texCount * msaaFactor;
      const depthB = rt.depthBuffer ? rt.width * rt.height * 4 * msaaFactor : 0;
      return colorB + depthB;
    };

    if (this.useThreePipeline) {
      if (!this.headlessThree) {
        fboBytes += drawW * drawH * 8;

        const seenRTs = new Set();
        const addRT = (rt) => {
          if (!rt || seenRTs.has(rt)) return;
          seenRTs.add(rt);
          fboBytes += calcRenderTargetBytes(rt);
        };
        if (this.composer) {
          addRT(this.composer.readBuffer);
          addRT(this.composer.writeBuffer);
        }
        if (this.bloomPass) {
          addRT(this.bloomPass.renderTargetBright);
          for (const rt of this.bloomPass.renderTargetsHorizontal || []) addRT(rt);
          for (const rt of this.bloomPass.renderTargetsVertical || []) addRT(rt);
        }
        if (this.gtaoPass) {
          addRT(this.gtaoPass.gtaoRenderTarget);
          addRT(this.gtaoPass.pdRenderTarget);
          addRT(this.gtaoPass.normalRenderTarget);
          addRT(this.gtaoPass.beautyRenderTarget);
        }
        if (this.smaaPass) {
          addRT(this.smaaPass.edgesRT);
          addRT(this.smaaPass.weightsRT);
        }

        if (this.shadowsEnabled && this.sunLight?.castShadow) {
          const sw = this.sunLight.shadow?.mapSize?.width || 2048;
          const sh = this.sunLight.shadow?.mapSize?.height || 2048;
          fboBytes += sw * sh * 4;
        }

        const PMREM_TARGET_BYTES = 256 * 256 * 6 * 4;
        const seenPmremTex = new Set();
        if (this.fallbackEnvMap) {
          seenPmremTex.add(this.fallbackEnvMap);
          fboBytes += PMREM_TARGET_BYTES;
        }
        for (const skyEntry of this.skyPanoramaCache?.values?.() || []) {
          if (skyEntry?.envTex && skyEntry.envTex !== skyEntry.bgTex && !seenPmremTex.has(skyEntry.envTex)) {
            seenPmremTex.add(skyEntry.envTex);
            fboBytes += PMREM_TARGET_BYTES;
          }
        }
      }

      const seenTexSources = new Set();
      const visitTex = (tex) => {
        if (!tex || tex.isRenderTargetTexture || tex.isPMREMTexture) return;
        const dedupKey = tex.source || tex;
        if (seenTexSources.has(dedupKey)) return;
        seenTexSources.add(dedupKey);

        const dims = tex.userData?.ibDimensions;
        const srcData = tex.source?.data || tex.image;
        const w = Number(dims?.width) || Number(srcData?.width) || 0;
        const h = Number(dims?.height) || Number(srcData?.height) || 0;
        if (w <= 0 || h <= 0) return;

        const mipFactor = tex.generateMipmaps ? 4 / 3 : 1;
        textureBytes += Math.round(w * h * 4 * mipFactor);

        const isUnclosedBitmap =
          (tex.userData?.ibBackedByImageBitmap === true && tex.userData?.ibBitmapClosed === false) ||
          Boolean(srcData && !srcData._ibClosedBitmap && typeof srcData.close === "function");
        if (isUnclosedBitmap) {
          cpuImageBitmapBytes += w * h * 4;
        }
      };

      for (const entry of this.texturePool?.entries?.values?.() || []) {
        if (entry?.tex) visitTex(entry.tex);
      }
      for (const skyEntry of this.skyPanoramaCache?.values?.() || []) {
        if (skyEntry?.bgTex) visitTex(skyEntry.bgTex);
      }
      for (const procTex of [
        this._storeStormBgTex,
        this._radialGlowTex,
        this._streakLanceTex,
        this._ribbonFeatherTex,
        this._shockwaveRingTex,
        this._coinGemTex,
        this._rainRippleTex,
        this._contactShadowTex,
        _sharedWovenLinenNormalTex,
        _sharedShieldFractureTex,
      ]) {
        visitTex(procTex);
      }
      for (const asset of this.assetCache?.values?.() || []) {
        const tplScene = asset?.threeTemplate?.scene;
        if (tplScene && typeof tplScene.traverse === "function") {
          tplScene.traverse((obj) => {
            if (!obj.isMesh) return;
            const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
            for (const mat of mats) {
              if (!mat) continue;
              for (const t of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap]) {
                visitTex(t);
              }
            }
          });
        }
      }

      const seenGeoms = new Set();
      const seenArrays = new Set();
      const visitGeom = (geom) => {
        if (!geom || geom.userData?._ibDisposed || seenGeoms.has(geom)) return;
        seenGeoms.add(geom);
        const idxArr = geom.index?.array;
        if (idxArr && !seenArrays.has(idxArr)) {
          seenArrays.add(idxArr);
          geometryBytes += idxArr.byteLength || 0;
        }
        for (const attr of Object.values(geom.attributes || {})) {
          const arr = attr?.array;
          if (arr && !seenArrays.has(arr)) {
            seenArrays.add(arr);
            geometryBytes += arr.byteLength || 0;
          }
        }
      };

      for (const asset of this.assetCache?.values?.() || []) {
        const tplScene = asset?.threeTemplate?.scene;
        if (tplScene && typeof tplScene.traverse === "function") {
          tplScene.traverse((obj) => {
            if (obj.geometry) visitGeom(obj.geometry);
          });
        }
      }
      if (this.threeScene && typeof this.threeScene.traverse === "function") {
        this.threeScene.traverse((obj) => {
          if (obj.geometry) visitGeom(obj.geometry);
        });
      }
    } else {
      fboBytes += drawW * drawH * 8 + (this.shadowSize ? this.shadowSize * this.shadowSize * 4 : 0);
    }

    const poolStats = this.texturePool
      ? this.texturePool.getStats()
      : { uniqueTextures: 0, totalRefs: 0 };
    const totalBytes = fboBytes + textureBytes + geometryBytes + cpuImageBitmapBytes;
    const totalMB = Number((totalBytes / (1024 * 1024)).toFixed(3));
    const totalDecimalMB = Number((totalBytes / 1_000_000).toFixed(3));

    return {
      fboBytes,
      textureBytes,
      geometryBytes,
      cpuImageBitmapBytes,
      totalBytes,
      totalMB,
      totalDecimalMB,
      pooledUniqueTextures: poolStats.uniqueTextures,
      totalPoolRefs: poolStats.totalRefs,
      maxRenderPixels,
    };
  }

  getResourceTelemetry() {
    let activeArenaMeshes = 0;
    let activeActorMeshes = 0;
    const liveClonedMats = new Set();
    const visitedMeshes = new Set();

    if (this.useThreePipeline) {
      const scanSubtree = (rootObj, isActorBranch) => {
        if (!rootObj || rootObj._ibDisposed || typeof rootObj.traverse !== "function") return;
        rootObj.traverse((obj) => {
          if (!obj.isMesh || visitedMeshes.has(obj)) return;
          visitedMeshes.add(obj);
          if (isActorBranch) activeActorMeshes++;
          else activeArenaMeshes++;
          const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          for (const mat of mats) {
            if (mat && !mat.userData?.ibSharedTemplate && !mat.userData?._ibDisposed) {
              liveClonedMats.add(mat);
            }
          }
        });
      };

      for (const inst of this.instances) {
        if (!inst || !(inst.parsed?.skins?.length > 0)) continue;
        if (inst._threeRoot) scanSubtree(inst._threeRoot, true);
        for (const att of inst.attachments?.values?.() || []) {
          if (att?.instance?._threeRoot) scanSubtree(att.instance._threeRoot, true);
        }
      }
      for (const inst of this.instances) {
        if (!inst || inst.parsed?.skins?.length > 0) continue;
        if (inst._threeRoot) scanSubtree(inst._threeRoot, false);
      }
    } else {
      for (const inst of this.instances) {
        const meshCount = (inst?.parsed?.nodes || []).filter((n) => n.mesh != null).length;
        if (inst?.parsed?.skins?.length > 0) {
          activeActorMeshes += meshCount;
          for (const att of inst.attachments?.values?.() || []) {
            activeActorMeshes += (att?.instance?.parsed?.nodes || []).filter((n) => n.mesh != null).length;
          }
        } else {
          activeArenaMeshes += meshCount;
        }
      }
    }

    for (const m of this._clonedMaterials || []) {
      if (m && !m.userData?._ibDisposed) liveClonedMats.add(m);
    }

    const glMem = this.threeRenderer?.info?.memory || null;
    const glProgs = this.threeRenderer?.info?.programs || null;
    const vramBreakdown = this.getVramByteBreakdown();

    return {
      activeArenaMeshes,
      activeActorMeshes,
      clonedMaterials: liveClonedMats.size,
      disposedCount: this._disposedCount || 0,
      activeInstances: this.instances.size,
      cachedAssets: this.assetCache.size,
      evictedAssetCount: this._evictedAssetCount || 0,
      activeRibbonMeshes: this._ribbonMeshes ? this._ribbonMeshes.size : 0,
      isMobileFastPath: Boolean(this.isMobileFastPath),
      portraitPaused: Boolean(this.isPortraitPaused),
      contextLostCount: this._contextLostCount || 0,
      contextRestoredCount: this._contextRestoredCount || 0,
      vramBytes: vramBreakdown.totalBytes,
      vramMB: vramBreakdown.totalMB,
      vramBreakdown,
      pooledUniqueTextures: vramBreakdown.pooledUniqueTextures,
      cpuImageBitmapBytes: vramBreakdown.cpuImageBitmapBytes,
      webglGeometries: glMem ? glMem.geometries : 0,
      webglTextures: glMem ? glMem.textures : 0,
      webglPrograms: Array.isArray(glProgs) ? glProgs.length : 0,
    };
  }

  evictUnusedAssets({
    maxCachedArenas = this.isMobileFastPath ? 0 : 4,
    maxCachedTitans = this.isMobileFastPath ? 0 : 5,
    maxCachedCharacters = this.isMobileFastPath ? 0 : 6,
    maxCachedEquipment = this.isMobileFastPath ? 0 : 18,
    maxCachedProps = this.isMobileFastPath ? 0 : 8,
    maxCachedOther = this.isMobileFastPath ? 0 : 8,
  } = {}) {
    if (!this.assetCache || this.assetCache.size === 0 || this._isContextLost) return 0;

    const inUseAssets = new Set();
    const inUseParsed = new Set();
    for (const inst of this.instances) {
      if (!inst) continue;
      if (inst._assetRef) inUseAssets.add(inst._assetRef);
      if (inst.parsed) inUseParsed.add(inst.parsed);
      for (const att of inst.attachments?.values?.() || []) {
        if (att?.instance?._assetRef) inUseAssets.add(att.instance._assetRef);
        if (att?.instance?.parsed) inUseParsed.add(att.instance.parsed);
      }
    }

    const unreferencedArenas = [];
    const unreferencedTitans = [];
    const unreferencedCharacters = [];
    const unreferencedEquipment = [];
    const unreferencedProps = [];
    const unreferencedOther = [];
    for (const [url, asset] of this.assetCache.entries()) {
      if (!asset || inUseAssets.has(asset) || (asset.parsed && inUseParsed.has(asset.parsed))) continue;
      const u = String(url || "");
      if (u.includes("forge_shared_clips")) continue;
      if (u.includes("/arenas/")) {
        unreferencedArenas.push([url, asset]);
      } else if (u.includes("/titan_")) {
        unreferencedTitans.push([url, asset]);
      } else if (u.includes("/characters/")) {
        unreferencedCharacters.push([url, asset]);
      } else if (u.includes("/equipment/")) {
        unreferencedEquipment.push([url, asset]);
      } else if (u.includes("/props/")) {
        unreferencedProps.push([url, asset]);
      } else {
        unreferencedOther.push([url, asset]);
      }
    }

    const byOldestUse = (a, b) => (a[1]._lastUsedAt || 0) - (b[1]._lastUsedAt || 0);
    unreferencedArenas.sort(byOldestUse);
    unreferencedTitans.sort(byOldestUse);
    unreferencedCharacters.sort(byOldestUse);
    unreferencedEquipment.sort(byOldestUse);
    unreferencedProps.sort(byOldestUse);
    unreferencedOther.sort(byOldestUse);

    const toEvict = [];
    while (unreferencedArenas.length > Math.max(0, maxCachedArenas)) {
      toEvict.push(unreferencedArenas.shift());
    }
    while (unreferencedTitans.length > Math.max(0, maxCachedTitans)) {
      toEvict.push(unreferencedTitans.shift());
    }
    while (unreferencedCharacters.length > Math.max(0, maxCachedCharacters)) {
      toEvict.push(unreferencedCharacters.shift());
    }
    while (unreferencedEquipment.length > Math.max(0, maxCachedEquipment)) {
      toEvict.push(unreferencedEquipment.shift());
    }
    while (unreferencedProps.length > Math.max(0, maxCachedProps)) {
      toEvict.push(unreferencedProps.shift());
    }
    while (unreferencedOther.length > Math.max(0, maxCachedOther)) {
      toEvict.push(unreferencedOther.shift());
    }

    let evicted = 0;
    const disposedUnpooledTexSet = new Set();
    for (const [url, asset] of toEvict) {
      this.assetCache.delete(url);
      evicted += 1;
      this._evictedAssetCount = (this._evictedAssetCount || 0) + 1;
      const pooledKeys = asset.threeTemplate?.pooledTextureKeys;
      const tplScene = asset.threeTemplate?.scene;
      if (tplScene && typeof tplScene.traverse === "function") {
        tplScene.traverse((obj) => {
          if (obj.isSkinnedMesh && obj.skeleton) {
            obj.skeleton.dispose?.();
          }
          if (!obj.isMesh) return;
          obj.geometry?.dispose?.();
          const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
          for (const mat of mats) {
            if (!mat) continue;
            for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.aoMap, mat.emissiveMap]) {
              if (
                tex &&
                !tex.userData?.ibPooledKey &&
                !disposedUnpooledTexSet.has(tex) &&
                tex !== _sharedWovenLinenNormalTex &&
                tex !== _sharedShieldFractureTex
              ) {
                disposedUnpooledTexSet.add(tex);
                _closeAndDisposeTexture(tex);
              }
            }
            mat.dispose?.();
          }
        });
      }
      if (pooledKeys && this.texturePool) {
        for (const key of pooledKeys) {
          this.texturePool.release(key);
        }
        pooledKeys.clear();
      }
      if (asset.threeTemplate) {
        asset.threeTemplate.scene = null;
        asset.threeTemplate.animations = [];
      }
      asset.parsed = null;
    }
    return evicted;
  }

  removeInstance(inst) {
    this.instances.delete(inst);
    if (this.dizzyTargetInstance === inst) this.dizzyTargetInstance = null;
    if (this._activePropOpenAnims) this._activePropOpenAnims.delete(inst);
    if (this._bossEnrageAuras) {
      this._bossEnrageAuras.delete(inst);
      for (const [k, entry] of this._bossEnrageAuras.entries()) {
        if (entry.actorInst === inst) this._bossEnrageAuras.delete(k);
      }
    }
    this._disposeInstanceResources(inst);
  }

  clearScene() {
    if (this.useThreePipeline) {
      for (const inst of [...this.instances]) {
        this._disposeInstanceResources(inst);
      }
      for (const rm of this._ribbonMeshes.values()) {
        this.vfxGroup.remove(rm);
        rm.geometry.dispose();
        rm.material.dispose();
        this._disposedCount = (this._disposedCount || 0) + 2;
      }
      this._ribbonMeshes.clear();
    }
    this.instances.clear();
    this.vfx.trails.clear();
    this.vfx.particles.length = 0;
    this.vfx.shockwaves.length = 0;
    if (this.vfx.rainRipples) this.vfx.rainRipples.length = 0;
    if (this._rainRipplePool) {
      for (const rpm of this._rainRipplePool) rpm.visible = false;
    }
    if (this.vfx.spellConstructs) this.vfx.spellConstructs.length = 0;
    this.vfx.setDizzyStars(null, false);
    this._shieldDamageState.clear();
    if (this._bossEnrageAuras) this._bossEnrageAuras.clear();
    if (this._activePropOpenAnims) this._activePropOpenAnims.clear();
    this.dizzyTargetInstance = null;
    this.hologramMode = null;
  }

  animatePropOpen(propInstanceId, propType = "wooden") {
    if (!this._activePropOpenAnims) this._activePropOpenAnims = new Map();

    let targetInst = null;
    let fallbackPos = null;
    let resolvedId = null;

    if (propInstanceId && typeof propInstanceId === "object") {
      if (propInstanceId.instance && typeof propInstanceId.instance === "object") {
        targetInst = propInstanceId.instance;
        fallbackPos = propInstanceId.position || null;
        resolvedId = propInstanceId.id || propInstanceId.propId || null;
      } else if (propInstanceId.position && propInstanceId.parsed) {
        targetInst = propInstanceId;
        resolvedId = propInstanceId.propId || propInstanceId.id || null;
      } else if (Array.isArray(propInstanceId.position)) {
        fallbackPos = propInstanceId.position;
        resolvedId = propInstanceId.id || null;
      }
    } else if (propInstanceId != null) {
      resolvedId = String(propInstanceId);
      const idLower = resolvedId.toLowerCase();
      for (const inst of this.instances) {
        if (!inst || inst.parsed?.skins?.length > 0) continue;
        const instId = String(inst.propId || inst.id || inst.name || "").toLowerCase();
        if (instId && instId === idLower) {
          targetInst = inst;
          break;
        }
      }
      if (!targetInst) {
        for (const inst of this.instances) {
          if (!inst || inst.parsed?.skins?.length > 0) continue;
          const urlHint = String(inst._assetRef?.url || "").toLowerCase();
          if (urlHint.includes("prop_chest")) {
            targetInst = inst;
            break;
          }
        }
      }
    }

    const urlStr = String(targetInst?._assetRef?.url || "").toLowerCase();
    const rawType = String(propType || "").toLowerCase();
    const isOrnate = rawType.includes("ornate") || urlStr.includes("ornate");
    const normType = isOrnate ? "ornate" : "wooden";

    const worldPos = targetInst?.position
      ? [targetInst.position[0], targetInst.position[1], targetInst.position[2]]
      : Array.isArray(fallbackPos)
        ? [fallbackPos[0] ?? 0, fallbackPos[1] ?? 0, fallbackPos[2] ?? -2.0]
        : [0, 0.05, -2.2];

    const durationSec = 0.58;
    const state = {
      open: true,
      propId: resolvedId || targetInst?.propId || `chest_${normType}`,
      propType: normType,
      isOrnate,
      elapsed: 0.0,
      duration: durationSec,
      progress: 0.0,
      lidTiltRad: 0.0,
      liftY: 0.0,
      basePosition: targetInst?.position ? [...targetInst.position] : [...worldPos],
      baseRotation: targetInst?.rotation ? [...targetInst.rotation] : [0, 0, 0, 1],
      baseScale: targetInst?.scale ? [...targetInst.scale] : [1, 1, 1],
    };

    if (targetInst) {
      targetInst.propOpenState = state;
      this._activePropOpenAnims.set(targetInst, state);
    }

    const particlesBefore = this.vfx ? this.vfx.particles.length : 0;
    const burstOrigin = [worldPos[0], worldPos[1] + 0.22, worldPos[2]];
    this.vfx?.spawnLootFountain?.(burstOrigin, isOrnate ? "chest_ornate" : "chest_wooden", {
      groundY: worldPos[1],
    });
    if (isOrnate) {
      if (this.vfx?.spellConstructs) {
        if (this.vfx.spellConstructs.length >= 10) this.vfx.spellConstructs.shift();
        this.vfx.spellConstructs.push({
          kind: "solar_pillar",
          spellId: "chest_ornate_reliquary",
          pos: [worldPos[0], worldPos[1], worldPos[2]],
          r: 1.65,
          g: 2.95,
          b: 3.55,
          age: 0,
          maxLife: 0.54,
        });
      }
      this.vfx?.spawnGroundShockwave?.([worldPos[0], worldPos[1], worldPos[2]], {
        radius: 1.38,
        color: "#00E5FF",
        count: 16,
        groundY: worldPos[1],
        duration: 0.44,
      });
      this.triggerContactFlash([worldPos[0], worldPos[1] + 0.42, worldPos[2]], 1.8, 3.6, 4.4);
    } else {
      this.triggerContactFlash([worldPos[0], worldPos[1] + 0.38, worldPos[2]], 4.0, 2.9, 1.15);
    }
    const lootParticlesSpawned = this.vfx ? Math.max(0, this.vfx.particles.length - particlesBefore) : 0;

    return {
      animated: true,
      propId: state.propId,
      propType: normType,
      isOrnate,
      worldPos,
      durationSec,
      lootParticlesSpawned,
      instanceMatched: Boolean(targetInst),
    };
  }

  _stepActivePropOpenAnimations(dt) {
    if (!this._activePropOpenAnims || this._activePropOpenAnims.size === 0 || !(dt > 0)) return;
    for (const [inst, st] of this._activePropOpenAnims.entries()) {
      if (!inst || !this.instances.has(inst)) {
        this._activePropOpenAnims.delete(inst);
        continue;
      }
      st.elapsed = Math.min(st.duration, st.elapsed + dt);
      const u = clamp(st.elapsed / st.duration, 0.0, 1.0);
      st.progress = u;
      const easeOut = 1.0 - Math.pow(1.0 - u, 3);
      const popBounce = Math.sin(u * Math.PI) * (1.0 - u * 0.45);
      st.liftY = 0.095 * popBounce + 0.025 * easeOut;
      st.lidTiltRad = -(0.24 * easeOut + 0.14 * popBounce);

      const halfTilt = st.lidTiltRad * 0.5;
      const sx = Math.sin(halfTilt);
      const cx = Math.cos(halfTilt);
      const [bx, by, bz, bw] = st.baseRotation;
      inst.rotation[0] = bw * sx + bx * cx;
      inst.rotation[1] = by * cx + bz * sx;
      inst.rotation[2] = bz * cx - by * sx;
      inst.rotation[3] = bw * cx - bx * sx;
      inst.position[0] = st.basePosition[0];
      inst.position[1] = st.basePosition[1] + st.liftY;
      inst.position[2] = st.basePosition[2];
      const swell = 1.0 + 0.065 * popBounce;
      inst.scale[0] = st.baseScale[0] * swell;
      inst.scale[1] = st.baseScale[1] * (1.0 + 0.09 * popBounce);
      inst.scale[2] = st.baseScale[2] * swell;
      Mat4.fromTRS(inst.modelMatrix, inst.position, inst.rotation, inst.scale);

      if (inst._threeRoot && typeof inst._threeRoot.traverse === "function") {
        inst._threeRoot.traverse((child) => {
          const nm = String(child?.name || "").toLowerCase();
          if (nm.includes("lid") || nm.includes("cover") || nm.includes("top")) {
            child.rotation.x = -0.92 * easeOut;
          }
        });
      }

      if (u >= 1.0) {
        this._activePropOpenAnims.delete(inst);
      }
    }
  }

  _resolveActorForShieldDamage(actorId) {
    if (actorId && typeof actorId === "object") {
      return actorId;
    }
    const key = String(actorId || "siris").toLowerCase();
    const skinned = [];
    for (const inst of this.instances) {
      if (!inst?.parsed?.skins?.length) continue;
      if (String(inst.actorId || inst.role || "").toLowerCase() === key) return inst;
      skinned.push(inst);
    }
    if (skinned.length === 0) return null;
    const wantPlayer = key === "siris" || key === "player" || key === "knight" || key === "hero";
    for (const inst of skinned) {
      const u = String(inst._assetRef?.url || "").toLowerCase();
      if (wantPlayer && u.includes("siris")) return inst;
      if (!wantPlayer && u.includes("titan")) return inst;
    }
    skinned.sort((a, b) => (b.position?.[2] ?? 0) - (a.position?.[2] ?? 0));
    return wantPlayer ? skinned[0] : skinned[skinned.length - 1];
  }

  _applyShieldMaterialDamage(actorInst, ratio, pulseTimeSec = 0) {
    const shdEntry = actorInst?.attachments?.get?.("shield") || null;
    const shieldInst = shdEntry?.instance || null;
    const shieldRoot = actorInst?._slotThreeRoots?.get?.("shield") || shieldInst?._threeRoot || null;

    let isEnergy = false;
    const urlHint = String(shieldInst?._assetRef?.url || "").toLowerCase();
    if (
      urlHint.includes("shd_28") ||
      urlHint.includes("shd_29") ||
      urlHint.includes("aegis") ||
      urlHint.includes("scifi") ||
      urlHint.includes("infinity")
    ) {
      isEnergy = true;
    }
    for (const pm of shieldInst?.parsed?.materials || []) {
      const mn = String(pm?.name || "").toLowerCase();
      if (mn.includes("aegis") || mn.includes("scifi") || mn.includes("infinity") || mn.includes("holo")) {
        isEnergy = true;
      }
    }

    const isFractured = ratio < 0.50 && ratio > 0.0;
    const isCritical = ratio < 0.25 && ratio > 0.0;
    const isShattered = ratio <= 0.0;
    const scuffDelta = ratio < 0.50 ? clamp((0.50 - ratio) * 0.72, 0.0, 0.36) : 0.0;
    const pulseWave = isCritical
      ? 0.68 + 0.32 * Math.sin(pulseTimeSec * 9.6)
      : isFractured
        ? 0.62 + 0.38 * Math.sin(pulseTimeSec * 4.4)
        : 0.0;

    if (shieldInst) {
      shieldInst.shieldDamageState = {
        ratio,
        isEnergy,
        fractured: ratio < 0.50,
        critical: isCritical,
        shattered: isShattered,
        roughnessDelta: scuffDelta,
        emissivePulse: pulseWave,
      };
    }

    if (shieldRoot && typeof shieldRoot.traverse === "function") {
      if (ratio < 0.50 && !_sharedShieldFractureTex) {
        _sharedShieldFractureTex = buildShieldFractureEmissiveTexture(128);
      }
      shieldRoot.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const clonedMats = mats.map((m) => {
          if (!m.userData?.ibShieldMatCloned && typeof m.clone === "function") {
            const c = m.clone();
            c.userData = {
              ...m.userData,
              ibSharedTemplate: false,
              _ibDisposed: false,
              ibShieldMatCloned: true,
              ibBaseRoughness: m.roughness ?? 0.38,
              ibBaseEmissive: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0),
              ibBaseEmissiveIntensity: m.emissiveIntensity ?? 1.0,
              ibBaseEmissiveMap: m.emissiveMap || null,
            };
            this._clonedMaterials?.add(c);
            return c;
          }
          if (m.userData && m.userData.ibBaseRoughness === undefined) {
            m.userData.ibBaseRoughness = m.roughness ?? 0.38;
            m.userData.ibBaseEmissive = m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0);
            m.userData.ibBaseEmissiveIntensity = m.emissiveIntensity ?? 1.0;
            m.userData.ibBaseEmissiveMap = m.emissiveMap || null;
          }
          return m;
        });
        obj.material = Array.isArray(obj.material) ? clonedMats : clonedMats[0];

        for (const mat of clonedMats) {
          const mn = String(mat.name || "").toLowerCase();
          if (mn.includes("aegis") || mn.includes("scifi") || mn.includes("infinity")) {
            isEnergy = true;
          }
          const baseRough = mat.userData?.ibBaseRoughness ?? 0.38;
          const baseEm = mat.userData?.ibBaseEmissive || new THREE.Color(0, 0, 0);
          const baseEmInt = mat.userData?.ibBaseEmissiveIntensity ?? 1.0;
          const baseEmMap = mat.userData?.ibBaseEmissiveMap || null;

          if (ratio >= 0.50) {
            mat.roughness = baseRough;
            if (mat.emissive) mat.emissive.copy(baseEm);
            mat.emissiveIntensity = baseEmInt;
            if (mat.emissiveMap !== baseEmMap) {
              mat.emissiveMap = baseEmMap;
              mat.needsUpdate = true;
            }
          } else {
            mat.roughness = clamp(baseRough + scuffDelta, 0.08, 0.96);
            if (!baseEmMap && _sharedShieldFractureTex && mat.emissiveMap !== _sharedShieldFractureTex) {
              mat.emissiveMap = _sharedShieldFractureTex;
              mat.needsUpdate = true;
            }
            if (isCritical || isShattered) {
              const sev = clamp((0.25 - ratio) / 0.25, 0.25, 1.0);
              if (mat.emissive) {
                mat.emissive.setRGB(
                  1.15 + 0.45 * sev,
                  0.28 * (1.0 - 0.45 * sev),
                  isEnergy ? 0.24 : 0.06
                );
              }
              mat.emissiveIntensity = Math.max(baseEmInt, (0.95 + 0.85 * sev) * Math.max(0.55, pulseWave));
            } else {
              const dmg = clamp((0.50 - ratio) / 0.25, 0.15, 1.0);
              if (mat.emissive) {
                if (isEnergy) {
                  mat.emissive.setRGB(0.28 + 0.35 * dmg, 0.88, 1.15);
                } else {
                  mat.emissive.setRGB(0.95, 0.48, 0.12);
                }
              }
              mat.emissiveIntensity = Math.max(baseEmInt * 0.85, (0.55 + 0.55 * dmg) * Math.max(0.50, pulseWave));
            }
          }
        }
      });
    }

    if (shieldInst?.shieldDamageState) {
      shieldInst.shieldDamageState.isEnergy = isEnergy;
    }
    return { shieldInst, shieldRoot, isEnergy };
  }

  setShieldDamageRatio(actorId = "siris", hpRatio = 1.0) {
    const ratio = clamp(Number.isFinite(hpRatio) ? hpRatio : 1.0, 0.0, 1.0);
    const stateKey = typeof actorId === "object" && actorId !== null ? actorId : String(actorId || "siris").toLowerCase();
    const prevEntry = this._shieldDamageState.get(stateKey);
    const prevRatio = prevEntry ? prevEntry.ratio : 1.0;

    const actorInst = this._resolveActorForShieldDamage(actorId);
    let isEnergy = false;
    if (actorInst) {
      const applied = this._applyShieldMaterialDamage(actorInst, ratio, this.elapsedTime);
      isEnergy = applied.isEnergy;
    }

    if (prevRatio > 0.0 && ratio <= 0.0) {
      let worldPos = [0, 1.15, 0.85];
      if (actorInst) {
        if (typeof actorInst.getSocketWorldPosition === "function") {
          actorInst.getSocketWorldPosition("shield", [0, 0, 0], this._scratchShieldPos);
          worldPos = [this._scratchShieldPos[0], this._scratchShieldPos[1], this._scratchShieldPos[2]];
        } else if (actorInst.position) {
          worldPos = [actorInst.position[0] - 0.24, actorInst.position[1] + 1.15, actorInst.position[2] - 0.20];
        }
      }
      this.vfx?.spawnShieldShatterBurst?.(worldPos, isEnergy);
      this.triggerContactFlash(worldPos, isEnergy ? 0.8 : 4.2, isEnergy ? 3.4 : 2.2, isEnergy ? 4.4 : 0.8);
    }

    this._shieldDamageState.set(stateKey, {
      actorId,
      ratio,
      prevRatio: ratio,
      isEnergy,
    });
    return ratio;
  }

  _updateShieldBattleDamageVisuals() {
    if (this._shieldDamageState.size === 0) return;
    for (const entry of this._shieldDamageState.values()) {
      if (entry.ratio > 0.0 && entry.ratio < 0.50) {
        const actorInst = this._resolveActorForShieldDamage(entry.actorId);
        if (actorInst) {
          this._applyShieldMaterialDamage(actorInst, entry.ratio, this.elapsedTime);
        }
      }
    }
  }

  _applyActorEnrageMaterialPulse(actorInst, intensity, pal, pulseTimeSec = 0) {
    if (!actorInst) return;
    const active = intensity > 0.001;
    const pulseWave = active ? (0.62 + 0.38 * Math.sin(pulseTimeSec * 7.8)) : 0.0;
    const effInt = active ? clamp(intensity, 0.0, 1.5) * pulseWave : 0.0;

    actorInst.enrageAuraState = {
      active,
      intensity: active ? clamp(intensity, 0.0, 1.5) : 0.0,
      palette: pal.id,
      pulseWave,
    };

    if (actorInst.statusTint) {
      if (active) {
        actorInst.statusTint[0] = 1.0 + pal.rimEmissiveRGB[0] * 0.42 * effInt;
        actorInst.statusTint[1] = 1.0 + pal.rimEmissiveRGB[1] * 0.42 * effInt;
        actorInst.statusTint[2] = 1.0 + pal.rimEmissiveRGB[2] * 0.42 * effInt;
        actorInst.statusTint[3] = 1.0;
      } else {
        actorInst.statusTint[0] = 1.0;
        actorInst.statusTint[1] = 1.0;
        actorInst.statusTint[2] = 1.0;
        actorInst.statusTint[3] = 1.0;
      }
    }

    const bodyRoot = actorInst._threeRoot;
    if (!bodyRoot || typeof bodyRoot.traverse !== "function") return;
    const shieldSubRoot = actorInst._slotThreeRoots?.get?.("shield") || null;

    const isInsideShield = (node) => {
      let cur = node;
      while (cur) {
        if (cur === shieldSubRoot) return true;
        cur = cur.parent;
      }
      return false;
    };

    bodyRoot.traverse((obj) => {
      if (!obj.isMesh || !obj.material || obj.userData?.ibBackScabbardPart || (shieldSubRoot && isInsideShield(obj))) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      if (!active && mats.every((m) => !m?.userData?.ibEnrageMatCloned)) return;

      const nextMats = mats.map((m) => {
        if (active && !m.userData?.ibEnrageMatCloned && !m.userData?.ibShieldMatCloned && typeof m.clone === "function") {
          const c = m.clone();
          c.userData = {
            ...m.userData,
            ibSharedTemplate: false,
            _ibDisposed: false,
            ibEnrageMatCloned: true,
            ibBaseEmissive: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0),
            ibBaseEmissiveIntensity: m.emissiveIntensity ?? 1.0,
          };
          this._clonedMaterials?.add(c);
          return c;
        }
        if (m.userData && m.userData.ibBaseEmissive === undefined) {
          m.userData.ibBaseEmissive = m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0);
          m.userData.ibBaseEmissiveIntensity = m.emissiveIntensity ?? 1.0;
        }
        return m;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];

      for (const mat of nextMats) {
        const baseEm = mat.userData?.ibBaseEmissive || new THREE.Color(0, 0, 0);
        const baseEmInt = mat.userData?.ibBaseEmissiveIntensity ?? 1.0;
        if (!active) {
          if (mat.emissive) mat.emissive.copy(baseEm);
          mat.emissiveIntensity = baseEmInt;
        } else {
          if (mat.emissive) {
            mat.emissive.setRGB(
              baseEm.r + pal.rimEmissiveRGB[0] * 0.45 * effInt,
              baseEm.g + pal.rimEmissiveRGB[1] * 0.45 * effInt,
              baseEm.b + pal.rimEmissiveRGB[2] * 0.45 * effInt
            );
          }
          mat.emissiveIntensity = Math.max(baseEmInt, 0.72 + 0.55 * effInt);
        }
      }
    });
  }

  setBossEnrageAura(actorId = "titan", intensity = 0.0, paletteType = "RAGE_CRIMSON") {
    if (!this._bossEnrageAuras) this._bossEnrageAuras = new Map();
    const clampedInt = clamp(Number.isFinite(intensity) ? intensity : 0.0, 0.0, 1.5);
    const pal = resolveBossEnrageAuraPalette(paletteType);
    const stateKey = typeof actorId === "object" && actorId !== null ? actorId : String(actorId || "titan").toLowerCase();
    const prevEntry = this._bossEnrageAuras.get(stateKey) || null;
    const actorInst = this._resolveActorForShieldDamage(actorId) || prevEntry?.actorInst || null;

    if (clampedInt <= 0.001) {
      if (actorInst) {
        this._applyActorEnrageMaterialPulse(actorInst, 0.0, pal, this.elapsedTime);
      }
      if (this.vfx?.particles) {
        for (let i = this.vfx.particles.length - 1; i >= 0; i--) {
          if (this.vfx.particles[i].isEnrageAura) {
            this.vfx.particles.splice(i, 1);
          }
        }
      }
      this._bossEnrageAuras.delete(stateKey);
      return { active: false, intensity: 0.0, palette: pal.id, actorMatched: Boolean(actorInst) };
    }

    if (actorInst) {
      this._applyActorEnrageMaterialPulse(actorInst, clampedInt, pal, this.elapsedTime);
      const worldPos = actorInst.position || [0, 0, -1.2];
      const uHint = String(actorInst._assetRef?.url || "");
      const isGiant = /titan_(18|19|23|24|25|26|28)/.test(uHint);
      const actorScale = (isGiant ? 1.38 : 1.0) * (actorInst.scale?.[0] || 1.0);
      this.vfx?.updateBossEnrageAura?.(1 / 60, worldPos, clampedInt, pal.id, actorScale);
    } else {
      this.vfx?.updateBossEnrageAura?.(1 / 60, [0, 0, -1.2], clampedInt, pal.id, 1.0);
    }

    this._bossEnrageAuras.set(stateKey, {
      actorId,
      actorInst,
      intensity: clampedInt,
      palette: pal.id,
    });
    return { active: true, intensity: clampedInt, palette: pal.id, actorMatched: Boolean(actorInst) };
  }

  _updateBossEnrageAuraVisuals(dt) {
    if (!this._bossEnrageAuras || this._bossEnrageAuras.size === 0) return;
    for (const [key, entry] of this._bossEnrageAuras.entries()) {
      if (entry.intensity <= 0.001) {
        this._bossEnrageAuras.delete(key);
        continue;
      }
      const actorInst = this._resolveActorForShieldDamage(entry.actorId) || entry.actorInst || null;
      entry.actorInst = actorInst;
      const pal = resolveBossEnrageAuraPalette(entry.palette);
      if (actorInst) {
        if (!actorInst.visible || !this.instances.has(actorInst)) continue;
        this._applyActorEnrageMaterialPulse(actorInst, entry.intensity, pal, this.elapsedTime);
        if (dt > 0) {
          const uHint = String(actorInst._assetRef?.url || "");
          const isGiant = /titan_(18|19|23|24|25|26|28)/.test(uHint);
          const actorScale = (isGiant ? 1.38 : 1.0) * (actorInst.scale?.[0] || 1.0);
          this.vfx?.updateBossEnrageAura?.(dt, actorInst.position || [0, 0, -1.2], entry.intensity, pal.id, actorScale);
        }
      } else if (dt > 0) {
        this.vfx?.updateBossEnrageAura?.(dt, [0, 0, -1.2], entry.intensity, pal.id, 1.0);
      }
    }
  }

  triggerContactFlash(worldPos, r = 4.5, g = 3.2, b = 1.4) {
    const ms = typeof this.getReducedMotionScale === "function" ? this.getReducedMotionScale() : (this._reducedMotionScale ?? 1.0);
    Vec3.copy(this.flashPos, worldPos);
    if (ms <= 1e-4) {
      Vec3.set(this.flashColor, 0, 0, 0);
      return;
    }
    Vec3.set(this.flashColor, r * ms, g * ms, b * ms);
  }

  _bindCameraReducedMotionHooks() {
    if (!this.camera || this.camera._ibReducedMotionBound) return;
    this.camera._ibReducedMotionBound = true;
    const cam = this.camera;
    const origTriggerImpactPunch = cam.triggerImpactPunch.bind(cam);
    const origAddTrauma = cam.addTrauma.bind(cam);
    let inImpactPunch = false;

    cam.addTrauma = (amount) => {
      if (inImpactPunch) {
        origAddTrauma(amount);
        return;
      }
      const ms = this.getReducedMotionScale();
      if (ms <= 1e-4) {
        cam.trauma = 0;
        return;
      }
      origAddTrauma(amount * ms);
    };

    cam.triggerImpactPunch = (opts = {}) => {
      const ms = this.getReducedMotionScale();
      if (ms <= 1e-4) {
        if (opts?.slashVector) {
          cam.slashVector[0] = opts.slashVector[0] ?? 0;
          cam.slashVector[1] = opts.slashVector[1] ?? 0;
        }
        if (opts?.finisherTier) cam.finisherTier = opts.finisherTier;
        cam.trauma = 0;
        return;
      }
      const prevFovVel = cam.fovSpring.velocity;
      const prevRollVel = cam.rollSpring.velocity;
      const prevLookVelX = cam.lookSpring.x.velocity;
      const prevLookVelY = cam.lookSpring.y.velocity;
      const prevLookVelZ = cam.lookSpring.z.velocity;
      const prevTrauma = cam.trauma;
      inImpactPunch = true;
      try {
        origTriggerImpactPunch(opts);
      } finally {
        inImpactPunch = false;
      }
      if (ms < 0.9999) {
        cam.fovSpring.velocity = prevFovVel + (cam.fovSpring.velocity - prevFovVel) * ms;
        cam.rollSpring.velocity = prevRollVel + (cam.rollSpring.velocity - prevRollVel) * ms;
        cam.lookSpring.x.velocity = prevLookVelX + (cam.lookSpring.x.velocity - prevLookVelX) * ms;
        cam.lookSpring.y.velocity = prevLookVelY + (cam.lookSpring.y.velocity - prevLookVelY) * ms;
        cam.lookSpring.z.velocity = prevLookVelZ + (cam.lookSpring.z.velocity - prevLookVelZ) * ms;
        cam.trauma = clamp(prevTrauma + (cam.trauma - prevTrauma) * ms, 0, 1);
      }
    };
  }

  setReducedMotionScale(scale = null) {
    const prevScale = this.getReducedMotionScale();
    if (scale === null || scale === undefined || scale === "auto") {
      this._reducedMotionExplicit = false;
      this._reducedMotionScale = resolveSystemReducedMotionScale();
    } else {
      const num = Number(scale);
      if (Number.isFinite(num)) {
        this._reducedMotionExplicit = true;
        this._reducedMotionScale = clamp(num, 0.0, 1.0);
      } else {
        this._reducedMotionExplicit = false;
        this._reducedMotionScale = resolveSystemReducedMotionScale();
      }
    }
    const nextScale = this._reducedMotionScale;
    if (nextScale <= 1e-4) {
      if (this.camera) this.camera.trauma = 0;
      this._lightningAge = -1.0;
      this.stormLightningPulse = 0.0;
      Vec3.set(this.flashColor, 0, 0, 0);
    } else if (prevScale > 1e-4 && nextScale < prevScale) {
      const ratio = nextScale / prevScale;
      if (this.camera) this.camera.trauma *= ratio;
      this.stormLightningPulse = (this.stormLightningPulse || 0.0) * ratio;
      Vec3.scale(this.flashColor, this.flashColor, ratio);
    }
    return nextScale;
  }

  getReducedMotionScale() {
    if (!this._reducedMotionExplicit) {
      this._reducedMotionScale = resolveSystemReducedMotionScale();
    }
    return this._reducedMotionScale;
  }

  _ensureBackScabbardBracket(actorEntry = "player") {
    let inst = null;
    if (actorEntry && typeof actorEntry === "object") {
      if (actorEntry.parsed) inst = actorEntry;
      else if (actorEntry.instance?.parsed) inst = actorEntry.instance;
    }
    if (!inst) {
      inst = this._resolveActorForShieldDamage(actorEntry || "player");
    }
    if (!inst || !(inst.parsed?.skins?.length > 0)) return null;

    const chestNodeIdx =
      inst.nodeNameMap?.get?.("ChestMount") ??
      inst.nodeNameMap?.get?.("Chest") ??
      inst.nodeNameMap?.get?.("spine_03") ??
      inst.nodeNameMap?.get?.("spine_02") ??
      inst.resolveBoneNode("ChestMount", BONE_INDEX.CHEST);
    const chestBoneName = inst.parsed.nodes[chestNodeIdx]?.name || "ChestMount";
    inst._hasBackScabbard = true;

    if (!this.useThreePipeline) {
      const tpl = getSharedBackScabbardTemplates();
      inst._backScabbardMeta = {
        mounted: true,
        mountBoneName: chestBoneName,
        chestNodeIndex: chestNodeIdx,
        triangleCount: tpl.totalTriangles,
        localOffset: [...BACK_SCABBARD_STOW_OFFSET],
        stowAngleRad: BACK_SCABBARD_STOW_ANGLE_RAD,
      };
      return inst._backScabbardMeta;
    }

    const rootObj = this._ensureThreeObjectForInstance(inst);
    if (!rootObj) return null;

    const chestBoneObj =
      resolveThreeMountObject(inst._threeBoneByName, "chest", chestBoneName) ||
      inst._threeBoneByName?.get?.("ChestMount") ||
      inst._threeBoneByName?.get?.("Chest") ||
      inst._threeBoneByName?.get?.("spine_03") ||
      rootObj;

    const tpl = getSharedBackScabbardTemplates();
    if (!inst._backScabbardGroup || inst._backScabbardGroup._ibDisposed) {
      const group = new THREE.Group();
      group.name = "BackScabbardBracket";
      group.userData = { ibBackScabbardRoot: true };
      group.position.set(
        BACK_SCABBARD_STOW_OFFSET[0],
        BACK_SCABBARD_STOW_OFFSET[1],
        BACK_SCABBARD_STOW_OFFSET[2]
      );
      group.rotation.set(0, 0, BACK_SCABBARD_STOW_ANGLE_RAD);

      const sleeveMesh = new THREE.Mesh(tpl.sleeveGeom, tpl.leatherMat);
      sleeveMesh.name = "ScabbardLeatherSleeve";
      sleeveMesh.position.set(0, 0.235, 0);
      sleeveMesh.castShadow = true;
      sleeveMesh.receiveShadow = true;
      sleeveMesh.userData = { ibBackScabbardPart: true };
      group.add(sleeveMesh);

      const throatMesh = new THREE.Mesh(tpl.throatGeom, tpl.bronzeMat);
      throatMesh.name = "ScabbardBronzeThroatCollar";
      throatMesh.position.set(0, 0.095, 0);
      throatMesh.castShadow = true;
      throatMesh.receiveShadow = true;
      throatMesh.userData = { ibBackScabbardPart: true };
      group.add(throatMesh);

      const baldricMesh = new THREE.Mesh(tpl.baldricGeom, tpl.leatherMat);
      baldricMesh.name = "ScabbardCrossBaldricRing";
      baldricMesh.position.set(0.06, -0.06, 0.145);
      baldricMesh.rotation.set(1.18, 0.42, 0.35);
      baldricMesh.castShadow = true;
      baldricMesh.receiveShadow = true;
      baldricMesh.userData = { ibBackScabbardPart: true };
      group.add(baldricMesh);

      inst._backScabbardGroup = group;
    }

    if (inst._backScabbardGroup.parent !== chestBoneObj) {
      chestBoneObj.add(inst._backScabbardGroup);
    }
    inst._backScabbardGroup.visible = Boolean(inst.visible);
    inst._backScabbardMeta = {
      mounted: true,
      mountBoneName: chestBoneObj.name || chestBoneName,
      chestNodeIndex: chestNodeIdx,
      triangleCount: tpl.totalTriangles,
      localOffset: [...BACK_SCABBARD_STOW_OFFSET],
      stowAngleRad: BACK_SCABBARD_STOW_ANGLE_RAD,
    };
    return inst._backScabbardGroup;
  }

  getBackScabbardTelemetry(actorId = "player") {
    const inst = this._resolveActorForShieldDamage(actorId);
    if (!inst || !this.instances.has(inst)) {
      return {
        actorMatched: false,
        mounted: false,
        visible: false,
        mountBoneName: null,
        triangleCount: 0,
        localOffset: [...BACK_SCABBARD_STOW_OFFSET],
        stowAngleRad: BACK_SCABBARD_STOW_ANGLE_RAD,
        weaponState: "NONE",
        isWeaponStowedOnBack: false,
        isEmptyScabbardOnBack: false,
        attachedWeaponCount: 0,
        attachedWeaponMeshCount: 0,
        duplicateWeaponMeshes: 0,
        throatWorldPos: null,
        bladeAlignmentDot: null,
        throatToBladePassThroughDistMeters: null,
      };
    }

    const urlLower = String(inst._assetRef?.url || "").toLowerCase();
    const roleLower = String(inst.actorId || inst.role || "").toLowerCase();
    const isKnight =
      Boolean(inst._hasBackScabbard) ||
      roleLower === "player" ||
      roleLower === "siris" ||
      roleLower === "knight" ||
      roleLower === "hero" ||
      urlLower.includes("siris_arm_");
    if (isKnight && !inst._backScabbardGroup && !inst._backScabbardMeta) {
      this._ensureBackScabbardBracket(inst);
    }

    inst.updateMatrices?.();
    inst._threeRoot?.updateMatrixWorld?.(true);

    const meta = inst._backScabbardMeta || null;
    const scabbardGroup = inst._backScabbardGroup || null;
    const mounted = Boolean(meta?.mounted && (!this.useThreePipeline || (scabbardGroup && scabbardGroup.parent && !scabbardGroup._ibDisposed)));
    const visible = Boolean(mounted && inst.visible && (!scabbardGroup || scabbardGroup.visible));

    const wpnAtt = inst.attachments?.get?.("weapon") || null;
    const chestNodeIdx = meta?.chestNodeIndex ?? inst.resolveBoneNode("ChestMount", BONE_INDEX.CHEST);
    const wpnBoneName = wpnAtt ? (inst.parsed.nodes[wpnAtt.boneNodeIndex]?.name || "") : "";
    const isMountedOnChest =
      Boolean(wpnAtt?.instance) &&
      (wpnAtt.boneNodeIndex === chestNodeIdx || /chest|spine/i.test(wpnBoneName));
    const isTransferring = Boolean(
      wpnAtt?.transfer && wpnAtt.transfer.duration > 0 && wpnAtt.transfer.elapsed < wpnAtt.transfer.duration
    );
    const weaponState = !wpnAtt?.instance
      ? "UNARMED"
      : isTransferring
        ? "TRANSFERRING"
        : isMountedOnChest
          ? "STOWED_IN_SCABBARD"
          : "DRAWN_IN_HAND";
    const isWeaponStowedOnBack = weaponState === "STOWED_IN_SCABBARD";
    const isEmptyScabbardOnBack = Boolean(visible && !isMountedOnChest);

    let attachedWeaponCount = wpnAtt?.instance ? 1 : 0;
    let expectedWpnMeshes = 0;
    let totalWpnMeshesInActorTree = 0;
    const wpnRoot = wpnAtt?.instance?._threeRoot || null;
    if (this.useThreePipeline && inst._threeRoot) {
      const wpnMeshSet = new Set();
      if (wpnRoot && typeof wpnRoot.traverse === "function") {
        wpnRoot.traverse((o) => {
          if (o.isMesh) {
            expectedWpnMeshes++;
            wpnMeshSet.add(o);
          }
        });
      }
      let wpnRootOccurrences = 0;
      inst._threeRoot.traverse((o) => {
        if (wpnRoot && o === wpnRoot) wpnRootOccurrences++;
        if (o.isMesh && wpnMeshSet.has(o)) totalWpnMeshesInActorTree++;
      });
      if (wpnRoot) attachedWeaponCount = wpnRootOccurrences;
    } else if (wpnAtt?.instance) {
      expectedWpnMeshes = (wpnAtt.instance.parsed?.nodes || []).filter((n) => n.mesh != null).length;
      totalWpnMeshesInActorTree = expectedWpnMeshes;
    }
    const duplicateWeaponMeshes = Math.max(
      0,
      totalWpnMeshesInActorTree - expectedWpnMeshes,
      attachedWeaponCount > 1 ? attachedWeaponCount - 1 : 0
    );

    let throatWorldPos = null;
    let bladeAlignmentDot = null;
    let throatToBladePassThroughDistMeters = null;
    if (this.useThreePipeline && scabbardGroup) {
      scabbardGroup.updateMatrixWorld(true);
      const throatVec = new THREE.Vector3(0, 0.095, 0).applyMatrix4(scabbardGroup.matrixWorld);
      throatWorldPos = [throatVec.x, throatVec.y, throatVec.z];
      const scabAxis = new THREE.Vector3(0, 1, 0).transformDirection(scabbardGroup.matrixWorld).normalize();
      if (wpnRoot) {
        wpnRoot.updateMatrixWorld(true);
        const wpnAxis = new THREE.Vector3(0, 1, 0).transformDirection(wpnRoot.matrixWorld).normalize();
        bladeAlignmentDot = Math.abs(scabAxis.dot(wpnAxis));
        const bladeAtThroat = new THREE.Vector3(0, 0.095, 0).applyMatrix4(wpnRoot.matrixWorld);
        throatToBladePassThroughDistMeters = throatVec.distanceTo(bladeAtThroat);
      }
    }

    return {
      actorMatched: true,
      mounted,
      visible,
      mountBoneName: meta?.mountBoneName || null,
      triangleCount: meta?.triangleCount || 0,
      localOffset: meta?.localOffset ? [...meta.localOffset] : [...BACK_SCABBARD_STOW_OFFSET],
      stowAngleRad: meta?.stowAngleRad ?? BACK_SCABBARD_STOW_ANGLE_RAD,
      weaponState,
      isWeaponStowedOnBack,
      isEmptyScabbardOnBack,
      attachedWeaponCount,
      attachedWeaponMeshCount: totalWpnMeshesInActorTree,
      duplicateWeaponMeshes,
      throatWorldPos,
      bladeAlignmentDot,
      throatToBladePassThroughDistMeters,
    };
  }

  setTitanWeaponStage(stage = "CLUB", actorId = "titan") {
    const raw = String(stage || "CLUB").trim().toUpperCase();
    const normStage =
      raw === "UNARMED"
        ? TITAN_WEAPON_STAGES.UNARMED
        : raw === "PILLAR"
          ? TITAN_WEAPON_STAGES.PILLAR
          : TITAN_WEAPON_STAGES.CLUB;
    this.titanWeaponStage = normStage;
    const actorInst = this._resolveActorForShieldDamage(actorId);
    if (actorInst) {
      const wpnAtt = actorInst.attachments?.get?.("weapon") || null;
      const wpnSubRoot = actorInst._slotThreeRoots?.get?.("weapon") || wpnAtt?.instance?._threeRoot || null;
      const showWpn = normStage !== TITAN_WEAPON_STAGES.UNARMED;
      const heftScale = normStage === TITAN_WEAPON_STAGES.PILLAR ? 1.14 : 1.0;
      if (wpnAtt?.instance) {
        wpnAtt.instance.visible = showWpn;
        if (wpnAtt.instance.scale) {
          wpnAtt.instance.scale[0] = heftScale;
          wpnAtt.instance.scale[1] = heftScale;
          wpnAtt.instance.scale[2] = heftScale;
        }
      }
      if (wpnSubRoot) {
        wpnSubRoot.visible = showWpn;
        if (typeof wpnSubRoot.scale?.setScalar === "function") {
          wpnSubRoot.scale.setScalar(heftScale);
        }
      }
    }
    return normStage;
  }

  getTitanWeaponStage() {
    return this.titanWeaponStage || TITAN_WEAPON_STAGES.CLUB;
  }

  setWeaponTrailElement(element = null) {
    const pal = resolveWeaponTrailElementPalette(element);
    this._weaponTrailElement = pal.id;
    this._weaponTrailPalette = pal;
    return pal.id;
  }

  getWeaponTrailElement() {
    return this._weaponTrailElement || "DEFAULT";
  }

  stepAdaptiveQuality(frameMs) {
    if (!this._adaptiveQualityGovernor) {
      this._adaptiveQualityGovernor = new AdaptiveQualityGovernor(this.maxDpr || 2.0);
    }
    const res = this._adaptiveQualityGovernor.step(frameMs);
    if (res.changed && this.canvas) {
      this.resizeToDisplaySize();
    }
    return this.getAdaptiveQualityTelemetry();
  }

  getAdaptiveQualityTelemetry() {
    if (!this._adaptiveQualityGovernor) {
      this._adaptiveQualityGovernor = new AdaptiveQualityGovernor(this.maxDpr || 2.0);
    }
    const devDpr = globalThis.window?.devicePixelRatio || this.maxDpr || 2.0;
    return this._adaptiveQualityGovernor.getTelemetry(devDpr);
  }

  getActorSpinePostureTelemetry(actorId = "player") {
    const inst = this._resolveActorForShieldDamage(actorId);
    if (!inst || !inst.parsed) {
      return {
        actorMatched: false,
        actorId: typeof actorId === "string" ? actorId : null,
        actorUrl: null,
        activeClip: null,
        jointsFound: 0,
        jointNames: [...CANONICAL_SPINE_CHAIN],
        yPositions: null,
        localSagittalPositions: null,
        heightScale: 1.0,
        spineSpanMeters: 0.0,
        neckAboveChestMeters: 0.0,
        headAboveNeckMeters: 0.0,
        minVertebraStepMeters: 0.0,
        isStrictlyYMonotonic: false,
        sagittalKyphosisBowMeters: Infinity,
        maxCollinearDeviationMeters: Infinity,
        sagittalLeanDeg: 0.0,
        maxAllowedKyphosisBowMeters: 0.038,
        retargetGuard: null,
        isHeroicUpright: false,
      };
    }

    const yPositions = {};
    const localSagittalPositions = {};
    let jointsFound = 0;

    if (this.useThreePipeline) {
      const rootObj = this._ensureThreeObjectForInstance(inst);
      if (rootObj) {
        rootObj.position.set(inst.position[0], inst.position[1], inst.position[2]);
        rootObj.quaternion.set(inst.rotation[0], inst.rotation[1], inst.rotation[2], inst.rotation[3]);
        rootObj.scale.set(inst.scale[0], inst.scale[1], inst.scale[2]);
        if (inst._threeMixer && inst._threeActiveAction && !inst._threeWorldSynced) {
          inst._threeMixer.update(0);
        }
        rootObj.updateMatrixWorld(true);

        const invRootQuat = rootObj.quaternion.clone().invert();
        const wp = new THREE.Vector3();
        const lp = new THREE.Vector3();

        for (const jName of CANONICAL_SPINE_CHAIN) {
          const boneObj = resolveThreeMountObject(inst._threeBoneByName, jName, jName);
          if (!boneObj) continue;
          boneObj.getWorldPosition(wp);
          lp.copy(wp).sub(rootObj.position).applyQuaternion(invRootQuat);
          yPositions[jName] = wp.y;
          localSagittalPositions[jName] = [lp.x, lp.y, lp.z];
          jointsFound++;
        }
      }
    } else {
      if (inst.activeAnim) {
        inst._sampleAnimation(inst.activeAnim, inst.animTime || 0);
      }
      inst.updateMatrices();
      Mat4.fromTRS(inst.modelMatrix, inst.position, inst.rotation, inst.scale);
      const sx = inst.scale[0] || 1.0;
      const sy = inst.scale[1] || 1.0;
      const sz = inst.scale[2] || 1.0;
      const wMat = Mat4.create();

      for (const jName of CANONICAL_SPINE_CHAIN) {
        const idx =
          inst.nodeNameMap.get(jName) ??
          inst.nodeNameMap.get(jName.replace(/\./g, ""));
        if (idx == null || !inst.nodeWorldMatrices[idx]) continue;
        const nm = inst.nodeWorldMatrices[idx];
        Mat4.multiply(wMat, inst.modelMatrix, nm);
        yPositions[jName] = wMat[13];
        localSagittalPositions[jName] = [nm[12] * sx, nm[13] * sy, nm[14] * sz];
        jointsFound++;
      }
    }

    if (jointsFound < CANONICAL_SPINE_CHAIN.length) {
      return {
        actorMatched: true,
        actorId: inst.actorId || inst.role || (typeof actorId === "string" ? actorId : "actor"),
        actorUrl: inst._assetRef?.url || null,
        activeClip: inst.activeAnim?.name || null,
        jointsFound,
        jointNames: [...CANONICAL_SPINE_CHAIN],
        yPositions,
        localSagittalPositions,
        heightScale: 1.0,
        spineSpanMeters: 0.0,
        neckAboveChestMeters: 0.0,
        headAboveNeckMeters: 0.0,
        minVertebraStepMeters: 0.0,
        isStrictlyYMonotonic: false,
        sagittalKyphosisBowMeters: Infinity,
        maxCollinearDeviationMeters: Infinity,
        sagittalLeanDeg: 0.0,
        maxAllowedKyphosisBowMeters: 0.038,
        retargetGuard: inst._retargetGuardTelemetry ? { ...inst._retargetGuardTelemetry } : null,
        isHeroicUpright: false,
      };
    }

    const steps = [
      yPositions.spine_01 - yPositions.pelvis,
      yPositions.spine_02 - yPositions.spine_01,
      yPositions.spine_03 - yPositions.spine_02,
      yPositions.neck_01 - yPositions.spine_03,
      yPositions.head - yPositions.neck_01,
    ];
    const minVertebraStepMeters = Math.min(...steps);
    const isStrictlyYMonotonic = steps.every((s) => s > 0.0);
    const neckAboveChestMeters = yPositions.neck_01 - yPositions.spine_03;
    const headAboveNeckMeters = yPositions.head - yPositions.neck_01;
    const spineSpanMeters = yPositions.head - yPositions.pelvis;

    const headLocalY = localSagittalPositions.head[1];
    const heightScale = clamp(
      headLocalY > 0.5 ? headLocalY / 1.634 : Math.max(0.25, spineSpanMeters) / 0.647,
      0.70,
      2.80
    );

    const y0 = localSagittalPositions.pelvis[1];
    const z0 = localSagittalPositions.pelvis[2];
    const y5 = localSagittalPositions.head[1];
    const z5 = localSagittalPositions.head[2];
    const dy = y5 - y0;
    const dz = z5 - z0;
    const chordLen = Math.max(1e-5, Math.hypot(dy, dz));

    let sagittalKyphosisBowMeters = 0.0;
    let maxCollinearDeviationMeters = 0.0;
    for (const midJoint of ["spine_01", "spine_02", "spine_03", "neck_01"]) {
      const yk = localSagittalPositions[midJoint][1];
      const zk = localSagittalPositions[midJoint][2];
      const signedDorsalBow = ((z0 - zk) * dy + (yk - y0) * dz) / chordLen;
      if (signedDorsalBow > sagittalKyphosisBowMeters) {
        sagittalKyphosisBowMeters = signedDorsalBow;
      }
      const absDev = Math.abs(signedDorsalBow);
      if (absDev > maxCollinearDeviationMeters) {
        maxCollinearDeviationMeters = absDev;
      }
    }

    const sagittalLeanDeg = Math.atan2(dz, Math.max(1e-5, dy)) * (180.0 / Math.PI);
    const maxAllowedKyphosisBowMeters = 0.038 * heightScale;
    const isHeroicUpright =
      jointsFound === CANONICAL_SPINE_CHAIN.length &&
      isStrictlyYMonotonic &&
      minVertebraStepMeters >= 0.015 * heightScale &&
      neckAboveChestMeters >= 0.035 * heightScale &&
      headAboveNeckMeters >= 0.035 * heightScale &&
      sagittalKyphosisBowMeters <= maxAllowedKyphosisBowMeters &&
      Math.abs(sagittalLeanDeg) <= 22.0;

    return {
      actorMatched: true,
      actorId: inst.actorId || inst.role || (typeof actorId === "string" ? actorId : "actor"),
      actorUrl: inst._assetRef?.url || null,
      activeClip: inst.activeAnim?.name || null,
      jointsFound,
      jointNames: [...CANONICAL_SPINE_CHAIN],
      yPositions,
      localSagittalPositions,
      heightScale: Number(heightScale.toFixed(4)),
      spineSpanMeters: Number(spineSpanMeters.toFixed(5)),
      neckAboveChestMeters: Number(neckAboveChestMeters.toFixed(5)),
      headAboveNeckMeters: Number(headAboveNeckMeters.toFixed(5)),
      minVertebraStepMeters: Number(minVertebraStepMeters.toFixed(5)),
      isStrictlyYMonotonic,
      sagittalKyphosisBowMeters: Number(sagittalKyphosisBowMeters.toFixed(5)),
      maxCollinearDeviationMeters: Number(maxCollinearDeviationMeters.toFixed(5)),
      sagittalLeanDeg: Number(sagittalLeanDeg.toFixed(3)),
      maxAllowedKyphosisBowMeters: Number(maxAllowedKyphosisBowMeters.toFixed(5)),
      retargetGuard: inst._retargetGuardTelemetry ? { ...inst._retargetGuardTelemetry } : null,
      isHeroicUpright,
    };
  }

  _updatePointLightsAndContacts() {
    const z = this.activeZone;
    const effectiveZone =
      (this.camera.state === CAMERA_STATES.STORE_PORTRAIT ||
        (this.camera.state === CAMERA_STATES.CHARACTER_TURNTABLE && Math.abs(this.camera.playerRoot[2]) < 0.15))
        ? ZONE_PALETTES.ZONE_STORE_STORM
        : z;

    this._pointPosFlat.fill(0);
    this._pointColFlat.fill(0);
    const pls = effectiveZone.pointLights || [];
    const motionScale =
      typeof this.getReducedMotionScale === "function" ? this.getReducedMotionScale() : (this._reducedMotionScale ?? 1.0);
    const maxSlots = this.useThreePipeline ? (this._activePointLightCount ?? MAX_POINT_LIGHTS) : MAX_POINT_LIGHTS;
    const writeSlot = (slot, pl, flkIdx) => {
      if (pl.flicker) {
        const flk = evaluateTorchBrazierFlicker(this.elapsedTime, flkIdx, motionScale);
        this._pointPosFlat[slot * 3] = pl.pos[0] + flk.dx;
        this._pointPosFlat[slot * 3 + 1] = pl.pos[1] + flk.dy;
        this._pointPosFlat[slot * 3 + 2] = pl.pos[2] + flk.dz;
        this._pointColFlat[slot * 3] = pl.color[0] * flk.rScale;
        this._pointColFlat[slot * 3 + 1] = pl.color[1] * flk.gScale;
        this._pointColFlat[slot * 3 + 2] = pl.color[2] * flk.bScale;
      } else {
        this._pointPosFlat[slot * 3] = pl.pos[0];
        this._pointPosFlat[slot * 3 + 1] = pl.pos[1];
        this._pointPosFlat[slot * 3 + 2] = pl.pos[2];
        this._pointColFlat[slot * 3] = pl.color[0];
        this._pointColFlat[slot * 3 + 1] = pl.color[1];
        this._pointColFlat[slot * 3 + 2] = pl.color[2];
      }
    };
    if (this.useThreePipeline && pls.length > maxSlots) {
      const ranked = pls
        .map((pl, origIdx) => ({ pl, origIdx, mag: Math.max(pl.color[0], pl.color[1], pl.color[2]) }))
        .sort((a, b) => b.mag - a.mag || a.origIdx - b.origIdx);
      for (let slot = 0; slot < maxSlots; slot++) writeSlot(slot, ranked[slot].pl, ranked[slot].origIdx);
    } else {
      for (let i = 0; i < Math.min(pls.length, maxSlots); i++) writeSlot(i, pls[i], i);
    }

    this._footPosFlat[1] = -999;
    this._footPosFlat[4] = -999;
    if (!this._footYawFlat) this._footYawFlat = new Float32Array(2);
    if (!this._footScaleFlat) this._footScaleFlat = new Float32Array([1.0, 1.0]);
    let footSlot = 0;
    let dizzyInst = this.dizzyTargetInstance;

    for (const inst of this.instances) {
      if (!inst.visible || inst.parsed.skins.length === 0) continue;
      if (footSlot < 2) {
        this._footPosFlat[footSlot * 3] = inst.position[0];
        this._footPosFlat[footSlot * 3 + 1] = inst.position[1];
        this._footPosFlat[footSlot * 3 + 2] = inst.position[2];
        const q = inst.rotation || [0, 0, 0, 1];
        this._footYawFlat[footSlot] = 2.0 * Math.atan2(q[1] || 0, q[3] ?? 1);
        const urlHint = String(inst._assetRef?.url || "");
        const isLargeTitan = /titan_(18|19|23|24|25|26|28)/.test(urlHint);
        this._footScaleFlat[footSlot] = (isLargeTitan ? 1.48 : 1.08) * (inst.scale?.[0] || 1.0);
        footSlot++;
      }
      if (!dizzyInst && inst.activeAnim) {
        const an = inst.activeAnim.name || "";
        if (an.includes("Dizzy") || an.includes("Staggered_Open")) {
          dizzyInst = inst;
        }
      }
    }

    if (dizzyInst && dizzyInst.visible) {
      dizzyInst.getSocketWorldPosition("head", [0, 0.32, 0], this._scratchHead);
      this.vfx.setDizzyStars(this._scratchHead, true, 0.34);
    } else {
      this.vfx.setDizzyStars(null, false);
    }

    return effectiveZone;
  }

  _stepStormLightning(rawDt, zoneId) {
    const motionScale = typeof this.getReducedMotionScale === "function" ? this.getReducedMotionScale() : (this._reducedMotionScale ?? 1.0);
    if (motionScale <= 1e-4) {
      this._lightningAge = -1.0;
      this.stormLightningPulse = 0.0;
      return 0.0;
    }
    const atmo = this.bloodlineAtmosphere;
    const allowStorm =
      zoneId === "ZONE_A" ||
      zoneId === "ZONE_STORE_STORM" ||
      (Boolean(atmo?.heightenedEclipseLightning) && zoneId === "ZONE_C");
    if (!allowStorm) {
      this._lightningAge = -1.0;
      this.stormLightningPulse = 0.0;
      return 0.0;
    }
    if (!(rawDt > 0)) return this.stormLightningPulse || 0.0;

    const [minCd, maxCd] = atmo?.lightningCooldownRange || [9.0, 15.0];
    if (this._lightningAge >= 0.0) {
      this._lightningAge += rawDt;
      if (this._lightningAge >= this._lightningDuration) {
        this._lightningAge = -1.0;
        this.stormLightningPulse = 0.0;
        this._lightningCooldown = minCd + Math.random() * Math.max(0.5, maxCd - minCd);
      } else {
        this.stormLightningPulse = evaluateLightningDoubleFlicker(this._lightningAge, this._lightningDuration) * motionScale;
      }
      return this.stormLightningPulse;
    }

    this._lightningCooldown -= rawDt;
    if (this._lightningCooldown <= 0.0) {
      this._lightningDuration = 0.40 + Math.random() * 0.10;
      this._lightningAge = Math.min(0.016, Math.max(0.002, -this._lightningCooldown));
      this.stormLightningPulse = evaluateLightningDoubleFlicker(this._lightningAge, this._lightningDuration) * motionScale;
    } else {
      this.stormLightningPulse = 0.0;
    }
    return this.stormLightningPulse;
  }

  triggerStormLightning(durationSec = 0.44) {
    const motionScale = typeof this.getReducedMotionScale === "function" ? this.getReducedMotionScale() : (this._reducedMotionScale ?? 1.0);
    if (motionScale <= 1e-4) {
      this._lightningAge = -1.0;
      this.stormLightningPulse = 0.0;
      return 0.0;
    }
    this._lightningDuration = Math.max(0.18, durationSec);
    this._lightningAge = 0.001;
    this.stormLightningPulse = evaluateLightningDoubleFlicker(this._lightningAge, this._lightningDuration) * motionScale;
    return this.stormLightningPulse;
  }

  setStoreZoomMode(mode = "HERO") {
    const raw = String(mode || "HERO").trim().toUpperCase();
    const normMode =
      raw === "FULL_BODY" || raw === "FULL" || raw === "FULL_ARMOR" || raw === "WIDE"
        ? STORE_ZOOM_MODES.FULL_BODY
        : STORE_ZOOM_MODES.HERO;
    this.storeZoomMode = normMode;
    this._storeZoomExplicit = true;
    const isHero = normMode === STORE_ZOOM_MODES.HERO;
    const profile = {
      mode: normMode,
      fovDeg: isHero ? 32.5 : 38.0,
      distance: isHero ? 1.94 : 2.68,
      eyeYOffset: isHero ? 1.26 : 1.20,
      targetYOffset: isHero ? 1.22 : 1.06,
      leftShift: isHero ? -0.40 : -0.55,
    };
    this._storeZoomProfile = profile;
    return profile;
  }

  _syncThreeSceneAndRender(effectiveZone, scaledDt, hitstopActive, options = {}) {
    const skipRender = Boolean(options?.skipRender);
    const isStorePortrait = effectiveZone.id === "ZONE_STORE_STORM";
    const atmo =
      !isStorePortrait && this.bloodlineAtmosphere?.zoneId === effectiveZone.id
        ? this.bloodlineAtmosphere
        : computeBloodlineAtmosphereProfile(this._bloodlineNum ?? 1, effectiveZone);
    const isStormZone =
      effectiveZone.id === "ZONE_A" ||
      isStorePortrait ||
      (Boolean(atmo.heightenedEclipseLightning) && effectiveZone.id === "ZONE_C");
    const stormBoost = isStormZone ? clamp(this.stormLightningPulse || 0.0, 0.0, 1.0) * 0.35 : 0.0;

    if (isStorePortrait && this._storeZoomProfile) {
      const zp = this._storeZoomProfile;
      const pRoot = this.camera.playerRoot;
      const rad = (this.camera.turntableYawDeg || 0) * (Math.PI / 180);
      const isTurntable = this.camera.state === CAMERA_STATES.CHARACTER_TURNTABLE;
      const dirX = isTurntable ? Math.sin(rad) : 0.0;
      const dirZ = isTurntable ? Math.cos(rad) : 1.0;
      const camRightX = dirZ;
      const camRightZ = -dirX;
      this.threeCamera.position.set(
        pRoot[0] + dirX * zp.distance,
        pRoot[1] + zp.eyeYOffset,
        pRoot[2] + dirZ * zp.distance
      );
      this.threeCamera.up.set(0, 1, 0);
      this.threeCamera.fov = zp.fovDeg;
      this.threeCamera.aspect = this.camera.aspect;
      this.threeCamera.lookAt(
        pRoot[0] + camRightX * zp.leftShift,
        pRoot[1] + zp.targetYOffset,
        pRoot[2] + camRightZ * zp.leftShift
      );
    } else {
      this.threeCamera.position.set(this.camera.eye[0], this.camera.eye[1], this.camera.eye[2]);
      this.threeCamera.up.set(this.camera.up[0], this.camera.up[1], this.camera.up[2]);
      this.threeCamera.fov = clamp(this.camera.fovSpring.value, 22, 85);
      this.threeCamera.aspect = this.camera.aspect;
      this.threeCamera.lookAt(this.camera.target[0], this.camera.target[1], this.camera.target[2]);
    }
    this.threeCamera.updateProjectionMatrix();
    this.threeCamera.updateMatrixWorld();

    const panoUri = isStorePortrait
      ? "procedural://store_storm_clouds"
      : ZONE_SKY_PANORAMAS[effectiveZone.id] || ZONE_SKY_PANORAMAS.ZONE_A;
    if (!isStorePortrait && !this.skyPanoramaCache.has(panoUri)) {
      this._ensureZonePanoramaLoaded?.(panoUri);
    }
    const panoEntry =
      this.skyPanoramaCache.get(panoUri) ||
      (isStorePortrait ? this.skyPanoramaCache.get(ZONE_SKY_PANORAMAS.ZONE_STORE_STORM) : null);
    const bgScale = isStorePortrait ? 1.0 : atmo.bgIntensityScale;
    const envScale = isStorePortrait ? 1.0 : atmo.envIntensityScale;
    if (panoEntry) {
      this.threeScene.background = panoEntry.bgTex;
      this.threeScene.environment = panoEntry.envTex || this.fallbackEnvMap;
      this.threeScene.backgroundBlurriness = isStorePortrait ? 0.006 : 0.008;
      this.threeScene.backgroundIntensity = (isStorePortrait ? 1.12 : effectiveZone.id.startsWith("ZONE_D") ? 0.72 : 0.94) * bgScale + stormBoost * 0.62;
      this.threeScene.environmentIntensity = (isStorePortrait ? 0.98 : 0.72) * envScale + stormBoost * 0.72;
    } else {
      this.threeScene.background = new THREE.Color(
        atmo.fogColorRGB[0] * 0.78 + stormBoost * 0.32,
        atmo.fogColorRGB[1] * 0.78 + stormBoost * 0.38,
        atmo.fogColorRGB[2] * 0.78 + stormBoost * 0.48
      );
      this.threeScene.environment = this.fallbackEnvMap;
      this.threeScene.environmentIntensity = (isStorePortrait ? 0.92 : 0.68) * envScale + stormBoost * 0.72;
    }

    this.threeScene.fog.color.setRGB(
      (isStorePortrait ? effectiveZone.fogColor[0] : atmo.fogColorRGB[0]) + stormBoost * 0.16,
      (isStorePortrait ? effectiveZone.fogColor[1] : atmo.fogColorRGB[1]) + stormBoost * 0.20,
      (isStorePortrait ? effectiveZone.fogColor[2] : atmo.fogColorRGB[2]) + stormBoost * 0.26
    );
    this.threeScene.fog.density = isStorePortrait ? 0.0015 : atmo.fogDensity;

    const center = Vec3.lerp(Vec3.create(), this.camera.playerRoot, this.camera.titanRoot, 0.5);
    const isColonnadeSunset = this._activeNodeId === "NODE_03B" && effectiveZone.id === "ZONE_A";
    const rawSunDir = isStorePortrait
      ? effectiveZone.sunDir
      : isColonnadeSunset
        ? [0.72, 0.26, -0.64]
        : atmo.sunDir;
    const sd = Vec3.normalize(Vec3.create(), rawSunDir);
    const desiredHalfExtent = this.camera.state === CAMERA_STATES.EXPLORATION_RAIL ? 8.5 : 4.8;
    if (this._shadowHalfExtent !== desiredHalfExtent) {
      this._shadowHalfExtent = desiredHalfExtent;
      const sc = this.sunLight.shadow.camera;
      sc.left = -desiredHalfExtent;
      sc.right = desiredHalfExtent;
      sc.top = desiredHalfExtent;
      sc.bottom = -desiredHalfExtent;
      sc.updateProjectionMatrix();
    }

    if (isStorePortrait) {
      const pRoot = this.camera.playerRoot;
      this.sunLight.position.set(pRoot[0] + 2.4, pRoot[1] + 2.6, pRoot[2] + 2.9);
      this.sunLight.target.position.set(pRoot[0], pRoot[1] + 1.05, pRoot[2]);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.color.setRGB(1.0, 0.96, 0.90);
      this.sunLight.intensity = 1.62;
      this.sunLight.castShadow = this.shadowsEnabled;

      this.studioFillLight.position.set(pRoot[0] - 2.8, pRoot[1] + 1.35, pRoot[2] + 2.6);
      this.studioFillLight.target.position.set(pRoot[0], pRoot[1] + 1.05, pRoot[2]);
      this.studioFillLight.target.updateMatrixWorld();
      this.studioFillLight.color.setRGB(0.76, 0.86, 1.0);
      this.studioFillLight.intensity = 0.92 + stormBoost * 0.45;

      this.hemiLight.color.setRGB(0.26 + stormBoost * 0.40, 0.32 + stormBoost * 0.46, 0.42 + stormBoost * 0.56);
      this.hemiLight.groundColor.setRGB(0.11, 0.12, 0.15);

      this.rimDirLight.position.set(pRoot[0] - 2.1, pRoot[1] + 2.5, pRoot[2] - 2.6);
      this.rimDirLight.target.position.set(pRoot[0], pRoot[1] + 1.15, pRoot[2]);
      this.rimDirLight.target.updateMatrixWorld();
      this.rimDirLight.color.setRGB(0.76, 0.90, 1.14);
      this.rimDirLight.intensity = 1.44 + stormBoost;
    } else {
      this.sunLight.position.set(center[0] + sd[0] * 14, center[1] + sd[1] * 14, center[2] + sd[2] * 14);
      this.sunLight.target.position.set(center[0], center[1] + 0.8, center[2]);
      this.sunLight.target.updateMatrixWorld();
      this.sunLight.color.setRGB(atmo.sunColorRGB[0], atmo.sunColorRGB[1], atmo.sunColorRGB[2]);
      this.sunLight.intensity = atmo.sunIntensity;
      this.sunLight.castShadow = this.shadowsEnabled;

      this.studioFillLight.position.set(center[0] - sd[0] * 6.0, center[1] + 1.5, center[2] + 4.2);
      this.studioFillLight.target.position.set(center[0], center[1] + 1.0, center[2]);
      this.studioFillLight.target.updateMatrixWorld();
      this.studioFillLight.color.setRGB(atmo.studioFillRGB[0], atmo.studioFillRGB[1], atmo.studioFillRGB[2]);
      this.studioFillLight.intensity = atmo.studioFillIntensity + stormBoost * 0.50;

      this.hemiLight.color.setRGB(
        atmo.hemiSkyRGB[0] + stormBoost * 0.42,
        atmo.hemiSkyRGB[1] + stormBoost * 0.48,
        atmo.hemiSkyRGB[2] + stormBoost * 0.58
      );
      this.hemiLight.groundColor.setRGB(atmo.hemiGroundRGB[0], atmo.hemiGroundRGB[1], atmo.hemiGroundRGB[2]);

      this.rimDirLight.position.set(center[0] - sd[0] * 9, center[1] + 2.8, center[2] - sd[2] * 9);
      this.rimDirLight.target.position.set(center[0], center[1] + 1.2, center[2]);
      this.rimDirLight.target.updateMatrixWorld();
      this.rimDirLight.color.setRGB(
        clamp(atmo.rimColorRGB[0] + stormBoost * 0.15, 0, 1.35),
        clamp(atmo.rimColorRGB[1] + stormBoost * 0.18, 0, 1.35),
        clamp(atmo.rimColorRGB[2] + stormBoost * 0.22, 0, 1.35)
      );
      this.rimDirLight.intensity = atmo.rimIntensity + stormBoost;
    }

    const dungeonBoost = effectiveZone.id === "ZONE_D_DUNGEON" ? 1.10 : 1.0;
    const activePlCount = this._activePointLightCount ?? MAX_POINT_LIGHTS;
    for (let i = 0; i < MAX_POINT_LIGHTS; i++) {
      const pl = this.threePointLights[i];
      if (i >= activePlCount) {
        pl.intensity = 0;
        continue;
      }
      const r = this._pointColFlat[i * 3];
      const g = this._pointColFlat[i * 3 + 1];
      const b = this._pointColFlat[i * 3 + 2];
      const mag = Math.max(r, g, b);
      if (mag > 0.01 && !isStorePortrait) {
        pl.position.set(this._pointPosFlat[i * 3], this._pointPosFlat[i * 3 + 1], this._pointPosFlat[i * 3 + 2]);
        pl.color.setRGB(r / mag, g / mag, b / mag);
        pl.intensity = mag * 1.05 * dungeonBoost;
      } else {
        pl.intensity = 0;
      }
    }

    const flashMag = Math.max(this.flashColor[0], this.flashColor[1], this.flashColor[2]);
    if (flashMag > 0.02) {
      this.flashPointLight.position.set(this.flashPos[0], this.flashPos[1], this.flashPos[2]);
      this.flashPointLight.color.setRGB(this.flashColor[0] / flashMag, this.flashColor[1] / flashMag, this.flashColor[2] / flashMag);
      this.flashPointLight.intensity = flashMag * 3.0;
    } else {
      this.flashPointLight.intensity = 0;
    }

    for (const inst of this.instances) {
      const rootObj = this._ensureThreeObjectForInstance(inst);
      if (!rootObj) continue;

      const isSkinnedActor = inst.parsed.skins.length > 0;
      const showInst = inst.visible && (!isStorePortrait || isSkinnedActor);
      rootObj.visible = showInst;
      if (!showInst) continue;

      rootObj.position.set(inst.position[0], inst.position[1], inst.position[2]);
      rootObj.quaternion.set(inst.rotation[0], inst.rotation[1], inst.rotation[2], inst.rotation[3]);
      rootObj.scale.set(inst.scale[0], inst.scale[1], inst.scale[2]);

      if (inst._threeMixer && !hitstopActive && scaledDt > 0) {
        inst._threeMixer.update(scaledDt);
      }

      if (isSkinnedActor) {
        const roleLower = String(inst.actorId || inst.role || "").toLowerCase();
        const urlLower = String(inst._assetRef?.url || "").toLowerCase();
        const shouldMountBackScabbard =
          Boolean(inst._hasBackScabbard) ||
          roleLower === "player" ||
          roleLower === "siris" ||
          roleLower === "knight" ||
          roleLower === "hero" ||
          urlLower.includes("siris_arm_");
        if (shouldMountBackScabbard && (inst.attachments.has("weapon") || inst._backScabbardGroup)) {
          this._ensureBackScabbardBracket(inst);
        }
      }

      rootObj.updateMatrixWorld(true);

      const activeAttachedRoots = new Set();
      for (const att of inst.attachments.values()) {
        const childRoot = this._syncThreeAttachmentForInstance(inst, rootObj, att);
        if (childRoot) {
          activeAttachedRoots.add(childRoot);
          inst._slotThreeRoots?.set(att.slot, childRoot);
        }
      }

      if (inst._prevAttachedRoots) {
        for (const oldRoot of inst._prevAttachedRoots) {
          if (!activeAttachedRoots.has(oldRoot)) {
            oldRoot.parent?.remove(oldRoot);
            this._disposeThreeSubtree?.(oldRoot);
          }
        }
      }
      inst._prevAttachedRoots = activeAttachedRoots;
      inst._threeWorldSynced = true;
    }

    for (let s = 0; s < 2; s++) {
      const fy = this._footPosFlat[s * 3 + 1];
      const blob = this.contactShadowBlobs[s];
      if (fy > -100 && !isStorePortrait) {
        blob.visible = true;
        blob.position.set(this._footPosFlat[s * 3], fy + 0.012, this._footPosFlat[s * 3 + 2]);
        blob.rotation.y = this._footYawFlat ? this._footYawFlat[s] : 0.0;
        const sc = this._footScaleFlat ? this._footScaleFlat[s] : 1.0;
        blob.scale.set(sc, 1.0, sc);
      } else {
        blob.visible = false;
      }
    }

    if (this.vfx.dizzyStars.active) {
      this.dizzyGroup.visible = true;
      const dc = this.vfx.dizzyStars.center;
      this.dizzyGroup.position.set(dc[0], dc[1], dc[2]);
      const rad = this.vfx.dizzyStars.radius;
      for (let k = 0; k < this.dizzyStarMeshes.length; k++) {
        const a = (k / 5) * Math.PI * 2 + this.vfx.dizzyStars.phase;
        const sm = this.dizzyStarMeshes[k];
        sm.position.set(Math.cos(a) * rad, Math.sin(a) * rad * 0.24, Math.sin(a) * rad);
        sm.lookAt(this.threeCamera.position);
      }
    } else {
      this.dizzyGroup.visible = false;
    }

    this._syncThreeSlashRibbonsAndParticles();

    this.godRayGroup.visible = false;
    if (this.hologramMode) {
      this.holoGroup.visible = true;
      this.holoGroup.position.set(this.hologramOrigin[0], this.hologramOrigin[1], this.hologramOrigin[2]);
      this.holoEarth.rotation.y = this.elapsedTime * 0.5;
      const isBeacons = this.hologramMode === "BEACONS";
      const isMoon = this.hologramMode === "EARTH_MOON";
      for (let b = 0; b < this.holoBeacons.length; b++) {
        const bm = this.holoBeacons[b];
        bm.visible = isBeacons;
        if (isBeacons) {
          const ang = b * 0.785 + this.elapsedTime * 0.5;
          const lat = ((b % 3) - 1) * 0.52;
          bm.position.set(Math.cos(lat) * Math.cos(ang) * 1.18, Math.sin(lat) * 1.18, Math.cos(lat) * Math.sin(ang) * 1.18);
        }
      }
      this.holoMoon.visible = isMoon;
      if (isMoon) {
        const orb = this.elapsedTime * 0.42;
        this.holoMoon.position.set(Math.cos(orb) * 2.15, 0.32 * Math.sin(orb), Math.sin(orb) * 2.15);
      }
      for (let s = 0; s < this.holoShards.length; s++) {
        const sh = this.holoShards[s];
        sh.visible = isMoon;
        if (isMoon) {
          const sa = s * 1.04 + this.elapsedTime * 0.9;
          sh.position.set(
            this.holoMoon.position.x + Math.cos(sa) * 0.48,
            this.holoMoon.position.y + ((s % 2) - 0.5) * 0.18,
            this.holoMoon.position.z + Math.sin(sa) * 0.48
          );
        }
      }
    } else {
      this.holoGroup.visible = false;
    }

    if (skipRender || this._isContextLost) {
      return;
    }
    if (this.bloomPass) {
      const slowMoBoost = this.camera.state === CAMERA_STATES.MAGIC_RUNE_CANVAS ? 0.06 : 0.0;
      this.bloomPass.threshold = this.gtaoPass
        ? effectiveZone.bloomThreshold
        : Math.max(1.95, effectiveZone.bloomThreshold + 0.55);
      this.bloomPass.strength =
        (effectiveZone.bloomIntensity + slowMoBoost) * (this.gtaoPass ? 1.0 : 0.52);
    }
    if (this.composer) {
      this.composer.render(scaledDt);
    } else if (this.threeRenderer) {
      this.threeRenderer.render(this.threeScene, this.threeCamera);
    }
  }

  _syncThreeSlashRibbonsAndParticles() {
    for (const [id, mesh] of this._ribbonMeshes.entries()) {
      if (!this.vfx.trails.has(id)) {
        if (this._ribbonMeshes.size > 8) {
          this.vfxGroup.remove(mesh);
          mesh.geometry.dispose();
          mesh.material.dispose();
          this._disposedCount = (this._disposedCount || 0) + 2;
          this._ribbonMeshes.delete(id);
        } else {
          mesh.visible = false;
        }
      }
    }

    for (const [id, trail] of this.vfx.trails.entries()) {
      if (trail.samples.length < 2) {
        const staleMesh = this._ribbonMeshes.get(id);
        if (staleMesh) staleMesh.visible = false;
        continue;
      }
      const pts = this.vfx.buildSubdividedRibbonPoints(trail.samples, 18);
      const isEnemyTrail = String(id).toLowerCase().includes("titan") || String(id).toLowerCase().includes("enemy");
      const elemPal = !isEnemyTrail && this._weaponTrailPalette && this._weaponTrailPalette.id !== "DEFAULT"
        ? this._weaponTrailPalette
        : null;
      const pal = elemPal || TRAIL_PALETTES[trail.paletteKey] || TRAIL_PALETTES.physical;
      const widthScale = elemPal ? elemPal.widthScale : 1.0;
      const targetOpacity = elemPal ? elemPal.opacity : 0.88;

      let mesh = this._ribbonMeshes.get(id);
      const vertCount = pts.length * 2;
      if (!mesh) {
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
        geom.setAttribute("color", new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
        geom.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(vertCount * 2), 2));
        const indices = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
          indices.push(a, b, c, b, d, c);
        }
        geom.setIndex(indices);
        const mat = new THREE.MeshBasicMaterial({
          map: this._ribbonFeatherTex,
          vertexColors: true,
          transparent: true,
          opacity: targetOpacity,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        mesh = new THREE.Mesh(geom, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = 20;
        this.vfxGroup.add(mesh);
        this._ribbonMeshes.set(id, mesh);
      }

      mesh.visible = true;
      mesh.material.opacity = targetOpacity;
      const posAttr = mesh.geometry.attributes.position;
      const colAttr = mesh.geometry.attributes.color;
      const uvAttr = mesh.geometry.attributes.uv;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const age01 = clamp(p.age, 0.0, 1.0);
        const headTaper = Math.min(1.0, (1.0 - age01) * 10.0);
        const widthTaper = clamp(widthScale * Math.pow(Math.max(0.0, 1.0 - age01 * 0.82), 0.55) * (0.45 + 0.55 * headTaper), 0.12, 1.25);
        const bx = p.tip[0] + (p.base[0] - p.tip[0]) * widthTaper;
        const by = p.tip[1] + (p.base[1] - p.tip[1]) * widthTaper;
        const bz = p.tip[2] + (p.base[2] - p.tip[2]) * widthTaper;
        const fade = Math.pow(Math.max(0, 1.0 - age01), 1.35) * headTaper;
        posAttr.setXYZ(i * 2, bx, by, bz);
        posAttr.setXYZ(i * 2 + 1, p.tip[0], p.tip[1], p.tip[2]);
        colAttr.setXYZ(i * 2, pal.edge[0] * fade * 1.35, pal.edge[1] * fade * 1.35, pal.edge[2] * fade * 1.35);
        colAttr.setXYZ(i * 2 + 1, pal.core[0] * fade * 2.1, pal.core[1] * fade * 2.1, pal.core[2] * fade * 2.1);
        if (uvAttr) {
          uvAttr.setXY(i * 2, 0.0, age01);
          uvAttr.setXY(i * 2 + 1, 1.0, age01);
        }
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
      if (uvAttr) uvAttr.needsUpdate = true;
    }

    if (this._shockwavePool) {
      const waves = this.vfx.shockwaves || [];
      for (let i = 0; i < this._shockwavePool.length; i++) {
        const rm = this._shockwavePool[i];
        if (i >= waves.length) {
          rm.visible = false;
          continue;
        }
        const sw = waves[i];
        const u = clamp(sw.age / Math.max(1e-4, sw.maxLife), 0, 1);
        const curR = sw.maxRadius * (0.18 + 0.82 * (1.0 - Math.pow(1.0 - u, 2.6)));
        rm.visible = true;
        rm.position.set(sw.x, sw.y, sw.z);
        rm.scale.set(curR, curR, 1);
        const cMax = Math.max(1.0, sw.r, sw.g, sw.b);
        rm.material.color.setRGB(sw.r / cMax, sw.g / cMax, sw.b / cMax);
        rm.material.opacity = Math.pow(1.0 - u, 1.5) * 0.88;
      }
    }

    if (this._rainRipplePool) {
      const ripples = this.vfx.rainRipples || [];
      for (let i = 0; i < this._rainRipplePool.length; i++) {
        const rpm = this._rainRipplePool[i];
        if (i >= ripples.length) {
          rpm.visible = false;
          continue;
        }
        const rp = ripples[i];
        const u = clamp(rp.age / Math.max(1e-4, rp.maxLife), 0, 1);
        const curR = rp.maxRadius * (0.14 + 0.86 * (1.0 - Math.pow(1.0 - u, 2.0)));
        rpm.visible = true;
        rpm.position.set(rp.x, rp.y, rp.z);
        rpm.scale.set(curR, curR, 1);
        const cMax = Math.max(1.0, rp.r, rp.g, rp.b);
        rpm.material.color.setRGB(rp.r / cMax, rp.g / cMax, rp.b / cMax);
        const fade = Math.sin(Math.PI * Math.min(1.0, Math.pow(u, 0.55))) * (1.0 - u * 0.45);
        rpm.material.opacity = clamp((rp.opacity || 0.36) * fade, 0, 0.42);
      }
    }

    if (this._spellArcPool) {
      for (const ln of this._spellArcPool) ln.visible = false;
      if (this._spellPillarMesh) this._spellPillarMesh.visible = false;
      if (this._spellWardMesh) this._spellWardMesh.visible = false;
      if (this._spellSphereMesh) this._spellSphereMesh.visible = false;

      const constructs = this.vfx.spellConstructs || [];
      let arcIdx = 0;
      for (let cIdx = 0; cIdx < constructs.length; cIdx++) {
        const sc = constructs[cIdx];
        const u = clamp(sc.age / Math.max(1e-4, sc.maxLife), 0, 1);
        const fade = Math.sin(Math.PI * Math.pow(u, 0.65));

        if (sc.kind === "lightning_arc" && arcIdx < this._spellArcPool.length) {
          const ln = this._spellArcPool[arcIdx++];
          ln.visible = true;
          const posAttr = ln.geometry.attributes.position;
          const [x0, y0, z0] = sc.from;
          const [x1, y1, z1] = sc.to;
          const amp = (sc.jitterAmp || 0.26) * (1.0 - 0.35 * u);
          const phase = sc.age * 46.0 + (sc.seed || 0);
          for (let k = 0; k < 10; k++) {
            const t = k / 9;
            const env = Math.sin(Math.PI * t);
            const jx = env * amp * Math.sin(phase + k * 2.35);
            const jy = env * amp * 0.85 * Math.cos(phase * 1.17 + k * 3.10);
            const jz = env * amp * 0.45 * Math.sin(phase * 0.83 - k * 1.95);
            posAttr.setXYZ(k, x0 + (x1 - x0) * t + jx, y0 + (y1 - y0) * t + jy, z0 + (z1 - z0) * t + jz);
          }
          posAttr.needsUpdate = true;
          const cMax = Math.max(1.0, sc.r, sc.g, sc.b);
          ln.material.color.setRGB(sc.r / cMax, sc.g / cMax, sc.b / cMax);
          ln.material.opacity = clamp(fade * 0.96, 0, 1);
        } else if (sc.kind === "solar_pillar" && this._spellPillarMesh) {
          const pm = this._spellPillarMesh;
          pm.visible = true;
          pm.position.set(sc.pos[0], sc.pos[1] + 2.3, sc.pos[2]);
          const radScale = 0.55 + 0.65 * Math.sin(Math.PI * Math.min(1.0, u * 1.15));
          pm.scale.set(radScale, 1.0, radScale);
          pm.rotation.y = sc.age * 3.2;
          pm.material.opacity = clamp(fade * 0.78, 0, 1);
        } else if ((sc.kind === "hex_ward" || sc.kind === "frost_crown") && this._spellWardMesh) {
          const wm = this._spellWardMesh;
          wm.visible = true;
          wm.position.set(sc.pos[0], sc.pos[1], sc.pos[2]);
          const sExpand = sc.kind === "frost_crown" ? 0.85 + u * 0.85 : 0.92 + 0.14 * Math.sin(u * Math.PI);
          wm.scale.set(sExpand, sc.kind === "frost_crown" ? 0.52 : 1.0, sExpand);
          wm.rotation.y = sc.age * (sc.kind === "frost_crown" ? -2.4 : 2.8);
          const cMax = Math.max(1.0, sc.r, sc.g, sc.b);
          wm.material.color.setRGB(sc.r / cMax, sc.g / cMax, sc.b / cMax);
          wm.material.opacity = clamp(fade * 0.88, 0, 1);
          if (this._spellWardInnerMat) {
            this._spellWardInnerMat.color.setRGB(sc.r / cMax, sc.g / cMax, sc.b / cMax);
            this._spellWardInnerMat.opacity = clamp(fade * 0.24, 0, 1);
          }
        } else if ((sc.kind === "void_sphere" || sc.kind === "meteor_core") && this._spellSphereMesh) {
          const sp = this._spellSphereMesh;
          sp.visible = true;
          if (sc.kind === "meteor_core") {
            const um = Math.min(1.0, u * 1.45);
            sp.position.set(
              sc.from[0] + (sc.to[0] - sc.from[0]) * um,
              sc.from[1] + (sc.to[1] - sc.from[1]) * um + Math.sin(Math.PI * um) * 0.45,
              sc.from[2] + (sc.to[2] - sc.from[2]) * um
            );
            const rMet = 0.42 * (1.0 - 0.3 * u);
            sp.scale.set(rMet, rMet, rMet);
          } else {
            sp.position.set(sc.pos[0], sc.pos[1], sc.pos[2]);
            const rVoid = 2.15 * Math.pow(Math.max(0.08, 1.0 - u), 0.78);
            sp.scale.set(rVoid, rVoid, rVoid);
          }
          sp.rotation.y = sc.age * 5.5;
          sp.rotation.x = sc.age * 3.4;
          const cMax = Math.max(1.0, sc.r, sc.g, sc.b);
          sp.material.color.setRGB(sc.r / cMax, sc.g / cMax, sc.b / cMax);
          sp.material.opacity = clamp(fade * 0.86, 0, 1);
        }
      }
    }

    const parts = this.vfx.particles;
    const activeCount = Math.min(parts.length, this._sparkPool.length);
    for (let i = 0; i < this._sparkPool.length; i++) {
      const sm = this._sparkPool[i];
      if (i >= activeCount) {
        sm.visible = false;
        continue;
      }
      const p = parts[i];
      const lifeLeft = Math.max(0, 1.0 - p.age / p.maxLife);
      sm.visible = true;
      if (p.mode === 2 || p.mode === 0) {
        if (sm.material.map !== this._streakLanceTex) {
          sm.material.map = this._streakLanceTex;
          sm.material.needsUpdate = true;
        }
        const dx = p.x - p.px;
        const dy = p.y - p.py;
        const dz = p.z - p.pz;
        const rawLen = Math.hypot(dx, dy, dz);
        const len = Math.min(0.48, Math.max(p.size * 1.35, rawLen));
        const width = clamp(p.size * (p.mode === 2 ? 0.38 : 0.65), 0.025, 0.055);
        if (rawLen > 1e-4) {
          const invL = 1.0 / rawLen;
          _sparkStreakDir.set(dx * invL, dy * invL, dz * invL);
          sm.position.set(
            p.px + _sparkStreakDir.x * (len * 0.5),
            p.py + _sparkStreakDir.y * (len * 0.5),
            p.pz + _sparkStreakDir.z * (len * 0.5)
          );
        } else {
          _sparkStreakDir.set(0, 1, 0);
          sm.position.set(p.x, p.y, p.z);
        }
        sm.lookAt(this.threeCamera.position);
        _sparkLocalX.set(1, 0, 0).applyQuaternion(sm.quaternion);
        _sparkLocalY.set(0, 1, 0).applyQuaternion(sm.quaternion);
        const projX = _sparkStreakDir.dot(_sparkLocalX);
        const projY = _sparkStreakDir.dot(_sparkLocalY);
        if (Math.abs(projX) > 1e-5 || Math.abs(projY) > 1e-5) {
          sm.rotateZ(Math.atan2(-projX, projY));
        }
        sm.scale.set(width, len, 1);
        sm.material.blending = THREE.AdditiveBlending;
      } else if (p.mode === 5) {
        const coinTex = this._coinGemTex || this._radialGlowTex;
        if (sm.material.map !== coinTex) {
          sm.material.map = coinTex;
          sm.material.needsUpdate = true;
        }
        const diam = clamp(p.size * 1.75, 0.032, 0.16);
        const spinSquash = Math.max(0.28, Math.abs(Math.cos(p.spinPhase || 0.0)));
        sm.position.set(p.x, p.y, p.z);
        sm.lookAt(this.threeCamera.position);
        sm.rotateZ((p.spinPhase || 0.0) * 0.35);
        sm.scale.set(diam * spinSquash, diam, 1);
        sm.material.blending = THREE.AdditiveBlending;
      } else if (p.mode === 4) {
        if (sm.material.map !== this._radialGlowTex) {
          sm.material.map = this._radialGlowTex;
          sm.material.needsUpdate = true;
        }
        const diam = clamp(p.size * 1.65, 0.024, 0.22);
        sm.position.set(p.x, p.y, p.z);
        sm.lookAt(this.threeCamera.position);
        sm.scale.set(diam, diam, 1);
        sm.material.blending = THREE.AdditiveBlending;
      } else {
        if (sm.material.map !== this._radialGlowTex) {
          sm.material.map = this._radialGlowTex;
          sm.material.needsUpdate = true;
        }
        const diam = clamp(p.size * 1.45, 0.025, 0.14);
        sm.position.set(p.x, p.y, p.z);
        sm.lookAt(this.threeCamera.position);
        sm.scale.set(diam, diam, 1);
        sm.material.blending = THREE.NormalBlending;
      }
      const mMax = Math.max(1.0, p.r, p.g, p.b);
      sm.material.color.setRGB(p.r / mMax, p.g / mMax, p.b / mMax);
      const uAge = clamp(p.age / Math.max(1e-4, p.maxLife), 0, 1);
      const fadeEnv = p.bellFade ? Math.sin(Math.PI * Math.pow(uAge, 0.72)) : lifeLeft;
      sm.material.opacity = clamp(p.alpha * fadeEnv, 0, 1);
    }
  }

  _collectVisibleInstances() {
    const out = [];
    const visit = (inst) => {
      if (!inst || !inst.visible || !inst.gpuMeshes) return;
      out.push(inst);
      for (const att of inst.attachments.values()) {
        visit(att.instance);
      }
    };
    for (const inst of this.instances) visit(inst);
    return out;
  }

  _updateLightSpaceMatrix() {
    const center = Vec3.lerp(Vec3.create(), this.camera.playerRoot, this.camera.titanRoot, 0.5);
    const sunDir = Vec3.normalize(Vec3.create(), this.activeZone.sunDir);
    const lightEye = Vec3.scaleAndAdd(Vec3.create(), center, sunDir, 14.0);
    Mat4.lookAt(this.lightViewMatrix, lightEye, center, [0, 1, 0]);
    Mat4.ortho(this.lightProjMatrix, -7.5, 7.5, -7.5, 7.5, 1.0, 34.0);
    Mat4.multiply(this.lightViewProjMatrix, this.lightProjMatrix, this.lightViewMatrix);
  }

  _renderShadowPass(drawList) {
    if (!this.shadowsEnabled) return;
    const gl = this.gl;
    this._updateLightSpaceMatrix();

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(this.progShadow);
    gl.uniformMatrix4fv(this.uShadow.u_lightViewProj, false, this.lightViewProjMatrix);

    for (const inst of drawList) {
      if (!inst.castsShadow) continue;
      for (const nd of inst.parsed.nodes) {
        if (nd.mesh == null) continue;
        const gpuMesh = inst.gpuMeshes[nd.mesh];
        const isSkinnedNode = nd.skin != null && inst.parsed.skins.length > 0;
        if (isSkinnedNode) {
          gl.uniformMatrix4fv(this.uShadow.u_model, false, inst.modelMatrix);
          gl.uniformMatrix4fv(this.uShadow["u_jointMatrices[0]"], false, inst.jointMatrices);
        } else {
          Mat4.multiply(this._scratchModel, inst.modelMatrix, inst.nodeWorldMatrices[nd.index]);
          gl.uniformMatrix4fv(this.uShadow.u_model, false, this._scratchModel);
        }
        for (const prim of gpuMesh.primitives) {
          gl.uniform1i(this.uShadow.u_isSkinned, isSkinnedNode && prim.isSkinned ? 1 : 0);
          gl.bindVertexArray(prim.vao);
          if (prim.hasIndices) gl.drawElements(gl.TRIANGLES, prim.indexCount, prim.indexType, 0);
          else gl.drawArrays(gl.TRIANGLES, 0, prim.vertexCount);
        }
      }
    }
    gl.cullFace(gl.BACK);
    gl.bindVertexArray(null);
  }

  _renderSkybox(z) {
    const gl = this.gl;
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(this.progSkybox);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.progSkybox, "u_viewProjNoTrans"), false, this.camera.viewProjNoTransMatrix);
    gl.uniform3fv(gl.getUniformLocation(this.progSkybox, "u_skyZenith"), z.skyZenith);
    gl.uniform3fv(gl.getUniformLocation(this.progSkybox, "u_skyHorizon"), z.skyHorizon);
    gl.uniform3fv(gl.getUniformLocation(this.progSkybox, "u_sunDir"), z.sunDir);
    gl.uniform3fv(gl.getUniformLocation(this.progSkybox, "u_sunColor"), z.sunColor);
    gl.uniform1f(gl.getUniformLocation(this.progSkybox, "u_cloudCover"), z.cloudCover ?? 0.65);
    gl.uniform1f(gl.getUniformLocation(this.progSkybox, "u_time"), this.elapsedTime);
    gl.bindVertexArray(this.skyCube.vao);
    gl.drawArrays(gl.TRIANGLES, 0, this.skyCube.count);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.depthFunc(gl.LESS);
    gl.enable(gl.CULL_FACE);
  }

  _renderPBRPass(drawList, z) {
    const gl = this.gl;
    const u = this.uPBR;
    gl.useProgram(this.progPBR);
    gl.uniformMatrix4fv(u.u_viewProj, false, this.camera.viewProjMatrix);
    gl.uniformMatrix4fv(u.u_lightViewProj, false, this.lightViewProjMatrix);
    gl.uniform3fv(u.u_camPos, this.camera.eye);
    gl.uniform3fv(u.u_sunDir, z.sunDir);
    gl.uniform3fv(u.u_sunColor, z.sunColor);
    gl.uniform3fv(u.u_shadowSkyColor, z.shadowSkyColor);
    gl.uniform3fv(u.u_rimColor, z.rimColor);
    gl.uniform1f(u.u_rimExponent, 3.0);
    gl.uniform3fv(u.u_fogColor, z.fogColor);
    gl.uniform1f(u.u_fogDensity, z.fogDensity);
    gl.uniform1i(u.u_shadowsEnabled, this.shadowsEnabled ? 1 : 0);
    gl.uniform3fv(u.u_flashPos, this.flashPos);
    gl.uniform3fv(u.u_flashColor, this.flashColor);
    gl.uniform3fv(u["u_pointLightPos[0]"], this._pointPosFlat);
    gl.uniform3fv(u["u_pointLightColor[0]"], this._pointColFlat);
    gl.uniform3fv(u["u_actorFootPos[0]"], this._footPosFlat);
    gl.uniform2f(u.u_uvScale, 1.0, 1.0);

    gl.uniform1i(u.u_albedoMap, 0);
    gl.uniform1i(u.u_normalMap, 1);
    gl.uniform1i(u.u_ormMap, 2);
    gl.uniform1i(u.u_emissiveMap, 3);
    gl.uniform1i(u.u_envCubemap, 4);
    gl.uniform1i(u.u_shadowMap, 5);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cubemaps.get(z.id) || this.cubemaps.get("ZONE_A"));
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);

    for (const inst of drawList) {
      gl.uniform1f(u.u_rimStrength, inst.rimStrength);
      gl.uniform4fv(u.u_statusTint, inst.statusTint);
      for (const nd of inst.parsed.nodes) {
        if (nd.mesh == null) continue;
        const gpuMesh = inst.gpuMeshes[nd.mesh];
        const isSkinnedNode = nd.skin != null && inst.parsed.skins.length > 0;
        if (isSkinnedNode) {
          gl.uniformMatrix4fv(u.u_model, false, inst.modelMatrix);
          gl.uniformMatrix4fv(u["u_jointMatrices[0]"], false, inst.jointMatrices);
        } else {
          Mat4.multiply(this._scratchModel, inst.modelMatrix, inst.nodeWorldMatrices[nd.index]);
          gl.uniformMatrix4fv(u.u_model, false, this._scratchModel);
        }
        for (const prim of gpuMesh.primitives) {
          const mat = prim.material;
          if (mat.doubleSided) gl.disable(gl.CULL_FACE);
          else gl.enable(gl.CULL_FACE);
          gl.uniform1i(u.u_isSkinned, isSkinnedNode && prim.isSkinned ? 1 : 0);
          gl.uniform4fv(u.u_baseColorFactor, mat.baseColorFactor);
          gl.uniform2f(u.u_metalRoughFactor, mat.metallicFactor, mat.roughnessFactor);
          gl.uniform3fv(u.u_emissiveFactor, mat.emissiveFactor);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mat.glAlbedo);
          gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, mat.glNormal);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mat.glOrm);
          gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, mat.glEmissive);
          gl.bindVertexArray(prim.vao);
          if (prim.hasIndices) gl.drawElements(gl.TRIANGLES, prim.indexCount, prim.indexType, 0);
          else gl.drawArrays(gl.TRIANGLES, 0, prim.vertexCount);
        }
      }
    }
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
  }

  _renderGodRaysAndHolograms(z) {
    const gl = this.gl;
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (z.godRays) {
      gl.useProgram(this.progGodRay);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progGodRay, "u_viewProj"), false, this.camera.viewProjMatrix);
      gl.uniform4fv(gl.getUniformLocation(this.progGodRay, "u_rayColor"), z.godRayColor);
      gl.uniform1f(gl.getUniformLocation(this.progGodRay, "u_time"), this.elapsedTime);
      const uModel = gl.getUniformLocation(this.progGodRay, "u_model");
      gl.bindVertexArray(this.godRayQuad.vao);
      for (let i = 0; i < 3; i++) {
        Mat4.fromTRS(this._scratchModel, [-2.5 + i * 2.5, 0.2, -3.5 + i * 1.8], [0, 0, -0.26, 0.965], [1.1, 1.0, 1.0]);
        gl.uniformMatrix4fv(uModel, false, this._scratchModel);
        gl.drawArrays(gl.TRIANGLES, 0, this.godRayQuad.count);
      }
    }

    if (this.hologramMode) {
      gl.useProgram(this.progHolo);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.progHolo, "u_viewProj"), false, this.camera.viewProjMatrix);
      gl.uniform3fv(gl.getUniformLocation(this.progHolo, "u_camPos"), this.camera.eye);
      gl.uniform1f(gl.getUniformLocation(this.progHolo, "u_time"), this.elapsedTime);
      const uModel = gl.getUniformLocation(this.progHolo, "u_model");
      const uCol = gl.getUniformLocation(this.progHolo, "u_holoColor");
      gl.bindVertexArray(this.holoSphere.vao);

      const spinY = Math.sin(this.elapsedTime * 0.25);
      const cosY = Math.cos(this.elapsedTime * 0.25);
      Mat4.fromTRS(this._scratchModel, this.hologramOrigin, [0, spinY, 0, cosY], [1.15, 1.15, 1.15]);
      gl.uniformMatrix4fv(uModel, false, this._scratchModel);
      gl.uniform3f(uCol, 0.22, 0.78, 1.0);
      gl.drawElements(gl.TRIANGLES, this.holoSphere.count, gl.UNSIGNED_SHORT, 0);

      if (this.hologramMode === "BEACONS") {
        gl.uniform3f(uCol, 1.0, 0.55, 0.18);
        for (let b = 0; b < 8; b++) {
          const ang = b * 0.785 + this.elapsedTime * 0.5;
          const lat = ((b % 3) - 1) * 0.52;
          Mat4.fromTRS(
            this._scratchModel,
            [this.hologramOrigin[0] + Math.cos(lat) * Math.cos(ang) * 1.18, this.hologramOrigin[1] + Math.sin(lat) * 1.18, this.hologramOrigin[2] + Math.cos(lat) * Math.sin(ang) * 1.18],
            [0, 0, 0, 1],
            [0.065, 0.065, 0.065]
          );
          gl.uniformMatrix4fv(uModel, false, this._scratchModel);
          gl.drawElements(gl.TRIANGLES, this.holoSphere.count, gl.UNSIGNED_SHORT, 0);
        }
      } else if (this.hologramMode === "EARTH_MOON") {
        const orbit = this.elapsedTime * 0.42;
        const mx = this.hologramOrigin[0] + Math.cos(orbit) * 2.15;
        const my = this.hologramOrigin[1] + 0.32 * Math.sin(orbit);
        const mz = this.hologramOrigin[2] + Math.sin(orbit) * 2.15;
        gl.uniform3f(uCol, 0.55, 0.90, 1.0);
        Mat4.fromTRS(this._scratchModel, [mx, my, mz], [0, 0, 0, 1], [0.30, 0.28, 0.30]);
        gl.uniformMatrix4fv(uModel, false, this._scratchModel);
        gl.drawElements(gl.TRIANGLES, this.holoSphere.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
  }

  renderFrame(rawDt) {
    const motionScale = typeof this.getReducedMotionScale === "function" ? this.getReducedMotionScale() : (this._reducedMotionScale ?? 1.0);
    if (motionScale <= 1e-4) {
      this.camera.trauma = 0;
    }
    const camStep = this.camera.update(rawDt);
    if (this.camera.state === CAMERA_STATES.SWORD_CLASH_QTE && motionScale < 0.9999) {
      const clashAmp = 0.008 * (0.6 + this.camera.clashIntensity);
      const cancel = 1.0 - motionScale;
      this.camera.eye[0] -= Math.sin(this.camera.shakeTime * Math.PI * 2 * 28.0) * clashAmp * cancel;
      this.camera.eye[1] -= Math.cos(this.camera.shakeTime * Math.PI * 2 * 31.0) * clashAmp * cancel;
      this.camera._rebuildMatrices();
    }
    const scaledDt = rawDt * camStep.worldTimeScale;
    this.elapsedTime += scaledDt;

    const flashDecay = Math.max(0, 1.0 - rawDt * 24.0);
    Vec3.scale(this.flashColor, this.flashColor, flashDecay);

    this.postFX.magicSlowMo =
      this.camera.state === CAMERA_STATES.MAGIC_RUNE_CANVAS ? 1.0 : Math.max(0, this.postFX.magicSlowMo - rawDt * 5.0);
    this.postFX.update(rawDt);

    if (!camStep.hitstopActive) {
      for (const inst of this.instances) {
        inst.update(scaledDt);
      }
    }

    const effectiveZone = this._updatePointLightsAndContacts();
    this._stepStormLightning(rawDt, effectiveZone.id);
    this._updateShieldBattleDamageVisuals();
    if (!camStep.hitstopActive && scaledDt > 0) {
      this._stepActivePropOpenAnimations(scaledDt);
      this._updateBossEnrageAuraVisuals(scaledDt);
    } else {
      this._updateBossEnrageAuraVisuals(0);
    }

    if (!camStep.hitstopActive) {
      if (effectiveZone.id !== "ZONE_STORE_STORM" && scaledDt > 0) {
        this.vfx.updateAmbientEmbers(scaledDt, effectiveZone.pointLights);
        this.vfx.updateAtmosphericMotes(scaledDt, effectiveZone.id);
        this.vfx.updateRainwaterRipples(scaledDt, effectiveZone.id);
      }
      this.vfx.update(scaledDt, this.elapsedTime);
    }

    if (this.useThreePipeline) {
      this._syncThreeSceneAndRender(effectiveZone, scaledDt, camStep.hitstopActive);
      return camStep;
    }

    const drawList = this._collectVisibleInstances();
    const isStorePortrait = effectiveZone.id === "ZONE_STORE_STORM";
    const filteredDraws = isStorePortrait
      ? drawList.filter((inst) => inst.parsed.skins.length > 0 || !this.instances.has(inst))
      : drawList;

    this._renderShadowPass(filteredDraws);
    this.postFX.beginScenePass();
    this._renderSkybox(effectiveZone);
    this._renderPBRPass(filteredDraws, effectiveZone);
    this._renderGodRaysAndHolograms(effectiveZone);
    this.vfx.render(this.camera.viewProjMatrix, this.camera.camRight, this.camera.camUp, this.elapsedTime);
    this.postFX.resolveAndComposite();

    return camStep;
  }
}
