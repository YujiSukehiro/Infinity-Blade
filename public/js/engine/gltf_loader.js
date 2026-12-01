/**
 * V3 Spec-Compliant Binary glTF 2.0 (`.glb`) Loader, 128-Joint (`humanoid_ue5` + 24-Bone)
 * Skin Evaluator, Dynamic Socket Resolver & Bind-Delta Shared Animation Retargeter (`gltf_loader.js`)
 *
 * Supports:
 *  - Up to `MAX_SKIN_JOINTS = 128` joints (`forge-v2` 52–68 bone 30-finger `humanoid_ue5` rigs
 *    AND legacy 24-bone rigs)
 *  - Dynamic socket resolution across injected mount nodes (`WeaponMount.R`, `ShieldMount.L`,
 *    `Head`, `Chest`) and native `humanoid_ue5` bones (`hand_r`, `lowerarm_l`, `head`, `spine_03`,
 *    `upperarm_l`, `spine_02`, `pelvis`, `calf_l`)
 *  - Shared `forge_shared_clips.glb` animation bank binding with world-space bind-pose quaternion
 *    delta retargeting (`W_dst(t) = (W_src(t) * inv(W_src_bind)) * W_dst_bind`), always preferring
 *    character-embedded clips first!
 */

import { Mat4, Quat, Vec3, clamp, intersectRayAABB, closestPointSegmentAABB } from "./math.js";
import { MAX_SKIN_JOINTS } from "./pbr_shaders.js";
import { deviceAssetStore } from "./device_asset_store.js";

export { intersectRayAABB, closestPointSegmentAABB };

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const TYPE_COMPONENTS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

const COMPONENT_ARRAY = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};

export const BONE_INDEX = {
  ROOT: 0,
  HIPS: 1,
  SPINE: 2,
  CHEST: 3,
  NECK: 4,
  HEAD: 5,
  CLAVICLE_L: 6,
  UPPER_ARM_L: 7,
  FORE_ARM_L: 8,
  HAND_L: 9,
  SHIELD_MOUNT_L: 10,
  CLAVICLE_R: 11,
  UPPER_ARM_R: 12,
  FORE_ARM_R: 13,
  HAND_R: 14,
  WEAPON_MOUNT_R: 15,
  THIGH_L: 16,
  SHIN_L: 17,
  FOOT_L: 18,
  TOE_L: 19,
  THIGH_R: 20,
  SHIN_R: 21,
  FOOT_R: 22,
  TOE_R: 23,
};

export const STAB_SOCKET_BONES = {
  head: BONE_INDEX.HEAD,             // 5
  chest: BONE_INDEX.CHEST,           // 3
  left_shoulder: BONE_INDEX.CLAVICLE_L,  // 6
  right_rib: BONE_INDEX.UPPER_ARM_R,     // 12
  stomach: BONE_INDEX.SPINE,             // 2
  left_knee: BONE_INDEX.SHIN_L,          // 17
};

/**
 * Priority-ordered node name aliases covering injected socket nodes (`WeaponMount.R`, etc.),
 * `forge-v2` `humanoid_ue5` 59-bone rigs (`hand_r`, `lowerarm_l`, `spine_03`, etc.),
 * and legacy 24-bone rigs (`Hand.R`, `ForeArm.L`, `Chest`, etc.).
 */
export const BONE_NAME_ALIASES = {
  weapon: ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"],
  WeaponMountR: ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"],
  "WeaponMount.R": ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"],
  shield: ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"],
  ShieldMountL: ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"],
  "ShieldMount.L": ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"],
  offhand: ["OffhandMountL", "OffhandMount.L", "ShieldMountL", "ShieldMount.L", "hand_l", "Hand.L", "lowerarm_l"],
  OffhandMountL: ["OffhandMountL", "OffhandMount.L", "ShieldMountL", "ShieldMount.L", "hand_l", "Hand.L", "lowerarm_l"],
  "OffhandMount.L": ["OffhandMountL", "OffhandMount.L", "ShieldMountL", "ShieldMount.L", "hand_l", "Hand.L", "lowerarm_l"],
  helmet: ["HeadMount", "Head", "head"],
  HeadMount: ["HeadMount", "Head", "head"],
  Head: ["HeadMount", "Head", "head"],
  head: ["head", "Head", "HeadMount"],
  Chest: ["ChestMount", "Chest", "spine_03", "spine_02"],
  ChestMount: ["ChestMount", "Chest", "spine_03", "spine_02"],
  chest: ["spine_03", "Chest", "ChestMount", "spine_02"],
  left_shoulder: ["upperarm_l", "Clavicle.L", "clavicle_l", "UpperArm.L"],
  "Clavicle.L": ["Clavicle.L", "clavicle_l", "upperarm_l"],
  right_rib: ["spine_02", "UpperArm.R", "upperarm_r", "Chest"],
  "UpperArm.R": ["UpperArm.R", "upperarm_r", "spine_02"],
  stomach: ["pelvis", "Spine", "spine_01", "Hips"],
  Spine: ["Spine", "spine_01", "pelvis"],
  left_knee: ["calf_l", "Shin.L"],
  "Shin.L": ["Shin.L", "calf_l"],
  Hips: ["Hips", "pelvis"],
  pelvis: ["pelvis", "Hips"],
  Root: ["Root", "root"],
  root: ["root", "Root"],
};

const BONE_INDEX_TO_KEY = {
  [BONE_INDEX.ROOT]: "Root",
  [BONE_INDEX.HIPS]: "Hips",
  [BONE_INDEX.SPINE]: "stomach",
  [BONE_INDEX.CHEST]: "chest",
  [BONE_INDEX.HEAD]: "head",
  [BONE_INDEX.CLAVICLE_L]: "left_shoulder",
  [BONE_INDEX.SHIELD_MOUNT_L]: "ShieldMount.L",
  [BONE_INDEX.UPPER_ARM_R]: "right_rib",
  [BONE_INDEX.WEAPON_MOUNT_R]: "WeaponMount.R",
  [BONE_INDEX.SHIN_L]: "left_knee",
};

/**
 * Canonical fallback animation clip aliases mapping IB1 gameplay clip names <-> Kimodo `forge-v2` clip names.
 */
