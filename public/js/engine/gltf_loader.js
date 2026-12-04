// V3 Binary glTF 2.0 (.glb) Loader, 128-Joint Skin Evaluator & Twist-Safe Shared Clip Retargeter
// What a character .glb has to contain: docs/CHARACTER_PIPELINE_CONTRACT.md
import { Mat4, Quat, Vec3, clamp, intersectRayAABB, closestPointSegmentAABB } from "./math.js";
import { MAX_SKIN_JOINTS } from "./pbr_shaders.js";
import { deviceAssetStore } from "./device_asset_store.js";

export { intersectRayAABB, closestPointSegmentAABB };

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const TYPE_COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_ARRAY = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

export const BONE_INDEX = {
  ROOT: 0, HIPS: 1, SPINE: 2, CHEST: 3, NECK: 4, HEAD: 5,
  CLAVICLE_L: 6, UPPER_ARM_L: 7, FORE_ARM_L: 8, HAND_L: 9, SHIELD_MOUNT_L: 10,
  CLAVICLE_R: 11, UPPER_ARM_R: 12, FORE_ARM_R: 13, HAND_R: 14, WEAPON_MOUNT_R: 15,
  THIGH_L: 16, SHIN_L: 17, FOOT_L: 18, TOE_L: 19,
  THIGH_R: 20, SHIN_R: 21, FOOT_R: 22, TOE_R: 23,
};

export const STAB_SOCKET_BONES = {
  head: BONE_INDEX.HEAD,
  chest: BONE_INDEX.CHEST,
  left_shoulder: BONE_INDEX.CLAVICLE_L,
  right_rib: BONE_INDEX.UPPER_ARM_R,
  stomach: BONE_INDEX.SPINE,
  left_knee: BONE_INDEX.SHIN_L,
};

const _WPN_AL = ["WeaponMountR", "WeaponMount.R", "weapon_r", "hand_r", "Hand.R"];
const _SHD_AL = ["ShieldMountL", "ShieldMount.L", "shield_l", "lowerarm_l", "hand_l", "ForeArm.L", "Hand.L"];
const _OFF_AL = ["OffhandMountL", "OffhandMount.L", "ShieldMountL", "ShieldMount.L", "hand_l", "Hand.L", "lowerarm_l"];
const _HD_AL = ["HeadMount", "Head", "head"];
const _CH_AL = ["ChestMount", "Chest", "spine_03", "spine_02"];

export const BONE_NAME_ALIASES = {
  weapon: _WPN_AL, WeaponMountR: _WPN_AL, "WeaponMount.R": _WPN_AL,
  shield: _SHD_AL, ShieldMountL: _SHD_AL, "ShieldMount.L": _SHD_AL,
  offhand: _OFF_AL, OffhandMountL: _OFF_AL, "OffhandMount.L": _OFF_AL,
  helmet: _HD_AL, HeadMount: _HD_AL, Head: _HD_AL, head: ["head", "Head", "HeadMount"],
  Chest: _CH_AL, ChestMount: _CH_AL, chest: ["spine_03", "Chest", "ChestMount", "spine_02"],
  left_shoulder: ["upperarm_l", "Clavicle.L", "clavicle_l", "UpperArm.L"],
  "Clavicle.L": ["Clavicle.L", "clavicle_l", "upperarm_l"],
  right_rib: ["spine_02", "UpperArm.R", "upperarm_r", "Chest"],
  "UpperArm.R": ["UpperArm.R", "upperarm_r", "spine_02"],
  stomach: ["pelvis", "Spine", "spine_01", "Hips"],
  Spine: ["Spine", "spine_01", "pelvis"],
  left_knee: ["calf_l", "Shin.L"], "Shin.L": ["Shin.L", "calf_l"],
  Hips: ["Hips", "pelvis"], pelvis: ["pelvis", "Hips"],
  Root: ["Root", "root"], root: ["root", "Root"],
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
  Keeper_Lens_Flurry: ["combo_chain_finisher", "Combo_Finish_Heavy", "Slash_U2D"],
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

function readAccessorTyped(json, binBuffer, accessorIndex, rawInts = false) {
  const acc0 = json.accessors[accessorIndex], acc = rawInts ? { ...acc0, normalized: false } : acc0, bv = json.bufferViews[acc.bufferView];
  const TypedCtor = COMPONENT_ARRAY[acc.componentType];
  if (!TypedCtor) throw new Error(`Unsupported glTF componentType: ${acc.componentType}`);
  const numComp = TYPE_COMPONENTS[acc.type], elemBytes = TypedCtor.BYTES_PER_ELEMENT, itemBytes = elemBytes * numComp;
  const stride = bv.byteStride || itemBytes, baseOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0), totalCount = acc.count * numComp;
  if (acc.normalized && acc.componentType !== 5126) {
    // core glTF 2.0 normalized attributes (TEXCOORD / WEIGHTS / COLOR as UNSIGNED_BYTE / UNSIGNED_SHORT, ...): the
    // rest of the engine reads floats, so decode here exactly as three's GLTFLoader does
    const div = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[acc.componentType] || 1;
    const raw = readAccessorTyped(json, binBuffer, accessorIndex, true);
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = Math.max(raw[i] / div, -1);
    return out;
  }
  if (stride === itemBytes && baseOffset % elemBytes === 0) return new TypedCtor(binBuffer, baseOffset, totalCount);
  const out = new TypedCtor(totalCount), dv = new DataView(binBuffer);
  for (let i = 0; i < acc.count; i++) {
    const rowOff = baseOffset + i * stride;
    for (let c = 0; c < numComp; c++) {
      const off = rowOff + c * elemBytes, idx = i * numComp + c, ct = acc.componentType;
      out[idx] = ct === 5126 ? dv.getFloat32(off, true) : ct === 5125 ? dv.getUint32(off, true)
        : ct === 5123 ? dv.getUint16(off, true) : ct === 5122 ? dv.getInt16(off, true)
        : ct === 5121 ? dv.getUint8(off) : dv.getInt8(off);
    }
  }
  return out;
}

/**
 * Animation sampler output as floats. glTF 2.0 allows rotation (and weights) outputs stored as normalized
 * BYTE / SHORT (install_character.py quantises rotations to normalized SHORT); they are decoded to [-1, 1] here
 * exactly as three's GLTFLoader does (max(v / 32767, -1)).
 */
function readAnimationOutput(json, binBuffer, accessorIndex) {
  return readAccessorTyped(json, binBuffer, accessorIndex); // normalized outputs are decoded there
}

function generateFlatTangents(positions, normals) {
  const vCount = positions.length / 3, out = new Float32Array(vCount * 4);
  for (let i = 0; i < vCount; i++) {
    const nx = normals ? normals[i * 3] : 0, ny = normals ? normals[i * 3 + 1] : 1, nz = normals ? normals[i * 3 + 2] : 0;
    const [ux, uy, uz] = Math.abs(ny) > 0.98 ? [1, 0, 0] : [0, 1, 0];
    const tx = uy * nz - uz * ny, ty = uz * nx - ux * nz, tz = ux * ny - uy * nx, len = Math.hypot(tx, ty, tz) || 1;
    out[i * 4] = tx / len; out[i * 4 + 1] = ty / len; out[i * 4 + 2] = tz / len; out[i * 4 + 3] = 1;
  }
  return out;
}

/**
 * Clip names baked into the shipped .glb files -> the names the code uses.
 * The left-hand names cannot change without re-exporting the animation clips, so every
 * loader renames them here, once, at parse time. Remove an entry when its clip is re-exported.
 */
export const EMBEDDED_CLIP_NAME_COMPAT = Object.freeze({
  GodKing_Infinity_Flurry: 'Keeper_Lens_Flurry', // LEGACY-KEEP
  Raidriar_Helio_Tempest: 'Keeper_Helio_Tempest', // LEGACY-KEEP
  Raidriar_Blade_Skyward: 'Keeper_Blade_Skyward', // LEGACY-KEEP
  ZeroMech_Hydraulic_Slam: 'Bellman_Hydraulic_Slam', // LEGACY-KEEP
  Archarin_Mirror_Fury: 'Cantor_Mirror_Fury', // LEGACY-KEEP
  Titan_Shield_Bash_Kick: 'Foe_Shield_Bash_Kick', // LEGACY-KEEP
  Titan_Unblockable_Sky_Cleave: 'Foe_Unblockable_Sky_Cleave', // LEGACY-KEEP
  Intro_Taunt_Raidriar: 'Intro_Taunt_Keeper', // LEGACY-KEEP
  Intro_Taunt_ZeroMech: 'Intro_Taunt_Bellman', // LEGACY-KEEP
  Intro_Taunt_Gortoel: 'Intro_Taunt_Windlass', // LEGACY-KEEP
  Intro_Taunt_Kuero: 'Intro_Taunt_Tallywife', // LEGACY-KEEP
  Intro_Taunt_Ealoseum: 'Intro_Taunt_Briner', // LEGACY-KEEP
  Boss_Intro_Raidriar: 'Boss_Intro_Keeper', // LEGACY-KEEP
  Boss_Intro_ZeroMech: 'Boss_Intro_Bellman', // LEGACY-KEEP
  Boss_Intro_Gortoel: 'Boss_Intro_Windlass', // LEGACY-KEEP
  Boss_Intro_Kuero: 'Boss_Intro_Tallywife', // LEGACY-KEEP
  Boss_Intro_Ealoseum: 'Boss_Intro_Briner', // LEGACY-KEEP
  Cutscene_Plunge_Obelisk: 'Cutscene_Plunge_Tide_Door', // LEGACY-KEEP
});
export function currentClipName(name) {
  return EMBEDDED_CLIP_NAME_COMPAT[name] || name;
}