export const CLIP_FALLBACK_ALIASES = {
  Idle_Combat: ["sns_carry", "idle_combat", "idle_menace", "gs_carry", "idle"],
  Idle_Exploration: ["idle_combat", "idle", "sns_carry"],
  Idle_Store_Portrait: ["Idle_Store_Portrait", "Idle_Exploration", "idle_marshal_stand", "idle_relaxed", "idle_combat"],
  Walk_Exploration: ["walk", "walk_stalk", "sns_walk"],
  Intro_Taunt: ["intro_roar_unveil", "talk_emphatic", "idle_menace", "sns_carry"],
  Slash_L2R: ["sns_light_1", "attack_swing", "combo_chain_1", "clv_light_1", "gs_light_1"],
  Slash_R2L: ["sns_light_2", "combo_chain_2", "clv_light_2", "gs_light_2", "attack_swing"],
  Slash_U2D: ["sns_heavy", "heavy_unblockable_crush", "gs_heavy", "clv_heavy", "attack_swing"],
  Slash_D2U: ["sns_light_3", "clv_light_3", "gs_light_3", "attack_swing"],
  Slash_UL2DR: ["sns_light_1", "clv_light_1", "attack_swing"],
  Slash_UR2DL: ["sns_light_2", "clv_light_2", "attack_swing"],
  Slash_DL2UR: ["sns_light_3", "clv_light_3", "attack_swing"],
  Slash_DR2UL: ["clv_light_4", "sns_light_2", "attack_swing"],
  Slash_Diag_UL2DR: ["Slash_UL2DR", "sns_light_1", "attack_swing"],
  Slash_Diag_UR2DL: ["Slash_UR2DL", "sns_light_2", "attack_swing"],
  Slash_Diag_DL2UR: ["Slash_DL2UR", "sns_light_3", "attack_swing"],
  Slash_Diag_DR2UL: ["Slash_DR2UL", "clv_light_4", "sns_light_2"],
  Combo_Finish_Heavy: ["combo_chain_finisher", "sns_heavy", "gs_jump_slam", "bind_win_cut"],
  Combo_Finish_Huge: ["Combo_Finish_Huge", "Combo_Finish_Heavy", "combo_chain_finisher", "sns_heavy"],
  Combo_Finish_Mega: ["Combo_Finish_Mega", "Combo_Finish_Heavy", "sab_roll_attack", "combo_chain_finisher"],
  Combo_Finish_Ultra: ["Combo_Finish_Ultra", "Combo_Finish_Heavy", "sns_roll_attack", "gs_jump_slam"],
  Stab_Thrust: ["bind_win_cut", "sns_heavy", "sns_light_3"],
  Super_Activation: ["skill_sovereign_wrath", "gs_jump_slam", "sns_heavy"],
  Super_Strike: ["Super_Strike", "Super_Activation", "skill_sovereign_wrath", "gs_jump_slam"],
  Dodge_Left: ["strafe_left", "dodge_step_side", "bind_evade_spin"],
  Dodge_Right: ["strafe_right", "dodge_step_side", "bind_evade_spin"],
  Block_Idle: ["guard_loop", "sns_carry"],
  Block_Impact: ["guard_hit_heavy", "guard_hit_light", "guard_loop", "hit_flinch_front"],
  Block_Impact_Light: ["guard_hit_light", "Block_Impact", "guard_hit_heavy", "guard_loop"],
  Shield_Break_Stagger: ["guard_break_stagger", "posture_broken_kneel", "hit_flinch_front"],
  Parry_Deflect: ["parry_deflect_high", "bind_win_deflect", "sns_light_1"],
  Parry_Left: ["parry_deflect_left", "Parry_Deflect", "parry_deflect_high", "bind_win_deflect"],
  Parry_Right: ["parry_deflect_right", "Parry_Deflect", "parry_deflect_high", "bind_win_deflect"],
  Dizzy_Stun_Open: ["posture_broken_kneel", "guard_break_stagger"],
  Parry_Staggered_Open: ["guard_break_stagger", "posture_broken_kneel"],
  Blade_Clash_Loop: ["bind_lock_loop", "bind_clash_strain"],
  Magic_Cast_Rune: ["talk_emphatic", "skill_sovereign_wrath"],
  Hit_React: ["hit_flinch_front", "guard_hit_heavy"],
  Hit_React_Light: ["hit_flinch_front", "Hit_React"],
  Hit_React_Heavy: ["guard_break_stagger", "hit_flinch_front", "Hit_React"],
  Stepback_Retreat: ["dodge_step_back", "strafe_back", "Dodge_Left", "Idle_Combat"],
  Attack_Shield_Bash: ["shield_bash", "guard_hit_heavy", "Slash_L2R"],
  Attack_Kick_Roundhouse: ["kick_roundhouse", "Slash_D2U", "Slash_L2R"],
  Giant_Foot_Stomp: ["foot_stomp", "aoe_signature_cataclysm", "Slash_U2D"],
  Attack_Punch_Backhand: ["punch_backhand", "Slash_R2L", "Slash_L2R"],
  GodKing_Infinity_Flurry: ["combo_chain_finisher", "Combo_Finish_Heavy", "Slash_U2D"],
  Giant_Pillar_Sweep: ["heavy_unblockable_crush", "Combo_Finish_Heavy", "Slash_L2R"],
  Dual_Cross_Scissor: ["Combo_Finish_Heavy", "Slash_UL2DR", "Slash_L2R"],
  Draw_Unsheathe: ["Draw_Unsheathe", "Intro_Taunt", "sns_carry", "Idle_Combat"],
  Sheathe_Stow: ["Sheathe_Stow", "Idle_Exploration", "idle_combat", "sns_carry"],
  Equip_Weapon_Flourish: ["Equip_Weapon_Flourish", "skill_counter_stance", "parry_deflect_high", "Parry_Deflect", "Idle_Store_Portrait"],
  Equip_Shield_Brace: ["Equip_Shield_Brace", "guard_loop", "Block_Idle", "Idle_Store_Portrait"],
  Equip_Armor_Flex: ["Equip_Armor_Flex", "idle_marshal_stand", "Intro_Taunt", "Idle_Store_Portrait"],
  Equip_Helm_Check: ["Equip_Helm_Check", "talk_nod_listen", "Idle_Store_Portrait"],
  Equip_Ring_Check: ["Equip_Ring_Check", "talk_explain", "Magic_Cast_Rune", "Idle_Store_Portrait"],
  Use_Potion_Drink: ["Use_Potion_Drink", "drink_flask", "talk_nod_listen", "Idle_Store_Portrait"],
  Death_Collapse: ["death_sovereign_collapse", "death_collapse"],
};

function quatConjugate(out, q) {
  out[0] = -q[0];
  out[1] = -q[1];
  out[2] = -q[2];
  out[3] = q[3];
  return out;
}

function computeRestWorldTransforms(nodes) {
  const n = nodes.length;
  const worldRot = Array.from({ length: n }, () => Quat.create(0, 0, 0, 1));
  const worldMat = Array.from({ length: n }, () => Mat4.create());
  const done = new Uint8Array(n);

  const evalNode = (i) => {
    if (done[i]) return;
    const nd = nodes[i];
    const localM = nd.matrix ? new Float32Array(nd.matrix) : Mat4.fromTRS(Mat4.create(), nd.translation, nd.rotation, nd.scale);
    if (nd.parent >= 0 && nodes[nd.parent]) {
      evalNode(nd.parent);
      Mat4.multiply(worldMat[i], worldMat[nd.parent], localM);
      Quat.multiply(worldRot[i], worldRot[nd.parent], nd.rotation);
      Quat.normalize(worldRot[i], worldRot[i]);
    } else {
      Mat4.copy(worldMat[i], localM);
      Quat.copy(worldRot[i], nd.rotation);
      Quat.normalize(worldRot[i], worldRot[i]);
    }
    done[i] = 1;
  };
  for (let i = 0; i < n; i++) evalNode(i);
  return { worldRot, worldMat };
}

function readAccessorTyped(json, binBuffer, accessorIndex) {
  const acc = json.accessors[accessorIndex];
  const bv = json.bufferViews[acc.bufferView];
  const TypedCtor = COMPONENT_ARRAY[acc.componentType];
  if (!TypedCtor) {
    throw new Error(`Unsupported glTF componentType: ${acc.componentType}`);
  }
  const numComp = TYPE_COMPONENTS[acc.type];
  const elemBytes = TypedCtor.BYTES_PER_ELEMENT;
  const itemBytes = elemBytes * numComp;
  const stride = bv.byteStride || itemBytes;
  const baseOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const totalCount = acc.count * numComp;

  if (stride === itemBytes && baseOffset % elemBytes === 0) {
    return new TypedCtor(binBuffer, baseOffset, totalCount);
  }
  const out = new TypedCtor(totalCount);
  const dv = new DataView(binBuffer);
  for (let i = 0; i < acc.count; i++) {
    const rowOff = baseOffset + i * stride;
    for (let c = 0; c < numComp; c++) {
      const off = rowOff + c * elemBytes;
      if (acc.componentType === 5126) out[i * numComp + c] = dv.getFloat32(off, true);
      else if (acc.componentType === 5125) out[i * numComp + c] = dv.getUint32(off, true);
      else if (acc.componentType === 5123) out[i * numComp + c] = dv.getUint16(off, true);
      else if (acc.componentType === 5122) out[i * numComp + c] = dv.getInt16(off, true);
      else if (acc.componentType === 5121) out[i * numComp + c] = dv.getUint8(off);
      else if (acc.componentType === 5120) out[i * numComp + c] = dv.getInt8(off);
    }
  }
  return out;
}

function generateFlatTangents(positions, normals) {
  const vCount = positions.length / 3;
  const out = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const nx = normals ? normals[i * 3] : 0;
    const ny = normals ? normals[i * 3 + 1] : 1;
    const nz = normals ? normals[i * 3 + 2] : 0;
    let ux = 0, uy = 1, uz = 0;
    if (Math.abs(ny) > 0.98) { ux = 1; uy = 0; uz = 0; }
    const tx = uy * nz - uz * ny;
    const ty = uz * nx - ux * nz;
    const tz = ux * ny - uy * nx;
    const len = Math.hypot(tx, ty, tz) || 1.0;
    out[i * 4] = tx / len;
    out[i * 4 + 1] = ty / len;
    out[i * 4 + 2] = tz / len;
    out[i * 4 + 3] = 1.0;
  }
  return out;
}

/**
 * Pure CPU parser for binary `.glb` ArrayBuffers (supports up to `MAX_SKIN_JOINTS = 128` bones).
 */
export function parseGLB(arrayBuffer, baseUrl = "") {
  const buf = arrayBuffer instanceof Uint8Array
    ? arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength)
    : arrayBuffer;
  const dv = new DataView(buf);
  if (buf.byteLength < 12 || dv.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error("Invalid GLB header magic");
  }
  const version = dv.getUint32(4, true);
  if (version !== 2) {
    throw new Error(`Unsupported GLB version: ${version}`);
  }

  let offset = 12;
  let json = null;
  let binChunk = null;

  while (offset + 8 <= buf.byteLength) {
    const chunkLength = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const chunkStart = offset + 8;
    if (chunkType === CHUNK_JSON) {
      const txt = new TextDecoder("utf-8").decode(new Uint8Array(buf, chunkStart, chunkLength));
      json = JSON.parse(txt);
    } else if (chunkType === CHUNK_BIN) {
      binChunk = buf.slice(chunkStart, chunkStart + chunkLength);
    }
    offset = chunkStart + chunkLength;
  }
  if (!json) throw new Error("GLB missing JSON chunk");
  if (!binChunk) binChunk = new ArrayBuffer(0);

  const nodes = (json.nodes || []).map((nd, idx) => ({
    index: idx,
    name: nd.name || `node_${idx}`,
    children: nd.children ? [...nd.children] : [],
    mesh: nd.mesh ?? null,
    skin: nd.skin ?? null,
    translation: new Float32Array(nd.translation || [0, 0, 0]),
    rotation: new Float32Array(nd.rotation || [0, 0, 0, 1]),
    scale: new Float32Array(nd.scale || [1, 1, 1]),
    matrix: nd.matrix ? new Float32Array(nd.matrix) : null,
    parent: -1,
  }));
  for (const nd of nodes) {
    for (const c of nd.children) {
      if (nodes[c]) nodes[c].parent = nd.index;
    }
  }

  const restPose = computeRestWorldTransforms(nodes);

  const images = (json.images || []).map((img) => {
    if (img.bufferView != null) {
      const bv = json.bufferViews[img.bufferView];
      const bytes = new Uint8Array(binChunk, bv.byteOffset || 0, bv.byteLength);
      return { mimeType: img.mimeType || "image/png", bytes, uri: null };
    }
    return { mimeType: img.mimeType || "image/webp", bytes: null, uri: img.uri ? (baseUrl + img.uri) : null };
  });

  const textures = (json.textures || []).map((t) => ({ source: t.source ?? null }));

  const materials = (json.materials || []).map((m, idx) => {
    const pbr = m.pbrMetallicRoughness || {};
    return {
      name: m.name || `mat_${idx}`,
      baseColorFactor: new Float32Array(pbr.baseColorFactor || [1, 1, 1, 1]),
      metallicFactor: pbr.metallicFactor ?? 1.0,
      roughnessFactor: pbr.roughnessFactor ?? 1.0,
      emissiveFactor: new Float32Array(m.emissiveFactor || [0, 0, 0]),
      baseColorTex: pbr.baseColorTexture ? textures[pbr.baseColorTexture.index]?.source ?? null : null,
      ormTex: pbr.metallicRoughnessTexture ? textures[pbr.metallicRoughnessTexture.index]?.source ?? null : null,
      normalTex: m.normalTexture ? textures[m.normalTexture.index]?.source ?? null : null,
      emissiveTex: m.emissiveTexture ? textures[m.emissiveTexture.index]?.source ?? null : null,
      doubleSided: Boolean(m.doubleSided),
    };
  });

  const boundsMin = new Float32Array([Infinity, Infinity, Infinity]);
  const boundsMax = new Float32Array([-Infinity, -Infinity, -Infinity]);

  const meshes = (json.meshes || []).map((mesh, mIdx) => {
    const primitives = (mesh.primitives || []).map((prim) => {
      const a = prim.attributes;
      const positions = readAccessorTyped(json, binChunk, a.POSITION);
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] < boundsMin[0]) boundsMin[0] = positions[i];
        if (positions[i + 1] < boundsMin[1]) boundsMin[1] = positions[i + 1];
        if (positions[i + 2] < boundsMin[2]) boundsMin[2] = positions[i + 2];
        if (positions[i] > boundsMax[0]) boundsMax[0] = positions[i];
        if (positions[i + 1] > boundsMax[1]) boundsMax[1] = positions[i + 1];
        if (positions[i + 2] > boundsMax[2]) boundsMax[2] = positions[i + 2];
      }
      const normals = a.NORMAL != null ? readAccessorTyped(json, binChunk, a.NORMAL) : null;
      const uvs = a.TEXCOORD_0 != null
        ? readAccessorTyped(json, binChunk, a.TEXCOORD_0)
        : new Float32Array((positions.length / 3) * 2);
      const indices = prim.indices != null ? readAccessorTyped(json, binChunk, prim.indices) : null;
      const tangents = a.TANGENT != null
        ? readAccessorTyped(json, binChunk, a.TANGENT)
        : generateFlatTangents(positions, normals);

      let joints = null;
      let weights = null;
      if (a.JOINTS_0 != null && a.WEIGHTS_0 != null) {
        const rawJ = readAccessorTyped(json, binChunk, a.JOINTS_0);
        // Upload as Uint16Array if >255 joints or Uint8Array for <=255 (`MAX_SKIN_JOINTS = 128` fits in Uint8Array!)
        joints = rawJ instanceof Uint8Array ? rawJ : new Uint8Array(rawJ);
        const rawW = readAccessorTyped(json, binChunk, a.WEIGHTS_0);
        if (rawW instanceof Float32Array) {
          weights = rawW;
        } else {
          weights = new Float32Array(rawW.length);
          const div = rawW instanceof Uint8Array ? 255.0 : 65535.0;
          for (let i = 0; i < rawW.length; i++) weights[i] = rawW[i] / div;
        }
      }

      return {
        positions,
        normals: normals || new Float32Array(positions.length),
        tangents,
        uvs,
        joints,
        weights,
        indices,
        vertexCount: positions.length / 3,
        indexCount: indices ? indices.length : positions.length / 3,
        materialIndex: prim.material ?? 0,
      };
    });
    return { name: mesh.name || `mesh_${mIdx}`, primitives };
  });

  const skins = (json.skins || []).map((sk, sIdx) => {
    const joints = sk.joints.slice(0, MAX_SKIN_JOINTS);
    let ibms = null;
    if (sk.inverseBindMatrices != null) {
      ibms = readAccessorTyped(json, binChunk, sk.inverseBindMatrices);
    } else {
      ibms = new Float32Array(joints.length * 16);
      for (let i = 0; i < joints.length; i++) {
        ibms[i * 16] = 1; ibms[i * 16 + 5] = 1; ibms[i * 16 + 10] = 1; ibms[i * 16 + 15] = 1;
      }
    }
    return {
      name: sk.name || `skin_${sIdx}`,
      joints,
      inverseBindMatrices: ibms,
    };
  });

  const animations = (json.animations || []).map((anim, aIdx) => {
    const samplers = (anim.samplers || []).map((s) => ({
      input: readAccessorTyped(json, binChunk, s.input),
      output: readAccessorTyped(json, binChunk, s.output),
      interpolation: s.interpolation || "LINEAR",
    }));
    let duration = 0;
    for (const s of samplers) {
      if (s.input.length > 0 && s.input[s.input.length - 1] > duration) {
        duration = s.input[s.input.length - 1];
      }
    }
    const channels = (anim.channels || [])
      .filter((ch) => ch.target && ch.target.node != null)
      .map((ch) => ({
        samplerIndex: ch.sampler,
        targetNode: ch.target.node,
        targetNodeName: nodes[ch.target.node]?.name || null,
        path: ch.target.path,
      }));
    return {
      name: anim.name || `anim_${aIdx}`,
      duration: Math.max(duration, 0.001),
      samplers,
      channels,
    };
  });

  if (!Number.isFinite(boundsMin[0])) {
    boundsMin.set([-0.5, 0, -0.5]);
    boundsMax.set([0.5, 1.8, 0.5]);
  }

  return {
    nodes,
    restWorldRotations: restPose.worldRot,
    restWorldMatrices: restPose.worldMat,
    meshes,
    materials,
    images,
    skins,
    animations,
    boundsMin,
    boundsMax,
  };
}

/**
 * Retargets a shared `humanoid_ue5` animation clip from `sharedParsed` (`forge_shared_clips.glb`)
 * onto `targetParsed` using world-space bind-pose quaternion deltas:
 *   `W_dst(t)[b] = (W_src(t)[b] * inv(W_src_bind[b])) * W_dst_bind[b]`
 *   `q_dst_local(t)[b] = inv(W_dst(t)[parent(b)]) * W_dst(t)[b]`
 * Preserves `targetParsed`'s limb bone lengths and scales `pelvis` hip displacement proportionally.
 */