export function parseGLB(arrayBuffer, baseUrl = "") {
  const buf = arrayBuffer instanceof Uint8Array ? arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength) : arrayBuffer;
  const dv = new DataView(buf);
  if (buf.byteLength < 12 || dv.getUint32(0, true) !== GLB_MAGIC) throw new Error("Invalid GLB header magic");
  if (dv.getUint32(4, true) !== 2) throw new Error(`Unsupported GLB version: ${dv.getUint32(4, true)}`);
  let offset = 12, json = null, binChunk = null;
  while (offset + 8 <= buf.byteLength) {
    const chunkLength = dv.getUint32(offset, true), chunkType = dv.getUint32(offset + 4, true), chunkStart = offset + 8;
    if (chunkType === CHUNK_JSON) json = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(buf, chunkStart, chunkLength)));
    else if (chunkType === CHUNK_BIN) binChunk = buf.slice(chunkStart, chunkStart + chunkLength);
    offset = chunkStart + chunkLength;
  }
  if (!json) throw new Error("GLB missing JSON chunk");
  if (!binChunk) binChunk = new ArrayBuffer(0);
  const nodes = (json.nodes || []).map((nd, idx) => ({
    index: idx, name: nd.name || `node_${idx}`, children: nd.children ? [...nd.children] : [],
    mesh: nd.mesh ?? null, skin: nd.skin ?? null,
    translation: new Float32Array(nd.translation || [0, 0, 0]),
    rotation: new Float32Array(nd.rotation || [0, 0, 0, 1]),
    scale: new Float32Array(nd.scale || [1, 1, 1]),
    matrix: nd.matrix ? new Float32Array(nd.matrix) : null, parent: -1,
  }));
  for (const nd of nodes) for (const c of nd.children) if (nodes[c]) nodes[c].parent = nd.index;
  const restPose = computeRestWorldTransforms(nodes);
  const images = (json.images || []).map((img) => {
    if (img.bufferView != null) {
      const bv = json.bufferViews[img.bufferView];
      return { mimeType: img.mimeType || "image/png", bytes: new Uint8Array(binChunk, bv.byteOffset || 0, bv.byteLength), uri: null };
    }
    return { mimeType: img.mimeType || "image/webp", bytes: null, uri: img.uri ? (baseUrl + img.uri) : null };
  });
  const textures = (json.textures || []).map((t) => ({ source: t.source ?? null }));
  const materials = (json.materials || []).map((m, idx) => {
    const pbr = m.pbrMetallicRoughness || {};
    return {
      name: m.name || `mat_${idx}`,
      baseColorFactor: new Float32Array(pbr.baseColorFactor || [1, 1, 1, 1]),
      metallicFactor: pbr.metallicFactor ?? 1.0, roughnessFactor: pbr.roughnessFactor ?? 1.0,
      emissiveFactor: new Float32Array(m.emissiveFactor || [0, 0, 0]),
      baseColorTex: pbr.baseColorTexture ? textures[pbr.baseColorTexture.index]?.source ?? null : null,
      ormTex: pbr.metallicRoughnessTexture ? textures[pbr.metallicRoughnessTexture.index]?.source ?? null : null,
      normalTex: m.normalTexture ? textures[m.normalTexture.index]?.source ?? null : null,
      emissiveTex: m.emissiveTexture ? textures[m.emissiveTexture.index]?.source ?? null : null,
      doubleSided: Boolean(m.doubleSided),
    };
  });
  const boundsMin = new Float32Array([Infinity, Infinity, Infinity]), boundsMax = new Float32Array([-Infinity, -Infinity, -Infinity]);
  const meshes = (json.meshes || []).map((mesh, mIdx) => ({
    name: mesh.name || `mesh_${mIdx}`,
    primitives: (mesh.primitives || []).map((prim) => {
      const a = prim.attributes, positions = readAccessorTyped(json, binChunk, a.POSITION);
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] < boundsMin[0]) boundsMin[0] = positions[i];
        if (positions[i + 1] < boundsMin[1]) boundsMin[1] = positions[i + 1];
        if (positions[i + 2] < boundsMin[2]) boundsMin[2] = positions[i + 2];
        if (positions[i] > boundsMax[0]) boundsMax[0] = positions[i];
        if (positions[i + 1] > boundsMax[1]) boundsMax[1] = positions[i + 1];
        if (positions[i + 2] > boundsMax[2]) boundsMax[2] = positions[i + 2];
      }
      const normals = a.NORMAL != null ? readAccessorTyped(json, binChunk, a.NORMAL) : null;
      const uvs = a.TEXCOORD_0 != null ? readAccessorTyped(json, binChunk, a.TEXCOORD_0) : new Float32Array((positions.length / 3) * 2);
      const indices = prim.indices != null ? readAccessorTyped(json, binChunk, prim.indices) : null;
      const tangents = a.TANGENT != null ? readAccessorTyped(json, binChunk, a.TANGENT) : generateFlatTangents(positions, normals);
      let joints = null, weights = null;
      if (a.JOINTS_0 != null && a.WEIGHTS_0 != null) {
        const rawJ = readAccessorTyped(json, binChunk, a.JOINTS_0);
        joints = rawJ instanceof Uint8Array ? rawJ : new Uint8Array(rawJ);
        const rawW = readAccessorTyped(json, binChunk, a.WEIGHTS_0);
        if (rawW instanceof Float32Array) weights = rawW;
        else {
          weights = new Float32Array(rawW.length);
          const div = rawW instanceof Uint8Array ? 255.0 : 65535.0;
          for (let i = 0; i < rawW.length; i++) weights[i] = rawW[i] / div;
        }
      }
      return {
        positions, normals: normals || new Float32Array(positions.length), tangents, uvs, joints, weights, indices,
        vertexCount: positions.length / 3, indexCount: indices ? indices.length : positions.length / 3, materialIndex: prim.material ?? 0,
      };
    }),
  }));
  const skins = (json.skins || []).map((sk, sIdx) => {
    const joints = sk.joints.slice(0, MAX_SKIN_JOINTS);
    let ibms = sk.inverseBindMatrices != null ? readAccessorTyped(json, binChunk, sk.inverseBindMatrices) : null;
    if (!ibms) {
      ibms = new Float32Array(joints.length * 16);
      for (let i = 0; i < joints.length; i++) { ibms[i * 16] = 1; ibms[i * 16 + 5] = 1; ibms[i * 16 + 10] = 1; ibms[i * 16 + 15] = 1; }
    }
    return { name: sk.name || `skin_${sIdx}`, joints, inverseBindMatrices: ibms };
  });
  const animations = (json.animations || []).map((anim, aIdx) => {
    const samplers = (anim.samplers || []).map((s) => ({
      input: readAccessorTyped(json, binChunk, s.input), output: readAnimationOutput(json, binChunk, s.output), interpolation: s.interpolation || "LINEAR",
    }));
    let duration = 0;
    for (const s of samplers) if (s.input.length > 0 && s.input[s.input.length - 1] > duration) duration = s.input[s.input.length - 1];
    const channels = (anim.channels || []).filter((ch) => ch.target && ch.target.node != null).map((ch) => ({
      samplerIndex: ch.sampler, targetNode: ch.target.node, targetNodeName: nodes[ch.target.node]?.name || null, path: ch.target.path,
    }));
    return { name: currentClipName(anim.name || `anim_${aIdx}`), duration: Math.max(duration, 0.001), samplers, channels };
  });
  if (!Number.isFinite(boundsMin[0])) { boundsMin.set([-0.5, 0, -0.5]); boundsMax.set([0.5, 1.8, 0.5]); }
  const fx = json.asset?.extras?.skinFixups;
  const skinFixups = fx && typeof fx === "object" ? fx : null;
  const weaponDecl = normalizeWeaponDeclaration(json.asset?.extras?.weapons, nodes);
  const parsed = { nodes, restWorldRotations: restPose.worldRot, restWorldMatrices: restPose.worldMat, meshes, materials, images, skins, animations, boundsMin, boundsMax, skinFixups, weaponDecl, weaponDeclRaw: json.asset?.extras?.weapons ?? null };
  // Rigs whose skin is weighted to the arm twist bones: those bones are always derived from the arm pose, whatever the file keyed.
  if (skinFixups) for (const anim of animations) driveTwistBoneChannels(anim, parsed, { replace: true });
  return parsed;
}