export function retargetSharedClipToParsed(srcAnim, sharedParsed, targetParsed) {
  const dstNameMap = new Map();
  for (const nd of targetParsed.nodes) dstNameMap.set(nd.name, nd.index);

  const srcNodes = sharedParsed.nodes;
  const dstNodes = targetParsed.nodes;
  if (!srcNodes.length || !dstNodes.length) return null;

  // Ensure both parsed structures have restWorldRotations
  const srcRest = sharedParsed.restWorldRotations
    ? { worldRot: sharedParsed.restWorldRotations }
    : computeRestWorldTransforms(srcNodes);
  const dstRest = targetParsed.restWorldRotations
    ? { worldRot: targetParsed.restWorldRotations }
    : computeRestWorldTransforms(dstNodes);

  // Collect union sample timeline from first rotation sampler (Kimodo clips use uniform 30fps timelines)
  let refTimes = null;
  for (const s of srcAnim.samplers) {
    if (!refTimes || s.input.length > refTimes.length) refTimes = s.input;
  }
  if (!refTimes || refTimes.length === 0) return null;
  const nFrames = refTimes.length;

  // Map src channels by (srcNodeIndex, path)
  const rotChanBySrcNode = new Map();
  let pelvisTransChan = null;
  const srcPelvisIdx = srcNodes.findIndex((n) => n.name === "pelvis" || n.name === "Hips");
  const dstPelvisIdx = dstNameMap.get("pelvis") ?? dstNameMap.get("Hips") ?? -1;

  for (const ch of srcAnim.channels) {
    if (ch.path === "rotation") rotChanBySrcNode.set(ch.targetNode, ch);
    else if (ch.path === "translation" && ch.targetNode === srcPelvisIdx) pelvisTransChan = ch;
  }

  const sampleQuatAt = (samp, t, out) => {
    const times = samp.input;
    const vals = samp.output;
    const nk = times.length;
    if (nk === 1 || t <= times[0]) {
      out[0] = vals[0]; out[1] = vals[1]; out[2] = vals[2]; out[3] = vals[3];
      return out;
    }
    if (t >= times[nk - 1]) {
      const o = (nk - 1) * 4;
      out[0] = vals[o]; out[1] = vals[o + 1]; out[2] = vals[o + 2]; out[3] = vals[o + 3];
      return out;
    }
    let lo = 0, hi = nk - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid; else hi = mid;
    }
    const a = clamp((t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]), 0, 1);
    return Quat.slerp(out, vals.subarray(lo * 4, lo * 4 + 4), vals.subarray(hi * 4, hi * 4 + 4), a);
  };

  const sampleVec3At = (samp, t, out) => {
    const times = samp.input;
    const vals = samp.output;
    const nk = times.length;
    if (nk === 1 || t <= times[0]) {
      out[0] = vals[0]; out[1] = vals[1]; out[2] = vals[2];
      return out;
    }
    if (t >= times[nk - 1]) {
      const o = (nk - 1) * 3;
      out[0] = vals[o]; out[1] = vals[o + 1]; out[2] = vals[o + 2];
      return out;
    }
    let lo = 0, hi = nk - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t) lo = mid; else hi = mid;
    }
    const a = clamp((t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]), 0, 1);
    const o0 = lo * 3, o1 = hi * 3;
    out[0] = vals[o0] + (vals[o1] - vals[o0]) * a;
    out[1] = vals[o0 + 1] + (vals[o1 + 1] - vals[o0 + 1]) * a;
    out[2] = vals[o0 + 2] + (vals[o1 + 2] - vals[o0 + 2]) * a;
    return out;
  };

  // Pre-allocate retargeted output buffers per matched bone
  const matchedBones = [];
  for (let si = 0; si < srcNodes.length; si++) {
    const bName = srcNodes[si].name;
    const di = dstNameMap.get(bName);
    if (di != null && rotChanBySrcNode.has(si)) {
      matchedBones.push({ si, di, bName, outRots: new Float32Array(nFrames * 4) });
    }
  }
  if (matchedBones.length === 0) return null;

  const srcWorldT = Array.from({ length: srcNodes.length }, () => Quat.create());
  const dstWorldT = Array.from({ length: dstNodes.length }, () => Quat.create());
  const srcDone = new Uint8Array(srcNodes.length);
  const dstDone = new Uint8Array(dstNodes.length);
  const qTmp1 = Quat.create();
  const qTmp2 = Quat.create();
  const qInvBind = Quat.create();
  const srcByDst = new Int32Array(dstNodes.length).fill(-1);
  for (let si = 0; si < srcNodes.length; si++) {
    const di = dstNameMap.get(srcNodes[si].name);
    if (di != null) srcByDst[di] = si;
  }

  for (let f = 0; f < nFrames; f++) {
    const t = refTimes[f];
    srcDone.fill(0);
    dstDone.fill(0);

    const evalSrcW = (si) => {
      if (srcDone[si]) return srcWorldT[si];
      const rch = rotChanBySrcNode.get(si);
      const qLoc = rch ? sampleQuatAt(srcAnim.samplers[rch.samplerIndex], t, qTmp1) : srcNodes[si].rotation;
      const p = srcNodes[si].parent;
      if (p >= 0) {
        Quat.multiply(srcWorldT[si], evalSrcW(p), qLoc);
      } else {
        Quat.copy(srcWorldT[si], qLoc);
      }
      Quat.normalize(srcWorldT[si], srcWorldT[si]);
      srcDone[si] = 1;
      return srcWorldT[si];
    };

    const evalDstW = (di) => {
      if (dstDone[di]) return dstWorldT[di];
      const si = srcByDst[di];
      if (si >= 0) {
        const ws = evalSrcW(si);
        quatConjugate(qInvBind, srcRest.worldRot[si]);
        Quat.multiply(qTmp2, ws, qInvBind); // DeltaW = W_src(t) * inv(W_src_bind)
        Quat.multiply(dstWorldT[di], qTmp2, dstRest.worldRot[di]);
        Quat.normalize(dstWorldT[di], dstWorldT[di]);
      } else {
        const p = dstNodes[di].parent;
        if (p >= 0) Quat.multiply(dstWorldT[di], evalDstW(p), dstNodes[di].rotation);
        else Quat.copy(dstWorldT[di], dstNodes[di].rotation);
        Quat.normalize(dstWorldT[di], dstWorldT[di]);
      }
      dstDone[di] = 1;
      return dstWorldT[di];
    };

    for (const mb of matchedBones) {
      const wd = evalDstW(mb.di);
      const p = dstNodes[mb.di].parent;
      let qLocal;
      if (p >= 0) {
        const wp = evalDstW(p);
        quatConjugate(qInvBind, wp);
        qLocal = Quat.multiply(qTmp2, qInvBind, wd);
      } else {
        qLocal = wd;
      }
      Quat.normalize(qLocal, qLocal);
      mb.outRots.set(qLocal, f * 4);
    }
  }

  const newSamplers = [];
  const newChannels = [];
  const sharedTimes = new Float32Array(refTimes);

  for (const mb of matchedBones) {
    const sIdx = newSamplers.length;
    newSamplers.push({ input: sharedTimes, output: mb.outRots, interpolation: "LINEAR" });
    newChannels.push({
      samplerIndex: sIdx,
      targetNode: mb.di,
      targetNodeName: mb.bName,
      path: "rotation",
    });
  }

  // Retarget vertical pelvis bounce proportionally while locking X/Z root-motion drift to 0 on non-locomotion clips!
  if (pelvisTransChan && srcPelvisIdx >= 0 && dstPelvisIdx >= 0) {
    const isLocomotion = /walk|run|jog|sprint/i.test(srcAnim.name || "");
    const srcBindPelvis = srcNodes[srcPelvisIdx].translation;
    const dstBindPelvis = dstNodes[dstPelvisIdx].translation;
    const scaleY = Math.abs(srcBindPelvis[1]) > 0.05 ? dstBindPelvis[1] / srcBindPelvis[1] : 1.0;
    const outPelvisT = new Float32Array(nFrames * 3);
    const vTmp = Vec3.create();
    const pSamp = srcAnim.samplers[pelvisTransChan.samplerIndex];
    for (let f = 0; f < nFrames; f++) {
      sampleVec3At(pSamp, sharedTimes[f], vTmp);
      outPelvisT[f * 3] = isLocomotion
        ? dstBindPelvis[0] + clamp((vTmp[0] - srcBindPelvis[0]) * scaleY, -0.22, 0.22)
        : dstBindPelvis[0];
      outPelvisT[f * 3 + 1] = Math.max(0.15 * scaleY, dstBindPelvis[1] + (vTmp[1] - srcBindPelvis[1]) * scaleY);
      outPelvisT[f * 3 + 2] = isLocomotion
        ? dstBindPelvis[2] + clamp((vTmp[2] - srcBindPelvis[2]) * scaleY, -0.22, 0.22)
        : dstBindPelvis[2];
    }
    const sIdx = newSamplers.length;
    newSamplers.push({ input: sharedTimes, output: outPelvisT, interpolation: "LINEAR" });
    newChannels.push({
      samplerIndex: sIdx,
      targetNode: dstPelvisIdx,
      targetNodeName: dstNodes[dstPelvisIdx].name,
      path: "translation",
    });
  }

  return {
    name: srcAnim.name,
    duration: srcAnim.duration,
    samplers: newSamplers,
    channels: newChannels,
  };
}

export async function fetchAndParseGLB(url) {
  const slashIdx = url.lastIndexOf("/");
  const baseUrl = slashIdx >= 0 ? url.slice(0, slashIdx + 1) : "";
  const buf = await deviceAssetStore.fetchArrayBuffer(url);
  return parseGLB(buf, baseUrl);
}

/**
 * Uploads a parsed GLB's meshes & embedded/URI textures to WebGL2 VAOs & textures.
 */