const TWO_PI = Math.PI * 2;

/**
 * Arm twist bones for rigs that declare `asset.extras.skinFixups` (skin weighted to `upperarm_twist_01_*` and
 * `lowerarm_twist_01_*`; see docs/CHARACTER_PIPELINE_CONTRACT.md). Same rule the offline retargeter bakes:
 *   upperarm_twist_01 = twist(upper-arm axis, -upperarm_twist_frac * twist of upperarm relative to rest) * rest
 *   lowerarm_twist_01 = twist(forearm axis,   +lowerarm_twist_frac * twist of hand relative to rest) * rest
 * The result is written into the clip as ordinary rotation channels, so skinning stays plain linear blend.
 * With `replace` (what the loader and the shared-clip retargeter pass) keys already on a twist bone are
 * overwritten; without it they are kept. Rigs without `skinFixups` are never touched. Returns the number of
 * channels written.
 */
/**
 * `asset.extras.weapons` (docs/CHARACTER_PIPELINE_CONTRACT.md section 5.3): the weapon segment(s) a body's clips were
 * animated with, in the local frame of the hand bone, plus how the game shows the weapon (`mesh`) and what a disarm does
 * (`disarm`). Returns null when absent or malformed, so such a file behaves like a shipped rig.
 *   { version: 1, mesh: "item" | "baked", disarm: "drop" | "stagger",
 *     segments: [{ slot: "weapon" | "offhand", bone: "hand_r", base: [x,y,z], tip: [x,y,z], radius?, kind?, name? }] }
 */
export const WEAPON_MESH_MODES = Object.freeze(["item", "baked"]);
export const WEAPON_DISARM_MODES = Object.freeze(["drop", "stagger"]);
export function normalizeWeaponDeclaration(raw, nodes = []) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.segments)) return null;
  const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const segments = [];
  for (const sg of raw.segments) {
    if (!sg || (sg.slot !== "weapon" && sg.slot !== "offhand") || !vec(sg.base) || !vec(sg.tip)) continue;
    const boneNode = nodes.findIndex((n) => n?.name === sg.bone);
    if (boneNode < 0) continue;
    const d = [sg.tip[0] - sg.base[0], sg.tip[1] - sg.base[1], sg.tip[2] - sg.base[2]];
    const length = Math.hypot(d[0], d[1], d[2]);
    if (!(length > 0.05)) continue;
    segments.push({ slot: sg.slot, bone: sg.bone, boneNode, base: sg.base.slice(), tip: sg.tip.slice(), length,
      dir: [d[0] / length, d[1] / length, d[2] / length], radius: Number(sg.radius) || 0.03, kind: sg.kind || null, name: sg.name || null });
  }
  if (segments.length === 0) return null;
  // optional shield plane (contract 5.3): where the clips carry the shield, in a forearm bone's local frame
  let shield = null;
  const sh = raw.shield;
  if (sh && vec(sh.center) && vec(sh.normal) && vec(sh.up)) {
    const boneNode = nodes.findIndex((n) => n?.name === sh.bone);
    const nl = Math.hypot(...sh.normal), ul = Math.hypot(...sh.up);
    if (boneNode >= 0 && nl > 1e-6 && ul > 1e-6) {
      shield = { bone: sh.bone, boneNode, center: sh.center.slice(), normal: sh.normal.map((v) => v / nl), up: sh.up.map((v) => v / ul),
        width: Number(sh.width) || null, height: Number(sh.height) || null };
    }
  }
  return { version: Number(raw.version) || 1, mesh: WEAPON_MESH_MODES.includes(raw.mesh) ? raw.mesh : "item",
    disarm: WEAPON_DISARM_MODES.includes(raw.disarm) ? raw.disarm : (raw.mesh === "baked" ? "stagger" : "drop"), segments, shield };
}

/** Rotation taking unit vector a to unit vector b (shortest arc), as [x, y, z, w]. */
function quatFromTo(a, b) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (dot < -0.999999) {
    let ax = [0, -a[2], a[1]];
    if (Math.hypot(ax[0], ax[1], ax[2]) < 1e-6) ax = [-a[1], a[0], 0];
    const l = Math.hypot(ax[0], ax[1], ax[2]);
    return [ax[0] / l, ax[1] / l, ax[2] / l, 0];
  }
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const q = [c[0], c[1], c[2], 1 + dot];
  const l = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}
function quatRotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

/**
 * Local transform (relative to the mount node an equipment piece hangs from) that puts a weapon item's grip on the
 * declared segment's axis and its +Y along the segment, so a store / enemies_db weapon lies where the clips swing it.
 * The mount is the socket (child of the segment's bone) or the bone itself.
 */
export function computeDeclaredWeaponGrip(parsed, segment, mountNode) {
  if (!segment || mountNode == null || mountNode < 0) return null;
  let t = [0, 0, 0], r = [0, 0, 0, 1];
  if (mountNode !== segment.boneNode) {
    const mn = parsed.nodes[mountNode];
    if (!mn || mn.parent !== segment.boneNode) return null;
    t = mn.translation ? [...mn.translation] : t; r = mn.rotation ? [...mn.rotation] : r;
  }
  const rInv = [-r[0], -r[1], -r[2], r[3]];
  const b = quatRotate(rInv, [segment.base[0] - t[0], segment.base[1] - t[1], segment.base[2] - t[2]]);
  const d = quatRotate(rInv, segment.dir);
  const along = -(b[0] * d[0] + b[1] * d[1] + b[2] * d[2]);
  const grip = [b[0] + d[0] * along, b[1] + d[1] * along, b[2] + d[2] * along];
  const q = quatFromTo([0, 1, 0], d);
  return { matrix: Mat4.fromTRS(Mat4.create(), grip, q, [1, 1, 1]), position: grip, quaternion: q,
    reachFromGrip: Math.max(0.05, segment.length - Math.max(0, along)) };
}

/**
 * Local transform (relative to the shield mount) that puts a shield item on the body's declared shield plane
 * (weaponDecl.shield): the item's origin (its back / strap side) on the plane's centre, its +Z (face) along the plane's
 * outward normal, its +Y along the plane's up. Null when there is no declared plane or the mount is not the plane's bone
 * or a direct child of it (e.g. the shield stowed on the back).
 */
export function computeDeclaredShieldGrip(parsed, mountNode) {
  const sh = parsed?.weaponDecl?.shield;
  if (!sh || mountNode == null || mountNode < 0) return null;
  let t = [0, 0, 0], r = [0, 0, 0, 1];
  if (mountNode !== sh.boneNode) {
    const mn = parsed.nodes[mountNode];
    if (!mn || mn.parent !== sh.boneNode) return null;
    t = mn.translation ? [...mn.translation] : t; r = mn.rotation ? [...mn.rotation] : r;
  }
  const rInv = [-r[0], -r[1], -r[2], r[3]];
  const pos = quatRotate(rInv, [sh.center[0] - t[0], sh.center[1] - t[1], sh.center[2] - t[2]]);
  const z = quatRotate(rInv, sh.normal);
  const y0 = quatRotate(rInv, sh.up);
  // orthonormal frame: x = y cross z, y re-orthogonalised against z
  const d = y0[0] * z[0] + y0[1] * z[1] + y0[2] * z[2];
  let y = [y0[0] - z[0] * d, y0[1] - z[1] * d, y0[2] - z[2] * d];
  const yl = Math.hypot(y[0], y[1], y[2]) || 1;
  y = [y[0] / yl, y[1] / yl, y[2] / yl];
  const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  const q = quatFromBasis(x, y, z);
  return { matrix: Mat4.fromTRS(Mat4.create(), pos, q, [1, 1, 1]), position: pos, quaternion: q };
}