export async function uploadParsedGLB(gl, parsed, fallbackTextures) {
  const gpuImages = await Promise.all(
    parsed.images.map(async (img) => {
      let bitmap = null;
      if (typeof createImageBitmap === "function") {
        if (img.bytes) {
          bitmap = await createImageBitmap(new Blob([img.bytes], { type: img.mimeType }));
        } else if (img.uri) {
          const r = await fetch(img.uri);
          if (r.ok) bitmap = await createImageBitmap(await r.blob());
        }
      }
      return bitmap;
    })
  );

  function createTexFromBitmap(bitmap, srgb) {
    if (!bitmap) return null;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFmt = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  const gpuMaterials = parsed.materials.map((m) => ({
    ...m,
    glAlbedo: m.baseColorTex != null ? (createTexFromBitmap(gpuImages[m.baseColorTex], true) || fallbackTextures.white) : fallbackTextures.white,
    glOrm: m.ormTex != null ? (createTexFromBitmap(gpuImages[m.ormTex], false) || fallbackTextures.orm) : fallbackTextures.orm,
    glNormal: m.normalTex != null ? (createTexFromBitmap(gpuImages[m.normalTex], false) || fallbackTextures.normal) : fallbackTextures.normal,
    glEmissive: m.emissiveTex != null ? (createTexFromBitmap(gpuImages[m.emissiveTex], true) || fallbackTextures.white) : fallbackTextures.white,
  }));

  if (gpuMaterials.length === 0) {
    gpuMaterials.push({
      name: "default",
      baseColorFactor: new Float32Array([0.8, 0.82, 0.86, 1.0]),
      metallicFactor: 0.85,
      roughnessFactor: 0.28,
      emissiveFactor: new Float32Array([0, 0, 0]),
      doubleSided: false,
      glAlbedo: fallbackTextures.white,
      glOrm: fallbackTextures.orm,
      glNormal: fallbackTextures.normal,
      glEmissive: fallbackTextures.black,
    });
  }

  const gpuMeshes = parsed.meshes.map((mesh) => ({
    name: mesh.name,
    primitives: mesh.primitives.map((prim) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const bindAttr = (loc, data, size, type, isInteger = false) => {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        if (isInteger) gl.vertexAttribIPointer(loc, size, type, 0, 0);
        else gl.vertexAttribPointer(loc, size, type, false, 0, 0);
        return buf;
      };

      bindAttr(0, prim.positions, 3, gl.FLOAT);
      bindAttr(1, prim.normals, 3, gl.FLOAT);
      bindAttr(2, prim.tangents, 4, gl.FLOAT);
      bindAttr(3, prim.uvs, 2, gl.FLOAT);

      const isSkinned = Boolean(prim.joints && prim.weights);
      if (isSkinned) {
        bindAttr(4, prim.joints, 4, gl.UNSIGNED_BYTE, true);
        bindAttr(5, prim.weights, 4, gl.FLOAT, false);
      } else {
        gl.disableVertexAttribArray(4);
        gl.disableVertexAttribArray(5);
        gl.vertexAttribI4ui(4, 0, 0, 0, 0);
        gl.vertexAttrib4f(5, 1, 0, 0, 0);
      }

      let indexBuffer = null;
      let indexType = gl.UNSIGNED_INT;
      if (prim.indices) {
        indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        if (prim.indices instanceof Uint16Array) {
          indexType = gl.UNSIGNED_SHORT;
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, prim.indices, gl.STATIC_DRAW);
        } else if (prim.indices instanceof Uint8Array) {
          indexType = gl.UNSIGNED_BYTE;
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, prim.indices, gl.STATIC_DRAW);
        } else {
          indexType = gl.UNSIGNED_INT;
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, prim.indices, gl.STATIC_DRAW);
        }
      }

      gl.bindVertexArray(null);
      return {
        vao,
        isSkinned,
        hasIndices: Boolean(prim.indices),
        indexCount: prim.indexCount,
        vertexCount: prim.vertexCount,
        indexType,
        material: gpuMaterials[prim.materialIndex] || gpuMaterials[0],
      };
    }),
  }));

  for (const bm of gpuImages) {
    if (bm && typeof bm.close === "function") bm.close();
  }

  return { parsed, gpuMeshes, gpuMaterials };
}

/**
 * Stateful Runtime Scene/Character Instance supporting 128-bone animation playback,
 * 120ms cross-fade blending, dynamic `humanoid_ue5` + 24-bone Weapon/Shield/Helmet/Chest
 * socket attachment, shared clip retargeting, and Stab/Blade-Trail world-space queries.
 */
export class GLTFInstance {
  constructor(assetOrParsed) {
    this.parsed = assetOrParsed.parsed || assetOrParsed;
    this.gpuMeshes = assetOrParsed.gpuMeshes || null;

    this.position = Vec3.create(0, 0, 0);
    this.rotation = Quat.create(0, 0, 0, 1);
    this.scale = Vec3.create(1, 1, 1);
    this.modelMatrix = Mat4.create();
    this.visible = true;
    this.rimStrength = 0.85;
    this.statusTint = new Float32Array([1, 1, 1, 0]);
    this.castsShadow = true;

    const n = this.parsed.nodes.length;
    this.localTranslations = this.parsed.nodes.map((nd) => new Float32Array(nd.translation));
    this.localRotations = this.parsed.nodes.map((nd) => new Float32Array(nd.rotation));
    this.localScales = this.parsed.nodes.map((nd) => new Float32Array(nd.scale));
    this.nodeLocalMatrices = Array.from({ length: n }, (_, i) =>
      this.parsed.nodes[i].matrix ? new Float32Array(this.parsed.nodes[i].matrix) : Mat4.create()
    );
    this.nodeWorldMatrices = Array.from({ length: n }, () => Mat4.create());
    this._computedMask = new Uint8Array(n);

    // 128-bone GPU uniform buffer (128 * 16 floats)
    this.jointMatrices = new Float32Array(MAX_SKIN_JOINTS * 16);
    for (let i = 0; i < MAX_SKIN_JOINTS; i++) {
      this.jointMatrices[i * 16] = 1;
      this.jointMatrices[i * 16 + 5] = 1;
      this.jointMatrices[i * 16 + 10] = 1;
      this.jointMatrices[i * 16 + 15] = 1;
    }

    this.nodeNameMap = new Map();
    for (const nd of this.parsed.nodes) {
      this.nodeNameMap.set(nd.name, nd.index);
      const sanitized = nd.name.replace(/\./g, "");
      if (sanitized !== nd.name && !this.nodeNameMap.has(sanitized)) {
        this.nodeNameMap.set(sanitized, nd.index);
      }
    }

    // Instance-level animation list (starts with character's own embedded clips; shared clips append lazily)
    this.animations = [...this.parsed.animations];
    this.animMap = new Map();
    this.animations.forEach((a, i) => this.animMap.set(a.name, i));
    this._retargetCache = null;
    this._sharedClipsSource = null;

    this.activeAnim = null;
    this.animTime = 0;
    this.animSpeed = 1.0;
    this.animLoop = true;
    this.desiredIdleClip = "Idle_Combat";
    this._oneShotCompletedPendingIdle = false;

    this._blendFromTranslations = null;
    this._blendFromRotations = null;
    this._blendElapsed = 0;
    this._blendDuration = 0;
    this._onPlayAnimationHook = null;
    this._onAttachEquipmentHook = null;

    this.attachments = new Map();
    this._scratchMat = Mat4.create();
    this._scratchDeltaMat = Mat4.create();
    this._scratchTargetMat = Mat4.create();
    this._scratchInvDelta = Mat4.create();
    this._scratchVec = Vec3.create();
    this._scratchToPos = Vec3.create();
    this._scratchToQuat = Quat.create(0, 0, 0, 1);

    this.updateMatrices();
  }

  /**
   * Attaches a parsed `forge_shared_clips.glb` bank as a fallback animation source.
   * Character-embedded clips ALWAYS win; missing clips are retargeted on-demand and cached!
   */
  bindSharedAnimations(sharedParsed) {
    if (!sharedParsed || !Array.isArray(sharedParsed.animations)) return;
    this._sharedClipsSource = sharedParsed;
    if (!this.parsed._sharedRetargetCache) {
      this.parsed._sharedRetargetCache = new Map();
    }
    this._retargetCache = this.parsed._sharedRetargetCache;
  }

  _resolveAnimationClip(nameOrIndex) {
    if (typeof nameOrIndex === "number") {
      return this.animations[nameOrIndex] || null;
    }
    const candidates = [nameOrIndex, ...(CLIP_FALLBACK_ALIASES[nameOrIndex] || [])];

    // 1. Always prefer the character's own embedded animations first!
    for (const cname of candidates) {
      const idx = this.animMap.get(cname);
      if (idx != null && this.animations[idx]) return this.animations[idx];
    }

    // 2. Fallback to lazy bind-delta retargeting from `forge_shared_clips.glb`
    if (this._sharedClipsSource) {
      for (const cname of candidates) {
        if (this._retargetCache.has(cname)) {
          const cached = this._retargetCache.get(cname);
          if (cached && !this.animMap.has(cname)) {
            this.animMap.set(cname, this.animations.length);
            this.animations.push(cached);
          }
          if (cached) return cached;
          continue;
        }
        const srcClip = this._sharedClipsSource.animations.find((a) => a.name === cname);
        if (srcClip) {
          const retargeted = retargetSharedClipToParsed(srcClip, this._sharedClipsSource, this.parsed);
          this._retargetCache.set(cname, retargeted);
          if (retargeted) {
            this.animMap.set(cname, this.animations.length);
            this.animations.push(retargeted);
            return retargeted;
          }
        }
      }
    }
    return null;
  }