/** Quaternion [x, y, z, w] of the rotation whose columns are the orthonormal axes x, y, z. */
function quatFromBasis(x, y, z) {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s]; }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export function driveTwistBoneChannels(anim, parsed, { replace = false } = {}) {
  const fix = parsed?.skinFixups;
  if (!fix || !anim || !Array.isArray(anim.channels) || !Array.isArray(anim.samplers)) return 0;
  const nodes = parsed.nodes, byName = new Map();
  for (const nd of nodes) byName.set(nd.name, nd.index);
  const rotChannelOf = (idx) => anim.channels.find((ch) => ch.path === "rotation" && (ch.targetNodeName ? ch.targetNodeName === nodes[idx].name : ch.targetNode === idx)) || null;
  const jobs = [];
  for (const s of ["l", "r"]) {
    if (fix.upperarm_twist === "counter") jobs.push([`upperarm_twist_01_${s}`, `upperarm_${s}`, `lowerarm_${s}`, -(Number(fix.upperarm_twist_frac) || 0.5), true]);
    if (fix.lowerarm_twist === "with_wrist") jobs.push([`lowerarm_twist_01_${s}`, `hand_${s}`, `hand_${s}`, Number(fix.lowerarm_twist_frac) || 0.75, false]);
  }
  let written = 0;
  const q = Quat.create(), d = Quat.create(), qc = Quat.create(), qt = Quat.create();
  for (const [twistName, driverName, axisName, gain, restFirst] of jobs) {
    const ti = byName.get(twistName), di = byName.get(driverName), ai = byName.get(axisName);
    if (ti == null || di == null || ai == null) continue;
    const existing = rotChannelOf(ti);
    if (existing && !replace) continue;
    const drv = rotChannelOf(di), samp = drv ? anim.samplers[drv.samplerIndex] : null;
    const nKeys = samp?.input?.length || 0;
    if (!nKeys) {
      // driver unkeyed: it stays at rest, so the twist bone does too
      if (existing) anim.channels.splice(anim.channels.indexOf(existing), 1);
      continue;
    }
    const at = nodes[ai].translation, aLen = Math.hypot(at[0], at[1], at[2]);
    if (aLen < 1e-6) continue;
    const ax = [at[0] / aLen, at[1] / aLen, at[2] / aLen];
    const cubic = samp.interpolation === "CUBICSPLINE" && samp.output.length === nKeys * 12;
    const restDrv = nodes[di].rotation, restTw = nodes[ti].rotation, out = new Float32Array(nKeys * 4);
    quatConjugate(qc, restDrv);
    let prevRaw = 0, ang = 0, px = 0, py = 0, pz = 0, pw = 1, offset = 0;
    for (let k = 0; k < nKeys; k++) {
      const o = cubic ? k * 12 + 4 : k * 4, v = samp.output;
      q[0] = v[o]; q[1] = v[o + 1]; q[2] = v[o + 2]; q[3] = v[o + 3];
      if (restFirst) Quat.multiply(d, qc, q); else Quat.multiply(d, q, qc);
      if (k > 0 && d[0] * px + d[1] * py + d[2] * pz + d[3] * pw < 0) { d[0] = -d[0]; d[1] = -d[1]; d[2] = -d[2]; d[3] = -d[3]; }
      px = d[0]; py = d[1]; pz = d[2]; pw = d[3];
      const raw = 2 * Math.atan2(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2], d[3]);
      if (k === 0) { ang = raw; offset = TWO_PI * Math.round(raw / TWO_PI); }
      else { let dl = raw - prevRaw; dl -= TWO_PI * Math.round(dl / TWO_PI); ang += dl; }
      prevRaw = raw;
      Quat.setAxisAngle(qt, ax, gain * (ang - offset));
      Quat.multiply(qt, qt, restTw);
      Quat.normalize(qt, qt);
      out[k * 4] = qt[0]; out[k * 4 + 1] = qt[1]; out[k * 4 + 2] = qt[2]; out[k * 4 + 3] = qt[3];
    }
    const samplerIndex = anim.samplers.length;
    anim.samplers.push({ input: samp.input, output: out, interpolation: samp.interpolation === "STEP" ? "STEP" : "LINEAR" });
    if (existing) existing.samplerIndex = samplerIndex;
    else anim.channels.push({ samplerIndex, targetNode: ti, targetNodeName: twistName, path: "rotation" });
    written++;
  }
  if (written) anim._twistChannelsDriven = (anim._twistChannelsDriven || 0) + written;
  return written;
}

function quatShortestArc(out, uFrom, uTo) {
  const d = uFrom[0] * uTo[0] + uFrom[1] * uTo[1] + uFrom[2] * uTo[2];
  if (d >= 0.999995) return Quat.identity(out);
  if (d <= -0.999995) {
    let ax = -uFrom[1], ay = uFrom[0], az = 0;
    if (Math.hypot(ax, ay) < 1e-4) { ax = 0; ay = -uFrom[2]; az = uFrom[1]; }
    const inv = 1 / (Math.hypot(ax, ay, az) || 1);
    out[0] = ax * inv; out[1] = ay * inv; out[2] = az * inv; out[3] = 0;
    return out;
  }
  out[0] = uFrom[1] * uTo[2] - uFrom[2] * uTo[1];
  out[1] = uFrom[2] * uTo[0] - uFrom[0] * uTo[2];
  out[2] = uFrom[0] * uTo[1] - uFrom[1] * uTo[0];
  out[3] = 1 + d;
  return Quat.normalize(out, out);
}

function topoNodeOrder(nodes) {
  const n = nodes.length, order = [], seen = new Uint8Array(n);
  const visit = (i) => {
    if (i < 0 || i >= n || seen[i]) return;
    if (nodes[i].parent >= 0) visit(nodes[i].parent);
    seen[i] = 1;
    order.push(i);
  };
  for (let i = 0; i < n; i++) visit(i);
  return order;
}

const LIMB_RETARGET_SPEC = {
  clavicle_l: ["upperarm_l", 0.35, 0.62],
  clavicle_r: ["upperarm_r", 0.35, 0.62],
  upperarm_l: ["lowerarm_l", 0.88, 0.96],
  upperarm_r: ["lowerarm_r", 0.88, 0.96],
  lowerarm_l: ["hand_l", 0.88, 1.13],
  lowerarm_r: ["hand_r", 0.88, 1.13],
  thigh_l: ["calf_l", 0.0, 0.75],
  thigh_r: ["calf_r", 0.0, 0.75],
  calf_l: ["foot_l", 0.0, 0.42],
  calf_r: ["foot_r", 0.0, 0.42],
};

export function retargetSharedClipToParsed(srcAnim, sharedParsed, targetParsed) {
  const dstNameMap = new Map();
  for (const nd of targetParsed.nodes) dstNameMap.set(nd.name, nd.index);
  const srcNameMap = new Map();
  for (const nd of sharedParsed.nodes) srcNameMap.set(nd.name, nd.index);

  const srcNodes = sharedParsed.nodes;
  const dstNodes = targetParsed.nodes;
  if (!srcNodes.length || !dstNodes.length) return null;

  const srcRest = sharedParsed.restWorldRotations && sharedParsed.restWorldMatrices
    ? { worldRot: sharedParsed.restWorldRotations, worldMat: sharedParsed.restWorldMatrices }
    : computeRestWorldTransforms(srcNodes);
  const dstRest = targetParsed.restWorldRotations && targetParsed.restWorldMatrices
    ? { worldRot: targetParsed.restWorldRotations, worldMat: targetParsed.restWorldMatrices }
    : computeRestWorldTransforms(dstNodes);

  let refTimes = null;
  for (const s of srcAnim.samplers) {
    if (!refTimes || s.input.length > refTimes.length) refTimes = s.input;
  }
  if (!refTimes || refTimes.length === 0) return null;
  const nFrames = refTimes.length;

  const rotChanBySrcNode = new Map();
  let pelvisTransChan = null;
  const srcPelvisIdx = srcNodes.findIndex((n) => n.name === "pelvis" || n.name === "Hips");
  const dstPelvisIdx = dstNameMap.get("pelvis") ?? dstNameMap.get("Hips") ?? -1;

  for (const ch of srcAnim.channels) {
    if (ch.path === "rotation") rotChanBySrcNode.set(ch.targetNode, ch);
    else if (ch.path === "translation" && ch.targetNode === srcPelvisIdx) pelvisTransChan = ch;
  }

  const findBracket = (times, t) => {
    let lo = 0, hi = times.length - 1;
    while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
    return [lo, hi, clamp((t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]), 0, 1)];
  };
  const sampleQuatAt = (samp, t, out) => {
    const times = samp.input, vals = samp.output, nk = times.length;
    if (nk === 1 || t <= times[0]) return Quat.copy(out, vals);
    if (t >= times[nk - 1]) return Quat.copy(out, vals.subarray((nk - 1) * 4, nk * 4));
    const [lo, hi, a] = findBracket(times, t);
    return Quat.slerp(out, vals.subarray(lo * 4, lo * 4 + 4), vals.subarray(hi * 4, hi * 4 + 4), a);
  };
  const sampleVec3At = (samp, t, out) => {
    const times = samp.input, vals = samp.output, nk = times.length;
    if (nk === 1 || t <= times[0]) { out[0] = vals[0]; out[1] = vals[1]; out[2] = vals[2]; return out; }
    if (t >= times[nk - 1]) { const o = (nk - 1) * 3; out[0] = vals[o]; out[1] = vals[o + 1]; out[2] = vals[o + 2]; return out; }
    const [lo, hi, a] = findBracket(times, t), o0 = lo * 3, o1 = hi * 3;
    out[0] = vals[o0] + (vals[o1] - vals[o0]) * a;
    out[1] = vals[o0 + 1] + (vals[o1 + 1] - vals[o0 + 1]) * a;
    out[2] = vals[o0 + 2] + (vals[o1 + 2] - vals[o0 + 2]) * a;
    return out;
  };

  const matchedBones = [];
  const srcByDst = new Int32Array(dstNodes.length).fill(-1);
  for (let si = 0; si < srcNodes.length; si++) {
    const bName = srcNodes[si].name;
    const di = dstNameMap.get(bName);
    if (di != null) {
      srcByDst[di] = si;
      if (rotChanBySrcNode.has(si)) {
        matchedBones.push({ si, di, bName, outRots: new Float32Array(nFrames * 4) });
      }
    }
  }
  if (matchedBones.length === 0) return null;

  // Measure target shoulder-to-source shoulder width ratio to damp corkscrew torso torsion on colossal rigs
  const sUaL = srcNameMap.get("upperarm_l"), sUaR = srcNameMap.get("upperarm_r");
  const dUaL = dstNameMap.get("upperarm_l"), dUaR = dstNameMap.get("upperarm_r");
  const srcShW = sUaL != null && sUaR != null ? Math.abs(srcRest.worldMat[sUaL][12] - srcRest.worldMat[sUaR][12]) : 0.36;
  const dstShW = dUaL != null && dUaR != null ? Math.abs(dstRest.worldMat[dUaL][12] - dstRest.worldMat[dUaR][12]) : srcShW;
  const spineTorsionDamp = dstShW > srcShW * 1.35 ? clamp(1.18 - 0.22 * (dstShW / Math.max(0.2, srcShW)), 0.72, 0.92) : 1.0;

  // Precompute limb rest-axis alignment & bind unit segment vectors
  const dstAlignedBind = dstNodes.map((_, di) => Quat.copy(Quat.create(), dstRest.worldRot[di]));
  const dstBindUnit = new Array(dstNodes.length).fill(null);
  const dstLocUnit = new Array(dstNodes.length).fill(null);
  const dstMaxTwist = new Float32Array(dstNodes.length);
  const isForearmNode = new Uint8Array(dstNodes.length);
  const isCalfNode = new Uint8Array(dstNodes.length);
  const isSpineNode = new Uint8Array(dstNodes.length);
  const qArc = Quat.create(), qBlend = Quat.create(), qId = Quat.create(0, 0, 0, 1), qInvTmp = Quat.create();

  for (let di = 0; di < dstNodes.length; di++) {
    const nm = dstNodes[di].name;
    if (nm === "spine_01" || nm === "spine_02" || nm === "spine_03") isSpineNode[di] = 1;
    if (nm === "lowerarm_l" || nm === "lowerarm_r") isForearmNode[di] = 1;
    if (nm === "calf_l" || nm === "calf_r") isCalfNode[di] = 1;
    const spec = LIMB_RETARGET_SPEC[nm];
    const si = srcByDst[di];
    if (!spec || si < 0) continue;
    const [childNm, alpha, maxTw] = spec;
    const sc = srcNameMap.get(childNm), dc = dstNameMap.get(childNm);
    if (sc == null || dc == null) continue;
    const sm = srcRest.worldMat[si], scm = srcRest.worldMat[sc];
    const dm = dstRest.worldMat[di], dcm = dstRest.worldMat[dc];
    const us = Vec3.normalize(Vec3.create(), [scm[12] - sm[12], scm[13] - sm[13], scm[14] - sm[14]]);
    const ud = Vec3.normalize(Vec3.create(), [dcm[12] - dm[12], dcm[13] - dm[13], dcm[14] - dm[14]]);
    if (Vec3.length(us) < 0.5 || Vec3.length(ud) < 0.5) continue;
    dstBindUnit[di] = ud;
    quatConjugate(qInvTmp, dstRest.worldRot[di]);
    dstLocUnit[di] = Vec3.transformQuat(Vec3.create(), ud, qInvTmp);
    dstMaxTwist[di] = maxTw;
    if (alpha > 0) {
      quatShortestArc(qArc, ud, us);
      Quat.slerp(qBlend, qId, qArc, alpha);
      Quat.multiply(dstAlignedBind[di], qBlend, dstRest.worldRot[di]);
      Quat.normalize(dstAlignedBind[di], dstAlignedBind[di]);
    }
  }

  const srcOrder = topoNodeOrder(srcNodes);
  const dstOrder = topoNodeOrder(dstNodes);
  const srcWorldT = Array.from({ length: srcNodes.length }, () => Quat.create());
  const dstWorldT = Array.from({ length: dstNodes.length }, () => Quat.create());
  const qSamp = Quat.create(), qDelta = Quat.create(), qInv = Quat.create();
  const qSwing = Quat.create(), qSwingRef = Quat.create(), qTw = Quat.create(), uNow = Vec3.create(), uRef = Vec3.create();

  for (let f = 0; f < nFrames; f++) {
    const t = refTimes[f];
    for (let k = 0; k < srcOrder.length; k++) {
      const si = srcOrder[k];
      const rch = rotChanBySrcNode.get(si);
      const qLoc = rch ? sampleQuatAt(srcAnim.samplers[rch.samplerIndex], t, qSamp) : srcNodes[si].rotation;
      const p = srcNodes[si].parent;
      if (p >= 0) Quat.multiply(srcWorldT[si], srcWorldT[p], qLoc);
      else Quat.copy(srcWorldT[si], qLoc);
      Quat.normalize(srcWorldT[si], srcWorldT[si]);
    }

    for (let k = 0; k < dstOrder.length; k++) {
      const di = dstOrder[k];
      const si = srcByDst[di];
      if (si >= 0) {
        quatConjugate(qInv, srcRest.worldRot[si]);
        Quat.multiply(qDelta, srcWorldT[si], qInv);
        if (isSpineNode[di] && spineTorsionDamp < 0.999) {
          Quat.slerp(qDelta, qId, qDelta, spineTorsionDamp);
        }
        Quat.multiply(dstWorldT[di], qDelta, dstAlignedBind[di]);
        Quat.normalize(dstWorldT[di], dstWorldT[di]);
        const ud = dstBindUnit[di];
        if (ud && dstMaxTwist[di] > 0) {
          Vec3.transformQuat(uNow, dstLocUnit[di], dstWorldT[di]);
          Vec3.normalize(uNow, uNow);
          const par = dstNodes[di].parent;
          if ((isForearmNode[di] || isCalfNode[di]) && par >= 0) {
            Quat.multiply(qSwingRef, dstWorldT[par], dstNodes[di].rotation);
            Vec3.transformQuat(uRef, dstLocUnit[di], qSwingRef);
            Vec3.normalize(uRef, uRef);
            quatShortestArc(qSwing, uRef, uNow);
            Quat.multiply(qSwingRef, qSwing, qSwingRef);
          } else {
            quatShortestArc(qSwing, ud, uNow);
            Quat.multiply(qSwingRef, qSwing, dstRest.worldRot[di]);
          }
          quatConjugate(qInv, qSwingRef);
          Quat.multiply(qTw, dstWorldT[di], qInv);
          if (qTw[3] < 0) { qTw[0] = -qTw[0]; qTw[1] = -qTw[1]; qTw[2] = -qTw[2]; qTw[3] = -qTw[3]; }
          const vLen = Math.hypot(qTw[0], qTw[1], qTw[2]);
          const ang = 2 * Math.atan2(vLen, qTw[3]);
          if (ang > dstMaxTwist[di] && vLen > 1e-6) {
            const half = dstMaxTwist[di] * 0.5;
            const sc = Math.sin(half) / vLen;
            qTw[0] *= sc; qTw[1] *= sc; qTw[2] *= sc; qTw[3] = Math.cos(half);
            Quat.multiply(dstWorldT[di], qTw, qSwingRef);
            Quat.normalize(dstWorldT[di], dstWorldT[di]);
          }
        }
      } else {
        const p = dstNodes[di].parent;
        if (p >= 0) Quat.multiply(dstWorldT[di], dstWorldT[p], dstNodes[di].rotation);
        else Quat.copy(dstWorldT[di], dstNodes[di].rotation);
        Quat.normalize(dstWorldT[di], dstWorldT[di]);
      }
    }

    for (const mb of matchedBones) {
      const wd = dstWorldT[mb.di];
      const p = dstNodes[mb.di].parent;
      let qLocal;
      if (p >= 0) {
        quatConjugate(qInv, dstWorldT[p]);
        qLocal = Quat.multiply(qDelta, qInv, wd);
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

  const retargeted = {
    name: srcAnim.name,
    duration: srcAnim.duration,
    samplers: newSamplers,
    channels: newChannels,
  };
  // A shared clip carries the source rig's (idle) twist keys; a target with weighted twist bones gets them derived from its own arm pose.
  if (targetParsed.skinFixups) driveTwistBoneChannels(retargeted, targetParsed, { replace: true });
  return retargeted;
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
  const gpuImages = await Promise.all(parsed.images.map(async (img) => {
    if (typeof createImageBitmap !== "function") return null;
    if (img.bytes) return createImageBitmap(new Blob([img.bytes], { type: img.mimeType }));
    if (img.uri) { const r = await fetch(img.uri); if (r.ok) return createImageBitmap(await r.blob()); }
    return null;
  }));
  const createTexFromBitmap = (bitmap, srgb) => {
    if (!bitmap) return null;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, bitmap.width, bitmap.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  };
  const gpuMaterials = parsed.materials.map((m) => ({
    ...m,
    glAlbedo: m.baseColorTex != null ? (createTexFromBitmap(gpuImages[m.baseColorTex], true) || fallbackTextures.white) : fallbackTextures.white,
    glOrm: m.ormTex != null ? (createTexFromBitmap(gpuImages[m.ormTex], false) || fallbackTextures.orm) : fallbackTextures.orm,
    glNormal: m.normalTex != null ? (createTexFromBitmap(gpuImages[m.normalTex], false) || fallbackTextures.normal) : fallbackTextures.normal,
    glEmissive: m.emissiveTex != null ? (createTexFromBitmap(gpuImages[m.emissiveTex], true) || fallbackTextures.white) : fallbackTextures.white,
  }));
  if (gpuMaterials.length === 0) {
    gpuMaterials.push({
      name: "default", baseColorFactor: new Float32Array([0.8, 0.82, 0.86, 1.0]), metallicFactor: 0.85, roughnessFactor: 0.28,
      emissiveFactor: new Float32Array([0, 0, 0]), doubleSided: false,
      glAlbedo: fallbackTextures.white, glOrm: fallbackTextures.orm, glNormal: fallbackTextures.normal, glEmissive: fallbackTextures.black,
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
        gl.disableVertexAttribArray(4); gl.disableVertexAttribArray(5);
        gl.vertexAttribI4ui(4, 0, 0, 0, 0); gl.vertexAttrib4f(5, 1, 0, 0, 0);
      }
      let indexType = gl.UNSIGNED_INT;
      if (prim.indices) {
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        indexType = prim.indices instanceof Uint16Array ? gl.UNSIGNED_SHORT : prim.indices instanceof Uint8Array ? gl.UNSIGNED_BYTE : gl.UNSIGNED_INT;
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, prim.indices, gl.STATIC_DRAW);
      }
      gl.bindVertexArray(null);
      return {
        vao, isSkinned, hasIndices: Boolean(prim.indices), indexCount: prim.indexCount,
        vertexCount: prim.vertexCount, indexType, material: gpuMaterials[prim.materialIndex] || gpuMaterials[0],
      };
    }),
  }));
  for (const bm of gpuImages) if (bm && typeof bm.close === "function") bm.close();
  return { parsed, gpuMeshes, gpuMaterials };
}