  setTransform(pos, rotQuat = null, uniformOrVecScale = null) {
    if (pos) Vec3.copy(this.position, pos);
    if (rotQuat) Quat.copy(this.rotation, rotQuat);
    if (typeof uniformOrVecScale === "number") {
      Vec3.set(this.scale, uniformOrVecScale, uniformOrVecScale, uniformOrVecScale);
    } else if (uniformOrVecScale) {
      Vec3.copy(this.scale, uniformOrVecScale);
    }
    Mat4.fromTRS(this.modelMatrix, this.position, this.rotation, this.scale);
  }

  isPlayingOneShot() {
    if (!this.activeAnim || this.animLoop) return false;
    const n = this.activeAnim.name || "";
    if (n.includes("Death") || n.includes("death")) return false;
    return this.animTime < this.activeAnim.duration * 0.90;
  }

  playAnimation(nameOrIndex, { loop = true, speed = 1.0, restart = true, crossFade = 0.12 } = {}) {
    const nextAnim = this._resolveAnimationClip(nameOrIndex);
    if (!nextAnim) return false;
    if (loop) {
      const n = nextAnim.name || "";
      if (n.includes("Idle") || n === "Block_Idle") {
        this.desiredIdleClip = n;
      }
    }
    if (!restart && this.activeAnim === nextAnim) {
      this.animSpeed = speed;
      this.animLoop = loop;
      return true;
    }
    if (this.activeAnim && crossFade > 0 && this.activeAnim !== nextAnim) {
      this._blendFromTranslations = this.localTranslations.map((t) => new Float32Array(t));
      this._blendFromRotations = this.localRotations.map((r) => new Float32Array(r));
      this._blendElapsed = 0;
      this._blendDuration = crossFade;
    } else {
      this._blendDuration = 0;
    }
    this.activeAnim = nextAnim;
    this.animTime = 0;
    this.animLoop = loop;
    this.animSpeed = speed;
    this._oneShotCompletedPendingIdle = false;
    if (typeof this._onPlayAnimationHook === "function") {
      this._onPlayAnimationHook(nextAnim.name, { loop, speed, restart, crossFade });
    }
    return true;
  }

  attachEquipment(slot, childInstance, boneIndexOverride = null, options = {}) {
    if (boneIndexOverride !== null && typeof boneIndexOverride === "object") {
      options = boneIndexOverride;
      boneIndexOverride = options.boneIndexOverride ?? null;
    }
    const smoothTransferSec = Math.max(0, Number(options?.smoothTransferSec) || 0);

    let boneIndex = boneIndexOverride;
    if (boneIndex == null) {
      if (slot === "weapon") boneIndex = this.resolveBoneNode("WeaponMountR", BONE_INDEX.WEAPON_MOUNT_R);
      else if (slot === "shield") boneIndex = this.resolveBoneNode("ShieldMountL", BONE_INDEX.SHIELD_MOUNT_L);
      else if (slot === "offhand") boneIndex = this.resolveBoneNode("OffhandMountL", BONE_INDEX.SHIELD_MOUNT_L);
      else if (slot === "helmet") boneIndex = this.resolveBoneNode("HeadMount", BONE_INDEX.HEAD);
      else if (slot === "chest") boneIndex = this.resolveBoneNode("ChestMount", BONE_INDEX.CHEST);
      else boneIndex = 0;
    }
    if (!childInstance) {
      this.attachments.delete(slot);
      if (typeof this._onAttachEquipmentHook === "function") {
        this._onAttachEquipmentHook(slot, null);
      }
      return;
    }

    let prevAtt = this.attachments.get(slot);
    if (!prevAtt || prevAtt.instance !== childInstance) {
      for (const cand of this.attachments.values()) {
        if (cand.instance === childInstance) {
          prevAtt = cand;
          break;
        }
      }
    }

    let transfer = null;
    if (smoothTransferSec > 0 && prevAtt && prevAtt.instance === childInstance) {
      const fromWorldPos = Vec3.create();
      const fromWorldQuat = Quat.create(0, 0, 0, 1);
      if (childInstance._threeRoot && childInstance._threeRoot.parent && this._threeRoot) {
        this._threeRoot.updateMatrixWorld(true);
        const me = childInstance._threeRoot.matrixWorld.elements;
        Mat4.getTranslation(fromWorldPos, me);
        Mat4.getRotation(fromWorldQuat, me);
      } else if (prevAtt.hasWorldPose) {
        Vec3.copy(fromWorldPos, prevAtt.worldPos);
        Quat.copy(fromWorldQuat, prevAtt.worldQuat);
      } else {
        this._resolveLiveNodeWorldMatrix(prevAtt.boneNodeIndex, this._scratchMat);
        Mat4.getTranslation(fromWorldPos, this._scratchMat);
        Mat4.getRotation(fromWorldQuat, this._scratchMat);
      }
      transfer = {
        fromWorldPos,
        fromWorldQuat,
        elapsed: 0,
        duration: smoothTransferSec,
      };
    }

    if (prevAtt && prevAtt.slot !== slot && prevAtt.instance === childInstance) {
      this.attachments.delete(prevAtt.slot);
    }

    const entry = {
      slot,
      boneNodeIndex: boneIndex,
      instance: childInstance,
      transfer,
      worldMatrix: Mat4.create(),
      worldPos: Vec3.create(),
      worldQuat: Quat.create(0, 0, 0, 1),
      hasWorldPose: false,
    };
    this.attachments.set(slot, entry);
    this._syncAttachments();
    if (typeof this._onAttachEquipmentHook === "function") {
      this._onAttachEquipmentHook(slot, entry);
    }
  }

  /**
   * Returns live animation playback telemetry across both `GLTFInstance` and `THREE.AnimationMixer`.
   */
  getActiveAnimationState() {
    const clipName = this.activeAnim?.name || null;
    const duration = this.activeAnim?.duration || 0;
    const time = this.activeAnim ? this.animTime : 0;
    const progress = duration > 0 ? clamp(time / duration, 0.0, 1.0) : 0;
    const act = this._threeActiveAction || null;
    const threeClip = act?.getClip?.() || null;
    return {
      clipName,
      time,
      duration,
      progress,
      loop: Boolean(this.animLoop),
      desiredIdleClip: this.desiredIdleClip || null,
      threeClipName: threeClip?.name || null,
      threeTime: typeof act?.time === "number" ? act.time : 0,
      threeRunning: Boolean(act && typeof act.isRunning === "function" && act.isRunning()),
    };
  }

  /**
   * Returns resolved socket names `{ weapon, shield, offhand, helmet }` (reading actual
   * Three.js parent node names when `_threeRoot` is active).
   */
  getAttachedSocketNames() {
    const result = { weapon: null, shield: null, offhand: null, helmet: null };
    for (const slot of ["weapon", "shield", "offhand", "helmet"]) {
      const att = this.attachments.get(slot);
      if (!att || !att.instance) continue;
      const childRoot = att.instance._threeRoot;
      if (this._threeRoot && childRoot?.parent?.name) {
        result[slot] = childRoot.parent.name;
      } else {
        result[slot] = this.parsed.nodes[att.boneNodeIndex]?.name || null;
      }
    }
    return result;
  }

  getBoneSkinningDiagnostics(out = null) {
    const skin = this.parsed.skins[0] || null, joints = skin ? skin.joints : [], boneCount = joints.length;
    if (this.parsed._maxTwistW === undefined) {
      let maxW = 0, tMask = null;
      for (let j = 0; j < boneCount; j++) if (/twist/i.test(this.parsed.nodes[joints[j]]?.name || "")) (tMask ||= new Uint8Array(256))[j] = 1;
      if (tMask) for (const m of this.parsed.meshes) for (const p of m.primitives) if (p.joints && p.weights)
        for (let i = 0; i < p.joints.length; i++) if (tMask[p.joints[i]] && p.weights[i] > maxW) maxW = p.weights[i];
      this.parsed._maxTwistW = maxW;
    }
    let finiteJoints = true, twistCount = 0, twistOk = this.parsed._maxTwistW <= 1e-5;
    for (let i = 0, lim = Math.min(boneCount, MAX_SKIN_JOINTS) * 16; i < lim; i++) if (!Number.isFinite(this.jointMatrices[i])) { finiteJoints = false; break; }
    for (let j = 0; j < boneCount; j++) {
      const nIdx = joints[j];
      if (!/twist/i.test(this.parsed.nodes[nIdx]?.name || "")) continue;
      twistCount++;
      const q = this.localRotations[nIdx], qLen = q ? Math.hypot(q[0], q[1], q[2], q[3]) : 0;
      if (!Number.isFinite(qLen) || Math.abs(qLen - 1) > 2e-3) twistOk = false;
    }
    const d = out || (this._skinDiag ||= { sockets: {} }), s = (d.sockets ||= {});
    let sockOk = this.parsed.nodes.length > 0;
    for (const [k, nm, fb] of [["weapon", "WeaponMountR", 15], ["shield", "ShieldMountL", 10], ["offhand", "OffhandMountL", 10], ["helmet", "HeadMount", 5], ["chest", "ChestMount", 3]]) {
      const idx = this.resolveBoneNode(nm, fb), m = this._resolveLiveNodeWorldMatrix(idx, this._scratchMat);
      s[k] = this.parsed.nodes[idx]?.name || null;
      const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
      if (!s[k] || !Number.isFinite(sx + sy + sz + m[12] + m[13] + m[14]) || sx < 1e-3 || sy < 1e-3 || sz < 1e-3) sockOk = false;
    }
    d.skinCount = this.parsed.skins.length; d.boneCount = boneCount; d.maxSkinJoints = MAX_SKIN_JOINTS;
    d.finiteJointMatrices = finiteJoints; d.twistJointCount = twistCount; d.maxTwistSkinWeight = this.parsed._maxTwistW;
    d.twistRestIntegrity = twistOk; d.socketBindValid = sockOk;
    return d;
  }