export class GLTFInstance {
  constructor(assetOrParsed) {
    this.parsed = assetOrParsed.parsed || assetOrParsed;
    this.gpuMeshes = assetOrParsed.gpuMeshes || null;
    this.position = Vec3.create(0, 0, 0);
    this.rotation = Quat.create(0, 0, 0, 1);
    this.scale = Vec3.create(1, 1, 1);
    this.modelMatrix = Mat4.create();
    this.visible = true; this.rimStrength = 0.85;
    this.statusTint = new Float32Array([1, 1, 1, 0]);
    this.castsShadow = true;
    const n = this.parsed.nodes.length;
    this.localTranslations = this.parsed.nodes.map((nd) => new Float32Array(nd.translation));
    this.localRotations = this.parsed.nodes.map((nd) => new Float32Array(nd.rotation));
    this.localScales = this.parsed.nodes.map((nd) => new Float32Array(nd.scale));
    this.nodeLocalMatrices = Array.from({ length: n }, (_, i) => this.parsed.nodes[i].matrix ? new Float32Array(this.parsed.nodes[i].matrix) : Mat4.create());
    this.nodeWorldMatrices = Array.from({ length: n }, () => Mat4.create());
    this._computedMask = new Uint8Array(n);
    this.jointMatrices = new Float32Array(MAX_SKIN_JOINTS * 16);
    for (let i = 0; i < MAX_SKIN_JOINTS; i++) {
      this.jointMatrices[i * 16] = 1; this.jointMatrices[i * 16 + 5] = 1;
      this.jointMatrices[i * 16 + 10] = 1; this.jointMatrices[i * 16 + 15] = 1;
    }
    this.nodeNameMap = new Map();
    for (const nd of this.parsed.nodes) {
      this.nodeNameMap.set(nd.name, nd.index);
      const sanitized = nd.name.replace(/\./g, "");
      if (sanitized !== nd.name && !this.nodeNameMap.has(sanitized)) this.nodeNameMap.set(sanitized, nd.index);
    }
    this.animations = [...this.parsed.animations];
    this.animMap = new Map();
    this.nativeClipNames = new Set();
    this.animations.forEach((a, i) => {
      this.animMap.set(a.name, i);
      if (a?.name) this.nativeClipNames.add(a.name);
    });
    this._retargetCache = null; this._sharedClipsSource = null;
    this.sharedRetargetFallbackCount = 0; this._sharedFallbackClips = new Set();
    this.activeAnim = null; this.animTime = 0; this.animSpeed = 1.0; this.animLoop = true;
    this.desiredIdleClip = "Idle_Combat"; this._oneShotCompletedPendingIdle = false;
    this._blendFromTranslations = null; this._blendFromRotations = null;
    this._blendElapsed = 0; this._blendDuration = 0;
    this._onPlayAnimationHook = null; this._onAttachEquipmentHook = null;
    this.attachments = new Map();
    this._scratchMat = Mat4.create(); this._scratchDeltaMat = Mat4.create();
    this._scratchTargetMat = Mat4.create(); this._scratchInvDelta = Mat4.create();
    this._scratchVec = Vec3.create(); this._scratchToPos = Vec3.create();
    this._scratchToQuat = Quat.create(0, 0, 0, 1);
    this.updateMatrices();
  }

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
          if (retargeted) retargeted._isSharedRetarget = true;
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

  /**
   * New-contract rigs (asset.extras.skinFixups) answer a clip request in this order (docs/CHARACTER_PIPELINE_CONTRACT.md
   * section 6.1): an embedded clip with one of the requested names, else the shared clip library's clip with exactly one
   * of those names (retargeted, twist bones driven), and only then main.js playBestClip's same-family stand-ins.
   * Returns the clip name to play, or null when neither the model nor the library has any requested name.
   * Rigs without skinFixups never call this; they keep the shipped order.
   */
  resolveContractClipName(candidates) {
    const names = [];
    for (const c of candidates || []) {
      if (typeof c !== "string" || !c) continue;
      names.push(c);
      const alt = c.replace("_Diag_", "_");
      if (alt !== c) names.push(alt);
    }
    for (const n of names) if (this.nativeClipNames.has(n)) return n;
    if (!this._sharedClipsSource) return null;
    for (const n of names) {
      if (this._retargetCache.has(n)) { if (this._retargetCache.get(n)) return n; continue; }
      if (this._sharedClipsSource.animations.some((a) => a.name === n)) return n;
    }
    return null;
  }

  getAnimationSourceTelemetry() {
    return {
      nativeEmbeddedCount: this.nativeClipNames.size,
      sharedRetargetFallbackCount: this.sharedRetargetFallbackCount,
      sharedFallbackClips: [...this._sharedFallbackClips],
      activeClipIsNative: Boolean(this.activeAnim && !this.activeAnim._isSharedRetarget),
    };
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
    if (nextAnim._isSharedRetarget) {
      this.sharedRetargetFallbackCount += 1;
      if (nextAnim.name) this._sharedFallbackClips.add(nextAnim.name);
    }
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

    // a body that declares its weapon segment (asset.extras.weapons) holds a weapon item along that segment, not along the
    // socket's +Y: the clips were animated around the declared weapon
    let grip = null;
    if ((slot === "weapon" || slot === "offhand") && options?.alignToDeclaredSegment !== false) {
      grip = computeDeclaredWeaponGrip(this.parsed, this.getDeclaredWeaponSegment(slot), boneIndex);
    } else if (slot === "shield" && options?.alignToDeclaredSegment !== false) {
      // ...and a shield item on the declared shield plane (the forearm pose the block / guard clips were made around)
      grip = computeDeclaredShieldGrip(this.parsed, boneIndex);
    }
    const entry = {
      slot,
      boneNodeIndex: boneIndex,
      instance: childInstance,
      gripMatrix: grip ? grip.matrix : null,
      gripPosition: grip ? grip.position : null,
      gripQuaternion: grip ? grip.quaternion : null,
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
    // twist weight is only a fault when nothing drives the bones (no skinFixups); unit quaternions are checked for every rig
    let finiteJoints = true, twistCount = 0, twistOk = this.parsed._maxTwistW <= 1e-5 || Boolean(this.parsed.skinFixups);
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
    d.twistRestIntegrity = twistOk; d.socketBindValid = sockOk; d.twistDriven = Boolean(this.parsed.skinFixups);
    return d;
  }

  resolveBoneNode(boneName, canonicalSkinJointIdx = 0) {
    if (this.nodeNameMap.has(boneName)) return this.nodeNameMap.get(boneName);
    const sanitized = String(boneName || "").replace(/\./g, "");
    if (sanitized && this.nodeNameMap.has(sanitized)) return this.nodeNameMap.get(sanitized);
    const aliases = BONE_NAME_ALIASES[boneName] || BONE_NAME_ALIASES[sanitized];
    if (aliases) {
      for (const cand of aliases) {
        if (this.nodeNameMap.has(cand)) return this.nodeNameMap.get(cand);
        const cs = cand.replace(/\./g, "");
        if (this.nodeNameMap.has(cs)) return this.nodeNameMap.get(cs);
      }
    }
    const skin = this.parsed.skins[0];
    if (skin && skin.joints[canonicalSkinJointIdx] != null) return skin.joints[canonicalSkinJointIdx];
    return Math.min(canonicalSkinJointIdx, Math.max(0, this.parsed.nodes.length - 1));
  }

  _sampleAnimation(anim, t) {
    // New-contract rigs are key-reduced at export: a joint a clip never keys (root, thigh_twist) is held at its bind rest,
    // not left wherever the previous clip (e.g. a retargeted library clip that keys it) put it.
    if (this.parsed.skinFixups && this.parsed.skins?.[0]) {
      if (!anim._ebUnkeyedJoints || anim._ebUnkeyedFor !== this.parsed) {
        const keyed = new Set();
        for (const ch of anim.channels) if (ch.path === "rotation") keyed.add(ch.targetNodeName ?? this.parsed.nodes[ch.targetNode]?.name);
        anim._ebUnkeyedJoints = this.parsed.skins[0].joints.filter((j) => !keyed.has(this.parsed.nodes[j]?.name));
        anim._ebUnkeyedFor = this.parsed;
      }
      for (const j of anim._ebUnkeyedJoints) {
        const rest = this.parsed.nodes[j].rotation, cur = this.localRotations[j];
        if (cur && (cur[0] !== rest[0] || cur[1] !== rest[1] || cur[2] !== rest[2] || cur[3] !== rest[3])) { cur.set(rest); this.parsed.nodes[j]._animDirty = true; }
      }
    }
    for (const ch of anim.channels) {
      const samp = anim.samplers[ch.samplerIndex], times = samp.input, vals = samp.output, nKeys = times.length;
      if (nKeys === 0) continue;
      const nodeIdx = ch.targetNode >= 0 && ch.targetNode < this.parsed.nodes.length && (!ch.targetNodeName || this.parsed.nodes[ch.targetNode].name === ch.targetNodeName)
        ? ch.targetNode : (ch.targetNodeName ? this.nodeNameMap.get(ch.targetNodeName) : ch.targetNode);
      if (nodeIdx == null || nodeIdx < 0 || nodeIdx >= this.parsed.nodes.length) continue;
      const stride = ch.path === "rotation" ? 4 : 3;
      const isCubic = samp.interpolation === "CUBICSPLINE" && vals.length === nKeys * stride * 3;
      const valOffset = (k) => (isCubic ? (k * 3 + 1) * stride : k * stride);
      const targetArr = ch.path === "translation" ? this.localTranslations[nodeIdx] : ch.path === "rotation" ? this.localRotations[nodeIdx] : this.localScales[nodeIdx];
      if (!targetArr) continue;
      if (nKeys === 1 || t <= times[0]) {
        const off = valOffset(0);
        for (let c = 0; c < stride; c++) targetArr[c] = vals[off + c];
      } else if (t >= times[nKeys - 1]) {
        const off = valOffset(nKeys - 1);
        for (let c = 0; c < stride; c++) targetArr[c] = vals[off + c];
      } else {
        let lo = 0, hi = nKeys - 1;
        while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (times[mid] <= t) lo = mid; else hi = mid; }
        const alpha = samp.interpolation === "STEP" ? 0.0 : clamp((t - times[lo]) / Math.max(1e-6, times[hi] - times[lo]), 0.0, 1.0);
        const off0 = valOffset(lo), off1 = valOffset(hi);
        if (ch.path === "rotation") Quat.slerp(targetArr, vals.subarray(off0, off0 + 4), vals.subarray(off1, off1 + 4), alpha);
        else for (let c = 0; c < 3; c++) targetArr[c] = vals[off0 + c] + (vals[off1 + c] - vals[off0 + c]) * alpha;
      }
      this.parsed.nodes[nodeIdx]._animDirty = true;
    }
  }

  update(dt) {
    if (this.activeAnim) {
      if (this._oneShotCompletedPendingIdle && !this.animLoop && dt > 0) {
        const curName = this.activeAnim.name || "";
        if (!curName.includes("Death") && !curName.includes("death") && this.desiredIdleClip) {
          const idleAnim = this._resolveAnimationClip(this.desiredIdleClip);
          if (idleAnim && idleAnim !== this.activeAnim) this.playAnimation(this.desiredIdleClip, { loop: true, speed: 1.0, restart: true, crossFade: 0.14 });
          else this._oneShotCompletedPendingIdle = false;
        } else this._oneShotCompletedPendingIdle = false;
      }
      this.animTime += dt * this.animSpeed;
      if (this.animLoop) this.animTime = ((this.animTime % this.activeAnim.duration) + this.activeAnim.duration) % this.activeAnim.duration;
      else if (this.animTime >= this.activeAnim.duration) { this.animTime = this.activeAnim.duration; this._oneShotCompletedPendingIdle = true; }
      this._sampleAnimation(this.activeAnim, this.animTime);
      if (this._blendDuration > 0 && this._blendFromRotations) {
        this._blendElapsed += dt;
        const w = clamp(this._blendElapsed / this._blendDuration, 0.0, 1.0);
        if (w >= 1.0) {
          this._blendDuration = 0; this._blendFromTranslations = null; this._blendFromRotations = null;
        } else {
          for (let i = 0; i < this.localRotations.length; i++) {
            Quat.slerp(this.localRotations[i], this._blendFromRotations[i], this.localRotations[i], w);
            const ft = this._blendFromTranslations[i], tt = this.localTranslations[i];
            tt[0] = ft[0] + (tt[0] - ft[0]) * w; tt[1] = ft[1] + (tt[1] - ft[1]) * w; tt[2] = ft[2] + (tt[2] - ft[2]) * w;
          }
        }
      }
    }
    if (dt > 0 && this.attachments.size > 0) {
      for (const att of this.attachments.values()) {
        if (att.transfer) { att.transfer.elapsed += dt; if (att.transfer.elapsed >= att.transfer.duration) att.transfer = null; }
      }
    }
    this.updateMatrices();
  }

  updateMatrices() {
    Mat4.fromTRS(this.modelMatrix, this.position, this.rotation, this.scale);
    const nodes = this.parsed.nodes, n = nodes.length;
    this._computedMask.fill(0);
    for (let i = 0; i < n; i++) {
      if (!nodes[i].matrix || nodes[i]._animDirty) Mat4.fromTRS(this.nodeLocalMatrices[i], this.localTranslations[i], this.localRotations[i], this.localScales[i]);
    }
    const computeNodeWorld = (idx) => {
      if (this._computedMask[idx]) return this.nodeWorldMatrices[idx];
      const p = nodes[idx].parent;
      if (p < 0) Mat4.copy(this.nodeWorldMatrices[idx], this.nodeLocalMatrices[idx]);
      else Mat4.multiply(this.nodeWorldMatrices[idx], computeNodeWorld(p), this.nodeLocalMatrices[idx]);
      this._computedMask[idx] = 1;
      return this.nodeWorldMatrices[idx];
    };
    for (let i = 0; i < n; i++) computeNodeWorld(i);
    if (this.parsed.skins.length > 0) {
      const skin = this.parsed.skins[0], count = Math.min(skin.joints.length, MAX_SKIN_JOINTS);
      for (let j = 0; j < count; j++) {
        Mat4.multiply(this.jointMatrices.subarray(j * 16, (j + 1) * 16), this.nodeWorldMatrices[skin.joints[j]], skin.inverseBindMatrices.subarray(j * 16, (j + 1) * 16));
      }
    }
    this._syncAttachments();
  }

  _computeChildDeltaMatrix(childInst, outMat = this._scratchDeltaMat) {
    if (childInst?.localTranslations?.length > 0 && childInst.parsed?.nodes?.[0]) {
      const restT = childInst.parsed.nodes[0].translation, restR = childInst.parsed.nodes[0].rotation;
      const lt = childInst.localTranslations[0], lr = childInst.localRotations[0];
      if (Math.abs(lt[0] - restT[0]) > 1e-4 || Math.abs(lt[1] - restT[1]) > 1e-4 || Math.abs(lt[2] - restT[2]) > 1e-4 ||
          Math.abs(lr[0] - restR[0]) > 1e-4 || Math.abs(lr[1] - restR[1]) > 1e-4 || Math.abs(lr[2] - restR[2]) > 1e-4 || Math.abs(lr[3] - restR[3]) > 1e-4) {
        return Mat4.fromTRS(outMat, [lt[0] - restT[0], lt[1] - restT[1], lt[2] - restT[2]], lr, [1, 1, 1]);
      }
    }
    return Mat4.identity(outMat);
  }