  resolveBoneNode(boneName, canonicalSkinJointIdx = 0) {
    if (this.nodeNameMap.has(boneName)) {
      return this.nodeNameMap.get(boneName);
    }
    const sanitized = String(boneName || "").replace(/\./g, "");
    if (sanitized && this.nodeNameMap.has(sanitized)) {
      return this.nodeNameMap.get(sanitized);
    }
    const aliases = BONE_NAME_ALIASES[boneName] || BONE_NAME_ALIASES[sanitized];
    if (aliases) {
      for (const cand of aliases) {
        if (this.nodeNameMap.has(cand)) return this.nodeNameMap.get(cand);
        const cs = cand.replace(/\./g, "");
        if (this.nodeNameMap.has(cs)) return this.nodeNameMap.get(cs);
      }
    }
    const skin = this.parsed.skins[0];
    if (skin && skin.joints[canonicalSkinJointIdx] != null) {
      return skin.joints[canonicalSkinJointIdx];
    }
    return Math.min(canonicalSkinJointIdx, Math.max(0, this.parsed.nodes.length - 1));
  }

  _sampleAnimation(anim, t) {
    for (const ch of anim.channels) {
      const samp = anim.samplers[ch.samplerIndex];
      const times = samp.input;
      const vals = samp.output;
      const nKeys = times.length;
      if (nKeys === 0) continue;

      const nodeIdx =
        ch.targetNode >= 0 &&
        ch.targetNode < this.parsed.nodes.length &&
        (!ch.targetNodeName || this.parsed.nodes[ch.targetNode].name === ch.targetNodeName)
          ? ch.targetNode
          : (ch.targetNodeName ? this.nodeNameMap.get(ch.targetNodeName) : ch.targetNode);
      if (nodeIdx == null || nodeIdx < 0 || nodeIdx >= this.parsed.nodes.length) continue;

      const stride = ch.path === "rotation" ? 4 : 3;
      const isCubic = samp.interpolation === "CUBICSPLINE" && vals.length === nKeys * stride * 3;
      const valOffset = (k) => (isCubic ? (k * 3 + 1) * stride : k * stride);

      const targetArr =
        ch.path === "translation" ? this.localTranslations[nodeIdx]
        : ch.path === "rotation" ? this.localRotations[nodeIdx]
        : this.localScales[nodeIdx];
      if (!targetArr) continue;

      if (nKeys === 1 || t <= times[0]) {
        const off = valOffset(0);
        for (let c = 0; c < stride; c++) targetArr[c] = vals[off + c];
      } else if (t >= times[nKeys - 1]) {
        const off = valOffset(nKeys - 1);
        for (let c = 0; c < stride; c++) targetArr[c] = vals[off + c];
      } else {
        let lo = 0, hi = nKeys - 1;
        while (lo + 1 < hi) {
          const mid = (lo + hi) >> 1;
          if (times[mid] <= t) lo = mid;
          else hi = mid;
        }
        const alpha = samp.interpolation === "STEP"
          ? 0.0
          : clamp((t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]), 0.0, 1.0);
        const off0 = valOffset(lo);
        const off1 = valOffset(hi);
        if (ch.path === "rotation") {
          Quat.slerp(targetArr, vals.subarray(off0, off0 + 4), vals.subarray(off1, off1 + 4), alpha);
        } else {
          for (let c = 0; c < 3; c++) {
            targetArr[c] = vals[off0 + c] + (vals[off1 + c] - vals[off0 + c]) * alpha;
          }
        }
      }
      this.parsed.nodes[nodeIdx]._animDirty = true;
    }
  }

  update(dt) {
    if (this.activeAnim) {
      // Auto-return to `desiredIdleClip` on the tick after a non-Death one-shot completes its full arc!
      if (this._oneShotCompletedPendingIdle && !this.animLoop && dt > 0) {
        const curName = this.activeAnim.name || "";
        if (!curName.includes("Death") && !curName.includes("death") && this.desiredIdleClip) {
          const idleAnim = this._resolveAnimationClip(this.desiredIdleClip);
          if (idleAnim && idleAnim !== this.activeAnim) {
            this.playAnimation(this.desiredIdleClip, { loop: true, speed: 1.0, restart: true, crossFade: 0.14 });
          } else {
            this._oneShotCompletedPendingIdle = false;
          }
        } else {
          this._oneShotCompletedPendingIdle = false;
        }
      }

      this.animTime += dt * this.animSpeed;
      if (this.animLoop) {
        this.animTime = ((this.animTime % this.activeAnim.duration) + this.activeAnim.duration) % this.activeAnim.duration;
      } else if (this.animTime >= this.activeAnim.duration) {
        this.animTime = this.activeAnim.duration;
        this._oneShotCompletedPendingIdle = true;
      }
      this._sampleAnimation(this.activeAnim, this.animTime);

      if (this._blendDuration > 0 && this._blendFromRotations) {
        this._blendElapsed += dt;
        const w = clamp(this._blendElapsed / this._blendDuration, 0.0, 1.0);
        if (w >= 1.0) {
          this._blendDuration = 0;
          this._blendFromTranslations = null;
          this._blendFromRotations = null;
        } else {
          for (let i = 0; i < this.localRotations.length; i++) {
            Quat.slerp(this.localRotations[i], this._blendFromRotations[i], this.localRotations[i], w);
            const ft = this._blendFromTranslations[i];
            const tt = this.localTranslations[i];
            tt[0] = ft[0] + (tt[0] - ft[0]) * w;
            tt[1] = ft[1] + (tt[1] - ft[1]) * w;
            tt[2] = ft[2] + (tt[2] - ft[2]) * w;
          }
        }
      }
    }

    if (dt > 0 && this.attachments.size > 0) {
      for (const att of this.attachments.values()) {
        if (att.transfer) {
          att.transfer.elapsed += dt;
          if (att.transfer.elapsed >= att.transfer.duration) {
            att.transfer = null;
          }
        }
      }
    }

    this.updateMatrices();
  }

  updateMatrices() {
    Mat4.fromTRS(this.modelMatrix, this.position, this.rotation, this.scale);
    const nodes = this.parsed.nodes;
    const n = nodes.length;
    this._computedMask.fill(0);

    for (let i = 0; i < n; i++) {
      if (!nodes[i].matrix || nodes[i]._animDirty) {
        Mat4.fromTRS(this.nodeLocalMatrices[i], this.localTranslations[i], this.localRotations[i], this.localScales[i]);
      }
    }

    const computeNodeWorld = (idx) => {
      if (this._computedMask[idx]) return this.nodeWorldMatrices[idx];
      const p = nodes[idx].parent;
      if (p < 0) {
        Mat4.copy(this.nodeWorldMatrices[idx], this.nodeLocalMatrices[idx]);
      } else {
        Mat4.multiply(this.nodeWorldMatrices[idx], computeNodeWorld(p), this.nodeLocalMatrices[idx]);
      }
      this._computedMask[idx] = 1;
      return this.nodeWorldMatrices[idx];
    };

    for (let i = 0; i < n; i++) computeNodeWorld(i);

    if (this.parsed.skins.length > 0) {
      const skin = this.parsed.skins[0];
      const count = Math.min(skin.joints.length, MAX_SKIN_JOINTS);
      for (let j = 0; j < count; j++) {
        const jNode = skin.joints[j];
        const ibm = skin.inverseBindMatrices.subarray(j * 16, (j + 1) * 16);
        const outSlice = this.jointMatrices.subarray(j * 16, (j + 1) * 16);
        Mat4.multiply(outSlice, this.nodeWorldMatrices[jNode], ibm);
      }
    }

    this._syncAttachments();
  }

  _computeChildDeltaMatrix(childInst, outMat = this._scratchDeltaMat) {
    if (childInst?.localTranslations?.length > 0 && childInst.parsed?.nodes?.[0]) {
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
        return Mat4.fromTRS(outMat, [lt[0] - restT[0], lt[1] - restT[1], lt[2] - restT[2]], lr, [1, 1, 1]);
      }
    }
    return Mat4.identity(outMat);
  }

  _syncAttachments() {
    for (const att of this.attachments.values()) {
      const { boneNodeIndex, instance, transfer } = att;
      if (!instance) continue;

      if (this._threeWorldSynced && this._threeBoneByName && boneNodeIndex >= 0 && boneNodeIndex < this.parsed.nodes.length) {
        this._resolveLiveNodeWorldMatrix(boneNodeIndex, this._scratchMat);
      } else if (boneNodeIndex >= 0 && boneNodeIndex < this.nodeWorldMatrices.length) {
        Mat4.multiply(this._scratchMat, this.modelMatrix, this.nodeWorldMatrices[boneNodeIndex]);
      } else {
        Mat4.copy(this._scratchMat, this.modelMatrix);
      }

      const deltaMat = this._computeChildDeltaMatrix(instance, this._scratchDeltaMat);
      Mat4.multiply(this._scratchTargetMat, this._scratchMat, deltaMat);

      if (transfer && transfer.duration > 0) {
        const alpha = clamp(transfer.elapsed / transfer.duration, 0.0, 1.0);
        Mat4.getTranslation(this._scratchToPos, this._scratchTargetMat);
        Mat4.getRotation(this._scratchToQuat, this._scratchTargetMat);
        Vec3.lerp(att.worldPos, transfer.fromWorldPos, this._scratchToPos, alpha);
        Quat.slerp(att.worldQuat, transfer.fromWorldQuat, this._scratchToQuat, alpha);
        Mat4.fromTRS(att.worldMatrix, att.worldPos, att.worldQuat, [1, 1, 1]);
        Mat4.invert(this._scratchInvDelta, deltaMat);
        Mat4.multiply(instance.modelMatrix, att.worldMatrix, this._scratchInvDelta);
      } else {
        Mat4.copy(att.worldMatrix, this._scratchTargetMat);
        Mat4.getTranslation(att.worldPos, this._scratchTargetMat);
        Mat4.getRotation(att.worldQuat, this._scratchTargetMat);
        Mat4.copy(instance.modelMatrix, this._scratchMat);
      }
      att.hasWorldPose = true;
    }
  }

  _resolveLiveNodeWorldMatrix(boneNode, outMat = this._scratchMat) {
    if (this._threeWorldSynced && this._threeBoneByName && boneNode >= 0 && boneNode < this.parsed.nodes.length) {
      const bName = this.parsed.nodes[boneNode].name;
      const threeObj =
        this._threeBoneByName.get(bName) ||
        this._threeBoneByName.get(bName.replace(/\./g, ""));
      if (threeObj?.matrixWorld?.elements) {
        outMat.set(threeObj.matrixWorld.elements);
        return outMat;
      }
    }
    if (boneNode >= 0 && boneNode < this.nodeWorldMatrices.length) {
      return Mat4.multiply(outMat, this.modelMatrix, this.nodeWorldMatrices[boneNode]);
    }
    return Mat4.copy(outMat, this.modelMatrix);
  }

  /**
   * Returns world-space 3D position for a canonical Stab socket (`head`, `chest`, `left_shoulder`,
   * `right_rib`, `stomach`, `left_knee`) or bone index across both `humanoid_ue5` and 24-bone rigs.
   */
  getSocketWorldPosition(socketNameOrBoneIdx, localOffset = null, out = Vec3.create()) {
    let boneNode = 0;
    if (typeof socketNameOrBoneIdx === "number") {
      const aliasKey = BONE_INDEX_TO_KEY[socketNameOrBoneIdx];
      if (aliasKey) {
        boneNode = this.resolveBoneNode(aliasKey, socketNameOrBoneIdx);
      } else {
        const skin = this.parsed.skins[0];
        boneNode = skin && skin.joints[socketNameOrBoneIdx] != null ? skin.joints[socketNameOrBoneIdx] : socketNameOrBoneIdx;
      }
    } else {
      const canonicalIdx = STAB_SOCKET_BONES[socketNameOrBoneIdx] ?? BONE_INDEX.CHEST;
      boneNode = this.resolveBoneNode(socketNameOrBoneIdx, canonicalIdx);
    }
    const targetM = this._resolveLiveNodeWorldMatrix(boneNode, this._scratchMat);
    if (localOffset) {
      return Vec3.transformMat4(out, localOffset, targetM);
    }
    return Mat4.getTranslation(out, targetM);
  }

  /**
   * Computes `[bladeBaseWorld, bladeTipWorld]` along +Y of `WeaponMountR` (or `WeaponMount.R`) for 120 Hz SlashTrailRenderer.
   */
  getWeaponBladeSegmentWorld(bladeLength = 1.15, outBase = Vec3.create(), outTip = Vec3.create()) {
    const wpnAtt = this.attachments.get("weapon");
    if (wpnAtt && wpnAtt.hasWorldPose) {
      Vec3.transformMat4(outBase, [0, 0.04, 0], wpnAtt.worldMatrix);
      Vec3.transformMat4(outTip, [0, 0.04 + bladeLength, 0], wpnAtt.worldMatrix);
      return [outBase, outTip];
    }
    const wNode = this.resolveBoneNode("WeaponMountR", BONE_INDEX.WEAPON_MOUNT_R);
    this._resolveLiveNodeWorldMatrix(wNode, this._scratchMat);
    Vec3.transformMat4(outBase, [0, 0.04, 0], this._scratchMat);
    Vec3.transformMat4(outTip, [0, 0.04 + bladeLength, 0], this._scratchMat);
    return [outBase, outTip];
  }

  /**
   * Computes live 3D world-space AABB `{ min, max, center, radius }` across all skinned body joints,
   * padded by `0.18m * charHeightRatio` for accurate sword-vs-hurtbox contact & hit detection.
   */
  computeWorldHurtboxBounds() {
    const skin = this.parsed.skins[0];
    if (!skin || skin.joints.length === 0) {
      return this.computeWorldMeshAABB(0.18);
    }
    const min = Vec3.create(Infinity, Infinity, Infinity);
    const max = Vec3.create(-Infinity, -Infinity, -Infinity);
    const pt = this._scratchVec;

    for (let j = 0; j < skin.joints.length; j++) {
      const jNode = skin.joints[j];
      const name = this.parsed.nodes[jNode]?.name || "";
      if (/thumb|index|middle|ring|pinky|Mount/i.test(name)) continue;
      this._resolveLiveNodeWorldMatrix(jNode, this._scratchMat);
      Mat4.getTranslation(pt, this._scratchMat);
      if (pt[0] < min[0]) min[0] = pt[0];
      if (pt[1] < min[1]) min[1] = pt[1];
      if (pt[2] < min[2]) min[2] = pt[2];
      if (pt[0] > max[0]) max[0] = pt[0];
      if (pt[1] > max[1]) max[1] = pt[1];
      if (pt[2] > max[2]) max[2] = pt[2];
    }

    if (!Number.isFinite(min[0])) {
      return this.computeWorldMeshAABB(0.18);
    }

    const rawSpanY = Math.max(0.5, max[1] - min[1]);
    const charHeightRatio = clamp(rawSpanY / 1.65, 0.75, 2.6);
    const padXZ = 0.22 * charHeightRatio;
    const padY = 0.16 * charHeightRatio;
    min[0] = Math.min(min[0] - padXZ, this.position[0] - padXZ);
    max[0] = Math.max(max[0] + padXZ, this.position[0] + padXZ);
    min[1] = Math.min(min[1] - 0.04, this.position[1]);
    max[1] += padY;
    min[2] = Math.min(min[2] - padXZ, this.position[2] - padXZ);
    max[2] = Math.max(max[2] + padXZ, this.position[2] + padXZ);

    const center = Vec3.create(0.5 * (min[0] + max[0]), 0.5 * (min[1] + max[1]), 0.5 * (min[2] + max[2]));
    const radius = 0.5 * Vec3.distance(min, max);
    return { min, max, center, radius };
  }

  /**
   * Computes world-space mesh AABB `{ min, max, center, radius }` for static 3D props (chests, vials, obelisk).
   */
  computeWorldMeshAABB(pad = 0.0) {
    const bmin = this.parsed.boundsMin;
    const bmax = this.parsed.boundsMax;
    const min = Vec3.create(Infinity, Infinity, Infinity);
    const max = Vec3.create(-Infinity, -Infinity, -Infinity);
    const pt = this._scratchVec;

    for (let mask = 0; mask < 8; mask++) {
      const cx = mask & 1 ? bmax[0] : bmin[0];
      const cy = mask & 2 ? bmax[1] : bmin[1];
      const cz = mask & 4 ? bmax[2] : bmin[2];
      Vec3.transformMat4(pt, [cx, cy, cz], this.modelMatrix);
      if (pt[0] < min[0]) min[0] = pt[0];
      if (pt[1] < min[1]) min[1] = pt[1];
      if (pt[2] < min[2]) min[2] = pt[2];
      if (pt[0] > max[0]) max[0] = pt[0];
      if (pt[1] > max[1]) max[1] = pt[1];
      if (pt[2] > max[2]) max[2] = pt[2];
    }

    min[0] -= pad; min[1] -= pad; min[2] -= pad;
    max[0] += pad; max[1] += pad; max[2] += pad;
    const center = Vec3.create(0.5 * (min[0] + max[0]), 0.5 * (min[1] + max[1]), 0.5 * (min[2] + max[2]));
    const radius = 0.5 * Vec3.distance(min, max);
    return { min, max, center, radius };
  }
}