  _syncAttachments() {
    for (const att of this.attachments.values()) {
      const { boneNodeIndex, instance, transfer } = att;
      if (!instance) continue;
      if (this._threeWorldSynced && this._threeBoneByName && boneNodeIndex >= 0 && boneNodeIndex < this.parsed.nodes.length) this._resolveLiveNodeWorldMatrix(boneNodeIndex, this._scratchMat);
      else if (boneNodeIndex >= 0 && boneNodeIndex < this.nodeWorldMatrices.length) Mat4.multiply(this._scratchMat, this.modelMatrix, this.nodeWorldMatrices[boneNodeIndex]);
      else Mat4.copy(this._scratchMat, this.modelMatrix);
      const deltaMat = this._computeChildDeltaMatrix(instance, this._scratchDeltaMat);
      if (att.gripMatrix) Mat4.multiply(this._scratchMat, this._scratchMat, att.gripMatrix);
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
      const threeObj = this._threeBoneByName.get(bName) || this._threeBoneByName.get(bName.replace(/\./g, ""));
      if (threeObj?.matrixWorld?.elements) { outMat.set(threeObj.matrixWorld.elements); return outMat; }
    }
    if (boneNode >= 0 && boneNode < this.nodeWorldMatrices.length) return Mat4.multiply(outMat, this.modelMatrix, this.nodeWorldMatrices[boneNode]);
    return Mat4.copy(outMat, this.modelMatrix);
  }

  getSocketWorldPosition(socketNameOrBoneIdx, localOffset = null, out = Vec3.create()) {
    let boneNode = 0;
    if (typeof socketNameOrBoneIdx === "number") {
      const aliasKey = BONE_INDEX_TO_KEY[socketNameOrBoneIdx];
      if (aliasKey) boneNode = this.resolveBoneNode(aliasKey, socketNameOrBoneIdx);
      else { const skin = this.parsed.skins[0]; boneNode = skin && skin.joints[socketNameOrBoneIdx] != null ? skin.joints[socketNameOrBoneIdx] : socketNameOrBoneIdx; }
    } else {
      boneNode = this.resolveBoneNode(socketNameOrBoneIdx, STAB_SOCKET_BONES[socketNameOrBoneIdx] ?? BONE_INDEX.CHEST);
    }
    const targetM = this._resolveLiveNodeWorldMatrix(boneNode, this._scratchMat);
    return localOffset ? Vec3.transformMat4(out, localOffset, targetM) : Mat4.getTranslation(out, targetM);
  }

  /** The body's declared weapon segment for `slot` ("weapon" | "offhand"), or null (asset.extras.weapons). */
  getDeclaredWeaponSegment(slot = "weapon") {
    return this.parsed?.weaponDecl?.segments?.find((sg) => sg.slot === slot) || null;
  }

  /** How this body shows its weapon and what a disarm does: { mesh: "item"|"baked"|null, disarm: "drop"|"stagger" }. */
  getWeaponPresentation() {
    const d = this.parsed?.weaponDecl;
    return d ? { mesh: d.mesh, disarm: d.disarm, declared: true } : { mesh: null, disarm: "drop", declared: false };
  }

  /**
   * Whether the actor is holding a weapon in `slot` right now: an attached weapon item, or a weapon that is part of the
   * body ("baked" declaration). Trails, blade glints and parry telegraphs key off this, never off a mesh being present.
   */
  hasWeaponSegment(slot = "weapon") {
    if (this.attachments.has(slot)) return true;
    const d = this.parsed?.weaponDecl;
    return Boolean(d && d.mesh === "baked" && this.getDeclaredWeaponSegment(slot));
  }

  /** World [base, tip] of the declared segment for `slot` on the live pose, or null. */
  getDeclaredWeaponSegmentWorld(slot = "weapon", outBase = Vec3.create(), outTip = Vec3.create()) {
    const sg = this.getDeclaredWeaponSegment(slot);
    if (!sg) return null;
    const mat = this._resolveLiveNodeWorldMatrix(sg.boneNode, this._scratchMat);
    Vec3.transformMat4(outBase, sg.base, mat);
    Vec3.transformMat4(outTip, sg.tip, mat);
    return [outBase, outTip];
  }

  getWeaponBladeSegmentWorld(bladeLength = 1.15, outBase = Vec3.create(), outTip = Vec3.create()) {
    const wpnAtt = this.attachments.get("weapon");
    if (!(wpnAtt && wpnAtt.hasWorldPose) && this.parsed?.weaponDecl && this.getDeclaredWeaponSegmentWorld("weapon", outBase, outTip)) return [outBase, outTip];
    const mat = wpnAtt && wpnAtt.hasWorldPose ? wpnAtt.worldMatrix : this._resolveLiveNodeWorldMatrix(this.resolveBoneNode("WeaponMountR", BONE_INDEX.WEAPON_MOUNT_R), this._scratchMat);
    Vec3.transformMat4(outBase, [0, 0.04, 0], mat);
    Vec3.transformMat4(outTip, [0, 0.04 + bladeLength, 0], mat);
    return [outBase, outTip];
  }

  computeWorldHurtboxBounds() {
    const skin = this.parsed.skins[0];
    if (!skin || skin.joints.length === 0) return this.computeWorldMeshAABB(0.18);
    const min = Vec3.create(Infinity, Infinity, Infinity), max = Vec3.create(-Infinity, -Infinity, -Infinity), pt = this._scratchVec;
    for (let j = 0; j < skin.joints.length; j++) {
      const jNode = skin.joints[j], name = this.parsed.nodes[jNode]?.name || "";
      if (/thumb|index|middle|ring|pinky|Mount/i.test(name)) continue;
      this._resolveLiveNodeWorldMatrix(jNode, this._scratchMat);
      Mat4.getTranslation(pt, this._scratchMat);
      if (pt[0] < min[0]) min[0] = pt[0]; if (pt[1] < min[1]) min[1] = pt[1]; if (pt[2] < min[2]) min[2] = pt[2];
      if (pt[0] > max[0]) max[0] = pt[0]; if (pt[1] > max[1]) max[1] = pt[1]; if (pt[2] > max[2]) max[2] = pt[2];
    }
    if (!Number.isFinite(min[0])) return this.computeWorldMeshAABB(0.18);
    const charHeightRatio = clamp(Math.max(0.5, max[1] - min[1]) / 1.65, 0.75, 2.6);
    const padXZ = 0.22 * charHeightRatio, padY = 0.16 * charHeightRatio;
    min[0] = Math.min(min[0] - padXZ, this.position[0] - padXZ); max[0] = Math.max(max[0] + padXZ, this.position[0] + padXZ);
    min[1] = Math.min(min[1] - 0.04, this.position[1]); max[1] += padY;
    min[2] = Math.min(min[2] - padXZ, this.position[2] - padXZ); max[2] = Math.max(max[2] + padXZ, this.position[2] + padXZ);
    return { min, max, center: Vec3.create(0.5 * (min[0] + max[0]), 0.5 * (min[1] + max[1]), 0.5 * (min[2] + max[2])), radius: 0.5 * Vec3.distance(min, max) };
  }

  computeWorldMeshAABB(pad = 0.0) {
    const bmin = this.parsed.boundsMin, bmax = this.parsed.boundsMax;
    const min = Vec3.create(Infinity, Infinity, Infinity), max = Vec3.create(-Infinity, -Infinity, -Infinity), pt = this._scratchVec;
    for (let mask = 0; mask < 8; mask++) {
      Vec3.transformMat4(pt, [mask & 1 ? bmax[0] : bmin[0], mask & 2 ? bmax[1] : bmin[1], mask & 4 ? bmax[2] : bmin[2]], this.modelMatrix);
      if (pt[0] < min[0]) min[0] = pt[0]; if (pt[1] < min[1]) min[1] = pt[1]; if (pt[2] < min[2]) min[2] = pt[2];
      if (pt[0] > max[0]) max[0] = pt[0]; if (pt[1] > max[1]) max[1] = pt[1]; if (pt[2] > max[2]) max[2] = pt[2];
    }
    min[0] -= pad; min[1] -= pad; min[2] -= pad; max[0] += pad; max[1] += pad; max[2] += pad;
    return { min, max, center: Vec3.create(0.5 * (min[0] + max[0]), 0.5 * (min[1] + max[1]), 0.5 * (min[2] + max[2])), radius: 0.5 * Vec3.distance(min, max) };
  }
}
